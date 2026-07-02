# Droid CLI → Stream Deck integration

Scripts that bridge Factory Droid CLI state into the Stream Deck tmux plugin.
When you run `droid` inside one of the plugin's tmux windows, the matching
Stream Deck button shows a `droid` agent badge whose color reflects state
(working / waiting / idle / done / error).

## Requirements

- `bash`
- `jq`
- `tmux` (scripts no-op when `$TMUX` is not set)
- Droid CLI (`droid`)

## Install

```sh
bash scripts/droid/install.sh
```

The installer copies the hook to `~/.factory/streamdeck/hook.sh` and merges
entries into `~/.factory/hooks.json`. It preserves the existing format whether
your hooks file uses a top-level `"hooks"` object or event keys directly at the
root.

After installing, restart any running `droid` sessions so hooks pick up.

## State file

Each active tmux pane has one file:

```
~/.streamdeck-tmux/agents/state/<session>_<window>_<pane_id>.json
```

Schema:

```json
{
  "agent": "droid",
  "state": "working" | "waiting" | "idle" | "error",
  "statusLine": "",
  "tool": "Bash",
  "model": "",
  "session": "main",
  "window": "1",
  "paneId": "%4",
  "updatedAt": 1700000000000
}
```

The plugin only renders an agent badge when the active pane's live command is
still `droid`, so stale files do not keep a badge visible after the agent exits.
Fresh hook state is used for precise working/waiting/error state; otherwise a
live agent process falls back to idle.

`done` is derived by the plugin when an inactive window transitions back to
idle after showing working, waiting, or error.

## Hook mapping

| Droid hook | State | Notes |
|------------|-------|-------|
| `SessionStart` | `idle` | Badge appears when the session starts. |
| `UserPromptSubmit` | `working` | User sent a prompt. |
| `PreToolUse` | `working` | Agent is about to call a tool. |
| `PostToolUse` | `working` | After a tool finishes; stays working while the agent responds. If the tool response reports `success: false`, the hook overrides to `error`. |
| `Notification` | `waiting` | Droid fires this for permission prompts and after 60 s of idle input, so the badge may briefly show waiting on idle timeout. |
| `Stop` | `idle` | Agent finished its turn. |
| `SessionEnd` | `release` | Removes the state file. |

## Caveats

- State is scoped to the active pane in each tmux window.
- If a tmux window is renumbered while an agent is running, the state file moves
  to the new index on the next hook event.
- The shared state directory is created owner-only and stores compact status
  metadata only, not the full hook payload.
- Droid does not expose a dedicated status-line hook, so no separate status-line
  script is installed. The plugin already reads the git branch for the slot label.
