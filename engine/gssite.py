"""Bilvo site tools, in one command, for the AI and for the builder.

  python3 /opt/gsws/gssite.py check  <site>   CMS + theme + SEO report (exit 1 when something must be fixed)
  python3 /opt/gsws/gssite.py finish <site>   build the CMS, photos → WebP, link every color/font to theme.css, apply the
                                              safe SEO fixes, match the Unsplash photos (shown + published as Unsplash links)
"""
import json, re, sys
from pathlib import Path

import gscms, gsparts, gsphotos, gsseo, gstheme


TAG = re.compile(r'<[a-zA-Z][^<>]*\sdata-gs-id=["\']([\w-]+)["\'][^<>]*>')


def scope_edits(site):
    """Visual-editor edits target a class of their own (.gse-<id>), so a change in one section only touches that
    section: the skill's per-section review keys then stay valid for every other section. Older edits used an
    attribute selector, which the review counts against every section; move them over."""
    n = 0
    for f in site.rglob("*.html"):
        if any(x.startswith(".") for x in f.relative_to(site).parts) or f.is_symlink(): continue   # never write through a link (security review 2026-10-22)
        html = f.read_text(errors="ignore")
        def add(m):
            nonlocal n
            tag, cls = m.group(0), "gse-" + m.group(1)
            if re.search(r'\sclass=["\'][^"\']*\b%s\b' % re.escape(cls), tag): return tag
            n += 1
            if re.search(r'\sclass=["\']', tag): return re.sub(r'(\sclass=["\'])', r'\g<1>' + cls + " ", tag, count=1)
            return re.sub(r'(\sdata-gs-id=)', lambda x: ' class="%s"' % cls + x.group(1), tag, count=1)
        new = TAG.sub(add, html)
        if new != html: f.write_text(new)
    css = site / "gs-edits.css"
    if css.exists():
        t = css.read_text(); t2 = re.sub(r'\[data-gs-id="([\w-]+)"\]', r".gse-\1", t)
        if t2 != t: css.write_text(t2); n += 1
    return n


STAMP_ANY = re.compile(r'\s*<meta\b(?=[^>]*\bname=["\']grayskills["\'])[^>]*>')


def tidy_stamps(site, keep=None):
    """One Bilvo check stamp per page, in the exact form the skill writes and replaces (<meta name="grayskills"
    content="…"> right after <head>), and no stray </meta>. An HTML re-save flipped the attribute order, so the skill
    stopped recognising its old stamp and added a new one every check: pages grew a pile of stamps and looked changed
    after every request, which re-ran every check on every page (2026-10-22, "build is taking longer")."""
    n = 0
    for f in site.rglob("*.html"):
        if any(x.startswith(".") for x in f.relative_to(site).parts) or f.is_symlink(): continue
        html = f.read_text(errors="ignore")
        stamps = STAMP_ANY.findall(html)
        new = html.replace("</meta>", "")
        if stamps:
            m = re.search(r'\bcontent=["\']([^"\']*)', stamps[0])
            new = STAMP_ANY.sub("", new)
            new = re.sub(r"(<head[^>]*>)", lambda h: h.group(1) + '\n  <meta name="grayskills" content="%s">' % (m.group(1) if m else ""), new, count=1, flags=re.I)
        if new != html:
            if keep: keep(f)
            f.write_text(new); n += 1
    return n


def finish(site, keep=None, lock=None):
    out = {"parts": gsparts.auto(site)}                   # shared header / footer / CTA first: CMS detail pages copy templates
    out["cms"] = gscms.build(site) if gscms.schema(site) else None
    out["edits"] = scope_edits(site)
    out["webp"] = gsphotos.webp(site, keep=keep, lock=lock)   # before SEO, so image sizes are read from the WebP files
    try:                                                  # words' looks typed into style="…" → a class (free; 2026-11-10)
        import gseditable
        out["words"] = gseditable.fix_inline(site, keep=keep)
    except Exception as e: out["words"] = {"error": repr(e)[:200]}
    out["theme"] = gstheme.adopt(site, keep=keep)         # …then every typed-in colour is linked to theme.css
    out["seo"] = gsseo.fix(site, keep=keep)
    out["share"] = gsphotos.share_jpg(site, keep=keep)
    try: out["photos"] = {**gsphotos.scan(site), **gsphotos.resolve(site)}
    except Exception as e: out["photos"] = {"error": repr(e)[:200]}     # photos then simply stay plain files
    out["stamps"] = tidy_stamps(Path(site), keep=keep)                  # last: after every step that re-saves pages
    return out


def check(site, quick=False, pages=None):
    """quick: a change to a finished site — the shared parts were just built by the caller (gsquick finish), not again."""
    seo = gsseo.check(site)
    cms = gscms.check(site) if gscms.schema(site) else []
    if not quick:
        try: gsparts.auto(site)                             # the builder makes the shared parts itself, then checks
        except Exception as e: cms.append("Parts: could not make the shared parts (%s)" % repr(e)[:120])
    cms += ["Parts: " + x for x in gsparts.check(site)]     # one header, footer and CTA for every page (2026-10-23)
    # repeated content must be a CMS collection (2026-10-23): a must-fix, like a broken collection
    cms += ["%s: %d %s are hard-coded. Make them a CMS collection (see \"Dynamic content goes in the Bilvo CMS\")" % (pg, n, kind)
            for pg, kind, n in gscms.repeats(site)]
    # styling the builder can't reach or link to the theme (2026-11-10, Mailzo's "No catch." highlighter): a must-fix
    try:
        import gseditable
        theme = gstheme.check(site) + ["Not editable in the builder: " + x for x in gseditable.check(site, pages if quick else None)]
    except Exception as e: theme = gstheme.check(site) + ["Editable check could not run (%s)" % repr(e)[:100]]
    # hand-made versions of the builder's own features (2026-11-14: a price switch made of show/hide clicks)
    try:
        import gsfeatures
        builtin = [x["msg"] for x in gsfeatures.check_site(site, pages if quick else None) if x["level"] == "must"]
    except Exception as e: builtin = []; print("(built-in feature check: %s)" % repr(e)[:120], file=sys.stderr)
    return {"cms": cms, "theme": theme, "seo": seo, "builtin": builtin}


if __name__ == "__main__":
    if len(sys.argv) < 3 or sys.argv[1] not in ("check", "finish"): sys.exit(__doc__)
    s = Path(sys.argv[2]).resolve()
    if sys.argv[1] == "finish": print(json.dumps(finish(s)))
    else:
        r = check(s)
        lines = ["CMS: " + x for x in r["cms"]] + ["Theme: " + x for x in r["theme"]] + ["Built-in: " + x for x in r.get("builtin") or []]
        for rel, pg in r["seo"]["pages"].items():
            lines += ["SEO %s: %s" % (rel, x) for x in pg["errors"]]
            lines += ["SEO %s (should): %s" % (rel, x) for x in pg["warnings"]]
        lines += ["SEO site: " + x for x in r["seo"]["site"]["errors"]] + ["SEO site (should): " + x for x in r["seo"]["site"]["warnings"]]
        must = len(r["cms"]) + r["seo"]["summary"]["errors"] + len(r.get("builtin") or [])
        print("\n".join(lines) or "ALL OK"); print("SEO score %d · %d must-fix" % (r["seo"]["summary"]["score"], must))
        sys.exit(1 if must else 0)
