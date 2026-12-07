"""Photos from the Bilvo photo library first (2026-10-24): the library holds thousands of pre-checked free
Unsplash photos by business type and by general scene (headshots, meetings, laptops, landscapes…). A build asks it first
and only searches Unsplash itself for the slots the library couldn't fill — far fewer searches, far less AI.

  python3 /opt/gsws/gsphotolib.py find <site folder> "<business in a few words>" "<slot>@WxH|<what the photo must show>" …
      → for each slot the library's best matches (writes .grayskills/photo-library.json), and the slots it had nothing for
  python3 /opt/gsws/gsphotolib.py use <site folder> <slot> <photo id>
      → downloads that photo at the slot's size into images/ (Unsplash's own download, counted for the photographer) and
        credits it in credits.json (the builder shows the credit and links it to Unsplash, as Unsplash asks)

Free Unsplash photos only; the full credit (photographer + Unsplash link) always travels with the photo.
"""
import json, os, re, sys, time, urllib.parse, urllib.request
from pathlib import Path

H = Path.home()
CLOUD = os.environ.get("GS_CLOUD") or os.environ.get("WS_RELAY") or "https://bilvo.io"


def _token():
    try: return (H / ".grayskills" / "token").read_text().strip()
    except Exception: return ""


def _post(path, body):
    req = urllib.request.Request(CLOUD.rstrip("/") + path, data=json.dumps(body).encode(), method="POST",
                                 headers={"Content-Type": "application/json", "User-Agent": "grayskills-builder",
                                          **({"Authorization": "Bearer " + _token()} if _token() else {})})
    with urllib.request.urlopen(req, timeout=40) as r: return json.loads(r.read())


STOP = set("photo image picture with from that this their your into over under near the and for a an of in on at to by "
           "showing show shows someone something".split())


def _root(w): return re.sub(r"(ings?|ers?|ed|es|s)$", "", w)[:5] if len(w) > 4 else w


def _words(t): return {_root(w) for w in re.findall(r"[a-z]{3,}", (t or "").lower()) if w not in STOP}     # baker ~ baking ~ bakery


def find(site, business, slots):
    rows = []
    for s in slots[:30]:
        slot, _, brief = s.partition("|")
        if re.fullmatch(r"[\w#.-]{1,50}(@\d{2,5}x\d{2,5})?", slot.strip()): rows.append({"slot": slot.strip(), "brief": brief.strip()[:300]})
    if not rows: sys.exit('Give slots like "hero@2880x1600|a baker kneading dough in a bright bakery".')
    try: d = _post("/api/cloud/photo-shortlist", {"business": business[:600], "slots": rows, "all": True})
    except Exception as e: d = {"slots": {}, "note": "the library isn't reachable right now (%s)" % str(e)[:80]}
    got = d.get("slots") or {}
    # only photos about what the slot needs: a business-pool photo must share a real word with the slot's words (a scene
    # pool the slot named — headshots, meetings — is about it already); a slot nothing matches goes to the customer's search
    briefs = {r["slot"]: _words(r["brief"]) for r in rows}
    for slot, rs in list(got.items()):
        bw = briefs.get(slot) or set()
        if bw: got[slot] = [r for r in rs if r.get("role") == "general" or bw & _words((r.get("alt") or "") + " " + (r.get("q") or ""))]
    out = {"business": business, "at": time.time(), "slots": {k: v for k, v in got.items() if v}}
    f = Path(site) / ".grayskills" / "photo-library.json"; f.parent.mkdir(parents=True, exist_ok=True); f.write_text(json.dumps(out, indent=1))
    missing = [r["slot"] for r in rows if not got.get(r["slot"])]
    return out, missing


def _size(slot):
    m = re.search(r"@(\d+)x(\d+)", slot)
    if not m: return 2400
    W, H_ = int(m.group(1)), int(m.group(2))
    return min(4000, max(1200, W, int(H_ * (16 / 9 if W >= H_ else 2 / 3) + 0.5)))


def use(site, slot, pid):
    site = Path(site)
    lib = json.loads((site / ".grayskills" / "photo-library.json").read_text())
    row = next((r for r in lib["slots"].get(slot, []) if r.get("id") == pid), None) or \
        next((r for rs in lib["slots"].values() for r in rs if r.get("id") == pid), None)
    if not row: sys.exit("That photo isn't in this site's library list. Run find first.")
    if not re.fullmatch(r"[\w-]{6,20}", pid) or "images.unsplash.com" not in (row.get("raw") or ""): sys.exit("Not a free Unsplash photo.")
    u = urllib.parse.urlsplit(row["raw"]); q = dict(urllib.parse.parse_qsl(u.query))
    q.update(w=str(_size(slot)), q="85", fm="jpg", fit="max")
    url = urllib.parse.urlunsplit((u.scheme, u.netloc, u.path, urllib.parse.urlencode(q), ""))
    with urllib.request.urlopen(urllib.request.Request(url, headers={"User-Agent": "grayskills"}), timeout=90) as r: data = r.read(25 << 20)
    if data[:3] != b"\xff\xd8\xff": sys.exit("That photo didn't download. Try another one.")
    (site / "images").mkdir(exist_ok=True)
    n = 1 + len([x for x in (site / "images").glob("*-%s.jpg" % pid)])
    name = "%d-%s.jpg" % (n, pid); (site / "images" / name).write_bytes(data)
    try:                                       # Unsplash's download tracking: the photographer's download count goes up
        urllib.request.urlopen(urllib.request.Request("https://unsplash.com/photos/%s/download?force=true" % pid, method="HEAD",
                                                      headers={"User-Agent": "grayskills"}), timeout=20).close()
    except Exception: pass
    cf = site / "credits.json"
    try: cr = json.loads(cf.read_text())
    except Exception: cr = {"source": "Unsplash", "photos": {}}
    cr.setdefault("photos", {})[name] = "%s — %s" % (row.get("by") or "Unsplash", row.get("html") or "https://unsplash.com/photos/" + pid)
    cf.write_text(json.dumps(cr, indent=1, ensure_ascii=False))
    return "images/" + name


if __name__ == "__main__":
    a = sys.argv[1:]
    if len(a) >= 4 and a[0] == "find":
        out, missing = find(a[1], a[2], a[3:])
        for slot, rs in out["slots"].items():
            print("%s:" % slot)
            for r in rs[:4]: print("   %s  %s  (%s, %sx%s)" % (r["id"], (r.get("alt") or "")[:70], r.get("by"), r.get("w"), r.get("h")))
        print("Not in the library (search these with Unsplash yourself, when it's connected): " + (", ".join(missing) or "none"))
    elif len(a) == 4 and a[0] == "use": print("Saved " + use(a[1], a[2], a[3]) + " — put it in that slot.")
    else: sys.exit(__doc__)
