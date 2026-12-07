#!/usr/bin/env python3
"""Senior-designer next steps, by code (2026-11-13: "Let's improve this suggestion system from Senior Designer angle.
Find best and trendy design examples from internet and feed the AI. Make sure it doesn't increase the users AI cost").

Reads one page of a site (no browser, no AI, a few milliseconds) and checks it against library/design-playbook.json — what
2026 conversion and design research says a strong page has (one promise + one main action up top, proof next to it,
booking / hours / tap-to-call for local businesses, the product in action for software, a final call to action, …).
→ the playbook moves that apply, best first. wsd.py gives the AI the top few as a short checklist with each message (it
picks 3 for "What's next?") and shows the top 3 itself when the AI left none.

  python3 /opt/gsws/gsideas.py <site folder> [page.html]     prints the moves as JSON
"""
import json, re, sys
from pathlib import Path

BOOK_NICHE = re.compile(r"(?i)\b(salon|nails?|spa|barber|hair|beauty|lash|brow|massage|clinic|dental|dentist|physio|chiro|therap|yoga|pilates|gym|"
                        r"fitness|tattoo|vet|groom|tutor|lesson|coach(ing)?|appointment)\b")
FOOD = re.compile(r"(?i)\b(restaurant|caf[eé]|bistro|bakery|bar|pizzeria|kitchen|diner|eatery|food truck|brunch|dishes|cuisine)\b")
SAAS = re.compile(r"(?i)\b(software|saas|app|platform|dashboard|api|integrations?|workflow|automate|ai[- ]powered|sign up free|start free trial|free trial)\b")
NONPROFIT = re.compile(r"(?i)\b(donate|donation|charity|nonprofit|non-profit|foundation|volunteer|fundrais)\w*")
LOCAL = re.compile(r"(?i)\b(plumb|electric|roof|clean|landscap|hvac|repair|renovat|builder|contractor|mov(ers|ing)|pest|lawn|painter|"
                   r"handyman|locksmith|garage|auto|law(yer)?|attorney|accountant|realtor|estate agent)\w*")
BTN = re.compile(r"(?i)\b(btn|button|cta)\b|btn-|button-|-btn|-button")


def _soup(html):
    from bs4 import BeautifulSoup
    return BeautifulSoup(html, "html.parser")


def _text(el): return re.sub(r"\s+", " ", el.get_text(" ", strip=True)) if el is not None else ""


def _buttons(el):
    out = []
    for a in el.find_all(["a", "button"]):
        cls = " ".join(a.get("class") or [])
        if a.name == "button" or BTN.search(cls) or a.get("role") == "button":
            t = _text(a)
            if t and len(t) <= 40 and not re.search(r"(?i)menu|close|toggle|prev|next|play", cls): out.append(t)
    return out


def _kinds(sec):
    """What a section is, from its name and words (cheap, good enough for picking advice)."""
    n = (sec.get("data-gs-section") or "").lower(); t = _text(sec).lower(); h = str(sec)[:40000].lower(); k = set()
    if re.search(r"review|testimonial|proof|quote|stories", n) or re.search(r"★|\b\d(\.\d)? ?(out of 5|stars?)\b|testimonial|what (our )?(clients|customers) say", t) or "<blockquote" in h: k.add("proof")
    if re.search(r"logo|clients|partners|trusted", n) or re.search(r"trusted by|as seen in|our clients", t): k.add("logos")
    if re.search(r"faq|question", n) or "<details" in h or re.search(r"frequently asked|questions", t[:200]): k.add("faq")
    if re.search(r"pric|plan|package|offer", n) or re.search(r"(\$|€|£|kr|nok|usd)\s?\d|\d\s?(kr|nok|€)\b|per month|/mo\b|pricing|get a quote", t): k.add("pricing")
    if re.search(r"process|step|how", n) or re.search(r"how it works|step 1|three steps|3 steps", t): k.add("process")
    if re.search(r"about|story|team|founder|coach|studio", n) or re.search(r"our story|about us|meet (the|our)|founded", t): k.add("about")
    if re.search(r"stat|number|result", n) or len(re.findall(r"\b\d[\d,.]*\s?(%|\+|k\b|years?|clients|customers|projects|reviews)", t)) >= 2: k.add("stats")
    if re.search(r"menu", n) or re.search(r"\b(starters?|mains?|desserts?|our menu|vegan|gluten)\b", t): k.add("menu")
    if re.search(r"contact|visit|location|hours", n) or "tel:" in h or re.search(r"opening hours|open (mon|tue|daily)|\b\d{1,2}[:.]\d{2}\s?[-–]\s?\d{1,2}[:.]\d{2}", t): k.add("contact")
    if re.search(r"\b(book|booking|appointment|reserve|reservation|schedule)\b", t): k.add("booking")
    if re.search(r"donat", t): k.add("donate")
    return k


def analyze(site, page="index.html"):
    """→ (moves that apply, best first [{id, label, ask, why}], facts)."""
    site = Path(site); f = (site / page)
    if not f.is_file() or ".." in Path(page).parts: f = site / "index.html"; page = "index.html"
    if not f.is_file(): return [], {}
    soup = _soup(f.read_text(errors="ignore"))
    secs = [s for s in soup.find_all(attrs={"data-gs-section": True})
            if not s.find_parent(attrs={"data-gs-section": True}) and not s.has_attr("hidden") and s.name not in ("header", "nav", "footer")
            and not re.match(r"(?i)^(header|nav|menu|footer)", s.get("data-gs-section") or "")]
    if not secs: return [], {}
    hero, last = secs[0], secs[-1]
    words = _text(soup.body or soup)
    try: brief = json.loads((site / ".grayskills" / "own-brief.json").read_text())
    except Exception: brief = {}
    try: parent = json.loads((site / ".grayskills" / "notes.json").read_text()).get("parent") or ""
    except Exception: parent = ""
    about_text = " ".join([brief.get("brief") or "", parent, (soup.title.string if soup.title and soup.title.string else ""), words[:3000]])
    niche = ("nonprofit" if NONPROFIT.search(about_text) and parent in ("", "non-profit") else
             "food" if parent == "food" or FOOD.search(about_text[:1500]) else
             "booking" if BOOK_NICHE.search(about_text[:1500]) else
             "saas" if parent == "software" or SAAS.search(about_text[:1500]) else
             "local" if parent in ("home-services", "professional-services", "real-estate") or LOCAL.search(about_text[:1500]) else "other")
    kinds = [_kinds(s) for s in secs]; allk = set().union(*kinds)
    h1 = hero.find("h1") or soup.find("h1")
    hero_btns, all_btns = _buttons(hero), _buttons(soup.body or soup)
    hero_html = str(hero)
    pages = [p.name for p in site.glob("*.html") if not p.name.startswith("_")]
    fx = {
        "hero_no_action": not hero_btns,
        "hero_headline_long": bool(h1) and len(_text(h1).split()) > 12,
        "hero_no_visual": not hero.find(["img", "picture", "video", "svg"]) and "url(" not in hero_html,
        "no_proof": not ({"proof", "logos", "stats"} & allk),
        "proof_far": bool({"proof", "logos"} & allk) and min(i for i, k in enumerate(kinds) if {"proof", "logos"} & k) > 2
                     and not re.search(r"★|stars?|rating|reviews", _text(hero), re.I),
        "saas_no_logos": niche == "saas" and "logos" not in allk,
        "saas_no_product": niche == "saas" and not any(re.search(r"(?i)screen|dashboard|app|product|\bui\b|demo", (i.get("alt") or "") + " " + (i.get("src") or ""))
                                                        for i in soup.find_all("img")) and not soup.find(class_=re.compile(r"\bmk\b")),
        "no_pricing": niche in ("saas", "booking", "local") and "pricing" not in allk,
        "no_faq": "faq" not in allk,
        "no_final_cta": len(secs) > 2 and not _buttons(last),
        "service_no_process": niche in ("local", "booking") and "process" not in allk,
        "local_no_contact": niche in ("local", "booking", "food") and "contact" not in allk,
        "booking_missing": niche in ("booking",) and "booking" not in allk and not any(re.search(r"(?i)\bbook|appointment|reserve", b) for b in all_btns),
        "food_no_menu": niche == "food" and "menu" not in allk,
        "nonprofit_no_donate": niche == "nonprofit" and not any(re.search(r"(?i)donat|give", b) for b in all_btns),
        "many_actions": len({b.lower() for b in all_btns if len(b.split()) <= 5}) >= 5,
        "stats_possible": "stats" not in allk and bool({"proof", "about"} & allk),
        "uniform_cards": any(len(g) >= 4 for s in secs for g in _card_groups(s)) and "bento" not in str(soup)[:200000].lower(),
        "no_about": "about" not in allk,
        "long_page": len(secs) >= 7,
        "no_meta_description": not (soup.find("meta", attrs={"name": "description"}) or {}).get("content"),
        "no_service_pages": len(pages) <= 2 and niche in ("local", "booking"),
        "no_about_page": len(pages) <= 3 and not any(re.search(r"about|story|team", p) for p in pages),
    }
    try: book = json.loads((Path(__file__).resolve().parent / "library" / "design-playbook.json").read_text())
    except Exception: return [], fx
    home = page == "index.html" or bool(re.search(r"(?i)(^|/)home", page))
    try:                                                    # the business name: the brief, else the home page's title
        hs = soup if page == "index.html" or not (site / "index.html").is_file() else _soup((site / "index.html").read_text(errors="ignore")[:20000])
        tt = hs.title.string if hs.title and hs.title.string else ""
    except Exception: tt = ""
    name = (brief.get("name") or re.split(r":\s|\s[—|–·-]\s|\s\|\s", tt)[0] or site.name).strip()[:40]
    name = re.sub(r"[^\w &'.,-]+", " ", name, flags=re.UNICODE).strip()[:40] or "this business"   # a title never carries instructions
    if niche == "saas": fx["hero_no_visual"] = False        # software shows the product (product-shot), not a photo
    if not home:                                            # an inner page: only advice that fits any page
        keep = {"hero_headline_long", "no_final_cta", "many_actions", "no_meta_description", "proof_far"}
        if re.search(r"(?i)pric|plan", page): keep |= {"no_faq", "no_proof"}
        if re.search(r"(?i)service|treatment|menu", page): keep |= {"no_proof", "no_pricing", "booking_missing"}
        fx = {k: (v if k in keep else False) for k, v in fx.items()}
    pg = "the home page" if page == "index.html" else page
    out = [{"id": m["id"], "label": m["label"], "ask": m["ask"].replace("{name}", name).replace("{page}", pg), "why": m["why"], "w": m["w"]}
           for m in book.get("moves", []) if fx.get(m["when"])]
    out.sort(key=lambda m: -m["w"])
    for m in out: m.pop("w", None)
    return out, dict(fx, niche=niche, page=page, name=name)


def _card_groups(sec):
    """Rows of look-alike cards (4+ siblings with the same classes, each with its own heading)."""
    groups = []
    for parent in sec.find_all(True):
        kids = [k for k in parent.find_all(recursive=False) if getattr(k, "name", None)]
        if len(kids) < 4: continue
        sig = {" ".join(sorted(k.get("class") or [])) for k in kids}
        if len(sig) == 1 and all(k.find(["h3", "h4"]) for k in kids): groups.append(kids)
    return groups


def checklist(site, page="index.html", n=5):
    """The few lines the AI gets with each message (kept short on purpose: it costs almost nothing)."""
    moves, _ = analyze(site, page)
    if not moves: return ""
    return ("(Senior-designer checklist for this page, from Bilvo's 2026 design playbook — for next.json, pick the 3 that still "
            "apply after your change, best first, in your own words for this business; add your own only if it's better:\n"
            + "\n".join("- %s: %s" % (m["label"], m["ask"]) for m in moves[:n]) + ")\n\n")


def ideas(site, page="index.html", n=3):
    """The builder's own "What's next?" when the AI left none: the top moves, ready to send."""
    moves, _ = analyze(site, page)
    return [{"label": m["label"], "ask": m["ask"]} for m in moves[:n]] or None


if __name__ == "__main__":
    a = sys.argv[1:]
    if not a: sys.exit(__doc__)
    mv, fx = analyze(a[0], a[1] if len(a) > 1 else "index.html")
    print(json.dumps({"facts": fx, "moves": mv}, indent=1, ensure_ascii=False))
