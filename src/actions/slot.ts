import * as path from "node:path";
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
import { activate, openAttached } from "../services/ghostty.js";
import { renderEmpty, renderFilled, renderKilled, renderMessage } from "../render/slot-svg.js";
import { slotColor } from "../colors.js";
import { redactLog } from "../security.js";
import type { GlobalSettings, SlotSettings, Window } from "../types.js";

const HOLD_PREVIEW_MS = 200;
const LONG_PRESS_MS = 500;
const KILL_FLASH_MS = 100;
const ERROR_FLASH_MS = 1000;
const MARQUEE_FRAME_MS = 250;

// Tmux Window Slot — maps a Stream Deck key to tmux window index N.
//   Short press (< LONG_PRESS_MS): switch to window N, or create it if missing.
//   Hold ≥ HOLD_PREVIEW_MS (200ms): show kill-preview image (visual warning).
//   Hold ≥ LONG_PRESS_MS (500ms): kill window N on release.
@action({ UUID: "com.tmux-plugin.streamdeck.slot" })
export class SlotAction extends SingletonAction<SlotSettings> {
	private actionById = new Map<string, KeyAction<SlotSettings>>();
	private keyDownAt = new Map<string, number>();
	private lastImage = new Map<string, string>();
	private slotByAction = new Map<string, number>();
	private suppressUntil = new Map<string, number>();
	private holdTimer = new Map<string, NodeJS.Timeout>();
	private holdPreview = new Set<string>();
	private keyBusy = new Set<string>();
	private animationTimer: NodeJS.Timeout | null = null;
	private animationInFlight = false;

	override async onWillAppear(ev: WillAppearEvent<SlotSettings>): Promise<void> {
		if (!ev.action.isKey()) return;
		await this.applyGlobals();
		this.attach(ev.action, ev.payload.settings?.slot);
	}

	override onWillDisappear(ev: WillDisappearEvent<SlotSettings>): void {
		const id = ev.action.id;
		tmux.unsubscribe(id);
		this.actionById.delete(id);
		this.keyDownAt.delete(id);
		this.lastImage.delete(id);
		this.slotByAction.delete(id);
		this.suppressUntil.delete(id);
		const t = this.holdTimer.get(id);
		if (t) clearTimeout(t);
		this.holdTimer.delete(id);
		this.holdPreview.delete(id);
		this.keyBusy.delete(id);
		this.stopAnimationIfIdle();
	}

	override async onDidReceiveSettings(ev: DidReceiveSettingsEvent<SlotSettings>): Promise<void> {
		if (!ev.action.isKey()) return;
		await this.applyGlobals();
		tmux.unsubscribe(ev.action.id);
		this.lastImage.delete(ev.action.id);
		this.attach(ev.action, ev.payload.settings?.slot);
	}

	// Press start: record time and arm a HOLD_PREVIEW_MS timer that swaps in the kill-preview image.
	override onKeyDown(ev: KeyDownEvent<SlotSettings>): void {
		const id = ev.action.id;
		this.keyDownAt.set(id, Date.now());
		const slot = this.slotByAction.get(id);
		if (slot == null) return;
		const prev = this.holdTimer.get(id);
		if (prev) clearTimeout(prev);
		const timer = setTimeout(() => {
			this.holdTimer.delete(id);
			const win = tmux.snapshot().find((w) => w.index === slot);
			if (!win) return;
			const url = renderKilled();
			this.holdPreview.add(id);
			this.lastImage.set(id, url);
			void ev.action.setImage(url);
		}, HOLD_PREVIEW_MS);
		this.holdTimer.set(id, timer);
	}

	// Release: if held ≥ LONG_PRESS_MS → kill window; else → switch to (or create) window N
	// and attach the Ghostty terminal if no client is currently attached to this tmux session.
	override async onKeyUp(ev: KeyUpEvent<SlotSettings>): Promise<void> {
		const id = ev.action.id;
		const pendingTimer = this.holdTimer.get(id);
		if (pendingTimer) {
			clearTimeout(pendingTimer);
			this.holdTimer.delete(id);
		}
		const previewWasShown = this.holdPreview.delete(id);

		if (this.keyBusy.has(id)) return;
		this.keyBusy.add(id);

		const start = this.keyDownAt.get(id);
		this.keyDownAt.delete(id);
		const longPress = !!start && Date.now() - start >= LONG_PRESS_MS;
		const slot = this.slotByAction.get(id) ?? 1;

		try {
			if (!longPress && previewWasShown) {
				this.lastImage.delete(id);
				await this.render(ev.action, slot, tmux.snapshot());
			}

			const { created } = await tmux.ensureSession();
			const windows = await tmux.refresh();
			const win = windows.find((w) => w.index === slot) ?? null;

			if (longPress) {
				if (win) {
					await tmux.killWindow(win.index);
					const url = renderKilled();
					this.lastImage.set(id, url);
					this.suppressUntil.set(id, Date.now() + KILL_FLASH_MS);
					await ev.action.setImage(url);
					setTimeout(() => {
						this.suppressUntil.delete(id);
						this.lastImage.delete(id);
						void tmux.refresh();
					}, KILL_FLASH_MS);
				}
				return;
			}

			let targetIndex: number | null = null;
			if (win) {
				targetIndex = win.index;
				await tmux.selectWindow(win.index);
			} else if (created && slot !== 0) {
				await tmux.moveWindow(0, slot);
				targetIndex = slot;
			} else {
				targetIndex = await tmux.newWindowAt(slot);
			}

			const hasClient = await tmux.hasAnyClient();
			if (hasClient) {
				if (targetIndex != null) await tmux.switchClient(targetIndex);
				await activate();
			} else {
				const ok = await openAttached(tmux.getSession());
				if (!ok) this.flashMessage(ev.action, "Ghostty\nnot found");
			}
		} catch (err) {
			streamDeck.logger.warn(`keyUp action failed: ${redactLog(err)}`);
			if (ev.action.isKey()) await ev.action.showAlert();
		} finally {
			this.keyBusy.delete(id);
		}
	}

	private flashMessage(act: KeyAction<SlotSettings>, text: string): void {
		const id = act.id;
		const url = renderMessage(text);
		this.lastImage.set(id, url);
		this.suppressUntil.set(id, Date.now() + ERROR_FLASH_MS);
		void act.setImage(url);
		setTimeout(() => {
			this.suppressUntil.delete(id);
			this.lastImage.delete(id);
		}, ERROR_FLASH_MS);
	}

	private attach(act: KeyAction<SlotSettings>, slotInput: number | undefined): void {
		const slot = sanitizeSlot(slotInput);
		this.actionById.set(act.id, act);
		this.slotByAction.set(act.id, slot);
		void act.setTitle("");
		tmux.subscribe(act.id, (windows) => this.render(act, slot, windows));
		this.ensureAnimationRunning();
	}

	private async render(act: KeyAction<SlotSettings>, slot: number, windows: Window[]): Promise<void> {
		const suppress = this.suppressUntil.get(act.id);
		if (suppress && Date.now() < suppress) return;
		if (this.holdPreview.has(act.id)) return;
		if (tmux.isMissing()) {
			const url = renderMessage("tmux\nnot found");
			if (this.lastImage.get(act.id) === url) return;
			this.lastImage.set(act.id, url);
			await act.setImage(url);
			return;
		}
		const w = windows.find((win) => win.index === slot);
		const color = slotColor(slot);
		const cwd = w ? cwdBasename(w.path, w.name) : "";
		const url = w
			? renderFilled({ cwd, branch: w.branch ?? null, active: w.active, color, timeMs: Date.now(), agent: w.agent })
			: renderEmpty(slot, color);
		if (this.lastImage.get(act.id) === url) return;
		this.lastImage.set(act.id, url);
		await act.setImage(url);
	}

	private ensureAnimationRunning(): void {
		if (this.animationTimer) return;
		this.animationTimer = setInterval(() => void this.renderAnimationFrame(), MARQUEE_FRAME_MS);
	}

	private stopAnimationIfIdle(): void {
		if (this.slotByAction.size > 0 || !this.animationTimer) return;
		clearInterval(this.animationTimer);
		this.animationTimer = null;
	}

	private async renderAnimationFrame(): Promise<void> {
		if (this.animationInFlight) return;
		const windows = await tmux.refreshAgents();
		if (windows.length === 0) return;

		this.animationInFlight = true;
		try {
			for (const [id, act] of this.actionById) {
				const slot = this.slotByAction.get(id);
				if (slot == null) continue;
				await this.render(act, slot, windows);
			}
		} catch (err) {
			streamDeck.logger.warn(`animation render error: ${redactLog(err)}`);
		} finally {
			this.animationInFlight = false;
		}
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

function sanitizeSlot(v: unknown): number {
	const n = typeof v === "number" ? v : Number(v);
	if (!Number.isFinite(n) || n < 0) return 0;
	return Math.floor(n);
}

function cwdBasename(p: string, fallback: string): string {
	if (!p) return fallback || "";
	const base = path.basename(p);
	if (!base || base === "/" || base === ".") return fallback || base;
	return base;
}
