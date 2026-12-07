"""The workspace side of the "Embed code" block (gsembed.js; 2026-11-15).

- assets/bilvo-embed.htm: the sealed page the pasted code runs in on the builder's canvas (the canvas page itself may run no
  scripts). Served by the workspace for the builder whatever the site's folder holds (bilvo-embed.htm here, made by
  `node gsembed.js loader`); it is never part of the site or of a publish (the live site and Preview write the frame's page
  themselves, gsembed.js RUNTIME).
- a published page with an Embed block always has the block's styles + script (gsembed.js css), even if an AI wrote the
  block by hand.
Never raises: a page is published as it is rather than not at all."""
import re, subprocess
from pathlib import Path

LOADER_REL = "assets/bilvo-embed.htm"
LOADER = Path(__file__).with_name("bilvo-embed.htm")
MAKER = Path(__file__).with_name("gsembed.js")
SKIP = {".grayskills", "node_modules", ".git", "uploads", "cms", "parts"}
_Q = r"""(?:[^>"']|"[^"]*"|'[^']*')*"""
TAG = re.compile(r"<div\b" + _Q + r"""\sdata-gs-embed(?=[\s>=/])""" + _Q + ">", re.I)


def loader_bytes():
    return LOADER.read_bytes()


def has(text):
    return bool(text) and "data-gs-embed" in text and TAG.search(text) is not None


_HEAD = []
OLD_TAGS = re.compile(r'<style id="gs-embed-style">[\s\S]*?</style>\s*|<script id="gs-embed-js">[\s\S]*?</script>\s*')


def head_tags():
    """gsembed.js headTags(), asked from node once per workspace start ("" if node can't answer)."""
    if not _HEAD:
        try:
            r = subprocess.run(["node", "-e", "process.stdout.write(require(%r).headTags())" % str(MAKER)], capture_output=True, text=True, timeout=20)
            _HEAD.append(r.stdout if r.returncode == 0 and 'id="gs-embed-js"' in r.stdout else "")
        except Exception as e: print("[embed] head", repr(e)[:120], flush=True); _HEAD.append("")
    return _HEAD[0]


def with_head(text):
    """The block's current styles + script in the page's <head>, once (an older copy is replaced: a page saved before a fix
    gets the fixed script on its next preview, publish or editor visit). Unchanged when the page already has them."""
    tags = head_tags()
    if not tags or not text or tags in text: return text
    t = OLD_TAGS.sub("", text)
    m = re.search(r"<meta\s+charset[^>]*>", t, re.I) or re.search(r"<head\b[^>]*>", t, re.I)
    return t[:m.end()] + "\n" + tags + t[m.end():] if m else tags + t


def refresh(text):
    """A served page with an Embed block: its head tags made current (cheap when they already are)."""
    if not text or 'id="gs-embed-js"' not in text and not has(text): return text
    try: return with_head(text)
    except Exception as e: print("[embed] refresh", repr(e)[:120], flush=True); return text


def publish(src):
    """A published copy (folder): every page with an Embed block has the block's up-to-date styles + script."""
    src = Path(src); n_ = 0
    for f in sorted(src.rglob("*.html")):
        try:
            rel = f.relative_to(src)
            if any(x in SKIP or x.startswith(".") for x in rel.parts) or not f.is_file() or f.is_symlink(): continue
            t = f.read_text(errors="replace")
            if not has(t): continue
            n = with_head(t); n_ += 1
            if n != t: f.write_text(n)
        except Exception as e: print("[embed] publish", f.name, repr(e)[:120], flush=True)
    return n_


# ---------- who may bring in code (QA 2026-11-15): the code runs scripts, so it follows Custom code's rules ----------
# - an outside AI (MCP element_edit, any op: the block, block_set, html_replace, insert html) only with the connection's
#   "Custom code" switch on (the gateway then sends allow_embed); otherwise no NEW code may appear on the page
# - an invited editor (not the owner) on a shared site: never new code; blocks already there may be moved or copied
CODE = re.compile(r"""\sdata-code\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))""", re.I)


def codes(text):
    """The code of every Embed block on a page (a set of base64 strings)."""
    out = set()
    if not text or "data-gs-embed" not in text: return out
    for m in TAG.finditer(text):
        c = CODE.search(m.group(0))
        if c: out.add(c.group(1) or c.group(2) or c.group(3) or "")
    return out


def new_codes(old, new):
    return codes(new) - codes(old)


def member_guard(old, new):
    """An editor's save: Embed code that wasn't on the page before is taken out of it (the block stays, empty)."""
    bad = new_codes(old, new)
    if not bad: return new, 0
    n = [0]
    def one(m):
        t = m.group(0); c = CODE.search(t)
        if c and (c.group(1) or c.group(2) or c.group(3) or "") in bad:
            n[0] += 1; return t[:c.start()] + t[c.end():]
        return t
    return TAG.sub(one, new), n[0]
