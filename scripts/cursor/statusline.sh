#!/usr/bin/env bash
# Cursor CLI statusLine command. Reads JSON from stdin, prints status line,
# and updates the Stream Deck plugin state file.
set -euo pipefail

STATE_DIR="${STREAMDECK_TMUX_STATE_DIR:-${HOME}/.streamdeck-tmux/agents/state}"

input="$(cat)"

model="$(printf '%s' "$input" | jq -r '.model.display_name // .model.id // empty' 2>/dev/null || true)"
cwd="$(printf '%s' "$input" | jq -r '.workspace.current_dir // .cwd // empty' 2>/dev/null || true)"
[ -z "$cwd" ] && cwd="$PWD"

default_line="$(basename "$cwd")"

chain_file="${HOME}/.cursor/streamdeck/chain"
terminal_line="$default_line"
if [ -f "$chain_file" ]; then
  chain_cmd="$(head -n1 "$chain_file")"
  if [ -n "$chain_cmd" ]; then
    chained="$(printf '%s' "$input" | bash -c "$chain_cmd" 2>/dev/null || true)"
    [ -n "$chained" ] && terminal_line="$chained"
  fi
fi

printf '%s' "$terminal_line"

if [ -z "${TMUX:-}" ]; then
  exit 0
fi

umask 077
mkdir -p "$STATE_DIR"
chmod 700 "$STATE_DIR" 2>/dev/null || true

status_line_clean="$default_line"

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

now_ms=$(($(date +%s) * 1000))
prev_state="idle"
if [ -f "$file" ]; then
  prev_state="$(jq -r '.state // "idle"' "$file" 2>/dev/null || echo idle)"
fi

tmp="${file}.tmp.$$"
jq -n \
  --arg agent "cursor" \
  --arg state "$prev_state" \
  --arg statusLine "$status_line_clean" \
  --arg model "$model" \
  --arg session "$session" \
  --arg window "$window" \
  --arg paneId "$pane" \
  --argjson updatedAt "$now_ms" \
  '{agent: $agent, state: $state, statusLine: $statusLine, model: $model, session: $session, window: $window, paneId: $paneId, updatedAt: $updatedAt}' \
  > "$tmp"
mv -f "$tmp" "$file"
