"""Try another look (2026-10-28): a section swapped, in place, to another layout version of the same kind from the
site's own design library (the skill's pages/*.html + pages/variants.html, or sections/), filled with the customer's own
words and photos. No AI, nothing lost: every look tried (and the customer's original, and the AI's new looks) is kept in
.grayskills/looks/<page>--<section>.json, and the builder's "See all looks" panel puts any of them back.

The builder does the swap itself (one normal save, so Ctrl/Cmd+Z undoes it); this module only prepares the filled HTML,
copies the CSS rules and files that version needs into the site (assets/gs-looks.css, assets/gs-looks/), and counts the
"Design a new look with AI" requests (3 per section per site, counted here, not in the browser).

Section kinds use the build engine's own matching (library_catalog / _lib_key / lib_kind / section_kind copied from
grayskiller/runner/gs.py, 2026-10-28: never imported across trees)."""
import copy, hashlib, json, os, re, shutil, time
from pathlib import Path

H = Path.home()
AI_MAX = 3                      # AI new looks per section per site (2026-10-28)
MAX_ITEMS = 40                  # looks kept per section
MAX_HTML = 400 * 1024
CSS_FILE = "assets/gs-looks.css"
ASSET_DIR = "assets/gs-looks"
FRAME = re.compile(r"hero|header|footer|nav", re.I)          # kinds never offered here (for now)


# ---------------------------------------------------------------- copied from grayskiller/runner/gs.py (2026-10-28)
LIB_PAGE_SKIP = re.compile(r"^(_|404|style-guide|mockups|illustrations|draft|terms|privacy)|detail|article|post", re.I)
_LIB_NOISE = {"section", "wrap", "variant", "band", "container", "v-item", "inner", "page", "block", "dark", "light"}
_DIRECTIONS = ("price", "process", "proof", "team", "faq", "area", "services", "story", "cta")    # RULES.json new_sections.directions


def _lib_key(attrs, n):
    for a in ("id", "data-variant", "data-review", "data-gs-section", "aria-labelledby"):
        m = re.search(r'\b%s="([^"]+)"' % a, attrs)
        if m and m.group(1).strip():
            v = m.group(1).strip().lower()
            if a == "data-variant": v = re.split(r"\s*[·|:]\s*", v)[0].strip()
            if a == "aria-labelledby": v = re.sub(r"[-_]?(title|heading|h2|head)$", "", v)
            v = re.sub(r"[^a-z0-9]+", "-", v).strip("-")
            if v: return v
    m = re.search(r'\bclass="([^"]+)"', attrs)
    for c in (m.group(1).split() if m else []):
        c = c.lower()
        if c not in _LIB_NOISE and not c.startswith(("v-", "is-", "has-", "js-", "u-", "t-")): return c
    return "s%d" % n


def lib_kind(key, variants=False):
    """proof-a / proof-2 / cta-a1 → proof / cta; on a variants page the first word is the type (proof-quote → proof); a
    family name (reviews, testimonials → proof; pricing → price) joins versions across pages (section_kind)."""
    k = re.sub(r"[-_](?:[a-z]|\d+|[a-z]\d|mirror|alt)$", "", key or "") or key
    if variants: k = re.split(r"[-_]", k)[0] or k
    fam = section_kind(k.replace("-", " "))
    return fam if fam != "default" else k


def _lib_files(root, files=None):
    root = Path(root)
    if files is not None: return [Path(f) for f in files]
    return [f for d in ("pages", "sections") for f in (sorted((root / d).glob("*.html")) if (root / d).is_dir() else [])]


def library_catalog(root, files=None):
    """{ref: kind} for every section of this style's library: pages/*.html (+ sections/*.html) — the demo pages and the
    variants page — or the given files (a template's own .grayskills/variants.html). ref = <page>#<key> (key = id,
    data-variant, data-review, aria-labelledby, a class, or s<N>)."""
    root = Path(root)
    out = {}
    if True:
        for f in _lib_files(root, files):
            if LIB_PAGE_SKIP.match(f.stem): continue
            try: t = f.read_text(errors="ignore")
            except Exception: continue
            n = 0
            for m in re.finditer(r"<section\b([^>]*)>", t, re.I):
                n += 1; k = _lib_key(m.group(1), n); ref = "%s#%s" % (f.stem.lower(), k); i = 2
                while ref in out: ref = "%s#%s-%d" % (f.stem.lower(), k, i); i += 1
                out[ref] = lib_kind(k, f.stem.lower() == "variants")
    return out


def _kind_hit(name, words_):
    n = " " + re.sub(r"[^a-z0-9 ]+", " ", (name or "").lower()) + " "
    return next((w for w in words_ if " " + w + " " in n or (" " + w) in n), None)


def section_kind(name):
    """The direction family of a section name — 'default' when none fits."""
    alias = {"price": ["price", "pricing", "prices", "cost", "rates", "menu", "tags", "quote"], "process": ["process", "how it works", "steps", "turnaround", "timeline", "hours", "48", "day"],
             "proof": ["proof", "results", "reviews", "testimonial", "numbers", "stats", "rating", "trust"], "team": ["team", "people", "crew", "staff", "founder", "mechanic"],
             "faq": ["faq", "questions", "answers", "asked"], "area": ["area", "local", "where", "visit", "find us", "location", "map", "neighbourhood", "neighborhood"],
             "services": ["services", "service", "repairs", "what we do", "offer", "bikes", "products", "shop"], "story": ["story", "about", "why", "promise", "guarantee", "talk"],
             "cta": ["cta", "book", "contact", "call", "get started"]}
    for k, ws in alias.items():
        if k in _DIRECTIONS and _kind_hit(name, ws): return k
    return "default"
# ---------------------------------------------------------------- end of the copy


# ---------------------------------------------------------------- the site's design library
def skill_name(p, s=None):
    s = s or {}
    for f, k in ((p / ".grayskills" / "skill.json", "name"), (None, "skill"), (p / ".grayskills" / "template.json", "skill")):
        try: v = (json.loads(f.read_text()) if f else s).get(k)
        except Exception: v = None
        if isinstance(v, str) and re.fullmatch(r"[a-z0-9][a-z0-9_-]{0,40}", v): return v
    return ""


def skill_dir(name):
    if not name: return None
    for base in (H / ".claude" / "skills", H / ".codex" / "skills"):
        d = base / name
        if d.is_dir() and ((d / "pages").is_dir() or (d / "sections").is_dir()): return d
    return None


def _soup(t):
    from bs4 import BeautifulSoup
    return BeautifulSoup(t, "html.parser")


def _cls(el): return [c for c in (el.get("class") or []) if c]


def _attrs_str(el):
    return " ".join('%s="%s"' % (k, " ".join(v) if isinstance(v, list) else v) for k, v in el.attrs.items())


def _skeleton(el):
    """The layout without its words: every element's tag and classes, in order (two looks the same = one look)."""
    from bs4 import Tag
    parts = [el.name + "." + ".".join(sorted(_cls(el)))]
    parts += [x.name + "." + ".".join(sorted(_cls(x))) for x in el.descendants if isinstance(x, Tag) and x.name not in ("svg", "path", "g", "use", "circle", "rect", "line", "polyline", "polygon")]
    return hashlib.md5("|".join(parts).encode()).hexdigest()[:16]


def _root_of(sec):
    """A variants-page item without its library label; the one real section inside it stands for it."""
    from bs4 import Comment
    c = copy.copy(sec)
    for x in c.find_all(string=lambda s: isinstance(s, Comment)): x.extract()
    for x in c.find_all(class_="v-label"): x.decompose()
    for x in c.find_all(["script", "template", "noscript"]): x.decompose()
    if "v-item" in _cls(c):
        inner = [s for s in c.find_all("section") if s.find_parent("section") is c]
        if len(inner) == 1: c = inner[0]; c.extract()
        else:
            c["class"] = [x for x in _cls(c) if x != "v-item"] or ["sec"]
            for a in ("id", "aria-label"):
                if c.has_attr(a): del c[a]
    for x in [c] + c.find_all(True):
        for a in ("data-variant", "data-visual-why", "data-hero-recipe", "data-hero-variant"):
            if x.has_attr(a): del x[a]
    return c


_CACHE = {}


def versions(root, files=None):
    """Every library section of the style: [{ref, kind, page, label, html, skel, links}], the variants page first.
    files: only these pages (inside root), e.g. a template's own .grayskills/variants.html."""
    root = Path(root)
    files = _lib_files(root, files)
    stamp = tuple((str(f), f.stat().st_mtime) for f in files)
    hit = _CACHE.get(str(root))
    if hit and hit[0] == stamp: return hit[1]
    cat = library_catalog(root, files)
    out, seen = [], {}
    for f in files:
        if LIB_PAGE_SKIP.match(f.stem) or re.search(r"detail|article|post", f.stem, re.I): continue
        try: soup = _soup(f.read_text(errors="ignore"))
        except Exception: continue
        links = [l.get("href") for l in soup.find_all("link") if "stylesheet" in (l.get("rel") or []) and l.get("href")]
        for n, sec in enumerate(soup.find_all("section"), 1):
            k = _lib_key(_attrs_str(sec), n); ref = "%s#%s" % (f.stem.lower(), k); i = 2
            while ref in seen: ref = "%s#%s-%d" % (f.stem.lower(), k, i); i += 1
            seen[ref] = 1
            if ref not in cat or sec.find_parent("section"): continue        # a section inside another stands with it
            kind = cat[ref]
            r = _root_of(sec)
            if not r.get_text(strip=True): continue
            v = sec.get("data-variant") or ""
            label = re.split(r"\s*·\s*", v)[0].strip() if v else "From the %s page" % (f.stem.replace("-", " ") if f.stem != "index" else "home")
            out.append({"ref": ref, "kind": kind, "page": str(f.relative_to(root)), "label": label[:60], "html": str(r),
                        "skel": _skeleton(r), "links": links, "classes": _cls(r)})
    out.sort(key=lambda x: (not x["page"].endswith("variants.html"), x["page"].startswith("sections/")))
    _CACHE[str(root)] = (stamp, out)
    return out


# ---------------------------------------------------------------- what kind of section the customer's is
def kind_of(sec, vers):
    """The section's kind, matched like the build engine names library versions: its data-review, data-gs-section, id,
    aria-labelledby or classes through lib_kind / section_kind; then a library section dressed in the same root class;
    then what its heading says. '' when nothing in the library fits."""
    kinds = {v["kind"] for v in vers}
    cands = []
    for a in ("data-review", "data-gs-section", "id", "aria-labelledby"):
        v = sec.get(a)
        if isinstance(v, str) and v.strip():
            v = v.strip().lower()
            if a == "aria-labelledby": v = re.sub(r"[-_]?(title|heading|h2|head)$", "", v)
            cands.append(v)
    cands += [c.lower() for c in _cls(sec) if c.lower() not in _LIB_NOISE and not c.lower().startswith(("v-", "is-", "has-", "js-", "u-", "t-"))]
    for v in cands:
        key = re.sub(r"[^a-z0-9]+", "-", v).strip("-")
        for k in (lib_kind(key), section_kind(v.replace("-", " "))):
            if k in kinds: return k
    owners = {}
    for v in vers:
        for c in v["classes"]: owners.setdefault(c, set()).add(v["kind"])
    for c in _cls(sec):
        if c not in _LIB_NOISE and len(owners.get(c, ())) == 1: return next(iter(owners[c]))
    h = sec.find(re.compile(r"^h[1-3]$"))
    k = section_kind(h.get_text(" ", strip=True)) if h else "default"
    return k if k in kinds else ""


def is_frame(sec, kind):
    return bool(FRAME.search(kind or "")) or sec.name in ("header", "footer", "nav") or sec.has_attr("data-hero-variant") \
        or bool(sec.find("h1")) or sec.get("data-gs-part") in ("header", "footer")


# ---------------------------------------------------------------- filling a version with the customer's words and photos
TEXT_BLOCK = {"h1", "h2", "h3", "h4", "h5", "h6", "p", "li", "blockquote", "figcaption", "dt", "dd", "td", "th", "label", "legend", "summary", "caption"}
TEXT_INLINE = {"a", "button", "span", "small", "strong", "em", "b", "i", "time", "cite", "q", "mark"}
BLOCKS = ["div", "section", "ul", "ol", "table", "article", "header", "footer", "nav", "main", "aside", "form", "p",
          "h1", "h2", "h3", "h4", "h5", "h6", "li", "blockquote", "figure"]
SKIP_TAGS = ["script", "style", "noscript", "template", "svg", "math", "code", "pre", "head", "title", "select", "option", "textarea"]
FALLBACK = {"T": ["Q", "I", "L"], "Q": ["T"], "I": ["T", "L"], "E": ["L", "T"], "L": ["E"], "H": [], "A": []}


def _nodes(el):
    from bs4 import NavigableString, Comment
    return [x for x in el.descendants if isinstance(x, NavigableString) and not isinstance(x, Comment) and x.strip()
            and not any(getattr(q, "name", None) in SKIP_TAGS for q in x.parents if q is not el and q is not None)]


def _glyph(t): return not re.search(r"[^\W_]", t)          # "+", "·", "→", "★": a piece that stays as it is


class Slot:
    def __init__(self, el, kind, text):
        self.el, self.kind, self.text, self.done = el, kind, text, False


def _skipped(el, root):
    for q in [el] + list(el.parents):
        if q is None or q is root.parent: break
        if q.name in SKIP_TAGS or q.name == "form" or q.get("aria-hidden") == "true": return True
    return False


def _slots(root):
    """The text spots of a section in page order (templates/build_templates.py mark_slots' rule: the outermost text block,
    an inline piece standing alone, or an element holding its own text), each with a kind for pairing:
    E eyebrow · H heading · T text · Q quote · I list item · L short label · A button / link."""
    out, taken = [], set()
    for el in root.find_all(True):
        if any(id(q) in taken for q in el.parents): continue
        if _skipped(el, root): continue
        block = el.name in TEXT_BLOCK
        lone = el.name in TEXT_INLINE and not el.find_parent(list(TEXT_BLOCK))
        direct = not block and not lone and any(isinstance(c, str) and re.search(r"[^\W_]", c) for c in el.children if not getattr(c, "name", None))
        if not (block or lone or direct): continue
        if el.find(BLOCKS): continue
        text = " ".join(str(s).strip() for s in _nodes(el))
        if not re.search(r"[^\W_]", text): continue
        taken.add(id(el))
        out.append(Slot(el, _kind(el, text), text))
    # a short line before the first heading of its block is its eyebrow
    return out


def _kind(el, text):
    n, cls, words = el.name, " ".join(_cls(el)).lower(), len(text.split())
    if re.fullmatch(r"h[1-6]", n): return "H"
    a = el if n in ("a", "button") else None
    if not a:
        inner = el.find(["a", "button"])
        if inner and inner.get_text(" ", strip=True) == el.get_text(" ", strip=True): a = inner
    if a: return "A"
    if n == "blockquote" or el.find_parent("blockquote") or "quote" in cls: return "Q"
    if re.search(r"eyebrow|kicker|overline|pretitle|pre-title|chip|badge|tag\b|label", cls) and words <= 8: return "E"
    if n == "li": return "I"
    if words <= 4 and n in ("span", "small", "dt", "th", "time", "label", "strong", "b", "em", "i", "cite"): return "L"
    return "T"


def _eyebrows(slots):
    """A short text line that comes before the first heading of its block reads as the eyebrow."""
    seen_h = False
    for s in slots:
        if s.kind == "H": seen_h = True
        elif not seen_h and s.kind in ("T", "L") and len(s.text.split()) <= 7: s.kind = "E"


def _photos(root):
    out = []
    for im in root.find_all("img"):
        src = im.get("src") or ""; cls = " ".join(_cls(im)).lower()
        w = int(re.sub(r"\D", "", str(im.get("width") or "0")) or 0)
        if (w and w < 64) or src.lower().endswith(".svg") or im.get("aria-hidden") == "true" or re.search(r"doodle|icon|logo|squiggle|ornament|deco|sticker", cls + " " + src.lower()):
            continue
        if any(q.get("aria-hidden") == "true" for q in im.parents if hasattr(q, "get") and q is not root.parent): continue
        out.append(im)
    return out


def _items(root, slots):
    """The repeated cards / rows / list items of a section: the biggest group of alike siblings (same tag and first class)
    that each hold words. [] when it has none."""
    from bs4 import Tag
    holder = {id(s.el): s for s in slots}
    def count(el): return sum(1 for x in [el] + el.find_all(True) if id(x) in holder)
    best = (0, [])
    for par in [root] + root.find_all(True):
        if par.name in SKIP_TAGS: continue
        groups = {}
        for c in par.children:
            if isinstance(c, Tag): groups.setdefault((c.name, (_cls(c) or [""])[0]), []).append(c)
        for mem in groups.values():
            if len(mem) < 2: continue
            n = [count(m) for m in mem]
            if sum(1 for x in n if x) < 2: continue
            if sum(n) > best[0]: best = (sum(n), mem)
    return best[1]


def _inside(el, box): return el is box or any(q is box for q in el.parents)


def _pair(vs, cs):
    """Version spots ← the customer's spots: same kind in order, then close kinds (a quote takes a paragraph…)."""
    used = set()
    for v in vs:
        c = next((c for c in cs if id(c) not in used and c.kind == v.kind), None)
        if c: used.add(id(c)); _put(v, c)
    for v in vs:
        if v.done: continue
        c = next((c for k in FALLBACK.get(v.kind, []) for c in cs if id(c) not in used and c.kind == k), None)
        if c: used.add(id(c)); _put(v, c)


def _put(v, c):
    """The customer's words go into the version's own text pieces (its icons, arrows and spans stay); a link keeps the
    customer's address."""
    vn = _nodes(v.el); words = [n for n in vn if not _glyph(str(n))]
    cparts = [re.sub(r"\s+", " ", str(n)).strip() for n in _nodes(c.el) if not _glyph(str(n))]
    if not words: v.el.append(" ".join(cparts))
    elif len(cparts) == len(words) and len(words) > 1: pairs = list(zip(words, cparts))
    else: pairs = [(words[0], " ".join(cparts))] + [(n, "") for n in words[1:]]
    for node, t in (pairs if words else []):
        o = str(node); lead = o[:len(o) - len(o.lstrip())]; trail = o[len(o.rstrip()):]
        node.replace_with(lead + t + trail if t else "")
    va = v.el if v.el.name == "a" else v.el.find("a")
    ca = c.el if c.el.name == "a" else c.el.find("a") or c.el.find_parent("a")
    if va is not None and ca is not None and ca.get("href"):
        va["href"] = ca["href"]
        for a in ("target", "rel"):
            if ca.get(a): va[a] = ca[a]
            elif va.has_attr(a): del va[a]
    v.done = True


def _hide(el):
    el["hidden"] = ""


def fill(version_html, customer_html, page_rel, site, look_ref):
    """The version with the customer's section's words, links and photos in it. Spots the customer has nothing for are
    hidden, extra cards too: no demo words are ever left showing. → (html, stats)"""
    vs = _soup(version_html); root = next(iter(vs.find_all(True)), None)
    cs = _soup(customer_html); croot = next(iter(cs.find_all(True)), None)
    if root is None or croot is None: raise ValueError("empty")
    vsl, csl = _slots(root), _slots(croot)
    vit, cit = _items(root, vsl), _items(croot, csl)
    stats = {"hidden_items": 0, "hidden_spots": 0, "demo_photos": 0}
    if vit and cit:
        out_v = [s for s in vsl if not any(_inside(s.el, m) for m in vit)]
        out_c = [s for s in csl if not any(_inside(s.el, m) for m in cit)]
        _eyebrows(out_v); _eyebrows(out_c)
        _pair(out_v, out_c)
        for i, m in enumerate(vit):
            if i >= len(cit): _hide(m); stats["hidden_items"] += 1; continue
            a = [s for s in vsl if _inside(s.el, m)]; b = [s for s in csl if _inside(s.el, cit[i])]
            _eyebrows(a); _eyebrows(b); _pair(a, b)
    else:
        _eyebrows(vsl); _eyebrows(csl); _pair(vsl, csl)
    for s in vsl:
        if not s.done and not any(q.has_attr("hidden") for q in [s.el] + list(s.el.parents) if hasattr(q, "has_attr")):
            _hide(s.el); stats["hidden_spots"] += 1
    # anything else still in the version's words (outside the spots above): cleared, never shown
    done_els = [s.el for s in vsl if s.done]
    for n in _nodes(root):
        if _glyph(str(n)) or any(_inside(n.parent, d) for d in done_els): continue
        if any(q.has_attr("hidden") for q in [n.parent] + list(n.parent.parents) if hasattr(q, "has_attr")): continue
        if any(getattr(q, "name", None) == "form" for q in n.parents): continue
        n.replace_with("")
    # photos: the customer's own, in order (round again when the version has more)
    mine = [(im.get("src"), im.get("alt") or "") for im in _photos(croot) if im.get("src")]
    vis = [im for im in _photos(root) if not any(q.has_attr("hidden") for q in im.parents if hasattr(q, "has_attr") and q is not vs)]
    for i, im in enumerate(vis):
        if not mine: stats["demo_photos"] += 1; continue
        src, alt = mine[i % len(mine)]
        im["src"] = src; im["alt"] = alt
        for a in ("srcset", "sizes"):
            if im.has_attr(a): del im[a]
        if im.parent is not None and im.parent.name == "picture":
            for s in im.parent.find_all("source"): s.decompose()
    for x in root.find_all(True):
        if x.has_attr("srcset") and x.name in ("img", "source"): del x["srcset"]
    # ids made unique on the page (and what points at them)
    tag = hashlib.md5(look_ref.encode()).hexdigest()[:4]
    ren = {}
    for x in root.find_all(attrs={"id": True}): ren[x["id"]] = "%s-%s" % (x["id"], tag); x["id"] = ren[x["id"]]
    for x in [root] + root.find_all(True):
        for a in ("aria-labelledby", "aria-describedby", "aria-controls", "for", "list"):
            if x.has_attr(a): x[a] = " ".join(ren.get(t, t) for t in str(x[a]).split())
        if x.name == "a" and str(x.get("href", "")).startswith("#") and x["href"][1:] in ren: x["href"] = "#" + ren[x["href"][1:]]
    # the section itself: the version's look, the customer's name, anchor and review note
    for a in list(root.attrs):
        if a in ("id", "data-gs-section", "data-review", "data-gs-id", "hidden") or a.startswith("data-gs-"): del root[a]
    if croot.get("id"): root["id"] = croot["id"]
    for a in ("data-gs-section", "data-review"):
        if croot.get(a): root[a] = croot[a]
    root["data-look"] = look_ref
    return str(root), stats


# ---------------------------------------------------------------- files the version needs: CSS rules, images, doodles
def _rel_up(page_rel): return "../" * (len(Path(page_rel).parts) - 1)


def _copy_asset(skill_root, src_file, site):
    """A file of the style (a photo, a doodle) copied into the site once: → its path inside the site, or None."""
    try:
        f = src_file.resolve(); r = Path(skill_root).resolve()
        if not str(f).startswith(str(r) + os.sep) or not f.is_file() or f.stat().st_size > 8 << 20: return None
    except Exception: return None
    rel = str(f.relative_to(r)).replace(os.sep, "/")
    name = re.sub(r"[^A-Za-z0-9._-]+", "-", rel.replace("/", "-")).strip("-.")[:120]
    dst = Path(site) / ASSET_DIR / name
    if not dst.exists():
        dst.parent.mkdir(parents=True, exist_ok=True); shutil.copy2(f, dst)
    return "%s/%s" % (ASSET_DIR, name)


EXTERNAL = re.compile(r"(?i)^(https?:|//|data:|#|mailto:|tel:|javascript:|%23)")


def localize(html, skill_root, src_page, site, page_rel):
    """The version's own files (decorative images, sprites, inline background photos) copied into the site and pointed at;
    demo page links that don't exist on this site → the customer's first link, or '#'."""
    soup = _soup(html); root = next(iter(soup.find_all(True)))
    base = (Path(skill_root) / src_page).parent; up = _rel_up(page_rel)
    def fix(u):
        u = (u or "").strip()
        if not u or EXTERNAL.match(u) or u.startswith("/"): return u
        path = u.split("#")[0].split("?")[0]; frag = u[len(path):] if u.startswith(path) else ""
        got = _copy_asset(skill_root, base / path, site)
        return (up + got + frag) if got else u
    for x in [root] + root.find_all(True):
        if x.name == "img" and x.get("src") and not (Path(site) / Path(page_rel).parent / x["src"].split("?")[0]).is_file(): x["src"] = fix(x["src"])
        if x.name in ("use", "image"):
            for a in ("href", "xlink:href"):
                if x.get(a) and not str(x[a]).startswith("#"): x[a] = fix(x[a])
        if x.get("style") and "url(" in x["style"]:
            x["style"] = re.sub(r"""url\(\s*(['"]?)([^'")]+)\1\s*\)""", lambda m: "url(%s%s%s)" % (m.group(1), fix(m.group(2)), m.group(1)), x["style"])
    return str(root)


def fix_links(html, customer_html, site, page_rel):
    soup = _soup(html); root = next(iter(soup.find_all(True)))
    cs = _soup(customer_html)
    first = next((a["href"] for a in cs.find_all("a") if a.get("href")), "#")
    here = (Path(site) / page_rel).parent
    for a in root.find_all("a"):
        h = (a.get("href") or "").strip()
        if not h or EXTERNAL.match(h): continue
        if not (here / h.split("#")[0].split("?")[0]).exists(): a["href"] = first
    return str(root)


def _css_blocks(t):
    """A small CSS reader: [('rule', selectors, body) | ('group', '@media …', [...]) | ('at', '@keyframes …', body)]."""
    t = re.sub(r"/\*[\s\S]*?\*/", "", t)
    out, i, n = [], 0, len(t)
    while i < n:
        j, q = i, None
        while j < n:
            ch = t[j]
            if q:
                if ch == "\\": j += 1
                elif ch == q: q = None
            elif ch in "\"'": q = ch
            elif ch in "{;": break
            j += 1
        if j >= n: break
        if t[j] == ";": i = j + 1; continue
        pre = t[i:j].strip(); depth, k, q = 1, j + 1, None
        while k < n and depth:
            ch = t[k]
            if q:
                if ch == "\\": k += 1
                elif ch == q: q = None
            elif ch in "\"'": q = ch
            elif ch == "{": depth += 1
            elif ch == "}": depth -= 1
            k += 1
        body = t[j + 1:k - 1]
        if pre.startswith("@"):
            nm = pre.split()[0].lower() if pre.split() else ""
            if nm in ("@media", "@supports", "@container", "@layer", "@document"): out.append(("group", pre, _css_blocks(body)))
            else: out.append(("at", pre, body))
        else: out.append(("rule", pre, body))
        i = k
    return out


PSEUDO_END = re.compile(r"(::?(?:before|after|first-line|first-letter|marker|placeholder|selection|backdrop|file-selector-button)|::[\w-]+)(\([^)]*\))?\s*$", re.I)
PAGE_SCOPE = re.compile(r"^\s*(?:html\s+)?(?:body)?\.page-[\w-]+\s+", re.I)


def _scope(sel, ref, have, body=None):
    """One selector kept for this version only when every class it needs is in the version (a page-scope prefix such as
    `.page-variants ` goes — only when that class is the source page's <body> class: `.page-hero .wrap` is a part of
    inner pages, and dropping it centred every .wrap section, 2026-11-08); then tied to the section (:where adds no
    weight, so the customer's own style edits still win)."""
    m0 = PAGE_SCOPE.match(sel.strip())
    s = sel.strip()
    if m0 and (body is None or re.search(r"\.page-[\w-]+", m0.group(0)).group(0)[1:] in body): s = PAGE_SCOPE.sub("", s)
    if not s or re.match(r"(?i)^(:root|html|body)\b", s) or "#" in re.sub(r"\[[^\]]*\]", "", s): return None
    bare = re.sub(r":(not|is|where|has)\((?:[^()]|\([^()]*\))*\)", "", s)
    need = set(re.findall(r"\.(-?[_a-zA-Z][\w-]*)", bare))
    if not need or not need <= have: return None
    w = ':where([data-look="%s"],[data-look="%s"] *)' % (ref, ref)
    m = PSEUDO_END.search(s)
    return s[:m.start()] + w + s[m.start():] if m else s + w


def _pick(blocks, ref, have, names, body=None):
    out = []
    for b in blocks:
        if b[0] == "rule":
            sels = [x for x in (_scope(p, ref, have, body) for p in _split_sel(b[1])) if x]
            if sels:
                out.append("%s{%s}" % (",".join(sels), b[2].strip()))
                for m in re.finditer(r"animation(?:-name)?\s*:\s*([^;]+)", b[2]): names.update(re.findall(r"[A-Za-z_][\w-]*", m.group(1)))
        elif b[0] == "group":
            inner = _pick(b[2], ref, have, names, body)
            if inner: out.append("%s{\n%s\n}" % (b[1], "\n".join(inner)))
    return out


def _split_sel(s):
    out, depth, cur = [], 0, ""
    for ch in s:
        if ch in "([": depth += 1
        elif ch in ")]": depth -= 1
        if ch == "," and depth == 0: out.append(cur); cur = ""
        else: cur += ch
    return out + [cur]


SKIP_CSS = re.compile(r"(?i)(^|/)(tokens|palette|theme[\w-]*|type|motion|fonts?|reset)\.css$")


def css_for(skill_root, ver, site):
    """The CSS rules this version needs, from the style's own stylesheets (the ones its page links), each kept to the
    version's section; url() files copied into the site; colours written as the skill's tokens where they are one (the
    site defines those tokens from its own palette). → text"""
    skill_root = Path(skill_root); page = skill_root / ver["page"]
    soup = _soup(ver["html"]); have = set()
    try:                                       # the source page's own <body> classes: the only page-scope prefixes to drop
        bm = re.search(r"<body\b[^>]*\bclass=\"([^\"]*)\"", page.read_text(errors="ignore"), re.I)
        body = set(bm.group(1).split()) if bm else set()
    except Exception: body = set()
    for x in soup.find_all(True): have.update(_cls(x))
    tokens = {}
    try:
        for m in re.finditer(r"(--[\w-]+)\s*:\s*(#[0-9a-fA-F]{6}|#[0-9a-fA-F]{3})\b", (skill_root / "tokens.css").read_text(errors="ignore")):
            tokens.setdefault(m.group(2).lower(), m.group(1))
    except Exception: pass
    site_css = ""
    for f in list(Path(site).glob("*.css")) + list(Path(site).glob("assets/*.css")) + list(Path(site).glob("css/*.css")):
        try: site_css += f.read_text(errors="ignore")
        except Exception: pass
    tokens = {h: v for h, v in tokens.items() if re.search(re.escape(v) + r"\s*:", site_css)}
    parts, names, kf = [], set(), {}
    for href in ver.get("links") or []:
        if EXTERNAL.match(href) or SKIP_CSS.search(href.split("?")[0]): continue
        f = (page.parent / href.split("?")[0])
        try:
            f = f.resolve()
            if not str(f).startswith(str(skill_root.resolve()) + os.sep) or not f.is_file(): continue
            blocks = _css_blocks(f.read_text(errors="ignore"))
        except Exception: continue
        got = _pick(blocks, ver["ref"], have, names, body)
        for b in blocks:
            if b[0] == "at" and b[1].lower().startswith(("@keyframes", "@-webkit-keyframes")): kf[b[1].split()[-1]] = "%s{%s}" % (b[1], b[2])
        txt = "\n".join(got)
        def url(m, f=f):
            u = m.group(2).strip()
            if EXTERNAL.match(u) or u.startswith("/"): return m.group(0)
            got_ = _copy_asset(skill_root, f.parent / u.split("#")[0].split("?")[0], site)
            return "url(%s%s%s)" % (m.group(1), got_.replace(ASSET_DIR + "/", "gs-looks/", 1) if got_ else u, m.group(1))
        txt = re.sub(r"""url\(\s*(['"]?)([^'")]+)\1\s*\)""", url, txt)
        if tokens: txt = re.sub(r"#[0-9a-fA-F]{6}\b|#[0-9a-fA-F]{3}\b", lambda m: "var(%s)" % tokens[m.group(0).lower()] if m.group(0).lower() in tokens else m.group(0), txt)
        if txt: parts.append(txt)
    parts += [v for k, v in kf.items() if k in names]
    return "\n".join(parts)


CSS_HEAD = ("/* Try another look: section layouts from this site's design library, each kept to its own section (data-look).\n"
            "   Written by the builder; a look's rules are added once. */\n[data-look] [hidden]{display:none!important}\n")


def add_css(site, ref, text):
    f = Path(site) / CSS_FILE; f.parent.mkdir(parents=True, exist_ok=True)
    cur = f.read_text(errors="ignore") if f.exists() else CSS_HEAD
    mark = "/* look %s */" % ref
    if mark not in cur:
        cur = cur.rstrip() + "\n\n" + mark + "\n" + (text or "") + "\n/* end look %s */\n" % ref
        tmp = f.with_suffix(".tmp"); tmp.write_text(cur); tmp.replace(f)
    return cur


def css_text(site):
    f = Path(site) / CSS_FILE
    return f.read_text(errors="ignore") if f.exists() else ""


# ---------------------------------------------------------------- the looks file of one section
def _safe(s): return re.sub(r"[^a-z0-9_-]+", "_", str(s).lower())[:80].strip("_") or "x"


def looks_file(p, page, sec): return Path(p) / ".grayskills" / "looks" / ("%s--%s.json" % (_safe(page.replace("/", "__").replace(".html", "")), _safe(sec)))


def _load(f):
    try: d = json.loads(f.read_text())
    except Exception: d = {}
    d.setdefault("items", []); d.setdefault("seen", []); d.setdefault("ai_used", 0); d.setdefault("ai_pending", 0)
    return d


def _save(f, d):
    f.parent.mkdir(parents=True, exist_ok=True)
    d["items"] = d["items"][:1] + d["items"][1:][-(MAX_ITEMS - 1):]
    tmp = f.with_suffix(".tmp"); tmp.write_text(json.dumps(d, ensure_ascii=False)); tmp.replace(f)


def _norm(h): return re.sub(r"\s+", " ", re.sub(r">\s+<", "><", h or "")).strip()


def _look_attr(h):
    m = re.match(r"\s*<[a-zA-Z][^>]*\bdata-look=\"([^\"]*)\"", h or ""); return m.group(1) if m else ""


def record(d, html):
    """The section as it is now goes into its looks: the first time it is the customer's original; a look the customer
    typed into keeps those words; a new design after an AI request is one more look. → the ref it is now."""
    html = (html or "")[:MAX_HTML]
    if not html.strip(): return ""
    n = _norm(html)
    for it in d["items"]:
        if _norm(it["html"]) == n:
            if d.get("ai_pending"): d["ai_pending"] = 0              # the AI's turn ended without changing this section
            d["current"] = it["ref"]; return it["ref"]
    if not d["items"]:
        d["items"].append({"ref": "original", "label": "Your original", "html": html, "at": time.time()})
        d["current"] = "original"; return "original"
    if d.get("ai_pending"):
        k = 1 + sum(1 for it in d["items"] if it["ref"].startswith("ai-"))
        d["items"].append({"ref": "ai-%d" % k, "label": "AI design %d" % k, "html": html, "at": time.time()})
        d["ai_pending"] = 0; d["current"] = "ai-%d" % k; return d["current"]
    ref = _look_attr(html) or "original"
    it = next((x for x in d["items"] if x["ref"] == ref), None) or d["items"][0]
    it["html"] = html; it["at"] = time.time(); d["current"] = it["ref"]
    return it["ref"]


def _ctx(p, s, page, sec_html):
    """(skill root, versions of this section's kind, kind, skeletons already offered) for a section."""
    root = skill_dir(skill_name(p, s))
    if not root: return None, [], "", None
    vers = versions(root)
    soup = _soup(sec_html or ""); el = next(iter(soup.find_all(True)), None)
    if el is None: return root, [], "", None
    kind = kind_of(el, vers)
    if not kind or is_frame(el, kind): return root, [], kind, el
    return root, [v for v in vers if v["kind"] == kind], kind, el


def _offer(vers, d):
    """The versions still to show: one per layout, never the layout the customer already has, never one seen."""
    have = set()
    for it in d["items"]:
        try: have.add(_skeleton(next(iter(_soup(it["html"]).find_all(True)))))
        except Exception: pass
    out, skels = [], set()
    for v in vers:
        if v["skel"] in skels: continue
        skels.add(v["skel"])
        if v["ref"] in d["seen"] or v["skel"] in have: continue
        out.append(v)
    return out


def _view(d, left):
    return {"items": [{"ref": it["ref"], "label": it.get("label") or it["ref"], "html": it["html"]} for it in d["items"]],
            "current": d.get("current", ""), "left": left, "ai_left": max(0, AI_MAX - int(d.get("ai_used") or 0)), "ai_max": AI_MAX}


def _args(p, b):
    page, sec = str(b.get("page") or ""), str(b.get("sec") or "")
    if not re.fullmatch(r"[\w./-]{1,160}\.html", page) or ".." in page or page.startswith("/") or not (Path(p) / page).is_file(): raise ValueError("page")
    if not re.fullmatch(r"[\w.:-]{1,80}", sec): raise ValueError("section")
    html = b.get("html") if isinstance(b.get("html"), str) else ""
    if len(html) > MAX_HTML: raise ValueError("too big")
    return page, sec, html


def api_get(p, s, q):
    """GET looks?page=&sec=: how many library versions are left to show (no writes; the menu's label)."""
    try: page, sec, _ = _args(p, {"page": q.get("page"), "sec": q.get("sec")})
    except ValueError as e: return 400, {"error": str(e)}
    root = skill_dir(skill_name(p, s))
    if not root: return 200, {"ok": True, "library": False}
    d = _load(looks_file(p, page, sec))
    html = d["items"][0]["html"] if d["items"] else (q.get("html") or "")
    if not html:
        return 200, {"ok": True, "library": True, "left": None, "ai_left": max(0, AI_MAX - int(d.get("ai_used") or 0))}
    _, vers, kind, _el = _ctx(p, s, page, html)
    return 200, {"ok": True, "library": True, "kind": kind, "left": len(_offer(vers, d)), "ai_left": max(0, AI_MAX - int(d.get("ai_used") or 0))}


def api_post(p, s, b, keep=None):
    """POST looks {op: next | list, page, sec, html}: next = the next unseen version, filled (its CSS and files written into
    the site); list = every look of this section (the panel), with the section as it is now recorded first."""
    try: page, sec, html = _args(p, b)
    except ValueError as e: return 400, {"error": str(e)}
    f = looks_file(p, page, sec); d = _load(f)
    record(d, html)
    if not d["items"]: return 400, {"error": "no section"}
    root, vers, kind, el = _ctx(p, s, page, d["items"][0]["html"])
    if el is not None and is_frame(el, kind): _save(f, d); return 200, dict(_view(d, 0), ok=True, kind=kind, frame=True)
    offer = _offer(vers, d)
    if b.get("op") != "next" or not offer:
        _save(f, d)
        return 200, dict(_view(d, len(offer)), ok=True, kind=kind, done=b.get("op") == "next", css=css_text(p), library=bool(root))
    v = offer[0]
    try:
        out, stats = fill(v["html"], d["items"][0]["html"], page, p, v["ref"])
        out = localize(out, root, v["page"], p, page)
        out = fix_links(out, d["items"][0]["html"], p, page)
        css = add_css(p, v["ref"], css_for(root, v, p))
    except Exception as e:
        print("[looks]", repr(e)[:200], flush=True)
        d["seen"].append(v["ref"]); _save(f, d)
        return 200, dict(_view(d, len(offer) - 1), ok=False, error="That look couldn't be made. Try again for the next one.")
    d["seen"].append(v["ref"])
    d["items"] = [it for it in d["items"] if it["ref"] != v["ref"]]
    d["items"].append({"ref": v["ref"], "label": v["label"], "html": out, "at": time.time()})
    d["current"] = v["ref"]; d["kind"] = kind; d["skill"] = root.name
    _save(f, d)
    return 200, dict(_view(d, len(offer) - 1), ok=True, kind=kind, ref=v["ref"], label=v["label"], html=out, css=css, stats=stats)


def api_ai(p, s, b):
    """POST looks/ai {page, sec, html}: one of the section's 3 AI new looks used (refused after 3). The builder then sends
    the request to the AI; the new design is recorded as one more look when the panel next opens."""
    try: page, sec, html = _args(p, b)
    except ValueError as e: return 400, {"error": str(e)}
    f = looks_file(p, page, sec); d = _load(f)
    record(d, html)
    if int(d.get("ai_used") or 0) >= AI_MAX:
        _save(f, d); return 409, {"error": "limit", "message": "You've used the 3 AI designs for this section.", "ai_left": 0}
    d["ai_used"] = int(d.get("ai_used") or 0) + 1; d["ai_pending"] = time.time()
    _save(f, d)
    return 200, {"ok": True, "ai_left": AI_MAX - d["ai_used"]}
