"""Bilvo components v2 — one main, many copies, each copy with its own changes (2026-11-16).

  "if I create a component and then copy that to reuse … when I make a change on a text or photo on any component
   (except the parent one), all still change."  Plan: an internal plan

The main stays parts/<name>.html (+ its meta in parts/_library.json). Every page keeps a full copy marked
data-gs-part="<name>", so pages stay plain HTML. What is new is that a copy may differ from the main, layer by layer:

  layer key        every element of the main has a data-gs-id; the same layer in every copy carries the same id
                   (a layer inside a nested component copy: "<data-gs-nk of that copy>.<id>")
  data-gs-ov       on a copy's layer: which parts of it are this copy's own —
                     t  words (the whole inside of a text layer, styled words included)
                     i  picture (src srcset sizes alt, and the <picture>'s <source srcset>)
                     l  link (href target rel)
                     h  hidden (the layer carries data-gs-hide)
                     s  own style (data-gs-oid="o-xxxxxx" + class gse-o-xxxxxx; gs-edits.css lifts o- rules over the main's)
                     a  its other attributes (classes, CMS ties, aria labels …)
  data-gs-main     the copy that IS the main (editing it edits the main); one per site, never in the part file
  data-gs-variant  the copy's style (a variant id from the meta; none = Default)
  data-gs-prop     on a main's layer: a named property ("Title") shown as a field on every copy (data-gs-var = old name)

A copy's own change is found by comparing it with the main (adopt) — the marks only keep that knowledge across later
main edits. A copy whose layers were added, removed or moved is no longer a copy of the same design: it becomes its own
version (data-gs-own) unless the save says it is the main (the editor's Edit main sends the main's markup itself).

gateway/static/compsync.js has the same instance() / marks() in JavaScript (tests/test_comp2_parity.py runs both).
"""
import copy as _copy, json, re, secrets
from bs4 import BeautifulSoup, Tag, NavigableString, Comment

OV, OID, HIDE, MAIN, VARIANT, PROP, OLDVAR, NK, PART = ("data-gs-ov", "data-gs-oid", "data-gs-hide", "data-gs-main",
                                                     "data-gs-variant", "data-gs-prop", "data-gs-var", "data-gs-nk", "data-gs-part")
TOKS = "tilhsa"
IMG_A = ("src", "srcset", "sizes", "alt")
LINK_A = ("href", "target", "rel")
NOKEY = {"script", "style", "template", "noscript", "br", "wbr", "source", "track", "head", "meta", "link", "title"}
TEXT_TAGS = {"h1", "h2", "h3", "h4", "h5", "h6", "p", "li", "span", "a", "button", "label", "blockquote", "figcaption", "dt", "dd", "td", "th",
             "small", "strong", "em", "b", "i", "q", "cite", "caption", "summary", "legend"}
INLINE = {"span", "em", "strong", "b", "i", "u", "s", "small", "mark", "sup", "sub", "code", "abbr", "cite", "q", "kbd",
          "time", "del", "ins", "br", "wbr", "a", "font", "bdi", "bdo", "data", "var", "samp", "dfn"}
# a copy's own placement on its page, never the shared design (compsync.js ROOT_OWN)
ROOT_OWN = re.compile(r"^(id|style|data-gs-free|data-gs-name|data-gs-fill|data-gs-dv|data-gs-dvof|data-m|data-m-[\w-]+|data-delay|"
                      r"data-anim[\w-]*|data-aos[\w-]*|aria-current|data-gs-main|data-gs-variant|data-gs-ov|data-gs-oid|data-gs-hide|data-gs-iid)$")
# what page scripts and the editor change while they run — never a design or an own change
RT_ATTR = re.compile(r"^(contenteditable|spellcheck|draggable|data-gs-ed-[\w-]*|aria-(hidden|expanded|selected|pressed|current|checked|live|busy|roledescription)|"
                     r"inert|tabindex|open|data-gs-sl-[\w-]*|data-gs-mq-[\w-]*)$")
RT_CLS = re.compile(r"^(gs-(sl|mq)-[\w-]+|gs-in|is-[\w-]+|has-[\w-]+|js-[\w-]+|w--[\w-]+|active|current|on|open|selected|show|shown|visible|in-view|aos-[\w-]+)$")
RT_NODES = ("data-gs-sl-clone", "data-gs-mq-copy", "data-gs-generated")
# attributes a layer's "a" facet never carries (they are its key, its other facets or the component's)
A_SKIP = re.compile(r"^(data-gs-id|data-gs-ov|data-gs-oid|data-gs-hide|data-gs-prop|data-gs-var|data-gs-nk|data-gs-part|data-gs-main|data-gs-variant|"
                    r"src|srcset|sizes|alt|href|target|rel)$")
_ID = re.compile(r"^[a-z0-9_-]{1,40}$", re.I)
# a CMS tie: which item field fills this layer (gscms.py). A copy inside a CMS list's item design (<template data-gs-item>) or
# on an item page is tied to the CMS; the main never is, so writing the main into the copy must keep them (2026-12-04:
# bestwebdesigntools' template cards lost every field when their card component synced, the list showed the main's card)
CMS_TIE = re.compile(r"^data-gs-(field|link|if|bg|alt|color|bgcolor|near|count)$")


def rid(n=6):
    return "".join(secrets.choice("abcdefghijklmnopqrstuvwxyz0123456789") for _ in range(n))


def frag(html):
    """The first element of an HTML snippet (a new soup of its own)."""
    return BeautifulSoup(html or "", "html.parser").find(True)


def _cls(n):
    c = n.get("class") or []
    return c.split() if isinstance(c, str) else list(c)


def toks(n):
    return set(x for x in (n.get(OV) or "").split() if x in TOKS)


def set_toks(n, ts):
    ts = "".join(sorted(ts, key=TOKS.index))
    if ts: n[OV] = " ".join(ts)
    elif n.has_attr(OV): del n[OV]


def is_rt(n):
    """Written by a page script, the CMS or the editor itself (a drag ghost, a menu item before its save, a live embed frame)."""
    return any(n.has_attr(a) for a in RT_NODES) or n.has_attr("data-gs-ed-clone") or n.has_attr("data-gs-ed-mnnew") or \
        (n.name == "iframe" and n.has_attr("data-gs-embed-live")) or str(n.get("id") or "").startswith("gs-ed-")


def texty(n):
    """A text layer: words, with only styled words / links / line breaks inside (the editor types into it)."""
    if not isinstance(n, Tag) or n.name in NOKEY or n.name in ("img", "svg", "picture", "video", "iframe", "input", "select", "textarea", "canvas"): return False
    has = False
    for d in n.descendants:
        if isinstance(d, Tag):
            if d.name not in INLINE or d.has_attr(PART): return False
        elif isinstance(d, NavigableString) and not isinstance(d, Comment) and d.strip(): has = True
    if not has:
        # an emptied text (its styled words left without words) is still one text layer
        return n.name in TEXT_TAGS and any(isinstance(d, Tag) for d in n.descendants)
    # its own words, or one styled-words wrapper: a row of links (a menu) or of tags is a box of layers, not one text
    if any(isinstance(c, NavigableString) and not isinstance(c, Comment) and c.strip() for c in n.children): return True
    kids = [c for c in n.children if isinstance(c, Tag)]
    return len(kids) == 1 and kids[0].name not in ("a",) and texty(kids[0])


def layers(root):
    """[(layer key or None, element)] in document order: the root, then every layer the editor can pick inside it — not
    the inside of a text layer (its styled words belong to the words), of an svg or of anything a script or the CMS
    writes. A layer inside a nested component copy is keyed through that copy's data-gs-nk."""
    out = []

    def key(n, pre):
        i = n.get("data-gs-id")
        return (pre + i) if i and _ID.match(i) else None

    def walk(n, pre, top):
        if n.name in NOKEY or is_rt(n) or (not top and n.has_attr("data-gs-dvof")): return   # a phone-only twin goes with its layer
        if not top and n.name == "tbody" and not n.get("data-gs-id"):      # a table body the browser adds on its own: see through it
            for c in n.children:
                if isinstance(c, Tag): walk(c, pre, False)
            return
        if not top and n.has_attr(PART):
            nk = n.get(NK)
            pre = pre + ((nk if nk and _ID.match(nk) else "?") + ".")
        out.append((key(n, pre), n))
        if texty(n) or n.name == "svg": return
        for c in n.children:
            if isinstance(c, Tag): walk(c, pre, False)
    walk(root, "", True)
    return out


def ensure_keys(root):
    """Every layer of a main gets a data-gs-id (and every nested component copy a data-gs-nk); → True when one was added."""
    have = {n.get("data-gs-id") for _, n in layers(root) if n.get("data-gs-id")}
    hit = False; seen = set(); nks = set()
    for k, n in layers(root):
        # a nested component copy's own layers are keyed by its own component (its build), never here
        if n is not root and n.find_parent(attrs={PART: True}) is not root: continue
        if n is not root and n.has_attr(PART):
            # a nested copy: its place in this main is its data-gs-nk (one of its own); its data-gs-id is its component's
            if not (n.get(NK) and _ID.match(n.get(NK))) or n.get(NK) in nks: n[NK] = rid(4); hit = True
            nks.add(n.get(NK))
            if n.get("data-gs-id") and _ID.match(n.get("data-gs-id")): continue
        # a repeated key (a menu link copied from another, an AI copy-paste inside the main) gets one of its own: two layers
        # with one key would share every copy's own change
        if n.get("data-gs-id") and n.get("data-gs-id") in seen: del n["data-gs-id"]
        if n.get("data-gs-id"): seen.add(n.get("data-gs-id"))
        if not n.get("data-gs-id") or not _ID.match(n.get("data-gs-id")):
            i = rid()
            while i in have: i = rid()
            n["data-gs-id"] = i; have.add(i); seen.add(i); hit = True
    # a nested copy's own layers are keyed by its own component: give them ids too (its build keeps them)
    return hit


def align(copy, main):
    """{main layer key: the copy's layer} and whether the copy has the main's shape (same layers in the same order). A copy
    layer without a key (an old copy, an AI rewrite that dropped ids) lines up by its place when the shape matches."""
    A, B = layers(main), layers(copy)
    keysA = {k for k, _ in A if k}
    if len(A) == len(B) and all(a.name == b.name for (_, a), (_, b) in zip(A, B)):
        if not any(kb and ka and kb != ka and kb in keysA for (ka, _), (kb, _) in zip(A, B)):
            return {ka: b for (ka, _), (_, b) in zip(A, B) if ka}, True
    mb = {}
    for kb, b in B:
        if kb and kb not in mb: mb[kb] = b
    m = {ka: mb[ka] for ka, a in A if ka and ka in mb and mb[ka].name == a.name}
    return m, False


def _norm_ws(s):
    return re.sub(r"\s+", " ", s or "").strip()


def _inner(n):
    """A text layer's words as compared (editor marks dropped)."""
    c = BeautifulSoup(n.decode_contents(), "html.parser")
    for t in c.find_all(True):
        for a in list(t.attrs):
            if RT_ATTR.match(a): del t[a]
    return _norm_ws(str(c))


def _pic(n):
    p = n.parent
    return [x.get("srcset") for x in p.find_all("source")] if isinstance(p, Tag) and p.name == "picture" else []


def _attrs(n, root=False):
    """The layer's other attributes (its "a" facet), editor and runtime marks dropped."""
    d = {}
    for a, v in n.attrs.items():
        if A_SKIP.match(a) or RT_ATTR.match(a) or CMS_TIE.match(a) or (root and ROOT_OWN.match(a)): continue   # (ties: keep_ties)
        if a == "class":
            # the layer's own key class (gse-<its data-gs-id>) only switches its shared style on: never a change of its own
            kc = "gse-" + str(n.get("data-gs-id") or "")
            v = [c for c in (v.split() if isinstance(v, str) else v) if not c.startswith("gse-o-") and not RT_CLS.match(c) and c != kc]
            if root: continue                                  # a copy's root classes: the main's + its own extras (below)
            v = " ".join(sorted(v))
            if not v: continue
        elif isinstance(v, list): v = " ".join(v)
        if a == "style": v = _norm_ws(v).rstrip(";")
        d[a] = v
    return d


def facets(n, root=False):
    """{token: value} — what can be a copy's own on this layer."""
    f = {}
    if texty(n): f["t"] = _inner(n)
    if n.name == "img": f["i"] = (tuple(n.get(a) for a in IMG_A), tuple(_pic(n)))
    if n.name == "a": f["l"] = tuple(n.get(a) for a in LINK_A)
    f["h"] = n.has_attr(HIDE)
    f["s"] = n.get(OID) or ""
    f["a"] = tuple(sorted(_attrs(n, root).items()))
    return f


def put(node, src, t, root=False):
    """Facet t of `src` (a copy's layer) onto `node` (the main's layer, being written into the copy)."""
    if t == "t":
        node.clear()
        for x in list(BeautifulSoup(src.decode_contents(), "html.parser").contents): node.append(x)
    elif t == "i":
        for a in IMG_A:
            if src.has_attr(a): node[a] = src[a]
            elif node.has_attr(a): del node[a]
        sp, np_ = src.parent, node.parent
        if isinstance(sp, Tag) and isinstance(np_, Tag) and sp.name == np_.name == "picture":
            for x, y in zip(np_.find_all("source"), sp.find_all("source")):
                if y.has_attr("srcset"): x["srcset"] = y["srcset"]
    elif t == "l":
        for a in LINK_A:
            if src.has_attr(a): node[a] = src[a]
            elif node.has_attr(a): del node[a]
    elif t == "h":
        if src.has_attr(HIDE): node[HIDE] = ""
        elif node.has_attr(HIDE): del node[HIDE]
    elif t == "s":
        o = src.get(OID)
        node["class"] = [c for c in _cls(node) if not c.startswith("gse-o-")]
        if o and _ID.match(o):
            node[OID] = o; node["class"] = _cls(node) + ["gse-" + o]
        elif node.has_attr(OID): del node[OID]
        if not node["class"]: del node["class"]
    elif t == "a" and not root:
        keep = {a: v for a, v in node.attrs.items() if A_SKIP.match(a) and a not in (OV, HIDE)}      # (its own style id stays)
        oc = [c for c in _cls(node) if c.startswith("gse-o-")]
        node.attrs = {}
        for a, v in src.attrs.items():
            if not A_SKIP.match(a) and not RT_ATTR.match(a) and not CMS_TIE.match(a): node[a] = _copy.copy(v)
        node.attrs.update(keep)
        if src.has_attr(HIDE): node[HIDE] = ""
        if oc: node["class"] = [c for c in _cls(node) if not c.startswith("gse-o-")] + oc


def instance(main_html, copy):
    """The main written into this copy, with every one of the copy's own changes kept (and its placement, its style
    choice and the classes only this copy adds on its root). → a new element (soup of its own)."""
    new = frag(main_html)
    if new is None: return None
    L = layers(new)
    if not L:
        # a "main" that is itself something a script or the CMS writes (a list item taken as the main: bestwebdesigntools
        # 2026-12-04, IndexError on every page) has no layers to write: the copy stays as it is
        print("[parts] %s: its main is not a design (written by the CMS or a script): copy left as it is" % copy.get(PART), flush=True)
        return frag(str(copy))
    m, _ = align(copy, new)
    for k, node in L:
        src = m.get(k) if k else (copy if node is new else None)
        if src is None: continue
        ts = toks(src)
        is_root = node is new
        for t in TOKS:
            if t in ts: put(node, src, t, is_root)
        set_toks(node, ts if not is_root else (ts - {"a"}))
    # the root: the copy's own placement, style choice and own classes
    for a, v in copy.attrs.items():
        if ROOT_OWN.match(a) and a not in (OV, OID, HIDE): new[a] = _copy.copy(v)
    for a in ("data-gs-variant", "data-gs-main", "data-gs-free"):
        if new.has_attr(a) and not copy.has_attr(a): del new[a]
    base = _cls(new)
    extra = [c for c in _cls(copy) if c not in base and not c.startswith("gse-o-")]       # (every class the page adds, as before)
    if base or extra: new["class"] = base + extra
    new[PART] = copy.get(PART)
    if copy.get(NK): new[NK] = copy[NK]                   # its place inside an outer main
    _twins(new, copy)
    if copy.has_attr("data-gs-item"):                     # a copy that IS an older list's item design: it stays one (hidden)
        for a in ("data-gs-item", "hidden"):
            if copy.has_attr(a): new[a] = copy[a]
    if not keep_ties(new, copy):                          # a CMS tie with no place in the main: the copy stays as it is
        print("[parts] %s: a CMS-tied copy no longer matches its main's layers: left as it is" % copy.get(PART), flush=True)
        return frag(str(copy))
    return new


def _own_tie_nodes(el):
    """`el` and its elements, without those inside a CMS list the element itself holds (an item design <template
    data-gs-item> or an older hidden [data-gs-item]) and without what the CMS or a page script wrote (list items, slider /
    ticker copies): a component holding a whole list keeps that list's ties in its main, and written items are the CMS's."""
    inner = set()
    for it in el.find_all(lambda t: t.has_attr("data-gs-item") or is_rt(t)):
        inner.add(id(it)); inner.update(id(x) for x in it.find_all(True))
    return [x for x in [el] + el.find_all(True) if id(x) not in inner]


def _tie_key(x, root):
    """An element's layer key for pairing ties: its data-gs-id behind the data-gs-nk of every nested copy around it (two
    copies of one nested component carry the same ids)."""
    if x is root: return ":"                              # the roots always pair (a copy's own root id, or one inside an outer copy)
    i = x.get("data-gs-id")
    if not i: return None
    pre = []
    for pa in x.parents:
        if pa is root or pa is None: break
        if pa.has_attr(PART): pre.append(pa.get(NK) or "?")
    if x is not root and x.has_attr(PART) and x.get(NK): pre.insert(0, x[NK])
    return ".".join(reversed(pre)) + ":" + i


def drop_ties(el):
    """A main never carries a copy's own CMS ties (each copy keeps its own: keep_ties); a list inside it keeps its ties."""
    for x in _own_tie_nodes(el):
        for a in [a for a in x.attrs if CMS_TIE.match(a)]: del x[a]
    return el


def _ties(n):
    return {a: v for a, v in n.attrs.items() if CMS_TIE.match(a)}


def keep_ties(new, copy):
    """Every CMS tie of `copy`'s own elements goes onto the same element of `new` (the main just written into it), in
    place. An element pairs by its layer key (data-gs-id); one without a key by its place, when both have the same
    elements in the same order. → False when a tied element has no partner in `new` (the caller then keeps the copy as it
    is: a list never loses its content). Ties of a list the component itself holds come with the main."""
    A, B = _own_tie_nodes(copy), _own_tie_nodes(new)
    if not any(_ties(a) for a in A):                      # a copy outside any list: no tie of a main made from a tied copy
        drop_ties(new); return True
    same = len(A) == len(B) and all(x.name == y.name for x, y in zip(A, B))
    ka_ = {id(a): _tie_key(a, copy) for a in A}; kbl = [_tie_key(b, new) for b in B]
    if same and not any(ka_[id(a)] and kb_ and ka_[id(a)] != kb_ for a, kb_ in zip(A, kbl)):
        pairs = list(zip(A, B))                           # the same layers in the same order, no key moved: by place
    else:
        kb = {}
        for b, k in zip(B[1:], kbl[1:]):
            if k: kb.setdefault(k, b)
        pairs = []
        for a in A:
            b = new if a is copy else kb.get(ka_[id(a)]) if ka_[id(a)] else None
            if b is not None and b.name != a.name: b = None
            if b is None:
                if _ties(a): return False
                continue
            pairs.append((a, b))
    for a, b in pairs:
        for k in [k for k in b.attrs if CMS_TIE.match(k)]: del b[k]
    for a, b in pairs: b.attrs.update(_ties(a))
    return True


def _twins(new, copy):
    """A copy's device twins (a phone-only text: data-gs-dvof="<layer key>") stay with that layer in the copy."""
    tw = [x for x in copy.find_all(attrs={"data-gs-dvof": True}) if x.find_parent(attrs={"data-gs-dvof": True}) is None]
    if not tw: return
    keyed = {n.get("data-gs-id"): n for _, n in layers(new) if n.get("data-gs-id")}
    for x in tw:
        tgt = keyed.get(x.get("data-gs-dvof"))
        if tgt is None: continue
        mine = new.find_all(attrs={"data-gs-dvof": x.get("data-gs-dvof"), "data-gs-dv": x.get("data-gs-dv") or ""})
        if mine and "t" not in toks(x): continue                     # the main's twin: a phone text changed on the main reaches it
        for y in mine: y.decompose()
        at = tgt
        while isinstance(at.next_sibling, Tag) and at.next_sibling.get("data-gs-dvof") == x.get("data-gs-dvof"): at = at.next_sibling
        at.insert_after(_copy.copy(x))


def marks(copy, main):
    """Mark the copy's own changes against the main (in place). → (same shape?, changed?)"""
    m, shape = align(copy, main)
    if not shape: return False, False
    changed = False
    for k, node in layers(main):
        src = m.get(k) if k else None
        if src is None: continue
        is_root = node is main
        if k and src.get("data-gs-id") != node.get("data-gs-id"):
            src["data-gs-id"] = node.get("data-gs-id"); changed = True      # an unkeyed copy layer takes its key
        fa, fb = facets(node, is_root), facets(src, is_root)
        before = toks(src); now = set()
        for t in TOKS:
            if t == "a" and is_root: continue
            if fa.get(t) != fb.get(t): now.add(t)
        if now != before: set_toks(src, now); changed = True
    # a device twin (phone-only text) is this copy's own when its words differ from the main's twin
    for x in [x for x in copy.find_all(attrs={"data-gs-dvof": True}) if x.find_parent(attrs={"data-gs-dvof": True}) is None]:
        y = main.find(attrs={"data-gs-dvof": x.get("data-gs-dvof"), "data-gs-dv": x.get("data-gs-dv") or ""})
        want = {"t"} if y is None or _inner(x) != _inner(y) else set()
        if toks(x) != want: set_toks(x, want); changed = True
    return True, changed


def main_of(el):
    """A copy taken as the main's design: its own placement, marks and own changes dropped (the caller normalises links)."""
    c = frag(str(el))
    for a in RT_NODES:                                            # what page scripts write while they run is never the design
        for x in c.find_all(attrs={a: True}): x.decompose()
    for x in [x for x in c.find_all(True) if is_rt(x)]: x.decompose()   # nor what the editor shows only while editing
    ED = re.compile(r"^(contenteditable|spellcheck|draggable|data-gs-ed-[\w-]*|data-gs-sl-[\w-]*|data-gs-mq-[\w-]*)$")   # the editor's own marks
    for x in [c] + c.find_all(True):
        for a in list(x.attrs):
            if ED.match(a): del x[a]
    for a in list(c.attrs):
        if ROOT_OWN.match(a) and a not in ("id", "data-gs-name"): del c[a]        # (the main copy's layer name is the main's)
    for a in ("data-gs-generated", "data-gs-sample"):             # a CMS list item's marks never make a main one (is_rt)
        if c.has_attr(a): del c[a]
    for n in c.find_all(attrs={MAIN: True}): del n[MAIN]          # a nested copy is never a main copy
    for n in c.find_all(attrs={"data-gs-dvof": True}):            # the main's own device twins carry no copy marks
        if n.find_parent(attrs={PART: True}) is c and n.has_attr(OV): del n[OV]
    for _, n in layers(c):
        # a nested component copy's own changes stay its own inside this main (only the outer component's marks go)
        if n is not c and n.find_parent(attrs={PART: True}) is not c: continue
        if n is not c and n.has_attr(PART): continue
        for a in (OV, OID):
            if n.has_attr(a): del n[a]
        if n.get("class"):
            n["class"] = [x for x in _cls(n) if not x.startswith("gse-o-")]
            if not n["class"]: del n["class"]
    drop_ties(c)                                                  # a copy in a CMS list made the main: its ties stay its own
    if c.has_attr("data-gs-item"):                                # …and an older list's item design never makes every copy one
        del c["data-gs-item"]
        if c.has_attr("hidden"): del c["hidden"]
    return c


def clean_publish(soup):
    """A published page: builder-only component marks out, layers a copy hides removed (never shipped hidden)."""
    for n in soup.find_all(attrs={HIDE: True}): n.decompose()
    for a in (OV, OID, MAIN, PROP, OLDVAR, NK, "data-gs-edmain"):
        for n in soup.find_all(attrs={a: True}): del n[a]
    return soup


def lib_meta(meta):
    """A component's meta with v2 defaults."""
    m = dict(meta or {})
    m.setdefault("props", []); m.setdefault("variants", [])
    return m


def label_for(n, used):
    base = "Title" if re.fullmatch(r"h[1-6]", n.name or "") else "Image" if n.name == "img" else "Link" if n.name == "a" else "Text"
    lab, i = base, 2
    while lab in used: lab = "%s %d" % (base, i); i += 1
    used.add(lab); return lab


def prop_type(n):
    return "image" if n.name == "img" else "link" if n.name == "a" and not texty(n) else "text"
