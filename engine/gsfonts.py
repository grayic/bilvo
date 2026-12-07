"""The site's own fonts beside Google Fonts (feedback 2026-11-10: "only Google Fonts are available; add custom font upload and
web font (URL) support").

  An uploaded font file (.woff2 / .woff / .ttf / .otf, checked by its first bytes, at most 8 MB) is kept in <site>/fonts/;
  a web font is a link to a font stylesheet (Adobe Fonts, Bunny, Fontshare…) or straight to a font file. Every one is written
  into <site>/gs-fonts.css (@import for stylesheets first, then @font-face rules) and that file is linked from every page, so
  the editor, the preview and the published site all load it. fonts/fonts.json keeps the list.

  listing(site) → [{family, kind, src, weight, style, value}]
  add_file(site, name, data, family="", weight="400", style="normal") → entry
  add_link(site, url, family) → entry
  remove(site, family) → [entries left]
"""
import json, re
import gshtml                                     # the real end of <head> / <body> (2026-11-15)
from pathlib import Path

CSS = "gs-fonts.css"
DIR = "fonts"
MAX_BYTES = 8 << 20
FMT = {"woff2": "woff2", "woff": "woff", "ttf": "truetype", "otf": "opentype"}
MAGIC = (b"wOF2", b"wOFF", b"\x00\x01\x00\x00", b"true", b"OTTO")
SKIP = {".grayskills", "node_modules", ".git", "uploads", "dist-cache", "parts", "fonts"}


def _family(s):
    return re.sub(r"\s+", " ", re.sub(r"[^\w \-]", "", str(s or ""))).strip()[:40]


def _meta(site): return Path(site) / DIR / "fonts.json"


def _load(site):
    try: d = json.loads(_meta(site).read_text())
    except Exception: d = []
    return [x for x in d if isinstance(x, dict) and x.get("family")]


def value_of(fam): return '"%s", system-ui, sans-serif' % fam


def listing(site):
    return [dict(x, value=value_of(x["family"])) for x in _load(site)]


def _write(site, entries):
    site = Path(site); (site / DIR).mkdir(exist_ok=True)
    _meta(site).write_text(json.dumps(entries, indent=1))
    imports = ['@import url("%s");' % x["src"] for x in entries if x["kind"] == "css"]
    faces = []
    for x in entries:
        if x["kind"] not in ("file", "url"): continue
        ext = x["src"].rsplit(".", 1)[-1].lower().split("?")[0]
        faces.append('@font-face { font-family: "%s"; src: url("%s") format("%s"); font-weight: %s; font-style: %s; font-display: swap; }'
                     % (x["family"], x["src"], FMT.get(ext, "woff2"), x.get("weight") or "400", x.get("style") or "normal"))
    (site / CSS).write_text("/* The site's own fonts (Bilvo builder: upload or link a font). */\n" + "\n".join(imports + faces) + "\n")
    _link_pages(site)


def _pages(site):
    return [f for f in Path(site).rglob("*.html") if not (set(f.relative_to(site).parts) & SKIP)]


def _link_pages(site):
    """<link rel=stylesheet href=gs-fonts.css> in every page's <head>, once (pages in folders get ../ in front)."""
    for f in _pages(site):
        t = f.read_text(errors="ignore")
        if CSS in t or not gshtml.has_head_end(t): continue
        href = "../" * (len(f.relative_to(site).parts) - 1) + CSS
        f.write_text(gshtml.before_head_end(t, '<link rel="stylesheet" href="%s">\n' % href))


def add_file(site, name, data, family="", weight="400", style="normal"):
    site = Path(site)
    ext = str(name or "").rsplit(".", 1)[-1].lower()
    if ext not in FMT: raise ValueError("Use a font file: .woff2, .woff, .ttf or .otf.")
    if not data or len(data) > MAX_BYTES: raise ValueError("That font file is empty or bigger than 8 MB.")
    if data[:4] not in MAGIC: raise ValueError("That file isn't a font.")
    weight = weight if re.fullmatch(r"[1-9]00", str(weight)) else "400"
    style = "italic" if style == "italic" else "normal"
    stem = re.sub(r"[-_]+", " ", Path(name).stem)
    if not _family(family):                         # "Satoshi-BoldItalic.woff2" → the font "Satoshi", weight 700, italic
        W = [("extrabold", "800"), ("ultrabold", "800"), ("semibold", "600"), ("demibold", "600"), ("extralight", "200"), ("ultralight", "200"),
             ("black", "900"), ("heavy", "900"), ("bold", "700"), ("medium", "500"), ("regular", "400"), ("book", "400"), ("normal", "400"), ("light", "300"), ("thin", "100"), ("hairline", "100")]
        low = stem.lower().replace(" ", "")
        if "italic" in low: style = "italic"
        for k, w in W:
            if k in low: weight = w; break
        stem = re.sub(r"(?i)\s*(extra|ultra|semi|demi)?\s*(bold|black|heavy|medium|regular|book|normal|light|thin|hairline)?\s*(italic|oblique)?\s*$", "", stem).strip() or stem
        stem = re.sub(r"(?i)\s+(var|variable|vf|webfont|web)$", "", stem).strip() or stem
    fam = _family(family) or _family(stem) or "My font"
    slug = re.sub(r"[^a-z0-9]+", "-", fam.lower()).strip("-") or "font"
    fn = "%s-%s%s.%s" % (slug, weight, "-italic" if style == "italic" else "", ext)
    (site / DIR).mkdir(exist_ok=True); (site / DIR / fn).write_bytes(data)
    entries = [x for x in _load(site) if not (x["family"] == fam and x.get("weight") == weight and x.get("style") == style)]
    e = {"family": fam, "kind": "file", "src": "%s/%s" % (DIR, fn), "weight": weight, "style": style}
    entries.append(e); _write(site, entries)
    return dict(e, value=value_of(fam))


def add_link(site, url, family=""):
    url = str(url or "").strip()
    if not re.fullmatch(r"https://[^\s\"'()<>\\]{4,400}", url): raise ValueError("Paste a link that starts with https://")
    file_ = re.search(r"\.(woff2|woff|ttf|otf)(\?|$)", url, re.I)
    fam = _family(family)
    if not fam and not file_:                       # a stylesheet link often names its font: ?family=Inter:400 / ?f[]=satoshi
        m = re.search(r"(?:family=|f\[\]=)([A-Za-z][\w+ %-]{1,40})", url)
        if m: fam = _family(re.sub(r"[+%20]+", " ", m.group(1).split(":")[0].split("@")[0]).title())
    if not fam: raise ValueError("Type the font's name, exactly as the font site shows it.")
    entries = [x for x in _load(site) if x["src"] != url]
    e = {"family": fam, "kind": "url" if file_ else "css", "src": url, "weight": "400", "style": "normal"}
    entries.append(e); _write(site, entries)
    return dict(e, value=value_of(fam))


def remove(site, family):
    entries = [x for x in _load(site) if x["family"] != family]
    _write(site, entries)
    return listing(site)
