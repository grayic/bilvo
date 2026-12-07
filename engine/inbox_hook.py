#!/usr/bin/env python3
"""Messages the customer sends while the AI is working reach it at its NEXT step, not after the whole turn
(2026-10-22: "Only create the homepage for now" waited ~27 min behind a first build).

Claude Code runs this after every tool call (PostToolUse, wired by wsd's --settings). wsd puts such messages in
~/.gsws/inbox.json; the main agent takes them here as additionalContext. Helper agents (their calls carry agent_id)
never take them, so the agent that owns the build always reads them. Anything not taken by the end of the turn is
sent by wsd as the next turn, as before. Never fails the tool call."""
import json, os, sys
from pathlib import Path

INBOX = Path(os.environ.get("GSWS_INBOX") or Path.home() / ".gsws" / "inbox.json")   # GSWS_INBOX: tests only


def main():
    try: hook = json.load(sys.stdin)
    except Exception: hook = {}
    if hook.get("agent_id") or not INBOX.exists(): return
    take = INBOX.with_name("inbox.taking")
    try: INBOX.replace(take)                      # atomic: wsd starts a fresh inbox for anything that arrives now
    except OSError: return
    try: msgs = [m for m in json.loads(take.read_text()) if str(m.get("text", "")).strip()]
    except Exception: msgs = []
    take.unlink(missing_ok=True)
    if not msgs: return
    said = "\n\n".join("«%s»" % m["text"].strip() for m in msgs)
    ctx = ("The customer just sent a new message while you were working:\n\n%s\n\nIt is their latest instruction and it wins over "
           "the plan, the brief and anything you assumed before. Act on it now, before your next step: change what it changes "
           "(for example fewer pages, a different section, other photos; re-record the brief/answers with Bilvo if the "
           "build tool needs it), keep doing everything it doesn't touch, and tell them in one short line that you've "
           "taken it on board. If it is a question, answer it briefly and carry on.") % said
    print(json.dumps({"hookSpecificOutput": {"hookEventName": "PostToolUse", "additionalContext": ctx}}))


if __name__ == "__main__":
    try: main()
    except Exception: pass
