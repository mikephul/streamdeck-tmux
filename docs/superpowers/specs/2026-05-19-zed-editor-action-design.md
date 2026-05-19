# Zed editor Stream Deck action — design

Date: 2026-05-19
Status: Draft (pending user review)

## Goal

Add a Stream Deck action that opens Zed at the working directory of the active pane in the current tmux session.

## Non-goals

- Configurable editor (Zed only — no `code`/`cursor` dropdown)
- Per-window / per-slot targeting (active pane only)
- Property Inspector / per-button settings
- Unit tests (repo has no test harness)

## Architecture

New single-purpose action lives alongside existing `slot` / `pane` / `session` actions. Reuses the tmux service's windows cache for live cwd label, calls `tmux display-message` on press for a fresh path, then spawns `zed <path>` detached.

### Files added

| Path | Purpose |
|------|---------|
| `src/actions/editor.ts` | `EditorAction` — Stream Deck action handler. Mirrors `pane.ts` structure, simpler (no commands, no hold). |
| `src/render/editor-svg.ts` | SVG renderer: Zed glyph + cwd basename label. |
| `src/services/editor.ts` | `spawnZed(path)` — `execFile` with augmented PATH, detached + unref. |
| `com.mikephul.tmux.sdPlugin/imgs/actions/editor/icon.svg` | Action list + default key image (same file, mirrors slot/pane/session convention). |

### Files modified

| Path | Change |
|------|--------|
| `src/plugin.ts` | Register `EditorAction`. |
| `com.mikephul.tmux.sdPlugin/manifest.json` | Declare action UUID `com.mikephul.tmux.editor`. |

### No Property Inspector

Action has zero per-button settings. Global `session` and `pollMs` are read via the existing `GlobalSettings` / `applyGlobals()` pattern (see `pane.ts:200`).

## Data flow

### Live label

1. `onWillAppear` → `applyGlobals()` (resolves session, pollMs) → `tmux.subscribe(actionId, render)`.
2. Render callback receives `Window[]` from the existing tmux cache; picks `windows.find(w => w.active)?.path`.
3. SVG renders Zed glyph + `basename(path)` (or "no session" placeholder).
4. Updates ride the existing 2 s tmux poll loop.

Reuses `tmux.subscribe` (windows-level) rather than `subscribePanes` (pane-layout-level) because the pane layout cache does not include `pane_current_path`; the windows cache does (see `FORMAT` in `tmux.ts:13`).

### Press

1. `onKeyUp` (not `onKeyDown` — avoids fire on accidental hold; matches pane action's tap pattern).
2. Guard via `busy` set (drop concurrent presses).
3. Fresh fetch: `tmux display-message -p -t <session> '#{pane_current_path}'` (matches `resolveStartDir`, `tmux.ts:227`).
4. If non-zero / empty → fall back to `$HOME`; if `tmux.isMissing()` flash "tmux not found".
5. Spawn detached: `execFile("zed", [path], { detached: true, stdio: "ignore", env: augmentedEnv }).unref()`.
6. On ENOENT → flash "zed not found" (1 s).

### PATH augmentation

Stream Deck launches the plugin with a minimal PATH. Spawn env prepends common bin dirs:

```
PATH = [process.env.PATH, "/usr/local/bin", "/opt/homebrew/bin", `${HOME}/.local/bin`]
  .filter(Boolean)
  .join(":")
```

No shell invocation — avoids quoting hazards. `execFile` direct call only.

## Render states

| State | Visual |
|-------|--------|
| Normal | Zed glyph + cwd basename |
| Pressed | Dimmed/inverted (match `pane.ts` `pressed` style) |
| No session | "no session" message (reuse `renderMessage` shape from `pane-svg.ts`) |
| tmux missing | "tmux not found" (match slot action behavior) |
| Error flash | 1 s message overlay via `flashError` pattern from `pane.ts:140` |

## Error cases

| Case | Behavior |
|------|----------|
| `tmux` not on PATH | `tmux.isMissing()` true → render "tmux not found"; press is no-op |
| No tmux server / session gone | `display-message` non-zero → flash "no session", skip spawn |
| `pane_current_path` empty | Fallback `$HOME`, still spawn |
| `zed` not on PATH | `execFile` ENOENT → flash "zed not found" |
| Zed already running at path | Zed focuses existing workspace; plugin does nothing extra |
| Rapid presses | `busy` set guard — single spawn per press cycle |
| Session change in globals | `onDidReceiveSettings` re-runs `applyGlobals()`; subscription continues |

## Manifest entry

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

No `PropertyInspectorPath` — action has zero per-button settings.

## Testing

Manual test plan (no unit tests — repo has no harness):

1. `npm run build` — compiles clean.
2. `streamdeck restart com.mikephul.tmux`.
3. Drag editor action onto a key — Zed glyph + cwd visible.
4. Attach to session, `cd` into a repo, press key → Zed opens at cwd.
5. Switch active pane (different cwd) → label updates within `pollMs`; press → opens new cwd.
6. Kill tmux server → label shows "no session"; press flashes error.
7. Rename `zed` binary temporarily → press flashes "zed not found".
8. Press rapidly → only one Zed spawn per press (busy guard).

## Open questions

None at design time.

## Out of scope (future work)

- Configurable editor command (zed / code / cursor) via Property Inspector.
- Per-window targeting (open chosen window's cwd, not just active).
- Open at a specific file (not just dir).
