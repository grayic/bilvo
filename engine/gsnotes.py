#!/usr/bin/env python3
"""What the AI remembers about a site (2026-11-10: "What happens if the chat forgets my message which was around 10
messages before?"). A change request starts the AI with a short, fresh memory (cheap); these notes travel with every request,
so a lasting instruction is never lost, and the full chat stays searchable.

  python3 /opt/gsws/gsnotes.py add <site folder> "<one lasting instruction or fact>"
  python3 /opt/gsws/gsnotes.py list <site folder>
  python3 /opt/gsws/gsnotes.py remove <site folder> <number>
  python3 /opt/gsws/gsnotes.py chat "<words>"          → the older chat messages that mention them (newest first)

Notes live in <site>/.grayskills/notes.json: [{"t": time, "text": "..."}], at most MAX notes, each at most 300 characters.
"""
import json, re, sys, time
from pathlib import Path

MAX = 60
MAX_LEN = 300
LOG = Path.home() / ".gsws" / "chat" / "events.jsonl"


def _file(site): return Path(site) / ".grayskills" / "notes.json"


def load(site):
    try:
        d = json.loads(_file(site).read_text())
        return [n for n in d if isinstance(n, dict) and isinstance(n.get("text"), str)] if isinstance(d, list) else []
    except Exception: return []


def save(site, notes):
    f = _file(site); f.parent.mkdir(parents=True, exist_ok=True)
    tmp = f.with_suffix(".tmp"); tmp.write_text(json.dumps(notes[-MAX:], indent=1, ensure_ascii=False)); tmp.replace(f)


def _norm(t): return re.sub(r"\W+", " ", t.lower()).strip()


def add(site, text):
    text = re.sub(r"\s+", " ", str(text or "")).strip()[:MAX_LEN]
    if len(text) < 3: return {"error": "empty"}
    notes = load(site)
    if any(_norm(n["text"]) == _norm(text) for n in notes): return {"ok": True, "same": True}
    notes.append({"t": int(time.time()), "text": text}); save(site, notes)
    return {"ok": True, "n": len(notes)}


def remove(site, i):
    notes = load(site)
    try: i = int(i)
    except Exception: return {"error": "number"}
    if not 1 <= i <= len(notes): return {"error": "number"}
    notes.pop(i - 1); save(site, notes); return {"ok": True}


def set_all(site, texts):
    """The builder's "What the AI remembers" panel saves the whole list at once."""
    out, seen = [], set()
    for t in texts or []:
        t = re.sub(r"\s+", " ", str(t or "")).strip()[:MAX_LEN]
        if len(t) >= 3 and _norm(t) not in seen: seen.add(_norm(t)); out.append({"t": int(time.time()), "text": t})
    save(site, out); return {"ok": True, "n": len(out)}


def brief(site):
    """The block that goes into every request (empty when there are none)."""
    notes = load(site)
    if not notes: return ""
    return "Site notes (lasting instructions from the customer; always follow them):\n" + "\n".join("- " + n["text"] for n in notes)


def chat(words, limit=8, log=LOG):
    """Older chat messages that mention these words, newest first (the AI looks back only when it needs to)."""
    ws = [w for w in _norm(words).split() if len(w) > 2]
    if not ws: return []
    hits = []
    try:
        for line in log.read_text(errors="ignore").splitlines():
            try: e = json.loads(line)
            except Exception: continue
            if e.get("role") not in ("user", "ai") or not e.get("text"): continue
            t = _norm(e["text"]); score = sum(1 for w in ws if w in t)
            if score: hits.append((score, e.get("seq", 0), e["role"], e["text"]))
    except Exception: return []
    hits.sort(key=lambda h: (-h[0], -h[1]))
    return [{"who": "customer" if r == "user" else "you", "text": t[:1200]} for _, _, r, t in hits[:limit]]


if __name__ == "__main__":
    a = sys.argv[1:]
    if len(a) >= 3 and a[0] == "add": print(json.dumps(add(a[1], " ".join(a[2:]))))
    elif len(a) == 2 and a[0] == "list":
        for i, n in enumerate(load(a[1]), 1): print("%d. %s" % (i, n["text"]))
    elif len(a) == 3 and a[0] == "remove": print(json.dumps(remove(a[1], a[2])))
    elif len(a) >= 2 and a[0] == "chat":
        for h in chat(" ".join(a[1:])): print("[%s] %s\n" % (h["who"], h["text"]))
    else: sys.exit(__doc__)
