"""The Video block's styles + script (gsvideo.js headTags) kept current on pages saved before a fix (2026-12-02).

A page carries the video player script inside its own <head> (written when the block was added). A fix to that script
(2026-12-02: YouTube "Error 153" — the player frame must send the site's address) reached a page only when the builder
saved its video block again, so older pages kept the broken player in Preview and on the live site. Like Embed code blocks
(gsembeds.py): Preview and every publish put this version's tags in place of an older copy.
Never raises: a page is shown / published as it is rather than not at all."""
import re, subprocess
from pathlib import Path

MAKER = Path(__file__).with_name("gsvideo.js")
SKIP = {".grayskills", "node_modules", ".git", "uploads", "cms", "parts"}
MARK = re.compile(r"""\sdata-gs-video(?=[\s>=/])""", re.I)
OLD_TAGS = re.compile(r'<style id="gs-video-style">[\s\S]*?</style>\s*|<script id="gs-video-js">[\s\S]*?</script>\s*')
_HEAD = []


def head_tags():
    """gsvideo.js headTags(), asked from node once per workspace start ("" if node can't answer)."""
    if not _HEAD:
        try:
            r = subprocess.run(["node", "-e", "process.stdout.write(require(%r).headTags())" % str(MAKER)], capture_output=True, text=True, timeout=20)
            _HEAD.append(r.stdout if r.returncode == 0 and r.stdout.startswith('<style id="gs-video-style">') and 'id="gs-video-js"' in r.stdout else "")
        except Exception as e: print("[video] head", repr(e)[:120], flush=True); _HEAD.append("")
    return _HEAD[0]


def needs(text):
    """A page that already has the video tags (older copy) — only those are touched: a page without them is left alone."""
    return bool(text) and 'id="gs-video-js"' in text


def with_head(text):
    """This version's tags in place of the page's older copy, at the same spot as gsvideo.js withHead (after <meta charset>)."""
    tags = head_tags()
    if not tags or not text or tags in text: return text
    t = OLD_TAGS.sub("", text)
    m = re.search(r"<meta\s+charset[^>]*>", t, re.I) or re.search(r"<head\b[^>]*>", t, re.I)
    return t[:m.end()] + "\n" + tags + t[m.end():] if m else tags + t


def refresh(text):
    """A served page: its video tags made current (cheap when they already are)."""
    if not needs(text): return text
    try: return with_head(text)
    except Exception as e: print("[video] refresh", repr(e)[:120], flush=True); return text


def publish(src):
    """A published copy (folder): every page with the video tags gets this version's. Returns the pages changed."""
    src = Path(src); n_ = 0
    for f in sorted(src.rglob("*.html")):
        try:
            rel = f.relative_to(src)
            if any(x in SKIP or x.startswith(".") for x in rel.parts) or not f.is_file() or f.is_symlink(): continue
            t = f.read_text(errors="replace")
            if not needs(t): continue
            n = with_head(t)
            if n != t: f.write_text(n); n_ += 1
        except Exception as e: print("[video] publish", f.name, repr(e)[:120], flush=True)
    return n_
