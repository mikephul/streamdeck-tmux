#!/usr/bin/env bash
# Claude Code hook script. Usage: hook.sh <event>
# event ∈ working | waiting | blocked | idle | error | release | end
set -euo pipefail

event="${1:-idle}"

STATE_DIR="${STREAMDECK_TMUX_STATE_DIR:-${HOME}/.streamdeck-tmux/agents/state}"
LEGACY_STATE_DIR="${HOME}/.claude/streamdeck/state"
mkdir -p "$STATE_DIR"

if [ -z "${TMUX:-}" ]; then
  exit 0
fi

if [ -n "${TMUX_PANE:-}" ]; then
  key="$(tmux display-message -p -t "$TMUX_PANE" '#{session_name}|#{window_index}|#{pane_id}' 2>/dev/null || true)"
else
  key="$(tmux display-message -p '#{session_name}|#{window_index}|#{pane_id}' 2>/dev/null || true)"
fi
[ -z "$key" ] && exit 0
session="${key%%|*}"
rest="${key#*|}"
window="${rest%%|*}"
pane="${rest#*|}"
safe_session="$(printf '%s' "$session" | tr -c 'A-Za-z0-9_.-' '_')"
safe_pane="$(printf '%s' "$pane" | tr -c 'A-Za-z0-9_.-' '_')"
file="$STATE_DIR/${safe_session}_${window}_${safe_pane}.json"
legacy_file="$LEGACY_STATE_DIR/${safe_session}_${window}.json"

if [ "$event" = "release" ] || [ "$event" = "end" ]; then
  rm -f "$file" "$legacy_file"
  exit 0
fi

# Read hook stdin (may be empty for some events).
input=""
if [ ! -t 0 ]; then
  input="$(cat || true)"
fi

state="$event"
[ "$state" = "blocked" ] && state="waiting"
tool=""

if [ -n "$input" ]; then
  tool="$(printf '%s' "$input" | jq -r '.tool_name // empty' 2>/dev/null || true)"
  if [ "$event" = "error" ]; then
    is_error="$(printf '%s' "$input" | jq -r '.tool_response.is_error // empty' 2>/dev/null || true)"
    if [ "$is_error" = "false" ]; then
      # PostToolUse with no error: leave state as-is (likely "working"). Avoids
      # idle flicker between consecutive tool calls.
      exit 0
    fi
  fi
fi

statusLine=""
model=""
if [ -f "$file" ]; then
  statusLine="$(jq -r '.statusLine // ""' "$file" 2>/dev/null || true)"
  model="$(jq -r '.model // ""' "$file" 2>/dev/null || true)"
elif [ -f "$legacy_file" ]; then
  statusLine="$(jq -r '.statusLine // ""' "$legacy_file" 2>/dev/null || true)"
  model="$(jq -r '.model // ""' "$legacy_file" 2>/dev/null || true)"
fi

now_ms=$(($(date +%s) * 1000))
tmp="${file}.tmp.$$"
jq -n \
  --arg agent "claude" \
  --arg state "$state" \
  --arg statusLine "$statusLine" \
  --arg model "$model" \
  --arg tool "$tool" \
  --arg session "$session" \
  --arg window "$window" \
  --arg paneId "$pane" \
  --argjson updatedAt "$now_ms" \
  '{agent: $agent, state: $state, statusLine: $statusLine, model: $model, tool: $tool, session: $session, window: $window, paneId: $paneId, updatedAt: $updatedAt}' \
  > "$tmp"
mv -f "$tmp" "$file"
