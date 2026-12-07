#!/usr/bin/env python3
"""One-answer page writer (2026-11-17: "We have to cut the cost to below $0.50 for homepage").

The step-by-step build re-read the whole rule book and its own work on every one of ~25 AI steps ($1.50). Here the AI is
asked ONCE: the business, the written notes of the three reference sites (gsrefs.py), the style numbers, the builder's core
rules and one screenshot of the style site → it answers with the whole home page (styles, CSS, header, sections, closing
band, footer, photo wishes, form wishes, SEO and the customer message). Free code does everything else: builder styles,
photos from the Bilvo library, the form maker, shared parts, the builder's finish, the page checker. One small fix answer
only when the checker finds real problems.

  python3 /opt/gsws/gscompose.py run <site folder> <job.json>
      job.json: {"business": "<the customer's words>", "picks": {...gsrefs picks}, "mode": "first"|"home", "model": "sonnet"}
      Prints Claude-style stream-json lines (steps + the final message), so the builder shows it like any AI turn.
"""
import html, json, os, re, secrets, shutil, subprocess, sys, time
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))
import gsrefs  # noqa: E402

COST = {"usd": 0.0, "calls": 0}
PHOTO_USD = 0.02          # counted per made photo (gpt-image low quality is ~half a cent; counted high to stay safe)
TEST_CAP_USD = 5.0        # 2026-11-17: the whole own-AI photo test may spend at most $5
PAGE_CAP_USD = 0.20       # 2026-11-18: AI photos on one page cost at most $0.20; past it (or a failed one) -> library photo
SHOTS = {"layout": ("A-layout", 3), "extra": ("A2-extra", 2), "style": ("B-style", 2)}   # 2026-11-17: let the AI see all 3 sites



def say(text):        # a chat message, the way Claude's stream shows one
    print(json.dumps({"type": "assistant", "message": {"content": [{"type": "text", "text": text}]}}), flush=True)


def step(label):      # a progress line in the builder ("Writing your page" …)
    print(json.dumps({"type": "assistant", "message": {"content": [{"type": "tool_use", "name": "Bash",
                                                                      "input": {"command": "# " + label, "description": label}}]}}), flush=True)


def fail(msg):
    print(json.dumps({"type": "result", "subtype": "error", "is_error": True, "result": msg}), flush=True); sys.exit(1)


# ---------------------------------------------------------------- the one answer
RULE_HEADS = ("## Every site must stay editable", "## Shared parts", "## Layout: blocks never overlap", "## Layout: Stack for rows",
              "## Headings", "## Corners", "## SEO on every page")


def core_rules():
    try: t = (HERE / "AGENTS.md").read_text()
    except Exception: return ""
    parts = re.split(r"(?m)^(?=## )", t)
    return "\n".join(p.strip() for p in parts if p.startswith(RULE_HEADS))


FORMAT = """ANSWER FORMAT — exactly these blocks, in this order, each starting on its own line with its marker, nothing else:
===PLAN===
Think like a world-class designer BEFORE writing code (2026-11-17: "don't just see the design — relate it and find how
the customer's niche, content and style fit the layout"). Short lines, no code:
1. The business: who visits, what they must feel in the first 5 seconds, the ONE action they should take, and the strongest
   real facts/content you were given (prices, places, products, proof, process).
2. Section by section, top to bottom of YOUR page: which reference section it comes from (A / A2 / B, kept or remixed), the
   JOB that section does there and WHY it works (hierarchy, rhythm, focal point, white space), and exactly which of this
   business's content fills it — and the visual that replaces the original's (a photo of what, a drawn product mock-up, a
   chart of what, a map…). A section with no real content for it is dropped, not faked.
3. The hero: which hero you take and why it suits this business's first impression; what keeps its impact here.
4. The style translation: how B's type, spacing, colour use, shapes and special details become THIS business's look (its
   colours, its niche's materials and objects), and the one signature detail re-made for this niche.
5. The rhythm of the whole page: light/dark band order, big/small, image/text balance — so it reads as one designed story.
6. Illustrations (always for SaaS, apps and tools; for any niche where a drawing explains better than a photo): for each one,
   the single idea it shows and how it shows it with shapes, not words.
Then write the page exactly to this plan.
ILLUSTRATIONS (2026-11-17: "extra care on creating those illustrations. Always less text and more visual"):
- For SaaS / apps / tools every feature section gets a crafted illustration of the product doing that job — a UI mock-up,
  a chart, a flow, a before/after — built in HTML/CSS and inline <svg> inside one root element with class "il" (the builder
  treats it as artwork). Other niches get one where a drawing explains better than a photo (a process, a map, a plan).
- Visual first: show the idea with shapes, bars, lines, avatars, toggles, progress, icons and colour — at most ~8 short
  words of labels per illustration (real-looking values like "£45", "Fri 7–3" are fine; no sentences, no paragraphs, no
  fake lorem UI text, no tiny unreadable text).
- Crafted: layered cards with depth (soft shadow, slight overlap), a clear focal point (the one highlighted state, the
  rising bar, the confirmed swap), brand colours from the theme, consistent corner radius and line weights, generous
  padding, aligned on a grid. Each illustration different in shape — never the same card repeated.
- It must stay readable on phones: scale it down as one block, no overflowing parts.
===STYLES===
one JSON object for the builder's styles (same shape as the starting styles you were given: colors, fonts, text, sizes).
Every colour pair must read (AA): text on bg, on surface, on brand, on dark. Fonts are Google Fonts with only weights they
have, e.g. "Fraunces:400;600". Sizes MUST include "Page width", "Side space", "Section space", "Card gap".
===CSS===
the site's whole stylesheet (site.css). Only var(--gs-…) colours and fonts (roles: --gs-bg --gs-surface --gs-text --gs-muted
--gs-border --gs-brand --gs-on-brand --gs-accent --gs-dark --gs-on-dark, extra colours you named in STYLES become
--gs-c1, --gs-c2… in the order you listed them), sizes as var(--gs-s1)… in this order: Page width = --gs-s1, Side space =
--gs-s2, Section space = --gs-s3, Card gap = --gs-s4, then any extra sizes in your order. One wrapper class for every
section's content: .wrap{max-width:var(--gs-s1);margin-inline:auto;padding-inline:var(--gs-s2)}. Sections get their
vertical space only from var(--gs-s3). Photos: every img has a fixed aspect-ratio + object-fit:cover. Text sizes: headings
and paragraphs take the builder's text styles by themselves, so set font sizes only on your added text classes. Mobile
rules with @media (max-width: 900px) and (max-width: 600px). No @import (the builder adds the fonts).
===HEADER===
<header data-gs-section="header" data-gs-part="header">…logo text + nav links to #section ids + one button…</header>
===MAIN===
the home page's sections between header and closing band, each <section data-gs-section="<name>" id="<name>"> with its
content inside <div class="wrap">. Photos: <img data-photo="<slot-name>" data-shape="16x9|4x5|1x1|3x2|21x9" data-show="<exactly
what the photo must show, concrete>" data-subject="<the ONE main noun it must show, e.g. candle, physiotherapist, laptop>"
data-kind="scene|detail|mood|product|people|place" alt="<alt text>"> — kind: product = this business's own products, people =
its team or customers, place = its own premises (products and places may be AI-made samples; people never). AT MOST 8 photo spots on the whole page (hero and products first): plan every other visual as a drawn illustration (class "il"), a type-led or colour panel designed into the layout — never more img tags than that; NO charts, graphs, bar or line diagrams, fake dashboards or maps
unless the business itself sells data, software or analytics (a hotel's "best rate" or a home valuation is a photo, a big number or a type-led panel, never a bar chart) — the HERO photo is always scene or mood (an atmosphere of the business,
e.g. a lit candle in a cozy room) unless it shows one specific item for sale; scene/detail/mood = anything else (a lit candle on a table, hands at work,
a running track, morning light). Code fills the src from the Bilvo photo library (or a made photo for scene/detail/mood). A form: <div
data-form='<json for the Bilvo form maker: {"name":…,"fields":[{"label","name","type","required"}…],"button":…}>'></div> (code
puts the real form there; always one email field named email). No <script>, no style="" attributes, no moving text, no
icons from icon fonts (inline <svg> is fine), no lorem ipsum, no invented reviews, stats, awards, logos or team.
===CTA===
<section data-gs-section="cta" data-gs-part="cta">…the closing band; if it has a form use the data-form div…</section>
===FOOTER===
<footer data-gs-section="footer" data-gs-part="footer">…</footer>
===SEO===
{"title": "<under 60 chars>", "description": "<under 155 chars>"}
===MESSAGE===
2–4 short plain-English lines to the customer about their new page and what to send or check. Never name tools or files."""


def system_prompt():
    return ("You are a world-class web designer writing one complete, finished home page for the Bilvo website builder in a "
            "single answer. You have no tools except reading the screenshots named in the message (read each once). Don't copy what "
            "you see: understand why each reference works, then fit this business's content, niche and style to it so the page "
            "is world-class for THIS business. Follow the brief and the builder rules exactly.\n\n" + FORMAT + "\n\nBUILDER RULES (keep the page editable):\n" + core_rules())


def user_prompt(job, site):
    p = job["picks"]; n = gsrefs._notes
    old = ""
    if job.get("mode") == "home":
        try:
            from bs4 import BeautifulSoup
            old = BeautifulSoup((Path(site) / "index.html").read_text(errors="ignore"), "html.parser").get_text(" ", strip=True)[:3000]
        except Exception: old = ""
    return ("THE BUSINESS (the customer's own words — every fact on the page comes from here%s):\n%s\n\n"
            "REFERENCE SITES from Bilvo's library — first open (Read) each screenshot listed here, once, top to bottom of each site:\n"
            "- A, main layout (%s). Screenshots ./A-layout-1.webp … ./A-layout-3.webp (its hero and the next sections). All its "
            "sections, top to bottom:\n%s\n"
            "- A2, extra layout (%s). Screenshots ./A2-extra-1.webp, ./A2-extra-2.webp. Its sections:\n%s\n"
            "- B, style (%s). Screenshots ./B-style-1.webp, ./B-style-2.webp. Its design system: %s\n"
            "  Starting styles from B (change the brand colour for this business; keep the rest unless clearly off): %s\n\n"
            "%s" % (
                " and from the current page text below" if old else "", job["business"].strip()[:3000],
                n(p["layout"]).get("niche", ""), gsrefs._spec(p["layout"], "layout"),
                n(p["extra"]).get("niche", ""), gsrefs._spec(p["extra"], "layout"),
                n(p["style"]).get("niche", ""), gsrefs._spec(p["style"], "design"), gsrefs.styles_draft(p["style"]),
                ("CURRENT PAGE TEXT (keep its facts):\n" + old + "\n\n") if old else "")
            + gsrefs.BRIEF.split("STYLES FIRST")[0] + "STRUCTURE" + gsrefs.BRIEF.split("STRUCTURE", 1)[1].split("ALWAYS")[0]
            + "ALWAYS\n- Never reuse words seen in the screenshot or notes; every word is this business's.\n"
              "- Never invent stats, reviews, awards, client logos or team; skip a section that needs data not given.\n"
              "- Every section completely filled, real copy, a visual in every section.\n")


def ask_ai(system, prompt, cwd, model="sonnet", image=None, timeout=900):
    cmd = ["claude", "-p", prompt, "--output-format", "json", "--model", model, "--strict-mcp-config", "--system-prompt", system]
    if image:
        imgs = image if isinstance(image, (list, tuple)) else [image]
        cmd += ["--tools", "Read", "--allowedTools", ",".join("Read(./%s)" % x for x in imgs)]
    else: cmd += ["--tools", ""]
    env = {k: v for k, v in os.environ.items() if k not in ("WS_PASS", "WS_FIRST", "GS_TOKEN", "GS_DEVICE_ID")}
    try: r = subprocess.run(cmd, cwd=str(cwd), capture_output=True, text=True, timeout=timeout, env=env, stdin=subprocess.DEVNULL)
    except subprocess.TimeoutExpired: return None, "the AI took too long"
    try: j = json.loads(r.stdout)
    except Exception: return None, (r.stderr or r.stdout or "no answer")[-300:]
    COST["usd"] += float(j.get("total_cost_usd") or 0); COST["calls"] += 1
    if j.get("is_error"): return None, str(j.get("result") or "error")[:300]
    return str(j.get("result") or ""), ""


BLOCKS = ("PLAN", "STYLES", "CSS", "HEADER", "MAIN", "CTA", "FOOTER", "SEO", "MESSAGE")


def parse(answer):
    out = {}; marks = list(re.finditer(r"(?m)^===(%s)===\s*$" % "|".join(BLOCKS), answer))
    for i, m in enumerate(marks):
        end = marks[i + 1].start() if i + 1 < len(marks) else len(answer)
        body = answer[m.end():end].strip()
        body = re.sub(r"^```[a-z]*\s*\n|\n```\s*$", "", body).strip()
        out[m.group(1)] = body
    return out


# ---------------------------------------------------------------- free code steps
def jload(t, dflt):
    try: return json.loads(re.search(r"\{.*\}", t or "", re.S).group(0))
    except Exception: return dflt


def page_html(site, parts, seo):
    sizes = '<link rel="stylesheet" href="theme-sizes.css">' if (Path(site) / "theme-sizes.css").exists() else ""
    esc = lambda s: str(s or "").replace("&", "&amp;").replace("<", "&lt;").replace('"', "&quot;")
    return ("<!DOCTYPE html>\n<html lang=\"en\">\n<head>\n<meta charset=\"utf-8\">\n"
            "<meta name=\"viewport\" content=\"width=device-width, initial-scale=1\">\n<title>%s</title>\n"
            "<meta name=\"description\" content=\"%s\">\n<link rel=\"stylesheet\" href=\"theme.css\">\n"
            "<link rel=\"stylesheet\" href=\"site.css\">\n%s\n</head>\n<body>\n%s\n<main>\n%s\n</main>\n%s\n%s\n</body>\n</html>\n"
            % (esc(seo.get("title")), esc(seo.get("description")), sizes, parts.get("HEADER", ""), parts.get("MAIN", ""),
               parts.get("CTA", ""), parts.get("FOOTER", "")))


SHAPES = {"16x9": (2400, 1350), "4x5": (1600, 2000), "1x1": (1600, 1600), "3x2": (2400, 1600), "21x9": (2800, 1200), "3x4": (1500, 2000)}


def photos(site, business):
    """Every <img data-photo> gets the Bilvo library's best photo for what it must show (no AI)."""
    import gsphotolib
    from bs4 import BeautifulSoup
    f = Path(site) / "index.html"; soup = BeautifulSoup(f.read_text(), "html.parser")
    imgs = soup.select("img[data-photo]"); rows = []; seen = {}
    if imgs and (imgs[0].get("data-kind") or "") == "product" and re.search(r"(?i)hero", imgs[0].get("data-photo") or ""):
        imgs[0]["data-kind"] = "mood"                 # the first screen is never an empty panel (2026-11-17 candle shop)
    for k, im in enumerate(imgs):
        slot = re.sub(r"[^\w-]", "", im.get("data-photo") or "p%d" % k)[:40] or "p%d" % k
        if slot in seen: slot = "%s%d" % (slot, k)
        seen[slot] = im; w, h = SHAPES.get(im.get("data-shape") or "", (2000, 1500))
        rows.append("%s@%dx%d|%s" % (slot, w, h, (im.get("data-show") or im.get("alt") or business)[:280]))
    if not rows: return 0, 0
    used, miss, made_n, ai_off = set(), 0, [0], [False]     # ai_off: one failed AI photo -> the rest of the page uses the library
    try: out, missing = gsphotolib.find(site, business[:500], rows)
    except (Exception, SystemExit): out, missing = {"slots": {}}, [r.split("|")[0] for r in rows]
    missing = {m.split("@")[0] for m in (missing or [])}
    if missing:                                    # a second, broader search for the empty spots (the business itself)
        topic = re.sub(r"\s+", " ", re.split(r"[.—\n]", business)[0])[:120]
        again = ["%s|%s, %s" % (r.split("|")[0], topic, (seen[r.split("@")[0]].get("alt") or "")[:120]) for r in rows if r.split("@")[0] in missing]
        if again:
          try:
            out2, _ = gsphotolib.find(site, business[:500], again)
            for k_, v_ in (out2.get("slots") or {}).items(): out.setdefault("slots", {})[k_] = v_
            lib_ = site / ".grayskills" / "photo-library.json"; lib_.write_text(json.dumps(out, indent=1))
          except (Exception, SystemExit): pass
    order = sorted(rows, key=lambda r_: (0 if re.search(r"(?i)hero", r_) else 1 if (seen[r_.split("@")[0]].get("data-kind") or "") == "product" else 2))
    for row in order:
        slot = row.split("@")[0]; im = seen[slot]
        cands = [c for c in (out.get("slots") or {}).get(slot.split("@")[0], []) or (out.get("slots") or {}).get(row.split("|")[0], [])]
        if not cands: cands = [c for c in (out.get("slots") or {}).get(row.split("|")[0], [])]
        want = gsphotolib._words(im.get("data-show") or im.get("alt") or "")
        subj = gsphotolib._words(im.get("data-subject") or "")
        about = lambda c: gsphotolib._words((c.get("alt") or "") + " " + (c.get("q") or ""))
        # on-topic only (2026-11-17: shipping containers as candles, a truck as a candle shop's hero): the main subject must be in it
        # every word of the subject, not just one (2026-11-17 leather shop: "cutting leather" passed for "leather belt", a hand
        # holding a pencil for "hands stitching leather"); a person in the photo only where the spot is about people
        who = {"person", "people", "woman", "man", "men", "women", "girl", "boy", "child", "someone"}
        all_ = list(cands)
        no_who = lambda c: im.get("data-kind") == "people" or not (gsphotolib._words(" ".join(who)) & about(c)) or gsphotolib._words(" ".join(who)) & (subj | want)
        cands = [c for c in cands if not subj or (subj <= about(c) and (not (want - subj) or (want - subj) & about(c)) and no_who(c))]
        cands = sorted(cands, key=lambda c: -len(want & about(c)))
        pick = next((c for c in cands if c.get("id") not in used), None)
        # if no AI photo comes (none on this plan, the page's $0.20 used up, or it failed): the library's nearest photo
        # (2026-11-18) - still sharing a word of the subject or what the spot shows, never a random one
        loose = sorted([c for c in all_ if c.get("id") not in used and no_who(c) and ((subj | want) & about(c))],
                       key=lambda c: (-len(subj & about(c)), -len(want & about(c))))
        # the library has none: a made photo (2026-11-17: products and places too, "users will eventually update those
        # later"; never the business's real people: a made face would pass as their team or a customer)
        if not pick and (im.get("data-kind") or "scene") != "people" and not ai_off[0] and (made_n[0] + 1) * PHOTO_USD <= PAGE_CAP_USD + 1e-9:
            src = made_photo(site, slot, im)
            if not src: ai_off[0] = True
            if src:
                im["src"] = src
                for a_ in ("data-photo", "data-show", "data-subject", "data-kind"): del im[a_]
                im["loading"] = "lazy" if (used or made_n[0]) else "eager"; made_n[0] += 1; continue
        if not pick and loose: pick = loose[0]
        if not pick:                                   # nothing fitting: a calm brand-colour panel, never a broken image
            ph = soup.new_tag("div"); ph["class"] = ["gs-photo-ph"]; ph["data-shape"] = im.get("data-shape") or "4x3"
            ph["role"] = "img"; ph["aria-label"] = im.get("alt") or ""; im.replace_with(ph); miss += 1; continue
        try:
            src = gsphotolib.use(site, row.split("|")[0], pick["id"]); used.add(pick["id"])
            im["src"] = src; im["alt"] = im.get("alt") or pick.get("alt") or ""
            for a in ("data-photo", "data-show", "data-subject", "data-kind"): del im[a]
            im["loading"] = "lazy" if len(used) > 1 else "eager"
        except Exception:
            ph = soup.new_tag("div"); ph["class"] = ["gs-photo-ph"]; ph["role"] = "img"; im.replace_with(ph); miss += 1
    f.write_text(str(soup)); return len(used), miss


def made_count(site):
    try: return sum(1 for v in (json.loads((Path(site) / "credits.json").read_text()).get("photos") or {}).values() if "Bilvo AI" in str(v))
    except Exception: return 0


def made_photo(site, slot, im):
    """A photo made by Bilvo AI (gsimggen: ChatGPT image model, low quality, ~half a cent, at most 4 a site, only on Bilvo AI)
    for a scene / detail / mood spot the library has nothing on-topic for. Never the business's products, people or premises."""
    if not os.environ.get("WS_BILVO_AI_TOKEN"): return ""
    budget = Path.home() / ".gsws" / "aiphoto_test_budget.json"     # the owner's own-AI test: at most $5 in all (every build together)
    if os.environ.get("GS_AIPHOTO_TEST"):
        try: spent = float(json.loads(budget.read_text()).get("usd") or 0)
        except Exception: spent = 0.0
        if spent + PHOTO_USD > TEST_CAP_USD: return ""
    shape = {"16x9": "wide", "3x2": "wide", "21x9": "wide", "4x5": "tall", "3x4": "tall", "1x1": "square"}.get(im.get("data-shape") or "", "wide")
    env_ = dict(os.environ, GS_AIPHOTO_MAX="10")   # the page cap ($0.20) decides first
    r = subprocess.run([sys.executable, str(HERE / "gsimggen.py"), "make", str(site), slot[:40], (im.get("data-show") or im.get("alt") or "")[:500],
                        "--shape", shape], capture_output=True, text=True, timeout=300, env=env_)
    out = (r.stdout or "").strip().splitlines()
    ok = r.returncode == 0 and out and out[-1].startswith("images/")
    if ok and os.environ.get("GS_AIPHOTO_TEST"):
        try: d = json.loads(budget.read_text())
        except Exception: d = {"usd": 0.0, "photos": 0}
        d["usd"] = round(float(d.get("usd") or 0) + PHOTO_USD, 4); d["photos"] = int(d.get("photos") or 0) + 1; d["at"] = time.time()
        budget.write_text(json.dumps(d))
    return out[-1] if ok else ""


def forms(site):
    from bs4 import BeautifulSoup
    n = 0
    for f in [Path(site) / "index.html"] + sorted((Path(site) / "parts").glob("*.html")):
        if not f.exists(): continue
        soup = BeautifulSoup(f.read_text(), "html.parser"); changed = False
        for d in soup.select("[data-form]"):
            spec = jload(d.get("data-form"), {"name": "Contact"})
            fs = spec.get("fields") or []
            if not any(x.get("name") == "email" for x in fs if isinstance(x, dict)):
                spec["fields"] = [{"label": "Email", "name": "email", "type": "email", "required": True}] + fs
            r = subprocess.run(["node", str(HERE / "gsform.js"), "form", json.dumps(spec)], capture_output=True, text=True, timeout=60)
            html = r.stdout.split("Paste this where")[0].strip()
            if "<form" not in html: continue
            d.replace_with(BeautifulSoup(html, "html.parser")); changed = True; n += 1
        if changed: f.write_text(str(soup))
    if n: subprocess.run(["node", str(HERE / "gsform.js"), "css", str(Path(site) / "index.html")], capture_output=True, timeout=60)
    return n


def write_parts(site, parts):
    """The header, closing band and footer are the site's shared parts: the page copy and parts/<name>.html are the same."""
    pd = Path(site) / "parts"
    if pd.exists():
        for f in pd.glob("*.html"): f.unlink()
        (pd / "_library.json").unlink(missing_ok=True)
    pd.mkdir(exist_ok=True)
    for key, name in (("HEADER", "header"), ("CTA", "cta"), ("FOOTER", "footer")):
        if parts.get(key): (pd / ("%s.html" % name)).write_text(parts[key] + "\n")


def sync_parts_from_page(site):
    """After the form maker / photos changed the page copies, the part files take the page's version (one truth)."""
    from bs4 import BeautifulSoup
    soup = BeautifulSoup((Path(site) / "index.html").read_text(), "html.parser")
    for el in soup.select("[data-gs-part]"):
        (Path(site) / "parts" / ("%s.html" % el.get("data-gs-part"))).write_text(str(el) + "\n")


def tool(args, timeout=900):
    r = subprocess.run([sys.executable] + [str(a) for a in args], capture_output=True, text=True, timeout=timeout)
    return r.returncode, (r.stdout + ("\n" + r.stderr if r.stderr else "")).strip()


def run(site, job):
    site = Path(site); t0 = time.time(); site.mkdir(parents=True, exist_ok=True)
    picks = job["picks"]; refs = site / ".grayskills" / "refs"
    step("Reading your references")
    if job.get("mode") == "first":                 # while it builds, the dashboard card / tab use the page title: the
        try:                                       # business's name, never the template's (2026-11-17 "Juniper Kitchen and Bath")
            nm = re.split(r"\s[—–-]\s|[,.:;\n(]", job.get("business") or "")[0].strip()[:60]
            for f_ in site.glob("*.html"):
                t_ = f_.read_text(errors="ignore")
                if nm and "<title" in t_: f_.write_text(re.sub(r"(?is)<title[^>]*>.*?</title>", "<title>%s</title>" % html.escape(nm), t_, count=1))
        except Exception: pass
    gsrefs.stage(site, picks)
    shots = []                                      # the screenshots the AI looks at, once each (one answer: no re-reading)
    for role, (pre, n) in SHOTS.items():
        for k in range(1, n + 1):
            src, name = gsrefs.LIB / picks[role] / ("%d.webp" % k), "%s-%d.webp" % (pre, k)
            if src.exists():
                if not (refs / name).exists(): shutil.copyfile(src, refs / name)
                shots.append(name)
    step("Designing and writing your page")
    saved = site / ".grayskills" / "compose-answer.txt"
    if job.get("reuse") and saved.exists(): answer, err = saved.read_text(), ""        # finish a cut-off build without paying again
    else: answer, err = ask_ai(system_prompt(), user_prompt(job, site), refs, job.get("model") or "sonnet", image=shots)
    if not answer: fail("The page couldn't be written: %s" % err)
    parts = parse(answer)
    (site / ".grayskills" / "compose-answer.txt").write_text(answer)
    if not parts.get("MAIN") or not parts.get("CSS"): fail("The page came back incomplete. Please try again.")
    step("Setting up your styles")
    if job.get("mode") != "home" or not (site / ".grayskills" / "state.json").exists():
        tool([HERE / "gsquick.py", "start", site, "--pages", "1"])
    if job.get("mode") == "first":                 # a template's starter files go: this page is written fresh
        for f in site.glob("*.html"): f.unlink()
        (site / "site.css").unlink(missing_ok=True)
        if (site / "parts").exists(): shutil.rmtree(site / "parts", ignore_errors=True)
        if (site / "cms").exists(): shutil.rmtree(site / "cms", ignore_errors=True)          # the template's sample collections
        for m_ in ("unique.json", "tplbuild.json", "template.json"):                         # not a template / own-look site any more
            (site / ".grayskills" / m_).unlink(missing_ok=True)
        shutil.rmtree(site / ".grayskills" / "look", ignore_errors=True)                    # an own template's colour / font slots
        try:                                                                                 # one page now (a multi-page template asked for more)
            import gsquick; st_ = gsquick.load(site); st_.setdefault("estimate_inputs", {})["pages"] = 1; gsquick.save(site, st_)
        except Exception: pass
        (site / ".grayskills" / "refs" / "finish.json").unlink(missing_ok=True)
    spec = jload(parts.get("STYLES"), {}); spec["_fresh_sizes"] = True
    sz_ = spec.get("sizes") or {}                   # safe ranges (2026-11-17: a 10px side space copied from the style site)
    def _px(v, i=0):
        try: return int(re.findall(r"\d+", str(v).split("/")[i] if "/" in str(v) else str(v))[0])
        except Exception: return None
    for k_, v_ in list(sz_.items()):
        if re.search(r"(?i)side", k_):
            parts_ = [x.strip() for x in str(v_).split("/")]
            lo = (24, 20, 16)
            sz_[k_] = "/".join("%dpx" % max(lo[min(i, 2)], _px(p_) or lo[min(i, 2)]) for i, p_ in enumerate(parts_))
        elif re.search(r"(?i)page width|content width", k_) and (_px(v_) or 0) > 1360: sz_[k_] = "1280px"
    try: gsrefs.styles(site, spec)
    except Exception as e: print("[styles]", repr(e)[:160], file=sys.stderr)
    tool([HERE / "gsquick.py", "step", site, "style"])
    (site / "site.css").write_text(parts["CSS"].strip() + "\n\n/* a photo spot the library had nothing for */\n"
                                   ".gs-photo-ph{background:color-mix(in srgb,var(--gs-brand) 14%,var(--gs-surface));aspect-ratio:4/3;border-radius:inherit;width:100%}\n")
    write_parts(site, parts)
    (site / "index.html").write_text(page_html(site, parts, jload(parts.get("SEO"), {})))
    tool([HERE / "gsquick.py", "step", site, "components"]); tool([HERE / "gsquick.py", "step", site, "pages"])
    step("Adding your form and photos")
    nf = forms(site)
    np_, miss = photos(site, job["business"])
    sync_parts_from_page(site)
    tool([HERE / "gsquick.py", "step", site, "cms"]); tool([HERE / "gsquick.py", "step", site, "photos"])
    step("Checking your page")
    done, left = gsrefs.finish(site)
    real = [x for x in (left or "").splitlines() if x.strip() and not re.search(r"(?i)\bCMS:|^Fix these|^finish: Not ready|^\(", x)]
    if not done and real:
        step("Polishing the details")
        fix_once(site, "\n".join(real), job)
        done, left = gsrefs.finish(site)
    msg = parts.get("MESSAGE") or "Your home page is ready in the builder."
    if nf and "form" not in msg.lower(): msg += ("\n\nYour contact form is ready. Its messages go to your account email; to use another "
                                                 "address, click the form and change it under Send to.")
    if made_count(site): msg += "\n\nSome photos are AI-made samples for now: replace them with your own any time."
    if miss: msg += "\n\n%d photo spot%s show a plain colour panel for now: send your own photos for %s." % (miss, "s" if miss > 1 else "", "them" if miss > 1 else "it")
    try: (refs / "compose.json").write_text(json.dumps({"cost": round(COST["usd"], 4), "calls": COST["calls"], "secs": round(time.time() - t0),
                                                         "done": done, "left": (left or "")[:2000], "forms": nf, "photos": np_, "missing": miss}))
    except Exception: pass
    say(msg)
    print(json.dumps({"type": "result", "subtype": "success", "total_cost_usd": COST["usd"], "result": msg}), flush=True)


FIX_SYS = ("You fix a web page's sections for the Bilvo builder. You get what the checker found, the flagged sections' HTML and "
           "the stylesheet rules they use. Answer ONLY with blocks: ===CSS=== new rules to ADD at the end of the stylesheet (they "
           "override earlier ones; only var(--gs-…) colours), and for each section you must change ===SECTION <name>=== followed "
           "by its full corrected HTML. Keep every data-gs-* attribute, id, image src and form exactly; change only what fixes the "
           "listed problems; keep headline sizes and the section's design.")


def css_for(css, html):
    """The stylesheet rules that mention a class or id used in these sections (and :root / @media wrappers kept whole)."""
    names = set(re.findall(r'class="([^"]+)"', html)); toks = {t for n in names for t in n.split()} | set(re.findall(r'id="([^"]+)"', html))
    out = []
    for blk in re.findall(r"[^{}]+\{[^{}]*\}|@media[^{]+\{(?:[^{}]+\{[^{}]*\})+\s*\}", css):
        if any(re.search(r"[.#]%s\b" % re.escape(t), blk) for t in toks if t and not t.startswith("gse-")): out.append(blk.strip())
    return "\n".join(out)[:12000]


def fix_once(site, left, job):
    """One small answer for real problems the free code can't fix (only the flagged sections go, not the whole page)."""
    from bs4 import BeautifulSoup
    f = site / "index.html"; soup = BeautifulSoup(f.read_text(), "html.parser")
    names = set(re.findall(r"(?:px \w+|^[a-z ]+): ([a-z][\w-]{1,40}):", left, re.M)) | set(re.findall(r"(?:^|\s)([a-z][\w-]{1,40}): ", left))
    secs = [el for el in soup.select("[data-gs-section]") if el.get("data-gs-section") in names][:4]
    if not secs: return
    html = "\n\n".join(str(x) for x in secs)[:24000]
    body = "PROBLEMS:\n%s\n\nSECTIONS:\n%s\n\nTHEIR CSS RULES:\n%s" % (left[:2500], html, css_for((site / "site.css").read_text(), html))
    ans, err = ask_ai(FIX_SYS, body, site / ".grayskills", job.get("model") or "sonnet", timeout=600)
    if not ans: return
    m = re.search(r"===CSS===\s*(.*?)(?=^===SECTION|\Z)", ans, re.S | re.M)
    add = re.sub(r"^```[a-z]*\n|\n```\s*$", "", (m.group(1) if m else "").strip())
    if add and "{" in add: (site / "site.css").write_text((site / "site.css").read_text().rstrip() + "\n\n/* fixes after the page check */\n" + add + "\n")
    for sm in re.finditer(r"(?m)^===SECTION ([\w-]+)===\s*\n(.*?)(?=^===SECTION|^===CSS|\Z)", ans, re.S):
        el = soup.select_one('[data-gs-section="%s"]' % sm.group(1))
        new = BeautifulSoup(re.sub(r"^```[a-z]*\n|\n```\s*$", "", sm.group(2).strip()), "html.parser")
        if el is not None and new.find(attrs={"data-gs-section": sm.group(1)}): el.replace_with(new)
    f.write_text(str(soup)); sync_parts_from_page(site)


if __name__ == "__main__":
    a = sys.argv[1:]
    if len(a) == 3 and a[0] == "run":
        try: job = json.loads(Path(a[2]).read_text())
        except Exception as e: fail("bad job: %s" % e)
        try: run(a[1], job)
        except SystemExit as e:
            if e.code not in (0, None) and not str(e.code).startswith("{"): fail("The build stopped: %s" % str(e.code)[:200])
            raise
    else: sys.exit(__doc__)
