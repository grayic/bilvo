#!/usr/bin/env python3
"""Bilvo built-in features: one list (features.json), used by every AI that builds on Bilvo (2026-11-14: "AIs keep
hand-coding things the builder already has").

From features.json this makes
  · the builder AI's "Ready blocks first" part of its rule book (a one-line-per-feature list; a feature's full steps come in
    only when the request mentions it — wsd.block_rules),
  · the guide version note: the AI is told only "guide vN"; what changed since the version it last saw comes as a few
    changelog lines, never the whole guide again (2026-11-14: "If that matches with AI's memory version, then it will
    skip. Otherwise, it will only read the latest changelog"),
  · the full how-to of one feature on demand (builder AI: `gsfeatures.py guide <id>`; MCP: element_get ref "guide:<id>"),
  · the reinvented-feature checker: hand-made versions of built-in features (a Monthly/Yearly switch made of show/hide clicks,
    an own tab script, a slider library…) → "use the built-in <feature>" (gssite.check for the builder AI, the MCP's
    element_edit note for outside AIs).

  python3 gsfeatures.py index [builder|mcp]          the short list
  python3 gsfeatures.py since <version> [builder|mcp] what changed after that version (empty when up to date)
  python3 gsfeatures.py guide <id> [builder|mcp]     one feature's full how-to
  python3 gsfeatures.py check <site> [page…]         hand-made built-in features (JSON)
  python3 gsfeatures.py fx <site> <page> '<css selector>' '<fx json>'   the builder's own Effects on one element
"""
import hashlib, json, re, sys
from pathlib import Path

HERE = Path(__file__).resolve().parent
_REG = None


def reg():
    global _REG
    if _REG is None: _REG = json.loads((HERE / "features.json").read_text())
    return _REG


def version(): return int(reg()["version"])


def feats(): return reg()["features"]


def addon_feats():
    """what each add-on present brings (gsaddons; none in the open core, and none in the gateway's copy). Kept out of the core
    list (its size, versions and changelog belong to the core); the builder AI's book adds one line per add-on feature."""
    try:
        import gsaddons
        return [f for f in gsaddons.features() if not any(x["id"] == f["id"] for x in reg()["features"])]
    except Exception: return []


def feat(fid): return next((f for f in feats() if f["id"] == fid), None)


def fingerprint():
    """What the AIs are told (everything but the version and changelog): tests/test_gsfeatures.py checks a change bumps the version."""
    told = feats() if not reg().get("rules") else {"features": feats(), "rules": reg()["rules"]}       # (the rules since v5)
    return hashlib.sha256(json.dumps(told, sort_keys=True, ensure_ascii=False).encode()).hexdigest()[:16]


def rules(aud="builder"):
    """How every AI builds on Bilvo (2026-11-15: "make sure AI don't do hard coded things … they must use builder's
    option panel"): a few lines after the features list, the same for the builder AI and the MCP (each in its own words)."""
    rs = reg().get("rules") or []
    return "".join("- " + (r.get("short_builder") or r["builder"] if aud == "builder" else r.get("short_mcp") or r["mcp"]) + "\n" for r in rs)


# ---------------------------------------------------------------- what the AIs read
def index(aud="builder"):
    """The short list: one line per feature. ~1.5 KB; it is the only part every request carries."""
    head = ("## Ready blocks first: Bilvo's built-in features (guide v%d)\n"
            "Before you build any of these, use Bilvo's own feature, so the owner can edit it in the builder. Never hand-build one "
            "(no show/hide clicks, own scripts or libraries for them). Full steps of one: " % version())
    head += ("`python3 /opt/gsws/gsfeatures.py guide <id>`.\n" if aud == "builder" else "element_get {page: any, ref: \"guide:<id>\"}.\n")
    return head + "\n".join("- %s → `%s`" % (f["need"], f["id"]) for f in feats()) + "\n" + rules(aud)


def since(v, aud="builder"):
    """Only what changed after version v (the AI already knows the rest): changelog lines + the changed features' how-to."""
    try: v = int(v)
    except Exception: v = 0
    new = [c for c in reg()["changelog"] if int(c["v"]) > v]
    if not new: return ""
    out = ["Bilvo features guide: v%d → v%d. What's new:" % (v, version())]
    for c in new:
        out.append("- v%d (%s): %s" % (c["v"], c.get("date", ""), c["text"]))
        for rid in c.get("rules") or []:
            r = next((x for x in reg().get("rules") or [] if x["id"] == rid), None)
            if r: out.append("  · Rule: " + (r["builder"] if aud == "builder" else r["mcp"]))
        for fid in c.get("ids") or []:
            f = feat(fid)
            if f: out.append("  · %s: %s" % (f["name"], f["builder"] if aud == "builder" else f["mcp"]))
    return "\n".join(out) + "\n"


def _doc_part(fname, head):
    try: body = (HERE / fname).read_text()
    except Exception:
        try: body = (HERE / "AGENTS.md").read_text()
        except Exception: return ""
    return next((x for x in re.split(r"(?m)^(?=## )", body) if x.startswith(head)), "").rstrip()


def guide(fid, aud="builder"):
    f = feat(fid)
    r = next((x for x in reg().get("rules") or [] if x["id"] == fid), None)
    if not f and r: return "# Build with the builder's own settings (Bilvo features guide v%d)\n%s\n" % (version(), r["builder"] if aud == "builder" else r["mcp"])
    if not f:
        return "No feature %r. Features: %s" % (fid, ", ".join(x["id"] for x in feats()))
    out = ["# %s (Bilvo features guide v%d)" % (f["name"], version()), "Use it for: " + f["need"],
           "How: " + (f["builder"] if aud == "builder" else f["mcp"])]
    if f.get("signs"): out.append("Never hand-build it — these are the signs of a hand-made one: " + "; ".join(f["signs"]) + ".")
    if aud == "builder" and f.get("doc"):
        part = _doc_part(*f["doc"])
        if part: out += ["", part]
    return "\n".join(out) + "\n"


def mcp_note():
    """One line for the MCP's page reads: the version, so an outside AI knows whether its memory is up to date."""
    return ("Bilvo features guide v%d: built-in %s. Never hand-build these. Style with op style (shown in the Design panel), "
            "never style=\"\" in HTML. Full how-to: element_get ref \"guide:<id>\"; "
            "what changed since the version you know: ref \"guide:since:<that version>\"." % (version(), ", ".join(f["id"] for f in feats())))


def book_part(words, seen=None):
    """The builder AI's book: the short list, the changelog since the version this site's AI last saw, and the full steps of
    the features the request mentions."""
    out = index("builder"); told = set()
    ad = addon_feats()
    if ad: out += "Add-ons on this account: " + "; ".join("%s → %s" % (f["need"], f.get("builder", "")) for f in ad) + "\n"
    if seen is not None and int(seen) < version():
        out += "\n" + since(seen, "builder")
        told = {i for c in reg()["changelog"] if int(c["v"]) > int(seen) for i in c.get("ids") or []}
    txt = words or ""
    for f in feats():
        if f["id"] in told or not f.get("doc") or not re.search(r"(?i)\b(?:" + f["words"] + r")\b", txt): continue
        part = _doc_part(*f["doc"])
        if part and part not in out: out += "\n" + part + "\n"
    return out


# ---------------------------------------------------------------- the reinvented-feature checker
PRICE_RX = re.compile(r"(?i)\b(monthly|yearly|annual(ly)?|per (month|year)|billed|/\s?(mo|yr|month|year)|mensual(es)?|anual(es)?|mensuel(le)?s?|annuel(le)?s?|"
                      r"monatlich|j[äa]hrlich|mensile|annuale|maandelijks|jaarlijks|mensal|anualmente|månadsvis|årlig)\b|[$€£¥₹]\s?\d|\d\s?(€|£|kr|zł)")
LIB_RX = {      # src / href of a library (the page's own words never count)
    "slider": re.compile(r"(?i)(swiper|slick|splide|glide(js)?|owl[.-]?carousel|flickity|keen-slider|tiny-slider)[\w.-]*\.(js|css)|/(swiper|slick-carousel|@splidejs|@glidejs|flickity)\b"),
    "effects": re.compile(r"(?i)\b(aos|gsap|scrollreveal|wow|anime|scrollmagic|locomotive-scroll)([.-][\w.]*)?\.(js|css)\b|/(aos|gsap|scrollreveal|animejs)@"),
    "cookies": re.compile(r"(?i)(cookiebot|onetrust|cookieyes|cookie-script|termly|iubenda|cookieconsent)"),
    "form": re.compile(r"(?i)(formspree\.io|typeform\.com|forms\.gle|docs\.google\.com/forms|list-manage\.com|getform\.io|usebasin\.com|jotform|tally\.so)"),
}
LIB_CALL = {    # the same libraries started in the page's own code
    "slider": re.compile(r"new (Swiper|Splide|Glide|Flickity|KeenSlider)\(|\.slick\(|owlCarousel\("),
    "effects": re.compile(r"AOS\.init|\bgsap\.(to|from|timeline)|ScrollReveal\(|new WOW\(|ScrollTrigger"),
}
TRACK_RX = re.compile(r"(?i)(googletagmanager\.com|gtag\(|fbq\(|hotjar|clarity\.ms|plausible\.io)")
LANG_DIRS = {"fr", "de", "es", "it", "pt", "nl", "ar", "ja", "zh", "ru", "pl", "tr", "sv", "da", "fi", "no", "ko", "hi", "bn", "he", "uk", "cs", "el", "ro", "hu"}
BUILTIN_SCOPE = "[data-gs-faq],[data-gs-slider],[data-gs-ticker],[data-gs-block],[data-gs-video],[data-gs-booking],[data-gs-pop],[data-gs-tabs],[data-gs-switch],form[data-gs-form]"


def _rules(el):
    out = []
    for r in (el.get("data-gs-on") or "").split(","):
        p = r.split()
        if len(p) >= 2: out.append((p[0], p[1], p[2] if len(p) > 2 else "self"))
    return out


def _txt(el, n=80): return re.sub(r"\s+", " ", el.get_text(" ", strip=True))[:n] if el is not None else ""


def _name(el):
    sec = el.find_parent(attrs={"data-gs-section": True}) or el.find_parent("section")
    if sec is None: return "page"
    return sec.get("data-gs-section") or sec.get("data-gs-name") or sec.get("id") or "page"


def _where(sec): return "a section" if sec == "page" else "the \"%s\" section" % sec


def _own_script(sc):
    i = (sc.get("id") or "") + " " + (sc.get("src") or "")
    return not (re.search(r"(^|[\s/])gs-|gs-ui\.js|gs-motion\.js|data-gs", i) or sc.has_attr("data-gs-ui") or sc.has_attr("data-gs-menu") or sc.get("type") in ("application/ld+json", "application/json"))


def code_checks(codes, srcs, add, has_tabs=False, custom=False):
    """Own code (page scripts, click code, .js files, Site settings custom code) that rebuilds a built-in feature."""
    code = " ".join(codes)
    for c in codes:
        if re.search(r"(?i)monthly|yearly|annual|data-(plan|period|billing)", c) and re.search(r"classList|\.hidden|style\.display|textContent|innerHTML|innerText", c):
            add("switch", "must", "script", "own code switches Monthly / Yearly prices. Use the built-in price switch (and delete that code). How: guide `switch`."); break
    for c in codes:
        if re.search(r"""(?i)role=["']?tab|\.tab-?(pane|panel|content|btn|button|link)|data-tab\b|\btabpanel\b""", c) and re.search(r"classList|\.hidden|style\.display|aria-selected", c):
            if has_tabs and not custom:                   # the builder can still show and edit each tab
                add("tabs", "should", "script", "an own tab script (the tabs themselves are editable). The built-in tabs need no script of your own. How: guide `tabs`."); break
            add("tabs", "must", "script", "an own tab script. Use the built-in tabs (and delete the script). How: guide `tabs`."); break
    if LIB_RX["slider"].search(srcs + " " + (code if custom else "")) or LIB_CALL["slider"].search(code):
        add("slider", "must", "lib", "a slider library. Use the built-in slider. How: guide `slider`.")
    if LIB_RX["effects"].search(srcs + " " + (code if custom else "")) or LIB_CALL["effects"].search(code):
        add("effects", "must", "lib", "an animation library (AOS / GSAP / ScrollReveal…). Use the builder's own Effects instead and remove the library. How: guide `effects`.")
    if LIB_RX["cookies"].search(srcs + " " + code):
        add("cookies", "must", "lib", "a third-party cookie banner script. Use the built-in cookie banner (site setting). How: guide `cookies`.")
    if not custom and TRACK_RX.search(srcs + " " + code):     # custom code is the right place for tracking code
        add("cookies", "must", "track", "tracking code written into the page. Add it once as consent-waiting custom code instead and remove it from the page. How: guide `cookies`.")


# a design value typed into style="" (layout helpers the builder itself writes — display, position, flex, transforms of blocks — stay out)
STYLE_RX = re.compile(r"(?i)(?:^|;)\s*((?:max-|min-)?(?:width|height)|padding(?:-[a-z]+)?|margin(?:-[a-z]+)?|gap|row-gap|column-gap|color|background(?:-color|-image)?|"
                      r"border(?:-[a-z-]+)?|box-shadow|text-shadow|font-(?:size|weight|family)|line-height|letter-spacing|opacity)\s*:\s*([^;]+)")
STYLE_KIND = [("box-shadow|text-shadow", "shadow"), ("border-radius|border-[a-z-]*radius", "corners"), ("border", "border"),
              ("color|background", "colour"), ("font-|line-height|letter-spacing", "type"), ("padding|margin|gap", "spacing"),
              ("width|height", "size"), ("opacity", "opacity")]


def check_html(html, page="index.html", site=None):
    """[{id, level must|should, key, msg}] for one page's HTML."""
    from bs4 import BeautifulSoup
    s = BeautifulSoup(html or "", "html.parser"); out = []
    def add(fid, level, key, msg): out.append({"id": fid, "level": level, "key": "%s|%s|%s" % (page, fid, key), "msg": "%s: %s" % (page, msg)})
    inside = lambda el: el.find_parent(lambda t: any(t.has_attr(a) for a in ("data-gs-faq", "data-gs-slider", "data-gs-ticker", "data-gs-block", "data-gs-video", "data-gs-booking", "data-gs-pop", "data-gs-tabs", "data-gs-switch"))) is not None
    # 1. show/hide clicks that act as a price switch, tabs, FAQ or popup
    iid = {t.get("data-gs-iid"): t for t in s.find_all(attrs={"data-gs-iid": True})}
    by_sec = {}
    for el in s.find_all(attrs={"data-gs-on": True}):
        rs = [r for r in _rules(el) if r[1] in ("show", "hide", "toggle")]
        if rs: by_sec.setdefault(_name(el), []).append((el, rs))
    for sec, trig in by_sec.items():
        tg = [{r[2] for r in rs} for _, rs in trig]
        shared = len(trig) >= 2 and any(tg[i] & tg[j] for i in range(len(tg)) for j in range(i + 1, len(tg)))
        excl = [(el, rs) for el, rs in trig if {"show", "hide"} <= {r[1] for r in rs}]
        if shared and len(excl) < 2: excl = trig            # toggle-only buttons that switch the same blocks (loophole review)
        words = " ".join(_txt(el) for el, _ in trig) + " " + " ".join(_txt(iid.get(r[2]), 200) for _, rs in trig for r in rs)
        if len(excl) >= 2:
            if PRICE_RX.search(words):
                add("switch", "must", sec, "%s has a hand-made price switch (%d buttons that show and hide price blocks). "
                    "Use the built-in price switch instead: ONE price card per plan, the switch block, and each changing price with all its values "
                    "(data-monthly / data-yearly). Remove the show/hide clicks and the hidden copies. How: guide `switch`." % (_where(sec), len(excl)))
            else:
                add("tabs", "must", sec, "%s has hand-made tabs (%d buttons that show one block and hide the others). "
                    "Use the built-in tabs instead and remove the show/hide clicks. How: guide `tabs`." % (_where(sec), len(excl)))
            continue
        tog = [(el, rs) for el, rs in trig if any(r[1] == "toggle" for r in rs)]
        if len(tog) >= 3 and sum(1 for el, _ in tog if "?" in _txt(el, 200)) >= 2:
            add("faq", "must", sec, "%s has a hand-made FAQ (questions that toggle their answers). Use the built-in FAQ block. How: guide `faq`." % _where(sec))
        elif (len(tog) == 1 or len(excl) == 1) and PRICE_RX.search(words):
            add("switch", "must", sec, "%s switches prices with a show/hide click. Use the built-in price switch. How: guide `switch`." % _where(sec))
    for el in s.find_all(attrs={"data-gs-overlay": True}):
        if not inside(el): add("popup", "must", el.get("data-gs-iid") or _name(el), "a hand-made popup (an overlay shown by a click) in %s. Use the built-in popup block. How: guide `popup`." % _where(_name(el))); break
    for el in s.find_all("dialog"):
        if not inside(el): add("popup", "must", "dialog", "a <dialog> popup. Use the built-in popup block. How: guide `popup`."); break
    # 2. own scripts and libraries (in the page, in click code on elements, in the site's own .js files)
    scripts = [sc for sc in s.find_all("script") if _own_script(sc)]
    srcs = " ".join(sc.get("src") or "" for sc in scripts) + " " + " ".join(l.get("href") or "" for l in s.find_all("link"))
    codes = [sc.string or sc.get_text() or "" for sc in scripts]
    codes += [v for el in s.find_all(True) for k, v in el.attrs.items() if k.startswith("on") and isinstance(v, str)]
    if site is not None:
        base = (Path(site) / page).parent
        for sc in scripts:
            src = (sc.get("src") or "").split("?")[0]
            if not src or re.match(r"(?i)^([a-z]+:)?//", src) or not src.endswith(".js"): continue
            try:
                f = (Path(site) / src.lstrip("/")) if src.startswith("/") else (base / src)
                f = f.resolve()
                if Path(site).resolve() in f.parents and f.is_file() and f.stat().st_size < 400_000: codes.append(f.read_text(errors="ignore"))
            except Exception: pass
    code_checks(codes, srcs, add, has_tabs=s.select_one('[role="tablist"] [role="tab"]') is not None)
    # a radio / checkbox + :checked CSS trick (no script at all)
    css_ = " ".join(st.get_text() for st in s.find_all("style"))
    if ":checked" in css_:
        for box in s.select('input[type="checkbox"], input[type="radio"]'):
            if box.find_parent("form") is not None or inside(box): continue
            sec_ = box.find_parent(attrs={"data-gs-section": True}) or box.find_parent("section") or s
            if PRICE_RX.search(_txt(sec_, 3000)):
                add("switch", "must", "checked", "a price switch made with a checkbox / radio trick. Use the built-in price switch. How: guide `switch`."); break
            add("tabs", "must", "checked", "tabs made with a radio-button trick. Use the built-in tabs. How: guide `tabs`."); break
    for el in s.find_all(lambda t: t.name in ("div", "section", "aside") and re.search(r"(?i)cookie[-_ ]?(banner|consent|notice|bar|popup)", " ".join(t.get("class") or []) + " " + (t.get("id") or ""))):
        add("cookies", "must", "banner", "a hand-made cookie notice. Use the built-in cookie banner (site setting). How: guide `cookies`."); break
    if s.select_one(".swiper,.slick-slider,.splide,.glide,.owl-carousel,.flickity-enabled") and not any(x["id"] == "slider" for x in out):
        add("slider", "must", "lib", "a hand-made carousel (slider library markup). Use the built-in slider. How: guide `slider`.")
    if s.find(attrs={"data-aos": True}) and not any(x["id"] == "effects" for x in out):
        add("effects", "must", "lib", "AOS animation marks (data-aos). Use the builder's own Effects instead. How: guide `effects`.")
    # 3. hand-written elements a block makes
    if s.find("marquee") or any(not inside(el) for el in s.select('[class*="marquee"]')):
        add("ticker", "must", "marquee", "a hand-made scrolling band (marquee). Use the built-in item ticker. How: guide `ticker`.")
    for fr in s.find_all("iframe"):
        if re.search(r"(?i)youtube(-nocookie)?\.com|player\.vimeo\.com", fr.get("src") or "") and not inside(fr):
            add("video", "must", "iframe", "a YouTube / Vimeo frame written by hand. Use the built-in video block. How: guide `video`."); break
        if LIB_RX["form"].search(fr.get("src") or ""):
            add("form", "must", "iframe", "an outside form embedded. Use the built-in form block. How: guide `form`."); break
    for v in s.find_all("video"):
        if not inside(v):
            add("video", "should", "video", "a hand-written <video>. The built-in video block lets the owner change it. How: guide `video`."); break
    for f_ in s.find_all("form"):
        if LIB_RX["form"].search(f_.get("action") or ""):
            add("form", "must", "action", "a form that sends to an outside service. Use the built-in form block (messages arrive in Bilvo). How: guide `form`."); break
    # 4. design values typed into the page's code (2026-11-15: an AI's wrapper with style="max-width: 760px" held a Fill
    #    box at 760px; "same thing for Shadows. There can be more"): a "should" (never blocks); edit_note shows only the new ones
    for el in s.find_all(style=True):
        if el.name in ("svg", "path", "img", "video", "iframe", "source") or inside(el) or el.find_parent(lambda t: any(t.has_attr(a) for a in ("data-gs-form", "data-gs-embed", "data-gs-menu", "data-gs-generated"))): continue
        hits = [(k.lower(), v.strip()) for k, v in STYLE_RX.findall(el.get("style") or "") if not v.strip().startswith(("inherit", "initial", "unset"))]
        if not hits: continue
        kinds = []
        for k, _ in hits:
            kd = next((n for rx, n in STYLE_KIND if re.match(rx, k)), "style")
            if kd not in kinds: kinds.append(kd)
        ex = "; ".join("%s: %s" % (k, v[:28]) for k, v in hits[:2])
        add("panel", "should", "%s:%s" % (_name(el), ",".join(sorted(k for k, _ in hits))[:60]), "%s typed into the page's code on %s (style=\"%s\"). Set it with the "
            "builder's own settings so the owner can see and change it in the Design panel (MCP: element_edit op style; builder: the "
            "site's CSS and tokens). Type values into the code only when no setting can do it. How: guide `panel`." % (" + ".join(kinds[:4]).capitalize(), _where(_name(el)), ex))
    dets = [d for d in s.find_all("details") if not inside(d)]
    if len(dets) >= 3:
        add("faq", "should", "details", "%d question rows written by hand. The built-in FAQ block lets the owner add and reorder them. How: guide `faq`." % len(dets))
    return out


def check_site(site, pages=None):
    """Findings for the site's pages (or only the pages given), plus copied language folders."""
    site = Path(site); out = []
    if pages: files = [site / p for p in pages if str(p).endswith(".html") and (site / p).is_file()]
    else: files = [f for f in site.rglob("*.html") if not set(f.relative_to(site).parts) & {".grayskills", "parts", "node_modules", "cms"} and not f.name.startswith("_")]
    for f in files:
        try: out += check_html(f.read_text(errors="ignore"), str(f.relative_to(site)), site)
        except Exception as e: print("[gsfeatures] %s: %r" % (f, e), file=sys.stderr)
    out += custom_code_findings(site)
    roots = {f.name for f in site.glob("*.html")}
    for d in site.iterdir() if site.is_dir() else []:
        if d.is_dir() and d.name in LANG_DIRS and len(roots & {f.name for f in d.glob("*.html")}) >= 2:
            out.append({"id": "languages", "level": "must", "key": "site|languages|" + d.name,
                        "msg": "%s/: pages copied into a language folder. Delete the folder and use the built-in languages (gsi18n.py). How: guide `languages`." % d.name})
    return out


def custom_code_findings(site=None, snippets=None):
    """Site settings → Custom code (the builder AI: gssettings / gscookies; MCP: site_settings snippets)."""
    out = []
    if snippets is None:
        try:
            import gssettings
            snippets = gssettings.read(site).get("snippets") or []
        except Exception: snippets = []
    def add(fid, level, key, msg): out.append({"id": fid, "level": level, "key": "settings|%s|%s" % (fid, key), "msg": "Custom code: " + msg})
    codes = [str(x.get("code") or "") for x in snippets if isinstance(x, dict) and x.get("on", True) is not False]
    srcs = " ".join(re.findall(r"""(?i)\b(?:src|href)\s*=\s*["']([^"']+)""", " ".join(codes)))
    if codes: code_checks(codes, srcs, add, custom=True)
    return out


BASE = ".grayskills/builtin-base.json"


def snapshot(site, t0):
    """At the start of an AI turn (wsd.py): what is already on the site. The hand-over then holds back only what THIS turn
    made — never the owner's own work (an overlay made in the Interactions panel) or an old page the request didn't ask about.
    A page written after t0 (the AI got there first) isn't counted, so its findings stay this turn's."""
    site = Path(site); keys = []
    try:
        for f in [f for f in site.rglob("*.html") if not set(f.relative_to(site).parts) & {".grayskills", "parts", "node_modules", "cms"} and not f.name.startswith("_")]:
            try:
                if f.stat().st_mtime >= float(t0): continue
                keys += [x["key"] for x in check_html(f.read_text(errors="ignore"), str(f.relative_to(site)), site) if x["level"] == "must"]
            except Exception: pass
        keys += [x["key"] for x in custom_code_findings(site) if x["level"] == "must"]
        (site / ".grayskills").mkdir(exist_ok=True); (site / BASE).write_text(json.dumps({"t0": str(t0), "keys": sorted(set(keys))}))
    except Exception as e: print("[gsfeatures snapshot] %r" % e, file=sys.stderr)


def blockers(site, pages=None):
    """The must-fix lines for the builder AI's hand-over: only what this turn made (snapshot), each at most ONCE per site
    (never a loop: an AI that can't fix it in one round goes on; a later request is never held up by an old one again)."""
    import os
    site = Path(site); seen_f = site / ".grayskills" / "builtin-seen.json"
    try: seen = set(json.loads(seen_f.read_text()))
    except Exception: seen = set()
    try:
        b = json.loads((site / BASE).read_text())
        if b.get("t0") == os.environ.get("GS_TURN_T0"): seen |= set(b.get("keys") or [])
    except Exception: pass
    got = [x for x in check_site(site, pages) if x["level"] == "must" and x["key"] not in seen]
    if got:
        try: seen_f.parent.mkdir(exist_ok=True); seen_f.write_text(json.dumps(sorted(seen | {x["key"] for x in got})))
        except Exception: pass
    return [x["msg"] for x in got]


def edit_note(old_html, new_html, page):
    """For the MCP's element_edit: only what THIS change made (old findings are never repeated), as one short note."""
    try:
        before = {x["key"] for x in check_html(old_html, page)}
        new = [x for x in check_html(new_html, page) if x["key"] not in before]
    except Exception: return ""
    if not new: return ""
    pn = [x for x in new if x["id"] == "panel"]          # typed-in styles: two examples and a count, never a wall of lines
    if len(pn) > 2: new = [x for x in new if x["id"] != "panel"] + pn[:2] + [{"msg": "…and %d more elements with styles typed into the code." % (len(pn) - 2)}]
    return ("Built-in feature check: " + " ".join(x["msg"] for x in new) +
            " (Use element_get ref \"guide:<id>\" for the how-to, then undo or replace the hand-made version.)")


# ---------------------------------------------------------------- the builder AI's Effects (same maker as the Effects panel)
def fx(site, page, selector, fxjson):
    """Set the builder's own Effects on one element (gs-edits.css, exactly as the Effects panel writes them)."""
    import gsdom
    from bs4 import BeautifulSoup
    site = Path(site); f = site / page; cf = site / "gs-edits.css"
    html = f.read_text(errors="ignore"); css = cf.read_text(errors="ignore") if cf.is_file() else ""
    try: cfg = json.loads(fxjson) if isinstance(fxjson, str) else fxjson
    except Exception as e: sys.exit("The effect settings aren't valid JSON: %s" % e)
    el = BeautifulSoup(html, "html.parser").select(selector)
    if len(el) != 1: sys.exit("The selector must match exactly one element on %s (it matched %d)." % (page, len(el)))
    s = gsdom.soup_of(html); target = s.select(selector)[0]
    r = gsdom.apply(html, css, [{"op": "effects", "ref": gsdom.ref_of(target, gsdom.body_of(s)), "fx": cfg}], page)
    if r["html_changed"]: f.write_text(r["html"])
    if r["css_changed"]: cf.write_text(r["css"])
    return {"ok": True, "page": page, "html": r["html_changed"], "css": r["css_changed"]}


if __name__ == "__main__":
    a = sys.argv[1:]
    if not a: sys.exit(__doc__)
    if a[0] == "index": print(index(a[1] if len(a) > 1 else "builder"))
    elif a[0] == "since" and len(a) > 1: print(since(a[1], a[2] if len(a) > 2 else "builder") or "Up to date (v%d)." % version())
    elif a[0] == "guide" and len(a) > 1: print(guide(a[1], a[2] if len(a) > 2 else "builder"))
    elif a[0] == "check" and len(a) > 1:
        r = check_site(a[1], a[2:] or None); print(json.dumps(r, indent=1, ensure_ascii=False)); sys.exit(1 if any(x["level"] == "must" for x in r) else 0)
    elif a[0] == "fx" and len(a) == 5: print(json.dumps(fx(*a[1:])))
    elif a[0] == "version": print(version())
    else: sys.exit(__doc__)
