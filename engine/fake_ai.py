"""Team UI tests only (WS_FAKE_AI=1): a pretend AI that speaks Claude Code's stream-json, so the chat, the
progress, the visual builder and the CMS can be tested without a real AI or anyone's plan.

  first message      → asks two questions with Choices lines
  any later message  → "builds" a small two-page site with a CMS blog and hands it over
  "error" / "limit"  → the failure messages
"""
import json, os, sys, time
from pathlib import Path

text = sys.argv[1] if len(sys.argv) > 1 else ""
W = Path.home() / "work"; P = W / "saltmoor-ceramics"
say = lambda o: (print(json.dumps(o), flush=True), time.sleep(0.4))
ai = lambda t: say({"type": "assistant", "message": {"content": [{"type": "text", "text": t}]}})
tool = lambda cmd: say({"type": "assistant", "message": {"content": [{"type": "tool_use", "name": "Bash", "input": {"command": cmd}}]}})
say({"type": "system", "subtype": "init", "session_id": "fake-session"})

if "limit" in text.lower():
    say({"type": "result", "subtype": "error", "is_error": True, "result": "You've hit your usage limit · resets 6pm"}); sys.exit(0)
if "error" in text.lower():
    print("boom", file=sys.stderr); sys.exit(1)

if not P.exists() and "Bilvo." in text:
    tool("python3 ~/.claude/skills/vanlo-ui/gs.py start .")
    ai("👋 A few quick questions first, then we start building.\n\nI'm using a warm, photo-led design made for studios and makers. Bilvo needs a few details to do it well.\n\n**1. Who are your customers?** Pick the closest.\nChoices: Locals | Tourists | Both\n\n**2. Which pages do you want?**\nChoices: Let AI decide (recommended) | Home only | Home + Classes, Shop, About\n\n**3. Do you have your own photos?** Attach them with the paperclip if you do.\nChoices: Find great photos for me (recommended) | I'll upload mine\n\nBilvo checks your pages in Bilvo Cloud. Your contact details are removed before anything is uploaded.\n\n**In a hurry?** Reply **just build it** and I'll choose everything for you.")
    say({"type": "result", "subtype": "success", "result": "", "session_id": "fake-session"}); sys.exit(0)

if (P / "index.html").exists():
    tool("python3 ~/.claude/skills/vanlo-ui/gs.py revise saltmoor-ceramics")
    ai("Done. I made that change: \"%s\"" % text[:120])
    st = json.loads((P / ".grayskills" / "state.json").read_text()); st["preview_src"] = str(time.time())
    (P / ".grayskills" / "state.json").write_text(json.dumps(st))
    say({"type": "result", "subtype": "success", "result": "", "session_id": "fake-session"}); sys.exit(0)

def state(step, done, progress):
    (P / ".grayskills").mkdir(parents=True, exist_ok=True)
    (P / ".grayskills" / "state.json").write_text(json.dumps({"step": step, "skill": "vanlo-ui", "progress": progress, "ux_done": done,
        "clock_start": time.time() - 300, "estimate": 25}))
state("plan", ["brief"], 10); tool("python3 ~/.claude/skills/vanlo-ui/gs.py answers saltmoor-ceramics")
tool("python3 ~/.claude/skills/vanlo-ui/gs.py director-plan saltmoor-ceramics"); state("build", ["brief", "plan", "picked"], 30)
# the page grows section by section, like a real build, so the live view has something to show
HEAD = '<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><title>Saltmoor Ceramics</title><link rel="stylesheet" href="style.css"></head><body>'
SECS = ['<header data-gs-section="header"><a href="index.html"><b>Saltmoor Ceramics</b></a></header>',
        '<section data-gs-section="hero" style="padding:80px 8vw"><h1 style="font-size:56px">Handmade mugs and bowls from Bristol</h1><p>Wheel-thrown in small batches.</p></section>',
        '<section data-gs-section="classes" style="padding:80px 8vw;background:#efe6da"><h2>Weekend wheel-throwing classes</h2><p>Two hours, all clay included.</p></section>',
        '<section data-gs-section="visit" style="padding:80px 8vw"><h2>Visit the studio</h2><p>12 Harbour Lane, Bristol.</p></section>']
(P / "style.css").write_text(":root{--ink:#1d1b19;--paper:#f6f1ea}body{margin:0;background:var(--paper);color:var(--ink);font:17px/1.6 system-ui}")
for i in range(1, len(SECS) + 1):
    (P / "index.html").write_text(HEAD + "".join(SECS[:i]) + "</body></html>"); tool("Writing index.html"); time.sleep(3)
state("checks", ["brief", "plan", "picked", "photos"], 60)
for s in ["photo-shortlist", "check", "check", "director", "handover"]:
    tool("python3 ~/.claude/skills/vanlo-ui/gs.py %s saltmoor-ceramics" % s); time.sleep(1.5)
(P / ".grayskills").mkdir(parents=True, exist_ok=True); (P / "cms").mkdir(exist_ok=True); (P / "blog").mkdir(exist_ok=True)
(P / "style.css").write_text(""":root { --ink: #1d1b19; --paper: #f6f1ea; --brand: #9a4f2e; --font-head: Georgia, serif; --font-body: system-ui, sans-serif; }
body { margin: 0; background: var(--paper); color: var(--ink); font: 17px/1.6 var(--font-body); }
header, section, footer { padding: 56px 8vw; } h1, h2, h3 { font-family: var(--font-head); line-height: 1.1; }
h1 { font-size: 56px; margin: 0 0 16px; } .btn { background: var(--brand); color: #fff; padding: 12px 22px; border-radius: 99px; text-decoration: none; display: inline-block; }
.grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(220px, 1fr)); gap: 20px; } .card { background: #fff; border-radius: 14px; padding: 18px; }
.card img, .hero img { width: 100%; border-radius: 10px; display: block; } .reveal { opacity: 0; }
""")
(P / "index.html").write_text("""<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8"><title>Saltmoor Ceramics</title><link rel="stylesheet" href="style.css"></head>
<body>
<header data-gs-section="header"><a href="index.html"><b>Saltmoor Ceramics</b></a> · <a href="about.html">About</a></header>
<section data-gs-section="hero" class="hero"><h1>Handmade mugs and bowls from Bristol</h1><p>Wheel-thrown in small batches, glazed by hand.</p><a class="btn" href="about.html">Book a class</a>
<img src="https://images.unsplash.com/photo-1565193566173-7a0ee3dbe261?w=1200" alt="Hands shaping clay on a wheel"></section>
<section data-gs-section="classes" class="reveal"><h2>Weekend wheel-throwing classes</h2><p>Two hours, all clay and firing included. Six people per class.</p></section>
<section data-gs-section="journal"><h2>From the studio</h2>
<div class="grid" data-gs-collection="posts" data-gs-limit="3"><template data-gs-item><article class="card"><img data-gs-field="image"><h3 data-gs-field="title"></h3><p data-gs-field="excerpt"></p><a data-gs-link>Read</a></article></template></div></section>
<footer data-gs-section="footer"><p>Saltmoor Ceramics · 12 Harbour Lane, Bristol</p></footer>
<script>document.querySelectorAll('.reveal').forEach(e => e.style.opacity = 1)</script>
</body></html>
""")
(P / "about.html").write_text("""<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8"><title>About · Saltmoor Ceramics</title><link rel="stylesheet" href="style.css"></head>
<body><header data-gs-section="header"><a href="index.html"><b>Saltmoor Ceramics</b></a> · <a href="about.html">About</a></header>
<section data-gs-section="story"><h1>Our story</h1><p>Started in a garden shed in 2019, now a bright studio by the harbour.</p></section>
<footer data-gs-section="footer"><p>Saltmoor Ceramics · 12 Harbour Lane, Bristol</p></footer></body></html>
""")
(P / "blog" / "_post.html").write_text("""<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8"><title>Post</title><link rel="stylesheet" href="../style.css"></head>
<body><header data-gs-section="header"><a href="../index.html"><b>Saltmoor Ceramics</b></a></header>
<section data-gs-section="post"><h1 data-gs-field="title"></h1><img data-gs-field="image" style="max-width:640px"><div data-gs-field="body"></div></section></body></html>
""")
(P / "cms" / "schema.json").write_text(json.dumps({"collections": {"posts": {"label": "Journal posts", "sort": "-date", "detail": "blog/_post.html", "path": "blog/{slug}.html",
    "fields": [{"name": "title", "type": "text"}, {"name": "date", "type": "date"}, {"name": "image", "type": "image"}, {"name": "excerpt", "type": "text"}, {"name": "body", "type": "richtext"}]}}}))
(P / "cms" / "posts.json").write_text(json.dumps([
    {"slug": "new-glazes", "title": "Three new autumn glazes", "date": "2026-10-10", "image": "https://images.unsplash.com/photo-1610701596007-11502861dcfa?w=800", "excerpt": "Rust, moss and sea salt.", "body": "<p>We spent the summer testing.</p>"},
    {"slug": "first-class", "title": "What happens in your first class", "date": "2026-09-20", "image": "https://images.unsplash.com/photo-1578749556568-bc2c40e68b61?w=800", "excerpt": "No experience needed.", "body": "<p>You will make two pieces.</p>"}]))
os.system("python3 /opt/gsws/gscms.py build %s >/dev/null" % P)
(P / ".grayskills" / "state.json").write_text(json.dumps({"step": "handed-over", "skill": "vanlo-ui", "progress": 100,
    "ux_done": ["brief", "plan", "picked", "photos", "checks", "reviews", "director", "ready"], "director": {"ok": True, "total": 92},
    "preview_src": str(time.time()), "times": {"handover": 1}, "clock_start": time.time() - 600, "estimate": 25}))
ai("✅ Your site is ready (Design Director score 92).\n\nYour site is ready in the builder. Click any text to change it, or ask me for bigger changes.")
say({"type": "result", "subtype": "success", "result": "", "session_id": "fake-session"})
