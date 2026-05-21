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
import { spawnZed } from "../services/editor.js";
import { renderEditorButton, renderEditorMessage } from "../render/editor-svg.js";
import { redactLog } from "../security.js";
import type { EditorSettings, GlobalSettings, Window } from "../types.js";

const ERROR_FLASH_MS = 1000;

// Tmux Open in Zed — opens the active tmux pane's working directory in the Zed editor.
//   Short press only (no long-press behavior).
//   On release: queries `tmux display-message -p '#{pane_current_path}'`, then `spawnZed(cwd)`.
//   Falls back to $HOME if no path is reported. Flashes an error if tmux or Zed is missing.
@action({ UUID: "com.tmux-plugin.streamdeck.editor" })
export class EditorAction extends SingletonAction<EditorSettings> {
	private pressed = new Set<string>();
	private busy = new Set<string>();
	private lastImage = new Map<string, string>();
	private flashUntil = new Map<string, number>();

	override async onWillAppear(ev: WillAppearEvent<EditorSettings>): Promise<void> {
		if (!ev.action.isKey()) return;
		await this.applyGlobals();
		this.attach(ev.action);
	}

	override onWillDisappear(ev: WillDisappearEvent<EditorSettings>): void {
		const id = ev.action.id;
		tmux.unsubscribe(id);
		this.pressed.delete(id);
		this.busy.delete(id);
		this.lastImage.delete(id);
		this.flashUntil.delete(id);
	}

	override async onDidReceiveSettings(ev: DidReceiveSettingsEvent<EditorSettings>): Promise<void> {
		if (!ev.action.isKey()) return;
		await this.applyGlobals();
		tmux.unsubscribe(ev.action.id);
		this.lastImage.delete(ev.action.id);
		this.attach(ev.action);
	}

	// Press start: visual feedback only — re-render with pressed state. No timers.
	override onKeyDown(ev: KeyDownEvent<EditorSettings>): void {
		const id = ev.action.id;
		this.pressed.add(id);
		void this.renderNow(ev.action);
	}

	// Release: launch Zed at the active pane's cwd. busy flag prevents re-entry while spawning.
	override async onKeyUp(ev: KeyUpEvent<EditorSettings>): Promise<void> {
		const id = ev.action.id;
		this.pressed.delete(id);
		void this.renderNow(ev.action);
		if (this.busy.has(id)) return;
		this.busy.add(id);
		try {
			await this.runOpen(ev.action);
		} finally {
			this.busy.delete(id);
		}
	}

	private async runOpen(act: KeyAction<EditorSettings>): Promise<void> {
		if (tmux.isMissing()) {
			this.flash(act, "tmux not\nfound");
			return;
		}
		if (!(await this.preflightZed())) {
			this.flash(act, "zed not\nfound");
			return;
		}
		const session = tmux.getSession();
		const result = await this.fetchActivePath(session);
		if (!result.ok) {
			this.flash(act, "no session");
			return;
		}
		const cwd = result.path ?? process.env.HOME ?? "/";
		spawnZed(cwd);
	}

	private preflightZed(): Promise<boolean> {
		return new Promise((resolve) => {
			execFile("which", ["zed"], { timeout: 2000 }, (err) => resolve(!err));
		});
	}

	private fetchActivePath(session: string): Promise<{ ok: true; path: string | null } | { ok: false }> {
		return new Promise((resolve) => {
			execFile(
				"tmux",
				["display-message", "-p", "-t", session, "#{pane_current_path}"],
				{ timeout: 5000 },
				(err, stdout) => {
					if (err) {
						resolve({ ok: false });
						return;
					}
					const out = String(stdout ?? "").trim();
					resolve({ ok: true, path: out || null });
				},
			);
		});
	}

	private flash(act: KeyAction<EditorSettings>, text: string): void {
		const id = act.id;
		const url = renderEditorMessage(text);
		this.flashUntil.set(id, Date.now() + ERROR_FLASH_MS);
		this.lastImage.set(id, url);
		void act.setImage(url);
		setTimeout(() => {
			this.flashUntil.delete(id);
			void this.renderNow(act);
		}, ERROR_FLASH_MS);
	}

	private attach(act: KeyAction<EditorSettings>): void {
		this.lastImage.delete(act.id);
		void act.setTitle("");
		tmux.subscribe(act.id, (windows) => this.render(act, windows));
	}

	private async render(act: KeyAction<EditorSettings>, windows: Window[]): Promise<void> {
		const id = act.id;
		const until = this.flashUntil.get(id);
		if (until && Date.now() < until) return;
		const cwd = pickActivePath(windows);
		const url = renderEditorButton({ cwd, pressed: this.pressed.has(id) });
		if (this.lastImage.get(id) === url) return;
		this.lastImage.set(id, url);
		await act.setImage(url);
	}

	private async renderNow(act: KeyAction<EditorSettings>): Promise<void> {
		await this.render(act, tmux.snapshot());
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

function pickActivePath(windows: Window[]): string | null {
	const active = windows.find((w) => w.active);
	const path = active?.path;
	return path ? path : null;
}
