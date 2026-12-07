"""Plan-first import (2026-10-28): look at a copied page, sort every section, then build to that plan.

"First AI should check the homepage and sort which content is which: CMS or static, which has animation, which motion,
which parts should be components — then plan the full structure so it fits the editor without making Layers too complex."

  python3 /opt/gsws/gsplan.py plan <site folder> [page]   sort every section → .grayskills/import/plan.json + a summary
  python3 /opt/gsws/gsplan.py simplify <site folder>      remove wrapper layers that do nothing (Layers stays short)
  python3 /opt/gsws/gsplan.py ui <site folder>            the small script that makes rebuilt sliders / toggles / tabs work
  python3 /opt/gsws/gsplan.py verify <site folder>        did the build follow the plan? (problems, or ALL OK)

The plan is a starting point the AI checks against the section pictures and may change (each section's "cms", "rebuild"
and "component" fields); verify then holds the build to what plan.json says.
"""
import json, re, sys
from pathlib import Path

from bs4 import BeautifulSoup

PLAN = Path(".grayskills") / "import" / "plan.json"
SKIP = {".grayskills", "node_modules", ".git", "uploads", "cms", "parts"}
# content that really is a list the customer keeps adding to → CMS. Everything else (features, benefits, pricing,
# logos, steps, stats, FAQ) is design: a normal section the customer edits in place.
CMS_KINDS = {"posts": r"blog|post|article|news|insight|story|stories",
             "reviews": r"review|testimonial|quote|feedback|what (our )?(clients|customers) say",
             "team": r"team|member|people|staff|founder|leadership",
             "jobs": r"job|career|opening|position|vacanc|hiring",
             "projects": r"case stud|project|portfolio|work\b|showcase",
             "products": r"product|shop|store|collection|catalog",
             "events": r"event|webinar|workshop"}
DESIGN_KINDS = {"features": r"feature|benefit|capabilit|why|advantage|service", "pricing": r"pric|plan|tier|package",
                "logos": r"logo|client|brand|partner|trusted", "faq": r"faq|question", "steps": r"step|how it works|process",
                "stats": r"stat|number|metric|result"}
VARIANT_NAMES = re.compile(r"^(desktop|tablet|phone|mobile|variant ?\d*|default|primary|hover|pressed|active|inactive|open|closed)$", re.I)


def page_files(site, designs=False):
    """The site's pages; with designs, also the CMS item designs (blog/_template.html) the CMS writes item pages from."""
    site = Path(site)
    return [f for f in sorted(site.rglob("*.html")) if not any(x in SKIP or x.startswith((".", "_")) for x in f.relative_to(site).parts[:-1])
            and not f.name.startswith(".") and (not f.name.startswith("_") or designs and f.name == "_template.html")]


class Styled(set):
    """The classes a stylesheet styles, plus .through: classes whose children are styled by position (".faq__a > div",
    ".card :first-child", ".row > *"): a bare element right inside one of those is never a do-nothing wrapper."""
    through = frozenset()


THROUGH = re.compile(r"\.([A-Za-z_][\w-]*)(?:[:\[][^\s>+~,]*)?\s*(?:>|\+|~|\s)\s*(?=[a-z*:])(?![a-z-]+\()")


def css_classes(site):
    """Every class a stylesheet of the site styles (its own CSS files and pages' <style>s)."""
    site = Path(site); out = Styled(); thr = set()
    texts = [f.read_text(errors="ignore") for f in site.rglob("*.css") if not any(x in SKIP or x.startswith(".") for x in f.relative_to(site).parts)]
    for f in page_files(site)[:40]: texts += re.findall(r"(?is)<style[^>]*>(.*?)</style>", f.read_text(errors="ignore"))
    for t in texts:                                   # split, never a backtracking regex: Framer's CSS is one huge line
        for chunk in t.split("}"):
            sel = chunk.rsplit("{", 1)[0] if "{" in chunk else ""
            if sel and "@" not in sel[-200:]:
                out.update(re.findall(r"\.([A-Za-z_][\w-]*)", sel[-2000:]))
                for one in sel[-2000:].split(","):        # ".faq__a > div", ".nav ul li": a class, then a bare tag / * / :pseudo
                    thr.update(THROUGH.findall(one.strip()))
    out.through = frozenset(thr)
    return out


def depth(el):
    """How many layers deep the section goes (what Layers shows when everything is opened)."""
    best, stack = 0, [(el, 0)]
    while stack:
        e, d = stack.pop(); best = max(best, d)
        stack += [(c, d + 1) for c in e.find_all(True, recursive=False) if c.name not in ("svg", "script", "style")]
    return best


def _sig(el):
    return (el.name, tuple(sorted(c for c in (el.get("class") or []) if not c.startswith(("gse-", "framer-v-")))))


def groups(sec):
    """Sets of 3+ sibling items that look alike (same tag + classes): the repeated pieces of a section."""
    out, seen = [], set()
    for parent in [sec] + sec.find_all(True):
        if id(parent) in seen or parent.name in ("svg", "ul") and parent.find_parent("svg"): continue
        kids = [k for k in parent.find_all(True, recursive=False) if k.name not in ("script", "style", "svg")]
        by = {}
        for k in kids: by.setdefault(_sig(k), []).append(k)
        for sig, items in by.items():
            if len(items) >= 3 and any(i.get_text(strip=True) for i in items):
                out.append({"items": items, "parent": parent})
                for i in items:
                    for x in [i] + i.find_all(True): seen.add(id(x))
    return out


def kind_of(text, kinds):
    t = text.lower()
    for k, pat in kinds.items():
        if re.search(pat, t): return k
    return None


def interactive(sec):
    """Clickable pieces a copy can't run: a slider (prev / next arrows), a toggle (Monthly / Yearly), tabs, an accordion."""
    found = []
    # what the pieces are called — a picture's description ("The Chat tab in the builder") is no tab: aria-labels count on
    # controls only (2026-11-10: help articles about sliders / tabs were flagged as having them)
    ctl = lambda x: x.name in ("button", "input") or x.get("role") in ("button", "tab", "tablist", "switch", "radio", "group")
    names = " ".join((x.get("data-framer-name") or "") + " " + " ".join(x.get("class") or []) + " " + ((x.get("aria-label") or "") if ctl(x) else "")
                     for x in [sec] + sec.find_all(True))
    txt = sec.get_text(" ", strip=True)
    arrows = [x for x in sec.find_all(True) if re.search(r"(?i)\b(arrow|prev|next|chevron|left|right)\b", (x.get("data-framer-name") or "") + " " + ((x.get("aria-label") or "") if len(x.get("aria-label") or "") <= 24 else ""))
              and len(x.get_text(strip=True)) <= 2 and not x.find_parent(["a", "button"])]      # a button's own arrow icon isn't a slider
    if re.search(r"(?i)slider|carousel|slideshow|swiper|w-slider", names) or len(arrows) >= 2: found.append("slider")
    # a "toggle" class alone is usually the phone menu button: a switch also has prices (Stodio's header, 2026-10-29)
    priced = re.search(r"[$€£¥₹]\s?\d|\d\s?[$€£¥₹]|/\s?(mo|month|yr|year)\b", txt, re.I)
    # a switch is two short labels (Monthly / Yearly) on their own, not a sentence that mentions both ("monthly or yearly")
    per = re.compile(r"(?i)^\s*(pay\s+|billed\s+)?(monthly|yearly|annual(ly)?|mm|yy|per\s+(month|year))\s*(\(.{0,20}\))?\s*$")
    labels = [x for x in sec.find_all(True) if len(x.get_text(" ", strip=True)) <= 30 and per.match(x.get_text(" ", strip=True)) and not x.find(True, string=per)]
    if len({re.sub(r"\W", "", x.get_text().lower()) for x in labels}) >= 2 or (priced and re.search(r"(?i)\btoggle|switch\b", names)): found.append("toggle")
    if sec.find(attrs={"role": "tab"}) or re.search(r"(?i)\btabs?\b|w-tabs", names): found.append("tabs")
    if sec.find("details") or re.search(r"(?i)accordion|faq item|w-dropdown", names): found.append("accordion")
    return sorted(set(found))


def plan(site, page="index.html"):
    site = Path(site); f = site / page
    soup = BeautifulSoup(f.read_text(errors="ignore"), "html.parser")
    secs = soup.find_all(attrs={"data-gs-section": True})
    if not secs: raise SystemExit("No sections marked yet: run `python3 /opt/gsws/gsimport.py sections %s` first." % site)
    styled = css_classes(site); out = []
    motion = " ".join(t.string or "" for t in soup.find_all("style", attrs={"data-gs-import": "motion"}))
    for s in secs:
        name = s.get("data-gs-section"); head = s.find(re.compile(r"^h[1-6]$"))
        title = head.get_text(" ", strip=True)[:80] if head else ""
        probe = " ".join([name, title, " ".join(s.get("class") or []), s.get("data-framer-name") or ""])
        gs = groups(s); glist = []
        for g in gs[:6]:
            items = g["items"]; t = " ".join(probe.split()) + " " + " ".join((i.get("data-framer-name") or "") + " " + " ".join(i.get("class") or []) for i in items[:3])
            ck = kind_of(t, CMS_KINDS); dk = None if ck else kind_of(t, DESIGN_KINDS)
            glist.append({"count": len(items), "kind": ck or dk or "items", "cms": bool(ck), "sample": items[0].get_text(" ", strip=True)[:60]})
        loops = sum(1 for k in re.findall(r"\}\s*([^{}@]+?)\s*\{\s*animation", motion) if s.select_one(k.strip())) if motion else 0
        rb = interactive(s)
        txt = s.get_text(" ", strip=True)
        quoted = bool(re.match(r"^\s*[\"“”‘’«]", txt)) or bool(re.search(r"(?i)testimonial|review|rating|★", probe + " " + " ".join(x.get("data-framer-name") or "" for x in s.find_all(True)[:200])))
        if quoted and s.find("img") and not any(g["cms"] for g in glist): glist.append({"count": 1, "kind": "reviews", "cms": True, "sample": txt[:60]})
        sec = {"section": name, "title": title, "depth": depth(s), "elements": len(s.find_all(True)),
               "wrappers": len(wrappers(s, styled)), "groups": glist,
               "cms": any(g["cms"] for g in glist) or name in ("blog", "posts", "reviews", "testimonials", "team", "careers"),
               "rebuild": rb,
               "motion": {"scroll_in": len(s.find_all(attrs={"data-gs-fx": True})), "loops": loops,
                          "tickers": len(s.select("ul.gs-imp-ticker"))},
               "buttons": len(s.find_all(attrs={"data-gs-part": re.compile("button")})),
               "component": name in ("header", "footer") or bool(re.search(r"(?i)\bcta\b|call to action", probe))}
        # Framer keeps a section once per screen size, hidden by CSS: the same words again → that copy goes (keep the first)
        same = next((o for o in out if o["_text"] == txt[:400] and txt), None)
        sec["duplicate_of"] = same["section"] if same else None
        sec["_text"] = txt[:400]
        out.append(sec)
    for o in out: o.pop("_text", None)
    d = {"page": page, "sections": out, "made": True}
    p = site / PLAN; p.parent.mkdir(parents=True, exist_ok=True)
    old = json.loads(p.read_text()) if p.exists() else {}
    d["pages"] = dict(old.get("pages") or {}, **{page: out})
    p.write_text(json.dumps(d, indent=1))
    return d


def summary(d):
    lines = ["Import plan for %s (%d sections):" % (d["page"], len(d["sections"]))]
    for s in d["sections"]:
        if s.get("duplicate_of"):
            lines.append("- %s: the same section again for another screen size (copy of %s): remove it, make %s responsive" % (s["section"], s["duplicate_of"], s["duplicate_of"])); continue
        bits = ["CMS (%s)" % ", ".join(g["kind"] for g in s["groups"] if g["cms"]) if s["cms"] else "static"]
        if s["component"]: bits.append("component")
        if s["rebuild"]: bits.append("rebuild: " + ", ".join(s["rebuild"]))
        m = s["motion"]
        if any(m.values()): bits.append("motion: %s" % ", ".join("%d %s" % (v, k.replace("_", "-")) for k, v in m.items() if v))
        if s["buttons"]: bits.append("%d buttons" % s["buttons"])
        bits.append("depth %d, %d wrappers to remove" % (s["depth"], s["wrappers"]))
        lines.append("- %s%s: %s" % (s["section"], (" (\"%s\")" % s["title"][:40]) if s["title"] else "", "; ".join(bits)))
    return "\n".join(lines)


# ---------- simplify: wrapper layers that do nothing ----------
def wrappers(root, styled):
    """Elements that only wrap one other element and do nothing themselves: no text, no own style, no class any CSS
    uses, no id, no builder marks. Removing them changes nothing on screen and takes a level off Layers."""
    out = []
    for el in root.find_all(["div", "span"]):
        kids = [k for k in el.find_all(True, recursive=False)]
        if len(kids) != 1 or any(isinstance(c, str) and c.strip() for c in el.contents): continue
        if el.get("id") or el.get("style") or any(a.startswith(("data-gs", "aria", "role", "data-w")) for a in el.attrs): continue
        if set(el.get("class") or []) & styled: continue
        # styled through a parent (".faq__a > div" holds the open/close overflow, 2026-11-10): it does something
        thr = getattr(styled, "through", ())
        if thr and any(set(p.get("class") or []) & thr for p in list(el.parents)[:3] if getattr(p, "get", None)): continue
        if kids[0].name in ("script", "style"): continue
        out.append(el)
    return out


def simplify(site):
    site = Path(site); styled = css_classes(site); total = 0; per = {}
    for f in page_files(site) + sorted((site / "parts").glob("*.html")):
        soup = BeautifulSoup(f.read_text(errors="ignore"), "html.parser"); n = 0
        for _ in range(8):                               # nested do-nothing wrappers come off one level per pass
            ws = wrappers(soup.body or soup, styled)
            if not ws: break
            for w in ws:
                if w.parent is not None: w.unwrap(); n += 1
        if n:
            t = str(soup); f.write_text(t if f.parent.name == "parts" else t)
            per[str(f.relative_to(site))] = n; total += n
    return {"removed": total, "pages": per}


# ---------- ui: the small script for rebuilt clickable pieces ----------
UI_JS = """/* Bilvo: sliders, toggles and tabs on this site. Made by the builder; edit the content in the builder. */
(function(){
function each(s,f){[].forEach.call(document.querySelectorAll(s),f)}
/* slider: <div data-gs-slider> … <div data-gs-slides> slide slide … </div> … <button data-gs-prev> <button data-gs-next> */
each('[data-gs-slider]',function(sl){var t=sl.querySelector('[data-gs-slides]');if(!t)return;
 function step(d){var end=Math.max(0,t.scrollWidth-t.clientWidth),from=t.scrollLeft,tr=t.getBoundingClientRect(),P=[],min=Math.max(60,t.clientWidth*.15),to=null;
  [].forEach.call(t.children,function(x){if(x.tagName==='TEMPLATE')return;var y=x.getBoundingClientRect().width>0?x:x.firstElementChild;if(!y)return;var r=y.getBoundingClientRect();if(!r.width)return;
   var L=r.left-tr.left+from,al=(getComputedStyle(x).scrollSnapAlign||'').split(' ').pop(),p=al==='center'?L+r.width/2-t.clientWidth/2:al==='end'?L+r.width-t.clientWidth:L;P.push(Math.max(0,Math.min(end,Math.round(p))))});
  P.push(end);P.sort(function(a,b){return a-b});
  /* the next / previous card's own stop (cards of different widths: a fixed step snapped back to the same card) */
  if(d>0){for(var i=0;i<P.length;i++)if(P[i]>from+min){to=P[i];break}if(to===null)to=from>=end-2?0:end}
  else{for(var j=P.length-1;j>=0;j--)if(P[j]<from-min){to=P[j];break}if(to===null)to=from<=2?end:0}
  t.scrollTo({left:to,behavior:'smooth'});setTimeout(function(){if(Math.abs(t.scrollLeft-from)<1&&Math.abs(to-from)>=1)t.scrollLeft=to},450)}
 [].forEach.call(sl.querySelectorAll('[data-gs-prev]'),function(b){b.addEventListener('click',function(e){e.preventDefault();step(-1)})});
 [].forEach.call(sl.querySelectorAll('[data-gs-next]'),function(b){b.addEventListener('click',function(e){e.preventDefault();step(1)})});
 /* an imported Framer carousel's arrows fade like the original: Previous at the start, Next at the end, both when every
    card already fits (db.agency 2026-11-23: a Next arrow showed on a wide screen with nothing to scroll); arrows the
    builder made itself, or an arrow given its own look, keep theirs */
 var fade=[].slice.call(sl.querySelectorAll('.framer--carousel-controls [data-gs-prev],.framer--carousel-controls [data-gs-next]'));
 if(fade.length){fade.forEach(function(b){var tr=b.style.getPropertyValue('transition'),tp=b.style.getPropertyPriority('transition'),op=b.style.opacity;
   b.style.setProperty('transition','none','important');b.style.opacity='0';   /* (a hover effect's !important transition must not hide the answer) */
   b.__gsKeep=getComputedStyle(b).opacity!=='0';b.style.opacity=op;b.__gsTr=[tr,tp]});   /* its own look keeps it visible */
  var upd=function(){var end=t.scrollWidth-t.clientWidth,x=t.scrollLeft;fade.forEach(function(b){var off=(b.hasAttribute('data-gs-prev')?x<=2:x>=end-2)&&!b.__gsKeep;
   b.style.opacity=off?'0':'1';b.style.pointerEvents=off?'none':'auto';if(off)b.setAttribute('tabindex','-1');else b.removeAttribute('tabindex')})};
  upd();void sl.offsetWidth;   /* the first look is set with transitions still off: an arrow that starts hidden never fades out on load */
  fade.forEach(function(b){var tr=b.__gsTr[0];if(tr)b.style.setProperty('transition',tr,b.__gsTr[1]);else b.style.removeProperty('transition')});
  t.addEventListener('scroll',upd,{passive:true});addEventListener('resize',upd);addEventListener('load',upd);setTimeout(upd,800)}
 var ms=+sl.getAttribute('data-gs-auto')||0;if(ms>=2000&&!matchMedia('(prefers-reduced-motion: reduce)').matches){var hold=false;sl.addEventListener('mouseenter',function(){hold=true});sl.addEventListener('mouseleave',function(){hold=false});setInterval(function(){if(!hold)step(1)},ms)}});
/* toggle: buttons with data-gs-set="yearly" switch every [data-yearly] text in their section (data-monthly etc.) */
/* (only the words change: a price's <small>/mo</small> stays; data-<state>-href / -src switch a link or picture; two
   toggles in one section are separate groups: their own role=group / parent) */
each('[data-gs-set]',function(b){b.addEventListener('click',function(e){e.preventDefault();var v=b.getAttribute('data-gs-set');
 var box=b.closest('[data-gs-section]')||document.body,grp=b.closest('[role="group"],[role="tablist"],[role="radiogroup"]')||b.parentNode;
 var sib=[].slice.call(grp.querySelectorAll('[data-gs-set]')),vals=sib.map(function(o){return o.getAttribute('data-gs-set')});
 function txt(x,t){var n=null;for(var i=0;i<x.childNodes.length;i++){var c=x.childNodes[i];if(c.nodeType===3&&c.nodeValue.trim()){n=c;break}}
  if(n)n.nodeValue=n.nodeValue.replace(/\S[\s\S]*\S|\S/,t);else if(!x.children.length)x.textContent=t;else x.insertBefore(document.createTextNode(t),x.firstChild)}
 [].forEach.call(box.querySelectorAll('[data-'+v+'],[data-'+v+'-href],[data-'+v+'-src]'),function(x){if(x.hasAttribute('data-'+v))txt(x,x.getAttribute('data-'+v));
  if(x.hasAttribute('data-'+v+'-href')&&!/^\\s*(javascript|data|vbscript):/i.test(x.getAttribute('data-'+v+'-href')))x.setAttribute('href',x.getAttribute('data-'+v+'-href'));if(x.hasAttribute('data-'+v+'-src'))x.setAttribute('src',x.getAttribute('data-'+v+'-src'))});
 sib.forEach(function(o){var on=o.getAttribute('data-gs-set')===v;o.setAttribute('aria-pressed',on?'true':'false');o.classList.toggle('is-on',on)});
 vals.forEach(function(x){box.classList.remove('gs-'+x)});box.classList.add('gs-'+v);box.setAttribute('data-gs-state',v)})});
/* tabs: role="tablist" > role="tab" aria-controls → role="tabpanel" (hidden) */
each('[role="tablist"]',function(l){var ts=[].slice.call(l.querySelectorAll('[role="tab"]')),pc=l.getAttribute('data-gs-pcls'),tc=l.getAttribute('data-gs-tcls');ts.forEach(function(t){t.addEventListener('click',function(e){e.preventDefault();
 ts.forEach(function(o){var on=o===t;o.setAttribute('aria-selected',on?'true':'false');o.classList.toggle(tc||'w--current',on);
  (o.getAttribute('aria-controls')||'').split(/\s+/).forEach(function(id){var p=id&&document.getElementById(id);if(!p)return;if(pc){p.classList.toggle(pc,on);p.setAttribute('aria-hidden',on?'false':'true')}else p.hidden=!on})})})})});
/* Framer tabs: [data-gs-ftab] buttons switch [data-gs-fpanel] panels (the shown one's place and look go to the chosen one) */
each('[data-gs-ftabs]',function(r){var ts=[].slice.call(r.querySelectorAll('[data-gs-ftab]')),ps=[].slice.call(r.querySelectorAll('[data-gs-fpanel]'));if(ts.length<2||ts.length!==ps.length)return;
 var on=(r.getAttribute('data-gs-ft-on')||'').split(' ').filter(Boolean),off=(r.getAttribute('data-gs-ft-off')||'').split(' ').filter(Boolean),P=['position','top','right','bottom','left','transform'];
 var look=function(p){var c=getComputedStyle(p),o={};P.forEach(function(k){o[k]=c.getPropertyValue(k)});return o};
 var a=ps.filter(function(p){return +getComputedStyle(p).opacity>0.5})[0];if(!a)return;var b=ps.filter(function(p){return p!==a})[0],A=look(a),B=look(b);
 function show(i){ts.forEach(function(t,j){var x=j===i;(x?off:on).forEach(function(c){t.classList.remove(c)});(x?on:off).forEach(function(c){t.classList.add(c)});t.setAttribute('aria-selected',x?'true':'false')});
  ps.forEach(function(p,j){var x=j===i,L=x?A:B;P.forEach(function(k){p.style.setProperty(k,L[k])});p.style.transition='opacity .35s ease';p.style.opacity=x?'1':'0';p.style.pointerEvents=x?'':'none';p.style.zIndex=x?'2':'1'})}
 ts.forEach(function(t,i){t.style.cursor='pointer';t.setAttribute('role','tab');t.setAttribute('tabindex','0');t.addEventListener('click',function(e){e.preventDefault();show(i)});t.addEventListener('keydown',function(e){if(e.key==='Enter'||e.key===' '){e.preventDefault();show(i)}})})});
/* zoom while scrolling (recorded from the original): data-gs-zoom="from,to,start,end" (start / end: 0 = entering the screen, 1 = gone above it) */
var zs=[].slice.call(document.querySelectorAll('[data-gs-zoom]'));if(zs.length&&!matchMedia('(prefers-reduced-motion: reduce)').matches){var zt=function(){var vh=innerHeight;zs.forEach(function(e){var v=e.getAttribute('data-gs-zoom').split(',').map(parseFloat),r=e.getBoundingClientRect(),p=(vh-r.top)/(vh+r.height);
 var q=Math.max(0,Math.min(1,(p-v[2])/((v[3]-v[2])||1)));e.style.scale=(v[0]+(v[1]-v[0])*q).toFixed(4)})};addEventListener('scroll',zt,{passive:true});addEventListener('resize',zt);zt()}
/* numbers that count up when they come into view (imported counters, data-gs-num="up"): the page holds the final number
   (search engines, no script); it starts at 0 and counts to it once, keeping its own words ("+", "$", "k") and separators */
var cn=[].slice.call(document.querySelectorAll('[data-gs-num="up"]'));
if(cn.length&&'IntersectionObserver' in window&&!document.documentElement.hasAttribute('data-gs-ed-on')&&!/[?&]edit=1/.test(location.search)&&!matchMedia('(prefers-reduced-motion: reduce)').matches){
 var cfmt=function(v,c){var s=c.dc?v.toFixed(c.dc):String(Math.round(v));if(c.dc&&c.dp!=='.')s=s.replace('.',c.dp);if(c.th){var p=s.split(c.dc?c.dp:'\\u0000'),i=p[0].replace(/\\B(?=(\\d{3})+(?!\\d))/g,c.th);s=p.length>1?i+c.dp+p[1]:i}return c.a+s+c.z};
 var cio=new IntersectionObserver(function(es){es.forEach(function(en){if(!en.isIntersecting)return;var e=en.target,c=e.__gsn;cio.unobserve(e);if(!c)return;var t0=null;
  var st=function(t){if(t0===null)t0=t;var q=Math.min(1,(t-t0)/1600),k=1-Math.pow(1-q,3);e.textContent=cfmt(c.v*k,c);if(q<1)requestAnimationFrame(st);else{e.textContent=c.t;if(c.sr){c.sr.remove();e.removeAttribute('aria-hidden')}}};requestAnimationFrame(st)})},{threshold:0.3});
 cn.forEach(function(e){if(e.children.length)return;var t=e.textContent,m=/^(\\D*?)(\\d[\\d.,\\s]*\\d|\\d)(\\D*)$/.exec(t);if(!m)return;var n=m[2],c={t:t,a:m[1],z:m[3],th:'',dp:'.',dc:0},g;
  if(g=/^\\d{1,3}([,.\\s])\\d{3}(\\1\\d{3})*$/.exec(n)){c.th=g[1];c.v=+n.split(g[1]).join('')}else if(g=/^(\\d+)([.,])(\\d+)$/.exec(n)){c.dp=g[2];c.dc=g[3].length;c.v=+(g[1]+'.'+g[3])}else if(/^\\d+$/.test(n))c.v=+n;else return;
  if(!(c.v>0))return;e.__gsn=c;/* screen readers hear the final number once (a hidden copy), never the count */if(e.parentNode&&document.createElement){var sr=document.createElement('span');sr.textContent=t;sr.setAttribute('style','position:absolute;width:1px;height:1px;margin:-1px;overflow:hidden;clip:rect(0 0 0 0);white-space:nowrap;border:0;padding:0');e.parentNode.insertBefore(sr,e.nextSibling);c.sr=sr;e.setAttribute('aria-hidden','true')}e.textContent=cfmt(0,c);cio.observe(e)})}
/* Webflow dropdowns: .w--open on the toggle and its list (its own CSS shows the list); hover on desktop when it opens on hover.
   Imported Framer header dropdowns: [data-gs-dd-toggle] + [data-gs-dd-list] (a list the import rebuilt, shown / hidden) */
each('[data-gs-dd]',function(dd){var tg=dd.querySelector('.w-dropdown-toggle')||dd.querySelector('[data-gs-dd-toggle]'),ls=dd.querySelector('.w-dropdown-list')||dd.querySelector('[data-gs-dd-list]');if(!tg||!ls)return;
 function set(on){tg.classList.toggle('w--open',on);ls.classList.toggle('w--open',on);if(ls.hasAttribute('data-gs-dd-list'))ls.hidden=!on;tg.setAttribute('aria-expanded',on?'true':'false')}
 tg.addEventListener('click',function(e){e.preventDefault();e.stopPropagation();set(!ls.classList.contains('w--open'))});
 if(tg.hasAttribute('data-gs-dd-toggle'))tg.addEventListener('keydown',function(e){if(e.key==='Enter'||e.key===' '){e.preventDefault();set(!ls.classList.contains('w--open'))}});
 if(dd.getAttribute('data-hover')!=='false'&&matchMedia('(hover: hover)').matches){dd.addEventListener('mouseenter',function(){set(true)});dd.addEventListener('mouseleave',function(){set(false)})}
 document.addEventListener('click',function(e){if(!dd.contains(e.target))set(false)});addEventListener('keydown',function(e){if(e.key==='Escape')set(false)})});
/* FAQ questions (imported React / hand-made sites): the site's own open class on the item, or the answer shown / hidden */
each('[data-gs-acc]',function(b){var c=b.getAttribute('data-gs-acc'),h=document.getElementById(b.getAttribute('data-gs-host')||''),a=document.getElementById(b.getAttribute('aria-controls')||'');
 function set(on){if(c&&h)h.classList.toggle(c,on);else if(a)a.hidden=!on;b.setAttribute('aria-expanded',on?'true':'false')}
 b.addEventListener('click',function(e){e.preventDefault();set(b.getAttribute('aria-expanded')!=='true')})});
/* the header's scrolled look (recorded from the original) and the phone menu */
if(document.querySelector('[data-gs-sc]')){var sc=function(){document.documentElement.classList.toggle('gs-scrolled',(window.scrollY||0)>8)};addEventListener('scroll',sc,{passive:true});sc()}
each('[data-gs-menu-btn]',function(b){var p=document.getElementById(b.getAttribute('aria-controls')||'gs-pm');if(!p)return;var host=document.getElementById(b.getAttribute('data-gs-host')||'');
 document.addEventListener('click',function(e){if(p.hasAttribute('data-gs-open')&&!p.contains(e.target)&&!b.contains(e.target))set(false)});
 function set(on){var wf=p.hasAttribute('data-gs-wf');if(!wf&&!p.hasAttribute('data-gs-cls'))p.hidden=!on;if(host)host.classList.toggle(host.getAttribute('data-gs-open-host'),on);if(on)p.setAttribute('data-gs-open','');else p.removeAttribute('data-gs-open');if(wf){if(on)p.setAttribute('data-nav-menu-open','');else p.removeAttribute('data-nav-menu-open');b.classList.toggle('w--open',on)}b.setAttribute('aria-expanded',on?'true':'false');if(on){var h=b.closest('[data-gs-section],header,nav');var r=(h||b).getBoundingClientRect();p.style.setProperty('--gs-pm-top',Math.max(0,Math.round(r.bottom))+'px')}}
 var open=function(){return p.hasAttribute('data-gs-open')};b.addEventListener('click',function(e){e.preventDefault();set(!open())});b.addEventListener('keydown',function(e){if(e.key==='Enter'||e.key===' '){e.preventDefault();set(!open())}});
 [].forEach.call(p.querySelectorAll('a'),function(a){a.addEventListener('click',function(){set(false)})});addEventListener('keydown',function(e){if(e.key==='Escape')set(false)})});
})();
"""
UI_CSS = (".w-tab-pane[hidden]{display:none!important}.w-tab-pane[role=tabpanel]:not([hidden]){display:block}"
          "[data-gs-slider] [data-gs-slides]{display:flex;overflow-x:auto!important;scroll-snap-type:x mandatory;scrollbar-width:none}"
          "[data-gs-slides]::-webkit-scrollbar{display:none}[data-gs-slides]:not([data-gs-own-size])>*{flex:0 0 100%;scroll-snap-align:start}"
          # a slider the import rebuilt from the site's own row of cards keeps each card's own width (2026-11-22,
          # db.agency: "Recent Work" showed 1 card of 6 and "How We Deliver" 1 of 3, every card forced to the full width)
          "[data-gs-slides][data-gs-own-size]>*{flex-shrink:0;max-width:100%;scroll-snap-align:start}")



def refresh_ui(site):
    """An older site keeps the gs-ui.js it was made with (2026-11-18 bilvo.io: its price switch changed the words but not the
    buy links, the old script had no data-<state>-href). The builder's own copy (it starts with our header line; nobody edits
    it) is brought up to the current one. → True when it changed."""
    f = Path(site) / "gs-ui.js"
    try:
        t = f.read_text(errors="replace") if f.is_file() else ""
        if t.startswith(UI_JS.split("\n", 1)[0]) and t != UI_JS: f.write_text(UI_JS); return True
    except Exception as e: print("[ui] refresh", repr(e)[:160], flush=True)
    return False


UI_MARKS = re.compile(r'data-gs-slider|data-gs-set=|role="tablist"|data-gs-sc=|data-gs-menu-btn|data-gs-dd|data-gs-zoom|data-gs-ftabs|data-gs-acc|data-gs-num="up"')


def link_page(site, f, t=None):
    """One page: gs-ui.js linked (and the builder's slider rules) when it has a slider, toggle or tabs. → True when written"""
    site = Path(site); f = Path(f)
    t = f.read_text(errors="ignore") if t is None else t
    if not UI_MARKS.search(t): return False
    soup = BeautifulSoup(t, "html.parser"); up = "../" * (len(f.relative_to(site).parts) - 1); hit = False
    if soup.body and not soup.find("script", attrs={"data-gs-ui": True}):
        sc = soup.new_tag("script"); sc["src"] = up + "gs-ui.js"; sc["data-gs-ui"] = ""; sc["defer"] = ""; soup.body.append(sc); hit = True
    old_st = soup.find("style", attrs={"data-gs-ui": True})
    if old_st is not None and (old_st.string or "").startswith(UI_CSS[:40]) and old_st.string != UI_CSS:
        old_st.string = UI_CSS; hit = True                # the builder's own rules, brought up to the current ones
    if soup.head and old_st is None and re.search(r"data-gs-slider|w-tab-pane", t):
        st = soup.new_tag("style"); st["data-gs-ui"] = ""; st.string = UI_CSS; soup.head.append(st); hit = True
    if hit: f.write_text(str(soup))
    return hit


def ui(site):
    """gs-ui.js at the site root, linked from every page that has a slider, toggle or tabs (and not twice). Run by the
    import tidy, once per site when the builder opens it, and on every publish (db.agency 2026-11-23: pages brought in
    later and pages that got a slider from a component had no gs-ui.js, so their carousel arrows did nothing)."""
    site = Path(site); g = site / "gs-ui.js"; used = []
    try: same = g.is_file() and g.read_text(errors="replace") == UI_JS
    except OSError: same = False
    if not same: g.write_text(UI_JS)
    for f in page_files(site, designs=True):
        try:
            if link_page(site, f): used.append(str(f.relative_to(site)))
        except Exception as e: print("[ui] link", f.name, repr(e)[:160], flush=True)
    return used


# ---------- verify: the build against the plan ----------
def verify(site):
    site = Path(site); p = site / PLAN
    if not p.exists(): return ["no import plan yet: run `python3 /opt/gsws/gsplan.py plan %s`" % site]
    d = json.loads(p.read_text()); probs = []; styled = css_classes(site)
    for page, secs in (d.get("pages") or {d["page"]: d["sections"]}).items():
        f = site / page
        if not f.exists(): continue
        soup = BeautifulSoup(f.read_text(errors="ignore"), "html.parser")
        for s in secs:
            el = soup.find(attrs={"data-gs-section": s["section"]})
            if el is None: continue                       # renamed or merged: the AI's call
            if s.get("duplicate_of") and not s.get("kept") and soup.find(attrs={"data-gs-section": s["duplicate_of"]}) is not None:
                probs.append("%s › %s: a copy of %s for another screen size is still there: remove it and make %s responsive." % (page, s["section"], s["duplicate_of"], s["duplicate_of"])); continue
            gen = el.find(attrs={"data-gs-generated": True})
            if gen is not None and not s.get("cms"):
                probs.append("%s › %s: the plan keeps it a normal section, but it is drawn from the CMS. Put its items back in the page as plain HTML (or set \"cms\": true in plan.json if it really is a list the customer adds to)." % (page, s["section"]))
            for r in s.get("rebuild") or []:
                ok = {"slider": el.select_one("[data-gs-slider] [data-gs-slides]") is not None,
                      "toggle": el.select_one("[data-gs-set]") is not None,
                      "tabs": el.select_one('[role="tablist"] [role="tab"], [data-gs-ftabs]') is not None,
                      "accordion": el.find("details") is not None or el.select_one("[aria-expanded][aria-controls]") is not None}.get(r, True)
                if not ok: probs.append("%s › %s: the %s isn't rebuilt yet (see \"Clickable parts\" in AGENTS.md), or remove \"%s\" from its rebuild list in plan.json if it isn't one." % (page, s["section"], r, r))
            w = len(wrappers(el, styled))
            if w: probs.append("%s › %s: %d wrapper layers that do nothing are still there: run `python3 /opt/gsws/gsplan.py simplify %s`." % (page, s["section"], w, site))
        if re.search(r'data-gs-slider|data-gs-set=|role="tablist"', str(soup)) and not soup.find("script", attrs={"data-gs-ui": True}):
            probs.append("%s: has sliders / toggles / tabs but not their script: run `python3 /opt/gsws/gsplan.py ui %s`." % (page, site))
    return probs


if __name__ == "__main__":
    a = sys.argv[1:]
    if len(a) >= 2 and a[0] == "plan": print(summary(plan(a[1], a[2] if len(a) > 2 else "index.html")))
    elif len(a) == 2 and a[0] == "simplify": print(json.dumps(simplify(a[1])))
    elif len(a) == 2 and a[0] == "ui": print("Linked on: " + (", ".join(ui(a[1])) or "no page needs it"))
    elif len(a) == 2 and a[0] == "verify":
        pr = verify(a[1]); print("\n".join(pr) or "ALL OK"); sys.exit(1 if pr else 0)
    else: sys.exit(__doc__)
