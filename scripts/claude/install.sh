#!/usr/bin/env bash
# Install Stream Deck integration scripts for Claude Code.
set -euo pipefail

SRC_DIR="$(cd "$(dirname "$0")" && pwd)"
DEST_DIR="${HOME}/.claude/streamdeck"
STATE_DIR="${STREAMDECK_TMUX_STATE_DIR:-${HOME}/.streamdeck-tmux/agents/state}"

mkdir -p "$DEST_DIR" "$STATE_DIR"
chmod 700 "$STATE_DIR" 2>/dev/null || true
install -m 0755 "$SRC_DIR/statusline.sh" "$DEST_DIR/statusline.sh"
install -m 0755 "$SRC_DIR/hook.sh" "$DEST_DIR/hook.sh"

echo "Installed:"
echo "  $DEST_DIR/statusline.sh"
echo "  $DEST_DIR/hook.sh"
echo "  $STATE_DIR/   (shared agent state files)"
echo
echo "Add the following to ~/.claude/settings.json (merge with existing keys):"
echo
cat <<'JSON'
{
  "statusLine": {
    "type": "command",
    "command": "~/.claude/streamdeck/statusline.sh"
  },
  "hooks": {
    "UserPromptSubmit": [{ "hooks": [{ "type": "command", "command": "~/.claude/streamdeck/hook.sh working" }] }],
    "PreToolUse":       [{ "hooks": [{ "type": "command", "command": "~/.claude/streamdeck/hook.sh working" }] }],
    "PermissionRequest": [{ "hooks": [{ "type": "command", "command": "~/.claude/streamdeck/hook.sh waiting" }] }],
    "PostToolUse":      [{ "hooks": [{ "type": "command", "command": "~/.claude/streamdeck/hook.sh working" }] }],
    "PostToolUseFailure": [{ "hooks": [{ "type": "command", "command": "~/.claude/streamdeck/hook.sh error" }] }],
    "Notification":     [{ "hooks": [{ "type": "command", "command": "~/.claude/streamdeck/hook.sh waiting" }] }],
    "Stop":             [{ "hooks": [{ "type": "command", "command": "~/.claude/streamdeck/hook.sh idle" }] }],
    "SessionStart":     [{ "hooks": [{ "type": "command", "command": "~/.claude/streamdeck/hook.sh idle" }] }],
    "SessionEnd":       [{ "hooks": [{ "type": "command", "command": "~/.claude/streamdeck/hook.sh release" }] }]
  }
}
JSON
