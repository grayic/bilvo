"""Bilvo shared parts — the header, footer, CTA band and any other piece that repeats on every page, kept ONCE.

2026-10-23: "the homepage has one type of CTA and other pages a different one. This should be the same." A site keeps
each shared piece in `parts/<name>.html` (the element's whole HTML, written as if it sat in a page at the site root), and
every page carries a copy of it marked `data-gs-part="<name>"`:

  parts/header.html   <header class="site-head" data-gs-part="header"> … <a href="about.html">About</a> … </header>
  index.html          … <header class="site-head" data-gs-part="header"> … </header> …

`build` rewrites every page's copies from the part files, so the site stays plain HTML any host can serve and every check
reads as before. Per page it fixes relative links for pages in subfolders (blog/post.html gets ../about.html) and marks
the menu link of the page itself with aria-current="page". `adopt` takes a part edited on one page (the visual builder's
save) back into its file and rebuilds every page. `check` reports a part that is missing, and a header, footer or CTA band
that repeats across pages without being a shared part.

  python3 gsparts.py build <site folder>      write every part into every page
  python3 gsparts.py auto <site folder>       make missing parts from the home page, then build (the builder runs this itself)
  python3 gsparts.py check <site folder>
  python3 gsparts.py list <site folder>       the component library (JSON)
"""
import json, re, sys, time
from pathlib import Path

from bs4 import BeautifulSoup

import gscomp
import threading, functools
_MIG_LOCK = threading.RLock()            # one change to a site's components at a time (migrate, adopt, build, the library ops)
_TL = threading.local()                  # this thread is moving a site over (its own builds never start another)


def _locked(fn):
    @functools.wraps(fn)
    def w(*a, **k):
        with _MIG_LOCK: return fn(*a, **k)
    return w

SKIP = {".grayskills", "node_modules", ".git", "uploads", "dist-cache", "cms", "parts", "CLAUDE.md", "AGENTS.md"}
NAME = re.compile(r"[a-z0-9][a-z0-9-]{0,39}")
URL_ATTRS = ("href", "src", "srcset", "poster", "action", "data-src")
ABSOLUTE = re.compile(r"^(?:[a-z][a-z0-9+.-]*:|/|#|\?|\{|data:)", re.I)


def pages(site):
    """The site's pages (never templates' generated copies' sources twice, never the parts themselves)."""
    site = Path(site); out = []
    for f in sorted(site.rglob("*.html")):
        rel = f.relative_to(site)
        if any(x in SKIP or x.startswith(".") for x in rel.parts): continue
        out.append(f)
    return out


def parts(site):
    d = Path(site) / "parts"; out = {}
    if not d.is_dir(): return out
    for f in sorted(d.glob("*.html")):
        if NAME.fullmatch(f.stem): out[f.stem] = f.read_text(errors="ignore").strip()
    return out


def _depth(site, page):
    return len(Path(page).relative_to(site).parts) - 1


def _shift(el, up):
    """Relative links of a root-level part, as seen from a page `up` folders down (and back, with up < 0)."""
    for t in [el] + el.find_all(True):
        for a in URL_ATTRS:
            v = t.get(a)
            if not v or not isinstance(v, str): continue
            def one(u):
                u = u.strip()
                if not u or ABSOLUTE.match(u): return u
                if up > 0: return "../" * up + u
                for _ in range(-up):
                    if u.startswith("../"): u = u[3:]
                return u
            t[a] = ", ".join(" ".join([one(x.split()[0])] + x.split()[1:]) for x in v.split(",")) if a == "srcset" else one(v)


def _current(el, site, page):
    """aria-current="page" on the part's links to this very page, nowhere else."""
    me = Path(page).relative_to(site).as_posix()
    for a in el.find_all("a"):
        h = (a.get("href") or "").split("#")[0].split("?")[0]
        if a.get("aria-current") == "page": del a["aria-current"]
        # a link to a section of the page ("index.html#story") is not the page itself (2026-10-31: About, How it
        # works and Questions showed in the accent colour as "current" on the home page)
        if not h or ABSOLUTE.match(h) or "#" in (a.get("href") or ""): continue
        target = (Path(page).parent / h).resolve()
        try: rel = target.relative_to(Path(site).resolve()).as_posix()
        except ValueError: continue
        if rel.endswith("/"): rel += "index.html"
        if rel == me or rel + ".html" == me or (rel + "/index.html") == me: a["aria-current"] = "page"


def _normal(el, site, page):
    """A page's copy of a part, as the part file keeps it: links as at the site root, no current-page marks."""
    el = BeautifulSoup(str(el), "html.parser").find(True)
    _shift(el, -_depth(site, page))
    for a in el.find_all("a"):
        if a.get("aria-current") == "page": del a["aria-current"]
    return str(el).strip()



# ---------- button components (2026-10-28: "use buttons as component too; many variants → different components;
# repeat buttons use their primary button"). A button component keeps the LOOK (its markup, classes, icon) once in
# parts/<name>.html; every button using it keeps its OWN words and link (href, target…). So changing the component's look
# changes every button of that style on every page, and editing one button's text changes only that button. ----------
BTN_CLS = re.compile(r"(^|[\s_-])(btn|button|cta)([\s_-]|$)", re.I)
LINK_KEEP = ("href", "target", "rel", "aria-label", "title", "download", "type", "name", "value")
BTN_EDITOR = ("contenteditable", "spellcheck", "draggable", "tabindex")      # left by an open text edit, never the look
BTN_DROP = ("id", "data-gs-id", "data-gs-part", "data-framer-appear-id", "data-w-id", "aria-current", "data-gs-fx", "data-gs-own")


# a button's entrance animation is its own placement, never its look (2026-11-08: "Updated on every page: Secondary
# button and Primary button" after every save — each page's buttons had their own data-m / --d delay, and every save made
# that page's delay the component's): reveal marks and delay/duration custom properties stay with each button.
MOTION_ATTR = re.compile(r"^data-(m|m-[\w-]+|anim[\w-]*|aos[\w-]*|delay|reveal[\w-]*|scroll[\w-]*|motion[\w-]*)$")
MOTION_PROP = re.compile(r"(?i)^\s*(--(d|delay|i|idx|index|dur|stagger)|animation-delay|transition-delay)\s*:")


def _motion_split(style):
    """(the style without its motion parts, just the motion parts) — declarations as written."""
    keep, mot = [], []
    for d in [x for x in (style or "").split(";") if x.strip()]:
        (mot if MOTION_PROP.match(d) else keep).append(d.strip())
    return "; ".join(keep) + (";" if keep else ""), "; ".join(mot) + (";" if mot else "")


def _motion_out(t):
    """Remove an element's own animation marks (in place)."""
    for a in list(t.attrs):
        if MOTION_ATTR.match(a): del t[a]
    if t.has_attr("style"):
        rest, _ = _motion_split(t["style"])
        if rest: t["style"] = rest
        else: del t["style"]


def _still(el):
    """A section as markup without anyone's entrance-animation marks (what it looks like standing still)."""
    c = BeautifulSoup(str(el), "html.parser").find(True)
    for t in [c] + c.find_all(True): _motion_out(t)
    return re.sub(r"\s+", " ", str(c)).strip()


def _motion_copy(new, el):
    """`new` takes `el`'s own animation marks (and none of anyone else's)."""
    _motion_out(new)
    for a, v in el.attrs.items():
        if MOTION_ATTR.match(a): new[a] = v
    _, mot = _motion_split(el.get("style"))
    if mot: new["style"] = ((new.get("style") or "").rstrip("; ") + ("; " if new.get("style") else "") + mot).strip()


BOXY = re.compile(r"(?i)(^|;)\s*(background(-color)?|border(-width)?|--border-[a-z-]*width)\s*:\s*(?!transparent|none|0px|0\b|inherit|rgba\(\s*0\s*,\s*0\s*,\s*0\s*,\s*0\s*\))")


def boxy_classes(site):
    """Classes whose CSS gives a filled or outlined box (the site's stylesheets and pages' <style>s): how a button whose
    colour lives in CSS (an organised import, a Webflow class) is still recognised."""
    out = set(); site = Path(site)
    files = [f for f in site.rglob("*.css") if not any(x in SKIP or x.startswith(".") for x in f.relative_to(site).parts) and f.stat().st_size < 4_000_000]
    texts = [f.read_text(errors="ignore") for f in files]
    for f in pages(site)[:30]:
        texts += re.findall(r"(?is)<style[^>]*>(.*?)</style>", f.read_text(errors="ignore"))
    for t in texts:                                   # split, never a backtracking regex: Framer's CSS is one huge line
        for chunk in t.split("}"):
            if "{" not in chunk: continue
            sel, body = chunk.rsplit("{", 1); sel = sel[-2000:]
            if not BOXY.search(body) or ":hover" in sel: continue
            for part in sel.split(","):
                last = re.split(r"[\s>+~]+", part.strip())[-1] if part.strip() else ""
                out.update(re.findall(r"\.([A-Za-z_][\w-]*)", last.split(":")[0]))
    return out


def is_menu_link(el):
    """A link in a menu: inside the header / a nav / the footer, in a row of 3+ links that look alike (the same classes)."""
    if not el.find_parent(["header", "nav", "footer"]) and not el.find_parent(attrs={"data-gs-part": re.compile(r"^(header|footer)$")}): return False
    me = sorted(c for c in (el.get("class") or []) if not c.startswith(("gse-", "framer-v-")) and c != "w--current")
    box = el.parent
    for _ in range(3):
        if box is None: break
        alike = [a for a in box.find_all("a", href=True) if sorted(c for c in (a.get("class") or []) if not c.startswith(("gse-", "framer-v-")) and c != "w--current") == me]
        if len(alike) >= 3: return True
        box = box.parent
    return False


def is_button(el, boxy=frozenset()):
    """A link or <button> that looks like a button (its class says so, or it has a filled or outlined box), not a card,
    with words on it (an icon-only control, like the menu toggle, isn't one)."""
    if el.name not in ("a", "button") or (el.name == "a" and not el.get("href")): return False
    if not el.get_text(strip=True): return False
    # a "Skip to content" link for screen readers is no button (2026-10-31: it showed as "Secondary button" in Layers)
    if re.search(r"\b(sr-only|visually-hidden|screen-reader-text|skip-link|skip-to-content)\b", " ".join(el.get("class") or [])) or \
            (el.name == "a" and re.match(r"#(main|content|top)\b", el.get("href") or "") and re.match(r"(?i)\s*skip\b", el.get_text(" ", strip=True))): return False
    if el.find_parent(["a", "button"]) or el.find_parent(class_="gs-imp-ticker"): return False
    words = el.get_text(" ", strip=True)
    if len(words) > 60 or el.find(re.compile(r"^h[1-6]$")) or el.find(["ul", "ol", "table"]): return False
    if el.find("p") and len(words) > 40: return False                    # Framer puts a button's words in a <p>; a card has more
    if el.find(["img", "picture", "video"]) and len(words) > 30: return False                      # a card
    # a control that opens or switches something (an FAQ question, a tab, the menu button, Monthly / Yearly) is no button
    # style: one FAQ question's look changed unrelated buttons (2026-11-10, bilvo.io import)
    if el.has_attr("aria-expanded") or el.has_attr("aria-controls") or el.has_attr("aria-pressed") or el.has_attr("data-gs-set") \
            or el.has_attr("data-gs-menu-btn") or el.has_attr("data-gs-acc") or el.get("role") in ("tab", "switch", "menuitem", "option") \
            or el.find_parent(attrs={"role": "tablist"}) is not None or el.find_parent("summary") is not None \
            or el.find_parent(attrs={"data-gs-filters": True}) is not None: return False      # a CMS list's Filters bar (gsfilter.js)
    if el.name == "button" or BTN_CLS.search(" ".join(el.get("class") or [])): return True
    if is_menu_link(el): return False
    if el.find_parent("footer") or el.find_parent(attrs={"data-gs-part": "footer"}): return False     # footer links (its real buttons say so)
    near = [el] + el.find_all(True, limit=3)
    if any(set(x.get("class") or []) & boxy for x in near): return True
    return bool(BOXY.search(";".join((x.get("style") or "") for x in near)))


def _btexts(el):
    return [t for t in el.find_all(string=True) if t.strip() and t.parent is not None and t.parent.name not in ("script", "style")]


CMS_TIES = ("data-gs-field", "data-gs-link", "data-gs-near", "data-gs-count")    # what the CMS fills per item (gscms.fill)
_CMS_HIDE = re.compile(r"display:\s*none\s*!important;?")
def _cms_shown(t):
    """A layer the CMS shows or hides per item ("show only if" a field is set, a Previous / Next link with no neighbour, a
    yes / no field), as it is with the item showing it: that hiding is the item's, never the button's look (a big site
    2026-12-06: saving one template's page hid its "Webflow" buttons on every page and re-read all 1,000 pages, 165 s)."""
    if not (t.has_attr("data-gs-if") or t.has_attr("data-gs-link") or t.has_attr("data-gs-field")): return
    if t.has_attr("hidden"): del t["hidden"]
    st = t.get("style")
    if isinstance(st, str) and _CMS_HIDE.search(st):
        st = _CMS_HIDE.sub("", st).strip()
        if st: t["style"] = st
        else: del t["style"]


def button_look(el, leaf=False):
    """What makes two buttons the same style: their markup without words, links, ids and per-element builder marks.
    leaf: a layer holding only words counts the same with or without them (adopt: a CMS field left empty for one item has
    none, a big site 2026-12-06: saving a template page took button-29's words → none as a new look and every page holding
    it followed; the main's layer has no CMS tie to tell)."""
    s = BeautifulSoup(str(el), "html.parser").find(True)
    for t in [s] + s.find_all(True):
        _cms_shown(t)
        # what the CMS writes per item is the item's, never the button's look: its picture, its link (its words: below)
        if any(t.has_attr(a) for a in CMS_TIES):
            for a in ("src", "srcset", "sizes", "alt", "href", "title"):
                if t.has_attr(a): del t[a]
        if isinstance(t.get("style"), str):                   # "opacity: 1" and "opacity: 1;" are the same look
            st_ = t["style"].strip().rstrip(";").strip()
            if st_: t["style"] = st_
            else: del t["style"]
        for a in list(t.attrs):
            # every data-gs-* mark is the builder's per-placement note (design animation off, CMS field ties, sample item,
            # slot…), never the button's look: only which component it is (data-gs-part) counts (bug 2026-11-09: "Updated on
            # every page: Primary button" after unrelated saves)
            if a in LINK_KEEP or a in BTN_DROP or (a.startswith("data-gs-") and a != "data-gs-part") or a in BTN_EDITOR: del t[a]
        if t.get("class"): t["class"] = [c for c in t["class"] if not c.startswith("gse-") and c not in ("w--current",)]
        if t.has_attr("class") and not t["class"]: del t["class"]
    _motion_out(s)                                  # its entrance animation is this placement's own
    for x in _btexts(s): x.replace_with("~")
    if leaf:
        for t in [s] + s.find_all(True):
            if t.name not in ("script", "style", "svg", "img", "br", "hr", "source", "input", "video", "picture", "wbr") and not t.find(True) and t.find_parent("svg") is None: t.string = "~"
    for t in [s] + s.find_all(True):                # the same picture from a page one folder down (../images/…) or as WebP
        for a in ("src", "srcset"):
            if t.has_attr(a): t[a] = re.sub(r"^(\.\./)+|-w(?=\.webp)|\.(png|jpe?g)$", "", t[a])
    s = re.sub(r"url\((['\"]?)(?:\.\./)*([^)'\"]*?)(?:-w)?(\.webp|\.png|\.jpe?g)?\1\)", r"url(\2)", str(s))
    return re.sub(r"\s+", " ", s).strip()


def _fill(new, el):
    """`new` (the component's look) gets `el`'s own words and link."""
    for a in LINK_KEEP:
        if el.has_attr(a): new[a] = el[a]
        elif new.has_attr(a): del new[a]
    if el.get("id"): new["id"] = el["id"]
    _motion_copy(new, el)                                      # each button keeps its own entrance animation
    nt, et = _btexts(new), _btexts(el)
    if len(nt) == len(et):
        for x, y in zip(nt, et): x.replace_with(str(y))
    elif nt:                                                   # a different number of words blocks: all of it in the first
        nt[0].replace_with(" ".join(str(y).strip() for y in et))
        for x in nt[1:]: x.replace_with("")


def _kinds(site):
    return {n: (m or {}).get("kind") for n, m in _lib(site).items()}


def _button_into(el, part_html, name, site=None, page=None):
    """A page's (or a container part's) button rebuilt from its component, keeping its words, link and extra classes."""
    new = BeautifulSoup(part_html, "html.parser").find(True)
    if new is None: return None
    new["data-gs-part"] = name
    for a in ("data-gs-id", gscomp.NK, gscomp.OID):              # its layer key inside a component, its own style (v2)
        if el.get(a): new[a] = el[a]
    if el.get("class"):
        base = list(new.get("class") or []); new["class"] = base + [c for c in el.get("class") if c not in base]
    if site is not None and page is not None: _shift(new, _depth(site, page))
    if el.has_attr("data-gs-fill"):                 # just added from the library: the component's own words and link
        if el.get("class"): new["class"] = [c for c in new["class"] if c in (BeautifulSoup(part_html, "html.parser").find(True).get("class") or [])]
        return new
    _fill(new, el)
    if not gscomp.keep_ties(new, el): return None   # a card button in a CMS list keeps its fields, or stays as it is (2026-12-04)
    return new


# ---------- component variables (QA #10, 2026-11-14: "like Framer component variables"): a text, picture or link inside a
# component marked data-gs-var="<key>" is each copy's own. The component file keeps the default; every copy on every page
# keeps its own value there through every build, and a copy's own value is never taken as an edit of the component. ----------
VAR = "data-gs-var"
VAR_IMG = ("src", "srcset", "sizes", "alt")
VAR_LINK = ("href", "target", "rel")


def _vkind(s):
    return "image" if s.name == "img" else "link" if s.name == "a" else "text"


def _var_vals(el):
    """{key: [value, …]} of a copy's variables (in order, a key used twice keeps both)."""
    out = {}
    for s in el.find_all(attrs={VAR: True}):
        k = _vkind(s); v = {"a": {a: s.get(a) for a in (VAR_IMG if k == "image" else VAR_LINK if k == "link" else ())}}
        if k != "image": v["h"] = s.decode_contents()
        if k == "image" and s.parent is not None and s.parent.name == "picture": v["src"] = [x.get("srcset") for x in s.parent.find_all("source")]
        out.setdefault(s.get(VAR), []).append(v)
    return out


def _var_apply(el, vals):
    """`el`'s variables take these values (a key the values don't have keeps the component's default)."""
    used = {}
    for s in el.find_all(attrs={VAR: True}):
        k = s.get(VAR); i = used.get(k, 0); used[k] = i + 1
        v = (vals.get(k) or [])[i] if i < len(vals.get(k) or []) else None
        if not v: continue
        for a, x in v["a"].items():
            if x is None:
                if s.has_attr(a): del s[a]
            else: s[a] = x
        if v.get("h") is not None:
            s.clear()
            for n in list(BeautifulSoup(v["h"], "html.parser").contents): s.append(n)
        if v.get("src") and s.parent is not None and s.parent.name == "picture":
            for x, y in zip(s.parent.find_all("source"), v["src"]):
                if y is not None: x["srcset"] = y


def _style_cls(el):
    """The builder's own style classes on a copy's root (gse-<id>): a style set on the component, never the page's."""
    return [c for c in (el.get("class") or []) if c.startswith("gse-")]


@_locked
def build(site, only=None):
    """Write every part into every page that carries it (only: just these page files — Add a page writes its new page first,
    the rest follow in the background). → {"pages": changed pages, "parts": names, "missing": [...]}"""
    site = Path(site)
    if not getattr(_TL, "migrating", False): migrate(site)
    if _turn(site): ai_marks(site, *_turn(site))                  # an AI turn running its own build: its copy edits stay its own
    P = parts(site); changed, missing = [], set()
    only = None if only is None else {Path(x).resolve() for x in only}
    if not P: return {"pages": [], "parts": [], "missing": []}
    K = _kinds(site); BTN = {n for n in P if K.get(n) == "button"}
    # every layer of every main keyed (a main the AI or the menu editor wrote straight into parts/ may have new layers)
    for n in [x for x in P if x not in BTN]:
        el_ = BeautifulSoup(P[n], "html.parser").find(True)
        if el_ is not None and gscomp.ensure_keys(el_): P[n] = str(el_).strip(); _write_part(site, n, el_)
    # a header / footer / CTA part that holds buttons: its buttons follow their components too, so the container copies
    # written below already have the current button look
    for n in [x for x in P if x not in BTN]:
        if "data-gs-part=" not in P[n]: continue
        ps_ = BeautifulSoup(P[n], "html.parser"); hit_ = False
        for el in ps_.find_all(attrs={"data-gs-part": True}):
            bn = el.get("data-gs-part")
            if bn in BTN and not el.has_attr("data-gs-own"):
                nb = _button_into(el, P[bn], bn)
                if nb is not None and str(nb) != str(el): el.replace_with(nb); hit_ = True
        if hit_: P[n] = str(ps_).strip(); (site / "parts" / (n + ".html")).write_text(P[n] + "\n")
    # components inside a component's main (a card inside a section, components v2): the inner ones are written into the
    # outer mains first, innermost first, each nested copy keeping its own changes; a component that holds itself is skipped
    def _inner_of(n): return {x.get("data-gs-part") for x in BeautifulSoup(P[n], "html.parser").find_all(attrs={"data-gs-part": True})[1:]} - BTN - {None}
    deps = {n: _inner_of(n) & set(P) for n in P if n not in BTN and P[n].count("data-gs-part=") > 1}
    order_, seen_, bad_ = [], set(), set()
    def _visit(n, path):
        if n in path: bad_.update(path[path.index(n):]); return
        if n in seen_: return
        for d in deps.get(n, ()): _visit(d, path + [n])
        seen_.add(n); order_.append(n)
    for n in deps: _visit(n, [])
    for n in order_:
        if n not in deps or n in bad_: continue
        ps_ = BeautifulSoup(P[n], "html.parser"); hit_ = False
        for el in ps_.find_all(attrs={"data-gs-part": True})[1:]:
            bn = el.get("data-gs-part")
            if bn not in P or bn in BTN or bn in bad_ or el.has_attr("data-gs-own") or el.find_parent(attrs={"data-gs-part": True}) is not ps_.find(True): continue
            if el.has_attr("data-gs-fill"):                      # just put in from the library: the inner main as it is
                nb = BeautifulSoup(P[bn], "html.parser").find(True)
                if nb is not None:
                    nb["data-gs-part"] = bn
                    for a_ in ("data-gs-id", gscomp.NK):
                        if el.get(a_): nb[a_] = el[a_]
                    gscomp.ensure_keys(nb)
            else: nb = gscomp.instance(P[bn], el)
            if nb is not None and str(nb) != str(el): el.replace_with(nb); hit_ = True
        if hit_: P[n] = str(ps_).strip(); _write_part(site, n, ps_.find(True))
    for n in sorted(bad_): print("[parts] %s holds itself (through another component): its inner copies are not updated" % n, flush=True)
    HEADS = ("data-gs-ticker", "data-gs-slider", "data-gs-faq", 'data-gs-form="bilvo"')
    # each component brings the page styles it was made with (an imported site keeps its look in each page's own <style>:
    # without them a home-page section came out half-styled on every other page — 2026-11-23, gspartcss.py)
    try:
        import gspartcss
        PCSS = gspartcss.refresh(site, P, pages(site))
    except Exception as e: print("[parts] page styles", repr(e)[:200], flush=True); PCSS = {}
    try:
        import gsplan as UIJS
        if not (site / "gs-ui.js").is_file(): UIJS = None          # a site that never used the builder's small script
    except Exception: UIJS = None
    # pages a build can't change are skipped without being read (2026-12-04: "make Delete, Rename, Set Home, Menu or
    # Component edits faster"; a 654-page site parsed every page on every build, 12 s with nothing to do): a page is skipped
    # when its file is untouched since the build that last looked at it (size, mtime and ctime — any write changes ctime) and
    # every component it holds is exactly as then (main, button or not, page styles). New code = every page looked at again.
    memo = _memo_load(site); ui_on = UIJS is not None; sig_ = {}
    def sig(n):
        if n not in sig_: sig_[n] = None if n not in P else _bsig(P[n], n in BTN, PCSS.get(n) or "")
        return sig_[n]
    for f in pages(site):
        if only is not None and f.resolve() not in only: continue
        rel_ = f.relative_to(site).as_posix()
        try: st_ = f.stat(); m_ = memo.get(rel_)
        except OSError: continue
        if m_ and m_[0] == [st_.st_size, st_.st_mtime_ns, st_.st_ctime_ns] and m_[2] == ui_on and all(s is not None and sig(n) == s for n, s in m_[1].items()):
            continue
        t = f.read_text(errors="ignore"); wrote = False
        if "data-gs-part=" not in t: _memo_put(memo, site, f, {}, ui_on, st_); continue
        soup = BeautifulSoup(t, "html.parser"); hit = False; came = []      # came: the parts written into this page
        held_ = {el.get("data-gs-part") for el in soup.find_all(attrs={"data-gs-part": True})} - {None}
        tpl = False                                                          # a copy in a CMS list's item design changed
        for el in soup.find_all(attrs={"data-gs-part": True}):
            name = el.get("data-gs-part")
            if el.has_attr("data-gs-own") or name in BTN or _gen(el): continue     # this page's own version: never overwritten; buttons below
            par_ = el.find_parent(attrs={"data-gs-part": True})
            if par_ is not None and not par_.has_attr("data-gs-own"): continue      # a copy inside another copy: written with its outer one
            if name not in P: missing.add(name); continue
            if el.has_attr("data-gs-fill"):
                new = BeautifulSoup(P[name], "html.parser").find(True)          # just added from the library: the main as it is
                if new is None: continue
                new["data-gs-part"] = name
            else:
                # the main written into this copy, every one of the copy's own changes kept (components v2, gscomp.py) — its
                # placement, its style choice and the classes only this page adds on its root stay too (a page never loses
                # one: Tidewell & Fern 2026-10-25, the Contact CTA had lost on-dark and showed a dim eyebrow)
                new = gscomp.instance(P[name], BeautifulSoup(_normal(el, site, f), "html.parser").find(True))
                if new is None: continue
            _shift(new, _depth(site, f)); _current(new, site, f)
            if str(new) != str(el):
                tpl = tpl or el.has_attr("data-gs-item") or el.find_parent(attrs={"data-gs-item": True}) is not None or el.find_parent("template") is not None
                el.replace_with(new); hit = True; came.append(P[name])
        for el in soup.find_all(attrs={"data-gs-part": True}):          # buttons: the look from the component, own words + link
            name = el.get("data-gs-part")
            if name not in BTN or el.has_attr("data-gs-own") or _gen(el): continue
            new = _button_into(el, P[name], name, site, f)
            if new is not None and str(new) != str(el):
                tpl = tpl or el.has_attr("data-gs-item") or el.find_parent(attrs={"data-gs-item": True}) is not None or el.find_parent("template") is not None
                el.replace_with(new); hit = True; came.append(P[name])
        try:
            if (PCSS or soup.find("style", attrs={"data-gs-part-css": True})) and gspartcss.into_page(soup, PCSS): hit = True
        except Exception as e: print("[parts] page styles", f.name, repr(e)[:200], flush=True)
        if hit:
            f.write_text(str(soup)); changed.append(str(f.relative_to(site))); wrote = True
            # only when a written part brings a form / ticker / slider / FAQ or a CMS list (2026-11-15: "Create page takes
            # too long": a menu link ran node and the CMS on all 107 pages of the Bilvo site, 8 s)
            if any(m in c for c in came for m in HEADS): _heads(f)
            if tpl or any("data-gs-collection" in c for c in came): _cms_refill(site, f)   # a list's item design changed: its items follow
        # a page holding a component with a slider / toggle / tabs links the small script that runs it (db.agency 2026-11-23:
        # pages that got the Recent Work carousel from a component, or were brought in later, had dead arrows)
        try:
            if UIJS is not None and "data-gs-ui" not in t and (hit or UIJS.UI_MARKS.search(t)):
                if UIJS.link_page(site, f):
                    wrote = True
                    if not hit: changed.append(str(f.relative_to(site)))
        except Exception as e: print("[parts] ui", f.name, repr(e)[:160], flush=True)
        # the file as it was read when nothing was written (a write by someone else meanwhile is then looked at next time)
        _memo_put(memo, site, f, {n: sig(n) for n in held_}, ui_on, None if wrote else st_)
    _memo_save(site, memo)
    try: gspartcss.forget()                               # the component styles read for this build (into_page)
    except Exception: pass
    return {"pages": changed, "parts": sorted(P), "missing": sorted(missing)}


# ---------- what the last build saw on each page (build skips a page it can't change) ----------
MEMO = ".grayskills/partsbuild.json"
def _code_ver():
    import hashlib
    h = hashlib.sha1()
    for n in ("gsparts.py", "gscomp.py", "gspartcss.py", "gsplan.py", "gscms.py"):
        try: h.update((Path(__file__).resolve().parent / n).read_bytes())
        except OSError: h.update(n.encode())
    return h.hexdigest()[:16]
CODE_VER = _code_ver()


def _bsig(html, button, css):
    import hashlib
    return hashlib.sha1(("%d\0%s\0%s" % (button, html, css)).encode("utf-8", "replace")).hexdigest()[:16]


def _memo_load(site):
    try:
        d = json.loads((Path(site) / MEMO).read_text())
        if isinstance(d, dict) and d.get("v") == CODE_VER and isinstance(d.get("pages"), dict): return d["pages"]
    except Exception: pass
    return {}


def _memo_put(memo, site, f, held, ui_on, st=None):
    try: st = st or f.stat()
    except OSError: memo.pop(f.relative_to(site).as_posix(), None); return
    memo[f.relative_to(site).as_posix()] = [[st.st_size, st.st_mtime_ns, st.st_ctime_ns], held, ui_on]


def _memo_save(site, memo):
    try:
        live = {f.relative_to(site).as_posix() for f in pages(site)}
        d = Path(site) / MEMO; d.parent.mkdir(parents=True, exist_ok=True)
        tmp = d.with_name(d.name + ".tmp"); tmp.write_text(json.dumps({"v": CODE_VER, "pages": {k: v for k, v in memo.items() if k in live}}))
        tmp.replace(d)
    except Exception as e: print("[parts] build memo", repr(e)[:160], flush=True)


class Rest:
    """A step handed back by a fast answer (`later`): before(pages) on each page (links to a moved page), the shared parts
    into every page, then after(pages) on those pages. Called as it is, it does every page at once. The workspace server
    instead takes the pages a few at a time between other edits, the page opened next first (wsd.spread; the owner
    2026-12-04: "make Delete, Rename, Set Home, Menu or Component edits faster like seconds" — a 654-page site held every
    edit for 15-50 s). A batch runs every waiting step's pre() before any step's chunk()."""
    def __init__(self, site, after=None, before=None, state=None):
        # state(): what this step still has to do as plain JSON (the workspace server keeps it on disk: a restart or a site
        # put away and opened again goes on from it — gssettings.relink_rest / gsmenu.phones_rest). None: the parts only.
        self.site = Path(site); self.after = after; self.before = before; self.state = state
        self.note = None                         # set by the workspace server: writes the state to disk now

    def saved(self):
        try: return self.state() if self.state else {"kind": "parts"}
        except Exception: return {"kind": "parts"}

    def __call__(self):
        self.pre(pages(self.site))
        r = build(self.site)
        if self.after: self.after(pages(self.site))
        return r

    def pre(self, files):
        if self.before: self.before([Path(f) for f in files if Path(f).is_file()])

    def chunk(self, files):
        files = [Path(f) for f in files if Path(f).is_file()]
        if not files: return
        build(self.site, only=files)
        if self.after: self.after(files)


def holders(site, names):
    """The pages holding a copy of any of these components (read as text, never parsed)."""
    names = [n for n in names if n]
    if not names: return []
    pat = re.compile(r'data-gs-part=["\']?(?:%s)["\'\s>]' % "|".join(re.escape(n) for n in names))
    out = []
    for f in pages(site):
        try:
            if pat.search(f.read_text(errors="ignore")): out.append(f)
        except OSError: pass
    return out


def forget_memo(site):
    """Every page is looked at again by the next build (a page written in a way the memo can't see)."""
    try: (Path(site) / MEMO).unlink()
    except OSError: pass


def _cms_refill(site, f):
    """A part that holds a CMS list (a FAQ, reviews, team…) is kept without the list's items — only the CMS writes those — so
    a page that just got the part back is filled again at once (2026-11-11: "why suddenly FAQ is not showing?": a save
    that updated the FAQ part, a menu change or a settings save left every page's FAQ empty until the next AI change)."""
    try:
        if "data-gs-collection" not in f.read_text(errors="ignore"): return
        import gscms
        sc = gscms.schema(site)
        if sc: gscms.build_lists(Path(site), Path(f), sc)
    except Exception as e: print("[parts cms]", repr(e)[:200], flush=True)


def _heads(f, only=None):
    """A part that holds a form or an item ticker brings its styles (and the ticker's loop script) to every page it lands
    on: they live in each page's <head>, which parts never touch (2026-11-07 review)."""
    import subprocess
    t = f.read_text(errors="replace"); here = Path(__file__).resolve().parent
    for mark, js in (("data-gs-ticker", "gsticker.js"), ("data-gs-slider", "gsslider.js"), ("data-gs-faq", "gsfaq.js"), ('data-gs-form="bilvo"', "gsform.js")):
        if mark in t and (only is None or mark in only) and (here / js).is_file():
            try: subprocess.run(["node", str(here / js), "css", str(f)], capture_output=True, timeout=20)
            except Exception: pass


def publish_heads(src):
    """The published copy's item tickers carry this version's ticker styles + loop script (QA 2026-11-22 B3: a fixed Gap rule
    reached a page only once the builder saved it again, so a page not reopened since kept the old, broken Gap on the live
    site). Same as Embed code blocks (gsembeds.publish). Returns the pages refreshed."""
    import subprocess
    js = Path(__file__).resolve().parent / "gsticker.js"
    pages, before = [], {}
    for f in Path(src).rglob("*.html"):
        try:
            if f.is_symlink() or not f.is_file(): continue
            t = f.read_text(errors="replace")
            if "data-gs-ticker" in t: pages.append(f); before[f] = t
        except Exception as e: print("[parts] publish heads", f.name, repr(e)[:160], flush=True)
    if not pages or not js.is_file(): return 0
    # one node start for all the pages, in batches (a ticker in a shared header is on every page: review 2026-11-22)
    for k in range(0, len(pages), 200):
        try: subprocess.run(["node", str(js), "css"] + [str(f) for f in pages[k:k + 200]], capture_output=True, timeout=60)
        except Exception as e: print("[parts] publish heads", repr(e)[:160], flush=True)
    n = 0
    for f in pages:
        try: n += f.read_text(errors="replace") != before[f]
        except Exception: pass
    return n


def _why(name, a, b):
    """One log line saying what made a page's copy the component's new look, so a surprise "Updated on every page" can be
    traced from the workspace log."""
    i = next((k for k in range(min(len(a), len(b))) if a[k] != b[k]), min(len(a), len(b)))
    print("[parts] %s took a page's look: was …%s… now …%s…" % (name, a[max(0, i - 60):i + 80], b[max(0, i - 60):i + 80]), flush=True)


def _gen(x):
    """A CMS list item the CMS wrote from its design (the element itself or anything inside one): the CMS rewrites it on every
    build, so it is never a copy to write into, adopt from or take as the main (bestwebdesigntools 2026-12-04: an item that
    claimed data-gs-main became the Tool card component, Free Faces Gallery's words and photo on every page)."""
    return x.has_attr("data-gs-generated") or x.find_parent(attrs={"data-gs-generated": True}) is not None


ADOPT = {"own": []}          # the last adopt's copies that became their own version (the save reply says so)


def main_from(el, part, site, page):
    """A copy on `page` taken as the main's design (components v2): links as at the site root, its own placement, marks and
    the classes only this page added on its root dropped — a gse- style class joins the main only when it is the main's
    own key; any other class on its root stays that page's own (a see-through header on home, a page's variant class)."""
    src = BeautifulSoup(_normal(el, site, page), "html.parser").find(True)
    # a component copy inside this main keeps its own changes there (marked against its own main), never reset by the build
    P = parts(site); K = _kinds(site)
    for nc in src.find_all(attrs={"data-gs-part": True}):
        nn = nc.get("data-gs-part")
        if nc.find_parent(attrs={"data-gs-part": True}) is not src or nn not in P or K.get(nn) == "button" or nc.has_attr("data-gs-own") or nc.has_attr("data-gs-fill"): continue
        inner = BeautifulSoup(P[nn], "html.parser").find(True)
        if inner is not None and not gscomp.marks(nc, inner)[0]: nc["data-gs-own"] = ""
    mine = gscomp.main_of(src)
    for g in mine.find_all(attrs={"data-gs-generated": True}): g.decompose()
    base = list(part.get("class") or []) if part is not None else []
    rk = mine.get("data-gs-id") or ""
    cls = base + ([("gse-" + rk)] if rk and "gse-" + rk in (mine.get("class") or []) and "gse-" + rk not in base else [])
    if cls: mine["class"] = cls
    elif mine.has_attr("class"): del mine["class"]
    gscomp.ensure_keys(mine)
    return mine


def _ok_name(site, name):
    """A component name the request may touch: a real component of this site (never a path)."""
    return isinstance(name, str) and NAME.fullmatch(name) is not None and name in parts(site)


def _write_part(site, name, el):
    (Path(site) / "parts").mkdir(exist_ok=True)
    (Path(site) / "parts" / (name + ".html")).write_text(str(el).strip() + "\n")


@_locked
def set_main(site, page, name, html):
    """The editor's Edit main sent the main's new markup (as it sits on `page`): it becomes the main, every copy follows
    with its own changes kept. → True when the main changed"""
    site = Path(site); page = Path(page); P = parts(site)
    if not _ok_name(site, name) or _kinds(site).get(name) == "button": return False
    el = BeautifulSoup(html or "", "html.parser").find(True)
    if el is None or not el.find(True) and len(el.get_text(strip=True)) < 3 and el.name not in ("img", "video", "svg", "iframe"): return False
    part = BeautifulSoup(P[name], "html.parser").find(True)
    mine = main_from(el, part, site, page)
    if str(mine) == str(part): return False
    _write_part(site, name, mine); return True


@_locked
def adopt(site, page, only=None):
    """The visual builder saved `page`: a part edited there becomes the part, then every page gets it. → names updated.
    only: just these pages get it now (the workspace server spreads it to the others after its answer, gsparts.Rest)."""
    site = Path(site); migrate(site); P = parts(site); page = Path(page)
    try: soup = BeautifulSoup(page.read_text(errors="ignore"), "html.parser")
    except Exception: return []
    done = []; K = _kinds(site); page_hit = False; ADOPT["own"] = []
    # every copy's own changes are marked first (against the main as it is), the main copy taken in last: a save that changes
    # the main copy and another copy of it on the same page keeps that copy's change
    for el in sorted(soup.find_all(attrs={"data-gs-part": True}), key=lambda x: x.has_attr(gscomp.MAIN)):
        name = el.get("data-gs-part")
        if name in P and K.get(name) == "button":
            if name in done or el.has_attr("data-gs-own") or el.has_attr("data-gs-fill"): continue
            if _gen(el): continue           # CMS copies are rewritten by the CMS on every build
            part = BeautifulSoup(P[name], "html.parser").find(True)
            if part is None or button_look(el, True) == button_look(part, True): continue    # only its words or link changed
            mine = BeautifulSoup(_normal(el, site, page), "html.parser").find(True)
            for t_ in [mine] + mine.find_all(True): _cms_shown(t_)                    # (the CMS's per-item hiding is not its look)
            _fill(mine, part)                                                         # the component keeps its own words/link
            if part.get("class") is not None: mine["class"] = part.get("class")
            elif mine.has_attr("class"): del mine["class"]
            if button_look(mine, True) == button_look(part, True): continue          # only this button's own class differed
            _motion_out(mine)                                                         # one page's delay isn't the look
            gscomp.drop_ties(mine)                                                    # a CMS list card's ties are its own
            _why(name, button_look(part, True), button_look(mine, True))
            (site / "parts" / (name + ".html")).write_text(str(mine).strip() + "\n"); done.append(name); continue
        if name not in P or name in done or el.has_attr("data-gs-own") or K.get(name) == "button": continue
        # a placeholder waiting to be filled (the editor's "Add to this page") or a copy that lost its content is never
        # taken as an edit of the component (Webloom test 2026-10-23: an empty placeholder emptied Pricing on every page)
        if el.has_attr("data-gs-fill") or not el.find(True) and len(el.get_text(strip=True)) < 3 and el.name not in ("img", "video", "svg", "iframe"): continue
        par_ = el.find_parent(attrs={"data-gs-part": True})
        if _gen(el) or (par_ is not None and not par_.has_attr("data-gs-own")): continue
        part = BeautifulSoup(P[name], "html.parser").find(True)
        if part is None: continue
        if not el.has_attr(gscomp.MAIN):
            # components v2: a copy is never the main. What differs from the main is this copy's own change (marked, so it
            # survives later main edits); a copy whose layers were added, removed or moved becomes its own version
            mine = BeautifulSoup(_normal(el, site, page), "html.parser").find(True)
            for g in mine.find_all(attrs={"data-gs-generated": True}): g.decompose()
            shape, ch = gscomp.marks(mine, part)
            if not shape:
                el["data-gs-own"] = ""; page_hit = True; ADOPT["own"].append(name)
                print("[parts] %s: a copy on %s has its own layout now (layers added, removed or moved)" % (name, page.name), flush=True)
            elif ch:
                new = gscomp.instance(P[name], mine); _shift(new, _depth(site, page)); _current(new, site, page)
                el.replace_with(new); page_hit = True
            continue
        # the main copy (data-gs-main): editing it is editing the main
        before = part
        # …but a real copy the customer trimmed is their edit (2026-11-11: "every time I make any AI request, my CTA is
        # resetting": he swapped the CTA's inbox mock-up for a picture, the copy fell under 30% of the old one, was never taken
        # in, and every AI turn's shared-parts step put the old CTA back): only a copy with almost nothing left is skipped
        bare = len(el.get_text(" ", strip=True)) < 40 and not el.find(["img", "picture", "video", "svg", "iframe", "canvas"])
        if before is not None and bare and len(el.get_text(" ", strip=True)) < 0.3 * len(before.get_text(" ", strip=True)) and len(el.find_all(True)) < 0.3 * len(before.find_all(True)): continue
        mine = main_from(el, part, site, page)
        pc_ = BeautifulSoup(_normal(part, site, site / "index.html"), "html.parser").find(True)
        for g in pc_.find_all(attrs={"data-gs-generated": True}): g.decompose()      # CMS items an old main still holds: not a change
        # (a component that is one text or one picture has nothing inside it and is still a real main: tester 2026-11-18,
        # "the Text component has no way to create variables" — its fields and edits were never written to the component)
        if str(mine) != str(pc_) and (mine.find(True) is not None or mine.get_text(strip=True) or mine.name in ("img", "video", "svg", "iframe")) \
                and _still(mine) != _still(pc_):   # not just animation timing
            _write_part(site, name, mine); done.append(name)
    if page_hit: page.write_text(str(soup))
    if done: build(site, only=only)
    return done


# ---------- the component library (2026-10-23): every shared part, browsed and edited in the builder ----------
# parts/_library.json keeps each component's name and kind; the part files are the components themselves, so anything the
# AI (or the customer) makes into a part is in the library at once.
LIB = "_library.json"
KINDS = ("header", "footer", "cta", "pricing", "reviews", "faq", "team", "stats", "logos", "features", "services", "contact",
         "gallery", "newsletter", "steps", "section")


def _lib(site):
    try: return json.loads((Path(site) / "parts" / LIB).read_text())
    except Exception: return {}


def _lib_save(site, d):
    (Path(site) / "parts").mkdir(exist_ok=True); (Path(site) / "parts" / LIB).write_text(json.dumps(d, indent=1))


def _guess_kind(name, html):
    t = (name + " " + html[:600]).lower()
    for k in KINDS[:-1]:
        if re.search(r"\b%s" % {"reviews": "(review|testimonial)", "faq": "(faq|question)", "stats": "(stat|number)", "logos": "(logo|client)"}.get(k, k), t): return k
    return "section"


def _label(name):
    return {"cta": "CTA band", "faq": "FAQ"}.get(name, name.replace("-", " ").capitalize())


# every page's components, remembered until the page changes (2026-11-15: "page switching is still taking time" —
# the builder reads the library on each page switch and it parsed all 114 pages of the Bilvo site every time, ~1 s)
_USES = {}
_TAG = re.compile(r"<[A-Za-z][^>]*?\sdata-gs-part\s*=\s*([\"'])([^\"']*)\1[^>]*>")


def _uses(f):
    """[(component name, own version?)] for each component copy on the page (a tag carrying data-gs-part)."""
    try: st = f.stat()
    except OSError: return []
    k = str(f); hit = _USES.get(k)
    if hit and hit[0] == (st.st_mtime_ns, st.st_size): return hit[1]
    t = f.read_text(errors="ignore")
    out = [(m.group(2), bool(re.search(r"\sdata-gs-own(?:[\s=>/]|$)", m.group(0))), bool(re.search(r"\sdata-gs-main(?:[\s=>/]|$)", m.group(0))))
           for m in _TAG.finditer(t)] if "data-gs-part" in t else []
    if len(_USES) > 4000: _USES.clear()
    _USES[k] = ((st.st_mtime_ns, st.st_size), out)
    return out


_USES_VER = None


def _uses_of(f):
    t = f.read_text(errors="ignore")
    return [[m.group(2), bool(re.search(r"\sdata-gs-own(?:[\s=>/]|$)", m.group(0))), bool(re.search(r"\sdata-gs-main(?:[\s=>/]|$)", m.group(0)))]
            for m in _TAG.finditer(t)] if "data-gs-part" in t else []


def uses_all(site, fl):
    """{rel: [(name, own?, main?)]} for these pages, each page read once per change and kept on disk too (gsscan): the
    component list after a workspace start reads no page (2026-12-04 cold reload)."""
    global _USES_VER
    import gsscan
    if _USES_VER is None: _USES_VER = "uses2:" + gsscan.fn_ver(_uses_of)
    return gsscan.memo(site, "uses", fl, _uses_of, _USES_VER)


def library(site):
    """Every component: name, label, kind, the pages using it and the pages with their own version."""
    site = Path(site); P = parts(site); meta = _lib(site); use = {n: [] for n in P}; own = {n: [] for n in P}
    mains = {}
    fl = pages(site); ux = uses_all(site, fl)
    for f in fl:
        rel = str(f.relative_to(site))
        for n, mine, mn in ux.get(f.relative_to(site).as_posix(), []):
            if n in P: (own if mine else use)[n].append(rel)
            if n in P and mn: mains.setdefault(n, rel)
    out = []
    for n in sorted(P, key=lambda x: (KINDS.index(x) if x in KINDS[:3] else 9, x)):
        m = meta.get(n) or {}
        out.append({"name": n, "label": m.get("label") or _label(n), "kind": m.get("kind") or _guess_kind(n, P[n]),
                    "pages": sorted(set(use[n])), "own": sorted(set(own[n])), "made": m.get("made"),
                    # components v2: the main's markup (the editor writes it into copies with their own changes kept),
                    # its properties and styles, and where its main copy is
                    "v": m.get("v", 1), "html": P[n], "props": m.get("props") or [], "variants": m.get("variants") or [],
                    "main": mains.get(n), "copies": len(use[n])})
    return out


def _slug(label, taken):
    b = re.sub(r"[^a-z0-9]+", "-", (label or "section").lower()).strip("-")[:30] or "section"
    n, i = b, 2
    while n in taken: n = "%s-%d" % (b, i); i += 1
    return n


MADE = {"changed": True}                          # make(): whether the page itself had to change (the editor reloads only then)


@_locked
def make(site, page, label="", name=None):
    """The editor marked a section of `page` data-gs-part="new" (Make component): it becomes a component, used right there,
    with a fresh name. The editor never guesses section numbers; the mark is the section. → name
    Fast path (2026-11-16: "it took almost 10 seconds … nothing should move"): the editor names it itself and keys
    its layers before its save (`name`); then nothing else is rebuilt and the page is written only if a key was missing."""
    site = Path(site); page = Path(page); soup = BeautifulSoup(page.read_text(errors="ignore"), "html.parser")
    want = str(name or "").strip()
    if want:
        if not re.fullmatch(r"[a-z0-9][a-z0-9-]{0,40}", want) or want == "new" or want in parts(site): raise ValueError("That name is taken. Try again.")
        el = soup.find(attrs={"data-gs-part": want})
    else: el = soup.find(attrs={"data-gs-part": "new"})
    if el is None: raise ValueError("no section marked")
    before = str(el)
    name = want or _slug(label or el.get("data-review") or el.get("data-section") or el.get("id") or " ".join(el.get("class") or [])[:30], set(parts(site)) | {"new"})
    el["data-gs-part"] = name
    if el.has_attr("data-gs-own"): del el["data-gs-own"]
    gscomp.ensure_keys(el)                        # components v2: every layer keyed, this copy is the main copy
    nested = el.find_parent(attrs={"data-gs-part": True}) is not None
    if not nested: el[gscomp.MAIN] = ""
    part = gscomp.main_of(BeautifulSoup(_normal(el, site, page), "html.parser").find(True))
    (site / "parts").mkdir(exist_ok=True); (site / "parts" / (name + ".html")).write_text(str(part).strip() + "\n")
    MADE["changed"] = not want or str(el) != before or nested
    if MADE["changed"]: page.write_text(str(soup))
    # an item inside a section (a card, a badge, a group: 2026-11-11 "make any element or layer, or group a component")
    # is an "element" component: added next to what is picked, never as a section of its own
    small = part.name not in ("section", "header", "footer", "nav", "main", "aside") and not part.has_attr("data-gs-section")
    meta = _lib(site); meta[name] = {"label": (label or "").strip()[:60] or _label(name), "kind": "element" if small else _guess_kind(name, str(part)), "made": str(page.relative_to(site)), "v": 2, "props": [], "variants": []}; _lib_save(site, meta)
    # made inside another component's main copy (nested, components v2): that main takes it in first
    if nested: adopt(site, page)
    if want and not nested: _USES.clear(); return name         # a new component has one copy (this one): nothing else to build
    build(site); return name


def detach(site, page, name):
    """This page gets its own version of the component (a copy it may change freely); shared updates skip it."""
    page = Path(page); soup = BeautifulSoup(page.read_text(errors="ignore"), "html.parser"); hit = False
    for el in soup.find_all(attrs={"data-gs-part": name}):
        el["data-gs-own"] = ""; hit = True
    if hit: page.write_text(str(soup))
    return hit


@_locked
def relink(site, page, name):
    """Back to the shared component on this page (its own version is replaced by the shared one)."""
    page = Path(page); soup = BeautifulSoup(page.read_text(errors="ignore"), "html.parser"); hit = False
    for el in soup.find_all(attrs={"data-gs-part": name}):
        if el.has_attr("data-gs-own"): del el["data-gs-own"]; hit = True
    if hit: page.write_text(str(soup)); build(site)
    elif soup.find(attrs={"data-gs-part": name}) is not None: build(site); return True    # already the shared one: brought up to date
    return hit


def rename(site, name, label):
    if not _ok_name(site, name): return False
    meta = _lib(site); m = meta.get(name) or {}; m["label"] = str(label or "").strip()[:60] or _label(name); meta[name] = m; _lib_save(site, meta); return True


def preview(site, name):
    """A page showing only the component, styled exactly like the site: the home page's head (stylesheets, fonts, theme) and
    the <html>/<body> attributes that carry a theme or dark mode. Served one folder down (/site/_gs-part/…), so <base>
    points back at the site root and every relative link (styles, images, fonts) resolves as on a real page."""
    site = Path(site); P = parts(site)
    if name not in P: return None
    home = site / "index.html"; head, hattr, battr = "", "", ""
    try:
        soup = BeautifulSoup(home.read_text(errors="ignore"), "html.parser")
        if soup.head:
            head = "".join(str(x) for x in soup.head.find_all(["link", "style", "meta"], recursive=False)
                           if x.name != "meta" or x.get("charset") or x.get("name") == "viewport")
        def attrs(el):
            if el is None: return ""
            return "".join(' %s="%s"' % (k, (" ".join(v) if isinstance(v, list) else str(v)).replace('"', "&quot;"))
                           for k, v in el.attrs.items() if k in ("class", "style", "lang", "dir") or k.startswith("data-"))
        hattr, battr = attrs(soup.find("html")), attrs(soup.body)
    except Exception: pass
    return ('<!doctype html><html%s><head><base href="../">%s<style>body{margin:0}</style></head><body%s>%s</body></html>'
            % (hattr, head, battr, P[name]))


# ---------- components v2 (2026-11-16): one main, copies with their own changes, properties, styles ----------
# Plan: an internal plan · engine: gscomp.py

SITE_KINDS = ("header", "footer", "cta")


def migrate(site, dry=False):
    """Bring a site's components to v2 once, with no visible change: every layer of each main gets a key and every copy
    the same key at the same place, old per-copy variables (data-gs-var) become properties, each copy's existing own
    values are marked as its own, and one copy becomes the main copy (home's header / footer / CTA, else the copy on the
    page the component was made on). A copy that doesn't line up with its main keeps its look as its own version.
    Pages and parts are backed up to .grayskills/parts-v1/ first. → report {"parts": [...], "own": [...], "pages": n}"""
    global _migrating
    site = Path(site); meta = _lib(site); P = parts(site)
    todo = [n for n in P if (meta.get(n) or {}).get("v") != 2]
    if not todo or getattr(_TL, "migrating", False): return {"parts": [], "own": [], "pages": 0}
    with _MIG_LOCK:                                   # two requests at once (two tabs opening pages): one moves the site over
        meta = _lib(site); P = parts(site); todo = [n for n in P if (meta.get(n) or {}).get("v") != 2]
        if not todo: return {"parts": [], "own": [], "pages": 0}
        return _migrate(site, dry, meta, P, todo)


def _migrate(site, dry, meta, P, todo):
    _TL.migrating = True
    try:
        K = _kinds(site); rep = {"parts": todo, "own": [], "pages": 0}
        if not dry:
            import shutil, time
            bk = site / ".grayskills" / "parts-v1" / time.strftime("%Y%m%d-%H%M%S")
            try:
                (bk / "parts").mkdir(parents=True, exist_ok=True)
                for f in (site / "parts").glob("*"):
                    if f.is_file(): shutil.copy2(f, bk / "parts" / f.name)
            except Exception as e: print("[parts v2] backup", repr(e)[:200], flush=True)
        mains = {}
        for n in todo:
            el = BeautifulSoup(P[n], "html.parser").find(True)
            if el is None: continue
            m = meta.get(n) or {}
            if K.get(n) != "button":
                gscomp.ensure_keys(el)
                used = set(); props = list(m.get("props") or [])
                for s in el.find_all(attrs={gscomp.OLDVAR: True}):          # old variables → properties (same key)
                    k = s.get(gscomp.OLDVAR); s[gscomp.PROP] = k
                    if not any(x.get("key") == k for x in props):
                        props.append({"key": k, "label": gscomp.label_for(s, used), "type": gscomp.prop_type(s)})
                m["props"] = props
            m.setdefault("variants", []); m["v"] = 2; meta[n] = m
            mains[n] = el
        home = site / "index.html"
        order = ([home] if home.is_file() else []) + [f for f in pages(site) if f != home]
        made = {n: (meta.get(n) or {}).get("made") for n in todo}
        has_main = {n: False for n in todo}; css_moves = []
        for f in order:
            try: txt = f.read_text(errors="ignore")
            except OSError: continue
            if "data-gs-part=" not in txt: continue
            soup = BeautifulSoup(txt, "html.parser"); hit = False
            for el in soup.find_all(attrs={"data-gs-part": True}):
                n = el.get("data-gs-part")
                if n not in mains or el.has_attr("data-gs-own") or el.has_attr("data-gs-fill"): continue
                if _gen(el): continue
                if el.has_attr(gscomp.MAIN): has_main[n] = True
                if K.get(n) == "button": continue
                if el.find_parent(attrs={"data-gs-part": True}) is not None: continue
                main = mains[n]
                # a style set on one copy's box before v2 (its class gse-<the component's key> on that copy only — a see-through
                # header on home) moves to that copy's own style, so the main's key class can be shared from now on
                rk = main.get("data-gs-id")
                if rk and "gse-" + rk in (el.get("class") or []) and "gse-" + rk not in (main.get("class") or []):
                    o = "o-" + gscomp.rid(); el["class"] = [c for c in el["class"] if c != "gse-" + rk]; el[gscomp.OID] = o
                    el["class"] = list(el["class"]) + ["gse-" + o]; css_moves.append((rk, o)); hit = True
                mine = BeautifulSoup(_normal(el, site, f), "html.parser").find(True)
                for s in mine.find_all(attrs={gscomp.OLDVAR: True}): s[gscomp.PROP] = s.get(gscomp.OLDVAR)
                # exactly what the old build would write (the main over the copy, keeping only its variables' values), then
                # those values marked as the copy's own: nothing anyone sees changes, and a part an AI just wrote still wins
                old = BeautifulSoup(str(main), "html.parser").find(True); old["data-gs-part"] = n
                if el.get("class"): old["class"] = list(old.get("class") or []) + [c for c in el["class"] if c not in (old.get("class") or [])]
                for a_, v_ in mine.attrs.items():
                    if gscomp.ROOT_OWN.match(a_) and a_ not in ("id", "style"): old[a_] = v_
                if mine.find(attrs={gscomp.OLDVAR: True}) is not None: _var_apply(old, _var_vals(mine))
                if not gscomp.keep_ties(old, mine): continue      # a CMS list's item design keeps its ties, or stays as it is
                gscomp.marks(old, main); mine = old
                new = gscomp.instance(str(main), mine)
                _shift(new, _depth(site, f)); _current(new, site, f)
                if str(new) != str(el): el.replace_with(new); el = new; hit = True
            if hit:
                rep["pages"] += 1
                if not dry:
                    f.write_text(str(soup)); out = str(soup)
                    if any(m in out for m in ("data-gs-ticker", "data-gs-slider", "data-gs-faq", 'data-gs-form="bilvo"')): _heads(f)
                    if "data-gs-collection" in out: _cms_refill(site, f)
        # the main copy: home's header / footer / CTA; else the first copy on the page it was made on, else the first copy
        for n in todo:
            if K.get(n) == "button" or has_main[n]: continue
            want = ["index.html"] if (n in SITE_KINDS or K.get(n) in SITE_KINDS) else [made.get(n)] if made.get(n) else []
            for f in [site / w for w in want if w] + order:
                if not f.is_file(): continue
                txt = f.read_text(errors="ignore")
                if 'data-gs-part="%s"' % n not in txt: continue
                soup = BeautifulSoup(txt, "html.parser")
                el = next((x for x in soup.find_all(attrs={"data-gs-part": n}) if not x.has_attr("data-gs-own") and not x.has_attr("data-gs-fill")
                           and not _gen(x) and x.find_parent(attrs={"data-gs-part": True}) is None
                           and x.find(attrs={gscomp.OV: True}) is None), None)          # (its box's own style is fine)   # a copy with own changes isn't the main
                if el is None: continue
                el[gscomp.MAIN] = ""
                if not dry: f.write_text(str(soup))
                break
        if not dry:
            if css_moves: _css_copy(site, css_moves)
            for n, el in mains.items():
                if K.get(n) != "button": _write_part(site, n, el)
            _lib_save(site, meta)
        return rep
    finally:
        _TL.migrating = False


def _css_copy(site, moves):
    """gs-edits.css: each (from id, to id) — the new own style starts as a copy of the old one (same look)."""
    import copy as cp, gsedits
    f = Path(site) / "gs-edits.css"
    if not f.is_file(): return
    try:
        edits, devs = gsedits.load(f.read_text(errors="replace"))
        hit = False
        for a, b in moves:
            if a in edits and b not in edits: edits[b] = cp.deepcopy(edits[a]); hit = True
        if hit: import gsital, gsautotext; f.write_text(gsedits.render(edits, devs, ital=gsital.on(site), auto=gsautotext.on(site, edits)))
    except Exception as e: print("[parts v2] style copy", repr(e)[:200], flush=True)


TURN = ".grayskills/parts-turn.json"


def turn_start(site, t0):
    """An AI turn begins (wsd.py): the mains as it found them, so every build in the turn (the AI's own `gsparts.py build`
    included) and the turn's end keep a copy it changed as that copy's own."""
    try:
        site = Path(site); (site / ".grayskills").mkdir(exist_ok=True)
        (site / TURN).write_text(json.dumps({"t0": float(t0), "mains": parts(site)}))
    except Exception as e: print("[parts v2] turn start", repr(e)[:200], flush=True)


def turn_end(site):
    try: (Path(site) / TURN).unlink()
    except OSError: pass


def _turn(site):
    """(mains0, t0) while an AI turn runs (a file older than 3 hours is a turn that never ended: ignored)."""
    try:
        d = json.loads((Path(site) / TURN).read_text())
        if time.time() - float(d["t0"]) > 3 * 3600: return None
        return d.get("mains") or {}, float(d["t0"]) - 1
    except Exception: return None


@_locked
def ai_marks(site, mains0, t0):
    """The AI changed files directly (an AI turn, wsd.py; also before any build in the turn): a copy it changed right on a
    page keeps that change as its own, compared with BOTH the main as the turn found it (mains0) and the main now — so a copy
    the AI left alone (or that a build already brought up to the new main) still follows the main. The main copy the AI
    changed becomes the main when the AI didn't change parts/<name>.html itself. A copy whose layers fit neither main becomes
    its own version. → [(page, name, "own"|"marked"|"main")]"""
    site = Path(site); P = parts(site); K = _kinds(site); out = []
    for f in pages(site):
        try:
            if f.stat().st_mtime < float(t0): continue
            txt = f.read_text(errors="ignore")
        except (OSError, ValueError): continue
        if "data-gs-part=" not in txt: continue
        soup = BeautifulSoup(txt, "html.parser"); hit = False
        for el in soup.find_all(attrs={"data-gs-part": True}):
            n = el.get("data-gs-part")
            if n not in P or K.get(n) == "button" or el.has_attr("data-gs-own") or el.has_attr("data-gs-fill"): continue
            par_ = el.find_parent(attrs={"data-gs-part": True})
            if _gen(el) or (par_ is not None and not par_.has_attr("data-gs-own")): continue
            old = BeautifulSoup(mains0.get(n) or P[n], "html.parser").find(True); new = BeautifulSoup(P[n], "html.parser").find(True)
            if old is None or new is None: continue
            if el.has_attr(gscomp.MAIN):
                # the main copy: its change is the main's, unless the AI changed the main file itself this turn (that wins)
                if (mains0.get(n) or P[n]) == P[n]:
                    mine = main_from(el, new, site, f)
                    if _still(mine) != _still(new): _write_part(site, n, mine); P[n] = str(mine).strip(); out.append((str(f.relative_to(site)), n, "main"))
                continue
            mine = BeautifulSoup(_normal(el, site, f), "html.parser").find(True)
            for g in mine.find_all(attrs={"data-gs-generated": True}): g.decompose()
            a_ = BeautifulSoup(str(mine), "html.parser").find(True); b_ = BeautifulSoup(str(mine), "html.parser").find(True)
            s1, _ = gscomp.marks(a_, old); s2, _ = gscomp.marks(b_, new)
            if not s1 and not s2:
                el["data-gs-own"] = ""; hit = True; out.append((str(f.relative_to(site)), n, "own")); continue
            la, lb, lm = gscomp.layers(a_), gscomp.layers(b_), gscomp.layers(mine)
            for i, (_, x) in enumerate(lm):
                ta = gscomp.toks(la[i][1]) if s1 else None; tb = gscomp.toks(lb[i][1]) if s2 else None
                own = (ta & tb) if (ta is not None and tb is not None) else (ta if ta is not None else tb)
                if s2 and lb[i][1].get("data-gs-id"): x["data-gs-id"] = lb[i][1]["data-gs-id"]
                elif s1 and la[i][1].get("data-gs-id"): x["data-gs-id"] = la[i][1]["data-gs-id"]
                gscomp.set_toks(x, own)
            for tw_a, tw in zip(a_.find_all(attrs={"data-gs-dvof": True}), mine.find_all(attrs={"data-gs-dvof": True})):
                gscomp.set_toks(tw, gscomp.toks(tw_a))
            nw = gscomp.instance(P[n], mine); _shift(nw, _depth(site, f)); _current(nw, site, f)
            if str(nw) != str(el): el.replace_with(nw); hit = True; out.append((str(f.relative_to(site)), n, "marked"))
        if hit: f.write_text(str(soup))
    return out


def _unlink_all(soup, name, keep):
    for el in soup.find_all(attrs={"data-gs-part": name}):
        if not keep: el.decompose(); continue
        for a in ("data-gs-part", "data-gs-own", "data-gs-fill", gscomp.MAIN, gscomp.VARIANT, gscomp.NK):
            if el.has_attr(a): del el[a]
        for x in el.find_all(attrs={gscomp.HIDE: True}): x.decompose()   # hidden in that copy: stays out of sight (gone)
        for x in [el] + el.find_all(True):
            for a in (gscomp.OV, gscomp.PROP, gscomp.OLDVAR):
                if x.has_attr(a): del x[a]


def delete(site, name, keep=True):
    """Delete a component. keep: its copies stay on their pages as normal layers (same look); else they are removed.
    → pages changed"""
    site = Path(site); changed = []
    if not _ok_name(site, name): raise ValueError("no such component")
    for f in pages(site):
        t = f.read_text(errors="ignore")
        if 'data-gs-part="%s"' % name not in t: continue
        soup = BeautifulSoup(t, "html.parser")
        _unlink_all(soup, name, keep)
        f.write_text(str(soup)); changed.append(str(f.relative_to(site)))
    # …and inside other components' mains (a card inside a section): never back on the next build as a broken copy
    for n, h in parts(site).items():
        if n == name or 'data-gs-part="%s"' % name not in h: continue
        ps = BeautifulSoup(h, "html.parser"); _unlink_all(ps, name, keep); _write_part(site, n, ps.find(True))
    pf = site / "parts" / (name + ".html")
    if pf.is_file(): pf.unlink()
    meta = _lib(site); meta.pop(name, None); _lib_save(site, meta)
    build(site)
    return changed


@_locked
def duplicate(site, name, label=""):
    """A new, separate component made from this one's main (its own name; layer keys made new). → (new name, {old id: new id})"""
    site = Path(site); P = parts(site)
    if not _ok_name(site, name): raise ValueError("no such component")
    meta = _lib(site); m = dict(meta.get(name) or {})
    lab = (label or "").strip()[:60] or ((m.get("label") or _label(name)) + " copy")
    new = _slug(lab, set(P) | {"new"})
    el = BeautifulSoup(P[name], "html.parser").find(True); ids = {}
    for _, n in gscomp.layers(el):
        i = n.get("data-gs-id")
        if i:
            j = gscomp.rid(); ids[i] = j; n["data-gs-id"] = j
            if n.get("class"): n["class"] = [("gse-" + j) if c == "gse-" + i else c for c in n["class"]]
    el["data-gs-part"] = new; _write_part(site, new, el)
    try:                                              # its styles come along (every layer's, every variant's)
        import gsedits
        f = site / "gs-edits.css"
        if f.is_file() and ids:
            edits, devs = gsedits.load(f.read_text(errors="replace")); add = {}
            for k, v in edits.items():
                if k in ids: add[ids[k]] = json.loads(json.dumps(v))
                m_ = re.match(r"^v__([a-z0-9-]{1,30})__(.+)$", k)
                if m_ and m_.group(2) in ids: add["v__%s__%s" % (m_.group(1), ids[m_.group(2)])] = json.loads(json.dumps(v))
            if add: import gsital, gsautotext; edits.update(add); f.write_text(gsedits.render(edits, devs, ital=gsital.on(site), auto=gsautotext.on(site, edits)))
    except Exception as e: print("[parts v2] duplicate styles", repr(e)[:200], flush=True)
    m.update({"label": lab, "made": None, "v": 2}); meta[new] = m; _lib_save(site, meta)
    return new, ids


@_locked
def set_meta(site, name, props=None, variants=None):
    """Save a component's properties / styles list. A style that is gone: its copies go back to Default."""
    site = Path(site); meta = _lib(site)
    if not _ok_name(site, name): raise ValueError("no such component")
    m = meta.get(name) or {}
    if props is not None:
        clean = []
        for x in props if isinstance(props, list) else []:
            if not isinstance(x, dict) or not re.fullmatch(r"[a-z0-9_-]{1,40}", str(x.get("key") or ""), re.I): continue
            ty = x.get("type") if x.get("type") in ("text", "image", "link", "toggle", "style") else "text"
            # a value property (2026-11-16: colours, border, padding, visibility…): its layer's key + the CSS it sets
            css = [c for c in (x.get("css") or []) if isinstance(c, str) and re.fullmatch(r"-?[a-z][a-z-]{1,40}", c)][:12] if isinstance(x.get("css"), list) else []
            if ty == "style" and (not css or not x.get("layer")): continue
            clean.append({"key": str(x["key"]), "label": str(x.get("label") or "Property")[:40], "type": ty,
                          **({"layer": str(x["layer"])[:80]} if x.get("layer") else {}),
                          **({"css": css, "what": str(x.get("what") or "")[:30]} if ty == "style" else {}),
                          **({"by": "layer"} if x.get("by") == "layer" and ty == "toggle" and x.get("layer") else {})})
        m["props"] = clean
    gone = []
    if variants is not None:
        old = {v.get("id") for v in (m.get("variants") or [])}
        clean = []
        for v in variants if isinstance(variants, list) else []:
            if not isinstance(v, dict) or not re.fullmatch(r"[a-z0-9-]{1,30}", str(v.get("id") or "")) or v.get("id") == "default": continue
            if any(c["id"] == v["id"] for c in clean): continue
            clean.append({"id": v["id"], "label": str(v.get("label") or v["id"])[:40]})
        gone = sorted(old - {v["id"] for v in clean})
        m["variants"] = clean
    meta[name] = m; _lib_save(site, meta)
    if gone:
        for f in pages(site):
            t = f.read_text(errors="ignore")
            if 'data-gs-part="%s"' % name not in t or "data-gs-variant" not in t: continue
            soup = BeautifulSoup(t, "html.parser"); hit = False
            for el in soup.find_all(attrs={"data-gs-part": name, gscomp.VARIANT: True}):
                if el.get(gscomp.VARIANT) in gone: del el[gscomp.VARIANT]; hit = True
            if hit: f.write_text(str(soup))
    return m


@_locked
def main_copy(site, page, name, nth=0):
    """The nth copy of `name` on `page` becomes the main copy (any other main copy of it on the site becomes a copy)."""
    site = Path(site); page = Path(page); hit = None
    if not _ok_name(site, name): raise ValueError("no such component")
    for f in pages(site):
        t = f.read_text(errors="ignore")
        if 'data-gs-part="%s"' % name not in t: continue
        soup = BeautifulSoup(t, "html.parser"); ch = False
        cs = [x for x in soup.find_all(attrs={"data-gs-part": name}) if not x.has_attr("data-gs-own") and x.find_parent(attrs={"data-gs-part": True}) is None
              and not _gen(x) and x.find_parent("template") is None]
        for i, el in enumerate(cs):
            want = f.resolve() == page.resolve() and i == nth
            if want and not el.has_attr(gscomp.MAIN): el[gscomp.MAIN] = ""; ch = True
            if want: hit = el
            elif el.has_attr(gscomp.MAIN): del el[gscomp.MAIN]; ch = True
        if ch: f.write_text(str(soup))
    return hit is not None


def downgrade(site):
    """Before an older workspace (no components v2) opens this site: every copy with its own changes becomes its own
    version, so the older build can't write the main over them. → copies changed"""
    site = Path(site); n = 0
    for f in pages(site):
        t = f.read_text(errors="ignore")
        if "data-gs-ov" not in t: continue
        soup = BeautifulSoup(t, "html.parser"); hit = False
        for el in soup.find_all(attrs={"data-gs-part": True}):
            if el.has_attr("data-gs-own"): continue
            if el.get(gscomp.OV) or el.find(attrs={gscomp.OV: True}) is not None: el["data-gs-own"] = ""; hit = True; n += 1
        if hit: f.write_text(str(soup))
    return n


def _sig(el):
    """What makes two copies of a repeated piece 'the same': its markup without the current-page marks, the page's own
    class on the root, and whitespace."""
    s = BeautifulSoup(str(el), "html.parser").find(True)
    if s.has_attr("class"): del s["class"]
    for a in s.find_all("a"):
        if a.get("aria-current"): del a["aria-current"]
    for t in [s] + s.find_all(True):            # links as at the site root, whatever folder the page is in
        for at in URL_ATTRS:
            if isinstance(t.get(at), str): t[at] = re.sub(r"(^|,\s*)(\.\./)+", r"\1", t[at])
    return re.sub(r"\s+", " ", str(s)).strip()


def _top(body, tag):
    return next((x for x in body.find_all(tag) if not x.find_parent(["article", "section", "main", "aside"])), None)


def _ctas(body):
    return [x for x in body.find_all(["section", "aside", "div"]) if re.search(r"(^|[\s_-])cta([\s_-]|$)", " ".join(x.get("class") or []) + " " + (x.get("id") or ""))
            and not x.find_parent(attrs={"data-gs-part": True}) and not x.find_parent(["section", "aside"])]


def auto(site):
    """Make the shared parts automatically (2026-10-23: "a strong building system so that it always works"): on a site
    of 2+ pages, a header, footer or CTA band that repeats without being a part becomes one, taken from the home page (else
    the first page that has it), marked on every page that has that piece, and every page is rebuilt from it. Pages that
    don't have a CTA band never get one. → {"made": [names], "build": build()}"""
    site = Path(site); ps = pages(site)
    if len(ps) < 2: return {"made": buttons(site), "build": build(site)}
    home = site / "index.html"; order = ([home] if home in ps else []) + [f for f in ps if f != home]
    soups = {}
    for f in order:
        try: soups[f] = BeautifulSoup(f.read_text(errors="ignore"), "html.parser")
        except Exception: pass
    have = parts(site); made = []; touched = set()
    for kind in ("header", "footer", "cta"):
        found = {}
        for f, soup in soups.items():
            body = soup.body or soup
            el = (_ctas(body)[-1:] or [None])[0] if kind == "cta" else _top(body, kind)
            if kind == "cta" and el is None: el = next((x for x in body.find_all(attrs={"data-gs-part": "cta"})), None)
            if el is not None and el.has_attr("data-gs-own"): continue    # the page chose its own version
            if el is not None: found[f] = el
        if len(found) < 2: continue
        if kind not in have:
            src_page, src = next(iter(found.items()))
            part = BeautifulSoup(_normal(src, site, src_page), "html.parser").find(True)
            part["data-gs-part"] = kind
            (site / "parts").mkdir(exist_ok=True); (site / "parts" / (kind + ".html")).write_text(str(part).strip() + "\n")
            made.append(kind)
        for f, el in found.items():
            if el.get("data-gs-part") != kind: el["data-gs-part"] = kind; touched.add(f)
    for f in touched: f.write_text(str(soups[f]))
    made += buttons(site)                          # then every button style becomes a component (2026-10-28)
    return {"made": made, "build": build(site)}


BTN_LABELS = ["Primary button", "Secondary button", "Tertiary button"]


def buttons(site, cap=12):
    """Every button style on the site becomes a component (most used first: Primary button, Secondary button, …); each
    button uses its style's component. Buttons inside the header / footer / CTA parts are marked in those parts too.
    → names made"""
    site = Path(site); P = parts(site); meta = _lib(site); K = _kinds(site)
    files = [f for f in pages(site)] + [site / "parts" / (n + ".html") for n in P if K.get(n) != "button"]
    soups = {}
    for f in files:
        try: soups[f] = BeautifulSoup(f.read_text(errors="ignore"), "html.parser")
        except Exception: pass
    have = {button_look(BeautifulSoup(P[n], "html.parser").find(True)): n for n in P if K.get(n) == "button" and BeautifulSoup(P[n], "html.parser").find(True) is not None}
    groups = {}; boxy = boxy_classes(site)
    for f, soup in soups.items():
        for el in soup.find_all(["a", "button"]):
            if el.has_attr("data-gs-part") or el.find_parent(attrs={"data-gs-own": True}) or not is_button(el, boxy): continue
            groups.setdefault(button_look(el), []).append((f, el))
    order = sorted(groups, key=lambda k: -len(groups[k]))[:cap]
    made, touched, taken = [], set(), set(P) | {"new"}
    for rank, look in enumerate(order):
        name = have.get(look)
        if not name:
            # numbered after the button components already there (a later batch of pages never makes "Button 4-2")
            k = sum(1 for n in P if K.get(n) == "button") + len(made)
            label = BTN_LABELS[k] if k < len(BTN_LABELS) else "Button %d" % (k + 1)
            name = _slug(label.replace(" button", "") + " button" if k < len(BTN_LABELS) else label, taken); taken.add(name)
            f0, el0 = groups[look][0]
            is_part = f0.parent.name == "parts"
            part = BeautifulSoup(_normal(el0, site, site / "index.html" if is_part else f0), "html.parser").find(True)
            for a in ("id", "aria-current"):
                if part.has_attr(a): del part[a]
            part["data-gs-part"] = name
            (site / "parts").mkdir(exist_ok=True); (site / "parts" / (name + ".html")).write_text(str(part).strip() + "\n")
            meta[name] = {"label": label, "kind": "button", "made": str(f0.relative_to(site))}; made.append(name)
        for f, el in groups[look]:
            el["data-gs-part"] = name; touched.add(f)
    for f in touched: f.write_text(str(soups[f]).strip() + ("\n" if f.parent.name == "parts" else ""))
    if made: _lib_save(site, meta)
    return made


def check(site):
    """Must-fix lines: a page asks for a part that doesn't exist; a header, footer or CTA band repeats across pages
    without being one shared part (or differs between pages)."""
    site = Path(site); P = parts(site); probs = []; ps = pages(site)
    found = {"header": [], "footer": [], "cta": []}
    for f in ps:
        try: soup = BeautifulSoup(f.read_text(errors="ignore"), "html.parser")
        except Exception: continue
        rel = str(f.relative_to(site))
        for el in soup.find_all(attrs={"data-gs-part": True}):
            if el.get("data-gs-part") not in P and not el.has_attr("data-gs-own"): probs.append("%s: shared part \"%s\" has no parts/%s.html" % (rel, el.get("data-gs-part"), el.get("data-gs-part")))
        body = soup.body or soup
        hd = next((x for x in body.find_all("header") if not x.find_parent(["article", "section", "main"])), None)
        ft = next((x for x in body.find_all("footer") if not x.find_parent(["article", "section", "main"])), None)
        cta = [x for x in body.find_all(["section", "aside", "div"]) if re.search(r"(^|[\s_-])cta([\s_-]|$)", " ".join(x.get("class") or []) + " " + (x.get("id") or ""))
               and not x.find_parent(attrs={"data-gs-part": True}) and not x.find_parent(["section", "aside"])]
        if hd is not None and not hd.has_attr("data-gs-own"): found["header"].append((rel, hd))
        if ft is not None and not ft.has_attr("data-gs-own"): found["footer"].append((rel, ft))
        for x in cta:
            if not x.has_attr("data-gs-own"): found["cta"].append((rel, x))
    for kind, rows in found.items():
        if len({r for r, _ in rows}) < 2: continue
        loose = sorted({r for r, el in rows if not el.has_attr("data-gs-part")})
        if loose:
            probs.append("%s: the %s repeats on %d pages but isn't one shared part. Make it parts/%s.html and mark each copy data-gs-part=\"%s\""
                         % (", ".join(loose[:4]) + ("…" if len(loose) > 4 else ""), "CTA band" if kind == "cta" else kind, len({r for r, _ in rows}), kind, kind))
        elif len({_sig(el) for _, el in rows}) > 1:
            probs.append("the %s differs between pages: run gsparts.py build so every page uses parts/%s.html" % ("CTA band" if kind == "cta" else kind, kind))
    return probs


if __name__ == "__main__":
    if len(sys.argv) < 3 or sys.argv[1] not in ("build", "auto", "check", "list", "migrate", "downgrade"): sys.exit(__doc__)
    s = Path(sys.argv[2]).resolve()
    if sys.argv[1] == "build": print(json.dumps(build(s)))
    elif sys.argv[1] == "auto": print(json.dumps(auto(s)))
    elif sys.argv[1] == "list": print(json.dumps(library(s), indent=1))
    elif sys.argv[1] == "migrate": print(json.dumps(migrate(s, dry="--dry" in sys.argv), indent=1))
    elif sys.argv[1] == "downgrade": print(downgrade(s))
    else:
        p = check(s); print("\n".join(p) or "ALL OK"); sys.exit(1 if p else 0)
