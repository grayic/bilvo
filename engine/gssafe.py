"""One HTML sanitiser for everything that comes from outside (imported pages, imported SVGs, CMS rich text from a
spreadsheet or the on-page editor) — security review 2026-10-24. A DOM walk, not regexes: no scripts, no event handlers,
no javascript:/vbscript:/data: links (after entities, control characters and whitespace are taken out), no SVG
animation that can set a link, no <style> inside SVG/MathML (browsers parse markup there)."""
import html, re

URL_ATTRS = {"href", "src", "action", "formaction", "xlink:href", "poster", "data", "background", "cite", "longdesc",
             "manifest", "icon", "srcset", "ping", "lowsrc", "dynsrc", "codebase", "archive", "usemap", "itemtype"}
DROP_TAGS = {"script", "noscript", "object", "embed", "applet", "frame", "frameset", "portal", "base", "foreignobject",
             "animate", "set", "animatemotion", "animatetransform", "handler", "listener", "discard"}
BAD = re.compile(r"^(javascript|vbscript|livescript|mocha|data|file|filesystem|blob|about|jar):", re.I)
RICH_TAGS = {"b", "strong", "i", "em", "u", "s", "a", "br", "p", "div", "ul", "ol", "li", "span", "h1", "h2", "h3", "h4", "h5", "h6",
             "blockquote", "img", "figure", "figcaption", "hr", "code", "pre", "sub", "sup", "small", "mark"}
RICH_ATTRS = {"a": {"href", "title", "target", "rel", "class"}, "img": {"src", "alt", "width", "height", "title", "class"}}
RICH_MAX = 600_000                            # longest rich text read (markup, before cleaning)
RICH_ANY = {"class"}                         # the site's own text styles stay (a style= attribute never does)


def bad_url(v, allow_data_image=False):
    """True for a link that could run code, however it is written (java&#x09;script:, &#106;avascript:, spaces…)."""
    s = html.unescape(html.unescape(str(v or "")))
    s = re.sub(r"[\x00-\x20\x7f-\x9f]+", "", s)
    if allow_data_image and re.match(r"(?i)^data:image/(png|jpe?g|gif|webp|avif);", s): return False
    return bool(BAD.match(s))


def clean_tree(soup):
    """Make a parsed document (BeautifulSoup) safe in place."""
    from bs4.element import Comment, CData, Declaration, ProcessingInstruction, Doctype
    for n in list(soup.find_all(string=lambda x: isinstance(x, (Comment, CData, Declaration, ProcessingInstruction)) and not isinstance(x, Doctype))):
        n.extract()                           # comments / CDATA / <!…> can hide markup a browser reads (security review 2)
    for t in list(soup.find_all(True)):
        if getattr(t, "decomposed", False) or t.attrs is None: continue
        name = (t.name or "").lower().split(":")[-1]
        if name in DROP_TAGS: t.decompose(); continue
        if name == "style" and t.find_parent(lambda x: (x.name or "").lower().split(":")[-1] in ("svg", "math")): t.decompose(); continue
        for a in list(t.attrs):
            al = a.lower()
            if al.startswith("on") or al in ("srcdoc", "nonce", "integrity", "ping", "formaction") or al.split(":")[-1] == "href" and bad_url(t.attrs[a]):
                del t[a]; continue
            if al in URL_ATTRS:
                v = t.attrs[a]; v = " ".join(v) if isinstance(v, list) else v
                if al == "srcset": parts = [p.strip().split(" ")[0] for p in str(v).split(",")]
                else: parts = [v]
                if any(bad_url(p, allow_data_image=al in ("src", "srcset")) for p in parts): del t[a]
            elif al == "style" and re.search(r"(?i)(expression\s*\(|javascript:|vbscript:|-moz-binding|behavior\s*:)", html.unescape(str(t.attrs[a]))):
                del t[a]
    return soup


YT = re.compile(r"^(?:https?://)?(?:www\.|m\.)?(?:youtube(?:-nocookie)?\.com/(?:watch\?(?:.*&)?v=|embed/|shorts/|live/|v/)|youtu\.be/)([A-Za-z0-9_-]{11})")
RT_W = {"25", "50", "75", "100"}
TA_OK = {"p", "h1", "h2", "h3", "h4", "h5", "h6", "blockquote", "li", "ul", "ol", "div"}
RT_AL = {"center": "1.4em auto", "left": "1.4em auto 1.4em 0", "right": "1.4em 0 1.4em auto"}


def rt_box(style):
    """max-width + margin (left / centre / right) of a photo or video, rebuilt from the few forms the builder writes."""
    st = str(style or "")
    w = (re.search(r"max-width:\s*(\d+)%", st) or [None, "100"])[1]
    p = ((re.search(r"margin:\s*([^;]+)", st) or [None, ""])[1]).split()
    r = p[1] if len(p) >= 2 else (p[0] if p else ""); l = p[3] if len(p) == 4 else r
    zero = lambda v: bool(re.match(r"^0(px|em|%)?$", v or ""))
    al = "right" if l == "auto" and zero(r) else "left" if r == "auto" and zero(l) else "center"
    return "max-width:%s%%;margin:%s" % (w if w in RT_W else "100", RT_AL[al])


def rt_media(soup, t):
    """A photo or YouTube video in CMS rich text → its one fixed safe form (the builder writes the same), or None."""
    from bs4 import BeautifulSoup
    if t.name == "figure" and "gs-rt-video" in (t.get("class") or []):
        f = t.find("iframe"); m = YT.match(str(f.get("src") or "")) if f else None
        if not m: return None
        h = ('<figure class="gs-rt-video" style="' + rt_box(t.get("style")).replace("%", "%%") + '"><iframe src="https://www.youtube-nocookie.com/embed/%s" title="YouTube video" '
             'style="display:block;width:100%%;aspect-ratio:16/9;height:auto;border:0;border-radius:12px" allow="accelerometer; clipboard-write; '
             'encrypted-media; gyroscope; picture-in-picture; web-share" allowfullscreen loading="lazy" referrerpolicy="strict-origin-when-cross-origin"></iframe></figure>') % m.group(1)
    else:
        im = t if t.name == "img" else t.find("img")
        src = str((im.get("src") if im else "") or "").strip()
        if not src or bad_url(src) or not (re.match(r"^https://[^\s\"'<>]+$", src) or re.match(r"^[\w][\w./-]*$", src) and ".." not in src): return None
        own = t.name == "img" and (t.get("class") or t.find_parent("figure", class_=re.compile(r"^w-richtext")) is not None)
        if own:                                  # an imported site's own picture (its classes style it): kept plain, no box
            cls = " ".join(c for c in (t.get("class") or []) if re.fullmatch(r"[\w-]{1,60}", c))
            m = BeautifulSoup('<img src="%s" alt="%s"%s>' % (html.escape(src), html.escape(str(im.get("alt") or "")),
                                                              ' class="%s"' % cls if cls else ""), "html.parser").find("img")
            for a in ("width", "height"):
                if re.fullmatch(r"\d{1,5}", str(t.get(a) or "")): m[a] = t[a]
            return m
        h = '<figure class="gs-rt-img" style="%s"><img src="%s" alt="%s" style="display:block;width:100%%;height:auto;border-radius:12px"></figure>' % (
            rt_box(t.get("style")), html.escape(src), html.escape(str(im.get("alt") or "")))
    return BeautifulSoup(h, "html.parser").find("figure")


def clean_rich(v):
    """CMS rich text: only simple formatting tags, links, pictures and YouTube videos (one fixed form), nothing else."""
    from bs4 import BeautifulSoup
    # (an article with code examples is long markup: 60,000 cut a real imported post in half, 2026-11-08 — Koinju)
    soup = BeautifulSoup(str(v or "")[:RICH_MAX], "html.parser")
    ok = set()                                            # the figures rebuilt here (by identity: nothing in the input can claim it)
    for t in list(soup.find_all(lambda x: x.name == "img" or x.name == "figure" and set(x.get("class") or []) & {"gs-rt-img", "gs-rt-video"})):
        if getattr(t, "decomposed", False) or t.parent is None: continue
        m = rt_media(soup, t)
        if m: ok.add(id(m)); t.replace_with(m)
        else: t.decompose()
    clean_tree(soup)
    for t in list(soup.find_all(True)):
        if getattr(t, "decomposed", False) or t.attrs is None: continue
        if id(t) in ok or any(id(x) in ok for x in t.parents): continue      # a photo / video rebuilt above
        if t.name not in RICH_TAGS:
            if t.name in ("style", "iframe", "form", "input", "button", "textarea", "select", "svg", "math", "template"): t.decompose()
            else: t.unwrap()
            continue
        keep = RICH_ATTRS.get(t.name, RICH_ANY)
        ta = re.search(r"text-align:\s*(center|right)\b", str(t.get("style") or ""))       # text alignment: centre / right only
        for a in list(t.attrs):
            # the builder's own effect marks on words (a "Fill in" heading inside a CMS item): only their plain forms
            if a == "data-gs-fx" and re.fullmatch(r"[a-z0-9 -]{1,80}", str(t.get(a) or "")): continue
            if a == "data-gs-id" and re.fullmatch(r"[a-z0-9_-]{1,40}", str(t.get(a) or "")): continue
            if a not in keep: del t[a]
        if ta and t.name in TA_OK: t["style"] = "text-align:" + ta.group(1)
        if t.name == "a" and t.get("target") == "_blank": t["rel"] = "noopener"
    return str(soup).strip()


def clean_svg(data):
    """An SVG file made safe: parsed (no DOCTYPE / entities), dangerous elements and attributes dropped by their local
    name (so x:script and self-closing scripts go too). None when it can't be read safely."""
    import xml.etree.ElementTree as ET
    if re.search(rb"<!DOCTYPE|<!ENTITY", data, re.I) or len(data) > 5 << 20: return None
    try: root = ET.fromstring(data)
    except Exception: return None
    local = lambda tag: str(tag).rsplit("}", 1)[-1].split(":")[-1].lower()
    def walk(el):
        for c in list(el):
            if local(c.tag) in DROP_TAGS or local(c.tag) == "style" and re.search(r"(?i)(javascript:|expression\(|@import|url\(\s*['\"]?\s*(?!#))", c.text or ""):
                el.remove(c); continue
            walk(c)
        for a in list(el.attrib):
            la = local(a)
            if la.startswith("on") or (la in URL_ATTRS or la == "href") and bad_url(el.attrib[a], allow_data_image=True): del el.attrib[a]
    if local(root.tag) != "svg": return None
    walk(root)
    ET.register_namespace("", "http://www.w3.org/2000/svg"); ET.register_namespace("xlink", "http://www.w3.org/1999/xlink")
    return ET.tostring(root)
