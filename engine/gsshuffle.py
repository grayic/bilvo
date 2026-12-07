"""Section plan for a template site (2026-11-08): before the words go in, the AI plans the page — which sections stay,
in which order, and which ones take another layout from the design's own library (every Bilvo style ships 3+ layouts per
section type) — so two sites from one template differ in shape, not only in fonts and colours. No AI design work: the
layouts are the style's own finished sections; the AI only chooses, then writes the words as for any template.

  python3 /opt/gsws/gsshuffle.py menu  <site>              the sections (job, kind) + the layouts each can take + the rules (JSON)
  python3 /opt/gsws/gsshuffle.py apply <site> <plan.json>  order checked (and fixed), layouts swapped, unused sections hidden
  python3 /opt/gsws/gsshuffle.py bands <site>              colour rule: two sections in a row never share a strong colour
                                                            (dark / brand); same background in a row → the top one's
                                                            bottom padding goes (one gap, not two)

plan.json: {"sections": [{"name": "section-2", "layout": "keep"}, {"name": "section-6", "layout": "variants#steps-b"}, …]}
  in page order, hero first. Sections left out are hidden while building and deleted at the handover. Header and footer are never listed.
"""
import copy, hashlib, json, re, sys, time
import gshtml                                     # the real end of <head> / <body> (2026-11-15)
from pathlib import Path

sys.path.insert(0, str(Path(__file__).parent))
import gslooks as L  # noqa: E402

# what a section is for → the library kinds whose layouts can stand in for it
FAMILY = {
    "services": {"services", "features", "feature", "svc-features", "home-svc", "h-svc", "svc-rows-wrap", "home-features"},
    "features": {"features", "feature", "benefit", "h-ben", "h2-ben", "home-features", "svc-features"},
    "reviews": {"proof", "svcd-testi"}, "about": {"story", "ab", "ab-voice", "home-band"},
    "story": {"story", "ab", "ab-voice", "home-band"}, "guarantee": {"story"}, "process": {"process"}, "schedule": {"process"},
    "pricing": {"price"}, "offer": {"price", "cta"}, "faq": {"faq"}, "cta": {"cta"}, "contact": {"cta"}, "team": {"team"},
    "gallery": {"gallery"}, "work": {"case-list", "home-cases", "gallery", "work"}, "logos": {"logos"},
}
# story order (2026-11-08: "FAQ never comes on top of a Pricing section"): a before b, always
BEFORE = [("services", "pricing"), ("features", "pricing"), ("services", "faq"), ("pricing", "faq"), ("offer", "faq"),
          ("process", "faq"), ("schedule", "faq"), ("schedule", "pricing"), ("reviews", "faq"), ("team", "faq"), ("services", "process"), ("about", "faq"), ("story", "faq")]
FINAL = {"cta", "contact"}                       # the last section before the footer is a call to action when the page has one
NOT_LAST = {"stats", "logos", "faq"}
HARD_ROUNDS = 6                                  # leftovers / sideways scroll / cut-off text: more tries before going on
MAX_ROUNDS = 3                                   # bands / contrast fix rounds before the site goes on as it is
MIN_NEW = 0.4                                     # at least this share of the sections that have other layouts get one
ORDER_NOTE = ("Story order: hero → trust (stats / logos / problems) → services / features → about / story / work → process → "
              "reviews / team → pricing / offer → areas → FAQ → final call to action. Never FAQ above pricing or services; "
              "the last section is a call to action when the page has one; no two sections of the same kind next to each other.")


def gs(site): return Path(site) / ".grayskills"


def notes(site):
    try: return json.loads((gs(site) / "notes.json").read_text())
    except Exception: return {}


def tinfo(site):
    return json.loads((gs(site) / "template.json").read_text())


def library(site):
    """(root, files) of the layouts this site can take: the template's own copy of its style's variants page
    (.grayskills/variants.html, shipped with every template) — else the installed skill's pages."""
    site = Path(site); own = gs(site) / "variants.html"
    if own.is_file(): return site, [own]
    I = tinfo(site); n = str(I.get("skill") or I.get("style") or "").lower()
    for name in (n, n + "-ui"):
        d = L.skill_dir(name)
        if d: return d, None
    return None, None


def lib_versions(site):
    root, files = library(site)
    return root, (L.versions(root, files) if root else [])


def page(site): return L._soup((Path(site) / "index.html").read_text(errors="ignore"))


def top_sections(soup):
    return [s for s in soup.find_all(attrs={"data-gs-section": True}) if not s.find_parent(attrs={"data-gs-section": True})]


def frame(el):
    n = el.get("data-gs-section", "")
    return n in ("header", "footer") or el.name in ("header", "footer", "nav", "a", "span", "button", "dialog") or "sr-only" in (el.get("class") or [])


def kinds(site, soup, vers):
    """section name → (kind, what) from the template's notes; else the library's own matching."""
    nk = {s["name"]: (s.get("kind") or "", s.get("what") or "") for s in notes(site).get("sections", [])}
    out = {}
    for el in top_sections(soup):
        n = el["data-gs-section"]
        if frame(el): continue
        k, w = nk.get(n, ("", ""))
        if not k:
            k = L.kind_of(el, vers) or "section"
            h = el.find(re.compile("^h[1-3]$")); w = h.get_text(" ", strip=True)[:80] if h else ""
        if el.find("h1") or k == "hero": k = "hero"
        out[n] = (k, w)
    return out


def descriptions(site):
    """variants#<id> → what the layout looks like (the variants page's own words)."""
    out = {}
    root, files = library(site)
    f = (files or [Path(root or ".") / "pages" / "variants.html"])[0]
    if f.exists():
        for m in re.finditer(r'<section[^>]*\bid="([^"]+)"[^>]*aria-label="([^"]+)"', f.read_text(errors="ignore")):
            out["variants#" + m.group(1).lower()] = re.sub(r"^[\w-]+ variant:\s*", "", m.group(2))[:90]
        for m in re.finditer(r'<section[^>]*\bid="([^"]+)"[^>]*data-variant="([^"]+)"', f.read_text(errors="ignore")):
            out.setdefault("variants#" + m.group(1).lower(), re.split(r"\s*·\s*", m.group(2), 1)[-1][:90])
    return out


_SHAPE = {}


def shape(v):
    """A layout described from its parts when the library has no words for it: '4 cards · 2 photos · a form'."""
    if v["ref"] in _SHAPE: return _SHAPE[v["ref"]]
    try:
        r = next(iter(L._soup(v["html"]).find_all(True))); sl = L._slots(r)
        bits = []
        it = L._items(r, sl)
        if it: bits.append("%d %s" % (len(it), "rows" if it[0].name in ("li", "tr", "details") else "cards"))
        ph = len(L._photos(r))
        if ph: bits.append("%d photo%s" % (ph, "s" if ph > 1 else ""))
        if r.find("form"): bits.append("a form")
        if r.find("details") or r.find(attrs={"aria-expanded": True}): bits.append("accordion")
        if r.find("blockquote"): bits.append("quote")
        if r.find("table"): bits.append("table")
        d = "%s layout: %s" % (v["kind"], " · ".join(bits) if bits else "text block")
    except Exception: d = "%s layout" % v["kind"]
    _SHAPE[v["ref"]] = d; return d


def options(kind, el, vers, desc):
    fam = FAMILY.get(kind, {kind})
    own = L._skeleton(el); seen, out = set(), []
    for v in vers:
        if v["kind"] in fam and v["skel"] != own and v["skel"] not in seen:
            seen.add(v["skel"])
            out.append({"layout": v["ref"], "looks": desc.get(v["ref"]) or shape(v)})
    return out


def gave(said=None):
    """What the customer's own words hold that some sections can't do without (2026-11-09: both AIs filled price spots
    with "Walk-ins weekdays" and wrote reviews by "Dana K." when the customer gave neither) → {"prices": bool, "reviews": bool}."""
    s = customer_words() if said is None else said
    prices = bool(re.search(r"[£$€₹¥]\s?\d|\d\s?(?:£|€|usd|gbp|eur|dollars?|pounds?|euros?)\b|\b(?:price[sd]?|costs?|fee|rate)\b[^.\n]{0,30}\d", s, re.I))
    reviews = bool(re.search(r"(?i)\b(review|testimonial|our (customers|clients|guests) say|said:|wrote:)|[“\"][^”\"]{25,}[”\"]\s*[—–-]\s*[A-Z]", s))
    return {"prices": prices, "reviews": reviews}


LEAVE_OUT = {"pricing": ("prices", "the customer gave no prices (never invent one)"),
             "reviews": ("reviews", "the customer gave no reviews (never invent a quote or a name)")}
LEAVE_OUT.update({"price": LEAVE_OUT["pricing"], "proof": LEAVE_OUT["reviews"], "testimonials": LEAVE_OUT["reviews"],
                  "testimonial": LEAVE_OUT["reviews"]})


def menu(site):
    soup = page(site); root, vers = lib_versions(site)
    desc = descriptions(site) if root else {}
    K = kinds(site, soup, vers); secs = []; G = gave()
    for el in top_sections(soup):
        n = el["data-gs-section"]
        if n not in K: continue
        k, w = K[n]
        row = {"name": n, "kind": k, "what": w}
        if el.has_attr("hidden"): row["hidden_now"] = True
        if k in LEAVE_OUT and not G[LEAVE_OUT[k][0]]: row["leave_out"] = LEAVE_OUT[k][1]
        opts = [] if k == "hero" else options(k, el, vers, desc)
        if opts: row["other_layouts"] = opts[:6]
        secs.append(row)
    return {"sections": secs, "rules": [ORDER_NOTE,
            "Pick a new layout for at least %d%% of the sections that list other_layouts (the site must be its own), keep the rest; "
            "never the same layout twice; two look-alike sections (e.g. two photo bands) never next to each other." % (MIN_NEW * 100),
            "Leave out sections the business has nothing true for (deleted at the handover: the site stays clean) — always the ones marked leave_out. The hero stays first and keeps its layout.",
            "Write plan.json as {\"sections\": [{\"name\": …, \"layout\": \"keep\" | \"<layout>\"}, …]} in page order, then run apply."]}


# ---------------------------------------------------------------- the button kit (2026-11-09: buttons fixed before building)
def button_kit(site, force=False):
    """The site's ONLY buttons: at most 3 variants (primary / secondary / link) taken from the template's own buttons in its
    sections — their classes, icon markup and so their hover (the Bilvo build's kit, gstplbuild.button_kit). Decided once,
    before any layout is swapped: .grayskills/buttons.json."""
    import gstplbuild as TB
    from bs4 import BeautifulSoup, Comment
    from collections import Counter, OrderedDict
    f = gs(site) / "buttons.json"
    if f.exists() and not force:
        try: return json.loads(f.read_text())
        except Exception: pass
    sp = page(site); seen = OrderedDict(); count = Counter()
    for hero_ok in (False, True):            # the sections' own buttons first; the hero's only when they have no main button
        for el in sp.find_all(["a", "button"]):
            cl = " ".join(el.get("class") or [])
            if not TB.BTN_CLS.search(cl) or TB.BTN_SKIP.search(cl) or el.find_parent(["header", "footer", "nav", "form"]): continue
            if not hero_ok and el.find_parent(attrs={"data-shared-hero": True}): continue
            if hero_ok and not el.find_parent(attrs={"data-shared-hero": True}): continue
            if el.find_parent(attrs={"data-look": True}) or not el.get_text(" ", strip=True): continue
            k = TB._btn_key(el); count[k] += 1; seen.setdefault(k, el)
        if any(btn_kind(" ".join(k[1])) == "primary" for k in count): break
    kit = []
    used = set()
    for want in ("primary", "secondary", "link"):
        ks = [k for k, _ in count.most_common() if btn_kind(" ".join(k[1])) == want and k not in used]
        if not ks: continue
        k = ks[0]; used.add(k)
        el = BeautifulSoup(str(seen[k]), "html.parser").find(["a", "button"])
        for x in [el] + el.find_all(True):
            for at in [a_ for a_ in list(x.attrs) if a_.startswith("data-gs") or a_ == "id"]: del x[at]
        for s_ in [s_ for s_ in el.find_all(string=True) if not isinstance(s_, Comment) and s_.strip()]:
            if not s_.find_parent("svg"): s_.replace_with("{text}")
        if el.name == "a": el["href"] = "{href}"
        kit.append({"variant": want, "class": " ".join([k[0]] + list(k[1])), "html": str(el)})
    f.write_text(json.dumps(kit, indent=1))
    return kit


def btn_kind(classes):
    if re.search(r"--(link|text|plain|arrow-link)|\blink\b|text-link|link-more|more-link", classes): return "link"
    if re.search(r"--(outline|ghost|line|light|soft|glass|white|secondary|quiet|border)", classes): return "secondary"
    return "primary"


def kit_swap(site, root):
    """A swapped-in layout's buttons become the kit's: same job (primary / secondary / link), the site's own look and hover."""
    import gstplbuild as TB
    from bs4 import BeautifulSoup
    kit = {b["variant"]: b for b in button_kit(site)}
    if not kit: return 0
    n = 0
    for el in [e for e in root.find_all(["a", "button"])]:
        cl = " ".join(el.get("class") or [])
        if not TB.BTN_CLS.search(cl) or TB.BTN_SKIP.search(cl) or el.find_parent("form") or not el.get_text(" ", strip=True): continue
        want = btn_kind(cl)
        b = kit.get(want) or (kit.get("secondary") if want == "link" else None) or kit.get("primary") or next(iter(kit.values()))
        new = BeautifulSoup(b["html"].replace("{text}", el.get_text(" ", strip=True)).replace("{href}", el.get("href") or "#"), "html.parser").find(["a", "button"])
        if new is None: continue
        if el.name == "button" and new.name == "a":                 # a real button stays a button (it may open a dialog)
            new.name = "button"; new.attrs.pop("href", None)
            for a_ in ("type", "onclick", "aria-controls", "data-open"):
                if el.get(a_): new[a_] = el[a_]
        el.replace_with(new); n += 1
    return n


# ---------------------------------------------------------------- apply the plan
def fix_order(rows, kind):
    """Moves sections until every BEFORE pair and the final call to action hold. → (rows, moves)"""
    rows = list(rows); moves = []
    present = {kind(r) for r in rows}
    pairs = list(BEFORE) + [(k, "faq") for k in present if k not in FINAL | {"faq", "areas", "blog", "hero"}]
    rows, moves = _pairs(rows, kind, pairs, moves)
    for i in range(1, len(rows)):              # same kind side by side: the second one goes one further down when it can
        if kind(rows[i]) == kind(rows[i - 1]) and i + 1 < len(rows) and kind(rows[i + 1]) != kind(rows[i]) and kind(rows[i + 1]) not in FINAL:
            trial = rows[:]; trial[i], trial[i + 1] = trial[i + 1], trial[i]
            if _pairs(trial, kind, pairs, [])[0] == trial:                 # only when the story order still holds
                rows = trial; moves.append("%s and %s split" % (rows[i + 1], rows[i - 1]))
    return rows, moves


def _pairs(rows, kind, pairs, moves):
    rows = list(rows)
    for _ in range(40):
        changed = False
        for a, b in pairs:
            ia = [i for i, r in enumerate(rows) if kind(r) == a]; ib = [i for i, r in enumerate(rows) if kind(r) == b]
            if ia and ib and min(ib) < max(ia):
                r = rows.pop(min(ib)); j = max(i for i, x in enumerate(rows) if kind(x) == a) + 1
                rows.insert(j, r); moves.append("%s moved below %s" % (r, a)); changed = True
        if rows and kind(rows[0]) != "hero":
            h = [r for r in rows if kind(r) == "hero"]
            if h: rows.remove(h[0]); rows.insert(0, h[0]); moves.append("hero first"); changed = True
        fin = [r for r in rows if kind(r) in FINAL]
        if fin and kind(rows[-1]) not in FINAL:
            r = fin[-1]; rows.remove(r); rows.append(r); moves.append("%s moved to the end (final call to action)" % r); changed = True
        if not changed: break
    return rows, moves


def soup_new(near, text):
    from bs4 import BeautifulSoup
    sp = BeautifulSoup("<span></span>", "html.parser").span; sp.string = text; return sp


SLOT_KIND = {"H": "heading", "T": "text", "Q": "quote", "I": "list item", "L": "label", "E": "label", "A": "link"}


def mark(el, name, info):
    """The new layout's text spots and photos get ids the template fill knows (data-gs-slot / data-gs-img) and go into
    template.json in place of the old section's, with the layout's own words as 'now' (the AI writes over all of them)."""
    info["slots"] = [s for s in info["slots"] if s.get("section") != name]
    info["images"] = [p for p in info["images"] if p.get("section") != name]
    for x in el.find_all(attrs={"data-gs-slot": True}): del x["data-gs-slot"]
    # count-up numbers animate to their data-count, not to the words written in: the template's own sections have none
    for x in [el] + el.find_all(True):
        for a in ("data-count", "data-suffix", "data-prefix", "data-to", "data-target", "data-decimals", "data-countup"):
            if x.has_attr(a): del x[a]
    for x in el.find_all(attrs={"data-gs-img": True}): del x["data-gs-img"]
    used = {s["id"] for s in info["slots"]} | {p["id"] for p in info["images"]}
    sl = L._slots(el); L._eyebrows(sl); k = 0
    for s in sl:
        k += 1; sid = "%s-t%d" % (re.sub(r"[^a-z0-9]+", "", name.lower())[:12], k)
        while sid in used: k += 1; sid = "%s-t%d" % (re.sub(r"[^a-z0-9]+", "", name.lower())[:12], k)
        used.add(sid); s.el["data-gs-slot"] = sid
        nodes = [n for n in L._nodes(s.el) if not L._glyph(str(n))]
        info["slots"].append({"id": sid, "section": name, "kind": "button" if s.el.name == "button" else SLOT_KIND.get(s.kind, "text"),
                              "tag": s.el.name, "words": len(s.text.split()), "text": re.sub(r"\s+", " ", s.el.get_text(" ", strip=True)),
                              "parts": max(1, len(nodes)), "own": True})
    # a form in the new layout: its labels, choices and button are spots too; the demo's sample entries go
    for fm in el.find_all("form"):
        for x in list(fm.find_all(["label", "legend", "option", "button"])):
            if x.find(["input", "select", "textarea", "option"]):
                # a label wrapping its field: only its own words are the spot (never the choices inside it)
                own = [c for c in x.children if isinstance(c, str) and re.search(r"[^\W_]", c)]
                if not own:
                    # the words sit in their own small tag (a screen-reader "Month" / "Group size" kept a restaurant's
                    # words on a bakery's form, 2026-11-09): that tag is the spot
                    sub = next((c for c in x.find_all(["span", "strong", "em", "b", "small"]) if re.search(r"[^\W_]", c.get_text())
                                and not c.find(["input", "select", "textarea", "option"]) and not c.find_parent(["select", "option"])), None)
                    if sub is None: continue
                    x = sub
                else:
                    sp = soup_new(x, own[0].strip()); own[0].replace_with(sp)
                    for c in own[1:]: c.replace_with("")
                    x = sp
            t = re.sub(r"\s+", " ", x.get_text(" ", strip=True))
            if not re.search(r"[^\W_]", t): continue
            k += 1; sid = "%s-t%d" % (re.sub(r"[^a-z0-9]+", "", name.lower())[:12], k)
            while sid in used: k += 1; sid = "%s-t%d" % (re.sub(r"[^a-z0-9]+", "", name.lower())[:12], k)
            used.add(sid); x["data-gs-slot"] = sid
            nodes = [n for n in L._nodes(x) if not L._glyph(str(n))]
            info["slots"].append({"id": sid, "section": name, "kind": "button" if x.name == "button" else "label", "tag": x.name,
                                  "words": len(t.split()), "text": t, "parts": max(1, len(nodes)), "own": True})
        for x in fm.find_all(["input", "textarea"]):
            if x.get("placeholder"): x["placeholder"] = ""
    i = 0
    for im in L._photos(el):
        i += 1; pid = "%s-p%d" % (re.sub(r"[^a-z0-9]+", "", name.lower())[:12], i)
        while pid in used: i += 1; pid = "%s-p%d" % (re.sub(r"[^a-z0-9]+", "", name.lower())[:12], i)
        used.add(pid); im["data-gs-img"] = pid
        info["images"].append({"id": pid, "section": name, "alt": im.get("alt") or "photo", "src": im.get("src") or ""})
    return len(sl)


def apply(site, plan):
    snapshot_words(site)
    site = Path(site); soup = page(site); root, vers = lib_versions(site)
    byref = {v["ref"]: v for v in vers}
    K = kinds(site, soup, vers)
    els = {el["data-gs-section"]: el for el in top_sections(soup)}
    problems, moves = [], []
    rows, left_out, G = [], [], gave()
    for r in plan.get("sections", []):
        if not isinstance(r, dict): continue
        if r.get("name") not in K: problems.append("%s: no such section on this page (use the names `menu` lists)" % r.get("name")); continue
        if any(x["name"] == r["name"] for x in rows): problems.append("%s is listed twice — kept once" % r["name"]); continue
        lo = LEAVE_OUT.get(K[r["name"]][0])
        if lo and not G[lo[0]]: left_out.append("%s left out: %s" % (r["name"], lo[1])); continue
        rows.append(r)
    want = {r["name"]: str(r.get("layout") or "keep") for r in rows}
    order = [r["name"] for r in rows]
    hero = [n for n, (k, _) in K.items() if k == "hero"]
    for h in hero:
        if h not in order: order.insert(0, h)
        want[h] = "keep"
    order, moves = fix_order(order, lambda n: K[n][0])
    # layouts: known, of the right kind, never twice
    desc_used = set(); can = 0
    for n in order:
        el = els[n]; cur = el.get("data-look")
        opts = {o["layout"] for o in options(K[n][0], el, vers, {})} if K[n][0] != "hero" else set()
        if cur: opts.add(cur)
        if opts: can += 1
        ref = want.get(n, "keep")
        if ref == cur: want[n] = ref = "keep"              # already that layout (a second apply): nothing to do
        if ref == "keep":
            if cur and cur in byref: desc_used.add(byref[cur]["skel"])
            continue
        if ref not in byref or ref not in opts: problems.append("%s: %s isn't one of its layouts — kept as it is" % (n, ref)); want[n] = "keep"; continue
        if byref[ref]["skel"] in desc_used: problems.append("%s: %s is already used on this page — kept as it is" % (n, ref)); want[n] = "keep"; continue
        desc_used.add(byref[ref]["skel"])
    try: before = json.loads((gs(site) / "shuffle.json").read_text()).get("spacing")
    except Exception: before = None
    if not before:
        try: before = {str(w): render(site / "index.html", SPACE_JS, w) for w, _ in WIDTHS}
        except Exception as e: before = {}; problems.append("couldn't measure the sections' spacing (%s)" % str(e)[:80])
    button_kit(site)                         # decided from the template's own buttons before any layout comes in
    info = tinfo(site); swapped = []
    for n in order:
        ref = want.get(n, "keep")
        if ref == "keep": continue
        v = byref[ref]; old = els[n]
        html = L.localize(v["html"], root, v["page"], site, "index.html")
        L.add_css(site, v["ref"], L.css_for(root, v, site))
        new_el = next(iter(L._soup(html).find_all(True)))
        new_el["data-gs-section"] = n; new_el["data-look"] = v["ref"]
        if new_el.has_attr("hidden"): del new_el["hidden"]
        # the old section's anchor (menu links like #pricing) and builder marks stay; the layout's own ids never clash
        page_ids = {x.get("id") for x in soup.find_all(attrs={"id": True})} - {x.get("id") for x in [old] + old.find_all(attrs={"id": True})}
        for x in new_el.find_all(attrs={"id": True}):
            if x["id"] in page_ids: del x["id"]
        if old.get("id"): new_el["id"] = old["id"]
        elif new_el.has_attr("id") and new_el["id"] in page_ids: del new_el["id"]
        for a, v_ in old.attrs.items():
            if a.startswith("data-gs-") and a not in ("data-gs-section", "data-gs-slot", "data-gs-img") and not new_el.has_attr(a): new_el[a] = v_
        kit_swap(site, new_el)
        spots = mark(new_el, n, info)
        f = L.looks_file(site, "index.html", n); d = L._load(f); L.record(d, str(old))     # the template's own layout stays one click away
        d["items"].append({"ref": v["ref"], "label": v["label"], "html": str(new_el), "at": time.time()})
        d["seen"].append(v["ref"]); d["current"] = v["ref"]; d["kind"] = K[n][0]; d["skill"] = str(tinfo(site).get("skill") or root.name); L._save(f, d)
        old.replace_with(new_el); els[n] = new_el; swapped.append({"section": n, "layout": ref, "spots": spots})
    # order: the planned sections take the planned sections' places among their siblings; the rest are hidden
    planned = [els[n] for n in order]
    slots_ = [el for el in top_sections(soup) if el.get("data-gs-section") in set(order)]
    parent_ok = len({id(e.parent) for e in slots_}) == 1
    if parent_ok:
        anchors = [copy.copy(soup.new_tag("i")) for _ in slots_]
        for a, el in zip(anchors, slots_): el.replace_with(a)
        for a, el in zip(anchors, planned): a.replace_with(el)
    else: pass                     # 2026-11-13: a note, never a problem (it stopped gsown layout for good on templates like tervo-lumen)
    hidden = []
    for n, el in els.items():
        if frame(el) or n not in K: continue
        if n in order:
            if el.has_attr("hidden") and n in want: del el["hidden"]
        elif not el.has_attr("hidden"): el["hidden"] = ""; hidden.append(n)
    t = str(soup)
    if swapped and "gs-looks.css" not in t:
        t2 = re.sub(r'(<link[^>]+href="theme-links\.css"[^>]*>)', r'<link rel="stylesheet" href="assets/gs-looks.css">\n\1', t, count=1)
        t = t2 if t2 != t else gshtml.before_head_end(t, '<link rel="stylesheet" href="assets/gs-looks.css">\n')
    (site / "index.html").write_text(t)
    (gs(site) / "template.json").write_text(json.dumps(info, ensure_ascii=False))
    if order and K[order[-1]][0] in NOT_LAST:
        problems.append("the page ends with %s (%s): end with a call to action — add one of the page's cta / contact sections last" % (order[-1], K[order[-1]][0]))
    new = sum(1 for n in order if els[n].has_attr("data-look"))
    share = new / can if can else 1
    if can and share < MIN_NEW: problems.append("only %d of %d sections have a new layout: pick at least %d%% (run apply again with more)" % (new, can, MIN_NEW * 100))
    out = {"order": order, "swapped": swapped, "hidden": hidden, "moved": moves, "problems": problems, "left_out": left_out, "new_share": round(share, 2)}
    if not parent_ok: out["note"] = "sections sit in different containers: order kept as the template has it"
    looked = [n for n, el in els.items() if el.has_attr("data-look")]
    inner = {}
    if looked:
        try: inner = {str(w): render(site / "index.html", INNER_JS + "(%s)" % json.dumps(looked), w) for w, _ in WIDTHS}
        except Exception as e: problems.append("couldn't measure the new layouts' own spacing (%s)" % str(e)[:80])
        if any(v is None for v in inner.values()): problems.append("the new layouts' own spacing couldn't be measured (run apply again)")
    keep_spacing(site, looked, before, inner)
    if swapped and "gs-style.css" not in (site / "index.html").read_text(errors="ignore"):
        x = (site / "index.html").read_text(errors="ignore")
        (site / "index.html").write_text(gshtml.before_head_end(x, '<link rel="stylesheet" href="gs-style.css">\n'))
    (gs(site) / "shuffle.json").write_text(json.dumps(dict(out, plan=plan, at=time.time(), spacing=before, bands_runs=0), indent=1))
    return out


# ---------------------------------------------------------------- the colour rule between sections
BANDS_JS = r"""(()=>{
const rgb=s=>{const m=(s||'').match(/rgba?\(([\d.]+),\s*([\d.]+),\s*([\d.]+)(?:,\s*([\d.]+))?/);return m?[+m[1],+m[2],+m[3],m[4]===undefined?1:+m[4]]:null};
const W=innerWidth, out=[];
const pageBg=(()=>{for(const e of [document.body,document.documentElement]){const c=rgb(getComputedStyle(e).backgroundColor);if(c&&c[3]>0.5)return c}return [255,255,255,1]})();
const secs=[...document.querySelectorAll('[data-gs-section]')].filter(s=>!s.parentElement.closest('[data-gs-section]'));
for(const s of secs){const n=s.getAttribute('data-gs-section');const cs=getComputedStyle(s);const r=s.getBoundingClientRect();
 if(n==='header'||cs.display==='none'||s.hidden||r.height<8)continue;
 if(/^(A|NAV|HEADER|DIALOG|SPAN|BUTTON)$/.test(s.tagName))continue;
 let bg=null, photo=false, bx=null;
 // the band colour: the section's own, else a box inside covering most of it (an inset band, a big dark card)
 const own=rgb(cs.backgroundColor);
 if(cs.backgroundImage&&cs.backgroundImage!=='none'&&!/gradient/.test(cs.backgroundImage))photo=true;
 else if(own&&own[3]>0.6){bg=own;bx=s}
 else{let best=null,area=r.width*r.height;
  for(const e of s.querySelectorAll('*')){const c=getComputedStyle(e),b=e.getBoundingClientRect();
   if(b.width<W*0.7||b.width*b.height<area*0.6)continue;
   if(c.backgroundImage&&c.backgroundImage!=='none'&&!/gradient/.test(c.backgroundImage)){photo=true;break}
   if(/^(IMG|VIDEO|PICTURE)$/.test(e.tagName)){photo=true;break}
   const k=rgb(c.backgroundColor);if(k&&k[3]>0.6){best=k;bx=e;break}}
  bg=best}
 // the box holding the bottom gap: down the last-child chain while it reaches the bottom
 let pad=[], e=s, path='';
 for(let d=0;d<4&&e;d++){const c=getComputedStyle(e);const b=e.getBoundingClientRect();
   if(Math.abs(b.bottom-r.bottom)>2)break;
   const p=parseFloat(c.paddingBottom)||0; if(p>0)pad.push([d,p,path]);
   const kids=[...e.children].filter(k=>{const kc=getComputedStyle(k);return kc.display!=='none'&&kc.position!=='absolute'&&kc.position!=='fixed'});
   const nx=kids[kids.length-1]; if(!nx)break;
   path+=' > :nth-child('+([...e.children].indexOf(nx)+1)+')'; e=nx;}
 const br=bx?bx.getBoundingClientRect():null;
 const inset=!!br&&br.left>4&&br.right<W-4;     // a panel set in from both screen edges (Tervo's cream panels): its own box, never joined
 out.push({n,inset,bg:bg||pageBg,own:!!bg&&!(Math.abs(bg[0]-pageBg[0])<=6&&Math.abs(bg[1]-pageBg[1])<=6&&Math.abs(bg[2]-pageBg[2])<=6),photo,pad,top:Math.round(r.top+scrollY),h:Math.round(r.height)})}
return JSON.stringify({page:pageBg,secs:out})})()"""


def _lum(c):
    def ch(x):
        x /= 255; return x / 12.92 if x <= 0.03928 else ((x + 0.055) / 1.055) ** 2.4
    return 0.2126 * ch(c[0]) + 0.7152 * ch(c[1]) + 0.0722 * ch(c[2])


def _sat(c):
    import colorsys
    return colorsys.rgb_to_hls(*(x / 255 for x in c[:3]))[2]


def strong(c):
    """A colour that reads as its own band: dark, or clearly coloured (not the page ground or a pale tint of it)."""
    l = _lum(c); return l < 0.18 or (_sat(c) > 0.35 and l < 0.6)


def same(a, b): return max(abs(a[i] - b[i]) for i in range(3)) <= 10


def render(file, js, width=1440, tall=False):
    """Open a local page headless at this width and run js (which returns a JSON string) → the parsed value."""
    import gsimport
    b = _browser(); t = None
    try:
        t = b.call("Target.createTarget", {"url": "about:blank"})["result"]["targetId"]
        sid = b.call("Target.attachToTarget", {"targetId": t, "flatten": True})["result"]["sessionId"]
        b.call("Page.enable", sid=sid)
        b.call("Emulation.setDeviceMetricsOverride", {"width": width, "height": 1000, "deviceScaleFactor": 1, "mobile": width < 600}, sid=sid)
        b.call("Page.navigate", {"url": Path(file).resolve().as_uri() + "?static"}, sid=sid)
        for _ in range(60):
            time.sleep(0.25)
            if gsimport._val(b.call("Runtime.evaluate", {"expression": "document.readyState", "returnByValue": True}, sid=sid)) == "complete": break
        # fonts and photos in before anything is measured (2026-11-12: line counts and gaps are wrong on fallback fonts)
        for _ in range(16):
            if gsimport._val(b.call("Runtime.evaluate", {"expression": "document.fonts.status==='loaded'&&[...document.images].every(i=>i.complete)", "returnByValue": True}, sid=sid)): break
            time.sleep(0.25)
        # what the builder adds to every page (wsd HIDE_TAG): hidden sections stay hidden even when the site's CSS gives a display
        b.call("Runtime.evaluate", {"expression": "(()=>{const s=document.createElement('style');s.textContent='[hidden]:not([hidden=\\'until-found\\']){display:none!important}';document.head.appendChild(s)})()"}, sid=sid)
        time.sleep(0.8)
        if tall:      # the whole page inside the window, so elementFromPoint sees every part of it
            h = gsimport._val(b.call("Runtime.evaluate", {"expression": "document.documentElement.scrollHeight", "returnByValue": True}, sid=sid)) or 1000
            b.call("Emulation.setDeviceMetricsOverride", {"width": width, "height": int(min(max(h, 1000), 16000)), "deviceScaleFactor": 1, "mobile": width < 600}, sid=sid)
            time.sleep(0.6)
        return json.loads(gsimport._val(b.call("Runtime.evaluate", {"expression": js, "returnByValue": True}, sid=sid, timeout=60)) or "null")
    except Exception:
        _browser(reset=True); raise
    finally:
        if t and _BR:
            try: b.call("Target.closeTarget", {"targetId": t})
            except Exception: pass


_BR = []


def _browser(reset=False):
    """One headless Chrome for the whole run (2026-11-09: a new Chrome per measurement made bands take ~40 s, and the AI
    pays for every check-in while it waits). Each measurement gets its own tab; the browser closes when the run ends."""
    import gsimport, atexit
    if reset:
        while _BR:
            g, b = _BR.pop()
            try: b.close()
            except Exception: pass
            try: g.close()
            except Exception: pass
        return None
    if not _BR:
        g = gsimport.Guard(); b = gsimport.Cdp(g, size="1440,1000"); _BR.append((g, b))
        if not getattr(_browser, "hooked", False): atexit.register(_browser, True); _browser.hooked = True
    return _BR[0][1]


# each top-level section's outer spacing (what the template gives it: margin / padding top and bottom)
SPACE_JS = r"""JSON.stringify(Object.fromEntries([...document.querySelectorAll('[data-gs-section]')].filter(s=>!s.parentElement.closest('[data-gs-section]')).map(s=>{const c=getComputedStyle(s);return [s.getAttribute('data-gs-section'),[c.marginTop,c.marginBottom,c.paddingTop,c.paddingBottom]]}).concat([['__tokens',Object.fromEntries(['--section','--section-y','--space-section','--section-pad'].map(k=>[k,getComputedStyle(document.documentElement).getPropertyValue(k).trim()]).filter(x=>x[1]))]])))"""
WIDTHS = ((1440, "(min-width: 1024px)"), (900, "(min-width: 641px) and (max-width: 1023px)"), (390, "(max-width: 640px)"))
GAP_KEEP = ("/* gs-keep-gap: a new layout keeps the spacing of the section it replaced */", "/* end gs-keep-gap */")


def space_tokens(site):
    """'24px' → 'var(--gs-space-7)' from the site's gs-tokens.css (spacing written as the site's own tokens)."""
    out = {}
    try:
        for k, v in re.findall(r"(--gs-space-\d+)\s*:\s*([^;]+);", (Path(site) / "gs-tokens.css").read_text()):
            v = v.strip()
            m = re.fullmatch(r"([\d.]+)(px|rem)", v)
            if m: out.setdefault("%gpx" % (float(m.group(1)) * (16 if m.group(2) == "rem" else 1)), "var(%s)" % k)
    except Exception: pass
    return out


# space a swapped layout already carries INSIDE it at its top / bottom edge (its own section padding from the design's page):
# the outer section only adds what's missing, never the same gap twice (2026-11-09: "double spacing")
INNER_JS = r"""((names)=>{const out={};
const edge=(s,top)=>{let sum=0,e=s;for(let d=0;d<5;d++){const kids=[...e.children].filter(k=>{const c=getComputedStyle(k);return c.display!=='none'&&c.position!=='absolute'&&c.position!=='fixed'&&k.getBoundingClientRect().height>0});
  const k=top?kids[0]:kids[kids.length-1];if(!k)break;const c=getComputedStyle(k);
  // a visible box (card, band, bordered panel): its padding is inside the box, not empty space — stop here
  const bg=c.backgroundColor,vis=(bg&&!/rgba\(0, 0, 0, 0\)|transparent/.test(bg))||(c.backgroundImage&&c.backgroundImage!=='none')||parseFloat(c.borderTopWidth)>0||parseFloat(c.borderBottomWidth)>0||(c.boxShadow&&c.boxShadow!=='none');
  // a narrower card's padding is inside the card; a full-width band's padding IS the section spacing (counts)
  if(k.getBoundingClientRect().width<s.getBoundingClientRect().width*0.75){     /* a column or card: what's inside it isn't section spacing */sum+=top?(parseFloat(c.marginTop)||0):(parseFloat(c.marginBottom)||0);break}
  sum+=top?(parseFloat(c.paddingTop)||0)+(parseFloat(c.marginTop)||0):(parseFloat(c.paddingBottom)||0)+(parseFloat(c.marginBottom)||0);e=k}return Math.round(sum)};
for(const n of names){const s=document.querySelector('[data-gs-section="'+n+'"]');if(s)out[n]=[edge(s,true),edge(s,false)]}
return JSON.stringify(out)})"""


def keep_spacing(site, names, before, inner=None):
    """Rules giving the swapped sections the outer spacing the template's own section had, per screen width."""
    out = []
    for (w, q) in WIDTHS:
        b = before.get(str(w)) or {}
        rules = []
        for n in names:
            v = b.get(n)
            tok = dict(space_tokens(site))
            for k, tv in (b.get("__tokens") or {}).items():
                try: tok.setdefault("%gpx" % float(re.sub(r"px$", "", tv)), "var(%s)" % k)      # the template's own token
                except ValueError: pass
            if v and inner:
                ins = (inner.get(str(w)) or {}).get(n)
                if ins:                                  # padding-top / -bottom = the original's minus what the layout has inside
                    def less(x, minus):
                        try: return "%gpx" % max(0.0, float(str(x).replace("px", "")) - minus)
                        except ValueError: return x
                    v = [v[0], v[1], less(v[2], ins[0]), less(v[3], ins[1])]
            if v: v = [tok.get(x, x) for x in v]
            if v: rules.append(':root body [data-gs-section="%s"]{margin-top:%s;margin-bottom:%s;padding-top:%s;padding-bottom:%s}' % (n, *v))
        if rules: out.append("@media %s{\n%s\n}" % (q, "\n".join(rules)))
    f = Path(site) / "gs-style.css"; t = f.read_text() if f.exists() else ""
    t = re.sub(re.escape(GAP_KEEP[0]) + r".*?" + re.escape(GAP_KEEP[1]) + r"\n?", "", t, flags=re.S)
    if out: t = t.rstrip() + "\n" + GAP_KEEP[0] + "\n" + "\n".join(out) + "\n" + GAP_KEEP[1] + "\n"
    f.write_text(t)


def measure(site, width=1440):
    import gsimport
    g = gsimport.Guard(); b = gsimport.Cdp(g, size="%d,1000" % width)
    try:
        t = b.call("Target.createTarget", {"url": "about:blank"})["result"]["targetId"]
        sid = b.call("Target.attachToTarget", {"targetId": t, "flatten": True})["result"]["sessionId"]
        b.call("Page.enable", sid=sid)
        b.call("Emulation.setDeviceMetricsOverride", {"width": width, "height": 1000, "deviceScaleFactor": 1, "mobile": width < 600}, sid=sid)
        b.call("Page.navigate", {"url": (Path(site) / "index.html").resolve().as_uri() + "?static"}, sid=sid)
        for _ in range(60):
            time.sleep(0.25)
            if gsimport._val(b.call("Runtime.evaluate", {"expression": "document.readyState", "returnByValue": True}, sid=sid)) == "complete": break
        time.sleep(0.8)
        return json.loads(gsimport._val(b.call("Runtime.evaluate", {"expression": BANDS_JS, "returnByValue": True}, sid=sid, timeout=60)) or "{}")
    finally:
        b.close(); g.close()


# words too long for a phone: a text spot sticking out past the screen edge (not inside a box that clips it)
OVERFLOW_JS = r"""(()=>{const W=document.documentElement.clientWidth,out=[];
const clipped=e=>{for(let p=e.parentElement;p&&p!==document.body;p=p.parentElement){const c=getComputedStyle(p);if(c.overflowX!=='visible'||c.overflow!=='visible')return true}return false};
for(const e of document.querySelectorAll('[data-gs-slot]')){const r=e.getBoundingClientRect();if(!r.width||e.closest('[hidden]'))continue;
 const s=e.closest('[data-gs-section]');if(!s||/^(header|footer)$/.test(s.getAttribute('data-gs-section'))||/^(A|NAV|HEADER|DIALOG|BUTTON|SPAN)$/.test(s.tagName))continue;
 if(e.closest('.sr-only,.visually-hidden,.skip-link')||getComputedStyle(e).position==='absolute'&&r.width<=2)continue;
 let bad=(r.right>W+0.5||r.left<-0.5)&&!clipped(e);
 // words wider than their own box (a one-letter badge given a whole word, a fixed-width chip): they spill over what's next
 if(!bad)for(const x of [e,...e.querySelectorAll('*')]){const c=getComputedStyle(x);if(c.display==='inline'||x.closest('svg'))continue;
   if(x.clientWidth>0&&x.scrollWidth>x.clientWidth+2&&c.overflowX==='visible'&&c.whiteSpace!=='normal'||x.clientWidth>0&&x.clientWidth<80&&x.scrollWidth>x.clientWidth+2){bad=true;break}}
 if(bad)out.push([s.getAttribute('data-gs-section'),e.getAttribute('data-gs-slot'),(e.textContent||'').trim().slice(0,40)])}
return JSON.stringify(out)})()"""


def too_long(site):
    """→ ["section-3 (s12 'Minneapolis')"]: text spots wider than a phone screen (390px)."""
    rows = []
    for w in (1440, 390):
        try: rows += render(Path(site) / "index.html", OVERFLOW_JS, w) or []
        except Exception: pass
    return list(dict.fromkeys("%s (%s '%s')" % tuple(r) for r in rows))


GAP_START, GAP_END = "/* gs-bands: same background in a row, one gap */", "/* end gs-bands */"


def bands(site, data=None):
    """→ {clash: [[a, b, colour]], joined: [[a, b]]}: clashes are two strong bands of one colour in a row (the plan must
    change: another layout or another order); joined pairs share a background, so the top one loses its bottom padding."""
    site = Path(site)
    f0 = site / "gs-style.css"
    if f0.exists():                          # measure the page WITHOUT this step's earlier fixes (else a 2nd run undoes them)
        t0 = f0.read_text()
        for a, b in ((GAP_START, GAP_END), ALIGN_KEEP, FIT_KEEP):
            t0 = re.sub(re.escape(a) + r".*?" + re.escape(b) + r"\n?", "", t0, flags=re.S)
        f0.write_text(t0)
    data = data or measure(site)
    secs = sorted(data.get("secs", []), key=lambda s: s["top"])
    clash, joined, rules = [], [], []
    for a, b in zip(secs, secs[1:]):
        if a["photo"] or b["photo"]: continue
        # sections on the page's own ground keep the design's rhythm; two bands of one colour read as one band → one gap
        if not (a["own"] and b["own"]): continue
        if a.get("inset") and b.get("inset"): continue      # two separate panels set in from the edges: the design's own gap stays (2026-11-13)
        if strong(a["bg"]) and strong(b["bg"]) and max(abs(a["bg"][i] - b["bg"][i]) for i in range(3)) <= 28:
            clash.append([a["n"], b["n"], "#%02x%02x%02x" % tuple(int(x) for x in a["bg"][:3])])      # two dark / two brand bands in a row
        elif same(a["bg"], b["bg"]):
            joined.append([a["n"], b["n"]])
            for depth, px, path in a["pad"]:
                rules.append(':root body [data-gs-section="%s"]%s{padding-bottom:0}' % (a["n"], path))
    f = site / "gs-style.css"; t = f.read_text() if f.exists() else ""
    t = re.sub(re.escape(GAP_START) + r".*?" + re.escape(GAP_END) + r"\n?", "", t, flags=re.S)
    if rules: t = t.rstrip() + "\n" + GAP_START + "\n" + "\n".join(rules) + "\n" + GAP_END + "\n"
    f.write_text(t)
    if rules:
        for h in [site / "index.html"]:
            x = h.read_text(errors="ignore")
            if "gs-style.css" not in x:
                x = gshtml.before_head_end(x, '<link rel="stylesheet" href="gs-style.css">\n'); h.write_text(x)
    try: aligned = keep_alignment(site)
    except Exception as e: aligned = ["check failed: %s" % str(e)[:80]]
    try: fitted = auto_fit(site)
    except Exception as e: fitted = ["auto-fit failed: %s" % str(e)[:80]]
    try:                                        # corners: at most 24px or fully round (2026-11-11)
        import gsradius
        gsradius.mark_round(site, render)                    # measured first: round shapes stay round
        n = gsradius.cap_site(site)
        if n: fitted = list(fitted) + ["%d corner(s) capped at 24px" % n]
    except Exception as e: fitted = list(fitted) + ["corner cap failed: %s" % str(e)[:80]]
    try:
        n = fix_art(site)
        if n: fitted = list(fitted) + ["%d decorative picture(s) repaired" % n]
    except Exception as e: fitted = list(fitted) + ["art fix failed: %s" % str(e)[:80]]
    try:
        import gstemplate
        n = gstemplate.fix_links_file(site)
        if n: fitted = list(fitted) + ["%d link(s) to missing pages pointed at this page's sections" % n]
    except Exception as e: fitted = list(fitted) + ["link fix failed: %s" % str(e)[:80]]
    try:
        n = fix_contact(site)
        if n: fitted = list(fitted) + ["%d email/phone link(s) from the template replaced" % n]
    except Exception as e: fitted = list(fitted) + ["contact link fix failed: %s" % str(e)[:80]]
    try:                                        # even spacing between sections (2026-11-12), free, every built page
        import gsspace
        sp = gsspace.even(site)
        n = sum(len([x for x in v if "gap" in x or "band" in x]) for v in sp.values())
        if n: fitted = list(fitted) + ["%d uneven gap(s) between sections evened" % n]
    except Exception as e: fitted = list(fitted) + ["even spacing failed: %s" % str(e)[:80]]
    # 2026-11-09 "Fix the method": what the paid AI review kept finding, now measured / fixed in code for free
    page_issues = {}
    try:
        import gspagecheck as PC
        n = PC.fix_ghosts(site)
        if n: fitted = list(fitted) + ["%d big faded template word(s) behind photos replaced or removed" % n]
        n = PC.fix_names(site)
        if n: fitted = list(fitted) + ["%d place(s) showing the template's own name now show the business's" % n]
        n = PC.fix_logo(site)
        if n: fitted = list(fitted) + ["%d logo(s) now show the business's name" % n]
        n = PC.fix_self_links(site)
        if n: fitted = list(fitted) + ["%d button(s) that pointed at their own section now go somewhere" % n]
        h = PC.fix_hints(site)
        if h: fitted = list(fitted) + ["%d form hint(s) from the template's business made plain" % len(h)]
        page_issues = PC.check(site)
    except Exception as e: fitted = list(fitted) + ["page check failed: %s" % str(e)[:80]]
    return {**page_issues, "clash": clash, "joined": joined, "missing_photos": missing_photos(site), "made_up": made_up(site), "alignment_put_back": aligned,
            "auto_fixed": fitted, "too_long_on_phone": too_long(site), "leftovers": leftovers(site), "repeated_photos": repeated_photos(site), **fit(site)}


NUM = re.compile(r"(?<![\w#])(\d{1,3}(?:[,.]\d{3})+|\d+(?:\.\d+)?)\s*(\+|%|k\b|m\b|bn\b|★)?", re.I)


def customer_words():
    """Everything the customer wrote in this workspace's chat (the numbers a page may show come from here)."""
    out = []
    for f in (Path.home() / ".gsws" / "chat" / "events.jsonl",):
        try:
            for l in f.read_text(errors="ignore").splitlines():
                try: e = json.loads(l)
                except Exception: continue
                if e.get("role") == "user": out.append(str(e.get("text") or ""))
        except Exception: pass
    return " ".join(out)


def _val(num, suf):
    v = float(re.sub(r",", "", num)) if re.fullmatch(r"\d{1,3}(,\d{3})+", num) else float(num.replace(",", "")) if num.count(".") <= 1 else float(num.replace(".", ""))
    return v * {"k": 1e3, "m": 1e6, "bn": 1e9}.get((suf or "").lower(), 1)


YEAR_CTX = re.compile(r"(?i)(since|est\.?|established|founded|from|in|©|serving since|open since)\s*$")


def made_up(site, said=None):
    """Numbers on the page (stats, ratings, counts, prices, claims like '30-day') that the customer never gave:
    → ["section: 1,800+"]. Every visible section but the header and footer; step numbers (01, 1–12), a year after
    'since / founded', and pieces of a phone number or of numbers they gave (24/7, 1.5k for 1,500) are fine."""
    said = customer_words() if said is None else said
    known = {_val(m.group(1), m.group(2)) for m in NUM.finditer(said)} | {_val(m.group(1), "") for m in NUM.finditer(said)}
    soup = page(site); out = []
    for el in top_sections(soup):
        n = el.get("data-gs-section")
        if el.has_attr("hidden") or frame(el) or n in ("header", "footer"): continue
        for x in el.find_all(attrs={"data-gs-slot": True}):
            if x.find_parent(attrs={"hidden": True}): continue
            t = x.get_text(" ", strip=True)
            for m in NUM.finditer(t):
                num, suf = m.group(1), m.group(2)
                try: v = _val(num, suf if suf and suf.lower() in ("k", "m", "bn") else "")
                except ValueError: continue
                if v in known or _val(num, "") in known: continue
                if re.fullmatch(r"0\d", num) or (v <= 12 and v == int(v) and not suf): continue           # 01, 02 / 1–12
                run = re.search(r"[\d\s()+.-]*" + re.escape(num) + r"[\d\s()+.-]*", t)
                if run and len(re.sub(r"\D", "", run.group(0))) >= 7 and re.search(r"\d[\s.-]\d", run.group(0)): continue   # a phone number
                if 1900 <= v <= 2099 and YEAR_CTX.search(t[:m.start()]): continue
                out.append("%s: %s" % (n, m.group(0).strip()))
    return list(dict.fromkeys(out))


# ---------------------------------------------------------------- leftovers of the template's own business (2026-11-09)
# A pet groomer on a charity template kept "340 foster homes" and a kittens banner; a hair salon kept "Beginner yoga" in its
# form. The template's own words (and the variants page's sample words) are saved before the fill; any still showing fail.
TPL_WORDS = "template-words.json"
GENERIC = {"frequently asked questions", "all rights reserved", "skip to content", "skip to main content", "back to top",
           "privacy policy", "terms of service", "terms and conditions", "cookie policy", "read more", "learn more", "get started",
           "contact us", "book now", "send message", "select an option", "choose an option", "please select", "other", "select",
           "choose", "yes", "no", "not sure"}


def _norm(t): return re.sub(r"\s+", " ", re.sub(r"[^\w\s%£$€&+]", " ", (t or "").lower())).strip()


def _phrases(soup, forms_too=True):
    """→ {normalised phrase: shown text}: each text run, form option, placeholder and button value."""
    out = {}
    for x in soup(["script", "style", "noscript", "template", "svg"]): x.decompose()
    for st in soup.find_all(string=True):
        t = str(st).strip()
        if t: out.setdefault(_norm(t), t)
    if forms_too:
        for el in soup.find_all(["option", "input", "textarea"]):
            t = el.get_text(" ", strip=True) if el.name == "option" else ""        # choices; placeholders are just hints
            if t.strip() and not (el.get("value") == "" and el.has_attr("disabled")): out.setdefault("\x00" + _norm(t), t.strip())
    return out


def snapshot_words(site):
    """Once, before anything is filled: the template's own words + the variants page's sample words + its name."""
    site = Path(site); f = gs(site) / TPL_WORDS
    if f.exists() or (gs(site) / "fill.json").exists(): return          # after the fill the page holds the customer's words
    words = {}
    for src in (site / "index.html", gs(site) / "variants.html"):
        if src.exists(): words.update(_phrases(L._soup(src.read_text(errors="ignore"))))
    def worth(k):
        b = k.strip("\x00")
        if not b or re.fullmatch(r"(copyright )?(19|20)\d\d( .*)?", b): return False
        if k.startswith("\x00") or len(b.split()) >= 4: return True
        if re.search(r"\d", b) and len(b.split()) >= 2: return True                      # "340 foster homes"
        n = re.fullmatch(r"[£$€]?(\d[\d,.]*)\s*(k|m|%|\+)?", b)
        return bool(n) and float(n.group(1).replace(",", "") or 0) > 12 and not re.fullmatch(r"(19|20)\d\d", n.group(1))
    keep = {k: v for k, v in words.items() if worth(k)}
    try: info = json.loads((gs(site) / "template.json").read_text())
    except Exception: info = {}
    names = [n for n in {info.get("name"), (info.get("variant") or "").replace("-", " ")} if n and len(n) >= 4]
    f.write_text(json.dumps({"phrases": sorted(set(keep) - GENERIC), "names": names}, ensure_ascii=False))


def leftovers(site, said=None):
    """Visible words that are still the template's (or a sample layout's): → ["section-3: '340 foster homes'"]."""
    site = Path(site)
    try: W = json.loads((gs(site) / TPL_WORDS).read_text())
    except Exception: return []
    tpl = set(W.get("phrases") or []); said_n = _norm(customer_words() if said is None else said)
    soup = page(site); out = []
    for el in top_sections(soup):
        if el.has_attr("hidden") or frame(el): continue
        n = el.get("data-gs-section")
        for x in el.find_all(attrs={"hidden": True}): x.decompose()
        for k, t in _phrases(el).items():
            if k in tpl and k.strip("\x00") not in GENERIC and k.strip("\x00") not in said_n:
                out.append("%s: %s'%s'" % (n, "form choice " if k.startswith("\x00") else "", t[:60]))
    vis = [el for el in top_sections(soup) if not el.has_attr("hidden")]
    txt = _norm(" ".join(el.get_text(" ") for el in vis) + " " + (soup.title.get_text() if soup.title else ""))
    for nm in W.get("names") or []:
        pat = r"\b%s\b" % re.escape(_norm(nm))
        if not re.search(pat, txt) or _norm(nm) in said_n: continue
        # say WHERE (2026-11-09: "page: the template's name 'long table'" — the AI looked for 10 min and gave up)
        where = []
        for el in vis:
            for x in el.find_all(attrs={"data-gs-slot": True}):
                if re.search(pat, _norm(x.get_text(" "))): where.append("%s spot %s '%s'" % (el.get("data-gs-section"), x["data-gs-slot"], x.get_text(" ", strip=True)[:40]))
        if soup.title and re.search(pat, _norm(soup.title.get_text())): where.append("the page title (fill.json \"title\")")
        out.append("page: the template's name '%s' in %s" % (nm, "; ".join(dict.fromkeys(where)) if where else "words outside the text spots (hide or remove that element)"))
    return list(dict.fromkeys(out))


def repeated_photos(site):
    """The same photo shown more than once on the page (visible sections; logos and icons aside): → ["images/x.jpg ×3"]."""
    soup = page(site); seen = {}
    for el in top_sections(soup):
        if el.has_attr("hidden") or el.get("data-gs-section") in ("header", "footer"): continue
        for im in el.find_all("img"):
            if im.find_parent(attrs={"hidden": True}): continue
            src = (im.get("src") or "").split("?")[0]
            if not src or src.endswith(".svg") or re.search(r"(?i)logo|icon|avatar", src + " " + " ".join(im.get("class") or [])): continue
            try:
                if int(im.get("width") or 999) < 120: continue
            except ValueError: pass
            seen.setdefault(src, []).append(im.get("data-gs-img") or el.get("data-gs-section"))
        for m in re.finditer(r"url\(['\"]?([^)'\"]+\.(?:jpe?g|png|webp|avif))", " ".join(str(x.get("style") or "") for x in el.find_all(style=True))):
            seen.setdefault(m.group(1).split("?")[0], []).append(el.get("data-gs-section"))
    return ["%s ×%d (%s)" % (k, len(v), ", ".join(dict.fromkeys(str(x) for x in v))) for k, v in seen.items() if len(v) > 1]


# ---------------------------------------------------------------- responsive (2026-11-09): phone, tablet and desktop
# The page must never scroll sideways, and no text may be cut off or run under the next thing, at any of the 3 widths.
FIT_JS = r"""(()=>{const W=document.documentElement.clientWidth,out={scroll:0,wide:[],cut:[]};
out.scroll=Math.max(0,document.documentElement.scrollWidth-W);
const sec=e=>{const s=e.closest('[data-gs-section]');return s?s.getAttribute('data-gs-section'):'page'};
const shown=e=>{if(e.closest('[hidden],.sr-only,.visually-hidden,.skip-link,dialog:not([open])'))return false;const r=e.getBoundingClientRect();return r.width>0&&r.height>0};
const clippedBy=e=>{for(let p=e.parentElement;p&&p!==document.body;p=p.parentElement){const c=getComputedStyle(p);if(/hidden|clip|auto|scroll/.test(c.overflowX+c.overflow)){const r=p.getBoundingClientRect();if(r.right<=W+1)return p}}return null};
const label=e=>e.tagName.toLowerCase()+(e.className&&typeof e.className==='string'?'.'+e.className.trim().split(/\s+/)[0]:'')+((e.textContent||'').trim()?" '"+(e.textContent||'').trim().slice(0,30)+"'":'');
if(out.scroll>2){for(const e of document.body.querySelectorAll('*')){if(!shown(e))continue;const r=e.getBoundingClientRect();
  if(r.right>W+2&&!clippedBy(e)&&getComputedStyle(e).position!=='fixed'){const kids=[...e.children].some(k=>k.getBoundingClientRect().right>W+2&&shown(k));if(!kids)out.wide.push([sec(e),label(e),Math.round(r.right-W)])}
  if(out.wide.length>=6)break}}
const blockOf=n=>{let e=n.parentElement;while(e&&getComputedStyle(e).display==='inline')e=e.parentElement;return e};
const seenIt=e=>{for(let p=e;p&&p!==document.documentElement;p=p.parentElement){const c=getComputedStyle(p);if(c.visibility==='hidden'||parseFloat(c.opacity)<0.35||c.display==='none')return false}return true};
const ps=document.createElement('style');ps.textContent='*{pointer-events:auto!important}';document.head.appendChild(ps);
const tw=document.createTreeWalker(document.body,NodeFilter.SHOW_TEXT);let n,seen=new Set();
while((n=tw.nextNode())){const t=n.textContent.trim();if(t.length<2||!/[A-Za-z0-9]/.test(t))continue;const e=n.parentElement;if(!e||!shown(e)||e.closest('svg,select,textarea,option,script,style,nav ul ul,[aria-hidden="true"]'))continue;
  const b=blockOf(n);if(!b||seen.has(b)||!seenIt(e))continue;const c=getComputedStyle(b);if(/auto|scroll/.test(c.overflowX))continue;
  const rg=document.createRange();rg.selectNodeContents(n);const rs=[...rg.getClientRects()].filter(r=>r.width>1);if(!rs.length)continue;
  const right=Math.max(...rs.map(r=>r.right)),left=Math.min(...rs.map(r=>r.left)),top=Math.min(...rs.map(r=>r.top)),bot=Math.max(...rs.map(r=>r.bottom));
  // clipped: PART of the text sticks out of a box that hides overflow (all of it outside = a closed answer / menu: not shown, fine)
  let clip=false,gone=false;for(let p=b;p&&p!==document.body;p=p.parentElement){const pc=getComputedStyle(p);if(/hidden|clip/.test(pc.overflowX+' '+pc.overflowY+' '+pc.overflow)){const q=p.getBoundingClientRect();
    if(right<=q.left||left>=q.right||bot<=q.top||top>=q.bottom||q.height<4){gone=true;break}
    if(right>q.right+2||left<q.left-2){clip=true;break}}}
  if(gone)continue;
  // covered: a photo painted over the words
  let cover=null;for(const r of rs){if(r.width<8)continue;const y=r.top+r.height/2;for(const f of [0.15,0.5,0.85,0.97]){const x=r.left+r.width*f;if(x<0||x>=W)continue;const hit=document.elementFromPoint(x,y);
    if(!hit||hit===e||e.contains(hit)||hit.contains(e))continue;if(/fixed|sticky/.test(getComputedStyle(hit).position))continue;
    if(/^(IMG|VIDEO|PICTURE|CANVAS)$/.test(hit.tagName)){cover=hit;break}}if(cover)break}
  if(cover||clip){seen.add(b);out.cut.push([sec(b),label(b)+(cover?' (under a photo)':'')]);if(out.cut.length>=10)break}}
ps.remove();
return JSON.stringify(out)})()"""


def fit(site):
    """→ {"sideways": ["390px: section-4 div.form 337px wider"], "cut_off": ["900px: services h3 'WEDDING COORDINATION'"]}."""
    side, cut = [], []
    for w in (390, 900, 1440):
        try: r = render(Path(site) / "index.html", FIT_JS, w, tall=True) or {}
        except Exception: continue
        if r.get("scroll", 0) > 2:
            side += ["%dpx: page scrolls sideways %dpx%s" % (w, r["scroll"], (" — " + "; ".join("%s %s (+%dpx)" % tuple(x) for x in r["wide"][:4])) if r.get("wide") else "")]
        cut += ["%dpx: %s %s" % (w, a, b) for a, b in r.get("cut") or []]
    return {"sideways": side, "cut_off": list(dict.fromkeys(cut))}


def fix_art(site):
    """Decorative pictures (alt="" / aria-hidden / .svg art) a new layout points at but the site doesn't have (2026-11-09:
    a kelvo layout used ../assets/art/asterisk-green.svg, the template ships asterisk.svg; the AI can't make art, so the
    build stalled): fix the path, else use the template's closest art file (same name start), else drop the decoration."""
    from bs4 import BeautifulSoup
    site = Path(site); f = site / "index.html"; soup = BeautifulSoup(f.read_text(errors="ignore"), "html.parser"); n = 0
    for im in soup.find_all("img"):
        src = (im.get("src") or "").split("?")[0]
        if not src or re.match(r"(?i)^(https?:|//|data:)", src) or (site / src).resolve().is_file(): continue
        deco = im.get("alt") == "" or im.get("aria-hidden") == "true" or src.lower().endswith(".svg") or "/art/" in src
        if not deco: continue
        clean = re.sub(r"^(\.\./|\./|/)+", "", src)
        if (site / clean).is_file(): im["src"] = clean; n += 1; continue
        folder = (site / clean).parent; stem = Path(clean).stem.split("-")[0].split("_")[0].lower()
        alt = sorted(x for x in folder.glob("*" + Path(clean).suffix) if x.stem.lower().startswith(stem)) if folder.is_dir() and stem else []
        if alt: im["src"] = str(alt[0].relative_to(site)); n += 1
        else: im.decompose(); n += 1
    if n: f.write_text(str(soup))
    return n


def missing_photos(site):
    """Photo spots in visible sections whose file isn't in the site (a new layout's sample photo): → [ids]."""
    soup = page(site); out = []
    for im in soup.find_all("img"):
        if im.find_parent(attrs={"hidden": True}): continue
        src = (im.get("src") or "").split("?")[0]
        if not src or re.match(r"(?i)^(https?:|//|data:)", src): continue
        if not (Path(site) / src).resolve().is_file():
            out.append(im.get("data-gs-img") or src)
    return out


# ---------------------------------------------------------------- alignment: a new layout reads exactly as in the design
ALIGN_JS = r"""((sel)=>{const out={};
const kids=x=>[...x.children].filter(k=>!k.classList.contains('v-label')&&!/^(SCRIPT|TEMPLATE|NOSCRIPT|STYLE)$/.test(k.tagName));
const fpath=(root,e)=>{let p='';while(e&&e!==root){const i=kids(e.parentElement).indexOf(e)+1;p=' > :nth-child('+i+')'+p;e=e.parentElement}return p};   // to compare: the design page and the site differ in labels / scripts
const path=(root,e)=>{let p='';while(e&&e!==root){const i=[...e.parentElement.children].indexOf(e)+1;p=' > :nth-child('+i+')'+p;e=e.parentElement}return p};   // for CSS: counts every element
const walk=(key,root)=>{const m={};for(const e of root.querySelectorAll('*')){if(e.closest('form,svg,script,style'))continue;
  if(![...e.childNodes].some(n=>n.nodeType===3&&n.textContent.trim()))continue;const c=getComputedStyle(e);if(c.display==='none')continue;
  m[fpath(root,e)]=[c.textAlign==='start'?'left':c.textAlign==='end'?'right':c.textAlign,path(root,e)]}out[key]=m};
for(const [key,q] of sel){let r=null;for(const x of q){r=document.querySelector(x);if(r)break}
  if(r&&r.classList.contains('v-item')){const inner=[...r.querySelectorAll('section')].filter(s=>s.parentElement.closest('section')===r);if(inner.length===1)r=inner[0]}
  if(r)walk(key,r)}
return JSON.stringify(out)})"""
ALIGN_KEEP = ("/* gs-keep-align: a new layout keeps the design's own alignment */", "/* end gs-keep-align */")


def keep_alignment(site):
    """Every swapped section's text alignment is compared with the same layout in the design's own page; any piece
    that differs gets the design's alignment back (2026-11-08: never change the alignment of a section).
    → [section: pieces put back]"""
    site = Path(site); soup = page(site); root, files = library(site)
    f0 = site / "gs-style.css"                 # measured without its own earlier fixes
    if f0.exists(): f0.write_text(re.sub(re.escape(ALIGN_KEEP[0]) + r".*?" + re.escape(ALIGN_KEEP[1]) + r"\n?", "", f0.read_text(), flags=re.S))
    looks = [(el["data-gs-section"], el["data-look"]) for el in top_sections(soup) if el.has_attr("data-look") and not el.has_attr("hidden")]
    out, rules = [], []
    by_page = {}
    for n, ref in looks:
        pg, key = ref.split("#", 1); by_page.setdefault(pg, []).append((n, key))
    for pg, items in by_page.items():
        lib = next((f for f in (files or []) if Path(f).stem.lower() == pg), None) or (Path(root) / "pages" / (pg + ".html") if root else None)
        if not lib or not Path(lib).is_file(): continue
        for w_, q in ((1440, "(min-width: 1024px)"), (900, "(min-width: 641px) and (max-width: 1023px)"), (390, "(max-width: 640px)")):
            want = render(lib, ALIGN_JS + "(%s)" % json.dumps([[k, ['section[id="%s"]' % k, 'section[data-variant="%s"]' % k, 'section[data-review="%s"]' % k, '[id="%s"]' % k, '[data-variant="%s"]' % k]] for _, k in items]), w_)
            have = render(site / "index.html", ALIGN_JS + "(%s)" % json.dumps([[n, ['[data-gs-section="%s"]' % n]] for n, _ in items]), w_)
            part = []
            for n, k in items:
                w, h = (want or {}).get(k) or {}, (have or {}).get(n) or {}
                fixed = 0
                for pth, a in w.items():                    # [alignment, CSS path]: compared by the shared count, written by the real one
                    a_ = a[0] if isinstance(a, list) else a
                    if pth in h and (h[pth][0] if isinstance(h[pth], list) else h[pth]) != a_:
                        css_p = h[pth][1] if isinstance(h[pth], list) else pth
                        part.append(':root body [data-gs-section="%s"]%s{text-align:%s}' % (n, css_p, a_)); fixed += 1
                if fixed: out.append("%s @%d: %d" % (n, w_, fixed))
            if part: rules.append("@media %s{\n%s\n}" % (q, "\n".join(part)))
    f = site / "gs-style.css"; t = f.read_text() if f.exists() else ""
    t = re.sub(re.escape(ALIGN_KEEP[0]) + r".*?" + re.escape(ALIGN_KEEP[1]) + r"\n?", "", t, flags=re.S)
    if rules: t = t.rstrip() + "\n" + ALIGN_KEEP[0] + "\n" + "\n".join(rules) + "\n" + ALIGN_KEEP[1] + "\n"
    f.write_text(t)
    return out



# ---------------------------------------------------------------- free layout fixes, by code (2026-11-09: "most of the
# responsive work should be done by coding"): safety rules, buttons, boxes that are almost container width, words too long
FIT_KEEP = ("/* gs-fit: phone/tablet/desktop safety, buttons, widths (made by gsshuffle, free) */", "/* end gs-fit */")
FIT_STATIC = """:root body [data-gs-section] :is(img,video,iframe,select,input,textarea){max-width:100%}
:root body [data-gs-section] :is(select,textarea,input:not([type=checkbox]):not([type=radio]):not([type=submit]):not([type=button])){min-width:0}
:root body [data-gs-section] select{width:100%}
:root body [data-gs-section] :is(h1,h2,h3,h4,h5,h6,p,li,dt,dd,blockquote,figcaption,label,small){overflow-wrap:break-word}
:root body :is(a,button):is([class*="btn" i],[class*="button" i]):not(:is([class*="menu" i],[class*="close" i],[class*="toggle" i],[class*="burger" i],[class*="nav" i],[class*="prev" i],[class*="next" i],[class*="dot" i],[class*="tab" i],[class*="play" i],[class*="acc-" i],[class*="accordion" i],[class*="faq" i],[class*="question" i],[class*="disclosure" i])):not([aria-expanded]){text-align:center}
:root body :is(a,button):is([class*="btn" i],[class*="button" i]):not(:is([class*="menu" i],[class*="close" i],[class*="toggle" i],[class*="burger" i],[class*="nav" i],[class*="prev" i],[class*="next" i],[class*="dot" i],[class*="tab" i],[class*="play" i],[class*="acc-" i],[class*="accordion" i],[class*="faq" i],[class*="question" i],[class*="disclosure" i])):not([aria-expanded]):not([data-gs-ico]){justify-content:center}
:root body [data-gs-ico]{justify-content:space-between}"""

AUTOFIT_JS = r"""(()=>{const W=document.documentElement.clientWidth,out={panels:[],shrink:[],btn:{}};
const kids=x=>[...x.children].filter(k=>!/^(SCRIPT|TEMPLATE|NOSCRIPT|STYLE)$/.test(k.tagName));
const path=(root,e)=>{let p='';while(e&&e!==root){const i=[...e.parentElement.children].indexOf(e)+1;p=' > :nth-child('+i+')'+p;e=e.parentElement}return p};   // CSS counts every element (<style> too)
const top=[...document.querySelectorAll('[data-gs-section]')].filter(s=>!s.parentElement.closest('[data-gs-section]')&&s.getBoundingClientRect().height>0);
// the page's container: the content box most original sections share
const cnt={};for(const s of top){if(s.hasAttribute('data-look')||/^(hero|header|footer)$/.test(s.getAttribute('data-gs-section')))continue;
  let c=s;for(let i=0;i<4;i++){const k=kids(c).filter(x=>x.getBoundingClientRect().height>40);if(k.length!==1)break;c=k[0]}
  const r=c.getBoundingClientRect();if(r.width<W-10&&r.width>W*0.5){const key=Math.round(r.left)+','+Math.round(r.width);cnt[key]=(cnt[key]||0)+1}}
const best=Object.entries(cnt).sort((a,b)=>b[1]-a[1])[0];
// 2026-11-13 (the owner: "the sections have different width"): the design's own coloured panels (e.g. Tervo's cream panels inset
// 24px, wider than the text column inside them) are the width a swapped-in panel must match — never the text column
const isBox=(c,sb)=>(c.backgroundColor!=='rgba(0, 0, 0, 0)'&&c.backgroundColor!==sb)||c.backgroundImage!=='none'||parseFloat(c.borderLeftWidth)>=1&&parseFloat(c.borderRightWidth)>=1;
const pcnt={};for(const s of top){if(s.hasAttribute('data-look')||/^(hero|header|footer)$/.test(s.getAttribute('data-gs-section')))continue;
  const pb=getComputedStyle(s.parentElement).backgroundColor;let c=s;
  for(let i=0;i<4&&c;i++){const r=c.getBoundingClientRect(),cs=getComputedStyle(c);if(r.height>100&&isBox(cs,pb)&&!/absolute|fixed/.test(cs.position)){if(r.width>W*0.5&&r.width<W-8){const key=Math.round(r.left)+','+Math.round(r.width);pcnt[key]=(pcnt[key]||0)+1}break}
    const k=kids(c).filter(x=>x.getBoundingClientRect().height>40);c=k.length===1?k[0]:null}}
const bestP=Object.entries(pcnt).sort((a,b)=>b[1]-a[1])[0];
const [PX0,PC]=bestP&&bestP[1]>=1?bestP[0].split(',').map(Number):[null,null],PX1=PX0+PC;
if(best){const [X0,C]=best[0].split(',').map(Number),X1=X0+C;
 for(const s of top){if(!s.hasAttribute('data-look'))continue;const sb=getComputedStyle(s).backgroundColor;
  const walk=(e,d)=>{if(d>5)return;for(const k of kids(e)){const r=k.getBoundingClientRect(),c=getComputedStyle(k);if(r.height<100)continue;
    const box=isBox(c,sb);
    if(box&&PC&&!/absolute|fixed/.test(c.position)&&r.width>=PC*0.8&&r.width<W-8){     // a panel like the design's own panels
      if(Math.abs(r.left-PX0)>4||Math.abs(r.width-PC)>4)out.panels.push([s.getAttribute('data-gs-section'),path(s,k),parseFloat(c.marginLeft)||0,parseFloat(c.marginRight)||0,Math.round(PX0-r.left),Math.round(r.right-PX1)]);
      continue}
    const near=(r.width>=C*0.8&&r.width<C-8)||(r.width>C+8&&r.width<W-8);
    if(box&&near&&!/absolute|fixed/.test(c.position)){out.panels.push([s.getAttribute('data-gs-section'),path(s,k),parseFloat(c.marginLeft)||0,parseFloat(c.marginRight)||0,Math.round(X0-r.left),Math.round(r.right-X1)]);continue}
    if(r.width>=C*0.8)walk(k,d+1)}};walk(s,0)}}
// 2026-11-13 (the owner: "why there is small gaps on top and bottom of FAQ"): inset panels keep ONE gap between them, the design's
// own — the panel's inset from the screen edge (Tervo: 24px apart, 24px in) — never run together, never a different gap
out.gaps=[];
if(PC){const bx=s=>{for(const e of [s,...s.querySelectorAll('*')]){const c=getComputedStyle(e),r=e.getBoundingClientRect();if(r.height<100)continue;
    if(isBox(c,getComputedStyle(s.parentElement).backgroundColor)&&r.width>=PC*0.8&&r.width<W-8&&!/absolute|fixed/.test(c.position))return r;if(r.width<PC*0.8)break}return null};
  const rows=top.filter(s=>!/^(header|footer|hero)$/.test(s.getAttribute('data-gs-section'))).map(s=>[s,bx(s)]);
  for(let i=1;i<rows.length;i++){const [a,ra]=rows[i-1],[b,rb]=rows[i];if(!ra||!rb)continue;
    const gap=Math.round(rb.top-ra.bottom),want=Math.round(PX0);if(Math.abs(gap-want)<=2||gap<-2||gap>want+160)continue;
    const mt=parseFloat(getComputedStyle(b).marginTop)||0,nv=mt+want-gap;if(nv<0)continue;
    out.gaps.push([b.getAttribute('data-gs-section'),Math.round(nv)])}}
// buttons with an icon AND words: icon and words spread apart (space-between)
const btns=[...document.querySelectorAll('a,button')].filter(b=>/btn|button|cta/i.test(b.className||'')&&!/menu|close|toggle|burger|prev|next|dot|tab|nav|play|filter|chip/i.test(b.className||''));
btns.forEach((b,i)=>{const words=[...b.childNodes].some(n=>n.nodeType===3&&n.textContent.trim())||[...b.querySelectorAll('span,em,strong,b')].some(x=>!x.querySelector('svg,img')&&x.textContent.trim()&&!x.closest('svg'));
  const ico=b.querySelector('svg,img,i[class]');if(!(words&&ico))return;const d=getComputedStyle(b).display;if(/flex/.test(d))out.btn[i]='flex'});   // never change a button's display (a header button hidden on phones stays hidden)
// words too long for their space: the font size that fits (only big type; small text is the AI's to shorten)
const ps=document.createElement('style');ps.textContent='*{pointer-events:auto!important}';document.head.appendChild(ps);
const blockOf=n=>{let e=n.parentElement;while(e&&getComputedStyle(e).display==='inline')e=e.parentElement;return e};
const tw=document.createTreeWalker(document.body,NodeFilter.SHOW_TEXT);let n;const done=new Set();
while((n=tw.nextNode())){const t=n.textContent.trim();if(t.length<2)continue;const e=n.parentElement;if(!e||e.closest('svg,select,textarea,option,script,style,[hidden],[aria-hidden="true"]'))continue;
  const b=blockOf(n);if(!b||done.has(b))continue;const s=b.closest('[data-gs-section]');if(!s)continue;const cs=getComputedStyle(b),fs=parseFloat(cs.fontSize);if(fs<20)continue;
  const rg=document.createRange();rg.selectNodeContents(n);const rs=[...rg.getClientRects()].filter(r=>r.width>1);if(!rs.length)continue;
  const L=Math.min(...rs.map(r=>r.left)),R=Math.max(...rs.map(r=>r.right)),bb=b.getBoundingClientRect();let lim=Math.min(W,bb.right-(parseFloat(cs.paddingRight)||0));
  for(let p=b.parentElement;p&&p!==document.body;p=p.parentElement){const pc=getComputedStyle(p);if(/hidden|clip/.test(pc.overflowX+pc.overflow)){lim=Math.min(lim,p.getBoundingClientRect().right)}}
  for(const r of rs){const y=r.top+r.height/2;for(const f of [0.5,0.85,0.97]){const x=r.left+r.width*f;if(x<0||x>=W)continue;const h=document.elementFromPoint(x,y);if(h&&/^(IMG|VIDEO|PICTURE)$/.test(h.tagName)&&!b.contains(h)&&!h.contains(b)){lim=Math.min(lim,h.getBoundingClientRect().left-8)}}}
  if(R>lim+2){done.add(b);const k=(lim-L)/(R-L);out.shrink.push([s.getAttribute('data-gs-section'),path(s,b),fs,Math.round(k*100)/100])}}
return JSON.stringify(out)})()"""


# Every section on one column (2026-11-11: "Header can be full width. But, after that, sections should follow the same
# wrapper width"): a section whose words/photos stick out past the page's shared centred column (a hero pinned to the left
# edge with its photo to the right edge) is pulled onto that column and its leftover inner indent removed. Measured in a
# real browser at 4 widths; the width rule scales with the screen: min(column at 1920, 100% - the inset at 1100).
COLUMN_JS = r"""(()=>{const W=document.documentElement.clientWidth,out={X0:null,C:null,fix:[]};
const kids=x=>[...x.children].filter(k=>!/^(SCRIPT|TEMPLATE|NOSCRIPT|STYLE)$/.test(k.tagName));
const path=(root,e)=>{let p='';while(e&&e!==root){const i=[...e.parentElement.children].indexOf(e)+1;p=' > :nth-child('+i+')'+p;e=e.parentElement}return p};   // CSS counts every element (<style> too)
const top=[...document.querySelectorAll('[data-gs-section]')].filter(s=>!s.parentElement.closest('[data-gs-section]')&&s.getBoundingClientRect().height>0);
const cnt={};for(const s of top){if(/^(header|nav|menu)/.test(s.getAttribute('data-gs-section')))continue;const seen=new Set();
  const q=[[s,0]];while(q.length){const [e,d]=q.shift();if(d>6)continue;for(const k of kids(e)){const r=k.getBoundingClientRect();if(r.height<=40)continue;
    if(r.width>=W*0.5&&r.width<=W-40&&Math.abs(r.left-(W-r.right))<=4){seen.add(Math.round(r.left)+','+Math.round(r.width))}
    if(r.width>=W*0.5)q.push([k,d+1])}}
  for(const key of seen)cnt[key]=(cnt[key]||0)+1}
const ent=Object.entries(cnt).sort((a,b)=>b[1]-a[1]);if(!ent.length)return JSON.stringify(out);const n1=ent[0][1];   // two common widths (narrow text + wide): the wide one is the page column
const best=ent.filter(e=>e[1]>=Math.max(2,n1*0.6)).sort((a,b)=>+b[0].split(',')[1]-+a[0].split(',')[1])[0]||ent[0];
const [X0,C]=best[0].split(',').map(Number),X1=X0+C;out.X0=X0;out.C=C;
const MOVING=/(^|[-_\s])(carousel|marquee|ticker|slider|swiper|track|scroller|logos?-row|strip)(s)?([-_\s]|$)/i;   // whole words: not 'tracker', 'stripe'
const fills=p=>{const r=p.getBoundingClientRect(),q=p.parentElement.getBoundingClientRect();return r.width>=q.width*0.8&&r.height>=q.height*0.8};   // a photo laid over its whole box
const skip=(e,media)=>{for(let p=e;p&&!p.hasAttribute('data-gs-section');p=p.parentElement){const c=getComputedStyle(p);
  if(c.position==='fixed'||(c.position==='absolute'&&!(media&&fills(p)))||MOVING.test(typeof p.className==='string'?p.className:'')||(/auto|scroll/.test(c.overflowX)&&p.scrollWidth>p.clientWidth+4))return true}return false};
const items=s=>{const r=[];
  const tw=document.createTreeWalker(s,NodeFilter.SHOW_TEXT);let n;while((n=tw.nextNode())){if(n.textContent.trim().length<2)continue;const e=n.parentElement;if(!e||e.closest('svg,script,style,[hidden],[aria-hidden="true"]')||skip(e))continue;
    const rg=document.createRange();rg.selectNodeContents(n);for(const b of rg.getClientRects())if(b.width>1&&b.height>1)r.push([e,b.left,b.right])}
  for(const m of s.querySelectorAll('img,video,picture,canvas,iframe')){const b=m.getBoundingClientRect();if(b.width<40||b.height<40||b.width>=W*0.9||skip(m,1))continue;r.push([m,b.left,b.right])}
  for(const m of s.querySelectorAll('*')){if(/^(IMG|VIDEO|PICTURE|CANVAS|IFRAME)$/.test(m.tagName))continue;const c=getComputedStyle(m);if(!/url\(/.test(c.backgroundImage))continue;
    const b=m.getBoundingClientRect();if(b.width<40||b.height<40||b.width>=W*0.9||skip(m,1))continue;r.push([m,b.left,b.right])}
  return r};
const lca=els=>{let a=els[0];const has=x=>els.every(e=>x.contains(e));while(a&&!has(a))a=a.parentElement;return a};
for(const s of top){const name=s.getAttribute('data-gs-section');if(/^(header|nav|menu)/.test(name))continue;
  let it=items(s);if(!it.length)continue;const L=Math.min(...it.map(x=>x[1])),R=Math.max(...it.map(x=>x[2]));
  if(L>=X0-8&&R<=X1+8)continue;
  const e=lca(it.map(x=>x[0]));if(!e||e===s||!s.contains(e))continue;
  const pw=e.parentElement.getBoundingClientRect().width;
  Object.assign(e.style,{width:C+'px',maxWidth:'none',marginLeft:'auto',marginRight:'auto',boxSizing:'border-box'});
  const pads=[];
  for(const side of ['left','right']){it=items(s);const L2=Math.min(...it.map(x=>x[1])),R2=Math.max(...it.map(x=>x[2]));
    const gap=side==='left'?L2-X0:X1-R2;if(gap<=4)continue;if(side==='right'&&R<=X1+8)continue;   // only the side that stuck out is pulled flush
    const edge=it.reduce((a,b)=>side==='left'?(b[1]<a[1]?b:a):(b[2]>a[2]?b:a))[0];
    for(let p=edge;p&&p!==e.parentElement;p=p.parentElement){const v=parseFloat(getComputedStyle(p)['padding-'+side])||0;if(v>=gap-2){const nv=Math.max(0,Math.round(v-gap));p.style['padding'+(side==='left'?'Left':'Right')]=nv+'px';pads.push([p===e?'':path(s,p),side,nv]);break}}}
  out.fix.push([name,path(s,e),Math.round(pw-C),C,pads])}
return JSON.stringify(out)})()"""
COLUMN_WIDTHS = ((1920, "desk_max"), (1100, "(min-width: 1024px)"), (900, "(min-width: 641px) and (max-width: 1023px)"), (390, "(max-width: 640px)"))


def align_rules(h):
    """→ (css rules, what it fixed). Nothing when every section already sits on the shared column."""
    got, col = {}, {}
    for w, q in COLUMN_WIDTHS:
        try: r = render(h, COLUMN_JS, w, tall=True) or {}
        except Exception: continue
        col[q] = r.get("C")
        for name, pth, k, c, pads in r.get("fix") or []: got.setdefault((name, pth), {})[q] = (k, c, pads)
    rules, done = {}, []
    # mark each fixed element in the page itself, so a later edit (a box added above it) never moves the rule onto another one
    from bs4 import BeautifulSoup
    soup = BeautifulSoup(Path(h).read_text(errors="ignore"), "html.parser"); marked = False
    for x in soup.find_all(attrs={"data-gs-col": True}): del x["data-gs-col"]; marked = True
    seq = {"n": 0}
    def sel(n, p, tag):
        el = soup.select_one('[data-gs-section="%s"]%s' % (n, p)) if p else None
        if el is None or el.find_parent("template"): return ':root body [data-gs-section="%s"]%s' % (n, p)
        if not el.get("data-gs-col"): seq["n"] += 1; el["data-gs-col"] = "%s-%d" % (n, seq["n"])   # one mark per element, never shared
        return ':where([data-gs-col="%s"])' % el["data-gs-col"]    # weightless: a customer's own edit to that box always wins
    for (name, pth), by in got.items():
        cmax = by.get("desk_max", (None, None, None))[1] or col.get("desk_max")     # the column on a wide screen
        for q in ("(min-width: 1024px)", "(min-width: 641px) and (max-width: 1023px)", "(max-width: 640px)"):
            if q in by: k, c, pads = by[q]
            elif q == "(min-width: 1024px)" and "desk_max" in by: k, c, pads = None, cmax, by["desk_max"][2]
            else: continue
            if q == "(min-width: 1024px)" and cmax and k is not None: wv = "min(%dpx, calc(100%% - %dpx))" % (cmax, k)
            elif k is not None: wv = "calc(100%% - %dpx)" % k
            else: wv = "%dpx" % c; q = "(min-width: 1440px)"
            r_ = [sel(name, pth, name + "-col") + "{width:%s!important;max-width:none!important;margin-left:auto!important;margin-right:auto!important;box-sizing:border-box}" % wv]
            for i_, (pp, side, v) in enumerate(pads): r_.append(sel(name, pp or pth, name + ("-col" if not pp else "-pad%d" % i_)) + "{padding-%s:%dpx!important}" % (side, v))   # pp: from the section
            rules.setdefault(q, []).extend(r_)
        done.append("%s on the page column" % name); marked = True
    if marked: Path(h).write_text(str(soup))
    order = ["(min-width: 1440px)", "(min-width: 1024px)", "(min-width: 641px) and (max-width: 1023px)", "(max-width: 640px)"]
    return ["@media %s{\n%s\n}" % (q, "\n".join(rules[q])) for q in order if q in rules], done


def auto_fit(site):
    """Free fixes written as CSS (gs-fit block in gs-style.css) and button marks in the HTML. → what it fixed."""
    site = Path(site); f = site / "gs-style.css"
    t0 = f.read_text() if f.exists() else ""
    t0 = re.sub(re.escape(FIT_KEEP[0]) + r".*?" + re.escape(FIT_KEEP[1]) + r"\n?", "", t0, flags=re.S)
    f.write_text(t0.rstrip() + "\n" + FIT_KEEP[0] + "\n" + FIT_STATIC + "\n" + FIT_KEEP[1] + "\n")   # safety rules first, then measure
    h = site / "index.html"; x = h.read_text(errors="ignore")
    if "gs-style.css" not in x: x = gshtml.before_head_end(x, '<link rel="stylesheet" href="gs-style.css">\n'); h.write_text(x)
    arules, done = align_rules(h)
    if arules:                                     # on the column first, so the other measurements see the final layout
        t1 = f.read_text(); t1 = re.sub(re.escape(FIT_KEEP[0]) + r".*?" + re.escape(FIT_KEEP[1]) + r"\n?", "", t1, flags=re.S)
        f.write_text(t1.rstrip() + "\n" + FIT_KEEP[0] + "\n" + FIT_STATIC + "\n" + "\n".join(arules) + "\n" + FIT_KEEP[1] + "\n")
    rules = list(arules)
    for w, q in WIDTHS:
        try: r = render(h, AUTOFIT_JS, w, tall=True) or {}
        except Exception: continue
        part = []
        for n, pth, ml, mr, dl, dr in r.get("panels") or []:
            part.append(':root body [data-gs-section="%s"]%s{max-width:none;width:auto;align-self:stretch;margin-left:%dpx;margin-right:%dpx}' % (n, pth, ml + dl, mr + dr))
            done.append("%s box width @%d" % (n, w))
        for n, mt in r.get("gaps") or []:
            part.append(':root body [data-gs-section="%s"]{margin-top:%dpx!important}' % (n, mt))
            done.append("%s gap like the design's @%d" % (n, w))
        for n, pth, fs, k in r.get("shrink") or []:
            if k >= 0.6:
                part.append(':root body [data-gs-section="%s"]%s{font-size:%dpx}' % (n, pth, int(fs * k)))
                done.append("%s words fitted @%d" % (n, w))
        if part: rules.append("@media %s{\n%s\n}" % (q, "\n".join(part)))
        if w == 1440 and r.get("btn"):            # mark buttons (from the desktop render)
            soup = page(site); cands = [b for b in soup.find_all(["a", "button"]) if re.search(r"btn|button|cta", " ".join(b.get("class") or []), re.I)
                                                    and not re.search(r"menu|close|toggle|burger|prev|next|dot|tab|nav|play|filter|chip", " ".join(b.get("class") or []), re.I)]
            for b in soup.find_all(attrs={"data-gs-ico": True}): del b["data-gs-ico"]
            for i, b in enumerate(cands):
                if str(i) in r["btn"]: b["data-gs-ico"] = r["btn"][str(i)]
            h.write_text(str(soup)); done.append("%d icon buttons" % len(r["btn"]))
    t = f.read_text()
    t = re.sub(re.escape(FIT_KEEP[0]) + r".*?" + re.escape(FIT_KEEP[1]) + r"\n?", "", t, flags=re.S)
    f.write_text(t.rstrip() + "\n" + FIT_KEEP[0] + "\n" + FIT_STATIC + ("\n" + "\n".join(rules) if rules else "") + "\n" + FIT_KEEP[1] + "\n")
    return done


def _look_unknown(st):
    """'' when the gs-look comment names only palettes / font pairs from Bilvo's library, else what's wrong."""
    m = re.search(r"gs-look:\s*(\{.*?\})\s*\*/", st, re.S)
    if not m: return "no look record"
    try: L = json.loads(m.group(1))
    except Exception: return "look record unreadable"
    lib = Path(__file__).resolve().parent / "library"
    try:
        pals = {p.get("id") for p in json.loads((lib / "palette/palettes.json").read_text())["palettes"]}
        pairs = {p.get("id") for p in json.loads((lib / "typography/pairs.json").read_text())["pairs"]}
    except Exception: return ""                      # library missing: can't judge, other checks still run
    if not L.get("families") or not L.get("brand"): return "fonts or brand missing"
    if L.get("palette") not in pals | {"customer"}: return "unknown palette %r" % L.get("palette")
    if L.get("fonts") is not None and L.get("fonts") not in pairs: return "unknown font pair %r" % L.get("fonts")
    return ""


def fix_contact(site, said=None):
    """mailto:/tel: links that are still the template's (2026-11-09 hotel: stay@casalumen.pt, +351…): the customer's own
    email/phone when they gave exactly one, else the page's form (else the top). No AI. Returns the number fixed."""
    said = customer_words() if said is None else said
    if not said.strip(): return 0                                           # no chat to compare with: leave it
    digits = re.sub(r"\D", "", said)
    emails = sorted(set(re.findall(r"[\w.+-]+@[\w-]+(?:\.[\w-]+)+", said)))
    phones = sorted(set(re.sub(r"[^\d+]", "", m) for m in re.findall(r"\+?\(?\d[\d\s().-]{6,}\d", said)))
    site = Path(site); f = site / "index.html"; soup = page(site); n = 0
    form = soup.find("form"); fid = ""
    if form:
        fid = form.get("id") or ""
        if not fid:
            p_ = form.find_parent(attrs={"id": True}); fid = p_.get("id") if p_ else ""
    for a in soup.find_all("a", href=True):
        if a.find_parent("template"): continue
        h = a["href"].strip(); low = h.lower()
        if low.startswith("mailto:"):
            e = h[7:].split("?")[0].strip()
            if not e or e.lower() in said.lower(): continue
            a["href"] = ("mailto:" + emails[0]) if len(emails) == 1 else ("#" + fid if fid else "#"); n += 1
        elif low.startswith("tel:"):
            d = re.sub(r"\D", "", h)
            if not d or d in digits or d[-10:] in digits: continue
            a["href"] = ("tel:" + phones[0]) if len(phones) == 1 else ("#" + fid if fid else "#"); n += 1
    if n: f.write_text(str(soup))
    return n


def drop_hidden(site):
    """At the handover the sections left out are deleted for good (2026-11-09: "Those sections should not be there at
    all. Website should be clean."). While building they stay hidden so a later apply can still bring one back. Links to a
    deleted section go too: a menu/footer link is removed, a button elsewhere goes to the page's form (else the top)."""
    site = Path(site); f = site / "index.html"; soup = page(site)
    gone, ids = [], set()
    for el in list(soup.find_all(attrs={"data-gs-section": True})):
        n = el.get("data-gs-section")
        if not el.has_attr("hidden") or n in ("header", "footer") or el.find_parent("template") or el.find_parent(attrs={"hidden": True}): continue
        ids.update(x.get("id") for x in [el] + el.find_all(attrs={"id": True}) if x.get("id"))
        gone.append(n); el.decompose()
        try: L.looks_file(site, "index.html", n).unlink()
        except OSError: pass
    if not gone: return {"deleted": [], "links": 0}
    form = soup.find("form"); fid = ""
    if form:
        fid = form.get("id") or ""
        if not fid:
            p_ = form.find_parent(attrs={"id": True}); fid = p_.get("id") if p_ else ""
    links = 0
    for a in list(soup.find_all("a", href=True)):
        h = a["href"].strip()
        if not h.startswith("#") or h[1:] not in ids: continue
        links += 1
        if a.find_parent(["nav", "header", "footer"]) or a.find_parent(attrs={"data-gs-section": ["header", "footer"]}):
            li = a.find_parent("li"); box = a.parent
            (li if li is not None and len(li.find_all("a")) == 1 else a).decompose()
            # a footer column left with only its title (or a lone "→") goes too (2026-11-09 hotel: "Discover →")
            if li is None and box is not None and box.name in ("div", "ul", "nav") and not box.has_attr("data-gs-section") \
                    and box.find(attrs={"data-gs-section": True}) is None \
                    and not any(re.search(r"[A-Za-z0-9]", x.get_text()) for x in box.find_all(["a", "button", "form", "input"])) \
                    and len(box.get_text(" ", strip=True)) < 40:
                box.decompose()
        else: a["href"] = "#" + fid if fid and fid not in ids else "#"
    f.write_text(str(soup))
    return {"deleted": gone, "links": links}


def ready(site):
    """What's still missing before a Bilvo-own-look site can be handed over (gsquick finish): [] = ready."""
    site = Path(site); out = []
    st = (site / "gs-style.css").read_text(errors="ignore") if (site / "gs-style.css").exists() else ""
    if "gs-look:" not in st: out.append("step a (gsrestyle.py restyle) didn't run")
    elif '"brand": null' in st: out.append("step a: the new colours didn't reach the page (run gsrestyle.py restyle again)")
    else:
        # 2026-11-09: when restyle crashed, the AI once wrote its own look ("harbor-ledger", "redline") — only the tool's own picks pass
        bad = _look_unknown(st)
        if bad: out.append("step a: the look wasn't made by gsrestyle.py (%s). Run `gsrestyle.py restyle` itself; if it fails, stop and "
                           "say so — never write fonts, colours or the look by hand or change Bilvo's tools" % bad)
    try: S = json.loads((gs(site) / "shuffle.json").read_text())
    except Exception: return out + ["step b (gsshuffle.py menu → plan.json → apply) didn't run"]
    out += ["plan: " + p for p in S.get("problems") or []]
    B = S.get("bands") or {}
    if not B or B.get("at", 0) < S.get("at", 0): out.append("step d: run gsshuffle.py bands (after the last apply)")
    elif not B.get("ok") and not B.get("gave_up"): out.append("step d: bands still lists things to fix")
    try:
        if B and (gs(site) / "fill.json").stat().st_mtime > B.get("at", 0) + 1: out.append("step d: run gsshuffle.py bands again (the words changed after it)")
    except OSError: pass
    try: C = json.loads((gs(site) / "contrast.json").read_text())
    except Exception: C = {}
    if not C or C.get("at", 0) < B.get("at", 0): out.append("step d: run gsrestyle.py contrast (after bands)")
    elif C.get("photo") and not C.get("gave_up"): out.append("step d: text on a photo still doesn't read (contrast)")
    return out


if __name__ == "__main__":
    a = sys.argv[1:]
    if len(a) == 2 and a[0] == "menu": print(json.dumps(menu(a[1]), ensure_ascii=False, indent=1))
    elif len(a) == 3 and a[0] == "apply":
        r = apply(a[1], json.loads(Path(a[2]).read_text()))
        print(json.dumps(r, ensure_ascii=False))
        if r["problems"]: sys.exit(1)
    elif len(a) == 2 and a[0] == "bands":
        r = bands(a[1]); print(json.dumps(r))
        msg = []
        if r["missing_photos"]:
            msg.append("These photo spots show no photo: give each one a photo for this business in fill.json photos and apply: "
                       + ", ".join(r["missing_photos"][:20]))
        if r["made_up"]:
            msg.append("Numbers the customer never gave (never invent figures): rewrite these spots as short true words, or give "
                       "the section a layout without numbers: " + ", ".join(r["made_up"][:20]))
        if r.get("too_long_on_phone"):
            msg.append("These words don't fit their space (on a phone, or in a small badge or chip): write a shorter word or phrase in each spot (a badge that held one letter takes one letter) and apply: "
                       + ", ".join(r["too_long_on_phone"][:12]))
        hard = []
        if r.get("leftovers"):
            hard.append("Words from the template's own business are still showing (texts, banners, numbers, form choices): rewrite each "
                        "for THIS business (a dropdown's choices go in fill.json \"choices\": {\"c1\": [...]} — ids from gstemplate.py slots "
                        "\"choices\"; other form words are spots) or hide what doesn't apply, then apply: "
                        + "; ".join(r["leftovers"][:20]))
        if r.get("sideways"):
            hard.append("The page scrolls sideways (must never happen on phone, tablet or desktop): shorten the words or remove the "
                        "item that is too wide (a long form choice, a word that can't wrap): " + "; ".join(r["sideways"][:6]))
        if r.get("cut_off"):
            hard.append("Text is cut off or runs under the next thing: write a shorter word or phrase in each and apply: "
                        + "; ".join(r["cut_off"][:12]))
        if r.get("price_spots"):
            hard.append("Price spots without a price (the customer gave no price for these, and prices are never invented): leave the "
                        "pricing section out of plan.json, or give it a layout without prices, then apply + bands: " + "; ".join(r["price_spots"][:10]))
        if r.get("off_theme_colours") or r.get("off_theme_fonts"):
            hard.append("Colours or fonts that aren't the site's theme (the editor's Style panel can't change them): use the theme's "
                        "variables (var(--gs-…) / the design's own tokens) instead of typed-in colours or font names in gs-style.css, "
                        "then bands: " + "; ".join((r.get("off_theme_colours") or [])[:8] + (r.get("off_theme_fonts") or [])[:6]))
        if r.get("template_photos"):
            hard.append("Photo spots still show the template's own photo (another business): give each one a photo for THIS business "
                        "(gsphotolib.py find, then fill.json photos) and apply: " + "; ".join(r["template_photos"][:12]))
        if r.get("made_up_reviews"):
            hard.append("Customer reviews the customer never gave (never invent a quote or a reviewer's name): leave that section out "
                        "of plan.json, or give it a layout with no quote and no name, then apply + bands: " + "; ".join(r["made_up_reviews"][:10]))
        if r.get("long_headings"):                 # 2026-11-12: a heading never runs to 4 lines
            msg.append("Headings longer than 3 lines (shorten the words in fill.json — same meaning, never a smaller font — and "
                       "apply): " + "; ".join(r["long_headings"][:10]))
        if r.get("empty_cards"):
            msg.append("Cards with a big empty hole (looks unfinished): give the section a layout that suits this much text, or write "
                       "a fuller line in each card, or close the gap with a small CSS change in gs-style.css (tokens only): " + "; ".join(r["empty_cards"][:8]))
        if r.get("overlaps"):
            msg.append("Words run onto a photo or over other words: shorten the words, or fix the spacing with a small CSS change in "
                       "gs-style.css (tokens only), or pick another layout: " + "; ".join(r["overlaps"][:10]))
        if r.get("cropped_photos"):
            msg.append("Photos cut down to a small part of themselves by their spot (the subject may be lost): pick a photo that is "
                       "already about that shape (wide for a wide band), with its subject in the middle, and apply: " + "; ".join(r["cropped_photos"][:8]))
        if r.get("faint_buttons"):
            msg.append("Buttons that don't stand out (faint words, a button the colour of what's behind it, or a button with no "
                       "words): give the button words a colour that reads (gs-style.css, palette tokens), or give the button its words: "
                       + "; ".join(r["faint_buttons"][:8]))
        if r.get("repeated_photos"):
            msg.append("The same photo is shown more than once: give each spot its own photo (gsphotolib.py find with another "
                       "query, then use) and apply: " + "; ".join(r["repeated_photos"][:10]))
        msg = hard + msg
        if r["clash"]:
            msg.append("Two sections in a row share a strong colour: give one of them another layout (or move it) and run apply + bands again: "
                       + "; ".join("%s + %s (%s)" % tuple(c) for c in r["clash"]))
        sh = gs(a[1]) / "shuffle.json"
        try: S = json.loads(sh.read_text())
        except Exception: S = {}
        S["bands_runs"] = int(S.get("bands_runs") or 0) + 1
        S["bands"] = dict(r, at=time.time(), ok=not msg)
        # a few fix rounds at most (2026-11-08: no money spent on checks): after 3 the site goes on, noted
        S["bands"]["gave_up"] = bool(msg) and (S["bands_runs"] >= HARD_ROUNDS or (not hard and S["bands_runs"] >= MAX_ROUNDS))
        S["bands"]["hard"] = bool(hard)
        sh.write_text(json.dumps(S, indent=1))
        if msg and not S["bands"]["gave_up"]: print("\n".join(msg)); sys.exit(1)
        if msg: print("(%d rounds done: going on as it is; noted for the team) " % S["bands_runs"] + " | ".join(msg))
    else: sys.exit(__doc__)
