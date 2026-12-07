"""A site started from a Bilvo template (2026-10-24): the structure stays exactly as it is; the words, the branding
(colours + fonts, picked for the business: 2026-10-27) and the photos change, and sections the business has nothing for are hidden (not deleted: Visible → Show brings them
back). The AI never reads or writes the page itself — it gets one short list and sends back one set of words.

  python3 /opt/gsws/gstemplate.py slots <site folder>             the list to fill (JSON): sections, text spots, photos
  python3 /opt/gsws/gstemplate.py apply <site folder> <fill.json> put the words / photos / colour in, hide sections
  python3 /opt/gsws/gstemplate.py check <site folder>             what's still the template's own text

fill.json:
  {"texts": {"s21": "New headline", "s22": ["first part", "second part"]},   (a list when the spot has "parts": 2+)
   "hide": ["pricing", "team-2"],                                            (section names from `slots`)
   "photos": {"p1": {"src": "images/clinic-front.webp", "alt": "The clinic's front desk"}},   (files you put in the folder)
   "title": "…", "description": "…",
   "brand": "#0F766E", "dark": "#0B2E2A",          (the brand colour; the other brand-tinted colours follow its hue)
   "fonts": {"heading": "Fraunces", "body": "Inter"},  (Google Fonts names)          (all optional except texts)
   "choices": {"c1": ["Full groom", "Bath and tidy"]}}  (a form dropdown's options, from `slots` "choices"; the
                                                        "Choose…" placeholder stays)
Links to pages the site doesn't have (template sub-pages) are pointed at the page's own matching section by code.

Multi-page templates (template.json "page_files", tools/tplpack.py): every page is filled from the one list. Spot and photo
ids are unique across the template (each slot records its "page"); `hide` takes "<page>:<section>" ("about.html:faq",
a bare name = the home page); "pages": {"about.html": {"title": …, "description": …}}; CMS items (template.json "cms")
are content too: "cms": {"speakers": [{"title": …, "role": …, "photo": {"src": "images/…", "alt": "…"}}, …]} replaces
that collection's items (fields a new item leaves out keep the old item's) and every list and item page is written again.
Links between the template's own pages stay as they are. A header / footer edited on its main page reaches every page.
"""
import json, re, sys, time
from pathlib import Path


def tpl(site):
    f = Path(site) / ".grayskills" / "template.json"
    if not f.exists(): sys.exit("This site wasn't started from a template.")
    return json.loads(f.read_text())


def page_files(info):
    """The template's page files, home first: template.json "page_files", or the home page alone (every older template)."""
    pf = info.get("page_files")
    if not isinstance(pf, list) or not pf: return ["index.html"]
    return [p for p in pf if isinstance(p, str) and _safe_rel(p)]


def is_multi(info): return isinstance(info.get("page_files"), list) and bool(info.get("page_files"))


def page_of(s): return s.get("page") or "index.html"


def _safe_rel(rel):
    rel = str(rel or "")
    return bool(re.fullmatch(r"[\w./-]{1,200}", rel)) and ".." not in rel.split("/") and not rel.startswith("/") and rel.endswith(".html")


def _read(site, rel):
    from bs4 import BeautifulSoup
    f = Path(site) / rel
    return BeautifulSoup(f.read_text(errors="ignore"), "html.parser") if f.is_file() and not f.is_symlink() else None


def _up(rel): return "../" * (len(Path(rel).parts) - 1)


def groups(info):
    """Spots with the same words (a menu shown twice, desktop and phone) are filled once: → {first id: [all ids]}."""
    by, out = {}, {}
    for s in info["slots"]:
        # a new layout's spots (gsshuffle, "own") are never merged with another section's same sample words
        k = (s["text"], s["kind"]) + ((s.get("section"),) if s.get("own") else ()); by.setdefault(k, []).append(s["id"])
    for ids in by.values(): out[ids[0]] = ids
    return out


def slots(site):
    info = tpl(site); g = groups(info); firsts = set(g); multi = is_multi(info)
    secs = {}
    for s in info["slots"]:
        if s["id"] not in firsts: continue
        row = {"id": s["id"], "kind": s["kind"], "words": s["words"], "now": s["text"][:140]}
        if s.get("parts", 1) > 1: row["parts"] = s["parts"]
        secs.setdefault((page_of(s) if multi else "", s["section"] or "page"), []).append(row)
    theme = {}
    try:
        import gstheme
        theme = {k: v for k, v in gstheme.read_theme(site)["vars"].items() if k in ("--gs-brand", "--gs-accent", "--gs-dark", "--gs-bg", "--gs-text", "--gs-font-heading", "--gs-font-body")}
    except Exception: pass
    out = {"template": info["style"] + " · " + info["name"], "meta": info.get("meta"),
           "sections": [dict({"name": k[1], "spots": v}, **({"page": k[0]} if multi else {})) for k, v in secs.items()],
           "photos": [dict({"id": p["id"], "section": p["section"], "shows": p["alt"]}, **({"page": page_of(p)} if multi else {})) for p in info["images"]],
           "colours": theme,
           "choices": choices(site),
           "how": "Write every spot for the customer's business (same kind of text, about the same length: 'words' is the "
                  "template's count). Spots with 'parts' take a list of that many strings (a two-tone headline). List in "
                  "'hide' the sections the business has nothing true to say for (no invented prices, people, reviews, numbers "
                  "or awards). Header and footer are never hidden. 'choices' are form dropdowns: send each one's new options in 'choices' "
                  "when they don't fit the business. Branding: pick 'brand' (and 'dark' when the design has dark "
                  "sections) and 'fonts' {heading, body} (Google Fonts) that fit this business, unless the customer gave theirs."}
    if multi:
        out["pages"] = [dict({"file": p}, **((info.get("page_meta") or {}).get(p) or {})) for p in page_files(info)]
        out["how"] += (" This template has several pages: fill the spots of EVERY page; 'hide' takes \"<page>:<section>\" "
                       "(\"about.html:faq\"); each page's title and description go in \"pages\": {\"about.html\": {\"title\": …, "
                       "\"description\": …}} (the home page's in title / description).")
    cm = cms_slots(site, info)
    if cm:
        out["cms"] = cm
        out["how"] += (" 'cms' lists are content too (speakers, events, posts…): write this business's own items in \"cms\": "
                       "{\"<collection>\": [{\"<field>\": …}, …]} (text fields as text, a photo field as {\"src\": \"images/…\", "
                       "\"alt\": …}; a field left out keeps the old item's) — every list and item page is written from them. Never "
                       "invent real people's names: use roles or clearly sample names when the customer gave none.")
    return out


# ---------- CMS items as content (multi-page templates, tools/tplpack.py)
FILL_TYPES = ("text", "richtext", "image", "date", "link", "number", "select")


def _item_sig(it, fields):
    import hashlib
    return hashlib.sha1(json.dumps([str(it.get(f) or "") for f in fields if f]).encode()).hexdigest()[:16]


def cms_slots(site, info):
    """template.json "cms" → the collections the fill writes: fields and each item's words now (short)."""
    out = []
    try: import gscms
    except Exception: return out
    for c in info.get("cms") or []:
        name = c.get("collection")
        try: its = gscms.items(site, name)
        except Exception: continue
        fields = [f for f in c.get("fields") or [] if f.get("type") in FILL_TYPES]
        if not fields: continue
        rows = []
        for it in its[:30]:
            r = {}
            for f in fields:
                v = it.get(f["name"])
                if v in (None, ""): continue
                r[f["name"]] = (re.sub(r"<[^>]+>", " ", str(v)) if f.get("type") == "richtext" else str(v))[:120]
            rows.append(r)
        out.append({"collection": name, "label": c.get("label") or name, "fields": [{"name": f["name"], "type": f["type"]} for f in fields],
                    "items": rows, "count": len(its), "item_pages": bool(c.get("item_pages")), "required": cms_required(site, info, c)})
    return out


def _cms_fill(site, info, want):
    """fill "cms" → each named collection's items replaced (old item i's fields kept where the new one says nothing), then
    every list and item page written again. → {collection: items written}"""
    import gscms
    done = {}; missing = []; moved = {}
    allowed = {c.get("collection"): c for c in info.get("cms") or []}
    for name, new in (want or {}).items():
        if name not in allowed or not isinstance(new, list): continue
        c = allowed[name]
        ftypes = {f["name"]: f.get("type") for f in c.get("fields") or []}
        old = gscms.items(site, name)
        cap = max(len(old) * 2, 12)
        out = []; used = set(); sc_ = gscms.schema(site)
        for i, it in enumerate([x for x in new if isinstance(x, dict)][:cap]):
            base = {k: v for k, v in (old[i] if i < len(old) else (old[-1] if old else {})).items() if k not in ("_id", "__k")}
            base.pop("slug", None)
            for k, v in it.items():
                if k == "slug": continue                 # addresses always come from the item's own title (never the AI's)
                t_ = ftypes.get(k)
                if t_ is None and not (k.endswith("_alt") and k[:-4] in ftypes): continue
                if t_ == "image":
                    src, alt = (v.get("src"), v.get("alt")) if isinstance(v, dict) else (v, None)
                    src = str(src or "")
                    if re.fullmatch(r"[\w./-]{1,200}", src) and ".." not in src and not src.startswith("/") and (Path(site) / src).is_file():
                        base[k] = src
                        if alt is not None: base[k + "_alt"] = re.sub(r"\s+", " ", str(alt))[:160]
                    elif src: missing.append("%s item %d %s: %s" % (name, i + 1, k, src[:80]))      # said, never silently kept
                    continue
                if isinstance(v, bool) or not isinstance(v, (str, int, float)): continue      # only plain words / numbers
                if isinstance(v, (int, float)): base[k] = v; continue
                base[k] = v.strip()[:200000] if t_ == "richtext" else re.sub(r"[ \t]+", " ", v).strip()[:5000]
            import unicodedata                    # "Inês Costa" → ines-costa (never in-s-costa)
            plain = unicodedata.normalize("NFKD", str(base.get("title") or base.get("name") or "item")).encode("ascii", "ignore").decode()
            s0 = gscms.slugify(plain or "item") or "item"; s_ = s0; k_ = 2
            def _clash(s):                        # taken by another item, or the address of one of the site's own pages
                if s in used: return True
                d_ = gscms.detail_path(sc_[name], dict(base, slug=s)) if sc_.get(name, {}).get("path") else None
                return bool(d_) and not gscms.cms_made(site, d_)
            while _clash(s_): s_ = "%s-%d" % (s0, k_); k_ += 1
            base["slug"] = s_; used.add(s_)
            if i < len(old) and old[i].get("slug"): base["__k"] = old[i]["slug"]      # references to the old item follow (gscms.fix_refs)
            out.append(base)
        if not out: continue
        coll_ = sc_.get(name) or {}
        if coll_.get("path"):                     # old item i's page → new item i's page; a removed item's → the list page
            lp = gscms.list_page(site, name)
            for i, o in enumerate(old):
                oa = gscms.detail_path(coll_, o)
                na = gscms.detail_path(coll_, out[i]) if i < len(out) else lp
                if oa and na and oa != na and gscms.cms_made(site, oa): moved[oa] = na     # a real page at that address keeps its links
        gscms.save_items(site, name, out)
        done[name] = len(out)
    brand = re.split(r"\s+[–—|·-]\s+", str((want or {}).get("__title") or ""))[0].strip()[:60]
    if brand and done:                       # item pages' titles end with the business's name, not the template's
        try:
            sf = Path(site) / "cms" / "schema.json"; S_ = json.loads(sf.read_text())
            hit = False
            for name in done:
                c = (S_.get("collections") or {}).get(name)
                if c and str(c.get("title_suffix") or "").strip(): c["title_suffix"] = " – " + brand; hit = True
                lay = gscms.inside(site, c.get("detail")) if c and c.get("detail") else None
                if lay and lay.is_file():           # a layout titled "{title} – <template's name>": the business's name instead
                    lt = lay.read_text(errors="ignore")
                    lt2 = re.sub(r"(<title[^>]*>\s*\{title\})[^<]*(</title>)", lambda m: m.group(1) + " – " + brand.replace("\\", "") + m.group(2), lt, count=1)
                    if lt2 != lt: lay.write_text(lt2)
            if hit: sf.write_text(json.dumps(S_, indent=2, ensure_ascii=False))
        except Exception as e: print("(CMS page titles: %s)" % repr(e)[:120], file=sys.stderr)
    if moved:                                # hand-made links (menus, footers, buttons, components) follow the items' new pages
        try: _relink(site, info, moved)
        except Exception as e: print("(links to item pages: %s)" % repr(e)[:160], file=sys.stderr)
    if (Path(site) / "cms" / "schema.json").is_file():      # the layouts' own words changed too: every list and item page again
        try: gscms.build(site)
        except Exception as e: print("(CMS pages: %s)" % repr(e)[:160], file=sys.stderr)
    return done, missing


def _relink(site, info, moved):
    """Every <a href> on the template's pages and in parts/ that points at a moved item page (old address → new one; both
    written forms: relative to the page, or from the site root "/…") points at its new page; then the parts build carries
    a changed component to every page. → links changed"""
    import os
    from bs4 import BeautifulSoup
    site = Path(site); n = 0; parts_hit = False
    keys = {Path(k).name for k in moved} | {Path(k).stem for k in moved}
    files = [(rel, rel) for rel in page_files(info)] + [("parts/" + f.name, "index.html") for f in sorted((site / "parts").glob("*.html"))] \
        if (site / "parts").is_dir() else [(rel, rel) for rel in page_files(info)]
    for rel, as_page in files:             # parts are written as if they sat at the site root
        f = site / rel
        if not f.is_file() or f.is_symlink(): continue
        txt = f.read_text(errors="ignore")
        if not any(k in txt for k in keys): continue
        soup = BeautifulSoup(txt, "html.parser"); hit = 0; here = os.path.dirname(as_page)
        for a in soup.find_all("a", href=True):
            h = str(a["href"]).strip()
            if not h or re.match(r"^([a-z][\w+.-]*:|#|//)", h, re.I): continue
            m = re.search(r"[?#]", h); path, rest = (h[:m.start()], h[m.start():]) if m else (h, "")
            root = path.startswith("/")
            key = os.path.normpath(path.lstrip("/") if root else os.path.join(here, path)).replace(os.sep, "/")
            new = moved.get(key) or (moved.get(key + ".html") if not key.endswith(".html") else None)
            if not new: continue
            if not key.endswith(".html") and new.endswith(".html"): new = new[:-5]          # clean addresses stay clean
            new_h = "/" + new if root else os.path.relpath(new, here or ".").replace(os.sep, "/")
            if path.endswith("/") and not new_h.endswith((".html", "/")): new_h += "/"       # a folder-style link keeps its form
            a["href"] = new_h + rest; hit += 1
        if hit:
            f.write_text(str(soup)); n += hit
            if rel.startswith("parts/"): parts_hit = True
    if parts_hit:
        try:
            import gsparts; gsparts.build(site)
        except Exception as e: print("(shared parts after links: %s)" % repr(e)[:160], file=sys.stderr)
    return n


LEGALISH = re.compile(r"(?i)\b(?:legal|privacy|refunds?|terms|polic(?:y|ies)|cookie polic(?:y|ies)|imprint|disclaimers?|gdpr)\b")


def is_legal(name, label=""):
    """A legal-style collection by its whole words; names split on _ and - first ("privacy_policy", "refund-policy")."""
    return any(LEGALISH.search(re.sub(r"[_-]+", " ", str(x or ""))) for x in (name, label))


def cms_required(site, info, c):
    """Does the fill have to rewrite this collection? Not a legal-style one (privacy / refund / terms pages: optional), and
    not one nobody sees: no list of it on a page or in a shared part outside hidden sections (its item pages are reached
    from those lists only)."""
    name = str(c.get("collection") or "")
    legal = c.get("legal") if isinstance(c.get("legal"), bool) else is_legal(name, c.get("label"))
    if legal: return False                     # marked at pack time (tools/tplpack.py), else by whole words
    for rel in page_files(info):
        soup = _read(site, rel)
        if soup is None: continue
        for box in soup.find_all(attrs={"data-gs-collection": name}):
            if not box.has_attr("hidden") and not box.find_parent(attrs={"hidden": True}): return True
    for f in sorted((Path(site) / "parts").glob("*.html")) if (Path(site) / "parts").is_dir() else []:
        if 'data-gs-collection="%s"' % name in f.read_text(errors="ignore"): return True
    return False


def cms_left(site, info):
    """Collections that must be the business's own and still show an item of the template's own (its words unchanged) →
    ["cms:<name>", …]."""
    out = []
    try: import gscms
    except Exception: return out
    for c in info.get("cms") or []:
        sigs = set(c.get("sigs") or []); keys = c.get("sig_fields") or []
        if not sigs or not keys or not cms_required(site, info, c): continue
        try: its = gscms.items(site, c.get("collection"))
        except Exception: continue
        if any(_item_sig(it, keys) in sigs for it in its): out.append("cms:" + str(c.get("collection")))
    return out


SKIP_IN = {"script", "style", "noscript", "template", "svg", "math", "code", "pre", "textarea", "select", "option"}


def _nodes(el):
    """The text pieces of a spot, counted exactly as the template build counted them (never inside SVG / scripts)."""
    from bs4 import NavigableString, Comment
    def inside_skip(x):                 # only the pieces BETWEEN the spot and the text count (2026-11-09: a dropdown's
        for q in x.parents:             # first option is a spot inside <select>; its words were never found, so every
            if q is el or q is None: return False          # fill added them again: "MonthWhat would you like?What would…")
            if getattr(q, "name", None) in SKIP_IN: return True
        return False
    return [x for x in el.descendants if isinstance(x, NavigableString) and not isinstance(x, Comment) and x.strip()
            and not inside_skip(x)]


def _glyph(t): return not re.search(r"[A-Za-z0-9]", t)          # "+", "·", "→": a piece that stays as it is


def _hide(soup, names, page=None):
    """Hidden the editor's way for sections (the `hidden` attribute: Layers' eye and the section bar's Show bring it back).
    page (a multi-page template): "<page>:<name>" hides on that page; a bare name on the home page only."""
    done = []
    for el in soup.find_all(attrs={"data-gs-section": True}):
        n = el["data-gs-section"]
        hit = (n in names) if page is None else (("%s:%s" % (page, n)) in names or (page == "index.html" and n in names))
        if hit and n not in ("header", "footer"):
            el["hidden"] = ""; done.append(n if page in (None, "index.html") else "%s:%s" % (page, n))
    return done


def _fill_el(el, parts):
    """One spot's words in (glyph pieces kept, the spaces around each piece kept). → False when the count of parts differs."""
    nodes = _nodes(el); same = True
    if not nodes: el.append(" ".join(parts)); return True
    words = [n for n in nodes if not _glyph(str(n))]           # glyph pieces (+, ·, →) are never touched
    if len(parts) == len(nodes): pairs = list(zip(nodes, parts))
    elif len(parts) == len(words): pairs = list(zip(words, parts))
    else:                                 # a different count: all the words in the first word piece, the rest kept
        same = False; pairs = [(words[0] if words else nodes[0], " ".join(parts))] + [(n, "") for n in words[1:]]
    for node, p in pairs:                  # the spaces around each piece stay as they were ("for <em>…")
        o = str(node); lead = o[:len(o) - len(o.lstrip())]; trail = o[len(o.rstrip()):]
        node.replace_with(lead + p + trail if p else "")
    # a count-up number animates to its data-count, not to the words written in (2026-11-08: a law site showed
    # the template's £84m after the AI wrote the customer's own figure): the written words win
    for x in [el] + el.find_all(True):
        for a in ("data-count", "data-suffix", "data-prefix", "data-to", "data-target", "data-decimals", "data-countup"):
            if x.has_attr(a): del x[a]
    return same


def apply(site, fill):
    """Words, photos, title and colour in; sections hidden. The page's own markup, scripts and styles stay exactly as they
    are (2nd review: a whole-page clean removed every template's menus and motion) — text goes in as plain text only.
    A multi-page template (page_files): every page the same way, then its shared parts and CMS pages follow."""
    site = Path(site); info = tpl(site); g = groups(info); multi = is_multi(info)
    fill = _clean_fill(fill)                    # every part checked for its type BEFORE anything is written (never half applied)
    pages = page_files(info)
    soups = {rel: _read(site, rel) for rel in pages}
    soups = {k: v for k, v in soups.items() if v is not None}
    where = {s["id"]: page_of(s) for s in info["slots"]}
    texts = fill.get("texts") or {}; filled = 0; odd = []; touched = set()
    for first, ids in g.items():
        v = texts.get(first)
        if v is None: v = next((texts[i] for i in ids if i in texts), None)
        if v is None: continue
        parts = [re.sub(r"\s+", " ", str(x)).strip()[:600] for x in (v if isinstance(v, list) else [v])]
        for sid in ids:
            soup = soups.get(where.get(sid, "index.html"))
            el = soup.find(attrs={"data-gs-slot": sid}) if soup is not None else None
            if not el: continue
            old_ = re.sub(r"\s+", " ", el.get_text(" ", strip=True))
            if not _fill_el(el, parts) and first not in odd: odd.append(first)
            if multi: _contact_link(el, old_, " ".join(parts))
            touched.add(where.get(sid, "index.html"))
        filled += 1
    ipage = {p_["id"]: page_of(p_) for p_ in info["images"]}
    for pid, val in (fill.get("photos") or {}).items():
        rel = ipage.get(pid, "index.html"); soup = soups.get(rel)
        el = soup.find(attrs={"data-gs-img": pid}) if soup is not None else None
        src, alt = (val.get("src"), val.get("alt")) if isinstance(val, dict) else (val, None)
        src = str(src or "")
        if el and re.fullmatch(r"[\w./-]{1,200}", src) and ".." not in src and not src.startswith("/") and (site / src).is_file():
            el["src"] = _up(rel) + src                 # a page in a folder (speakers/x.html) reaches the photo from there
            if alt is not None: el["alt"] = re.sub(r"\s+", " ", str(alt))[:160]
            for a in ("srcset", "sizes"):
                if a in el.attrs: del el[a]
            touched.add(rel)
    metas = {"index.html": {"title": fill.get("title"), "description": fill.get("description")}}
    for rel, m in (fill.get("pages") or {}).items() if multi and isinstance(fill.get("pages"), dict) else []:
        if rel in soups and isinstance(m, dict): metas.setdefault(rel, {}).update({k: m.get(k) for k in ("title", "description") if m.get(k)})
    for rel, m in metas.items():
        soup = soups.get(rel)
        if soup is None: continue
        if m.get("title") and soup.title: soup.title.string = str(m["title"])[:90]; touched.add(rel)
        if m.get("description"):
            mt = soup.find("meta", attrs={"name": "description"})
            if mt: mt["content"] = str(m["description"])[:200]; touched.add(rel)
    names = set(map(str, fill.get("hide") or [])); hidden = []
    for rel, soup in soups.items():
        h = _hide(soup, names, rel if multi else None)
        if h: hidden += h; touched.add(rel)
    ch = _set_choices(soups, fill.get("choices") or {}, touched)
    links = 0
    for rel, soup in soups.items():
        n = fix_links(soup, site, rel)
        if n: links += n; touched.add(rel)
    for rel in (touched if multi else soups):
        (site / rel).write_text(str(soups[rel]))
    parts_ = _parts_follow(site, soups, touched) if multi else []
    cms_, cms_missing = _cms_fill(site, info, dict(fill.get("cms") or {}, __title=str(fill.get("title") or ""))) \
        if multi and (info.get("cms") or (site / "cms" / "schema.json").is_file()) else ({}, [])
    if multi and cms_: links += fix_links_file(site)     # a link the map above couldn't place never stays broken
    # Bilvo's own look: colours and fonts came from gsrestyle (the customer's own ones too) — fill.json never overrides them
    brand = {} if (site / ".grayskills" / "unique.json").exists() else rebrand(site, fill)
    if filled:                       # the builder shows the page from here on, never the template's own words (2026-11-11)
        try: (Path(site) / ".grayskills" / "words-in.json").write_text(json.dumps({"at": time.time(), "filled": filled}))
        except Exception: pass
    out = {"filled": filled, "of": len(g), "hidden": hidden, "left": check(site), "mismatched": odd, "brand": brand, "choices": ch, "links_fixed": links}
    if multi: out.update(pages=sorted(touched), parts=parts_, cms=cms_, cms_photos_missing=cms_missing)
    return out


def _contact_link(el, old, new):
    """A spot that showed the template's email / phone inside its mailto: / tel: link: the link follows the new words."""
    a = el if el.name == "a" else el.find_parent("a")
    if a is None: a = el.find("a")
    if a is None: return
    href = str(a.get("href") or "")
    if href.lower().startswith("mailto:") and re.fullmatch(r"[^@\s]+@[^@\s]+\.\w+", new.strip()) and old.strip().lower() in href.lower():
        a["href"] = "mailto:" + new.strip()
    elif href.lower().startswith("tel:") and re.fullmatch(r"[+\d][\d\s().-]{5,}", new.strip()) and re.sub(r"\D", "", old) and re.sub(r"\D", "", old) in re.sub(r"\D", "", href):
        a["href"] = "tel:" + re.sub(r"[^\d+]", "", new)


def _clean_fill(fill):
    """fill.json as the AI wrote it → the same with each part of the right type (a list where a map belongs is dropped, a
    single hide name becomes a list), so apply never stops half way through writing the pages."""
    f = dict(fill) if isinstance(fill, dict) else {}
    for k in ("texts", "photos", "pages", "choices", "cms", "fonts"):
        if k in f and not isinstance(f[k], dict): f[k] = {}
    h = f.get("hide")
    if isinstance(h, dict): h = [k for k, v in h.items() if v]          # {"faq": true}: the names said yes
    f["hide"] = [h] if isinstance(h, str) else [x for x in h if isinstance(x, (str, int, float))] if isinstance(h, (list, tuple)) else []
    for k in ("title", "description", "brand", "dark"):
        if k in f and not isinstance(f[k], (str, int, float)): f[k] = ""
    return f


def _parts_follow(site, soups, touched):
    """A shared part (header, footer…) filled on the page that holds its main copy becomes the part, and every page gets it
    (the builder's own save, gsparts.adopt) — else the next parts build would put the template's words back."""
    done = []
    try: import gsparts
    except Exception: return done
    for rel in [r for r in soups if r in touched]:
        if not soups[rel].find(attrs={"data-gs-main": True}): continue
        try: done += gsparts.adopt(site, site / rel)
        except Exception as e: print("(shared parts on %s: %s)" % (rel, repr(e)[:160]), file=sys.stderr)
    return sorted(set(done))


# ---------- form dropdowns + links to missing pages (2026-11-09: two builds stalled 10 min because the AI had no tool for these)
def _selects(soup):
    return [x for x in soup.find_all("select") if not x.find_parent("template")]


def _placeholder(o):
    return o.has_attr("disabled") or (o.get("value") is not None and not str(o.get("value")).strip()) or not o.get_text(strip=True)


def _choice_boxes(site, soups=None):
    """[(page, select)] over the template's pages in order (home first: its ids c1… are what they always were)."""
    try: info = tpl(site)
    except SystemExit: info = {}
    out = []
    for rel in page_files(info):
        soup = soups.get(rel) if soups is not None else _read(site, rel)
        if soup is None: continue
        out += [(rel, x) for x in _selects(soup)]
    return out


def choices(site):
    out = []; multi = is_multi(tpl(site))
    for i, (rel, sel) in enumerate(_choice_boxes(site), 1):
        opts = [o.get_text(" ", strip=True) for o in sel.find_all("option") if not _placeholder(o)]
        if opts:
            sec = sel.find_parent(attrs={"data-gs-section": True})
            out.append(dict({"id": "c%d" % i, "section": sec["data-gs-section"] if sec else "page", "now": opts[:20]}, **({"page": rel} if multi else {})))
    return out


def _set_choices(soups, want, touched=None):
    done = 0
    boxes = []
    for rel, soup in soups.items(): boxes += [(rel, x, soup) for x in _selects(soup)]
    for i, (rel, sel, soup) in enumerate(boxes, 1):
        new = want.get("c%d" % i)
        if not isinstance(new, list): continue
        new = [re.sub(r"\s+", " ", str(x)).strip()[:80] for x in new if str(x).strip()][:20]
        if not new: continue
        keep = [o for o in sel.find_all("option") if _placeholder(o)]
        for o in sel.find_all("option"):
            if o not in keep: o.decompose()
        parent = sel
        for t_ in new:
            o = soup.new_tag("option"); o["value"] = t_; o.string = t_; parent.append(o)
        done += 1
        if touched is not None: touched.add(rel)
    return done


LINK_HINTS = [("contact|enquir|inquir|quote|callback|call-back|reach", ("contact", "enquir", "quote", "callback", "form", "get-in-touch")),
              ("book|booking|appointment|reserve|schedule|ticket|donat|apply|join|visit", ("book", "reserv", "appoint", "ticket", "donat", "contact", "form", "cta")),
              ("service|treatment|menu|pricing|price|plan", ("service", "treatment", "menu", "pricing", "price", "plan")),
              ("about|story|team|volunteer|people", ("about", "story", "team", "people")),
              ("faq|help|question", ("faq", "question", "help")),
              ("review|testimonial", ("review", "testimonial")),
              ("work|project|gallery|portfolio|case", ("work", "project", "gallery", "portfolio", "case"))]


def fix_links(soup, site, page="index.html"):
    """A link to a page the site doesn't have (a template's sub-page: service.html, donation.html, about.html#team) goes to
    the page's own matching section ("#contact"), else the top of the page — never left broken. Header/footer too.
    page: where the soup's page sits, so a link from speakers/x.html to ../about.html (or /about) finds a page that exists."""
    site = Path(site); fixed = 0; here = (site / page).parent
    ids = [(x.get("id") or "") for x in soup.find_all(attrs={"id": True}) if not x.find_parent("template")]
    secs = [(x.get("data-gs-section") or "", x.get("id") or "") for x in soup.find_all(attrs={"data-gs-section": True})
            if not x.has_attr("hidden")]
    has_form = any(True for _ in soup.find_all("form"))
    def target(href):
        h = href.lower()
        frag = h.split("#", 1)[1] if "#" in h else ""
        if frag and frag in ids: return "#" + frag
        for pat, words in LINK_HINTS:
            if re.search(pat, h):
                for w in words:
                    for sec, sid in secs:
                        if w in sec.lower() and sid: return "#" + sid
                    for i in ids:
                        if w in i.lower(): return "#" + i
                if has_form and re.search("contact|book|quote|enquir|callback|appoint", h):
                    f = soup.find("form"); fid = f.get("id") or ""
                    if fid: return "#" + fid
                    sec = f.find_parent(attrs={"id": True})
                    if sec: return "#" + sec["id"]
        return "#"
    for a in soup.find_all("a"):
        if a.find_parent("template"): continue
        href = (a.get("href") or "").strip()
        if not href or re.match(r"^(https?:|mailto:|tel:|sms:|#|javascript:|data:|//)", href): continue
        to = href.split("#")[0].split("?")[0]
        if not to: continue
        t = (site / to.lstrip("/")).resolve() if to.startswith("/") else (here / to).resolve()
        if t.exists() or (t / "index.html").exists() or (t.suffix == "" and t.with_name(t.name + ".html").exists()): continue
        a["href"] = target(href); fixed += 1
    return fixed


def fix_links_file(site):
    """For gsshuffle bands: the same link repair on the pages as they are now (new layouts bring their own links); every
    page of a multi-page template."""
    try: pages = page_files(tpl(site))
    except SystemExit: pages = ["index.html"]
    n = 0
    for rel in pages:
        soup = _read(site, rel)
        if soup is None: continue
        k = fix_links(soup, site, rel)
        if k: (Path(site) / rel).write_text(str(soup)); n += k
    return n


# ---------- branding: colours and fonts for THIS business (2026-10-27) ----------
HEX = re.compile(r"#[0-9a-fA-F]{6}")
STATUS = re.compile(r"--(?:[\w-]*-)?(success|warning|danger|error|info|ok|positive|negative)\b")


def _hls(hx):
    import colorsys
    r, g, b = (int(hx[i:i + 2], 16) / 255 for i in (1, 3, 5)); return colorsys.rgb_to_hls(r, g, b)


def _hex(h, l, s):
    import colorsys
    return "#%02x%02x%02x" % tuple(round(max(0, min(1, x)) * 255) for x in colorsys.hls_to_rgb(h % 1, l, s))


def _on(hx):
    r, g, b = (int(hx[i:i + 2], 16) for i in (1, 3, 5))
    return "#111111" if (r * 0.299 + g * 0.587 + b * 0.114) / 255 > 0.6 else "#ffffff"


def _font_ok(name):
    import urllib.parse, urllib.request
    try:
        with urllib.request.urlopen("https://fonts.googleapis.com/css2?family=" + urllib.parse.quote_plus(name), timeout=8) as r: return r.status == 200
    except Exception: return False


def _weights(name):
    """The weights the font really has (one missing weight fails the whole Google Fonts request)."""
    import urllib.parse, urllib.request
    for spec in (":wght@400;500;600;700", ":wght@400;700", ""):
        try:
            with urllib.request.urlopen("https://fonts.googleapis.com/css2?family=" + urllib.parse.quote_plus(name) + spec, timeout=8) as r:
                if r.status == 200: return spec
        except Exception: pass
    return ""


def rebrand(site, fill):
    """The brand colour goes in, and every colour tinted like the old brand (darks, soft fills, hovers) turns to its hue
    with its lightness kept, so text stays as readable as the template made it. Neutrals and status colours (success,
    warning…) stay. Fonts: heading / body swapped for the Google Fonts named; the template's extra fonts follow the one of
    the same kind (serif with the heading's old kind), monospace stays."""
    import gstheme
    site = Path(site); t = gstheme.read_theme(site); v = t["vars"]
    if not v: return {}
    done = {}
    brand, dark = str(fill.get("brand") or ""), str(fill.get("dark") or "")
    old = v.get("--gs-brand", "")
    if HEX.fullmatch(brand) and HEX.fullmatch(old) and brand.lower() != old.lower():
        links = (site / "theme-links.css").read_text() if (site / "theme-links.css").exists() else ""
        status = {m.group(2) for m in re.finditer(r"(--[\w-]+)\s*:\s*var\((--gs-[\w-]+)\)", links) if STATUS.match(m.group(1))}
        oh, _, os_ = _hls(old); nh, _, ns = _hls(brand)
        dh = nh - oh; ratio = ns / os_ if os_ > 0.05 else 1
        for k, val in list(v.items()):
            if k in status or k in ("--gs-brand", "--gs-on-brand", "--gs-bg", "--gs-text") or not HEX.fullmatch(val.strip()): continue
            h, l, s = _hls(val.strip())
            if s < 0.18 or l > 0.9 or l < 0.06 or min(abs(h - oh), 1 - abs(h - oh)) > 0.14: continue   # neutral / near-white page tint / near-black, or another colour of the design
            v[k] = _hex(h + dh, l, min(1, s * ratio))
        v["--gs-brand"] = brand; done["brand"] = brand
    od = v.get("--gs-dark", "")
    if HEX.fullmatch(dark) and HEX.fullmatch(od) and dark.lower() != od.lower():
        # the design's other darks (a second dark band, dark cards) tinted like the old dark follow the new dark's hue
        oh, ol, os_ = _hls(od); nh, nl, ns = _hls(dark)
        neutral = os_ < 0.12                 # a near-black / charcoal design: its other charcoals (hover shades) are the "darks"
        for k, val in list(v.items()):
            if k in ("--gs-dark", "--gs-on-dark", "--gs-text", "--gs-brand") or not HEX.fullmatch(val.strip()): continue
            if str(t["labels"].get(k, "")).startswith("Text"): continue            # dark text stays as readable as designed
            h, l, s = _hls(val.strip())
            if l > 0.32 or l < 0.06: continue
            if s < 0.12:                      # a charcoal (often the dark button's hover shade): tinted with the new dark
                if ns < 0.12: continue
                v[k] = _hex(nh, l, min(ns, 0.45)); continue
            if neutral or min(abs(h - oh), 1 - abs(h - oh)) > 0.1: continue
            v[k] = _hex(nh, max(0, min(1, l + (nl - ol))), min(1, s * ns / os_))
        v["--gs-dark"] = dark; done["dark"] = dark
    if "--gs-brand" in v and HEX.fullmatch(v["--gs-brand"]): v["--gs-on-brand"] = _on(v["--gs-brand"])
    if "--gs-dark" in v and HEX.fullmatch(v["--gs-dark"]) and "--gs-on-dark" in v and HEX.fullmatch(v["--gs-on-dark"]): v["--gs-on-dark"] = _on(v["--gs-dark"])
    fonts = fill.get("fonts") if isinstance(fill.get("fonts"), dict) else {}
    kind = lambda f: "mono" if "monospace" in f else "serif" if re.search(r"(?<!sans-)serif", f) else "sans"
    serif_like = lambda n: bool(re.search(r"(?i)serif|garamond|playfair|lora|fraunces|merriweather|caslon|baskerville|georgia|crimson|cormorant|libre|newsreader|instrument serif|dm serif|spectral|source serif|pt serif|noto serif|bodoni|didot|prata|cardo|gelasio", n)) and not re.search(r"(?i)sans", n)
    google, old_kind = [], {}
    for role in ("heading", "body"):
        name = re.sub(r"\s+", " ", str(fonts.get(role) or "")).strip()
        key = "--gs-font-" + role
        if not re.fullmatch(r"[A-Za-z0-9 ]{2,40}", name) or key not in v or not _font_ok(name): continue
        old_kind[role] = kind(v[key])
        stack = ('Georgia, "Times New Roman", serif' if serif_like(name) else 'system-ui, -apple-system, "Segoe UI", sans-serif')
        v[key] = '"%s", %s' % (name, stack); google.append(name); done[role] = name
    if google:
        for k in [k for k in v if re.fullmatch(r"--gs-font-\d+", k)]:
            kd = kind(v[k])
            if kd == "mono": continue
            role = "heading" if "heading" in done and kd == old_kind.get("heading") and old_kind.get("heading") != old_kind.get("body") else "body" if "body" in done else "heading"
            if role in done: v[k] = v["--gs-font-" + role]
        imports = [i for i in t["imports"] if "&gs-fonts" not in i]
        imports.append("https://fonts.googleapis.com/css2?%s&display=swap&gs-fonts" % "&".join("family=%s%s" % (g.replace(" ", "+"), _weights(g)) for g in dict.fromkeys(google)))
        t["imports"] = imports
    if done: gstheme.write_theme(site, v, t["labels"], t["imports"])
    return done


def check(site):
    """Spots in visible sections that still carry the template's own words (fill them, or hide their section); on a
    multi-page template every page, and "cms:<name>" for a collection still showing the template's own items."""
    site = Path(site); info = tpl(site)
    soups = {}
    left = []
    for s in info["slots"]:
        rel = page_of(s)
        if rel not in soups: soups[rel] = _read(site, rel)
        soup = soups[rel]
        el = soup.find(attrs={"data-gs-slot": s["id"]}) if soup is not None else None
        if not el or el.find_parent(attrs={"hidden": True}) or el.has_attr("hidden"): continue
        if re.sub(r"\s+", " ", el.get_text(" ", strip=True)) == s["text"] and s["words"] >= 2: left.append(s["id"])
    if is_multi(info): left += cms_left(site, info)
    return left


if __name__ == "__main__":
    sys.path.insert(0, str(Path(__file__).parent))
    a = sys.argv[1:]
    if len(a) == 2 and a[0] == "slots": print(json.dumps(slots(a[1]), ensure_ascii=False))
    elif len(a) == 3 and a[0] == "apply":
        r = apply(a[1], json.loads(Path(a[2]).read_text()))
        print("Filled %d of %d text groups; hidden: %s." % (r["filled"], r["of"], ", ".join(r["hidden"]) or "none"))
        if r["brand"]: print("Branding: " + ", ".join("%s %s" % kv for kv in r["brand"].items()))
        if r["mismatched"]: print("These spots got a different number of parts than they have (check them): " + ", ".join(r["mismatched"][:30]))
        if r.get("cms_photos_missing"): print("CMS photos not in the site folder (put the file in the site first, then apply again): " + "; ".join(r["cms_photos_missing"][:20]))
        if r["left"]: print("Still the template's own words (fill them or hide their section): " + ", ".join(r["left"][:60])); sys.exit(1)
    elif len(a) == 2 and a[0] == "check":
        left = check(a[1]); print("All filled." if not left else "Still the template's words: " + ", ".join(left)); sys.exit(1 if left else 0)
    else: sys.exit(__doc__)
