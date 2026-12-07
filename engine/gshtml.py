"""Where a page's <head> and <body> REALLY end (2026-11-15, the owner: "fix the wider issue for custom code too").

Many tools add a tag "before </head>" or "before </body>" with a plain text search. The first "</head>" in the text can be
inside an inline script (custom code, an Embed block, an analytics snippet: `el.innerHTML = "</head>…"`), a <style>, a
<textarea> or an HTML comment; a tag added there cuts the script in two and the rest of it shows on the page as text.
These helpers skip everything a browser reads as raw text, exactly like the browser does:
  script / style / textarea / title / xmp / noembed / noframes / iframe / noscript end only at their own closing tag,
  comments at "-->".
Use them for every "add before </head>" / "before </body>" (tests/test_gshtml.py runs every such tool on a tricky page).
"""
import re

RAW = r"script|style|textarea|title|xmp|noembed|noframes|iframe|noscript"
_SKIP = re.compile(r"<!--.*?(?:-->|\Z)|<(" + RAW + r")\b[^>]*>.*?(?:</\1\s*>|\Z)|</head\s*>|</body\s*>", re.I | re.S)


def _ends(html, which):
    out = []
    for m in _SKIP.finditer(html or ""):
        if m.group(1) is None and not m.group(0).startswith("<!--") and m.group(0)[2:6].lower() == which: out.append(m.start())
    return out


def head_end(html):
    """Index of the page's real </head> (the first one outside scripts, styles and comments), or -1."""
    for m in _SKIP.finditer(html or ""):
        if m.group(1) is None and not m.group(0).startswith("<!--") and m.group(0)[2:6].lower() == "head": return m.start()
    return -1


def body_end(html):
    """Index of the page's real </body> (the last one outside scripts, styles and comments), or -1."""
    e = _ends(html, "body")
    return e[-1] if e else -1


def before_head_end(html, tag):
    """`tag` added right before the real </head>; the page unchanged (same object) when it has none."""
    i = head_end(html)
    return html[:i] + tag + html[i:] if i >= 0 else html


def before_body_end(html, tag):
    """`tag` added right before the real </body>; the page unchanged (same object) when it has none."""
    i = body_end(html)
    return html[:i] + tag + html[i:] if i >= 0 else html


def has_head_end(html):
    return head_end(html) >= 0


def has_body_end(html):
    return body_end(html) >= 0
