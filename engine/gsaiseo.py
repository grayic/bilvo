"""Search + AI-assistant data on publish (2026-11-22, the owner: Bilvo's own checker found bilvo.io missing these, and every
customer site was missing them too, because the builder never made them).

On every publish with a known address (the workspace's /__zip with base), in the published copy only:
  1. llms.txt — a plain summary for AI assistants (ChatGPT, Claude, Perplexity): the site's name and description, a link
     with one line for every main page, and for every CMS collection that has item pages, its list page and its items.
     Never when the site keeps its own llms.txt, when the site is out of search, or when AI search is turned off.
     Pages hidden from search, set to noindex, or not filled in yet are left out.
  2. CMS item pages whose collection has article text (a rich-text field) get Article data (BlogPosting for blogs/news)
     in <head>: headline, description, date, picture, address, author/publisher — from the item itself, so it can never
     go out of date. Skipped when the page already says it itself.
  3. The same pages get FAQPage data when the article text has an FAQ part (a heading "FAQ", "Frequently asked
     questions", "Questions and answers"... followed by question headings and their answers), unless the page already has
     FAQPage data (FAQ blocks: gsfaqld).
Nothing here touches the site itself.
  python3 gsaiseo.py <published copy folder> <https://address>     (test)
"""
import json
import re
import sys
from pathlib import Path

from bs4 import BeautifulSoup

sys.path.insert(0, str(Path(__file__).parent))
import gscms  # noqa: E402

LD_ARTICLE = "gs-article-ld"
LD_FAQ = "gs-faq-ld"           # same id as gsfaqld: one FAQPage per page
BLOGGY = re.compile(r"blog|post|news|journal|stor(y|ies)|insight", re.I)
FAQ_HEAD = re.compile(r"^\s*(faqs?|f\.a\.q\.?s?|frequently asked( questions)?|common questions|questions( (and|&) answers)?|q\s*&\s*a|"
                      r"your questions( answered)?|good to know)\b[\s:?.!]*", re.I)
PLACEHOLDER = re.compile(r"^(untitled|new page|page title|lorem ipsum)", re.I)
MAX_PAGES, MAX_ITEMS, MAX_BYTES = 120, 200, 60_000


def _txt(el):
    return re.sub(r"\s+", " ", el.get_text(" ", strip=True)).strip() if el is not None else ""


def _clip(s, n):
    s = re.sub(r"\s+", " ", str(s or "")).strip()
    return s if len(s) <= n else s[:n].rsplit(" ", 1)[0].rstrip(",;:-– ") + "…"


def _md(s):
    """One line of plain text, safe inside markdown link text / after a colon."""
    return re.sub(r"[\[\]\r\n]+", " ", str(s or "")).strip()


def _types(html):
    out = set()
    for m in re.finditer(r"<script[^>]+application/ld\+json[^>]*>(.*?)</script>", html, re.S | re.I):
        for t in re.finditer(r'"@type"\s*:\s*(?:"([^"]+)"|\[([^\]]*)\])', m.group(1)):
            out |= {x.strip(' "') for x in (t.group(1) or t.group(2)).split(",")}
    return out


def _url(base, rel):
    return base + ("/" if rel == "index.html" else "/" + (rel[: -len("index.html")] if rel.endswith("/index.html") else rel))


def _meta(soup, **attrs):
    el = soup.find("meta", attrs=attrs)
    return (el.get("content") or "").strip() if el else ""


def _ld_tag(id_, data):
    s = json.dumps(data, ensure_ascii=False).replace("<", "\\u003c").replace(">", "\\u003e")
    return '<script type="application/ld+json" id="%s">%s</script>' % (id_, s)


def _insert(page, tag):
    import gshtml
    out = gshtml.before_head_end(page, tag + "\n")
    return out if out is not page else tag + page


def _abs(base, rel_page, src):
    if not src: return ""
    if re.match(r"^https?://", src): return src
    if src.startswith(("data:", "#")): return ""
    if src.startswith("/"): return base + src
    import os
    return base + "/" + os.path.normpath(os.path.join(os.path.dirname(rel_page), src)).replace(os.sep, "/").lstrip("./")


# ------------------------------------------------------------------ FAQ inside article text
def faq_from(container):
    """[(question, answer)] from an FAQ part of rich text: the FAQ heading, then each lower heading (or <details>) is a
    question and what follows it, up to the next heading, is its answer."""
    heads = [h for h in container.find_all(re.compile(r"^h[1-6]$")) if FAQ_HEAD.match(_txt(h)) and len(_txt(h)) < 80]
    if not heads: return []
    start = heads[0]; lvl = int(start.name[1]); qa = []
    q, ans = None, []
    for el in start.find_all_next():
        if container not in el.parents: break                   # left the article text
        if el.name != "details" and el.find_parent("details") is not None: continue   # read with its <details>
        if re.fullmatch(r"h[1-6]", el.name or ""):
            l = int(el.name[1])
            if l <= lvl: break                                   # the FAQ part ended
            if q and ans: qa.append((q, " ".join(ans)))
            q, ans = _txt(el), []
            continue
        if el.name == "details":
            s = el.find("summary")
            if s:
                if q and ans: qa.append((q, " ".join(ans)))
                q = None; ans = []
                a = " ".join(_txt(x) for x in el.find_all(recursive=False) if x.name != "summary")
                if _txt(s) and a: qa.append((_txt(s), a))
            continue
        if q and el.name in ("p", "ul", "ol", "blockquote", "table") and not el.find_parent(["p", "ul", "ol", "blockquote", "table"]):
            t = _txt(el)
            if t: ans.append(t)
    if q and ans: qa.append((q, " ".join(ans)))
    return [(q_[:300], a_[:3000]) for q_, a_ in qa if q_ and a_][:60]


# ------------------------------------------------------------------ item pages
def item_data(src, base):
    """{page rel: (collection name, collection, item)} for every CMS item page in the published copy."""
    out = {}
    for name, coll in gscms.schema(src).items():
        if not coll.get("detail") or not coll.get("path"): continue
        for it in gscms.live(src, name) if hasattr(gscms, "live") else gscms.items(src, name):
            d = gscms.detail_path(coll, it)
            if d and (Path(src) / d).is_file(): out[d] = (name, coll, it)
    return out


def article_ld(page, rel, base, name, coll, it, org):
    """→ page with Article (+ FAQPage from its article text) data, or unchanged."""
    fields = [f for f in coll.get("fields", []) if isinstance(f, dict)]
    rich = [f["name"] for f in fields if f.get("type") == "richtext" and f.get("name")]
    if not rich: return page                                     # not an article (a team member, a product card…)
    soup = BeautifulSoup(page, "html.parser")
    have = _types(page)
    canon = soup.find("link", attrs={"rel": "canonical"})
    url = (canon.get("href") if canon and re.match(r"^https?://", canon.get("href") or "") else "") or _url(base, rel)
    out = page
    if not have & {"Article", "BlogPosting", "NewsArticle", "TechArticle"} and ('id="%s"' % LD_ARTICLE) not in page:
        title = gscms.title_of(coll, it) or _txt(soup.find("h1")) or _txt(soup.find("title"))
        desc = _meta(soup, name="description")
        if not desc:
            sf = next((f["name"] for f in fields if f.get("type", "text") == "text" and f.get("name") in ("summary", "excerpt", "description", "intro", "lead", "subtitle")), None)
            desc = str(it.get(sf) or "") if sf else _clip(_txt(soup.find(attrs={"data-gs-field": rich[0]})), 200)
        img = _meta(soup, property="og:image")
        if not img:
            imf = next((f["name"] for f in fields if f.get("type") == "image" and it.get(f.get("name"))), None)
            img = _abs(base, rel, str(it.get(imf) or "")) if imf else ""
        date = next((str(it.get(f["name"]))[:10] for f in fields if f.get("type") == "date" and it.get(f.get("name"))), "")
        upd = str(it.get("updated") or it.get("_updated") or "")[:10]
        author = next((str(it.get(f["name"])) for f in fields if f.get("name") in ("author", "writer", "by") and it.get(f.get("name")) and f.get("type", "text") == "text"), "")
        kind = "BlogPosting" if BLOGGY.search(" ".join([name, coll.get("label") or "", coll.get("path") or ""])) else "Article"
        d = {"@context": "https://schema.org", "@type": kind, "headline": _clip(title, 110), "url": url,
             "mainEntityOfPage": {"@type": "WebPage", "@id": url}}
        if desc: d["description"] = _clip(desc, 300)
        if img: d["image"] = [img]
        if re.fullmatch(r"\d{4}-\d{2}-\d{2}", date):
            d["datePublished"] = date
            d["dateModified"] = upd if re.fullmatch(r"\d{4}-\d{2}-\d{2}", upd) and upd >= date else date
        pub = {"@type": "Organization", "name": org or base.split("//")[-1], "url": base + "/"}
        d["author"] = {"@type": "Person", "name": author} if author else pub
        d["publisher"] = pub
        if title and not PLACEHOLDER.match(title): out = _insert(out, _ld_tag(LD_ARTICLE, d))
    if "FAQPage" not in have and ('id="%s"' % LD_FAQ) not in out:
        box = None
        for r in rich:
            box = soup.find(attrs={"data-gs-field": r})
            if box is not None: break
        qa = faq_from(box) if box is not None else []
        if qa:
            out = _insert(out, _ld_tag(LD_FAQ, {"@context": "https://schema.org", "@type": "FAQPage",
                                                 "mainEntity": [{"@type": "Question", "name": q, "acceptedAnswer": {"@type": "Answer", "text": a}} for q, a in qa]}))
    return out


# ------------------------------------------------------------------ llms.txt
def llms_txt(src, base, items, hidden, org):
    src = Path(src)
    home = src / "index.html"
    hsoup = BeautifulSoup(home.read_text(errors="ignore"), "html.parser") if home.is_file() else None
    desc = (_meta(hsoup, name="description") or _meta(hsoup, property="og:description")) if hsoup else ""
    name = org or (_txt(hsoup.find("title")) if hsoup else "") or base.split("//")[-1]

    def info(f, rel):
        try: t = f.read_text(errors="ignore")
        except OSError: return None
        if re.search(r'<meta[^>]+name=["\']robots["\'][^>]+content=["\'][^"\']*noindex', t, re.I): return None
        s = BeautifulSoup(t[:200_000], "html.parser")
        title = _txt(s.find("title")) or _txt(s.find("h1"))
        if not title or PLACEHOLDER.match(title): return None
        if name and title != name:                               # "Pricing — Bilvo" → "Pricing": the site name is the heading
            title = re.sub(r"\s+[|·–—-]\s+%s\b.*$" % re.escape(name), "", title).strip() or title
        title = re.split(r"\s+[|·–—-]\s+", title)[0] if len(title) > 70 else title
        return _md(_clip(title, 90)), _md(_clip(_meta(s, name="description"), 160))

    main = []
    for f, rel in sorted(((f, str(f.relative_to(src))) for f in gscms.pages(src)), key=lambda x: (x[1] != "index.html", x[1].count("/"), x[1])):
        if rel in items or rel in hidden or rel == "404.html": continue
        i = info(f, rel)
        if i: main.append((rel, i))
    lines = ["# " + _md(name), ""]
    if desc: lines += ["> " + _md(desc), ""]
    lines += ["## Main pages"]
    for rel, (t, d) in main[:MAX_PAGES]:
        lines.append("- [%s](%s)%s" % (t, _url(base, rel), ": " + d if d else ""))
    by = {}
    for rel, (cn, coll, it) in items.items():
        if rel in hidden: continue
        by.setdefault(cn, (coll, []))[1].append((rel, it))
    for cn, (coll, its) in by.items():
        lp = gscms.list_page(src, cn)
        lines += ["", "## " + _md(coll.get("label") or cn)]
        if lp and lp not in hidden: lines.append("All of them: %s" % _url(base, lp))
        fields = [f for f in coll.get("fields", []) if isinstance(f, dict)]
        sf = next((f["name"] for f in fields if f.get("type", "text") == "text" and f.get("name") in ("summary", "excerpt", "description", "intro", "lead", "subtitle", "tagline")), None)
        order = {gscms.detail_path(coll, x): i for i, x in enumerate(gscms.ordered(coll, [x for _, x in its]))}
        for rel, it in sorted(its, key=lambda x: order.get(x[0], 1e9))[:MAX_ITEMS]:
            t = _md(_clip(gscms.title_of(coll, it), 90))
            if not t: continue
            d = _md(_clip(it.get(sf) or "", 160)) if sf else ""
            if not d:
                i = info(Path(src) / rel, rel); d = i[1] if i else ""
            lines.append("- [%s](%s)%s" % (t, _url(base, rel), ": " + d if d else ""))
    out = "\n".join(lines).strip() + "\n"
    return out.encode("utf-8")[:MAX_BYTES].decode("utf-8", "ignore")


def publish(src, settings_site, base):
    """The published copy at src (settings from settings_site), for the address base."""
    src = Path(src); base = base.rstrip("/")
    if not re.match(r"^https://[\w.-]+(/[\w./-]*)?$", base): return {"skipped": "no address"}
    import gssettings
    s = gssettings.load(settings_site or src)
    hidden = gssettings.hidden(settings_site or src)
    try:
        import gssites
        org = gssites.title_of(src) or ""
    except Exception: org = ""
    items = item_data(src, base)
    done = {"articles": 0, "faq": 0, "llms": False}
    for rel, (cn, coll, it) in items.items():
        f = src / rel
        try:
            t = f.read_text(errors="ignore")
            n = article_ld(t, rel, base, cn, coll, it, org)
            if n != t:
                done["articles"] += ('id="%s"' % LD_ARTICLE) in n and ('id="%s"' % LD_ARTICLE) not in t
                done["faq"] += ('id="%s"' % LD_FAQ) in n and ('id="%s"' % LD_FAQ) not in t
                f.write_text(n)
        except Exception as e: print("[aiseo] article", rel, repr(e)[:200], flush=True)
    lf = src / "llms.txt"
    if not lf.exists() and s.get("search", True) and s.get("ai_search", True):
        try: lf.write_text(llms_txt(src, base, items, hidden, org)); done["llms"] = True
        except Exception as e: print("[aiseo] llms", repr(e)[:200], flush=True)
    return done


if __name__ == "__main__":
    if len(sys.argv) < 3: sys.exit(__doc__)
    print(json.dumps(publish(sys.argv[1], None, sys.argv[2])))
