"""Text and photo slots of a template page (shared, 2026-11-29). Moved here unchanged from templates/build_templates.py so the
template packer (gstplpack.py) runs inside a customer's workspace, where templates/ doesn't exist; build_templates.py and
skill_template.py import these names from here (same code, same output).

  mark_slots(site, page=None, start=(0, 0), skip=None) → (slots, images)   data-gs-slot / data-gs-img on one page
  meta_of(site, page=None) → {"title", "description"}
  shoot(site) → True when thumb.jpg (720 wide, the home page at 1440) was made
"""
import re

TEXT_BLOCK = {"h1", "h2", "h3", "h4", "h5", "h6", "p", "li", "blockquote", "figcaption", "dt", "dd", "td", "th", "label", "legend", "summary", "caption"}
TEXT_INLINE = {"a", "button", "span", "small", "strong", "em", "b", "i", "time", "cite", "q", "mark"}
BLOCKS = ["div", "section", "ul", "ol", "table", "article", "header", "footer", "nav", "main", "aside", "form", "p",
          "h1", "h2", "h3", "h4", "h5", "h6", "li", "blockquote", "figure"]
SKIP_TAGS = {"script", "style", "noscript", "template", "svg", "math", "code", "pre", "head", "title", "select", "option", "textarea"}


def own_text_nodes(el):
    from bs4 import NavigableString, Comment
    return [s for s in el.descendants if isinstance(s, NavigableString) and not isinstance(s, Comment) and s.strip()
            and not any(p.name in SKIP_TAGS for p in s.parents if p is not el and p is not None)]


def mark_slots(site, page=None, start=(0, 0), skip=None):
    """data-gs-slot on each text piece (the outermost text block, or an inline piece that stands alone), data-gs-img on
    each photo. → (slots, images)
    page / start / skip (multi-page templates, tools/tplpack.py): mark that page file, number on from start (slot, photo)
    so ids stay unique across the template, record "page" on each, and leave out what skip(el) says (CMS-written items,
    copies of a shared part). Called with none of them: exactly the home page as before."""
    from bs4 import BeautifulSoup
    from bs4 import Comment
    f = site / (page or "index.html"); soup = BeautifulSoup(f.read_text(errors="ignore"), "html.parser")
    for c in soup.find_all(string=lambda x: isinstance(x, Comment)): c.extract()     # the design notes never ship to customers
    slots, imgs = [], []; n, m = start
    def sec_of(el):
        s = el.find_parent(attrs={"data-gs-section": True})
        return s["data-gs-section"] if s else (el["data-gs-section"] if el.has_attr("data-gs-section") else "")
    taken = set()
    for el in soup.body.find_all(True) if soup.body else []:
        if el.name in SKIP_TAGS or any(id(p) in taken for p in el.parents): continue
        if el.find_parent(SKIP_TAGS) or el.has_attr("aria-hidden") and el["aria-hidden"] == "true": continue
        if skip and skip(el): continue
        block = el.name in TEXT_BLOCK
        lone = el.name in TEXT_INLINE and not el.find_parent(list(TEXT_BLOCK))
        # any other element whose OWN text sits directly in it (a stat in a div, a label next to an icon)
        direct = not block and not lone and any(isinstance(c, str) and re.search(r"[A-Za-z0-9]", c) for c in el.children if not getattr(c, "name", None))
        if not (block or lone or direct): continue
        if el.find(BLOCKS): continue                 # holds other blocks: its pieces are spots of their own (pictures are fine)
        parts = [str(s).strip() for s in own_text_nodes(el)]
        text = " ".join(parts)
        if not text or len(text) < 1 or not re.search(r"[A-Za-z0-9]", text): continue
        n += 1; sid = "s%d" % n; el["data-gs-slot"] = sid; taken.add(id(el))
        kind = "heading" if re.fullmatch(r"h[1-6]", el.name) else "button" if el.name == "button" or (el.name == "a" and re.search(r"(?i)btn|button|cta", " ".join(el.get("class") or []))) \
            else "link" if el.name == "a" else "list item" if el.name == "li" else "label" if len(text) < 30 and el.name in ("span", "small", "label", "dt", "th") else "text"
        slots.append({"id": sid, "section": sec_of(el), "kind": kind, "tag": el.name, "words": len(text.split()),
                      "text": text[:400], "parts": len(parts)} | ({"page": page} if page else {}))
    for el in soup.body.find_all("img") if soup.body else []:
        w = int(re.sub(r"\D", "", str(el.get("width") or "0")) or 0); src = el.get("src") or ""
        if (w and w < 64) or src.endswith(".svg") or el.get("aria-hidden") == "true": continue      # icons and marks stay
        if skip and skip(el): continue
        m += 1; el["data-gs-img"] = "p%d" % m
        imgs.append({"id": "p%d" % m, "section": sec_of(el), "alt": (el.get("alt") or "")[:160], "src": src} | ({"page": page} if page else {}))
    f.write_text(str(soup))
    return slots, imgs


def meta_of(site, page=None):
    t = (site / (page or "index.html")).read_text(errors="ignore")
    title = (re.search(r"(?is)<title[^>]*>(.*?)</title>", t) or [None, ""])[1].strip()
    desc = (re.search(r"""(?is)<meta\s+name=["']description["']\s+content=["']([^"']*)""", t) or [None, ""])[1].strip()
    return {"title": title, "description": desc}


def shoot(site):
    import gsimport
    out = site / "thumb.png"
    # reduced motion: the page's reveal animations show their finished state — without it the shot caught headlines
    # mid-fade, half-invisible (2026-10-27, Stonebridge / Solvane / Fieldnote …)
    if gsimport._shot((site / "index.html").resolve().as_uri(), out, 1440, 1100, extra=["--force-prefers-reduced-motion"]):
        from PIL import Image
        im = Image.open(out).convert("RGB"); im = im.resize((720, int(720 * im.height / im.width)))
        im.crop((0, 0, 720, min(im.height, 520))).save(site / "thumb.jpg", quality=82); out.unlink()
        return True
    return False
