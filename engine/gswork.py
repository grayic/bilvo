"""Live progress of a long job, in real counts (2026-11-20: "When pages are importing, we should live update of how
many are left and actual time"). Any job (a site import, the first copy, more pages; whoever started it: the builder or the
AI through a command) reports here; the workspace's status hands it to the builder, whose progress card shows it instead
of a time-based guess. One small file, ~/.gsws/work.json, written atomically; never the customer's content beyond a page
address.

  report(key, label, stage, done, total, frac, current="")   while it runs (frac: 0..1 of the whole job, from real counts)
  finish(key)                                                when it's done
  view()                                                     for the status: None when nothing runs
"""
import json, os, time
from pathlib import Path

F = Path.home() / ".gsws" / "work.json"
STALE = 60          # no word from the job for this long: it isn't shown (it died or was stopped)


def _read():
    try: d = json.loads(F.read_text()); return d if isinstance(d, dict) else {}
    except Exception: return {}


def _write(d):
    try:
        F.parent.mkdir(parents=True, exist_ok=True); tmp = F.with_name(F.name + ".%d.tmp" % os.getpid())
        tmp.write_text(json.dumps(d)); tmp.replace(F)
    except Exception: pass


def report(key, label, stage="", done=0, total=0, frac=None, current="", unit="pages"):
    old = _read(); now = time.time()
    same = old.get("key") == key and not old.get("finished") and now - float(old.get("at") or 0) < STALE
    t0 = float(old.get("t0") or now) if same else now
    total = max(0, int(total or 0)); done = max(0, min(int(done or 0), total)) if total else max(0, int(done or 0))
    if frac is None: frac = (done / total) if total else 0.0
    frac = max(float(old.get("frac") or 0) if same else 0.0, min(1.0, max(0.0, float(frac))))     # never goes back
    d = {"key": key, "label": str(label)[:60], "stage": str(stage)[:60], "done": done, "total": total, "unit": unit,
         "frac": round(frac, 4), "current": str(current or "")[:80], "t0": t0, "at": now, "finished": False}
    _write(d); return d


def finish(key):
    d = _read()
    if d.get("key") == key: d.update(finished=True, frac=1.0, at=time.time()); _write(d)


def eta(d, now=None):
    """Seconds left from the real pace so far (elapsed ÷ share done), or None while too little is done to know."""
    now = now or time.time(); el = max(0.0, now - float(d.get("t0") or now)); f = float(d.get("frac") or 0)
    if f < 0.04 or el < 3: return None
    return max(0.0, el * (1 - f) / f)


def view(now=None):
    now = now or time.time(); d = _read()
    if not d or d.get("finished") or now - float(d.get("at") or 0) > STALE: return None
    out = {k: d.get(k) for k in ("label", "stage", "done", "total", "unit", "frac", "current", "t0", "at")}
    out["left"] = eta(d, now)
    return out
