// The Motion panel (2026-11-16: "a completely new Motion control panel … world-class motion effects", "huge power
// but very easy to understand and control without a learning curve", "That panel should be floating like color selection",
// "Each and every step, every function should work smoothly and the total system should be super fast").
//
// The inspector keeps a short "Motion effects" list (what moves, and a +). The + opens this floating panel beside it: it can
// be dragged by its top bar, stays open while other items are clicked (it follows the selection) and closes with ×, Esc
// or the + again. Six plain moments, one open at a time. Hovering any choice in a list plays it on the real element.
//
// Speed rules (side-session-notes …/motion-panel-plan.md "CORE SPEED PLAN"):
//  - the panel is built once; a change redraws only the open moment (never the whole panel, never the inspector)
//  - dragging a slider writes nothing: the draft changes, the start look is held on screen (GSFx.hold), one save on release
//  - lists are built when opened; hover-to-try waits 60 ms so a fast sweep starts one preview, not ten
//  - no computed-style reads while drawing (the element's own colours are read only when a colour chip is drawn open)
// Engine: motion.js (GSFx: CSS, preview, presets). Saving: inspector.js setFx (motion-only sheet gs-ed-fx).
(function () {
  const F = window.GSFx; if (!F) return;
  const $ = (s, r = document) => r.querySelector(s);
  const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
  const clone = (o) => JSON.parse(JSON.stringify(o || {}));
  const SV = (p, s = 16) => `<svg viewBox="0 0 24 24" width="${s}" height="${s}" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${p}</svg>`;
  const CHEV = SV('<path d="M18 9C18 9 13.58 15 12 15C10.42 15 6 9 6 9"/>', 14), TICK = SV('<path d="M5 14L8.5 17.5L19 6.5"/>', 14);
  const IC = {
    in: '<path d="M4 18h16"/><path d="M12 15V5M8 9l4-4 4 4"/>', scroll: '<rect x="7" y="3" width="10" height="18" rx="5"/><path d="M12 7v4"/>',
    hover: '<path d="M7 3l10 9.5-4.6.9 2.8 5.6-2.2 1.1-2.8-5.6L7 17.8Z"/>', press: '<circle cx="12" cy="12" r="3"/><circle cx="12" cy="12" r="7.5" stroke-dasharray="2 3"/>',
    loop: '<path d="M20 12a8 8 0 1 1-2.3-5.6"/><path d="M20 4v4h-4"/>', mouse: '<rect x="7" y="3" width="10" height="16" rx="5"/><path d="M12 7v3"/><path d="M4 21l3-3M20 21l-3-3" opacity=".6"/>', play: '<path d="M8 5.5v13a1 1 0 0 0 1.5.9l10.5-6.5a1 1 0 0 0 0-1.8L9.5 4.6A1 1 0 0 0 8 5.5Z"/>',
    plus: '<path d="M12 5v14M5 12h14"/>', x: '<path d="M6 6l12 12M18 6 6 18"/>', grip: '<circle cx="9" cy="7" r=".8"/><circle cx="15" cy="7" r=".8"/><circle cx="9" cy="12" r=".8"/><circle cx="15" cy="12" r=".8"/><circle cx="9" cy="17" r=".8"/><circle cx="15" cy="17" r=".8"/>',
    stuck: '<rect x="3" y="4" width="18" height="5" rx="1.5"/><path d="M7 13h10M7 17h6" opacity=".6"/>',
    drag: '<path d="M12 3v18M3 12h18"/><path d="M9 6l3-3 3 3M9 18l3 3 3-3M6 9l-3 3 3 3M18 9l3 3-3 3"/>',
    page: '<rect x="4" y="3" width="16" height="18" rx="2"/><path d="M8 8h8M8 12h8M8 16h5"/>',
  };
  // plain questions, not jargon (the order people think in)
  const MOM = [["in", "When it appears", "Plays as it comes into view"], ["scroll", "While scrolling", "Moves with the scroll"],
    ["stuck", "When the page is scrolled", "A new look once visitors scroll (headers)"],
    ["hover", "On hover", "When the mouse is on it"], ["press", "On click", "While it is pressed"], ["loop", "Always", "Keeps moving gently"],
    ["mouse", "Follows the mouse", "On computers only"], ["drag", "Can be dragged", "Visitors move it with the mouse or a finger"]];
  // "Can be dragged" (2026-11-16: "keeping only Draggable option there doesn't seem correct"): one more moment card here,
  // stored as data-gs-drag by interact.js ("" free · "back" springs back), never in the motion settings
  const dragKey = (x) => !x || !x.hasAttribute("data-gs-drag") ? "off" : x.getAttribute("data-gs-drag") === "back" ? "back" : "free";
  const DRAG = { free: "Free, stays where it's dropped", back: "Springs back when let go" };
  const FEEL = [["", "Default", "Smooth"], ["smooth", "Smooth", "calm glide"], ["snappy", "Snappy", "quick, crisp"], ["gentle", "Gentle", "soft in and out"],
    ["bouncy", "Bouncy", "small overshoot"], ["spring", "Springy", "real spring"], ["linear", "Linear", "even speed"]];
  const ORDER = [["", "First to last"], ["rtl", "Last to first"], ["mid", "From the centre"], ["rnd", "Random"]];
  const PRESS = { push: { label: "Push", s: 97 }, deep: { label: "Deep", s: 93 } };
  const SHADOWS = [["", "None"], ["soft", "Soft"], ["strong", "Strong"]];
  // While scrolling (step 2): ready effects; the path ones are just a filled-in start / middle / end look
  const SCROLLFX = {
    parallax: { label: "Parallax", note: "slower than the page" }, fadein: { label: "Fade in" }, growin: { label: "Grow in" }, turnin: { label: "Turn in" },
    slidein: { label: "Slide in", note: "from the side", path: { a: { x: -120, o: 0 }, z: {} }, rg: { s: "enter", e: "in" } },
    rise: { label: "Rise in", path: { a: { y: 120, o: 0 }, z: {} }, rg: { s: "enter", e: "in" } },
    fadeout: { label: "Fade out", note: "as it leaves", path: { a: {}, z: { o: 0 } }, rg: { s: "mid", e: "leave" } },
    zoom: { label: "Zoom while scrolling", path: { a: { s: 100 }, z: { s: 130 } }, rg: { s: "enter", e: "leave" } },
    flypast: { label: "Fly past", note: "grows and blurs away", path: { a: {}, m: {}, z: { s: 180, b: 12, o: 0 } }, rg: { s: "mid", e: "leave" } },
    path: { label: "My own path", note: "start, middle, end" },
  };
  const scrollKey = (sc) => { if (!sc) return ""; if (sc.fx && Object.prototype.hasOwnProperty.call(SCROLLFX, sc.fx)) return sc.fx; if (F.pathOn(sc.path)) return "path"; if (parseFloat(sc.speed)) return "parallax";
    if (sc.o != null && +sc.o !== 100) return "fadein"; if (sc.s != null && +sc.s !== 100) return "growin"; if (+sc.r) return "turnin"; return ""; };
  let pstep = "z";

  // ---------- state ----------
  let api = null, el = null, draft = {}, open = "in", shown = false, pos = null, box = null, anchorEl = null, more = false, menu = null, tryT = 0, rafT = 0, saveT = 0;
  const textable = (x) => { if (!x) return false; const t = (x.textContent || "").trim(); return !!t && t.length <= 600 && !x.querySelector("img,video,iframe,picture,canvas,form,section,[data-gs-block]"); };
  const kidsOf = (x) => x ? [...x.children].filter((c) => !/^(SCRIPT|STYLE|BR)$/.test(c.tagName)).length : 0;
  const isTx = (t) => !!t && typeof t === "object" && Object.prototype.hasOwnProperty.call(F.TEXT, t.type);
  const nameOf = (x) => { if (!x) return "Page"; if (x.tagName === "BODY") return "Page";
    try { if (window.Editor && Editor.nameOf) { const n = Editor.nameOf(x); if (n) return n; } } catch (e) {}
    const t = x.tagName; return /^H[1-6]$/.test(t) ? "Heading" : t === "P" ? "Text" : t === "IMG" || t === "PICTURE" ? "Image" : t === "A" || t === "BUTTON" || x.classList.contains("btn") ? "Button" :
      t === "SECTION" ? "Section" : t === "VIDEO" ? "Video" : kidsOf(x) > 1 ? "Group · " + kidsOf(x) + " items" : "Box"; };
  const label = (map, k) => (map[k] || {}).label || "";
  const on = (fx, m) => !!(fx && ({ in: (fx.in && fx.in.type) || (isTx(fx.text) && fx.text.on !== "scroll"), scroll: F.scrollOn(fx.scroll) || (isTx(fx.text) && fx.text.on === "scroll"),
    hover: fx.hover && fx.hover.on, press: fx.press && fx.press.on, loop: fx.loop && fx.loop.type, mouse: fx.mouse && F.MOUSE[fx.mouse.type], stuck: F.stuckOn(fx.stuck) })[m]);
  const status = (fx, m) => {
    if (m === "drag") return DRAG[dragKey(el)] || "";
    if (!on(fx, m)) return "";
    if (m === "in") { const a = fx.in || {}, t = isTx(fx.text) && fx.text.on !== "scroll" ? fx.text : null;
      return [a.type ? label(F.APPEAR, a.type) + (a.stagger ? ", one by one" : "") : "", t ? "text " + F.TEXT[t.type].label.toLowerCase() + " by " + (t.by || "word") : ""].filter(Boolean).join(" · "); }
    if (m === "scroll") { const s = fx.scroll || {}, t = isTx(fx.text) && fx.text.on === "scroll" ? fx.text : null, k = scrollKey(s);
      return [k ? SCROLLFX[k].label : F.scrollOn(s) ? "Colour change" : "", t ? "text " + F.TEXT[t.type].label.toLowerCase() : ""].filter(Boolean).join(" · "); }
    if (m === "hover") return fx.hover.off ? "Design's hover off" : label(F.HOVER, fx.hover.preset) || "Custom";
    if (m === "press") return (PRESS[pressKey(fx.press)] || {}).label || "Custom";
    if (m === "loop") return label(F.LOOP, fx.loop.type);
    if (m === "mouse") return label(F.MOUSE, fx.mouse.type);
    if (m === "stuck") { const x = fx.stuck; return [F.stCol(x.bg) ? "Fill" : "", +x.blur > 0 ? "blur " + Math.round(+x.blur) : "", F.stCol(x.bd) ? "line" : "", F.STSH[x.sh] ? "shadow" : "",
      x.op != null && +x.op < 100 ? "faded" : "", +x.x || +x.y ? "moves" : "", x.s != null && +x.s !== 100 ? "size" : "", x.pd != null && x.pd !== "" ? "slimmer" : "", F.stVar(x.v) ? "variant" : ""].filter(Boolean).join(", ") || "On"; }
    return "";
  };
  const pressKey = (p) => !p || !p.on ? "" : (p.s ?? 97) >= 100 ? "custom" : (p.s ?? 97) >= 95 ? "push" : "deep";

  // ---------- the short list in the inspector ----------
  const section = (x, fx) => {
    const rows = (fx && F.sceneOn(fx.scene) ? `<button type="button" class="gmp-row" data-gmp-open="">${SV(IC.scroll, 15)}<span><b>Scene</b><i>${esc(F.SCENES[fx.scene.type].label)}</i></span></button>` : "") +
      MOM.filter(([m]) => on(fx, m)).map(([m, l]) => `<button type="button" class="gmp-row" data-gmp-open="${m}">${SV(IC[m], 15)}<span><b>${l}</b><i>${esc(status(fx, m))}</i></span></button>`).join("") +
      (dragKey(x) !== "off" ? `<button type="button" class="gmp-row" data-gmp-open="drag">${SV(IC.drag, 15)}<span><b>Can be dragged</b><i>${esc(DRAG[dragKey(x)])}</i></span></button>` : "");
    return `<section class="pg gmp-sec"><h4><span>Motion</span><button type="button" class="pg-plus${shown ? " on" : ""}" data-gmp-plus title="${shown ? "Close the Motion panel" : "Add or change motion"}" aria-label="Motion panel" aria-expanded="${shown}">${SV(IC.plus, 14)}</button></h4>
      ${rows || `<p class="gmp-none">Nothing moves yet. Press + to add motion.</p>`}</section>`;
  };
  const wireSection = (host) => {
    const plus = host.querySelector("[data-gmp-plus]");
    if (plus) plus.onclick = () => { if (shown) close(); else show(plus); };
    host.querySelectorAll("[data-gmp-open]").forEach((b) => b.onclick = () => { if (b.dataset.gmpOpen) open = b.dataset.gmpOpen; more = false; show(host.querySelector("[data-gmp-plus]") || b, true); });
  };

  // ---------- the floating panel ----------
  function build() {
    box = document.createElement("div"); box.className = "gmp"; box.setAttribute("role", "dialog"); box.setAttribute("aria-label", "Motion effects"); box.hidden = true;
    box.innerHTML = `<div class="gmp-h" title="Drag to move">${SV(IC.grip, 14)}<b>Motion</b><span class="gmp-el"></span>
      <button type="button" class="fx-play gmp-play" title="Play it on the page">${SV(IC.play, 12)}<span>Play</span></button>
      <button type="button" class="gmp-x" aria-label="Close" title="Close (Esc)">${SV(IC.x, 14)}</button></div><div class="gmp-b"></div>`;
    document.body.appendChild(box);
    $(".gmp-x", box).onclick = () => close();
    $(".gmp-play", box).onclick = () => playAll();
    // drag by the top bar
    const h = $(".gmp-h", box);
    h.addEventListener("pointerdown", (e) => {
      if (e.button !== 0 || e.target.closest("button")) return;
      const r = box.getBoundingClientRect(), dx = e.clientX - r.left, dy = e.clientY - r.top; h.setPointerCapture(e.pointerId); box.classList.add("drag");
      const mv = (ev) => { pos = { x: ev.clientX - dx, y: ev.clientY - dy }; place(); };
      const up = () => { box.classList.remove("drag"); h.removeEventListener("pointermove", mv); h.removeEventListener("pointerup", up); h.removeEventListener("pointercancel", up); };
      h.addEventListener("pointermove", mv); h.addEventListener("pointerup", up); h.addEventListener("pointercancel", up);
    });
    // one set of listeners for the whole body (no re-wiring on each draw)
    const b = $(".gmp-b", box);
    b.addEventListener("click", onClick);
    b.addEventListener("submit", (e) => { const f = e.target.closest("[data-ask]"); if (!f) return; e.preventDefault(); const i = f.querySelector("input"); ask(i.value); i.value = ""; });
    b.addEventListener("input", onInput);
    const letGo = (e) => { if (!dragging || !(e.target && e.target.type === "range")) return; dragging = false; cancelAnimationFrame(rafT); stopAll(); };
    b.addEventListener("pointerup", letGo); b.addEventListener("pointercancel", letGo); b.addEventListener("focusout", letGo);
    b.addEventListener("change", onChange);
    b.addEventListener("keydown", (e) => { const inp = e.target.closest("[data-k]"); if (!inp || inp.type === "range" || (e.key !== "ArrowUp" && e.key !== "ArrowDown")) return;
      e.preventDefault(); const st = (+inp.dataset.step || 1) * (e.shiftKey ? 10 : 1); inp.value = (parseFloat(inp.value || inp.placeholder) || 0) + (e.key === "ArrowUp" ? st : -st);
      const k = inp.dataset.k; setPath(k, num(inp.value)); tidy(k);
      clearTimeout(saveT); saveT = setTimeout(() => { saveT = 0; if (!api) return; api.set(F.empty(draft) ? null : clone(draft)); refreshSection(); if (k.startsWith("scroll.path.")) F.scrub(el, draft.scroll, { a: 0, m: 0.5, z: 1 }[pstep]); else F.play(el, draft, momOf(k)); }, 350); });
    addEventListener("resize", () => { if (shown) place(); });
    document.addEventListener("keydown", (e) => { if (e.key === "Escape" && shown && !menu && !e.target.closest?.("input, textarea, [contenteditable]")) close(); });
  }
  // like the colour picker (cpicker.js place): beside what opened it, always on screen; once dragged it stays put
  function place() {
    if (!box || box.hidden) return;
    // placed for its tallest (moments open and close inside it), so it never has to jump while in use
    const w = box.offsetWidth || 300, m = 8, hh = pos ? box.offsetHeight || 420 : Math.min(640, innerHeight - 16);
    let x, y;
    if (pos) { x = pos.x; y = pos.y; }
    else { const insp = document.getElementById("insp"), a = anchorEl && anchorEl.isConnected ? anchorEl.getBoundingClientRect() : null, ir = insp ? insp.getBoundingClientRect() : null;
      x = (ir && ir.width ? ir.left : innerWidth - 290) - w - 10; y = a ? a.top - 44 : 80; }
    x = Math.max(m, Math.min(innerWidth - w - m, x)); y = Math.max(m, Math.min(innerHeight - hh - m, y));
    box.style.left = x + "px"; box.style.top = y + "px";
  }
  function show(anchor, keepOpen) {
    if (!box) build();
    anchorEl = anchor || anchorEl; if (!keepOpen && !shown) { open = firstOn() || (dragKey(el) !== "off" ? "drag" : ""); more = false; }   // nothing set: a clean list + "Add motion"
    shown = true; box.hidden = false; draw(); place(); markPlus();
  }
  function close() {
    if (!shown) return; flushSave(); shown = false; shut(); stopAll(); if (box) box.hidden = true; pos = null; markPlus();
  }
  const markPlus = () => document.querySelectorAll("[data-gmp-plus]").forEach((p) => { p.classList.toggle("on", shown); p.setAttribute("aria-expanded", String(shown)); });
  const firstOn = () => (MOM.find(([m]) => on(draft, m)) || [])[0];

  // follows the selection: the inspector calls this on every draw, so it must be cheap when nothing changed
  function flushSave() { if (!saveT) return; clearTimeout(saveT); saveT = 0; if (api && el && el.tagName !== "BODY") api.set(F.empty(draft) ? null : clone(draft)); }
  function follow(x, a) {
    const same = x === el;
    if (!same) flushSave();
    api = a || null; const nx = x && x.tagName !== "BODY" ? x : null;
    if (!same) { dragging = false; el = nx ? x : (x || null); draft = clone(api && nx ? api.get() : {}); shut(); stopAll(); if (shown) { if (!on(draft, open)) open = firstOn() || (dragKey(el) !== "off" ? "drag" : ""); more = false; draw(); } return; }
    // same element, changed from outside (undo, AI, another tab): take it, unless a slider is mid-drag
    if (dragging) return;
    const now = clone(api && nx ? api.get() : {});
    if (JSON.stringify(now) !== JSON.stringify(draft)) { draft = now; if (shown) draw(); }
  }
  let dragging = false;

  // ---------- drawing ----------
  function draw() {
    if (!box || box.hidden) return;
    const page = !el || el.tagName === "BODY" || !api;
    $(".gmp-el", box).textContent = page ? "Page" : nameOf(el);
    $(".gmp-play", box).hidden = page || F.empty(draft);
    const b = $(".gmp-b", box);
    if (page) { b.innerHTML = pageHtml(); return; }
    // only the moments in use (and the one open) show; the rest wait in "+ Add motion" (2026-11-16: "can we use dropdown
    // to add whichever option I want? That will keep this place more clean")
    const shownM = MOM.filter(([m]) => open === m || status(draft, m)), rest = MOM.filter(([m]) => !shownM.some(([k]) => k === m));
    OPTS.addmom = { opts: rest.map(([m, l, q]) => [m, l, q]) };
    const empty = !shownM.length && !(isSection(el) && F.sceneOn(draft.scene));
    b.innerHTML = `${askHtml()}${sceneHtml()}${empty ? `<p class="gmp-empty">Nothing moves yet. Add a motion, or describe it above.</p>` : ""}${shownM.map(([m, l, q]) => momHtml(m, l, q)).join("")}
      ${rest.length ? `<div class="vdd gmp-addwrap"><button type="button" class="vdd-b gmp-addm" data-dd="addmom" aria-haspopup="listbox" aria-expanded="false">${SV(IC.plus, 14)}<span>Add motion</span>${CHEV}</button></div>` : ""}
      <div class="gmp-foot">${row("On phones", dd("phone", phoneKey(), [["", "Same"], ["soft", "Softer", "half the movement"], ["off", "Off", "no motion on phones"]]))}
      <div class="gmp-cp"><button type="button" class="gmp-tb" data-act="copy"${F.empty(draft) ? " disabled" : ""}>${SV('<rect x="8" y="8" width="12" height="12" rx="2"/><path d="M16 8V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h2"/>', 13)}<span>Copy</span></button>${clip ? `<button type="button" class="gmp-tb" data-act="paste">${SV('<path d="M9 4h6v3H9z"/><path d="M15 5h3v15H6V5h3"/>', 13)}<span>Paste</span></button>` : ""}${!F.empty(draft) ? `<button type="button" class="gmp-tb gmp-rm" data-act="reset">${SV('<path d="M5 7h14M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3"/>', 13)}<span>Remove all</span></button>` : ""}</div>
      <button type="button" class="gmp-site" data-act="site">${SV(IC.page, 15)}<span><b>Whole site</b><i>Motion feel and page change</i></span>${SV('<path d="M9 6l6 6-6 6"/>', 14)}</button></div>`;
  }
  // redraw one moment only (speed: the rest of the panel is left alone)
  function drawMoment(m) {
    const node = box && box.querySelector(`.gmp-m[data-m="${m}"]`); if (!node) return draw();
    const t = document.createElement("div"); t.innerHTML = momHtml(m, ...MOM.find(([k]) => k === m).slice(1)); node.replaceWith(t.firstElementChild);
    $(".gmp-play", box).hidden = F.empty(draft);
    const rm = box.querySelector('[data-act="reset"]');
    if (!F.empty(draft) !== !!rm) return draw();          // Remove all comes / goes: the footer is redrawn
    const cp = box.querySelector('[data-act="copy"]'); if (cp) cp.disabled = F.empty(draft);
  }
  const phoneKey = () => draft.nophone ? "off" : draft.phone === "soft" ? "soft" : "";
  const row = (l, c, title) => `<div class="pr"${title ? ` title="${esc(title)}"` : ""}><span class="pl"><span>${l}</span></span><div class="pc">${c}</div></div>`;
  // a dropdown: just a button here; its list is built when it opens (fixed on top, never cut off by the panel's scroll)
  const OPTS = {};
  const dd = (key, cur, opts, hint) => { OPTS[key] = { opts, hint }; const hit = opts.find((o) => o[0] === (cur ?? "")) || opts[0];
    return `<div class="vdd gmp-dd"><button type="button" class="vdd-b" data-dd="${key}" aria-haspopup="listbox" aria-expanded="false"><span class="fx-ddv"><span>${esc(hit[1])}</span></span>${CHEV}</button></div>`; };
  const slider = (k, v, lo, hi, step, fmt) => `<div class="gmp-sl"><input class="rng" type="range" data-k="${k}" min="${lo}" max="${hi}" step="${step}" value="${esc(v)}" aria-label="${esc(k)}"><output>${esc(fmt(v))}</output></div>`;
  const field = (k, v, pre, unit, ph, step) => `<label class="nf" title="${esc(pre)}"><b>${esc(pre)}</b><input inputmode="decimal" data-k="${k}" value="${esc(v)}" placeholder="${esc(ph)}" data-step="${step || 1}"><i>${unit}</i></label>`;
  const toggle = (k, v, l, hint) => `<label class="fx-tg" title="${esc(hint || "")}"><input type="checkbox" data-k="${k}"${v ? " checked" : ""}><i></i><span>${esc(l)}</span></label>`;
  const SEC = (ms) => (ms / 1000).toFixed(ms < 1000 ? 2 : 1).replace(/0$/, "") + " s";
  const PCT = (v) => Math.round(v) + "%";
  // colour chips (the builder's colour picker opens on them); the element's own colour is read only now, once
  const chips = (path, o, only, lab) => { let mine = {}; try { const cs = el.ownerDocument.defaultView.getComputedStyle(el); mine = { bg: hex(cs.backgroundColor), fg: hex(cs.color), bd: hex(cs.borderTopColor) }; } catch (e) {}
    return row(lab, `<div class="gmp-chips">${[["bg", "Fill"], ["fg", "Text"], ["bd", "Border"]].filter(([k]) => !only || only.includes(k)).map(([k, l]) => { const v = F.col(o && o[k]);
      return `<span class="gmp-chip${v ? " on" : ""}" title="${l}${v ? ": " + v : " (its own)"}"><label><input type="color" data-col="${path}.${k}" value="${esc(v && v.length === 7 ? v : mine[k] || "#000000")}"><i style="background:${esc(v || mine[k] || "transparent")}"></i><span>${l}</span></label>${v ? `<button type="button" data-colx="${path}.${k}" aria-label="Keep its own ${l.toLowerCase()}">×</button>` : ""}</span>`; }).join("")}</div>`); };
  const hex = (c) => { const m = /rgba?\(([^)]*)\)/.exec(c || ""); if (!m) return /^#[0-9a-f]{6}$/i.test(c || "") ? c : "#000000"; return "#" + m[1].split(/[\s,/]+/).filter(Boolean).slice(0, 3).map((x) => Math.max(0, Math.min(255, Math.round(+x))).toString(16).padStart(2, "0")).join(""); };

  // ---------- say it in words: the builder's AI sets the motion (step 3) ----------
  const askHtml = () => window.setAiContext && window.sendMsg ? `<form class="gmp-ask" data-ask><input type="text" maxlength="300" placeholder="Describe the motion you want" title="For example: the cards pop in one by one" aria-label="Describe the motion"><button type="submit" aria-label="Ask the AI" title="The AI sets it with these same settings">${SV('<path d="M12 5.5V19"/><path d="M18 11C18 11 13.58 5 12 5C10.42 5 6 11 6 11"/>', 14)}</button></form>` : "";
  function ask(text) {
    text = String(text || "").trim(); if (!text || !el || !api) return;
    const id = api.idOf ? api.idOf(el) : el.getAttribute("data-gs-id"), name = nameOf(el), page = (window.Editor && Editor.page) || "index.html";
    window.setAiContext({ text: `${name} (data-gs-id="${id}") on ${page}`, label: "Motion · " + name, el });
    window.sendMsg(`Motion for this ${name.toLowerCase()}: ${text}. Use only the builder's own motion settings (python3 /opt/gsws/gsfeatures.py guide effects) on this element and, if it is a section, its items; change nothing else.`);
  }
  // ---------- copy / paste motion between items (kept for this browser tab) ----------
  let clip = null;
  try { clip = JSON.parse(sessionStorage.getItem("gs-motion-clip") || "null"); } catch (e) { clip = null; }

  // ---------- scenes (a section's whole block plays along the scroll) ----------
  const isSection = (x) => !!x && x.nodeType === 1 && (x.tagName === "SECTION" || x.hasAttribute("data-gs-section"));
  // the design already moves / turns this element itself (e.g. centred with translate): a mouse effect would replace that on computers
  const ownMove = (t) => { let cs = null; try { cs = el.ownerDocument.defaultView.getComputedStyle(el); } catch (e) {} if (!cs) return "";
    const busy = t === "tilt" ? cs.rotate && cs.rotate !== "none" : cs.translate && cs.translate !== "none" && !/^0px( 0px)?$/.test(cs.translate);
    return busy ? `<p class="fx-hint gmp-warn">This element is already ${t === "tilt" ? "turned" : "moved"} by its design. On computers this effect replaces that, so it may sit out of place. Try it in Preview, or put it on the box around it.</p>` : ""; };
  const elKids = (x) => [...x.children].filter((c) => !/^(SCRIPT|STYLE|BR|TEMPLATE)$/.test(c.tagName));
  const MEDIA = "img,picture,video,svg,canvas";
  // what moves: the zoom takes the biggest picture; the others take the group with the most picture-holding items
  function sceneItems(sec, type) {
    if (type === "zoom") { let best = null, ba = 0; sec.querySelectorAll("img,picture,video").forEach((x) => { const r = x.getBoundingClientRect(), a = r.width * r.height; if (a > ba) { ba = a; best = x.tagName === "IMG" && x.parentElement.tagName === "PICTURE" ? x.parentElement : x; } }); return best; }
    let best = null, bs = 0; const pin = !(F.SCENES[type] && F.SCENES[type].noPin), inner = type === "side" ? elKids(sec)[0] : null;   // the gallery never slides its pinned inner block itself
    [...(pin ? [] : [sec]), ...sec.querySelectorAll("*")].forEach((x) => { if (x === inner || /^(P|H[1-6]|A|BUTTON|SPAN|LI|UL|OL|NAV|SVG|svg|FORM)$/.test(x.tagName)) return; const k = elKids(x); if (k.length < 2) return;
      const sc = k.length + 2 * k.filter((c) => c.matches(MEDIA) || c.querySelector(MEDIA)).length + (k.every((c) => c.tagName === k[0].tagName) ? 2 : 0); if (sc > bs) { bs = sc; best = x; } });
    return best;
  }
  function sceneHtml() {
    if (!isSection(el)) return "";
    const sc = draft.scene || {}, on1 = F.sceneOn(sc), pinOk = elKids(el).length === 1;
    const opts = [["", "None"], ...Object.entries(F.SCENES).filter(([k, t]) => pinOk || t.noPin).map(([k, t]) => [k, t.label, t.note])];
    let h = `<div class="gmp-scene"><div class="gmp-sh"><b>Scene</b><i>the whole section plays as people scroll</i></div>` + row("Scene", dd("scene.type", on1 ? sc.type : "", opts, "Point at one to see it"));
    if (on1) {
      const it = el.ownerDocument.querySelector(".gse-" + CSS.escape(sc.items));
      if (!it || !el.contains(it)) h += `<p class="fx-hint gmp-warn">The items this scene moved are gone, so it is off. Pick the scene again.</p>`;
      if (!F.SCENES[sc.type].noPin) h += row("Scroll length", dd("scene.len", String(sc.len || 2), [["1", "Short", "1 screen"], ["2", "Medium", "2 screens"], ["3", "Long", "3 screens"], ["4", "Very long", "4 screens"]]));
      h += `<p class="fx-hint">${it ? `Moves: ${esc(nameOf(it))}${sc.type !== "zoom" ? ` (${elKids(it).length} items)` : ""}. ` : ""}${F.SCENES[sc.type].noPin ? "Works best on a list going down the page." : "The section stays on screen while it plays. See it in Preview."}</p>`;
    }
    if (!pinOk) h += `<p class="fx-hint">Fly through, gallery and zoom need a section with one inner block.</p>`;
    return h + `</div>`;
  }
  // a quick look at a scene in the editor (the real one follows the scroll in Preview and on the site)
  function playScene(sec, sc) {
    stopAll(); if (!sec || !sc || !sc.type) return; const it = sceneItems(sec, sc.type); if (!it) return;
    const run = (n, kf, o) => { try { const a = n.animate(kf, o); F._extra = (F._extra || []).concat(a); return a; } catch (e) { return null; } };
    const D = 2600, kids = elKids(it), b = sec.getBoundingClientRect(), cx = b.left + b.width / 2, cy = b.top + b.height / 2;
    if (sc.type === "fly") kids.forEach((k, i) => { const r = k.getBoundingClientRect(), dx = (r.left + r.width / 2 - cx) * 1.6, dy = (r.top + r.height / 2 - cy) * 1.6, st = i / kids.length * 0.5;
      run(k, [{ scale: 0.1, opacity: 0, filter: "blur(0px)", translate: "0 0", offset: 0 }, { scale: 0.1, opacity: 0, offset: st }, { opacity: 1, offset: st + 0.1 }, { scale: 1, filter: "blur(0px)", translate: "0 0", offset: st + 0.3 }, { scale: 3.4, opacity: 0, filter: "blur(16px)", translate: `${dx}px ${dy}px`, offset: Math.min(1, st + 0.5) }, { scale: 3.4, opacity: 0, offset: 1 }], { duration: D * 1.4, easing: "linear" }); });
    if (sc.type === "side") run(it, [{ translate: "0 0" }, { translate: `${-Math.max(120, it.getBoundingClientRect().left - (elKids(sec)[0] || sec).getBoundingClientRect().left + it.scrollWidth - (elKids(sec)[0] || sec).clientWidth + 48)}px 0` }, { translate: "0 0" }], { duration: D, easing: "ease-in-out" });
    if (sc.type === "zoom") run(it, [{ scale: 1 }, { scale: 2.6 }, { scale: 1 }], { duration: D, easing: "ease-in-out" });
    if (sc.type === "stack") kids.forEach((k, i) => run(k, [{ translate: "0 0" }, { translate: `0 ${-(k.offsetTop - kids[0].offsetTop) + i * 20}px` }, { translate: "0 0" }], { duration: D, easing: "ease-in-out" }));
  }
  function stopScene() { (F._extra || []).forEach((a) => { try { a.cancel(); } catch (e) {} }); F._extra = []; }
  function stopAll() { F.stop(); stopScene(); }

  function momHtml(m, l, q) {
    const isOpen = open === m, st = status(draft, m);
    return `<div class="gmp-m${isOpen ? " open" : ""}${st ? " set" : ""}" data-m="${m}"><button type="button" class="gmp-mh" data-mom="${m}" aria-expanded="${isOpen}"><span class="gmp-mi">${SV(IC[m], 16)}</span><span class="gmp-mt"><b>${l}</b><i>${esc(st || q)}</i></span>${st ? `<span class="gmp-on" aria-label="On"></span>` : isOpen ? "" : `<span class="gmp-add">${SV(IC.plus, 12)}<span>Add</span></span>`}</button>
      ${isOpen ? `<div class="gmp-mb">${body(m)}</div>` : ""}</div>`;
  }
  const dz = () => (api && api.design && api.design()) || {};
  const dbox = (lab, act, actLabel, note) => `<div class="fx-design"><span class="fx-dsg">From the design</span><b>${esc(lab)}</b>${note ? `<i>${esc(note)}</i>` : ""}${act ? `<button type="button" class="btn sm" data-design="${act}">${actLabel}</button>` : ""}</div>`;
  const effectOpts = (map, extra) => [["", "None"], ...Object.entries(map).map(([k, t]) => [k, t.label, t.note || ""]), ...(extra || [])];
  function body(m) {
    if (m === "drag") return row("Drag", dd("drag", dragKey(el), [["off", "Off"], ["free", "Free", "stays where dropped"], ["back", "Springs back", "returns when let go"]])) +
      `<p class="fx-hint">Try it in Preview or on your live site. In the editor a click still selects it.</p>`;
    const d = dz(); let h = "";
    if (m === "in") {
      const a = draft.in || {};
      if (d.in && !(a.type)) h += d.off ? dbox(d.in, "on", "Turn back on", "Turned off for this element") : dbox(d.in, d.canOff ? "off" : "", "Turn off", d.canOff ? "Pick one below to replace it" : "Built into the design's code");
      const tIn = txHere("in");
      h += textable(el) || tIn ? row("Effect", dd("in.any", tIn && !a.type ? "t:" + tIn.type : a.type || "", mixOpts(F.APPEAR, effectOpts(F.APPEAR).slice(1)), "Point at one to see it"))
        : row("Effect", dd("in.type", a.type || "", effectOpts(F.APPEAR), "Point at one to see it"));
      if (a.type) {
        h += row("Feel", dd("in.ease", a.ease || "", FEEL)) +
          row("Speed", slider("in.dur", a.dur ?? 700, 200, 2000, 50, SEC), "How long it takes") +
          row("Strength", slider("in.str", a.str ?? 100, 0, 300, 5, PCT), "How far it moves") +
          row("Delay", slider("in.delay", a.delay ?? 0, 0, 2000, 50, SEC));
        if (kidsOf(el) > 1) {
          h += row("Its items", dd("in.stagger", a.stagger ? "1" : "", [["", "All together"], ["1", "One by one"]]));
          if (a.stagger) h += row("Order", dd("in.order", a.order || "", ORDER)) + row("Between", slider("in.gap", a.gap ?? 80, 0, 400, 10, (v) => v + " ms"));
        }
        h += `<div class="gmp-opts">${toggle("in.replay", a.replay, "Every time it comes into view", "Plays again each time it scrolls into view")}</div>`;
        h += moreBox(more ? moreHtml(a) : "");
      }
      h += textHtml("in", a.type);
    } else if (m === "scroll") {
      const sc = draft.scroll || {}, k = scrollKey(sc), fxp = SCROLLFX[k] || {};
      const sOpts = Object.entries(SCROLLFX).map(([v, t]) => [v, t.label, t.note || ""]), tSc = txHere("scroll");
      h += `<p class="fx-hint">It follows the scroll: forward going down, back going up.</p>` + (textable(el) || tSc ? row("Effect", dd("scroll.any", tSc && !k ? "t:" + tSc.type : k, mixOpts(null, sOpts), "Point at one to see it"))
        : row("Effect", dd("scroll.fx", k, [["", "None"], ...sOpts], "Point at one to see it")));
      if (k === "parallax") h += row("Drift", slider("scroll.speed", sc.speed || 0, -100, 100, 5, (v) => +v === 0 ? "Off" : v > 0 ? "Slower " + v : "Faster " + -v), "Moves slower (plus) or faster (minus) than the page");
      if (k === "fadein" || k === "growin" || k === "turnin") h += `<div class="fx-sub">Starts as<em>its own look once fully in view</em></div>` +
        row("Fade", slider("scroll.o", sc.o ?? 100, 0, 100, 5, PCT)) + row("Size", slider("scroll.s", sc.s ?? 100, 50, 150, 1, PCT)) + row("Turn", slider("scroll.r", sc.r ?? 0, -45, 45, 1, (v) => v + "°"));
      if (k && (k === "path" || fxp.path)) {
        const rg = sc.rg || {}, RG = Object.entries(F.RANGE).map(([v, [l]]) => [v, l]), look = ((sc.path || {})[pstep]) || {};
        h += row("Starts", dd("scroll.rg.s", rg.s || "enter", RG.filter(([v]) => v !== "leave"))) + row("Ends", dd("scroll.rg.e", rg.e || "leave", RG.filter(([v]) => v !== "enter"))) +
          row("Set the look", dd("pstep", pstep, [["a", "At the start"], ["m", "In the middle"], ["z", "At the end"]])) +
          `<div class="gmp-grid">${field("scroll.path." + pstep + ".x", look.x, "Move X", "px", 0, 10)}${field("scroll.path." + pstep + ".y", look.y, "Move Y", "px", 0, 10)}${field("scroll.path." + pstep + ".s", look.s, "Size", "%", 100, 5)}${field("scroll.path." + pstep + ".r", look.r, "Turn", "°", 0)}${field("scroll.path." + pstep + ".b", look.b, "Blur", "px", 0)}${field("scroll.path." + pstep + ".o", look.o, "Fade", "%", 100, 5)}</div>` +
          row("Try scrolling", `<div class="gmp-sl"><input class="rng" type="range" data-scrub min="0" max="100" step="1" value="${{ a: 0, m: 50, z: 100 }[pstep]}" aria-label="Try scrolling"><output>${{ a: 0, m: 50, z: 100 }[pstep]}%</output></div>`, "Drag to see it at any point of the scroll (nothing is saved)");
      }
      h += textHtml("scroll", k) + chips("scroll", sc, ["bg", "fg"], "Turns into");
    } else if (m === "hover") {
      const v = draft.hover || {}, preset = v.on && !v.off ? v.preset || "custom" : "";
      if (d.hover) h += v.off ? dbox(d.hover, "hover-on", "Turn back on", "Turned off for this element") : !v.on ? dbox(d.hover, "hover-off", "Turn off", "Pick one below to replace it") : "";
      h += row("Effect", dd("hover.preset", preset, effectOpts(F.HOVER, preset === "custom" ? [["custom", "Custom"]] : []), "Point at one to see it"));
      if (v.on && !v.off) {
        const tr = draft.tr || {};
        h += row("Feel", dd("tr.ease", tr.ease || "", FEEL)) + row("Speed", slider("tr.dur", tr.dur ?? 250, 50, 1000, 25, SEC)) +
          moreBox(more ? `<div class="gmp-grid">${field("hover.x", v.x, "Move X", "px", 0)}${field("hover.y", v.y, "Move Y", "px", 0)}${field("hover.s", v.s, "Size", "%", 100)}${field("hover.r", v.r, "Turn", "°", 0)}${field("hover.o", v.o, "Fade", "%", 100)}</div>` + row("Shadow", dd("hover.sh", v.sh || "", SHADOWS)) : "");
      }
      if (!v.off) h += chips("hover", v, null, v.on ? "Colours" : "Or colours only");
    } else if (m === "press") {
      const p = draft.press || {}, k = pressKey(p);
      h += row("Effect", dd("press.k", k, [["", "None"], ["push", "Push", "presses in a little"], ["deep", "Deep", "presses in more"], ...(k === "custom" ? [["custom", "Custom"]] : [])], "Point at one to see it")) +
        (p.on ? row("Size", slider("press.s", p.s ?? 97, 80, 105, 1, PCT)) : "") + chips("press", p, null, p.on ? "Colours" : "Or colours only") +
        `<p class="fx-hint">What a click does (open a popup, show or hide, scroll to) is under Click actions in the panel.</p>`;
    } else if (m === "mouse") {
      const mo = draft.mouse || {};
      h += row("Effect", dd("mouse.type", mo.type || "", effectOpts(F.MOUSE), "Point at one to see it"));
      if (mo.type) h += row("Strength", slider("mouse.amt", mo.amt ?? 100, 20, 300, 10, PCT)) +
        `<p class="fx-hint">${mo.type === "drift" ? "It drifts against the mouse anywhere on the page." : "It reacts while the mouse is over it."} Phones and people who ask for less motion don't get it. Try it in Preview.</p>` + ownMove(mo.type);
      if (mo.type && mo.type !== "tilt" && draft.loop && /float|pulse/.test(draft.loop.type || "")) h += `<p class="fx-hint">Always: ${esc(label(F.LOOP, draft.loop.type))} also moves it, so one of the two wins.</p>`;
    } else if (m === "stuck") {
      // When the page is scrolled (2026-11-19: "Give flexible options like On Scroll Background Color, Opacity, Background
      // Blur, Positions control … if that item is a component … change the variant on scroll"): its look once visitors scroll
      const x = draft.stuck || {}, cs0 = (() => { try { return el.ownerDocument.defaultView.getComputedStyle(el); } catch (e) { return null; } })(), pos = cs0 ? cs0.position : "";
      const part = el.getAttribute && el.getAttribute("data-gs-part"), lib = part && window.Editor && (Editor.lib || []).find((c) => c.name === part), vs = (lib && lib.variants) || [];
      h += row("Changes", dd("stuck.at", x.at != null && +x.at !== 8 ? String(x.at) : "", [["", "As soon as it scrolls"], ["100", "After 100 px"], ["300", "After 300 px"], ["600", "After 600 px"]]));
      if (vs.length) h += row("Variant", dd("stuck.v", F.stVar(x.v) && vs.some((v) => v.id === x.v) ? x.v : "", [["", "Keep its own"], ...vs.map((v) => [v.id, v.label || v.id])]), "This component shows another of its variants while scrolled");
      h += `<div class="fx-sub">Look</div>` + chips("stuck", x, ["bg"], "Fill") +
        (F.stCol(x.bg) ? row("Fill opacity", slider("stuck.o", x.o ?? 100, 0, 100, 5, PCT)) : "") +
        row("Blur behind", slider("stuck.blur", x.blur ?? 0, 0, 40, 1, (v) => v + " px"), "Frosted glass: what scrolls under it is blurred") +
        row("Opacity", slider("stuck.op", x.op ?? 100, 0, 100, 5, PCT)) +
        row("Line below", dd("stuck.bd", x.bd || "", [["", "None"], ["var(--gs-border)", "Thin line", "the site's border colour"], ["#0000001f", "Thin dark line"], ["#ffffff33", "Thin light line"]])) +
        row("Shadow", dd("stuck.sh", x.sh || "", [["", "None"], ["soft", "Soft"], ["strong", "Strong"]])) +
        `<div class="fx-sub">Position</div>` +
        row("Move up / down", slider("stuck.y", x.y ?? 0, -120, 120, 1, (v) => v + " px")) +
        row("Move sideways", slider("stuck.x", x.x ?? 0, -120, 120, 1, (v) => v + " px")) +
        row("Size", slider("stuck.s", x.s ?? 100, 70, 130, 1, PCT)) +
        row("Space top / bottom", slider("stuck.pd", x.pd ?? Math.round(cs0 ? parseFloat(cs0.paddingTop) || 0 : 0), 0, 80, 1, (v) => v + " px"), "A slimmer header while scrolled") +
        `<p class="fx-hint">${/sticky|fixed/.test(pos) ? "" : "Best on a header set to Sticky or Fixed (Position), so it stays on top while the page moves. "}Try it in Preview: it changes as the visitor scrolls and goes back at the top.</p>`;
    } else if (m === "loop") {
      const l = draft.loop || {};
      if (d.loop && !l.type) h += dbox(d.loop, "", "", "Made by the design itself");
      h += row("Effect", dd("loop.type", l.type || "", effectOpts(F.LOOP), "Point at one to see it"));
      if (l.type) {
        const unit = { float: "px", pulse: "%", wiggle: "°" }[l.type];
        if (unit) h += row("Amount", slider("loop.amt", l.amt || { float: 8, pulse: 4, wiggle: 3 }[l.type], 1, { float: 40, pulse: 20, wiggle: 20 }[l.type], 1, (v) => v + unit));
        h += row("Every", slider("loop.dur", l.dur ?? (l.type === "spin" ? 8000 : 3000), 500, 20000, 250, SEC)) + chips("loop", l, null, l.type === "color" ? "Shifts to" : "And shifts to");
        if (l.type === "float" && draft.scroll && +draft.scroll.speed) h += `<p class="fx-hint">Float rests while Drift is on (both move it up and down).</p>`;
      }
    }
    return h;
  }
  function moreHtml(a) {
    const f = a.from || {}, base = F.from({ ...a, from: null });
    const tr = /translate3d\((-?[\d.]+)px,(-?[\d.]+)px/.exec(base.transform || ""), sc = /scale\(([\d.]+)\)/.exec(base.transform || ""), bl = /blur\(([\d.]+)px\)/.exec(base.filter || "");
    return `<div class="gmp-grid">${field("in.from.o", f.o, "Fade", "%", "opacity" in base ? Math.round(base.opacity * 100) : 100)}${field("in.from.x", f.x, "Move X", "px", tr ? +tr[1] : 0)}${field("in.from.y", f.y, "Move Y", "px", tr ? +tr[2] : 0)}
      ${field("in.from.s", f.s, "Size", "%", sc ? Math.round(sc[1] * 100) : 100)}${field("in.from.r", f.r, "Turn", "°", 0)}${field("in.from.b", f.b, "Blur", "px", bl ? +bl[1] : 0)}</div>
      <p class="fx-hint">How it looks before it moves in. It always ends exactly as you designed it.</p>${chips("in", a, ["bg", "fg"], "Starts in")}`;
  }
  // one Effect list per moment (2026-11-16: "every effect has two effects, that's creating more confusion" — any element
  // with words showed a second "Text" Effect under the first): the whole element, or its text piece by piece, in one list
  const txHere = (where) => { const t = isTx(draft.text) ? draft.text : null; return t && ((t.on === "scroll") === (where === "scroll")) ? t : null; };
  const mixOpts = (_, block) => [["", "None"], [null, "Whole element"], ...block, [null, "Text, piece by piece"], ...Object.entries(F.TEXT).map(([k, t]) => ["t:" + k, t.label, t.note || ""])];
  const moreBox = (inner) => `<div class="gmp-more${more ? " open" : ""}"><button type="button" data-act="more" aria-expanded="${more}"><span>More control</span>${CHEV}</button>${inner ? `<div class="gmp-morebody">${inner}</div>` : ""}</div>`;
  function textHtml(where, block) {
    const t = isTx(draft.text) ? draft.text : null, here = txHere(where);
    if (!here) return t && !block ? "" : "";            // (text moving in the other moment: that moment's list shows it)
    let h = block ? `<div class="fx-sub">Its text too<em>piece by piece</em></div>` + row("Text", dd("text.type." + where, t.type, effectOpts(F.TEXT))) : "";
    h += row("Pieces", dd("text.by", t.by || "", [["line", "Line by line"], ["", "Word by word"], ["letter", "Letter by letter"]]));
    if (where !== "scroll") h += row("Between", slider("text.gap", t.gap ?? (t.by === "letter" ? 30 : t.by === "line" ? 160 : 70), 0, 400, 5, (v) => v + " ms")) + row("Feel", dd("text.ease", t.ease || "", FEEL)) +
      `<div class="gmp-opts">${toggle("text.replay", t.replay, "Every time it comes into view")}</div>`;
    return h;
  }
  function pageHtml() {
    const I = window.Inspector, E = window.Editor, d = E && E.getDoc && E.getDoc(), list = [], sm = (I && I.siteMotion && I.siteMotion()) || {};
    if (I && I.edits && d) for (const [id, e] of Object.entries(I.edits)) { if (!e || !e.fx || F.empty(e.fx)) continue; const x = d.querySelector(".gse-" + CSS.escape(id)); if (x) list.push([id, x, e.fx]); }
    return `<div class="gmp-scene"><div class="gmp-sh"><b>Whole site</b><i>every page</i></div>
      ${row("Motion feel", dd("site.feel", sm.feel || "smooth", Object.entries(F.FEEL).map(([k, t]) => [k, t.label, t.note]), "Sets speed, distance and bounce for every effect that has no setting of its own"))}
      ${row("Page change", dd("site.pt", sm.pt || "", [["", "None"], ...Object.entries(F.PAGET).map(([k, t]) => [k, t.label, t.note || ""])], "How one page changes into the next (Chrome, Edge, Safari)"))}
      <div class="gmp-opts">${toggle("site.smooth", sm.smooth === true, "Smooth scrolling", "Mouse-wheel scrolling glides softly, like Framer sites (computers only)")}</div>
      <p class="fx-hint">Visitors who ask their device for less motion see none.</p></div>
      <div class="fx-sub">Moving on this page<em>${list.length}</em></div>
      <div class="gmp-list">${list.slice(0, 60).map(([id, x, fx]) => `<button type="button" data-goto="${esc(id)}"><b>${esc(nameOf(x))}</b><i>${esc(F.summary(fx))}</i></button>`).join("") || `<p class="gmp-none">Nothing moves yet. Pick an item on the page to give it motion.</p>`}</div>`;
  }
  // a quick look: the feel replays what appears on screen; a page change plays on the canvas
  function trySite(key, v) {
    const I = window.Inspector, d = window.Editor && Editor.getDoc(); if (!I || !d) return;
    if (key === "site.pt") { const fr = document.getElementById("site"); if (!fr || !v) return;
      const K = { fade: [[{ opacity: 1 }, { opacity: 0 }], [{ opacity: 0 }, { opacity: 1 }]], slide: [[{ opacity: 1, translate: "0 0" }, { opacity: 0, translate: "0 -24px" }], [{ opacity: 0, translate: "0 32px" }, { opacity: 1, translate: "0 0" }]],
        curtain: [[{ clipPath: "inset(0 0 0 0)" }, { clipPath: "inset(0 0 0 0)" }], [{ clipPath: "inset(100% 0 0 0)" }, { clipPath: "inset(0 0 0 0)" }]], zoom: [[{ opacity: 1, scale: 1 }, { opacity: 0, scale: 0.96 }], [{ opacity: 0, scale: 1.04 }, { opacity: 1, scale: 1 }]] }[v];
      const a = fr.animate(K[0], { duration: 350, easing: "cubic-bezier(.65,0,.35,1)" }); a.onfinish = () => fr.animate(K[1], { duration: 500, easing: "cubic-bezier(.22,1,.36,1)" }); return; }
    if (key === "site.feel") { const f = F.FEEL[v]; if (!f) return; let n = 0;
      for (const [id, e] of Object.entries(I.edits)) { if (n >= 8 || !e || !e.fx || !e.fx.in || !e.fx.in.type) continue; const x = d.querySelector(".gse-" + CSS.escape(id)); if (!x) continue; const r = x.getBoundingClientRect(); if (r.bottom < 0 || r.top > d.defaultView.innerHeight) continue;
        const a = { ...e.fx.in }; if (a.dur == null) a.dur = 700 * f.d; if (!a.ease && a.type !== "pop") a.ease = f.e; if (a.str == null) a.str = 100 * f.k;
        x.animate([Object.fromEntries(Object.entries(F.from(a)).map(([k, vv]) => [k.replace(/-([a-z])/g, (m, c) => c.toUpperCase()), vv])), {}], { duration: +a.dur, easing: (F.EASE[a.ease] || F.EASE.smooth)[1], delay: n * 90, fill: "backwards" }); n++; } }
  }


  // ---------- reading and writing the draft ----------
  const num = (v) => { const n = parseFloat(v); return isNaN(n) ? "" : Math.round(n * 100) / 100; };
  function setPath(path, v) {
    const ks = path.split("."); let o = draft;
    for (let i = 0; i < ks.length - 1; i++) { if (!o[ks[i]] || typeof o[ks[i]] !== "object") o[ks[i]] = {}; o = o[ks[i]]; }
    const last = ks[ks.length - 1];
    if (v === "" || v == null || v === false) delete o[last]; else o[last] = v;
    // tidy empty parents
    for (let i = ks.length - 2; i >= 0; i--) { let p = draft; for (let j = 0; j < i; j++) p = p[ks[j]]; if (p[ks[i]] && typeof p[ks[i]] === "object" && !Object.keys(p[ks[i]]).length) delete p[ks[i]]; else break; }
    if (ks[0] === "hover" && last !== "off" && draft.hover && draft.hover.off) { delete draft.hover.off; delete draft.hover.base; }
  }
  const getPath = (path) => path.split(".").reduce((o, k) => (o && typeof o === "object" ? o[k] : undefined), draft);
  // the one save: inspector setFx (motion-only sheet + debounced save)
  function commit(m, play) {
    if (!api) return;
    const out = F.empty(draft) ? null : clone(draft);
    api.set(out);
    drawMoment(m || open); refreshSection();
    if (play) setTimeout(() => F.play(el, draft, m || open), 20);
    if ((m || open) === "stuck") stuckLook(1600);
  }
  // the section keeps its Draggable row (interact.js) when it redraws itself (QA 2026-11-16: it vanished after a motion change)
  const refreshSection = () => { const host = document.getElementById("pFx"); if (host && el && api) { host.innerHTML = section(el, draft); wireSection(host); } };

  // a choice from a list, applied to a copy (for hover-to-try) or to the draft (pick)
  // the scrolled look shown on the canvas for a moment: a temporary style (gs-ed-…, never saved), no class on the page itself
  function stuckLook(ms) {
    if (!el || !draft.stuck) return; const d = el.ownerDocument, id = api && api.idOf ? api.idOf(el) : el.getAttribute("data-gs-id"); if (!id) return;
    let st = d.getElementById("gs-ed-stuckpv"); if (!st) { st = d.createElement("style"); st.id = "gs-ed-stuckpv"; d.head.appendChild(st); }
    st.textContent = F.css({ [id]: { fx: { stuck: draft.stuck } } }).split("\n").filter((l) => l.includes(".gs-scd")).map((l) => l.replace(".gs-scd", "")).join("\n");
    clearTimeout(stuckLook.t); stuckLook.t = setTimeout(() => { const x = d.getElementById("gs-ed-stuckpv"); if (x) x.remove(); }, ms);
  }
  function apply(o, key, v) {
    const keepCol = (x) => Object.fromEntries(F.COLS.map(([k]) => [k, x && F.col(x[k])]).filter(([, c]) => c));
    if (key === "in.any" || key === "scroll.any") { const w = key.split(".")[0], t = o.text, here = t && ((t.on === "scroll") === (w === "scroll"));
      if (String(v).startsWith("t:")) { apply(o, w === "in" ? "in.type" : "scroll.fx", ""); apply(o, "text.type." + w, v.slice(2)); }
      else { const hadBlock = w === "in" ? !!(o.in && o.in.type) : !!scrollKey(o.scroll);   // both set (valid, old data): changing the block keeps the text
        if (here && !hadBlock) delete o.text; apply(o, w === "in" ? "in.type" : "scroll.fx", v); }
      return o; }
    if (key === "in.type") { if (!v) delete o.in; else { const was = o.in || {}; o.in = { ...was, type: v }; if (was.type && was.type !== v) delete o.in.from; } }   // a new effect drops the exact start look made for the old one (an import's Framer start: 2026-12-01)
    else if (key === "hover.preset") { if (!v) delete o.hover; else if (v !== "custom") { const p = F.HOVER[v]; o.hover = { on: 1, preset: v, ...(p.y != null ? { y: p.y } : {}), ...(p.s != null ? { s: p.s } : {}), ...(p.o != null ? { o: p.o } : {}), ...(p.sh ? { sh: p.sh } : {}), ...keepCol(o.hover && !o.hover.off ? o.hover : null) }; } }
    else if (key === "press.k") { if (!v) delete o.press; else if (v !== "custom") o.press = { on: 1, s: PRESS[v].s, ...keepCol(o.press) }; }
    else if (key === "loop.type") { if (!v) delete o.loop; else o.loop = { type: v, ...keepCol(o.loop), ...(o.loop && o.loop.dur ? { dur: o.loop.dur } : {}) }; }
    else if (key.startsWith("text.type.")) { const scroll = key.endsWith("scroll"), t = o.text, here = t && ((t.on === "scroll") === scroll);
      if (!v) { if (here) delete o.text; } else { o.text = { ...(t || {}), type: v }; if (scroll) o.text.on = "scroll"; else delete o.text.on; } }
    else if (key === "scroll.fx") { const old = o.scroll || {}, keep = Object.fromEntries(F.COLS.map(([c]) => [c, F.col(old[c])]).filter(([, c]) => c)), p = SCROLLFX[v];
      if (!v) { if (Object.keys(keep).length) o.scroll = keep; else delete o.scroll; }
      else { const n = { ...keep, fx: v };
        if (v === "parallax") n.speed = +old.speed || 30;
        if (v === "fadein") n.o = 0; if (v === "growin") n.s = 80; if (v === "turnin") n.r = -12;
        if (p.path) { n.path = clone(p.path); n.rg = clone(p.rg); }
        if (v === "path") { n.path = F.pathOn(old.path) ? clone(old.path) : { a: { y: 80, o: 0 }, m: {}, z: { y: -80 } }; n.rg = clone(old.rg || { s: "enter", e: "leave" }); }
        o.scroll = n; } }
    else if (key === "pstep") { /* handled in pick */ }
    else if (key === "mouse.type") { if (!v) delete o.mouse; else o.mouse = { ...(o.mouse || {}), type: v }; }
    else if (key === "scene.type") { if (!v) delete o.scene; else o.scene = { ...(o.scene || {}), type: v }; }
    else if (key === "scene.len") { o.scene = { ...(o.scene || {}), len: +v }; }
    else if (key === "phone") { delete o.nophone; delete o.phone; if (v === "off") o.nophone = 1; if (v === "soft") o.phone = "soft"; }
    else if (key === "in.stagger") { o.in = o.in || {}; if (v) o.in.stagger = 1; else { delete o.in.stagger; delete o.in.order; } }
    else { const save = draft; draft = o; setPath(key, v === "" ? "" : v); draft = save; }
    return o;
  }
  const momOf = (key) => key === "phone" ? open : key.startsWith("text.") ? (key.endsWith("scroll") ? "scroll" : (isTx(draft.text) && draft.text.on === "scroll" ? "scroll" : "in")) : key.startsWith("tr.") ? "hover" : key.split(".")[0];
  const NEEDS_DESIGN_OFF = (key, v) => key === "in.type" && v;
  function pick(key, v) {
    shut();
    if (key === "addmom") { stopAll(); open = v; more = false; draw(); const n = box.querySelector(`.gmp-m[data-m="${v}"]`); if (n) { n.scrollIntoView({ block: "nearest" }); const f = n.querySelector("[data-dd]"); if (f) f.focus({ preventScroll: true }); } return; }
    if (key === "drag") { if (window.GSInt && GSInt.setDrag) GSInt.setDrag(el, v === "off" ? null : v === "back" ? "back" : ""); open = "drag"; drawMoment("drag"); refreshSection(); return; }
    if (key === "pstep") { pstep = v; drawMoment("scroll"); const sc = draft.scroll; if (sc) F.scrub(el, sc, { a: 0, m: 0.5, z: 1 }[v]); return; }
    if (key === "site.feel" || key === "site.pt") {
      const I = window.Inspector, sm = { ...((I && I.siteMotion()) || {}) }, k = key.slice(5);
      if (!v || (k === "feel" && v === "smooth")) delete sm[k]; else sm[k] = v;
      if (I) I.siteMotion(sm); draw(); if (v) trySite(key, v); return;
    }
    if (key === "scene.type" || key === "scene.len") {
      apply(draft, key, v);
      if (draft.scene) { const it = sceneItems(el, draft.scene.type); if (!it || !api.idOf) { delete draft.scene; } else { draft.scene.items = api.idOf(it); if (!draft.scene.len && !F.SCENES[draft.scene.type].noPin) draft.scene.len = 2; } }
      api.set(F.empty(draft) ? null : clone(draft)); draw(); refreshSection(); if (draft.scene) setTimeout(() => playScene(el, draft.scene), 20); return;
    }
    const d = dz(), key0 = key; if (key === "in.any") key = String(v).startsWith("t:") ? "in.text" : "in.type";
    if (NEEDS_DESIGN_OFF(key, v) && d.in && !d.off && d.canOff && api.designAppear) api.designAppear(false);
    if (key === "in.type" && !v && d.in && !d.off && d.canOff && api.designAppear) api.designAppear(false);
    apply(draft, key0, v); key = key0;
    const m = momOf(key); if (MOM.some(([k]) => k === m)) open = m;
    if (key === "phone") { api.set(F.empty(draft) ? null : clone(draft)); refreshSection(); draw(); return; }
    commit(m, !!v);
  }

  // ---------- events ----------
  function onClick(e) {
    const t = e.target;
    const mh = t.closest("[data-mom]"); if (mh) { const m = mh.dataset.mom; stopAll(); open = open === m ? "" : m; more = false; draw(); return; }
    const b = t.closest("[data-dd]"); if (b) { if (menu && menu.btn === b) shut(); else openMenu(b); return; }
    const g = t.closest("[data-goto]"); if (g) { const d = window.Editor && Editor.getDoc(), x = d && d.querySelector(".gse-" + CSS.escape(g.dataset.goto)); if (x && Editor.select) Editor.select(x); return; }
    const cx = t.closest("[data-colx]"); if (cx) { e.preventDefault(); setPath(cx.dataset.colx, ""); commit(momOf(cx.dataset.colx)); return; }
    const ds = t.closest("[data-design]"); if (ds) { design(ds.dataset.design); return; }
    const act = t.closest("[data-act]"); if (!act) return;
    if (act.dataset.act === "more") { more = !more; drawMoment(open); }
    if (act.dataset.act === "copy" && !F.empty(draft)) { clip = clone(draft); delete clip.scene; try { sessionStorage.setItem("gs-motion-clip", JSON.stringify(clip)); } catch (e) {} draw(); act.textContent = "Copied"; }
    if (act.dataset.act === "paste" && clip) { const keep = draft.scene; draft = clone(clip); if (keep) draft.scene = keep;
      if (draft.hover && draft.hover.off) { stopAll(); try { const cs = el.ownerDocument.defaultView.getComputedStyle(el); draft.hover.base = { transform: cs.transform, translate: cs.translate, scale: cs.scale, rotate: cs.rotate }; } catch (x) { delete draft.hover.base; } }   // this element's own resting look, not the copied one's if (draft.in && draft.in.stagger && kidsOf(el) < 2) delete draft.in.stagger;
      if (isTx(draft.text) && !textable(el)) delete draft.text; api.set(F.empty(draft) ? null : clone(draft)); draw(); refreshSection(); playAll(); }
    if (act.dataset.act === "site") { const d = window.Editor && Editor.getDoc(); if (d && Editor.select) Editor.select(d.body); }
    if (act.dataset.act === "reset") { stopAll(); draft = {}; api.set(null); const d = dz(); if (d.in && d.off && api.designAppear) api.designAppear(true); draw(); refreshSection(); }
  }
  function design(a) {
    if (a === "off" || a === "on") { if (api.designAppear) api.designAppear(a === "on"); drawMoment("in"); return; }
    if (a === "hover-off") { stopAll(); let base = {}; try { const cs = el.ownerDocument.defaultView.getComputedStyle(el); base = { transform: cs.transform, translate: cs.translate, scale: cs.scale, rotate: cs.rotate }; } catch (x) {}
      draft.hover = { on: 1, off: 1, base }; commit("hover"); }
    if (a === "hover-on") { delete draft.hover; commit("hover"); }
  }
  // sliders: dragging changes only the draft and what's on screen; the release saves once
  function onInput(e) {
    const t = e.target;
    if (t.hasAttribute("data-scrub")) { const v = +t.value; t.nextElementSibling.textContent = v + "%"; cancelAnimationFrame(rafT); rafT = requestAnimationFrame(() => F.scrub(el, draft.scroll, v / 100)); return; }
    if (!t.dataset.k || t.type !== "range") return;
    dragging = true;
    const v = +t.value, out = t.nextElementSibling; setPath(t.dataset.k, v);
    if (out) { const k = t.dataset.k; out.textContent = /dur|delay/.test(k) ? SEC(v) : /gap/.test(k) ? v + " ms" : k === "scroll.speed" ? (v === 0 ? "Off" : v > 0 ? "Slower " + v : "Faster " + -v) : k === "scroll.r" ? v + "°" : /^stuck\.(blur|x|y|pd)$/.test(k) ? v + " px" : k === "loop.amt" ? v + ({ float: "px", pulse: "%", wiggle: "°" }[(draft.loop || {}).type] || "") : PCT(v); }
    if (t.dataset.k.startsWith("stuck.")) stuckLook(1600);   // live while dragging
    if (t.dataset.k === "in.str" && draft.in) { cancelAnimationFrame(rafT); rafT = requestAnimationFrame(() => F.hold(el, draft.in)); }
  }
  function onChange(e) {
    const t = e.target, k = t.dataset.k;
    if (t.hasAttribute("data-scrub")) return;
    if (t.dataset.col) { const v = F.col(t.value); if (!v) return; const path = t.dataset.col; setPath(path, v.toLowerCase());
      const m = path.split(".")[0];
      if (m === "hover") { draft.hover.on = 1; draft.hover.preset = draft.hover.preset || "custom"; }
      if (m === "press") { draft.press.on = 1; if (draft.press.s == null) draft.press.s = 100; }
      commit(m, true); return; }
    if (!k) return;
    if (k === "site.smooth") { const I = window.Inspector, sm = { ...((I && I.siteMotion()) || {}) }; if (t.checked) sm.smooth = true; else delete sm.smooth; if (I) I.siteMotion(sm); draw(); return; }
    if (t.type === "range") { dragging = false; stopAll(); if (k === "scroll.speed" && !+t.value) setPath(k, ""); commit(momOf(k), true); return; }
    if (t.type === "checkbox") { setPath(k, t.checked ? 1 : ""); commit(momOf(k), k.startsWith("in.") || k.startsWith("text.")); return; }
    setPath(k, num(t.value.trim())); tidy(k);
    if (k.startsWith("scroll.path.") && draft.scroll) { api.set(F.empty(draft) ? null : clone(draft)); drawMoment("scroll"); refreshSection(); F.scrub(el, draft.scroll, { a: 0, m: 0.5, z: 1 }[pstep]); return; }
    commit(momOf(k), true);
  }

  // what a typed number also means: a hover number makes it a custom hover; a path number makes it "My own path"
  function tidy(k) {
    if (k.startsWith("hover.") && draft.hover) { draft.hover.on = 1; draft.hover.preset = "custom"; }
    if (k.startsWith("scroll.path.") && draft.scroll) { draft.scroll.fx = "path"; if (!draft.scroll.path || !F.pathOn(draft.scroll.path)) delete draft.scroll.path; }
  }
  // ---------- the list (built on open, fixed on top of everything) ----------
  function openMenu(btn) {
    shut();
    const key = btn.dataset.dd, spec = OPTS[key]; if (!spec) return;
    const curV = key === "site.feel" ? ((window.Inspector && Inspector.siteMotion().feel) || "smooth") : key === "site.pt" ? ((window.Inspector && Inspector.siteMotion().pt) || "") : key === "scene.type" ? (F.sceneOn(draft.scene) ? draft.scene.type : "") : key === "scene.len" ? String((draft.scene || {}).len || 2) : key === "pstep" ? pstep : key === "drag" ? dragKey(el) : key === "in.any" ? (txHere("in") && !(draft.in || {}).type ? "t:" + txHere("in").type : (draft.in || {}).type || "") : key === "scroll.any" ? (txHere("scroll") && !scrollKey(draft.scroll) ? "t:" + txHere("scroll").type : scrollKey(draft.scroll)) : key === "scroll.fx" ? scrollKey(draft.scroll) : key === "scroll.rg.s" ? String(getPath(key) || "enter") : key === "scroll.rg.e" ? String(getPath(key) || "leave") : key === "in.stagger" ? (draft.in && draft.in.stagger ? "1" : "") : key === "phone" ? phoneKey() : key === "press.k" ? pressKey(draft.press) :
      key === "hover.preset" ? (draft.hover && draft.hover.on && !draft.hover.off ? draft.hover.preset || "custom" : "") :
      key.startsWith("text.type.") ? (isTx(draft.text) && ((draft.text.on === "scroll") === key.endsWith("scroll")) ? draft.text.type : "") : String(getPath(key) ?? "");
    const m = document.createElement("div"); m.className = "vdd-m gmp-menu"; m.setAttribute("role", "listbox");
    m.innerHTML = (spec.hint ? `<div class="gmp-mhint">${esc(spec.hint)}</div>` : "") + spec.opts.map(([v, l, note]) => v === null ? `<div class="gmp-mgrp">${esc(l)}</div>` : `<button type="button" role="option" data-v="${esc(v)}" class="${v === curV ? "on" : ""}" aria-selected="${v === curV}"><span class="fx-ddl">${esc(l)}${note ? `<i>${esc(note)}</i>` : ""}</span>${v === curV ? TICK : ""}</button>`).join("");
    document.body.appendChild(m);
    const r = btn.getBoundingClientRect(), mh = Math.min(m.scrollHeight, 340);
    m.style.left = r.left + "px"; m.style.width = Math.max(r.width, 180) + "px";
    m.style.top = (r.bottom + 4 + mh > innerHeight - 8 ? Math.max(8, r.top - 4 - mh) : r.bottom + 4) + "px";
    btn.setAttribute("aria-expanded", "true"); btn.closest(".vdd").classList.add("open");
    const tryable = /^(site\.|scene\.type|in\.type|in\.any|scroll\.any|hover\.preset|press\.k|loop\.type|text\.type\.|in\.ease|in\.order|in\.stagger|text\.by|text\.ease|tr\.ease|scroll\.fx|mouse\.type)/.test(key);
    m.addEventListener("mouseover", (e) => { const o = e.target.closest("[data-v]"); if (!o || !tryable || o === m._last) return; m._last = o;
      clearTimeout(tryT); tryT = setTimeout(() => { if (key.startsWith("site.")) { trySite(key, o.dataset.v); return; } const tmp = apply(clone(draft), key, o.dataset.v); if (key.startsWith("scene.")) { stopScene(); playScene(el, tmp.scene); } else F.play(el, tmp, momOf(key)); }, 60); });
    m.addEventListener("click", (e) => { const o = e.target.closest("[data-v]"); if (o) pick(key, o.dataset.v); });
    m.addEventListener("keydown", (e) => { const os = [...m.querySelectorAll("[data-v]")], i = os.indexOf(document.activeElement);
      if (e.key === "ArrowDown" || e.key === "ArrowUp") { e.preventDefault(); const n = os[(i + (e.key === "ArrowDown" ? 1 : os.length - 1)) % os.length] || os[0]; n.focus(); if (tryable) { const tmp = apply(clone(draft), key, n.dataset.v); F.play(el, tmp, momOf(key)); } }
      if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); shut(); btn.focus(); } });
    const outside = (e) => { if (!m.contains(e.target) && e.target !== btn && !btn.contains(e.target)) shut(); };
    document.addEventListener("pointerdown", outside, true);
    menu = { el: m, btn, outside };
    (m.querySelector(".on") || m.querySelector("[data-v]")).focus({ preventScroll: true });
  }
  function shut() {
    stopScene();
    if (!menu) return; const { el: m, btn, outside } = menu; menu = null; clearTimeout(tryT);
    document.removeEventListener("pointerdown", outside, true); m.remove();
    if (btn.isConnected) { btn.setAttribute("aria-expanded", "false"); btn.closest(".vdd").classList.remove("open"); }
  }
  function playAll() { if (!el || !api) return; if (F.sceneOn(draft.scene)) { playScene(el, draft.scene); return; } const order = ["in", "scroll", "hover", "press", "loop", "mouse"].filter((m) => on(draft, m)); const m = on(draft, open) ? open : order[0]; if (m) F.play(el, draft, m); }

  window.GSMotionPanel = {
    section, wire: (host) => wireSection(host), follow, close, isOpen: () => shown,
    _addOpts: () => ((OPTS.addmom || {}).opts || []).map((o) => o[0]),
  };
})();
