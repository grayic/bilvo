"""Bilvo menus — the site's navigation, edited as a simple list in the builder (2026-10-24: "we need easy option
to change menus and dropdown menus").

The menu lives in the shared header part (parts/header.html, see gsparts.py). A header usually carries the same links twice:
the desktop bar (`<nav>` in the header) and the phone menu (a `<nav>` inside the menu panel / dialog). `read` turns the
first bar nav into a list, `write` rebuilds EVERY nav in the header from one list, each in its own markup (the nav's first
link is the template, so classes and the skill's look stay), then gsparts.build copies the header into every page.

  items = [{"label": "Services", "href": "services.html", "children": [{"label": "Brakes", "href": "brakes.html"}]}, …]

A site can have several menus (2026-10-24: "customer can have multiple menus"): `read` lists them all — "main" (the
main menu and every copy of it), "h1"… (other header menus, e.g. "Account: Pricing · Log in"), "f1"… (the footer's link
lists, named by their column title) — and `write(site, items, menu)` rebuilds one. Footer menus take no dropdowns.

A link with children becomes, in a bar nav, a small dropdown (`.gs-dd`: the link, a chevron button, a panel); in the phone
menu, the link with its children listed under it (`.gs-sub-list`). The dropdown's CSS + JS ride inside the header part
(`<style data-gs-menu>` / `<script data-gs-menu>`), so they reach every page with it and leave with the last dropdown.

  python3 gsmenu.py read <site>
"""
import copy, json, os, re, sys, threading, time
from pathlib import Path

from bs4 import BeautifulSoup

import gsparts

MAX_ITEMS, MAX_CHILDREN, MAX_LABEL = 12, 12, 60
SAFE_HREF = re.compile(r"^(?:[A-Za-z0-9_./-]+\.html(?:#[\w-]*)?|#[\w-]*|https?://[^\s\"'<>]+|mailto:[^\s\"'<>]+|tel:[+\d\s()-]+|/[\w./-]*)$")
PANEL = re.compile(r"(?:^|[\s_-])(menu|drawer|mobile|offcanvas|off-canvas|sheet|overlay|panel)(?:$|[\s_-])", re.I)
STATE = {"active", "current", "is-active", "is-current", "w--current"}     # "this page" classes: never copied onto every link
GROUP = "data-gs-menu-group"                                               # a footer list saved from the Menu panel stays a menu
BAD = "Something in that menu wasn't right. Reload and try again."
CHEVRON = '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" aria-hidden="true"><path d="M18 9C18 9 13.58 15 12 15C10.42 15 6 9 6 9" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>'

CSS = """
.gs-dd{position:relative;display:inline-flex;align-items:center;gap:2px}
.gs-dd>a{white-space:nowrap}
.gs-dd__btn{appearance:none;border:0;background:none;padding:0;margin:0;cursor:pointer;display:inline-grid;place-items:center;width:22px;height:22px;border-radius:6px;color:inherit;opacity:.7}
.gs-dd__btn:hover,.gs-dd__btn:focus-visible{opacity:1}
.gs-dd__btn svg{display:block;transition:transform .2s ease}
.gs-dd.is-open>.gs-dd__btn svg{transform:rotate(180deg)}
.gs-dd__panel{position:absolute;z-index:70;top:calc(100% + 10px);left:-12px;min-width:220px;padding:8px;border-radius:12px;background:#fff;color:#16161a;box-shadow:0 14px 40px rgba(0,0,0,.18),0 0 0 1px rgba(0,0,0,.06);display:grid;gap:2px;opacity:0;visibility:hidden;translate:0 6px;transition:opacity .18s ease,translate .18s ease,visibility .18s}
.gs-dd__panel::before{content:"";position:absolute;left:0;right:0;top:-12px;height:12px}
.gs-dd.is-open>.gs-dd__panel{opacity:1;visibility:visible;translate:0 0}
@media (hover:hover){.gs-dd:hover>.gs-dd__panel{opacity:1;visibility:visible;translate:0 0}}
nav .gs-dd__panel a.gs-dd__link{display:block;padding:9px 12px;border-radius:8px;color:#16161a;background:none;text-decoration:none;font-size:15px;font-weight:500;line-height:1.3;text-transform:none;letter-spacing:normal;white-space:nowrap}
nav .gs-dd__panel a.gs-dd__link:hover,nav .gs-dd__panel a.gs-dd__link:focus-visible{background:rgba(0,0,0,.06)}
nav .gs-sub-list{display:grid;gap:4px;margin:2px 0 10px 18px}
.gs-sub-group{display:grid;grid-template-columns:minmax(0,auto) auto;justify-content:start;align-items:center;column-gap:6px}
.gs-sub-group>.gs-sub-list{grid-column:1/-1}
.gs-sub-group.gs-sub-ready:not(.is-open)>.gs-sub-list{display:none!important}
.gs-sub__btn{appearance:none;border:0;background:none;padding:0;margin:0;cursor:pointer;display:inline-grid;place-items:center;width:32px;height:32px;border-radius:8px;color:inherit;opacity:.75}
.gs-sub__btn svg{display:block;transition:transform .2s ease}
.gs-sub-group.is-open>.gs-sub__btn svg{transform:rotate(180deg)}
nav .gs-sub-list a.gs-sub{font-size:clamp(16px,4.4vw,20px);line-height:1.3;letter-spacing:normal;opacity:.82;padding:0}
@media (prefers-reduced-motion:reduce){.gs-dd__panel,.gs-dd__btn svg{transition:none}}
"""
JS = """(()=>{document.querySelectorAll('.gs-sub-group').forEach((g)=>{const a=g.querySelector(':scope>a'),l=g.querySelector(':scope>.gs-sub-list');if(!a||!l||g.querySelector(':scope>.gs-sub__btn'))return;
const b=document.createElement('button');b.type='button';b.className='gs-sub__btn';b.setAttribute('aria-expanded','false');b.setAttribute('aria-label','Show more under '+a.textContent.trim());b.innerHTML='""" + CHEVRON.replace("'", "\\'") + """';
a.after(b);g.classList.add('gs-sub-ready');b.addEventListener('click',(e)=>{e.preventDefault();e.stopPropagation();const o=!g.classList.contains('is-open');g.classList.toggle('is-open',o);b.setAttribute('aria-expanded',o?'true':'false')})});
const dds=document.querySelectorAll('[data-gs-dd]');if(!dds.length)return;
const close=(x)=>{x.classList.remove('is-open');const b=x.querySelector('.gs-dd__btn');b&&b.setAttribute('aria-expanded','false')};
dds.forEach((d)=>{const b=d.querySelector('.gs-dd__btn');if(!b)return;b.addEventListener('click',(e)=>{e.preventDefault();e.stopPropagation();const o=!d.classList.contains('is-open');dds.forEach(close);if(o){d.classList.add('is-open');b.setAttribute('aria-expanded','true')}})});
document.addEventListener('click',(e)=>{dds.forEach((d)=>{if(!d.contains(e.target))close(d)})});
document.addEventListener('keydown',(e)=>{if(e.key==='Escape')dds.forEach(close)})})();"""


# Older sites keep the menu script they were made with (2026-11-18 tester: the phone menu's Services list was always open,
# the script predated the tap-to-open sub-lists). refresh() brings any older menu script up to date, and adds the phone
# sub-list rules to an older menu style (only those lines: the style may carry the site's own colours since). Text-level,
# so nothing else in the file moves.
_SC_RX = re.compile(r"(<script\b[^>]*\bdata-gs-menu\b[^>]*>)(.*?)(</script>)", re.S)
_ST_RX = re.compile(r"(<style\b[^>]*\bdata-gs-menu\b[^>]*>)(.*?)(</style>)", re.S)
SUB_CSS = "\n".join(l for l in CSS.splitlines() if "gs-sub-group" in l or "gs-sub__btn" in l)


def refresh_text(t):
    """→ the page / part text with an up-to-date menu script (and phone sub-list rules), or None when nothing changes."""
    if "data-gs-menu" not in t or "gs-sub-list" not in t: return None
    out = _SC_RX.sub(lambda m: m.group(1) + (m.group(2) if "gs-sub-ready" in m.group(2) else JS) + m.group(3), t)
    out = _ST_RX.sub(lambda m: m.group(1) + (m.group(2) if "gs-sub-ready" in m.group(2) else m.group(2).rstrip() + "\n" + SUB_CSS + "\n") + m.group(3), out)
    return out if out != t else None


def refresh(site):
    """Bring every page and the header part of `site` up to the current menu script. → files changed."""
    site = Path(site); n = 0
    try:                                            # the blank site's menu button lines (gsblank.burger_fix_text)
        import gsblank
        for f in site.glob("*.css"):
            t = f.read_text(errors="replace"); new = gsblank.burger_fix_text(t)
            if new is not None: _save(f, new); n += 1
    except Exception as e: print("[menu] burger", repr(e)[:160], flush=True)
    for f in list(site.glob("*.html")) + list((site / "parts").glob("*.html")):
        try:
            t = f.read_text(errors="replace"); new = refresh_text(t)
            if new is not None: _save(f, new); n += 1
        except Exception as e: print("[menu] refresh", f.name, repr(e)[:160], flush=True)
    return n


def _save(f, text):
    """Write a file in one step (a publish copying the site mid-save never sees half a page)."""
    f = Path(f); tmp = f.with_name(".%s.%d-%d.tmp" % (f.name, os.getpid(), threading.get_ident()))
    try: tmp.write_text(text); os.replace(tmp, f)
    finally:
        if tmp.exists(): tmp.unlink()


def _is_panel(nav, head):
    for a in nav.parents:
        if a is head or a.name in (None, "[document]"): break
        if a.get("role") == "dialog" or a.get("aria-modal") == "true" or PANEL.search(" ".join(a.get("class") or []) + " " + (a.get("id") or "")): return True
    return False


def _navs(head):
    navs = head.find_all("nav")
    if not navs:      # a header with plain links and no <nav>: the links' common parent is the bar
        links = [a for a in head.find_all("a") if a.get("href") and not a.find_parent(class_=re.compile("logo"))]
        if links: navs = [links[0].parent]
    return navs


def _key(nav):
    return {a.get("href", "") for a, _, _ in _entries(nav)}


def _menus(head, extra=()):
    """The navs that ARE the site's menu: the first bar nav, plus every nav holding mostly the same links (the phone menu,
    a second copy). A different nav in the same header — "Pricing · Log in" on the right of a split header — stays as it is."""
    navs = _navs(head)
    if not navs: return [], None
    bar = next((n for n in navs if not _is_panel(n, head)), navs[0])
    mine = _key(bar)
    out = [bar] + [n for n in list(navs) + list(extra) if n is not bar and mine and len(_key(n) & mine) >= max(1, (len(mine) + 1) // 2)]
    return out, bar


def _logo(el, nav):
    for x in [el] + list(el.parents):
        if x is nav or x.name in (None, "[document]"): return False
        if any("logo" in c.lower() for c in x.get("class") or []): return True
    return False


DPANEL = re.compile(r"menu|panel|dropdown|mega|sub|list|flyout|popover|content", re.I)


def _design_dds(nav):
    """Dropdowns the design made by hand (2026-11-16: "menu and menu list is not matching" — the Bilvo site's Features
    mega menu and Resources button hid every other item): a wrapper whose first child is the trigger (a link, a button or a
    <summary>) and whose other children hold the dropdown's links. → {id(trigger): (wrapper, [links])}. They are kept exactly
    as the design made them: the menu list can rename, move or remove one, never rebuild it."""
    out = {}
    for w in nav.find_all(True):
        # an imported dropdown the builder rebuilt (gsauto.extras: Framer's "All Pages ⌄"): its toggle names the entry, its
        # list's links are the entry's children; kept as it is, like any dropdown the design made
        if w.has_attr("data-gs-dd") and not w.select_one(".gs-dd__btn"):
            t = w.find(attrs={"data-gs-dd-toggle": True}); lst = w.find(attrs={"data-gs-dd-list": True})
            if t is not None and lst is not None and t.find_parent(attrs={"data-gs-dd": True}) is w:
                out[id(t)] = (w, lst.find_all("a", href=True))
            continue
        if w.name in ("li", "ul", "ol", "a", "button") or w.has_attr("data-gs-dd") or "gs-sub-group" in (w.get("class") or []): continue
        kids = w.find_all(True, recursive=False)
        if len(kids) < 2: continue
        t = kids[0]
        if t.name not in ("a", "button", "summary") or t.find("a") or (t.name == "a" and not t.get("href")): continue
        panels = [k for k in kids[1:] if k.find("a", href=True)]
        if not panels: continue
        if not (w.name == "details" or t.has_attr("aria-haspopup") or t.has_attr("aria-expanded")
                or any(k.get("role") == "menu" or DPANEL.search(" ".join(k.get("class") or [])) for k in panels)): continue
        out[id(t)] = (w, [a for k in panels for a in k.find_all("a", href=True)])
    return out


def _dd_label(a):
    b = a.find(["b", "strong"])
    return _text(b) if b is not None and _text(b) else _text(a)


def _entries(nav):
    """The nav's top-level menu entries, in order: (link, children links, the element that holds the entry)."""
    out = []
    dds = _design_dds(nav); inside = {id(a) for _, links in dds.values() for a in links}
    for el in nav.find_all(True, recursive=True):
        if id(el) in dds:                                                                  # a dropdown the design made: one entry
            if id(el) not in inside: out.append((el, dds[id(el)][1], dds[id(el)][0]))
            continue
        if el.name != "a" or not el.get("href"): continue
        if id(el) in inside: continue
        if el.find_parent(class_="gs-dd__panel") or "gs-sub" in (el.get("class") or []): continue
        if _logo(el, nav): continue                                                       # the logo is not a menu item
        if el.find_parent("ul") and el.find_parent("ul").find_parent("li") and el.find_parent("ul").find_parent("li") in nav.descendants: continue   # a sub-item of a <li> dropdown
        kids, hold = [], el
        dd = el.find_parent(attrs={"data-gs-dd": True})
        if dd is not None and dd in nav.descendants:
            kids = [k for k in dd.select(".gs-dd__panel a")]; hold = dd
            li = dd.find_parent("li")                      # a dropdown inside <li>: the <li> is the entry (no empty <li> left behind)
            if li is not None and li in nav.descendants: hold = li
        else:
            li = el.find_parent("li")
            if li is not None and li in nav.descendants:
                sub = li.find("ul"); hold = li
                if sub: kids = [k for k in sub.find_all("a") if k.get("href")]
            nxt = el.find_next_sibling()
            if nxt is not None and "gs-sub-list" in (nxt.get("class") or []):
                kids = [k for k in nxt.find_all("a")]
                if el.parent is not None and "gs-sub-group" in (el.parent.get("class") or []): hold = el.parent   # the whole group goes
                if hold.parent is not None and hold.parent.name == "li" and hold.parent in nav.descendants: hold = hold.parent
        out.append((el, kids, hold))
    if not out: return out
    # the menu is the links that sit side by side with the first one (each maybe in its own wrapper, <div class=item><a>);
    # a link elsewhere in the nav (a "Get started" button in div.actions) is not a menu item and is never touched
    first, depth = out[0][2], 0
    while first.name not in ("li",) and first.parent is not None and first.parent is not nav and first.parent.name not in ("ul", "ol") \
            and sum(1 for a, _, _ in out if any(x is first.parent for x in a.parents)) == 1:
        first = first.parent; depth += 1
    def slot(h):
        for _ in range(depth):
            if h.parent is None or h.parent is nav: return None
            h = h.parent
        return h
    keep = []
    for a, kids, hold in out:
        s = slot(hold)
        if s is not None and s.parent is first.parent and (not depth or s.name == first.name): keep.append((a, kids, s))
    return keep


def _text(a):
    return re.sub(r"\s+", " ", a.get_text(" ", strip=True)).strip() or (a.get("aria-label") or "").strip()


def _page_head(soup):
    """A page's own header (a site without a shared header part): its first <header>, or the element marked as the header."""
    return soup.find(attrs={"data-gs-section": "header"}) or soup.find("header")


def safe_href(h):
    """A page (about.html, ./about, blog/, /pricing, page.html?x#y), a #section, or https / mailto / tel. Never javascript: or data:."""
    if not h or re.search(r"[\s\"'<>`\\\x00-\x20\x7f]", h): return False      # (browsers drop control characters: \x01javascript:)
    m = re.match(r"^([a-z][a-z0-9+.-]*):", h, re.I)
    if m: return m.group(1).lower() in ("http", "https", "mailto", "tel") and bool(SAFE_HREF.match(h) or re.match(r"^https?://", h, re.I))
    return not h.startswith("//")


def _clean(items):
    def one(x, kids):
        if not isinstance(x, dict) or not isinstance(x.get("children") or [], list): raise ValueError(BAD)
        lab = re.sub(r"\s+", " ", str((x or {}).get("label") or "")).strip()[:MAX_LABEL]
        href = str((x or {}).get("href") or "").strip()[:500]
        des = kids and bool((x or {}).get("design"))
        if not lab: raise ValueError("Every menu item needs a name.")
        if not (des and not href) and not safe_href(href): raise ValueError("“%s” needs a page or a web address that starts with https://." % lab)
        out = {"label": lab, "href": href}
        if des:                                  # the design's own dropdown: found again by what it was called when read
            out["design"] = True; out["key"] = re.sub(r"\s+", " ", str(x.get("key") or lab)).strip()[:MAX_LABEL]; out["children"] = []
            return out
        if kids:
            ch = (x or {}).get("children") or []
            if len(ch) > MAX_CHILDREN: raise ValueError("A dropdown can hold up to %d items." % MAX_CHILDREN)
            out["children"] = [one(c, False) for c in ch]
        return out
    if not isinstance(items, list) or not items: raise ValueError("The menu needs at least one item.")
    if len(items) > MAX_ITEMS: raise ValueError("A menu can hold up to %d items." % MAX_ITEMS)
    return [one(x, True) for x in items]


def _link(tpl, soup, label, href):
    a = copy.copy(tpl)
    for k in list(a.attrs):
        if k in ("href", "aria-current") or k.startswith("data-gs-") or k == "id": del a[k]
    a["href"] = href
    if re.match(r"https?://", href): a["target"] = "_blank"; a["rel"] = "noopener"
    else:
        for k in ("target", "rel"):
            if k in a.attrs: del a[k]
    cls = [c for c in (a.get("class") or []) if c.lower() not in STATE and not c.startswith("gse-")]   # (gse-*: that one link's own edits)
    if cls: a["class"] = cls
    elif "class" in a.attrs: del a["class"]
    a.clear(); a.append(label)
    return a


def _rebuild(nav, head, soup, items, menu_hrefs=None):
    """menu_hrefs: the main menu's links before this change. A copy of the menu (the phone menu) keeps its own extra links —
    "Log in", a "Start free" button — after the menu items, as they were."""
    ents = _entries(nav)
    if not ents: return False
    dds = _design_dds(nav)
    design = [(a, hold) for a, _, hold in ents if id(a) in dds]
    plain = [(a, hold) for a, kids, hold in ents if id(a) not in dds and not kids and a.name == "a"
             and (hold is a or (hold.name == "li" and len(hold.find_all("a")) == 1))]
    extras = [hold for a, _, hold in ents if menu_hrefs is not None and a.get("href", "") not in menu_hrefs and id(a) not in dds]
    base = next((e for e in ents if id(e[0]) not in dds and e[0].name == "a"), ents[0])   # new links copy a plain link, never a dropdown
    tpl = copy.copy(base[0])
    if tpl.name != "a": tpl.name = "a"; tpl.attrs = {}
    w = base[2]                                               # an entry's own wrapper (<li>, <div class=item>) wraps every new one
    li_tpl = copy.copy(w) if w.name == "li" or (w is not base[0] and not set(w.get("class") or []) & {"gs-dd", "gs-sub-group"}) else None
    if li_tpl is not None: li_tpl.clear()
    box = ents[0][2].parent                                   # where the entries sit (the nav, or its <ul>)
    first = ents[0][2]
    marker = soup.new_tag("i"); first.insert_before(marker)
    for _, _, hold in ents: hold.extract()
    panel = _is_panel(nav, head) or nav.has_attr("hidden") or bool(PANEL.search(" ".join(nav.get("class") or []) + " " + (nav.get("aria-label") or "")))
    norm = lambda t: re.sub(r"\s+", " ", t or "").strip().lower()
    for it in items:
        if it.get("design"):                     # the design's own dropdown goes back as it was: only its name / link follow
            hit = next(((a, h) for a, h in design if norm(_text(a)) in (norm(it.get("key")), norm(it["label"]))), None) \
                or next(((a, h) for a, h in design if it["href"] and a.get("href", "") == it["href"]), None)
            if hit is None:
                if not it["href"]: continue        # (a phone menu without this dropdown)
                it = dict(it, design=False)
            else:
                design.remove(hit); a, h = hit
                t = next((n for n in a.find_all(string=True, recursive=False) if n.strip()), None)
                if t is not None and norm(t) != norm(it["label"]): t.replace_with(re.sub(r"\S.*\S|\S", lambda m: it["label"], str(t), count=1, flags=re.S))
                if a.name == "a" and it["href"]: a["href"] = it["href"]
                if li_tpl is not None and h.name != "li" and w.name == "li":
                    li = copy.copy(li_tpl); li.append(h); h = li
                marker.insert_before(h); continue
        kids = it.get("children") or []
        if not kids:                             # a plain link that was already there stays itself (its own look and id)
            hit = next(((a, h) for a, h in plain if a.get("href", "") == it["href"] and norm(_text(a)) == norm(it["label"])), None) \
                or next(((a, h) for a, h in plain if a.get("href", "") == it["href"]), None)
            if hit is not None:
                plain.remove(hit); a, h = hit
                if norm(_text(a)) != norm(it["label"]):
                    t = next((n for n in a.find_all(string=True) if n.strip()), None)
                    if t is not None and len([n for n in a.find_all(string=True) if n.strip()]) == 1: t.replace_with(re.sub(r"\S.*\S|\S", lambda m: it["label"], str(t), count=1, flags=re.S))
                    else: a.clear(); a.append(it["label"])
                marker.insert_before(h); continue
        a = _link(tpl, soup, it["label"], it["href"])
        if not kids: node = a
        elif panel:
            node = soup.new_tag("div"); node["class"] = ["gs-sub-group"]; node.append(a)
            sub = soup.new_tag("div"); sub["class"] = ["gs-sub-list"]
            for k in kids:
                ka = _link(tpl, soup, k["label"], k["href"]); ka["class"] = (ka.get("class") or []) + ["gs-sub"]; sub.append(ka)
            node.append(sub)
        else:
            node = soup.new_tag("div"); node["class"] = ["gs-dd"]; node["data-gs-dd"] = ""
            node.append(a)
            b = soup.new_tag("button"); b["type"] = "button"; b["class"] = ["gs-dd__btn"]; b["aria-expanded"] = "false"; b["aria-label"] = "More in %s" % it["label"]
            b.append(BeautifulSoup(CHEVRON, "html.parser")); node.append(b)
            pn = soup.new_tag("div"); pn["class"] = ["gs-dd__panel"]
            for k in kids:
                ka = soup.new_tag("a"); ka["class"] = ["gs-dd__link"]; ka["href"] = k["href"]; ka.append(k["label"])
                if re.match(r"https?://", k["href"]): ka["target"] = "_blank"; ka["rel"] = "noopener"
                pn.append(ka)
            node.append(pn)
        if li_tpl is not None:
            li = copy.copy(li_tpl); li.append(node); node = li
        marker.insert_before(node)
    for x in extras: marker.insert_before(x)
    marker.decompose()
    return True


def part_file(site, name):
    """The shared part's file (header / footer) — made from the pages first when the site has none yet."""
    site = Path(site)
    if name not in gsparts.parts(site):
        try: gsparts.auto(site)
        except Exception: pass
    f = site / "parts" / (name + ".html")
    return f if f.exists() else None


def header_part(site): return part_file(site, "header")


def _page_foot(soup):
    return soup.find(attrs={"data-gs-section": "footer"}) or soup.find("footer")


def _name_of(el, root):
    """A menu's name: its aria-label, else the heading just above its links (a footer column's title)."""
    lab = (el.get("aria-label") or "").strip()
    if lab and not re.fullmatch(r"(?i)(main|primary|menu|navigation|site)( menu| navigation)?", lab): return lab[:40]
    for n in [el] + list(el.parents)[:3]:
        h = n.find(["h2", "h3", "h4", "h5", "h6", "strong"]) if n is not el else None
        if h is None:
            prev = n.find_previous_sibling()
            h = prev if prev is not None and (prev.name in ("h2", "h3", "h4", "h5", "h6", "p", "strong", "span", "div") and len(prev.get_text(strip=True)) < 40 and not prev.find("a")) else None
        if h is not None and not h.find("a") and 1 < len(h.get_text(strip=True)) < 40 and not el.find(lambda t: t is h): return h.get_text(" ", strip=True)[:40]
        if n is root: break
    return ""


def _footer_groups(foot):
    """The footer's link lists, innermost first: <nav>s, <ul>s, and blocks whose own children are 2+ links. A list of
    icon-only links (socials) is not a menu."""
    cand = []
    for el in foot.find_all(True):
        if el.name == "nav" or el.name == "ul" or el.has_attr(GROUP) or sum(1 for c in el.find_all("a", recursive=False) if c.get("href")) >= 2: cand.append(el)
    cand = [c for c in cand if not any(o is not c and o.name == "nav" and c in o.descendants for o in cand)]          # a <ul> inside a <nav>: the nav
    cand = [c for c in cand if c.name == "nav" or c.has_attr(GROUP) or not any(o is not c and o in c.descendants for o in cand)]          # innermost blocks
    out = []
    for c in cand:
        ents = _entries(c)
        if not c.has_attr(GROUP) and len(ents) < 2 or not c.has_attr(GROUP) and sum(1 for a, _, _ in ents if a.get_text(strip=True)) < max(2, len(ents) * 0.6): continue   # icons only (socials): not a menu
        if any(c in o.descendants for o in out): continue
        out.append(c)
    return out


def _groups(root, kind, extra=()):
    """[(id, name, [elements rebuilt together], dropdowns allowed)] for one header or footer."""
    if kind == "header":
        menus, bar = _menus(root, extra)
        if not menus: return []
        out = [("main", "Main menu", menus, True)]
        n = 0
        for nav in _navs(root):
            if nav in menus: continue
            n += 1; out.append(("h%d" % n, _name_of(nav, root) or ("Header menu %d" % (n + 1)), [nav], not _is_panel(nav, root)))
        return out
    out = []
    for i, g in enumerate(_footer_groups(root), 1):
        first = [_text(a) for a, _, _ in _entries(g)[:2]]
        out.append(("f%d" % i, "Footer: " + (_name_of(g, root) or ", ".join(first) + "…"), [g], False))
    return out


def _roots(site):
    """{"header": (root element, its soup, the part file or None), "footer": …} — from the shared parts, else the home page."""
    out = {}
    for kind, page_fn in (("header", _page_head), ("footer", _page_foot)):
        f = part_file(site, kind)
        if f:
            soup = BeautifulSoup(f.read_text(errors="ignore"), "html.parser"); out[kind] = (soup.find(True), soup, f)
        else:
            home = Path(site) / "index.html"
            if home.exists():
                soup = BeautifulSoup(home.read_text(errors="ignore"), "html.parser"); r = page_fn(soup)
                if r is not None: out[kind] = (r, soup, None)
    return out


def _items(el):
    dds = _design_dds(el); out = []
    for a, kids, _ in _entries(el):
        if id(a) in dds:
            out.append({"label": _text(a), "href": a.get("href", ""), "design": True, "key": _text(a), "count": len(kids),
                        "children": [{"label": _dd_label(k), "href": k.get("href", "")} for k in kids]})
        else: out.append({"label": _text(a), "href": a.get("href", ""), "children": [{"label": _text(k), "href": k.get("href", "")} for k in kids]})
    return out


def read(site):
    """Every menu on the site: the main menu (with its phone copy), other header menus, and the footer's link lists."""
    R = _roots(site); menus = []; phone = False
    for kind in ("header", "footer"):
        if kind not in R: continue
        root, soup, f = R[kind]
        outside = [n for n in soup.find_all("nav") if n not in root.descendants and not n.find_parent(["footer", "main", "article", "aside"])] if kind == "header" and f is None else []
        for mid, name, els, dd in _groups(root, kind, outside):
            src = els[0]
            if mid == "main": phone = any(_is_panel(n, root) or n.has_attr("hidden") for n in els[1:]) or len(els) > 1
            menus.append({"id": mid, "name": name, "where": kind, "dropdowns": dd, "items": _items(src)})
    pages = [str(p.relative_to(Path(site))) for p in gsparts.pages(Path(site))]
    if not menus: return {"menus": [], "items": [], "pages": pages, "error": "no_menu" if R else "no_header"}
    main = next((m for m in menus if m["id"] == "main"), menus[0])
    return {"menus": menus, "items": main["items"], "pages": pages, "phone": phone}


def _style(head, soup):
    """The dropdown style + script ride in the header while any dropdown or phone sub-list is in it."""
    for x in head.find_all(attrs={"data-gs-menu": True}): x.decompose()
    if head.find(attrs={"data-gs-dd": True}) or head.find(class_="gs-sub-list"):
        st = soup.new_tag("style"); st["data-gs-menu"] = ""; st.string = CSS; head.append(st)
        sc = soup.new_tag("script"); sc["data-gs-menu"] = ""; sc.string = JS; head.append(sc)


def _sync(navs, old, items):
    """A second header menu ("Pricing · Log in") is often repeated as extra links in the phone menu: those copies follow a
    rename, a new link or a removal, matched by the old (link, name) pairs. Items added to the menu aren't added there."""
    n = 0
    for nav in navs:
        for a, _, hold in _entries(nav):
            k = (a.get("href", ""), _text(a))
            if k not in old: continue
            i = old.index(k)
            if i < len(items):
                a["href"] = items[i]["href"]; a.clear(); a.append(items[i]["label"]); n += 1
            else: hold.decompose(); n += 1
    return n


def _apply(root, soup, kind, mid, items, outside=()):
    """Rebuild menu `mid` inside `root`. → False when it isn't there."""
    g = next((x for x in _groups(root, kind, outside) if x[0] == mid), None)
    if g is None: return False
    _, _, els, dd = g
    if not dd: items = [dict(it, children=[]) for it in items]
    hrefs = _key(els[0]); old = [(a.get("href", ""), _text(a)) for a, _, _ in _entries(els[0])]
    if not sum(1 for n in els if _rebuild(n, root, soup, items, None if n is els[0] else hrefs)): return False
    if kind == "footer": els[0][GROUP] = ""          # one item or icon links later, it is still this menu (ids don't shift)
    if kind == "header" and mid != "main":
        main = next((x for x in _groups(root, kind, outside) if x[0] == "main"), None)
        if main: _sync([n for n in main[2][1:]], old, items)
    if kind == "header": _style(root, soup)
    return True


def write(site, items, menu="main", later=None, now=None):
    """Rebuild one menu (`menu` = an id from read) from `items`; every copy of it follows, on every page. → {"pages": …}
    later (a list): only the pages in `now` follow at once, the others are handed back as one step to run after the answer
    (2026-11-15: "Everything should load super fast" — a menu change rewrote all 114 Bilvo pages before answering)."""
    items = _clean(items)
    menu = str(menu or "main")
    if not re.fullmatch(r"main|[hf]\d{1,2}", menu): raise ValueError("Unknown menu.")
    kind = "footer" if menu.startswith("f") else "header"
    f = part_file(site, kind)
    if not f:                     # no shared part: every page's own header / footer gets the change
        changed = []
        for pg in gsparts.pages(Path(site)):
            soup = BeautifulSoup(pg.read_text(errors="ignore"), "html.parser"); root = (_page_head if kind == "header" else _page_foot)(soup)
            if root is None: continue
            outside = [n for n in soup.find_all("nav") if n not in root.descendants and not n.find_parent(["footer", "main", "article", "aside"])] if kind == "header" else []
            if not _apply(root, soup, kind, menu, items, outside): continue
            me = pg.name
            for a in root.find_all("a", href=True):          # this page's own link, as gsparts marks it for shared parts
                if a["href"].split("#")[0].split("/")[-1] == me and "#" not in a["href"]: a["aria-current"] = "page"
            _save(pg, str(soup)); changed.append(str(pg.relative_to(Path(site))))
        if not changed: raise ValueError("That menu couldn't be found on the pages.")
        return {"pages": changed}
    soup = BeautifulSoup(f.read_text(errors="ignore"), "html.parser"); root = soup.find(True)
    g0 = next((x for x in _groups(root, kind) if x[0] == menu), None)
    old = _key(g0[2][0]) if g0 else set()
    if not _apply(root, soup, kind, menu, items): raise ValueError("That menu couldn't be found.")
    _save(f, str(root).strip() + "\n")
    if later is not None:
        sel = [Path(site) / x for x in (now or []) if x and (Path(site) / x).is_file()]
        if sel: gsparts.build(Path(site), only=sel)
        if sel and menu == "main" and old: _phones(site, items, old, sel)
        # the other pages a few at a time after the answer (the workspace server), each one's loose phone menu right after it.
        # A page not reached yet may still have a phone menu from an earlier menu change that is also on its way: the menus
        # of the last few changes are recognised too. The step stops once the header's menu is no longer this one (Undo
        # put the old one back, or a newer menu change took over — its own step brings its menu to every page).
        g1 = next((x for x in _groups(root, kind) if x[0] == menu), None)
        want = _key(g1[2][0]) if g1 else None
        k_ = str(Path(site)); now_t = time.time()
        olds = [o for t_, o in _RECENT.get(k_, []) if now_t - t_ < 900] + [old]
        _RECENT[k_] = [(t_, o) for t_, o in _RECENT.get(k_, []) if now_t - t_ < 900][-5:] + [(now_t, old)]
        later.append(phones_rest(site, f.relative_to(Path(site)).as_posix(), kind, menu, items, olds, want) if menu == "main" and old
                     else gsparts.Rest(site))
        return {"pages": [str(x.relative_to(Path(site))) for x in sel], "later": True}
    return _rest(site, menu, items, old)


def _rest(site, menu, items, old):
    """Every page gets the menu (the shared header / footer written into them), and loose phone copies follow."""
    r = gsparts.build(Path(site))
    if menu == "main" and old:    # a phone menu that sits outside the shared header (next to it on each page) follows too
        for rel in _phones(site, items, old, gsparts.pages(Path(site))):
            if rel not in r.get("pages", []): r.setdefault("pages", []).append(rel)
    return r


_RECENT = {}         # site → [(time, the main menu's links before a change)]: phone menus not reached yet may still show those


def phones_rest(site, part, kind, menu, items, olds, want):
    """The menu change's step for the waiting pages (gsparts.Rest after): each page's loose phone menu, once the shared
    header is in it. It stops once the header's menu is no longer this one (Undo put the old one back, or a newer menu change
    took over — its own step brings its menu to every page). Plain data, kept on disk by the workspace server (a restart goes
    on from it, review 2026-12-04). part: the file holding the menu, relative to the site."""
    import gsparts
    site = Path(site); olds = [set(o) for o in olds if o]; want = set(want) if want is not None else None
    def phones_(files):
        f = site / part
        try:
            rt = BeautifulSoup(f.read_text(errors="ignore"), "html.parser").find(True)
            gn = next((x for x in _groups(rt, kind) if x[0] == menu), None) if rt is not None else None
            if gn is None or _key(gn[2][0]) != want: return
        except OSError: return
        _phones(site, items, olds, files)
    return gsparts.Rest(site, phones_, state=lambda: {"kind": "phones", "part": part, "menu_kind": kind, "menu": menu, "items": items,
                                                      "olds": [sorted(o) for o in olds], "want": sorted(want) if want is not None else None})


_NOT_TAGS = re.compile(r"<style\b.*?</style\s*>|<script\b.*?</script\s*>|<!--.*?-->", re.S)


def _phones(site, items, old, files):
    """A phone menu that sits outside the shared header (next to it on each page) gets the menu too. old: the menu's links
    before the change (or a list of such sets, newest last: the phone menu may show any of them). → pages changed"""
    olds = [o for o in (old if isinstance(old, list) else [old]) if o]
    out = []
    # a page with no more <nav>s than the shared parts it holds bring has no loose one: never parsed (2026-12-04, a 654-page
    # site parsed every page here after every menu change). A page with its own version of a part is always looked at.
    navs, texts = {}, {}
    for f in (Path(site) / "parts").glob("*.html"):
        try: texts[f.stem] = f.read_text(errors="ignore").lower()
        except OSError: pass
    for n, t_ in texts.items():
        # a component inside another one: its <nav>s are already counted in the outer one's file
        if any('data-gs-part="%s"' % n in o_ for m_, o_ in texts.items() if m_ != n): continue
        navs[n] = len(re.findall(r"<nav\b", _NOT_TAGS.sub(" ", t_)))
    for pg in files:
        try: t = Path(pg).read_text(errors="ignore")
        except OSError: continue
        low = t.lower()
        if "data-gs-own" not in low:
            # only real tags count: the component page styles in <head> name data-gs-part="…" too (gspartcss :where(…)),
            # which made a page with a loose phone menu look covered and skipped (review 2026-12-04)
            tags = _NOT_TAGS.sub(" ", low)
            inparts = sum(c * len(re.findall(r'<[a-z][^>]*\sdata-gs-part=["\']%s["\']' % re.escape(n), tags)) for n, c in navs.items() if c)
            if len(re.findall(r"<nav\b", tags)) <= inparts: continue
        ps = BeautifulSoup(t, "html.parser"); hd = _page_head(ps)
        if hd is None: continue
        hit = False
        for n in ps.find_all("nav"):
            if n in hd.descendants or n.find_parent(["footer", "main", "article", "aside"]): continue
            k = _key(n)
            # the menu this phone copy shows: an exact match first, else the closest (most shared, fewest unlike links)
            ok_ = [o for o in olds if len(k & o) >= max(1, (len(o) + 1) // 2)]
            o = max(ok_, key=lambda o: (k == o, len(k & o) - len(k ^ o))) if ok_ else None
            if o is not None and _rebuild(n, hd, ps, items, o): hit = True
        if hit:
            _style(hd, ps); _save(Path(pg), str(ps)); out.append(str(Path(pg).relative_to(Path(site))))
    return out


if __name__ == "__main__":
    if len(sys.argv) >= 3 and sys.argv[1] == "read": print(json.dumps(read(sys.argv[2]), indent=1))
    else: sys.exit(__doc__)


# ---------------- two tabs (or devices) changing one menu (2026-12-06, multi-tab editing) ----------------
# The Menu panel sends the whole list it shows plus the list it started from ("base"). When the menu changed since (another
# tab, another device, an AI app), both changes are kept: a 3-way merge item by item, like the page merge in gscollab.
def _norm(it):
    if not isinstance(it, dict): return {}
    out = {"label": re.sub(r"\s+", " ", str(it.get("label") or "")).strip(), "href": str(it.get("href") or "").strip()}
    if it.get("design"): out["design"] = True; out["key"] = re.sub(r"\s+", " ", str(it.get("key") or out["label"])).strip()
    ch = it.get("children")
    if isinstance(ch, list) and ch: out["children"] = [_norm(c) for c in ch]
    return out


def norm_items(items):
    return [_norm(x) for x in items] if isinstance(items, list) else []


def _ialign(a, b):
    """base index → other index: the same item first (nearest), then the same link, then the same name."""
    m, used = {}, set()
    for test in (lambda x, y: x == y,
                 lambda x, y: x.get("href") not in ("", "#", None) and x.get("href") == y.get("href"),
                 lambda x, y: x.get("label") and x.get("label") == y.get("label")):
        for _, i, j in sorted((abs(i - j), i, j) for i, x in enumerate(a) for j, y in enumerate(b) if test(x, y)):
            if i not in m and j not in used: m[i] = j; used.add(j)
    return m


def _reord(mp):
    seq = [mp[i] for i in sorted(mp)]
    return any(seq[k] > seq[k + 1] for k in range(len(seq) - 1))


def _merge_one(b, m, t):
    if m == t or t == b: return m
    if m == b: return t
    out = {}
    for k in ("label", "href", "design", "key"):
        v = m.get(k) if m.get(k) != b.get(k) else t.get(k)
        if v not in (None, "", False) or k in ("label", "href"): out[k] = v if v is not None else ""
    if out.get("design"): out["children"] = []
    else:
        ch = merge_items(b.get("children") or [], m.get("children") or [], t.get("children") or [])
        if ch: out["children"] = ch
    return out


def merge_items(base, mine, theirs):
    """→ the menu with both sides' changes. An item one side removed and the other changed stays; both renamed the same
    item: mine (the newer save) shows."""
    B, M, T = norm_items(base), norm_items(mine), norm_items(theirs)
    if M == T or T == B: return M
    if M == B: return T
    mM, mT = _ialign(B, M), _ialign(B, T)
    mine_first = not (_reord(mT) and not _reord(mM))       # the order follows mine, unless only theirs moved things
    P, mP, Q, mQ = (M, mM, T, mT) if mine_first else (T, mT, M, mM)
    pick = (lambda b, p, q: _merge_one(b, p, q)) if mine_first else (lambda b, p, q: _merge_one(b, q, p))
    revP, revQ = {j: i for i, j in mP.items()}, {k: i for i, k in mQ.items()}
    added_p = [x for j, x in enumerate(P) if j not in revP]
    after, prev = {}, -1
    for k, x in enumerate(Q):
        if k in revQ: prev = revQ[k]; continue
        if x in added_p: added_p.remove(x); continue        # both added the very same item: once
        after.setdefault(prev, []).append(x)
    out = list(after.get(-1, []))

    def gone_from_p(i):                                     # P removed it: stays removed unless Q changed it
        k = mQ.get(i)
        if k is not None and Q[k] != B[i]: out.append(Q[k])
        out.extend(after.get(i, []))
    last = -1
    for j, x in enumerate(P):
        i = revP.get(j)
        if i is None: out.append(x); continue
        for d in range(last + 1, i):
            if d not in mP: gone_from_p(d)
        last = max(last, i)
        k = mQ.get(i)
        if k is None:
            if x != B[i]: out.append(x)                     # Q removed it, P changed it: kept
        else: out.append(pick(B[i], x, Q[k]))
        out.extend(after.get(i, []))
    for d in range(last + 1, len(B)):
        if d not in mP: gone_from_p(d)
    return out
