"""Bilvo site settings (2026-10-24: "a setting option for the website: General settings, redirects, domain
connection, hosting connection, custom code"). The builder's Site settings window reads and writes these.

General — written straight into the pages, so the builder and the preview show it at once:
  site name (og:site_name), language (<html lang>), favicon (<link rel=icon> + apple-touch-icon), share image
  (og:image / twitter:image on pages without their own), "show in Google" (robots noindex everywhere when off),
  "show in AI search" (AI crawlers turned away in robots.txt + a noai hint), and per page: title, description,
  its own share image, "show in search".
Redirects and custom code — added to the PUBLISHED copy only (`publish`), so a typo in pasted code can never break the
  editor: `_redirects` (Netlify's format; Bilvo hosting reads it too, Vercel gets it as vercel.json, GitHub Pages as
  small forwarding pages — see gateway/hosting.py), and the head / body-end code on every page.

Kept in <site>/.grayskills/settings.json (site-level values); page titles, descriptions and images live in the pages.

  python3 gssettings.py read <site>
"""
import json, os, re, sys, threading
import gshtml                                     # the real end of <head> / <body> (2026-11-15)
from pathlib import Path
from urllib.parse import quote, unquote

from bs4 import BeautifulSoup

sys.path.insert(0, str(Path(__file__).resolve().parent))
import gscookies          # the built-in cookie banner (Site settings → Cookie banner)
import gsfaqld            # FAQ blocks' questions as FAQPage data for search

SKIP = {".grayskills", "node_modules", ".git", "uploads", "dist-cache", "cms", "parts"}
AI_BOTS = ("GPTBot", "OAI-SearchBot", "ChatGPT-User", "ClaudeBot", "Claude-User", "Claude-SearchBot", "anthropic-ai", "PerplexityBot",
           "Perplexity-User", "Google-Extended", "Applebot-Extended", "CCBot", "Bytespider", "Amazonbot", "meta-externalagent", "cohere-ai")
PATH_RE = re.compile(r"^/[\w\-./%~]*$")
TO_RE = re.compile(r"^(?:/(?!/)[\w\-./%~#?=&]*|https?://[^\s\"'<>]+)$")
IMG_RE = re.compile(r"^(?:[\w\-./]+\.(?:png|jpe?g|webp|gif|svg|ico|avif)|https://[^\s\"'<>]+)$", re.I)
LANG_RE = re.compile(r"^[a-z]{2,3}(?:-[A-Za-z]{2,4})?$")
MAX_CODE = 50_000
MAX_SNIPPETS = 50


def _snips(d):
    """Custom code as snippets (2026-10-25: "add as many scripts as they want, and pick which pages get each"):
    [{id, name, where: head|body, pages: "all" | [page paths], code, on}]. The older one-box head / body code becomes the
    first two snippets."""
    raw = d.get("snippets")
    if not isinstance(raw, list):
        c = d.get("code") if isinstance(d.get("code"), dict) else {}
        raw = [{"id": "head", "name": "Code in every page's head", "where": "head", "pages": "all", "code": c.get("head") or "", "on": True},
               {"id": "body", "name": "Code at the end of every page", "where": "body", "pages": "all", "code": c.get("body") or "", "on": True}]
        raw = [x for x in raw if str(x["code"]).strip()]
    out, seen = [], set()
    for x in raw[:MAX_SNIPPETS]:
        if not isinstance(x, dict): continue
        sid = re.sub(r"[^a-z0-9]", "", str(x.get("id") or "").lower())[:16] or "s%d" % len(out)
        while sid in seen: sid += "x"
        seen.add(sid)
        pg = x.get("pages")
        pg = "all" if pg == "all" or not isinstance(pg, list) else [q for q in pg if isinstance(q, str) and q.endswith(".html") and ".." not in q.split("/") and not q.startswith("/")][:500]
        out.append({"id": sid, "name": str(x.get("name") or "Custom code")[:60], "where": "body" if x.get("where") == "body" else "head",
                    "pages": pg, "code": str(x.get("code") or "")[:MAX_CODE], "on": x.get("on", True) is not False,
                    "consent": x.get("consent") if x.get("consent") in gscookies.KINDS else ""})   # waits for the visitor's OK (cookie banner)
    return out


def snip_moves(st, moves):
    """Pages that moved (renamed, swapped with home, deleted → None, copied → +new): each snippet's page list follows."""
    for x in st.get("snippets") or []:
        if not isinstance(x.get("pages"), list): continue
        new = []
        for q in x["pages"]:
            m = moves.get(q, q)
            for v in (m if isinstance(m, list) else [m]):
                if v and v not in new: new.append(v)
        x["pages"] = new
    ck = st.get("cookies")              # the cookie banner's policy link follows its page (copied pages: it stays on the original)
    if isinstance(ck, dict) and ck.get("policy") in moves:
        m = moves[ck["policy"]]
        ck["policy"] = (m[0] if isinstance(m, list) else m) or ""
MAX_REDIRECTS = 200


ROBOTS_OURS = {"noindex", "nofollow", "noai", "noimageai"}     # the robots words these settings own; a page's others stay
BAD = "Something in that change wasn't right. Reload and try again."


def _file(site): return Path(site) / ".grayskills" / "settings.json"


# Motion+ on/off (2026-11-15: "Add the Motion+ on/off switch"): the AI's Motion+ plan lives in motion-plus.json and its
# "applied" flag is what Preview and publishing follow (motionplus/mp.py render/bake). The switch exists only for a site
# whose plan has effects that passed the Motion+ review, so turning it on never shows unreviewed motion.
def _mp_file(site): return Path(site) / ".grayskills" / "motion-plus.json"


def _mp_plan(site):
    try: p = json.loads(_mp_file(site).read_text())
    except Exception: return None
    if not isinstance(p, dict) or not any(p.get("pages", {}).values()): return None
    if not (p.get("applied") or (p.get("review") or {}).get("passed")): return None
    return p


def motion(site):
    """None when the site has no Motion+, else {"on": bool}."""
    p = _mp_plan(site)
    return None if p is None else {"on": bool(p.get("applied"))}


def set_motion(site, on):
    p = _mp_plan(site)
    if p is None: raise ValueError("This site has no Motion+ effects to switch.")
    if bool(p.get("applied")) == bool(on): return False
    p["applied"] = bool(on); _save(_mp_file(site), json.dumps(p, indent=1)); return True


# Motion+ per section (2026-11-15: "I want to change these colors or select these shapes"): the builder's Motion+
# area shows a section's effect and lets the customer pick the effect, the lights' colours, shape and strength. Stored in
# the plan's "looks" (motionplus/mp.py clean_look / looked), never in the AI's own items, so its review stays as it was.
def _mpmod():
    d = str(Path(__file__).resolve().parent / "motionplus")
    if d not in sys.path: sys.path.insert(0, d)
    import mp
    return mp


def mp_page(site, rel):
    """The Motion+ effects on one page for the builder: None when the site has no Motion+."""
    p = _mp_plan(site)
    if p is None: return None
    looks = (p.get("looks") or {}).get(rel) or {}
    items = [{"sel": it.get("sel"), "gid": it.get("gid") or "", "mp": it.get("mp"), "section": it.get("section"), "why": it.get("why"),
              "hero": str(it.get("mp", "")).startswith("hero-"), "look": looks.get(it.get("sel")) or {}}
             for it in (p.get("pages") or {}).get(rel) or [] if isinstance(it, dict) and it.get("sel")]
    return {"on": bool(p.get("applied")), "items": items}


def set_mp_look(site, rel, sel, look, gid=""):
    p = _mp_plan(site)
    if p is None: raise ValueError("This site has no Motion+ effects.")
    it = next((x for x in (p.get("pages") or {}).get(rel) or [] if isinstance(x, dict) and x.get("sel") == sel), None)
    if it is None: raise ValueError("That section has no Motion+ effect.")
    m = _mpmod(); lk = m.clean_look(look, hero=str(it.get("mp", "")).startswith("hero-"))
    # an older plan knows its section only by position: the section the customer picked is pinned by its id from now on,
    # so the effect and these choices stay with it when sections move (only an id that is on the page once)
    if not it.get("gid") and isinstance(gid, str) and m.GID.match(gid):
        try: page = (Path(site) / rel).read_text(errors="replace")
        except Exception: page = ""
        if page.count('data-gs-id="%s"' % gid) == 1: it["gid"] = gid
    looks = p.setdefault("looks", {}); pg = looks.setdefault(rel, {})
    if lk: pg[sel] = lk
    else: pg.pop(sel, None)
    if not pg: looks.pop(rel, None)
    if not looks: p.pop("looks", None)
    _save(_mp_file(site), json.dumps(p, indent=1))
    return lk


def _save(f, text):
    """Write a file in one step (a publish copying the site mid-save never sees half a page)."""
    f = Path(f); tmp = f.with_name(".%s.%d-%d.tmp" % (f.name, os.getpid(), threading.get_ident()))
    try: tmp.write_text(text); os.replace(tmp, f)
    finally:
        if tmp.exists(): tmp.unlink()


def _img(v):
    v = str(v or "").strip()
    if v and not IMG_RE.match(v): raise ValueError("That image can't be used. Upload a PNG, JPG, WebP or SVG.")
    return v


def pages(site):
    site = Path(site)
    for f in sorted(site.rglob("*.html")):
        rel = f.relative_to(site)
        if any(x in SKIP or x.startswith(".") for x in rel.parts) or rel.name.startswith("_"): continue
        yield f, rel.as_posix()


def load(site):
    try: d = json.loads(_file(site).read_text())
    except Exception: d = {}
    if not isinstance(d, dict): d = {}
    d["search"] = d.get("search", True) is not False; d["ai_search"] = d.get("ai_search", True) is not False
    d["badge"] = d.get("badge") is True          # "Built with Bilvo" badge: off unless turned on (Free plans: always on, see BADGE)
    d["redirects"] = [r for r in d.get("redirects") or [] if isinstance(r, dict) and isinstance(r.get("from"), str) and isinstance(r.get("to"), str)] if isinstance(d.get("redirects"), list) else []
    c = d.get("code") if isinstance(d.get("code"), dict) else {}
    d["code"] = {k: c.get(k) if isinstance(c.get(k), str) else "" for k in ("head", "body")}
    d["snippets"] = _snips(d)
    d["cookies"] = gscookies.load(d.get("cookies"))
    if "hidden" in d: d["hidden"] = [x for x in d["hidden"] if isinstance(x, str)] if isinstance(d["hidden"], list) else []
    d["page_images"] = {k: v for k, v in d.get("page_images").items() if isinstance(k, str) and isinstance(v, str)} if isinstance(d.get("page_images"), dict) else {}
    for k in ("site_name", "favicon", "og_image", "language"):
        if k in d and not isinstance(d[k], str): d.pop(k)
    return d


def _meta(soup, name=None, prop=None):
    m = soup.find("meta", attrs={"name": name} if name else {"property": prop})
    return (m.get("content") or "").strip() if m else ""


def _hidden(soup):
    return "noindex" in _meta(soup, name="robots").lower()


# What Site settings needs from each page, remembered per file (2026-11-20 "Yes, speed it up": the 115-page Bilvo
# website took ~1.5 s, every page parsed again on every open). A page is read again only when its file changed (size or
# time), so edits from the builder, MCP or the AI show at once; pages that are gone drop out.
_PAGE_MEMO = {}            # str(file) -> (size, mtime_ns, facts)
_MEMO_LOCK = threading.Lock()


def _page_facts(f):
    soup = BeautifulSoup(f.read_text(errors="ignore"), "html.parser")
    t = soup.find("title"); ic = soup.find("link", rel=lambda v: v and "icon" in (v if isinstance(v, list) else [v])); h = soup.find("html")
    return {"title": t.get_text(strip=True) if t else "", "description": _meta(soup, name="description"), "hidden": _hidden(soup),
            "tracked": any(gscookies.looks_tracking(str(x)) for x in soup.find_all("script") if "json" not in (x.get("type") or "").lower()),
            "og_site_name": _meta(soup, prop="og:site_name"), "icon": ic.get("href", "") if ic else "", "og_image": _meta(soup, prop="og:image"),
            "lang": (h.get("lang") if h else "") or ""}


def page_facts(f):
    """One page's facts, from memory while the file is unchanged."""
    f = Path(f)
    try: st = f.stat()
    except OSError: return None
    k = str(f)
    with _MEMO_LOCK: m = _PAGE_MEMO.get(k)
    if m and m[0] == st.st_size and m[1] == st.st_mtime_ns: return m[2]
    facts = _page_facts(f)
    with _MEMO_LOCK: _PAGE_MEMO[k] = (st.st_size, st.st_mtime_ns, facts)
    return facts


_SCAN_VER = None


def facts_all(site, fl):
    """{rel: facts} for these pages: each page read once per change, kept on disk too (gsscan), so the first Site settings /
    page list after a workspace start reads no page (2026-12-04, a big customer site: the Design panel stayed empty
    after a reload while this read 654 pages)."""
    global _SCAN_VER
    import gsscan
    if _SCAN_VER is None: _SCAN_VER = "settings2:" + gsscan.fn_ver(_page_facts)
    return gsscan.memo(site, "settings", [f for f, _ in fl], _page_facts, _SCAN_VER)


def read(site):
    site = Path(site); s = load(site)
    out_pages = []; home = None; tracked = []; seen = set()
    fl = list(pages(site)); fx = facts_all(site, fl)
    for f, rel in fl:
        x = fx.get(rel)
        if x is None: continue
        seen.add(str(f))
        if rel == "index.html": home = x
        own_img = (s.get("page_images") or {}).get(rel, "")
        if x["tracked"]: tracked.append(rel)                      # tracking code inside the page itself
        out_pages.append({"path": rel, "title": x["title"], "description": x["description"],
                          "og_image": own_img, "search": (rel not in set(s["hidden"])) if "hidden" in s else not x["hidden"]})
    pre = str(site) + os.sep
    with _MEMO_LOCK:                                               # forget pages of this site that are gone
        for k in [k for k in _PAGE_MEMO if k.startswith(pre) and k not in seen]: _PAGE_MEMO.pop(k, None)
    if home is not None:       # first read: what the site already has
        s.setdefault("site_name", home["og_site_name"] or (re.split(r"\s[|·–—-]\s", home["title"])[0].strip() if home["title"] else ""))
        s.setdefault("favicon", home["icon"])
        s.setdefault("og_image", home["og_image"])
        s.setdefault("language", home["lang"] or "en")
    for k in ("site_name", "favicon", "og_image", "language"): s.setdefault(k, "")
    return {"site": {**{k: s.get(k) for k in ("site_name", "language", "favicon", "og_image", "search", "ai_search", "badge")}, "motion": motion(site)},
            "pages": out_pages, "redirects": s["redirects"], "code": s["code"], "snippets": s["snippets"], "cookies": s["cookies"], "tracked_pages": tracked}


def _clean(d, s):
    site = d.get("site") or {}
    if not isinstance(site, dict): raise ValueError(BAD)
    if "site_name" in site: s["site_name"] = re.sub(r"\s+", " ", str(site["site_name"] or "")).strip()[:80]
    if "language" in site:
        v = str(site["language"] or "en").strip()
        if not LANG_RE.match(v): raise ValueError("Language should look like en, fr or en-GB.")
        s["language"] = v
    for k in ("favicon", "og_image"):
        if k in site: s[k] = _img(site[k])
    for k in ("search", "ai_search", "badge"):
        if k in site: s[k] = bool(site[k])
    if "redirects" in d:
        rs = d["redirects"] or []
        if not isinstance(rs, list) or not all(isinstance(r, dict) or r is None for r in rs): raise ValueError(BAD)
        if len(rs) > MAX_REDIRECTS: raise ValueError("Up to %d redirects." % MAX_REDIRECTS)
        out, seen = [], set()
        for r in rs:
            fr = str((r or {}).get("from") or "").strip(); to = str((r or {}).get("to") or "").strip()
            code = (r or {}).get("code"); code = code if isinstance(code, (int, str)) and str(code).strip() in ("301", "302") else 301
            if not fr and not to: continue
            if not fr.startswith("/"): fr = "/" + fr
            if not PATH_RE.match(fr) or ".." in fr.split("/") or fr.startswith("//"): raise ValueError("“%s” isn't an address on your site. It should look like /old-page." % fr)
            if not TO_RE.match(to): raise ValueError("Where should %s go? Use a page like /new-page or a full https:// address." % fr)
            if fr.rstrip("/") == to.rstrip("/"): raise ValueError("%s can't redirect to itself." % fr)
            if fr in seen: raise ValueError("%s is listed twice." % fr)
            seen.add(fr); out.append({"from": fr, "to": to, "code": 302 if str(code).strip() == "302" else 301})
        s["redirects"] = out
    if "snippets" in d:
        if not isinstance(d["snippets"], list) or len(d["snippets"]) > MAX_SNIPPETS: raise ValueError("Up to %d code snippets." % MAX_SNIPPETS)
        for x in d["snippets"]:
            if not isinstance(x, dict) or not isinstance(x.get("code", ""), str): raise ValueError(BAD)
            if len(x.get("code") or "") > MAX_CODE: raise ValueError("A code snippet can be up to %d characters." % MAX_CODE)
        s["snippets"] = _snips({"snippets": d["snippets"]}); s["code"] = {"head": "", "body": ""}     # the old boxes live on as snippets
    if "cookies" in d: s["cookies"] = gscookies.clean(d["cookies"])
    if "code" in d:
        c = d["code"] or {}
        if not isinstance(c, dict): raise ValueError(BAD)
        for k in ("head", "body"):
            v = str(c.get(k) or "")
            if len(v) > MAX_CODE: raise ValueError("Custom code can be up to %d characters." % MAX_CODE)
            s.setdefault("code", {})[k] = v
    return s


def _set_meta(soup, head, value, name=None, prop=None, clear=False):
    """Set a meta tag. An empty value removes it when the customer cleared that field (clear) or we made it."""
    attrs = {"name": name} if name else {"property": prop}
    m = soup.find("meta", attrs=attrs)
    if not value:
        if m is not None and (clear or m.has_attr("data-gs-set")): m.decompose()
        return
    if m is None: m = soup.new_tag("meta", attrs=attrs); m["data-gs-set"] = ""; head.append(m)
    m["content"] = value


def _abs_img(v, rel):
    """An image path written from the site root, as seen from a page in a subfolder."""
    if not v or re.match(r"https?://", v): return v
    return "../" * rel.count("/") + v.lstrip("/")


def apply(site, s, page_edits=None, cleared=()):
    """Write the general settings (and any page edits {rel: {title, description, og_image, search}}) into every page.
    → changed pages"""
    site = Path(site); changed = []; page_edits = page_edits or {}
    hidden = set(s.get("hidden") or []); imgs = dict(s.get("page_images") or {})
    for rel, e in page_edits.items():
        if "search" in e: (hidden.discard(rel) if e["search"] else hidden.add(rel))
        if "og_image" in e:
            v = _img(e["og_image"])
            if v: imgs[rel] = v
            else: imgs.pop(rel, None)
    s["hidden"] = sorted(hidden); s["page_images"] = imgs
    # a CMS item page layout (help/_article.html) is never listed as a page, but its own SEO can be set (Bilvo MCP, 2026-11-12):
    # every item page is then written from it (gscms.build_details: {title} in its title = the item's title)
    layouts = [(site / rel, rel) for rel in page_edits if Path(rel).name.startswith("_") and (site / rel).is_file()
               and str((site / rel).resolve()).startswith(str(site.resolve()) + "/")]
    for f, rel in list(pages(site)) + layouts:
        before = f.read_text(errors="ignore")
        soup = BeautifulSoup(before, "html.parser"); head = soup.find("head")
        if head is None: continue
        html = soup.find("html")
        if html is not None and s.get("language"): html["lang"] = s["language"]
        e = page_edits.get(rel) or {}
        if "title" in e:
            t = soup.find("title")
            if t is None: t = soup.new_tag("title"); head.append(t)
            t.string = re.sub(r"\s+", " ", str(e["title"] or "")).strip()[:120]
            _set_meta(soup, head, t.string, prop="og:title"); _set_meta(soup, head, t.string, name="twitter:title")
        if "description" in e:
            v = re.sub(r"\s+", " ", str(e["description"] or "")).strip()[:320]
            _set_meta(soup, head, v, name="description", clear=True); _set_meta(soup, head, v, prop="og:description", clear=True); _set_meta(soup, head, v, name="twitter:description", clear=True)
        img = _abs_img(imgs.get(rel) or s.get("og_image") or "", rel)
        if not img and ("og_image" in e or "og_image" in cleared):     # the share image was removed: so are its tags
            _set_meta(soup, head, "", prop="og:image", clear=True); _set_meta(soup, head, "", name="twitter:image", clear=True)
        if img:
            _set_meta(soup, head, img, prop="og:image"); _set_meta(soup, head, img, name="twitter:image")
            if not soup.find("meta", attrs={"name": "twitter:card"}): _set_meta(soup, head, "summary_large_image", name="twitter:card")
        if s.get("site_name"): _set_meta(soup, head, s["site_name"], prop="og:site_name")
        # search: noindex when the whole site or this page is hidden; "noai" asks AI tools not to use the page
        robots = []
        if not s.get("search", True) or rel in hidden: robots += ["noindex", "nofollow"]
        if not s.get("ai_search", True): robots += ["noai", "noimageai"]
        m = soup.find("meta", attrs={"name": "robots"})       # the page's own words (max-image-preview:large…) are kept
        own = [x.strip() for x in (m.get("content") or "").split(",") if x.strip() and x.strip().lower() not in ROBOTS_OURS] if m is not None else []
        if own or robots:
            if m is None: m = soup.new_tag("meta", attrs={"name": "robots"}); m["data-gs-set"] = ""; head.append(m)
            if m.get("content") != ", ".join(own + robots): m["content"] = ", ".join(own + robots)
        elif m is not None: m.decompose()
        # favicon: one icon link (+ the Apple one) pointing at the chosen file
        fav = _abs_img(s.get("favicon") or "", rel)
        if not fav and "favicon" in cleared:
            for l in head.find_all("link", rel=lambda v: v and any(x in ("icon", "shortcut", "apple-touch-icon") for x in (v if isinstance(v, list) else [v]))): l.decompose()
        if fav:
            for l in head.find_all("link", rel=lambda v: v and any(x in ("icon", "shortcut", "apple-touch-icon") for x in (v if isinstance(v, list) else [v]))): l.decompose()
            kind = {"svg": "image/svg+xml", "ico": "image/x-icon", "png": "image/png", "webp": "image/webp", "jpg": "image/jpeg", "jpeg": "image/jpeg"}.get(fav.rsplit(".", 1)[-1].lower().split("?")[0], "")
            head.append(soup.new_tag("link", attrs=dict({"rel": "icon", "href": fav}, **({"type": kind} if kind else {}))))
            if not fav.lower().endswith((".svg", ".ico")): head.append(soup.new_tag("link", attrs={"rel": "apple-touch-icon", "href": fav}))
        after = str(soup)
        if after != before: _save(f, after); changed.append(rel)
    return changed


SLUG_RE = re.compile(r"^[a-z0-9]+(?:-[a-z0-9]+)*$")
RESERVED = {"index", "404", "parts", "cms", "images", "img", "assets", "uploads", "fonts", "css", "js", "motion", "brand", "sitemap", "robots"}
HREF = re.compile(r"""((?:href|action)\s*=\s*["'])([^"'#?]*)([^"']*)(["'])""", re.I)


def slugify(t):
    return re.sub(r"-{2,}", "-", re.sub(r"[^a-z0-9]+", "-", (t or "").lower())).strip("-")[:60]


def _link_target(site, path, here, moved=()):
    """A link as written on a page in folder `here` → (the page it opens, had a trailing /, pointed at a folder's home)."""
    import posixpath
    slash = len(path) > 1 and path.endswith("/") and not path.endswith(".html/")
    p = path.rstrip("/") if slash else path
    t = p.lstrip("/") if p.startswith("/") else posixpath.normpath(posixpath.join(here, p))
    if t in ("", "."): return "index.html", slash, True
    if t.endswith(".html"): return t, slash, False
    if ((site / (t + ".html")).is_file() or t + ".html" in moved) and not ((site / t / "index.html").is_file() and slash): return t + ".html", slash, False
    if slash or (site / t).is_dir(): return t + "/index.html", slash, True
    return t + ".html", slash, False


def _link_form(dest, path, here, slash, raw):
    """The link to `dest`, written the way the old link was (absolute or relative, .html or not, / for a home page)."""
    import posixpath
    if dest.endswith("index.html") and (not path.endswith(".html") or path in ("/", "./")):
        d = posixpath.dirname(dest)
        if path.startswith("/"): to = "/" + (d + "/" if d else "")
        else: r = posixpath.relpath(d or ".", here or "."); to = "./" if r == "." else r + "/"
    else:
        d = dest if path.endswith(".html") else dest[: -len(".html")]
        to = "/" + d if path.startswith("/") else posixpath.relpath(d, here or ".")
        if slash and not to.endswith("/"): to += "/"
    return quote(to, safe="/.-_~") if "%" in raw else to


def relink_text(site, moves, t, rel):
    """One page's text (it lives at rel) with its links to moved pages following them. Also used on undo-history copies."""
    import posixpath
    site = Path(site); here = posixpath.dirname(rel) if not rel.startswith("parts/") else ""
    def one(m):
        raw = m.group(2); path = unquote(raw)
        if not path or re.match(r"^(?:[a-z][\w+.-]*:|//)", path, re.I): return m.group(0)
        target, slash, was_index = _link_target(site, path, here, moves)
        if target not in moves: return m.group(0)
        if was_index: slash = False                      # "/" or "./" to a plain page: /home, home (no trailing /)
        return m.group(1) + _link_form(moves[target], path, here, slash, raw) + m.group(3) + m.group(4)
    return HREF.sub(one, t)


def _relink(site, moves, later=None, now=()):
    """Every link on every page (and the shared header / footer / templates) to a moved page follows it, written however it
    was (about.html, ./about.html, ../about.html, /about, /about.html, /about/, %-encoded, / and ./ for the home page): it
    keeps its form. moves: {old path: new path}, all at once (a swap never chains).
    later (the builder's fast answer): the shared parts, templates and the pages in `now` at once, every other page handed
    back (gsparts.Rest before), each page exactly once (a swap must never run twice on one page)."""
    site = Path(site)
    one = _relinker(site, moves)
    files = [x for x in site.rglob("*.html") if not any(p in (".grayskills", "node_modules", ".git", "uploads") for p in x.relative_to(site).parts)]
    if later is None:
        for g in files: one(g)
        return
    import gsparts
    nowset = {(site / x).resolve() for x in now if x}
    rest = {f.resolve() for f in gsparts.pages(site)} - nowset
    for g in files:
        if g.resolve() not in rest: one(g)
    # where each waiting page lives once the move is done (renames)
    todo = sorted({moves.get(g.relative_to(site).as_posix(), g.relative_to(site).as_posix()) for g in files if g.resolve() in rest})
    later.append(relink_rest(site, moves, todo))


def _relinker(site, moves):
    """one(page file): its links to the moved pages follow them."""
    # a page whose text never names a moved page's file name can't link to it (a link to the home page can be "/" or "./":
    # then every page is looked at) — 654 pages went through the link finder on every rename / delete (2026-12-04)
    stems = [Path(k).stem.lower() for k in moves]
    quick = all(re.fullmatch(r"[A-Za-z0-9_-]+", Path(k).stem) and Path(k).name != "index.html" for k in moves)
    def one(g, first=None):
        t = g.read_text(errors="ignore")
        if quick:
            low = t.lower()
            if not any(s_ in low for s_ in stems): return
        t2 = relink_text(site, moves, t, g.relative_to(site).as_posix())
        if t2 != t:
            if first: first()                   # (relink_rest: "done" on disk before the page changes)
            _save(g, t2)
    return one


def relink_rest(site, moves, todo):
    """The waiting pages' link step (gsparts.Rest before): each page in `todo` (paths after the move) exactly once — a swap
    (Set home) must never run twice on a page. Its state (moves + pages not done yet) is kept on disk by the workspace server,
    so a restart or a site put away and opened again goes on exactly where it stopped (review 2026-12-04: the steps were
    lost and those pages kept links to a deleted / renamed page, or a link to the old home landed on the new one)."""
    import gsparts
    site = Path(site); one = _relinker(site, moves)
    left = set(todo)
    def later_pages(fs):
        for g in fs:
            try: rel = Path(g).resolve().relative_to(site.resolve()).as_posix()
            except ValueError: continue
            if rel not in left: continue
            left.discard(rel)
            # "done" is on disk before the page is written: a swap (Set home) never runs twice on a page, even after a
            # crash (a crash in between leaves at most that one page's links as they were). Only pages that change are noted.
            one(Path(g), r.note)
    r = gsparts.Rest(site, before=later_pages, state=lambda: {"kind": "relink", "moves": dict(moves), "todo": sorted(left)})
    return r


def _free(site, folder, base):
    """A free page address in that folder: base, base-2, base-3…"""
    for n in range(1, 200):
        name = base if n == 1 else "%s-%d" % (base, n)
        rel = (folder + "/" if folder else "") + name + ".html"
        if not (site / rel).exists() and not (site / rel[:-5]).is_dir() and name not in RESERVED: return rel
    raise ValueError("Too many pages with that name.")


def _page_rel(site, page):
    page = str(page or "")
    if not page.endswith(".html") or ".." in page.split("/") or page.startswith("/") or not (Path(site) / page).is_file() \
            or any(x in SKIP or x.startswith((".", "_")) for x in page.split("/")):
        raise ValueError("That page wasn't found.")
    return page


def _settings_save(site, st, only=None):
    """Write the settings; then shared parts into the pages (only: just these page files — a duplicated page is the one
    page that needs it, every other page is exactly as before)."""
    _file(site).parent.mkdir(parents=True, exist_ok=True); _save(_file(site), json.dumps(st, indent=1))
    try:
        import gsparts
        gsparts.build(site, only=only)
    except Exception: pass


def set_home(site, page, later=None, now=None):
    """Any page becomes the home page (2026-10-25): it moves to / (index.html) and the old home page takes the
    address that page had before it became home (or /home). Links follow on every page, and the page's old address
    forwards to / (Redirects). Only pages in the site's main folder (their pictures and styles are linked from there).
    → {"home": "index.html", "old_home": its new path}"""
    site = Path(site); page = _page_rel(site, page)
    if page == "index.html": return {"home": "index.html", "old_home": None}
    if "/" in page: raise ValueError("Only pages in your site's main folder can be the home page.")
    st = load(site)
    prev = (st.get("home_was") or "").strip()                     # where the current home page lived before it was home
    prev = prev if SLUG_RE.match(prev) and prev not in RESERVED and prev != page[:-5] else ""
    old_home = (prev + ".html") if prev and not (site / (prev + ".html")).exists() and not (site / prev).is_dir() else _free(site, "", "home")
    _relink(site, {"index.html": old_home, page: "index.html"}, later, ["index.html", page] + list(now or []))
    tmp = site / (".swap-%d.html" % os.getpid())
    (site / "index.html").rename(tmp); (site / page).rename(site / "index.html"); tmp.rename(site / old_home)
    snip_moves(st, {"index.html": old_home, page: "index.html"})
    if "hidden" in st: st["hidden"] = [{"index.html": old_home, page: "index.html"}.get(x, x) for x in st["hidden"]]
    pi = st.get("page_images") or {}
    a, b = pi.pop("index.html", None), pi.pop(page, None)
    if a: pi[old_home] = a
    if b: pi["index.html"] = b
    st["page_images"] = pi
    frm = "/" + page[:-5]; oh = "/" + old_home[:-5]
    rd = [r for r in st.get("redirects") or [] if r.get("from") not in (frm, frm + ".html", oh, oh + ".html")]
    rd = [dict(r, to="/") if r.get("to") in (frm, frm + ".html") else r for r in rd]
    rd += [{"from": frm, "to": "/", "code": 301}, {"from": frm + ".html", "to": "/", "code": 301}]
    st["redirects"] = rd[-MAX_REDIRECTS:]
    st["home_was"] = page[:-5]
    _settings_save(site, st, *_now_rest(site, later, ["index.html", old_home] + list(now or [])))
    return {"home": "index.html", "old_home": old_home}


def _now_rest(site, later, now):
    """(only,) for _settings_save: with `later` (the builder's fast answer) just the pages in `now` get their shared parts
    at once and the rest is handed back (gsparts.Rest, spread over the next seconds); without it every page, as before."""
    if later is None: return (None,)
    import gsparts
    later.append(gsparts.Rest(site))
    return ([Path(site) / x for x in dict.fromkeys(now) if x and (Path(site) / x).is_file()],)


def duplicate(site, page):
    """A copy of a page next to it (about.html → about-copy.html), titled "… (copy)". → its path"""
    site = Path(site); page = _page_rel(site, page)
    folder = posixpath_dir(page)
    base = ("home" if Path(page).name == "index.html" else Path(page).name[:-5]) + "-copy"
    new = _free(site, folder, base)
    t = (site / page).read_text(errors="ignore")
    t = re.sub(r"(<title[^>]*>)(.*?)(</title>)", lambda m: m.group(1) + (m.group(2).strip() + " (copy)" if m.group(2).strip() else "Copy") + m.group(3), t, count=1, flags=re.S | re.I)
    _save(site / new, t)
    st = load(site)
    if page in (st.get("page_images") or {}): st["page_images"][new] = st["page_images"][page]
    if "hidden" in st and page in st["hidden"]: st["hidden"].append(new)
    snip_moves(st, {page: [page, new]})
    # only the copy gets its parts (its menu marks itself as the page shown): nothing on any other page changed. A whole-site
    # build here took 32 s on a 654-page site (2026-12-04, a big customer site: "duplicating a page took a very long
    # time"), with every edit on the site waiting behind it
    _settings_save(site, st, only=[site / new])
    return new


def _menu_add(site, label, href, later=None):
    """One link for the new page right after the main menu's last item, as a copy of that item: every other part of the menu
    (a dropdown the menu tool doesn't list, a button) stays exactly where it is. In the shared header part when the site has
    one (then every page follows), else in every page's own header."""
    import copy
    from bs4 import BeautifulSoup
    try:
        import gsmenu, gsparts
        m = gsmenu.read(site); items = m.get("items") or []
        if m.get("error") or not items: return
        last = items[-1]
        f = gsmenu.part_file(site, "header")
        files = [f] if f else [Path(site) / g for g, _ in pages(site)]
        for fl in files:
            soup = BeautifulSoup(fl.read_text(errors="ignore"), "html.parser"); hit = False
            for a in soup.find_all("a", href=True):
                if a.get("href") != last.get("href") or re.sub(r"\s+", " ", a.get_text(" ", strip=True)) != last.get("label"): continue
                if a.find_parent("footer") is not None: continue
                b = copy.copy(a); b["href"] = href
                for k in ("aria-current", "data-gs-slot", "data-gs-id"): b.attrs.pop(k, None)
                cls = [c for c in (b.get("class") or []) if not re.search(r"(^|-)(active|current|on|is-active)$", c)]
                if cls: b["class"] = cls
                elif b.has_attr("class"): del b["class"]
                texts = [t for t in b.find_all(string=True) if t.strip()]
                if texts: texts[0].replace_with(label); [t.replace_with("") for t in texts[1:]]
                else: b.string = label
                a.insert_after(b); hit = True
            if hit: _save(fl, str(soup))
        if f:
            # the new page first, so it opens at once; every other page's menu follows in the background when the caller
            # gives `later` (2026-11-15: "Create page … takes too long to take me to that page")
            try:
                if later is not None:
                    gsparts.build(site, only=[Path(site) / href]); later.append(gsparts.Rest(site))
                else: gsparts.build(site)
            except Exception as e: print("[new page menu build]", repr(e)[:200], flush=True)
    except Exception as e: print("[new page menu]", repr(e)[:200], flush=True)


def shell_page(site, content):
    """The home page with its head, header and footer kept and its own content swapped for `content` (a list of tags, put
    inside a <main> between the header and the footer). Used by Add a page and by a CMS collection's starter item page."""
    from bs4 import BeautifulSoup
    soup = BeautifulSoup((Path(site) / "index.html").read_text(errors="ignore"), "html.parser")
    body = soup.body
    if body is None: raise ValueError("The home page has no body to copy.")
    is_head = lambda el: getattr(el, "name", None) in ("header", "nav") or (el.get("data-gs-part") or "") in ("header", "nav") or bool(re.search(r"(^|-)(header|nav)", el.get("data-gs-section") or ""))
    is_foot = lambda el: getattr(el, "name", None) == "footer" or (el.get("data-gs-part") or "") == "footer" or bool(re.search(r"(^|-)footer", el.get("data-gs-section") or ""))
    def shell(el):                              # keep the header and footer (wherever they sit), drop the page's own content
        head_at = None
        for k in [c for c in el.children if getattr(c, "name", None)]:
            if k.name in ("script", "style", "link", "noscript", "template") or is_head(k) or is_foot(k):
                if is_head(k): head_at = k
                continue
            if k.find(is_head) or k.find(is_foot):
                h = shell(k); head_at = head_at or (h and k); continue
            k.decompose()
        return head_at
    head_el = shell(body)
    main = soup.new_tag("main")
    for c in content: main.append(c)
    ft = body.find(is_foot)
    if head_el is not None: head_el.insert_after(main)
    elif ft is not None: ft.insert_before(main)
    else: body.append(main)
    return soup


def new_page(site, name, nav=True, later=None):
    """A new page at once (2026-11-10: "Add a page: Create page does nothing"): the home page's head, header and footer
    with one empty section between them, ready to fill by hand or with "Ask AI to design it"; added to the main menu when asked.
    → its path"""
    import hashlib, time
    from bs4 import BeautifulSoup
    site = Path(site); name = re.sub(r"\s+", " ", str(name or "")).strip()[:60]
    if not name: raise ValueError("Give the page a name.")
    slug = re.sub(r"[^a-z0-9]+", "-", name.lower()).strip("-")[:40] or "page"
    new = _free(site, "", slug)
    sec = BeautifulSoup("", "html.parser").new_tag("section"); sec["data-gs-section"] = "section-" + hashlib.sha1((new + str(time.time())).encode()).hexdigest()[:4]
    sec["style"] = "padding:120px max(24px, calc((100% - 1200px) / 2));background-color:#f4f4f5;display:flex;flex-direction:column;align-items:center;gap:16px"
    soup = shell_page(site, [sec])
    t = soup.find("title"); old = t.get_text().strip() if t else ""
    parts_ = [x.strip() for x in re.split(r"\s+[|\u2013\u2014-]\s+", old) if x.strip()] if old else []
    brand = min(parts_, key=len) if parts_ else ""
    if len(brand) > 32 and ":" in brand: brand = brand.split(":")[0].strip()        # "Lantern Fields: two-day indie…" → "Lantern Fields"          # "The Saltwind | Boutique Seaside Hotel…" → the shorter part is the name
    if t is not None: t.string = name + (" – " + brand if brand and brand.lower() != name.lower() else "")
    for m in soup.find_all("meta", attrs={"name": "description"}): m["content"] = ""
    for m in soup.find_all("link", attrs={"rel": "canonical"}): m.decompose()
    _save(site / new, str(soup))
    if nav: _menu_add(site, name, new, later)
    return new


def _menu_hit(href, page):
    """Does a menu link point at this page? (test.html, ./test.html, /test, /test.html, test#part — never another page's part)"""
    h = re.split(r"[?#]", str(href or ""), 1)[0].strip()
    if not h or re.match(r"^[a-z][a-z0-9+.-]*:|^//", h, re.I): return False
    h = re.sub(r"^(\./)+", "", h).lstrip("/")
    if not h: return False
    if not h.endswith(".html"): h = h.rstrip("/") + ".html"
    return h == page


def _menu_drop(site, page, later=None, now=None):
    """A deleted page leaves every menu (2026-11-15: "When I am removing a page, it's not going from the menu"): its
    links in the main menu, other header menus and footer link lists go; a dropdown keeps its other links."""
    try:
        import gsmenu
        m = gsmenu.read(site)
        for mu in m.get("menus") or []:
            items = mu.get("items") or []
            keep = [dict(x, children=[k for k in (x.get("children") or []) if not _menu_hit(k.get("href"), page)])
                    for x in items if not _menu_hit(x.get("href"), page)]
            if keep != items: gsmenu.write(site, keep, mu["id"], later, now)
    except Exception as e: print("[delete page menu]", repr(e)[:200], flush=True)


def delete_page(site, page, later=None, now=None):
    """A page goes (never the home page): links to it now go to the home page, and its address forwards there too."""
    site = Path(site); page = _page_rel(site, page)
    if page == "index.html": raise ValueError("The home page can't be deleted. Make another page the home page first.")
    _menu_drop(site, page, later, now)
    _relink(site, {page: "index.html"}, later, [page] + list(now or []))
    (site / page).unlink()
    st = load(site)
    if "hidden" in st: st["hidden"] = [x for x in st["hidden"] if x != page]
    snip_moves(st, {page: None})
    (st.get("page_images") or {}).pop(page, None)
    frm = "/" + page[:-5]
    rd = [r for r in st.get("redirects") or [] if r.get("from") not in (frm, frm + ".html")]
    rd = [dict(r, to="/") if r.get("to") in (frm, frm + ".html") else r for r in rd]
    rd += [{"from": frm, "to": "/", "code": 301}, {"from": frm + ".html", "to": "/", "code": 301}]
    st["redirects"] = rd[-MAX_REDIRECTS:]
    _settings_save(site, st, *_now_rest(site, later, list(now or [])))
    return page


def posixpath_dir(rel):
    import posixpath
    return posixpath.dirname(rel)


def rename(site, old, slug, later=None):
    """A page's address (2026-10-24: page settings → slug): about.html → about-us.html in the same folder, every
    link to it on every page (and in the shared header / footer / templates) follows, and the old address forwards to the
    new one (Redirects) so links people saved and Google keep working. → the new path"""
    site = Path(site); old = str(old or "")
    f = site / old
    if not old.endswith(".html") or ".." in old or Path(old).is_absolute() or not f.is_file(): raise ValueError("That page wasn't found.")
    if f.name == "index.html": raise ValueError("The home page's address is always /. Rename other pages instead.")
    slug = slugify(slug)
    if not slug or not SLUG_RE.match(slug): raise ValueError("Use letters, numbers and dashes, like about-us.")
    if slug in RESERVED: raise ValueError("“%s” is used by the site itself. Pick another address." % slug)
    new = (Path(old).parent / (slug + ".html")).as_posix().lstrip("./") if Path(old).parent.as_posix() != "." else slug + ".html"
    if new == old: return old
    if (site / new).exists() or (site / new[: -len(".html")]).is_dir(): raise ValueError("Another page already uses /%s." % new[:-5])
    f.rename(site / new)
    _relink(site, {old: new}, later, [new])
    st = load(site)
    snip_moves(st, {old: new})
    if "hidden" in st: st["hidden"] = [new if x == old else x for x in st["hidden"]]
    if old in (st.get("page_images") or {}): st["page_images"][new] = st["page_images"].pop(old)
    frm = "/" + old[: -len(".html")]
    to_path = "/" + new[: -len(".html")]
    rd = [r for r in st.get("redirects") or [] if r.get("from") not in (frm, frm + ".html", to_path, to_path + ".html")]   # renamed back: the old forward goes
    rd = [dict(r, to=to_path) if r.get("to") in (frm, frm + ".html") else r for r in rd]      # an older redirect to it moves along
    rd += [{"from": frm, "to": to_path, "code": 301}, {"from": frm + ".html", "to": to_path, "code": 301}]   # /about and /about.html
    st["redirects"] = rd[-MAX_REDIRECTS:]                                                  # the newest stay when full
    _settings_save(site, st, *_now_rest(site, later, [new]))
    return new


def write(site, d, later=None):
    """Save the settings window's changes. → {"pages": changed pages}"""
    site = Path(site)
    if not isinstance(d, dict): raise ValueError(BAD)
    pgs = d.get("pages") or []; rn = d.get("rename") or {}
    if not isinstance(pgs, list) or not all(isinstance(x, dict) for x in pgs) or not isinstance(rn, dict): raise ValueError(BAD)
    _clean(d, json.loads(json.dumps(load(site))))        # a bad value fails here, before anything is renamed or written
    for x in pgs:                                        # (and a page's share image: apply() would refuse it after the rename)
        if "og_image" in x: _img(x["og_image"])
    mo = (d.get("site") or {}).pop("motion", None) if isinstance(d.get("site"), dict) else None
    cleared = {k for k, v in (d.get("site") or {}).items() if k in ("og_image", "favicon") and not v}
    moved = None
    if rn.get("from") and rn.get("to") is not None:          # page settings: a new address first, then its other changes
        moved = rename(site, rn["from"], rn["to"], later)
        for pg in pgs:
            if pg.get("path") == rn["from"]: pg["path"] = moved
    s = load(site)
    if "hidden" not in s:        # the first save: a page the AI already kept out of search (a thank-you page) stays out
        s["hidden"] = sorted(rel for f, rel in pages(site) if _hidden(BeautifulSoup(f.read_text(errors="ignore"), "html.parser")))
    s = _clean(d, s)
    edits = {}
    for p in pgs:
        rel = str(p.get("path") or "")
        if not rel.endswith(".html") or ".." in rel or Path(rel).is_absolute() or not (site / rel).is_file(): continue
        edits[rel] = {k: p[k] for k in ("title", "description", "og_image", "search") if k in p}
    changed = apply(site, s, edits, cleared) if (d.get("site") or edits) else []
    _file(site).parent.mkdir(parents=True, exist_ok=True); _save(_file(site), json.dumps(s, indent=1))
    # Motion+ last: its own file (not settings.json), and only once everything else saved (a refused rename leaves it as it was)
    if isinstance(mo, dict) and isinstance(mo.get("on"), bool) and motion(site) is not None: set_motion(site, mo["on"])
    return {"pages": sorted(set(changed + ([moved] if moved else []))), "moved": moved}


def hidden(site):
    """Pages hidden from search on purpose (the SEO check doesn't call their noindex an accident)."""
    s = load(site)
    if not s.get("search", True): return {rel for _, rel in pages(site)}
    return set(s.get("hidden") or [])


# "Built with Bilvo" badge (2026-11-12): Site settings → General. Paid plans: off by default, can turn it on.
# Free plans: always on — Free sites only go live on <name>.bilvo.live, where the server adds the same badge to every page.
# Same link as the server's badge (gateway PREVIEW_BADGE), so the style below hides the server's copy: never two badges.
# the style: a second badge (the server's, on bilvo.live) never shows, and no badge covers the cookie banner's buttons
BADGE_CSS = ('<style data-gs-badge-css>a[href="https://bilvo.io/?ref=badge"]~a[href="https://bilvo.io/?ref=badge"]{display:none!important}'
             'body:has(.gs-ck) a[href="https://bilvo.io/?ref=badge"]{display:none!important}</style>')
BADGE = ('<a href="https://bilvo.io/?ref=badge" target="_blank" rel="noopener" data-gs-badge style="position:fixed;right:14px;bottom:14px;'
         'z-index:2147483647;display:inline-flex;align-items:center;gap:7px;padding:8px 12px;border-radius:10px;background:#0e1230;'
         'color:#fff;font:600 12.5px/1 system-ui,-apple-system,sans-serif;text-decoration:none;box-shadow:0 6px 20px rgba(0,0,0,.25)">'
         '<svg viewBox="20 16 62 70" width="13" height="14" aria-hidden="true" style="display:block;flex:none"><polygon points="23,19 54,19 67,32 67,46 36,46 23,33" fill="#FFD60A"/><polygon points="23,52 66,52 79,65 79,83 36,83 23,70" fill="#FFFFFF"/></svg>Built with Bilvo</a>')


def publish(src, settings_site=None):
    """The published copy (the workspace's /__zip): robots.txt for the search choices, sitemap without hidden pages,
    `_redirects`, and the custom code on every page."""
    src = Path(src); s = load(settings_site or src)
    hide = hidden(settings_site or src)
    rb = src / "robots.txt"
    # (this is the published copy, made fresh on every publish: nothing here sticks to the site's own robots.txt)
    if not s.get("search", True):            # the whole site out of search
        rb.write_text("User-agent: *\nDisallow: /\n")
    elif not s.get("ai_search", True):       # AI crawlers turned away; the site's own lines (and sitemap) stay
        old = rb.read_text().splitlines() if rb.exists() else ["User-agent: *", "Allow: /"]
        block = []
        for b in AI_BOTS: block += ["User-agent: " + b, "Disallow: /", ""]
        rb.write_text("\n".join(block + old).strip() + "\n")
    # hidden pages are never disallowed: Google has to read their noindex to drop them
    smf = src / "sitemap.xml"
    if smf.exists() and hide:
        def path_of(rel): return "/" + (rel[: -len("index.html")] if rel.endswith("index.html") else rel[: -len(".html")])
        drop = {path_of(r) for r in hide} | {"/" + r for r in hide}
        def keep(m):
            loc = re.search(r"<loc>\s*https?://[^/<]+(/[^<]*)?\s*</loc>", m.group(0))
            path = (loc.group(1) or "/") if loc else None
            return "" if path is not None and (path in drop or path.rstrip("/") in {x.rstrip("/") for x in drop if x != "/"} or (path == "/" and "/" in drop)) else m.group(0)
        smf.write_text(re.sub(r"\s*<url>.*?</url>", keep, smf.read_text(), flags=re.S))
    if s.get("redirects"):
        (src / "_redirects").write_text("".join("%s %s %d\n" % (r["from"], r["to"], 302 if r.get("code") == 302 else 301) for r in s["redirects"]
                                                if PATH_RE.match(r["from"]) and ".." not in r["from"].split("/") and TO_RE.match(r["to"])))
    snips = [x for x in s.get("snippets") or [] if x.get("on") and x.get("code", "").strip()]
    for f, rel in pages(src):
        mine = [x for x in snips if x["pages"] == "all" or rel in x["pages"]]       # each snippet on the pages it was given
        ck = s.get("cookies") or {}
        code_of = lambda x: gscookies.gate(x["code"].strip(), x.get("consent")) if ck.get("on") else x["code"].strip()   # tracking waits for the visitor's OK
        head = "\n".join("<!-- %s (Site settings · Custom code) -->\n%s" % (re.sub(r"--+", "-", x["name"]), code_of(x)) for x in mine if x["where"] == "head")
        body = "\n".join("<!-- %s (Site settings · Custom code) -->\n%s" % (re.sub(r"--+", "-", x["name"]), code_of(x)) for x in mine if x["where"] == "body")
        t = f.read_text(errors="ignore")
        m = re.search(r'<meta[^>]+property="og:image"[^>]+content="(https?://[^"]+)"|<meta[^>]+content="(https?://[^"]+)"[^>]+property="og:image"', t)
        if m:                     # the share image, as a full address for X / LinkedIn too (gsseo made og:image absolute)
            url = m.group(1) or m.group(2)
            t = re.sub(r'(<meta[^>]+name="twitter:image"[^>]+content=")[^"]*(")|(<meta[^>]+content=")[^"]*("[^>]+name="twitter:image")',
                       lambda x: (x.group(1) + url + x.group(2)) if x.group(1) else (x.group(3) + url + x.group(4)), t)
        if head or body:
            if head: t = gshtml.before_head_end(t, head + "\n")
            if body: t = gshtml.before_body_end(t, body + "\n")
        try: t = gsfaqld.faq_ld(t)                              # FAQ blocks → FAQPage data in <head>
        except Exception as e: print("[faq] ld", rel, repr(e), flush=True)
        if ck.get("on"): t = gscookies.inject(t, ck, rel)      # the cookie banner on every page
        if (s.get("badge") or ck.get("on")) and "data-gs-badge-css" not in t:   # (with a cookie banner too: bilvo.live's own badge)
            t = gshtml.before_head_end(t, BADGE_CSS + "\n") if gshtml.has_head_end(t) else BADGE_CSS + t
        if s.get("badge") and "data-gs-badge " not in t:     # the "Built with Bilvo" badge, when turned on
            t = gshtml.before_body_end(t, BADGE + "\n") if gshtml.has_body_end(t) else t + BADGE
        f.write_text(t)


if __name__ == "__main__":
    if len(sys.argv) >= 3 and sys.argv[1] == "read": print(json.dumps(read(sys.argv[2]), indent=1))
    else: sys.exit(__doc__)
