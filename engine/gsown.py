#!/usr/bin/env python3
"""Bilvo's own look in 3 commands instead of ~25 (2026-11-10: "Yes, test them" — fewer AI steps = far less AI:
every AI step re-reads the whole conversation, so one command that runs all the free tools in a row saves most of it).

  python3 /opt/gsws/gsown.py start  <folder> --brief "<business, audience, mood>" --name "<business name>" [--colors "#hex"] [--fonts "H / B"]
      → restyle (own fonts, colours, corners) + the section menu. Then write .grayskills/plan.json.
  python3 /opt/gsws/gsown.py layout <folder>
      → applies plan.json, then prints every text spot (slots) and the photo library's best photos for every photo spot.
        Then write .grayskills/fill.json; for a photo use {"p1": {"lib": "<photo id from photo_choices>", "alt": "..."}}.
        It also lists the design's drawings (art): decide each one in fill.json "art" — keep / drop / redraw (see ART_RULE).
  python3 /opt/gsws/gsown.py done   <folder>
      → downloads the picked library photos, fills the words, joins/checks the bands, checks contrast and runs the finish
        check. Prints HANDED OVER, or ONLY what is left to fix (fix it in plan.json / fill.json and run `done` again).

The single tools (gsrestyle / gsshuffle / gstemplate / gsphotolib / gsquick) still work one by one; never needed here.
"""
import json, re, subprocess, sys
from pathlib import Path

T = "/opt/gsws/"


def run(args, timeout=600, retry=True):
    """One Bilvo tool, once more if it fails (as the rule book says). → (ok, output)"""
    for _ in range(2 if retry else 1):
        try: r = subprocess.run(["python3"] + [str(a) for a in args], capture_output=True, text=True, timeout=timeout)
        except subprocess.TimeoutExpired: out, ok = "timed out", False
        else: out, ok = (r.stdout + ("\n" + r.stderr if r.returncode and r.stderr else "")).strip(), r.returncode == 0
        if ok: return True, out
    return False, out


def tail(text, n=40): return "\n".join(text.splitlines()[-n:])


def start(folder, brief, name, colors="", fonts=""):
    g = Path(folder) / ".grayskills"; g.mkdir(exist_ok=True)
    (g / "own-brief.json").write_text(json.dumps({"brief": brief, "name": name}))
    args = [T + "gsrestyle.py", "restyle", folder, "--brief", brief, "--name", name]
    if colors: args += ["--colors", colors]
    if fonts: args += ["--fonts", fonts]
    ok, out = run(args)
    if not ok: return "STOP: Bilvo's style step failed twice. Tell the customer the build hit a problem on Bilvo's side.\n" + tail(out, 8)
    ok2, menu = run([T + "gsshuffle.py", "menu", folder])
    if not ok2: return "STOP: the section menu failed twice.\n" + tail(menu, 8)
    return ("LOOK: " + tail(out, 2) + "\n\nMENU (write .grayskills/plan.json from this, then run `gsown.py layout`):\n" + menu)


LIB_ART = Path(__file__).resolve().parent / "library" / "illustrations"
MAX_REDRAW = 2
MAX_TRIES = 2          # failed redraws of one drawing before the design's own drawing simply stays
ART_RULE = ("Drawings (2026-11-11: \"The artwork can come from design if it really fits with the niche. Only need custom design "
            "when it doesn't fit and still need one to match the content or user need.\"). For EVERY id in `art` put one choice in "
            "fill.json \"art\": \"keep\" when what it shows fits THIS business (its words are normal slots: fill them); \"drop\" when "
            "the section reads fine without a picture; \"redraw\" only when it doesn't fit but the section still needs a visual: then "
            "write .grayskills/art/<id>.html in the same command (ONE root element with class \"il\" (or \"mk\"), only the design's "
            "own il-/mk parts from art_guide, the business's real nouns, at most 12 words, no <script>, no style attributes except "
            "--custom-property widths). At most %d redraws per site (more are ignored); a redraw that fails twice is dropped and the design's drawing stays; never redraw a drawing that already fits." % MAX_REDRAW)


def _art_roots(soup):
    """The design's drawings and product mock-ups: top-level elements with class il or mk inside a section."""
    out = []
    for el in soup.find_all(class_=lambda c: c and any(x in ("il", "mk") for x in (c if isinstance(c, list) else c.split()))):
        if el.find_parent("template") or el.find_parent(class_=lambda c: c and any(x in ("il", "mk") for x in (c if isinstance(c, list) else c.split()))): continue
        if not el.find_parent(attrs={"data-gs-section": True}): continue
        out.append(el)
    return out


def art_spots(folder):
    """→ (spots, guide). Gives every drawing an id (data-gs-art="a1"…) the AI can name."""
    from bs4 import BeautifulSoup
    f = Path(folder) / "index.html"
    try: soup = BeautifulSoup(f.read_text(errors="ignore"), "html.parser")
    except Exception: return [], ""
    spots, changed, n = [], False, 0
    for el in _art_roots(soup):
        n += 1; aid = el.get("data-gs-art") or "a%d" % n
        if el.get("data-gs-art") != aid: el["data-gs-art"] = aid; changed = True
        words = " ".join(el.get_text(" ", strip=True).split()[:14])
        sec = el.find_parent(attrs={"data-gs-section": True})
        spots.append({"id": aid, "section": sec.get("data-gs-section") if sec else "", "shows": el.get("data-visual-why") or "",
                      "words": words})
    if changed: f.write_text(str(soup))
    try: skill = json.loads((Path(folder) / ".grayskills" / "template.json").read_text()).get("skill") or ""
    except Exception: skill = ""
    g = LIB_ART / (re.sub(r"-ui$", "", skill) + ".md")
    return spots, (str(g) if skill and g.exists() else "")


SAFE_STYLE = re.compile(r"^\s*(--[\w-]+\s*:\s*(?:(?!url\(|expression|@import|\\)[^;{}<>]){1,40};?\s*)+$", re.I)
BANNED = ["script", "style", "link", "meta", "base", "iframe", "frame", "object", "embed", "form", "input", "button", "textarea",
          "select", "a", "foreignobject", "audio", "video", "set", "animate", "animatetransform", "animatemotion", "use-external",
          "image", "feimage", "track", "source", "picture"]


def _local(v):
    """A file of this site or a #sprite id — never a web address or a javascript:/data: trick (browsers drop tabs and
    newlines inside an address and read \\ as /, so those are taken out first)."""
    v = re.sub(r"[\s\x00-\x1f\x7f]", "", " ".join(v) if isinstance(v, list) else str(v or "")).replace("\\", "/")
    v = re.sub(r"(?i)&(#0*58|#x0*3a|colon);?", ":", v)
    return not re.match(r"(?i)^(?:[a-z][a-z0-9+.-]*:|/{2})", v) and ".." not in v and not re.search(r"(?i)\burl\(", v)


def art_apply(folder, choices):
    """keep / drop / redraw each drawing (after the words are in). → list of what is still wrong."""
    from bs4 import BeautifulSoup
    if not isinstance(choices, dict) or not choices: return []
    f = Path(folder) / "index.html"; soup = BeautifulSoup(f.read_text(errors="ignore"), "html.parser")
    all_ = _art_roots(soup)
    if all_ and not any(el.get("data-gs-art") for el in all_):             # a later step rewrote the page: same order, same ids
        for i, el in enumerate(all_, 1): el["data-gs-art"] = "a%d" % i
    roots = {el.get("data-gs-art"): el for el in all_ if el.get("data-gs-art")}
    left, redrawn, changed = [], 0, False
    tf = Path(folder) / ".grayskills" / "art" / "tries.json"          # never a loop (2026-11-11): 2 failed tries → keep
    try: tries = json.loads(tf.read_text())
    except Exception: tries = {}
    def fail(aid, msg):
        tries[aid] = tries.get(aid, 0) + 1
        if tries[aid] < MAX_TRIES: left.append(msg + " (try %d of %d, then the design's drawing stays)" % (tries[aid], MAX_TRIES))
    for aid, ch in choices.items():
        el = roots.get(aid)
        if el is None or el.parent is None: continue                          # gone already (its box went with another drop)
        mode = ch if isinstance(ch, str) else ("redraw" if isinstance(ch, dict) and ch.get("redraw") is not None else "keep")
        if mode == "drop":
            box = el.parent; el.decompose(); changed = True
            for _ in range(3):                                               # a card / grid cell that only held the drawing goes too
                if box is None or box.has_attr("data-gs-section") or box.name in ("body", "html", "main"): break
                if box.get_text(strip=True) or box.find(["img", "picture", "video", "svg", "canvas", "iframe", "a", "button", "form"]): break
                if box.find(attrs={"data-gs-art": True}) or box.find(class_=lambda c: c and any(x in ("il", "mk") for x in (c if isinstance(c, list) else c.split()))): break   # another drawing lives here
                up = box.parent; box.decompose(); box = up
            continue
        if mode != "redraw": continue
        if redrawn >= MAX_REDRAW or tries.get(aid, 0) >= MAX_TRIES: continue      # over the cap / tried twice: the design's drawing stays
        src = Path(folder) / ".grayskills" / "art" / (aid + ".html")
        if not src.exists(): fail(aid, "- art %s: write .grayskills/art/%s.html (or keep / drop it)" % (aid, aid)); continue
        raw = src.read_text(errors="ignore")
        if len(raw) > 24000: fail(aid, "- art %s: the drawing is too big (keep it under 24,000 characters, about 150 parts)" % aid); continue
        frag = BeautifulSoup(raw, "html.parser")
        tops = [x for x in frag.contents if getattr(x, "name", None)]
        bad = ""
        if len(tops) != 1: bad = "one root element"
        else:
            new = tops[0]; cls = new.get("class") or []
            if not any(c in ("il", "mk") for c in cls): bad = 'the root needs class "il" (or "mk")'
            elif new.find(BANNED) or new.name in BANNED: bad = "no scripts, styles, links, frames, forms or buttons"
            elif any(a.lower().startswith("on") for t in [new] + new.find_all(True) for a in t.attrs): bad = "no on… attributes"
            elif any(not _local(t.get(a)) for t in [new] + new.find_all(True) for a in ("src", "href", "xlink:href", "srcset", "poster", "data") if t.get(a)):
                bad = "pictures and icons only from this site (#sprite or a file path), never a web address"
            elif any(t.get("style") and not SAFE_STYLE.match(t["style"]) for t in [new] + new.find_all(True)): bad = "style attributes may only set --custom-properties"
            elif len(new.get_text(" ", strip=True).split()) > 14: bad = "at most 12 words"
            elif len(new.find_all(True)) > 150: bad = "at most 150 parts"
        if bad: fail(aid, "- art %s: %s in .grayskills/art/%s.html" % (aid, bad, aid)); continue
        new["data-gs-art"] = aid
        for k in ("data-visual-why", "data-mock"):
            if el.get(k) is not None and new.get(k) is None: new[k] = el[k] if k == "data-mock" else (ch.get("redraw") if isinstance(ch, dict) and ch.get("redraw") else el[k])
        el.replace_with(new); redrawn += 1; changed = True
    if changed: f.write_text(str(soup))
    if tries: tf.parent.mkdir(parents=True, exist_ok=True); tf.write_text(json.dumps(tries))
    return left


def layout(folder):
    g = Path(folder) / ".grayskills"; plan = g / "plan.json"
    if not plan.exists(): return "Write .grayskills/plan.json first (from the menu `start` printed)."
    ok, out = run([T + "gsshuffle.py", "apply", folder, plan], retry=False)
    try: res = json.loads(out[out.index("{"):])
    except Exception: res = None
    if res is None and not ok: return "STOP: applying the plan failed.\n" + tail(out, 10)
    problems = (res or {}).get("problems") or []
    if problems: return "FIX plan.json, then run `gsown.py layout` again:\n- " + "\n- ".join(map(str, problems))
    try:                                    # sections named for what they are (2026-11-12), before anything uses the names
        import gspagecheck
        gspagecheck.fix_section_names(folder)
    except Exception as e: print("[names] kept the design's names: %r" % e, file=sys.stderr)
    ok2, sl = run([T + "gstemplate.py", "slots", folder])
    try: slots = json.loads(sl)
    except Exception: return "STOP: couldn't read the text spots.\n" + tail(sl, 6)
    try: brief = json.loads((g / "own-brief.json").read_text())
    except Exception: brief = {"brief": "", "name": ""}
    choices = {}
    want = ["%s@1600x1200|%s" % (p["id"], (p.get("shows") or "a photo")[:120]) for p in slots.get("photos", [])]
    if want:
        ok3, lib = run([T + "gsphotolib.py", "find", folder, (brief.get("brief") or brief.get("name") or "business")[:120]] + want, timeout=300)
        cur = None
        for line in lib.splitlines():
            m = re.match(r"^(\S+?)(?:@\d+x\d+)?:\s*$", line)
            if m: cur = m.group(1); choices[cur] = []; continue
            m = re.match(r"^\s+(\S+)\s+(.*?)\s+\(", line)
            if m and cur and len(choices[cur]) < 3: choices[cur].append([m.group(1), m.group(2)[:70]])
    art, guide = art_spots(folder)
    out_ = {"plan": "applied" if not problems else problems[:12], "slots": slots, "photo_choices": choices,
            "next": "Write .grayskills/fill.json (every spot for THIS business; no brand/dark/fonts; photos as "
                    "{\"p1\": {\"lib\": \"<id>\", \"alt\": \"what it shows\"}} from photo_choices"
                    + ("; \"art\": {\"a1\": \"keep\" | \"drop\" | {\"redraw\": \"<verb>: <what it shows>\"}}" if art else "")
                    + "), then run `gsown.py done`."}
    if art: out_.update(art=art, art_rule=ART_RULE, art_guide=guide or "copy the parts the design's other drawings use")
    return json.dumps(out_, ensure_ascii=False)


def done(folder):
    g = Path(folder) / ".grayskills"; ff = g / "fill.json"
    try: fill = json.loads(ff.read_text())
    except Exception: return "Write .grayskills/fill.json first (from what `layout` printed)."
    got = []
    for slot, v in list((fill.get("photos") or {}).items()):
        if isinstance(v, dict) and v.get("lib"):
            ok, out = run([T + "gsphotolib.py", "use", folder, slot, v["lib"]], timeout=180)
            m = re.search(r"Saved (\S+)", out)
            if ok and m: fill["photos"][slot] = {"src": m.group(1), "alt": v.get("alt") or ""}; got.append(slot)
            else: fill["photos"].pop(slot, None)
    if got: ff.write_text(json.dumps(fill, ensure_ascii=False, indent=1))
    steps, art_left = [], []
    for name_, args in (("words", [T + "gstemplate.py", "apply", folder, ff]), ("bands", [T + "gsshuffle.py", "bands", folder]),
                        ("contrast", [T + "gsrestyle.py", "contrast", folder]), ("finish", [T + "gsquick.py", "finish", folder])):
        if name_ == "finish" and art_left: break                      # a drawing still to sort out: not handed over yet
        ok, out = run(args, retry=name_ not in ("bands", "finish"))      # these two say "not yet": no point running twice
        steps.append((name_, ok, out))
        if not ok and name_ in ("words", "contrast"): return "STOP: the %s step failed twice.\n%s" % (name_, tail(out, 8))
        if name_ == "words":                                                  # drawings: keep / drop / redraw
            try: art_left = art_apply(folder, fill.get("art"))
            except Exception as e: art_left = []; print("[art] kept the design's drawings: %r" % e, file=sys.stderr)   # never stops a build
    fin = steps[-1][2]
    if "HANDED OVER" in fin and not art_left: return "HANDED OVER\n" + tail(fin, 6)
    left = art_left + [l for _, _, o in steps for l in o.splitlines() if re.match(r"\s*[-•]\s", l) or re.search(r"(?i)still in the template|fix|not ready", l)]
    return "NOT DONE. Fix only these (plan.json / fill.json), then run `gsown.py done` again:\n" + "\n".join(dict.fromkeys(left))[:6000]


if __name__ == "__main__":
    a = sys.argv[1:]
    opt = lambda k: a[a.index(k) + 1] if k in a and a.index(k) + 1 < len(a) else ""
    if len(a) >= 2 and a[0] == "start": print(start(a[1], opt("--brief"), opt("--name"), opt("--colors"), opt("--fonts")))
    elif len(a) == 2 and a[0] == "layout": print(layout(a[1]))
    elif len(a) == 2 and a[0] == "done": print(done(a[1]))
    else: sys.exit(__doc__)
