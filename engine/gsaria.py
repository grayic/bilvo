"""Clickable parts of React / Next.js / hand-made sites, without their scripts (2026-11-10: importing bilvo.io —
FAQs didn't open, the phone menu and dropdowns didn't open, tabs couldn't be switched).

Those sites draw the open / chosen state with a class their script puts on an element (.faq__item.is-open, .nav.is-open,
.stk__i.is-on) and the site's own CSS does the rest. The copy has no script, so:

  * an FAQ item (a question <button aria-expanded> and its answer side by side) keeps its markup; gs-ui.js puts the
    site's own open class back on the item when the question is clicked (its CSS draws open and closed, animation too);
  * a button in the header / menu that controls a panel (aria-controls, or the panel right after it) becomes the
    builder's menu button (gs-ui.js): it puts the site's own open class back on the element its CSS expects, so the
    drawer / dropdown opens exactly as designed; the panel loses `inert` so its links can be clicked;
  * tabs (role=tab with no panels named) that switch stacked items (one of them .is-on) get those items as their panels;
    gs-ui.js moves the site's own "on" class, so the look is the site's.

Everything is read from the markup and the site's CSS; nothing is guessed from words.

  python3 /opt/gsws/gsaria.py page <site folder> <page.html>   → {"faqs", "menus", "tabs"}
"""
import json, re, sys
from pathlib import Path

from bs4 import BeautifulSoup

OPEN = ("is-open", "open", "is-active", "active", "is-expanded", "expanded", "show", "is-shown", "is-visible", "opened", "is-opened")
ON = ("is-on", "is-active", "active", "on", "current", "is-current", "selected", "is-selected", "is-open", "show", "is-shown", "is-visible")
MARK = re.compile(r"^(gse-|gs-)")


# ---------------- the site's CSS ----------------
def site_css(site, rel, soup):
    """Every stylesheet the page uses (its linked files inside the site and its <style>s), as one text."""
    site = Path(site); out = []
    base = (site / rel).parent
    for l in soup.find_all("link", href=True):
        if "stylesheet" not in (l.get("rel") or []) or re.match(r"^(https?:|//|data:)", l["href"]): continue
        f = (base / l["href"].split("?")[0].split("#")[0]).resolve()
        if str(f).startswith(str(site.resolve()) + "/") and f.is_file(): out.append(f.read_text(errors="ignore"))
    out += [x.string or "" for x in soup.find_all("style")]
    return "\n".join(out)


def css_rules(css):
    """(media prelude or "", selector list, body) for every plain rule, also inside @media / @supports (one level)."""
    out, i, n = [], 0, len(css)
    css = re.sub(r"/\*.*?\*/", "", css, flags=re.S)
    n = len(css)
    def block(j):                                     # the index just after the brace that closes the one opened at j-1
        d = 1
        while j < n and d:
            c = css[j]
            if c == "{": d += 1
            elif c == "}": d -= 1
            j += 1
        return j
    while i < n:
        k = css.find("{", i)
        if k < 0: break
        pre = css[i:k].strip(); end = block(k + 1)
        if pre.startswith("@media") or pre.startswith("@supports"):
            inner = css[k + 1:end - 1]; j = 0
            while j < len(inner):
                kk = inner.find("{", j)
                if kk < 0: break
                sel = inner[j:kk].strip(); e2 = inner.find("}", kk)
                if e2 < 0: break
                if sel and not sel.startswith("@"): out.append((pre, sel, inner[kk + 1:e2]))
                j = e2 + 1
        elif pre and not pre.startswith("@"):
            out.append(("", pre, css[k + 1:end - 1]))
        i = end
    return out


def state_pairs(css, names):
    """{(class, state class)}: ".faq__item.is-open" in a selector → ("faq__item", "is-open"), for the state names given."""
    out = set(); alt = "|".join(re.escape(x) for x in names)
    for _, sel, _ in css_rules(css):
        for m in re.finditer(r"\.([A-Za-z_][\w-]*)((?:\.[A-Za-z_][\w-]*)*)\.(%s)(?![\w-])" % alt, sel):
            out.add((m.group(1), m.group(3)))
            for c in re.findall(r"\.([A-Za-z_][\w-]*)", m.group(2) or ""): out.add((c, m.group(3)))
        for m in re.finditer(r"\.(%s)((?:\.[A-Za-z_][\w-]*)+)" % alt, sel):          # ".is-open.faq__item"
            for c in re.findall(r"\.([A-Za-z_][\w-]*)", m.group(2)): out.add((c, m.group(1)))
    return out


def remap(css, cls, state, to):
    """The rules that style `.cls.state`, again with `to` in its place (".faq__item.is-open .a" → ".faq__item[open] .a")."""
    pat = re.compile(r"\.%s((?:\.[A-Za-z_][\w-]*)*)\.%s(?![\w-])|\.%s((?:\.[A-Za-z_][\w-]*)*)\.%s(?![\w-])" % (
        re.escape(cls), re.escape(state), re.escape(state), re.escape(cls)))
    out = []
    for media, sel, body in css_rules(css):
        hit = [s.strip() for s in sel.split(",") if pat.search(s)]
        if not hit: continue
        new = ",".join(pat.sub(lambda m: ".%s%s%s" % (cls, m.group(1) or m.group(2) or "", to), s) for s in hit)
        r = "%s{%s}" % (new, body)
        out.append("%s{%s}" % (media, r) if media else r)
    return out


def _add_style(soup, key, rules):
    if not rules or soup.head is None: return
    st = soup.find("style", attrs={"data-gs-import": key})
    if st is None: st = soup.new_tag("style"); st["data-gs-import"] = key; soup.head.append(st)
    have = st.string or ""
    st.string = have + "".join(r for r in rules if r not in have)


def _cls(e): return [c for c in (e.get("class") or []) if not MARK.match(c)]


def _in_bar(e):
    return e.find_parent(["header", "nav"]) is not None or e.find_parent(attrs={"data-gs-part": "header"}) is not None \
        or e.find_parent(attrs={"data-gs-section": "header"}) is not None


# ---------------- FAQ / accordions ----------------
def accordions(soup, css):
    """A question <button aria-expanded> beside its answer: the markup stays exactly as it is (the site's CSS may style
    the item as a div — a <details> broke bilvo.io's FAQ layout), and gs-ui.js puts the site's own open class back on
    the item when the question is clicked. With no such class in the CSS, the answer is shown / hidden."""
    pairs = state_pairs(css, OPEN); made = 0; n = 0
    for b in list(soup.find_all("button", attrs={"aria-expanded": True})):
        if b.parent is None or b.has_attr("data-gs-menu-btn") or b.has_attr("data-gs-acc") or _in_bar(b) \
                or b.find_parent(attrs={"data-gs-filters": True}) is not None: continue          # a Filters bar's own menu
        item = b.parent; kids = [k for k in item.find_all(True, recursive=False)]
        tid = b.get("aria-controls")
        ans = soup.find(id=tid) if tid else None
        if ans is None:
            rest = [k for k in kids if k is not b]
            ans = rest[0] if len(rest) == 1 and kids.index(rest[0]) > kids.index(b) else None
        if ans is None or ans.parent is not item or len(kids) != 2 or kids[0] is not b: continue
        if len(b.get_text(" ", strip=True)) < 2 or not ans.get_text(strip=True) or item.name in ("body", "section", "main", "ul", "ol"): continue
        if b.find(["a", "button", "input"]) is not None: continue
        n += 1
        st = next((s_ for c in _cls(item) for (pc, s_) in pairs if pc == c), None)
        if not item.get("id"): item["id"] = "gs-acc-%d" % n
        if not ans.get("id"): ans["id"] = item["id"] + "-a"
        b["aria-controls"] = ans["id"]
        for a in ("inert", "aria-hidden"): ans.attrs.pop(a, None)
        is_open = (st and st in (item.get("class") or [])) or b.get("aria-expanded") == "true"
        b["aria-expanded"] = "true" if is_open else "false"
        if st:                                            # the site's own open class on the item
            b["data-gs-acc"] = st; b["data-gs-host"] = item["id"]
        else:                                             # no CSS for it: the answer is shown / hidden
            b["data-gs-acc"] = ""
            if not is_open: ans["hidden"] = ""
        made += 1
    return made


# ---------------- menu buttons and dropdowns in the header ----------------
def menus(soup, css):
    pairs = state_pairs(css, OPEN); made = 0; n = 0
    for b in list(soup.find_all("button", attrs={"aria-expanded": True})):
        if b.has_attr("data-gs-menu-btn") or not _in_bar(b) or b.find_parent("details") is not None \
                or b.find_parent(attrs={"data-gs-filters": True}) is not None: continue
        tid = b.get("aria-controls"); p = soup.find(id=tid) if tid else None
        if p is None:
            p = b.find_next_sibling(True)
            if p is None or p.find("a", href=True) is None: continue
        if p.find("a", href=True) is None and p.find("button") is None: continue
        # where the site's open class goes: the nearest element its CSS styles as ".x.<open>" that holds the panel
        host, st = None, None
        for e in [p] + [x for x in b.parents][:6]:
            if not getattr(e, "get", None) or e.name in ("body", "html", "[document]"): break
            if e is not p and p not in e.descendants: continue
            hit = next(((c, s_) for c in _cls(e) for (pc, s_) in pairs if pc == c), None)
            if hit: host, st = e, hit[1]; break
        n += 1
        if not p.get("id"): p["id"] = "gs-dd-%d" % n
        b["data-gs-menu-btn"] = ""; b["aria-controls"] = p["id"]; b["aria-expanded"] = "false"
        b["aria-label"] = b.get("aria-label") or (b.get_text(" ", strip=True) or "Menu")
        p["data-gs-menu-panel"] = ""
        for a in ("inert", "aria-hidden"): p.attrs.pop(a, None)
        if host is not None:
            if not host.get("id"): host["id"] = "gs-host-%d" % n
            host["data-gs-open-host"] = st; b["data-gs-host"] = host["id"]; p["data-gs-cls"] = ""
            host["class"] = [c for c in host.get("class") or [] if c != st]                    # starts closed
        else:
            p["hidden"] = ""                                                                    # no CSS for it: shown / hidden
        made += 1
    return made


# ---------------- tabs over stacked items ----------------
def tabs(soup, css):
    made = 0; k = 0
    on_pairs = state_pairs(css, ON)          # (item class, on class) the CSS draws: a stack none of whose items is on yet
    lists_ = soup.find_all(attrs={"role": "tablist"})
    for tl in list(lists_):
        ts = tl.find_all(attrs={"role": "tab"})
        if len(ts) < 2 or any(t.get("aria-controls") for t in ts): continue
        N = len(ts)
        tcls = next((c for c in ON if sum(1 for t in ts if c in (t.get("class") or [])) == 1), None)
        on = next((i for i, t in enumerate(ts) if t.get("aria-selected") == "true" or (tcls and tcls in (t.get("class") or []))), 0)
        # stacked items: N siblings built alike, exactly one with an "on" class, near the tabs
        scope = tl
        for _ in range(4):
            if scope.parent is None or scope.parent.name in ("body", "[document]"): break
            scope = scope.parent
        stacks, pcls, has_strict = [], None, False
        for box in scope.find_all(True):
            if box is tl or tl in box.parents: continue          # the tabs themselves
            kids = [x for x in box.find_all(True, recursive=False) if x.name not in ("template", "script", "style")]
            if len(kids) != N or tl in box.descendants: continue
            sig = {(x.name, (_cls(x) or [""])[0]) for x in kids}
            if len(sig) != 1: continue
            if all(x.name in ("a", "li") and len(x.find_all("a")) <= 1 and not x.find(["img", "picture"]) for x in kids): continue   # links, not panels
            c = next((c for c in ON if sum(1 for x in kids if c in (x.get("class") or [])) == 1), None)
            strict = bool(c)
            if not c and not any(c_ in (x.get("class") or []) for x in kids for c_ in ON):
                # none is on (the site's script turned the first one on when the page loaded): the CSS says which class
                c = next((s_ for (pc, s_) in on_pairs if pc in _cls(kids[0])), None)
            if not c: continue
            if any(set(stk.find_all(True)) & set(kids) for stk, _ in stacks): continue
            stacks.append((box, kids)); pcls = pcls or c
            if strict: has_strict = True
        # a stack none of whose items was on only counts beside one that is (its twin: the phone preview of the same
        # picture); alone it could be any row of N cards whose CSS has an active look
        if not stacks or not has_strict: continue
        k += 1; ids = [[] for _ in range(N)]
        for j, (box, kids) in enumerate(stacks):
            for i, x in enumerate(kids):
                x["id"] = x.get("id") or "gs-tp-%d-%d-%d" % (k, j, i); x["role"] = "tabpanel"; ids[i].append(x["id"])
                x.attrs.pop("aria-hidden", None)
                cl = [c for c in x.get("class") or [] if c != pcls]
                if i == on: cl.append(pcls)
                x["class"] = cl
        for i, t in enumerate(ts):
            t["aria-controls"] = " ".join(ids[i]); t["aria-selected"] = "true" if i == on else "false"
        tl["data-gs-pcls"] = pcls
        if tcls: tl["data-gs-tcls"] = tcls
        made += 1
    return made


# ---------------- content waiting for "scrolled into view" ----------------
REVEAL = ("is-in", "in-view", "inview", "is-inview", "is-visible", "revealed", "is-revealed", "aos-animate", "is-animated",
          "animated", "appeared", "is-appeared", "entered", "is-entered", "has-entered", "in-viewport", "is-in-viewport")
SCROLL_ONLY = {"in-view", "inview", "is-inview", "revealed", "is-revealed", "aos-animate", "appeared", "is-appeared", "entered",
               "is-entered", "has-entered", "in-viewport", "is-in-viewport"}
REVEALISH = re.compile(r"(?i)(reveal|fade|appear|aos|inview|in-view|scroll|anim|wow|motion|enter|rise|slide-?in|stagger|sr-|js-in)")
HIDE = re.compile(r"(?i)(opacity\s*:\s*0(\.0+)?\s*(;|!|$)|visibility\s*:\s*hidden|filter\s*:\s*blur|(^|;)\s*(translate|transform)\s*:)")
SHOW = re.compile(r"(?i)(opacity\s*:\s*1|visibility\s*:\s*visible|filter\s*:\s*none|(translate|transform)\s*:\s*none|translate\s*:\s*0)")


def reveals(soup, css):
    """Words and pictures the site's script shows once they scroll into view (it puts .is-in / .is-visible / .aos-animate
    on them): the copy has no script, so they stayed hidden or blurred (2026-11-10: bilvo.io's "one sentence away"
    heading). The class goes on from the start: the site's own CSS then draws them as they look once shown."""
    alt = "|".join(re.escape(x) for x in REVEAL); pairs = set()
    for _, sel, body in css_rules(css):
        for one in sel.split(","):
            for m in re.finditer(r"\.([A-Za-z_][\w-]*)(?:[.:\[][^\s>+~:]*)*:not\(\.(%s)\)" % alt, one):
                if HIDE.search(body): pairs.add((m.group(1), m.group(2)))
            for m in re.finditer(r"\.([A-Za-z_][\w-]*)((?:\.[A-Za-z_][\w-]*)*)\.(%s)(?![\w-])" % alt, one):
                # ".x.is-visible { opacity: 1 }" alone is also how tooltips and dropdowns show on hover: only a mark that
                # means "scrolled into view" (aos-animate, in-view …) or a class that says it reveals counts here
                if SHOW.search(body) and (m.group(3) in SCROLL_ONLY or REVEALISH.search(m.group(1))): pairs.add((m.group(1), m.group(3)))
    n = 0
    for c, r in pairs:
        for el in soup.find_all(class_=c):
            if r in (el.get("class") or []) or _in_bar(el) or el.has_attr("data-gs-open-host") or el.find_parent(attrs={"data-gs-open-host": True}) is not None: continue
            el["class"] = (el.get("class") or []) + [r]; n += 1
    return n


def page(soup, site, rel):
    css = site_css(site, rel, soup)
    out = {"menus": menus(soup, css), "faqs": accordions(soup, css), "tabs": tabs(soup, css)}
    out["reveals"] = reveals(soup, css)
    return out


if __name__ == "__main__":
    a = sys.argv[1:]
    if len(a) == 3 and a[0] == "page":
        f = Path(a[1]) / a[2]; s = BeautifulSoup(f.read_text(errors="ignore"), "html.parser"); r = page(s, a[1], a[2])
        if any(r.values()): f.write_text(str(s))
        print(json.dumps(r))
    else: sys.exit(__doc__)
