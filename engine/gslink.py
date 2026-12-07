#!/usr/bin/env python3
"""Styles first (2026-11-14: "Every text and color styles should be created in the builder first and then connect it
with text or any element. Should not be hard coded unless necessary or unless that's for illustration").

Colours: a one-off colour (#hex, rgb(), hsl()) on an element is linked to the site's colour styles in theme.css — the role
with the same colour (--gs-brand, --gs-text, …), else a new named colour (--gs-u1…, shown in the Style panel) is made
first — and the element then uses var(--…). Free: no AI.
Text: font size, weight, family, line height and letter spacing come from text styles (kind-of-text styles for h1–h4, p,
buttons, links, small text, or an added style: class gs-ts-u-<name>). Set by hand on an element they are not linked:
`text_issues` lists them so the AI makes the style first, then applies it.
Illustrations (svg, .il / .mk drawings and mock-ups, data-gs-art) may keep their own colours and sizes.

  python3 /opt/gsws/gslink.py color <site> "#hex" ["Label"]          → prints the colour style to use: var(--gs-…)
  python3 /opt/gsws/gslink.py text  <site> "<name>" size=40px weight=600 [font=… lh=1.2 ls=-0.01em case=uppercase]
                                                                          → makes (or updates) a text style, prints its class
  python3 /opt/gsws/gslink.py check <site> [page.html …]              → links one-off colours in these pages, lists hand-set text
"""
import json, re, sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).parent))
import gstheme  # noqa: E402

COLOR_RX = re.compile(r"#(?:[0-9a-fA-F]{8}|[0-9a-fA-F]{6}|[0-9a-fA-F]{3,4})\b|rgba?\([^()]{5,60}\)|hsla?\([^()]{5,60}\)")
COLOR_PROPS = ("color", "background", "background-color", "border", "border-color", "border-top", "border-bottom",
               "border-left", "border-right", "outline", "outline-color", "box-shadow", "text-decoration-color", "fill", "stroke",
               "accent-color", "caret-color", "-webkit-text-stroke")
TEXT_PROPS = ("font-size", "font-weight", "font-family", "line-height", "letter-spacing", "font")
ART = re.compile(r"(^|\s)(il|mk)(\s|$)")
MAX_NEW = 8                     # new colour styles one change may add (more = something's off: those stay as they are)


def _rgb(v):
    v = v.strip()
    m = re.fullmatch(r"#([0-9a-fA-F]{3,8})", v)
    if m:
        h = m.group(1)
        if len(h) in (3, 4): h = "".join(c * 2 for c in h[:3]) + ("ff" if len(h) == 3 else h[3] * 2)
        if len(h) == 6: h += "ff"
        return tuple(int(h[i:i + 2], 16) for i in (0, 2, 4)) + (round(int(h[6:8], 16) / 255, 2),)
    m = re.fullmatch(r"rgba?\(\s*([\d.]+)[\s,]+([\d.]+)[\s,]+([\d.]+)(?:[\s,/]+([\d.]+%?))?\s*\)", v)
    if m:
        a = m.group(4); a = (float(a[:-1]) / 100 if a and a.endswith("%") else float(a)) if a else 1.0
        return (round(float(m.group(1))), round(float(m.group(2))), round(float(m.group(3))), round(a, 2))
    return None


def _hex(c): return "#%02x%02x%02x" % c[:3]


def palette(site):
    """theme colour styles → [(var, rgb)] (only plain colours; fonts and other values skipped)."""
    out = []
    for k, v in gstheme.read_theme(site)["vars"].items():
        c = _rgb(v)
        if c: out.append((k, c))
    return out


def color_var(site, raw, label="", made=None, pal=None):
    """The colour style for this colour: an existing one (same colour, ±6 per channel), else a new named one added to
    theme.css first. Transparent colours become color-mix() of their style. → 'var(--…)' or None (left as it is)."""
    c = _rgb(raw)
    if not c: return None
    if c[3] == 0: return "transparent"
    pal = pal if pal is not None else palette(site)
    hit = next((k for k, p in pal if sum(abs(p[i] - c[i]) for i in range(3)) <= 6 and p[3] >= 0.99), None)
    if not hit:
        if made is not None and len(made) >= MAX_NEW: return None
        t = gstheme.read_theme(site)
        n = 1
        while "--gs-u%d" % n in t["vars"]: n += 1
        hit = "--gs-u%d" % n
        t["vars"][hit] = _hex(c); t["labels"][hit] = (label or "Color %d" % n)[:30]
        gstheme.write_theme(site, t["vars"], t["labels"], t["imports"], t.get("text"))
        pal.append((hit, c[:3] + (1.0,)))
        if made is not None: made.append("%s %s" % (hit, _hex(c)))
    return "var(%s)" % hit if c[3] >= 0.99 else "color-mix(in srgb, var(%s) %d%%, transparent)" % (hit, round(c[3] * 100))


def link_value(site, prop, value, made=None, pal=None):
    """A style value with every one-off colour linked to a colour style (only for colour properties)."""
    if prop.strip().lower() not in COLOR_PROPS or "var(" in value and not COLOR_RX.search(value): return value
    def sub(m):
        v = color_var(site, m.group(0), made=made, pal=pal)
        return v or m.group(0)
    return COLOR_RX.sub(sub, value)


def is_art(el):
    """Inside an illustration (svg, an il / mk drawing or mock-up, a data-gs-art spot): its own colours and sizes may stay."""
    for p in [el] + list(el.parents):
        if getattr(p, "name", None) in ("svg",): return True
        cls = " ".join(p.get("class") or []) if hasattr(p, "get") else ""
        if ART.search(cls) or (hasattr(p, "get") and p.get("data-gs-art") is not None): return True
    return False


def _decls(style):
    out = []
    for part in (style or "").split(";"):
        if ":" in part:
            k, v = part.split(":", 1); out.append((k.strip(), v.strip()))
    return out


def check(site, pages=None):
    """Links one-off colours in the pages' own style attributes and <style> blocks (free), and lists hand-set text that
    should be a text style. → {"linked": n, "new_colours": [...], "text_issues": [...]}"""
    from bs4 import BeautifulSoup
    site = Path(site); made, issues, linked = [], [], 0
    pal = palette(site)
    if not pal: return {"linked": 0, "new_colours": [], "text_issues": []}
    pages = pages or [p.name for p in site.glob("*.html") if not p.name.startswith("_")]
    for pg in pages:
        f = site / pg
        if not f.is_file() or ".." in Path(pg).parts: continue
        html = f.read_text(errors="ignore"); soup = BeautifulSoup(html, "html.parser"); changed = False
        for el in soup.find_all(style=True):
            if is_art(el): continue
            ds = _decls(el["style"]); new = []
            # a colour the CMS writes from an item's colour field (a category's own colour, 2026-11-14) is content, not a style
            cms_ = {p_ for a_, p_ in (("data-gs-color", "color"), ("data-gs-bgcolor", "background-color")) if el.has_attr(a_)}
            for k, v in ds:
                if k.lower() in cms_: new.append((k, v)); continue
                nv = link_value(site, k, v, made, pal)
                if nv != v: linked += 1; changed = True
                new.append((k, nv))
                if k.lower() in TEXT_PROPS and "var(" not in v and el.get_text(strip=True):
                    sec = el.find_parent(attrs={"data-gs-section": True})
                    issues.append("%s · %s: '%s' has its own %s (%s) — make it a text style first, then apply it" % (
                        pg, sec.get("data-gs-section") if sec else "page", el.get_text(" ", strip=True)[:40], k, v[:30]))
            if changed: el["style"] = "; ".join("%s: %s" % kv for kv in new)
        for st in soup.find_all("style"):
            if st.get("data-gs-space") is not None or st.get("data-gs-motion") is not None: continue
            css = st.string or ""
            def fix(m):
                nonlocal linked
                sel, body = m.group(1), m.group(2)
                if re.search(r"(^|[\s,>.])(svg|il|mk)\b|\[data-gs-art", sel): return m.group(0)
                parts = [(k, link_value(site, k, v, made, pal)) for k, v in _decls(body)]
                nb = "; ".join("%s: %s" % kv for kv in parts)
                if nb != "; ".join("%s: %s" % kv for kv in _decls(body)): linked += 1
                return "%s{%s}" % (sel, nb)
            new_css = re.sub(r"([^{}@]+)\{([^{}]*)\}", fix, css)
            if new_css != css: st.string = new_css; changed = True
        if changed: f.write_text(str(soup))
    return {"linked": linked, "new_colours": made, "text_issues": list(dict.fromkeys(issues))[:12]}


def text_style(site, name, props):
    """Make (or update) an added text style → its class gs-ts-u-<key>."""
    key = "u-" + (re.sub(r"[^a-z0-9]+", "-", name.lower()).strip("-")[:30] or "style")
    t = gstheme.read_theme(site); text = dict(t.get("text") or {})
    cur = dict(text.get(key) or {}); cur.update({k: v for k, v in props.items() if k in gstheme.TEXT_PROPS}); cur["name"] = name[:30]
    text[key] = cur
    clean = gstheme.clean_text(text)
    if key not in clean: raise ValueError("those values aren't valid for a text style")
    gstheme.write_theme(site, t["vars"], t["labels"], t["imports"], clean)
    return "gs-ts-" + key


if __name__ == "__main__":
    a = sys.argv[1:]
    if len(a) >= 3 and a[0] == "color":
        made = []
        v = color_var(a[1], a[2], a[3] if len(a) > 3 else "", made)
        print(v or "That isn't a colour (use #hex, rgb() or hsl())."); sys.exit(0 if v else 1)
    if len(a) >= 3 and a[0] == "text":
        props = dict(x.split("=", 1) for x in a[3:] if "=" in x)
        try: print(text_style(a[1], a[2], props))
        except ValueError as e: sys.exit(str(e))
        sys.exit(0)
    if len(a) >= 2 and a[0] == "check":
        print(json.dumps(check(a[1], a[2:] or None), indent=1)); sys.exit(0)
    sys.exit(__doc__)
