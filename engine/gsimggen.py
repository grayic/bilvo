#!/usr/bin/env python3
"""A photo made by Bilvo AI when the photo library has nothing for a spot (2026-11-10: "keep it mostly ~1 cent").

  python3 /opt/gsws/gsimggen.py make <site folder> <slot> "<what the photo shows>" [--shape wide|tall|square]
      → images/<slot>-ai-<id>.jpg, upscaled for free to full-width size, credited as AI-made in credits.json

Only on Bilvo AI (a paying subscriber without their own AI): one picture, low quality (about half a cent), through the
Bilvo AI meter (it counts against the weekly allowance). On your own ChatGPT use your own image tool instead.
Never for the business's real people, team, products, premises or anything a customer could take as real proof.
"""
import base64, hashlib, io, json, os, re, sys, time, urllib.request
from pathlib import Path

SIZES = {"wide": "1536x1024", "tall": "1024x1536", "square": "1024x1024"}
TARGET = {"wide": (2880, 1920), "tall": (1600, 2400), "square": (2000, 2000)}       # upscaled to these (free, on the server)
MODEL = os.environ.get("BILVO_AI_IMAGE_MODEL", "gpt-image-2")
MAX_PER_SITE = 4                     # AI-made photos per site (AGENTS.md "Photos made by Bilvo AI"; enforced here too)
try: MAX_PER_SITE = max(1, min(10, int(os.environ.get("GS_AIPHOTO_MAX") or MAX_PER_SITE)))   # gscompose raises it to 8 (2026-11-17)
except ValueError: pass
STYLE = (" Photorealistic, natural daylight, true colours, sharp subject, simple uncluttered background, modern and bright."
         " No text, no letters, no logos, no watermarks, no borders.")


def upscale(img, shape):
    """Free upscale: a learned super-resolution model when the server has one, else Lanczos + a gentle sharpen."""
    from PIL import Image, ImageFilter
    w, h = TARGET[shape]
    if img.width >= w: return img
    try:
        import cv2, numpy as np                                    # optional: OpenCV's ESPCN x2 (small, CPU, free)
        m = Path(os.environ.get("BILVO_SR_MODEL", "/opt/gsws/library/sr/ESPCN_x2.pb"))
        if m.exists():
            sr = cv2.dnn_superres.DnnSuperResImpl_create(); sr.readModel(str(m)); sr.setModel("espcn", 2)
            arr = sr.upsample(cv2.cvtColor(np.array(img.convert("RGB")), cv2.COLOR_RGB2BGR))
            img = Image.fromarray(cv2.cvtColor(arr, cv2.COLOR_BGR2RGB))
    except Exception: pass
    if img.width < w: img = img.resize((w, int(round(img.height * w / img.width))), Image.LANCZOS)
    return img.filter(ImageFilter.UnsharpMask(radius=1.6, percent=60, threshold=2))


def run_tag():
    """The AI run this picture belongs to (the meter lets a started run finish past the Free day limit): the run's own tag the
    workspace gave the AI (ANTHROPIC_CUSTOM_HEADERS "x-bilvo-build: …", inherited by the AI's commands), else the question id."""
    m = re.search(r"x-bilvo-build:\s*([\w.-]{1,40})", os.environ.get("ANTHROPIC_CUSTOM_HEADERS", ""), re.I)
    return (m.group(1) if m else os.environ.get("WS_QID", ""))[:40]


def make(site, slot, brief, shape="wide"):
    tok, base = os.environ.get("WS_BILVO_AI_TOKEN"), os.environ.get("WS_BILVO_AI_BASE")
    if not (tok and base): sys.exit("Bilvo AI isn't on for this site (or your own AI is connected): use your own image tool, "
                                    "or plain on-brand colour panels.")
    if not re.fullmatch(r"[\w#.-]{1,50}", slot): sys.exit("Give the photo spot's id, e.g. p3.")
    if shape not in SIZES: shape = "wide"
    cf_ = Path(site) / "credits.json"
    try: made = sum(1 for v in (json.loads(cf_.read_text()).get("photos") or {}).values() if "Bilvo AI" in str(v))
    except Exception: made = 0
    if made >= MAX_PER_SITE: sys.exit("This site already has %d AI-made photos (the limit). Use the photo library or a plain on-brand colour panel." % made)
    brief = re.sub(r"\s+", " ", brief).strip()[:600]
    if len(brief) < 8: sys.exit("Say what the photo must show.")
    body = {"model": MODEL, "prompt": brief + STYLE, "size": SIZES[shape], "quality": "low", "n": 1}
    req = urllib.request.Request(base.rstrip("/") + "/openai/v1/images/generations", data=json.dumps(body).encode(), method="POST",
                                 headers={"Content-Type": "application/json", "Authorization": "Bearer " + tok,
                                          "x-bilvo-build": run_tag()})
    try:
        with urllib.request.urlopen(req, timeout=240) as r: d = json.loads(r.read())
    except urllib.error.HTTPError as e:
        try: msg = json.loads(e.read()).get("error", {}).get("message")
        except Exception: msg = None
        sys.exit(msg or "The photo couldn't be made right now (%s). Use a plain on-brand colour panel for this spot." % e.code)
    b64 = ((d.get("data") or [{}])[0] or {}).get("b64_json")
    if not b64: sys.exit("No photo came back. Use a plain on-brand colour panel for this spot.")
    from PIL import Image
    img = upscale(Image.open(io.BytesIO(base64.b64decode(b64))).convert("RGB"), shape)
    site = Path(site); (site / "images").mkdir(exist_ok=True)
    name = "%s-ai-%s.jpg" % (re.sub(r"[^\w-]", "", slot)[:20] or "photo", hashlib.sha1((brief + str(time.time())).encode()).hexdigest()[:8])
    img.save(site / "images" / name, quality=86, optimize=True, progressive=True)
    cf = site / "credits.json"
    try: cr = json.loads(cf.read_text())
    except Exception: cr = {"source": "Unsplash", "photos": {}}
    cr.setdefault("photos", {})[name] = "AI-generated image (Bilvo AI)"
    cf.write_text(json.dumps(cr, indent=1, ensure_ascii=False))
    return "images/" + name


if __name__ == "__main__":
    a = sys.argv[1:]
    if len(a) >= 4 and a[0] == "make":
        shape = a[a.index("--shape") + 1] if "--shape" in a else "wide"
        print(make(a[1], a[2], a[3], shape))
    else: sys.exit(__doc__)
