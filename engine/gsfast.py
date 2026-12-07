"""Fast AI edits in the builder (2026-11-09: "When someone asks AI for a new section or a redesign or a change, the AI
will instantly access the style guides and tokens first, then do the job following all the tokens like typography, colour,
spacing, alignment … Make sure AI cost is very less").

One request, one short answer — never the full site AI with its chat history, instruction book and tools:

  1. read the site's own design first, with no AI: its tokens (colours, fonts, the type scale, spacing steps and text sizes in
     gs-tokens.css — "new sections use only these", gsrestyle.py tokenize — corners, borders), the class names its sections
     already use, the photos already on the page;
  2. one tool-less call to the customer's own AI (Claude: Sonnet, no connectors, no files; ChatGPT: Codex, low effort) with
     the request, those tokens, the part to change and the sections around it as the style to match;
  3. the answer is ONE element (a <section> or the part), made safe (gssafe), handed back to the builder, which puts it in
     place as one Undo step.

  edit(site, page_rel, body, ask) → (http code, {"html", "secs", "cost"} | {"error"})
     body: {mode: "new" | "redesign" | "change", request, html (the part now), before, after (its neighbours' HTML)}
"""
import re, time, difflib
from pathlib import Path

TOKEN_FILES = ("gs-tokens.css", "tokens.css", "type.css", "palette.css", "theme.css", "gs-style.css", "site.css")
MAX_TOKENS_CSS = 12000           # the design, condensed: the AI reads this first
MAX_NEIGHBOUR = 5000             # each section around it, as the style to copy
MAX_TARGET = 14000               # the part being changed


def _root_and_type(text):
    """Only what a new section needs from a token file: the :root variables and the type classes (.t-…)."""
    text = re.sub(r"/\*.*?\*/", "", text, flags=re.S)
    keep = []
    for sel, body in re.findall(r"([^{}]+)\{([^{}]*)\}", text):
        s = sel.strip()
        if s.endswith(":root") or re.match(r"^\.t-[\w-]+$", s) or s.startswith(":root[data-"):
            body = re.sub(r"\s+", " ", body).strip()
            if body: keep.append("%s { %s }" % (s, body))
    return "\n".join(keep)


def tokens(site):
    site = Path(site); out = []
    for name in TOKEN_FILES:
        f = site / name
        if f.is_file():
            t = _root_and_type(f.read_text(errors="ignore"))
            if t: out.append("/* %s */\n%s" % (name, t))
    return "\n".join(out)[:MAX_TOKENS_CSS]


MAX_OWN_CSS = 9000               # the CSS the part's own classes already have


def _css_rules(text):
    """(media, selector, body) for every rule, one level of @media/@supports/@container unwrapped."""
    text = re.sub(r"/\*.*?\*/", "", text, flags=re.S)
    out, i, n = [], 0, len(text)
    def block(j):                                   # index after the } that closes the { at j
        d = 0
        for k in range(j, n):
            if text[k] == "{": d += 1
            elif text[k] == "}":
                d -= 1
                if d == 0: return k + 1
        return n
    while i < n:
        j = text.find("{", i)
        if j < 0: break
        head = text[i:j].strip(); end = block(j); inner = text[j + 1:end - 1]
        if head.startswith("@"):
            if re.match(r"@(media|supports|container)\b", head):
                for _, sel, body in _css_rules(inner): out.append((head, sel, body))
        else: out.append(("", head, inner))
        i = end
    return out


def own_css(site, page_rel, html):
    """What the part's classes already look like (2026-11-10: "every redesign is losing its quality" — the AI saw class
    names only, so it put light panels in a dark section, broke `.card > p` rules by wrapping, and could not tell what a class
    did): every rule in the page's own stylesheets that names one of its classes, phone rules included."""
    cls = set(re.findall(r"[\w-]+", " ".join(re.findall(r'\sclass="([^"]*)"', str(html or "")))))
    if not cls: return ""
    site = Path(site); files = []
    try: page = (site / page_rel).read_text(errors="ignore")
    except Exception: page = ""
    for h in re.findall(r'<link\b[^>]*rel="stylesheet"[^>]*>', page) + re.findall(r'<link\b[^>]*href="[^"]+\.css"[^>]*>', page):
        m = re.search(r'href="([^"?#]+\.css)', h)
        if m and "//" not in m.group(1) and m.group(1) not in files: files.append(m.group(1))
    for f0 in ("site.css", "gs-edits.css"):
        if f0 not in files and (site / f0).is_file(): files.append(f0)
    out, seen = [], set()
    for f0 in files:
        f = (site / f0.lstrip("/")).resolve()
        try:
            if site.resolve() not in f.parents or not f.is_file(): continue
            text = f.read_text(errors="ignore")
        except Exception: continue
        for media, sel, body in _css_rules(text):
            if sel.startswith(":root"): continue                     # the tokens, sent once already
            # only the selectors that can match inside this part: every class they name is one of its classes
            keep = [x.strip() for x in sel.split(",") if re.findall(r"\.([\w-]+)", x) and set(re.findall(r"\.([\w-]+)", x)) <= cls]
            if not keep: continue
            sel = ", ".join(keep); body = re.sub(r"\s+", " ", body).strip()
            r = ("%s { %s { %s } }" % (media, sel, body)) if media else ("%s { %s }" % (sel, body))
            if body and r not in seen: seen.add(r); out.append(r)
    return "\n".join(out)[:MAX_OWN_CSS]


def slim(html, n):
    """The HTML as a style example: no SVG drawings, no srcset lists, no editor marks, one line of spaces."""
    h = str(html or "")
    h = re.sub(r"(?is)<svg\b[^>]*>.*?</svg>", "<svg/>", h)
    h = re.sub(r'\s(?:srcset|sizes|data-gs-ed-[\w-]+|data-gs-id|style)="[^"]*"', "", h)
    h = re.sub(r"\s+", " ", h).strip()
    return h[:n]


SVG_RX = re.compile(r"(?is)<svg\b[^>]*>.*?</svg>")
def icons_of(html): return SVG_RX.findall(str(html or ""))
def slim_target(html):
    """The part being changed, whole: every icon becomes a numbered stand-in the AI keeps and the real drawing comes back
    after (2026-11-10: a redesign came back with every icon empty, the AI had only ever seen <svg/>); its own
    inline styles stay (they can be what makes it look right). Too big → None (the full AI does it instead of a cut copy)."""
    n = iter(range(10 ** 6))
    h = SVG_RX.sub(lambda m: '<svg data-gs-icon="%d"></svg>' % next(n), str(html or ""))
    h = re.sub(r'\s(?:srcset|sizes|data-gs-ed-[\w-]+|data-gs-id)="[^"]*"', "", h)
    h = re.sub(r"\s+", " ", h).strip()
    return h if len(h) <= MAX_TARGET else None
SAME_MAX = 0.8                   # skeleton likeness above this = the same layout again (real redesigns that keep the mock-ups score ~0.6-0.75)
def same_layout(a, b):
    """How alike two parts are in build (tags and class names in order, words and styles ignored): 1 = identical."""
    def sk(h): return [m.group(1).lower() + "." + ".".join(sorted((m.group(2) or "").split()))
                       for m in re.finditer(r'<([a-zA-Z][\w-]*)(?=[\s>/])(?:[^>]*?\sclass="([^"]*)")?', str(h or ""))]
    x, y = sk(a), sk(b)
    return difflib.SequenceMatcher(None, x, y, autojunk=False).ratio() if x and y else 0.0
def restore_icons(html, icons):
    def put(m):
        i = int(m.group(1)); return icons[i] if 0 <= i < len(icons) else ""
    h = re.sub(r'(?is)<svg\b[^>]*\bdata-gs-icon="(\d+)"[^>]*?(?:/>|>\s*</svg>)', put, html)
    return re.sub(r"(?is)<svg\b[^>]*>\s*</svg>|<svg\b[^>]*/>", "", h)        # an empty drawing shows nothing: dropped


def photos(site, page_rel):
    f = Path(site) / page_rel
    try: t = f.read_text(errors="ignore")
    except Exception: return []
    seen = []
    for s in re.findall(r'<img\b[^>]*\ssrc="([^"]+)"', t):
        if s not in seen and not s.startswith("data:"): seen.append(s)
    return seen[:24]


RULES = """You edit one part of an existing website. Return ONLY the finished HTML of that one element — no explanation, no
markdown fences, no <style>, no <script>.

Follow the site's design exactly. Its tokens come first; read them before anything else:
- Colours: only the site's colour variables, e.g. color: var(--ink). Never type a colour (#hex, rgb) yourself.
- Icons appear as <svg data-gs-icon="N"></svg>. Keep each one exactly like that (you may move it or drop it); never draw a new
  <svg> or write an empty one: the real icon is put back in its place.
- Typography: the site's fonts and its type classes (.t-…) or the same tags and classes the neighbouring sections use for
  headings, eyebrows and body text. Text sizes only from the size variables in DESIGN TOKENS, never a typed-in px/rem size.
- Spacing (padding, margin, gap) and corners: only the variables in DESIGN TOKENS (use the names exactly as listed there;
  never invent one like --gs-space-4), never typed-in numbers. Never a negative margin to pull a block into its neighbour's
  space: each block keeps its own space, and the gap between them comes from gap or a normal margin.
- Light and dark: keep the section's own background and text colours (see its CSS). In a dark section, panels and cards stay
  dark the way its CSS makes them; never put a light fill (--gs-bg, --gs-surface, --gs-accent…) behind light text, or light
  text on a light fill. Every word must stay easy to read.
- Its CSS is given. A rule like ".card > p" or ".grid > div" only works while that nesting stays: when you wrap or move an
  element, keep the structure those rules need or the text loses its size and colour.
- Classes named gse-… are one element's own builder edits: keep each on its element, never copy it onto another one.
- Corners, borders, shadows, buttons, cards: reuse the exact class names and patterns of the neighbouring sections.
- Layout: one row side by side or one column = a flex stack (display:flex, gap, flex shares), not a 12-column grid with spans;
  a grid only for 3+ equal items that wrap (keep an existing grid as it is unless asked). A positioned illustration's box has its own width (100%) and height/aspect-ratio.
- Alignment and layout rhythm: the same content width, column structure and alignment as the sections around it.
- Prefer the class names already used on the page. Inline style only with var(--…) values.
- Elements with data-gs-part are the site's components (buttons, cards, bands): copy them exactly as they appear, keeping
  every data-gs-* mark; only their words, photos and links may differ. Never restyle or restructure one.
- Photos: only image paths already on the site (listed below); never invent a path or an external URL.
- Words: real, short, specific to this business, in the site's language and tone. No lorem ipsum, no invented prices,
  phone numbers, awards or reviews with names (keep reviews generic if asked for some).
- Responsive: it must read well on a phone (wrap rows, no fixed widths over 100%).
- Never hand-build a Monthly/Yearly price switch, tabs, FAQ, slider, scrolling band, video, popup or form (no show/hide clicks,
  no hidden copies): keep the ones already in the part exactly as they are."""

ASK = {
    "new": "Build a NEW section for this page that shows: {req}. Return one <section> element with data-gs-section=\"{sid}\".",
    "redesign": "Redesign this section with a genuinely new layout{req_sfx}. Keep its words, links and photos (you may shorten or "
                "rearrange them). Return one <section> element with data-gs-section=\"{sid}\".",
    "change": "Change this part as asked: {req}. Keep everything not asked about exactly as it is. Return the same kind of element "
              "(the same tag, class names and data-gs-… attributes on it) with the change made.",
}


def prompt(site, page_rel, body):
    mode = body.get("mode") if body.get("mode") in ASK else "change"
    req = re.sub(r"\s+", " ", str(body.get("request") or "")).strip()[:1500]
    tgt = str(body.get("html") or "")
    m = re.search(r'data-gs-section="([^"]+)"', tgt)
    sid = re.sub(r"[^\w-]", "", str(body.get("sid") or (m.group(1) if m else "section")))[:60] or "section"
    ask = ASK[mode].format(req=req or "improve it", sid=sid, req_sfx=(": " + req) if req else "")
    parts = ["DESIGN TOKENS (read first):\n" + (tokens(site) or "(none found: copy the neighbouring sections' classes)")]
    if body.get("before"): parts.append("SECTION ABOVE (match its style):\n" + slim(body["before"], MAX_NEIGHBOUR))
    if mode != "new" and tgt: parts.append(("THE SECTION TO REDESIGN" if mode == "redesign" else "THE PART TO CHANGE") + ":\n" + (slim_target(tgt) or slim(tgt, MAX_TARGET)))
    css = own_css(site, page_rel, tgt) if mode != "new" and tgt else ""
    if css: parts.append("THE CSS ITS CLASSES ALREADY HAVE (what each class looks like now; keep the look working with it):\n" + css)
    if body.get("after"): parts.append("SECTION BELOW (match its style):\n" + slim(body["after"], MAX_NEIGHBOUR))
    ph = photos(site, page_rel)
    if ph: parts.append("PHOTOS ON THE SITE (the only image paths you may use):\n" + "\n".join(ph))
    parts.append("TASK: " + ask)
    return mode, sid, "\n\n".join(parts)


def extract(text, mode, want_tag=None):
    """The one element in the answer (fences and words around it dropped), made safe."""
    t = str(text or "")
    t = re.sub(r"(?s)^.*?```(?:html)?\s*", "", t) if "```" in t else t
    t = t.split("```")[0]
    from bs4 import BeautifulSoup
    import gssafe
    soup = BeautifulSoup(t, "html.parser")
    for x in soup.find_all(["script", "style", "link", "meta", "iframe"]): x.decompose()
    gssafe.clean_tree(soup)
    tag = "section" if mode in ("new", "redesign") else want_tag
    el = soup.find(tag) if tag else None
    if el is None: el = next((c for c in soup.contents if getattr(c, "name", None)), None)
    return str(el) if el is not None else ""


LOOK = ("Look at the picture {f}. It is a design someone likes. In at most 120 words, describe only its LAYOUT so another "
        "designer can rebuild it: the columns and rows, what sits where (heading, text, photos, buttons, cards, icons), their sizes "
        "relative to each other, alignment and spacing feel. No colours, no fonts, no brand, no words from it.")


def edit(site, page_rel, body, ask, look=None, uploads=None):
    """ask(text, system) → {"text", "cost"?} | {"error"} (the customer's own AI, one tool-less answer).
    look(path, text) → the same, from the cheapest model that can see a picture (a reference picture, 2026-11-09:
    "use the cheapest model like Haiku to read it"): it only describes the layout; the edit itself stays one quick answer."""
    if not site: return 400, {"error": "No site is open."}
    cost = 0.0
    ref = str(body.get("ref") or "")
    if ref and look and uploads:
        f = Path(uploads) / ref
        if "/" in ref or ".." in ref or not f.is_file(): return 400, {"error": "bad ref"}
        r0 = look(str(f), LOOK.format(f=f.name))
        if r0.get("error"): return 502, {"error": r0["error"]}
        cost += float(r0.get("cost") or 0)
        lay = re.sub(r"\s+", " ", str(r0.get("text") or "")).strip()[:1200]
        if lay: body = dict(body, request=(str(body.get("request") or "") + " Follow this layout (from a reference picture they like; "
                                           "never its colours, fonts or words): " + lay).strip())
    mode0 = body.get("mode") if body.get("mode") in ASK else "change"
    if mode0 != "new" and body.get("html") and slim_target(body.get("html")) is None: return 413, {"error": "too_big"}   # never a cut copy
    icons = icons_of(body.get("html")) if mode0 != "new" else []
    mode, sid, text = prompt(site, page_rel, body)
    want = None
    m = re.match(r"\s*<([a-zA-Z][\w-]*)", str(body.get("html") or ""))
    if m: want = m.group(1).lower()
    t0 = time.time()
    r = ask(text, RULES)
    if r.get("error"): return 502, {"error": r["error"]}
    raw = str(r.get("text") or "")
    html = extract(raw, mode, want)
    if not html or len(html) < 40: return 502, {"error": "empty"}
    # a redesign that comes back with the same layout is not a redesign (2026-11-10, Mailzo "AI that writes like you":
    # the answer kept 98% of the old structure and he saw "it failed again"): one more try, told plainly; still the same →
    # the full AI does it (it can look at the page and check its work)
    if mode == "redesign" and same_layout(body.get("html"), html) > SAME_MAX:
        cost += float(r.get("cost") or 0)
        r = ask(text + "\n\nYOUR LAST ANSWER KEPT THE SAME LAYOUT. That is not a redesign. Build a genuinely different structure: "
                "a new grid or arrangement, new card shapes and sizes, a new way to show the illustrations. Same words, photos and "
                "icons (<svg data-gs-icon=\"N\"></svg>).", RULES)
        if r.get("error"): return 502, {"error": r["error"]}
        raw = str(r.get("text") or "")
        html = extract(raw, mode, want)
        if not html or len(html) < 40: return 502, {"error": "empty"}
        if same_layout(body.get("html"), html) > SAME_MAX: return 502, {"error": "same"}
    html = restore_icons(html, icons)
    # never a half section on the page (2026-11-10: "it created an unfinished section"): an answer that was cut off
    # (its root tag never closes) or lost most of the section's words goes to the full AI instead
    root = "section" if mode in ("new", "redesign") else (want or "")
    VOID = {"img", "br", "hr", "input", "source", "meta", "link", "area", "col", "embed", "wbr", "track", "base", "param"}
    if root and root not in VOID and len(re.findall(r"(?i)</%s\s*>" % re.escape(root), raw)) < len(re.findall(r"(?i)<%s[\s>/]" % re.escape(root), raw)):
        return 502, {"error": "incomplete"}
    if mode == "redesign":
        def words(h): return len(re.sub(r"\s+", " ", re.sub(r"(?s)<[^>]+>", " ", h)).split())
        before_n, after_n = words(str(body.get("html") or "")), words(html)
        if before_n >= 12 and after_n < before_n * 0.4: return 502, {"error": "incomplete"}
    if mode == "new":                  # a new section has no template words or photo slots of its own: markers copied from a
        html = re.sub(r'\s(?:data-gs-slot|data-gs-img|data-gs-id)="[^"]*"', "", html)   # neighbour would tie it to that one
    if mode in ("new", "redesign") and 'data-gs-section="' not in html[:400]:
        html = re.sub(r"^<section\b", '<section data-gs-section="%s"' % sid, html, count=1)
    try:                               # a hand-made built-in feature (a show/hide price switch…) → the full AI, which has the
        import gsfeatures              # builder's own blocks and the checker (features.json, 2026-11-14)
        old_ = {x["id"] for x in gsfeatures.check_html("<html><body>%s</body></html>" % (body.get("html") or ""), "p.html") if x["level"] == "must"}
        if any(x["level"] == "must" and x["id"] not in old_ for x in gsfeatures.check_html("<html><body>%s</body></html>" % html, "p.html")):
            return 502, {"error": "builtin"}
    except Exception as e: print("[fast features]", repr(e)[:160])
    cost += float(r.get("cost") or 0)
    return 200, {"html": html, "secs": round(time.time() - t0, 1), "cost": round(cost, 4) if cost else None, "ai": r.get("ai")}
