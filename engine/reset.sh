#!/bin/bash
# "Start over" with a new site in the same workspace, so Claude stays signed in. Old project files are removed.
# Run by the gateway (docker exec as gs) with NEW_FIRST = the new request (base64) and NEW_AGENT = claude|codex.
H=/home/gs; W=$H/work
tmux kill-server 2>/dev/null
pkill -f "claude -p" 2>/dev/null; pkill -f "codex exec" 2>/dev/null; pkill -f "cursor-agent -p" 2>/dev/null; pkill -f "/opt/cursor/index.js" 2>/dev/null; pkill -f "copilot -p" 2>/dev/null; sleep 0.5
find "$W" -mindepth 1 -maxdepth 1 ! -name CLAUDE.md ! -name AGENTS.md -exec rm -rf {} +
[ -n "${NEW_AGENT:-}" ] && printf %s "$NEW_AGENT" > "$H/.gsws/agent"
mkdir -p "$W/uploads"; rm -f "$H/.gsws/first_prompt.used"
curl -s -X POST -H "X-WS-Pass: $WS_PASS" http://127.0.0.1:8080/__chat/reset >/dev/null   # stops a running AI turn
rm -rf "$H/.gsws/chat" "$H/.gsws/history"; mkdir -p "$H/.gsws/chat"
printf %s "$NEW_FIRST" | base64 -d > "$H/.gsws/first_prompt"
tmux -u new -d -s gs -x 140 -y 40 bash /opt/gsws/session.sh
