import streamDeck, {
	action,
	DidReceiveSettingsEvent,
	KeyAction,
	KeyDownEvent,
	KeyUpEvent,
	SingletonAction,
	WillAppearEvent,
	WillDisappearEvent,
} from "@elgato/streamdeck";
import { execFile } from "node:child_process";
import { tmux } from "../services/tmux.js";
import { renderSessionButton, renderSessionMessage } from "../render/session-svg.js";
import { SESSION_COMMANDS, DEFAULT_SESSION_COMMAND } from "../session-commands.js";
import { redactLog } from "../security.js";
import type { GlobalSettings, SessionCommandId, SessionSettings, SessionState } from "../types.js";

const ERROR_FLASH_MS = 1000;
const HOLD_PREVIEW_MS = 150;
const LONG_PRESS_MS = 500;
const CONFIRM_FLASH_MS = 200;
const ATTACH_DEBOUNCE_MS = 1000;

type ResolvedSettings = {
	command: SessionCommandId;
	target: string;
	newName: string;
};

// Tmux Session Command — runs a session-level command on a target session.
// Commands: switch, create, kill, rename, detach, kill-server, attach (toggle).
//   Short press: fire the command, unless command.longPress is true.
//   command.longPress === true (e.g. kill-server):
//     hold ≥ HOLD_PREVIEW_MS (150ms) → show hold-preview image
//     hold ≥ LONG_PRESS_MS   (500ms) → auto-fire on release
//     short release before 500ms     → no-op (safety, prevents accidental destructive ops)
//   "attach" toggles between attaching Ghostty to the session and detaching all clients;
//   debounced by ATTACH_DEBOUNCE_MS (1000ms) to avoid rapid-fire double-presses.
@action({ UUID: "com.tmux-plugin.streamdeck.session" })
export class SessionAction extends SingletonAction<SessionSettings> {
	private settingsByAction = new Map<string, ResolvedSettings>();
	private actionById = new Map<string, KeyAction<SessionSettings>>();
	private busy = new Set<string>();
	private pressed = new Set<string>();
	private holdPreview = new Set<string>();
	private holdTimer = new Map<string, NodeJS.Timeout>();
	private longArmed = new Set<string>();
	private lastImage = new Map<string, string>();
	private flashState = new Map<string, { until: number; image: string }>();
	private lastAttachAt = new Map<string, number>();

	override async onWillAppear(ev: WillAppearEvent<SessionSettings>): Promise<void> {
		if (!ev.action.isKey()) return;
		await this.applyGlobals();
		this.attach(ev.action, ev.payload.settings);
	}

	override onWillDisappear(ev: WillDisappearEvent<SessionSettings>): void {
		const id = ev.action.id;
		tmux.unsubscribeSessions(id);
		this.settingsByAction.delete(id);
		this.actionById.delete(id);
		this.busy.delete(id);
		this.pressed.delete(id);
		this.holdPreview.delete(id);
		this.longArmed.delete(id);
		const t = this.holdTimer.get(id);
		if (t) clearTimeout(t);
		const a = this.holdTimer.get(`${id}:arm`);
		if (a) clearTimeout(a);
		this.holdTimer.delete(id);
		this.holdTimer.delete(`${id}:arm`);
		this.lastImage.delete(id);
		this.flashState.delete(id);
		this.lastAttachAt.delete(id);
	}

	override async onDidReceiveSettings(ev: DidReceiveSettingsEvent<SessionSettings>): Promise<void> {
		if (!ev.action.isKey()) return;
		await this.applyGlobals();
		this.attach(ev.action, ev.payload.settings);
	}

	// Press start: re-render with pressed state. For long-press-required commands only:
	// arm preview + auto-fire timers.
	override onKeyDown(ev: KeyDownEvent<SessionSettings>): void {
		const id = ev.action.id;
		const s = this.settingsByAction.get(id);
		if (!s) return;
		const cmd = SESSION_COMMANDS[s.command];
		this.pressed.add(id);
		void this.renderNow(ev.action);

		if (cmd.longPress) {
			this.longArmed.delete(id);
			const previewTimer = setTimeout(() => {
				this.holdPreview.add(id);
				void this.renderNow(ev.action);
			}, HOLD_PREVIEW_MS);
			const armTimer = setTimeout(() => {
				this.longArmed.add(id);
				void this.fireLongPress(ev.action);
			}, LONG_PRESS_MS);
			this.holdTimer.set(id, previewTimer);
			this.holdTimer.set(`${id}:arm`, armTimer);
		}
	}

	// Release: clear timers. If command requires longPress, do nothing here (auto-fire already
	// ran on hold). Otherwise fire the command now.
	override async onKeyUp(ev: KeyUpEvent<SessionSettings>): Promise<void> {
		const id = ev.action.id;
		const s = this.settingsByAction.get(id);
		const previewTimer = this.holdTimer.get(id);
		const armTimer = this.holdTimer.get(`${id}:arm`);
		if (previewTimer) clearTimeout(previewTimer);
		if (armTimer) clearTimeout(armTimer);
		this.holdTimer.delete(id);
		this.holdTimer.delete(`${id}:arm`);
		this.holdPreview.delete(id);
		this.pressed.delete(id);

		if (!s) return;
		const cmd = SESSION_COMMANDS[s.command];
		this.longArmed.delete(id);

		if (cmd.longPress) {
			void this.renderNow(ev.action);
			return;
		}

		if (this.busy.has(id)) return;
		this.busy.add(id);
		try {
			await this.runCommand(ev.action, s, s.command);
		} finally {
			this.busy.delete(id);
			void this.renderNow(ev.action);
		}
	}

	private async fireLongPress(act: KeyAction<SessionSettings>): Promise<void> {
		const id = act.id;
		const s = this.settingsByAction.get(id);
		if (!s) return;
		if (this.busy.has(id)) return;
		this.busy.add(id);
		try {
			await this.runCommand(act, s, s.command);
			this.flashConfirm(act, s, s.command);
		} finally {
			this.busy.delete(id);
		}
	}

	private async runCommand(
		act: KeyAction<SessionSettings>,
		s: ResolvedSettings,
		cmdId: SessionCommandId,
	): Promise<void> {
		const cmd = SESSION_COMMANDS[cmdId];
		const target = s.target || (cmd.id === "detach" ? "" : tmux.getSession());

		if (cmd.needsTarget && !target) {
			this.flashError(act, "no\ntarget");
			return;
		}

		if (cmd.id === "attach") {
			await this.runAttachToggle(act, target);
			return;
		}

		let args: string[];
		if (cmd.id === "rename") {
			if (!s.newName) {
				this.flashError(act, "no\nnew name");
				return;
			}
			args = cmd.buildArgs(target, s.newName);
		} else {
			args = cmd.buildArgs(target);
		}

		try {
			const r = await tmux.dispatch(args);
			if (r.code !== 0) {
				streamDeck.logger.warn(`session ${cmd.id} failed: ${redactLog(r.stderr.trim())}`);
				const msg = /can't find session|no server running/i.test(r.stderr)
					? "no\nsession"
					: "failed";
				this.flashError(act, msg);
			}
		} catch (err) {
			streamDeck.logger.warn(`session action failed: ${redactLog(err)}`);
			if (act.isKey()) await act.showAlert();
		}
	}

	private async runAttachToggle(act: KeyAction<SessionSettings>, target: string): Promise<void> {
		const id = act.id;
		const last = this.lastAttachAt.get(id) ?? 0;
		if (Date.now() - last < ATTACH_DEBOUNCE_MS) {
			streamDeck.logger.debug(`attach toggle debounced (${id})`);
			return;
		}
		this.lastAttachAt.set(id, Date.now());

		const state = tmux.snapshotSessions();
		const count = state?.clientsBySession.get(target) ?? 0;

		if (count >= 1) {
			const r = await tmux.dispatch(["detach-client", "-s", target]);
			if (r.code !== 0) {
				streamDeck.logger.warn(`detach failed: ${redactLog(r.stderr.trim())}`);
				this.flashError(act, "failed");
			}
			return;
		}

		const exists = state?.sessions.includes(target) ?? false;
		if (!exists) {
			const r = await tmux.dispatch(["new-session", "-d", "-s", target, "-c", process.env.HOME || "/"]);
			if (r.code !== 0) {
				streamDeck.logger.warn(`new-session failed: ${redactLog(r.stderr.trim())}`);
				this.flashError(act, "failed");
				return;
			}
		}

		await new Promise<void>((resolve) => {
			execFile(
				"open",
				["-na", "Ghostty", "--args", "-e", "tmux", "attach", "-t", target],
				{ timeout: 5000 },
				(err, _stdout, stderr) => {
					if (err) {
						streamDeck.logger.warn(`attach failed: ${redactLog(stderr || err)}`);
						this.flashError(act, "ghostty\nfailed");
					}
					resolve();
				},
			);
		});
	}

	private flashError(act: KeyAction<SessionSettings>, text: string): void {
		const id = act.id;
		const url = renderSessionMessage(text);
		this.flashState.set(id, { until: Date.now() + ERROR_FLASH_MS, image: url });
		this.lastImage.set(id, url);
		void act.setImage(url);
		setTimeout(() => {
			this.flashState.delete(id);
			void this.renderNow(act);
		}, ERROR_FLASH_MS);
	}

	private flashConfirm(act: KeyAction<SessionSettings>, s: ResolvedSettings, cmdId: SessionCommandId): void {
		const id = act.id;
		const cmd = SESSION_COMMANDS[cmdId];
		const target = s.target || tmux.getSession();
		const url = renderSessionButton({
			cmd,
			target,
			state: tmux.snapshotSessions(),
			confirmFlash: true,
		});
		this.flashState.set(id, { until: Date.now() + CONFIRM_FLASH_MS, image: url });
		this.lastImage.set(id, url);
		void act.setImage(url);
		setTimeout(() => {
			this.flashState.delete(id);
			void this.renderNow(act);
		}, CONFIRM_FLASH_MS);
	}

	private attach(act: KeyAction<SessionSettings>, settings: SessionSettings | undefined): void {
		const resolved = sanitize(settings);
		this.settingsByAction.set(act.id, resolved);
		this.actionById.set(act.id, act);
		this.lastImage.delete(act.id);
		void act.setTitle("");
		tmux.subscribeSessions(act.id, (state) => this.render(act, state));
	}

	private async render(act: KeyAction<SessionSettings>, state: SessionState | null): Promise<void> {
		const id = act.id;
		const flash = this.flashState.get(id);
		if (flash && Date.now() < flash.until) return;
		const s = this.settingsByAction.get(id);
		if (!s) return;
		const cmd = SESSION_COMMANDS[s.command];
		const target = s.target || tmux.getSession();
		const url = renderSessionButton({
			cmd,
			target,
			state,
			pressed: this.pressed.has(id),
			holdPreview: this.holdPreview.has(id),
		});
		if (this.lastImage.get(id) === url) return;
		this.lastImage.set(id, url);
		await act.setImage(url);
	}

	private async renderNow(act: KeyAction<SessionSettings>): Promise<void> {
		await this.render(act, tmux.snapshotSessions());
	}

	private async applyGlobals(): Promise<void> {
		try {
			const g = await streamDeck.settings.getGlobalSettings<GlobalSettings>();
			let session = (g.session ?? "").trim();
			if (!session) {
				const attached = await tmux.getAttachedSession();
				session = attached ?? "main";
			}
			tmux.setSession(session);
			tmux.setPollMs(g.pollMs ?? 2000);
		} catch (err) {
			streamDeck.logger.warn(`global settings load failed: ${redactLog(err)}`);
		}
	}
}

function sanitize(s: SessionSettings | undefined): ResolvedSettings {
	const cmd = s?.command && s.command in SESSION_COMMANDS ? s.command : DEFAULT_SESSION_COMMAND;
	const target = (s?.target ?? "").trim();
	const newName = (s?.newName ?? "").trim();
	return { command: cmd, target, newName };
}
