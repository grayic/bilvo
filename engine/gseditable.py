#!/usr/bin/env python3
"""Decoration on words must stay editable in the builder (2026-11-10, Mailzo: "No catch." had a green highlighter
the builder could not select — "whatever AI creates must not be hard coded like this. Everything must be editable").

The builder edits a styled word or phrase when it is a real element inside the text (`<span class="hl">No catch.</span>`)
whose look is plain properties on that element: background colour or one simple gradient, colour, gradient letters
(background-clip: text), text-decoration, a bottom border, padding, radius — colours from the theme (var(--gs-…)).
This check finds the decoration it can NOT edit, so the AI fixes it before the handover:

  pseudo     a highlight / underline / marker drawn across words with ::before / ::after in a typed-in colour
  letter     ::first-letter / ::first-line styling (not an element: nothing to click)
  (a gradient sized or moved under words is fine: the builder's "More from the design" rows edit background-size / -position)
  (typed-in colours are the theme check's job: gstheme / gspagecheck, and the handover links them to theme.css)
  inline     a style="…" on words (colours, backgrounds, decoration typed into the page)
  svg        an SVG or picture drawn behind words as a stroke / scribble (not editable as words)

  python3 /opt/gsws/gseditable.py <site folder>     → the list (exit 1 when something must be fixed)
  python3 /opt/gsws/gseditable.py fix <site folder> → the free repair: style="…" on words moved onto classes

Cost (2026-11-10): the handover repairs what code can for free — this file's fix_inline, then gstheme.adopt links every
typed-in colour (highlight marks included) to theme.css — so only what code can't repair (::first-letter / ::first-line,
a drawn SVG stroke) is left for the AI, which is rare.
No browser, no network: reads the site's HTML and CSS files only.
"""
import json, re, sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).parent))
import gshtml                                     # the real end of <head> (a style block for pages without their own sheet)

WORD_TAGS = {"span", "em", "strong", "mark", "b", "i", "u", "s", "small", "cite", "q", "code", "del", "ins", "sup", "sub"}
HOSTS = {"h1", "h2", "h3", "h4", "h5", "h6", "p", "li", "a", "button", "blockquote", "figcaption", "label", "dt", "dd", "td", "th"}
PAINT = re.compile(r"^(background(-color|-image|-clip|-size|-position|-repeat|-origin)?|-webkit-background-clip|border(-bottom|-top)?(-color|-width)?|box-shadow|text-decoration(-color|-line|-thickness)?|"
                   r"text-underline-offset|-webkit-text-fill-color|-webkit-text-stroke(-color)?|color|outline)$")
LITERAL = re.compile(r"#[0-9a-f]{3,8}\b|\b(rgba?|hsla?|oklch|oklab|lab|lch)\(|\b(red|green|blue|yellow|orange|purple|pink|black|white|gr[ae]y|gold|teal|navy|lime|cyan|magenta)\b", re.I)
SKIP_DIRS = {".grayskills", "node_modules", "_gs-part", ".git"}


def _pages(site):
    for f in sorted(Path(site).rglob("*.html")):
        if any(p in SKIP_DIRS or p.startswith("_") for p in f.relative_to(site).parts): continue
        yield f


def _css_files(site):
    for f in sorted(Path(site).rglob("*.css")):
        if any(p in SKIP_DIRS for p in f.relative_to(site).parts) or f.name in ("gs-edits.css",): continue
        yield f


def _rules(css):
    """(selector, declarations) for every plain rule, @media / @supports blocks opened up."""
    css = re.sub(r"/\*.*?\*/", "", css, flags=re.S)
    out, i, n = [], 0, len(css)
    while i < n:
        j = css.find("{", i)
        if j < 0: break
        head = css[i:j].strip()
        depth, k = 1, j + 1
        while k < n and depth:
            if css[k] == "{": depth += 1
            elif css[k] == "}": depth -= 1
            k += 1
        body = css[j + 1:k - 1]
        if head.startswith("@"):
            if re.match(r"@(media|supports|container|layer)\b", head): out += _rules(body)
        elif head: out.append((head, body))
        i = k
    return out


def _decls(body):
    d = {}
    for part in body.split(";"):
        if ":" in part:
            k, v = part.split(":", 1); d[k.strip().lower()] = v.strip()
    return d


def _word_marks(site, only=None):
    """Classes and tags used on words inside text (h1–h6, p, li, a, button…), and inline-style faults found on the way.
    only: those pages (a change to a finished site, 2026-11-12: all 56 Mailzo pages took ~5 s on every small edit)."""
    from bs4 import BeautifulSoup
    classes, tags, inline, svg = set(), set(), [], []
    pages_ = [Path(site) / p for p in only if (Path(site) / p).is_file()] if only else _pages(site)
    for f in pages_:
        rel = f.relative_to(site).as_posix()
        try: soup = BeautifulSoup(f.read_text(errors="ignore"), "html.parser")
        except Exception: continue
        for host in soup.find_all(HOSTS):
            for w in host.find_all(WORD_TAGS):
                if not w.get_text(strip=True): continue
                classes.update(w.get("class") or []); tags.add(w.name)
                st = w.get("style") or ""
                bad = [k for k, v in (x.split(":", 1) for x in st.split(";") if ":" in x)
                       if (PAINT.match(k.strip().lower()) or k.strip().lower() == "background") and "url(" not in v.lower()]   # a photo: "More from the design" shows it
                if bad: inline.append("%s: \"%s\" has its look typed into style=\"…\" (%s)" % (rel, w.get_text(" ", strip=True)[:40], ", ".join(sorted(set(k.strip() for k in bad)))))
                # a stroke / scribble drawn as an SVG or picture beside the words, inside the same word piece
                pic = w.find(["svg", "img"])
                drawn = re.compile(r"underline|scribble|squiggle|stroke|marker|highlight|swash|brush|circle|doodle", re.I)
                if pic is not None and host.name in ("h1", "h2", "h3", "h4", "h5", "h6", "p") and \
                        (drawn.search(" ".join(w.get("class") or [])) or drawn.search(" ".join(pic.get("class") or []))):
                    svg.append("%s: \"%s\" has a drawn %s on it" % (rel, w.get_text(" ", strip=True)[:40], "SVG" if pic.name == "svg" else "picture"))
    return classes, tags, inline, svg


def _targets_word(sel, classes, tags):
    """The selector's last part is a word piece: one of its classes, or a word tag inside a text element (h2 em)."""
    last = re.split(r"\s*[>+~]\s*|\s+", sel.strip())[-1]
    last = re.sub(r"::?[a-z-]+(\([^)]*\))?", "", last)          # pseudo parts off
    if any(c in classes for c in re.findall(r"\.([\w-]+)", last)): return True
    tag = re.match(r"^([a-z0-9]+)", last)
    if tag and tag.group(1) in tags and tag.group(1) in WORD_TAGS:
        before = sel.strip()[: -len(last)] if sel.strip().endswith(last) else ""
        return bool(re.search(r"\b(h[1-6]|p|li|a|button|blockquote|label)\b|\.[\w-]+", before)) or tag.group(1) == "mark"
    return False


def check(site, only=None):
    site = Path(site)
    classes, tags, inline, svg = _word_marks(site, only)
    found = []
    for f in _css_files(site):
        rel = f.relative_to(site).as_posix()
        try: rules = _rules(f.read_text(errors="ignore"))
        except Exception: continue
        for head, body in rules:
            d = _decls(body)
            paints = {k: v for k, v in d.items() if PAINT.match(k) or k == "background"}
            for sel in [s.strip() for s in head.split(",") if s.strip()]:
                pseudo = re.search(r"::?(before|after)\b", sel, re.I)
                letter = re.search(r"::?(first-letter|first-line)\b", sel, re.I)
                if letter and paints:
                    found.append("letter %s: `%s` styles part of the words through ::%s — wrap those letters in a <span> with a class instead" % (rel, sel, letter.group(1).lower()))
                    continue
                if not _targets_word(sel, classes, tags): continue
                if pseudo:
                    # A mark laid ACROSS the words (left + right, inset, or a % width) — a highlighter, underline or brush stroke. The
                    # builder reaches it (the word is a layer; its Decorations show colour / strength / show-hide), so it is fine
                    # when its colours are the theme's: a colour typed in there stays out of the site's Style panel. Small dots and
                    # icons before a label are left alone (Decorations edits them like any element's).
                    across = ("left" in d and "right" in d) or "inset" in d or re.search(r"(\d{2,3}%|calc\()", d.get("width", "")) is not None
                    typed = [k for k, v in paints.items() if k.startswith(("background", "border", "box-shadow", "text-decoration")) and LITERAL.search(v) and "var(" not in v]
                    if across and "content" in d and typed:
                        found.append("pseudo %s: `%s` draws a mark on words with ::%s in a typed-in colour (%s) — use the theme's var(--gs-…), "
                                     "or better: style the word's own element (background or a simple linear-gradient, text-decoration, "
                                     "border-bottom)" % (rel, sel, pseudo.group(1).lower(), ", ".join(sorted(typed))))
                    continue
    found += ["inline " + x + " — move it into the stylesheet on the word's class" for x in inline]
    found += ["svg " + x + " — draw the mark with the word's own CSS (background gradient / text-decoration / border-bottom) instead" for x in svg]
    return list(dict.fromkeys(found))[:30]



# ---------------- free repairs (2026-11-10: "won't AI cost increase?" → the builder fixes what code can, no AI turn) ----------------
INLINE_TAG = re.compile(r"<(%s)\b([^<>]*?)\sstyle=(\"[^\"]*\"|'[^']*')([^<>]*)>" % "|".join(sorted(WORD_TAGS)), re.I)


# stylesheets the builder writes itself, whole: a rule added to one would be wiped the next time it is written (the owner
# 2026-11-20, an imported site: the orange words of 10 pages turned white — their colour went into theme-links.css, and the theme
# step right after wrote that file again). gs-edits.css is the editor's own list.
GENERATED = re.compile(r"(^|/)(theme|gs-edits|theme-links|theme-sizes|type|palette|gs-style|gs-tokens)\.css$")


def _target_css(site, page_text):
    """The page's own stylesheet for moved styles: its first local one that the builder doesn't write itself."""
    for href in re.findall(r"<link\b[^>]*rel=[\"']?stylesheet[^>]*>", page_text, re.I):
        m = re.search(r"href=[\"']([^\"'?#]+)", href)
        if not m or re.match(r"[a-z]+:|//", m.group(1)) or GENERATED.search(m.group(1)): continue
        f = (Path(site) / m.group(1).lstrip("/")).resolve()
        if f.is_file() and Path(site).resolve() in f.parents: return f
    return None


def fix_inline(site, keep=None, only=None):
    """Looks typed into style="…" on words move onto a class of their own in the page's stylesheet (custom properties such as
    --i stay inline). The selector is span.gsw-x:not(#gs-w):not(#gs-w): strong enough to keep the look the inline style had
    over the site's own rules, and the builder's own edits (!important) still win. Runs before the theme step, which then links the colours to theme.css.
    → {"moved": n, "pages": [...]}"""
    import hashlib
    site = Path(site); moved, pages = 0, []
    # every HTML file, also the shared parts' masters (parts/…) and CMS / template sources (_…): `gsparts.build` rewrites the
    # pages from those, so fixing only the pages would come back on the next build. A file without its own stylesheet link
    # (a part, a template) writes into the home page's stylesheet, which every page links.
    files = [f for f in sorted(site.rglob("*.html")) if not any(x in (".grayskills", "node_modules", ".git") for x in f.relative_to(site).parts)]
    if only is not None: files = [f for f in files if f.resolve() in {Path(x).resolve() for x in only}]
    home = site / "index.html"
    default_css = _target_css(site, home.read_text(errors="ignore")) if home.exists() else None
    for f in files:
        text = f.read_text(errors="ignore"); css_f = _target_css(site, text)
        in_page = css_f is None and gshtml.has_head_end(text)      # no stylesheet of its own: a style block in the page itself
        if css_f is None and not in_page: css_f = default_css       # a part / fragment: the home page's own stylesheet
        if css_f is None and not in_page: continue                  # nowhere safe: the look stays where it is
        rules = []
        def sub(m):
            nonlocal moved
            tag, before, q, after = m.group(1), m.group(2), m.group(3), m.group(4)
            decl = [x.strip() for x in q[1:-1].split(";") if ":" in x]
            # a picture path (url(…)) stays inline: it is relative to the page, and the stylesheet may sit elsewhere
            look = [x for x in decl if (PAINT.match(x.split(":", 1)[0].strip().lower()) or x.split(":", 1)[0].strip().lower() == "background") and "url(" not in x.lower()]
            if not look: return m.group(0)
            rest = [x for x in decl if x not in look]
            # no !important: it would beat the builder's own edits (.gse-… !important) and lock the look again
            body = "; ".join(re.sub(r"\s*!\s*important\s*$", "", x, flags=re.I) for x in look)
            cls = "gsw-" + hashlib.sha1(body.encode()).hexdigest()[:6]
            # as strong as the inline style was against the site's own rules (two ids' worth via :not(#…)), weaker than any edit
            rules.append("%s.%s:not(#gs-w):not(#gs-w) { %s; }" % (tag.lower(), cls, body))
            attrs = before + after
            cm = re.search(r"\sclass=([\"'])(.*?)\1", attrs)
            attrs = attrs.replace(cm.group(0), ' class="%s %s"' % (cm.group(2), cls), 1) if cm else attrs + ' class="%s"' % cls
            moved += 1
            return "<%s%s%s>" % (tag, attrs, (' style="%s"' % "; ".join(rest)) if rest else "")
        new = INLINE_TAG.sub(sub, text)
        if new == text: continue
        if in_page:
            add = [r for r in dict.fromkeys(rules) if r.split(" {")[0] not in new]
            if keep: keep(f)
            if add:
                blk = re.search(r"(<style data-gs-words[^>]*>)(.*?)(</style>)", new, re.S)
                if blk: new = new[:blk.end(2)] + "\n" + "\n".join(add) + new[blk.end(2):]
                else: new = gshtml.before_head_end(new, "<style data-gs-words>\n/* words' own looks, moved from style=\"…\" so the editor can change them */\n" + "\n".join(add) + "\n</style>\n")
            f.write_text(new); pages.append(f.relative_to(site).as_posix()); continue
        css = css_f.read_text(errors="ignore")
        add = [r for r in dict.fromkeys(rules) if r.split(" {")[0] not in css]
        if keep: keep(f); keep(css_f)
        if add: css_f.write_text(css.rstrip() + "\n/* words' own looks, moved from style=\"…\" by the builder so the editor can change them */\n" + "\n".join(add) + "\n")
        f.write_text(new); pages.append(f.relative_to(site).as_posix())
    return {"moved": moved, "pages": pages}

if __name__ == "__main__":
    if len(sys.argv) < 2: sys.exit(__doc__)
    if sys.argv[1] == "fix" and len(sys.argv) > 2: print(json.dumps(fix_inline(sys.argv[2]))); sys.exit(0)
    r = check(sys.argv[1])
    print("\n".join(r) if r else "ALL OK: every decoration on words is editable in the builder")
    sys.exit(1 if r else 0)
