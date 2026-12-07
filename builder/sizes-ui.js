// Size styles (2026-11-14: "I want to make all our wrapper container width: 1400px … if I ever want to change that
// 1400px to 1250px, I can just make change on a single value, it will change everywhere").
// A size is a named number (Page width 1400px, Side space 40 / 20px…) with its own value per device, kept in theme.css as
// --gs-sN (ws/gstheme.py). Sizes the design already had (--container, --gutter, --r-sm…) are listed too: theme-sizes.css
// points them at the size, so changing the size changes the design.
//  · Styles panel: the "Sizes" group (html / wire), saved with the panel's Save style button (payload / beforeSave)
//  · Inspector: every Width / Gap / Padding / Margin / Radius field gets a size icon, a picker and a linked look (decorate)
(() => {
  const S = window.SizesUI = {};
  // one open at a time in the whole Styles panel (2026-11-16: "When one tab is open, hide another tab automatically"):
  // opening a size closes the others and any open text style (S.onOpen, set by the Styles panel)
  const one = (k) => { open.clear(); open.add(k); try { S.onOpen && S.onOpen(); } catch (e) {} };
  S.closeAll = () => open.clear();
  const esc = (s) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
  const VAL = /^(0|-?\d{1,5}(\.\d{1,3})?(px|%|rem|em|vw|vh))$/;
  const FOR = [["width", "Widths"], ["space", "Spacing"], ["corner", "Corners"], ["text", "Text"], ["border", "Borders"], ["any", "Any number field"]];
  const KIND = (p) => /^(min-|max-)?(width|height)$/.test(p) ? "width" : /^(gap|row-gap|column-gap|padding(-\w+)?|margin(-\w+)?)$/.test(p) ? "space"
    : /^border(-(top|bottom)-(left|right))?-radius$/.test(p) ? "corner"
    // text and border sizes too (2026-11-16: "In text panel, allow to dynamic sizes. Same for borders too")
    : /^(font-size|line-height|letter-spacing)$/.test(p) ? "text" : /^border(-(top|right|bottom|left))?-width$/.test(p) ? "border" : "";
  const KIND_NAME = { width: "Widths", space: "Spacing", corner: "Corners", text: "Text", border: "Borders", any: "Any field" };
  const DEV_IC = { desktop: '<rect x="3" y="4" width="18" height="12" rx="2"/><path d="M8 20h8M12 16v4"/>', tablet: '<rect x="5" y="3" width="14" height="18" rx="2"/><path d="M11 18h2"/>', phone: '<rect x="7" y="3" width="10" height="18" rx="2"/><path d="M11 18h2"/>' };
  const IC = {
    gem: (fill) => `<svg viewBox="0 0 16 16" width="12" height="12" fill="${fill ? "currentColor" : "none"}" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"><rect x="4" y="4" width="8" height="8" rx="2" transform="rotate(45 8 8)"/></svg>`,
    width: '<svg viewBox="0 0 16 16" width="13" height="13" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"><path d="M2.5 8h11M2.5 5v6M13.5 5v6"/></svg>',
    space: '<svg viewBox="0 0 16 16" width="13" height="13" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"><path d="M3 3v10M13 3v10M6 8h4"/></svg>',
    corner: '<svg viewBox="0 0 16 16" width="13" height="13" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"><path d="M3 13V8.5A5.5 5.5 0 0 1 8.5 3H13"/></svg>',
    text: '<svg viewBox="0 0 16 16" width="13" height="13" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"><path d="M3 4h10M8 4v9"/></svg>',
    border: '<svg viewBox="0 0 16 16" width="13" height="13" fill="none" stroke="currentColor" stroke-width="1.5"><rect x="3" y="3" width="10" height="10" rx="1.5"/><rect x="5.5" y="5.5" width="5" height="5" rx=".5" stroke-width="1"/></svg>',
    any: '<svg viewBox="0 0 16 16" width="13" height="13" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"><path d="M5 3 3.5 13M11.5 3 10 13M2.5 6h11M2 10h11"/></svg>',
    chev: '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M18 9s-4.42 6-6 6-6-6-6-6"/></svg>',
    plus: '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"><path d="M12 5v14M19 12H5"/></svg>',
    search: '<svg viewBox="0 0 16 16" width="12" height="12" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"><circle cx="7" cy="7" r="4.5"/><path d="m13 13-2.6-2.6"/></svg>',
    unlink: '<svg viewBox="0 0 16 16" width="12" height="12" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"><path d="M6.5 9.5 9.5 6.5M7 4.5l1-1a2.8 2.8 0 0 1 4 4l-1 1M9 11.5l-1 1a2.8 2.8 0 0 1-4-4l1-1M2.5 2.5l11 11"/></svg>',
  };

  // ---------- state: the saved sizes, the panel's working copy, what Save must also do ----------
  let saved = null;           // [{key, name, v, for, tablet?, phone?, src?, uses}] from the server; null = not set up yet
  let work = null;            // {key: size} the Styles panel edits (in order)
  let freeze = {}, ops = [], dirty = false, open = new Set(), dev = null, asking = null, loadP = null;
  // whose sizes these are (2026-11-17: the Bilvo website "looks broken for a few seconds" when opened — the last site's
  // sizes were put on the new page until this site's were read: its 1100px Page width landed in the Bilvo Side space slot)
  let owner = null;
  const siteNow = () => (window.GS && GS.site) || "";
  const P0 = () => (typeof P !== "undefined" ? P : "");
  const hdr = () => ({ "X-GSW": "1", ...(window.siteHdr ? siteHdr() : {}) });
  const api = (name, opts) => fetch(`${P0()}/w/${GS.ws.id}/api/${name}`, { credentials: "same-origin", ...(opts || {}), headers: { ...hdr(), ...((opts || {}).headers || {}) } });
  const toMap = (list) => Object.fromEntries((list || []).map((x) => [x.key, { name: x.name, v: x.v, for: x.for || "any", ...(x.tablet ? { tablet: x.tablet } : {}), ...(x.phone ? { phone: x.phone } : {}), ...(x.src ? { src: x.src } : {}) }]));
  const at = (x, d) => !x ? "" : d === "phone" ? (x.phone || x.tablet || x.v) : d === "tablet" ? (x.tablet || x.v) : x.v;
  // a new size never takes a key that boxes still point at (a size removed some other way would pass its links on)
  const nextKey = (m) => { let i = 1; const used = new Set([...Object.keys(m || {}), ...(saved || []).map((x) => x.key)]);
    const linked = (k) => !!(window.Inspector && Inspector.sizeUses && Inspector.sizeUses(k));
    while (used.has("--gs-s" + i) || linked("--gs-s" + i)) i++; return "--gs-s" + i; };
  const doc = () => { try { return document.getElementById("site").contentDocument; } catch (e) { return null; } };
  const curDev = () => (window.Editor && Editor.dev) || "desktop";
  const bpOf = (d) => (window.Devices && Devices.bp(d)) || (d === "tablet" ? "@media (max-width: 1024px)" : "@media (max-width: 640px)");
  const usesOf = (k) => { const s = (saved || []).find((x) => x.key === k); return (s ? s.uses || 0 : 0) + (window.Inspector && Inspector.sizeUses ? Inspector.sizeUses(k) : 0); };

  // the sizes on the canvas at once: values per device + the design's own variables pointed at them (this is how the page
  // looks before theme-sizes.css is even loaded); removed design sizes keep their values. id gs-ed-… = never saved into a page
  function live() {
    const d = doc(); if (!d || !d.head) return;
    if (owner !== siteNow()) {                     // another site is open: forget the last one's sizes, read this one's first
      if (dirty) return;
      saved = null; work = null; freeze = {}; ops = []; asking = null; loadP = null; owner = siteNow();
      const old = d.getElementById("gs-ed-sizes"); if (old) old.remove();
      S.load(); return;
    }
    const m = work || toMap(saved); if (!m) return;
    linkSizes(d);                                  // before the live copy, which must stay last
    let st = d.getElementById("gs-ed-sizes"); if (!st) { st = d.createElement("style"); st.id = "gs-ed-sizes"; }
    if (st.parentNode !== d.head || st !== d.head.lastElementChild) d.head.appendChild(st);
    const root = [], tab = [], ph = [];
    Object.entries(m).forEach(([k, x]) => { root.push(`${k}: ${x.v};`); if (x.tablet) tab.push(`${k}: ${x.tablet};`); if (x.phone) ph.push(`${k}: ${x.phone};`); (x.src || []).forEach((s) => root.push(`${s}: var(${k});`)); });
    Object.entries(freeze).forEach(([s, x]) => { root.push(`${s}: ${x.v};`); if (x.tablet) tab.push(`${s}: ${x.tablet};`); if (x.phone) ph.push(`${s}: ${x.phone};`); });
    st.textContent = `:root { ${root.join(" ")} }\n${tab.length ? `${bpOf("tablet")} { :root { ${tab.join(" ")} } }\n` : ""}${ph.length ? `${bpOf("phone")} { :root { ${ph.join(" ")} } }` : ""}`;
  }
  // the open page loads theme-sizes.css like the saved pages (the server adds it to every page when sizes are set up; the
  // editor's next save of this page must not drop it): only once the site really has it
  function linkSizes(d) {
    const need = (saved || []).some((x) => (x.src || []).length) || Object.keys(freeze).length; if (!need) return;
    if (d.querySelector('link[href*="theme-sizes.css"]')) return;
    const th = [...d.querySelectorAll('link[rel="stylesheet"][href]')].find((l) => /(^|\/)theme\.css(\?|$)/.test(l.getAttribute("href"))); if (!th) return;
    const l = d.createElement("link"); l.rel = "stylesheet"; l.href = th.getAttribute("href").replace(/theme\.css(\?.*)?$/, "theme-sizes.css"); d.head.appendChild(l);
  }
  addEventListener("gsdevices", () => live());
  // the page reloads (a save, Undo, another page): the sizes are read again on next use, so an Undo of a size shows at once
  const hookSite = () => { const f = document.getElementById("site"); if (f && !f._szHook) { f._szHook = true; f.addEventListener("load", () => { if (!dirty) loadP = null; }); } };
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", hookSite); else hookSite();

  // ---------- loading (also from the inspector, before the Styles panel was ever opened) ----------
  S.setTheme = (theme) => { owner = siteNow(); saved = theme && Array.isArray(theme.sizes) ? theme.sizes : theme && theme.sizes === null ? null : saved; work = saved ? toMap(saved) : null; freeze = {}; ops = []; dirty = false; asking = null; live(); };
  S.load = (force) => {
    if (loadP && !force) return loadP;
    loadP = (async () => {
      const sid = siteNow();
      let t = await api("theme").then((r) => r.json()).catch(() => null);
      if (sid !== siteNow()) return saved;          // the site changed while reading: this answer is another site's
      if (t) owner = sid;
      if (t && t.sizes === null && t.roles && t.roles.length && !(window.Collab && Collab.readOnly)) {            // never set up: the design's sizes become sizes, once
        const r = await api("theme", { method: "POST", body: JSON.stringify({ sizes_adopt: true }), headers: { "Content-Type": "application/json" } }).catch(() => null);
        if (r && r.ok) t = await api("theme").then((x) => x.json()).catch(() => t);
      }
      if (t && Array.isArray(t.sizes)) { owner = sid; saved = t.sizes; if (!dirty) work = toMap(saved); live(); }
      S.ready = true; return saved;
    })();
    loadP.catch(() => { loadP = null; });
    return loadP;
  };
  // the Styles panel opens: sizes set up (once) and the panel's copy reset
  S.prepare = async (theme) => {
    if (theme && theme.sizes === null) { loadP = null; await S.load(true); theme.sizes = saved; }
    // reopened with changes not saved yet (2026-11-14: "it reset the name of other tokens"): they stay
    if (dirty && work) { if (Array.isArray(theme && theme.sizes)) saved = theme.sizes; live(); return theme; }
    S.setTheme(theme); return theme;
  };
  // the size picker reads the styles while it is open, so "Edit sizes in Styles" opens at once (one use, 8 s at most)
  let pre = null;
  S.prefetch = () => { pre = { t: Date.now(), p: api("theme").then((r) => r.ok ? r.json() : null).catch(() => null) }; };
  S.takeTheme = () => { const x = pre; pre = null; return x && x.go && Date.now() - x.t < 8000 ? x.p : null; };      // only for the picker's own button
  S.dirty = () => dirty;
  S.keys = () => Object.keys(work || {});        // the sizes in the panel, in today's order (G2 style-order.js)
  // the site's styles changed from outside (an AI through the connection, another tab): the saved sizes are read again and
  // the canvas shows them (2026-11-15: the Orvesta headline kept an old size in the open tab until a reload).
  // Never over my own unsaved size changes.
  S.refresh = async () => { if (dirty || !S.ready) return false; loadP = null; await S.load(true); live(); syncInsp(); return true; };
  S.reset = () => { work = saved ? toMap(saved) : null; freeze = {}; ops = []; dirty = false; asking = null; live(); };
  // base = what the panel started from: the site keeps changes someone else made meanwhile (gstheme.merge_sizes)
  S.payload = () => ({ sizes: work || {}, frozen: freeze, base: toMap(saved) || {} });
  S.beforeSave = () => { if (window.Inspector && Inspector.replaceSizeVar) ops.forEach(([k, to]) => Inspector.replaceSizeVar(k, to)); };
  S.saved = () => { saved = Object.entries(work || {}).map(([key, x]) => ({ key, ...x, uses: ((saved || []).find((s) => s.key === key) || {}).uses || 0 })); ops = []; freeze = {}; dirty = false; loadP = null; };
  // a change shows at once everywhere (2026-11-14: "it doesn't appear on the option panel automatically"): the
  // canvas (live), the right panel's linked chips (redrawn) and the Styles list (redraw)
  let insT = null, redrawFn = null;
  const syncInsp = () => { clearTimeout(insT); insT = setTimeout(() => {
    if (window.Inspector && Inspector.el && Inspector.show && document.querySelector("#insp .sz-chip, #insp .sz-tk") && !document.querySelector(".sz-pop")) Inspector.show(Inspector.el);
  }, 180); };
  const change = () => { dirty = true; live(); syncInsp(); if (window.Editor && Editor.styleSoon) Editor.styleSoon(900); };   // the Styles panel saves by itself (2026-11-16)
  const stylesOpen = () => { const dr = document.getElementById("drawer"), t = document.getElementById("drawerTitle"); return !!(dr && !dr.hidden && t && /Styles/.test(t.textContent) && document.querySelector("#drawerBody .sty")); };

  // ---------- Styles panel: the Sizes group ----------
  const SVG = (d, w = 14) => `<svg viewBox="0 0 24 24" width="${w}" height="${w}" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">${d}</svg>`;
  const IC2 = { eye: SVG('<path d="M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12Z"/><circle cx="12" cy="12" r="2.6"/>'),
    trash: SVG('<path d="M4.5 7h15M9.5 7V4.8h5V7M6.5 7l.8 12.2h9.4L17.5 7"/>'), back: SVG('<path d="M9 7 4.5 11.5 9 16M5 11.5h9a5 5 0 0 1 0 10h-2"/>', 13),
    arrow: SVG('<path d="M5 12h13M13 7l5 5-5 5"/>', 13) };
  const FOR_TIP = { width: "Use for widths (Width, Max width, Height)", space: "Use for spacing (Gap, Padding, Margin)", corner: "Use for corners (Radius)", text: "Use for text (Size, Line height, Letter spacing)", border: "Use for border widths", any: "Use in any size field" };
  // the guide: a picture of how linking works, not a paragraph (2026-11-14: "User needs guide, not text")
  // a tip, never mistaken for a size (QA 2026-11-18: testers took the picture for a "default Max width 1400" they couldn't
  // edit): marked Tip, a still picture (nothing in it reacts), hidden for good with ×
  const tipOff = () => { try { return localStorage.getItem("gsw_sz_tip") === "0"; } catch (e) { return false; } };
  const guide = () => tipOff() ? "" : `<div class="sz-guide" role="note" title="In the right panel, click the diamond in a Width, Gap, Padding or Radius field and pick a size">
      <span class="sz-g-tag">Tip</span><span class="sz-g-pic" aria-hidden="true"><span class="sz-g-f"><i>Width</i><b>1180</b>${IC.gem(false)}</span>${IC2.arrow}<span class="sz-g-c">${IC.gem(true)}<b>Page width</b></span></span>
      <button type="button" class="sz-g-x" data-sztipx title="Hide this tip" aria-label="Hide this tip">×</button></div>`;
  S.html = () => {
    if (!work) return "";
    const d = dev || curDev(), rows = Object.entries(work), linked = rows.some(([k]) => usesOf(k) > 0);
    const row = ([k, x]) => {
      const n = usesOf(k), on = open.has(k), kind = FOR.some((f) => f[0] === x.for) ? x.for : "any", devs = (x.tablet ? 1 : 0) + (x.phone ? 1 : 0);
      const head = `<div class="sz-h" data-szo="${k}" role="button" tabindex="${on ? -1 : 0}" title="${on ? "" : esc(x.name + " · " + at(x, d))}"><span class="sz-ic">${IC[kind]}</span>
        ${on ? `<input class="sz-name" data-szname="${k}" value="${esc(x.name)}" maxlength="30" aria-label="Size name" spellcheck="false">`
             : `<b class="sz-nm">${esc(x.name)}</b><span class="sz-v">${esc(at(x, d))}${devs ? `<span class="sz-dots" title="Different on ${x.tablet && x.phone ? "tablet and phone" : x.tablet ? "tablet" : "phone"}">${"<s></s>".repeat(devs)}</span>` : ""}</span>`}
        <span class="sz-chev">${IC.chev}</span></div>`;
      if (!on) return `<div class="sz" data-szrow="${k}">${head}</div>`;
      return `<div class="sz open" data-szrow="${k}">${head}<div class="sz-b">
          <div class="sz-line">${valField(k, x, d)}${d !== "desktop" && x[d] ? `<button type="button" class="sz-ib" data-szdd="${k}" title="Use the desktop value on ${d}">${IC2.back}</button>` : ""}
            <div class="sz-seg sz-devs">${["desktop", "tablet", "phone"].map((v) => `<button type="button" data-szdev="${v}" class="${d === v ? "on" : ""}${v !== "desktop" && x[v] ? " has" : ""}" title="${v === "desktop" ? "Desktop (every device)" : v === "tablet" ? "Tablet and phone" : "Phone only"}"><svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${DEV_IC[v]}</svg></button>`).join("")}</div></div>
          <div class="sz-line"><div class="sz-seg sz-for">${FOR.map(([v]) => `<button type="button" data-szforv="${k}" data-v="${v}" class="${kind === v ? "on" : ""}" title="${FOR_TIP[v]}" aria-label="${FOR_TIP[v]}">${IC[v]}</button>`).join("")}</div>
            <span class="sz-sp"></span>
            <button type="button" class="sz-ib sz-show" data-szshow="${k}" title="${n ? `Show the ${n} place${n === 1 ? "" : "s"} on this page` : "Not used yet"}"${n ? "" : " disabled"}>${IC2.eye}<b>${n}</b></button>
            <button type="button" class="sz-ib sz-del" data-szdel="${k}" title="Remove this size">${IC2.trash}</button></div>
          ${asking === k ? confirmBox(k, x, n) : ""}
        </div></div>`;
    };
    // saved order + folders (G2, style-order.js): only when the workspace supports it; else the list as today
    const SO = window.StyleOrder && StyleOrder.on() ? StyleOrder : null;
    const list = SO ? SO.list("sizes", Object.keys(work), (k) => work[k] ? row([k, work[k]]) : "", (k) => (work[k] || {}).name || "Size") : rows.map(row).join("");
    const addB = `<button class="sty-add" id="szAdd" type="button">${IC.plus}<span>Add size</span></button>`;
    return `<section class="sty-sec sty-sizes"><h5>Sizes${rows.length ? ` <small>${rows.length}</small>` : ""}</h5>
      ${rows.length ? `<div class="sz-list">${list}</div>` : ""}${linked ? "" : guide()}
      ${SO ? `<div class="so-adds">${addB}${SO.newBtn("sizes")}</div>` : addB}</section>`;
  };
  function valField(k, x, d) {
    const v = d === "desktop" ? x.v : x[d] || "", m = /^(-?[\d.]+)(px|%|rem|em|vw|vh)?$/.exec(v), u = m ? (m[2] || "px") : (/^(-?[\d.]+)(px|%|rem|em|vw|vh)$/.exec(at(x, d)) || [])[2] || "px";
    const ph = d === "desktop" ? "" : String(parseFloat(at(x, d)) || "");
    return `<label class="nf ts-in ts-u sz-val" title="${d === "desktop" ? "Value on every device" : d === "tablet" ? "Value on tablet and phone" : "Value on phone"}"><input inputmode="decimal" data-szv="${k}" value="${m ? m[1] : ""}" placeholder="${esc(ph)}" aria-label="Size value"><span class="ts-ub">${u}<select data-szu="${k}" aria-label="Unit">${["px", "%", "rem", "em", "vw", "vh"].map((x_) => `<option${x_ === u ? " selected" : ""}>${x_}</option>`).join("")}</select></span></label>`;
  }
  function confirmBox(k, x, n) {
    const others = Object.entries(work).filter(([o, y]) => o !== k && (y.for === x.for || y.for === "any" || x.for === "any"));
    return `<div class="sz-ask"><p>${n ? `Used in <b>${n}</b> place${n === 1 ? "" : "s"}. They keep <b>${esc(x.v)}</b>.` : `The design uses it. It keeps <b>${esc(x.v)}</b>.`}</p>
      <div class="sz-ask-b"><button type="button" class="btn sm light" data-szkeep="${k}">Remove</button>${others.length ? `<div class="vdd sz-swap" data-szswap="${k}"><button type="button" class="btn sm vdd-b">Swap to…</button></div>` : ""}<button type="button" class="btn sm" data-szno="${k}">Cancel</button></div></div>`;
  }
  // a small custom dropdown under a .vdd button (the Video card's look): items [[value, label, note]]
  function dropdown(host, items, cur, onPick) {
    const was = host.classList.contains("open");
    document.querySelectorAll(".vdd.open").forEach((x) => { x.classList.remove("open"); const m = x.querySelector(".vdd-m"); if (m) m.remove(); });
    if (was) return;
    host.classList.add("open");
    const m = document.createElement("div"); m.className = "vdd-m";
    m.innerHTML = items.map(([v, l, n]) => `<button type="button" data-v="${esc(v)}" class="${v === cur ? "on" : ""}"><span>${esc(l)}</span>${n ? `<i class="sz-note">${esc(n)}</i>` : v === cur ? IC.gem(true) : ""}</button>`).join("");
    host.appendChild(m);
    m.onclick = (e) => { const b = e.target.closest("button[data-v]"); if (!b) return; e.stopPropagation(); host.classList.remove("open"); m.remove(); onPick(b.dataset.v); };
    setTimeout(() => document.addEventListener("pointerdown", function off(e) { if (host.contains(e.target)) return; host.classList.remove("open"); m.remove(); document.removeEventListener("pointerdown", off, true); }, true), 0);
  }
  S.wire = (body, rerender) => {
    if (!work) return;
    const d = () => dev || curDev(), redraw = () => { const y = body.scrollTop; rerender(); body.scrollTop = y; };
    // right-click on a size (2026-11-16: "allow to Duplicate, Delete the style in one click"): the Styles panel's menu calls these
    S.dup = (k) => { const x = work[k]; if (!x) return; const nk = nextKey(work), c = JSON.parse(JSON.stringify(x)); delete c.src; delete c.uses;
      c.name = (x.name + " copy").slice(0, 30); work[nk] = c; one(nk);
      if (window.StyleOrder && StyleOrder.on() && StyleOrder.has("sizes")) StyleOrder.placeAfter("sizes", k, nk);      // right below its original (G2)
      change(); redraw(); };
    S.del = (k) => { if (!work[k]) return; if (usesOf(k) || (work[k].src || []).length) { one(k); asking = k; redraw(); return; } remove(k, null); redraw(); };   // in use: asks where its places go, like the bin button
    S.nameOf = (k) => (work[k] || {}).name || "Size";
    S.drop = (k) => remove(k, null);             // a folder deleted with its sizes (G2): each keeps its places' numbers, no question each
    const add = body.querySelector("#szAdd");
    if (add) add.onclick = () => {
      const k = nextKey(work), n = Object.keys(work).length + 1;
      work[k] = { name: "Size " + n, v: "24px", for: "any" }; one(k); change(); redraw();
      const f = body.querySelector(`[data-szname="${k}"]`); if (f) { f.focus(); f.select(); }
    };
    redrawFn = redraw;
    { const tx = body.querySelector("[data-sztipx]"); if (tx) tx.onclick = () => { try { localStorage.setItem("gsw_sz_tip", "0"); } catch (e) {} const g = tx.closest(".sz-guide"); if (g) g.remove(); }; }
    body.querySelectorAll("[data-szo]").forEach((b) => { b.onclick = (e) => { if (e.target.closest("input")) return; const k = b.dataset.szo; open.has(k) ? open.delete(k) : one(k); if (asking === k) asking = null; redraw(); };
      b.onkeydown = (e) => { if ((e.key === "Enter" || e.key === " ") && !e.target.closest("input")) { e.preventDefault(); b.click(); } }; });
    body.querySelectorAll("[data-szrow]").forEach((r) => { r.onmouseenter = () => S.highlight(r.dataset.szrow); r.onmouseleave = () => S.highlight(null); });
    body.querySelectorAll("[data-szdev]").forEach((b) => b.onclick = () => { dev = b.dataset.szdev === curDev() ? null : b.dataset.szdev; redraw(); });
    body.querySelectorAll("[data-szname]").forEach((f) => { f.oninput = () => { const x = work[f.dataset.szname]; if (x) { x.name = f.value.slice(0, 30) || "Size"; dirty = true; syncInsp(); } };
      f.onchange = () => { change(); redraw(); }; f.onkeydown = (e) => { if (e.key === "Enter") f.blur(); }; });
    const setVal = (k, num, unit) => {
      const x = work[k]; if (!x) return; const dv = d(), raw = String(num).trim();
      const v = raw === "" ? "" : (parseFloat(raw) === 0 ? "0" : Math.round(parseFloat(raw) * 1000) / 1000 + unit);
      if (raw !== "" && (isNaN(parseFloat(raw)) || !VAL.test(v))) return;
      if (dv === "desktop") { if (v) x.v = v; } else if (v && v !== at(x, dv === "phone" ? "tablet" : "desktop")) x[dv] = v; else delete x[dv];
      change();
    };
    body.querySelectorAll("input[data-szv]").forEach((inp) => {
      const k = inp.dataset.szv, unit = () => { const s = inp.closest(".nf").querySelector("[data-szu]"); return s ? s.value : "px"; };
      inp.oninput = () => setVal(k, inp.value, unit());
      inp.onchange = () => { setVal(k, inp.value, unit()); redraw(); };
      inp.onkeydown = (e) => { if (e.key === "Enter") return inp.blur(); if (e.key !== "ArrowUp" && e.key !== "ArrowDown") return; e.preventDefault();
        const st = (e.shiftKey ? 10 : 1) * (unit() === "px" || unit() === "%" ? 1 : 0.1), v0 = parseFloat(inp.value || inp.placeholder) || 0;
        inp.value = Math.round((v0 + (e.key === "ArrowUp" ? st : -st)) * 100) / 100; setVal(k, inp.value, unit()); };
    });
    body.querySelectorAll("select[data-szu]").forEach((s) => s.onchange = () => { const inp = s.closest(".nf").querySelector("input"); setVal(s.dataset.szu, inp.value || inp.placeholder, s.value); redraw(); });
    body.querySelectorAll("[data-szdd]").forEach((b) => b.onclick = () => { const x = work[b.dataset.szdd]; if (x) delete x[d()]; change(); redraw(); });
    body.querySelectorAll("[data-szforv]").forEach((b) => b.onclick = () => { const x = work[b.dataset.szforv]; if (x) { x.for = b.dataset.v; change(); redraw(); } });
    body.querySelectorAll("[data-szshow]").forEach((b) => b.onclick = () => S.highlight(b.dataset.szshow, true));
    body.querySelectorAll("[data-szdel]").forEach((b) => b.onclick = () => { const k = b.dataset.szdel;
      if (usesOf(k) || (work[k].src || []).length) { asking = k; redraw(); return; }
      remove(k, null); redraw(); });
    body.querySelectorAll("[data-szno]").forEach((b) => b.onclick = () => { asking = null; redraw(); });
    body.querySelectorAll("[data-szkeep]").forEach((b) => b.onclick = () => { remove(b.dataset.szkeep, null); redraw(); });
    body.querySelectorAll("[data-szswap]").forEach((h) => h.querySelector(".vdd-b").onclick = (e) => { e.preventDefault(); const k = h.dataset.szswap, x = work[k];
      dropdown(h, Object.entries(work).filter(([o, y]) => o !== k && (y.for === x.for || y.for === "any" || x.for === "any")).map(([o, y]) => [o, y.name, at(y, "desktop")]), "", (to) => { remove(k, to); redraw(); }); });
  };
  // remove a size: its places keep their numbers (to = null) or move to another size (to = its key); applied on Save
  function remove(k, to) {
    const x = work[k]; if (!x) return;
    const vals = { v: x.v, ...(x.tablet ? { tablet: x.tablet } : {}), ...(x.phone ? { phone: x.phone } : {}) };
    (x.src || []).forEach((s) => { if (to && work[to]) work[to].src = [...new Set([...(work[to].src || []), s])]; else freeze[s] = vals; });
    if (saved && saved.some((y) => y.key === k)) ops.push([k, to || vals]);
    delete work[k]; open.delete(k); asking = null; change();
  }

  // ---------- canvas: light up every box a size reaches ----------
  S.highlight = (k, scroll) => {
    const d = doc(); if (!d || !d.body) return;
    let lay = d.getElementById("gs-ed-szhl");
    if (!k) { if (lay) lay.remove(); return; }
    const x = (work || {})[k] || (saved || []).find((y) => y.key === k); if (!x) return;
    const names = [k, ...(x.src || [])], rx = new RegExp(`var\\(\\s*(${names.map((n) => n.replace(/[-]/g, "\\-")).join("|")})\\s*[,)]`);
    const sels = new Set(), walk = (rules) => { for (const r of rules) {
      if (r.cssRules && !r.selectorText) { try { walk(r.cssRules); } catch (e) {} continue; }
      if (r.selectorText && r.style && rx.test(r.style.cssText) && !/^:root$|^html$/.test(r.selectorText.trim())) sels.add(r.selectorText);
    } };
    for (const sh of d.styleSheets) { if (sh.ownerNode && /^gs-ed-szhl$/.test(sh.ownerNode.id || "")) continue; try { walk(sh.cssRules); } catch (e) {} }
    const els = new Set(); sels.forEach((s) => { try { d.querySelectorAll(s.replace(/::?(before|after|placeholder|marker|selection)\b/g, "")).forEach((e) => els.add(e)); } catch (e) {} });
    d.querySelectorAll("[style]").forEach((e) => { if (rx.test(e.getAttribute("style"))) els.add(e); });
    if (lay) lay.remove();
    lay = d.createElement("div"); lay.id = "gs-ed-szhl"; lay.setAttribute("aria-hidden", "true");
    lay.style.cssText = "position:absolute;left:0;top:0;width:0;height:0;z-index:2147483646;pointer-events:none";
    const sx = d.defaultView.scrollX, sy = d.defaultView.scrollY; let first = null;
    [...els].filter((e) => e.offsetParent !== null || e.tagName === "BODY").slice(0, 200).forEach((e) => {
      const r = e.getBoundingClientRect(); if (r.width < 2 || r.height < 2) return;
      if (!first || r.top + sy < first) first = r.top + sy;
      const b = d.createElement("div");
      b.style.cssText = `position:absolute;left:${r.left + sx}px;top:${r.top + sy}px;width:${r.width}px;height:${r.height}px;outline:1.5px solid #1e3bff;outline-offset:-1px;background:rgba(30,59,255,.06);border-radius:3px`;
      b.innerHTML = `<span style="position:absolute;left:4px;top:-9px;font:500 10px/1.5 system-ui,sans-serif;background:#1e3bff;color:#fff;padding:0 5px;border-radius:4px;white-space:nowrap">${esc(x.name)} · ${esc(at(x, curDev()))}</span>`;
      lay.appendChild(b);
    });
    d.body.appendChild(lay);
    if (scroll && first != null) d.defaultView.scrollTo({ top: Math.max(0, first - 80), behavior: "smooth" });
    if (scroll) setTimeout(() => { if (lay.isConnected) lay.remove(); }, 2600);
  };

  // ---------- inspector: the size icon, the picker and the linked look ----------
  // api: { ownUp(prop) → [value, from], dev, el, keepDevices(prop, vals) }
  // one side of a box whose spacing is saved as one value ("150px var(--gs-s2)"): that side's part, so a side linked to a
  // size shows its chip from the start, not only after another side is changed (2026-11-19: "When I change one value,
  // other goes like this" — Right / Left were already linked to Side space; the panel only showed it once the sides split)
  const SIDE = /^(padding|margin)-(top|right|bottom|left)$|^border-(top-left|top-right|bottom-right|bottom-left)-radius$/;
  function sideOf(a, prop) {
    const m = SIDE.exec(prop); if (!m) return undefined;
    const sh = m[1] || "border-radius", i = m[1] ? ["top", "right", "bottom", "left"].indexOf(m[2]) : ["top-left", "top-right", "bottom-right", "bottom-left"].indexOf(m[3]);
    const v = a.ownUp(sh)[0]; if (v == null || v === "") return undefined;
    const t = []; let dep = 0, cur = "";
    for (const ch of String(v).split("/")[0].trim()) { if (ch === "(") dep++; else if (ch === ")") dep--; if (/\s/.test(ch) && !dep) { if (cur) t.push(cur); cur = ""; } else cur += ch; }
    if (cur) t.push(cur); if (!t.length) return undefined;
    return [t[0], t[1] ?? t[0], t[2] ?? t[0], t[3] ?? t[1] ?? t[0]][i];
  }
  S.decorate = (box, a) => {
    const ro = !!(window.Collab && Collab.readOnly);          // View only: the linked look, nothing to click
    if (!loadP) { const before = JSON.stringify(saved); S.load().then(() => { if (JSON.stringify(saved) !== before && window.Inspector && Inspector.el && Inspector.show && saved && saved.length) Inspector.show(Inspector.el); }); }
    box.querySelectorAll("input[data-p]").forEach((inp) => {
      const prop = inp.dataset.p, kind = KIND(prop), nf = inp.closest(".nf");
      if (!kind || !nf || nf.querySelector(".sz-tk, .sz-chip")) return;
      const own = String(a.ownUp(prop)[0] ?? sideOf(a, prop) ?? "").trim(), m = /^var\((--gs-s\d{1,3})\)$/.exec(own);
      const x = m && ((work && work[m[1]]) || (saved || []).find((y) => y.key === m[1]));
      if (m) {
        const v = x ? at(x, a.dev) : "";
        inp.value = v ? String(parseFloat(v)) + (/px$/.test(v) ? "" : v.replace(/^[-\d.]+/, "")) : inp.value;     // scrubbing starts from the real number
        nf.classList.add("sz-on");
        const lab = nf.closest(".pr") && nf.closest(".pr").querySelector(".pl"); if (lab) lab.classList.add("sz-lab");
        nf.insertAdjacentHTML("beforeend", `<button type="button" class="sz-chip" title="${esc(x ? `Linked to the size “${x.name}”. Click to change or unlink.` : "Linked to a size that was removed. Click to unlink.")}">${IC.gem(true)}<span>${esc(x ? x.name : "Removed size")}</span><i>${esc(v)}</i></button><button type="button" class="sz-x" title="Unlink${v ? ` (keeps ${esc(v)})` : ""}" aria-label="Unlink size">×</button>`);
        if (ro) { nf.querySelector(".sz-x").remove(); nf.querySelector(".sz-chip").disabled = true; return; }
        nf.querySelector(".sz-chip").onclick = (e) => { e.preventDefault(); e.stopPropagation(); picker(nf, inp, prop, kind, m[1], a); };
        nf.querySelector(".sz-x").onclick = (e) => { e.preventDefault(); e.stopPropagation(); unlink(inp, prop, x, a); };
      } else {
        if (ro) return;
        nf.insertAdjacentHTML("beforeend", `<button type="button" class="sz-tk" title="Use a size" aria-label="Use a size">${IC.gem(false)}</button>`);
        nf.querySelector(".sz-tk").onclick = (e) => { e.preventDefault(); e.stopPropagation(); picker(nf, inp, prop, kind, null, a); };
      }
      inp.addEventListener("keydown", (e) => { if (e.key === "=" && !e.metaKey && !e.ctrlKey) { e.preventDefault(); picker(nf, inp, prop, kind, m ? m[1] : null, a); } });
    });
  };
  const fire = (inp, v) => { inp.value = v; inp.dispatchEvent(new Event("change")); };
  function unlink(inp, prop, x, a, to) {
    const v = to || (x ? at(x, a.dev) : "");
    if (!v) return fire(inp, "");
    if (x && !to && a.keepDevices) a.keepDevices(prop, x);          // tablet / phone keep their own values too
    fire(inp, v);
    if (window.gsToast && x) gsToast(`Unlinked from ${x.name}`, "info");
  }
  let pop = null;
  const closePick = () => { if (pop) { pop.remove(); pop = null; } };
  addEventListener("scroll", (e) => { if (pop && !pop.contains(e.target)) closePick(); }, true);     // never left floating away from its field
  function picker(nf, inp, prop, kind, cur, a) {
    if (pop && pop._nf === nf) return closePick();
    closePick();
    const list = () => { const m = work || toMap(saved) || {}, ks = window.StyleOrder ? StyleOrder.sort("sizes", Object.keys(m)) : Object.keys(m); return ks.map((key) => ({ key, ...m[key] })); };   // saved order (G2)
    const fits = (x) => x.for === kind || x.for === "any" || !x.for;
    const curX = cur && list().find((x) => x.key === cur);
    const typedNow = () => { const raw = String(inp.value || inp.placeholder || "").trim(); const mm = /^(-?[\d.]+)\s*(px|%|rem|em|vw|vh)?$/.exec(raw); return mm && !cur ? (+mm[1]) + (mm[2] || "px") : curX ? at(curX, a.dev) : ""; };
    pop = document.createElement("div"); pop.className = "sz-pop"; pop._nf = nf;
    S.prefetch();
    // the picker (2026-11-14: "Redesign this like a world-class designer… simple button for add size and edit styles.
    // Remove extra text"): search, the sizes (name + value, a tick on the linked one), then one footer: Add size + icons
    const CHK = '<svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M5 12.5 9.5 17 19 7.5"/></svg>';
    const SLID = '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><path d="M4 7h9M17 7h3M4 17h3M11 17h9"/><circle cx="15" cy="7" r="2"/><circle cx="9" cy="17" r="2"/></svg>';
    const draw = (q) => {
      const ql = (q || "").trim().toLowerCase(), all = list().filter(fits).filter((x) => !ql || x.name.toLowerCase().includes(ql) || String(x.v).includes(ql));
      const rest = ql ? list().filter((x) => !fits(x) && x.name.toLowerCase().includes(ql)) : [];
      const num = /^-?\d+(\.\d+)?(px|%|rem|em|vw|vh)?$/.test(ql) ? ql + (/\d$/.test(ql) ? "px" : "") : "", tv = typedNow();
      const item = (x, dim) => `<button type="button" data-szpick="${x.key}" class="${x.key === cur ? "on" : ""}${dim ? " dim" : ""}" title="${esc([x.v, x.tablet, x.phone].filter(Boolean).join(" · "))}"><span class="sz-pk">${x.key === cur ? CHK : ""}</span><b>${esc(x.name)}</b><i>${esc(at(x, a.dev))}</i></button>`;
      pop.querySelector(".sz-pl").innerHTML = (saved === null && !work ? `<p class="sz-empty">${S.ready ? "Open Styles to set up sizes" : "Loading…"}</p>` : "") +
        all.map((x) => item(x)).join("") + rest.map((x) => item(x, true)).join("") +
        (!all.length && !rest.length && (saved || work) && !num ? `<p class="sz-empty">${ql ? "No match" : "No sizes yet"}</p>` : "") +
        (num ? `<button type="button" class="sz-use" data-szset="${esc(num)}"><span class="sz-pk"></span><b>Use ${esc(num)}</b></button>` : "");
      const canNew = tv && VAL.test(tv) && !num, nm = ql && !all.some((x) => x.name.toLowerCase() === ql) ? (q || "").trim() : "";
      pop.querySelector(".sz-ft").innerHTML = (canNew ? `<button type="button" class="sz-new" data-sznew="${esc(tv)}" data-szq="${esc(nm)}" title="New size from ${esc(tv)}">${IC.plus}<span>Add size</span></button>` : `<span class="sz-sp"></span>`) +
        (cur ? `<button type="button" class="sz-ic2" data-szun="1" title="Unlink${curX ? ` (keeps ${esc(at(curX, a.dev))})` : ""}" aria-label="Unlink">${IC.unlink}</button>` : "") +
        `<button type="button" class="sz-ic2 sz-edit" data-szedit="${cur || ""}" title="Edit sizes in Styles" aria-label="Edit sizes in Styles">${SLID}</button>`;
    };
    const shell = `<label class="sz-q">${IC.search}<input placeholder="Search" aria-label="Search sizes" spellcheck="false"></label><div class="sz-pl"></div><div class="sz-ft"></div>`;
    pop.innerHTML = shell;
    document.body.appendChild(pop);
    const r = nf.getBoundingClientRect(), w = Math.max(220, r.width + 40);
    pop.style.width = w + "px"; pop.style.left = Math.max(8, Math.min(innerWidth - w - 8, r.right - w)) + "px";
    const below = r.bottom + 6, h = 320; pop.style.top = (below + h > innerHeight - 8 ? Math.max(8, r.top - 6 - Math.min(h, pop.offsetHeight || h)) : below) + "px";
    const q = pop.querySelector("input"); draw("");
    if (!saved && !work) S.load().then(() => { if (pop) draw(q.value); });
    q.oninput = () => draw(q.value);
    // keyboard: ↓ / ↑ walk the sizes and the footer buttons, Esc closes and goes back to the field
    pop.addEventListener("keydown", (e) => {
      if (e.target.closest(".sz-mk")) return;
      if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); closePick(); inp.focus(); return; }
      if (e.key !== "ArrowDown" && e.key !== "ArrowUp") return;
      const items = [...pop.querySelectorAll(".sz-pl button, .sz-ft button")], i = items.indexOf(document.activeElement);
      e.preventDefault();
      if (e.key === "ArrowUp" && i <= 0) { const s_ = pop.querySelector(".sz-q input"); if (s_) s_.focus(); return; }
      const n = items[e.key === "ArrowDown" ? Math.min(items.length - 1, i + 1) : i - 1]; if (n) n.focus();
    });
    q.onkeydown = (e) => {
      if (e.key === "Escape") { e.stopPropagation(); closePick(); inp.focus(); }
      if (e.key === "Enter") { const b = pop.querySelector("[data-szset], [data-szpick], [data-sznew]"); if (b) b.click(); }
    };
    pop.onclick = async (e) => {
      const b = e.target.closest("button"); if (!b) return; e.stopPropagation();
      if (b.dataset.szpick) { closePick(); fire(inp, `var(${b.dataset.szpick})`); return; }
      if (b.dataset.szset) { closePick(); unlink(inp, prop, curX, a, b.dataset.szset); return; }
      if (b.dataset.szun) { closePick(); unlink(inp, prop, curX, a); return; }
      if (b.dataset.szedit !== undefined) { closePick(); const k = b.dataset.szedit; if (k) one(k);
        if (stylesOpen() && redrawFn) { redrawFn(); const r = document.querySelector(`#drawerBody [data-szrow="${k}"]`); if (r) r.scrollIntoView({ block: "center" }); return; }
        if (pre) pre.go = true; const t = document.getElementById("tTheme"); if (t) t.click(); return; }
      if (b.dataset.sznew) { nameStep(b.dataset.sznew, b.dataset.szq || ""); return; }
      if (b.dataset.szback !== undefined) { pop.innerHTML = home; wireQ(); return; }
      if (b.dataset.szmake !== undefined) { make(); return; }
    };
    // a new size gets its name right here (2026-11-14: "when I create a token from the option panel, allow me to add a name")
    const home = shell;
    function wireQ() { const q2 = pop.querySelector(".sz-q input"); q2.oninput = () => draw(q2.value); q2.onkeydown = q.onkeydown; draw(""); q2.focus(); }
    function nameStep(v, typed) {
      const all = { ...(toMap(saved) || {}), ...(work || {}) }, n = Object.values(all).filter((x) => x.for === kind).length + 1;
      const sug = typed || ({ width: "Width", space: "Space", corner: "Corner" }[kind] || "Size") + " " + n;
      pop.innerHTML = `<div class="sz-mk"><div class="sz-mk-h">${IC.gem(true)}<span>New size</span><b>${esc(v)}</b></div>
        <input class="sz-mk-n" maxlength="30" value="${esc(sug)}" aria-label="Name of the new size" spellcheck="false">
        <div class="sz-mk-b"><button type="button" class="btn sm" data-szback>Back</button><button type="button" class="btn sm light" data-szmake>Create and link</button></div></div>`;
      pop._v = v;
      const f = pop.querySelector(".sz-mk-n"); f.focus(); f.select();
      f.onkeydown = (e) => { if (e.key === "Enter") { e.preventDefault(); make(); } if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); pop.innerHTML = home; wireQ(); } };
    }
    async function make() {
      if (!pop || pop._busy) return; const f = pop.querySelector(".sz-mk-n"), nm = (f && f.value.trim()) || ""; if (!nm) { f && f.focus(); return; }
      pop._busy = true; const bt = pop.querySelector("[data-szmake]"); if (bt) bt.disabled = true;
      const k = await createFrom(pop._v, kind, nm); closePick(); if (k) fire(inp, `var(${k})`);
    }
    setTimeout(() => { q.focus(); document.addEventListener("pointerdown", function off(e) { if (pop && !pop.contains(e.target)) { closePick(); document.removeEventListener("pointerdown", off, true); } else if (!pop) document.removeEventListener("pointerdown", off, true); }, true); }, 0);
  }
  // "New size from 24px": named in the picker, saved at once (the field links to it right away). Built on the site's own
  // saved list, read fresh (never an older copy: that once put old names back over a rename); unsaved Styles changes stay
  // in the panel and are saved with it.
  async function createFrom(v, kind, name) {
    const t = await api("theme").then((r) => r.json()).catch(() => null);
    const fresh = t && Array.isArray(t.sizes) ? t.sizes : saved || [];
    const base = toMap(fresh) || {}, k = nextKey({ ...base, ...(work || {}) });
    const taken = new Set(Object.values({ ...base, ...(work || {}) }).map((x) => x.name.toLowerCase()));
    let nm = String(name || "Size").replace(/[^\w\s&'·().-]/g, "").slice(0, 30).trim() || "Size", i = 2; const b0 = nm;
    while (taken.has(nm.toLowerCase())) nm = (b0.slice(0, 27) + " " + i++);
    base[k] = { name: nm, v, for: kind };
    const r = await api("theme", { method: "POST", body: JSON.stringify({ sizes: { sizes: base } }), headers: { "Content-Type": "application/json" } }).catch(() => null);
    if (!r || !r.ok) { if (window.gsToast) gsToast("Couldn't add the size. Try again."); return null; }
    pre = null;                                   // the styles changed: an early read is old now
    saved = Object.entries(base).map(([key, x]) => ({ key, ...x, uses: (fresh.find((y) => y.key === key) || {}).uses || 0 }));
    if (work) work[k] = { ...base[k] }; else work = toMap(saved);
    live(); open.add(k);
    if (stylesOpen() && redrawFn) redrawFn();
    if (window.gsToast) gsToast(`Added ${nm} (${v})`, "ok");
    return k;
  }
})();
