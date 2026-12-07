"""Many sites in one workspace (the customer's dashboard). One site is open at a time: it lives where everything
expects it (~/work, ~/.gsws/chat …), so the AI, the skill and the builder never need to know about the others.
The rest are parked in ~/sites/<id>/ with their own files, conversation, history and build state, and swap in
when opened. The AI's sign-in, Unsplash and the hub are shared by every site.

  index   ~/sites/index.json   {id: {name, named, created, updated, agent, prompt}}
  open    ~/.gsws/site_id      the id of the site in ~/work
"""
import json, os, re, secrets, shutil, subprocess, time
from pathlib import Path
import urllib.parse

ITAL = "ital"      # the per-site italic switch file (gsital.py)
AUTOTEXT = "autotext"   # a site made since step 6: Auto text sizes on tablet / phone are on by default (gsautotext.py)
H = Path.home(); W = H / "work"; G = H / ".gsws"; SITES = H / "sites"; IDX = SITES / "index.json"; CUR = G / "site_id"
# what belongs to one site besides ~/work: its conversation, edit history, build-finish record, first request, AI
PARKED = ["chat", "history", "finished.json", "first_prompt", "first_prompt.wait", "first_prompt.used", "first_prompt.paused", "first_ai", "agent", "prefetch.json", "paused", "stopped_edits", "asked_first",
          "asks.json",     # AI requests waiting for this site (wsd.ask_later): they travel with the site, never lost on a move
          "open_job.json", # the request a cut-off AI turn left unfinished (gsjob.py, 2026-11-16): "continue" gets all of it back
          "collab.json", "collab",     # who the site is shared with + its page versions (gscollab, 2026-11-04)
          "mode", "quick_build", "upgrade.json",
          "import.json", "import_scan.json", "tidy_prompt", "tidy_prompt.used",   # an import made editable without AI waits for "Tidy it with AI" (2026-10-29)
          "template.json",
          "ital", "autotext"]          # real Google-font italics for this site (gsital.py, B19): made new, or the owner turned italic on   # a site started from a Bilvo template (gstemplate.py): which one, and whether it's in   # a site copied from the customer's live site (gsimport.py, 2026-10-24): its address and copy state   # a Quick build site (no Bilvo design) + its Free-plan record (2026-10-23)


def index():
    try: return json.loads(IDX.read_text())
    except Exception: return {}


def save_index(d):
    SITES.mkdir(parents=True, exist_ok=True)
    tmp = IDX.with_suffix(".tmp"); tmp.write_text(json.dumps(d, indent=1)); tmp.replace(IDX)


def current():
    try: return CUR.read_text().strip() or None
    except Exception: return None


def new_id(): return secrets.token_hex(4)


# ---------------------------------------------------------------- projects at a time (2026-11-21 Lifetime plans)
# The gateway sends the owner's number with every call (X-GS-Projects-Max, 0 = no limit); the latest is kept here. A new,
# duplicated or received (copy link) site is refused when the builder already holds that many; deleting one makes room.
PROJ_FILE = Path(os.environ.get("GS_PROJECTS_FILE") or (Path.home() / ".gs-projects-max.json"))
_PROJ = {"n": None}


_PROJ["plan"] = ""


def set_projects_max(n, plan=None):
    try: n = max(0, int(n))
    except (TypeError, ValueError): return
    plan = re.sub(r"[^a-z0-9_]", "", str(plan or "").lower())[:30] if plan is not None else None
    projects_max()                                   # the kept values first (a fresh process)
    if _PROJ["n"] == n and (plan is None or _PROJ["plan"] == plan): return
    _PROJ["n"] = n
    if plan is not None: _PROJ["plan"] = plan
    try: PROJ_FILE.write_text(json.dumps({"n": n, "plan": _PROJ["plan"]}))
    except OSError: pass


def projects_max():
    if _PROJ["n"] is None:
        try: d = json.loads(PROJ_FILE.read_text())
        except Exception: d = {}
        try: _PROJ["n"] = max(0, int(d.get("n") or 0))
        except (TypeError, ValueError): _PROJ["n"] = 0
        _PROJ["plan"] = str(d.get("plan") or "")
    return _PROJ["n"]


# the plan one step up, named in the "projects at a time" popup (2026-11-24: "Block + upgrade popup")
NEXT_PLAN = {"free": ("Solo", "10 projects"), "solo3": ("Pro", "50 projects"), "pro3": ("Agency", "unlimited projects")}


def projects_room():
    """None when one more site fits the plan, else the refusal (a site already over keeps everything; only adding stops)."""
    m = projects_max()
    if not m: return None
    # a "Bilvo design" placeholder (template "choosing", gateway start_then_pick) is not a project: the real site takes its
    # place and the placeholder goes, so it never takes the last slot (review 2026-11-24)
    n = sum(1 for v in index().values() if not (isinstance(v, dict) and v.get("hold")))
    if n < m: return None
    up = NEXT_PLAN.get(_PROJ.get("plan") or "")
    more = ("upgrade to %s for %s: https://bilvo.io/pricing" % up) if up else "upgrade for more: https://bilvo.io/pricing"
    return {"error": "plan_limit", "limit": "projects", "pricing": "https://bilvo.io/pricing", "next_plan": up[0] if up else None,
            "message": "Your plan includes %d projects at a time and you have %d. Delete a project you no longer need to start a new one, "
                       "or %s" % (m, n, more)}


def real_project(st, work, root):
    """A project folder that is a symlink, or resolves outside its work folder, is never used (security review 2026-10-22)."""
    d = st.parent.parent
    if d.is_symlink() or st.parent.is_symlink() or st.is_symlink(): return False
    r = d.resolve()
    return r == root or str(r).startswith(str(root) + "/")


def project_in(work):
    """The Bilvo project folder inside a work folder (newest), or None."""
    best = None; root = work.resolve()
    for st in list(work.glob("*/.grayskills/state.json")) + list(work.glob(".grayskills/state.json")):
        if not real_project(st, work, root): continue
        m = st.stat().st_mtime
        if not best or m > best[0]: best = (m, st)
    return best[1].parent.parent if best else None


def title_of(p):
    """The business's own name for the dashboard card (2026-10-23: never a tagline). "Webloom · AI websites" and
    "Blade inspection in 48 hours · Bladeline" both → the brand: the title part the logo, header or © line also carries,
    else the logo's "<Name> home" label, else the shortest title part."""
    try: html = (p / "index.html").read_text(errors="ignore")
    except Exception: return ""
    import html as _h                              # &amp; → & (the page's own code writes names escaped)
    plain = lambda s: re.sub(r"\s+", " ", _h.unescape(re.sub(r"<[^>]+>", " ", s))).strip()
    m = re.search(r"<title[^>]*>(.*?)</title>", html, re.S | re.I)
    parts = [x.strip() for x in re.split(r"\s[|\-–—·:]\s", plain(m.group(1)))] if m else []
    parts = [x for x in parts if x]
    hdr = re.search(r"<(header|nav)\b.*?</\1>", html, re.S | re.I)
    hdr_text = plain(hdr.group(0))[:80].lower() if hdr else ""
    foot = " ".join(re.findall(r"©[^<]{0,80}", html)).lower()
    for x in sorted(parts, key=len):
        if len(x.split()) <= 4 and (x.lower() in foot or hdr_text.startswith(x.lower())): return x[:60]
    lab = re.search(r"aria-label=\"([^\"]{2,40}?) home\"", html, re.I)
    if lab: return plain(lab.group(1))[:60]
    short_parts = [x for x in parts if len(x.split()) <= 4]
    name = (min(short_parts, key=len) if short_parts else parts[0] if parts else "")[:60]
    return "" if name.lower() in ("home", "index", "untitled", "welcome", "document", "website") else name


def short(prompt):
    """A name before the site has its own title: the business name if the request quotes one ("Tidelore Cartography"),
    else the request without its "Build a website for…" opening (2026-10-23)."""
    t = re.sub(r"^Build my website with Bilvo\.\s*", "", prompt or "").strip()
    q = re.search(r"[\"“”']([A-Z][^\"“”']{1,40}?)[\"“”']", t)
    if q and len(q.group(1).split()) <= 5: return q.group(1).strip()
    t = re.sub(r"^(please\s+)?((build|make|create|design)\s+(me\s+|us\s+)?)?(a |an |the |my |our )?(new )?(website|site|landing page|web site)\s+(for\s+)?(my |our |a |an |the )?", "", t, flags=re.I)
    return (t[:1].upper() + t[1:]).split(".")[0][:40].strip() or "New site"


def adopt_current():
    """First run with sites: the site already in ~/work becomes the first one on the dashboard."""
    if current(): return current()
    d = index(); sid = new_id()
    has = project_in(W) or (G / "chat" / "events.jsonl").exists()
    if not has: return None
    first = ""
    for f in ("first_prompt.used", "first_prompt"):
        try: first = (G / f).read_text(); break
        except Exception: pass
    d[sid] = {"name": "", "named": False, "created": time.time(), "updated": time.time(), "prompt": first[:400]}
    save_index(d); CUR.write_text(sid)
    return sid


def last_role(gdir):
    """The chat's last real message: "ai" when the AI spoke last (a question waiting for the customer)."""
    try:
        with open(gdir / "chat" / "events.jsonl", "rb") as f:
            f.seek(0, 2); f.seek(max(0, f.tell() - 8000)); rows = f.read().decode(errors="ignore").splitlines()
        for ln in reversed(rows):
            try: r = json.loads(ln).get("role")
            except Exception: continue
            if r in ("user", "ai", "note"): return r
    except Exception: pass
    return ""


def info(sid, meta, open_id, busy=False):
    """One dashboard card: name, state and numbers, read from the site's own files (open or parked)."""
    work = W if sid == open_id else SITES / sid / "work"
    gdir = G if sid == open_id else SITES / sid
    p = project_in(work) if work.exists() else None
    st = {}
    if p:
        try: st = json.loads((p / ".grayskills" / "state.json").read_text())
        except Exception: st = {}
    try: fin = json.loads((gdir / "finished.json").read_text())
    except Exception: fin = {}
    ready = bool(p and (st.get("step") == "handed-over" or "handover" in (st.get("times") or {}) or fin.get("project") == p.name))
    pages = len([f for f in p.rglob("*.html") if not any(x.startswith((".", "_")) for x in f.relative_to(p).parts)
                 and "node_modules" not in f.parts and f.relative_to(p).parts[0] != "parts"]) if p else 0   # components aren't pages
    try: agent = (gdir / "agent").read_text().strip() or "claude"
    except Exception: agent = meta.get("agent") or "claude"
    name = meta.get("name") if meta.get("named") else (title_of(p) if p else "") or meta.get("name") or short(meta.get("prompt"))
    state = "working" if sid == open_id and busy else "ready" if ready else "building" if p else "starting"
    # an unfinished build that isn't running (2026-10-27: the dashboard said "Your AI is building… 5%" for a build he
    # had stopped): stopped by the customer, parked (another site is open), or the AI asked a question and waits
    if state in ("building", "starting") and not (sid == open_id and busy):
        if sid != open_id or (gdir / "paused").exists(): state = "stopped" if p else state
        elif last_role(gdir) == "ai": state = "waiting"
    edited = max([meta.get("updated") or 0] + ([(p / "index.html").stat().st_mtime] if p and (p / "index.html").exists() else []))
    return {"id": sid, "name": name, "open": sid == open_id, "state": state, "progress": st.get("progress") if not ready else 100,
            "pages": pages, "has_index": bool(p and (p / "index.html").exists()), "project": p.name if p else None,
            "agent": agent, "created": meta.get("created"), "edited": edited, "prompt": short(meta.get("prompt"))}


def listing(busy=False):
    adopt_current()
    d, cur = index(), current()
    out = [info(sid, m, cur, busy) for sid, m in d.items()]
    return sorted(out, key=lambda x: -(x["edited"] or 0))


TRASH = SITES / ".trash"


def _move(src, dst):
    """Whatever is already at dst is moved aside to ~/sites/.trash (kept 3 days), never deleted: a mixed-up switch
    can't wipe a parked site (security review 2026-10-22). Nothing to move = nothing touched: a switch cut off by a
    restart never sends the site's real files to the trash on the next one (2026-10-23)."""
    if not (src.exists() or src.is_symlink()): return
    if dst.exists() or dst.is_symlink():
        TRASH.mkdir(parents=True, exist_ok=True)
        shutil.move(str(dst), str(TRASH / ("%d-%s-%s" % (time.time() * 1000, dst.parent.name, dst.name))))
    if src.exists(): shutil.move(str(src), str(dst))
    for x in TRASH.iterdir() if TRASH.exists() else []:
        try:
            if time.time() - int(x.name.split("-")[0]) / 1000 > 3 * 86400: shutil.rmtree(x) if x.is_dir() and not x.is_symlink() else x.unlink()
        except Exception: pass


def newest_edit(work):
    """When the site's pages, styles, scripts or images last changed (0 when unknown)."""
    t = 0.0
    try:
        for f in work.rglob("*"):
            if f.suffix.lower() in (".html", ".css", ".js", ".json", ".svg", ".png", ".jpg", ".jpeg", ".webp") and "node_modules" not in f.parts \
               and not any(x.startswith(".") for x in f.relative_to(work).parts) and f.name not in ("AGENTS.md", "CLAUDE.md"):
                t = max(t, f.stat().st_mtime)
    except Exception: pass
    return t


def park():
    """Put the open site away in ~/sites/<id>/ (nothing is lost)."""
    sid = current()
    if not sid: return
    home = SITES / sid; home.mkdir(parents=True, exist_ok=True)
    if (home / "work").exists() and project_in(home / "work") and not project_in(W):
        # a switch was cut off: the site is already parked and ~/work, ~/.gsws/chat … are fresh empty ones (the workspace
        # recreates them on start) — the parked copies are the real ones and stay
        shutil.rmtree(W, ignore_errors=True)
        for n in PARKED:
            f = G / n
            if (home / n).exists(): shutil.rmtree(f, ignore_errors=True) if f.is_dir() else f.unlink(missing_ok=True)
            else: _move(f, home / n)
    else:
        _move(W, home / "work")
        for n in PARKED: _move(G / n, home / n)
    d = index()
    # "Edited" = the newest real change to the site's own files, never the moment another site was opened (2026-10-23)
    if sid in d: d[sid]["updated"] = max(d[sid].get("updated") or 0, newest_edit(home / "work")); save_index(d)
    CUR.unlink(missing_ok=True)


def unpark(sid):
    home = SITES / sid
    _move(home / "work", W)
    for n in PARKED: _move(home / n, G / n)
    shutil.rmtree(home, ignore_errors=True)
    CUR.write_text(sid)


def fresh_work():
    W.mkdir(parents=True, exist_ok=True); (W / "uploads").mkdir(exist_ok=True); (G / "chat").mkdir(parents=True, exist_ok=True)
    for f in ("CLAUDE.md", "AGENTS.md"):
        try: shutil.copy("/opt/gsws/AGENTS.md", W / f)
        except Exception: pass


def restart_terminal():
    """The terminal's shell sat in the old ~/work: give it a fresh one there (the AI's sign-in is kept)."""
    subprocess.run(["tmux", "kill-server"], capture_output=True)
    subprocess.Popen(["tmux", "-u", "new", "-d", "-s", "gs", "-x", "140", "-y", "40", "bash", "/opt/gsws/session.sh"],
                     cwd=str(W), start_new_session=True)


def open_site(sid):
    d = index()
    if sid not in d: return {"error": "not_found"}
    if sid == current(): return {"ok": True, "id": sid}
    adopt_current(); park(); unpark(sid); fresh_work(); restart_terminal()
    return {"ok": True, "id": sid}


def new_site(first, agent, ai=None, mode=None, qid=None, imp=None):
    no = projects_room()
    if no: return no
    adopt_current(); park()
    sid = new_id(); d = index()
    d[sid] = {"name": "", "named": False, "created": time.time(), "updated": time.time(), "prompt": first[:400], "agent": agent}
    if mode == "template" and imp and imp.get("id") == "choosing": d[sid]["hold"] = True     # placeholder, see projects_room
    save_index(d)
    fresh_work(); CUR.write_text(sid)
    (G / "agent").write_text(agent)
    (G / ITAL).write_text("new")                         # a new site gets real Google-font italics (B19, decision 6; gsital.py)
    (G / AUTOTEXT).write_text("new")                     # … and Auto text sizes on tablet / phone (G3 phase 2, decision 1; gsautotext.py)
    # a Quick build waits until the gateway has counted it as one of the plan's websites (wsd /__sites/go)
    if mode != "blank":                                 # a blank site (Start from scratch): no first message, no AI starts
        (G / ("first_prompt.wait" if mode in ("quick", "import", "template") else "first_prompt")).write_text(first)
    if ai: (G / "first_ai").write_text(ai)              # the AI / model picked on the new-site screen builds it
    if mode == "template" and imp:                      # a Bilvo template: its files arrive from the gateway next
        (G / "template.json").write_text(json.dumps({"id": imp["id"], "state": "waiting", "t": time.time()}))
    if mode in ("quick", "import", "template", "blank"):   # Quick build: no Bilvo design (wsd.is_quick)
        (G / "mode").write_text("quick")
        if qid: (G / "quick_build").write_text(qid)
    if mode == "import" and imp:                        # an import is a Quick build that starts from a copy of their live site
        dom = (urllib.parse.urlsplit(imp["url"]).hostname or "").lower().removeprefix("www.")      # known from the start
        (G / "import_scan.json").unlink(missing_ok=True)
        (G / "import.json").write_text(json.dumps({"url": imp["url"], "domain": dom, "pages": int(imp.get("pages") or 5), "batch": int(imp.get("batch") or 5),
                                                   "state": "scan" if imp.get("plan") else "queued", "t": time.time()}))   # plan first (2026-10-30)
    restart_terminal()
    return {"ok": True, "id": sid}


def rename(sid, name):
    name = re.sub(r"\s+", " ", str(name or "")).strip()[:60]
    d = index()
    if sid not in d: return {"error": "not_found"}
    d[sid]["name"] = name; d[sid]["named"] = bool(name); save_index(d)
    return {"ok": True}


def delete(sid):
    """Removes the site's files and conversation for good. Deleting the open site opens the newest other one."""
    d = index()
    if sid not in d: return {"error": "not_found"}
    if sid == current():
        CUR.unlink(missing_ok=True)
        shutil.rmtree(W, ignore_errors=True)
        for n in PARKED:
            f = G / n
            shutil.rmtree(f, ignore_errors=True) if f.is_dir() else f.unlink(missing_ok=True)
        d.pop(sid); save_index(d)
        rest = sorted(d, key=lambda k: -(d[k].get("updated") or 0))
        if rest: unpark(rest[0])
        fresh_work(); restart_terminal()
    else:
        shutil.rmtree(SITES / sid, ignore_errors=True); d.pop(sid); save_index(d)
    return {"ok": True, "open": current()}


# Duplicate (2026-11-08): a copy of a whole site — pages, photos, styles, scripts, CMS, settings, theme — as a new
# parked site. Never copied: the conversation and anything else of the AI's (its asks, prompts, skill folders, the chat's
# uploads), the edit history (Undo starts fresh), who it's shared with, the Free-plan record, and the build's check
# pictures. Its live address, domain and forms record belong to the site id in the gateway, so the copy starts as a draft.
DUP_SKIP_WORK = {".claude", ".codex", ".cursor", ".copilot", ".git", "node_modules", "uploads"}
DUP_SKIP_BUILD = {"shots", "rounds", "review", "preview", "sheets", "director", "mapshot", "hero-gate"}
DUP_KEEP = ["agent", "mode", "finished.json", "template.json", "import.json", ITAL, AUTOTEXT]   # a copy keeps its fonts exactly (ital: gsital.py)


def _dup_ignore(src, names):
    d = Path(src); out = set()
    for n in names:
        f = d / n
        if f.is_symlink(): out.add(n)                                 # a link could point anywhere: never followed or kept
        elif n in ("node_modules", ".git") or n in SKILL_DIRS: out.add(n)
        elif d.name == ".grayskills" and (n in DUP_SKIP_BUILD or (n.startswith("contact-sheet") and n.endswith(".jpg"))
                                          or (n.startswith("scan-") and n.endswith(".json"))): out.add(n)   # panel counts (gsscan): remade
    return out


SKILL_DIRS = (".claude", ".codex", ".cursor", ".copilot")


def dup_name(base, taken):
    base = re.sub(r"\s+", " ", str(base or "")).strip() or "My site"
    base = re.sub(r"\s+copy(\s+\d+)?$", "", base, flags=re.I).strip() or base     # a copy of "X copy" is "X copy 2", not "X copy copy"
    for i in range(1, 100):
        tail = " copy" if i == 1 else " copy %d" % i
        n = base[:60 - len(tail)].rstrip() + tail
        if n.lower() not in taken: return n
    return (base[:50] + " copy").strip()


def spread_token():
    """A fast-edit work's token (wsd.SPREAD_MARK): unique per work."""
    return "%x-%s" % (int(time.time() * 1e6), secrets.token_hex(3))


def _fresh_spread_mark(work):
    """A copied site's waiting fast-edit steps (.grayskills/spread-pending, wsd.SPREAD_MARK) get a token of their own: with the
    original's token the workspace server took the copy for the original after a switch and ran the original's later steps
    on it (review 2026-12-04). The steps themselves stay: the copy's pages wait for the same work as the original's.
    Never fails the copy (a mark it can't rewrite is removed: the copy's first open then rebuilds its shared parts)."""
    work = Path(work)
    try: ms = [work / ".grayskills" / "spread-pending"] + list(work.glob("*/.grayskills/spread-pending"))
    except OSError: ms = []
    try: root = work.resolve()
    except OSError: return
    for m in ms:
        try:
            if m.is_symlink() or not m.is_file(): continue
            if root not in m.resolve().parents: continue          # through a linked folder: another site's, never touched
        except Exception: continue
        try:
            try: d = json.loads(m.read_text(errors="replace"))
            except ValueError: d = None
            if not isinstance(d, dict): d = {"steps": [{"kind": "parts"}]}
            d["token"] = spread_token()
            tmp = m.with_name(m.name + ".tmp"); tmp.write_text(json.dumps(d)); tmp.replace(m)
        except Exception:
            try: m.write_text("copy-" + spread_token())
            except Exception:
                try: m.unlink()
                except OSError: pass


def duplicate(sid, busy=False):
    d = index()
    if sid not in d: return {"error": "not_found"}
    no = projects_room()
    if no: return no
    cur = current()
    work = W if sid == cur else SITES / sid / "work"
    gdir = G if sid == cur else SITES / sid
    p = project_in(work) if work.is_dir() else None
    if not p or not (p / "index.html").is_file(): return {"error": "not_ready"}
    def st(f):
        try: return json.loads((gdir / f).read_text()).get("state")
        except Exception: return None
    if st("import.json") in ("scan", "queued", "copying") or st("template.json") in ("waiting", "placed"): return {"error": "not_ready"}
    taken = {(info(k, m, cur, busy).get("name") or "").lower() for k, m in d.items()}
    name = dup_name(info(sid, d[sid], cur, busy).get("name"), taken)
    nid = new_id()
    while nid in d or (SITES / nid).exists(): nid = new_id()
    home = SITES / nid; tmp = SITES / (".dup-" + nid)
    try:
        (tmp / "work").mkdir(parents=True)
        for c in work.iterdir():                                      # the work folder: the project + its top-level notes
            if c.is_symlink() or c.name in DUP_SKIP_WORK: continue
            if c.is_dir(): shutil.copytree(c, tmp / "work" / c.name, ignore=_dup_ignore, symlinks=True)
            elif c.is_file(): shutil.copy2(c, tmp / "work" / c.name)
        (tmp / "work" / "uploads").mkdir(exist_ok=True)
        for n in DUP_KEEP:
            f = gdir / n
            if f.is_file() and not f.is_symlink(): shutil.copy2(f, tmp / n)
        (tmp / "chat").mkdir()
        _fresh_spread_mark(tmp / "work")
        tmp.rename(home)
    except Exception:
        shutil.rmtree(tmp, ignore_errors=True); raise
    now = time.time()
    d = index()
    d[nid] = {"name": name, "named": True, "created": now, "updated": now, "prompt": d.get(sid, {}).get("prompt", ""),
              "agent": d.get(sid, {}).get("agent") or "claude", "copied_from": sid}
    save_index(d)
    return {"ok": True, "id": nid, "name": name}


# Copy link (2026-11-12): a site copied from a link. The gateway takes the owner's site out of their workspace, keeps only
# what Duplicate keeps (and, for another account, leaves out the owner's own things: see gateway/copylink.py), rebuilds it as
# plain files and folders and puts it here as ~/.gsws/xfer-<hex>/{work/, agent, mode, …}. receive() checks it again and adds
# it as a new parked site named "<name> (copy)". The folder never stays: taken in, or thrown away.
XFER_RE = re.compile(r"xfer-[0-9a-f]{16,40}")


def copy_name(base, taken):
    base = re.sub(r"\s+", " ", str(base or "")).strip() or "My site"
    base = re.sub(r"\s*\(copy(?:\s+\d+)?\)$", "", base, flags=re.I).strip() or base     # a copy of "X (copy)" is "X (copy 2)"
    for i in range(1, 100):
        tail = " (copy)" if i == 1 else " (copy %d)" % i
        n = base[:60 - len(tail)].rstrip() + tail
        if n.lower() not in taken: return n
    return (base[:50] + " (copy)").strip()


def _plain_tree(root):
    """Only plain files and folders, nothing that points elsewhere (a link is removed, never followed)."""
    for dp, dns, fns in os.walk(root, followlinks=False):
        for n in list(dns) + list(fns):
            f = Path(dp) / n
            if f.is_symlink() or not (f.is_dir() or f.is_file()):
                f.unlink(missing_ok=True)
                if n in dns: dns.remove(n)


def sweep_xfer(keep=None, age=3600):
    for f in G.glob("xfer-*"):
        try:
            if f.name != keep and time.time() - f.stat().st_mtime > age: shutil.rmtree(f, ignore_errors=True)
        except OSError: pass


def receive(name_dir, base_name, busy=False, source="link"):
    sweep_xfer(keep=name_dir)
    if not XFER_RE.fullmatch(str(name_dir or "")): return {"error": "bad"}
    src = G / name_dir
    if src.is_symlink() or not src.is_dir(): return {"error": "not_found"}
    try:
        no = projects_room()                         # refused: the copied files go too (finally), never left in the workspace
        if no: return no
        _plain_tree(src)
        work = src / "work"
        p = project_in(work) if work.is_dir() else None
        if not p or not (p / "index.html").is_file(): return {"error": "not_ready"}
        d = index(); cur = current()
        taken = {(info(k, m, cur, busy).get("name") or "").lower() for k, m in d.items()}
        name = copy_name(site_nm_plain(base_name), taken)
        nid = new_id()
        while nid in d or (SITES / nid).exists(): nid = new_id()
        SITES.mkdir(parents=True, exist_ok=True)
        tmp = SITES / (".dup-" + nid); shutil.rmtree(tmp, ignore_errors=True); tmp.mkdir()
        work.rename(tmp / "work")
        for n in DUP_KEEP:
            f = src / n
            if f.is_file() and not f.is_symlink(): shutil.copy2(f, tmp / n)
        (tmp / "work" / "uploads").mkdir(exist_ok=True); (tmp / "chat").mkdir(exist_ok=True)
        for f in ("CLAUDE.md", "AGENTS.md"):
            try: shutil.copy("/opt/gsws/AGENTS.md", tmp / "work" / f)
            except Exception: pass
        _fresh_spread_mark(tmp / "work")
        tmp.rename(SITES / nid)
    finally:
        shutil.rmtree(src, ignore_errors=True)
    now = time.time()
    d = index()
    agent = "claude"
    try: agent = ((SITES / nid / "agent").read_text().strip() or "claude")[:20]
    except Exception: pass
    d[nid] = {"name": name, "named": True, "created": now, "updated": now, "prompt": "", "agent": agent, "copied_from": source}
    save_index(d)
    return {"ok": True, "id": nid, "name": name}


def site_nm_plain(n):
    import html as _h
    return _h.unescape(_h.unescape(str(n or "")))[:80]


def thumb_root(sid):
    """The project folder of any site, for the dashboard's small previews."""
    if sid == current(): return project_in(W)
    if not re.fullmatch(r"[0-9a-f]{8}", sid or ""): return None
    return project_in(SITES / sid / "work") if (SITES / sid / "work").exists() else None
