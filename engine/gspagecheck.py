#!/usr/bin/env python3
"""Free page checks for the problems the AI review kept finding (2026-11-09 "Fix the method").

Both ChatGPT and Sonnet left the same faults after a paid look at the page, so they are now measured in code, at no cost,
inside `gsshuffle.py bands` (the AI gets the list and fixes it, like every other check):

  ghost words      big faded words behind photos that are still the template's ("Alfama", "Table")   → fixed by code
  self links       a button that points at its own section (goes nowhere)                              → fixed by code
  price spots      a price spot holding words ("Walk-ins weekdays") because the customer gave no price
  template photos  a photo spot still showing the template's own photo (Lisbon streets on a Cornwall hotel)
  made-up reviews  a quote or a reviewer's name the customer never gave ("Dana K.")
  form hints       form placeholders still from the template's business ("Xero, VAT", "Maya Okafor")    → fixed by code
  empty cards      a card with a big empty hole in it (staggered step cards, icon far from its title)
  overlaps         words partly under / over a photo, or two texts on top of each other
  cropped photos   a photo cut down to under half of itself by its spot (a wide band showing only the pan above a cake)
  off-theme        a colour or font typed in by hand instead of the theme's (the editor's Style panel couldn't change it)
  faint buttons    button words that don't stand out from the button, a button that melts into the page, a button with no words

  python3 /opt/gsws/gspagecheck.py <site>      → JSON of what the AI must fix (the page is not changed)
"""
import json, re, sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import gslooks as L  # noqa: E402


def _said(said):
    if said is not None: return said
    import gsshuffle
    return gsshuffle.customer_words()


def _norm(t): return re.sub(r"\s+", " ", re.sub(r"[^\w\s]", " ", (t or "").lower())).strip()


def _visible_sections(soup):
    import gsshuffle
    for el in gsshuffle.top_sections(soup):
        if el.has_attr("hidden") or gsshuffle.frame(el): continue
        yield el


def _shown(x):
    return not x.find_parent(attrs={"hidden": True}) and not x.has_attr("hidden")


def _site_name(site):
    try: f = json.loads((Path(site) / ".grayskills" / "fill.json").read_text())
    except Exception: return ""
    t = f.get("title") or ""
    return re.split(r"\s*[:|–—·•]\s*|\s+-\s+", t, 1)[0].strip()          # "Petal & Twine · Bristol florist…" → "Petal & Twine"


# ---------------------------------------------------------------- fixed by code (no AI round)
def fix_ghosts(site, said=None):
    """Decorative words outside every text spot (aria-hidden 'ghost' titles) that the customer never wrote: the template's
    own place / business names. In the hero → the business's name (when short); elsewhere → removed. → count."""
    site = Path(site); said_n = _norm(_said(said)); f = site / "index.html"
    soup = L._soup(f.read_text(errors="ignore")); name = _site_name(site); n = 0; hero_done = False
    for sec in _visible_sections(soup):
        hero = bool(sec.find("h1"))
        for x in sec.find_all(True):
            if x.has_attr("data-gs-slot") or x.find_parent(attrs={"data-gs-slot": True}) or x.find(attrs={"data-gs-slot": True}): continue
            if x.name in ("script", "style", "svg", "template", "option", "select", "button", "a", "label"): continue
            deco = x.get("aria-hidden") == "true" or re.search(r"(?i)ghost|outline|backdrop|bigword|marquee-bg|watermark", " ".join(x.get("class") or []))
            if not deco: continue
            t = x.get_text(" ", strip=True)
            if len(re.sub(r"[^A-Za-z]", "", t)) < 3 or x.find(["img", "picture", "svg"]): continue
            if _norm(t) and _norm(t) in said_n: continue
            if hero and not hero_done and name and len(name) <= 14 and _norm(name) != _norm(t):
                x.string = name; hero_done = True
            else:
                x.decompose()
            n += 1
    if n: f.write_text(str(soup))
    return n


def fix_names(site):
    """The template's own name written outside the text spots (a giant footer wordmark "Long Table" on a bakery, 2026-11-09:
    the AI can't reach it and the build stalled) → the business's name; removed when there is no name yet. → count."""
    site = Path(site); f = site / "index.html"
    try: names = [n for n in json.loads((site / ".grayskills" / "template-words.json").read_text()).get("names") or [] if n]
    except Exception: return 0
    name = _site_name(site); soup = L._soup(f.read_text(errors="ignore")); n = 0
    pats = [re.compile(r"\b%s\b" % re.escape(_norm(x))) for x in names]
    for s in list(soup.find_all(string=True)):
        par = s.parent
        if par is None or par.name in ("script", "style", "title", "template") or par.find_parent(attrs={"data-gs-slot": True}) or par.has_attr("data-gs-slot"): continue
        if not any(p.search(_norm(str(s))) for p in pats): continue
        if any(p.fullmatch(_norm(str(s))) for p in pats) and name: s.replace_with(name)
        else:
            new = str(s)
            for x in names: new = re.sub(r"(?i)\b%s\b" % re.escape(x), name or "", new)
            s.replace_with(new)
        n += 1
    if n: f.write_text(str(soup))
    return n + fix_name_attrs(site, names, name)


NAME_ATTRS = ("aria-label", "alt", "title", "placeholder", "content")


def fix_name_attrs(site, names=None, name=None):
    """The template's own name in hidden labels (aria-label "Northline Physio home" on the logo link, 2026-11-12), photo
    descriptions and meta tags, on every page and in the shared header / footer → the business's name. → count."""
    site = Path(site)
    if names is None:
        try: names = [x for x in json.loads((site / ".grayskills" / "template-words.json").read_text()).get("names") or [] if x]
        except Exception: return 0
    name = _site_name(site) if name is None else name
    if not names or not name: return 0
    rx = re.compile(r"(?i)\b(%s)\b((?:\s+[A-Za-z&]+){0,2})" % "|".join(re.escape(x) for x in sorted(names, key=len, reverse=True)))
    mine = {w.lower() for w in re.findall(r"[A-Za-z&]+", name)}
    def swap(m):                     # "Northline Physio" → "Northside Physio", not "Northside Physio Physio"
        tail = m.group(2); ws = tail.split()
        k = 0
        while k < len(ws) and ws[k].lower() in mine: k += 1
        rest = " ".join(ws[k:])
        return name + ((" " + rest) if rest else "")
    n = 0
    for f in sorted(site.glob("*.html")) + sorted((site / "parts").glob("*.html")):
        try: t = f.read_text(errors="ignore")
        except Exception: continue
        def one(m):
            nonlocal n
            v = m.group(3)
            if not rx.search(v.replace(name, "")): return m.group(0)
            n += 1
            return "%s=%s%s%s" % (m.group(1), m.group(2), rx.sub(swap, v), m.group(2))
        t2 = re.sub(r'\b(%s)=(["\'])(.*?)\2' % "|".join(NAME_ATTRS), one, t)
        if t2 != t: f.write_text(t2)
    return n


SEC_NAMES = [("faq", r"\b(question|faq|asked)"), ("pricing", r"\b(pric|fee|plan|cost|package)"), ("team", r"\b(team|our people|staff|who we are|meet)"),
             ("reviews", r"\b(review|testimonial|said|stories|clients say|what .* say)"), ("contact", r"\b(contact|book|visit|consult|get in touch|reach|appointment)"),
             ("services", r"\b(service|practice|what we do|offer|treat|menu|programme|program|course|class)"), ("work", r"\b(work|project|case|portfolio)"),
             ("about", r"\b(about|story|mission|why|approach|how we|how it works)"), ("features", r"\b(feature|everything|built|tools|platform)"),
             ("stats", r"\b(numbers|by the|results)")]


def _what_section(el):
    """A section's name from what is in it (its heading alone misleads: "What patients ask before they book" is the FAQ)."""
    text = el.get_text(" ", strip=True)
    h = el.find(re.compile("^h[1-3]$")); head = (h.get_text(" ", strip=True) if h else "").lower()
    qs = [x for x in el.find_all(["h3", "h4", "button", "summary", "dt"]) if x.get_text(strip=True).endswith("?")]
    if el.find("details") or len(el.select("[aria-expanded]")) >= 3 or len(qs) >= 3: return "faq"
    if len(re.findall(r"[£$€]\s?\d", text)) >= 2 or re.search(r"\b(pricing|prices)\b", head): return "pricing"
    if el.find("form") or len(el.find_all(["input", "textarea", "select"])) >= 2: return "contact"
    if el.find("blockquote") or re.search(r"\b(review|testimonial|clients say|what .* say)", head): return "reviews"
    if re.search(r"\b(team|meet|our people|staff|who we are)", head): return "team"
    if el.find("ol") or re.search(r"\b(how it works|first visit|step|process|what happens|how we work)", head): return "steps"
    rx = next((n for n, r in SEC_NAMES if n not in ("contact", "faq", "pricing") and re.search(r, head)), None)
    if rx: return rx
    cards = [c for c in el.find_all(["article", "li", "div"]) if c.find(re.compile("^h[3-4]$")) and len(c.get_text(" ", strip=True)) < 400]
    if len(cards) >= 3: return "services"
    return None


def fix_section_names(site):
    """Sections named for what they are (2026-11-12: a "skip to content" link was the "hero", the real hero was
    "contact" and the header "section" — confusing in Layers, and it fooled checks that know the header by its name).
    Run once, right after the layout is placed and before anything is reviewed; styles aimed at the old names follow.
    → {old: new}."""
    site = Path(site); f = site / "index.html"
    try: soup = L._soup(f.read_text(errors="ignore"))
    except Exception: return {}
    ren, dropped, taken = {}, 0, set()
    for el in list(soup.find_all(attrs={"data-gs-section": True})):
        cls = " ".join(el.get("class") or [])
        if el.name in ("a", "span", "button", "small", "p", "label") or re.search(r"(?i)\b(sr-only|skip|visually-hidden)", cls):
            del el["data-gs-section"]; dropped += 1
    secs = [el for el in soup.find_all(attrs={"data-gs-section": True}) if not el.find_parent(attrs={"data-gs-section": True})]
    first = True
    for i, el in enumerate(secs):
        cur = el["data-gs-section"]
        if el.name in ("header", "nav") or (i == 0 and el.find("nav") and len(el.find_all("a")) >= 3): new = "header"
        elif el.name == "footer" or (i == len(secs) - 1 and re.search(r"(?i)(©|copyright|all rights reserved)", el.get_text(" ", strip=True)[-400:])): new = "footer"
        elif first: new = "hero"
        else: new = _what_section(el) or re.sub(r"-\d+$", "", cur) if re.sub(r"-\d+$", "", cur) not in ("section", "hero", "header", "footer", "") else (_what_section(el) or "section")
        if new not in ("header", "footer"): first = False
        base, k = new, 2
        while new in taken: new = "%s-%d" % (base, k); k += 1
        taken.add(new)
        if new != cur: ren[cur] = new; el["data-gs-section"] = "\x00" + new          # two steps: names may swap
    if not ren and not dropped: return {}
    f.write_text(str(soup).replace('data-gs-section="\x00', 'data-gs-section="'))
    # styles aimed at the old names (site stylesheets and the page's own <style> blocks)
    for c in [p for p in site.glob("*.css")] + [f]:
        try: t = c.read_text(errors="ignore")
        except Exception: continue
        t2 = re.sub(r'(data-gs-section=)(["\']?)([\w-]+)\2(?=\s*\])', lambda m: m.group(1) + m.group(2) + "\x00" + ren[m.group(3)] + m.group(2)
                    if m.group(3) in ren else m.group(0), t).replace("\x00", "")
        if t2 != t: c.write_text(t2)
    return ren


def fix_logo(site):
    """The logo's words must be the business's name (2026-11-10: a florist's logo read "Workshops", a menu word the AI put in
    the logo's text spot). A logo = a header / footer link that starts with its mark (an <svg> or <img>, then short words)
    or is marked logo / brand. Its words become the name. → count."""
    site = Path(site); f = site / "index.html"; name = _site_name(site)
    if not name: return 0
    soup = L._soup(f.read_text(errors="ignore")); n = 0
    for zone in soup.find_all(["header", "footer"]) + soup.select('[class*="site-head"], [class*="site-foot"], [class*="hd-"], [class*="nav"]'):
        for a in zone.find_all("a"):
            kids = [k for k in a.children if getattr(k, "name", None) or str(k).strip()]
            marked = bool(re.search(r"(?i)logo|brand|wordmark", " ".join(a.get("class") or []) + " " + str(a.get("aria-label") or "")))
            starts_with_mark = bool(kids) and getattr(kids[0], "name", None) in ("svg", "img")
            if not (marked or starts_with_mark): continue
            texts = [s for s in a.find_all(string=True) if s.strip() and s.parent.name not in ("svg", "title", "style", "script")]
            words = " ".join(s.strip() for s in texts)
            nw, nn = _norm(words), _norm(name)
            if not words or len(words) > 40 or nw == nn or nw in nn or nn in nw: continue    # already (part of) the name
            if len(texts) == 1: texts[0].replace_with(name)
            else:
                texts[0].replace_with(name)
                for s in texts[1:]: s.replace_with("")
            n += 1
    if n: f.write_text(str(soup))
    return n


def fix_self_links(site):
    """A button / link inside a section that points at that same section ('#rooms' inside #rooms) goes nowhere: point it
    at the page's form or its last call-to-action section instead. → count."""
    site = Path(site); f = site / "index.html"; soup = L._soup(f.read_text(errors="ignore")); n = 0
    secs = list(_visible_sections(soup))
    form = soup.find("form")
    target = None
    if form:
        holder = form if form.get("id") else form.find_parent(attrs={"id": True})
        target = holder.get("id") if holder else None
    for sec in secs:
        if sec.get("data-gs-section") in ("header", "footer"): continue
        for a in sec.find_all("a", href=True):
            h = a["href"]
            if not h.startswith("#") or len(h) < 2: continue
            t = soup.find(id=h[1:])
            if not t or not (t is sec or sec in t.parents or t in sec.parents or t.find_parent() is None): continue
            if not (t is sec or a in t.descendants): continue
            # point it somewhere useful: the form (when it's in another section), else the last other section with an id
            dest = target if target and not (form in sec.descendants) else None
            if not dest:
                later = [s for s in secs if s is not sec and s.get("id") and s.get("data-gs-section") not in ("header", "footer")]
                dest = later[-1]["id"] if later else None
            if dest and dest != h[1:]: a["href"] = "#" + dest; n += 1
    if n: f.write_text(str(soup))
    return n


# ---------------------------------------------------------------- read from the page (the AI fixes them)
PRICE_CLS = re.compile(r"(?i)(^|[_-])(price|amount|cost|fee)$")
FREE_WORDS = re.compile(r"(?i)\bfree\b|\bno charge\b")


def price_spots(site):
    """Price spots (an element whose class ends in price / amount / cost) holding no number: → ["section-5: 'Walk-ins weekdays'"]."""
    import gsshuffle
    soup = gsshuffle.page(site); out = []
    for sec in _visible_sections(soup):
        for x in sec.find_all(class_=True):
            if not any(PRICE_CLS.search(c) for c in x.get("class") or []) or not _shown(x): continue
            t = x.get_text(" ", strip=True)
            if t and not re.search(r"\d", t) and not FREE_WORDS.search(t):
                out.append("%s: '%s'" % (sec.get("data-gs-section"), t[:40]))
    return list(dict.fromkeys(out))


NAME_RE = re.compile(r"^[A-Z][a-zà-ÿ'’-]+(?: [A-Z][a-zà-ÿ'’-]+| [A-Z]\.){0,2}(?:,.*)?$")
REVIEW_CLS = re.compile(r"(?i)testi|review|quote|story|voice|kind-words|praise|guest|client-say")
NAME_CLS = re.compile(r"(?i)name|author|cite|who|person|by\b")


def _in_chat(text, said_n, run=5):
    w = _norm(text).split()
    if not w: return True
    if len(w) <= run: return _norm(text) in said_n
    return any(" ".join(w[i:i + run]) in said_n for i in range(len(w) - run + 1))


def made_up_reviews(site, said=None):
    """Customer reviews the customer never gave: a quote (8+ words in a blockquote / review card) or a reviewer's name
    that isn't in the chat. → ["section-7: name 'Dana K.'", "section-7: quote '“We woke to the sea…'"]."""
    import gsshuffle
    said_n = _norm(_said(said)); soup = gsshuffle.page(site); out = []
    for sec in _visible_sections(soup):
        if sec.get("data-gs-section") in ("header", "footer"): continue
        boxes = sec.find_all("blockquote") + [x for x in sec.find_all(["figure", "article", "li", "div"], class_=True)
                                              if any(REVIEW_CLS.search(c) for c in x.get("class") or [])]
        for b in boxes:
            if not _shown(b): continue
            q = b if b.name == "blockquote" else b.find("blockquote")
            qt = (q.get_text(" ", strip=True) if q else "")
            if not qt:
                ps = [p.get_text(" ", strip=True) for p in b.find_all("p")]
                qt = next((p for p in ps if re.match(r"^[“\"«‘']", p) and len(p.split()) >= 8), "")
            if qt and len(qt.split()) >= 8 and not _in_chat(qt, said_n):
                out.append("%s: quote '%s…'" % (sec.get("data-gs-section"), qt[:50]))
            for nm in b.find_all(["cite", "figcaption", "strong", "span", "p", "div"]):
                if nm.find(["p", "div", "blockquote"]) or not _shown(nm): continue
                cls = " ".join(nm.get("class") or [])
                if nm.name not in ("cite", "figcaption") and not NAME_CLS.search(cls): continue
                t = nm.get_text(" ", strip=True)
                first = re.split(r"\s*[,·|—–-]\s*", t, 1)[0].strip()
                if 3 <= len(first) <= 30 and NAME_RE.match(first) and _norm(first) not in said_n:
                    out.append("%s: name '%s'" % (sec.get("data-gs-section"), first))
    return list(dict.fromkeys(out))


def template_photos(site):
    """Photo spots still showing the template's own photo (or a sample layout's): the hotel kept three Lisbon street photos
    (2026-11-09). → ["section-2: p1 (assets/photos/alfama-lane.webp)"]."""
    import gsshuffle
    try: done = set((json.loads((Path(site) / ".grayskills" / "fill.json").read_text()).get("photos") or {}).keys())
    except Exception: return []
    try: credited = set((json.loads((Path(site) / "credits.json").read_text()).get("photos") or {}).keys())
    except Exception: credited = set()
    soup = gsshuffle.page(site); out = []
    for sec in _visible_sections(soup):
        if sec.get("data-gs-section") == "header": continue
        for im in sec.find_all("img", attrs={"data-gs-img": True}):
            if not _shown(im) or im["data-gs-img"] in done: continue
            src = (im.get("src") or "").split("?")[0]
            if src.rsplit("/", 1)[-1] in credited or re.match(r"(\./)?(images|uploads)/", src): continue     # chosen for this site
            if not src or src.endswith(".svg") or re.search(r"(?i)logo|icon|avatar", src): continue
            out.append("%s: %s (%s)" % (sec.get("data-gs-section"), im["data-gs-img"], src.rsplit("/", 1)[-1]))
    return list(dict.fromkeys(out))


GENERIC_HINTS = re.compile(r"(?i)^(your |full |first |last |e-?mail|phone|message|name|company|tell us|how can we|anything|"
                           r"write|type|search|enter|optional|dd|mm|yyyy|select|choose|you@|name@|hello@)")


def _hint_for(el):
    k = " ".join(str(el.get(a) or "") for a in ("type", "name", "id", "autocomplete")).lower()
    if el.name == "textarea": return "Tell us a little about what you need"
    if "mail" in k: return "Your email"
    if "tel" in k or "phone" in k: return "Your phone number"
    if "name" in k: return "Your name"
    return ""


def fix_hints(site, said=None):
    """Form placeholders that still speak for the template's business (a person's name, a brand, the template's own
    sentence) → a plain hint for the field ("Your name", "Your email", …) or none. → ["section-6: 'Xero, VAT, payroll'"]."""
    site = Path(site); f = site / "index.html"
    said_n = _norm(_said(said)); soup = L._soup(f.read_text(errors="ignore")); out = []
    try: tpl = set(json.loads((site / ".grayskills" / "template-words.json").read_text()).get("phrases") or [])
    except Exception: tpl = set()
    for sec in _visible_sections(soup):
        for el in sec.find_all(["input", "textarea"]):
            p = (el.get("placeholder") or "").strip()
            if not p or not _shown(el) or _norm(p) in said_n: continue
            if re.fullmatch(r"(?i)[\w.+-]*@example\.\w+", p): continue
            if re.fullmatch(r"(?i)[\w.+-]+@[\w-]+(\.[\w-]+)+", p):            # an email at someone else's domain ("you@hospital.org")
                out.append("%s: '%s'" % (sec.get("data-gs-section"), p[:50])); el["placeholder"] = "you@example.com"; continue
            if GENERIC_HINTS.match(p): continue
            words = re.findall(r"[A-Za-z][\w'’-]*", p)
            bad = _norm(p) in tpl and len(words) >= 2
            bad = bad or any(w[:1].isupper() for w in words[1:] if len(w) > 1)                     # "Payroll for Xero, VAT"
            bad = bad or bool(len(words) in (2, 3) and all(w[:1].isupper() for w in words))          # "Maya Okafor"
            bad = bad or (re.search(r"\d{3,}", p) and not re.search(r"tel|phone|zip|post|number|date", " ".join(str(el.get(a) or "") for a in ("type", "name", "id", "autocomplete")).lower()))
            if bad:
                out.append("%s: '%s'" % (sec.get("data-gs-section"), p[:50]))
                h = _hint_for(el)
                if h: el["placeholder"] = h
                else: del el["placeholder"]
    if out: f.write_text(str(soup))
    return out


LOOK_JS = r"""(()=>{const out={empty:[],overlap:[],faint:[],blend:[],wordless:[]},W=document.documentElement.clientWidth;
const cv=document.createElement('canvas').getContext('2d',{willReadFrequently:true});
const rgb=c=>{if(!c||c==='transparent')return null;cv.clearRect(0,0,1,1);cv.fillStyle='#000';cv.fillStyle=c;cv.fillRect(0,0,1,1);const d=cv.getImageData(0,0,1,1).data;
  const m=/rgba?\([^)]*,\s*([\d.]+)\)/.exec(c);const a=m&&/rgba/.test(c)?parseFloat(m[1]):(/\/\s*([\d.]+%?)\)/.test(c)?parseFloat(/\/\s*([\d.]+)(%?)\)/.exec(c)[1])/(/%\)/.test(c)?100:1):1);return [d[0],d[1],d[2],a]};
const lum=c=>{const f=x=>{x/=255;return x<=0.03928?x/12.92:Math.pow((x+0.055)/1.055,2.4)};return 0.2126*f(c[0])+0.7152*f(c[1])+0.0722*f(c[2])};
const ratio=(a,b)=>{const x=lum(a),y=lum(b);return (Math.max(x,y)+0.05)/(Math.min(x,y)+0.05)};
const mix=(top,under)=>[0,1,2].map(i=>top[i]*top[3]+under[i]*(1-top[3]));
// the colour behind an element (null when a photo or gradient is there: can't tell)
const behind=(e,self)=>{let layers=[];for(let p=self?e:e.parentElement;p;p=p.parentElement){const c=getComputedStyle(p);if(c.backgroundImage&&c.backgroundImage!=='none')return null;
  const b=rgb(c.backgroundColor);if(b&&b[3]>0.02){layers.push(b);if(b[3]>=0.98)break}}
  let col=[255,255,255];for(let i=layers.length-1;i>=0;i--)col=mix(layers[i],col);return col};
const sec=e=>{const s=e.closest('[data-gs-section]');return s?s.getAttribute('data-gs-section'):'page'};
const shown=e=>{if(e.closest('[hidden],.sr-only,.visually-hidden,.skip-link,dialog:not([open]),[aria-hidden="true"]'))return false;const r=e.getBoundingClientRect();if(r.width<2||r.height<2)return false;
  for(let p=e;p&&p!==document.documentElement;p=p.parentElement){const c=getComputedStyle(p);if(c.visibility==='hidden'||parseFloat(c.opacity)<0.2||c.display==='none')return false}return true};
const lab=e=>{const t=(e.textContent||'').trim().replace(/\s+/g,' ');return e.tagName.toLowerCase()+(t?" '"+t.slice(0,32)+"'":'')};
const inFrame=e=>{const s=e.closest('[data-gs-section]');return !s||/^(header|footer)$/.test(s.getAttribute('data-gs-section'))};
// text a clipping box hides (a closed accordion answer, a slider's other slides): not on screen
const clippedAway=(e,r)=>{for(let p=e.parentElement;p&&p!==document.body;p=p.parentElement){const c=getComputedStyle(p);if(/hidden|clip/.test(c.overflowX+' '+c.overflowY+' '+c.overflow)){const q=p.getBoundingClientRect();
  const w=Math.min(r.right,q.right)-Math.max(r.left,q.left),h=Math.min(r.bottom,q.bottom)-Math.max(r.top,q.top);if(w<=0||h<=0||w*h<0.5*r.width*r.height)return true}}return false};
// text blocks: one rect per text run (headings, paragraphs, labels)
const texts=[];const tw=document.createTreeWalker(document.body,NodeFilter.SHOW_TEXT);let n;
while((n=tw.nextNode())){const t=n.textContent.trim();if(t.length<2||!/[A-Za-z]/.test(t))continue;const e=n.parentElement;if(!e||e.closest('svg,select,option,script,style,nav,header,footer,[data-gs-section=header],[data-gs-section=footer]'))continue;
  if(!shown(e)||getComputedStyle(e).position==='fixed')continue;const rg=document.createRange();rg.selectNodeContents(n);
  for(const r of rg.getClientRects()){if(r.width>4&&r.height>4&&!clippedAway(e,r))texts.push({e,r})}}
const area=r=>Math.max(0,r.width)*Math.max(0,r.height);
const inter=(a,b)=>{const w=Math.min(a.right,b.right)-Math.max(a.left,b.left),h=Math.min(a.bottom,b.bottom)-Math.max(a.top,b.top);return w>0&&h>0?w*h:0};
// 1. words partly over / under a photo (fully on a big photo = designed overlay, fine)
const imgs=[...document.querySelectorAll('img,video,picture>img')].filter(i=>shown(i)&&!inFrame(i)).map(i=>({i,r:i.getBoundingClientRect()})).filter(x=>x.r.width>=80&&x.r.height>=80);
const seenO=new Set();
// text on its own box (a card pulled over the photo's edge, a glass panel) is on that box, not on the photo: fine
const onBox=e=>{for(let p=e;p&&!p.hasAttribute('data-gs-section');p=p.parentElement){const c=getComputedStyle(p);const b=rgb(c.backgroundColor);if(b&&b[3]>0.85||c.backdropFilter&&c.backdropFilter!=='none')return true}return false};
const accordion=e=>!!e.closest('details,summary,[class*=faq],[class*=accordion],[class*=qa],[aria-expanded]');
const blockOf=e=>{while(e&&getComputedStyle(e).display==='inline')e=e.parentElement;return e};
for(const t of texts){if(onBox(t.e))continue;for(const m of imgs){const a=inter(t.r,m.r);if(!a)continue;const f=a/area(t.r);if(f>0.06&&f<0.94){const k=t.e;if(seenO.has(k))continue;seenO.add(k);
  out.overlap.push(sec(t.e)+": "+lab(t.e)+" runs "+(f<0.5?"onto":"half off")+" a photo")}}}
// 2. two different texts on top of each other
for(let i=0;i<texts.length&&out.overlap.length<14;i++)for(let j=i+1;j<texts.length;j++){const a=texts[i],b=texts[j];if(a.e===b.e||a.e.contains(b.e)||b.e.contains(a.e)||accordion(a.e)||accordion(b.e)||blockOf(a.e)===blockOf(b.e)||(a.e.closest('[data-gs-slot]')&&a.e.closest('[data-gs-slot]')===b.e.closest('[data-gs-slot]')))continue;
  const x=inter(a.r,b.r);if(x>0.25*Math.min(area(a.r),area(b.r))){const k=a.e;if(seenO.has(k))continue;seenO.add(k);out.overlap.push(sec(a.e)+": "+lab(a.e)+" sits on top of "+lab(b.e));break}}
// 3. cards with a big empty hole (sibling boxes of one kind, each with its own background / border / shadow)
const boxy=e=>{const c=getComputedStyle(e);const bg=rgb(c.backgroundColor);return (bg&&bg[3]>0.05)||parseFloat(c.borderTopWidth)+parseFloat(c.borderLeftWidth)>0||c.boxShadow!=='none'||c.backgroundImage!=='none'};
const seenP=new Set();
for(const s of document.querySelectorAll('[data-gs-section]')){if(/^(header|footer)$/.test(s.getAttribute('data-gs-section'))||!shown(s))continue;
 for(const p of s.querySelectorAll('*')){if(seenP.has(p))continue;const kids=[...p.children].filter(k=>shown(k));if(kids.length<2)continue;
  const key=k=>k.tagName+'.'+((typeof k.className==='string'&&k.className.trim().split(/\s+/)[0])||'');const groups={};
  for(const k of kids)(groups[key(k)]=groups[key(k)]||[]).push(k);
  const same=Object.values(groups).filter(g=>g.length>=2&&g.every(boxy)).flat();if(!same.length)continue;seenP.add(p);
  for(const c of same){const cr=c.getBoundingClientRect();if(cr.height<200||cr.width<140)continue;
   const ys=[];const w2=document.createTreeWalker(c,NodeFilter.SHOW_TEXT);let q;while((q=w2.nextNode())){if(!q.textContent.trim())continue;const pe=q.parentElement;if(!pe||!shown(pe))continue;const rg=document.createRange();rg.selectNodeContents(q);for(const r of rg.getClientRects())if(r.height>2)ys.push([r.top,r.bottom])}
   for(const m of c.querySelectorAll('img,svg,video,button,input,textarea,select,[class*=icon]')){if(!shown(m))continue;const r=m.getBoundingClientRect();if(r.height>2&&!m.parentElement.closest('svg'))ys.push([r.top,r.bottom])}
   if(!ys.length)continue;ys.sort((a,b)=>a[0]-b[0]);let gap=Math.max(0,ys[0][0]-cr.top),end=ys[0][1];
   for(const [a,b] of ys){if(a>end)gap=Math.max(gap,a-end);end=Math.max(end,b)}gap=Math.max(gap,cr.bottom-end);
   if(gap>Math.max(140,0.42*cr.height)){out.empty.push(sec(c)+": "+lab(c).slice(0,50)+" has "+Math.round(gap)+"px of empty space");break}}}}
// 4. buttons: words that don't stand out, a button that melts into the page, a button with no words
const btns=[...document.querySelectorAll('a,button,input[type=submit]')].filter(b=>{const cl=(typeof b.className==='string'?b.className:'')+' '+(b.getAttribute('role')||'');
  return /btn|button|cta|pill/i.test(cl)||b.tagName!=='A'}).filter(b=>shown(b)&&!b.closest('[aria-label*=menu i],.menu-toggle,[class*=burger],[class*=hamburger],[class*=close],[class*=arrow-only],[class*=carousel],[class*=slider],[class*=swiper],[class*=accordion],details,summary,form [type=checkbox]'));
for(const b of btns){const r=b.getBoundingClientRect();const c=getComputedStyle(b);const words=((b.innerText||b.value||'').replace(/[→←↗↘›‹»«\s+×-]/g,'')).trim();
  if(!words&&r.width>=64&&!b.getAttribute('aria-label')){out.wordless.push(sec(b)+": a "+Math.round(r.width)+"px button with no words");continue}
  if(!words)continue;const own=rgb(c.backgroundColor);const under=behind(b,false);const fill=behind(b,true);const txt=rgb(c.color);if(!txt||!fill)continue;
  const tr=ratio(mix(txt,fill),fill),big=parseFloat(c.fontSize)>=18.5||parseFloat(c.fontSize)>=14&&parseInt(c.fontWeight)>=700;
  if(tr<(big?3:4.5))out.faint.push(sec(b)+": "+lab(b)+" words "+tr.toFixed(1)+":1 on the button");
  if(own&&own[3]>0.1&&under&&parseFloat(c.borderTopWidth)<0.5&&c.boxShadow==='none'&&ratio(fill,under)<1.04&&parseFloat(c.paddingLeft)>=10)out.blend.push(sec(b)+": "+lab(b)+" button is the same colour as what's behind it");}
// 5. a photo cut down to a small part of itself (a wide band showing a cake photo's top: only the pan was left, 2026-11-09)
out.crop=[];for(const im of document.querySelectorAll('img')){if(!shown(im)||inFrame(im)||!im.naturalWidth)continue;const r=im.getBoundingClientRect();if(r.width<500||r.height<120)continue;
  const c=getComputedStyle(im);if(c.objectFit!=='cover')continue;const s=Math.max(r.width/im.naturalWidth,r.height/im.naturalHeight);
  const vis=(r.width*r.height)/(im.naturalWidth*im.naturalHeight*s*s);if(vis<(r.width/r.height>=2?0.65:0.5))out.crop.push(sec(im)+": "+(im.getAttribute('data-gs-img')||'photo')+" '"+(im.alt||'').slice(0,40)+"' shows only "+Math.round(vis*100)+"% of the photo")}
for(const k in out)out[k]=[...new Set(out[k])].slice(0,12);return JSON.stringify(out)})()"""


def looks(site):
    """Geometry + colour checks at desktop and phone width → {"empty_cards", "overlaps", "faint_buttons"} (lists)."""
    import gsshuffle
    res = {"empty_cards": [], "overlaps": [], "faint_buttons": [], "cropped_photos": []}
    for w in (1440, 390):
        try: r = gsshuffle.render(Path(site) / "index.html", LOOK_JS, w)   # normal window height: 100vh sections keep their real size or {}
        except Exception as e:
            res.setdefault("errors", []).append("%dpx: %s" % (w, str(e)[:80])); continue
        res["empty_cards"] += ["%dpx: %s" % (w, x) for x in r.get("empty") or []]
        res["overlaps"] += ["%dpx: %s" % (w, x) for x in r.get("overlap") or []]
        res["cropped_photos"] += ["%dpx: %s" % (w, x) for x in r.get("crop") or []]
        res["faint_buttons"] += ["%dpx: %s" % (w, x) for x in (r.get("faint") or []) + (r.get("blend") or []) + (r.get("wordless") or [])]
    # the same fault at both widths: say it once (desktop wording kept)
    for k in res:
        seen, keep = set(), []
        for x in res[k]:
            core = x.split(": ", 1)[-1]
            if core in seen: continue
            seen.add(core); keep.append(x)
        res[k] = keep[:12]
    return res


THEME_JS = r"""(()=>{const vars=new Set(__VARS__);      // from theme.css (file:// pages can't read their own stylesheets' rules)
 const probe=document.createElement('i');document.body.appendChild(probe);const col=new Set(),fonts=new Set();
 const rgb=c=>{const m=/rgba?\(([^)]+)\)/.exec(c);if(!m)return null;const p=m[1].split(/[ ,\/]+/).filter(Boolean).map(Number);return p.length>=3?[p[0],p[1],p[2],p.length>3?p[3]:1]:null};
 for(const v of vars){probe.style.color='';probe.style.color='var('+v+')';const c=rgb(getComputedStyle(probe).color);if(c&&probe.style.color)col.add(c.slice(0,3).join(','));
   probe.style.fontFamily='';probe.style.fontFamily='var('+v+')';if(/font/.test(v)){const f=getComputedStyle(probe).fontFamily.split(',')[0].replace(/["']/g,'').trim();if(f)fonts.add(f.toLowerCase())}}
 probe.remove();const pal=[...col].map(s=>s.split(',').map(Number));
 const near=c=>pal.some(p=>Math.abs(p[0]-c[0])+Math.abs(p[1]-c[1])+Math.abs(p[2]-c[2])<=12);
 const out={colours:[],fonts:[]};const seen=new Set();
 for(const e of document.querySelectorAll('[data-gs-section] *')){if(e.closest('svg,[hidden],script,style'))continue;
  const own=[...e.childNodes].some(n=>n.nodeType===3&&/[A-Za-z]/.test(n.textContent));const r=e.getBoundingClientRect();if(!r.width||!r.height)continue;
  const s=getComputedStyle(e);if(s.visibility==='hidden'||s.display==='none'||parseFloat(s.opacity)<0.2)continue;
  const sec=e.closest('[data-gs-section]').getAttribute('data-gs-section');
  if(own){const c=rgb(s.color);if(c&&c[3]>=0.98&&!near(c)){const k=sec+c.join();if(!seen.has(k)){seen.add(k);out.colours.push(sec+": words in rgb("+c.slice(0,3).join(',')+")")}}
   const f=s.fontFamily.split(',')[0].replace(/["']/g,'').trim().toLowerCase();if(fonts.size&&!fonts.has(f)){const k=sec+f;if(!seen.has(k)){seen.add(k);out.fonts.push(sec+": words in the font '"+f+"'")}}}
  const b=rgb(s.backgroundColor);if(b&&b[3]>=0.98&&!near(b)&&r.width*r.height>20000){const k=sec+'bg'+b.join();if(!seen.has(k)){seen.add(k);out.colours.push(sec+": a background in rgb("+b.slice(0,3).join(',')+")")}}}
 out.colours=out.colours.slice(0,12);out.fonts=out.fonts.slice(0,8);out.n=pal.length;return JSON.stringify(out)})()"""


def theme_only(site):
    """Editor-ready colours and fonts (2026-11-09: "every single element … editable by our editor … colours, typography
    must match"): visible words and big backgrounds whose colour or font is not one of theme.css's --gs-… values can't be
    changed from the Style panel. → {"off_theme_colours": [...], "off_theme_fonts": [...]}."""
    import gsshuffle
    try:
        import gstheme
        names = [k for k in gstheme.read_theme(site)["vars"]]
    except Exception: names = []
    if not names: return {"off_theme_colours": [], "off_theme_fonts": []}
    try: r = gsshuffle.render(Path(site) / "index.html", THEME_JS.replace("__VARS__", json.dumps(names)), 1440) or {}
    except Exception as e: return {"off_theme_colours": [], "off_theme_fonts": [], "errors": [str(e)[:80]]}
    if not r.get("n"): return {"off_theme_colours": [], "off_theme_fonts": []}        # no theme.css: other checks say so
    return {"off_theme_colours": r.get("colours") or [], "off_theme_fonts": r.get("fonts") or []}


HEAD_JS = r"""(()=>{const o=[];for(const h of document.querySelectorAll('h1,h2,h3')){const b=h.getBoundingClientRect();if(b.width<2||b.height<2)continue;
  const c=getComputedStyle(h);if(c.visibility==='hidden'||+c.opacity===0||h.closest('[hidden],[aria-hidden="true"]'))continue;const fs=parseFloat(c.fontSize);
  if(h.tagName==='H3'&&fs<28)continue;                       // small card titles are not headlines
  const rg=document.createRange();rg.selectNodeContents(h);const rows=[];
  // rows of real text boxes (2026-11-17 florist: 'Bloom' + '& Stem' spread across one row in a flex heading counted as 4 lines)
  for(const r of rg.getClientRects()){if(r.width<=1||r.height<=fs*0.5)continue;if(!rows.some(q=>Math.min(q.b,r.bottom)-Math.max(q.t,r.top)>0.5*Math.min(q.b-q.t,r.height)))rows.push({t:r.top,b:r.bottom})}
  const lines=rows.length||Math.round(b.height/((parseFloat(c.lineHeight)||fs*1.2)));
  const sec=h.closest('[data-gs-section]');const col=(h.parentElement||h).getBoundingClientRect().width;
  o.push([h.tagName,lines,Math.round(fs),h.textContent.trim().replace(/\s+/g,' '),sec?sec.getAttribute('data-gs-section'):'',Math.round(col)])}
return JSON.stringify(o)})()"""
MAX_LINES = 3


def long_headings(site, pages=None, said=None):
    """Headings that run past 3 lines on desktop, tablet or phone (2026-11-12: "make our headlines little shorter so
    that it never makes 4 lines in a heading"). → ["index.html · hero: 'Sports injuries, …' is 4 lines at 1440px: …"].
    The customer's own words are never rewritten: those come back as a note to tell them, not a fix."""
    import gsshuffle
    site = Path(site); said_n = _norm(_said(said)); out, seen = [], set()
    pages = [site / p for p in pages] if pages else sorted(p for p in site.glob("*.html") if not p.name.startswith("_"))
    for pg in pages:
        try:
            if "data-gs-stub" in pg.read_text(errors="ignore"): continue
        except Exception: continue
        for w in (1440, 900, 390):
            try: hs = gsshuffle.render(pg, HEAD_JS, width=w, tall=True) or []
            except Exception: continue
            for tag, lines, fs, text, sec, col in hs:
                if lines <= MAX_LINES or (pg.name, text) in seen: continue
                seen.add((pg.name, text)); words = len(text.split())
                own = len(_norm(text)) > 12 and _norm(text) in said_n
                if own: how = "the customer wrote these exact words: keep them, and tell them in one line that this heading is long on %dpx screens" % w
                elif words <= 5: how = "the words are already short: its column is too narrow (%dpx), give the heading a wider column in gs-style.css" % col
                else: how = "rewrite it in about %d words (same meaning), never a smaller font" % max(3, round(words * MAX_LINES / lines * 0.8))
                out.append("%s · %s: %s '%s' is %d lines at %dpx (max %d): %s" % (pg.name, sec, tag.lower(), text[:80], lines, w, MAX_LINES, how))
    return out


FIT_JS = r"""(()=>{const o=[];let k=0;for(const h of document.querySelectorAll('[data-gs-section] h1,[data-gs-section] h2')){const b=h.getBoundingClientRect();
  if(b.width<2||b.height<2)continue;const c=getComputedStyle(h);const fs=parseFloat(c.fontSize);const words=h.textContent.trim().split(/\s+/).length;
  const rg=document.createRange();rg.selectNodeContents(h);const rows=[];
  // rows of real text boxes (2026-11-17 florist: 'Bloom' + '& Stem' spread across one row in a flex heading counted as 4 lines)
  for(const r of rg.getClientRects()){if(r.width<=1||r.height<=fs*0.5)continue;if(!rows.some(q=>Math.min(q.b,r.bottom)-Math.max(q.t,r.top)>0.5*Math.min(q.b-q.t,r.height)))rows.push({t:r.top,b:r.bottom})}
  const lines=rows.length||Math.round(b.height/((parseFloat(c.lineHeight)||fs*1.2)));
  const sec=h.closest('[data-gs-section]').getAttribute('data-gs-section');const same=[...h.closest('[data-gs-section]').querySelectorAll(h.tagName)].indexOf(h)+1;
  if(lines>3&&words<=5)o.push([sec,h.tagName.toLowerCase(),same,Math.round(fs),lines,h.getAttribute('data-gs-id')||''])}return JSON.stringify(o)})()"""
FIT_BANDS = {1440: "(min-width: 901px)", 900: "(min-width: 601px) and (max-width: 900px)", 390: "(max-width: 600px)"}


def fit_short_headings(site, page="index.html", fixed=None):
    """A heading of a few words that still runs past 3 lines is simply set too big for its column (2026-11-17 florist hero:
    'Bloom & Stem' on 4 lines). Rewording can't help, so code sets a smaller size for that width band (free, no AI).
    Long headings keep their size: those are reworded by the AI as before."""
    import gsshuffle
    site = Path(site); css = site / "site.css"; rules = {}
    if not css.exists(): return 0
    for _round in range(3):
        t = css.read_text(errors="ignore")
        base = re.sub(r"\n*/\* gs heading fit \(gspagecheck\) \*/\n.*?/\* end heading fit \*/\n?", "\n", t, flags=re.S)
        if rules:
            block = "\n/* gs heading fit (gspagecheck) */\n" + "".join(
                "@media %s{%s{font-size:%dpx!important}}\n" % (FIT_BANDS[w], sel, px) for (w, sel), px in sorted(rules.items())) + "/* end heading fit */\n"
            css.write_text(base.rstrip() + "\n" + block)
        found = False
        for w in (1440, 900, 390):
            try: hs = gsshuffle.render(site / page, FIT_JS, width=w, tall=True) or []
            except Exception: continue
            for sec, tag, nth, fs, lines, gid in hs:
                if gid and '"' not in gid: sel = '%s[data-gs-id="%s"]' % (tag, gid)
                elif nth == 1: sel = '[data-gs-section="%s"] %s' % (sec.replace('"', ''), tag)
                else: continue
                rules[(w, sel)] = max(20, int(fs * 3 / lines * 0.95)); found = True
        if not found: break
    if rules and fixed is not None: fixed.append("%d short heading(s) sized to fit in 3 lines" % len({s for _, s in rules}))
    return len(rules)


def check(site, said=None):
    """Everything above that the AI must fix (nothing changed on the page)."""
    out = {"price_spots": price_spots(site), "made_up_reviews": made_up_reviews(site, said), "template_photos": template_photos(site)}
    out.update(looks(site))
    out.update({k: v for k, v in theme_only(site).items() if k != "errors"})
    try: out["long_headings"] = long_headings(site, ["index.html"], said)
    except Exception: out["long_headings"] = []
    return out


# ---------- layout measures (2026-11-17, used by gsrefs.py for now: "Content wrapper should be same. We already have a Size token system";
# test round 2: photos cropped 3x taller than wide, a sign-up form wiped by the shared CTA part, a name running into text)
LAYOUT_JS = r"""(()=>{const W=innerWidth,out={width:[],tall:[],forms:[],info:{}};
 const css=getComputedStyle(document.documentElement);const num=v=>parseFloat(v)||0;
 let pw,side;pw=num(css.getPropertyValue('__PW__'));side=num(css.getPropertyValue('__SIDE__'));
 if(side&&side<16&&W>900)out.width.push('page: the "Side space" size style is '+side+'px — content touches the page edges; use 24–64px');
 const want=Math.min(pw||1240,W-2*(side||24));const wl=(W-want)/2;out.info={page_width:pw,side:side,content:Math.round(want)};
 const secs=[...document.querySelectorAll('[data-gs-section]')].filter(s=>!s.parentElement.closest('[data-gs-section]')&&s.getBoundingClientRect().height>40);
 for(const s of secs){const name=s.getAttribute('data-gs-section');if(/^(header|footer|nav)/i.test(name)&&!/footer/i.test(name))continue;
  let L=1e9,R=-1e9,n=0;
  for(const e of s.querySelectorAll('h1,h2,h3,h4,p,li,a,button,img,picture,video,form,input,table,svg,figure,[class*=card]')){
   if(e.closest('svg')&&e.tagName!=='svg')continue;const r=e.getBoundingClientRect();if(r.width<2||r.height<2)continue;
   const st=getComputedStyle(e);if(st.visibility==='hidden'||st.display==='none'||st.position==='fixed')continue;
   if(r.width>=W*0.97)continue;                 // full-bleed photo or band: not the content
   if(/^(IMG|PICTURE|VIDEO|FIGURE)$/.test(e.tagName)&&(r.left<=2||r.right>=W-2))continue;   // a photo bled to the page edge on purpose
   if(e.closest('[data-gs-block=ticker],marquee,[class*=marquee],[class*=ticker]'))continue;
   L=Math.min(L,r.left);R=Math.max(R,r.right);n++}
  if(n<2)continue;const w=R-L;
  if(w>want+48)out.width.push(name+': content is '+Math.round(w)+'px wide, wider than the page width '+Math.round(want)+'px');
  else if(w>=want*0.7&&(Math.abs(L-wl)>48||Math.abs(R-(W-wl))>48))out.width.push(name+': content runs '+Math.round(L)+'–'+Math.round(R)+'px, the page width puts it at '+Math.round(wl)+'–'+Math.round(W-wl)+'px');}
 for(const e of document.querySelectorAll('[data-gs-section] img,[data-gs-section] picture,[data-gs-section] video')){
  if(e.tagName==='IMG'&&e.closest('picture'))continue;const r=e.getBoundingClientRect();if(r.width<60)continue;
  const sec=e.closest('[data-gs-section]').getAttribute('data-gs-section');
  if(r.height>Math.max(560,1.55*r.width)&&r.height>620){(out.tallids=out.tallids||[]).push(e.tagName==='IMG'?(e.getAttribute('data-gs-id')?'#'+e.getAttribute('data-gs-id'):(e.getAttribute('src')||'')):'');out.tall.push(sec+': a photo '+Math.round(r.width)+'×'+Math.round(r.height)+'px (much taller than wide)')}
  else if(r.height>1150&&r.width<W*0.97)out.tall.push(sec+': a photo '+Math.round(r.height)+'px tall, taller than the screen');}
 const ask=/\b(sign ?up|subscribe|newsletter|join (?:the|our) list|enquir(?:y|e)|send (?:us )?a message|request a quote|stay in the)/i;
 for(const s of secs){if(/^(header|footer|nav)/i.test(s.getAttribute('data-gs-section')))continue;const t=s.innerText||'';if(ask.test(t)&&!s.querySelector('form,input,textarea,[data-gs-block=form]')&&!s.querySelector('a[href^="mailto:"],a[href*="#contact"]'))
   out.forms.push(s.getAttribute('data-gs-section')+': it asks people to sign up / get in touch but has no form');}
 out.spill=[];for(const h of document.querySelectorAll('[data-gs-section] h1,[data-gs-section] h2,[data-gs-section] h3,[data-gs-section] p')){
  const rr=h.getBoundingClientRect();if(!rr.width)continue;const rg=document.createRange();rg.selectNodeContents(h);const tr=rg.getBoundingClientRect();
  if(tr.right>rr.right+6||tr.left<rr.left-6){const sec=h.closest('[data-gs-section]').getAttribute('data-gs-section');
   out.spill.push(sec+': the words "'+(h.innerText||'').replace(/\s+/g,' ').trim().slice(0,40)+'" run '+Math.round(Math.max(tr.right-rr.right,rr.left-tr.left))+'px outside their box (they can cover the text beside them) — shorter words per line or a wider column; keep the heading size')}}
 // squeezed or covered text (physio "Visit us": a photo laid over the text column left "Eas / to / fin")
 out.squeeze=[];const pics=[...document.querySelectorAll('[data-gs-section] img,[data-gs-section] picture,[data-gs-section] video')].map(e=>e.getBoundingClientRect()).filter(r=>r.width>80&&r.height>80);
 for(const h of document.querySelectorAll('[data-gs-section] h1,[data-gs-section] h2,[data-gs-section] h3,[data-gs-section] p')){
  if([...h.children].some(c=>!/^inline/.test(getComputedStyle(c).display)))continue;
  const t=(h.innerText||'').replace(/\s+/g,' ').trim();if(t.length<10)continue;const r=h.getBoundingClientRect();const cs=getComputedStyle(h);
  if(cs.display==='none'||cs.visibility==='hidden'||h.closest('[hidden],details:not([open]) > :not(summary)'))continue;if(!r.height&&!r.width)continue;
  const sec=h.closest('[data-gs-section]').getAttribute('data-gs-section');
  const lh=parseFloat(cs.lineHeight)||parseFloat(cs.fontSize)*1.3,lines=Math.max(1,Math.round(r.height/lh)),cpl=t.length/lines;
  if(r.width<40||(lines>=3&&cpl<9&&r.width<200)){out.squeeze.push(sec+': the text "'+t.slice(0,30)+'" is squeezed into '+Math.round(r.width)+'px — give its column real width (nothing may lie over it)');continue}
  const cx=r.left+r.width/2,cy=r.top+Math.min(r.height/2,30);
  for(const q of pics){if(cx>q.left+4&&cx<q.right-4&&cy>q.top+4&&cy<q.bottom-4){const top=document.elementFromPoint(cx,cy-scrollY);
    if(top&&top.closest&&!h.contains(top)&&top.closest('img,picture,video')){out.squeeze.push(sec+': a photo covers the text "'+t.slice(0,30)+'" — move the photo beside or behind it with a scrim, never over it');break}}}}
 out.squeeze=[...new Set(out.squeeze)].slice(0,8);
 // illustrations show, they don't tell (2026-11-17: "Always less text and more visual representation on illustrations")
 out.wordy=[];for(const il of document.querySelectorAll('[data-gs-section] .il,[data-gs-section] .mk,[data-gs-section] [data-gs-art]')){
  if(il.parentElement.closest('.il,.mk,[data-gs-art]'))continue;const n=(il.innerText||'').split(/\s+/).filter(w=>/[A-Za-z]{2,}/.test(w)).length;
  if(n>20)out.wordy.push(il.closest('[data-gs-section]').getAttribute('data-gs-section')+': an illustration carries '+n+' words — show the idea with shapes, bars, icons and colour; keep ~8 short labels');}
 out.wordy=out.wordy.slice(0,6);
 out.spill=out.spill.slice(0,8);out.tall=[...new Set(out.tall)].slice(0,10);return JSON.stringify(out)})()"""


def _size_var(site, *names):
    import gstheme
    sz = (gstheme.read_theme(site).get("sizes") or {}).get("sizes") or {}
    for k, d in sz.items():
        if str(d.get("name", "")).lower() in names: return k
    return ""


def layout_measures(site, page="index.html", fix=False, fixed=None):
    """Measured at desktop (1440) and phone (390): one content width for every section (the "Page width" size style),
    no photo far taller than wide, every "sign up / get in touch" section has its form, and the shared parts keep the forms
    the page shows; plus the builder's own overlap / empty-card / cropped-photo checks. → list of lines to fix ([] = ok)."""
    import gsshuffle
    site = Path(site); out = []; fixed = fixed if fixed is not None else []; allids = set()
    pw, side = _size_var(site, "page width", "content width", "container"), _size_var(site, "side space", "gutter", "page side space")
    if not pw: out.append("sizes: there is no \"Page width\" size style — make one (gsrefs.py styles … \"sizes\": {\"Page width\": \"…px\"}) and wrap every section's content in it")
    for w in (1440, 390):
        js = LAYOUT_JS.replace("__PW__", pw or "--gs-none").replace("__SIDE__", side or "--gs-none")
        try: r = gsshuffle.render(site / page, js, w, tall=True) or {}
        except Exception as e: out.append("(%dpx: the page could not be measured: %s)" % (w, str(e)[:80])); continue
        if fix and r.get("tallids"):          # free fix in code (written once, after both widths)
            allids.update(x for x in r["tallids"] if x and '"' not in x); r["tall"] = []
        if True:
            out += ["%dpx width: %s" % (w, x) for x in r.get("width") or [] if w == 1440]
            out += ["%dpx photo: %s — give it a fixed shape (aspect-ratio 4/5, 3/4, 1/1 or 16/9 with object-fit: cover), never stretched to the column" % (w, x) for x in r.get("tall") or []]
            out += ["%dpx text: %s" % (w, x) for x in r.get("spill") or []]
            out += ["%dpx text: %s" % (w, x) for x in r.get("squeeze") or []]
            out += ["illustration: %s" % x for x in r.get("wordy") or [] if w == 1440]
            out += ["form: %s — add the builder's form block there" % x for x in r.get("forms") or [] if w == 1440]
    if allids:                                # a fixed 4:5 shape instead of stretching to the column (no AI step)
        css = site / "site.css"
        try:
            t = css.read_text() if css.exists() else ""
            old = set(re.findall(r'^(\[data-gs-id="[^"]+"\]|img\[src="[^"]+"\])\{aspect-ratio:4/5', t, re.M))
            sel = {('[data-gs-id="%s"]' % i[1:]) if i.startswith("#") else ('img[src="%s"]' % i) for i in allids} | old
            t = re.sub(r"\n*/\* gs photo shapes \(gspagecheck\) \*/\n(?:(?:\[data-gs-id=|img\[src=)[^\n]*\n?)*", "\n", t)
            css.write_text(t.rstrip() + "\n\n/* gs photo shapes (gspagecheck) */\n" + "\n".join(
                "%s{aspect-ratio:4/5;height:auto!important;max-height:none;object-fit:cover;align-self:start}" % x for x in sorted(sel)) + "\n")
            fixed.append("%d photo(s) given a 4:5 shape" % len(allids))
        except Exception: pass
    # a form shown on the page inside a shared part must live in the part file, or the next parts build wipes it
    try:
        from bs4 import BeautifulSoup
        soup = BeautifulSoup((site / page).read_text(errors="ignore"), "html.parser")
        for sec in soup.select("[data-gs-part]"):
            part = sec.get("data-gs-part"); f = site / "parts" / ("%s.html" % part)
            if sec.find(["form", "input", "textarea"]) and f.exists() and "<form" not in f.read_text(errors="ignore") and "<input" not in f.read_text(errors="ignore"):
                out.append("form: the shared %s part on the page has a form but parts/%s.html doesn't — put the form in parts/%s.html too, or the next build removes it" % (part, part, part))
    except Exception: pass
    return out


if __name__ == "__main__":
    a = sys.argv[1:]
    if len(a) >= 1:
        print(json.dumps(check(a[0], a[1] if len(a) > 1 else None), ensure_ascii=False, indent=1))
    else: sys.exit(__doc__)
