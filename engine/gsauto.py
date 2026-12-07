"""Import without AI (2026-10-29): the builder's own tools make a copied site the builder's way — no AI, no cost —
so a customer can import before (or without) connecting an AI. What an AI would still add (one copy per section instead
of Framer's per-screen-size copies, a second toggle state, CMS lists) waits for "Tidy with AI".

  python3 /opt/gsws/gsauto.py tidy <site folder> [page …]   plan → sliders → styles, components, SEO → layer names
                                                              (all pages when none are named) → .grayskills/import/auto.json

Safe to run again: every step leaves what is already done as it is.
"""
import json, re, sys, time
import gshtml                                     # the real end of <head> / <body> (2026-11-15)
from pathlib import Path

from bs4 import BeautifulSoup

sys.path.insert(0, str(Path(__file__).parent))
import gsaria, gscmsauto, gsimport, gsitems, gsplan, gssite, gssizes, gstheme  # noqa: E402
import gsmenu, gssafe  # noqa: E402

AUTO = Path(".grayskills") / "import" / "auto.json"
# Framer keeps a section once per screen size; these classes hide each copy at the other sizes (hidden-<id> per breakpoint)
SIZE_NAMES = {"desktop": "Desktop", "tablet": "Tablet", "phone": "Phone"}


def _sig(el): return (el.name, tuple(sorted(c for c in (el.get("class") or []) if not c.startswith(("gse-", "framer-v-")))))


def _small(el):
    """A control with no words of its own: an arrow button (an icon, an empty box or a single character)."""
    return len(el.get_text(strip=True)) <= 2 and len(el.find_all(True)) <= 12


def _pairs(root):
    """Two look-alike word-less controls side by side: a slider's prev / next arrows (left one first)."""
    out = []
    for p in [root] + root.find_all(True):
        kids = [k for k in p.find_all(True, recursive=False) if k.name not in ("script", "style")]
        if len(kids) != 2 or kids[0].name != kids[1].name or not all(_small(k) for k in kids): continue
        nm = [(k.get("data-framer-name") or "") + " " + (k.get("aria-label") or "") for k in kids]
        if _sig(kids[0]) == _sig(kids[1]) or nm[0].strip() and nm[0] == nm[1] or all(re.search(r"(?i)button|arrow|chevron", x) for x in nm): out.append(kids)
        elif len(kids) == 2 and all(re.search(r"(?i)\b(prev|previous|back|left)\b", (k.get("aria-label") or "") + " " + (k.get("data-framer-name") or "") + " " + " ".join(k.get("class") or []))
                                    or re.search(r"(?i)\b(next|forward|right)\b", (k.get("aria-label") or "") + " " + (k.get("data-framer-name") or "") + " " + " ".join(k.get("class") or []))
                                    for k in kids) and all(_small(k) for k in kids): out.append(kids)
    # not a slider's arrows: two icons inside one link or button (its hover swaps one arrow for the next, Algenos
    # 2026-10-30), or two arrows that point the same way ("arrow-right" twice)
    def same_way(x):
        nm = [((k.get("data-framer-name") or "") + " " + (k.get("aria-label") or "")).strip().lower() for k in x]
        return nm[0] == nm[1] and re.search(r"\b(right|left|next|prev|previous|forward|back)\b|-(right|left)\b", nm[0])
    out = [x for x in out if not x[0].find_parent(["a", "button"]) and not same_way(x)]
    # the outermost pair only (an arrow's own icon parts can pair up too)
    return [x for x in out if not any(y is not x and (y[0] in x[0].parents or y[1] in x[0].parents) for y in out)]


def _rows(sec):
    """Rows of 3+ look-alike cards. Framer gives each card its own wrapper class, so a card is also matched by what is
    inside it (the same component)."""
    out = []
    for p in [sec] + sec.find_all(True):
        kids = [k for k in p.find_all(True, recursive=False) if k.name not in ("script", "style", "svg")]
        if len(kids) < 3: continue
        inner = lambda k: _sig(k.find(True)) if k.find(True) is not None else None
        for key in (_sig, inner):
            by = {}
            for k in kids: by.setdefault(key(k), []).append(k)
            best = max(by.values(), key=len)
            if len(best) >= 3 and len(best) >= len(kids) - 1 and key(best[0]) is not None and all(i.get_text(strip=True) for i in best):
                out.append({"items": best, "parent": p}); break
    return out


def _common(a, b):
    pa = [a] + list(a.parents)
    return next((x for x in [b] + list(b.parents) if x in pa), None)


def sliders(soup, sec):
    """Rebuild every slider in a section the builder's way (gsplan.ui runs it): the row of 3+ look-alike cards becomes
    [data-gs-slides], its arrows [data-gs-prev] / [data-gs-next], their common box [data-gs-slider]. Each screen-size copy
    has its own slider. → how many were made."""
    n = 0
    for pair in _pairs(sec):
        if pair[0].find_parent(attrs={"data-gs-slider": True}): continue
        best = None
        for g in _rows(sec):
            par = g["parent"]
            if pair[0] in par.find_all(True) or par.find_parent(attrs={"data-gs-slides": True}) is not None: continue
            box = _common(par, pair[0])
            if box is None or box is sec.parent: continue
            up = lambda e: next(i for i, x in enumerate([e] + list(e.parents)) if x is box)
            d = up(par) + up(pair[0])                    # the row nearest the arrows (not a logo row further out)
            if best is None or d < best[0]: best = (d, par, box)
        if best is None: continue
        _, par, box = best
        par["data-gs-slides"] = ""; par["data-gs-own-size"] = ""; box["data-gs-slider"] = ""     # its cards keep their own width
        pair[0]["data-gs-prev"] = ""; pair[1]["data-gs-next"] = ""
        for b in pair:
            b["role"] = b.get("role") or "button"; b["tabindex"] = b.get("tabindex") or "0"
            b["aria-label"] = b.get("aria-label") or ("Previous" if b is pair[0] else "Next")
        n += 1
    return n


DRAW_CSS = ("@keyframes gs-draw{from{stroke-dashoffset:var(--gs-len)}to{stroke-dashoffset:0}}"
            "@media (prefers-reduced-motion:reduce){[data-gs-draw]{animation:none!important}}")


def draws(soup):
    """Line drawings that draw themselves (Framer animates an SVG path's dash from hidden to drawn, again and again): the
    copy kept only the hidden start. They loop with CSS now (draw in, draw out) and show fully drawn when motion is off
    (Algenos "Our simple process", 2026-10-30). → paths."""
    n = 0
    for el in soup.find_all(["path", "line", "polyline", "polygon", "circle", "rect", "ellipse"]):
        da = re.findall(r"[\d.]+", str(el.get("stroke-dasharray") or ""))
        try: off = float(el.get("stroke-dashoffset") or "x")
        except ValueError: continue
        if len(da) != 2 or abs(float(da[0]) - float(da[1])) > 1 or float(da[0]) < 10 or off < 0.9 * float(da[0]): continue
        L = round(float(da[0]), 2)
        del el["stroke-dashoffset"]; el["data-gs-draw"] = ""
        el["style"] = ((el.get("style") or "").rstrip("; ") + ";" if el.get("style") else "") + \
            "--gs-len:%s;stroke-dashoffset:0;animation:gs-draw 3.2s ease-in-out infinite alternate" % L
        n += 1
    if n and soup.head and not soup.head.find("style", attrs={"data-gs-import": "draw"}):
        st = soup.new_tag("style"); st["data-gs-import"] = "draw"; st.string = DRAW_CSS; soup.head.append(st)
    return n


def framer_tabs(soup):
    """Framer tabs built as one component: tab buttons named "Active" / "Inactive" (one Active) and as many panels, one
    shown and the rest hidden (opacity 0). The buttons switch the panels and their own look (Algenos 2026-10-30).
    → tab sets made."""
    n = 0
    for p in soup.find_all(True):
        if p.find_parent(attrs={"data-gs-ftabs": True}): continue
        ks = p.find_all(True, recursive=False)
        ops = [gsimport.OPAC.search(k.get("style") or "") for k in ks]
        panels = [k for k, o in zip(ks, ops) if o]
        if len(panels) < 2 or [k for k, o in zip(ks, ops) if o and float(o.group(1)) >= 0.99].__len__() != 1: continue
        if any(float(o.group(1)) > 0.02 and float(o.group(1)) < 0.99 for o in ops if o): continue
        if not all(k.find("img") or k.get_text(strip=True) for k in panels): continue
        shown = next(i for i, k in enumerate(panels) if float(gsimport.OPAC.search(k["style"]).group(1)) >= 0.99)
        # the tab buttons: the nearest box above that holds exactly as many Active / Inactive pieces, one of them Active
        root = None
        for up in p.parents:
            if up.name in ("body", "html", "[document]"): break
            ts = [t for t in up.find_all(attrs={"data-framer-name": re.compile(r"^(Active|Inactive)$")}) if not t.find_parent(attrs={"data-framer-name": re.compile(r"^(Active|Inactive)$")})]
            if ts:
                if len(ts) == len(panels) and [t["data-framer-name"] for t in ts].count("Active") == 1 and \
                        [t["data-framer-name"] for t in ts].index("Active") == shown and not any(p in t.parents for t in ts):
                    root = up
                break
        if root is None: continue
        on_c = set(ts[shown].get("class") or []); off_c = set(next(t for t in ts if t is not ts[shown]).get("class") or [])
        root["data-gs-ftabs"] = ""; root["data-gs-ft-on"] = " ".join(sorted(on_c - off_c)); root["data-gs-ft-off"] = " ".join(sorted(off_c - on_c))
        for i, t in enumerate(ts): t["data-gs-ftab"] = str(i)
        for i, k in enumerate(panels): k["data-gs-fpanel"] = str(i)
        n += 1
    return n


def framer_slideshows(soup):
    """Framer's Slideshow / Carousel component: a <section> kept invisible (opacity 0.001) until its script measures it,
    a list of cards (the set twice, so it can loop), Previous / Next buttons and page dots. → sliders made."""
    n = 0
    for nxt in soup.find_all("button", attrs={"aria-label": "Next"}):
        box = next((x for x in nxt.parents if x.name in ("section", "div") and x.find("ul") is not None), None)
        if box is None or box.has_attr("data-gs-slider"): continue
        prev = box.find("button", attrs={"aria-label": "Previous"}); ul = box.find("ul")
        if prev is None or ul is None: continue
        strip = lambda st, pat: re.sub(r";{2,}", ";", re.sub(pat, "", st or "")).strip("; ")
        box["style"] = strip(box.get("style"), r"(?i)(^|;)\s*opacity\s*:\s*0?\.0*1?\s*(?=;|$)")
        ul["style"] = strip(ul.get("style"), r"(?i)(^|;)\s*(touch-action|cursor)\s*:[^;]*(?=;|$)")
        items = ul.find_all("li", recursive=False)
        # the loop's extra sets (a Carousel writes the set twice, a Slideshow three times): only the first set stays
        tx = [i.get_text(" ", strip=True) + "|" + " ".join(m.get("src") or "" for m in i.find_all(["img", "video"])) for i in items]
        per = next((k for k in range(2, len(items) // 2 + 1) if len(items) % k == 0
                    and all(tx[j] == tx[j % k] for j in range(len(items)))), None)
        if per:
            for i in items[per:]: i.decompose()
            items = items[:per]
        # a Slideshow keeps every slide (its box: the li's own child) hidden until its script places them (2026-11-22,
        # db.agency: the testimonial videos stayed a black box): the copy shows them, side by side as its script lays them
        for li in items:
            for sl in [li] + li.find_all(True, recursive=False):
                if sl.get("style"):
                    sl["style"] = strip(sl["style"], r"(?i)(^|;)\s*visibility\s*:\s*hidden\s*(?=;|$)")
        for sec_ in [x for x in ul.parents if x is not box and box in x.parents] + [box]:   # the slideshow's own invisible box
            if sec_.get("style"): sec_["style"] = strip(sec_["style"], r"(?i)(^|;)\s*opacity\s*:\s*0?\.0*1?\s*(?=;|$)")
        box["data-gs-slider"] = ""; ul["data-gs-slides"] = ""; ul["data-gs-own-size"] = ""
        prev["data-gs-prev"] = ""; nxt["data-gs-next"] = ""
        for dot in box.find_all("button", attrs={"aria-label": re.compile(r"^Scroll to page")}):
            pa = dot.parent
            grp = pa is not None and len(pa.find_all("button", recursive=False)) > 1 and not pa.find("button", attrs={"aria-label": re.compile(r"^(Next|Previous)$")})
            (pa if grp else dot)["hidden"] = ""                  # the page dots: drawn by its script
        n += 1
    return n


def webflow(soup):
    """Webflow's own sliders and tabs (w-slider, w-tabs) the builder's way: their markup says exactly what each part is.
    → (sliders, tabs) made."""
    ns = nt = 0
    for sl in soup.select(".w-slider"):
        mask = sl.select_one(".w-slider-mask")
        if mask is None or sl.has_attr("data-gs-slider"): continue
        sl["data-gs-slider"] = ""; mask["data-gs-slides"] = ""; mask["data-gs-own-size"] = ""      # Webflow's slide widths
        if sl.get("data-autoplay") == "true":
            try: sl["data-gs-auto"] = str(max(2000, int(float(sl.get("data-delay") or 4000))))
            except ValueError: pass
        for cls, att, lab in ((".w-slider-arrow-left", "data-gs-prev", "Previous"), (".w-slider-arrow-right", "data-gs-next", "Next")):
            for b in sl.select(cls):
                b[att] = ""; b["role"] = "button"; b["tabindex"] = "0"; b["aria-label"] = b.get("aria-label") or lab
        for nav in sl.select(".w-slider-nav"): nav["hidden"] = ""           # its dots were drawn by Webflow's script
        ns += 1
    for k, nav in enumerate(soup.select(".w-nav")):                # Webflow's phone menu: its button opens its own menu
        btn, menu = nav.select_one(".w-nav-button"), nav.select_one(".w-nav-menu")
        if btn is None or menu is None or btn.has_attr("data-gs-menu-btn"): continue
        mid = menu.get("id") or "gs-wf-menu-%d" % k; menu["id"] = mid; menu["data-gs-wf"] = ""; menu["data-gs-menu-panel"] = ""
        btn["data-gs-menu-btn"] = ""; btn["role"] = "button"; btn["tabindex"] = "0"; btn["aria-controls"] = mid; btn["aria-expanded"] = "false"
        btn["aria-label"] = btn.get("aria-label") or "Menu"
        if soup.head and not soup.find("style", attrs={"data-gs-import": "wf-menu"}):
            st = soup.new_tag("style"); st["data-gs-import"] = "wf-menu"
            # opened the way Webflow's script opens it: data-nav-menu-open (the site's own styles draw the open menu), placed
            # where Webflow's overlay would be, under the bar. Nothing of ours on it (2026-10-29: our own white box showed)
            st.string = ".w-nav-menu[data-nav-menu-open]{display:block!important;position:absolute;left:0;right:0;top:100%;z-index:1000}"   # the bar keeps its own position
            soup.head.append(st)
        ns += 0
    for dd in soup.select(".w-dropdown"):                       # Webflow dropdowns (menus): open on hover / click
        if dd.select_one(".w-dropdown-toggle") is not None and dd.select_one(".w-dropdown-list") is not None: dd["data-gs-dd"] = ""
    for i, tb in enumerate(soup.select(".w-tabs")):
        menu, content = tb.select_one(".w-tab-menu"), tb.select_one(".w-tab-content")
        if menu is None or content is None or menu.get("role") == "tablist": continue
        links, panes = menu.select(".w-tab-link"), content.select(".w-tab-pane")
        if not links or len(links) != len(panes): continue
        menu["role"] = "tablist"
        on = next((k for k, l in enumerate(links) if "w--current" in (l.get("class") or [])), 0)
        for k, (l, pn) in enumerate(zip(links, panes)):
            pid = pn.get("id") or "gs-tab-%d-%d" % (i, k); pn["id"] = pid; pn["role"] = "tabpanel"
            l["role"] = "tab"; l["aria-controls"] = pid; l["aria-selected"] = "true" if k == on else "false"
            if l.name == "a": l["href"] = "#" + pid
            if k == on: pn.attrs.pop("hidden", None)
            else: pn["hidden"] = ""
            pn["class"] = [c for c in pn.get("class") or [] if c != "w--tab-active"]
        nt += 1
    return ns, nt


def _jsig(e):
    """The recorder's address of an element (gsimport REC_FIND): tag.classes of it, its parent and grandparent."""
    def one(x):
        if x is None or not getattr(x, "name", None) or x.name == "[document]": return ""
        return x.name + "." + ".".join(c for c in (x.get("class") or []) if not re.match(r"^(framer-v-|gse-|is-|active|w--)", c))
    return "<".join(one(x) for x in (e, e.parent, e.parent.parent if e.parent is not None else None))


def _leaf(e): return not any(c.get_text(strip=True) for c in e.find_all(True, recursive=False))


def switches(site, rel, soup):
    """Monthly / Yearly switches recorded on the original page (gsimport.record_switches): each changing text gets
    data-monthly / data-yearly, the two options data-gs-set (gs-ui.js switches them). Every screen-size copy too.
    → how many switches were made."""
    try: rec = json.loads((Path(site) / ".grayskills" / "import" / "switches.json").read_text()).get(rel) or []
    except Exception: return 0
    norm = lambda s: re.sub(r"\s+", " ", s or "").strip()
    leaves = [e for e in soup.find_all(True) if _leaf(e) and e.get_text(strip=True) and e.name not in ("script", "style")]
    made = 0
    for sw in rec:
        hit = 0
        for key, state in (("m", "monthly"), ("y", "yearly")):
            for e in leaves:
                if _jsig(e) == sw[key]["s"] and norm(e.get_text()) == sw[key]["t"]:
                    btn = e.parent if e.parent is not None and len(e.parent.find_all(True, recursive=False)) == 1 else e
                    btn["data-gs-set"] = state; btn["role"] = "button"; btn["tabindex"] = "0"; hit += 1
        by = {}
        for c in sw["ch"]: by.setdefault((c["s"], c["b"]), []).append(c["a"])
        for (s, b), afters in by.items():
            cands = [e for e in leaves if _jsig(e) == s and norm(e.get_text()) == b]
            for j, e in enumerate(cands):
                e["data-monthly"] = b; e["data-yearly"] = afters[j % len(afters)]; hit += 1
        # the switch's own look in the yearly state (the knob slides): rules keyed to marks on the switch's parts
        lk = sw.get("look") or {}
        if hit and lk.get("parts"):
            rules = []
            for e in leaves:
                if e.get("data-gs-set") != "yearly" and not (e.parent is not None and e.parent.get("data-gs-set") == "yearly"): continue
                box = next((a for a in [e] + list(e.parents)[:6] if _jsig(a) == lk["c"]), None)
                if box is None: continue
                parts = [box] + box.find_all(True)
                for x in lk["parts"]:
                    if x["n"] < len(parts):
                        k = "s%d" % x["n"]; parts[x["n"]]["data-gs-sw"] = k
                        rule = '[data-gs-state="yearly"] [data-gs-sw="%s"]{%s}' % (k, ";".join("%s:%s!important" % kv for kv in x["css"].items()))
                        if rule not in rules: rules.append(rule)
            if rules: rules.append("[data-gs-sw]{transition:transform .25s,translate .25s,left .25s,right .25s,background-color .25s,color .25s}")
            if rules and soup.head:
                st = soup.find("style", attrs={"data-gs-import": "switch"}) or soup.new_tag("style")
                st["data-gs-import"] = "switch"; st.string = "\n".join(sorted((set((st.string or "").split("\n")) | set(rules)) - {""}))
                if st.parent is None: soup.head.append(st)
        if hit: made += 1
    return made


def _one(e):
    return e.name + "." + ".".join(c for c in (e.get("class") or []) if not re.match(r"^(framer-v-|gse-|is-|active|w--)", c))


SAFE_CSS = re.compile(r"[\w\s.,%()#+\-/]{0,300}")


def extras(site, rel, soup):
    """What the recorder saw on the original page while scrolling and at phone width (gsimport.apply_extras): the fixed
    header's look once scrolled, numbers that count up, the phone menu. → {"header", "numbers", "menu"}"""
    try: rec = json.loads((Path(site) / ".grayskills" / "import" / "extras.json").read_text()).get(rel) or {}
    except Exception: return {}
    out = {}
    norm = lambda s: re.sub(r"\s+", " ", s or "").strip()
    # 1. the header once scrolled: its parts get marks, gs-ui.js puts html.gs-scrolled on after the first few pixels
    h = rec.get("hdr") or {}
    if h.get("s") and h.get("parts"):
        # sections() may have made the menu bar a <header>: matched by its classes then
        same = lambda e, s: _one(e) == s or (s.split(".", 1)[-1] and _one(e).split(".", 1)[-1] == s.split(".", 1)[-1] and s.split(".", 1)[0] in ("div", "nav", "header"))
        roots = [e for e in soup.find_all(True) if same(e, h["s"])]
        rules = []
        for root in roots:
            for x in h["parts"]:
                css = {k: v for k, v in (x.get("css") or {}).items() if re.fullmatch(r"[a-z-]{1,24}", k) and isinstance(v, str) and SAFE_CSS.fullmatch(v)}
                if not css: continue
                tgt = [root] if same(root, x.get("s") or "") else [e for e in root.find_all(True) if same(e, x.get("s") or "")]
                for e in tgt[:6]:
                    k = "h%d" % x.get("n", 0); e["data-gs-sc"] = k
                    r = 'html.gs-scrolled [data-gs-sc="%s"]{%s}' % (k, ";".join("%s:%s!important" % kv for kv in css.items()))
                    if r not in rules: rules.append(r)
        if rules and soup.head and not soup.find("style", attrs={"data-gs-import": "scroll"}):     # (once, also when the tidy runs again)
            st = soup.new_tag("style"); st["data-gs-import"] = "scroll"
            st.string = "".join(rules); soup.head.append(st)          # no transition: from Framer's color-mix(… 0%) it never ends
            out["header"] = len(rules)
    # 2. numbers that count up on the original: the copy has 0 or nothing there. Framer's Counter says its end value
    #    (aria-label "Counter ends at 22"): every number inside it gets that; the recording fills the rest. The final
    #    number is written in the page (search engines, no script); data-gs-num="up" makes gs-ui.js count up to it when it
    #    comes into view (2026-11-28: "counters don't count"). A sizer copy (invisible, only holds the width) keeps
    #    its invisibility and never counts.
    n = 0
    sizer = lambda e: bool(re.search(r"(?i)(^|;)\s*opacity\s*:\s*0(\.0+)?\s*(;|$)", e.get("style") or "")) and \
        bool(re.search(r"(?i)pointer-events\s*:\s*none", e.get("style") or "") or e.get("aria-hidden") == "true")
    def put(e, val, up):
        e.string = val
        e["data-gs-num"] = "up" if up and not sizer(e) else ""
        if not sizer(e) and re.search(r"(?i)(^|;)\s*opacity\s*:\s*0(\.0+)?\s*(;|$)", e.get("style") or ""):
            e["style"] = re.sub(r"(?i)(^|;)\s*opacity\s*:\s*0(\.0+)?\s*(?=;|$)", r"\1", e["style"]).strip("; ")
    zero = lambda t: not t or re.fullmatch(r"[^\d]{0,4}0+([.,]0+)?[^\d]{0,4}", t) is not None     # "0", "0+", "$0", "0%"
    for c in soup.find_all(attrs={"aria-label": re.compile(r"(?i)^counter ends at\s*[\d.,]+")}):
        end = re.search(r"(?i)ends at\s*([\d.,]+)", c["aria-label"]).group(1)
        for e in [c] + c.find_all(True):
            if e.find(True) is not None: continue
            now = norm(e.get_text())
            if now and not re.fullmatch(r"[\d.,]+", now): continue
            put(e, end, True); n += 1
    by = {}
    for x in rec.get("nums") or []:
        if isinstance(x, dict) and isinstance(x.get("s"), str) and isinstance(x.get("t"), str) and re.fullmatch(r"[\d.,+%kKmM$€£ ]{1,14}", x["t"]):
            by.setdefault(x["s"], []).append((x["t"], bool(x.get("up"))))
    # the recording holds what the original showed at 1440 px (one copy per thing); the copy still has Framer's copies per
    # screen size: the values go to the copies shown at 1440 in order, and a copy for another size takes the value of the
    # shown one it sits beside (Config: three cards × three sizes; positional filling gave every card "40+")
    hid = gsimport._hidden_at(" ".join(x.string or "" for x in soup.find_all("style")), 1440)
    off = lambda e: any(set(a.get("class") or []) & hid for a in [e] + list(e.parents) if getattr(a, "get", None))
    for s, vals in by.items():
        cands = [e for e in soup.find_all(True) if _jsig(e) == s and not e.find(True) and not e.has_attr("data-gs-num")]
        shown = [e for e in cands if not off(e)] if hid else cands
        if not shown: shown = cands
        got = {}; sid = {id(x) for x in shown}
        for j, e in enumerate(shown):
            got[id(e)] = vals[j % len(vals)]
        rest = [x for x in cands if id(x) not in sid]
        def label(e):                                    # the words beside the number ("Company founders speaker")
            for a in list(e.parents)[:6]:
                w = norm(re.sub(r"[\d.,+%$€£]+", " ", a.get_text(" ")))
                if w: return w
            return ""
        by_label = {}
        for x in shown: by_label.setdefault(label(x), []).append(x)
        for e in rest:
            tw = [x for x in by_label.get(label(e), []) if label(e)]
            if tw and len({got[id(x)][0] for x in tw}) == 1:                  # its twin by its words (a sizer's twin is a sizer)
                got[id(e)] = got[id(next((x for x in tw if sizer(x) == sizer(e)), tw[0]))]; continue
            for a in e.parents:                          # else the nearest box holding shown copies: its twin by position
                inside = [x for x in shown if any(q is a for q in x.parents)]
                if not inside: continue
                mine = [x for x in rest if any(q is a for q in x.parents)]
                got[id(e)] = got[id(inside[next(i for i, x in enumerate(mine) if x is e) % len(inside)])]; break
        for e in cands:
            if id(e) not in got or not zero(norm(e.get_text())): continue
            t, up = got[id(e)]
            if zero(t): continue                         # still 0 on the original too: nothing to fill
            put(e, t, up); n += 1
    if n: out["numbers"] = n
    # 3. the phone menu: the menu button opens a panel with the menu's links (the original's colours and type)
    m = rec.get("menu") or {}
    links = [x for x in m.get("links") or [] if isinstance(x, dict) and isinstance(x.get("t"), str) and isinstance(x.get("href"), str)][:14]
    if links and m.get("btn") and not soup.find(attrs={"data-gs-menu-btn": True}):
        btns = [e for e in soup.find_all(True) if _jsig(e) == m["btn"]] or [e for e in soup.find_all(True) if _one(e) == m.get("btn1")]
        if btns:
            # each link points where the copy's own link with the same words points (they were made local)
            local = {}
            for a in soup.find_all("a", href=True):
                local.setdefault(norm(a.get_text()).lower(), a["href"])
            for b in btns:
                b["data-gs-menu-btn"] = ""; b["role"] = "button"; b["tabindex"] = "0"; b["aria-label"] = b.get("aria-label") or "Menu"
                b["aria-controls"] = "gs-pm"; b["aria-expanded"] = "false"
            panel = soup.new_tag("div"); panel["id"] = "gs-pm"; panel["class"] = ["gs-pm"]; panel["data-gs-menu-panel"] = ""; panel["hidden"] = ""
            panel["data-gs-name"] = "Phone menu"
            for x in links:
                a = soup.new_tag("a"); a["href"] = local.get(norm(x["t"]).lower()) or (re.sub(r"^\./", "", x["href"]) + (".html" if re.fullmatch(r"\./[\w-]+", x["href"]) else "") if x["href"].startswith("./") else x["href"])
                a.string = x["t"]; panel.append(a)
            host = btns[0].find_parent(attrs={"data-gs-section": True}) or btns[0].find_parent(["header", "nav"]) or soup.body
            host.append(panel)
            ok = lambda v, d: v if isinstance(v, str) and SAFE_CSS.fullmatch(v) else d
            css = (".gs-pm{position:fixed;left:0;right:0;top:var(--gs-pm-top,%dpx);z-index:9999;display:flex;flex-direction:column;gap:6px;"
                   "padding:18px 20px 26px;background:%s;box-shadow:0 18px 40px rgba(0,0,0,.18)}.gs-pm[hidden]{display:none}"
                   ".gs-pm a{display:block;padding:10px 0;color:%s;font-family:%s;font-size:%s;font-weight:%s;text-decoration:none}"
                   "@media (min-width: 1000px){.gs-pm{display:none!important}}") % (
                int(m.get("bar_h") or 64), ok(m.get("bg"), "#fff"), ok(m.get("color"), "inherit"), ok(m.get("family"), "inherit"),
                ok(m.get("size") if (m.get("size") or "").endswith("px") and float(re.sub(r"px$", "", m["size"]) or 0) >= 15 else "", "18px"), ok(m.get("weight"), "500"))
            if soup.head:
                st = soup.new_tag("style"); st["data-gs-import"] = "menu"; st.string = css; soup.head.append(st)
            out["menu"] = len(links)
    # 4. header dropdowns only the platform's script opened (Framer "All Pages ⌄"): the recorded links become a list inside
    #    the item's own wrapper, opened by gs-ui.js's data-gs-dd (on hover where the original opened on hover, else a click)
    made_dd = 0
    for k, d in enumerate((rec.get("dds") or [])[:6]):
        if not isinstance(d, dict) or not isinstance(d.get("s"), str) or not isinstance(d.get("t"), str): continue
        links = [x for x in d.get("links") or [] if isinstance(x, dict) and isinstance(x.get("t"), str) and isinstance(x.get("href"), str)][:16]
        if len(links) < 2: continue
        # never inside a dropdown the platform or the builder already runs (Webflow's .w-dropdown becomes data-gs-dd later),
        # never a form's button, never a real link (it keeps going where it goes)
        tgs = [e for e in soup.find_all(True) if _jsig(e) == d["s"] and norm(e.get_text()) == norm(d["t"])
               and not e.find_parent(class_=re.compile(r"^(w-dropdown|gs-dd)$")) and "w-dropdown-toggle" not in (e.get("class") or [])
               and not e.find_parent("form") and not (e.name == "a" and gsmenu.safe_href((e.get("href") or "").strip()) and (e.get("href") or "").strip() not in ("", "#"))][:4]
        local = {}
        for a in soup.find_all("a", href=True): local.setdefault(norm(a.get_text()).lower(), a["href"])
        for tg in tgs:
            w = tg.parent
            if w is None or w.name in ("body", "html", "[document]") or w.has_attr("data-gs-dd") or tg.find_parent(attrs={"data-gs-dd": True}): continue
            pid = "gs-fdd-%d-%d" % (k, made_dd)
            w["data-gs-dd"] = ""
            if d.get("how") == "click": w["data-hover"] = "false"
            if d.get("wpos") == "static": w["style"] = ((w.get("style") or "").rstrip("; ") + ";position:relative").lstrip(";")
            tg["data-gs-dd-toggle"] = ""; tg["aria-haspopup"] = "true"; tg["aria-expanded"] = "false"; tg["aria-controls"] = pid
            if not tg.get("href"): tg["role"] = "button"; tg["tabindex"] = "0"
            panel = soup.new_tag("div"); panel["id"] = pid; panel["class"] = ["gs-fdd", "gs-fdd-%d" % k]; panel["data-gs-dd-list"] = ""
            panel["hidden"] = ""; panel["data-gs-name"] = "Dropdown: " + d["t"][:40]
            for x in links:
                a = soup.new_tag("a"); h = x["href"]
                a["href"] = local.get(norm(x["t"]).lower()) or ("index.html" if h in ("./", ".", "/") else (re.sub(r"^\./", "", h) + (".html" if re.fullmatch(r"\./[\w/-]+", h) else "")) if h.startswith("./") else h)
                if gssafe.bad_url(a["href"]) or not gsmenu.safe_href(a["href"]): continue      # (java\tscript:, \x01javascript: too)
                a.string = x["t"]; panel.append(a)
            w.append(panel); made_dd += 1
            if soup.head and not soup.find("style", attrs={"data-gs-import": "dd-%d" % k}):
                ok = lambda v, df: v if isinstance(v, str) and SAFE_CSS.fullmatch(v) and v not in ("none", "") else df
                px = lambda v, df, lo, hi: int(max(lo, min(hi, v))) if isinstance(v, (int, float)) else df
                dy = px(d.get("dy"), 8, -40, 80)
                css = (".gs-fdd-%d{position:absolute;z-index:1000;left:%dpx;top:calc(100%% + %dpx);min-width:%dpx;display:flex;flex-direction:column;gap:%dpx;"
                       "padding:%s;background:%s;border-radius:%s;box-shadow:%s;border:%s;box-sizing:border-box}"
                       ".gs-fdd-%d[hidden]{display:none}.gs-fdd-%d::before{content:\"\";position:absolute;left:0;right:0;bottom:100%%;height:%dpx}"
                       ".gs-fdd-%d a{display:block;color:%s;font-family:%s;font-size:%s;font-weight:%s;line-height:%s;text-decoration:none;white-space:nowrap}") % (
                    k, px(d.get("dx"), 0, -600, 600), dy, px(d.get("w"), 180, 80, 900), px(d.get("gap"), 8, 0, 60),
                    ok(d.get("pad"), "12px 16px"), ok(d.get("bg"), "#fff"), ok(d.get("radius"), "10px"), ok(d.get("shadow"), "0 14px 40px rgba(0,0,0,.18)"), ok(d.get("border"), "0"),
                    k, k, max(4, dy + 4), k, ok(d.get("color"), "inherit"), ok(d.get("family"), "inherit"), ok(d.get("size"), "inherit"), ok(d.get("weight"), "inherit"), ok(d.get("lh"), "normal"))
                st = soup.new_tag("style"); st["data-gs-import"] = "dd-%d" % k; st.string = css; soup.head.append(st)
    if made_dd: out["dropdowns"] = made_dd
    return out


_SEGX = re.compile(r"^(w-|gse-|gs-|framer-v-|is-|active|ssr|hidden-)")


def _seg(x):
    c = next((c for c in (x.get("class") or []) if not _SEGX.match(c) and re.fullmatch(r"[A-Za-z_][\w-]{0,60}", c)), None)
    return "." + c if c else x.name


def cfind(soup, path):
    """The element at a recorder class path (".navbar:1/.menu-container:1/a:2"): survives tag changes."""
    x = soup.body
    for part in (path or "").split("/"):
        if x is None or ":" not in part: return None
        s, _, n = part.rpartition(":")
        kids = [k for k in x.find_all(True, recursive=False) if _seg(k) == s]
        try: x = kids[int(n) - 1]
        except (ValueError, IndexError): return None
    return x if x is not soup.body else None


def hovers(site, rel, soup):
    """The original's hover looks (recorded by hovering each link / button for real) as :hover rules on marked parts.
    A recorded hover replaces the builder's default one on that element. → how many"""
    try: rec = (json.loads((Path(site) / ".grayskills" / "import" / "extras.json").read_text()).get(rel) or {}).get("hovers") or []
    except Exception: return 0
    rules, props, n = [], set(), 0
    for k, h in enumerate(rec[:70]):
        el = cfind(soup, h.get("p")) if isinstance(h, dict) else None
        if el is None or el.has_attr("data-gs-hv"): continue
        parts = [el] + el.find_all(True)[:29]; got = False
        for x in h.get("parts") or []:
            css = {a: v for a, v in (x.get("css") or {}).items() if re.fullmatch(r"[a-z-]{1,24}", a) and isinstance(v, str) and SAFE_CSS.fullmatch(v)}
            m = x.get("n")
            if not css or not isinstance(m, int) or m >= len(parts): continue
            hk = "h%d" % k; el["data-gs-hv"] = hk
            decl = ";".join("%s:%s!important" % kv for kv in css.items()); props |= set(css)
            if m == 0: rules.append('[data-gs-hv="%s"]:hover{%s}' % (hk, decl))
            else:
                parts[m]["data-gs-hvp"] = "%s-%d" % (hk, m)
                rules.append('[data-gs-hv="%s"]:hover [data-gs-hvp="%s-%d"]{%s}' % (hk, hk, m, decl))
            got = True
        if got:
            n += 1
            fx = (el.get("data-gs-fx") or "").split()
            if "hover" in fx:                                   # the original's own hover, not the builder's default lift
                fx = [f for f in fx if f != "hover"]
                if fx: el["data-gs-fx"] = " ".join(fx)
                else: del el["data-gs-fx"]
    if rules and soup.head:
        tp = ",".join(sorted(p for p in props if p not in ("width",))) or "all"
        st = soup.new_tag("style"); st["data-gs-import"] = "hover"
        st.string = "[data-gs-hv],[data-gs-hvp]{transition-property:%s;transition-duration:.3s;transition-timing-function:ease}" % tp + "".join(rules)
        soup.head.append(st)
    return n


def size_of(el, css):
    """Which screen size a Framer copy is for: it is hidden at the other two."""
    hid = [c for c in (el.get("class") or []) if c.startswith("hidden-")]
    if len(hid) != 2: return None
    gone = set()
    for c in hid:
        m = re.search(r"@media\s*\(([^{]*)\)\s*\{\s*\." + re.escape(c) + r"\s*\{\s*display:\s*none", css)
        if not m: return None
        q = m.group(1)
        gone.add("phone" if "max-width" in q and "min-width" not in q else "desktop" if "min-width" in q and "max-width" not in q else "tablet")
    left = {"desktop", "tablet", "phone"} - gone
    return left.pop() if len(left) == 1 else None


def label(text):
    t = re.sub(r"\s+", " ", text or "").strip(" .:–-“”\"'")
    return (t[:38].rsplit(" ", 1)[0] + "…") if len(t) > 40 else t


def names(soup, css):
    """Plain names in Layers: each section by its heading (or its designer's name), each screen-size copy as
    "Phone version" etc. Only where nothing better is set (the editor reads data-gs-name first)."""
    n = 0
    for s in soup.find_all(attrs={"data-gs-section": True}):
        if not s.get("data-gs-name"):
            h = s.find(re.compile(r"^h[1-6]$")); key = s["data-gs-section"]
            nm = "Header" if key == "header" else "Footer" if key == "footer" else label(h.get_text(" ", strip=True)) if h else ""
            if nm: s["data-gs-name"] = nm; n += 1
        for v in s.find_all(class_="ssr-variant") + ([s] if "ssr-variant" in (s.get("class") or []) else []):
            sz = size_of(v, css)
            if sz and not v.get("data-gs-name"): v["data-gs-name"] = SIZE_NAMES[sz] + " version"; v["data-gs-size"] = sz; n += 1
    return n


def _cms_written(site, f):
    """A page the CMS writes from an item (its design is tidied instead)."""
    return str(f.relative_to(site)) in set(gsitems._generated(site))


def tidy(site, only=None):
    site = Path(site); t0 = time.time(); out = {"pages": {}, "started": time.strftime("%Y-%m-%d %H:%M:%S")}
    gsimport.sections(site)
    # item pages (blog posts, services …) become one design + CMS items first: the design is then tidied like a page
    try: out["items"] = gsitems.items(site)
    except Exception as e: out["items"] = {"made": {}, "error": repr(e)[:200]}
    designs = [site / f / gsitems.TEMPLATE for f in (out["items"].get("made") or {})]
    files = [site / p for p in only] if only else [f for f in gsplan.page_files(site) if f.name.endswith(".html")]
    files = [f for f in files if f.exists() and not _cms_written(site, f)] + [d for d in designs if d.exists()]
    for f in files:
        rel = str(f.relative_to(site))
        try: d = gsplan.plan(site, rel)
        except SystemExit: continue
        soup = BeautifulSoup(f.read_text(errors="ignore"), "html.parser")
        css = " ".join(x.string or "" for x in soup.find_all("style"))
        made, left, copies = 0, [], []
        made_sw = switches(site, rel, soup)
        made_x = extras(site, rel, soup)
        made_h = hovers(site, rel, soup)
        if made_h: made_x["hovers"] = made_h
        # the after-import check: nothing stays at Framer's invisible entrance start without an effect to play it in
        unh = gsimport.unhide_starts(soup)
        if unh: made_x["unhidden"] = unh
        wf_s, wf_t = webflow(soup)
        fr_s = framer_slideshows(soup)
        fr_t = framer_tabs(soup)
        dr = draws(soup)
        if dr: made_x["drawings"] = dr
        # React / Next.js / hand-made FAQs, menus and tabs: their open / on state is a class their script set (gsaria.py)
        try:
            ar = gsaria.page(soup, site, rel)
            for k_, v_ in ar.items():
                if v_: made_x[k_] = v_
        except Exception as e: made_x["aria_error"] = repr(e)[:160]
        for s in d["sections"]:
            el = soup.find(attrs={"data-gs-section": s["section"]})
            if el is None: continue
            if "slider" in (s.get("rebuild") or []):
                k = sliders(soup, el) + len(el.select("[data-gs-slider] [data-gs-slides]")); made += k
                if not k: left.append({"section": s["section"], "title": s["title"], "what": "slider"})
            for r in s.get("rebuild") or []:
                if r == "toggle" and el.select_one('[data-gs-set], [role="tablist"]') is not None: continue   # Webflow does Monthly / Yearly with tabs
                if r == "tabs" and el.select_one('[role="tablist"] [role="tab"], [data-gs-ftabs]') is not None: continue
                if r in ("toggle", "tabs"): left.append({"section": s["section"], "title": s["title"], "what": r})
            if s.get("duplicate_of"): copies.append(s["section"])
        f.write_text(str(soup))
        # one copy per thing instead of Framer's one per screen size (checked with screenshots; list items skip it)
        merged = {"sets": 0, "merged": 0, "kept": 0}
        if "/" not in rel and "ssr-variant" in f.read_text(errors="ignore"):
            try: merged = gssizes.merge(site, rel, budget=150 if len(files) > 1 else 240)
            except Exception as e: merged["error"] = repr(e)[:160]
            try: merged["copied"] = gssizes.copies_left(f.read_text(errors="ignore"))["parts"]   # the after-import check
            except Exception as e: merged["copied_error"] = repr(e)[:160]
            soup = BeautifulSoup(f.read_text(errors="ignore"), "html.parser")
            copies = [c for c in copies if soup.find(attrs={"data-gs-section": c}) is not None]
        # real lists (reviews, team, blog posts …) into the CMS, checked with screenshots; a list item's own page skips it
        cms_ = {"made": []}
        if "/" not in rel:
            f.write_text(str(soup))
            try: cards_ = gsitems.cards(site, rel)          # cards linking to the item pages: lists of those collections
            except Exception as e: cards_ = {"lists": 0, "error": repr(e)[:160]}
            try: cms_ = gscmsauto.lists(site, rel)
            except Exception as e: cms_ = {"made": [], "error": repr(e)[:160]}
            soup = BeautifulSoup(f.read_text(errors="ignore"), "html.parser")
        nm = names(soup, css)
        f.write_text(str(soup))
        in_cms = {s_["data-gs-section"] for s_ in soup.find_all(attrs={"data-gs-section": True}) if s_.find(attrs={"data-gs-generated": True})}
        # the plan now says what this build did: copies stay (each shows at its own screen size), lists stay sections
        p = site / gsplan.PLAN; pd = json.loads(p.read_text())
        for s in pd["pages"][rel]:
            s["cms"] = s["section"] in in_cms
            if s.get("duplicate_of"): s["kept"] = True
            s["rebuild"] = [r for r in s.get("rebuild") or [] if r in ("slider", "toggle", "tabs") and not any(x["section"] == s["section"] and x["what"] == r for x in left)]
        pd["auto"] = True; p.write_text(json.dumps(pd, indent=1))
        out["pages"][rel] = {"item_lists": (cards_ if "/" not in rel else {}).get("lists", 0), "sections": len(d["sections"]), "sliders": made, "switches": made_sw, "sizes": merged, "cms": cms_.get("made") or [], "extras": made_x, "left": left, "copies": copies, "names": nm}
    # pages tidied in an earlier batch (the homepage) whose cards link to items that came in now
    if (out["items"].get("made") or {}):
        for f in gsplan.page_files(site):
            rel = str(f.relative_to(site))
            if "/" in rel or f in files: continue
            try: k = gsitems.cards(site, rel).get("lists", 0)
            except Exception: k = 0
            if not k: continue
            out["pages"].setdefault(rel, {})["item_lists"] = k
            sp = BeautifulSoup(f.read_text(errors="ignore"), "html.parser")       # the plan says those sections are lists now
            in_cms = {x["data-gs-section"] for x in sp.find_all(attrs={"data-gs-section": True}) if x.find(attrs={"data-gs-generated": True})}
            pp = site / gsplan.PLAN; pd = json.loads(pp.read_text())
            for s_ in pd["pages"].get(rel) or []:
                if s_["section"] in in_cms: s_["cms"] = True
            pp.write_text(json.dumps(pd, indent=1))
    out["ui"] = gsplan.ui(site)
    out["simplify"] = gsplan.simplify(site)
    # new pages take the theme's colours first, so their buttons match the button components already made from the
    # homepage (else every batch of pages made "Primary button 2" … again)
    try: gstheme.adopt(site)
    except Exception as e: out["theme_error"] = repr(e)[:200]
    try: fin = gssite.finish(site); out["parts"] = (fin.get("parts") or {}).get("made")
    except Exception as e: out["finish_error"] = repr(e)[:200]
    # a runtime "shown" mark saved into a page keeps its entrance from ever playing (2026-10-29): never in the files
    for f in gsplan.page_files(site, designs=True):
        try:
            tx = f.read_text(errors="ignore"); nx = re.sub(r'(class="[^"]*?)\s*\bgs-in\b', r"\1", tx)
            nx = re.sub(r'(<html[^>]*class="[^"]*?)\s*\bgs-(fx-ok|fx|scrolled)\b', r"\1", nx)
            if nx != tx: f.write_text(nx)
        except Exception: pass
    # the SEO repair gives pictures their width / height; on an imported page that has no height rule of its own the
    # height would then come from that attribute and stretch the picture (Quuickfix 99 → 97): keep them in proportion,
    # at zero priority so any rule of the site's own still wins
    for f in gsplan.page_files(site, designs=True):
        try:
            tx = f.read_text(errors="ignore")
            if 'data-gs-import="img"' in tx or not gshtml.has_head_end(tx): continue
            f.write_text(gshtml.before_head_end(tx, '<style data-gs-import="img">:where(img[width][height]){height:auto}</style>'))
        except Exception: pass
    out["verify"] = gsplan.verify(site)
    out["seconds"] = round(time.time() - t0, 1)
    a = site / AUTO; a.parent.mkdir(parents=True, exist_ok=True)
    old = json.loads(a.read_text()) if a.exists() else {}
    old.setdefault("pages", {}).update(out["pages"]); old.update({k: v for k, v in out.items() if k != "pages"})
    a.write_text(json.dumps(old, indent=1))
    return out


if __name__ == "__main__":
    a = sys.argv[1:]
    if len(a) >= 2 and a[0] == "tidy": print(json.dumps(tidy(a[1], a[2:] or None), indent=1))
    else: sys.exit(__doc__)
