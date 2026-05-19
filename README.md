# Stream Deck tmux plugin

Drive tmux from a Stream Deck. Slot-indexed window buttons, pane commands, session commands, and live agent badges for `claude` / `codex`.

macOS only. Stream Deck 6.5+. Node 20.

## Features

- **Window slots** — each key maps to a tmux window index. Tap to switch (or create if empty). Long-press (≥500 ms) to kill. Shows cwd basename, git branch, active marker, and agent state.
- **Pane commands** — split, navigate, zoom, swap, resize, kill. Targets the active session. Kill needs a 500 ms hold.
- **Session commands** — switch, attach, new, kill, rename, detach, kill-server. `kill-server` requires long-press.
- **Agent badges** — when `claude` or `codex` runs in a pane, the slot button shows a colored badge for working / waiting / idle / done / error. Fed by hook scripts in `scripts/`.
- **Ghostty integration** — if no tmux client is attached, the slot opens (or focuses) a Ghostty window attached to the session.

## Build

```sh
npm install
npm run build          # bundles to com.mikephul.tmux.sdPlugin/bin/plugin.js
npm run watch          # rebuild + streamdeck restart on change
```

Install the bundled plugin directory into Stream Deck:

```sh
streamdeck link com.mikephul.tmux.sdPlugin
streamdeck restart com.mikephul.tmux
```

## Actions

| UUID | Settings |
|------|----------|
| `com.mikephul.tmux.slot` | `slot` (0-indexed window). Global: `session`, `pollMs`. |
| `com.mikephul.tmux.pane` | `command` from `src/pane-commands.ts`. |
| `com.mikephul.tmux.session` | `command` + target session name. |
| `com.mikephul.tmux.editor` | none. Opens active pane cwd in Zed. |

Global `session` is blank by default — the plugin picks the currently attached session, else `main`. `pollMs` defaults to 2000 (min 500).

## Agent integration

Bridges Claude Code and Codex state into slot buttons.

```sh
bash scripts/claude/install.sh
bash scripts/codex/install.sh
```

State files: `~/.streamdeck-tmux/agents/state/<session>_<window>_<pane_id>.json`. Full schema and caveats in [`scripts/claude/README.md`](scripts/claude/README.md).

## Layout

```
src/
  plugin.ts              entrypoint, env bootstrap, action registration
  actions/               slot, pane, session — Stream Deck action handlers
  services/tmux.ts       tmux subscribe/poll + dispatch
  services/agents.ts     reads agent state files
  services/ghostty.ts    Ghostty attach fallback
  services/git.ts        branch resolution for slot label
  render/                SVG renderers for each button type
  pane-commands.ts       pane command catalog (label, color, tmux args)
  session-commands.ts    session command catalog
com.mikephul.tmux.sdPlugin/
  manifest.json, ui/*.html, imgs/, bin/ (built)
scripts/{claude,codex}/  hook installers + status scripts
```

## Requirements

- tmux on `$PATH` (slot shows `tmux not found` otherwise)
- Ghostty (optional, for unattached-session fallback)
- `jq`, `git` for agent hook scripts
