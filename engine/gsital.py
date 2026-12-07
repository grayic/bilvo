"""Real italic letters for Google fonts, per site (B19, decision 6, 2026-11-22: "NEW sites only, or when the owner
turns italic on themselves. Existing sites' fonts and italics must not change on save").

The switch is a small file in the SITE's own record — the folder that travels with it (~/.gsws while it is open, ~/sites/<id>
while parked; gssites.PARKED / DUP_KEEP) — never guessed from the save that happens to run:
  "new"    written by gssites.new_site when the site is made (any kind: AI build, template, import, blank)
  "owner"  written when the owner turns italic on in the builder (/__theme {"ital_on": true})
No file = an existing site: every font address is exactly as before (gsedits._spec(f, False)), on every save from every path
(builder, AI app / MCP, shared parts, imports). On: gsedits / fontpick.js ask Google for the italic letters too.
"""
from pathlib import Path
import gssites

FILE = gssites.ITAL           # "ital"


def gdir_of(p):
    """The site record folder for a site folder: ~/.gsws for the open site (~/work/...), ~/sites/<id> for a parked one."""
    if not p: return None
    try:
        r = Path(p).resolve(); w = gssites.W.resolve(); s = gssites.SITES.resolve()
    except OSError: return None
    for a in [r] + list(r.parents):
        if a == w: return gssites.G
        if a.parent == s and a != s: return a
    return None


def on(p):
    g = gdir_of(p)
    try: return bool(g and (g / FILE).is_file() and not (g / FILE).is_symlink())
    except OSError: return False


def turn_on(p, why="owner"):
    """The owner turned italic on: from now on this site's font addresses ask for real italics. True when it is on."""
    g = gdir_of(p)
    if not g: return False
    f = g / FILE
    if f.is_symlink(): return False
    if not f.is_file():
        g.mkdir(parents=True, exist_ok=True); f.write_text(why)
    return True
