"""Auto text sizes on tablet / phone, per site (G3 phase 2, B14, step 6; decisions 1-3, 2026-11-22: "OFF for existing
sites with a one-click switch in the Style panel, ON for new sites").

Two places, the review's #1:
  the site's own record   a small file "autotext" in the folder that travels with the site (~/.gsws while it is open,
                          ~/sites/<id> while parked; gssites.PARKED / DUP_KEEP), written by gssites.new_site: this site's
                          DEFAULT is on. No file = a site made before step 6: off by default.
  the switch              edits["gs-site"]["auto"] = {"text": 1 | 0} in gs-edits.css (the builder's Style panel; Undo and
                          collab merge it like any edit). Stored "off" ({"text": 0}) sticks on a new site too.
on(site) = the switch if stored, else the default (gsedits.site_auto). Off: every saved and published byte as before.
"""
from pathlib import Path
import gssites, gsital

FILE = gssites.AUTOTEXT       # "autotext"


def default_on(p):
    g = gsital.gdir_of(p)
    try: return bool(g and (g / FILE).is_file() and not (g / FILE).is_symlink())
    except OSError: return False


def edits_of(p):
    """(edits, devices) of the site's gs-edits.css; a broken file reads as no edits (never a crash on a save)."""
    import gsedits
    try:
        f = Path(p) / "gs-edits.css"
        return gsedits.load(f.read_text(errors="replace") if f.is_file() else "")
    except Exception:
        return {}, [dict(d) for d in gsedits.DEV_DEF]


def on(p, edits=None):
    import gsedits
    if not p: return False
    if edits is None: edits = edits_of(p)[0]
    return gsedits.site_auto(edits, default_on(p))


def fix_text(p, text, ital=False):
    """The server's own copy of a gs-edits.css save while Auto is on (review #2): an older builder tab, a collaborator on the
    live builder or an AI app wrote it without the Auto rules → written again from its JSON. Off (every older site): the
    text exactly as it came. A file that can't be read is left as it is."""
    import gsedits
    try:
        if not gsedits.EDITS_RX.search(text or ""): return text
        edits, devs = gsedits.load(text)
        if not on(p, edits): return text
        return gsedits.render(edits, devs, ital=ital, auto=True)
    except Exception:
        return text
