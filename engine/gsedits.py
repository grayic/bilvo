"""gs-edits.css on the server (Bilvo MCP, 2026-11-11): the same file the visual editor writes, read and written
from Python so an outside AI app can change styles without a browser.

The builder keeps every style edit as JSON in a comment of gs-edits.css (/* gs-edits: {...} */, devices in
/* gs-devices: [...] */) and makes the CSS from it. This is a line-for-line port of the browser's makers —
inspector.js css() + hovCss() + hoverStateCss(), motion.js GSFx.css, deco-ui.js DecoUI.css, fontpick.js FontPick.url —
so a file written here is byte-for-byte what the editor would write (tests/test_gsedits_parity.py runs the real JS in
node and compares). Change those JS files → change this file too.

  load(text) → (edits, devices)          render(edits, devices, ital=gsital.on(site)) → text          ok_id(id), css_ok(k, v)
"""
import math, json, re, urllib.parse
from pathlib import Path

DEV_DEF = [{"id": "desktop", "name": "Desktop"}, {"id": "tablet", "name": "Tablet", "max": 1024, "view": 834},
           {"id": "phone", "name": "Phone", "max": 640, "view": 400}]
DEV_MAX = 5
EDITS_RX = re.compile(r"/\*\s*gs-edits:\s*(\{[\s\S]*?\})\s*\*/")
DEVS_RX = re.compile(r"/\*\s*gs-devices:\s*(\[[\s\S]*?\])\s*\*/")
_FONTS = None


def fonts():
    global _FONTS
    if _FONTS is None:
        for f in (Path(__file__).with_name("fonts.json"), Path(__file__).resolve().parent.parent / "gateway" / "static" / "fonts.json"):
            try: _FONTS = json.loads(f.read_text()); break
            except Exception: pass
        else: _FONTS = {}
    return _FONTS


# ---------------------------------------------------------------- JS behaviour helpers
def _is_index(k): return isinstance(k, str) and re.fullmatch(r"0|[1-9]\d*", k) is not None and int(k) < 4294967295


def js_order(o):
    """A dict in the key order a JS object has (integer-like keys first, ascending; then the rest as inserted)."""
    if isinstance(o, dict):
        ks = list(o.keys()); idx = sorted([k for k in ks if _is_index(k)], key=int)
        return {k: js_order(o[k]) for k in idx + [k for k in ks if not _is_index(k)]}
    if isinstance(o, list): return [js_order(x) for x in o]
    return o


def jsn(x):
    """A number as JS prints it in a template string."""
    if isinstance(x, bool): return "true" if x else "false"
    if isinstance(x, int): return str(x)
    if isinstance(x, float):
        if x != x: return "NaN"
        if x.is_integer() and abs(x) < 1e21: return str(int(x))
        r = repr(x)
        if "e" in r:
            m, e = r.split("e"); e = int(e)
            if -7 < e < 21:                       # JS writes these out in full (0.00005, 1e+21 only from 21 digits)
                import decimal
                return format(decimal.Decimal(r), "f")
            return "%se%s%d" % (m, "+" if e > 0 else "-", abs(e))
        return r
    return str(x)


def jss(v):
    """String(v) for what can sit in the edits JSON."""
    if v is None: return "null"
    if isinstance(v, bool): return "true" if v else "false"
    if isinstance(v, (int, float)): return jsn(v)
    if isinstance(v, (dict,)): return "[object Object]"
    if isinstance(v, list): return ",".join("" if x is None else jss(x) for x in v)
    return str(v)


def _js_dumps(o):
    """json.dumps, but numbers written the way JSON.stringify writes them (0.00005, not 5e-05)."""
    E = json.encoder
    fs = lambda x, *a: "null" if x != x or x in (float("inf"), float("-inf")) else jsn(x)
    return "".join(E._make_iterencode({}, None, E.encode_basestring, None, fs, ":", ",", False, False, True)(o, 0))


def stringify(o):
    try: t = json.dumps(o, separators=(",", ":"), ensure_ascii=False, allow_nan=False)
    except ValueError: return _js_dumps(o)
    return _js_dumps(o) if re.search(r"[0-9]e[-+]?[0-9]", t) else t


_NUM = re.compile(r"^\s*([+-]?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?|[+-]?Infinity)")


def pf(v):
    """parseFloat"""
    if isinstance(v, bool) or v is None: return float("nan")
    if isinstance(v, (int, float)): return float(v)
    m = _NUM.match(jss(v))
    if not m: return float("nan")
    t = m.group(1)
    return float("inf") * (-1 if t.startswith("-") else 1) if "Infinity" in t else float(t)


def num(v, d, lo, hi):
    n = pf(v)
    return d if n != n else max(lo, min(hi, n))


def truthy(v): return not (v is None or v is False or v == 0 or v == "" or (isinstance(v, float) and v != v))


def ok_id(i): return isinstance(i, str) and re.fullmatch(r"[a-z0-9_-]{1,40}|v__[a-z0-9-]{1,30}__[a-z0-9_-]{1,40}", i, re.I | re.A) is not None   # (v__…: a component variant's style)


def _balanced(v):
    n = 0
    for ch in jss(v):
        if ch == "(": n += 1
        elif ch == ")":
            n -= 1
            if n < 0: return False
    return n == 0


def _quotes(v): s = jss(v); return len(s.split('"')) % 2 == 1 and len(s.split("'")) % 2 == 1


def css_ok(k, v):
    s = jss(v)
    return (_balanced(v) and _quotes(v) and not re.search(r"[\r\n]|url\(\s*['\"]?\s*(?:[a-z]+:|//)", s, re.I)
            and isinstance(k, str) and re.fullmatch(r"-?-?[a-z][A-Za-z0-9_-]{0,60}", k) is not None
            and not isinstance(v, (dict, list)) and v is not None and re.fullmatch(r"[^;{}<>\\]{0,300}", s) is not None
            and not re.search(r"/\*|\*/|expression\s*\(|javascript:|@import", s, re.I))


# ---------------------------------------------------------------- devices
def dev_clean(raw):
    out, seen = [{"id": "desktop", "name": "Desktop"}], {"desktop"}
    for d in raw if isinstance(raw, list) else []:
        if not isinstance(d, dict) or not re.fullmatch(r"tablet|phone|c[1-9]", str(d.get("id"))) or d["id"] in seen: continue
        mx = pf(d.get("max"))
        if mx != mx: continue
        mx = int(round(mx)) if abs(mx) != float("inf") else mx
        if not (isinstance(mx, int) and 240 <= mx <= 2400): continue
        name = re.sub(r"[<>\"'`\\]", "", jss(d.get("name") or "")).strip()[:24] or "Device"
        x = {"id": d["id"], "name": name, "max": mx}
        vw = pf(d.get("view"))
        if vw == vw and 240 <= vw <= 2400: x["view"] = int(round(vw))
        out.append(x); seen.add(d["id"])
        if len(out) >= DEV_MAX: break
    return out


def small(devs): return sorted([d for d in devs if d["id"] != "desktop"], key=lambda d: -d["max"])


def bp(devs, i):
    d = next((x for x in devs if x["id"] == i), None)
    return "@media (max-width: %dpx)" % d["max"] if d and d.get("max") else ""


# ---------------------------------------------------------------- auto text sizes (G3 phase 2, B14, step 6, 2026-11-22)
# Decisions 1-3 (the owner "Yes, all recommended"): a font size set IN THE BUILDER (a text style, or typed on one text) shrinks
# by itself on smaller devices: 16 + (size - 16) x k, tablet k = .75, phone k = .5, a custom device placed by its width
# between them; 16px and less never shrink. A device's own size always wins. Only when the site has it on:
#   edits["gs-site"]["auto"] = {"text": 1} on, {"text": 0} off (stored, so turning it off sticks); no key = the site's
#   default: on for a site made since step 6 (its record file "autotext", gsautotext.py), off for every older site.
# Off = exactly today's CSS (render(..., auto=False) is the old code path). inspector.js Devices.autoK / autoFor / css() and
# editor.js liveText are the same maths: whole px, rounded as JS Math.round (floor(x + .5), never Python's round()).
AUTO_K = {"desktop": 1, "tablet": 0.75, "phone": 0.5}
AUTO_PX = re.compile(r"([0-9]{1,4}(?:\.[0-9]{1,4})?)(px|rem)")
AUTO_LH = re.compile(r"([0-9]{1,4}(?:\.[0-9]{1,4})?)px")


def site_auto(edits, default=False):
    """Auto text sizes on for this site? The stored switch, else the site's default (gsautotext.default_on)."""
    s0 = edits.get("gs-site") if isinstance(edits, dict) else None
    a = s0.get("auto") if isinstance(s0, dict) else None
    if isinstance(a, dict) and "text" in a: return a["text"] is True or (not isinstance(a["text"], bool) and isinstance(a["text"], (int, float)) and a["text"] == 1)
    return bool(default)


def auto_k(i, devs):
    """How much of the part above 16px a device keeps: desktop 1, tablet .75, phone .5; a custom device (c1…) by its width on
    the line 320px .45 · phone .5 · tablet .75 · 1440px 1 (the site's own Tablet / Phone widths, else 1024 / 640)."""
    if i in AUTO_K: return AUTO_K[i]
    d = next((x for x in devs if x.get("id") == i), None)
    if not d or not d.get("max"): return 1
    tb = next((x["max"] for x in devs if x.get("id") == "tablet" and x.get("max")), 1024)
    ph = next((x["max"] for x in devs if x.get("id") == "phone" and x.get("max")), 640)
    if not ph < tb: tb, ph = 1024, 640
    pts = ([[320, 0.45]] if ph > 320 else []) + [[ph, 0.5], [tb, 0.75], [max(1440, tb + 1), 1]]
    mx = d["max"]
    if mx <= pts[0][0]: return pts[0][1]
    for j in range(1, len(pts)):
        if mx <= pts[j][0]:
            x0, k0 = pts[j - 1]; x1, k1 = pts[j]
            return k0 + (mx - x0) * (k1 - k0) / (x1 - x0)
    return 1


def auto_px(v):
    """A builder size in px (px as it is, rem x 16); anything else (em, %, var(), clamp…) is left alone: None."""
    m = AUTO_PX.fullmatch(v) if isinstance(v, str) else None
    return None if not m else float(m.group(1)) * (16 if m.group(2) == "rem" else 1)


def auto_size(px, ks, kd):
    return int(math.floor(16 + (px - 16) * kd / ks + 0.5))


def chain(i, devs):
    """inspector.js Devices.chain(): a device and the bigger ones it inherits from, nearest first, desktop last."""
    d = next((x for x in devs if x.get("id") == i), None)
    if not d or not d.get("max"): return [i]
    return [i] + [x["id"] for x in reversed(small(devs)) if x["max"] > d["max"]] + ["desktop"]


def auto_layers(layers, d, devs, size="font-size", lh="line-height"):
    """The Auto size (and a px line height from the same place) on device d of one record {device: props}, or None.
    d's own size wins; the size comes from the nearest bigger device that sets one (px / rem, over 16px)."""
    own = layers.get(d) if isinstance(layers.get(d), dict) else {}
    if own.get(size) is not None and own.get(size) != "": return None
    ch = chain(d, devs)[1:]
    for x in ch:
        r = layers.get(x)
        if not isinstance(r, dict) or r.get(size) is None or r.get(size) == "": continue
        px = auto_px(r[size])
        if px is None or not px > 16: return None
        a = auto_size(px, auto_k(x, devs), auto_k(d, devs)); out = {size: "%dpx" % a}
        if own.get(lh) is None or own.get(lh) == "":
            y = next((z for z in ch if isinstance(layers.get(z), dict) and layers[z].get(lh) is not None and layers[z].get(lh) != ""), None)
            m = AUTO_LH.fullmatch(layers[y][lh]) if y == x and isinstance(layers[y][lh], str) else None
            if m: out[lh] = "%dpx" % int(math.floor(float(m.group(1)) * a / px + 0.5))
        return out
    return None


# ---------------------------------------------------------------- reading
def load(text):
    """→ (edits, devices) exactly as the editor reads them (only plain objects survive)."""
    text = text or ""
    devs = [dict(d) for d in DEV_DEF]
    dm = DEVS_RX.search(text)
    if dm:
        try: devs = dev_clean(json.loads(dm.group(1)))
        except Exception: devs = [dict(d) for d in DEV_DEF]
    edits = {}
    m = EDITS_RX.search(text)
    if m:
        raw = js_order(json.loads(m.group(1)))          # a broken file raises: the caller refuses to write over it
        for i, bps in (raw or {}).items():
            if not ok_id(i) or not isinstance(bps, dict): continue
            e = {}
            for b, v in bps.items():
                if isinstance(v, dict) or (re.fullmatch(r"hovSel|hovChild|hovParent", b) and isinstance(v, str)): e[b] = v
            edits[i] = e
    return edits, devs


# ---------------------------------------------------------------- writing (inspector.js css())
KEEP = {"opacity", "filter", "transform"}


VAR_ID = re.compile(r"^v__([a-z0-9-]{1,30})__([a-z0-9_-]{1,40})$", re.I | re.A)


def sel(i, soft=False):
    """inspector.js sel(): the selector of an edit record (components v2, 2026-11-16) — a copy's own style (o-…) is lifted
    over the main's, a component style's record (v__<style>__<layer>) reaches that layer in copies showing that style."""
    m = VAR_ID.match(i)
    if m:
        v, k = m.group(1), m.group(2)
        return ':is([data-gs-variant="%s"] .gse-%s, .gse-%s[data-gs-variant="%s"])' % (v, k, k, v)
    n = (4 if soft else 3) if i.startswith("o-") else (3 if soft else 1)
    return ("." + "gse-" + i) * n


SIDES_ = ("top", "right", "bottom", "left")
DROP_SH = {"margin", "padding", "inset", "gap", "border-radius", "border-width", "border-style", "border-color"}


def covers(s, l):
    """inspector.js covers(): setting s also sets l (margin → margin-top, gap → row-gap, inset → top, border-radius → a corner…)."""
    return l != s and (l.startswith(s + "-") or (s == "inset" and l in SIDES_) or (s == "gap" and l in ("row-gap", "column-gap")) or
                       (s == "border-radius" and bool(re.match(r"^border-(top|bottom)-(left|right)-radius$", l))) or
                       (s in ("border-width", "border-style", "border-color") and bool(re.match(r"^border-(top|right|bottom|left)-%s$" % s[7:], l))))


def short_first(e):
    """inspector.js shortFirst(): a shorthand (margin, padding, border-radius…) before its own longhands, so a later margin-top
    is never undone by an older margin: 0 auto in the same rule (2026-11-16, Orvesta hero space)."""
    ks = [k for k, _ in e]
    sh = lambda k: any(covers(k, x) for x in ks)
    return [x for x in e if sh(x[0])] + [x for x in e if not sh(x[0])]


def lock_h(props):
    """inspector.js lockH(): a ratio-locked element's following height is fit-content, never auto (a row stretched an auto
    height over its aspect-ratio: QA 2026-11-22 B4); locks saved before with height: auto are written the same way."""
    # review 2026-11-22: an existing lock is NOT rewritten (a site nobody touched must look the same after a save or
    # publish); only a lock set from now on uses fit-content (setRatioLock), and locking again moves an old one over
    return props


def _rule(edits, i, props):
    props = lock_h(props)
    fx = (edits.get(i) or {}).get("fx")
    anim = isinstance(fx, dict) and isinstance(fx.get("in"), dict) and truthy(fx["in"].get("type"))
    e = short_first([(k, v) for k, v in js_order(props).items() if css_ok(k, v)])
    imp = [x for x in e if x[0] not in KEEP] if anim else e
    soft = [x for x in e if x[0] in KEEP] if anim else []
    return ((("%s%s { %s }" % (sel(i), BOOST, " ".join("%s: %s !important;" % (k, jss(v)) for k, v in imp))) if imp else "") +
            (("%s%s%s { %s }" % (" " if imp else "", sel(i, True), BOOST, " ".join("%s: %s;" % (k, jss(v)) for k, v in soft))) if soft else ""))


def _used_fonts(edits):
    fams = []
    for bps in edits.values():
        if not isinstance(bps, dict): continue
        for props in bps.values():
            if not isinstance(props, dict): continue
            m = re.match(r'^"([^"]+)"', jss(props.get("font-family") or "") if props.get("font-family") else "")
            if m and m.group(1) in fonts() and m.group(1) not in fams: fams.append(m.group(1))
    return fams


def _weights(f): return [int(c) * 100 for c in ((fonts().get(f) or "s:4").split(":")[1] if ":" in (fonts().get(f) or "s:4") else "4") or "4"]


# fonts.json's optional 3rd part = the weights that have an italic ("s:3457:47", tools/fonts_ital.py). fontpick.js italWeights()
def _italw(f): p = (fonts().get(f) or "").split(":"); return [int(c) * 100 for c in p[2] if c.isdigit()] if len(p) > 2 else []


def _spec(f, ital=False):
    """The Google address part for one family. ital (B19, decision 6: a NEW site, or one whose owner turned italic on — gsital.on)
    adds the real italic letters: ":ital,wght@0,400;0,700;1,400;1,700". Off, or a font without italics: exactly as before."""
    w = [x for x in _weights(f) if 300 <= x <= 800]
    plain = ":wght@" + ";".join(map(str, w)) if len(w) > 1 else (":wght@%d" % w[0] if len(w) == 1 and w[0] != 400 else "")
    iw = [x for x in _italw(f) if 300 <= x <= 800] if ital else []
    if not w or not iw: return plain
    return ":ital,wght@" + ";".join(["0,%d" % x for x in w] + ["1,%d" % x for x in iw])


def font_url(fams, ital=False):
    q = lambda f: urllib.parse.quote(f, safe="-_.!~*'()").replace("%20", "+")
    return "https://fonts.googleapis.com/css2?" + "&".join("family=" + q(f) + _spec(f, ital) for f in fams) + "&display=swap"


def render(edits, devs, ital=False, auto=None):
    """auto: Auto text sizes (None = the stored switch only; a server save passes gsautotext.on(site, edits))."""
    edits = js_order(edits); sm = small(devs)
    if auto is None: auto = site_auto(edits)
    out = {"desktop": []}
    for d in sm: out[d["id"]] = []
    for i, bps in edits.items():
        if not ok_id(i) or not isinstance(bps, dict): continue
        if not auto:
            for b, props in bps.items():
                if b in out and isinstance(props, dict) and len(props) and not i.startswith("hg-"): out[b].append(_rule(edits, i, props))
            continue
        au = {} if i.startswith("hg-") else {d["id"]: a for d in sm for a in [auto_layers(bps, d["id"], devs)] if a}
        done = set()
        for b, props in bps.items():
            if b in out and isinstance(props, dict) and not i.startswith("hg-"):
                if b in au: props = dict(au[b], **props); done.add(b)
                if len(props): out[b].append(_rule(edits, i, props))
        for d in sm:
            if d["id"] in au and d["id"] not in done: out[d["id"]].append(_rule(edits, i, au[d["id"]]))
    fams = _used_fonts(edits)
    s = (('@import url("%s");\n' % font_url(fams, ital)) if fams else "")
    s += "/* Bilvo builder edits — made by the visual editor (per device). Edit in the builder, not by hand. */\n"
    if stringify(devs) != stringify(DEV_DEF): s += "/* gs-devices: %s */\n" % stringify(devs).replace("*/", "*\\/")
    s += "/* gs-edits: %s */\n" % stringify(edits).replace("*/", "*\\/") + "\n".join(out["desktop"])
    s += "".join(("\n%s {\n%s\n}" % (bp(devs, d["id"]), "\n".join(out[d["id"]]))) if out[d["id"]] else "" for d in sm) + "\n"
    s += HIDE_CSS
    return s + fx_css(edits) + hov_css(edits) + hover_state_css(edits) + deco_css(edits, devs)


# ---------------------------------------------------------------- hover (inspector.js hovDecl / hovCss / hoverStateCss)
HOV_COLOR = re.compile(r"^(var\(--[\w-]{1,60}\)|#[0-9a-f]{3,8}|transparent)$", re.I)
# every builder rule is lifted by two never-matching ids so a site's own "!important" rules can't beat an edit (inspector.js BOOST)
BOOST = ":not(#gs-e):not(#gs-e)"
# a layer one component copy hides (components v2): gone on that copy, whatever the site's CSS says
HIDE_CSS = "[data-gs-hide] { display: none !important; }\n"
HOV_SEL = re.compile(r"^[\w.\- >]{1,160}$")


def _hov_decl(h):
    d = []
    if HOV_COLOR.match(jss(h.get("bg") or "")): d.append("background-color: %s !important;" % h["bg"])
    if HOV_COLOR.match(jss(h.get("color") or "")): d.append("color: %s !important;" % h["color"])
    if HOV_COLOR.match(jss(h.get("border") or "")): d.append("border-color: %s !important;" % h["border"])
    if h.get("ul") == "under": d.append("text-decoration: underline !important; text-underline-offset: .22em;")
    if h.get("ul") == "line": d.append("background-size: 100% 1.5px !important;")
    if h.get("mo") == "lift": d.append("translate: 0 -2px !important;")
    if h.get("mo") == "grow": d.append("scale: 1.04 !important;")
    if h.get("mo") == "glow": d.append("box-shadow: 0 10px 28px rgba(0,0,0,.18) !important;")
    return " ".join(d)


TRANS = ["background-color", "color", "border-color", "box-shadow", "transform", "translate", "scale", "opacity", "background-size", "text-decoration-color"]
LINE = "background-image: linear-gradient(currentColor, currentColor); background-repeat: no-repeat; background-position: 0 100%; background-size: 0% 1.5px;"


def hov_css(edits):
    out = []
    for i, e in edits.items():
        h = e.get("hov") if isinstance(e, dict) else None
        if not truthy(h) or not ok_id(i): continue
        sel = ((h.get("sel") if HOV_SEL.match(jss(h.get("sel") or "")) else "") if truthy(h.get("all")) else ".gse-" + i + BOOST)
        if not sel: continue
        decl = _hov_decl(h)
        if not decl: continue
        T = {"fast": 140, "slow": 450}.get(h.get("sp") if isinstance(h.get("sp"), str) else None) or 250
        tr = ", ".join("%s %dms cubic-bezier(.2,.7,.2,1)" % (x, T) for x in TRANS)
        out.append("html:not([data-gs-ed-on]) :is(%s) { transition: %s !important; }" % (sel, tr))
        if h.get("ul") == "line": out.append(":is(%s) { %s }" % (sel, LINE))
        out.append("@media (hover: hover) and (pointer: fine) { html:not([data-gs-ed-on]) :is(%s):is(:hover, :focus-visible) { %s } }" % (sel, decl))
        out.append("html[data-gs-ed-on] :is(%s)[data-gs-ed-hp] { %s }" % (sel, decl))
    return "\n/* hover styles (builder) */\n%s\n" % "\n".join(out) if out else ""


NO_HOVER = re.compile(r"^(display|position|visibility|float|flex-direction|flex-wrap|grid-template-columns|order|content)$")


def hover_state_css(edits):
    out = []
    for i, e in edits.items():
        props = e.get("hover") if isinstance(e, dict) else None
        if not isinstance(props, dict) or not ok_id(i) or not len(props): continue
        if i.startswith("hg-"): sel = (":where(%s)" % e.get("hovSel")) if HOV_SEL.match(jss(e.get("hovSel") or "")) else ""
        else: sel = ".gse-%s.gse-%s.gse-%s%s" % (i, i, i, BOOST)
        if not sel: continue
        par = ""
        if i.startswith("hg-") and truthy(e.get("hovChild")):
            if not HOV_SEL.match(jss(e["hovChild"])): continue
            par = sel; sel = ":where(%s)" % e["hovChild"]
        elif not i.startswith("hg-") and truthy(e.get("hovParent")):
            if not re.fullmatch(r"\.gse-[a-z0-9_-]{1,40}", jss(e["hovParent"]), re.I | re.A): continue
            par = e["hovParent"]
        css = [(k, v) for k, v in js_order(props).items() if css_ok(k, v) and not k.startswith("--") and not NO_HOVER.match(k)]
        ul, mo = props.get("--gs-ul"), props.get("--gs-mo")
        T = {"fast": 140, "slow": 450}.get(props.get("--gs-sp") if isinstance(props.get("--gs-sp"), str) else None) or 250
        if ul == "under": css += [("text-decoration-line", "underline"), ("text-underline-offset", ".22em")]
        if ul == "line": css.append(("background-size", "100% 1.5px"))
        if mo == "lift": css.append(("translate", "0 -2px"))
        if mo == "grow": css.append(("scale", "1.04"))
        if mo == "glow": css.append(("box-shadow", "0 10px 28px rgba(0,0,0,.18)"))
        if not css: continue
        decl = " ".join("%s: %s !important;" % (k, jss(v)) for k, v in css)
        tp = []
        for k in [k for k, _ in css] + ["background-color", "color", "border-color", "box-shadow", "translate", "scale", "transform", "opacity"]:
            if k not in tp: tp.append(k)
        trs = ", ".join("%s %dms cubic-bezier(.2,.7,.2,1)" % (k, T) for k in tp)
        if par:
            out.append("html:not([data-gs-ed-on]) :is(%s) :is(%s) { transition: %s; }" % (par, sel, trs))
            if ul == "line": out.append(":is(%s) :is(%s) { %s }" % (par, sel, LINE))
            out.append("@media (hover: hover) and (pointer: fine) { html:not([data-gs-ed-on]) :is(%s):is(:hover, :focus-visible) :is(%s) { %s } }" % (par, sel, decl))
            out.append("html[data-gs-ed-on] :is(%s)[data-gs-ed-hp] :is(%s) { %s }" % (par, sel, decl))
            continue
        out.append("html:not([data-gs-ed-on]) :is(%s) { transition: %s; }" % (sel, trs))
        if ul == "line": out.append(":is(%s) { %s }" % (sel, LINE))
        out.append("@media (hover: hover) and (pointer: fine) { html:not([data-gs-ed-on]) :is(%s):is(:hover, :focus-visible) { %s } }" % (sel, decl))
        out.append("html[data-gs-ed-on] :is(%s)[data-gs-ed-hp] { %s }" % (sel, decl))
    return "\n/* hover state (builder: Regular / Hover) */\n%s\n" % "\n".join(out) if out else ""


# ---------------------------------------------------------------- effects (motion.js GSFx.css)
EASE = {"smooth": "cubic-bezier(.22,1,.36,1)", "snappy": "cubic-bezier(.2,.9,.1,1)", "gentle": "cubic-bezier(.65,0,.35,1)",
        "bouncy": "cubic-bezier(.34,1.56,.64,1)", "linear": "linear",
        "spring": "linear(0, 0.009, 0.035 2.1%, 0.141, 0.281 6.7%, 0.723 12.9%, 0.938 16.7%, 1.017, 1.077, 1.121, 1.149 24.3%, 1.159, 1.163, 1.161, 1.154 29.9%, 1.129 32.8%, 1.051 39.6%, 1.017 43.1%, 0.991, 0.977 51%, 0.974 53.8%, 0.975 57.1%, 0.997 69.8%, 1.003 76.9%, 1.004 83.8%, 1)"}
APPEAR_DIR = {"up": (0, 1), "down": (0, -1), "left": (1, 0), "right": (-1, 0)}
APPEAR = {"fade", "up", "down", "left", "right", "zoom", "blur", "zoomout", "reveal", "curtain", "flip", "pop"}
ORDER = {"rtl": "o-rtl", "mid": "o-mid", "rnd": "o-rnd"}
SHADOW = {"soft": "0 12px 30px -8px rgba(0,0,0,.22)", "strong": "0 22px 50px -12px rgba(0,0,0,.35)"}


def ease(k): return EASE[k] if isinstance(k, str) and k in EASE else EASE["smooth"]


# colour changes + text animation (motion.js col / COLS / colDecl / TEXT / txFrom, QA 2026-11-14 #7)
COLS = [("bg", "background-color"), ("fg", "color"), ("bd", "border-color")]
TEXT = {"fade", "rise", "blur", "dim", "pop", "fill"}      # fill: letters turn from one plain colour into their own (2026-11-20)
TX_FROM = {"fade": [("opacity", "0")], "rise": [("opacity", "0"), ("transform", "translateY(.55em)")], "blur": [("opacity", "0"), ("filter", "blur(8px)")],
           "dim": [("opacity", "0.15")], "pop": [("opacity", "0"), ("transform", "scale(.5)")]}
TXCSS = (".gs-u { display: inline-block; } .gs-w { display: inline-block; white-space: nowrap; }\n"
         ".gs-sr { position: absolute !important; width: 1px !important; height: 1px !important; padding: 0 !important; margin: -1px !important; overflow: hidden !important; clip: rect(0 0 0 0) !important; white-space: nowrap !important; border: 0 !important; }\n"
         ".gs-tx-end .gs-u { animation: none !important; }\n@media (prefers-reduced-motion: reduce) { .gs-u { animation: none !important; } }\n")


def col(v):
    t = jss(v) if truthy(v) else ""
    return t if re.fullmatch(r"#[0-9a-fA-F]{3,8}", t) else ""


# When the page is scrolled (motion.js stCol / stuckOn / stFill): fx.stuck = {bg, o, blur, bd, sh}
STSH = {"soft": "0 8px 24px -12px rgba(0,0,0,.18)", "strong": "0 14px 34px -14px rgba(0,0,0,.3)"}


def st_col(v):
    t = jss(v) if truthy(v) else ""
    return t if re.fullmatch(r"#[0-9a-fA-F]{3,8}", t) or re.fullmatch(r"var\(--[a-zA-Z0-9_-]{1,40}\)", t) else ""


def st_var(v): return v if isinstance(v, str) and re.fullmatch(r"[a-z0-9-]{1,30}", v, re.I | re.A) else ""


def st_pd(x): return x.get("pd") is not None and x.get("pd") != "" and pf(x.get("pd")) == pf(x.get("pd"))


def st_at(x): return int(math.floor(num(x.get("at"), 8, 0, 5000) + 0.5))


def stuck_on(x):
    return isinstance(x, dict) and (bool(st_col(x.get("bg"))) or num(x.get("blur"), 0, 0, 60) > 0 or bool(st_col(x.get("bd"))) or (isinstance(x.get("sh"), str) and x.get("sh") in STSH) or
                                    num(x.get("op"), 100, 0, 100) < 100 or num(x.get("x"), 0, -400, 400) != 0 or num(x.get("y"), 0, -400, 400) != 0 or num(x.get("s"), 100, 50, 200) != 100 or
                                    st_pd(x) or bool(st_var(x.get("v"))))


def st_fill(x):
    c = st_col(x.get("bg"))
    if not c: return ""
    o = num(x.get("o"), 100, 0, 100)
    if o >= 100 or not re.fullmatch(r"#[0-9a-fA-F]{6}", c): return c
    return c + "%02x" % int(math.floor(o / 100 * 255 + 0.5))


def col_decl(o, imp=False):
    return " ".join("%s: %s%s;" % (p, col(o.get(k)), " !important" if imp else "") for k, p in COLS if isinstance(o, dict) and col(o.get(k)))


def has_col(o): return isinstance(o, dict) and any(col(o.get(k)) for k, _ in COLS)


def is_tx(t): return isinstance(t, dict) and isinstance(t.get("type"), str) and t.get("type") in TEXT


def tx_from(t):
    if t.get("type") == "fill": return [("-webkit-text-fill-color", col(t.get("fg")) or "#ffffff")]
    r = list(TX_FROM.get(t.get("type"), [("opacity", "0")]))
    if col(t.get("fg")): r.append(("color", col(t.get("fg"))))
    return r


def scroll_on(sc):
    return isinstance(sc, dict) and (truthy(num(sc.get("speed"), 0, -1e9, 1e9)) or num(sc.get("o"), 100, 0, 100) != 100 or num(sc.get("s"), 100, 20, 300) != 100
                                     or truthy(num(sc.get("r"), 0, -360, 360)) or has_col(sc) or path_on(sc.get("path")))


# scroll path (motion.js pathLooks / pathKf / pathRange): start, middle and end looks + where the scroll trip starts and ends
PATH_KEYS = [("x", -3000, 3000), ("y", -3000, 3000), ("s", 0, 800), ("r", -720, 720), ("b", 0, 100), ("o", 0, 100)]
RANGE = {"enter": "cover 0%", "in": "entry 100%", "mid": "cover 50%", "leave": "cover 100%"}


def path_on(p):
    return isinstance(p, dict) and any(isinstance(p.get(k), dict) and any(has_n(p[k], q) for q, _, _ in PATH_KEYS) for k in ("a", "m", "z"))


def path_kf(p):
    if not path_on(p): return ""
    used = [q for q, _, _ in PATH_KEYS if any(isinstance(p.get(k), dict) and has_n(p[k], q) for k in ("a", "m", "z"))]
    lim = {q: (lo, hi) for q, lo, hi in PATH_KEYS}

    def look(o):
        o = o if isinstance(o, dict) else {}
        v = lambda q, d: num(o.get(q), d, lim[q][0], lim[q][1])
        r = []
        if "x" in used or "y" in used: r.append(("translate", "%spx %spx" % (jsn(v("x", 0)), jsn(v("y", 0)))))
        if "s" in used: r.append(("scale", jsn(v("s", 100) / 100)))
        if "r" in used: r.append(("rotate", "%sdeg" % jsn(v("r", 0))))
        if "b" in used: r.append(("filter", "blur(%spx)" % jsn(v("b", 0))))
        if "o" in used: r.append(("opacity", jsn(v("o", 100) / 100)))
        return " ".join("%s: %s;" % kv for kv in r)
    return " ".join("%s { %s }" % (at, look(p.get(k))) for at, k in (("0%", "a"), ("50%", "m"), ("100%", "z")))


def path_range(rg):
    rg = rg if isinstance(rg, dict) else {}
    g = lambda k, d: RANGE[rg.get(k)] if isinstance(rg.get(k), str) and rg.get(k) in RANGE else RANGE[d]
    return "%s %s" % (g("s", "enter"), g("e", "leave"))


def r3(x):
    """Math.round(x * 1000) / 1000"""
    return math.floor(x * 1000 + 0.5) / 1000


def has_n(o, k): return isinstance(o, dict) and o.get(k) is not None and o.get(k) != "" and pf(o.get(k)) == pf(o.get(k))


def from_state(a, soft=False):
    """motion.js fromState: strength (str %) scales every amount, soft halves it (Phones: Softer); from = exact start look."""
    t = a.get("type") if isinstance(a.get("type"), str) and a.get("type") in APPEAR else "fade"; ty = a.get("type")
    k = num(a.get("str"), 100, 0, 300) / 100 * (0.5 if soft else 1); one = k == 1
    d = num(a.get("dist"), 32, 0, 400) if one else r3(num(a.get("dist"), 32, 0, 400) * k); parts = []
    if t in APPEAR_DIR: parts.append("translate3d(%spx,%spx,0)" % (jsn(APPEAR_DIR[t][0] * d), jsn(APPEAR_DIR[t][1] * d)))
    if ty == "zoom": parts.append("scale(%s)" % jsn(num(a.get("scale"), 90, 20, 150) / 100 if one else r3(1 - (1 - num(a.get("scale"), 90, 20, 150) / 100) * k)))
    if ty == "zoomout": parts.append("scale(%s)" % jsn(r3(1 + (num(a.get("scale"), 112, 100, 300) / 100 - 1) * k)))
    if ty == "reveal": parts.append("translate3d(0,%spx,0)" % jsn(r3(24 * k)))
    if ty == "flip": parts.append("perspective(800px) rotateX(%sdeg)" % jsn(r3(70 * k)))
    if ty == "pop": parts.append("scale(%s)" % jsn(r3(1 - 0.4 * k)))
    blur = (num(a.get("blur"), 12, 0, 40) if one else r3(num(a.get("blur"), 12, 0, 40) * k)) if ty == "blur" else 0
    o = {} if ty in ("reveal", "curtain") else {"opacity": 0}
    if parts: o["transform"] = " ".join(parts)
    if truthy(blur): o["filter"] = "blur(%spx)" % jsn(blur)
    if ty == "reveal": o["clip-path"] = "inset(100% 0 0 0)"
    if ty == "curtain": o["clip-path"] = "inset(0 100% 0 0)"
    cf = a.get("from") if isinstance(a.get("from"), dict) else None
    if cf:
        m = 0.5 if soft else 1
        if has_n(cf, "o"): o["opacity"] = num(cf.get("o"), 0, 0, 100) / 100
        if any(has_n(cf, x) for x in ("x", "y", "s", "r")):
            tt = []
            if has_n(cf, "x") or has_n(cf, "y"): tt.append("translate3d(%spx,%spx,0)" % (jsn(r3(num(cf.get("x"), 0, -2000, 2000) * m)), jsn(r3(num(cf.get("y"), 0, -2000, 2000) * m))))
            if has_n(cf, "s"): tt.append("scale(%s)" % jsn(r3(1 + (num(cf.get("s"), 100, 0, 500) / 100 - 1) * m)))
            if has_n(cf, "r"): tt.append("rotate(%sdeg)" % jsn(r3(num(cf.get("r"), 0, -720, 720) * m)))
            o["transform"] = " ".join(tt)
        if has_n(cf, "b"):
            b = r3(num(cf.get("b"), 0, 0, 100) * m)
            if truthy(b): o["filter"] = "blur(%spx)" % jsn(b)
            else: o.pop("filter", None)
    for k, p in COLS:
        if col(a.get(k)): o[p] = col(a.get(k))
    return o


SCENES = {"fly", "side", "zoom", "stack"}
MOUSE = {"tilt", "magnet", "drift"}


def mouse_on(m): return isinstance(m, dict) and isinstance(m.get("type"), str) and m.get("type") in MOUSE


def scene_on(c): return isinstance(c, dict) and truthy(c.get("items")) and isinstance(c.get("type"), str) and c.get("type") in SCENES and re.fullmatch(r"[a-z0-9_-]{1,40}", jss(c.get("items")) if c.get("items") is not None else "", re.I | re.A) is not None


def _bal(v):
    n = 0
    for ch in v:
        if ch == "(": n += 1
        elif ch == ")":
            n -= 1
            if n < 0: return False
    return n == 0


def in_ease(a): return ease(a.get("ease") if truthy(a.get("ease")) else ("spring" if a.get("type") == "pop" else "smooth"))


# the whole site (motion.js siteMotion / withFeel / pageTrans): edits["gs-site"]["motion"] = {feel, pt}
FEEL = {"calm": ("gentle", 1.35, 0.7), "smooth": ("smooth", 1, 1), "lively": ("spring", 0.85, 1.15), "bold": ("snappy", 0.75, 1.4)}
PAGET = {"fade": ("to { opacity: 0; }", "from { opacity: 0; }"), "slide": ("to { opacity: 0; translate: 0 -24px; }", "from { opacity: 0; translate: 0 32px; }"),
         "curtain": ("to { opacity: 1; }", "from { clip-path: inset(100% 0 0 0); }"), "zoom": ("to { opacity: 0; scale: 0.96; }", "from { opacity: 0; scale: 1.04; }")}


def site_motion(edits):
    s0 = edits.get("gs-site") if isinstance(edits, dict) else None
    return s0["motion"] if isinstance(s0, dict) and isinstance(s0.get("motion"), dict) else {}


def with_feel(fx, feel):
    e, d, k = FEEL[feel]; o = json.loads(json.dumps(fx))
    a = o.get("in")
    if isinstance(a, dict) and truthy(a.get("type")):
        if not has_n(a, "dur"): a["dur"] = r3(700 * d)
        if not truthy(a.get("ease")) and a.get("type") != "pop": a["ease"] = e
        if not has_n(a, "str"): a["str"] = r3(100 * k)
    t = o.get("text")
    if is_tx(t):
        if not has_n(t, "dur"): t["dur"] = r3(600 * d)
        if not truthy(t.get("ease")): t["ease"] = e
    h, p = o.get("hover"), o.get("press")
    if (isinstance(h, dict) and truthy(h.get("on"))) or (isinstance(p, dict) and truthy(p.get("on"))):
        tr = o["tr"] = o["tr"] if isinstance(o.get("tr"), dict) else {}
        if not has_n(tr, "dur"): tr["dur"] = r3(250 * d)
        if not truthy(tr.get("ease")): tr["ease"] = e
    return o


def page_trans(pt):
    if not isinstance(pt, str) or pt not in PAGET: return ""
    a, b = PAGET[pt]
    return ("\n/* page change (builder: Motion panel) */\n@media (prefers-reduced-motion: no-preference) { @view-transition { navigation: auto; } "
            "::view-transition-old(root) { animation: gsvt-out 0.35s cubic-bezier(.65,0,.35,1) both; } ::view-transition-new(root) { animation: gsvt-in 0.5s cubic-bezier(.22,1,.36,1) both; } "
            "@keyframes gsvt-out { %s } @keyframes gsvt-in { %s } }\n" % (a, b))


def fx_css(edits):
    out = []; sm = site_motion(edits)
    feel = sm.get("feel") if isinstance(sm.get("feel"), str) and sm.get("feel") in FEEL and sm.get("feel") != "smooth" else ""
    for i, e in edits.items():
        fx = e.get("fx") if isinstance(e, dict) else None
        if not truthy(fx) or not re.fullmatch(r"[a-z0-9_-]{1,40}", i, re.I | re.A) or not isinstance(fx, dict): continue
        if feel: fx = with_feel(fx, feel)
        sel = ".gse-" + i + BOOST; A = []; start = len(out)
        a = fx.get("in")
        if isinstance(a, dict) and truthy(a.get("type")):
            f = from_state(a); kf = "gsfx-" + i; D = num(a.get("dur"), 700, 50, 4000); L = num(a.get("delay"), 0, 0, 4000)
            out.append("@keyframes %s { from { %s } }" % (kf, " ".join("%s: %s;" % (k, jss(v)) for k, v in f.items())))
            if fx.get("phone") == "soft":
                out.append("@media (max-width: 640px) { @keyframes %s { from { %s } } }" % (kf, " ".join("%s: %s;" % (k, jss(v)) for k, v in from_state(a, True).items())))
            if truthy(a.get("stagger")):
                S = num(a.get("gap"), 80, 0, 1000)
                out.append(':where(.gs-fx %s[data-gs-fx~="stagger"]:not(.gs-in)) > * { opacity: 0 !important; }' % sel)
                out.append(':where(.gs-fx %s[data-gs-fx~="stagger"].gs-in) > * { animation: %s %sms %s calc(%sms + var(--gs-i, 0) * %sms) backwards; }'
                           % (sel, kf, jsn(D), in_ease(a), jsn(L), jsn(S)))
            else:
                out.append('.gs-fx %s[data-gs-fx~="in"]:not(.gs-in) { opacity: 0 !important; }' % sel)
                A.append({"when": "in", "v": "%s %sms %s %sms backwards" % (kf, jsn(D), in_ease(a), jsn(L)), "tl": "auto"})
        lp = fx.get("loop"); sc = fx.get("scroll")
        if isinstance(lp, dict) and truthy(lp.get("type")) and not (lp.get("type") == "float" and isinstance(sc, dict) and truthy(sc.get("speed"))):
            kf = "gsfx-l-" + i; D = num(lp.get("dur"), 8000 if lp.get("type") == "spin" else 3000, 300, 60000); amt = num(lp.get("amt"), 0, 0, 100)
            k = {"float": "0%%,100%% { translate: 0 0; } 50%% { translate: 0 -%spx; }" % jsn(amt or 8),
                 "pulse": "0%%,100%% { scale: 1; } 50%% { scale: %s; }" % jsn(1 + (amt or 4) / 100),
                 "spin": "to { rotate: 360deg; }",
                 "wiggle": "0%%,100%% { rotate: 0deg; } 25%% { rotate: -%sdeg; } 75%% { rotate: %sdeg; }" % (jsn(amt or 3), jsn(amt or 3))}.get(lp.get("type") if isinstance(lp.get("type"), str) else "")
            if k:
                out.append("@keyframes %s { %s }" % (kf, k))
                A.append({"v": "%s %sms %s infinite" % (kf, jsn(D), "linear" if lp.get("type") == "spin" else "ease-in-out"), "tl": "auto"})
        if isinstance(lp, dict) and truthy(lp.get("type")) and has_col(lp):
            D = num(lp.get("dur"), 8000 if lp.get("type") == "spin" else 3000, 300, 60000)
            out.append("@keyframes gsfx-lc-%s { to { %s } }" % (i, col_decl(lp)))
            A.append({"v": "gsfx-lc-%s %sms ease-in-out infinite alternate" % (i, jsn(D)), "tl": "auto"})
        sp = num(sc.get("speed"), 0, -100, 100) if isinstance(sc, dict) else 0
        if truthy(sp):
            out.append("@keyframes gsfx-p-%s { from { translate: 0 %spx; } to { translate: 0 %spx; } }" % (i, jsn(sp * 1.5), jsn(-sp * 1.5)))
            A.append({"v": "gsfx-p-%s linear both" % i, "tl": "view()", "scroll": 1})
        scd = sc if isinstance(sc, dict) else {}
        so, ss, sr = num(scd.get("o"), 100, 0, 100), num(scd.get("s"), 100, 20, 300), num(scd.get("r"), 0, -360, 360)
        if so != 100 or ss != 100 or truthy(sr) or has_col(scd):
            fr = " ".join([("opacity: %s;" % jsn(so / 100)) if so != 100 else "", ("scale: %s;" % jsn(ss / 100)) if ss != 100 else "", ("rotate: %sdeg;" % jsn(sr)) if truthy(sr) else ""]).strip()
            out.append("@keyframes gsfx-sc-%s { %s%s}" % (i, ("from { %s } " % fr) if fr else "", ("to { %s } " % col_decl(scd)) if has_col(scd) else ""))
            A.append({"v": "gsfx-sc-%s linear both" % i, "tl": "view()", "scroll": 1, "rg": "entry 0% entry 100%"})
        pk = path_kf(scd.get("path"))
        if pk:
            out.append("@keyframes gsfx-sp-%s { %s }" % (i, pk))
            A.append({"v": "gsfx-sp-%s linear both" % i, "tl": "view()", "scroll": 1, "rg": path_range(scd.get("rg"))})
        if A:
            lst = lambda xs: {"a": ", ".join(x["v"] for x in xs), "t": ", ".join(x["tl"] for x in xs)}
            base = [x for x in A if x.get("when") != "in"]; allx = A
            plain = lambda xs: [x for x in xs if not x.get("scroll")]
            if plain(base): out.append("%s { animation: %s; }" % (sel, lst(plain(base))["a"]))
            if any(x.get("when") == "in" for x in allx): out.append('.gs-fx %s[data-gs-fx~="in"].gs-in { animation: %s; }' % (sel, lst(plain(allx))["a"]))
            if any(x.get("scroll") for x in A):
                b, c = lst(base), lst(allx); rg = any(x.get("rg") for x in A)
                R = lambda xs: (" animation-range: %s;" % ", ".join(x.get("rg") or "normal" for x in xs)) if rg else ""
                tail = (' .gs-fx %s[data-gs-fx~="in"].gs-in { animation: %s; animation-timeline: %s;%s }' % (sel, c["a"], c["t"], R(allx))) if any(x.get("when") == "in" for x in allx) else ""
                out.append("@supports (animation-timeline: view()) { %s { animation: %s; animation-timeline: %s;%s }%s }" % (sel, b["a"], b["t"], R(base), tail))
        h, p = fx.get("hover"), fx.get("press")
        h = h if isinstance(h, dict) else (h if truthy(h) else None); p = p if isinstance(p, dict) else (p if truthy(p) else None)
        if isinstance(h, dict) and truthy(h.get("on")) and truthy(h.get("off")):
            b = h.get("base") if isinstance(h.get("base"), dict) else {}
            v = lambda x: jss(x) if re.fullmatch(r"[-\w\s.,()%]{1,160}", jss(x or ""), re.A) and _bal(jss(x or "")) else "none"
            out.append("@media (hover: hover) and (pointer: fine) { html:not([data-gs-ed-on]) %s:hover { transform: %s !important; translate: %s !important; scale: %s !important; rotate: %s !important; } }"
                       % (sel, v(b.get("transform")), v(b.get("translate")), v(b.get("scale")), v(b.get("rotate"))))
        if (isinstance(h, dict) and truthy(h.get("on"))) or (isinstance(p, dict) and truthy(p.get("on"))):
            tr = fx.get("tr") if isinstance(fx.get("tr"), dict) else {}
            D = num(tr.get("dur"), 250, 0, 3000); Ez = ease(tr.get("ease") or "smooth"); L = num(tr.get("delay"), 0, 0, 3000)
            props = ["transform", "scale", "opacity", "box-shadow", "translate", "background-color", "color", "border-color", "filter", "backdrop-filter"]
            if mouse_on(fx.get("mouse")): props.append("rotate")
            out.append("html:not([data-gs-ed-on]) %s { transition: %s !important; }" % (sel, ", ".join("%s %sms %s %sms" % (x, jsn(D), Ez, jsn(L)) for x in props)))
            if isinstance(h, dict) and truthy(h.get("on")) and not truthy(h.get("off")):
                t = []
                if truthy(num(h.get("y"), 0, -200, 200)) or truthy(num(h.get("x"), 0, -200, 200)):
                    t.append("translate3d(%spx,%spx,0)" % (jsn(num(h.get("x"), 0, -200, 200)), jsn(num(h.get("y"), 0, -200, 200))))
                if num(h.get("s"), 100, 20, 300) != 100: t.append("scale(%s)" % jsn(num(h.get("s"), 100, 20, 300) / 100))
                if truthy(num(h.get("r"), 0, -360, 360)): t.append("rotate(%sdeg)" % jsn(num(h.get("r"), 0, -360, 360)))
                decl = " ".join([("transform: %s;" % " ".join(t)) if t else "",
                                 ("opacity: %s !important;" % jsn(num(h.get("o"), 100, 0, 100) / 100)) if num(h.get("o"), 100, 0, 100) != 100 else "",
                                 ("box-shadow: %s !important;" % SHADOW[h["sh"]]) if isinstance(h.get("sh"), str) and h.get("sh") in SHADOW else "", col_decl(h, True)]).strip()
                if decl: out.append("@media (hover: hover) and (pointer: fine) { html:not([data-gs-ed-on]) %s:hover { %s } }" % (sel, decl))
            if isinstance(p, dict) and truthy(p.get("on")) and (num(p.get("s"), 97, 20, 300) != 100 or has_col(p)):
                ps = num(p.get("s"), 97, 20, 300)
                out.append("html:not([data-gs-ed-on]) %s:active { %s }" % (sel, " ".join([("scale: %s !important;" % jsn(ps / 100)) if ps != 100 else "", col_decl(p, True)]).strip()))
        tx = fx.get("text")
        if is_tx(tx):
            kf = "gsfx-t-" + i
            out.append("@keyframes %s { from { %s } }" % (kf, " ".join("%s: %s;" % kv for kv in tx_from(tx))))
            if tx.get("on") == "scroll":
                out.append('@supports (animation-timeline: view()) { %s[data-gs-fx~="tx"] { view-timeline: --gst-%s block; } %s[data-gs-fx~="tx"] .gs-u { animation: %s linear both; animation-timeline: --gst-%s; animation-range: cover calc(10%% + var(--gs-i, 0) / var(--gs-n, 1) * 40%%) cover calc(22%% + var(--gs-i, 0) / var(--gs-n, 1) * 40%%); } }'
                           % (sel, i, sel, kf, i))
            else:
                D = num(tx.get("dur"), 600, 50, 4000); L = num(tx.get("delay"), 0, 0, 4000); G = num(tx.get("gap"), 30 if tx.get("by") == "letter" else 160 if tx.get("by") == "line" else 70, 0, 1000)
                out.append('.gs-fx %s[data-gs-fx~="txin"]:not(.gs-in) { opacity: 0 !important; }' % sel)
                out.append('.gs-fx %s[data-gs-fx~="txin"].gs-in .gs-u { animation: %s %sms %s calc(%sms + var(--gs-i, 0) * %sms) backwards; }' % (sel, kf, jsn(D), ease(tx.get("ease")), jsn(L), jsn(G)))
        mo = fx.get("mouse")
        if mouse_on(mo):
            k = num(mo.get("amt"), 100, 0, 300) / 100; hh = "html:not([data-gs-ed-on]) " + sel; M = "@media (hover: hover) and (pointer: fine) and (prefers-reduced-motion: no-preference)"
            if mo.get("type") == "tilt":
                out.append("%s { %s { rotate: calc(var(--gs-my, 0) * -1) var(--gs-mx, 0) 0 calc(var(--gs-mm, 0) * %sdeg); transition: rotate 0.3s cubic-bezier(.22,1,.36,1); } html:not([data-gs-ed-on]) :has(> %s):not(html, body, header, nav, :has(header, nav, dialog, [popover], [data-gs-menu])) { perspective: 900px; } }" % (M, hh, jsn(r3(10 * k)), sel))
            if mo.get("type") == "magnet":
                out.append("%s { %s { translate: calc(var(--gs-mx, 0) * %spx) calc(var(--gs-my, 0) * %spx); transition: translate 0.3s cubic-bezier(.22,1,.36,1); } }" % (M, hh, jsn(r3(12 * k)), jsn(r3(12 * k))))
            if mo.get("type") == "drift":
                out.append("%s { %s { translate: calc(var(--gs-px, 0) * %spx) calc(var(--gs-py, 0) * %spx); transition: translate 0.6s cubic-bezier(.22,1,.36,1); } }" % (M, hh, jsn(r3(-16 * k)), jsn(r3(-16 * k))))
        scn = fx.get("scene")
        if scene_on(scn):
            own = "html:not([data-gs-ed-on]) " + sel + ":has(.gse-" + jss(scn.get("items")) + "):not(:has(> :nth-child(2 of :not(script, style, template, br))))"; it0 = ".gse-" + jss(scn.get("items")) + BOOST
            it = ("html:not([data-gs-ed-on]) " + it0) if scn.get("type") == "stack" else (own + " " + it0); tl = "--gss-" + i; L = num(scn.get("len"), 2, 1, 6)
            if scn.get("type") == "stack": c = "%s > * { position: sticky; top: calc(12vh + var(--gs-i, 0) * 20px); }" % it
            else:
                c = ("@supports (animation-timeline: view()) { %s { min-height: %svh !important; view-timeline: %s block; } %s > * { position: sticky !important; top: 0; min-height: 100vh; box-sizing: border-box; align-content: center; overflow: clip; } "
                     % (own, jsn(r3((L + 1) * 100)), tl, own))
                if scn.get("type") == "fly":
                    c += ("@keyframes gsfx-fly-%s { 0%% { scale: 0.1; opacity: 0; filter: blur(0px); translate: 0 0; } 20%% { opacity: 1; } 60%% { scale: 1; filter: blur(0px); translate: 0 0; } 100%% { scale: 3.4; opacity: 0; filter: blur(16px); translate: calc(var(--gs-dx, 0) * 1px) calc(var(--gs-dy, 0) * 1px); } } "
                          "%s > * { animation: gsfx-fly-%s linear both; animation-timeline: %s; animation-range: contain calc(var(--gs-i, 0) / var(--gs-n, 1) * 50%%) contain calc(var(--gs-i, 0) / var(--gs-n, 1) * 50%% + 50%%); } }" % (i, it, i, tl))
                if scn.get("type") == "side":
                    c += ("@keyframes gsfx-sd-%s { to { translate: calc(var(--gs-sx, 0) * -1px) 0; } } %s { display: flex !important; flex-wrap: nowrap !important; width: max-content !important; max-width: none !important; animation: gsfx-sd-%s linear both; animation-timeline: %s; animation-range: contain 0%% contain 100%%; } %s > * { flex: 0 0 min(80vw, 380px) !important; } }" % (i, it, i, tl, it))
                if scn.get("type") == "zoom":
                    c += "@keyframes gsfx-zm-%s { to { scale: 2.6; } } %s { animation: gsfx-zm-%s linear both; animation-timeline: %s; animation-range: contain 0%% contain 100%%; } }" % (i, it, i, tl)
            out.append("@media (prefers-reduced-motion: no-preference) { %s }" % c)
        x = fx.get("stuck")
        if stuck_on(x):
            bl = num(x.get("blur"), 0, 0, 60)
            sh = ", ".join(v for v in ["inset 0 -1px 0 " + st_col(x.get("bd")) if st_col(x.get("bd")) else "", STSH[x["sh"]] if isinstance(x.get("sh"), str) and x.get("sh") in STSH else ""] if v)
            op = num(x.get("op"), 100, 0, 100); mx = num(x.get("x"), 0, -400, 400); my = num(x.get("y"), 0, -400, 400); sc = num(x.get("s"), 100, 50, 200)
            pd = num(x.get("pd"), 0, 0, 200) if st_pd(x) else None
            out.append(":where(.gse-%s) { transition: background-color 0.3s ease, box-shadow 0.3s ease, backdrop-filter 0.3s ease, -webkit-backdrop-filter 0.3s ease, opacity 0.3s ease, translate 0.3s ease, scale 0.3s ease, padding 0.3s ease; }" % i)
            dec = " ".join(v for v in ["background-color: %s !important;" % st_fill(x) if st_fill(x) else "",
                                       "-webkit-backdrop-filter: blur(%spx) !important; backdrop-filter: blur(%spx) !important;" % (jsn(bl), jsn(bl)) if bl > 0 else "",
                                       "opacity: %s !important;" % jsn(op / 100) if op < 100 else "",
                                       "translate: %spx %spx !important;" % (jsn(mx), jsn(my)) if mx or my else "",
                                       "scale: %s !important;" % jsn(sc / 100) if sc != 100 else "",
                                       "padding-top: %spx !important; padding-bottom: %spx !important;" % (jsn(pd), jsn(pd)) if pd is not None else "",
                                       "box-shadow: %s !important;" % sh if sh else ""] if v)
            if dec: out.append("%s.gs-scd { %s }" % (sel, dec))
        if truthy(fx.get("nophone")) and len(out) > start:
            out[start:] = ["@media (min-width: 641px) {\n%s\n}" % "\n".join(out[start:])]
    pt = page_trans(sm.get("pt")) + ("\n/* smooth wheel scrolling (builder: Motion panel) */\n:root { --gs-smooth: 1; }\n" if sm.get("smooth") is True else "")
    if not out: return pt
    ids = ", ".join(".gse-" + i for i, e in edits.items() if isinstance(e, dict) and truthy(e.get("fx")) and re.fullmatch(r"[a-z0-9_-]{1,40}", i, re.I | re.A))
    return ("\n/* effects (builder): CSS on the compositor; appear needs gs-motion.js */\n%s\n" % "\n".join(out) +
            '@media (prefers-reduced-motion: reduce) { :is(%s):not(#gs-e):not(#gs-e):not(#gs-e), :where(:is(%s)[data-gs-fx~="stagger"]) > * { animation: none !important; transition: none !important; } }\n' % (ids, ids) +
            "@media print { .gs-fx [data-gs-fx]:not(.gs-in):not(#gs-e):not(#gs-e):not(#gs-e), .gs-fx [data-gs-fx]:not(.gs-in):not(#gs-e):not(#gs-e):not(#gs-e) > *, .gs-fx [data-gs-fx]:not(.gs-in):not(#gs-e):not(#gs-e):not(#gs-e) .gs-u { opacity: 1 !important; animation: none !important; } }\n" +
            (TXCSS if any(isinstance(e, dict) and isinstance(e.get("fx"), dict) and is_tx(e["fx"].get("text")) for e in edits.values()) else "") + pt)


def fx_tokens(fx):
    a = (fx or {}).get("in") if isinstance(fx, dict) else None
    on = isinstance(a, dict) and truthy(a.get("type"))
    t = fx.get("text") if isinstance(fx, dict) and is_tx(fx.get("text")) else None
    ti = bool(t) and t.get("on") != "scroll"
    return " ".join(x for x in ["in" if on or ti else "", "stagger" if on and truthy(a.get("stagger")) else "",
                                "replay" if (on and truthy(a.get("replay"))) or (ti and truthy(t.get("replay"))) else "",
                                "tx" if t else "", "txl" if t and t.get("by") == "letter" else "", "txline" if t and t.get("by") == "line" else "", "txin" if ti else "",
                                ORDER[a.get("order")] if on and truthy(a.get("stagger")) and isinstance(a.get("order"), str) and a.get("order") in ORDER else "",
                                "scn-" + jss(fx["scene"]["items"]) if isinstance(fx, dict) and scene_on(fx.get("scene")) else "",
                                ("mdrift" if fx["mouse"].get("type") == "drift" else "mouse") if isinstance(fx, dict) and mouse_on(fx.get("mouse")) else "",
                                "stuck" if isinstance(fx, dict) and stuck_on(fx.get("stuck")) else "",
                                "sat-%d" % st_at(fx["stuck"]) if isinstance(fx, dict) and stuck_on(fx.get("stuck")) and st_at(fx["stuck"]) != 8 else "",
                                "sv-" + st_var(fx["stuck"].get("v")) if isinstance(fx, dict) and stuck_on(fx.get("stuck")) and st_var(fx["stuck"].get("v")) else ""] if x)


# ---------------------------------------------------------------- decorations (deco-ui.js DecoUI.css)
def _deco_safe(k, v):
    if css_ok(k, v): return True
    if not re.fullmatch(r"background(-image)?", k or ""): return False
    t = jss(v); depth = 0
    for ch in t:
        if ch == "(": depth += 1
        elif ch == ")":
            depth -= 1
            if depth < 0: return False
    return (depth == 0 and len(t) <= 6000 and len(t.split('"')) % 2 == 1 and len(t.split("'")) % 2 == 1 and not re.search(r"[;{}<>\\\r\n]", t)
            and not re.search(r"/\*|\*/|expression\s*\(|javascript:|@import", t, re.I) and not re.search(r"url\(\s*['\"]?\s*(?:[a-z]+:|//)", t, re.I))


def deco_css(edits, devs):
    sm = [d["id"] for d in small(devs)]
    out = {"desktop": []}
    for k in sm: out[k] = []
    for i, e in edits.items():
        if not ok_id(i) or not isinstance(e, dict) or not truthy(e.get("deco")): continue
        for w in ("before", "after"):
            per = e["deco"].get(w) if isinstance(e["deco"], dict) else None
            if not truthy(per) or not isinstance(per, dict): continue
            for b, props in per.items():
                if b not in out or not truthy(props) or not isinstance(props, dict): continue
                decl = ["%s: %s !important;" % (k, jss(v)) for k, v in js_order(props).items() if _deco_safe(k, v)]
                if decl: out[b].append(".gse-%s::%s { %s }" % (i, w, " ".join(decl)))
    if not any(out.values()): return ""
    return "\n/* decorations */\n" + "\n".join(out["desktop"]) + "".join(("\n%s {\n%s\n}" % (bp(devs, k), "\n".join(out[k]))) if out[k] else "" for k in sm) + "\n"
