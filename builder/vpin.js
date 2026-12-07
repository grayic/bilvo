// Runs inside a page shown in the view-only viewer (view.js), which is sealed off like every preview: it talks to the
// viewer by postMessage only (2026-11-10: view-only links + comments).
//  - comment pins: drawn here, on the part of the page they were placed on, so they follow scrolling, layout and screen size
//  - "Comment" mode: the next click on the page picks a spot instead of following a link
//  - data-lock="1" (a view link, no sign-in): right-click, selecting, copying and dragging images are turned off
(function () {
  if (window.parent === window) return;
  const me = document.currentScript;
  const LOCK = me && me.getAttribute("data-lock") === "1";
  const send = (m) => parent.postMessage(Object.assign({ gsw: "site" }, m), "*");
  const ID = "gs-vpins";

  if (LOCK) {
    const st = document.createElement("style");
    st.textContent = "html,body,body *{-webkit-user-select:none!important;user-select:none!important;-webkit-touch-callout:none!important}img,video,svg,picture{-webkit-user-drag:none!important}";
    (document.head || document.documentElement).appendChild(st);
    const no = (e) => { if (!(e.target && e.target.closest && e.target.closest("input,textarea,[contenteditable]"))) e.preventDefault(); };
    ["contextmenu", "copy", "cut", "dragstart", "selectstart"].forEach((t) => document.addEventListener(t, no, true));
    document.addEventListener("keydown", (e) => {
      const k = (e.key || "").toLowerCase(), field = e.target && e.target.closest && e.target.closest("input,textarea,[contenteditable]");
      if ((e.metaKey || e.ctrlKey) && (["s", "u", "p"].includes(k) || (!field && ["c", "x", "a"].includes(k)))) e.preventDefault();   // the site's own forms still type and paste
    }, true);
  }

  // where on the page a spot is: the element (by data-gs-id, else its place among the body's children) + where inside it
  const skip = (n) => n.id === ID || n.tagName === "SCRIPT" || n.tagName === "STYLE";
  function pathOf(el) {
    const p = [];
    for (let n = el; n && n !== document.body; n = n.parentElement) {
      if (!n.parentElement) return "";
      p.unshift([...n.parentElement.children].filter((k) => !skip(k)).indexOf(n));
    }
    return p.join(".");
  }
  function byPath(p) {
    if (!p) return document.body;
    let el = document.body;
    for (const i of String(p).split(".")) { const kids = [...el.children].filter((k) => !skip(k)); el = kids[+i]; if (!el) return null; }
    return el;
  }
  function find(a) {
    if (a.gsid) { try { const x = document.querySelector('[data-gs-id="' + CSS.escape(a.gsid) + '"]'); if (x) return x; } catch (e) {} }
    return byPath(a.path);
  }

  let pins = [], placing = false, layer = null;
  function ensureLayer() {
    if (layer && layer.isConnected) return layer;
    layer = document.createElement("div"); layer.id = ID;
    layer.style.cssText = "position:absolute;left:0;top:0;width:0;height:0;z-index:2147483646;pointer-events:none";
    document.documentElement.appendChild(layer);
    const st = document.createElement("style"); st.textContent =
      "#" + ID + " .p{position:absolute;width:28px;height:28px;margin:-28px 0 0 0;border-radius:50% 50% 50% 4px;border:2px solid #fff;display:grid;place-items:center;" +
      "font:600 10px/1 system-ui,-apple-system,sans-serif;color:#fff;box-shadow:0 4px 14px rgba(0,0,0,.28);pointer-events:auto;cursor:pointer;transition:transform .12s}" +
      "#" + ID + " .p:hover,#" + ID + " .p.on{transform:scale(1.12)}#" + ID + " .p.done{opacity:.45}#" + ID + " .p.new{animation:gsvp .25s ease}" +
      "#" + ID + " .p.draft{font-size:15px;font-weight:500;box-shadow:0 0 0 4px rgba(30,59,255,.25),0 4px 14px rgba(0,0,0,.28);animation:gsvp .25s ease,gsvd 1.6s ease-in-out .3s infinite}" +
      "@keyframes gsvd{50%{box-shadow:0 0 0 8px rgba(30,59,255,.12),0 4px 14px rgba(0,0,0,.28)}}@keyframes gsvp{from{transform:scale(.4)}}html.gs-placing,html.gs-placing *{cursor:crosshair!important}";
    layer.appendChild(st);
    return layer;
  }
  function draw() {
    const L = ensureLayer();
    [...L.querySelectorAll(".p")].forEach((x) => x.remove());
    for (const p of pins) {
      const el = find(p.anchor); let x, y, fixed = false;
      if (el && el !== document.body) {
        const r = el.getBoundingClientRect(); if (!r.width && !r.height) continue;
        // on a part that stays put while the page scrolls (a fixed header, a chat button): the pin stays with it
        for (let n = el; n && n !== document.body; n = n.parentElement) if (getComputedStyle(n).position === "fixed") { fixed = true; break; }
        x = r.left + (fixed ? 0 : scrollX) + r.width * p.anchor.x; y = r.top + (fixed ? 0 : scrollY) + r.height * p.anchor.y;
      } else { x = document.documentElement.clientWidth * p.anchor.x; y = p.anchor.py || 0; }
      const d = document.createElement("div");
      d.className = "p" + (p.resolved ? " done" : "") + (p.active ? " on" : "") + (p.fresh ? " new" : "");
      d.style.cssText = (fixed ? "position:fixed;" : "") + "left:" + x + "px;top:" + y + "px;background:" + (/^#[0-9a-f]{6}$/i.test(p.color) ? p.color : "#2F6BFF");
      d.textContent = String(p.initials || "?").slice(0, 2); d.dataset.id = p.id;
      d.title = p.title || "";
      if (p.draft) { d.classList.add("draft"); d.onclick = (e) => { e.preventDefault(); e.stopPropagation(); }; }      // where the comment being written goes
      else d.onclick = (e) => { e.preventDefault(); e.stopPropagation(); const r = d.getBoundingClientRect(); send({ kind: "pin", id: p.id, x: r.right, y: r.top }); };
      L.appendChild(d);
    }
  }
  let t = null; const soon = () => { clearTimeout(t); t = setTimeout(draw, 60); };
  addEventListener("resize", soon); addEventListener("load", soon); setInterval(() => { if (pins.length) draw(); }, 1500);
  addEventListener("scroll", () => { if (layer && layer.querySelector('.p[style^="position:fixed"]')) soon(); }, { passive: true });

  // a click while placing: that spot, not the link or button under it
  const grab = (e) => {
    if (!placing || (e.target && e.target.closest && e.target.closest("#" + ID))) return;
    e.preventDefault(); e.stopPropagation(); e.stopImmediatePropagation();
    if (e.type !== "click") return;
    let el = document.elementFromPoint(e.clientX, e.clientY) || document.body;
    if (el === document.documentElement) el = document.body;
    const r = el.getBoundingClientRect();
    const a = { path: pathOf(el), gsid: (el.closest("[data-gs-id]") === el && el.getAttribute("data-gs-id")) || "",
      x: r.width ? (e.clientX - r.left) / r.width : 0.5, y: r.height ? (e.clientY - r.top) / r.height : 0.5, py: e.clientY + scrollY };
    if (el === document.body) a.x = e.clientX / document.documentElement.clientWidth;
    send({ kind: "place", anchor: a, x: e.clientX, y: e.clientY });
  };
  ["pointerdown", "mousedown", "click", "pointerup", "mouseup"].forEach((ty) => document.addEventListener(ty, grab, true));
  // (Esc in the page reaches the viewer once, through plink.js: never sent a second time from here)

  addEventListener("message", (e) => {
    if (e.source !== parent || !e.data || e.data.gsw !== "builder") return;
    const d = e.data;
    if (d.kind === "theme") {
      const dark = !!d.dark, track = dark ? "#0b0b0d" : "#f4f4f5", thumb = dark ? "rgba(255,255,255,.22)" : "rgba(0,0,0,.18)", hov = dark ? "rgba(255,255,255,.36)" : "rgba(0,0,0,.3)";
      let st = document.getElementById("gs-v-scroll"); if (!st) { st = document.createElement("style"); st.id = "gs-v-scroll"; (document.head || document.documentElement).appendChild(st); }
      st.textContent = "html{scrollbar-width:thin;scrollbar-color:" + thumb + " " + track + "}::-webkit-scrollbar{width:10px;height:10px}::-webkit-scrollbar-track{background:" + track + "}" +
        "::-webkit-scrollbar-thumb{background:" + thumb + ";border-radius:99px;border:3px solid " + track + ";background-clip:padding-box}::-webkit-scrollbar-thumb:hover{background:" + hov + "}::-webkit-scrollbar-corner{background:" + track + "}";
    }
    if (d.kind === "pins") { pins = Array.isArray(d.pins) ? d.pins : []; draw(); }
    if (d.kind === "placing") { placing = !!d.on; document.documentElement.classList.toggle("gs-placing", placing); }
    if (d.kind === "goto") {           // bring a note's spot into view
      const p = pins.find((x) => x.id === d.id); if (!p) return;
      const el = find(p.anchor);
      if (el && el !== document.body) el.scrollIntoView({ block: "center", behavior: "smooth" }); else scrollTo({ top: Math.max(0, (p.anchor.py || 0) - innerHeight / 2), behavior: "smooth" });
      setTimeout(() => { const pe = layer && [...layer.querySelectorAll(".p")].find((x) => x.dataset.id === p.id); if (pe) { const r = pe.getBoundingClientRect(); send({ kind: "pin", id: p.id, x: r.right, y: r.top, quiet: true }); } }, 450);
    }
  });
})();
