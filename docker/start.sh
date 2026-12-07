#!/bin/bash
# Bilvo Self-Hosted — container start: the site engine, the AI terminal and the builder server, in one container.
set -u
H=/home/gs; W=$H/work
mkdir -p $H/.claude $H/.codex $H/.cursor $H/.copilot $W/uploads $H/.gsws $H/.grayskills
[ -n "${WS_AGENT:-}" ] && [ ! -s $H/.gsws/agent ] && printf %s "$WS_AGENT" > $H/.gsws/agent
# a fresh secret between the server and the engine on every start (never leaves the container)
export WS_PASS="$(python3 -c 'import secrets;print(secrets.token_urlsafe(24))')"
export WS_ID=local WS_BASE=/w/local WS_RELAY=http://127.0.0.1:9 GS_HOME_FIRST=1 WS_FORMS=1
python3 /opt/gsws/firstrun.py
cat /opt/gsws/OSS.md /opt/gsws/AGENTS.md > $W/CLAUDE.md; cp $W/CLAUDE.md $W/AGENTS.md   # the Self-Hosted note first
for f in FORMS.md BLOCKS.md; do [ -f /opt/gsws/$f ] && { cat /opt/gsws/$f >> $W/CLAUDE.md; cat /opt/gsws/$f >> $W/AGENTS.md; }; done
python3 /opt/gsws/wsd.py & WSD=$!
tmux -u new -d -s gs -x 140 -y 40 bash /opt/gsws/session.sh
( while true; do
  ttyd -p 7681 -i 127.0.0.1 -d 3 -W -b "$WS_BASE/term" -c "gs:$WS_PASS" -m 3 -t fontSize=15 -t disableLeaveAlert=true \
    tmux -u new -A -s gs bash /opt/gsws/session.sh
  sleep 1
done ) &
python3 /opt/bilvo/server/bilvo_server.py & SRV=$!
echo "Bilvo Self-Hosted is running: open http://localhost:${BILVO_PORT:-3000}"
wait -n $WSD $SRV
