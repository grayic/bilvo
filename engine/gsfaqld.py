"""FAQ data for search (FAQ block, gsfaq.js, 2026-11-08). When the published site is made (gssettings.publish), every
page with a FAQ that has "Google FAQ data" on (data-ld) gets one FAQPage JSON-LD script in <head>, built from the
questions and answers as they are on the page, so it can never go out of date. Hidden FAQs and hidden items are skipped."""
import json
import re

from bs4 import BeautifulSoup

LD_ID = "gs-faq-ld"


def _txt(el):
    return re.sub(r"\s+", " ", el.get_text(" ", strip=True)).strip()


def faq_ld(page):
    """→ the page with its FAQPage data (unchanged when there is no FAQ with data on, or it already has some)."""
    if "data-gs-faq" not in page or "data-ld" not in page or ('id="%s"' % LD_ID) in page: return page
    if re.search(r'"@type"\s*:\s*"FAQPage"', page): return page            # the site already says it itself
    soup = BeautifulSoup(page, "html.parser")
    qa = []
    for f in soup.select("[data-gs-faq][data-ld]"):
        if f.has_attr("hidden") or f.find_parent(attrs={"hidden": True}): continue
        for d in f.find_all("details", recursive=False):
            if d.has_attr("hidden"): continue
            s = d.find("summary")
            if not s: continue
            q = _txt(s); a = " ".join(_txt(x) for x in d.find_all(recursive=False) if x.name != "summary")
            if q in ("A new question", "A question people ask") or a in ("Write the answer here.", ""): continue   # not filled in yet
            if q and a: qa.append({"@type": "Question", "name": q[:300], "acceptedAnswer": {"@type": "Answer", "text": a[:3000]}})
    if not qa: return page
    data = json.dumps({"@context": "https://schema.org", "@type": "FAQPage", "mainEntity": qa[:60]}, ensure_ascii=False)
    data = data.replace("<", "\\u003c").replace(">", "\\u003e")
    tag = '<script type="application/ld+json" id="%s">%s</script>' % (LD_ID, data)
    import gshtml
    out = gshtml.before_head_end(page, tag + "\n")      # never inside an inline script that mentions </head> (2026-11-15)
    return out if out is not page else tag + page
