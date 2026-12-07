"""Bilvo on-page SEO: checks every page against the basic rules, fixes what is safe to fix by itself, and
writes sitemap.xml + robots.txt when the site's address is known.

Rules (per page): <html lang>, charset + viewport, one <title> 20–65 chars and unique, a meta description
70–165 chars and unique, exactly one <h1>, headings in order (no h2 → h4 jumps), canonical link, Open Graph +
Twitter tags, every <img> with alt (decorative: alt="") and width/height, lazy loading below the top, <main>
landmark, descriptive link text, internal links that exist, no accidental noindex. Site: favicon, JSON-LD
(Organization / LocalBusiness) on the home page, sitemap.xml, robots.txt.

  python3 gsseo.py check <site>              JSON report: errors (must fix) and warnings per page
  python3 gsseo.py fix <site> [base_url]     safe fixes + sitemap/robots (canonical/og:url absolute with base_url)
"""
import hashlib
import json, re, sys
from datetime import date
from pathlib import Path
from urllib.parse import urlparse

from bs4 import BeautifulSoup

SKIP = {".grayskills", "node_modules", ".git", "uploads", "dist-cache", "cms", "parts"}   # parts/: shared components, never pages
VAGUE = {"click here", "here", "read more", "more", "learn more", "link", "this", "go"}


def pages(site):
    site = Path(site)
    for f in sorted(site.rglob("*.html")):
        rel = f.relative_to(site)
        if any(x in SKIP or x.startswith(".") for x in rel.parts) or rel.name.startswith("_") or rel.name in ("404.html",): continue
        yield f, str(rel)


def url_path(rel):
    return "/" + (rel[:-len("index.html")] if rel.endswith("index.html") else rel)


def meta(soup, name=None, prop=None):
    el = soup.find("meta", attrs={"name": name}) if name else soup.find("meta", attrs={"property": prop})
    return (el.get("content") or "").strip() if el else None


def text(el): return re.sub(r"\s+", " ", el.get_text(" ", strip=True)) if el else ""


def _chosen_hidden(site):
    try:
        import gssettings
        return gssettings.hidden(site)
    except Exception: return set()


# Plain words for each problem (2026-10-25: "easily readable for non-tech users", "one click fix buttons"):
# id → (title, why, how it is fixed). fix: "auto" = safe change made here, "write" = written here from the page's own
# words (the owner can edit it after), "ai" = the AI does it, "settings" = a Site settings section.
PLAIN = {
    "lang": ("Tell Google your site's language", "Helps Google show the page to people who speak it.", "auto"),
    "viewport": ("Make the page fit phones", "Google ranks pages that work well on phones higher.", "auto"),
    "charset": ("Make every letter show correctly", "Stops odd symbols appearing in place of letters.", "auto"),
    "title": ("Add a title for Google", "The blue headline people click in Google's results.", "write"),
    "title_len": ("Make the Google title {len}", "Best between 20 and 65 letters, so Google shows all of it.", "write"),
    "title_same": ("Give this page its own Google title", "It has the same title as {other}. Google may show only one of them.", "write"),
    "desc": ("Add a short summary for Google", "The grey text under the title in Google. A good one gets more clicks.", "write"),
    "desc_len": ("Make the Google summary {len}", "Best between 70 and 165 letters, so it reads well and isn't cut off.", "write"),
    "desc_same": ("Give this page its own summary", "It has the same summary as {other}. Google may show only one of them.", "write"),
    "h1": ("Use one main heading", "{n_h1} Google reads the main heading to understand what the page is about.", "ai"),
    "headings": ("Put the headings in order", "A heading skips a level near \"{at}\". Ordered headings help Google and screen readers.", "ai"),
    "canonical": ("Tell Google this page's main address", "Stops Google counting the same page twice.", "auto"),
    "share": ("Add a preview for shared links", "Shows a picture and title when someone shares the page on WhatsApp, Facebook or X.", "auto"),
    "noindex": ("This page is hidden from Google", "Nobody can find it in search. Fix it, or hide it on purpose in Settings.", "auto"),
    "main": ("Mark the page's main content", "Helps Google and screen readers find the important part.", "ai"),
    "alt": ("Describe {n} photo{s}", "Google and blind visitors can't see photos. A few words about each one helps both.", "ai"),
    "img_size": ("Stop the page jumping while it loads", "{n} photo{s} {have} no size set, so the page shifts as they appear.", "auto"),
    "link_empty": ("Give a link some words", "A link has no text, so nobody knows where it goes ({at}).", "ai"),
    "link_vague": ("Make link text clearer", "\"{at}\" doesn't say where the link goes. Google reads link words.", "ai"),
    "broken": ("Fix a link that goes nowhere", "The link to {at} opens an error page.", "ai"),
    "jsonld": ("Add your business details for Google", "Name, address and hours, so Google can show them in results.", "ai"),
    "favicon": ("Add a small icon for the browser tab", "Your logo next to the page name in tabs, bookmarks and Google.", "settings"),
    "nohome": ("Add a home page", "Every site needs a home page (index.html).", "ai"),
}


def issue(iid, sev, **kw):
    t, why, how = PLAIN[iid]
    kw.setdefault("s", "" if kw.get("n", 1) == 1 else "s"); kw.setdefault("have", "has" if kw.get("n", 1) == 1 else "have")
    return {"id": iid, "sev": sev, "title": t.format(**kw), "why": why.format(**kw), "fix": how}


def check_page(site, f, rel, probe=None, hidden=None):
    """probe(path, "file" | "any") → whether that file is there (check() passes one that remembers what was looked at)."""
    probe = probe or (lambda q, kind: q.is_file() if kind == "file" else q.exists())
    soup = BeautifulSoup(f.read_text(errors="replace"), "html.parser")
    E, W, I = [], [], []
    def bad(msg, iid, **kw): E.append(msg); I.append(issue(iid, "fix", **kw))
    def tip(msg, iid, **kw): W.append(msg); I.append(issue(iid, "tip", **kw))
    html = soup.find("html")
    if not html or not html.get("lang"): bad("Add the page language (<html lang>)", "lang")
    if not soup.find("meta", attrs={"charset": True}): tip("Add <meta charset=\"utf-8\">", "charset")
    if not soup.find("meta", attrs={"name": "viewport"}): bad("Add the mobile viewport tag", "viewport")
    t = text(soup.title)
    if not t: bad("Add a page title", "title")
    elif len(t) < 20 or len(t) > 65: tip("Title is %d characters (best 20–65)" % len(t), "title_len", len="longer" if len(t) < 20 else "shorter")
    d = meta(soup, name="description")
    if not d: bad("Add a meta description", "desc")
    elif len(d) < 70 or len(d) > 165: tip("Description is %d characters (best 70–165)" % len(d), "desc_len", len="longer" if len(d) < 70 else "shorter")
    h1 = soup.find_all("h1")
    if len(h1) != 1: bad("Use exactly one H1 (found %d)" % len(h1), "h1", n_h1="This page has no main heading." if not h1 else "This page has %d main headings." % len(h1))
    last = 0
    for h in soup.find_all(re.compile(r"^h[1-6]$")):
        lv = int(h.name[1])
        if last and lv > last + 1: tip("Heading jumps from H%d to H%d (\"%s\")" % (last, lv, text(h)[:40]), "headings", at=text(h)[:40]); break
        last = lv
    if not soup.find("link", rel="canonical"): tip("Add a canonical link", "canonical")
    share = False
    has_img = any(i.get("src") and not i.find_parent("template") for i in soup.find_all("img"))
    for p in ("og:title", "og:description", "og:image"):
        if p == "og:image" and not has_img: continue         # no photo on the page to show: the share image is set by hand
        if meta(soup, prop=p) is None: W.append("Add %s for link previews" % p); share = True; break
    if meta(soup, name="twitter:card") is None: W.append("Add twitter:card for link previews"); share = True
    if share: I.append(issue("share", "tip"))
    if "noindex" in (meta(soup, name="robots") or "") and rel not in (_chosen_hidden(site) if hidden is None else hidden): bad("Page is set to noindex", "noindex")   # hidden on purpose in Site settings: fine
    if not soup.find("main"): tip("Wrap the page content in <main>", "main")
    imgs = soup.find_all("img")
    noalt = [i.get("src", "")[-40:] for i in imgs if i.get("alt") is None and not i.find_parent("template")]
    if noalt: bad("%d image(s) without alt text (%s)" % (len(noalt), ", ".join(noalt[:3])), "alt", n=len(noalt))
    nosize = [i for i in imgs if not (i.get("width") and i.get("height")) and not i.find_parent("template")
              and not re.match(r"^(https?:|data:|//)", i.get("src") or "")          # only photos of the site itself can be measured
              and probe(f.parent / (i.get("src") or "").split("?")[0], "file")]
    if nosize: tip("%d image(s) without width/height (layout shift)" % len(nosize), "img_size", n=len(nosize))
    for a in soup.find_all("a"):
        if a.find_parent("template"): continue
        href = (a.get("href") or "").strip()
        label = (text(a) or a.get("aria-label") or (a.find("img") or {}).get("alt") or "").strip().lower()
        if not label: bad("A link has no text or label (%s)" % (href or "no href")[:50], "link_empty", at=(href or "no address")[:50]); continue
        if label in VAGUE and not a.get("aria-label"): tip("Link text \"%s\" says nothing about where it goes" % label, "link_vague", at=label)
        if href and not re.match(r"^(https?:|mailto:|tel:|#|javascript:|data:|//)", href):
            target = (f.parent / href.split("#")[0].split("?")[0]).resolve()
            if href.split("#")[0] and not (probe(target, "any") or probe(target / "index.html", "any")):
                bad("Broken link to %s" % href[:60], "broken", at=href[:60])
    seen, out = set(), []
    for x in I:                                      # one card per kind of problem on a page
        if x["id"] not in seen: seen.add(x["id"]); out.append(x)
    return {"title": t, "description": d or "", "h1": text(h1[0])[:80] if h1 else "", "errors": dedupe(E), "warnings": dedupe(W), "issues": out}


def dedupe(xs):
    out = []
    for x in xs:
        if x not in out: out.append(x)
    return out


def nice(rel):
    """A page's name as the owner sees it: about.html → About, index.html → Home."""
    n = re.sub(r"\.html$", "", rel); n = re.sub(r"(^|/)index$", r"\1", n).strip("/")
    return (n.split("/")[-1].replace("-", " ").replace("_", " ").capitalize()) if n else "Home"




def _probe_still(site, seen):
    for q, kind, was in seen:
        q = site / q
        if (q.is_file() if kind == "file" else q.exists()) != was: return False
    return True


_SCAN_VER = None


def checked(site):
    """{rel: check_page(…)} for every page; a page is parsed again only when it changed or one of the files it links to /
    shows came or went (2026-12-04: the SEO panel parsed all 654 pages of a site on every open, 8.7 s). Copies: the
    caller adds to them."""
    import copy, gsscan
    site = Path(site); fl = list(pages(site)); hid = _chosen_hidden(site)
    def one(f):
        seen = []
        def probe(q, kind):
            r = q.is_file() if kind == "file" else q.exists()
            try: seen.append([q.resolve().relative_to(site.resolve()).as_posix(), kind, r])
            except ValueError: seen.append([str(q.resolve()), kind, r])          # outside the site: still looked at again
            return r
        rel = f.relative_to(site).as_posix()
        return {"r": check_page(site, f, rel, probe, hidden=()), "p": seen}
    global _SCAN_VER
    if _SCAN_VER is None: _SCAN_VER = "seo2:" + gsscan.fn_ver(check_page, checked, _probe_still)       # (a change of these checks: every page looked at again)
    ver = _SCAN_VER
    got = gsscan.memo(site, "seo", [f for f, _ in fl], one, ver)
    stale = [f for f, rel in fl if rel in got and not _probe_still(site, got[rel]["p"])]
    if stale:                                          # a linked page / photo came or went: those pages are read again
        got = gsscan.memo(site, "seo", [f for f, _ in fl], one, ver, force={f.relative_to(site).as_posix() for f in stale})
    out = {rel: copy.deepcopy(got[rel]["r"]) for f, rel in fl if rel in got}
    for rel in hid:                                    # hidden on purpose in Site settings: its noindex is fine (kept apart from
        r = out.get(rel)                               # what is remembered, so hiding a page re-reads nothing)
        if r:
            r["errors"] = [x for x in r["errors"] if x != "Page is set to noindex"]
            r["issues"] = [x for x in r["issues"] if x.get("id") != "noindex"]
    return out


def check(site):
    site = Path(site)
    rep = {"pages": {}, "site": {"errors": [], "warnings": [], "issues": [], "auto": []}}
    rep["pages"] = checked(site)
    for key, label in (("title", "title"), ("description", "description")):
        seen = {}
        for rel, r in rep["pages"].items():
            if r[key]: seen.setdefault(r[key], []).append(rel)
        for v, rels in seen.items():
            if len(rels) > 1:
                for rel in rels:
                    rep["pages"][rel]["errors"].append("Same %s as %s" % (label, ", ".join(x for x in rels if x != rel)[:80]))
                    rep["pages"][rel]["issues"].append(issue("title_same" if key == "title" else "desc_same", "fix", other=", ".join(nice(x) for x in rels if x != rel)[:80]))
    home = site / "index.html"
    if home.exists():
        hs = BeautifulSoup(home.read_text(errors="replace"), "html.parser")
        if not hs.find("script", attrs={"type": "application/ld+json"}):
            rep["site"]["warnings"].append("Add business details (JSON-LD) to the home page"); rep["site"]["issues"].append(issue("jsonld", "tip"))
        if not hs.find("link", rel=lambda r: r and "icon" in r):
            rep["site"]["warnings"].append("Add a favicon"); rep["site"]["issues"].append(issue("favicon", "tip"))
    else:
        rep["site"]["errors"].append("No home page (index.html)"); rep["site"]["issues"].append(issue("nohome", "fix"))
    # done for us on every publish: told, never counted as a problem (2026-10-25)
    rep["site"]["auto"] = ["A sitemap, so Google finds every page", "A robots.txt file, so Google knows it may read your site"]
    for n in ("sitemap.xml", "robots.txt"):
        if not (site / n).exists(): rep["site"]["warnings"].append("%s is added when you publish" % n)
    n_err = sum(len(r["errors"]) for r in rep["pages"].values()) + len(rep["site"]["errors"])
    n_warn = sum(len(r["warnings"]) for r in rep["pages"].values()) + len(rep["site"]["warnings"])
    every = [x for r in rep["pages"].values() for x in r["issues"]] + rep["site"]["issues"]
    fixes, tips = sum(x["sev"] == "fix" for x in every), sum(x["sev"] == "tip" for x in every)
    rep["summary"] = {"errors": n_err, "warnings": n_warn, "pages": len(rep["pages"]), "fixes": fixes, "tips": tips,
                      "score": max(0, 100 - fixes * 8 - tips * 2)}
    return rep


# ---------- safe fixes ----------
def img_size(site, f, src):
    if not src or re.match(r"^(https?:|data:|//)", src): return None
    p = (f.parent / src.split("?")[0]).resolve()
    if not p.exists(): return None
    try:
        from PIL import Image
        with Image.open(p) as im: return im.size
    except Exception: return None


def ensure_head(soup):
    """The page's <head>, made when a page has none (inside <html>, before <body>), so the fixes have somewhere to go."""
    head = soup.find("head")
    if head: return head
    html = soup.find("html"); body = soup.find("body")
    head = soup.new_tag("head")
    if body: body.insert_before(head)
    elif html: html.insert(0, head)
    else: return None
    return head


_IMGREF = re.compile(r"""\b(?:src|content)\s*=\s*["']([^"'#?]+)""", re.I)


def _code_sig():
    h = hashlib.sha1()
    try: h.update(Path(__file__).read_bytes())
    except OSError: pass
    try:
        import bs4, PIL; h.update(("%s %s" % (bs4.__version__, PIL.__version__)).encode())
    except Exception: pass
    return h.hexdigest()


_CODE = _code_sig()


def _img_sig(site, f, raw, src_root=None):
    """The photos a page names: their size in pixels is written into the page, so a changed photo works the page again."""
    out, root = [], Path(site).resolve()
    for m in sorted(set(_IMGREF.findall(raw))):
        if re.match(r"^(https?:|data:|//)", m): continue
        try:
            q = (f.parent / m).resolve(); r = q.relative_to(root)
            s0 = (Path(src_root) / r) if src_root else q
            if not s0.is_file(): s0 = q
            st = s0.stat() if s0.is_file() else None
            out.append("%s:%s" % (r, "%d:%d" % (st.st_size, st.st_mtime_ns) if st else "-"))
        except (ValueError, OSError): continue
    return "|".join(out)


def _fix_page(site, f, rel, raw, base):
    """One page's fixes → its new HTML (None: not a page with a head)."""
    soup = BeautifulSoup(raw, "html.parser")
    head = ensure_head(soup)
    if not head: return None
    html = soup.find("html")
    if html and not html.get("lang"): html["lang"] = "en"
    if not soup.find("meta", attrs={"charset": True}): head.insert(0, soup.new_tag("meta", charset="utf-8"))
    if not soup.find("meta", attrs={"name": "viewport"}):
        head.append(soup.new_tag("meta", attrs={"name": "viewport", "content": "width=device-width, initial-scale=1"}))
    title = text(soup.title); desc = meta(soup, name="description") or ""
    path = url_path(rel)
    can = soup.find("link", rel="canonical")
    if not can: can = soup.new_tag("link", rel="canonical"); head.append(can)
    can["href"] = (base + path) if base else path
    def og(prop, val, attr="property"):
        if not val: return
        el = soup.find("meta", attrs={attr: prop})
        if not el: el = soup.new_tag("meta", attrs={attr: prop}); head.append(el)
        if attr == "property" and prop == "og:url": el["content"] = val
        elif not el.get("content"): el["content"] = val
    og("og:type", "website"); og("og:title", title); og("og:description", desc or title)
    og("og:url", (base + path) if base else None)
    first_img = next((i.get("src") for i in soup.find_all("img") if i.get("src") and not i.find_parent("template")), None)
    if first_img and meta(soup, prop="og:image") is None:
        og("og:image", (base + "/" + str((f.parent / first_img).resolve().relative_to(site.resolve()))) if base and not re.match(r"^https?:", first_img) else first_img)
    if base:
        im = soup.find("meta", attrs={"property": "og:image"})
        if im and im.get("content") and not re.match(r"^https?:", im["content"]):
            try: im["content"] = base + "/" + str((f.parent / im["content"]).resolve().relative_to(site.resolve()))
            except ValueError: pass
    og("twitter:card", "summary_large_image", "name")
    sized = False
    for n, img in enumerate(i for i in soup.find_all("img") if not i.find_parent("template")):
        if not img.get("width") and not img.get("height"):          # (a size the page itself gives is never replaced)
            sz = img_size(site, f, img.get("src"))
            if sz: img["width"], img["height"] = str(sz[0]), str(sz[1]); img["data-gs-size"] = ""; sized = True
        elif img.has_attr("data-gs-size"): sized = True
        elif img.get("width") and img.get("height"):
            # sizes an earlier run added (exactly the file's own size, unmarked): marked now, so they stop resizing the
            # picture. Safe for a size someone typed too: the file's own size is what the picture shows without it.
            sz = img_size(site, f, img.get("src"))
            if sz and (str(sz[0]), str(sz[1])) == (str(img["width"]).strip(), str(img["height"]).strip()):
                img["data-gs-size"] = ""; sized = True
    # the sizes we add only tell the browser each picture's shape before it loads: they never size it (2026-11-07: a
    # photo shaped by the design's aspect-ratio became 1402 px tall on the live site). Any rule of the site wins over this.
    if sized and not soup.find("style", attrs={"data-gs-size": True}):
        st_ = soup.new_tag("style"); st_["data-gs-size"] = ""; st_.string = ":where(img[data-gs-size]){width:auto;height:auto}"
        head.insert(0, st_)
        if n >= 2 and not img.get("loading") and not img.find_parent(attrs={"data-gs-section": re.compile(r"hero|header")}):
            img["loading"] = "lazy"; img["decoding"] = "async"
    return str(soup)


def fix(site, base=None, keep=None, only=None, cache=None, src_root=None):
    """cache: a folder that remembers each page's result (publishing); src_root: the site the pages were copied from."""
    site = Path(site); base = (base or "").rstrip("/")
    done = []; used = set()
    for f, rel in pages(site):
        if only and rel != only: continue
        raw = f.read_text(errors="replace")
        out = None
        ck = None
        if cache is not None:                    # remembered (2026-11-18): an unchanged page with unchanged photos isn't read again
            ck = Path(cache) / (hashlib.sha1("\0".join((_CODE, base, rel, _img_sig(site, f, raw, src_root), raw)).encode()).hexdigest() + ".html")
            used.add(ck.name)
            try: out = ck.read_text() if ck.exists() else None
            except OSError: out = None
        if out is None:
            out = _fix_page(site, f, rel, raw, base)
            if out is None: continue
            if ck is not None:
                try: ck.parent.mkdir(parents=True, exist_ok=True); t_ = ck.with_suffix(".tmp"); t_.write_text(out); t_.replace(ck)
                except OSError: pass
        if out != raw:
            if keep: keep(f)
            f.write_text(out); done.append(rel)
    if cache is not None and not only and Path(cache).is_dir():
        for x in Path(cache).iterdir():
            if x.name not in used:
                try: x.unlink()
                except OSError: pass
    if base and not only:
        urls = "".join("  <url><loc>%s%s</loc><lastmod>%s</lastmod></url>\n" % (base, url_path(rel), date.today().isoformat()) for _, rel in pages(site))
        (site / "sitemap.xml").write_text('<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n%s</urlset>\n' % urls)
        (site / "robots.txt").write_text("User-agent: *\nAllow: /\n\nSitemap: %s/sitemap.xml\n" % base)
        done += ["sitemap.xml", "robots.txt"]
    return {"fixed": done}


# ---------- one-click fixes from the SEO panel (2026-10-25) ----------
AUTO = {"lang", "viewport", "charset", "canonical", "share", "img_size", "noindex"}
WRITE = {"title", "title_len", "title_same", "desc", "desc_len", "desc_same"}


def _clip(s, n):
    s = re.sub(r"\s+", " ", s).strip()
    if len(s) <= n: return s
    cut = s[:n].rsplit(" ", 1)[0].rstrip(",;:-–— ")
    return cut + ("." if not cut.endswith((".", "!", "?")) else "")


def _brand(site):
    try:
        import gssites
        return gssites.title_of(Path(site)) or ""
    except Exception: return ""


def write_title(site, soup, rel, taken):
    """A Google title from the page itself: its main heading, then the business name (20–65 letters, not used elsewhere)."""
    brand = _brand(site); page = nice(rel); h = text(soup.find("h1")) or text(soup.find("h2")) or page
    if brand and len(brand) > 40: brand = ""                # a very long name doesn't fit: the heading alone
    tries = [h] + ([page + " " + h] if rel != "index.html" and page.lower() not in h.lower() else []) + ([page] if page.lower() != h.lower() else [])
    t = ""
    for base in tries:
        room = max(20, 62 - (len(brand) + 3 if brand else 0))
        base = _clip(base, room).rstrip(".")
        t = "%s | %s" % (base, brand) if brand and brand.lower() not in base.lower() else base
        if len(t) < 20 and brand and rel != "index.html" and page.lower() not in t.lower(): t = "%s | %s" % (page, t)
        if t not in taken: return _clip(t, 65).rstrip(".")
    n = 2
    while ("%s %d" % (t, n)) in taken: n += 1
    return "%s %d" % (t, n) if t else page


def write_desc(soup, taken):
    """A Google summary from the page's own words: the first real paragraph (70–160 letters, not used elsewhere)."""
    root = soup.find("main") or soup.body or soup
    paras = [text(x) for x in root.find_all(["p", "li"]) if not x.find_parent(["header", "footer", "nav", "template"])]
    paras = [x for x in paras if len(x) >= 40]
    for i, x in enumerate(paras):
        d = x if len(x) >= 70 else (x + " " + paras[i + 1]) if i + 1 < len(paras) else x
        d = _clip(d, 158)
        if 70 <= len(d) and d not in taken: return d
    h = text(soup.find("h1"))
    if not (paras or h): return ""
    d = _clip((h + ". " if h else "") + " ".join(paras[:2]), 158)
    if d in taken or len(d) < 70: d = _clip("%s%s" % ((h + ". ") if h else "", " ".join(paras[:3]) or d), 158)
    return "" if d in taken else d


def set_og(soup, head, prop, val):
    """The link-preview copy of a written title / summary: updated, or added when the page had none."""
    els = soup.find_all("meta", attrs={"property": prop})
    if not els: head.append(soup.new_tag("meta", attrs={"property": prop, "content": val}))
    for el in els: el["content"] = val


def fix_issue(site, rel, iid, keep=None, force=False):
    """One problem fixed on one page (rel None: on every page; iid "all": every safe and written fix). → changed pages.
    The report is read once; titles and summaries already used are tracked as pages change (a big site stays quick,
    so one Undo takes back the whole click)."""
    site = Path(site); done = []
    rels = [r for _, r in pages(site)] if rel is None else [rel]
    want = (AUTO | WRITE) if iid == "all" else {iid}
    if not want & (AUTO | WRITE):
        if iid not in PLAIN: raise ValueError("Unknown problem.")
        raise ValueError("That one is fixed by the AI.")
    if want & (AUTO - {"noindex"}):
        for r in rels:
            if fix(site, keep=keep, only=r)["fixed"]: done.append(r)
    rep = check(site) if want & WRITE else None
    titles = {k: v["title"] for k, v in rep["pages"].items()} if rep else {}
    descs = {k: v["description"] for k, v in rep["pages"].items()} if rep else {}
    for r in rels:
        f = site / r
        if not f.is_file(): continue
        raw = f.read_text(errors="replace"); soup = BeautifulSoup(raw, "html.parser"); head = ensure_head(soup)
        if not head: continue
        have = WRITE if force else {x["id"] for x in rep["pages"].get(r, {}).get("issues", [])} if rep else set()   # force: "Write it for me"
        if "noindex" in want:
            m = soup.find("meta", attrs={"name": "robots"})
            if m and "noindex" in (m.get("content") or "") and r not in _chosen_hidden(site):
                rest = ", ".join(x.strip() for x in m["content"].split(",") if x.strip() not in ("noindex", "nofollow"))
                if rest: m["content"] = rest
                else: m.decompose()
        if want & {"title", "title_len", "title_same"} & have:
            t = write_title(site, soup, r, {v for k, v in titles.items() if k != r and v})
            if t:
                if not soup.title: head.append(soup.new_tag("title"))
                soup.title.string = t; titles[r] = t
                set_og(soup, head, "og:title", t)
        if want & {"desc", "desc_len", "desc_same"} & have:
            d = write_desc(soup, {v for k, v in descs.items() if k != r and v})
            if d:
                el = soup.find("meta", attrs={"name": "description"})
                if not el: el = soup.new_tag("meta", attrs={"name": "description"}); head.append(el)
                el["content"] = d; descs[r] = d
                set_og(soup, head, "og:description", d)
        out = str(soup)
        if out != raw:
            if keep: keep(f)
            f.write_text(out)
            if r not in done: done.append(r)
    return done


if __name__ == "__main__":
    if len(sys.argv) < 3 or sys.argv[1] not in ("check", "fix"): sys.exit(__doc__)
    s = Path(sys.argv[2]).resolve()
    if sys.argv[1] == "fix": print(json.dumps(fix(s, sys.argv[3] if len(sys.argv) > 3 else None)))
    else:
        r = check(s); print(json.dumps(r, indent=1)); sys.exit(1 if r["summary"]["errors"] else 0)
