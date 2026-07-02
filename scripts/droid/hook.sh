#!/usr/bin/env bash
# Droid CLI hook script. Usage: hook.sh <event>
# event ∈ working | waiting | blocked | idle | error | release
set -euo pipefail
umask 077

event="${1:-idle}"

STATE_DIR="${STREAMDECK_TMUX_STATE_DIR:-${HOME}/.streamdeck-tmux/agents/state}"
mkdir -p "$STATE_DIR"
chmod 700 "$STATE_DIR" 2>/dev/null || true

input=""
if [ ! -t 0 ]; then
  input="$(cat || true)"
fi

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

if [ "$event" = "release" ]; then
  rm -f "$file"
  exit 0
fi

state="$event"
[ "$state" = "blocked" ] && state="waiting"

case "$state" in
  working|waiting|idle|error) ;;
  *) exit 0 ;;
esac

# PostToolUse error detection: if the tool response reports failure, override to error.
if [ -n "$input" ]; then
  hook_event="$(printf '%s' "$input" | jq -r '.hook_event_name // empty' 2>/dev/null || true)"
  if [ "$hook_event" = "PostToolUse" ]; then
    success="$(printf '%s' "$input" | jq -r '.tool_response.success // empty' 2>/dev/null || true)"
    if [ "$success" = "false" ]; then
      state="error"
    fi
  fi
fi

tool=""
if [ -n "$input" ]; then
  tool="$(printf '%s' "$input" | jq -r '.tool_name // .tool // empty' 2>/dev/null || true)"
fi

now_ms=$(($(date +%s) * 1000))
tmp="${file}.tmp.$$"
jq -n \
  --arg agent "droid" \
  --arg state "$state" \
  --arg statusLine "" \
  --arg model "" \
  --arg tool "$tool" \
  --arg session "$session" \
  --arg window "$window" \
  --arg paneId "$pane" \
  --argjson updatedAt "$now_ms" \
  '{agent: $agent, state: $state, statusLine: $statusLine, model: $model, tool: $tool, session: $session, window: $window, paneId: $paneId, updatedAt: $updatedAt}' \
  > "$tmp"
mv -f "$tmp" "$file"

# Tell Droid not to render a hook block in the chat view for this hook.
echo '{"suppressOutput": true}'
