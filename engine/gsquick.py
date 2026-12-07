"""Quick build (2026-10-23): a site built with the AI's own design skills, without a Bilvo design skill or
Bilvo Cloud reviews, but made the builder's way — a style guide in theme.css, every repeated section a component,
the pages from those, repeated items in the CMS. This script gives the build its steps (the builder's progress card)
and its finish: the builder's own checks (shared parts, CMS, theme, SEO), run here in the workspace.

  python3 /opt/gsws/gsquick.py start <site folder> [--pages N]   the folder + its build state (once, first)
  python3 /opt/gsws/gsquick.py step <site folder> <style|components|pages|cms|photos>   a step done
  python3 /opt/gsws/gsquick.py finish <site folder>              builds parts + CMS, checks; hands over when all pass

No network, no Bilvo Cloud: everything here runs inside the customer's own workspace.
"""
import json, os, sys, time
from pathlib import Path

sys.path.insert(0, str(Path(__file__).parent))
import gscms, gsparts, gssite, gstheme  # noqa: E402

STEPS = ["style", "components", "pages", "cms", "photos"]
# the builder's progress card knows the Bilvo steps; a quick build maps onto them so the card fills the same way
UX = {"style": ["brief", "plan"], "components": ["picked"], "pages": ["photos"], "cms": ["checks"], "photos": ["reviews"]}


def state_file(site): return Path(site) / ".grayskills" / "state.json"


def load(site):
    try: return json.loads(state_file(site).read_text())
    except Exception: return {}


def save(site, st):
    f = state_file(site); f.parent.mkdir(parents=True, exist_ok=True)
    tmp = f.with_suffix(".tmp"); tmp.write_text(json.dumps(st, indent=1)); tmp.replace(f)


def built_pages(site):
    """The pages finish counts: every top-level page and every folder's index.html one level down (never "_" layouts)."""
    site = Path(site)
    return [f for f in site.glob("*.html") if not f.name.startswith("_")] + [f for f in site.glob("*/index.html")]


def counts_as_page(rel):
    """The same rule for a page path written as text ("about.html", "blog/index.html")."""
    rel = str(rel or ""); parts = rel.split("/")
    return rel.endswith(".html") and not parts[-1].startswith("_") and (len(parts) == 1 or (len(parts) == 2 and parts[1] == "index.html"))


def template_pages(site):
    """How many pages a multi-page template brings (template.json page_files, tools/tplpack.py), counted exactly as finish
    counts built pages; 1 for every other template."""
    try: pf = json.loads((Path(site) / ".grayskills" / "template.json").read_text()).get("page_files") or []
    except Exception: return 1
    return max(1, len([p for p in pf if isinstance(p, str) and counts_as_page(p)]))


def start(site, pages=1):
    site = Path(site)
    if site.resolve() == (Path.home() / "work").resolve(): sys.exit("Make the site in its own folder inside ~/work, e.g. ~/work/<business-name>.")
    site.mkdir(parents=True, exist_ok=True); (site / "images").mkdir(exist_ok=True)
    st = load(site)
    if st.get("started"): return st
    now = time.time()
    st = {"skill": "quick", "quick": True, "step": "style", "progress": 5, "started": time.strftime("%Y-%m-%d %H:%M:%S"),
          "clock_start": now, "ux_done": [], "estimate": 40 if (site / ".grayskills" / "tplbuild.json").exists() else int(8 + 3 * max(1, pages)),
          "estimate_inputs": {"pages": max(1, pages)}}           # a Template build runs the whole Bilvo review: about 30 min
    save(site, st)
    return st


def step(site, name):
    if name not in STEPS: sys.exit("Unknown step %r: use one of %s" % (name, ", ".join(STEPS)))
    st = load(site)
    if not st: sys.exit("Run `gsquick.py start <site folder>` first.")
    done = list(dict.fromkeys((st.get("ux_done") or []) + UX[name]))
    st.update(ux_done=done, step=name, progress=max(int(st.get("progress") or 0), 10 + 16 * (STEPS.index(name) + 1)))
    save(site, st)
    return st



def was_handed(site, st):
    """Handed over before (a change request on a finished site), as the builder sees it."""
    if (st or {}).get("step") == "handed-over" or "handover" in ((st or {}).get("times") or {}): return True
    try: return json.loads((Path.home() / ".gsws" / "finished.json").read_text()).get("project") == Path(site).name
    except Exception: return False


def changed_pages(site):
    """The pages this request changed (written since GS_TURN_T0, which the builder sets per AI turn) → [names], or None when
    unknown (then the whole site counts, as in a first build)."""
    try: t0 = float(os.environ.get("GS_TURN_T0") or "")
    except ValueError: return None
    site = Path(site)
    pages = [f for f in site.rglob("*.html") if ".grayskills" not in f.parts and "uploads" not in f.parts]
    return [str(f.relative_to(site)) for f in pages if f.stat().st_mtime >= t0]

def finish(site):
    """Shared parts + CMS built, then the builder's checks. Every must-fix line is printed; the site is handed over only
    when none is left (then the builder opens it in the visual editor by itself)."""
    site = Path(site)
    st = load(site)
    if not st: sys.exit("Run `gsquick.py start <site folder>` first.")
    if not (site / "index.html").exists(): return ["The site has no index.html (home page) yet."]
    if not (site / "theme.css").exists() or not gstheme.read_theme(site)["vars"]:
        return ["theme.css with the site's --gs-… color and font roles is missing (see \"One theme for the whole site\")."]
    # a change to a finished site: the CMS pages are made again only when the CMS or a page holding a CMS list changed
    # (2026-11-12: rebuilding 46 item pages and 56 pages' lists took ~11 s on every small Mailzo edit)
    pre_ = changed_pages(site) if was_handed(site, st) else None
    try: gsparts.build(site)
    except Exception as e: return ["Parts: %s" % repr(e)[:200]]
    if gscms.schema(site):
        cms_dirty = True
        if pre_ is not None:
            try:
                t0_ = float(os.environ.get("GS_TURN_T0") or "")
                cms_dirty = any(f.stat().st_mtime >= t0_ for f in (site / "cms").rglob("*") if f.is_file()) or any(
                    any(m_ in (site / p).read_text(errors="ignore") for m_ in ("data-gs-collection", "data-gs-item", "data-gs-field"))
                    for p in changed_pages(site) or [] if (site / p).is_file())
            except Exception: cms_dirty = True
        if cms_dirty:
            try: gscms.build(site)
            except Exception as e: return ["CMS: %s" % str(e)[:300]]
    # A change to a site that was already handed over (2026-11-11: "I asked for simple change, but AI is taking more than
    # 2 minutes"): the full check took ~85 s per run and failed on pages the request never touched, so the AI went fixing those.
    # Then: no repairs here (the builder runs them itself right after the AI's turn), shared parts built once, and only the
    # pages changed in this request can hold the hand-over back. A first build keeps the full check.
    changed = changed_pages(site) if was_handed(site, st) else None
    if changed is None:
        # the builder's own repairs first (theme links, photos to WebP, SEO basics it can fix itself), exactly as at a handover
        try: gssite.finish(site)
        except Exception as e: print("(the builder's repairs: %s)" % repr(e)[:160], file=sys.stderr)
    try:                                            # a Template build keeps ITS colours: the repair above re-reads the template's own
        import gstplbuild                           # files and points the theme back at the demo neutrals (2026-10-30, roofing build)
        if gstplbuild.is_tplbuild(site): gstplbuild.sync_palette(site)
    except Exception as e: print("(template colours: %s)" % repr(e)[:160], file=sys.stderr)
    asked = int((st.get("estimate_inputs") or {}).get("pages") or 1)
    built = built_pages(site)
    if len(built) < asked: return ["%d pages were asked for, %d are built. Build every page the customer asked for." % (asked, len(built))]
    # a stylesheet changed in this request reaches every page: then every page is checked for editability (loophole review)
    css_changed = False
    try:
        t0_ = float(os.environ.get("GS_TURN_T0") or "")
        css_changed = any(f.stat().st_mtime >= t0_ for f in site.rglob("*.css") if ".grayskills" not in f.parts)
    except Exception: css_changed = True
    r = gssite.check(site, quick=changed is not None, pages=None if css_changed else changed)
    # a template stays as designed (few AI tokens), a Template build too (2026-10-31: Larchmont was approved at 48 min,
    # then "services list hard-coded" here sent it through a change request and every check and review again: +20 min)
    tpl_ = st.get("template") or (site / ".grayskills" / "tplbuild.json").exists()
    cms_ = [x for x in r["cms"] if not (tpl_ and "hard-coded" in x)]
    must = ["CMS: " + x for x in cms_] + ["SEO %s: %s" % (rel, x) for rel, pg in r["seo"]["pages"].items() for x in pg["errors"]]
    must += ["SEO site: " + x for x in r["seo"]["site"]["errors"]] + ["Theme: " + x for x in r["theme"]]
    if not (tpl_ and changed is None):              # hand-made built-in features: each one holds the hand-over back ONCE (never a loop);
                                                    # a template's first fill keeps the design as it is, later changes are checked
        try:
            import gsfeatures
            must += ["Built-in: " + x for x in gsfeatures.blockers(site, changed)]
        except Exception as e: print("(built-in feature check: %s)" % repr(e)[:160], file=sys.stderr)
    try:                                            # an import is handed over only when it was built to its plan (gsplan.py)
        import gsplan
        if (site / gsplan.PLAN).exists(): must += ["Import plan: " + x for x in gsplan.verify(site)]
    except Exception as e: print("(import plan check: %s)" % repr(e)[:160], file=sys.stderr)
    import gstplbuild
    if gstplbuild.is_tplbuild(site):                          # a Template build: style lock + its one review and final check
        st_ = load(site)
        if not st_.get("tplbuild"): st_["tplbuild"] = True; save(site, st_)
        must += ["Template build: " + x for x in gstplbuild.ready(site)]
    if (site / ".grayskills" / "unique.json").exists():       # Bilvo's own look (2026-11-08): every step really ran
        try:
            import gsshuffle
            must += ["Bilvo's own look: " + x for x in gsshuffle.ready(site)]
        except Exception as e: must.append("Bilvo's own look: the check couldn't run (%s)" % repr(e)[:120])
    try:                                            # styles first (2026-11-14): one-off colours → colour styles (free code)
        import gslink
        pages_ = [p for p in (changed if changed is not None else [f.name for f in site.glob("*.html") if not f.name.startswith("_")])
                  if str(p).endswith(".html")]
        lk = gslink.check(site, pages_)
        if lk["new_colours"]: print("(new colour styles in the Style panel: %s)" % ", ".join(lk["new_colours"]), file=sys.stderr)
        turn_ = os.environ.get("GS_TURN_T0") or str(st.get("clock_start") or "")
        st_ = load(site)
        if lk["text_issues"] and st_.get("style_round") != turn_:       # one round per request, never a loop
            st_["style_round"] = turn_; save(site, st_)
            must += ["Text style: %s (make it: python3 /opt/gsws/gslink.py text <site folder> \"<name>\" size=… weight=…, put the class it "
                     "prints on the element and remove the hand-set values)" % x for x in lk["text_issues"][:6]]
    except Exception as e: print("(styles first: %s)" % repr(e)[:160], file=sys.stderr)
    if changed is not None:                                   # only what this request touched (a page, or the whole look)
        must = [x for x in must if any(pg in x for pg in changed) or x.startswith(("Theme:", "SEO site:"))]
    # even spacing + headings of at most 3 lines (2026-11-12) on the pages this build or change made: new pages built
    # after the home page and later changes get the same rules. Spacing is code (free); a long heading gets ONE AI round
    # per request, then the site goes on as it is (never a loop).
    scope = [p for p in (changed or [f.name for f in site.glob("*.html") if not f.name.startswith("_")])
             if (site / p).exists() and str(p).endswith(".html")]
    # 2026-11-12: a one-section change that also touched 11 legal pages (one script line each) measured all 12 at 3 widths,
    # twice (~8 min). The page the request is about comes first (scope.json, set by the builder); at most 3 pages.
    try: asked_pages = [x for x in json.loads((site / ".grayskills" / "scope.json").read_text()).get("pages") or [] if x in scope]
    except Exception: asked_pages = []
    rest = sorted((x for x in scope if x not in asked_pages), key=lambda x: (x != "index.html", -(site / x).stat().st_mtime))
    scope = (asked_pages or (asked_pages + rest))[:3]
    try: page_build = bool(json.loads((site / ".grayskills" / "scope.json").read_text()).get("next"))
    except Exception: page_build = False
    if scope and not must and (changed is None or page_build):
        # spacing only when pages are BUILT (first build, "Build the … page next"), never on a later change to a finished
        # site (2026-11-12: a tab change on Mailzo got a 123px gap the customer couldn't remove)
        try:
            import gsspace
            gsspace.even(site, scope)
        except Exception as e: print("(even spacing: %s)" % repr(e)[:160], file=sys.stderr)
        try:
            import gspagecheck
            turn = os.environ.get("GS_TURN_T0") or str(st.get("clock_start") or "")
            st_ = load(site)
            if st_.get("heading_round") != turn and (changed is None or page_build):   # never on a later change: the
                # customer may have typed those headings in the editor themselves (2026-11-12 loophole review)
                heads = [x for x in gspagecheck.long_headings(site, scope) if "the customer wrote these exact words" not in x]
                if heads:
                    st_["heading_round"] = turn; save(site, st_)
                    return ["Heading: " + x for x in heads]
        except Exception as e: print("(heading check: %s)" % repr(e)[:160], file=sys.stderr)
    if must: return must
    if (site / ".grayskills" / "unique.json").exists():       # 2026-11-09: sections left out are deleted, not kept hidden
        try:
            import gsshuffle
            d = gsshuffle.drop_hidden(site)
            if d["deleted"]: print("Removed the sections this site doesn't use: %s" % ", ".join(d["deleted"]))
        except Exception as e: print("(clean-up of unused sections: %s)" % repr(e)[:160], file=sys.stderr)
    st = load(site)
    st.update(step="handed-over", progress=100, ux_done=list(dict.fromkeys((st.get("ux_done") or []) + ["director", "ready"])))
    st.setdefault("times", {})["handover"] = time.strftime("%Y-%m-%d %H:%M:%S")
    save(site, st)
    try:
        if gstplbuild.is_tplbuild(site): gstplbuild.clock_line(site, "handover"); gstplbuild.timing(site)
    except Exception as e: print("(timing: %s)" % repr(e)[:120], file=sys.stderr)
    return []


if __name__ == "__main__":
    a = sys.argv[1:]
    if len(a) < 2 or a[0] not in ("start", "step", "finish"): sys.exit(__doc__)
    if a[0] == "start":
        n = int(a[a.index("--pages") + 1]) if "--pages" in a else 1
        start(a[1], n); print("Started. Next: the style guide (theme.css), then `gsquick.py step %s style`." % a[1])
    elif a[0] == "step":
        if len(a) < 3: sys.exit(__doc__)
        step(a[1], a[2]); print("OK: %s done." % a[2])
    else:
        left = finish(a[1])
        if left:
            print("Not ready yet. Fix every line, then run finish again:\n" + "\n".join("- " + x for x in left)); sys.exit(1)
        print("HANDED OVER. Tell the customer in one or two plain sentences that their site is ready in the builder.")
