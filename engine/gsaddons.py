"""Add-ons (2026-11-15: paid extras kept apart from the core builder, so Bilvo can be shared as source code without them).

The core knows NO add-on by name. An add-on is a folder addons/<id>/ (copied in from webbuilder/addons/<id>/ws by
tools/addons_sync.py) with:
  manifest.json   {"id", "name", "version", "module": "<file>.py", "features": "<file>.json"?}
  <module>.py     may define  get(ctx, path, q) / post(ctx, path, q, body) → (status, obj | bytes, content type?)
                  and FEATURES (a list in the features.json shape) — anything else is its own business
The builder reaches it at /__addon/<id>/<path> (gateway: api/addon/<id>/<path>). Delete the folder → the route answers 404,
the builder screens never show it, the AI feature list leaves it out. Nothing else changes.

Which add-ons the SITE OWNER's plan unlocks comes from the gateway (X-GS-Addons: "sections,…" with the workspace password,
so a page can't set it). unlocked(id) is the only check an add-on needs; it is done here, on the server, never in the browser.
"""
import hmac, importlib.util, json, re
from pathlib import Path

ROOT = Path(__file__).with_name("addons")
_LOADED = {}
_PLAN = {"addons": None}                # None = the gateway never said (an older gateway): everything locked
CTX = {}                                # helpers the workspace hands in (wsd.py): ai(text, system, model) …


def _load():
    if _LOADED.get("_done"): return _LOADED
    _LOADED["_done"] = True
    if not ROOT.is_dir(): return _LOADED
    for d in sorted(ROOT.iterdir()):
        try:
            m = json.loads((d / "manifest.json").read_text())
            aid = m.get("id") or d.name
            if not re.fullmatch(r"[a-z][a-z0-9-]{1,30}", aid): continue
            spec = importlib.util.spec_from_file_location("gsaddon_" + aid.replace("-", "_"), d / m.get("module", "addon.py"))
            mod = importlib.util.module_from_spec(spec); spec.loader.exec_module(mod)
            _LOADED[aid] = {"dir": d, "manifest": m, "mod": mod}
        except Exception as e:
            print("[addons] %s not loaded: %r" % (d.name, e), flush=True)
    return _LOADED


def addons(): return {k: v for k, v in _load().items() if k != "_done"}


def headers(h, password):
    """every request from the gateway: keep the owner's unlocked add-ons (trusted only with the workspace password)."""
    v = h.get("X-GS-Addons")
    got = h.get("X-WS-Pass") or ""
    if v is not None and password and got and hmac.compare_digest(got.encode(), password.encode()):
        _PLAN["addons"] = {x for x in re.split(r"[\s,]+", v.strip().lower()) if x}


def unlocked(aid):
    a = _PLAN["addons"]
    return bool(a) and (aid in a or "*" in a)


class Ctx:
    def __init__(self, aid, site, site_id=None):
        self.id = aid; self.site = site; self.site_id = site_id
        self.dir = addons()[aid]["dir"] if aid in addons() else None
        self.unlocked = unlocked(aid)
        self.helpers = CTX


def _split(path):
    m = re.fullmatch(r"/__addon/([a-z][a-z0-9-]{1,30})(/.*)?", path or "")
    return (m.group(1), m.group(2) or "/") if m else (None, None)


def get(path, q, site, site_id=None):
    aid, sub = _split(path)
    a = addons().get(aid)
    if not a or not hasattr(a["mod"], "get"): return 404, {"error": "no_addon"}, None
    r = a["mod"].get(Ctx(aid, site, site_id), sub, q)
    return (tuple(r) + (None,))[:3]


def post(path, q, site, body, site_id=None):
    aid, sub = _split(path)
    a = addons().get(aid)
    if not a or not hasattr(a["mod"], "post"): return 404, {"error": "no_addon"}, None
    r = a["mod"].post(Ctx(aid, site, site_id), sub, q, body or {})
    return (tuple(r) + (None,))[:3]


def features():
    """feature-list entries of every add-on present (gsfeatures.py adds them to the one list every AI reads)."""
    out = []
    for a in addons().values():
        for f in getattr(a["mod"], "FEATURES", None) or []:
            if isinstance(f, dict) and f.get("id"): out.append(dict(f, addon=a["manifest"].get("id")))
    return out


def screens():
    """for the builder: which add-ons exist and are unlocked (it loads their screens itself)."""
    return [{"id": k, "name": v["manifest"].get("name"), "version": v["manifest"].get("version"), "unlocked": unlocked(k)} for k, v in addons().items()]
