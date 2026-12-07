"""Bilvo site theme: every color and font of a site lives in ONE file, `theme.css`, so the builder's Style panel
can restyle the whole site in a few clicks.

theme.css holds named roles plus any extra shades the design needs:
  --gs-bg  --gs-surface  --gs-text  --gs-muted  --gs-border  --gs-brand  --gs-on-brand  --gs-accent  --gs-dark  --gs-on-dark
  --gs-font-heading  --gs-font-body                       (roles the panel shows first)
  --gs-c1, --gs-c2 …  --gs-font-3 …                       (extras, labelled in the gs-labels comment)

`adopt` makes any site follow that: it finds every color literal (hex, rgb(a), hsl(a), white/black) and every
font-family in the site's CSS, <style> blocks and style="" attributes, gives each distinct value a variable in
theme.css (reusing a role when the value matches one), and rewrites the site to use the variables. Transparent
colors become color-mix() of their base variable. It is safe to run again: already-linked values are left alone.

  python3 gstheme.py adopt <site>      link everything to theme.css (creates it if missing)
  python3 gstheme.py check <site>      list colors/fonts that are not linked yet
  python3 gstheme.py show <site>       the theme as JSON (what the Style panel reads)
"""
import colorsys, json, os, re, sys
import gshtml                                     # the real end of <head> / <body> (2026-11-15)
from collections import Counter
from pathlib import Path

ROLES = [("--gs-bg", "Background"), ("--gs-surface", "Cards and bands"), ("--gs-text", "Text and headings"),
         ("--gs-muted", "Secondary text"), ("--gs-border", "Lines and borders"), ("--gs-brand", "Brand (buttons, links)"),
         ("--gs-on-brand", "Text on brand"), ("--gs-accent", "Accent"), ("--gs-dark", "Dark sections"),
         ("--gs-on-dark", "Text on dark")]
FONT_ROLES = [("--gs-font-heading", "Headings"), ("--gs-font-body", "Body text")]
SKIP = {".grayskills", "node_modules", ".git", "uploads", "dist-cache", "cms"}
COLOR_PROPS = r"(?:color|background(?:-color)?|border(?:-[a-z]+)*(?:-color)?|outline(?:-color)?|fill|stroke|box-shadow|text-shadow|caret-color|accent-color|text-decoration(?:-color)?|column-rule(?:-color)?|--[\w-]+)"
LIT = re.compile(r"#[0-9a-fA-F]{8}\b|#[0-9a-fA-F]{6}\b|#[0-9a-fA-F]{4}\b|#[0-9a-fA-F]{3}\b|rgba?\([^()]*\)|hsla?\([^()]*\)|(?<![\w-])(?:white|black)(?![\w-])")   # never inside a name (--inv-black)
DECL = re.compile(r"(?P<prop>" + COLOR_PROPS + r")\s*:\s*(?P<val>[^;{}]+)", re.I)
# a font variable holds a family name, never a size, weight or style (Framer's --framer-font-size: 16px is no font:
# 2026-10-29 it became a "font" and every heading took one size, breaking phone layouts)
FONT = re.compile(r"(?P<prop>font-family|--[\w-]*font(?![\w-]*(?:size|weight|style|stretch|feature|variant|variation|open-type|kerning|synthesis|optical|smooth))[\w-]*)\s*:\s*(?P<val>[^;{}]+)", re.I)
ICON_FONT = re.compile(r"(?i)webflow-icons|\bicons?\b|awesome|\bfa\b|fontello|feather|material ?(icons|symbols)|remixicon|phosphor|boxicons|ionicons|line-?awesome|glyphicons|eicons|dashicons|lucide|tabler")
NOT_FAMILY = re.compile(r"(?i)^(?:[\d.\s]+(?:px|em|rem|%|vw|vh|pt)?|normal|italic|oblique|bold|bolder|lighter|none|auto)$")


# ---------- colour helpers ----------
def parse(lit):
    """CSS color literal → (r, g, b, a) 0-255 / 0-1, or None."""
    s = lit.strip().lower()
    if s == "white": return (255, 255, 255, 1.0)
    if s == "black": return (0, 0, 0, 1.0)
    if s.startswith("#"):
        h = s[1:]
        if len(h) in (3, 4): h = "".join(c * 2 for c in h)
        try:
            r, g, b = int(h[0:2], 16), int(h[2:4], 16), int(h[4:6], 16)
            a = int(h[6:8], 16) / 255 if len(h) == 8 else 1.0
            return (r, g, b, round(a, 3))
        except ValueError: return None
    m = re.match(r"(rgba?|hsla?)\(([^)]*)\)", s)
    if not m: return None
    parts = [p for p in re.split(r"[\s,/]+", m.group(2).strip()) if p]
    if any(p.startswith("var") for p in parts) or len(parts) < 3: return None
    def num(p, scale=1.0):
        return float(p[:-1]) * scale / 100 if p.endswith("%") else float(p)
    try:
        a = num(parts[3], 1) if len(parts) > 3 else 1.0
        if m.group(1).startswith("rgb"):
            r, g, b = (round(num(p, 255)) for p in parts[:3])
        else:
            hh = float(parts[0].replace("deg", "")) / 360; ss = num(parts[1], 1); ll = num(parts[2], 1)
            r, g, b = (round(x * 255) for x in colorsys.hls_to_rgb(hh % 1, ll, ss))
        return (max(0, min(255, r)), max(0, min(255, g)), max(0, min(255, b)), round(a, 3))
    except (ValueError, IndexError):
        return None


def hexof(c): return "#%02x%02x%02x" % c[:3]


def lum(hx):
    def ch(v):
        v = v / 255
        return v / 12.92 if v <= 0.03928 else ((v + 0.055) / 1.055) ** 2.4
    r, g, b = (int(hx[i:i + 2], 16) for i in (1, 3, 5))
    return 0.2126 * ch(r) + 0.7152 * ch(g) + 0.0722 * ch(b)


def contrast(a, b):
    la, lb = sorted((lum(a), lum(b)), reverse=True)
    return (la + 0.05) / (lb + 0.05)


def sat(hx):
    r, g, b = (int(hx[i:i + 2], 16) / 255 for i in (1, 3, 5))
    return colorsys.rgb_to_hls(r, g, b)[2]


# ---------- theme.css ----------
def files(site):
    """Stylesheets in the order the home page loads them (later ones win, as in the browser), then the rest, then pages."""
    site = Path(site); all_ = []
    # skipped / hidden folders are never walked into (uploads: thousands of pictures; 2026-12-04 cold reload)
    for d, dirs, names in os.walk(site):
        dirs[:] = [x for x in dirs if x not in SKIP and not x.startswith(".")]
        all_ += [Path(d) / n for n in names if not n.startswith(".") and (n.endswith(".css") or n.endswith(".html"))]
    all_ = [f for f in sorted(all_) if f.is_file()]
    home = site / "index.html"
    order = []
    if home.exists():
        for href in re.findall(r"<link[^>]+href=\"([^\"]+\.css)[^\"]*\"", home.read_text(errors="replace")):
            order.append((site / href).resolve())
    pos = {x: i for i, x in reversed(list(enumerate(order)))}       # (first place, as order.index)
    rank = lambda f: (f.suffix == ".html", pos.get(f.resolve(), len(order)) if f.suffix == ".css" else len(order), str(f))
    return sorted(all_, key=rank)


def read_theme(site):
    f = Path(site) / "theme.css"
    if not f.exists(): return {"vars": {}, "labels": {}, "imports": []}
    t = f.read_text()
    root = re.search(r":root\s*\{([^}]*)\}", t)
    vars_ = dict(re.findall(r"(--gs-[\w-]+)\s*:\s*([^;]+);", root.group(1))) if root else {}
    lab = re.search(r"/\*\s*gs-labels:\s*(\{.*?\})\s*\*/", t, re.S)
    try: labels = json.loads(lab.group(1)) if lab else {}
    except Exception: labels = {}
    imports = re.findall(r"@import\s+url\(\"?([^\")]+)\"?\)\s*;", t)
    tx = re.search(r"/\*\s*gs-text:\s*(\{.*?\})\s*\*/", t, re.S)
    try: text = clean_text(json.loads(tx.group(1))) if tx else {}
    except Exception: text = {}
    sz = SIZE_RX.search(t)                                          # size styles (None: never set up on this site)
    try: sizes = clean_sizes(json.loads(sz.group(1))) if sz else None
    except Exception: sizes = {"sizes": {}, "frozen": {}}
    od = ORDER_RX.search(t)                                         # saved order + folders (None: never reordered, today's order)
    try: order = clean_order(json.loads(od.group(1))) or None if od else None
    except Exception: order = None
    return {"vars": {k: v.strip() for k, v in vars_.items() if not re.fullmatch(SIZE_VAR, k)}, "labels": labels, "imports": imports, "text": text, "sizes": sizes, "order": order}




# ---------- text styles (2026-10-24): one style per kind of text — each heading level, paragraphs, buttons, links,
# small text — like Framer's text styles. Kept in theme.css as a JSON note + the rules made from it. :where() keeps them
# at zero specificity, so an element's own builder edit (.gse-…) still wins; !important wins over the site's own CSS.
TEXT_SEL = {
    "h1": "h1", "h2": "h2", "h3": "h3", "h4": "h4", "h5": "h5", "h6": "h6", "p": "p, li, blockquote",   # h4-h6 apart (QA 2026-11-18)
    "button": '.btn, button, a[class*="btn"], a[class*="button"]',
    "link": 'a:not(.btn):not([class*="btn"]):not([class*="button"])', "small": "small, figcaption, label",
}
TEXT_PROPS = {"font": ("font-family", r"[#\w\s,.'\"()-]{1,200}"), "weight": ("font-weight", r"[1-9]00"),
              "style": ("font-style", r"normal|italic"),          # an italic weight from the Weight list (QA 2026-11-22 B10)
              "size": ("font-size", r"\d{1,3}(\.\d{1,3})?(px|rem|em|%)"), "lh": ("line-height", r"\d(\.\d{1,3})?|\d{1,3}px|\d{1,3}%"),
              "ls": ("letter-spacing", r"-?\d{1,2}(\.\d{1,3})?(em|rem|px)"), "case": ("text-transform", r"none|uppercase|lowercase|capitalize"),
              # decoration, align and outline (feedback 2026-11-10)
              "deco": ("text-decoration-line", r"none|underline|line-through|overline"), "align": ("text-align", r"left|center|right|justify"), "wrap": ("text-wrap", r"balance|pretty|wrap"),
              "stroke": ("-webkit-text-stroke", r"\d{1,2}(\.\d)?px (var\(--[\w-]{1,40}\)|#[0-9a-fA-F]{3,8}|currentColor)")}
CUSTOM_VAR = r"--gs-u\d{1,3}"                 # colors the customer added (always listed, used or not)
CUSTOM_TEXT = r"u-[a-z0-9-]{1,30}"             # text styles the customer added: class gs-ts-<key> on the element
SCALE = {"h1": 0.6, "h2": 0.7, "h3": 0.82}     # big headings shrink on phones (tablets keep the size: the builder's canvas is tablet-wide)


def clean_text(text):
    text = dict(text or {}) if isinstance(text, dict) else {}
    # Heading 4-6 was one style (h4 → h4, h5, h6) until 2026-11-18: an older site's h4 style becomes h4, h5 and h6, once
    if text.get("_v") != 2 and isinstance(text.get("h4"), dict):
        for k in ("h5", "h6"):
            if k not in text: text[k] = json.loads(json.dumps(text["h4"]))
    out = {"_v": 2} if text else {}
    for k, props in text.items():
        mine = isinstance(k, str) and re.fullmatch(CUSTOM_TEXT, k)
        if (k not in TEXT_SEL and not mine) or not isinstance(props, dict): continue
        pick = lambda d: {n: str(v).strip() for n, v in d.items() if n in TEXT_PROPS and isinstance(v, (str, int, float)) and re.fullmatch(TEXT_PROPS[n][1], str(v).strip())}
        ok = pick(props)
        for dev in ("tablet", "phone"):            # per device (2026-10-24): tablet and phone can differ
            d = pick(props.get(dev) or {}) if isinstance(props.get(dev), dict) else {}
            if d: ok[dev] = d
        if mine:
            nm = re.sub(r"[^\w\s&'-]", "", str(props.get("name") or ""))[:30].strip()
            # a default tag (2026-11-14): picking the style makes the text this tag too; the Tag option can still change it
            tg = str(props.get("tag") or "").lower()
            if tg in ("h1", "h2", "h3", "h4", "h5", "h6", "p"): ok["tag"] = tg
            if props.get("hidden") is True: ok["hidden"] = True      # deleted while used (batch 5): rules stay, the panel hides it
            if nm: out[k] = dict(ok, name=nm)          # an added style is kept even before it has values
        else:
            nm = re.sub(r"[^\w\s&'-]", "", str(props.get("name") or ""))[:30].strip()      # a built-in kind renamed (QA 2026-11-18)
            if nm: ok["name"] = nm
            if ok and props.get("hidden") is True: ok["hidden"] = True
            if ok: out[k] = ok
    return out if len(out) > 1 or "_v" not in out else {}


DEV_RX = re.compile(r"/\*\s*gs-devices:\s*(\[[\s\S]*?\])\s*\*/")
def device_bps(site):
    """The Tablet and Phone widths the site uses (the builder's Device sizes, kept in gs-edits.css; 2026-11-11)."""
    bp = {"tablet": 1024, "phone": 640}
    try:
        m = DEV_RX.search((Path(site) / "gs-edits.css").read_text(errors="ignore"))
        for d in (json.loads(m.group(1)) if m else []):
            if isinstance(d, dict) and d.get("id") in bp and 240 <= int(d.get("max") or 0) <= 2400: bp[d["id"]] = int(d["max"])
    except Exception: pass
    return bp


def size_px(v):
    """A text style's size in px, for the phone shrink: px as it is, rem x 16. em and % count from the parent's size (unknown
    here), so they are left alone (None), like anything else. Bug 2026-11-22: the size was cut as "<number>px" for every
    unit, so a heading in rem ("3rem" -> "3r") broke every save of the site's styles, and "300%" was read as 30px."""
    m = re.fullmatch(r"(\d{1,3}(?:\.\d{1,3})?)(px|rem)", str(v or "").strip())
    if not m: return None
    return float(m.group(1)) * (16 if m.group(2) == "rem" else 1)


def auto_devs(site):
    """None when Auto text sizes are off for this site (G3 phase 2: every site made before step 6 unless its owner turned it
    on, gsautotext.py), else the site's custom devices (c1…) from gs-edits.css, which get their own Auto step too."""
    try:
        import gsautotext
        edits, devs = gsautotext.edits_of(site)
        if not gsautotext.on(site, edits): return None
        return [d for d in devs if str(d.get("id", "")).startswith("c")]
    except Exception as e:
        print("[auto text]", repr(e)[:160], file=sys.stderr); return None


def text_devs(bps, extra):
    """The devices text styles are written for when Auto is on: Tablet and Phone (the site's widths) + custom devices, biggest
    first (inspector.js Devices.textDevs)."""
    L = [{"id": "desktop", "name": "Desktop"}, {"id": "tablet", "max": bps["tablet"]}, {"id": "phone", "max": bps["phone"]}]
    L += [{"id": d["id"], "max": d["max"]} for d in (extra or []) if isinstance(d, dict) and d.get("max")]
    return L


def text_layers(props):
    return {"desktop": {n: v for n, v in props.items() if n in TEXT_PROPS}, "tablet": props.get("tablet") or {}, "phone": props.get("phone") or {}}


def text_auto(text, bps=None, extra=None):
    """{style: {device: {"size": "54px", "lh": "60px"}}}: the Auto values text_css writes (and the builder's canvas shows)."""
    import gsedits
    bps = bps or {"tablet": 1024, "phone": 640}; devs = text_devs(bps, extra); out = {}
    for k, props in clean_text(text).items():
        if not isinstance(props, dict): continue
        L = text_layers(props)
        for d in gsedits.small(devs):
            a = gsedits.auto_layers(L, d["id"], devs, "size", "lh")
            if a: out.setdefault(k, {})[d["id"]] = a
    return out


def text_css(text, bps=None, auto=None):
    """auto: None / False = off (exactly the rules as before step 6); a list (custom devices, may be empty) = Auto text sizes."""
    bps = bps or {"tablet": 1024, "phone": 640}
    rules, tab, ph = [], [], []
    decl = lambda d: " ".join("%s: %s !important;" % (TEXT_PROPS[n][0], v) for n, v in d.items() if n in TEXT_PROPS)
    if auto is not None and auto is not False:
        import gsedits
        devs = text_devs(bps, auto); sm = gsedits.small(devs); au = text_auto(text, bps, auto); blk = {d["id"]: [] for d in sm}
        for k, props in clean_text(text).items():
            if not isinstance(props, dict): continue
            sel = ".gs-ts-%s:not(#gs-t)" % k if k not in TEXT_SEL else ":where(%s)" % TEXT_SEL[k]
            css = decl(props)
            if css: rules.append("%s { %s }" % (sel, css))
            for d in sm:
                own = props.get(d["id"]) if d["id"] in ("tablet", "phone") and isinstance(props.get(d["id"]), dict) else {}
                m = dict((au.get(k) or {}).get(d["id"]) or {}, **own)
                if m: blk[d["id"]].append("%s { %s }" % (sel, decl(m)))
        for d in sm:
            if blk[d["id"]]: rules.append("@media (max-width: %dpx) { %s }" % (d["max"], " ".join(blk[d["id"]])))
        return rules
    for k, props in clean_text(text).items():
        if not isinstance(props, dict): continue                    # the "_v" marker
        # an added style is a class, so it wins over the kind-of-text styles (and an element's own edit still wins over it).
        # :not(#gs-t) lifts it over the site's own "!important" rules too (QA report 2026-11-14: a new style picked on a card
        # title did nothing because the site's ".about .big { font-size: … !important }" won); own edits are stronger still
        sel = ".gs-ts-%s:not(#gs-t)" % k if k not in TEXT_SEL else ":where(%s)" % TEXT_SEL[k]
        css = decl(props)
        if css: rules.append("%s { %s }" % (sel, css))
        if props.get("tablet"): tab.append("%s { %s }" % (sel, decl(props["tablet"])))
        phone = dict(props.get("phone") or {})
        big = props.get("tablet", {}).get("size") or props.get("size")
        bpx = size_px(big) if k in SCALE else None
        if "size" not in phone and bpx is not None and bpx >= 28:      # no phone size given: big headings shrink
            phone["size"] = "%gpx" % round(bpx * SCALE[k])
        if phone: ph.append("%s { %s }" % (sel, decl(phone)))
    if tab: rules.append("@media (max-width: %dpx) { %s }" % (bps["tablet"], " ".join(tab)))
    if ph: rules.append("@media (max-width: %dpx) { %s }" % (bps["phone"], " ".join(ph)))
    return rules


# ---------- size styles (2026-11-14: "Wrapper width: 1400px … change that single value, it will change everywhere"):
# named sizes (Page width, Side space, corners…) kept in theme.css as --gs-sN, with a value per device, like text styles.
# The builder links a field to one as var(--gs-sN). Sizes found in the design (--container, --gutter, --r-sm…) become sizes
# too: theme-sizes.css (loaded after every other stylesheet) points the design's own variable at the size, so the design's
# CSS is never rewritten. A size removed while in use is "frozen": theme-sizes.css keeps its current values, nothing moves.
SIZE_VAR = r"--gs-s\d{1,3}"
SIZE_VAL = r"0|-?\d{1,5}(\.\d{1,3})?(px|%|rem|em|vw|vh)"
SIZE_FOR = ("any", "width", "space", "corner", "text", "border")
SIZE_RX = re.compile(r"/\*\s*gs-sizes:\s*(\{.*?\})\s*\*/", re.S)
DESIGN_VAR = r"--[a-z][\w-]{0,40}"


def _size_vals(d):
    ok = {}
    for dev in ("v", "tablet", "phone"):
        x = str(d.get(dev) or "").strip()
        if x and re.fullmatch(SIZE_VAL, x): ok[dev] = x
    return ok


def clean_sizes(raw):
    """→ {"sizes": {key: {name, v, for, tablet?, phone?, src?}}, "frozen": {design var: {v, tablet?, phone?}}} (only what is safe)."""
    raw = raw if isinstance(raw, dict) else {}
    out, fr = {}, {}
    for k, d in (raw.get("sizes") or {}).items() if isinstance(raw.get("sizes"), dict) else []:
        if not (isinstance(k, str) and re.fullmatch(SIZE_VAR, k) and isinstance(d, dict)): continue
        x = _size_vals(d)
        if "v" not in x: continue
        x["name"] = re.sub(r"[^\w\s&'·().-]", "", str(d.get("name") or ""))[:30].strip() or "Size"
        x["for"] = d.get("for") if d.get("for") in SIZE_FOR else "any"
        src = [s for s in (d.get("src") or []) if isinstance(s, str) and re.fullmatch(DESIGN_VAR, s) and not s.startswith("--gs-")]
        if src: x["src"] = sorted(set(src))[:8]
        out[k] = x
    taken = {s for x in out.values() for s in x.get("src", [])}
    for k, d in (raw.get("frozen") or {}).items() if isinstance(raw.get("frozen"), dict) else []:
        if isinstance(k, str) and re.fullmatch(DESIGN_VAR, k) and not k.startswith("--gs-") and k not in taken and isinstance(d, dict):
            x = _size_vals(d)
            if "v" in x: fr[k] = x
    return {"sizes": out, "frozen": fr}


def merge_sizes(cur, mine, base):
    """A save from the builder only changes what that person changed (two tabs / two editors, 2026-11-14): sizes they edited
    or added win, sizes they removed go, everything else stays as the site has it now (a size someone else added or renamed
    meanwhile is kept). base = the list their panel started from; None → their list as it is (older builders)."""
    cur, mine = clean_sizes({"sizes": cur})["sizes"], clean_sizes({"sizes": mine})["sizes"]
    if not isinstance(base, dict): return mine
    base = clean_sizes({"sizes": base})["sizes"]
    out = dict(cur)
    for k, v in mine.items():
        if base.get(k) != v: out[k] = v
    for k in base:
        if k not in mine: out.pop(k, None)
    return out


def size_css(sizes, bps=None):
    """theme.css lines: the sizes' values on :root, then the Tablet and Phone values."""
    bps = bps or {"tablet": 1024, "phone": 640}
    s = clean_sizes(sizes)["sizes"]
    if not s: return []
    out = [":root {"] + ["  %s: %s;   /* %s */" % (k, x["v"], x["name"].replace("*/", "")) for k, x in s.items()] + ["}"]
    for dev in ("tablet", "phone"):
        d = " ".join("%s: %s;" % (k, x[dev]) for k, x in s.items() if x.get(dev))
        if d: out.append("@media (max-width: %dpx) { :root { %s } }" % (bps[dev], d))
    return out


def write_size_links(site, sizes):
    """theme-sizes.css: the design's own size variables → the sizes (and frozen ones keep their values); every page loads it last."""
    site = Path(site); c = clean_sizes(sizes); bps = device_bps(site)
    links = {src: "var(%s)" % k for k, x in c["sizes"].items() for src in x.get("src", [])}
    f = site / "theme-sizes.css"
    if not links and not c["frozen"]:
        if f.exists(): f.unlink()
        return
    out = ["/* Bilvo size styles — points this design's own size variables at the sizes in theme.css. Made by the builder. */"]
    root = ["  %s: %s;" % kv for kv in links.items()] + ["  %s: %s;" % (k, x["v"]) for k, x in c["frozen"].items()]
    out.append(":root {\n%s\n}" % "\n".join(root))
    for dev in ("tablet", "phone"):
        d = " ".join("%s: %s;" % (k, x[dev]) for k, x in c["frozen"].items() if x.get(dev))
        if d: out.append("@media (max-width: %dpx) { :root { %s } }" % (bps[dev], d))
    f.write_text("\n".join(out) + "\n")
    for p in files(site):
        if p.suffix == ".html": link_sizes(p, site)


def link_sizes(f, site):
    """A page loads theme-sizes.css after all its stylesheets (after theme-links.css too), so the design's sizes follow."""
    t = f.read_text(errors="replace")
    if re.search(r"theme-sizes\.css", t) or not (site / "theme-sizes.css").exists(): return False
    he = gshtml.head_end(t)
    if he < 0 or not re.search(r"<link[^>]+href=\"[^\"]*theme\.css\"", t): return False      # a part / fragment, not a page
    up = "../" * (len(f.relative_to(site).parts) - 1)
    f.write_text(t[:he] + '<link rel="stylesheet" href="%stheme-sizes.css">\n' % up + t[he:]); return True


# the design's own size variables → a friendly name and where the size is offered
SIZE_NAMES = [(r"--(container|wrap|wrapper|max-?w|maxw|content-?w(idth)?|page-?w(idth)?|site-?w(idth)?)", "Page width", "width"),
              (r"--(gutter|side|pad-?x|page-?pad(ding)?|edge)", "Side space", "space"),
              (r"--section(-(?P<s>[a-z0-9]+))?(-?(space|pad|gap|y))?", "Section space", "space"),
              (r"--(r|radius|rounded|corner)(-(?P<s>[a-z0-9]+))?", "Corner", "corner"),
              (r"--(pad|padding)-(?P<s>[a-z0-9]+)", "Padding", "space"),
              (r"--(space|sp|spacing|gap)-(?P<s>[a-z0-9]+)", "Space", "space")]
SIZE_WORD = {"xs": "extra small", "sm": "small", "s": "small", "md": "medium", "m": "medium", "lg": "large", "l": "large", "xl": "extra large",
             "xxl": "huge", "2xl": "huge", "btn": "button", "img": "image", "round": "round", "pill": "pill", "big": "large"}


def _size_name(var):
    for rx, nm, kind in SIZE_NAMES:
        m = re.fullmatch(rx, var)
        if m:
            s = m.groupdict().get("s")
            return (nm + (" · " + SIZE_WORD.get(s, s) if s else ""))[:30], kind
    return None, None


def _blocks(t):
    """Top-level (selector, body) and @media (condition, inner text) blocks of a stylesheet."""
    t = re.sub(r"/\*.*?\*/", "", t, flags=re.S); out, i, n = [], 0, len(t)
    while i < n:
        j = t.find("{", i)
        if j < 0: break
        head, depth, k = t[i:j].strip().rsplit(";", 1)[-1].strip(), 1, j + 1
        while k < n and depth:
            depth += {"{": 1, "}": -1}.get(t[k], 0); k += 1
        out.append((head, t[j + 1:k - 1])); i = k
    return out


def find_sizes(site):
    """The design's own size variables on :root → {var: {v, tablet?, phone?}} (simple values only; a variable that a min-width
    or other query also sets is left alone: its root value may not be the desktop one)."""
    site = Path(site); bps = device_bps(site); found, bad, over = {}, set(), {}
    def decls(body): return re.findall(r"(--[a-z][\w-]{0,40})\s*:\s*([^;{}]+)", body)
    for f in files(site):
        if f.name in ("theme.css", "theme-links.css", "theme-sizes.css", "gs-edits.css") or "parts" in f.relative_to(site).parts: continue
        t = f.read_text(errors="replace")
        if f.suffix == ".html": t = "\n".join(re.findall(r"<style[^>]*>(.*?)</style>", t, re.S | re.I))
        for head, body in _blocks(t):
            if re.fullmatch(r":root|html", head):
                for k, v in decls(body): found[k] = v.strip()
            elif re.fullmatch(r"body|html\s*body|:root\s*body", head):        # set again on body: a :root link would never reach the page
                for k, _ in decls(body): bad.add(k)
            elif head.startswith("@media"):
                mx = re.fullmatch(r"@media\s*(screen\s+and\s*)?\(\s*max-width\s*:\s*(\d{2,4})px\s*\)", head.replace("only ", ""))
                for h2, b2 in _blocks(body):
                    if not re.fullmatch(r":root|html", h2): continue
                    for k, v in decls(b2):
                        if not mx: bad.add(k); continue
                        w = int(mx.group(2)); dev = "tablet" if w >= (bps["tablet"] + bps["phone"]) / 2 else "phone"
                        over.setdefault(k, []).append((w, dev, v.strip()))
    out = {}
    for k, v in found.items():
        nm, kind = _size_name(k)
        if not nm or k in bad or not re.fullmatch(SIZE_VAL, v): continue
        x = {"v": v}
        for w, dev, ov in sorted(over.get(k, []), key=lambda z: -z[0]):
            if not re.fullmatch(SIZE_VAL, ov): x = None; break
            x[dev] = ov
        if x: out[k] = dict(x, name=nm, kind=kind)
    return out


def adopt_sizes(site, keep=None):
    """Once per site: the design's sizes become size styles (the gs-sizes note then exists, even when empty)."""
    site = Path(site); t = read_theme(site)
    if t.get("sizes") is not None or not t["vars"]: return {"sizes": len((t.get("sizes") or {}).get("sizes") or {}), "new": 0}
    cur = {"sizes": {}, "frozen": {}}; n = 0; names = Counter()
    order = {"width": 0, "space": 1, "corner": 2}
    for var, x in sorted(find_sizes(site).items(), key=lambda kv: order.get(kv[1]["kind"], 3)):
        n += 1; nm = x["name"]; names[nm] += 1
        if names[nm] > 1: nm = ("%s %d" % (nm, names[nm]))[:30]
        cur["sizes"]["--gs-s%d" % n] = {"name": nm, "for": x["kind"], "v": x["v"], "src": [var], **{d: x[d] for d in ("tablet", "phone") if x.get(d)}}
        if n >= 60: break
    if keep:
        keep(site / "theme.css")
        if (site / "theme-sizes.css").exists(): keep(site / "theme-sizes.css")
        for p in files(site):
            if p.suffix == ".html" and cur["sizes"]: keep(p)
    write_theme(site, t["vars"], t["labels"], t["imports"], t.get("text"), cur)
    write_size_links(site, cur)
    return {"sizes": n, "new": n}


def size_uses(site, sizes, fx=None):
    """How often the design itself uses each size (its own variable), outside the builder's edits."""
    c = clean_sizes(sizes)["sizes"]; n = Counter()
    for f, x in (facts(site) if fx is None else fx):
        if f.name in ("theme.css", "theme-sizes.css", "theme-links.css", "gs-edits.css"): continue
        n.update(x["s"])
    return {k: sum(n.get(v, 0) for v in [k] + x.get("src", [])) for k, x in c.items()}


def write_theme(site, vars_, labels, imports, text=None, sizes=None, order=None):
    cur_ = read_theme(site) if text is None or sizes is None or order is None else None
    if text is None: text = cur_.get("text") or {}                   # callers that only change colors keep the text styles
    if sizes is None: sizes = cur_.get("sizes")                      # … and the size styles (None: never set up, no note)
    if order is None: order = cur_.get("order")                      # … and the saved order + folders (G2; None: no note)
    vorder = [k for k, _ in ROLES + FONT_ROLES if k in vars_] + sorted((k for k in vars_ if k not in dict(ROLES + FONT_ROLES)),
                                                                       key=lambda k: (not k.startswith("--gs-c"), int(re.sub(r"\D", "", k) or 0)))
    names = dict(ROLES + FONT_ROLES)
    lines = ["/* Bilvo theme — this site's colors and fonts, all in one place. The builder's Style panel edits it. */"]
    lines += ['@import url("%s");' % u for u in imports]
    lines.append("/* gs-labels: %s */" % json.dumps(labels, ensure_ascii=False))
    note = prune_order(order, vars_, text, sizes) if order else None   # styles gone meanwhile leave the order; nothing to keep: no line
    if note: lines.append("/* gs-order: %s */" % json.dumps(note, ensure_ascii=False).replace("*/", "*\\/"))
    lines.append(":root {")
    for k in vorder:
        lab = labels.get(k) or names.get(k, "")
        lines.append("  %s: %s;%s" % (k, vars_[k], ("   /* %s */" % lab) if lab else ""))
    lines.append("}")
    text = clean_text(text)
    if text:
        lines.append("/* gs-text: %s */" % json.dumps(text, ensure_ascii=False).replace("*/", "*\\/"))
        lines += text_css(text, device_bps(site), auto_devs(site))     # Auto text sizes (G3 phase 2): only a site that has them on
    if sizes is not None:
        c = clean_sizes(sizes)
        lines.append("/* gs-sizes: %s */" % json.dumps(c, ensure_ascii=False).replace("*/", "*\\/"))
        lines += size_css(c, device_bps(site))
    (Path(site) / "theme.css").write_text("\n".join(lines) + "\n")


# ---------- adopt ----------
VAR = re.compile(r"var\(\s*(--[\w-]+)")


def scan(site):
    """Every color/font literal, plus where colors are really used: a page's body background/text, buttons and
    dark bands are found through the site's own variables (body { background: var(--paper) } → --paper's color)."""
    cols, fonts, ctx = Counter(), Counter(), {}
    in_rules, in_rules_f = Counter(), Counter()               # literals outside the design's own variables
    chunks = []
    for f in files(site):
        if f.name in ("theme.css", "theme-links.css", "gs-edits.css"): continue          # builder edits stay as the customer set them
        chunks += css_chunks(f.read_text(errors="replace"), f.suffix == ".html")
    defs = {}
    for chunk in chunks:                                      # the site's own color variables
        for m in DECL.finditer(chunk):
            if m.group("prop").startswith("--"):
                lits = LIT.findall(m.group("val")); vs = VAR.findall(m.group("val"))
                if len(lits) == 1 and not vs and parse(lits[0]): defs[m.group("prop")] = hexof(parse(lits[0]))
                elif vs and not lits: defs.setdefault(m.group("prop"), "var:" + vs[0])
    fdefs = {}
    for chunk in chunks:                                      # the site's own font variables
        for m in FONT.finditer(chunk):
            if m.group("prop").startswith("--"):
                v = m.group("val").strip(); vs = VAR.findall(v)
                fdefs[m.group("prop")] = ("var:" + vs[0]) if vs and v.startswith("var(") else norm_font(v)
    def resolve(name, depth=0):
        v = defs.get(name)
        if v and v.startswith("var:") and depth < 6: return resolve(v[4:], depth + 1)
        return v
    for chunk in chunks:
        for m in DECL.finditer(chunk):
            prop = m.group("prop").lower(); val = m.group("val")
            kind = "bg" if prop.startswith("background") else "text" if prop == "color" else "border" if prop.startswith(("border", "outline")) else "other"
            sel = selector_before(chunk, m.start())
            found = []
            for lit in LIT.findall(val):
                c = parse(lit)
                if c:
                    cols[hexof(c)] += 1; found.append(hexof(c))
                    if not prop.startswith("--"): in_rules[hexof(c)] += 1
            if not prop.startswith("--"):
                found += [h for h in (resolve(n) for n in VAR.findall(val)) if h]
            for h in found:
                k = ctx.setdefault(h, Counter()); k[kind] += 1
                if kind == "bg" and re.search(r"btn|button|cta|primary", sel, re.I): k["button"] += 3
                if kind in ("bg", "text") and re.search(r"(^|[\s,>])(body|html|:root)\s*$", sel.strip().split(",")[-1] if sel else ""): k["root_" + kind] += 10
                if kind == "bg" and re.search(r"footer|dark|inverse|night", sel, re.I): k["dark"] += 2
        for m in FONT.finditer(chunk):
            v = re.sub(r"\s*!\s*important\s*$", "", m.group("val").strip(), flags=re.I)     # "inherit !important" is no font
            if "var(" in v and m.group("prop").lower() == "font-family":
                # h1 { font-family: var(--font-head) } → the font that variable holds counts for headings
                fv = fdefs.get(VAR.findall(v)[0]) if VAR.findall(v) else None
                for _ in range(6):
                    if fv and fv.startswith("var:"): fv = fdefs.get(fv[4:])
                sel = selector_before(chunk, m.start())
                if fv and not fv.startswith("var:"):
                    k = ctx.setdefault("font:" + fv, Counter())
                    if re.search(r"\bh[1-6]\b|head|title|display", sel, re.I): k["heading"] += 5
                    if re.search(r"(^|[\s,])(body|html)\s*$", sel.strip(), re.I): k["body"] += 5
                continue
            if "var(" in v or v.lower() in ("inherit", "initial", "unset", "revert", "revert-layer", "") or NOT_FAMILY.match(v) or ICON_FONT.search(v): continue
            if selector_before(chunk, m.start()).lstrip().lower().startswith("@font-face"): continue
            fonts[norm_font(v)] += 1
            if not m.group("prop").startswith("--"): in_rules_f[norm_font(v)] += 1
            sel = selector_before(chunk, m.start()) + " " + m.group("prop")
            if re.search(r"\bh[1-6]\b|head|title|display", sel, re.I): ctx.setdefault("font:" + norm_font(v), Counter())["heading"] += 1
            if re.search(r"(^|[\s,])(body|html|:root)\b|body|text", sel, re.I): ctx.setdefault("font:" + norm_font(v), Counter())["body"] += 1
    ctx["__fdefs__"] = fdefs; ctx["__resolve__"] = resolve; ctx["__in_rules__"] = in_rules; ctx["__in_rules_f__"] = in_rules_f
    return cols, fonts, ctx


def norm_font(v): return re.sub(r"\s*,\s*", ", ", v.strip().rstrip(";").strip())


_DEPTH = {}


def nested(chunk, pos):
    """Inside an @media / @supports block? Then a link in theme-links.css (no media query, loaded last) would win at
    every screen size: Framer's phone sizes lost to its desktop ones (2026-10-29)."""
    k = id(chunk)
    if _DEPTH.get(k, (None,))[0] is not chunk:
        import bisect
        ps, ds, d = [], [], 0
        for i, ch in enumerate(chunk):
            if ch == "{": d += 1; ps.append(i); ds.append(d)
            elif ch == "}": d -= 1; ps.append(i); ds.append(d)
        _DEPTH.clear(); _DEPTH[k] = (chunk, ps, ds, bisect)
    _, ps, ds, bisect = _DEPTH[k]
    i = bisect.bisect_left(ps, pos) - 1
    return i >= 0 and ds[i] > 1


def selector_before(chunk, pos):
    a = chunk.rfind("{", 0, pos); b = chunk.rfind("}", 0, a)
    return re.sub(r"/\*.*?\*/", "", chunk[b + 1:a], flags=re.S).strip() if a != -1 else ""


def css_chunks(text, html):
    if not html: return [text]
    out = re.findall(r"<style[^>]*>(.*?)</style>", text, re.S | re.I)
    out += ["x{%s}" % s.replace("&quot;", '"') for s in re.findall(r"\sstyle=\"([^\"]*)\"", text)]
    return out


def assign(cols, ctx, theme):
    """Value → variable: reuse matching roles, guess roles for a fresh theme, the rest become --gs-cN extras."""
    vars_, labels = dict(theme["vars"]), dict(theme["labels"])
    by_val = {}
    for k, v in vars_.items():
        c = parse(v)
        if c and c[3] == 1: by_val.setdefault(hexof(c), k)
    fresh = not any(k in vars_ for k, _ in ROLES)
    if fresh and cols:
        def score(h, key): return ctx.get(h, Counter())[key]
        pick = lambda keys, pool: max(pool, key=lambda h: tuple(score(h, k) for k in keys) + (cols[h],)) if pool else None
        pool = [h for h in cols if h not in by_val]
        guess = {}
        bg = pick(["root_bg", "bg"], pool)
        if bg: guess["--gs-bg"] = bg
        rest = [h for h in pool if h not in guess.values()]
        txt = max((h for h in rest if contrast(h, bg or "#ffffff") >= 4.5), key=lambda h: (score(h, "root_text"), score(h, "text"), cols[h]), default=None)
        if txt: guess["--gs-text"] = txt
        rest = [h for h in rest if h not in guess.values()]
        # brand = a real colour used on buttons; a site with ink buttons keeps brand = its text colour (default below)
        brand = max((h for h in rest if sat(h) > 0.25 and 0.03 < lum(h) < 0.75 and score(h, "button")), key=lambda h: (score(h, "button"), cols[h]), default=None)
        if brand: guess["--gs-brand"] = brand
        rest = [h for h in rest if h not in guess.values()]
        dark = max((h for h in rest if lum(h) < 0.06), key=lambda h: (score(h, "dark") + score(h, "bg"), cols[h]), default=None)
        if dark and score(dark, "bg"): guess["--gs-dark"] = dark
        for k, h in guess.items(): vars_[k] = h; by_val[h] = k
    n = max([int(k[6:]) for k in vars_ if re.fullmatch(r"--gs-c\d+", k)] + [0])
    for h, _ in cols.most_common():
        if h in by_val: continue
        n += 1; k = "--gs-c%d" % n; vars_[k] = h; by_val[h] = k
        kinds = ctx.get(h, Counter())
        top = (kinds.most_common(1) or [("other", 0)])[0][0]
        labels[k] = {"bg": "Background", "root_bg": "Background", "text": "Text", "root_text": "Text", "border": "Border",
                     "button": "Button", "dark": "Dark background"}.get(top, "Color") + " " + str(n)
    return vars_, labels, by_val


def font_role(name):
    """A design's own font variable → the theme role it stands for (by its name)."""
    n = name.lower()
    if re.search(r"display|head|title|serif-?display", n): return "--gs-font-heading"
    if re.fullmatch(r"--(font|ff|font-?(body|base|sans|text|copy|main))", n): return "--gs-font-body"
    return None


def assign_fonts(fonts, ctx, vars_, labels):
    by_val = {norm_font(v): k for k, v in vars_.items() if k.startswith("--gs-font")}
    fresh = "--gs-font-heading" not in vars_ and "--gs-font-body" not in vars_
    fdefs = ctx.get("__fdefs__", {})
    def eff(name, d=0):
        v = fdefs.get(name)
        return eff(v[4:], d + 1) if v and v.startswith("var:") and d < 6 else v
    if fresh:                                                  # named font variables first: they say what they are for
        for name in fdefs:
            role = font_role(name); v = eff(name)
            if role and v and not v.startswith("var:") and role not in vars_: vars_[role] = v
        for role in ("--gs-font-body", "--gs-font-heading"):
            if role in vars_: by_val.setdefault(norm_font(vars_[role]), role)
        fresh = not ("--gs-font-heading" in vars_ and "--gs-font-body" in vars_)
    if fresh and fonts:
        sc = lambda f, key: ctx.get("font:" + f, Counter())[key]
        if "--gs-font-body" not in vars_:
            body = max(fonts, key=lambda f: (sc(f, "body"), fonts[f]))
            vars_["--gs-font-body"] = body; by_val.setdefault(body, "--gs-font-body")
        if "--gs-font-heading" not in vars_:
            heads = [f for f in fonts if sc(f, "heading")]
            head = max(heads, key=lambda f: (sc(f, "heading"), fonts[f])) if heads else vars_["--gs-font-body"]
            vars_["--gs-font-heading"] = head; by_val.setdefault(head, "--gs-font-heading")
    n = max([int(k[10:]) for k in vars_ if re.fullmatch(r"--gs-font-\d+", k)] + [2])
    for f, _ in fonts.most_common():
        if f in by_val: continue
        n += 1; k = "--gs-font-%d" % n; vars_[k] = f; by_val[f] = k; labels[k] = "Font %d" % (n - 2)
    return by_val


BTN = re.compile(r"btn|button|cta|primary", re.I)


def btn_vars(text):
    """Colour variables a button rule sets for itself (.btn { --b-bg: … } .btn--soft { --b-bg: white }): its variants pick
    their own colour through them, so `background: var(--b-bg)` must never become the brand colour (2026-11-11: every Ravia
    outline/glass button turned brand purple with dark text)."""
    # only real button rules (not a "cta" band or a "primary" panel), and only a variable that at least two different button
    # rules set — the base button and a variant — which is what makes it a variant switch (review 2026-11-11)
    seen = {}
    for m in DECL.finditer(text):
        prop = m.group("prop")
        if not prop.startswith("--") or prop.startswith("--gs-"): continue
        sel = selector_before(m.string, m.start()).strip()
        if re.search(r"(?i)(?<![a-z])(btn|button)", sel): seen.setdefault(prop, set()).add(sel)
    return {k for k, v in seen.items() if len(v) >= 2}


def rewrite(text, cmap, fmap, html, brand=None, links=None):
    own = btn_vars(text)
    def sub(lm):
        c = parse(lm.group(0))
        if not c or hexof(c) not in cmap: return lm.group(0)
        v = "var(%s)" % cmap[hexof(c)]
        return v if c[3] >= 1 else "color-mix(in srgb, %s %s%%, transparent)" % (v, round(c[3] * 100, 1))
    inline = [False]                                # an element's own style="": its variables are its own (no selector)
    def fix_decl(m):
        prop, val = m.group("prop"), m.group("val")
        if prop.lower().startswith("--gs-"): return m.group(0)
        if prop.startswith("--") and links is not None and not inline[0]:
            # the design's own colour variables stay as they are (its quality checks read them); theme-links.css,
            # loaded last, points them at the theme instead
            parts = re.split(r"(url\([^)]*\))", val)
            new = "".join(x if x.startswith("url(") else LIT.sub(sub, x) for x in parts)
            if new != val and nested(m.string, m.start()): return "%s: %s" % (prop, new)
            if new != val: links.append((selector_before(m.string, m.start()).strip(), prop, new.strip()))
            return m.group(0)
        if brand and prop.lower().startswith(("background", "border")) and BTN.search(selector_before(m.string, m.start())):
            # buttons follow the Brand colour, even when they share their colour with the text
            hx, resolve = brand
            val = VAR.sub(lambda v: "var(--gs-brand" if v.group(1) not in own and resolve(v.group(1)) == hx else v.group(0), val)
            val = LIT.sub(lambda l: "var(--gs-brand)" if parse(l.group(0)) and hexof(parse(l.group(0))) == hx and parse(l.group(0))[3] >= 1 else l.group(0), val)
        parts = re.split(r"(url\([^)]*\))", val)                  # never touch colors inside image addresses
        return "%s: %s" % (prop, "".join(x if x.startswith("url(") else LIT.sub(sub, x) for x in parts))
    def fix_font(m):
        v = norm_font(m.group("val"))
        # a font's own definition names it (@font-face): a variable there is no name at all, the font never loads
        # (2026-10-29: Webflow's icon font, so every dropdown arrow showed as a box); icon fonts are no design font
        if selector_before(m.string, m.start()).lstrip().lower().startswith("@font-face") or ICON_FONT.search(v): return m.group(0)
        if m.group("prop").lower().startswith("--gs-") or "var(" in v or v not in fmap or NOT_FAMILY.match(v): return m.group(0)
        if m.group("prop").startswith("--") and links is not None and not inline[0] and not nested(m.string, m.start()):
            links.append((selector_before(m.string, m.start()).strip(), m.group("prop"), "var(%s)" % (font_role(m.group("prop")) or fmap[v])))
            return m.group(0)
        return "%s: var(%s)" % (m.group("prop"), fmap[v])
    def fix_css(css, own=False):
        inline[0] = own
        try: return FONT.sub(fix_font, DECL.sub(fix_decl, css))
        finally: inline[0] = False
    if not html: return fix_css(text)
    text = re.sub(r"(<style[^>]*>)(.*?)(</style>)", lambda m: m.group(1) + fix_css(m.group(2)) + m.group(3), text, flags=re.S | re.I)
    # an inline style keeps quotes as &quot; (Framer: font-family:&quot;Inter Display&quot;, …): read as quotes, never as the
    # ";" of the entity, or the declaration splits and the rest of the style is lost (2026-10-29: prices lost their size)
    # A variable an element sets in its own style="" (Framer: --framer-text-color on one card's text) belongs to that element
    # and its children: it is themed where it stands. Linked from theme-links.css it had no selector, so it became a :root rule
    # every element inherited (2026-11-22, db.agency: one white label made the service cards, the CTA and the testimonial
    # white on white).
    return re.sub(r"(\sstyle=\")([^\"]*)(\")", lambda m: m.group(1) + fix_css(m.group(2).replace("&quot;", '"'), True).replace('"', "&quot;") + m.group(3), text)


def link_theme(f, site, with_links):
    """Every page loads theme.css before its other stylesheets, and theme-links.css after all of them."""
    t = f.read_text(errors="replace"); before = t
    up = "../" * (len(f.relative_to(site).parts) - 1)
    if not re.search(r"<link[^>]+href=\"[^\"]*theme\.css\"", t):
        he = gshtml.head_end(t)                         # the first stylesheet link IN the head (not one written inside a script)
        m = re.search(r"<link[^>]+rel=\"?stylesheet", t[:he] if he >= 0 else t, re.I)
        at = m.start() if m else he
        if at >= 0: t = t[:at] + '<link rel="stylesheet" href="%stheme.css">\n' % up + t[at:]
    if with_links and not re.search(r"theme-links\.css", t):
        he = gshtml.head_end(t)
        if he >= 0: t = t[:he] + '<link rel="stylesheet" href="%stheme-links.css">\n' % up + t[he:]
    if t != before: f.write_text(t); return True
    return False


def write_links(site, links):
    f = Path(site) / "theme-links.css"
    if not links:
        if f.exists(): f.unlink()
        return
    rules = {}
    for sel, prop, val in links:
        # 2026-11-09: a selector read from just after an @import or out of a JSON comment came out as '@import …; :root' and
        # ',"--band"' — invalid CSS the browser drops (with every colour link inside it). Only real selectors are written.
        sel = re.sub(r"/\*.*?\*/", "", str(sel or ""), flags=re.S)
        sel = sel.rsplit(";", 1)[-1].strip() if ("@import" in sel or ";" in sel) else sel.strip()
        if not sel: sel = ":root"
        if sel.startswith(",") or '"' in sel or "@" in sel or "{" in sel or "}" in sel: continue
        rules.setdefault(re.sub(r"\s+", " ", sel), {})[prop] = val
    out = ["/* Bilvo theme links — points this design's own color/font variables at theme.css. Made by the builder. */"]
    for sel, props in rules.items():
        out.append("%s {\n%s\n}" % (sel, "\n".join("  %s: %s;" % kv for kv in props.items())))
    f.write_text("\n".join(out) + "\n")


# A name with a theme variable spliced into it ("var(--inv-var(--gs-c1))") is what the old colour matcher did to
# --inv-black / --inv-white (2026-10-22, Tidewell's footer lost its dark background after the final review).
SPLICED = re.compile(r"(?<=[\w-])var\((--gs-[\w-]+)\)")


def repair(site, keep=None):
    """Put back color words that an earlier adopt spliced into variable names. Returns the files fixed."""
    site = Path(site); vals = read_theme(site).get("vars", {}) if (site / "theme.css").exists() else {}
    def word(m):
        c = parse(vals.get(m.group(1), "")) if vals.get(m.group(1)) else None
        return "white" if (c and lum(hexof(c)) > 0.5) or (not c and "on-" in m.group(1)) else "black"
    fixed = []
    for f in files(site):
        t = f.read_text(errors="replace")
        n = SPLICED.sub(word, t)
        if n != t:
            if keep: keep(f)
            f.write_text(n); fixed.append(str(f.relative_to(site)))
    return fixed


def heal_fonts(vars_, fmap, ctx, links):
    """A font role must hold a real font (2026-10-30, Bright Path on Mirvo: the AI wrote --gs-font-heading: var(--font-head), a
    name the site never defines, and theme-links pointed --font-display at the role → every heading and paragraph fell back to
    Times after the handover). A role that is var() of an undefined name, or of a name theme-links points back at the role
    (a loop), takes the font the design's own variable held — else the font the site uses for that role."""
    fdefs = ctx.get("__fdefs__", {})
    def eff(name, d=0):
        v = fdefs.get(name)
        return eff(v[4:], d + 1) if v and v.startswith("var:") and d < 6 else v
    linked = {prop: val for _, prop, val in links}
    for role in ("--gs-font-heading", "--gs-font-body"):
        v = str(vars_.get(role) or "")
        m = re.match(r"\s*var\(\s*(--[\w-]+)\s*(?:,[^)]*)?\)\s*$", v)
        if not m or m.group(1).startswith("--gs-"): continue
        name = m.group(1)
        if eff(name) and not eff(name).startswith("var:") and linked.get(name) != "var(%s)" % role: continue      # resolves to a real font, no loop
        src = next((eff(prop) for prop, val in linked.items() if val == "var(%s)" % role and eff(prop) and not eff(prop).startswith("var:")), None)
        src = src or next((f for f, r in fmap.items() if r == role), None) or ("system-ui, sans-serif" if role == "--gs-font-body" else None)
        vars_[role] = src or "var(--gs-font-body)"


def adopt(site, keep=None):
    site = Path(site)
    repair(site, keep)
    theme = read_theme(site)
    cols, fonts, ctx = scan(site)
    vars_, labels, cmap = assign(cols, ctx, theme)
    if "--gs-brand" not in vars_ and "--gs-text" in vars_: vars_["--gs-brand"] = vars_["--gs-text"] if parse(vars_["--gs-text"]) else "#111111"
    fmap = assign_fonts(fonts, ctx, vars_, labels)
    # roles the panel always shows: fill sensible values from the others
    bg = vars_.get("--gs-bg", "#ffffff"); txt = vars_.get("--gs-text", "#111111")
    defaults = {"--gs-bg": "#ffffff", "--gs-text": "#111111", "--gs-surface": "color-mix(in srgb, var(--gs-text) 5%, var(--gs-bg))",
                "--gs-muted": "color-mix(in srgb, var(--gs-text) 65%, var(--gs-bg))", "--gs-border": "color-mix(in srgb, var(--gs-text) 14%, var(--gs-bg))",
                "--gs-brand": txt, "--gs-on-brand": "#ffffff" if contrast(vars_.get("--gs-brand", txt) if parse(vars_.get("--gs-brand", txt)) else txt, "#ffffff") >= 4.5 else "#111111",
                "--gs-accent": "var(--gs-brand)", "--gs-dark": "#111111" if lum(bg) > 0.3 else bg, "--gs-on-dark": "#ffffff",
                "--gs-font-body": "system-ui, sans-serif", "--gs-font-heading": "var(--gs-font-body)"}
    for k, v in defaults.items(): vars_.setdefault(k, v)
    changed, links = [], []
    bh = vars_.get("--gs-brand")
    for f in files(site):
        if f.name in ("theme.css", "theme-links.css", "gs-edits.css"): continue
        t = f.read_text(errors="replace")
        n = rewrite(t, cmap, fmap, f.suffix == ".html", (hexof(parse(bh)), ctx["__resolve__"]) if parse(bh or "") else None, links)
        if len(SPLICED.findall(n)) > len(SPLICED.findall(t)): continue      # it would break a name: leave this file as it is
        if n != t:
            if keep: keep(f)
            f.write_text(n); changed.append(str(f.relative_to(site)))
    write_links(site, [l for l in links if not SPLICED.search(str(l[2]))])
    for f in files(site):
        if f.suffix == ".html" and link_theme(f, site, bool(links)) and str(f.relative_to(site)) not in changed: changed.append(str(f.relative_to(site)))
    heal_fonts(vars_, fmap, ctx, links)
    if keep and (site / "theme.css").exists(): keep(site / "theme.css")
    write_theme(site, vars_, labels, theme["imports"])
    return {"changed": changed, "colours": len([k for k in vars_ if not k.startswith("--gs-font")]), "fonts": len([k for k in vars_ if k.startswith("--gs-font")])}


def check(site):
    cols, fonts, ctx = scan(site)
    out = ["color %s not linked to theme.css" % h for h in ctx["__in_rules__"]]
    out += ["font %s not linked to theme.css" % f for f in ctx["__in_rules_f__"]]
    tok = len(cols) - len(ctx["__in_rules__"])
    if tok and not (Path(site) / "theme-links.css").exists(): out.append("the design's color variables are not linked (run adopt)")
    for f in files(site):
        rel = f.relative_to(site)
        if rel.parts[0] == "parts" or f.name.startswith("_"): continue      # components and CMS templates are never pages
        if f.suffix == ".html" and not re.search(r"<link[^>]+href=\"[^\"]*theme\.css\"", f.read_text(errors="replace")):
            out.append("%s does not load theme.css" % f.relative_to(site))
    return out


def used_vars(site, t, fx=None):
    """Theme variables the site really uses: referenced by its pages/stylesheets, or by a used theme value
    (e.g. --gs-surface mixed from --gs-text). Colors nothing uses aren't shown: changing them would do nothing."""
    refs = set()
    for f, x in (facts(site) if fx is None else fx):
        if f.name == "theme.css": continue
        refs |= set(x["a"])
    changed = True
    while changed:
        changed = False
        for k in list(refs):
            for d in re.findall(r"var\(\s*(--gs-[\w-]+)", t["vars"].get(k, "")):
                if d not in refs: refs.add(d); changed = True
    return refs


_VAR = re.compile(r"var\(\s*(--gs-[\w-]+)")
_SVAR = re.compile(r"var\(\s*(--[\w-]+)\s*[,)]")
_TS = re.compile(r"\bgs-ts-(u-[a-z0-9-]{1,30})\b")
_CMT = re.compile(r"/\*.*?\*/", re.S)
_SCAN_VER = None


def _facts_of(f):
    """One read of a page or stylesheet: what the Style panel counts in it (gsscan keeps it until the file changes).
    u: theme colour uses outside comments (var_uses) · a: every theme variable named, comments too (used_vars) ·
    t: own text style classes (text_uses, pages only) · s: any variable used as var(--x) / var(--x, …) outside comments
    (size_uses)."""
    raw = f.read_text(errors="replace"); nc = _CMT.sub("", raw)
    return {"u": dict(Counter(_VAR.findall(nc))), "a": sorted(set(_VAR.findall(raw))),
            "t": dict(Counter(_TS.findall(raw))) if f.suffix == ".html" else {}, "s": dict(Counter(_SVAR.findall(nc)))}


def facts(site, fl=None):
    """[(file, facts)] for every page and stylesheet, each file read only when it changed (2026-12-04: the Style
    panel read all 654 pages of a site four times on every open, 10.8 s)."""
    import gsscan
    site = Path(site); fl = files(site) if fl is None else fl
    global _SCAN_VER
    if _SCAN_VER is None: _SCAN_VER = "theme2:" + gsscan.fn_ver(_facts_of)       # (a change of this code: all read again)
    got = gsscan.memo(site, "theme", fl, _facts_of, _SCAN_VER)
    out = []
    for f in fl:
        try: rel = f.relative_to(site).as_posix()
        except ValueError: continue
        if rel in got: out.append((f, got[rel]))
    return out


def var_uses(site, t=None, fx=None):
    """How many places use each theme variable: the site's pages and stylesheets (builder edits too), plus other theme
    values made from it (a mix of --gs-text). A colour is safe to delete only at 0 (QA 2026-11-18)."""
    c = Counter()
    for f, x in (facts(site) if fx is None else fx):
        if f.name in ("theme.css",): continue
        c.update(x["u"])
    for k, v in ((t or read_theme(site))["vars"] or {}).items():
        for d in re.findall(r"var\(\s*(--gs-[\w-]+)", v):
            if d != k: c[d] += 1
    return c


def text_uses(site, fx=None):
    """Own text styles: how many elements carry their class across the pages (gs-ts-<key>)."""
    c = Counter()
    for f, x in (facts(site) if fx is None else fx):
        if f.suffix == ".html": c.update(x["t"])
    return dict(c)


def show(site):
    t = t0 = read_theme(site); names = dict(ROLES + FONT_ROLES)
    named = {x for x in (t["labels"].get("__named") or []) if isinstance(x, str)}      # colours renamed by the customer
    hidden = {x for x in (t["labels"].get("__hidden") or []) if isinstance(x, str)}    # colours deleted while in use (detached)
    t = dict(t, vars={k: v for k, v in t["vars"].items() if k not in hidden})
    t["labels"] = {k: re.sub(r"\bColour", "Color", v) for k, v in t["labels"].items() if isinstance(v, str)}      # older sites' labels
    fx = facts(site)                                   # every page read at most once (only the ones that changed)
    uses = var_uses(site, t, fx)
    custom = [{"name": k, "label": t["labels"].get(k, "Color"), "value": v, "uses": uses.get(k, 0)} for k, v in t["vars"].items() if re.fullmatch(CUSTOM_VAR, k)]
    used = used_vars(site, t, fx)
    t = dict(t, vars={k: v for k, v in t["vars"].items() if k in used})
    lab = lambda k, d: t["labels"].get(k, d) if k in named else d
    return {"roles": [{"name": k, "label": lab(k, l), "named": k in named, "uses": uses.get(k, 0), "value": t["vars"].get(k)} for k, l in ROLES if k in t["vars"]],
            "text_uses": text_uses(site, fx),
            # a keyword someone's CSS once held (inherit, initial…) is not a font to pick (2026-10-24)
            "fonts": [{"name": k, "label": names.get(k) or t["labels"].get(k, k), "value": v} for k, v in t["vars"].items() if k.startswith("--gs-font")
                      and not re.fullmatch(r"(inherit|initial|unset|revert|revert-layer)(\s*!\s*important)?", v.strip(), re.I)],
            "extras": [{"name": k, "label": t["labels"].get(k, k), "named": k in named, "uses": uses.get(k, 0), "value": v} for k, v in t["vars"].items() if re.fullmatch(r"--gs-c\d+", k)],
            "custom": custom, "imports": t["imports"], "text": t.get("text") or {}, "sizes": sizes_list(site, t.get("sizes"), fx),
            # saved order + folders (G2): only on a site that has them (read-only for the AI apps; older builders ignore it)
            **({"order": order_view(t0["order"], t0["vars"], t0.get("text"), t0.get("sizes"))} if t0.get("order") else {})}


def sizes_list(site, sizes, fx=None):
    """The size styles as the builder lists them (None: not set up yet), each with how often the design itself uses it."""
    if sizes is None: return None
    c = clean_sizes(sizes); uses = size_uses(site, c, fx)
    return [dict(x, key=k, uses=uses.get(k, 0)) for k, x in c["sizes"].items()]


# ---------- saved order + folders for colours, text styles and sizes (G2, 2026-11-22) ----------
# One JSON note in theme.css, only once someone reorders or makes a folder: /* gs-order: {"_v":1,"text":{"order":[…],
# "folders":[{"id":"#fa1","name":"Headings"}],"in":{"u-k2l9":"#fa1"}},"colors":{…},"sizes":{…}} */. Not CSS (no rule, no
# variable): pages look the same with or without it, and publishing takes it out. "order" is one flat list of style keys and
# folder ids, kept canonical (each folder's styles right after its id); "in" says which folder a style is in (one level).
# Keys never change on rename, so renaming never moves a style. Styles the list doesn't have yet (new, AI-made, from an older
# builder) follow in today's order; styles that are gone are skipped. The builder sends small operations (order_ops), applied
# to the order as it is NOW, so two people moving different styles both keep their move. A site without the note = today's
# order exactly, and its theme.css gets no new line.
ORDER_RX = re.compile(r"/\*\s*gs-order:\s*(\{.*?\})\s*\*/", re.S)
ORDER_KINDS = ("colors", "text", "sizes")
ORDER_KEY = {"colors": r"--gs-(?!font)(?!s\d)[\w-]{1,40}", "text": "|".join(list(TEXT_SEL) + [CUSTOM_TEXT]), "sizes": SIZE_VAR}
FOLDER_ID = r"#f[a-z0-9]{1,8}"
COLOR_FIRST = ["--gs-bg", "--gs-text", "--gs-brand", "--gs-accent", "--gs-dark"]     # the Style panel's main colours (editor.js MAIN)
ORDER_MAX, FOLDERS_MAX, OPS_MAX = 800, 50, 200


def folder_name(v):
    return re.sub(r"[^\w\s&'()·-]", "", str(v or ""))[:30].strip() or "Folder"


def clean_order(raw):
    """Only what is safe: known kinds, well-formed keys and folder ids, short plain names (never */, : or {)."""
    out = {}
    if not isinstance(raw, dict): return out
    for kind in ORDER_KINDS:
        d = raw.get(kind)
        if not isinstance(d, dict): continue
        fs, seen = [], set()
        for f in d.get("folders") or [] if isinstance(d.get("folders"), list) else []:
            if isinstance(f, dict) and isinstance(f.get("id"), str) and re.fullmatch(FOLDER_ID, f["id"]) and f["id"] not in seen and len(fs) < FOLDERS_MAX:
                seen.add(f["id"]); fs.append({"id": f["id"], "name": folder_name(f.get("name"))})
        order = []
        for x in d.get("order") or [] if isinstance(d.get("order"), list) else []:
            if isinstance(x, str) and x not in order and (x in seen or re.fullmatch(ORDER_KEY[kind], x)) and len(order) < ORDER_MAX: order.append(x)
        inn = {k: v for k, v in (d.get("in") or {}).items() if isinstance(d.get("in"), dict) and k in order and v in seen} if isinstance(d.get("in"), dict) else {}
        if order or fs: out[kind] = {"order": order, "folders": fs, "in": inn}
    return dict(_v=1, **out) if out else {}


def order_default(kind, vars_, text, sizes):
    """Today's order of a kind (what the panel shows when nothing was reordered) and every key that exists now."""
    if kind == "colors":
        cols = [k for k in vars_ if re.fullmatch(ORDER_KEY["colors"], k)]
        roles = [k for k in COLOR_FIRST if k in vars_] + [k for k, _ in ROLES if k in vars_ and k not in COLOR_FIRST]
        num = lambda k: int(re.sub(r"\D", "", k) or 0)
        custom = sorted((k for k in cols if re.fullmatch(CUSTOM_VAR, k)), key=num)
        return roles + custom, set(cols)                 # extra shades (--gs-c…) are listed only once placed
    if kind == "text":
        keys = list(TEXT_SEL) + [k for k in (text or {}) if re.fullmatch(CUSTOM_TEXT, k)]
        return keys, set(keys)
    keys = list(((sizes or {}).get("sizes") or {}).keys()) if sizes else []
    return keys, set(keys)


def _canon(d, default, present):
    """→ {order, folders, in}: folders and present keys in their saved place, the rest after them in today's order, each
    folder's styles right after its id."""
    fids = [f["id"] for f in d.get("folders") or []]
    seq = []
    for x in d.get("order") or []:
        if (x in fids or x in present) and x not in seq: seq.append(x)
    seq += [f for f in fids if f not in seq]
    seq += [k for k in default if k not in seq]
    inn = {k: f for k, f in (d.get("in") or {}).items() if k in seq and f in fids}
    out = []
    for x in seq:
        if x in fids: out.append(x); out += [k for k in seq if inn.get(k) == x]
        elif x not in inn: out.append(x)
    return {"order": out[:ORDER_MAX], "folders": [dict(f) for f in d.get("folders") or []], "in": inn}


def prune_order(order, vars_, text, sizes):
    """The note as it is written: gone styles out, kinds back to today's order dropped (no folders, same order)."""
    order = clean_order(order)
    out = {}
    for kind in ORDER_KINDS:
        if kind not in order: continue
        default, present = order_default(kind, vars_, clean_text(text) if text else {}, clean_sizes(sizes) if sizes else None)
        c = _canon(order[kind], default, present)
        if c["folders"] or c["order"] != default: out[kind] = c
    return dict(_v=1, **out) if out else {}


def apply_order_ops(order, ops, vars_, text, sizes):
    """The builder's moves on the order as it is now. ops: [{k, op: move|fadd|fren|fmove|fdel, key, id, name, folder, before}].
    → the new note ({} = today's order everywhere). Anything unknown or pointing at nothing is skipped / goes to the end."""
    order = clean_order(order); text = clean_text(text) if text else {}; sizes = clean_sizes(sizes) if sizes else None
    work = {}
    for op in (ops or [])[:OPS_MAX] if isinstance(ops, list) else []:
        if not isinstance(op, dict) or op.get("k") not in ORDER_KINDS: continue
        kind = op["k"]
        default, present = order_default(kind, vars_, text, sizes)
        d = work.get(kind) or _canon(order.get(kind) or {}, default, present)
        seq, fids = d["order"], [f["id"] for f in d["folders"]]
        what, before = op.get("op"), op.get("before")
        def put(x, folder):
            if before in seq and before != x: seq.insert(seq.index(before), x)
            elif folder:                                  # the end of that folder
                last = max([i for i, y in enumerate(seq) if d["in"].get(y) == folder] + [seq.index(folder)])
                seq.insert(last + 1, x)
            else: seq.append(x)
        if what == "move" and isinstance(op.get("key"), str) and (op["key"] in present or op["key"] in seq) and op["key"] not in fids:
            k = op["key"]; folder = op.get("folder") if op.get("folder") in fids else None
            if k in seq: seq.remove(k)
            if folder: d["in"][k] = folder
            else: d["in"].pop(k, None)
            put(k, folder)
        elif what == "fadd" and isinstance(op.get("id"), str) and re.fullmatch(FOLDER_ID, op["id"]) and op["id"] not in fids and len(fids) < FOLDERS_MAX:
            d["folders"].append({"id": op["id"], "name": folder_name(op.get("name"))}); put(op["id"], None)
        elif what == "fren" and op.get("id") in fids:
            next(f for f in d["folders"] if f["id"] == op["id"])["name"] = folder_name(op.get("name"))
        elif what == "fmove" and op.get("id") in fids:
            seq.remove(op["id"]); put(op["id"], None)
        elif what == "fdel" and op.get("id") in fids:        # its styles stay, at the folder's place, out of any folder
            seq.remove(op["id"]); d["folders"] = [f for f in d["folders"] if f["id"] != op["id"]]
            d["in"] = {k: v for k, v in d["in"].items() if v != op["id"]}
        else: continue
        work[kind] = _canon(d, default, present)
    merged = {k: v for k, v in order.items() if k in ORDER_KINDS}
    merged.update(work)
    return prune_order(dict(_v=1, **merged), vars_, text, sizes) if merged else {}


def order_view(order, vars_, text, sizes):
    """What the builder and the AI apps read: per kind the top-level list (style keys and folder ids) and each folder with its
    styles in order. Only kinds that were reordered; {} = today's order everywhere."""
    out = {}
    for kind, d in (clean_order(order) or {}).items():
        if kind not in ORDER_KINDS: continue
        default, present = order_default(kind, vars_, clean_text(text) if text else {}, clean_sizes(sizes) if sizes else None)
        c = _canon(d, default, present); fids = {f["id"] for f in c["folders"]}
        out[kind] = {"list": [x for x in c["order"] if x in fids or x not in c["in"]],
                     "folders": [{"id": f["id"], "name": f["name"], "items": [k for k in c["order"] if c["in"].get(k) == f["id"]]} for f in c["folders"]]}
    return out


def strip_order(site):
    """A published copy: the note out of theme.css (the line exactly as write_theme added it), so published CSS never changes
    because of order or folders."""
    f = Path(site) / "theme.css"
    if not f.is_file() or f.is_symlink(): return False
    t = f.read_text(errors="replace"); n = re.sub(r"^/\*\s*gs-order:.*?\*/\n", "", t, count=1, flags=re.M | re.S)
    if n != t: f.write_text(n); return True
    return False


if __name__ == "__main__":
    if len(sys.argv) < 3 or sys.argv[1] not in ("adopt", "check", "show"): sys.exit(__doc__)
    s = Path(sys.argv[2]).resolve()
    if sys.argv[1] == "adopt": print(json.dumps(adopt(s)))
    elif sys.argv[1] == "show": print(json.dumps(show(s), indent=1))
    else:
        pr = check(s); print("\n".join(pr) if pr else "THEME OK"); sys.exit(1 if pr else 0)
