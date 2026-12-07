#!/usr/bin/env python3
"""One AI look at the finished page (2026-11-09 test: "do AI check on all these 6 builds and fix those").

  python3 /opt/gsws/gsreview.py shots <site>            whole page as pictures: desktop in 2-3 parts + phone in 1-2 parts
  python3 /opt/gsws/gsreview.py note <site> '<json>'    the list you found: {"issues": [{"where","what","fix"}]}

The pictures are small (desktop at 60%) so looking at them costs little. One round only: look, list, fix, finish."""
import base64, io, json, sys, time
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
DESK_W, PHONE_W = 1440, 390
PART_H = {"desktop": 1700, "phone": 2600}          # css px per picture
MAX_PARTS = {"desktop": 3, "phone": 2}
SCALE = {"desktop": 0.6, "phone": 1.0}


def _shoot(site, kind):
    import gsimport, gsshuffle
    from PIL import Image
    w = DESK_W if kind == "desktop" else PHONE_W
    g = gsimport.Guard(); b = gsimport.Cdp(g, size="%d,1000" % w)
    try:
        t_ = b.call("Target.createTarget", {"url": "about:blank"})["result"]["targetId"]
        sid = b.call("Target.attachToTarget", {"targetId": t_, "flatten": True})["result"]["sessionId"]
        b.call("Page.enable", sid=sid)
        b.call("Emulation.setDeviceMetricsOverride", {"width": w, "height": 1000, "deviceScaleFactor": 1, "mobile": kind == "phone"}, sid=sid)
        b.call("Emulation.setEmulatedMedia", {"features": [{"name": "prefers-reduced-motion", "value": "reduce"}]}, sid=sid)   # scroll-in effects shown at once
        b.call("Page.navigate", {"url": (Path(site) / "index.html").resolve().as_uri()}, sid=sid)
        for _ in range(40):
            time.sleep(0.25)
            if gsimport._val(b.call("Runtime.evaluate", {"expression": "document.readyState", "returnByValue": True}, sid=sid)) == "complete": break
        js = ("(async()=>{const s=document.createElement('style');s.textContent='[hidden]:not([hidden=until-found]){display:none!important}"
              " *{animation-delay:0s!important;transition:none!important}';document.head.appendChild(s);"
              "document.querySelectorAll('img[loading=lazy]').forEach(i=>i.loading='eager');"
              "for(let y=0;y<document.documentElement.scrollHeight;y+=600){scrollTo(0,y);await new Promise(r=>setTimeout(r,60))}"
              "scrollTo(0,0);await new Promise(r=>setTimeout(r,400));"
              # scroll-in effects still waiting (opacity 0): show them as a visitor would see them after scrolling
              "document.querySelectorAll('[data-gs-section]:not([data-gs-section=header]) *').forEach(e=>{if(e.closest('nav,dialog,[aria-hidden=true],[hidden],[class*=menu],[class*=drawer],[class*=modal]'))return;"
              "const c=getComputedStyle(e);if(parseFloat(c.opacity)<0.05||c.visibility==='hidden'&&c.display!=='none'){e.style.setProperty('opacity','1','important');e.style.setProperty('visibility','visible','important');e.style.setProperty('transform','none','important');e.style.setProperty('clip-path','none','important');e.style.setProperty('filter','none','important')}});"
              "await Promise.all([...document.images].map(i=>i.complete?1:new Promise(r=>{i.onload=i.onerror=r;setTimeout(r,3000)})));return 1})()")
        b.call("Runtime.evaluate", {"expression": js, "awaitPromise": True, "returnByValue": True}, sid=sid, timeout=60); time.sleep(1)
        h = gsimport._val(b.call("Runtime.evaluate", {"expression": "Math.min(16000,document.documentElement.scrollHeight)", "returnByValue": True}, sid=sid))
        r = b.call("Page.captureScreenshot", {"format": "jpeg", "quality": 75, "captureBeyondViewport": True,
                                              "clip": {"x": 0, "y": 0, "width": w, "height": h, "scale": SCALE[kind]}}, sid=sid, timeout=90)
    finally:
        b.close(); g.close()
    img = Image.open(io.BytesIO(base64.b64decode(r["result"]["data"]))).convert("RGB")
    n = min(MAX_PARTS[kind], max(1, -(-h // PART_H[kind])))
    step = img.height / n; out = []
    d = Path(site) / ".grayskills" / "review"; d.mkdir(parents=True, exist_ok=True)
    for i in range(n):
        f = d / ("%s-%d-of-%d.jpg" % (kind, i + 1, n))
        img.crop((0, int(i * step), img.width, int(min(img.height, (i + 1) * step)))).save(f, quality=72)
        out.append(str(f))
    return out


def shots(site):
    return _shoot(site, "desktop") + _shoot(site, "phone")


def note(site, raw):
    try: d = json.loads(raw)
    except Exception: sys.exit("Send JSON: {\"issues\": [{\"where\": \"…\", \"what\": \"…\", \"fix\": \"…\"}]}")
    rows = d.get("issues") if isinstance(d, dict) else None
    if not isinstance(rows, list): sys.exit("Send JSON with an \"issues\" list ([] when there is nothing).")
    rows = [{k: str(x.get(k, ""))[:300] for k in ("where", "what", "fix")} for x in rows if isinstance(x, dict)][:20]
    f = Path(site) / ".grayskills" / "review" / "review.json"; f.parent.mkdir(parents=True, exist_ok=True)
    f.write_text(json.dumps({"at": time.time(), "issues": rows}, ensure_ascii=False, indent=1))
    return rows


if __name__ == "__main__":
    a = sys.argv[1:]
    if len(a) == 2 and a[0] == "shots":
        print("Look at every picture (desktop parts, then phone):\n" + "\n".join(shots(a[1])))
    elif len(a) == 3 and a[0] == "note":
        r = note(a[1], a[2]); print("Noted %d issue(s). Fix every one, then bands, contrast and finish." % len(r))
    else: sys.exit(__doc__)
