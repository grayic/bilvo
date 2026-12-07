"""Element editing on the server (Bilvo MCP, 2026-11-11): what the visual editor does to a page in the browser —
layers, text, links, images, icons, adding / moving / copying / deleting, styles per device, hover, effects,
decorations, devices — done on the page's HTML and gs-edits.css, so an outside AI app can edit without a browser.

The result is the same kind of file the editor saves: elements keep the editor's own identity (data-gs-id + class
gse-<id>, made like inspector.js idOf), styles live in gs-edits.css (gsedits.py, byte-for-byte the editor's maker),
new pieces carry data-gs-user like shapes.js makes them. Nothing is written here: apply() returns the new texts and
wsd.py's /__dom hands them to the gateway, which saves them through the builder's own /__save (history, shared parts,
CMS item pages, collaboration merge).

  tree(html, root=None, depth=3, limit=600)  → layers         apply(html, css_text, ops, page) → {html, css, results, …}
Element refs: the data-gs-id, "section:<key>", or "t:<path>" (child indexes from <body>, valid for that page version).
"""
import copy, hashlib, json, re, secrets, subprocess
from pathlib import Path
from bs4 import BeautifulSoup, NavigableString, Tag, Comment

import gsedits as GE

SKIP = {"script", "style", "noscript", "link", "meta", "base", "title", "head"}
VOID = {"br", "img", "input", "hr", "source", "meta", "link", "wbr", "area", "col", "embed", "track", "param"}
INLINE_OK = {"b", "strong", "i", "em", "u", "s", "a", "br", "span", "sup", "sub", "small", "mark", "code"}
SAFE_ATTR_NAMES = {"alt", "title", "aria-label", "id", "target", "rel", "loading", "role", "aria-hidden", "lang", "dir", "width", "height"}
TEXT_TAGS = {"h1", "h2", "h3", "h4", "h5", "h6", "p", "span", "a", "button", "li", "blockquote", "label", "strong", "em", "small", "figcaption", "td", "th", "dt", "dd", "summary", "legend", "div"}
TAGS_OK = ("h1", "h2", "h3", "h4", "h5", "h6", "p")


class Bad(ValueError):
    """A refusal in plain words (the AI app passes it on)."""



# Ready blocks first (2026-11-13): a video or a form added through html / html_replace is turned away with the way
# to add the ready block, so the owner can edit it in the builder (its own panel, uploads, links, sending)
_HAND_VIDEO = re.compile(r"(?is)<video\b|<iframe\b[^>]*(?:youtube|youtu\.be|vimeo)")
def _ready_first(frag):
    if "data-gs-video" not in frag and _HAND_VIDEO.search(frag):
        raise Bad("A video is always Bilvo's ready Video block: use insert {kind: \"block\", block: \"video\", config: {url, autoplay, muted, "
                  "controls, loop, poster, ratio}} (block_set to change one), never a hand-made <video> or YouTube/Vimeo <iframe>.")
    if re.search(r"(?is)<form\b", frag) and "data-gs-form" not in frag:
        raise Bad("A form is always Bilvo's ready form block: use insert {kind: \"block\", block: \"form\" or \"form2\", config: {…}} "
                  "so it sends its messages; never a hand-made <form>.")

def ver(text): return hashlib.sha1((text or "").encode("utf-8", "replace")).hexdigest()[:16]


BLOCKS = {"address", "article", "aside", "blockquote", "details", "dialog", "div", "dl", "fieldset", "figcaption", "figure", "footer", "form",
          "h1", "h2", "h3", "h4", "h5", "h6", "header", "hgroup", "hr", "main", "menu", "nav", "ol", "p", "pre", "section", "table", "ul"}


def soup_of(html):
    """Parsed like a browser would for the cases Python's parser gets wrong (review 2026-11-11): a block inside an open <p>
    closes the <p> first, an <li> directly in an <li> is its sibling — so refs and the saved page match what people see."""
    sp = BeautifulSoup(html or "", "html.parser")
    for p_ in list(sp.find_all("p")):
        ch = list(p_.children)
        cut = next((i for i, c in enumerate(ch) if isinstance(c, Tag) and c.name in BLOCKS), None)
        if cut is None: continue
        anchor = p_
        for c in ch[cut:]:
            c.extract(); anchor.insert_after(c); anchor = c
    for li in list(sp.find_all("li")):
        for c in [c for c in li.children if isinstance(c, Tag) and c.name == "li"]:
            c.extract(); li.insert_after(c)
    return sp


def body_of(s): return s.body or s


def kids(el): return [c for c in el.children if isinstance(c, Tag) and c.name not in SKIP]


def gid(el):
    # a removed element (delete / replace / unwrap: bs4 decompose() leaves attrs None) has no id any more (2026-11-21: every
    # MCP delete by a "t:" position ref failed with AttributeError while the reply listed refs_now)
    i = el.get("data-gs-id") if isinstance(el, Tag) and el.attrs is not None and not getattr(el, "decomposed", False) else None
    return i if GE.ok_id(i) else None


def _idx(lst, el):
    """The position of THIS element (bs4's list.index compares by content: two identical cards would be the same)."""
    return next(i for i, c in enumerate(lst) if c is el)


def path_of(el, body):
    p = []
    while el is not None and el is not body:
        par = el.parent
        if par is None: return None
        p.append(_idx(kids(par), el)); el = par
    return ".".join(map(str, reversed(p)))


def _in_copy(el):
    """A CMS item shown on the page (data-gs-generated): a copy of its list's item design, made again from it on every build.
    It carries the design's layer ids, so an id names the DESIGN (2026-12-02: after a list rebuild every card shared the id the
    connector had just been given, and its next edit on that id was refused as "more than one element")."""
    return el.get("data-gs-generated") is not None or el.find_parent(attrs={"data-gs-generated": True}) is not None


def _by_id(root, i):
    """The elements carrying data-gs-id i, shown CMS copies left out when the design itself is there."""
    els = root.find_all(attrs={"data-gs-id": i})
    if len(els) < 2: return els
    own = [e for e in els if not _in_copy(e)]
    return own or els


def shared_ids(root):
    """data-gs-ids more than one element on the page carries. Normal for components: the same layer in every copy keeps the
    same id (gscomp layer key), so such an id can't say WHICH copy (2026-11-21: the Bilvo Hosting page has two copies of one
    button) — those elements are addressed by position."""
    seen, dup = set(), set()
    for n in root.find_all(attrs={"data-gs-id": True}):
        i = n.get("data-gs-id")
        if _in_copy(n): continue                   # a shown CMS item: the design's id (_by_id)
        (dup if i in seen else seen).add(i)
    return dup


def ref_of(el, body, dups=None):
    i = gid(el)
    if i and _in_copy(el): i = None                # a shown CMS copy: its id names the design (or no single element), so by position
    if i and (i in dups if dups is not None else len(_by_id(body, i)) > 1): i = None
    return i or ("t:" + path_of(el, body))


def find(s, ref):
    body = body_of(s); ref = str(ref or "")
    if ref.startswith("section:"):
        key = ref[8:]
        el = s.find(attrs={"data-gs-section": key})
        if not el: raise Bad("No section %s on this page." % key)
        return el
    if ref.startswith("t:"):
        el = body
        try:
            for n in [int(x) for x in ref[2:].split(".") if x != ""]: el = kids(el)[n]
        except (ValueError, IndexError): raise Bad("That element (%s) isn't there any more. Read page_tree again." % ref)
        return el
    if ref == "body": return body
    if not GE.ok_id(ref): raise Bad("Unknown element ref %s." % ref)
    els = _by_id(s, ref)
    if not els: raise Bad("No element %s on this page. Read page_tree again." % ref)
    if len(els) > 1: raise Bad("More than one element is %s (copies of one component). Read page_tree again and use the t: ref of the one you mean." % ref)
    return els[0]


def new_id(s, edits):
    while True:
        i = "".join(secrets.choice("abcdefghijklmnopqrstuvwxyz0123456789") for _ in range(6))
        if i not in edits and not s.find(attrs={"data-gs-id": i}): return i


def id_of(s, el, edits):
    """inspector.js idOf: the element's data-gs-id (made now if missing) + its gse-<id> class."""
    i = gid(el)
    if not i: i = new_id(s, edits); el["data-gs-id"] = i
    cls = el.get("class") or []
    if "gse-" + i not in cls: el["class"] = cls + ["gse-" + i]
    return i


# ---------------------------------------------------------------- a box holds what is pinned inside it (Framer)
_POS_RE = re.compile(r"(?i)(?:^|;)\s*position\s*:\s*([a-z-]+)")
_POS_DECL = re.compile(r"(?i)(?:^|[;{\s])position\s*:")      # position, never background-/object-/mask-position


def _positions(el, edits):
    """Every position this element sets itself: its style edits (each size), its inline style."""
    i = gid(el); e = (edits.get(i) or {}) if i else {}; out = []
    for b, rule in e.items():
        if b in ("hover", "fx") or not isinstance(rule, dict): continue
        v = str(rule.get("position") or "").strip().lower()
        if v: out.append(v)
    m = _POS_RE.search(str(el.get("style") or ""))
    if m: out.append(m.group(1).lower())
    return out


def _own_position(el, edits):
    """The first position this element sets itself (any size), None = none of its own."""
    p = _positions(el, edits); return p[0] if p else None


def _pinned_anywhere(el, edits): return "absolute" in _positions(el, edits)


def _placed_everywhere(el, edits):
    """It holds pinned items on every size: a position of its own that is never Auto (static)."""
    p = _positions(el, edits); return bool(p) and "static" not in p


_PINS = {}
_CTX = {"site": None, "page": "index.html"}


def _page_css(s):
    """The page's own CSS text: its <style> tags and its linked stylesheets inside the site (imports write css/<page>.css).
    Read once per page version within one call (keyed on the soup and its number of style / link tags)."""
    sts = s.find_all("style"); lks = s.find_all("link", href=True); k = (id(s), len(sts), len(lks))
    if _CTX.get("css_k") == k and _CTX.get("css_s") is s: return _CTX["css"]
    out = [st.get_text() or "" for st in sts]
    site = _CTX.get("site")
    if site:
        try:
            base = (Path(site) / _CTX.get("page", "index.html")).parent
            for ln in s.find_all("link", href=True):
                h = str(ln.get("href") or "").split("?")[0].split("#")[0]
                if "stylesheet" not in " ".join(ln.get("rel") or []).lower() or not h.endswith(".css") or re.match(r"(?i)^([a-z]+:|//)", h) or h.endswith("gs-edits.css"): continue
                f = ((Path(site) / h.lstrip("/")) if h.startswith("/") else (base / h)).resolve()
                if Path(site).resolve() in f.parents and f.is_file() and f.stat().st_size < 3_000_000: out.append(f.read_text(errors="replace"))
        except Exception: pass
    txt = "\n".join(out); _CTX.update(css_k=k, css_s=s, css=txt)
    return txt


def _class_pins(s):
    """Classes the page's own CSS places (any position: imported and template CSS, media queries too), to stay away from."""
    sts = s.find_all("style"); k = (id(s), len(sts))              # (a block added in the same batch brings new CSS)
    if k in _PINS and _PINS[k][0] is s: return _PINS[k][1]
    out = set()
    for txt in [_page_css(s)]:
        for sel, body_ in re.findall(r"([^{}]+)\{([^{}]*)\}", txt):
            if _POS_DECL.search(body_): out.update(re.findall(r"\.([A-Za-z0-9_-]+)", sel))
    _PINS.clear(); _PINS[k] = (s, out)
    return out


def _css_placed(s, el):
    return any(c in _class_pins(s) for c in (el.get("class") or []) if not c.startswith(("gse-", "gs-ts-")))


def hold_pinned(s, box, edits, dev_bucket, ignore=None):
    """inspector.js I.holdPinned: a stack starts Relative, so an Absolute item inside it is placed inside it (as in Framer;
    2026-12-01). Only a box with no position of its own (not a group, no page CSS placing it), and only when no
    Absolute item inside it (on any size) is measured from a box further up today (it would jump). → True when set.
    `ignore`: the item being made Absolute in it now (it had no place of its own before)."""
    if box is None or box.name in ("body", "html", "header", "footer", "main"): return False
    if box.name in ("span", "em", "strong", "b", "i", "small", "abbr", "code", "sup", "sub", "mark", "u", "s"): return False   # inline text (a link button holds its icon)
    if box.get("data-gs-group") is not None: return False
    if _css_placed(s, box) or _own_position(box, edits): return False
    for x in box.find_all(True):
        if x.name in SKIP or x is ignore: continue
        if _css_placed(s, x): return False              # placed by the page's CSS: can't tell where from, leave the box
        if not _pinned_anywhere(x, edits): continue
        p = x.parent                                    # where it is measured from today: a placed box inside this one, or further up
        while p is not None and p is not box and not _placed_everywhere(p, edits): p = p.parent
        if p is box or p is None: return False
    dev_bucket(id_of(s, box, edits), "desktop")["position"] = "relative"
    return True


_FILLED = ("background", "background-color", "background-image", "border", "border-width", "border-top-width", "border-bottom-width",
           "border-left-width", "border-right-width", "box-shadow", "outline")


_FILL_DECL = re.compile(r"(?i)(?:^|[;{\s])(?:background(?:-color|-image)?|border(?:-(?:top|right|bottom|left))?(?:-width)?|box-shadow|outline|backdrop-filter)"
                        r"\s*:(?!\s*(?:none|transparent|initial|unset|0(?:px)?(?:\s+[a-z]+)?\s*(?:!important)?\s*(?:;|$)|rgba\([^)]*,\s*0\)))")


def _css_filled(el):
    """Does the page's own CSS give this element (one of its classes, as the subject of a rule, not on hover) a fill, border or
    shadow?"""
    cls = [c for c in (el.get("class") or []) if not c.startswith(("gse-", "gs-ts-"))]
    if not cls: return False
    root = el
    while root.parent is not None: root = root.parent
    subj = [re.compile(r"\.%s(?![\w-])[^\s>+~]*$" % re.escape(c)) for c in cls]
    for txt in [_page_css(root)]:
        for sel, body_ in re.findall(r"([^{}]+)\{([^{}]*)\}", txt):
            if not _FILL_DECL.search(body_): continue
            for part in sel.split(","):
                part = part.strip()
                if ":hover" in part or ":focus" in part: continue
                if any(rx.search(part) for rx in subj): return True
    return False


def _edge_switch(el, i, dev, sets, edits, devs):
    """Like Framer's pins: an item holding content is pinned by ONE edge per direction unless it is meant to stretch. An AI that
    sets Bottom on an item already pinned by Top (or Right vs Left) in a later call made it stretch from Top to the section's
    bottom: an empty box hanging below the picture that a drag could not move (2026-12-01, Fully Alive hero). So the new
    edge replaces the old one, unless this call sets both, sets a height, or the item shows a fill / border (a stretched card
    or overlay on purpose). → the edges let go, e.g. ["top"]."""
    if not (el.find(True) or el.get_text(strip=True)): return []          # empty box (an overlay): stretching is the point
    inl = {}                                                                 # the page's own style="" on it (AI-built pages)
    for decl in str(el.get("style") or "").split(";"):
        if ":" in decl: k_, v_ = decl.split(":", 1); inl[k_.strip().lower()] = v_.replace("!important", "").strip()
    look = dict(inl)
    for b in reversed(GE.chain(dev, devs)):                                 # what this size gets: desktop, then each bigger size down
        look.update((edits.get(i) or {}).get(b) or {})
    look.update({k: v for k, v in sets.items() if v not in (None, "")})
    if "height" in sets or "inset" in sets: return []
    if str(look.get("position") or "").strip() not in ("absolute", "fixed"): return []     # sticky / relative: both edges mean something else
    if any(str(look.get(k) or "").strip() not in ("", "none", "transparent", "0", "0px", "rgba(0, 0, 0, 0)") for k in _FILLED): return []
    if _css_filled(el): return []                                           # a fill / border from the page's own CSS classes
    out = []
    for near, far in (("top", "bottom"), ("left", "right")):
        for new, old in ((far, near), (near, far)):
            nv, ov = str(sets.get(new) or "").strip(), str(look.get(old) or "").strip()
            was = str(inl.get(new) or "")
            for b_ in reversed(GE.chain(dev, devs)): was = str(((edits.get(i) or {}).get(b_) or {}).get(new, was) or was)
            if was.strip() and was.strip() != "auto": continue                  # already pinned by both: a stretch on purpose, keep it
            if nv and nv != "auto" and old not in sets and ov and ov != "auto":
                b = edits.setdefault(i, {}).setdefault(dev, {})
                if dev == "desktop" and inl.get(old): _inline_style_drop(el, {old}, None)   # the page's own style="" (even !important) goes
                if dev == "desktop": b.pop(old, None)
                else: b[old] = "auto"                                       # (over a bigger size's value)
                # a smaller size pinned by the old side keeps its own pin: the new side inherited from here would stretch it
                for d_ in devs:
                    if d_["id"] == dev or dev not in GE.chain(d_["id"], devs): continue
                    sb = (edits.get(i) or {}).get(d_["id"]) or {}
                    if str(sb.get(old) or "").strip() not in ("", "auto") and new not in sb: edits[i].setdefault(d_["id"], {})[new] = "auto"
                out.append(old)
    return out


def _placed_inside(s, el, edits, bucket, body, was_pinned=False):
    """An item made Absolute (MCP style op): its parent holds it, like the builder's Position → Absolute (inspector.js
    setPosition). An item that was already Absolute keeps the box it is measured from (its distances count from there).
    → the ref of the box it is measured from (or "unknown" when the page's CSS decides), so the AI knows where top / left
    count from."""
    par = el.parent
    if not was_pinned and par is not None and par is not body and _own_position(par, edits) in (None, "static"):
        hold_pinned(s, par, edits, bucket, ignore=el)
    p = el.parent
    while p is not None and p is not body:
        if _css_placed(s, p) or _placed_everywhere(p, edits): return ref_of(p, body)   # (page CSS: its rule decides)
        p = p.parent
    return "page"


# ---------------------------------------------------------------- reading: the Layers tree
def kind_name(el):
    t = el.name; cls = " ".join(el.get("class") or [])
    if el.get("data-gs-section") is not None or t in ("section", "header", "footer"): return "section", (el.get("data-gs-name") or {"header": "Header", "footer": "Footer"}.get(t) or "Section")
    if el.get("data-gs-form") is not None or t == "form": return "form", el.get("data-gs-form-name") or el.get("data-gs-name") or "Form"
    for a, n in (("data-gs-slider", "Slider"), ("data-gs-ticker", "Ticker"), ("data-gs-faq", "FAQ"), ("data-gs-video", "Video"), ("data-gs-booking", "Booking calendar"), ("data-gs-pop", "Popup")):
        if el.get(a) is not None: return "block", el.get("data-gs-name") or n
    if el.get("data-gs-block"): return "block", el.get("data-gs-name") or el["data-gs-block"].capitalize()
    if el.get("data-gs-collection") is not None: return "cms_list", el.get("data-gs-name") or "CMS list"
    if t == "template": return "cms_item_design", "Item design"
    if el.get("data-gs-shape"): return "shape", el.get("data-gs-name") or el["data-gs-shape"].capitalize()
    if t in ("h1", "h2", "h3", "h4", "h5", "h6"): return "text", el.get("data-gs-name") or "Heading"
    if t == "img": return "image", el.get("data-gs-name") or "Image"
    if t in ("svg",): return "icon", "Icon"
    if t == "video": return "video", "Video"
    if t in ("a", "button") and (re.search(r"btn|button", cls, re.I) or t == "button"): return "button", el.get("data-gs-name") or "Button"
    if t == "a": return "link", el.get("data-gs-name") or "Link"
    if t == "nav": return "menu", el.get("data-gs-name") or "Menu"
    if t in ("input", "textarea", "select"): return "field", "Field"
    if t in ("p", "span", "li", "blockquote", "label"): return "text", el.get("data-gs-name") or ("Item" if t == "li" else "Text")
    if el.get("data-gs-stack") is not None: return "stack", el.get("data-gs-name") or "Stack"
    if re.search(r"card|tile|item|post|plan|member|quote", cls, re.I): return "card", el.get("data-gs-name") or "Card"
    if not kids(el) and not el.get_text(strip=True): return "shape", el.get("data-gs-name") or "Shape"
    return "group", el.get("data-gs-name") or el.get("data-framer-name") or "Stack"


def own_text(el):
    t = el.get_text(" ", strip=True) if el.name not in ("svg",) else ""
    return re.sub(r"\s+", " ", t)[:100]


def node(el, body, edits, depth, budget, dups=frozenset()):
    k, n = kind_name(el)
    i = gid(el)
    d = {"ref": ref_of(el, body, dups), "tag": el.name, "kind": k, "name": str(n)[:60]}
    tx = own_text(el)
    if tx and k not in ("section", "group", "card", "stack", "cms_list", "form", "block") or (tx and not kids(el)): d["text"] = tx
    for a, key in (("data-gs-section", "section"), ("data-gs-part", "component"), ("data-gs-collection", "cms_collection"), ("data-gs-field", "cms_field"),
                   ("data-gs-generated", "cms_item"), ("href", "href"), ("src", "src"), ("alt", "alt"), ("data-gs-icon", "icon"), ("data-gs-fx", "effects")):
        v = el.get(a)
        if v is not None and v != "": d[key] = v[:300] if isinstance(v, str) else v
    if el.get("data-gs-alt") and "alt" not in d: d["alt"] = el["data-gs-alt"][:300]; d["background_alt"] = True
    if el.get("hidden") is not None: d["hidden"] = True
    if el.get("data-gs-own") is not None: d["component_unlinked"] = True
    if el.get("data-gs-user") is not None: d["added_by_person"] = True
    if el.get("data-gs-free") is not None: d["free_placed"] = True
    if el.get("data-gs-sample") is not None: d["sample_content"] = True
    if el.get("data-gs-placeholder") is not None: d["placeholder_image"] = True
    cl = [c for c in (el.get("class") or []) if not c.startswith("gse-")]
    if cl: d["classes"] = cl[:8]
    if i and edits.get(i): d["styled"] = sorted(b for b, v in edits[i].items() if isinstance(v, dict) and v)
    ch = kids(el) if el.name not in ("svg", "select") else []
    budget[0] -= 1
    if ch:
        if depth <= 0 or budget[0] <= 0: d["children_count"] = len(ch)
        else: d["children"] = [node(c, body, edits, depth - 1, budget, dups) for c in ch if budget[0] > 0] ; d["children_count"] = len(ch)
    return d


def tree(html, css_text="", root=None, depth=3, limit=600):
    s = soup_of(html); body = body_of(s)
    edits, devs = GE.load(css_text) if css_text else ({}, [dict(d) for d in GE.DEV_DEF])
    el = find(s, root) if root else body
    budget = [max(20, min(int(limit or 600), 3000))]; dups = shared_ids(body)
    out = node(el, body, edits, max(0, min(int(depth if depth is not None else 3), 12)), budget, dups) if el is not body else \
        {"ref": "body", "tag": "body", "kind": "page", "name": "Page", "children": [node(c, body, edits, max(0, min(int(depth if depth is not None else 3), 12)) - 1, budget, dups) for c in kids(body)]}
    return {"tree": out, "ver": ver(html), "devices": devs, "truncated": budget[0] <= 0}


def section_html(html, ref):
    s = soup_of(html); el = find(s, ref)
    return str(el), el.get("data-gs-section") or ""


def element(html, css_text, ref):
    s = soup_of(html); el = find(s, ref)
    edits, _ = GE.load(css_text or "")
    i = gid(el)
    k, n = kind_name(el)
    out = {"ref": ref_of(el, body_of(s)), "tag": el.name, "kind": k, "name": n,
           "attributes": {a: (" ".join(v) if isinstance(v, list) else v) for a, v in el.attrs.items() if not a.startswith("on")},
           "text": el.get_text(" ", strip=True)[:4000], "html": str(el)[:30000], "styles": (edits.get(i) or {}) if i else {},
           "untrusted_content": True}
    return out


# ---------------------------------------------------------------- writing helpers
# security review 2026-11-11: what an AI writes goes through ONE strict cleaner, then the result is scanned as text — a
# trick that Python's parser reads differently from a browser (comments, <title><style>…, rawtext tags) is refused, not trusted
STRICT_DROP = {"script", "noscript", "iframe", "style", "link", "meta", "base", "form", "title", "textarea", "xmp", "noembed", "noframes",
               "plaintext", "template", "math", "object", "embed", "applet", "frame", "frameset", "portal", "foreignobject", "animate",
               "set", "animatemotion", "animatetransform", "handler", "listener", "discard"}
FORBID = (r"<\s*/?\s*(script|iframe|title|xmp|noembed|noframes|plaintext|meta|link|object|embed|base|template|math|frame|"
                    r"frameset|applet|portal|noscript%s)\b|<!--|<!\[CDATA|<\?|\son[a-z]+\s*=|(java|vb|live)script\s*:")


def _drop_comments(sp):
    from bs4.element import Comment as C_, CData, Declaration, ProcessingInstruction
    for n in list(sp.find_all(string=lambda x: isinstance(x, (C_, CData, Declaration, ProcessingInstruction)))): n.extract()


def scan(html, allow_form=False):
    """The cleaned text, checked once more as text."""
    m = re.search(FORBID % ("" if allow_form else "|form|textarea|style"), html, re.I)   # a ready block (trusted maker) has its own form, text box, SVG style
    if m: raise Bad("That HTML holds something pages may not have here (%s). Write it without scripts, embeds, styles or comments." % m.group(0)[:30])
    return html


def strict_clean(html):
    """HTML an outside AI wrote → safe markup, or a refusal."""
    import gssafe
    sp = soup_of(html or "")
    _drop_comments(sp)
    for t in list(sp.find_all(True)):
        if getattr(t, "decomposed", False): continue
        if (t.name or "").lower().split(":")[-1] in STRICT_DROP: t.decompose()
    gssafe.clean_tree(sp)
    for t in sp.find_all(True):
        for a in [a for a in t.attrs if a.lower() in ("action", "formaction", "srcdoc", "http-equiv", "style") and (a.lower() != "style" or re.search(r"(?i)url\s*\(\s*['\"]?\s*(?:[a-z][a-z0-9+.-]*:|//)", str(t.attrs[a])))]: del t[a]
    return scan(str(sp))


def block_clean(html):
    """A Blocks-panel maker's output (trusted code, settings from the AI): the site's sanitiser + the text scan, forms allowed."""
    import gssafe
    sp = soup_of(html or ""); _drop_comments(sp); gssafe.clean_tree(sp)
    for t in sp.find_all("form"):
        for a in ("action", "formaction"): t.attrs.pop(a, None)
    return scan(str(sp), allow_form=True)


def _clean_inline(frag, allow_classes=True):
    """Rich text: only simple inline markup survives (no scripts, styles, handlers or other tags)."""
    s = soup_of(frag)
    _drop_comments(s)
    for el in list(s.find_all(True)):
        if el.name not in INLINE_OK:
            el.unwrap() if el.name not in ("script", "style", "iframe", "object", "embed", "template", "noscript") else el.decompose(); continue
        for a in list(el.attrs):
            v = el.get(a)
            if el.name == "a" and a in ("href", "target", "rel"):
                if a == "href" and not _href_ok(v): del el[a]
                continue
            if a == "class" and allow_classes:
                el["class"] = [c for c in (v or []) if re.fullmatch(r"(gse|gs-ts)-[A-Za-z0-9_-]{1,40}", c)]
                if not el["class"]: del el["class"]
                continue
            if a == "data-gs-id" and GE.ok_id(v): continue
            del el[a]
        if el.name == "a" and el.get("target") == "_blank": el["rel"] = "noopener"
    return s


def input_css_ok(v):
    """Stricter than the editor's own check, for values an outside AI sends: no pictures, fonts or anything else from
    another site (image-set("https://…"), image(), cross-fade(), src(), a quoted address)."""
    t = GE.jss(v)
    return not re.search(r"(?i)\b(image-set|image|cross-fade|src|element)\s*\(|['\"]\s*(?:https?:|data:|ftp:|file:|blob:|//)|\burl\s*\(\s*['\"]?\s*//", t)


def _href_ok(h):
    h = str(h or "").strip()
    if not h or len(h) > 1000 or re.search(r"[\s<>\"']", h): return False
    if re.match(r"(?i)^(javascript|data|vbscript|file):", h): return False
    return bool(re.match(r"(?i)^(https?://|mailto:|tel:|#|/|\.\.?/|[A-Za-z0-9_\-][A-Za-z0-9_\-./?=&%#]*$)", h))


def _set_text(el, text):
    text = str(text if text is not None else "")
    if len(text) > 20000: raise Bad("That text is too long.")
    if any(c.name not in ("br",) for c in el.find_all(True)):
        raise Bad("This element holds other elements (styled words, icons…): change one of its children (page_tree), or use set_rich_text.")
    el.clear()
    for n, line in enumerate(text.split("\n")):
        if n: el.append(BeautifulSoup("<br>", "html.parser").br)
        if line: el.append(NavigableString(line))
    if el.get("data-gs-sample") is not None: del el["data-gs-sample"]


def _tagname(t): return t if re.fullmatch(r"[a-z][a-z0-9]{0,10}", t or "") else None


def _mk(s, tag, attrs=None, text=None):
    el = s.new_tag(tag)
    for k, v in (attrs or {}).items(): el[k] = v
    if text: el.string = text
    return el


def _guard_delete(el):
    if el.name in ("body", "html", "head"): raise Bad("That can't be deleted.")
    par = el.parent
    if el.name == "details" and par is not None and par.get("data-gs-faq") is not None and len([c for c in kids(par) if c.name == "details"]) <= 1:
        raise Bad("A FAQ keeps at least one question. Delete the whole FAQ instead.")
    if par is not None and "gs-sl-track" in (par.get("class") or []) and len(kids(par)) <= 1: raise Bad("A slider keeps at least one slide.")
    if par is not None and par.get("data-gs-ticker") is not None and len(kids(par)) <= 1: raise Bad("A ticker keeps at least one item.")
    if el.get("data-gs-generated") is not None: raise Bad("This is a CMS item shown from the collection: delete the item with cms_items instead.")
    if el.get("data-gs-item") is not None: raise Bad(DESIGN_MSG)
    if _design_top(el) and len(kids(par)) <= 1: raise Bad(DESIGN_MSG)


DESIGN_MSG = "This is a CMS list's item design: every item is shown with it. Change what's inside it, or delete the whole list instead."


def _design_top(el):
    """A top element of a CMS list's item design (each one is a piece every item is shown with: one more or one fewer changes
    every item on the page)."""
    par = el.parent
    return par is not None and par.name == "template" and par.get("data-gs-item") is not None


def _is_section(el, body):
    if el.get("data-gs-section") is not None: return True
    return el.parent is body and el.name in ("section", "header", "footer", "article", "aside", "nav", "div")


def _reid(s, root, edits):
    """inspector.js reId: every data-gs-id in a copy gets a fresh one; its styles are copied to it."""
    mp = {}
    for el in [root] + list(root.find_all(True)):
        i = gid(el)
        if not i: continue
        n = new_id(s, edits)
        el["data-gs-id"] = n
        el["class"] = [("gse-" + n) if c == "gse-" + i else c for c in (el.get("class") or [])]
        if i in edits: edits[n] = copy.deepcopy(edits[i])
        mp[i] = n
        if el.get("data-gs-iid") is not None: del el["data-gs-iid"]     # interact.js GI.fresh: no twin targets
    for n in mp.values():                       # a part's hover tied to a button inside the copy follows the copy's button
        hp = (edits.get(n) or {}).get("hovParent")
        if isinstance(hp, str) and hp.startswith(".gse-") and hp[5:] in mp: edits[n]["hovParent"] = ".gse-" + mp[hp[5:]]


def _where(s, ref_el, where, new):
    if where == "before": ref_el.insert_before(new)
    elif where == "after": ref_el.insert_after(new)
    elif where == "inside_start": ref_el.insert(0, new)
    elif where in ("inside", "inside_end", None, ""):
        if ref_el.name in VOID: raise Bad("Nothing can go inside a %s." % ref_el.name)
        ref_el.append(new)
    else: raise Bad("where must be before, after, inside or inside_start.")


SHAPE_LOOK = {"rect": {"width": "160px", "height": "160px", "max-width": "100%", "background-color": "#d9d9d9", "flex-shrink": "0"},
              "circle": {"width": "160px", "height": "160px", "max-width": "100%", "background-color": "#d9d9d9", "border-radius": "50%", "flex-shrink": "0"},
              "line": {"width": "240px", "height": "2px", "max-width": "100%", "background-color": "currentColor", "flex-shrink": "0"}}
DIV_LOOK = {"display": "flex", "flex-direction": "column", "gap": "16px", "padding": "24px", "min-height": "120px", "width": "100%",
            "box-sizing": "border-box", "border-radius": "12px", "background-color": "rgba(0, 0, 0, 0.04)"}
# a new image has no corner rounding of its own (QA 2026-11-22 B8): the site's corners show; shapes.js looks("image") is the same
IMG_LOOK = {"width": "480px", "max-width": "100%", "height": "auto", "object-fit": "cover", "display": "block", "flex-shrink": "0"}
PLACEHOLDER = ("data:image/svg+xml,%3Csvg%20xmlns%3D%22http%3A%2F%2Fwww.w3.org%2F2000%2Fsvg%22%20width%3D%22800%22%20height%3D%22560%22%20viewBox%3D%220%200%20800%20560%22%3E"
               "%3Crect%20width%3D%22800%22%20height%3D%22560%22%20fill%3D%22%23E8E8EC%22%2F%3E%3C%2Fsvg%3E")
USER_LIMIT = 150


def _inline_style_drop(el, props, desk=None):
    """setProp: a value the element also has in its own style="" would fight the edit — it moves into the edits (its
    desktop bucket keeps it, so other devices still see it)."""
    st = el.get("style")
    if not st: return
    for d in st.split(";"):
        k, _, v = d.partition(":"); k = k.strip().lower(); v = v.strip()
        if k in props and desk is not None and v and k not in desk and GE.css_ok(k, v): desk[k] = v
    keep = [d for d in st.split(";") if d.strip() and d.split(":")[0].strip().lower() not in props]
    if keep: el["style"] = ";".join(x.strip() for x in keep)
    else: del el["style"]


# ---------------------------------------------------------------- apply a list of operations
def apply(html, css_text, ops, page="index.html", sanitize=None, allow_code=False, site=None, allow_embed=False):
    sanitize = strict_clean                           # always (security review 2026-11-11: no caller can switch it off)
    _PINS.clear(); _CTX.clear(); _CTX.update(site=site, page=page or "index.html")
    """→ {html, css, html_changed, css_changed, results:[…], ver}. Every op is checked first; one bad op = nothing changes."""
    s = soup_of(html); body = body_of(s)
    edits, devs = GE.load(css_text or "")
    dev_ids = {d["id"] for d in devs}
    results = []; changed = {"html": False, "css": False}; blocks = []
    if not isinstance(ops, list) or not ops: raise Bad("Give ops: a list of changes.")
    if len(ops) > 200: raise Bad("At most 200 changes in one call.")
    if sum(1 for o in ops if isinstance(o, dict) and (o.get("kind") == "block" or o.get("op") == "block_set")) > 10: raise Bad("At most 10 blocks in one call.")

    # every "t:" (position) ref is looked up BEFORE anything changes — an earlier change in the batch moves positions — and
    # the element gets its own data-gs-id, so the next call can use a ref that never moves
    pinned = {}; _find = globals()["find"]
    for op in ops if isinstance(ops, list) else []:
        if not isinstance(op, dict): continue
        for k in ("ref", "to_ref", "from_ref", "open_from", "class_like", "parent"):
            v = op.get(k)
            if isinstance(v, str) and v.startswith("t:") and v not in pinned: pinned[v] = _find(s, v)
        for k in ("refs", "to_refs"):
            for v in op.get(k) or []:
                if isinstance(v, str) and v.startswith("t:") and v not in pinned: pinned[v] = _find(s, v)
    def find(s_, ref):                                   # noqa: F811 (the batch's own lookup)
        return pinned[ref] if isinstance(ref, str) and ref in pinned else _find(s_, ref)
    for v, el in pinned.items():
        if el is not body: id_of(s, el, edits); changed["html"] = True

    def bucket(i, dev):
        dev = dev or "desktop"
        if dev != "hover" and dev not in dev_ids: raise Bad("Unknown device %s (devices: %s)." % (dev, ", ".join(sorted(dev_ids))))
        return edits.setdefault(i, {}).setdefault(dev, {})

    for n, op in enumerate(ops):
        if not isinstance(op, dict) or not isinstance(op.get("op"), str): raise Bad("Change %d needs an op." % (n + 1))
        o = op["op"]; r = {"op": o}
        try:
            if o in ("style", "hover"):
                refs = op.get("refs") or ([op["ref"]] if op.get("ref") else [])
                if not refs: raise Bad("style needs ref or refs.")
                if len(refs) > 100: raise Bad("At most 100 elements in one style change.")
                dev = "hover" if o == "hover" else (op.get("device") or "desktop")
                sets = op.get("set") or {}; resets = op.get("reset") or []
                if not isinstance(sets, dict) or not isinstance(resets, list): raise Bad("set must be an object, reset a list.")
                badp = [k for k, v in sets.items() if v not in (None, "") and not (GE.css_ok(k, v) and input_css_ok(v))]
                if badp: raise Bad("These style values aren't allowed: %s (no ; { } < >, comments, scripts or pictures from other sites)." % ", ".join(badp[:6]))
                out = []
                # styles first (2026-11-14): a colour becomes a colour style (an existing one, else a new named one
                # in the Style panel); font size, weight, family, line height and letter spacing only come from text styles
                # (outside illustrations)
                txt_ = [k for k, v in sets.items() if v not in (None, "") and k.strip().lower() in ("font-size", "font-weight", "font-family", "line-height", "letter-spacing", "font") and "var(" not in str(v)]
                if site and sets:
                    import gslink
                    pal_ = gslink.palette(site); made_ = []
                    sets = {k: (gslink.link_value(site, k, str(v), made_, pal_) if v not in (None, "") else v) for k, v in sets.items()}
                    if made_: r["new_colour_styles"] = made_
                for rf in refs:
                    el = find(s, rf)
                    gk_ = _hover_group(s, el, op, edits) if o == "hover" else None
                    if gk_: i = el.get("data-gs-id") or gk_                # a group record needs no id on the element
                    else: i = id_of(s, el, edits); changed["html"] = True
                    if txt_ and site:
                        import gslink
                        if not gslink.is_art(el): raise Bad("Text sizes and fonts come from text styles (%s). Make the style first: theme_set with "
                                                            "text {\"u-<name>\": {\"name\": \"<Name>\", \"size\": \"40px\", \"weight\": \"600\"}} (or change the h1/h2/h3/p/button style), "
                                                            "then apply_text_style {ref, style: \"u-<name>\"}. Hand-set text values are only for illustrations." % ", ".join(txt_))
                    if gk_:
                        # every button like this one (the builder's "All N like this"): a group record, kept by its classes
                        b = edits.setdefault(gk_, {}).setdefault("hover", {})
                        r.setdefault("hover_group", {})[i] = {"key": gk_, "buttons": edits[gk_]["hovSel"], **({"part": edits[gk_]["hovChild"]} if edits[gk_].get("hovChild") else {})}
                    else:
                        b = bucket(i, dev)
                    if o == "hover" and not gk_:
                        hp_ = _hover_parent(s, el, i, op, edits, find, id_of)
                        if hp_: r.setdefault("hover_parent", {})[i] = hp_     # tells the caller: this part follows that button's hover
                    was_pinned_ = o == "style" and (_pinned_anywhere(el, edits) or _css_placed(s, el))
                    if o == "style":
                        let_ = _edge_switch(el, i, dev, sets, edits, devs)
                        if let_: r.setdefault("edge_switched", {})[i] = let_
                    if op.get("reset_all"): b.clear()
                    for k in resets: b.pop(k, None)
                    for k, v in sets.items():
                        if v in (None, ""): b.pop(k, None)
                        else:
                            # a shorthand clears the sides it covers that this call doesn't set (newest wins; inspector.js setProp)
                            if k in GE.DROP_SH:
                                for x in [x for x in b if GE.covers(k, x) and x not in sets]: b.pop(x, None)
                            b[k] = GE.jss(v)
                    if dev == "desktop" and el.get("data-gs-alt") is not None and str(sets.get("background-image") or "").strip() and "url(" not in str(sets.get("background-image")):
                        import gsalt; gsalt.clear(el)           # B17: a picture taken away takes its description with it (review #12)
                    if gk_:
                        if not b: edits[gk_].pop("hover", None)
                        if not edits[gk_].get("hover") and (edits[gk_].get("hovChild") or not op.get("scope") == "all"): edits.pop(gk_, None)
                        out.append(i); continue
                    _inline_style_drop(el, set(sets), None if dev == "desktop" else edits[i].setdefault("desktop", {}))
                    if not b: edits[i].pop(dev, None)
                    if o == "style" and str(sets.get("position") or "").strip().lower() == "absolute":
                        r.setdefault("placed_inside", {})[i] = _placed_inside(s, el, edits, bucket, body, was_pinned=was_pinned_)
                    out.append(i)
                changed["css"] = True; r["refs"] = out
            elif o == "set_text":
                el = find(s, op.get("ref")); _set_text(el, op.get("text")); changed["html"] = True
            elif o == "set_rich_text":
                el = find(s, op.get("ref"))
                frag = _clean_inline(str(op.get("html") or ""))
                scan(str(frag)); frag = soup_of(str(frag))
                el.clear()
                for c in list(frag.contents): el.append(c)
                if el.get("data-gs-sample") is not None: del el["data-gs-sample"]
                changed["html"] = True
            elif o == "set_tag":
                el = find(s, op.get("ref")); t = str(op.get("tag") or "").lower()
                if t not in TAGS_OK or el.name not in TAGS_OK + ("div", "span"): raise Bad("Tags: h1–h6 or p, on a text element.")
                if t == "h1" and el.name != "h1" and s.find("h1"): r["note"] = "This page now has more than one H1; search engines prefer one."
                el.name = t; changed["html"] = True
            elif o == "set_link":
                el = find(s, op.get("ref"))
                if op.get("remove"):
                    if el.name == "a":
                        el.name = "span"
                        for a in ("href", "target", "rel"): el.attrs.pop(a, None)
                    else:
                        a_ = el.find_parent("a")
                        if a_: a_.unwrap()
                    changed["html"] = True
                else:
                    h = _link_target(op, page)
                    a = el if el.name == "a" else None
                    if not a and el.name == "button":
                        el.name = "a"; a = el; el.attrs.pop("type", None)
                    if not a:
                        a = el.find_parent("a")
                        if not a:
                            a = s.new_tag("a"); el.wrap(a)
                    a["href"] = h
                    if op.get("new_tab"): a["target"] = "_blank"; a["rel"] = "noopener"
                    elif "new_tab" in op: a.attrs.pop("target", None); a.attrs.pop("rel", None)
                    changed["html"] = True; r["href"] = h
            elif o == "set_image":
                el = find(s, op.get("ref"))
                fo = _focus(op.get("focus")) if op.get("focus") not in (None, "") else None
                if el.name != "img":
                    im = el.find("img")
                    # a box with a background picture (B17/B18): its description and focus; a new picture is still a style
                    if not im and not op.get("src") and ("alt" in op or fo):
                        import gsalt
                        if "alt" in op:
                            if el.get("data-gs-alt") is None and (el.get("aria-labelledby") is not None or (el.get("aria-label") is not None and el.get("role") != "img")):
                                raise Bad("That box already has its own label (aria-label); change it with set_attr if needed.")
                            gsalt.apply(el, str(op.get("alt") or "")[:300])
                        if fo:
                            i = id_of(s, el, edits); bucket(i, op.get("device"))["background-position"] = fo; changed["css"] = True
                        changed["html"] = True; r["background"] = True
                        results.append(r); continue
                    if not im: raise Bad("That element isn't an image (and holds none). For a background picture use style background-image.")
                    el = im
                if op.get("src"):
                    src = str(op["src"])
                    if not _src_ok(src):
                        raise Bad("Use a site path from media_upload (images/…).")
                    el["src"] = _rel(src, page)
                    for a in ("srcset", "sizes", "data-gs-placeholder"): el.attrs.pop(a, None)
                    pic = el.find_parent("picture")
                    if pic:
                        for so in pic.find_all("source"): so.decompose()
                if "alt" in op: el["alt"] = str(op.get("alt") or "")[:300]
                if op.get("fit") in ("cover", "contain"):
                    i = id_of(s, el, edits); bucket(i, "desktop")["object-fit"] = op["fit"]; changed["css"] = True
                if fo:
                    i = id_of(s, el, edits); bucket(i, op.get("device"))["object-position"] = fo; changed["css"] = True
                changed["html"] = True
            elif o == "set_attr":
                el = find(s, op.get("ref")); a = str(op.get("name") or "").lower(); v = op.get("value")
                if a not in SAFE_ATTR_NAMES: raise Bad("Only these can be set: %s." % ", ".join(sorted(SAFE_ATTR_NAMES)))
                if v in (None, False): el.attrs.pop(a, None)
                else:
                    v = str(v)[:300]
                    if a == "id" and not re.fullmatch(r"[A-Za-z][\w-]{0,60}", v): raise Bad("An id is letters, digits, - and _.")
                    el[a] = v
                changed["html"] = True
            elif o == "set_variants":                     # a text that changes with a price switch (gsswitch.js; features.json)
                el = find(s, op.get("ref")); vals = op.get("values")
                if not isinstance(vals, dict) or not 2 <= len(vals) <= 4: raise Bad("values: one text per switch state, e.g. {\"monthly\": \"$12\", \"yearly\": \"$9\"}.")
                clean = {}
                for k, v in vals.items():
                    k = re.sub(r"[^a-z0-9-]+", "-", str(k).lower()).strip("-")[:20]
                    if not k or k.startswith("gs"): raise Bad("A state name is letters, like monthly or yearly.")
                    clean[k] = re.sub(r"\s+", " ", str(v if v is not None else "")).strip()[:200]
                if el.find(True) is not None and not el.get_text(strip=True): raise Bad("Give the element that holds the words (a span or the price text itself).")
                box = el.find_parent(attrs={"data-gs-section": True}) or body
                on = box.select_one("[data-gs-set].is-on") or box.select_one('[data-gs-set][aria-pressed="true"]')
                cur = on.get("data-gs-set") if on is not None and on.get("data-gs-set") in clean else next(iter(clean))
                for k, v in clean.items(): el["data-" + k] = v
                if el.find(True) is None: _set_text(el, clean[cur])
                else:                                         # a price with a <small>/mo</small>: only its first words change
                    tn = next((c for c in el.children if isinstance(c, NavigableString) and c.strip()), None)
                    if tn is not None: tn.replace_with(NavigableString(re.sub(r"\S[\s\S]*\S|\S", lambda m: clean[cur], str(tn), count=1)))
                changed["html"] = True
            elif o == "rename_layer":
                el = find(s, op.get("ref")); v = re.sub(r"[<>\"]", "", str(op.get("name") or "")).strip()[:40]
                if v: el["data-gs-name"] = v
                else: el.attrs.pop("data-gs-name", None)
                changed["html"] = True
            elif o in ("hide", "show"):
                el = find(s, op.get("ref"))
                dev = op.get("device")
                if dev and dev != "all":
                    i = id_of(s, el, edits); b = bucket(i, dev)
                    if o == "hide": b["display"] = "none"
                    else: b.pop("display", None); b.pop("--gs-disp", None)
                    changed["css"] = True; changed["html"] = True
                else:
                    if o == "hide": el["hidden"] = ""
                    else:
                        el.attrs.pop("hidden", None)
                        i_ = gid(el)
                        for b_ in (edits.get(i_) or {}).values() if i_ else []:
                            if isinstance(b_, dict) and b_.get("display") == "none": b_.pop("display", None); b_.pop("--gs-disp", None); changed["css"] = True
                    changed["html"] = True
            elif o == "insert":
                ref_el = find(s, op.get("ref") or "body"); where = op.get("where") or "inside"
                kind = str(op.get("kind") or "")
                if len(s.find_all(attrs={"data-gs-user": True})) >= USER_LIMIT: raise Bad("This page already has %d added pieces (the limit)." % USER_LIMIT)
                new, look = _make(s, kind, op, page, allow_code, sanitize)
                if new is None: raise Bad("Unknown kind.")
                if kind == "block" and str(op.get("block")).startswith("pop"):
                    body.append(new)
                    if op.get("open_from"):
                        a_ = find(s, op["open_from"])
                        if a_.name == "a": a_["href"] = "#" + (new.get("id") or "")
                elif kind == "block" and str(op.get("block")).startswith("form") and ref_el.find_parent("form") is not None:
                    raise Bad("A form can't go inside another form.")
                elif kind == "section":
                    tgt = ref_el
                    while tgt is not body and tgt.parent is not None and tgt.parent is not body and not _is_section(tgt, body): tgt = tgt.parent
                    if tgt is body or tgt.parent is None or tgt.name in ("html", "[document]"): body.append(new)
                    else: _where(s, tgt, where if where in ("before", "after") else "after", new)
                else:
                    if ref_el.find_parent(attrs={"data-gs-collection": True}) is not None or ref_el.get("data-gs-generated") is not None:
                        raise Bad("Pieces can't be added inside a CMS list (change its item design or the collection instead).")
                    _where(s, ref_el, where, new)
                if isinstance(new, Tag) and kind != "section": id_of(s, new, edits)
                if isinstance(new, Tag) and gid(new) and look: bucket(gid(new), "desktop").update(look); changed["css"] = True
                changed["html"] = True
                r["ref"] = ("section:" + new["data-gs-section"]) if kind == "section" else ref_of(new, body)
            elif o == "duplicate":
                el = find(s, op.get("ref"))
                if el is body: raise Bad("Pick an element, not the page.")
                if el.get("data-gs-item") is not None or _design_top(el): raise Bad(DESIGN_MSG + " (Add items with cms_items.)")
                cp = copy.copy(el); _reid(s, cp, edits)
                if cp.get("data-gs-section"): cp["data-gs-section"] = cp["data-gs-section"] + "-copy"
                el.insert_after(cp); changed["html"] = changed["css"] = True; r["ref"] = ref_of(cp, body)
            elif o == "delete":
                el = find(s, op.get("ref")); _guard_delete(el); el.decompose(); changed["html"] = True
            elif o in ("move", "move_up", "move_down"):
                el = find(s, op.get("ref"))
                if o == "move":
                    to = find(s, op.get("to_ref")); where = op.get("where") or "after"
                    if to is el or el in to.parents: raise Bad("An element can't go inside itself.")
                    if _is_section(el, body) and where not in ("before", "after"): raise Bad("Sections move only before or after other sections.")
                    if to.find_parent(attrs={"data-gs-collection": True}) is not None or el.find_parent(attrs={"data-gs-collection": True}) is not None:
                        raise Bad("Nothing moves into or out of a CMS list.")
                    el.extract(); _where(s, to, where, el)
                else:
                    sib = [c for c in kids(el.parent)]; k = _idx(sib, el)
                    j = k - 1 if o == "move_up" else k + 1
                    if 0 <= j < len(sib):
                        other = sib[j]; el.extract()
                        (other.insert_before if o == "move_up" else other.insert_after)(el)
                changed["html"] = True; r["ref"] = ref_of(el, body)
            elif o == "copy_from":
                src_html = str(op.get("html") or "")
                if not src_html: raise Bad("copy_from needs the element's html (from element_get on the other page or site).")
                frag = sanitize(src_html) if sanitize else src_html
                fs = soup_of(frag); top = [c for c in fs.contents if isinstance(c, Tag)]
                if len(top) != 1: raise Bad("Give exactly one element.")
                cp = top[0].extract(); src_edits = op.get("styles") or {}
                for el in [cp] + list(cp.find_all(True)):
                    i = gid(el)
                    if i and isinstance(src_edits.get(i), dict): edits.setdefault(i, copy.deepcopy(src_edits[i]))
                _reid(s, cp, edits)
                _where(s, find(s, op.get("ref") or "body"), op.get("where") or "after", cp)
                changed["html"] = changed["css"] = True; r["ref"] = ref_of(cp, body)
            elif o == "paste_style":
                src = find(s, op.get("from_ref")); si = gid(src)
                for rf in op.get("to_refs") or []:
                    el = find(s, rf); i = id_of(s, el, edits)
                    edits[i] = copy.deepcopy(edits.get(si) or {}) if si else {}
                changed["html"] = changed["css"] = True
            elif o == "wrap":
                refs = op.get("refs") or []
                els = [find(s, x) for x in refs]
                if not els: raise Bad("wrap needs refs.")
                par = els[0].parent
                if any(e.parent is not par for e in els): raise Bad("Only elements that sit side by side in the same parent can be wrapped together.")
                if any(_is_section(e, body) for e in els): raise Bad("Sections can't be wrapped.")
                order = sorted(els, key=lambda e: _idx(kids(par), e))
                box = s.new_tag("div"); i = new_id(s, edits)
                box["data-gs-id"] = i; box["class"] = ["gse-" + i]; box["data-gs-stack"] = ""; box["data-gs-name"] = "Stack"
                order[0].insert_before(box)
                for e in order: box.append(e.extract())
                look = {"display": "flex", "flex-direction": "row" if op.get("direction") == "row" else "column",
                        "gap": GE.jss(op.get("gap") or "16px"), "align-items": op.get("align") or ("center" if op.get("direction") == "row" else "stretch")}
                if not all(GE.css_ok(k, v) for k, v in look.items()): raise Bad("Bad gap or align value.")
                bucket(i, "desktop").update(look)
                if hold_pinned(s, box, edits, bucket): r["position"] = "relative"     # a new stack holds what is pinned in it
                changed["html"] = changed["css"] = True; r["ref"] = i
                r["note"] = "Wrapped. The browser editor also re-measures every device; check the page on tablet and phone (page_screenshot)."
            elif o == "unwrap":
                el = find(s, op.get("ref"))
                if el.get("data-gs-stack") is None: raise Bad("Only a stack can be unwrapped.")
                if _design_top(el): raise Bad(DESIGN_MSG)
                el.unwrap(); changed["html"] = True
            elif o == "apply_text_style":
                el = find(s, op.get("ref")); key = str(op.get("style") or "")
                cls = [c for c in (el.get("class") or []) if not c.startswith("gs-ts-")]
                if key:
                    if not re.fullmatch(r"[A-Za-z0-9_-]{1,40}", key): raise Bad("Unknown text style.")
                    cls.append("gs-ts-" + key)
                el["class"] = cls
                if not cls: del el["class"]
                changed["html"] = True
            elif o == "effects":
                fx = op.get("fx")
                # the whole site's feel + page change can ride along (fx.site; gsfeatures.py fx … body '{"site":{…}}')
                if isinstance(fx, dict) and isinstance(fx.get("site"), dict):
                    _site_motion(edits, fx["site"]); changed["css"] = True
                    fx = {k: v for k, v in fx.items() if k != "site"}
                    if not fx: continue
                el = find(s, op.get("ref")); i = id_of(s, el, edits)
                if fx in (None, {}): edits.get(i, {}).pop("fx", None)
                else:
                    if not isinstance(fx, dict): raise Bad("fx must be an object.")
                    sid = None
                    if isinstance(fx.get("scene"), dict) and _isin(fx["scene"].get("type"), GE.SCENES):
                        pin = fx["scene"].get("type") != "stack"
                        if el.name != "section" and not el.has_attr("data-gs-section"): raise Bad("Scenes go on a section (ref of a <section>).")
                        if pin and len([c for c in el.find_all(True, recursive=False) if c.name not in ("script", "style", "br", "template")]) != 1:
                            raise Bad("Fly through, gallery and zoom need a section with exactly one inner block (wrap its parts in one box first).")
                        it = _scene_items(s, el, fx["scene"].get("items"), find, pin, fx["scene"]["type"])
                        if it is None: raise Bad("No group of items to move in this section (a scene needs a row or grid of pictures / cards).")
                        sid = id_of(s, it, edits)
                    edits.setdefault(i, {})["fx"] = _clean_fx(fx, sid)
                tok = GE.fx_tokens(edits.get(i, {}).get("fx"))
                if tok: el["data-gs-fx"] = tok
                else: el.attrs.pop("data-gs-fx", None)
                _fx_tags(s, edits)
                changed["html"] = changed["css"] = True
            elif o == "site_motion":                       # the whole site (Motion panel step 2): one feel + the page change
                _site_motion(edits, op); changed["css"] = True
                if GE.site_motion(edits).get("smooth") is True: _fx_tags(s, edits); changed["html"] = True
            elif o == "decoration":
                el = find(s, op.get("ref")); i = id_of(s, el, edits)
                w = op.get("which")
                if w not in ("before", "after"): raise Bad("which: before or after.")
                dev = op.get("device") or "desktop"
                if dev not in dev_ids: raise Bad("Unknown device.")
                per = edits.setdefault(i, {}).setdefault("deco", {}).setdefault(w, {}).setdefault(dev, {})
                for k, v in (op.get("set") or {}).items():
                    if v in (None, ""): per.pop(k, None)
                    elif GE._deco_safe(k, v) and input_css_ok(v): per[k] = GE.jss(v)
                    else: raise Bad("Value not allowed for %s." % k)
                changed["css"] = changed["html"] = True
            elif o == "devices" and "list" not in op and "auto_text" in op:     # only the Auto text switch (G3 phase 2)
                if not isinstance(op["auto_text"], bool): raise Bad("auto_text is true or false.")
                s0 = edits.get("gs-site") if isinstance(edits.get("gs-site"), dict) else {}
                edits["gs-site"] = dict(s0, auto=dict(s0.get("auto") if isinstance(s0.get("auto"), dict) else {}, text=1 if op["auto_text"] else 0))
                changed["css"] = True; r["auto_text"] = op["auto_text"]
            elif o == "devices":
                L = GE.dev_clean(op.get("list"))
                keep = {d["id"] for d in L}
                for e in edits.values():
                    for b in [b for b in list(e) if re.fullmatch(r"tablet|phone|c[1-9]", b) and b not in keep]: e.pop(b, None)
                    for per in (e.get("deco") or {}).values():
                        if isinstance(per, dict):
                            for b in [b for b in list(per) if re.fullmatch(r"tablet|phone|c[1-9]", b) and b not in keep]: per.pop(b, None)
                devs[:] = L; dev_ids = keep; changed["css"] = True; r["devices"] = L
            elif o == "interactions":
                el = find(s, op.get("ref")); rules = op.get("rules") or []
                parts = []
                for ru in rules:
                    if not isinstance(ru, dict) or ru.get("trigger") not in ("click", "hover") or ru.get("action") not in ("toggle", "show", "hide", "scroll", "close"): raise Bad("Each rule: {trigger: click|hover, action: toggle|show|hide|scroll|close, target: ref|self}.")
                    tgt = ru.get("target") or "self"
                    if tgt != "self":
                        te = find(s, tgt)
                        iid = te.get("data-gs-iid") or new_id(s, edits)
                        te["data-gs-iid"] = iid
                        if ru["action"] in ("show", "toggle"): te["data-gs-start"] = "hidden"
                        tgt = iid
                    parts.append("%s %s %s" % (ru["trigger"], ru["action"], tgt))
                if parts: el["data-gs-on"] = ",".join(parts)
                else: el.attrs.pop("data-gs-on", None)
                changed["html"] = True; r["note"] = "Saved. The builder adds its small interaction script the next time the page is opened there."
            elif o == "set_component":
                el = find(s, op.get("ref"))
                if op.get("unlink"): el["data-gs-own"] = ""
                else: el["data-gs-part"] = "new"; r["component_label"] = str(op.get("label") or "Component")[:40]
                changed["html"] = True
            elif o == "set_cms_attr":                       # editor.js cmsConnect: an element of the item design tied to a field
                el = find(s, op.get("ref")); a = op.get("name"); v = str(op.get("value") or "")
                if a not in ("data-gs-field", "data-gs-link", "data-gs-bg", "data-gs-if", "data-gs-color", "data-gs-bgcolor", "data-gs-near", "data-gs-count"): raise Bad("Unknown CMS tie.")
                if a == "data-gs-near" and v not in ("", "prev", "next"): raise Bad("data-gs-near is prev or next.")
                if a == "data-gs-field" and v.startswith("count__"):     # cms_bind bind_field "count__tools__categories"
                    import gscms
                    if gscms.count_spec(v): a = "data-gs-count"        # ("count__name" = a reference field called count: a field)
                if a == "data-gs-count" and v:                  # count of linked items (2026-12-04): "tools.categories"
                    import gscms
                    cs_ = gscms.count_spec(v)
                    if not cs_: raise Bad("A count is <collection>.<reference field>, e.g. tools.categories (or count__tools__categories).")
                    v = "%s.%s" % cs_
                if a in ("data-gs-field", "data-gs-count", "data-gs-near") and v:      # one text tie per layer (like the builder's cmsConnect)
                    for o_ in ("data-gs-field", "data-gs-count", "data-gs-near"):
                        if o_ != a: el.attrs.pop(o_, None)
                if not (el.find_parent("template") is not None or el.find_parent(attrs={"data-gs-collection": True}) is not None
                        or op.get("item_page") or Path(page).name.startswith("_")):     # an item page layout (cms detail)
                    raise Bad("That element isn't inside a CMS list's item design (make the list first, then tie elements inside its template).")
                if a == "data-gs-link": el[a] = v if v in ("prev", "next") else ""       # Previous / Next item (item pages, 2026-11-17)
                elif v: el[a] = v
                else: el.attrs.pop(a, None)
                changed["html"] = True
            elif o == "make_cms_list":                      # editor.js makeCmsList: the first card becomes the design of every card
                box = find(s, op.get("ref")); coll = str(op.get("collection") or "")
                if not re.fullmatch(r"[a-z0-9_-]{1,40}", coll): raise Bad("Give an existing collection name.")
                if box.find_parent(attrs={"data-gs-collection": True}) is not None or box.get("data-gs-collection"): raise Bad("That is already a CMS list.")
                cards = [c for c in kids(box) if c.name not in ("template",)]
                if not cards: raise Bad("That box has no cards in it.")
                design = copy.copy(cards[0]); _reid(s, design, edits)
                t = s.new_tag("template"); t["data-gs-item"] = ""; t.append(design)
                for c in cards: c.decompose()
                box.insert(0, t); box["data-gs-collection"] = coll
                changed["html"] = changed["css"] = True; r["design_ref"] = ref_of(design, body)
                r["note"] = "Now tie the design's parts to fields with cms_bind bind_field (refs inside the template)."
            elif o == "cms_list_settings":
                box = find(s, op.get("ref"))
                if box.get("data-gs-collection") is None: raise Bad("That isn't a CMS list.")
                for k, a in (("sort", "data-gs-sort"), ("filter", "data-gs-filter"), ("limit", "data-gs-limit"), ("skip", "data-gs-skip"), ("empty", "data-gs-empty")):
                    if k in op:
                        v = op[k]
                        if v in (None, ""): box.attrs.pop(a, None)
                        else: box[a] = re.sub(r"[<>\"]", "", str(v))[:600 if k == "filter" else 200]   # several filter conditions (2026-11-14)
                        if k in ("sort", "filter"): box.attrs.pop("data-gs-only", None)
                if "not_current" in op:
                    if op["not_current"]: box["data-gs-not-current"] = ""
                    else: box.attrs.pop("data-gs-not-current", None)
                changed["html"] = True
            elif o == "look_swap":                          # editor.js swapLook + looksCss: another look of the section, from /__looks
                el = find(s, op.get("ref")); key = el.get("data-gs-section") or op.get("key")
                lh = str(op.get("html") or "")
                top = [c for c in soup_of(sanitize(lh) if sanitize else lh).contents if isinstance(c, Tag)]
                if len(top) != 1: raise Bad("No look to put in.")
                new = top[0].extract()
                if key and not new.get("data-gs-section"): new["data-gs-section"] = key
                el.replace_with(new)
                if op.get("css") and s.head and not s.head.find("link", href=re.compile(r"(^|/)assets/gs-looks\.css(\?|$)")):
                    l = s.new_tag("link", rel="stylesheet", href=_rel("assets/gs-looks.css", page))
                    ed = s.head.find("link", href=re.compile(r"gs-edits\.css"))
                    (ed.insert_before if ed else s.head.append)(l)
                changed["html"] = True; r["ref"] = ("section:" + new["data-gs-section"]) if new.get("data-gs-section") else ref_of(new, body)
            elif o == "html_replace":
                el = find(s, op.get("ref"))
                frag = sanitize(str(op.get("html") or "")) if sanitize else str(op.get("html") or "")
                old_ = str(el)
                if not (("<video" in old_ or "<iframe" in old_) and "data-gs-video" not in old_) and not ("<form" in old_ and "data-gs-form" not in old_): _ready_first(frag)   # an old hand-made one may still be fixed in place
                fs = soup_of(frag); top = [c for c in fs.contents if isinstance(c, Tag)]
                if len(top) != 1: raise Bad("Give exactly one element (its full outer HTML).")
                new = top[0].extract()
                if gid(el) and not new.get("data-gs-id"): new["data-gs-id"] = gid(el)
                if gid(el):
                    cl = new.get("class") or []
                    if "gse-" + gid(el) not in cl: new["class"] = cl + ["gse-" + gid(el)]
                el.replace_with(new); changed["html"] = True; r["ref"] = ref_of(new, body)
            elif o == "block_set":
                el = find(s, op.get("ref")); bt = str(op.get("block") or "")
                new = block_el(s, bt, op.get("config") or {}, sanitize)
                for a in ("data-gs-id", "data-gs-name", "data-gs-user"):
                    if el.get(a) is not None: new[a] = el[a]
                if gid(el): new["class"] = (new.get("class") or []) + ["gse-" + gid(el)]
                el.replace_with(new); blocks.append(bt); changed["html"] = True; r["ref"] = ref_of(new, body)
            else: raise Bad("Unknown op %s." % o)
            if o == "insert" and op.get("kind") == "block": blocks.append(str(op.get("block")))
        except Bad as e: raise Bad("Change %d (%s): %s" % (n + 1, o, e))
        results.append(r)
    if changed["css"]:
        import gsital                                 # real italics only on a site that has them on (B19)
        import gsautotext                             # Auto text sizes: only a site that has them on (G3 phase 2)
        new_css = GE.render(edits, devs, ital=bool(site) and gsital.on(site), auto=bool(site) and gsautotext.on(site, edits))
    else: new_css = css_text
    # the page links gs-edits.css whenever its elements are styled there (2026-12-01, came back twice: only the builder's
    # inspector.js added the link, on a hand style edit, so a page built through the connector looked unstyled outside the editor)
    if edits_link(s, page, new_css): changed["html"] = True
    new_html = str(s) if changed["html"] else html
    # Embed code runs scripts (QA 2026-11-15): new code only with the connection's Custom code switch on, whatever op brought it
    if not allow_embed and changed["html"] and "data-gs-embed" in new_html:
        import gsembeds
        if gsembeds.new_codes(html, new_html):
            raise Bad("Embed code runs scripts, so it needs the \"Custom code\" switch on for this connection (Bilvo → Settings → MCP). Nothing was changed.")
    if blocks: new_html = _node({"op": "head", "types": blocks, "page": new_html})["page"]
    dups_ = shared_ids(body)
    return {"refs_now": {k: gid(v) for k, v in pinned.items() if gid(v) and gid(v) not in dups_ and not _in_copy(v)}, "html": new_html, "css": new_css, "html_changed": changed["html"] and new_html != html,
            "css_changed": bool(changed["css"]) and new_css != (css_text or ""), "results": results, "ver": ver(new_html)}


BLOCK_TYPES = ("form", "form2", "mq-logos", "mq-images", "mq-cards", "mq-words", "ticker", "sl-images", "sl-cards", "sl-reviews", "sl-hero",
               "faq", "faq2", "video", "pop", "pop-video", "switch", "tabs", "embed", "booking", "filters")


def _node(payload):
    """gsblockcli.js: the Blocks panel's own makers."""
    try:
        r = subprocess.run(["node", str(Path(__file__).with_name("gsblockcli.js"))], input=json.dumps(payload), capture_output=True, text=True, timeout=30)
        out = json.loads(r.stdout or "{}")
    except Exception as e: raise Bad("The block maker didn't answer (%s)." % type(e).__name__)
    if out.get("error"): raise Bad(out["error"])
    return out


def block_el(s, btype, cfg, sanitize=None):
    if btype not in BLOCK_TYPES: raise Bad("Block types: " + ", ".join(BLOCK_TYPES) + ".")
    cfg = {k: v for k, v in (cfg if isinstance(cfg, dict) else {}).items() if k != "html"}    # a popup's raw "html" would skip every check
    if cfg.get("redirect") and not re.fullmatch(r"(?!/)(?!.*\.\.)[A-Za-z0-9_\-./]{1,200}", str(cfg["redirect"])): raise Bad("redirect must be a page of this site, like thanks/.")
    h = _node({"op": "html", "type": btype, "cfg": cfg})["html"]
    h = block_clean(h)                                 # the makers escape what they're given; this is the second lock
    top = [c for c in soup_of(h).contents if isinstance(c, Tag)]
    if len(top) != 1: raise Bad("The block maker gave no block.")
    return top[0].extract()


_FOCUS_WORDS = {"top-left": (0, 0), "top": (50, 0), "top-right": (100, 0), "left": (0, 50), "center": (50, 50), "right": (100, 50),
                "bottom-left": (0, 100), "bottom": (50, 100), "bottom-right": (100, 100)}


def _focus(v):
    """A picture's focus point (B18): "50% 20%" or one of top-left … bottom-right → "X% Y%" (the builder's own format)."""
    t = re.sub(r"\s+", " ", str(v or "")).strip().lower().replace("centre", "center").replace(" ", "-") if not re.search(r"\d", str(v or "")) else str(v).strip()
    if t in _FOCUS_WORDS: return "%d%% %d%%" % _FOCUS_WORDS[t]
    m = re.fullmatch(r"(\d{1,3}(?:\.\d+)?)%\s+(\d{1,3}(?:\.\d+)?)%", t)
    if m and all(0 <= float(x) <= 100 for x in m.groups()): return "%d%% %d%%" % (round(float(m.group(1))), round(float(m.group(2))))
    raise Bad("focus: \"X% Y%\" (0-100 each, e.g. \"50% 20%\") or one of " + ", ".join(_FOCUS_WORDS) + ".")


def _src_ok(src):
    return bool(re.fullmatch(r"(images|videos|assets|uploads)/[A-Za-z0-9._-]{1,120}(/[A-Za-z0-9._-]{1,120}){0,3}", src) and ".." not in src
                or re.fullmatch(r"https://images\.unsplash\.com/[A-Za-z0-9._~/?=&%-]{1,400}", src))


GSE_RX = re.compile(r"\.gse-([A-Za-z0-9_-]+)")


_NOT_WIDE = re.compile(r"^(\[data-gs-hide\]|(from|to|[\d.]+%)(\s*,\s*(from|to|[\d.]+%))*|.*\[data-gs-fx\].*|.*\.gs-(u|w|sr|tx-end)\b.*)$", re.S)


def _site_wide(css):
    """gs-edits.css has a rule not tied to one element (a group hover "all buttons like this", page transitions): it may reach
    any page. Not counted (review 2026-12-01): the hidden-layer rule every file has (publish puts its own copy in every page),
    keyframe steps, and the effects rule that only touches elements with data-gs-fx (those carry their gse- class)."""
    c = re.sub(r"(?m)^\s*@import[^\n]*\n?", "", re.sub(r"/\*.*?\*/", "", css or "", flags=re.S))   # a font address has ";"s
    for sel in re.findall(r"([^{}]+)\{", c):
        sel = sel.strip()
        if sel and not sel.startswith("@") and ".gse-" not in sel and not _NOT_WIDE.match(sel): return True
    return False


def uses_edits(html_or_classes, css, ids=None, wide=None):
    """True when gs-edits.css can style this page: one of its elements (class gse-<id>) or a site-wide rule.
    ids / wide: worked out once by the caller when it checks many pages against the same file."""
    if ids is None: ids = set(GSE_RX.findall(css or ""))
    if any(m in ids for m in re.findall(r"\bgse-([A-Za-z0-9_-]+)", html_or_classes or "")): return True
    return _site_wide(css) if wide is None else wide


def edits_link(s, page, css):
    """Add <link data-gs-edits> (as inspector.js does) when the page lacks it and gs-edits.css can style it (uses_edits).
    → True when added."""
    head = s.head
    if head is None or head.find("link", attrs={"data-gs-edits": True}) or head.find("link", href=re.compile(r"(^|/)gs-edits\.css(\?|$)")): return False
    b = body_of(s)
    if b is None or not uses_edits(" ".join(" ".join(e.get("class") or []) for e in b.find_all(class_=re.compile(r"^gse-"))), css): return False
    l = s.new_tag("link"); l["rel"] = "stylesheet"; l["href"] = _rel("gs-edits.css", page); l["data-gs-edits"] = ""
    head.append(l)
    return True


def _rel(src, page):
    """A site path as the page links it (inner pages are one folder down per /)."""
    if re.match(r"^[a-z]+://", src) or src.startswith(("/", "#", "data:")): return src
    return "../" * page.count("/") + src


def _link_target(op, page):
    if op.get("page"):
        pg = str(op["page"]).lstrip("/")
        if not re.fullmatch(r"[A-Za-z0-9_\-./]{1,200}", pg) or ".." in pg: raise Bad("Bad page path.")
        pg = re.sub(r"(^|/)index\.html$", r"\1", pg)
        h = "../" * page.count("/") + (pg or "./")
        if op.get("section"): h += "#" + re.sub(r"[^\w-]", "", str(op["section"]))
        return h or "./"
    if op.get("section"): return "#" + re.sub(r"[^\w-]", "", str(op["section"]))
    if op.get("popup"): return "#pop-" + re.sub(r"[^\w-]", "", str(op["popup"]).replace("pop-", "", 1))
    if op.get("email"):
        e = str(op["email"]).strip()
        if not re.fullmatch(r"[^@\s<>\"']{1,64}@[^@\s<>\"']{1,190}", e): raise Bad("That email doesn't look right.")
        return "mailto:" + e
    if op.get("phone"): return "tel:" + re.sub(r"[^\d+]", "", str(op["phone"]))
    h = str(op.get("url") or op.get("href") or "")
    if not _href_ok(h) or not re.match(r"(?i)^(https?://|mailto:|tel:|#)", h): raise Bad("Give page, section, popup, email, phone or an https:// url.")
    return h


def _make(s, kind, op, page, allow_code, sanitize):
    look = None
    if kind in ("text", "heading", "button", "link"):
        tag = {"text": "p", "heading": "h" + str(op.get("level") or 2), "button": "a", "link": "a"}[kind]
        if kind == "heading" and tag not in TAGS_OK: tag = "h2"
        el = _mk(s, tag); txt = str(op.get("text") or ("Text" if kind == "text" else "Heading" if kind == "heading" else "Learn more"))
        _set_text(el, txt)
        if kind in ("button", "link"):
            el["href"] = _link_target(op, page) if any(op.get(k) for k in ("page", "section", "popup", "email", "phone", "url", "href")) else "#"
            like = op.get("class_like")
            if like:
                src = find(s, like); el["class"] = [c for c in (src.get("class") or []) if not c.startswith("gse-")]
    elif kind == "image":
        if not op.get("src"): raise Bad("An image needs src (a site path from media_upload).")
        if not _src_ok(str(op["src"])): raise Bad("Use a site path from media_upload (images/…) or photo_library.")
        el = _mk(s, "img", {"src": _rel(str(op["src"]), page), "alt": str(op.get("alt") or "")[:300], "loading": "lazy"}); look = dict(IMG_LOOK)
    elif kind in ("rect", "circle", "line"):
        el = _mk(s, "div", {"data-gs-shape": kind, "aria-hidden": "true"}); look = dict(SHAPE_LOOK[kind])
    elif kind in ("div", "stack"):
        el = _mk(s, "div", {"data-gs-stack": "", "data-gs-name": "Div"}); look = dict(DIV_LOOK)
    elif kind == "section":
        key = "section-" + "".join(secrets.choice("abcdefghijklmnopqrstuvwxyz0123456789") for _ in range(4))
        el = _mk(s, "section", {"data-gs-section": key,
                                "style": "padding:120px max(24px, calc((100% - 1120px) / 2));background-color:#f4f4f5;display:flex;flex-direction:column;align-items:center;gap:16px"})
        return el, None
    elif kind == "block":
        el = block_el(s, str(op.get("block") or ""), op.get("config") or {}, sanitize)
        if op.get("block") == "ticker": el["data-gs-user"] = ""
        return el, None
    elif kind == "html":
        frag = sanitize(str(op.get("html") or "")) if sanitize else str(op.get("html") or "")
        _ready_first(frag)
        fs = soup_of(frag); top = [c for c in fs.contents if isinstance(c, Tag)]
        if len(top) != 1: raise Bad("Give exactly one element as html (wrap several in a div).")
        el = top[0].extract()
    else: raise Bad("kind: text, heading, button, link, image, rect, circle, line, div, section or html.")
    i = "".join(secrets.choice("abcdefghijklmnopqrstuvwxyz0123456789") for _ in range(6))
    while s.find(attrs={"data-gs-id": i}): i = "".join(secrets.choice("abcdefghijklmnopqrstuvwxyz0123456789") for _ in range(6))
    el["data-gs-id"] = i; el["class"] = (el.get("class") or []) + ["gse-" + i]; el["data-gs-user"] = ""
    return el, look


def _hov_target(el):
    """The button a part belongs to, exactly like the builder's hovTarget (inspector.js): the nearest a / button /
    [role=button] / .btn / [class*="button"] (case-sensitive), the element itself included."""
    for t in [el] + list(el.parents):
        if not getattr(t, "name", None) or t.name in ("body", "html", "[document]"): return None
        cls = t.get("class") or []
        if t.name in ("a", "button") or t.get("role") == "button" or "btn" in cls or "button" in " ".join(cls): return t
    return None


HOV_SKIP = re.compile(r"^(gse-|gs-|is-|has-|js-|w--|active$|current$|on$|open$|selected$|hover$|focus$)")
HOV_CLS = re.compile(r"^[A-Za-z][\w-]{0,60}$", re.A)          # JS \w is ASCII only
HOV_SELA = re.compile(r"^[\w.\- >]{1,160}$", re.A)


def _hg_key(sel):
    """inspector.js hgKey: the group record's key for a selector."""
    h = 5381
    for ch in sel: h = ((h * 33) ^ ord(ch)) & 0xFFFFFFFF
    d = "0123456789abcdefghijklmnopqrstuvwxyz"; o = ""
    while True:
        h, m = divmod(h, 36); o = d[m] + o
        if not h: return "hg-" + o


def _sel_match(sel, el):
    try:
        import soupsieve
        return soupsieve.match(sel, el)
    except Exception: return False


def _hov_group_sel(edits, el):
    """inspector.js hovGroup: the selector for "every one like this" (an existing group it belongs to first)."""
    for k, e in edits.items():
        if k.startswith("hg-") and isinstance(e, dict) and HOV_SELA.match(GE.jss(e.get("hovSel") or "")) and _sel_match(e["hovSel"], el): return e["hovSel"]
    cls = sorted(c for c in (el.get("class") or []) if HOV_CLS.match(c) and not HOV_SKIP.match(c))
    if cls: return el.name + "." + ".".join(cls)
    a, n = el.parent, 0
    while a is not None and n < 3 and a.name not in ("body", "html", "[document]"):
        c = next((x for x in (a.get("class") or []) if HOV_CLS.match(x) and not HOV_SKIP.match(x)), None)
        if c: return "." + c + " " + el.name
        if a.name in ("nav", "header", "footer"): return a.name + " " + el.name
        a, n = a.parent, n + 1
    return ""


def _hov_child_sel(el, t):
    """inspector.js hovChildSel: how a part is found inside its button: its own classes, else its tag."""
    cls = sorted(c for c in (el.get("class") or []) if HOV_CLS.match(c) and not HOV_SKIP.match(c))
    sel = el.name + ("." + ".".join(cls) if cls else "")
    try:
        import soupsieve
        return sel if HOV_SELA.match(sel) and any(x is el for x in soupsieve.select(sel, t)) else ""
    except Exception: return ""


def _hover_group(s, el, op, edits):
    """hover op → the group record's key when the builder would edit "All N like this" (inspector.js eid / hovScope), else
    None (this element's own record). scope "all" asks for the group even for a single button (a button component's parts
    carry no ids of their own, so a group record by classes is the only hover that survives the component's rebuild);
    scope "one" never groups; an explicit parent never groups."""
    sc = op.get("scope")
    if sc not in (None, "", "all", "one"): raise Bad("scope: all (every button like this one) or one (only this element).")
    if sc == "one" or "parent" in op: return None
    ht = _hov_target(el)
    if ht is None:
        if sc == "all": raise Bad("scope all is for buttons and links (and the parts inside them).")
        return None
    g = _hov_group_sel(edits, ht)
    if not HOV_SELA.match(g or ""):
        if sc == "all": raise Bad("This button has no classes to find the ones like it; use scope one.")
        return None
    hid = ht.get("data-gs-id")
    if sc == "all" and hid and isinstance(edits.get(hid), dict): edits[hid].pop("hover", None)   # like the builder's switch to "All": its own hover goes
    if sc != "all":
        if hid and isinstance(edits.get(hid), dict) and isinstance(edits[hid].get("hover"), dict): return None   # its own hover ({} counts, as in JS)
        try:
            import soupsieve; n = len(soupsieve.select(g, s))
        except Exception: n = 0
        if not (_hg_key(g) in edits or n > 1): return None
    if ht is el:
        k = _hg_key(g); edits.setdefault(k, {})["hovSel"] = g; return k
    cs = _hov_child_sel(el, ht)
    if not cs:
        if sc == "all": raise Bad("This part has no classes to find it in the other buttons; use scope one.")
        return None
    if sc == "all": edits.setdefault(_hg_key(g), {})["hovSel"] = g      # the button's group record: the builder then sees "all" too
    k = _hg_key(g + " " + cs); e = edits.setdefault(k, {}); e["hovSel"] = g; e["hovChild"] = cs
    return k


def _hover_parent(s, el, i, op, edits, find, id_of):
    """hover op: a part of a button changes when the BUTTON is hovered (the builder's Hover look on a part sets hovParent,
    inspector.js eid). parent: a ref of an ancestor to use instead; parent "" / null: the part's own hover again.
    → the button's id, or None."""
    e = edits.setdefault(i, {})
    if "parent" in op:
        if op.get("parent") in (None, "", False): e.pop("hovParent", None); return None
        par = find(s, op.get("parent"))
        if par is el: return None                                   # refs [button, part], parent button: the button itself
        if par.name in ("body", "html") or not any(p is par for p in el.parents):
            raise Bad("parent must be an element that contains this one (not the page itself).")
    else:
        par = _hov_target(el)
        if par is None or par is el:
            # a parent chosen on purpose (parent: <ref>) that still holds it stays; one it was moved out of is dropped
            hp = e.get("hovParent")
            keep = next((p for p in el.parents if isinstance(hp, str) and hp.startswith(".gse-") and hp[5:] and
                         p.name not in ("body", "html", "[document]") and hp[1:] in (p.get("class") or [])), None)
            if keep is not None: return hp[5:]
            e.pop("hovParent", None); return None
    pid = id_of(s, par, edits); e["hovParent"] = ".gse-" + pid
    return pid


def _fx_cols(o):
    """Colour changes (fill / text / border) as plain hex, the only thing motion.js writes."""
    return {k: GE.col(o.get(k)).lower() for k in ("bg", "fg", "bd") if GE.col(o.get(k))}


def _clean_fx(fx, scene_items=None):
    """Only the effect settings the Effects panel knows, in its ranges (motion.js)."""
    out = {}
    A = fx.get("in") or fx.get("appear")
    if isinstance(A, dict) and _isin(A.get("type"), GE.APPEAR):
        out["in"] = dict({"type": A["type"]}, **_fx_nums(A, ("dist", "scale", "blur", "gap", "dur", "delay", "str")), **_fx_flags(A, ("stagger", "replay")))
        if _isin(A.get("ease"), GE.EASE): out["in"]["ease"] = A["ease"]
        if _isin(A.get("order"), GE.ORDER): out["in"]["order"] = A["order"]
        fr = _fx_nums(A.get("from"), ("o", "x", "y", "s", "r", "b"))
        if fr: out["in"]["from"] = fr
        out["in"].update(_fx_cols(A))
    H = fx.get("hover")
    if isinstance(H, dict) and H.get("on", True):
        out["hover"] = dict(_fx_nums(H, ("x", "y", "s", "r", "o")), on=True, **_fx_flags(H, ("off",)), **_fx_cols(H))
        if _isin(H.get("preset"), ("lift", "grow", "shrink", "dim", "glow")): out["hover"]["preset"] = H["preset"]
        if _isin(H.get("sh"), GE.SHADOW): out["hover"]["sh"] = H["sh"]
        if H.get("off") and isinstance(H.get("base"), dict):           # the resting look kept when the design's hover is off
            bs = {k: H["base"][k] for k in ("transform", "translate", "scale", "rotate") if isinstance(H["base"].get(k), str) and re.fullmatch(r"[-\w\s.,()%]{1,160}", H["base"][k], re.A) and GE._bal(H["base"][k])}
            if bs: out["hover"]["base"] = bs
        p = {"lift": {"y": -4, "s": 100}, "grow": {"y": 0, "s": 104}, "shrink": {"y": 0, "s": 97}, "dim": {"o": 80}, "glow": {"sh": "soft", "y": -2}}.get(H.get("preset"))
        if p:
            for k, v in p.items(): out["hover"].setdefault(k, v)
    P = fx.get("press")
    if isinstance(P, dict) and P.get("on", True):
        ps = _fx_nums(P, ("s",)).get("s", (97 if P.get("type") != "deep" else 92) if not _fx_cols(P) else 100)
        out["press"] = {"on": True, "s": ps, **_fx_cols(P)}
    Sc = fx.get("scroll")
    if isinstance(Sc, dict):
        sp = GE.num(Sc.get("speed"), 0, -100, 100)
        sc = {"speed": int(round(sp / 5) * 5)} if Sc.get("speed") and sp else {}
        for k, lo, hi in (("o", 0, 100), ("s", 20, 300), ("r", -360, 360)):
            if Sc.get(k) not in (None, ""): sc[k] = GE.num(Sc[k], 100 if k != "r" else 0, lo, hi)
        sc.update(_fx_cols(Sc))
        # Motion panel step 2: a start / middle / end path + where it plays (motion.js pathKf / pathRange)
        if isinstance(Sc.get("path"), dict):
            pth = {k: _fx_nums(Sc["path"].get(k), ("x", "y", "s", "r", "b", "o")) for k in ("a", "m", "z")}
            pth = {k: v for k, v in pth.items() if v}
            if pth: sc["path"] = pth
        if isinstance(Sc.get("rg"), dict):
            rg = {k: Sc["rg"][k] for k in ("s", "e") if _isin(Sc["rg"].get(k), GE.RANGE)}
            if rg: sc["rg"] = rg
        if _isin(Sc.get("fx"), ("parallax", "fadein", "growin", "turnin", "slidein", "rise", "fadeout", "zoom", "flypast", "path")): sc["fx"] = Sc["fx"]
        if GE.scroll_on(sc): out["scroll"] = sc
    L = fx.get("loop")
    if isinstance(L, dict) and _isin(L.get("type"), ("float", "pulse", "spin", "wiggle", "color")): out["loop"] = dict({"type": L["type"]}, **_fx_nums(L, ("amt", "dur")), **_fx_cols(L))
    X = fx.get("text")
    if isinstance(X, dict) and GE.is_tx(X):
        out["text"] = dict({"type": X["type"]}, **_fx_nums(X, ("gap", "dur", "delay")), **_fx_flags(X, ("replay",)))
        if _isin(X.get("ease"), GE.EASE): out["text"]["ease"] = X["ease"]
        if _isin(X.get("by"), ("letter", "line")): out["text"]["by"] = X["by"]
        if X.get("on") == "scroll": out["text"]["on"] = "scroll"
        if GE.col(X.get("fg")): out["text"]["fg"] = GE.col(X.get("fg"))
    T = fx.get("tr") or fx.get("transition")
    if isinstance(T, dict):
        out["tr"] = _fx_nums(T, ("dur", "delay"))
        if _isin(T.get("ease"), GE.EASE): out["tr"]["ease"] = T["ease"]
    if fx.get("nophone"): out["nophone"] = True
    elif fx.get("phone") == "soft": out["phone"] = "soft"
    M = fx.get("mouse")
    if GE.mouse_on(M): out["mouse"] = dict({"type": M["type"]}, **({"amt": _int(GE.num(M["amt"], 100, 0, 300))} if M.get("amt") not in (None, "") else {}))
    S = fx.get("stuck")                                   # When the page is scrolled (motion.js stuckOn)
    if isinstance(S, dict):
        st = {k: GE.st_col(S.get(k)) for k in ("bg", "bd") if GE.st_col(S.get(k))}
        if "bg" in st and len(st["bg"]) == 9 and st["bg"].startswith("#"):     # #RRGGBBAA → fill + opacity, like the panel keeps it
            st["o"] = _int(round(int(st["bg"][7:9], 16) / 255 * 100)); st["bg"] = st["bg"][:7]
        st.update({k: v for k, v in _fx_nums(S, ("o", "blur", "op", "x", "y", "s", "pd", "at")).items() if k not in st})
        for k, d, lo, hi in (("o", 100, 0, 100), ("blur", 0, 0, 60), ("op", 100, 0, 100), ("x", 0, -400, 400), ("y", 0, -400, 400), ("s", 100, 50, 200), ("pd", 0, 0, 200), ("at", 8, 0, 5000)):
            if k in st: st[k] = _int(GE.num(st[k], d, lo, hi))
        if GE.st_var(S.get("v")): st["v"] = S["v"]
        if _isin(S.get("sh"), GE.STSH): st["sh"] = S["sh"]
        if GE.stuck_on(st): out["stuck"] = st
    C = fx.get("scene")
    if isinstance(C, dict) and _isin(C.get("type"), GE.SCENES) and scene_items:
        out["scene"] = {"type": C["type"], "items": scene_items}
        if C["type"] != "stack": out["scene"]["len"] = _int(GE.num(C.get("len"), 2, 1, 6))
    return out


def _site_motion(edits, op):
    """The whole site's motion: feel, page change (pt) and smooth wheel scrolling (smooth). A key left out keeps what the
    site has (2026-11-19: turning smooth scrolling on must not wipe the feel); "" / null / false turns that one off."""
    cur = edits.get("gs-site") if isinstance(edits.get("gs-site"), dict) else {}
    old = cur.get("motion") if isinstance(cur.get("motion"), dict) else {}
    m = {k: old[k] for k in ("feel", "pt", "smooth") if k in old and k not in op}
    if _isin(op.get("feel"), GE.FEEL) and op.get("feel") != "smooth": m["feel"] = op["feel"]
    if _isin(op.get("pt"), GE.PAGET): m["pt"] = op["pt"]
    if "smooth" in op and op.get("smooth") in (True, 1, "true", "on", "yes"): m["smooth"] = True
    if m.get("smooth") is not True: m.pop("smooth", None)
    if m: cur["motion"] = m
    else: cur.pop("motion", None)
    if cur: edits["gs-site"] = cur
    else: edits.pop("gs-site", None)


def _isin(v, S): return isinstance(v, str) and v in S


def _int(n): return int(n) if float(n).is_integer() else round(n, 2)


def _fx_flags(o, keys):
    """on/off settings: kept only when on (as true)."""
    return {k: True for k in keys if isinstance(o, dict) and o.get(k) not in (None, False, 0, "", "false", "0")}


def _fx_nums(o, keys):
    """Only plain numbers for these keys (a hand- or AI-written value never reaches the CSS as text)."""
    if not isinstance(o, dict): return {}
    r = {}
    for k in keys:
        v = o.get(k)
        if isinstance(v, bool) or v in (None, ""): continue
        n = GE.pf(v)
        if n == n and abs(n) != float("inf"): r[k] = int(n) if float(n).is_integer() else round(n, 2)
    return r


def _scene_items(s, el, ref=None, find=None, pinned=True, kind=None):
    """What a scene moves: the given ref, else (like motionpanel.js sceneItems) the zoom's biggest picture or the group with the
    most picture-holding items. The gallery never slides its pinned inner block itself (review 3: it went nowhere)."""
    inner = ([c for c in el.find_all(True, recursive=False) if c.name not in ("script", "style", "br", "template")] or [None])[0] if kind == "side" else None
    if ref and find:
        try:
            x = find(s, ref)
            if x is not None and x is not el and x is not inner and el in x.parents: return x
        except Exception: pass
    if kind == "zoom":
        def area(x):
            try: return float(x.get("width") or 0) * float(x.get("height") or 0)
            except (TypeError, ValueError): return 0
        pics = [x.parent if x.name == "img" and x.parent is not None and x.parent.name == "picture" else x for x in el.find_all(["img", "video"])]
        return max(pics, key=area) if pics else None
    best, bs = None, 0
    for x in ([] if pinned else [el]) + [y for y in el.find_all(True) if y is not inner]:
        if x.name in ("p", "h1", "h2", "h3", "h4", "h5", "h6", "a", "button", "span", "li", "ul", "ol", "nav", "svg", "form"): continue
        k = [c for c in x.find_all(True, recursive=False) if c.name not in ("script", "style", "br", "template")]
        if len(k) < 2: continue
        med = sum(1 for c in k if c.name in ("img", "picture", "video", "svg", "canvas") or c.find(["img", "picture", "video", "svg", "canvas"]))
        sc = len(k) + 2 * med + (2 if all(c.name == k[0].name for c in k) else 0)
        if sc > bs: bs, best = sc, x
    return best


def _fx_tags(s, edits):
    """inspector.js fxTags: the boot line in <head> and the small runtime at the end of <body>, once per page."""
    from gsimport import FX_BOOT, FX_RUNTIME
    any_fx = any(isinstance(e, dict) and e.get("fx") for e in edits.values())
    # smooth wheel scrolling is for the whole site: every page needs the small script even with no effect of its own
    smooth = GE.site_motion(edits).get("smooth") is True
    used = (any_fx and s.find(attrs={"data-gs-fx": True}) is not None) or smooth
    head = s.head; body = s.body
    if not head or not body: return
    boot = s.find(id="gs-fx-boot"); run = s.find(id="gs-fx-run")
    if not used: return
    if boot is None:
        boot = s.new_tag("script"); boot["id"] = "gs-fx-boot"; boot.string = FX_BOOT
        mc = head.find("meta", attrs={"charset": True})
        (mc.insert_after if mc else (lambda x: head.insert(0, x)))(boot)
    elif boot.string != FX_BOOT: boot.string = FX_BOOT
    old = s.find(id="gs-fx-js")
    if old: old.decompose()
    if run is None: run = s.new_tag("script"); run["id"] = "gs-fx-run"; body.append(run)
    if run.string != FX_RUNTIME: run.string = FX_RUNTIME
