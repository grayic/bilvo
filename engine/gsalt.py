"""Descriptions for background pictures (B17, 2026-11-22 decision 7). A picture set as a box's CSS background is
invisible to screen readers, so the owner's description is kept on the element as data-gs-alt="…" and turned into the
right ARIA marks by ONE rule, written twice: here and in the builder (gateway/static/inspector.js altPlan / bgAlt; the
parity test tests/test_bg_alt.py runs both on the same cases).

  box with nothing inside          → role="img" + aria-label (the picture IS the content)
  box with text / layers inside    → aria-label (+ role="group" on a plain div/span; a section, header, li… keeps its own
                                     role): the area is named, the text inside stays readable (decision 7)
  link / button holding words      → nothing (an aria-label would replace the link's own words); an empty one is named
  form fields                      → nothing
Only marks we own are touched: an element counts as ours once it has data-gs-alt, and then only role img/group (never a
role the design set) and aria-label. Without data-gs-alt nothing here changes a byte.

  apply(el, alt=None)  → sets (alt given) and re-derives the marks     clear(el) → removes data-gs-alt + our marks
  publish(site)        → every page holding data-gs-alt re-derived (a picture box that later got text switches from img
                         to the group rule); pages without it are not even rewritten
"""
import re
from pathlib import Path

INTERACTIVE = {"a", "button", "summary", "label"}
FORM = {"input", "select", "textarea", "option", "optgroup"}
LANDMARK = {"section", "header", "footer", "article", "aside", "nav", "main", "figure", "li", "form", "fieldset", "dialog",
            "table", "ul", "ol", "dl", "details"}
SKIP = {"script", "style", "template", "noscript"}
OURS = {"img", "group"}


def plan(tag, kids, text):
    """→ (role or None, label?) for a described background. tag: lower-case name; kids: it holds child elements that count;
    text: it holds words. The builder's altPlan() is the same table."""
    tag = (tag or "").lower()
    if tag in FORM: return (None, False)
    if tag in INTERACTIVE: return (None, not kids and not text)
    if not kids and not text: return ("img", True)
    if tag in LANDMARK: return (None, True)
    return ("group", True)


def _counts(c):
    """A child element that counts as content (not a script / style, not a builder-only helper)."""
    return getattr(c, "name", None) and c.name not in SKIP and not str(c.get("id") or "").startswith("gs-ed-") and not c.has_attr("data-gs-ed-clone")


def _text(el):
    """Its words (not inside a script / style / template, not comments): as the builder's textOf()."""
    from bs4 import NavigableString, Comment
    out = []
    for t in el.find_all(string=True):
        if not isinstance(t, NavigableString) or isinstance(t, Comment) or type(t) is not NavigableString: continue
        par, skip = t.parent, False
        while par is not None and par is not el:
            if par.name in SKIP or str(par.get("id") or "").startswith("gs-ed-") or par.has_attr("data-gs-ed-clone"): skip = True; break
            par = par.parent
        if not skip: out.append(str(t))
    return "".join(out).strip()


def facts(el):
    """(tag, kids, text) as the builder reads them from the live page."""
    kids = any(_counts(c) for c in el.children if getattr(c, "name", None))
    return (el.name, bool(kids), bool(_text(el)))


def clear(el):
    """The description and only the marks it made go (the picture was removed, or the description emptied)."""
    if not el.has_attr("data-gs-alt"): return False
    del el["data-gs-alt"]
    if el.get("role") in OURS: del el["role"]
    el.attrs.pop("aria-label", None)
    return True


def apply(el, alt=None):
    """alt given: becomes the element's description ("" = none). Then the marks follow the rule. → changed?"""
    before = dict(el.attrs)
    if alt is not None:
        a = re.sub(r"\s+", " ", str(alt)).strip()[:300]
        if not a: clear(el); return dict(el.attrs) != before
        el["data-gs-alt"] = a
    a = (el.get("data-gs-alt") or "").strip()
    if not el.has_attr("data-gs-alt"): return False
    if not a: clear(el); return dict(el.attrs) != before
    role, lab = plan(*facts(el))
    cur = el.get("role")
    if cur in (None, "") or cur in OURS:              # a role the design set itself is never touched
        if role: el["role"] = role
        elif el.has_attr("role"): del el["role"]
    if lab: el["aria-label"] = a
    else: el.attrs.pop("aria-label", None)
    return dict(el.attrs) != before


def apply_all(soup):
    n = 0
    for el in soup.find_all(attrs={"data-gs-alt": True}):
        if el.find_parent("template"): continue
        n += 1 if apply(el) else 0
    return n


def publish(site):
    """The published copy: every page with a background description re-derived. Pages without one stay byte-identical."""
    from bs4 import BeautifulSoup
    done = []
    for f in Path(site).rglob("*.html"):
        try:
            if not f.is_file() or f.is_symlink(): continue
            raw = f.read_text(errors="replace")
            if "data-gs-alt" not in raw: continue
            s = BeautifulSoup(raw, "html.parser")
            if apply_all(s): f.write_text(str(s)); done.append(str(f.relative_to(site)))
        except Exception as e: print("[bgalt] publish", f.name, repr(e)[:200], flush=True)
    return done
