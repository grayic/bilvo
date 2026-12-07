// The "Motion+" area when a section is picked (2026-11-15: "I have no control over it. I want to change these colors
// or select these shapes"). Motion+ is the AI's movement layer (ws/motionplus): it shows in Preview and on the live site,
// never while editing. Here the customer picks a section's effect (the AI's pick, moving lights, tilt the product, none)
// and, for the lights, their colours, shape and strength. Saved in the site's Motion+ plan ("looks") through the Site
// settings channel (wsd /__settings ?mp= / {"mp": …}); the site's pages are never touched.
(function () {
  const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
  const E = () => window.Editor, I = () => window.Inspector;
  const say = (m) => { if (window.toast) toast(m); };
  const MU = window.MPUI = {};
  const P = () => window.P || "";
  let cache = { page: null, data: null, loading: false, at: 0 };

  const api = (q, body) => {
    if (body && window.GS && GS.otherTab) return Promise.resolve(new Response(JSON.stringify({ error: "other_tab" }), { status: 409 }));
    const opts = body ? { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) } : {};
    return fetch(`${P()}/w/${GS.ws.id}/api/${q}`, { credentials: "same-origin", ...opts, headers: { "X-GSW": "1", ...(window.siteHdr ? siteHdr() : {}), ...(opts.headers || {}) } });
  };
  // one site and page at a time (two sites can both have an index.html)
  const page = () => (E() && E().page) || "", key = () => ((window.GS && GS.site) || "") + "|" + page();
  function load(force) {
    const pg = key(); if (!page() || !(window.GS && GS.ws && GS.ws.id)) return;
    // the AI may change the plan meanwhile: looked again after a minute
    if (!force && cache.page === pg && (cache.loading || (cache.data !== null && Date.now() - cache.at < 60000))) return;
    cache = { page: pg, data: null, loading: true, at: Date.now() };
    api(`settings?mp=${encodeURIComponent(page())}`).then((r) => r && r.ok ? r.json() : null).catch(() => null).then((d) => {
      if (cache.page !== pg) return;
      cache.loading = false; cache.data = (d && d.mp) || false;
      const el = I() && I().el; if (el && MU.item(el)) I().show(el);
    });
  }
  MU.reset = () => { cache = { page: null, data: null, loading: false, at: 0 }; };

  // the plan's entry for this element: its selector must find exactly this element on the page
  // by the section's id first (it follows the section when sections move); else by the plan's selector, run on the page as
  // saved (without the builder's own helpers, which would shift "the 3rd div" counts)
  let clean = { doc: null, at: 0, root: null };
  const cleanRoot = (d) => {
    if (clean.doc === d && Date.now() - clean.at < 1500) return clean.root;
    const r = d.documentElement.cloneNode(true);
    r.querySelectorAll("#gs-ed-style, [id^='gs-ed-'], [data-gs-ed-clone], iframe.fx-scan").forEach((x) => x.remove());
    clean = { doc: d, at: Date.now(), root: r }; return r;
  };
  MU.item = (el) => {
    const d = cache.data; if (!d || cache.page !== key() || !el || !el.ownerDocument || el === el.ownerDocument.body) return null;
    const id = el.getAttribute("data-gs-id") || "";
    if (id) { const hit = d.items.find((it) => it.gid === id); if (hit) return hit; }
    const free = d.items.filter((it) => !it.gid || !el.ownerDocument.querySelector(`[data-gs-id="${CSS.escape(it.gid)}"]`));
    const tag = el.nodeName.toLowerCase(), cand = free.filter((it) => { const last = String(it.sel).split(">").pop().trim(); const lt = (/^[a-z][a-z0-9-]*/i.exec(last) || [""])[0].toLowerCase(); return !lt || lt === tag; });   // "section.hm-hero", "#hero", ".x"
    if (!cand.length) return null;
    const root = id ? cleanRoot(el.ownerDocument) : el.ownerDocument;      // an element without an id: the page as it is
    for (const it of cand) { let f; try { f = root.querySelectorAll(it.sel); } catch (e) { continue; }
      if (f.length === 1 && (id ? f[0].getAttribute("data-gs-id") === id : f[0] === el)) return it; }
    return null;
  };

  const FX = [["auto", "Automatic", "What the AI picked for this section"], ["lights", "Moving lights", "Soft coloured light drifting behind the words"], ["tilt", "Tilt the product", "The biggest picture leans back and settles as you scroll"], ["off", "None", "No Motion+ movement here"]];
  const FX_OTHER = [["auto", "On", "The movement the AI picked for this section"], ["off", "None", "No Motion+ movement here"]];
  const SHAPES = [["glows", "Round glows", "Three soft round lights"], ["beams", "Light beams", "Long soft streaks across the section"], ["halo", "One halo", "One big glow behind the words"]];
  const GLOW = [["soft", "Soft"], ["normal", "Normal"], ["strong", "Strong"]];
  const WHAT = { "hero-stage": "tilt", "hero-aurora": "lights", "hero-frame": "photo frame", "hero-cinema": "photo", "hero-window": "photo", "hero-depth": "depth" };
  const CHEV = '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" aria-hidden="true"><path d="M18 9C18 9 13.58 15 12 15C10.42 15 6 9 6 9" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/></svg>';
  const TICK = '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" aria-hidden="true"><path d="M5 14L8.5 17.5L19 6.5" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>';
  const drop = (key, cur, opts) => `<div class="vdd" data-mudd="${key}"><button type="button" class="vdd-b" aria-haspopup="listbox" aria-expanded="false"><span>${esc((opts.find((o) => o[0] === cur) || opts[0])[1])}</span>${CHEV}</button>
    <div class="vdd-m" role="listbox" hidden>${opts.map(([v, l, n]) => `<button type="button" role="option" data-v="${esc(v)}" class="${v === cur ? "on" : ""}" aria-selected="${v === cur}"><span class="fx-ddl">${esc(l)}${n ? `<i>${esc(n)}</i>` : ""}</span>${v === cur ? TICK : ""}</button>`).join("")}</div></div>`;
  const row = (label, ctl) => `<div class="pr"><span class="pl"><span>${label}</span></span><div class="pc">${ctl}</div></div>`;
  const hex = (c) => { const m = /rgba?\(([^)]*)\)/.exec(c || ""); if (!m) return /^#[0-9a-f]{6}$/i.test((c || "").trim()) ? c.trim().toLowerCase() : ""; const q = m[1].split(/[\s,\/]+/).filter(Boolean).map(Number); return "#" + q.slice(0, 3).map((x) => Math.max(0, Math.min(255, Math.round(x))).toString(16).padStart(2, "0")).join(""); };
  // the colours the lights use when none are picked: the site's brand and accent (as mp.css does)
  const defaults = (el) => {
    let b = "", a = "";
    try { const w = el.ownerDocument.defaultView, cs = w.getComputedStyle(el); const probe = (v) => { if (!v) return ""; const s = el.ownerDocument.createElement("i"); s.style.color = v; el.appendChild(s); const c = w.getComputedStyle(s).color; s.remove(); return hex(c); };
      b = probe(cs.getPropertyValue("--gs-brand").trim() || cs.getPropertyValue("--accent").trim()); a = probe(cs.getPropertyValue("--gs-accent").trim()); } catch (e) {}
    b = b || "#2f5bff"; return [b, a || b, b];
  };
  const lightsShow = (it, fx) => fx === "lights" || (it.hero && fx === "auto" && it.mp === "hero-aurora");

  MU.panel = (el) => {
    if (!el || !E() || E().mode !== "edit") return "";
    load();
    const it = MU.item(el); if (!it) return "";
    const lk = it.look || {}, fx = lk.fx || "auto", dc = defaults(el), cols = [0, 1, 2].map((i) => (lk.colors && lk.colors[i]) || "");
    const off = cache.data && !cache.data.on;
    // light settings only where the lights really show (2026-11-15: "too much text here")
    const showL = it.hero && lightsShow(it, fx);
    const fxOpts = it.hero ? FX.map((o) => o[0] === "auto" ? ["auto", "Automatic · " + (WHAT[it.mp] || "AI's pick"), o[2]] : o) : FX_OTHER;
    return `<section class="pg mu" data-mu><h4><span title="Movement the AI added. Shows in Preview and on your live site, not while editing.">Motion+</span></h4>
      ${off ? `<p class="fx-hint">Off for this site (Site settings → General)</p>` : ""}
      ${row("Effect", drop("fx", fx, fxOpts))}
      ${showL ? `
        ${row("Shape", drop("shape", lk.shape || "glows", SHAPES))}
        ${row("Strength", drop("glow", lk.glow || "normal", GLOW))}
        <div class="fx-el">Colours${cols.some(Boolean) ? ` <button type="button" class="lnk small" data-mu-cx>Use the site's colours</button>` : ""}</div>
        <div class="fx-colrow"><div class="fx-cols" style="--n:3">${["Light 1", "Light 2", "Light 3"].map((l, i) => { const v = cols[i];
          return `<span class="fx-sw${v ? " on" : ""}" title="${l}${v ? ": " + v : " (site colour)"}"><label><input type="color" data-mu-col="${i}" value="${esc(v || dc[i])}"><i style="background:${esc(v || dc[i])}"></i><span>${l}</span></label></span>`; }).join("")}</div></div>` : ""}
      <button type="button" class="btn sm ghost mu-pv" data-mu-pv>Preview</button>
    </section>`;
  };

  MU.wire = (bx, el) => {
    const box = bx.querySelector("[data-mu]"); if (!box) return;
    const it = MU.item(el); if (!it) return;
    const save = async (patch) => {
      const look = Object.assign({}, it.look || {}, patch);
      Object.keys(look).forEach((k) => (look[k] == null || look[k] === "") && delete look[k]);
      let r, d; try { r = await api("settings", { mp: { page: page(), sel: it.sel, gid: el.getAttribute("data-gs-id") || "", look } }); d = await r.json().catch(() => ({})); } catch (e) { r = null; }
      if (!r || !r.ok) { say((d && d.error === "ai_busy") ? "The AI is working on this site. Try again when it's done." : (d && d.error) || "That change couldn't be saved. Try again."); return; }
      it.look = d.look || {}; if (!it.gid && el.getAttribute("data-gs-id")) it.gid = el.getAttribute("data-gs-id");
      say("Saved. See it in Preview.");
      setTimeout(() => I().show(el.isConnected ? el : null), 20);
    };
    box.querySelectorAll("[data-mudd]").forEach((w) => {
      const bt = w.querySelector(".vdd-b"), m = w.querySelector(".vdd-m");
      const shut = () => { m.hidden = true; bt.setAttribute("aria-expanded", "false"); w.classList.remove("open"); document.removeEventListener("pointerdown", out, true); };
      const out = (e) => { if (!w.contains(e.target)) shut(); };
      bt.onclick = () => { if (!m.hidden) return shut(); m.hidden = false; bt.setAttribute("aria-expanded", "true"); w.classList.add("open"); document.addEventListener("pointerdown", out, true); const on = m.querySelector(".on") || m.firstElementChild; on && on.focus(); };
      m.onclick = (e) => { const o = e.target.closest("[data-v]"); if (!o) return; shut(); const k = w.dataset.mudd; save({ [k]: o.dataset.v }); };
      m.onkeydown = (e) => { const os = [...m.querySelectorAll("[data-v]")], i = os.indexOf(document.activeElement);
        if (e.key === "ArrowDown" || e.key === "ArrowUp") { e.preventDefault(); (os[(i + (e.key === "ArrowDown" ? 1 : os.length - 1)) % os.length] || os[0]).focus(); }
        if (e.key === "Escape") { e.preventDefault(); shut(); bt.focus(); } };
    });
    // a colour is saved when the picker lets go ("change"); dragging only paints the chip
    box.querySelectorAll("[data-mu-col]").forEach((inp) => {
      inp.oninput = () => { const ch = inp.parentElement.querySelector("i"); if (ch) ch.style.background = inp.value; };
      inp.onchange = () => { const v = hex(inp.value); if (!v) return; const cols = [0, 1, 2].map((i) => ((it.look || {}).colors || [])[i] || ""); cols[+inp.dataset.muCol] = v; save({ colors: cols }); };
    });
    const cx = box.querySelector("[data-mu-cx]"); if (cx) cx.onclick = () => save({ colors: null });
    const pv = box.querySelector("[data-mu-pv]"); if (pv) pv.onclick = () => { if (E().openPreview) E().openPreview(); else say("Open Preview to see it."); };
  };
})();
