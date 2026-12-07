#!/bin/bash
# The workspace terminal (tmux, so it survives closed tabs). The AI's own sign-in runs here; the customer's chat
# runs through wsd.py using the AI tool's official non-interactive mode. Once signed in this is a plain shell.
cd /home/gs/work
tmux set -g status off >/dev/null 2>&1; tmux set -g mouse on >/dev/null 2>&1; tmux set -g history-limit 20000 >/dev/null 2>&1
while true; do
  agent=$(cat /home/gs/.gsws/agent 2>/dev/null || echo claude)
  if [ "${WS_SHELL_ONLY:-}" = 1 ] || [ "${WS_FAKE_AI:-}" = 1 ]; then
    bash   # team UI tests only: no AI
  elif [ "${WS_SIGNIN_OFF:-}" = 1 ]; then
    # web builder (2026-11-10): no AI sign-in here; Bilvo AI or the customer's own API key; sign-in is in the Mac app
    printf '\033[2mThis is your workspace terminal.\033[0m\n'; bash
  elif [ "$agent" = codex ] && [ ! -s /home/gs/.codex/auth.json ]; then
    # Codex's own ChatGPT sign-in: a short code typed on OpenAI's page (2026-10-22); the older way (paste back the
    # browser's return address) when the customer picks it, for accounts where code sign-in is off
    if [ -e /home/gs/.gsws/codex_browser ]; then codex login; else codex login --device-auth; fi
  elif [ "$agent" = cursor ] && [ ! -s /home/gs/.config/cursor/auth.json ]; then
    NO_OPEN_BROWSER=1 cursor-agent login       # Cursor's own sign-in: a link the customer opens and approves; it finishes by itself
  elif [ "$agent" = copilot ] && ! grep -rqsE --exclude-dir=logs --exclude-dir=session-state --exclude-dir=skills '(gh[ou]_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{30,})' /home/gs/.copilot; then
    copilot login --device-code                # GitHub's own sign-in: a short code typed on github.com/login/device
  elif [ "$agent" = claude ] && [ ! -e /home/gs/.claude/.credentials.json ] && [ ! -s /home/gs/.gsws/anthropic_key ]; then
    claude auth login                 # Claude Code's own sign-in (its default: the customer's Claude plan)
  else
    printf '\033[2mYour AI is connected. This is your workspace terminal.\033[0m\n'; bash
  fi
  sleep 1
done
