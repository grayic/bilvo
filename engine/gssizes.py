"""One section for every screen size (2026-10-29: the full import without AI).

Framer publishes a section (or a component inside it) once per screen size: the copies sit side by side, each hidden at
the other sizes by a hidden-<id> class. The builder edits one element per thing, so here the desktop copy stays and
gets the other copies' looks as media-query rules (their variant's CSS and their inline styles), then the other copies
go. Every merge is checked with screenshots at desktop, tablet and phone width; any set that changes how the page looks
is put back as it was, so this never makes a page look different.

  python3 /opt/gsws/gssizes.py merge <site folder> <page.html>   → {"sets", "merged", "kept", "seconds"}
  python3 /opt/gsws/gssizes.py left <page.html>                   → parts still copied once per screen size
"""
import io, json, re, sys, time
from pathlib import Path

from bs4 import BeautifulSoup

sys.path.insert(0, str(Path(__file__).parent))
import gsimport  # noqa: E402

WIDTHS = {"desktop": 1440, "tablet": 900, "phone": 390}
ALL = {"desktop", "tablet", "phone"}
STABLE = re.compile(r"^(framer-v-|gse-|hidden-|ssr-variant$)")


def media_map(css):
    """hidden-<id> → the screen size it hides at, and each size's media query (from Framer's own rules).

    Framer sites have 3 sizes or more (db.agency 2026-11-22: desktop 1440+, laptop 1200-1439, tablet 810-1199, phone): each
    hidden-<id> is its own size. The widest (min-width only) is "desktop", the narrowest (max-width only) "phone", the
    smallest one between "tablet" and any wider ones "laptop", "laptop2" … (two sizes under one name never lined up a set)."""
    rows = []
    for m in re.finditer(r"@media\s*(\([^{]*\))\s*\{\s*\.(hidden-[\w-]+)\s*\{\s*display:\s*none", css):
        qq = m.group(1)
        if any(c == m.group(2) for c, _, _ in rows): continue
        lo = re.search(r"min-width\s*:\s*([\d.]+)px", qq); hi = re.search(r"max-width\s*:\s*([\d.]+)px", qq)
        rows.append((m.group(2), qq, (float(lo.group(1)) if lo else 0.0, float(hi.group(1)) if hi else 1e9)))
    hid, q = {}, {}
    # by size, not by class: a site can have two sets of classes for the same sizes (an imported site: the page's and a
    # component's, 8 classes for 4 sizes)
    mids = sorted({r[2] for r in rows if r[2][0] > 0 and r[2][1] < 1e9})
    for c, qq, rng in rows:
        if rng in mids:
            i = mids.index(rng); hid[c] = "tablet" if i == 0 else "laptop" if i == 1 else "laptop%d" % i
    for c, qq, (lo, hi) in rows:
        if c in hid: pass
        elif lo > 0: hid[c] = "desktop"
        elif hi < 1e9: hid[c] = "phone"
        else: continue
        q.setdefault(hid[c], qq)
    return hid, q


def widths(q):
    """A window width inside each size's media query (the screenshot check looks at every size the page has)."""
    out = {}
    for size, qq in q.items():
        lo = re.search(r"min-width\s*:\s*([\d.]+)px", qq); hi = re.search(r"max-width\s*:\s*([\d.]+)px", qq)
        lo = float(lo.group(1)) if lo else None; hi = float(hi.group(1)) if hi else None
        w = WIDTHS.get(size)
        if w is None or (lo is not None and w < lo) or (hi is not None and w > hi):
            w = int((lo + hi) / 2) if lo is not None and hi is not None else max(int(lo), 1440) if lo is not None else min(int(hi), 390)
        out[size] = w
    return out or dict(WIDTHS)


def widths_of(text):
    """widths() for a page's own HTML (its <style> rules); the usual three when it has no screen-size classes."""
    css = "\n".join(re.findall(r"<style[^>]*>(.*?)</style>", text, re.S))
    return widths(media_map(css)[1])


def shows(el, hid):
    gone = {hid[c] for c in (el.get("class") or []) if c in hid}
    return set(hid.values()) - gone


def sets(soup, hid):
    """Groups of sibling copies that together show at every size exactly once."""
    out, seen = [], set()
    for v in soup.find_all(class_="ssr-variant"):
        p = v.parent
        if id(p) in seen: continue
        seen.add(id(p))
        cur, cover = [], set()
        for k in p.find_all(True, recursive=False):
            if "ssr-variant" not in (k.get("class") or []): cur, cover = [], set(); continue
            s = shows(k, hid)
            if not s or s & cover: cur, cover = [], set()
            if s & cover: continue
            cur.append(k); cover |= s
            if cover == set(hid.values()):
                if len(cur) > 1: out.append(list(cur))
                cur, cover = [], set()
    return out


def _stable(e): return [c for c in (e.get("class") or []) if not STABLE.match(c)]


def _style(e):
    d = {}
    for part in (e.get("style") or "").split(";"):
        if ":" in part:
            k, v = part.split(":", 1); d[k.strip().lower()] = v.strip()
    return d


def pair(a, b, out):
    """The two copies, element by element; False when they aren't the same design (other words, pictures or layers)."""
    if a.name != b.name or _stable(a) != _stable(b): return False
    for at in ("src", "srcset", "href", "alt"):
        if a.get(at) != b.get(at): return False
    ta = [str(x).strip() for x in a.children if isinstance(x, str) and str(x).strip()]
    tb = [str(x).strip() for x in b.children if isinstance(x, str) and str(x).strip()]
    if ta != tb: return False
    ka, kb = a.find_all(True, recursive=False), b.find_all(True, recursive=False)
    out.append((a, b))
    if len(ka) == len(kb): return all(pair(x, y, out) for x, y in zip(ka, kb))
    if len(kb) > len(ka): return False                   # the other size has more: that can't be shown from this copy
    # the other size leaves some parts out (a phone drops the logo row): match the rest in order, hide the extra parts
    j = 0
    for x in ka:
        if j < len(kb) and x.name == kb[j].name and _stable(x) == _stable(kb[j]):
            if not pair(x, kb[j], out): return False
            j += 1
        else: out.append((x, None))
    return j == len(kb)


def top_rules(css):
    """(selector, body) of the top-level rules (Framer's component variants live there)."""
    out, i, n = [], 0, len(css)
    while i < n:
        j = css.find("{", i)
        if j < 0: break
        sel = css[i:j].strip(); d, k = 1, j + 1
        while k < n and d:
            if css[k] == "{": d += 1
            elif css[k] == "}": d -= 1
            k += 1
        if not sel.startswith("@"): out.append((sel, css[j + 1:k - 1]))
        i = k
    return out


def plan_set(n, grp, hid, rules_by):
    """What merging one set takes: the keeper, the copies that go, the CSS for their sizes. None when it can't."""
    keep = next((g for g in grp if "desktop" in shows(g, hid)), None)
    if keep is None: return None
    css, apart = [], []
    for o in grp:
        if o is keep: continue
        pairs = []
        if not pair(keep, o, pairs):                      # a different design at that size: that copy stays as it is (the
            for a, _ in pairs: a.attrs.pop("data-gs-ki", None)   # others still join: 4 copies → 2, db.agency 2026-11-22)
            apart.append(o); continue
        body = []
        for m, (a, b) in enumerate(pairs):
            if b is None:                                     # not on the other size: hidden there
                key = "%d-%d" % (n, m); a["data-gs-ki"] = key; body.append('[data-gs-ki="%s"]{display:none!important}' % key); continue
            va = [c for c in (a.get("class") or []) if c.startswith("framer-v-")]
            vb = [c for c in (b.get("class") or []) if c.startswith("framer-v-")]
            if va != vb:
                if len(va) != 1 or len(vb) != 1: return None
                for sel, rb in rules_by.get(vb[0], []):
                    parts = [s.strip() for s in sel.split(",") if re.search(r"\." + re.escape(vb[0]) + r"(?![\w-])", s)]
                    new = ['[data-gs-k="%d"] %s' % (n, re.sub(r"\." + re.escape(vb[0]) + r"(?![\w-])", "." + va[0], s)) for s in parts]
                    if new: body.append("%s{%s}" % (",".join(new), rb))
            sa, sb = _style(a), _style(b)
            diff = {k: v for k, v in sb.items() if sa.get(k) != v}
            if diff:
                key = "%d-%d" % (n, m)
                body.append('[data-gs-ki="%s"]{%s}' % (key, ";".join("%s:%s!important" % (k, v.replace("!important", "").strip()) for k, v in diff.items())))
                a["data-gs-ki"] = key
        css.append((shows(o, hid), body))
    if not css: return None
    return keep, [g for g in grp if g is not keep and g not in apart], css, apart


def apply(text, which=None):
    """The page with sets merged (all, or only the indexes in `which`). → (html, how many sets in all, merged)"""
    soup = BeautifulSoup(text, "html.parser")
    css = "\n".join(x.string or "" for x in soup.find_all("style"))
    hid, q = media_map(css)
    if not hid: return text, 0, 0
    rules_by = {}
    for sel, body in top_rules(css):
        for v in set(re.findall(r"\.(framer-v-[\w-]+)", sel)): rules_by.setdefault(v, []).append((sel, body))
    groups = sets(soup, hid); out = []; done = 0
    for n, grp in enumerate(groups):
        if which is not None and n not in which: continue
        if any(g.find_parent("body") is None for g in grp): continue      # inside a copy an outer merge removed
        p = plan_set(n, grp, hid, rules_by)
        if p is None: continue
        keep, gone, css_, apart = p
        keep["data-gs-k"] = str(n)
        for sizes, body in css_:
            for s in sorted(sizes):
                if body and s in q: out.append("@media %s{%s}" % (q[s], "".join(body)))
        for g in gone: g.decompose()
        theirs = set().union(*[shows(o, hid) for o in apart]) if apart else set()
        keep["class"] = [c for c in keep.get("class") or [] if c not in hid or hid[c] in theirs]   # still hidden where a copy stays
        done += 1
    if out and soup.head:
        st = soup.new_tag("style"); st["data-gs-import"] = "sizes"; st.string = "\n".join(out); soup.head.append(st)
    return str(soup), len(groups), done


PARTS = (("tabs", "[data-gs-tabs], [role=tablist]"), ("slider", "[data-gs-slider], .w-slider, .swiper"), ("form", "form"),
         ("faq", "[data-gs-faq], details"), ("switch", "[data-gs-set]"), ("video", "video"))


def copies_left(text):
    """The check after an import (2026-11-22: "Why same things 3 times?"): parts a visitor uses (tabs, sliders,
    forms, FAQs, switches, videos) that still sit in more than one screen-size copy, so the builder would show and edit
    them once per size. → {"sets": copies sets left, "parts": [{"kind", "copies", "text"}]}"""
    soup = BeautifulSoup(text, "html.parser")
    css = "\n".join(x.string or "" for x in soup.find_all("style"))
    hid, _ = media_map(css)
    if not hid: return {"sets": 0, "parts": []}
    out, groups = [], [g for g in sets(soup, hid) if not any(x.find_parent(class_="ssr-variant") in g for x in g)]
    for grp in groups:
        for kind, sel in PARTS:
            have = [g for g in grp if g.select_one(sel) is not None]
            if len(have) > 1:
                out.append({"kind": kind, "copies": len(have), "text": re.sub(r"\s+", " ", have[0].select_one(sel).get_text(" ", strip=True))[:60]})
    return {"sets": len(groups), "parts": out}


# ---------- the check: screenshots before and after ----------
QUIET = ("(()=>{const s=document.createElement('style');s.textContent='*,*::before,*::after{animation:none!important;transition:none!important}"
         "[data-gs-fx]{opacity:1!important;transform:none!important;filter:none!important}';document.head.appendChild(s);"
         "document.querySelectorAll('video').forEach(v=>{try{v.pause()}catch(e){}});return 1})()")


class Shooter:
    def __init__(self):
        self.g = gsimport.Guard(); self.b = gsimport.Cdp(self.g, size="1440,1000"); self.sid = None

    def shot(self, path, width):
        from PIL import Image
        b = self.b
        if self.sid is None:
            t = b.call("Target.createTarget", {"url": "about:blank"})["result"]["targetId"]
            self.sid = b.call("Target.attachToTarget", {"targetId": t, "flatten": True})["result"]["sessionId"]
            b.call("Page.enable", sid=self.sid)
            b.call("Emulation.setEmulatedMedia", {"features": [{"name": "prefers-reduced-motion", "value": "reduce"}]}, sid=self.sid)
        b.call("Emulation.setDeviceMetricsOverride", {"width": width, "height": 1000, "deviceScaleFactor": 1, "mobile": width < 600}, sid=self.sid)
        b.call("Page.navigate", {"url": Path(path).resolve().as_uri()}, sid=self.sid)
        for _ in range(40):
            time.sleep(0.25)
            r = b.call("Runtime.evaluate", {"expression": "document.readyState", "returnByValue": True}, sid=self.sid)
            if gsimport._val(r) == "complete": break
        b.call("Runtime.evaluate", {"expression": QUIET, "returnByValue": True}, sid=self.sid); time.sleep(0.8)
        h = gsimport._val(b.call("Runtime.evaluate", {"expression": "Math.min(14000,document.documentElement.scrollHeight)", "returnByValue": True}, sid=self.sid)) or 1000
        r = b.call("Page.captureScreenshot", {"format": "png", "captureBeyondViewport": True,
                                              "clip": {"x": 0, "y": 0, "width": width, "height": int(h), "scale": 1}}, sid=self.sid, timeout=60)
        import base64
        return Image.open(io.BytesIO(base64.b64decode(r["result"]["data"]))).convert("L")

    def close(self):
        self.b.close(); self.g.close()


def same(a, b, tol=1.2):
    """Two screenshots look the same: about the same height and nearly no pixel changed."""
    from PIL import ImageChops, ImageStat
    if abs(a.height - b.height) > max(8, a.height * 0.004): return False
    h = min(a.height, b.height); d = ImageChops.difference(a.crop((0, 0, a.width, h)), b.crop((0, 0, b.width, h)))
    if ImageStat.Stat(d).mean[0] >= tol: return False
    # and no one part changed much: on a long page a broken section is only a small share of the whole (Algenos reviews
    # 2026-10-30: 0.58 over the page, a whole grid re-laid out)
    return all(ImageStat.Stat(d.crop((0, y, d.width, min(h, y + 400)))).mean[0] < tol * 5 for y in range(0, h, 400))


def merge(site, rel, budget=240):
    site = Path(site); f = site / rel; t0 = time.time()
    text = f.read_text(errors="ignore")
    _, total, _ = apply(text, which=set())
    if not total: return {"sets": 0, "merged": 0, "kept": 0, "seconds": 0}
    tmp = f.with_name(".gs-sizes-" + f.name)
    sh = Shooter()
    try:
        base = {}; ws_ = widths_of(text)
        tmp.write_text(text)
        for k, w in ws_.items(): base[k] = sh.shot(tmp, w)
        def ok(which):
            html, _, n = apply(text, which)
            if not n: return True
            tmp.write_text(html)
            return all(same(base[k], sh.shot(tmp, w)) for k, w in ws_.items())
        good, todo = set(), [list(range(total))]
        while todo and time.time() - t0 < budget:       # all at once; a batch that changes the look is split in two
            batch = todo.pop(0)
            if ok(good | set(batch)): good |= set(batch); continue
            if len(batch) > 1: todo += [batch[:len(batch) // 2], batch[len(batch) // 2:]]
        html, _, n = apply(text, good)
        if n: f.write_text(html)
        return {"sets": total, "merged": n, "kept": total - n, "seconds": round(time.time() - t0, 1)}
    finally:
        sh.close(); tmp.unlink(missing_ok=True)


if __name__ == "__main__":
    a = sys.argv[1:]
    if len(a) == 3 and a[0] == "merge": print(json.dumps(merge(a[1], a[2])))
    elif len(a) == 2 and a[0] == "left": print(json.dumps(copies_left(Path(a[1]).read_text(errors="ignore")), indent=1))
    else: sys.exit(__doc__)
