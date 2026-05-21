#!/usr/bin/env bash
# Install Stream Deck integration scripts for Codex.
set -euo pipefail

SRC_DIR="$(cd "$(dirname "$0")" && pwd)"
CODEX_DIR="${CODEX_HOME:-${HOME}/.codex}"
DEST_DIR="$CODEX_DIR/streamdeck"
STATE_DIR="${STREAMDECK_TMUX_STATE_DIR:-${HOME}/.streamdeck-tmux/agents/state}"

if [ ! -d "$CODEX_DIR" ]; then
  echo "Codex config directory not found: $CODEX_DIR" >&2
  echo "Install/run Codex once, then rerun this installer." >&2
  exit 1
fi

mkdir -p "$DEST_DIR" "$STATE_DIR"
chmod 700 "$STATE_DIR" 2>/dev/null || true
install -m 0755 "$SRC_DIR/hook.sh" "$DEST_DIR/hook.sh"

updated_configs=0
if command -v python3 >/dev/null 2>&1; then
  python3 - "$CODEX_DIR" "$DEST_DIR/hook.sh" <<'PY'
import json
import pathlib
import re
import shlex
import sys

codex_dir = pathlib.Path(sys.argv[1])
hook_path = pathlib.Path(sys.argv[2])
hooks_path = codex_dir / "hooks.json"
config_path = codex_dir / "config.toml"

try:
    hooks_file = json.loads(hooks_path.read_text()) if hooks_path.exists() else {}
except Exception as exc:
    raise SystemExit(f"failed to parse {hooks_path}: {exc}")

hooks = hooks_file.setdefault("hooks", {})
if not isinstance(hooks, dict):
    raise SystemExit(f"{hooks_path} field 'hooks' must be a JSON object")

quoted_hook = shlex.quote(str(hook_path))

def ensure(event, action):
    command = f"bash {quoted_hook} {action}"
    entries = hooks.setdefault(event, [])
    if not isinstance(entries, list):
        raise SystemExit(f"{hooks_path} hooks.{event} must be an array")
    for entry in entries:
        for hook in entry.get("hooks", []) if isinstance(entry, dict) else []:
            if isinstance(hook, dict) and hook.get("command") == command:
                return
    entries.append({"hooks": [{"type": "command", "command": command, "timeout": 10}]})

ensure("SessionStart", "idle")
ensure("UserPromptSubmit", "working")
ensure("PreToolUse", "working")
ensure("Stop", "idle")

hooks_path.write_text(json.dumps(hooks_file, indent=2) + "\n")

content = config_path.read_text() if config_path.exists() else ""
lines = content.splitlines()
features_start = None
features_end = len(lines)
for idx, line in enumerate(lines):
    stripped = line.strip()
    if re.fullmatch(r"\[features\]", stripped):
        features_start = idx
        features_end = len(lines)
        for end in range(idx + 1, len(lines)):
            if re.fullmatch(r"\[[^\]]+\]", lines[end].strip()):
                features_end = end
                break
        break

if features_start is None:
    if lines and lines[-1].strip():
        lines.append("")
    lines.extend(["[features]", "hooks = true"])
else:
    found_hooks = False
    prefix = lines[: features_start + 1]
    block = []
    suffix = lines[features_end:]
    for line in lines[features_start + 1 : features_end]:
        if re.match(r"\s*codex_hooks\s*=", line):
            continue
        if re.match(r"\s*hooks\s*=", line):
            block.append("hooks = true")
            found_hooks = True
            continue
        block.append(line)
    if not found_hooks:
        block.append("hooks = true")
    lines = prefix + block + suffix

next_content = "\n".join(lines) + "\n"
if next_content != content:
    config_path.write_text(next_content)
PY
  updated_configs=1
else
  echo "python3 not found; install copied the hook but did not update hooks.json/config.toml" >&2
fi

echo "Installed:"
echo "  $DEST_DIR/hook.sh"
echo "  $STATE_DIR/   (shared agent state files)"
if [ "$updated_configs" = "1" ]; then
  echo "Updated:"
  echo "  $CODEX_DIR/hooks.json"
  echo "  $CODEX_DIR/config.toml"
fi
