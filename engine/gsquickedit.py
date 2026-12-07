#!/usr/bin/env python3
"""Simple edits done by the builder itself, with no AI (2026-11-10: "find out ways to give them more usages within the
fixed amount limits"). Only requests that are certain:

  change "Old words" to "New words"      replace "A" with "B"      "A" → "B"
  (also with ‘smart’ or “curly” quotes; one or more pairs in one message)

The words are swapped in the visible text of every page (never inside tags, scripts, styles or links), each changed file
kept in history first (one Undo). Anything else, or a text that isn't on the site, goes to the AI as usual.

  match(text) → [(old, new), ...] or None          apply(site, pairs, keep) → {"changed": n, "files": [...]} or None
"""
import html, re
from pathlib import Path

Q = r"[\"“”‘’'«»]"
PAIR = re.compile(r"(?:change|replace|swap|update|rename|edit)?\s*(?:the\s+\w+\s+)?" + Q + r"(.{1,300}?)" + Q +
                  r"\s*(?:to|with|into|for|→|->|=>)\s*" + Q + r"(.{0,300}?)" + Q, re.I | re.S)
FILLER = re.compile(r"(?i)\b(please|pls|thanks|thank you|on (?:the|all|every) (?:site|pages?|website)|everywhere|"
                    r"in (?:the )?(?:header|footer|hero|text|site|page)|and|also|then|can you|could you|change|replace|"
                    r"swap|update|rename|edit|the|text|word|words|headline|title|button|label|to|with)\b|[\s.,;:!?]+")


def match(text):
    """Only when the WHOLE message is word swaps (anything more → the AI)."""
    t = (text or "").strip()
    if not t or len(t) > 700: return None
    pairs = [(a.strip(), b.strip()) for a, b in PAIR.findall(t)]
    pairs = [(a, b) for a, b in pairs if a and a != b and "<" not in a + b and ">" not in a + b]
    if not pairs: return None
    rest = PAIR.sub(" ", t)
    if FILLER.sub("", rest).strip(): return None           # something else was asked too
    return pairs


SKIP = re.compile(r"(?is)<(script|style|noscript|template|svg)\b.*?</\1>|<!--.*?-->")


def _swap_text(doc, old, new):
    """Replace in text between tags only (a text split by tags isn't found: then the AI does it)."""
    out, n = [], 0
    pos = 0
    for m in SKIP.finditer(doc):
        part, k = _swap_plain(doc[pos:m.start()], old, new); out.append(part); n += k
        out.append(m.group(0)); pos = m.end()
    part, k = _swap_plain(doc[pos:], old, new); out.append(part); n += k
    return "".join(out), n


def _swap_plain(chunk, old, new):
    pieces = re.split(r"(<[^>]*>)", chunk); n = 0
    olds = {old, html.escape(old, quote=False)}
    for i in range(0, len(pieces), 2):
        for o in olds:
            if o in pieces[i]:
                n += pieces[i].count(o); pieces[i] = pieces[i].replace(o, html.escape(new, quote=False))
    return "".join(pieces), n


def apply(site, pairs, keep=None, page_list=None):
    site = Path(site)
    files = [site / r for r in page_list] if page_list else [f for f in site.rglob("*.html") if ".grayskills" not in f.parts]
    found = {old: 0 for old, _ in pairs}; new_docs = {}
    for f in files:
        try: doc = f.read_text()
        except Exception: continue
        d2 = doc
        for old, new in pairs:
            d2, k = _swap_text(d2, old, new); found[old] += k
        if d2 != doc: new_docs[f] = d2
    if not new_docs or any(v == 0 for v in found.values()): return None     # a text isn't on the site as written: the AI looks
    for f, d2 in new_docs.items():
        if keep: keep(f, site)
        f.write_text(d2)
    return {"changed": sum(found.values()), "files": sorted(str(f.relative_to(site)) for f in new_docs)}


# ---- the builder's picker (2026-11-12: "How could we save more money here?"): one text picked on the page, new words
# asked for → swapped by the builder, no AI. Only when the new words are certain; anything more goes to the AI as usual.
PICK = re.compile(r'^On the ([\w./-]+?) page, the text "(.{1,300}?)" \(in the "([\w-]+)" section[^⟫]*\)\s*⟫\s*(.+)$', re.S)
SAY = re.compile(r"(?is)^(?:please\s+)?(?:(?:can|could) you\s+)?(?:(?:make|have|let|set|change|rename|update)\s+)?(?:this|it)?\s*(?:button|text|heading|title|label|link|line)?\s*"
                 r"(?:say|read|says|reads|to say|to read|change(?:d)? to|rename(?:d)? to|to|be|into)\s*(?:like|something like)?\s*:?\s*(.+?)\s*[.!]?\s*$")
QUOTED = re.compile(r'^["“”‘’\'«»](.+?)["“”‘’\'«»]$', re.S)
MORE = re.compile(r"(?i)\b(and|also|then|plus|instead|icon|colou?r|bigger|smaller|bold|font|size|link to|url|image|photo|move|add|remove|delete|hide|style)\b|[,;]")


def match_picker(text):
    """→ (page, old, new, section) when the message is the picker's "On the … page, the text … ⟫ make it say X" and X is
    certain (quoted, or a few plain words with nothing else asked); else None."""
    m = PICK.match((text or "").strip())
    if not m: return None
    page, old, sec, ask = m.group(1), m.group(2).strip(), m.group(3), m.group(4).strip()
    s = SAY.match(ask)
    if not s: return None
    new = s.group(1).strip()
    q = QUOTED.match(new)
    if q: new = q.group(1).strip()
    elif MORE.search(new) or len(new.split()) > 8: return None          # not certain: the AI reads it
    if not new or new == old or "<" in new or ">" in new or len(new) > 200: return None
    return (page if page.endswith(".html") else page + ".html", old, new, sec)


def _swap_once(region, old, new):
    """The one place `old` sits in the visible text of region → (new region, count found). Replaced only when found once."""
    pieces = re.split(r"(<[^>]*>)", region); skip = 0; hits = []
    for i, pc in enumerate(pieces):
        if i % 2 == 1:
            t = pc.lower()
            if re.match(r"<(script|style|svg|noscript|template)\b", t): skip += 1
            elif re.match(r"</(script|style|svg|noscript|template)\b", t): skip = max(0, skip - 1)
            continue
        if skip: continue
        for o in (old, html.escape(old, quote=False)):
            n = pc.count(o)
            if n: hits += [(i, o)] * n; break
    if len(hits) != 1: return region, len(hits)
    i, o = hits[0]; pieces[i] = pieces[i].replace(o, html.escape(new, quote=False), 1)
    return "".join(pieces), 1


def _blocked(doc, start, end, old):
    """Why the picked words must go to the AI instead (loophole review 2026-11-12), or ''."""
    from bs4 import BeautifulSoup
    soup = BeautifulSoup(doc[start:end], "html.parser")
    hits = [t for t in soup.find_all(string=lambda x: x and old in x)]
    if len(hits) != 1: return "the words are on the page %d times here" % len(hits)
    el = hits[0].parent
    for a in el.parents if el is not None else []:
        if getattr(a, "attrs", None) is None: continue
        if any(a.has_attr(k) for k in ("data-gs-generated", "data-gs-item", "data-gs-field", "data-gs-collection")):
            return "the words come from the CMS"
    if el is not None and el.has_attr("data-gs-field"): return "the words come from the CMS"
    for e in [el] + list(el.parents if el is not None else []):          # a phone / tablet copy of these words exists
        i = getattr(e, "get", lambda *_: None)("data-gs-id")
        if i and ('data-gs-dvof="%s"' % i) in doc: return "the words have their own phone or tablet copy"
        if getattr(e, "has_attr", lambda *_: False)("data-gs-dvof"): return "the words are a phone or tablet copy"
    return ""


def apply_picker(site, page, old, new, sec, keep=None):
    """The one text "old" inside that section of that page → "new". None (the AI does it) when it isn't there exactly once,
    comes from the CMS, has a phone / tablet copy, or the page file is outside the site. A shared component (the section,
    or a block in it, is data-gs-part): the words change in parts/<name>.html too and every page gets it (gsparts build).
    A shared BUTTON style keeps each button's own words, so only the page changes."""
    site = Path(site); f = site / page
    if page.startswith(("/", ".")) or ".." in page or not f.is_file(): return None
    if (site / "parts").is_dir():
        try:
            import gsparts; gsparts.migrate(site)            # components v2: the site moved over before its page is read
        except Exception: pass
    doc = f.read_text()
    m = re.search(r'<[^>]*\bdata-gs-section="%s"[^>]*>' % re.escape(sec), doc)
    if not m: return None
    start = m.start(); nxt = re.search(r'<[^>]*\bdata-gs-section="', doc[m.end():])
    end = m.end() + nxt.start() if nxt else len(doc)
    if _blocked(doc, start, end, old): return None
    region, n = _swap_once(doc[start:end], old, new)
    if n != 1: return None
    # a shared component around the words (not a button: a button's words are its own)
    from bs4 import BeautifulSoup
    soup = BeautifulSoup(doc[start:end], "html.parser")
    hit = soup.find(string=lambda x: x and old in x)
    part = None
    for e in ([hit.parent] + list(hit.parent.parents)) if hit is not None and hit.parent is not None else []:
        if getattr(e, "has_attr", None) and e.has_attr("data-gs-part"):
            if e.has_attr("data-gs-own"): break                      # this page's own version: the page alone
            if e.name in ("a", "button") or str(e.get("data-gs-part", "")).endswith("button"): break
            part = e.get("data-gs-part"); break
    files = [page]
    if part and not (site / "parts" / ("%s.html" % part)).is_file(): return None
    if keep: keep(f, site)
    f.write_text(doc[:start] + region + doc[end:])
    if part:
        # components v2 (2026-11-16): the words change on THIS copy; the save takes them in as that copy's own change, or as
        # the main's when it is the main copy (data-gs-main) — and then every copy follows (gsparts.adopt builds)
        try:
            import gsparts
            for g in gsparts.pages(site) + [site / "parts" / ("%s.html" % part)]:
                if keep: keep(g, site)
            if gsparts.adopt(site, f): files.append("parts/%s.html" % part)
        except Exception: pass
    return {"changed": 1, "files": files}


if __name__ == "__main__":
    import sys
    print(match(" ".join(sys.argv[1:])))
