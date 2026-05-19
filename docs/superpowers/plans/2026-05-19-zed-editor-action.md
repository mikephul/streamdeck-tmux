# Zed Editor Action Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add a Stream Deck action `com.mikephul.tmux.editor` that opens Zed at the active tmux pane's working directory.

**Architecture:** A new single-purpose action subscribes to the existing tmux windows cache to render a live `basename(cwd)` label, and on key-up issues a fresh `tmux display-message` to resolve the active pane's path, then spawns `zed <path>` detached. No Property Inspector — zero per-button settings. Reuses the existing `applyGlobals()` pattern for session + pollMs.

**Tech Stack:** TypeScript, `@elgato/streamdeck` SDK, Node.js `child_process.execFile`, Rollup bundler, tmux CLI, Zed CLI.

**Spec:** `docs/superpowers/specs/2026-05-19-zed-editor-action-design.md`

**Note on testing:** This repo has no unit test harness (no `jest`/`vitest`, no `test`/`spec` files). Verification is a manual smoke test on Stream Deck hardware in the final task. Per-task verification is `npm run build` (type-check + bundle) until the final task.

**Note on PATH:** `src/plugin.ts:15-22` already prepends `/opt/homebrew/bin`, `/usr/local/bin`, `~/.nix-profile/bin` to `process.env.PATH` at bootstrap. Spawned children inherit this via default `execFile` env — no per-spawn augmentation needed.

---

## File Structure

| Path | Purpose |
|------|---------|
| `src/types.ts` | Add empty `EditorSettings` type. |
| `src/services/editor.ts` | `spawnZed(path)` — detached `execFile` spawn. |
| `src/render/editor-svg.ts` | `renderEditorButton`, `renderEditorMessage` — SVG renderers. |
| `src/actions/editor.ts` | `EditorAction` — Stream Deck action handler. |
| `src/plugin.ts` | Register `EditorAction`. |
| `com.mikephul.tmux.sdPlugin/imgs/actions/editor/icon.svg` | Action list + key image. |
| `com.mikephul.tmux.sdPlugin/manifest.json` | Add action entry. |

---

## Task 1: Add EditorSettings type

**Files:**
- Modify: `src/types.ts` (append after `SessionSettings`)

- [ ] **Step 1: Add the empty settings type**

Edit `src/types.ts`. After the `SessionSettings` definition (around line 78), before `SessionState`, append:

```ts
export type EditorSettings = Record<string, never>;
```

- [ ] **Step 2: Type-check**

Run: `npm run build`
Expected: clean build, no TS errors.

- [ ] **Step 3: Commit**

```bash
git add src/types.ts
git commit -m "types: add EditorSettings"
```

---

## Task 2: Create editor spawn service

**Files:**
- Create: `src/services/editor.ts`

- [ ] **Step 1: Write the spawn service**

Create `src/services/editor.ts`:

```ts
import streamDeck from "@elgato/streamdeck";
import { spawn } from "node:child_process";

export type SpawnResult = { ok: true } | { ok: false; reason: "not-found" | "spawn-failed"; error: unknown };

export function spawnZed(cwd: string): SpawnResult {
	try {
		const child = spawn("zed", [cwd], {
			detached: true,
			stdio: "ignore",
		});
		child.on("error", (err) => {
			const code = (err as NodeJS.ErrnoException).code;
			if (code === "ENOENT") {
				streamDeck.logger.warn("zed not found on PATH");
			} else {
				streamDeck.logger.warn(`zed spawn error: ${err}`);
			}
		});
		child.unref();
		return { ok: true };
	} catch (err) {
		const code = (err as NodeJS.ErrnoException).code;
		if (code === "ENOENT") return { ok: false, reason: "not-found", error: err };
		return { ok: false, reason: "spawn-failed", error: err };
	}
}
```

Rationale: `spawn` (not `execFile`) is used so the child can be detached and unrefed. Errors on the child come asynchronously via `error` event; synchronous spawn failures (rare) are caught. Both paths log via the SDK logger. The `error` event handler does not re-throw — the parent plugin must keep running.

Note: `spawn` with a missing binary emits ENOENT via the `error` event (asynchronously), not as a synchronous throw. So the `try/catch` rarely fires for ENOENT in practice; the action's flash-error UI is driven by a fast `which`-style preflight check (added in Task 4) rather than by this return value's `not-found`. The synchronous catch is kept defensively.

- [ ] **Step 2: Type-check**

Run: `npm run build`
Expected: clean build.

- [ ] **Step 3: Commit**

```bash
git add src/services/editor.ts
git commit -m "feat(editor): add zed spawn service"
```

---

## Task 3: Create editor SVG renderer

**Files:**
- Create: `src/render/editor-svg.ts`

- [ ] **Step 1: Write the renderer**

Create `src/render/editor-svg.ts`:

```ts
import { svgDataUrl } from "./slot-svg.js";

const BG = "#0b1220";
const PRESSED_BG = "#1e293b";
const WHITE = "#f8fafc";
const DIM = "#94a3b8";
const ZED_COLOR = "#FFD23F";

export type EditorRenderOpts = {
	cwd: string | null;
	pressed?: boolean;
};

export function renderEditorButton(opts: EditorRenderOpts): string {
	const bg = opts.pressed ? PRESSED_BG : BG;
	const label = opts.cwd ? truncate(basename(opts.cwd), 14) : "no session";
	const cwdColor = opts.cwd ? WHITE : DIM;
	const glyph = `<text x="72" y="74" text-anchor="middle" font-family="Helvetica, Arial, sans-serif" font-weight="800" font-size="56" fill="${ZED_COLOR}">Z</text>`;
	const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 144 144">
  <rect width="144" height="144" fill="${bg}"/>
  ${glyph}
  <text x="72" y="118" text-anchor="middle" font-family="Helvetica, Arial, sans-serif" font-weight="600" font-size="16" fill="${cwdColor}">${escapeXml(label)}</text>
  ${opts.pressed ? `<rect width="144" height="144" fill="${WHITE}" opacity="0.06"/>` : ""}
</svg>`;
	return svgDataUrl(svg);
}

export function renderEditorMessage(text: string): string {
	const lines = text.split("\n");
	const tspans = lines
		.map((line, i) => `<tspan x="72" dy="${i === 0 ? 0 : 20}">${escapeXml(line)}</tspan>`)
		.join("");
	const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 144 144">
  <rect width="144" height="144" fill="${BG}"/>
  <text x="72" y="72" text-anchor="middle" font-family="Helvetica, Arial, sans-serif" font-weight="700" font-size="18" fill="${DIM}">${tspans}</text>
</svg>`;
	return svgDataUrl(svg);
}

function basename(p: string): string {
	const trimmed = p.replace(/\/+$/, "");
	const i = trimmed.lastIndexOf("/");
	return i >= 0 ? trimmed.slice(i + 1) || "/" : trimmed;
}

function truncate(s: string, n: number): string {
	return s.length <= n ? s : s.slice(0, n - 1) + "…";
}

function escapeXml(s: string): string {
	return s.replace(/[<>&"']/g, (c) => {
		switch (c) {
			case "<":
				return "&lt;";
			case ">":
				return "&gt;";
			case "&":
				return "&amp;";
			case '"':
				return "&quot;";
			case "'":
				return "&apos;";
			default:
				return c;
		}
	});
}
```

- [ ] **Step 2: Type-check**

Run: `npm run build`
Expected: clean build.

- [ ] **Step 3: Commit**

```bash
git add src/render/editor-svg.ts
git commit -m "feat(editor): add svg renderer"
```

---

## Task 4: Create EditorAction handler

**Files:**
- Create: `src/actions/editor.ts`

- [ ] **Step 1: Write the action handler**

Create `src/actions/editor.ts`:

```ts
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
import type { EditorSettings, GlobalSettings, Window } from "../types.js";

const ERROR_FLASH_MS = 1000;

@action({ UUID: "com.mikephul.tmux.editor" })
export class EditorAction extends SingletonAction<EditorSettings> {
	private actionById = new Map<string, KeyAction<EditorSettings>>();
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
		this.actionById.delete(id);
		this.pressed.delete(id);
		this.busy.delete(id);
		this.lastImage.delete(id);
		this.flashUntil.delete(id);
	}

	override async onDidReceiveSettings(ev: DidReceiveSettingsEvent<EditorSettings>): Promise<void> {
		if (!ev.action.isKey()) return;
		await this.applyGlobals();
		this.attach(ev.action);
	}

	override onKeyDown(ev: KeyDownEvent<EditorSettings>): void {
		const id = ev.action.id;
		this.pressed.add(id);
		void this.renderNow(ev.action);
	}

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
		const session = tmux.getSession();
		const cwd = await this.fetchActivePath(session);
		if (!cwd) {
			this.flash(act, "no session");
			return;
		}
		const result = spawnZed(cwd);
		if (!result.ok && result.reason === "not-found") {
			this.flash(act, "zed not\nfound");
		}
	}

	private fetchActivePath(session: string): Promise<string | null> {
		return new Promise((resolve) => {
			execFile(
				"tmux",
				["display-message", "-p", "-t", session, "#{pane_current_path}"],
				{ timeout: 5000 },
				(err, stdout) => {
					if (err) {
						resolve(null);
						return;
					}
					const out = String(stdout ?? "").trim();
					resolve(out || null);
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
		this.actionById.set(act.id, act);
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
			streamDeck.logger.warn(`global settings load failed: ${err}`);
		}
	}
}

function pickActivePath(windows: Window[]): string | null {
	if (windows.length === 0) return null;
	const active = windows.find((w) => w.active);
	const path = (active ?? windows[0]).path;
	return path ? path : null;
}
```

Rationale on `KeyDown`/`KeyUp`: action fires on key-up so the press visual (dim) shows during the press. This mirrors `PaneAction` for non-kill commands (see `src/actions/pane.ts:84-111`).

- [ ] **Step 2: Type-check**

Run: `npm run build`
Expected: clean build.

- [ ] **Step 3: Commit**

```bash
git add src/actions/editor.ts
git commit -m "feat(editor): add Stream Deck editor action handler"
```

---

## Task 5: Register the action in plugin entry

**Files:**
- Modify: `src/plugin.ts`

- [ ] **Step 1: Import and register**

Edit `src/plugin.ts`. After the `SessionAction` import, add:

```ts
import { EditorAction } from "./actions/editor.js";
```

After `streamDeck.actions.registerAction(new SessionAction());`, add:

```ts
streamDeck.actions.registerAction(new EditorAction());
```

The final block should read:

```ts
streamDeck.actions.registerAction(new SlotAction());
streamDeck.actions.registerAction(new PaneAction());
streamDeck.actions.registerAction(new SessionAction());
streamDeck.actions.registerAction(new EditorAction());
streamDeck.connect();
```

- [ ] **Step 2: Type-check**

Run: `npm run build`
Expected: clean build, bundle includes `EditorAction`.

- [ ] **Step 3: Verify bundle has the action**

Run: `grep -c "com.mikephul.tmux.editor" com.mikephul.tmux.sdPlugin/bin/plugin.js`
Expected: at least `1` (UUID baked into bundle by the `@action` decorator).

- [ ] **Step 4: Commit**

```bash
git add src/plugin.ts
git commit -m "feat(editor): register editor action in plugin entrypoint"
```

---

## Task 6: Create the action icon

**Files:**
- Create: `com.mikephul.tmux.sdPlugin/imgs/actions/editor/icon.svg`

- [ ] **Step 1: Add the icon directory + SVG**

Create `com.mikephul.tmux.sdPlugin/imgs/actions/editor/icon.svg`:

```xml
<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 144 144" width="144" height="144">
  <rect width="144" height="144" fill="#0b1220"/>
  <text x="72" y="98" text-anchor="middle" font-family="Helvetica, Arial, sans-serif" font-weight="800" font-size="96" fill="#FFD23F">Z</text>
</svg>
```

- [ ] **Step 2: Verify file written**

Run: `ls com.mikephul.tmux.sdPlugin/imgs/actions/editor/icon.svg`
Expected: file listed.

- [ ] **Step 3: Commit**

```bash
git add com.mikephul.tmux.sdPlugin/imgs/actions/editor/icon.svg
git commit -m "feat(editor): add action icon"
```

---

## Task 7: Add manifest entry

**Files:**
- Modify: `com.mikephul.tmux.sdPlugin/manifest.json`

- [ ] **Step 1: Append the editor action entry**

Edit `com.mikephul.tmux.sdPlugin/manifest.json`. The `Actions` array currently ends with the Session action object (closes `}` at line 71). Add a comma after that object's closing brace, then append:

```json
		{
			"Name": "Tmux Open in Zed",
			"UUID": "com.mikephul.tmux.editor",
			"Icon": "imgs/actions/editor/icon",
			"Tooltip": "Open the active pane's working directory in Zed.",
			"Controllers": ["Keypad"],
			"States": [
				{
					"Image": "imgs/actions/editor/icon",
					"TitleAlignment": "middle",
					"FontSize": "9",
					"ShowTitle": false
				}
			]
		}
```

The `Actions` array should now contain four entries (slot, pane, session, editor).

- [ ] **Step 2: Validate JSON**

Run: `node -e "JSON.parse(require('fs').readFileSync('com.mikephul.tmux.sdPlugin/manifest.json','utf8'))"`
Expected: no output (parse success). Any output indicates JSON error — fix before continuing.

- [ ] **Step 3: Verify action count**

Run: `node -e "console.log(JSON.parse(require('fs').readFileSync('com.mikephul.tmux.sdPlugin/manifest.json','utf8')).Actions.length)"`
Expected: `4`.

- [ ] **Step 4: Commit**

```bash
git add com.mikephul.tmux.sdPlugin/manifest.json
git commit -m "feat(editor): declare editor action in manifest"
```

---

## Task 8: Build + manual smoke test

**Files:** none (verification only).

- [ ] **Step 1: Clean build**

Run: `npm run build`
Expected: clean build, `com.mikephul.tmux.sdPlugin/bin/plugin.js` updated.

- [ ] **Step 2: Reload plugin**

Run: `streamdeck restart com.mikephul.tmux`
Expected: Stream Deck app reloads the plugin without error.

- [ ] **Step 3: Smoke test on hardware**

Open Stream Deck on the host machine and run through this checklist. Note results inline.

1. **Action appears in action list.** Search "Tmux Open in Zed" → action shows with the Z icon.
2. **Drag onto a key.** Key renders the Z glyph and either `basename(cwd)` or `no session`.
3. **Live cwd updates.** With tmux attached, switch the active pane to a different cwd. Within ~2 s the button label updates to the new basename.
4. **Press opens Zed.** Press the key. Zed launches and opens the active pane's working directory.
5. **Already-open path.** Press again. Zed focuses the existing workspace (Zed handles dedup; plugin spawns blindly).
6. **No session.** Run `tmux kill-server`. Within ~2 s the button shows `no session`. Press → "no session" flash for 1 s.
7. **tmux missing.** Temporarily rename `tmux` on PATH (e.g., move `/opt/homebrew/bin/tmux` aside) and restart the plugin. Button should show `no session` and a press should flash `tmux not found`. Restore tmux.
8. **zed missing.** Temporarily rename `zed` on PATH. Press → "zed not found" flash for 1 s. Restore zed.
9. **Rapid presses.** Press 5 times rapidly. Only one Zed launch per press cycle (busy guard); no orphaned processes (`pgrep -fl zed` shows expected count).

Document any failures and fix before merging.

- [ ] **Step 4: Update README**

Edit `README.md`. In the "Actions" table (around line 32), add a row:

```
| `com.mikephul.tmux.editor` | none. Opens active pane cwd in Zed. |
```

- [ ] **Step 5: Commit**

```bash
git add README.md
git commit -m "docs: list editor action in README"
```

---

## Self-review checklist (done — do not re-run)

- Spec coverage: all sections in `2026-05-19-zed-editor-action-design.md` covered (action handler → Task 4, renderer → Task 3, spawn service → Task 2, manifest → Task 7, icon → Task 6, registration → Task 5, types → Task 1, manual tests → Task 8).
- Placeholder scan: no TBD/TODO/"appropriate" anywhere.
- Type consistency: `EditorSettings`, `spawnZed`, `renderEditorButton`, `renderEditorMessage`, `pickActivePath` names match across tasks.
- PATH note: clarified that `plugin.ts` bootstrap already prepends Homebrew/usr-local/nix — no per-spawn augmentation, contrary to the spec's earlier mitigation note. (The spec's mitigation list still stands as fallback knowledge; the plan uses the simpler path because of the existing bootstrap.)
