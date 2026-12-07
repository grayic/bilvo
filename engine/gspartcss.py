"""A component keeps the page styles it was made with (2026-11-23, a customer site).

  "I specifically told you to reuse sections which are already built inside homepage. … What's the use of components then?"

An imported site (Framer, Webflow …) keeps most of each page's look in that page's own <style> tags, scoped to classes only
that page has (".framer-CPxj2 .framer-1flw7go-container {…}"). A component only carries HTML, so a header made on the home
page came out half-styled on every other page: its classes had no rules there.

Now each component keeps the page rules its layers need (.grayskills/partcss/<name>.css) and every page that holds a copy
gets them in its <head> (one <style data-gs-part-css>, each rule once), placed before the page's own imported styles (the page's own
rules still win a tie). The rules are taken from every page that holds a copy, kept across later edits (a deleted home page
never takes the look away), and rewritten so they work on any page and touch only the component:

  .framer-CPxj2 .framer-1flw7go-container          the page's root class is an ancestor only that page has:
      → :is(html,.framer-CPxj2) .framer-1flw7go-container:where([data-gs-part],[data-gs-part] *)
  [data-gs-hv="h6"]:hover                           import keys repeat on every page (h1, h2 …): the rule is held to
                                                    this component's own layers, so another page's "h6" is never touched,
                                                    and is only taken from the page the component was made on

The :is()/:where() keep each rule's weight exactly as it was. Sites built in Bilvo have no such page styles: nothing changes.

  python3 gspartcss.py show <site folder> <name>     the rules a component carries
"""
import functools, hashlib, json, re, sys
from pathlib import Path

from bs4 import BeautifulSoup

DIR = ".grayskills/partcss"
INDEX = ".grayskills/partcss.json"
CAP = 900_000                        # one component's rules (a whole imported page is ~250 KB)
# the page's own imported styles (never Bilvo's block styles, which every page gets from its blocks)
IMPORTED = re.compile(r"^(data-framer-(?!font-css)[\w-]*|data-gs-import|data-wf-[\w-]*|data-gs-restored)$")
_CLS = re.compile(r"\.(-?[_a-zA-Z][\w-]*)")
_ATTR = re.compile(r"\[\s*([\w:-]+)\s*(?:([~|^$*]?=)\s*(\"[^\"]*\"|'[^']*'|[^\]\s]+)\s*(?:[is]\s*)?)?\]")
_ANIM = re.compile(r"animation(?:-name)?\s*:\s*([^;}]+)", re.I)
LEGACY_PE = (":before", ":after", ":first-line", ":first-letter")


# ---------------------------------------------------------------- a small CSS reader (rules, @media/@supports nesting)
def _skip(css, i):
    """Past a comment or a string starting at i (else i)."""
    if css.startswith("/*", i):
        j = css.find("*/", i + 2); return len(css) if j < 0 else j + 2
    if css[i] in "\"'":
        q = css[i]; j = i + 1
        while j < len(css) and css[j] != q:
            j += 2 if css[j] == "\\" else 1
        return j + 1
    return i


def _block_end(css, i):
    """css[i] == "{": the index just past its matching "}"."""
    d = 0; n = len(css)
    while i < n:
        j = _skip(css, i)
        if j != i: i = j; continue
        c = css[i]
        if c == "{": d += 1
        elif c == "}":
            d -= 1
            if d == 0: return i + 1
        i += 1
    return n


def items(css):
    """The top level of a stylesheet: ("rule", selectors, body) · ("at", prelude, inner text) · ("raw", text)."""
    out = []; i = 0; n = len(css)
    while i < n:
        while i < n and (css[i].isspace() or css[i] == ";"): i += 1
        if i >= n: break
        if css.startswith("/*", i): i = _skip(css, i); continue
        j = i
        while j < n:                                   # the prelude: up to "{" (or ";" for @import / @charset)
            k = _skip(css, j)
            if k != j: j = k; continue
            if css[j] in "{;": break
            j += 1
        pre = css[i:j].strip()
        if j >= n: break
        if css[j] == ";": out.append(("raw", pre + ";")); i = j + 1; continue
        e = _block_end(css, j); inner = css[j + 1:e - 1]
        if pre.startswith("@"): out.append(("at", pre, inner))
        else: out.append(("rule", pre, inner.strip()))
        i = e
    return out


def split_top(s, sep=","):
    """s split at `sep` outside (), [] and strings."""
    out, d, cur, i = [], 0, [], 0
    while i < len(s):
        c = s[i]
        if c in "\"'":
            j = _skip(s, i); cur.append(s[i:j]); i = j; continue
        if c in "([": d += 1
        elif c in ")]": d -= 1
        if c == sep and d == 0: out.append("".join(cur)); cur = []
        else: cur.append(c)
        i += 1
    out.append("".join(cur))
    return [x.strip() for x in out if x.strip()]


def compounds(sel):
    """A selector → [(combinator before it, compound)]: "a > b c" → [("", "a"), (">", "b"), (" ", "c")]."""
    out, d, cur, comb, i = [], 0, [], "", 0
    while i < len(sel):
        c = sel[i]
        if c in "\"'":
            j = _skip(sel, i); cur.append(sel[i:j]); i = j; continue
        if c in "([": d += 1
        elif c in ")]": d -= 1
        if d == 0 and (c.isspace() or c in ">+~"):
            if cur: out.append((comb, "".join(cur))); cur = []; comb = " "
            if c in ">+~": comb = c
            i += 1; continue
        cur.append(c); i += 1
    if cur: out.append((comb, "".join(cur)))
    return out


def _top_level(compound):
    """The compound with everything inside () removed (":not(.x)" never requires .x)."""
    out, d = [], 0
    for c in compound:
        if c == "(": d += 1
        elif c == ")": d -= 1
        elif d == 0: out.append(c)
    return "".join(out)


def _unq(v):
    return v[1:-1] if v and v[0] in "\"'" and v[-1] == v[0] else v


# ---------------------------------------------------------------- which rules a component needs, rewritten for any page
class Need:
    """What a component's layers have: classes, attribute names, attribute (name, value) pairs; and the classes of the
    page elements around its copies (the page root…), which another page never has."""
    def __init__(self, els, around):
        self.cls, self.attrs, self.pairs = set(), set(), set()
        for el in els:
            for n in [el] + el.find_all(True):
                for a, v in n.attrs.items():
                    if a == "class": self.cls.update(v if isinstance(v, list) else str(v).split())
                    else:
                        self.attrs.add(a)
                        for x in (v if isinstance(v, list) else [v]): self.pairs.add((a, str(x)))
        self.around = set(around) - self.cls


# attribute values a page style never picks by value (content, not look): a changed link or picture is no new need
_FREE_VALUES = {"href", "src", "srcset", "sizes", "alt", "title", "style", "id", "target", "rel", "aria-label",
                "loading", "decoding", "width", "height", "value", "placeholder", "content", "datetime", "for", "name",
                "action", "poster", "data-gs-id", "data-gs-k", "data-gs-key", "data-gs-lk", "data-gs-ani"}


# the builder's own bookkeeping on a layer (its key, id, name, per-placement notes): no page style ever targets these, so
# one added is no new need (a big site, 2026-12-06: a button given its layer key data-gs-nk re-read every page's styles, 70 s)
_MARKS = {"data-gs-nk", "data-gs-id", "data-gs-k", "data-gs-key", "data-gs-lk", "data-gs-ani", "data-gs-name", "data-gs-own",
          "data-gs-fx", "data-gs-dv"}


def need_of(html):
    """What a component's layers could be styled by: "c:<class>", "a:<attribute>", "p:<attribute>=<value>" (values of
    content attributes left out). Grows only when the component gets something a page style may target. html: text or a
    parsed element."""
    out = set()
    root = html if hasattr(html, "find_all") else BeautifulSoup(html or "", "html.parser")
    for n in ([root] if getattr(root, "name", None) not in (None, "[document]") else []) + root.find_all(True):
        for a, v in n.attrs.items():
            if a == "class":
                out.update("c:" + c for c in (v if isinstance(v, list) else str(v).split()))
            elif a not in _MARKS:
                out.add("a:" + a)
                if a not in _FREE_VALUES:
                    out.update("p:%s=%s" % (a, x) for x in (v if isinstance(v, list) else [v]))
    return out


def _subject_ok(comp, need):
    top = _top_level(comp)
    cl = _CLS.findall(_ATTR.sub("", top)); at = _ATTR.findall(top)
    if not cl and not at: return False                        # *, html, body, h1, :root … are the page's, not the component's
    if any(c not in need.cls for c in cl): return False
    for name, op, val in at:
        if name not in need.attrs: return False
        if op == "=" and (name, _unq(val)) not in need.pairs: return False
    return True


def _ancestor_ok(comp, need):
    return all(c in need.cls or c in need.around for c in _CLS.findall(_ATTR.sub("", _top_level(comp))))


def _around_free(comp, need):
    """An ancestor compound's page-only classes match on any page (".framer-CPxj2" → ":is(html,.framer-CPxj2)", same weight)."""
    out, d, i = [], 0, 0
    while i < len(comp):
        c = comp[i]
        if c in "([": d += 1
        elif c in ")]": d -= 1
        if c == "." and d == 0:
            m = _CLS.match(comp, i)
            if m and m.group(1) in need.around:
                out.append(":is(html,.%s)" % m.group(1)); i = m.end(); continue
        out.append(c); i += 1
    return "".join(out)


def _held(comp, name):
    """The subject held to component layers (zero weight), before any pseudo-element: to this component's own when the rule
    names an attribute value (import keys like data-gs-hv="h6" repeat on every page), else to any component's (the same
    rule from several components is then kept once per page)."""
    w = (':where([data-gs-part="%s"],[data-gs-part="%s"] *)' % (name, name)) if name else ":where([data-gs-part],[data-gs-part] *)"
    top_i = None; d = 0
    for i, c in enumerate(comp):
        if c in "([": d += 1
        elif c in ")]": d -= 1
        elif d == 0 and comp.startswith("::", i): top_i = i; break
        elif d == 0 and c == ":" and any(comp.lower().startswith(p, i) for p in LEGACY_PE) and not comp.startswith("::", i - 1): top_i = i; break
    if top_i is None: return comp + w
    return comp[:top_i] + w + comp[top_i:]


def rewrite(selectors, need, name, keys=True):
    """The selector list → the parts this component needs, rewritten (None when it needs none of them). keys=False: rules
    that name an attribute value are left out (a page the component was not made on: its import keys mean its own layers)."""
    out = []
    for sel in split_top(selectors):
        cs = compounds(sel)
        if not cs or not _subject_ok(cs[-1][1], need) or not all(_ancestor_ok(c, need) for _, c in cs[:-1]): continue
        own = any(op == "=" for _, c in cs for _, op, _ in _ATTR.findall(_top_level(c)))
        if own and not keys: continue
        s = ""
        for k, (comb, c) in enumerate(cs):
            c = _held(c, name if own else None) if k == len(cs) - 1 else _around_free(c, need)
            s = c if k == 0 else s + (" " if comb == " " else " %s " % comb) + c
        out.append(s)
    return ",".join(out) or None


def pick(css, need, name, keyframes=None, anim=None, keys=True):
    """The rules of one stylesheet text this component needs, rewritten, as CSS text. keyframes collects every @keyframes
    of the sheet (name → text), anim the animation names the picked rules use."""
    keyframes = {} if keyframes is None else keyframes; anim = set() if anim is None else anim
    out = []
    for it in items(css):
        if it[0] == "rule":
            sel = rewrite(it[1], need, name, keys)
            if sel:
                out.append("%s{%s}" % (sel, it[2]))
                for m in _ANIM.finditer(it[2]):
                    anim.update(w for w in re.split(r"[\s,]+", m.group(1)) if re.fullmatch(r"-?[_a-zA-Z][\w-]*", w))
        elif it[0] == "at":
            pre = it[1]; low = pre.lower()
            if low.startswith(("@media", "@supports", "@container", "@layer")):
                inner = pick(it[2], need, name, keyframes, anim, keys)
                if inner: out.append("%s{%s}" % (pre, inner))
            elif re.match(r"@(-webkit-)?keyframes\s", low):
                keyframes[pre.split(None, 1)[1].strip()] = "%s{%s}" % (pre, it[2])
    return "".join(out)


def page_css(soup):
    """A page's own imported styles, in order."""
    out = []
    for st in soup.find_all("style"):
        if st.find_parent("body") is not None and st.find_parent(attrs={"data-gs-part": True}) is not None: continue
        if st.has_attr("data-gs-part-css"): continue
        if any(IMPORTED.match(a) for a in st.attrs) or (not st.attrs and st.find_parent("head") is not None):
            out.append(st.string or st.get_text() or "")
    return [c for c in out if c.strip()]


def from_page(soup, name, keys=True):
    """The rules a component needs from one page that holds a copy of it (or ""). keys: also the rules naming import keys
    (data-gs-hv="h6" …) — only on the page the component was made on, where those keys are the component's own."""
    sheets = page_css(soup)
    if not sheets: return ""
    els = soup.find_all(attrs={"data-gs-part": name})
    if not els: return ""
    around = set()
    for el in els:
        for p in el.parents:
            if getattr(p, "name", None) in (None, "[document]"): continue
            around.update(p.get("class") or [])
    need = Need(els, around)
    kf, anim, out = {}, set(), []
    for css in sheets: out.append(pick(css, need, name, kf, anim, keys))
    out.extend(kf[a] for a in sorted(anim) if a in kf)
    return "".join(out)


# ---------------------------------------------------------------- kept per component, written into the pages
def _rules(text):
    """A stylesheet's top-level units (a rule, a whole @media block …) as text."""
    out = []
    for it in items(text or ""):
        if it[0] == "raw": out.append(it[1])
        else: out.append("%s{%s}" % (it[1], it[2]))
    return out


@functools.lru_cache(maxsize=16)
def _rules_of(text):
    # into_page: the same component styles go into every page that holds the component, read once per build, not once per
    # page (a 654-page site spent 20 of its 31 s whole-site build reading the same text again — 2026-12-04).
    # Emptied after each build (forget), so nothing big stays in the workspace's memory.
    return tuple(_rules(text))


def forget():
    _rules_of.cache_clear()


def _store(site, name):
    return Path(site) / DIR / (name + ".css")


def stored(site, name):
    f = _store(site, name)
    try: return f.read_text(errors="replace") if f.is_file() else ""
    except OSError: return ""


def _soups(site, pages):
    """{page: soup} of the pages with imported styles that hold any component copy (read once, only when needed)."""
    out = {}
    for f in pages:
        try: t = Path(f).read_text(errors="ignore")
        except OSError: continue
        if "data-gs-part=" in t and re.search(r"<style[^>]*\s(data-framer-|data-gs-import|data-wf-)", t):
            out[f] = BeautifulSoup(t, "html.parser")
    return out


def refresh(site, P, pages):
    """Keep each component's rules current: taken again when its main changed (new layers, new classes), from every page
    that holds a copy, and merged with what it had (a page deleted since never takes the look away).
    pages: the site's page files. → {name: css}"""
    site = Path(site); idx_f = site / INDEX
    try: idx = json.loads(idx_f.read_text()) if idx_f.is_file() else {}
    except Exception: idx = {}
    if not isinstance(idx, dict): idx = {}
    try: meta = json.loads((site / "parts" / "_library.json").read_text())
    except Exception: meta = {}
    if not isinstance(meta, dict): meta = {}
    out, dirty, soups = {}, False, None
    for name, html in P.items():
        h = hashlib.sha1(html.encode("utf-8", "replace")).hexdigest()[:16]
        old = stored(site, name)
        ent = idx.get(name) if isinstance(idx.get(name), dict) else {}
        if ent.get("hash") == h:
            if old: out[name] = old
            if "need" not in ent:                             # remember what the layers had (cheap: one page, the component)
                idx[name] = dict(ent, need=sorted(_first_need(site, name, html, ent, meta))); dirty = True
            continue
        if "need" in ent and old:
            nn = need_of(html)
            if nn <= set(ent["need"]):
                # Only words, links or pictures changed (2026-12-04: a menu edit took 31 s on a 654-page site,
                # reading every page again): no new class, attribute or attribute value a page style could pick, so
                # the rules it has are still all it can use.
                out[name] = old; idx[name] = dict(ent, hash=h); dirty = True
                continue
        new, srcs, had = [], [], set()
        if soups is None: soups = _soups(site, pages)
        for f, s in soups.items():
            if s.find(attrs={"data-gs-part": name}) is None: continue
            for el in s.find_all(attrs={"data-gs-part": name}): had |= need_of(el)   # what the pages' copies really had
            made = (meta.get(name) or {}).get("made") if isinstance(meta.get(name), dict) else None
            got = from_page(s, name, keys=(not made or str(Path(f).relative_to(site)) == made))
            if got: new.append(got); srcs.append(str(Path(f).relative_to(site)))
        # one rule per line: kept rules are matched line by line when merging
        lines, seen = [], set()
        for chunk in new:
            for r in _rules(chunk):
                if r not in seen: seen.add(r); lines.append(r)
        for r in _rules(old):
            if r not in seen: seen.add(r); lines.append(r)
        css = "\n".join(lines)
        if len(css) > CAP:
            print("[partcss] %s needs %d KB of page styles: too big, left out" % (name, len(css) // 1000), flush=True); css = ""
        f = _store(site, name)
        if css:
            f.parent.mkdir(parents=True, exist_ok=True); f.write_text(css + "\n"); out[name] = css + "\n"
        elif f.is_file(): out[name] = f.read_text(errors="replace")
        idx[name] = {"hash": h, "from": sorted(set(srcs) | set(ent.get("from") or [])),
                     # a class counts once a page's copy had it when the rules were taken (one written straight into the
                     # component file is not on the pages yet: the next change of the component looks again)
                     "need": sorted({x for x in need_of(html) if not x.startswith("c:") or x in had} | set(ent.get("need") or []))}
        dirty = True
    for gone in [n for n in idx if n not in P]: idx.pop(gone, None); dirty = True
    if dirty:
        idx_f.parent.mkdir(parents=True, exist_ok=True); idx_f.write_text(json.dumps(idx, indent=1))
    return out


def _first_need(site, name, html, ent, meta):
    """A site's first look (older sites): the component's attributes, and of its classes only those a page's copy has (one
    written straight into the component file, never on a page yet, has no rules taken: the next change looks again)."""
    made = (meta.get(name) or {}).get("made") if isinstance(meta.get(name), dict) else None
    had = set()
    for rel in ([made] if made else []) + list(ent.get("from") or [])[:3]:
        f = Path(site) / rel
        try:
            if not f.is_file(): continue
            s = BeautifulSoup(f.read_text(errors="ignore"), "html.parser")
        except Exception: continue
        for el in s.find_all(attrs={"data-gs-part": name}): had |= need_of(el)
        if had: break
    return {x for x in need_of(html) if not x.startswith("c:") or x in had}


def into_page(soup, css_of):
    """The page's <head> carries, once, the rules of every component it holds (one <style data-gs-part-css>, each rule
    once). → True when it changed"""
    head = soup.head
    if head is None: return False
    here = sorted({el.get("data-gs-part") for el in soup.find_all(attrs={"data-gs-part": True})} - {None})
    units, seen = [], set()
    for n in here:
        for r in _rules_of(css_of.get(n) or ""):
            if r not in seen: seen.add(r); units.append(r)
    css = "\n".join(units)
    have = head.find_all("style", attrs={"data-gs-part-css": True})
    for st in have[1:]: st.decompose()
    st = have[0] if have else None
    if not css:
        if st is None: return len(have) > 1
        st.decompose(); return True
    if st is not None:
        if (st.string or "") == css and len(have) == 1: return False
        st.string = css; return True
    anchor = None
    for x in head.find_all("style"):
        if any(IMPORTED.match(a) for a in x.attrs): anchor = x; break
    if anchor is None: anchor = head.find("link", attrs={"data-gs-edits": True})
    st = soup.new_tag("style"); st["data-gs-part-css"] = ""; st.string = css
    if anchor is not None: anchor.insert_before(st)
    else: head.append(st)
    return True


if __name__ == "__main__":
    if len(sys.argv) == 4 and sys.argv[1] == "show":
        print(stored(sys.argv[2], sys.argv[3]) or "(none)")
    else:
        print(__doc__)
