#!/usr/bin/env bash
# Install Stream Deck integration scripts for Cursor CLI (agent).
set -euo pipefail

SRC_DIR="$(cd "$(dirname "$0")" && pwd)"
CURSOR_DIR="${HOME}/.cursor"
DEST_DIR="$CURSOR_DIR/streamdeck"
STATE_DIR="${STREAMDECK_TMUX_STATE_DIR:-${HOME}/.streamdeck-tmux/agents/state}"

mkdir -p "$DEST_DIR" "$STATE_DIR"
chmod 700 "$STATE_DIR" 2>/dev/null || true
install -m 0755 "$SRC_DIR/hook.sh" "$DEST_DIR/hook.sh"
install -m 0755 "$SRC_DIR/statusline.sh" "$DEST_DIR/statusline.sh"

updated_configs=0
if command -v python3 >/dev/null 2>&1; then
  python3 - "$CURSOR_DIR" "$DEST_DIR/hook.sh" "$DEST_DIR/statusline.sh" <<'PY'
import json
import pathlib
import shlex
import sys

cursor_dir = pathlib.Path(sys.argv[1])
hook_path = pathlib.Path(sys.argv[2])
statusline_path = pathlib.Path(sys.argv[3])
hooks_path = cursor_dir / "hooks.json"
config_path = cursor_dir / "cli-config.json"

quoted_hook = shlex.quote(str(hook_path))
quoted_statusline = shlex.quote(str(statusline_path))

# postToolUse omitted (kept badge on working after turn end).
# afterShell/afterMCP -> working clears mistaken waiting during long commands.
# afterAgentResponse -> idle ends the turn.
HOOK_EVENTS = [
    ("sessionStart", "idle"),
    ("sessionEnd", "release"),
    ("beforeSubmitPrompt", "working"),
    ("preToolUse", "working"),
    ("postToolUseFailure", "error"),
    ("beforeShellExecution", "waiting"),
    ("beforeMCPExecution", "waiting"),
    ("afterShellExecution", "working"),
    ("afterMCPExecution", "working"),
    ("afterAgentResponse", "idle"),
    ("stop", "idle"),
]

OBSOLETE_EVENTS = ("postToolUse",)

try:
    hooks_file = json.loads(hooks_path.read_text()) if hooks_path.exists() else {}
except Exception as exc:
    raise SystemExit(f"failed to parse {hooks_path}: {exc}")

if not isinstance(hooks_file, dict):
    raise SystemExit(f"{hooks_path} must be a JSON object")

hooks_file.setdefault("version", 1)
hooks = hooks_file.setdefault("hooks", {})
if not isinstance(hooks, dict):
    raise SystemExit(f"{hooks_path} field 'hooks' must be a JSON object")

hook_marker = str(hook_path)

def remove_streamdeck_entries(event):
    entries = hooks.get(event)
    if not isinstance(entries, list):
        return
    hooks[event] = [
        entry
        for entry in entries
        if not (isinstance(entry, dict) and hook_marker in entry.get("command", ""))
    ]

def ensure(event, action):
    command = f"bash {quoted_hook} {action}"
    entries = hooks.setdefault(event, [])
    if not isinstance(entries, list):
        raise SystemExit(f"{hooks_path} hooks.{event} must be an array")
    for entry in entries:
        if isinstance(entry, dict) and entry.get("command") == command:
            return
    entries.append({"command": command, "timeout": 10})

for event in OBSOLETE_EVENTS:
    remove_streamdeck_entries(event)

for event, action in HOOK_EVENTS:
    remove_streamdeck_entries(event)
    ensure(event, action)

hooks_path.write_text(json.dumps(hooks_file, indent=2) + "\n")

try:
    config = json.loads(config_path.read_text()) if config_path.exists() else {}
except Exception as exc:
    raise SystemExit(f"failed to parse {config_path}: {exc}")

if not isinstance(config, dict):
    raise SystemExit(f"{config_path} must be a JSON object")

desired_statusline = {
    "type": "command",
    "command": str(statusline_path),
}
existing = config.get("statusLine")
if existing != desired_statusline:
    config["statusLine"] = desired_statusline
    config_path.write_text(json.dumps(config, indent=2) + "\n")
PY
  updated_configs=1
else
  echo "python3 not found; install copied scripts but did not update hooks.json/cli-config.json" >&2
  echo
  echo "Add the following to ~/.cursor/hooks.json (merge with existing keys):"
  echo
  cat <<JSON
{
  "version": 1,
  "hooks": {
    "sessionStart": [{ "command": "bash $DEST_DIR/hook.sh idle", "timeout": 10 }],
    "sessionEnd": [{ "command": "bash $DEST_DIR/hook.sh release", "timeout": 10 }],
    "beforeSubmitPrompt": [{ "command": "bash $DEST_DIR/hook.sh working", "timeout": 10 }],
    "preToolUse": [{ "command": "bash $DEST_DIR/hook.sh working", "timeout": 10 }],
    "postToolUseFailure": [{ "command": "bash $DEST_DIR/hook.sh error", "timeout": 10 }],
    "beforeShellExecution": [{ "command": "bash $DEST_DIR/hook.sh waiting", "timeout": 10 }],
    "beforeMCPExecution": [{ "command": "bash $DEST_DIR/hook.sh waiting", "timeout": 10 }],
    "afterAgentResponse": [{ "command": "bash $DEST_DIR/hook.sh idle", "timeout": 10 }],
    "stop": [{ "command": "bash $DEST_DIR/hook.sh idle", "timeout": 10 }]
  }
}
JSON
  echo
  echo "Add to ~/.cursor/cli-config.json:"
  echo
  cat <<JSON
{
  "statusLine": {
    "type": "command",
    "command": "$DEST_DIR/statusline.sh"
  }
}
JSON
fi

echo "Installed:"
echo "  $DEST_DIR/hook.sh"
echo "  $DEST_DIR/statusline.sh"
echo "  $STATE_DIR/   (shared agent state files)"
if [ "$updated_configs" = "1" ]; then
  echo "Updated:"
  echo "  $CURSOR_DIR/hooks.json"
  echo "  $CURSOR_DIR/cli-config.json"
fi
echo
echo "Restart any running 'agent' sessions so hooks pick up."
