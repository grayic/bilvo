"""Bilvo blank site (Start from scratch) — the ready page a new site starts with, made with no AI.

2026-11-09: "On the blank site, use a nice ready header, Hero area and footer. Header and Footer should be component
by default. In the header, use a nice dropdown. Make sure all those are responsive too."

make(site, name) writes index.html, theme.css (colours + fonts the Style panel edits) and style.css, then makes the header
and footer shared components (parts/header.html, parts/footer.html, gsparts.py) and gives the main menu a Services dropdown
through gsmenu.write, so it's the same dropdown the Menu panel edits. The phone menu (a panel under the header, opened by
the menu button) is rebuilt by the Menu panel too.

  python3 gsblank.py <empty folder> "Site name"      (a test: writes the files there)
"""
import html, json, re, sys, time
from pathlib import Path

import gsmenu, gsparts

LOGO_MARK = ('<svg class="logo-mark" viewBox="0 0 32 32" width="30" height="30" aria-hidden="true"><rect width="32" height="32" rx="9" fill="var(--gs-brand)"/>'
             '<circle cx="13" cy="16" r="6" fill="none" stroke="var(--gs-on-brand)" stroke-width="2.4"/><circle cx="21" cy="16" r="3.2" fill="var(--gs-on-brand)"/></svg>')
ARROW = ('<svg viewBox="0 0 24 24" width="18" height="18" fill="none" aria-hidden="true"><path d="M5 12h14M13 6l6 6-6 6" stroke="currentColor" '
         'stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>')

HEADER = """<header class="site-header" data-gs-part="header">
  <div class="wrap header-row">
    <a class="logo" href="index.html">%(mark)s<span class="logo-text">%(name)s</span></a>
    <nav class="nav" aria-label="Main"><a href="index.html">Home</a><a href="#services">Services</a><a href="#about">About</a><a href="#contact">Contact</a></nav>
    <div class="head-actions">
      <a class="btn btn-small head-cta" href="#contact">Get started</a>
      <button class="menu-btn" type="button" aria-label="Open the menu" aria-expanded="false" data-gs-menu-toggle><span></span><span></span></button>
    </div>
  </div>
  <div class="mobile-menu">
    <nav class="mobile-nav" aria-label="Main menu"><a href="index.html">Home</a><a href="#services">Services</a><a href="#about">About</a><a href="#contact">Contact</a></nav>
    <a class="btn mobile-cta" href="#contact">Get started</a>
  </div>
  <script data-gs-nav>(()=>{const s=document.currentScript,h=s&&s.closest('header');if(!h)return;const b=h.querySelector('[data-gs-menu-toggle]');if(!b)return;
const set=(o)=>{h.classList.toggle('menu-open',o);b.setAttribute('aria-expanded',o?'true':'false');b.setAttribute('aria-label',o?'Close the menu':'Open the menu')};
b.addEventListener('click',()=>set(!h.classList.contains('menu-open')));
h.querySelectorAll('.mobile-menu a').forEach((a)=>a.addEventListener('click',()=>set(false)));
document.addEventListener('keydown',(e)=>{if(e.key==='Escape')set(false)});
addEventListener('resize',()=>{if(innerWidth>900)set(false)})})();</script>
</header>"""

FOOTER = """<footer class="site-footer" data-gs-part="footer">
  <div class="wrap">
    <div class="foot-grid">
      <div class="foot-brand">
        <a class="logo" href="index.html">%(mark)s<span class="logo-text">%(name)s</span></a>
        <p>A short line about what you do and who you do it for. Click to change it.</p>
      </div>
      <div class="foot-col">
        <p class="foot-title">Pages</p>
        <ul class="foot-links"><li><a href="index.html">Home</a></li><li><a href="#services">Services</a></li><li><a href="#about">About</a></li><li><a href="#contact">Contact</a></li></ul>
      </div>
      <div class="foot-col">
        <p class="foot-title">Services</p>
        <ul class="foot-links"><li><a href="#services">Service one</a></li><li><a href="#services">Service two</a></li><li><a href="#services">Service three</a></li></ul>
      </div>
      <div class="foot-col">
        <p class="foot-title">Get in touch</p>
        <ul class="foot-links"><li><a href="mailto:hello@yourbusiness.com">hello@yourbusiness.com</a></li><li><a href="tel:+10000000000">+1 (000) 000-0000</a></li><li>Your street, Your city</li></ul>
      </div>
    </div>
    <div class="foot-bottom"><p>&copy; %(year)s %(name)s. All rights reserved.</p><a class="to-top" href="#top">Back to top</a></div>
  </div>
</footer>"""

PAGE = """<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>%(name)s</title>
<link rel="preconnect" href="https://fonts.googleapis.com"><link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link href="https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700&display=swap" rel="stylesheet">
<link rel="stylesheet" href="theme.css">
<link rel="stylesheet" href="style.css">
</head>
<body id="top">
%(header)s
<main>
  <section class="hero">
    <div class="wrap hero-grid">
      <div class="hero-copy">
        <p class="pill"><span class="pill-dot"></span>Welcome to %(name)s</p>
        <h1>Your website starts here</h1>
        <p class="lead">Say what you do and why people choose you, in a sentence or two. Click any text to change it, add parts from the toolbar or Blocks, and ask the AI whenever you want help.</p>
        <div class="hero-actions">
          <a class="btn" href="#contact">Get started %(arrow)s</a>
          <a class="btn btn-ghost" href="#services">See our services</a>
        </div>
      </div>
      <div class="hero-art" aria-hidden="true">
        <div class="art-glow"></div>
        <div class="art-card art-main"><span class="art-bar w60"></span><span class="art-bar w40"></span><span class="art-block"></span><span class="art-row"><span class="art-chip"></span><span class="art-chip"></span><span class="art-chip"></span></span></div>
        <div class="art-card art-float"><span class="art-dot"></span><span class="art-lines"><span class="art-bar w70"></span><span class="art-bar w45"></span></span></div>
      </div>
    </div>
  </section>
  <section class="section" id="services">
    <div class="wrap">
      <div class="sec-head"><p class="eyebrow">Services</p><h2>What we offer</h2><p class="sec-lead">A short introduction to your services. Change these cards to fit your business.</p></div>
      <div class="cards">
        <article class="card"><span class="card-num">01</span><h3>Service one</h3><p>Describe this service in a sentence or two: what it is and who it helps.</p></article>
        <article class="card"><span class="card-num">02</span><h3>Service two</h3><p>Describe this service in a sentence or two: what it is and who it helps.</p></article>
        <article class="card"><span class="card-num">03</span><h3>Service three</h3><p>Describe this service in a sentence or two: what it is and who it helps.</p></article>
      </div>
    </div>
  </section>
  <section class="section section-alt" id="about">
    <div class="wrap split">
      <div><p class="eyebrow">About</p><h2>Tell your story</h2></div>
      <p class="sec-lead">Who you are, how you started and what makes your work different. A few honest lines here help visitors trust you.</p>
    </div>
  </section>
  <section class="section" id="contact">
    <div class="wrap contact-box">
      <div><h2>Let's work together</h2><p class="sec-lead">Tell visitors how to reach you: your email, phone number or address.</p></div>
      <a class="btn" href="mailto:hello@yourbusiness.com">Contact us %(arrow)s</a>
    </div>
  </section>
</main>
%(footer)s
</body>
</html>
"""

CSS = """* { box-sizing: border-box; }
html, body { margin: 0; }
html { scroll-behavior: smooth; }
body { font-family: var(--gs-font-body); color: var(--gs-text); background: var(--gs-bg); font-size: 17px; line-height: 1.6; -webkit-font-smoothing: antialiased; }
img { max-width: 100%; display: block; }
a { color: inherit; }
/* the page width and side space are size styles (Styles → Sizes: Page width, Side space; QA 2026-11-18) */
:root { --container: 1180px; --gutter: 24px; }
.wrap { width: min(var(--container), 100%% - 2 * var(--gutter)); margin: 0 auto; }
h1, h2, h3 { font-family: var(--gs-font-heading); color: var(--gs-text); }

/* buttons */
.btn { display: inline-flex; align-items: center; justify-content: center; gap: 8px; padding: 14px 24px; border-radius: 999px; border: 1px solid var(--gs-brand); background: var(--gs-brand); color: var(--gs-on-brand) !important; font-weight: 600; font-size: 16px; line-height: 1.2; text-decoration: none; transition: transform .2s ease, box-shadow .2s ease, background .2s ease; }
.btn:hover { transform: translateY(-1px); box-shadow: 0 10px 24px -10px var(--gs-brand); }
.btn svg { flex: none; }
.btn-small { padding: 10px 18px; font-size: 14.5px; }
.btn-ghost { background: transparent; color: var(--gs-text) !important; border-color: var(--gs-border); }
.btn-ghost:hover { background: var(--gs-surface); box-shadow: none; }

/* header */
.site-header { position: sticky; top: 0; z-index: 50; background: color-mix(in srgb, var(--gs-bg) 88%, transparent); -webkit-backdrop-filter: saturate(1.6) blur(14px); backdrop-filter: saturate(1.6) blur(14px); border-bottom: 1px solid var(--gs-border); }
.header-row { display: flex; align-items: center; gap: 32px; min-height: 76px; }
.logo { display: inline-flex; align-items: center; gap: 10px; font-weight: 700; font-size: 19px; letter-spacing: -0.015em; text-decoration: none; color: var(--gs-text); flex: none; }
.logo-mark { flex: none; display: block; }
.nav { display: flex; align-items: center; gap: 30px; margin-left: auto; }
.nav a { text-decoration: none; font-weight: 500; font-size: 15px; color: var(--gs-muted); transition: color .15s ease; }
.nav a:hover, .nav a[aria-current="page"] { color: var(--gs-text); }
.head-actions { display: flex; align-items: center; gap: 12px; }
.menu-btn { display: none; width: 44px; height: 44px; border-radius: 12px; border: 1px solid var(--gs-border); background: var(--gs-bg); cursor: pointer; padding: 0; place-content: center; gap: 6px; }
.menu-btn span { display: block; width: 18px; height: 2px; border-radius: 2px; background: var(--gs-text); transition: transform .25s ease; }
.site-header.menu-open .menu-btn span:first-child { transform: translateY(4px) rotate(45deg); }
.site-header.menu-open .menu-btn span:last-child { transform: translateY(-4px) rotate(-45deg); }
.mobile-menu { display: none; }

/* hero */
.hero { padding: 104px 0 112px; overflow: hidden; }
.hero-grid { display: grid; grid-template-columns: 1.05fr .95fr; gap: 64px; align-items: center; }
.pill { display: inline-flex; align-items: center; gap: 8px; margin: 0 0 24px; padding: 6px 14px 6px 10px; border-radius: 999px; background: var(--gs-surface); border: 1px solid var(--gs-border); font-size: 14px; font-weight: 500; color: var(--gs-muted); }
.pill-dot { width: 8px; height: 8px; border-radius: 50%%; background: var(--gs-brand); box-shadow: 0 0 0 4px color-mix(in srgb, var(--gs-brand) 18%%, transparent); }
h1 { margin: 0 0 22px; font-size: clamp(42px, 6vw, 72px); line-height: 1.03; letter-spacing: -0.035em; font-weight: 700; max-width: 13ch; }
.lead { margin: 0 0 36px; font-size: 19px; color: var(--gs-muted); max-width: 46ch; }
.hero-actions { display: flex; flex-wrap: wrap; gap: 12px; }
.hero-art { position: relative; aspect-ratio: 1 / .92; border-radius: 28px; background: linear-gradient(140deg, color-mix(in srgb, var(--gs-brand) 22%%, var(--gs-surface)), var(--gs-surface) 55%%, color-mix(in srgb, var(--gs-brand) 10%%, var(--gs-surface))); border: 1px solid var(--gs-border); overflow: hidden; }
.art-glow { position: absolute; width: 70%%; aspect-ratio: 1; right: -18%%; top: -22%%; border-radius: 50%%; background: radial-gradient(circle, color-mix(in srgb, var(--gs-brand) 45%%, transparent), transparent 68%%); }
.art-card { position: absolute; background: var(--gs-bg); border: 1px solid var(--gs-border); border-radius: 18px; box-shadow: 0 30px 60px -30px rgba(17, 19, 24, .35); }
.art-main { left: 11%%; right: 11%%; top: 16%%; bottom: 20%%; padding: 26px; display: flex; flex-direction: column; gap: 12px; }
.art-bar { display: block; height: 10px; border-radius: 6px; background: var(--gs-border); }
.art-bar.w60 { width: 60%%; height: 14px; background: color-mix(in srgb, var(--gs-text) 80%%, transparent); } .art-bar.w40 { width: 40%%; }
.art-bar.w70 { width: 70%%; } .art-bar.w45 { width: 45%%; }
.art-block { flex: 1; border-radius: 12px; background: linear-gradient(135deg, color-mix(in srgb, var(--gs-brand) 70%%, white), var(--gs-brand)); opacity: .9; }
.art-row { display: flex; gap: 10px; } .art-chip { flex: 1; height: 34px; border-radius: 10px; background: var(--gs-surface); border: 1px solid var(--gs-border); }
.art-float { left: 4%%; bottom: 9%%; width: 46%%; padding: 16px; display: flex; align-items: center; gap: 12px; }
.art-dot { flex: none; width: 34px; height: 34px; border-radius: 50%%; background: var(--gs-brand); }
.art-lines { flex: 1; display: grid; gap: 8px; }

/* sections */
.section { padding: 104px 0; }
.section-alt { background: var(--gs-surface); }
.eyebrow { margin: 0 0 14px; font-size: 13.5px; font-weight: 600; letter-spacing: .08em; text-transform: uppercase; color: var(--gs-brand); }
h2 { margin: 0 0 14px; font-size: clamp(30px, 4vw, 46px); line-height: 1.1; letter-spacing: -0.025em; font-weight: 700; }
.sec-head { max-width: 640px; margin-bottom: 48px; }
.sec-lead { margin: 0; color: var(--gs-muted); font-size: 18px; max-width: 52ch; }
.cards { display: grid; grid-template-columns: repeat(3, 1fr); gap: 20px; }
.card { padding: 30px; border-radius: 20px; border: 1px solid var(--gs-border); background: var(--gs-bg); transition: transform .2s ease, box-shadow .2s ease; }
.card:hover { transform: translateY(-3px); box-shadow: 0 24px 48px -28px rgba(17, 19, 24, .3); }
.card-num { display: inline-grid; place-items: center; width: 40px; height: 40px; margin-bottom: 22px; border-radius: 12px; background: color-mix(in srgb, var(--gs-brand) 12%%, transparent); color: var(--gs-brand); font-weight: 700; font-size: 14px; }
.card h3 { margin: 0 0 8px; font-size: 21px; letter-spacing: -0.015em; }
.card p { margin: 0; color: var(--gs-muted); font-size: 16px; }
.split { display: grid; grid-template-columns: 1fr 1fr; gap: 48px; align-items: end; }
.contact-box { display: flex; align-items: center; justify-content: space-between; gap: 32px; padding: 56px; border-radius: 28px; background: var(--gs-surface); border: 1px solid var(--gs-border); }

/* footer */
.site-footer { padding: 72px 0 32px; border-top: 1px solid var(--gs-border); font-size: 15px; color: var(--gs-muted); }
.foot-grid { display: grid; grid-template-columns: 1.6fr 1fr 1fr 1.2fr; gap: 40px; }
.foot-brand p { margin: 16px 0 0; max-width: 32ch; }
.foot-title { margin: 0 0 14px; font-size: 14px; font-weight: 600; color: var(--gs-text); }
.foot-links { list-style: none; margin: 0; padding: 0; display: grid; gap: 10px; }
.foot-links a { text-decoration: none; transition: color .15s ease; }
.foot-links a:hover { color: var(--gs-text); }
.foot-bottom { display: flex; align-items: center; justify-content: space-between; gap: 16px; flex-wrap: wrap; margin-top: 56px; padding-top: 24px; border-top: 1px solid var(--gs-border); font-size: 14px; }
.foot-bottom p { margin: 0; }
.to-top { text-decoration: none; } .to-top:hover { color: var(--gs-text); }

/* tablet and phone */
@media (max-width: 900px) {
  .nav, .head-cta { display: none; }
  .menu-btn { display: grid; }
  .head-actions { margin-left: auto; }
  .site-header.menu-open .mobile-menu { display: grid; gap: 20px; padding: 8px 24px 28px; border-top: 1px solid var(--gs-border); background: var(--gs-bg); max-height: calc(100vh - 76px); overflow-y: auto; }
  .mobile-nav { display: grid; gap: 4px; }
  .mobile-nav > a, .mobile-nav .gs-sub-group > a { display: block; padding: 10px 0; font-size: 20px; font-weight: 600; letter-spacing: -0.01em; text-decoration: none; }
  .mobile-nav .gs-sub-list { display: grid; gap: 2px; margin: -4px 0 8px 2px; padding-left: 14px; border-left: 2px solid var(--gs-border); }
  .mobile-nav a.gs-sub { display: block; padding: 7px 0; font-size: 16px; font-weight: 500; text-decoration: none; color: var(--gs-muted); opacity: 1; }
  .mobile-cta { justify-self: start; }
  .hero-art { max-width: 620px; aspect-ratio: 16 / 11; }
  .hero { padding: 64px 0 80px; }
  .hero-grid { grid-template-columns: 1fr; gap: 48px; }
  .cards { grid-template-columns: 1fr 1fr; }
  .split { grid-template-columns: 1fr; gap: 16px; }
  .contact-box { flex-direction: column; align-items: flex-start; padding: 40px; }
  .foot-grid { grid-template-columns: 1fr 1fr; }
  .foot-brand { grid-column: 1 / -1; }
}
@media (max-width: 600px) {
  :root { --gutter: 16px; }
  .header-row { min-height: 66px; }
  .section { padding: 72px 0; }
  .cards { grid-template-columns: 1fr; }
  .contact-box { padding: 32px 24px; }
  .lead { font-size: 17.5px; }
  .hero-actions .btn { flex: 1 1 100%%; }
}
@media (prefers-reduced-motion: reduce) { html { scroll-behavior: auto; } .btn, .card, .menu-btn span { transition: none; } }
"""

THEME = """:root {
  --gs-bg: #ffffff; --gs-surface: #f5f6f8; --gs-text: #111318; --gs-muted: #5b606b; --gs-border: #e6e8ec;
  --gs-brand: #2753f5; --gs-on-brand: #ffffff;
  --gs-font-heading: "Inter", system-ui, -apple-system, "Segoe UI", sans-serif; --gs-font-body: "Inter", system-ui, -apple-system, "Segoe UI", sans-serif;
}
"""

MENU = [{"label": "Home", "href": "index.html", "children": []},
        {"label": "Services", "href": "#services", "children": [{"label": "Service one", "href": "#services"},
                                                                {"label": "Service two", "href": "#services"},
                                                                {"label": "Service three", "href": "#services"}]},
        {"label": "About", "href": "#about", "children": []},
        {"label": "Contact", "href": "#contact", "children": []}]


# 2026-11-18 tester: the two menu lines looked one thin, one bold. 2px lines + a 5px gap in the 42px inside of the button
# sat on a half pixel (16.5px), so one line was smeared over two pixel rows. 6px gap → whole pixels. Sites made earlier get
# the same three lines fixed in their style.css (exact old text only: anything the owner changed is left alone).
BURGER_FIX = [(a, b) for a, b in [
    ("place-content: center; gap: 5px; }", "place-content: center; gap: 6px; }"),
    ("span:first-child { transform: translateY(3.5px) rotate(45deg); }", "span:first-child { transform: translateY(4px) rotate(45deg); }"),
    ("span:last-child { transform: translateY(-3.5px) rotate(-45deg); }", "span:last-child { transform: translateY(-4px) rotate(-45deg); }")]]


def burger_fix_text(css):
    """→ fixed style text, or None. Only a style that has the blank site's own menu button rule."""
    if ".menu-btn { display: none; width: 44px; height: 44px;" not in css or "gap: 5px; }" not in css: return None
    out = css
    for a, b in BURGER_FIX: out = out.replace(a, b)
    return out if out != css else None


def make(site, name):
    """Write the blank site into `site`: the page, its styles, the header + footer components and the dropdown menu."""
    site = Path(site); site.mkdir(parents=True, exist_ok=True)
    v = {"name": html.escape(name), "year": time.strftime("%Y"), "mark": LOGO_MARK, "arrow": ARROW}
    head, foot = HEADER % v, FOOTER % v
    (site / "index.html").write_text(PAGE % dict(v, header=head, footer=foot))
    (site / "theme.css").write_text(THEME)
    (site / "style.css").write_text(CSS.replace("%%", "%"))
    # the header and footer are components from the start (parts/, gsparts.py), named the way the Components panel shows them
    (site / "parts").mkdir(exist_ok=True)
    (site / "parts" / "header.html").write_text(head.strip() + "\n")
    (site / "parts" / "footer.html").write_text(foot.strip() + "\n")
    (site / "parts" / gsparts.LIB).write_text(json.dumps({"header": {"label": "Header", "kind": "header", "made": "index.html"},
                                                          "footer": {"label": "Footer", "kind": "footer", "made": "index.html"}}, indent=1))
    try: gsmenu.write(site, MENU, "main")         # the Services dropdown, made the Menu panel's way (desktop dropdown + phone list)
    except Exception as e:
        print("[blank] menu", repr(e)[:200], flush=True); gsparts.build(site)
    return site


if __name__ == "__main__":
    if len(sys.argv) < 2: sys.exit(__doc__)
    print(make(sys.argv[1], sys.argv[2] if len(sys.argv) > 2 else "My website"))
