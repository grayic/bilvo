#!/usr/bin/env python3
"""Page speed for every published site (2026-11-14: "every website user builds using AI or manually are fully page
speed optimized and by default it should solve most of the issues and score 90+ on both desktop and mobile").

Runs on the PUBLISHED COPY only (the /__zip bundle every host gets: bilvo.live, own domain, FTP, Cloudflare, …), so the
customer's own files and the editor never change. What Lighthouse measured on live Bilvo sites (2026-11-14: phone 63-77,
desktop 75-87; the hero photo alone 800 KB on a phone, LCP 11 s) and what this fixes, free and automatic:
- photos: each big photo gets smaller copies (480-2048 px, WebP) and srcset/sizes, so a phone downloads a phone-sized
  photo; very heavy originals are re-compressed; width/height for no layout jumps; the first photo loads first
  (fetchpriority=high), every other photo waits until it's near the screen (loading=lazy, decoding=async)
- scripts: the motion scripts no longer hold up the first paint (defer)
- styles: comments and spaces stripped from the site's own stylesheets
- fonts: Google Fonts get the early connection + display=swap
Made copies are kept in <site>/.grayskills/speed/ so a later publish reuses them (a publish stays fast).

  python3 /opt/gsws/gsspeed.py <published copy folder> [<site folder for the cache>]
"""
import contextlib, hashlib, io, json, os, re, shutil, sys, threading, time
from pathlib import Path

WIDTHS = (480, 828, 1200, 1600, 2048)
MIN_BYTES = 30_000            # small photos and icons stay as they are (no size written, nothing done)
# Smaller copies only for a photo this heavy (2026-12-05: "If a photo is under 100kb, why are we even bothering?").
# A phone saves little on a lighter one, and each copy is one more file of the published site (a big customer site:
# ~3,280 copies at 30 KB, ~1,340 at 100 KB). A lighter photo still gets its width and height.
COPY_MIN_BYTES = int(os.environ.get("GS_COPY_MIN_KB", "100")) * 1000
HEAVY = 350_000               # an original this heavy is re-compressed (same name, same size in pixels)
MAX_W = 2400                  # nobody's screen needs more
# Photo work per publish (2026-12-05, a big customer site: the first publish of 654 pages made ~2,900 smaller copies
# one by one, 190 s of a 248 s publish, and the hosting server gives up after 180 s). Copies are made by a few workers at
# once, for at most PHOTO_BUDGET seconds; a photo not done by then is published as it is this time (no srcset, never a broken
# one) and finished in the background right after, so the next publish only copies it.
PHOTO_BUDGET = float(os.environ.get("GS_PHOTO_BUDGET", "60"))
PHOTO_JOBS = max(1, int(os.environ.get("GS_PHOTO_JOBS", "3")))
RASTER = (".jpg", ".jpeg", ".png", ".webp")
# What a host takes (the server's publish check: 4,000 files, 500 MB since 2026-12-05, was 300). The site's own files always go; the smaller photo
# copies made here only while the published copy stays inside that (2026-12-05, a big customer site: 1,895 files of
# its own + ~2,950 copies = 4,849 files, "This site is too big to publish"). When they don't all fit, the biggest photos get
# theirs first and the rest go out as they are (no srcset, never a broken one).
PUB_MAX_FILES = int(os.environ.get("GS_PUBLISH_MAX_FILES", "4000"))
PUB_MAX_BYTES = int(os.environ.get("GS_PUBLISH_MAX_MB", "500")) << 20     # = gateway hosting.PUB_MAX_MB
PUB_ROOM_FILES, PUB_ROOM_BYTES = 40, 8 << 20     # kept free for what is made after the count (trimmed styles, the zip's own)
DEFER_RX = re.compile(r"(^|/)motion/[\w.-]+\.js$|(^|/)[\w-]*motion[\w.-]*\.js$")


def _local(src):
    s = (src or "").strip()
    if not s or re.match(r"(?i)^(https?:|//|data:|blob:)", s): return None
    return s.split("#")[0].split("?")[0]


IMGTAG_RX = re.compile(r"""<img\b(?:[^>"']|"[^"]*"|'[^']*')*>""", re.I)   # a ">" inside a quoted value stays in the tag
ATTR_RX = re.compile(r"""([^\s=>/"']+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>"']+)))?""")


def _tag_attrs(tag):
    """An <img> tag's attributes, read one after another (" src=" inside another attribute's value is never taken)."""
    out = {}
    for m in ATTR_RX.finditer(tag, 4):
        k = m.group(1).lower()
        if k not in out: out[k] = next((g for g in m.groups()[1:] if g is not None), "")
    return out
IMGREF_RX = re.compile(r"""(?<![\w-])(?:src|poster)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>"']+))""", re.I)


def _img_refs(raw):
    """Every src / poster address a page names, quoted or not, as the page reader decodes it (&amp; → &)."""
    import html as _h
    return [_h.unescape(next(g for g in m.groups() if g is not None)) for m in IMGREF_RX.finditer(raw)]


def _code_sig():
    """This code and the component clean-up it runs: a new version works every page again."""
    h = hashlib.sha1()
    for f in (Path(__file__), Path(__file__).with_name("gscomp.py"), Path(__file__).with_name("gsmenu.py")):
        try: h.update(f.read_bytes())
        except OSError: h.update(b"-")
    try:
        import bs4, PIL; h.update(("%s %s" % (bs4.__version__, PIL.__version__)).encode())
    except Exception: pass
    return h.hexdigest()


PART_RX = re.compile(r"""<([a-zA-Z][\w-]*)\b[^>]*?\bdata-gs-part\s*=\s*["'][^"']+["'][^>]*>""")
SECTION_RX = re.compile(r"""\bdata-gs-section\b(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>"']+)))?""")
HIDDEN_RX = re.compile(r"(?is)<(script|style|template|textarea)\b.*?</\1\s*>|<!--.*?-->")


def _sections(text):
    """[(position, name)] of every section mark in the page's own tags (never text inside scripts, styles or comments)."""
    masked = HIDDEN_RX.sub(lambda m: " " * len(m.group(0)), text)
    return [(m.start(), m.group(1) or m.group(2) or m.group(3) or "") for m in SECTION_RX.finditer(masked)]
PART_NO = re.compile(r"(?i)<(script|style|link|video|audio|noscript|template|meta|head|body|html|source|track|textarea|pre)\b|fetchpriority|<!--|<!\[CDATA")
VOID = {"img", "input", "br", "hr", "meta", "link", "source", "embed", "area", "col", "wbr", "track", "param", "base"}


def _part_mark(i): return "<!--gs-shared-part-%d-->" % i


def _take_parts(raw):
    """The page's shared parts (data-gs-part, outermost only) taken out and left as a mark (2026-11-18). A part is taken
    out only when working it on its own gives exactly what working it inside the page gives: no scripts, styles, videos
    or first-photo hints in it, and never the page's first content section (that holds the photo that loads first).
    → (page text with marks, [part text…])."""
    out, frags, pos = [], [], 0
    first_sec = next((at for at, nm in _sections(raw) if not re.match(r"(?i)^(header|nav|menu)", nm)), None)
    for m in PART_RX.finditer(raw):
        if m.start() < pos: continue                        # inside a part already taken
        tag = m.group(1).lower()
        if tag in VOID or m.group(0).endswith("/>"): continue
        depth, end = 0, None
        for t in re.finditer(r"(?i)<(/?)%s(?=[\s/>])[^>]*>" % re.escape(tag), raw[m.start():]):   # <nav>, never <nav-item>
            if t.group(1): depth -= 1
            elif not t.group(0).endswith("/>"): depth += 1
            if depth == 0: end = m.start() + t.end(); break
        if end is None: continue
        frag = raw[m.start():end]
        if PART_NO.search(frag) or "<!--gs-shared-part-" in frag: continue
        if any(not re.match(r"(?i)^(header|nav|menu)", nm) for _, nm in _sections(frag)) and (first_sec is None or first_sec >= m.start()): continue
        if frag.count("<") != frag.count(">"): continue   # a "<" in text or an attribute: left in the page
        out.append(raw[pos:m.start()]); out.append(_part_mark(len(frags))); frags.append(frag); pos = end
    if not frags: return raw, []
    out.append(raw[pos:])
    return "".join(out), frags


def _ph(k): return "gs-trim-%d.placeholder.css" % k


def _attr(v):
    """A link address as the page writes it (the same escaping BeautifulSoup gives an attribute)."""
    return v.replace("&", "&amp;").replace("<", "&lt;").replace(">", "&gt;")


def _cache_key(data, w): return hashlib.sha1(data).hexdigest()[:16] + "-w%d" % w


def _put(dest, data):
    """Written whole or not at all: another worker (or the background finish) never reads half a copy."""
    tmp = dest.with_name(dest.name + ".%d-%d.tmp" % (os.getpid(), threading.get_ident()))
    tmp.write_bytes(data); os.replace(tmp, dest)


def _rc_name(data, suffix): return hashlib.sha1(data).hexdigest()[:16] + "-rc" + suffix.lower()


def _rc_encode(data, suffix):
    """A very heavy photo re-compressed (same format, at most MAX_W wide) → bytes, or None when it isn't worth it."""
    from PIL import Image
    try:
        im = Image.open(io.BytesIO(data)); im.load()
        if im.width > MAX_W: im = im.resize((MAX_W, round(im.height * MAX_W / im.width)), Image.LANCZOS)
        buf = io.BytesIO(); fmt = {".jpg": "JPEG", ".jpeg": "JPEG", ".png": "PNG", ".webp": "WEBP"}[suffix.lower()]
        if fmt == "JPEG": im.convert("RGB").save(buf, fmt, quality=80, optimize=True, progressive=True)
        elif fmt == "WEBP": im.save(buf, fmt, quality=80, method=4)
        else: im.save(buf, fmt, optimize=True)
        if buf.tell() < len(data) * 0.9: return buf.getvalue()
    except Exception: pass
    return None


def _copy_encode(im, W, H, w):
    """One smaller WebP copy, w pixels wide → bytes."""
    from PIL import Image
    v = im.convert("RGBA" if im.mode in ("RGBA", "LA", "P") else "RGB").resize((w, max(1, round(H * w / W))), Image.LANCZOS)
    buf = io.BytesIO(); v.save(buf, "WEBP", quality=80, method=4)
    return buf.getvalue()


def _copy_name(img_path, w):
    """A smaller copy's file name: the photo's own name AND kind (2026-12-05 review: "a.jpg" and "a.png" in one folder shared
    "a-w480.webp", and a customer's own "team-w480.webp" became team.jpg's phone picture), with a mark of Bilvo's own."""
    return "%s.%s.gsw%d.webp" % (img_path.stem, img_path.suffix.lstrip(".") or "img", w)     # case kept: a.JPG ≠ a.jpg


def _variants(img_path, out_dir, rel, cache, made):
    """→ ([(rel_url, width)], natural (w, h)) — smaller WebP copies beside the photo in the published copy."""
    from PIL import Image
    data = img_path.read_bytes()
    # remembered (2026-11-18, the owner "It still took around 30-60 sec to update"): this photo's size and its smaller copies
    # are kept in the cache, so a later publish copies them without opening the photo (an animated WebP took ~0.5 s each)
    meta = cache / (hashlib.sha1(data).hexdigest()[:16] + "-size.txt") if cache else None
    try: W, H = (int(x) for x in meta.read_text().split()) if meta and meta.exists() else (0, 0)
    except (OSError, ValueError): W = H = 0
    if W and H:
        out = []
        for w in WIDTHS:
            if w >= W * 0.92: break
            name = _copy_name(img_path, w); dest = img_path.with_name(name)
            ck = cache / (_cache_key(data, w) + ".webp")
            if not dest.exists():
                if not ck.exists(): out = None; break          # a copy went missing: made again below
                shutil.copyfile(ck, dest)
            out.append((str(Path(rel).with_name(name)), w))
        if out is not None: return out, (W, H)
    try:
        im = Image.open(io.BytesIO(data)); im.load()
    except Exception: return [], None
    W, H = im.size
    if meta:
        try: meta.parent.mkdir(parents=True, exist_ok=True); _put(meta, ("%d %d" % (W, H)).encode())
        except OSError: pass
    out = []
    for w in WIDTHS:
        if w >= W * 0.92: break
        name = _copy_name(img_path, w)
        dest = img_path.with_name(name)
        ck = cache / (_cache_key(data, w) + ".webp") if cache else None
        if not dest.exists():
            if ck and ck.exists(): shutil.copyfile(ck, dest)
            else:
                b_ = _copy_encode(im, W, H, w); dest.write_bytes(b_)
                if ck:
                    try: ck.parent.mkdir(parents=True, exist_ok=True); _put(ck, b_)
                    except OSError: pass
                made[0] += 1
        out.append((str(Path(rel).with_name(name)), w))
    return out, (W, H)


def _copy_need(f, cache=None):
    """→ (number of smaller copies this photo gets, their bytes): exact from the cache when they were made before, else a
    rough guess on the high side."""
    from PIL import Image
    try: data = f.read_bytes()
    except OSError: return 0, 0
    if cache is not None and len(data) >= HEAVY:
        ck = cache / _rc_name(data, f.suffix)
        try: data = ck.read_bytes() if ck.exists() else data
        except OSError: pass
    W = 0
    if cache is not None:
        try: W = int((cache / (hashlib.sha1(data).hexdigest()[:16] + "-size.txt")).read_text().split()[0])
        except (OSError, ValueError, IndexError): W = 0
    if not W:
        try:
            with Image.open(io.BytesIO(data)) as im: W = im.size[0]
        except Exception: return 0, 0
        if len(data) >= HEAVY and W > MAX_W: W = MAX_W        # a heavy one is made at most MAX_W wide first
    n, b = 0, 0
    for w in WIDTHS:
        if w >= W * 0.92: break
        n += 1; ck = (cache / (_cache_key(data, w) + ".webp")) if cache is not None else None
        try: b += ck.stat().st_size if ck is not None and ck.exists() else int(len(data) * (w / W) ** 2 * 1.3) + 4096
        except OSError: b += int(len(data) * (w / W) ** 2 * 1.3) + 4096
    return n, b


def _copy_count(f):
    """How many smaller copies this photo gets, from its header (on the high side for a heavy one: the copies of the original
    width, never fewer than after re-compressing)."""
    from PIL import Image
    try:
        with Image.open(f) as im: W = im.size[0]
    except Exception: return len(WIDTHS)
    return sum(1 for w in WIDTHS if w < W * 0.92)


def _rc_ready(f, cache):
    """Re-compressing this photo costs nothing now (light, or done / found not worth it before)."""
    try: data = f.read_bytes()
    except OSError: return True
    if len(data) < HEAVY or cache is None: return len(data) < HEAVY or cache is None
    ck = cache / _rc_name(data, f.suffix)
    return ck.exists() or ck.with_name(ck.name + ".no").exists()


def _natural(f, cache):
    """A photo's (width, height) without decoding it: the cache's note, else the file's header. None when unknown."""
    from PIL import Image
    try:
        data = f.read_bytes()
        if cache is not None:
            try: return tuple(int(x) for x in (cache / (hashlib.sha1(data).hexdigest()[:16] + "-size.txt")).read_text().split()[:2])
            except (OSError, ValueError): pass
        with Image.open(io.BytesIO(data)) as im: return im.size
    except Exception: return None


def copy_plan(pub, cands, cache=None, max_files=None, max_bytes=None, extra_bytes=0, refs=None):
    """Which photos get smaller copies so the published copy stays inside the host's limit. → (allowed set of str(path) or
    None when every photo fits, files the copies take, files the published copy has now)."""
    import gscms
    max_files = PUB_MAX_FILES if max_files is None else max_files
    max_bytes = PUB_MAX_BYTES if max_bytes is None else max_bytes
    have = [pub / r for r in gscms.publish_files(pub)]
    n_now = len(have); b_now = extra_bytes
    for x in have:
        try: b_now += x.stat().st_size
        except OSError: pass
    sizes = 0
    for f in cands:
        try: sizes += f.stat().st_size
        except OSError: pass
    if b_now + int(sizes * len(WIDTHS) * 1.3) + 4096 * len(WIDTHS) * len(cands) + PUB_ROOM_BYTES <= max_bytes:
        # the bytes fit whatever the copies are (most sites): the files counted from each photo's header only, no photo read
        n_c = sum(_copy_count(f) for f in cands)
        if n_now + n_c + PUB_ROOM_FILES <= max_files: return None, n_c, n_now
    needs = [(f,) + _copy_need(f, cache) for f in cands]
    if n_now + sum(n for _, n, _ in needs) + PUB_ROOM_FILES <= max_files and b_now + sum(b for _, _, b in needs) + PUB_ROOM_BYTES <= max_bytes:
        return None, sum(n for _, n, _ in needs), n_now
    room_f, room_b, allowed, used_f = max_files - PUB_ROOM_FILES - n_now, max_bytes - PUB_ROOM_BYTES - b_now, set(), 0
    def big(x):
        try: return -x[0].stat().st_size
        except OSError: return 0
    # the photos most pages show first (a header photo on every page, a list's cards), then the heaviest
    for f, n, b in sorted(needs, key=lambda x: (-(refs or {}).get(str(x[0]), 1), big(x), str(x[0]))):
        if not n: allowed.add(str(f)); continue                   # too small for copies: as before (its size still written)
        if n <= room_f and b <= room_b: allowed.add(str(f)); room_f -= n; room_b -= b; used_f += n
    return allowed, used_f, n_now


def _recompress(img_path, cache):
    """A very heavy photo: same name and format, sensible quality and at most MAX_W wide."""
    data = img_path.read_bytes()
    if len(data) < HEAVY: return False
    ck = cache / _rc_name(data, img_path.suffix) if cache else None
    if ck and ck.exists(): img_path.write_bytes(ck.read_bytes()); return True
    no = ck.with_name(ck.name + ".no") if ck else None     # tried before and not worth it: never decoded again (2026-11-18)
    if no and no.exists(): return False
    new = _rc_encode(data, img_path.suffix)
    if new is not None:
        img_path.write_bytes(new)
        if ck:
            try: ck.parent.mkdir(parents=True, exist_ok=True); _put(ck, new)
            except OSError: pass
        return True
    if no:
        try: no.parent.mkdir(parents=True, exist_ok=True); no.write_text("")
        except OSError: pass
    return False


BIG_PIXELS = 24_000_000                   # ~96 MB once opened (RGBA): such photos are opened one at a time
_BIG_LOCK = threading.Lock()
_MADE_LOCK = threading.Lock()


def _photo_ready(f, cache):
    """Everything this photo needs at publish is in the cache already (re-compressed or "not worth it", its size, each
    smaller copy): the publish only copies files for it, it never decodes or encodes."""
    try: data = f.read_bytes()
    except OSError: return True
    if len(data) < max(MIN_BYTES, COPY_MIN_BYTES): return True
    if len(data) >= HEAVY:
        ck = cache / _rc_name(data, f.suffix)
        if ck.exists():
            try: data = ck.read_bytes()
            except OSError: return False
        elif not ck.with_name(ck.name + ".no").exists(): return False
    if (cache / (hashlib.sha1(data).hexdigest()[:16] + "-bad")).exists(): return True    # cannot be opened: as it is, like before
    try: W, _H = (int(x) for x in (cache / (hashlib.sha1(data).hexdigest()[:16] + "-size.txt")).read_text().split())
    except (OSError, ValueError): return False
    return all((cache / (_cache_key(data, w) + ".webp")).exists() for w in WIDTHS if w < W * 0.92)


def _warm(f, cache, made=None, t_end=None, rc_only=False):
    """This photo's re-compressed version, size and smaller copies made into the cache only (never into a published copy).
    rc_only: the re-compressed version only (a photo left without copies)."""
    from PIL import Image
    data = f.read_bytes()
    if len(data) < max(MIN_BYTES, COPY_MIN_BYTES): return
    cache.mkdir(parents=True, exist_ok=True)
    if len(data) >= HEAVY:
        ck = cache / _rc_name(data, f.suffix); no = ck.with_name(ck.name + ".no")
        if ck.exists(): data = ck.read_bytes()
        elif not no.exists():
            new = _rc_encode(data, f.suffix)
            if new is not None: _put(ck, new); data = new
            else: no.write_text("")
    if rc_only: return
    key = hashlib.sha1(data).hexdigest()[:16]
    bad = cache / (key + "-bad")          # the photo library cannot open or copy it: marked so no publish waits on it again
    try: im = Image.open(io.BytesIO(data)); W, H = im.size
    except Exception: _put(bad, b""); return
    big = W * H > BIG_PIXELS              # a very big photo takes a lot of memory once opened: one at a time
    with (_BIG_LOCK if big else contextlib.nullcontext()):
        if big and t_end is not None and time.time() >= t_end: return     # waited past the publish's time: done later
        try: im.load()
        except MemoryError: return            # short of memory now, not a broken photo: tried again later
        except Exception: _put(bad, b""); return
        meta = cache / (key + "-size.txt")
        for w in WIDTHS:
            if w >= W * 0.92: break
            ck = cache / (_cache_key(data, w) + ".webp")
            if not ck.exists():
                try: b_ = _copy_encode(im, W, H, w)
                except (ValueError, TypeError): _put(bad, b""); return     # a kind of photo the copier can't take (never a passing error)
                _put(ck, b_)
                if made is not None:
                    with _MADE_LOCK: made[0] += 1
        del im
    if not meta.exists(): _put(meta, ("%d %d" % (W, H)).encode())     # last: "ready" only once every copy is there


def warm_all(files, cache, budget=None, jobs=PHOTO_JOBS, made=None):
    """_warm for many photos, a few at once (the photo library releases Python's lock while it resizes and encodes), for
    at most budget seconds (None: all). → (done, left) — photos still to do when the time ran out."""
    todo = [f for f in files if not _photo_ready(f, cache)]
    if not todo: return 0, 0
    t_end = None if budget is None else time.time() + budget
    q, lock, done = list(reversed(todo)), threading.Lock(), [0]

    def worker():
        while t_end is None or time.time() < t_end:
            with lock:
                if not q: return
                f = q.pop()
            try: _warm(f, cache, made, t_end)
            except Exception as e: print("[speed] photo", f.name, repr(e)[:100], file=sys.stderr)
            with lock: done[0] += 1
    ts = [threading.Thread(target=worker, daemon=True) for _ in range(min(jobs, len(todo)))]
    for t_ in ts: t_.start()
    for t_ in ts: t_.join()
    return done[0], len(q)


def finish_later(files, cache, rc_only=()):
    """The photos a publish ran out of time for, made in the background right after (low priority, one at a time per site),
    so the next publish only copies them. Copies of the files go along: the published copy is deleted after the zip."""
    import subprocess, tempfile
    rc_only = set(rc_only); files = [f for f in dict.fromkeys(files) if f.is_file()]
    if not files or cache is None: return False
    try:
        d = Path(tempfile.mkdtemp(prefix="gswarm-"))
        for i, f in enumerate(files): shutil.copyfile(f, d / ("%s%05d%s" % ("rc-" if f in rc_only else "", i, f.suffix.lower())))
        env = dict(os.environ, PYTHONPATH=os.pathsep.join(x for x in sys.path if x))   # the same libraries as this process
        subprocess.Popen([sys.executable, str(Path(__file__).resolve()), "--warm", str(cache), str(d)], stdin=subprocess.DEVNULL, env=env,
                         stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, start_new_session=True, close_fds=True)
        return True
    except Exception as e: print("[speed] finish later", repr(e)[:160], flush=True); return False


def _warm_main(cache, folder):
    """`gsspeed.py --warm <cache> <folder>`: make every photo in folder into the cache, then delete folder."""
    try: os.nice(15)
    except OSError: pass
    cache, folder = Path(cache), Path(folder)
    try:
        import fcntl
        cache.mkdir(parents=True, exist_ok=True)
        with open(cache / ".warm.lock", "w") as lk:
            fcntl.flock(lk, fcntl.LOCK_EX)                  # one background finish per site at a time
            fs = sorted(folder.iterdir())
            for f in [x for x in fs if x.name.startswith("rc-")]:      # left without copies: re-compressed only
                try: _warm(f, cache, rc_only=True)
                except Exception as e: print("[speed] photo", f.name, repr(e)[:100], file=sys.stderr)
            warm_all([x for x in fs if not x.name.startswith("rc-")], cache, None, jobs=1)
    finally: shutil.rmtree(folder, ignore_errors=True)


def minify_css(css):
    """Comments and extra spaces out; strings and url()s untouched."""
    out, i, n = [], 0, len(css)
    while i < n:
        c = css[i]
        if c in "\"'":
            j = i + 1
            while j < n and css[j] != c:
                j += 2 if css[j] == "\\" else 1
            out.append(css[i:j + 1]); i = j + 1; continue
        if css.startswith("/*", i) and not css.startswith("/*!", i):
            j = css.find("*/", i + 2); i = n if j < 0 else j + 2; continue
        out.append(c); i += 1
    s = "".join(out)
    s = re.sub(r"\s+", " ", s)
    s = re.sub(r"\s*([{};,])\s*", r"\1", s)        # never around ':' (a :hover selector keeps its space before it)
    s = s.replace(";}", "}")
    return s.strip()


# ---------- unused style rules, per page (Mailzo 2026-11-14: 225 KB site.css, ~63% unused on the home page, held up the
# first paint ~2.4 s on a phone). Conservative: a rule stays unless one of its selectors needs a class / id / tag that
# the page doesn't have; words used in the site's scripts count as present (states a script switches on), and @font-face,
# @keyframes and other at-rules always stay. Each stylesheet is taken apart ONCE per publish (2026-11-14: re-splitting it for
# every page took ~2 s of a 10 s publish on Mailzo).
TOK_RX = re.compile(r"([.#])(-?[_a-zA-Z][\w-]*)|(^|[\s>+~(,])([a-zA-Z][\w-]*)")


def _split_rules(css):
    """→ list of (prelude, body) at the top level; at-rule blocks come back with their inner text as body."""
    out, i, n, depth, start = [], 0, len(css), 0, 0
    pre_start = 0; pre = None
    while i < n:
        c = css[i]
        if c in "\"'":
            j = i + 1
            while j < n and css[j] != c: j += 2 if css[j] == "\\" else 1
            i = j + 1; continue
        if c == "{":
            if depth == 0: pre = css[pre_start:i].strip(); start = i + 1
            depth += 1
        elif c == "/" and i + 1 < n and css[i + 1] == "*":           # a comment can hold braces: skipped whole
            j = css.find("*/", i + 2); i = n if j < 0 else j + 2; continue
        elif c == "}":
            if depth == 0:                       # a stray "}" (2026-11-18: it sent depth below 0 and every @media after it was
                pre_start = i + 1; i += 1; continue   # lost, so phone layouts broke on the published site): ignored
            depth -= 1
            if depth == 0 and pre is not None:
                out.append((pre, css[start:i])); pre = None; pre_start = i + 1
        elif c == ";" and depth == 0:
            out.append((css[pre_start:i + 1].strip(), None)); pre_start = i + 1
        i += 1
    if depth > 0 and pre is not None: out.append((pre, css[start:]))   # an unclosed last block is kept, never dropped
    return out


def _needs(sel):
    """The classes, ids and tags one selector needs (pseudo parts and :not(...) ignored)."""
    s = re.sub(r":not\([^()]*\)|:is\([^()]*\)|:where\([^()]*\)|:has\([^()]*\)", " ", sel)
    s = re.sub(r"::?[\w-]+(\([^()]*\))?", "", s)
    s = re.sub(r"\[[^\]]*\]", "", s)
    cls, ids, tags = set(), set(), set()
    for m in TOK_RX.finditer(s):
        if m.group(1) == ".": cls.add(m.group(2))
        elif m.group(1) == "#": ids.add(m.group(2))
        elif m.group(4) and m.group(4).lower() not in ("html", "body"): tags.add(m.group(4).lower())
    return frozenset(cls), frozenset(ids), frozenset(tags)


def css_tree(css):
    """The stylesheet taken apart once: [("raw", text) | ("rule", text, [needs…]) | ("group", prelude, [children])]."""
    out = []
    for pre, body in _split_rules(css):
        if body is None: out.append(("raw", pre)); continue
        if pre.startswith("@"):
            if re.match(r"@(media|supports|layer|container)\b", pre): out.append(("group", pre, css_tree(body)))
            else: out.append(("raw", "%s{%s}" % (pre, body)))          # @font-face, @keyframes, @page, @property …
            continue
        out.append(("rule", "%s{%s}" % (pre, body), [_needs(x) for x in pre.split(",")]))
    return out


def tree_purge(tree, have):
    cls_, ids_, tags_ = have
    out = []
    for node in tree:
        if node[0] == "raw": out.append(node[1])
        elif node[0] == "group":
            inner = tree_purge(node[2], have)
            if inner: out.append("%s{%s}" % (node[1], inner))
        elif any(c <= cls_ and i <= ids_ and t <= tags_ for c, i, t in node[2]): out.append(node[1])
    return "".join(out)


def fonts_nonblocking(soup):
    """Google Fonts stylesheets load without holding up the first paint (preload → stylesheet, noscript fallback)."""
    changed = False
    for l in soup.find_all("link", rel=lambda r: r and "stylesheet" in r, href=re.compile(r"fonts\.googleapis\.com/css")):
        l["rel"] = "preload"; l["as"] = "style"; l["onload"] = "this.onload=null;this.rel='stylesheet'"
        ns = soup.new_tag("noscript"); ns.append(soup.new_tag("link", rel="stylesheet", href=l["href"]))
        l.insert_after(ns); changed = True
    return changed


IMPORT_RX = re.compile(r"""@import\s+(?:url\()?\s*["']?(https://fonts\.googleapis\.com/css2?[^"')\s]+)["']?\s*\)?\s*;""")


def _top_section(soup):
    return next((x for x in (soup.body or soup).find_all(attrs={"data-gs-section": True})
                 if not re.match(r"(?i)^(header|nav|menu)", x.get("data-gs-section") or "")), None)


ICON_RX = re.compile(r'<link\b[^>]*\brel=["\']?(?:shortcut )?icon["\']?[^>]*>', re.I)
HREF_RX = re.compile(r'\bhref=["\']([^"\']+)["\']', re.I)


def favicon_files(pub):
    """Every published site answers /favicon.ico and names a small 32px icon with its size (2026-11-19, a live site: Chrome kept
    showing the old site's icon, even in a new Incognito window; our pages named only one 512px PNG and /favicon.ico was a 404,
    so the browser's own fallback had nothing new to find). Made from the icon the site's pages already name; a favicon.ico
    of the site's own that is newer than that icon is kept. → pages changed"""
    from PIL import Image
    pub = Path(pub); root = pub.resolve()
    pages = sorted((h for h in pub.rglob("*.html") if h.is_file() and not h.is_symlink()), key=lambda h: (len(h.relative_to(pub).parts), h.name != "index.html", str(h)))
    src = None
    for h in pages:
        m = next((x for x in ICON_RX.finditer(h.read_text(errors="replace")) if 'sizes="32x32"' not in x.group(0)), None)   # the site's own icon, not ours
        hr = HREF_RX.search(m.group(0)) if m else None
        rel = _local(hr.group(1)) if hr else None
        if not rel: continue
        f = (h.parent / rel).resolve()
        try: f.relative_to(root)
        except ValueError: continue
        if f.is_file() and f.suffix.lower() in (".png", ".ico", ".webp", ".jpg", ".jpeg", ".gif"): src = f; break
    if not src: return 0
    ico = pub / "favicon.ico"
    if not ico.exists() or ico.stat().st_mtime < src.stat().st_mtime:
        if src.suffix.lower() == ".ico": ico.write_bytes(src.read_bytes())
        else:
            with Image.open(src) as im0:
                im = im0.convert("RGBA"); im.save(ico, format="ICO", sizes=[(16, 16), (32, 32), (48, 48)])
    if src.suffix.lower() == ".ico": return 0
    small = src.with_name(src.stem + "-32.png")
    if not small.exists() or small.stat().st_mtime < src.stat().st_mtime:
        with Image.open(src) as im0: im0.convert("RGBA").resize((32, 32), Image.LANCZOS).save(small, optimize=True)
    ver = hashlib.sha1(small.read_bytes()).hexdigest()[:10]; n = 0
    for h in pages:
        t = h.read_text(errors="replace")
        m = ICON_RX.search(t)
        if not m or 'sizes="32x32"' in t: continue
        href = os.path.relpath(small, h.parent.resolve()).replace(os.sep, "/")
        t = t[:m.start()] + '<link rel="icon" type="image/png" sizes="32x32" href="%s?v=%s">' % (href, ver) + t[m.start():]
        h.write_text(t); n += 1
    return n


def edits_links(pub):
    """Every published page whose elements gs-edits.css styles links it (2026-12-01: pages built through the connector before
    the gsdom fix had no link, so they looked unstyled until a hand style edit in the builder). → pages changed"""
    import gsdom
    pub = Path(pub); cf = pub / "gs-edits.css"
    if not cf.is_file(): return 0
    css = cf.read_text(errors="ignore")
    ids, wide = set(gsdom.GSE_RX.findall(css)), gsdom._site_wide(css)          # once, not per page (review: 300 CMS pages)
    if not ids and not wide: return 0
    n = 0
    for h in pub.rglob("*.html"):
        if h.is_symlink() or not h.is_file(): continue
        t = h.read_text(errors="replace")
        if "data-gs-edits" in t or re.search(r'href="[^"]*gs-edits\.css', t) or "</head>" not in t: continue
        if not gsdom.uses_edits(t, css, ids, wide): continue
        href = os.path.relpath(cf, h.parent).replace(os.sep, "/")
        k = t.find("</head>")
        h.write_text(t[:k] + '<link rel="stylesheet" href="%s" data-gs-edits="">' % href + t[k:]); n += 1
    return n


def smooth_pages(pub):
    """The page script on every published page is the current one (2026-11-19: a header given "When the page is scrolled" on
    one page reached the other pages' copies of the header, but those pages still held an older script that did not know it).
    Smooth wheel scrolling (a site switch: the flag sits in the shared gs-edits.css) also needs the script on pages that have
    no effect of their own: they get it. → pages changed"""
    from gsimport import FX_RUNTIME
    pub = Path(pub)
    smooth = any("--gs-smooth: 1" in c.read_text(errors="ignore") for c in pub.rglob("gs-edits.css") if c.is_file())
    tag = '<script id="gs-fx-run">'; n = 0
    for h in pub.rglob("*.html"):
        if h.is_symlink() or not h.is_file(): continue
        t = h.read_text(errors="replace"); t0 = t
        i = t.find(tag)
        if i >= 0:
            j = t.find("</script>", i)
            if j > 0 and t[i + len(tag):j] != FX_RUNTIME: t = t[:i + len(tag)] + FX_RUNTIME + t[j:]
        elif smooth and "</body>" in t:
            k = t.rfind("</body>"); t = t[:k] + tag + FX_RUNTIME + "</script>\n" + t[k:]
        if t != t0: h.write_text(t); n += 1
    return n


# A host's cache (Hostinger's CDN keeps CSS a week) can hand a visitor yesterday's theme.css beside today's theme-sizes.css:
# the page then breaks (2026-11-21, a customer's festival site: every section touched the screen edge, the page width
# lived in a file the cache still had in its old form). Every local stylesheet and script a page loads is named with its
# own content (theme.css?v=1a2b3c4d), so a new publish never mixes with old copies anywhere.
_VER_RX = re.compile(r"""(<(?:link|script)\b[^>]*?\s(?:href|src)=)(["'])([^"'#?]+\.(?:css|js))(?:\?[^"'#]*)?(#[^"']*)?\2""", re.I)


def version_links(pub):
    """?v=<content hash> on every local .css / .js a published page links. → links versioned"""
    import hashlib
    pub = Path(pub); root = pub.resolve(); memo = {}; n = 0
    def ver(f):
        k = str(f)
        if k not in memo:
            try: memo[k] = hashlib.sha1(f.read_bytes()).hexdigest()[:10]
            except OSError: memo[k] = None
        return memo[k]
    for h in pub.rglob("*.html"):
        try: t = h.read_text(errors="ignore")
        except OSError: continue
        def sub(m):
            nonlocal n
            url = m.group(3)
            if re.match(r"(?i)^(?:[a-z][a-z0-9+.-]*:|//)", url): return m.group(0)     # another site's file: as it is
            f = ((root / url.lstrip("/")) if url.startswith("/") else (h.parent / url)).resolve()
            if root not in f.parents or not f.is_file(): return m.group(0)
            v = ver(f)
            if not v: return m.group(0)
            n += 1
            return "%s%s%s?v=%s%s%s" % (m.group(1), m.group(2), url, v, m.group(4) or "", m.group(2))
        new = _VER_RX.sub(sub, t)
        if new != t: h.write_text(new)
    return n


def optimize(pub, site=None):
    """Make the published copy fast, each page read and written once. → summary dict (never raises)."""
    from bs4 import BeautifulSoup
    pub = Path(pub); root = pub.resolve(); cache = (Path(site) / ".grayskills" / "speed") if site else None
    made, recomp, pages, done_imgs = [0], 0, 0, {}
    # 1. stylesheets first, once: Google Fonts @imports out (loaded from the pages instead), comments and spaces out,
    #    big ones taken apart for the per-page trimming
    font_imports, css_n, trees = {}, 0, {}
    try:                                             # an older site's gs-ui.js (price switch links), brought up to date
        import gsplan; gsplan.refresh_ui(pub)
        if (pub / "gs-ui.js").is_file(): gsplan.ui(pub)     # every page with a slider / toggle / tabs links it (pages added later too)
    except Exception as e: print("[speed] gs-ui", repr(e)[:160], flush=True)
    try:                                             # every page styled in gs-edits.css links it (connector-built pages)
        edits_links(pub)
    except Exception as e: print("[speed] edits link", repr(e)[:160], flush=True)
    try:                                             # smooth wheel scrolling is a site switch: every page gets the small script
        smooth_pages(pub)
    except Exception as e: print("[speed] smooth", repr(e)[:160], flush=True)
    try:                                             # /favicon.ico + a 32px icon for every site (a live site kept an old icon)
        favicon_files(pub)
    except Exception as e: print("[speed] favicon", repr(e)[:160], flush=True)
    try:                                             # the blank site's menu button lines (gsblank.burger_fix_text)
        import gsblank
        for c in pub.rglob("*.css"):
            _t = gsblank.burger_fix_text(c.read_text(errors="replace"))
            if _t is not None: c.write_text(_t)
    except Exception as e: print("[speed] burger", repr(e)[:160], flush=True)
    for c in pub.rglob("*.css"):
        if c.is_symlink() or not c.is_file(): continue
        try:
            t = c.read_text(errors="replace"); t0 = t
            urls = IMPORT_RX.findall(t)
            if urls: font_imports[c.resolve()] = urls; t = IMPORT_RX.sub("", t)
            if not c.name.endswith(".min.css"): t = minify_css(t)
            if t != t0: c.write_text(t); css_n += 1
            if len(t) >= 20_000: trees[c.resolve()] = (t, css_tree(t))
        except Exception as e: print("[speed] css", c.name, repr(e)[:100], file=sys.stderr)
    js_words = set()
    for j in pub.rglob("*.js"):
        try: js_words |= set(re.findall(r"[A-Za-z_][\w-]{1,60}", j.read_text(errors="ignore")))
        except OSError: pass
    trimmed_made, saved, hoisted, trimmed_pages = {}, 0, 0, 0
    # Remembered pages (2026-11-18, the owner "a small shadow change … still took around 30-60 sec"): a page whose own HTML, the
    # photos it names and this code are all unchanged gets its last result back instead of being worked again. The trimmed
    # stylesheets are NOT part of what is remembered: they are made fresh every time from the page's words (a style edit
    # changes the CSS, never the page), so a remembered page can never point at old styles.
    pcache = (cache / "pages") if cache else None
    code_sig = _code_sig()
    fi_sig = hashlib.sha1(repr(sorted((str(k.relative_to(root)) if str(k).startswith(str(root)) else str(k), v) for k, v in font_imports.items())).encode()).hexdigest()
    used, hits, part_hits, part_memo = set(), [0], [0], {}
    light_ = {}

    def light(k):
        """Too light for smaller copies (COPY_MIN_BYTES): goes out as it is, its size still written."""
        if k not in light_:
            try: light_[k] = os.path.getsize(k) < COPY_MIN_BYTES
            except OSError: light_[k] = False
        return light_[k]
    capped = light                                       # (set below, before any page is worked: the host's limit)

    def img_sig(h, raw):
        """The photos and posters this page names, by their file in the site (or their bytes when made while publishing)."""
        out = []
        for m in sorted(set(_img_refs(raw))):
            rel_ = _local(m)
            if not rel_: continue
            try:
                f_ = (h.parent / rel_).resolve(); r_ = f_.relative_to(root)
                srcf = (Path(site) / r_) if site else None
                cf_ = "!" if capped(str(f_)) else ""             # left without copies (host's limit): part of this page's key
                if srcf is not None and srcf.is_file(): st_ = srcf.stat(); out.append("%s:%d:%d%s" % (r_, st_.st_size, st_.st_mtime_ns, cf_))
                elif f_.is_file(): out.append("%s:#%s%s" % (r_, hashlib.sha1(f_.read_bytes()).hexdigest()[:16], cf_))
                else: out.append("%s:-" % r_)
            except (ValueError, OSError): continue
        return "|".join(out)

    def do_img(im, h, first, rec, eager_=False):
        """One photo of a page or a shared part: lazy/priority, size and smaller copies. → changed?"""
        nonlocal recomp
        changed = False
        rel = _local(im.get("src")); f = (h.parent / rel).resolve()
        try: f.relative_to(root)
        except ValueError: return changed
        if not f.is_file(): return changed
        # the first content section is on screen at once: none of its pictures waits (an import marks every <img> lazy,
        # and a Framer hero's background is often an SVG: db.agency 2026-12-01, the hero showed white until it came).
        # The first picture there (an SVG too) also loads first. (Its first 6 pictures: a tall first section never loads a
        # whole gallery up front.)
        if im is first:
            if im.get("fetchpriority") != "high": im["fetchpriority"] = "high"; changed = True
            if im.get("loading") == "lazy": del im["loading"]; changed = True
        elif eager_:
            if im.get("loading") == "lazy": del im["loading"]; changed = True
        elif not im.get("loading") and f.suffix.lower() in RASTER: im["loading"] = "lazy"; changed = True
        if f.suffix.lower() not in RASTER: return changed
        if not im.get("decoding"): im["decoding"] = "async"; changed = True
        if im.get("srcset") or f.stat().st_size < MIN_BYTES: return changed
        key = str(f)
        if key not in done_imgs and capped(key):            # over the host's limit: this photo goes out as it is
            done_imgs[key] = _capped_photo(f)
        if key not in done_imgs:
            if budgeted and not _photo_ready(f, cache):     # out of time for this photo: as it is this time, finished later
                skipped.add(key); done_imgs[key] = ([], None)
            else:
                if _recompress(f, cache): recomp += 1
                try: done_imgs[key] = _variants(f, f.parent, rel, cache, made)
                except Exception as e: print("[speed] photo", f.name, repr(e)[:100], file=sys.stderr); done_imgs[key] = ([], None)
        if key in skipped: rec["partial"] = True             # never remembered: the next publish gives it its copies
        rec["imgs"].append(str(f.relative_to(root)))
        vs, nat = done_imgs[key]
        if nat and not (im.get("width") and im.get("height")): im["width"], im["height"] = str(nat[0]), str(nat[1]); changed = True
        if vs:
            ver = (im.get("src") or "").partition("?")[2]; q = ("?" + ver) if ver else ""
            # the smaller copies sit beside the photo: named from THIS page's own address of it (2026-11-18: a photo
            # first met on the home page gave "images/x-w480.webp" to every page, so pages in folders got broken srcsets)
            im["srcset"] = ", ".join("%s%s %dw" % (str(Path(rel).with_name(Path(u).name)), q, w) for u, w in vs) + ", %s %dw" % (im["src"], nat[0])
            if not im.get("sizes"): im["sizes"] = "100vw"
            changed = True
        return changed

    def part_work(h, frag):
        """A shared part (header, footer, …) worked on its own (2026-11-18, the owner: "when it's updated in a single place, all
        pages get the updated version"): the same photo/iframe work a page gives it, never the page's first photo."""
        soup = BeautifulSoup(frag, "html.parser"); changed = False
        top_ = [c for c in soup.contents if not (isinstance(c, str) and not str(c).strip())]
        if len(top_) != 1 or not getattr(top_[0], "name", None) or not top_[0].has_attr("data-gs-part"):
            return {"bad": True}                       # read back as more than one thing: left in the page
        rec = {"imgs": [], "rc": [], "words": None}
        if any(soup.find(attrs={a: True}) is not None for a in ("data-gs-hide", "data-gs-ov", "data-gs-oid", "data-gs-main", "data-gs-prop", "data-gs-var", "data-gs-nk")):
            try:
                import gscomp; gscomp.clean_publish(soup); changed = True
            except Exception as e: print("[speed] comp", repr(e)[:100], file=sys.stderr)
        for im in [im for im in soup.find_all("img") if not im.find_parent("picture") and _local(im.get("src"))]:
            if do_img(im, h, None, rec): changed = True
        for fr in soup.find_all("iframe"):
            if not fr.get("loading"): fr["loading"] = "lazy"; changed = True
        cls_, ids_, tags_ = set(), set(), set()
        for el in soup.find_all(True):
            tags_.add(el.name.lower()); cls_.update(el.get("class") or [])
            if el.get("id"): ids_.add(el["id"])
        rec["words"] = [sorted(cls_), sorted(ids_), sorted(tags_)]
        rec["html"] = str(soup); rec["changed"] = changed
        return rec

    def parts_of(h, frags):
        """Each shared part's result: from this publish, the cache, or worked now."""
        out = []
        drel = str(h.parent.relative_to(pub))
        for frag in frags:
            fk = "f-" + hashlib.sha1("\0".join((code_sig, drel, img_sig(h, frag), frag)).encode()).hexdigest() + ".json"
            r = part_memo.get(fk)
            if r is None and pcache is not None:
                used.add(fk)
                try: r = json.loads((pcache / fk).read_text()) if (pcache / fk).exists() else None
                except (OSError, ValueError): r = None
                if r is None:
                    r = part_work(h, frag)
                    if not r.get("partial"):
                        try: pcache.mkdir(parents=True, exist_ok=True); t_ = pcache / (fk + ".tmp"); t_.write_text(json.dumps(r)); t_.replace(pcache / fk)
                        except OSError: pass
                else: part_hits[0] += 1
            elif r is None: r = part_work(h, frag)
            part_memo[fk] = r; out.append(r)
        return out

    def finish(h, rec, parts=()):
        """The page written: its stylesheet links filled in, its photos' copies in place."""
        nonlocal recomp, saved, trimmed_pages, hoisted
        for fr, whole in [(x, not rec.get("partial")) for x in rec["imgs"]] + [(x, not p_.get("partial")) for p_ in parts for x in p_["imgs"]]:
            f = root / fr; key = str(f)
            if not f.is_file(): continue
            if key in skipped:
                if not whole: continue                       # this page shows it as it is this time
                skipped.discard(key); done_imgs.pop(key, None)   # a remembered page names its copies: they must be there
            elif key in done_imgs: continue
            if capped(key): done_imgs[key] = _capped_photo(f); continue
            if _recompress(f, cache): recomp += 1
            try: done_imgs[key] = _variants(f, f.parent, fr, cache, made)
            except Exception as e: print("[speed] photo", f.name, repr(e)[:100], file=sys.stderr); done_imgs[key] = ([], None)
        for fr in rec["rc"]:
            pf = root / fr
            try:
                if pf.is_file() and str(pf) not in done_imgs: _recompress(pf, cache); done_imgs[str(pf)] = ([], None)
            except Exception: pass
        hoisted += rec["hoisted"]
        html_, changed_ = rec["html"], rec["changed"]
        words = None
        for k, orig, rel, fr in rec["links"]:
            f = root / fr; val = orig
            if f in trees:
                if words is None:
                    cw, iw, tw = rec["words"]
                    words = (js_words | set(cw), js_words | set(iw), set(tw))
                    for p_ in parts:                       # a shared part's classes count for this page's styles
                        words[0].update(p_["words"][0]); words[1].update(p_["words"][1]); words[2].update(p_["words"][2])
                src_css, tree = trees[f]
                try: trimmed = tree_purge(tree, words)
                except Exception: trimmed = None
                if trimmed is not None and len(trimmed) <= len(src_css) * 0.85:
                    name = "%s.%s.css" % (f.stem, hashlib.sha1(trimmed.encode()).hexdigest()[:10])
                    dest = f.parent / name
                    if dest not in trimmed_made and files_left is not None and files_left[0] <= 0: trimmed = None   # at the host's limit
                    else:
                        if dest not in trimmed_made:
                            dest.write_text(trimmed); trimmed_made[dest] = 1; saved += len(src_css) - len(trimmed)
                            if files_left is not None: files_left[0] -= 1
                        val = str(Path(rel).with_name(name)); changed_ = True; trimmed_pages += 1
            html_ = html_.replace(_ph(k), _attr(val), 1)
        for i, p_ in enumerate(parts):
            html_ = html_.replace(_part_mark(i), p_["html"], 1); changed_ = changed_ or p_["changed"]
        if changed_: h.write_text(html_)
        return changed_

    # 1b. the photos the pages show, made into the cache by a few workers at once, for at most PHOTO_BUDGET seconds
    budgeted, skipped = cache is not None and PHOTO_BUDGET > 0, set()
    cands, seen_ = [], set()
    for h in sorted(pub.rglob("*.html")):
        if h.is_symlink() or not h.is_file(): continue
        try: raw_ = h.read_text(errors="replace")
        except OSError: continue
        for m in _img_refs(raw_):
            rel_ = _local(m)
            if not rel_ or not rel_.lower().endswith(RASTER): continue
            try:
                f_ = (h.parent / rel_).resolve(); f_.relative_to(root)
                if str(f_) in seen_ or not f_.is_file() or f_.is_symlink() or f_.stat().st_size < max(MIN_BYTES, COPY_MIN_BYTES): continue
            except (ValueError, OSError): continue
            seen_.add(str(f_)); cands.append(f_)
    allowed, files_left, counted_ = None, None, set()
    try:
        import html as _html
        plan_c, seen_p, refs, n_tags, n_pages = [], set(), {}, 0, 0   # what do_img gives copies: an <img> with its own src, no srcset
        for h in sorted(pub.rglob("*.html")):
            if h.is_symlink() or not h.is_file(): continue
            try: raw_ = h.read_text(errors="replace")
            except OSError: continue
            n_pages += 1
            for tag in IMGTAG_RX.findall(raw_):
                at_ = _tag_attrs(tag)
                if (at_.get("srcset") or "").strip(): continue          # an empty srcset counts as none (like the page step)
                rel_ = _local(_html.unescape(at_["src"])) if at_.get("src") else None
                n_tags += 1
                if not rel_ or not rel_.lower().endswith(RASTER): continue
                try:
                    f_ = (h.parent / rel_).resolve(); f_.relative_to(root)
                    if not f_.is_file() or f_.is_symlink() or f_.stat().st_size < max(MIN_BYTES, COPY_MIN_BYTES): continue
                except (ValueError, OSError): continue
                refs[str(f_)] = refs.get(str(f_), 0) + 1
                if str(f_) in seen_p: continue
                seen_p.add(str(f_)); plan_c.append(f_)
        # what is written after the count: srcset/size words on every <img>, the hosting's page script and form code on every page
        counted_ = set(seen_p)
        allowed, n_copies, n_now = copy_plan(pub, plan_c, cache, extra_bytes=700 * n_tags + 4096 * n_pages, refs=refs)
        files_left = [PUB_MAX_FILES - n_now - n_copies - 20]     # new trimmed stylesheets only while there is room
        if allowed is not None:
            # each page's and part's key carries which of ITS photos are left without copies (img_sig), and this mark that
            # the limit is on at all (a photo the scan missed is left without copies too): a page remembered under another
            # choice is never given back, and a site just over the limit keeps most of its remembered pages
            code_sig = code_sig + ":cap"
            print("[speed] publish limit: smaller copies for %d of %d photos (%d files of the site's own)" % (len(allowed), len(plan_c), n_now), flush=True)
    except Exception as e: print("[speed] limit (photos the count didn't reach go out without copies)", repr(e)[:160], flush=True)
    # a photo the count didn't see (an odd tag only the page reader understands) never gets copies: nobody counted them
    capped = (lambda k: light(k) or k not in counted_) if allowed is None else (lambda k: light(k) or k not in allowed)
    rc_later = []                                        # left without copies, heavy, re-compressing it would take time now

    def _capped_photo(f):
        """A photo left without smaller copies: re-compressed when that is ready (else in the background, like a photo the
        publish ran out of time for), and its size written as for any other photo. → done_imgs entry"""
        nonlocal recomp
        if budgeted and not _rc_ready(f, cache): rc_later.append(f)
        elif _recompress(f, cache): recomp += 1
        return ([], _natural(f, cache))
    if budgeted:
        try: warm_all([f_ for f_ in cands if not capped(str(f_))], cache, PHOTO_BUDGET, made=made)
        except Exception as e: print("[speed] photos", repr(e)[:160], flush=True)
    # 2. every page, once
    for h in sorted(pub.rglob("*.html")):
        if h.is_symlink() or not h.is_file(): continue
        try:                                             # an older site's menu script, brought up to date (gsmenu.refresh)
            import gsmenu; _t = gsmenu.refresh_text(h.read_text(errors="replace"))
            if _t is not None: h.write_text(_t)
        except Exception as e: print("[speed] menu", repr(e)[:160], flush=True)
        raw = h.read_text(errors="replace")
        ck = None; parts = []
        if pcache is not None:
            raw_, frags = _take_parts(raw)
            parts = parts_of(h, frags)
            if any(p_.get("bad") for p_ in parts): parts = []      # worked whole, exactly as before
            else: raw = raw_
            hrel = str(h.relative_to(pub))
            ck = pcache / (hashlib.sha1("\0".join((code_sig, fi_sig, hrel, img_sig(h, raw), raw)).encode()).hexdigest() + ".json")
            used.add(ck.name)
            try: rec = json.loads(ck.read_text()) if ck.exists() else None
            except (OSError, ValueError): rec = None
            if rec is not None:
                hits[0] += 1
                if finish(h, rec, parts): pages += 1
                continue
        try: soup = BeautifulSoup(raw, "html.parser")
        except Exception: continue
        changed = False
        rec = {"imgs": [], "rc": [], "links": [], "words": None, "hoisted": 0}
        # components v2 (2026-11-16): the builder's own component marks out, layers a copy hides removed
        if any(soup.find(attrs={a: True}) is not None for a in ("data-gs-hide", "data-gs-ov", "data-gs-oid", "data-gs-main", "data-gs-prop", "data-gs-var", "data-gs-nk")):
            try:
                import gscomp; gscomp.clean_publish(soup); changed = True
            except Exception as e: print("[speed] comp", repr(e)[:100], file=sys.stderr)
        top = _top_section(soup)
        # photos
        imgs = [im for im in soup.find_all("img") if not im.find_parent("picture") and _local(im.get("src"))]
        first = next((im for im in imgs if im.get("fetchpriority") == "high"), None)
        if first is None and top is not None: first = next((im for im in imgs if top in im.parents), None)
        top6 = [im for im in imgs if top is not None and top in im.parents][:6]
        for im in imgs:
            if do_img(im, h, first, rec, any(im is x for x in top6)): changed = True
        head = soup.head
        # a hero video's poster is often the biggest thing on a phone's first screen (Mailzo live 2026-11-14): fetch it first
        hv = top.find("video", poster=True) if top is not None else None
        if head is not None and hv is not None and _local(hv.get("poster")) and not head.find("link", rel="preload", href=hv["poster"]):
            pl = soup.new_tag("link", rel="preload", href=hv["poster"]); pl["as"] = "image"; pl["fetchpriority"] = "high"
            head.append(pl); changed = True
            pf = (h.parent / _local(hv["poster"])).resolve()
            try:
                if pf.is_file() and pf.suffix.lower() in RASTER:
                    rec["rc"].append(str(pf.relative_to(root)))
                    if str(pf) not in done_imgs: _recompress(pf, cache); done_imgs[str(pf)] = ([], None)
            except Exception: pass
        # videos and embeds: only a hero video loads at once; maps / YouTube / Vimeo wait until near the screen
        for k, v in enumerate(soup.find_all("video")):
            if k == 0 and v.get("autoplay") is not None: continue
            if not v.get("preload"): v["preload"] = "none" if v.get("poster") else "metadata"; changed = True
        for fr in soup.find_all("iframe"):
            if not fr.get("loading"): fr["loading"] = "lazy"; changed = True
        # scripts: motion scripts and outside scripts (chat widgets, trackers) never hold up the first paint
        scripts = soup.find_all("script")
        for n_, sc in enumerate(scripts):
            src_ = sc.get("src")
            if not src_ or sc.get("defer") is not None or sc.get("async") is not None or sc.get("type") not in (None, "", "text/javascript"): continue
            loc = _local(src_)
            if loc and DEFER_RX.search(loc): sc["defer"] = ""; changed = True; continue
            if re.match(r"(?i)^(https?:)?//", src_) and not re.search(r"(?i)jquery|polyfill", src_):
                later = [x for x in scripts[n_ + 1:] if not x.get("src") and x.get("type") in (None, "", "text/javascript", "module")
                         and (x.string or "").strip() and x.get("data-gs-instant") is None and x.get("data-bilvo-forms") is None]
                if not later: sc["defer"] = ""; changed = True
        # stylesheets this page links: hoisted Google Fonts, then a place for its own trimmed copy of each one (filled in by
        # finish(), from this page's words, so the trimming always follows the current styles)
        for l in soup.find_all("link", rel=lambda r: r and "stylesheet" in r, href=True):
            rel = _local(l["href"])
            if not rel: continue
            f = (h.parent / rel).resolve()
            if head is not None and f in font_imports:
                have_ = {x.get("href") for x in soup.find_all("link", href=True)}
                for u in dict.fromkeys(font_imports[f]):
                    u = u.replace("&amp;", "&")
                    if u not in have_: head.append(soup.new_tag("link", rel="stylesheet", href=u)); changed = True; rec["hoisted"] += 1
            try: fr = str(f.relative_to(root))
            except ValueError: continue
            if not f.is_file() or not f.name.endswith(".css") or '"' in l["href"]: continue
            if rec["words"] is None:
                inline_js = " ".join(s_.get_text() for s_ in scripts if not s_.get("src"))
                w_ = set(re.findall(r"[A-Za-z_][\w-]{1,60}", inline_js))
                cls_, ids_, tags_ = set(w_), set(w_), set()
                for el in soup.find_all(True):
                    tags_.add(el.name.lower()); cls_.update(el.get("class") or [])
                    if el.get("id"): ids_.add(el["id"])
                rec["words"] = [sorted(cls_), sorted(ids_), sorted(tags_)]
            k = len(rec["links"]); rec["links"].append([k, l["href"], rel, fr]); l["href"] = _ph(k)
        # Google Fonts: early connection, swap, and never holding up the first paint
        if head is not None and soup.find("link", href=re.compile(r"fonts\.googleapis\.com/css")):
            have = {(x.get("href") or "").rstrip("/") for x in head.find_all("link", rel=lambda r: r and "preconnect" in r)}
            for href, cors in (("https://fonts.googleapis.com", False), ("https://fonts.gstatic.com", True)):
                if href not in have:
                    t_ = soup.new_tag("link", rel="preconnect", href=href)
                    if cors: t_["crossorigin"] = ""
                    head.insert(0, t_); changed = True
            for l in soup.find_all("link", href=re.compile(r"fonts\.googleapis\.com/css")):
                if "display=" not in l["href"]: l["href"] += ("&" if "?" in l["href"] else "?") + "display=swap"; changed = True
            if fonts_nonblocking(soup): changed = True
        rec["html"] = str(soup); rec["changed"] = changed
        if ck is not None and not rec.get("partial"):
            try: ck.parent.mkdir(parents=True, exist_ok=True); tmp_ = ck.with_suffix(".tmp"); tmp_.write_text(json.dumps(rec)); tmp_.replace(ck)
            except OSError: pass
        if finish(h, rec, parts): pages += 1
    if pcache is not None and pcache.is_dir():          # only the pages of this publish are kept (old versions go)
        for x in pcache.iterdir():
            if x.name not in used:
                try: x.unlink()
                except OSError: pass
    later = finish_later([Path(k) for k in skipped] + rc_later, cache, rc_only=[f for f in rc_later if str(f) not in skipped]) if skipped or rc_later else False
    try: vers = version_links(pub)                       # last: after every step that writes a stylesheet or script
    except Exception as e: vers = 0; print("[speed] versions", repr(e)[:160], flush=True)
    return {"pages": pages, "remembered": hits[0], "shared_parts": len(part_memo), "parts_remembered": part_hits[0], "photo_copies_made": made[0], "photos_later": len(skipped) + len(rc_later) if later else 0, "photos_recompressed": recomp, "photos": len(done_imgs), "css_minified": css_n, "versioned_links": vers,
            "font_links_added": hoisted, "trimmed_files": len(trimmed_made), "kb_saved_first_copy": round(saved / 1024)}


if __name__ == "__main__":
    a = sys.argv[1:]
    if not a: sys.exit(__doc__)
    if a[0] == "--warm" and len(a) == 3: _warm_main(a[1], a[2]); sys.exit(0)
    print(optimize(a[0], a[1] if len(a) > 1 else None))
