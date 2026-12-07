// Bilvo builder colour picker (2026-10-26): every <input type="color"> in the builder UI opens this popover instead of the
// browser's own dark RGB dialog. Hex field first (an RGB view is one click away), 12px corners, follows the light/dark theme,
// eyedropper where the browser has one. It writes the picked colour back into the original input and fires its input/change
// events, so the code that owned the input (Styles panel, inspector, CMS) keeps working unchanged.
(function () {
  const clamp = (x, a, b) => Math.min(b, Math.max(a, x));
  const hex2rgb = (h) => { h = String(h || "").replace("#", ""); if (h.length === 3) h = [...h].map((c) => c + c).join(""); if (!/^[0-9a-f]{6}$/i.test(h)) return null; const n = parseInt(h, 16); return [n >> 16 & 255, n >> 8 & 255, n & 255]; };
  const rgb2hex = (r, g, b) => "#" + [r, g, b].map((x) => clamp(Math.round(x), 0, 255).toString(16).padStart(2, "0")).join("");
  const rgb2hsv = (r, g, b) => { r /= 255; g /= 255; b /= 255; const mx = Math.max(r, g, b), mn = Math.min(r, g, b), d = mx - mn; let h = 0; if (d) { h = mx === r ? ((g - b) / d) % 6 : mx === g ? (b - r) / d + 2 : (r - g) / d + 4; h *= 60; if (h < 0) h += 360; } return { h, s: mx ? d / mx : 0, v: mx }; };
  const hsv2rgb = ({ h, s, v }) => { const c = v * s, x = c * (1 - Math.abs((h / 60) % 2 - 1)), m = v - c; const [r, g, b] = h < 60 ? [c, x, 0] : h < 120 ? [x, c, 0] : h < 180 ? [0, c, x] : h < 240 ? [0, x, c] : h < 300 ? [x, 0, c] : [c, 0, x]; return [(r + m) * 255, (g + m) * 255, (b + m) * 255]; };

  // pick a colour from the page (2026-11-11: "make the color picker much cleaner, it's hard to see which color I am
  // picking" — the browser's own dropper is a grey pixel grid): a crosshair over the page and, next to it, one big swatch of
  // exactly the colour under it with its code. Words give their colour, boxes their fill, icons their fill, photos the pixel.
  // Esc or a click outside the page lets go. Without the page (another screen), the browser's dropper.
  const toHexAny = (c) => { const x = document.createElement("canvas").getContext("2d"); x.fillStyle = "#000"; x.fillStyle = c; const f = x.fillStyle;
    if (/^#/.test(f)) return f; const m = /rgba?\(([^)]*)\)/.exec(f); if (!m) return null; const q = m[1].split(/[\s,\/]+/).filter(Boolean).map(Number);
    if (q.length > 3 && q[3] === 0) return null; return rgb2hex(q[0], q[1], q[2]); };
  const clear = (v) => !v || v === "transparent" || /rgba\([^)]*,\s*0\)$/.test(v) || v === "none";
  // what you see at one point (2026-11-19: "When I try to pick a color from an image, it doesn't work" — over a hero
  // photo the top element is its dark shade / text box, so only the section's near-black background was read): every layer
  // under the point, top to bottom, is mixed the way the browser paints it — photos and videos give their pixel (object-fit and
  // object-position respected), background photos theirs, gradients the colour at that spot, fills their colour, each with its
  // opacity — until a layer covers what is below. A photo from another site that will not share its pixels is fetched again
  // with sharing on; when it still says no, the browser's own dropper takes over (where there is one).
  const rgba = (c) => { const x = document.createElement("canvas").getContext("2d"); x.fillStyle = "rgba(0,0,0,0)"; x.fillStyle = c; const f = x.fillStyle;
    if (/^#/.test(f)) { const v = hex2rgb(f); return [v[0], v[1], v[2], 1]; } const m = /rgba?\(([^)]*)\)/.exec(f); if (!m) return [0, 0, 0, 0];
    const q = m[1].split(/[\s,\/]+/).filter(Boolean).map(Number); return [q[0], q[1], q[2], q.length > 3 ? q[3] : 1]; };
  // split at commas that are not inside brackets: "linear-gradient(90deg, rgb(1, 2, 3), red), url(a.jpg)" → 2 layers
  const TOPCOMMA = { [Symbol.split](str) { const out = []; let dep = 0, cur = ""; for (const ch of String(str)) { if (ch === "(") dep++; else if (ch === ")") dep--; if (ch === "," && !dep) { out.push(cur); cur = ""; } else cur += ch; } out.push(cur); return out; } };
  const corsImg = new Map();      // url → { img, ok, wait }
  function loadCors(url) {
    let e = corsImg.get(url); if (e) return e;
    const img = new Image(); e = { img, ok: false, bad: false }; e.wait = new Promise((res) => { img.onload = () => { e.ok = true; res(); }; img.onerror = () => { e.bad = true; res(); }; });
    img.crossOrigin = "anonymous"; img.src = url; corsImg.set(url, e); return e;
  }
  // the pixel of picture `src` (natural size nw × nh) drawn as `fit` at `pos` inside box b, at point x, y
  function pixelOf(src, url, nw, nh, b, fit, pos, x, y, st) {
    if (!nw || !nh || !b.width || !b.height) return null;
    let sx = b.width / nw, sy = b.height / nh;
    if (fit === "cover") sx = sy = Math.max(sx, sy); else if (fit === "contain") sx = sy = Math.min(sx, sy);
    else if (fit === "none" || fit === "auto") sx = sy = 1; else if (fit === "scale-down") sx = sy = Math.min(1, sx, sy);
    else if (/^[\d.]+(px|%)?( [\d.]+(px|%)?)?$|^auto [\d.]|^[\d.]+(px|%)? auto$/.test(fit)) { const [w0, h0] = fit.split(" "), L = (v, full, n) => /%$/.test(v) ? full * parseFloat(v) / 100 / n : parseFloat(v) / n;
      const a = w0 && w0 !== "auto" ? L(w0, b.width, nw) : null, c = h0 && h0 !== "auto" ? L(h0, b.height, nh) : null; sx = a ?? c ?? 1; sy = c ?? a ?? 1; }
    const w = nw * sx, h = nh * sy, P = String(pos || "50% 50%").split(/\s+/), at = (v, room) => /%$/.test(v) ? room * parseFloat(v) / 100 : /^(left|top)$/.test(v) ? 0 : /^(right|bottom)$/.test(v) ? room : v === "center" ? room / 2 : parseFloat(v) || 0;
    let ix = (x - b.left - at(P[0] || "50%", b.width - w)) / sx, iy = (y - b.top - at(P[1] || P[0] || "50%", b.height - h)) / sy;
    if (st && st.rep) { ix = ((ix % nw) + nw) % nw; iy = ((iy % nh) + nh) % nh; }
    if (ix < 0 || iy < 0 || ix >= nw || iy >= nh) return [0, 0, 0, 0];
    const cv = document.createElement("canvas"); cv.width = cv.height = 1; const g = cv.getContext("2d");
    const read = (im) => { g.clearRect(0, 0, 1, 1); g.drawImage(im, Math.floor(ix), Math.floor(iy), 1, 1, 0, 0, 1, 1); const p = g.getImageData(0, 0, 1, 1).data; return [p[0], p[1], p[2], p[3] / 255]; };
    try { return read(src); } catch (e) {}                                     // tainted: another site's photo
    if (!url || /^data:|^blob:/.test(url)) return { bad: true };
    const c = loadCors(url); if (c.bad) return { bad: true }; if (!c.ok) return { wait: c.wait };
    try { return read(c.img); } catch (e) { c.bad = true; return { bad: true }; }
  }
  // one CSS gradient (linear or radial) at point x, y of box b
  function gradAt(g, b, x, y) {
    const m = /^(repeating-)?(linear|radial)-gradient\((.*)\)$/.exec(g.trim()); if (!m) return null;
    const parts = m[3].split(TOPCOMMA).map((s) => s.trim()); let head = parts[0], t;
    const isStop = (s) => { const c = s.replace(/\s+[-\d.]+(%|px)?(\s+[-\d.]+(%|px)?)?$/, ""); const x = document.createElement("canvas").getContext("2d"); x.fillStyle = "#010203"; x.fillStyle = c; return x.fillStyle !== "#010203" || /^#010203$/i.test(c); };
    if (!isStop(head)) parts.shift(); else head = "";
    const cx = b.left + b.width / 2, cy = b.top + b.height / 2;
    if (m[2] === "linear") {
      let ang = 180; const a = /(-?[\d.]+)(deg|turn|rad)/.exec(head); if (a) ang = a[2] === "turn" ? +a[1] * 360 : a[2] === "rad" ? +a[1] * 180 / Math.PI : +a[1];
      else if (/^to /.test(head)) { const s = head.slice(3); ang = { top: 0, right: 90, bottom: 180, left: 270, "top right": 45, "right top": 45, "bottom right": 135, "right bottom": 135, "bottom left": 225, "left bottom": 225, "top left": 315, "left top": 315 }[s] ?? 180; }
      const r = ang * Math.PI / 180, dx = Math.sin(r), dy = -Math.cos(r), L = Math.abs(b.width * dx) + Math.abs(b.height * dy) || 1;
      t = ((x - cx) * dx + (y - cy) * dy) / L + 0.5;
    } else { const R = Math.hypot(b.width / 2, b.height / 2) || 1; t = Math.hypot(x - cx, y - cy) / R; }
    const st = parts.map((s) => { const k = /\s+([-\d.]+)(%|px)?$/.exec(s); return { c: rgba(k ? s.slice(0, k.index) : s), p: k ? (k[2] === "px" ? parseFloat(k[1]) / (Math.max(b.width, b.height) || 1) : parseFloat(k[1]) / 100) : null }; });
    if (!st.length) return null; if (st[0].p == null) st[0].p = 0; if (st[st.length - 1].p == null) st[st.length - 1].p = 1;
    for (let i = 1; i < st.length - 1; i++) if (st[i].p == null) { let j = i; while (st[j].p == null) j++; for (let k = i; k < j; k++) st[k].p = st[i - 1].p + (st[j].p - st[i - 1].p) * (k - i + 1) / (j - i + 1); }
    if (m[1]) { const span = st[st.length - 1].p - st[0].p; if (span > 0) t = st[0].p + (((t - st[0].p) % span) + span) % span; }
    if (t <= st[0].p) return st[0].c; if (t >= st[st.length - 1].p) return st[st.length - 1].c;
    for (let i = 1; i < st.length; i++) if (t <= st[i].p) { const a = st[i - 1], z = st[i], f = z.p > a.p ? (t - a.p) / (z.p - a.p) : 1;
      // CSS mixes in premultiplied colour, so a fade to transparent keeps its hue
      const A = a.c[3] + (z.c[3] - a.c[3]) * f; if (!A) return [0, 0, 0, 0];
      return [0, 1, 2].map((n) => (a.c[n] * a.c[3] + (z.c[n] * z.c[3] - a.c[n] * a.c[3]) * f) / A).concat(A); }
    return st[st.length - 1].c;
  }
  // the layers one element paints at a point, top first: its picture, then its background images, then its fill
  function layersOf(W, el, x, y) {
    const c = W.getComputedStyle(el), op = +c.opacity, out = [];
    if (!(op > 0) || c.visibility === "hidden") return out;
    const b = el.getBoundingClientRect();
    if (el.tagName === "IMG" && el.complete && el.naturalWidth) out.push(pixelOf(el, el.currentSrc || el.src, el.naturalWidth, el.naturalHeight, b, c.objectFit, c.objectPosition, x, y));
    if (el.tagName === "VIDEO" && el.readyState >= 2) out.push(pixelOf(el, el.currentSrc || el.src, el.videoWidth, el.videoHeight, b, c.objectFit, c.objectPosition, x, y));
    if (el.tagName === "CANVAS") out.push(pixelOf(el, "", el.width, el.height, b, "fill", "0 0", x, y));
    if (c.backgroundImage && c.backgroundImage !== "none") {
      const imgs = c.backgroundImage.split(TOPCOMMA).map((s) => s.trim()), sizes = c.backgroundSize.split(TOPCOMMA), poss = c.backgroundPosition.split(TOPCOMMA), reps = c.backgroundRepeat.split(TOPCOMMA);
      imgs.forEach((g, i) => { const u = /^url\(["']?(.*?)["']?\)$/.exec(g);
        if (u) { const e = loadCors(u[1]); if (!e.ok) { out.push(e.bad ? { bad: true } : { wait: e.wait }); return; }
          out.push(pixelOf(e.img, u[1], e.img.naturalWidth, e.img.naturalHeight, b, (sizes[i] || sizes[0] || "auto").trim().replace(/^auto auto$/, "auto"), (poss[i] || poss[0] || "0% 0%").trim(), x, y, { rep: !/no-repeat/.test(reps[i] || reps[0] || "") })); }
        else { const v = gradAt(g, b, x, y); if (v) out.push(v); } });
    }
    if (!clear(c.backgroundColor)) out.push(rgba(c.backgroundColor));
    return out.map((v) => Array.isArray(v) ? [v[0], v[1], v[2], v[3] * op] : v);
  }
  function seenAt(d, x, y) {
    const W = d.defaultView, stack = [];
    let cover = 0;
    for (const el of d.elementsFromPoint(x, y)) {
      for (const v of layersOf(W, el, x, y)) { if (!v) continue; if (!Array.isArray(v)) return v; if (v[3] <= 0) continue; stack.push(v); cover = 1 - (1 - cover) * (1 - v[3]); if (cover > 0.995) break; }
      if (cover > 0.995) break;
    }
    let r = 255, g = 255, b = 255;                                             // nothing solid underneath: the white page
    for (let i = stack.length - 1; i >= 0; i--) { const [R, G, B, A] = stack[i]; r = R * A + r * (1 - A); g = G * A + g * (1 - A); b = B * A + b * (1 - A); }
    return rgb2hex(r, g, b);
  }
  function colorAt(d, el, x, y) {
    const W = d.defaultView;
    if (el instanceof W.SVGElement) { let t = el; while (t && t instanceof W.SVGElement) { const c = W.getComputedStyle(t);
      if (!clear(c.fill) && !/url\(/.test(c.fill)) return toHexAny(c.fill); if (!clear(c.stroke) && !/url\(/.test(c.stroke)) return toHexAny(c.stroke); t = t.parentNode; } }
    try {                                                                                 // over letters: their colour
      const cr = d.caretRangeFromPoint && d.caretRangeFromPoint(x, y);
      if (cr && cr.startContainer.nodeType === 3) { const rg = d.createRange(); const n = cr.startContainer, o = Math.min(cr.startOffset, n.length - 1);
        if (o >= 0) { rg.setStart(n, o); rg.setEnd(n, o + 1); const b = rg.getBoundingClientRect(); if (x >= b.left - 1 && x <= b.right + 1 && y >= b.top && y <= b.bottom) return toHexAny(W.getComputedStyle(n.parentElement).color); } }
    } catch (e) {}
    try { return seenAt(d, x, y); } catch (e) { return { bad: true }; }
  }
  function pickFromPage(done) {
    const fr = document.getElementById("site"), d = fr && fr.contentDocument;
    if (!d || !d.body || !fr.offsetWidth) { if (window.EyeDropper) new EyeDropper().open().then((r) => done(r.sRGBHex)).catch(() => {}); return; }
    const ov = document.createElement("div"); ov.className = "cpk-pickov";
    const chip = document.createElement("div"); chip.className = "cpk-pickchip"; chip.hidden = true; chip.innerHTML = "<i></i><b></b>";
    document.body.append(ov, chip);
    const at = (e) => { const r = fr.getBoundingClientRect(), z = r.width / (fr.contentWindow.innerWidth || r.width) || 1, x = (e.clientX - r.left) / z, y = (e.clientY - r.top) / z;
      if (x < 0 || y < 0 || x > fr.contentWindow.innerWidth || y > fr.contentWindow.innerHeight) return null;
      const el = d.elementFromPoint(x, y); return el ? colorAt(d, el, x, y) : null; };
    let last = null;
    const end = () => { ov.remove(); chip.remove(); removeEventListener("keydown", key, true); };
    const key = (e) => { if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); end(); } };
    addEventListener("keydown", key, true);
    ov.onpointermove = (e) => { last = e; let c = at(e); if (c && c.wait) { c.wait.then(() => { if (last === e && ov.isConnected) ov.onpointermove(e); }); return; }
      if (c && c.bad) c = null; chip.hidden = !c; if (!c) return;
      chip.style.left = Math.min(innerWidth - 150, e.clientX + 18) + "px"; chip.style.top = Math.min(innerHeight - 60, e.clientY + 18) + "px";
      chip.querySelector("i").style.background = c; chip.querySelector("b").textContent = c.slice(1).toUpperCase(); };
    ov.onpointerdown = (e) => { e.preventDefault(); e.stopPropagation(); let c = at(e);
      // a photo from another site that will not share its pixels: the browser's own dropper reads the screen instead
      if (c && c.bad) { end(); if (window.EyeDropper) new EyeDropper().open().then((r) => done(r.sRGBHex)).catch(() => {}); return; }
      if (c && c.wait) { const t = setTimeout(end, 4000); c.wait.then(() => { clearTimeout(t); const c2 = at(e); end(); if (typeof c2 === "string") done(c2); else if (window.EyeDropper) new EyeDropper().open().then((r) => done(r.sRGBHex)).catch(() => {}); }); return; }
      end(); if (c) done(c); };
    ov.onwheel = (e) => { try { fr.contentWindow.scrollBy(0, e.deltaY); } catch (x) {} };      // the page still scrolls underneath
  }
  const canPick = () => !!window.EyeDropper || !!document.getElementById("site");
  let pop = null, cur = null, anchor = null, hsv = { h: 0, s: 0, v: 0 }, mode = "hex", drag = false, sent = "";   // sent = last colour the input was told about
  let sentA;
  const hexOf = () => rgb2hex(...hsv2rgb(hsv));
  const q = (s) => pop.querySelector(s);

  const build = () => {
    pop = document.createElement("div"); pop.className = "cpk"; pop.setAttribute("role", "dialog"); pop.setAttribute("aria-label", "Pick a colour");
    pop.innerHTML = `<div class="cpk-sv"><i class="cpk-dot"></i></div>
      <input type="range" class="cpk-hue" min="0" max="360" step="1" aria-label="Hue">
      <div class="cpk-row">
        <button type="button" class="cpk-eye" title="Pick a colour from the page" hidden><svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M14.5 5.5l4 4M10 7l7 7-7.5 7.5a2.1 2.1 0 0 1-3 0l-1-1a2.1 2.1 0 0 1 0-3L13 10M3 21l2-2"/></svg></button>
        <span class="cpk-prev"></span>
        <label class="cpk-f hex"><span>#</span><input class="cpk-hex" maxlength="7" spellcheck="false" autocomplete="off" aria-label="Hex colour"></label>
        <div class="cpk-f rgb" hidden><input class="cpk-r" inputmode="numeric" maxlength="3" aria-label="Red"><input class="cpk-g" inputmode="numeric" maxlength="3" aria-label="Green"><input class="cpk-b" inputmode="numeric" maxlength="3" aria-label="Blue"></div>
        <label class="cpk-f pct" hidden title="Opacity"><input class="cpk-a" inputmode="numeric" maxlength="3" aria-label="Opacity"><span>%</span></label>
        <button type="button" class="cpk-mode" title="Switch between Hex and RGB">RGB</button>
      </div>`;
    document.body.appendChild(pop);
    // opacity for an input that asks for it (data-alpha, 0–100): the Styles panel's colours (2026-11-16: "We need same
    // color opacity option here like side panel"); the owner reads input.dataset.alpha with the colour
    q(".cpk-a").oninput = (e) => { if (!cur) return; const a = clamp(parseInt(e.target.value || "0", 10) || 0, 0, 100); cur.dataset.alpha = String(a); cur.dispatchEvent(new Event("input", { bubbles: true })); };
    q(".cpk-a").onchange = () => { if (!cur) return; q(".cpk-a").value = cur.dataset.alpha; cur.dispatchEvent(new Event("change", { bubbles: true })); };
    q(".cpk-a").onkeydown = (e) => { if (e.key === "ArrowUp" || e.key === "ArrowDown") { e.preventDefault(); const a = clamp((parseInt(q(".cpk-a").value || "100", 10) || 0) + (e.key === "ArrowUp" ? 1 : -1) * (e.shiftKey ? 10 : 1), 0, 100); q(".cpk-a").value = a; q(".cpk-a").oninput({ target: q(".cpk-a") }); } if (e.key === "Enter") { e.preventDefault(); close(); } };
    if (canPick()) { const b = q(".cpk-eye"); b.hidden = false; b.onclick = (e) => { e.stopPropagation(); pickFromPage((hx) => setHex(hx, true)); }; }
    const sv = q(".cpk-sv");
    const pick = (e) => { const r = sv.getBoundingClientRect(); hsv.s = clamp((e.clientX - r.left) / r.width, 0, 1); hsv.v = 1 - clamp((e.clientY - r.top) / r.height, 0, 1); paint(); emit("input"); };
    sv.onpointerdown = (e) => { drag = true; sv.setPointerCapture(e.pointerId); pick(e); };
    sv.onpointermove = (e) => { if (drag) pick(e); };
    sv.onpointerup = sv.onpointercancel = () => { drag = false; };
    q(".cpk-hue").oninput = (e) => { hsv.h = +e.target.value; paint(); emit("input"); };
    q(".cpk-hex").oninput = (e) => { const rgb = hex2rgb(e.target.value); if (!rgb) return; hsv = rgb2hsv(...rgb); paint(false); emit("input"); };
    q(".cpk-hex").onchange = () => paint();
    q(".cpk-hex").onkeydown = (e) => { if (e.key === "Enter") { e.preventDefault(); close(); } };
    ["r", "g", "b"].forEach((k) => { const el = q(".cpk-" + k); el.oninput = () => { const v = [".cpk-r", ".cpk-g", ".cpk-b"].map((s) => clamp(parseInt(q(s).value || "0", 10) || 0, 0, 255)); hsv = rgb2hsv(...v); paint(false); emit("input"); }; el.onchange = () => paint(); });
    q(".cpk-mode").onclick = () => { mode = mode === "hex" ? "rgb" : "hex"; try { localStorage.setItem("gsw_cpk", mode); } catch (e) {} paint(); };
    pop.onkeydown = (e) => { if (e.key === "Escape") { e.stopPropagation(); close(); } };
    // Escape closes the picker wherever the focus went (clicking the colour square moves it off the hex field)
    document.addEventListener("keydown", (e) => { if (e.key === "Escape" && pop.style.display !== "none") { e.preventDefault(); e.stopPropagation(); close(); } }, true);
  };

  const paint = (fields = true) => {
    const hx = hexOf(), [r, g, b] = hsv2rgb(hsv);
    pop.style.setProperty("--cpk-h", `hsl(${hsv.h} 100% 50%)`);
    const dot = q(".cpk-dot"); dot.style.left = (hsv.s * 100) + "%"; dot.style.top = ((1 - hsv.v) * 100) + "%"; dot.style.background = hx;
    q(".cpk-hue").value = Math.round(hsv.h); q(".cpk-prev").style.background = hx;
    q(".cpk-f.hex").hidden = mode !== "hex"; q(".cpk-f.rgb").hidden = mode !== "rgb"; q(".cpk-mode").textContent = mode === "hex" ? "RGB" : "Hex";
    const al = q(".cpk-f.pct"); al.hidden = !(cur && cur.dataset.alpha !== undefined); if (!al.hidden && document.activeElement !== q(".cpk-a")) q(".cpk-a").value = cur.dataset.alpha || "100";
    if (fields) { q(".cpk-hex").value = hx.slice(1).toUpperCase(); q(".cpk-r").value = Math.round(r); q(".cpk-g").value = Math.round(g); q(".cpk-b").value = Math.round(b); }
  };
  const setHex = (hx, commit) => { const rgb = hex2rgb(hx); if (!rgb) return; hsv = rgb2hsv(...rgb); paint(); emit("input"); if (commit) emit("change"); };
  const emit = (type) => {
    if (!cur) return;
    if (!cur.isConnected) { hide(); return; }
    const hx = hexOf(); if (type === "change" && hx === sent) return;     // nothing new to tell
    cur.value = hx; if (type === "change") sent = hx; cur.dispatchEvent(new Event(type, { bubbles: true }));
  };
  const hide = () => { if (pop) pop.style.display = "none"; cur = null; };

  const place = (anchor) => Float.place(pop, anchor);     // the one pop-up rule (selectskin.js): under or above, inside the window
  const open = (inp) => {
    if (!pop) build();
    cur = inp; sentA = inp.dataset.alpha; try { mode = localStorage.getItem("gsw_cpk") === "rgb" ? "rgb" : "hex"; } catch (e) {}
    const rgb = hex2rgb(inp.value) || [59, 130, 246]; hsv = rgb2hsv(...rgb); sent = hexOf(); paint();
    anchor = inp.closest("label, .sty-sw, .cpick, .cfoot, span") || inp;
    pop.style.display = "block"; place(anchor);
    setTimeout(() => { q(".cpk-hex").focus(); q(".cpk-hex").select(); }, 0);
  };
  const close = () => { if (!pop || pop.style.display === "none") return; const c = cur; pop.style.display = "none"; if (c && c.isConnected && hexOf() !== sent) { cur = c; emit("change"); }
    else if (c && c.isConnected && c.dataset.alpha !== undefined && c.dataset.alpha !== sentA) c.dispatchEvent(new Event("change", { bubbles: true }));     // only the opacity changed
    cur = null; };

  // intercept every colour input in the builder UI (not inside the site iframe)
  document.addEventListener("click", (e) => {
    const inp = e.target && e.target.closest ? e.target.closest('input[type="color"]') : null;
    if (!inp || inp.dataset.native !== undefined) return;
    e.preventDefault(); e.stopPropagation();
    if (pop && pop.style.display !== "none" && cur === inp) return close();
    open(inp);
  }, true);
  document.addEventListener("pointerdown", (e) => { if (e.target && e.target.closest && e.target.closest(".cpk-pickov")) return;     // picking from the page: the picker stays
    if (pop && pop.style.display !== "none" && !pop.contains(e.target) && !(cur && (cur === e.target || (cur.parentElement && cur.parentElement.contains(e.target))))) close(); }, true);
  addEventListener("resize", close); addEventListener("scroll", (e) => { if (!pop || pop.style.display === "none" || pop.contains(e.target)) return; const t = e.target; if (t === document || t === window || (anchor && t.contains && t.contains(anchor))) close(); }, true);
  // the same picker built INTO a panel (2026-11-10: "make sure color change has a full color picker there easily"):
  // always open, bound to a hidden <input type=color data-native>; dragging sends "input" (live), letting go sends "change"
  const inline = (host, inp) => {
    if (!host || !inp) return;
    let st = hex2rgb(inp.value) ? rgb2hsv(...hex2rgb(inp.value)) : { h: 220, s: .7, v: .9 }, dragging = false;
    host.insertAdjacentHTML("beforeend", `<div class="cpk-sv"><i class="cpk-dot"></i></div>
      <input type="range" class="cpk-hue" min="0" max="360" step="1" aria-label="Hue">
      <div class="cpk-row"><button type="button" class="cpk-eye" title="Pick a colour from the page" hidden><svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="m2 22 1-1h3l9-9"/><path d="M3 21v-3l9-9"/><path d="m15 6 3.4-3.4a2.1 2.1 0 1 1 3 3L18 9l.4.4a2.1 2.1 0 1 1-3 3l-3.8-3.8a2.1 2.1 0 1 1 3-3l.4.4Z"/></svg></button>
        <span class="cpk-prev"></span><label class="cpk-f hex"><span>#</span><input class="cpk-hex" maxlength="7" spellcheck="false" autocomplete="off" aria-label="Hex colour"></label></div>`);
    host.classList.add("cpk", "cpk-inline");
    const qq = (x) => host.querySelector(x), sv = qq(".cpk-sv");
    const hx = () => rgb2hex(...hsv2rgb(st));
    const draw = (fields = true) => { const h = hx(); host.style.setProperty("--cpk-h", `hsl(${st.h} 100% 50%)`); const d = qq(".cpk-dot"); d.style.left = st.s * 100 + "%"; d.style.top = (1 - st.v) * 100 + "%"; d.style.background = h;
      qq(".cpk-hue").value = Math.round(st.h); qq(".cpk-prev").style.background = h; if (fields) qq(".cpk-hex").value = h.slice(1).toUpperCase(); };
    const send = (type) => { inp.value = hx(); inp.dispatchEvent(new Event(type, { bubbles: true })); };
    const at = (e) => { const r = sv.getBoundingClientRect(); st.s = clamp((e.clientX - r.left) / r.width, 0, 1); st.v = 1 - clamp((e.clientY - r.top) / r.height, 0, 1); draw(); send("input"); };
    sv.onpointerdown = (e) => { dragging = true; sv.setPointerCapture(e.pointerId); at(e); };
    sv.onpointermove = (e) => { if (dragging) at(e); };
    sv.onpointerup = sv.onpointercancel = () => { if (!dragging) return; dragging = false; send("change"); };
    qq(".cpk-hue").oninput = (e) => { st.h = +e.target.value; draw(); send("input"); };
    qq(".cpk-hue").onchange = () => send("change");
    const hexIn = qq(".cpk-hex");
    hexIn.oninput = () => { const rgb = hex2rgb(hexIn.value); if (!rgb) return; st = rgb2hsv(...rgb); draw(false); send("input"); };
    hexIn.onkeydown = (e) => { if (e.key === "Enter") { e.preventDefault(); if (hex2rgb(hexIn.value)) send("change"); } };
    hexIn.onblur = () => { if (hex2rgb(hexIn.value) && hx() !== String(inp.dataset.sent || "")) { inp.dataset.sent = hx(); send("change"); } draw(); };
    if (canPick()) { const b = qq(".cpk-eye"); b.hidden = false; b.onclick = (e) => { e.stopPropagation(); pickFromPage((hx) => { const rgb = hex2rgb(hx); if (rgb) { st = rgb2hsv(...rgb); draw(); send("input"); send("change"); } }); }; }
    draw();
  };
  window.gsColorPicker = { open, close, inline };
})();
