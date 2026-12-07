// Effects and transitions per element (2026-10-24: "like a senior designer would design it, a senior motion
// engineer would build it"). One effect set per element, kept with its other edits in gs-edits.css:
//   appear  — plays once when it scrolls into view (or again each time, "replay"); its children can come one by one
//   hover   — the state under the mouse (only on devices that really hover, so phones never get stuck)
//   press   — the state while pressed
//   scroll  — drifts slower or faster than the page (parallax)
//   loop    — keeps moving gently (float, pulse, spin, wiggle)
// How it stays fast: everything is CSS on the compositor (transform, opacity, filter and the separate translate /
// scale / rotate properties, so hover, scroll and loop never fight over one property). Only "appear" needs a script:
// gs-motion.js, under 1 KB, one IntersectionObserver, no scroll listeners. Scroll uses CSS scroll-driven animations
// (browsers without them just don't drift). People who ask their device for less motion get none, and if the script
// never loads, the page shows everything after 3 seconds — content can never stay hidden.
(function () {
  const F = window.GSFx = {};
  const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
  F.EASE = {
    smooth: ["Smooth", "cubic-bezier(.22,1,.36,1)"], snappy: ["Snappy", "cubic-bezier(.2,.9,.1,1)"], gentle: ["Gentle", "cubic-bezier(.65,0,.35,1)"],
    bouncy: ["Bouncy", "cubic-bezier(.34,1.56,.64,1)"], linear: ["Linear", "linear"],
    // a real spring (Motion panel 2026-11-16), drawn as points for CSS linear(): no script, every current browser
    spring: ["Springy", "linear(0, 0.009, 0.035 2.1%, 0.141, 0.281 6.7%, 0.723 12.9%, 0.938 16.7%, 1.017, 1.077, 1.121, 1.149 24.3%, 1.159, 1.163, 1.161, 1.154 29.9%, 1.129 32.8%, 1.051 39.6%, 1.017 43.1%, 0.991, 0.977 51%, 0.974 53.8%, 0.975 57.1%, 0.997 69.8%, 1.003 76.9%, 1.004 83.8%, 1)"],
  };
  // own keys only (review 2026-11-16: "constructor" / "toString" from a hand-written file must never reach the CSS)
  const own1 = (o, k) => typeof k === "string" && Object.prototype.hasOwnProperty.call(o, k);
  const ease = (k) => (own1(F.EASE, k) ? F.EASE[k] : F.EASE.smooth)[1];
  const r3 = (x) => Math.round(x * 1000) / 1000;
  const bal = (v) => { let n = 0; for (const ch of v) { if (ch === "(") n++; else if (ch === ")" && --n < 0) return false; } return n === 0; };
  const num = (v, d, lo, hi) => { const n = parseFloat(v); return isNaN(n) ? d : Math.max(lo, Math.min(hi, n)); };
  // colour changes (QA 2026-11-14 #7): fill, text and border colour, as plain hex only (nothing else can reach the CSS)
  const col = (v) => /^#[0-9a-f]{3,8}$/i.test(String(v || "")) ? String(v) : "";
  // When the page is scrolled (fx.stuck, 2026-11-19 "Yes, add both"): a header (or anything) gets a fill, a frosted blur,
  // a thin line and a shadow once the visitor has scrolled. html.gs-scrolled is set by the page script (and gs-ui.js on imports).
  const stCol = (v) => { const t = String(v || ""); return /^#[0-9a-f]{3,8}$/i.test(t) || /^var\(--[a-z0-9_-]{1,40}\)$/i.test(t) ? t : ""; };
  const STSH = { soft: "0 8px 24px -12px rgba(0,0,0,.18)", strong: "0 14px 34px -14px rgba(0,0,0,.3)" };
  // 2026-11-19 (wider): its opacity, a move (x / y), a size (s %), its top / bottom space (pd) and, on a component copy,
  // another variant (v) while scrolled; at = how far down it changes (px, default 8)
  const stVar = (v) => typeof v === "string" && /^[a-z0-9-]{1,30}$/i.test(v) ? v : "";
  const stPd = (x) => x.pd != null && x.pd !== "" && !isNaN(parseFloat(x.pd));
  const stAt = (x) => Math.round(num(x.at, 8, 0, 5000));
  const stuckOn = (x) => !!x && typeof x === "object" && !Array.isArray(x) && (!!stCol(x.bg) || num(x.blur, 0, 0, 60) > 0 || !!stCol(x.bd) || own1(STSH, x.sh) ||
    num(x.op, 100, 0, 100) < 100 || num(x.x, 0, -400, 400) !== 0 || num(x.y, 0, -400, 400) !== 0 || num(x.s, 100, 50, 200) !== 100 || stPd(x) || !!stVar(x.v));
  // fill + its opacity (0–100) as one colour: a 6-digit hex with an opacity below 100 gets its alpha pair
  const stFill = (x) => { const c = stCol(x.bg); if (!c) return ""; const o = num(x.o, 100, 0, 100); if (o >= 100 || !/^#[0-9a-f]{6}$/i.test(c)) return c;
    return c + Math.round(o / 100 * 255).toString(16).padStart(2, "0"); };
  const COLS = [["bg", "background-color"], ["fg", "color"], ["bd", "border-color"]];
  const colDecl = (o, imp) => COLS.filter(([k]) => col(o && o[k])).map(([k, p]) => `${p}: ${col(o[k])}${imp ? " !important" : ""};`).join(" ");
  const hasCol = (o) => !!o && COLS.some(([k]) => col(o[k]));
  F.col = col; F.COLS = COLS;
  // text that comes in word by word or letter by letter (on appear, or driven by the scroll)
  const isTx = (t) => !!t && typeof t === "object" && Object.prototype.hasOwnProperty.call(F.TEXT, t.type);
  // "Fill in" (2026-11-20 "Yes, fix it": Framer's words that fill with their colour letter by letter as you scroll): each
  // letter starts painted in one plain colour ("Starts as", white by default) and turns into the words' own colour or gradient.
  // When it can't play (no scroll timelines, less motion asked for, the page script not run) the words simply show in colour.
  F.TEXT = { fade: { label: "Fade" }, rise: { label: "Rise" }, blur: { label: "Focus" }, dim: { label: "Light up" }, pop: { label: "Pop" }, fill: { label: "Fill in", note: "colour sweeps in" } };
  const txFrom = (t) => { if (t.type === "fill") return { "-webkit-text-fill-color": col(t.fg) || "#ffffff" };
    const o = { fade: { opacity: 0 }, rise: { opacity: 0, transform: "translateY(.55em)" }, blur: { opacity: 0, filter: "blur(8px)" },
    dim: { opacity: 0.15 }, pop: { opacity: 0, transform: "scale(.5)" } }[t.type] || { opacity: 0 }; const r = { ...o }; if (col(t.fg)) r.color = col(t.fg); return r; };
  F.txFrom = txFrom;
  // what each effect type does, as a "from" state
  F.APPEAR = {
    fade: { label: "Fade" }, up: { label: "Rise", dir: [0, 1] }, down: { label: "Drop", dir: [0, -1] }, left: { label: "From right", dir: [1, 0] },
    right: { label: "From left", dir: [-1, 0] }, zoom: { label: "Zoom in" }, blur: { label: "Focus" },
    // Motion panel 2026-11-16
    zoomout: { label: "Zoom out" }, reveal: { label: "Reveal up", note: "mask" }, curtain: { label: "Curtain", note: "wipe" }, flip: { label: "Flip up", note: "3D" }, pop: { label: "Pop", note: "springy" },
  };
  F.HOVER = { lift: { label: "Lift", y: -4, s: 100 }, grow: { label: "Grow", y: 0, s: 104 }, shrink: { label: "Shrink", y: 0, s: 97 }, dim: { label: "Dim", o: 80 }, glow: { label: "Glow", sh: "soft", y: -2 } };
  F.LOOP = { float: { label: "Float" }, pulse: { label: "Pulse" }, spin: { label: "Spin" }, wiggle: { label: "Wiggle" }, color: { label: "Colour" } };
  const SHADOW = { soft: "0 12px 30px -8px rgba(0,0,0,.22)", strong: "0 22px 50px -12px rgba(0,0,0,.35)" };

  // ---------- the CSS for every element's effects ----------
  // strength (a.str, %) scales every amount; "soft" halves it again (Phones: Softer). At 100 % the numbers are exactly
  // the older ones, so sites saved before keep byte-identical CSS. a.from = the exact start look from "More control".
  // ws/gsedits.py from_state writes the same.
  const hasN = (o, k) => !!o && o[k] !== undefined && o[k] !== null && o[k] !== "" && !isNaN(parseFloat(o[k]));
  function fromState(a, soft) {
    const t = own1(F.APPEAR, a.type) ? F.APPEAR[a.type] : F.APPEAR.fade, k = num(a.str, 100, 0, 300) / 100 * (soft ? 0.5 : 1), one = k === 1;
    const d = one ? num(a.dist, 32, 0, 400) : r3(num(a.dist, 32, 0, 400) * k), parts = [];
    if (t.dir) parts.push(`translate3d(${t.dir[0] * d}px,${t.dir[1] * d}px,0)`);
    if (a.type === "zoom") parts.push(`scale(${one ? num(a.scale, 90, 20, 150) / 100 : r3(1 - (1 - num(a.scale, 90, 20, 150) / 100) * k)})`);
    if (a.type === "zoomout") parts.push(`scale(${r3(1 + (num(a.scale, 112, 100, 300) / 100 - 1) * k)})`);
    if (a.type === "reveal") parts.push(`translate3d(0,${r3(24 * k)}px,0)`);
    if (a.type === "flip") parts.push(`perspective(800px) rotateX(${r3(70 * k)}deg)`);
    if (a.type === "pop") parts.push(`scale(${r3(1 - 0.4 * k)})`);
    const blur = a.type === "blur" ? (one ? num(a.blur, 12, 0, 40) : r3(num(a.blur, 12, 0, 40) * k)) : 0;
    const o = a.type === "reveal" || a.type === "curtain" ? {} : { opacity: 0 }; if (parts.length) o.transform = parts.join(" "); if (blur) o.filter = `blur(${blur}px)`;
    if (a.type === "reveal") o["clip-path"] = "inset(100% 0 0 0)";
    if (a.type === "curtain") o["clip-path"] = "inset(0 100% 0 0)";
    const cf = a.from && typeof a.from === "object" ? a.from : null;
    if (cf) {
      const m = soft ? 0.5 : 1;
      if (hasN(cf, "o")) o.opacity = num(cf.o, 0, 0, 100) / 100;
      if (hasN(cf, "x") || hasN(cf, "y") || hasN(cf, "s") || hasN(cf, "r")) { const tt = [];
        if (hasN(cf, "x") || hasN(cf, "y")) tt.push(`translate3d(${r3(num(cf.x, 0, -2000, 2000) * m)}px,${r3(num(cf.y, 0, -2000, 2000) * m)}px,0)`);
        if (hasN(cf, "s")) tt.push(`scale(${r3(1 + (num(cf.s, 100, 0, 500) / 100 - 1) * m)})`);
        if (hasN(cf, "r")) tt.push(`rotate(${r3(num(cf.r, 0, -720, 720) * m)}deg)`);
        o.transform = tt.join(" "); }
      if (hasN(cf, "b")) { const b = r3(num(cf.b, 0, 0, 100) * m); if (b) o.filter = `blur(${b}px)`; else delete o.filter; }
    }
    COLS.forEach(([k, p]) => { if (col(a[k])) o[p] = col(a[k]); });          // starts in another colour, ends in its own
    return o;
  }
  // ---- scroll path: three looks (a = start, m = middle, z = end) + where it starts and ends ----
  const PATH_KEYS = [["x", -3000, 3000], ["y", -3000, 3000], ["s", 0, 800], ["r", -720, 720], ["b", 0, 100], ["o", 0, 100]];
  F.RANGE = { enter: ["When it enters the screen", "cover 0%"], in: ["When it's fully in view", "entry 100%"], mid: ["At the middle", "cover 50%"], leave: ["When it leaves", "cover 100%"] };
  const pathOn = (p) => !!p && typeof p === "object" && ["a", "m", "z"].some((k) => p[k] && typeof p[k] === "object" && PATH_KEYS.some(([q]) => hasN(p[k], q)));
  F.pathOn = pathOn;
  function pathLooks(p) {
    if (!pathOn(p)) return null;
    const used = PATH_KEYS.filter(([q]) => ["a", "m", "z"].some((k) => p[k] && typeof p[k] === "object" && hasN(p[k], q))).map(([q]) => q), look = (o) => {
      o = o && typeof o === "object" ? o : {}; const v = (q, d) => { const k = PATH_KEYS.find(([x]) => x === q); return num(o[q], d, k[1], k[2]); }, r = {};
      if (used.includes("x") || used.includes("y")) r.translate = `${v("x", 0)}px ${v("y", 0)}px`;
      if (used.includes("s")) r.scale = String(v("s", 100) / 100);
      if (used.includes("r")) r.rotate = `${v("r", 0)}deg`;
      if (used.includes("b")) r.filter = `blur(${v("b", 0)}px)`;
      if (used.includes("o")) r.opacity = String(v("o", 100) / 100);
      return r; };
    return [look(p.a), look(p.m), look(p.z)];
  }
  F.pathLooks = pathLooks;
  const pathKf = (p) => { const L = pathLooks(p); if (!L) return ""; return ["0%", "50%", "100%"].map((at, i) => `${at} { ${Object.entries(L[i]).map(([k, v]) => `${k}: ${v};`).join(" ")} }`).join(" "); };
  const pathRange = (rg) => { rg = rg && typeof rg === "object" ? rg : {}; const g = (k, d) => (own1(F.RANGE, rg[k]) ? F.RANGE[rg[k]] : F.RANGE[d])[1]; return `${g("s", "enter")} ${g("e", "leave")}`; };
  F.MOUSE = { tilt: { label: "Tilt toward the mouse", note: "3D" }, magnet: { label: "Magnetic", note: "pulls toward the mouse" }, drift: { label: "Drift with the mouse", note: "gentle depth" } };
  const MOUSE = F.MOUSE;
  const mouseOn = (m) => !!m && typeof m === "object" && Object.prototype.hasOwnProperty.call(MOUSE, m.type);
  F.SCENES = { fly: { label: "Fly through", note: "items come from far and pass you" }, side: { label: "Side-scroll gallery", note: "the row slides sideways" },
    zoom: { label: "Zoom into photo", note: "the photo fills the screen" }, stack: { label: "Card stack", note: "cards pile up", noPin: 1 } };
  const SCENES = F.SCENES;
  const sceneOn = (c) => !!c && typeof c === "object" && Object.prototype.hasOwnProperty.call(SCENES, c.type) && /^[a-z0-9_-]{1,40}$/i.test(String(c.items || ""));
  F.sceneOn = sceneOn; F.stuckOn = stuckOn; F.stCol = stCol; F.STSH = STSH; F.stVar = stVar;
  const inEase = (a) => ease(a.ease || (a.type === "pop" ? "spring" : "smooth"));
  F.from = fromState;
  function elCss(id, fx) {
    const out = [];
      const sel = ".gse-" + id + ":not(#gs-e):not(#gs-e)", A = [], start = out.length;   // the builder's lift (inspector.js BOOST)
      // appear: hidden until in view (only while the page's script is on: html.gs-fx), then plays from its "from" state
      if (fx.in && fx.in.type) {
        const a = fx.in, f = fromState(a), kf = `gsfx-${id}`, D = num(a.dur, 700, 50, 4000), L = num(a.delay, 0, 0, 4000);
        out.push(`@keyframes ${kf} { from { ${Object.entries(f).map(([k, v]) => `${k}: ${v};`).join(" ")} } }`);
        // Phones: Softer — the same start look at half the distance on small screens
        if (fx.phone === "soft") out.push(`@media (max-width: 640px) { @keyframes ${kf} { from { ${Object.entries(fromState(a, true)).map(([k, v]) => `${k}: ${v};`).join(" ")} } } }`);
        if (a.stagger) {
          const S = num(a.gap, 80, 0, 1000);
          out.push(`:where(.gs-fx ${sel}[data-gs-fx~="stagger"]:not(.gs-in)) > * { opacity: 0 !important; }`,
            `:where(.gs-fx ${sel}[data-gs-fx~="stagger"].gs-in) > * { animation: ${kf} ${D}ms ${inEase(a)} calc(${L}ms + var(--gs-i, 0) * ${S}ms) backwards; }`);
        } else {
          out.push(`.gs-fx ${sel}[data-gs-fx~="in"]:not(.gs-in) { opacity: 0 !important; }`);
          A.push({ when: "in", v: `${kf} ${D}ms ${inEase(a)} ${L}ms backwards`, tl: "auto" });
        }
      }
      // loop: its own property (translate / scale / rotate), so it adds to hover and appear instead of replacing them
      if (fx.loop && fx.loop.type && !(fx.loop.type === "float" && fx.scroll && fx.scroll.speed)) {
        const l = fx.loop, kf = `gsfx-l-${id}`, D = num(l.dur, l.type === "spin" ? 8000 : 3000, 300, 60000), amt = num(l.amt, 0, 0, 100);
        const KF = { float: `0%,100% { translate: 0 0; } 50% { translate: 0 -${amt || 8}px; }`, pulse: `0%,100% { scale: 1; } 50% { scale: ${1 + (amt || 4) / 100}; }`,
          spin: `to { rotate: 360deg; }`, wiggle: `0%,100% { rotate: 0deg; } 25% { rotate: -${amt || 3}deg; } 75% { rotate: ${amt || 3}deg; }` }, k = own1(KF, l.type) ? KF[l.type] : "";
        if (k) { out.push(`@keyframes ${kf} { ${k} }`); A.push({ v: `${kf} ${D}ms ${l.type === "spin" ? "linear" : "ease-in-out"} infinite`, tl: "auto" }); }
      }
      // loop colours: its own animation, back and forth between the element's colour and the chosen one
      if (fx.loop && fx.loop.type && hasCol(fx.loop)) {
        const l = fx.loop, D = num(l.dur, l.type === "spin" ? 8000 : 3000, 300, 60000);
        out.push(`@keyframes gsfx-lc-${id} { to { ${colDecl(l)} } }`); A.push({ v: `gsfx-lc-${id} ${D}ms ease-in-out infinite alternate`, tl: "auto" });
      }
      // scroll: drifts against the page, driven by the scroll position itself (no script)
      const sp = fx.scroll && num(fx.scroll.speed, 0, -100, 100);
      if (sp) { out.push(`@keyframes gsfx-p-${id} { from { translate: 0 ${sp * 1.5}px; } to { translate: 0 ${-sp * 1.5}px; } }`); A.push({ v: `gsfx-p-${id} linear both`, tl: "view()", scroll: 1 }); }
      // scroll changes: while it comes into view it fades / grows / turns from its start look, and its colours turn into new ones
      const sc = fx.scroll || {}, so = num(sc.o, 100, 0, 100), ss = num(sc.s, 100, 20, 300), sr = num(sc.r, 0, -360, 360);
      if (so !== 100 || ss !== 100 || sr || hasCol(sc)) {
        const fr = [so !== 100 ? `opacity: ${so / 100};` : "", ss !== 100 ? `scale: ${ss / 100};` : "", sr ? `rotate: ${sr}deg;` : ""].join(" ").trim();
        out.push(`@keyframes gsfx-sc-${id} { ${fr ? `from { ${fr} } ` : ""}${hasCol(sc) ? `to { ${colDecl(sc)} } ` : ""}}`);
        A.push({ v: `gsfx-sc-${id} linear both`, tl: "view()", scroll: 1, rg: "entry 0% entry 100%" });
      }
      // scroll path (Motion panel step 2, 2026-11-16: "when my scroll starts, I want some items to move to another
      // chosen position during scroll ends"): its look at the start, middle and end of the scroll; the browser fills in
      // between, driven by the scroll itself (no script). Separate properties, last in the list, so it wins over drift.
      const pk = pathKf(sc.path);
      if (pk) { out.push(`@keyframes gsfx-sp-${id} { ${pk} }`); A.push({ v: `gsfx-sp-${id} linear both`, tl: "view()", scroll: 1, rg: pathRange(sc.rg) }); }
      if (A.length) {
        const list = (xs) => ({ a: xs.map((x) => x.v).join(", "), t: xs.map((x) => x.tl).join(", ") });
        const base = A.filter((x) => x.when !== "in"), all = A;
        const plain = (xs) => xs.filter((x) => !x.scroll);
        // without scroll-driven animations: everything but the drift
        if (plain(base).length) out.push(`${sel} { animation: ${list(plain(base)).a}; }`);
        if (all.some((x) => x.when === "in")) out.push(`.gs-fx ${sel}[data-gs-fx~="in"].gs-in { animation: ${list(plain(all)).a}; }`);
        if (A.some((x) => x.scroll)) {
          const b = list(base), c = list(all), rg = A.some((x) => x.rg), R = (xs) => rg ? ` animation-range: ${xs.map((x) => x.rg || "normal").join(", ")};` : "";
          out.push(`@supports (animation-timeline: view()) { ${sel} { animation: ${b.a}; animation-timeline: ${b.t};${R(base)} }${all.some((x) => x.when === "in") ? ` .gs-fx ${sel}[data-gs-fx~="in"].gs-in { animation: ${c.a}; animation-timeline: ${c.t};${R(all)} }` : ""} }`);
        }
      }
      // hover and press: states the element moves to, with their own transition
      const h = fx.hover, p = fx.press;
      if (h && h.on && h.off) {        // the design's hover cancelled: the element keeps its OWN resting transform (centred ones don't jump)
        const b = h.base || {}, v = (x) => /^[-\w\s.,()%]{1,160}$/.test(String(x || "")) && bal(String(x)) ? x : "none";   // brackets closed, or it would swallow the sheet
        out.push(`@media (hover: hover) and (pointer: fine) { html:not([data-gs-ed-on]) ${sel}:hover { transform: ${v(b.transform)} !important; translate: ${v(b.translate)} !important; scale: ${v(b.scale)} !important; rotate: ${v(b.rotate)} !important; } }`);
      }
      if ((h && h.on) || (p && p.on)) {
        const tr = fx.tr || {}, D = num(tr.dur, 250, 0, 3000), E = ease(tr.ease || "smooth"), L = num(tr.delay, 0, 0, 3000);
        // the Hover look (inspector: Regular / Hover) eases with the same timing, never snaps
        const props = ["transform", "scale", "opacity", "box-shadow", "translate", "background-color", "color", "border-color", "filter", "backdrop-filter"];
        if (fx.mouse && typeof fx.mouse === "object" && Object.prototype.hasOwnProperty.call(MOUSE, fx.mouse.type)) props.push("rotate");   // the tilt keeps easing
        out.push(`html:not([data-gs-ed-on]) ${sel} { transition: ${props.map((x) => `${x} ${D}ms ${E} ${L}ms`).join(", ")} !important; }`);
        if (h && h.on && !h.off) {
          const t = [];
          if (num(h.y, 0, -200, 200) || num(h.x, 0, -200, 200)) t.push(`translate3d(${num(h.x, 0, -200, 200)}px,${num(h.y, 0, -200, 200)}px,0)`);
          if (num(h.s, 100, 20, 300) !== 100) t.push(`scale(${num(h.s, 100, 20, 300) / 100})`);
          if (num(h.r, 0, -360, 360)) t.push(`rotate(${num(h.r, 0, -360, 360)}deg)`);
          const decl = [t.length ? `transform: ${t.join(" ")};` : "", num(h.o, 100, 0, 100) !== 100 ? `opacity: ${num(h.o, 100, 0, 100) / 100} !important;` : "",
            own1(SHADOW, h.sh) ? `box-shadow: ${SHADOW[h.sh]} !important;` : "", colDecl(h, 1)].join(" ").trim();
          if (decl) out.push(`@media (hover: hover) and (pointer: fine) { html:not([data-gs-ed-on]) ${sel}:hover { ${decl} } }`);
        }
        if (p && p.on && (num(p.s, 97, 20, 300) !== 100 || hasCol(p))) out.push(`html:not([data-gs-ed-on]) ${sel}:active { ${[num(p.s, 97, 20, 300) !== 100 ? `scale: ${num(p.s, 97, 20, 300) / 100} !important;` : "", colDecl(p, 1)].join(" ").trim()} }`);
      }
      // text, word by word or letter by letter: gs-motion.js wraps each word / letter in a .gs-u (numbered --gs-i, the count
      // in --gs-n on the element); on appear they follow one another, on scroll each one's turn is a slice of the element's
      // own trip through the screen (a named view timeline, so all the slices share one ruler)
      const tx = fx.text;
      if (isTx(tx)) {
        const kf = `gsfx-t-${id}`, f = txFrom(tx);
        out.push(`@keyframes ${kf} { from { ${Object.entries(f).map(([k, v]) => `${k}: ${v};`).join(" ")} } }`);
        if (tx.on === "scroll") {
          out.push(`@supports (animation-timeline: view()) { ${sel}[data-gs-fx~="tx"] { view-timeline: --gst-${id} block; } ${sel}[data-gs-fx~="tx"] .gs-u { animation: ${kf} linear both; animation-timeline: --gst-${id}; animation-range: cover calc(10% + var(--gs-i, 0) / var(--gs-n, 1) * 40%) cover calc(22% + var(--gs-i, 0) / var(--gs-n, 1) * 40%); } }`);
        } else {
          const D = num(tx.dur, 600, 50, 4000), L = num(tx.delay, 0, 0, 4000), G = num(tx.gap, tx.by === "letter" ? 30 : tx.by === "line" ? 160 : 70, 0, 1000);
          out.push(`.gs-fx ${sel}[data-gs-fx~="txin"]:not(.gs-in) { opacity: 0 !important; }`,
            `.gs-fx ${sel}[data-gs-fx~="txin"].gs-in .gs-u { animation: ${kf} ${D}ms ${ease(tx.ease)} calc(${L}ms + var(--gs-i, 0) * ${G}ms) backwards; }`);
        }
      }
      // follows the mouse (step 2): the page script only writes where the pointer is (--gs-mx/--gs-my on the element,
      // --gs-px/--gs-py on the page, once a frame); the movement is CSS. Mouse-and-trackpad screens only, never phones.
      const mo = fx.mouse;
      if (mo && typeof mo === "object" && Object.prototype.hasOwnProperty.call(MOUSE, mo.type)) {
        const k = num(mo.amt, 100, 0, 300) / 100, h = "html:not([data-gs-ed-on]) " + sel, M = "@media (hover: hover) and (pointer: fine) and (prefers-reduced-motion: no-preference)";
        if (mo.type === "tilt") out.push(`${M} { ${h} { rotate: calc(var(--gs-my, 0) * -1) var(--gs-mx, 0) 0 calc(var(--gs-mm, 0) * ${r3(10 * k)}deg); transition: rotate 0.3s cubic-bezier(.22,1,.36,1); } html:not([data-gs-ed-on]) :has(> ${sel}):not(html, body, header, nav, :has(header, nav, dialog, [popover], [data-gs-menu])) { perspective: 900px; } }`);
        if (mo.type === "magnet") out.push(`${M} { ${h} { translate: calc(var(--gs-mx, 0) * ${r3(12 * k)}px) calc(var(--gs-my, 0) * ${r3(12 * k)}px); transition: translate 0.3s cubic-bezier(.22,1,.36,1); } }`);
        if (mo.type === "drift") out.push(`${M} { ${h} { translate: calc(var(--gs-px, 0) * ${r3(-16 * k)}px) calc(var(--gs-py, 0) * ${r3(-16 * k)}px); transition: translate 0.6s cubic-bezier(.22,1,.36,1); } }`);
      }
      // scenes (Motion panel step 2, 2026-11-16: "images are coming from far to close and then getting bigger and blurred
      // and moved from the screen as if I went through those. All happened while I kept scrolling"): set on a section; its one
      // inner block stays on screen while the section's extra length scrolls by, and its items play along the scroll.
      // Pure CSS (the page script only numbers the items and measures how far they fly); only in the published page / preview
      // (html:not([data-gs-ed-on])), only for people who don't ask for less motion, only where scroll timelines exist.
      const scn = fx.scene;
      if (scn && typeof scn === "object" && Object.prototype.hasOwnProperty.call(SCENES, scn.type) && /^[a-z0-9_-]{1,40}$/i.test(String(scn.items || ""))) {
        // the moving items only inside the guarded section (one inner block, items still there), so a broken scene changes nothing
        const own = "html:not([data-gs-ed-on]) " + sel + ":has(.gse-" + scn.items + "):not(:has(> :nth-child(2 of :not(script, style, template, br))))", it0 = ".gse-" + scn.items + ":not(#gs-e):not(#gs-e)",
          it = scn.type === "stack" ? "html:not([data-gs-ed-on]) " + it0 : own + " " + it0, tl = `--gss-${id}`, L = num(scn.len, 2, 1, 6);
        let c = "";
        if (scn.type === "stack") c = `${it} > * { position: sticky; top: calc(12vh + var(--gs-i, 0) * 20px); }`;
        else {
          c = `@supports (animation-timeline: view()) { ${own} { min-height: ${r3((L + 1) * 100)}vh !important; view-timeline: ${tl} block; } ${own} > * { position: sticky !important; top: 0; min-height: 100vh; box-sizing: border-box; align-content: center; overflow: clip; } `;
          if (scn.type === "fly") c += `@keyframes gsfx-fly-${id} { 0% { scale: 0.1; opacity: 0; filter: blur(0px); translate: 0 0; } 20% { opacity: 1; } 60% { scale: 1; filter: blur(0px); translate: 0 0; } 100% { scale: 3.4; opacity: 0; filter: blur(16px); translate: calc(var(--gs-dx, 0) * 1px) calc(var(--gs-dy, 0) * 1px); } } ` +
            `${it} > * { animation: gsfx-fly-${id} linear both; animation-timeline: ${tl}; animation-range: contain calc(var(--gs-i, 0) / var(--gs-n, 1) * 50%) contain calc(var(--gs-i, 0) / var(--gs-n, 1) * 50% + 50%); } }`;
          if (scn.type === "side") c += `@keyframes gsfx-sd-${id} { to { translate: calc(var(--gs-sx, 0) * -1px) 0; } } ${it} { display: flex !important; flex-wrap: nowrap !important; width: max-content !important; max-width: none !important; animation: gsfx-sd-${id} linear both; animation-timeline: ${tl}; animation-range: contain 0% contain 100%; } ${it} > * { flex: 0 0 min(80vw, 380px) !important; } }`;
          if (scn.type === "zoom") c += `@keyframes gsfx-zm-${id} { to { scale: 2.6; } } ${it} { animation: gsfx-zm-${id} linear both; animation-timeline: ${tl}; animation-range: contain 0% contain 100%; } }`;
        }
        out.push(`@media (prefers-reduced-motion: no-preference) { ${c} }`);
      }
      if (stuckOn(fx.stuck)) {
        const x = fx.stuck, bl = num(x.blur, 0, 0, 60), sh = [stCol(x.bd) ? "inset 0 -1px 0 " + stCol(x.bd) : "", own1(STSH, x.sh) ? STSH[x.sh] : ""].filter(Boolean).join(", ");
        const op = num(x.op, 100, 0, 100), mx = num(x.x, 0, -400, 400), my = num(x.y, 0, -400, 400), sc = num(x.s, 100, 50, 200), pd = stPd(x) ? num(x.pd, 0, 0, 200) : null;
        out.push(`:where(.gse-${id}) { transition: background-color 0.3s ease, box-shadow 0.3s ease, backdrop-filter 0.3s ease, -webkit-backdrop-filter 0.3s ease, opacity 0.3s ease, translate 0.3s ease, scale 0.3s ease, padding 0.3s ease; }`);
        const dec = [stFill(x) ? `background-color: ${stFill(x)} !important;` : "", bl > 0 ? `-webkit-backdrop-filter: blur(${bl}px) !important; backdrop-filter: blur(${bl}px) !important;` : "",
          op < 100 ? `opacity: ${op / 100} !important;` : "", mx || my ? `translate: ${mx}px ${my}px !important;` : "", sc !== 100 ? `scale: ${sc / 100} !important;` : "",
          pd != null ? `padding-top: ${pd}px !important; padding-bottom: ${pd}px !important;` : "", sh ? `box-shadow: ${sh} !important;` : ""].filter(Boolean).join(" ");
        if (dec) out.push(`${sel}.gs-scd { ${dec} }`);
      }
      // "off on phones": this element's effects exist only from 641px up, so phones keep the design exactly as built
      if (fx.nophone && out.length > start) out.splice(start, out.length - start, `@media (min-width: 641px) {\n${out.slice(start).join("\n")}\n}`);
    return out;
  }
  // speed (Motion panel 2026-11-16): each element's rules are kept until its effects change, so a change rebuilds one
  // element, not the whole site's motion CSS
  const MEMO = new Map();
  F.css = (edits) => {
    const out = [], sm = siteMotion(edits), feel = Object.prototype.hasOwnProperty.call(FEEL, sm.feel) && sm.feel !== "smooth" ? sm.feel : "";
    for (const [id, e] of Object.entries(edits || {})) {
      const fx = e && e.fx; if (!fx || !/^[a-z0-9_-]{1,40}$/i.test(id)) continue;
      const key = feel + JSON.stringify(fx), hit = MEMO.get(id);
      if (hit && hit.k === key) { for (const x of hit.v) out.push(x); continue; }
      const v = elCss(id, feel ? withFeel(fx, feel) : fx); MEMO.set(id, { k: key, v }); for (const x of v) out.push(x);
    }
    // Smooth scrolling (site switch): the page script reads this flag from the shared stylesheet, so every page has it
    const pt = pageTrans(sm.pt) + (sm.smooth === true ? "\n/* smooth wheel scrolling (builder: Motion panel) */\n:root { --gs-smooth: 1; }\n" : "");
    if (!out.length) return pt;
    const ids = Object.keys(edits).filter((id) => edits[id] && edits[id].fx && /^[a-z0-9_-]{1,40}$/i.test(id)).map((id) => ".gse-" + id).join(", ");
    // less motion asked for: nothing moves (the head switch never hides anything for them either); printing: all shown
    return `\n/* effects (builder): CSS on the compositor; appear needs gs-motion.js */\n${out.join("\n")}\n` +
      `@media (prefers-reduced-motion: reduce) { :is(${ids}):not(#gs-e):not(#gs-e):not(#gs-e), :where(:is(${ids})[data-gs-fx~="stagger"]) > * { animation: none !important; transition: none !important; } }\n` +
      `@media print { .gs-fx [data-gs-fx]:not(.gs-in):not(#gs-e):not(#gs-e):not(#gs-e), .gs-fx [data-gs-fx]:not(.gs-in):not(#gs-e):not(#gs-e):not(#gs-e) > *, .gs-fx [data-gs-fx]:not(.gs-in):not(#gs-e):not(#gs-e):not(#gs-e) .gs-u { opacity: 1 !important; animation: none !important; } }\n` +
      (Object.values(edits).some((e) => e && e.fx && isTx(e.fx.text)) ? TXCSS : "") + pt;
  };
  // the whole site (step 2): edits["gs-site"].motion = { feel, pt } — one feel for every effect that has no speed / easing /
  // strength of its own, and the change between pages (CSS view transitions: no script; browsers without them just open the page)
  const siteMotion = (edits) => { const s0 = edits && edits["gs-site"]; return s0 && typeof s0 === "object" && s0.motion && typeof s0.motion === "object" ? s0.motion : {}; };
  F.siteMotion = siteMotion;
  const FEEL = { calm: { label: "Calm", note: "slow, soft, small moves", e: "gentle", d: 1.35, k: 0.7 }, smooth: { label: "Smooth", note: "balanced, premium", e: "smooth", d: 1, k: 1 },
    lively: { label: "Lively", note: "quicker, a little bounce", e: "spring", d: 0.85, k: 1.15 }, bold: { label: "Bold", note: "fast, big, confident", e: "snappy", d: 0.75, k: 1.4 } };
  F.FEEL = FEEL;
  function withFeel(fx, feel) {
    const f = FEEL[feel], o = JSON.parse(JSON.stringify(fx));
    if (o.in && typeof o.in === "object" && o.in.type) { if (!hasN(o.in, "dur")) o.in.dur = r3(700 * f.d); if (!o.in.ease && o.in.type !== "pop") o.in.ease = f.e; if (!hasN(o.in, "str")) o.in.str = r3(100 * f.k); }
    if (o.text && typeof o.text === "object" && isTx(o.text)) { if (!hasN(o.text, "dur")) o.text.dur = r3(600 * f.d); if (!o.text.ease) o.text.ease = f.e; }
    if ((o.hover && o.hover.on) || (o.press && o.press.on)) { o.tr = o.tr && typeof o.tr === "object" ? o.tr : {}; if (!hasN(o.tr, "dur")) o.tr.dur = r3(250 * f.d); if (!o.tr.ease) o.tr.ease = f.e; }
    return o;
  }
  F.PAGET = { fade: { label: "Fade" }, slide: { label: "Slide up" }, curtain: { label: "Curtain", note: "the new page wipes in" }, zoom: { label: "Zoom" } };
  function pageTrans(pt) {
    if (!Object.prototype.hasOwnProperty.call(F.PAGET, pt)) return "";
    const K = { fade: ["to { opacity: 0; }", "from { opacity: 0; }"], slide: ["to { opacity: 0; translate: 0 -24px; }", "from { opacity: 0; translate: 0 32px; }"],
      curtain: ["to { opacity: 1; }", "from { clip-path: inset(100% 0 0 0); }"], zoom: ["to { opacity: 0; scale: 0.96; }", "from { opacity: 0; scale: 1.04; }"] }[pt];
    return `\n/* page change (builder: Motion panel) */\n@media (prefers-reduced-motion: no-preference) { @view-transition { navigation: auto; } ` +
      `::view-transition-old(root) { animation: gsvt-out 0.35s cubic-bezier(.65,0,.35,1) both; } ::view-transition-new(root) { animation: gsvt-in 0.5s cubic-bezier(.22,1,.36,1) both; } ` +
      `@keyframes gsvt-out { ${K[0]} } @keyframes gsvt-in { ${K[1]} } }\n`;
  }
  // the word / letter pieces (made by gs-motion.js on the live page only): they move as one block each, and a letter-split
  // text keeps one plain copy for screen readers
  const TXCSS = `.gs-u { display: inline-block; } .gs-w { display: inline-block; white-space: nowrap; }\n` +
    `.gs-sr { position: absolute !important; width: 1px !important; height: 1px !important; padding: 0 !important; margin: -1px !important; overflow: hidden !important; clip: rect(0 0 0 0) !important; white-space: nowrap !important; border: 0 !important; }\n` +
    `.gs-tx-end .gs-u { animation: none !important; }\n@media (prefers-reduced-motion: reduce) { .gs-u { animation: none !important; } }\n`;

  // ---------- what the published page runs ----------
  // in <head>: switch hiding on before the first paint, and off again if the script never arrives
  F.BOOT = `(function(d){if(navigator.webdriver||/HeadlessChrome|Lighthouse/.test(navigator.userAgent)||(window.matchMedia&&matchMedia("(prefers-reduced-motion: reduce)").matches))return;d.classList.add("gs-fx");setTimeout(function(){if(!d.classList.contains("gs-fx-ok"))d.classList.remove("gs-fx")},3000)})(document.documentElement)`;
  F.RUNTIME = `/* Bilvo effects: shows elements as they scroll into view and brings text in word by word. Made by the builder. */
(function(){var d=document.documentElement;if(d.hasAttribute("data-gs-ed-on")||/[?&]edit=1/.test(location.search))return;d.classList.add("gs-fx-ok");
function has(el,w){return (" "+el.getAttribute("data-gs-fx")+" ").indexOf(" "+w+" ")>=0}
var CX=/[\\u0590-\\u08FF\\u0900-\\u0DFF\\u0E00-\\u0FFF\\u1000-\\u109F\\u1780-\\u17FF\\uA980-\\uA9DF]/,NO=/^(SCRIPT|STYLE|NOSCRIPT|TEXTAREA|SELECT|OPTION|CODE|PRE|KBD|svg)$/i;
function seg(w){try{if(window.Intl&&Intl.Segmenter)return Array.from(new Intl.Segmenter(void 0,{granularity:"grapheme"}).segment(w),function(x){return x.segment})}catch(e){}return Array.from(w)}
function skip(p,el){for(var a=p;a&&a!==el.parentNode;a=a.parentNode){if(NO.test(a.nodeName)||a.getAttribute("aria-hidden")==="true"||/(^|\\s)(gs-u|gs-tl|gs-sr|material-icons|material-symbols[\\w-]*)(\\s|$)/.test(a.getAttribute("class")||"")||(a!==el&&a.hasAttribute("data-gs-fx")&&has(a,"tx")))return true}return false}
function split(el,L){if(el.querySelector(".gs-tl"))return;var tw=document.createTreeWalker(el,4,null),ts=[],t,n=0,c=0;
while(t=tw.nextNode()){if(t.nodeValue.trim()&&!skip(t.parentNode,el)){ts.push(t);c+=t.nodeValue.replace(/\\s/g,"").length}}
if(c>300||CX.test(el.textContent))L=0;var sr=null;if(L){sr=document.createElement("span");sr.className="gs-sr";sr.textContent=el.textContent.replace(/\\s+/g," ").trim()}
ts.forEach(function(t){var f=document.createElement("span");f.className="gs-tl";t.nodeValue.split(/(\\s+)/).forEach(function(w){if(!w)return;if(!w.trim()){f.appendChild(document.createTextNode(w));return}
var s=document.createElement("span");if(L){s.className="gs-w";s.setAttribute("aria-hidden","true");seg(w).forEach(function(ch){var u=document.createElement("span");u.className="gs-u";u.textContent=ch;u.style.setProperty("--gs-i",n++);s.appendChild(u)})}
else{s.className="gs-u";s.textContent=w;s.style.setProperty("--gs-i",n++)}f.appendChild(s)});t.parentNode.replaceChild(f,t)});
el.style.setProperty("--gs-n",n||1);if(sr)el.insertBefore(sr,el.firstChild)}
function lines(el){var us=el.querySelectorAll(".gs-u"),ys=[].map.call(us,function(u){return u.offsetTop}),t=null,i=-1;[].forEach.call(us,function(u,j){if(ys[j]!==t){t=ys[j];i++}u.style.setProperty("--gs-i",i)});el.style.setProperty("--gs-n",i+1)}
var els=[].slice.call(document.querySelectorAll("[data-gs-fx]"));
els.forEach(function(el){if(has(el,"stagger")){var k=el.children,n=k.length,o=has(el,"o-rtl")?1:has(el,"o-mid")?2:has(el,"o-rnd")?3:0,r=[],j;for(j=0;j<n;j++)r.push(j);if(o==3)r.sort(function(){return Math.random()-.5});[].forEach.call(k,function(c,i){c.style.setProperty("--gs-i",o==1?n-1-i:o==2?Math.abs(i-(n-1)/2):o==3?r[i]:i)})}if(has(el,"tx"))try{split(el,has(el,"txl"));if(has(el,"txline"))lines(el)}catch(e){}});
function scn(){var all=[];function p(e){var x=0,y=0;while(e){x+=e.offsetLeft;y+=e.offsetTop;e=e.offsetParent}return[x,y]}
els.forEach(function(s){var m=/(?:^|\\s)scn-([\\w-]+)/.exec(s.getAttribute("data-gs-fx")||""),it=m&&s.querySelector(".gse-"+m[1]);if(!it)return;var st=[].filter.call(s.children,function(c){return!/^(SCRIPT|STYLE|TEMPLATE|BR)$/.test(c.tagName)})[0]||s,k=[].slice.call(it.children),q=p(st),cx=q[0]+st.offsetWidth/2,cy=q[1]+st.offsetHeight/2;
all.push([it,k,k.map(function(c){var r=p(c);return[r[0]+c.offsetWidth/2-cx,r[1]+c.offsetHeight/2-cy]}),Math.max(0,p(it)[0]-q[0]+it.scrollWidth-st.clientWidth+48)])});
all.forEach(function(a){a[1].forEach(function(c,i){c.style.setProperty("--gs-i",i);c.style.setProperty("--gs-dx",Math.round(a[2][i][0]*1.6));c.style.setProperty("--gs-dy",Math.round(a[2][i][1]*1.6))});a[0].style.setProperty("--gs-n",a[1].length);a[0].style.setProperty("--gs-sx",a[3])})}
var sw=innerWidth,sT;try{scn();addEventListener("load",scn);addEventListener("resize",function(){if(innerWidth===sw)return;sw=innerWidth;clearTimeout(sT);sT=setTimeout(scn,200)})}catch(e){}
var sc=els.filter(function(el){return has(el,"tx")&&!has(el,"txin")});
function ends(){var V=innerHeight,mx=Math.max(0,d.scrollHeight-V);sc.forEach(function(el){var r=el.getBoundingClientRect(),top=r.top+(window.scrollY||0);el.classList.toggle("gs-tx-end",(mx-top+V)/(V+r.height)<.66)})}
if(sc.length){ends();addEventListener("load",ends);addEventListener("resize",ends)}
var ins=els.filter(function(el){return has(el,"in")||has(el,"txin")});
var mm=els.filter(function(el){return has(el,"mouse")}),dr=els.filter(function(el){return has(el,"mdrift")});
if((mm.length||dr.length)&&window.matchMedia&&matchMedia("(hover:hover) and (pointer:fine)").matches&&!matchMedia("(prefers-reduced-motion: reduce)").matches){var P=[],pd=null,f=0;
function tick(){f=0;var a=P,e=pd;P=[];pd=null;var rs=a.map(function(o){return o.t.getBoundingClientRect()});a.forEach(function(o,i){var r=rs[i],v=o.e,t=o.t,x=v?(v.clientX-r.left)/r.width*2-1:0,y=v?(v.clientY-r.top)/r.height*2-1:0;t.style.setProperty("--gs-mx",x.toFixed(3));t.style.setProperty("--gs-my",y.toFixed(3));t.style.setProperty("--gs-mm",Math.min(1,Math.sqrt(x*x+y*y)).toFixed(3))});
if(e){var px=(e.clientX/innerWidth*2-1).toFixed(3),py=(e.clientY/innerHeight*2-1).toFixed(3);dr.forEach(function(t){t.style.setProperty("--gs-px",px);t.style.setProperty("--gs-py",py)})}}
function go(){if(!f)f=requestAnimationFrame(tick)}
function put(t,e){P=P.filter(function(o){return o.t!==t});P.push({t:t,e:e});go()}
mm.forEach(function(t){t.addEventListener("pointermove",function(e){put(t,e)},{passive:true});t.addEventListener("pointerleave",function(){put(t,null)},{passive:true})});
if(dr.length)addEventListener("pointermove",function(e){pd=e;go()},{passive:true})}
var SK=[].slice.call(document.querySelectorAll('[data-gs-fx~="stuck"]')),sq=0;
SK.forEach(function(el){el._gsAt=8;el._gsV0=el.getAttribute("data-gs-variant");(el.getAttribute("data-gs-fx")||"").split(" ").forEach(function(w){if(w.indexOf("sat-")===0)el._gsAt=+w.slice(4)||0;if(w.indexOf("sv-")===0)el._gsV=w.slice(3)})});
function sv(){sq=0;var y=window.scrollY||0;d.classList.toggle("gs-scrolled",y>8);SK.forEach(function(el){var on=y>el._gsAt;if(on===el._gsOn)return;el._gsOn=on;el.classList.toggle("gs-scd",on);
if(el._gsV){if(on)el.setAttribute("data-gs-variant",el._gsV);else if(el._gsV0)el.setAttribute("data-gs-variant",el._gsV0);else el.removeAttribute("data-gs-variant")}})}
if(SK.length){sv();addEventListener("scroll",function(){if(!sq)sq=requestAnimationFrame(sv)},{passive:true})}
if(getComputedStyle(d).getPropertyValue("--gs-smooth").trim()==="1"&&window.matchMedia&&matchMedia("(hover:hover) and (pointer:fine)").matches&&!matchMedia("(prefers-reduced-motion: reduce)").matches){var tY=0,cY=0,sr=0;
function smx(){return Math.max(0,(document.scrollingElement||d).scrollHeight-innerHeight)}
function sgo(){var g=tY-cY;if(Math.abs(g)<0.6){cY=tY;sr=0}else{cY+=g*0.1;sr=requestAnimationFrame(sgo)}scrollTo({top:cY,behavior:"instant"})}
function sin(t){for(var e=t;e&&e.nodeType===1&&e!==d&&e!==document.body;e=e.parentElement){var s=getComputedStyle(e);if(/(auto|scroll|overlay)/.test(s.overflowY)&&e.scrollHeight>e.clientHeight+1)return true}return false}
function slk(){var b=document.body;return getComputedStyle(d).overflowY==="hidden"||(b&&getComputedStyle(b).overflowY==="hidden")}
addEventListener("wheel",function(e){if(e.ctrlKey||e.metaKey||e.defaultPrevented||Math.abs(e.deltaX)>Math.abs(e.deltaY)||sin(e.target)||slk())return;var y=e.deltaY*(e.deltaMode===1?40:e.deltaMode===2?innerHeight:1);if(!sr){tY=cY=window.scrollY}tY=Math.max(0,Math.min(smx(),tY+y));e.preventDefault();if(!sr)sr=requestAnimationFrame(sgo)},{passive:false});
addEventListener("scroll",function(){if(sr&&Math.abs(window.scrollY-cY)>2){cancelAnimationFrame(sr);sr=0}if(!sr){tY=cY=window.scrollY}},{passive:true})}
if(!d.classList.contains("gs-fx")||!("IntersectionObserver" in window)){ins.forEach(function(el){el.classList.add("gs-in")});return}
var io=new IntersectionObserver(function(es){es.forEach(function(e){var t=e.target,r=has(t,"replay");
if(e.isIntersecting){t.classList.add("gs-in");if(!r)io.unobserve(t)}else if(r&&e.boundingClientRect.top>0)t.classList.remove("gs-in")})},{threshold:0});
ins.forEach(function(el){io.observe(el)})})();
`;
  // the data-gs-fx words the script reads
  F.tokens = (fx) => { const i = fx && fx.in && fx.in.type, t = fx && isTx(fx.text) ? fx.text : null, ti = t && t.on !== "scroll";
    // text on appear also carries "in": a page still holding an older effects script then shows it (it only knows "in")
    return [i || ti ? "in" : "", i && fx.in.stagger ? "stagger" : "", (i && fx.in.replay) || (ti && t.replay) ? "replay" : "",
      t ? "tx" : "", t && t.by === "letter" ? "txl" : "", t && t.by === "line" ? "txline" : "", ti ? "txin" : "",
      i && fx.in.stagger && own1(ORD, fx.in.order) ? ORD[fx.in.order] : "",
      fx && sceneOn(fx.scene) ? "scn-" + fx.scene.items : "", fx && mouseOn(fx.mouse) ? (fx.mouse.type === "drift" ? "mdrift" : "mouse") : "", fx && stuckOn(fx.stuck) ? "stuck" : "", fx && stuckOn(fx.stuck) && stAt(fx.stuck) !== 8 ? "sat-" + stAt(fx.stuck) : "",
      fx && stuckOn(fx.stuck) && stVar(fx.stuck.v) ? "sv-" + stVar(fx.stuck.v) : ""].filter(Boolean).join(" "); };
  // the order "One by one" items come in (the page script numbers them): last to first, from the centre out, random
  const ORD = { rtl: "o-rtl", mid: "o-mid", rnd: "o-rnd" }; F.ORDER = ORD;
  // short names for Layers ("On Appear: Rise")
  F.names = (fx) => { const o = []; if (!fx) return o;
    if (fx.in && fx.in.type) o.push("On Appear: " + ((F.APPEAR[fx.in.type] || {}).label || fx.in.type) + (fx.in.stagger ? ", one by one" : ""));
    if (fx.hover && fx.hover.on) o.push("On Hover: " + (fx.hover.off ? "off" : ((F.HOVER[fx.hover.preset] || {}).label || "Custom")));
    if (fx.press && fx.press.on) o.push("On Press"); if (stuckOn(fx.stuck)) o.push("When the page is scrolled"); if (scrollOn(fx.scroll)) o.push("On Scroll" + (+fx.scroll.speed ? ": drift" : ""));
    if (fx.loop && fx.loop.type) o.push("Loop: " + ((F.LOOP[fx.loop.type] || {}).label || fx.loop.type));
    if (isTx(fx.text)) o.push("Text: " + F.TEXT[fx.text.type].label + (fx.text.by === "letter" ? " by letter" : " by word") + (fx.text.on === "scroll" ? " on scroll" : ""));
    if (sceneOn(fx.scene)) o.push("Scene: " + SCENES[fx.scene.type].label);
    if (mouseOn(fx.mouse)) o.push("Mouse: " + MOUSE[fx.mouse.type].label); return o; };
  const scrollOn = (sc) => !!sc && (!!num(sc.speed, 0, -1e9, 1e9) || num(sc.o, 100, 0, 100) !== 100 || num(sc.s, 100, 20, 300) !== 100 || !!num(sc.r, 0, -360, 360) || hasCol(sc) || pathOn(sc.path));
  F.scrollOn = scrollOn;
  F.empty = (fx) => !fx || !((fx.in && fx.in.type) || (fx.hover && fx.hover.on) || (fx.press && fx.press.on) || scrollOn(fx.scroll) || (fx.loop && fx.loop.type) || (isTx(fx.text)) || sceneOn(fx.scene) || mouseOn(fx.mouse) || stuckOn(fx.stuck));

  // ---------- preview inside the editor (the editing page runs no scripts and stills CSS motion, so this uses the
  // Web Animations API from the builder: it plays on the real element, then leaves it exactly as it was) ----------
  let playing = [], unsplit = null;
  F.stop = () => { playing.forEach((a) => { try { a.cancel(); } catch (e) {} }); playing = []; if (unsplit) { const u = unsplit; unsplit = null; u(); } };
  const camel = (o) => Object.fromEntries(Object.entries(o).map(([k, v]) => [k.replace(/-([a-z])/g, (m, c) => c.toUpperCase()), v]));
  const colTo = (o) => { const r = {}; if (col(o && o.bg)) r.backgroundColor = col(o.bg); if (col(o && o.fg)) r.color = col(o.fg); if (col(o && o.bd)) r.borderColor = col(o.bd); return r; };
  // the text preview splits the words for a moment, on the editing page itself; every piece is marked data-gs-ed-u, so a
  // save in that moment still writes the plain text (editor.js cleanTree), and it is put back exactly when the preview ends
  // the same rules as the live page script (RUNTIME): skipped parts, joined scripts and emoji never cut apart, one wrapper
  // per text run (so a flex button keeps the spaces between its words)
  const CX = /[\u0590-\u08FF\u0900-\u0DFF\u0E00-\u0FFF\u1000-\u109F\u1780-\u17FF\uA980-\uA9DF]/, NO = /^(SCRIPT|STYLE|NOSCRIPT|TEXTAREA|SELECT|OPTION|CODE|PRE|KBD|svg)$/i;
  const seg = (w) => { try { if (Intl.Segmenter) return Array.from(new Intl.Segmenter(undefined, { granularity: "grapheme" }).segment(w), (x) => x.segment); } catch (e) {} return Array.from(w); };
  const skipT = (p, el) => { for (let a = p; a && a !== el.parentNode; a = a.parentNode) { if (NO.test(a.nodeName) || a.getAttribute("aria-hidden") === "true" || /(^|\s)(gs-u|gs-tl|gs-sr|material-icons|material-symbols[\w-]*)(\s|$)/.test(a.getAttribute("class") || "") || (a !== el && /(^|\s)tx(\s|$)/.test(a.getAttribute("data-gs-fx") || ""))) return true; } return false; };
  F.split = splitPreview;
  function splitPreview(el, letter) {
    const d = el.ownerDocument, tw = d.createTreeWalker(el, 4, null), ts = [], units = []; let t, c = 0;
    while ((t = tw.nextNode())) { if (t.nodeValue.trim() && !skipT(t.parentNode, el)) { ts.push(t); c += t.nodeValue.replace(/\s/g, "").length; } }
    if (c > 300 || CX.test(el.textContent)) letter = false;
    const back = [];
    ts.forEach((t) => { const f = d.createElement("span"); f.setAttribute("data-gs-ed-u", "");
      t.nodeValue.split(/(\s+)/).forEach((w) => { if (!w) return; if (!w.trim()) { f.appendChild(d.createTextNode(w)); return; }
        const sp = d.createElement("span"); sp.setAttribute("data-gs-ed-u", ""); sp.style.display = "inline-block";
        if (letter) { sp.style.whiteSpace = "nowrap"; seg(w).forEach((ch) => { const u = d.createElement("span"); u.setAttribute("data-gs-ed-u", ""); u.style.display = "inline-block"; u.textContent = ch; sp.appendChild(u); units.push(u); }); }
        else { sp.textContent = w; units.push(sp); }
        f.appendChild(sp); });
      t.parentNode.replaceChild(f, t); back.push([t, f]); });
    // typing or clicking on the page ends the preview first, so nothing typed lands in a piece that is about to go
    const early = () => F.stop();
    d.addEventListener("pointerdown", early, true); d.addEventListener("keydown", early, true);
    unsplit = () => { d.removeEventListener("pointerdown", early, true); d.removeEventListener("keydown", early, true); back.forEach(([t, f]) => { if (f.parentNode) f.parentNode.replaceChild(t, f); }); };
    return units;
  }
  F.playText = (el, tx) => {
    if (!isTx(tx)) return;
    const units = splitPreview(el, tx.by === "letter"), f = camel(txFrom(tx));
    // by line: the words on one line move together (read every position first, then animate: one layout)
    let idx = units.map((u, i) => i);
    if (tx.by === "line") { const ys = units.map((u) => u.offsetTop); let t = null, k = -1; idx = ys.map((y) => { if (y !== t) { t = y; k++; } return k; }); }
    const n = (idx.length ? idx[idx.length - 1] + 1 : 0) || 1;
    const scroll = tx.on === "scroll", D = scroll ? 500 : num(tx.dur, 600, 50, 4000), G = scroll ? Math.min(tx.by === "line" ? 240 : 60, 1800 / n) : num(tx.gap, tx.by === "letter" ? 30 : tx.by === "line" ? 160 : 70, 0, 1000);
    let last = null;
    units.forEach((u, i) => { const a = run(u, [f, {}], { duration: D, delay: 150 + idx[i] * G, easing: scroll ? "linear" : ease(tx.ease), fill: "backwards" }); if (a) last = a; });
    if (last) last.onfinish = () => setTimeout(() => { if (playing.includes(last)) F.stop(); }, 200);
    else F.stop();
  };
  const run = (node, kf, o) => { try { const a = node.animate(kf, o); playing.push(a); return a; } catch (e) { return null; } };
  // the start look held on screen while a slider drags (Motion panel): one paused animation on the compositor, no save,
  // no stylesheet write; F.stop() lets go
  F.hold = (el, a) => { F.stop(); if (!el || !a || !a.type) return; const f = camel(fromState(a));
    const nodes = a.stagger ? [...el.children] : [el]; nodes.forEach((x) => { const an = run(x, [f, f], { duration: 1000, fill: "forwards" }); if (an) an.pause(); }); };
  // "Try scrolling": the scroll path held at one point (0 – 1) of its trip, like a scrub bar; no save, no stylesheet
  F.scrub = (el, sc, p) => { F.stop(); const L = el && sc && pathLooks(sc.path); if (!L) return;
    const an = run(el, [L[0], L[1], L[2]], { duration: 1000, fill: "both" }); if (an) { an.pause(); an.currentTime = Math.max(0, Math.min(1, p)) * 999; } };
  F.play = (el, fx, which) => {
    F.stop(); if (!el || !fx) return;
    if ((which === "in" || which === "scroll") && isTx(fx.text) && (fx.text.on === "scroll") === (which === "scroll")) F.playText(el, fx.text);
    if (which === "in" && fx.in && fx.in.type) {
      const a = fx.in, f = camel(fromState(a)), D = num(a.dur, 700, 50, 4000), kf = [f];          // one keyframe: it ends on the element's own look
      const nodes = a.stagger ? [...el.children] : [el], n = nodes.length, rnd = nodes.map((x, i) => i).sort(() => Math.random() - 0.5);
      const at = (i) => a.order === "rtl" ? n - 1 - i : a.order === "mid" ? Math.abs(i - (n - 1) / 2) : a.order === "rnd" ? rnd[i] : i;   // the page script's order
      nodes.forEach((x, i) => run(x, kf, { duration: D, delay: 120 + (a.stagger ? at(i) * num(a.gap, 80, 0, 1000) : 0), easing: inEase(a), fill: "backwards" }));
    } else if (which === "hover" || which === "press") {
      const h = which === "hover" ? fx.hover || {} : { s: (fx.press || {}).s ?? 97, bg: (fx.press || {}).bg, fg: (fx.press || {}).fg, bd: (fx.press || {}).bd }, tr = fx.tr || {}, D = num(tr.dur, 250, 0, 3000);
      const t = []; if (num(h.y, 0, -200, 200) || num(h.x, 0, -200, 200)) t.push(`translate3d(${num(h.x, 0, -200, 200)}px,${num(h.y, 0, -200, 200)}px,0)`);
      if (num(h.s, 100, 20, 300) !== 100) t.push(`scale(${num(h.s, 100, 20, 300) / 100})`); if (num(h.r, 0, -360, 360)) t.push(`rotate(${num(h.r, 0, -360, 360)}deg)`);
      const to = { transform: t.join(" ") || "none", ...colTo(h) }; if (num(h.o, 100, 0, 100) !== 100) to.opacity = num(h.o, 100, 0, 100) / 100; if (own1(SHADOW, h.sh)) to.boxShadow = SHADOW[h.sh];
      const cs = el.ownerDocument.defaultView.getComputedStyle(el), from = { transform: cs.transform === "none" ? "none" : cs.transform, opacity: cs.opacity, boxShadow: cs.boxShadow === "none" ? "0 0 0 0 rgba(0,0,0,0)" : cs.boxShadow,
        backgroundColor: cs.backgroundColor, color: cs.color, borderColor: cs.borderTopColor };
      Object.keys(from).forEach((k) => { if (!(k in to)) delete from[k]; });
      // in, hold, out — each half with the chosen easing, like a real hover
      const a1 = run(el, [from, to], { duration: Math.max(D, 1), easing: ease(tr.ease), fill: "forwards", delay: num(tr.delay, 0, 0, 3000) });
      if (a1) a1.onfinish = () => setTimeout(() => { if (!playing.includes(a1)) return; const a2 = run(el, [to, from], { duration: Math.max(D, 1), easing: ease(tr.ease) }); if (a2) a2.onfinish = () => F.stop(); }, 650);
    } else if (which === "mouse" && mouseOn(fx.mouse)) {
      const k = num(fx.mouse.amt, 100, 0, 300) / 100, t = fx.mouse.type;
      const kf = t === "tilt" ? [{ transform: "perspective(900px)" }, { transform: `perspective(900px) rotateY(${10 * k}deg) rotateX(${-6 * k}deg)` }, { transform: `perspective(900px) rotateY(${-10 * k}deg) rotateX(${6 * k}deg)` }, { transform: "perspective(900px)" }]
        : [{ translate: "0 0" }, { translate: `${(t === "drift" ? -16 : 12) * k}px ${(t === "drift" ? -10 : 8) * k}px` }, { translate: `${(t === "drift" ? 16 : -12) * k}px ${(t === "drift" ? 10 : -8) * k}px` }, { translate: "0 0" }];
      run(el, kf, { duration: 1600, easing: "ease-in-out" });
    } else if (which === "loop" && fx.loop && fx.loop.type) {
      const l = fx.loop, amt = num(l.amt, 0, 0, 100), D = num(l.dur, l.type === "spin" ? 8000 : 3000, 300, 60000);
      const kf = { float: [{ translate: "0 0" }, { translate: `0 -${amt || 8}px` }, { translate: "0 0" }], pulse: [{ scale: 1 }, { scale: 1 + (amt || 4) / 100 }, { scale: 1 }],
        spin: [{ rotate: "0deg" }, { rotate: "360deg" }], wiggle: [{ rotate: "0deg" }, { rotate: `-${amt || 3}deg` }, { rotate: `${amt || 3}deg` }, { rotate: "0deg" }] }[l.type];
      if (kf) run(el, kf, { duration: D, iterations: 2, easing: l.type === "spin" ? "linear" : "ease-in-out" });
      if (hasCol(l)) run(el, [{}, colTo(l), {}], { duration: Math.min(D * 2, 6000), easing: "ease-in-out", composite: "replace" });
    } else if (which === "scroll" && scrollOn(fx.scroll)) {
      const sc = fx.scroll, sp = num(sc.speed, 0, -100, 100) * 1.5;
      if (sp) run(el, [{ translate: `0 ${sp}px` }, { translate: `0 ${-sp}px` }, { translate: "0 0" }], { duration: 1600, easing: "ease-in-out" });
      const fr = {}; if (num(sc.o, 100, 0, 100) !== 100) fr.opacity = num(sc.o, 100, 0, 100) / 100; if (num(sc.s, 100, 20, 300) !== 100) fr.scale = String(num(sc.s, 100, 20, 300) / 100); if (num(sc.r, 0, -360, 360)) fr.rotate = num(sc.r, 0, -360, 360) + "deg";
      if (Object.keys(fr).length || hasCol(sc)) run(el, [fr, colTo(sc), colTo(sc), {}], { duration: 2400, easing: "ease-in-out" });
      const L = pathLooks(sc.path); if (L) run(el, [L[0], L[1], L[2], L[1], L[0]], { duration: 3200, easing: "ease-in-out" });
    }
  };

  // ---------- the panel ----------
  const IC = (p, s = 16) => `<svg viewBox="0 0 24 24" width="${s}" height="${s}" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${p}</svg>`;
  const ICONS = {
    none: '<circle cx="12" cy="12" r="8"/><path d="m6.5 17.5 11-11"/>',
    fade: '<circle cx="12" cy="12" r="8" stroke-dasharray="2.5 2.5"/>',
    up: '<path d="M12 19V6M7 11l5-5 5 5"/>', down: '<path d="M12 5v13M7 13l5 5 5-5"/>', left: '<path d="M19 12H6M11 7l-5 5 5 5"/>', right: '<path d="M5 12h13M13 7l5 5-5 5"/>',
    zoom: '<rect x="8" y="8" width="8" height="8" rx="1.5"/><path d="M4 8V4h4M16 4h4v4M20 16v4h-4M8 20H4v-4"/>', blur: '<circle cx="12" cy="12" r="3"/><circle cx="12" cy="12" r="7" stroke-dasharray="1.5 3"/>',
    lift: '<rect x="6" y="5" width="12" height="9" rx="2"/><path d="M8 19h8"/>', grow: '<rect x="7" y="7" width="10" height="10" rx="2"/><path d="M3 9V3h6M21 15v6h-6"/>',
    shrink: '<rect x="8" y="8" width="8" height="8" rx="1.5"/><path d="M3 3l4 4M21 21l-4-4"/>', dim: '<circle cx="12" cy="12" r="8"/><path d="M12 4a8 8 0 0 1 0 16Z" fill="currentColor"/>',
    glow: '<rect x="7" y="7" width="10" height="10" rx="2"/><path d="M12 2v2M12 20v2M2 12h2M20 12h2M5 5l1.5 1.5M17.5 17.5 19 19M19 5l-1.5 1.5M6.5 17.5 5 19"/>',
    float: '<path d="M7 16c1.5 1.3 3.2 2 5 2s3.5-.7 5-2"/><rect x="8" y="5" width="8" height="7" rx="2"/>', pulse: '<path d="M3 12h4l2-5 4 10 2-5h6"/>',
    spin: '<path d="M20 12a8 8 0 1 1-2.3-5.6"/><path d="M20 4v4h-4"/>', wiggle: '<path d="M4 12c2-4 4-4 6 0s4 4 6 0 3-4 4-2"/>',
    color: '<circle cx="9" cy="10" r="5"/><circle cx="15" cy="10" r="5"/><circle cx="12" cy="15" r="5"/>',
    rise: '<path d="M4 18h16"/><path d="M8 14V9M12 14V6M16 14v-3"/>', dim: '<path d="M12 3v2M12 19v2M5 12H3M21 12h-2M6.3 6.3l1.4 1.4M16.3 16.3l1.4 1.4M6.3 17.7l1.4-1.4M16.3 7.7l1.4-1.4"/><circle cx="12" cy="12" r="3.5"/>',
    pop: '<circle cx="12" cy="12" r="3"/><circle cx="12" cy="12" r="8" stroke-dasharray="3 3"/>',
    play: '<path d="M8 5.5v13a1 1 0 0 0 1.5.9l10.5-6.5a1 1 0 0 0 0-1.8L9.5 4.6A1 1 0 0 0 8 5.5Z"/>',
  };
  // plain questions, not jargon (2026-11-12: "Most are similar words or does similar things")
  const TABS = [["in", "Appears"], ["hover", "Hovered"], ["press", "Clicked"], ["scroll", "Scrolling"], ["loop", "Always"]];
  const TAB_IC = { in: '<path d="M4 18h16"/><path d="M12 15V5M8 9l4-4 4 4"/>', hover: '<path d="M7 3l10 9.5-4.6.9 2.8 5.6-2.2 1.1-2.8-5.6L7 17.8Z"/>', press: '<circle cx="12" cy="12" r="3"/><circle cx="12" cy="12" r="7.5" stroke-dasharray="2 3"/>',
    scroll: '<rect x="7" y="3" width="10" height="18" rx="5"/><path d="M12 7v4"/>', loop: '<path d="M20 12a8 8 0 1 1-2.3-5.6"/><path d="M20 4v4h-4"/>' };
  const TAB_Q = { in: "When it appears on screen", hover: "When the mouse is on it", press: "When it is clicked", scroll: "While the page scrolls", loop: "All the time, gently" };
  const txOn = (fx, k) => !!(fx && isTx(fx.text) && ((fx.text.on === "scroll") === (k === "scroll")));
  const active = (fx, k) => !!(fx && ({ in: (fx.in && fx.in.type) || txOn(fx, "in"), hover: fx.hover && fx.hover.on, press: fx.press && fx.press.on, scroll: scrollOn(fx.scroll) || txOn(fx, "scroll"), loop: fx.loop && fx.loop.type })[k]);
  // a colour chip per part (fill, text, border): empty = unchanged; the picker starts from the element's own colour
  const hex = (c) => { const m = /rgba?\(([^)]*)\)/.exec(c || ""); if (!m) return /^#[0-9a-f]{6}$/i.test(c || "") ? c : "#000000"; const q = m[1].split(/[\s,\/]+/).filter(Boolean).map(Number); return "#" + q.slice(0, 3).map((x) => Math.max(0, Math.min(255, Math.round(x))).toString(16).padStart(2, "0")).join(""); };
  const own = (el) => { try { const cs = el.ownerDocument.defaultView.getComputedStyle(el); return { bg: hex(cs.backgroundColor), fg: hex(cs.color), bd: hex(cs.borderTopColor) }; } catch (e) { return {}; } };
  const colours = (path, o, el, label, only) => { const mine = own(el);
    const n = only ? only.length : 3;
    return `<div class="fx-colrow"><div class="fx-el">${esc(label)}</div><div class="fx-cols" style="--n:${n}">${[["bg", "Fill"], ["fg", "Text"], ["bd", "Border"]].filter(([k]) => !only || only.includes(k)).map(([k, l]) => { const v = col(o && o[k]);
      return `<span class="fx-sw${v ? " on" : ""}" title="${l}${v ? ": " + v : " (unchanged)"}"><label><input type="color" data-fxcol="${path}.${k}" value="${esc(v && v.length === 7 ? v : mine[k] || "#000000")}"><i${v ? ` style="background:${esc(v)}"` : ""}></i><span>${l}</span></label>${v ? `<button type="button" data-fxcolx="${path}.${k}" title="Keep its own ${l.toLowerCase()}" aria-label="Clear">×</button>` : ""}</span>`; }).join("")}</div></div>`; };
  const textable = (el) => { if (!el) return false; const t = (el.textContent || "").trim(); return !!t && t.length <= 600 && !el.querySelector("img,video,iframe,picture,canvas,form,section,[data-gs-block]"); };
  // a dropdown (2026-11-14: "These should be dropdown selection" — the builder's .vdd pattern): each option keeps its own
  // data attributes (data-fxt / data-fxtab), so picking one runs exactly what the old tile or tab did
  const CHEV = '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" aria-hidden="true"><path d="M18 9C18 9 13.58 15 12 15C10.42 15 6 9 6 9" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/></svg>';
  const TICK = '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" aria-hidden="true"><path d="M5 14L8.5 17.5L19 6.5" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>';
  const ddMenu = (key, curLabel, curIcon, opts, extra) => `<div class="vdd fx-dd" data-fxdd="${key}"><button type="button" class="vdd-b" aria-haspopup="listbox" aria-expanded="false"><span class="fx-ddv">${curIcon ? IC(curIcon, 15) : ""}<span>${esc(curLabel)}</span>${extra || ""}</span>${CHEV}</button>
    <div class="vdd-m" role="listbox" hidden>${opts.map((o) => `<button type="button" role="option" ${o.attrs} class="${o.on ? "on" : ""}" aria-selected="${!!o.on}">${o.icon ? IC(o.icon, 15) : ""}<span class="fx-ddl">${esc(o.label)}${o.note ? `<i>${esc(o.note)}</i>` : ""}</span>${o.dot && !o.on ? '<i class="fx-dot on"></i>' : ""}${o.on ? TICK : ""}</button>`).join("")}</div></div>`;
  const pick = (grp, entries, cur) => { const hit = entries.find(([v]) => v === cur), lab = hit ? hit[1] : "Custom";
    return ddMenu(grp, lab, ICONS[hit ? hit[0] : "none"] || ICONS.none, entries.map(([v, l]) => ({ attrs: `data-fxt="${grp}" data-v="${v}"`, label: l, icon: ICONS[v] || ICONS.none, on: v === cur }))); };
  const tile = (grp, v, label, on) => `<button class="fx-tile${on ? " on" : ""}" data-fxt="${grp}" data-v="${v}" title="${esc(label)}">${IC(ICONS[v] || ICONS.none, 18)}<span>${esc(label)}</span></button>`;
  const field = (k, v, unit, opts = {}) => `<label class="nf fx-n"${opts.title ? ` title="${esc(opts.title)}"` : ""}>${opts.pre ? `<b>${opts.pre}</b>` : ""}<input inputmode="decimal" data-fxk="${k}" value="${esc(v)}" placeholder="${esc(opts.ph)}" data-step="${opts.step || 1}"><i>${unit}</i></label>`;
  const range = (k, v, lo, hi, step = 1) => `<input class="rng" type="range" min="${lo}" max="${hi}" step="${step}" value="${esc(v)}" data-fxr="${k}">`;
  const row = (label, controls) => `<div class="pr"><span class="pl"><span>${label}</span></span><div class="pc">${controls}</div></div>`;
  const toggle = (k, on, label, hint) => `<label class="fx-tg" title="${esc(hint || "")}"><input type="checkbox" data-fxc="${k}"${on ? " checked" : ""}><i></i><span>${esc(label)}</span></label>`;
  // what this element does, in one line ("Rises when it appears · lifts when hovered")
  F.summary = (fx) => { fx = fx || {}; const o = [];
    if (fx.in && fx.in.type) o.push(((F.APPEAR[fx.in.type] || {}).label || "Animates") + " when it appears");
    if (fx.hover && fx.hover.on && !fx.hover.off) o.push(((F.HOVER[fx.hover.preset] || {}).label || "Changes") + " when hovered");
    if (fx.press && fx.press.on) o.push("pushes in when clicked");
    if (fx.scroll && +fx.scroll.speed) o.push("drifts while scrolling");
    if (fx.scroll && !+fx.scroll.speed && scrollOn(fx.scroll)) o.push("changes while scrolling");
    if (fx.loop && fx.loop.type) o.push(((F.LOOP[fx.loop.type] || {}).label || "Moves") + " all the time");
    if (isTx(fx.text)) o.push("text comes in " + (fx.text.by === "letter" ? "letter by letter" : fx.text.by === "line" ? "line by line" : "word by word") + (fx.text.on === "scroll" ? " as you scroll" : ""));
    if (sceneOn(fx.scene)) o.push("scene: " + SCENES[fx.scene.type].label.toLowerCase());
    if (mouseOn(fx.mouse)) o.push(MOUSE[fx.mouse.type].label.toLowerCase());
    if (stuckOn(fx.stuck)) o.push("changes look once the page is scrolled");
    return o.map((x, i) => i ? x.charAt(0).toLowerCase() + x.slice(1) : x.charAt(0).toUpperCase() + x.slice(1)).join(" · "); };
  // the Text section (Appears and Scrolling tabs): one text animation per element, on appear or driven by the scroll
  const textBox = (el, fx, on) => {
    if (!textable(el) && !isTx(fx.text)) return "";       // one already set always stays reachable (to change or remove)
    const t = isTx(fx.text) ? fx.text : null, here = t && ((t.on === "scroll") === (on === "scroll")), other = t && !here;
    let h = `<div class="fx-text"><div class="fx-sub">Text<em>${on === "scroll" ? "word by word as people scroll" : "word by word when it appears"}</em></div>`;
    if (other) h += `<p class="fx-hint">This text already comes in ${t.on === "scroll" ? "while scrolling" : "when it appears"}. Pick one here to move it.</p>`;
    h += pick("text", [["none", "None"], ...Object.entries(F.TEXT).map(([k, x]) => [k, x.label])], here ? t.type : "none");
    if (here) {
      h += row("Split by", `<div class="segs">${[["word", "Word"], ["letter", "Letter"]].map(([v, l]) => `<button data-fxs="text.by" data-v="${v === "word" ? "" : v}" class="${(t.by === "letter" ? "letter" : "word") === v ? "on" : ""}">${l}</button>`).join("")}</div>`);
      if (on !== "scroll") {
        h += row("Between", field("text.gap", t.gap ?? "", "ms", { ph: t.by === "letter" ? 30 : 70, step: 10 }) + range("text.gap", t.gap ?? (t.by === "letter" ? 30 : 70), 0, 300, 5)) +
          row("Duration", field("text.dur", t.dur ?? "", "ms", { ph: 600, step: 50 }) + range("text.dur", t.dur ?? 600, 100, 2000, 50)) +
          row("Delay", field("text.delay", t.delay ?? "", "ms", { ph: 0, step: 50 }) + range("text.delay", t.delay ?? 0, 0, 2000, 50)) +
          `<div class="fx-el">Easing</div><div class="fx-eases">${Object.entries(F.EASE).map(([k, [l, cb]]) => `<button data-fxs="text.ease" data-v="${k}" class="${(t.ease || "smooth") === k ? "on" : ""}" title="${esc(l)}">${curve(cb)}<span>${l}</span></button>`).join("")}</div>`;
      }
      h += colours("text", t, el, "Starts as", ["fg"]);
      if (on !== "scroll") h += `<div class="fx-opts">${toggle("text.replay", t.replay, "Every time", "Plays again each time it scrolls into view")}</div>`;
    }
    return h + `</div>`;
  };
  F.panel = (el, fx, tab, dz) => {
    fx = fx || {}; dz = dz || {};
    const dHas = (k) => !!({ in: dz.in && !dz.off, hover: dz.hover && !(fx.hover && fx.hover.on), loop: dz.loop })[k];
    tab = tab || TABS.find(([k]) => active(fx, k))?.[0] || TABS.find(([k]) => dHas(k))?.[0] || "in";
    const kids = el ? [...el.children].filter((c) => !/^(SCRIPT|STYLE|BR)$/.test(c.tagName)).length : 0;
    let body = "";
    // the design's own effect for this trigger: shown as what's on, with a way to switch it off (or back on)
    const dbox = (label, act, actLabel, note) => `<div class="fx-design"><span class="fx-dsg">From the design</span><b>${esc(label)}</b>${note ? `<i>${esc(note)}</i>` : ""}${act ? `<button class="btn sm" data-fxd="${act}">${actLabel}</button>` : ""}</div>`;
    if (tab === "in" && dz.in) body += dz.off ? dbox(dz.in, "on", "Turn back on", "Turned off for this element") :
      !(fx.in && fx.in.type) ? dbox(dz.in, dz.canOff ? "off" : "", "Turn off", dz.canOff ? "Pick one of ours below to replace it" : "Built into the design's code") : "";
    if (tab === "hover" && dz.hover) body += fx.hover && fx.hover.off ? dbox(dz.hover, "hover-on", "Turn back on", "Turned off for this element") : !(fx.hover && fx.hover.on) ? dbox(dz.hover, "hover-off", "Turn off", "Pick one of ours below to replace it") : "";
    if (tab === "loop" && dz.loop && !(fx.loop && fx.loop.type)) body += dbox(dz.loop, "", "", "Made by the design itself");
    if (tab === "in") {
      const a = fx.in || {};
      body += row("Effect", pick("in", [["none", "None"], ...Object.entries(F.APPEAR).map(([k, t]) => [k, t.label])], a.type || "none")) +
        (a.type && F.APPEAR[a.type] ? (F.APPEAR[a.type].dir ? row("Distance", field("in.dist", a.dist ?? "", "px", { ph: 32 }) + range("in.dist", a.dist ?? 32, 0, 200)) : "") +
          (a.type === "zoom" ? row("Start at", field("in.scale", a.scale ?? "", "%", { ph: 90 }) + range("in.scale", a.scale ?? 90, 50, 120)) : "") +
          (a.type === "blur" ? row("Blur", field("in.blur", a.blur ?? "", "px", { ph: 12 }) + range("in.blur", a.blur ?? 12, 0, 40)) : "") +
          `<div class="fx-opts">${kids > 1 ? toggle("in.stagger", a.stagger, "One by one", "Its items appear one after another") : ""}${toggle("in.replay", a.replay, "Every time", "Plays again each time it scrolls into view")}</div>` +
          (a.stagger && kids > 1 ? row("Between", field("in.gap", a.gap ?? "", "ms", { ph: 80, step: 10 }) + range("in.gap", a.gap ?? 80, 0, 400, 10)) : "") +
          colours("in", a, el, "Starts as") : "");
      body += textBox(el, fx, "in");
    } else if (tab === "hover") {
      const h = fx.hover || {}, preset = h.on ? h.preset || "custom" : "none";
      body += row("Effect", pick("hover", [["none", "None"], ...Object.entries(F.HOVER).map(([k, t]) => [k, t.label])], preset)) +
        (h.on ? row("Move", field("hover.x", h.x ?? "", "x", { ph: 0, title: "Left / right" }) + field("hover.y", h.y ?? "", "y", { ph: 0, title: "Up (minus) / down" })) +
          row("Scale", field("hover.s", h.s ?? "", "%", { ph: 100 }) + range("hover.s", h.s ?? 100, 80, 120)) +
          row("Rotate", field("hover.r", h.r ?? "", "°", { ph: 0 }) + range("hover.r", h.r ?? 0, -20, 20)) +
          row("Opacity", field("hover.o", h.o ?? "", "%", { ph: 100 }) + range("hover.o", h.o ?? 100, 0, 100)) +
          row("Shadow", `<div class="segs">${[["", "None"], ["soft", "Soft"], ["strong", "Strong"]].map(([v, l]) => `<button data-fxs="hover.sh" data-v="${v}" class="${(h.sh || "") === v ? "on" : ""}">${l}</button>`).join("")}</div>`) : "") + (h.off ? "" : colours("hover", h, el, h.on ? "Colours" : "Or only change colours"));
    } else if (tab === "press") {
      const p = fx.press || {};
      body += row("Effect", pick("press", [["none", "None"], ["push", "Push"], ["deep", "Deep"]], !p.on ? "none" : (p.s ?? 97) >= 100 ? "custom" : (p.s ?? 97) >= 95 ? "push" : "deep")) +
        (p.on ? row("Scale", field("press.s", p.s ?? "", "%", { ph: 97 }) + range("press.s", p.s ?? 97, 80, 105)) : "") + colours("press", p, el, p.on ? "Colours" : "Or only change colours");
    } else if (tab === "scroll") {
      const sc = fx.scroll || {}, sp = sc.speed || 0;
      body += `<div class="fx-sub">Drift</div><p class="fx-hint">Drifts against the page as people scroll. Plus moves slower than the page, minus moves faster.</p>` +
        row("Speed", field("scroll.speed", sp || "", "", { ph: 0 }) + range("scroll.speed", sp, -100, 100, 5)) +
        `<div class="fx-sub">While it comes into view</div><p class="fx-hint">It starts like this and reaches its own look once it is fully on screen.</p>` +
        row("Opacity", field("scroll.o", sc.o ?? "", "%", { ph: 100 }) + range("scroll.o", sc.o ?? 100, 0, 100, 5)) +
        row("Scale", field("scroll.s", sc.s ?? "", "%", { ph: 100 }) + range("scroll.s", sc.s ?? 100, 50, 150, 1)) +
        row("Rotate", field("scroll.r", sc.r ?? "", "°", { ph: 0 }) + range("scroll.r", sc.r ?? 0, -45, 45, 1)) +
        colours("scroll", sc, el, "Turns into");
      body += textBox(el, fx, "scroll");
    } else if (tab === "loop") {
      const l = fx.loop || {};
      body += row("Effect", pick("loop", [["none", "None"], ...Object.entries(F.LOOP).map(([k, t]) => [k, t.label])], l.type || "none")) +
        (l.type ? (l.type === "spin" || l.type === "color" ? "" : row("Amount", field("loop.amt", l.amt ?? "", l.type === "pulse" ? "%" : l.type === "float" ? "px" : "°", { ph: { float: 8, pulse: 4, wiggle: 3 }[l.type] ?? "" }))) +
          row("Every", field("loop.dur", l.dur ?? "", "ms", { ph: l.type === "spin" ? 8000 : 3000, step: 100 })) + colours("loop", l, el, l.type === "color" ? "Shifts to" : "And shifts to") : "");
      if (l.type === "color" && !hasCol(l)) body += `<p class="fx-hint">Pick a colour: it shifts there and back, all the time.</p>`;
      if (fx.scroll && +fx.scroll.speed && l.type === "float") body += `<p class="fx-hint">Float is off while Scroll drift is on (both move it up and down).</p>`;
    }
    // Transition: the timing of the effect on screen — appear has its own, hover and press share one
    const tk = tab === "in" ? "in" : "tr", T = tab === "in" ? fx.in || {} : fx.tr || {};
    const showT = (tab === "in" && fx.in && fx.in.type) || ((tab === "hover" || tab === "press") && active(fx, tab));
    // one simple Speed; the exact timing stays under "More timing"
    const SPD = tab === "in" ? [["fast", "Fast", 400], ["normal", "Normal", 700], ["slow", "Slow", 1100]] : [["fast", "Fast", 150], ["normal", "Normal", 250], ["slow", "Slow", 450]];
    const dNow = +(T.dur ?? SPD[1][2]), sNow = dNow <= (SPD[0][2] + SPD[1][2]) / 2 ? "fast" : dNow >= (SPD[1][2] + SPD[2][2]) / 2 ? "slow" : "normal";
    const trans = showT ? `<div class="fx-tr">
        ${row("Speed", `<div class="segs">${SPD.map(([k, l, ms]) => `<button data-fxs="${tk}.dur" data-v="${ms}" class="${sNow === k ? "on" : ""}" title="${ms} ms">${l}</button>`).join("")}</div>`)}
        <details class="fx-more"${T.delay || (T.ease && T.ease !== "smooth") || (T.dur && !SPD.some((x) => x[2] === +T.dur)) ? " open" : ""}><summary>More timing</summary>
        ${row("Duration", field(tk + ".dur", T.dur ?? "", "ms", { ph: tab === "in" ? 700 : 250, step: 50 }) + range(tk + ".dur", T.dur ?? (tab === "in" ? 700 : 250), 0, tab === "in" ? 2000 : 1000, 50))}
        ${row("Delay", field(tk + ".delay", T.delay ?? "", "ms", { ph: 0, step: 50 }) + range(tk + ".delay", T.delay ?? 0, 0, 2000, 50))}
        <div class="fx-el">Easing</div><div class="fx-eases">${Object.entries(F.EASE).map(([k, [l, cb]]) => `<button data-fxs="${tk}.ease" data-v="${k}" class="${(T.ease || "smooth") === k ? "on" : ""}" title="${esc(l)}">${curve(cb)}<span>${l}</span></button>`).join("")}</div>
      </details></div>` : "";
    const sum = F.summary(fx);
    return `<section class="pg fx" data-tab="${tab}"><h4><span>Motion and clicks</span>${!F.empty(fx) ? `<button class="rs" data-fxreset title="Remove all effects">${IC('<path d="M3 12a9 9 0 1 0 3-6.7L3 8"/><path d="M3 3v5h5"/>', 12)}</button>` : ""}
        <button class="fx-play" data-fxplay title="Play it here">${IC(ICONS.play, 13)}<span>Play</span></button></h4>
      ${sum ? `<p class="fx-sum">${esc(sum)}</p>` : ""}
      ${row("Trigger", ddMenu("tab", (TABS.find(([k]) => k === tab) || TABS[0])[1], TAB_IC[tab], TABS.map(([k, l]) => ({ attrs: `data-fxtab="${k}"`, label: l, note: TAB_Q[k], icon: TAB_IC[k], on: tab === k, dot: active(fx, k) || dHas(k) })), active(fx, tab) ? '<i class="fx-dot on"></i>' : ""))}
      <p class="fx-q">${esc(TAB_Q[tab])}</p>
      <div class="fx-body">${body}</div>${trans}
      ${!F.empty(fx) ? `<div class="fx-opts fx-foot">${toggle("nophone", fx.nophone, "Off on phones", "No effects on small screens")}</div>` : ""}
    </section>`;
  };
  // the easing drawn as its curve, so people pick by look rather than by name
  function curve(cb) {
    const m = /cubic-bezier\(([^)]+)\)/.exec(cb), p = m ? m[1].split(",").map(Number) : [0, 0, 1, 1];
    const X = (v) => 3 + v * 18, Y = (v) => 21 - v * 14;
    return `<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"><path d="M${X(0)} ${Y(0)}C${X(p[0])} ${Y(p[1])} ${X(p[2])} ${Y(p[3])} ${X(1)} ${Y(1)}"/></svg>`;
  }

  // wiring: api = { el, get() → fx, set(fx), tab(k), rerender() }
  F.wire = (box, api) => {
    const fx = () => JSON.parse(JSON.stringify(api.get() || {}));
    const at = (o, path, v) => { const [a, b] = path.split("."); if (!b) { if (v === "" || v == null || v === false) delete o[a]; else o[a] = v; return o; }
      o[a] = o[a] || {};
      /* editing the hover makes it ours again */ if (a === "hover" && b !== "off" && o.hover.off) { delete o.hover.off; delete o.hover.base; } if (v === "" || v == null || v === false) delete o[a][b]; else o[a][b] = v; if (!Object.keys(o[a]).length) delete o[a]; return o; };
    const commit = (o, play) => { api.set(F.empty(o) ? null : o); if (play) setTimeout(() => F.play(api.el, o, api.tab()), 30); };
    const tabNow = () => api.tab();
    box.querySelectorAll("[data-fxdd]").forEach((w) => {
      const bt = w.querySelector(".vdd-b"), m = w.querySelector(".vdd-m");
      const shut = () => { m.hidden = true; bt.setAttribute("aria-expanded", "false"); w.classList.remove("open"); document.removeEventListener("pointerdown", out, true); };
      const out = (e) => { if (!w.contains(e.target)) shut(); };
      bt.onclick = () => { if (!m.hidden) return shut(); box.querySelectorAll(".fx-dd.open .vdd-b").forEach((b) => b !== bt && b.click());
        m.hidden = false; bt.setAttribute("aria-expanded", "true"); w.classList.add("open"); document.addEventListener("pointerdown", out, true); const on = m.querySelector(".on") || m.firstElementChild; on && on.focus(); };
      m.addEventListener("click", () => shut(), true);
      m.onkeydown = (e) => { const os = [...m.querySelectorAll("button")], i = os.indexOf(document.activeElement);
        if (e.key === "ArrowDown" || e.key === "ArrowUp") { e.preventDefault(); (os[(i + (e.key === "ArrowDown" ? 1 : os.length - 1)) % os.length] || os[0]).focus(); }
        if (e.key === "Escape") { e.preventDefault(); shut(); bt.focus(); } };
    });
    const sel = box.querySelector("[data-fxsel]"); if (sel) sel.onchange = () => { F.stop(); api.tab(sel.value); api.rerender(); };
    box.querySelectorAll("[data-fxtab]").forEach((b) => b.onclick = () => { F.stop(); api.tab(b.dataset.fxtab); api.rerender(); });
    box.querySelectorAll("[data-fxt]").forEach((b) => b.onclick = () => {
      const g = b.dataset.fxt, v = b.dataset.v, o = fx();
      if (g === "in") { if (v === "none") { delete o.in; const dz = api.design && api.design(); if (dz && dz.in && !dz.off && dz.canOff && api.designAppear) api.designAppear(false); } else { const was_ = o.in || {}; o.in = { ...was_, type: v }; if (was_.type && was_.type !== v) delete o.in.from; const dz = api.design && api.design(); if (dz && dz.in && !dz.off && dz.canOff && api.designAppear) api.designAppear(false); } }
      const keepCol = (x) => Object.fromEntries(COLS.map(([k]) => [k, x && col(x[k])]).filter(([, c]) => c));   // a new preset keeps the chosen colours
      if (g === "hover") { if (v === "none") delete o.hover; else { const p = F.HOVER[v]; o.hover = { on: 1, preset: v, ...(p.y != null ? { y: p.y } : {}), ...(p.s != null ? { s: p.s } : {}), ...(p.o != null ? { o: p.o } : {}), ...(p.sh ? { sh: p.sh } : {}), ...keepCol(o.hover && !o.hover.off ? o.hover : null) }; } }
      if (g === "press") { if (v === "none") delete o.press; else o.press = { on: 1, s: v === "deep" ? 93 : 97, ...keepCol(o.press) }; }
      if (g === "loop") { if (v === "none") delete o.loop; else o.loop = { type: v, ...keepCol(o.loop), ...(o.loop && o.loop.dur ? { dur: o.loop.dur } : {}) }; }
      if (g === "text") { const scroll = tabNow() === "scroll", t = o.text, here = t && ((t.on === "scroll") === scroll);
        if (v === "none") { if (here) delete o.text; }
        else { o.text = { ...(t || {}), type: v }; if (scroll) o.text.on = "scroll"; else delete o.text.on; } }
      commit(o, v !== "none"); api.rerender();
    });
    const numSet = (k, raw, play) => {
      const o = fx(), v = raw === "" ? "" : Math.round(parseFloat(raw) * 100) / 100;
      if (raw !== "" && isNaN(v)) return;
      at(o, k, v);
      if (k.startsWith("hover.") && o.hover) { o.hover.on = 1; o.hover.preset = "custom"; }
      if (k.startsWith("press.") && o.press) o.press.on = 1;
      commit(o, play);
    };
    box.querySelectorAll("[data-fxk]").forEach((inp) => {
      inp.onchange = () => { numSet(inp.dataset.fxk, inp.value.trim(), true); api.rerender(); };
      inp.onkeydown = (e) => { if (e.key === "Enter") inp.blur(); if (e.key !== "ArrowUp" && e.key !== "ArrowDown") return; e.preventDefault();
        const st = (+inp.dataset.step || 1) * (e.shiftKey ? 10 : 1); inp.value = (parseFloat(inp.value || inp.placeholder) || 0) + (e.key === "ArrowUp" ? st : -st); numSet(inp.dataset.fxk, inp.value, false); };
    });
    box.querySelectorAll("[data-fxr]").forEach((r) => {
      const num = box.querySelector(`[data-fxk="${r.dataset.fxr}"]`);
      r.oninput = () => { if (num) num.value = r.value; numSet(r.dataset.fxr, r.value, false); };
      r.onchange = () => { F.play(api.el, api.get() || {}, tabNow()); api.rerender(); };
    });
    box.querySelectorAll("[data-fxs]").forEach((b) => b.onclick = () => { const o = fx(); at(o, b.dataset.fxs, b.dataset.v);
      if (b.dataset.fxs.startsWith("hover.") && o.hover) { o.hover.on = 1; o.hover.preset = "custom"; }
      if (b.dataset.fxs.startsWith("tr.") && !o.tr) o.tr = {};
      commit(o, true); api.rerender(); });
    box.querySelectorAll("[data-fxc]").forEach((c) => c.onchange = () => { const o = fx(); at(o, c.dataset.fxc, c.checked ? 1 : ""); commit(o, c.dataset.fxc.startsWith("in.")); api.rerender(); });
    // colour chips: the builder's colour picker (cpicker.js) writes into the hidden input and fires change
    box.querySelectorAll("[data-fxcol]").forEach((inp) => inp.onchange = () => { const v = col(inp.value); if (!v) return; const o = fx(), k = inp.dataset.fxcol; at(o, k, v.toLowerCase());
      if (k.startsWith("hover.")) { o.hover.on = 1; o.hover.preset = o.hover.preset || "custom"; delete o.hover.off; delete o.hover.base; }
      if (k.startsWith("press.")) { o.press.on = 1; if (o.press.s == null) o.press.s = 100; }
      commit(o, true); api.rerender(); });
    box.querySelectorAll("[data-fxcolx]").forEach((b) => b.onclick = (e) => { e.preventDefault(); const o = fx(); at(o, b.dataset.fxcolx, ""); commit(o, false); api.rerender(); });
    box.querySelectorAll("[data-fxd]").forEach((b) => b.onclick = () => {
      const a = b.dataset.fxd, o = fx();
      if (a === "off" || a === "on") { if (api.designAppear) api.designAppear(a === "on"); api.rerender(); return; }
      if (a === "hover-off") {
        let base = {};
        try { const cs = (api.el.ownerDocument.defaultView || window).getComputedStyle(api.el); base = { transform: cs.transform, translate: cs.translate, scale: cs.scale, rotate: cs.rotate }; } catch (x) {}
        o.hover = { on: 1, off: 1, base }; commit(o, false);
      }
      if (a === "hover-on") { delete o.hover; commit(o, false); }
      api.rerender();
    });
    const pl = box.querySelector("[data-fxplay]"); if (pl) pl.onclick = () => F.play(api.el, api.get() || {}, tabNow());
    const rs = box.querySelector("[data-fxreset]"); if (rs) rs.onclick = () => { F.stop(); api.set(null); api.rerender(); };
  };
})();
