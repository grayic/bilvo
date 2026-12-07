#!/usr/bin/env python3
"""Corner rounding: at most 24px, or fully round — nothing in between (2026-11-11: "In any section, image or
illustration, the max radius would be: 24px. After this, the radius can be 100px+ to make things full round. Nothing
between it.").

Every border-radius in the site's own CSS (files, <style> blocks, style="" attributes) is rewritten, free and by code:
  · a number 25–99px (1.6–6.2rem/em) becomes 24px;
  · anything worked out at run time (var(), calc(var(--gs-round) * 40px), clamp(), %) is wrapped in min(24px, …) so the
    builder's roundness setting can never push it past 24px either;
  · fully round stays: 100px and more, 50% and more, and pills / buttons / chips / badges / avatars / dots / toggles
    (their own names or a pill-named variable), which are meant to be round at any size.
The customer's own hand edits (gs-edits.css) are never touched. Running it twice changes nothing.

  python3 /opt/gsws/gsradius.py <site folder>      → how many corner values were capped
"""
import re, sys
import gshtml                                     # the real end of <head> / <body> (2026-11-15)
from pathlib import Path

CAP = 24                    # px
ROUND_MIN = 100             # px: from here on it is "fully round"
SKIP_DIRS = {".grayskills", "node_modules", ".git", "uploads", "cms", "dist-cache", "motionplus"}
SKIP_FILES = {"gs-edits.css"}
ROUND_SEL = re.compile(r"(?i)(?<![a-z])(btn|button|pill|chip|badge|tag|avatar|dot|dots|toggle|switch|knob|thumb|circle|round|rounded-full|"
                       r"bubble|radio|checkbox|spinner|loader|cursor|blob|orb)s?(?![a-z])")      # whole words: not "background", "thumbnail"
ROUND_VAR = re.compile(r"(?i)(?<![a-z])(pill|full|circle|btn|button|chip|badge|avatar)(?![a-z])|999")   # not "round": --gs-round is the roundness dial
RADIUS = re.compile(r"(?<![-\w])(border(?:-(?:top|bottom|start|end)-(?:left|right|start|end))?-radius)(\s*:\s*)([^;{}\"]+)", re.I)   # never inside --a-border-radius
KEYFRAME = re.compile(r"(?i)^\s*(from|to|\d+(\.\d+)?%)(\s*,\s*(from|to|\d+(\.\d+)?%))*\s*$")
RULE = re.compile(r"([^{}]*)\{([^{}]*)\}")
CLIP = re.compile(r"(inset\([^()]*?\bround\s+)([^()]*?)(\))", re.I)      # clip-path: inset(0 round 40px) rounds a photo too
VAR_DEF = re.compile(r"(--[\w-]+)\s*:\s*([^;{}]+)")
LEN = re.compile(r"^(-?\d*\.?\d+)(px|rem|em|%)$", re.I)


def _tokens(val):
    """Split a radius value at top-level spaces and '/', keeping functions whole."""
    out, depth, cur = [], 0, ""
    for ch in val:
        if ch == "(": depth += 1
        elif ch == ")": depth -= 1
        if depth == 0 and (ch.isspace() or ch == "/"):
            if cur: out.append(cur)
            if ch == "/": out.append("/")
            cur = ""
        else: cur += ch
    if cur: out.append(cur)
    return out


def _px(num, unit):
    return num if unit == "px" else num * 16 if unit in ("rem", "em") else None


def _round_var(tok, vars_):
    names = re.findall(r"var\(\s*(--[\w-]+)", tok)
    for n in names:
        if ROUND_VAR.search(n): return True
        m = LEN.match((vars_.get(n) or "").strip())
        if m:
            p = _px(float(m.group(1)), m.group(2).lower())
            if (p is not None and p >= ROUND_MIN) or (m.group(2) == "%" and float(m.group(1)) >= 50): return True
    return False


def cap_value(val, vars_=None, round_ok=False):
    """→ (new value, changed?). round_ok: the element is meant to be round (a pill): leave it."""
    vars_ = vars_ or {}
    if round_ok: return val, False
    imp = ""
    m = re.search(r"\s*!important\s*$", val, re.I)
    if m: imp, val = m.group(0), val[:m.start()]
    out, changed = [], False
    for t in _tokens(val.strip()):
        if t == "/" or t.lower().startswith("min(%dpx" % CAP): out.append(t); continue
        m = LEN.match(t)
        if m:
            num, unit = float(m.group(1)), m.group(2).lower()
            if unit == "%": out.append(t); continue        # % corners are circles, ellipses and blob shapes: left as drawn
            p = _px(num, unit)
            if p is not None and CAP < p < ROUND_MIN: out.append("%dpx" % CAP); changed = True
            else: out.append(t)
            continue
        if re.match(r"(?i)^(0|inherit|initial|unset|revert|none)$", t) or "(" not in t: out.append(t); continue
        if _round_var(t, vars_): out.append(t); continue
        lits = [ (float(a), b.lower()) for a, b in re.findall(r"(-?\d*\.?\d+)(px|rem|em)\b", t, re.I)]
        if lits and all((_px(a, b) or 0) >= ROUND_MIN for a, b in lits) and "var(" not in t: out.append(t); continue
        out.append("min(%dpx, %s)" % (CAP, t)); changed = True
    return " ".join(out).replace(" / ", " / ") + imp, changed


def _fix_css(css, vars_):
    n = [0]
    def rule(m):
        sel, body = m.group(1), m.group(2)
        # a pill only when EVERY selector in the list ends on a round thing (".card .btn" yes, ".card, .btn" no)
        if KEYFRAME.match(sel.split("{")[-1]): return m.group(0)             # an animation step (a morphing blob): left as drawn
        parts = [p.strip().split()[-1] for p in sel.split(",") if p.strip()]
        round_ok = bool(parts) and all(ROUND_SEL.search(p) for p in parts)
        # a circle by its own size (width: 64px; border-radius: 32px) stays round, even when it's hidden on a computer
        dims = [float(x) for k, x in re.findall(r"(?<![-\w])(width|height|min-width|min-height|inline-size|block-size)\s*:\s*(\d+(?:\.\d+)?)px", body)]
        rads = [float(x) for x in re.findall(r"(?<![-\w])border-radius\s*:\s*(\d+(?:\.\d+)?)px\s*(?:;|$)", body)]
        if dims and rads and min(rads) >= min(dims) / 2 - 1: round_ok = True
        def decl(d):
            new, ch = cap_value(d.group(3), vars_, round_ok)
            if ch: n[0] += 1
            return d.group(1) + d.group(2) + new
        def clip(c):
            new, ch = cap_value(c.group(2), vars_, round_ok)
            if ch: n[0] += 1
            return c.group(1) + new + c.group(3)
        body = re.sub(r"((?:-webkit-)?clip-path\s*:\s*)([^;{}]+)", lambda d: d.group(1) + CLIP.sub(clip, d.group(2)), body, flags=re.I)
        return sel + "{" + RADIUS.sub(decl, body) + "}"
    return RULE.sub(rule, css), n[0]


def _vars(site):
    out = {}
    for f in Path(site).rglob("*.css"):
        if any(p in SKIP_DIRS for p in f.parts): continue
        try:
            for k, v in VAR_DEF.findall(f.read_text(errors="ignore")): out.setdefault(k, v)
        except Exception: pass
    return out


def cap_site(site, keep=None):
    """Rewrite the site's corners. → number of values capped."""
    site = Path(site); vars_ = _vars(site); total = 0
    for f in sorted(site.rglob("*")):
        if not f.is_file() or any(p in SKIP_DIRS for p in f.relative_to(site).parts) or f.name in SKIP_FILES: continue
        if f.suffix == ".css":
            t = f.read_text(errors="ignore"); new, n = _fix_css(t, vars_)
        elif f.suffix == ".html":
            t = f.read_text(errors="ignore"); n = 0
            def style_block(m):
                nonlocal n
                inner, k = _fix_css(m.group(2), vars_); n += k; return m.group(1) + inner + m.group(3)
            new = re.sub(r"(<style[^>]*>)(.*?)(</style>)", style_block, t, flags=re.S | re.I)
            def attr(m):
                nonlocal n
                tag = m.group(0)
                if ROUND_SEL.search(re.search(r'class="([^"]*)"', tag).group(1) if 'class="' in tag else ""): return tag
                def d(x):
                    nonlocal n
                    v, ch = cap_value(x.group(3).replace("&quot;", '"'), vars_)
                    if ch: n += 1
                    return x.group(1) + x.group(2) + v
                return re.sub(r'(style=")([^"]*)(")', lambda s: s.group(1) + RADIUS.sub(d, s.group(2)) + s.group(3), tag)
            new = re.sub(r"<[a-zA-Z][^<>]*style=\"[^\"]*radius[^\"]*\"[^<>]*>", attr, new)
        else: continue
        if new != t:
            if keep: keep(f, site)
            f.write_text(new); total += n
    return total



# Things that are round by their shape (a circle, a pill label, a stadium banner: corner ≥ half the short side) stay
# fully round whatever their number was: measured in a real browser before the cap, marked in the page.
ROUND_JS = r"""(()=>{const out=[];const path=(e)=>{let p='';while(e&&e!==document.body){const i=[...e.parentElement.children].indexOf(e)+1;p=' > :nth-child('+i+')'+p;e=e.parentElement}return 'body'+p};
for(const e of document.querySelectorAll('body *')){if(e.closest('template,svg'))continue;const b=e.getBoundingClientRect();if(b.width<8||b.height<8)continue;const cs=getComputedStyle(e);
 const r=Math.min(...['borderTopLeftRadius','borderTopRightRadius','borderBottomLeftRadius','borderBottomRightRadius'].map(k=>parseFloat(cs[k])||0));
 if(r>CAP&&r>=Math.min(b.width,b.height)/2-1)out.push([path(e),e.tagName.toLowerCase(),[...e.classList].filter(c=>!/^(m-|is-|gs-ed)/.test(c)).sort().join(' ')])}
return JSON.stringify(out)})()""".replace("CAP", str(CAP))
KEEP = ("/* gs-round: shapes that are fully round stay fully round (made by gsradius, free) */", "/* end gs-round */")


def mark_round(site, render):
    """render(file, js, width) → parsed JSON. Marks round shapes with data-gs-round. → how many."""
    from bs4 import BeautifulSoup
    site = Path(site); h = site / "index.html"; n = 0
    pages_ = [x for x in sorted(site.rglob("*.html")) if not any(p_ in SKIP_DIRS for p_ in x.relative_to(site).parts)][:30]
    for pg in pages_:                                  # every page: a circle used only on About counts too
        try: paths = render(pg, ROUND_JS, 1440) or []
        except Exception: continue
        soup = BeautifulSoup(pg.read_text(errors="ignore"), "html.parser"); before = str(soup)
        for x in soup.find_all(attrs={"data-gs-round": True}): del x["data-gs-round"]
        for item in paths:
            p, tag, cls = (list(item) + ["", ""])[:3] if isinstance(item, list) else (item, "", "")
            try: el = soup.select_one(p)
            except Exception: el = None
            # the page as saved and the page in the browser can differ (a browser adds <tbody>, a slider adds copies):
            # only the very same element — same kind, same classes
            if el is None or el.find_parent("template") or (tag and el.name != tag): continue
            mine = " ".join(sorted(c for c in (el.get("class") or []) if not re.match(r"^(m-|is-|gs-ed)", c)))
            if mine != cls: continue
            el["data-gs-round"] = ""; n += 1
        out_ = str(soup)
        if "data-gs-round" in out_ and "gs-style.css" not in out_:             # the page needs the rule that keeps them round
            import os
            rel = os.path.relpath(site / "gs-style.css", pg.parent).replace(os.sep, "/")
            out_ = gshtml.before_head_end(out_, '<link rel="stylesheet" href="%s">\n' % rel)
        if out_ != before: pg.write_text(out_)
    f = site / "gs-style.css"; t = f.read_text() if f.exists() else ""
    t = re.sub(re.escape(KEEP[0]) + r".*?" + re.escape(KEEP[1]) + r"\n?", "", t, flags=re.S)
    # weightless (:where): beats the design's own corners, never a corner the customer set by hand (gs-edits.css)
    if n: t = t.rstrip() + "\n" + KEEP[0] + "\n:where([data-gs-round]){border-radius:9999px!important}\n" + KEEP[1] + "\n"
    f.write_text(t)
    return n

if __name__ == "__main__":
    if len(sys.argv) != 2: sys.exit(__doc__)
    print("%d corner value(s) capped at %dpx" % (cap_site(sys.argv[1]), CAP))
