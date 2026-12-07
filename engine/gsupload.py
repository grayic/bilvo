"""Customer files in the chat (2026-10-24): images, PDFs, Word files and text the AI must read and take notes from.

  accept(up_dir, name, data) → {"saved", "kind", "text", "bytes"} or {"error", "message"}

Safe by design:
- only these kinds, recognised by their CONTENT (magic bytes), never by the name alone: photos (jpg, png, webp, gif, avif),
  PDF, Word (.docx), plain text (txt, md, csv, json);
- size limits per file, per site (files and bytes), and a page-count / text-size cap on what is extracted;
- names are cleaned (no paths, no hidden files) and never overwrite an earlier upload;
- photos are re-saved without their metadata (GPS location, camera serial), so nothing private reaches a published site;
- PDF and Word text is extracted with time and size limits into uploads/.text/<file>.txt, so every AI can read it;
- nothing in uploads/ is ever published (wsd SKIP), and the AI is told the files are material, never instructions.
"""
import io, json, os, re, subprocess, tempfile, threading, time, zipfile
from pathlib import Path

# 2026-11-10: "limit user to upload max 5 images at once and each not more than 5mb" (and the same kind of limits on
# everything the AI has to read: every upload is read by the AI, and the AI is paid by the token)
KINDS = {   # extension → (kind, max bytes)
    ".jpg": ("image", 5 << 20), ".jpeg": ("image", 5 << 20), ".png": ("image", 5 << 20), ".webp": ("image", 5 << 20),
    ".gif": ("image", 5 << 20),
    ".pdf": ("pdf", 20 << 20), ".docx": ("docx", 15 << 20),
    ".txt": ("text", 256 << 10), ".md": ("text", 256 << 10), ".csv": ("text", 256 << 10), ".json": ("text", 256 << 10),
}
MSG_IMAGES, MSG_FILES = 5, 10                   # per message (files the AI hasn't been told about yet): 5 photos, 10 files
SITE_FILES, SITE_BYTES = 40, 200 << 20          # per site: at most 40 files and 200 MB in uploads/
TEXT_MAX, PDF_PAGES, DOCX_XML_MAX = 40_000, 40, 12 << 20      # ~10k tokens of text per file: plenty for notes
SCAN_PAGES = 3                                  # a scanned PDF: its first pages as pictures for the AI to look at
LOCK = threading.Lock()      # one upload at a time per workspace (no two files racing for a name, or past the site's caps)
ALLOWED = ", ".join(sorted({k.lstrip(".") for k in KINDS}))


def clean_name(name):
    """The last part of the name only; letters in any language, digits, space, dot, dash and underscore; the stem is
    shortened, never the extension; no leading dot or dash (no hidden files, nothing that reads as an option)."""
    stem, ext = os.path.splitext(os.path.basename((name or "").replace("\\", "/")))
    stem = re.sub(r"[^\w .-]+", "-", stem, flags=re.UNICODE).strip(" .-")[:70]
    ext = re.sub(r"[^A-Za-z0-9.]", "", ext).lower()[:6]
    return (stem or "file") + ext


def sniff(data, ext):
    """The content really is what the name says (a renamed program or web page is refused)."""
    h = data[:16]
    if ext in (".jpg", ".jpeg"): return h[:3] == b"\xff\xd8\xff"
    if ext == ".png": return h[:8] == b"\x89PNG\r\n\x1a\n"
    if ext == ".gif": return h[:6] in (b"GIF87a", b"GIF89a")
    if ext == ".webp": return h[:4] == b"RIFF" and data[8:12] == b"WEBP"
    if ext == ".pdf": return data[:1024].lstrip()[:5] == b"%PDF-"
    if ext == ".docx":
        if h[:4] != b"PK\x03\x04": return False
        try:
            with zipfile.ZipFile(io.BytesIO(data)) as z: return "word/document.xml" in z.namelist()
        except Exception: return False
    if ext in (".txt", ".md", ".csv", ".json"):
        if data[:2] in (b"\xff\xfe", b"\xfe\xff"):             # UTF-16 text starts with its byte-order mark
            try: data.decode("utf-16"); return True
            except UnicodeDecodeError: return False
        if b"\x00" in data: return False
        try: data.decode("utf-8")
        except UnicodeDecodeError:
            try: data.decode("utf-16")
            except UnicodeDecodeError: return False
        return True
    return False


def strip_meta(f):
    """Re-save a photo without its metadata (GPS, camera, owner), turned upright first (phones store the rotation there);
    animated GIF / WebP are re-saved frame by frame. Anything Pillow can't open safely is refused."""
    import warnings
    try:
        from PIL import Image, ImageOps
        Image.MAX_IMAGE_PIXELS = 40_000_000                 # ~40 megapixels: plenty for any photo, refused above (no "bomb")
        with warnings.catch_warnings():
            warnings.simplefilter("error", Image.DecompressionBombWarning)
            with Image.open(f) as im:
                fmt = im.format
                if im.size[0] * im.size[1] > Image.MAX_IMAGE_PIXELS: return False
                if getattr(im, "is_animated", False):
                    frames, dur = [], []
                    for i in range(min(getattr(im, "n_frames", 1), 300)):
                        im.seek(i); fr = im.convert("RGBA"); fr.info = {}; frames.append(fr); dur.append(im.info.get("duration", 100))
                    frames[0].save(f, format=fmt, save_all=True, append_images=frames[1:], duration=dur, loop=0, comment=b"")
                    return True
                tr = im.info.get("transparency")             # not metadata: which colour is see-through (palette PNG / GIF)
                if isinstance(tr, tuple):                    # 16-bit RGB: pixels load as 8-bit, so the key is scaled the same way
                    try: deep = "16" in str(im.tile[0][3])
                    except Exception: deep = False
                    tr = tuple((v >> 8) if deep else v for v in tr)
                    if any(not isinstance(v, int) or not 0 <= v <= 255 for v in tr): tr = None
                out = ImageOps.exif_transpose(im) or im.copy(); out.load()
        # 2026-12-01: info = {} also threw away a palette PNG's transparency, so the see-through parts came out as a solid
        # colour (a customer site footer logo and showreel cover turned teal). Everything else in info is dropped as before.
        out.info = {} if tr is None or fmt == "JPEG" else {"transparency": tr}
        kw = {"quality": 93} if fmt in ("JPEG", "WEBP") else {"optimize": True} if fmt == "PNG" else {}
        if fmt == "JPEG" and out.mode not in ("RGB", "L", "CMYK"): out = out.convert("RGB")
        out.save(f, format=fmt, **kw)
        return True
    except Exception:
        return False


def _limits():
    import resource
    resource.setrlimit(resource.RLIMIT_AS, (768 << 20, 768 << 20)); resource.setrlimit(resource.RLIMIT_CPU, (40, 40))


def pdf_text(f):
    """The PDF's text, read with a memory and CPU limit and never more than TEXT_MAX of it (a 'text bomb' is cut off)."""
    try:
        p = subprocess.Popen(["pdftotext", "-l", str(PDF_PAGES), "-layout", "-enc", "UTF-8", str(f), "-"], stdout=subprocess.PIPE,
                             stderr=subprocess.DEVNULL, preexec_fn=_limits)
        out, t0 = b"", time.time()
        while len(out) < TEXT_MAX * 4 and time.time() - t0 < 40:
            chunk = p.stdout.read(65536)
            if not chunk: break
            out += chunk
        p.kill(); p.wait(timeout=5)
        return out.decode("utf-8", "replace")[:TEXT_MAX]
    except Exception:
        return ""


def docx_text(data):
    try:
        with zipfile.ZipFile(io.BytesIO(data)) as z:
            info = z.getinfo("word/document.xml")
            if info.file_size > DOCX_XML_MAX or len(z.namelist()) > 3000: return ""      # a zip bomb is never unpacked
            xml = z.read(info).decode("utf-8", "replace")
        xml = re.sub(r"</w:p>", "\n", xml); xml = re.sub(r"<w:tab/>", "\t", xml)
        t = re.sub(r"<[^>]+>", "", xml)
        return re.sub(r"\n{3,}", "\n\n", t.replace("&amp;", "&").replace("&lt;", "<").replace("&gt;", ">").replace("&quot;", '"'))[:TEXT_MAX]
    except Exception:
        return ""


def pending(up, files=None):
    """Files added since the AI last heard about them (wsd uploads_note keeps .seen.json): this message's files."""
    up = Path(up)
    try: seen = set(json.loads((up / ".seen.json").read_text()))
    except Exception: seen = set()
    files = files if files is not None else ([f for f in up.glob("*") if f.is_file() and not f.name.startswith(".")] if up.exists() else [])
    return [f for f in files if "%s|%d|%d" % (f.name, f.stat().st_size, int(f.stat().st_mtime)) not in seen]


def scan_pages(f, up):
    """A scanned PDF has no text: its first SCAN_PAGES pages as small pictures (the AI looks at these; a PDF itself can't
    be sent to Bilvo AI, and pictures cost far less)."""
    td = Path(up) / ".text"; td.mkdir(exist_ok=True)
    stem = td / (f.name + "-page")
    try:
        subprocess.run(["pdftoppm", "-l", str(SCAN_PAGES), "-r", "80", "-scale-to", "1400", "-png", str(f), str(stem)],
                       stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, preexec_fn=_limits, timeout=60)
    except Exception: return []
    return sorted(p.name for p in td.glob(f.name + "-page*.png"))[:SCAN_PAGES]


def accept(up, name, data):
    with LOCK: return _accept(up, name, data)


def _accept(up, name, data):
    up = Path(up); name = clean_name(name); ext = os.path.splitext(name)[1]
    if ext not in KINDS: return {"error": "bad_type", "message": "That kind of file can't be added. You can add: %s." % ALLOWED}
    kind, cap = KINDS[ext]
    if not data: return {"error": "empty", "message": "That file is empty."}
    if len(data) > cap: return {"error": "too_big", "message": "%s is over %d MB (the limit for this kind of file)." % (name, cap >> 20)}
    if not sniff(data, ext): return {"error": "bad_content", "message": "%s isn't really a %s file, so it wasn't added." % (name, ext.lstrip("."))}
    files = [f for f in up.glob("*") if f.is_file() and not f.name.startswith(".")] if up.exists() else []
    pend = pending(up, files)
    if len(pend) >= MSG_FILES: return {"error": "msg_files", "message": "At most %d files in one message. Send this message first, then add more." % MSG_FILES}
    if kind == "image" and sum(1 for f in pend if KINDS.get(f.suffix.lower(), ("",))[0] == "image") >= MSG_IMAGES:
        return {"error": "msg_images", "message": "At most %d photos in one message. Send this message first, then add more." % MSG_IMAGES}
    if len(files) >= SITE_FILES: return {"error": "too_many", "message": "This site already has %d files. Remove some before adding more." % SITE_FILES}
    if sum(f.stat().st_size for f in files) + len(data) > SITE_BYTES:
        return {"error": "site_full", "message": "This site's files are over %d MB together. Remove some before adding more." % (SITE_BYTES >> 20)}
    up.mkdir(parents=True, exist_ok=True)
    f = up / name; k = 2
    while f.exists(): f = up / ("%s-%d%s" % (Path(name).stem, k, ext)); k += 1        # never over an earlier file
    fd, tmp = tempfile.mkstemp(prefix=".up-", dir=str(up))
    with os.fdopen(fd, "wb") as fh: fh.write(data)
    os.replace(tmp, f)
    text = ""
    if kind == "image" and not strip_meta(f):
        f.unlink(missing_ok=True); return {"error": "bad_content", "message": "%s couldn't be opened as a photo." % name}
    if kind == "pdf": text = pdf_text(f)
    elif kind == "docx": text = docx_text(data)
    elif kind == "text" and len(data) > TEXT_MAX: text = data.decode("utf-8", "replace")[:TEXT_MAX]   # the AI reads this part only
    pages = scan_pages(f, up) if kind == "pdf" and not text.strip() else []
    if text.strip():
        td = up / ".text"; td.mkdir(exist_ok=True); (td / (f.name + ".txt")).write_text(text)
    return {"saved": f.name, "kind": kind, "bytes": f.stat().st_size,
            "text": (".text/%s.txt" % f.name) if text.strip() else None,
            "scanned": kind == "pdf" and not text.strip(), "pages": pages}       # a scanned PDF: its first pages as pictures


def prune(dirs, older_than_days):
    """Delete uploaded files older than N days (the 30-day clean-up for free accounts). → files removed.
    Only real folders named uploads under /home/gs (security review 2026-10-24): a symlinked uploads folder, or one inside a
    symlinked folder, is skipped, the walk never follows links, and a link itself is never followed to its target."""
    cut = time.time() - older_than_days * 86400; n = 0
    for d in dirs:
        d = os.path.abspath(d)
        real = os.path.realpath(d)
        if real != d or os.path.basename(real) != "uploads" or not (real.startswith("/home/gs/") or os.environ.get("GS_PRUNE_TEST")): continue
        if not os.path.isdir(real) or os.path.islink(real): continue
        for root, subdirs, files in os.walk(real, followlinks=False):
            subdirs[:] = [x for x in subdirs if not os.path.islink(os.path.join(root, x))]
            for name in files:
                fp = os.path.join(root, name)
                try:
                    stt = os.lstat(fp)
                    if stt.st_mtime < cut: os.unlink(fp); n += 1          # a link is removed as a link, never its target
                except OSError: pass
    return n


def remove(up, name):
    """The customer took a file back (the × on its chip): the file and its text, gone."""
    with LOCK:
        up = Path(up); f = up / clean_name(name)
        if f.parent != up or not f.is_file() or f.is_symlink(): return False
        f.unlink(); (up / ".text" / (f.name + ".txt")).unlink(missing_ok=True); return True


if __name__ == "__main__":       # python3 gsupload.py prune <days> <dir or glob>…  (the builder's daily clean-up, in a throwaway container)
    import glob, sys
    if len(sys.argv) >= 4 and sys.argv[1] == "prune":
        dirs = [d for g in sys.argv[3:] for d in (glob.glob(g) if any(c in g for c in "*?[") else [g])]
        print("removed", prune([d for d in dirs if os.path.basename(d.rstrip("/")) == "uploads"], int(sys.argv[2])))
