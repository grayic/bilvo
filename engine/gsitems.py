"""List item pages into the CMS, without AI (2026-10-30: "list items like blog posts become real CMS items").

An imported site's blog posts, services, projects … come in as one page each (blog/a.html, blog/b.html …). Pages of
one folder built alike become one CMS collection: the first page is the design for all of them (blog/_template.html),
the words, pictures and links that change from page to page are its fields, and every page's values are an item. The
CMS then writes the pages back (blog/<slug>.html), so the site looks the same, but a new post is one more item.

Cards elsewhere that link to those pages (the Blog page, "Latest posts" on the homepage, "More services" on a
service page) become lists of the same collection, so a new item shows up there too.

Every step is checked: the pages the CMS writes must say exactly what the copied pages said (words, pictures), and
card lists are compared with screenshots; anything that doesn't match is put back as it was.

  python3 /opt/gsws/gsitems.py items <site folder>           → {"made": {folder: collection}, "kept": {folder: why}}
  python3 /opt/gsws/gsitems.py cards <site folder> <page>    → {"lists": n}
"""
import json, os, re, sys, time
from pathlib import Path

from bs4 import BeautifulSoup, NavigableString, Tag

sys.path.insert(0, str(Path(__file__).parent))
import gscms, gscmsauto, gsimport, gssizes  # noqa: E402

TEMPLATE = "_template.html"
INLINE = {"span", "strong", "em", "b", "i", "a", "br", "u", "code", "sub", "sup", "small", "mark", "s"}
SKIP_TAGS = {"script", "style", "svg", "template", "noscript", "head", "iframe", "video", "source"}
PROSE = {"p", "h1", "h2", "h3", "h4", "h5", "h6", "ul", "ol", "li", "blockquote", "figure", "figcaption", "img", "hr",
                         "pre", "code", "div", "span", "picture", "br", "table", "tbody", "thead", "tr", "td", "th"} | INLINE
GENERIC = re.compile(r"^(text|content|container|frame|stack|wrapper|wrap|inner|div|block|row|column|col|group|box|item|link|image|img|"
                     r"framer-[a-z0-9]+|w-[a-z-]+|\d+)$")
MIN_PAGES = 2


def shape(e): return gscmsauto.shape(e)


def desktop_only(node, hid):
    """Inside an item's text, Framer keeps one copy of a piece (a code example, an embed) per screen size, each hidden at
    the other sizes. The CMS text shows everything it holds, so only the desktop copy stays (2026-11-08: a Koinju
    post's three copies of each code example made it too long, and would all have shown)."""
    if not hid: return node
    for grp in gssizes.sets(node, hid):
        keep = next((k for k in grp if "desktop" in gssizes.shows(k, hid)), grp[0])
        for k in grp:
            if k is not keep: k.decompose()
    return node


def kids(e): return [c for c in e.children if isinstance(c, Tag) and c.name not in ("script", "style", "noscript")]


def menu_like(k):
    """The site's menu, or a screen-size copy holding only the menu: pages may carry one or two of them."""
    if k.name == "nav": return True
    n = k.find("nav") or (k.find("header") if k.name != "header" else None)
    return n is not None and not k.get_text(" ", strip=True).replace(n.get_text(" ", strip=True), "").strip()


def ckids(e): return [c for c in kids(e) if not menu_like(c)]


def textblock(e):
    """Words only (with simple formatting): one field."""
    return e.name not in SKIP_TAGS and e.name != "img" and bool(e.get_text(strip=True)) and \
        all(d.name in INLINE for d in e.find_all(True))


def prose(e):
    """A written article (paragraphs, headings, lists, pictures): one rich-text field even when posts differ in length."""
    return bool(e.get_text(strip=True)) and all(d.name in PROSE for d in e.find_all(True)) and \
        len(e.find_all(["p", "h2", "h3", "h4", "li", "blockquote"])) >= 1


def rich_block(e):
    """A rich-text block the site's builder made (Webflow .w-richtext, Framer's RichTextContainer)."""
    return "w-richtext" in (e.get("class") or []) or e.get("data-framer-component-type") == "RichTextContainer"


def pure_prose(e):
    """Only words, headings, lists, quotes and pictures in figures — no layout boxes (those stay the design's)."""
    return prose(e) and not e.find(["div", "section", "table"]) and e.name not in ("div", "section")


def inner(e): return "".join(str(c) for c in e.contents).strip()


def skip(e):
    """Never fields: scripts, the menu, the footer, shared parts. (A header can hold the item's own title, so it is read.)"""
    return e.name in SKIP_TAGS or e.name in ("nav", "footer") or e.has_attr("data-gs-part") or e.get("data-gs-section") == "footer"


def item_slug(href, page_rel, folder):
    """The item an address points to ("../services/a.html", "a.html", "/services/a") → "a", else None."""
    if not href or re.match(r"^(#|mailto:|tel:|javascript:|data:)", href, re.I): return None
    h = href.split("#")[0].split("?")[0]
    if re.match(r"^https?:", h, re.I):
        return None
    if h.startswith("/"): path = h.lstrip("/")
    else: path = os.path.normpath(os.path.join(os.path.dirname(page_rel), h)).replace(os.sep, "/")
    path = re.sub(r"\.html?$", "", path)
    d, _, s = path.rpartition("/")
    return s if d == folder and gscms.SLUG.fullmatch(s or "") and not s.startswith("_") else None


def _links(k): return ([k] if k.name == "a" else []) + k.find_all("a", href=True)


def card_groups(soup, page_rel, folder, slugs):
    """[(parent, cards, [slug per card])]: 2+ cards built alike, each linking to a different item of the folder. A card
    is a run of siblings that link to the same item (Framer puts one copy per screen size side by side)."""
    out, used = [], set()
    for par in soup.find_all(True):
        if id(par) in used or par.name in SKIP_TAGS or par.find_parent(["template", "header", "footer", "nav"]): continue
        if par.find_parent(attrs={"data-gs-part": True}) or par.has_attr("data-gs-part"): continue
        ks = [k for k in kids(par) if not k.has_attr("data-gs-item")]
        if len(ks) < 2: continue
        # the cards: one unbroken run of children (a "View all" button before or after them stays the design's)
        sl = [{item_slug(a.get("href"), page_rel, folder) for a in _links(k)} - {None} for k in ks]
        ix = [i for i, x in enumerate(sl) if x]
        if len(ix) < 2 or ix != list(range(ix[0], ix[-1] + 1)): continue
        ks = ks[ix[0]: ix[-1] + 1]
        sh = shape(ks[0])
        if any(shape(k) != sh for k in ks[1:]): continue
        runs, per = [], []
        for k in ks:
            ss = {item_slug(a.get("href"), page_rel, folder) for a in _links(k)} - {None}
            if len(ss) != 1 or not ss <= slugs: runs = None; break
            s_ = ss.pop()
            if per and per[-1] == s_: runs[-1].append(k)
            else: runs.append([k]); per.append(s_)
        if not runs or len(runs) < 2 or len(set(per)) != len(per) or len({len(r) for r in runs}) != 1: continue
        out.append((par, runs, per))
        for x in par.find_all(True): used.add(id(x))
    return out


def _slots(els): return [x for e in els for x in gscmsauto.slots(e)]


def _norm(s): return re.sub(r"\s+", " ", BeautifulSoup(str(s or ""), "html.parser").get_text(" ")).strip().lower()


def _base(s): return re.sub(r"(-\d+w|@\dx)?\.(webp|png|jpe?g|avif|gif)$", "", os.path.basename(str(s or "").split("?")[0]).lower())


def _drop_srcset(img):
    for a in ("srcset", "sizes", "data-srcset"): img.attrs.pop(a, None)
    pic = img.find_parent("picture")
    if pic is not None:
        for s in pic.find_all("source"): s.decompose()


# ---------------- item pages → one design + items ----------------
def dkids(n, hid):
    """A node's parts as the desktop shows them: of Framer's screen-size copies (ssr-variant … hidden-…) only the desktop one."""
    return [k for k in ckids(n) if not hid or "desktop" in gssizes.shows(k, hid)]


def _key(e):
    """A part's identity for lining pages up: its tag, layer name and own classes (not its contents, which differ per item)."""
    return (e.name, e.get("data-framer-name") or "", ".".join(c for c in (e.get("class") or []) if not gscmsauto.STABLE.match(c) and not c.startswith("framer-v-")))


def kids_like(t, n, hid):
    """n's parts lined up with the design's t: the same parts, or — when n holds screen-size copies where the design holds
    one shared part (Framer writes a component either way, page by page) — n's desktop copies (2026-11-20: an imported
    site's 10 /solutions/ pages stayed separate pages because 4 of them had their hero as desktop/tablet/phone copies)."""
    tk, nk = ckids(t), ckids(n)
    if len(nk) != len(tk) and hid:
        d = dkids(n, hid)
        if len(d) == len(tk): return d
    if len(nk) < len(tk):                            # a part only some pages have (a 7th section on 2 of 10): None here, and
        out, j = [], 0                               # the design shows it only for the items that have it (data-gs-if)
        for k in tk:
            if j < len(nk) and _key(nk[j]) == _key(k): out.append(nk[j]); j += 1
            else: out.append(None)
        if j == len(nk): return out
    return nk


def align(pages, page_rels, folder, slugs, hids=None):
    """Walk the pages side by side. → (positions, ok, why): positions = [(kind, [node per page])] that differ.
    A node is None on a page that doesn't have that part: kind "show" marks where such a part starts."""
    pos, related = [], []
    hids = hids or [None] * len(pages)
    def lined(ns):                                   # each page's parts lined up with the design's (the first page)
        n0 = len(ckids(ns[0]))
        return [ckids(ns[0])] + [([None] * n0 if n is None else kids_like(ns[0], n, h)) for n, h in zip(ns[1:], hids[1:])]
    def walk(ns):
        t = ns[0]; pr = [n for n in ns if n is not None]
        if skip(t): return True
        if any(shape(n) != shape(t) for n in pr[1:]):
            if t.name != "body" and not t.has_attr("data-gs-section") and all(rich_block(n) or pure_prose(n) for n in pr):
                pos.append(("richtext", ns)); return True
            ls = lined(ns)
            # a block whose parts are different things page to page (a photo here, a note there): kept whole, as each page has it
            if t.name != "body" and not t.has_attr("data-gs-section") and len({len(x) for x in ls}) == 1 and any(
                    c is not None and c.name != ls[0][i].name for x in ls[1:] for i, c in enumerate(x)):
                pos.append(("richtext", ns)); return True
            if len({len(x) for x in ls}) == 1 and not textblock(t):
                return cols(ls)
            if t.name != "body" and not t.has_attr("data-gs-section") and all(prose(n) for n in pr): pos.append(("richtext", ns)); return True
            if all(textblock(n) for n in pr): pos.append(("richtext", ns)); return True     # words with their own styling per page
            return "the pages are built differently (%s)" % (t.get("data-framer-name") or t.name)
        if t.name == "img":
            if len({n.get("src") for n in pr}) > 1 or len(pr) < len(ns): pos.append(("image", ns))
            return True
        # a "More posts" row on each post: a list of the same collection, not fields
        ks = ckids(t)
        if len(ks) >= 2 and len({shape(k) for k in ks}) == 1 and all(
                {item_slug(a.get("href"), r, folder) for a in _links(k)} - {None} for n, r in zip(ns, page_rels) if n is not None for k in ckids(n)):
            related.append(ns); return True
        if t.name == "a" and (len({n.get("href") for n in pr}) > 1 or len(pr) < len(ns)): pos.append(("link", ns))
        if textblock(t):
            vals = [inner(n) for n in pr]
            if len(set(vals)) > 1 or len(pr) < len(ns): pos.append(("richtext" if any(n.find(True) for n in pr) else "text", ns))
            return True
        ls = lined(ns)
        if len({len(x) for x in ls}) != 1: return "the pages are built differently (%s)" % (t.get("data-framer-name") or t.name)
        return cols(ls)
    def cols(ls):
        gone = {j for j, x in enumerate(ls) if all(c is None for c in x)}       # pages without this whole part (said above)
        for i in range(len(ls[0])):
            col = [x[i] for x in ls]
            if any(c is None for j, c in enumerate(col) if j not in gone):
                pos.append(("show", col))            # this part shows only on the pages that have it
            r = walk(col)
            if r is not True: return r
        return True
    bodies = [p.body for p in pages]
    if any(b is None for b in bodies): return [], [], "a page has no body"
    r = walk(bodies)
    return pos, related, (None if r is True else r)


def _name_of(e):
    for x in [e] + list(e.parents)[:3]:
        if not isinstance(x, Tag): break
        for v in [x.get("data-framer-name"), x.get("data-gs-name")] + [c for c in (x.get("class") or []) if not c.startswith(("framer-", "w-", "gs", "ssr-", "hidden-"))]:
            n = re.sub(r"[^a-z0-9]+", "_", str(v or "").lower()).strip("_")[:30]
            if n and not GENERIC.match(n) and not re.search(r"\d{3,}", n): return n
    return ""


def name_positions(groups, titles):
    """Plain field names: title (the page's main heading), image, body (the article), date, then the design's own
    layer names (Framer) or classes (Webflow), else text / text_2 …"""
    names, used = [], set()
    def take(n):
        n = re.sub(r"^(slug|_id|_draft)$", r"\1_field", n)
        b, i = n, 2
        while n in used: n = "%s_%d" % (b, i); i += 1
        used.add(n); return n
    first_h = next((i for i, (k, ns, vals) in enumerate(groups) if k == "text" and ns[0].name in ("h1", "h2")), None)
    t_ix = next((i for i, (k, ns, vals) in enumerate(groups) if k == "text" and all(_norm(v) and _norm(v) in _norm(t) for v, t in zip(vals, titles))), first_h)
    big = max((i for i, g in enumerate(groups) if g[0] == "richtext"), key=lambda i: sum(len(v) for v in groups[i][2]), default=None)
    for i, (k, ns, vals) in enumerate(groups):
        if i == t_ix: names.append(take("title")); continue
        if i == big and sum(len(_norm(v)) for v in vals) / len(vals) > 200: names.append(take("body")); continue
        if k == "text" and all(gscmsauto.DATE.match(_norm(v)) for v in vals if v): names.append(take("date")); continue
        own = _name_of(ns[0])
        if k == "show": names.append(take("has_" + (own or "part"))); continue
        names.append(take(own or {"image": "image", "link": "link", "richtext": "text"}.get(k, "text")))
    return names


def build_folder(site, folder, label=None):
    """One folder's pages → collection. → (name or None, why)"""
    site = Path(site); d = site / folder
    files = sorted(f for f in d.glob("*.html") if not f.name.startswith(("_", ".")) and gscms.SLUG.fullmatch(f.stem))
    gen = set(_generated(site))
    files = [f for f in files if str(f.relative_to(site)) not in gen]
    if len(files) < MIN_PAGES: return None, "fewer than %d pages" % MIN_PAGES
    # a word's own look typed into style="…" (an orange phrase in a heading) would be dropped by the CMS, which keeps classes
    # but never style= (2026-11-20, an imported site: the orange words went white): onto classes first, like the handover does
    try:
        import gseditable
        gseditable.fix_inline(site, only=files)
    except Exception as e: print("[items] words", repr(e)[:160], file=sys.stderr)
    have = next((n for n, c in gscms.schema(site).items() if c.get("_items_from") == folder), None)
    if have:                                           # more of them in a later batch: items of the same collection
        return add_pages(site, folder, have, files)
    texts = [f.read_text(errors="ignore") for f in files]
    # the design is the page with the fewest screen-size copies: the others line up with it by their desktop copy
    # the design is the page with the most parts (a part only some pages have must be on it), then the fewest copies
    def parts(t):                                    # parts as the desktop shows them (screen-size copies count once)
        b_ = BeautifulSoup(t, "html.parser").body
        if b_ is None: return 0
        desktop_only(b_, gssizes.media_map(t)[0]); return len(b_.find_all(True))
    rich = [parts(t) for t in texts]
    by_copies = sorted(range(len(files)), key=lambda i: (-rich[i], texts[i].count("ssr-variant"), i))
    files = [files[i] for i in by_copies]; texts = [texts[i] for i in by_copies]
    rels = [str(f.relative_to(site)) for f in files]; slugs = {f.stem for f in files}
    pages = [BeautifulSoup(t, "html.parser") for t in texts]
    icons = _icon_store(pages)
    hids = [gssizes.media_map(t)[0] for t in texts]                  # each page's screen-size classes
    pos, related, why = align(pages, rels, folder, slugs | {f.stem for f in d.glob("*.html")}, hids)
    if why: return None, why
    if not pos: return None, "the pages are all the same"
    # positions that always hold the same values are one field (Framer keeps a copy per screen size)
    def vals_of(k, ns, rels_):
        if k == "show": return [n is not None for n in ns]
        if k == "image": return [gscmsauto._site_path(n.get("src", ""), r) if n is not None else "" for n, r in zip(ns, rels_)]
        if k == "link": return [gscms.root_link(n.get("href", ""), r) if n is not None else "" for n, r in zip(ns, rels_)]      # from the site root
        if k == "text": return [n.get_text().strip() if n is not None else "" for n in ns]
        return [_rich(inner(desktop_only(n, h)), r) if n is not None else "" for n, r, h in zip(ns, rels_, hids)]
    groups, by = [], {}
    for k, ns in pos:
        v = vals_of(k, ns, rels); key = (k, tuple(v))
        if key in by: groups[by[key]][1].append(ns)
        else: by[key] = len(groups); groups.append((k, [ns], v))
    titles = [(p.title.get_text() if p.title else "").strip() for p in pages]
    names = name_positions([(k, nss[0], v) for k, nss, v in groups], titles)
    # the page titles' shared ending (" - Timber") stays the design's; the rest is the item's name when no heading
    # on the page holds it (some templates show the same heading on every item page)
    m = re.search(r"\s[-|–—·:]\s.*$", os.path.commonprefix([t[::-1] for t in titles])[::-1])
    suffix = m.group(0) if m else ""
    if "title" not in names and all(t[:len(t) - len(suffix)].strip() for t in titles):
        groups.insert(0, ("text", [], [t[:len(t) - len(suffix)].strip() for t in titles])); names.insert(0, "title")
    descs = [((p.find("meta", attrs={"name": "description"}) or {}).get("content") or "").strip() for p in pages]
    if len(set(descs)) > 1:
        groups.append(("text", [], descs)); names.append("seo_description")
    tpl = pages[0]
    if icons is not None and tpl.body is not None: tpl.body.append(icons)
    # every page's word looks (their classes' rules) on the design, which every item page is written from
    words = []
    for t in texts:
        for blk in re.findall(r"<style data-gs-words[^>]*>(.*?)</style>", t, re.S): words += [r.strip() for r in blk.split("\n") if r.strip().startswith("span.") or re.match(r"^\w+\.gsw-", r.strip())]
    if words and tpl.head is not None:
        have_ = "\n".join(x.string or "" for x in tpl.head.find_all("style", attrs={"data-gs-words": True}))
        add = [r for r in dict.fromkeys(words) if r.split(" {")[0] not in have_]
        if add:
            st = tpl.head.find("style", attrs={"data-gs-words": True})
            if st is None: st = tpl.new_tag("style"); st["data-gs-words"] = ""; tpl.head.append(st); st.string = ""
            st.string = (st.string or "") + "\n" + "\n".join(add) + "\n"
    fields = []
    for (k, nss, v), nm in zip(groups, names):
        fields.append({"name": nm, "type": "boolean" if k == "show" else k})
        for ns in nss:                                 # (a title / description from the page's head has no element)
            e = ns[0]
            if k == "show": e["data-gs-if"] = nm; continue
            if e.has_attr("data-gs-field"):                    # one element, two fields (its words and its link): words inside
                sp = tpl.new_tag("span"); sp["data-gs-field"] = nm
                for c in list(e.contents): sp.append(c.extract())
                e.append(sp)
            else: e["data-gs-field"] = nm
            if k == "image": _drop_srcset(e)
    items = []
    for i, f in enumerate(files):
        it = {"slug": f.stem}
        for (k, nss, v), nm in zip(groups, names):
            it[nm] = v[i]
            if k == "image" and nss and nss[0][i] is not None and nss[0][i].get("alt"): it[nm + "_alt"] = nss[0][i]["alt"]
        items.append(it)
    order = _listing_order(site, folder, slugs)
    if order: items.sort(key=lambda it: order.index(it["slug"]) if it["slug"] in order else len(order))
    else: items.sort(key=lambda it: it["slug"])                     # (the design page went first above: back to the folder's order)
    # write it: the design page, the collection and its items, then the CMS writes every page back
    name = _coll_name(site, folder)
    tf = d / TEMPLATE
    tpl_text = str(tpl)
    backup = {f: t for f, t in zip(files, texts)}
    sc_file = site / "cms" / "schema.json"; sc_file.parent.mkdir(parents=True, exist_ok=True)
    old_schema = sc_file.read_text() if sc_file.exists() else None
    gen_file = site / "cms" / ".generated.json"; old_gen = gen_file.read_text() if gen_file.exists() else None
    try:
        full = json.loads(old_schema) if old_schema else {"collections": {}}
        full.setdefault("collections", {})[name] = {"label": label or _label(folder), "fields": fields, "detail": "%s/%s" % (folder, TEMPLATE),
                                                    "path": "%s/{slug}.html" % folder, "_items_from": folder, "_links_root": True,
                                                    **({"title_suffix": suffix} if suffix else {})}
        sc_file.write_text(json.dumps(full, indent=2, ensure_ascii=False))
        gscms.save_items(site, name, items)
        # the "More posts" rows on the design: lists of the same collection (the others, as each page showed them)
        if related:
            cards_in(site, "%s/%s" % (folder, TEMPLATE), tpl, only=(folder, name), more=list(zip(pages[1:], rels[1:]))); tpl_text = str(tpl)
        tf.write_text(tpl_text)
        for f in files: f.unlink()
        gscms.build(site)
        bad = [f.name for f, t in backup.items() if not same_page(t, f.read_text(errors="ignore") if f.exists() else "", str(f.relative_to(site)))]
        if bad: raise ValueError("written pages differ: " + ", ".join(bad[:3]))
    except Exception as e:
        if os.environ.get("GS_DEBUG"): import traceback; traceback.print_exc()
        for f, t in backup.items(): f.write_text(t)
        tf.unlink(missing_ok=True); (site / "cms" / ("%s.json" % name)).unlink(missing_ok=True)
        if old_schema is None: sc_file.unlink(missing_ok=True)
        else: sc_file.write_text(old_schema)
        if old_gen is None: gen_file.unlink(missing_ok=True)
        else: gen_file.write_text(old_gen)
        for f, t in backup.items(): f.write_text(t)
        return None, repr(e)[:200]
    return name, None


def _where(href, rel):
    h = (href or "").split("#")[0]
    if not h or re.match(r"^([a-z][\w+.-]*:|/)", h, re.I): return h
    return re.sub(r"(/index)?\.html?$", "", os.path.normpath(os.path.join(os.path.dirname(rel), h)).replace(os.sep, "/"))


def extract(tpl, page, types, rel, hid=None, links_root=False):
    """One more page of a folder read with the design's fields. → item values, or None when it is built differently."""
    out = {}
    def walk(t, n):
        if t.has_attr("data-gs-collection"): return True               # "More posts": the CMS writes it
        f = t.get("data-gs-field"); k = types.get(f)
        if f and k == "richtext": out[f] = _rich(inner(desktop_only(n, hid)), rel); return True
        if skip(t) and not f: return True
        if shape(t) != shape(n): return False
        if f and k == "image": out[f] = gscmsauto._site_path(n.get("src", ""), rel)
        elif f and k == "link": out[f] = gscms.root_link(n.get("href", ""), rel) if links_root else n.get("href", "")
        elif f and k == "text": out[f] = n.get_text().strip()
        if f and k == "text": return True
        tk, nk = ckids(t), kids_like(t, n, hid)
        if len(tk) != len(nk): return False
        return all(walk(a, b) for a, b in zip(tk, nk))
    return out if tpl.body is not None and page.body is not None and walk(tpl.body, page.body) else None


def add_pages(site, folder, name, files):
    """Pages of a folder that came in after its collection was made: new items, checked like the first ones."""
    coll = gscms.schema(site)[name]; tf = site / coll["detail"]
    if not tf.exists(): return None, "the design page is missing"
    tpl = BeautifulSoup(tf.read_text(errors="ignore"), "html.parser")
    types = {f["name"]: f.get("type", "text") for f in coll.get("fields", [])}
    its = gscms.items(site, name); have = {i["slug"] for i in its}; added = []
    for f in files:
        if f.stem in have: continue
        text = f.read_text(errors="ignore"); pg = BeautifulSoup(text, "html.parser")
        v = extract(tpl, pg, types, str(f.relative_to(site)), gssizes.media_map(text)[0], links_root=bool(coll.get("_links_root")))
        if v is None: continue
        t = (pg.title.get_text() if pg.title else "").strip(); suf = coll.get("title_suffix") or ""
        if "title" in types and "title" not in v and t: v["title"] = t[:len(t) - len(suf)].strip() if suf and t.endswith(suf) else t
        d_ = pg.find("meta", attrs={"name": "description"})
        if "seo_description" in types and d_ is not None: v["seo_description"] = d_.get("content") or ""
        added.append((f, text, dict(v, slug=f.stem)))
    if not added: return None, "no new pages could be read with the design"
    old = (site / "cms" / ("%s.json" % name)).read_text()
    gscms.save_items(site, name, its + [x[2] for x in added])
    for f, _, _ in added: f.unlink()
    gscms.build(site)
    bad = [x for x in added if not same_page(x[1], x[0].read_text(errors="ignore") if x[0].exists() else "", str(x[0].relative_to(site)))]
    if bad:                                            # those few stay plain pages, the rest are items
        keep = {x[2]["slug"] for x in bad}
        gscms.save_items(site, name, [i for i in json.loads(old)] + [x[2] for x in added if x[2]["slug"] not in keep])
        gscms.build(site)
        for f, t, _ in bad: f.write_text(t)
    return name, None


def _icon_store(pages):
    """Framer keeps the icons a page uses in a hidden <div id="svg-templates">, on some pages only: taken out of every
    page before they are compared, and one store with every page's icons goes into the design."""
    out, seen = None, set()
    for p in pages:
        for st in p.select("#svg-templates"):
            if out is None: out = BeautifulSoup(str(st), "html.parser").find(True); out.clear()
            for c in kids(st) + [x for x in st.find_all(recursive=False) if x.name in ("script", "style")]:
                k = c.get("id") or str(c)
                if k not in seen: seen.add(k); out.append(BeautifulSoup(str(c), "html.parser").find(True))
            st.decompose()
    return out


def same_page(a, b, rel="x.html"):
    """The page the CMS wrote says what the copied page said: same words, same pictures, same links."""
    def sig(t):
        s = BeautifulSoup(t, "html.parser"); b_ = s.body
        if b_ is None: return None
        desktop_only(b_, gssizes.media_map(t)[0])        # screen-size copies count once (the CMS text keeps the desktop one)
        for x in b_.find_all(attrs={"hidden": True}): x.decompose()      # a part this item doesn't have (data-gs-if) shows nothing
        for x in b_.find_all(["script", "style", "template", "noscript"]) + b_.select("#svg-templates"): x.decompose()
        return (re.sub(r"\s+", " ", b_.get_text(" ")).strip(), [_base(i.get("src")) for i in b_.find_all("img")],
                [_where(x.get("href"), rel) for x in b_.find_all("a")])
    return sig(a) == sig(b)


def _rich(html, rel):
    """Rich text as the CMS keeps it: pictures from the site root (the CMS points them at each page's folder)."""
    s = BeautifulSoup(html, "html.parser")
    for im in s.find_all("img"):
        if im.get("src"): im["src"] = gscmsauto._site_path(im["src"], rel)
        _drop_srcset(im)
    return str(s)


def _generated(site):
    try: return json.loads((Path(site) / "cms" / ".generated.json").read_text())
    except Exception: return []


def _label(folder):
    k = folder.rsplit("/", 1)[-1].lower()
    return gsimport.LIST_LABEL.get(k) or k.replace("-", " ").replace("_", " ").capitalize()


def _coll_name(site, folder):
    have = gscms.schema(site)
    for n, c in have.items():
        if c.get("_items_from") == folder: return n
    base = re.sub(r"[^a-z0-9]+", "_", folder.rsplit("/", 1)[-1].lower()).strip("_")[:30] or "items"; n, i = base, 2
    while n in have: n = "%s_%d" % (base, i); i += 1
    return n


def _listing_order(site, folder, slugs):
    """Items in the order the site lists them (its Blog / Services page), so the CMS keeps that order."""
    for cand in (site / (folder + ".html"), site / folder / "index.html", site / "index.html"):
        if not cand.exists(): continue
        s = BeautifulSoup(cand.read_text(errors="ignore"), "html.parser"); out = []
        for a in s.find_all("a", href=True):
            x = item_slug(a["href"], str(cand.relative_to(site)), folder)
            if x and x in slugs and x not in out: out.append(x)
        if len(out) >= 2: return out
    return []


# ---------------- cards that link to the items → lists of the collection ----------------
def cards_in(site, rel, soup, only=None, more=()):
    """Turn card rows on one page (soup, changed in place) into lists of the item collections. → number of lists."""
    sc = gscms.schema(site); n = 0
    colls = [(c["_items_from"], nm) for nm, c in sc.items() if c.get("_items_from")]
    if only: colls = [only]
    for folder, name in colls:
        its = {i["slug"]: i for i in gscms.items(site, name)}
        fields = {f["name"]: f for f in sc[name].get("fields", [])}
        for par, cards, per in card_groups(soup, rel, folder, set(its)):
            old = par.get("data-gs-collection")
            if old and old == name: continue
            if old and not (sc.get(old) or {}).get("_auto_from"): continue       # a list someone made on purpose stays
            sl0 = _slots(cards[0]); plan = []
            sls = [_slots(c) for c in cards]
            if any([t for t, _ in s] != [t for t, _ in sl0] for s in sls): continue
            new_fields = {}
            for j, (t, e) in enumerate(sl0):
                vals = [s[j][1] for s in sls]
                if t == "link":
                    plan.append(("link", None)); continue
                if t == "image":
                    got = [_base(v.get("src")) for v in vals]
                    f = next((fn for fn, fd in fields.items() if fd["type"] == "image" and all(_base(its[s].get(fn)) == g for s, g in zip(per, got))), None)
                else:
                    got = [_norm(v.get_text(" ")) for v in vals]
                    if len(set(got)) == 1 and len(cards) > 1: plan.append((None, None)); continue      # "Read more": the design's
                    f = next((fn for fn, fd in fields.items() if fd["type"] in ("text", "richtext") and all(_norm(its[s].get(fn)) == g for s, g in zip(per, got))), None)
                if f is None:                          # something only the card shows (a short summary): a field of its own
                    f = "card_image" if t == "image" else "summary"; b, k = f, 2
                    while f in fields or f in new_fields: f = "%s_%d" % (b, k); k += 1
                    new_fields[f] = {"name": f, "type": "image" if t == "image" else "text",
                                     "vals": {s: (gscmsauto._site_path(v.get("src", ""), rel) if t == "image" else v.get_text(" ", strip=True)) for s, v in zip(per, vals)}}
                plan.append((f, t))
            if not any(f for f, _ in plan): continue
            # the same row on the other pages (each post shows other posts): their card-only values too
            for sp2, rel2 in more:
                for _, cards2, per2 in card_groups(sp2, rel2, folder, set(its)):
                    if shape(cards2[0][0]) != shape(cards[0][0]): continue
                    for c2, s2 in zip(cards2, per2):
                        sl2 = _slots(c2)
                        if len(sl2) != len(sl0): continue
                        for (f, t), (st, e) in zip(plan, sl2):
                            if f in new_fields and s2 not in new_fields[f]["vals"]:
                                new_fields[f]["vals"][s2] = gscmsauto._site_path(e.get("src", ""), rel2) if t == "image" else e.get_text(" ", strip=True)
            tpls = BeautifulSoup("".join(str(x) for x in cards[0]), "html.parser").find_all(True, recursive=False)
            for tpl in tpls:             # an earlier list's own marks (its "link" field on the whole card emptied it, Koinju)
                for x in [tpl] + tpl.find_all(True):
                    for a_ in ("data-gs-field", "data-gs-link"): x.attrs.pop(a_, None)
            for (f, t), (_, e) in zip(plan, _slots(tpls)):
                if f and t:
                    e["data-gs-field"] = f
                    if t == "image": _drop_srcset(e)
            for (f, t), (st, e) in zip(plan, _slots(tpls)):
                if st == "link": e["data-gs-link"] = ""
            # every link of the card to its own item follows the item (a picture link and a title link …)
            own = [i for i, a in enumerate(x for c in cards[0] for x in _links(c)) if item_slug(a.get("href"), rel, folder) == per[0]]
            for i, a in enumerate(x for c in tpls for x in _links(c)):
                if i in own: a["data-gs-link"] = ""
            for tpl in tpls:
                for x in tpl.find_all(attrs={"data-gs-generated": True}) + [tpl]: x.attrs.pop("data-gs-generated", None)
                for a in ("data-gs-id", "data-gs-sample"): tpl.attrs.pop(a, None)
            for x in par.find_all("template", recursive=False): x.decompose()
            tp = soup.new_tag("template"); tp["data-gs-item"] = ""
            for tpl in tpls: tp.append(tpl)
            cards[0][0].insert_before(tp)
            for c in cards:
                for x in c: x.decompose()
            if old:          # a card of the earlier list whose post has no page here yet (it links to the old site): it stays
                for x in par.find_all(attrs={"data-gs-generated": True}, recursive=False):     # as it is, until that item comes in
                    g_ = str(x.get("data-gs-generated") or "")
                    if not g_.startswith(old + ":"): continue
                    href_ = next((a_.get("href") for a_ in _links(x) if a_.get("href")), "")       # its post's own address
                    m_ = re.search(r"/%s/([a-z0-9]+(?:-[a-z0-9]+)*)(?:\.html?)?/?(?:[?#].*)?$" % re.escape(folder), href_ or "")
                    del x["data-gs-generated"]; x["data-gs-later"] = m_.group(1) if m_ else g_.split(":", 1)[1]
            par["data-gs-collection"] = name
            for a in ("data-gs-sort", "data-gs-filter"): par.attrs.pop(a, None)
            order = [i["slug"] for i in gscms.items(site, name)]
            if only and rel.endswith("/" + TEMPLATE):       # the design's "More posts": the others, as the pages showed them
                par["data-gs-not-current"] = ""; par["data-gs-limit"] = str(len(per))
            elif per != order[:len(per)]:
                par["data-gs-only"] = ",".join(per)          # these items, in this order (a homepage's three picks)
            elif len(per) < len(order): par["data-gs-limit"] = str(len(per))
            if new_fields: _add_fields(site, name, new_fields)
            fields = {f["name"]: f for f in gscms.schema(site)[name].get("fields", [])}
            if old: _drop_unused(site, old, soup)
            n += 1
    return n


def _add_fields(site, name, new):
    f = Path(site) / "cms" / "schema.json"; full = json.loads(f.read_text())
    coll = full["collections"][name]
    for k, v in new.items(): coll["fields"].append({"name": k, "type": v["type"]})
    f.write_text(json.dumps(full, indent=2, ensure_ascii=False))
    its = gscms.items(site, name)
    for it in its:
        for k, v in new.items(): it[k] = v["vals"].get(it["slug"], "")
    gscms.save_items(site, name, its)


def _drop_unused(site, old, soup):
    """An earlier card list's own collection (made before the item pages came in), once nothing shows it."""
    if soup is not None and soup.find(attrs={"data-gs-collection": old}) is not None: return
    for pg in gscms.pages(site):
        if 'data-gs-collection="%s"' % old in pg.read_text(errors="ignore"): return
    f = Path(site) / "cms" / "schema.json"; full = json.loads(f.read_text())
    if full.get("collections", {}).pop(old, None) is not None:
        f.write_text(json.dumps(full, indent=2, ensure_ascii=False))
        (Path(site) / "cms" / ("%s.json" % old)).unlink(missing_ok=True)


def cards(site, rel):
    """One page's card rows into lists, checked with screenshots (put back if the page looks different)."""
    site = Path(site); f = site / rel
    if not any(c.get("_items_from") for c in gscms.schema(site).values()): return {"lists": 0}
    text = f.read_text(errors="ignore"); soup = BeautifulSoup(text, "html.parser")
    cms_dir = site / "cms"; backup = {p: p.read_bytes() for p in cms_dir.glob("*.json")}
    gen_b = (cms_dir / ".generated.json").read_bytes() if (cms_dir / ".generated.json").exists() else None
    n = cards_in(site, rel, soup)
    if not n: return {"lists": 0}
    tmp = f.with_name(".gs-items-" + f.name); sh = gssizes.Shooter()
    try:
        tmp.write_text(text); ws_ = gssizes.widths_of(text); base = {k: sh.shot(tmp, w) for k, w in ws_.items()}
        f.write_text(str(soup)); gscms.build(site); tmp.write_text(f.read_text())
        if same_page(text, f.read_text(errors="ignore"), rel) or all(gssizes.same(base[k], sh.shot(tmp, w)) for k, w in ws_.items()):
            # an earlier card list's own collection that no page shows any more goes (one "Blog posts", not two)
            for nm_, c_ in list(gscms.schema(site).items()):
                if c_.get("_auto_from") and not c_.get("detail"): _drop_unused(site, nm_, None)
            return {"lists": n}
        f.write_text(text)
        for p in cms_dir.glob("*.json"):
            if p not in backup: p.unlink()
        for p, b in backup.items(): p.write_bytes(b)
        if gen_b is not None: (cms_dir / ".generated.json").write_bytes(gen_b)
        gscms.build(site)
        return {"lists": 0, "kept": n}
    finally:
        sh.close(); tmp.unlink(missing_ok=True)


def folders(site):
    """Folders of item pages: the import plan's lists first, then any folder of 2+ pages."""
    site = Path(site); out = []
    try: sc = json.loads((site / ".grayskills" / "import" / "scan.json").read_text())
    except Exception: sc = {}
    for c in sc.get("cms") or []:
        if isinstance(c.get("folder"), str) and (site / c["folder"]).is_dir(): out.append((c["folder"], c.get("label")))
    for d in sorted(x for x in site.rglob("*") if x.is_dir()):
        rel = str(d.relative_to(site))
        if any(p in gscms.SKIP or p.startswith(".") for p in Path(rel).parts) or rel in [o[0] for o in out]: continue
        if rel.split("/")[0] in ("images", "css", "js", "fonts", "parts", "cms", "assets"): continue
        if len([f for f in d.glob("*.html") if not f.name.startswith("_")]) >= MIN_PAGES: out.append((rel, None))
    return out


def items(site):
    site = Path(site); made, kept = {}, {}
    for folder, label in folders(site):
        name, why = build_folder(site, folder, label)
        if name: made[folder] = name
        elif why: kept[folder] = why
    return {"made": made, "kept": kept}


if __name__ == "__main__":
    a = sys.argv[1:]
    if len(a) == 2 and a[0] == "items": print(json.dumps(items(a[1])))
    elif len(a) == 3 and a[0] == "cards": print(json.dumps(cards(a[1], a[2])))
    else: sys.exit(__doc__)
