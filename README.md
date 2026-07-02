# Stream Deck tmux plugin

Drive tmux from a Stream Deck. Slot-indexed window buttons, pane commands, session commands, and live agent badges for `claude` / `codex` / `cursor` / `pi`.

macOS only. Stream Deck 6.5+. Node 20+.

## Features

- **Window slots** — each key maps to a tmux window index. Tap to switch (or create if empty). Long-press (≥500 ms) to kill. Shows cwd basename, git branch, active marker, and agent state.
- **Pane commands** — split, navigate, zoom, swap, resize, kill. Targets the active session. Kill needs a 500 ms hold.
- **Session commands** — switch, attach, new, kill, rename, detach, kill-server. `kill-server` requires long-press.
- **Open in Zed** — open the active pane's working directory in Zed.
- **Agent badges** — when `claude`, `codex`, Cursor CLI (`agent`), `pi`, or Droid CLI (`droid`) runs in a pane, the slot button shows a colored badge for working / waiting / idle / done / error. Fed by hook scripts / extensions in `scripts/`.
- **Ghostty integration** — if no tmux client is attached, the slot opens (or focuses) a Ghostty window attached to the session.

## Prerequisites

- macOS 12+
- [Stream Deck app](https://www.elgato.com/downloads) 6.5+
- Node.js 20+ (`brew install node@20`)
- Stream Deck CLI: `npm i -g @elgato/cli`
- `tmux` (`brew install tmux`)
- Optional: [Ghostty](https://ghostty.org/) (attach fallback), [Zed](https://zed.dev) (editor action), `jq` + `git` (agent hooks)

## Quick start

```sh
git clone <repo-url> streamdeck-tmux-plugin
cd streamdeck-tmux-plugin
npm install
npm run build
streamdeck link com.tmux-plugin.streamdeck.sdPlugin
streamdeck restart com.tmux-plugin.streamdeck
```

Open the Stream Deck app — a **Tmux** category appears with 4 actions. Drag actions onto buttons and configure via the property inspector.

For development with auto-rebuild + auto-restart:

```sh
npm run watch
```

## Actions

### Tmux Window Slot — `com.tmux-plugin.streamdeck.slot`

One key per tmux window index. Shows cwd basename, git branch, active marker, agent badge.

- **Short press (< 500 ms):** switch to window N. Creates the window if missing. Attaches Ghostty if no tmux client is connected.
- **Hold ≥ 200 ms:** show kill-preview image (visual warning).
- **Long press ≥ 500 ms:** kill window N on release.
- **Settings:** `slot` (0-indexed window). Global: `session`, `pollMs`.

### Tmux Pane Command — `com.tmux-plugin.streamdeck.pane`

Runs a pane command on the active session. Commands defined in `src/pane-commands.ts`.

- **Short press:** fire the configured command (split, navigate, zoom, swap, resize, …).
- **`kill` command is hold-to-fire:** ≥ 150 ms shows preview; ≥ 500 ms auto-fires on release. Short release is a no-op (safety).
- **Settings:** `command`.

### Tmux Session Command — `com.tmux-plugin.streamdeck.session`

Runs a session-level command. Commands defined in `src/session-commands.ts`.

- **Short press:** fire — switch, create, kill, rename, detach.
- **Long-press-required commands (`kill-server`):** must hold ≥ 500 ms; preview at 150 ms; short release is a no-op.
- **`attach` toggles** Ghostty attach / detach-all-clients, debounced 1 s.
- **Settings:** `command`, `target` (session name), `newName` (for rename).

### Tmux Open in Zed — `com.tmux-plugin.streamdeck.editor`

- **Short press:** opens the active pane's working directory in Zed (`spawnZed(cwd)`).
- No long-press behavior.
- Flashes an error if `tmux` or `zed` is not on `$PATH`.

Global `session` is blank by default — the plugin picks the currently attached session, else `main`. `pollMs` defaults to 2000 (min 500).

## Agent integration

Bridges Claude Code, Codex, Cursor CLI, and pi-coding-agent state into slot buttons.

```sh
bash scripts/claude/install.sh
bash scripts/codex/install.sh
bash scripts/cursor/install.sh
bash scripts/pi/install.sh
bash scripts/droid/install.sh
```

Claude / Codex / Cursor use shell hooks. `pi` uses a TypeScript extension installed to `~/.pi/agent/extensions/streamdeck-tmux.ts`; restart `pi` (or `/reload`) after install. The pi extension also adds a confirmation gate for dangerous bash commands (`rm -rf`, `sudo`, …) which surfaces as the `waiting` state — see [`scripts/pi/README.md`](scripts/pi/README.md#waiting-state).

State files: `~/.streamdeck-tmux/agents/state/<session>_<window>_<pane_id>.json`. Installers and hooks keep this directory owner-only and write only compact status metadata, not full prompts or hook payloads. Full schema and caveats in [`scripts/claude/README.md`](scripts/claude/README.md), [`scripts/cursor/README.md`](scripts/cursor/README.md), and [`scripts/pi/README.md`](scripts/pi/README.md).

Security notes:

- Plugin subprocess calls use argv-based `execFile` / `spawn`, not shell interpolation.
- Stream Deck logs redact common token-shaped values before logging tmux stderr or thrown errors.
- Optional status line chain files under `~/.claude/streamdeck/chain` and `~/.cursor/streamdeck/chain` are executable command hooks; keep them writable only by your user.

## Layout

```
src/
  plugin.ts              entrypoint, env bootstrap, action registration
  actions/               slot, pane, session, editor — Stream Deck action handlers
  services/tmux.ts       tmux subscribe/poll + dispatch
  services/agents.ts     reads agent state files
  services/ghostty.ts    Ghostty attach fallback
  services/editor.ts     Zed spawn helper
  services/git.ts        branch resolution for slot label
  render/                SVG renderers for each button type
  pane-commands.ts       pane command catalog (label, color, tmux args)
  session-commands.ts    session command catalog
com.tmux-plugin.streamdeck.sdPlugin/
  manifest.json, ui/*.html, imgs/, bin/ (built)
scripts/{claude,codex,cursor}/  hook installers + status scripts
scripts/pi/                     pi extension installer (TS extension)
scripts/droid/                  Droid CLI hook installer
```

## Troubleshooting

- **Plugin doesn't appear in Stream Deck app:** confirm `streamdeck link com.tmux-plugin.streamdeck.sdPlugin` succeeded and `streamdeck restart com.tmux-plugin.streamdeck` was run. Check Stream Deck's plugin logs (Help → Open Logs Folder).
- **Slot shows "tmux not found":** ensure `tmux` is on the PATH visible to GUI apps (`/usr/local/bin/tmux` or `/opt/homebrew/bin/tmux`). Stream Deck inherits the GUI launch environment, not your shell rc.
- **Editor action shows "zed not found":** install Zed and ensure the `zed` CLI is on PATH.

## License

MIT — see [LICENSE](LICENSE).
