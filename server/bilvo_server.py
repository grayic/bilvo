# Bilvo Self-Hosted — the self-hosted server.
# Copyright (C) 2026 Grayic LLC. Licensed under the Functional Source License, Version 1.1, ALv2 Future License (FSL-1.1-ALv2; see LICENSE).
"""One person, one computer: serves the visual builder and forwards its calls to the site engine (engine/wsd.py), which
runs next to it in the same container. No accounts, billing, cloud hosting or Bilvo AI — those are the cloud version's.

Environment:
  BILVO_PORT       port to listen on (default 3000)
  BILVO_BIND       address to listen on (default 0.0.0.0 inside Docker; publish it to 127.0.0.1 on your machine)
  BILVO_PASSWORD   optional: ask for this password (browser sign-in box, user "bilvo") before anything opens
  WS_PASS          the secret between this server and the engine (made at start by boot.sh)
  ENGINE           the engine's address (default http://127.0.0.1:8080)
  BILVO_TEMPLATES  the free starter templates (default ../templates next to this folder)
  BILVO_DATA       where form messages from the preview are kept (default ~/forms)
"""
import asyncio, base64, hashlib, hmac, json, os, re, secrets, shutil, subprocess, time, urllib.parse
from pathlib import Path

import aiohttp
from aiohttp import web

E = os.environ.get
HERE = Path(__file__).resolve().parent
STATIC = Path(E("BILVO_STATIC", str(HERE.parent / "builder")))
ENGINE = E("ENGINE", "http://127.0.0.1:8080").rstrip("/")
PASS = E("WS_PASS", "")
PASSWORD = E("BILVO_PASSWORD", "")
WID = "local"
BASE = "/w/" + WID
VERSION = "0.2.0"
SESSION = None
STATE = {"new": False}
SEALED = "sandbox allow-scripts allow-forms allow-popups allow-popups-to-escape-sandbox allow-modals; frame-ancestors 'self'"
EDIT_CSP = "script-src 'none'; object-src 'none'; frame-ancestors 'self'"
AI_NAMES = ("claude", "codex", "cursor", "copilot")
# cloud-only parts of the engine API: never forwarded here
CLOUD_ONLY = re.compile(r"^(figma/|unsplash/|collab/|import/|addon/|photolib|wsync/|token$)")
TEMPLATES = Path(E("BILVO_TEMPLATES", str(HERE.parent / "templates")))
FORMS = Path(E("BILVO_DATA", str(Path.home() / "forms")))


def preview_key():
    return hmac.new(PASS.encode(), b"preview:" + WID.encode(), hashlib.sha256).hexdigest()[:32] if PASS else "nokey"


PBASE = BASE + "/k/" + preview_key()


def build_version():
    h = hashlib.sha256()
    for f in sorted(STATIC.glob("*.js")) + sorted(STATIC.glob("*.css")):
        try: h.update(f.read_bytes())
        except OSError: pass
    return h.hexdigest()[:12]


BUILD = build_version()


# ---------- the engine ----------
async def engine(method, path, body=None, params=None, headers=None, timeout=60, raw=False):
    h = {"X-WS-Pass": PASS}
    h.update(headers or {})
    try:
        async with SESSION.request(method, ENGINE + path, params=params, headers=h, timeout=aiohttp.ClientTimeout(total=timeout),
                                   **({"data": body} if isinstance(body, (bytes, bytearray)) else {"json": body} if body is not None else {})) as r:
            data = await r.read()
            if raw: return r, data
            try: return json.loads(data or b"{}")
            except Exception: return {"error": "engine", "status": r.status}
    except (aiohttp.ClientError, asyncio.TimeoutError) as e:
        if raw: raise
        return {"error": "unreachable", "message": "The site engine isn't answering yet (%s)." % type(e).__name__}


async def engine_ready(wait=0):
    t0 = time.time()
    while True:
        st = await engine("GET", "/__status", timeout=4)
        if isinstance(st, dict) and "error" not in st: return st
        if time.time() - t0 > wait: return None
        await asyncio.sleep(1)


def same_origin(req):
    o = req.headers.get("Origin")
    if o and urllib.parse.urlsplit(o).netloc != req.host: raise web.HTTPForbidden(text="cross-site request")


# ---------- the page ----------
async def index(req):
    html = (STATIC / "index.html").read_text()
    html = html.replace("{{P}}", "")
    html = re.sub(r'(/static/[\w.-]+\.(?:js|css))"', lambda m: '%s?v=%s"' % (m.group(1), BUILD), html)
    # tell the page it runs in Bilvo Self-Hosted (no cloud features)
    html = html.replace("<head>", "<head><script>window.BILVO_OSS={version:%s}</script>" % json.dumps(VERSION), 1)
    return web.Response(text=html, content_type="text/html", headers={"Cache-Control": "no-store"})


# ---------- account (always the one local person) ----------
async def api_me(req):
    st = await engine("GET", "/__status?view=1", timeout=8)
    running = isinstance(st, dict) and "error" not in st
    sites = (await engine("GET", "/__sites", timeout=15)) if running else {}
    site_list = sites.get("sites") if isinstance(sites, dict) else []
    site_list = site_list if isinstance(site_list, list) else []
    # one site per browser tab: a tab that asks for its own site gets that site's status and addresses
    tab = req.query.get("site") or ""
    gone = False
    if running and re.fullmatch(r"[0-9a-f]{8}", tab):
        if tab in {x.get("id") for x in site_list if isinstance(x, dict)}:
            st2 = await engine("GET", "/__status?view=1", headers={"X-GS-Pin": tab, "X-GS-Site": tab}, timeout=8)
            st = st2 if isinstance(st2, dict) and "error" not in st2 and st2.get("site_id") == tab else st
        else: tab, gone = "", True
    else: tab = ""
    sid = (st or {}).get("site_id") if running else None
    name = next((x.get("name") for x in site_list if isinstance(x, dict) and x.get("id") == sid), None)
    ws = {"id": WID, "running": running, "status": st if running else None, "base": BASE + "/s/" + tab if tab else BASE,
          "pbase": BASE + "/s/" + tab + "/k/" + preview_key() if tab else PBASE, "pin": tab or None,
          "site": sid, "site_name": name, "reset_at": None, "local": False, "prompt": ""}
    out = {"signed_in": True, "oss": True, "build": BUILD, "email": "", "name": "You", "avatar": "", "plan": "Self-Hosted",
           "auto_import": False, "canvas": True, "cms_edit": True, "team": False, "ws": ws, "last_prompt": "",
           "unsplash": {"connected": False, "skipped": True, "via": ""}, "ai_soon": [], "notes": True, "profile": True,
           "onboard": not site_list and not sid, "onb_again": False, "has_sites": bool(site_list or sid), "forms": True}
    if starter_templates(): out["templates"] = len(starter_templates()); out["tpl_asis"] = True
    if gone: out["pin_gone"] = True
    if STATE["new"]: out["new_site"] = True
    return web.json_response(out)


async def api_profile(req): return web.json_response({"ok": True})
async def signout(req): return web.json_response({"ok": True})


async def api_settings(req):
    st = await engine("GET", "/__status", timeout=8)
    st = st if isinstance(st, dict) and "error" not in st else {}
    ais = st.get("ais") or {}
    return web.json_response({
        "email": "", "oss": True, "account": {"plan": "oss", "plan_label": "Self-Hosted", "paid": True, "plan_active": True, "manage_billing": False,
                                              "website_builds": None, "orders": []},
        "store": "https://bilvo.io", "domain_limit": None, "domains_used": 0, "domains_on": False, "domains": [],
        "hosting_use": None, "hosting": {}, "unsplash": {"connected": False, "via": None}, "cancel_on": False, "live": None,
        "ai": {"ws": True, "running": bool(st), **{a: bool(ais.get(a)) for a in AI_NAMES}, "claude_key": bool(st.get("claude_key")),
               "usage": st.get("usage") or {}, "signin_off": False, "bilvo_ai": None, "own_limit": {}, "own_limit_on": False}})


def sh(cmd, env=None, stdin=None, timeout=30):
    e = dict(os.environ, **(env or {}))
    e.pop("WS_PASS", None); e.pop("BILVO_PASSWORD", None)
    try: return subprocess.run(["bash", "-c", cmd], env=e, input=stdin, capture_output=True, timeout=timeout).returncode
    except Exception: return -1


TERM_RESTART = "tmux kill-server 2>/dev/null; tmux -u new -d -s gs -x 140 -y 40 bash /opt/gsws/session.sh"
# the AI's terminal (its sign-in runs there) can end when a sign-in fails (e.g. GitHub refuses a code request):
# Connect starts it again, in ~/work, so a fresh sign-in link appears
TERM_ENSURE = 'tmux has-session -t gs 2>/dev/null || { cd "$HOME/work" 2>/dev/null; tmux -u new -d -s gs -x 140 -y 40 bash /opt/gsws/session.sh; sleep 2; }'
DISCONNECT_SH = """cd "$HOME" || exit 0
case "$AI" in
  codex) rm -f .codex/auth.json ;;
  cursor) cursor-agent logout >/dev/null 2>&1; rm -f .config/cursor/auth.json ;;
  copilot) timeout 20 copilot logout >/dev/null 2>&1 ;;
  *) rm -f .claude/.credentials.json .gsws/anthropic_key ;;
esac
""" + TERM_RESTART


async def api_settings_ai(req):
    same_origin(req)
    act = req.match_info["act"]; body = await req.json() if req.can_read_body else {}
    ai = body.get("ai") if body.get("ai") in AI_NAMES else "claude"
    if not await engine_ready(20): return web.json_response({"error": "starting"}, status=503)
    if act == "connect":
        mode = body.get("mode") if body.get("mode") in ("code", "browser") else None
        await asyncio.to_thread(sh, TERM_ENSURE)
        return web.json_response(await engine("POST", "/__connect", {"ai": ai, "mode": mode}, timeout=40))
    if act == "status":
        st = await engine("GET", "/__status") or {}
        return web.json_response({"ais": st.get("ais") or {}, "login_failed": bool(st.get("login_failed")), "login_url": st.get("login_url"), "login_code": st.get("login_code")})
    if act == "code":
        code = str(body.get("code") or "").strip()
        if not re.fullmatch(r"[A-Za-z0-9#_\-.~/]{20,400}", code): return web.json_response({"error": "bad_code"}, status=400)
        await asyncio.to_thread(sh, 'tmux send-keys -t gs -l "$CODE"; sleep 0.4; tmux send-keys -t gs Enter', {"CODE": code})
        return web.json_response({"ok": True})
    if act == "callback": return web.json_response(await engine("POST", "/__callback", {"url": str(body.get("url") or "")[:2000]}, timeout=40))
    if act == "key": return web.json_response(await engine("POST", "/__connect/apikey", {"key": str(body.get("key") or "")[:400], "ai": ai}, timeout=30))
    if act == "disconnect":
        st = await engine("GET", "/__status") or {}
        if st.get("running") or st.get("busy"): return web.json_response({"error": "ai_busy"}, status=409)
        await asyncio.to_thread(sh, DISCONNECT_SH, {"AI": ai})
        return web.json_response({"ok": True})
    if act == "limit": return web.json_response({"error": "cloud_only"}, status=404)
    raise web.HTTPNotFound()


# ---------- sites ----------
async def api_sites(req):
    st = await engine_ready(0)
    r = (await engine("GET", "/__sites", timeout=20)) if st else {}
    r = r if isinstance(r, dict) and "sites" in r else {"sites": [], "open": None}
    return web.json_response(dict(r, running=bool(st), saved=False, base=BASE, pbase=PBASE, agent=(st or {}).get("agent") or "claude"))


async def api_site_action(req):
    same_origin(req)
    act = req.match_info["act"]
    if act not in ("open", "rename", "delete", "duplicate"): return web.json_response({"error": "cloud_only"}, status=404)
    body = await req.json()
    r = await engine("POST", "/__sites/" + act, {"id": str(body.get("id", ""))[:16], "name": str(body.get("name", ""))[:60]},
                     timeout=300 if act == "duplicate" else 60)
    if r.get("error") == "ai_busy": return web.json_response(r, status=409)
    if r.get("error"): return web.json_response(r, status=400)
    STATE["new"] = False
    return web.json_response(r)


QUICK_FIRST = "Quick build my website. "
PROMPT_MAX = 6000
CREATE = asyncio.Lock()


async def api_create(req):
    """A new site: blank (no AI) or built by the person's own AI from their words (the AI's own design)."""
    same_origin(req)
    if CREATE.locked(): return web.json_response({"error": "ai_busy", "message": "Your new site is already starting."}, status=409)
    async with CREATE:
        body = await req.json()
        prompt = (body.get("prompt") or "").strip()
        if len(prompt) > PROMPT_MAX: return web.json_response({"error": "too_long", "message": "That request is too long."}, status=413)
        agent = body.get("agent") if body.get("agent") in AI_NAMES else "claude"
        if not await engine_ready(30): return web.json_response({"error": "full"}, status=503)
        if body.get("mode") == "blank":
            name = re.sub(r"\s+", " ", str(body.get("name") or prompt or "")).strip()[:60]
            r = await engine("POST", "/__sites/new", {"mode": "blank", "name": name, "agent": agent}, timeout=60)
        elif body.get("mode") == "template":
            return await template_start(body, agent)
        elif body.get("mode") in (None, "", "bilvo", "design", "quick"):
            if len(prompt) < 3: return web.json_response({"error": "prompt"}, status=400)
            r = await engine("POST", "/__sites/new", {"first": QUICK_FIRST + prompt, "agent": agent, "mode": "quick",
                                                      "ai": str(body.get("ai") or "")[:20], "qid": secrets.token_hex(16)}, timeout=60)
        else:
            return web.json_response({"error": "cloud_only", "message": "Templates, imports and Figma are part of Bilvo Cloud (bilvo.io)."}, status=400)
        if r.get("error") == "ai_busy": return web.json_response({"error": "ai_busy"}, status=409)
        if not r.get("ok"): return web.json_response({"error": "busy", "detail": r.get("error")}, status=503)
        if body.get("mode") != "blank":           # no plan to count here: the AI's first message may run at once
            await engine("POST", "/__sites/go", {"id": r.get("id")}, timeout=30)
        STATE["new"] = False
        return web.json_response({"ws": WID, "site": r.get("id")})


# ---------- the free starter templates (templates/<id>: a finished site, started "as it is") ----------
_TPL = {"at": 0, "rows": []}


def starter_templates():
    try: at = (TEMPLATES / "index.json").stat().st_mtime
    except OSError: return []
    if at != _TPL["at"]:
        try: rows = json.loads((TEMPLATES / "index.json").read_text()).get("templates") or []
        except (OSError, ValueError): rows = []
        _TPL.update(at=at, rows=[r for r in rows if isinstance(r, dict) and re.fullmatch(r"[a-z0-9-]{3,80}", str(r.get("id", "")))
                                 and (TEMPLATES / r["id"] / "index.html").is_file()])
    return _TPL["rows"]


def tpl_dir(tid):
    return TEMPLATES / tid if any(r["id"] == tid for r in starter_templates()) else None


async def api_templates(req): return web.json_response({"templates": starter_templates()})


async def tpl_thumb(req):
    d = tpl_dir(req.match_info["id"])
    if not d or not (d / "thumb.jpg").is_file(): raise web.HTTPNotFound()
    return web.FileResponse(d / "thumb.jpg", headers={"Cache-Control": "max-age=3600"})


async def tpl_preview(req):
    """/tpl/<id>/<file>: a template's live preview, sealed like a site preview."""
    d = tpl_dir(req.match_info["id"])
    rel = req.match_info["tail"] or "index.html"
    if not d or any(x in ("", "..", ".") or x.startswith(".") for x in rel.split("/")): raise web.HTTPNotFound()
    f = (d / rel).resolve()
    if not str(f).startswith(str(d.resolve()) + os.sep) or not f.is_file() or f.name == "thumb.jpg": raise web.HTTPNotFound()
    return web.FileResponse(f, headers={"Content-Security-Policy": SEALED, "Cache-Control": "no-store"})


async def template_start(body, agent):
    """A new site from a free starter template, exactly as it looks (no AI run)."""
    tid = str(body.get("template") or "")
    row = next((r for r in starter_templates() if r["id"] == tid), None)
    if not row: return web.json_response({"error": "template", "message": "That template isn't here. Pick another one."}, status=400)
    r = await engine("POST", "/__sites/new", {"first": "Fill my template. " + row.get("name", tid), "agent": agent, "mode": "template",
                                              "template": tid, "qid": secrets.token_hex(16)}, timeout=60)
    if r.get("error") == "ai_busy": return web.json_response({"error": "ai_busy"}, status=409)
    if not r.get("ok"): return web.json_response({"error": "busy", "detail": r.get("error")}, status=503)
    sid = r.get("id")
    folder = re.sub(r"[^a-z0-9-]+", "-", str(row.get("variant") or tid).lower()).strip("-")[:40] or "site"
    def place():
        dst = Path.home() / "work" / folder
        if dst.exists(): shutil.rmtree(dst)
        shutil.copytree(TEMPLATES / tid, dst, ignore=shutil.ignore_patterns("thumb.jpg"), symlinks=False)
    try: await asyncio.to_thread(place); ok = True
    except OSError: ok = False
    if not ok or not (await engine("POST", "/__sites/template", {"folder": folder, "id": sid, "asis": True, "name": str(row.get("name") or "")[:60]})).get("ok"):
        await engine("POST", "/__sites/delete", {"id": sid})
        return web.json_response({"error": "busy"}, status=503)
    STATE["new"] = False
    return web.json_response({"ws": WID, "site": sid})


# ---------- forms: messages go to the owner's webhook (no email service here) ----------
FORM_MAX = 64 * 1024
FORM_LOCK = asyncio.Lock()
FORM_RATE = {}


def form_site(req):
    s = req.headers.get("X-GS-Site") or ""
    return s if re.fullmatch(r"[0-9a-f]{8}", s) else None


def form_conf(site):
    try: return json.loads((FORMS / (site + ".json")).read_text())
    except (OSError, ValueError): return {}


def form_save(site, conf):
    FORMS.mkdir(parents=True, exist_ok=True)
    tmp = FORMS / (site + ".json.tmp"); tmp.write_text(json.dumps(conf)); tmp.replace(FORMS / (site + ".json"))


def form_entries(site):
    try: return [json.loads(x) for x in (FORMS / (site + ".jsonl")).read_text().splitlines() if x.strip()]
    except (OSError, ValueError): return []


def form_state(site):
    c = form_conf(site)
    return {"oss": True, "email": "", "account": "", "default": False, "verified": False, "pending": "", "free": False,
            "month_max": None, "month_used": 0, "forms_cms": {}, "mail_off": [], "webhook": c.get("webhook") or "",
            "webhook_last": c.get("webhook_last"), "entries": len(form_entries(site)),
            "entries_csv": "/api/forms/entries.csv?site=" + site}


async def site_of(req):
    s = form_site(req)
    if s: return s
    st = await engine("GET", "/__status?view=1", timeout=8)
    s = (st or {}).get("site_id") if isinstance(st, dict) else None
    return s if s and re.fullmatch(r"[0-9a-f]{8}", s) else None


def hook_ok(u):
    p = urllib.parse.urlsplit(u)
    return p.scheme in ("https", "http") and bool(p.hostname) and len(u) <= 500


async def hook_send(url, fields):
    try:
        async with SESSION.post(url, data=fields, timeout=aiohttp.ClientTimeout(total=15), allow_redirects=False) as r:
            return {"ok": 200 <= r.status < 400, "status": r.status, "at": time.time()}
    except Exception as e:
        return {"ok": False, "status": type(e).__name__, "at": time.time()}


async def api_forms(req):
    site = await site_of(req)
    if not site: return web.json_response({"error": "Open a site first."}, status=400)
    if req.method == "GET": return web.json_response(form_state(site))
    same_origin(req)
    b = await req.json() if req.can_read_body else {}
    op = b.get("op")
    async with FORM_LOCK:
        c = form_conf(site)
        if op == "hook":
            u = str(b.get("url") or "").strip()
            if not hook_ok(u): return web.json_response({"error": "Use a web address that starts with https://"}, status=400)
            c["webhook"] = u; c.pop("webhook_last", None)
        elif op == "hook_off": c.pop("webhook", None); c.pop("webhook_last", None)
        elif op == "hook_test":
            if not c.get("webhook"): return web.json_response({"error": "Add a webhook first."}, status=400)
            c["webhook_last"] = await hook_send(c["webhook"], {"_form": "Test", "_test": "1", "message": "A test message from Bilvo Self-Hosted"})
        else:
            return web.json_response({"error": "In Bilvo Self-Hosted, form messages go to a webhook. Email delivery is part of Bilvo Cloud (bilvo.io)."}, status=400)
        form_save(site, c)
    out = form_state(site)
    if op == "hook_test": out["test"] = c["webhook_last"]
    return web.json_response(out)


async def api_forms_csv(req):
    site = req.query.get("site") or ""
    if not re.fullmatch(r"[0-9a-f]{8}", site): raise web.HTTPNotFound()
    import csv, io
    rows = form_entries(site)
    keys = ["time", "_form"] + sorted({k for r in rows for k in r.get("fields", {}) if k != "_form"})
    buf = io.StringIO(); w = csv.writer(buf); w.writerow(keys)
    for r in rows:
        f = r.get("fields", {})
        # a cell that starts with = + - @ is kept as text in a spreadsheet
        w.writerow([("'" + v if v[:1] in "=+-@" else v) for v in
                    [time.strftime("%Y-%m-%d %H:%M", time.localtime(r.get("t", 0)))] + [str(f.get(k, "")) for k in keys[1:]]])
    return web.Response(text=buf.getvalue(), content_type="text/csv",
                        headers={"Content-Disposition": 'attachment; filename="form-messages-%s.csv"' % site, "Cache-Control": "no-store"})


async def form_submit(req):
    """A visitor sent a form in the preview: kept on this computer and passed on to the site's webhook."""
    cors = {"Access-Control-Allow-Origin": "*"}
    site = req.match_info["site"]
    ip = req.remote or "?"
    now = time.time(); FORM_RATE[ip] = [x for x in FORM_RATE.get(ip, []) if now - x < 60] + [now]
    if len(FORM_RATE[ip]) > 20: return web.json_response({"error": "slow down"}, status=429, headers=cors)
    if (req.content_length or 0) > FORM_MAX: return web.json_response({"error": "too big"}, status=413, headers=cors)
    data = await req.post()
    fields = {str(k)[:80]: str(v)[:5000] for k, v in list(data.items())[:60] if isinstance(v, str)}
    async with FORM_LOCK:
        FORMS.mkdir(parents=True, exist_ok=True)
        with open(FORMS / (site + ".jsonl"), "a") as fh: fh.write(json.dumps({"t": now, "fields": fields}) + "\n")
        c = form_conf(site)
    if c.get("webhook"):
        res = await hook_send(c["webhook"], fields)
        async with FORM_LOCK:
            c = form_conf(site); c["webhook_last"] = res; form_save(site, c)
    return web.json_response({"ok": True}, headers=cors)


def forms_tag(endpoint):
    return ('<script src="bilvo-forms.js" data-endpoint="%s" defer></script>' % html_attr(endpoint)).encode()


def html_attr(s): return str(s).replace("&", "&amp;").replace('"', "&quot;").replace("<", "&lt;")


def zip_with_forms(data, webhook):
    """The downloaded site: every page with a Bilvo form gets the small form sender, pointed at the owner's webhook."""
    import io, zipfile
    src = zipfile.ZipFile(io.BytesIO(data)); out = io.BytesIO(); added = False
    with zipfile.ZipFile(out, "w", zipfile.ZIP_DEFLATED) as z:
        for i in src.infolist():
            b = src.read(i)
            if i.filename.lower().endswith((".html", ".htm")) and b'data-gs-form="bilvo"' in b and b"bilvo-forms.js" not in b:
                depth = i.filename.count("/")
                tag = forms_tag(webhook).replace(b'src="bilvo-forms.js"', ('src="%sbilvo-forms.js"' % ("../" * depth)).encode())
                k = b.lower().rfind(b"</body>"); b = b[:k] + tag + b[k:] if k >= 0 else b + tag; added = True
            z.writestr(i, b)
        if added: z.writestr("bilvo-forms.js", (STATIC / "bilvo-forms.js").read_bytes())
    return out.getvalue()


async def api_action(req):
    same_origin(req)
    act = req.match_info["act"]
    if act == "start": return web.json_response({"ok": bool(await engine_ready(20))})
    if act == "new": STATE["new"] = True; return web.json_response({"ok": True})
    if act == "keep": STATE["new"] = False; return web.json_response({"ok": True})
    if act in ("stop", "delete"): return web.json_response({"ok": True})
    raise web.HTTPNotFound()


async def api_sitename(req): return web.json_response({"ok": True, "free": True})


# ---------- cloud-only parts: a clear, quiet "not here" ----------
CLOUD_MSG = "This is part of Bilvo Cloud (bilvo.io). In Bilvo Self-Hosted, download your site and host it anywhere."


async def cloud_only(req):
    return web.json_response({"error": "cloud_only", "message": CLOUD_MSG}, status=404)


async def no_credits(req): return web.json_response({"credits": None})
async def no_mcp(req): return web.json_response({"enabled": False, "apps": [], "activity": [], "site_urls": []})
async def no_hosting(req): return web.json_response({})
async def no_git(req): return web.json_response({"linked": False, "available": False})


# ---------- the engine's API and the site's pages ----------
async def ws_api(req):
    """/w/local/api/<name> → the engine's /__<name>."""
    name = req.match_info["name"]
    if CLOUD_ONLY.match(name): return await cloud_only(req)
    if req.method == "POST": same_origin(req)
    body = await req.read() if req.method in ("POST", "PUT") else None
    hdr = {}
    if req.headers.get("Content-Type"): hdr["Content-Type"] = req.headers["Content-Type"]
    if re.fullmatch(r"[0-9a-f]{8}", req.headers.get("X-GS-Site") or ""): hdr["X-GS-Site"] = req.headers["X-GS-Site"]
    pin = req.match_info.get("pin")
    if pin: hdr["X-GS-Pin"] = pin; hdr["X-GS-Site"] = pin
    hdr["X-GS-Cms-Max"] = "0"                       # no plan limits here
    tmo = 300 if name in ("ai/edit", "upload", "asset", "seo/fix", "theme/adopt", "chat") else 120
    try:
        r, data = await engine(req.method, "/__" + name, body=body, params=req.query, headers=hdr, timeout=tmo, raw=True)
    except asyncio.TimeoutError: return web.json_response({"error": "timeout"}, status=504)
    except aiohttp.ClientError: return web.json_response({"error": "asleep"}, status=409)
    hd = {"Cache-Control": "no-store"}
    for k in ("X-GS-Ver", "Content-Disposition"):
        if r.headers.get(k): hd[k] = r.headers[k]
    return web.Response(body=data, status=r.status, content_type=r.content_type, charset=r.charset, headers=hd)


async def ws_panel(req):
    """/w/local/p/<path> (and the preview-key address) → the engine's site files, sealed like on Bilvo Cloud."""
    if "key" in req.match_info and not hmac.compare_digest(req.match_info["key"], preview_key()): raise web.HTTPNotFound()
    path = "/" + req.match_info["tail"]
    if path != "/__zip" and not path.startswith(("/site/", "/live/", "/thumb/")): raise web.HTTPNotFound()
    if any(x in ("..", ".") or x.startswith(".") for x in urllib.parse.unquote(path).replace("\\", "/").split("/")[1:]): raise web.HTTPNotFound()
    if "key" in req.match_info and path == "/__zip": raise web.HTTPNotFound()
    edit = path.startswith("/site/") and req.query.get("edit") == "1"
    hdr = {}
    pin = req.match_info.get("pin")
    if pin: hdr["X-GS-Pin"] = pin; hdr["X-GS-Site"] = pin
    q = "?edit=1" if edit else ("?langmax=50" if path == "/__zip" else "")
    try:
        r, body = await engine("GET", urllib.parse.quote(path) + q, headers=hdr, timeout=180, raw=True)
    except (aiohttp.ClientError, asyncio.TimeoutError):
        return web.Response(status=503, content_type="text/html", headers={"Cache-Control": "no-store", "Retry-After": "3"},
                            text='<!doctype html><meta charset="utf-8"><meta http-equiv="refresh" content="3"><title></title>')
    h = {k: v for k, v in r.headers.items() if k.lower() in ("content-type", "content-disposition", "cache-control", "x-gs-ver")}
    h["Content-Security-Policy"] = EDIT_CSP if edit else SEALED
    if "key" in req.match_info and not edit and path.endswith((".json", ".woff2", ".woff", ".ttf", ".otf")): h["Access-Control-Allow-Origin"] = "*"
    if not edit and path.startswith(("/site/", "/live/")) and "text/html" in (r.headers.get("content-type") or "") and r.status == 200:
        tag = ('<script src="/static/plink.js?v=%s"></script>' % BUILD).encode()
        if b'data-gs-form="bilvo"' in body:            # the preview's forms send to this computer (and the webhook)
            site = pin or await current_site()
            if site: tag += ('<script src="/static/bilvo-forms.js?v=%s" data-endpoint="/forms/submit/%s" defer></script>' % (BUILD, site)).encode()
        i = body.lower().rfind(b"</body>"); body = body[:i] + tag + body[i:] if i >= 0 else body + tag
    if path == "/__zip" and r.status == 200 and body[:2] == b"PK":
        site = pin or await current_site()
        try: body = await asyncio.to_thread(zip_with_forms, body, (form_conf(site) if site else {}).get("webhook") or "")
        except Exception: pass                             # the plain download, as the engine made it
    return web.Response(body=body, status=r.status, headers=h)


async def current_site():
    st = await engine("GET", "/__status?view=1", timeout=8)
    s = (st or {}).get("site_id") if isinstance(st, dict) else None
    return s if s and re.fullmatch(r"[0-9a-f]{8}", s) else None


async def ws_term(req):
    """/w/local/term… → the workspace terminal (ttyd on :7681), for the AI tool's own sign-in."""
    tail = req.match_info.get("tail", "")
    url = "http://127.0.0.1:7681%s/term%s" % (BASE, tail)
    auth = {"Authorization": "Basic " + base64.b64encode(("gs:" + PASS).encode()).decode()}
    if req.headers.get("Upgrade", "").lower() == "websocket":
        ws_out = web.WebSocketResponse(protocols=("tty",)); await ws_out.prepare(req)
        async with SESSION.ws_connect(url.replace("http", "ws", 1), protocols=("tty",), headers=auth) as ws_in:
            async def pump(a, b):
                async for m in a:
                    if m.type == aiohttp.WSMsgType.BINARY: await b.send_bytes(m.data)
                    elif m.type == aiohttp.WSMsgType.TEXT: await b.send_str(m.data)
                    else: break
            await asyncio.gather(pump(ws_out, ws_in), pump(ws_in, ws_out), return_exceptions=True)
        return ws_out
    async with SESSION.get(url, params=req.query, headers=auth) as r:
        return web.Response(body=await r.read(), status=r.status, content_type=r.content_type, charset=r.charset)


# ---------- safety ----------
@web.middleware
async def headers(req, handler):
    resp = await handler(req)
    resp.headers.setdefault("X-Content-Type-Options", "nosniff")
    resp.headers.setdefault("Referrer-Policy", "same-origin")
    if not req.path.startswith(BASE + "/") or "/api/" in req.path:
        resp.headers.setdefault("X-Frame-Options", "SAMEORIGIN")
    return resp


@web.middleware
async def password(req, handler):
    """Optional: BILVO_PASSWORD turns on a browser sign-in box (user "bilvo"). Sealed preview addresses carry their own key."""
    if not PASSWORD or "/k/" in req.path or req.path.startswith("/forms/submit/"): return await handler(req)
    a = req.headers.get("Authorization", "")
    if a.startswith("Basic "):
        try: user, _, pw = base64.b64decode(a[6:]).decode().partition(":")
        except Exception: user, pw = "", ""
        if hmac.compare_digest(pw, PASSWORD): return await handler(req)
    return web.Response(status=401, text="Sign in", headers={"WWW-Authenticate": 'Basic realm="Bilvo", charset="UTF-8"'})


async def on_start(app):
    global SESSION
    SESSION = aiohttp.ClientSession(auto_decompress=False)


async def on_stop(app):
    await SESSION.close()


def make_app():
    app = web.Application(client_max_size=26 * 1024 * 1024, middlewares=[password, headers])
    a = app.router
    a.add_get("/", index)
    a.add_static("/static", STATIC)
    a.add_get("/api/me", api_me)
    a.add_post("/api/profile", api_profile)
    a.add_post("/api/signout", signout)
    a.add_get("/api/settings", api_settings)
    a.add_post("/api/settings/ai/{act}", api_settings_ai)
    a.add_get("/api/sites", api_sites)
    a.add_post("/api/sites/{act}", api_site_action)
    a.add_post("/api/ws", api_create)
    a.add_post("/api/ws/{act}", api_action)
    a.add_get("/api/sitename", api_sitename)
    a.add_get("/api/templates", api_templates)
    a.add_get("/api/templates/{id:[a-z0-9-]{3,80}}/thumb.jpg", tpl_thumb)
    a.add_get("/tpl/{id:[a-z0-9-]{3,80}}/{tail:.*}", tpl_preview)
    a.add_route("GET", "/api/forms", api_forms)
    a.add_route("POST", "/api/forms", api_forms)
    a.add_get("/api/forms/entries.csv", api_forms_csv)
    a.add_post("/forms/submit/{site:[0-9a-f]{8}}", form_submit)
    a.add_get("/api/credits", no_credits)
    a.add_get("/api/mcp", no_mcp)
    a.add_get("/api/hosting", no_hosting)
    a.add_get("/api/git", no_git)
    a.add_route("*", BASE + "/s/{pin:[0-9a-f]{8}}/api/{name:.+}", ws_api)
    a.add_route("*", BASE + "/api/{name:.+}", ws_api)
    a.add_get(BASE + "/p/{tail:.*}", ws_panel)
    a.add_get(BASE + "/k/{key}/p/{tail:.*}", ws_panel)
    a.add_get(BASE + "/s/{pin:[0-9a-f]{8}}/p/{tail:.*}", ws_panel)
    a.add_get(BASE + "/s/{pin:[0-9a-f]{8}}/k/{key}/p/{tail:.*}", ws_panel)
    a.add_route("*", BASE + "/term{tail:.*}", ws_term)
    a.add_route("*", "/api/{tail:.*}", cloud_only)          # everything else the cloud has (billing, hosting, domains, sharing…)
    app.on_startup.append(on_start); app.on_cleanup.append(on_stop)
    return app


if __name__ == "__main__":
    web.run_app(make_app(), host=E("BILVO_BIND", "0.0.0.0"), port=int(E("BILVO_PORT", "3000")), access_log=None)
