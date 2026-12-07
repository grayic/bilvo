"""Preview files the browser keeps (2026-11-14: "Preview loads in Bilvo builder is very slow still").

Every photo, stylesheet and script of a previewed page was sent with no-store, so each preview reload downloaded the whole
page again (Bilvo website home: ~3 MB of photos + CSS per load over a slow line). Now the preview page (never the editor's
copy, which is saved back) points at fingerprinted addresses: images/a.webp → _v/<tag>/images/a.webp, tag = the file's
size + change time. That address is kept by the browser for good; when the file changes the page points at a new tag, so
the preview is never stale. A request whose tag doesn't match the file now (an old page, or a url() inside a fingerprinted
stylesheet) is served fresh as before.
"""
import hashlib, posixpath, re
from pathlib import Path

# the builder's full-screen preview shows the page as soon as its first screen is ready (styles + the photos at the top),
# not after every photo and video further down (2026-11-14: "Still taking 6/7 sec to load")
SHOWN = '<script data-gs-shown>(function(){if(window.parent===window)return;var done=false,t1=0;function fire(){if(!done){done=true;parent.postMessage({gsw:"site",kind:"shown"},"*")}}function check(){if(done)return;if(document.readyState==="loading")return setTimeout(check,50);t1=t1||performance.now();var css=[].every.call(document.querySelectorAll(\'link[rel~="stylesheet"]\'),function(l){return l.sheet||l.media==="print"});var h=innerHeight*1.1;var top=[].filter.call(document.images,function(im){var r=im.getBoundingClientRect();return r.top<h&&r.bottom>0&&r.width>0&&im.loading!=="lazy"});if((css&&top.every(function(im){return im.complete}))||performance.now()-t1>1500)return requestAnimationFrame(function(){requestAnimationFrame(fire)});setTimeout(check,50)}check();addEventListener("load",fire)})();</script>'
KEEP = {"Cache-Control": "private, max-age=31536000, immutable"}
PREFIX = re.compile(r"^_v/([0-9a-f]{10})/(.+)$")
ATTR = re.compile(r"""(\s(?:src|href|poster|data-src)\s*=\s*)(["'])([^"'<>]{1,500})\2""", re.I)
SRCSET = re.compile(r"""(\s(?:srcset|imagesrcset|data-srcset)\s*=\s*)(["'])([^"'<>]{1,3000})\2""", re.I)
# (a style attribute as the browser writes it: url(&quot;images/a.webp&quot;) — the editor's saves keep the browser's text
# since 2026-12-06, so the quotes can be &quot; / &#39; as well as " / ')
URL = re.compile(r"""url\(\s*(&quot;|&#39;|["']?)((?:(?!&quot;|&#39;)[^"')\s]){1,500})\1\s*\)""", re.I)
SKIP = re.compile(r"^(?:[a-z][a-z0-9+.-]*:|//|/|#|\{\{|\$)", re.I)


# the real end of <head> (never inside a script / style / comment): gshtml.py, one rule for every tool (2026-11-15)
from gshtml import head_end, before_head_end


def tag(f):
    """The file's fingerprint: changes whenever the file does (size or change time)."""
    st = f.stat()
    return hashlib.sha1(("%d:%d" % (st.st_mtime_ns, st.st_size)).encode()).hexdigest()[:10]


def split(rel):
    """'_v/<tag>/images/a.webp' → ('images/a.webp', '<tag>'); anything else → (rel, None)."""
    m = PREFIX.match(rel or "")
    return (m.group(2), m.group(1)) if m else (rel, None)


def keep(f, want):
    """Headers for a fingerprinted request: kept for good only when the tag is this file's own."""
    try: return KEEP if want and tag(f) == want else None
    except OSError: return None


def page(html, rel, site, shown=True):
    """The preview page with its own files at fingerprinted addresses (pages, links to folders and outside files stay).
    shown=False: the editor's copy (2026-11-15: "page switching is still taking time" — every page opened in the
    builder downloaded all its stylesheets (~0.8 MB on the Bilvo site) and photos again); the editor strips the addresses
    before it saves (strip(), and the builder's own cleanTree)."""
    if re.search(r"<base\b", html, re.I): return html
    here = posixpath.dirname(rel)
    root = Path(site).resolve()
    seen = {}

    def fp(u):
        if not u or SKIP.match(u) or "\\" in u: return u
        path, q = re.match(r"^([^?#]*)(.*)$", u).groups()
        if not path or path.endswith("/") or path.lower().endswith((".html", ".htm")) or "." not in path.rsplit("/", 1)[-1]: return u
        if path in seen: return seen[path] + q if seen[path] else u
        out = ""
        try:
            res = posixpath.normpath(posixpath.join(here, path))
            f = (root / res).resolve()
            if not res.startswith(("..", "_v/")) and f.is_file() and root in f.parents:
                out = posixpath.relpath("_v/%s/%s" % (tag(f), res), here or ".")
        except (OSError, ValueError): out = ""
        seen[path] = out
        return out + q if out else u

    html = ATTR.sub(lambda m: m.group(1) + m.group(2) + fp(m.group(3).strip()) + m.group(2), html)
    html = SRCSET.sub(lambda m: m.group(0) if "data:" in m.group(3) else m.group(1) + m.group(2) + ", ".join(
        " ".join([fp(p.strip().split()[0])] + p.strip().split()[1:]) for p in m.group(3).split(",") if p.strip()) + m.group(2), html)
    html = URL.sub(lambda m: "url(%s%s%s)" % (m.group(1), fp(m.group(2)), m.group(1)), html)
    return before_head_end(html, SHOWN) if shown else html


STRIP = re.compile(r"(^|[^A-Za-z0-9_.-])_v/[0-9a-f]{10}/")


def strip(text):
    """A page the editor saves: its fingerprinted addresses back to the files' own (_v/<tag>/images/a.webp → images/a.webp)."""
    return STRIP.sub(r"\1", text) if text and "_v/" in text else text


def css(text, rel, site):
    """A fingerprinted stylesheet: the photos and fonts it points at fingerprinted too (else each came again every time)."""
    here = posixpath.dirname(rel); root = Path(site).resolve(); seen = {}

    def fp(u):
        if not u or SKIP.match(u) or "\\" in u: return u
        path, q = re.match(r"^([^?#]*)(.*)$", u).groups()
        if not path: return u
        if path in seen: return seen[path] + q if seen[path] else u
        out = ""
        try:
            res = posixpath.normpath(posixpath.join(here, path)); f = (root / res).resolve()
            if not res.startswith(("..", "_v/")) and f.is_file() and root in f.parents:
                out = posixpath.relpath("_v/%s/%s" % (tag(f), res), posixpath.join("_v/x", here) if here else "_v/x")
        except (OSError, ValueError): out = ""
        seen[path] = out
        return out + q if out else u

    return URL.sub(lambda m: "url(%s%s%s)" % (m.group(1), fp(m.group(2)), m.group(1)), text)
