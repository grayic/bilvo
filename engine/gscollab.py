"""Live collaboration on one site (2026-11-04: "invite others … collaborate live in the editor. Make sure
collision is properly handled so that anyone's work is not lost").

Used ONLY for a site that has members (its collab.json, written by the gateway): a site nobody shares never comes here.

- versions: every page text a browser loaded or saved is kept by its hash (the last KEEP per page), so a save that started
  from an older version can be merged with what others saved since.
- merge_html(base, mine, theirs): a 3-way merge by element. Changes to different elements all stay. The same element
  changed by both: mine (the newer save) shows, and the caller keeps theirs as a saved copy — nothing is ever dropped.
  An element one side deleted and the other side changed is KEPT (deleting never wins over someone's work).
- merge_css(base, mine, theirs): the same for gs-edits.css, rule by rule (each rule = one element's style at one size).
- presence + events: who is on the site, on which page, what they selected or type in; long-poll wait() for changes.
"""
import copy
import difflib
import hashlib
import json
import os
import re
import secrets
import threading
import time
from pathlib import Path

from bs4 import BeautifulSoup, Comment, Doctype, NavigableString, Tag

KEEP, KEEP_DAYS, KEEP_MAX = 60, 3, 400     # versions per page: the last 60 + any used in the last 3 days, never more than 400
BOOT = secrets.token_hex(4)               # this workspace start: a browser that saw another start catches up
# a line of text is one piece: when two people changed the same heading / paragraph / button, the newer one shows whole
# (the other is in history) — never their words mixed together
TEXTY = {"h1", "h2", "h3", "h4", "h5", "h6", "p", "button", "blockquote", "figcaption", "small", "strong", "em", "b", "i",
         "cite", "q", "summary", "title", "option"}
# …but only while it really is one line: a "paragraph" or button holding blocks is merged part by part like any other
BLOCKS = {"div", "section", "article", "header", "footer", "nav", "aside", "main", "ul", "ol", "li", "table", "figure", "picture",
          "img", "video", "svg", "form", "h1", "h2", "h3", "h4", "h5", "h6", "p"}
STRONG = ("data-gs-id", "id", "data-gs-section", "data-gs-part", "data-review", "data-gs-item")


def ver(text):
    return hashlib.sha256((text or "").encode("utf-8", "replace")).hexdigest()[:16]


# ---------------- versions ----------------
def _vdir(sdir, rel):
    return Path(sdir) / "collab" / "versions" / hashlib.sha1(rel.encode()).hexdigest()[:12]


def _atomic(f, data):
    tmp = f.with_name(".%s.%s.tmp" % (f.name, secrets.token_hex(3)))
    tmp.write_bytes(data); os.replace(tmp, f)


def remember(sdir, rel, text, who=""):
    """Keep this text as a version of the page; returns its version id. A version someone still works from is touched by
    each use (recall), so it isn't cleaned away while a tab is open on it."""
    v = ver(text)
    d = _vdir(sdir, rel)
    try:
        d.mkdir(parents=True, exist_ok=True)
        f = d / (v + ".txt")
        if not f.exists():
            _atomic(f, (text or "").encode("utf-8", "replace"))
            if who or not (d / (v + ".who")).exists(): _atomic(d / (v + ".who"), json.dumps({"who": who, "t": time.time()}).encode())
            old = sorted(d.glob("*.txt"), key=lambda x: x.stat().st_mtime)
            cut = time.time() - KEEP_DAYS * 86400
            cap = KEEP_MAX if shared(sdir) else KEEP      # one person + MCP / AI (2026-11-14): the last 60 are plenty
            gone = [x for x in old[:-KEEP] if x.stat().st_mtime < cut] + old[:max(0, len(old) - cap)]
            for x in set(gone):
                x.unlink(missing_ok=True); (d / (x.stem + ".who")).unlink(missing_ok=True)
        else:
            f.touch()
            if who: _atomic(d / (v + ".who"), json.dumps({"who": who, "t": time.time()}).encode())
    except Exception: pass
    return v


def recall(sdir, rel, v):
    if not re.fullmatch(r"[0-9a-f]{16}", v or ""): return None
    f = _vdir(sdir, rel) / (v + ".txt")
    try:
        t = f.read_text(encoding="utf-8", errors="replace"); f.touch()
        return t
    except Exception: return None


def author(sdir, rel, v):
    try: return json.loads((_vdir(sdir, rel) / (v + ".who")).read_text()).get("who") or ""
    except Exception: return ""


def members(sdir):
    """The site's members as the gateway last wrote them, {} when nobody else is on it (= collaboration is off)."""
    try: d = json.loads((Path(sdir) / "collab.json").read_text())
    except Exception: return {}
    return d.get("members") or {} if isinstance(d, dict) else {}


def shared(sdir):
    return bool(members(sdir))


# ---------------- HTML merge ----------------
def _sig_text(s):
    return re.sub(r"\s+", " ", str(s)).strip()


WS = " \t\n\r\f"                # plain spacing; a no-break space (\xa0) is a real character someone typed
# blocks: a space at their very start or end shows nothing, so it never counts as a change there
EDGE = {"html", "body", "head", "div", "section", "article", "header", "footer", "nav", "aside", "main", "ul", "ol", "li", "table",
        "tbody", "thead", "tfoot", "tr", "td", "th", "caption", "figure", "form", "fieldset", "legend", "details", "summary", "dl",
        "dt", "dd", "address", "hr", "pre", "blockquote", "figcaption", "h1", "h2", "h3", "h4", "h5", "h6", "p", "template",
        "noscript", "select", "option", "textarea"}


def _txt(n):
    """A piece of text as it shows: runs of spacing are one space (that's how the page draws them), but a space that is
    there is kept — "Hi <b>you</b>" and "Hi<b>you</b>" are different (2026-12-06: an added space was lost in a merge)."""
    return re.sub("[" + WS + "]+", " ", str(n))


def _sig(n):
    """What identifies a child when lining up two versions of the same parent (not its content: a changed heading is
    still the same heading)."""
    if isinstance(n, Tag):
        key = [n.name] + ["%s=%s" % (a, n.get(a)) for a in STRONG if n.get(a)]
        if len(key) == 1: key.append(" ".join(n.get("class") or []))
        return "|".join(key)
    if isinstance(n, Comment): return "#c:" + _sig_text(n)[:40]
    return "#t:" + _sig_text(n)[:60]


def _strong(n):
    return next(("%s=%s" % (a, n.get(a)) for a in STRONG if isinstance(n, Tag) and n.get(a)), None)


_CANON = {}


def canon(n):
    """A form of the node that ignores how the text was written out (attribute quoting and order, spacing, entities)."""
    if isinstance(n, Doctype): return "<!doctype>"
    if isinstance(n, Comment): return "<!--%s-->" % _sig_text(n)
    if isinstance(n, NavigableString): return _txt(n)
    k = id(n)
    if k in _CANON and _CANON[k][0] is n: return _CANON[k][1]
    at = []
    for a, v in sorted(n.attrs.items()):
        if isinstance(v, list): v = " ".join(v)
        at.append('%s="%s"' % (a, _sig_text(v)))
    s = "<%s %s>%s</%s>" % (n.name, " ".join(at), _inner(n), n.name)
    s = hashlib.sha1(s.encode("utf-8", "replace")).hexdigest()       # small, so deep pages stay fast
    _CANON[k] = (n, s)
    return s


def _ws(c):
    return isinstance(c, NavigableString) and not isinstance(c, (Comment, Doctype)) and not str(c).strip(WS)


def _inline(c):
    """Something that sits in a line of text (a word, a link, a bold part), so a space next to it shows."""
    if c is None or isinstance(c, (Comment, Doctype)): return False
    if isinstance(c, NavigableString): return bool(str(c).strip(WS))
    return c.name not in EDGE and c.name not in ("br", "script", "style", "template", "noscript", "link", "meta")


def _significant(n):
    """The children that count: everything but blank spacing (that comes in as a gap between two of them, _gaps)."""
    return [c for c in n.children if not _ws(c)]


NOGAP = {"head", "html", "table", "tbody", "thead", "tfoot", "tr", "ul", "ol", "select"}


def _gaps(n, kids=None):
    """For each child that counts: is there a space after it that shows on the page (blank spacing between two inline
    neighbours, "<b>a</b> <i>b</i>")? A gap belongs to the child before it, so it lines up and merges with that child
    (2026-12-06: a space typed between two links was lost when another tab saved; a space as a child of its own paired
    with the wrong place)."""
    kids = _significant(n) if kids is None else kids
    if not kids or getattr(n, "name", None) in NOGAP: return [False] * len(kids)
    at = {id(c): k for k, c in enumerate(kids)}; out = [False] * len(kids); last = None; blank = False
    for c in n.children:
        k = at.get(id(c))
        if k is None:
            if _ws(c) and str(c): blank = True
            continue
        if last is not None and blank and _inline(kids[last]) and _inline(c): out[last] = True
        last, blank = k, False
    return out


def _inner(n):
    """The children's canon forms, a gap that shows marked between them, a space at a block's very edge left out."""
    kids = _significant(n); gaps = _gaps(n, kids); out = []
    for i, x in enumerate(kids):
        c = canon(x)
        if isinstance(x, NavigableString) and not isinstance(x, Comment) and getattr(n, "name", None) in EDGE:   # at a block's edge a space shows nothing
            if i == 0: c = c.lstrip()
            if i == len(kids) - 1: c = c.rstrip()
        if c or (i < len(kids) - 1 and gaps[i]): out.append(c + ("\x1e" if gaps[i] else ""))
    return "\x1f".join(out)


def _snippet(n):
    t = _sig_text(n.get_text(" ") if isinstance(n, Tag) else n)
    return ("%s “%s”" % (n.name if isinstance(n, Tag) else "text", t[:60])) if t else (n.name if isinstance(n, Tag) else "text")


def _align(a, b):
    """Map index in a → index in b (None = gone). 1) Children that are exactly the same pair up, nearest place first, so
    identical copies (a duplicated card) line up by where they are, never by chance. 2) What's left pairs with the most
    alike child of the same kind (an edited card, a retyped heading in its place). 3) The same id somewhere else."""
    ca, cb_ = [canon(x) for x in a], [canon(x) for x in b]
    m = [None] * len(a); used = set()

    def pair(i, j):
        m[i] = j; used.add(j)
    where = {}
    for j, c in enumerate(cb_): where.setdefault(c, []).append(j)
    exact = sorted((abs(i - j), i, j) for i, c in enumerate(ca) for j in where.get(c, ()))
    for _, i, j in exact:
        if m[i] is None and j not in used: pair(i, j)
    ra = [i for i in range(len(a)) if m[i] is None]; rb = [j for j in range(len(b)) if j not in used]
    if ra and rb:
        if len(ra) * len(rb) > 40000:                 # a huge list: what's left pairs by place
            for i, j in zip(ra, rb): pair(i, j)
        else:
            # where each leftover would sit between the exact pairs, so "the same place" means the same gap
            def slot(seq_idx, mapped):
                return sum(1 for k in mapped if k < seq_idx)
            ma = sorted(i for i in range(len(a)) if m[i] is not None); mb = sorted(used)
            cand = []
            for i in ra:
                for j in rb:
                    p, q = a[i], b[j]
                    if isinstance(p, Tag) != isinstance(q, Tag) or (isinstance(p, Tag) and p.name != q.name): continue
                    if _strong(p) and _strong(q) and _strong(p) != _strong(q): continue
                    sc = _like(p, q) + (0.1 if _sig(p) == _sig(q) else 0)
                    same_gap = slot(i, ma) == slot(j, mb)
                    if same_gap and sum(1 for x in ra if slot(x, ma) == slot(i, ma)) == sum(1 for y in rb if slot(y, mb) == slot(j, mb)) \
                            and [x for x in ra if slot(x, ma) == slot(i, ma)].index(i) == [y for y in rb if slot(y, mb) == slot(j, mb)].index(j):
                        sc = max(sc, 0.5)             # one to one in the same place: an edited child even when nothing is alike
                    elif same_gap and isinstance(p, Tag) and sum(1 for x in ra if slot(x, ma) == slot(i, ma) and isinstance(a[x], Tag) and a[x].name == p.name) == 1 \
                            and sum(1 for y in rb if slot(y, mb) == slot(j, mb) and isinstance(b[y], Tag) and b[y].name == q.name) == 1:
                        sc = max(sc, 0.5)             # the only <h2> left on each side of that gap: the same heading, retyped
                    if sc >= 0.5: cand.append((sc, same_gap, -abs(i - j), i, j))
            for sc, _, _, i, j in sorted(cand, reverse=True):
                if m[i] is None and j not in used: pair(i, j)
    keys = {}
    for j, x in enumerate(b):
        if j not in used and _strong(x): keys.setdefault(_strong(x), j)
    for i, x in enumerate(a):                       # moved and changed: the same id somewhere else
        if m[i] is None and _strong(x) and keys.get(_strong(x)) is not None and keys[_strong(x)] not in used:
            pair(i, keys[_strong(x)])
    return m


def _flat(n):
    if isinstance(n, Tag):
        return _sig_text(n.get_text(" ")) + " " + " ".join(sorted(str(v) for d in [n] + n.find_all(True) for k, v in d.attrs.items() if k in ("src", "href", "alt", "class")))[:400]
    return _sig_text(n)


def _like(p, q):
    """How alike two children are (0-1): by their words and pictures."""
    a, b = _flat(p)[:1200], _flat(q)[:1200]          # (a big wrapper compares by its start: fast, and enough to tell)
    if not a and not b: return 1.0
    sm = difflib.SequenceMatcher(None, a, b, autojunk=False)
    return sm.ratio() if sm.real_quick_ratio() >= 0.5 and sm.quick_ratio() >= 0.5 else 0.0


def _reordered(mp):
    seq = [j for j in mp if j is not None]
    return any(seq[k] > seq[k + 1] for k in range(len(seq) - 1))


def _clone(n):
    return copy.copy(n) if isinstance(n, Tag) else type(n)(str(n))


def _merge_attrs(b, m, t, conf):
    keys = list(m.attrs) + [k for k in t.attrs if k not in m.attrs]
    for k in keys + [k for k in b.attrs if k not in keys]:
        vb, vm, vt = b.get(k), m.get(k), t.get(k)
        nb = " ".join(vb) if isinstance(vb, list) else vb
        nm = " ".join(vm) if isinstance(vm, list) else vm
        nt = " ".join(vt) if isinstance(vt, list) else vt
        if nm == nt or nt == nb: continue           # theirs didn't change it: mine stays
        if nm == nb:                                # only theirs changed it
            if vt is None: del m[k]
            else: m[k] = vt
            continue
        if k == "class" and nm is not None and nt is not None:      # both changed the classes: keep every class either added
            cb, cm, ct = set((nb or "").split()), (nm or "").split(), (nt or "").split()
            gone = (cb - set(cm)) | (cb - set(ct))
            out = [c for c in cm if c not in gone] + [c for c in ct if c not in cm and c not in gone]
            m[k] = out; continue
        conf.append(m)


def _merge_kids(b, m, t, conf):
    B, M, T = _significant(b), _significant(m), _significant(t)
    mapM, mapT = _align(B, M), _align(B, T)
    # the order follows mine, unless only theirs moved things (then their new order is kept)
    mine_first = not (_reordered(mapT) and not _reordered(mapM))
    if _reordered(mapT) and _reordered(mapM): conf.append(("order", m))       # both moved things: mine's order, said
    P, mapP, Q, mapQ = (M, mapM, T, mapT) if mine_first else (T, mapT, M, mapM)
    gB = _gaps(b, B); gP, gQ = (_gaps(m, M), _gaps(t, T)) if mine_first else (_gaps(t, T), _gaps(m, M))

    def gap(j=None, k=None, i=None):   # the space after a child: changed by one side only → that side's
        if j is not None and k is not None and i is not None: return gQ[k] if gP[j] == gB[i] else gP[j]
        return gP[j] if j is not None else gQ[k]
    revP = {j: i for i, j in enumerate(mapP) if j is not None}
    revQ = {k: i for i, k in enumerate(mapQ) if k is not None}
    # both sides added the very same child (2026-11-21, Bilvo Lifetime FAQ: a builder tab had already taken in an outside
    # change, its save still named an older base, and the link both "added" came out twice): it comes in once. Counted per
    # gap (the base child it follows), so two identical cards added on purpose by one side are both kept.
    revPj = {}
    prevP = -1
    for j, x in enumerate(P):
        if j in revP: prevP = revP[j]; continue
        revPj.setdefault((prevP, canon(x)), []).append(j)
    after = {}                         # the other side's own new children, placed after the base child they followed
    prev = -1
    for k, x in enumerate(Q):
        if k in revQ: prev = revQ[k]; continue
        same_ = revPj.get((prev, canon(x)))
        if same_: same_.pop(); continue
        after.setdefault(prev, []).append((k, x))
    out = []                           # ("mine", node in m) or ("copy", node from theirs)
    mine_ids = {id(x) for x in M}      # (by identity: bs4 nodes compare equal by content)
    # each entry: (mine / copy, node, the space after it, which side added it (None: a base child), the space before it there)
    side = lambda x, g, sd=None, bg=False: (("mine" if id(x) in mine_ids else "copy"), x, g, sd, bg)
    qb = lambda k: k > 0 and gQ[k - 1]
    out.extend(side(x, gap(k=k), "Q", qb(k)) for k, x in after.get(-1, []))

    def gone_from_first(i):            # a base child the leading side deleted: stays deleted unless the other side changed it
        k = mapQ[i]
        if k is not None and canon(Q[k]) != canon(B[i]): out.append(side(Q[k], gap(k=k))); conf.append(("deleted", Q[k]))
        out.extend(side(x, gap(k=kk), "Q", qb(kk)) for kk, x in after.get(i, []))

    last = -1
    for j, x in enumerate(P):
        i = revP.get(j)
        if i is None: out.append(side(x, gap(j=j), "P", j > 0 and gP[j - 1])); continue
        for d in range(last + 1, i):
            if mapP[d] is None: gone_from_first(d)
        last = max(last, i)
        k = mapQ[i]
        if k is None:                  # the other side deleted it: gone too, unless this side changed it (then it stays)
            if canon(x) != canon(B[i]): out.append(side(x, gap(j=j))); conf.append(("deleted", x))
        else:
            mm, tt = (x, Q[k]) if mine_first else (Q[k], x)
            r = merge(B[i], mm, tt, conf)
            g = gap(j, k, i)
            out.append(("copy" if r is tt and not (r is mm or r.parent is m) else "mine", r, g, None, False))
        out.extend(side(y, gap(k=kk), "Q", qb(kk)) for kk, y in after.get(i, []))
    for d in range(last + 1, len(B)):
        if mapP[d] is None: gone_from_first(d)
    # rebuild m's children: mine's spacing is kept around mine's children, theirs' come in as copies; between two inline
    # neighbours the merged gap decides whether a space shows
    gM = _gaps(m, M)
    if all(e[0] == "mine" for e in out) and [id(e[1]) for e in out] == [id(x) for x in M] \
            and [e[2] for e in out] == gM: return
    ws, lead = {}, []
    for c in list(m.children):
        if _ws(c): lead.append(c); continue
        ws[id(c)] = lead; lead = []
    tail = lead
    for c in list(m.children): c.extract()
    prev, prevgap, prevsd = None, False, None
    for kind, x, g, sd, bg in out:
        node = _clone(x) if kind == "copy" else x
        pre = ws.get(id(x), []) if kind == "mine" else []
        if prev is not None and getattr(m, "name", None) not in NOGAP and _inline(prev) and _inline(node):
            if prevgap or (bg and sd != prevsd):       # (two sides each added after the same place: spaced as they were)
                blank = [w for w in pre if str(w)]
                for w in (blank or [NavigableString(" ")]): m.append(w)
        else:
            for w in pre: m.append(w)
            if kind == "copy" and isinstance(node, Tag) and node.name in EDGE: m.append(NavigableString("\n"))
        if kind != "copy" and node.parent is not None: node.extract()
        m.append(node); prev, prevgap, prevsd = node, g, sd or "B"
    for w in tail: m.append(w)


def merge(b, m, t, conf):
    """Merge one node; returns the node to use (m, changed in place, or a copy of theirs)."""
    cb, cm, ct = canon(b), canon(m), canon(t)
    if cm == ct or ct == cb: return m
    if cm == cb:
        n = _clone(t)
        if m.parent is not None: m.replace_with(n)
        return n
    if not (isinstance(b, Tag) and isinstance(m, Tag) and isinstance(t, Tag)) or not (b.name == m.name == t.name):
        conf.append(m); return m       # text changed by both, or an element turned into another: mine shows
    if m.name in TEXTY and not any(d.name in BLOCKS for d in m.find_all(True)) and not any(d.name in BLOCKS for d in t.find_all(True)):
        # one line of text changed by both: mine whole, unless one side only changed its attributes
        if _inner(b) == _inner(t): _merge_attrs(b, m, t, conf); return m
        if _inner(b) == _inner(m):                     # only my attributes changed
            m.clear()
            for x in list(t.children): m.append(_clone(x))
            _merge_attrs(b, m, t, conf); return m
        conf.append(m); return m
    _merge_attrs(b, m, t, conf)
    _merge_kids(b, m, t, conf)
    return m


def parse(text):
    """The page as the merge reads it: a table's rows always sit in a <tbody>, as every browser writes them back."""
    s = BeautifulSoup(text or "", "html.parser")
    for tb in s.find_all("table"):
        run = []
        for c in list(tb.children) + [None]:
            if isinstance(c, Tag) and c.name == "tr": run.append(c); continue
            if isinstance(c, NavigableString) and not isinstance(c, Comment) and not str(c).strip() and run: run.append(c); continue
            if run:
                body = s.new_tag("tbody"); run[0].insert_before(body)
                for r in run: body.append(r.extract())
                run = []
    return s


def merge_html(base, mine, theirs):
    """→ (merged text, conflicts [short descriptions]). conflicts empty = everyone's change is in the result."""
    _CANON.clear()
    B, M, T = parse(base), parse(mine), parse(theirs)
    conf = []
    cb, cm, ct = canon(B), canon(M), canon(T)
    if cm == cb or cm == ct: _CANON.clear(); return theirs, []      # mine only re-wrote what was there: theirs as it is
    if ct == cb: _CANON.clear(); return mine, []
    merge(B, M, T, conf)
    _CANON.clear()
    seen, notes = set(), []
    for c in conf:
        n = c[1] if isinstance(c, tuple) else c
        k = id(n)
        if k in seen: continue
        kind = c[0] if isinstance(c, tuple) else ""
        seen.add(k); notes.append(("Kept a part one person removed: " if kind == "deleted" else "Both moved things around in " if kind == "order" else "Both changed ") + _snippet(n))
    return str(M), notes


# ---------------- CSS merge (stylesheets other than gs-edits.css, which the editor merges itself) ----------------
def _css_blocks(css):
    """→ ordered [(key, text)] of top-level blocks (an @media block is one block). The key is the selector / prelude plus
    which time it appears, so two blocks with the same name (two @font-face) stay two."""
    out, i, css = [], 0, css or ""
    n, seen = len(css), {}
    while i < n:
        j = css.find("{", i)
        if j < 0:
            rest = css[i:].strip()
            if rest: out.append(("#tail", rest))
            break
        pre = css[i:j].strip()
        depth, k = 1, j + 1
        while k < n and depth:
            if css[k] == "{": depth += 1
            elif css[k] == "}": depth -= 1
            k += 1
        name = re.sub(r"\s+", " ", pre)
        body = css[j + 1:k - 1]
        out.append((name, "%s{%s}" % (pre, body), body))
        i = k
    # an @media block that appears once keeps its plain name (a rule added inside never renames it); several with the
    # same name are told apart by the selectors inside (a new one above never renumbers the others)
    count = {}
    for name, _, _ in out: count[name] = count.get(name, 0) + 1
    res, seen = [], {}
    for name, text, body in out:
        if name != "#tail" and name.startswith("@") and count[name] > 1:
            inner = ",".join(re.sub(r"\s+", " ", x).strip() for x in re.findall(r"([^{}]+)\{", body))
            name = name + "|" + (inner or hashlib.sha1(body.encode()).hexdigest()[:8])
        seen[name] = seen.get(name, 0) + 1
        res.append(("%s#%d" % (name, seen[name]) if name != "#tail" else name, text))
    return res


def merge_css(base, mine, theirs):
    """3-way by top-level block: theirs where only they changed a block, mine otherwise (reported); blocks only one side
    added stay, in that side's place; mine's order."""
    bl, ml, tl = _css_blocks(base), _css_blocks(mine), _css_blocks(theirs)
    B, M, T = dict(bl), dict(ml), dict(tl)
    norm = lambda x: re.sub(r"\s+", "", x) if x is not None else None
    conf, out = [], []

    def pick(k):
        b, m, t = B.get(k), M.get(k), T.get(k)
        if norm(m) == norm(t) or norm(t) == norm(b): return m
        if norm(m) == norm(b): return t
        if k.startswith("@") and b and m and t and m.count("{") > 1:      # both changed inside one @media block: rule by rule
            pre = m[:m.index("{")]; inner = lambda x: x[x.index("{") + 1:x.rindex("}")]
            merged, c2 = merge_css(inner(b), inner(m), inner(t))
            conf.extend(c2); return "%s{\n%s}" % (pre, merged)
        conf.append("Both changed the style " + k.rsplit("#", 1)[0][:60])
        return m if m is not None else t               # changed by one, removed by the other: kept
    after, prev = {}, None
    for k, _ in tl:
        if k in M or k in B: prev = k; continue
        after.setdefault(prev, []).append(k)          # only theirs has it: after the block it followed
    for k in after.get(None, []): out.append(T[k])
    done = set()
    for k, _ in ml:
        v = pick(k); done.add(k)
        if v is not None: out.append(v)
        for a in after.get(k, []): out.append(T[a]); done.add(a)
    for k, _ in tl:                                    # theirs' blocks after a block mine removed, and blocks mine removed
        if k in done or k in M: continue
        if k in B:
            v = pick(k)
            if v is not None: out.append(v)
        for a in after.get(k, []):
            if a not in done: out.append(T[a]); done.add(a)
        done.add(k)
    for k in after.get(None, []): done.add(k)
    return "\n".join(out) + "\n", conf


# ---------------- presence + live events ----------------
COND = threading.Condition()
STATE = {}                     # site id → {"seq": n, "events": [(seq, dict)], "people": {who: {...}}}
GONE = 35                      # seconds without a hello = left


def _st(site):
    return STATE.setdefault(site, {"seq": 0, "events": [], "people": {}})


def event(site, kind, **d):
    with COND:
        s = _st(site); s["seq"] += 1
        s["events"].append((s["seq"], dict(d, kind=kind, t=time.time())))
        s["events"] = s["events"][-200:]
        COND.notify_all()
        return s["seq"]


def hello(site, who, info):
    """Where this person is now: page, the element they selected (path), the one they type in, their name/colour/role."""
    keep = {k: info.get(k) for k in ("page", "sel", "typing", "name", "color", "role", "tab") if info.get(k) is not None}
    with COND:
        s = _st(site); was = s["people"].get(who)
        now = dict(keep, t=time.time())
        s["people"][who] = now
        if not was or {k: was.get(k) for k in keep} != keep:
            s["seq"] += 1; COND.notify_all()
        return s["seq"]


def bye(site, who):
    with COND:
        s = _st(site)
        if s["people"].pop(who, None) is not None: s["seq"] += 1; COND.notify_all()


def snapshot(site, since):
    s = _st(site); now = time.time()
    for w in [w for w, p in s["people"].items() if now - p.get("t", 0) > GONE]: s["people"].pop(w, None)
    return {"seq": s["seq"], "boot": BOOT, "events": [e for q, e in s["events"] if q > since],
            "people": [dict(p, who=w) for w, p in s["people"].items()]}


def wait(site, since, timeout=25, boot=""):
    """Long-poll. A browser that counted on another workspace start (boot) or ahead of this one gets the state at once."""
    end = time.time() + min(max(timeout, 1), 25)
    with COND:
        if (boot and boot != BOOT) or since > _st(site)["seq"]: return dict(snapshot(site, 0), reset=True)
        while _st(site)["seq"] <= since and time.time() < end:
            COND.wait(max(0.05, end - time.time()))
        return snapshot(site, since)
