# Claude/Codex/Cursor → Stream Deck integration

Scripts that bridge Claude Code, Codex, and Cursor CLI state into the Stream Deck tmux
plugin. When you run `claude`, `codex`, or `agent` inside one of the plugin's tmux
windows, the matching Stream Deck button shows an agent badge whose color
reflects state (working / waiting / idle / done / error).

## Requirements

- `bash`
- `jq`
- `tmux` (scripts no-op when `$TMUX` is not set, so Claude outside tmux is safe)
- `git` (branch display is optional)

## Install

```sh
bash scripts/claude/install.sh
bash scripts/codex/install.sh
bash scripts/cursor/install.sh
```

The Claude installer copies scripts to `~/.claude/streamdeck/` and prints the
snippet to merge into `~/.claude/settings.json`.

The Codex installer copies scripts to `~/.codex/streamdeck/`, updates
`~/.codex/hooks.json`, and enables `hooks = true` in `~/.codex/config.toml`.

After installing, restart any running `claude` or `codex` so hooks pick up.

## State file

Each active tmux pane has one file:

```
~/.streamdeck-tmux/agents/state/<session>_<window>_<pane_id>.json
```

Schema:

```json
{
  "agent": "claude" | "codex" | "cursor",
  "state": "working" | "waiting" | "idle" | "error",
  "statusLine": "repo (branch)",
  "tool": "Edit",
  "model": "claude-opus-4-7",
  "session": "main",
  "window": "1",
  "paneId": "%4",
  "updatedAt": 1700000000000
}
```

The plugin only renders an agent badge when the active pane's live command is
still `claude`, `codex`, or `agent` / `cursor-agent`, so stale files do not keep a mode visible after the
agent exits. Fresh hook state is used for precise working/waiting/error state;
otherwise a live agent process falls back to idle.

`done` is derived by the plugin when an inactive window transitions back to
idle after showing working, waiting, or error.

## Caveats

- State is scoped to the active pane in each tmux window.
- If a tmux window is renumbered while an agent is running, the state file moves
  to the new index on the next hook event.
- The shared state directory is created owner-only and stores compact status
  metadata only, not the full hook payload.
- Optional status line chain files under `~/.claude/streamdeck/chain` and
  `~/.cursor/streamdeck/chain` are executable command hooks; keep them writable
  only by your user.
