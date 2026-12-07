"""Bring a big list into the CMS from a spreadsheet (2026-10-24): an import copies 10 items per list; the rest come
from a CSV (any spreadsheet, or the export file of their old platform), with no AI and almost no cost.

  template(site, collection)               → CSV text: the collection's columns + its items (a ready file to fill in)
  import_rows(site, collection, data, name, mode="add", keep=None) → {added, updated, skipped, unmatched, images, errors}

Reads: .csv (comma, semicolon or tab; UTF-8 or UTF-16), WordPress export .xml (posts), and the usual column names of
Webflow, Shopify, Squarespace and WordPress CSV exports. Limits: 2,000 items per collection, 5 MB per CSV, 24 MB per XML.
Photos in the sheet are web addresses: copied in the background through the import's safe fetcher (public addresses only,
size-capped, metadata stripped), the item showing the original until its copy is in.
"""
import csv, hashlib, io, json, re, threading, time
from pathlib import Path

import gscms

MAX_ITEMS, CSV_MAX, XML_MAX, IMG_MAX = 2000, 5 << 20, 24 << 20, 10 << 20
SYN = {
    "title": ["title", "name", "posttitle", "producttitle", "heading", "itemname"],
    "slug": ["slug", "handle", "postslug", "urlslug", "postname", "permalink"],
    "richtext": ["body", "content", "bodyhtml", "postcontent", "postbody", "description", "text", "richtext", "contenthtml"],
    "image": ["image", "imagesrc", "featuredimage", "mainimage", "thumbnail", "thumbnailimage", "photo", "picture", "coverimage", "imageurl"],
    "date": ["date", "publishedon", "publishdate", "pubdate", "postdate", "createdon", "published"],
    "link": ["link", "url", "website", "href"],
    "number": ["price", "variantprice", "amount", "number", "order", "rating"],
}
LOCKS, RUNNING = {}, {}
IMG_TOTAL, IMG_TIME = 800 << 20, 3600              # photos copied per run: 800 MB / one hour at most


def norm(s): return re.sub(r"[^a-z0-9]", "", str(s or "").lower())


def clean_rich(v):
    """Only simple formatting survives (the one sanitiser, gssafe.py)."""
    import gssafe
    return gssafe.clean_rich(v)


def fields_of(p, name):
    sc = gscms.schema(p)
    if name not in sc: raise ValueError("That collection doesn't exist.")
    return sc[name].get("fields", [])


def template(p, name):
    fs = fields_of(p, name); cols = ["slug"] + [f["name"] for f in fs if f["name"] != "slug"]
    out = io.StringIO(); w = csv.writer(out); w.writerow(cols)
    for it in gscms.items(p, name)[:MAX_ITEMS]:
        w.writerow([("" if it.get(c) is None else it.get(c)) if not isinstance(it.get(c), (list, dict)) else json.dumps(it.get(c)) for c in cols])
    return out.getvalue()


def read_csv(data):
    if len(data) > CSV_MAX: raise ValueError("The spreadsheet is over 5 MB. Split it into smaller files.")
    text = data.decode("utf-16") if data[:2] in (b"\xff\xfe", b"\xfe\xff") else data.decode("utf-8-sig", "replace")
    try: dialect = csv.Sniffer().sniff(text[:20000], delimiters=",;\t")
    except Exception: dialect = csv.excel
    rows = list(csv.reader(io.StringIO(text), dialect))
    if not rows: raise ValueError("The spreadsheet is empty.")
    head = rows[0]; return head, [dict(zip(head, r)) for r in rows[1:] if any(x.strip() for x in r)]


def read_wxr(data):
    """WordPress export (Tools → Export): its published posts."""
    if len(data) > XML_MAX: raise ValueError("The export file is over 24 MB. Export one category at a time.")
    if re.search(rb"<!DOCTYPE|<!ENTITY", data, re.I): raise ValueError("That export file can't be read.")   # no entity tricks, anywhere
    import xml.etree.ElementTree as ET
    root = ET.fromstring(data)
    ns = {"content": "http://purl.org/rss/1.0/modules/content/", "excerpt": "http://wordpress.org/export/1.2/excerpt/"}
    m = re.search(rb'xmlns:wp="([^"]+)"', data[:5000]); wpns = m.group(1).decode() if m else "http://wordpress.org/export/1.2/"
    rows, att = [], {}
    for it in root.iter("item"):
        if (it.findtext("{%s}post_type" % wpns) or "") == "attachment":
            att[it.findtext("{%s}post_id" % wpns) or ""] = it.findtext("{%s}attachment_url" % wpns) or ""
    for it in root.iter("item"):
        if (it.findtext("{%s}post_type" % wpns) or "") != "post" or (it.findtext("{%s}status" % wpns) or "") != "publish": continue
        thumb = next((m.findtext("{%s}meta_value" % wpns) for m in it.findall("{%s}postmeta" % wpns) if m.findtext("{%s}meta_key" % wpns) == "_thumbnail_id"), None)
        body = it.findtext("{%s}encoded" % ns["content"]) or ""
        img = att.get(thumb or "") or (re.search(r'<img[^>]+src="([^"]+)"', body) or [None, ""])[1]
        rows.append({"title": it.findtext("title") or "", "slug": it.findtext("{%s}post_name" % wpns) or "", "content": body,
                     "date": (it.findtext("{%s}post_date" % wpns) or "")[:10], "image": img,
                     "description": it.findtext("{%s}encoded" % ns["excerpt"]) or ""})
    return ["title", "slug", "content", "date", "image", "description"], rows


def match(head, fields):
    """Sheet column → field name, by the field's own name / label first, then the usual names of other platforms."""
    out, used = {}, set()
    for f in fields:
        cands = [norm(f["name"]), norm(f.get("label"))] + SYN.get(f["name"], []) + SYN.get(f.get("type", "text"), [])
        col = next((h for c in cands if c for h in head if norm(h) == c and h not in used), None)
        if col: out[col] = f; used.add(col)
    if "slug" not in [f["name"] for f in out.values()]:
        col = next((h for h in head if norm(h) in SYN["slug"] and h not in used), None)
        if col: out[col] = {"name": "slug", "type": "slug"}
    return out


def value(v, t):
    v = "" if v is None else str(v).strip()
    if t == "richtext": return clean_rich(v)
    if t == "number":
        m = re.search(r"-?\d+(?:[.,]\d+)?", v.replace(",", "") if v.count(",") and v.count(".") else v)
        return float(m.group(0).replace(",", ".")) if m else None
    if t == "boolean": return v.lower() in ("1", "true", "yes", "y", "on", "published", "x")
    if t == "date":
        m = re.search(r"(\d{4})-(\d{1,2})-(\d{1,2})", v) or re.search(r"(\d{1,2})/(\d{1,2})/(\d{4})", v)
        if not m: return v[:10]
        a = m.groups(); y, mo, d = (a[0], a[1], a[2]) if len(a[0]) == 4 else (a[2], a[0], a[1])
        return "%s-%02d-%02d" % (y, int(mo), int(d))
    if t == "link": return v if re.match(r"(?i)(https?://|mailto:|tel:|/|#)", v) else ""
    if t == "image": return v if re.match(r"(?i)https?://", v) or re.fullmatch(r"[\w./-]{1,200}", v) else ""
    return re.sub(r"\s+", " ", v)[:2000]


def import_rows(p, name, data, filename, mode="add", keep=None):
    p = Path(p); fields = fields_of(p, name)
    head, rows = read_wxr(data) if filename.lower().endswith(".xml") else read_csv(data)
    cols = match(head, fields); types = {f["name"]: f.get("type", "text") for f in fields}
    if not cols: raise ValueError("None of the columns match this collection's fields (%s)." % ", ".join(f["name"] for f in fields))
    lock = LOCKS.setdefault(str(p) + name, threading.Lock())
    with lock:
        old = [] if mode == "replace" else gscms.items(p, name)
        by = {it.get("slug"): it for it in old}; added = updated = skipped = 0; errors = []; out = list(old)
        cap = gscms.room(p, name)                  # the plan's CMS items left for this collection (Free: 1,000 per site)
        if cap is not None: cap = max(cap, len(old))
        for i, r in enumerate(rows):
            it = {}
            for col, f in cols.items():
                v = value(r.get(col), "slug" if f["name"] == "slug" else types.get(f["name"], "text"))
                if v not in ("", None): it[f["name"]] = v
            if not it.get("title") and not it.get("name") and not it.get("slug"): skipped += 1; continue
            slug = gscms.slugify(it.get("slug") or it.get("title") or it.get("name") or "")
            if slug in by: by[slug].update(it); updated += 1; continue
            if len(out) >= MAX_ITEMS: errors.append("Only the first %d items fit in one collection." % MAX_ITEMS); break
            if cap is not None and len(out) >= cap: errors.append(gscms.FREE_CMS_MSG); break
            it["slug"] = slug; by[slug] = it; out.append(it); added += 1
        gscms.save_items(p, name, out, keep=keep); gscms.build(p)
    imgs = [f["name"] for f in fields if f.get("type") == "image"]
    pending = sum(1 for it in out for k in imgs if str(it.get(k) or "").startswith(("http://", "https://")))
    if pending and not RUNNING.get(str(p) + name):     # one photo copier per collection, however many sheets come in
        RUNNING[str(p) + name] = True; threading.Thread(target=fetch_images, args=(p, name), daemon=True).start()
    return {"added": added, "updated": updated, "skipped": skipped, "images": pending, "errors": errors[:5],
            "matched": {c: f["name"] for c, f in cols.items()}, "unmatched": [h for h in head if h not in cols][:20]}


def fetch_images(p, name):
    """The sheet's photos copied in, a few at a time; the items are saved every 20 photos (and at the end)."""
    import gsimport, gsupload
    p = Path(p); lock = LOCKS.setdefault(str(p) + name, threading.Lock())
    d = p / "images" / "cms"; d.mkdir(parents=True, exist_ok=True)
    try:
        tried = set()
        for _ in range(4):                    # sheets added while it runs are picked up on the next pass
            if not _fetch_images(p, name, lock, d, tried): break
    finally: RUNNING.pop(str(p) + name, None)


def _fetch_images(p, name, lock, d, tried):
    """One pass over the collection's web-address photos → True when there were new ones to try."""
    import gsimport, gsupload
    imgs = [f["name"] for f in fields_of(p, name) if f.get("type") == "image"]
    done = {}; n = 0; saved = 0; total = 0; t0 = time.time(); new = False
    for it in list(gscms.items(p, name)):
        if total > IMG_TOTAL or time.time() - t0 > IMG_TIME: break
        for k in imgs:
            u = str(it.get(k) or "")
            if not u.startswith(("http://", "https://")) or u in done or u in tried: continue
            tried.add(u); new = True
            try:
                _, st, ctype, data = gsimport.get(u, IMG_MAX)
                ext = ".png" if data[:4] == b"\x89PNG" else ".webp" if data[:4] == b"RIFF" else ".gif" if data[:4] == b"GIF8" else ".jpg" if data[:3] == b"\xff\xd8\xff" else None
                if st != 200 or not ext: done[u] = None; continue
                f = d / ("%s-%s%s" % (gscms.slugify(it.get("slug") or "item")[:40], hashlib.sha1(u.encode()).hexdigest()[:8], ext))
                f.write_bytes(data); total += len(data)
                if not gsupload.strip_meta(f): f.unlink(missing_ok=True); done[u] = None; continue
                done[u] = str(f.relative_to(p)); n += 1
            except Exception: done[u] = None
            time.sleep(0.2)
            if n >= saved + 20: _swap(p, name, imgs, done, lock); saved = n      # every 20 new photos, not on every miss
    if n > saved: _swap(p, name, imgs, done, lock)
    return new


def _swap(p, name, imgs, done, lock):
    with lock:
        its = gscms.items(p, name); ch = False
        for it in its:
            for k in imgs:
                v = it.get(k)
                if isinstance(v, str) and done.get(v): it[k] = done[v]; ch = True
        if ch: gscms.save_items(p, name, its); gscms.build(p)
