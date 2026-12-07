"""Give a template site its own look (2026-11-08: "Before we build any website using template, we need to update the
typography tokens, color tokens and some style tokens (image radius, corner radius etc) to give those unique feeling").
Layout, text sizes and spacing stay the template's own (the owner chose "A: clearly different feel"); what changes:

  fonts    a niche-fit pair from the skill's allowed styles            (grayskiller typography/type.py)
  colours  brand + partners + the skill's neutral family, contrast-safe (grayskiller palette/palette.py)
  corners  sharp / soft / round for cards, photos a step apart or not, buttons pill / rounded / square
  borders  hairline / visible

No AI: a few seconds per site. Bilvo picks the look (2026-11-08), from the business name + brief, never the
template's own fonts / palette and never the look listed in --avoid (earlier sites from the same template).

  python3 gsrestyle.py tokenize <site>          corners + borders become dials (the page looks exactly the same)
  python3 gsrestyle.py restyle  <site> --brief "emergency plumber, homeowners" --name "FlowRight Plumbing"
                                [--skill <skill dir>] [--colors "#0F7C7A"] [--fonts "Fraunces / Inter"] [--avoid looks.json]
                                → the look (JSON), also kept in gs-style.css (/* gs-look: … */)

Colours go into theme.css (the builder's Style panel keeps working); corners / borders into gs-style.css, loaded last.
"""
import argparse, colorsys, hashlib, json, os, re, subprocess, sys, tempfile, time
import gshtml                                     # the real end of <head> / <body> (2026-11-15)
from pathlib import Path

sys.path.insert(0, str(Path(__file__).parent))
import gstheme  # noqa: E402

LIB = Path(__file__).parent / "library"           # the workspace's copy: palette/, typography/, slots/<skill>.json, typo/<skill>.json
ENGINES = Path(os.environ.get("GS_ENGINES") or (LIB if (LIB / "typography/type.py").exists() else Path.home() / ".claude/skills/grayskiller"))
SKILLS = Path(os.environ.get("GS_SKILLS") or Path.home() / ".claude/skills")


LOOK_DIR = Path(".grayskills") / "look"             # a template's own look files (tools/tplpack.py): slots.json, typo.json


def slots_file(skill, kind, site=None):
    """kind 'palette' | 'typography': the skill's slots — the site's own (a template made from a site carries them in
    .grayskills/look/, so a newly approved template needs no library change), else the workspace library's copy, else the
    skill folder's."""
    name = Path(str(skill)).name; base = name[:-3] if name.endswith("-ui") else name
    if site is not None:                      # only the look made for THIS template (its "skill" is the one being restyled)
        f = Path(site) / LOOK_DIR / ("slots.json" if kind == "palette" else "typo.json")
        if f.is_file() and not f.is_symlink():
            try: own = str(json.loads(f.read_text()).get("skill") or "")
            except Exception: own = ""
            if own and own == name: return f
    for f in ((LIB / ("slots" if kind == "palette" else "typo") / (base + ".json")),
              Path(str(skill)) / kind / "slots.json", SKILLS / name / kind / "slots.json", SKILLS / (base + "-ui") / kind / "slots.json"):
        if f.is_file(): return f
    raise FileNotFoundError("no %s slots for %s" % (kind, name))
OWN = {"theme.css", "theme-links.css", "gs-style.css", "gs-edits.css", "type.css", "palette.css", "gs-tokens.css"}
SKIP = {".grayskills", "node_modules", ".git", "uploads", "cms", "dist-cache"}

CORNERS = {"sharp": 2, "soft": 10, "round": 28}          # the site's main corner (cards) in px; the others follow its ratio
PHOTOS = {"match": 1.0, "rounder": 1.6, "sharper": 0.5}  # photo corners against the cards
BUTTONS = ("pill", "rounded", "square")
BORDERS = {"hairline": 1, "visible": 1.5}
RULE = re.compile(r"([^{}]+)\{([^{}]*)\}")
PHOTO_SEL = re.compile(r"(?i)(^|[\s>+~,(])(img|picture|video|figure)\b|photo|image|media|thumb|pic\b|gallery|cover")
STATUS = re.compile(r"(?i)success|warning|danger|error|info|star|rating|google|yelp|g-|y-|f-")


def css_files(site):
    return [f for f in Path(site).rglob("*.css") if not (set(f.relative_to(site).parts) & SKIP) and f.name not in OWN]


def html_files(site):
    return [f for f in Path(site).rglob("*.html") if not (set(f.relative_to(site).parts) & SKIP)]


def root_vars(text):
    out = {}
    text = re.sub(r"/\*.*?\*/", "", text, flags=re.S)       # comments may hold JSON braces (palette.py's gs-color-plan)
    for sel, body in RULE.findall(text):
        if sel.strip().endswith(":root") or sel.strip() == ":root":
            for k, v in re.findall(r"(--[\w-]+)\s*:\s*([^;]+)", body): out[k] = v.strip()
    return out


def px(v):
    m = re.fullmatch(r"\s*([\d.]+)px\s*", v or "")
    return float(m.group(1)) if m else None


# ---------------------------------------------------------------- 1. corners + borders become dials
def radius_tokens(site):
    """--r, --r-sm, --radius-card … : name → px, and which of them are button / circle corners."""
    defs = {}
    for f in css_files(site):
        for k, v in root_vars(f.read_text(errors="ignore")).items():
            if re.fullmatch(r"--(r|radius|rad)(-[\w-]+)?", k) and px(v) is not None: defs[k] = px(v)
    use = {}
    for f in css_files(site):
        for k in re.findall(r"border-radius\s*:[^;}]*var\((--[\w-]+)", f.read_text(errors="ignore")): use[k] = use.get(k, 0) + 1
    button = {k for k in defs if re.search(r"pill|btn|button", k) and defs[k] < 999}
    circle = {k for k in defs if defs[k] >= 999}
    plain = {k: v for k, v in defs.items() if k not in button | circle and v > 0}
    main = max(plain, key=lambda k: (use.get(k, 0), plain[k])) if plain else None
    return {"defs": defs, "button": sorted(button), "circle": sorted(circle), "main": main, "use": use}


def tokenize(site):
    """Typed-in corners → calc(var(--gs-round, 1) * Npx); photo corners → × var(--gs-photo-k, 1); 1px borders →
    var(--gs-bw, 1px). Every default is the template's own value, so nothing moves until a look is applied."""
    site = Path(site); tok = radius_tokens(site); plain = set(tok["defs"]) - set(tok["button"]) - set(tok["circle"])
    changed = []

    def fix_radius(val, photo):
        def lit(m):
            n = float(m.group(1))
            return m.group(0) if n == 0 or n >= 999 else "calc(var(--gs-round, 1) * %spx)" % m.group(1)
        v = re.sub(r"(?<![\w.(-])([\d.]+)px", lit, val)
        if photo:
            v = re.sub(r"var\((--[\w-]+)\)", lambda m: "calc(var(%s) * var(--gs-photo-k, 1))" % m.group(1) if m.group(1) in plain else m.group(0), v)
        return v

    def fix_body(sel, body):
        photo = bool(PHOTO_SEL.search(sel)) and not re.search(r"(?i)btn|button|chip|tag|badge|avatar|logo|icon", sel)
        body = re.sub(r"(border(?:-(?:top|bottom|left|right)-(?:left|right)?-?radius|-radius))\s*:\s*([^;}]+)",
                      lambda m: m.group(1) + ": " + (m.group(2) if "--gs-" in m.group(2) else fix_radius(m.group(2), photo)), body)
        body = re.sub(r"(border(?:-(?:top|bottom|left|right|block|inline)(?:-(?:start|end))?)?)\s*:\s*1px\s+(solid|dashed|dotted)",
                      lambda m: "%s: var(--gs-bw, 1px) %s" % (m.group(1), m.group(2)), body)
        return body

    for f in css_files(site):
        t = f.read_text(errors="ignore")
        if "--gs-round" in t or "--gs-bw" in t or "--gs-photo-k" in t: continue          # done before
        n = RULE.sub(lambda m: m.group(1) + "{" + (m.group(2) if m.group(1).strip().endswith(":root") else fix_body(m.group(1), m.group(2))) + "}", t)
        if n != t: f.write_text(n); changed.append(str(f.relative_to(site)))
    scale = tokenize_scale(site)
    return {"changed": changed, "tokens": tok["defs"], "main": tok["main"], "button": tok["button"], "scale": scale}


# ---------------------------------------------------------------- 1b. spacing + text sizes become tokens (2026-11-08:
# "for section spacing and all spacing, our system should build tokens first like Typography and colors")
SPACE_PROPS = r"(?:margin|padding)(?:-(?:top|bottom|left|right|block|inline)(?:-(?:start|end))?)?|gap|row-gap|column-gap"
TOKENS_FILE = "gs-tokens.css"
LEN = re.compile(r"(?<![\w.#-])(-?)(\d*\.?\d+)(px|rem)\b")


def _px(num, unit): return float(num) * (16 if unit == "rem" else 1)


def tokenize_scale(site):
    """Every typed-in spacing (margin / padding / gap) and text size in the template's CSS becomes a named token with
    EXACTLY its old value — --gs-space-1… (small → big) and --gs-text-1… — defined once in gs-tokens.css. The page looks
    the same; from now on every section, new layout and new section takes its spacing and sizes from this one list."""
    site = Path(site); files = css_files(site)
    texts = {f: f.read_text(errors="ignore") for f in files}
    if any("--gs-space-" in t or "--gs-text-" in t for t in texts.values()): return {"done_before": True}
    space, size = set(), set()
    decl = re.compile(r"(?<![\w-])(%s|font-size)\s*:\s*([^;{}]+)" % SPACE_PROPS)
    for t in texts.values():
        for sel, body in RULE.findall(t):
            if sel.strip().endswith(":root"): continue
            for prop, val in decl.findall(body):
                if "var(" in val and not LEN.search(val): continue
                for sign, num, unit in LEN.findall(val):
                    px_ = _px(num, unit)
                    if px_ <= 2: continue
                    (size if prop == "font-size" else space).add((px_, num.lstrip("0") if num.startswith("0.") else num, unit))
    def names(vals, prefix):
        out = {}
        for i, (px_, num, unit) in enumerate(sorted(vals), 1): out[(num, unit)] = ("--gs-%s-%d" % (prefix, i), num + unit)
        return out
    SP, TX = names(space, "space"), names(size, "text")
    def fix(body):
        def one(m):
            prop, val = m.group(1), m.group(2)
            table = TX if prop == "font-size" else SP
            def lit(x):
                sign, num, unit = x.group(1), x.group(2), x.group(3)
                key = (num.lstrip("0") if num.startswith("0.") else num, unit)
                if key not in table or _px(num, unit) <= 2: return x.group(0)
                v = "var(%s, %s)" % (table[key][0], table[key][1])
                return "calc(-1 * %s)" % v if sign else v
            return "%s: %s" % (prop, LEN.sub(lit, val))
        return decl.sub(one, body)
    changed = []
    for f, t in texts.items():
        n = RULE.sub(lambda m: m.group(1) + "{" + (m.group(2) if m.group(1).strip().endswith(":root") else fix(m.group(2))) + "}", t)
        if n != t: f.write_text(n); changed.append(str(f.relative_to(site)))
    lines = ["/* Bilvo tokens — this site's spacing and text sizes, all in one place (gsrestyle.py tokenize). New sections use only these. */", ":root {"]
    lines += ["  %s: %s;" % v for v in SP.values()] + ["  %s: %s;" % v for v in TX.values()] + ["}"]
    (site / TOKENS_FILE).write_text("\n".join(lines) + "\n")
    for h in html_files(site): _link(h, TOKENS_FILE, before="tokens.css", site=site)
    return {"changed": changed, "space": len(SP), "text": len(TX)}


# ---------------------------------------------------------------- helpers
def _pick(options, seed, avoid=()):
    opts = [o for o in options if o not in avoid] or list(options)
    return opts[int(hashlib.sha1(seed.encode()).hexdigest(), 16) % len(opts)]


def _hls(hx):
    r, g, b = (int(hx[i:i + 2], 16) / 255 for i in (1, 3, 5)); return colorsys.rgb_to_hls(r, g, b)


def _hex(h, l, s):
    return "#%02x%02x%02x" % tuple(round(max(0, min(1, x)) * 255) for x in colorsys.hls_to_rgb(h % 1, l, s))


HEX = re.compile(r"#[0-9a-fA-F]{6}")


def _link(html, href, after=None, before=None, site=None):
    """Add <link rel=stylesheet href=…> once: after the `after` link, or before the `before` link, else before </head>."""
    t = html.read_text(errors="ignore")
    if re.search(r'href="(\.\./)*%s"' % re.escape(href), t): return
    try: up = "../" * (len(Path(html).relative_to(site).parts) - 1) if site else ""
    except ValueError: up = ""
    tag = '<link rel="stylesheet" href="%s%s">' % (up, href)
    m = before and re.search(r'<link[^>]+href="[^"]*%s"[^>]*>' % re.escape(before), t)
    if m: t = t[:m.start()] + tag + "\n" + t[m.start():]
    else:
        m = after and list(re.finditer(r'<link[^>]+href="[^"]*%s"[^>]*>' % re.escape(after), t))
        if m: t = t[:m[-1].end()] + "\n" + tag + t[m[-1].end():]
        else: t = gshtml.before_head_end(t, tag + "\n")
    html.write_text(t)


def _run(args):
    r = subprocess.run([sys.executable] + [str(a) for a in args], capture_output=True, text=True, timeout=120)
    if r.returncode: raise RuntimeError((r.stderr or r.stdout).strip()[-600:])
    return r.stdout


# ---------------------------------------------------------------- 2a. colours
# the customer's business → palette tags (palettes.json vocabulary); used when it has no template of its own
BIZ_TAGS = [   # (words, the business's own palette tags, mood tags that only rank) — FIRST match wins, so order matters
    (r"hotel|\binn\b|b ?& ?b|bed and breakfast|guest ?house|lodge|resort|hostel", {"hotel", "hospitality", "travel"}, {"ocean", "calm", "premium"}),
    (r"wedding|bridal|elop", {"florist", "spring", "romantic"}, {"soft", "pastel", "premium", "warm"}),
    (r"festival|concert|\bgigs?\b|live music|music|\bdj\b|nightclub|club night", {"music", "nightlife", "neon", "audio", "sunset", "summer"}, {"energetic", "bold"}),
    (r"\bpets?\b|\bdogs?\b|\bcats?\b|groom|kennel|vet(erinary)?\b|puppy|kitten", {"pets", "veterinary"}, {"playful", "friendly", "warm"}),
    (r"hair|salon|barber|beauty|nail|lash|brow|makeup|skincare|cosmetic", {"salon", "beauty", "skincare", "cosmetics", "spa"}, {"fashion", "soft"}),
    (r"\bcars?\b|\bauto\b|garage|mechanic|tyres?|tires?|brakes|motor", {"trades", "engineering", "construction"}, {"bold", "energetic"}),
    (r"gym|fitness|crossfit|boxing|martial|personal train", {"fitness", "gym", "sport"}, {"energetic", "bold"}),
    (r"florist|flowers", {"florist", "spring"}, {"pastel"}),
    (r"\bevents?\b|party|parties|celebration", {"sunset", "summer"}, {"energetic", "playful"}),
    (r"shop|boutique|store|clothing|fashion|jewel", {"fashion", "lifestyle"}, {"premium"}),
]
# an events template (notes parent "events", 2026-11-28): its own palettes. Only for that parent — never from a business name
# or brief on another template ("Summit Plumbing" keeps its plumbing colours)
EVENT_TAGS = ({"events", "tech", "neon", "startup", "music"}, {"energetic", "bold"})
EVENT_ROWS = [(r"\b(?:wedding|weddings|bridal)\b", {"florist", "spring", "romantic"}, {"soft", "pastel", "premium", "warm"}),
              (r"\b(?:festivals?|concerts?|gigs?|live music|music|dj|nightclub|club nights?)\b", {"music", "nightlife", "neon", "audio", "sunset", "summer"}, {"energetic", "bold"})]
HUE_WORDS = [(r"\b(?:red(?:line|wood|top)?|ruby|cherry|scarlet|crimson)\b", 2), (r"\b(?:orange|amber|tangerine)\b", 28), (r"\b(?:gold|yellow|sunny|lemon)\b", 48),
             (r"\b(?:green|ivy|olive|sage|fern|moss|forest)\b", 125), (r"\b(?:teal|turquoise|aqua)\b", 175), (r"\b(?:blue|navy|azure|cobalt)\b", 218),
             (r"\b(?:purple|violet|lavender|plum)\b", 275), (r"\b(?:pink|rose|blush)\b", 335)]


def pick_palette(site, skill, brief, name, avoid=()):
    """The Bilvo build's palette pick (gstplbuild.brand): palettes tagged for this kind of business, never a brand hue close
    to the template's own accents, not this workspace's last picks, not the ids in avoid; the brief's words rank them."""
    import gstplbuild as TB
    site = Path(site)
    try: parent = json.loads((site / ".grayskills/notes.json").read_text()).get("parent") or "home-services"
    except Exception: parent = "home-services"
    L_ = TB.LOOKS.get(parent) or TB.LOOKS["home-services"]
    P = json.loads((ENGINES / "palette/palettes.json").read_text())["palettes"]
    orig = [x for x in gstheme.read_theme(site)["vars"].values() if HEX.fullmatch(str(x).strip()) and _hls(x.strip())[2] >= 0.35 and 0.25 < _hls(x.strip())[1] < 0.75]
    try: recent = json.loads(TB.recent_file().read_text()).get("palettes", [])
    except Exception: recent = []
    words = set(re.findall(r"[a-z][a-z-]+", (brief + " " + name).lower()))
    # 2026-11-09 (no-template niches): a hair salon on a yoga template, a garage on an HVAC one — the colours follow the
    # CUSTOMER's business when the brief names one the palettes know, else the template's kind of business
    if parent == "events":                  # an event's own kind (a music festival, a wedding fair) from whole words of the brief; never the name
        hit = next(((t, m) for rx, t, m in EVENT_ROWS if re.search(rx, brief.lower())), EVENT_TAGS)
    else: hit = next(((t, m) for rx, t, m in BIZ_TAGS if re.search(rx, (brief + " " + name).lower())), (set(), set()))
    biz, mood = hit
    tech = {"saas", "tech", "developer", "devtools", "ai", "api", "b2b", "fintech", "startup", "product", "customer-support", "helpdesk"}
    if biz and len([p for p in P if set(p["tags"]) & biz]) < 3: biz = biz | mood      # few palettes of its own: its mood too
    tags = biz if len([p for p in P if set(p["tags"]) & biz]) >= 3 else L_["palette"]
    ok = lambda p: p["roles"].get("primary") and p["roles"].get("deep") and (parent in ("software", "events") or not set(p["tags"]) & tech)
    pool = [p for p in P if set(p["tags"]) & tags and ok(p)
            and not any(TB._hd(_hls(p["roles"]["primary"])[0], _hls(o)[0]) < 0.08 for o in orig[:3])]
    pool = [p for p in pool if p["id"] not in avoid] or [p for p in P if p["id"] not in avoid and set(p["tags"]) & tags and ok(p)] or pool
    fresh = [p for p in pool if p["id"] not in recent] or pool
    hue = next((h for rx, h in HUE_WORDS if re.search(rx, name.lower())), None)      # "Redline Auto" → a red brand
    if hue is not None:
        close = lambda src: [p for p in src if ok(p) and p["id"] not in avoid and TB._hd(_hls(p["roles"]["primary"])[0], hue / 360) < 0.06
                             and _hls(p["roles"]["primary"])[2] >= 0.35]
        near = close(pool) or close(P)
        near.sort(key=lambda p: (-len(set(p["tags"]) & (tags | words | mood)), p["id"] in recent))
        if near: fresh = near
    fresh.sort(key=lambda p: -len(set(p["tags"]) & (words | biz | mood)))
    top = fresh[:6] or pool
    p = top[int(hashlib.sha1((name + "|" + brief).encode()).hexdigest(), 16) % len(top)]
    try:
        R = json.loads(TB.recent_file().read_text()) if TB.recent_file().exists() else {}
        R["palettes"] = ([p["id"]] + [x for x in R.get("palettes", []) if x != p["id"]])[:5]; TB.recent_file().write_text(json.dumps(R))
    except Exception: pass
    return p["id"], (" ".join(sorted(biz | mood)) if tags is biz else L_["niche"])


def colours(site, skill, brief, name, avoid_ids=(), user_colors="", pid=""):
    """The Bilvo build's colour system (gstplbuild.colour_plan): the palette engine with tone matching (the neutral family
    that suits the brand, remembered so builds differ) writes palette.css, the contrast checker fixes what reads badly
    (contrast.py --fix), and theme.css follows so the builder's Style panel shows and keeps these colours."""
    import gstplbuild as TB
    site = Path(site)
    cur = (site / "palette.css").read_text(errors="ignore") if (site / "palette.css").exists() else ""
    own = re.search(r"\((?P<id>[a-z0-9-]+)\)", cur.split("\n", 1)[0])
    avoid = ([own.group("id")] if own else []) + [a for a in avoid_ids if a]
    seed = hashlib.sha1((name + "|" + brief).encode()).hexdigest()[:12]
    niche = None
    if not pid and not user_colors: pid, niche = pick_palette(site, skill, brief, name, avoid)
    if niche is None:
        try: niche = (TB.LOOKS.get(json.loads((site / ".grayskills/notes.json").read_text()).get("parent")) or TB.LOOKS["home-services"])["niche"]
        except Exception: niche = TB.LOOKS["home-services"]["niche"]
    tmp = site / "palette.css"
    args = [ENGINES / "palette/palette.py", "apply", "--slots", slots_file(skill, "palette", site)] + ([] if user_colors else ["--tone-match"]) + \
           ["--pick-seed", seed, "--project-seed", seed, "--out", tmp, "--history", TB.hist_dir() / "neutrals.json", "--niche", niche] + \
           (["--colors", user_colors] if user_colors else ["--id", pid])
    _run(args)
    r = _map_palette(site, skill, tmp.read_text())
    subprocess.run([sys.executable, str(ENGINES / "palette/contrast.py"), str(site / "index.html"), "--fix"], capture_output=True, text=True, timeout=600)
    r2 = _map_palette(site, skill, tmp.read_text(), first=False)       # the contrast fixes reach the theme too
    if user_colors:
        try: TB.customer_fills(site, re.findall(r"#[0-9a-fA-F]{6}", user_colors)); _map_palette(site, skill, tmp.read_text(), first=False)
        except Exception: pass
    m = re.search(r"\(([a-z0-9-]+)\)", tmp.read_text().split("\n", 1)[0])
    return {"palette": (m.group(1) if m else pid) or "customer", "primary": r2["primary"] or r["primary"], "extra": {}}


def _map_palette(site, skill, text, first=True):
    """palette.css → theme.css / theme-links.css: every palette token reaches the --gs-… colour its design token links to."""
    pal = root_vars(text)
    slots = json.loads(slots_file(skill, "palette", site).read_text())
    primary = next((k for k, r in slots.get("map", {}).items() if r == "primary"), "--accent")

    links_f = site / "theme-links.css"; links_t = links_f.read_text() if links_f.exists() else ":root {\n}\n"
    links = root_vars(links_t)
    t = gstheme.read_theme(site); v, labels = t["vars"], t["labels"]
    old_primary = None
    lp = re.fullmatch(r"var\((--gs-[\w-]+)\)", links.get(primary, ""))
    if lp and HEX.fullmatch(v.get(lp.group(1), "")): old_primary = v[lp.group(1)]
    if not old_primary: old_primary = slots.get("demo_hex", {}).get(primary) or slots.get("demo")
    used = "".join(f.read_text(errors="ignore") for f in css_files(site)) + "".join(h.read_text(errors="ignore") for h in html_files(site))
    groups, extra, add_links, done = {}, {}, {}, set()
    for tokn, val in pal.items():
        if not HEX.fullmatch(val):
            if re.fullmatch(r"[\d\s,]+", val): extra[tokn] = val              # an rgb triplet (rgba(var(--accent-rgb), .1))
            continue
        lk = links.get(tokn)
        m = re.fullmatch(r"var\((--gs-[\w-]+)\)", lk or "")
        if m: groups.setdefault(m.group(1), []).append((tokn, val.upper()))
        elif lk is None and tokn.startswith("--gs-") and tokn in v: groups.setdefault(tokn, []).append((tokn, val.upper()))   # a template's own look file names theme colours themselves
        elif lk is None and re.search(r"var\(%s[,)]" % re.escape(tokn), used): add_links[tokn] = val.upper()
    nxt = max([int(k[6:]) for k in v if re.fullmatch(r"--gs-c\d+", k)] or [0]) + 1
    for gv, pairs in groups.items():
        vals = {}
        for tokn, val in pairs: vals.setdefault(val, []).append(tokn)
        first = max(vals, key=lambda x: len(vals[x]))
        v[gv] = first; done.add(gv)
        for val, toks in vals.items():
            if val == first: continue
            k = "--gs-c%d" % nxt; nxt += 1; v[k] = val; labels[k] = "Color %d" % (nxt - 1); done.add(k)
            for tokn in toks: links[tokn] = "var(%s)" % k
    for tokn, val in add_links.items():
        k = next((g for g, x in v.items() if x.upper() == val and g.startswith("--gs-c")), None)
        if not k: k = "--gs-c%d" % nxt; nxt += 1; v[k] = val; labels[k] = "Color %d" % (nxt - 1)
        links[tokn] = "var(%s)" % k; done.add(k)
    # leftover shades of the old brand colour (hovers, soft fills typed into the CSS) turn to the new brand's hue
    newp = pal.get(primary)
    status_vars = {re.fullmatch(r"var\((--gs-[\w-]+)\)", x).group(1) for tk, x in links.items() if STATUS.search(tk) and re.fullmatch(r"var\((--gs-[\w-]+)\)", x)}
    if first and old_primary and newp and HEX.fullmatch(old_primary) and HEX.fullmatch(newp):
        oh, _, os_ = _hls(old_primary); nh, _, ns = _hls(newp)
        for k, val in list(v.items()):
            if k in done or k in status_vars or not HEX.fullmatch(val or "") or k.startswith("--gs-font"): continue
            h, l, s = _hls(val)
            if s < 0.2 or min(abs(h - oh), 1 - abs(h - oh)) > 0.06: continue
            v[k] = _hex(nh, l, min(1, s * (ns / os_ if os_ > 0.05 else 1)))
    # the Style panel's first roles follow the design: brand = the primary's colour, on-brand readable
    if newp and HEX.fullmatch(newp):
        v["--gs-brand"] = newp; v["--gs-on-brand"] = "#111111" if sum(int(newp[i:i + 2], 16) * w for i, w in ((1, .299), (3, .587), (5, .114))) / 255 > 0.6 else "#ffffff"
    gstheme.write_theme(site, v, labels, t["imports"])
    # 2026-11-09: the links file holds an @import (fonts) and comments; read as "selectors" they came back each run as
    # "@import …; :root" blocks (4 copies after one build) and once as ',"--band": {' (invalid CSS: the browser dropped it)
    body_t = re.sub(r"/\*.*?\*/", "", links_t, flags=re.S)
    imports = list(dict.fromkeys(re.findall(r"@import\s+(?:url\([^)]*\)|\"[^\"]*\"|'[^']*')[^;]*;", body_t)))
    if (site / "type.css").exists() and "@import" in (site / "type.css").read_text(errors="ignore"):
        imports = []                           # type.css loads this site's fonts: the template's old ones would only slow the page
    body_t = re.sub(r"@import\s+(?:url\([^)]*\)|\"[^\"]*\"|'[^']*')[^;]*;", "", body_t)
    other = [(sel.strip(), k, val) for sel, body in RULE.findall(body_t)
             if sel.strip() not in (":root", "") and re.fullmatch(r"[\w\s.#:\[\]=\"'()*>+~,-]+", sel.strip())
             and not sel.strip().startswith(",") and '"--' not in sel
             for k, val in re.findall(r"(--[\w-]+)\s*:\s*([^;]+)", body)]
    gstheme.write_links(site, [(":root", k, val) for k, val in links.items()] + other)
    if imports and links_f.exists():           # imports go first: after any rule the browser ignores them
        lt = links_f.read_text(); head, _, rest = lt.partition("\n")
        links_f.write_text(head + "\n" + "\n".join(imports) + "\n" + rest)
    return {"primary": newp, "extra": extra}


# ---------------------------------------------------------------- 2b. fonts
def fonts(site, skill, brief, name, avoid_ids=(), user_fonts="", pid=""):
    site = Path(site); out = site / "type.css"
    own = re.search(r"type\.css — ([^.]+)\.", out.read_text(errors="ignore")) if out.exists() else None
    pairs = json.loads((ENGINES / "typography/pairs.json").read_text())
    plist = pairs.get("pairs", pairs) if isinstance(pairs, dict) else pairs
    avoid = [p["id"] for p in (plist if isinstance(plist, list) else []) if own and p.get("name", "").strip() == own.group(1).strip()]
    avoid += [a for a in avoid_ids if a]
    sf = slots_file(skill, "typography", site)
    try: targets = json.loads(sf.read_text()).get("targets") or {}       # a template's own look file: token → the theme fonts it sets
    except Exception: targets = {}
    args = [ENGINES / "typography/type.py", "apply", "--slots", sf, "--out", out]
    if pid: args += ["--id", pid]
    elif user_fonts: args += ["--fonts", user_fonts]
    else: args += ["--brief", brief, "--name", name] + (["--avoid", ",".join(dict.fromkeys(avoid))] if avoid else [])
    msg = _run(args)
    pid = re.search(r"\(([a-z0-9-]+)\)", msg)
    tv = root_vars(out.read_text())
    links = root_vars((site / "theme-links.css").read_text()) if (site / "theme-links.css").exists() else {}
    t = gstheme.read_theme(site); v = t["vars"]
    for tokn, val in tv.items():
        if "font" not in tokn or not re.search(r"[\"']", val): continue
        m = re.fullmatch(r"var\((--gs-[\w-]+)\)", links.get(tokn, ""))
        role = m.group(1) if m else {"--font-display": "--gs-font-heading", "--font": "--gs-font-body"}.get(tokn)
        if role: v[role] = val
        for gv in targets.get(tokn) or []:
            if isinstance(gv, str) and gv.startswith("--gs-font") and gv in v: v[gv] = val
    gstheme.write_theme(site, v, t["labels"], t["imports"])
    for h in html_files(site): _link(h, "type.css", before="theme-links.css", site=site)
    # every font token counts, whatever its prefix: a skill's own names (--vanlo-font-display, --kapo-font) too — a template
    # built on such a skill was stuck at "fonts missing" for ever (2026-11-10, a physio site on the Vanlo yoga template)
    fvals = [val for tokn, val in tv.items() if re.search(r"font(-display|-body|-heading)?$", tokn)]
    fvals.sort(key=lambda v_: 0 if "display" in v_ else 1)
    fam = re.findall(r'"([^"]+)"', "".join(fvals))
    return {"pair": pid.group(1) if pid else None, "families": list(dict.fromkeys(fam))}


# ---------------------------------------------------------------- 2c. corners + borders
def corners(site, seed, avoid=(), prev=None):
    tok = radius_tokens(site); d = tok["defs"]; main = tok["main"]
    base = d.get(main, 16) if main else 16
    own_c = min(CORNERS, key=lambda c: abs(CORNERS[c] - base))
    av = {a.get("corners") for a in avoid} | {own_c}
    corner = _pick(list(CORNERS), seed + "c", av)
    photo = _pick(list(PHOTOS), seed + "p", {a.get("photos") for a in avoid} if len(avoid) < 2 else ())
    own_b = "pill" if any(d.get(k, 0) >= 24 for k in tok["button"]) else "rounded"
    button = _pick(list(BUTTONS), seed + "b", {a.get("buttons") for a in avoid} | ({own_b} if tok["button"] else set()))
    if corner == "sharp" and button == "pill" and tok["button"]: button = "square"
    border = _pick(list(BORDERS), seed + "w", {a.get("borders") for a in avoid} if len(avoid) < 2 else ())
    if prev:
        corner = prev.get("corners") if prev.get("corners") in CORNERS else corner
        photo = prev.get("photos") if prev.get("photos") in PHOTOS else photo
        button = prev.get("buttons") if prev.get("buttons") in BUTTONS else button
        border = prev.get("borders") if prev.get("borders") in BORDERS else border
    f = CORNERS[corner] / base if base else 1
    css = {}
    for k, val in d.items():
        if k in tok["circle"]: continue
        if k in tok["button"]:
            css[k] = {"pill": "9999px", "rounded": "%dpx" % max(6, round(CORNERS[corner] * 0.7)), "square": "%dpx" % min(4, CORNERS[corner])}[button]
        else: css[k] = "%dpx" % round(val * f)
    css["--gs-round"] = "%.3f" % f
    css["--gs-photo-k"] = "%.2f" % PHOTOS[photo]
    css["--gs-bw"] = "%gpx" % BORDERS[border]
    return {"corners": corner, "photos": photo, "buttons": button if tok["button"] else None, "borders": border}, css


# ---------------------------------------------------------------- 3. contrast: text the new colours made too faint
def _lum(hx):
    c = [int(hx[i:i + 2], 16) / 255 for i in (1, 3, 5)]
    c = [x / 12.92 if x <= 0.03928 else ((x + 0.055) / 1.055) ** 2.4 for x in c]
    return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2]


def _ratio(a, b):
    la, lb = sorted((_lum(a), _lum(b)), reverse=True); return (la + 0.05) / (lb + 0.05)


def _photo_spots(site, fails):
    """Text on a photo that doesn't read → [{section, photo ids in it, text}] (the AI picks a calmer photo for that slot)."""
    from bs4 import BeautifulSoup
    soup = BeautifulSoup((Path(site) / "index.html").read_text(errors="ignore"), "html.parser"); out = []
    for f in fails:
        t = (f.get("text") or "")[:40]
        el = next((x for x in soup.find_all(string=True) if t and t[:25] in x), None)
        sec = el.find_parent(attrs={"data-gs-section": True}) if el else None
        name = sec["data-gs-section"] if sec else ""
        if any(o["section"] == name for o in out): continue
        out.append({"section": name, "photos": [i["data-gs-img"] for i in sec.find_all(attrs={"data-gs-img": True})] if sec else [], "text": t})
    return out


ROLE_PAIR = {"--gs-dark": "--gs-on-dark", "--gs-on-dark": "--gs-dark", "--gs-brand": "--gs-on-brand", "--gs-on-brand": "--gs-brand",
             "--gs-bg": "--gs-text", "--gs-surface": "--gs-text"}


PAGE_CORE = ("--gs-text", "--gs-bg", "--gs-surface")
MAX_SHIFT = 0.22          # a brand colour may get lighter/darker, never so far it stops being itself (green -> black)


def _breaks_pair(v, old, new, need=4.5):
    """Would changing colour old -> new make a theme pair (dark / on-dark, brand / on-brand, page / text) that reads now unreadable?"""
    keys = [k for k, x in v.items() if (x or "").upper() == old.upper()]
    for k in keys:
        m = ROLE_PAIR.get(k); mv = v.get(m) if m else None
        if not (mv and HEX.fullmatch(mv)) or mv.upper() == old.upper(): continue
        if _ratio(old, mv) >= need and _ratio(new, mv) < need: return True
    return False


def fix_contrast(site, rounds=3):
    """Run the contrast checker; for each text that fails, the coloured one of its two colours (in theme.css) moves in
    lightness only (same hue) until it reads (WCAG AA). Icons are left: the templates' own icon results stay as they were."""
    site = Path(site); fixed = []; moved = set()
    # the Bilvo build's contrast pass first (contrast.py --fix nudges the palette, the theme follows) — then what's left
    if (site / "palette.css").exists():
        try:
            subprocess.run([sys.executable, str(ENGINES / "palette/contrast.py"), str(site / "index.html"), "--fix"], capture_output=True, text=True, timeout=600)
            info = json.loads((site / ".grayskills/template.json").read_text()) if (site / ".grayskills/template.json").exists() else {}
            _map_palette(site, str(info.get("skill") or info.get("style") or "").lower(), (site / "palette.css").read_text(), first=False)
        except Exception: pass
    for _ in range(rounds):
        r = subprocess.run([sys.executable, ENGINES / "palette/contrast.py", site / "index.html", "--json", "--no-wide"],
                           capture_output=True, text=True, timeout=600)
        try:
            d = json.loads(r.stdout); d = d[0] if isinstance(d, list) else d
        except Exception: return {"fixed": fixed, "error": (r.stderr or "")[-300:]}
        allf = [f for f in d.get("fails", []) if f.get("text") != "(icon)"]
        photo = [f for f in allf if f.get("measured")]                 # text on a photo: the photo is the problem, not a colour
        fails = [f for f in allf if not f.get("measured") and HEX.fullmatch(f.get("fg", "")) and HEX.fullmatch(f.get("bg", ""))]
        if photo: return {"fixed": fixed, "photo": _photo_spots(site, photo), "left": len(fails)}
        if not fails: return {"fixed": fixed, "left": 0}
        t = gstheme.read_theme(site); v = t["vars"]; changed = False
        for f in fails:
            fg, bg, need = f["fg"].upper(), f["bg"].upper(), float(f.get("need", 4.5)) + 0.15
            cand = [(k, x) for k, x in v.items() if HEX.fullmatch(x or "") and x.upper() in (fg, bg)]
            # the page's own text / background never move for one spot (2026-11-18 Larch Dental: body text went light brown
            # and the sage brand black, chasing one heading on a band): a colour any of them uses stays
            keep_ = {(v.get(k_) or "").upper() for k_ in PAGE_CORE}
            cand = [(k, x) for k, x in cand if x.upper() not in keep_]
            if not cand: continue
            # the more colourful one moves: by chroma (HLS saturation calls a near-white like #fdfefc "very colourful")
            k, x = max(cand, key=lambda kx: max(int(kx[1][i:i + 2], 16) for i in (1, 3, 5)) - min(int(kx[1][i:i + 2], 16) for i in (1, 3, 5)))
            other = bg if x.upper() == fg else fg
            # a band's own text colour decides which way the band may move (2026-11-18 Brightwell: a mid-green band with white
            # words was LIGHTENED for one dark line on it, and all its white words went faint)
            mate = next((v.get(m) for kk, x2 in v.items() if (x2 or "").upper() == x.upper() for m in [ROLE_PAIR.get(kk)]
                         if m and HEX.fullmatch(v.get(m) or "")), None)
            h, l, sat = _hls(x); step = -0.02 if _lum(other) > _lum(x) else 0.02
            if mate and mate.upper() != other and (_lum(mate) > _lum(x)) != (step < 0): continue   # would move toward its own text
            nx = x
            l0 = l
            while _ratio(nx, other) < need and 0.02 < l < 0.98 and abs(l - l0) < MAX_SHIFT: l += step; nx = _hex(h, l, sat)
            if _ratio(nx, other) < need: continue        # only far from itself would it read: leave it to the fix round
            if nx.upper() != x.upper() and _breaks_pair(v, x, nx): continue   # never break a pair that reads
            if k in moved: continue                     # one move per colour (a grey used on light AND dark see-sawed)
            moved.add(k)
            if nx.upper() != x.upper():
                for kk in [kk for kk, xx in v.items() if (xx or "").upper() == x.upper()]: v[kk] = nx
                fixed.append((k, x, nx)); changed = True
        if not changed: return {"fixed": fixed, "left": len(fails)}
        gstheme.write_theme(site, v, t["labels"], t["imports"])
    return {"fixed": fixed}


def _near(hx, others, gap=0.08):
    """Same colour family as one of the others: hue within ~30 degrees, both clearly coloured."""
    if not (hx and HEX.fullmatch(hx)): return False
    h, l, s = _hls(hx)
    for o in others:
        if not (o and HEX.fullmatch(o)): continue
        oh, ol, os_ = _hls(o)
        if s < 0.2 and os_ < 0.2: return True                       # two near-greys / near-blacks
        if s >= 0.2 and os_ >= 0.2 and min(abs(h - oh), 1 - abs(h - oh)) < gap: return True
    return False


def _gap(hx, others):
    h, _, s = _hls(hx); best = 1.0
    for o in others:
        if o and HEX.fullmatch(o):
            oh, _, os_ = _hls(o); best = min(best, min(abs(h - oh), 1 - abs(h - oh)) + abs(s - os_) * 0.1)
    return best


def restyle(site, brief, name, skill=None, avoid=(), user_colors="", user_fonts="", check=False):
    site = Path(site)
    if not skill:
        info = json.loads((site / ".grayskills/template.json").read_text())
        skill = str(info.get("skill") or info["style"]).lower()
    skill = Path(skill); avoid = list(avoid or [])
    try:
        import gsshuffle; gsshuffle.snapshot_words(site)          # the template's own words, before anything is filled
    except Exception: pass
    tokenize(site)
    seed = name + "|" + brief
    prev = {}
    try: prev = json.loads(re.search(r"/\* gs-look: (\{.*?\}) \*/", (site / "gs-style.css").read_text()).group(1))
    except Exception: pass
    if prev and not user_fonts and not user_colors:          # run again (e.g. the business name came later): same look
        fl = fonts(site, skill, brief, name, (), "", prev.get("fonts") or "")
        cl = colours(site, skill, brief, name, (), "", prev.get("palette") or "")
        look, css = corners(site, seed, avoid, prev)
        return _write_look(site, dict({"fonts": fl["pair"], "families": fl["families"], "palette": cl["palette"], "brand": cl["primary"]}, **look), css, cl, check)
    fl = fonts(site, skill, brief, name, [a.get("fonts") for a in avoid], user_fonts)
    # colours: never a brand hue close to an earlier site's from this template (two pinks, two navies)
    keep = {f: (site / f).read_text() for f in ("theme.css", "theme-links.css", "palette.css") if (site / f).exists()}
    pav = [a.get("palette") for a in avoid]
    brands, tried = [a.get("brand") for a in avoid], []
    for _ in range(8):
        cl = colours(site, skill, brief, name, pav, user_colors)
        if user_colors or not _near(cl["primary"], brands): break
        tried.append((_gap(cl["primary"], brands), cl["palette"])); pav.append(cl["palette"])
        for f, txt in keep.items(): (site / f).write_text(txt)
    else:                                   # every fitting palette is close to an earlier one: the furthest of them
        cl = colours(site, skill, brief, name, (), "", max(tried)[1])
    look, css = corners(site, seed, avoid)
    look = {"fonts": fl["pair"], "families": fl["families"], "palette": cl["palette"], "brand": cl["primary"], **look}
    return _write_look(site, look, css, cl, check)


def _write_look(site, look, css, cl, check):
    css.update(cl["extra"])
    lines = ["/* Bilvo look — this site's own corners and borders (gsrestyle.py). Loaded last. */",
             "/* gs-look: %s */" % json.dumps(look), ":root {"] + ["  %s: %s;" % kv for kv in css.items()] + ["}"]
    f = site / "gs-style.css"; old = f.read_text() if f.exists() else ""
    blocks = re.findall(r"/\* (gs-bands|gs-keep-gap|gs-keep-align):[^*]*\*/.*?/\* end \1 \*/\n?", old, flags=re.S)   # gap / band / alignment fixes stay
    blocks = [m.group(0) for m in re.finditer(r"/\* (gs-bands|gs-keep-gap|gs-keep-align):[^*]*\*/.*?/\* end \1 \*/\n?", old, flags=re.S)]
    f.write_text("\n".join(lines) + "\n" + "".join(b if b.endswith("\n") else b + "\n" for b in blocks))
    for h in html_files(site): _link(h, "gs-style.css", after="theme-links.css", site=site)
    if check: look["contrast"] = fix_contrast(site)
    return look


if __name__ == "__main__":
    ap = argparse.ArgumentParser()
    ap.add_argument("cmd", choices=["tokenize", "restyle", "contrast"]); ap.add_argument("site")
    ap.add_argument("--brief", default=""); ap.add_argument("--name", default=""); ap.add_argument("--skill")
    ap.add_argument("--avoid"); ap.add_argument("--colors", default=""); ap.add_argument("--fonts", default="")
    a = ap.parse_args()
    if a.cmd == "tokenize": print(json.dumps(tokenize(a.site)))
    elif a.cmd == "contrast":
        r = fix_contrast(a.site); print(json.dumps(r))
        cf = Path(a.site) / ".grayskills" / "contrast.json"
        try: runs = int(json.loads(cf.read_text()).get("runs") or 0) + 1
        except Exception: runs = 1
        gave_up = bool(r.get("photo")) and runs >= 3
        try: cf.write_text(json.dumps(dict(r, at=time.time(), runs=runs, gave_up=gave_up)))
        except Exception: pass
        if r.get("photo") and gave_up: print("(3 rounds done: going on as it is; noted for the team)"); sys.exit(0)
        if r.get("photo"):
            print("Text on these photos doesn't read: pick a calmer photo (plainer, darker or lighter where the words sit) for "
                  + "; ".join("%s (%s)" % (p["section"], ", ".join(p["photos"]) or "its photo") for p in r["photo"]) + ", apply, and run contrast again.")
            sys.exit(1)
    else:
        # earlier looks from this template in this workspace (newest first) unless a list is given
        hist = Path.home() / ".gsws-looks.json"
        try: H = json.loads(hist.read_text())
        except Exception: H = {}
        try: tid = json.loads((Path(a.site) / ".grayskills/template.json").read_text()).get("id") or ""
        except Exception: tid = ""
        me = str(Path(a.site).resolve())
        av = json.loads(Path(a.avoid).read_text()) if a.avoid and Path(a.avoid).exists() else [x for x in H.get(tid, []) if x.get("site") != me]
        look = restyle(a.site, a.brief, a.name, a.skill, av, a.colors, a.fonts)
        if tid:
            H[tid] = ([dict({k: v for k, v in look.items() if k != "contrast"}, site=me)] + [x for x in H.get(tid, []) if x.get("site") != me])[:8]
            try: hist.write_text(json.dumps(H))
            except Exception: pass
        print(json.dumps(look))
