#!/usr/bin/env python3
"""Figma → Bilvo (2026-11-04: "allow user to connect with their Figma … and build website live from Figma").

Reads a Figma design with the customer's own Figma key (a personal access token they made in Figma → Settings →
Security) through Figma's REST API, so it works with every AI (Claude, ChatGPT, Cursor, Copilot) and with free Figma
accounts. Figma counts design reads: free (View / Collab) seats get about 20 a month, paid seats 10-20 a minute — so a
pull uses as few as possible: 2 reads with a frame link (the frame + its pictures), 3 with a file link.

  gsfigma.py check                         is a key saved, and does Figma accept it (doesn't use a design read)
  gsfigma.py pull <site folder> <figma link> [--frames N]
        → <site>/.grayskills/figma/latest/: design.md (read this first: frames, colours, fonts, sizes, spacing,
          every text), design.json (the layer tree, simplified), <frame>.png (how each frame looks), images/ (the
          photos and pictures used, by their Figma image id), and the link in <site>/.grayskills/figma.json
  gsfigma.py diff <site folder>            what changed in Figma since the design last BUILT into the site
  gsfigma.py again <site folder>           pull the linked design again (for "Update from Figma") + that diff
  gsfigma.py built <site folder>           the site now matches latest/: the next update compares with it

The key never leaves this workspace: ~/.gsws/figma_key (0600), sent only to api.figma.com.
"""
import json, os, re, shutil, sys, time, urllib.error, urllib.parse, urllib.request
from pathlib import Path

H = Path.home(); G = H / ".gsws"
KEY = G / "figma_key"
LOG = G / "figma_reads.json"
API = "https://api.figma.com/v1"
MAX_FRAMES = 6


class Stop(Exception):
    pass


def key():
    try: k = KEY.read_text().strip()
    except Exception: k = ""
    return k or os.environ.get("FIGMA_TOKEN", "").strip()


def save_key(k):
    k = (k or "").strip()
    if not re.fullmatch(r"fig[a-z]{0,3}_[A-Za-z0-9_\-]{20,200}", k): return {"error": "bad_key"}
    me = call("/me", k, tier=3)
    if me.get("error") == "denied" and "scope" not in (me.get("detail") or "").lower():
        return {"error": "denied", "message": "Figma didn't accept that key. Copy it again from Figma (Figma shows it only once), or make a new one."}
    if "error" in me and me.get("error") != "denied": return me
    if "error" in me: me = {}                       # a real key without "Current user: read": fine, the design reads are what count
    G.mkdir(parents=True, exist_ok=True)
    tmp = KEY.with_suffix(".tmp"); tmp.write_text(k); os.chmod(tmp, 0o600); tmp.replace(KEY)
    return {"ok": True, "handle": me.get("handle") or "", "email": me.get("email") or ""}


def forget_key():
    KEY.unlink(missing_ok=True); return {"ok": True}


def note_read(tier):
    """How many design reads this month (tier 1 = the ones Figma limits hardest)."""
    try: d = json.loads(LOG.read_text())
    except Exception: d = {}
    m = time.strftime("%Y-%m")
    if d.get("month") != m: d = {"month": m}
    d["t%d" % tier] = d.get("t%d" % tier, 0) + 1
    try: LOG.write_text(json.dumps(d))
    except Exception: pass
    return d


def reads():
    try: d = json.loads(LOG.read_text())
    except Exception: return 0
    return d.get("t1", 0) if d.get("month") == time.strftime("%Y-%m") else 0


def call(path, k=None, tier=1, raw=False):
    k = k or key()
    if not k: return {"error": "no_key", "message": "No Figma key yet. Connect Figma in the builder (Settings → Figma) first."}
    req = urllib.request.Request(API + path, headers={"X-Figma-Token": k, "User-Agent": "Bilvo-builder"})
    try:
        with urllib.request.urlopen(req, timeout=90) as r:
            note_read(tier); body = r.read()
            return body if raw else json.loads(body)
    except urllib.error.HTTPError as e:
        note_read(tier)
        if e.code == 429:
            wait = e.headers.get("Retry-After") or ""
            return {"error": "limit", "message": "Figma's read limit is reached for this Figma account%s. Free Figma accounts get about 20 design "
                    "reads a month; a paid Figma seat (Dev or Full) gets many more." % (" (try again in %s seconds)" % wait if wait.isdigit() and int(wait) < 3600 else "")}
        if e.code in (401, 403):
            try: detail = e.read()[:300].decode("utf-8", "replace")
            except Exception: detail = ""
            return {"error": "denied", "detail": detail, "message": "Figma didn't accept the key, or this account can't open that file. Check the key has "
                    "'File content: read' and that the file is shared with this Figma account."}
        if e.code == 404: return {"error": "not_found", "message": "Figma couldn't find that file or frame. Check the link."}
        return {"error": "figma_%d" % e.code, "message": "Figma said: %s" % e.read()[:200].decode("utf-8", "replace")}
    except Exception as e:
        return {"error": "network", "message": "Couldn't reach Figma (%s)." % repr(e)[:120]}


def clean_link(url):
    """A link as typed in a sentence: the full stop, comma or bracket after it isn't part of it."""
    return re.sub(r"[.,;:!?)\]}>\"'’”]+$", "", (url or "").strip())


def parse_link(url):
    """https://www.figma.com/design/<file>/<name>?node-id=12-34 → (file key, node id or None). A branch link reads the
    branch (/design/<file>/branch/<branch>/…); an instance id (I12-34;56-78) is kept as Figma writes it."""
    url = clean_link(url)
    m = re.search(r"figma\.com/(?:design|file|proto|board|make)/([A-Za-z0-9]{10,64})(?:/branch/([A-Za-z0-9]{10,64}))?", url or "")
    if not m: return None, None
    q = urllib.parse.parse_qs(urllib.parse.urlparse(url).query)
    node = (q.get("node-id") or [None])[0]
    if node: node = node.replace("-", ":")
    if node and not re.fullmatch(r"I?\d+:\d+(?:;\d+:\d+)*", node): node = None
    return m.group(2) or m.group(1), node


# ---------------- the layer tree, simplified for building ----------------
def hexof(c, a=1.0):
    if not c: return None
    r, g, b = (round(c.get(x, 0) * 255) for x in "rgb")
    al = round(c.get("a", 1) * a, 3)
    return "#%02x%02x%02x" % (r, g, b) + ("" if al >= 0.999 else "%02x" % round(al * 255))


def paint(p):
    if not p or p.get("visible") is False: return None
    t = p.get("type"); op = p.get("opacity", 1)
    if t == "SOLID": return {"color": hexof(p.get("color"), op)}
    if t and t.startswith("GRADIENT"):
        return {"gradient": t.split("_", 1)[1].lower(), "stops": [[round(s.get("position", 0), 3), hexof(s.get("color"))] for s in p.get("gradientStops") or []]}
    if t == "IMAGE": return {"image": p.get("imageRef"), "fit": (p.get("scaleMode") or "FILL").lower()}
    return None


MAX_NODES = 6000                  # a huge file: the AI gets the first 6000 layers (its PNG still shows the whole frame)


def simplify(n, ox=0, oy=0, depth=0, budget=None):
    budget = budget if budget is not None else [MAX_NODES]
    if n.get("visible") is False or depth > 40 or budget[0] <= 0: return None
    budget[0] -= 1
    bb = n.get("absoluteBoundingBox") or {}
    out = {"id": n.get("id"), "name": n.get("name"), "type": n.get("type")}
    if bb: out["box"] = [round(bb.get("x", 0) - ox), round(bb.get("y", 0) - oy), round(bb.get("width", 0)), round(bb.get("height", 0))]
    if n.get("layoutMode") in ("HORIZONTAL", "VERTICAL"):
        out["stack"] = {"dir": "row" if n["layoutMode"] == "HORIZONTAL" else "column", "gap": n.get("itemSpacing", 0),
                        "pad": [n.get("paddingTop", 0), n.get("paddingRight", 0), n.get("paddingBottom", 0), n.get("paddingLeft", 0)],
                        "main": (n.get("primaryAxisAlignItems") or "MIN").lower(), "cross": (n.get("counterAxisAlignItems") or "MIN").lower(),
                        "wrap": n.get("layoutWrap") == "WRAP"}
    for k_, k2 in (("layoutSizingHorizontal", "w"), ("layoutSizingVertical", "h")):
        if n.get(k_): out.setdefault("size", {})[k2] = n[k_].lower()
    fills = [x for x in (paint(p) for p in n.get("fills") or []) if x]
    if fills: out["fill"] = fills
    strokes = [x for x in (paint(p) for p in n.get("strokes") or []) if x]
    if strokes and n.get("strokeWeight"): out["stroke"] = {"paint": strokes[0], "width": n.get("strokeWeight")}
    if n.get("cornerRadius"): out["radius"] = n["cornerRadius"]
    elif n.get("rectangleCornerRadii"): out["radius"] = n["rectangleCornerRadii"]
    if n.get("opacity", 1) < 1: out["opacity"] = round(n["opacity"], 3)
    fx = [e for e in n.get("effects") or [] if e.get("visible", True)]
    if fx: out["effects"] = [{"type": e.get("type", "").lower(), "color": hexof(e.get("color")), "x": (e.get("offset") or {}).get("x", 0),
                              "y": (e.get("offset") or {}).get("y", 0), "blur": e.get("radius", 0), "spread": e.get("spread", 0)} for e in fx]
    if n.get("type") == "TEXT":
        s = n.get("style") or {}
        out["text"] = n.get("characters", "")
        out["font"] = {"family": s.get("fontFamily"), "weight": s.get("fontWeight"), "size": s.get("fontSize"), "line": s.get("lineHeightPx"),
                       "spacing": s.get("letterSpacing"), "align": (s.get("textAlignHorizontal") or "").lower(), "case": (s.get("textCase") or "").lower() or None,
                       "italic": bool(s.get("italic")) or None}
        out["font"] = {k_: v for k_, v in out["font"].items() if v not in (None, "", 0) or k_ == "spacing" and v}
    if n.get("type") in ("VECTOR", "BOOLEAN_OPERATION", "STAR", "LINE", "ELLIPSE", "REGULAR_POLYGON") and bb and max(bb.get("width", 0), bb.get("height", 0)) <= 96:
        out["icon"] = True                                    # draw it as a small SVG (or use a matching icon)
    kids = [x for x in (simplify(c, ox, oy, depth + 1, budget) for c in n.get("children") or []) if x]
    if kids: out["children"] = kids
    return out


def walk(n):
    yield n
    for c in n.get("children") or []: yield from walk(c)


def summary(frames, imgs):
    """design.md: what the AI reads first."""
    colors, fonts, sizes, gaps, texts = {}, {}, {}, {}, []
    for f in frames:
        for n in walk(f):
            for p in n.get("fill") or []:
                if p.get("color"): colors[p["color"]] = colors.get(p["color"], 0) + 1
            if n.get("font"):
                fo = n["font"]; k = "%s %s" % (fo.get("family"), fo.get("weight"))
                fonts[k] = fonts.get(k, 0) + 1
                if fo.get("size"): sizes[fo["size"]] = sizes.get(fo["size"], 0) + 1
            if n.get("stack"): gaps[n["stack"]["gap"]] = gaps.get(n["stack"]["gap"], 0) + 1
            if n.get("text"): texts.append("- [%s] %s" % (n.get("name"), n["text"].replace("\n", " / ")[:300]))
    top = lambda d, k=12: ", ".join("%s (×%d)" % (a, b) for a, b in sorted(d.items(), key=lambda x: -x[1])[:k])
    L = ["# Figma design", "", "Build this exactly: same layout, spacing, colours, fonts and words. The PNG of each frame shows how it",
         "must look; design.json has every layer with its box (x, y, width, height from the frame's top-left), auto layout",
         "(stack: row/column, gap, padding), fills, radius, shadows and text styles. Photos are in images/ by their Figma id.", "",
         "## Frames"]
    for f in frames: L.append("- %s — %s×%s px → %s" % (f.get("name"), (f.get("box") or [0, 0, 0, 0])[2], (f.get("box") or [0, 0, 0, 0])[3],
                                                          (f.get("shot") or "no picture: Figma couldn't draw it, use design.json")))
    L += ["", "## Colours (most used first)", top(colors, 16) or "-", "", "## Fonts (Google Fonts when they exist)", top(fonts) or "-", "",
          "## Text sizes (px)", top(sizes) or "-", "", "## Gaps in auto layout (px)", top(gaps) or "-", "",
          "## Pictures", ("%d photos/pictures saved in images/" % len(imgs)) if imgs else "none", "", "## Every text, in order", *texts[:400]]
    return "\n".join(L) + "\n"


def safe(name):
    return (re.sub(r"[^a-z0-9]+", "-", (name or "frame").lower()).strip("-") or "frame")[:50]


def shot_name(f, used):
    """One picture per frame, never two frames on one file (two "Desktop" frames, names in other alphabets)."""
    n = safe(f.get("name")); i = re.sub(r"[^0-9a-z]+", "-", str(f.get("id") or "").lower()).strip("-")
    n = n if n not in used and n != "frame" else "%s-%s" % (n, i)
    used.add(n); return n + ".png"


def fetch(url, dest):
    req = urllib.request.Request(url, headers={"User-Agent": "Bilvo-builder"})
    with urllib.request.urlopen(req, timeout=120) as r, open(dest, "wb") as f: shutil.copyfileobj(r, f, 1 << 16)


def pull(site, link, frames_max=MAX_FRAMES):
    frames_max = max(1, min(int(frames_max or MAX_FRAMES), MAX_FRAMES))     # never more than MAX_FRAMES (each is a picture to read)
    site = Path(site).expanduser()
    link = clean_link(link)
    if re.search(r"figma\.com/community/", link or ""):
        return {"error": "community", "message": "That's a Figma Community file. Open it in Figma, choose Open in Figma (it copies it to your drafts), then send that link."}
    fk, node = parse_link(link)
    if not fk: return {"error": "bad_link", "message": "That isn't a Figma design link (figma.com/design/…)."}
    ids = [node] if node else []
    if not ids:                                       # a file link: the frames of its first page (1 read)
        f = call("/files/%s?depth=2" % fk)
        if "error" in f: return f
        pages = (f.get("document") or {}).get("children") or []
        top = [c for p in pages[:1] for c in p.get("children") or [] if c.get("type") in ("FRAME", "COMPONENT", "SECTION") and c.get("visible", True)]
        ids = [c["id"] for c in top][:frames_max]
        if not ids: return {"error": "empty", "message": "The file's first page has no frames to build from. Send the link of the frame you want (right-click it → Copy link)."}
    d = call("/files/%s/nodes?ids=%s" % (fk, urllib.parse.quote(",".join(ids))))      # the frames, every layer (1 read)
    if "error" in d: return d
    frames, raw = [], d.get("nodes") or {}
    for i in ids:
        doc = (raw.get(i) or {}).get("document")
        if not doc: continue
        if doc.get("type") in ("CANVAS",):            # a whole page: its frames
            for c in [c for c in doc.get("children") or [] if c.get("type") in ("FRAME", "COMPONENT", "SECTION")][:frames_max]:
                bb = c.get("absoluteBoundingBox") or {}; s = simplify(c, bb.get("x", 0), bb.get("y", 0))
                if s: frames.append(s)
            continue
        bb = doc.get("absoluteBoundingBox") or {}
        s = simplify(doc, bb.get("x", 0), bb.get("y", 0))
        if s: frames.append(s)
    if not frames: return {"error": "empty", "message": "Nothing visible to build in that frame."}
    out = site / ".grayskills" / "figma"
    tmp = out / ("pull-%d" % time.time()); (tmp / "images").mkdir(parents=True, exist_ok=True)
    # how each frame looks (1 read for all of them); a very tall frame at 1x so the picture stays usable
    scale = 1 if max((f.get("box") or [0, 0, 0, 0])[3] for f in frames) > 4000 else 2
    r = call("/images/%s?ids=%s&format=png&scale=%d" % (fk, urllib.parse.quote(",".join(f["id"] for f in frames)), scale))
    if isinstance(r, dict) and r.get("error"):        # no pictures: the last good pull stays as it was
        shutil.rmtree(tmp, ignore_errors=True); return r
    shots, used = [], set()
    for f in frames:
        u = (r.get("images") or {}).get(f["id"]) if isinstance(r, dict) else None
        if u:
            nm = shot_name(f, used)
            try: fetch(u, tmp / nm); shots.append(nm); f["shot"] = nm
            except Exception: pass
    # the photos used (image fills): their files (a lighter Figma read)
    refs = {p["image"] for f in frames for n in walk(f) for p in n.get("fill") or [] if p.get("image")}
    imgs = []
    if refs:
        im = call("/files/%s/images" % fk, tier=2)
        for ref, u in ((im.get("meta") or {}).get("images") or {}).items() if isinstance(im, dict) else []:
            if ref in refs and u:
                try:
                    dest = tmp / "images" / (re.sub(r"[^A-Za-z0-9]", "", ref)[:40] + ".png"); fetch(u, dest); imgs.append(dest.name)
                except Exception: pass
    (tmp / "design.json").write_text(json.dumps({"file": fk, "link": link, "frames": frames}, separators=(",", ":")))
    (tmp / "design.md").write_text(summary(frames, imgs))
    latest, prev = out / "latest", out / "previous"
    if latest.exists():
        if prev.exists(): shutil.rmtree(prev, ignore_errors=True)
        latest.rename(prev)
    tmp.rename(latest)
    (site / ".grayskills").mkdir(parents=True, exist_ok=True)
    (site / ".grayskills" / "figma.json").write_text(json.dumps({"link": link, "file": fk, "node": node, "pulled": time.time(),
                                                                  "frames": [f["name"] for f in frames]}))
    return {"ok": True, "folder": str(latest), "frames": [f["name"] for f in frames], "pictures": len(imgs), "shots": shots,
            "missing_shots": [f["name"] for f in frames if not f.get("shot")], "reads_this_month": reads()}


def built(site):
    """The site now matches latest/ (after a build or an update): the next "Update from Figma" compares with this."""
    base = Path(site).expanduser() / ".grayskills" / "figma"
    if not (base / "latest").exists(): return {"error": "no_pull", "message": "Nothing pulled from Figma yet."}
    if (base / "built").exists(): shutil.rmtree(base / "built", ignore_errors=True)
    shutil.copytree(base / "latest", base / "built")
    return {"ok": True}


def diff(site):
    """What changed between the last two pulls: texts, colours, layers added / removed / moved / resized."""
    base = Path(site).expanduser() / ".grayskills" / "figma"
    old = base / "built" if (base / "built" / "design.json").exists() else base / "previous"     # what the site was built from
    try:
        a = json.loads((old / "design.json").read_text()); b = json.loads((base / "latest" / "design.json").read_text())
    except Exception: return {"error": "no_previous", "message": "Nothing built from Figma yet: build it all from latest/."}
    idx = lambda d: {n["id"]: n for f in d["frames"] for n in walk(f)}
    A, B = idx(a), idx(b)
    out = []
    for i, n in B.items():
        o = A.get(i)
        if not o: out.append("added: %s (%s)" % (n.get("name"), n.get("type"))); continue
        if n.get("text") != o.get("text"): out.append("text of %s: “%s” → “%s”" % (n.get("name"), (o.get("text") or "")[:120], (n.get("text") or "")[:120]))
        if n.get("fill") != o.get("fill"): out.append("colour/fill of %s changed" % n.get("name"))
        if n.get("font") != o.get("font"): out.append("text style of %s changed" % n.get("name"))
        if n.get("box") != o.get("box"): out.append("size/position of %s: %s → %s" % (n.get("name"), o.get("box"), n.get("box")))
        if n.get("stack") != o.get("stack"): out.append("layout of %s changed" % n.get("name"))
    for i, o in A.items():
        if i not in B: out.append("removed: %s" % o.get("name"))
    return {"ok": True, "changes": out[:300], "count": len(out)}


def again(site):
    try: link = json.loads((Path(site).expanduser() / ".grayskills" / "figma.json").read_text())["link"]
    except Exception: return {"error": "no_link", "message": "This site isn't linked to a Figma design yet."}
    r = pull(site, link)
    if r.get("ok"): r["diff"] = diff(site)
    return r


def main(a):
    if not a: print(__doc__); return 2
    c = a[0]
    if c == "check":
        if not key(): r = {"error": "no_key", "message": "No Figma key saved. If Figma is connected through your AI instead, use its Figma tools."}
        else: me = call("/me", tier=3); r = me if "error" in me else {"ok": True, "handle": me.get("handle"), "reads_this_month": reads()}
    elif c == "pull" and len(a) >= 3:
        n = int(a[a.index("--frames") + 1]) if "--frames" in a else MAX_FRAMES
        r = pull(a[1], a[2], max(1, min(n, 12)))
    elif c == "diff" and len(a) >= 2: r = diff(a[1])
    elif c == "again" and len(a) >= 2: r = again(a[1])
    elif c == "built" and len(a) >= 2: r = built(a[1])
    else: print(__doc__); return 2
    if r.get("ok") and c in ("pull", "again"):
        print("Figma design saved in %s (frames: %s; %d pictures). Read design.md first, look at each frame's PNG, then build it."
              % (r["folder"], ", ".join(r["frames"]), r["pictures"]))
        if r.get("missing_shots"): print("Figma couldn't draw a picture of: %s (build those from design.json)." % ", ".join(r["missing_shots"]))
        print("When the site matches the design: python3 /opt/gsws/gsfigma.py built %s" % a[1])
        if c == "again": print("Changes since the last pull:\n" + "\n".join("- " + x for x in (r.get("diff") or {}).get("changes") or ["(none found)"]))
        print("Figma reads this month: %d (free Figma accounts get about 20)." % r["reads_this_month"])
    else: print(json.dumps(r, indent=1))
    return 0 if r.get("ok") else 1


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
