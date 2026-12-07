"""Template build (2026-10-30, trial): the site starts from the template that fits the business (the gateway picked
it: .grayskills/tplbuild.json), the AI fills it (gstemplate.py), restructures about half of its sections in the template's
own style, builds only the sections the customer asked for that it lacks, then the original Bilvo review steps run on it
(gs.py with the template's style: checks, section reviews, photo gate, hero gate, page critic, Design Director, handover).

  python3 /opt/gsws/gstplbuild.py style <site>                  checks .grayskills/style-notes.md (the style's guidelines, noted)
  python3 /opt/gsws/gstplbuild.py order <site> '<json>'         the story order from the content plan; moves the sections into it
  python3 /opt/gsws/gstplbuild.py brand <site> [--colors "#hex,#hex"] [--fonts "Head / Body"]   this build's own colours + fonts
  python3 /opt/gsws/gstplbuild.py hero <site> [--render <hero-content.json>]   the hero from the Bilvo hero library
  python3 /opt/gsws/gstplbuild.py plan <site>                   after those: which sections to restructure / build new + the rules
  python3 /opt/gsws/gstplbuild.py lock <site>                   the style lock + the restructure check (fix every line it prints)
  python3 /opt/gsws/gstplbuild.py precheck <site>               the code checks before the original Bilvo review steps
  python3 /opt/gsws/gstplbuild.py ready <site>                  what's left before gsquick.py finish ("" = ready)

Style lock: theme.css / theme-links.css never change after the plan; the template's stylesheets only grow (new rules at
their end, never an edit of an old rule); the new rules take colours and fonts only from the theme (var(--…)) and set no
font-family or font-size of their own. A rule that truly needs one says why on the same line: /* needed: … */ (3 at most).
"""
import difflib, hashlib, json, os, random, re, subprocess, sys, time
from pathlib import Path

sys.path.insert(0, str(Path(__file__).parent))
# 2026-10-30: "around 70-80% of the website must have fresh sections (can be redesigned or new)". A FRESH section is
# restructured or replaced by a new one, whichever the site needs; at most ~25-30% stays as the template has it.
SHARE = 0.75          # of the template's sections, marked FRESH in the plan
FRESH_MIN = 0.70      # of the final page's sections that must be fresh (restructured, new, the library hero)
MAX_NEEDED = 3
LIB = Path(__file__).parent / "library"
ALWAYS = ("services", "cta")          # always restructured (2026-10-30: the major sections change on every build)
# the colour palettes and font pairs a parent category draws from (library/palettes.json, library/pairs.json tags)
LOOKS = {   # per parent category: palette tags, font tags, font tags to avoid, heading kinds allowed, the palette engine's niche words
    "home-services": {"palette": {"trades", "construction", "roofing", "renovation", "builder", "solar", "repair", "home"},
                      "fonts": {"construction", "friendly", "trustworthy", "bold", "logistics", "automotive", "warm", "energetic", "trades", "sturdy"},
                      "no_fonts": {"editorial", "luxury", "elegant", "kids", "playful", "loud"}, "kinds": ("sans",), "niche": "home services trades"},
    "professional-services": {"palette": {"consulting", "law", "legal", "accounting", "professional", "finance", "hr", "recruiting", "trustworthy"},
                      "fonts": {"consulting", "legal", "law", "professional", "trustworthy", "serious", "editorial", "classic", "premium"},
                      "no_fonts": {"kids", "playful", "loud", "fun", "games"}, "kinds": ("sans", "serif"), "niche": "professional services consulting"},
    "agency": {"palette": {"agency", "marketing", "creative", "design", "growth", "bold", "ai"},
               "fonts": {"agency", "marketing", "creative", "design", "modern", "bold", "studio", "startup"},
               "no_fonts": {"kids", "playful", "legal"}, "kinds": ("sans", "serif"), "niche": "agency marketing"},
    "creative": {"palette": {"creative", "design", "portfolio", "art", "photography", "gallery", "architecture"},
                 "fonts": {"creative", "design", "studio", "editorial", "art", "distinctive", "architecture"},
                 "no_fonts": {"kids", "playful", "legal"}, "kinds": ("sans", "serif"), "niche": "creative studio portfolio"},
    "finance": {"palette": {"finance", "fintech", "banking", "insurance", "wealth", "investing", "payments", "trustworthy"},
                "fonts": {"finance", "fintech", "banking", "insurance", "wealth", "trustworthy", "professional", "private-bank"},
                "no_fonts": {"kids", "playful", "loud", "fun"}, "kinds": ("sans", "serif"), "niche": "finance insurance"},
    "food": {"palette": {"restaurant", "food", "cafe", "bakery", "bar", "coffee", "italian", "hospitality", "wine"},
             "fonts": {"restaurant", "food", "cafe", "bakery", "bar", "coffee", "hospitality", "pizza", "wine", "warm"},
             "no_fonts": {"devtools", "legal", "saas"}, "kinds": ("sans", "serif", "display"), "niche": "restaurant food"},
    "health-wellness": {"palette": {"health", "wellness", "clinic", "dental", "physio", "yoga", "spa", "therapy", "medical", "calm"},
                        "fonts": {"health", "wellness", "clinic", "dental", "yoga", "spa", "therapy", "medical", "calm", "care"},
                        "no_fonts": {"loud", "games", "devtools"}, "kinds": ("sans", "serif"), "niche": "health wellness clinic"},
    "software": {"palette": {"saas", "tech", "ai", "developer", "devtools", "analytics", "data", "product", "startup", "cloud"},
                 "fonts": {"saas", "tech", "ai", "developer", "devtools", "product", "startup", "platform", "modern"},
                 "no_fonts": {"kids", "playful", "wedding", "restaurant"}, "kinds": ("sans",), "niche": "saas software"},
    "industrial": {"palette": {"logistics", "shipping", "transport", "engineering", "steel", "construction", "fleet", "delivery"},
                   "fonts": {"logistics", "shipping", "transport", "engineering", "industrial", "sturdy", "automotive", "bold"},
                   "no_fonts": {"kids", "playful", "wedding"}, "kinds": ("sans",), "niche": "logistics manufacturing"},
    "non-profit": {"palette": {"charity", "nonprofit", "community", "donation", "hopeful", "civic", "pets"},
                   "fonts": {"charity", "nonprofit", "community", "civic", "appeal", "campaign", "warm"},
                   "no_fonts": {"luxury", "devtools"}, "kinds": ("sans", "serif", "display"), "niche": "charity nonprofit"},
    "real-estate": {"palette": {"real-estate", "architecture", "interior", "luxury", "rental", "home"},
                    "fonts": {"real-estate", "property", "architecture", "interior", "luxury", "premium", "elegant"},
                    "no_fonts": {"kids", "playful", "loud"}, "kinds": ("sans", "serif"), "niche": "real estate property"},
    "kids-education": {"palette": {"education", "kids", "school", "tutoring", "courses", "youth", "edtech"},
                       "fonts": {"education", "kids", "tutoring", "courses", "edtech", "friendly", "university"},
                       "no_fonts": {"luxury", "legal"}, "kinds": ("sans", "serif", "display"), "niche": "education school"},
    # events (2026-11-28, new category): conferences, summits, meetups, festivals, hackathons, expos — the event is what's sold
    "events": {"palette": {"events", "music", "nightlife", "neon", "tech", "startup", "energetic", "bold"},
               "fonts": {"events", "festival", "music", "loud", "energetic", "bold", "startup", "tech", "modern"},
               "no_fonts": {"legal", "luxury", "kids", "calm"}, "kinds": ("sans", "display"), "niche": "events conference festival"},
}
SKILL_ID = {"invese": "invese-ui", "vanlo": "vanlo-ui"}
# the Design Director's COMMON_FONTS (grayskiller ui/director.py): a headline in one of these always costs 15 points
COMMON_HEADINGS = {"inter", "roboto", "open sans", "arial", "helvetica", "helvetica neue", "system-ui", "segoe ui", "montserrat", "poppins",
                   "lato", "source sans pro", "noto sans"}     # a style whose Bilvo skill id differs from its name


def skill_of(I):
    s = (I.get("notes") or {}).get("skill") or ((I.get("notes") or {}).get("style", "") or I.get("id", "").split("-")[0]).lower()
    return SKILL_ID.get(s, s)


PROTECT = re.compile(r"--(?:[\w-]*-)?(star|success|warning|danger|error|info|ok|positive|negative|rating|google|yelp|facebook|g-\w+|y-\w+|f-\w+)\b")
ACCENTISH = re.compile(r"--(?:[\w-]*-)?(accent|brand|primary|pop|highlight|tint|link)\b")


def gs(site): return Path(site) / ".grayskills"
def st_file(site): return gs(site) / "tplbuild-state.json"


MARKS = ("tplbuild.json", "tplbuild-state.json")


def is_tplbuild(site):
    """A Template build stays one whatever happens to its files (2026-10-30: the first ChatGPT test renamed tplbuild.json
    to skip the restructure and the review): any trace of it counts, and state.json keeps the mark too."""
    g = gs(site)
    if any((g / m).exists() for m in MARKS) or any(g.glob("tplbuild*")): return True
    try: return bool(json.loads((g / "state.json").read_text()).get("tplbuild"))
    except Exception: return False


def info(site):
    g = gs(site); f = g / "tplbuild.json"
    if not f.exists():
        alt = sorted(g.glob("tplbuild*.json"), key=lambda p: p.name)
        alt = [p for p in alt if p.name != "tplbuild-state.json"]
        if not alt: sys.exit("This site isn't a Template build.")
        f.write_text(alt[0].read_text())           # put back under its own name
    return json.loads(f.read_text())


def load(site):
    try: return json.loads(st_file(site).read_text())
    except Exception: return {}


def save(site, st): st_file(site).write_text(json.dumps(st, indent=1))


def build_estimate(site):
    """The builder's "about N min left": a Template build takes ~40 minutes in all from its real start (measured 2026-10-31
    on 16 builds; 30 ran late), never the quick build's 11; gs.py keeps the same 40 later."""
    f = gs(site) / "state.json"
    try:
        s = json.loads(f.read_text())
        if s.get("estimate") != 40 and s.get("skill") in (None, "quick"): s["estimate"] = 40; f.write_text(json.dumps(s, indent=1))
    except Exception: pass


def soup(site):
    from bs4 import BeautifulSoup
    return BeautifulSoup((Path(site) / "index.html").read_text(errors="ignore"), "html.parser")


def sections(sp):
    """[(name, element)] of the page's sections, page order, header/footer and hidden ones left out."""
    out = []
    for el in sp.find_all(attrs={"data-gs-section": True}):
        n = el["data-gs-section"]
        if n in ("header", "footer") or el.name in ("header", "footer", "a") or el.has_attr("hidden"): continue
        if el.find_parent(attrs={"data-gs-section": True}): continue
        if el.name != "section" and not el.find(["h1", "h2"]): continue      # the phone menu panel, a skip link: not a section
        out.append((n, el))
    return out


def shape(el):
    """The section's structure: tags and classes, 4 levels deep, words and photos left out."""
    def walk(e, d):
        if d > 4 or not getattr(e, "name", None): return ""
        kids = [c for c in e.children if getattr(c, "name", None) and c.name not in ("script", "style", "svg", "br")]
        return "<%s.%s>%s</>" % (e.name, ".".join(sorted(e.get("class") or [])), "".join(walk(c, d + 1) for c in kids))
    return walk(el, 0)


THEME = ("theme.css", "theme-links.css")     # written by the builder itself (gssite.finish): checked by their values, not bytes


def css_files(site):
    return sorted(p for p in Path(site).rglob("*.css") if ".grayskills" not in p.parts and "_shared" not in p.parts
                  and "shared-hero" not in p.parts              # the library hero's own files (render.py), not the template's rules
                  and p.name not in ("gs-edits.css",) + THEME and not p.name.startswith("."))


def theme_vars(site):
    """The theme's colour and font roles → {--gs-…: value} (what the style lock keeps)."""
    try:
        import gstheme
        return {k: str(v).strip() for k, v in gstheme.read_theme(site)["vars"].items() if k.startswith("--gs-")}
    except Exception: return {}


def digest(p): return hashlib.sha256(p.read_bytes()).hexdigest()[:16]


def css_norm(text):
    """A stylesheet with every var(--…) name blanked: the builder's own repairs re-point colours at the theme
    (var(--accent) → var(--gs-brand) so buttons follow the Style panel, 2026-10-30) and that's not an edit of the design."""
    t_ = re.sub(r"color-mix\(in srgb,\s*var\(--[\w-]+\)\s*[\d.]+%,\s*transparent\)", "C", text)     # the builder's theme links
    t_ = re.sub(r"rgba?\([^()]*\)|#[0-9a-fA-F]{3,8}\b", "C", t_)
    return re.sub(r"var\(\s*--[\w-]+\s*(,[^()]*)?\)", "var()", t_)


# ---------- the section order comes from the content plan (2026-10-30: "it also needs to determine which section goes
# after which, and the final website section arrangement should be like that, not just similar to the template") ----------
def site_header(sp):
    """The page's own top header (never a <header> inside a section)."""
    hs = sp.find_all("header")
    site_ = [h for h in hs if re.search(r"site|nav|top|masthead|header", " ".join(h.get("class") or [])) or len(h.find_all("a")) >= 4]
    return (site_ or [h for h in hs if not h.find_parent(["main", "section", "article"])] or [None])[0]


def hero_name(site):
    I = info(site)
    nh = [s_["name"] for s_ in (I.get("notes") or {}).get("sections", []) if s_.get("kind") == "hero"]
    return nh[0] if nh else None


def order(site, raw):
    """Record the planned story order and move the template's sections into it.
    raw = {"order": [{"section": "<existing section name>", "job": "…"}, {"new": "<new section name>", "job": "…"}, …]}"""
    site = Path(site); st = load(site)
    try: d = json.loads(raw)
    except Exception: sys.exit('Send JSON: {"order": [{"section": "<name>", "job": "what it does for the visitor here"}, {"new": "faq", "job": "…"}]}')
    rows = d.get("order") if isinstance(d, dict) else None
    if not isinstance(rows, list) or not rows: sys.exit("Send the whole page's sections, in order, as \"order\".")
    sp = soup(site); secs = sections(sp); names = [n for n, _ in secs]; by = dict(secs)
    hn = hero_name(site); hero_now = "hero-lib" if "hero-lib" in by else hn
    plan_ = []
    for r in rows:
        if not isinstance(r, dict) or not (r.get("section") or r.get("new")) or len(str(r.get("job") or "").split()) < 4:
            sys.exit("Every row needs \"section\" (or \"new\") and a \"job\" of at least 4 words: what that section does for the visitor at that point of the story.")
        n = str(r.get("section") or r.get("new")).strip()
        if n == hn and hero_now == "hero-lib": n = "hero-lib"
        if r.get("section") and n not in by: sys.exit("'%s' isn't a visible section of the page (the page has: %s)." % (n, ", ".join(names)))
        cov = [str(t).strip().strip("{}") for t in (r.get("covers") or []) if str(t).strip()][:6]
        plan_.append({"name": n, "new": not r.get("section"), "job": str(r["job"])[:200], "covers": cov})
    kinds = {x["name"]: x.get("kind") for x in (info(site).get("notes") or {}).get("sections", [])}
    off = home_off(site); offn = [n for n in names if kinds.get(n) in off]
    for x in plan_:
        if x["name"] in offn or (x["new"] and any(re.search(OFF_RX.get(k, r"$^"), x["name"], re.I) for k in off)):
            sys.exit("'%s' doesn't belong on this home page: a %s section isn't on a %s home page unless the customer asks for that "
                     "section (2026-10-30). Leave it out of the order (`order` takes it off the page); its facts can go in a line "
                     "elsewhere (e.g. \"Free plan available\" by the CTA button), or on its own page when the site has more pages."
                     % (x["name"], "/".join(off), info(site).get("parent") or "this kind of"))
    got = [x["name"] for x in plan_ if not x["new"]]
    miss = [n for n in names if n not in got and n not in offn]
    if miss: sys.exit("The order leaves out: %s. List every visible section once (hide a section first if the business has nothing for it)." % ", ".join(miss))
    if len(set(got)) != len(got): sys.exit("A section is listed twice.")
    if plan_[0]["name"] not in (hero_now, hn): sys.exit("The hero stays first.")
    parents = {id(by[n].parent) for n in got}
    if len(parents) != 1: sys.exit("The sections don't share one parent, so they can't be reordered safely; keep the template's order.")
    par = by[got[0]].parent; anchor = by[names[-1]].next_sibling
    while anchor is not None and getattr(anchor, "get", None) and anchor.get("data-gs-section") in offn: anchor = anchor.next_sibling
    for n in offn: by[n].decompose()
    for n in got: by[n].extract()
    for n in got:
        if anchor is not None and anchor.parent is par: anchor.insert_before(by[n])
        else: par.append(by[n])
    (site / "index.html").write_text(str(sp))
    # the content plan travels with the order (2026-10-30 speed plan: the Director's plan is then written by code, `dplan`)
    if isinstance(d.get("content"), dict) and d["content"]: st["content"] = {str(k)[:40]: str(v)[:400] for k, v in d["content"].items()}
    if isinstance(d.get("facts"), list): st["facts"] = [[str(x[0])[:160], str(x[1])[:160]] for x in d["facts"] if isinstance(x, (list, tuple)) and len(x) >= 2][:12]
    if isinstance(d.get("claims"), list): st["claims"] = [str(x)[:200] for x in d["claims"]][:8]
    st["order"] = plan_; st["order_at"] = time.time(); st["home_off_removed"] = offn; save(site, st)
    return plan_


# ---------- what stays off the home page for this kind of business (2026-10-30: "in SaaS website, team sections
# normally don't stay at home/landing … pricing sections are not too common in the landing page") ----------
OFF_RX = {"team": r"\b(team|founders?|our people|staff)\b", "pricing": r"\b(pric\w*|plans?|tiers?)\b"}


def home_off(site):
    """Kinds kept off this home page (the gateway's match decides it from the customer's words: gateway/tplmatch.py)."""
    try: return list(info(site).get("home_off") or [])
    except SystemExit: return []


def home_off_rows(site):
    off = home_off(site)
    if not off: return []
    kinds = {x["name"]: x.get("kind") for x in (info(site).get("notes") or {}).get("sections", [])}
    bad = []
    for n, el in sections(soup(site)):
        if n in ("footer", "header", "hero-lib"): continue
        k = kinds.get(n) if n in kinds else next((k for k in off if re.search(OFF_RX[k], n, re.I)), None)
        if k in off: bad.append("'%s' is a %s section: it stays off this home page (the customer didn't ask for one). Take it off; "
                                "put a fact it carries in one line elsewhere (e.g. \"Free plan available\" under the CTA button)." % (n, k))
    return bad


def order_rows(site):
    """The page's sections vs the planned order → [problems]."""
    st = load(site); want = [x["name"] for x in st.get("order") or []]
    if not want: return home_off_rows(site)
    hn = hero_name(site); now = [("hero-lib" if n == hn else n) for n, _ in sections(soup(site))]
    want = [("hero-lib" if (n == hn and "hero-lib" in now) else n) for n in want]
    keep = [n for n in now if n in want]
    bad = []
    missing = [n for n in want if n not in now]
    if missing: bad.append("The planned sections %s aren't on the page yet (build them in their planned place, with data-gs-section=\"<name>\")." % ", ".join(missing))
    if [n for n in want if n in keep] != keep:
        bad.append("The sections aren't in the planned story order. Planned: %s. On the page: %s. Move them (never back to the template's order)." % (" → ".join(want), " → ".join(now)))
    return bad + home_off_rows(site)


# ---------- the style's own guidelines, noted once and kept through the build (2026-10-30: "it should also read and
# note that skill's specific guideline for photos/illustrations and other styles … so AI can keep the style consistent") ----------
STYLE_HEADS = ["Photos", "Illustrations and visuals", "Typography", "Colour roles", "Layout and spacing", "Components", "Motion", "Never"]


def style_notes(site):
    """.grayskills/style-notes.md, checked: every heading there with real notes → (ok, problems)."""
    build_estimate(site)
    f = gs(site) / "style-notes.md"
    sk = skill_of(info(site))
    cache = [hist_dir() / "style-notes" / ("%s.md" % sk), LIB / "style-notes" / ("%s.md" % sk)]
    if not f.exists():                         # a style noted once is reused (2026-10-30 speed plan): the notes are the style's, not the site's
        hit = next((c for c in cache if c.exists()), None)
        if hit: f.write_text("<!-- The style's own rules, noted in an earlier build: apply them to THIS business (its own subjects, names "
                             "and numbers); add a line for anything this site needs. -->\n" + hit.read_text())
    if not f.exists(): return False, ["Write %s from the style's guidelines (its SKILL.md Design DNA, Visual style and Never; images.md; reference/design-study.md), with these headings: %s." % (f, ", ".join("## " + h for h in STYLE_HEADS))]
    txt = f.read_text(errors="ignore"); bad = []
    parts = {m.group(1).strip().lower(): m.group(2) for m in re.finditer(r"(?m)^##\s+(.+?)\s*$\n(.*?)(?=^##\s|\Z)", txt, re.S)}
    for h in STYLE_HEADS:
        body = parts.get(h.lower())
        if body is None: bad.append("style-notes.md has no '## %s' section." % h)
        elif len(re.findall(r"[A-Za-z]+", body)) < (6 if h == "Motion" else 12): bad.append("'## %s' is too thin: note the style's own rule, in your words (what it does, sizes, do / don't)." % h)
    if not bad:
        try: c = cache[0]; c.parent.mkdir(parents=True, exist_ok=True); c.write_text(f.read_text())
        except Exception: pass
    return not bad, bad


# ---------- CTA and footer versions chosen to fit the whole design (2026-10-30: "make sure the cta and footer design matches
# the total design, not just randomly picked") ----------
TONE_JS = r"""((names)=>{const lum=c=>{const m=(c||'').match(/[\d.]+/g)||[];if(m.length>3&&+m[3]<0.5)return null;const f=v=>{v/=255;return v<=0.03928?v/12.92:Math.pow((v+0.055)/1.055,2.4)};return 0.2126*f(+m[0])+0.7152*f(+m[1])+0.0722*f(+m[2])};
const bgOf=e=>{for(let x=e;x;x=x.parentElement){const c=getComputedStyle(x);if(/url\(/.test(c.backgroundImage))return 0.15;const l=lum(c.backgroundColor);if(l!==null)return l}return 1};
const inner=e=>{let best=null,area=0;for(const x of [e,...e.querySelectorAll('*')]){const r=x.getBoundingClientRect(),a=r.width*r.height;const c=getComputedStyle(x);if(a>area*1.0&&a>40000&&(lum(c.backgroundColor)!==null||/url\(/.test(c.backgroundImage))){best=x;area=a}}return best||e};
const out={};for(const [k,sel] of Object.entries(names)){const e=document.querySelector(sel);if(e)out[k]=bgOf(inner(e))}return JSON.stringify(out)})"""


def page_tones(site, cta_name):
    """{"footer": "dark"|"light", "cta": …} — the template's own CTA and footer, measured on the page."""
    import gsimport
    g = gsimport.Guard(); b = gsimport.Cdp(g, size="1440,1000")
    try:
        t_ = b.call("Target.createTarget", {"url": "about:blank"})["result"]["targetId"]
        sid = b.call("Target.attachToTarget", {"targetId": t_, "flatten": True})["result"]["sessionId"]
        b.call("Page.enable", sid=sid)
        b.call("Page.navigate", {"url": (Path(site) / "index.html").resolve().as_uri()}, sid=sid)
        for _ in range(40):
            time.sleep(0.25)
            if gsimport._val(b.call("Runtime.evaluate", {"expression": "document.readyState", "returnByValue": True}, sid=sid)) == "complete": break
        sel = {"footer": "footer, [data-gs-section=footer]"}
        if cta_name: sel["cta"] = '[data-gs-section="%s"]' % cta_name
        r = json.loads(gsimport._val(b.call("Runtime.evaluate", {"expression": TONE_JS + "(%s)" % json.dumps(sel), "returnByValue": True}, sid=sid)) or "{}")
    finally:
        b.close(); g.close()
    return {k: ("dark" if v < 0.3 else "light") for k, v in r.items()}


def variant_tone(vtext, vid):
    m = re.search(r'<section\b[^>]*\bid="%s"[^>]*>' % re.escape(vid), vtext)
    cl = (re.search(r'data-classes="([^"]*)"', m.group(0)) or [None, ""])[1] if m else ""
    return "dark" if re.search(r"--(dark|ink|night|black|deep)|on-dark|photo|\bdark\b", cl) else "light"


# ---------- drawings made for the template's own business (2026-10-30: "Some illustrations are not matching the topic
# at all" — Notewise kept the haulage template's iso-hours / iso-trailer / iso-slot drawings with new labels on them) ----------
ART_SRC = re.compile(r"illus|\biso[-_]|isometric|drawing|scene[-_]|spot[-_]|picture[-_]|figure[-_]|/illustrations?/", re.I)
ART_NOT = re.compile(r"logo|brand|avatar|flag|icon|arrow|chevron|decor|wave|swirl|spark|asterisk|badge|star|dot|line|shape|blob|pattern|grain|noise|texture", re.I)


def drawings(site, el):
    """The illustrations in a section → [fingerprint]: drawn image files (by their bytes) and big inline SVGs (not icons)."""
    out = []
    for im in el.find_all("img"):
        src = (im.get("src") or "").split("?")[0]
        if not src or not ART_SRC.search(src) or ART_NOT.search(src + " " + " ".join(im.get("class") or [])): continue
        f = (Path(site) / src.lstrip("/")) if not src.startswith(("http:", "https:", "data:")) else None
        out.append("img:" + (digest(f) if f and f.exists() else src))
    for sv in el.find_all("svg"):
        if sv.find_parent("svg") is not None or len(sv.find_all(True)) < 30: continue
        if any(ART_NOT.search(" ".join(x.get("class") or []) + " " + (x.get("aria-label") or "")) for x in [sv] + list(sv.parents)[:2] if hasattr(x, "get")): continue
        out.append("svg:" + hashlib.sha256(re.sub(r"\s+", " ", str(sv)).encode()).hexdigest()[:16])
    return out


def drawing_rows(site):
    """Sections still showing the template's drawings, not marked as fitting this business → [problems]."""
    st = load(site); d0 = st.get("drawings0") or {}
    if not d0: return []
    now = dict(sections(soup(site))); keep = st.get("visuals") or {}; niche = (info(site).get("notes") or {}).get("niche") or "the template's own business"
    bad = []
    for n, was in d0.items():
        el = now.get(n)
        if el is None or str(keep.get(n, "")).lower().startswith("keep"): continue
        left = set(was) & set(drawings(site, el))
        if left: bad.append("Section '%s' still shows the template's drawings (made for %s), only relabelled. Draw new ones that show "
                            "THIS business's own subject, in the style's illustration rules (## Illustrations and visuals in style-notes.md; "
                            "the style's ILLUSTRATIONS.md / mock-up kit), or use a real product screen or photo. Only when a drawing truly shows "
                            "this business already: `gstplbuild.py visuals <site> '{\"%s\": \"keep: <what it shows for this business>\"}'`." % (n, niche, n))
    return bad


def visuals(site, raw):
    try: d = json.loads(raw)
    except Exception: sys.exit('Send JSON: {"<section>": "keep: <what the drawing shows for THIS business, 8+ words>"}')
    st = load(site); v = st.get("visuals") or {}
    for n, why in (d or {}).items():
        if not str(why).lower().startswith("keep") or len(str(why).split()) < 9:
            sys.exit("'%s': say \"keep: …\" and, in 8 words or more, what the drawing shows for THIS business (else redraw it)." % n)
        v[n] = str(why)[:300]
    st["visuals"] = v; save(site, st); return v


def plan(site):
    site = Path(site); I = info(site); st = load(site)
    if not st.get("brand"): return "Not yet: run `gstplbuild.py brand <site>` first (this build's own colours and fonts)."
    if not st.get("hero_done"): return "Not yet: the hero comes from the Bilvo hero library first: `gstplbuild.py hero <site>`, then `hero <site> --render <hero-content.json>`."
    ok_, why_ = style_notes(site)
    if not ok_: return "Not yet: note the style's guidelines first (Template build step 1a):\n" + "\n".join("- " + x for x in why_)
    if not st.get("order"): return "Not yet: plan the story order first: `gstplbuild.py order <site> '{\"order\": [...]}'` (CLAUDE.md Template build step 2)."
    sp = soup(site); secs = sections(sp)
    notes = {s["name"]: s for s in (I.get("notes") or {}).get("sections", [])}
    if not st.get("restructure"):
        hk = (st.get("hero_lib") or {}).get("keep") and hero_name(site)
        names = [n for n, _ in secs if n != "hero-lib" and n != hk]      # the hero is the library's, or the template's own kept on purpose
        rng = random.Random(hashlib.sha1((str(site.name) + str(I.get("at"))).encode()).hexdigest())
        forced = [n for n in names if (notes.get(n) or {}).get("kind") in ALWAYS]
        rest = [n for n in names if n not in forced]
        k = max(0, -(-len(names) * 3 // 4) - len(forced))       # ceil(75%)
        pick = set(forced) | set(rng.sample(rest, min(k, len(rest))))
        foot = sp.find(attrs={"data-gs-section": "footer"}) or sp.find("footer")
        head = site_header(sp)
        vtext = (gs(site) / "variants.html").read_text(errors="ignore") if (gs(site) / "variants.html").exists() else ""
        def other(prefix, el):
            """The style's versions of the header / footer, minus the one the template already uses (the version whose own
            layout modifier, e.g. site-head--split, is on the template's element)."""
            vs = []
            for m in re.finditer(r'<section\b[^>]*\bid="(%s-[\w-]+)"[^>]*>' % prefix, vtext):
                cl = re.findall(r"\.([\w-]+)", (re.search(r'data-classes="([^"]*)"', m.group(0)) or [None, ""])[1])
                base = cl[0] if cl else ""
                vs.append((m.group(1), {c for c in cl if base and c.startswith(base + "--")}))
            if not vs: return []
            common = set.intersection(*[v for _, v in vs]) if vs else set()
            mine = {c for c in (el.get("class") or [])} if el is not None else set()
            out_ = [vid for vid, mods in vs if not ((mods - common) & mine) and not (not (mods - common) and not (mine & set().union(*[v for _, v in vs]) - common))]
            return out_ or [vid for vid, _ in vs]
        hvars = other("header", head)
        vf = (gs(site) / "variants.html").read_text(errors="ignore") if (gs(site) / "variants.html").exists() else ""
        vids = re.findall(r'<section\b[^>]*\bid="([\w-]+)"', vf)
        fvars = other("footer", foot); cvars = [x for x in vids if x.startswith("cta-")]
        cta_n = next((n for n in names if (notes.get(n) or {}).get("kind") == "cta"), names[-1] if names else None)
        try: tones = page_tones(site, cta_n)
        except Exception: tones = {}
        fsame = [v for v in fvars if variant_tone(vtext, v) == tones.get("footer")] if tones.get("footer") else []
        csame = [v for v in cvars if variant_tone(vtext, v) == tones.get("cta")] if tones.get("cta") else []
        st["tones"] = tones; st["cta_name"] = cta_n
        st.update(header={"how": ("variant " + rng.choice(hvars)) if hvars else "restructure", "shape": shape(head) if head else ""},
                  footer={"how": ("variant " + rng.choice(fsame)) if fsame else ("variant " + rng.choice(fvars)) if fvars and not tones.get("footer") else "restructure",
                          "shape": shape(foot) if foot else "",
                          "tone": tones.get("footer")},
                  cta_variants=csame or ([] if tones.get("cta") else cvars))
        try:
            from collections import Counter
            _tf = Counter(tagline_family(el) for n, el in taglines(sp) if n != "hero-lib").most_common(1)
            if _tf: st["tag0"] = list(_tf[0][0])
        except Exception: pass
        try:
            cand = [n for n in names if n in pick and (notes.get(n) or {}).get("kind") in CARD_KINDS]
            cg = card_groups(site, cand)
            st["cards0"] = cg
            st["fresh_how"] = {n: ("cards" if n in cg and rng.random() < CARD_SHARE else "restructure") for n in names if n in pick}
        except Exception as e: print("(card groups: %s)" % repr(e)[:120], file=sys.stderr)
        st.update(restructure=[n for n in names if n in pick], hero="hero-lib", planned=time.time(),
                  shapes={n: shape(el) for n, el in secs}, kept=[n for n in names if n not in pick],
                  css={str(p.relative_to(site)): {"sha": digest(p), "len": p.stat().st_size} for p in css_files(site)},
                  css_dir=str(gs(site) / "tplbuild-css"),
                  theme_vars=theme_vars(site),
                  sections0=names)
        try: st["drawings0"] = {n: d for n, el in secs if n not in ("hero-lib", "footer") for d in [drawings(site, el)] if d}
        except Exception as e: print("(drawings: %s)" % repr(e)[:120], file=sys.stderr)
        cd = gs(site) / "tplbuild-css"; cd.mkdir(exist_ok=True)
        for p in css_files(site): (cd / (str(p.relative_to(site)).replace("/", "__"))).write_text(p.read_text(errors="ignore"))
        try: st["edges"] = frame_edges(frame_boxes(site))
        except Exception as e: print("(page edges: %s)" % repr(e)[:120], file=sys.stderr)
        try: st["original"] = {k.rsplit("-", 1)[0]: v for k, v in _shoot(site, st["restructure"], "original", (("desktop", 1440),)).items()}
        except Exception as e: print("(pictures of the template's sections: %s)" % repr(e)[:120], file=sys.stderr)
        save(site, st)
    lines = ["Template build plan (%s, covers %d%% of what this site needs):" % (I.get("id"), round(100 * float(I.get("coverage") or 0))),
             "- hero: from the Bilvo hero library (%s), done" % (st.get("hero_lib") or {}).get("id")]
    for n, _ in secs:
        if n == "hero-lib": continue
        tag = "FRESH" if n in st["restructure"] else "keep"
        what = (notes.get(n) or {}).get("what") or (notes.get(n) or {}).get("kind") or ""
        g = (st.get("cards0") or {}).get(n)
        if tag == "FRESH" and (st.get("fresh_how") or {}).get(n) == "cards" and g:
            alt = [c for c in range(2, MAX_COLS + 1) if c != g["cols"]]
            tag = "FRESH · card redesign"
            what += (" — keep the section's layout; change the cards: %d per row now (%d cards) → e.g. %s per row (adding or merging cards "
                     "only from real content), AND redesign the card itself (what sits where inside it: photo/icon/number placement, its "
                     "order and proportions) so it no longer looks like the template's card — in the template's OWN card style (its radius, "
                     "border, shadow, colours, type classes and spacing). At most %d per row." % (g["cols"], g["n"], " or ".join(map(str, alt)), MAX_COLS))
        lines.append("- %s  [%s]  %s" % (n, tag, what))
    he = st.get("header") or {}
    lines.append("- header  [FRESH]  %s" % (("rebuild it in the layout of the style's %s (.grayskills/variants.html, id=\"%s\"), with this site's logo, links and button" % (he["how"][8:], he["how"][8:])) if he.get("how", "").startswith("variant ") else "a new arrangement of its logo, links and button, in the style's own parts (edit parts/header.html when the page uses it)"))
    lines.append("FRESH = restructure it (a new arrangement of its content) or replace it with a NEW section designed for its job in the "
                 "story, whichever this site needs (tag it [redesign] or [new] in the Director's plan). At least %d%% of the final page must be "
                 "fresh (restructured or new; the library hero, the header and the footer are fresh too); the rest stays as the template has it." % round(FRESH_MIN * 100))
    fo = st.get("footer") or {}
    lines.append("- footer  [%s]  %s" % ("FRESH", ("rebuild it in the layout of the style's %s (.grayskills/variants.html, id=\"%s\"), with this site's links and details" % (fo["how"][8:], fo["how"][8:])) if fo.get("how", "").startswith("variant ") else "a new arrangement of its own links and details") + ((" — keep its %s tone" % fo["tone"]) if fo.get("tone") else ""))
    tn = st.get("tones") or {}
    if st.get("cta_variants"): lines.append("CTA ('%s'): restructure it in one of the style's CTA layouts that keeps the page's %s closing tone (.grayskills/variants.html): %s." % (
        st.get("cta_name") or "the closing section", tn.get("cta", "own"), ", ".join(st["cta_variants"])))
    lines.append("The CTA and the footer are built to fit THIS page, never pasted from the versions page: this site's colours (theme roles), fonts, "
                 "button kit and tagline; the CTA keeps the %s tone and the footer the %s tone the design gives them, and the CTA never sits as a "
                 "same-colour box right above a same-colour footer." % (tn.get("cta", "same"), tn.get("footer", "same")))
    if st.get("drawings0"):
        lines.append("Drawings: %s show illustrations drawn for the template's own business (%s). Redraw each one so it shows THIS "
                     "business's own subject (its product, its customers' moment, its tools), in the style's illustration rules, or swap "
                     "it for a product screen / photo; new labels on the old drawing are not enough (`lock` checks it)." % (
                         ", ".join(st["drawings0"]), (I.get("notes") or {}).get("niche") or "another business"))
    if st.get("home_off_removed") or home_off(site):
        lines.append("Kept off this home page (the customer didn't ask for them): %s sections%s." % (
            "/".join(home_off(site)), (" (removed: %s)" % ", ".join(st["home_off_removed"])) if st.get("home_off_removed") else ""))
    miss = I.get("missing") or []
    lines.append("New sections to build (the customer asked for them, the template has none): %s" % (", ".join(miss) or "none"))
    lines.append("Nothing else is added: never a section the customer didn't ask for.")
    if (gs(site) / "buttons.md").exists():
        lines.append("Buttons: ONLY the button kit in .grayskills/buttons.md (at most 3 variants, decided before the sections) — in the header, "
                     "every FRESH and new section and the footer; never a button of your own, never a per-button hover rule.")
    lines.append("Taglines (the short line above a heading): design ONE new tagline for this site, a new mark or icon beside it (or a new "
                 "shape) in the style's parts, and use it on the hero and every section. Never the template's tagline as it is (`lock` checks it).")
    lines.append("Keep the style's own guidelines in every photo, visual, restructure, new section and fix: .grayskills/style-notes.md (re-read it now).")
    lines.append("Design every FRESH and new section like a world-class website designer (CLAUDE.md \"Think like a "
                 "world-class website designer\"): its job in one line, one focal point, built from the real content, the "
                 "template's own parts, even white space, a real photo, short words, checked on desktop and phone.")
    lines.append("")
    lines.append("REQUIRED next (Template build steps 6-10; the handover refuses until each is done, and these files must never be "
                 "renamed, moved or edited by hand): restructure or replace every FRESH section, build the new sections, `gstplbuild.py lock`, "
                 "`gstplbuild.py precheck`, then the original Bilvo review steps with the template's style (gs.py start → answers → "
                 "director-plan → finish → handover), then `gsquick.py finish`.")
    return "\n".join(lines)


# ---------- a new colour set and font pair on every build (2026-10-30) ----------
def _hls(hx):
    import colorsys
    r, g, b = (int(hx[i:i + 2], 16) / 255 for i in (1, 3, 5)); return colorsys.rgb_to_hls(r, g, b)


def _hex(h, l, s):
    import colorsys
    return "#%02x%02x%02x" % tuple(round(max(0, min(1, x)) * 255) for x in colorsys.hls_to_rgb(h % 1, l, s))


def _hd(a, b): d = abs(a - b) % 1; return min(d, 1 - d)


def hist_dir():
    """Where this workspace remembers its last builds' looks and heroes: ~/.grayskills (never ~/work, which is the site on
    screen and changes per site — 2026-10-30: every new site started with an empty memory, so one hero won 3 builds of 4)."""
    d = Path.home() / ".grayskills" / "tplbuild"
    try: d.mkdir(parents=True, exist_ok=True)
    except Exception: pass
    return d


def recent_file(): return hist_dir() / "looks.json"


def recolor(site, accent, deep):
    """The template's accent family (the colours its accent / brand roles point at, and every theme colour of that hue)
    turns to the new accent's hue; its dark ink family to the new deep shade's hue. Each colour keeps its lightness, so text
    stays as readable as designed. Review-site logos, stars and status colours never change."""
    import gstheme
    site = Path(site); th = gstheme.read_theme(site); v = th["vars"]
    links = (site / "theme-links.css").read_text(errors="ignore") if (site / "theme-links.css").exists() else ""
    pairs = re.findall(r"(--[\w-]+)\s*:\s*var\((--gs-[\w-]+)\)", links)
    prot = {g for n, g in pairs if PROTECT.match(n)}
    acc = [g for n, g in pairs if ACCENTISH.match(n) and g not in prot]
    hexv = {k: x.strip() for k, x in v.items() if re.fullmatch(r"#[0-9a-fA-F]{6}", x.strip())}
    seeds = [hexv[g] for g in acc if g in hexv and _hls(hexv[g])[2] >= 0.3]
    nh, _, ns = _hls(accent); dh, _, dsat = _hls(deep); done = {}
    for k, x in hexv.items():
        if k in prot or k in ("--gs-bg",): continue
        h, l, s = _hls(x)
        if seeds and s >= 0.25 and any(_hd(h, _hls(sd)[0]) < 0.05 for sd in seeds):
            v[k] = _hex(nh, l, max(0.3, min(1, s * (ns / max(0.3, _hls(seeds[0])[2]))))); done[k] = v[k]
        elif l < 0.24 and s < 0.5:                            # the dark ink family: text, dark buttons, dark bands
            v[k] = _hex(dh, l, min(0.45, max(s, dsat * 0.6))); done[k] = v[k]
    if "--gs-on-brand" in v and re.fullmatch(r"#[0-9a-fA-F]{6}", str(v.get("--gs-brand", ""))):
        r, g, b = (int(v["--gs-brand"][i:i + 2], 16) for i in (1, 3, 5))
        v["--gs-on-brand"] = "#111111" if (r * 0.299 + g * 0.587 + b * 0.114) / 255 > 0.6 else "#ffffff"
    gstheme.write_theme(site, v, th["labels"], th["imports"])
    return done


def sync_palette(site):
    """palette.css (the palette engine's colour plan, contrast-fixed) → the theme: every token theme-links points at a
    --gs-… role gets that role's value, so the builder's Style panel shows (and keeps) this build's colours."""
    import gstheme
    site = Path(site); pc = site / "palette.css"
    if not pc.exists(): return {}
    vals = dict(re.findall(r"(--[\w-]+)\s*:\s*(#[0-9a-fA-F]{6})\b", re.sub(r"/\*.*?\*/", "", pc.read_text(errors="ignore"), flags=re.S)))
    links = (site / "theme-links.css").read_text(errors="ignore") if (site / "theme-links.css").exists() else ""
    th = gstheme.read_theme(site); v = th["vars"]; done = {}
    pairs = re.findall(r"(--[\w-]+)\s*:\s*var\((--gs-[\w-]+)\)", links)
    for tok, role in pairs:
        if tok in vals and role in v and not PROTECT.match(tok): v[role] = vals[tok]; done[role] = vals[tok]
    if "--gs-brand" not in {r for _, r in pairs} and (vals.get("--ink-bg") or vals.get("--accent")):
        v["--gs-brand"] = vals.get("--ink-bg") or vals.get("--accent")       # the Style panel's "Brand (buttons)" shows this build's button
    if re.fullmatch(r"#[0-9a-fA-F]{6}", str(v.get("--gs-brand", ""))) and "--gs-on-brand" in v:
        r, g, b = (int(v["--gs-brand"][i:i + 2], 16) for i in (1, 3, 5))
        v["--gs-on-brand"] = "#111111" if (r * 0.299 + g * 0.587 + b * 0.114) / 255 > 0.6 else "#ffffff"
    gstheme.write_theme(site, v, th["labels"], th["imports"])
    return done


def colour_plan(site, skill, pid=None, colors=None, seed=""):
    """The palette engine (palette.py apply --tone-match, a neutral family per build) writes palette.css, the contrast
    checker fixes what reads badly (contrast.py --fix), and the theme follows. → (ok, log)."""
    import subprocess
    site = Path(site); sl = LIB / "slots" / (skill + ".json")
    if not sl.exists(): return False, "no colour slots for %s" % skill
    # the customer's own colours stay as they gave them (2026-10-31: "deep navy" came out as a pale #89A8D0): no re-toning
    cmd = [sys.executable, str(LIB / "palette" / "palette.py"), "apply", "--slots", str(sl)] + ([] if colors else ["--tone-match"]) + ["--pick-seed", seed,
           "--project-seed", seed, "--out", str(site / "palette.css"), "--history", str(hist_dir() / "neutrals.json"),
           "--niche", (LOOKS.get(info(site).get("parent")) or LOOKS["home-services"])["niche"]] + (["--colors", colors] if colors else ["--id", pid])
    r = subprocess.run(cmd, capture_output=True, text=True, timeout=120)
    if r.returncode != 0: return False, (r.stderr or r.stdout)[-400:]
    sync_palette(site)
    c = subprocess.run([sys.executable, str(LIB / "palette" / "contrast.py"), str(site / "index.html"), "--fix"], capture_output=True, text=True, timeout=600)
    sync_palette(site)
    tail = [x for x in (c.stdout or "").splitlines() if x.strip()][-6:]
    return True, r.stdout.strip().splitlines()[-1] + " | contrast: " + " / ".join(tail)


def customer_fills(site, cs):
    """The customer's darkest colour becomes the buttons and dark bands (2026-10-31: navy asked, the buttons stayed the
    neutral near-black). Only the dark FILL tokens that carry the neutral button colour change; text colours stay; the contrast
    fix then runs again."""
    import subprocess
    site = Path(site); f = site / "palette.css"
    dark = sorted(cs, key=lambda c: _hls(c)[1])[0]
    if _hls(dark)[1] > 0.4: return "customer colours: none dark enough for buttons (kept the neutral)"
    t = f.read_text(); m = re.search(r"button=(#[0-9A-Fa-f]{6})", t)
    if not m: return "customer colours: no neutral button to swap"
    btn = m.group(1).upper(); n = 0
    def sw(mm):
        nonlocal n
        name, val = mm.group(1), mm.group(2).upper()
        if not re.search(r"(ink-bg|bg-ink|button|btn|band|night|dark|brand|fill|deep)", name, re.I) or re.search(r"(text|-ink$|--on-|-on-)", name): return mm.group(0)
        if val == btn: n += 1; return "%s: %s;" % (name, dark)
        h, l, s_ = _hls(dark)
        if _hls(val)[1] < 0.3 and abs(_hls(val)[1] - _hls(btn)[1]) < 0.12: n += 1; return "%s: %s;" % (name, _hex(h, min(0.9, l + (_hls(val)[1] - _hls(btn)[1])), s_))
        return mm.group(0)
    t2 = re.sub(r"(--[\w-]+)\s*:\s*(#[0-9A-Fa-f]{6})\s*;", sw, t)
    if n: f.write_text(t2); sync_palette(site)
    subprocess.run([sys.executable, str(LIB / "palette" / "contrast.py"), str(site / "index.html"), "--fix"], capture_output=True, text=True, timeout=600)
    sync_palette(site)
    return "customer colours: %d dark fill(s) → %s" % (n, dark)


def contrast_pass(site):
    """contrast.py --fix on the page (brand colours nudged, the theme follows), then a check → the problems it can't fix
    itself, as review issues ({where, what, fix})."""
    import subprocess
    site = Path(site)
    if not (site / "palette.css").exists(): return []
    cc = [sys.executable, str(LIB / "palette" / "contrast.py"), str(site / "index.html")]
    subprocess.run(cc + ["--fix"], capture_output=True, text=True, timeout=600)
    sync_palette(site)
    c = subprocess.run(cc + ["--json"], capture_output=True, text=True, timeout=600)
    try: d = json.loads(c.stdout[c.stdout.index("["):])
    except Exception: d = []
    out, seen = [], set()
    for pg in d if isinstance(d, list) else []:
        for x in pg.get("fails") or []:
            k = (x.get("sel"), x.get("text"))
            if k in seen or len(out) >= 12: continue
            seen.add(k)
            out.append({"where": "%s (%spx wide)" % (str(x.get("sel") or "")[:110], pg.get("width")),
                        "what": "Text hard to read, %s:1 (needs %s): \"%s\"" % (x.get("ratio"), x.get("need"), str(x.get("text") or "")[:60]),
                        "fix": str(x.get("hint") or "Use the template's text colour for this background.")[:240]})
    return out


def brand(site, colors=None, fonts=None):
    """Pick (or take the customer's) colour set + font pair, different from the template's own and from this workspace's
    last builds, and put them in. → summary dict."""
    import gstemplate
    site = Path(site); I = info(site); st = load(site)
    st.setdefault("orig_theme", theme_vars(site))
    L = LOOKS.get(I.get("parent")) or LOOKS["home-services"]
    try: recent = json.loads(recent_file().read_text())
    except Exception: recent = {"palettes": [], "fonts": []}
    rng = random.Random(hashlib.sha1((site.name + str(I.get("at")) + "look").encode()).hexdigest())
    orig = st["orig_theme"]; out = {}
    skill = skill_of(I)
    seed = hashlib.sha1((site.name + str(I.get("at"))).encode()).hexdigest()[:12]
    if colors:
        cs = [c for c in re.findall(r"#[0-9a-fA-F]{6}", colors)]
        accent, deep = cs[0], (cs[1] if len(cs) > 1 else _hex(_hls(cs[0])[0], 0.12, 0.3)); out["palette"] = "customer's colours"
        p = None
    else:
        P = json.loads((LIB / "palette" / "palettes.json").read_text())["palettes"]
        old_acc = [x for x in orig.values() if re.fullmatch(r"#[0-9a-fA-F]{6}", x) and _hls(x)[2] >= 0.35 and 0.25 < _hls(x)[1] < 0.75]
        pool = [p for p in P if set(p["tags"]) & L["palette"] and p["roles"].get("primary") and p["roles"].get("deep")
                and not any(_hd(_hls(p["roles"]["primary"])[0], _hls(o)[0]) < 0.08 for o in old_acc[:3])]
        pool = [p for p in pool if p["id"] not in recent.get("palettes", [])] or pool
        p = rng.choice(pool); accent, deep = p["roles"]["primary"], p["roles"]["deep"]; out["palette"] = p["id"]
        recent["palettes"] = ([p["id"]] + recent.get("palettes", []))[:5]
    ok, log = colour_plan(site, skill, pid=(p or {}).get("id"), colors=" ".join(cs) if colors else None, seed=seed)
    if ok and colors: log += " | " + customer_fills(site, cs)
    out["colours"] = log if ok else recolor(site, accent, deep)        # no slots for this style: the simple recolour
    if fonts and "/" in fonts:
        hf, bf = [x.strip() for x in fonts.split("/", 1)]; out["fonts"] = "customer's fonts"
    else:
        F = json.loads((LIB / "pairs.json").read_text())["pairs"]
        oh = re.sub(r'^["\']?([^"\',]+).*$', r"\1", orig.get("--gs-font-heading", "")).strip().lower()
        pool = [x for x in F if set(x["tags"]) & L["fonts"] and not set(x["tags"]) & L["no_fonts"] and x["heading"]["kind"] in L.get("kinds", ("sans",))
                and x["heading"]["family"].lower() != oh]
        # never a heading the Design Director marks as a common default (Hivecast 2026-11-01: Poppins cost 15 points that no fix could win back)
        pool = [x for x in pool if x["heading"]["family"].strip().lower() not in COMMON_HEADINGS] or pool
        pool = [x for x in pool if x["id"] not in recent.get("fonts", [])] or pool
        x = rng.choice(pool); hf, bf = x["heading"]["family"], x["body"]["family"]; out["fonts"] = x["id"]
        recent["fonts"] = ([x["id"]] + recent.get("fonts", []))[:5]
    out["type"] = gstemplate.rebrand(site, {"fonts": {"heading": hf, "body": bf}})
    try: recent_file().write_text(json.dumps(recent))
    except Exception: pass
    try: button_kit(site)                          # the button kit is decided here, before the hero and any section is built
    except Exception as e: print("(button kit: %s)" % repr(e)[:120], file=sys.stderr)
    st = load(site)
    st["brand"] = {"at": time.time(), **{k: out[k] for k in ("palette", "fonts")}, "accent": accent, "deep": deep, "heading": hf, "body": bf,
                   "engine": out["colours"] if isinstance(out["colours"], str) else "recolour"}
    save(site, st)
    return st["brand"]


# ---------- the hero from the Shared Hero Library (2026-10-30) ----------
HERO_WORDS = {"home-services": r"plumb|hvac|heating|cool|roof|electric|clean|handyman|locksmith|pest|solar|landscap|lawn|garden|"
                               r"renovat|remodel|build|construct|trade|repair|install|moving|painter|carpent|home",
              "professional-services": r"law|legal|consult|account|advis|financ|recruit|hr|coach|professional",
              "agency": r"agency|marketing|studio|creative|seo|brand|consult",
              "creative": r"portfolio|studio|design|architect|photograph|creative|art",
              "finance": r"financ|bank|insur|wealth|invest|account|fintech|payment",
              "food": r"restaurant|cafe|café|bakery|food|bar|coffee|pizza|catering",
              "health-wellness": r"clinic|dental|dentist|therap|physio|yoga|spa|wellness|health|medical|fitness|gym",
              "software": r"saas|software|app|ai|developer|platform|tech|startup|product",
              "industrial": r"logistic|freight|shipping|courier|manufactur|industrial|transport|truck|warehouse",
              "non-profit": r"charity|nonprofit|non-profit|community|foundation|rescue|ngo",
              "real-estate": r"real estate|property|realtor|homes|architect|interior|developer|rental",
              "kids-education": r"school|education|kids|tutor|course|class|academy|learning",
              "events": r"event|conference|summit|meetup|festival|hackathon|expo|concert|gig|launch|ticket"}


def hero_pick(site):
    """A library hero of this template's sharing pool that fits the business, fills from words and photos only (no free-form
    story cards), and isn't the template style's own hero layout or one of this workspace's last hero layouts. Once per build."""
    site = Path(site); I = info(site); st = load(site)
    if st.get("hero_lib"): return st["hero_lib"]
    sys.path.insert(0, str(LIB / "heroes")); import lib as HL
    skill = skill_of(I)
    try: ad = json.loads((LIB / "heroes" / "adapters" / (skill + ".json")).read_text())
    except Exception: return {"error": "no hero adapter for %s" % skill}
    fam = ad.get("family") or "local"; native = set(ad.get("native_groups") or [])
    hist = hist_dir() / "heroes.json"
    try: recent = json.loads(hist.read_text())
    except Exception: recent = []
    if recent and isinstance(recent[0], str): recent = [{"id": "", "group": g} for g in recent]
    rx = HERO_WORDS.get(I.get("parent"), r".")
    soft = I.get("parent") == "software"
    # a finance business that sells a PRODUCT (an app, platform, card, payments, API) is shown like software: its product hero
    # (2026-11-01: "What about a Fintech Startup?"); a finance SERVICE (wealth manager, accountant, broker) keeps library heroes
    _sells = " ".join(str(v) for v in ((I.get("ai") or {}).get("sells"), (I.get("ai") or {}).get("why"), (I.get("notes") or {}).get("niche")) if v)
    if I.get("parent") == "finance" and re.search(r"\b(app|apps|platform|card|cards|payments?|api|wallet|software|saas|neobank|fintech|tool|dashboard)\b", _sells, re.I) \
            and not re.search(r"\b(advis\w*|wealth manag\w*|accountan\w*|bookkeep\w*|broker\w*|planner|consult\w*|insurance agen\w*)\b", _sells, re.I):
        soft = True
    if soft:      # 2026-11-01: SaaS / software / AI tool / app sites always keep the template's own hero (filled with THIS product)
        st["hero_lib"] = {"id": "template", "group": "template/own", "skill": skill, "keep": True}
        try: hist.write_text(json.dumps(([{"id": "template", "group": "template/own"}] + recent)[:12]))
        except Exception: pass
        save(site, st); return st["hero_lib"]
    # the page's tone (2026-10-30: "when the total design is light, the hero should follow it; dark → dark tone too")
    try:
        bg = theme_vars(site).get("--gs-bg", "#ffffff"); r_, g_, b_ = (int(bg[i:i + 2], 16) / 255 for i in (1, 3, 5)); light = (0.2126 * r_ + 0.7152 * g_ + 0.0722 * b_) > 0.5
    except Exception: light = True
    tone_ok = lambda m: (((m.get("shape") or {}).get("band") or "paper") not in ("dark",)) if light else (((m.get("shape") or {}).get("band") or "") in ("dark", "photo", "colour"))
    # SaaS / software: the product is the hero (2026-10-30): product-screen heroes (the AI draws the screen from the style's
    # mock-up kit, story = composed per build), never a photo-only hero
    PRODUCT = re.compile(r"product|window|dashboard|app|console|board|cards|chat|composer|screen|stage|bento|kpi|phone|device|sheet|field", re.I)
    pool = [(hid, m) for hid, m in HL.load_heroes().items() if m.get("family") == fam and m.get("status") == "ready"
            and (soft or (not (m.get("freedom") or {}).get("story") and "story" not in ((m.get("slots") or {}).get("required") or [])))
            and (not soft or (PRODUCT.search(m.get("layout_group") or "") and "photo" not in (m.get("layout_group") or "")))
            and (soft or (m.get("layout_group") not in native and not hid.startswith(skill + "-")))]   # software may use its own style's heroes too
    pool = [x for x in pool if tone_ok(x[1])] or pool
    fit0 = [(h, m) for h, m in pool if any(re.search(rx, x, re.I) for x in m.get("industries") or [])]
    fit = fit0 + [x for x in pool if x not in fit0] if len(fit0) < 4 else fit0          # a short list repeats too often: the whole pool, fits first
    geo = lambda m: (m.get("layout_group") or "").split("/")[0]
    r_ids = {x.get("id") for x in recent[:6]}; r_grp = {x.get("group") for x in recent[:6]}; r_geo = {(x.get("group") or "").split("/")[0] for x in recent[:2]}
    fresh = ([(h, m) for h, m in fit if h not in r_ids and m.get("layout_group") not in r_grp and geo(m) not in r_geo]
             or [(h, m) for h, m in fit if h not in r_ids and m.get("layout_group") not in r_grp] or [(h, m) for h, m in fit if h not in r_ids] or fit)
    if not fresh: return {"error": "no library hero fits"}
    rng = random.Random(hashlib.sha1((site.name + str(I.get("at")) + "hero").encode()).hexdigest())
    fresh = [x for x in fresh if x in fit0] or fresh       # heroes made for this kind of business first
    choices = sorted(fresh, key=lambda x: x[0])
    if soft and "template" not in r_ids:              # 2026-10-30: SaaS / software / AI tool / app sites may keep the template's own hero
        choices.append(("template", {"layout_group": "template/own", "slots": None}))
    hid, m = rng.choice(choices)
    if hid == "template":
        st["hero_lib"] = {"id": "template", "group": "template/own", "skill": skill, "keep": True}
        try: hist.write_text(json.dumps(([{"id": "template", "group": "template/own"}] + recent)[:12]))
        except Exception: pass
        save(site, st); return st["hero_lib"]
    try: hist.write_text(json.dumps(([{"id": hid, "group": m.get("layout_group")}] + recent)[:12]))
    except Exception: pass
    st["hero_lib"] = {"id": hid, "group": m.get("layout_group"), "skill": skill, "slots": m.get("slots"), "copy": m.get("copy"), "needs": m.get("needs"),
                      "story": bool((m.get("freedom") or {}).get("story")), "freedom": m.get("freedom")}
    save(site, st); return st["hero_lib"]


def hero_render(site, content):
    """The template's hero swapped for the picked library hero, filled from hero-content.json (render.py)."""
    import subprocess
    site = Path(site); st = load(site); h = st.get("hero_lib") or hero_pick(site)
    if h.get("keep"):                                 # the template's own hero stays: its words and photo are filled like any section
        st["hero_done"] = time.time(); save(site, st)
        return "The template's own hero stays (filled with this business's words and photo, the button kit and the site's tagline)."
    try: cj = json.loads(Path(content).read_text())
    except Exception: return "hero-content.json isn't valid JSON."
    miss = [k + " = " + str(cj[k]) for k in cj if re.fullmatch(r"image\d*", k) and not (site / str(cj[k])).is_file()]
    if miss: return "Hero not rendered: these photos aren't in the site folder: %s (paths are relative to the site folder, e.g. images/hero.webp)." % ", ".join(miss)
    page = site / "index.html"; txt = page.read_text(errors="ignore")
    if "<!--shared-hero:start-->" not in txt and "<!--HERO-->" not in txt:
        sp = soup(site); secs = sections(sp)
        nh = [s_["name"] for s_ in (info(site).get("notes") or {}).get("sections", []) if s_.get("kind") == "hero"]
        name = (nh[0] if nh and nh[0] in dict(secs) else None) or (secs[0][0] if secs else None)
        el = sp.find(attrs={"data-gs-section": name}) if name else None
        if el is None: return "No hero section found."
        from bs4 import Comment
        el.replace_with(Comment("HERO")); page.write_text(str(sp))
    r = subprocess.run([sys.executable, str(LIB / "heroes" / "render.py"), h["id"], "--skill", h["skill"], "--content", str(content),
                        "--page", str(page), "--assets-dir", "shared-hero"], capture_output=True, text=True, timeout=120)
    if r.returncode != 0: return "Hero not rendered: " + (r.stderr or r.stdout)[-500:]
    sp = soup(site); el = sp.find(attrs={"data-shared-hero": True})
    if el is not None:
        if not el.has_attr("data-gs-section"): el["data-gs-section"] = "hero-lib"
        kit_buttons(site, el)                  # the hero uses the site's own buttons, never the library's
        page.write_text(str(sp))
    st["hero_done"] = time.time(); save(site, st)
    return "Hero %s is in." % h["id"]


# notes to the site owner that must never be on the page (2026-10-30): they go in the chat message instead
OWNER_NOTE = re.compile(r"not (yet )?connected|coming soon|before (you )?publish|replace (this|it|them|before)|add your |"
                        r"placeholder|lorem ipsum|\btodo\b|sample (review|story|homeowner|testimonial|content)|illustrative|"
                        r"setup pending|edit this|your (text|logo|photo) here", re.I)


def owner_notes(site):
    """Visible words on the page that talk to the owner, not the visitor → [(where, text)]."""
    sp = soup(site); out = []
    for el in sp.find_all(string=OWNER_NOTE):
        p = el.parent
        if p is None or p.name in ("script", "style", "title", "noscript") or p.find_parent(attrs={"hidden": True}) or p.find_parent(["script", "style", "template"]): continue
        sec = p.find_parent(attrs={"data-gs-section": True})
        out.append(((sec["data-gs-section"] if sec else p.name), re.sub(r"\s+", " ", str(el)).strip()[:80]))
    return out[:12]


# ---------- does the page make sense as a whole? (2026-10-30) ----------
STOPW = set(("a an the and or of for to in on at by with your our we you us is are be it its from this that more all "
             "service services help home homes request contact get call learn now today book free").split())
STAT_CLS = re.compile(r"stat|num|metric|figure|value|count|kpi|big|__n$|-n$", re.I)


def meaning(site):
    """Code checks of the page's sense → review issues: the same short facts repeated across sections (a hero card strip, a
    numbers block and a CTA strip all saying "24/7 · Dallas · family-owned"), and number blocks without real numbers."""
    site = Path(site); I = info(site); sp = soup(site); out = []
    biz = set(re.findall(r"[a-z0-9/]+", " ".join((I.get("notes") or {}).get("business", "") or "").lower()))
    try: biz |= set(re.findall(r"[a-z0-9/]+", (sp.title.get_text() if sp.title else "").lower().split("|")[0].split("—")[0]))
    except Exception: pass
    notes = {s["name"]: s for s in (I.get("notes") or {}).get("sections", [])}
    labels = {}
    for n, el in sections(sp):
        L = []
        for x in el.find_all(["h1", "h2", "h3", "h4", "strong", "b", "dt", "li", "span", "p", "small"]):
            if x.find(["h1", "h2", "h3", "h4", "p", "li", "div", "span", "b", "strong", "small"]) or x.find_parent(["a", "button", "nav", "label", "option"]): continue
            txt = re.sub(r"\s+", " ", x.get_text(" ", strip=True))
            if not txt or len(txt.split()) > 4: continue
            w = {y for y in re.findall(r"[a-z0-9/]+", txt.lower().replace("-", " ")) if (y not in STOPW and y not in biz and len(y) > 2) or re.fullmatch(r"\d+/\d+", y)}
            if w: L.append((txt, w))
        labels[n] = L
        stats_kind = (notes.get(n) or {}).get("kind") == "stats"
        vv = el.find_all(class_=STAT_CLS) or (el.find_all(["b", "strong"]) if stats_kind else [])
        vals = [re.sub(r"\s+", " ", v.get_text(" ", strip=True)) for v in vv if len(v.get_text(" ", strip=True).split()) <= 3]
        vals = [v for v in vals if v]
        if (stats_kind or len(vals) >= 3) and len(vals) >= 3 and sum(bool(re.search(r"\d", v)) for v in vals) < len(vals) / 2:
            out.append({"where": n, "what": "A numbers block without real numbers (%s): it reads as filler." % ", ".join(vals[:4]),
                        "fix": "Give it real figures the customer gave (years, homes served, response time), marked as samples when "
                               "they're samples, or turn it into something this business needs (a service area list, guarantees), or hide it."})
    names = list(labels); pairs = []
    for i, a in enumerate(names):
        for b in names[i + 1:]:
            same, seen_w = [], []
            for ta, wa in labels[a]:
                hit = next((tb for tb, wb in labels[b] if len(wa & wb) >= max(1, min(len(wa), len(wb)) * 0.5)), None)
                if hit and not any(wa & s_ for s_ in seen_w): same.append((ta, hit)); seen_w.append(wa)   # distinct facts only
            if len(same) >= 3: pairs.append((a, b, same))
    if pairs:
        secs = sorted({x for a, b, _ in pairs for x in (a, b)}, key=names.index)
        out.append({"where": ", ".join(secs), "what": "Sections repeat the same short facts: %s. The page says one thing several times." % (
                        "; ".join("%s and %s both say %s" % (a, b, ", ".join("'%s'" % x for x, _ in same[:4])) for a, b, same in pairs[:3])),
                    "fix": "Keep each fact once, where it matters most (usually the hero), and give the other sections their own job: "
                           "what this business does, how it works, proof, the answer to a doubt."})
    return out


# ---------- taglines: one design for the whole site, hero included, never the template's (2026-10-30) ----------
def tagline_of(sec):
    """The section's tagline: the short line just above its main heading (eyebrow / kicker), or None."""
    h = sec.find(["h1", "h2"])
    if not h: return None
    for cand in [h.find_previous_sibling(True)] + ([h.parent.find_previous_sibling(True)] if h.parent is not sec else []):
        if cand is None or cand.name in ("h1", "h2", "h3", "img", "picture", "figure", "ul", "ol", "form", "a", "button"): continue
        cls = " ".join(cand.get("class") or [])
        if re.search(r"rating|stars?|review|nav|arrow|meta|frame|media|photo|logo|price|stat", cls, re.I): continue
        if cand.name not in ("p", "span", "small", "strong", "em") and not re.search(r"eyebrow|kicker|overline|tagline|tag\b|label|chip|badge", cls, re.I): continue
        tx = cand.get_text(" ", strip=True)
        if tx and len(tx.split()) <= 7 and len(tx) <= 60 and not re.match(r"^[\d.,/★\s]+$", tx): return cand
    return None


def tagline_family(el):
    """(base class, icon) — what makes a tagline look like itself; a --modifier (a dark-band version) is the same design."""
    svg = el.find("svg")
    if svg is not None:
        d = " ".join(p.get("d", "") for p in svg.find_all(["path", "circle", "rect", "line", "polyline"]) for _ in [0])[:300] or str(svg)[:300]
        d = " ".join(str(x) for x in svg.find_all(True))[:400] if not d.strip() else d
        icon = "svg:" + hashlib.sha1(d.encode()).hexdigest()[:8]
    else:
        tx = el.get_text("", strip=True); icon = ("glyph:" + tx[0]) if tx and not tx[0].isalnum() else "none"
    cls = [c for c in (el.get("class") or []) if not re.match(r"(reveal|rv|is-|in-view|m-|fx|t-)", c)]
    return ((cls[0].split("--")[0] if cls else el.name), icon)


def taglines(sp):
    return [(n, tagline_of(el)) for n, el in sections(sp) if tagline_of(el) is not None]


def tagline_rows(site):
    st = load(site); tl = taglines(soup(site)); bad = []
    if len(tl) < 2: return bad
    fam = {n: tagline_family(el) for n, el in tl}
    from collections import Counter
    main_ = Counter(v for n, v in fam.items() if n != "hero-lib").most_common(1)
    if not main_: return bad
    main_ = main_[0][0]
    odd = [n for n, v in fam.items() if v != main_]
    if odd: bad.append("Taglines don't match: %s use a different tagline design than the rest. One tagline design for the whole site, the hero's included (the same mark / icon and class on every section)." % ", ".join(odd))
    t0 = st.get("tag0")
    if t0 and tuple(t0) == main_:
        bad.append("The taglines still look like the template's (same design and icon: %s). Give this site its own: a new mark or icon beside each tagline (or a new tagline shape), in the style's parts, on the hero and every section." % main_[0])
    return bad


def lock(site):
    """Style lock + restructure check → [problems]."""
    site = Path(site); st = load(site); bad = []
    if not st.get("restructure"): return ["Run `gstplbuild.py plan <site>` first (after the fill)."]
    was, now_ = st.get("theme_vars") or {}, theme_vars(site)
    diff = [k for k, v in was.items() if k in now_ and now_[k] != v]
    if diff: bad.append("The theme's %s changed after the plan: the template's fonts and colours stay as they are (put them back in "
                        "the builder's Style panel values: %s)." % (", ".join(diff[:6]), "; ".join("%s %s" % (k, was[k]) for k in diff[:6])))
    needed = 0
    for rel, o in (st.get("css") or {}).items():
        if Path(rel).name in THEME: continue
        p = site / rel
        if not p.exists(): bad.append("%s was deleted: put it back." % rel); continue
        b = p.read_bytes(); snap = gs(site) / "tplbuild-css" / rel.replace("/", "__")
        if len(b) >= o["len"] and hashlib.sha256(b[:o["len"]]).hexdigest()[:16] == o["sha"]:
            new = b[o["len"]:].decode("utf-8", "replace")
        elif snap.exists():                                   # changed bytes: fine if only the builder re-pointed colours
            was, now_t = css_norm(snap.read_text(errors="ignore")), css_norm(b.decode("utf-8", "replace"))
            if not now_t.startswith(was):
                bad.append("%s: an existing rule was edited or removed. The template's rules never change: add new rules at the end of the file instead." % rel); continue
            raw = b.decode("utf-8", "replace"); grow = len(raw) - len(snap.read_text(errors="ignore"))
            new = raw[-grow:] if grow > 0 else ""                 # the added rules as written (their own colours still count)
        else:                                                 # an older build without the saved copy: can't tell, so don't block
            continue
        for i, line in enumerate(new.splitlines(), 1):
            if "needed:" in line: needed += 1; continue
            code = re.sub(r"/\*.*?\*/", "", line)
            if re.search(r"\bfont-family\s*:", code): bad.append("%s (new rules, line %d): font-family — the template's fonts only (its heading/body classes)." % (rel, i))
            if re.search(r"\bfont-size\s*:(?![^;]*var\()", code): bad.append("%s (new rules, line %d): font-size — use the template's own type classes or var(--…) sizes." % (rel, i))
            if re.search(r"#[0-9a-fA-F]{3,8}\b|\brgba?\(|\bhsla?\(", re.sub(r"var\([^)]*\)", "", code)):
                bad.append("%s (new rules, line %d): a colour of its own — take colours from the theme: var(--gs-…) or the template's own --tokens." % (rel, i))
    for rel in [str(p.relative_to(site)) for p in css_files(site)]:
        if rel not in (st.get("css") or {}):
            txt = (site / rel).read_text(errors="ignore")
            if re.search(r"\bfont-family\s*:", txt): bad.append("%s: a new stylesheet with its own fonts — use the template's." % rel)
    for where, txt in owner_notes(site):
        bad.append("'%s' (%s) is a note to the owner, not words for visitors: take it off the page. A missing detail is left out "
                   "(say it in your last chat message), a form keeps its real button text with data-gs-form=\"%s\", and "
                   "samples are marked only with data-gs-sample (the builder badges them; never a visible \"sample\" label)."
                   % (txt, where, "bilvo" if os.environ.get("WS_FORMS") == "1" else "unconnected"))
    if plan_first(site):
        bad += leftover_rows(site)
        if load(site).get("kit"): bad += kit_rows(site)
    if needed > MAX_NEEDED: bad.append("%d rules say 'needed:' — at most %d exceptions to the template's style." % (needed, MAX_NEEDED))
    bad += order_rows(site)
    bad += tagline_rows(site)
    bad += drawing_rows(site)
    sp = soup(site); now = {n: el for n, el in sections(sp)}
    if not (st.get("hero_lib") or {}).get("keep") and not sp.find(attrs={"data-shared-hero": True}): bad.append("The hero isn't the library hero any more: render it again (`gstplbuild.py hero <site> --render <hero-content.json>`).")
    foot = sp.find(attrs={"data-gs-section": "footer"}) or sp.find("footer")
    fo = st.get("footer") or {}
    if foot is not None and fo.get("shape") and difflib.SequenceMatcher(None, fo["shape"], shape(foot)).ratio() > 0.82:
        bad.append("The footer still has the template's layout: rebuild it (%s)." % (("as the style's " + fo["how"][8:]) if fo.get("how", "").startswith("variant ") else "a new arrangement in the template's style"))
    orig = set(st.get("sections0") or [])
    try: cards = card_rows(site)
    except Exception as e: cards = {}; print("(card check: %s)" % repr(e)[:120], file=sys.stderr)
    fresh = sum(1 for n, el in now.items() if n == "hero-lib" or n not in orig or cards.get(n) == ""
                or difflib.SequenceMatcher(None, st["shapes"].get(n, ""), shape(el)).ratio() <= 0.82)
    if now and fresh / len(now) < FRESH_MIN:
        bad.append("Only %d of %d sections are fresh (restructured or new) — at least %d%%: restructure or replace more of the FRESH sections." % (fresh, len(now), round(FRESH_MIN * 100)))
    for n in st["restructure"]:
        el = now.get(n)
        if el is None: continue                    # hidden or replaced by a new section
        if n in cards:                             # a card redesign: judged by its cards, not by the whole section's layout
            if cards[n]: bad.append(cards[n])
            continue
        r = difflib.SequenceMatcher(None, st["shapes"].get(n, ""), shape(el)).ratio()
        if r > 0.82: bad.append("Section '%s' is FRESH but still has the template's layout (%.0f%% the same structure): restructure it, or replace it with a new section for its job — in the template's own style." % (n, 100 * r))
    hd = site_header(sp); he = st.get("header") or {}
    if hd is not None and he.get("shape") and difflib.SequenceMatcher(None, he["shape"], shape(hd)).ratio() > 0.82:
        bad.append("The header still has the template's layout: rebuild it (%s)." % (("as the style's " + he["how"][8:]) if he.get("how", "").startswith("variant ") else "a new arrangement of its logo, links and button"))
    for n in st.get("kept") or []:
        el = now.get(n)
        if el is not None and difflib.SequenceMatcher(None, st["shapes"].get(n, ""), shape(el)).ratio() < 0.9:
            bad.append("Section '%s' is a kept section but its layout changed: only the FRESH sections change layout (put it back; words and photos may change)." % n)
    return bad


def changed(site):
    """The sections the review looks at: the restructured ones and the new ones, page order."""
    st = load(site); old = set(st.get("sections0") or [])
    out = [n for n, _ in sections(soup(site)) if n in st.get("restructure", []) or n not in old]
    return out + (["footer"] if st.get("footer") else [])


SHOT_JS = r"""(async()=>{const s=document.createElement('style');s.textContent='*,*::before,*::after{animation:none!important;transition:none!important;scroll-behavior:auto!important}[data-gs-fx],[data-reveal],.reveal,[class*="fade"]{opacity:1!important;transform:none!important;filter:none!important}';document.head.appendChild(s);
for(let y=0;y<document.documentElement.scrollHeight;y+=600){window.scrollTo(0,y);await new Promise(r=>setTimeout(r,60))}window.scrollTo(0,0);await new Promise(r=>setTimeout(r,500));
const out={};document.querySelectorAll('[data-gs-section]').forEach(e=>{const r=e.getBoundingClientRect();out[e.getAttribute('data-gs-section')]=[r.left+scrollX,r.top+scrollY,r.width,r.height]});return JSON.stringify(out)})()"""


def _shoot(site, names, folder, widths=(("desktop", 1440), ("phone", 390)), ref=None):
    """Pictures of these sections → {name-label: file}."""
    import base64, gsimport
    d = gs(site) / "tplreview" / folder; d.mkdir(parents=True, exist_ok=True)
    for f in d.glob("*.png"): f.unlink()
    g = gsimport.Guard(); b = gsimport.Cdp(g, size="1440,1000"); made = {}
    try:
        t = b.call("Target.createTarget", {"url": "about:blank"})["result"]["targetId"]
        sid = b.call("Target.attachToTarget", {"targetId": t, "flatten": True})["result"]["sessionId"]
        b.call("Page.enable", sid=sid)
        for label, w in widths:
            b.call("Emulation.setDeviceMetricsOverride", {"width": w, "height": 1000, "deviceScaleFactor": 1, "mobile": w < 600}, sid=sid)
            b.call("Page.navigate", {"url": (Path(site) / "index.html").resolve().as_uri()}, sid=sid)
            for _ in range(40):
                time.sleep(0.25)
                if gsimport._val(b.call("Runtime.evaluate", {"expression": "document.readyState", "returnByValue": True}, sid=sid)) == "complete": break
            boxes = json.loads(gsimport._val(b.call("Runtime.evaluate", {"expression": SHOT_JS, "awaitPromise": True, "returnByValue": True}, sid=sid, timeout=60)) or "{}")
            for n in list(names) + ([ref] if ref and label == "desktop" else []):
                bx = boxes.get(n)
                if not bx or bx[3] < 10: continue
                r = b.call("Page.captureScreenshot", {"format": "png", "captureBeyondViewport": True,
                                                      "clip": {"x": 0, "y": max(0, bx[1]), "width": w, "height": min(4000, bx[3]), "scale": 1}}, sid=sid, timeout=60)
                f = d / ("%s-%s%s.png" % (n, label, "-REFERENCE-kept" if n == ref else ""))
                f.write_bytes(base64.b64decode(r["result"]["data"])); made["%s-%s" % (n, label)] = str(f)
    finally:
        b.close(); g.close()
    return made


FRAME_JS = r"""(()=>{const W=innerWidth,out=[];
const box=(e,cs)=>/^(IMG|VIDEO|FIGURE|PICTURE|SECTION|FOOTER|ARTICLE)$/.test(e.tagName)||(cs.backgroundImage&&cs.backgroundImage!='none')||(cs.backgroundColor&&!/rgba\(0, 0, 0, 0\)|transparent/.test(cs.backgroundColor));
const clip=(e)=>{let r=e.getBoundingClientRect(),l=r.left,rt=r.right;for(let p=e.parentElement;p&&p!==document.body;p=p.parentElement){const c=getComputedStyle(p);
  if(c.overflowX!='visible'||c.overflow!='visible'||c.clipPath!='none'){const q=p.getBoundingClientRect();l=Math.max(l,q.left);rt=Math.min(rt,q.right)}}return [l,rt,r.width,r.height]};
document.querySelectorAll('[data-gs-section]').forEach(sec=>{const n=sec.getAttribute('data-gs-section');if(n=='header')return;
 [sec,...sec.querySelectorAll('*')].forEach(e=>{const r=e.getBoundingClientRect();if(r.width<120||r.height<20)return;const cs=getComputedStyle(e);
  if(cs.visibility=='hidden'||cs.display=='none'||+cs.opacity==0||!box(e,cs))return;const c=clip(e);if(c[1]-c[0]<100)return;
  out.push({s:n,el:(e.tagName.toLowerCase()+'.'+((e.className||'')+'').trim().split(/\s+/)[0]).replace(/\.$/,''),l:Math.round(c[0]),r:Math.round(c[1])})})});
return JSON.stringify({W,boxes:out.slice(0,900)})})()"""


def frame_boxes(site):
    """{label: {"W": width, "boxes": [{s, el, l, r}]}} — every block's visible edges (clipped by its frames) at desktop and phone."""
    import gsimport
    g = gsimport.Guard(); b = gsimport.Cdp(g, size="1440,1000"); res = {}
    try:
        t_ = b.call("Target.createTarget", {"url": "about:blank"})["result"]["targetId"]
        sid = b.call("Target.attachToTarget", {"targetId": t_, "flatten": True})["result"]["sessionId"]
        b.call("Page.enable", sid=sid)
        for label, w in (("desktop", 1440), ("phone", 390)):
            b.call("Emulation.setDeviceMetricsOverride", {"width": w, "height": 1000, "deviceScaleFactor": 1, "mobile": w < 600}, sid=sid)
            b.call("Page.navigate", {"url": (Path(site) / "index.html").resolve().as_uri()}, sid=sid)
            for _ in range(40):
                time.sleep(0.25)
                if gsimport._val(b.call("Runtime.evaluate", {"expression": "document.readyState", "returnByValue": True}, sid=sid)) == "complete": break
            b.call("Runtime.evaluate", {"expression": SHOT_JS, "awaitPromise": True, "returnByValue": True}, sid=sid, timeout=60)
            res[label] = json.loads(gsimport._val(b.call("Runtime.evaluate", {"expression": FRAME_JS, "returnByValue": True}, sid=sid)) or "{}")
    finally:
        b.close(); g.close()
    return res


def frame_edges(boxes):
    """The template's own block edges per width (where its bands, cards and photos start and end)."""
    return {k: {"L": sorted({x["l"] for x in v.get("boxes", [])}), "R": sorted({x["r"] for x in v.get("boxes", [])})} for k, v in boxes.items()}


def frame_rows(site):
    """Blocks of the restructured / new sections that run off the screen, or break out of the template's own edges (they line
    up with no band, card or photo edge the template has) → review issues. True edge-to-edge bands are fine."""
    st = load(site); E = st.get("edges") or {}; mine = set(changed(site)); out, seen = [], set()
    for label, v in frame_boxes(site).items():
        W = v.get("W") or 1440; L = E.get(label, {}).get("L") or []; R = E.get(label, {}).get("R") or []
        near = lambda x, xs: any(abs(x - y) <= 4 for y in xs)
        for x in v.get("boxes", []):
            if x["s"] not in mine: continue
            if x["l"] < -1 or x["r"] > W + 1: why = "runs off the screen"
            elif (x["l"] <= 1 and x["r"] >= W - 1) or not L or (near(x["l"], L) and near(x["r"], R)): continue
            elif x["l"] < min(L) - 3 or x["r"] > max(R) + 3: why = "sticks out past the page's edges"
            else: continue
            k = (x["s"], x["el"], label, why)
            if k in seen: continue
            seen.add(k)
            out.append({"where": "%s, %s (%s)" % (x["s"], x["el"], label), "what": "It %s: it spans %d to %dpx on a %dpx-wide screen." % (why, x["l"], x["r"], W),
                        "fix": "Keep it inside the page's container like the sections around it (same max width and side padding), "
                               "or make it a true edge-to-edge band; on phones, size it to the screen (max-width: 100%)."})
    return out[:14]


# ---------- the hero's tone follows the page ----------
def tone_rows(site):
    """A light site has a light hero, a dark site a dark one (the hero's mean brightness against the page background)."""
    from PIL import Image, ImageStat
    st = load(site)
    try:
        bg = theme_vars(site).get("--gs-bg", "#ffffff"); r_, g_, b_ = (int(bg[i:i + 2], 16) / 255 for i in (1, 3, 5)); page = 0.2126 * r_ + 0.7152 * g_ + 0.0722 * b_
    except Exception: return []
    shot = _shoot(site, ["hero-lib"], "tone", (("desktop", 1440),)).get("hero-lib-desktop")
    if not shot: return []
    hero = ImageStat.Stat(Image.open(shot).convert("L")).mean[0] / 255
    if page > 0.6 and hero < 0.45:
        return ["The hero is dark (%d%% brightness) on a light site: give it the site's light tone — a light band behind the copy, a light "
                "photo or a soft light scrim — so it belongs to the page." % round(hero * 100)]
    if page < 0.3 and hero > 0.7:
        return ["The hero is bright (%d%% brightness) on a dark site: give it the site's dark tone." % round(hero * 100)]
    return []


# ---------- a section's head lines up (2026-10-30: "big alignment and spacing issues") ----------
ALIGN_JS = r"""(()=>{const out=[];const vis=e=>{if(!e)return false;const r=e.getBoundingClientRect(),c=getComputedStyle(e);return r.width>4&&r.height>4&&c.display!='none'&&c.visibility!='hidden'};
const txt=e=>(e.innerText||'').trim();
document.querySelectorAll('[data-gs-section]').forEach(sec=>{if(sec.parentElement&&sec.parentElement.closest('[data-gs-section]'))return;const n=sec.getAttribute('data-gs-section');if(n=='header'||n=='footer')return;
 const h=sec.querySelector('h1,h2');if(!vis(h))return;const g=h.parentElement;
 let tag=h.previousElementSibling;if(!tag&&g!==sec)tag=g.previousElementSibling;if(tag&&(txt(tag).split(/\s+/).length>7||/^(IMG|PICTURE|FIGURE|UL|OL|FORM)$/.test(tag.tagName)))tag=null;
 let lead=h.nextElementSibling;if(lead&&!/^(P|DIV)$/.test(lead.tagName))lead=null;if(lead&&(txt(lead).length<20||lead.querySelector('img,ul,form,a.btn,button')))lead=null;
 let btn=[...g.querySelectorAll('a,button')].find(b=>/btn|button|cta/i.test(b.className+'')&&vis(b)&&!b.closest('form'))||null;
 if(btn&&btn.parentElement&&btn.parentElement!==g&&btn.parentElement.querySelectorAll('a,button').length>1)btn=btn.parentElement;   // a row of buttons lines up as one
 const R=e=>{const r=e.getBoundingClientRect();return [Math.round(r.left),Math.round(r.right)]};
 const range=e=>{const rg=document.createRange();rg.selectNodeContents(e);const rs=[...rg.getClientRects()];if(!rs.length)return R(e);return [Math.round(Math.min(...rs.map(x=>x.left))),Math.round(Math.max(...rs.map(x=>x.right)))]};
 const ca=getComputedStyle(h).textAlign;const hr=range(h),hb=R(h);const centred=Math.abs((hb[0]+hb[1])/2-(hr[0]+hr[1])/2)<4&&(Math.abs(hr[0]-hb[0])>20||ca=='center');   // judged by where the words really sit
 const items=[['tagline',tag],['text',lead],['button',btn]].filter(x=>vis(x[1]));
 const boxed=e=>{const c=getComputedStyle(e);return !/rgba\(0, 0, 0, 0\)|transparent/.test(c.backgroundColor)||parseFloat(c.borderLeftWidth)>0||parseFloat(c.paddingLeft)>4};
 items.forEach(([k,e])=>{const r=(k=='button'||boxed(e))?R(e):range(e);const c=(r[0]+r[1])/2,hc=(hr[0]+hr[1])/2;
  if(centred&&Math.abs(c-hc)>14)out.push({s:n,k,how:'centred',off:Math.round(c-hc)});
  if(!centred&&Math.abs(r[0]-hr[0])>6)out.push({s:n,k,how:'left',off:r[0]-hr[0]})})});return JSON.stringify(out)})()"""


def align_rows(site):
    """In each section the tagline, heading, intro text and main button line up: all centred on one axis, or all on one left edge."""
    import gsimport
    g = gsimport.Guard(); b = gsimport.Cdp(g, size="1440,1000"); out = []
    try:
        t_ = b.call("Target.createTarget", {"url": "about:blank"})["result"]["targetId"]
        sid = b.call("Target.attachToTarget", {"targetId": t_, "flatten": True})["result"]["sessionId"]
        b.call("Page.enable", sid=sid)
        for label, w in (("desktop", 1440), ("phone", 390)):
            b.call("Emulation.setDeviceMetricsOverride", {"width": w, "height": 1000, "deviceScaleFactor": 1, "mobile": w < 600}, sid=sid)
            b.call("Page.navigate", {"url": (Path(site) / "index.html").resolve().as_uri()}, sid=sid)
            for _ in range(40):
                time.sleep(0.25)
                if gsimport._val(b.call("Runtime.evaluate", {"expression": "document.readyState", "returnByValue": True}, sid=sid)) == "complete": break
            b.call("Runtime.evaluate", {"expression": SHOT_JS, "awaitPromise": True, "returnByValue": True}, sid=sid, timeout=60)
            for x in json.loads(gsimport._val(b.call("Runtime.evaluate", {"expression": ALIGN_JS, "returnByValue": True}, sid=sid)) or "[]"):
                out.append("'%s' (%s): the %s is %dpx off the heading's %s — line the tagline, heading, text and button up on one %s." % (
                    x["s"], label, x["k"], abs(x["off"]), "centre" if x["how"] == "centred" else "left edge", "centre line" if x["how"] == "centred" else "left edge"))
    finally:
        b.close(); g.close()
    return out[:10]


# ---------- polish (2026-10-30, Notewise): a box a section doesn't need (a "Rather try it first?" card in the FAQ), a phone
# notch on a card that isn't a phone, and a fixed header that lets the page show through it without a blur ----------
POLISH_JS = r"""(()=>{const vis=e=>{const r=e.getBoundingClientRect(),c=getComputedStyle(e);return r.width>4&&r.height>4&&c.display!='none'&&c.visibility!='hidden'&&+c.opacity>0.05};
const alpha=c=>{const m=(c||'').match(/[\d.]+/g)||[];if(!m.length)return 0;return m.length>3?+m[3]:1};
const out={extra:[],notch:[]};const ASK=/\b(try|start|get started|sign up|see (the )?(plans|pricing)|book|talk to|contact|still have (a )?questions?|need help|ready to)\b/i;
document.querySelectorAll('[data-gs-section]').forEach(sec=>{if(sec.parentElement&&sec.parentElement.closest('[data-gs-section]'))return;const n=sec.getAttribute('data-gs-section');
 if(/^(header|footer|hero|hero-lib)$/.test(n)||/cta|pricing|contact|signup/i.test(n))return;
 const qs=sec.querySelectorAll('details,[aria-expanded],[class*=faq],[class*=acc],[class*=question]').length;
 sec.querySelectorAll('*').forEach(e=>{if(!vis(e))return;const r=e.getBoundingClientRect();if(r.width<160||r.height<80)return;const c=getComputedStyle(e);
  const boxed=(alpha(c.backgroundColor)>0.02&&c.backgroundColor!=getComputedStyle(sec).backgroundColor)||(parseFloat(c.borderTopWidth)>0&&alpha(c.borderTopColor)>0.05);
  if(!boxed||e.closest('[class*=mk-],[class*=mock],[class*=window],[class*=phone],[class*=device]'))return;
  const hd=e.querySelector('h3,h4,h5,strong,b,[class*=title]'),lk=e.querySelector('a,button');const t=(e.innerText||'').trim();
  const k0=(e.className+'').split(' ')[0];const twins=k0&&e.parentElement?[...e.parentElement.children].filter(x=>x!==e&&(x.className+'').split(' ')[0]===k0).length:0;
  const ht=(hd&&hd.innerText||'').trim();const ask=/\?\s*$/.test(ht);if(/^[\d$€£+–-]/.test(ht)||!/[A-Za-z]{3}/.test(ht))return;
  if(hd&&lk&&!twins&&e.querySelectorAll('a,button').length<=2&&t.split(/\s+/).length<45&&!e.querySelector('details,[aria-expanded]')&&!e.closest('details,[aria-expanded],[class*=faq__item],[class*=acc__item]')&&((qs>0&&(ASK.test(t)||e.querySelector('a[href]')))||(ask&&ASK.test(t))))
   out.extra.push({s:n,t:(hd.innerText||'').trim().slice(0,50)})})});
document.querySelectorAll('[class*=notch],[class*=island],[class*=camera],[class*=Notch],[class*=Island]').forEach(e=>{if(!vis(e))return;const r=e.getBoundingClientRect();if(r.width>300||r.height>70)return;
 let a=e.parentElement,dev=null;for(let i=0;i<7&&a;i++,a=a.parentElement){if(/phone|device|iphone|handset/i.test(a.className+'')){dev=a;break}}
 const s=e.closest('[data-gs-section]');const rr=dev?dev.getBoundingClientRect():null;
 if(!dev||rr.width/rr.height>0.62)out.notch.push({s:s?s.getAttribute('data-gs-section'):'?',cls:(e.className+'').split(' ')[0]})});
return JSON.stringify(out)})()"""
HEAD_JS = r"""(()=>{const vis=e=>{const r=e.getBoundingClientRect(),c=getComputedStyle(e);return r.width>4&&r.height>4&&c.display!='none'&&c.visibility!='hidden'};
const alpha=c=>{const m=(c||'').match(/[\d.]+/g)||[];if(!m.length)return 0;return m.length>3?+m[3]:1};
const top=[...document.querySelectorAll('header,[data-gs-section=header],[class*=head],[class*=nav]')].filter(e=>{const c=getComputedStyle(e);return (c.position=='fixed'||c.position=='sticky')&&vis(e)&&e.getBoundingClientRect().top<40});
const hd=top.find(e=>!top.some(o=>o!==e&&o.contains(e)));if(!hd)return 'null';
const els=[hd,...hd.querySelectorAll('*')].filter(e=>vis(e)&&e.getBoundingClientRect().width>300);
const solid=els.some(e=>alpha(getComputedStyle(e).backgroundColor)>=0.92);
const blur=els.some(e=>{const c=getComputedStyle(e);return /blur/.test((c.backdropFilter||'')+(c.webkitBackdropFilter||''))});
const box=els.find(e=>alpha(getComputedStyle(e).backgroundColor)>0.02||parseFloat(getComputedStyle(e).borderTopWidth)>0)||hd;
return JSON.stringify({ok:solid||blur,cls:(box.className+'').split(' ')[0]})})()"""


HELD_JS = r"""(()=>{const out=[];document.querySelectorAll('*').forEach(e=>{const c=getComputedStyle(e);if(!/blur/.test((c.backdropFilter||'')+(c.webkitBackdropFilter||'')))return;
 for(let a=e.parentElement;a&&a!==document.documentElement;a=a.parentElement){for(const an of a.getAnimations()){const t=an.effect&&an.effect.getComputedTiming?an.effect.getComputedTiming():{};
  const ks=an.effect&&an.effect.getKeyframes?an.effect.getKeyframes():[];if(/forwards|both/.test(t.fill||'')&&ks.some(k=>'opacity' in k||'filter' in k))out.push((a.className+'').split(' ')[0]+' ('+(an.animationName||'animation')+')')}}});
 return JSON.stringify([...new Set(out)])})()"""


def polish_rows(site):
    """→ [problems]: unneeded boxes, notches off a phone, a see-through fixed header without blur (desktop + phone)."""
    import gsimport
    g = gsimport.Guard(); b = gsimport.Cdp(g, size="1440,1000"); out = []
    ev = lambda sid, js: gsimport._val(b.call("Runtime.evaluate", {"expression": js, "returnByValue": True}, sid=sid))
    try:
        t_ = b.call("Target.createTarget", {"url": "about:blank"})["result"]["targetId"]
        sid = b.call("Target.attachToTarget", {"targetId": t_, "flatten": True})["result"]["sessionId"]
        b.call("Page.enable", sid=sid)
        for label, w in (("desktop", 1440), ("phone", 390)):
            b.call("Emulation.setDeviceMetricsOverride", {"width": w, "height": 1000, "deviceScaleFactor": 1, "mobile": w < 600}, sid=sid)
            b.call("Page.navigate", {"url": (Path(site) / "index.html").resolve().as_uri()}, sid=sid)
            for _ in range(40):
                time.sleep(0.25)
                if ev(sid, "document.readyState") == "complete": break
            if label == "desktop":                       # before the picture prep (it stops every animation)
                time.sleep(1.5)
                for x in json.loads(ev(sid, HELD_JS) or "[]"):
                    out.append("The blur on a glass bar is switched off by the animation on .%s: an animation that keeps its "
                               "opacity or filter after it ends (fill both / forwards) stops every blur inside it. Make that "
                               "animation 'backwards' instead (new rule at the end of the stylesheet)." % x)
            b.call("Runtime.evaluate", {"expression": SHOT_JS, "awaitPromise": True, "returnByValue": True}, sid=sid, timeout=60)
            r = json.loads(ev(sid, POLISH_JS) or "{}")
            if label == "desktop":
                for x in r.get("extra", []):
                    out.append("'%s': the box '%s' isn't part of this section's job (a side call-to-action card). Take it off; the CTA "
                               "section asks for the action." % (x["s"], x["t"]))
                for x in r.get("notch", []):
                    out.append("'%s': a phone notch (.%s) on a card that isn't a phone. A notch, status bar or home bar only goes on a "
                               "full phone frame in phone proportions; take it off this card." % (x["s"], x["cls"]))
            ev(sid, "scrollTo(0,1400);dispatchEvent(new Event('scroll'))"); time.sleep(0.8)
            h = json.loads(ev(sid, HEAD_JS) or "null")
            if h and not h.get("ok"):
                out.append("The fixed header (.%s, %s) lets the page show through it with no blur once you scroll: give its bar a "
                           "backdrop blur (backdrop-filter: blur(16px), with -webkit-) or a solid background, in a new rule at the end "
                           "of the stylesheet." % (h["cls"], label))
    finally:
        b.close(); g.close()
    return list(dict.fromkeys(out))[:10]


# ---------- card sections get a card redesign instead of a full restructure, some of the time (2026-10-31: "in sections
# where they use mostly cards … services, reviews, pricing … we can change the column numbers, the card structure, card
# redesign etc instead of changing the full section structure … 4 column cards are the max") ----------
CARD_KINDS = ("services", "reviews", "pricing", "team", "features", "process", "work", "offer", "stats", "problems", "guarantee", "blog", "areas", "schedule")
MAX_COLS = 4
CARD_SHARE = 0.6           # of the FRESH card sections that get the card redesign (the rest: a full restructure, as before)
CARDS_JS = r"""((names)=>{const vis=e=>{const r=e.getBoundingClientRect(),c=getComputedStyle(e);return r.width>4&&r.height>4&&c.display!='none'&&c.visibility!='hidden'};
const out={};for(const n of names){const sec=document.querySelector('[data-gs-section="'+n+'"]');if(!sec)continue;let best=null;
 sec.querySelectorAll('*').forEach(p=>{const k=[...p.children].filter(c=>vis(c)&&c.getBoundingClientRect().width>=120&&c.getBoundingClientRect().height>=60&&(c.innerText||'').trim().split(/\s+/).length>=3);if(k.length<3)return;
  const cl=e=>((e.className+'').split(/\s+/).filter(x=>x&&!/^(m-|is-|js-|reveal|aos|fade|in-view)/.test(x))[0]||e.tagName);
  const c0=cl(k[0]);const same=k.filter(c=>cl(c)===c0);if(same.length<3)return;
  if(!best||same.length>best.n){const t0=same[0].getBoundingClientRect().top;best={n:same.length,cols:same.filter(c=>Math.abs(c.getBoundingClientRect().top-t0)<12).length,cls:c0,w:Math.round(same[0].getBoundingClientRect().width)}}});
 if(best)out[n]=best}return JSON.stringify(out)})"""
COLS_JS = r"""(()=>{const vis=e=>{const r=e.getBoundingClientRect(),c=getComputedStyle(e);return r.width>4&&r.height>4&&c.display!='none'&&c.visibility!='hidden'};const out=[];
document.querySelectorAll('[data-gs-section]').forEach(sec=>{if(sec.parentElement&&sec.parentElement.closest('[data-gs-section]'))return;const n=sec.getAttribute('data-gs-section');if(/^(header|footer|hero|hero-lib)$/.test(n)||sec.hasAttribute('data-shared-hero'))return;
 sec.querySelectorAll('*').forEach(p=>{if(/logo|brand|marquee|ticker|tick|gallery|thumb|icon|chip|tag|badge|dot|step-?nav|tabs?$|strip|track/i.test(p.className+'')||p.closest('[data-mock],.mk,[class*=mk-],[class*=mock],[class*=chart],[class*=funnel],[class*=window],[class*=screen]'))return;
  const k=[...p.children].filter(c=>vis(c)&&c.getBoundingClientRect().width>=150&&c.getBoundingClientRect().height>=80&&(c.innerText||'').trim().split(/\s+/).length>=3);if(k.length<5)return;
  const t0=k[0].getBoundingClientRect().top;const row=k.filter(c=>Math.abs(c.getBoundingClientRect().top-t0)<12);
  if(row.length>4&&row.every(c=>Math.abs(c.getBoundingClientRect().width-row[0].getBoundingClientRect().width)<row[0].getBoundingClientRect().width*0.2))out.push({s:n,cols:row.length})})});
return JSON.stringify(out)})()"""


# the Bilvo layout check's "column-imbalance" rule (ui/uicheck.js), run before the review steps (2026-10-31: Ironvale's
# form and stats sections failed it 3 check rounds, were waived, then failed their design reviews for the same short column)
BALANCE_JS = r"""(()=>{const vis=e=>{const r=e.getBoundingClientRect(),c=getComputedStyle(e);return r.width>4&&r.height>4&&c.display!='none'&&c.visibility!='hidden'&&+c.opacity>0.05};
const words=e=>(e.innerText||'').trim().split(/\s+/).filter(Boolean).length;const clear=c=>c==='rgba(0, 0, 0, 0)'||c==='transparent';
const box=c=>{let t=1e9,b=-1e9;c.querySelectorAll('*').forEach(d=>{if(!vis(d))return;const leaf=!d.children.length||/^(IMG|SVG|PICTURE|VIDEO|INPUT|TEXTAREA|SELECT|BUTTON|IFRAME)$/i.test(d.tagName);if(!leaf)return;const r=d.getBoundingClientRect();t=Math.min(t,r.top);b=Math.max(b,r.bottom)});return b>t?{t,b}:null};
const out=[],ONLY=BAL_ONLY;document.querySelectorAll('[data-gs-section]').forEach(sec=>{if(sec.parentElement&&sec.parentElement.closest('[data-gs-section]'))return;const n=sec.getAttribute('data-gs-section');
 if(/^(header|footer|hero|hero-lib)$/.test(n)||sec.hasAttribute('data-shared-hero')||!(ONLY.includes(n)||sec.hasAttribute('data-review')))return;
 [sec,...sec.querySelectorAll('*')].forEach(el=>{if(!vis(el)||el.closest('[data-mock],.il'))return;const s=getComputedStyle(el);if(!/(grid|flex)/.test(s.display)||(s.display.includes('flex')&&/column/.test(s.flexDirection)))return;
  const cols=[...el.children].filter(c=>vis(c)&&c.getBoundingClientRect().width>=260&&getComputedStyle(c).position!=='absolute');if(cols.length<2||cols.length>3)return;
  const rs=cols.map(c=>c.getBoundingClientRect());if(!rs.every((a,i)=>rs.every((b,j)=>i===j||a.right<=b.left+8||b.right<=a.left+8)))return;if(rs.some(q=>Math.abs(q.top-rs[0].top)>60))return;
  if(cols.some(c=>getComputedStyle(c).position==='sticky'))return;const bx=cols.map(box);if(bx.some(x=>!x))return;const hs=bx.map(x=>x.b-x.t),hi=Math.max(...hs),lo=Math.min(...hs);if(hi<300)return;
  const si=hs.indexOf(lo),ti=hs.indexOf(hi),sc=cols[si],tall=cols[ti],scs=getComputedStyle(sc);
  if(sc.querySelector('img,video,picture')&&!(sc.innerText||'').trim())return;
  if((!clear(scs.backgroundColor)||scs.backgroundImage!=='none'||parseFloat(scs.borderTopWidth)>0||scs.boxShadow!=='none')&&sc.getBoundingClientRect().height>=hi*0.85)return;
  if([...sc.querySelectorAll('*')].some(d=>{const ds=getComputedStyle(d),dr=d.getBoundingClientRect();return(ds.backgroundImage!=='none'||!clear(ds.backgroundColor))&&dr.height>=hi*0.85&&dr.width>=sc.getBoundingClientRect().width*0.85}))return;
  if(cols.every(c=>c.querySelector('img,picture')&&!c.querySelector('h1,h2,h3,details,ul,ol')))return;
  const tallPhoto=tall.querySelector('img,picture,video')&&words(tall)<15;
  if(sc.querySelector('h1,h2,h3')&&words(sc)<=30&&rs[si].width<=rs[ti].width*1.1&&!tallPhoto)return;
  if(lo/hi<BAL_R&&hi-lo>BAL_GAP)out.push({s:n,lo:Math.round(lo),hi:Math.round(hi)})})});
const seen={};return JSON.stringify(out.filter(x=>!seen[x.s]&&(seen[x.s]=1)))})()"""


BAL_R, BAL_GAP = 0.8, 180       # stricter than the check's 0.6 / 220px: Ironvale's reviewers failed 0.73 / 232px and 0.52 / 204px


def balance_rows(site):
    """Side-by-side columns with a big empty area beside the short one (desktop), in the sections the design reviewers judge
    (restructured / new). A heading column beside a list is excused only when it is a heading and a line (≤ 30 words): the
    reviewers failed a 50-word side column beside a form → [problems]."""
    return ["'%s': side-by-side columns hold %dpx and %dpx of content — a %dpx empty area beside the short one." % (x["s"], x["lo"], x["hi"], x["hi"] - x["lo"])
            for x in _measure(site, BALANCE_JS.replace("BAL_R", str(BAL_R)).replace("BAL_GAP", str(BAL_GAP)).replace("BAL_ONLY", json.dumps(load(site).get("restructure") or []))) or []][:6]

# a photo (or any block) narrower than its grid column leaves an empty strip beside it that no Gap control moves (the owner
# 2026-10-31, Tidewater: a 4:5 photo capped at 640px tall filled 512px of a 636px column → a 124px strip)
SLACK_JS = r"""(()=>{const out=[];document.querySelectorAll('[data-gs-section] *').forEach(g=>{const c=getComputedStyle(g);
if(!/grid/.test(c.display))return;const tr=c.gridTemplateColumns.split(' ').map(parseFloat).filter(x=>x>0);if(tr.length<2)return;
const gr=g.getBoundingClientRect();if(gr.width<600)return;const sec=g.closest('[data-gs-section]').getAttribute('data-gs-section');
[...g.children].forEach(k=>{const r=k.getBoundingClientRect(),kc=getComputedStyle(k);if(r.width<40||r.height<120||kc.position==='absolute')return;
let x=gr.left+parseFloat(c.paddingLeft),i=0;const cg=parseFloat(c.columnGap)||0;
for(;i<tr.length;i++){if(r.left<x+tr[i]-2)break;x+=tr[i]+cg}
if(i>=tr.length)return;const span=(parseInt(kc.gridColumnEnd)-parseInt(kc.gridColumnStart))||1;let w=0;for(let j=i;j<Math.min(tr.length,i+span);j++)w+=tr[j]+(j>i?cg:0);
const left=w-r.width;if(left>40&&r.width<0.9*w&&(k.querySelector('img,picture,video')||/IMG|PICTURE|VIDEO/.test(k.tagName)))
out.push({s:sec,c:(k.className||k.tagName).toString().split(' ')[0],w:Math.round(r.width),t:Math.round(w),gap:Math.round(left)})})});return JSON.stringify(out)})()"""


# the hero's words and buttons sit in the page's own column (2026-10-31, Tidewater: a fix round widened a blended
# full-bleed hero's content to calc(100% - 96px), so it ran 55px past every section on both sides)
EDGE_JS = r"""(()=>{const h1=document.querySelector('h1');if(!h1)return 'null';const hero=h1.closest('[data-gs-section],section');
const w=[...document.querySelectorAll('[data-gs-section] .wrap,[data-gs-section] .container')].find(x=>!hero.contains(x)&&x.getBoundingClientRect().width>600);
if(!w)return 'null';let box=h1;for(let e=h1;e&&e!==hero;e=e.parentElement){const b=e.getBoundingClientRect();if(b.width>box.getBoundingClientRect().width+40&&b.width<innerWidth-20)box=e}
const a=box.getBoundingClientRect(),b=w.getBoundingClientRect();return JSON.stringify({l:Math.round(a.left-b.left),r:Math.round(b.right-a.right),hl:Math.round(a.left),wl:Math.round(b.left)})})()"""


def edge_rows(site):
    x = _measure(site, EDGE_JS)
    if not x or (x["l"] >= -12 and x["r"] >= -12): return []      # set inside the column is a design choice; past it is not
    return ["the hero's content starts at %dpx but every section's column starts at %dpx (%+dpx)" % (x["hl"], x["wl"], x["l"])]


def slack_rows(site):
    return ["'%s': the photo block .%s is %dpx wide in a %dpx column — a %dpx empty strip beside it." % (x["s"], x["c"], x["w"], x["t"], x["gap"])
            for x in _measure(site, SLACK_JS) or []][:6]


def card_groups(site, names):
    """{section: {n items, cols in the first row, card class, width, shape of one card}} on the page as it is now."""
    if not names: return {}
    r = _measure(site, "%s(%s)" % (CARDS_JS, json.dumps(list(names))))
    sp = soup(site); by = dict(sections(sp))
    for n, g in r.items():
        el = by.get(n); cls = g.get("cls") or ""
        c = None if el is None or not cls else (el.find(cls.lower()) if cls.isupper() else el.find(class_=cls))
        g["shape"] = shape(c) if c is not None else ""
    return r


def card_rows(site):
    """Card-redesign sections not redesigned yet → {section: problem or ''}."""
    st = load(site); how = st.get("fresh_how") or {}; c0 = st.get("cards0") or {}
    names = [n for n, h in how.items() if h == "cards" and n in c0]
    if not names: return {}
    now = card_groups(site, names); out = {}
    for n in names:
        a, b = c0[n], now.get(n)
        if not b: out[n] = ""; continue          # the cards were replaced by something else entirely: a restructure, fine
        moved = b["cols"] != a["cols"] or b["n"] != a["n"]
        redrawn = difflib.SequenceMatcher(None, a.get("shape", ""), b.get("shape", "")).ratio() <= 0.85
        if b["cols"] > MAX_COLS: out[n] = "'%s' has %d cards in a row: %d at most." % (n, b["cols"], MAX_COLS)
        elif not (moved and redrawn):
            out[n] = ("'%s' is a card redesign: %s%s (now %d cards, %d per row; the template had %d, %d per row)." % (
                n, "" if moved else "change the columns or the number of cards (at most %d per row)" % MAX_COLS,
                ("" if redrawn else ("%sredesign the card itself (its inner structure: what sits where, not only colours)" % (" and " if not moved else ""))),
                b["n"], b["cols"], a["n"], a["cols"]))
        else: out[n] = ""
    return out


def cols_rows(site):
    """Rows of more than 4 cards side by side (desktop) → [problems]."""
    return ["'%s': %d cards in one row — at most %d (more is too busy to read): make it %d or fewer per row, in more rows." % (x["s"], x["cols"], MAX_COLS, MAX_COLS)
            for x in _measure(site, COLS_JS) or []][:6]


# ---------- the build clock (2026-10-30 speed plan: "mostly within 30 minutes"): every step says where the build is against the
# targets, and the handover writes .grayskills/timing.json ----------
TARGETS = (("plan", 8), ("lock", 20), ("dplan", 22), ("handover", 30))
TARGET_NAMES = {"plan": "plan", "lock": "sections built (lock)", "dplan": "review steps started (dplan)", "handover": "handover"}


def minutes(site):
    try: t0 = float(info(site).get("at") or 0)
    except SystemExit: t0 = 0
    return (time.time() - t0) / 60 if t0 else 0


def clock_line(site, step):
    m = minutes(site)
    if not m: return ""
    st = load(site); st.setdefault("times", {}).setdefault(step, round(m, 1)); save(site, st)
    late = [TARGET_NAMES[n] for n, t in TARGETS if m > t and n not in st["times"]]
    return "Build clock: %.0f min (targets: %s).%s" % (m, ", ".join("%s by %d" % (TARGET_NAMES[n], t) for n, t in TARGETS),
            (" Past the %s target: keep every step short, no extra rounds." % late[0]) if late else "")


def timing(site):
    st = load(site); t = dict(st.get("times") or {})
    try: t.update({"bilvo-" + k: v for k, v in (json.loads((gs(site) / "state.json").read_text()).get("times") or {}).items()})
    except Exception: pass
    t["total"] = round(minutes(site), 1)
    (gs(site) / "timing.json").write_text(json.dumps(t, indent=1)); return t


# ---------- helpers build sections side by side (2026-10-30 speed plan, Claude only, at most 2 at once): each helper writes its
# sections into .grayskills/parts/<name>.html (+ <name>.css) and never touches index.html or the stylesheets; `merge` puts
# them on the page in the planned order and appends their rules at the end of the template's stylesheet. ----------
def parts_dir(site): return gs(site) / "parts"


def main_css(site):
    """The template's own stylesheet the page links first (new rules go at its end)."""
    sp = soup(site); linked = []
    for l in sp.find_all("link", rel=lambda v: v and "stylesheet" in v):
        h = (l.get("href") or "").split("?")[0]
        p = Path(site) / h.lstrip("/")
        if h and not h.startswith(("http", "//")) and p.exists() and p.name not in THEME and "shared-hero" not in p.parts and p.name != "gs-edits.css":
            linked.append(p)
    rs = [p for p in linked if re.search(r"\.rs-[\w-]+\s*[{,.:\[ ]", p.read_text(errors="ignore")) and not re.search(r"fix|motion", p.name)]             # where the restructure rules already go
    pick = [p for p in linked if not re.search(r"token|motion|reset|font|palette|mockup|base|fix", p.name, re.I)]
    return (rs or pick or linked or css_files(site) or [None])[-1]


def merge(site):
    """Put every helper part on the page → (merged names, problems)."""
    from bs4 import BeautifulSoup
    site = Path(site); st = load(site); pd = parts_dir(site)
    files = sorted(pd.glob("*.html")) if pd.exists() else []
    if not files: return [], ["No parts in %s: each helper writes <name>.html (one <section data-gs-section=\"<name>\">) and <name>.css there." % pd]
    sp = soup(site); now = dict(sections(sp)); want = [x["name"] for x in st.get("order") or []]; done, bad = [], []
    css = main_css(site)
    for f in files:
        n = f.stem; frag = BeautifulSoup(f.read_text(errors="ignore"), "html.parser")
        el = frag.find(attrs={"data-gs-section": n})
        if el is None: bad.append("%s: no <section data-gs-section=\"%s\"> in it." % (f.name, n)); continue
        if n in now: now[n].replace_with(el)
        else:                                                    # a new section: in its planned place
            after = None
            if n in want:
                for prev in reversed(want[:want.index(n)]):
                    if prev in now: after = now[prev]; break
            if after is not None: after.insert_after(el)
            else:
                foot = sp.find(attrs={"data-gs-section": "footer"}) or sp.find("footer")
                (foot.insert_before(el) if foot is not None else (sp.find("main") or sp.body).append(el))
        now[n] = el; done.append(n)
        c = f.with_suffix(".css")
        if c.exists() and css is not None:
            css.write_text(css.read_text(errors="ignore").rstrip() + "\n\n/* ===== %s (helper part) ===== */\n%s\n" % (n, c.read_text(errors="ignore").strip()))
    (site / "index.html").write_text(str(sp))
    md = gs(site) / "parts-merged"; md.mkdir(exist_ok=True)
    for f in list(pd.glob("*")): f.replace(md / f.name)
    return done, bad


def partshot(site, name):
    """A helper's own look at its part: the page with this one part swapped in, in a scratch copy → picture paths."""
    import shutil, tempfile
    site = Path(site); f = parts_dir(site) / ("%s.html" % name)
    if not f.exists(): sys.exit("Write %s first." % f)
    tmp = Path(tempfile.mkdtemp(prefix="gspart-"))
    try:
        dst = tmp / site.name
        shutil.copytree(site, dst, ignore=shutil.ignore_patterns(".grayskills", "*.mp4"))
        (dst / ".grayskills").mkdir(); 
        for x in ("tplbuild.json", "tplbuild-state.json"): 
            if (gs(site) / x).exists(): shutil.copy(gs(site) / x, dst / ".grayskills" / x)
        shutil.copytree(parts_dir(site), parts_dir(dst))
        for o in list(parts_dir(dst).glob("*.html")):
            if o.stem != name: o.unlink(); o.with_suffix(".css").unlink(missing_ok=True)
        merge(dst)
        made = _shoot(dst, [name], "part")
        out = gs(site) / "tplreview" / "parts"; out.mkdir(parents=True, exist_ok=True)
        res = []
        for k, v in made.items():
            q = out / Path(v).name; shutil.copy(v, q); res.append(str(q))
        return res
    finally:
        shutil.rmtree(tmp, ignore_errors=True)


# ---------- the Director's plan written by code (2026-10-30 speed plan: "make the total build much faster, mostly within
# 30 minutes" — the AI spent ~10 min describing a page that is already built). The AI sends only what code can't know: the
# signature moment (and the customer's answers); the content plan, facts and claims came with `order`. ----------
RHYTHM_JS = r"""(()=>{const vw=innerWidth,vh=innerHeight,out=[];const vis=e=>{const r=e.getBoundingClientRect(),c=getComputedStyle(e);return r.width>4&&r.height>4&&c.display!='none'&&c.visibility!='hidden'};
const h2=document.querySelector('main h2,h2');const h2s=h2?parseFloat(getComputedStyle(h2).fontSize):40;
const typo=t=>{const e=document.querySelector(t);if(!e)return null;const c=getComputedStyle(e);return {size:Math.round(parseFloat(c.fontSize)),lh:(parseFloat(c.lineHeight)/parseFloat(c.fontSize)||1.2).toFixed(2),ls:c.letterSpacing,w:c.fontWeight,tt:c.textTransform}};
document.querySelectorAll('[data-gs-section]').forEach(sec=>{if(sec.parentElement&&sec.parentElement.closest('[data-gs-section]'))return;const n=sec.getAttribute('data-gs-section');if(/^(header|footer)$/.test(n)||sec.tagName=='HEADER'||sec.tagName=='FOOTER')return;
 const R=sec.getBoundingClientRect();if(R.height<40)return;const area=R.width*R.height;let media=0,full=false,imgs=[];
 sec.querySelectorAll('img,picture,video,[style*="background-image"]').forEach(m=>{if(!vis(m))return;const r=m.getBoundingClientRect();if(r.width<120||r.height<80)return;if(/logo|icon|avatar/i.test((m.className+'')+(m.getAttribute('src')||'')))return;media+=r.width*r.height;imgs.push([Math.round(r.width),Math.round(r.height)]);if(r.width>=vw*0.95)full=true});
 let disp=0;sec.querySelectorAll('*').forEach(e=>{if(e.children.length||!vis(e))return;const t=(e.textContent||'').trim();if(!t||t.length>12)return;if(/\d/.test(t)&&parseFloat(getComputedStyle(e).fontSize)>=h2s*1.5)disp++});
 const det=sec.querySelectorAll('details,[aria-expanded]').length,inputs=sec.querySelectorAll('input,textarea,select').length;
 const quote=!!sec.querySelector('blockquote,[class*=quote],[class*=testimon]');const logos=[...sec.querySelectorAll('img')].filter(i=>/logo|brand/i.test((i.className+'')+(i.getAttribute('src')||''))).length;
 let grid=false,split=false;sec.querySelectorAll('*').forEach(e=>{if(grid&&split)return;const k=[...e.children].filter(vis);if(k.length<2)return;const rs=k.map(x=>x.getBoundingClientRect());
  const row=rs.filter(r=>Math.abs(r.top-rs[0].top)<12);if(row.length>=3&&row.every(r=>Math.abs(r.width-row[0].width)<row[0].width*0.15&&r.width>140))grid=true;
  if(k.length==2&&Math.abs(rs[0].top-rs[1].top)<40&&rs[0].width>R.width*0.3&&rs[1].width>R.width*0.3)split=true});
 const share=media/area;let shape='band';
 if(inputs>=2)shape='form';else if(det>=2)shape='list';else if(logos>=4)shape='logos';else if(disp>=2)shape='stats';else if(quote&&imgs.length<=1)shape='quote';
 else if(full)shape='full-bleed';else if(imgs.length>=3&&new Set(imgs.map(x=>Math.round(x[0]/40))).size>1&&!grid)shape='mosaic';else if(grid)shape='grid';else if(split)shape='split';else if(share>=0.35)shape='media';
 else if(!imgs.length&&(sec.innerText||'').split(/\s+/).length>60)shape='text';
 const scale=(full||disp>=1&&R.height>vh*0.6)?'XL':share>=0.35?'L':(R.height<vh*0.6&&share<0.1)?'S':'M';
 out.push({n,shape,scale,h:Math.round(R.height),y:Math.round(R.top+scrollY),share:+share.toFixed(2)})});
const ph=[];document.querySelectorAll('[data-gs-section] img').forEach(i=>{if(!vis(i))return;const r=i.getBoundingClientRect();if(r.width<160||r.height<100)return;const src=i.getAttribute('src')||'';
 if(/logo|icon|avatar|\.svg/i.test(src+(i.className+'')))return;let sel=null;for(let a=i;a&&a!==document.body;a=a.parentElement){const c=(a.className+'').split(/\s+/).filter(x=>x&&!/^(m-|is-|js-)/.test(x))[0];if(c){sel=a===i?'.'+c:'.'+c+' img';break}}
 const s=i.closest('[data-gs-section]');ph.push({sel:sel||'img',alt:i.getAttribute('alt')||'',w:Math.round(r.width),h:Math.round(r.height),s:s?s.getAttribute('data-gs-section'):''})});
return JSON.stringify({rows:out,photos:ph,h1:typo('h1'),h2:typo('main h2'),p:typo('main p')})})()"""


def _measure(site, js):
    import gsimport
    g = gsimport.Guard(); b = gsimport.Cdp(g, size="1440,900")
    try:
        t_ = b.call("Target.createTarget", {"url": "about:blank"})["result"]["targetId"]
        sid = b.call("Target.attachToTarget", {"targetId": t_, "flatten": True})["result"]["sessionId"]
        b.call("Page.enable", sid=sid)
        b.call("Emulation.setDeviceMetricsOverride", {"width": 1440, "height": 900, "deviceScaleFactor": 1, "mobile": False}, sid=sid)
        b.call("Page.navigate", {"url": (Path(site) / "index.html").resolve().as_uri()}, sid=sid)
        for _ in range(40):
            time.sleep(0.25)
            if gsimport._val(b.call("Runtime.evaluate", {"expression": "document.readyState", "returnByValue": True}, sid=sid)) == "complete": break
        b.call("Runtime.evaluate", {"expression": SHOT_JS, "awaitPromise": True, "returnByValue": True}, sid=sid, timeout=60); time.sleep(0.5)
        return json.loads(gsimport._val(b.call("Runtime.evaluate", {"expression": js, "returnByValue": True, "awaitPromise": True}, sid=sid, timeout=90)) or "{}")
    finally:
        b.close(); g.close()


def skill_dir(site):
    I = info(site); sk = skill_of(I)
    for d in (Path.home() / ".claude" / "skills" / sk, Path.home() / ".codex" / "skills" / sk, Path.home() / ".agents" / "skills" / sk):
        if (d / "gs.py").exists(): return d
    return None


def study_free(site):
    """The design study's signature ideas → [(id, name)]."""
    d = skill_dir(site)
    try: txt = (d / "reference" / "design-study.md").read_text()
    except Exception: return []
    return re.findall(r"^###\s+(sig-\d+)\s*[·:—-]\s*(.+?)\s*$", txt, re.M)


def _page_text(site):
    return re.sub(r"\s+", " ", soup(site).get_text(" ")).lower()


def dplan(site, raw):
    """Write .grayskills/director-plan.md from the build's own records and the page as built, then run the original
    `gs.py start --new` / `answers` / `director-plan` steps → (ok, output)."""
    site = Path(site); I = info(site); st = load(site)
    try: d = json.loads(raw) if raw else {}
    except Exception: sys.exit('Send JSON: {"answers": "<the customer\'s words>", "signature": {"idea": "sig-N · …", "element": ".selector", "how": "…"}}')
    if not st.get("restructure"): sys.exit("Not yet: `gstplbuild.py plan` and the restructure come first.")
    sk = skill_dir(site)
    if not sk: sys.exit("The template's style isn't installed: install it (Template build step 1a), then run dplan again.")
    content = dict(st.get("content") or {}); content.update({str(k): str(v) for k, v in (d.get("content") or {}).items()})
    sig = d.get("signature") or {}
    ideas = study_free(site)
    if not content or not sig.get("idea") or not sig.get("element") or len(str(sig.get("how") or "").split()) < 8:
        need = []
        if not content: need.append('"content": the content plan as {"Approach": "pain-led", "Buyer": "…", "Pain 1": "\\"in their words\\" → Solution: …", '
                                    '"Pain 2": …, "Result": …, "Objection 1": "\\"…\\" → Answer: …", "Objection 2": …, "Proof": …}')
        if not sig.get("idea") or not sig.get("element") or len(str(sig.get("how") or "").split()) < 8:
            need.append('"signature": {"idea": "<one of: %s>", "element": "<the `.selector` on the page that carries it>", "section": "<which section>", '
                        '"how": "<what it shows for THIS business, with its own names and numbers, 8+ words>"}' % "; ".join("%s · %s" % x for x in ideas))
        sys.exit("Send these in the dplan JSON, then run it again:\n- " + "\n- ".join(need))
    gsdir = gs(site); text = _page_text(site)
    # 1. the original steps' start: gs.py start --new + the customer's answers (never sent as questions: they already asked)
    run = lambda *a: subprocess.run([sys.executable, str(sk / "gs.py"), *a], cwd=str(sk), capture_output=True, text=True, timeout=600)
    try: step = json.loads((gsdir / "state.json").read_text()).get("step")
    except Exception: step = None
    if step in (None, "", "brief", "picked"):
        r = run("start", str(site), "--new")
        if r.returncode not in (0, 1): return False, (r.stdout + r.stderr)[-1500:]
    ans = str(d.get("answers") or "").strip()
    if ans:
        r = run("answers", str(site), ans)
        if r.returncode != 0 and "answer" in (r.stdout + r.stderr).lower() and "already" not in (r.stdout + r.stderr).lower():
            return False, (r.stdout + r.stderr)[-1500:]
    # 2. the page as built — each section's shape and scale exactly as the Bilvo check measures them (its own MEASURE script,
    # 2026-10-30: dplan's own guess differed and the check looped 11 rounds on "rhythm follows the plan")
    m = _measure(site, RHYTHM_JS)
    try:
        lm = LIB / "director-measure.js"           # the Cloud's copy (grayskiller), else the installed skill's
        MJ = lm.read_text().split("\n", 1)[1] if lm.exists() else re.search(r'^MEASURE = r"""(.*?)"""', (sk / "ui" / "director.py").read_text(), re.S | re.M).group(1)
        scale_rules = json.loads((sk / "rules" / "RULES.json").read_text())["scale"] if (sk / "rules" / "RULES.json").exists() else {}
        bm = _measure(site, "(async()=>JSON.stringify(await (%s)([], %s, %s)))()" % (MJ, json.dumps("[data-mock], .mk, .il"), json.dumps(scale_rules)))
        built = [x for x in bm.get("sections") or [] if not x.get("nav") and not x.get("footer") and x.get("tag") != "footer"]
        for r in m.get("rows") or []:
            near = min(built, key=lambda x: abs(float(x.get("y") or 0) - r["y"]), default=None)
            if near and abs(float(near.get("y") or 0) - r["y"]) < 120 and near.get("shape"):
                r["shape"] = near["shape"]; r["scale"] = near.get("scale") or r["scale"]
    except Exception as e: print("(Bilvo shapes: %s)" % repr(e)[:160], file=sys.stderr)
    sp = soup(site); now = dict(sections(sp)); orig = set(st.get("sections0") or []) | {hero_name(site)}
    covers = {x["name"]: x.get("covers") or [] for x in st.get("order") or []}
    jobs = {x["name"]: x.get("job") or "" for x in st.get("order") or []}
    keys = [k for k in content if re.match(r"(?i)(pain|objection) \d|result|proof", k)]
    short = lambda k: re.sub(r"(?i)^pain ", "P", re.sub(r"(?i)^objection ", "O", k)).replace(" ", "").capitalize() if not re.match(r"(?i)pain|objection", k) else re.sub(r"(?i)^pain ", "P", re.sub(r"(?i)^objection ", "O", k)).replace(" ", "")
    def links(n, i):
        c = covers.get(n) or covers.get(hero_name(site) if n == "hero-lib" else n) or []
        if c: return " ".join("{%s}" % t for t in c)
        job = jobs.get(n, "") + " " + n
        best = sorted(keys, key=lambda k: -len(set(re.findall(r"[a-z]{4,}", job.lower())) & set(re.findall(r"[a-z]{4,}", content[k].lower()))))
        if i == 0:                                   # the hero: what its words really say (the content check reads them)
            ht = set(re.findall(r"[a-z]{4,}", (now[n].get_text(" ") if n in now else "").lower()))
            hit = [k for k in keys if not k.lower().startswith("objection") and len(ht & set(re.findall(r"[a-z]{4,}", content[k].lower()))) >= 2]
            return " ".join("{%s}" % short(k) for k in (hit or ["Result", "Pain 1"])[:2] if k in content or k in ("Result", "Pain 1"))
        if re.search(r"faq|question", n, re.I) or shapes_.get(n) == "list": return " ".join("{%s}" % short(k) for k in keys if k.lower().startswith("objection"))[:60] or "{O1} {O2}"
        return "{%s}" % short(best[0]) if best else "{Proof}"
    rows_ = []; shapes_ = {r["n"]: r["shape"] for r in m.get("rows") or []}; got_links = []
    for i, r in enumerate(m.get("rows") or []):
        n = r["n"]; tag = ""
        if i == 0: src = "(from hero library)" if n == "hero-lib" else "(from template#%s)" % n
        elif n not in orig: tag = " [new]"; src = ""
        else:
            src = "(from template#%s)" % n
            if n in (st.get("restructure") or []) and difflib.SequenceMatcher(None, st["shapes"].get(n, ""), shape(now[n]) if n in now else "").ratio() <= 0.82: tag = " [redesign]"
        if tag and n in now: now[n]["data-review"] = n
        got_links.append(links(n, i)); rows_.append([i + 1, n, r["shape"], r["scale"], tag, src])
    # every pain and at least two objections answered by some section (the content plan's own rule): a missing one goes to
    # the section whose job reads most like it
    allt = " ".join(got_links)
    for k in keys:
        t_ = short(k)
        if ("{%s}" % t_) in allt or (k.lower().startswith("objection") and sum(("{%s}" % short(x)) in allt for x in keys if x.lower().startswith("objection")) >= 2): continue
        if k.lower() in ("result", "proof"): continue
        w = set(re.findall(r"[a-z]{4,}", content[k].lower()))
        j = max(range(1, len(rows_)), key=lambda i: len(w & set(re.findall(r"[a-z]{4,}", (jobs.get(rows_[i][1], "") + " " + rows_[i][1]).lower()))), default=0)
        got_links[j] += " {%s}" % t_; allt = " ".join(got_links)
    rows_ = ["%d. %s — %s · %s%s %s %s" % (x[0], x[1], x[2], x[3], x[4], x[5], got_links[i]) for i, x in enumerate(rows_)]
    # the motion layer loads after the theme links (the check's install-order rule; the builder's own repair puts theme-links last)
    heads = [l for l in sp.find_all("link", rel=lambda v: v and "stylesheet" in v)]
    mo = [l for l in heads if re.search(r"(^|/)motion(/motion)?\.css", l.get("href") or "")]
    tl = [l for l in heads if (l.get("href") or "").split("?")[0].endswith("theme-links.css")]
    if mo and tl and heads.index(mo[0]) < heads.index(tl[-1]): tl[-1].insert_after(mo[0].extract())
    (site / "index.html").write_text(str(sp))                     # the [redesign] / [new] sections carry data-review="<name>"
    # facts and claims: only words the page really shows
    facts = [f for f in st.get("facts") or [] if f[0].lower() in text]
    for h in sp.select("h1, h2, [class*=stat] , [class*=num]"):
        t_ = re.sub(r"\s+", " ", h.get_text(" ")).strip()
        if 3 <= len(t_) <= 80 and len(facts) < 7 and t_.lower() not in [f[0].lower() for f in facts]: facts.append([t_, "as the page says it"])
    claims = [c for c in st.get("claims") or [] if c.lower() in text] or [f[0] for f in facts[:3]]
    while len(claims) < 3 and len(facts) > len(claims): claims.append(facts[len(claims)][0])
    t1, t2, tp = m.get("h1") or {}, m.get("h2") or {}, m.get("p") or {}
    b = st.get("brand") or {}
    hl = st.get("hero_lib") or {}
    hero = ("- Hero: the template's own hero (the skill's own variant), kept and filled for this product: its screen, words, the button kit and tagline"
            if hl.get("keep") else "- Hero: lib:%s — from the Bilvo hero library (%s), in the page's %s tone" % (hl.get("id"), hl.get("group") or "", (st.get("tones") or {}).get("hero", "own")))
    reqs = []
    try: items = json.loads((gsdir / "requests.json").read_text()).get("items") or []
    except Exception: items = []
    rmap = d.get("requests") or {}
    for it in items:
        rid = it.get("id") or ""; reqs.append("- %s \"%s\" %s" % (rid, str(it.get("text") or "")[:120], rmap.get(rid) or "→ on the page as asked"))
    photos = []; grp = {}
    for ph in m.get("photos") or []: grp.setdefault((ph["s"], ph["sel"]), []).append(ph)
    for (sec_, sel_), L in grp.items():
        alts = "; ".join(dict.fromkeys((x["alt"] or "a photo for this business").rstrip(".") for x in L))
        photos.append("- `[data-gs-section=\"%s\"] %s` — %s%s, %d:%d crop, one light and colour mood with the rest of the page — evidence of: %s — source: photo" % (
            sec_, sel_, ("set of %d: " % len(L)) if len(L) > 1 else "", alts, max(1, round(L[0]["w"] / max(1, L[0]["h"]) * 10)), 10,
            (jobs.get(sec_) or "what this section promises")[:120]))
    md = ["# Director plan — %s" % site.name, "", "## Content plan"] + ["- %s: %s" % (k, v) for k, v in content.items()]
    md += ["", "## Business details"] + ['- "%s" — %s' % (f[0], f[1]) for f in facts]
    md += ["", "## Questions for the user", "- none", "", "## Signature moment", "- Idea: %s" % sig["idea"], "- Element: `%s`" % sig["element"].strip("`"),
           "- Section: %s" % (sig.get("section") or ""), "- How: %s" % sig["how"]]
    md += ["", "## Photo plan"] + (photos or ["- `img` — no large photos on this page; the visuals are the style's own product mock-ups — source: kit from brief"])
    md += ["", "## Typography plan", "- Font set: %s / %s" % (b.get("heading") or "", b.get("body") or ""),
           "- H1 %spx / %s, letter-spacing %s, weight %s; every section title one H2 size, %spx / %s, weight %s" % (t1.get("size"), t1.get("lh"), t1.get("ls"), t1.get("w"), t2.get("size"), t2.get("lh"), t2.get("w")),
           "- Body %spx / %s; %s case; the template's own type scale and classes are kept unchanged" % (tp.get("size"), tp.get("lh"), "sentence" if (t1.get("tt") or "none") == "none" else t1.get("tt"))]
    md += ["", "## Section rhythm"] + rows_
    md += ["", "## Hero", hero, "", "## Claims"] + ['%d. "%s"' % (i + 1, c) for i, c in enumerate(claims[:6])]
    md += ["", "## Your requests"] + (reqs or ["- none"])
    (gsdir / "director-plan.md").write_text("\n".join(md) + "\n")
    r = run("director-plan", str(site))
    st = load(site); st["dplan_at"] = time.time(); save(site, st)
    return r.returncode == 0, (r.stdout + r.stderr)[-4000:]


# ---------- a pricing section shows prices (2026-10-30: "pricing cards doesn't have any price. How content plan missed it?") ----------
PRICE_RX = re.compile(r"[$€£¥₹]\s?\d|\d\s?(usd|eur|gbp|bdt)\b|\bfree\b|/\s?(mo|month|yr|year|user|seat|hour|hr|session|visit)\b|per (month|year|user|seat|hour)|\bcustom\b|\bcontact (us|sales)\b", re.I)
PRICE_HEAD = re.compile(r"\b(pric\w*|plans?|packages?|rates?|fees?|membership|tiers?)\b", re.I)


def pricing_rows(site):
    """Every card of a pricing section carries a price (a real one, or a marked sample until the customer gives it)."""
    I = info(site); notes = {s["name"]: s.get("kind") for s in (I.get("notes") or {}).get("sections", [])}; bad = []
    for n, el in sections(soup(site)):
        h = el.find(["h1", "h2"])
        if not (notes.get(n) == "pricing" or (h and PRICE_HEAD.search(h.get_text(" ", strip=True)))): continue
        from collections import Counter
        kids = Counter()
        for x in el.find_all(True):
            c = (x.get("class") or [""])[0]
            if c and len(x.get_text(" ", strip=True).split()) > 6 and x.find(["h3", "h4", "strong", "b"]): kids[(x.parent and id(x.parent), c)] += 1
        grp = [k for k, v in kids.items() if v >= 2]
        cards = [x for x in el.find_all(True) if grp and (x.parent and id(x.parent), (x.get("class") or [""])[0]) == grp[0]]
        if not cards: cards = [el]
        def priced(c):
            for s_ in c.find_all(string=True):
                x = s_.strip()
                if not x: continue
                if re.search(r"[$€£¥₹]\s?\d|\d[\d.,]*\s?(usd|eur|gbp|bdt)\b|^\d[\d.,]*$", x, re.I): return True        # a number on its own line is the price figure
                if re.fullmatch(r"(free|custom|contact (us|sales)|let'?s talk|on request)", x, re.I): return True
                if re.search(r"^\s*/\s?(mo|month|yr|year|user|seat|hour|hr)\b|per (month|year|user|seat)\b", x, re.I) and re.search(r"\d", c.get_text(" ", strip=True)): return True
            return False
        miss = [c for c in cards if not priced(c)]
        if miss:
            bad.append("'%s' is a pricing section but %d of %d cards show no price: put the customer's prices in; if they didn't give them, "
                       "ask once in the chat (keep building) and meanwhile show realistic sample prices marked data-gs-sample (the builder "
                       "flags them before Publish). A pricing card is never without a price." % (n, len(miss), len(cards)))
    return bad


# ---------- the button kit, decided BEFORE any section is built (2026-10-30: "these should be decided when the button
# component is created before the section build … don't wait for the checker to fix it") ----------
BTN_CLS = re.compile(r"btn|button|cta", re.I)
BTN_SKIP = re.compile(r"menu|close|toggle|burger|arrow|prev|next|dot|tab|nav|play|filter|chip", re.I)
SIZE_MOD = re.compile(r"--(lg|sm|xs|xl|md|block|wide|full|small|large|big|compact|icon)$")


def _btn_key(el):
    cl = [c for c in (el.get("class") or []) if not re.match(r"(reveal|rv|is-|in-view|m-|fx|t-)", c)]
    base = next((c for c in cl if BTN_CLS.search(c) and "--" not in c), cl[0] if cl else el.name)
    mods = sorted(c for c in cl if c.startswith(base + "--") and not SIZE_MOD.search(c))
    return base, tuple(mods)


def button_kit(site, force=False):
    """The site's buttons: at most 3 variants (primary / secondary / link) taken from the template's OWN buttons in its sections —
    their classes, icon markup and so their hover. Saved in tplbuild-state ("buttons") and .grayskills/buttons.md."""
    site = Path(site); st = load(site)
    if st.get("buttons") and not force: return st["buttons"]
    from bs4 import BeautifulSoup
    src = site / "index.html"
    sp = BeautifulSoup(src.read_text(errors="ignore"), "html.parser")
    from collections import Counter, OrderedDict
    seen = OrderedDict(); count = Counter()
    for el in sp.find_all(["a", "button"]):
        cl = " ".join(el.get("class") or [])
        if not BTN_CLS.search(cl) or BTN_SKIP.search(cl) or el.find_parent(["header", "footer", "nav", "form"]) or el.find_parent(attrs={"data-shared-hero": True}): continue
        if not el.get_text(" ", strip=True): continue
        k = _btn_key(el); count[k] += 1; seen.setdefault(k, el)
    if not seen: return []
    kind = lambda k: "link" if any(re.search(r"--(link|text|plain|arrow-link)", m) for m in k[1]) else \
                     "secondary" if any(re.search(r"--(outline|ghost|line|light|soft|glass|white|secondary|quiet|border)", m) for m in k[1]) else "primary"
    kit, used = [], set()
    for want in ("primary", "secondary", "link"):
        ks = [k for k, _ in count.most_common() if kind(k) == want and k not in used]
        if not ks: continue
        k = ks[0]; used.add(k)
        from bs4 import NavigableString, Comment
        el = BeautifulSoup(str(seen[k]), "html.parser").find(["a", "button"])
        for x in [el] + el.find_all(True):                    # the builder's own markers never travel with the kit
            for at in [a_ for a_ in list(x.attrs) if a_.startswith("data-gs")]: del x[at]
        for s_ in [s_ for s_ in el.find_all(string=True) if not isinstance(s_, Comment) and s_.strip()]:
            if not s_.find_parent("svg"): s_.replace_with("{text}")        # a rolling label repeats it: every copy is the text
        if el.name == "a": el["href"] = "{href}"
        tpl_ = str(el).replace('href="{href}"', 'href="{href}"')
        kit.append({"variant": want, "class": " ".join([k[0]] + list(k[1])), "html": tpl_})
    st["buttons"] = kit; save(site, st)
    lines = ["# Button kit — this site's ONLY buttons (decided before any section is built)", "",
             "Use exactly these, with their classes and icon markup, in the header, the hero, every restructured and new section and the",
             "footer. Size classes (e.g. --lg, --block) may be added. Their hover comes from these classes: never add a hover rule for one",
             "button. Filled buttons all hover alike; link buttons hover alike among themselves.", ""]
    for b_ in kit: lines += ["## %s  (.%s)" % (b_["variant"], b_["class"].replace(" ", " .")), "```html", b_["html"], "```", ""]
    (gs(site) / "buttons.md").write_text("\n".join(lines))
    return kit


def kit_buttons(site, root):
    """Swap the buttons inside `root` (a bs4 element: the library hero) for the kit's: the first → primary, the second → secondary."""
    from bs4 import BeautifulSoup
    kit = {b_["variant"]: b_ for b_ in button_kit(site)}
    if "primary" not in kit: return 0
    n = 0
    for i, el in enumerate([e for e in root.find_all(["a", "button"]) if BTN_CLS.search(" ".join(e.get("class") or [])) and not BTN_SKIP.search(" ".join(e.get("class") or []))]):
        b_ = kit.get("primary") if i == 0 else kit.get("secondary") or kit.get("primary")
        new = BeautifulSoup(b_["html"].replace("{text}", el.get_text(" ", strip=True)).replace("{href}", el.get("href") or "#"), "html.parser").find(["a", "button"])
        if new is None: continue
        el.replace_with(new); n += 1
    return n


# ---------- team / people photos show people (2026-10-30: a team section got an X-ray, a mask and aligner trays) ----------
TEAM_RX = re.compile(r"\b(team|people|meet|staff|our (dentists?|doctors?|vets?|coaches|teachers|trainers|therapists|lawyers|crew|experts)|founders?|who we are|leadership)\b", re.I)
PERSON_RX = re.compile(r"\b(portrait|headshot|smil\w*|woman|man|person|people|she|he|her|his|founder|owner|dr\.?|dentist|doctor|nurse|hygienist|"
                       r"technician|team member|staff|coach|teacher|lawyer|crew member|face|standing|sitting|posing)\b", re.I)
SCENE_RX = re.compile(r"\b(hands?|tablet|screen|scan|x-?ray|tool|equipment|aligners?|trays?|case|room|chair|close-?up|detail|product|bottle|logo)\b", re.I)


def team_rows(site):
    """Photos in a team / people section show a person (from the alt text: a portrait, not equipment or hands) → problems."""
    I = info(site); notes = {s["name"]: s.get("kind") for s in (I.get("notes") or {}).get("sections", [])}
    bad = []
    for n, el in sections(soup(site)):
        h = el.find(["h1", "h2"])
        if not (notes.get(n) == "team" or (h and TEAM_RX.search(h.get_text(" ", strip=True)))): continue
        for img in el.find_all("img"):
            alt = img.get("alt") or ""
            if not alt or not PERSON_RX.search(alt) or (SCENE_RX.search(alt) and not re.search(r"\b(portrait|headshot|smil\w*|face)\b", alt, re.I)):
                bad.append("'%s' is a team section, but its photo %s shows %s: each team card shows a PERSON — the customer's own photo, "
                           "else a default portrait from the Bilvo headshot library (`python3 gs.py headshot <folder> --gender women|men "
                           "--out images`, from the style's folder), never a service, equipment or hands photo." % (n, img.get("src", "?"), ("'%s'" % alt[:60]) if alt else "no description"))
    return bad[:6]


# ---------- one button design for the whole site (2026-10-30: "the header, hero buttons should not be a complete
# different button than other sections used") ----------
BTN_JS = r"""(()=>{const out=[];
const HR=[];const SH=[...document.styleSheets];for(const tx of (window.__GS_CSS||[])){try{const s=new CSSStyleSheet();s.replaceSync(tx);SH.push(s)}catch(x){}}
for(const sh of SH){let rs;try{rs=sh.cssRules}catch(x){continue}const walk=l=>{for(const r of l){if(r.cssRules&&!r.selectorText)walk(r.cssRules);else if(r.selectorText&&/:hover/.test(r.selectorText))HR.push(r)}};walk(rs||[])}
const cat=p=>/^(background|color|fill|stroke)/.test(p)?'colour':/^(transform|translate|scale|rotate)/.test(p)?'move':/shadow/.test(p)?'shadow':/^border|outline/.test(p)?'border':/opacity/.test(p)?'fade':/^(text-decoration|letter|gap|padding|width)/.test(p)?'shape':null;
const hover=e=>{const s=new Set();for(const r of HR){for(const part of r.selectorText.split(',')){if(!/:hover/.test(part))continue;const [a,...rest]=part.split(':hover');const base=a.trim();let own=false,kid=false;
 try{own=!rest.join('').trim()&&e.matches(base)}catch(x){}try{kid=!!rest.join('').trim()&&e.matches(base)&&!!e.querySelector(rest.join('').trim().replace(/^[\s>+~]+/,''))}catch(x){}
 if(!own&&!kid)continue;for(let i=0;i<r.style.length;i++){const k=cat(r.style[i]);if(k)s.add((kid?'icon-':'')+k)}}}return [...s].sort().join(' ')||'none'};const vis=e=>{const r=e.getBoundingClientRect(),c=getComputedStyle(e);return r.width>30&&r.height>20&&c.display!='none'&&c.visibility!='hidden'};
document.querySelectorAll('a,button').forEach(e=>{const cls=(e.className||'')+'';if(!/btn|button|cta/i.test(cls)||/menu|close|toggle|burger|nav-?link|arrow|prev|next|dot|tab/i.test(cls)||!vis(e))return;
 const t=(e.innerText||'').trim();if(!t||t.split(/\s+/).length>6)return;const c=getComputedStyle(e),r=e.getBoundingClientRect();
 const sec=e.closest('[data-gs-section]');const head=e.closest('header');const where=head&&!e.closest('main section:not(header)')?'header':(sec?sec.getAttribute('data-gs-section'):'-');
 out.push({w:where,t:t.slice(0,30),rad:Math.round(Math.min(parseFloat(c.borderTopLeftRadius)||0,r.height/2)),h:Math.round(r.height),fw:c.fontWeight,tt:c.textTransform,
  icon:(()=>{const i=e.querySelector('svg,img,[class*=go],[class*=arrow],[class*=icon]');if(!i)return 'none';const k=i.closest('[class*=go],[class*=knob],[class*=icon]')||i;const kb=getComputedStyle(k).backgroundColor;return /rgba\(0, 0, 0, 0\)|transparent/.test(kb)||k===e?'arrow':'knob'})(),
  kind:(()=>{const bg=c.backgroundColor,bw=parseFloat(c.borderTopWidth)||0;const clear=/rgba\(0, 0, 0, 0\)|transparent/.test(bg);return clear?(bw>0?'outline':'text'):(bw>0&&c.borderTopColor!==bg&&!/255, 255, 255/.test(c.borderTopColor)?'filled-outline':'filled')})(),
  bw:Math.round(parseFloat(c.borderTopWidth)||0),hov:hover(e)})});return JSON.stringify(out)})()"""


def button_rows(site):
    """The header's and the hero's buttons look like the sections' buttons (same corner, height, weight, case and icon) → problems."""
    import gsimport
    g = gsimport.Guard(); b = gsimport.Cdp(g, size="1440,1000")
    try:
        t_ = b.call("Target.createTarget", {"url": "about:blank"})["result"]["targetId"]
        sid = b.call("Target.attachToTarget", {"targetId": t_, "flatten": True})["result"]["sessionId"]
        b.call("Page.enable", sid=sid)
        b.call("Page.navigate", {"url": (Path(site) / "index.html").resolve().as_uri()}, sid=sid)
        for _ in range(40):
            time.sleep(0.25)
            if gsimport._val(b.call("Runtime.evaluate", {"expression": "document.readyState", "returnByValue": True}, sid=sid)) == "complete": break
        css = []                                          # file:// pages hide their stylesheets' rules: hand the CSS in as text
        for m in re.finditer(r'<link[^>]+href="([^"]+\.css)[^"]*"', (Path(site) / "index.html").read_text(errors="ignore")):
            p = (Path(site) / m.group(1)).resolve()
            if p.is_file() and str(p).startswith(str(Path(site).resolve())): css.append(re.sub(r"@import[^;]+;", "", p.read_text(errors="ignore")))
        b.call("Runtime.evaluate", {"expression": "window.__GS_CSS=" + json.dumps(css), "returnByValue": True}, sid=sid)
        rows = json.loads(gsimport._val(b.call("Runtime.evaluate", {"expression": BTN_JS, "returnByValue": True}, sid=sid)) or "[]")
    finally:
        b.close(); g.close()
    # 2026-10-30: "a website can have 2/3 different buttons sometimes, but they are similarly designed … not more than 3
    # button variants". One family = the same corner shape, text case and weight; inside it at most 3 variants (fill / outline /
    # text, with or without the icon). The header's and the hero's buttons belong to the same family.
    shape_ = lambda x: "pill" if x["rad"] >= x["h"] / 2 - 2 else "round" if x["rad"] >= 6 else "square"
    core = lambda x: (shape_(x), x["tt"], int(x["fw"]) >= 600 if str(x["fw"]).isdigit() else x["fw"])
    var = lambda x: (x["kind"], x["icon"])
    sec = [x for x in rows if x["w"] not in ("header", "hero-lib", "footer", "-")]
    if not sec: return []
    from collections import Counter
    main_ = Counter(core(x) for x in sec).most_common(1)[0][0]
    bad = []
    for x in rows:
        if x["w"] == "-" or core(x) == main_: continue
        bad.append("The %s button \"%s\" has %s corners%s — the site's buttons are %s%s: keep every button in one family (same corners and text style)." % (
            "header" if x["w"] == "header" else "hero" if x["w"] == "hero-lib" else "'%s'" % x["w"], x["t"], shape_(x), ", uppercase" if x["tt"] == "uppercase" else "",
            main_[0], ", uppercase" if main_[1] == "uppercase" else ""))
    # 2026-10-30: filled buttons share one hover; link (text) buttons may hover a little differently, but share one
    # hover among themselves; outline buttons likewise. The header's and hero's buttons join their type's group.
    group = lambda x: "filled" if x["kind"].startswith("filled") else x["kind"]
    noicon = lambda h: " ".join(p for p in h.split() if not p.startswith("icon-")) or "none"
    for g_ in {group(x) for x in rows if x["w"] != "-"}:
        mem = [x for x in rows if x["w"] != "-" and group(x) == g_]
        if len(mem) < 2: continue
        base_ = [x for x in mem if x["w"] not in ("header", "hero-lib", "footer")] or mem
        hv = Counter(x["hov"] for x in base_).most_common(1)[0][0]
        for x in mem:
            if x["hov"] == hv or (x["icon"] == "none" and noicon(x["hov"]) == noicon(hv)): continue
            bad.append("The %s %s button \"%s\" reacts differently on hover (%s) from the site's other %s buttons (%s): give every %s button the same hover effect." % (
                "header" if x["w"] == "header" else "hero" if x["w"] == "hero-lib" else "'%s'" % x["w"], g_, x["t"], x["hov"], g_, hv, g_))
    vs = sorted({var(x) for x in rows if x["w"] != "-"})
    if len(vs) > 3:
        bad.append("%d button variants on the page (%s) — at most 3 (e.g. a filled main button, an outline second one, a text link): make the others one of them." % (
            len(vs), "; ".join("%s%s" % (k, "" if i == "none" else " + " + i) for k, i in vs)))
    return bad[:6]


def page_shot(site, out):
    """The whole home page at desktop width, half size (the reviewer checks the page's sense from it)."""
    import base64, io, gsimport
    from PIL import Image
    g = gsimport.Guard(); b = gsimport.Cdp(g, size="1440,1000")
    try:
        t_ = b.call("Target.createTarget", {"url": "about:blank"})["result"]["targetId"]
        sid = b.call("Target.attachToTarget", {"targetId": t_, "flatten": True})["result"]["sessionId"]
        b.call("Page.enable", sid=sid)
        b.call("Emulation.setDeviceMetricsOverride", {"width": 1440, "height": 1000, "deviceScaleFactor": 1, "mobile": False}, sid=sid)
        b.call("Page.navigate", {"url": (Path(site) / "index.html").resolve().as_uri()}, sid=sid)
        for _ in range(40):
            time.sleep(0.25)
            if gsimport._val(b.call("Runtime.evaluate", {"expression": "document.readyState", "returnByValue": True}, sid=sid)) == "complete": break
        b.call("Runtime.evaluate", {"expression": SHOT_JS, "awaitPromise": True, "returnByValue": True}, sid=sid, timeout=60); time.sleep(1)
        h = gsimport._val(b.call("Runtime.evaluate", {"expression": "Math.min(16000,document.documentElement.scrollHeight)", "returnByValue": True}, sid=sid))
        r = b.call("Page.captureScreenshot", {"format": "jpeg", "quality": 70, "captureBeyondViewport": True,
                                              "clip": {"x": 0, "y": 0, "width": 1440, "height": h, "scale": 0.5}}, sid=sid, timeout=90)
    finally:
        b.close(); g.close()
    Image.open(io.BytesIO(base64.b64decode(r["result"]["data"]))).convert("RGB").save(out, quality=72)
    return str(out)


def looks_same(a, b):
    """Two pictures of a section look alike (about the same height, nearly no pixel moved): not restructured."""
    from PIL import Image, ImageChops, ImageStat
    x, y = Image.open(a).convert("L"), Image.open(b).convert("L")
    if abs(x.height - y.height) > max(12, x.height * 0.06): return False
    h = min(x.height, y.height); w = min(x.width, y.width)
    return ImageStat.Stat(ImageChops.difference(x.crop((0, 0, w, h)), y.crop((0, 0, w, h)))).mean[0] < 6


def shots(site, after=False):
    site = Path(site); st = load(site); names = changed(site)
    if not names: return []
    rnd = "after" if after else "before"
    keep = next((n for n in st.get("kept") or [] if n in dict(sections(soup(site)))), None)
    made = _shoot(site, names, rnd, ref=keep)
    try: made["PAGE-whole-desktop"] = page_shot(site, gs(site) / "tplreview" / rnd / "PAGE-whole-desktop.jpg")
    except Exception as e: print("(whole-page picture: %s)" % repr(e)[:120], file=sys.stderr)
    st["meaning"] = meaning(site)
    try: st["meaning"] += frame_rows(site)
    except Exception as e: print("(frame check: %s)" % repr(e)[:120], file=sys.stderr)
    orig = st.get("original") or {}
    st["contrast"] = contrast_pass(site)
    st["same"] = [n for n in names if n in st.get("restructure", []) and orig.get(n) and made.get(n + "-desktop")
                  and Path(orig[n]).exists() and looks_same(orig[n], made[n + "-desktop"])]
    st["shots_" + rnd] = {"at": time.time(), "page": digest(site / "index.html"), "files": list(made.values())}
    save(site, st)
    return list(made.values())


def senior_note():
    """The reviewer's 'Senior world-class UI designer' note (RULES review.senior_ui, the same text every Bilvo reviewer gets)."""
    try: S = json.loads((LIB / "rules" / "RULES.json").read_text())["review"].get("senior_ui") or []
    except Exception: S = []
    return "\n".join([S[0]] + ["- " + x for x in S[1:]]) if S else ""


def _safe(fn, *a):
    try: return fn(*a)
    except Exception: return []


def _items(raw, key):
    try: d = json.loads(raw)
    except Exception: sys.exit("Send JSON: {\"%s\": [{\"where\": \"…\", \"what\": \"…\", \"fix\": \"…\"}]}" % key)
    rows = d.get(key) if isinstance(d, dict) else None
    if not isinstance(rows, list): sys.exit("Send JSON with a \"%s\" list ([] when there is nothing)." % key)
    return [{k: str(x.get(k, ""))[:300] for k in ("where", "what", "fix")} for x in rows if isinstance(x, dict)][:30]


def review(site, raw):
    st = load(site)
    if st.get("review"): sys.exit("The one review is done. Fix its issues, then `shots --after` and `verify` (no second review).")
    if not st.get("shots_before"): sys.exit("Take the pictures first: `gstplbuild.py shots <site>`.")
    if st.get("same"): sys.exit("These sections still look like the template (same picture): %s. Restructure them (a different arrangement), then `shots` again." % ", ".join(st["same"]))
    st["review"] = {"at": time.time(), "issues": _items(raw, "issues") + (st.get("contrast") or []) + (st.get("meaning") or [])}; save(site, st)
    return st["review"]["issues"]


def verify(site, raw):
    st = load(site)
    if not st.get("review"): sys.exit("The review comes first.")
    if st.get("verified"): sys.exit("The final check is done. Fix what it listed once more (no other check), then finish.")
    if not st.get("shots_after"): sys.exit("Take the pictures after the fixes first: `gstplbuild.py shots <site> --after`.")
    st["verified"] = {"at": time.time(), "still": _items(raw, "still") + contrast_pass(site) + meaning(site) + _safe(frame_rows, site)}; save(site, st)
    return st["verified"]["still"]


NOTICE_JS = r"""(() => { const h = document.querySelector('header') || document.querySelector('[data-gs-section="header"]'); if (!h) return '{}';
  const bar = h.querySelector('[class*="announce"],[class*="notice"],[class*="topbar"],[class*="top-bar"],[class*="promo"],[class*="ribbon"]');
  const nav = h.querySelector('nav, [class*="nav-links"], .logo, [class*="logo"]');
  if (!bar || !nav || !bar.offsetParent) return '{}';
  const b = bar.getBoundingClientRect(), n = nav.getBoundingClientRect();
  return JSON.stringify({below: b.top > n.top + 2, text: (bar.innerText || '').trim().slice(0, 60)}); })()"""


def notice_rows(site):
    """A notice / announcement bar is the header's TOP line (2026-11-01, Hivecast: the header restructure put it under the
    menu; the template had it on top)."""
    m = _measure(site, NOTICE_JS) or {}
    return ["the notice bar (\"%s\") sits under the menu: it is the header's top line, above the logo and the links" % m.get("text", "")] if m.get("below") else []


def precheck(site):
    """The code checks before the original Bilvo steps (2026-10-30): notes to the owner, repeated facts, number blocks
    without numbers, blocks outside the page frame, text hard to read → [issues]."""
    out = [{"where": w, "what": "A note to the owner on the page: '%s'" % x, "fix": "Take it off the page; say it in your last chat message."} for w, x in owner_notes(site)]
    out += _safe(meaning, site) + _safe(frame_rows, site) + _safe(contrast_pass, site)
    out += [{"where": "buttons", "what": x, "fix": "One button design across the site."} for x in _safe(button_rows, site)]
    out += [{"where": "team photos", "what": x, "fix": "A person in every team photo."} for x in _safe(team_rows, site)]
    out += [{"where": "pricing", "what": x, "fix": "A price on every pricing card."} for x in _safe(pricing_rows, site)]
    out += [{"where": "alignment", "what": x, "fix": "One alignment per section head."} for x in _safe(align_rows, site)]
    out += [{"where": "hero", "what": x, "fix": "The hero follows the page's tone."} for x in _safe(tone_rows, site)]
    out += [{"where": "polish", "what": x, "fix": "As it says, in the page's own style."} for x in _safe(polish_rows, site)]
    out += [{"where": "columns", "what": x, "fix": "At most 4 cards per row."} for x in _safe(cols_rows, site)]
    out += [{"where": "header", "what": x, "fix": "Move the notice bar back to the top of the header, full width, above the logo and the menu "
             "(the new header layout changes the logo / links / button arrangement under it)."} for x in _safe(notice_rows, site)]
    out += [{"where": "balance", "what": x, "fix": "Balance the columns: cut what the tall side doesn't need, give the short side real content "
             "(a photo, proof, a short list — never decoration), stack them, or make the short side sticky. The Bilvo check and the "
             "design reviewers both fail this."} for x in _safe(balance_rows, site)]
    out += [{"where": "hero-edge", "what": x, "fix": "Put the hero's words and buttons in the page column: its content box "
             "width: min(var(--container), 100% - 2 * var(--gutter)); margin-inline: auto. The photo may run edge to edge; the content never does."} for x in _safe(edge_rows, site)]
    out += [{"where": "photo-fill", "what": x, "fix": "Let the photo fill its column (width 100%, no max-height or aspect-ratio that makes it narrower; "
             "set the row's height instead), or change the columns so the photo's column is its width. The Gap control can't close this strip."} for x in _safe(slack_rows, site)]
    st = load(site); st["precheck"] = {"at": time.time(), "issues": out}; save(site, st)
    return out


def bilvo_handed(site):
    """The original Bilvo steps handed this site over (gs.py handover: the Design Director's signed result on these files)."""
    try:
        s = json.loads((gs(site) / "state.json").read_text())
        return s.get("step") == "handed-over" and s.get("skill") not in (None, "quick") or bool(s.get("handover_report") or (s.get("times") or {}).get("handover") and s.get("skill") != "quick")
    except Exception: return False


def ready(site):
    site = Path(site)
    if not (gs(site) / "tplbuild.json").exists(): info(site)
    st = load(site)
    if not st.get("restructure"): return ["The Template build plan hasn't run: `gstplbuild.py plan <site>` (after the fill), then steps 6-10."]
    left = lock(site)
    if not st.get("precheck"): left.append("`gstplbuild.py precheck <site>` hasn't run.")
    # checked again at the very end: fix rounds after precheck moved the hero's edge once (Tidewater)
    left += ["Hero edge: %s — set its content box to the page column: width: min(var(--container), 100%% - 2 * var(--gutter)); "
             "margin-inline: auto (never a wider calc)." % x for x in _safe(edge_rows, site)]
    return left
    if not st.get("restructure"): return left
    return left


def hero_text(s):
    """The hero step's words for the AI → (text, exit code)."""
    h = hero_pick(s)
    if h.get("error"): return "Hero library: " + h["error"], 1
    if h.get("keep"):
        return ("Hero: the template's own hero stays this time (software sites rotate it with the library's product heroes). Fill its words "
                "and photo / product screen for THIS product, use the button kit and the site's tagline, then run `gstplbuild.py hero <site> --render x`."), 0
    out = []
    if h.get("story"): out.append("This hero's visual is THIS product's screen, drawn by you: its 'story' slot is 1-3 cards / a window composed from the "
                                  "style's mock-up kit (the style's MOCKUPS.md and scenes/SCENES.md): a real moment of the product (who does what → the result, "
                                  "with this product's names and numbers), never a photo. freedom: %s" % json.dumps(h.get("freedom"))[:500])
    out.append("Hero: %s (%s). Write <site>/.grayskills/hero-content.json with these slots for THIS business, then "
               "`gstplbuild.py hero <site> --render <site>/.grayskills/hero-content.json`:\n%s\ncopy rules: %s\nphoto: %s" % (
                   h["id"], h.get("group"), json.dumps(h.get("slots"), indent=1)[:3000], json.dumps(h.get("copy")), json.dumps(h.get("needs"))[:600]))
    return "\n".join(out), 0


# the template steps move the builder's bar too (2026-10-31: Kestrel sat at 5% for the 13 minutes of template setup);
# only ever upward, and only before the Bilvo review steps take the bar over
SETUP_PCT = {"style": 8, "order": 11, "brand": 14, "prep": 15, "hero": 18, "plan": 22, "lock": 25, "precheck": 27}


def bump_progress(site, c):
    try:
        f = gs(site) / "state.json"; st_ = json.loads(f.read_text())
        if c in SETUP_PCT and int(st_.get("progress") or 0) < SETUP_PCT[c] and st_.get("step") in (None, "style", "components", "pages", "intake", "plan"):
            st_["progress"] = SETUP_PCT[c]; f.write_text(json.dumps(st_, indent=1))
    except Exception: pass


# ---------- plan-first Template build (2026-11-01: "plan the sections from the customer's input and research → pick the
# best template → reorder the existing sections + note the new ones → redesign them with the final words → review") ----------
KINDS = ("hero", "services", "features", "product", "process", "problems", "reviews", "stats", "logos", "pricing", "faq", "contact", "cta",
         "work", "gallery", "about", "team", "guarantee", "offer", "menu", "areas", "blog", "schedule")
SAME_KIND = {"schedule": ["schedule", "process"], "emergency": ["services", "stats", "hero"], "about": ["about", "team", "stats"], "cta": ["cta", "contact"], "contact": ["contact", "cta"],
             "features": ["features", "product", "services"], "services": ["services", "features", "product", "menu", "offer"],
             "work": ["work", "gallery", "blog"], "menu": ["menu", "services", "offer"], "process": ["process", "schedule", "features"],
             "team": ["team", "about"], "stats": ["stats", "logos"], "pricing": ["pricing", "offer"], "product": ["product", "features"],
             "problems": ["problems", "features"], "guarantee": ["guarantee", "offer"], "offer": ["offer", "pricing", "guarantee"]}


def plan_first(site):
    try: return bool(info(site).get("plan_first"))
    except SystemExit: return False


def brief(site, raw):
    """The section plan, made BEFORE a template is chosen: from the customer's words, their answers and what you found out about
    the business. raw = {"sections": [{"kind": "<KINDS>", "name": "<short name>", "job": "…", "covers": ["P1"]}, …],
    "content": {…the Bilvo content plan…}, "facts": [[…]], "claims": […]}"""
    site = Path(site); st = load(site)
    try: d = json.loads(raw)
    except Exception: sys.exit('Send JSON: {"sections": [{"kind": "hero", "name": "hero", "job": "…", "covers": []}, …], "content": {…}, "facts": [[…]], "claims": […]}')
    rows = d.get("sections") if isinstance(d, dict) else None
    if not isinstance(rows, list) or len(rows) < 4: sys.exit("Plan the whole home page: at least 4 sections, hero first, in the story order.")
    out, names = [], set()
    for r in rows:
        if not isinstance(r, dict): sys.exit("Every section is an object with kind, name, job and covers.")
        k = str(r.get("kind") or "").strip().lower()
        if k not in KINDS: sys.exit("'%s' isn't a section kind. Kinds: %s." % (k, ", ".join(KINDS)))
        n = re.sub(r"[^a-z0-9-]+", "-", str(r.get("name") or k).lower()).strip("-")[:30] or k
        if n in names: n = "%s-%d" % (n, len(out) + 1)
        names.add(n)
        if len(str(r.get("job") or "").split()) < 4: sys.exit("'%s' needs a \"job\" of at least 4 words: what it does for the visitor at that point of the story." % n)
        out.append({"kind": k, "name": n, "job": str(r["job"])[:200], "covers": [str(t).strip()[:12] for t in (r.get("covers") or []) if str(t).strip()][:6]})
    if out[0]["kind"] != "hero": sys.exit("The hero comes first.")
    if not isinstance(d.get("content"), dict) or len(d["content"]) < 4:
        sys.exit("Add the content plan (\"content\": Approach, Buyer, Pain 1, Pain 2, Result, Objection 1, Objection 2, Proof): the sections answer it.")
    off = set((info(site).get("home_off") or []))
    bad = [x["name"] for x in out if x["kind"] in off]
    if bad: sys.exit("%s: a %s section isn't on this kind of home page unless the customer asked for that very section. Leave it out; put its "
                     "facts in a line elsewhere." % (", ".join(bad), "/".join(sorted(off))))
    st["brief"] = {"sections": out, "content": {str(k)[:40]: str(v)[:400] for k, v in d["content"].items()},
                   "facts": [[str(x[0])[:160], str(x[1])[:160]] for x in d.get("facts") or [] if isinstance(x, (list, tuple)) and len(x) >= 2][:12],
                   "claims": [str(x)[:200] for x in d.get("claims") or []][:8], "at": time.time()}
    save(site, st)
    return out


def _template_kinds(notes):
    return [(s.get("name"), str(s.get("kind") or "").lower()) for s in (notes or {}).get("sections") or [] if s.get("name")]


def _match(plan_, tsecs):
    """Planned sections → the template's sections of the same kind (template order, each used once). → ({planned name: template
    section or None}, [template sections the plan doesn't use])."""
    free = list(tsecs); got = {}
    for x in plan_:
        want = [x["kind"]] + [k for k in SAME_KIND.get(x["kind"], []) if k != x["kind"]]
        hit = None
        for k in want:
            hit = next((t for t in free if t[1] == k), None)
            if hit: break
        if hit: free.remove(hit)
        got[x["name"]] = hit[0] if hit else None
    return got, [t[0] for t in free]


def pick(site):
    """Choose, among the templates that came with this build, the one that fits the section plan best; put it in the site folder;
    drop its sections the plan doesn't use; order the page by the plan (the new sections marked where they go)."""
    import shutil
    site = Path(site); st = load(site); I = info(site)
    if not st.get("brief"): sys.exit("Not yet: plan the sections first: `gstplbuild.py brief <site> '<json>'`.")
    if st.get("order"): sys.exit("The template is already chosen and the page ordered (%s)." % (st.get("picked") or {}).get("id", I.get("id")))
    plan_ = st["brief"]["sections"]; body = [x for x in plan_ if x["kind"] != "hero"]
    cands = [c for c in I.get("candidates") or [] if (gs(site) / "candidates" / c["id"] / "index.html").exists() or c["id"] == I.get("id")]
    if not cands: cands = [{"id": I.get("id"), "notes": I.get("notes") or {}}]
    scored = []
    for i, c in enumerate(cands):
        tsecs = [t for t in _template_kinds(c.get("notes")) if t[1] != "hero"]
        got, unused = _match(body, tsecs)
        have = sum(1 for v in got.values() if v)
        scored.append((have / max(1, len(body)), -len(unused), -i, c, got, unused))
    scored.sort(key=lambda s: s[:3], reverse=True)
    cov, _, _, c, got, unused = scored[0]
    if c["id"] != I.get("id"):                   # swap the site folder's template for the better fit (the build's own files stay)
        src = gs(site) / "candidates" / c["id"]
        shutil.rmtree(gs(site) / "look", ignore_errors=True)       # an own template's colour / font slots go with it (tools/tplpack.py)
        for p in list(site.iterdir()):
            if p.name in (".grayskills", "uploads") or p.name.startswith("."): continue
            shutil.rmtree(p) if p.is_dir() else p.unlink()
        for p in src.iterdir():
            dst = site / p.name
            if p.name == ".grayskills":
                for q in p.iterdir():
                    if q.is_file(): shutil.copy2(q, gs(site) / q.name)
                if (p / "look").is_dir() and not (p / "look").is_symlink():     # the candidate's own look files, when it has them
                    shutil.copytree(p / "look", gs(site) / "look", symlinks=False, ignore=lambda d, n: [x for x in n if (Path(d) / x).is_symlink()])
                continue
            shutil.copytree(p, dst) if p.is_dir() else shutil.copy2(p, dst)
        I.update(id=c["id"], notes=c.get("notes") or {}, swapped_from=I.get("id"))
        try:                                     # the pages finish waits for are the new template's (a multi-page own template swapped out)
            import gsquick; st_ = gsquick.load(site); st_.setdefault("estimate_inputs", {})["pages"] = gsquick.template_pages(site); gsquick.save(site, st_)
        except Exception: pass
        (gs(site) / "tplbuild.json").write_text(json.dumps(I, indent=1))
    # the plan's order on the page: the template's matched sections, the new ones where they belong; unused ones off
    sp = soup(site); by = dict(sections(sp)); hn = hero_name(site)
    for n in unused:
        if n in by: by[n].decompose()
    (site / "index.html").write_text(str(sp))
    rows = []
    for x in plan_:
        if x["kind"] == "hero": rows.append({"section": hn, "job": x["job"], "covers": x["covers"]}); continue
        t = got.get(x["name"])
        rows.append({"section": t, "job": x["job"], "covers": x["covers"]} if t and t in by else {"new": x["name"], "job": x["job"], "covers": x["covers"]})
    b = st["brief"]
    o = order(site, json.dumps({"order": rows, "content": b.get("content"), "facts": b.get("facts"), "claims": b.get("claims")}))
    st = load(site); st["picked"] = {"id": c["id"], "coverage": round(cov, 2), "unused": unused, "map": got,
                                     "scores": [{"id": s[3]["id"], "coverage": round(s[0], 2), "unused": -s[1]} for s in scored], "at": time.time()}
    save(site, st)
    return c["id"], cov, got, unused, o


def leftover_rows(site):
    """Plan-first builds write every word for THIS business; any sentence still in the template's words is a miss."""
    st = load(site); pid = (st.get("picked") or {}).get("id")
    if not pid: return []
    src = gs(site) / "candidates" / pid / "index.html"
    if not src.exists(): return []
    from bs4 import BeautifulSoup
    norm = lambda t: re.sub(r"\s+", " ", t or "").strip().lower()
    orig = BeautifulSoup(src.read_text(errors="ignore"), "html.parser")
    for x in orig(["script", "style", "noscript"]): x.decompose()
    lines = set()
    for el in orig.find_all(["h1", "h2", "h3", "h4", "p", "li", "blockquote", "figcaption", "dd", "dt", "span", "a", "button", "b", "strong"]):
        t = norm(el.get_text(" "))
        if len(t.split()) >= 5 and len(t) < 400: lines.add(t)
    now = soup(site)
    for x in now(["script", "style", "noscript"]): x.decompose()
    page = norm(now.get_text(" "))
    left = sorted(t for t in lines if t in page)
    return ["Still in the template's words (write it for THIS business, or take it out): \"%s\"" % t[:120] for t in left[:8]] + (
        ["… and %d more lines still in the template's words." % (len(left) - 8)] if len(left) > 8 else [])


# ---------- design kit (2026-11-01: "section spacing, container size … preset before the build, like design tokens, so the AI
# picks the tokens and everything else happens automatically; slightly changed from the template's own so the design looks unique,
# not a big change; reviewers don't interfere when it is properly implemented") ----------
KIT_TOK = re.compile(r"(--[\w-]+)\s*:\s*(\d+(?:\.\d+)?)px", re.I)
KIT_KIND = (("radius", re.compile(r"(^|-)(r-(xs|sm|md|lg|xl|btn|step|card)|radius)$")),
            ("container", re.compile(r"(^|-)(container|max)$")),
            ("space", re.compile(r"(^|-)(section(-y)?|band-pad|head-gap|gap(-lg|-sm)?|card-gap|gutter|pad-x|pad|stack)$")))
KIT_GAP = (96, 128)          # inside the gap check's range (RULES section_gap 90–130): one gap between sections, counted once
KIT_CSS = r"""
/* the build's section rhythm: ONE gap between sections, counted once (a band keeps its own inner padding) */
html body main > section:not(:first-child):not(.kit-band) { padding-top: var(--kit-gap) !important; padding-bottom: 0 !important; }
html body main > section:first-child:not(.kit-band) { padding-bottom: 0 !important; }
html body main > section:last-child:not(.kit-band) { padding-bottom: var(--kit-gap) !important; }
html body main > section.kit-band { padding-top: var(--kit-band-pad) !important; padding-bottom: var(--kit-band-pad) !important;
  margin-top: var(--kit-gap) !important; margin-bottom: var(--kit-gap) !important; }
html body main > section:first-child.kit-band { margin-top: 0 !important; }
html body main > section.kit-band + section:not(.kit-band) { padding-top: 0 !important; }
"""
BAND_JS = r"""(() => { const bg = getComputedStyle(document.body).backgroundColor, out = [];
  document.querySelectorAll('main > section[data-gs-section]').forEach(s => { const c = getComputedStyle(s);
    const fill = c.backgroundImage !== 'none' || (c.backgroundColor && !/rgba\(0, 0, 0, 0\)|transparent/.test(c.backgroundColor) && c.backgroundColor !== bg) || parseFloat(c.borderTopWidth) > 0;
    if (fill) out.push(s.getAttribute('data-gs-section')); });
  return JSON.stringify({bands: out}); })()"""


def kit_kind(name):
    n = name.lstrip("-").lower()
    for k, rx in KIT_KIND:
        if rx.search(n): return k
    return None


def kit(site):
    """Write kit.css once per build: the template's own spacing / container / corner tokens, nudged a little (seeded per build, so
    every site differs from the template and from the last one, never by much), plus the section rhythm rules; link it after the
    template's stylesheets on every page. → the kit {token: px}."""
    site = Path(site); st = load(site)
    if st.get("kit"): return st["kit"]
    src = site / "tokens.css"
    text = src.read_text(errors="ignore") if src.exists() else ""
    rng = random.Random(int(hashlib.sha1(("%s|%s" % (site.resolve().name, st.get("order_at") or time.time())).encode()).hexdigest()[:8], 16))
    f_space = rng.choice((0.9, 0.92, 0.94, 0.96, 1.04)); d_rad = rng.choice((-4, -2, 2, 4)); d_box = rng.choice((-40, -20, 20, 40))
    r4 = lambda v: int(round(v / 4.0) * 4)
    def nudge(m):
        name, v = m.group(1), float(m.group(2)); k = kit_kind(name)
        if not k or v == 0: return m.group(0)
        if k == "radius": nv = v if v >= 90 else max(2, v + d_rad if v > 6 else v)
        elif k == "container": nv = r4(v + d_box) if v >= 900 else v
        else: nv = max(4, r4(v * f_space))
        return "%s: %spx" % (name, int(nv) if float(nv).is_integer() else nv)
    body = KIT_TOK.sub(nudge, re.sub(r"/\*.*?\*/", "", text, flags=re.S)) if text else ""
    keep = []          # only the blocks that set a kit token (selectors + media queries kept as the template wrote them)
    for blk in re.finditer(r"(@media[^{]+\{\s*)?([^{}@]+)\{([^{}]*)\}(\s*\})?", body):
        decl = ";".join(d for d in blk.group(3).split(";") if KIT_TOK.search(d) and kit_kind(KIT_TOK.search(d).group(1)))
        if decl.strip(): keep.append("%s%s{%s}%s" % (blk.group(1) or "", blk.group(2).strip(), decl.strip(), "}" if blk.group(1) else ""))
    # the spacing scale for every gap BETWEEN ELEMENTS (heading → text → button, inside cards, list rows, icons): one set of steps
    scale = []
    for v in (4, 8, 12, 16, 24, 32, 48, 64, 96):
        nv = v if v <= 8 else max(4, r4(v * f_space))
        if not scale or nv > scale[-1]: scale.append(nv)
    keep.insert(0, ":root{%s}" % "; ".join("--space-%d: %dpx" % (i + 1, v) for i, v in enumerate(scale)))
    # type sizes: the template's own type classes (.t-h1, .t-h2 … in its stylesheets), nudged by a few percent (2026-11-01)
    f_type = rng.choice((0.96, 0.98, 1.02, 1.04))
    def tnudge(m):
        return "%s: %spx" % (m.group(1), int(round(float(m.group(2)) * f_type)))
    for css in sorted(site.glob("*.css")):
        if css.name in THEME or css.name in ("kit.css", "palette.css"): continue
        ct = re.sub(r"/\*.*?\*/", "", css.read_text(errors="ignore"), flags=re.S)
        for blk in re.finditer(r"(@media[^{]+\{\s*)?([^{}@]+)\{([^{}]*)\}(\s*\})?", ct):
            sel = blk.group(2).strip()
            if not re.fullmatch(r"(\.t-[\w-]+\s*,?\s*)+", sel): continue
            decl = ";".join(re.sub(r"(font-size|letter-spacing)\s*:\s*(-?\d+(?:\.\d+)?)px", tnudge, d) for d in blk.group(3).split(";")
                            if re.search(r"(font-size|letter-spacing)\s*:\s*-?\d", d))
            if decl.strip(): keep.append("%s%s{%s}%s" % (blk.group(1) or "", sel, decl.strip(), "}" if blk.group(1) else ""))
    sec = next((float(m.group(2)) for m in KIT_TOK.finditer(text) if re.search(r"(^|-)section(-y)?$", m.group(1).lstrip("-"))), 112.0)
    band = next((float(m.group(2)) for m in KIT_TOK.finditer(text) if re.search(r"band-pad$", m.group(1))), sec * 0.8)
    # 2026-11-01: "pick a round number between 110px - 140px for the new build on the starting, and the AI follows that" —
    # not the template's spacing, not a house default: one gap per build, also a band's inside padding
    gap = rng.choice((110, 115, 120, 125, 130, 135, 140)); bp = gap      # ends in 0 or 5 (the owner)
    out = ("/* Design kit for this build (gstplbuild.py kit): the template's spacing, container and corner tokens nudged once "
           "(spacing x%.2f, corners %+dpx, container %+dpx, type x%.2f). Never edit by hand; every new rule uses these var(--…) tokens. */\n"
           ":root{--kit-gap: %dpx; --kit-band-pad: %dpx}\n%s\n" % (f_space, d_rad, d_box, f_type, gap, bp, "\n".join(keep)))
    (site / "kit.css").write_text(out)
    for pg in site.glob("*.html"):
        h = pg.read_text(errors="ignore")
        if 'href="kit.css"' in h: continue
        links = list(re.finditer(r"<link\b[^>]*rel=\"stylesheet\"[^>]*>", h, re.I))
        if links: i = links[-1].end(); pg.write_text(h[:i] + '\n<link href="kit.css" rel="stylesheet"/>' + h[i:])
    toks = {m.group(1): m.group(2) for m in KIT_TOK.finditer(out)}
    st["kit"] = {"gap": gap, "band_pad": bp, "space": f_space, "radius": d_rad, "container": d_box, "type": f_type, "scale": scale, "tokens": toks}; save(site, st)
    lines = ["# This build's design kit (kit.css) — use these, never your own numbers", "",
             "- Space between sections: AUTOMATIC — the checks set every section's top and bottom padding to this build's one rhythm "
             "(%dpx between sections and %dpx inside a coloured band, picked for this build; on phones %dpx — always 30–60px). Never "
             "set padding or margin on a section yourself (it is overridden); space INSIDE the section comes from the steps below." % (gap, bp, max(30, min(60, int(round(gap * 0.43 / 5.0)) * 5))),
             "- Space between elements (heading → text → button, inside cards, list rows, icon to label): ONLY these steps — "
             + ", ".join("var(--space-%d) = %dpx" % (i + 1, v) for i, v in enumerate(scale)) + ".",
             "- Type: the template's type classes (.t-h1, .t-h2, .t-h3, .t-lead …), already sized for this build. Never a font-size of your own.",
             "- Taglines (the small label above a section heading): every section uses the SAME tagline element and class as the "
             "template's own sections — same icon, no chip unless they all have one. The checks set one tagline look for the page."] + \
            ["- %s: %spx" % (k, v) for k, v in toks.items() if k.startswith("--") and not k.startswith("--kit")] + \
            ["", "In new CSS write var(--token) for paddings, gaps, widths, max-widths and corner radius; type sizes come from the "
             "template's own type classes. `lock` refuses a raw px value there."]
    (gs(site) / "kit.md").write_text("\n".join(lines) + "\n")
    return st["kit"]


def kit_mark(site):
    """Mark the sections that carry their own background as bands (class kit-band) so the kit's one-gap rhythm counts them right."""
    site = Path(site)
    if not (site / "kit.css").exists(): return []
    try: bands = set((_measure(site, BAND_JS) or {}).get("bands") or [])
    except Exception: return []
    sp = soup(site); n = 0
    for el in sp.select("main > section[data-gs-section]"):
        cl = el.get("class") or []
        want = el.get("data-gs-section") in bands
        if want and "kit-band" not in cl: el["class"] = cl + ["kit-band"]; n += 1
        elif not want and "kit-band" in cl: el["class"] = [c for c in cl if c != "kit-band"]; n += 1
    if n: (site / "index.html").write_text(str(sp))
    return sorted(bands)


KIT_RAW = (("padding(?:-top|-bottom|-left|-right|-block|-inline)?", 5, "use the kit's spacing steps var(--space-1…9) (or the template's var(--section) shell for a section)"),
           ("margin(?:-top|-bottom|-left|-right|-block|-inline)?", 5, "use the kit's spacing steps var(--space-1…9)"),
           ("(?:row-|column-)?gap", 5, "use var(--space-N) / var(--gap) / var(--card-gap)"),
           ("max-width", 600, "use var(--container) or a share of it"),
           ("border-radius", 3, "use the kit's corner tokens var(--r-…)"))


def kit_rows(site):
    """The style lock's kit check: new rules type no raw px for spacing, widths or corners (2026-11-01)."""
    site = Path(site); st = load(site)
    if not st.get("kit"): return []
    bad = []
    for rel, o in (st.get("css") or {}).items():
        p = site / rel
        if not p.exists() or Path(rel).name in THEME or rel == "kit.css": continue
        b = p.read_bytes(); new = b[o["len"]:].decode("utf-8", "replace") if len(b) > o["len"] else ""
        for i, line in enumerate(new.splitlines(), 1):
            if "needed:" in line: continue
            code = re.sub(r"/\*.*?\*/", "", line)
            for prop, floor, fix in KIT_RAW:
                for m in re.finditer(r"(?<![\w-])%s\s*:\s*([^;}]+)" % prop, code):
                    if any(float(x) >= floor for x in re.findall(r"(\d+(?:\.\d+)?)px", m.group(1))) and "var(" not in m.group(1):
                        bad.append("%s (new rules, line %d): `%s` types its own number — %s (the build's design kit, .grayskills/kit.md)." % (rel, i, m.group(0).strip()[:70], fix))
    return bad[:12]


if __name__ == "__main__":
    a = sys.argv[1:]
    if len(a) < 2: sys.exit(__doc__)
    c, s = a[0], a[1]
    import atexit; atexit.register(bump_progress, s, c)
    if c == "plan": print(plan(s)); print(clock_line(s, "plan"))
    elif c == "brand":
        b = brand(s, a[a.index("--colors") + 1] if "--colors" in a else None, a[a.index("--fonts") + 1] if "--fonts" in a else None)
        print("This build's look: accent %(accent)s, dark %(deep)s, fonts %(heading)s / %(body)s (%(palette)s · %(fonts)s)." % b)
    elif c == "hero" and "--render" in a: print(hero_render(s, a[a.index("--render") + 1]))
    elif c == "hero":
        txt_, code_ = hero_text(s); print(txt_); sys.exit(code_)
    elif c == "prep":                    # brand + button kit + hero pick in one step (2026-10-30 speed plan)
        b = brand(s, a[a.index("--colors") + 1] if "--colors" in a else None, a[a.index("--fonts") + 1] if "--fonts" in a else None)
        print("This build's look: accent %(accent)s, dark %(deep)s, fonts %(heading)s / %(body)s (%(palette)s · %(fonts)s)." % b)
        if plan_first(s):
            k_ = kit(s)
            print("Design kit: .grayskills/kit.md (section gap %dpx automatic; every padding, gap, width and corner uses its var(--…) tokens)." % k_["gap"])
        print(clock_line(s, "prep"))
        print("Button kit: .grayskills/buttons.md (every button on the site is one of these).\n")
        txt_, code_ = hero_text(s); print(txt_); sys.exit(code_)
    elif c == "lock":
        bad = lock(s); print("Style lock OK." if not bad else "Fix these, then run lock again:\n" + "\n".join("- " + x for x in bad))
        if not bad and plan_first(s):          # plan-first: every word is this business's now — the preview may open (wsd tplbuild_hidden)
            st_ = load(s); st_.setdefault("words_in", time.time()); save(s, st_)
        if not bad: print(clock_line(s, "lock"))
        sys.exit(1 if bad else 0)
    elif c == "shots":
        f = shots(s, "--after" in a)
        same = load(s).get("same")
        if same: print("Not restructured yet (they look exactly like the template): %s. Give them a different arrangement, then shots again." % ", ".join(same)); sys.exit(1)
        print("Pictures (look at every one):\n" + "\n".join(f) if f else "No restructured or new sections on the page.")
        if f and "--after" not in a and senior_note(): print("\nGive the reviewer this note with the pictures:\n" + senior_note())
    elif c == "review" and len(a) > 2:
        iss = review(s, a[2])
        print("Recorded %d issues (yours + the contrast check's). Fix each one in the template's style, then `shots <site> --after`:\n%s" % (
            len(iss), "\n".join("- %(where)s: %(what)s → %(fix)s" % x for x in iss)))
    elif c == "verify" and len(a) > 2:
        still = verify(s, a[2])
        print("Final check recorded. %s" % ("Fix these once (no other check), then `gsquick.py finish`:\n" + "\n".join("- %(where)s: %(fix)s" % x for x in still) if still else "All fixed: run `gsquick.py finish`."))
    elif c == "brief" and len(a) > 2:
        b_ = brief(s, a[2])
        print("Section plan recorded (%d sections): %s.\nNext:  python3 /opt/gsws/gstplbuild.py pick %s" % (len(b_), " → ".join("%s (%s)" % (x["name"], x["kind"]) for x in b_), s))
    elif c == "pick":
        tid_, cov_, got_, unused_, o_ = pick(s)
        print("Template: %s (it already has %d%% of the planned sections)%s." % (tid_, round(cov_ * 100), (" — taken off the page, not in the plan: %s" % ", ".join(unused_)) if unused_ else ""))
        print("Page order, by your plan:\n" + "\n".join("%d. %s%s — %s" % (i + 1, x["name"], " (NEW: design it here)" if x["new"] else "", x["job"]) for i, x in enumerate(o_)))
    elif c == "order" and len(a) > 2:
        o = order(s, a[2])
        print("Story order set and the page rearranged:\n" + "\n".join("%d. %s%s — %s" % (i + 1, x["name"], " (new: build it here)" if x["new"] else "", x["job"]) for i, x in enumerate(o)))
    elif c == "merge":
        done, bad = merge(s)
        print(("Merged: %s." % ", ".join(done)) if done else "", "\n".join("- " + x for x in bad)); sys.exit(1 if bad else 0)
    elif c == "partshot" and len(a) > 2:
        print("Pictures of your part (look at every one):\n" + "\n".join(partshot(s, a[2])))
    elif c == "dplan":
        ok_, out_ = dplan(s, a[2] if len(a) > 2 else "")
        print(out_)
        if ok_: print(clock_line(s, "dplan"))
        sys.exit(0 if ok_ else 1)
    elif c == "visuals" and len(a) > 2:
        v = visuals(s, a[2]); print("Recorded: %s" % ", ".join(v))
    elif c == "style":
        ok_, why_ = style_notes(s)
        print("Style notes OK: keep them through the whole build." if ok_ else "\n".join("- " + x for x in why_)); sys.exit(0 if ok_ else 1)
    elif c == "buttons":
        k = button_kit(s, "--again" in a)
        print("\n".join("%s: .%s\n  %s" % (b_["variant"], b_["class"], b_["html"][:300]) for b_ in k) or "No buttons found in the template.")
    elif c == "precheck":
        iss = precheck(s)
        print("Nothing to fix." if not iss else "Fix these once, in the page's own style:\n" + "\n".join("- %(where)s: %(what)s → %(fix)s" % x for x in iss))
    elif c == "ready":
        left = ready(s); print("Ready." if not left else "\n".join("- " + x for x in left)); sys.exit(1 if left else 0)
    else: sys.exit(__doc__)
