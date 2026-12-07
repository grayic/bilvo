"""Bilvo CMS — content that lives in collections and is written into the site's plain HTML.

A site keeps its content in `cms/`:
  cms/schema.json    {"collections": {"posts": {"label": "Blog posts", "fields": [{"name": "title", "type": "text"}, ...],
                                                "detail": "blog/_post.html", "path": "blog/{slug}.html", "sort": "-date"}}}
  cms/posts.json     [{"slug": "first-post", "title": "...", ...}, ...]

Pages show a collection with one template item, inside an HTML <template> (never rendered, so browsers and the
quality checks ignore it):
  <div data-gs-collection="posts" data-gs-limit="3" data-gs-sort="-date" data-gs-filter="featured=true">
    <template data-gs-item><article class="card"> <h3 data-gs-field="title"></h3> <img data-gs-field="image">
      <a data-gs-link>Read</a> </article></template>
  </div>
`build` keeps the template and writes one copy per item after it (data-gs-generated), so the site stays
plain HTML any host can serve and the visual builder can edit. A collection with `detail` also gets one page per
item from that template file (files starting with "_" are templates, never published).

Field types: text, slug, richtext, image, date, link, number, boolean, select, color; a select with "ref" is a
reference to another collection's items (see "connected collections" below), and data-gs-filter takes several conditions.
  python3 gscms.py build <site folder>     (re)write every list and detail page
  python3 gscms.py check <site folder>     report problems (missing template, unknown field…)
"""
import collections, copy, hashlib, datetime, html, json, os, re, sys, threading, time
from pathlib import Path

from bs4 import BeautifulSoup, Tag

TYPES = {"text", "slug", "richtext", "image", "date", "link", "number", "boolean", "select", "color"}
SKIP = {".grayskills", "node_modules", ".git", "uploads", "dist-cache", "cms", "parts", "CLAUDE.md", "AGENTS.md"}   # parts/: shared components, never pages


def is_template(rel):
    return Path(rel).name.startswith("_")


SLUG = re.compile(r"[a-z0-9-]{1,80}")


def inside(p, rel, html=True):
    """A CMS-written file must stay a page of this site (security review 2026-10-22): relative, no "..", not in a dot
    folder or cms/, resolving inside the project. Returns the resolved file or None."""
    rel = str(rel or "")
    if not rel or rel.startswith(("/", "\\")) or "\\" in rel or ":" in rel: return None
    parts = Path(rel).parts
    if not parts or any(x in ("..", ".") or x.startswith(".") for x in parts) or parts[0] in SKIP: return None
    if html and not rel.lower().endswith(".html"): return None
    root = Path(p).resolve(); f = (root / rel).resolve()
    if not str(f).startswith(str(root) + os.sep): return None
    r = f.relative_to(root).parts
    if any(x.startswith(".") for x in r) or r[0] in SKIP: return None
    return f


def check_paths(p, coll):
    """Schema saves: "path" and "detail" relative pages inside the site; the detail template must exist."""
    if coll.get("path") and not inside(p, str(coll["path"]).replace("{slug}", "x")):
        raise ValueError("the item page path must be a .html page inside the site")
    if coll.get("detail") and not (inside(p, coll["detail"]) and inside(p, coll["detail"]).is_file()):
        raise ValueError("the detail template must be an existing .html page inside the site")


def schema(p):
    f = Path(p) / "cms" / "schema.json"
    try: return json.loads(f.read_text()).get("collections", {}) if f.exists() else {}
    except Exception: return {}


def items(p, name):
    f = Path(p) / "cms" / ("%s.json" % name)
    try: return json.loads(f.read_text()) if f.exists() else []
    except Exception: return []


# ---------------------------------------------------------------- pictures from form entries (2026-12-05 "Yes, build it")
# A form saved as CMS drafts (gateway formcms.py) copies each uploaded picture into images/ (wsd /__asset?formentry=1) and lists
# it here. Such a picture is left out of Publish while only drafts use it (the 4,000-file publish cap: a pile of unreviewed
# entries never fills it), and deleted once no item uses it (a deleted draft takes its picture with it; Undo brings both back).
FORM_PICS = "cms/.form-pics.json"


def form_pics(p):
    try: d = json.loads((Path(p) / FORM_PICS).read_text())
    except Exception: return []
    return [x for x in d if isinstance(x, str)] if isinstance(d, list) else []


def add_form_pic(p, rel):
    f = Path(p) / FORM_PICS; f.parent.mkdir(parents=True, exist_ok=True)
    have = form_pics(p)
    if rel not in have: f.write_text(json.dumps((have + [rel])[-50000:]))


def _is_entry(x): return isinstance(x, dict) and str(x.get("_id") or "").startswith("fe-")     # from a visitor's form (gateway formcms)


# The "Submitted by (private)" field the form matching makes (gateway formcms.NOTE_FIELD): the visitor's email, phone and
# the answers with no field of their own. Never written onto the site by Bilvo itself (Filters data, the ready item page,
# translations): only where the owner puts it by hand (loophole check 2026-12-05).
PRIVATE_FIELDS = {"submitted_by"}


def is_private(name): return str(name or "") in PRIVATE_FIELDS


# Fields the form matching window added to a collection ("+ Add new field", the note): written out of the owner's Undo,
# listed here so an Undo of the owner's own earlier change (which puts an older schema.json back) keeps them.
FORM_FIELDS = "cms/.form-fields.json"


def form_fields(p):
    try: d = json.loads((Path(p) / FORM_FIELDS).read_text())
    except Exception: return {}
    return {k: [x for x in v if isinstance(x, str)] for k, v in d.items() if isinstance(v, list)} if isinstance(d, dict) else {}


def _write_form_fields(p, d):
    f = Path(p) / FORM_FIELDS; f.parent.mkdir(parents=True, exist_ok=True)
    f.write_text(json.dumps({k: v for k, v in d.items() if v}))


def note_form_fields(p, name, before, after):
    """After a save: fields the form window just added are listed (form=True); after the owner's own save the list keeps
    only fields still there (a field the owner deleted on purpose is not brought back by a later Undo)."""
    d = form_fields(p); have = {f.get("name") for f in after if isinstance(f, dict)}
    lst = [x for x in d.get(name, []) if x in have]
    if before is not None:
        old = {f.get("name") for f in before if isinstance(f, dict)}
        lst += [x for x in (f.get("name") for f in after if isinstance(f, dict)) if x and x not in old and x not in lst]
    if lst != d.get(name, []): d[name] = lst; _write_form_fields(p, d)


def keep_form_fields(p, before_full):
    """After Undo put an older schema.json back: fields the form window added (listed) that were there before the Undo and
    are missing now come back at the end of their collection. → how many."""
    lst = form_fields(p)
    if not lst or not isinstance(before_full, dict): return 0
    f = Path(p) / "cms" / "schema.json"
    try: full = json.loads(f.read_text())
    except Exception: return 0
    cols = full.get("collections") or {}; bcols = before_full.get("collections") or {}; n = 0
    for name, names in lst.items():
        c, bc = cols.get(name), bcols.get(name)
        if not isinstance(c, dict) or not isinstance(bc, dict): continue
        have = {x.get("name") for x in c.get("fields") or [] if isinstance(x, dict)}
        for fd in bc.get("fields") or []:
            if isinstance(fd, dict) and fd.get("name") in names and fd.get("name") not in have:
                if fd.get("ref") and fd["ref"] not in cols: continue
                c.setdefault("fields", []).append(dict(fd)); have.add(fd["name"]); n += 1
    if n: f.write_text(json.dumps(full, indent=2, ensure_ascii=False))
    return n


def strip_visitor_data(p):
    """A copy of the site that leaves the owner (a template pack; the gateway's "Get a copy" does the same in copylink.py):
    visitors' entries still waiting as drafts go, the private note goes from every item, and form-entry pictures no item
    keeps any more are deleted. → {"entries": n, "pictures": n}."""
    p = Path(p); out = {"entries": 0, "pictures": 0}
    d = p / "cms"
    if not d.is_dir(): return out
    for jf in d.glob("*.json"):
        if jf.name.startswith(".") or jf.name in ("schema.json",) or jf.is_symlink(): continue
        try: its = json.loads(jf.read_text())
        except Exception: continue
        if not isinstance(its, list): continue
        keep_ = []
        for it in its:
            if _is_entry(it) and it.get("_draft"): out["entries"] += 1; continue
            if isinstance(it, dict) and any(k in it for k in PRIVATE_FIELDS): it = {k: v for k, v in it.items() if k not in PRIVATE_FIELDS}
            keep_.append(it)
        if keep_ != its: jf.write_text(json.dumps(keep_, indent=2, ensure_ascii=False))
    used = set(_pic_uses(p))
    cand = ["images/" + f.name for f in ((p / "images").glob("form-entry-*") if (p / "images").is_dir() else [])]
    cand = [r for r in cand if r not in used]
    by_hand = _on_pages(p, cand)
    for rel in cand:
        f = p / rel
        if rel in by_hand or not f.is_file() or f.is_symlink(): continue
        f.unlink(); out["pictures"] += 1
    for x in (FORM_PICS, FORM_FIELDS):
        try: (p / x).unlink()
        except OSError: pass
    return out


def keep_form_entries(p, name, before):
    """After Undo put cms/<name>.json back: visitors' drafts (their own _id "fe-…") that are there now but not in the copy
    (they arrived after it was made) are put back at their place — Undo of the owner's own change never takes a visitor's
    entry with it; one the owner deleted is not there now, so it stays deleted. A clashing address gets -2. → how many."""
    now = items(p, name)
    ids = {x.get("_id") for x in now if isinstance(x, dict)}
    back = [(i, x) for i, x in enumerate(before) if _is_entry(x) and x.get("_id") not in ids]
    if not back: return 0
    slugs = {x.get("slug") for x in now if isinstance(x, dict)}
    out = list(now)
    for i, x in back:
        x = dict(x); b_ = x.get("slug") or "entry"; s_, n_ = b_, 2
        while s_ in slugs: s_ = "%s-%d" % (b_, n_); n_ += 1
        x["slug"] = s_; slugs.add(s_); out.insert(min(i, len(out)), x)
    (Path(p) / "cms" / ("%s.json" % name)).write_text(json.dumps(out, indent=2, ensure_ascii=False))
    return len(back)


_PIC_RE = re.compile(r"images/form-entry-[A-Za-z0-9_-]+\.webp")


def _pic_uses(p):
    """{picture path: True when a shown (not draft) item uses it, False when only drafts do} over every collection. A
    picture counts wherever an item names it: an image field, a rich text <img>, a list of pictures, an _alt-style extra."""
    out = {}
    def walk(v, shown):
        if isinstance(v, str):
            for m in _PIC_RE.findall(v) if "form-entry-" in v else ([v] if v.startswith("images/") else []):
                out[m] = out.get(m, False) or shown
        elif isinstance(v, list):
            for x in v: walk(x, shown)
        elif isinstance(v, dict):
            for x in v.values(): walk(x, shown)
    for n in schema(p):
        for it in items(p, n):
            if isinstance(it, dict): walk(it, not it.get("_draft"))
    return out


def _on_pages(p, rels):
    """Those of rels a page, layout, component, stylesheet, script, data file or Site settings names (the owner placed the
    picture by hand too). Each file is read once and its form-entry names picked out (cost grows with files, not pictures)."""
    rels = set(rels); hit = set()
    if not rels: return hit
    by = {r.rsplit("/", 1)[-1]: r for r in rels}
    kinds = (".html", ".htm", ".css", ".js", ".json", ".xml", ".txt", ".webmanifest", ".svg")
    files = [Path(p) / ".grayskills" / "settings.json"]      # Site settings: share image, icon
    root = str(p)
    for d, dirs, fs in os.walk(root):
        dirs[:] = [x for x in dirs if not x.startswith(".") and x != "node_modules" and not (d == root and x in SKIP and x != "parts")]
        files += [Path(d) / x for x in fs if x.lower().endswith(kinds) and not (d == root and x in SKIP) and not os.path.islink(os.path.join(d, x))]
    for f in files:
        try: t = f.read_text(errors="ignore")
        except Exception: continue
        if "form-entry-" not in t: continue
        for m in re.findall(r"form-entry-[A-Za-z0-9_-]+\.webp", t):
            if m in by: hit.add(by[m])
        if hit == rels: break
    return hit


FORM_PIC_YOUNG = 600     # seconds: a picture newer than this is never cleaned (the gateway writes its draft right after)


def form_pics_clean(p, keep=None):
    """Delete listed form-entry pictures no item uses any more (keep() first, so Undo of the delete brings it back)."""
    pics = form_pics(p)
    if not pics: return 0
    uses = _pic_uses(p); left, n = [], 0
    by_hand = _on_pages(p, [r for r in pics if r not in uses])
    for rel in pics:
        if rel in by_hand: left.append(rel); continue
        if rel in uses: left.append(rel); continue
        f = Path(p) / rel
        try: young = time.time() - f.stat().st_mtime < FORM_PIC_YOUNG
        except OSError: young = False
        if young: left.append(rel); continue          # just copied in: its draft may still be on the way (cleaned next time)
        if f.is_file() and not f.is_symlink() and rel.startswith("images/form-entry-"):
            try:
                if keep: keep(f)
                f.unlink(); n += 1
            except Exception: left.append(rel); continue
    if left != pics: (Path(p) / FORM_PICS).write_text(json.dumps(left))       # Undo of the delete lists it again (wsd.undo)
    return n


# ---------------------------------------------------------------- plan limit (2026-11-14: Free = 1,000 CMS items per site)
# The gateway sends the site owner's number with every call (X-GS-Cms-Max, 0 = no limit); the latest is kept here so the
# AI's own builds follow it too. Saves from the CMS screen, spreadsheets and AI apps (MCP) can't go over it; items the AI
# or an import put in beyond it stay in the CMS but don't show on the site.
LIMIT_FILE = Path(os.environ.get("GS_LIMIT_FILE") or (Path.home() / ".gs-plan-limits.json"))
_LIM = {"cms": None}
FREE_CMS_MSG = ("The Free plan includes 1,000 CMS items per site. Upgrade to a paid plan for unlimited CMS items: "
                "https://bilvo.io/pricing")


class LimitError(ValueError): pass


def set_cms_max(n):
    try: n = max(0, int(n))
    except (TypeError, ValueError): return
    if _LIM["cms"] == n: return
    _LIM["cms"] = n
    try: LIMIT_FILE.write_text(json.dumps({"cms": n}))
    except OSError: pass


def cms_max():
    """CMS items per site across all collections (0 = no limit)."""
    if _LIM["cms"] is None:
        try: _LIM["cms"] = max(0, int(json.loads(LIMIT_FILE.read_text()).get("cms") or 0))
        except Exception: _LIM["cms"] = 0
    return _LIM["cms"]


def total(p, skip=None):
    """Items in every collection of this site (drafts too), leaving out `skip`."""
    return sum(len(items(p, n)) for n in schema(p) if n != skip)


def room(p, name):
    """How many items collection `name` may hold under the plan (None = no limit)."""
    m = cms_max()
    return None if not m else max(0, m - total(p, skip=name))


def kept(p):
    """2026-11-21 ("never delete or hide anything they have"): a site that already had more items than the plan's
    number when the limit first reached it keeps showing all of them. Recorded once per site (cms/.plan-keep.json, so a
    publish copy carries it); people can't add more (room() still counts the plan's number), and only what the AI or an
    import adds beyond this waits in the CMS."""
    m = cms_max()
    if not m: return 0
    f = Path(p) / "cms" / ".plan-keep.json"
    try: return max(0, int(json.loads(f.read_text()).get("n") or 0))
    except FileNotFoundError: pass
    except Exception: return 0
    n = total(p)
    if (Path(p) / "cms").is_dir():
        try: f.write_text(json.dumps({"n": n, "at": int(time.time()), "plan_max": m}))
        except OSError: pass
    return n


def site_cap(p):
    """Items the site shows: the plan's number, or more when the site already had more (kept); 0 = no limit."""
    m = cms_max()
    return max(m, kept(p)) if m else 0


def _shown(p):
    """The plan's number of items on the site: collections in order fill it (None = all)."""
    m = site_cap(p)
    if not m: return None
    sc = schema(p); key_ = [str(p), m]
    for n in sc:
        f = Path(p) / "cms" / ("%s.json" % n)
        try: st = f.stat(); key_.append((n, st.st_mtime_ns, st.st_size))
        except OSError: key_.append((n, 0, 0))
    key_ = tuple(key_)
    if _SHOWN.get("k") == key_: return _SHOWN["v"]
    left, out = m, {}
    for n in sc:
        k = len([i for i in items(p, n) if not i.get("_draft")]); out[n] = min(k, left); left -= out[n]
    _SHOWN.update(k=key_, v=out)
    return out


_SHOWN = {}


def live(p, name):
    """Items shown on the site: drafts (_draft) stay in the CMS until they're published; on the Free plan only the first
    1,000 across the site (the rest wait in the CMS until an upgrade)."""
    its = [i for i in items(p, name) if not i.get("_draft")]
    sh = _shown(p)
    return its if sh is None else its[:sh.get(name, len(its))]


def summary(p):
    return {n: {"label": c.get("label") or n, "count": len(items(p, n))} for n, c in schema(p).items()}


_USED_VER = None


def _colls_of(f):
    return sorted(set(re.findall(r'data-gs-collection=["\']([\w-]+)', f.read_text(errors="ignore"))))


def used(p):
    """Collections some page shows (a list on a page, or detail pages from a template). Each page read once per change,
    kept on disk too (gsscan): the CMS panel after a workspace start reads no page (2026-12-04 cold reload)."""
    global _USED_VER
    import gsscan
    if _USED_VER is None: _USED_VER = "cmsused2:" + gsscan.fn_ver(_colls_of)
    out = set(x for v in gsscan.memo(p, "cmsused", list(pages(p)), _colls_of, _USED_VER).values() for x in v)
    return out | {n for n, c in schema(p).items() if c.get("detail") and inside(p, c["detail"]) and inside(p, c["detail"]).exists()}


def version(p, name):
    """A stamp of a collection's saved items: an older CMS screen's save is caught when it no longer matches (the owner
    2026-10-25: the AI may have changed the items since that screen was opened)."""
    f = Path(p) / "cms" / ("%s.json" % name)
    try: return hashlib.sha1(f.read_bytes()).hexdigest()[:16]
    except OSError: return "none"


HELP = ("Reference fields link to another collection: {name, type: 'select', ref: '<collection>'} (+ multiple: true for "
        "several). Item value = the picked slug (or a list). Show a picked item's field with field 'category.name' (or "
        "'category__name'); field 'category' alone shows its name, or on a link its page. List filter: 'featured=true', "
        "'any; category=news; price:gt=10' — ops =, :not=, :contains=, :gt=, :lt= (@today), :any=a,b, :has=, :set, :empty; "
        "'@current' = the item whose page the list is on. Count of linked items: on a layer of a list item (or an item page), "
        "data-gs-count='tools.categories' shows how many published items of 'tools' pick this item in their reference field "
        "'categories' (cms_bind bind_field with field 'count__tools__categories' does the same).")


def load(p):
    u = used(p)
    return {"collections": {n: dict(c, items=items(p, n), used=n in u, version=version(p, n), _help=HELP) for n, c in schema(p).items()}}


def slugify(s):
    return re.sub(r"[^a-z0-9]+", "-", str(s).lower()).strip("-")[:80] or "item"


# ---------- connected collections (2026-11-14, like Webflow / Framer Reference + Multi-reference) ----------
# A reference field is kept as {"name": "category", "type": "select", "ref": "categories"} (+ "multiple": true for a
# multi-reference): "select" keeps the field valid for every older tool (the Bilvo MCP's type list included). Its value
# is the picked item's slug ("news"), or a list of slugs (["seo", "tips"]) for a multi-reference.
# On a page a tie can read the picked item's own fields: data-gs-field="category.name" ("category__name" works too).
# A deleted item disappears from every reference to it; a renamed item's references follow its new slug.
REF_NAME = re.compile(r"[a-z0-9_]{1,40}")


def ref_of(f):
    return f.get("ref") if isinstance(f, dict) and REF_NAME.fullmatch(str(f.get("ref") or "")) else None


def ftypes(coll):
    return {f.get("name"): f for f in (coll or {}).get("fields", []) if isinstance(f, dict)}


def ref_vals(v):
    """A reference value as a list of slugs (a single one, a list, or "a,b")."""
    if isinstance(v, list): return [str(x) for x in v if isinstance(x, (str, int)) and str(x)]
    if isinstance(v, str): return [x.strip() for x in v.split(",") if x.strip()]
    return []


# an item page's search text (2026-12-06, bestwebdesigntools: tools have seo_title / seo_desc fields that were ignored)
SEO_TITLE_FIELDS = ("seo_title", "meta_title")
DESC_FIELDS = ("seo_desc", "seo_description", "meta_description", "summary", "excerpt", "description", "intro")
_PH = re.compile(r"\{([A-Za-z_][A-Za-z0-9_]{0,39})\}")


def _plain(v):
    """A field's value as one line of plain text (rich text loses its tags); lists / references / pictures-as-dicts → ""."""
    if isinstance(v, bool) or v is None or isinstance(v, (dict, list)): return ""
    v = re.sub(r"<[^>]+>", " ", str(v))
    return re.sub(r"\s+", " ", html.unescape(v)).strip()


def seo_title_of(it):
    """The item's own SEO title, when filled."""
    return next((t for t in (_plain(it.get(k)) for k in SEO_TITLE_FIELDS) if t), "")[:300]


def title_pattern(coll, it, pat):
    """The layout's <title> with {field} filled from the item: {title} is the item's title (or name), any other {field} its
    value. A {word} that is no field of the collection and not on the item stays as written. Empty fields leave no stray
    separators; if every field it names is empty, the first one becomes the item's title. "" when the title has no {field}."""
    names = {f.get("name") for f in (coll or {}).get("fields", [])} | set(it or {}) | {"title"}
    used = [m for m in _PH.finditer(pat or "") if m.group(1) in names]
    if not used: return ""
    val = lambda n: title_of(coll, it) if n == "title" else _plain(it.get(n))
    vals = {m.group(1): val(m.group(1)) for m in used}
    first = used[0].group(1)
    if not any(vals.values()): vals[first] = title_of(coll, it)
    out = _PH.sub(lambda m: vals.get(m.group(1), m.group(0)) if m.group(1) in vals else m.group(0), pat)
    if all(vals.values()): return out or title_of(coll, it)            # every field filled: exactly as written (old "{title}" layouts)
    out = re.sub(r"\s+", " ", out)
    out = re.sub(r"^[\s\-–—|:·,]+|[\s\-–—|:·,]+$", "", out)            # " | Team" when the name was empty
    out = re.sub(r"(\s[\-–—|:·])(\s[\-–—|:·])+", r"\1", out)            # "A |  | B" → "A | B"
    return out.strip()[:300] or title_of(coll, it)


def title_of(coll, it):
    fs = (coll or {}).get("fields", [])
    tf = next((f for f in fs if f.get("name") in ("title", "name", "heading")), None) or next((f for f in fs if f.get("type", "text") == "text" and not ref_of(f)), None)
    return str(it.get(tf["name"]) or it.get("slug") or "") if tf else str(it.get("slug") or "")


def split_path(fields, name):
    """"category.name" / "category__name" → ("category", "name") when category is a reference field, else (name, None)."""
    name = str(name or "")
    for sep in (".", "__"):
        if sep in name:
            a, _, b = name.partition(sep)
            if ref_of(fields.get(a)): return a, b
    return name, None


def resolve(db, coll, it, name):
    """(field type, value, field) a tie on this item shows. db: {collection: (schema entry, {slug: live item})}.
    A reference itself shows the picked items' titles; a path shows their own field (a list for a multi-reference)."""
    fields = ftypes(coll); head, sub = split_path(fields, name); f = fields.get(head)
    if not ref_of(f): return ((f or {}).get("type", "text"), it.get(name, ""), f)
    tc, by = (db or {}).get(ref_of(f), ({}, {}))
    picked = [by[s] for s in ref_vals(it.get(head)) if s in by]
    if sub is None: return ("ref", picked, f)
    sf = ftypes(tc).get(sub) or ({"name": "slug", "type": "slug"} if sub == "slug" else None)
    if sf is None: return ("text", "", None)
    vals = [x.get(sub, "") for x in picked]
    if ref_of(sf): return ("text", ", ".join(title_of(tc, x) for x in picked), sf)        # one level deep is enough
    return (sf.get("type", "text"), vals if f.get("multiple") else (vals[0] if vals else ""), sf)


def _bg_alt(db, coll, it, name):
    """The description of an image field a tie shows: <field>_alt on the item, or on the referenced item for a path."""
    fields = ftypes(coll); head, sub = split_path(fields, name or ""); f = fields.get(head)
    if not ref_of(f): return str(it.get((name or "") + "_alt") or "")
    if sub is None: return ""
    tc, by = (db or {}).get(ref_of(f), ({}, {}))
    picked = [by[x] for x in ref_vals(it.get(head)) if x in by]
    return str(picked[0].get(sub + "_alt") or "") if picked else ""


# ---------- count of linked items (2026-12-04, bestwebdesigntools: "how many tools in this category") ----------
# data-gs-count="tools.categories" on a layer of a list item (or of an item's own page): the number of live items of the
# collection "tools" whose reference field "categories" picks this item. Live = what lists show (no drafts, the plan's cap).
# Filled wherever fill() runs (build, Preview, publish), so it follows every change to either collection.
COUNT = re.compile(r"^([a-z0-9_-]{1,40})\.([a-z0-9_]{1,40})$")


def count_spec(v):
    """"tools.categories" → ("tools", "categories"); also the MCP's field form "count__tools__categories"; else None."""
    v = str(v or "").strip()
    if v.startswith("count__") and v.count("__") >= 2:
        a, _, b = v[7:].rpartition("__"); v = a + "." + b
    m = COUNT.match(v)
    return (m.group(1), m.group(2)) if m else None


def count_of(db, name, it, spec):
    """How many live items of spec's collection pick `it` (an item of collection `name`) in spec's reference field.
    0 when the spec doesn't fit (no such collection / field, or the field links to another collection)."""
    s = count_spec(spec)
    if not s or not db or s[0] not in db or not name: return 0
    src, f = s; c, by = db[src]
    if ref_of(ftypes(c).get(f)) != name: return 0
    slug = str(it.get("slug") or "")
    return sum(1 for x in by.values() if slug and slug in ref_vals(x.get(f))) if slug else 0


def make_db(p, sc):
    return {n: (c, {i.get("slug"): i for i in live(p, n)}) for n, c in sc.items()}


def fix_refs(p, name, renames, alive, keep=None):
    """After a save of `name`: references to it follow renamed items and lose deleted ones (Framer's way, so a
    category can always be deleted; the CMS screen says first how many items use it)."""
    for other, c in schema(p).items():
        rf = [f["name"] for f in c.get("fields", []) if ref_of(f) == name]
        if not rf: continue
        its = items(p, other); ch = False
        for it in its:
            for k in rf:
                if k not in it: continue
                was = it[k]; vals = [renames.get(s, s) for s in ref_vals(was)]; vals = [s for s in vals if s in alive]
                new = vals if isinstance(was, list) else (vals[0] if vals else "")
                if new != was: it[k] = new; ch = True
        if ch:
            f = Path(p) / "cms" / ("%s.json" % other)
            if keep: keep(f)
            f.write_text(json.dumps(its, indent=2, ensure_ascii=False))


# ---------- list filters (2026-11-14): several conditions, all or any ----------
# data-gs-filter="featured=true"                       one condition, "is" (the old form keeps working)
# data-gs-filter="any; category=news; price:gt=10"     "any;" first = any condition may match (else all must)
# Operators: field=value (is) · field:not=value · field:contains=value · field:gt=value · field:lt=value (numbers, dates;
# "@today" = today) · field:any=a,b (is any of / has any of) · field:has=value (a multi-reference includes it) ·
# field:set · field:empty. "@current" = the item whose page this is (or the same value as that item's field).
# Values with ; , = or % in them are %-encoded. No < > or quotes, so it passes every HTML clean-up.
F_OPS = {"is", "not", "contains", "gt", "lt", "any", "has", "set", "empty"}
COND = re.compile(r"^([a-z0-9_.]{1,90})(?::([a-z]+))?(?:=(.*))?$", re.S)


def _dec(s):
    from urllib.parse import unquote
    return unquote(s.strip())


def parse_filter(s):
    """→ (mode "all" | "any", [(field, op, [values])])"""
    s = str(s or "").strip(); mode = "all"
    if re.match(r"^(any|all)\s*;", s): mode, _, s = s.partition(";"); mode = mode.strip()
    out = []
    for part in s.split(";"):
        part = part.strip()
        if not part: continue
        m = COND.match(part)
        if not m: continue
        f, op, v = m.group(1), m.group(2) or "is", m.group(3)
        if op not in F_OPS: continue
        if op in ("set", "empty"): vals = []
        elif v is None: continue
        elif op in ("any", "has"): vals = [_dec(x) for x in v.split(",") if x.strip()]
        else: vals = [_dec(v) if "%" in v else v.strip()]
        out.append((f, op, vals))
    return mode, out


def _num(v):
    try: return float(v)
    except (TypeError, ValueError): return None


def matches(coll, it, conds, mode="all", cur=None, name=None):
    """Does the item pass the list's filter? cur = (collection name, item) of the page the list is on."""
    if not conds: return True
    fields = ftypes(coll); today = datetime.date.today().isoformat()

    def want(f, fd, vals):
        out = []
        for w in vals:
            if w != "@current": out.append(w); continue
            if not cur: return None                                   # not on an item's page: nothing matches
            cn, ci = cur
            if ref_of(fd) == cn: out.append(ci.get("slug"))          # a post's category = this category's page
            elif cn == name: out += ref_vals(ci.get(f)) if ref_of(fd) else [str(ci.get(f, ""))]   # same as this page's item
        return out

    def one(f, op, vals):
        fd = fields.get(f) or {}; v = it.get(f, "")
        isref = bool(ref_of(fd)); have = ref_vals(v) if isref else None
        filled = bool(have) if isref else (v not in (None, "", [], False) and str(v).strip() != "")
        if op == "set": return filled
        if op == "empty": return not filled
        w = want(f, fd, vals)
        if w is None: return False
        w = [x for x in w if x is not None]
        if isref:
            hv = set(have); ws = set(w)
            if op == "not": return not (hv & ws)
            return op in ("is", "has", "contains", "any") and bool(hv & ws)
        t = fd.get("type", "text")
        if t == "boolean":
            on = v is True or str(v).lower() in ("true", "1", "yes", "on")
            wants = [str(x).lower() in ("true", "1", "yes", "on") for x in w]
            r = on in wants
            return (not r) if op == "not" else r
        sv = str(v if v is not None else "").strip().lower()
        if op in ("gt", "lt"):
            if not w or not filled: return False
            x = str(w[0]).strip()
            if t == "date" or re.match(r"^\d{4}-\d\d-\d\d", x) or x == "@today":
                a, b = (date_key(v) or sv)[:10], (today if x == "@today" else (date_key(x) or x)[:10])
            else:
                a, b = _num(v), _num(x)
                if a is None or b is None: return False
            return a > b if op == "gt" else a < b
        if op == "contains": return any(str(x).strip().lower() in sv for x in w if str(x).strip())
        if t == "number" and _num(v) is not None and w and all(_num(x) is not None for x in w):
            hit = any(_num(v) == _num(x) for x in w)
        else:
            hit = sv in [str(x).strip().lower() for x in w]
        return (not hit) if op == "not" else hit

    res = [one(*c) for c in conds]
    return any(res) if mode == "any" else all(res)


def filter_text(conds, mode="all"):
    """The attribute text for [(field, op, [values])] (the MCP and the AI may also write it by hand)."""
    from urllib.parse import quote
    enc = lambda x: quote(str(x), safe=" @-_.:/!'()*~")
    out = []
    for f, op, vals in conds:
        if op in ("set", "empty"): out.append("%s:%s" % (f, op))
        elif op == "is": out.append("%s=%s" % (f, enc(vals[0] if vals else "")))
        else: out.append("%s:%s=%s" % (f, op, ",".join(enc(v) for v in vals)))
    return ("any; " if mode == "any" and len(out) > 1 else "") + "; ".join(out)


FIT = {"cover", "contain"}
POS = re.compile(r"^(100|[1-9]?\d)% (100|[1-9]?\d)%$")


def _semi(st):
    """A style attribute ready for more rules after it (its own last rule closed with ;)."""
    st = (st or "").strip()
    return st + ";" if st and not st.endswith(";") else st


def img_extra(fields, k, v):
    """photo_alt / photo_fit / photo_pos beside an image field "photo" (2026-10-25), each checked."""
    base, _, kind = k.rpartition("_")
    if (fields.get(base) or {}).get("type") != "image" or not isinstance(v, str): return False
    return kind == "alt" or (kind == "fit" and v in FIT | {""}) or (kind == "pos" and (v == "" or bool(POS.match(v))))


_RICH = collections.OrderedDict()                 # sha1 of the text → its cleaned text (the newest 600; the cleaned text only)
_RICH_LOCK = threading.Lock()


def _clean_rich(html):
    """gssafe.clean_rich, remembered (a save of one blog post cleaned all 143 posts' text again: ~5 s on a big site, 2026-12-06).
    The same text always cleans the same way. Kept by a hash of the text, so the posts' old versions are never held."""
    import gssafe
    if not isinstance(html, str) or len(html) < 200: return gssafe.clean_rich(html)
    k = hashlib.sha1(html.encode("utf-8", "replace")).hexdigest()
    with _RICH_LOCK:
        if k in _RICH: _RICH.move_to_end(k); return _RICH[k]
    out = gssafe.clean_rich(html)
    with _RICH_LOCK:
        _RICH[k] = out
        while len(_RICH) > 600: _RICH.popitem(last=False)
    return out


def _rich_key(html):
    # the whole SHA-256 (review 2026-12-06: a 96-bit SHA-1 prefix could be made to collide, letting a crafted text pass as one
    # already cleaned; lists written with the old keys simply match nothing and are cleaned once more)
    return hashlib.sha256(html.encode("utf-8", "replace")).hexdigest() if isinstance(html, str) and len(html) >= 200 else None


def _rich_ver():
    import gssafe
    try: return "s256:" + hashlib.sha1(Path(gssafe.__file__).read_bytes()).hexdigest()[:12]     # (s256: the lists' key format, _rich_key)
    except OSError: return "?"


def _rich_done(p, name):
    """The hashes of this collection's rich texts the current cleaner gave out (a set to add to)."""
    try:
        d = json.loads((Path(p) / ".grayskills" / "rich-clean.json").read_text())
        return {x for x in ((d.get("c") or {}).get(name) or []) if isinstance(x, str)} if d.get("ver") == _rich_ver() else set()
    except Exception: return set()


_RICH_FILE_LOCK = threading.Lock()                # rich-clean.json: a save and the background check (rich_warm) never write over each other


def rich_warm(p, stop=None):
    """In the background after a site opens (wsd): each collection's rich texts that the cleaner leaves exactly as they are
    are added to rich-clean.json, so the first save of an item after a restart (or a new cleaner) does not clean every
    item's text first (a big site, 2026-12-06: ~600 texts, 0.7 s of the first item save). A text listed means only "this
    exact text comes out of the cleaner unchanged": a save then keeps it, as cleaning it would give the same text. A text
    the cleaner would change is not listed (a save cleans it as before). Gives way to anyone waiting on the builder
    (YIELD) between two texts; stop() → True ends it early. → number of texts listed."""
    sc = schema(p); n = 0
    for name, coll in sc.items():
        rich = [f["name"] for f in coll.get("fields", []) if f.get("type") == "richtext" and f.get("name")]
        if not rich: continue
        done, add = _rich_done(p, name), set()
        for it in items(p, name):
            if not isinstance(it, dict): continue
            for k in rich:
                v = it.get(k); h = _rich_key(v)
                if not h or h in done or h in add: continue
                if stop and stop(): return n
                if YIELD: YIELD(2)
                if _clean_rich(v) == v: add.add(h)
        if add: n += _rich_done_add(p, name, add)
    return n


def _rich_done_add(p, name, add):
    """Hashes added to a collection's list (under the file lock, the cleaner's version checked again)."""
    try:
        with _RICH_FILE_LOCK:
            f = Path(p) / ".grayskills" / "rich-clean.json"
            try: d = json.loads(f.read_text()) if f.exists() else {}
            except Exception: d = {}
            if not isinstance(d, dict) or d.get("ver") != _rich_ver() or not isinstance(d.get("c"), dict): d = {"ver": _rich_ver(), "c": {}}
            have = [x for x in (d["c"].get(name) or []) if isinstance(x, str)]
            new = sorted(set(have) | set(add))
            if new == sorted(have): return 0
            d["c"][name] = new
            f.parent.mkdir(exist_ok=True); tmp = f.with_suffix(".%d.tmp" % threading.get_ident()); tmp.write_text(json.dumps(d)); tmp.replace(f)
            return len(new) - len(set(have))
    except Exception as e: print("[cms rich warm]", repr(e)[:160], flush=True); return 0


def _rich_done_save(p, name, out, fields):
    """After a save: the collection's list is exactly its rich texts stored now (all cleaned), so it never outgrows them."""
    with _RICH_FILE_LOCK: _rich_done_save_(p, name, out, fields)


def _rich_done_save_(p, name, out, fields):
    try:
        now = sorted({h for it in out if isinstance(it, dict) for k, f_ in fields.items() if f_.get("type") == "richtext"
                      for h in [_rich_key(it.get(k))] if h})
        f = Path(p) / ".grayskills" / "rich-clean.json"
        try: d = json.loads(f.read_text()) if f.exists() else {}
        except Exception: d = {}
        if not isinstance(d, dict) or d.get("ver") != _rich_ver() or not isinstance(d.get("c"), dict): d = {"ver": _rich_ver(), "c": {}}
        if d["c"].get(name) == now: return
        d["c"][name] = now
        f.parent.mkdir(exist_ok=True); tmp = f.with_suffix(".%d.tmp" % threading.get_ident()); tmp.write_text(json.dumps(d)); tmp.replace(f)
    except Exception as e: print("[cms rich list]", repr(e)[:160], flush=True)


def save_items(p, name, new, keep=None, limit=False):
    """limit: a save by a person or an AI app (CMS screen, MCP) — never over the plan's CMS items (a site already over it
    may still change or remove items, just not add)."""
    sc = schema(p)
    if name not in sc: raise ValueError("unknown collection %r" % name)
    if limit:
        r_ = room(p, name)
        n_ = sum(1 for it in new if isinstance(it, dict))
        if r_ is not None and n_ > r_ and n_ > len(items(p, name)): raise LimitError(FREE_CMS_MSG)
    fields = {f["name"]: f for f in sc[name].get("fields", [])}
    out, seen, renames = [], set(), {}
    old_slugs = {i.get("slug") for i in items(p, name)}
    # rich text this cleaner itself gave out before is not cleaned again (a big site, 2026-12-06: a save of one blog post
    # cleaned all 143 posts' text, ~4 s each time the workspace had restarted). Kept on disk by a hash of the cleaned text
    # (.grayskills/rich-clean.json, per cleaner version): text written any other way (an AI app editing cms/*.json, an older
    # cleaner) is not in it and is cleaned as before
    done_ = _rich_done(p, name)
    from collections import Counter
    oc = Counter(i.get("_id") for i in items(p, name) if isinstance(i, dict) and i.get("_id"))
    nc = Counter(i.get("_id") for i in new if isinstance(i, dict) and i.get("_id"))
    old_ids = {i.get("_id"): i.get("slug") for i in items(p, name) if isinstance(i, dict) and str(i.get("_id") or "").startswith("fe-")
               and oc[i["_id"]] == 1 and nc[i["_id"]] == 1}                 # a form entry's own id, once on each side
    for it in new:
        if not isinstance(it, dict): continue
        was_ = it.get("__k") if isinstance(it.get("__k"), str) else None       # the CMS screen's old address of a renamed item
        if not was_ and it.get("_id") in old_ids: was_ = old_ids[it["_id"]]     # an item with its own id (a form entry): known by it
        extra = {k: v for k, v in it.items() if img_extra(fields, k, v)}       # a photo's alt text, fill / fit and focus point
        it = {k: v for k, v in it.items() if k in fields or k in ("slug", "_id", "_draft") or (k == "_sample" and v is True)}
        it.update({k: (v.strip()[:300] if k.endswith("_alt") else v) for k, v in extra.items()})
        for k, f in fields.items():                       # rich text is cleaned on the server too (photos, videos, links, alignment kept)
            if f.get("type") == "richtext" and isinstance(it.get(k), str) and it[k]:
                h_ = _rich_key(it[k])
                if h_ is None or h_ not in done_:
                    it[k] = _clean_rich(it[k])
            if ref_of(f) and k in it:                     # a picked item's slug, or a list of them (multi-reference)
                vals = [s_ for s_ in ref_vals(it[k]) if SLUG.fullmatch(s_)]
                it[k] = list(dict.fromkeys(vals))[:100] if f.get("multiple") else (vals[0] if vals else "")
                continue
            if f.get("type") in ("link", "image") and isinstance(it.get(k), str) and it[k]:     # never a script link (review 2026-11-11)
                import gssafe
                if gssafe.bad_url(it[k], allow_data_image=f.get("type") == "image"): it[k] = ""
        sl = str(it.get("slug") or "")                  # a valid address stays as it is (an imported page's own: "a---b")
        base = sl if SLUG.fullmatch(sl) and sl.strip("-") else slugify(sl or it.get("title") or it.get("name") or "item"); s = base; i = 2
        while s in seen: s = "%s-%d" % (base, i); i += 1
        it["slug"] = s; seen.add(s); out.append(it)
        if was_ and was_ != s and was_ in old_slugs: renames[was_] = s
    f = Path(p) / "cms" / ("%s.json" % name)
    if keep: keep(f)
    f.write_text(json.dumps(out, indent=2, ensure_ascii=False))
    _rich_done_save(p, name, out, fields)
    if renames or old_slugs - seen: fix_refs(p, name, renames, seen, keep=keep)
    if old_slugs - seen:
        try: form_pics_clean(p, keep=keep)                # a removed form entry's picture goes with it
        except Exception as e: print("[form pics]", repr(e)[:160], flush=True)


def _all_html(p):
    """Every page the site has, layouts (_x.html) and shared components (parts/) too — what a removed collection may sit in."""
    p = Path(p)
    for f in p.rglob("*.html"):
        rel = f.relative_to(p)
        if f.is_symlink() or any(x.startswith(".") for x in rel.parts) or (rel.parts[0] in SKIP and rel.parts[0] != "parts"): continue
        yield f


def _gen_pages(p):
    try: return set(json.loads((Path(p) / "cms" / ".generated.json").read_text()))
    except Exception: return set()


def collection_uses(p, name):
    """What deleting a collection touches (2026-11-20: "there is no way to delete an entire CMS list"): its items,
    the lists on pages that show it, its item pages, and other collections' reference fields that link to it."""
    p = Path(p); sc = schema(p); coll = sc.get(name)
    if coll is None: raise ValueError("unknown collection %r" % name)
    gen = _gen_pages(p); lists = []
    for f in _all_html(p):
        rel = str(f.relative_to(p))
        if rel in gen: continue                                   # item pages are written again from their layout
        try: t = f.read_text(errors="ignore")
        except Exception: continue
        n = len(re.findall(r'data-gs-collection=["\']%s["\']' % re.escape(name), t))
        if n: lists.append({"page": rel, "lists": n})
    item_pages = [d for d in (detail_path(coll, it) for it in items(p, name)) if d and d in gen] if coll.get("detail") else []
    refs = []
    for other, c in sc.items():
        if other == name: continue
        for fd in c.get("fields", []):
            if ref_of(fd) == name:
                refs.append({"collection": other, "collection_label": c.get("label") or other, "field": fd["name"], "field_label": fd.get("label") or fd["name"],
                             "items": sum(1 for it in items(p, other) if ref_vals(it.get(fd["name"])))})
    return {"collection": name, "label": coll.get("label") or name, "items": len(items(p, name)), "lists": lists,
            "item_pages": len(item_pages), "layout": coll.get("detail") or None, "refs": refs}


def delete_collection(p, name, keep=None):
    """The whole collection goes, and nothing on the site is left pointing at it: its lists come off the pages (layouts and
    shared components too), its item pages and their layout go, reference fields to it go from other collections (with
    any tie or filter that read them). Every file is kept first, so Undo brings it all back. → collection_uses() of what went."""
    p = Path(p); uses = collection_uses(p, name); sc_file = p / "cms" / "schema.json"
    full = json.loads(sc_file.read_text()); cols = full.get("collections", {}); coll = cols[name]
    refs = {}                                                     # other collection → its fields that linked here
    for r in uses["refs"]: refs.setdefault(r["collection"], set()).add(r["field"])
    gen = _gen_pages(p)

    def drops(v, fields):
        v = str(v or "").lstrip("!")
        return any(v == f or v.startswith(f + ".") or v.startswith(f + "__") for f in fields)

    for f in _all_html(p):
        rel = str(f.relative_to(p))
        if rel in gen: continue
        t = f.read_text(errors="replace")
        if name not in t and not any(fd in t for fields in refs.values() for fd in fields): continue    # nothing of it on this page
        soup = BeautifulSoup(t, "html.parser"); ch = False
        for box in soup.select('[data-gs-collection="%s"]' % name):
            box.decompose(); ch = True
        # ties to a removed reference field, in lists of the collections that had one, and on their item page layouts
        for other, fields in refs.items():
            scopes = soup.select('[data-gs-collection="%s"]' % other)
            if cols.get(other, {}).get("detail") == rel: scopes.append(soup)
            for sc_ in scopes:
                for a in ("data-gs-field", "data-gs-bg", "data-gs-if", "data-gs-color", "data-gs-bgcolor"):
                    for el in ([sc_] if getattr(sc_, "has_attr", None) and sc_.has_attr(a) else []) + sc_.select("[%s]" % a):
                        if drops(el.get(a), fields): del el[a]; ch = True
                if getattr(sc_, "has_attr", None) and sc_.has_attr("data-gs-filter"):
                    mode, conds = parse_filter(sc_["data-gs-filter"]); keep_c = [c for c in conds if not drops(c[0], fields)]
                    if len(keep_c) != len(conds):
                        ch = True
                        if keep_c: sc_["data-gs-filter"] = filter_text(keep_c, mode)
                        else: del sc_["data-gs-filter"]
        for el in soup.select("[data-gs-count]"):               # counts of its items, or through a removed reference field
            cs_ = count_spec(el.get("data-gs-count"))
            if cs_ and (cs_[0] == name or cs_[1] in refs.get(cs_[0], ())): del el["data-gs-count"]; ch = True
        if ch:
            if keep: keep(f)
            f.write_text(str(soup))
    # reference fields to it go from the other collections, with their values
    for other, fields in refs.items():
        cols[other]["fields"] = [fd for fd in cols[other].get("fields", []) if fd.get("name") not in fields]
        its = items(p, other)
        if any(k in it for it in its for k in fields):
            jf = p / "cms" / ("%s.json" % other)
            if keep: keep(jf)
            jf.write_text(json.dumps([{k: v for k, v in it.items() if k not in fields} for it in its], indent=2, ensure_ascii=False))
    lay = p / coll["detail"] if coll.get("detail") and inside(p, coll["detail"]) else None      # (unresolved: keep() works from the site path)
    if lay and lay.is_file():
        if keep: keep(lay)
        lay.unlink()
    jf = p / "cms" / ("%s.json" % name)
    if jf.exists():
        if keep: keep(jf)
        jf.unlink()
    del cols[name]
    if keep: keep(sc_file)
    sc_file.write_text(json.dumps(full, indent=2, ensure_ascii=False))
    try: form_pics_clean(p, keep=keep)          # its visitors' pictures go too (loophole check 2026-12-05: left counting toward storage)
    except Exception as e: print("[cms delete pictures]", repr(e)[:160], flush=True)
    return uses


def create_collection(p, label, fields, keep=None):
    """A collection made by hand on the CMS page: in the CMS straight away, empty until items are added. It shows
    on the site once a page uses it (the customer asks the AI to build that page)."""
    f = Path(p) / "cms" / "schema.json"; f.parent.mkdir(parents=True, exist_ok=True)
    try: full = json.loads(f.read_text())
    except Exception: full = {"collections": {}}
    cols = full.setdefault("collections", {})
    base = re.sub(r"[^a-z0-9]+", "_", str(label).lower()).strip("_")[:30] or "items"; name = base; i = 2
    while name in cols: name = "%s_%d" % (base, i); i += 1
    if keep: keep(f)
    cols[name] = {"label": str(label).strip()[:60] or "Items", "fields": [{"name": "title", "type": "text"}]}
    f.write_text(json.dumps(full, indent=2, ensure_ascii=False))
    (Path(p) / "cms" / ("%s.json" % name)).write_text("[]")
    save_schema(p, name, fields=fields or [{"name": "title", "type": "text"}], keep=keep)
    return name


LINK_ATTRS = ("href", "src", "srcset", "poster", "data-src")
NOT_REL = re.compile(r"^(?:[a-z][a-z0-9+.-]*:|/|#|\?|\{|data:)", re.I)


def fix_depth(p, f):
    """A page copied from the site's root into a folder (an item page layout, 2026-11-12 Mailzo help center): every relative
    address that only works from the root gets ../ per folder. Addresses that already work from the page's folder are left
    alone, so running it twice changes nothing (it repairs layouts made before this fix too). Shared parts (header, footer)
    are left to gsparts.build, which writes them with the right depth. → number of addresses fixed."""
    p = Path(p).resolve(); f = Path(f)
    depth = len(f.resolve().relative_to(p).parts) - 1
    if depth <= 0: return 0
    soup = BeautifulSoup(f.read_text(errors="replace"), "html.parser"); n = 0; here = f.resolve().parent

    def one(u):
        nonlocal n
        u0 = u.strip()
        if not u0 or NOT_REL.match(u0): return u
        path = re.split(r"[?#]", u0, 1)[0]
        if not path or (here / path).exists(): return u
        root_t = (p / path).resolve()
        if not str(root_t).startswith(str(p)) or not (root_t.exists() or (p / path.rstrip("/") / "index.html").exists() or path.endswith("/")): return u
        n += 1; return "../" * depth + u0

    for t in soup.find_all(True):
        if t.find_parent(attrs={"data-gs-part": True}) is not None or t.has_attr("data-gs-part"): continue
        for a in LINK_ATTRS:
            v = t.get(a)
            if not isinstance(v, str) or not v: continue
            t[a] = ", ".join(" ".join([one(x.split()[0])] + x.split()[1:]) for x in v.split(",") if x.split()) if a == "srcset" else one(v)
        if t.name == "meta" and re.search(r"(?i)og:image|twitter:image", (t.get("property") or "") + (t.get("name") or "")) and t.get("content"):
            t["content"] = one(t["content"])
        if t.get("style") and "url(" in t["style"]:
            t["style"] = re.sub(r"url\((['\"]?)([^'\")]+)\1\)", lambda m: "url(%s%s%s)" % (m.group(1), one(m.group(2)), m.group(1)), t["style"])
    for m in soup.select('link[rel="canonical"], meta[property="og:url"]'):      # each item page gets its own (build_details)
        m.decompose(); n += 1
    for m in soup.select('meta[name="description"], meta[property="og:description"], meta[name="twitter:description"]'):
        if m.get("content"): m["content"] = ""; n += 1
    if n: f.write_text(str(soup))
    return n


ITEM_PATH = re.compile(r"(?:[a-z0-9][a-z0-9_-]{0,40}/){0,3}[a-z0-9_-]{0,40}\{slug\}[a-z0-9_-]{0,20}\.html")
DETAIL = re.compile(r"(?:[a-z0-9][a-z0-9_-]{0,40}/){0,3}_[a-z0-9][a-z0-9_-]{0,40}\.html")


def list_page(p, name):
    """The page that lists a collection (not an item page), for an item page's "back to all" link; None when none does."""
    gen = set()
    try: gen = set(json.loads((Path(p) / "cms" / ".generated.json").read_text()))
    except Exception: pass
    best = None
    for f in pages(p):
        rel = str(f.relative_to(p))
        if rel in gen: continue
        try: t = f.read_text(errors="ignore")
        except OSError: continue
        if re.search(r'data-gs-collection=["\']%s["\']' % re.escape(name), t):
            if best is None or rel.count("/") < best.count("/") or (rel != "index.html" and best == "index.html"): best = rel
    return best


def starter_layout(p, name, coll, det):
    """A ready item page design (Framer's "New CMS page → Detail page", 2026-11-17): the site's own header and
    footer, then the item's fields already tied — date, title, intro, photo, the long text and the other short fields —
    and Previous / Next links. Plain tags, so the site's own text styles apply; everything is editable after."""
    import hashlib as _h, gssettings
    fs = [f for f in coll.get("fields", []) if isinstance(f, dict) and f.get("name") and not is_private(f.get("name"))]     # the private note never shown
    t_ = lambda f: "ref" if ref_of(f) else f.get("type", "text")
    tf = next((f for f in fs if f["name"] in ("title", "name", "heading")), None) or next((f for f in fs if t_(f) == "text"), None)
    used_ = {tf["name"]} if tf else set()
    pick = lambda pred: next((f for f in fs if f["name"] not in used_ and pred(f)), None)
    date = pick(lambda f: t_(f) == "date")
    if date: used_.add(date["name"])
    intro = pick(lambda f: t_(f) == "text" and re.search(r"summary|excerpt|intro|description|subtitle|role|lead|tagline", f["name"]))
    if intro: used_.add(intro["name"])
    img = pick(lambda f: t_(f) == "image")
    if img: used_.add(img["name"])
    body = pick(lambda f: t_(f) == "richtext")
    if body: used_.add(body["name"])
    rest = [f for f in fs if f["name"] not in used_ and t_(f) in ("text", "number", "select", "date", "ref", "link")][:6]
    soup = BeautifulSoup("", "html.parser"); E = lambda tag, **a: soup.new_tag(tag, attrs=a)
    sid = _h.sha1((name + det).encode()).hexdigest()[:4]
    art = E("article", **{"data-gs-section": "item-" + sid, "style": "padding:96px max(24px, calc((100% - 760px) / 2)) 48px;display:flex;flex-direction:column;gap:20px"})
    lp = list_page(p, name)
    if lp:
        back = E("a", href=rel_from(det, lp), style="align-self:flex-start;font-size:.95em;opacity:.75;text-decoration:none;color:inherit")
        back.string = "← Back to " + str(coll.get("label") or name); art.append(back)
    lab = lambda f: str(f.get("label") or f["name"].replace("_", " ").capitalize())
    if date:
        x = E("time", **{"data-gs-field": date["name"], "style": "font-size:.95em;opacity:.7"}); art.append(x)
    if tf:
        x = E("h1", **{"data-gs-field": tf["name"], "style": "margin:0"}); art.append(x)
    if intro:
        x = E("p", **{"data-gs-field": intro["name"], "style": "margin:0;font-size:1.2em;opacity:.8"}); art.append(x)
    if img:
        x = E("img", **{"data-gs-field": img["name"], "data-gs-if": img["name"], "alt": "", "style": "width:100%;aspect-ratio:16/9;object-fit:cover;border-radius:16px;margin:12px 0"}); art.append(x)
    if rest:
        dl = E("dl", style="display:grid;grid-template-columns:repeat(auto-fit,minmax(160px,1fr));gap:16px;margin:8px 0")
        for f in rest:
            w = E("div", **{"data-gs-if": f["name"], "style": "display:flex;flex-direction:column;gap:4px"})     # an empty field: its row hides
            k = E("dt", style="font-size:.85em;opacity:.65"); k.string = lab(f)
            if t_(f) == "link":
                v = E("dd", style="margin:0"); v.append(E("a", **{"data-gs-field": f["name"], "href": "#"}))
            else: v = E("dd", **{"data-gs-field": f["name"], "style": "margin:0"})
            w.append(k); w.append(v); dl.append(w)
        art.append(dl)
    if body:
        x = E("div", **{"data-gs-field": body["name"], "style": "line-height:1.7"}); art.append(x)
    nav = E("nav", **{"data-gs-section": "item-nav-" + sid, "aria-label": "More " + str(coll.get("label") or name).lower(),
                      "style": "padding:0 max(24px, calc((100% - 760px) / 2)) 96px;display:flex;justify-content:space-between;gap:16px"})
    for w, word, al in (("prev", "Previous", "left"), ("next", "Next", "right")):
        a = E("a", **{"data-gs-link": w, "href": "#", "style": "display:flex;flex-direction:column;gap:4px;max-width:48%%;text-decoration:none;color:inherit;text-align:%s;%s" % (al, "margin-left:auto" if w == "next" else "")})
        k = E("span", style="font-size:.85em;opacity:.65"); k.string = ("← " if w == "prev" else "") + word + (" →" if w == "next" else "")
        v = E("span", **{"data-gs-near": w, "style": "font-weight:600"})
        a.append(k); a.append(v); nav.append(a)
    out = gssettings.shell_page(p, [art, nav])
    t = out.find("title"); old = t.get_text().strip() if t else ""
    brand = min([x.strip() for x in re.split(r"\s+[|\u2013\u2014-]\s+", old) if x.strip() and x.strip().lower() not in ("home", "home page")] or [""], key=len)
    if t is not None: t.string = "{title}" + (" – " + brand if brand else "")
    for m in out.find_all("meta", attrs={"name": "description"}): m["content"] = ""
    for m in out.find_all("link", attrs={"rel": "canonical"}): m.decompose()
    return str(out)


def save_schema(p, name, label=None, fields=None, keep=None, item_pages=None, form=False):
    """The CMS page edits a collection's name and fields (add, rename, reorder, remove). Field names already used
    by the site's templates keep working; values of a removed field are dropped from items on their next save.
    item_pages (Bilvo MCP, 2026-11-12): {"path": "help/{slug}.html", "detail": "help/_article.html",
    "from": "<an existing page to copy as the layout when the detail page doesn't exist yet>"} or {"off": True}."""
    f = Path(p) / "cms" / "schema.json"
    try: full = json.loads(f.read_text())
    except Exception: full = {"collections": {}}
    coll = full.setdefault("collections", {}).get(name)
    if coll is None: raise ValueError("unknown collection %r" % name)
    if isinstance(item_pages, dict):
        if item_pages.get("off"):
            coll.pop("path", None); coll.pop("detail", None)
        else:
            path_, det = str(item_pages.get("path") or ""), str(item_pages.get("detail") or "")
            if not ITEM_PATH.fullmatch(path_): raise ValueError("the item page address must look like help/{slug}.html")
            if not det: det = (path_.rsplit("/", 1)[0] + "/" if "/" in path_ else "") + "_" + re.sub(r"[^a-z0-9_-]", "", name)[:40] + ".html"
            if not DETAIL.fullmatch(det): raise ValueError("the item page layout must be a page whose file name starts with _ (e.g. help/_article.html)")
            df = inside(p, det)
            if not df: raise ValueError("the item page layout must be inside the site")
            if not df.is_file() and item_pages.get("starter"):      # made by hand in the builder (2026-11-17): a ready design
                df.parent.mkdir(parents=True, exist_ok=True)
                if keep: keep(df)
                df.write_text(starter_layout(p, name, coll, det))
            elif not df.is_file():
                src = inside(p, str(item_pages.get("from") or "index.html"))
                if not src or not src.is_file(): raise ValueError("the page to copy the layout from wasn't found")
                df.parent.mkdir(parents=True, exist_ok=True)
                if keep: keep(df)
                df.write_text(src.read_text(errors="replace"))
            elif keep: keep(df)
            fix_depth(p, df)                    # also repairs a layout made before 2026-11-12 (idempotent)
            coll["path"], coll["detail"] = path_, det
    check_paths(p, coll)
    if label: coll["label"] = str(label)[:60]
    if fields is not None:
        out, seen = [], set()
        for fd in fields:
            n = re.sub(r"[^a-z0-9_]+", "_", str(fd.get("name") or fd.get("label") or "").lower()).strip("_")[:40]
            # a reference: {"type": "reference" | "multireference"} from the CMS screen, or {"ref": "categories"} (+ multiple)
            rf = fd.get("ref") or fd.get("collection") if isinstance(fd, dict) else None
            if fd.get("type") in ("reference", "multireference") and not rf: continue        # a reference needs its collection
            multi = fd.get("type") == "multireference" or bool(fd.get("multiple"))
            t = "select" if rf else fd.get("type") if fd.get("type") in TYPES else "text"
            if not n or n in seen or n in ("slug", "_id", "_draft"): continue
            seen.add(n)
            d = {"name": n, "type": t}
            if fd.get("label"): d["label"] = str(fd["label"])[:60]
            if rf:
                if not REF_NAME.fullmatch(str(rf)) or str(rf) not in full["collections"]: raise ValueError("the %s field must link to an existing collection" % n)
                d["ref"] = str(rf)
                if multi: d["multiple"] = True
            elif t == "select": d["options"] = [str(o)[:60] for o in (fd.get("options") or []) if str(o).strip()][:50]
            if fd.get("required"): d["required"] = True
            out.append(d)
        if not out: raise ValueError("a collection needs at least one field")
        before_ = coll.get("fields") or []
        coll["fields"] = out
    if keep: keep(f)
    f.write_text(json.dumps(full, indent=2, ensure_ascii=False))
    if fields is not None:                      # form=True: the form matching window added fields (out of Undo, listed)
        try: note_form_fields(p, name, before_ if form else None, coll["fields"])
        except Exception as e: print("[cms form fields]", repr(e)[:160], flush=True)


def pages(p):
    p = Path(p)
    for f in p.rglob("*.html"):
        rel = f.relative_to(p)
        if any(x in SKIP or x.startswith(".") for x in rel.parts) or is_template(rel) or f.is_symlink(): continue
        yield f


def rel_from(page_rel, target):
    """A site-root path ("images/a.webp") as seen from a page in a sub-folder."""
    if not target or re.match(r"^(https?:|mailto:|tel:|#|/|data:)", str(target)): return target
    return os.path.relpath(target, os.path.dirname(page_rel) or ".")


def root_link(href, page_rel):
    """A link as written on a page ("../pricing.html", "other-post.html#top") → from the site root ("pricing.html",
    "blog/other-post.html#top"). Addresses elsewhere (https:, mailto:, #, /…) and ones leaving the site stay as they are."""
    h = str(href or "")
    if not h or re.match(r"^([a-z][\w+.-]*:|/|#)", h, re.I): return h
    m = re.search(r"[?#]", h)
    path, sep, rest = (h[:m.start()], m.group(0), h[m.end():]) if m else (h, "", "")
    j = os.path.normpath(os.path.join(os.path.dirname(page_rel), path)).replace(os.sep, "/") if path else page_rel
    if j.startswith("..") or j == ".": return h
    return j + sep + rest


MONTHS = {m: i for i, m in enumerate(("jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"), 1)}


def date_key(v):
    """A date field's value as "YYYY-MM-DD" (+ "THH:MM" when it has a time) so dates sort and compare as dates, or "" when
    it holds no date (QA 2026-11-22 B1: "Published Date: newest first" did nothing — dates the AI / an import wrote as
    "March 3, 2026" or "10 April 2026" were sorted as text). Reads ISO, "Mar 3, 2026", "3 March 2026", "3/14/2026" (US,
    like gscsv) and a JavaScript date ("Fri Nov 14 2025 10:00:00 GMT…"). editor.js dateKey is the same rule."""
    s = str(v if v is not None else "").strip()
    if not s: return ""
    def ymd(y, mo, d, hh=None, mm=None):
        try: datetime.date(int(y), int(mo), int(d))
        except (TypeError, ValueError): return ""
        return "%04d-%02d-%02d" % (int(y), int(mo), int(d)) + ("T%02d:%02d" % (int(hh), int(mm)) if hh is not None else "")
    m = re.search(r"(\d{4})-(\d{1,2})-(\d{1,2})(?:[T ](\d{1,2}):(\d{2}))?", s)
    if m: return ymd(*m.groups())
    m = re.search(r"\b(\d{1,2})/(\d{1,2})/(\d{4})\b", s)
    if m: return ymd(m.group(3), m.group(1), m.group(2))
    tm = re.search(r"\b(\d{1,2}):(\d{2})\b", s); hh, mm = (tm.groups() if tm else (None, None))
    for m in re.finditer(r"\b([A-Za-z]{3,})\.?\s+(\d{1,2})(?:st|nd|rd|th)?,?\s+(\d{4})\b", s):
        if m.group(1)[:3].lower() in MONTHS: return ymd(m.group(3), MONTHS[m.group(1)[:3].lower()], m.group(2), hh, mm)
    for m in re.finditer(r"\b(\d{1,2})(?:st|nd|rd|th)?\s+([A-Za-z]{3,})\.?,?\s+(\d{4})\b", s):
        if m.group(2)[:3].lower() in MONTHS: return ymd(m.group(3), MONTHS[m.group(2)[:3].lower()], m.group(1), hh, mm)
    return ""


def fmt_date(v):
    # only a YYYY-MM-DD value gets the builder's format; a date written another way ("March 3, 2026") shows exactly as
    # written, as it always did (review 2026-11-22: published dates must not change format without a save)
    if not re.match(r"\d{4}-\d\d-\d\d", str(v or "")): return str(v or "")
    try: return datetime.date.fromisoformat(str(v)[:10]).strftime("%-d %b %Y")
    except Exception: return str(v or "")


def ordered(coll, its, sort=None, flt=None, limit=None, only=None, skip=None, cur=None, name=None):
    its = list(its)
    if only:                                     # picked items, in this order (an imported homepage's three posts)
        by = {i.get("slug"): i for i in its}
        return [by[s] for s in str(only).split(",") if s in by]
    if flt:                                      # conditions, all or any (2026-11-14); "featured=true" is one "is"
        mode, conds = parse_filter(flt)
        its = [i for i in its if matches(coll, i, conds, mode, cur, name)]
    sort = sort or coll.get("sort")
    if sort:
        key = sort.lstrip("-")
        ftype = {f.get("name"): f.get("type") for f in coll.get("fields", []) if isinstance(f, dict)}.get(key)
        def k_(i):                               # 7 before 10 and 100 (a number field sorted as text was jumbled, 2026-11-12)
            v = i.get(key, "")
            if ftype == "date": return (0, 0.0, date_key(v))     # dates as dates, whatever way they were written (B1)
            if ftype == "number" or isinstance(v, (int, float)) and not isinstance(v, bool):
                try: return (0, float(v), "")
                except (TypeError, ValueError): return (1, 0.0, str(v))
            return (0, 0.0, str(v))
        # an item with nothing to sort by (no date yet, an empty field) goes after the others in BOTH orders, in its CMS
        # order (QA 2026-11-22 B1: newest first put undated items on top, so the order looked unchanged)
        if ftype == "date":                      # (only dates: text and number sorts keep their old order, review 2026-11-22)
            has = lambda i: k_(i)[2] != ""
            its = sorted([i for i in its if has(i)], key=k_, reverse=sort.startswith("-")) + [i for i in its if not has(i)]
        else: its = sorted(its, key=k_, reverse=sort.startswith("-"))
    if skip:                                     # "skip the first N" (builder list settings, 2026-10-31)
        try: its = its[max(0, int(skip)):]
        except ValueError: pass
    if limit:
        try: its = its[: int(limit)]
        except ValueError: pass
    return its


def detail_path(coll, it):
    pat = coll.get("path")                       # slugs are [a-z0-9-] only, so an item can't steer the path
    return pat.replace("{slug}", it["slug"]) if pat and SLUG.fullmatch(str(it.get("slug") or "")) else None


NEAR = ("prev", "next")


def neighbours(order, slug, at=None):
    """{"prev": item|None, "next": item|None} around slug in the collection's site order (no wrap-around). at: {slug: index}."""
    i = at.get(slug) if at is not None else next((k for k, x in enumerate(order) if x.get("slug") == slug), None)
    if i is None: return {"prev": None, "next": None}
    return {"prev": order[i - 1] if i > 0 else None, "next": order[i + 1] if i + 1 < len(order) else None}


COLOR = re.compile(r"^(#[0-9a-fA-F]{3,8}|(rgb|rgba|hsl|hsla|oklch)\([0-9.,%\s/a-z-]{1,60}\)|[a-zA-Z]{3,20})$")


# A link field tied to a Video block (data-gs-video, gsvideo.js): the item's video is the block's data-url, its YouTube
# cover follows (2026-12-07, Lesson pages: every lesson played lesson 1's video because the link went into href only).
# The same rules as gsvideo.js V.parse / V.inner, kept small: the settings keep site-root paths, the <video> / cover point at
# them from this page (media-ui.js set()).
_V_YT = re.compile(r"^(?:https?:)?//(?:www\.|m\.)?(?:youtube\.com/(?:watch\?(?:.*&)?v=|embed/|shorts/|live/|v/)|youtu\.be/|youtube-nocookie\.com/embed/)([\w-]{11})", re.I | re.A)
_V_VM = re.compile(r"^(?:https?:)?//(?:www\.|player\.)?vimeo\.com/(?:video/|channels/[\w-]+/|groups/[\w-]+/videos/)?(\d{5,12})", re.I | re.A)
_V_FILE = re.compile(r"^(?!https?:|//|data:|javascript:)[\w./-]+\.(mp4|webm)$", re.I | re.A)
_V_WEB = re.compile(r"^https://[\w.-]+\.[a-z]{2,}/[\w./%~+-]*\.(mp4|webm|m4v|ogv)(\?[\w=&%.-]*)?$", re.I | re.A)
_V_PLAY = '<svg viewBox="0 0 24 24" width="28" height="28" aria-hidden="true"><path d="M8 5.5v13l11-6.5z" fill="currentColor"/></svg>'


def video_of(u):
    """gsvideo.js V.parse: {"kind": "youtube"|"vimeo"|"file", "id"|"src", "web"} or None."""
    u = str(u or "").strip()
    if re.match(r"^(?:www\.|m\.|player\.)?(?:youtube\.com|youtu\.be|youtube-nocookie\.com|vimeo\.com)/", u, re.I): u = "https://" + u
    m = _V_YT.match(u)
    if m: return {"kind": "youtube", "id": m.group(1)}
    m = _V_VM.match(u)
    if m: return {"kind": "vimeo", "id": m.group(1)}
    if _V_FILE.match(u) and ".." not in u.split("/"): return {"kind": "file", "src": re.sub(r"^\.?/", "", u)}
    if _V_WEB.match(u): return {"kind": "file", "src": u, "web": True}
    return None


def fill_video(el, url, page_rel):
    """One item's video link into a Video block: data-url, and what the box shows (cover + play button, or the <video>)."""
    on = lambda k, d: {"1": True, "0": False}.get(el.get("data-" + k), d)
    url = str(url or "").strip(); v = video_of(url)
    if el.has_attr("href"): del el["href"]                       # (written here before 2026-12-07: a box is no link)
    if v: el["data-url"] = url
    elif el.has_attr("data-url"): del el["data-url"]
    if el.has_attr("data-gs-autoposter"):                        # the cover Vimeo gave the design's own video, not this item's
        for a in ("data-poster", "data-gs-autoposter"):
            if el.has_attr(a): del el[a]
    auto = el.has_attr("data-autoplay"); muted = True if auto else on("muted", False)
    controls = on("controls", not auto); loop = on("loop", auto)
    poster = str(el.get("data-poster") or "")          # V.clean's rules for the cover and the name
    if not (re.fullmatch(r"(?!javascript:|data:)[\w./:%?=&-]{1,500}", poster, re.I | re.A) and (poster.startswith("https://") or not re.match(r"[a-z]+:", poster, re.I))): poster = ""
    t = html.escape(re.sub(r"\s+", " ", str(el.get("data-title") or "")).strip()[:120] or "Video", quote=True)
    play = '<button type="button" class="gs-video-play" aria-label="Play %s">%s</button>' % (t, _V_PLAY)
    if not v:
        h = '<div class="gs-video-empty"><span>Add a video: upload one (up to 10 MB) or paste a YouTube or Vimeo link</span></div>'
    elif v["kind"] == "file":
        src = v["src"] if v.get("web") else rel_from(page_rel, v["src"])
        h = '<video class="gs-video-el" src="%s"%s%s%s%s%s playsinline preload="%s" aria-label="%s"></video>' % (
            html.escape(src, quote=True), ' poster="%s"' % html.escape(rel_from(page_rel, poster), quote=True) if poster else "",
            " autoplay" if auto else "", " muted" if muted else "", " loop" if loop else "", " controls" if controls else "",
            "auto" if auto else "metadata", t) + (play if not auto and not controls else "")
    else:
        pic = rel_from(page_rel, poster) if poster else ("https://i.ytimg.com/vi/%s/hqdefault.jpg" % v["id"] if v["kind"] == "youtube" else "")
        h = ('<img class="gs-video-cover" src="%s" alt="" loading="lazy" decoding="async">' % html.escape(pic, quote=True) if pic
             else '<span class="gs-video-cover gs-video-blank"></span>') + ("" if auto else play)
    el.clear(); el.append(BeautifulSoup(h, "html.parser"))


def fill(node, coll, it, page_rel, soup, db=None, near=None, name=None):
    """Write one item's values into every [data-gs-field] / [data-gs-link] inside node. db (make_db) lets a tie read a
    referenced item's fields ("category.name"). near ({"prev": item|None, "next": item|None}, on an item's own page): a link
    data-gs-link="prev"/"next" goes to that item's page (hidden when there is none), data-gs-near="prev"/"next" shows its
    title (Framer-style Previous / Next, 2026-11-17)."""
    def ties(a):                                 # the item's own top element can carry a tie too (the builder ties any layer)
        # (find_all, not select("[a]"): the same elements in the same order, ~10x faster; a list page of 300 cards called it
        # 2,000 times, 1 s of every CMS save on a big site)
        # The attribute names in the card are gathered once: most ties are not in a card, and each look-up walked it again
        # (~0.3 s of a 300-card list). Gathered again after an item's rich text goes in (it brings its own elements).
        if have_[0] is None: have_[0] = {k for t in ([node] if isinstance(node, Tag) else []) + node.find_all(True) for k in t.attrs}
        if a not in have_[0]: return []
        return ([node] if isinstance(node, Tag) and node.name not in (None, "[document]") and node.has_attr(a) else []) + node.find_all(attrs={a: True})
    have_ = [None]
    cname = name or next((n for n, (c, _) in (db or {}).items() if c is coll), None)     # this item's collection (counts)
    for el in ties("data-gs-count"):
        el.string = str(count_of(db, cname, it, el.get("data-gs-count")))
    for el in ties("data-gs-field"):
        name = el.get("data-gs-field"); t, v, fd = resolve(db, coll, it, name)
        if t == "ref":                                    # the picked items: their names, or a link to the (first) one's page
            tc = (db or {}).get(ref_of(fd), ({}, {}))[0]; names = ", ".join(title_of(tc, x) for x in v)
            if el.name == "a":
                d_ = detail_path(tc, v[0]) if v else None
                el["href"] = rel_from(page_rel, d_) if d_ else "#"
                if not el.find(True): el.string = names
            else: el.string = names
            continue
        if isinstance(v, list):                           # a field of a multi-reference's items
            v = (v[0] if v else "") if t in ("image", "link", "date", "color") else any(v) if t == "boolean" else ", ".join(str(x) for x in v if str(x))
        if t == "image":
            src = rel_from(page_rel, v) if v else ""
            fit = it.get(name + "_fit") if it.get(name + "_fit") in FIT else ""
            pos = it.get(name + "_pos") if POS.match(str(it.get(name + "_pos") or "")) else ""
            if el.name == "img":
                el["src"] = src; el["alt"] = it.get(name + "_alt") or it.get("title") or it.get("name") or ""
                st = el.get("style", "")                  # the design's own crop stays unless the item sets one
                if fit: st = re.sub(r"object-fit:[^;]*;?", "", st)
                if pos: st = re.sub(r"object-position:[^;]*;?", "", st)
                st = _semi(st)
                st += ("object-fit:%s;" % fit if fit else "") + ("object-position:%s;" % pos if pos else "")
            else:
                st = re.sub(r"background-image:[^;]*;?", "", el.get("style", ""))
                if fit: st = re.sub(r"background-size:[^;]*;?", "", st)
                if pos: st = re.sub(r"background-position:[^;]*;?", "", st)
                st = _semi(st) + "background-image:url('%s');" % src
                st += ("background-size:%s;" % fit if fit else "") + ("background-position:%s;" % pos if pos else "")
                if el.has_attr("data-gs-alt"):           # a description set in the builder (B17): the item's own, else this one,
                    import gsalt                           # by the one rule (a box holding text stays readable)
                    gsalt.apply(el, it.get(name + "_alt") or el.get("data-gs-alt") or "")
                elif it.get(name + "_alt"): el["role"] = "img"; el["aria-label"] = it[name + "_alt"]
            if st.strip(): el["style"] = st
            elif el.has_attr("style"): del el["style"]
        elif t == "richtext":
            el.clear(); el.append(BeautifulSoup(str(v or ""), "html.parser")); have_[0] = None
            for im in el.find_all("img"):                 # photos in the text: site paths, as seen from this page
                src = im.get("src") or ""
                if src and not re.match(r"^(?:[a-z][\w+.-]*:|/|#)", src, re.I): im["src"] = rel_from(page_rel, src)
        elif el.has_attr("data-gs-video") and (t == "link" or fd is None):   # (a field gone from the collection: an empty box, as the builder shows)
            fill_video(el, v if t == "link" else "", page_rel); have_[0] = None
        elif t == "link":
            # a link inside the site is kept from the site root and pointed at it from this page's folder, like pictures
            # (2026-11-10: an imported footer list linked to "pricing.html" from help/forms.html — 85 broken pages)
            v_ = str(v or "")
            if v_ and not re.match(r"^([a-z][\w+.-]*:|/|#)", v_, re.I):
                if coll.get("_items_from") and not coll.get("_links_root"):     # saved before 2026-11-10: as written on its own page
                    v_ = rel_from(page_rel, root_link(v_, coll["_items_from"] + "/x.html"))
                elif not v_.startswith("../"): v_ = rel_from(page_rel, v_)       # (an older list's "../" link stays as written)
            el["href"] = v_ or "#"
            if not el.get_text(strip=True) and not el.find(True): el.string = str(v or "")   # a link around a picture keeps it
        elif t == "date":
            el.string = fmt_date(v)
            if el.name == "time": el["datetime"] = (date_key(v) or str(v))[:10]
        elif t == "boolean":
            if not v: el["hidden"] = ""
        else:
            el.string = str(v if v is not None else "")
    d = detail_path(coll, it)
    for el in ties("data-gs-link"):
        w = el.get("data-gs-link") or ""
        if w in NEAR:                            # Previous / Next: only an item's own page knows its neighbours
            if near is None: continue
            o = near.get(w); od = detail_path(coll, o) if o else None
            if od:
                el["href"] = rel_from(page_rel, od)
                if el.has_attr("hidden"): del el["hidden"]
            else: el["href"] = "#"; el["hidden"] = ""
            continue
        if d: el["href"] = rel_from(page_rel, d)
        elif not coll.get("path"): el["href"] = "#"           # item pages turned off: no link to a page that is gone
    if near is not None:
        for el in ties("data-gs-near"):
            o = near.get(el.get("data-gs-near") or ""); el.string = title_of(coll, o) if o else ""
    # set in the builder (2026-10-31): a box's background photo from an image field, and "show only if" a field is on / filled
    def val(k):
        t_, v_, _ = resolve(db, coll, it, k)
        if isinstance(v_, list): v_ = (v_[0] if v_ else "") if t_ != "ref" else v_
        return v_
    for el in ties("data-gs-bg"):
        v = val(el.get("data-gs-bg"))
        st = _semi(re.sub(r"background-image:[^;]*;?", "", el.get("style", "")))
        if v: st += "background-image:url('%s');" % rel_from(page_rel, str(v)).replace("'", "%27")
        if st.strip(): el["style"] = st
        elif el.has_attr("style"): del el["style"]
        if el.has_attr("data-gs-alt"):                   # B17: only when the owner described this picture in the builder;
            import gsalt                                   # each item's <field>_alt first (crop / fit stay the design's: review #11)
            gsalt.apply(el, _bg_alt(db, coll, it, el.get("data-gs-bg")) or el.get("data-gs-alt") or "")
    for el in ties("data-gs-if"):
        k = el.get("data-gs-if", ""); neg = k.startswith("!"); v = val(k.lstrip("!"))
        on = bool(v) and str(v).lower() not in ("false", "0")
        # a site's own display rule (Framer's display:flex on a card) beats the hidden attribute: hidden for real
        # (2026-11-20, an imported site: the 6 cards a page doesn't have showed empty)
        st0 = re.sub(r"display:\s*none\s*!important;?", "", el.get("style", "")).strip()
        if on != neg:
            if el.has_attr("hidden"): del el["hidden"]
            if st0: el["style"] = st0
            elif el.has_attr("style"): del el["style"]
        else: el["hidden"] = ""; el["style"] = (st0.rstrip(";") + ";" if st0 else "") + "display:none !important"
    # a colour field as the layer's text colour / fill (2026-11-14: a category's own colour on its tag)
    for a, prop in (("data-gs-color", "color"), ("data-gs-bgcolor", "background-color")):
        for el in ties(a):
            v = str(val(el.get(a)) or "").strip()
            st = _semi(re.sub(r"(?<![-\w])%s:[^;]*;?" % prop, "", el.get("style", "")))
            if v and COLOR.match(v): st += "%s:%s;" % (prop, v)
            if st.strip(): el["style"] = st
            elif el.has_attr("style"): del el["style"]


FV_SKIP = {"richtext", "image", "file", "gallery", "video", "color", "link"}   # values a visitor never filters by


def filter_vals(coll, it):
    """{"category": "SaaS & apps", "pages": "1", "slug": "keystone", …}: an item's values as the Filters bar reads them
    (gsfilter.js, 2026-12-02). Dates as YYYY-MM-DD so they sort; a yes/no as "true"/"false"; several values (and a
    reference field's slugs) joined with |; long text cut to 300 characters."""
    out = {"slug": str(it.get("slug") or "")}
    for name, fd in ftypes(coll).items():
        t = fd.get("type") or "text"
        if not name or t in FV_SKIP or is_private(name) or not re.fullmatch(r"[a-z0-9_-]{1,40}", str(name).lower()): continue
        v = it.get(name)
        if v is None or v == "": continue
        if ref_of(fd): v = "|".join(x.replace("|", "/") for x in ref_vals(v))
        elif t == "date": v = date_key(v)
        elif isinstance(v, bool): v = "true" if v else "false"
        elif isinstance(v, list): v = "|".join(str(x).replace("|", "/") for x in v if isinstance(x, (str, int, float)))
        elif isinstance(v, float) and v.is_integer(): v = str(int(v))
        elif isinstance(v, dict): continue
        else: v = str(v).replace("|", "/")
        v = str(v)[:300]
        if v: out[str(name).lower()] = v
    return out


def _fbar_list(bar):
    """The CMS list a Filters bar works on: data-gs-for="<id>", else the first list in its section (gsfilter.js listOf)."""
    f = bar.get("data-gs-for")
    if f:
        r = bar
        while r.parent is not None: r = r.parent            # the document root (a page without <html> too)
        el = r.find(id=f)
        if el is not None: return el if el.has_attr("data-gs-collection") else el.find(attrs={"data-gs-collection": True})
    sec = bar.find_parent(attrs={"data-gs-section": True}) or bar.parent
    return sec.find(attrs={"data-gs-collection": True}) if sec is not None else None


def filter_attrs(soup, p, sc=None):
    """Every CMS item on a page with a Filters bar gets its values (data-gs-v-<field>) from the CMS itself, and each bar's
    count its number of items. Values left on a copy by the builder (one card's values copied to all, review 2026-12-02)
    are always replaced. Runs on build, Preview (served) and publish. Returns True when the page has a bar."""
    if soup.find(attrs={"data-gs-filters": True}) is None: return False
    sc = sc if sc is not None else schema(p); by = {}; known = set()
    for el in soup.find_all(attrs={"data-gs-generated": True}):       # (find_all, not select: same elements, much faster)
        for a in [a for a in el.attrs if a.startswith("data-gs-v-")]: del el[a]
        cn, _, slug = str(el.get("data-gs-generated")).partition(":")
        if cn not in sc: continue
        if cn not in by: by[cn] = {i.get("slug"): i for i in live(p, cn)}
        it = by[cn].get(slug)
        if it is None: continue
        known.add(el.get("data-gs-generated"))
        for k, v in filter_vals(sc[cn], it).items(): el["data-gs-v-" + k] = v
    for t in soup.find_all("template", attrs={"data-gs-item": True}):          # a template never keeps an item's values
        for el in t.find_all(True):
            for a in [a for a in el.attrs if a.startswith("data-gs-v-")]: del el[a]
    for bar in soup.find_all(attrs={"data-gs-filters": True}):
        lst = _fbar_list(bar)
        if lst is None: continue                             # no list found: the script counts on the page
        n = len({x.get("data-gs-generated") for x in lst.find_all(attrs={"data-gs-generated": True})       # this list's own items only
                 if x.get("data-gs-generated") in known and x.find_parent(attrs={"data-gs-collection": True}) is lst})
        for c in bar.find_all(attrs={"data-gs-fcount": True}): c.string = str(n)
    return True


def filter_attrs_html(text, p):
    """filter_attrs on a page's HTML (Preview and publish); the HTML unchanged when it has no Filters bar."""
    if "data-gs-filters" not in text: return text
    s = BeautifulSoup(text, "html.parser")
    return str(s) if filter_attrs(s, p) else text


_FHEAD = {"t": None, "at": 0.0}


def filter_head(text):
    """A page's Filters styles + script brought to this version (Preview; publish does it with node withHead): each old
    tag removed on its own, the current pair put back once in the old style's place (the head, when it had none).
    The current tags come from gsfilter.js once per process; a failure is retried after a minute."""
    if 'id="gs-filter-js"' not in text and 'id="gs-filter-style"' not in text: return text
    if _FHEAD["t"] is None or (not _FHEAD["t"] and time.time() - _FHEAD["at"] > 60):
        import subprocess
        _FHEAD["at"] = time.time()
        try:
            js = Path(__file__).resolve().parent / "gsfilter.js"
            r = subprocess.run(["node", "-e", "process.stdout.write(require(process.argv[1]).headTags())", str(js)], capture_output=True, text=True, timeout=5)
            _FHEAD["t"] = r.stdout if r.returncode == 0 and r.stdout.startswith('<style id="gs-filter-style">') else ""
        except Exception as e:
            print("[filters] head", repr(e)[:120], flush=True); _FHEAD["t"] = ""
    t = _FHEAD["t"]
    if not t or t in text: return text
    st_ = re.compile(r'<style id="gs-filter-style">(?:(?!</style>).)*</style>\s*', re.S)
    sc_ = re.compile(r'<script id="gs-filter-js">(?:(?!</script>).)*</script>\s*', re.S)
    m = st_.search(text) or sc_.search(text)
    if not m: return text
    at = m.start(); before = st_.sub("", sc_.sub("", text[:at])); after = st_.sub("", sc_.sub("", text[at:]))
    return before + t + "\n" + after


def publish_filters(src):
    """The published copy: every page with a Filters bar gets its items' values and counts, and this version's filter
    styles + script (like gsembeds.publish). Returns the pages changed."""
    import subprocess
    n = 0; js = Path(__file__).resolve().parent / "gsfilter.js"
    for f in Path(src).rglob("*.html"):
        try:
            if f.is_symlink() or not f.is_file(): continue
            t = f.read_text(errors="replace")
            if "data-gs-filters" not in t: continue
            t2 = filter_attrs_html(t, src)
            if js.is_file():
              try:
                r = subprocess.run(["node", "-e", "let s='';process.stdin.on('data',c=>s+=c).on('end',()=>process.stdout.write(require(process.argv[1]).withHead(s)))", str(js)],
                                   input=t2, capture_output=True, text=True, timeout=30)
                if r.returncode == 0 and r.stdout: t2 = r.stdout
              except Exception as e: print("[filters] publish head", f.name, repr(e)[:160], flush=True)   # the values still go out
            if t2 != t: f.write_text(t2); n += 1
        except Exception as e: print("[filters] publish", f.name, repr(e)[:160], flush=True)
    return n


def build_lists(p, page, sc):
    rel = str(page.relative_to(p))
    text = page.read_text(errors="replace")
    out = build_lists_text(p, text, rel, sc)
    if out is None: return False
    page.write_text(out)
    return True


def _lists_code_sig():
    """This code's own fingerprint: a new version of the list making never reuses an old result."""
    h = hashlib.sha1()
    for f in ("gscms.py", "gsalt.py"):
        try: h.update((Path(__file__).resolve().parent / f).read_bytes())
        except OSError: h.update(f.encode())
    try:
        import bs4, soupsieve; h.update(("%s|%s" % (bs4.__version__, soupsieve.__version__)).encode())
    except Exception: pass
    return h.hexdigest()


def _lists_base(p, sc):
    """Everything a page's lists are made from besides the page itself: this code, the collections, every item, the plan's
    item limit and today's date (the "@today" filters). The same answer + the same page text = the same lists."""
    h = hashlib.sha1(_lists_code_sig().encode())
    h.update(json.dumps(sc, sort_keys=True, ensure_ascii=False).encode())
    for n in sorted(sc):
        f = Path(p) / "cms" / ("%s.json" % n)
        try: h.update(n.encode() + b"\0" + hashlib.sha1(f.read_bytes()).digest())
        except OSError: h.update(n.encode() + b"\0-")
    h.update(json.dumps(_shown(p), sort_keys=True).encode()); h.update(datetime.date.today().isoformat().encode())
    return h.hexdigest()


BUILT = ".grayskills/cms-built"     # the CMS data every CMS page was last made from (data_sig), written after a whole pass


def data_sig(p, sc=None):
    """The CMS's data only: the collections, every item and the plan's item limit. Not this code and not today's date (unlike
    _lists_base): a release or a new day must never make every CMS page be written again (2026-12-06: "We cannot allow
    this every 2-3 days")."""
    p = Path(p); sc = schema(p) if sc is None else sc
    h = hashlib.sha1(json.dumps(sc, sort_keys=True, ensure_ascii=False).encode())
    for n in sorted(sc or {}):
        try: h.update(n.encode() + b"\0" + hashlib.sha1((p / "cms" / ("%s.json" % n)).read_bytes()).digest())
        except OSError: h.update(n.encode() + b"\0-")
    h.update(json.dumps(_shown(p), sort_keys=True).encode())
    return h.hexdigest()


def built_mark(p, sig=None):
    """Every CMS page is now made from this data (after build(), or after a background pass of Rest over every page). sig
    "pending": CMS pages are waiting for a background pass (set when one is handed over, so work that gets dropped — a
    rollback to an older builder — is seen as behind whatever it was: an item, a layout; review 2026-12-06)."""
    try:
        f = Path(p) / BUILT
        f.parent.mkdir(exist_ok=True)
        tmp = f.with_name(f.name + ".tmp"); tmp.write_text(sig or data_sig(p)); tmp.replace(f)
    except Exception as e: print("[cms built]", repr(e)[:160], flush=True)


def built_read(p):
    """The note as it is ("" when there is none)."""
    try: return (Path(p) / BUILT).read_text().strip()
    except Exception: return ""                       # (unreadable / damaged: as none)


def built_stale(p):
    """Were the CMS pages last made from other data than the CMS has now? (A pass cut off and then not finished: a restart on
    an older version of the builder, e.g. a rollback, drops the waiting {"kind": "cms"} work — review 2026-12-06.) A site
    with no mark yet (made before this check) is taken as up to date and marked, so this release rewrites nothing."""
    try:
        f = Path(p) / BUILT; now = data_sig(p)
        try: was = f.read_text().strip()
        except OSError: built_mark(p, now); return False
        return was != now
    except Exception as e:
        print("[cms built]", repr(e)[:160], flush=True); return False


def publish_lists(src, cache=None):
    """Every CMS list on every page of the published copy made again from its item design and the CMS (as build_lists).
    Remembered (2026-12-05, a big customer site: 616 pages, 25,000 card copies made again on every publish, ~20 s
    of the publish): a page whose own HTML, address, the collections, every item, the plan's item limit, today's date (the
    "@today" filters) and this code are all unchanged gets its last result back instead of being made again — usually "no
    change", so only a tiny marker is kept. Each page's result is byte-identical to making it again. → (pages, remembered)"""
    src = Path(src); sc = schema(src)
    if not sc: return 0, 0
    try:
        if cache is not None: cache = Path(cache); cache.mkdir(parents=True, exist_ok=True)
    except OSError: cache = None
    base = _lists_base(src, sc) if cache is not None else None
    import zlib
    n_pages, hits, used = 0, 0, set()
    for pg in list(pages(src)):
        try:
            raw = pg.read_bytes(); text = raw.decode("utf-8", errors="replace").replace("\r\n", "\n").replace("\r", "\n")   # = read_text
            if "data-gs-collection" not in text: continue
            rel = str(pg.relative_to(src)); n_pages += 1
            out, done, f_none, f_same, f_out = None, False, None, None, None
            if base is not None:              # three kinds of result: no list to fill (.none), the same text (.same), a new text (.z)
                k = hashlib.sha1((base + "\0" + rel + "\0").encode() + text.encode("utf-8", "surrogatepass")).hexdigest()[:32]
                f_none, f_same, f_out = cache / (k + ".none"), cache / (k + ".same"), cache / (k + ".z")
                used.update((f_none.name, f_same.name, f_out.name))
                if f_none.exists(): done = True
                elif f_same.exists(): out, done = text, True
                elif f_out.exists():
                    try: out = zlib.decompress(f_out.read_bytes()).decode("utf-8"); done = True
                    except Exception: out = None
                hits += done
            if not done:
                out = build_lists_text(src, text, rel, sc)
                if base is not None:
                    try:
                        if out is None: f_none.write_bytes(b"")
                        elif out == text: f_same.write_bytes(b"")
                        else: tmp = f_out.with_suffix(".tmp"); tmp.write_bytes(zlib.compress(out.encode("utf-8"), 6)); tmp.replace(f_out)
                    except OSError: pass
            if out is not None and out.encode("utf-8", "surrogatepass") != raw: pg.write_text(out)   # build_lists' write (same bytes: left alone)
        except Exception as e: print("[cms] publish lists", pg.name, repr(e)[:160], flush=True)
    if cache is not None:                               # only this publish's pages are kept (old versions go)
        try:
            for x in cache.iterdir():
                if x.name not in used:
                    try: x.unlink()
                    except OSError: pass
        except OSError: pass
    return n_pages, hits


def item_designs(text):
    """Every CMS list on a page as (its own settings, its item design) — what the shown copies are made from. Two pages with
    the same answer need no new copies (2026-12-02: a connector edit inside the item design left 101 cards unstyled)."""
    if "data-gs-collection" not in (text or ""): return []
    soup = BeautifulSoup(text, "html.parser"); out = []
    for box in soup.select("[data-gs-collection]"):
        tpl = box.find(attrs={"data-gs-item": True})
        out.append((sorted((k, str(v)) for k, v in box.attrs.items()), str(tpl) if tpl is not None else ""))
    return out


# the background (gscms.Rest.prepare from wsd's page pass) lets anyone waiting on the builder go first, between two cards:
# YIELD (set by wsd) waits while a save or a page open is answered; only on a thread marked _BG.on
YIELD = None
_BG = threading.local()


def _GEN_OR_NOTE(t):
    return t.has_attr("data-gs-generated") or t.has_attr("data-gs-empty-note")


def _clone(tag):
    """A separate copy of a parsed element, as a fresh read of its markup gives (attribute lists such as class are copied
    too: bs4's own copy shares them, and fill() changes the copy's)."""
    c = copy.copy(tag)
    for t in [c] + c.find_all(True):
        for k, v in list(t.attrs.items()):
            if isinstance(v, list): t.attrs[k] = list(v)
    return c


def build_lists_text(p, text, rel, sc):
    """build_lists on a page's text (not written): the new text, or None when the page has no list to fill."""
    p = Path(p)
    if "data-gs-collection" not in (text or ""): return None
    soup = BeautifulSoup(text, "html.parser")
    changed = False
    db = make_db(p, sc); cur = None                # the item whose page this is ("@current" in a filter)
    of = soup.html.get("data-gs-item-of") if soup.html is not None else None
    if of and ":" in of:
        cn, _, cs = of.partition(":"); cur = (cn, (db.get(cn, ({}, {}))[1]).get(cs)) if cn in db else None
        if cur and cur[1] is None: cur = None
    # (find_all, not select: the same elements in the same order, many times faster on a 3 MB page of 300 cards)
    for box in soup.find_all(attrs={"data-gs-collection": True}):
        name = box.get("data-gs-collection"); coll = sc.get(name)
        if not coll: continue
        for old in box.find_all(_GEN_OR_NOTE): old.decompose()
        tpl = box.find(attrs={"data-gs-item": True})
        if not tpl: continue
        if tpl.name == "template":
            inner = tpl.find_all(True, recursive=False)          # one card, or a few pieces per item (a copy per screen size)
            if not inner: continue
            src = "".join(str(x) for x in inner)
        else:                                      # older form: a hidden element marked data-gs-item
            tpl["hidden"] = ""; src = str(tpl)
        after = tpl
        its = live(p, name)
        have_ = {i.get("slug") for i in its}
        for x in box.find_all(attrs={"data-gs-later": True}):       # an imported card waiting for its item: the item is in now, so it goes
            if x.get("data-gs-later") in have_: x.decompose(); changed = True
        if box.has_attr("data-gs-not-current"):    # "More posts" on a post: the others, never the post itself
            its = [i for i in its if detail_path(coll, i) != rel]
        shown_ = ordered(coll, its, box.get("data-gs-sort"), box.get("data-gs-filter"), box.get("data-gs-limit"), box.get("data-gs-only"), box.get("data-gs-skip"), cur, name)
        if not shown_ and box.get("data-gs-empty"):                 # nothing to show: the list's own note
            note = soup.new_tag("p"); note["data-gs-empty-note"] = ""; note.string = box["data-gs-empty"]; after.insert_after(note)
        # the card design is read once and copied per item (it was read again for every item: ~0.5 s per 300 cards)
        tops_ = BeautifulSoup(src, "html.parser").find_all(True, recursive=False) if shown_ else []
        for it in shown_:
            if YIELD and getattr(_BG, "on", False) and getattr(_BG, "left", 0) > 0:   # (≤ 3 s of giving way per page in all)
                t_ = time.time(); YIELD(_BG.left); _BG.left -= time.time() - t_
            for c in [_clone(x) for x in tops_]:
                for a in ("data-gs-item", "hidden"):
                    if c.has_attr(a): del c[a]
                # the item design may be a component's main copy: a list item is never one (each would claim to be the main,
                # and the parts build took one item's words and photo as the component: bestwebdesigntools 2026-12-04)
                for x in [c] + c.find_all(attrs={"data-gs-main": True}):
                    if x.has_attr("data-gs-main"): del x["data-gs-main"]
                c["data-gs-generated"] = "%s:%s" % (name, it["slug"])
                if it.get("_sample"): c["data-gs-sample"] = ""           # a sample the AI made: the builder badges it, Publish asks first
                fill(c, coll, it, rel, soup, db)
                after.insert_after(c); after = c
        changed = True
    if not changed: return None
    try: filter_attrs(soup, p, sc)                      # a Filters bar on the page: each item's values (gsfilter.js)
    except Exception as e: print("[filters] build", rel, repr(e)[:160], flush=True)
    return str(soup)


def cms_made(p, rel, old_gen=None):
    """Was the page at rel written by the CMS (listed in cms/.generated.json, or carrying the CMS's own first line)? A page
    that wasn't is a real page of the site: an item whose address lands on it never overwrites it (review 2026-11-28: an
    item called "index" would have replaced blog/index.html, and a later delete of that item removed the real page)."""
    if old_gen is None:
        try: old_gen = set(json.loads((Path(p) / "cms" / ".generated.json").read_text()))
        except Exception: old_gen = set()
    if rel in old_gen: return True
    f = inside(p, rel)
    if not f or not f.is_file(): return True
    try:
        with open(f, errors="ignore") as fh: return fh.read(200).lstrip().startswith(("<!-- Made by Bilvo CMS", "<!-- Made by Grayskills CMS"))   # (the name before 2026-10-25)
    except OSError: return False


def _detail_text(name, coll, it, out_rel, tpl, tf, db, order, at):
    """One item's page: the layout filled with the item (build_details, and build_one for a single page)."""
    soup = BeautifulSoup(tpl, "html.parser")
    fill(soup, coll, it, out_rel, soup, db, near=neighbours(order, it.get("slug"), at))
    if soup.html is not None:                  # the builder says whose page this is (its layout is every item's)
        soup.html["data-gs-item-of"] = "%s:%s" % (name, it["slug"]); soup.html["data-gs-item-label"] = coll.get("label") or name
    lay_t = soup.title.string if soup.title and soup.title.string else ""
    own_t = seo_title_of(it)
    pat_t = title_pattern(coll, it, lay_t) if lay_t else ""
    if soup.title and own_t:                     # the item's own SEO title wins over the layout's pattern (2026-12-06)
        soup.title.string = own_t
    elif soup.title and pat_t:                   # the layout's own title says where the item's fields go: "{title} – Help",
        soup.title.string = pat_t                # "{name} | Team" (a Team's "name" field too, 2026-11-17), any field (2026-12-06)
    elif soup.title and it.get("title"):
        soup.title.string = "%s%s" % (it["title"], coll.get("title_suffix") or "")
    desc = next((str(it[k]) for k in DESC_FIELDS if isinstance(it.get(k), str) and it.get(k).strip()), "")
    desc = re.sub(r"<[^>]+>", " ", desc); desc = re.sub(r"\s+", " ", desc).strip()[:300]
    if not desc:                               # else the layout's own description (its page SEO), as set
        m_ = soup.select_one('meta[name="description"]'); desc = (m_.get("content") or "") if m_ else ""
    if soup.head is not None:                  # search + share cards say this item, not the page the layout was copied from
        def meta_(attr, key, val):
            m = soup.head.find("meta", attrs={attr: key})
            if m is None: m = soup.new_tag("meta"); m[attr] = key; soup.head.append(m)
            m["content"] = val
        if soup.title and soup.title.string:
            meta_("property", "og:title", soup.title.string); meta_("name", "twitter:title", soup.title.string)
        if desc:
            meta_("name", "description", desc); meta_("property", "og:description", desc); meta_("name", "twitter:description", desc)
    if soup.head is not None and not soup.select_one('link[rel="canonical"]'):      # its own address (2026-11-12)
        c_ = soup.new_tag("link", rel="canonical", href="/" + out_rel); soup.head.append(c_)
    # (the template's own links / pictures were written for the template's folder: the item pages sit in the same folder)
    return "<!-- Made by Bilvo CMS from %s. Edit this item in the CMS. -->\n" % tf + str(soup)


def build_details(p, sc, skipped=None):
    p = Path(p)
    made = []
    try: old_gen = set(json.loads((p / "cms" / ".generated.json").read_text()))
    except Exception: old_gen = set()
    for name, coll in sc.items():
        tf = coll.get("detail"); tfile = inside(p, tf) if tf else None
        if not tf or not coll.get("path"): continue
        if not tfile or not tfile.is_file():
            if skipped is not None and tf: skipped.append("%s: detail template %s is not a page inside the site" % (name, tf))
            continue
        tpl = tfile.read_text(errors="replace"); db = make_db(p, sc)
        order = [x for x in ordered(coll, live(p, name)) if detail_path(coll, x)]      # the order lists show: Previous / Next
        at = {x.get("slug"): k for k, x in enumerate(order)}
        for it in live(p, name):
            out_rel = detail_path(coll, it); out = inside(p, out_rel) if out_rel else None
            if not out or out == tfile:                # never write outside the site (security review 2026-10-22)
                if skipped is not None: skipped.append("%s: item %r skipped (its page path is not inside the site)" % (name, it.get("slug")))
                continue
            if out.exists() and not cms_made(p, out_rel, old_gen):     # a real page of the site sits at that address
                if skipped is not None: skipped.append("%s: item %r skipped (%s is one of the site's own pages)" % (name, it.get("slug"), out_rel))
                continue
            out.parent.mkdir(parents=True, exist_ok=True)
            out.write_text(_detail_text(name, coll, it, out_rel, tpl, tf, db, order, at))
            made.append(out_rel)
    gen = p / "cms" / ".generated.json"
    try: old = json.loads(gen.read_text())
    except Exception: old = []
    for o in old if isinstance(old, list) else []:
        f = inside(p, o) if isinstance(o, str) else None          # only this site's own .html pages are ever removed
        if o not in made and f and f.is_file() and not f.is_symlink(): f.unlink()          # an item was deleted
    gen.write_text(json.dumps(made))
    return made


def _from_page(src, page_rel):
    """A picture address on a page ("../images/a.webp") as the CMS keeps it, from the site root."""
    if not src or re.match(r"^([a-z][\w+.-]*:|/|#)", src, re.I): return src
    return os.path.normpath(os.path.join(os.path.dirname(page_rel), src)).replace(os.sep, "/")


def item_pages(p):
    """{page: [collection, label]} for every page the CMS writes from a design (the Pages panel shows them as one row)."""
    try: gen = set(json.loads((Path(p) / "cms" / ".generated.json").read_text()))
    except Exception: gen = set()
    out = {}
    if not gen: return out
    for name, coll in schema(p).items():
        if not coll.get("detail") or not coll.get("path"): continue
        for it in live(p, name):
            d = detail_path(coll, it)
            if d in gen: out[d] = [name, coll.get("label") or name]
    return out


def item_of(p, rel):
    """(collection name, item) whose page the CMS writes at rel, else (None, None)."""
    try: gen = json.loads((Path(p) / "cms" / ".generated.json").read_text())
    except Exception: gen = []
    if rel not in gen: return None, None
    for name, coll in schema(p).items():
        if not coll.get("detail"): continue
        for it in items(p, name):
            if detail_path(coll, it) == rel: return name, it
    return None, None


def save_page(p, rel, text, keep=None, later=False):
    """An item's page edited by hand in the builder (2026-10-30): its words and pictures go to the item, its
    layout and styles become the design every item's page is written from, then every item page is written again.
    → the collection name, or None when rel isn't an item page."""
    name, it = item_of(p, rel)
    if not name: return None
    coll = schema(p)[name]; tfile = inside(p, coll["detail"])
    if not tfile: return None
    types = {f["name"]: ("ref" if ref_of(f) else f.get("type", "text")) for f in coll.get("fields", [])}   # a reference keeps its picks
    soup = BeautifulSoup(text, "html.parser"); new = dict(it)
    for el in soup.select("[data-gs-field]"):
        if el.find_parent(attrs={"data-gs-collection": True}) or el.find_parent("template"): continue   # another list's items
        f = el.get("data-gs-field"); t = types.get(f)
        if t in ("text", "number", "select"): new[f] = el.get_text().strip()          # a date stays the item's (shown formatted)
        elif t == "richtext": new[f] = "".join(str(c) for c in el.contents).strip()
        elif t == "image" and el.name == "img": new[f] = _from_page(el.get("src", ""), rel)
        elif t == "link" and el.has_attr("data-gs-video"):                            # a Video block: its video (fill_video)
            if el.has_attr("href"):                      # a page made before 2026-12-07: data-url is the design's sample, href the item's ("#" = none)
                new[f] = root_link(el["href"], rel) if el["href"] and el["href"] != "#" else ""
            elif video_of(el.get("data-url")): new[f] = str(el["data-url"]).strip()
        elif t == "link" and el.get("href") and el["href"] != "#": new[f] = root_link(el["href"], rel)    # from the site root, like fill keeps it; "#" = empty
    its = items(p, name)
    for i, x in enumerate(its):
        if x.get("slug") == it.get("slug"): its[i] = new
    from bs4 import Comment
    for c in soup.find_all(string=lambda x: isinstance(x, Comment) and "Made by Bilvo CMS" in x): c.extract()
    for g in soup.select("[data-gs-collection] [data-gs-generated]"): g.decompose()      # lists are written again
    if keep: keep(tfile)
    tfile.write_text(str(soup).lstrip())
    save_items(p, name, its, keep=keep)
    if later and same_pages(p):
        # (big sites, a big site 2026-12-06: this whole build was 100+ s on a 460-page site, under the edit lock, on every
        # save of a blog post): this page now; every other page later, a page at a time (Rest, wsd.spread)
        build_one(p, p / rel)
        return name
    build(p)
    return name


def same_pages(p, sc=None):
    """Would a build write exactly the item pages there are now (no item page added, removed or moved)? Then a build can
    be done a page at a time (Rest); else build() (it makes and removes item pages)."""
    p = Path(p); sc = schema(p) if sc is None else sc
    try: gen = set(json.loads((p / "cms" / ".generated.json").read_text()))
    except Exception: return False
    want = set()
    for name, coll in sc.items():
        tf = coll.get("detail"); tfile = inside(p, tf) if tf else None
        if not tf or not coll.get("path") or not tfile or not tfile.is_file(): continue
        for it in live(p, name):
            r = detail_path(coll, it); o = inside(p, r) if r else None
            if not o or o == tfile or (o.exists() and not cms_made(p, r, gen)): continue
            want.add(r)
    return want == gen and all((p / r).is_file() for r in gen)


def build_one(p, f, sc=None, memo=None):
    """What build() does to one page: an item page written again from its layout and item, then its lists filled.
    memo: a dict kept by the caller between pages (layouts and items read once while they don't change). → changed?"""
    p = Path(p); f = Path(f); sc = schema(p) if sc is None else sc
    if not sc or not f.is_file(): return False
    try: rel = f.relative_to(p).as_posix()
    except ValueError:                                    # one side through a link (wsd's safe() resolves; the site path may not)
        try: rel = f.resolve().relative_to(p.resolve()).as_posix(); f = p / rel
        except ValueError: return False
    changed = False
    if any(x in SKIP or x.startswith(".") for x in Path(rel).parts) or is_template(rel) or f.is_symlink(): return False   # as pages()
    try: gen = set(json.loads((p / "cms" / ".generated.json").read_text()))
    except Exception: gen = set()
    if rel in gen:
        for name, coll in sc.items():
            tf = coll.get("detail"); tfile = inside(p, tf) if tf else None
            if not tf or not coll.get("path") or not tfile or not tfile.is_file() or tfile == f: continue
            sig = (name, tfile.stat().st_mtime_ns, tfile.stat().st_size, _cms_sig(p))
            m = (memo or {}).get(name)
            if not m or m["sig"] != sig:
                order = [x for x in ordered(coll, live(p, name)) if detail_path(coll, x)]
                m = {"sig": sig, "tpl": tfile.read_text(errors="replace"), "db": make_db(p, sc), "order": order,
                     "at": {x.get("slug"): k for k, x in enumerate(order)}, "by": {detail_path(coll, x): x for x in live(p, name) if detail_path(coll, x)}}
                if memo is not None: memo[name] = m
            it = m["by"].get(rel)
            if not it: continue
            new = _detail_text(name, coll, it, rel, m["tpl"], tf, m["db"], m["order"], m["at"])
            if f.read_text(errors="replace") != new: f.write_text(new); changed = True
            break
    return build_lists(p, f, sc) or changed


def _cms_sig(p):
    """The CMS's own files as they are now (sizes + times): a change to any item means read again."""
    d = Path(p) / "cms"
    try: return tuple(sorted((x.name, x.stat().st_mtime_ns, x.stat().st_size) for x in d.glob("*.json")))
    except OSError: return ()


class Rest:
    """The CMS's pages written again a few at a time between other edits (wsd.spread, like gsparts.Rest), after a save that
    changed an item or a layout but no item page's address. Called as it is: build(). The workspace server keeps
    {"kind": "cms"} on disk while it waits (a restart goes on from it)."""
    kind = "cms"
    def __init__(self, site):
        self.site = Path(site); self.before = None; self.note = None; self._memo = {}; self._same = None
        self._ready = {}                         # a list page made outside the edit lock (prepare): {path: (text, base, out)}
        self._rl = threading.Lock()              # (the background pass and a page being opened both prepare)
        self.after = self._after                 # (not a plain parts step: wsd.spread tells them apart by before / after)
        self.state = lambda: {"kind": "cms"}
    def saved(self): return {"kind": "cms"}
    def _after(self, files): pass
    def __call__(self): return build(self.site)
    def pre(self, files): pass

    def _list_rel(self, f):
        """A page whose lists build_one would fill and that is no item page: its site path, else None."""
        f = Path(f)
        try: rel = f.relative_to(self.site).as_posix()
        except ValueError: return None
        if any(x in SKIP or x.startswith(".") for x in Path(rel).parts) or is_template(rel) or f.is_symlink(): return None
        try: gen = set(json.loads((self.site / "cms" / ".generated.json").read_text()))
        except Exception: gen = set()
        if rel in gen: return None
        try: return rel if "data-gs-collection" in f.read_text(errors="replace") else None
        except OSError: return None

    def wants_prep(self, f):
        """A page with lists to fill (~1.5 s for a page of 300 cards on a big site): made outside the edit lock first."""
        return self._list_rel(f) is not None

    def prepare(self, files, bg=False):
        """Outside the edit lock (wsd._spread_run): each list page's new text made from what is on disk now. chunk() uses it
        only if the page and everything its lists are made of (_lists_base) are still the same, under the lock; else it makes
        it again there. Saves and page opens no longer wait while a big list page is made (a big site, 2026-12-06)."""
        with self._rl:
            while len(self._ready) > 3: self._ready.pop(next(iter(self._ready)))    # (a few kept: a page opened meanwhile prepares too)
        sc = schema(self.site)
        if not sc: return
        for f in files:
            rel = self._list_rel(f)
            if rel is None: continue
            _BG.on = bg; _BG.left = 3.0          # bg: the background pass (gives way to saves and page opens, 3 s at most)
            try:
                b0 = _lists_base(self.site, sc); text = Path(f).read_text(errors="replace")
                out = build_lists_text(self.site, text, rel, sc)
                if _lists_base(self.site, sc) == b0:
                    with self._rl: self._ready[str(f)] = (text, b0, out)
            except Exception as e: print("[cms prepare]", Path(f).name, repr(e)[:160], flush=True)
            finally: _BG.on = False

    def chunk(self, files):
        sc = schema(self.site)
        if not sc: return
        sig = _cms_sig(self.site)                                     # (items unchanged since the last turn: no need to ask again)
        if sig != self._same:
            if not same_pages(self.site, sc): build(self.site); return    # items were added / removed meanwhile: the whole build
            self._same = sig
        for f in files:
            with self._rl: r_ = self._ready.pop(str(f), None)
            try:
                if r_ and self._list_rel(f) is not None and Path(f).read_text(errors="replace") == r_[0] and _lists_base(self.site, sc) == r_[1]:
                    if r_[2] is not None: Path(f).write_text(r_[2])  # (as build_lists: a page with lists is written)
                    continue
            except Exception as e: print("[cms rest ready]", Path(f).name, repr(e)[:160], flush=True)
            try: build_one(self.site, f, sc, self._memo)
            except Exception as e: print("[cms rest]", Path(f).name, repr(e)[:160], flush=True)


def build(p):
    sc = schema(p)
    if not sc: return {"lists": 0, "details": 0}
    sig_ = data_sig(p, sc)                                   # what this build is made from (read first: a change meanwhile → stale)
    skipped = []; d = build_details(p, sc, skipped)          # item pages first: lists on them (More posts) are then filled too
    n = sum(1 for page in list(pages(p)) if build_lists(Path(p), page, sc))
    built_mark(p, sig_)
    return dict({"lists": n, "details": len(d)}, **({"skipped": skipped} if skipped else {}))


# Repeated content the owner keeps up to date (2026-10-23): team, FAQ, reviews, case studies, projects / work,
# services, blog, changelog, events, jobs, menu items… is always a CMS collection, never hard-coded cards.
REPEAT_KINDS = [
    ("team members", r"team|member|staff|people|person|doctor|therapist|coach|founder|expert|crew"),
    ("FAQs", r"faq|question|accordion"),
    ("reviews", r"review|testimonial|quote|feedback"),
    ("case studies", r"case|stud(y|ies)|success"),
    ("projects", r"project|work|portfolio|showcase"),
    ("services", r"service|treatment|offering|package"),
    ("blog posts", r"blog|post|article|news|insight|journal"),
    ("changelog entries", r"changelog|release|update|version"),
    ("events", r"event|workshop|class|session"),
    ("jobs", r"job|career|role|opening|vacanc"),
    ("menu items", r"menu|dish|course"),
]


def _sig(el):
    return el.name + "." + ((el.get("class") or [""])[0])


def repeats(p):
    """Hard-coded repeated items that should be a CMS collection: ≥3 sibling elements built alike (same tag and first class),
    each with its own heading, question or quote, whose classes or section name a kind above. → [(page, kind, n)]"""
    p = Path(p); out = []
    for f in sorted(p.rglob("*.html")):
        rel = f.relative_to(p)
        if any(x in SKIP or x.startswith(".") for x in rel.parts) or is_template(rel): continue
        try: t = f.read_text(errors="ignore")
        except Exception: continue
        if "Made by Bilvo CMS" in t[:400]: continue
        soup = BeautifulSoup(t, "html.parser"); seen = set()
        for par in soup.find_all(True):
            if par.name in ("nav", "header", "footer", "select", "head", "template") or par.find_parent(["nav", "header", "footer", "template"]): continue
            if par.find_parent(attrs={"data-gs-collection": True}) or par.has_attr("data-gs-collection"): continue
            kids = [k for k in par.find_all(True, recursive=False) if not k.has_attr("data-gs-generated")]
            groups = {}
            for k in kids: groups.setdefault(_sig(k), []).append(k)
            for sig, g in groups.items():
                if len(g) < 3: continue
                if not all(k.find(["h2", "h3", "h4", "h5", "summary", "dt", "blockquote", "figcaption"]) or k.name in ("details", "blockquote") for k in g): continue
                sec = par.find_parent("section") or par
                words = " ".join([" ".join(k.get("class") or []) for k in g[:1]] + [" ".join(par.get("class") or []), " ".join(sec.get("class") or []), sec.get("id") or "",
                                  sec.get("data-review") or ""] + [x.get_text(" ", strip=True)[:60] for x in sec.find_all(["h2"], limit=1)]).lower()
                if g[0].name == "details": words += " faq"
                kind = next((n for n, rx in REPEAT_KINDS if re.search(rx, words)), None)
                key = (str(rel), id(par), sig)
                if kind and key not in seen: seen.add(key); out.append((str(rel), kind, len(g)))
    return out


def known(sc, n, name):
    """A tie's field: one of the collection's, "slug", or a referenced item's field ("category.name")."""
    fields = ftypes(sc.get(n)); head, sub = split_path(fields, name)
    if sub is None: return name in fields or name == "slug"
    return sub == "slug" or sub in ftypes(sc.get(ref_of(fields[head])))


def check(p):
    p = Path(p); sc = schema(p); probs = []
    for name, coll in sc.items():
        for f in coll.get("fields", []):
            if f.get("type", "text") not in TYPES: probs.append("%s.%s: unknown type %r" % (name, f.get("name"), f.get("type")))
            if f.get("ref") and f["ref"] not in sc: probs.append("%s.%s: links to collection %r, which doesn't exist" % (name, f.get("name"), f["ref"]))
        if coll.get("detail") and not inside(p, coll["detail"]): probs.append("%s: detail template %s must be a .html page inside the site" % (name, coll["detail"]))
        elif coll.get("detail") and not inside(p, coll["detail"]).exists(): probs.append("%s: detail template %s missing" % (name, coll["detail"]))
        if coll.get("path") and not inside(p, str(coll["path"]).replace("{slug}", "x")): probs.append("%s: path %s must be a .html page inside the site" % (name, coll["path"]))
        if coll.get("detail") and not coll.get("path"): probs.append("%s: detail needs a path like blog/{slug}.html" % name)
        if not (p / "cms" / ("%s.json" % name)).exists(): probs.append("%s: cms/%s.json missing" % (name, name))
    used = set()
    for page in pages(p):
        soup = BeautifulSoup(page.read_text(errors="replace"), "html.parser")
        for box in soup.select("[data-gs-collection]"):
            n = box.get("data-gs-collection"); used.add(n)
            if n not in sc: probs.append("%s: collection %r not in schema" % (page.relative_to(p), n))
            elif not box.find(attrs={"data-gs-item": True}): probs.append("%s: %r list has no data-gs-item template" % (page.relative_to(p), n))
            else:
                tpl_ = box.find(attrs={"data-gs-item": True})
                for a in ("data-gs-field", "data-gs-bg", "data-gs-if", "data-gs-color", "data-gs-bgcolor"):
                    for el in tpl_.select("[%s]" % a):
                        if not known(sc, n, el[a].lstrip("!")): probs.append("%s: field %r not in %s" % (page.relative_to(p), el[a].lstrip("!"), n))
                for el in tpl_.select("[data-gs-count]"):
                    cs_ = count_spec(el["data-gs-count"])
                    if not cs_ or cs_[0] not in sc or ref_of(ftypes(sc[cs_[0]]).get(cs_[1])) != n:
                        probs.append("%s: count %r isn't a reference field of another collection that links to %s" % (page.relative_to(p), el["data-gs-count"], n))
                for c_, op_, _ in parse_filter(box.get("data-gs-filter"))[1]:
                    if not known(sc, n, c_): probs.append("%s: the %r list filters on %r, which isn't one of its fields" % (page.relative_to(p), n, c_))
    for n in sc:
        if n not in used and not sc[n].get("detail"): probs.append("%s: not shown on any page" % n)
    return probs


PRIVATE = {".pdf", ".md", ".txt", ".json", ".docx", ".doc", ".rtf"}


def publish_files(p):
    """What goes live. Never a symlink or anything resolving outside the site, and nothing from brand/ (the customer's
    private brand guide) except an image a published page or stylesheet links to (security review 2026-10-22)."""
    p = Path(p); root = p.resolve(); out = []
    for f in sorted(p.rglob("*")):
        rel = f.relative_to(p)
        # the builder's own folders and files only (2026-11-18: a customer's images/cms/ folder or an _hero.jpg photo was left
        # out, so a published page lost its picture and its animation): those names count at the site's top level, dot
        # folders / node_modules anywhere, and "_" only for page layouts (_item.html), not for the customer's own files
        if not f.is_file() or any(x.startswith(".") or x == "node_modules" for x in rel.parts) or rel.parts[0] in SKIP \
                or (is_template(rel) and (len(rel.parts) == 1 or rel.suffix.lower() in (".html", ".htm")) and str(rel) != "_redirects"): continue   # top-level _ files are the builder's (_thumb.webp); _redirects: Site settings → Redirects
        if any((p / Path(*rel.parts[:i + 1])).is_symlink() for i in range(len(rel.parts))): continue
        if not str(f.resolve()).startswith(str(root) + os.sep): continue
        out.append(rel)
    fp = set(form_pics(p))
    if fp:                                                 # a form entry's picture goes live once a shown item uses it
        uses = _pic_uses(p)
        hold = {r for r in fp if not uses.get(r)}
        hold -= _on_pages(p, hold)
        out = [r for r in out if r.as_posix() not in hold]
    text = None
    for rel in out:
        if rel.parts[0] == "brand":
            if rel.suffix.lower() in PRIVATE: continue
            if text is None: text = " ".join((p / r).read_text(errors="ignore") for r in out if r.suffix.lower() in (".html", ".css") and r.parts[0] != "brand")
            if rel.as_posix() not in text: continue
        yield str(rel)


if __name__ == "__main__":
    if len(sys.argv) < 3 or sys.argv[1] not in ("build", "check"): sys.exit(__doc__)
    site = Path(sys.argv[2]).resolve()
    if sys.argv[1] == "check":
        pr = check(site); print("\n".join(pr) if pr else "CMS OK"); sys.exit(1 if pr else 0)
    print(json.dumps(build(site)))
