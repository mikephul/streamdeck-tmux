# Cursor CLI → Stream Deck integration

Scripts that bridge Cursor CLI (`agent` / `cursor-agent`) state into the Stream Deck tmux
plugin. When you run `agent` inside one of the plugin's tmux windows, the matching Stream Deck
button shows a `cursor` agent badge whose color reflects state (working / waiting / idle / done / error).

## Requirements

- `bash`
- `jq`
- `tmux` (scripts no-op when `$TMUX` is not set)
- `git` (optional, for branch display on slot buttons)
- Cursor CLI (`agent` command)

## Install

```sh
bash scripts/cursor/install.sh
```

The installer copies scripts to `~/.cursor/streamdeck/`, merges hooks into `~/.cursor/hooks.json`,
and sets `statusLine` in `~/.cursor/cli-config.json`.

After installing, restart any running `agent` sessions so hooks pick up.

## State file

Each active tmux pane has one file:

```
~/.streamdeck-tmux/agents/state/<session>_<window>_<pane_id>.json
```

Schema:

```json
{
  "agent": "cursor",
  "state": "working" | "waiting" | "idle" | "error",
  "statusLine": "repo",
  "tool": "Shell",
  "model": "Claude 4 Opus",
  "session": "main",
  "window": "1",
  "paneId": "%4",
  "updatedAt": 1700000000000
}
```

The plugin only renders an agent badge when the active pane's live command is still `agent`
(or `cursor-agent`), so stale files do not keep a badge visible after the agent exits.

`done` is derived by the plugin when an inactive window transitions back to idle after showing
working, waiting, or error.

## Hook mapping

| Cursor hook | State |
|-------------|-------|
| `sessionStart` | idle |
| `sessionEnd` | release (removes state file) |
| `beforeSubmitPrompt` | working |
| `preToolUse` | working |
| `postToolUseFailure` | error |
| `beforeShellExecution` | waiting (only when the shell command is not auto-allowed, e.g. not `ls` with default allowlist) |
| `beforeMCPExecution` | ignored (preserves **working** from `preToolUse`; MCP hooks fire before execution and used to stick on waiting) |
| `afterShellExecution` / `afterMCPExecution` | working (clears waiting while a command runs) |
| `afterAgentResponse` | idle (agent finished turn, waiting for you) |
| `stop` | idle (or error if stop payload has `status: error`) |

`postToolUse` is not wired — it left the badge stuck on **working** after the agent stopped.

## Caveats

- Cursor does not expose Claude Code's `PermissionRequest` or `Notification` hooks. The `waiting`
  state is approximated via `beforeShellExecution` and `beforeMCPExecution`, and may be less
  precise than Claude in some approval flows.
- `beforeSubmitPrompt` and `stop` only fire in interactive CLI mode, not headless `-p` mode.
- State is scoped to the active pane in each tmux window.
- If a tmux window is renumbered while an agent is running, the state file moves to the new
  index on the next hook event.
- The shared state directory is created owner-only and stores compact status metadata only,
  not the full hook payload.

## Optional status line chain

To chain another status line script for the CLI terminal display while keeping the Stream Deck
label clean, create `~/.cursor/streamdeck/chain` with one line: the command to run (receives JSON on stdin).
This file is an executable command hook; keep it writable only by your user.
