"""Photos in the hosted builder: WebP files on disk, Unsplash photos hotlinked whenever the site is shown or published.

The site's own files always keep plain local image paths, so the AI and every quality check see ordinary files.
Unsplash's API rules ask apps to show its photos from its own addresses and credit the photographer, so the
builder's preview, editor and published copy get them from images.unsplash.com (same crop, WebP), with the local
copy as a backup that only shows if Unsplash ever stops serving that photo. The credit lives in the builder, where
photos are chosen (the photo panel), as Framer and Webflow do: published sites carry no credit line (2026-10-31).

  webp(site)          every raster image the site uses → WebP (never SVG/GIF/ICO, favicons or app icons);
                      every reference updated; skipped when WebP would not be smaller
  share_jpg(site)     og:image / twitter:image pointing at a WebP get a JPG copy (some apps skip WebP previews)
  scan(site)          match each site photo to the Unsplash candidate it came from; the crop is found by comparing pixels
  resolve(site)       each matched photo's Unsplash address, looked up once (that lookup counts it as used, once)
  rewrite_html / rewrite_css     serve + publish time: Unsplash links, backup, privacy line
  credit(site, rel)   the photographer + Unsplash credit the builder shows for one photo (never on the site itself)
  unrewrite(text)     the editor saves the page it was shown: local paths back, our additions removed

  python3 gsphotos.py finish <site>     webp + share_jpg + scan + resolve (gssite finish runs this)
  python3 gsphotos.py show <site>       which photos are hotlinked
Record: <site>/.grayskills/hotlinks.json
"""
import hashlib, html as _html, json, os, re, sys, time, urllib.parse, urllib.request
from pathlib import Path

from bs4 import BeautifulSoup

SKIP = {".grayskills", "node_modules", ".git", "uploads", "dist-cache", "CLAUDE.md", "AGENTS.md"}
RASTER = {".png", ".jpg", ".jpeg", ".gif", ".bmp", ".tif", ".tiff"}   # .gif since 2026-10-27 (animated ones stay animated)
PHOTO = RASTER | {".webp"}
TEXT = {".html", ".css", ".js", ".json", ".md", ".xml", ".txt", ".webmanifest"}
MAX_W = 2400          # widest a photo is kept (2× a 1200px column; a full-bleed 1440px hero still sharp)
ICONISH = re.compile(r"^(favicon|apple-touch|android-chrome|mstile|safari-pinned|icon-\d|touch-icon)", re.I)
CAND = re.compile(r"^\d+-([\w-]{6,20})\.(jpe?g|png|webp)$", re.I)
UTM = "utm_source=bilvo&utm_medium=referral"     # utm_source = the Unsplash app name (Bilvo, 2026-10-31)
VIA_GATEWAY = os.environ.get("WS_UNSPLASH_GATEWAY") == "1"     # the gateway looks photos up with Bilvo's API key
HOT = "data-gs-hot"


def _hidden(rel):
    return any(x in SKIP or x.startswith(".") for x in Path(rel).parts)


def _files(site, kinds):
    for f in Path(site).rglob("*"):
        rel = f.relative_to(site)
        if f.is_file() and f.suffix.lower() in kinds and not _hidden(rel): yield f, rel.as_posix()


def _sha1(f):
    return hashlib.sha1(Path(f).read_bytes()).hexdigest()


def rec_file(site): return Path(site) / ".grayskills" / "hotlinks.json"


def load(site):
    try: d = json.loads(rec_file(site).read_text())
    except Exception: d = {}
    for k in ("photos", "unsplash", "nomatch"): d.setdefault(k, {})
    return d


def save(site, d):
    f = rec_file(site); f.parent.mkdir(parents=True, exist_ok=True)
    tmp = f.with_suffix(".tmp"); tmp.write_text(json.dumps(d, indent=1)); tmp.replace(f)


# ---------------- WebP ----------------
def _icon_refs(site):
    """Files a page uses as its tab/app icon (rel=icon, apple-touch-icon, manifest icons) or as its share image
    (og:image, twitter:image): they keep their format."""
    out = set()
    for f, rel in _files(site, {".html"}):
        for m in re.finditer(r"<meta\b[^>]*(?:og:image|twitter:image)[^>]*>", f.read_text(errors="replace"), re.I):
            c = re.search(r"content\s*=\s*[\"']([^\"']+)", m.group(0), re.I)
            if c: out.add(Path(urllib.parse.unquote(c.group(1).split("?")[0])).name.lower())
        for m in re.finditer(r"<link\b[^>]*>", f.read_text(errors="replace"), re.I):
            t = m.group(0)
            if re.search(r"rel\s*=\s*[\"'][^\"']*(icon|manifest|mask-icon)", t, re.I):
                h = re.search(r"href\s*=\s*[\"']([^\"']+)", t, re.I)
                if h: out.add(Path(urllib.parse.unquote(h.group(1).split("?")[0])).name.lower())
    for f, rel in _files(site, {".webmanifest", ".json"}):
        if "manifest" in f.name.lower():
            out.update(Path(x).name.lower() for x in re.findall(r"\"src\"\s*:\s*\"([^\"]+)\"", f.read_text(errors="replace")))
    return out


def _ref_rx(name):
    alts = sorted({re.escape(name), re.escape(urllib.parse.quote(name))}, key=len, reverse=True)
    return re.compile(r"(?<![\w.%%-])(?:%s)(?![\w.-])" % "|".join(alts))


def webp(site, keep=None, lock=None):
    """Every raster image the site's pages, styles, scripts or CMS refer to → WebP; references follow. Never breaks a
    link: a file whose name is ambiguous (same name in two folders) or that would not get smaller is left alone, and
    an old file is only removed once nothing mentions it any more.
    The customer may edit while this runs (2026-12-04, bestwebdesigntools: every page was read once at the start and
    those copies written back per image, wiping the edits made meanwhile; holding them all also ran a 2 GB workspace out
    of memory). So each file is read again right before its links change and written at once (under `lock`, the
    builder's edit lock), and only the names a file mentions are kept, never its words."""
    import contextlib
    from PIL import Image, ImageOps
    site = Path(site); lock = lock or contextlib.nullcontext()
    texts = {rel: f for f, rel in _files(site, TEXT)}
    rasters = list(_files(site, RASTER))
    by_name = {}
    for f, rel in rasters: by_name.setdefault(f.name.lower(), []).append(f)
    icons = _icon_refs(site)
    rxs = {f.name: _ref_rx(f.name) for f, _ in rasters}
    users_of = {n: [] for n in rxs}                  # image name → the text files that mention it (one read of each file)
    for rel, tf in texts.items():
        try: t = tf.read_text(errors="replace")
        except OSError: continue
        for n, rx in rxs.items():
            if (n in t or urllib.parse.quote(n) in t) and rx.search(t): users_of[n].append(rel)
        del t
    done, skipped, gone = [], [], []
    for f, rel in rasters:
        name = f.name
        if len(by_name[name.lower()]) > 1 or ICONISH.match(name) or name.lower() in icons or f.stem.endswith("-share"):
            skipped.append(rel); continue
        rx = rxs[name]
        users = users_of.get(name) or []
        if not users: continue                                   # not used by the site: leave it
        dest = f.with_suffix(".webp")
        if dest.exists(): dest = f.with_name(f.stem + "-w.webp")
        if dest.exists(): skipped.append(rel); continue
        tmp = dest.with_suffix(".part.webp")
        try:
            with Image.open(f) as src_im:
                if getattr(src_im, "is_animated", False):     # an animated GIF stays animated (2026-10-27: it froze on frame 1)
                    src_im.save(tmp, "WEBP", save_all=True, quality=80, method=4)
                else:
                    if src_im.format == "JPEG": src_im.draft(None, (MAX_W, MAX_W))   # a 6000px photo decoded at ≥ MAX_W, not in full
                    im = ImageOps.exif_transpose(src_im)
                    alpha = "A" in im.getbands() or "transparency" in im.info     # any see-through key (palette, grey, RGB) 2026-12-01
                    graphic = im.mode in ("P", "1", "L", "LA") or (alpha and max(im.size) <= 1200)
                    im = im.convert("RGBA" if alpha else "RGB")
                    if im.width > MAX_W:                     # never wider than any screen shows it (a 4000px hero came in)
                        im = im.resize((MAX_W, max(1, round(im.height * MAX_W / im.width))), Image.LANCZOS)
                    if graphic: im.save(tmp, "WEBP", lossless=True, method=6)
                    if not graphic or tmp.stat().st_size >= f.stat().st_size * 0.97:   # lossless no smaller: a sharp lossy one
                        im.save(tmp, "WEBP", quality=90 if alpha or graphic else 82, method=6)
                    del im
        except Exception:
            try: tmp.unlink()
            except OSError: pass
            skipped.append(rel); continue
        if tmp.stat().st_size >= f.stat().st_size * 0.97: tmp.unlink(); skipped.append(rel); continue
        tmp.replace(dest)
        for r in users:
            with lock:                                           # the file as it is now, never a copy read earlier
                try: cur = texts[r].read_text(errors="replace")
                except OSError: continue
                new = rx.sub(lambda m: m.group(0).replace(name, dest.name).replace(urllib.parse.quote(name), urllib.parse.quote(dest.name)), cur)
                if new != cur:
                    if keep: keep(texts[r])
                    texts[r].write_text(new)
        gone.append((f, rx, name))
        done.append([rel, dest.relative_to(site).as_posix()])
    # an old file goes only when no file mentions it any more — read fresh, one file at a time (an edit made meanwhile may
    # have put a link to it back)
    if gone:
        left = set(range(len(gone)))
        for tf, _ in _files(site, TEXT):
            if not left: break
            try: t = tf.read_text(errors="replace")
            except OSError: continue
            for i in [i for i in left if (gone[i][2] in t or urllib.parse.quote(gone[i][2]) in t) and gone[i][1].search(t)]: left.discard(i)
            del t
        for i in left:
            try: gone[i][0].unlink()
            except OSError: pass
    # a WebP that came in already but is wider than any screen shows it: made smaller in place (same name, links unchanged)
    for f, rel in _files(site, {".webp"}):
        try:
            im = Image.open(f)
            if getattr(im, "is_animated", False) or im.width <= MAX_W: im.close(); continue
            alpha = "A" in im.getbands()
            small = im.convert("RGBA" if alpha else "RGB").resize((MAX_W, max(1, round(im.height * MAX_W / im.width))), Image.LANCZOS)
            tmp = f.with_suffix(".part.webp"); small.save(tmp, "WEBP", quality=90 if alpha else 82, method=6)
            if tmp.stat().st_size < f.stat().st_size:
                tmp.replace(f); done.append([rel, rel])
            else: tmp.unlink()
        except Exception: skipped.append(rel)
    return {"converted": done, "kept": skipped}


def share_jpg(site, keep=None):
    """A share image (og:image / twitter:image) that is a WebP gets a JPG copy for the link previews."""
    from PIL import Image
    site = Path(site); done = []
    for f, rel in _files(site, {".html"}):
        raw = f.read_text(errors="replace")
        def fix(tag):
            t = tag.group(0)
            if not re.search(r"(og:image|twitter:image)[\"']", t, re.I): return t
            c = re.search(r"(\bcontent\s*=\s*\")([^\"]*)(\")", t, re.I)
            if not c: return t
            src = _html.unescape(c.group(2))
            if re.match(r"^(https?:|data:|//)", src) or not src.lower().split("?")[0].endswith(".webp"): return t
            img = (f.parent / urllib.parse.unquote(src.split("?")[0])).resolve()
            if not img.exists() or site.resolve() not in img.parents: return t
            jpg = img.with_name(img.stem + ("" if img.stem.endswith("-share") else "-share") + ".jpg")
            if not jpg.exists() or jpg.stat().st_mtime < img.stat().st_mtime:
                im = Image.open(img).convert("RGBA"); bg = Image.new("RGB", im.size, (255, 255, 255)); bg.paste(im, mask=im.split()[3])
                if bg.width > 1200: bg = bg.resize((1200, round(bg.height * 1200 / bg.width)), Image.LANCZOS)
                bg.save(jpg, "JPEG", quality=85, optimize=True, progressive=True)
            new = src.split("?")[0]; new = new[: len(new) - len(img.name)] + jpg.name
            done.append(rel); return t[:c.start(2)] + _html.escape(new, quote=True) + t[c.end(2):]
        out = re.sub(r"<meta\b[^>]*>", fix, raw, flags=re.I)
        if out != raw:
            if keep: keep(f)
            f.write_text(out)
    return {"share_jpg": sorted(set(done))}


# ---------------- which site photo is which Unsplash photo ----------------
def _credits(site):
    """candidate file name → (name, photo link) from the skill's photo-fetch credits."""
    out = {}
    for cf in (Path(site) / "credits.json", Path(site) / ".grayskills" / "photo-candidates" / "credits.json"):
        try: ph = json.loads(cf.read_text()).get("photos") or {}
        except Exception: continue
        for k, v in ph.items():
            v = str(v or ""); name, _, link = v.rpartition(" — ")
            out.setdefault(Path(k).name, (name.strip(), link.strip() or v.strip()))
    return out


def candidates(site):
    """Every Unsplash candidate the skill fetched: [(path, id, name, photo link)]."""
    root = Path(site) / ".grayskills" / "photo-candidates"
    if not root.exists(): return []
    cr = _credits(site); out = []
    for f in sorted(root.glob("*/*")):
        m = CAND.match(f.name)
        name, link = cr.get(f.name, ("", ""))
        pid = m.group(1) if m else None
        lm = re.search(r"unsplash\.com/photos/(?:[\w-]*-)?([\w-]{11})/?$", link or "")
        if lm and (not pid or not link.endswith(pid)): pid = lm.group(1)
        if pid and f.suffix.lower() in PHOTO: out.append((f, pid, name, link or "https://unsplash.com/photos/" + pid))
    return out


class _Thumbs:
    def __init__(self): self.c = {}; self.s = {}
    def size(self, f):
        from PIL import Image, ImageOps
        if str(f) not in self.s:
            with Image.open(f) as im: self.s[str(f)] = ImageOps.exif_transpose(im).size
        return self.s[str(f)]
    def fit(self, f, wh):
        from PIL import Image, ImageOps
        key = (str(f), wh)
        if key not in self.c: self.c[key] = ImageOps.exif_transpose(Image.open(f)).convert("L").resize(wh, Image.BILINEAR)
        return self.c[key]
    def get(self, f, k):
        from PIL import Image, ImageOps
        key = (str(f), k)
        if key not in self.c:
            im = ImageOps.exif_transpose(Image.open(f)).convert("L")
            s = k / max(im.size); self.c[key] = (im.resize((max(1, round(im.width * s)), max(1, round(im.height * s))), Image.BILINEAR), im.size)
        return self.c[key]


def _diff(a, b):
    from PIL import ImageChops, ImageStat
    return ImageStat.Stat(ImageChops.difference(a, b)).mean[0]


def match(site_img, cand, th, zoom=False):
    """Where `site_img` sits inside `cand`, or None. Without `zoom` only the largest crop of its shape (any position);
    with `zoom` also tighter crops (a face from a wider photo). Returns (box in candidate pixels, mean difference 0–255)."""
    sw, sh = th.size(site_img); r = sw / sh; cw, ch = th.size(cand)
    bw, bh = (ch * r, ch) if cw / ch > r else (cw, cw / r)
    scales = [0.9 ** i for i in range(1, 13)] if zoom else [1.0]

    def best_at(k, tries):
        ct = th.get(cand, k)[0]; sc = ct.width / cw; out = []
        for s, xs, ys in tries:
            tw, tt = max(1, round(bw * s * sc)), max(1, round(bh * s * sc))
            if min(tw, tt) < 6 or tw > ct.width or tt > ct.height: continue
            st = th.fit(site_img, (tw, tt))
            for y in ys(ct.height - tt, sc):
                for x in xs(ct.width - tw, sc):
                    out.append((_diff(ct.crop((x, y, x + tw, y + tt)), st), s, x / sc, y / sc))
        return sorted(out)[:3]

    every = lambda span, sc: range(0, span + 1, 2 if zoom else 1)
    top = best_at(64, [(s, every, every) for s in scales])
    if not top or top[0][0] > 30: return None
    for k, w, ds in ((256, 8, 1.03), (768, 4, 1.01), (1536, 3, 1.004)):
        tries = []
        for d, s, x, y in (top if k < 1536 else top[:1]):
            near = lambda c, w=w: (lambda span, sc: range(max(0, round(c * sc) - w), min(span, round(c * sc) + w) + 1))
            for s2 in sorted({s, min(1.0, s * ds), s / ds} if zoom else {s}): tries.append((s2, near(x), near(y)))
        top = best_at(k, tries) or top
    d, s, x, y = top[0]
    return [round(x), round(y), round(bw * s), round(bh * s)], round(d, 2)


def _site_photos(site):
    """Raster photos the site's pages or styles use (by file), with their pixel size."""
    from PIL import Image
    site = Path(site); out = {}
    for f, rel in _files(site, PHOTO):
        try:
            with Image.open(f) as im:
                if min(im.size) >= 48 and not f.stem.endswith("-share"): out[rel] = (f, im.size)
        except Exception: pass
    return out


def scan(site):
    """Match every site photo against the Unsplash candidates (cached by file content; the customer's own photos and
    AI images never match, so they stay plain files)."""
    site = Path(site); d = load(site); cands = candidates(site); th = _Thumbs()
    photos = _site_photos(site); seen = set()
    try: picks = {v["file"] for v in json.loads((site / ".grayskills/photo-candidates/_picks.json").read_text()).values()}
    except Exception: picks = set()
    for rel, (f, size) in photos.items():
        sha = _sha1(f); seen.add(rel)
        cur = d["photos"].get(rel)
        if (cur and cur.get("sha1") == sha) or d["nomatch"].get(sha): continue
        d["photos"].pop(rel, None)
        hit = None
        stem = re.sub(r"[^a-z0-9]", "", f.stem.lower())
        # likely ones first: the candidate folder named like this file
        order = sorted(cands, key=lambda c: 0 if re.sub(r"[^a-z0-9]", "", re.sub(r"[#@].*$", "", c[0].parent.name.lower())) in stem else 1)
        likely = [c for c in order if re.sub(r"[^a-z0-9]", "", re.sub(r"[#@].*$", "", c[0].parent.name.lower())) in stem] \
            or [c for c in order if c[0].relative_to(site / ".grayskills/photo-candidates").as_posix() in picks]
        tries = [(c, False) for c in order] + [(c, True) for c in (likely or [])]      # tighter crops: only likely ones (slow)
        for (cf, pid, name, link), zoom in tries:
            if zoom and hit and hit[0] <= 6: break
            try: m = match(f, cf, th, zoom)
            except Exception: m = None
            if m and m[1] <= 14 and (not hit or m[1] < hit[1]):
                cs = th.size(cf)
                hit = (m[1], dict(sha1=sha, id=pid, cand=cf.relative_to(site / ".grayskills" / "photo-candidates").as_posix(),
                                   box=m[0], cand_size=list(cs), size=list(size), diff=m[1]))
                d["unsplash"].setdefault(pid, {})
                if name and not d["unsplash"][pid].get("name"): d["unsplash"][pid]["name"] = name
                d["unsplash"][pid].setdefault("link", link)
                if m[1] <= 4: break
        if hit: d["photos"][rel] = hit[1]
        else: d["nomatch"][sha] = True
    for rel in [r for r in d["photos"] if r not in seen]: d["photos"].pop(rel)
    save(site, d)
    return {"hotlinked": len(d["photos"]), "photos": len(photos)}


# ---------------- Unsplash addresses ----------------
def _public_lookup(pid):
    """No API key here: Unsplash's own download link answers with the photo's address and counts one download,
    which is the 'used on a site' report Unsplash asks for. Done once per photo the site really uses. (curl: Python's
    own requests get Unsplash's bot check.) Bilvo's API key on the gateway is the proper route; this is the backup."""
    import subprocess
    try:
        loc = subprocess.run(["curl", "-s", "-m", "15", "-o", "/dev/null", "-w", "%{redirect_url}",
                              "https://unsplash.com/photos/%s/download" % pid], capture_output=True, text=True, timeout=20).stdout.strip()
    except Exception: return None
    u = urllib.parse.urlsplit(loc or ""); q = urllib.parse.parse_qs(u.query)
    if u.scheme != "https" or u.netloc not in ("images.unsplash.com", "plus.unsplash.com"): return None   # bot check / gone
    raw = "%s://%s%s" % (u.scheme, u.netloc, u.path) + ("?ixid=" + q["ixid"][0] if q.get("ixid") else "")
    return {"raw": raw, "via": "public", "tracked": time.time()}


def _dims(raw):
    url = raw + ("&" if "?" in raw else "?") + "fm=json"
    with urllib.request.urlopen(urllib.request.Request(url, headers={"User-Agent": "Bilvo builder"}), timeout=15) as r:
        j = json.loads(r.read())
    return int(j["PixelWidth"]), int(j["PixelHeight"])


def pending(site):
    d = load(site)
    return sorted({p["id"] for p in d["photos"].values() if not d["unsplash"].get(p["id"], {}).get("raw")
                   and not d["unsplash"].get(p["id"], {}).get("error")})


def set_meta(site, meta):
    """From the gateway (Bilvo's API key): {id: {raw, w, h, name, profile, link, tracked} | {error}}."""
    d = load(site)
    for pid, m in (meta or {}).items():
        if not re.fullmatch(r"[\w-]{6,20}", str(pid)) or not isinstance(m, dict): continue
        cur = d["unsplash"].setdefault(pid, {})
        for k in ("raw", "name", "profile", "link", "error"):
            if isinstance(m.get(k), str) and len(m[k]) < 500: cur[k] = m[k]
        for k in ("w", "h", "tracked"):
            if isinstance(m.get(k), (int, float)): cur[k] = m[k]
        if cur.get("raw") and not re.match(r"^https://images\.unsplash\.com/", cur["raw"]): cur.pop("raw")
        cur["via"] = "api"
    save(site, d)
    return {"ok": True}


def resolve(site):
    """Fill in each used photo's Unsplash address and size. With Bilvo's API key the gateway does it
    (photos_pending in the workspace status); without one, Unsplash's public download link is used."""
    d = load(site); n = 0
    for pid in sorted({p["id"] for p in d["photos"].values()}):
        u = d["unsplash"].setdefault(pid, {})
        if not u.get("raw"):
            if VIA_GATEWAY and not u.get("error"): continue
            try: r = _public_lookup(pid); time.sleep(0.5)
            except Exception: r = None
            if not r: continue
            u.update(r)
        if not u.get("w"):
            try: u["w"], u["h"] = _dims(u["raw"])
            except Exception: continue
        n += 1
    save(site, d)
    return {"resolved": n}


def finish(site, keep=None):
    out = {"webp": webp(site, keep), "share": share_jpg(site, keep)}
    try: out["scan"] = scan(site); out["resolve"] = resolve(site)
    except Exception as e: out["photos_error"] = repr(e)[:200]
    return out


# ---------------- serve / publish ----------------
def ready(d):
    """local path → Unsplash link details, for photos that are fully looked up (anything else stays a plain file)."""
    out = {}
    for rel, p in d["photos"].items():
        u = d["unsplash"].get(p["id"]) or {}
        if not (u.get("raw") and u.get("w") and u.get("h")) or not u["raw"].startswith("https://images.unsplash.com/"): continue
        out[rel] = (p, u)
    return out


def link(p, u):
    cw, ch = p["cand_size"]; k = u["w"] / cw
    x, y, w, h = [round(v * k) for v in p["box"]]
    x = min(max(0, x), u["w"] - 1); y = min(max(0, y), u["h"] - 1); w = min(w, u["w"] - x); h = min(h, u["h"] - y)
    W, H = p["size"]
    q = "rect=%d,%d,%d,%d&w=%d&h=%d&fit=crop&fm=webp&q=50" % (x, y, w, h, W, H)
    return u["raw"] + ("&" if "?" in u["raw"] else "?") + q


def _var(rel): return "--gs-ph-" + hashlib.sha1(rel.encode()).hexdigest()[:8]


def _site_rel(base_rel, ref):
    """A reference inside `base_rel` (a page or stylesheet, site-relative) → the site-relative file it points at."""
    ref = _html.unescape(ref).strip()
    if not ref or re.match(r"^([a-z][\w+.-]*:|//|#)", ref, re.I): return None
    path = urllib.parse.unquote(ref.split("#")[0].split("?")[0])
    if not path: return None
    full = os.path.normpath(path.lstrip("/") if path.startswith("/") else os.path.join(os.path.dirname(base_rel), path))
    return None if full.startswith("..") else Path(full).as_posix()


_URL = re.compile(r"url\(\s*(['\"]?)([^'\")]+)\1\s*\)", re.I)


def rewrite_css(text, base_rel, d=None, R=None, used=None):
    """url(local photo) → var(--gs-ph-…, url(local photo)): the page defines the variable as the Unsplash link, and the
    original url() stays as the fallback wherever the variable is missing."""
    R = R if R is not None else ready(d)
    def sub(m):
        rel = _site_rel(base_rel, m.group(2))
        if rel not in R: return m.group(0)
        if used is not None: used.add(rel)
        return "var(%s, %s)" % (_var(rel), m.group(0))
    return _URL.sub(sub, text)


def credit(site, rel):
    """One site photo's credit for the builder's photo panel: {name, profile, photo, unsplash} (links carry Bilvo's UTM,
    as Unsplash asks), or {} when the file isn't an Unsplash photo."""
    d = load(site); p = d["photos"].get(rel)
    if not p: return {}
    u = d["unsplash"].get(p["id"]) or {}
    utm = lambda h: h + ("&" if "?" in h else "?") + UTM
    photo = u.get("link") or "https://unsplash.com/photos/" + p["id"]
    return {"name": u.get("name") or "", "profile": utm(u.get("profile") or photo), "photo": utm(photo), "unsplash": utm("https://unsplash.com/")}


_FALLBACK = ("(function(){var m=%s,d=document.documentElement;function t(){var u={};[].forEach.call(document.querySelectorAll('*'),"
             "function(e){['','::before','::after'].forEach(function(p){var b=getComputedStyle(e,p||null).backgroundImage;for(var k in m)"
             "if(b&&b.indexOf(m[k][0])>=0)u[k]=1})});Object.keys(u).forEach(function(k){var i=new Image();i.onerror=function(){"
             "d.style.setProperty(k,'url(\"'+new URL(m[k][1],document.baseURI).href+'\")')};i.src=m[k][0]})}if(document.readyState==='complete')t();"
             "else addEventListener('load',t)})();")
IMG_ERR = "this.onerror=null;this.removeAttribute('srcset');this.src=this.getAttribute('data-gs-local')"


def rewrite_html(text, page_rel, site, d=None):
    """The page as the builder shows and publishes it: Unsplash links for Unsplash photos (local file as the
    backup), and the Unsplash line on a privacy page. Returns the text unchanged when the page uses
    no hotlinked photo."""
    d = d or load(site); R = ready(d)
    if not R: return text
    soup = BeautifulSoup(text, "html.parser"); used = set(); bg = set()
    for img in soup.find_all(["img", "source"]):
        if img.find_parent("template"): continue
        if img.name == "img":
            rel = _site_rel(page_rel, img.get("src") or "")
            if rel in R:
                p, u = R[rel]; used.add(rel)
                img["data-gs-local"] = img["src"]; img["src"] = link(p, u)
                if img.get("srcset"): img["data-gs-srcset"] = img["srcset"]; del img["srcset"]
                if not img.get("onerror"): img["onerror"] = IMG_ERR
        else:
            ss = (img.get("srcset") or "").strip()
            rel = _site_rel(page_rel, ss.split()[0]) if ss and "," not in ss else None
            if rel in R:
                p, u = R[rel]; used.add(rel); img["data-gs-local-srcset"] = ss; img["srcset"] = link(p, u)
    for el in soup.find_all(style=True):
        if "url(" in el["style"]: el["style"] = rewrite_css(el["style"], page_rel, R=R, used=bg)
    for st in soup.find_all("style"):
        if st.string and "url(" in st.string: st.string = rewrite_css(st.string, page_rel, R=R, used=bg)
    for ln in soup.find_all("link", href=True):          # photos the page's own stylesheets use (one @import level)
        if "stylesheet" not in " ".join(ln.get("rel") or []): continue
        css = _site_rel(page_rel, ln["href"])
        for c in [css] + _imports(site, css):
            f = Path(site) / c if c else None
            if f and f.is_file(): rewrite_css(f.read_text(errors="replace"), c, R=R, used=bg)
    privacy = bool(re.search(r"privacy", page_rel, re.I))
    if not used and not bg and not privacy: return text
    head = soup.find("head") or soup
    if bg:
        root = ";".join('%s:url("%s")' % (_var(r), link(*R[r])) for r in sorted(bg))
        s = soup.new_tag("style", attrs={HOT: "vars"}); s.string = ":root{%s}" % root; head.append(s)
        m = {_var(r): [link(*R[r]), os.path.relpath(r, os.path.dirname(page_rel) or ".")] for r in sorted(bg)}
        sc = soup.new_tag("script", attrs={HOT: "fallback"}); sc.string = _FALLBACK % json.dumps(m); head.append(sc)
    if privacy: _privacy(soup)
    return str(soup)


def _imports(site, css):
    f = Path(site) / css if css else None
    if not f or not f.is_file(): return []
    return [r for r in (_site_rel(css, m) for m in re.findall(r"@import\s+(?:url\()?\s*['\"]?([^'\")\s;]+)", f.read_text(errors="replace"))) if r]


def _privacy(soup):
    host = soup.find("main") or soup.find("article") or soup.body
    if not host: return
    last = ([p for p in host.find_all("p") if not p.find_parent("footer")] or [None])[-1]
    tag = BeautifulSoup('<p %s="privacy">This site shows photos hosted by Unsplash. When a photo loads, Unsplash may record that it '
                        'was viewed. See <a href="https://unsplash.com/privacy">Unsplash\'s privacy policy</a>.</p>' % HOT, "html.parser").p
    if last: last.insert_after(tag)
    else: host.append(tag)


def unrewrite(text):
    """The editor saves the page it was shown (with Unsplash links): put the local files back, drop our additions."""
    # only our own marks need the page read: a hotlinked photo's local file (data-gs-local, data-gs-local-srcset), our added
    # parts (HOT) and photo placeholders (--gs-ph-). Every other save is kept as the browser wrote it (a page with no marks
    # was always kept so): reading + rewriting a 3 MB page took 0.7 s of every save (a big site, 2026-12-06)
    if HOT not in text and "data-gs-local" not in text and "--gs-ph-" not in text: return text
    soup = BeautifulSoup(text, "html.parser")
    for el in soup.find_all(attrs={HOT: True}): el.decompose()
    for img in soup.find_all(attrs={"data-gs-local": True}):
        loc = img["data-gs-local"]; del img["data-gs-local"]
        if str(img.get("src", "")).startswith("https://images.unsplash.com/"):      # unless the customer replaced it
            img["src"] = loc
            if img.get("data-gs-srcset"): img["srcset"] = img["data-gs-srcset"]
        if img.get("data-gs-srcset"): del img["data-gs-srcset"]
        if img.get("onerror") == IMG_ERR: del img["onerror"]
    for s in soup.find_all(attrs={"data-gs-local-srcset": True}):
        if str(s.get("srcset", "")).startswith("https://images.unsplash.com/"): s["srcset"] = s["data-gs-local-srcset"]
        del s["data-gs-local-srcset"]
    for el in soup.find_all(style=True): el["style"] = _unvar(el["style"])
    for st in soup.find_all("style"):
        if st.string and "--gs-ph-" in st.string: st.string = _unvar(st.string)
    return str(soup)


def _unvar(t):
    return re.sub(r"var\(--gs-ph-[0-9a-f]{8},\s*(url\((?:[^()]|\([^)]*\))*\))\)", r"\1", t)


def publish(site_copy, d):
    """Rewrite a copy of the site (the zip / hosting upload) in place. `d` = the original site's record (copies leave
    .grayskills out)."""
    site_copy = Path(site_copy); R = ready(d)
    if not R: return {"hotlinked": 0}
    n = 0
    for f, rel in _files(site_copy, {".html", ".css"}):
        if Path(rel).name.startswith("_"): continue
        t = f.read_text(errors="replace")
        out = rewrite_html(t, rel, site_copy, d) if f.suffix == ".html" else rewrite_css(t, rel, R=R)
        if out != t: f.write_text(out); n += 1
    return {"hotlinked": len(R), "files": n}


if __name__ == "__main__":
    if len(sys.argv) < 3 or sys.argv[1] not in ("finish", "show"): sys.exit(__doc__)
    s = Path(sys.argv[2]).resolve()
    if sys.argv[1] == "finish": print(json.dumps(finish(s)))
    else:
        d = load(s)
        for rel, p in sorted(d["photos"].items()):
            u = d["unsplash"].get(p["id"], {})
            print("%-40s %s  diff %.1f  %s" % (rel, p["id"], p["diff"], u.get("name") or "(no name)") + ("" if u.get("raw") else "  (not looked up yet)"))
