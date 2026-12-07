#!/usr/bin/env python3
"""Even spacing between sections, done in code (2026-11-12: "Some sections has spacing issues").

A page is put together from sections of different designs; each brings its own space above and below, so neighbours ended
up 0px, 145px or 290px apart. This measures every page at desktop, tablet and phone and evens it out:

  - two neighbours on the same background: the gap between their content (bottom space of one + top space of the next)
    is brought to the page's usual gap (the median of those gaps), by moving the lower section (margin-top)
  - a coloured band (its background differs from both neighbours): the space above its content and below it are made
    equal, by taking away from the bigger side (never adding)
  - left alone: full-width photo sections, the header, sections the customer spaced by hand (gs-edits.css)

Rules go in the page's own <style data-gs-space> block (page-scoped: every page has its own "hero"), replaced each run,
and are measured with that block taken out first, so running it again never stacks. Free (no AI).

  python3 /opt/gsws/gsspace.py <site folder> [page.html …]     → what it evened, per page
"""
import json, re, statistics, sys
import gshtml                                     # the real end of <head> / <body> (2026-11-15)
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))

WIDTHS = ((1440, "(min-width: 1024px)"), (900, "(min-width: 641px) and (max-width: 1023px)"), (390, "(max-width: 640px)"))
TAG = "data-gs-space"
LOW, HIGH = 0.72, 1.32          # a gap inside these × the usual gap is fine
BAND_RATIO = 1.45                # a band whose bigger side is more than this × its smaller side is uneven

JS = r"""(()=>{const W=document.documentElement.clientWidth;
const bgOf=e=>{for(let p=e;p&&p.nodeType===1;p=p.parentElement){const c=getComputedStyle(p);
  if(c.backgroundImage&&c.backgroundImage!=='none'&&/url\(/.test(c.backgroundImage))return 'img';
  const m=c.backgroundColor.match(/[\d.]+/g);if(m&&(m.length<4||+m[3]>0.05))return m.slice(0,3).map(x=>Math.round(+x/6)).join(',')}return 'page'};
const top=[...document.querySelectorAll('[data-gs-section]')].filter(s=>!s.parentElement.closest('[data-gs-section]'));
const out=[];for(const s of top){const r=s.getBoundingClientRect();if(r.height<24||r.width<W*0.6)continue;const c=getComputedStyle(s);
  if(c.position==='fixed'||c.position==='absolute')continue;
  let T=1e9,B=-1e9;
  for(const e of s.querySelectorAll('h1,h2,h3,h4,h5,h6,p,li,a,button,img,svg,video,input,select,textarea,label,blockquote,figure,table,iframe')){
    const b=e.getBoundingClientRect();if(b.width<2||b.height<2)continue;const ce=getComputedStyle(e);if(ce.visibility==='hidden'||+ce.opacity===0)continue;
    if(e.closest('[aria-hidden="true"]')&&e.tagName!=='IMG'&&e.tagName!=='svg')continue;T=Math.min(T,b.top);B=Math.max(B,b.bottom)}
  // a photo filling the section (img / video / background picture over most of it): a photo band, left as it is
  let photo=/url\(/.test(c.backgroundImage);
  for(const m of s.querySelectorAll('img,video,picture')){const b=m.getBoundingClientRect();if(b.width>=r.width*0.85&&b.height>=r.height*0.85){photo=true;break}}
  out.push({n:s.getAttribute('data-gs-section'),id:s.getAttribute('data-gs-id')||'',tag:s.tagName.toLowerCase(),y:Math.round(r.top+scrollY),h:Math.round(r.height),
    up:T<1e9?Math.round(T-r.top):null,down:B>-1e9?Math.round(r.bottom-B):null,ct:T<1e9?Math.round(T+scrollY):null,cb:B>-1e9?Math.round(B+scrollY):null,bg:bgOf(s),photo,
    mt:parseFloat(c.marginTop)||0,pt:parseFloat(c.paddingTop)||0,pb:parseFloat(c.paddingBottom)||0})}
return JSON.stringify(out)})()"""


def _strip(html):
    return re.sub(r'\s*<style %s[^>]*>.*?</style>' % TAG, "", html, flags=re.S | re.I)


def _hand_spaced(site):
    """Sections the customer spaced by hand in the editor (gs-edits.css): never touched."""
    try: t = (Path(site) / "gs-edits.css").read_text(errors="ignore")
    except Exception: return set()
    out = set()
    for m in re.finditer(r'([^{}]*)\{([^}]*)\}', t):
        if re.search(r'\b(padding|margin)', m.group(2)):
            out.update(re.findall(r'data-gs-section="([^"]+)"', m.group(1)))
    return out


def plan(secs, keep=()):
    """→ {section: {"mt": px, "pt": px, "pb": px}} for one width, and notes."""
    fix, notes = {}, []
    s = [x for x in secs if x["up"] is not None and x["down"] is not None]
    s = [x for x in s if x["tag"] not in ("header", "nav") and not re.match(r"^(header|nav|menu)", x["n"] or "")]
    foot = lambda x: x["tag"] == "footer" or re.match(r"^footer", x["n"] or "")
    pairs = [(a, b) for a, b in zip(s, s[1:]) if a["bg"] == b["bg"] and not a["photo"] and not b["photo"] and not foot(b)
             and b["y"] - (a["y"] + a["h"]) < 40]
    gaps = [b["ct"] - a["cb"] for a, b in pairs]                 # content to content, margins included
    # the design's own rhythm: the gap most other gaps agree with (within 15%), not a plain average of right and wrong ones
    usual = None
    if len(gaps) >= 2:
        votes = [(sum(1 for h in gaps if abs(h - g) <= 0.15 * g), g) for g in gaps if g > 0]
        if votes:
            top_n = max(v for v, _ in votes)
            agree = [g for v, g in votes if v == top_n]
            usual = statistics.median([h for h in gaps if any(abs(h - g) <= 0.15 * g for g in agree)]) if top_n >= 2 else statistics.median(gaps)
    if usual and usual >= 32:
        for (a, b), g in zip(pairs, gaps):
            if LOW * usual <= g <= HIGH * usual or b["n"] in keep: continue
            d = round(usual - g)
            if d > 0:                                    # too close: the lower section moves down
                fix.setdefault(b["n"], {})["mt"] = round(b["mt"] + d)
                notes.append("%s→%s gap %d→%d" % (a["n"], b["n"], g, round(usual)))
                continue
            # too far apart: trim the sections' own padding (the upper one's bottom, then the lower one's top), never a
            # negative margin (2026-11-12: -450px would have slid a section over the one above)
            need = -d; got = 0
            if need > max(0, a["pb"] - 8) + max(0, b["pt"] - 8):   # padding can't close it: empty space inside a section
                notes.append("%s→%s: %dpx too far apart, from empty space inside a section (left for the AI)" % (a["n"], b["n"], need)); continue
            for x_, k_ in ((a, "pb"), (b, "pt")):
                take = min(need - got, max(0, x_[k_] - 8))
                if take >= 8: fix.setdefault(x_["n"], {})[k_] = round(x_[k_] - take); got += take
            if got: notes.append("%s→%s gap %d→%d" % (a["n"], b["n"], g, g - got))
            if need - got >= 40: notes.append("%s→%s: %dpx of the gap is empty space inside a section (left for the AI)" % (a["n"], b["n"], need - got))
    for i, x in enumerate(s):
        if x["photo"] or x["n"] in keep or i == 0 or foot(x): continue      # the hero sits under the header; footers set their own
        # a full-width photo next door counts as another background (2026-11-12: an FAQ's last line sat 5px above a photo band)
        bg_of = lambda y: "photo" if y["photo"] else y["bg"]
        prev_bg = bg_of(s[i - 1]) if i > 0 else None
        next_bg = bg_of(s[i + 1]) if i + 1 < len(s) else None
        if x["bg"] in (prev_bg, next_bg) or x["bg"] == "img": continue          # not a band of its own
        up, down = x["up"], x["down"]
        lo, hi = min(up, down), max(up, down)
        if hi <= BAND_RATIO * lo or hi - lo < 24: continue
        if lo < 24:                          # one side has almost no space (text touching the next section): give it the other side's
            k = "pb" if down < up else "pt"
            fix.setdefault(x["n"], {})[k] = round(x[k] + (hi - lo))
            notes.append("%s band %d/%d→%d/%d" % (x["n"], up, down, hi, hi)); continue
        cut = hi - lo
        if down > up:
            room = x["pb"]; take = min(cut, room)
            if take >= 12: fix.setdefault(x["n"], {})["pb"] = round(x["pb"] - take)
        else:
            room = x["pt"]; take = min(cut, room)
            if take >= 12: fix.setdefault(x["n"], {})["pt"] = round(x["pt"] - take)
        if take >= 12: notes.append("%s band %d/%d→%d/%d" % (x["n"], up, down, up if down > up else up - take, down - take if down > up else down))
        if cut - take >= 24: notes.append("%s: %dpx of the gap is inside the section's own content (left for the AI)" % (x["n"], cut - take))
    return fix, notes


def _sel(n, ids):
    """The section's own selector: its editor id when it has one; a name shared by two sections without ids → None."""
    i = ids.get(n); nm = n.split("#", 1)[0].replace('"', "")
    if i: return '[data-gs-section="%s"][data-gs-id="%s"]' % (nm, i.replace('"', ""))
    return None if i is None else '[data-gs-section="%s"]' % nm


def rules(per_width, ids=None):
    out = []; ids = ids or {}
    for (w, media), fix in zip(WIDTHS, per_width):
        if not fix: continue
        body = []
        for n, f in fix.items():
            sel = _sel(n, ids) if ids else '[data-gs-section="%s"]' % n.replace('"', "")
            if not sel: continue
            # plain rules, no !important (2026-11-12: the owner couldn't remove a gap in the Spacing panel): the editor's own
            # spacing (gs-edits.css, !important) always wins; the attribute selector still beats the design's ".section"
            decl = ";".join("%s:%dpx" % ({"mt": "margin-top", "pt": "padding-top", "pb": "padding-bottom"}[k], max(v, 0) if k != "mt" else v)
                            for k, v in sorted(f.items()))
            body.append('%s{%s}' % (sel, decl))
        out.append("@media %s{%s}" % (media, "".join(body)))
    return "".join(out)


SEC_TAG = re.compile(r'<[a-z][^>]*\bdata-gs-section="([^"]*)"[^>]*>', re.I)
BLOCK = re.compile(r'\s*<style %s[^>]*>.*?</style>' % TAG, re.S | re.I)


def _order(html):
    out = []
    for m in SEC_TAG.finditer(html):
        i = re.search(r'\bdata-gs-id="([^"]*)"', m.group(0))
        out.append(m.group(1) + "#" + (i.group(1) if i else ""))
    return out


def on_save(disk, text):
    """An editor save (wsd /__save): the page in the browser may carry an old copy of this block (2026-11-12: the owner's open
    builder tab put back a gap that had been removed). The server's own block is the one that counts; when the sections
    were moved, removed or copied, the block goes (its numbers were for the old order). → the text to write."""
    if "data-gs-space" not in disk and "data-gs-space" not in text: return text
    clean = BLOCK.sub("", text)
    m = BLOCK.search(disk or "")
    if not m or _order(BLOCK.sub("", disk)) != _order(clean): return clean
    blk = m.group(0).strip()
    return gshtml.before_head_end(clean, blk + "\n")


def even(site, pages=None):
    """Even out every given page (default: all real pages). → {page: [notes]}."""
    import gsshuffle
    site = Path(site); keep = _hand_spaced(site); report = {}
    pages = [site / p for p in pages] if pages else sorted(p for p in site.glob("*.html") if not p.name.startswith("_"))
    for pg in pages:
        try: html = pg.read_text(errors="ignore")
        except Exception: continue
        if "data-gs-stub" in html: continue                       # placeholders: built later, evened then
        base = _strip(html)
        if base != html: pg.write_text(base)                      # measure the page as the design made it
        per, notes, ids = [], [], {}
        try:
            for w, _ in WIDTHS:
                secs = gsshuffle.render(pg, JS, width=w, tall=True) or []
                seen = {}
                for x in secs: seen.setdefault(x["n"], []).append(x["id"])
                for n_, l_ in seen.items():      # one section per name, or each with its own id; else the name is skipped
                    if len(l_) == 1: ids.setdefault(n_, l_[0] or "")
                    else: ids[n_] = None
                for x in secs:                   # look-alikes with their own ids: told apart by id
                    if len(seen[x["n"]]) > 1 and x["id"] and len(set(seen[x["n"]])) == len(seen[x["n"]]): x["n"] = x["n"] + "#" + x["id"]; ids[x["n"]] = x["id"]
                f, n = plan(secs, keep); per.append(f); notes += ["@%d %s" % (w, x) for x in n]
        except Exception as e:
            pg.write_text(html); report[pg.name] = ["measure failed: %r" % e]; continue
        for f in per:                            # "inbox#abc" → its real name for the selector
            for k in list(f):
                if "#" in k: ids[k] = k.split("#", 1)[1]
        css = rules(per, {k: v for k, v in ids.items()})
        if css:
            blk = '<style %s>/* even spacing between sections (gsspace.py, 2026-11-12) */%s</style>' % (TAG, css)
            out = gshtml.before_head_end(base, blk + "\n")
            pg.write_text(out)
            try:
                after = gsshuffle.render(pg, JS, width=1440, tall=True) or []
                left, _ = plan(after, keep)
                if left: notes.append("@1440 still uneven after the fix (the design's own rule wins): %s" % ", ".join(sorted(left)))
            except Exception: pass
        report[pg.name] = notes
    return report


if __name__ == "__main__":
    if len(sys.argv) < 2: sys.exit(__doc__)
    print(json.dumps(even(sys.argv[1], sys.argv[2:] or None), indent=1))
