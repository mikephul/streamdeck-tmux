# pi-coding-agent → Stream Deck integration

Bridges [`@earendil-works/pi-coding-agent`](https://www.npmjs.com/package/@earendil-works/pi-coding-agent)
state into the Stream Deck tmux plugin. When you run `pi` inside one of the
plugin's tmux windows, the matching Stream Deck button shows a `pi` agent
badge whose color reflects state (working / waiting / idle / done / error).

Unlike claude / codex / cursor (which use shell hooks), pi is extended via a
TypeScript extension loaded from `~/.pi/agent/extensions/`.

## Requirements

- `pi` installed (`npm i -g @earendil-works/pi-coding-agent` or via the official installer)
- `tmux` (the extension is a no-op outside tmux, so running `pi` in a plain terminal is safe)

## Install

```sh
bash scripts/pi/install.sh
```

The installer copies `extension.ts` to `~/.pi/agent/extensions/streamdeck-tmux.ts`
and ensures `~/.streamdeck-tmux/agents/state/` exists.

After installing, restart any running `pi` session (or run `/reload` inside pi)
so the extension is picked up.

## State file

Each active tmux pane has one file:

```
~/.streamdeck-tmux/agents/state/<session>_<window>_<pane_id>.json
```

Schema:

```json
{
  "agent": "pi",
  "state": "working" | "idle" | "error",
  "statusLine": "",
  "tool": "bash",
  "model": "",
  "session": "main",
  "window": "1",
  "paneId": "%4",
  "updatedAt": 1700000000000
}
```

The plugin only renders the badge when the active pane's live command is still
`pi`, so stale files do not keep a badge visible after pi exits.

`done` is derived by the plugin when an inactive window transitions back to
idle after showing working / waiting / error.

## Event mapping

| pi event | State |
|----------|-------|
| `session_start` | idle |
| `before_agent_start` | working |
| `agent_start` | working |
| `tool_call` | working (records `toolName`) |
| `tool_call` (dangerous bash) | waiting while `ctx.ui.confirm()` is open, then working |
| `agent_end` | idle |
| `session_shutdown` | release (removes state file) |

### Waiting state

Pi has no built-in permission/approval flow, so `waiting` is surfaced via a
confirmation gate inside the extension. When pi's bash tool is about to run a
command that matches any of:

- `rm -rf` (or other `rm -*r*f*` variants)
- a `sudo` invocation
- the literal token `STREAMDECK_WAITING_DEMO` (handy for demos / tests)

the extension writes `waiting` to the state file and opens a `ctx.ui.confirm`
dialog. The Stream Deck slot shows the purple `?` glyph until you answer.
If you decline, the tool call is blocked with `{ block: true }`.

Edit the `isDangerous()` helper in `extension.ts` to widen or narrow the gate
to fit your workflow.

The extension also writes an initial `idle` state on load, and removes the
state file on process exit / SIGINT / SIGTERM.

## Caveats

- State is scoped to the active pane in each tmux window.
- If a tmux window is renumbered while `pi` is running, the state file moves
  to the new index on the next event.
- The shared state directory is created owner-only and stores compact status
  metadata only, not the full tool-call payload.
- The extension uses `node:child_process` to call `tmux display-message` once
  at startup to learn its pane identity. If tmux is unavailable, the extension
  no-ops cleanly.
