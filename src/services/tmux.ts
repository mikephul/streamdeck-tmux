import streamDeck from "@elgato/streamdeck";
import { execFile } from "node:child_process";
import { SLOT_COLORS } from "../colors.js";
import { loadAgentStatus } from "./agents.js";
import { resolveGitBranch } from "./git.js";
import { redactArgs, redactLog } from "../security.js";
import type { Pane, PaneLayout, SessionState, Window } from "../types.js";

type RenderFn = (windows: Window[]) => void | Promise<void>;
type PaneRenderFn = (layout: PaneLayout | null) => void | Promise<void>;
type SessionRenderFn = (state: SessionState | null) => void | Promise<void>;

const SEP = "|";
const FORMAT = `#{window_index}${SEP}#{window_name}${SEP}#{window_active}${SEP}#{pane_current_command}${SEP}#{pane_current_path}${SEP}#{pane_id}${SEP}#{pane_pid}`;
const PANE_FORMAT = `#{pane_index}${SEP}#{pane_active}${SEP}#{pane_left}${SEP}#{pane_top}${SEP}#{pane_right}${SEP}#{pane_bottom}${SEP}#{window_width}${SEP}#{window_height}`;
const TMUX_ENV_KEYS = ["HOME", "USER", "LOGNAME", "SHELL", "PATH"] as const;
const ZSH_PRIVILEGED_BOOTSTRAP =
	"if [[ $options[privileged] == on ]]; then unsetopt privileged; [[ -r ~/.zshenv ]] && source ~/.zshenv; [[ -o login && -r ~/.zprofile ]] && source ~/.zprofile; [[ -o interactive && -r ~/.zshrc ]] && source ~/.zshrc; fi; clear";

class Tmux {
	private subscribers = new Map<string, RenderFn>();
	private paneSubscribers = new Map<string, PaneRenderFn>();
	private sessionSubscribers = new Map<string, SessionRenderFn>();
	private cache: Window[] = [];
	private paneCache: PaneLayout | null = null;
	private sessionCache: SessionState | null = null;
	private timer: NodeJS.Timeout | null = null;
	private inFlight = false;
	private pending = false;
	private session = "main";
	private pollMs = 2000;
	private tmuxMissing = false;

	setSession(name: string): void {
		const next = name?.trim() || "main";
		if (next === this.session) return;
		this.session = next;
		this.cache = [];
		void this.tick();
	}

	setPollMs(ms: number): void {
		const next = Math.max(500, Number.isFinite(ms) ? ms : 2000);
		if (next === this.pollMs) return;
		this.pollMs = next;
		if (this.timer) {
			clearInterval(this.timer);
			this.timer = null;
			this.ensureRunning();
		}
	}

	subscribe(actionId: string, render: RenderFn): void {
		this.subscribers.set(actionId, render);
		void Promise.resolve(render(this.cache)).catch((err) =>
			streamDeck.logger.warn(`render error: ${redactLog(err)}`),
		);
		this.ensureRunning();
		if (this.cache.length === 0) void this.tick();
	}

	unsubscribe(actionId: string): void {
		this.subscribers.delete(actionId);
		if (this.totalSubscribers() === 0) this.stop();
	}

	subscribePanes(actionId: string, render: PaneRenderFn): void {
		this.paneSubscribers.set(actionId, render);
		void Promise.resolve(render(this.paneCache)).catch((err) =>
			streamDeck.logger.warn(`pane render error: ${redactLog(err)}`),
		);
		this.ensureRunning();
		void this.tick();
	}

	unsubscribePanes(actionId: string): void {
		this.paneSubscribers.delete(actionId);
		if (this.totalSubscribers() === 0) this.stop();
	}

	snapshotPanes(): PaneLayout | null {
		return this.paneCache;
	}

	subscribeSessions(actionId: string, render: SessionRenderFn): void {
		this.sessionSubscribers.set(actionId, render);
		void Promise.resolve(render(this.sessionCache)).catch((err) =>
			streamDeck.logger.warn(`session render error: ${redactLog(err)}`),
		);
		this.ensureRunning();
		void this.tick();
	}

	unsubscribeSessions(actionId: string): void {
		this.sessionSubscribers.delete(actionId);
		if (this.totalSubscribers() === 0) this.stop();
	}

	snapshotSessions(): SessionState | null {
		return this.sessionCache;
	}

	private totalSubscribers(): number {
		return this.subscribers.size + this.paneSubscribers.size + this.sessionSubscribers.size;
	}

	snapshot(): Window[] {
		return this.cache;
	}

	getSession(): string {
		return this.session;
	}

	isMissing(): boolean {
		return this.tmuxMissing;
	}

	async ensureSession(): Promise<{ created: boolean }> {
		await this.configureShell();
		const has = await this.run(["has-session", "-t", this.session]);
		if (has.code === 0) return { created: false };
		const home = process.env.HOME || "/";
		await this.run([
			"new-session",
			"-d",
			"-s",
			this.session,
			"-c",
			home,
			this.loginShellCommand(),
		]);
		await this.bootstrapZshStartupIfPrivileged(0);
		return { created: true };
	}

	async moveWindow(from: number, to: number): Promise<void> {
		await this.run([
			"move-window",
			"-s",
			`${this.session}:${from}`,
			"-t",
			`${this.session}:${to}`,
		]);
		void this.tick();
	}

	async selectWindow(index: number): Promise<void> {
		await this.run(["select-window", "-t", `${this.session}:${index}`]);
		void this.tick();
	}

	async newWindow(): Promise<number | null> {
		const cwd = await this.resolveStartDir();
		const r = await this.run([
			"new-window",
			"-t",
			this.session,
			"-c",
			cwd,
			"-P",
			"-F",
			"#{window_index}",
		]);
		void this.tick();
		if (r.code !== 0) return null;
		const idx = Number(r.stdout.trim());
		if (!Number.isFinite(idx)) return null;
		await this.bootstrapZshStartupIfPrivileged(idx);
		return idx;
	}

	async newWindowAt(index: number): Promise<number | null> {
		const cwd = await this.resolveStartDir();
		const r = await this.run([
			"new-window",
			"-t",
			`${this.session}:${index}`,
			"-c",
			cwd,
			"-P",
			"-F",
			"#{window_index}",
			this.loginShellCommand(),
		]);
		void this.tick();
		if (r.code !== 0) return null;
		const idx = Number(r.stdout.trim());
		if (!Number.isFinite(idx)) return null;
		await this.bootstrapZshStartupIfPrivileged(idx);
		return idx;
	}

	private async configureShell(): Promise<void> {
		const shell = this.getShell();
		for (const key of TMUX_ENV_KEYS) {
			const value = process.env[key];
			if (value) await this.run(["set-environment", "-g", key, value]);
		}
		await this.run(["set-option", "-g", "default-shell", shell]);
		await this.run(["set-option", "-g", "default-command", this.loginShellCommand()]);
		await this.applyStatusColors();
	}

	private async applyStatusColors(): Promise<void> {
		const base = buildStatusFormat(false);
		const current = buildStatusFormat(true);
		await this.run(["set-option", "-g", "window-status-format", base]);
		await this.run(["set-option", "-g", "window-status-current-format", current]);
		await this.run(["set-option", "-g", "window-status-separator", ""]);
	}

	private getShell(): string {
		return process.env.SHELL || "/bin/zsh";
	}

	private loginShellCommand(): string {
		return `exec ${shellQuote(this.getShell())} -l -i`;
	}

	private async bootstrapZshStartupIfPrivileged(index: number): Promise<void> {
		if (!this.getShell().endsWith("zsh")) return;
		const target = `${this.session}:${index}`;
		await this.run(["send-keys", "-t", target, "-l", ` ${ZSH_PRIVILEGED_BOOTSTRAP}`]);
		await this.run(["send-keys", "-t", target, "C-m"]);
	}

	private async resolveStartDir(): Promise<string> {
		const r = await this.run([
			"display-message",
			"-p",
			"-t",
			this.session,
			"#{pane_current_path}",
		]);
		const path = r.stdout.trim();
		if (r.code === 0 && path) return path;
		return process.env.HOME || "/";
	}

	async killWindow(index: number): Promise<void> {
		await this.run(["kill-window", "-t", `${this.session}:${index}`]);
		void this.tick();
	}

	async dispatch(args: string[]): Promise<{ code: number; stderr: string }> {
		const r = await this.run(args);
		void this.tick();
		return { code: r.code, stderr: r.stderr };
	}

	async hasAttachedClient(): Promise<boolean> {
		const r = await this.run(["list-clients", "-t", this.session]);
		return r.code === 0 && r.stdout.trim().length > 0;
	}

	async hasAnyClient(): Promise<boolean> {
		const r = await this.run(["list-clients", "-F", "#{client_tty}"]);
		return r.code === 0 && r.stdout.trim().length > 0;
	}

	async getAttachedSession(): Promise<string | null> {
		const r = await this.run(["list-clients", "-F", "#{client_session}"]);
		if (r.code !== 0) return null;
		const first = r.stdout.split("\n").find((l) => l.trim().length > 0);
		return first ? first.trim() : null;
	}

	async switchClient(index: number): Promise<void> {
		await this.run(["switch-client", "-t", `${this.session}:${index}`]);
		void this.tick();
	}

	async refresh(): Promise<Window[]> {
		const r = await this.run(["list-windows", "-t", this.session, "-F", FORMAT]);
		const base = r.code === 0 ? parseWindows(r.stdout) : [];
		this.cache = await this.enrich(base);
		return this.cache;
	}

	async refreshAgents(): Promise<Window[]> {
		if (this.cache.length === 0) return this.cache;
		this.cache = await this.enrich(this.cache);
		return this.cache;
	}

	private async enrich(windows: Window[]): Promise<Window[]> {
		return Promise.all(
			windows.map(async (w) => {
				const [agent, branch] = await Promise.all([
					loadAgentStatus({
						session: this.session,
						windowIndex: w.index,
						active: w.active,
						command: w.command,
						paneId: w.paneId,
						panePid: w.panePid,
					}),
					w.path ? resolveGitBranch(w.path) : Promise.resolve(null),
				]);
				return { ...w, agent: agent ?? undefined, branch };
			}),
		);
	}

	private ensureRunning(): void {
		if (this.timer || this.totalSubscribers() === 0) return;
		this.timer = setInterval(() => void this.tick(), this.pollMs);
	}

	private stop(): void {
		if (this.timer) {
			clearInterval(this.timer);
			this.timer = null;
		}
	}

	private async tick(): Promise<void> {
		if (this.inFlight) {
			this.pending = true;
			return;
		}
		this.inFlight = true;
		try {
			const r = await this.run(["list-windows", "-t", this.session, "-F", FORMAT]);
			const base = r.code === 0 ? parseWindows(r.stdout) : [];
			this.cache = await this.enrich(base);
			for (const render of this.subscribers.values()) {
				try {
					await render(this.cache);
				} catch (err) {
						streamDeck.logger.warn(`render error: ${redactLog(err)}`);
				}
			}
			if (this.paneSubscribers.size > 0) {
				this.paneCache = await this.fetchPaneLayout();
				for (const render of this.paneSubscribers.values()) {
					try {
						await render(this.paneCache);
					} catch (err) {
						streamDeck.logger.warn(`pane render error: ${redactLog(err)}`);
					}
				}
			}
			if (this.sessionSubscribers.size > 0) {
				this.sessionCache = await this.fetchSessionState();
				for (const render of this.sessionSubscribers.values()) {
					try {
						await render(this.sessionCache);
					} catch (err) {
						streamDeck.logger.warn(`session render error: ${redactLog(err)}`);
					}
				}
			}
		} finally {
			this.inFlight = false;
		}
		if (this.pending) {
			this.pending = false;
			void this.tick();
		}
	}

	private async fetchPaneLayout(): Promise<PaneLayout | null> {
		const r = await this.run(["list-panes", "-t", this.session, "-F", PANE_FORMAT]);
		if (r.code !== 0) return null;
		return parsePanes(r.stdout);
	}

	private async fetchSessionState(): Promise<SessionState | null> {
		const sr = await this.run(["list-sessions", "-F", "#{session_name}"]);
		if (sr.code !== 0) return null;
		const sessions = sr.stdout
			.split("\n")
			.map((s) => s.trim())
			.filter((s) => s.length > 0);
		const cr = await this.run(["list-clients", "-F", "#{client_session}"]);
		const clientsBySession = new Map<string, number>();
		if (cr.code === 0) {
			for (const line of cr.stdout.split("\n")) {
				const name = line.trim();
				if (!name) continue;
				clientsBySession.set(name, (clientsBySession.get(name) ?? 0) + 1);
			}
		}
		return { sessions, clientsBySession };
	}

	private run(args: string[]): Promise<{ stdout: string; stderr: string; code: number }> {
		return new Promise((resolve) => {
			execFile("tmux", args, { timeout: 5000 }, (err, stdout, stderr) => {
				if (err) {
					const code = typeof (err as NodeJS.ErrnoException).code === "number"
						? ((err as unknown as { code: number }).code as number)
						: (err as NodeJS.ErrnoException).code === "ENOENT"
							? 127
							: 1;
					if ((err as NodeJS.ErrnoException).code === "ENOENT") {
						this.tmuxMissing = true;
						streamDeck.logger.warn(`tmux not found on PATH (args=${redactArgs(args)})`);
					} else if (stderr && !stderr.includes("no server running") && !stderr.includes("can't find session")) {
						streamDeck.logger.debug(`tmux ${redactArgs(args)} stderr: ${redactLog(stderr.trim())}`);
					}
					resolve({ stdout: String(stdout ?? ""), stderr: String(stderr ?? ""), code });
					return;
				}
				resolve({ stdout: String(stdout ?? ""), stderr: String(stderr ?? ""), code: 0 });
			});
		});
	}
}

export function parsePanes(stdout: string): PaneLayout | null {
	const panes: Pane[] = [];
	let windowWidth = 0;
	let windowHeight = 0;
	for (const line of stdout.split("\n")) {
		if (!line) continue;
		const parts = line.split(SEP);
		if (parts.length < 8) continue;
		const index = Number(parts[0]);
		const left = Number(parts[2]);
		const top = Number(parts[3]);
		const right = Number(parts[4]);
		const bottom = Number(parts[5]);
		const ww = Number(parts[6]);
		const wh = Number(parts[7]);
		if (![index, left, top, right, bottom, ww, wh].every(Number.isFinite)) continue;
		panes.push({
			index,
			active: parts[1] === "1",
			left,
			top,
			right,
			bottom,
		});
		windowWidth = Math.max(windowWidth, ww);
		windowHeight = Math.max(windowHeight, wh);
	}
	if (panes.length === 0) return null;
	return { panes, windowWidth, windowHeight };
}

export function parseWindows(stdout: string): Window[] {
	const out: Window[] = [];
	for (const line of stdout.split("\n")) {
		if (!line) continue;
		const parts = line.split(SEP);
		if (parts.length < 7) continue;
		const index = Number(parts[0]);
		const panePid = Number(parts[6]);
		if (!Number.isFinite(index)) continue;
		out.push({
			index,
			name: parts[1] ?? "",
			active: parts[2] === "1",
			command: parts[3] ?? "",
			path: parts[4] ?? "",
			paneId: parts[5] ?? "",
			panePid: Number.isFinite(panePid) ? panePid : null,
		});
	}
	return out;
}

function shellQuote(value: string): string {
	return `'${value.replaceAll("'", "'\\''")}'`;
}

function buildStatusFormat(current: boolean): string {
	const N = 16;
	const marker = current ? "*" : " ";
	let body = `#[default]${marker}#I:#W${marker}`;
	for (let i = N - 1; i >= 0; i--) {
		const color = SLOT_COLORS[i % SLOT_COLORS.length];
		const inner = `#[bg=${color} fg=#000000${current ? " bold" : ""}]${marker}#I:#W${marker}`;
		body = `#{?#{==:#I,${i}},${inner},${body}}`;
	}
	return body;
}

export const tmux = new Tmux();
