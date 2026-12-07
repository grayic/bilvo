#!/usr/bin/env python3
"""Find a thing on the site and everything that styles it, in ONE step (2026-11-11: "We need to optimize cost and
usage from our Bilvo chat" — a small change took 44 AI steps, most of them grep / sed searches, each re-reading the whole
conversation).

  python3 /opt/gsws/gsfind.py <site folder> "<words on the page | .class | #id | section name>" [page.html]

Prints, for up to 4 matches: the page, its section (data-gs-section), the element's HTML (shortened), and every CSS rule in
the site's own stylesheets, the page's <style> blocks and gs-edits.css that targets its classes or id — with the @media it
sits in, so phone / tablet rules show too. Read-only.
"""
import re, sys
from pathlib import Path

SKIP = {".grayskills", "node_modules", "uploads", "cms", "parts", "motion"}
MAX_MATCHES, MAX_RULES, HTML_CUT = 4, 18, 900


def css_rules(text, where):
    """(media, selector, body, where) for every rule, nested @media/@supports followed."""
    out, stack, i, n = [], [], 0, len(text)
    text = re.sub(r"/\*.*?\*/", "", text, flags=re.S)
    n = len(text); buf = ""
    while i < n:
        c = text[i]
        if c == "{":
            head = buf.strip(); buf = ""
            if head.startswith("@"): stack.append(head)
            else:
                j = text.find("}", i)
                if j < 0: break
                out.append((" ".join(s for s in stack if s.startswith(("@media", "@supports", "@container"))), head, text[i + 1:j].strip(), where))
                i = j + 1; continue
        elif c == "}":
            if stack: stack.pop()
            buf = ""
        else: buf += c
        i += 1
    return out


def site_css(site, page):
    rules = []
    for f in sorted(site.rglob("*.css")):
        rel = f.relative_to(site)
        if any(p in SKIP for p in rel.parts) or f.name in ("theme-links.css",): continue
        try: rules += css_rules(f.read_text(errors="ignore"), str(rel))
        except Exception: pass
    if page is not None:
        for k, m in enumerate(re.finditer(r"<style[^>]*>(.*?)</style>", page.read_text(errors="ignore"), re.S | re.I)):
            rules += css_rules(m.group(1), "%s <style #%d>" % (page.name, k + 1))
    return rules


def part_note(site, part):
    """A shared piece: say so BEFORE the edit (a button's icon reset by its shared style cost a second round)."""
    name = part.get("data-gs-part"); n = 0; pages = 0
    for f in site.rglob("*.html"):
        if any(x in SKIP for x in f.relative_to(site).parts): continue
        c = f.read_text(errors="ignore").count('data-gs-part="%s"' % name)
        if c: n += c; pages += 1
    if name.endswith("button") or part.name in ("a", "button"):
        return ("!! SHARED BUTTON STYLE '%s' (%d buttons): this button's words and link are its own, but its look (icon, colours, "
                "size) comes from parts/%s.html. To change only THIS button's look (e.g. its icon), add data-gs-own to it in the "
                "same edit; to change every button of this style, edit parts/%s.html." % (name, n, name, name))
    if part.has_attr("data-gs-main"):
        return ("!! MAIN COPY of component '%s' (%d copies on %d page(s)): an edit here goes to every copy (each copy keeps its own "
                "words / photos / links). Never add, remove or move layers in the OTHER copies." % (name, n, pages))
    return ("!! COPY of component '%s' (%d copies on %d page(s)): words, photos, links and styles changed here stay on THIS copy only. "
            "To change every copy, edit parts/%s.html (or the copy marked data-gs-main) and run gsparts.py build. Never add, "
            "remove or move layers inside this copy (it would stop following the main)." % (name, n, pages, name))


def find(site, q, only=None):
    from bs4 import BeautifulSoup
    site = Path(site).resolve(); q = q.strip(); hits = []
    if not any(site.glob("*.html")):                       # ~/work holds every site of the customer: never search across them
        subs = sorted(d.name for d in site.iterdir() if d.is_dir() and (d / "index.html").exists()) if site.is_dir() else []
        return ("%s is not one site%s. Give the open site's folder (the request names it), e.g. "
                "python3 /opt/gsws/gsfind.py ~/work/<site> \"%s\"" % (site, (" (it holds: " + ", ".join(subs) + ")") if subs else "", q))
    pages = [site / only] if only else sorted(p for p in site.rglob("*.html") if not any(x in SKIP for x in p.relative_to(site).parts) and not p.name.startswith("_"))
    for pg in pages:
        try: soup = BeautifulSoup(pg.read_text(errors="ignore"), "html.parser")
        except Exception: continue
        if q.startswith((".", "#")):
            try: els = soup.select(q)
            except Exception: els = []
        else:
            els = list(soup.select('[data-gs-section="%s"]' % q.replace('"', ""))) if re.fullmatch(r"[\w-]+", q) else []
            if not els:
                low = q.lower()
                for t in soup.find_all(string=lambda s: s and low in s.lower()):
                    el = t.parent
                    if el and el.name not in ("script", "style", "title"): els.append(el)
        for el in els:
            hits.append((pg, el))
            if len(hits) >= MAX_MATCHES: break
        if len(hits) >= MAX_MATCHES: break
    if not hits: return "Nothing on the site matches %r. Try fewer words, or a class name (.like-this)." % q
    out = []
    for pg, el in hits:
        sec = el if el.has_attr("data-gs-section") else el.find_parent(attrs={"data-gs-section": True})
        chain = [el] + [p for p in el.parents if p.name and p.name not in ("[document]", "html", "body")][:2]
        names = []
        for e in chain:
            names += ["." + c for c in (e.get("class") or []) if not c.startswith(("m-", "is-", "gs-ed"))]
            if e.get("id"): names.append("#" + e["id"])
        names = list(dict.fromkeys(names))[:8]
        html = str(el); html = html if len(html) <= HTML_CUT else html[:HTML_CUT] + " …"
        out.append("== %s · section %s\n%s" % (pg.relative_to(site), sec.get("data-gs-section") if sec else "-", html))
        bad = [n for c, n in (("\xa0", "non-breaking space U+00A0"), ("\u200b", "zero-width space U+200B"), ("\u2009", "thin space U+2009")) if c in str(el)]
        if bad:      # 2026-11-12: an edit failed 4 times on a hidden non-breaking space after "Sort"
            out.append("!! INVISIBLE CHARACTERS in this text: %s. A typed space won't match: edit with python using \\u00a0 etc., "
                       "or replace the whole text between the tags." % ", ".join(bad))
        part = el if el.has_attr("data-gs-part") else el.find_parent(attrs={"data-gs-part": True})
        if part is not None and not part.has_attr("data-gs-own"):      # 2026-11-12: found out only after a first edit
            out.append(part_note(site, part))
        rules = [r for r in site_css(site, pg) if any(re.search(re.escape(nm) + r"(?![\w-])", r[1]) for nm in names)]
        if rules:
            out.append("-- CSS for %s:" % " ".join(names))
            for media, sel, body, where in rules[:MAX_RULES]:
                out.append("%s%s { %s }   [%s]" % ((media + " → ") if media else "", sel, re.sub(r"\s+", " ", body)[:300], where))
            if len(rules) > MAX_RULES: out.append("… %d more rules" % (len(rules) - MAX_RULES))
    return "\n".join(out)


if __name__ == "__main__":
    if len(sys.argv) < 3: sys.exit(__doc__)
    print(find(sys.argv[1], sys.argv[2], sys.argv[3] if len(sys.argv) > 3 else None))
