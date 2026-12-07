"""Reference-screenshot builds (2026-11-17, trial on ONE test workspace: ~/.gsws/exp.json {"refshots": true}).

A tagged library of real website screenshots (library/refshots/<id>/1.webp … N.webp, sliced to screen height so the AI can
really see them; tags in library/refshots/tags.json). For a new home page the AI gets three of them:
  A  = main layout   (same kind of site: how the page is composed)
  A2 = extra layout  (same kind: 1-2 ideas only)
  B  = style         (the whole design system: type, spacing, colour use, radius, buttons, cards, photo treatment, details)
and the brief below, so the result is a new, world-class page that nobody can trace back to any one source.

  pick(business_text, ask=None, recent=())  → {"layout": id, "extra": id, "style": id, "cat": …, "by": "ai"|"words"}
  stage(site_folder, picks)                 → copies the slices into <site>/.grayskills/refs/, writes refs.json
  note(site_folder, picks, mode)            → the builder note the AI gets ("first" = a new site, "home" = a new home page)
"""
import json, os, random, re, shutil, sys, time
from pathlib import Path

LIB = Path(__file__).resolve().parent / "library" / "refshots"
CATS = ("portfolio", "saas", "ecommerce", "local", "business", "agency", "realestate", "health", "food", "education", "travel", "beauty")

CAT_WORDS = {
    "portfolio": r"portfolio|freelanc|designer\b|photographer|illustrator|art director|personal site|my work|creative director|"
                 r"developer portfolio|resume|cv\b|studio of one|filmmaker|videographer|copywriter|architect\b",
    "saas": r"\bsaas\b|software|\bapp\b|platform|dashboard|api\b|startup|\bai\b|tool for|automation|crm|analytics|subscription "
            r"software|b2b|workflow|integration|developer tool|plugin|extension",
    "ecommerce": r"e-?commerce|online (?:shop|store)|web ?shop|shopify|sell(?:ing)? (?:my |our )?products|products? line|brand of|skincare|"
                 r"cosmetics|apparel|clothing|fashion brand|jewel|candles?|coffee beans|merch|d2c|dtc|retail|buy online|"
                 r"handmade goods|furniture brand|homeware",
    "local": r"studio\b|plumb|roof|repair|cleaning|bike shop|florist|local|near me|our shop|electrician|garage|"
             r"locksmith|landscap|gardening|moving company|pet groom",
    "food": r"restaurant|cafe|café|coffee shop|bakery|bar\b|bistro|pizzeria|brewery|winery|catering|food truck|"
            r"kitchen\b|chef|menu|dining|patisserie|deli\b|food brand|drinks? brand",
    "education": r"school|course|academy|tutor|teach|learn|education|university|college|class(?:es)?\b|coach(?:ing)?|"
                 r"training|workshop|bootcamp|kindergarten|preschool|e-?learning",
    "travel": r"hotel|resort|hostel|\binn\b|b&b|guesthouse|villa|retreat|travel|tour\b|tours\b|safari|cruise|"
              r"holiday|vacation|airline|destination|camping|glamping",
    "beauty": r"beauty|salon|barber|hair|nail|makeup|cosmetic|skincare brand|fashion label|fashion brand|stylist|"
              r"lash|brow|aesthetic clinic|perfume|fragrance",
    # Land-book set (2026-11-17: Business, Agency, Real Estate / Architecture, Health — 50 each)
    "business": r"consult|law firm|lawyer|legal|solicitor|accountant|accounting|\btax\b|financ|bank|insurance|wealth|invest|"
                r"advis|b2b service|logistics|recruit|staffing|corporate|company|firm\b|services? business",
    "agency": r"(?<!estate )(?<!travel )(?<!recruitment )(?<!insurance )agency|branding|brand studio|creative studio|design studio|marketing (?:agency|team)|digital studio|web design|"
              r"advertis|production company|media company",
    "realestate": r"real estate|realtor|estate agent|property|properties|homes? for sale|rental|apartments?|architect|"
                  r"architecture|interior design|interiors|construction|builder|developer of|renovat|furniture",
    "health": r"health|clinic|dentist|dental|doctor|medical|physio|therapy|therapist|wellness|yoga|pilates|gym|fitness|"
              r"nutrition|mental|spa\b|massage|care\b|hospital|pharma|skin clinic|chiropract|osteopath",
}


def name_of(row):
    """The website a screenshot is of (2026-11-17: "add name … so that AI don't repeat same website"): the row's
    name, else its id without the number and version ("saas-41-cntrl-2" → "cntrl")."""
    n = (row.get("name") if isinstance(row, dict) else "") or ""
    if not n:
        i = row.get("id", "") if isinstance(row, dict) else str(row or "")
        n = re.sub(r"-\d+$", "", re.sub(r"^[a-z]+-\d+-", "", i))
    return re.sub(r"[^a-z0-9]+", "", n.lower())


LIVE_CACHE = Path.home() / ".gsws" / "refshots_live.json"
LIVE_TTL = 600


def live():
    """The admin's edits (bilvo.io/admin/screenshots, 2026-11-17): live tags + removed sites from the Cloud,
    cached 10 min in the workspace; the last good copy (or nothing) when the Cloud can't be reached."""
    import urllib.request
    try: c = json.loads(LIVE_CACHE.read_text())
    except Exception: c = {}
    if c and time.time() - float(c.get("at") or 0) < LIVE_TTL or os.environ.get("GS_REFSHOTS_LIVE") == "0": return c.get("data") or {}
    try:
        base = os.environ.get("GS_CLOUD") or os.environ.get("WS_RELAY") or "https://bilvo.io"
        req = urllib.request.Request(base.rstrip("/") + "/api/cloud/refshots", headers={"User-Agent": "bilvo-ws"})
        d = json.loads(urllib.request.urlopen(req, timeout=4).read().decode())
        if not isinstance(d.get("tags"), dict): raise ValueError("no tags")
        c = {"at": time.time(), "data": d}
    except Exception:
        c = {"at": time.time(), "data": c.get("data") or {}}         # keep the last good copy; try again in 10 min
    try: LIVE_CACHE.parent.mkdir(parents=True, exist_ok=True); LIVE_CACHE.write_text(json.dumps(c))
    except Exception: pass
    return c["data"]


def tags():
    try: d = json.loads((LIB / "tags.json").read_text())
    except Exception: return []
    rows = [t for t in d if isinstance(t, dict) and (LIB / t.get("id", "-") / "1.webp").is_file()]
    lv = live()
    if lv:
        gone, edits = set(lv.get("removed") or []), lv.get("tags") or {}
        rows = [dict(t, **{k: v for k, v in (edits.get(t["id"]) or {}).items() if v not in (None, "")}) for t in rows if t["id"] not in gone]
    return rows


def guess_cat(text):
    t = (text or "").lower(); best, n = "local", 0
    for c, rx in CAT_WORDS.items():
        k = len(re.findall(rx, t))
        if k > n: best, n = c, k
    return best


# ---------- tone guard (2026-11-17: physio got a barbershop layout + an AI-insurance look, "this design doesn't look good")
LOUD = {"bold", "playful", "quirky", "brutalist", "retro", "punchy", "vibrant", "energetic", "colourful", "colorful", "edgy",
        "experimental", "dramatic", "gothic", "raw", "punk", "loud", "zine", "street", "y2k", "funky", "maximalist", "chaotic"}
CALM = {"calm", "minimal", "clean", "soft", "airy", "quiet", "elegant", "refined", "trustworthy", "natural", "serene", "gentle",
        "professional", "sleek", "premium", "luxury", "understated", "clinical", "approachable", "friendly", "warm"}
NO_FOR_SERIOUS = {"playful", "quirky", "brutalist", "gothic", "punk", "edgy", "experimental", "chaotic", "funky", "zine", "y2k", "retro"}
SERIOUS_RX = (r"clinic|physio|dentist|dental|doctor|medical|health|therapy|therapist|counsel|psycholog|hospital|care home|nursing|"
              r"\blaw\b|lawyer|legal|solicitor|attorney|accountant|accounting|\btax\b|finance|financial|\bbank|insurance|wealth|invest|"
              r"funeral|pharmac|veterinar|surgery|optician|audiolog|chiropract|osteopath")
PLAYFUL_RX = r"\bkids\b|children|\btoys?\b|candy|sweets|party|\bgames?\b|playground|ice cream|bubble tea|skate|tattoo|street food"


def tone_of(text):
    t = (text or "").lower()
    return "serious" if re.search(SERIOUS_RX, t) else "playful" if re.search(PLAYFUL_RX, t) else "any"


def energy(row):
    m = {x.lower() for x in (row.get("mood") or [])}
    return len(m & LOUD) - len(m & CALM)


def is_ours(row): return (row or {}).get("source") == "bilvo"


def fits(business, rows_by_id, p, ours=False):
    """Why a pick is wrong, or "" when it is fine: the look suits the business, layout and look share a mood, 3 different sites."""
    L, X, S = (rows_by_id.get(p.get(k)) for k in ("layout", "extra", "style"))
    if not (L and X and S) or len({p["layout"], p["extra"], p["style"]}) < 3: return "three different library sites are needed"
    if ours and not is_ours(L): return "this time the layout must be one of OUR TEMPLATES (rows marked OURS)"
    if len({name_of(L), name_of(X), name_of(S)}) < 3: return "two picks are the same website (%s): pick three different websites" % name_of(L if name_of(L) in (name_of(X), name_of(S)) else X)
    tone = tone_of(business)
    sm = {x.lower() for x in (S.get("mood") or [])}; lm = {x.lower() for x in (L.get("mood") or [])}
    if tone == "serious":
        if sm & NO_FOR_SERIOUS or energy(S) > 0: return "the look (%s) is too loud for this kind of business" % ", ".join(sorted(sm))
        if lm & {"punk", "gothic", "brutalist", "chaotic"}: return "the layout's own look is too loud for this business"
    if tone == "playful":
        if energy(S) < 0 or sm & {"luxury", "elegant", "corporate", "clinical", "serious", "romantic", "technical", "dark", "cold"}: return "the look is too quiet or formal for a playful business"
        if energy(L) < -1: return "the layout is too quiet for a playful business"
    if abs(energy(L) - energy(S)) > 2: return "the layout (%s) and the look (%s) don't share a mood" % (", ".join(sorted(lm)), ", ".join(sorted(sm)))
    if L.get("style_ok") is False or S.get("style_ok") is False: return "a weak design was picked"
    return ""


def _line(t):
    return "%s | %s | %s | %s | %s | %s | %s%s" % (t["id"], name_of(t), t.get("cat", ""), t.get("niche", "")[:40], t.get("theme", ""),
                                                 ", ".join(t.get("mood") or [])[:50], (t.get("palette") or "")[:40], " | OURS" if is_ours(t) else "")


ASK_SYS = ("You pick website screenshots for a web designer. Answer with ONE JSON object only, no other words: "
           '{"cat": "' + "|".join(CATS) + '", "layout": "<id>", "extra": "<id>", "style": "<id>"}.')


def ask_text(business, rows, recent, why="", ours=False):
    return ("The new website: %s\n\nRules:\n- cat = what kind of site this business needs.\n%s"
            "- layout and extra: two DIFFERENT screenshots of that cat whose page structure suits this business's content; prefer a "
            "layout whose hero gives this business the right first impression.\n"
            "- style: a third screenshot (any cat) whose look fits this business and its customers — a world-class look, never "
            "the same site as layout or extra.\n"
            "- The look must suit THIS business: health, care, legal and money businesses get calm, trustworthy, refined looks "
            "(never playful, quirky, brutalist, retro or loud); kids and fun brands may be playful and bold.\n"
            "- layout and style must share a mood and energy (a loud giant-type layout with a quiet look, or the reverse, fails).\n"
            "- layout, extra and style must be three DIFFERENT websites (the name column): never two screenshots of one site.\n"
            "- Variety: these websites were used recently, don't pick them: %s.\n%s\n"
            "Screenshots (id | website | cat | niche | theme | mood | palette):\n%s" % (
                business.strip()[:1500], ("- THIS TIME the layout MUST be one of OUR TEMPLATES (rows ending in OURS): the one whose page "
                "structure and look best suit this business; extra and style may be any rows.\n") if ours else "", ", ".join(recent) or "none",
                ("- Your last pick was rejected: %s. Pick again.\n" % why) if why else "", "\n".join(_line(t) for t in rows)))


SHORT_MAX = 220            # rows the AI sees per pick (the library has ~770: all of them would cost ~5x per build)


def shortlist(business, rows, seed=None):
    """What the AI picks from: every site of the business's likely kinds (any category its words hit, else the best
    guess) for the layout, plus a varied sample of good looks from every category for the style."""
    t = (business or "").lower()
    hits = {c for c, rx in CAT_WORDS.items() if re.search(rx, t)} or {guess_cat(business)}
    near = [r for r in rows if r.get("cat") in hits]
    rnd = random.Random(seed if seed is not None else len(t))
    rest = [r for r in rows if r.get("cat") not in hits and r.get("style_ok") is not False]
    rnd.shuffle(rest)
    out = near[:SHORT_MAX - 60] + rest[:max(60, SHORT_MAX - len(near))]
    out = out[:SHORT_MAX] if len(out) > SHORT_MAX else out
    have = {r["id"] for r in out}                  # our own templates are always on the list (2026-11-18)
    return out + [r for r in rows if is_ours(r) and r["id"] not in have]


def pick(business, ask=None, recent=(), seed=None, ours=False):
    """ours: this build's layout is one of our own templates (3 builds in 10, ours_turn)."""
    rows = tags(); ids = {t["id"]: t for t in rows}; recent = list(recent or [])
    if len(rows) < 3: return None
    if ours and not any(is_ours(t) for t in rows): ours = False
    used = {name_of(ids[i]) if i in ids else name_of(i) for i in recent}          # recent sites, by website (not by id)
    fresh = [t for t in rows if name_of(t) not in used]
    if len({name_of(t) for t in fresh}) >= 3 and (not ours or any(is_ours(t) for t in fresh)): rows = fresh   # never run the library dry
    ids = {t["id"]: t for t in rows}; recent = sorted(used)
    why = ""
    for _try in range(2 if ask else 0):          # the AI picks; the tone guard checks; one more try with the reason
        try:
            r = ask(ask_text(business, shortlist(business, rows, seed), recent, why, ours), ASK_SYS) or {}
            m = re.search(r"\{.*\}", str(r.get("text") or ""), re.S)
            a = json.loads(m.group(0)) if m else {}
            p = {k: a.get(k) for k in ("layout", "extra", "style")}
            why = fits(business, ids, p, ours)
            if not why:
                return dict(p, cat=a.get("cat") if a.get("cat") in CATS else ids[p["layout"]].get("cat"), by="ai", **({"ours": True} if ours else {}))
        except Exception: why = why or "the answer could not be read"
    # words: same-category layouts, a look that passes the tone guard (the closest-energy look to the layout first)
    rnd = random.Random(seed if seed is not None else time.time())
    cat = guess_cat(business)
    pool = [t["id"] for t in rows if t.get("cat") == cat and t["id"] not in recent] or [t["id"] for t in rows if t.get("cat") == cat] or list(ids)
    mine = [t["id"] for t in rows if is_ours(t) and t.get("cat") == cat] or [t["id"] for t in rows if is_ours(t)]
    for _ in range(60):
        a_, a2 = rnd.sample(pool, 2) if len(pool) > 1 else (pool[0], rnd.choice(list(ids)))
        if ours and mine:
            a_ = rnd.choice(mine)
            if a2 == a_: a2 = rnd.choice([i for i in pool if i != a_] or [i for i in ids if i != a_])
        looks = [i for i in ids if i not in (a_, a2) and i not in recent and not fits(business, ids, {"layout": a_, "extra": a2, "style": i})]
        if looks:
            looks.sort(key=lambda i: (abs(energy(ids[i]) - energy(ids[a_])), ids[i].get("cat") != cat, rnd.random()))
            return dict({"layout": a_, "extra": a2, "style": rnd.choice(looks[:4]), "cat": cat, "by": "words"}, **({"ours": True} if ours and mine else {}))
    a_, a2 = rnd.sample(pool, 2)
    b = rnd.choice([i for i in ids if i not in (a_, a2)])
    return {"layout": a_, "extra": a2, "style": b, "cat": cat, "by": "words"}


ROLE = {"layout": "A-layout", "extra": "A2-extra", "style": "B-style"}
# images shown to the build AI (2026-11-17: "we must keep our AI cost very low"): every image is carried through every
# AI step (~2.5k tokens each, ~20 steps), so the library's written notes (design + layout, made once per site) do the rest
SHOW = {"layout": 1, "extra": 0, "style": 2}


def stage(site, picks):
    """Copy the picked slices into the site (the AI reads files in the site folder) → {role: [relative paths]}."""
    d = Path(site) / ".grayskills" / "refs"          # site = the site folder, or ~/work when the site doesn't exist yet
    if d.exists(): shutil.rmtree(d, ignore_errors=True)
    d.mkdir(parents=True, exist_ok=True); out = {}
    for role, pre in ROLE.items():
        src = LIB / picks[role]; files = sorted(src.glob("*.webp"), key=lambda p: int(p.stem) if p.stem.isdigit() else 99)
        files = files[:SHOW.get(role, 0)] if _notes(picks[role]).get("design") else files    # written notes cover the rest
        out[role] = []
        for f in files:
            dst = d / ("%s-%s.webp" % (pre, f.stem)); shutil.copyfile(f, dst); out[role].append(str(dst))
    (d / "refs.json").write_text(json.dumps({"picks": picks, "files": out, "at": time.time()}, indent=1))
    return out


def _notes(i):
    t = next((x for x in tags() if x["id"] == i), {}) or {}
    return t


BRIEF = """STYLE — from B (B-style-*.webp). Take B's whole DESIGN SYSTEM, not just font and colour:
- Type: a similar font feel (Google Fonts), the same size scale, weights, letter-spacing, line-height, caps/italic habits.
- Spacing: the same section padding, gaps, density and white-space rhythm.
- Colour USE: copy how B distributes colour (which colour is the page, which is ink, how often the accent appears, light/dark
  band rhythm). Change only the primary/accent colour(s) to fit this business. Take NO colours from A or A2.
- Shape and finish: B's corner radius (within the builder's corner rule), borders, outlines, dividers, shadows (or none);
  B's button, link, card, label and photo treatment (crop, frame, masks).
- Special elements (badges, tickets, stickers, tapes, marquees, textures, numbers, doodles): recreate the IDEA with
  something that belongs to THIS business — never the original object.
- B gives the LOOK. Its section shapes and signature layouts stay B's (at most ONE of B's signature moves, re-made for this
  business) — except the hero: see HERO below.

STYLES FIRST — before writing any section, turn B's system into the builder's styles in ONE command (the customer edits
them later in the Styles panel; every section then uses them, nothing hand-set):
  python3 /opt/gsws/gsrefs.py styles <site folder> '{"colors": {"--gs-bg": "#…", "--gs-surface": "#…", "--gs-text": "#…",
    "--gs-brand": "#…", "--gs-on-brand": "#…", "--gs-accent": "#…", "--gs-dark": "#…", "--gs-on-dark": "#…", "<Extra name>": "#…"},
    "fonts": {"heading": "<Google font>:<its weights e.g. 400;600>", "body": "<Google font>:400;500;600"},
    "text": {"h1": {"size": "…px", "weight": "…", "lh": "…", "ls": "…em"}, "h2": {…}, "h3": {…}, "p": {…}, "small": {…},
             "button": {…}, "link": {…}, "Eyebrow": {…, "case": "uppercase"}, "Big number": {…}},
    "sizes": {"Page width": "…px", "Side space": "…px/…px/…px", "Section space": "desktop/tablet/phone px", "Card gap": "…px",
              "Corner · card": "…px", "Corner · image": "…px"}}'
  Measure the numbers from B (scaled to a 1440px-wide page). Every colour pair must read: text on bg, on surface, on brand,
  on dark — AA contrast (4.5:1 body text, 3:1 large text). Then sections use only var(--gs-…), the text styles (h1–h4, p,
  small, buttons and links take them by themselves; an added style is the class gs-ts-u-<name>) and var(--gs-sN) sizes.
  A colour or text look you need later: make it a style first (gslink.py color / text), never hand-set.

STRUCTURE — from A (A-layout-*.webp):
1. First read A's section list (and look at its screenshot) and understand quickly how the whole page is composed: what each
   section does, the story order, the rhythm of big and small, the image/text balance.
2. Plan THIS business's page from ITS content: keep the sections its content can fill, drop the rest, add what it needs.
3. Half kept, half remixed (2026-11-17: "remix around 50% layouts that match with rest of the sections properly";
   "if we let AI remix everything, it creates AI slop"): build about HALF of the sections in A's own shape — same
   arrangement, columns, proportions and rhythm — filled with this business's content. Remix the other half: take their shape
   from A2 or from one of A's other sections, adapted to this content, never an invented layout. Every remixed section must
   sit naturally with the kept ones — same width, spacing, grid and visual weight, so the page reads as one design. HERO: free choice — A's, A2's or B's hero arrangement (you can see all three), whichever suits this business best.
   A COPIED HERO KEEPS ITS IMPACT (2026-11-17: a barbershop's 100px orange statement hero came out as small grey text):
   same headline scale (at most 3 lines — the builder's heading rule: use fewer, shorter words, never smaller type), same weight of colour (a full-colour hero stays full colour, in this business's
   colours), same photo size and placement, same amount of empty space. Only the words, photo and colours change. Never a
   shrunken, safer copy of a bold hero; if this business needs a calmer first screen, pick a calmer hero instead.
   decorative chips or trendy effects.
4. Every section earns its place with a visual: a real photo, a product shot, a drawn mock-up of the product, a chart, a
   map, a big number — not a wall of text and not three plain look-alike boxes in a row. Vary the section shapes down the page.

PHOTOS — every photo shows THIS business's own subject (its products, its place, its people at work). Search the photo
library with exact words for what the photo must show (e.g. "handmade stoneware mug on a table", not "kitchen") and pick by
the descriptions it prints; open (Read) only the hero photo to check it. Anything off-subject (other products, a messy
kitchen, cookware for a pottery shop, a stranger's logo) is rejected — search again with other words, or use a plain
brand-colour panel with a drawn product. The hero photo is the best photo of the main product or service.

WIDTH — one content width for the whole page (the owner: "Content wrapper should be same"): every section's content sits in
the same wrapper — max-width: var(<the "Page width" size style>); margin-inline: auto; padding-inline: var(<"Side space">) —
in every section, header and footer included. Only a full-bleed photo or colour band may run edge to edge (its content still
sits in the wrapper). Narrower content (a centred heading, a FAQ list) sits centred INSIDE that wrapper; never a section
with its own wider or narrower container width.

PHOTO SHAPES — every photo has a fixed shape: aspect-ratio (4/5, 3/4, 1/1, 3/2 or 16/9) with object-fit: cover. Never let a
photo stretch to the height of the text or grid next to it; nothing taller than about one screen.

FORMS — a sign-up, enquiry or booking form is the builder's form block. When it sits in a shared part (the closing CTA band,
the footer), put it in parts/<part>.html itself — the page copy of a shared part is rebuilt from that file, so a form added only
on the page is wiped. Never tell the customer there is a form unless the finish command's page check finds it.

SPACING — one rhythm: the space between sections comes ONLY from the "Section space" size style. No section adds its own
extra top/bottom padding, min-height or empty spacer on top of it; no section ends with a big empty area. Content inside
a section follows B's gaps (the "Card gap" style).

ALWAYS
- What makes it this business's own: its words, photos, colours and B's style. Never reuse any words, names, slogans or
  microcopy seen in the screenshots — every word comes from this business.
- Never invent stats, reviews, awards, client logos or team. Skip a section that needs data the customer didn't give.
- Every section you keep is completely filled: no empty boxes, no placeholders, no labels that mean nothing.
- Grids and rows use the content width on purpose: no narrow centred columns with big empty sides, no uneven rows.
- It must look like a world-class UI designer made it: every scroll and every section should feel designed, every detail
  polished (alignment, spacing, contrast, hierarchy).
- FINISH with ONE command: `python3 /opt/gsws/gsrefs.py finish <site folder>` — it runs the contrast check (fixes the colour
  styles itself), the builder's finish and the page check (content width, photo shapes, words spilling out of their box,
  overlaps, missing forms; tall photos it fixes itself) and prints only what is left. Fix every line in ONE round, run it
  once more, and stop when it prints ALL DONE — never more rounds (cost).
- Your last chat message is for the customer: 2–4 short plain-English lines on what is on their page and what they should
  send or check. Never name tools, files, commands or checks (no "gsrefs", "ALL DONE", "CMS collection", ".json").
- Before you finish, re-read your page section by section against this list and fix anything empty, broken, uneven,
  off-subject, copied or unclear."""


def _spec(i, what):
    t = _notes(i)
    if what == "design":
        d = t.get("design") or {}
        if not d: return "(no written notes: look at its slices) " + (t.get("style_notes") or "")
        return json.dumps(d, ensure_ascii=False)
    lay = t.get("layout2") or t.get("layout") or []
    return "\n".join("  %d. %s" % (k + 1, x) for k, x in enumerate(lay))


def styles_draft(i):
    """B's written design → a ready `gsrefs.py styles` spec (the AI only changes the brand colour and checks the numbers)."""
    d = (_notes(i).get("design") or {}); c = d.get("colors") or {}; f = d.get("fonts") or {}; sp = d.get("spacing") or {}
    px = lambda v, dflt: (re.search(r"\d{2,4}", str(v or "")) or [dflt])[0]
    fam = lambda v: re.sub(r"\s+\d{3}.*$", "", re.split(r"\s*(?:/|,|\bor\b|\()\s*", str(v or ""))[0]).strip()
    out = {"colors": {k2: c.get(k1) for k1, k2 in (("page", "--gs-bg"), ("surface", "--gs-surface"), ("ink", "--gs-text"),
                                                     ("accent", "--gs-brand"), ("dark_band", "--gs-dark")) if c.get(k1)},
           "fonts": {"heading": fam(f.get("heading")), "body": fam(f.get("body"))},
           "sizes": {"Page width": "%spx" % px(sp.get("page_width"), "1240"), "Side space": "%spx" % px(sp.get("side"), "32"),
                     "Section space": "%spx" % px(sp.get("section_gap"), "112"), "Card gap": "%spx" % px(sp.get("card_gap"), "24")}}
    return json.dumps(out, ensure_ascii=False)


def note(site, picks, mode="first"):
    files = stage(site, picks)
    def lst(role): return ", ".join(files[role]) or "(no image: use the written notes)"
    head = ("(Builder note, not from the customer — REFERENCE BUILD (trial). Design this site's home page from three real websites "
            "from Bilvo's library. To keep the build light you get their written notes plus a few screenshots — open ONLY the files "
            "listed here, once each (Read), never the other library files.\n"
            "- A, main layout (%s): %s\n  A's sections, top to bottom:\n%s\n"
            "- A2, extra layout, 1–2 ideas only (%s):\n%s\n"
            "- B, style (%s): %s\n  B's design system: %s\n"
            "  Starting styles from B (change the brand colour for this business, keep the rest unless a number is clearly off): %s\n\n"
            % (_notes(picks["layout"]).get("niche", ""), lst("layout"), _spec(picks["layout"], "layout"),
               _notes(picks["extra"]).get("niche", ""), _spec(picks["extra"], "layout"),
               _notes(picks["style"]).get("niche", ""), lst("style"), _spec(picks["style"], "design"), styles_draft(picks["style"])))
    if mode == "first":
        how = ("HOW TO BUILD: this replaces the Bilvo design / template / own-look steps — never run gsown.py or gs.py, and ignore "
               "\"Start from a template\" and \"Bilvo's own look\" for this site. The folder may hold a template's starter files: "
               "replace them. Follow CLAUDE.md \"Quick build\" steps (step 1 = `python3 /opt/gsws/gsquick.py start <site folder> "
               "--pages 1` on the site's existing folder, or ~/work/<business-name> when there is none yet). Step 2 (style guide) = the "
               "STYLES FIRST command below, then `gsquick.py step <folder> style`; then components, the home page, CMS and photos as "
               "CLAUDE.md says, then FINISH with the one command below (instead of `gsquick.py finish`).\n\n")
    else:
        how = ("HOW TO BUILD: the customer asked for a new home page. Rebuild the home page (index.html, or the page they named) "
               "from these references with the site's real content and facts. Restyle the site's builder styles first with the "
               "STYLES FIRST command below (the shared parts follow, so the site stays one look). Keep every other page working. "
               "Then FINISH with the one command below.\n\n")
    return head + how + BRIEF + ")\n\n"


# the customer asks for a whole new home page in the chat (not a small change)
HOME_RX = re.compile(r"(?i)\b(?:new|fresh|another|different|redesign(?:ed)?|rebuild|remake|redo)\b[^.\n]{0,40}\b(?:home ?page|homepage|landing page|home)\b"
                     r"|\b(?:home ?page|homepage|landing page)\b[^.\n]{0,30}\b(?:redesign|from scratch|again|new design|new look)\b")


def wants_home(words): return bool(HOME_RX.search(words or ""))


RECENT = "refshots_recent.json"


def recent(gdir):
    try: return list(json.loads((Path(gdir) / RECENT).read_text()))[:24]
    except Exception: return []


COUNT = "refshots_count.json"
OURS_EVERY = (2, 5, 8)      # 2026-11-18: 3 builds in every 10 (per customer) get one of our own templates as the layout


def ours_turn(gdir):
    """Is this customer's next reference build one of the 3 in 10 that use our own template? (builds 3, 6 and 9 of every 10)"""
    try: n = int(json.loads((Path(gdir) / COUNT).read_text()).get("n") or 0)
    except Exception: n = 0
    return n % 10 in OURS_EVERY


def remember(gdir, picks):
    try:
        f = Path(gdir) / COUNT
        try: n = int(json.loads(f.read_text()).get("n") or 0)
        except Exception: n = 0
        f.write_text(json.dumps({"n": n + 1}))
    except Exception: pass
    ids = [picks[k] for k in ("layout", "extra", "style")]
    try: (Path(gdir) / RECENT).write_text(json.dumps((ids + [i for i in recent(gdir) if i not in ids])[:24]))
    except Exception: pass


def readable_pair(bg, fg, log=None, name=""):
    """A band colour and its text colour (--gs-dark / --gs-on-dark, --gs-brand / --gs-on-brand) that read (4.5:1). The text
    colour decides: white-ish words -> the band gets darker (same hue); dark words -> lighter. Without a text colour: the
    better of white / near-black."""
    import colorsys, gstheme
    full = lambda c: ("#" + "".join(ch * 2 for ch in c[1:])) if c and len(c) == 4 else c
    bg, fg = full(bg), full(fg)
    ok = lambda c: bool(c) and bool(re.fullmatch(r"#[0-9a-fA-F]{6}", c))
    if not ok(bg): return bg, fg
    if not ok(fg): fg = "#ffffff" if gstheme.contrast(bg, "#ffffff") >= gstheme.contrast(bg, "#14171a") else "#14171a"
    if gstheme.contrast(bg, fg) >= 4.5: return bg, fg
    r, g, b = (int(bg[i:i + 2], 16) / 255 for i in (1, 3, 5)); h, l, s = colorsys.rgb_to_hls(r, g, b)
    step = -0.02 if gstheme.lum(fg) > gstheme.lum(bg) else 0.02; nb = bg
    while gstheme.contrast(nb, fg) < 4.6 and 0.02 < l < 0.98:
        l += step; nb = "#%02x%02x%02x" % tuple(round(x * 255) for x in colorsys.hls_to_rgb(h, l, s))
    if gstheme.contrast(nb, fg) < 4.5: fg = "#ffffff" if gstheme.contrast(bg, "#ffffff") >= gstheme.contrast(bg, "#14171a") else "#14171a"; nb = bg
    if log is not None: log.append("%s %s -> %s so its words (%s) read" % (name, bg, nb, fg))
    return nb, fg


def styles(site, spec):
    """Styles first (2026-11-17: "we build the Typography, colors, spacing first so that we can use them as styles in
    builder"): B's design system becomes the site's builder styles BEFORE any section is written.
      spec = {"colors": {"--gs-bg": "#…", "--gs-text": "#…", … any role, or a new "Name": "#hex"},
              "fonts": {"heading": "Instrument Serif:400", "body": "Inter:400;500;600"}  (Google Fonts; only weights it has),
              "text": {"h1": {"size": "64px", "weight": "500", "lh": "1.05", "ls": "-0.02em"}, "h2": …, "h3": …, "p": …,
                       "small": …, "button": …, "link": …, "<Added name>": {…}},
              "sizes": {"Page width": "1240px", "Side space": "24px", "Section space": "112px/88px/64px", "<Name>": "16px"}}
    Template leftovers (colour styles no page uses) are removed. → a short summary of the style system."""
    import gstheme
    site = Path(site); t = gstheme.read_theme(site); vars_ = dict(t["vars"]); labels = dict(t["labels"]); out = []
    roles = dict(gstheme.ROLES + gstheme.FONT_ROLES)
    hexrx = re.compile(r"#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{6})")
    used = ""
    for f in list(site.glob("*.html")) + list(site.glob("parts/*.html")) + list(site.glob("*.css")):
        if f.name not in ("theme.css",): used += f.read_text(errors="ignore")
    for k in [k for k in vars_ if re.fullmatch(r"--gs-c\d+", k)]:          # a template's leftover colour styles
        if "var(%s)" % k not in used and "var(%s," % k not in used: vars_.pop(k); labels.pop(k, None); out.append("removed unused " + k)
    n = max([int(re.sub(r"\D", "", k) or 0) for k in vars_ if re.fullmatch(r"--gs-c\d+", k)] + [0])
    for k, v in (spec.get("colors") or {}).items():
        v = str(v).strip()
        if not (hexrx.fullmatch(v) or v.startswith("color-mix(")): continue
        if k in roles: vars_[k] = v
        else:
            n += 1; key = "--gs-c%d" % n; vars_[key] = v; labels[key] = str(k)[:30]; out.append("colour style %s = %s (%s)" % (key, v, k))
    for bgk, fgk in (("--gs-dark", "--gs-on-dark"), ("--gs-brand", "--gs-on-brand")):   # every band/button reads (2026-11-18)
        try: vars_[bgk], vars_[fgk] = readable_pair(vars_.get(bgk), vars_.get(fgk), out, bgk)
        except Exception: pass
    fn = spec.get("fonts") or {}
    imports = list(t["imports"])
    for role, k in (("heading", "--gs-font-heading"), ("body", "--gs-font-body")):
        f = str(fn.get(role) or "").strip()
        if not f: continue
        w = "400;500;600;700"
        if ":" in f: f, w = f.split(":", 1); f = f.strip(); w = re.sub(r"[^0-9;]", "", w) or "400"   # "Instrument Serif:400"
        fam = f.split(",")[0].strip().strip('"\'')[:60]
        vars_[k] = f if "," in f else '"%s", %s' % (fam, "Georgia, serif" if re.search(r"(?i)serif|fraunces|garamond|playfair|lora|baskerville|caslon|didone|bodoni|instrument serif|newsreader|crimson|cormorant", fam) and not re.search(r"(?i)sans", fam) else "system-ui, sans-serif")
        url = "https://fonts.googleapis.com/css2?family=%s:wght@%s&display=swap" % (fam.replace(" ", "+"), w)
        if not any(("family=" + fam.replace(" ", "+")) in i for i in imports): imports.append(url)
    text = dict(t.get("text") or {})
    for k, props in (spec.get("text") or {}).items():
        if not isinstance(props, dict): continue
        key = k if k in gstheme.TEXT_SEL else "u-" + (re.sub(r"[^a-z0-9]+", "-", k.lower()).strip("-")[:30] or "style")
        cur = dict(text.get(key) or {}); cur.update(props)
        if key.startswith("u-"): cur["name"] = k[:30]
        text[key] = cur
    for h_ in ("h1", "h2", "h3", "h4"):         # even heading lines, no lonely last word (2026-11-17: "use text balance on
        text.setdefault(h_, {}).setdefault("wrap", "balance")    # headings") — a text style, so the Style panel can change it
    text = gstheme.clean_text(text)
    sizes = t.get("sizes")
    if spec.get("sizes") and spec.get("_fresh_sizes"):       # gscompose: exactly these sizes, --gs-s1… in the order given
        sz = {}
        for k_, (name, v) in enumerate(spec["sizes"].items(), 1):
            parts_ = [x.strip() for x in str(v).split("/")]
            d = {"name": str(name)[:30], "v": parts_[0], "for": "width" if re.search(r"(?i)width", name) else "corner" if re.search(r"(?i)corner|radius", name) else "space"}
            if len(parts_) > 1: d["tablet"] = parts_[1]
            if len(parts_) > 2: d["phone"] = parts_[2]
            sz["--gs-s%d" % k_] = d
        sizes = gstheme.clean_sizes({"sizes": sz, "frozen": {}})
    elif spec.get("sizes") and sizes is not None:
        sz = dict(sizes.get("sizes") or {})
        byname = {str(d.get("name", "")).lower(): k for k, d in sz.items()}
        for name, v in spec["sizes"].items():
            parts = [x.strip() for x in str(v).split("/")]
            k = byname.get(str(name).lower())
            if not k:
                i = 1
                while "--gs-s%d" % i in sz: i += 1
                k = "--gs-s%d" % i; sz[k] = {"name": str(name)[:30], "for": "space"}
            d = dict(sz[k]); d["v"] = parts[0]
            if len(parts) > 1: d["tablet"] = parts[1]
            if len(parts) > 2: d["phone"] = parts[2]
            sz[k] = d
        sizes = gstheme.clean_sizes(dict(sizes, sizes=sz))
    gstheme.write_theme(site, vars_, labels, imports, text, sizes)
    t2 = gstheme.read_theme(site)
    out.append("colours: " + ", ".join("%s %s" % (k, v) for k, v in t2["vars"].items() if not k.startswith("--gs-font")))
    out.append("text styles: " + ", ".join("%s %s" % (k, d.get("size", "")) for k, d in (t2.get("text") or {}).items() if isinstance(d, dict)))
    if t2.get("sizes"): out.append("size styles: " + ", ".join("%s=%s" % (d.get("name"), d.get("v")) for d in (t2["sizes"].get("sizes") or {}).values()))
    out.append("Text styles apply by themselves to h1-h4, p, small, buttons and links; an added style is the class gs-ts-u-<name>. "
               "Sizes: use var(--gs-sN) (or the design variables theme-sizes.css points at them).")
    return "\n".join(out)


def check(site, page="index.html", fix=False, fixed=None):
    """The builder's own page checker (gspagecheck.check: made-up reviews, price spots, template photos, overlaps, empty
    cards, cropped photos, faint buttons, hand-set colours/fonts, long headings) + its layout measures (content width on the
    "Page width" size style, photo shapes, words spilling out of their box, missing forms, forms wiped by shared parts).
    → list of lines to fix ([] = ok)."""
    import gspagecheck
    site = Path(site); out = []
    if fix:
        try: gspagecheck.fit_short_headings(site, page, fixed)
        except Exception: pass
    try:
        full = gspagecheck.check(site)
        NAMES = {"price_spots": "price spot", "made_up_reviews": "made-up review", "template_photos": "template photo",
                 "empty_cards": "empty card", "overlaps": "overlap", "cropped_photos": "cropped photo", "faint_buttons": "faint button",
                 "colours": "hand-set colour", "fonts": "hand-set font", "long_headings": "long heading"}
        for key, label in NAMES.items():
            out += ["%s: %s" % (label, x) for x in (full.get(key) or [])]
    except Exception as e: out.append("(page checker skipped: %s)" % repr(e)[:80])
    try: out += gspagecheck.layout_measures(site, page, fix=fix, fixed=fixed)
    except Exception as e: out.append("(layout check skipped: %s)" % repr(e)[:80])
    seen = set(); res = []
    for x in out:
        k2 = x.split(": ", 1)[-1]
        if k2 not in seen: seen.add(k2); res.append(x)
    return res[:30]


SCRIM_JS = r"""(()=>{const want=__SPOTS__,o={};for(const sp of want){const sec=document.querySelector('[data-gs-section="'+sp.section+'"]');if(!sec)continue;
  const el=[...sec.querySelectorAll('h1,h2,h3,p,span,a,li')].find(e=>(e.innerText||'').includes(sp.text.slice(0,25)))||sec.querySelector('h1,h2,p');if(!el)continue;
  const m=getComputedStyle(el).color.match(/[\d.]+/g)||[0,0,0];const L=(0.2126*m[0]+0.7152*m[1]+0.0722*m[2])/255;o[sp.section]=L}return JSON.stringify(o)})()"""


def scrim(site, spots, level=0):
    """Text that doesn't read on its photo (2026-11-17 leather shop hero, the owner: "Yes, fix it"): light words → the photos in
    that section get darker, dark words → lighter. One CSS block in site.css, no AI; stronger on a second call."""
    import gsshuffle
    site = Path(site); css = site / "site.css"
    names = [str(p.get("section") or "").replace('"', "") for p in spots if p.get("section")]
    if not names or not css.exists(): return False
    try: lum = gsshuffle.render(site / "index.html", SCRIM_JS.replace("__SPOTS__", json.dumps([{"section": n, "text": str(p.get("text") or "")} for n, p in zip(names, spots)])), 1440) or {}
    except Exception: lum = {}
    t = css.read_text(errors="ignore")
    old = re.findall(r'\[data-gs-section="([^"]+)"\] :is\(img,picture,video\)\{filter:brightness\(([\d.]+)\)', t)
    prev = {k: float(v) for k, v in old}
    rules = dict(prev)
    for n in names:
        light = float(lum.get(n, 1)) > 0.5
        b = prev.get(n)
        if light: rules[n] = round((b if b and b < 1 else 0.75) - 0.15, 2)          # 0.6, then 0.45
        else: rules[n] = round((b if b and b > 1 else 1.15) + 0.15, 2)              # 1.3, then 1.45
        rules[n] = min(1.6, max(0.35, rules[n]))
    t = re.sub(r"\n*/\* gs photo tone \(gsrefs\) \*/\n.*?/\* end photo tone \*/\n?", "\n", t, flags=re.S)
    css.write_text(t.rstrip() + "\n\n/* gs photo tone (gsrefs) */\n" + "".join(
        '[data-gs-section="%s"] :is(img,picture,video){filter:brightness(%s)%s}\n' % (n, v, "" if v < 1 else " saturate(.85)")
        for n, v in sorted(rules.items())) + "/* end photo tone */\n")
    return True


POLISH_JS = r"""(()=>{const rgb=c=>(c.match(/[\d.]+/g)||[0,0,0,0]).map(Number);
const lum=c=>{const v=rgb(c).slice(0,3).map(x=>{x/=255;return x<=.03928?x/12.92:Math.pow((x+.055)/1.055,2.4)});return .2126*v[0]+.7152*v[1]+.0722*v[2]};
const con=(a,b)=>{const x=lum(a),y=lum(b);return (Math.max(x,y)+.05)/(Math.min(x,y)+.05)};
const bgOf=e=>{for(;e;e=e.parentElement){const c=getComputedStyle(e).backgroundColor,a=rgb(c);if(a.length<4||a[3]>.5)return c}return 'rgb(255,255,255)'};
const brand=getComputedStyle(document.documentElement).getPropertyValue('--gs-brand').trim();const pr=document.createElement('i');pr.style.color=brand||'#000';document.body.appendChild(pr);const brandRGB=getComputedStyle(pr).color;pr.remove();
const forms=[];for(const f of document.querySelectorAll('form.gs-form')){const sec=f.closest('[data-gs-section]')||f.parentElement;const h=sec.querySelector('h1,h2,h3');
  const sr=sec.getBoundingClientRect(),fr=f.getBoundingClientRect(),cx=sr.left+sr.width/2;let centre=false;
  if(h){const hs=getComputedStyle(h),hr=h.getBoundingClientRect();centre=(hs.textAlign=='center'||Math.abs(hr.left+hr.width/2-cx)<24)&&Math.abs(fr.left+fr.width/2-cx)>40&&fr.width<sr.width*.75&&hr.top<fr.top}
  const bg=bgOf(f),ink=getComputedStyle(f).color,btn=f.querySelector('button,[type=submit]');
  forms.push({id:f.dataset.gsId||'',centre,mode:con(brandRGB,bg)>=3?'brand':'invert',bad:btn?con(getComputedStyle(btn).backgroundColor,bg)<3||con(getComputedStyle(btn).backgroundColor,brandRGB)>2.2:false})}
const secs=[...document.querySelectorAll('[data-gs-section]')].filter(s=>!s.parentElement.closest('[data-gs-section]'));const box=s=>{let t=1e9,b=-1e9;for(const e of s.querySelectorAll('*')){if(e.children.length&&e.tagName!='svg')continue;const q=e.getBoundingClientRect();if(q.height<2||q.width<2)continue;t=Math.min(t,q.top);b=Math.max(b,q.bottom)}return [t,b]};
const gaps=[];for(let i=1;i<secs.length;i++){const a=secs[i-1],b=secs[i];if(!b.dataset.gsSection||b.dataset.gsSection=='header')continue;const ca=getComputedStyle(a),cb=getComputedStyle(b);
  if(ca.backgroundImage!='none'||cb.backgroundImage!='none'||ca.backgroundColor!=cb.backgroundColor&&bgOf(a)!=bgOf(b))continue;const A=box(a),B=box(b);const g=B[0]-A[1];
  if(g>190&&b.dataset.gsSection!='footer'&&document.querySelectorAll('[data-gs-section="'+b.dataset.gsSection+'"]').length==1)gaps.push({sec:b.dataset.gsSection,gap:Math.round(g),pt:parseFloat(cb.paddingTop)})}
const h1=document.querySelector('h1'),h1px=h1?parseFloat(getComputedStyle(h1).fontSize):0,want=Math.round(Math.max(32,h1px*.5)),small={};
if(h1px>=48)for(const h of document.querySelectorAll('[data-gs-section] h2')){const s=h.closest('[data-gs-section]').dataset.gsSection;if(s=='header'||s=='footer'||/gs-ts-u-/.test(h.className))continue;
  if(parseFloat(getComputedStyle(h).fontSize)<want*.8)small[s]=want}
const W=document.documentElement.clientWidth,spill=[];if(document.documentElement.scrollWidth>W+2)for(const e of document.querySelectorAll('[data-gs-section] *')){const r=e.getBoundingClientRect();
  if(r.right>W+2&&r.width<W&&getComputedStyle(e).position!='fixed'&&!e.closest('[class*="marquee"],[class*="ticker"],[class*="slider"],[class*="carousel"]')&&!(e.parentElement&&e.parentElement.getBoundingClientRect().right>W+2))spill.push({id:e.dataset.gsId||'',sec:e.closest('[data-gs-section]').dataset.gsSection,pcls:[...(e.parentElement||document.body).classList].filter(c=>/^[a-z][\w-]{0,30}$/.test(c)&&!/^gse-/.test(c))[0]||'',tag:e.tagName.toLowerCase(),cls:[...e.classList].filter(c=>/^[a-z][\w-]{0,30}$/.test(c)&&!/^gse-/.test(c))[0]||'',over:Math.round(r.right-W)})}
const tok=n=>{const v=getComputedStyle(document.documentElement).getPropertyValue(n).trim();if(!v)return null;const i=document.createElement('i');i.style.color=v;document.body.appendChild(i);const c=getComputedStyle(i).color;i.remove();return c};
const inks=[['var(--gs-text)',tok('--gs-text')],['var(--gs-on-dark)',tok('--gs-on-dark')],['#ffffff','rgb(255, 255, 255)'],['#14171a','rgb(20, 23, 26)']].filter(x=>x[1]);
const onPhoto=e=>{for(let a=e;a;a=a.parentElement){const cs=getComputedStyle(a);if(cs.backgroundImage!='none')return true;if(a.matches('[data-gs-section]'))break;
  if([...a.children].some(k=>(k.tagName=='IMG'||k.tagName=='VIDEO'||k.tagName=='PICTURE')&&getComputedStyle(k).position=='absolute'))return true}return false};
const faint=[],seenF=new Set();for(const e of document.querySelectorAll('[data-gs-section] h1,[data-gs-section] h2,[data-gs-section] h3,[data-gs-section] h4,[data-gs-section] p,[data-gs-section] li,[data-gs-section] span,[data-gs-section] small,[data-gs-section] label,[data-gs-section] blockquote')){
  if(!e.offsetParent||!(e.textContent||'').trim()||e.closest('button,a.btn,[class*="btn"],form,[data-gs-embed]'))continue;if(![...e.childNodes].some(n=>n.nodeType==3&&n.textContent.trim()))continue;
  const cs=getComputedStyle(e);if(+cs.opacity<.3||rgb(cs.color)[3]===0)continue;const fs=parseFloat(cs.fontSize),big=fs>=24||fs>=18.6&&+cs.fontWeight>=700,need=big?3:4.5;
  const bg=bgOf(e);if(con(cs.color,bg)>=need-.05||onPhoto(e))continue;const best=inks.map(x=>[x[0],con(x[1],bg)]).sort((a,b)=>b[1]-a[1])[0];if(!best||best[1]<need)continue;
  const sec=e.closest('[data-gs-section]').dataset.gsSection,cls=[...e.classList].filter(c=>/^[a-z][\w-]{0,30}$/.test(c))[0]||'';const key=(e.dataset.gsId||'')+'|'+sec+'|'+e.tagName+'|'+cls;
  if(seenF.has(key))continue;seenF.add(key);faint.push({id:e.dataset.gsId||'',sec,tag:e.tagName.toLowerCase(),cls,ink:best[0]})}
return JSON.stringify({forms,gaps,small,spill,faint,wide:document.documentElement.scrollWidth>W+2})})()"""


def polish(site):
    """Free finishing touches from what the page really shows at 1440 (2026-11-17 test builds: "Yes, fix them"):
    - a form under a centred heading is centred too, and its button takes the brand colour (or the section's own ink,
      inverted, when the brand doesn't stand out on that band) instead of the form maker's default dark blue;
    - two neighbouring sections on the same background don't stack two full paddings (the hotel's empty gaps): the
      second one's top space shrinks so the blank between them is ~180px.
    One CSS block in site.css. → list of what changed."""
    import gsshuffle
    site = Path(site); css = site / "site.css"
    if not css.exists() or not (site / "index.html").exists(): return []
    t0 = css.read_text(errors="ignore")          # measure the page as built (a second run must not see its own fixes)
    css.write_text(re.sub(r"\n*/\* gs polish \(gsrefs\) \*/\n.*?/\* end polish \*/\n?", "\n", t0, flags=re.S))
    try: m = gsshuffle.render(site / "index.html", POLISH_JS, 1440) or {}
    except Exception: return []
    if isinstance(m, str):
        try: m = json.loads(m)
        except Exception: m = {}
    rules, did = [], []
    for f in m.get("forms") or []:
        sel = '.gs-form[data-gs-id="%s"]' % f["id"] if re.fullmatch(r"[a-z0-9]{3,12}", f.get("id") or "") else None
        if not sel: continue
        if f.get("centre"):
            rules.append("%s{margin-inline:auto}%s .gs-form-btn{align-self:center}" % (sel, sel)); did.append("form centred")
        if f.get("mode") == "brand":            # the brand stands out on this band: the button is the brand's
            rules.append("%s{--gs-form-accent:var(--gs-brand)}%s .gs-form-btn--plain{color:var(--gs-on-brand)}" % (sel, sel))
        else:                                   # it doesn't (a brand-coloured band): the band's own ink, inverted
            rules.append("%s .gs-form-btn--plain{background:var(--gs-on-brand,#fff);color:var(--gs-brand,#111)}" % sel)
        did.append("form button in brand colours")
    for g in m.get("gaps") or []:
        if not re.fullmatch(r"[\w-]{1,40}", g.get("sec") or ""): continue
        new = max(40, round(g["pt"] - (g["gap"] - 150)))         # ~150px of blank between two same-colour sections
        if new < g["pt"] - 8:
            rules.append('@media (min-width:900px){[data-gs-section="%s"]{padding-top:%dpx}}' % (g["sec"], new))
            did.append("less empty space above %s" % g["sec"])
    for sec, px in (m.get("small") or {}).items():   # a section heading never body-sized under a big h1 (hotel: 24px under 64px);
        if re.fullmatch(r"[\w-]{1,40}", sec):        # only the small ones, on desktop — a one-off giant heading keeps its size
            rules.append('@media (min-width:900px){[data-gs-section="%s"] h2:not([class*="gs-ts-u-"]){font-size:%dpx !important}}' % (sec, int(px)))
            did.append("bigger heading in %s" % sec)
    for sp in (m.get("spill") or [])[:12]:          # a photo/box past the right edge (2026-11-17 rescue test: a cat photo 352px out,
        sel = ('[data-gs-id="%s"]' % sp["id"]) if re.fullmatch(r"[a-z0-9]{3,12}", sp.get("id") or "") else (
            '[data-gs-section="%s"] %s.%s' % (sp["sec"], sp.get("tag") or "", sp["cls"]) if re.fullmatch(r"[\w-]{1,40}", sp.get("sec") or "")
            and re.fullmatch(r"[a-z][\w-]{0,30}", sp.get("cls") or "") and re.fullmatch(r"[a-z0-9]{1,10}", sp.get("tag") or "") else "")
        if sel:                                      # the whole page scrolled sideways): back inside its column
            rules.append("%s{max-width:100%%;box-sizing:border-box;margin-right:0;right:auto;min-width:0}" % sel)
            if re.fullmatch(r"[a-z][\w-]{0,30}", sp.get("pcls") or "") and re.fullmatch(r"[\w-]{1,40}", sp.get("sec") or ""):
                # a flex/grid row that won't let its pieces shrink (photo pairs): every piece may shrink to fit
                rules.append('[data-gs-section="%s"] .%s{min-width:0;max-width:100%%}[data-gs-section="%s"] .%s>*{min-width:0;flex-shrink:1}' % (sp["sec"], sp["pcls"], sp["sec"], sp["pcls"]))
            did.append("pulled %s back inside the page" % sp.get("sec"))
    for fa in (m.get("faint") or [])[:30]:          # words that still don't read on their band (2026-11-18 Larch Dental: a dark
        ink = fa.get("ink") or ""                    # heading on a black band): the readable ink for that spot only
        if ink not in ("var(--gs-text)", "var(--gs-on-dark)", "#ffffff", "#14171a"): continue
        sel = ('[data-gs-id="%s"]' % fa["id"]) if re.fullmatch(r"[a-z0-9]{3,12}", fa.get("id") or "") else (
            '[data-gs-section="%s"] %s%s' % (fa["sec"], fa.get("tag") or "", ("." + fa["cls"]) if fa.get("cls") else "")
            if re.fullmatch(r"[\w-]{1,40}", fa.get("sec") or "") and re.fullmatch(r"[a-z0-9]{1,10}", fa.get("tag") or "")
            and re.fullmatch(r"([a-z][\w-]{0,30})?", fa.get("cls") or "") else "")
        if sel: rules.append("%s{color:%s !important}" % (sel, ink)); did.append("readable words in %s" % fa.get("sec"))
    if m.get("wide"):                                # never a sideways-scrolling page (full-bleed bands stay full width)
        rules.append("html,body{overflow-x:clip}")
    t = css.read_text(errors="ignore")
    t = re.sub(r"\n*/\* gs polish \(gsrefs\) \*/\n.*?/\* end polish \*/\n?", "\n", t, flags=re.S)
    if rules: t = t.rstrip() + "\n\n/* gs polish (gsrefs) */\n" + "\n".join(rules) + "\n/* end polish */\n"
    css.write_text(t)
    return did


def finish(site):
    """One step instead of three AI steps (cost): contrast fix → builder finish → page check. → (done, text)"""
    import subprocess
    site = Path(site); T = str(Path(__file__).resolve().parent) + "/"; lines = []
    r = subprocess.run([sys.executable, T + "gsrestyle.py", "contrast", str(site)], capture_output=True, text=True, timeout=900)
    spots = []
    try: spots = next((json.loads(x) for x in r.stdout.splitlines() if x.lstrip().startswith("{")), {}).get("photo") or []
    except Exception: spots = []
    for _try in range(2):                      # words on a busy photo: tone the photo down/up behind them (free) and check again
        if not (spots and scrim(site, spots)): break
        r = subprocess.run([sys.executable, T + "gsrestyle.py", "contrast", str(site)], capture_output=True, text=True, timeout=900)
        try: spots = next((json.loads(x) for x in r.stdout.splitlines() if x.lstrip().startswith("{")), {}).get("photo") or []
        except Exception: spots = []
    tail = [x for x in (r.stdout + r.stderr).splitlines() if x.strip() and not x.lstrip().startswith("{")]
    if r.returncode or any("doesn't read" in x for x in tail): lines += ["contrast: " + x for x in tail[-6:]]
    r = subprocess.run([sys.executable, T + "gsquick.py", "finish", str(site)], capture_output=True, text=True, timeout=1500)
    out = (r.stdout + r.stderr).strip(); handed = "HANDED OVER" in out
    try: polish(site)                           # after the builder finish made the forms: forms, doubled gaps, small
    except Exception as e: print("[polish]", repr(e)[:120], flush=True)      # headings, measured on the real page (free)
    if not handed: lines += ["finish: " + x for x in out.splitlines()[-25:] if x.strip()]
    fixed = []; pc = check(site, fix=True, fixed=fixed)
    lines += pc
    # cost cap (2026-11-17 "keep our AI cost very low"; one shop build spent 66 AI steps chasing warnings): the AI gets
    # ONE round of fixes; the second run hands over with whatever is left noted, never a third round
    rf = site / ".grayskills" / "refs" / "finish.json"
    try: runs = int(json.loads(rf.read_text()).get("runs") or 0) + 1
    except Exception: runs = 1
    try: rf.parent.mkdir(parents=True, exist_ok=True); rf.write_text(json.dumps({"runs": runs, "left": lines[:30], "at": time.time()}))
    except Exception: pass
    note_ = ("(fixed by code: %s)\n" % "; ".join(fixed)) if fixed else ""
    if handed and not lines: return True, note_ + "ALL DONE (HANDED OVER, page check OK)"
    if handed and runs >= 2:
        return True, note_ + "ALL DONE (HANDED OVER). Left as it is (round limit) — mention only real problems to the customer in one line:\n" + "\n".join(lines[:8])
    return False, note_ + "Fix these in ONE round (edit everything, then run this command once more):\n" + "\n".join(lines) + (
        "\n(builder finish: HANDED OVER)" if handed else "")


if __name__ == "__main__":                      # python3 gsrefs.py pick "<business>"   (word picker, for tests)
    import sys
    if len(sys.argv) > 2 and sys.argv[1] == "pick": print(json.dumps(pick(" ".join(sys.argv[2:])), indent=1))
    elif len(sys.argv) > 3 and sys.argv[1] == "styles":
        raw = sys.argv[3]
        try: spec = json.loads(Path(raw).read_text() if not raw.lstrip().startswith("{") else raw)
        except Exception as e: sys.exit("styles: give the spec as JSON (or a .json file): %s" % e)
        print(styles(sys.argv[2], spec))
    elif len(sys.argv) > 2 and sys.argv[1] == "finish":
        ok, txt = finish(sys.argv[2]); print(txt); sys.exit(0 if ok else 1)
    elif len(sys.argv) > 2 and sys.argv[1] == "check":
        r = check(sys.argv[2], sys.argv[3] if len(sys.argv) > 3 else "index.html")
        print("\n".join(r) if r else "PAGE CHECK OK"); sys.exit(1 if r else 0)
