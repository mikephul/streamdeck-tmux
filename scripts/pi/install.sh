#!/usr/bin/env bash
# Install Stream Deck integration extension for pi-coding-agent.
set -euo pipefail

SRC_DIR="$(cd "$(dirname "$0")" && pwd)"
PI_DIR="${PI_HOME:-${HOME}/.pi}"
EXT_DIR="$PI_DIR/agent/extensions"
DEST="$EXT_DIR/streamdeck-tmux.ts"
STATE_DIR="${STREAMDECK_TMUX_STATE_DIR:-${HOME}/.streamdeck-tmux/agents/state}"

mkdir -p "$EXT_DIR" "$STATE_DIR"
chmod 700 "$STATE_DIR" 2>/dev/null || true
install -m 0644 "$SRC_DIR/extension.ts" "$DEST"

echo "Installed:"
echo "  $DEST"
echo "  $STATE_DIR/   (shared agent state files)"
echo
echo "Restart any running 'pi' session so the extension is loaded,"
echo "or run /reload inside pi."
