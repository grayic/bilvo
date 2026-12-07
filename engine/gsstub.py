"""Home first (2026-10-23): a multi-page site is built one page at a time, the home page first. Every planned page
that isn't built yet gets a placeholder ("stub") so the menu's links work: the home page's own <head> (styles, fonts,
favicon), the shared header, a short "coming soon" note and the shared footer, with <body data-gs-stub>. Every check,
review and the Design Director skip stubs; the builder lists them as the pages to build next.

  python3 /opt/gsws/gsstub.py <site folder>     a stub for every page in director-plan.md "## Pages" that has no file yet
"""
import html, json, re, sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).parent))
import gsparts  # noqa: E402


def planned(site):
    """[(name, file)] from director-plan.md "## Pages" ("- Our Maps (maps.html)"), home first."""
    try: t = (Path(site) / ".grayskills" / "director-plan.md").read_text(errors="ignore")
    except Exception: return []
    m = re.search(r"^## Pages\s*\n(.*?)(?=^## |\Z)", t, re.S | re.M)
    out = []
    for name, f in re.findall(r"^\s*[-*]\s*(.+?)\s*\(([\w./-]+\.html)\)", m.group(1) if m else "", re.M):
        name = re.sub(r"[*_`]", "", name).strip(" -—:")
        if f not in [x[1] for x in out]: out.append((name or f, f))
    return out


def is_stub(f):
    try:
        with open(f, "rb") as fh: return b"data-gs-stub" in fh.read(6000)
    except Exception: return False


def stub_html(site, name, rel, business):
    home = (Path(site) / "index.html").read_text(errors="replace")
    head = re.search(r"<head[^>]*>(.*?)</head>", home, re.S | re.I)
    head = head.group(1) if head else '<meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><link rel="stylesheet" href="theme.css">'
    # this page's own title, description and links; never the home page's JSON-LD
    head = re.sub(r"<script[^>]*application/ld\+json.*?</script>", "", head, flags=re.S | re.I)
    head = re.sub(r"<title>.*?</title>", "", head, flags=re.S | re.I)
    head = re.sub(r"<meta[^>]+(name=\"description\"|property=\"og:(title|description|url)\"|name=\"twitter:(title|description)\")[^>]*>", "", head, flags=re.I)
    head = re.sub(r"<link[^>]+rel=\"canonical\"[^>]*>", "", head, flags=re.I)
    t = html.escape(("%s · %s" % (name, business))[:80])
    d = html.escape(("%s at %s. This page is being designed and is coming soon; the home page has everything you need for now." % (name, business))[:160])
    head = ('<title>%s</title><meta name="description" content="%s"><link rel="canonical" href="/%s">'
            '<meta property="og:title" content="%s"><meta property="og:description" content="%s">' % (t, d, rel, t, d)) + head
    body_attrs = re.search(r"<body([^>]*)>", home, re.I)
    attrs = re.sub(r"\sdata-gs-stub(=\"[^\"]*\")?", "", body_attrs.group(1) if body_attrs else "")
    def piece(name, tag):
        """The shared piece: its component when there is one, else the home page's own element (same markup on every page)."""
        if (Path(site) / "parts" / (name + ".html")).exists(): return '<%s data-gs-part="%s"></%s>' % (tag, name, tag)
        m = re.search(r'<(%s)\b[^>]*data-gs-(?:section|part)="%s"[^>]*>.*?</\1>' % (tag, name), home, re.S | re.I)
        return m.group(0) if m else ""
    hdr = piece("header", "header")
    ftr = (piece("cta", "section") + "\n" + piece("footer", "footer")).strip()
    return ('<!doctype html>\n<html lang="en" data-gs-stub="1">\n<head>%s</head>\n<body%s data-gs-stub="1">\n%s\n<main>\n'
            '<section data-gs-section="coming-soon" class="gs-coming-soon" style="padding:18vh 6vw;text-align:center">'
            '<h1>%s</h1><p>This page is being designed. It\'s coming soon.</p><p><a href="index.html">Back to the home page</a></p>'
            '</section>\n</main>\n%s\n</body>\n</html>\n') % (head, attrs, hdr, html.escape(name), ftr)


def make(site):
    site = Path(site)
    if not (site / "index.html").exists(): sys.exit("Write the home page (index.html) first.")
    plan = planned(site)
    if len(plan) < 2: return []
    try: business = re.sub(r"\s+", " ", re.search(r"<title>(.*?)</title>", (site / "index.html").read_text(errors="replace"), re.S | re.I).group(1)).split(" · ")[-1].split(" | ")[-1].strip()
    except Exception: business = "us"
    made = []
    for name, rel in plan:
        f = site / rel
        if rel == "index.html" or f.exists(): continue
        f.parent.mkdir(parents=True, exist_ok=True)
        f.write_text(stub_html(site, name, rel, business)); made.append(rel)
    if made:
        try: gsparts.build(site)        # the real header and footer in every stub
        except Exception as e: print("(parts: %s)" % repr(e)[:120], file=sys.stderr)
    return made


def stubs(site):
    """[(name, file)] of the planned pages that are still placeholders, in plan order."""
    site = Path(site)
    return [(n, f) for n, f in planned(site) if (site / f).exists() and is_stub(site / f)]


if __name__ == "__main__":
    if len(sys.argv) < 2: sys.exit(__doc__)
    m = make(sys.argv[1])
    print(("Placeholders written: %s. Build only the home page now." % ", ".join(m)) if m else "No placeholders needed.")
