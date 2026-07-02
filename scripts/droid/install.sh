#!/usr/bin/env bash
# Install Stream Deck integration hook for Droid CLI.
set -euo pipefail

SRC_DIR="$(cd "$(dirname "$0")" && pwd)"
FACTORY_DIR="${HOME}/.factory"
DEST_DIR="$FACTORY_DIR/streamdeck"
STATE_DIR="${STREAMDECK_TMUX_STATE_DIR:-${HOME}/.streamdeck-tmux/agents/state}"

mkdir -p "$DEST_DIR" "$STATE_DIR"
chmod 700 "$STATE_DIR" 2>/dev/null || true
install -m 0755 "$SRC_DIR/hook.sh" "$DEST_DIR/hook.sh"

updated_config=0
if command -v python3 >/dev/null 2>&1; then
  python3 - "$FACTORY_DIR" "$DEST_DIR/hook.sh" <<'PY'
import json
import pathlib
import shlex
import sys

factory_dir = pathlib.Path(sys.argv[1])
hook_path = pathlib.Path(sys.argv[2])
hooks_path = factory_dir / "hooks.json"

quoted_hook = shlex.quote(str(hook_path))

# For tool events we use matcher "*" so the hook fires for every tool.
# For lifecycle events no matcher is needed.
HOOK_EVENTS = [
    ("SessionStart", "idle", None),
    ("UserPromptSubmit", "working", "*"),
    ("PreToolUse", "working", "*"),
    ("PostToolUse", "working", "*"),
    ("Notification", "waiting", None),
    ("Stop", "idle", None),
    ("SessionEnd", "release", None),
]

hook_marker = str(hook_path)

def entry_command(entry):
    """Return the command string from a hook entry, whether it is a flat entry
    or a nested entry with a 'hooks' array."""
    if not isinstance(entry, dict):
        return None
    if "command" in entry:
        return entry.get("command")
    for hook in entry.get("hooks", []):
        if isinstance(hook, dict) and "command" in hook:
            return hook.get("command")
    return None

def remove_streamdeck_entries(container):
    for event in [e[0] for e in HOOK_EVENTS]:
        entries = container.get(event)
        if not isinstance(entries, list):
            continue
        container[event] = [
            entry
            for entry in entries
            if not (isinstance(entry, dict) and hook_marker in (entry_command(entry) or ""))
        ]

def ensure(container, event, action, matcher):
    command = f"bash {quoted_hook} {action}"
    entries = container.setdefault(event, [])
    if not isinstance(entries, list):
        raise SystemExit(f"hooks.{event} must be an array")
    for entry in entries:
        if isinstance(entry, dict) and entry_command(entry) == command:
            return
    new_entry = {"hooks": [{"type": "command", "command": command, "timeout": 10}]}
    if matcher is not None:
        new_entry["matcher"] = matcher
    entries.append(new_entry)

try:
    hooks_file = json.loads(hooks_path.read_text()) if hooks_path.exists() else {}
except Exception as exc:
    raise SystemExit(f"failed to parse {hooks_path}: {exc}")

if not isinstance(hooks_file, dict):
    raise SystemExit(f"{hooks_path} must be a JSON object")

# Droid supports two valid hooks.json layouts: a top-level "hooks" object, or
# event keys directly at the root. Preserve whichever format is present.
if "hooks" in hooks_file and isinstance(hooks_file["hooks"], dict):
    container = hooks_file["hooks"]
else:
    container = hooks_file

remove_streamdeck_entries(container)
for event, action, matcher in HOOK_EVENTS:
    ensure(container, event, action, matcher)

hooks_path.write_text(json.dumps(hooks_file, indent=2) + "\n")
PY
  updated_config=1
else
  echo "python3 not found; copied hook but did not update ~/.factory/hooks.json" >&2
  echo
  echo "Add the following to ~/.factory/hooks.json (or under the \"hooks\" key in ~/.factory/settings.json):"
  echo
  cat <<JSON
{
  "SessionStart": [{"hooks": [{"type": "command", "command": "bash $DEST_DIR/hook.sh idle", "timeout": 10}]}],
  "UserPromptSubmit": [{"matcher": "*", "hooks": [{"type": "command", "command": "bash $DEST_DIR/hook.sh working", "timeout": 10}]}],
  "PreToolUse": [{"matcher": "*", "hooks": [{"type": "command", "command": "bash $DEST_DIR/hook.sh working", "timeout": 10}]}],
  "PostToolUse": [{"matcher": "*", "hooks": [{"type": "command", "command": "bash $DEST_DIR/hook.sh working", "timeout": 10}]}],
  "Notification": [{"hooks": [{"type": "command", "command": "bash $DEST_DIR/hook.sh waiting", "timeout": 10}]}],
  "Stop": [{"hooks": [{"type": "command", "command": "bash $DEST_DIR/hook.sh idle", "timeout": 10}]}],
  "SessionEnd": [{"hooks": [{"type": "command", "command": "bash $DEST_DIR/hook.sh release", "timeout": 10}]}]
}
JSON
fi

echo "Installed:"
echo "  $DEST_DIR/hook.sh"
echo "  $STATE_DIR/   (shared agent state files)"
if [ "$updated_config" = "1" ]; then
  echo "Updated:"
  echo "  $FACTORY_DIR/hooks.json"
fi
echo
echo "Restart any running 'droid' sessions so hooks pick up."
