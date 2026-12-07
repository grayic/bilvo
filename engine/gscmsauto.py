"""Real lists into the CMS, without AI (2026-10-29: the full import without AI).

On an imported page, a list the customer keeps adding to — reviews, team, blog posts, case studies, jobs, events,
products — becomes a CMS collection: the first item is the template (its words and pictures marked as fields), every
item's values go into cms/<name>.json, and the CMS writes the items back. Only lists whose items are built exactly
alike are taken, and the page is checked with screenshots afterwards: if it doesn't look the same, it is put back.

  python3 /opt/gsws/gscmsauto.py lists <site folder> <page.html>   → {"made": [collections], "kept": n}
"""
import json, re, sys, time
from pathlib import Path

from bs4 import BeautifulSoup

sys.path.insert(0, str(Path(__file__).parent))
import gscms, gsplan, gssizes  # noqa: E402

LABELS = {"reviews": "Reviews", "team": "Team", "posts": "Blog posts", "projects": "Case studies", "jobs": "Jobs",
          "events": "Events", "products": "Products"}
DATE = re.compile(r"(?i)^(\d{1,2}[ ./-])?(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\.?[ ,./-]+\d{1,4}([ ,]+\d{2,4})?$|^\d{4}-\d{2}-\d{2}$|^\d{1,2}[./]\d{1,2}[./]\d{2,4}$")
STABLE = re.compile(r"^(framer-v-|gse-|hidden-|w--)")


def shape(e):
    """An item's build without its words, pictures or links: two items with the same shape are the same design."""
    if not getattr(e, "name", None): return ""
    cls = ".".join(c for c in (e.get("class") or []) if not STABLE.match(c) and not re.match(r"^framer-[a-z0-9]{5,8}-container$", c))
    return "%s.%s[%s]" % (e.name, cls, ",".join(shape(k) for k in e.find_all(True, recursive=False)))


def leaf(e): return not any(c.get_text(strip=True) for c in e.find_all(True, recursive=False))


def slots(item):
    """The pieces that change from item to item, in order: words (leaf text), pictures and the item's link."""
    out = []
    for e in [item] + item.find_all(True):
        if e.name in ("script", "style", "svg") or e.find_parent("svg"): continue
        if e.name == "img" and e.get("src"): out.append(("image", e))
        elif e.get_text(strip=True) and leaf(e) and e.name not in ("img",): out.append(("text", e))
    a = item if item.name == "a" else item.find("a", href=True)
    if a is not None and a.get("href") and not a["href"].startswith(("#", "mailto:", "tel:")): out.append(("link", a))
    return out


def name_fields(kind, sl):
    """Plain field names for the CMS page: quote / name / role / photo for reviews, title / date / excerpt / image for posts."""
    texts = [e for t, e in sl if t == "text"]
    long_ = max(texts, key=lambda e: len(e.get_text(strip=True)), default=None)
    names, used = [], set()
    def take(n):
        b, i = n, 2
        while n in used: n = "%s_%d" % (b, i); i += 1
        used.add(n); return n
    order = {"reviews": ["name", "role", "company"], "team": ["name", "role", "bio"], "posts": ["title", "category", "author"],
             "projects": ["title", "client", "category"]}.get(kind, ["title", "subtitle", "text"])
    k = 0
    for t, e in sl:
        if t == "image": names.append((take("photo" if kind in ("reviews", "team") else "image"), "image"))
        elif t == "link": names.append((take("link"), "link"))
        else:
            tx = e.get_text(" ", strip=True)
            if DATE.match(tx): names.append((take("date"), "text"))
            elif e is long_ and len(tx) > 60: names.append((take("quote" if kind == "reviews" else "excerpt" if kind == "posts" else "text"), "text"))
            elif re.fullmatch(r"[★☆✩⭐\s]+|\d([.,]\d)?\s*/\s*5|\d([.,]\d)?", tx): names.append((take("rating"), "text"))
            else: names.append((take(order[k] if k < len(order) else "text"), "text")); k += 1
    return names


def _site_path(src, rel):
    """An image address as the CMS keeps it: from the site root."""
    if not src or re.match(r"^(https?:|data:|/|#|mailto:|tel:|javascript:)", src, re.I): return src
    up = rel.count("/")
    parts = src.split("/")
    while parts and parts[0] == ".." and up: parts.pop(0); up -= 1
    return "/".join(parts)


def candidates(soup, plan):
    """(kind, row parent, items) for each real list on the page: a section the plan sorted as one of the CMS kinds."""
    out = []
    for s in plan:
        kinds = [g["kind"] for g in s.get("groups") or [] if g.get("kind") in LABELS] or ([] if not s.get("cms_auto") else [s["cms_auto"]])
        if not kinds: continue
        el = soup.find(attrs={"data-gs-section": s["section"]})
        if el is None or not_content(el): continue
        for row in gsplan.groups(el) + _rows(el):
            items, par = row["items"], row["parent"]
            if len(items) < 3 or par.has_attr("data-gs-collection") or par.find_parent(attrs={"data-gs-collection": True}) is not None: continue
            if not_content(par) or link_list(items): continue
            tx = [re.sub(r"\s+", " ", i.get_text(" ", strip=True)).lower() for i in items]
            if len(set(tx)) != len(tx) or not all(tx): continue           # items that say the same thing aren't content
            kids = par.find_all(True, recursive=False); ix = [i for i, k in enumerate(kids) if k in items]
            if ix != list(range(ix[0], ix[0] + len(items))): continue       # other things between the items
            sh = shape(items[0])
            if any(shape(i) != sh for i in items[1:]): continue
            if any(p_ is par for _, p_, _ in out): continue
            out.append((kinds[0], par, items))
    return out


def not_content(el):
    """The site's header, footer or menu (or a shared part): its link columns are navigation, never a CMS list (the owner
    2026-11-10: bilvo.io's footer "Product" and "Help" columns became one broken "Products" collection)."""
    if el.name in ("header", "footer", "nav") or el.has_attr("data-gs-part"): return True
    if el.get("data-gs-section") in ("header", "footer", "nav", "menu"): return True
    return el.find_parent(["header", "footer", "nav"]) is not None or el.find_parent(attrs={"data-gs-part": True}) is not None \
        or el.find_parent(attrs={"data-gs-section": re.compile(r"^(header|footer|nav|menu)$")}) is not None


def link_list(items):
    """Items that are only a short link (a menu / link column): one link, its few words on one line, no picture. A card
    that is one big link (a title, a date, a summary) is content, not a link list."""
    for it in items:
        links = ([it] if it.name == "a" else []) + it.find_all("a")
        if len(links) != 1 or it.find(["img", "picture", "video"]) is not None: return False
        t = it.get_text(" ", strip=True)
        if t != links[0].get_text(" ", strip=True) or len(t) > 40: return False
        if links[0].find(["p", "h1", "h2", "h3", "h4", "h5", "h6", "div", "time", "ul", "ol", "br"]) is not None: return False
    return True


def _rows(sec):
    import gsauto
    return gsauto._rows(sec)


def convert(text, rel, plan, site):
    """The page with its lists as CMS collections. → (html, [(name, label, fields, items)])"""
    soup = BeautifulSoup(text, "html.parser"); made = []
    have = gscms.schema(site)
    for kind, par, items in candidates(soup, plan):
        sl0 = slots(items[0]); fields = name_fields(kind, sl0)
        if not any(t == "text" for _, t in fields): continue
        rows = []
        for it in items:
            sl = slots(it)
            if len(sl) != len(sl0) or [t for t, _ in sl] != [t for t, _ in sl0]: rows = None; break
            d = {}
            for (fname, ftype), (t, e) in zip(fields, sl):
                d[fname] = _site_path(e.get("src", ""), rel) if t == "image" else gscms.root_link(e.get("href", ""), rel) if t == "link" else e.get_text(" ", strip=True)
                if t == "image" and e.get("alt"): d[fname + "_alt"] = e["alt"]
            rows.append(d)
        if not rows: continue
        sh0 = shape(BeautifulSoup(str(items[0]), "html.parser").find(True))[:120]
        name, k = kind, 2                              # the same list again (another page) keeps its collection
        while name in have and have[name].get("_auto_from") != sh0: name = "%s_%d" % (kind, k); k += 1
        tpl_item = BeautifulSoup(str(items[0]), "html.parser").find(True)
        for (fname, ftype), (t, e) in zip(fields, slots(tpl_item)):
            if e.has_attr("data-gs-field"):          # one element, two fields (a title that is its link): words inside, link on it
                sp = soup.new_tag("span"); sp["data-gs-field"] = e["data-gs-field"]
                for c in list(e.contents): sp.append(c.extract())
                e.append(sp)
            e["data-gs-field"] = fname
        for a in ("data-gs-id",):
            for x in [tpl_item] + tpl_item.find_all(attrs={a: True}): x.attrs.pop(a, None)
        tp = soup.new_tag("template"); tp["data-gs-item"] = ""; tp.append(tpl_item); items[0].insert_before(tp)   # where the items were
        for it in items: it.decompose()
        par["data-gs-collection"] = name
        made.append((name, LABELS[kind] + ("" if name == kind else " " + name.rsplit("_", 1)[-1]), fields, rows, sh0))
        have[name] = {"_auto_from": sh0}
    return str(soup), made


def save(site, made):
    f = Path(site) / "cms" / "schema.json"; f.parent.mkdir(parents=True, exist_ok=True)
    try: full = json.loads(f.read_text())
    except Exception: full = {"collections": {}}
    cols = full.setdefault("collections", {})
    for name, label, fields, rows, sh in made:
        if name in cols: continue                         # the same list on another page / screen size: already in
        cols[name] = {"label": label, "fields": [{"name": n, "type": t} for n, t in fields], "_auto_from": sh}
        f.write_text(json.dumps(full, indent=2, ensure_ascii=False))
        gscms.save_items(site, name, rows)
    f.write_text(json.dumps(full, indent=2, ensure_ascii=False))


def lists(site, rel):
    site = Path(site); f = site / rel; t0 = time.time()
    try: plan = (json.loads((site / gsplan.PLAN).read_text()).get("pages") or {}).get(rel) or []
    except Exception: plan = []
    text = f.read_text(errors="ignore")
    html, made = convert(text, rel, plan, site)
    if not made: return {"made": [], "kept": 0}
    cms_dir = site / "cms"; backup = {p: p.read_bytes() for p in cms_dir.glob("*.json")} if cms_dir.exists() else {}
    tmp = f.with_name(".gs-cms-" + f.name); sh = gssizes.Shooter()
    try:
        tmp.write_text(text); ws_ = gssizes.widths_of(text); base = {k: sh.shot(tmp, w) for k, w in ws_.items()}
        f.write_text(html); save(site, made); gscms.build(site)
        tmp.write_text(f.read_text())
        if all(gssizes.same(base[k], sh.shot(tmp, w)) for k, w in ws_.items()):
            return {"made": sorted({m[0] for m in made}), "kept": 0, "seconds": round(time.time() - t0, 1)}
        # it looks different: everything back as it was
        f.write_text(text)
        for p in cms_dir.glob("*.json"):
            if p not in backup: p.unlink()
        for p, b in backup.items(): p.write_bytes(b)
        return {"made": [], "kept": len(made), "seconds": round(time.time() - t0, 1)}
    finally:
        sh.close(); tmp.unlink(missing_ok=True)


if __name__ == "__main__":
    a = sys.argv[1:]
    if len(a) == 3 and a[0] == "lists": print(json.dumps(lists(a[1], a[2])))
    else: sys.exit(__doc__)
