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
import { tmux } from "../services/tmux.js";
import { renderPaneButton, renderMessage } from "../render/pane-svg.js";
import { PANE_COMMANDS, DEFAULT_PANE_COMMAND } from "../pane-commands.js";
import { redactLog } from "../security.js";
import type { GlobalSettings, PaneCommandId, PaneLayout, PaneSettings } from "../types.js";

const ERROR_FLASH_MS = 1000;
const KILL_HOLD_PREVIEW_MS = 150;
const KILL_LONG_PRESS_MS = 500;
const KILL_FLASH_MS = 200;

// Tmux Pane Command — runs a configured pane command on the active session.
// Commands: split-h, split-v, navigate (up/down/left/right), zoom, kill, swap, resize, etc.
//   Most commands: fire on short press (keyUp).
//   "kill" is special — hold-to-fire:
//     hold ≥ KILL_HOLD_PREVIEW_MS (150ms) → show kill-preview image
//     hold ≥ KILL_LONG_PRESS_MS    (500ms) → auto-fire kill (don't wait for release)
//     short release before 500ms  → no-op (safety)
@action({ UUID: "com.tmux-plugin.streamdeck.pane" })
export class PaneAction extends SingletonAction<PaneSettings> {
	private commandByAction = new Map<string, PaneCommandId>();
	private actionById = new Map<string, KeyAction<PaneSettings>>();
	private busy = new Set<string>();
	private pressed = new Set<string>();
	private holdPreview = new Set<string>();
	private holdTimer = new Map<string, NodeJS.Timeout>();
	private killArmed = new Set<string>();
	private suppressUntil = new Map<string, number>();
	private lastImage = new Map<string, string>();
	private flashState = new Map<string, { until: number; image: string }>();

	override async onWillAppear(ev: WillAppearEvent<PaneSettings>): Promise<void> {
		if (!ev.action.isKey()) return;
		await this.applyGlobals();
		this.attach(ev.action, ev.payload.settings?.command);
	}

	override onWillDisappear(ev: WillDisappearEvent<PaneSettings>): void {
		const id = ev.action.id;
		tmux.unsubscribePanes(id);
		this.commandByAction.delete(id);
		this.actionById.delete(id);
		this.busy.delete(id);
		this.pressed.delete(id);
		this.holdPreview.delete(id);
		this.killArmed.delete(id);
		const t = this.holdTimer.get(id);
		if (t) clearTimeout(t);
		this.holdTimer.delete(id);
		this.suppressUntil.delete(id);
		this.lastImage.delete(id);
		this.flashState.delete(id);
	}

	override async onDidReceiveSettings(ev: DidReceiveSettingsEvent<PaneSettings>): Promise<void> {
		if (!ev.action.isKey()) return;
		await this.applyGlobals();
		this.attach(ev.action, ev.payload.settings?.command);
	}

	// Press start: re-render with pressed state. For "kill" only: arm preview + auto-fire timers.
	override onKeyDown(ev: KeyDownEvent<PaneSettings>): void {
		const id = ev.action.id;
		const cmdId = this.commandByAction.get(id) ?? DEFAULT_PANE_COMMAND;
		this.pressed.add(id);
		void this.renderNow(ev.action);

		if (cmdId === "kill") {
			this.killArmed.delete(id);
			const previewTimer = setTimeout(() => {
				this.holdPreview.add(id);
				void this.renderNow(ev.action);
			}, KILL_HOLD_PREVIEW_MS);
			const armTimer = setTimeout(() => {
				this.killArmed.add(id);
				void this.fireKill(ev.action);
			}, KILL_LONG_PRESS_MS);
			this.holdTimer.set(id, previewTimer);
			this.holdTimer.set(`${id}:arm`, armTimer);
		}
	}

	// Release: clear hold timers; for "kill" the auto-fire already ran (or was cancelled);
	// for everything else fire the command now.
	override async onKeyUp(ev: KeyUpEvent<PaneSettings>): Promise<void> {
		const id = ev.action.id;
		const cmdId = this.commandByAction.get(id) ?? DEFAULT_PANE_COMMAND;
		const previewTimer = this.holdTimer.get(id);
		const armTimer = this.holdTimer.get(`${id}:arm`);
		if (previewTimer) clearTimeout(previewTimer);
		if (armTimer) clearTimeout(armTimer);
		this.holdTimer.delete(id);
		this.holdTimer.delete(`${id}:arm`);
		this.holdPreview.delete(id);
		this.pressed.delete(id);

		if (cmdId === "kill") {
			const fired = this.killArmed.delete(id);
			void this.renderNow(ev.action);
			if (!fired) return;
			return;
		}

		if (this.busy.has(id)) return;
		this.busy.add(id);
		try {
			await this.runCommand(ev.action, cmdId);
		} finally {
			this.busy.delete(id);
			void this.renderNow(ev.action);
		}
	}

	private async fireKill(act: KeyAction<PaneSettings>): Promise<void> {
		const id = act.id;
		if (this.busy.has(id)) return;
		this.busy.add(id);
		try {
			await this.runCommand(act, "kill");
			this.flashConfirm(act);
		} finally {
			this.busy.delete(id);
		}
	}

	private async runCommand(act: KeyAction<PaneSettings>, cmdId: PaneCommandId): Promise<void> {
		const def = PANE_COMMANDS[cmdId];
		const session = tmux.getSession();
		try {
			const r = await tmux.dispatch([...def.args, "-t", session]);
			if (r.code !== 0) {
				streamDeck.logger.warn(`pane ${cmdId} failed: ${redactLog(r.stderr.trim())}`);
				this.flashError(act, "no\nsession");
			}
		} catch (err) {
			streamDeck.logger.warn(`pane action failed: ${redactLog(err)}`);
			if (act.isKey()) await act.showAlert();
		}
	}

	private flashError(act: KeyAction<PaneSettings>, text: string): void {
		const id = act.id;
		const url = renderMessage(text);
		this.flashState.set(id, { until: Date.now() + ERROR_FLASH_MS, image: url });
		this.lastImage.set(id, url);
		void act.setImage(url);
		setTimeout(() => {
			this.flashState.delete(id);
			void this.renderNow(act);
		}, ERROR_FLASH_MS);
	}

	private flashConfirm(act: KeyAction<PaneSettings>): void {
		const id = act.id;
		const cmdId = this.commandByAction.get(id) ?? DEFAULT_PANE_COMMAND;
		const layout = tmux.snapshotPanes();
		const url = renderPaneButton({
			cmd: PANE_COMMANDS[cmdId],
			layout,
			confirmFlash: true,
		});
		this.flashState.set(id, { until: Date.now() + KILL_FLASH_MS, image: url });
		this.lastImage.set(id, url);
		void act.setImage(url);
		setTimeout(() => {
			this.flashState.delete(id);
			void this.renderNow(act);
		}, KILL_FLASH_MS);
	}

	private attach(act: KeyAction<PaneSettings>, cmdInput: PaneCommandId | undefined): void {
		const cmdId = sanitizeCommand(cmdInput);
		this.commandByAction.set(act.id, cmdId);
		this.actionById.set(act.id, act);
		this.lastImage.delete(act.id);
		void act.setTitle("");
		tmux.subscribePanes(act.id, (layout) => this.render(act, cmdId, layout));
	}

	private async render(act: KeyAction<PaneSettings>, cmdId: PaneCommandId, layout: PaneLayout | null): Promise<void> {
		const id = act.id;
		const flash = this.flashState.get(id);
		if (flash && Date.now() < flash.until) return;
		const url = renderPaneButton({
			cmd: PANE_COMMANDS[cmdId],
			layout,
			pressed: this.pressed.has(id),
			holdPreview: this.holdPreview.has(id),
		});
		if (this.lastImage.get(id) === url) return;
		this.lastImage.set(id, url);
		await act.setImage(url);
	}

	private async renderNow(act: KeyAction<PaneSettings>): Promise<void> {
		const id = act.id;
		const cmdId = this.commandByAction.get(id) ?? DEFAULT_PANE_COMMAND;
		await this.render(act, cmdId, tmux.snapshotPanes());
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

function sanitizeCommand(v: unknown): PaneCommandId {
	if (typeof v === "string" && v in PANE_COMMANDS) return v as PaneCommandId;
	return DEFAULT_PANE_COMMAND;
}
