# Attach toggle button design

**Date:** 2026-05-19
**Status:** Approved
**Scope:** Stream Deck plugin `com.mikephul.tmux.session` action — `attach` command

## Context

The Session action currently exposes a fixed `attach` command (tap = open Ghostty + `tmux attach -t <target>`) and a separate `detach` command. A prior iteration added hold-to-detach on the Attach button. The user wants a state-aware single button that visually reflects whether the target session currently has any clients attached, and toggles between attach/detach on tap. This saves Stream Deck button slots and gives at-a-glance feedback about session attachment state. Standalone `detach` command stays for users who want a dedicated button.

## Behavior

The `attach` command becomes a state-aware toggle. State is derived from `tmux list-clients -F "#{client_session}"` output, counted per session.

| State | Detection | Visual | Tap action |
|---|---|---|---|
| Absent | target ∉ session list | Attach glyph + cyan badge + opacity 0.4 | `new-session -d -s <target>` then `open -na Ghostty --args -e tmux attach -t <target>` |
| Detached | target ∈ sessions, 0 clients | Attach glyph + cyan badge | `open -na Ghostty --args -e tmux attach -t <target>` |
| Attached | target ∈ sessions, ≥1 clients | Detach glyph + purple badge + label "Detach"; count badge at (116,12) when ≥2 | `detach-client -s <target>` (kills all clients of that session) |

Hold-to-detach on the Attach button (added in prior iteration) is removed — the toggle obsoletes it.

The standalone `detach` SessionCommand is unchanged.

## State detection

Extend the tmux polling singleton. Today it caches `sessionCache: string[]`. Replace with:

```ts
type SessionState = {
  sessions: string[];
  clientsBySession: Map<string, number>;
};
```

On each tick (default 2000ms) when there are session subscribers:

1. `tmux list-sessions -F "#{session_name}"` → `sessions: string[]`
2. `tmux list-clients -F "#{client_session}"` → tally per session → `clientsBySession: Map<string, number>`

Both queries are cheap; adding the second adds ~one execFile per tick. Subscribers receive the merged `SessionState | null`.

`SessionRenderFn` signature changes:

```ts
type SessionRenderFn = (state: SessionState | null) => void | Promise<void>;
```

## Rendering

In `src/render/session-svg.ts`:

- New helper `pickAttachVariant(target: string, state: SessionState | null): "absent" | "detached" | "attached"`.
- `renderSessionButton` branches on `cmd.id === "attach"`:
  - `"absent"`: existing `attachGlyph()`, cyan `ATTACH_COLOR` badge, label "Attach", opacity 0.4 wrap
  - `"detached"`: existing `attachGlyph()`, cyan badge, label "Attach", full opacity
  - `"attached"`: existing `detachGlyph()`, purple `MUTATE_COLOR` badge, label "Detach". If `count >= 2`, draw filled circle at `(116, 12)` r=8 with white centered count text.
- `computeSessionEnabled` for `attach`: always `true` — absent state is still tappable (creates + attaches).
- No new glyphs. Reuses `attachGlyph()` and `detachGlyph()` already in `session-svg.ts`. Static manifest icon unchanged.

## Action logic

In `src/actions/session.ts`:

- Remove `secondaryCommand`-driven hold-preview swap (revert prior iteration's render-time `displayCmd = SESSION_COMMANDS[secondaryCommand]` branch).
- `runCommand` for `cmdId === "attach"`:
  1. Read `state = tmux.snapshotSessionState()`
  2. Compute `count = state?.clientsBySession.get(target) ?? 0`
  3. If `count >= 1`: `await tmux.dispatch(["detach-client", "-s", target])`; return.
  4. Else if `target` not in `state?.sessions`: `await tmux.dispatch(["new-session", "-d", "-s", target])`. On nonzero exit, flash error and return.
  5. Spawn Ghostty: `execFile("open", ["-na", "Ghostty", "--args", "-e", "tmux", "attach", "-t", target])`.
- Render path uses the new `SessionState` snapshot.

In `src/session-commands.ts`:

- Remove `secondaryCommand: "detach"` from `attach`.

## File changes

| File | Change |
|---|---|
| `src/types.ts` | add `SessionState` type |
| `src/services/tmux.ts` | rename cache + subscriber types to `SessionState`; add `fetchClients()`; merge into `tick()`; export new types |
| `src/render/session-svg.ts` | `pickAttachVariant`; count-badge rendering; attach-state branching in `renderSessionButton` and `computeSessionEnabled` |
| `src/actions/session.ts` | drop `secondaryCommand` swap; toggle logic in `runCommand`; consume `SessionState` |
| `src/session-commands.ts` | drop `secondaryCommand` field from `attach` def |

No changes to `manifest.json`, `ui/session.html`, or any icon file.

## Error handling

- `detach-client` nonzero exit → flash `"failed"` (existing path).
- `new-session` nonzero exit (in absent-state tap) → flash `"failed"`; do NOT proceed to Ghostty spawn.
- Ghostty spawn error → flash `"ghostty\nfailed"` (existing path).
- `list-clients` failure → `clientsBySession` becomes empty map; UI degrades to "detached" state for existing sessions. Safe.

## Testing

1. `tmux kill-server`. Drag Attach (target=main) onto button → absent state, dimmed.
2. Tap → `tmux ls` shows `main`; Ghostty opens attached. Button flips to Detach (purple).
3. Open second terminal, `tmux attach -t main` → button shows count badge `2`.
4. Tap Detach → both clients ejected (`tmux list-clients -t main` empty). Button flips to Attach.
5. Re-tap → Ghostty re-attaches (session still exists, no `new-session` call).
6. Set target to nonexistent session, kill it externally → button returns to absent state.
