// Bilvo properties panel (Framer-style): select anything on the page, then change its layout, size, spacing,
// type, colours, border and effects. Edits are kept per device (desktop / tablet / phone) in ONE stylesheet,
// gs-edits.css, keyed by a small data-gs-id on the element — so the page HTML stays clean and the theme stays in charge
// of colours (picking a theme swatch stores var(--gs-…), so a later theme change still flows through).
(function () {
  const $ = (id) => document.getElementById(id);
  const esc = (s) => String(s ?? "").replace(/[&<>"'`]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;", "`": "&#96;" })[c]);
  // a data-gs-id becomes a CSS class and a key in gs-edits.css: anything else (from a hand-edited page) is not trusted
  const okId = (id) => typeof id === "string" && (/^[a-z0-9_-]{1,40}$/i.test(id) || /^v__[a-z0-9-]{1,30}__[a-z0-9_-]{1,40}$/i.test(id));   // (v__…: a component variant's style, 2026-11-16)
  const gsId = (el) => { const id = el && el.getAttribute("data-gs-id"); return okId(id) ? id : null; };
  const E = window.Editor;
  const I = window.Inspector = { el: null, edits: {}, loaded: false };
  // ---------- the site's devices (2026-11-11: "option to set device sizes… customers can set their own sizes and add
  // their own device steps, up to 5 devices in total"). Desktop is every screen; each other device has a width and its own
  // edits, for screens up to that width (smaller devices win over bigger ones). Kept in gs-edits.css with the edits
  // (/* gs-devices: […] */), so the published site gets the same steps. Built-in Tablet and Phone keep their old preview
  // widths (834 / 400) until their width is changed. ----------
  const DEV_DEF = [{ id: "desktop", name: "Desktop" }, { id: "tablet", name: "Tablet", max: 1024, view: 834 }, { id: "phone", name: "Phone", max: 640, view: 400 }];
  const DEV_MAX = 5;
  I.devices = DEV_DEF.map((d) => ({ ...d }));
  function devClean(raw) {                       // only what can be trusted (a hand- or AI-written file can hold anything)
    const out = [{ id: "desktop", name: "Desktop" }], seen = new Set(["desktop"]);
    for (const d of Array.isArray(raw) ? raw : []) {
      if (!d || typeof d !== "object" || !/^(tablet|phone|c[1-9])$/.test(d.id) || seen.has(d.id)) continue;
      const max = Math.round(+d.max); if (!(max >= 240 && max <= 2400)) continue;
      const name = String(d.name || "").replace(/[<>"'`\\]/g, "").trim().slice(0, 24) || "Device";
      const x = { id: d.id, name, max }; if (+d.view >= 240 && +d.view <= 2400) x.view = Math.round(+d.view);
      if (d.def === true && !out.some((y) => y.def)) x.def = true;          // the device the builder opens on (none: Desktop)
      out.push(x); seen.add(d.id); if (out.length >= DEV_MAX) break;
    }
    if (!out.some((d) => d.id === "desktop")) out.unshift({ id: "desktop", name: "Desktop" });
    return out;
  }
  const devIsDefault = (L) => JSON.stringify(L) === JSON.stringify(DEV_DEF);
  const DV = window.Devices = {
    MAX: DEV_MAX,
    list: () => I.devices,
    get: (id) => I.devices.find((d) => d.id === id) || null,
    small: () => I.devices.filter((d) => d.id !== "desktop").sort((a, b) => b.max - a.max),      // biggest first (the CSS order)
    bp: (id) => { const d = DV.get(id); return d && d.max ? `@media (max-width: ${d.max}px)` : ""; },
    view: (id) => { const d = DV.get(id); return d ? (d.view || d.max || 0) : 0; },              // the canvas width it previews at
    // a device and the bigger ones it inherits from, nearest first, desktop last
    chain: (id) => { const d = DV.get(id); if (!d || !d.max) return [id]; return [id, ...DV.small().filter((x) => x.max > d.max).reverse().map((x) => x.id), "desktop"]; },
    smaller: (id) => { const d = DV.get(id); return d && d.max ? DV.small().filter((x) => x.max < d.max) : DV.small(); },
    // the device a canvas width shows: the smallest one wide enough
    forWidth: (w) => { const m = DV.small().filter((x) => w <= x.max).sort((a, b) => a.max - b.max)[0]; return m ? m.id : "desktop"; },
    set: (list) => {                             // a changed list: edits of a removed device go with it
      const L = devClean(list), keep = new Set(L.map((d) => d.id));
      for (const e of Object.values(I.edits)) if (e && typeof e === "object") {
        Object.keys(e).forEach((b) => { if (/^(tablet|phone|c[1-9])$/.test(b) && !keep.has(b)) delete e[b]; });
        if (e.deco) for (const per of Object.values(e.deco)) if (per && typeof per === "object") Object.keys(per).forEach((b) => { if (/^(tablet|phone|c[1-9])$/.test(b) && !keep.has(b)) delete per[b]; });
      }
      I.devices = L; liveStyle(); persist();
      window.dispatchEvent(new Event("gsdevices"));
    },
  };
  // the phone size gstheme.text_css gives a big built-in heading that has no phone size of its own (SCALE, ws/gstheme.py):
  // the same numbers, so the canvas shows what the published site shows (G3 phase 1: while Styles was open the canvas showed
  // the desktop 92px, the site 64px). Python's round() rounds a half to the even number: so does this.
  const TS_SCALE = { h1: 0.6, h2: 0.7, h3: 0.82 };
  const sizePx = (v) => { const m = /^(\d{1,3}(?:\.\d{1,3})?)(px|rem)$/.exec(String(v ?? "").trim()); return m ? parseFloat(m[1]) * (m[2] === "rem" ? 16 : 1) : null; };
  const roundEven = (x) => { const f = Math.floor(x), d = x - f; return d > 0.5 ? f + 1 : d < 0.5 ? f : (f % 2 === 0 ? f : f + 1); };
  DV.phoneScale = (k, t) => {
    if (!Object.prototype.hasOwnProperty.call(TS_SCALE, k) || !t || typeof t !== "object") return null;
    if (t.phone && typeof t.phone === "object" && t.phone.size) return null;
    const bpx = sizePx((t.tablet && typeof t.tablet === "object" && t.tablet.size) || t.size);
    return bpx != null && bpx >= 28 ? roundEven(bpx * TS_SCALE[k]) + "px" : null;
  };
  // ---------- Auto text sizes on tablet / phone (G3 phase 2, B14, step 6; decisions 1-3, 2026-11-22) ----------
  // A font size set in the builder (a text style, or typed on one text) shrinks on smaller devices: 16 + (size - 16) x k,
  // tablet .75, phone .5, a custom device by its width; 16px and less never shrink; a device's own size always wins.
  // On when the site's switch says so (edits["gs-site"].auto.text 1 / 0), else the site's default (/__theme autotext.def: a
  // site made since step 6). Only with a workspace that lists "autotext" — else exactly today's CSS. The same maths as
  // ws/gsedits.py auto_k / auto_layers and gstheme.text_auto (tests/test_autotext.py runs both): whole px, Math.round.
  const AUTO_K = { desktop: 1, tablet: 0.75, phone: 0.5 };
  DV.autoDef = false;
  DV.autoCan = () => !!(window.GS && typeof GS.can === "function" && GS.can("autotext") === true);
  DV.autoStored = () => { const s0 = I.edits["gs-site"], a = s0 && typeof s0 === "object" ? s0.auto : null;
    return a && typeof a === "object" && !Array.isArray(a) && "text" in a ? (a.text === true || a.text === 1) : null; };
  DV.autoOn = () => { if (!DV.autoCan()) return false; const s = DV.autoStored(); return s === null ? !!DV.autoDef : s; };
  DV.autoK = (id, devs) => {
    if (Object.prototype.hasOwnProperty.call(AUTO_K, id)) return AUTO_K[id];
    const L = devs || I.devices, d = L.find((x) => x.id === id); if (!d || !d.max) return 1;
    let tb = (L.find((x) => x.id === "tablet" && x.max) || {}).max || 1024, ph = (L.find((x) => x.id === "phone" && x.max) || {}).max || 640;
    if (!(ph < tb)) { tb = 1024; ph = 640; }
    const pts = [...(ph > 320 ? [[320, 0.45]] : []), [ph, 0.5], [tb, 0.75], [Math.max(1440, tb + 1), 1]], mx = d.max;
    if (mx <= pts[0][0]) return pts[0][1];
    for (let j = 1; j < pts.length; j++) if (mx <= pts[j][0]) { const [x0, k0] = pts[j - 1], [x1, k1] = pts[j]; return k0 + (mx - x0) * (k1 - k0) / (x1 - x0); }
    return 1;
  };
  const autoPx = (v) => { const m = typeof v === "string" ? /^([0-9]{1,4}(?:\.[0-9]{1,4})?)(px|rem)$/.exec(v) : null; return m ? parseFloat(m[1]) * (m[2] === "rem" ? 16 : 1) : null; };
  const set_ = (v) => v !== undefined && v !== null && v !== "";
  const chainIn = (id, L) => { const d = L.find((x) => x.id === id); if (!d || !d.max) return [id];
    return [id, ...L.filter((x) => x.id !== "desktop").sort((a, b) => b.max - a.max).filter((x) => x.max > d.max).reverse().map((x) => x.id), "desktop"]; };
  // the Auto size (and a px line height from the same device) on device d of one record {device: props}, or null
  DV.autoFor = (layers, d, devs, size = "font-size", lh = "line-height") => {
    const L = devs || I.devices, own = layers[d] && typeof layers[d] === "object" ? layers[d] : {};
    if (set_(own[size])) return null;
    const ch = chainIn(d, L).slice(1);
    for (const x of ch) {
      const r = layers[x]; if (!r || typeof r !== "object" || !set_(r[size])) continue;
      const px = autoPx(r[size]); if (px == null || !(px > 16)) return null;
      const a = Math.floor(16 + (px - 16) * DV.autoK(d, L) / DV.autoK(x, L) + 0.5), out = { [size]: a + "px" };
      if (!set_(own[lh])) { const y = ch.find((z) => layers[z] && typeof layers[z] === "object" && set_(layers[z][lh]));
        const m = y === x && typeof layers[y][lh] === "string" ? /^([0-9]{1,4}(?:\.[0-9]{1,4})?)px$/.exec(layers[y][lh]) : null;
        if (m) out[lh] = Math.floor(parseFloat(m[1]) * a / px + 0.5) + "px"; }
      return out;
    }
    return null;
  };
  // text styles: Tablet + Phone at the site's widths and the custom devices, biggest first (gstheme.text_devs)
  DV.textDevs = () => { const w = (id, f) => { const d = DV.get(id); return d && d.max ? d.max : f; };
    return [{ id: "desktop", name: "Desktop" }, { id: "tablet", max: w("tablet", 1024) }, { id: "phone", max: w("phone", 640) }, ...I.devices.filter((d) => /^c[1-9]$/.test(d.id) && d.max).map((d) => ({ id: d.id, max: d.max }))]; };
  const TS_PROPS_ = ["font", "weight", "style", "size", "lh", "ls", "case", "deco", "align", "wrap", "stroke"];
  // {style: {device: {size, lh}}}: the Auto values of the site's text styles (gstheme.text_auto)
  DV.textAuto = (text, devs) => { const L = devs || DV.textDevs(), out = {};
    for (const [k, p] of Object.entries(text || {})) { if (!p || typeof p !== "object" || k === "_v") continue;
      const top = {}; TS_PROPS_.forEach((n) => { if (p[n] !== undefined) top[n] = p[n]; });
      const lay = { desktop: top, tablet: p.tablet && typeof p.tablet === "object" ? p.tablet : {}, phone: p.phone && typeof p.phone === "object" ? p.phone : {} };
      for (const d of L.filter((x) => x.id !== "desktop").sort((a, b) => b.max - a.max)) { const a = DV.autoFor(lay, d.id, L, "size", "lh"); if (a) (out[k] = out[k] || {})[d.id] = a; } }
    return out; };
  // the owner's switch (Styles → Text styles): stored on or off with the edits, so Undo takes it back like any change
  I.setAutoText = (on) => {
    if (!DV.autoCan()) return;
    const s0 = I.edits["gs-site"] && typeof I.edits["gs-site"] === "object" ? I.edits["gs-site"] : {};
    I.edits["gs-site"] = Object.assign({}, s0, { auto: Object.assign({}, s0.auto && typeof s0.auto === "object" ? s0.auto : {}, { text: on ? 1 : 0 }) });
    liveStyle(); persist();
  };
  let autoWas = null;                          // the canvas's text styles follow a change of the switch (also after an Undo)
  const autoTell = () => { const now = DV.autoOn(); if (autoWas !== null && autoWas !== now) dispatchEvent(new Event("gsauto")); autoWas = now; };
  addEventListener("gscaps", () => { if (I.editsIn) { liveStyle(); } });
  const BP = new Proxy({}, { get: (_, k) => DV.bp(k) });
  function devNote(id) {                         // "Changes apply to Tablet and smaller screens" / "… to Phone only"
    const d = DV.get(id); if (!d) return "Changes apply to this device";
    return DV.smaller(id).length ? `Changes apply to ${d.name} and smaller screens` : `Changes apply to ${d.name} only`;
  }      // older callers: BP.tablet, BP.phone, BP.<device>
  let theme = null;

  // ---------- the edits file ----------
  function load() { if (!I.loadP) I.loadP = loadNow(); return I.loadP; }     // every caller waits for the same one
  async function loadNow() {
    I.loaded = true; I.loadFailed = false;
    try {
      const r = await fetch(`${P}/w/${GS.ws.id}/api/src?path=gs-edits.css`, { credentials: "same-origin", headers: window.siteHdr ? siteHdr() : {} });
      if (r.ok) {
        I.fileCss = await r.text(); const m = I.fileCss.match(/\/\*\s*gs-edits:\s*(\{[\s\S]*?\})\s*\*\//);
        const dm = I.fileCss.match(/\/\*\s*gs-devices:\s*(\[[\s\S]*?\])\s*\*\//);
        try { I.devices = dm ? devClean(JSON.parse(dm[1])) : DEV_DEF.map((d) => ({ ...d })); } catch (e) { I.devices = DEV_DEF.map((d) => ({ ...d })); }
        window.dispatchEvent(new Event("gsdevices"));
        if (m) {                                  // only plain objects survive (a hand- or AI-written file can hold anything)
          const raw = JSON.parse(m[1]), ok = {};
          for (const [id, bps] of Object.entries(raw || {})) {
            if (!okId(id) || !bps || typeof bps !== "object" || Array.isArray(bps)) continue;
            const e = {}; for (const [b, v] of Object.entries(bps)) if ((v && typeof v === "object" && !Array.isArray(v)) || (/^(hovSel|hovChild|hovParent)$/.test(b) && typeof v === "string")) e[b] = v;
            ok[id] = e;
          }
          I.edits = ok;
        }
        if (window.Collab) Collab.cssLoaded(r.headers.get("X-GS-Ver"), I.edits);   // a shared site: the version loaded
        I.editsIn = true;
      } else if (r.status !== 404) I.loadFailed = true;
      else { I.editsIn = true; if (window.Collab) Collab.cssLoaded(r.headers.get("X-GS-Ver"), I.edits); }   // no style edits yet: "empty" is the version
    } catch (e) { I.loadFailed = true; }            // (a broken file or the network): saving now would wipe every edit
    try { theme = await (await fetch(`${P}/w/${GS.ws.id}/api/theme`, { credentials: "same-origin", headers: window.siteHdr ? siteHdr() : {} })).json(); } catch (e) { theme = null; }
    if (window.StyleOrder && theme) StyleOrder.load(theme.order);          // the Styles order (G2): pickers list styles in it
    italFrom(theme); autoFrom(theme);
    await FontPick.list();
    // effects made by an older builder: their CSS is written again with today's rules as soon as the site opens
    if (window.GSFx && Object.values(I.edits).some((e) => e && e.fx) && I.fileCss != null && css() !== I.fileCss) persist();
    // Auto text sizes on (G3 phase 2): a file written without its Auto rules (an AI's own write) gets them as the site opens.
    // Off (every existing site): never.
    else if (DV.autoOn() && I.fileCss != null && Object.keys(I.edits).some((k) => k !== "gs-site") && css() !== I.fileCss) persist();
  }
  function usedFonts() {
    const fams = new Set();
    for (const bps of Object.values(I.edits)) if (bps && typeof bps === "object") for (const props of Object.values(bps)) { if (!props || typeof props !== "object") continue;
      const m = /^"([^"]+)"/.exec(props["font-family"] || ""); if (m && FontPick.has(m[1])) fams.add(m[1]);
    }
    return [...fams];
  }
  // a property and value fit to write into the stylesheet (the edits JSON can be hand- or AI-written): nothing that can
  // close the rule, open a comment or call script
  const balanced = (v) => { let n = 0; for (const ch of String(v)) { if (ch === "(") n++; else if (ch === ")" && --n < 0) return false; } return n === 0; };
  const quotesOk = (v) => (String(v).split('"').length % 2 === 1) && (String(v).split("'").length % 2 === 1);
  const cssOk = (k, v) => balanced(v) && quotesOk(v) && !/[\r\n]|url\(\s*['"]?\s*(?:[a-z]+:|\/\/)/i.test(String(v)) && /^-?-?[a-z][\w-]{0,60}$/.test(k) && typeof v !== "object" && /^[^;{}<>\\]{0,300}$/.test(String(v)) && !/\/\*|\*\/|expression\s*\(|javascript:|@import/i.test(String(v));
  // every builder rule is lifted by two never-matching ids (2026-11-12: "Suddenly I cannot change the font sizes of these
  // text, its just stuck" — the site's own ".why4-copy .why4-big { font-size: … !important }" beat the one-class edit). The
  // same lift on every builder rule keeps their order among themselves (hover over plain, device over desktop). ws/gsedits.py
  // writes the same.
  const BOOST = ":not(#gs-e):not(#gs-e)";
  // components v2 (2026-11-16, ws/gsedits.py sel()): a copy's own style (o-…) is lifted over the main's; a component style's
  // record (v__<style>__<layer>) reaches that layer in the copies showing that style; a layer a copy hides is gone there
  const VAR_ID = /^v__([a-z0-9-]{1,30})__([a-z0-9_-]{1,40})$/i;
  const HIDE_CSS = "[data-gs-hide] { display: none !important; }\n";
  function sel(id, soft) {
    const m = VAR_ID.exec(id);
    if (m) return `:is([data-gs-variant="${m[1]}"] .gse-${m[2]}, .gse-${m[2]}[data-gs-variant="${m[1]}"])`;
    return `.gse-${id}`.repeat(id.startsWith("o-") ? (soft ? 4 : 3) : (soft ? 3 : 1));
  }
  I.sel = sel;
  // a shorthand (margin, padding, border-radius, font…) is written before its own longhands (2026-11-16: "I am trying to
  // increase the space here … it just goes back to zero" — the hero's box held margin-top: 88px and, written after it, an
  // older margin: 0 auto, which put the top back to 0). Same order in ws/gsedits.py.
  // covers(s, l): setting s also sets l (margin → margin-top, gap → row-gap, inset → top, border-radius → each corner …)
  const SIDES_ = ["top", "right", "bottom", "left"];
  const covers = (s, l) => l !== s && (l.startsWith(s + "-") || (s === "inset" && SIDES_.includes(l)) || (s === "gap" && (l === "row-gap" || l === "column-gap")) ||
    (s === "border-radius" && /^border-(top|bottom)-(left|right)-radius$/.test(l)) || (/^border-(width|style|color)$/.test(s) && new RegExp(`^border-(top|right|bottom|left)-${s.slice(7)}$`).test(l)));
  // setting one of these clears the box's own sides it covers on that device, so the newest change always wins
  const DROP_SH = new Set(["margin", "padding", "inset", "gap", "border-radius", "border-width", "border-style", "border-color"]);
  const shortFirst = (e) => { const ks = e.map(([k]) => k), sh = (k) => ks.some((x) => covers(k, x));
    return [...e.filter(([k]) => sh(k)), ...e.filter(([k]) => !sh(k))]; };
  I._shortFirst = shortFirst;
  // live: the copy for the open page only (liveStyle), without the edits written out as JSON for the file (/* gs-edits: … */,
  // ~190 KB on a big imported site): nothing reads it there, and it was rebuilt into the page on every change
  function css(noFx, live) {
    // a class of its own per element, so an edit only reaches its own section (keeps other sections' reviews valid)
    // an element with an Appear effect keeps its opacity / filter / transform edits without !important (a doubled class
    // still beats the site's own CSS), so the appear animation can play over them
    const KEEP = new Set(["opacity", "filter", "transform"]);
    const rule = (id, props) => {
      const anim = I.edits[id] && I.edits[id].fx && I.edits[id].fx.in && I.edits[id].fx.in.type, e = shortFirst(Object.entries(lockH(props)).filter(([k, v]) => cssOk(k, v)));
      const imp = anim ? e.filter(([k]) => !KEEP.has(k)) : e, soft = anim ? e.filter(([k]) => KEEP.has(k)) : [];
      return (imp.length ? `${sel(id)}${BOOST} { ${imp.map(([k, v]) => `${k}: ${v} !important;`).join(" ")} }` : "") +
        (soft.length ? `${imp.length ? " " : ""}${sel(id, true)}${BOOST} { ${soft.map(([k, v]) => `${k}: ${v};`).join(" ")} }` : "");
    };
    const out = { desktop: [] }; DV.small().forEach((d) => { out[d.id] = []; });
    // Auto text sizes on (G3 phase 2): an element's Auto size joins its own rule on that device, else gets one of its own
    // (ws/gsedits.py render, same order). Off: the loop exactly as before.
    const auto = DV.autoOn(), sm = DV.small();
    for (const [id, bps] of Object.entries(I.edits)) if (okId(id) && bps && typeof bps === "object") {
      if (!auto) { for (const [bp, props] of Object.entries(bps)) if (out[bp] && Object.keys(props).length && !id.startsWith("hg-")) out[bp].push(rule(id, props)); continue; }
      const au = {}; if (!id.startsWith("hg-")) sm.forEach((d) => { const a = DV.autoFor(bps, d.id, I.devices); if (a) au[d.id] = a; });
      const done = new Set();
      for (let [bp, props] of Object.entries(bps)) if (out[bp] && props && typeof props === "object" && !Array.isArray(props) && !id.startsWith("hg-")) {
        if (au[bp]) { props = { ...au[bp], ...props }; done.add(bp); }
        if (Object.keys(props).length) out[bp].push(rule(id, props));
      }
      sm.forEach((d) => { if (au[d.id] && !done.has(d.id)) out[d.id].push(rule(id, au[d.id])); });
    }
    const fonts = usedFonts();
    return (fonts.length ? `@import url("${FontPick.url(fonts)}");\n` : "") +
      `/* Bilvo builder edits — made by the visual editor (per device). Edit in the builder, not by hand. */\n` +
      (devIsDefault(I.devices) || live ? "" : `/* gs-devices: ${JSON.stringify(I.devices).replace(/\*\//g, "*\\/")} */\n`) +
      (live ? "" : `/* gs-edits: ${JSON.stringify(I.edits).replace(/\*\//g, "*\\/")} */\n`) + out.desktop.join("\n") +
      DV.small().map((d) => out[d.id].length ? `\n${DV.bp(d.id)} {\n${out[d.id].join("\n")}\n}` : "").join("") + "\n" + HIDE_CSS +
      (window.GSFx && !noFx ? GSFx.css(I.edits) : "") + hovCss() + hoverStateCss() + (window.DecoUI ? DecoUI.css(I.edits, BP, cssOk, okId) : "");
  }
  // several picked, a plain look change (a colour, a font…): the others' changes are drawn once, with the picked one's (liveHold)
  let liveHold = 0, livePend = false;
  const LIVE_BATCH = /^(color|background-color|opacity|font-weight|font-style|font-family|text-align|text-transform|text-decoration-line|text-decoration-color|text-decoration-style|-webkit-text-fill-color|border-radius|box-shadow|filter|backdrop-filter|-webkit-backdrop-filter|mix-blend-mode|cursor|object-fit|object-position|background-size|background-position|background-repeat|outline|outline-color|outline-width|outline-style)$/;
  function liveStyle() {
    if (liveHold) { livePend = true; return; }
    livePend = false;
    const d = E.getDoc(); if (!d) return;
    // not before the edits are read: the saved stylesheet was switched off while the live copy was still empty, so on every
    // reload the page showed without its edits for a moment (2026-11-11: "some parts look broken for a second")
    if (!I.editsIn) return;
    autoTell();
    try { csSnap = null; } catch (e) {}             // a change was just drawn: the next read is fresh
    usedFonts().forEach((f) => FontPick.load(d, f));
    let st = d.getElementById("gs-ed-live");
    if (!st) { st = d.createElement("style"); st.id = "gs-ed-live"; d.head.appendChild(st); }
    const up = "../".repeat(Math.max(0, String(E.page || "").split("/").length - 1));   // inner pages: picture paths are from the site's root
    const all = I.edits; let txt; I.edits = pageEdits(d);          // (css() reads I.edits; put back at once, even on an error)
    try { txt = css(true, true); } finally { I.edits = all; }
    st.textContent = txt.replace(/^@import[^\n]*\n/, "").replace(/url\("(?![a-z]+:|\/|#)([^"]+)"\)/gi, (m, u) => `url("${up}${u}")`);
    liveFx();
    // the page also links the saved gs-edits.css, loaded once: while editing only the live copy counts, or a reset
    // value stays on screen from that old copy (2026-10-24: a width reset did not come back)
    // (the sheet is switched off, never the <link>: link.disabled is an HTML attribute and would be saved into the page)
    d.querySelectorAll('link[rel="stylesheet"][href*="gs-edits.css"]').forEach((l) => { if (l.sheet) l.sheet.disabled = true; else l.addEventListener("load", () => { if (l.sheet) l.sheet.disabled = true; }, { once: true }); });
  }
  // motion has its own live sheet (Motion panel 2026-11-16, speed): a motion change rewrites only this small sheet (and only
  // when its text changed), never the whole edits sheet; the saved gs-edits.css still holds everything in one file
  function liveFx() {
    const d = E.getDoc(); if (!d || !I.editsIn || !window.GSFx) return;
    let st = d.getElementById("gs-ed-fx");
    if (!st) { st = d.createElement("style"); st.id = "gs-ed-fx"; const lv = d.getElementById("gs-ed-live"); lv ? lv.after(st) : d.head.appendChild(st); }
    const t = GSFx.css(pageEdits(d)); if (st.textContent !== t) st.textContent = t;
  }
  // big sites (a big site, 2026-12-06: 7,015 edits on 469 pages, 6,804 of them effects from the Framer import): the live copies
  // held every edit of the whole site (5 MB of CSS), rebuilt and restyled on each page opened (~1 s a switch on a laptop).
  // Now they hold the edits of the elements on THIS page (+ the ones not tied to one element: hover groups, component styles,
  // the site's motion, "all like this" hovers). An element with edits that arrives later (a component, a paste, Undo, a CMS
  // list, a reload of parts) redraws them on the next frame (watchLive). Small sites (under 400 edits): the whole set, as before.
  // The saved gs-edits.css always holds everything (css() without live).
  const PLAIN_ID = /^[a-z0-9_-]{1,40}$/i;
  let liveIds = null, liveDoc = null, liveMo = null, liveQ = 0;
  const tied = (id, e) => PLAIN_ID.test(id) && !VAR_ID.test(id) && !id.startsWith("hg-") && id !== "gs-site" && !(e && e.hov && e.hov.all);
  const gseOf = (el, s) => { if (el.classList) for (const c of el.classList) if (c.startsWith("gse-")) s.add(c.slice(4)); };
  function pageEdits(d) {
    const all = I.edits, keys = Object.keys(all);
    if (keys.length < 400) { liveIds = null; try { liveMo && liveMo.disconnect(); } catch (e) {} liveMo = null; liveDoc = null; return all; }
    const on = new Set(); for (const el of d.querySelectorAll('[class*="gse-"]')) gseOf(el, on);
    const out = {}; for (const k of keys) if (on.has(k) || !tied(k, all[k])) out[k] = all[k];
    liveIds = on; watchLive(d); return out;
  }
  I._pageEdits = pageEdits;
  function watchLive(d) {
    if (liveDoc === d) return;
    try { liveMo && liveMo.disconnect(); } catch (e) {}
    liveDoc = d;
    liveMo = new MutationObserver((ms) => {
      if (!liveIds || liveQ || E.getDoc() !== d) return;
      const s = new Set();
      for (const m of ms) {
        if (m.type === "attributes") gseOf(m.target, s);
        else for (const n of m.addedNodes) if (n.nodeType === 1) { gseOf(n, s); for (const x of n.querySelectorAll('[class*="gse-"]')) gseOf(x, s); }
      }
      for (const id of s) if (!liveIds.has(id) && I.edits[id]) { liveQ = requestAnimationFrame(() => { liveQ = 0; if (E.getDoc() === d) liveStyle(); }); return; }
    });
    try { liveMo.observe(d, { subtree: true, childList: true, attributes: true, attributeFilter: ["class"] }); } catch (e) {}
  }
  let saveT = null;
  let saveRun = null;
  let saveChain = Promise.resolve(), saveFor = null;
  const runSave = () => {                         // one save after another, never two at once (the older one can't land last)
    const site = saveFor; saveFor = null;
    // (never within 1.6 s of a page left's save: the server would make both one change for Undo, editor.js E._saveGap)
    const gap = () => { const g = window.Editor && Editor._saveGap ? Editor._saveGap() : 0; return g ? new Promise((res) => setTimeout(res, g)) : null; };
    const pr = saveChain = saveChain.then(() => gap(), () => gap()).then(() => saveNow(site));
    saveRun = pr; pr.finally(() => { if (saveRun === pr) saveRun = null; });
    pr.then(() => { if (window.Editor && Editor.rebase) Editor.rebase(); }, () => {});     // the instant Undo's "before" state
    return pr;
  };
  function persist() {
    if (window.Collab && Collab.readOnly) return;            // View only: nothing is saved
    if (I.loadFailed) { SaveState.err = "Your design changes couldn't be read. Reload the page before editing."; if (window.drawSave) drawSave(); if (window.toast) toast(SaveState.err); return; }
    if (window.Editor && Editor.noteChange) Editor.noteChange();          // a new change starts: the instant Undo keeps the state before it
    clearTimeout(saveT); SaveState.pending(); saveFor = { ws: GS.ws.id, site: GS.site };
    saveT = setTimeout(runSave, 500);
  }
  // Undo first saves whatever is still waiting, so it always puts back a whole change
  I.flush = async () => {
    if (saveT) { clearTimeout(saveT); saveT = null; runSave(); }
    while (saveRun) await saveRun.catch(() => {});
  };
  async function saveNow(site, again) {
    saveT = null;
    if (site && (site.ws !== GS.ws.id || site.site !== GS.site)) return;      // another site is open now: never written over it
    {
      const d = E.getDoc(); if (!d) return;
      // the page loads the edits file once, after everything else
      if (!d.head.querySelector("link[data-gs-edits]")) {
        const l = d.createElement("link"); l.rel = "stylesheet"; l.setAttribute("data-gs-edits", "");
        l.href = "../".repeat(E.page.split("/").length - 1) + "gs-edits.css"; d.head.appendChild(l); l.addEventListener("load", () => { if (l.sheet) l.sheet.disabled = true; }, { once: true });
      }
      const sentCss = css();
      const r = await fetch(`${P}/w/${GS.ws.id}/api/save`, { method: "POST", credentials: "same-origin", headers: { "X-GSW": "1", "Content-Type": "application/json", ...(window.siteHdr ? siteHdr() : {}) }, body: JSON.stringify(Object.assign({ path: "gs-edits.css", text: sentCss }, window.Collab ? Collab.cssBody() : {}, E.aiZone && typeof E.aiZone.css === "string" ? { ai_base: E.aiZone.css } : {})) });
      // a shared site: someone saved style edits since mine were loaded → theirs are merged into mine, then saved again
      if (r.status === 409 && window.Collab && (again || 0) < 3 && await Collab.cssStale(r)) return saveNow(site, (again || 0) + 1);
      if (r.ok && window.Collab) Collab.cssSaved((await r.clone().json().catch(() => ({}))).ver, sentCss);
      if (!r.ok) return;                                       // the save status in the top bar says why
      E.markDirty();                                           // the element's data-gs-id lands in the page too
    }
  }
  // Regular / Hover (2026-10-25): with Hover chosen on a button or link, every setting below edits its hover look,
  // kept in a "hover" bucket beside desktop / tablet / phone — for this one, or (hg-…) for every one like it on the site
  // a part inside a button (its icon box, its label) has a Hover look too: shown while the mouse is over the whole button
  // (bug 2026-11-09: the arrow box's hover colour couldn't be changed)
  const hovOn = () => I.state === "hover" && I.el && !!hovTarget(I.el);
  function hovChildSel(el, t) {                  // how a part is found inside its button: its own classes, else its tag
    const cls = [...el.classList].filter((c) => /^[A-Za-z][\w-]{0,60}$/.test(c) && !HOV_SKIP.test(c)).sort();
    const sel = el.tagName.toLowerCase() + (cls.length ? "." + cls.join(".") : "");
    try { return HOV_SEL.test(sel) && [...t.querySelectorAll(sel)].includes(el) ? sel : ""; } catch (e) { return ""; }
  }
  const bp = () => hovOn() ? "hover" : (E.dev || "desktop");
  const hgKey = (sel) => { let h = 5381; for (const ch of sel) h = ((h * 33) ^ ch.charCodeAt(0)) >>> 0; return "hg-" + h.toString(36); };
  function hovScope(el) {                        // "all" or "one": a button with its own hover is "one", else it follows its group
    if (gsId(el) && I.edits[gsId(el)] && I.edits[gsId(el)].hover) return "one";
    const g = hovGroup(el); if (!HOV_SEL.test(g)) return "one";
    return I.edits[hgKey(g)] || hovCount(g) > 1 ? "all" : "one";
  }
  function eid(make) {                           // the edits key a setting goes to right now
    const ht = bp() === "hover" ? hovTarget(I.el) : null;
    if (ht && ht !== I.el) {                      // a part of a button: keyed under its button (the button's group, or this button)
      const cs_ = hovChildSel(I.el, ht), g = hovGroup(ht);
      if (cs_ && hovScope(ht) === "all" && HOV_SEL.test(g)) {
        const k = hgKey(g + " " + cs_);
        if (make) { I.edits[k] = I.edits[k] || {}; I.edits[k].hovSel = g; I.edits[k].hovChild = cs_; }
        return k;
      }
      if (!make) return gsId(I.el);
      const pid = idOf(ht), id = idOf(I.el); I.edits[id] = I.edits[id] || {}; I.edits[id].hovParent = ".gse-" + pid;
      return id;
    }
    if (bp() === "hover" && hovScope(I.el) === "all") {
      const g = hovGroup(I.el), k = hgKey(g);
      if (make) { I.edits[k] = I.edits[k] || {}; I.edits[k].hovSel = g; }
      return k;
    }
    return make ? idOf(I.el) : ((window.CompSync && CompSync.styleId(I.el, false)) || gsId(I.el));
  }
  function idOf(el) {
    // components v2: a layer of a component copy keeps its own style id (o-…), the main's in a variant goes to v__…
    const cid = window.CompSync && CompSync.styleId(el, true); if (cid) return cid;
    let id = gsId(el);
    if (!id) { id = Math.random().toString(36).slice(2, 8); el.setAttribute("data-gs-id", id); }   // missing or unsafe: a fresh one
    el.classList.add("gse-" + id);
    return id;
  }
  // several picked: an action that measures or reads the element (size mode, position, stack/grid, a text style, filters,
  // transforms) runs once for EACH of them with its own measurements; true = done here
  function fanEach(fn) {
    if (I._fan || !I.el || !(window.Multi && Multi.count() > 1 && Multi.has(I.el))) return false;
    I._fan = true; try { Multi.list().forEach((x) => { if (x.isConnected) withEl(x, fn); }); } finally { I._fan = false; }
    return true;
  }
  const WORDS_P = /^(color|font-weight|font-style|font-family|font-size|letter-spacing|text-decoration-line|text-decoration-color|text-transform|background-color|-webkit-text-fill-color)$/;
  function setProp(prop, value) {
    const el = I.el; if (!el) return;
    // B17: the picture taken away (another fill, none) takes its description with it — never a label for a picture that is gone
    if (prop === "background-image" && value && !/url\(/i.test(String(value)) && bp() === "desktop" && el.hasAttribute && el.hasAttribute("data-gs-alt") && altClear(el)) { if (E.markDirty) E.markDirty(); }
    // QA B4 + review 2026-11-22: turning a Div horizontal / stretched is when an older ratio lock (height: auto, saved before
    // the fix) gets stretched — its locked children move over to the fixed height right then, as part of this edit. A site
    // nobody edits keeps its old locks exactly as they are.
    if ((prop === "flex-direction" || prop === "align-items") && value && !I._lockFix) {
      I._lockFix = true;
      try {
        [...el.children].forEach((k) => {
          const kid = k.getAttribute && k.getAttribute("data-gs-id"), e_ = kid && I.edits[kid];
          if (!e_) return;
          Object.values(e_).forEach((b) => { if (b && typeof b === "object" && String(b["--gs-lock"]) === "1" && b.height === "auto") b.height = LOCK_H; });
        });
      } finally { I._lockFix = false; }
    }
    // a border colour picked while the border is 0 (tester report 2026-11-17 "Border color hidden until a size is set"): the
    // colour row always shows now, and picking a colour gives that side a 1px solid border, so the colour is seen at once
    { const bm = /^border(?:-(top|right|bottom|left))?-color$/.exec(prop);
      if (bm && value && !/^(transparent|initial|inherit|unset|none)$/i.test(String(value).trim())) {
        const wp = bm[1] ? `border-${bm[1]}-width` : "border-width", sp = bm[1] ? `border-${bm[1]}-style` : "border-style", k = bm[1] ? bm[1][0].toUpperCase() + bm[1].slice(1) : "Top";
        let w = 0; try { w = parseFloat(cs()["border" + k + "Width"]) || 0; } catch (e) {}
        if (!w && !(parseFloat(own(wp) || "") > 0)) { setProp(wp, "1px"); if (!own(sp)) setProp(sp, "solid"); } } }
    // a group (a stack that keeps the layout exactly as it was: display contents, multi.js) becomes a normal stack the first
    // time it is styled — a size, a gap, a colour mean nothing on a box that takes no room
    if (el.hasAttribute && el.hasAttribute("data-gs-group") && prop === "display" && value && !/^(contents|none)$/.test(String(value))) {
      el.removeAttribute("data-gs-group");                  // Layout → Stack / Grid: it is a real box now
      if (window.Editor && Editor.showLayers) setTimeout(() => Editor.showLayers(), 30);
    }
    if (el.hasAttribute && el.hasAttribute("data-gs-group") && prop !== "display" && value !== "" && value != null) {
      el.removeAttribute("data-gs-group"); I.setFor(el, { display: "flex", "flex-direction": "column" }, true);
      if (window.Editor && Editor.showLayers) setTimeout(() => Editor.showLayers(), 30);
    }
    if (WORDS_P.test(prop) && E.wordsWrap && E.typing && E.typing()) {          // words highlighted in the text: they get it
      const sp = E.wordsWrap(el); if (sp && sp !== el) { withEl(sp, () => setProp(prop, value)); I.show(sp); return; }
    }
    // several picked: the same change goes to each of the others too (one undo step, each its own rule)
    if (!I._fan && window.Multi && Multi.count() > 1 && Multi.has(el)) {
      const hold = LIVE_BATCH.test(prop); if (hold) liveHold++;
      I._fan = true; try { Multi.list().forEach((x) => { if (x !== el && x.isConnected) withEl(x, () => setProp(prop, value)); }); } finally { I._fan = false;
        if (hold) { liveHold--; if (livePend) queueMicrotask(() => { if (livePend && !liveHold) liveStyle(); }); } }   // (drawn below with this one's change; the microtask covers an early return)
    }
    // a size set on the whole text reaches every word in it (2026-11-11: "When two text has different font sizes, when I
    // change the font size … by selecting the full text layer, it only changes the last selected text. But, it should reset
    // both text to the last font size"): words with a size of their own take the text's size again. Colours, weights and
    // fonts of styled words stay: those are a design choice (an accent word), not a size.
    if (/^(font-size|line-height|letter-spacing)$/.test(prop) && value && !I._words && !(E.typing && E.typing())) {
      const win = E.getDoc().defaultView, mine = win.getComputedStyle(el).getPropertyValue(prop);
      const words = [...el.querySelectorAll("span, em, strong, b, i, a, small, mark, u, s, code")].filter((x) => !x.closest("svg") &&
        /^inline/.test(win.getComputedStyle(x).display) && x.textContent.trim() && win.getComputedStyle(x).getPropertyValue(prop) !== mine);
      if (words.length) { I._words = true; try { words.forEach((x) => withEl(x, () => setProp(prop, "inherit"))); } finally { I._words = false; } }
    }
    const id = eid(true), b = bp();
    I.edits[id] = I.edits[id] || {}; I.edits[id][b] = I.edits[id][b] || {};
    if (DROP_SH.has(prop) && value !== "" && value != null) Object.keys(I.edits[id][b]).forEach((k) => { if (covers(prop, k)) delete I.edits[id][b][k]; });
    // a value written on the element itself (the AI's style="color: … !important") beats every edit, so a change here did
    // nothing (2026-11-11: "I cannot change the color here"): it moves into the edits — as the all-devices value when
    // this change is for one device or the hover look — and leaves the element
    if (value !== "" && value != null && el.style && el.style.getPropertyValue(prop) && !String(prop).startsWith("--")) {
      if (b !== "desktop") { const dk = I.edits[id].desktop = I.edits[id].desktop || {}; if (dk[prop] == null) dk[prop] = el.style.getPropertyValue(prop); }
      el.style.removeProperty(prop); if (!el.getAttribute("style")) el.removeAttribute("style");
      if (E.markDirty) E.markDirty();
    }
    // a width typed wider than a hidden wrapper allows (it came out smaller than asked): the wrapper is let go (liftWrappers)
    if (prop === "width" && /^\d+(\.\d+)?px$/.test(String(value)) && !I._fan && b === "desktop" && !I._lifting)
      requestAnimationFrame(() => { if (!el.isConnected || el.getBoundingClientRect().width >= parseFloat(value) - 1) return;
        // its own max width holds it (a cap set on purpose): that is the limit, not a wrapper (QA 2026-11-16)
        const mw = el.ownerDocument.defaultView.getComputedStyle(el).maxWidth; if (/px$/.test(mw) && parseFloat(mw) < parseFloat(value) - 1) return;
        I._lifting = true; try { if (liftWrappers(el)) { E.save && E.save(); if (I.el === el) I.show(el); } } finally { I._lifting = false; } });
    // a plain box (blocks on top of each other) becomes a real stack the first time its layout is changed;
    // --gs-auto marks that, so Show after Hide and the Layout reset put it back the right way
    if (LAYOUT.includes(prop) && value && !/flex|grid/.test(cs().display)) {
      // 2026-11-12: a Gap on a text box stretched its pill label and button to the full width — in a stack every
      // item fills the width, but inline things (chips, buttons, badges) were only as wide as their words. They keep that.
      const keepInl = inlineKeep();
      foldMargins(prop === "flex-direction" ? value === "column" : true);
      keepInl();
      setProp("display", "flex"); setProp("--gs-auto", "flex");
      if (prop !== "flex-direction") setProp("flex-direction", "column");
    }
    // ratio locked: a typed height sets the width that gives it (the height itself stays "follow"); a height that isn't a
    // number (Viewport, %) can't keep a ratio, so the lock lets go
    if (prop === "height" && value && !/^(auto|fit-content)$/.test(value) && b !== "hover" && ratioLocked()) {
      if (/^[\d.]+px$/.test(String(value))) { setProp("width", Math.max(1, Math.round(parseFloat(value) * ratioOf()))  + "px"); return; }
      setProp("--gs-lock", ""); setProp("aspect-ratio", "");
      if (String(ownUp("--gs-lock")[0] || "") === "1") setProp("--gs-lock", "0");
      if (ownUp("aspect-ratio")[0]) setProp("aspect-ratio", "auto");
    }
    if (prop === "gap" && value) { delete I.edits[id][b]["row-gap"]; delete I.edits[id][b]["column-gap"]; }   // one Gap wins over a dragged one
    // 2026-10-31: Align Left left a chip in the middle — it centred itself (auto margins / its own align-self), which
    // beats the box's Align. Like Framer, the box's Align moves every item: such items drop their own centring.
    if (prop === "align-items" && value && /flex/.test(cs().display)) {
      const col = cs().flexDirection.startsWith("column"), win = E.getDoc().defaultView, ms = col ? ["margin-left", "margin-right"] : ["margin-top", "margin-bottom"];
      [...el.children].forEach((k) => { const kc = win.getComputedStyle(k); if (kc.display === "none" || /absolute|fixed/.test(kc.position)) return;
        const [m1, m2] = ms.map((m) => parseFloat(kc.getPropertyValue(m)) || 0);
        const selfish = !/^(auto|normal)$/.test(kc.alignSelf), centred = m1 > 0.5 && m2 > 0.5 && Math.abs(m1 - m2) < 2;
        if (selfish || centred) withEl(k, () => { if (selfish) setProp("align-self", "auto"); if (centred) ms.forEach((m) => setProp(m, "0px")); }); });
    }
    // Layers skips wrappers that hold just one thing (a section's ".container"), so the box's Align never reached what is
    // inside them: a card wider than its container stuck out on the right and "Center" did nothing (2026-11-11:
    // "I am trying to make this purple section centered"). Left / Center / Right goes through those hidden wrappers too.
    if ((prop === "align-items" || prop === "justify-content") && /^(flex-start|center|flex-end|start|end|stretch)$/.test(value || "") && /flex/.test(cs().display) && E.layerKids) {
      const col = cs().flexDirection.startsWith("column");
      if (col === (prop === "align-items")) {                       // the left-right one
        const hv = value === "stretch" ? "stretch" : value, seen = new Set();
        E.layerKids(el).forEach((k) => { for (let p = k.parentElement; p && p !== el && p.parentElement; p = p.parentElement) seen.add(p); });
        [...seen].reverse().forEach((w) => { if (w === el || !el.contains(w)) return; withEl(w, () => setProp("align-items", hv)); });
      }
    }
    if (/^(gap|row-gap|column-gap)$/.test(prop) && value && /flex/.test(cs().display)) {      // a Gap you set is the space you get
      if (/^space-/.test(cs().justifyContent)) setProp("justify-content", "flex-start");
      const col = cs().flexDirection.startsWith("column"), win = E.getDoc().defaultView, ms = col ? ["margin-top", "margin-bottom"] : ["margin-left", "margin-right"];
      [...el.children].forEach((k) => { const kc = win.getComputedStyle(k);
        if (kc.display !== "none" && !/absolute|fixed/.test(kc.position) && ms.some((m) => parseFloat(kc.getPropertyValue(m)) > 0)) withEl(k, () => ms.forEach((m) => setProp(m, "0px"))); });
    }
    if (prop === "display" && !value && own("--gs-auto")) value = own("--gs-auto") === "grid" ? "grid" : "flex";
    if (prop === "display" && value === "none" && cs().display !== "none") setProp("--gs-disp", cs().display);          // how it showed, for Show on a smaller device
    if (prop === "display" && !value && b !== "desktop" && b !== "hover" && ownUp("display")[0] === "none" && own("display") === undefined)
      value = ownUp("--gs-disp")[0] || "block";                                    // hidden on a bigger device: Show here writes the real display back
    if (prop === "--gs-auto" && !value && /^(flex|grid)$/.test(own("display") || "")) delete I.edits[id][b].display;
    if (prop === "--gs-auto" && !value && own("--gs-fold")) unfold();
    // a typed size (or a handle drag) is Fixed: an item set to Fill along its stack stops growing (Fixed / Hug / Fill)
    if (/^(width|height)$/.test(prop) && /px$/.test(String(value || "")) && String(ownUp("flex-grow")[0] || "") === "1" && (prop === "width" ? boxOf(el).row : boxOf(el).col)) {
      setProp("flex-grow", "0"); setProp("flex-basis", "auto");
    }
    if (value === "" || value == null) delete I.edits[id][b][prop]; else I.edits[id][b][prop] = value;
    liveStyle(); persist();
    if (prop === "display" && E.showLayers) { clearTimeout(I._lyT); I._lyT = setTimeout(() => { const L = document.getElementById("layers"); if (L && !L.hidden) E.showLayers(); }, 40); }   // the eye in Layers follows at once
  }
  // 2026-10-24: no margins, like Framer — space between items is the Gap of the box holding them. A plain box
  // spaced its items with margins, so on the switch to a stack that space moves into the Gap: the smallest step becomes
  // the gap, a bigger step keeps only its extra (so nothing jumps), and the items' ids go in --gs-fold for the reset
  const MARGINS = ["margin-top", "margin-bottom"];
  function inlineKeep() {                        // measured before a plain box turns into a stack; call the result after
    const win = E.getDoc().defaultView, ta = cs().textAlign;
    const keep = /center/.test(ta) ? "center" : /right|end/.test(ta) ? "flex-end" : "flex-start";
    const inl = [...I.el.children].filter((k) => { const kc = win.getComputedStyle(k); return /^inline/.test(kc.display) && !/absolute|fixed/.test(kc.position) && !/^(SCRIPT|STYLE|TEMPLATE|BR)$/.test(k.tagName); });
    return () => inl.forEach((k) => withEl(k, () => setProp("align-self", keep)));
  }
  // ratio lock: "--gs-lock" marks it, "aspect-ratio" keeps it, the height is left to follow. Follow is "fit-content", not
  // "auto" (QA 2026-11-22 B4: a 15px icon in a row Div came out 15 x 160, "Height: Fill"): a row stretches every item whose
  // height is auto, over its aspect-ratio; fit-content is never stretched and still takes its height from the ratio
  const LOCK_H = "fit-content";
  // locks saved before (height: auto) are written the same way: ws/gsedits.py lockH() does the same
  // review 2026-11-22: existing locks are NOT rewritten (an untouched site must look the same); only a lock set from now
  // on gets LOCK_H (setRatioLock), and locking again moves an old one over. Kept as a function for gsedits.py parity.
  const lockH = (props) => props;
  function ratioLocked() { return String(ownUp("--gs-lock")[0] || "") === "1"; }
  function ratioOf() { const m = /^\s*([\d.]+)\s*(?:\/\s*([\d.]+))?/.exec(String(ownUp("aspect-ratio")[0] || "")); if (m) return parseFloat(m[1]) / (m[2] ? parseFloat(m[2]) : 1) || 1;
    const r = I.el.getBoundingClientRect(); return r.height ? r.width / r.height : 1; }
  function setRatioLock(on) {
    const r = I.el.getBoundingClientRect(), w = Math.max(1, Math.round(r.width)), h = Math.max(1, Math.round(r.height));
    if (on) { setProp("--gs-lock", "1"); setProp("aspect-ratio", `${w} / ${h}`); setProp("height", LOCK_H); }
    else {
      setProp("--gs-lock", ""); setProp("aspect-ratio", "");
      // locked on a bigger device: this device says "not locked" for itself (removing nothing here left it locked)
      if (String(ownUp("--gs-lock")[0] || "") === "1") setProp("--gs-lock", "0");
      if (ownUp("aspect-ratio")[0]) setProp("aspect-ratio", "auto");
      if (r.height) setProp("height", h + "px");
    }
  }
  function withEl(el, fn) { const keep = I.el; I.el = el; try { fn(); } finally { I.el = keep; } }
  function foldMargins(col) {
    const win = E.getDoc().defaultView;
    const kids = [...I.el.children].filter((k) => { const s = win.getComputedStyle(k); return s.display !== "none" && !/absolute|fixed/.test(s.position); });
    if (!kids.length) return;
    const r = kids.map((k) => k.getBoundingClientRect());
    const steps = r.slice(1).map((x, i) => Math.max(0, Math.round(x.top - r[i].bottom)));
    const gap = steps.length ? Math.min(...steps) : 0;
    if (gap) { const id = idOf(I.el), b = bp(); I.edits[id] = I.edits[id] || {}; (I.edits[id][b] = I.edits[id][b] || {}).gap = gap + "px"; }     // straight in: setProp would start the switch again
    const ids = [];
    kids.forEach((k, i) => withEl(k, () => {
      const extra = col && i > 0 ? steps[i - 1] - gap : 0;
      setProp("margin-top", extra ? extra + "px" : "0px"); setProp("margin-bottom", "0px"); ids.push(idOf(k));
    }));
    setProp("--gs-fold", ids.join(" "));
  }
  function unfold() {
    const b = bp();
    String(own("--gs-fold")).split(" ").forEach((kid) => { const e = okId(kid) && (I.edits[kid] || {})[b]; if (e) MARGINS.forEach((m) => delete e[m]); });
    delete I.edits[idOf(I.el)][b]["--gs-fold"];
  }
  function ownUp(prop) {                         // own, else what the bigger devices set (→ [value, where]); Hover has no cascade
    const b = bp(), id = eid(false); if (!id || !I.edits[id]) return [undefined, ""];
    const chain = DV.chain(b);
    for (const x of chain) { const v = (I.edits[id][x] || {})[prop]; if (v !== undefined) return [v, x === b ? "" : x]; }
    return [undefined, ""];
  }
  // a shorthand ("150px 24px", "8px 16px 4px") split into its four sides / corners, CSS order (2026-11-19: "When I
  // change any value here, all gets reset": the whole "150px 24px" was copied into each side, which is not a valid side)
  function quad(v) {
    const t = String(v ?? "").split("/")[0].trim().split(/\s+(?![^(]*\))/).filter(Boolean);
    if (!t.length) return ["0px", "0px", "0px", "0px"];
    return [t[0], t[1] ?? t[0], t[2] ?? t[0], t[3] ?? t[1] ?? t[0]];
  }
  function own(prop) { const id = eid(false); return id && I.edits[id] && I.edits[id][bp()] ? I.edits[id][bp()][prop] : undefined; }
  // ---------- where a value comes from, and resetting it (G3 phase 1 / QA B15, 2026-11-22) ----------
  // Only when the workspace lists "devsrc" (wsd.CAPS): with an older workspace the panel is exactly as before. Nothing here
  // writes anything by itself: a value is only removed when the person presses a reset. ownUp() above stays as it is for its
  // callers (review #7); this reading is for the panel's display and resets only: it also reads a shorthand that covers a side
  // on the same device (padding → padding-top), the way the CSS cascade does.
  const devsrc = () => !!(window.GS && typeof GS.can === "function" && GS.can("devsrc"));
  const SH_OF = (prop) => [...DROP_SH].filter((s) => covers(s, prop));
  const CORN_ = ["top-left", "top-right", "bottom-right", "bottom-left"];
  // the longhands a shorthand is made of, in its own order (padding → padding-top, -right, -bottom, -left)
  function shParts(sh) {
    if (sh === "gap") return ["row-gap", "column-gap"];
    if (sh === "inset") return SIDES_.slice();
    if (sh === "border-radius") return CORN_.map((c) => `border-${c}-radius`);
    const bm = /^border-(width|style|color)$/.exec(sh); if (bm) return SIDES_.map((x) => `border-${x}-${bm[1]}`);
    return SIDES_.map((x) => `${sh}-${x}`);
  }
  // a shorthand's value split into its parts ("48px 24px" → 48 24 48 24; gap "8px 16px" → row 8, column 16)
  function shSplit(sh, v) {
    if (sh === "gap") { const t = String(v ?? "").trim().split(/\s+(?![^(]*\))/).filter(Boolean); return [t[0] || "0px", t[1] || t[0] || "0px"]; }
    return quad(v);
  }
  // the value of prop on the first of these devices that sets it (itself, or a shorthand covering it) → {v, from, sh}
  function devWalk(e, prop, devs) {
    for (const x of devs) {
      const r = e && e[x]; if (!r || typeof r !== "object") continue;
      if (r[prop] !== undefined && r[prop] !== "") return { v: r[prop], from: x, sh: "" };
      if (DROP_SH.has(prop)) { const k = Object.keys(r).find((k_) => covers(prop, k_) && r[k_] !== undefined && r[k_] !== ""); if (k) return { v: r[prop], from: x, sh: "" }; }
      for (const sh of SH_OF(prop)) if (r[sh] !== undefined && r[sh] !== "") { const i = shParts(sh).indexOf(prop); return { v: i >= 0 ? shSplit(sh, r[sh])[i] : r[sh], from: x, sh }; }
    }
    return null;
  }
  // own (set on this device) · inherited (a bigger device sets it) · design (nothing set: the site's own CSS)
  function srcOf(prop) {
    const b = bp(); if (b === "hover" || !I.el) return null;
    const id = eid(false), e = id && I.edits[id];
    const w = e ? devWalk(e, prop, DV.chain(b)) : null;
    // Auto text sizes (G3 phase 2): a size from a bigger device is shrunk here → "Auto"
    if (w && w.from !== b && (prop === "font-size" || prop === "line-height") && b !== "desktop" && DV.autoOn() && !id.startsWith("hg-")) {
      const a = DV.autoFor(e, b, I.devices); if (a && a[prop]) return { v: a[prop], from: "auto", base: w.from, baseV: w.v, own: false };
    }
    if (!w) return { from: "design", own: false };
    return { v: w.v, from: w.from, sh: w.sh, own: w.from === b };
  }
  const devName = (id) => (DV.get(id) || {}).name || (id === "desktop" ? "Desktop" : id);
  const srcVal = (v, prop) => { if (v === undefined || v === null || v === "") return ""; try { const t = shown(v, prop); return t === "" ? String(v) : String(t) + (/^-?[\d.]+$/.test(String(t)) ? "px" : ""); } catch (e) { return String(v); } };
  // what a reset of these settings on this device gives back, said by device (plan §2.2: "Back to the original design" on a
  // phone really meant "go back to the Tablet value")
  function resetTitle(props) {
    const b = bp();
    if (!devsrc() || b === "hover") return "Back to the original design";
    if (b === "desktop") return "Back to the design";
    const id = eid(false), e = id && I.edits[id], up = DV.chain(b).slice(1);
    const hits = (props || []).map((p) => (e ? devWalk(e, p, up) : null)).filter(Boolean);
    if ((props || []).length === 1 && props[0] === "font-size" && e && DV.autoOn() && !id.startsWith("hg-")) {     // Auto text sizes: what the reset gives back
      const t_ = Object.assign({}, e, { [b]: Object.assign({}, e[b] || {}) }); delete t_[b]["font-size"];
      const a_ = DV.autoFor(t_, b, I.devices); if (a_) return `Back to Auto (${a_["font-size"]})`; }
    if (!hits.length) return "Back to the design";
    if ((props || []).length === 1) { const v = hits[0].v !== undefined ? srcVal(hits[0].v, props[0]) : ""; return `Use the ${devName(hits[0].from)} value${v ? ` (${v})` : ""}`; }
    const names = up.filter((x) => hits.some((h) => h.from === x)).map(devName);       // nearest first
    return `Use the ${names.join(" and ")} values`;
  }
  // one setting back to where it comes from on this device. A side set through this device's shorthand (padding: 10px)
  // gives its value to the other sides first, so they keep how they look (risk #5: a side reset never wipes the others);
  // a shorthand field clears the sides it covers too. Several picked: each one, measured on its own.
  function resetOne(prop) {
    const b = bp(), id = eid(false), r = id && I.edits[id] && I.edits[id][b]; if (!r) return;
    if (DROP_SH.has(prop)) { Object.keys(r).filter((k) => covers(prop, k)).forEach((k) => setProp(k, "")); setProp(prop, ""); return; }
    if (r[prop] === undefined) {
      const sh = SH_OF(prop).find((s) => r[s] !== undefined && r[s] !== "");
      if (sh) { const parts = shParts(sh), vals = shSplit(sh, r[sh]);
        parts.forEach((n, i) => { if (n !== prop && r[n] === undefined && vals[i] !== undefined) setProp(n, vals[i]); });
        setProp(sh, ""); }
    }
    setProp(prop, "");
  }
  function resetField(prop) {
    if (!I.el) return;
    const els = window.Multi && Multi.count() > 1 && Multi.has(I.el) ? Multi.list().filter((x) => x.isConnected) : [I.el];
    const fan = I._fan; I._fan = true;
    try { els.forEach((x) => withEl(x, () => resetOne(prop))); } finally { I._fan = fan; }
    if (E.markDirty) E.markDirty();
  }
  // a field's source look: data-src="own" + a dot that resets it, or data-src="inh" (grey) with "From Tablet · 24px"
  function srcMark(prop, opts) {
    if (!devsrc() || opts.nosrc) return { attr: "", dot: "", title: "" };
    const s = srcOf(prop); if (!s || s.from === "design") return { attr: "", dot: "", title: "" };
    if (s.own) { const t = resetTitle([prop]);
      return { attr: ' data-src="own"', title: "", dot: `<span class="fd-dot" data-fdreset="${esc(prop)}" role="button" title="${esc(t)}" aria-label="${esc(t)}"></span>` }; }
    if (s.from === "auto") return { attr: ' data-src="auto"', dot: '<span class="src-auto" aria-hidden="true">Auto</span>', title: `Auto · ${s.v} (${devName(s.base)} ${s.baseV} shrinks on smaller screens)` };
    const v = srcVal(s.v, prop);
    return { attr: ' data-src="inh"', dot: "", title: `From ${devName(s.from)}${v ? " · " + v : ""}` };
  }
  // "Changed on: Tablet × Phone ×" under the panel's title: this element's changes kept for the other devices (its
  // decorations' too, review #13; hover looks are not a device). The name shows that device, × clears that device only.
  function devChips() {
    if (!devsrc() || !I.el) return "";
    const b = bp(); if (b === "hover") return "";
    const id = eid(false), e = id && I.edits[id]; if (!e) return "";
    const has = (d) => (e[d] && typeof e[d] === "object" && Object.keys(e[d]).length > 0) ||
      !!(e.deco && typeof e.deco === "object" && Object.values(e.deco).some((w) => w && typeof w === "object" && w[d] && typeof w[d] === "object" && Object.keys(w[d]).length));
    const ds = DV.list().filter((d) => d.id !== b && has(d.id));
    if (!ds.length) return "";
    return `<div class="dev-chg"><span class="dev-chg-l">Changed on</span>${ds.map((d) => `<span class="dev-chip"><button type="button" class="dev-chip-n" data-devgo="${d.id}" title="Show ${esc(d.name)}">${esc(d.name)}</button><button type="button" class="dev-chip-x" data-devclr="${d.id}" title="Clear this element's ${esc(d.name)} changes" aria-label="Clear this element's ${esc(d.name)} changes">${IC.close || "×"}</button></span>`).join("")}</div>`;
  }
  // the workspace's list arrives (or changes, another site opened): the open panel is drawn again with or without the sources,
  // unless a field is being typed in
  // a field's dot resets that one setting on this device, wherever the field is drawn (the panel, a popover); the field
  // never takes the focus from it
  ["pointerdown", "mousedown"].forEach((t) => document.addEventListener(t, (e) => { if (e.target && e.target.closest && e.target.closest("[data-fdreset]")) { e.preventDefault(); e.stopPropagation(); } }, true));
  document.addEventListener("click", (e) => { const b = e.target && e.target.closest && e.target.closest("[data-fdreset]"); if (!b || !I.el) return;
    e.preventDefault(); e.stopPropagation(); resetField(b.dataset.fdreset); I.show(I.el); }, true);
  addEventListener("gscaps", () => { const box = $("insp"); if (I.el && box && !box.contains(document.activeElement)) I.show(I.el); });
  function clearDev(d) {
    const id = eid(false), e = id && I.edits[id]; if (!e || !/^(desktop|tablet|phone|c[1-9])$/.test(d)) return;
    const r = e[d];
    if (r && r["--gs-fold"]) String(r["--gs-fold"]).split(" ").forEach((kid) => { const k = okId(kid) && (I.edits[kid] || {})[d]; if (k) MARGINS.forEach((m) => delete k[m]); });
    delete e[d];
    if (e.deco && typeof e.deco === "object") Object.values(e.deco).forEach((w) => { if (w && typeof w === "object") delete w[d]; });
    liveStyle(); persist(); if (E.markDirty) E.markDirty();
  }

  // ---------- reading what the element looks like now ----------
  // the mouse is still on the element right after the click that picked it: the design's own :hover rules then show (a
  // link's hover white, a button's hover fill) and the panel read those (2026-11-11: "I cannot change this text or
  // button color": canvas green, panel FFFFFF). Read the regular look: the matching hover rules are blanked for one read.
  let csSnap = null;
  // the page's :hover rules, collected once per page and set of stylesheets (2026-11-20 "the builder feels laggy": every
  // click walked every rule of every stylesheet, ~17 ms on a big page); only the few hover rules are tested against el
  let hovCache = null;
  const hovList = (d) => {
    const sheets = [...d.styleSheets].filter((sh) => !(sh.ownerNode && /^gs-ed-/.test(sh.ownerNode.id || "")));
    const sig = sheets.map((sh) => { try { return (sh.href || "i") + ":" + sh.cssRules.length; } catch (e) { return "x"; } }).join("|");
    if (hovCache && hovCache.d === d && hovCache.sig === sig) return hovCache.list;
    const list = [], walk = (rules, media) => { for (const r of rules) {
      if (r.cssRules && !r.selectorText) { const m = r.media && r.media.mediaText; try { walk(r.cssRules, m ? (media || []).concat(m) : media); } catch (e) {} continue; }
      if (r.selectorText && /:hover\b/.test(r.selectorText)) list.push({ r, media });
    } };
    for (const sh of sheets) { try { walk(sh.cssRules, null); } catch (e) {} }
    hovCache = { d, sig, list }; return list;
  };
  const hovRules = (el) => { const out = [], W = el.ownerDocument.defaultView, mq = new Map();
    const mm = (m) => { let v = mq.get(m); if (v === undefined) { v = W.matchMedia(m).matches; mq.set(m, v); } return v; };   // one check per media text, not per rule
    for (const { r, media } of hovList(el.ownerDocument)) {
      if (media && !media.every(mm)) continue;
      if (r.style && r.style.length) { try { if (el.matches(r.selectorText) || el.closest(r.selectorText.split(",").filter((x) => /:hover\b/.test(x)).map((x) => x.replace(/(:hover\b[^ >+~]*)[ >+~].*$/, "$1")).join(","))) out.push(r); } catch (e) {} }
    }
    return out; };
  const cs = () => { const el = I.el, W = E.getDoc().defaultView;
    let hov = false; try { hov = el.matches(":hover") && !hovOn(); } catch (e) {}
    if (!hov) return W.getComputedStyle(el);
    if (csSnap && csSnap.el === el) return csSnap.c || W.getComputedStyle(el);
    // no hover rule touches el (most clicks): remembered for this task too (2026-11-23 "every click is taking some time":
    // the panel reads cs() dozens of times per selection and each one re-tested every :hover rule of an imported page)
    const rs = hovRules(el); if (!rs.length) { csSnap = { el, c: null }; setTimeout(() => { csSnap = null; }, 0); return W.getComputedStyle(el); }
    const keep = rs.map((r) => r.style.cssText), c = {}; rs.forEach((r) => { r.style.cssText = ""; });
    try { const live = W.getComputedStyle(el);
      for (let i = 0; i < live.length; i++) { const k = live[i], v = live.getPropertyValue(k); c[k] = v; const cam = k.replace(/^-webkit-/, "webkit-").replace(/-([a-z])/g, (m, x) => x.toUpperCase()); c[cam] = v; if (cam.startsWith("webkit")) c["W" + cam.slice(1)] = v; }
      c.length = live.length;
    } finally { rs.forEach((r, i) => { r.style.cssText = keep[i]; }); }
    c.getPropertyValue = (k) => c[k] == null ? "" : c[k];
    csSnap = { el, c }; setTimeout(() => { csSnap = null; }, 0);
    return c; };
  const px = (v) => { const n = parseFloat(v); return isNaN(n) ? 0 : Math.round(n * 10) / 10; };
  // a value as the field shows it. A formula the AI or the design wrote (2026-11-19: "Why Min Height is 0?" — the hero's
  // min-height is max(680px, 94vh); calc(), min(), clamp() and var() all showed 0) shows the number it works out to on this
  // device, measured on a hidden probe beside the element; nothing is written back until the field is changed by hand.
  const FORMULA = /\b(calc|min|max|clamp|var)\(/i;
  function resolveLen(t, prop) {
    try {
      const el = I.el, host = (el && el.parentElement) || (E.getDoc && E.getDoc().body); if (!host) return 0;
      const d = host.ownerDocument, pr = d.createElement("div"), P = /^(top|right|bottom|left)$/.test(prop) ? "width" : prop || "width";
      pr.style.cssText = "position:absolute;visibility:hidden;pointer-events:none;box-sizing:content-box;padding:0;border:0;margin:0;width:0;height:0;min-width:0;min-height:0";
      pr.style.setProperty(P, t); host.appendChild(pr);
      const cv = d.defaultView.getComputedStyle(pr).getPropertyValue(P); pr.remove();
      return /^-?[\d.]+px$/.test(cv) ? px(cv) : px(t);
    } catch (e) { return px(t); }
  }
  const shown = (v, prop) => { const t = String(v ?? "").trim(); if (!t || /^(none|normal|initial|unset)$/i.test(t)) return ""; if (t === "auto") return "auto"; const m = /^(-?[\d.]+)(%|vw|vh|em|rem)$/.exec(t); if (m) return Math.round(+m[1] * 10) / 10 + m[2]; return FORMULA.test(t) ? resolveLen(t, prop) : px(t); };
  // the browser reports mixed / see-through colours as color(srgb r g b / a): read as rgba (2026-11-11: the colour
  // window showed black at 100% for a theme colour at 50%)
  const normC = (v) => { const m = /^color\(srgb\s+([-\d.e]+)\s+([-\d.e]+)\s+([-\d.e]+)(?:\s*\/\s*([\d.]+%?))?\s*\)$/i.exec(String(v || "").trim());
    if (!m) return v; const k = (x) => Math.round(Math.max(0, Math.min(1, parseFloat(x))) * 255), a = m[4] == null ? 1 : /%$/.test(m[4]) ? parseFloat(m[4]) / 100 : parseFloat(m[4]);
    return a >= 1 ? `rgb(${k(m[1])}, ${k(m[2])}, ${k(m[3])})` : `rgba(${k(m[1])}, ${k(m[2])}, ${k(m[3])}, ${+a.toFixed(3)})`; };
  const toHex = (v) => { const c = document.createElement("canvas").getContext("2d"); c.fillStyle = "#000"; c.fillStyle = normC(v); const f = c.fillStyle;
    if (/^#/.test(f)) return f; const m = /rgba?\(([^)]*)\)/.exec(f); if (!m) return "#000000"; const q = m[1].split(/[\s,\/]+/).filter(Boolean);
    return "#" + q.slice(0, 3).map((x) => Math.max(0, Math.min(255, Math.round(parseFloat(x)))).toString(16).padStart(2, "0")).join(""); };
  const transparent = (v) => { v = normC(v); return !v || v === "transparent" || /rgba\([^)]*,\s*0\)$/.test(v); };
  // the text styles the customer added in Style (class gs-ts-<key> on the element)
  const myStyles = () => Object.entries((theme && theme.text) || {}).filter(([k, t]) => /^u-[a-z0-9-]+$/.test(k) && !(t && t.hidden)).map(([k, t]) => [k, t.name || k.slice(2)]);
  // a style's default tag: a custom dropdown (2026-11-14: "Use this as dropdown. There are 6 heading tags till H6, then
  // P tag"; more than 2 choices = our own dropdown, the Video card's .vdd look). Used here and in Styles (editor.js).
  const TAG_OPTS = [["", "Keep its own tag"], ["h1", "H1 · Heading 1"], ["h2", "H2 · Heading 2"], ["h3", "H3 · Heading 3"], ["h4", "H4 · Heading 4"],
    ["h5", "H5 · Heading 5"], ["h6", "H6 · Heading 6"], ["p", "P · Paragraph"]];
  const DD_CHEV = '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" aria-hidden="true"><path d="M18 9C18 9 13.58 15 12 15C10.42 15 6 9 6 9" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/></svg>';
  const DD_TICK = '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" aria-hidden="true"><path d="M5 14L8.5 17.5L19 6.5" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>';
  // our branded dropdown (the Video card's .vdd look): attr names the kind, opts = [[value, label], …] ("--" = a divider)
  const ddHtml = (attr, key, cur, opts, aria) => { const has = opts.some((o) => o[0] === cur), sel = has ? cur : (opts.find((o) => o[0] !== "--") || [""])[0];
    return `<div class="vdd" ${attr}="${esc(key)}" data-cur="${esc(sel)}"><button type="button" class="vdd-b" aria-haspopup="listbox" aria-expanded="false" aria-label="${esc(aria || "")}"><span>${esc((opts.find((o) => o[0] === sel) || ["", ""])[1])}</span>${DD_CHEV}</button>
      <div class="vdd-m" role="listbox" hidden>${opts.map(([v, l, cls, meta, edit]) => v === "--" ? '<hr class="vdd-hr">' : `<button type="button" role="option" data-v="${esc(v)}" class="${v === sel ? "on" : ""}${cls ? " " + cls : ""}" aria-selected="${v === sel}"${meta ? ` title="${esc(l)} · ${esc(meta)}"` : ""}><span>${esc(l)}</span>${meta ? `<i class="vdd-meta">${esc(meta)}</i>` : ""}${v === sel ? DD_TICK : ""}${edit ? `<b class="vdd-ed" data-ed="${esc(v)}" role="button" tabindex="-1" title="Edit this style" aria-label="Edit ${esc(l)}">${PENCIL}</b>` : ""}</button>`).join("")}</div></div>`; };
  const ddWire = (root, attr, onPick, onEdit) => root.querySelectorAll(`[${attr}]`).forEach((w) => {
    const bt = w.querySelector(".vdd-b"), m = w.querySelector(".vdd-m");
    const shut = () => { m.hidden = true; bt.setAttribute("aria-expanded", "false"); w.classList.remove("open"); document.removeEventListener("pointerdown", out, true); };
    const out = (e) => { if (!w.contains(e.target)) shut(); };
    bt.onclick = (e) => { e.preventDefault(); if (!m.hidden) return shut(); m.hidden = false; bt.setAttribute("aria-expanded", "true"); w.classList.add("open"); document.addEventListener("pointerdown", out, true); const on = m.querySelector(".on") || m.querySelector("[data-v]"); on && on.focus(); };
    m.onclick = (e) => { const ed = e.target.closest("[data-ed]"); if (ed && onEdit) { e.preventDefault(); e.stopPropagation(); shut(); return onEdit(ed.dataset.ed); }
      const o = e.target.closest("[data-v]"); if (!o) return; e.preventDefault(); shut(); const v = o.dataset.v;
      if (!o.classList.contains("act")) { w.dataset.cur = v; bt.querySelector("span").textContent = (o.querySelector("span") || o).textContent.trim();
        m.querySelectorAll("[data-v]").forEach((x) => { const on = x === o; x.classList.toggle("on", on); x.setAttribute("aria-selected", on); const t = x.querySelector("svg"); if (t) t.remove(); if (on) x.insertAdjacentHTML("beforeend", DD_TICK); }); }
      onPick(v, w.getAttribute(attr)); };
    m.onkeydown = (e) => { const os = [...m.querySelectorAll("[data-v]")], i = os.indexOf(document.activeElement);
      if (e.key === "ArrowDown" || e.key === "ArrowUp") { e.preventDefault(); e.stopPropagation(); (os[(i + (e.key === "ArrowDown" ? 1 : os.length - 1)) % os.length] || os[0]).focus(); }
      else if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); shut(); bt.focus(); }
      else if (e.key === "Enter" || e.key === " ") { e.preventDefault(); e.stopPropagation(); if (document.activeElement && document.activeElement.dataset.v != null) document.activeElement.click(); } };
  });
  I.tagDrop = (key, cur) => ddHtml("data-tagdd", key, TAG_OPTS.some((o) => o[0] === cur) ? cur : "", TAG_OPTS, "Default tag");
  I.wireTagDrop = (root, onPick) => ddWire(root, "data-tagdd", onPick);
  // the site's own kinds of text are text styles too (2026-11-14: "most sites we have created H1, H2 etc … Those are the
  // text style from now"): picking one makes the text that kind (its tag) with that kind's look
  const KINDS = [["h1", "Heading 1"], ["h2", "Heading 2"], ["h3", "Heading 3"], ["h4", "Heading 4"], ["h5", "Heading 5"], ["h6", "Heading 6"], ["p", "Paragraph"]];   // h4-h6 apart (QA 2026-11-18)
  const isKind = (k) => KINDS.some((x) => x[0] === k);
  const kindOfTag = (t) => /^H[1-6]$/.test(t) ? t.toLowerCase() : t === "P" ? "p" : "";
  // the style a text uses: an added style (class), else the kind it was made (kept when only its Tag was changed), else its tag's kind
  const curStyle = (el) => { const u = [...el.classList].find((x) => x.startsWith("gs-ts-")); if (u) return u.slice(6);
    const m = el.getAttribute("data-gs-ts"); if (m === "none") return ""; return m && isKind(m) ? m : kindOfTag(el.tagName); };
  // a style's size · line height where this text is (2026-11-18: "It shows 14px here, but here shows 21px"): the list
  // read a paragraph somewhere else on the page while the text sat in a section whose own rules make its paragraphs 21px.
  // Samples now sit beside the text, like pinKind does when the style is picked, so the list shows what picking gives here.
  // All samples go in at once and are read together (one style pass). Returns { key: "21px - 1.5em" } plus _diff = the text
  // no longer looks like its own style (its numbers differ from its style's sample).
  function tsMetas(el, keys, cur) {
    const out = {}, d = E.getDoc(); if (!d || !d.body || !keys.length) return out;
    const w = d.defaultView, fmt = (c) => { const fs = parseFloat(c.fontSize), lh = c.lineHeight === "normal" ? 1.2 : parseFloat(c.lineHeight) / fs; return fs ? [Math.round(fs), Math.round(lh * 100) / 100] : null; };
    const host = el && el.isConnected ? el.closest("[data-gs-part], [data-gs-collection], [data-gs-generated], [data-gs-item]") : null;
    // the style itself: one sample at the page's top level, the same one the Styles panel and picking a style read, so a
    // style shows ONE size everywhere (2026-11-18: "Same thing, 3 different data"); a text that differs is Edited
    void host; const at = [d.body, null];
    const probes = keys.map((k) => { const st = (!isKind(k) && theme && theme.text && theme.text[k]) || {};
      const x = d.createElement(isKind(k) ? k : (st.tag || "p")); if (!isKind(k)) x.className = "gs-ts-" + k;
      x.textContent = "Ag"; x.setAttribute("aria-hidden", "true"); x.setAttribute("data-gs-ed-probe", "");
      x.style.cssText = "position:absolute!important;left:-9999px!important;top:0!important;visibility:hidden!important;pointer-events:none!important";
      at[0].insertBefore(x, at[1]); return [k, x]; });
    try { probes.forEach(([k, x]) => { const v = fmt(w.getComputedStyle(x)); if (v) out[k] = `${v[0]}px - ${v[1]}em`; });
      if (cur && out[cur] && el && el.isConnected) { const v = fmt(w.getComputedStyle(el)); if (v) { out._self = `${v[0]}px - ${v[1]}em`; if (out._self !== out[cur]) out._diff = out._self; } } }
    finally { probes.forEach(([, x]) => x.remove()); }
    return out;
  }
  const TYPO = ["font-family", "font-size", "font-weight", "font-style", "line-height", "letter-spacing", "text-transform", "text-decoration-line"];
  // the Tag sits in Typography's "+" (2026-11-14: "the text style already contains a tag. If user wants to overlap the
  // tag, they can bring it from there"); it shows when brought in, or when the tag was already changed apart from the style
  const tagShown = (el) => !!el && (el._gsTagOn || el.hasAttribute("data-gs-ts"));
  // picking Heading 2 makes the text look like the site's Heading 2 (2026-11-14: "I am trying to change the text style,
  // but it's not working"): a class of the site's own (a hero title's 44px) kept the old look. A plain h2 of this site is read
  // on every device, and where the text differs it takes that look (theme colours and fonts stay linked to the theme)
  function pinKind(n, kind) {
    const d = E.getDoc(), w = d && d.defaultView, fr = document.getElementById("site"); if (!w || !n || !n.isConnected) return;
    // (never the colour: a heading on a dark section takes its section's light text, a sample elsewhere would turn it dark)
    const KEYS = ["font-family", "font-size", "font-weight", "font-style", "line-height", "letter-spacing", "text-transform"];
    const devs = [["desktop", 1440], ...(window.Devices ? Devices.small().map((v) => [v.id, Devices.view(v.id)]) : [])];
    const atW = (px, fn) => { if (!px || !fr) return fn(); const old = fr.style.width; fr.style.width = px + "px"; void fr.offsetWidth; void d.body.offsetWidth;
      try { return fn(); } finally { fr.style.width = old; void fr.offsetWidth; void d.body.offsetWidth; } };
    const look = (x) => { const c = w.getComputedStyle(x); return Object.fromEntries(KEYS.map((k) => [k, c.getPropertyValue(k)])); };
    const norm = (v) => String(v || "").replace(/["']/g, "").replace(/\s*,\s*/g, ",").trim().toLowerCase();
    const linked = (k, v) => {
      if (k === "color") { const sw = swatches().find((x) => x.hex === toHex(v)); return sw ? `var(${sw.name})` : v; }
      if (k === "font-family") { const f = ((theme && theme.fonts) || []).find((x) => norm(x.value) === norm(v)); return f ? `var(${f.name})` : v; }
      return v;
    };
    const ref = d.createElement(kind); ref.textContent = "Ag"; ref.setAttribute("aria-hidden", "true"); ref.setAttribute("data-gs-ed-probe", "");
    ref.style.cssText = "position:absolute!important;left:-9999px!important;top:0!important;visibility:hidden!important;pointer-events:none!important";
    // beside the text, so the section's own heading rules (".hero h2") apply too — except inside a component copy or a CMS
    // list, whose watchers would take the sample coming and going as an edit: there, at the section's top
    // the style itself, at the page's top level: the same sample the list and the Styles panel read (2026-11-18)
    d.body.appendChild(ref);
    try {
      devs.forEach(([id, px]) => {
        const want = atW(px, () => look(ref)), now = atW(px, () => look(n)), fix = {};
        KEYS.forEach((k) => { if (want[k] !== now[k]) fix[k] = linked(k, want[k]); });
        if (Object.keys(fix).length) I.setFor(n, fix, id === "desktop" ? true : id);
      });
    } finally { ref.remove(); }
  }
  // unlink a text from its style in one click (2026-11-16: "Add a unlink icon here and allow to unlink the style with
  // one click"): the text keeps exactly the look it has on every device (as its own values), the style no longer reaches it
  // (data-gs-ts="none": a heading is no longer "Heading 1" either, so Styles changes to Heading 1 leave it alone)
  function unlinkStyle() {
    if (fanEach(() => unlinkStyle())) { if (window.toast) toast("Unlinked. The texts keep their look; style changes no longer reach them."); return; }
    const el = I.el, d = E.getDoc(), w = d && d.defaultView, fr = document.getElementById("site"); if (!el || !w) return;
    const KEYS = ["font-family", "font-size", "font-weight", "font-style", "line-height", "letter-spacing", "text-transform", "text-decoration-line", "text-align"];
    const devs = [["desktop", 1440], ...(window.Devices ? Devices.small().map((v) => [v.id, Devices.view(v.id)]) : [])];
    const atW = (px, fn) => { if (!px || !fr) return fn(); const old = fr.style.width; fr.style.width = px + "px"; void fr.offsetWidth; void d.body.offsetWidth;
      try { return fn(); } finally { fr.style.width = old; void fr.offsetWidth; void d.body.offsetWidth; } };
    const norm = (v) => String(v || "").replace(/["']/g, "").replace(/\s*,\s*/g, ",").trim().toLowerCase();
    const font = (v) => { const f = ((theme && theme.fonts) || []).find((x) => norm(x.value) === norm(v)); return f ? `var(${f.name})` : v; };
    const looks = devs.map(([id, px]) => [id, atW(px, () => { const c = w.getComputedStyle(el); return Object.fromEntries(KEYS.map((k) => [k, c.getPropertyValue(k)])); })]);
    [...el.classList].filter((x) => x.startsWith("gs-ts-")).forEach((x) => el.classList.remove(x));
    el.setAttribute("data-gs-ts", "none");
    const base = looks[0][1];
    looks.forEach(([id, lk], i) => {
      // like the panel shows them: line height as a plain number (em), letter spacing in em, the size in whole px
      const fs = parseFloat(lk["font-size"]) || 16, r3 = (x) => Math.round(x * 1000) / 1000;
      const out = (k, v) => k === "font-family" ? font(v) : k === "line-height" && /px$/.test(v) ? String(r3(parseFloat(v) / fs))
        : k === "letter-spacing" && /px$/.test(v) ? r3(parseFloat(v) / fs) + "em" : k === "font-size" && /px$/.test(v) ? Math.round(parseFloat(v) * 10) / 10 + "px" : v;
      const fix = {}; KEYS.forEach((k) => { if (i === 0 || lk[k] !== base[k]) fix[k] = out(k, lk[k]); });
      if (Object.keys(fix).length) I.setFor(el, fix, id === "desktop" ? true : id);
    });
    E.markDirty(); I.show(el);
    if (window.toast && !I._fan) toast("Unlinked. The text keeps its look; style changes no longer reach it.");
  }
  I.unlinkStyle = () => unlinkStyle();
  // (2026-11-11: "set Text style just like Color styles to any text from this option bar")
  async function newStyleFromEl() {
    const el = I.el; if (!el) return;
    // a style's main size is the desktop one: made on Tablet or Phone it would make desktop text small
    if ((E.dev || "desktop") !== "desktop") { if (window.gsAlert) await gsAlert("Switch to Desktop to make a text style. Its Tablet and Phone sizes can be set in Styles.", { title: "New text style" }); return I.show(el); }
    // a default tag (2026-11-14): text that gets this style becomes this tag too; the Tag option can still change it
    let tagPick = /^(H[1-6]|P)$/.test(el.tagName) ? el.tagName.toLowerCase() : "";
    const ask = gsPrompt("Give the style a name. Any text can use it from Text style.", { title: "New text style", value: "Text style " + (myStyles().length + 1), yes: "Create",
      html: `<div class="ts-tagpick"><span>Tag</span>${I.tagDrop("new", tagPick)}</div>` });
    { const dl = [...document.querySelectorAll(".gsd")].pop();
      { const tp = dl && dl.querySelector(".ts-tagpick"), inp = dl && dl.querySelector(".gsd-in"); if (tp && inp) inp.after(tp); }     // the name first, then the tag
      if (dl) I.wireTagDrop(dl, (v) => { tagPick = v; }); }
    const name = await ask;
    if (!name || !name.trim()) return I.show(el);
    // the name as it's saved (letters, numbers, spaces, & ' -), never empty: else the style would quietly vanish
    const nm = name.replace(/[^\w\s&'-]/g, "").replace(/\s+/g, " ").trim().slice(0, 30) || "Text style " + (myStyles().length + 1);
    const c = cs(), r2 = (x) => Math.round(x * 100) / 100, props = { name: nm };
    const fs = parseFloat(c.fontSize); if (fs) props.size = r2(fs) + "px";
    const fw = Math.round((parseFloat(c.fontWeight) || 400) / 100) * 100; props.weight = String(Math.min(900, Math.max(100, fw)));
    if (/px$/.test(c.lineHeight) && fs) props.lh = String(r2(parseFloat(c.lineHeight) / fs));
    if (/px$/.test(c.letterSpacing)) props.ls = r2(parseFloat(c.letterSpacing)) + "px";
    if (c.textTransform && c.textTransform !== "none") props.case = c.textTransform;
    const fam = String(c.fontFamily || "").slice(0, 200); if (/^[#\w\s,.'"()-]+$/.test(fam)) props.font = fam;
    if (tagPick) props.tag = tagPick;
    const k = "u-" + Date.now().toString(36).slice(-6);
    const res = E.saveTextStyle ? await E.saveTextStyle(k, props) : { error: "old" };
    if (!res || !res.ok) { if (window.gsAlert) gsAlert(res && res.error === "ai_busy" ? "The AI is working on your site. Try again when it's done." : "Couldn't make the style. Please try again."); return I.show(el); }
    // the text it was made from follows the style from now on: its own size, weight … go (they'd win over the style)
    const OWN = ["font-family", "font-size", "font-weight", "line-height", "letter-spacing", "text-transform"];
    const clear = () => OWN.forEach((x) => { if (own(x) != null && own(x) !== "") setProp(x, ""); });
    if (!fanEach(clear)) clear();
    useStyle(k); if (window.toast) toast(`"${props.name}" made. Pick it in Text style on any text.`);
  }
  async function useStyle(k) {
    if (k === "__new") return newStyleFromEl();
    const many = window.Multi && Multi.count() > 1;
    // several texts picked: a heading / paragraph style goes on each in turn (2026-11-16: "Need to change multiple text
    // or color style at once"); each may change its tag (a new element), so the picks are kept as the new elements
    // (every style, also one with its own tag: one at a time, never all at once — a tag change replaces the element)
    if (many && Multi.has(I.el)) {
      const kind = isKind(k), st0 = (!kind && k && theme && theme.text && theme.text[k]) || {}, tg = kind ? k : st0.tag || "";
      const els = Multi.list().filter((x) => x.isConnected && (!kind || /^(H[1-6]|P)$/.test(x.tagName))), skipped = Multi.count() - els.length;
      if (!els.length) { if (window.toast) toast("Heading and paragraph styles go on text only."); return I.show(I.el); }
      const toH1 = tg === "h1" && els.filter((x) => x.tagName !== "H1" && /^(H[1-6]|P)$/.test(x.tagName)).length, hasH1 = !!E.getDoc().querySelector("h1");
      if (toH1 && (hasH1 || toH1 > 1) && !(await gsConfirm("Search engines expect one main heading per page.", { title: "More than one Heading 1", yes: "Make them Heading 1" }))) return I.show(I.el);
      Multi.clear(); const out = [];
      I._kindMany = true;
      try { for (const x of els) { if (!x.isConnected) continue; I.el = x; await useStyle(k); out.push(I.el && I.el.isConnected ? I.el : x); } }
      finally { I._kindMany = false; }
      Multi.set(out.filter((x) => x.isConnected));
      if (skipped && window.toast) toast(`${els.length} texts changed. ${skipped} picked item${skipped > 1 ? "s aren't" : " isn't"} text, so ${skipped > 1 ? "they were" : "it was"} left as is.`);
      return;
    }
    if (fanEach(() => useStyle(k))) return;
    let el = I.el; if (!el) return;
    const canTag = /^(H[1-6]|P)$/.test(el.tagName);
    const drop = () => { [...el.classList].filter((x) => x.startsWith("gs-ts-")).forEach((x) => el.classList.remove(x)); el.removeAttribute("data-gs-ts"); };
    const clearAll = (keys) => { const o = Object.fromEntries(keys.map((x) => [x, ""])); I.setFor(el, o, true); ((window.Devices && Devices.small()) || []).forEach((v) => I.setFor(el, o, v.id)); };
    if (isKind(k)) {
      if (!canTag) return I.show(el);
      // Heading 2 = the site's h2: the tag becomes h2 and the text's own font, size … go, so it looks exactly like the site's h2
      drop(); clearAll(TYPO);
      if (el.tagName.toLowerCase() !== k && !(k === "h4" && /^H[56]$/.test(el.tagName))) { await retag(k.toUpperCase(), { keep: false }); el = I.el; }
      pinKind(el, k);
      E.markDirty(); return I.show(el);
    }
    drop();
    if (k && /^u-[a-z0-9-]+$/.test(k)) {
      const st = (theme && theme.text && theme.text[k]) || {};
      // its default tag first (the look of what the style doesn't set stays, like any Tag change), then the style
      if (st.tag && canTag && el.tagName.toLowerCase() !== st.tag) { await retag(st.tag.toUpperCase(), { keep: true }); el = I.el; el.removeAttribute("data-gs-ts"); }
      el.classList.add("gs-ts-" + k);
      // like Framer (PDF notes 2026-11-14): picking a style shows the style — the text's own size, font … for what the style
      // sets go (they'd win over the style and the Typography panel would keep showing the old values). What the style sets
      // for every size clears everywhere; what it sets only for Tablet / Phone clears on the smaller sizes.
      const MAP = { font: "font-family", weight: "font-weight", size: "font-size", lh: "line-height", ls: "letter-spacing", case: "text-transform", deco: "text-decoration-line", align: "text-align" };
      const all = new Set(), small = new Set();
      Object.keys(st).forEach((x) => MAP[x] && all.add(MAP[x]));
      [st.tablet || {}, st.phone || {}].forEach((o) => Object.keys(o).forEach((x) => MAP[x] && small.add(MAP[x])));
      const clr = (set) => Object.fromEntries([...set].map((x) => [x, ""]));
      if (all.size) I.setFor(el, clr(all), true);
      if (all.size || small.size) ((window.Devices && Devices.small()) || []).forEach((v) => I.setFor(el, clr(new Set([...all, ...small])), v.id));
    }
    E.markDirty(); I.show(el);
  }
  // Click speed (2026-11-23, the owner "every click is taking some time"): this ran for every colour, adding a probe to the
  // page and reading it back, which made the browser restyle the whole page once per colour, and the panel asks for the
  // swatches 5-10 times per selection (colour fields, effects, hover...). On the Bilvo site that was half of each click.
  // Now all colours are read in ONE restyle, and the answer is reused until the current task ends (setTimeout 0), so a
  // colour or theme change is always seen by the next render; the key also covers the page, the theme and live CSS vars.
  let swCache = null;
  function swatches() {
    const list = theme && theme.roles ? [...theme.roles, ...(theme.custom || [])].filter((r) => !/font/.test(r.name)) : [];
    let d = null; try { d = E.getDoc(); } catch (e) {}
    const vars = d && d.documentElement ? d.documentElement.getAttribute("style") || "" : "";
    if (swCache && swCache.d === d && swCache.theme === theme && swCache.n === list.length && swCache.vars === vars) return swCache.out.slice();
    let hexes = [];
    try {
      const box = d.createElement("div"); box.style.cssText = "position:absolute;width:0;height:0;overflow:hidden;visibility:hidden";
      const probes = list.map((r) => { const i = d.createElement("i"); i.style.color = `var(${r.name})`; box.appendChild(i); return i; });
      d.body.appendChild(box);
      const W = d.defaultView; hexes = probes.map((i) => { try { return toHex(W.getComputedStyle(i).color); } catch (e) { return "#000"; } });
      box.remove();
    } catch (e) { hexes = list.map(() => "#000"); }
    const seen = new Set();
    const out = list.map((r, k) => ({ name: r.name, label: r.label, hex: hexes[k] || "#000" }))
      .filter((x) => !seen.has(x.hex) && seen.add(x.hex));     // one swatch per color
    swCache = { d, theme, n: list.length, vars, out }; setTimeout(() => { swCache = null; }, 0);
    return out.slice();
  }
  // decorations (deco-ui.js): an element's ::before / ::after, edited per device like its own styles
  // I.edits[id].deco = { before: { desktop: {prop: value}, tablet: {…}, phone: {…} }, after: {…} }
  I.setDeco = (el, which, prop, value) => {
    if (!el || !/^(before|after)$/.test(which) || !/^-?-?[a-z][\w-]{0,60}$/.test(prop)) return;
    const id = idOf(el), b = E.dev || "desktop", e = (I.edits[id] = I.edits[id] || {});
    const w = ((e.deco = e.deco || {})[which] = e.deco[which] || {}); w[b] = w[b] || {};
    if (value === "" || value == null) delete w[b][prop]; else w[b][prop] = String(value);
    liveStyle(); persist(); E.markDirty && E.markDirty();
  };
  I.getDeco = (el, which, dev) => { const id = gsId(el), e = id && I.edits[id] && I.edits[id].deco && I.edits[id].deco[which]; return (e && e[dev || E.dev || "desktop"]) || {}; };
  I.swatches = () => swatches();                                // the theme's colours, for other cards (blocks-ui.js)
  // the colour grids show the swatches in the Styles order (G2, display only): hex → colour matching keeps using swatches()
  const swatchesOrdered = () => { const l = swatches(); if (!window.StyleOrder || !StyleOrder.on() || !StyleOrder.has("colors")) return l;
    const ks = StyleOrder.sort("colors", l.map((x) => x.name)); return ks.map((k) => l.find((x) => x.name === k)); };
  // a text style made or renamed in Styles shows in the Style dropdown at once, before Styles is saved (bug report 2026-11-10:
  // "text styles created after project creation don't appear in the dropdown")
  let tsT = 0;
  I.liveTextStyles = (text) => {
    if (!theme) return; theme = Object.assign({}, theme, { text: JSON.parse(JSON.stringify(text || {})) });
    clearTimeout(tsT); tsT = setTimeout(() => { if (I.el && I.el.isConnected && !document.activeElement.closest("#insp")) I.show(I.el); }, 250);
  };
  I.refreshTheme = async () => { try { theme = await (await fetch(`${P}/w/${GS.ws.id}/api/theme`, { credentials: "same-origin", headers: window.siteHdr ? siteHdr() : {} })).json(); if (window.StyleOrder && theme) StyleOrder.load(theme.order); italFrom(theme); autoFrom(theme); } catch (e) {} };
  // ---------- real Google-font italics (B19, decision 6, 2026-11-22) ----------
  // A site has them on when the workspace says so (/__theme "ital": made new, or its owner turned italic on — ws/gsital.py);
  // then every font address the builder writes asks Google for the italic letters too (FontPick.spec). Off: exactly as before.
  // An older workspace never says "ital": the builder as before.
  // the site's default for Auto text sizes (/__theme autotext.def: a site made since step 6); the canvas follows a change
  function autoFrom(th) { const now = !!(th && th.autotext && th.autotext.def === true); if (now !== DV.autoDef) { DV.autoDef = now; if (I.editsIn) liveStyle(); } }
  function italFrom(th) { if (!window.FontPick || !FontPick.setItal) return; const was = FontPick.italOn(), now = !!(th && th.ital);
    FontPick.setItal(now); if (was !== now) try { FontPick.relink(E.getDoc()); } catch (e) {} }      // fonts already on the page follow
  const canItal = () => !!(window.GS && typeof GS.can === "function" && GS.can("italic"));
  I.canItal = canItal;
  // the owner turns italic on (the Italic switch here or in a text style): the site keeps real italics from now on (saved with
  // the site, never undone by Undo — like a setting), the fonts on screen and in the site's theme / edit files are asked again
  I.italOn = () => {
    if (!canItal() || !window.FontPick || !FontPick.setItal || FontPick.italOn()) return I._italP || Promise.resolve(false);
    FontPick.setItal(true); try { FontPick.relink(E.getDoc()); } catch (e) {}
    return I._italP = (async () => {
      let ok = false;
      try { const r = await fetch(`${P}/w/${GS.ws.id}/api/theme`, { method: "POST", credentials: "same-origin", headers: { "X-GSW": "1", "Content-Type": "application/json", ...(window.siteHdr ? siteHdr() : {}) }, body: JSON.stringify({ ital_on: true }) });
        ok = r.ok && !!(await r.json().catch(() => ({}))).ital; } catch (e) {}
      if (!ok) { FontPick.setItal(false); try { FontPick.relink(E.getDoc()); } catch (e) {} return false; }
      if (theme) theme.ital = true;
      if (usedFonts().length) persist();                          // this file's own Google fonts: the italic address too
      if (E.refreshThemeFonts) await E.refreshThemeFonts().catch(() => {});   // the site's theme fonts (theme.css)
      return true;
    })();
  };
  I.themeLabel = (name) => { const r = theme && [...(theme.roles || []), ...(theme.custom || []), ...(theme.fonts || [])].find((x) => x.name === name); return r ? r.label : name; };
  // ---------- edit a theme colour from any colour picker (2026-11-09): every "Theme colors" swatch gets a pencil;
  // it opens a small editor under the grid — the colour changes everywhere on the site, live, and is saved to the theme ----------
  const PENCIL = '<svg viewBox="0 0 24 24" width="12" height="12" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 20h4L19 9a2.8 2.8 0 0 0-4-4L4 16v4z"/><path d="M13.5 6.5l4 4"/></svg>';
  const varOf = (b) => { const m = /^var\((--[\w-]+)\)$/.exec(b.dataset.fsw || b.dataset.v || b.dataset.hv || ""); return m ? m[1] : null; };
  function swatchEditors(grid) {
    grid.dataset.swed = "1";
    // the colour in use is in view when the list opens (2026-11-10: "show the selected one clearly")
    const on = grid.querySelector("button.on");
    if (on) requestAnimationFrame(() => { const g = grid.getBoundingClientRect(), r = on.getBoundingClientRect(); grid.scrollTop += (r.top - g.top) - grid.clientHeight / 2 + r.height / 2; });
    grid.querySelectorAll("button").forEach((b) => {
      const name = varOf(b); if (!name || b.querySelector(".sw-ed")) return;
      const ed = document.createElement("span"); ed.className = "sw-ed"; ed.setAttribute("role", "button"); ed.tabIndex = 0;
      ed.title = "Edit this theme color (changes it everywhere)"; ed.innerHTML = PENCIL;
      const go = (e) => { e.preventDefault(); e.stopPropagation(); themeColorEditor(grid, b, name); };
      ed.addEventListener("click", go, true); ed.addEventListener("pointerdown", (e) => e.stopPropagation(), true);
      ed.addEventListener("keydown", (e) => { if (e.key === "Enter" || e.key === " ") go(e); });
      b.appendChild(ed);
    });
  }
  function themeColorEditor(grid, btn, name) {
    document.querySelectorAll(".sw-edit").forEach((x) => x._cancel ? x._cancel() : x.remove());
    const cur = toHex(getComputedStyle(btn.querySelector("i")).backgroundColor);
    const host = grid.closest("#cpop, .cpop, .fpop, #drawer, .drawer, #rpanel") || grid.parentElement;
    let box = document.createElement("div"); box.className = "sw-edit sw-side";
    box.innerHTML = `<p class="sw-et"><b>${esc(btn.querySelector("span") ? btn.querySelector("span").textContent : I.themeLabel(name))}</b><span>Changes it everywhere on your site</span></p>
      <div class="cpk-host"><input type="color" data-native hidden value="${cur}"></div>
      <div class="sw-er"><label class="fp-sw" style="background:${cur}"><input type="color" value="${cur}"></label>
      <label class="nf sw-hex"><span>#</span><input maxlength="6" spellcheck="false" value="${cur.replace("#", "").toUpperCase()}"></label>
      <button type="button" class="btn sm sw-cancel">Cancel</button><button type="button" class="btn sm grad sw-save">Save</button></div><p class="sw-err" hidden></p>`;
    document.body.appendChild(box);
    const place = () => { const hr = host.getBoundingClientRect(), rr = btn.getBoundingClientRect(), w = box.offsetWidth, h = box.offsetHeight;
      const left = hr.left - w - 10 >= 8 ? hr.left - w - 10 : Math.min(innerWidth - w - 8, hr.right + 10);
      box.style.left = Math.round(left) + "px"; box.style.top = Math.round(Math.max(12, Math.min(hr.top, innerHeight - h - 12))) + "px"; };   // placed once it has its full height
    const ci = box.querySelector(".sw-er input[type=color]"), hx = box.querySelector(".sw-hex input"), swl = box.querySelector(".fp-sw"), big = box.querySelector(".cpk-host input");
    let val = cur;
    const set = (v, from) => { if (!/^#[0-9a-f]{6}$/i.test(v)) return; val = v.toLowerCase(); swl.style.background = val; if (from !== "c") ci.value = val; if (from !== "h") hx.value = val.slice(1).toUpperCase();
      if (from !== "b" && big && big.value !== val) { big.value = val; big.dispatchEvent(new Event("gs-sync")); }
      if (E.liveVar) E.liveVar(name, val); btn.querySelector("i").style.background = val; };
    ci.oninput = () => set(ci.value, "c");
    if (window.gsColorPicker && gsColorPicker.inline) { gsColorPicker.inline(box.querySelector(".cpk-host"), big); big.addEventListener("input", () => set(big.value, "b")); big.addEventListener("change", () => set(big.value, "b")); }
    place();
    const live = setInterval(() => { if (!host.isConnected || host.hidden || !host.getClientRects().length) box._cancel(); }, 300);   // its colour box closed: not saved
    box._cancel = () => { clearInterval(live); if (box.isConnected) { if (E.liveVar) E.liveVar(name, cur); btn.querySelector("i").style.background = cur; box.remove(); } };
    hx.oninput = () => set("#" + hx.value.replace(/[^0-9a-f]/gi, ""), "h");
    [box, ci, hx].forEach((x) => x.addEventListener("click", (e) => e.stopPropagation()));
    box.querySelector(".sw-cancel").onclick = (e) => { e.stopPropagation(); box._cancel(); };
    box.addEventListener("pointerdown", (e) => e.stopPropagation());
    box.addEventListener("keydown", (e) => { if (e.key === "Escape") { e.stopPropagation(); box._cancel(); } });
    box.querySelector(".sw-save").onclick = async (e) => {
      e.stopPropagation(); const sv = e.currentTarget; if (val === cur) { box.remove(); return; }
      sv.disabled = true; sv.innerHTML = `<span class="spin"></span>`; clearInterval(live);
      const r = E.saveThemeVars ? await E.saveThemeVars({ [name]: val }) : { error: "x" };
      if (r.error) { sv.disabled = false; sv.textContent = "Save"; box._cancel = () => { if (E.liveVar) E.liveVar(name, cur); box.remove(); }; const er = box.querySelector(".sw-err"); er.hidden = false;
        er.textContent = r.error === "ai_busy" ? "The AI is working on your site. Try again when it's done." : "Couldn't save the color. Please try again."; return; }
      box.remove(); if (window.toast) toast("Color updated everywhere on your site.");
    };
  }
  new MutationObserver(() => { document.querySelectorAll(".cgrid:not([data-swed])").forEach(swatchEditors); }).observe(document.body, { childList: true, subtree: true });
  function themeFonts() {
    return (theme && theme.fonts ? theme.fonts : []).map((f) => ({ family: String(f.value).split(",")[0].replace(/["']/g, "").trim(), label: f.label, value: `var(${f.name})` }))
      .filter((f, i, a) => f.family && a.findIndex((x) => x.family === f.family) === i);
  }

  // ---------- building blocks ----------
  const ICON = (p, s) => `<svg viewBox="0 0 24 24" width="${s || 14}" height="${s || 14}" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${p}</svg>`;
  const IC_TSUN = '<svg viewBox="0 0 16 16" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linecap="round" aria-hidden="true"><path d="M6.5 9.5 9.5 6.5M7 4.5l1-1a2.8 2.8 0 0 1 4 4l-1 1M9 11.5l-1 1a2.8 2.8 0 0 1-4-4l1-1M2.5 2.5l11 11"/></svg>';
  const IC = {
    row: ICON('<path d="M18.5 12L4.99997 12" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="1.5"/><path d="M13 18C13 18 19 13.5811 19 12C19 10.4188 13 6 13 6" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="1.5"/>'), col: ICON('<path d="M12 18.502V5.00195" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="1.5"/><path d="M18 13.002C18 13.002 13.5811 19.0019 12 19.002C10.4188 19.002 6 13.002 6 13.002" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="1.5"/>'), wrap: ICON('<path d="M3 3H21" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="1.5"/><path d="M3 15H9" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="1.5"/><path d="M3 21H9" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="1.5"/><path d="M3 9H16.5C18.9853 9 21 11.0147 21 13.5C21 15.9853 18.9853 18 16.5 18H12M12 18C12 17.1597 14.3932 15.5898 15 15M12 18C12 18.8403 14.3932 20.4102 15 21" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="1.5"/>'),
    justify: ICON('<path d="M3 3H21M3 9H21M3 15H21M3 21H21" stroke="currentColor" stroke-linecap="round" stroke-width="1.5"/>'),
    left: ICON('<path d="M3 3H21" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="1.5"/><path d="M3 9H11" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="1.5"/><path d="M3 15H21" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="1.5"/><path d="M3 21H11" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="1.5"/>'), center: ICON('<path d="M3 3H21" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="1.5"/><path d="M8 9H16" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="1.5"/><path d="M3 15H21" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="1.5"/><path d="M8 21H16" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="1.5"/>'), right: ICON('<path d="M3 3H21" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="1.5"/><path d="M13 9H21" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="1.5"/><path d="M3 15H21" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="1.5"/><path d="M13 21H21" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="1.5"/>'),
    reset: ICON('<path d="M20.5 5.5H9.5C5.78672 5.5 3 8.18503 3 12" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="1.5"/><path d="M3.5 18.5H14.5C18.2133 18.5 21 15.815 21 12" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="1.5"/><path d="M18.5 3C18.5 3 21 4.84122 21 5.50002C21 6.15882 18.5 8 18.5 8" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="1.5"/><path d="M5.49998 16C5.49998 16 3.00001 17.8412 3 18.5C2.99999 19.1588 5.5 21 5.5 21" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="1.5"/>'), up: ICON('<path d="M17.9998 15C17.9998 15 13.5809 9.00001 11.9998 9C10.4187 8.99999 5.99985 15 5.99985 15" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="1.5"/>'), chev: ICON('<path d="M18 9.00005C18 9.00005 13.5811 15 12 15C10.4188 15 6 9 6 9" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="1.5"/>'),
    link: ICON('<path d="M9.14339 10.691L9.35031 10.4841C11.329 8.50532 14.5372 8.50532 16.5159 10.4841C18.4947 12.4628 18.4947 15.671 16.5159 17.6497L13.6497 20.5159C11.671 22.4947 8.46279 22.4947 6.48405 20.5159C4.50532 18.5372 4.50532 15.329 6.48405 13.3503L6.9484 12.886" stroke="currentColor" stroke-linecap="round" stroke-width="1.5"/><path d="M17.0516 11.114L17.5159 10.6497C19.4947 8.67095 19.4947 5.46279 17.5159 3.48405C15.5372 1.50532 12.329 1.50532 10.3503 3.48405L7.48405 6.35031C5.50532 8.32904 5.50532 11.5372 7.48405 13.5159C9.46279 15.4947 12.671 15.4947 14.6497 13.5159L14.8566 13.309" stroke="currentColor" stroke-linecap="round" stroke-width="1.5"/>'),
    gap: ICON('<path d="M7 5L7 2M7 19L7 22" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="1.5"/><path d="M17 8.00232C17.8439 8.00232 18.8179 7.91895 19.299 8.75232C19.5 9.10039 19.5 9.5677 19.5 10.5023V13.5023C19.5 14.4369 19.5 14.9042 19.299 15.2523C18.8179 16.0857 17.8439 16.0023 17 16.0023C16.1561 16.0023 15.1821 16.0857 14.701 15.2523C14.5 14.9042 14.5 14.4369 14.5 13.5023L14.5 10.5023C14.5 9.5677 14.5 9.10039 14.701 8.75232C15.1821 7.91895 16.1561 8.00232 17 8.00232Z" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="1.5"/><path d="M7 5.00232C7.84389 5.00232 8.81789 4.91895 9.29904 5.75232C9.5 6.10039 9.5 6.5677 9.5 7.50232L9.5 16.5023C9.5 17.4369 9.5 17.9042 9.29904 18.2523C8.81789 19.0857 7.84389 19.0023 7 19.0023C6.15611 19.0023 5.18211 19.0857 4.70096 18.2523C4.5 17.9042 4.5 17.4369 4.5 16.5023L4.5 7.50232C4.5 6.5677 4.5 6.10039 4.70096 5.75232C5.18211 4.91895 6.15611 5.00232 7 5.00232Z" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="1.5"/><path d="M17 8V2M17 16V22" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="1.5"/>'),
    between: ICON('<path d="M19 2V22" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="1.5"/><path d="M5 2V22" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="1.5"/><path d="M5 7.5V16.497C5 16.9617 5 17.194 5.03843 17.3872C5.19624 18.1806 5.81644 18.8008 6.60982 18.9586C6.80302 18.997 7.03534 18.997 7.5 18.997C7.96466 18.997 8.19698 18.997 8.39018 18.9586C9.18356 18.8008 9.80376 18.1806 9.96157 17.3872C10 17.194 10 16.9617 10 16.497V7.5C10 7.03534 10 6.80302 9.96157 6.60982C9.80376 5.81644 9.18356 5.19624 8.39018 5.03843C8.19698 5 7.96466 5 7.5 5C7.03534 5 6.80302 5 6.60982 5.03843C5.81644 5.19624 5.19624 5.81644 5.03843 6.60982C5 6.80302 5 7.03534 5 7.5Z" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="1.5"/><path d="M14 10.5V13.497C14 13.9617 14 14.194 14.0384 14.3872C14.1962 15.1806 14.8164 15.8008 15.6098 15.9586C15.803 15.997 16.0353 15.997 16.5 15.997C16.9647 15.997 17.197 15.997 17.3902 15.9586C18.1836 15.8008 18.8038 15.1806 18.9616 14.3872C19 14.194 19 13.9617 19 13.497V10.5C19 10.0353 19 9.80302 18.9616 9.60982C18.8038 8.81644 18.1836 8.19624 17.3902 8.03843C17.197 8 16.9647 8 16.5 8C16.0353 8 15.803 8 15.6098 8.03843C14.8164 8.19624 14.1962 8.81644 14.0384 9.60982C14 9.80302 14 10.0353 14 10.5Z" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="1.5"/>'),
    // align: a bar for the edge items line up on, a box for the item; turned for the direction they flow
    aStart: ICON('<path d="M16.502 7.99988C17.3458 7.99988 18.3198 7.9165 18.801 8.74988C19.002 9.09795 19.002 9.56526 19.002 10.4999V11.4999C19.002 12.4345 19.002 12.9018 18.801 13.2499C18.3198 14.0832 17.3458 13.9999 16.502 13.9999C15.6581 13.9999 14.6841 14.0832 14.2029 13.2499C14.002 12.9018 14.002 12.4345 14.002 11.4999L14.002 10.4999C14.002 9.56526 14.002 9.09795 14.2029 8.74988C14.6841 7.9165 15.6581 7.99988 16.502 7.99988Z" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="1.5"/><path d="M7.50195 7.99988C8.34585 7.99988 9.31984 7.9165 9.80099 8.74988C10.002 9.09795 10.002 9.56526 10.002 10.4999L10.002 17.4999C10.002 18.4345 10.002 18.9018 9.80099 19.2499C9.31984 20.0832 8.34585 19.9999 7.50195 19.9999C6.65806 19.9999 5.68406 20.0832 5.20292 19.2499C5.00195 18.9018 5.00195 18.4345 5.00195 17.4999L5.00195 10.4999C5.00195 9.56526 5.00195 9.09795 5.20292 8.74988C5.68406 7.9165 6.65806 7.99988 7.50195 7.99988Z" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="1.5"/><path d="M22 4L2 4" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="1.5"/>', 16), aCenter: ICON('<path d="M16.5 8.00232C17.3439 8.00232 18.3179 7.91895 18.799 8.75232C19 9.10039 19 9.5677 19 10.5023V13.5023C19 14.4369 19 14.9042 18.799 15.2523C18.3179 16.0857 17.3439 16.0023 16.5 16.0023C15.6561 16.0023 14.6821 16.0857 14.201 15.2523C14 14.9042 14 14.4369 14 13.5023L14 10.5023C14 9.5677 14 9.10039 14.201 8.75232C14.6821 7.91895 15.6561 8.00232 16.5 8.00232Z" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="1.5"/><path d="M7.5 4.00232C8.34389 4.00232 9.31789 3.91895 9.79904 4.75232C10 5.10039 10 5.5677 10 6.50232L10 17.5023C10 18.4369 10 18.9042 9.79904 19.2523C9.31789 20.0857 8.34389 20.0023 7.5 20.0023C6.65611 20.0023 5.68211 20.0857 5.20096 19.2523C5 18.9042 5 18.4369 5 17.5023L5 6.50232C5 5.5677 5 5.10039 5.20096 4.75232C5.68211 3.91895 6.65611 4.00232 7.5 4.00232Z" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="1.5"/><path d="M5 12H2" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="1.5"/><path d="M14 12L10 12" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="1.5"/><path d="M22 12L19 12" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="1.5"/>', 16),
    aEnd: ICON('<path d="M16.502 10.0023C17.3458 10.0023 18.3198 9.91895 18.801 10.7523C19.002 11.1004 19.002 11.5677 19.002 12.5023V13.5023C19.002 14.4369 19.002 14.9042 18.801 15.2523C18.3198 16.0857 17.3458 16.0023 16.502 16.0023C15.6581 16.0023 14.6841 16.0857 14.2029 15.2523C14.002 14.9042 14.002 14.4369 14.002 13.5023L14.002 12.5023C14.002 11.5677 14.002 11.1004 14.2029 10.7523C14.6841 9.91895 15.6581 10.0023 16.502 10.0023Z" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="1.5"/><path d="M7.50195 4.00232C8.34585 4.00232 9.31984 3.91895 9.80099 4.75232C10.002 5.10039 10.002 5.5677 10.002 6.50232L10.002 13.5023C10.002 14.4369 10.002 14.9042 9.80099 15.2523C9.31984 16.0857 8.34585 16.0023 7.50195 16.0023C6.65806 16.0023 5.68406 16.0857 5.20292 15.2523C5.00195 14.9042 5.00195 14.4369 5.00195 13.5023L5.00195 6.50232C5.00195 5.5677 5.00195 5.10039 5.20292 4.75232C5.68406 3.91895 6.65806 4.00232 7.50195 4.00232Z" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="1.5"/><path d="M22 20L2 20" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="1.5"/>', 16), aFill: ICON('<path d="M14 9.5L10 9.5C8.89543 9.5 8 10.3954 8 11.5L8 12.5C8 13.6046 8.89543 14.5 10 14.5L14 14.5C15.1046 14.5 16 13.6046 16 12.5V11.5C16 10.3954 15.1046 9.5 14 9.5Z" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="1.5"/><path d="M21 18.5L3 18.5" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="1.5"/><path d="M21 5.5L3 5.5" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="1.5"/>', 16),
    stretch: ICON('<path d="M14 9.5L10 9.5C8.89543 9.5 8 10.3954 8 11.5L8 12.5C8 13.6046 8.89543 14.5 10 14.5L14 14.5C15.1046 14.5 16 13.6046 16 12.5V11.5C16 10.3954 15.1046 9.5 14 9.5Z" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="1.5"/><path d="M21 18.5L3 18.5" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="1.5"/><path d="M21 5.5L3 5.5" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="1.5"/>'),
  };
  // a small reset arrow appears next to any setting changed from the original design
  const changed = (props) => (props || []).some((p) => own(p) !== undefined);
  const rs = (props) => changed(props) ? `<button class="rs" data-reset="${props.join(",")}" title="${esc(resetTitle(props))}">${IC.reset}</button>` : "";
  // ◇ beside a value (compsync.js, 2026-11-16: "show a small plus or component icon beside those values which can be
  // used as dynamic value"): on a component's main it makes that value a property every copy can change
  const cpb = (label, props) => (window.CompSync && CompSync.pbtn ? CompSync.pbtn(I.el, label, props || []) : "");
  const row = (label, controls, scrub, props) => `<div class="pr"><span class="pl"${scrub ? ` data-scrub="${scrub}"` : ""}><span>${label}</span>${cpb(label, props)}${rs(props)}</span><div class="pc">${controls}</div></div>`;
  // no reset button on a group's title (2026-11-11: "remove this button"): each row keeps its own, and the panel's top one resets all
  const head = (title, props) => `<h4><span>${title}</span></h4>`;
  // Size → Min / Max width / height: each shows when it's set (here or by the design) or was just added with +
  // Fill that stops short (2026-11-15: "this layer is also set to Fill … but it's getting a random width of 760px. And I
  // cannot even change it"): a box above it — often a wrapper the Layers list folds away — has its own width limit. Say which
  // and how big, and offer to let it fill.
  function fillLimit(el) {
    if (!el || !el.parentElement || bp() === "hover") return null;
    const W = el.ownerDocument.defaultView, inner = (x) => { const s = W.getComputedStyle(x); return x.clientWidth - (parseFloat(s.paddingLeft) || 0) - (parseFloat(s.paddingRight) || 0); };
    const ew = el.getBoundingClientRect().width, pw = inner(el.parentElement);
    if (ew < pw - 2) return null;                                               // narrower than its box by its own size: nothing to explain
    const top = E.topSections ? E.topSections().find((s) => s.contains(el)) : null;
    for (let a = el.parentElement, i = 0; a && a !== top && a.parentElement && i < 4; a = a.parentElement, i++) {
      const s = W.getComputedStyle(a), room = inner(a.parentElement), aw = a.getBoundingClientRect().width;
      if (/^(absolute|fixed)$/.test(s.position) || /grid|flex/.test(W.getComputedStyle(a.parentElement).display) && W.getComputedStyle(a.parentElement).flexDirection.startsWith("row")) return null;
      // only a box the Layers list folds away (a one-thing wrapper): a normal centred container you can see and pick is
      // the design's own choice, never "Fill stopping short" (a note there was noise on most headings)
      const shown = E.layerKids ? (E.layerKids(a.parentElement) || []).includes(a) : true;
      if (room - aw > 24 && !shown) {
        const mw = s.maxWidth !== "none" && Math.abs(parseFloat(s.maxWidth) - aw) < 2 ? Math.round(parseFloat(s.maxWidth)) : 0;
        return { a, w: Math.round(aw), room: Math.round(room), mw, name: E.nameOf ? E.nameOf(a) : a.tagName.toLowerCase() };
      }
    }
    return null;
  }
  const fillNote = (el) => { let f = null; try { f = sizeMode(el, "w") === "fill" ? fillLimit(el) : null; } catch (e) { console.warn("fillLimit", e); } if (!f) return "";   // never breaks the panel
    return `<div class="sz-fill-note" data-fillnote><span>Fill stops at ${f.w}px: the ${esc(f.name || "box")} around it ${f.mw ? `has a max width of ${f.mw}px` : `is ${f.w}px wide`}</span><button type="button" class="lnk" data-fillfix>Let it fill</button></div>`; };
  I.fillLimit = fillLimit;
  // side margins that hold an element narrower than its room (2026-11-28, Orvesta: a hero text stuck at 540px whatever
  // Width or Max width said: 360px left and right, shown only as "Mixed"). Measured: with no side margins it would be wider.
  // Auto margins (centring) never count: they only take what is left.
  function sideLimit(el) {
    if (!el || !el.parentElement || bp() === "hover") return null;
    const W = el.ownerDocument.defaultView, c = W.getComputedStyle(el);
    if (!(el instanceof W.HTMLElement)) return null;                               // an SVG has no layout width to compare
    if (/^(absolute|fixed)$/.test(c.position) || /^(inline|contents|none|table-cell)/.test(c.display)) return null;
    if (window.Multi && Multi.count && Multi.count() > 1) return null;              // the button would change every picked item
    let pe = el.parentElement, pc = W.getComputedStyle(pe);                        // a group layer (display: contents) takes no room: its box decides
    for (let i = 0; pc.display === "contents" && pe.parentElement && i < 6; i++) { pe = pe.parentElement; pc = W.getComputedStyle(pe); }
    if (/grid/.test(pc.display) || /flex/.test(pc.display) && !pc.flexDirection.startsWith("column")) return null;   // in a row the row decides
    const l = parseFloat(c.marginLeft) || 0, r = parseFloat(c.marginRight) || 0;
    if (l < 4 && r < 4) return null;
    // set on this element: its style="…", its own edits, or its own "All sides" margin (stored as the shorthand)
    const shortQ = I.el === el && ownUp("margin")[0] != null ? quad(ownUp("margin")[0]) : null;
    const spec = (k) => String(el.style.getPropertyValue(k) || (I.el === el ? ownUp(k)[0] : "") || (shortQ ? shortQ[k === "margin-left" ? 3 : 1] : "") || "").trim();
    const sl = spec("margin-left"), sr = spec("margin-right");
    if (/auto/.test(sl) || /auto/.test(sr)) return null;
    if (!(parseFloat(sl) >= 4 || parseFloat(sr) >= 4)) return null;   // only margins set on this element (a figure's browser margin is not news)
    // measured with transitions off (a margin easing in would read its old size) and by layout width (a scale is not width);
    // the style="…" goes back exactly as it was, after one more layout with transitions still off, so nothing animates back
    const st0 = el.getAttribute("style");
    const put = () => { if (st0 == null) el.removeAttribute("style"); else el.setAttribute("style", st0); };
    let w0 = el.offsetWidth, w1 = w0;
    try { el.style.setProperty("transition", "none", "important"); w0 = el.offsetWidth;
      ["margin-left", "margin-right"].forEach((k) => el.style.setProperty(k, "0px", "important")); w1 = el.offsetWidth;
    } finally { put(); el.style.setProperty("transition", "none", "important"); void el.offsetWidth; put(); }
    if (!(w0 > 0) || !(w1 > 0)) return null;
    if (w1 - w0 < 4) return null;                                  // the margins are not what holds it in
    const rd = (n) => Math.round(n * 10) / 10;
    const room = pe.clientWidth - (parseFloat(pc.paddingLeft) || 0) - (parseFloat(pc.paddingRight) || 0);
    // a max width that really caps it (one you typed: 900px) stays yours; none, 100% or one wider than the room counts as none
    // (measured: with no side margins it stops short of the room: that is its max width at work, padding and any unit included)
    // capped = its max width is what stops it (resolved to px, padding and border added for content-box), never a shrink-to-fit
    // item that is just narrower than its room (then it keeps its current width)
    const edge = c.boxSizing === "border-box" ? 0 : ["paddingLeft", "paddingRight", "borderLeftWidth", "borderRightWidth"].reduce((t, k) => t + (parseFloat(c[k]) || 0), 0);
    const mwPx = /px$/.test(c.maxWidth) ? parseFloat(c.maxWidth) + edge : /%$/.test(c.maxWidth) ? parseFloat(c.maxWidth) * room / 100 + edge : NaN;
    const capped = isFinite(mwPx) && room > 0 && mwPx < room - 1 && w1 >= mwPx - 1;
    return { l: rd(l), r: rd(r), w: Math.round(w0), same: Math.abs(l - r) < 2, capped,
      // the width it keeps when its margins become auto (else it jumps to the full room): its max width, content-box aware
      keepW: Math.round(w0 - (c.boxSizing === "border-box" ? 0 : ["paddingLeft", "paddingRight", "borderLeftWidth", "borderRightWidth"].reduce((t, k) => t + (parseFloat(c[k]) || 0), 0))) };
  }
  const sideNote = (el) => { let f = null; try { f = sideLimit(el); } catch (e) { console.warn("sideLimit", e); } if (!f) return "";   // never breaks the panel
    const txt = f.same ? `side margins (${f.l}px each)` : `side margins (left ${f.l}px, right ${f.r}px)`;
    return `<div class="sz-fill-note" data-sidenote><span>Width held to ${f.w}px by its ${txt}: Max width can't make it wider.</span><button type="button" class="lnk" data-sidefix="${f.same ? "auto" : "0"}" data-sidew="${f.same && !f.capped && f.keepW > 0 ? f.keepW : ""}" title="${f.same ? "Side margins become auto: it stays centred, keeps its width and follows its Width / Max width" : "Side margins become 0"}">${f.same ? "Centre with auto" : "Remove side margins"}</button></div>`; };
  I.sideLimit = sideLimit;
  // Fill means the space of the layer it sits in, as Layers shows it (2026-11-15: "This layers width is set to Fill and
  // width is 1468px. Inside that, this layer is also set to Fill … but it's getting a random width of 760px"): a wrapper the
  // Layers list folds away, with a width of its own, is let go — it fills too — whenever Fill is picked or a width typed is
  // wider than it allows. Each wrapper's change is its own edit (Undo brings it back).
  const LET_FILL = { "max-width": "none", width: "100%", "margin-left": "0px", "margin-right": "0px" };
  // only a width typed onto the wrapper itself (its style="" — the AI's 760px — or a change made here): the site's own page
  // container (a class keeping text readable) keeps its width; its "Let it fill" button stays for that (QA 2026-11-16)
  const typedWidth = (a) => { const id = a.getAttribute && a.getAttribute("data-gs-id"), e = id && I.edits[id] ? Object.values(I.edits[id]) : [];
    return !!(a.style && (a.style.maxWidth || a.style.width)) || e.some((b) => b && typeof b === "object" && (b["max-width"] || b.width)); };
  function liftWrappers(el) {
    let n = 0, f = null, done = 0;
    while (n++ < 4) { try { f = fillLimit(el); } catch (e) { f = null; } if (!f || f.a === el || !typedWidth(f.a)) break; I.setFor(f.a, LET_FILL); done++; }
    return done;
  }
  I.liftWrappers = liftWrappers;
  const MM = [["min-width", "Min width", "minWidth"], ["max-width", "Max width", "maxWidth"], ["min-height", "Min height", "minHeight"], ["max-height", "Max height", "maxHeight"]];
  // a limit that limits nothing is not shown as a number (2026-11-19: "Whenever a new stack is created, it's creating a
  // Max height 0"): Max "none" (no limit) and Min 0 / auto (what Fill and a new row write so items may shrink) mean no limit,
  // so the row stays away; they are never written back by being shown
  const noLimit = (p, v) => { const t = String(v ?? "").trim().toLowerCase(); return !t || /^(none|auto|initial|unset|normal)$/.test(t) || (/^min-/.test(p) && /^-?0(\.0+)?(px|%|em|rem|vh|vw)?$/.test(t)); };
  const mmVal = (p, c) => { const o = ownUp(p)[0]; if (o != null && o !== "") return noLimit(p, o) ? "" : shown(o, p); const v = c[MM.find((x) => x[0] === p)[2]]; return /^(auto|0px|none)$/.test(v) || noLimit(p, v) ? "" : shown(v, p); };
  const mmOn = (p, c) => mmVal(p, c) !== "" || !!(I.el && I.el._gsMM && I.el._gsMM.has(p));
  const LAYOUT = ["flex-direction", "gap", "row-gap", "column-gap", "justify-content", "align-items", "flex-wrap", "grid-template-columns", "--gs-auto"];
  const SPACING = ["padding", "padding-top", "padding-right", "padding-bottom", "padding-left", "margin-top", "margin-bottom", "margin-left", "margin-right"];
  // a value that comes from the text style / the design (not set on this element) looks quiet, like an unset width; once
  // changed here it reads normally and the row's reset puts the style's value back (2026-11-16)
  // grey = the style's value; white = this text's own (a text pinned to its style's numbers still reads as the style)
  // where a grey value really comes from (review 2026-11-24): a bigger device (this text's Desktop value), its text style,
  // or the design; the field's own "From Desktop · 48px" title is never doubled (a 2nd title attribute is ignored)
  const tySrc = (prop, verb = "Type a value") => { const up = ownUp(prop);
    if (up[0] !== undefined && up[1]) return ` · from ${devName(up[1])}. ${verb} to change it on this screen size.`;
    const el = I.el, ts = el && curStyle(el);
    return ts ? ` · from the text style. ${verb} to change it for this text.` : ` · from the design. ${verb} to change it for this text.`; };
  const tyOwn = (prop) => I._tsOwn && prop in I._tsOwn ? I._tsOwn[prop] : own(prop);
  const tyInh = (html, prop) => { if (tyOwn(prop)) return html;
    const m = /^<label class="nf"([^>]*)>/.exec(html); if (!m) return html;
    const t = /\stitle="/.test(m[1]) ? "" : ` title="${{ "font-size": "Size", "line-height": "Line height", "letter-spacing": "Letter spacing" }[prop] || "Value"}${tySrc(prop)}"`;
    return '<label class="nf ty-inh"' + t + m[1] + '>' + html.slice(m[0].length); };
  // margin, padding and corner radius are whole numbers (2026-11-16: "For margin, padding, radius: don't allow decimal
  // numbers" — a margin of 1.24em read 19.9): shown rounded, and a typed / nudged / dragged decimal is saved rounded
  const WHOLE = /^(margin|padding)(-(top|right|bottom|left))?$|^border(-(top|bottom)-(left|right))?-radius$/;
  const whole = (v) => String(v).replace(/^(-?\d*\.\d+|-?\d+)(px)?$/, (m, n, u) => Math.round(+n) + (u || ""));
  function field(prop, val, opts = {}) {
    if (WHOLE.test(prop) && val !== "" && val != null) val = whole(String(val).trim());
    const sm = srcMark(prop, opts), ttl = [opts.title, sm.title].filter(Boolean).join(" · ");
    return `<label class="nf"${sm.attr}${ttl ? ` title="${esc(ttl)}"` : ""}>${opts.pre ? `<b>${opts.pre}</b>` : ""}<input inputmode="decimal" autocomplete="off" data-p="${prop}" value="${val}" placeholder="${opts.ph || ""}" data-step="${opts.step || 1}" data-min="${opts.min ?? ""}" data-empty="${opts.empty || ""}"${opts.cur != null ? ` data-cur="${opts.cur}"` : ""}>${opts.tag ? `<em class="nf-k">${opts.tag}</em>` : ""}${opts.units ? `<select class="nf-u" data-u="${prop}" aria-label="Unit" title="Unit">${opts.units.map((u) => `<option${u === opts.u ? " selected" : ""}>${u}</option>`).join("")}</select>` : opts.unit === "" ? "" : `<i>${/[a-z%]$/i.test(String(val)) && !/^auto$/i.test(val) ? "" : opts.unit || "px"}</i>`}${sm.dot}</label>`;
  }
  // Border (2026-11-09: "I can clearly see a border here but I am not finding its option"): a border on one side only
  // (a header's bottom line) showed as 0. The row now picks the side the border is on: All, Top, Right, Bottom or Left.
  const BSIDES = ["top", "right", "bottom", "left"];
  const BSTYLES = [["solid", "Solid"], ["dashed", "Dashed"], ["dotted", "Dotted"], ["double", "Double"]];
  const bstIcon = (v) => `<svg viewBox="0 0 16 16" width="14" height="13" aria-hidden="true">${v === "double" ? '<path d="M2 6h12M2 10h12" stroke="currentColor" stroke-width="1.4"/>' : `<path d="M2 8h12" stroke="currentColor" stroke-width="1.8"${v === "dashed" ? ' stroke-dasharray="3.2 2"' : v === "dotted" ? ' stroke-dasharray="0.1 3" stroke-linecap="round" stroke-width="2.2"' : ""}/>`}</svg>`;
  const BICON = { all: '<svg viewBox="0 0 16 16" width="13" height="13"><rect x="2.5" y="2.5" width="11" height="11" rx="1.5" fill="none" stroke="currentColor" stroke-width="1.6"/></svg>' };
  BSIDES.forEach((sd) => { const l = { top: "M2.5 2.5h11", right: "M13.5 2.5v11", bottom: "M2.5 13.5h11", left: "M2.5 2.5v11" }[sd];
    BICON[sd] = `<svg viewBox="0 0 16 16" width="13" height="13"><rect x="2.5" y="2.5" width="11" height="11" rx="1.5" fill="none" stroke="currentColor" stroke-width="1" opacity=".35" stroke-dasharray="2 1.6"/><path d="${l}" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>`; });
  // the value the page's own styles set for a property (inline, then the last matching rule whose media applies): what
  // a zoomed canvas can't measure exactly (border widths snap to screen pixels)
  // a box's own Max width always wins (QA 2026-11-18: a Stack set to 1600, or linked to a 1600 size, stayed 1180 on the canvas
  // and the live page — the design's width: min(1180px, 100% - 48px) held it): the box's width follows the new max, keeping
  // the design's side space (min(<max>, 100% - 2 × gutter)); a fixed width becomes 100%. Never over a width set by hand.
  function widenForMax(maxv) {
    const el = I.el; if (!el || !maxv || /^(none|auto)$/i.test(maxv) || ownUp("width")[0] !== undefined) return;
    const dw = String(declared(el, "width") || "").trim().replace(/\s+/g, " "); if (!dw) return;
    const m = /^min\(\s*([^,()]+(?:\([^()]*\))?)\s*,\s*(.+)\)$/i.exec(dw);
    if (m) { setProp("width", `min(${maxv}, ${m[2]})`); return; }
    if (/^-?[\d.]+(px|rem|em)$/i.test(dw) || /^(var|calc|clamp)\(/i.test(dw)) setProp("width", "100%");
  }
  I.widenForMax = widenForMax;
  // a box's own Max width always wins (QA 2026-11-18: a Stack set to 1600, or linked to a 1600 size, stayed 1180 on the canvas
  // and the live page — the design's width: min(1180px, 100% - 48px) held it): the box's width follows the new max, keeping
  // the design's side space (min(<max>, 100% - 2 × gutter)); a fixed width becomes 100%. Never over a width set by hand.
  function widenForMax(maxv) {
    const el = I.el; if (!el || !maxv || /^(none|auto)$/i.test(maxv) || ownUp("width")[0] !== undefined) return;
    const dw = String(declared(el, "width") || "").trim().replace(/\s+/g, " "); if (!dw) return;
    const m = /^min\(\s*([^,()]+(?:\([^()]*\))?)\s*,\s*(.+)\)$/i.exec(dw);
    if (m) { setProp("width", `min(${maxv}, ${m[2]})`); return; }
    if (/^-?[\d.]+(px|rem|em)$/i.test(dw) || /^(var|calc|clamp)\(/i.test(dw)) setProp("width", "100%");
  }
  I.widenForMax = widenForMax;
  function declared(el, camel) {
    if (!el || !el.ownerDocument) return "";
    if (el.style && el.style[camel]) return el.style[camel];
    const w = el.ownerDocument.defaultView; let out = "";
    const walk = (rules) => { for (const r of rules) {
      if (r.cssRules && r.media) { try { if (w.matchMedia(r.media.mediaText).matches) walk(r.cssRules); } catch (e) {} continue; }
      if (r.cssRules && !r.selectorText) { try { walk(r.cssRules); } catch (e) {} continue; }
      if (!r.selectorText || !r.style || !r.style[camel]) continue;
      try { if (el.matches(r.selectorText)) out = r.style[camel]; } catch (e) {}
    } };
    for (const sh of el.ownerDocument.styleSheets) { let rs; try { rs = sh.cssRules; } catch (e) { continue; } if (rs) walk(rs); }
    return out;
  }
  function borderSide(c) {
    if (I.el && I.el._gsBside) return I.el._gsBside;
    const w = BSIDES.map((sd) => parseFloat(c["border" + sd[0].toUpperCase() + sd.slice(1) + "Width"]) || 0);
    const on = BSIDES.filter((sd, i) => w[i] > 0);
    return on.length === 1 ? on[0] : "all";
  }
  function borderRow(c) {
    const sd = borderSide(c), cap = sd === "all" ? "Top" : sd[0].toUpperCase() + sd.slice(1);
    const wp = sd === "all" ? "border-width" : `border-${sd}-width`, cp = sd === "all" ? "border-color" : `border-${sd}-color`;
    const wv = c["border" + cap + "Width"], cv = c["border" + cap + "Color"];
    // which sides: a small toggle beside the width opens the choices as a dropdown (2026-11-10: hidden by default)
    const NAMES = { all: "All sides", top: "Top", right: "Right", bottom: "Bottom", left: "Left" };
    const sides = `<span class="bs-w"><button type="button" class="bs-tg" data-bstg aria-haspopup="menu" aria-expanded="false" title="Which sides: ${NAMES[sd]}">${BICON[sd]}<svg class="bs-ch" viewBox="0 0 24 24" width="11" height="11" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 9l6 6 6-6"/></svg></button>`
      + `<span class="bs-dd" role="menu" hidden>${["all", ...BSIDES].map((x) => `<button type="button" role="menuitem" data-bside="${x}" class="${sd === x ? "on" : ""}">${BICON[x]}<span>${NAMES[x]}</span></button>`).join("")}</span></span>`;
    const props = ["border-width", "border-style", "border-color", ...BSIDES.flatMap((x) => [`border-${x}-width`, `border-${x}-style`, `border-${x}-color`])];
    // what was typed shows (2026-11-14: "I am trying to make this border 1px, but it's not taking it"): the measured
    // width on a zoomed canvas reads 0.9 for 1px, so the element's own value comes first, then the measure (thin lines snap up)
    // (a zoomed canvas measures a 2px border as 1px): the width the site's own styles set comes next, the measure last
    const ow = parseFloat(own(wp) || (sd === "all" ? "" : own("border-width")) || ""), mw = parseFloat(wv) || 0;
    const dw = isNaN(ow) && mw > 0 ? parseFloat(declared(I.el, "border" + cap + "Width")) : NaN;
    const bw = !isNaN(ow) ? Math.round(ow * 100) / 100 : !isNaN(dw) && Math.abs(dw - mw) <= 1.5 ? dw : mw > 0 ? Math.max(0.5, Math.round(mw * 2) / 2) : 0;
    // Border style (tester report 2026-11-17: only solid was possible): Solid, Dashed, Dotted, Double for the chosen sides,
    // a small dropdown like the sides one; Double needs 3px to show two lines, so picking it on a thinner border makes it 3px
    const spp = sd === "all" ? "border-style" : `border-${sd}-style`, sv0 = c["border" + cap + "Style"];
    const bst = BSTYLES.some((x) => x[0] === sv0) ? sv0 : "solid", has = bw > 0 && sv0 !== "none";
    // a labelled Border style dropdown of its own (tester batch5 2026-11-18: "no border style" — it was a small unlabelled
    // icon at the end of the colour row, so nobody found it); None takes the border away and keeps its width and colour
    const bstRow = `<div class="pr pr-sub${has || sv0 === "none" ? "" : " bc-off"}"><span class="pl"><span>Border style</span></span><div class="pc">${ddHtml("data-bstdd", spp + "|" + wp, sv0 === "none" ? "none" : bst, [...BSTYLES.map(([v, l]) => [v, l]), ["none", "None"]], "Border style")}</div></div>`;
    const styles = `<span class="bs-w bst-w"><button type="button" class="bs-tg bst-tg" data-bsttg aria-haspopup="menu" aria-expanded="false" title="Border style: ${BSTYLES.find((x) => x[0] === bst)[1]}">${bstIcon(bst)}<svg class="bs-ch" viewBox="0 0 24 24" width="11" height="11" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 9l6 6 6-6"/></svg></button>`
      + `<span class="bs-dd" role="menu" hidden>${BSTYLES.map(([v, l]) => `<button type="button" role="menuitem" data-bstyle="${v}" data-bsp="${spp}" data-bwp="${wp}" class="${bst === v ? "on" : ""}">${bstIcon(v)}<span>${l}${v === "double" ? "<i> · 3px or more</i>" : ""}</span></button>`).join("")}</span></span>`;
    return row("Border", field(wp, bw, { min: 0, empty: "0" }) + sides, wp, props)
      + `<div class="pr pr-sub${has ? "" : " bc-off"}">${'<span class="pl"><span>Border color</span></span>'}<div class="pc">${colorField(cp, cv)}</div></div>` + bstRow
      + (has ? "" : `<p class="bc-hint">Pick a color to add a 1px border, or set a size above.</p>`);
  }
  // Corners (2026-11-10: "all corner separate radius control, design it like the border"): the same small toggle
  // beside the number picks All corners or one corner; the number then edits that corner only.
  const CORNERS = ["top-left", "top-right", "bottom-right", "bottom-left"];
  const CNAMES = { all: "All corners", "top-left": "Top left", "top-right": "Top right", "bottom-right": "Bottom right", "bottom-left": "Bottom left" };
  const CICON = { all: '<svg viewBox="0 0 16 16" width="13" height="13"><rect x="2.5" y="2.5" width="11" height="11" rx="4" fill="none" stroke="currentColor" stroke-width="1.6"/></svg>' };
  CORNERS.forEach((cn) => { const d = { "top-left": "M2.5 9V6.5a4 4 0 0 1 4-4H9", "top-right": "M7 2.5h2.5a4 4 0 0 1 4 4V9", "bottom-right": "M13.5 7v2.5a4 4 0 0 1-4 4H7", "bottom-left": "M9 13.5H6.5a4 4 0 0 1-4-4V7" }[cn];
    CICON[cn] = `<svg viewBox="0 0 16 16" width="13" height="13"><rect x="2.5" y="2.5" width="11" height="11" rx="1.5" fill="none" stroke="currentColor" stroke-width="1" opacity=".35" stroke-dasharray="2 1.6"/><path d="${d}" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>`; });
  const ckey = (cn) => "border" + cn.split("-").map((x) => x[0].toUpperCase() + x.slice(1)).join("") + "Radius";
  function cornersRow(c) {
    // Radius (2026-11-11: "rename it to Radius, move it down to border, open all 4 corner options at a time"): the
    // number sets all four corners; the button beside it shows the four corners, each with its own number
    const vals = CORNERS.map((x) => shown(c[ckey(x)]));
    const mixed = vals.some((v) => v !== vals[0]);
    const open = !!(I.el && I.el._gsCopen);
    const tg = `<button type="button" class="bs-tg${open ? " on" : ""}" data-crtg aria-expanded="${open}" title="${open ? "Hide the corners" : "Each corner on its own"}">${CICON[open || mixed ? "top-left" : "all"]}<svg class="bs-ch" viewBox="0 0 24 24" width="11" height="11" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${open ? "M6 15l6-6 6 6" : "M6 9l6 6 6-6"}"/></svg></button>`;
    // Mixed: arrow keys and dragging the label start from the top-left corner's rounding, never from 0
    const main = row("Radius", field("border-radius", mixed ? "" : vals[0], { min: 0, empty: "0", ph: mixed ? "Mixed" : "", cur: mixed ? parseFloat(vals[0]) || 0 : null }) + tg, "border-radius", ["border-radius", ...CORNERS.map((x) => `border-${x}-radius`)]);
    if (!open) return main;
    const SHORT = { "top-left": "TL", "top-right": "TR", "bottom-right": "BR", "bottom-left": "BL" };
    return main + `<div class="pr pr-sub pr-corners"><span class="pl"><span></span></span><div class="pc"><div class="quad">${CORNERS.map((x, i) =>
      field(`border-${x}-radius`, vals[i] || 0, { pre: SHORT[x], min: 0, empty: "0", unit: "", title: CNAMES[x] }).replace('class="nf"', 'class="nf mini"')).join("")}</div></div></div>`;
  }

  // a colour's own opacity (2026-11-10: "separate opacity control for colors beside it" + a cross for no colour)
  const alphaOf = (v) => { const m = /rgba?\(([^)]*)\)/.exec(String(normC(v) || "")); if (!m) return 1; const p = m[1].split(/[\s,\/]+/).filter(Boolean); return p.length > 3 ? Math.max(0, Math.min(1, parseFloat(p[3]) / (/%$/.test(p[3]) ? 100 : 1))) : 1; };
  const colorKey = (prop) => prop === "color" ? "color" : prop === "border-color" ? "borderTopColor" : prop.replace(/-(\w)/g, (m, x) => x.toUpperCase());
  // v with opacity a (0–1): a theme colour stays a theme colour (mixed with transparent), anything else becomes rgba
  function withAlpha(v, a) {
    const raw = String(v || "").trim(), mix = /^color-mix\(in srgb,\s*(.+?)\s+[\d.]+%,\s*transparent\)$/.exec(raw);
    const base = mix ? mix[1] : raw;
    if (!base || base === "transparent" || base === "none") return base;
    if (a >= 0.995) { const n = normC(base), m = /^rgba\(([^)]*)\)$/.exec(n); if (m) { const q = m[1].split(/[\s,]+/); return `rgb(${q[0]}, ${q[1]}, ${q[2]})`; } return n; }
    const pct = Math.round(a * 100);
    if (/^var\(/.test(base)) return `color-mix(in srgb, ${base} ${pct}%, transparent)`;
    const c = document.createElement("canvas").getContext("2d"); c.fillStyle = "#000"; c.fillStyle = normC(base);
    const h = c.fillStyle; if (!/^#[0-9a-f]{6}$/i.test(h)) { const m = /rgba?\(([^)]*)\)/.exec(h); if (!m) return base; const q = m[1].split(/[\s,]+/); return `rgba(${q[0]}, ${q[1]}, ${q[2]}, ${pct / 100})`; }
    return `rgba(${parseInt(h.slice(1, 3), 16)}, ${parseInt(h.slice(3, 5), 16)}, ${parseInt(h.slice(5, 7), 16)}, ${pct / 100})`;
  }
  I.withAlpha = withAlpha;
  const curAlpha = (prop) => I.el ? alphaOf(cs()[colorKey(prop)]) : 1;
  // a new colour picked keeps the opacity the colour had
  // (a colour at 0% is "no colour": a new one picked then shows at full strength, never invisible)
  // opacity inside the colour window (2026-11-11: "I need color opacity option in this color panel"): drag to see it,
  // let go to keep it; a theme colour stays a theme colour (withAlpha mixes it with transparent)
  // (2026-11-11) the bar runs the full width; its number sits in the colour row beside the hex code, typed or dragged
  const alphaBar = (prop) => { const a = Math.round(curAlpha(prop) * 100); return `<div class="cpk-al"><input type="range" min="0" max="100" step="1" value="${a}" aria-label="Colour opacity"></div>`; };
  function wireAlpha(pop, prop, el) {
    const bar = pop.querySelector(".cpk-al"); if (!bar || !el) return;
    const r = bar.querySelector("input"), row = pop.querySelector(".cpk-host .cpk-row");
    let num = null;
    if (row) { row.insertAdjacentHTML("beforeend", `<label class="cpk-f cpk-ap" title="Opacity"><input inputmode="numeric" maxlength="3" autocomplete="off" aria-label="Colour opacity" value="${r.value}"><i>%</i></label>`); num = row.querySelector(".cpk-ap input"); }
    // the colour it works on is read when a change starts, never kept from when the window opened (a colour picked in the
    // window, then the bar moved, put the OLD colour back — 2026-11-11 "there is a bug there")
    const baseNow = () => own(prop) || cs()[colorKey(prop)];
    let base = null;
    const paint = () => { try { bar.style.setProperty("--al-c", withAlpha(baseNow(), 1)); } catch (e) {} };
    paint(); pop._alphaPaint = (a) => { paint(); if (a != null) { const v = Math.round(a * 100); r.value = v; if (num) num.value = v; } };   // a: what the colour now has
    const show = (v) => { if (num && document.activeElement !== num) num.value = v; };
    const keep = (v) => { v = Math.max(0, Math.min(100, Math.round(+v || 0))); const b = base || baseNow(); base = null;
      unlive(el, prop); setProp(prop, withAlpha(b, v / 100)); r.value = v; if (num) num.value = v;
      const op = document.querySelector(`#insp [data-cop="${prop}"]`); if (op) op.value = v; paint(); paintField(prop); };
    r.oninput = () => { if (!base) base = baseNow(); show(r.value); el.style.setProperty(prop, withAlpha(base, +r.value / 100), "important"); (el._gsLive = el._gsLive || new Set()).add(prop); paintField(prop); };
    r.onchange = () => keep(r.value);              // the window stays open
    if (num) {
      num.onkeydown = (e) => { e.stopPropagation(); if (e.key === "Enter") { e.preventDefault(); num.blur(); }
        if (e.key === "ArrowUp" || e.key === "ArrowDown") { e.preventDefault(); num.value = Math.max(0, Math.min(100, (+num.value || 0) + (e.key === "ArrowUp" ? 1 : -1) * (e.shiftKey ? 10 : 1))); keep(num.value); } };
      num.onchange = () => { if (/^\s*\d{1,3}\s*%?\s*$/.test(num.value)) keep(parseInt(num.value, 10)); else num.value = r.value; };
    }
  }
  // "+ New style" beside Theme colors (2026-11-11: "From this color panel, I need way to create new color style
  // easily"): the colour in the window becomes a colour style with a name typed right there, and this element uses it
  // (its opacity stays); it shows in Styles like a colour added there
  const themeHead = () => `<div class="cpk-th"><p>Theme colors</p><button type="button" class="cpk-new" data-newsty title="Save this colour as a colour style">+ New style</button></div>`;
  function wireNewStyle(pop, prop, el, again) {
    const b = pop.querySelector("[data-newsty]"); if (!b || !el) return;
    b.onclick = (e) => {
      e.stopPropagation();
      const ci = pop.querySelector(".cpk-host input[type=color]"), hex = ci && /^#[0-9a-f]{6}$/i.test(ci.value) ? ci.value : "";
      if (!hex || transparent(cs()[colorKey(prop)])) return toast("Pick a colour first, then save it as a style.");
      const n = ((theme && theme.custom) || []).length + 1, pct = Math.round(winAlpha(pop, prop) * 100);
      // its own small card under the heading (2026-11-11 "Make this design better": the name field squeezed the heading)
      b.hidden = true; pop.querySelector(".cpk-nsf")?.remove();
      b.closest(".cpk-th").insertAdjacentHTML("afterend", `<form class="cpk-nsf">
        <div class="nsf-top"><span class="nsf-sw" style="--c:${hex}"></span><span class="nsf-t"><b>New colour style</b><small>${hex.toUpperCase()}${pct < 100 ? ` · used here at ${pct}%` : ""}</small></span></div>
        <input maxlength="30" placeholder="Name it, e.g. Color ${n}" aria-label="Name of the new colour style">
        <div class="nsf-btns"><button type="button" class="nsf-x">Cancel</button><button type="submit" class="nsf-ok">Save style</button></div></form>`);
      const f = pop.querySelector(".cpk-nsf"), inp = f.querySelector("input"); floatPop(pop); inp.focus();      // the taller window still fits the screen
      const cancel = () => { f.remove(); b.hidden = false; floatPop(pop); };
      f.querySelector(".nsf-x").onclick = (ev) => { ev.stopPropagation(); cancel(); };
      inp.onkeydown = (ev) => { ev.stopPropagation(); if (ev.key === "Escape") { ev.preventDefault(); cancel(); } };
      f.onsubmit = async (ev) => {
        ev.preventDefault(); if (f._busy) return; f._busy = true; f.querySelector(".nsf-ok").textContent = "Saving…";
        const r = E.addColorStyle ? await E.addColorStyle(hex, inp.value.trim() || "Color " + n) : { error: "old" };
        if (!r || !r.ok) { f._busy = false; f.querySelector(".nsf-ok").textContent = "Save style";
          return toast(r && r.error === "ai_busy" ? "The AI is working on your site. Try again when it's done." : r && r.error === "no_theme" ? "This site has no colour styles yet." : "Couldn't save the colour style. Please try again."); }
        const a = winAlpha(pop, prop); unlive(el, prop);
        if (prop === "background-color" && fillKind(cs().backgroundImage) !== "solid") setProp("background-image", "none");
        setProp(prop, withAlpha(`var(${r.name})`, a));
        toast(`Saved "${r.label}" to your colour styles`); again();
      };
    };
  }
  // the opacity the window shows now (its bar), for a colour picked in it
  const winAlpha = (pop, prop) => { const r = pop && pop.querySelector(".cpk-al input"); const a = r ? +r.value / 100 : curAlpha(prop); return a < 0.01 ? 1 : a; };
  const keepAlpha = (prop, v) => { if (!v || v === "transparent") return v; const a = curAlpha(prop); return withAlpha(v, a < 0.01 ? 1 : a); };
  const colorExtras = (prop, cur) => transparent(cur) ? "" : `<label class="cf-op" title="Colour opacity"><input inputmode="decimal" autocomplete="off" data-cop="${prop}" value="${Math.round(alphaOf(cur) * 100)}" aria-label="Colour opacity"><i>%</i></label><button type="button" class="cf-x" data-cx="${prop}" title="No colour" aria-label="Remove the colour"><svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg></button>`;
  // ---------- Selection colours (2026-11-11: "all colors from the selected group or layer in a single panel like
  // Figma, and we should be able to change those colors from there"): every colour used inside the picked box — words,
  // fills, borders, icon fills and strokes — once each; changing one changes it everywhere it is used inside ----------
  let selC = [];
  function selColors(root) {
    const W = E.getDoc().defaultView, map = new Map();
    const add = (c, x, prop) => { c = normC(c); if (!c || transparent(c) || /url\(|^none$|^currentcolor$/i.test(c)) return;
      const a = Math.round(alphaOf(c) * 100), k = toHex(c) + "|" + a;
      if (!map.has(k)) map.set(k, { hex: toHex(c), a: a / 100, uses: [] }); map.get(k).uses.push([x, prop]); };
    const all = [root, ...root.querySelectorAll("*")].slice(0, 800);
    for (const x of all) {
      // not CMS items (their looks come from the item design: a change there would go on the next CMS update), not icon definitions
      if (/^(SCRIPT|STYLE|TEMPLATE|NOSCRIPT)$/i.test(x.tagName) || (x.id || "").startsWith("gs-ed-") || x.closest("template, [data-gs-generated], defs, clipPath, mask, symbol, pattern")) continue;
      const c = W.getComputedStyle(x); if (c.display === "none" || c.visibility === "hidden") continue;
      if (x instanceof W.SVGElement) {
        if (/^(path|circle|rect|ellipse|line|polyline|polygon|text|tspan)$/i.test(x.tagName)) {
          if (c.fill && c.fill !== "none") add(c.fill, x, "fill");
          if (c.stroke && c.stroke !== "none" && parseFloat(c.strokeWidth) > 0) add(c.stroke, x, "stroke");
        }
        continue;
      }
      if ([...x.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim())) add(c.color, x, "color");
      add(c.backgroundColor, x, "background-color");
      for (const sd of ["Top", "Right", "Bottom", "Left"]) if (parseFloat(c["border" + sd + "Width"]) > 0 && c["border" + sd + "Style"] !== "none") add(c["border" + sd + "Color"], x, "border-" + sd.toLowerCase() + "-color");
    }
    return [...map.values()].sort((a, b) => b.uses.length - a.uses.length);
  }
  function selColorsHtml(el) {
    selC = [];
    if (!el || !el.firstElementChild || isText(el)) return "";
    try { selC = selColors(el); } catch (e) { return ""; }
    if (selC.length < 1) return "";
    // the five used most, the rest behind "Show all"; the whole panel folds from its corner (2026-11-12: "Don't show all
    // colors at a time … add a toggle on the corner to hide or show this panel"). Both are remembered while the builder is open.
    const rows = selC.slice(0, 40), more = rows.length - 5, shut = !!I.selcShut, all = !!I.selcAll;
    const CHEV = '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 9l6 6 6-6"/></svg>';
    return `<section class="pg selc${shut ? " shut" : ""}${all ? " all" : ""}"><h4><span>Selection colors</span><span class="selc-c">${rows.length}</span><button type="button" class="selc-fold" data-selcfold aria-expanded="${!shut}" title="${shut ? "Show" : "Hide"} the colors">${CHEV}</button></h4>
      <div class="selc-body"><div class="selc-list">${rows.map((x, i) =>
      `<label class="selc-row${i >= 5 ? " extra" : ""}" title="Used ${x.uses.length} time${x.uses.length === 1 ? "" : "s"} inside"><input type="color" value="${x.hex}" data-selc="${i}"><span class="selc-hex">${x.hex.slice(1).toUpperCase()}</span>${x.a < 1 ? `<span class="selc-a">${Math.round(x.a * 100)}%</span>` : ""}<span class="selc-n">${x.uses.length}</span></label>`).join("")}</div>
      ${more > 0 ? `<button type="button" class="selc-more" data-selcmore>${all ? "Show fewer" : `Show all ${rows.length}`}</button>` : ""}</div></section>`;
  }
  function wireSelColors(box) {
    const sec = box.querySelector("section.selc");
    if (sec) {
      const f = sec.querySelector("[data-selcfold]"), m = sec.querySelector("[data-selcmore]");
      if (f) f.onclick = (e) => { e.preventDefault(); I.selcShut = !I.selcShut; sec.classList.toggle("shut", I.selcShut); f.setAttribute("aria-expanded", String(!I.selcShut)); f.title = (I.selcShut ? "Show" : "Hide") + " the colors"; };
      if (m) m.onclick = (e) => { e.preventDefault(); I.selcAll = !I.selcAll; sec.classList.toggle("all", I.selcAll); m.textContent = I.selcAll ? "Show fewer" : `Show all ${sec.querySelectorAll(".selc-row").length}`; };
    }
    box.querySelectorAll("[data-selc]").forEach((inp) => {
      const it = selC[+inp.dataset.selc]; if (!it) return;
      // the preview is drawn over a copy of what each element had inline, and that is put back before the change is kept, so
      // Undo returns the colours as they were (and an inline colour the AI wrote isn't lost)
      const orig = new Map();
      inp.oninput = () => it.uses.forEach(([x, p]) => { if (!orig.has(x)) orig.set(x, x.getAttribute("style")); x.style.setProperty(p, withAlpha(inp.value, it.a), "important"); });
      inp.onchange = () => {
        orig.forEach((st, x) => { if (st == null) x.removeAttribute("style"); else x.setAttribute("style", st); }); orig.clear();
        if (E.markStep) E.markStep();
        it.uses.forEach(([x, p]) => { if (x.isConnected) withEl(x, () => setProp(p, withAlpha(inp.value, it.a))); });
        E.markDirty(); I.show(I.el);
      };
    });
  }
  // the panel's colour field follows the colour window as it changes (2026-11-12: "When I change color in the color
  // picker, it doesn't make live update on the panel"): its swatch, its hex (or theme colour name) and its opacity
  // the Fill row shows what the layer's fill is right now — colour, gradient or picture — while its picker is open (one place
  // for every fill change: tabs, gradient edits, picture upload / remove; tester reports 2026-11-18 "612525" and batch5 #5)
  function syncFillRow() {
    const b = $("insp") && $("insp").querySelector('button.cf[data-cf="background-color"]'); if (!b || !I.el) return;
    const bi = cs().backgroundImage, k = fillKind(bi);
    if (k === "solid") return paintField("background-color");
    const i = b.querySelector("i"), sp = b.querySelector("span");
    if (i) { i.style.background = k === "image" ? "var(--l5)" : bi; if (k === "image") { i.style.backgroundImage = bi; i.style.backgroundSize = "cover"; i.style.backgroundPosition = "center"; } }
    if (sp) sp.textContent = k === "image" ? "Image" : /radial/.test(bi) ? "Radial gradient" : "Linear gradient";
    const w = b.closest(".cf-wrap, .cf-box"); if (w) w.querySelectorAll(".cf-op").forEach((x) => x.hidden = true);
  }
  function paintField(prop) {
    const f = $("insp") && $("insp").querySelector(`button.cf[data-cf="${prop}"]`); if (!f || !I.el) return;
    if (prop === "background-color" && fillKind(E.getDoc().defaultView.getComputedStyle(I.el).backgroundImage) !== "solid") return;
    if (prop === "color" && textGrad()) return;
    const cur = E.getDoc().defaultView.getComputedStyle(I.el)[colorKey(prop)] || "";
    const ownv = own(prop) || "", hit = swatches().find((x) => ownv.includes(x.name));
    const i = f.querySelector("i"), sp = f.querySelector("span");
    if (i) i.style.background = transparent(cur) ? "transparent" : cur;
    if (sp) sp.textContent = transparent(cur) ? "None" : hit ? hit.label : toHex(cur).toUpperCase().replace(/^#/, "");
    const op = $("insp").querySelector(`[data-cop="${prop}"]`); if (op && document.activeElement !== op) op.value = Math.round(alphaOf(cur) * 100);
  }
  I.paintField = paintField;
  // a custom ID for any layer (2026-11-12: "In any stack/group, allow to add custom ID"): the element's own id, so a menu
  // item or button can jump to it (#pricing). Checked: starts with a letter, letters/numbers/-/_, never the builder's own
  // gs- names, never one another layer on this page has. Links on this page to the old ID follow the new one.
  function idInUse(d, id, asNew) {               // asNew: only real ID lookups count (a class "open" in a script is no clash)
    const rx = new RegExp("#" + id.replace(/[.*+?^${}()|[\]\\]/g, "\\$&") + "(?![\\w-])");
    const walk = (rules) => { for (const r of rules) { if (r.selectorText && !/gse-/.test(r.selectorText) && rx.test(r.selectorText)) return true; if (r.cssRules && walk(r.cssRules)) return true; } return false; };
    for (const sh of d.styleSheets) { let rs; try { rs = sh.cssRules; } catch (e) { continue; } if (sh.ownerNode && /^gs-ed-/.test(sh.ownerNode.id || "")) continue; if (walk(rs)) return true; }
    const q = id.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const sx = asNew ? new RegExp("getElementById\\(\\s*['\"`]" + q + "['\"`]|#" + q + "(?![\\w-])") : new RegExp("['\"#]" + q + "['\"]");
    return [...d.querySelectorAll("script:not([src])")].some((sc) => sc.textContent.includes(id) && sx.test(sc.textContent));
  }
  function wireId(box, el) {
    const inp = box.querySelector("[data-elid]"); if (!inp || !el) return;
    inp.onkeydown = (e) => { e.stopPropagation(); if (e.key === "Enter") { e.preventDefault(); inp.blur(); } if (e.key === "Escape") { e.preventDefault(); inp.value = el.id || ""; inp.blur(); } };
    inp.onchange = () => {
      const d = E.getDoc(), old = el.id || "", v = inp.value.trim().replace(/^#/, "").replace(/\s+/g, "-");
      if (v === old) { inp.value = old; return; }
      if (v && /^gs-/i.test(v)) { inp.value = old; return toast("IDs starting with gs- are kept for the builder. Pick another name."); }
      if (v && !/^[A-Za-z][\w-]{0,63}$/.test(v)) { inp.value = old; return toast("An ID starts with a letter and uses only letters, numbers, - and _."); }
      if (v && d.getElementById(v) && d.getElementById(v) !== el) { inp.value = old; return toast(`Another layer on this page already has the ID "${v}".`); }
      // a name the design's look or scripts already use ("#pricing { … }") would dress this layer up as that one
      if (v && idInUse(d, v, true)) { inp.value = old; return toast(`The design already uses "${v}" for its look or behaviour. Pick another name.`); }
      // a component placed more than once on this page: every copy would get the same ID
      { const cp = el.closest("[data-gs-part]"), nm = cp && cp.getAttribute("data-gs-part");
        if (v && nm && nm !== "new" && d.querySelectorAll(`[data-gs-part="${CSS.escape(nm)}"]`).length > 1) { inp.value = old; return toast("This component is on the page more than once, so an ID inside it would repeat. Unlink this copy first."); } }
      // an ID the design itself uses (its look "#pricing { … }", or its scripts) stays: renaming it would quietly break them
      if (old && idInUse(d, old)) { inp.value = old; return toast(`The design uses the ID "${old}" for its look or behaviour, so it stays. Give a layer inside it its own ID instead.`); }
      if (E.markStep) E.markStep();
      if (v) el.id = v; else el.removeAttribute("id");
      let moved = 0;
      if (old && v) {                             // what points at it by name: tabs and their panels, labels, descriptions
        ["aria-controls", "aria-labelledby", "aria-describedby", "aria-owns", "for", "list"].forEach((at) => d.querySelectorAll(`[${at}]`).forEach((x) => {
          const parts = x.getAttribute(at).split(/\s+/); if (parts.includes(old)) { x.setAttribute(at, parts.map((q) => (q === old ? v : q)).join(" ")); moved++; } }));
      }
      if (old && v) {                             // this page's own links to it (#old, page.html#old) now say #new
        const pg = E.page, home = pg === "index.html";
        d.querySelectorAll("a[href]").forEach((a) => {
          const h = a.getAttribute("href"), m = /^(.*)#(.+)$/.exec(h || ""); if (!m || m[2] !== old) return;
          const to = m[1].replace(/^\.?\//, "").replace(/\.html$/, "");
          if (m[1] === "" || to === pg.replace(/\.html$/, "") || (home && (to === "" || to === "index"))) { a.setAttribute("href", m[1] + "#" + v); moved++; }
        });
      }
      const left = old && !v ? d.querySelectorAll(`a[href$="#${CSS.escape(old)}"], [aria-controls~="${CSS.escape(old)}"], [for="${CSS.escape(old)}"]`).length : 0;
      E.markDirty();
      inp.value = v;
      if (left) return toast(`ID removed. ${left} link${left === 1 ? " on this page still points" : "s on this page still point"} to #${old} and won't jump anywhere now.`);
      toast(v ? `ID set: link to it with #${v}${moved ? ` (${moved} link${moved === 1 ? " on this page now points" : "s on this page now point"} to it)` : ""}.` : "ID removed.");
    };
  }
  function colorField(prop, cur) {
    if (prop === "color" && I.el && textGrad()) return `<button class="cf" data-cf="color"><i style="background:${esc(cs().backgroundImage)}"></i><span>Gradient</span></button>`;
    if (prop === "background-color" && I.el) { const bi = cs().backgroundImage, k = fillKind(bi);
      if (k !== "solid") return `<span class="cf-wrap"><span class="cf-box solo"><button class="cf" data-cf="${prop}"><i style="background:${k === "image" ? "var(--l5)" : esc(bi)};${k === "image" ? `background-image:${esc(bi)};background-size:cover;background-position:center` : ""}"></i><span>${k === "image" ? "Image" : /radial/.test(bi) ? "Radial gradient" : "Linear gradient"}</span></button></span><button type="button" class="cf-x" data-cx="background-color" title="No fill" aria-label="Remove the fill"><svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg></button></span>`; }
    const ownv = own(prop) || "", hit = swatches().find((x) => ownv.includes(x.name));
    const solid = (v) => { const m = /rgba?\(([^)]*)\)/.exec(String(v)); if (!m) return toHex(v); const q = m[1].split(/[\s,\/]+/).filter(Boolean).slice(0, 3).map((x) => Math.max(0, Math.min(255, Math.round(parseFloat(x)))));
      return "#" + q.map((x) => x.toString(16).padStart(2, "0")).join(""); };
    const name = transparent(cur) ? "None" : hit ? hit.label : solid(cur).toUpperCase().replace(/^#/, "");
    const ex = colorExtras(prop, cur), cut = ex.indexOf('<button type="button" class="cf-x"');
    return `<span class="cf-wrap"><span class="cf-box${ex ? "" : " solo"}"><button class="cf" data-cf="${prop}"><i style="background:${transparent(cur) ? "transparent" : cur}"></i><span>${esc(name)}</span></button>${cut > 0 ? ex.slice(0, cut) : ""}</span>${cut > 0 ? ex.slice(cut) : ""}</span>`;
  }
  const seg = (prop, opts, cur) => `<div class="segs">${opts.map(([v, l, t]) => `<button data-sg="${prop}" data-v="${v}" class="${cur === v ? "on" : ""}" title="${esc(t || v || "default")}">${l}</button>`).join("")}</div>`;
  const select = (prop, opts, cur) => `<label class="sf"><select data-s="${prop}">${opts.map(([v, l]) => `<option value="${esc(v)}"${String(cur) === String(v) ? " selected" : ""}>${esc(l)}</option>`).join("")}</select>${IC.chev}</label>`;
  const isText = (el) => /^(H[1-6]|P|A|SPAN|LI|BUTTON|LABEL|BLOCKQUOTE|FIGCAPTION|SMALL|STRONG|EM|TD|TH)$/.test(el.tagName) || [...el.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim());
  const TAGS = [["H1", "Heading 1"], ["H2", "Heading 2"], ["H3", "Heading 3"], ["H4", "Heading 4"], ["H5", "Heading 5"], ["H6", "Heading 6"], ["P", "Paragraph"]];

  // the space around and inside: Framer's box — margin outside, padding inside, every side in one picture
  // A section's side space usually comes from the one box inside it (a centred "wrap" with a max width, a width like
  // min(1200px, 100% - 2 × gutter) or padding-inline), not from the section's own padding (bug 2026-11-09: left/right showed
  // 0 and changing them did nothing visible). → { c: that box, l, r: its side space in px, card, max } or null.
  function gutterBox(el) {
    if (!el || !(el.hasAttribute("data-gs-section") || el.tagName === "SECTION")) return null;
    const win = E.getDoc().defaultView;
    const kids = [...el.children].filter((k) => { if (/^(SCRIPT|STYLE|TEMPLATE|LINK|META)$/.test(k.tagName)) return false; const s = win.getComputedStyle(k); return s.display !== "none" && !/absolute|fixed/.test(s.position); });
    if (kids.length !== 1) return null;
    const c = kids[0], sc = win.getComputedStyle(el), kc = win.getComputedStyle(c), sr = el.getBoundingClientRect(), cr = c.getBoundingClientRect();
    const n = (v) => parseFloat(v) || 0;
    const card = !/rgba\(0, 0, 0, 0\)|transparent/.test(kc.backgroundColor) || kc.backgroundImage !== "none" || n(kc.borderLeftWidth) > 0 || kc.boxShadow !== "none";
    const l = cr.left - sr.left - n(sc.paddingLeft) - n(sc.borderLeftWidth) + (card ? 0 : n(kc.paddingLeft) + n(kc.borderLeftWidth));
    const r = sr.right - cr.right - n(sc.paddingRight) - n(sc.borderRightWidth) + (card ? 0 : n(kc.paddingRight) + n(kc.borderRightWidth));
    if ((l < 2 && r < 2) || Math.abs(l - r) > 6 || l < 0 || r < 0) return null;
    const max = kc.maxWidth !== "none" ? null : (kc.getPropertyValue("--container").trim() ? "var(--container)" : null);
    return { c, l: Math.round(l), r: Math.round(r), card, max };
  }
  // the inner box gives its side space to the section: it fills the section (up to its max width, still centred), and the
  // section's own left / right padding becomes the side space you see and set
  function gutterToSection(g, keepSides) {
    withEl(g.c, () => {
      setProp("box-sizing", "border-box"); setProp("width", "100%");
      if (g.max) setProp("max-width", g.max);
      setProp("margin-left", "auto"); setProp("margin-right", "auto");
      if (!g.card) { setProp("padding-left", "0px"); setProp("padding-right", "0px"); }
    });
    const c = cs();
    keepSides.forEach((sd) => { if (own("padding-" + sd) === undefined) setProp("padding-" + sd, Math.round((parseFloat(c["padding" + (sd === "left" ? "Left" : "Right")]) || 0) + (sd === "left" ? g.l : g.r)) + "px"); });
  }
  function boxModel(c) {
    const s = ["top", "right", "bottom", "left"], cap = (x) => x[0].toUpperCase() + x.slice(1);
    const p = s.map((k) => px(c["padding" + cap(k)]));
    const g = gutterBox(I.el);
    if (g) { p[1] = Math.round((parseFloat(p[1]) || 0) + g.r); p[3] = Math.round((parseFloat(p[3]) || 0) + g.l); }
    const inp = (prop, v, cls) => `<input class="bm-${cls}" inputmode="decimal" data-p="${prop}" value="${v}" data-step="1" data-min="${prop.startsWith("padding") ? 0 : ""}" data-empty="${prop.startsWith("padding") ? "0" : "0"}" title="${prop.replace("-", " ")}">`;
    // 2026-10-24: padding only, like Framer — space between items is the Gap of the box holding them
    // Padding (2026-11-13): "All sides" first; a toggle opens Top / Right / Bottom / Left as one row (like Margin).
    // Sides that differ show "Mixed" in All sides; the toggle shows each one
    // when the sides differ the box says "Mixed" (a section's sides hold its content's side space, so they rarely match)
    // (2026-11-14: "different padding, but this doesn't hint any" + "it stays open for all other elements"): sides that
    // differ always show each side; the toggle is a choice for this one element only
    const same = p.every((v) => v === p[0]), open = I.pdOpenEl === I.el ? !!I.pdOpenVal : !same;
    const SIDES = '<path d="M4 8V5a1 1 0 0 1 1-1h3M16 4h3a1 1 0 0 1 1 1v3M20 16v3a1 1 0 0 1-1 1h-3M8 20H5a1 1 0 0 1-1-1v-3" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/>';
    return `<div class="mg-blk pd-blk"><span class="mg-cap"><span>Padding <em class="mg-sub">inside</em></span>${cpb("Padding", ["padding"])}${devsrc() ? `<span class="mg-acts">${rs(["padding", "padding-top", "padding-right", "padding-bottom", "padding-left"])}</span>` : ""}</span></div>
      <div class="bm-quick">${field("padding", same ? p[0] : "", { pre: "All sides", ph: "Mixed", min: 0, empty: "0" })}
        <button class="lk pd-tg${open ? " on" : ""}" data-pdtg aria-pressed="${open}" title="${open ? "Hide each side" : same ? "Set each side" : "The sides differ: show each side"}">${ICON(SIDES)}</button>
</div>${open ? `<div class="quad mg pd-sides">${s.map((sd, i) => field("padding-" + sd, p[i], { pre: sd[0].toUpperCase(), ph: "0", min: 0, empty: "0", unit: "", title: "Padding " + sd + " (inside space)" })).join("")}</div>` : ""}`;
  }
  // 2026-11-24 ("I am changing the space, where all the items are inside one stack, still some space are moving, some
  // not"): a plain box (blocks on top of each other) shows in the panel as a Stack with a Gap, so the canvas must treat it as
  // one too. ONE rule for both (the panel's Layout and editor.js's space handles): before, the canvas moved such a box's
  // spaces one at a time as the items' own margins, and the Gap never reached them.
  function plainStack(el, c) {
    if (!el || !el.children || !el.children.length) return false;
    c = c || el.ownerDocument.defaultView.getComputedStyle(el);
    return /^(block|flow-root)$/.test(c.display) && !isText(el) && !/^(IMG|PICTURE|VIDEO|SVG|svg|FORM|UL|OL|TABLE)$/.test(el.tagName);
  }
  // the items of a stack that keep a space of their own along it (a margin the Gap adds to): the panel says so and can even
  // them out; a Gap typed or dragged clears them (setProp)
  function ownSpaced(el) {
    const win = el.ownerDocument.defaultView, c = win.getComputedStyle(el);
    if (/grid/.test(c.display)) return [];
    const col = !/flex/.test(c.display) || c.flexDirection.startsWith("column"), ms = col ? ["margin-top", "margin-bottom"] : ["margin-left", "margin-right"];
    const kids = [...el.children].filter((k) => { const kc = win.getComputedStyle(k); return kc.display !== "none" && !/absolute|fixed/.test(kc.position) && !/^(SCRIPT|STYLE|TEMPLATE|BR)$/.test(k.tagName); });
    return kids.filter((k, i) => { const kc = win.getComputedStyle(k);
      // the space before the first item and after the last one is not between items: only the inner sides count
      return (i > 0 && parseFloat(kc.getPropertyValue(ms[0])) > 0.5) || (i < kids.length - 1 && parseFloat(kc.getPropertyValue(ms[1])) > 0.5); });
  }
  // the smallest space between two items in a row (or stack) as it shows on the page
  function seenGap(el, col) {
    // where the row really puts each item: a Relative item's own nudge (left / top) and a move (translate, a hover lift) are
    // taken off, or a photo nudged 50% to the right showed as a 743 Gap that the Gap could never change
    const r = [...(el ? el.children : [])].filter((k) => { const kc = k.ownerDocument.defaultView.getComputedStyle(k); return kc.display !== "none" && !/absolute|fixed/.test(kc.position); }).map((k) => {
      const kc = k.ownerDocument.defaultView.getComputedStyle(k), b = k.getBoundingClientRect(); let dx = 0, dy = 0;
      if (/relative|sticky/.test(kc.position)) { const n = (v) => /px$/.test(v) ? parseFloat(v) : 0; dx = kc.left !== "auto" ? n(kc.left) : -n(kc.right); dy = kc.top !== "auto" ? n(kc.top) : -n(kc.bottom); }
      const m = /^matrix\(([^)]*)\)$/.exec(kc.transform); if (m) { const q = m[1].split(",").map(Number); dx += q[4] || 0; dy += q[5] || 0; }
      if (kc.translate && kc.translate !== "none") { const t = kc.translate.split(/\s+/).map((x) => /px$/.test(x) ? parseFloat(x) : 0); dx += t[0] || 0; dy += t[1] || 0; }
      return { left: b.left - dx, right: b.right - dx, top: b.top - dy, bottom: b.bottom - dy, width: b.width, height: b.height }; });
    let min = Infinity;
    for (let i = 1; i < r.length; i++) {
      const same = col ? true : Math.abs(r[i].top - r[i - 1].top) < Math.min(r[i].height, r[i - 1].height) / 2;
      const d = col ? r[i].top - r[i - 1].bottom : r[i].left - r[i - 1].right;
      if (same && d >= 0) min = Math.min(min, d);
    }
    return min === Infinity ? 0 : Math.round(min);
  }
  // Layout, one labelled row per choice (Framer's model, our look): Type, Direction, Distribute, Align, Wrap, Gap
  function layoutPanel(c, grid, el) {
    const col = c.flexDirection.startsWith("column");
    const norm = (v) => v === "start" || v === "normal" || v === "left" ? "flex-start" : v === "end" || v === "right" ? "flex-end" : v;
    let gap = px((col ? c.rowGap : c.columnGap) === "normal" ? (col ? c.columnGap : c.rowGap) : (col ? c.rowGap : c.columnGap));
    // 2026-10-31: "Space between" spreads the items out by itself, so the Gap showed 0 over a big gap on the
    // canvas. The Gap shows the space you really see; typing or sliding a Gap switches Distribute to Start so it holds.
    if (!grid && (/flex/.test(c.display) || plainStack(el))) gap = Math.max(gap, seenGap(el, col));       // spread out, or the items' own margins
    // items with a space of their own (2026-11-24): the Gap adds to it, so some spaces seemed not to follow the Gap
    const own_ = grid ? [] : ownSpaced(el);
    const al = norm(c.alignItems) === "baseline" ? "flex-start" : norm(c.alignItems);
    // a row lines items up top / middle / bottom; a stack lines them up left / centre / right
    const turn = (svg) => col ? svg.replace("<svg ", '<svg style="transform:rotate(-90deg)" ') : svg;
    const cols = (c.gridTemplateColumns.split(" ").filter(Boolean).length) || 1;
    const rot = (svg) => svg.replace("<svg ", '<svg style="transform:rotate(-90deg)" ');
    const gAl = (v) => /^(flex-)?start$|^self-start$|^left$/.test(v) ? "start" : /^(flex-)?end$|^self-end$|^right$/.test(v) ? "end" : v === "center" ? "center" : "stretch";   // normal / legacy = fill
    return `<section class="pg lay2">${head("Layout", LAYOUT)}
      ${row("Type", seg("__type", [["flex", "Stack", "Items flow in one direction"], ["grid", "Grid", "Items sit in columns"]], grid ? "grid" : "flex"))}
      ${grid ? row("Columns", field("grid-template-columns", cols, { unit: "", min: 1, title: "Columns" }), "grid-template-columns", ["grid-template-columns"])
        // where each item sits in its cell (QA report 2026-11-14 #4: "Grid has Columns and Gap but no alignment")
        + row("Align", seg("align-items", [["start", IC.aStart, "Top"], ["center", IC.aCenter, "Middle"], ["end", IC.aEnd, "Bottom"], ["stretch", IC.aFill, "Fill the cell's height"]], gAl(c.alignItems)), "", ["align-items"])
        + row("Justify", seg("justify-items", [["start", rot(IC.aStart), "Left"], ["center", rot(IC.aCenter), "Centre"], ["end", rot(IC.aEnd), "Right"], ["stretch", rot(IC.aFill), "Fill the cell's width"]], gAl(c.justifyItems)), "", ["justify-items"]) : `
      ${row("Direction", seg("flex-direction", [["row", IC.row, "Side by side"], ["column", IC.col, "On top of each other"]], col ? "column" : "row"), "", ["flex-direction"])}
      ${row("Distribute", select("justify-content", [["flex-start", col ? "Top" : "Left"], ["center", col ? "Middle" : "Centre"], ["flex-end", col ? "Bottom" : "Right"], ["space-between", "Space between"], ["space-around", "Space around"], ["space-evenly", "Space evenly"]], norm(c.justifyContent)), "", ["justify-content"])}
      ${row("Align", seg("align-items", [["flex-start", turn(IC.aStart), col ? "Left" : "Top"], ["center", turn(IC.aCenter), "Center"], ["flex-end", turn(IC.aEnd), col ? "Right" : "Bottom"], ["stretch", turn(IC.aFill), "Fill the space"]], al), "", ["align-items"])}
      ${col ? "" : row("Wrap", seg("flex-wrap", [["wrap", "Yes", "Wrap onto new lines"], ["nowrap", "No", "Keep on one line"]], c.flexWrap === "wrap" ? "wrap" : "nowrap"), "", ["flex-wrap"])}`}
      ${(() => { const cg = px(c.columnGap === "normal" ? "0" : c.columnGap), rg = px(c.rowGap === "normal" ? "0" : c.rowGap);
        // a Grid (or a Stack that wraps) has rows and columns: the Gap can split into X (between columns) and Y (between
        // rows), linked by default; sides that differ always show both (a tester 2026-11-18)
        const two = grid || c.flexWrap === "wrap", open = two && (I.gapOpenEl === el ? !!I.gapOpenVal : String(cg) !== String(rg));
        const tg = two ? `<button class="lk pd-tg gap-tg${open ? " on" : ""}" data-gaptg aria-pressed="${open}" title="${open ? "Link: one gap both ways" : "Set the gap between columns (X) and rows (Y) apart"}">${ICON('<path d="M5 4v16M19 4v16M9 12h6M4 9h16M4 15h16" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" opacity=".9"/>')}</button>` : "";
        return open ? row("Gap", `<div class="gap-xy">${field("column-gap", cg, { pre: "X", min: 0, empty: "0", title: "Space between columns" })}${field("row-gap", rg, { pre: "Y", min: 0, empty: "0", title: "Space between rows" })}</div>${tg}`, "gap", ["gap", "row-gap", "column-gap"])
          : row("Gap", field("gap", gap, { min: 0, empty: "0", title: "Space between items" }) + `<input class="rng" type="range" min="0" max="120" step="1" value="${Math.min(120, gap)}" data-rng="gap" title="Space between items">` + tg, "gap", ["gap", "row-gap", "column-gap"]); })()}
      ${own_.length ? `<div class="gap-own" data-gapown><span>${own_.length === 1 ? "1 item has" : own_.length + " items have"} its own space, so the Gap does not set every space.</span><button type="button" class="gap-own__go" data-gapfix title="Clear the items' own spaces: the Gap sets every space">Use Gap only</button></div>` : ""}
    </section>`;
  }
  // CMS (2026-10-31): inside a CMS item, or on an item's own page, any layer can show one of the item's fields
  function cmsPanel(el) {
    const x = E.cmsCtx && E.cmsCtx(el); if (!x) return "";
    // a reference field adds its collection's fields as "Category › Name" choices, and itself as the picked item's name
    // (on a link: the picked item's page) — 2026-11-14, like Webflow / Framer
    const R = E.cmsRef, all_ = E.cms || {}, lab_ = (f) => f.label || f.name.replace(/[_-]+/g, " ").replace(/^./, (c) => c.toUpperCase());
    const flat = []; x.fields.forEach((f) => {
      if (!R || !R.refOf(f)) { flat.push(f); return; }
      const tc = all_[f.ref] || { fields: [] };
      flat.push({ name: f.name, label: lab_(f) + (f.multiple ? " (names)" : " (name)"), type: "text", _ref: true, _page: !!tc.path });
      (tc.fields || []).filter((g) => !R.refOf(g)).forEach((g) => flat.push({ name: f.name + "." + g.name, label: lab_(f) + " › " + lab_(g), type: g.type || "text" }));
    });
    const F = (types) => flat.filter((f) => !f._ref && types.includes(f.type || "text") || (f._ref && types.includes("text"))).map((f) => [f.name, f.label || f.name]);
    const opt = (none, list) => [["", none], ...list];
    let main = "";
    // on an item's own page: the next / previous item's title and page too (Framer-style Previous / Next, 2026-11-17)
    const NEAR_T = x.page ? [["__near:next", "Next item's title"], ["__near:prev", "Previous item's title"]] : [];
    // count of linked items (2026-12-04): every other collection's reference field that links to this one, e.g. "Count of Tools"
    const COUNT_T = []; Object.entries(all_).forEach(([n, c]) => { const rf = (c.fields || []).filter((g) => R && R.refOf(g) === x.coll);
      rf.forEach((g) => COUNT_T.push(["__count:" + n + "." + g.name, "Count of " + (c.label || n) + (rf.length > 1 || n === x.coll ? " (" + lab_(g) + ")" : "")])); });
    if (x.kind === "text") main = row("Text", select("__cms:field", opt("Fixed text", [...F(["text", "number", "select", "date", "slug", ...(/^(H[1-6]|SPAN|A|BUTTON|LABEL)$/.test(el.tagName) ? [] : ["richtext"])]), ...NEAR_T, ...COUNT_T]), x.nearText ? "__near:" + x.nearText : x.count ? "__count:" + x.count : x.field));
    else if (x.kind === "image") main = row("Image", select("__cms:field", opt("Fixed image", F(["image"])), x.field));
    else if (x.kind === "link") { const L_ = [...F(["link"]).filter(([n]) => !flat.find((f) => f.name === n && f._ref)), ...flat.filter((f) => f._ref && f._page).map((f) => [f.name, f.label.replace(/ \((name|names)\)$/, "") + "'s page"])];
      const NEAR_L = x.page && x.path ? [["__next", "Next item's page"], ["__prev", "Previous item's page"]] : [];
      main = row("Links to", select("__cms:link", opt("Fixed link", [...(x.path && !x.page ? [["__page", "This item's page"]] : []), ...NEAR_L, ...L_]), x.link ? "__page" : x.near ? "__" + x.near : (L_.some(([n]) => n === x.field) ? x.field : ""))); }
    else if (x.kind === "video") main = row("Video", select("__cms:field", opt("Fixed video", F(["link"]).filter(([n]) => !flat.find((f) => f.name === n && f._ref))), x.field));   // a link field holding a YouTube / Vimeo / video link
    else main = row("Background", select("__cms:bg", opt("No CMS image", F(["image"])), x.bg));
    const cols_ = F(["color"]);
    if (cols_.length && (x.kind === "text" || x.kind === "link")) main += row("Text colour", select("__cms:color", opt("Fixed colour", cols_), x.color));
    if (cols_.length && x.kind !== "image") main += row("Fill colour", select("__cms:bgcolor", opt("Fixed fill", cols_), x.bgcolor));
    const shows = [["", "Always"], ...flat.flatMap((f) => (f.type || "text") === "boolean" ? [[f.name, (f.label || f.name) + " is on"], ["!" + f.name, (f.label || f.name) + " is off"]] : [[f.name, (f.label || f.name).replace(/ \((name|names)\)$/, "") + " is filled"]])];
    return `<section class="pg pcms"><h4><span>CMS</span><span class="pcms-tag">${esc(x.label)}</span></h4>
      <p class="pcms-note">${x.page ? "This item's page: connected layers show this item's fields." : "Shown for every item: change it here and every item follows."}</p>
      ${main}${row("Show if", select("__cms:show", shows, x.show))}</section>`;
  }
  // the CMS list itself: which collection, in what order, which items, how many (2026-10-31)
  function cmsListPanel(el) {
    const L = E.cmsList && E.cmsList(el); if (!L) return "";
    const all = E.cms || {}, c = all[L.coll] || { fields: [] }, fs = c.fields || [];
    const sel = (attr, opts, cur) => `<label class="sf"><select data-cmsl="${attr}">${opts.map(([v, l]) => `<option value="${esc(v)}"${String(cur ?? "") === String(v) ? " selected" : ""}>${esc(l)}</option>`).join("")}</select>${IC.chev}</label>`;
    const sorts = [["", "As in the CMS"], ...fs.filter((f) => !["image", "richtext", "boolean"].includes(f.type) && !(E.cmsRef && E.cmsRef.refOf(f))).flatMap((f) => f.type === "date"
      ? [["-" + f.name, `${f.label || f.name}: newest first`], [f.name, `${f.label || f.name}: oldest first`]] : [[f.name, `${f.label || f.name}: A → Z`], ["-" + f.name, `${f.label || f.name}: Z → A`]])];
    const n = (max) => [["", "All"], ...Array.from({ length: max }, (_, i) => [String(i + 1), String(i + 1)])];
    const isItemPage = (E.getDoc().documentElement.getAttribute("data-gs-item-of") || "").startsWith(L.coll + ":");
    const only = el.getAttribute("data-gs-only");
    return `<section class="pg pcms"><h4><span>CMS list</span><span class="pcms-tag">${esc(c.label || L.coll)}</span></h4>
      ${only ? `<p class="pcms-note">Shows ${only.split(",").length} picked items. Set an order or a filter to show items by a rule instead.</p>` : ""}
      ${row("Collection", sel("collection", Object.entries(all).map(([k, v]) => [k, v.label || k]), L.coll))}
      ${row("Order", sel("sort", sorts, el.getAttribute("data-gs-sort") || ""))}
      ${row("Show", sel("limit", n(24), el.getAttribute("data-gs-limit") || ""))}
      ${row("Skip", sel("skip", [["", "None"], ...n(12).slice(1).map(([v]) => [v, "First " + v])], el.getAttribute("data-gs-skip") || ""))}
      ${isItemPage ? row("This item", sel("not-current", [["", "Show it too"], ["1", "Leave it out"]], el.hasAttribute("data-gs-not-current") ? "1" : "")) : ""}
      ${row("Filters", filterBtn(el, L.coll))}
      ${row("If empty", `<label class="nf"><input data-cmsl="empty" placeholder="Nothing here yet" value="${esc(el.getAttribute("data-gs-empty") || "")}"></label>`)}
      <p class="pcms-note">Add, remove or reorder the items themselves in the CMS.</p></section>`;
  }
  // ---------- Filters (2026-11-14): several conditions on a CMS list, all or any ----------
  // Stored in data-gs-filter as text (gscms.parse_filter): "any; category=news; price:gt=10". Controls with more than two
  // choices are custom dropdowns, on/off is a switch.
  const FLT_OPS = {
    text: [["is", "is"], ["not", "is not"], ["contains", "contains"], ["set", "is filled"], ["empty", "is empty"]],
    select: [["is", "is"], ["not", "is not"], ["any", "is any of"], ["set", "is filled"], ["empty", "is empty"]],
    number: [["is", "is"], ["gt", "is more than"], ["lt", "is less than"], ["set", "is filled"], ["empty", "is empty"]],
    date: [["gt", "is after"], ["lt", "is before"], ["set", "is filled"], ["empty", "is empty"]],
    ref: [["is", "is"], ["not", "is not"], ["any", "is any of"], ["set", "is filled"], ["empty", "is empty"]],
    multi: [["has", "includes"], ["not", "doesn't include"], ["any", "includes any of"], ["set", "is filled"], ["empty", "is empty"]],
    image: [["set", "is filled"], ["empty", "is empty"]],
  };
  const fltKind = (f) => !f ? "text" : E.cmsRef && E.cmsRef.refOf(f) ? (f.multiple ? "multi" : "ref") : f.type === "boolean" ? "boolean"
    : f.type === "select" ? "select" : f.type === "number" ? "number" : f.type === "date" ? "date" : f.type === "image" ? "image" : "text";
  const DDCHEV = '<svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"><path d="M18 9s-4.4 6-6 6-6-6-6-6"/></svg>';
  const DDTICK = '<svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg>';
  // a custom dropdown: key says what it sets; multi = several picks (the menu stays open)
  const fdd = (key, opts, cur, multi, ph) => {
    const on = (v) => multi ? (cur || []).includes(v) : String(cur ?? "") === String(v);
    const shown = multi ? opts.filter(([v]) => on(v)).map(([, l]) => l).join(", ") : ((opts.find(([v]) => on(v)) || [])[1] || "");
    return `<div class="vdd fdd" data-lfdd="${esc(key)}"${multi ? " data-multi" : ""}><button type="button" class="vdd-b" aria-haspopup="listbox" aria-expanded="false"><span class="${shown ? "" : "fdd-ph"}">${esc(shown || ph || "Choose…")}</span>${DDCHEV}</button>
      <div class="vdd-m" role="listbox"${multi ? ' aria-multiselectable="true"' : ""} hidden>${opts.length ? opts.map(([v, l]) => `<button type="button" role="option" data-v="${esc(v)}" class="${on(v) ? "on" : ""}" aria-selected="${on(v)}"><span>${esc(l)}</span>${on(v) ? DDTICK : ""}</button>`).join("") : `<span class="fdd-none">Nothing to pick yet</span>`}</div></div>`;
  };
  function filterPanel(el, coll) {
    const R = E.cmsRef; if (!R) return "";
    const all = E.cms || {}, c = all[coll] || { fields: [] }, fm = R.fieldMap(coll);
    const lab = (f) => f.label || f.name.replace(/[_-]+/g, " ").replace(/^./, (x) => x.toUpperCase());
    const fields = (c.fields || []).filter((f) => f.type !== "richtext");
    const { mode, conds } = R.parseFilter(el.getAttribute("data-gs-filter") || "");
    const of = (E.getDoc().documentElement.getAttribute("data-gs-item-of") || ""), curColl = of.split(":")[0], curLabel = curColl ? ((all[curColl] || {}).label || curColl) : "";
    const valueOpts = (f) => {                      // the choices for a select or a reference, with "this page's item" on an item page
      const k = fltKind(f), out = [];
      if (k === "ref" || k === "multi") {
        if (curColl && f.ref === curColl) out.push(["@current", "This page's item"]);
        else if (curColl === coll) out.push(["@current", "Same as this page"]);
        ((all[f.ref] || {}).items || []).forEach((it) => out.push([it.slug, R.titleOfIt(all[f.ref], it) + (it._draft ? " (draft)" : "")]));
      } else if (k === "select") { if (curColl === coll) out.push(["@current", "Same as this page"]); (f.options || []).forEach((o) => out.push([o, o])); }
      return out;
    };
    const rows = conds.map(([fn, op, vals], i) => {
      const f = fm[fn], k = fltKind(f), ops = FLT_OPS[k] || [];
      const fieldDd = fdd("f:" + i, [...fields.map((x) => [x.name, lab(x)]), ...(f ? [] : [[fn, fn + " (gone)"]])], fn);
      let second;
      if (k === "boolean") {
        const on = /^(true|1|yes|on)$/i.test(String(vals[0] ?? "")) !== (op === "not");
        second = `<label class="fsw" title="Show items where this is ${on ? "on" : "off"}"><input type="checkbox" data-lfsw="${i}"${on ? " checked" : ""}><i></i><span>${on ? "is on" : "is off"}</span></label>`;
      } else {
        const noVal = op === "set" || op === "empty", opDd = fdd("o:" + i, ops, op);
        let val = "";
        if (!noVal) {
          if (k === "ref" || k === "multi" || k === "select") val = fdd("v:" + i, valueOpts(f), op === "any" ? vals : vals[0], op === "any", op === "any" ? "Pick some…" : "Pick one…");
          else if (k === "date") {
            const today = vals[0] === "@today";
            val = fdd("d:" + i, [["@today", "Today"], ["__pick", "A date…"]], today ? "@today" : "__pick") + (today ? "" : `<label class="nf"><input type="date" data-lfv="${i}" value="${esc(/^\d{4}-\d\d-\d\d$/.test(vals[0] || "") ? vals[0] : "")}"></label>`);
          } else val = `<label class="nf"><input ${k === "number" ? 'type="number" step="any"' : 'type="text"'} data-lfv="${i}" placeholder="${k === "number" ? "0" : "Type a value"}" value="${esc(vals[0] ?? "")}"></label>`;
        }
        second = `<div class="flt-op${noVal ? " full" : ""}">${opDd}</div>${val ? `<div class="flt-val">${val}</div>` : ""}`;
      }
      return `<div class="flt" data-fi="${i}"><div class="flt-r">${fieldDd}<button type="button" class="ibtn flt-x" data-lfx="${i}" title="Remove this filter" aria-label="Remove this filter">×</button></div><div class="flt-r flt-r2">${second}</div></div>`;
    });
    return `<div class="lfp-h"><b>Filters</b><span>${esc(c.label || coll)}</span><button type="button" class="ibtn lfp-x" data-lfclose aria-label="Close">×</button></div>
      <div class="lfp-b">${conds.length > 1 ? `<div class="flt-mode"><div class="segs">${[["all", "Match all", "Show items that match every filter"], ["any", "Match any", "Show items that match at least one filter"]].map(([v, l, t]) => `<button type="button" data-lfmode="${v}" class="${(mode === "any" ? "any" : "all") === v ? "on" : ""}" title="${t}">${l}</button>`).join("")}</div></div>` : ""}
      ${rows.join(conds.length > 1 ? `<span class="flt-join">${mode === "any" ? "or" : "and"}</span>` : "")}
      ${fields.length ? `<button type="button" class="flt-add" data-lfadd>+ Add filter</button>` : `<p class="pcms-note">Add fields to this collection in the CMS to filter by them.</p>`}
      ${conds.length ? "" : `<p class="pcms-note">Show only some items: by category, a date, a price, an on/off switch…</p>`}</div>`;
  }
  // the sidebar keeps one row (2026-11-14: "Show the filters in a modal like color selection… sidebar will be too long"):
  // a button that says what is set and opens the Filters window beside the panel
  function filterBtn(el, coll) {
    const R = E.cmsRef; if (!R) return "";
    const { mode, conds } = R.parseFilter(el.getAttribute("data-gs-filter") || ""), fm = R.fieldMap(coll);
    const lab = (n) => { const f = fm[n]; return f ? (f.label || f.name.replace(/[_-]+/g, " ").replace(/^./, (x) => x.toUpperCase())) : n; };
    const txt = !conds.length ? "Show all items" : conds.length === 1 ? lab(conds[0][0]) : `${conds.length} filters · ${mode === "any" ? "any" : "all"} match`;
    return `<button type="button" class="vdd-b lf-open${conds.length ? " on" : ""}" data-lfopen title="Show only some items"><span class="${conds.length ? "" : "fdd-ph"}">${esc(txt)}</span><svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"><path d="M4 6h16M7 12h10M10 18h4"/></svg></button>`;
  }
  let lfPop = null;
  function closeFilters() { if (lfPop) { lfPop.remove(); document.removeEventListener("pointerdown", lfOut, true); document.removeEventListener("keydown", lfKey, true); lfPop = null; } }
  const lfOut = (e) => { if (lfPop && !lfPop.contains(e.target) && !e.target.closest("[data-lfopen]")) closeFilters(); };
  const lfKey = (e) => { if (e.key === "Escape" && lfPop && !lfPop.querySelector(".vdd.open")) { e.preventDefault(); e.stopPropagation(); closeFilters(); } };
  function drawFilters() {
    const box = lfPop && lfPop._box; if (!box || !box.isConnected) return closeFilters();
    lfPop.innerHTML = filterPanel(box, box.getAttribute("data-gs-collection"));
    lfPop.querySelector("[data-lfclose]").onclick = closeFilters;
    wireFilters(lfPop, box); placeFilters();
  }
  function placeFilters() {                         // beside the panel, level with the Filters row, always on screen
    const b = lfPop && lfPop._btn && lfPop._btn.isConnected ? lfPop._btn : document.querySelector("#insp [data-lfopen]"), ins = document.getElementById("insp");
    const r = (b || ins).getBoundingClientRect(), ir = (ins || b).getBoundingClientRect(), h = lfPop.offsetHeight;
    lfPop.style.left = Math.max(8, ir.left - lfPop.offsetWidth - 10) + "px";
    lfPop.style.top = Math.max(8, Math.min(innerHeight - h - 8, r.top - 40)) + "px";
  }
  function openFilters(btn, box) {
    if (lfPop && lfPop._box === box) return closeFilters();
    closeFilters();
    lfPop = document.createElement("div"); lfPop.className = "lfpop pflt"; lfPop.setAttribute("role", "dialog"); lfPop.setAttribute("aria-label", "Filters");
    lfPop._box = box; lfPop._btn = btn; document.body.appendChild(lfPop);
    document.addEventListener("pointerdown", lfOut, true); document.addEventListener("keydown", lfKey, true);
    drawFilters();
  }
  I.openFilters = () => { const b = document.querySelector("#insp [data-lfopen]"); if (b && I.el) openFilters(b, I.el); return lfPop; };
  I.closeFilters = closeFilters;
  // a filter change: the conditions in, the list drawn again (E.cmsListSet keeps the editor, preview and published page the same)
  async function setFilters(box, conds, mode) { await E.cmsListSet(box, "filter", E.cmsRef.filterText(conds, mode)); if (lfPop && lfPop._box === box) { lfPop._btn = document.querySelector("#insp [data-lfopen]"); drawFilters(); } }
  function newCond(f) {
    const k = fltKind(f);
    return k === "boolean" ? [f.name, "is", ["true"]] : [f.name, "set", []];
  }
  function wireFilters(box, el) {
    const coll = el && el.getAttribute("data-gs-collection"); if (!coll || !E.cmsRef) return;
    const R = E.cmsRef, fm = R.fieldMap(coll), cur = () => R.parseFilter(el.getAttribute("data-gs-filter") || "");
    const change = (fn) => { const { mode, conds } = cur(); const r = fn(conds, mode); return setFilters(el, conds, r || mode); };
    const add = box.querySelector("[data-lfadd]");
    if (add) add.onclick = () => change((cs) => { const used = new Set(cs.map((x) => x[0])), f = ((E.cms[coll] || {}).fields || []).filter((x) => x.type !== "richtext");
      cs.push(newCond(f.find((x) => !used.has(x.name)) || f[0])); });
    box.querySelectorAll("[data-lfx]").forEach((b) => b.onclick = () => change((cs) => { cs.splice(+b.dataset.lfx, 1); }));
    box.querySelectorAll("[data-lfmode]").forEach((b) => b.onclick = () => change(() => b.dataset.lfmode));
    box.querySelectorAll("[data-lfsw]").forEach((x) => x.onchange = () => change((cs) => { cs[+x.dataset.lfsw] = [cs[+x.dataset.lfsw][0], "is", [x.checked ? "true" : "false"]]; }));
    box.querySelectorAll("[data-lfv]").forEach((x) => x.onchange = () => change((cs) => { const c_ = cs[+x.dataset.lfv]; c_[2] = [x.value.trim()]; }));
    const pick = async (key, v, multi, w) => {
      const [k, i_] = key.split(":"), i = +i_;
      await change((cs, mode) => {
        if (k === "f") { if (cs[i][0] !== v) cs[i] = newCond(fm[v] || { name: v }); return; }
        if (k === "o") { const was = cs[i][1]; cs[i][1] = v;
          if (v === "set" || v === "empty") cs[i][2] = [];
          else if (v === "any" && was !== "any") cs[i][2] = cs[i][2].slice(0, 1).filter(Boolean);
          else if (was === "any" || was === "set" || was === "empty") cs[i][2] = cs[i][2].slice(0, 1).filter(Boolean).length ? cs[i][2].slice(0, 1) : (fltKind(fm[cs[i][0]]) === "date" ? ["@today"] : [""]);
          return; }
        if (k === "d") { cs[i][2] = [v === "@today" ? "@today" : new Date().toISOString().slice(0, 10)]; return; }
        if (k === "v") { if (multi) { const s_ = new Set(cs[i][2]); s_.has(v) ? s_.delete(v) : s_.add(v); cs[i][2] = [...s_]; } else cs[i][2] = [v]; }
      });
      if (multi) { const n = lfPop && lfPop.querySelector(`[data-lfdd="${CSS.escape(key)}"] .vdd-b`); if (n) n.click(); }   // several picks: it stays open
    };
    box.querySelectorAll("[data-lfdd]").forEach((w) => {
      const bt = w.querySelector(".vdd-b"), m = w.querySelector(".vdd-m"), multi = w.hasAttribute("data-multi");
      const shut = () => { m.hidden = true; bt.setAttribute("aria-expanded", "false"); w.classList.remove("open"); document.removeEventListener("pointerdown", out, true); };
      const out = (e) => { if (!w.contains(e.target)) shut(); };
      bt.onclick = () => { if (!m.hidden) return shut(); m.hidden = false; bt.setAttribute("aria-expanded", "true"); w.classList.add("open"); document.addEventListener("pointerdown", out, true); const on = m.querySelector(".on") || m.querySelector("[data-v]"); on && on.focus(); };
      m.onclick = (e) => { const o = e.target.closest("[data-v]"); if (!o) return; shut(); pick(w.dataset.lfdd, o.dataset.v, multi, w); };
      m.onkeydown = (e) => { const os = [...m.querySelectorAll("[data-v]")], i = os.indexOf(document.activeElement);
        if (e.key === "ArrowDown" || e.key === "ArrowUp") { e.preventDefault(); (os[(i + (e.key === "ArrowDown" ? 1 : os.length - 1)) % os.length] || os[0]).focus(); }
        if (e.key === "Escape") { e.preventDefault(); shut(); bt.focus(); } };
    });
  }
  // Position (2026-10-31: "allow each element to set their position as Relative/Absolute/Fixed/Sticky"), Framer's
  // model: Auto = where the layout puts it; Relative nudges it from there; Absolute pins it inside the nearest positioned
  // box (its parent becomes Relative by itself); Fixed pins it to the screen; Sticky stays in place while you scroll past.
  const POS = ["position", "top", "right", "bottom", "left", "z-index"];
  // a side is pinned when the item has its own distance there (any bigger size counts), not "auto"
  // (a side written in the page's own HTML or CSS counts too: AI-built pages often carry style="bottom:24px")
  const pinnedSide = (k) => { const v = String(ownUp(k)[0] ?? "").trim(); if (v) return v !== "auto";
    const iq = String(ownUp("inset")[0] ?? "").trim(); if (iq) { const q = quad(iq)[{ top: 0, right: 1, bottom: 2, left: 3 }[k]]; return !!q && q !== "auto"; }
    const dv = String(pageDeclared(I.el, k) || "").trim(); return !!dv && dv !== "auto"; };
  // what the page's OWN HTML / CSS sets (inline style, then its rules): never Bilvo's sheets (the live edits, the saved
  // gs-edits.css switched off at load — a side cleared now must not come back from it), never a switched-off sheet
  function pageDeclared(el, camel) {
    if (!el || !el.ownerDocument) return "";
    if (el.style && el.style[camel]) return el.style[camel];
    const w = el.ownerDocument.defaultView; let out = "";
    const walk = (rules) => { for (const r of rules) {
      if (r.cssRules && r.media) { try { if (w.matchMedia(r.media.mediaText).matches) walk(r.cssRules); } catch (e) {} continue; }
      if (r.cssRules && !r.selectorText) { try { walk(r.cssRules); } catch (e) {} continue; }
      if (!r.selectorText || !r.style || !r.style[camel]) continue;
      try { if (el.matches(r.selectorText)) out = r.style[camel]; } catch (e) {}
    } };
    for (const sh of el.ownerDocument.styleSheets) { const n = sh.ownerNode, href = (n && n.getAttribute && n.getAttribute("href")) || "";
      if (sh.disabled || (n && (/^gs-/.test(n.id || "") || /gs-edits/.test(href)))) continue;
      let rs; try { rs = sh.cssRules; } catch (e) { continue; } if (rs) walk(rs); }
    return out;
  }
  I.sideAt = (el, k, base) => { const prev = I.el, dev = E.dev, stt = I.state; I.el = el; I.state = "regular"; if (base) E.dev = base === true ? "desktop" : base;
    try { return pinnedSide(k); } finally { I.el = prev; E.dev = dev; I.state = stt; } };
  // a side let go: cleared, and "auto" over a value the page's own HTML / CSS or a bigger size still gives it
  const letGo = (set, k, at) => { set({ [k]: "" }); const dev = E.dev; E.dev = at; let still; try { still = pinnedSide(k); } finally { E.dev = dev; } if (still) set({ [k]: "auto" }); };
  // the inset shorthand split into its four sides (so one side can change on its own)
  const splitInset = (set, at) => { const dev = E.dev; E.dev = at; let v; try { v = own("inset"); } finally { E.dev = dev; }
    if (v) { const q4 = quad(v), put = { inset: "" }; ["top", "right", "bottom", "left"].forEach((x, i) => { put[x] = q4[i]; }); set(put); } };
  // where it is now from each side of the box it is measured from (the page's first screen for Fixed)
  function pinDist(el) {
    const d = E.getDoc(), w = d.defaultView, r = el.getBoundingClientRect(), c = w.getComputedStyle(el), de = d.documentElement;
    const m = (k) => parseFloat(c["margin" + k]) || 0, p0 = el.offsetParent;
    // inside a placed box: its layout place (offsetTop / offsetLeft leave out a transform such as a centring translate, and the
    // box's own scrolling), against the box's inner size, so a pin written from these never moves it
    if (c.position !== "fixed" && p0 && p0 !== d.body && p0 !== de && (p0.clientWidth || p0.clientHeight)) {   // (an inline box has no inner size: measured on screen)
      const t = el.offsetTop - m("Top"), l = el.offsetLeft - m("Left");
      return { top: t, left: l, bottom: p0.clientHeight - el.offsetTop - el.offsetHeight - m("Bottom"), right: p0.clientWidth - el.offsetLeft - el.offsetWidth - m("Right") };
    }
    let q;
    if (c.position === "fixed") q = { top: 0, left: 0, right: de.clientWidth, bottom: de.clientHeight };
    else { const p = el.offsetParent;
      if (p && p !== d.body) { const pr = p.getBoundingClientRect(), pc = w.getComputedStyle(p), b = (k) => parseFloat(pc["border" + k + "Width"]) || 0;
        q = { top: pr.top + b("Top"), left: pr.left + b("Left"), right: pr.right - b("Right"), bottom: pr.bottom - b("Bottom") }; }
      else q = { top: -w.scrollY, left: -w.scrollX, right: de.clientWidth - w.scrollX, bottom: de.clientHeight - w.scrollY }; }
    return { top: r.top - q.top - m("Top"), left: r.left - q.left - m("Left"), right: q.right - r.right - m("Right"), bottom: q.bottom - r.bottom - m("Bottom") };
  }
  const OPP = { top: "bottom", bottom: "top", left: "right", right: "left" };
  // one side pinned or let go from the pin box; the item stays where it is
  // the size whose layout the canvas really shows (free.js: Desktop picked in a narrow window shows the tablet layout)
  const shownBucket = () => (window.Free && Free.bucket ? Free.bucket() : true);
  function togglePin(k) {
    if (fanEach(() => togglePin(k))) return;
    const el = I.el, b = shownBucket(), at = b === true ? "desktop" : b, o = OPP[k], set = (x) => I.setFor(el, x, b);
    const dev = E.dev; E.dev = at; let pk, po, ownSz; const V = k === "top" || k === "bottom", SZ = V ? "height" : "width";
    try { pk = pinnedSide(k); po = pinnedSide(o); ownSz = ownUp(SZ)[0]; } finally { E.dev = dev; }
    const d = pinDist(el), r = el.getBoundingClientRect();
    splitInset(set, at);
    if (pk) {
      if (!po) set({ [o]: Math.round(d[o]) + "px" });                                  // never zero pins: the other side holds it
      // a stretched box that shows something (a fill, a picture) or holds nothing keeps its size (Framer); one that only holds
      // content (a list given a stray Bottom) hugs it
      else if (ownSz === undefined || ownSz === "" || ownSz === "auto") { const c = E.getDoc().defaultView.getComputedStyle(el);
        const filled = !/(^transparent$|rgba\([^)]*,\s*0\))/.test(c.backgroundColor) || c.backgroundImage !== "none" || c.boxShadow !== "none" || /^(IMG|VIDEO|SVG|svg|IFRAME|PICTURE|CANVAS)$/.test(el.tagName);
        const empty = !el.children.length && !el.textContent.trim();
        if (filled || empty) set({ [SZ]: Math.round((V ? r.height : r.width)) + "px" }); }
      letGo(set, k, at);
    } else set({ [k]: Math.round(d[k]) + "px" });
  }
  function positionPanel(c) {
    const pos = c.position === "static" ? "static" : c.position;
    const off = (side) => { const v = own(side); return v != null && v !== "" ? shown(v, side) : ""; };
    // Relative / Auto (2026-11-19: "Position relative doesn't show any other position option"): no Top / Left / Layer,
    // like Framer. Distances saved before stay in the page; when they still slide the box over, one line says so, with a way back
    const moved = pos === "relative" && ["top", "right", "bottom", "left", "inset"].some((k) => { const v = String(ownUp(k)[0] ?? "").trim(); return v && !/^(auto|0|0px|0%)$/.test(v) && !/^0(px)?( 0(px)?)*$/.test(v); });
    // Absolute / Fixed: Framer's pin box (2026-12-01: "Can we design the position panel like this"). The four lines
    // round the square are the sides it is pinned to (bright = pinned, faint = not); a click pins or lets go of a side. Its
    // four distances sit round it; a side that isn't pinned shows where it is now, faint, and typing there pins that side
    // instead of the other one (one pin per direction, like Framer; pin both by clicking the line to stretch between them).
    if (/^(absolute|fixed)$/.test(pos)) {
      const d = pinDist(I.el), side = (k, tag) => { const on = pinnedSide(k);
        return `<div class="pin-${k[0]}${on ? "" : " pin-off"}">${field(k, on ? off(k) : "", { ph: String(Math.round(d[k])), unit: "", tag, title: on ? `Pinned ${k}: distance from the ${k} of the box it sits in` : `Not pinned: ${Math.round(d[k])}px from the ${k} now. Type to pin this side` })}</div>`; };
      const ln = (k) => `<button type="button" class="pin-ln pin-ln-${k[0]}${pinnedSide(k) ? " on" : ""}" data-pin="${k}" aria-pressed="${pinnedSide(k)}" title="${pinnedSide(k) ? "Unpin" : "Pin"} ${k}"><i></i></button>`;
      return `<section class="pg">${head("Position", POS)}
      <div class="pinbox">${side("top", "T")}${side("left", "L")}<div class="pin-m">${ln("top")}${ln("left")}${ln("right")}${ln("bottom")}<span class="pin-sq"></span></div>${side("right", "R")}${side("bottom", "B")}</div>
      ${row("Type", select("__pos", [["static", "Auto"], ["relative", "Relative"], ["absolute", "Absolute"], ["fixed", "Fixed"], ["sticky", "Sticky"]], pos), "", ["position"])}
      ${row("Layer", field("z-index", own("z-index") || (c.zIndex === "auto" ? "" : c.zIndex), { unit: "", ph: "Auto", title: "Which goes on top when things overlap (higher = on top)" }), "z-index", ["z-index"])}
    </section>`;
    }
    return `<section class="pg">${head("Position", POS)}
      ${row("Type", select("__pos", [["static", "Auto"], ["relative", "Relative"], ["absolute", "Absolute"], ["fixed", "Fixed"], ["sticky", "Sticky"]], pos), "", ["position"])}
      ${/^(sticky)$/.test(pos) ? `
      ${row("Top", field("top", off("top"), { ph: "Auto", title: "Distance from the top" }) + field("bottom", off("bottom"), { pre: "Bottom", ph: "Auto", title: "Distance from the bottom" }), "top", ["top", "bottom"])}
      ${pos === "sticky" ? "" : row("Left", field("left", off("left"), { ph: "Auto", title: "Distance from the left" }) + field("right", off("right"), { pre: "Right", ph: "Auto", title: "Distance from the right" }), "left", ["left", "right"])}
      ${row("Layer", field("z-index", own("z-index") || (c.zIndex === "auto" ? "" : c.zIndex), { unit: "", ph: "Auto", title: "Which goes on top when things overlap (higher = on top)" }), "z-index", ["z-index"])}` : moved ? `
      <div class="sz-fill-note pos-moved"><span>Moved over from its place in the layout</span><button type="button" class="lnk" data-posback>Put back</button></div>` : ""}
    </section>`;
  }
  // Fixed / Hug / Fill (2026-11-01, like Framer) for width and height: what the item does now, and the switch.
  // Fill in a row stack grows into the space left (flex-grow); in a column or a plain box it takes the full width.
  function boxOf(el) { const p = el.parentElement, w = E.getDoc().defaultView, pc = p ? w.getComputedStyle(p) : null;
    const flex = !!pc && /flex/.test(pc.display), row = flex && !pc.flexDirection.startsWith("column"); return { p, pc, flex, row, col: flex && !row, grid: !!pc && /grid/.test(pc.display) }; }
  const emptyBox = (el) => !el.children.length && !el.textContent.trim() && !/^(IMG|VIDEO|PICTURE|SVG|svg|IFRAME|INPUT|TEXTAREA|SELECT)$/.test(el.tagName);
  function sizeMode(el, ax) {
    const c = cs(), b = boxOf(el), v = String(ownUp(ax === "w" ? "width" : "height")[0] || "");
    if (ax === "h" && /vh$/.test(v)) return "viewport";
    if (/(px|rem|em|vh|vw)$/.test(v)) return "fixed";
    if (/^100%$/.test(v)) return "fill";
    if (/content$/.test(v)) return "hug";
    if (ax === "h" && ratioLocked() && el === I.el) return "hug";          // locked: the height follows the width, never Fill
    const grow = parseFloat(c.flexGrow) > 0, free = /absolute|fixed/.test(c.position);
    if (ax === "w") {
      if (b.row) return grow ? "fill" : "hug";
      if (free || /^inline/.test(c.display)) return "hug";
      if (b.col) return /stretch|normal/.test(c.alignSelf === "auto" ? b.pc.alignItems : c.alignSelf) ? "fill" : "hug";
      const r = el.getBoundingClientRect(), pr = b.p ? b.p.getBoundingClientRect() : r, pad = b.pc ? (parseFloat(b.pc.paddingLeft) || 0) + (parseFloat(b.pc.paddingRight) || 0) : 0;
      return Math.abs(pr.width - pad - r.width) < 2 || b.grid ? "fill" : "fixed";
    }
    if (b.col && grow) return "fill";
    if (b.row && /stretch|normal/.test(c.alignSelf === "auto" ? b.pc.alignItems : c.alignSelf) && !free) return "fill";
    return emptyBox(el) && el.getBoundingClientRect().height > 0 ? "fixed" : "hug";
  }
  function setSize(ax, mode) {
    if (fanEach(() => setSize(ax, mode))) return;
    const el = I.el, b = boxOf(el), r = el.getBoundingClientRect(), W = ax === "w";
    const P = W ? "width" : "height", main = W ? b.row : b.col;         // along the stack's direction, flex-grow does the filling
    if (main) { setProp("flex-grow", mode === "fill" ? "1" : "0"); setProp("flex-basis", mode === "fill" ? "0%" : "auto"); setProp("flex-shrink", mode === "fixed" ? "0" : ""); setProp(W ? "min-width" : "min-height", mode === "fill" ? "0px" : ""); }
    if (mode === "viewport") { setProp(P, "100vh"); return; }
    if (mode === "fixed") setProp(P, Math.max(1, Math.round(W ? r.width : r.height)) + "px");
    else if (mode === "hug") { setProp(P, W ? "fit-content" : "auto"); if (!W && emptyBox(el)) setProp("min-height", "");
      // across the stack, Hug follows the stack's own Align (2026-11-11: "When I made that top text size from Fill to Hug,
      // it moves to left alignment when the stack alignment is already centered"): an item's own "stretch" (left from Fill or a
      // stack) made it hug at the start whatever the stack said
      if (!main && (b.col || b.row) && /^(stretch|normal)$/.test(cs().alignSelf)) setProp("align-self", /^(stretch|normal)$/.test(b.pc.alignItems) ? "flex-start" : "auto"); }
    else if (main) setProp(P, "auto");
    else if (!W && b.row) { setProp("align-self", "stretch"); setProp(P, "auto"); }
    else setProp(P, "100%");
    if (W && mode !== "fixed" && b.col && mode === "fill") setProp("align-self", "stretch");
    if (W && mode === "fill" && !I._fan) requestAnimationFrame(() => { if (el.isConnected && liftWrappers(el)) { E.save && E.save(); if (I.el === el) I.show(el); } });
  }
  // ---------- Fill: Solid / Gradient / Image (2026-11-01) ----------
  // a box's fill is its background colour, or a gradient or a picture as its background image (saved per device like any style)
  const fillKind = (bi) => /^url\(/.test(bi || "") ? "image" : /gradient\(/.test(bi || "") ? "gradient" : "solid";
  const cssHex = (c) => { try { return toHex(c); } catch (x) { return "#000000"; } };
  // a stop's opacity (tester report 2026-11-17): kept as #rrggbbaa, which the canvas and the published site both read
  const gAlpha = (c) => String(c).length > 7 ? Math.round(parseInt(String(c).slice(7, 9), 16) / 2.55) : 100;
  const gWithAlpha = (c, pct) => { pct = Math.max(0, Math.min(100, Math.round(pct))); return String(c).slice(0, 7) + (pct >= 100 ? "" : Math.round(pct * 2.55).toString(16).padStart(2, "0")); };
  function parseGrad(bi) {                       // → {type, angle, stops:[[hex, %]…]} from what the browser shows (rgb() colours)
    // only the first gradient is edited; its shape, size and position (a radial's "70% 90% at 0% 0%") and every other layer stay
    // exactly as they were (2026-11-16: "When I change the color of this gradient, it changes its position fully")
    const layers = topSplit(bi || ""), first = layers[0] || "", gm = /^(?:repeating-)?(linear|radial)-gradient\(([\s\S]*)\)$/.exec(first.trim());
    const g = { type: gm ? gm[1] : /radial/.test(bi) ? "radial" : "linear", angle: 180, stops: [], head: null, rest: layers.slice(1).join(", ") };
    if (gm) { const p0 = (topSplit(gm[2])[0] || "").trim(); if (p0 && !/^(rgba?\(|hsla?\(|#|color\(|color-mix\(|ok|lab\(|lch\(|hwb\(|transparent|currentcolor|[a-z]+\s+\d)/i.test(p0)) g.head = p0; bi = gm[2]; }
    const a = (g.type === "linear" && g.head || "").match(/(-?\d+(?:\.\d+)?)deg/); if (a) g.angle = Math.round(+a[1]);
    else if (g.type === "linear" && g.head) { const to = { "to top": 0, "to right": 90, "to bottom": 180, "to left": 270, "to top right": 45, "to right top": 45, "to bottom right": 135, "to right bottom": 135, "to bottom left": 225, "to left bottom": 225, "to top left": 315, "to left top": 315 }[g.head.toLowerCase()]; if (to != null) g.angle = to; }
    if (!gm) bi = first;                                                        // a conic (or other) first layer: only its colours, every other layer stays
    if (g.head) bi = bi.slice(bi.indexOf(g.head) + g.head.length);            // the colours come after the shape / angle
    const re = /(rgba?\([^)]*\)|#[0-9a-f]{3,8})\s*(\d+(?:\.\d+)?%)?/gi; let m;
    // a see-through stop keeps its see-through (#rrggbbaa): a highlighter is "transparent 55%, green 55%" (2026-11-10, Mailzo)
    const a8 = (c) => { const x = /rgba\([^,]+,[^,]+,[^,]+,\s*([\d.]+)\)/.exec(c) || /\/\s*([\d.]+)\)$/.exec(c), al = x ? parseFloat(x[1]) : 1;
      return al >= 0.999 ? "" : Math.round(Math.max(0, al) * 255).toString(16).padStart(2, "0"); };
    while ((m = re.exec(bi || ""))) g.stops.push([cssHex(m[1]) + a8(m[1]), m[2] ? Math.round(parseFloat(m[2])) : null]);
    if (g.stops.length < 2) { const th = swatches(); g.stops = [[th[0] ? th[0].hex : "#4d7bff", 0], [th[1] ? th[1].hex : "#a855f7", 100]]; }
    // review 2026-11-24: a stop with no position sits where CSS puts it — the first at 0, the last at 100, the others evenly
    // between their positioned neighbours ("#fff, #eee, #000 40%" is 0 / 20 / 40, not 0 / 50 / 40)
    const P = g.stops.slice(0, 10).map((s_) => s_[1]); if (P[0] == null) P[0] = 0; if (P[P.length - 1] == null) P[P.length - 1] = 100;
    for (let i = 1; i < P.length; i++) if (P[i] == null) { let j = i; while (P[j] == null) j++; const lo = P[i - 1], hi = Math.max(lo, P[j]);
      for (let k = i; k < j; k++) P[k] = Math.round(lo + (hi - lo) * (k - i + 1) / (j - i + 1)); }
    g.stops = g.stops.slice(0, 10).map(([c], i) => [c, P[i]]);
    return g;
  }
  // stops go out in position order (a tester 2026-11-23 / open issues #1: a colour added in the middle sat LAST in the CSS, and CSS
  // moves a stop that comes after a bigger position up to that position, so "A 0%, B 100%, C 63%" showed only A → B)
  const gSorted = (stops) => stops.map((s, i) => [s, i]).sort((a, b) => a[0][1] - b[0][1] || a[1] - b[1]).map((x) => x[0]);
  const gradCss = (g) => `${g.type}-gradient(${g.type === "linear" ? g.angle + "deg" : (g.head || "circle at center")}, ${gSorted(g.stops).map(([c, p]) => `${c} ${p}%`).join(", ")})` + (g.rest ? ", " + g.rest : "");
  // quick gradients: the site's own colors first, then a few well-known pairs
  const GPRE = (sw) => [...(sw.length > 1 ? [`${sw[0].hex}, ${sw[1].hex}`] : []), ...(sw.length > 2 ? [`${sw[1].hex}, ${sw[2].hex}`] : []),
    "#4d7bff, #a855f7", "#ff7a59, #ffcd4d", "#0ea5e9, #22d3ee", "#111827, #4b5563", "#f472b6, #fb923c", "#10b981, #84cc16"].slice(0, 8);
  // the gradient's direction drawn on the element (Figma's line): its ends follow the angle, drag either end to turn it
  function gradLine(el, g) {
    const d = E.getDoc(); if (!d) return;
    let o = d.getElementById("gs-ed-grad");
    if (!el || !g || g.type !== "linear" || !el.isConnected) { if (o) o.remove(); return; }
    if (!o) { o = d.createElement("div"); o.id = "gs-ed-grad"; o.style.cssText = "position:fixed;inset:0;pointer-events:none;z-index:2147483646"; d.body.appendChild(o); }
    if (!d._gsGradScroll) { d._gsGradScroll = true; d.addEventListener("scroll", () => { const x = d.getElementById("gs-ed-grad"); if (x && x._el) gradLine(x._el, x._g); }, true); }   // it follows the page
    const r = el.getBoundingClientRect(), a = g.angle * Math.PI / 180, dx = Math.sin(a), dy = -Math.cos(a);
    const L = Math.abs(r.width * dx) + Math.abs(r.height * dy), cx = r.left + r.width / 2, cy = r.top + r.height / 2;
    const p = (t) => [cx + dx * L * (t - .5), cy + dy * L * (t - .5)], [x1, y1] = p(0), [x2, y2] = p(1);
    const sorted = [...g.stops].sort((u, v) => u[1] - v[1]), z = 1 / (E.zoom || 1);
    const dot = (t, c, end) => { const [x, y] = p(t); return `<i ${end ? `data-gs-gk="${end}"` : ""} style="position:absolute;left:${x}px;top:${y}px;width:${end ? 14 : 8}px;height:${end ? 14 : 8}px;margin:${end ? -7 : -4}px 0 0 ${end ? -7 : -4}px;border-radius:50%;background:${c};border:2px solid #fff;box-shadow:0 0 0 1px rgba(0,0,0,.35),0 2px 6px rgba(0,0,0,.3);transform:scale(${z});${end ? "pointer-events:auto;cursor:grab" : ""}"></i>`; };
    o.innerHTML = `<svg style="position:absolute;inset:0;width:100%;height:100%;overflow:visible"><line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="rgba(0,0,0,.35)" stroke-width="${3 * z}"/><line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="#fff" stroke-width="${1.5 * z}"/></svg>` +
      sorted.slice(1, -1).map(([c, q]) => dot(q / 100, c)).join("") + dot(0, sorted[0][0], "start") + dot(1, sorted[sorted.length - 1][0], "end");
    o._el = el; o._g = g;
  }
  // an end of that line was grabbed (shapes.js hands it over before the canvas's own drags see it)
  I.gradGrab = (e) => {
    const d = E.getDoc(), o = d.getElementById("gs-ed-grad"), pop = $("cpop"), k = e.target.getAttribute("data-gs-gk");
    if (!o || !o._el || !pop || !pop._angle) return;
    try { e.target.setPointerCapture(e.pointerId); } catch (x) {}
    const el = o._el, mv = (m) => { const r = el.getBoundingClientRect(), cx = r.left + r.width / 2, cy = r.top + r.height / 2;
      let a = Math.atan2(m.clientX - cx, -(m.clientY - cy)) * 180 / Math.PI + (k === "start" ? 180 : 0); if (m.shiftKey) a = Math.round(a / 15) * 15; pop._angle(a, true); };
    e.target.onpointermove = mv; e.target.onpointerup = () => { e.target.onpointermove = null; pop._put(); };
  };
  I.gradLineOff = () => gradLine(null);
  // the colour box floats beside the right panel, over the canvas (2026-11-10: "open the color or font box floating on
  // the side for easier use"); on a narrow screen it stays under its field as before
  function floatPop(pop) {
    if (!pop) return;
    const rp = $("rpanel");
    if (pop.hidden || !document.body.classList.contains("agent-right") || !rp) { pop.classList.remove("cpop-float"); pop.style.right = ""; return; }
    const r = rp.getBoundingClientRect();
    pop.classList.add("cpop-float"); pop.style.right = Math.round(innerWidth - r.left + 12) + "px";
    const d = window.Editor && Editor.getDoc && Editor.getDoc();
    if (d && !d._cpopOff) { d._cpopOff = true; d.addEventListener("pointerdown", () => { const p2 = $("cpop"); if (p2 && !p2.hidden && p2.classList.contains("cpop-float")) { p2.hidden = true; p2.classList.remove("cpop-fill", "cpop-float"); gradLine(null); } }, true); }
    const h = pop.offsetHeight, top = pop._anchorTop != null ? pop._anchorTop - 40 : r.top + 60;
    pop.style.top = Math.round(Math.max(12, Math.min(top, innerHeight - h - 12))) + "px";
  }
  I.floatPop = floatPop;
  document.addEventListener("pointerdown", (e) => {          // floating: a click on the page or canvas closes it (and the panel shows the change)
    const pop = $("cpop"); if (!pop || pop.hidden || !pop.classList.contains("cpop-float")) return;
    if (pop.contains(e.target) || (e.target.closest && e.target.closest("#insp, .cpk:not(.cpk-inline), [data-cf], .sw-edit"))) return;
    pop.hidden = true; pop.classList.remove("cpop-fill", "cpop-float"); gradLine(null); if (I.el) I.show(I.el);
  }, true);
  // gradient text (feedback 2026-11-10): the gradient is the text's background, clipped to the letters, which turn see-through
  function textClip(on) {
    setProp("-webkit-background-clip", on ? "text" : ""); setProp("background-clip", on ? "text" : "");
    setProp("-webkit-text-fill-color", on ? "transparent" : "");
  }
  const textGrad = () => { const c = cs(); return /gradient\(/.test(c.backgroundImage || "") && /text/.test(c.webkitBackgroundClip || c.backgroundClip || ""); };
  // the colour a gradient shows at p% (a new stop starts with it, so adding one never changes the look; a tester 2026-11-18)
  function gMix(stops, p) {
    const s = [...stops].sort((a, b) => a[1] - b[1]), h = (c) => { const x = String(c).replace("#", ""); const f = x.length <= 4 ? x.split("").map((d) => d + d).join("") : x;
      return [0, 2, 4, 6].map((i) => i < f.length ? parseInt(f.slice(i, i + 2), 16) : 255); };
    let a = s[0], b = s[s.length - 1];
    for (let i = 0; i < s.length - 1; i++) if (p >= s[i][1] && p <= s[i + 1][1]) { a = s[i]; b = s[i + 1]; break; }
    if (p <= s[0][1]) b = a = s[0]; if (p >= s[s.length - 1][1]) a = b = s[s.length - 1];
    const t = b[1] === a[1] ? 0 : (p - a[1]) / (b[1] - a[1]), A = h(a[0]), B = h(b[0]);
    const m = A.map((v, i) => Math.round(v + (B[i] - v) * t)), hex = (n) => n.toString(16).padStart(2, "0");
    return "#" + m.slice(0, 3).map(hex).join("") + (m[3] < 255 ? hex(m[3]) : "");
  }
  // ---------- background pictures: 9-point focus + fine point (B18) and a description (B17), 2026-11-22 ----------
  // Shown only when the workspace lists "focus9" / "bgalt" (wsd.CAPS): with an older workspace the Fill popup and the Image
  // panel are exactly as before. The focus is written as "X% Y%" (whole numbers, the CMS's own format) through setProp, so it
  // is per device like every other value. A fill with several layers (a gradient laid over a photo) only moves the photo's
  // layer (review #10). The description is data-gs-alt on the element; altPlan / bgAlt are the twin of ws/gsalt.py (same
  // table, tests/test_bg_alt.py): a picture-only box is role="img", a box holding text is named and its text stays readable.
  const can = (n) => !!(window.GS && typeof GS.can === "function" && GS.can(n));
  const ALT_INT = /^(a|button|summary|label)$/, ALT_FORM = /^(input|select|textarea|option|optgroup)$/, ALT_SKIP = /^(script|style|template|noscript)$/,
    ALT_LAND = /^(section|header|footer|article|aside|nav|main|figure|li|form|fieldset|dialog|table|ul|ol|dl|details)$/;
  function altPlan(tag, kids, text) {
    tag = String(tag || "").toLowerCase();
    if (ALT_FORM.test(tag)) return [null, false];
    if (ALT_INT.test(tag)) return [null, !kids && !text];
    if (!kids && !text) return ["img", true];
    if (ALT_LAND.test(tag)) return [null, true];
    return ["group", true];
  }
  const altHelper = (c) => ALT_SKIP.test(c.localName) || (c.id || "").startsWith("gs-ed-") || c.hasAttribute("data-gs-ed-clone");
  const altText = (el) => { let t = ""; const walk = (n) => { for (const c of n.childNodes) { if (c.nodeType === 3) t += c.nodeValue; else if (c.nodeType === 1 && !altHelper(c)) walk(c); } }; walk(el); return t.trim(); };
  const attrSig = (el) => ["data-gs-alt", "role", "aria-label"].map((a) => el.getAttribute(a)).join("\u0001");
  function altClear(el) {
    if (!el || !el.hasAttribute("data-gs-alt")) return false;
    el.removeAttribute("data-gs-alt"); if (/^(img|group)$/.test(el.getAttribute("role") || "")) el.removeAttribute("role"); el.removeAttribute("aria-label");
    return true;
  }
  function bgAlt(el, alt) {                       // alt given: the new description ("" = none); then the marks follow the rule
    if (!el || el.nodeType !== 1) return false;
    const was = attrSig(el);
    if (alt !== undefined) { const a = String(alt || "").replace(/\s+/g, " ").trim().slice(0, 300); if (!a) { altClear(el); return attrSig(el) !== was; } el.setAttribute("data-gs-alt", a); }
    if (!el.hasAttribute("data-gs-alt")) return false;
    const a = el.getAttribute("data-gs-alt").trim(); if (!a) { altClear(el); return attrSig(el) !== was; }
    const [role, lab] = altPlan(el.localName, [...el.children].some((c) => !altHelper(c)), !!altText(el));
    const cur = el.getAttribute("role");
    if (!cur || cur === "img" || cur === "group") { if (role) el.setAttribute("role", role); else el.removeAttribute("role"); }
    if (lab) el.setAttribute("aria-label", a); else el.removeAttribute("aria-label");
    return attrSig(el) !== was;
  }
  // a label the design set itself is shown, never overwritten; a role="img" label (CMS, AI) is read as the description
  const altForeign = (el) => !el.hasAttribute("data-gs-alt") && (el.hasAttribute("aria-labelledby") || (el.hasAttribute("aria-label") && el.getAttribute("role") !== "img"));
  const altValue = (el) => el.getAttribute("data-gs-alt") || (el.getAttribute("role") === "img" ? el.getAttribute("aria-label") || "" : "");
  I.altPlan = altPlan; I.bgAlt = bgAlt; I.altClear = altClear;
  const splitTop = (v) => { const out = []; let d = 0, cur = ""; for (const ch of String(v || "")) { if (ch === "(") d++; else if (ch === ")") d--; if (ch === "," && !d) { out.push(cur.trim()); cur = ""; } else cur += ch; } out.push(cur.trim()); return out.filter((x, i, a) => x || a.length > 1); };
  const pctOf = (v) => { v = String(v || "").trim(); const m = /^(-?\d+(?:\.\d+)?)%$/.exec(v); if (m) return Math.round(+m[1]); if (/^0(px)?$/.test(v)) return 0; const k = { left: 0, top: 0, center: 50, right: 100, bottom: 100 }[v]; return k === undefined ? null : k; };
  const picLayer = (c) => { const L = splitTop(c.backgroundImage); return { L, i: L.findIndex((x) => /^url\(/.test(x)), n: L.length }; };
  const picUrl = (layer) => { const m = /^url\(\s*(["']?)(.*?)\1\s*\)$/.exec(layer || ""); return m ? m[2] : ""; };
  // the focus a value shows: {x, y} in %, null = a custom value (px, calc): no cell lit, kept until a pick
  function focusRead(prop, c) {
    if (prop === "object-position") { const t = String(c.objectPosition || "").trim().split(/\s+/); const x = pctOf(t[0] || "50%"), y = pctOf(t[1] || "50%"); return x === null || y === null ? null : { x, y }; }
    const { i } = picLayer(c); if (i < 0) return null;
    const X = splitTop(c.backgroundPositionX), Y = splitTop(c.backgroundPositionY), x = pctOf(X[i % X.length]), y = pctOf(Y[i % Y.length]);
    return x === null || y === null ? null : { x, y };
  }
  function focusVal(prop, c, x, y) {
    const v = `${x}% ${y}%`; if (prop === "object-position") return v;
    const { i, n } = picLayer(c); if (n <= 1 || i < 0) return v;
    const X = splitTop(c.backgroundPositionX), Y = splitTop(c.backgroundPositionY);
    return Array.from({ length: n }, (_, j) => j === i ? v : `${X[j % X.length]} ${Y[j % Y.length]}`).join(", ");
  }
  I.focusRead = focusRead; I.focusVal = focusVal;
  const FK_NAMES = [["Top left", "Top", "Top right"], ["Left", "Center", "Right"], ["Bottom left", "Bottom", "Bottom right"]];
  const focusGrid = (xy) => `<div class="fpk" role="group" aria-label="Focus point">${[0, 50, 100].map((y, r) => [0, 50, 100].map((x, k) => { const on = !!xy && xy.x === x && xy.y === y;
    return `<button type="button" data-fk="${x} ${y}" class="${on ? "on" : ""}" aria-pressed="${on}" title="${FK_NAMES[r][k]}" aria-label="${FK_NAMES[r][k]}"></button>`; }).join("")).join("")}</div>`;
  const focusTxt = (xy) => xy ? `${xy.x}% ${xy.y}%` : "Custom";
  function fkBox(img) {                           // where the picture really is inside its preview (object-fit: contain)
    const r = img.getBoundingClientRect(), nw = img.naturalWidth || r.width || 1, nh = img.naturalHeight || r.height || 1, k = Math.min(r.width / nw, r.height / nh), w = nw * k, h = nh * k;
    return { left: r.left + (r.width - w) / 2, top: r.top + (r.height - h) / 2, width: w, height: h };
  }
  // the grid's cells, the dot on the preview (click / drag, live on the page, ONE save on release = one Undo step), arrow keys
  // on the dot (1%, Shift 10%), double-click = centre
  function wireFocus(root, prop, after) {
    const el = I.el, c0 = cs(), img = root.querySelector("[data-fkimg]"), dot = root.querySelector("[data-fkdot]");
    let cur = focusRead(prop, c0);
    const clamp = (n) => Math.max(0, Math.min(100, Math.round(n)));
    const show = (p) => {
      root.querySelectorAll("[data-fk]").forEach((b) => { const on = !!p && b.dataset.fk === p.x + " " + p.y; b.classList.toggle("on", on); b.setAttribute("aria-pressed", String(on)); });
      const t = root.querySelector("[data-fkv]"); if (t) t.textContent = focusTxt(p);
      if (img && dot) { const q = p || { x: 50, y: 50 }, b = fkBox(img), r = img.getBoundingClientRect();
        dot.style.left = (img.offsetLeft + b.left - r.left + b.width * q.x / 100) + "px"; dot.style.top = (img.offsetTop + b.top - r.top + b.height * q.y / 100) + "px";
        dot.classList.toggle("custom", !p); dot.setAttribute("aria-valuetext", focusTxt(p)); }
    };
    const commit = (p) => { unlive(el, prop); setProp(prop, focusVal(prop, c0, p.x, p.y)); cur = p; show(p); if (after) after(); };
    const live = (p) => { el.style.setProperty(prop, focusVal(prop, c0, p.x, p.y), "important"); (el._gsLive = el._gsLive || new Set()).add(prop); cur = p; show(p); };
    root.querySelectorAll("[data-fk]").forEach((b) => b.onclick = (e) => { e.stopPropagation(); const [x, y] = b.dataset.fk.split(" ").map(Number); commit({ x, y }); });
    const rs_ = root.querySelector("[data-fkreset]");
    if (rs_) rs_.onclick = (e) => { e.stopPropagation(); unlive(el, prop); setProp(prop, ""); if (after) after(true); };
    if (img && dot) {
      const area = img.parentElement, at = (m) => { const b = fkBox(img); return { x: clamp((m.clientX - b.left) / b.width * 100), y: clamp((m.clientY - b.top) / b.height * 100) }; };
      area.onpointerdown = (e) => { if (e.button) return; e.preventDefault(); e.stopPropagation(); try { area.setPointerCapture(e.pointerId); } catch (x) {}
        live(at(e)); area.onpointermove = (m) => live(at(m));
        area.onpointerup = area.onpointercancel = (u) => { area.onpointermove = area.onpointerup = area.onpointercancel = null; commit(at(u)); try { dot.focus({ preventScroll: true }); } catch (x) {} }; };
      area.ondblclick = (e) => { e.stopPropagation(); commit({ x: 50, y: 50 }); };
      dot.onkeydown = (e) => { const d = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key]; if (!d) return;
        e.preventDefault(); e.stopPropagation(); const st = e.shiftKey ? 10 : 1, p = cur || { x: 50, y: 50 }; commit({ x: clamp(p.x + d[0] * st), y: clamp(p.y + d[1] * st) }); };
      if (img.complete && img.naturalWidth) show(cur); else img.addEventListener("load", () => show(cur), { once: true });
    } else show(cur);
  }
  // the picture comes from a CMS image field: each item has its own focus there (a value here would override every item)
  const cmsPic = (el) => !!el.getAttribute("data-gs-field");
  function fillPop(pop, tab) {
    const el = I.el, c = cs(), bi = c.backgroundImage, ownv = own("background-color") || "", k = fillKind(bi);
    const tabs = `<div class="fp-tabs" role="tablist">${(pop._text ? [["solid", "Solid"], ["gradient", "Gradient"]] : [["solid", "Solid"], ["gradient", "Gradient"], ["image", "Image"]]).map(([v, l]) => `<button type="button" role="tab" data-ft="${v}" class="${tab === v ? "on" : ""}" aria-selected="${tab === v}">${l}</button>`).join("")}</div>`;
    let body = ""; pop._g = null;                 // the gradient being edited, only while its tab shows
    if (tab === "solid") {
      const sw = swatches();
      body = `<div class="cpk-host"><input type="color" data-native hidden value="${cssHex(c.backgroundColor)}"></div>${transparent(c.backgroundColor) ? "" : alphaBar("background-color")}${themeHead()}${sw.length ? `<div class="cgrid">${sw.map((x) => `<button data-fsw="var(${x.name})" class="${k === "solid" && ownv.includes(x.name) ? "on" : ""}"><i style="background:${x.hex}"></i><span>${esc(x.label)}</span></button>`).join("")}</div>` : `<p class="fp-none">This site has no theme colors yet. Pick a custom one.</p>`}
        <div class="cfoot"><button data-fsw="transparent">None</button><button data-fsw="">Reset</button></div>`;
    } else if (tab === "gradient") {
      const g = parseGrad(k === "gradient" ? bi : "");
      if (k !== "gradient") { setProp("background-image", gradCss(g)); }                // switching to Gradient shows one at once
      if (pop._text) textClip(true);                                                   // a text: the gradient fills the letters
      g.sel = Math.min(pop._gsel || 0, g.stops.length - 1);
      // the CSS keeps stops in position order, so after a change the picked colour is found again by its colour + position
      if (pop._gselStop && pop._gselEl === el) { const [sc, sp] = pop._gselStop; let j = g.stops.findIndex(([c2, p2]) => p2 === sp && c2 === sc);
        if (j < 0) j = g.stops.reduce((bj, [, p2], i2) => Math.abs(p2 - sp) < Math.abs(g.stops[bj][1] - sp) ? i2 : bj, 0); g.sel = j; pop._gsel = j; }
      // a gradient saved with its stops out of order (before the fix above) is listed in order here; nothing is saved just by
      // opening the picker (review 2026-11-24: that made a device override + an undo step) — the next real change saves it in order
      if (k === "gradient" && g.stops.some((s2, i2) => i2 && s2[1] < g.stops[i2 - 1][1])) { const keep = g.stops[g.sel]; g.stops = gSorted(g.stops); g.sel = g.stops.indexOf(keep); pop._gsel = g.sel; }
      const st = g.stops[g.sel];
      body = `<div class="gx-top"><div class="segs gx-type">${[["linear", "Linear"], ["radial", "Radial"]].map(([v, l]) => `<button type="button" data-gt="${v}" class="${g.type === v ? "on" : ""}">${l}</button>`).join("")}</div>
          ${g.type === "linear" ? `<div class="gx-dial" data-gdial title="Drag to turn the gradient (Shift: 15° steps)"><i style="transform:rotate(${g.angle}deg)"></i></div><label class="nf gx-ang" title="Angle"><input data-ga inputmode="numeric" value="${g.angle}"><i>°</i></label>` : ""}</div>
        <div class="gx-bar" data-gbar title="Click to add a color · drag a stop to move it · drag it off to remove it"><div class="gx-fill"></div>
          ${g.stops.map(([col, p], i) => `<button type="button" class="gx-stop${i === g.sel ? " on" : ""}" data-gs="${i}" data-pct="${p}%" style="left:${p}%;--c:${col}" aria-label="Color ${i + 1} at ${p}%" title="Drag, or ← → to move (Shift: 10%)"></button>`).join("")}</div>
        <div class="gx-ed"><label class="fp-sw" style="background:${st[0]}"><input type="color" data-gc value="${st[0].slice(0, 7)}"></label>
          <label class="nf gx-hex"><span>#</span><input data-ghex maxlength="6" spellcheck="false" value="${st[0].slice(1, 7).toUpperCase()}"${st[0].length > 7 ? ` title="Opacity: ${Math.round(parseInt(st[0].slice(7), 16) / 2.55)}% (see-through)"` : ""}></label>
          ${g.stops.length > 2 ? `<button type="button" class="fp-x" data-gx aria-label="Remove this color">×</button>` : ""}</div>
        <div class="gx-ed2"><label class="nf fp-pos" title="Position along the bar"><b>Position</b><input data-gp inputmode="numeric" value="${st[1]}" aria-label="Position"><i>%</i></label>
          <label class="nf fp-op" title="Opacity of this color (0 = see-through)"><b>Opacity</b><input data-gop inputmode="numeric" value="${gAlpha(st[0])}" aria-label="Opacity"><i>%</i></label></div>
        <div class="gx-pre">${GPRE(swatches()).map((v) => `<button type="button" data-gpre="${esc(v)}" style="background:linear-gradient(135deg, ${v})" aria-label="Use this gradient"></button>`).join("")}</div>
        <div class="cfoot"><button data-gflip title="Swap the ends">Reverse</button><button data-gnone>Remove gradient</button></div>`;
      pop._g = g;
    } else {
      const f9 = can("focus9"), ba = can("bgalt"), hov = bp() === "hover", pl = picLayer(c);
      const has = k === "image" || (f9 && pl.i >= 0), src = has ? (k === "image" ? bi : pl.L[pl.i]) : "";
      const size = c.backgroundSize, fit = /contain/.test(size) ? "contain" : c.backgroundRepeat !== "no-repeat" && !/cover/.test(size) ? "tile" : "cover";
      const fk = f9 && has && !hov && fit !== "tile", fkCms = fk && cmsPic(el), xy = fk ? focusRead("background-position", c) : null;
      const altRow = () => { if (!ba || !has || hov) return "";
        if (altForeign(el)) { const l = el.getAttribute("aria-label") || ""; return `<div class="fp-row fp-altrow"><span class="fp-lb">Alt</span><span class="fp-note" data-ialtro title="${esc(l)}">This layer already has its own label${l ? `: “${esc(l.slice(0, 60))}”` : ""}</span></div>`; }
        const bound = el.getAttribute("data-gs-bg") || el.getAttribute("data-gs-field");
        return `<div class="fp-row fp-altrow"><span class="fp-lb">Alt</span><label class="nf fp-alt"><input data-ialt value="${esc(altValue(el))}" placeholder="Describe the picture · empty if decoration" autocomplete="off" aria-label="Alt text" maxlength="300"></label></div>`
          + (bound ? `<p class="fp-note fp-altcms">Each item's description comes from ${esc(bound)} alt text in the CMS; this one is used when an item has none.</p>` : ""); };
      const focusRow = () => !fk ? "" : fkCms ? `<div class="fp-row"><span class="fp-lb">Focus</span><span class="fp-note" data-fkcms>Focus is set per item in the CMS</span></div>`
        : `<div class="fp-row fp-fkrow"><span class="fp-lb">Focus</span>${focusGrid(xy)}<div class="fp-fkside"><span class="fp-fkv" data-fkv>${focusTxt(xy)}</span><span class="fp-fkhint">Drag the dot on the picture</span>${own("background-position") ? `<button type="button" class="lnk" data-fkreset>Reset</button>` : ""}</div></div>`;
      body = `${has ? (fk && !fkCms ? `<div class="fp-img fp-fk" title="Click or drag to set the focus · double-click to centre"><img data-fkimg src="${esc(picUrl(src))}" alt="" draggable="false"><i class="fp-dot" data-fkdot tabindex="0" role="slider" aria-label="Focus point (arrow keys move it)"></i></div>` : `<div class="fp-img" style="background-image:${esc(src)}"></div>`) : `<div class="fp-img empty"><span>No picture yet</span></div>`}
        <div class="fp-row"><button type="button" class="btn sm light fp-up" data-iup>${has ? "Replace picture" : "Upload picture"}</button>${has ? `<button type="button" class="lnk bad" data-inone>Remove</button>` : ""}</div>
        ${has ? `<div class="fp-row"><span class="fp-lb">Fit</span><div class="segs">${[["cover", "Fill"], ["contain", "Fit"], ["tile", "Tile"]].map(([v, l]) => `<button type="button" data-if="${v}" class="${fit === v ? "on" : ""}">${l}</button>`).join("")}</div></div>
        ${f9 ? focusRow() : `<div class="fp-row"><span class="fp-lb">Focus</span><div class="segs">${[["top", "Top"], ["center", "Center"], ["bottom", "Bottom"]].map(([v, l]) => `<button type="button" data-ip="${v}" class="${(c.backgroundPositionY === "0%" ? "top" : c.backgroundPositionY === "100%" ? "bottom" : "center") === v ? "on" : ""}">${l}</button>`).join("")}</div></div>`}${altRow()}` : ""}`;
    }
    pop.innerHTML = tabs + `<div class="fp-body">${body}</div>`;
    pop.classList.add("cpop-fill");
    const again = (t) => fillPop(pop, t || tab), done = () => { pop.hidden = true; pop.classList.remove("cpop-fill"); gradLine(null); I.show(I.el); };
    pop.querySelectorAll("[data-ft]").forEach((x) => x.onclick = (e) => { e.stopPropagation();
      if (pop._text && x.dataset.ft === "solid") { setProp("background-image", "none"); textClip(false); pop._text = false; pop.hidden = true; I.show(I.el).then(() => { const b = $("insp").querySelector('[data-cf="color"]'); if (b) b.click(); }); return; }
      // the picked tab IS the fill (tester batch5 2026-11-18: Solid / Image kept the old Radial gradient on the page and in the
      // Fill row): Solid takes a gradient or picture away, Image takes a gradient away; the row follows at once
      // (with "focus9" a gradient laid over a photo stays when the Image tab is picked: its photo is edited there)
      const t_ = x.dataset.ft, k_ = fillKind(cs().backgroundImage);
      if ((t_ === "solid" && k_ !== "solid") || (t_ === "image" && k_ === "gradient" && !(can("focus9") && picLayer(cs()).i >= 0))) { unlive(el, "background-image"); setProp("background-image", "none"); syncFillRow(); }
      again(t_); });
    // solid: a colour; a gradient or picture on top goes (else the colour would sit hidden under it)
    const clearImg = () => { if (fillKind(cs().backgroundImage) !== "solid") setProp("background-image", "none"); };
    pop.querySelectorAll("[data-fsw]").forEach((x) => x.onclick = () => { if (x.dataset.fsw === "") setProp("background-image", ""); else clearImg(); setProp("background-color", keepAlpha("background-color", x.dataset.fsw)); done(); });
    const ci = pop.querySelector(".cpk-host input[type=color]");
    if (ci && window.gsColorPicker && gsColorPicker.inline) gsColorPicker.inline(pop.querySelector(".cpk-host"), ci);
    wireAlpha(pop, "background-color", el); wireNewStyle(pop, "background-color", el, () => again("solid"));
    floatPop(pop);
    if (ci) { ci.oninput = () => { el.style.setProperty("background-color", withAlpha(ci.value, winAlpha(pop, "background-color")), "important"); el.style.setProperty("background-image", "none", "important"); (el._gsLive = el._gsLive || new Set()).add("background-color"); el._gsLive.add("background-image"); paintField("background-color"); };
      ci.onchange = () => { const a = winAlpha(pop, "background-color"); unlive(el, "background-color"); unlive(el, "background-image"); clearImg(); setProp("background-color", withAlpha(ci.value, a)); if (pop._alphaPaint) pop._alphaPaint(a);
        // a colour picked when there was none ("None"): its opacity bar and number appear at once, not only after reopening
        paintField("background-color");
        if (pop.querySelector(".cpk-al")) {} else { const h = pop.querySelector(".cpk-host"); if (h) { h.insertAdjacentHTML("afterend", alphaBar("background-color")); wireAlpha(pop, "background-color", el); } }
        pop.querySelectorAll(".cgrid button.on").forEach((x) => x.classList.remove("on")); }; }   // the box stays open: keep adjusting
    // gradient: every change shows at once (on the page, the bar and the line on the element); the popover stays open
    const g = pop._g;
    const paintBar = () => { const f = pop.querySelector(".gx-fill"); if (f) f.style.background = `linear-gradient(90deg, ${[...g.stops].sort((a, b) => a[1] - b[1]).map(([c, p]) => `${c} ${p}%`).join(", ")})`; };
    const syncRow = () => { if (!pop._text) syncFillRow(); };
    const put = (live) => {
      const v = gradCss(g); paintBar(); gradLine(el, g);
      { const si = pop._gsel != null && g.stops[pop._gsel] ? pop._gsel : g.sel, s_ = g.stops[si]; pop._gselStop = s_ ? [s_[0], s_[1]] : null; pop._gselEl = el; }
      if (live) { el.style.setProperty("background-image", v, "important"); (el._gsLive = el._gsLive || new Set()).add("background-image"); }
      else { unlive(el, "background-image"); setProp("background-image", v); }
      syncRow();
    };
    if (g) syncRow();
    pop._put = put;
    if (g) {
      paintBar(); gradLine(el, g);
      const sel = (i) => { pop._gsel = i; again(); };
      pop.querySelectorAll("[data-gt]").forEach((x) => x.onclick = (e) => { e.stopPropagation(); if (g.type !== x.dataset.gt) g.head = null; g.type = x.dataset.gt; put(); again(); });
      const ga = pop.querySelector("[data-ga]"), dialI = pop.querySelector(".gx-dial i");
      const setAngle = (a, live) => { g.angle = ((Math.round(a) % 360) + 360) % 360; if (ga) ga.value = g.angle; if (dialI) dialI.style.transform = `rotate(${g.angle}deg)`; put(live); };
      pop._angle = setAngle;
      if (ga) { ga.onchange = () => setAngle(+ga.value || 0); ga.onkeydown = (e) => { if (e.key === "Enter") ga.blur(); if (e.key === "ArrowUp" || e.key === "ArrowDown") { e.preventDefault(); setAngle(g.angle + (e.key === "ArrowUp" ? 1 : -1) * (e.shiftKey ? 15 : 1)); } }; }
      const dial = pop.querySelector("[data-gdial]");
      if (dial) dial.onpointerdown = (e) => { e.preventDefault(); try { dial.setPointerCapture(e.pointerId); } catch (x) {}
        const at = (m) => { const r = dial.getBoundingClientRect(); let a = Math.atan2(m.clientX - (r.left + r.width / 2), -(m.clientY - (r.top + r.height / 2))) * 180 / Math.PI; if (m.shiftKey) a = Math.round(a / 15) * 15; setAngle(a, true); };
        at(e); dial.onpointermove = at; dial.onpointerup = () => { dial.onpointermove = null; put(); }; };
      // the bar: drag a stop along it (down and off to remove it), click an empty spot to add a color there
      const bar = pop.querySelector("[data-gbar]");
      pop.querySelectorAll("[data-gs]").forEach((h) => h.onpointerdown = (e) => {
        e.preventDefault(); e.stopPropagation(); const i = +h.dataset.gs; try { h.setPointerCapture(e.pointerId); } catch (x) {}
        if (i !== g.sel) { g.sel = i; pop._gsel = i; pop.querySelectorAll("[data-gs]").forEach((x) => x.classList.toggle("on", x === h)); }
        let moved = false, off = false;
        h.onpointermove = (m) => { const r = bar.getBoundingClientRect(); moved = true;
          off = g.stops.length > 2 && Math.abs(m.clientY - (r.top + r.height / 2)) > 46; h.classList.toggle("gone", off);
          g.stops[i][1] = Math.round(Math.max(0, Math.min(1, (m.clientX - r.left) / r.width)) * 100); h.style.left = g.stops[i][1] + "%";
          h.dataset.pct = g.stops[i][1] + "%"; h.classList.add("drag"); const gp_ = pop.querySelector("[data-gp]"); if (gp_ && i === g.sel) gp_.value = g.stops[i][1]; put(true); };
        h.onpointerup = () => { h.onpointermove = null; h.classList.remove("drag"); if (off) { g.stops.splice(i, 1); pop._gsel = 0; } put(); again(); };
      });
      bar.onpointerdown = (e) => { if (e.target.closest("[data-gs]")) return; const r = bar.getBoundingClientRect(), p = Math.round(Math.max(0, Math.min(1, (e.clientX - r.left) / r.width)) * 100);
        if (g.stops.length >= 10) return; g.stops.push([gMix(g.stops, p), p]); pop._gsel = g.stops.length - 1; put(); again(); };
      // arrow keys move the picked stop (1%, Shift 10%); the field and the bubble follow in the same frame
      pop.querySelectorAll("[data-gs]").forEach((h) => h.onkeydown = (e) => { if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return; e.preventDefault(); e.stopPropagation();
        const i = +h.dataset.gs, st_ = g.stops[i]; st_[1] = Math.max(0, Math.min(100, st_[1] + (e.key === "ArrowRight" ? 1 : -1) * (e.shiftKey ? 10 : 1)));
        h.style.left = st_[1] + "%"; h.dataset.pct = st_[1] + "%"; h.classList.add("drag"); clearTimeout(h._t); h._t = setTimeout(() => h.classList.remove("drag"), 700);
        if (i === g.sel) { const gp_ = pop.querySelector("[data-gp]"); if (gp_) gp_.value = st_[1]; } put(); });
      // the picked color: wheel, hex, position, remove
      const cur = g.stops[g.sel], gc = pop.querySelector("[data-gc]"), gh = pop.querySelector("[data-ghex]"), gp = pop.querySelector("[data-gp]");
      gc.oninput = () => { cur[0] = gWithAlpha(gc.value, gAlpha(cur[0])); gc.parentElement.style.background = gc.value; gh.value = gc.value.slice(1).toUpperCase(); const hd = pop.querySelector(`[data-gs="${g.sel}"]`); if (hd) hd.style.setProperty("--c", gc.value); put(true); };
      gc.onchange = () => { cur[0] = gWithAlpha(gc.value, gAlpha(cur[0])); put(); };
      gh.onchange = () => { const v = gh.value.trim().replace(/^#/, ""); if (/^([0-9a-f]{3}|[0-9a-f]{6})$/i.test(v)) { cur[0] = gWithAlpha(cssHex("#" + v), gAlpha(cur[0])); put(); again(); } else gh.value = cur[0].slice(1, 7).toUpperCase(); };
      gh.onkeydown = (e) => { if (e.key === "Enter") gh.blur(); };
      gp.onchange = () => { cur[1] = Math.max(0, Math.min(100, Math.round(+gp.value || 0))); put(); again(); };
      gp.onkeydown = (e) => { if (e.key === "Enter") gp.blur(); if (e.key === "ArrowUp" || e.key === "ArrowDown") { e.preventDefault(); cur[1] = Math.max(0, Math.min(100, cur[1] + (e.key === "ArrowUp" ? 1 : -1) * (e.shiftKey ? 10 : 1))); gp.value = cur[1];
        const hd = pop.querySelector(`[data-gs="${g.sel}"]`); if (hd) { hd.style.left = cur[1] + "%"; hd.dataset.pct = cur[1] + "%"; } put(); } };
      const gop = pop.querySelector("[data-gop]");
      if (gop) { const setOp = (n) => { cur[0] = gWithAlpha(cur[0], n); gop.value = gAlpha(cur[0]); const hd = pop.querySelector(`[data-gs="${g.sel}"]`); if (hd) hd.style.setProperty("--c", cur[0]); put(); };
        gop.onchange = () => setOp(+gop.value || 0);
        gop.onkeydown = (e) => { if (e.key === "Enter") gop.blur(); if (e.key === "ArrowUp" || e.key === "ArrowDown") { e.preventDefault(); setOp(gAlpha(cur[0]) + (e.key === "ArrowUp" ? 1 : -1) * (e.shiftKey ? 10 : 1)); } }; }
      const gx = pop.querySelector("[data-gx]"); if (gx) gx.onclick = (e) => { e.stopPropagation(); g.stops.splice(g.sel, 1); pop._gsel = 0; put(); again(); };
      // right-click a stop → Remove, only that stop (tester batch5 2026-11-18); a gradient keeps at least two colours
      pop.querySelectorAll("[data-gs]").forEach((h) => h.oncontextmenu = (e) => { e.preventDefault(); e.stopPropagation(); pop.querySelectorAll(".gx-ctx").forEach((x) => x.remove());
        const i = +h.dataset.gs, m = document.createElement("div"); m.className = "gx-ctx"; m.setAttribute("role", "menu");
        m.innerHTML = g.stops.length > 2 ? `<button type="button" role="menuitem" data-gsrm="${i}">Remove</button>` : `<span class="gx-ctx-n">A gradient needs two colours</span>`;
        const pr = pop.getBoundingClientRect(); m.style.left = (e.clientX - pr.left) + "px"; m.style.top = (e.clientY - pr.top + 4) + "px"; pop.appendChild(m);
        const off = (ev) => { if (!m.contains(ev.target)) { m.remove(); document.removeEventListener("pointerdown", off, true); } }; setTimeout(() => document.addEventListener("pointerdown", off, true), 0);
        const rmb = m.querySelector("[data-gsrm]"); if (rmb) rmb.onclick = (ev) => { ev.stopPropagation(); document.removeEventListener("pointerdown", off, true); g.stops.splice(i, 1); pop._gsel = 0; put(); again(); }; });
      pop.querySelectorAll("[data-gpre]").forEach((x) => x.onclick = (e) => { e.stopPropagation(); const cols = x.dataset.gpre.split(/,\s*/);
        g.stops = cols.map((c2, i) => [cssHex(c2), Math.round(i / (cols.length - 1) * 100)]); pop._gsel = 0; put(); again(); });
      pop.querySelector("[data-gflip]").onclick = (e) => { e.stopPropagation(); g.stops = g.stops.reverse().map(([col, p]) => [col, 100 - p]); put(); again(); };
      // only the gradient being edited goes; the background's other layers stay (QA 2026-11-16)
      pop.querySelector("[data-gnone]").onclick = () => { setProp("background-image", g.rest ? g.rest : "none"); if (pop._text) { textClip(false); pop._text = false; } done(); };
    } else gradLine(null);
    // image: upload (or replace), fit and focus
    const up = pop.querySelector("[data-iup]");
    if (up) up.onclick = async (e) => { e.stopPropagation(); up.disabled = true; up.innerHTML = `<span class="spin"></span> Uploading…`;
      const path = await E.uploadAsset(); up.disabled = false; if (!path) return again();
      setProp("background-image", `url("${path}")`); if (!own("background-size")) { setProp("background-size", "cover"); setProp("background-position", "center"); setProp("background-repeat", "no-repeat"); }
      syncFillRow(); setTimeout(() => again("image"), 150); };
    const rm = pop.querySelector("[data-inone]"); if (rm) rm.onclick = () => { setProp("background-image", "none"); done(); };
    pop.querySelectorAll("[data-if]").forEach((x) => x.onclick = (e) => { e.stopPropagation(); const v = x.dataset.if;
      setProp("background-size", v === "tile" ? "auto" : v); setProp("background-repeat", v === "tile" ? "repeat" : "no-repeat"); again(); });
    pop.querySelectorAll("[data-ip]").forEach((x) => x.onclick = (e) => { e.stopPropagation(); setProp("background-position", "center " + x.dataset.ip); again(); });
    if (pop.querySelector(".fp-fkrow")) wireFocus(pop, "background-position", (redraw) => { if (redraw || !!own("background-position") !== !!pop.querySelector("[data-fkreset]")) again(); });
    const ia = pop.querySelector("[data-ialt]");
    if (ia) { ia.onkeydown = (e) => { e.stopPropagation(); if (e.key === "Enter") ia.blur(); };
      ia.onchange = () => { if (bgAlt(el, ia.value)) E.markDirty(); ia.value = altValue(el); }; }
  }
  function setPosition(v) {
    if (fanEach(() => setPosition(v))) return;
    const el = I.el, d = E.getDoc(); if (!el || !d) return;
    const r = el.getBoundingClientRect(), par = el.parentElement;       // measured before anything moves, so nothing jumps
    if (v === "absolute" && par && par !== d.body && d.defaultView.getComputedStyle(par).position === "static") {
      // its parent holds it (as in Framer): the parent becomes Relative. A group (takes no room) becomes a real stack first,
      // as before; a box that already holds other pinned items measured from a box further up stays as it is (they'd jump)
      if (par.hasAttribute("data-gs-group")) { I.el = par; setProp("position", "relative"); I.el = el; } else I.holdPinned(par);
    }
    const pinned = !own("top") && !own("bottom") && !own("left") && !own("right");
    const was = d.defaultView.getComputedStyle(el).position;
    setProp("position", v === "static" ? "" : v);
    if (/absolute|fixed/.test(was) && !/absolute|fixed/.test(v) && bp() === "desktop" && window.Devices && Devices.small) {
      (Devices.small() || []).forEach((x) => { const e = (I.edits[eid(false)] || {})[x.id] || {};
        if (e.position) return;                                       // a size with its own position keeps its own sides
        const clr = {}; ["top", "right", "bottom", "left", "inset"].forEach((k) => { if (e[k] !== undefined) clr[k] = ""; }); if (Object.keys(clr).length) I.setFor(el, clr, x.id); });
    }
    // measured from the box that really holds it now (its parent, or a box further up)
    const cbx = v === "absolute" ? (el.offsetParent && el.offsetParent !== d.body ? el.offsetParent : null) : null;
    const pr = cbx ? (() => { const q = cbx.getBoundingClientRect(), qc = d.defaultView.getComputedStyle(cbx); return { top: q.top + (parseFloat(qc.borderTopWidth) || 0), left: q.left + (parseFloat(qc.borderLeftWidth) || 0) }; })()
      : v === "absolute" ? { top: -d.defaultView.scrollY, left: -d.defaultView.scrollX } : { top: 0, left: 0 };
    if (v === "static") { ["top", "right", "bottom", "left", "inset", "z-index"].forEach((k) => setProp(k, "")); return; }
    // back in the row from Absolute / Fixed (2026-11-19: Gap 743 "When I try to set this to 0, it doesn't work"): the
    // old place on the page (left 50.58%, inset 0) would only slide it over, so it starts where the row puts it
    if (v === "relative" && /absolute|fixed/.test(was)) { ["top", "right", "bottom", "left", "inset"].forEach((k) => setProp(k, "")); return; }
    if (v === "sticky" && !own("top") && !own("bottom")) setProp("top", "0px");          // sticky needs an edge to stick to
    if ((v === "absolute" || v === "fixed") && pinned) {                                  // pinned where it already is on screen
      setProp("top", Math.round(r.top - pr.top) + "px"); setProp("left", Math.round(r.left - pr.left) + "px");
      if (!own("width")) setProp("width", Math.round(r.width) + "px");
      // leaving the flow can move the box it sits in (its parent shrinks or re-centres): measure again and correct once
      const r2 = el.getBoundingClientRect(), dy = Math.round(r.top - r2.top), dx = Math.round(r.left - r2.left);
      if (dy) setProp("top", (parseFloat(own("top")) + dy) + "px");
      if (dx) setProp("left", (parseFloat(own("left")) + dx) + "px");
    }
  }
  // Stack ↔ Grid. A box that wasn't one gets --gs-auto (which one it became), so Hide/Show and reset restore it
  function gridToStack() {
    const el = I.el, d = E.getDoc(), w = d.defaultView, fr = document.getElementById("site");
    const devs = bp() === "desktop" ? [["desktop", 0], ...((window.Devices && Devices.small()) || []).map((x) => [x.id, Devices.view(x.id)])] : [[bp(), 0]];
    const at = (px, fn) => { if (!px || !fr) return fn(); const old = fr.style.width, sy = w.scrollY; fr.style.width = px + "px"; void fr.offsetWidth; void d.body.offsetWidth;
      try { return fn(); } finally { fr.style.width = old; void fr.offsetWidth; if (w.scrollY !== sy) w.scrollTo(0, sy); } };
    const kidsOf = () => [...el.children].filter((k) => { const c = w.getComputedStyle(k); return c.display !== "none" && !/absolute|fixed/.test(c.position) && !/^(SCRIPT|STYLE|TEMPLATE)$/.test(k.tagName); });
    const plan = devs.map(([dev, px]) => at(px, () => {
      const ks = kidsOf(), rs = ks.map((k) => k.getBoundingClientRect()), c = w.getComputedStyle(el);
      const line = (r) => r.top < rs[0].bottom - 2 && r.bottom > rs[0].top + 2, n = rs.filter(line).length;
      const row = ks.length > 1 && n === ks.length;
      // cards in rows (a 3-column grid of 6): a row that wraps, each item the share of the line it had (else they'd pile up)
      const wrap = ks.length > 1 && n > 1 && n < ks.length, cg = parseFloat(c.columnGap) || 0, rg = parseFloat(c.rowGap) || 0;
      const line1 = rs.slice(0, n).reduce((t, r) => t + r.width, 0) || 1;
      return { dev, row: row || wrap, wrap, n, ks, ws: rs.map((r) => Math.max(1, Math.round(r.width))), share: rs.map((r) => r.width / line1),
        gap: parseFloat(row || wrap ? c.columnGap : c.rowGap) || 0, cg, rg, align: c.alignItems };
    }));
    const base = plan[0];
    plan.forEach((P, i) => {
      const bucket = P.dev === "desktop" ? true : P.dev, same = i > 0 && P.row === base.row && P.wrap === base.wrap && P.n === base.n;
      const box = { display: "flex", "--gs-auto": "flex", "grid-template-columns": "", "flex-direction": P.row ? "row" : "column", "flex-wrap": P.wrap ? "wrap" : "",
        gap: P.wrap ? "" : P.gap + "px", "row-gap": P.wrap ? P.rg + "px" : "", "column-gap": P.wrap ? P.cg + "px" : "",
        "align-items": P.row ? (/^(normal|stretch)$/.test(P.align) ? "stretch" : P.align) : "stretch" };
      if (i === 0 || !same) I.setFor(el, box, bucket); else if (P.gap !== base.gap) I.setFor(el, { gap: P.gap + "px" }, bucket);
      P.ks.forEach((k, j) => {
        // (a column on a phone under a row on desktop: its own "0 1 auto", or the row's flex-basis 0 would squash each item flat)
        const kid = P.wrap ? { flex: `0 0 calc((100% - ${(P.n - 1) * P.cg}px) * ${(P.share[j] || 1 / P.n).toFixed(5)})`, "min-width": "0", "grid-column": "", "grid-row": "" }
          : P.row ? { flex: `${P.ws[j]} 1 0%`, "min-width": "0", "grid-column": "", "grid-row": "" }
          : { flex: i > 0 && base.row ? "0 1 auto" : "", "min-width": "", "grid-column": "", "grid-row": "", "align-self": "stretch" };
        if (i === 0 || !same || P.row) I.setFor(k, kid, bucket);
      });
    });
    liveStyle(); persist();
  }
  function setType(v) {
    if (fanEach(() => setType(v))) return;
    const id = idOf(I.el), b = bp(), kids = I.el.children.length;
    if (v === "grid") {
      if (!cs().display.includes("grid")) { if (!/flex/.test(cs().display)) foldMargins(false); setProp("display", "grid"); setProp("--gs-auto", "grid"); }
      if (!own("grid-template-columns")) setProp("grid-template-columns", `repeat(${Math.max(1, Math.min(3, kids))}, minmax(0, 1fr))`);
      return;
    }
    // Grid → Stack keeps what the grid showed (2026-11-12: "When I changed the layout from Grid to Stack, the illustration
    // loose it's width and hid the illustration"): a plain column kept the grid's "center", so each item shrank to its content
    // and an illustration made of floating pieces (no width of its own) shrank to nothing. Measured on every device first:
    // items side by side become a row that keeps their share of the width, items one under another a full-width column.
    if (cs().display.includes("grid")) return gridToStack();
    const e = (I.edits[id] || {})[b] || {};
    if (e.display === "grid") { delete e.display; delete e["--gs-auto"]; delete e["grid-template-columns"]; liveStyle(); persist(); }
    if (!cs().display.includes("flex")) { const keepInl = /grid/.test(cs().display) ? () => {} : inlineKeep(); if (!/grid/.test(cs().display) && !own("--gs-fold")) foldMargins(true); setProp("display", "flex"); keepInl(); setProp("--gs-auto", "flex"); if (!own("flex-direction")) setProp("flex-direction", "column"); }
  }

  // ---------- the page's own settings (shown when nothing is picked) ----------
  function pagePanel(box, el) {
    if (I.state === "hover") I.state = "regular";
    const c = cs(), dev = bp(), pg = E.page === "index.html" ? "Home" : E.page.replace(/\.html$/, "").split("/").pop().replace(/[-_]+/g, " ").replace(/^./, (x) => x.toUpperCase());
    // 2026-11-14: "make this panel looking great. Too many text here. Also, remove the font and size option": just the
    // page's two colours and one way to the site-wide Styles (no hints: 2026-11-14 "We don't need these hints")
    box.innerHTML = `<div class="ph"><div><b>Page · ${esc(pg)}</b>${dev === "desktop" ? "" : `<span>${devNote(dev)}</span>`}</div></div>
      <section class="pg pgpage">${head("Colours", [])}
        ${row("Fill", colorField("background-color", c.backgroundColor), "", ["background-color", "background-image"])}
        ${row("Text", colorField("color", c.color), "", ["color"])}
        <button type="button" class="pg-sty" data-pgstyles title="Colours and fonts for every page"><span>Site styles</span><i>Every page</i>${IC.chev}</button>
      </section>
      <div class="cpop" id="cpop" hidden></div>`;
    wire(box);
    const st = box.querySelector("[data-pgstyles]"); if (st) st.onclick = () => { const t = document.getElementById("tTheme"); if (t) t.click(); };
  }
  // ---------- the panel ----------
  I.show = async (el) => {
    gradLine(null);                                // the gradient line belongs to an open Fill popover only
    closeLinkMenu();
    if (el !== I.el && !(el && hovTarget(el))) I.state = "regular";        // Hover stays from one button (or a part of one) to another
    I.el = el; FontPick.close();
    if (!el) { const d0 = E.getDoc(); if (d0) d0.querySelectorAll("[data-gs-ed-hp]").forEach((x) => x.removeAttribute("data-gs-ed-hp")); }
    if (!el && window.PopupUI) PopupUI.showOnly(null);              // nothing picked: no popup stays open on the canvas
    const box = $("insp"); if (!box) return;
    // nothing picked: the page itself (2026-11-12: "We need option to set/change background color of the full body and
    // any other option that can be used on a page body") — its background, text colour, font and text size, this page only
    { const d0 = E.getDoc(); if (!el && d0 && d0.body && E.mode === "edit" && !E.live) { el = d0.body; I.el = el; } }
    if (!el) { box.innerHTML = `<div class="pempty">${ICON('<path d="M5.10772 14.3857L5.58594 7.91256C5.61875 7.46854 5.64642 7.05187 5.67232 6.66186C5.85017 3.98379 5.94481 2.55876 7.04807 2.10979C8.15132 1.66082 9.2022 2.61969 11.1771 4.42168C11.4647 4.68413 11.772 4.96446 12.1018 5.26093L16.9102 9.58273C18.2626 10.7983 18.9389 11.4062 18.9934 11.9885C19.0309 12.3882 18.9067 12.7862 18.6489 13.0924C18.2733 13.5385 17.3734 13.6473 15.5737 13.8647C14.8156 13.9563 14.4365 14.0021 14.2073 14.2038C14.0479 14.344 13.9376 14.5321 13.8925 14.7404C13.8277 15.0399 13.9707 15.3964 14.2567 16.1095L15.7394 19.8058C15.9107 20.2328 15.9963 20.4464 15.995 20.6429C15.9932 20.9078 15.8865 21.1609 15.6986 21.3462C15.5591 21.4837 15.3471 21.57 14.9232 21.7425C14.4993 21.915 14.2873 22.0013 14.0921 22C13.8292 21.9982 13.5778 21.8907 13.3939 21.7015C13.2574 21.561 13.1717 21.3475 13.0004 20.9204L11.5177 17.2241C11.2317 16.5111 11.0887 16.1545 10.8355 15.9844C10.6595 15.8662 10.4503 15.8081 10.239 15.8187C9.935 15.834 9.63074 16.0663 9.02224 16.5308C7.57763 17.6337 6.85532 18.1851 6.27746 18.1269C5.88085 18.0871 5.51701 17.8877 5.26831 17.574C4.90595 17.1169 4.9732 16.2065 5.10772 14.3857Z" stroke="currentColor" stroke-linejoin="round" stroke-width="1.5"/>', 22)}<p>Click a section to pick it, then click again to go inside it.</p><p class="dim small">Double-click text to type · Esc goes up a level · ⌘/Ctrl-click picks the exact thing</p></div>`; return; }
    await load();
    if (I.el !== el) return;                       // another pick (or none) came while loading: that call draws the panel
    if (window.GSMotionPanel) { if (el.tagName === "BODY") GSMotionPanel.follow(el, null); else if (bp() === "hover") GSMotionPanel.close(); }   // the Motion panel follows: the page, or closes in Hover
    if (el.tagName === "BODY") return pagePanel(box, el);
    hovPreview();                                  // in Hover the element shows its hover look, so every field reads it
    // a box with blocks stacked inside it gets the Layout controls too, read as a stack with no gap
    const c0 = cs(), plain = plainStack(el, c0);
    const asStack = { flexDirection: "column", rowGap: "0px", columnGap: "0px", justifyContent: "flex-start", alignItems: "stretch", flexWrap: "nowrap" };
    const c = plain ? new Proxy(c0, { get: (t, k) => k in asStack ? asStack[k] : t[k] }) : c0;
    const flex = plain || /flex|grid/.test(c.display), grid = c.display.includes("grid"), name = E.nameOf(el), dev = bp();
    const fam = own("font-family") || "", famName = fam ? (fam.startsWith("var(") ? (themeFonts().find((f) => f.value === fam) || {}).family || "Theme font" : fam.split(",")[0].replace(/"/g, "")) : "As designed";
    const lh = c.lineHeight === "normal" ? "1.2" : Math.round(parseFloat(c.lineHeight) / parseFloat(c.fontSize) * 100) / 100;
    const text = isText(el), tag = el.tagName, wrap = c.flexWrap === "wrap";
    const sizeVal = (p) => { const v = ownUp(p)[0]; return v != null && v !== "" ? shown(v, p) : ""; };
    const many = window.Multi && Multi.count() > 1 && Multi.has(el) ? Multi.count() : 0;     // several picked: the same panel, for all of them
    box.innerHTML = `<div class="ph"${many ? " hidden" : ""}><div><b>${many ? many + " selected" : esc(name)}</b><span>${many ? "Changes go to all " + many + (dev === "desktop" ? ", on all devices" : dev === "hover" ? ", hover look" : "") : dev === "hover" ? "Changes apply to the hover look" : dev === "desktop" ? "Changes apply to all devices" : devNote(dev)}</span></div>
        ${many ? "" : `<button class="ibtn" id="pParent" title="Select parent">${IC.up}</button><button class="ibtn" id="pReset" title="Reset this element">${IC.reset}</button>`}</div>${many ? "" : devChips()}
      ${hovTarget(el) ? `<div class="pstate" role="tablist" aria-label="Which look you are editing"><button role="tab" data-pst="regular" class="${dev === "hover" ? "" : "on"}" aria-selected="${dev !== "hover"}">Regular</button><button role="tab" data-pst="hover" class="${dev === "hover" ? "on" : ""}" aria-selected="${dev === "hover"}">Hover</button></div>${dev === "hover" ? hovExtras(el) : ""}` : ""}
      ${window.CompSync && dev !== "hover" && !many ? CompSync.card(el) : ""}
      ${window.BlockUI && dev !== "hover" ? BlockUI.panel(el) : ""}
      ${window.FormUI && dev !== "hover" ? FormUI.panel(el) : ""}
      ${window.TickerUI && dev !== "hover" ? TickerUI.panel(el) : ""}
      ${window.SliderUI && dev !== "hover" ? SliderUI.panel(el) : ""}
      ${window.FaqUI && dev !== "hover" ? FaqUI.panel(el) : ""}
      ${window.VideoUI && dev !== "hover" ? VideoUI.panel(el) : ""}
      ${window.EmbedUI && dev !== "hover" ? EmbedUI.panel(el) : ""}
      ${window.BookingUI && dev !== "hover" ? BookingUI.panel(el) : ""}
      ${window.PopupUI && dev !== "hover" ? PopupUI.panel(el) : ""}
      ${dev === "hover" ? "" : cmsPanel(el) + cmsListPanel(el)}
      ${"" /* Size first, above everything (2026-10-24) */}
      ${"" /* Min / Max width / height: a "+" adds them one by one, only the ones in use show (2026-11-10: "like Figma or Framer") */}
      <section class="pg"><h4><span>Size</span><button type="button" class="pg-plus" data-mmadd title="Add min or max size" aria-label="Add min or max size">${IC_PLUS}</button></h4>
        ${(() => { const modes = (ax) => { const m = sizeMode(el, ax), o = [["fixed", "Fixed"], ["hug", "Hug"], ["fill", "Fill"]].filter(([v]) => v !== "hug" || !emptyBox(el) || m === "hug");
            if (ax === "h") o.push(["viewport", "Viewport"]);                // the screen's height (100vh), feedback 2026-11-10
          return `<div class="sz-m" title="Fixed: an exact size. Hug: as big as what's inside. Fill: takes the space it's in. Viewport: as tall as the screen.">${select("__size:" + ax, o, m)}</div>`; };
          const shownW = (v, p) => /content$|^auto$/.test(String(v)) ? "" : shown(v, p);
          // the ratio lock (2026-11-12: "I need option to lock width and height ratio while changing one so that it stays
          // consistent"): a chain between Width and Height, like Figma; locked, the height follows the width (CSS aspect-ratio)
          const lk = ratioLocked(), lkOn = dev !== "hover" && !many && !/^inline$|^contents$/.test(c.display) && !(text && /^inline/.test(c.display));
          return `<div class="sz-wh${lkOn ? " has-lk" : ""}">` + row("Width", field("width", shownW(ownUp("width")[0] || "", "width"), { ph: String(Math.round(el.getBoundingClientRect().width) || ""), min: 0, cur: Math.round(el.getBoundingClientRect().width) || px(c.width) || "" }) + modes("w"), "width", ["width", "flex-grow", "flex-basis"])
            + row("Height", field("height", shownW(ownUp("height")[0] || "", "height"), { ph: String(Math.round(el.getBoundingClientRect().height) || ""), min: 0, cur: Math.round(el.getBoundingClientRect().height) || px(c.height) || "" }) + modes("h"), "height", ["height"])
            + (!lkOn ? "</div>" : "") + (!lkOn ? "" : `<i class="sz-brk${lk ? " on" : ""}" aria-hidden="true"></i><button type="button" class="sz-lock${lk ? " on" : ""}" data-szlock aria-pressed="${lk}" title="${lk ? "Ratio locked: width and height change together. Click to unlock." : "Lock the width / height ratio"}" aria-label="${lk ? "Unlock ratio" : "Lock ratio"}">${lk ? IC_LINK : IC_UNLINK}</button></div>`)
            + MM.filter(([p]) => mmOn(p, c)).map(([p, lab]) => `<div class="pr pr-x"><span class="pl"><span>${lab}</span></span><div class="pc">${field(p, mmVal(p, c), { ph: "–", min: 0, title: lab })}<button class="pg-x" data-mmrm="${p}" title="Remove" aria-label="Remove ${lab}">${IC_X}</button></div></div>`).join("") + (() => { const fn = fillNote(el); return fn || sideNote(el); })(); })()}</section>
      ${dev === "hover" ? "" : positionPanel(c)}
      ${dev === "hover" ? "" : `${statesPanel(el)}${textPanel(el)}${el.tagName === "IMG" ? imagePanel(el, c) : ""}${iconOf(el) ? iconPanel(iconOf(el), c) : ""}
      ${linkable(el) ? linkPanel(el) : ""}
      ${flex ? layoutPanel(c, grid, el) : ""}`}
      <section class="pg">${head("Spacing", SPACING)}${boxModel(c)}
        ${`<div class="mg-blk"><span class="mg-cap"><span>Margin <em class="mg-sub">outside</em></span>${cpb("Margin", ["margin"])}<span class="mg-acts">${rs(["margin-top", "margin-right", "margin-bottom", "margin-left", "margin"])}<button class="lk mg-ctr" data-center title="Centre horizontally (auto margins)">${ICON('<path d="M12 19L12 22" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="1.5"/><path d="M12 10L12 14" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="1.5"/><path d="M12 2L12 5" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="1.5"/><path d="M8.00036 7.5C8.00036 6.65611 7.91699 5.68211 8.75036 5.20096C9.09844 5 9.56575 5 10.5004 5H13.5004C14.435 5 14.9023 5 15.2504 5.20096C16.0837 5.68211 16.0004 6.65611 16.0004 7.5C16.0004 8.34389 16.0837 9.31789 15.2504 9.79904C14.9023 10 14.435 10 13.5004 10H10.5004C9.56575 10 9.09844 10 8.75036 9.79904C7.91699 9.31789 8.00036 8.34389 8.00036 7.5Z" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="1.5"/><path d="M4.00036 16.5C4.00036 15.6561 3.91699 14.6821 4.75036 14.201C5.09844 14 5.56575 14 6.50036 14H17.5004C18.435 14 18.9023 14 19.2504 14.201C20.0837 14.6821 20.0004 15.6561 20.0004 16.5C20.0004 17.3439 20.0837 18.3179 19.2504 18.799C18.9023 19 18.435 19 17.5004 19H6.50036C5.56575 19 5.09844 19 4.75036 18.799C3.91699 18.3179 4.00036 17.3439 4.00036 16.5Z" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="1.5"/>')}</button></span></span>${(() => { const m = ["top", "right", "bottom", "left"].map((sd) => { const o = own("margin-" + sd); return o != null && o !== "" ? String(shown(o)) : String(px(c["margin" + sd[0].toUpperCase() + sd.slice(1)])); });
          // Margin like Padding (tester batch4 2026-11-18): "All sides" first, a toggle shows Top / Right / Bottom / Left
          const same = m.every((v) => v === m[0]); I._mgOpen = I.mgOpenEl === I.el ? !!I.mgOpenVal : !same;
          return `<div class="bm-quick mg-quick">${field("margin", same ? m[0] : "", { pre: "All sides", ph: !same && m[0] === m[2] && m[1] === m[3] ? `Mixed (${m[0]} · ${m[1]})` : "Mixed", title: !same && m[0] === m[2] && m[1] === m[3] ? `Top and bottom ${m[0]} · left and right ${m[1]} (outside space; auto centres)` : "Margin on every side (outside space; auto centres)", empty: "0" })}<button class="lk pd-tg mg-tg${I._mgOpen ? " on" : ""}" data-mgtg aria-pressed="${I._mgOpen}" title="${I._mgOpen ? "Hide each side" : same ? "Set each side" : "The sides differ: show each side"}">${ICON('<path d="M4 8V5a1 1 0 0 1 1-1h3M16 4h3a1 1 0 0 1 1 1v3M20 16v3a1 1 0 0 1-1 1h-3M8 20H5a1 1 0 0 1-1-1v-3" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/>')}</button></div>`; })()}<div class="quad mg"${I._mgOpen ? "" : " hidden"}>${["top", "right", "bottom", "left"].map((sd) => { const o = own("margin-" + sd), cc = c["margin" + sd[0].toUpperCase() + sd.slice(1)];
            return field("margin-" + sd, o != null && o !== "" ? shown(o, "margin-" + sd) : px(cc), { pre: sd[0].toUpperCase(), ph: "0", empty: "0", unit: "", title: "Margin " + sd + " (outside space; auto centres)" }); }).join("")}</div></div>`}</section>
      ${text ? `<section class="pg">${head("Typography", []).replace("</h4>", `<button type="button" class="pg-plus" data-tyadd title="Add a text setting" aria-label="Add a text setting">${IC_PLUS}</button></h4>`)}
        ${(I._tsOwn = null, "")}${dev !== "hover" ? row("Text style", (() => { const cur = curStyle(el), canTag = /^(H[1-6]|P)$/.test(el.tagName);
          // our dropdown (2026-11-14: "make this our branded dropdown")
          // each style with its size and line height, like Figma (2026-11-14: "show some basic numbers … keep it minimal")
          const known = cur && (isKind(cur) ? canTag : myStyles().some((x) => x[0] === cur)), cur2 = known ? cur : "";
          const kinds = (canTag ? KINDS : []).filter(([k_]) => !(theme && theme.text && theme.text[k_] && theme.text[k_].hidden)).map(([k_, l_]) => [k_, (theme && theme.text && theme.text[k_] && theme.text[k_].name) || l_]), mine = myStyles();
          const metas = tsMetas(el, [...kinds, ...mine].map((o) => o[0]), cur2);
          // the Styles order (G2, display only): kinds and own styles together, as the customer arranged them
          const soAll = [...kinds, ...mine], soKeys = window.StyleOrder ? StyleOrder.sort("text", soAll.map((o) => o[0])) : null, soList = soKeys ? soKeys.map((k_) => soAll.find((o) => o[0] === k_)) : null;
          // which numbers differ from the style: those Size / Line boxes are this text's own look, not greyed "from the style"
          // (2026-11-18: "the 21px is disabled, that means it should get the style's data")
          { const a = String(metas._self || "").match(/^(\d+)px - ([\d.]+)em$/), b = String(metas[cur2] || "").match(/^(\d+)px - ([\d.]+)em$/);
            I._tsOwn = a && b ? { "font-size": a[1] !== b[1], "line-height": a[2] !== b[2] } : null; }
          // every row = the style itself (same as Styles); this text's own numbers are in Size / Line, shown as its own (not grey)
          const m = (o) => [o[0], o[1], "", metas[o[0]] || "", !!E.editTextStyle];
          // the text looks different from its style (a rule of its own section or class): say so on the button, and picking
          // the style again makes it match (2026-11-18)
          const dd = ddHtml("data-tsdd", "ts", cur2, [...(cur2 ? [] : [["", "None"]]), ...(soList ? soList.map(m) : [...kinds.map(m), ...mine.map(m)]), ["--"], ["__new", "+ New style from this text", "act"]], "Text style");
          return (cur2 && metas._diff ? dd.replace('class="vdd-b"', `class="vdd-b ts-chg" title="This text is ${esc(metas._diff)}; the style is ${esc(metas[cur2])}. Pick the style again to match it."`).replace(/(<button type="button" class="vdd-b[^>]*><span>[^<]*)<\/span>/, '$1</span><i class="ts-chg-t">Edited</i>') : dd)
            + (cur2 ? `<button type="button" class="cf-x" data-tsun title="Unlink from the style (keeps the look)" aria-label="Unlink from the style">${IC_TSUN}</button>` : ""); })()) : ""}
        ${/^(H[1-6]|P)$/.test(tag) && dev !== "hover" && tagShown(el) ? xrow(el.hasAttribute("data-gs-ts") ? "" : "__tag", "Tag", select("__tag", TAGS, tag), "The text's HTML tag (for search engines). The look comes from Text style.", []) : ""}
        ${row("Font", `<button class="ff${own("font-family") ? "" : " ty-inh"}" id="pFont"${own("font-family") ? "" : ` title="Font${tySrc("font-family", "Pick one")}"`}><span style="font-family:${esc(fam || c.fontFamily)}">${esc(famName)}</span>${IC.chev}</button>`, "", ["font-family"])}
        ${row("Size", (() => { const o = String(own("font-size") || ""), u = /rem$/.test(o) ? "rem" : /em$/.test(o) ? "em" : "px";
            return tyInh(field("font-size", u === "px" ? px(c.fontSize) : parseFloat(o), { min: u === "px" ? 6 : 0, step: u === "px" ? 1 : 0.05, units: ["px", "em", "rem"], u }), "font-size"); })() + `<div class="w-sel${own("font-weight") ? "" : ` ty-inh" title="Weight${tySrc("font-weight", "Pick one")}`}">${select("font-weight", [["100", "Thin"], ["200", "Extra light"], ["300", "Light"], ["400", "Regular"], ["500", "Medium"], ["600", "Semibold"], ["700", "Bold"], ["800", "Extra bold"], ["900", "Black"]], String(Math.round(parseFloat(c.fontWeight) / 100) * 100))}</div>` + italTg(c), "font-size", ["font-size", "font-weight"])}${italWarn(c)}
        ${row("Line · Letter", `<span class="ty2" title="Line height">${(() => { const o = String(own("line-height") || ""), u = /px$/.test(o) ? "px" : /%$/.test(o) ? "%" : "em";   // em = times the text size (2026-11-16: "That x is confusing … Normal units are px, em, %"); saved without a unit, which reads the same
            return tyInh(field("line-height", u === "em" ? (/em$/.test(o) ? parseFloat(o) : lh) : parseFloat(o), { step: u === "em" ? 0.05 : 1, min: u === "em" ? 0.6 : 0, empty: "1.2", units: ["em", "px", "%"], u }), "line-height"); })()}</span><span class="ty2" title="Letter spacing">${(() => { const o = String(own("letter-spacing") || ""), u = o ? (/em$/.test(o) ? "em" : "px") : "em";
            // not set here: what the text style says, in em like the Styles panel (2026-11-16: "line heights have two
            // different metrics here" — -0.035em in Styles read -2.1px here)
            const lsEm = c.letterSpacing === "normal" ? 0 : Math.round(px(c.letterSpacing) / (parseFloat(c.fontSize) || 16) * 1000) / 1000;
            return tyInh(field("letter-spacing", u === "em" ? (o ? parseFloat(o) : lsEm) : (c.letterSpacing === "normal" ? 0 : px(c.letterSpacing)), { step: u === "em" ? 0.005 : 0.1, empty: "0", units: ["px", "em"], u }), "letter-spacing"); })()}</span>`, "line-height", ["line-height", "letter-spacing"])}
        ${row("Align", seg("text-align", [["left", IC.left, "Left"], ["center", IC.center, "Centre"], ["right", IC.right, "Right"]], c.textAlign === "start" ? "left" : c.textAlign), "", ["text-align"])}
        ${row("Color", colorField("color", c.color), "", ["color"])}
        ${tyRows(c)}</section>` : ""}
      <section class="pg">${head("Layer", ["opacity", "display"])}
        ${row("Opacity", field("opacity", Math.round(parseFloat(c.opacity) * 100), { min: 0, unit: "%", empty: "100" }), "opacity", ["opacity"])}
        ${dev === "hover" ? "" : row(dev === "desktop" ? "Visible" : "On " + dev, seg("display", [["", "Show"], ["none", "Hide"]], ownUp("display")[0] === "none" ? "none" : ""), "", ["display"])}
        ${dev === "hover" ? "" : row("ID", `<label class="nf idf" title="Its own name on the page: link to it with #name (a menu item, a button). Letters, numbers, - and _."><b>#</b><input data-elid value="${esc(el.id || "")}" placeholder="none" spellcheck="false" autocomplete="off" maxlength="64" aria-label="ID"></label>`)}
      </section>
      <section class="pg">${head("Style", []).replace("</h4>", `<button class="pg-plus" data-xadd title="Add a style property" aria-label="Add a style property">${IC_PLUS}</button></h4>`)}
        ${!text && el.children.length && !/^(IMG|VIDEO|svg|SVG|IFRAME|PICTURE|SELECT|UL|OL)$/.test(tag) && dev !== "hover" ? row("Text align", seg("text-align", [["left", IC.left, "Left"], ["center", IC.center, "Centre"], ["right", IC.right, "Right"], ["justify", IC.justify, "Justify"]], String(own("text-align") || "").trim()), "text-align", ["text-align"]) : ""}
        ${row("Fill", colorField("background-color", c.backgroundColor), "", ["background-color"])}
        ${borderRow(c)}
        ${cornersRow(c)}
        ${xtraRows()}
        </section>
      ${effectsPanel(c)}
      ${dev === "hover" ? hovMotion() : `<div id="pFx"></div>`}
      ${window.GSInt && dev !== "hover" ? GSInt.panel(el) : ""}
      ${window.MPUI && dev !== "hover" ? MPUI.panel(el) : ""}
      ${dev !== "hover" ? selColorsHtml(el) : ""}
      ${/* what the design's own code brings (2026-11-16: "Move settings generated because of custom AI code to the very bottom") */ ""}
      ${window.DecoUI && dev !== "hover" ? DecoUI.panel(el) : ""}
      ${dev === "hover" ? "" : `<div id="pMore"></div>`}
      ${window.CompSync && CompSync.cardEnd && dev !== "hover" && !many ? CompSync.cardEnd(el) : ""}
      <div class="cpop" id="cpop" hidden></div>`;
    wire(box); wireState(box); wireEffects(box); wireMore(box); renderFx(); wireSelColors(box); wireId(box, el);
    try { moreFromDesign(box, el); } catch (e) { console.warn("more from the design", e); }
    if (window.BlockUI) { try { BlockUI.wire(box, el); } catch (e) { console.warn("block settings", e); } }
    if (window.FormUI) { try { FormUI.wire(box, el); } catch (e) { console.warn("form settings", e); } }
    if (window.TickerUI) { try { TickerUI.wire(box, el); } catch (e) { console.warn("ticker settings", e); } }
    if (window.SliderUI) { try { SliderUI.wire(box, el); } catch (e) { console.warn("slider settings", e); } }
    if (window.GSInt) { try { GSInt.wire(box, el); } catch (e) { console.warn("interactions", e); } }
    if (window.DecoUI) { try { DecoUI.wire(box, el); } catch (e) { console.warn("decorations", e); } }
    if (window.VideoUI) { try { VideoUI.wire(box, el); } catch (e) { console.warn("video settings", e); } }
    if (window.EmbedUI) { try { EmbedUI.wire(box, el); } catch (e) { console.warn("embed settings", e); } }
    if (window.BookingUI) { try { BookingUI.wire(box, el); } catch (e) { console.warn("booking settings", e); } }
    if (window.MPUI) { try { MPUI.wire(box, el); } catch (e) { console.warn("motion+ settings", e); } }
    if (window.PopupUI) { try { PopupUI.wire(box, el); } catch (e) { console.warn("popup settings", e); } }
    if (window.FaqUI) { try { FaqUI.wire(box, el); } catch (e) { console.warn("faq settings", e); } }
  };

  // ---------- hover styles (2026-10-25: "a good UX to update button or menu hover styles and effects") ----------
  // A button or link's look under the mouse: fill, text and border colour, underline, a small motion and its speed —
  // for this one, or for every one like it across the site (same tag + design classes: all the "Explore" buttons, all menu
  // links). Kept in gs-edits.css like every edit: I.edits[id].hov = { all, sel, bg, color, border, ul, mo, sp }.
  const HOV_COLOR = /^(var\(--[\w-]{1,60}\)|#[0-9a-f]{3,8}|transparent)$/i, HOV_SEL = /^[\w.\- >]{1,160}$/;
  const HOV_SKIP = /^(gse-|gs-|is-|has-|js-|w--|active$|current$|on$|open$|selected$|hover$|focus$)/;
  const hovTarget = (el) => { if (!el || !el.closest) return null; const t = el.closest('a, button, [role="button"], .btn, [class*="button"]'); return t && t !== E.getDoc().body ? t : null; };
  function hovGroup(el) {                        // the selector for "every one like this" (an existing group it belongs to first)
    for (const [k, e] of Object.entries(I.edits)) if (k.startsWith("hg-") && e && HOV_SEL.test(e.hovSel || "")) { try { if (el.matches(e.hovSel)) return e.hovSel; } catch (x) {} }
    const tag = el.tagName.toLowerCase(), cls = [...el.classList].filter((c) => /^[A-Za-z][\w-]{0,60}$/.test(c) && !HOV_SKIP.test(c)).sort();
    if (cls.length) return tag + "." + cls.join(".");
    for (let a = el.parentElement, n = 0; a && n < 3 && a !== E.getDoc().body; a = a.parentElement, n++) {
      const c = [...a.classList].find((x) => /^[A-Za-z][\w-]{0,60}$/.test(x) && !HOV_SKIP.test(x));
      if (c) return "." + c + " " + tag;
      if (/^(NAV|HEADER|FOOTER)$/.test(a.tagName)) return a.tagName.toLowerCase() + " " + tag;
    }
    return "";
  }
  const hovCount = (sel) => { try { return sel ? E.getDoc().querySelectorAll(sel).length : 0; } catch (e) { return 0; } };
  function hovRec(el) {                          // → { id, rec } : the group's record if there is one, else this element's own
    const g = hovGroup(el);
    for (const [id, e] of Object.entries(I.edits)) if (e && e.hov && e.hov.all && e.hov.sel === g) return { id, rec: e.hov };
    const own_ = gsId(el) && I.edits[gsId(el)] && I.edits[gsId(el)].hov;
    return own_ && !own_.all ? { id: gsId(el), rec: own_ } : null;
  }
  const hovName = (v) => { if (!v) return "As designed"; if (v === "transparent") return "None"; const sw = swatches().find((x) => v.includes(x.name)); return sw ? sw.label : v.toUpperCase(); };
  const hovSw = (v) => { if (!v || v === "transparent") return "transparent"; const sw = swatches().find((x) => v.includes(x.name)); return sw ? sw.hex : v; };
  function hovPanel(el) {
    const g = hovGroup(el), n = hovCount(g), r = hovRec(el), h = (r && r.rec) || {}, all = r ? !!h.all : n > 1;
    const link = el.tagName === "A" && !/btn|button/i.test(el.className);
    const cf = (k, label) => row(label, `<button class="cf" data-hcf="${k}"><i style="background:${hovSw(h[k])}"></i><span>${esc(hovName(h[k]))}</span></button>`);
    const sg = (k, opts) => `<div class="segs">${opts.map(([v, l, t]) => `<button data-hsg="${k}" data-v="${v}" class="${(h[k] || "") === v ? "on" : ""}" title="${esc(t || l)}">${l}</button>`).join("")}</div>`;
    return `<section class="pg hovp">${`<h4><span>Hover</span>${r ? `<button class="rs" data-hreset title="Back to the original hover">${IC.reset}</button>` : ""}<label class="hov-prev" title="Show the hover look while you edit"><input type="checkbox" data-hprev${I.hovPrev ? " checked" : ""}><i></i>Show hover</label></h4>`}
      ${n > 1 ? row("Apply to", `<div class="segs hov-scope"><button data-hscope="all" class="${all ? "on" : ""}" title="${esc(g)}">All ${n} like this</button><button data-hscope="one" class="${all ? "" : "on"}">Only this one</button></div>`) : ""}
      ${link ? "" : cf("bg", "Fill")}${cf("color", "Text")}${link ? "" : cf("border", "Border")}
      ${row("Underline", sg("ul", [["", "None"], ["under", "Underline"], ["line", "Slide in", "A line slides in under the text"]]))}
      ${row("Motion", sg("mo", [["", "None"], ["lift", "Lift", "Moves up a little"], ["grow", "Grow", "Gets a little bigger"], ["glow", "Glow", "A soft shadow appears"]]))}
      ${row("Speed", sg("sp", [["fast", "Fast"], ["", "Normal"], ["slow", "Slow"]]))}
      ${all && n > 1 ? `<p class="hov-note">Changes every ${link ? "link" : "button"} like this one on your whole site.</p>` : ""}</section>`;
  }
  function hovSet(el, k, v) {                    // one change → the right record (the group's or this one's), saved
    const g = hovGroup(el), n = hovCount(g), r = hovRec(el);
    let id, rec;
    if (r) ({ id, rec } = r); else { id = idOf(el); rec = n > 1 && HOV_SEL.test(g) ? { all: 1, sel: g } : {}; }
    if (k === "__scope") {
      if (v === "all" && HOV_SEL.test(g)) { if (r && !rec.all) delete I.edits[id].hov; rec = { ...rec, all: 1, sel: g }; id = r && r.rec.all ? r.id : idOf(el); }
      else { if (r && rec.all) delete I.edits[r.id].hov; rec = { ...rec }; delete rec.all; delete rec.sel; id = idOf(el); }
    } else if (v === "" || v == null) delete rec[k]; else rec[k] = v;
    I.edits[id] = I.edits[id] || {};
    if (Object.keys(rec).some((x) => !/^(all|sel)$/.test(x))) I.edits[id].hov = rec; else delete I.edits[id].hov;
    hovPreview(); liveStyle(); persist(); E.markDirty(); I.show(I.el);
  }
  function hovDecl(h) {                          // the hover look as CSS declarations
    const d = [];
    if (HOV_COLOR.test(h.bg || "")) d.push(`background-color: ${h.bg} !important;`);
    if (HOV_COLOR.test(h.color || "")) d.push(`color: ${h.color} !important;`);
    if (HOV_COLOR.test(h.border || "")) d.push(`border-color: ${h.border} !important;`);
    if (h.ul === "under") d.push("text-decoration: underline !important; text-underline-offset: .22em;");
    if (h.ul === "line") d.push("background-size: 100% 1.5px !important;");
    if (h.mo === "lift") d.push("translate: 0 -2px !important;");          // own properties: they add to a site's transforms, never fight them
    if (h.mo === "grow") d.push("scale: 1.04 !important;");
    if (h.mo === "glow") d.push("box-shadow: 0 10px 28px rgba(0,0,0,.18) !important;");
    return d.join(" ");
  }
  function hovCss() {
    const out = [];
    for (const [id, e] of Object.entries(I.edits)) {
      const h = e && e.hov; if (!h || !okId(id)) continue;
      const sel = h.all ? (HOV_SEL.test(h.sel || "") ? h.sel : "") : ".gse-" + id + BOOST; if (!sel) continue;
      const decl = hovDecl(h); if (!decl) continue;
      const T = { fast: 140, slow: 450 }[h.sp] || 250;
      const tr = ["background-color", "color", "border-color", "box-shadow", "transform", "translate", "scale", "opacity", "background-size", "text-decoration-color"].map((x) => `${x} ${T}ms cubic-bezier(.2,.7,.2,1)`).join(", ");
      out.push(`html:not([data-gs-ed-on]) :is(${sel}) { transition: ${tr} !important; }`);
      if (h.ul === "line") out.push(`:is(${sel}) { background-image: linear-gradient(currentColor, currentColor); background-repeat: no-repeat; background-position: 0 100%; background-size: 0% 1.5px; }`);
      out.push(`@media (hover: hover) and (pointer: fine) { html:not([data-gs-ed-on]) :is(${sel}):is(:hover, :focus-visible) { ${decl} } }`);
      out.push(`html[data-gs-ed-on] :is(${sel})[data-gs-ed-hp] { ${decl} }`);       // the editor's "Show hover" (never saved: data-gs-ed-* goes)
    }
    return out.length ? `\n/* hover styles (builder) */\n${out.join("\n")}\n` : "";
  }
  // the Hover bucket → CSS: the look under the mouse (and on keyboard focus), its transition, and the editor's preview
  function hoverStateCss() {
    const out = [], NO = /^(display|position|visibility|float|flex-direction|flex-wrap|grid-template-columns|order|content)$/;
    for (const [id, e] of Object.entries(I.edits)) {
      const props = e && e.hover; if (!props || !okId(id) || !Object.keys(props).length) continue;
      // a group counts as nothing in the specificity race (:where), so "only this one" (.gse-x ×3) always beats it
      let sel = id.startsWith("hg-") ? (HOV_SEL.test(e.hovSel || "") ? `:where(${e.hovSel})` : "") : `.gse-${id}.gse-${id}.gse-${id}${BOOST}`; if (!sel) continue;
      // a part of a button: its look changes while the mouse is over the button (par), not over the part itself
      let par = "";
      if (id.startsWith("hg-") && e.hovChild) { if (!HOV_SEL.test(e.hovChild)) continue; par = sel; sel = `:where(${e.hovChild})`; }
      else if (!id.startsWith("hg-") && e.hovParent) { if (!/^\.gse-[a-z0-9_-]{1,40}$/i.test(e.hovParent)) continue; par = e.hovParent; }
      const css = Object.entries(props).filter(([k, v]) => cssOk(k, v) && !k.startsWith("--") && !NO.test(k));
      const ul = props["--gs-ul"], mo = props["--gs-mo"], T = { fast: 140, slow: 450 }[props["--gs-sp"]] || 250;
      if (ul === "under") css.push(["text-decoration-line", "underline"], ["text-underline-offset", ".22em"]);
      if (ul === "line") css.push(["background-size", "100% 1.5px"]);
      if (mo === "lift") css.push(["translate", "0 -2px"]); if (mo === "grow") css.push(["scale", "1.04"]); if (mo === "glow") css.push(["box-shadow", "0 10px 28px rgba(0,0,0,.18)"]);
      if (!css.length) continue;
      const decl = css.map(([k, v]) => `${k}: ${v} !important;`).join(" ");
      const tp = [...new Set([...css.map(([k]) => k), "background-color", "color", "border-color", "box-shadow", "translate", "scale", "transform", "opacity"])];
      if (par) {
        out.push(`html:not([data-gs-ed-on]) :is(${par}) :is(${sel}) { transition: ${tp.map((k) => `${k} ${T}ms cubic-bezier(.2,.7,.2,1)`).join(", ")}; }`);
        if (ul === "line") out.push(`:is(${par}) :is(${sel}) { background-image: linear-gradient(currentColor, currentColor); background-repeat: no-repeat; background-position: 0 100%; background-size: 0% 1.5px; }`);
        out.push(`@media (hover: hover) and (pointer: fine) { html:not([data-gs-ed-on]) :is(${par}):is(:hover, :focus-visible) :is(${sel}) { ${decl} } }`);
        out.push(`html[data-gs-ed-on] :is(${par})[data-gs-ed-hp] :is(${sel}) { ${decl} }`);
        continue;
      }
      out.push(`html:not([data-gs-ed-on]) :is(${sel}) { transition: ${tp.map((k) => `${k} ${T}ms cubic-bezier(.2,.7,.2,1)`).join(", ")}; }`);   // not !important: an Effects transition still wins
      if (ul === "line") out.push(`:is(${sel}) { background-image: linear-gradient(currentColor, currentColor); background-repeat: no-repeat; background-position: 0 100%; background-size: 0% 1.5px; }`);
      out.push(`@media (hover: hover) and (pointer: fine) { html:not([data-gs-ed-on]) :is(${sel}):is(:hover, :focus-visible) { ${decl} } }`);
      out.push(`html[data-gs-ed-on] :is(${sel})[data-gs-ed-hp] { ${decl} }`);
    }
    return out.length ? `\n/* hover state (builder: Regular / Hover) */\n${out.join("\n")}\n` : "";
  }
  function hovPreview() {                        // "Show hover": the selected one (or all like it) shows its hover look
    const d = E.getDoc(); if (!d) return;
    d.querySelectorAll("[data-gs-ed-hp]").forEach((x) => x.removeAttribute("data-gs-ed-hp"));
    const el = hovTarget(I.el); if (!el || !(I.hovPrev || hovOn())) return;
    const r = hovRec(el); let list = [el];
    if ((r && r.rec.all) || (hovOn() && hovScope(el) === "all")) { try { list = [...d.querySelectorAll(r && r.rec.all ? r.rec.sel : hovGroup(el))]; } catch (e) {} }
    list.forEach((x) => x.setAttribute("data-gs-ed-hp", ""));
  }
  I.hovPreview = hovPreview;
  function hovExtras(el) {                       // Hover only: one line, where it applies (the look itself is the panel below)
    const ht = hovTarget(el);
    if (ht && ht !== el) {                        // a part: follows its button's "Apply to"
      const g0 = hovGroup(ht), n0 = hovCount(g0), all0 = hovChildSel(el, ht) && hovScope(ht) === "all" && n0 > 1 && HOV_SEL.test(g0);
      return `<p class="hov-note">This part's look while the mouse is over the ${ht.tagName === "A" && !/btn|button/i.test(ht.className) ? "link" : "button"}${all0 ? `, on all ${n0} like it` : ""}.</p>`;
    }
    const g = hovGroup(el), n = hovCount(g), sc = hovScope(el), link = el.tagName === "A" && !/btn|button/i.test(el.className);
    if (!(n > 1 && HOV_SEL.test(g))) return "";
    return `<label class="hov-apply"><span>Apply to</span><span class="sf"><select data-hscope-sel title="${esc(g)}"><option value="all"${sc === "all" ? " selected" : ""}>All ${n} ${link ? "links" : "buttons"} like this</option><option value="one"${sc === "one" ? " selected" : ""}>Only this one</option></select>${IC.chev || ""}</span></label>`;
  }
  // Effects (2026-10-25): drop shadow with full control, blur, background blur — one section, in Regular and Hover
  const SH_PRE = { soft: [0, 2, 8, 0, 8], medium: [0, 12, 32, 0, 12], strong: [0, 24, 60, 0, 20] };    // x y blur spread opacity%
  const topSplit = (v) => { const out = []; let n = 0, st = 0; for (let i = 0; i < v.length; i++) { if (v[i] === "(") n++; else if (v[i] === ")") n--; else if (v[i] === "," && !n) { out.push(v.slice(st, i).trim()); st = i + 1; } } out.push(v.slice(st).trim()); return out.filter(Boolean); };
  function shadowOf(c) {                         // own (or from a bigger device), else the computed shadow → the first layer's parts (+ the rest kept)
    const v = ownUp("box-shadow")[0] || (c.boxShadow !== "none" ? c.boxShadow : "");
    if (!v || v === "none") return null;
    const layers = topSplit(v), more = layers.slice(1).join(", ");
    // the colour, brackets and all (color-mix(in srgb, rgb(0,0,0) 12%, transparent) holds its own brackets)
    const first = layers[0] || v;
    const at = first.search(/color-mix\(|rgba?\(|color\(|hsla?\(|ok(?:lch|lab)\(|lab\(|lch\(|hwb\(|var\(|#[0-9a-f]{3,8}\b|\b(?:black|white|transparent|currentcolor)\b/i);
    let col = "rgba(0,0,0,.15)", rest = first;
    if (at >= 0) { let j = at, n = 0; if (first[j] === "#") { j = at + /^#[0-9a-f]{3,8}/i.exec(first.slice(at))[0].length; } else if (/^(black|white|transparent|currentcolor)\b/i.test(first.slice(at))) { j = at + /^[a-z]+/i.exec(first.slice(at))[0].length; } else { for (; j < first.length; j++) { if (first[j] === "(") n++; else if (first[j] === ")" && --n === 0) { j++; break; } } } col = first.slice(at, j); rest = first.slice(0, at) + " " + first.slice(j); }
    const nums = rest.trim().split(/\s+/).filter((x) => /^-?[\d.]+(px)?$/.test(x)).map(parseFloat);
    const mix = /^color-mix\(in srgb,\s*(.+)\s+([\d.]+)%\s*,\s*transparent\)$/.exec(col);
    const rgba = /rgba\(\s*[\d.]+,\s*[\d.]+,\s*[\d.]+,\s*([\d.]+)\)/.exec(col), cf = /^color\(srgb ([\d.]+) ([\d.]+) ([\d.]+)(?: \/ ([\d.]+))?\)$/.exec(col);
    const color = mix ? mix[1] : rgba ? col.replace(/,\s*[\d.]+\)$/, ")").replace("rgba", "rgb") : cf ? `rgb(${[cf[1], cf[2], cf[3]].map((x) => Math.round(+x * 255)).join(",")})` : col;
    const op = mix ? +mix[2] : rgba ? Math.round(+rgba[1] * 100) : cf && cf[4] != null ? Math.round(+cf[4] * 100) : 100;
    return { x: nums[0] || 0, y: nums[1] || 0, b: nums[2] || 0, s: nums[3] || 0, inset: /inset/.test(first), color, op: Math.round(op * 10) / 10, more };
  }
  const shadowCss = (d) => `${d.inset ? "inset " : ""}${d.x}px ${d.y}px ${d.b}px ${d.s}px color-mix(in srgb, ${d.color} ${Math.round(d.op * 10) / 10}%, transparent)` + (d.more ? ", " + d.more : "");   // other layers kept
  const preCss = (k) => { const [x, y, b, s_, op] = SH_PRE[k]; return shadowCss({ x, y, b, s: s_, color: "rgb(0,0,0)", op }); };
  const swFind = (v) => swatches().find((x) => String(v || "").includes(`var(${x.name})`));
  function effectsPanel(c) {
    const [upSh, from] = ownUp("box-shadow"), sh = shadowOf(c), ownSh = own("box-shadow");
    const kind = ownSh === "none" ? "none" : ownSh ? ((I.el && I.el._gsShCustom === ownSh ? null : Object.keys(SH_PRE).find((k) => preCss(k) === ownSh)) || "custom") : upSh ? (upSh === "none" ? "none" : "custom") : sh ? "design" : "none";
    const blur = parseFloat((/blur\(([\d.]+)px\)/.exec(own("filter") || c.filter || "") || [])[1]) || 0;
    const bblur = parseFloat((/blur\(([\d.]+)px\)/.exec(own("backdrop-filter") || c.backdropFilter || c.webkitBackdropFilter || "") || [])[1]) || 0;
    const num = (k, v, unit, title, min = -200, max = 200) => `<label class="nf" title="${title}"><b>${k.toUpperCase()}</b><input inputmode="decimal" data-ef="${k}" value="${v}" data-min="${min}" data-max="${max}" aria-label="Shadow ${esc(title)}"><i>${unit}</i></label>`;
    const d = sh || { x: 0, y: 4, b: 12, s: 0, color: "rgb(0,0,0)", op: 15 };
    const swHex = (() => { const sw = swFind(d.color); return sw ? sw.hex : /^var\(/.test(d.color) ? "#000" : d.color; })();
    // Style effects (2026-11-12: "Most are similar words or do similar things. Can we merge some"): the old Effects,
    // Filters and Transforms in one place, one "+", plain names; only what is in use shows, quick looks on top
    const shOn = kind !== "none" || !!(I.el && I.el._gsSh);
    const anyOn = shOn || filtersBlock(c).trim() || transformsPanel().trim();
    const LOOKS = [["soft", "Soft shadow"], ["lifted", "Lifted card"], ["glass", "Frosted glass"], ["faded", "Faded"]];
    return `<section class="pg efx"><h4><span>Effects</span><button type="button" class="pg-plus" data-sxadd title="Add a shadow, blur, rotation…" aria-label="Add a style effect">${IC_PLUS}</button></h4>
      <div class="sx-looks" role="group" aria-label="Quick looks">${LOOKS.map(([k, l]) => `<button type="button" class="sx-look" data-sxlook="${k}">${l}</button>`).join("")}</div>
      ${!shOn ? "" : row("Shadow", select("__shp", [["design", "As designed"], ["none", "None"], ["soft", "Soft"], ["medium", "Medium"], ["strong", "Strong"], ["custom", "Custom"]], kind === "design" && !sh ? "none" : kind) + `<button class="pg-x" data-shrm title="Remove" aria-label="Remove shadow">${IC_X}</button>`)}
      ${from && !ownSh ? `<p class="ef-from">Same as ${from}. A change here is for this device only.</p>` : ""}
      ${d.more ? `<p class="ef-from">This shadow has ${topSplit(d.more).length + 1} layers: the fields change the first one.</p>` : ""}
      ${(kind !== "none" && sh) ? `<div class="ef-sh">
        <div class="ef-grid">${num("x", d.x, "px", "Left / right")}${num("y", d.y, "px", "Up / down")}${num("b", d.b, "px", "Blur: how soft", 0, 300)}${num("s", d.s, "px", "Spread: how big", -100, 200)}</div>
        <div class="ef-col"><button class="cf" data-efc title="Shadow colour"><i style="background:${esc(swHex)}"></i><span>${esc((swFind(d.color) || {}).label || toHex(d.color).toUpperCase())}</span></button>
          <label class="nf" title="How strong the colour is"><input inputmode="decimal" data-ef="op" value="${d.op}" data-min="0" data-max="100" aria-label="Shadow strength in percent"><i>%</i></label>
          <button class="ef-in${d.inset ? " on" : ""}" data-efin title="Shadow inside the box">Inside</button></div></div>` : ""}
      ${filtersBlock(c)}${transformsPanel()}
      <!-- no help line under the quick looks (2026-11-15: "So many text here") -->
    </section>`;
  }
  // ---------- Style "+", Filters and Transforms (bug reports 2026-11-10: "follow Framer's model") ----------
  const IC_PLUS = '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true"><path d="M12 5v14M5 12h14"/></svg>';
  // the ratio lock is a padlock on a bracket joining Width and Height (2026-11-12 sketch): shut = locked, open = free
  const IC_LINK = '<svg viewBox="0 0 24 24" width="12" height="12" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="5" y="11" width="14" height="10" rx="2.5"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/></svg>';
  const IC_UNLINK = '<svg viewBox="0 0 24 24" width="12" height="12" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="5" y="11" width="14" height="10" rx="2.5"/><path d="M8 11V8a4 4 0 0 1 7.6-1.7"/></svg>';
  const IC_X = '<svg viewBox="0 0 24 24" width="12" height="12" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg>';
  // Mask (tester batch5 2026-11-18: "Circle clips the card wrongly, no controls"): a mask was one of six fixed CSS strings, and
  // "Circle" was sized from the box's corners, so on a wide card it cut the sides off. Now a mask is a few settings — its type,
  // size, softness and direction / position — turned into the CSS here and read back from it (old presets read in too).
  const MK_TYPES = [["", "None"], ["fade", "Fade"], ["sides", "Fade both sides"], ["circle", "Circle"], ["oval", "Soft oval"]];
  const MK_DEF = { fade: { dir: "bottom", size: 55, soft: 45 }, sides: { dir: "x", soft: 15 }, circle: { size: 100, soft: 1, pos: "center" }, oval: { size: 100, soft: 30, pos: "center" } };
  const MK_POS = [["center", "Centre"], ["top", "Top"], ["bottom", "Bottom"], ["left", "Left"], ["right", "Right"], ["top left", "Top left"], ["top right", "Top right"], ["bottom left", "Bottom left"], ["bottom right", "Bottom right"]];
  function mkParse(v) {
    v = String(v || "").trim().replace(/\s+/g, " "); let m;
    if (!v || v === "none") return { k: "" };
    if ((m = /^linear-gradient\(to (top|bottom|left|right), #000 ([\d.]+)%, transparent(?: ([\d.]+)%)?\)$/.exec(v))) { const a = +m[2], b = m[3] ? +m[3] : 100; return { k: "fade", dir: m[1], size: a, soft: Math.max(0, b - a) }; }
    if ((m = /^linear-gradient\(to (right|bottom), transparent, #000 ([\d.]+)%, #000 [\d.]+%, transparent\)$/.exec(v))) return { k: "sides", dir: m[1] === "right" ? "x" : "y", soft: +m[2] };
    if ((m = /^radial-gradient\((circle(?: closest-side)?|closest-side|(?:ellipse )?farthest-corner)(?: at ([a-z ]+))?, #000 ([\d.]+)%, transparent(?: ([\d.]+)%)?\)$/.exec(v))) {
      const circle = /circle/.test(m[1]), a = +m[3], b = m[4] ? +m[4] : 100, pos = (m[2] || "center").trim();
      if (circle && !/closest-side/.test(m[1])) return { k: "circle", size: 100, soft: 1, pos };     // the old corner-sized Circle reads as the new one
      // an oval saved before 2026-11-24 was sized to the nearest edges; the corner-sized oval is sqrt2 bigger, so its numbers are
      // scaled down to keep the very same look on its next edit (review 2026-11-24: it jumped to about 1.4x)
      const sc = !circle && /closest-side/.test(m[1]) ? Math.SQRT1_2 : 1;
      return { k: circle ? "circle" : "oval", size: b * sc, soft: Math.max(0, b - a) * sc, pos };
    }
    return { k: "custom", raw: v };
  }
  function mkCss(m) {
    const r = (n) => Math.round(Math.max(0, Math.min(100, n)) * 10) / 10;
    if (m.k === "fade") return `linear-gradient(to ${m.dir}, #000 ${r(m.size)}%, transparent ${r(Math.max(m.size + 0.5, m.size + m.soft))}%)`;
    if (m.k === "sides") return `linear-gradient(to ${m.dir === "y" ? "bottom" : "right"}, transparent, #000 ${r(m.soft)}%, #000 ${r(100 - m.soft)}%, transparent)`;
    // Soft oval (open issues 2026-11-23 #2: "the Card's content fades and is clipped on the left"): the oval was sized to the
    // layer's NEAREST edges, so everything in its corners (a card's badge, the start of its lines) sat outside it and was cut
    // away. It is now sized to the layer's corners (farthest-corner): at Size 100 the oval's edge is at the corners and only the Softness band fades.
    // Circle stays a true circle inside the layer (closest-side).
    if (m.k === "circle" || m.k === "oval") return `radial-gradient(${m.k === "circle" ? "circle closest-side" : "ellipse farthest-corner"} at ${m.pos || "center"}, #000 ${r(Math.max(0, m.size - Math.max(0.5, m.soft)))}%, transparent ${r(m.size)}%)`;
    return "";
  }
  const mkNow = () => mkParse(own("mask-image") || own("-webkit-mask-image") || "");
  function maskRows() {
    const m = mkNow(); if (!m.k || m.k === "custom") return "";
    const num = (key, val, lab, tip) => `<div class="pr pr-sub"><span class="pl"><span>${lab}</span></span><div class="pc"><label class="nf" title="${esc(tip)}"><input inputmode="decimal" data-mk="${key}" value="${Math.round(val)}" aria-label="${lab}"><i>%</i></label><input class="rng" type="range" min="0" max="100" step="1" value="${Math.round(val)}" data-mkr="${key}" aria-label="${lab}"></div></div>`;
    const dirs = m.k === "fade" ? [["bottom", "↓", "Fades out at the bottom"], ["top", "↑", "Fades out at the top"], ["right", "→", "Fades out on the right"], ["left", "←", "Fades out on the left"]] : [["x", "↔", "Left and right"], ["y", "↕", "Top and bottom"]];
    let h = "";
    if (m.k === "fade" || m.k === "sides") h += `<div class="pr pr-sub"><span class="pl"><span>Direction</span></span><div class="pc"><div class="segs">${dirs.map(([v, l, t]) => `<button type="button" data-mkd="${v}" class="${m.dir === v ? "on" : ""}" title="${t}">${l}</button>`).join("")}</div></div></div>`;
    if (m.k !== "sides") h += num("size", m.size, m.k === "fade" ? "Visible" : "Size", m.k === "fade" ? "How much stays fully visible before the fade starts" : m.k === "oval" ? "How big the oval is (100 = its edge reaches the layer's corners; Softness fades the content near the edge, so lower it to keep corners crisp)" : "How big the circle is (100 = it touches the layer's nearest edges)");
    h += num("soft", m.soft, "Softness", "How soft the edge is");
    if (m.k === "circle" || m.k === "oval") h += `<div class="pr pr-sub"><span class="pl"><span>Position</span></span><div class="pc"><label class="sf"><select data-mkp>${MK_POS.map(([v, l]) => `<option value="${v}"${(m.pos || "center") === v ? " selected" : ""}>${l}</option>`).join("")}</select></label></div></div>`;
    return h;
  }
  const XTRA = [
    // what was under "Advanced" (2026-11-11: "we don't need an Advanced tab, add those options under the plus")
    ["overflow", "Overflow", () => { const c = cs(); return seg("overflow", [["visible", "Show", "Content can spill outside the box"], ["hidden", "Hidden", "Anything outside the box is cut off"], ["auto", "Scroll", "The box scrolls when its content is bigger"]], /^(hidden|clip)$/.test(c.overflowX) || /^(hidden|clip)$/.test(c.overflowY) ? "hidden" : /^(auto|scroll)$/.test(c.overflowX) || /^(auto|scroll)$/.test(c.overflowY) ? "auto" : "visible"); }, "What happens to content bigger than the box"],
    ["overflow-x", "Overflow sideways", () => select("overflow-x", [["", "Same as Overflow"], ["visible", "Show"], ["hidden", "Hidden"], ["auto", "Scroll"]], own("overflow-x") || "")],
    ["overflow-y", "Overflow up/down", () => select("overflow-y", [["", "Same as Overflow"], ["visible", "Show"], ["hidden", "Hidden"], ["auto", "Scroll"]], own("overflow-y") || "")],
    ["z-index", "Z-index", () => { const c = cs(); return field("z-index", own("z-index") != null && own("z-index") !== "" ? own("z-index") : (c.zIndex === "auto" ? "" : c.zIndex), { ph: "Auto", unit: "", step: 1, title: "Which goes on top when boxes overlap (higher is in front)" }); }, "Which goes on top when boxes overlap"],
    ["mix-blend-mode", "Blending", () => select("mix-blend-mode", [["", "Normal"], ["multiply", "Multiply"], ["screen", "Screen"], ["overlay", "Overlay"], ["darken", "Darken"], ["lighten", "Lighten"], ["color-dodge", "Color dodge"], ["color-burn", "Color burn"], ["hard-light", "Hard light"], ["soft-light", "Soft light"], ["difference", "Difference"], ["exclusion", "Exclusion"], ["hue", "Hue"], ["saturation", "Saturation"], ["color", "Color"], ["luminosity", "Luminosity"]], own("mix-blend-mode") || "")],
    ["mask-image", "Mask", () => { const m = mkNow(); return `<label class="sf"><select data-xmask>${MK_TYPES.concat(m.k === "custom" ? [["custom", "Custom (from the design)"]] : []).map(([v, l]) => `<option value="${v}"${m.k === v ? " selected" : ""}>${l}</option>`).join("")}</select></label>`; }],
    ["transition", "Transition", () => select("transition", [["", "None"], ["all 0.2s ease", "Quick · 0.2 s"], ["all 0.35s ease", "Smooth · 0.35 s"], ["all 0.6s ease", "Slow · 0.6 s"], ["all 0.5s cubic-bezier(0.34, 1.56, 0.64, 1)", "Bouncy · 0.5 s"]].concat(own("transition") && !/^all 0\.(2|35|6)s ease$|cubic-bezier\(0\.34/.test(own("transition")) ? [[own("transition"), "Custom"]] : []), own("transition") || ""),
      "Hover changes and other changes play smoothly"],
    ["cursor", "Cursor", () => select("cursor", [["", "Auto"], ["pointer", "Hand"], ["default", "Arrow"], ["text", "Text"], ["move", "Move"], ["grab", "Grab"], ["zoom-in", "Zoom in"], ["not-allowed", "Not allowed"], ["crosshair", "Crosshair"], ["help", "Help"]], own("cursor") || "")],
    ["pointer-events", "Pointer events", () => seg("pointer-events", [["", "Auto", "Clicks reach it"], ["none", "None", "Clicks pass through it"]], own("pointer-events") || ""), "None: clicks pass through to what is behind"],
    ["user-select", "User select", () => seg("user-select", [["", "Auto"], ["none", "None", "Its words can't be selected"], ["all", "All", "One click selects all of it"]], own("user-select") || "")],
    ["scrollbar-width", "Scrollbars", () => seg("scrollbar-width", [["", "Show"], ["thin", "Thin"], ["none", "Hide"]], own("scrollbar-width") || "")],
    ["image-rendering", "Image rendering", () => seg("image-rendering", [["", "Smooth"], ["pixelated", "Pixelated", "Sharp pixels, for pixel art"], ["crisp-edges", "Crisp"]], own("image-rendering") || "")],
  ];
  const xOn = (prop) => (own(prop) != null && own(prop) !== "") || !!(I.el && I.el._gsX && I.el._gsX.has(prop));
  function xtraRows() {
    return XTRA.filter(([prop]) => xOn(prop)).map(([prop, lab, ctl, tip]) =>
      `<div class="pr pr-x"${tip ? ` title="${esc(tip)}"` : ""}><span class="pl"><span>${lab}</span></span><div class="pc">${ctl()}<button class="pg-x" data-xrm="${prop}" title="Remove" aria-label="Remove ${lab}">${IC_X}</button></div></div>` + (prop === "mask-image" ? maskRows() : "")).join("");
  }
  // filters: blur, background blur, brightness, contrast, grayscale, hue, invert, saturate, sepia — only the ones in use show
  const FL = [["blur", "Blur", "px", 0, 60, 4, 0], ["bgblur", "Background blur", "px", 0, 80, 10, 0], ["brightness", "Brightness", "%", 0, 200, 110, 100], ["contrast", "Contrast", "%", 0, 200, 110, 100],
    ["grayscale", "Black and white", "%", 0, 100, 100, 0], ["hue-rotate", "Color shift", "°", 0, 360, 90, 0], ["invert", "Invert colors", "%", 0, 100, 100, 0], ["saturate", "Color strength", "%", 0, 300, 150, 100], ["sepia", "Vintage", "%", 0, 100, 60, 0]];
  const fMap = (str) => { const m = {}; String(str || "").replace(/([a-z-]+)\(([^)]*)\)/g, (_, fn, v) => { m[fn] = v.trim(); }); return m; };
  const fNum = (fn, v) => { if (v == null) return null; const n = parseFloat(v); if (isNaN(n)) return null; if (fn === "blur") return n; if (fn === "hue-rotate") return /turn/.test(v) ? n * 360 : /rad/.test(v) ? Math.round(n * 57.2958) : n; return /%/.test(v) ? n : Math.round(n * 100); };
  const fNow = () => { const c = cs(); return { f: fMap(own("filter") != null ? own("filter") : c.filter === "none" ? "" : c.filter), b: fMap(own("backdrop-filter") != null ? own("backdrop-filter") : (c.backdropFilter || c.webkitBackdropFilter || "") === "none" ? "" : (c.backdropFilter || c.webkitBackdropFilter || "")) }; };
  function filtersBlock() {
    const { f, b } = fNow(), shown = FL.filter(([k]) => (k === "bgblur" ? b.blur != null : f[k] != null) || (I.el && I.el._gsF && I.el._gsF.has(k)));
    return (shown.length ? shown.map(([k, lab, unit, mn, mx, , def]) => { const v = k === "bgblur" ? fNum("blur", b.blur) : fNum(k, f[k]), val = v == null ? def : v;
        return `<div class="pr pr-x"><span class="pl"><span>${lab}</span></span><div class="pc"><label class="nf"><input inputmode="decimal" data-fv="${k}" value="${val}" aria-label="${lab}"><i>${unit}</i></label><input class="rng" type="range" min="${mn}" max="${mx}" step="1" value="${val}" data-fvr="${k}" aria-label="${lab}"><button class="pg-x" data-frm="${k}" title="Remove" aria-label="Remove ${lab}">${IC_X}</button></div></div>`; }).join("")
        : "");
  }
  function fPut(k, v, liveOnly) {
    if (fanEach(() => fPut(k, v, liveOnly))) return;                     // one filter in the element's filter (or backdrop-filter), the others stay
    const isB = k === "bgblur", prop = isB ? "backdrop-filter" : "filter", fn = isB ? "blur" : k, def = FL.find((x) => x[0] === k);
    const { f, b } = fNow(), m = Object.assign({}, isB ? b : f);
    if (v == null) delete m[fn]; else { v = Math.max(def[3], Math.min(def[4], parseFloat(v) || 0)); m[fn] = fn === "blur" ? v + "px" : fn === "hue-rotate" ? v + "deg" : v + "%"; }
    const str = Object.entries(m).map(([a, x]) => `${a}(${x})`).join(" ");
    const val = str || (bp() === "hover" ? "none" : "");
    if (liveOnly) { I.el.style.setProperty(prop, val || "none", "important"); if (isB) I.el.style.setProperty("-webkit-backdrop-filter", val || "none", "important"); (I.el._gsLive = I.el._gsLive || new Set()).add(prop); return; }
    unlive(I.el, prop); setProp(prop, val); if (isB) setProp("-webkit-backdrop-filter", val);
    const now = cs()[isB ? "backdropFilter" : "filter"] || "";                      // still there (from the design): turn it off for this element
    if (v == null && new RegExp(fn + "\\(").test(now) && !str) { setProp(prop, "none"); if (isB) setProp("-webkit-backdrop-filter", "none"); }
  }
  // transforms: scale, rotate, skew, 3D tilt, perspective, preserve 3D
  const TF = [["scale", "Bigger or smaller", "%", 100], ["rotate", "Rotate", "°", 0], ["skewX", "Slant sideways", "°", 0], ["skewY", "Slant up / down", "°", 0], ["rotateX", "3D tilt forward", "°", 0], ["rotateY", "3D tilt sideways", "°", 0], ["perspective", "3D depth", "px", 0]];
  const tMap = () => { const m = {}; String(own("transform") || "").replace(/([a-zA-Z]+)\(([^)]*)\)/g, (_, fn, v) => { m[fn] = parseFloat(v); if (fn === "scale") m[fn] = Math.round(parseFloat(v) * 100); }); return m; };
  // Transforms (2026-11-10: "Transform could be created like Filters"): only the ones in use show, + adds one
  const tOn = (k, m) => k === "preserve" ? !!own("transform-style") || !!(I.el && I.el._gsT && I.el._gsT.has(k)) : m[k] != null || !!(I.el && I.el._gsT && I.el._gsT.has(k));
  function transformsPanel() {
    const m = tMap(), list = TF.filter(([k]) => tOn(k, m)), pz = tOn("preserve", m);
    return `${list.map(([k, lab, unit, def]) => `<div class="pr pr-x"><span class="pl"><span>${lab}</span></span><div class="pc"><label class="nf"><input inputmode="decimal" data-tf="${k}" value="${m[k] != null ? m[k] : def}" aria-label="${lab}"><i>${unit}</i></label><button class="pg-x" data-trm="${k}" title="Remove" aria-label="Remove ${lab}">${IC_X}</button></div></div>`).join("")}${pz ? `<div class="pr pr-x"><span class="pl"><span>Preserve 3D</span></span><div class="pc">${seg("transform-style", [["", "Off", "Children lie flat"], ["preserve-3d", "On", "Children keep their own 3D turn"]], own("transform-style") || "")}<button class="pg-x" data-trm="preserve" title="Remove" aria-label="Remove Preserve 3D">${IC_X}</button></div></div>` : ""}
`;
  }
  function tPut(k, v) {
    if (fanEach(() => tPut(k, v))) return;
    const m = tMap(), d = TF.find((x) => x[0] === k); v = parseFloat(v);
    if (isNaN(v) || v === d[3]) delete m[k]; else m[k] = v;
    const order = ["perspective", "rotateX", "rotateY", "rotate", "skewX", "skewY", "scale"];
    const ours = order.filter((x) => m[x] != null).map((x) => x === "scale" ? `scale(${Math.round(m[x]) / 100})` : x === "perspective" ? (m[x] > 0 ? `perspective(${m[x]}px)` : "") : `${x}(${m[x]}deg)`).filter(Boolean).join(" ");
    // keep what the design already moves (a centring translate, a turn): it goes first, ours after; first time it comes
    // from the page's own style, after that from what we wrote (bug check 2026-11-10: adding Rotate made centred badges jump)
    const KNOWN = new Set(TF.map((x) => x[0]));
    const o = own("transform");
    if (o == null || o === "") I.el._gsTDesign = true;                             // the kept part is the design's own
    const keep = o != null && o !== "" ? (String(o).match(/[a-zA-Z0-9]+\([^)]*\)/g) || []).filter((f) => !KNOWN.has(f.split("(")[0])).join(" ")
      : (cs().transform && cs().transform !== "none" ? cs().transform : "");
    const str = [keep, ours].filter(Boolean).join(" ");
    // nothing of ours left: the design's own move comes back by itself (no frozen copy); a kept part we wrote stays
    setProp("transform", (ours ? str : keep && o && !I.el._gsTDesign ? keep : "") || (bp() === "hover" ? "none" : ""));
  }
  // ---------- Typography "+" (2026-11-10: "more typography settings", like the Style "+"): Case, Italic, Decoration
  // (underline / strike, its colour, thickness, style and gap), Balance, Wrapping, Word spacing, Text shadow and Max lines.
  // Like Size → Min / Max and Transforms: a row shows when it's in use (here, or by the design — so an AI-made uppercase
  // label or underline is always editable) or was just added with +; × takes it off ----------
  const TSH = [["0 1px 2px rgba(0, 0, 0, 0.25)", "Soft"], ["0 4px 18px rgba(0, 0, 0, 0.35)", "Blurry"], ["0 0 18px rgba(255, 255, 255, 0.7)", "Glow"], ["2px 2px 0 rgba(0, 0, 0, 0.9)", "Hard"]];
  const clampOf = (c) => { const v = c.webkitLineClamp || c.getPropertyValue("-webkit-line-clamp"); return v && v !== "none" && parseInt(v) > 0 ? parseInt(v) : 0; };
  const wrapOf = (c) => c.textWrapStyle || c.textWrap || "";
  const TY = [
    // [key, label, the props it writes, in use by the design?, what writing it on looks like, off value (× on a design value), tip]
    ["case", "Case", ["text-transform"], (c) => c.textTransform !== "none", "uppercase", "none", "UPPERCASE, lowercase or Capitalized words"],
    ["italic", "Italic", ["font-style"], (c) => c.fontStyle !== "normal", "italic", "normal", "Slanted letters"],
    ["deco", "Decoration", ["text-decoration-line", "text-decoration-color", "text-decoration-thickness", "text-decoration-style", "text-underline-offset", "text-decoration"], (c) => (c.textDecorationLine || "none") !== "none", "underline", "none", "Underline or strike-through, with its colour, thickness and gap"],
    ["wrap", "Balance", ["text-wrap"], () => false, "balance", "wrap", "Even line lengths, so a heading doesn't leave one word alone"],
    ["ws", "Wrapping", ["white-space"], (c) => /^(nowrap|pre)$/.test(c.whiteSpace), "nowrap", "normal", "Keep the words on one line"],
    ["wsp", "Word spacing", ["word-spacing"], (c) => c.wordSpacing !== "normal" && parseFloat(c.wordSpacing) !== 0, "4px", "0px", "Space between words"],
    ["shadow", "Text shadow", ["text-shadow"], (c) => c.textShadow !== "none", TSH[0][0], "none", "A shadow or glow behind the letters"],
    ["clamp", "Max lines", ["-webkit-line-clamp", "-webkit-box-orient"], (c) => clampOf(c) > 0, "2", "none", "Cut the text after this many lines (…)"],
  ];
  // in use: set here (to something other than "off" — × on a design value writes the off value), or by the design, or just added
  const tyOn = (k, c) => { const d = TY.find((x) => x[0] === k); return d[2].some((p) => own(p) != null && own(p) !== "" && own(p) !== d[5]) || d[3](c) || !!(I.el && I.el._gsTy && I.el._gsTy.has(k)); };
  const xrow = (k, lab, ctl, tip, props) => `<div class="pr pr-x"${tip ? ` title="${esc(tip)}"` : ""}><span class="pl"><span>${lab}</span>${rs(props || [])}</span><div class="pc">${ctl}${k ? `<button class="pg-x" data-tyrm="${k}" title="Remove" aria-label="Remove ${lab}">${IC_X}</button>` : ""}</div></div>`;
  function tyRows(c) {
    if (bp() === "hover") return "";
    const SHORT = { deco: "Underline", wsp: "Word", shadow: "Shadow" };        // the row's label fits beside its reset arrow
    return TY.filter(([k]) => tyOn(k, c) && !(k === "italic" && canItal())).map(([k, lab0, props, , , , tip]) => { const lab = SHORT[k] || lab0;
      if (k === "case") return xrow(k, lab, seg("text-transform", [["none", "Aa", "As typed"], ["uppercase", "AA", "UPPERCASE"], ["lowercase", "aa", "lowercase"], ["capitalize", "Ab", "Capitalize Each Word"]], c.textTransform), tip, props);
      if (k === "italic") return xrow(k, lab, seg("font-style", [["normal", "Normal"], ["italic", "<i>Italic</i>"]], c.fontStyle === "normal" ? "normal" : "italic"), tip, props);
      if (k === "deco") { const ln = (c.textDecorationLine || "none").split(" ")[0], th = c.textDecorationThickness, off = c.textUnderlineOffset;
        return xrow(k, lab, seg("text-decoration-line", [["underline", "<u>U</u>", "Underline"], ["line-through", "<s>S</s>", "Strike-through"], ["overline", "<span style=\"text-decoration:overline\">O</span>", "Line above"], ["none", "None", "No line"]], ln), tip, props)
          + (ln === "none" ? "" : xrow("", "Line colour", colorField("text-decoration-color", c.textDecorationColor), "", ["text-decoration-color"])
          + xrow("", "Thickness", field("text-decoration-thickness", /^(auto|from-font)$/.test(th) ? "" : px(th), { ph: "Auto", min: 0, step: 1, title: "How thick the line is" }) + `<div class="w-sel">${select("text-decoration-style", [["solid", "Solid"], ["dotted", "Dotted"], ["dashed", "Dashed"], ["wavy", "Wavy"], ["double", "Double"]], c.textDecorationStyle || "solid")}</div>`, "", ["text-decoration-thickness", "text-decoration-style"])
          + xrow("", "Line gap", field("text-underline-offset", /^auto$/.test(off) ? "" : px(off), { ph: "Auto", step: 1, title: "Space between the letters and the underline" }), "", ["text-underline-offset"])); }
      if (k === "wrap") return xrow(k, lab, select("text-wrap", [["wrap", "Normal"], ["balance", "Balance"], ["pretty", "Pretty"]], /balance/.test(wrapOf(c)) ? "balance" : /pretty/.test(wrapOf(c)) ? "pretty" : "wrap"), tip, props);   // a dropdown (2026-11-11)
      if (k === "ws") return xrow(k, lab, seg("white-space", [["normal", "Wrap", "Lines wrap to fit"], ["nowrap", "One line", "Never wraps"]], /^(nowrap|pre)$/.test(c.whiteSpace) ? "nowrap" : "normal"), tip, props);
      if (k === "wsp") return xrow(k, lab, field("word-spacing", c.wordSpacing === "normal" ? 0 : px(c.wordSpacing), { step: 1, empty: "0" }), tip, props);
      if (k === "shadow") { const cur = c.textShadow === "none" ? "" : (own("text-shadow") || c.textShadow), hit = TSH.find(([v]) => v === cur);
        return xrow(k, lab, `<label class="sf"><select data-tysh>${TSH.map(([v, l]) => `<option value="${esc(v)}"${hit && hit[0] === v ? " selected" : ""}>${l}</option>`).join("")}${hit || !cur ? "" : `<option value="${esc(cur)}" selected>As designed</option>`}</select>${IC.chev}</label>`, tip, props); }
      if (k === "clamp") return xrow(k, lab, `<label class="nf" title="Lines shown before the text is cut with …"><input inputmode="decimal" data-tyclamp value="${clampOf(c) || 2}" aria-label="Max lines"><i>lines</i></label>`, tip, props);
      return "";
    }).join("");
  }
  // the Italic switch (B19, step 5): right of Weight, like Webflow, when the workspace supports it (GS.can("italic")); it
  // replaces Typography "+" → Italic (same font-style edit, per device, so old edits show on it). Off over a design's italic
  // writes normal; on over a design's own normal comes back without an edit of ours. Turning it on keeps real italics on
  // for this site (I.italOn). An older workspace: the "+" → Italic row as before.
  const IC_ITAL = '<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true"><path d="M10 4.5h8M6 19.5h8M14.6 4.5l-5.2 15"/></svg>';
  const italTg = (c) => { if (!canItal() || bp() === "hover") return ""; const on = c.fontStyle !== "normal";
    return `<button type="button" class="lk it-tg${on ? " on" : ""}" data-itg aria-pressed="${on}" title="${on ? "Italic is on: click for upright letters" : "Italic"}" aria-label="Italic">${IC_ITAL}</button>`; };
  // a font with no italic letters is slanted by the browser (fake italic): said under the row. Unknown fonts (a system font,
  // the site's own CSS) never warn; a real italic face already loaded on the page counts as real.
  const famOfCs = (c) => String(c.fontFamily || "").split(",")[0].replace(/["']/g, "").trim();
  I.fakeItal = (fam, doc) => {
    if (!fam || !window.FontPick || !FontPick.hasItalic) return false;
    const h = FontPick.hasItalic(fam); if (h !== false) return false;
    try { if ([...((doc || E.getDoc()).fonts || [])].some((f) => f.family.replace(/["']/g, "") === fam && f.style !== "normal" && f.status === "loaded")) return false; } catch (e) {}
    return true;
  };
  const italWarn = (c) => !canItal() || bp() === "hover" || c.fontStyle === "normal" || !I.fakeItal(famOfCs(c)) ? "" :
    `<p class="ty-warn" data-itwarn>This font has no italic letters, so browsers slant it (fake italic).</p>`;
  function italToggle() {
    const on = cs().fontStyle !== "normal";
    setProp("font-style", "");                              // our own value goes first: the design's look shows again
    if (on) { if (cs().fontStyle !== "normal") setProp("font-style", "normal"); }
    else { if (cs().fontStyle === "normal") setProp("font-style", "italic"); I.italOn(); }
  }
  function tyClamp(n) {                                 // Max lines: the old -webkit-box recipe every browser knows
    n = Math.max(0, Math.round(parseFloat(n) || 0));
    if (!n) { ["-webkit-line-clamp", "-webkit-box-orient"].forEach((p) => setProp(p, "")); if (own("display") === "-webkit-box") setProp("display", ""); if (own("overflow") === "hidden" && own("--gs-clamp")) setProp("overflow", ""); setProp("--gs-clamp", "");
      if (clampOf(cs()) > 0) setProp("-webkit-line-clamp", "none"); return; }
    if (own("overflow") == null) setProp("--gs-clamp", "1");           // the overflow is ours: × gives the design's back
    setProp("display", "-webkit-box"); setProp("-webkit-box-orient", "vertical"); setProp("overflow", "hidden"); setProp("-webkit-line-clamp", String(n));
  }
  function tyAdd(k) {
    const d = TY.find((x) => x[0] === k); (I.el._gsTy = I.el._gsTy || new Set()).add(k);
    // a row of choices just appears (pick one); a number or a list starts with a value, so what it shows is what you get
    if (k === "clamp") tyClamp(2); else if (k === "wsp") setProp("word-spacing", "4px"); else if (k === "shadow") setProp("text-shadow", d[4]);
  }
  function tyRemove(k) {
    const d = TY.find((x) => x[0] === k); if (I.el._gsTy) I.el._gsTy.delete(k);
    if (k === "clamp") return tyClamp(0);
    d[2].forEach((p) => setProp(p, ""));
    if (d[3](cs())) setProp(d[2][0], d[5]);              // the design has it: × turns it off for this element
  }
  // ---------- "More from the design": nothing the site's CSS sets can hide (2026-11-10: "find the core problem") ----------
  // The core problem behind every "I can't edit this": the AI (or an imported site) may write ANY CSS, but the panel only
  // has controls for a fixed list. So after the panel is drawn, every property the site's own stylesheets (or a style="")
  // set on this element that no control above shows is listed here as a plain editable row — a new kind of styling is
  // editable the day it appears, with no new panel work. Saved like every edit (gs-edits.css, per device).
  const MORE_KNOWN = /^(--|font-(family|size|weight|style)$|line-height$|letter-spacing$|text-align$|color$|background(-color|-image)?$|-webkit-text-fill-color$|(-webkit-)?background-clip$|border|outline-offset$|box-shadow$|(-webkit-)?(backdrop-)?filter$|transform|opacity$|display$|position$|inset|top$|left$|right$|bottom$|z-index$|(min-|max-)?(width|height)$|margin|padding|gap$|row-gap$|column-gap$|flex|grid|justify-|align-|place-|order$|overflow|transition|animation|will-change$|content$|box-sizing$|-webkit-font-smoothing$|-moz-osx-font-smoothing$|text-rendering$|-webkit-tap-highlight-color$|appearance$|-webkit-appearance$|(-webkit-)?mask)/;
  const NICE = (p) => { const t = p.replace(/^-webkit-/, "").replace(/-/g, " "); return t[0].toUpperCase() + t.slice(1); };
  function designProps(el) {
    const d = E.getDoc(), W = d.defaultView, found = new Map();
    const take = (st) => { for (let i = 0; i < st.length; i++) { let k = st[i]; const v = st.getPropertyValue(k).trim();
      if (!v || /^(initial|unset)$/.test(v)) continue; k = k.replace(/^(background-position|overflow)-[xy]$/, (m, a) => a).replace(/^text-wrap-(mode|style)$/, "text-wrap").replace(/^white-space-collapse$/, "white-space").replace(/^text-decoration-(line|style)$/, "text-decoration-line");
      found.set(k, true); } };
    const walk = (rules) => { for (const r of rules || []) {
      try {
        if (r.media && r.cssRules && !(r instanceof W.CSSStyleRule)) { if (!r.media.mediaText || W.matchMedia(r.media.mediaText).matches) walk(r.cssRules); continue; }
        if (r.styleSheet) { walk(r.styleSheet.cssRules); continue; }                            // @import
        if (r.cssRules && !(r instanceof W.CSSStyleRule)) { walk(r.cssRules); continue; }       // @supports, @layer
        if (!(r instanceof W.CSSStyleRule) || /::|:(before|after|hover|focus|active|visited)\b/.test(r.selectorText)) continue;
        if (el.matches(r.selectorText)) take(r.style);
      } catch (e) {} } };
    for (const sh of d.styleSheets) {
      const own = sh.ownerNode; if (own && (/^gs-/.test(own.id || "") || /gs-edits\.css/.test(own.getAttribute && own.getAttribute("href") || ""))) continue;
      try { walk(sh.cssRules); } catch (e) {}                       // another site's sheet (fonts): not readable, nothing of ours
    }
    if (el.getAttribute("style")) { const t = d.createElement("i"); t.setAttribute("style", el.getAttribute("style")); take(t.style); }
    return [...found.keys()];
  }
  const TEXT_ONLY = /^(-webkit-)?(text-(decoration|transform|shadow|indent|overflow|underline|emphasis|justify|rendering|size-adjust)|white-space|word-(break|spacing|wrap)|overflow-wrap|hyphens|font-(variant|feature-settings|kerning|optical-sizing|synthesis)|line-break|tab-size|text-stroke|font-smoothing)/;
  const TEXT_NOOP = /^(none|normal|auto|0|0px|0em|start|clip|initial|inherit|unset|currentcolor|manual)$/i;
  // a layer that holds other layers and no words of its own (a card, a box, a link card)
  const boxLayer = (el) => !!el.firstElementChild && ![...el.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim());
  function moreFromDesign(box, el) {
    const host = box.querySelector("#pMore"); if (!host || !el) return;
    const shown = new Set();
    box.querySelectorAll("[data-p],[data-s],[data-sg],[data-cf]").forEach((x) => shown.add(x.dataset.p || x.dataset.s || x.dataset.sg || x.dataset.cf));
    box.querySelectorAll("[data-reset]").forEach((x) => x.dataset.reset.split(",").forEach((k) => shown.add(k)));
    // (Balance is added from Typography "+", never listed here: 2026-11-11 "don't show Balance by default")
    const all = designProps(el), extra = all.filter((k) => !shown.has(k) && k !== "text-wrap" && !MORE_KNOWN.test(k) && !(/^-webkit-/.test(k) && all.includes(k.slice(8))));
    Object.keys((I.edits[gsId(el)] || {})[bp()] || {}).forEach((k) => { if ((el._gsMore || new Set()).has(k) && !extra.includes(k) && !shown.has(k)) extra.push(k); });
    // a card / box (it holds layers, no words of its own): a text-only setting that does nothing (a link card's
    // "text-decoration: none", a reset's "white-space: normal") is not listed; a real one (uppercase, underline) still is
    // (Problem report 2026-11-23 #5: "Text decoration" on a CMS card)
    const c = cs();
    // never a row this element sets itself (typed here: hiding it looked like nothing saved), and never text-decoration on
    // a link / button or inside one (there "none" takes the underline away) (review 2026-11-24)
    const mine = new Set([...Object.keys((I.edits[gsId(el)] || {})[bp()] || {}), ...(el._gsMore || [])]), inLink = !!el.closest("a,button");
    if (boxLayer(el)) for (let i = extra.length - 1; i >= 0; i--) { const k = extra[i];
      if ([...mine].some((m) => m === k || k.startsWith(m + "-") || m.startsWith(k + "-")) || (inLink && /^text-decoration/.test(k))) continue;
      let v = String(c.getPropertyValue(k)).trim(); if (/^text-decoration(-line)?$/.test(k)) v = v.split(/\s+/)[0];   // "none solid rgb(…)": no line
      if (TEXT_ONLY.test(k) && TEXT_NOOP.test(v)) extra.splice(i, 1); }
    if (!extra.length) { host.innerHTML = ""; return; }
    host.innerHTML = `<section class="pg pmore"><h4><span>More from the design</span></h4>
      ${extra.map((k) => { const v = own(k) != null && own(k) !== "" ? own(k) : c.getPropertyValue(k).trim();
        return `<div class="pr" title="${esc(k)}"><span class="pl"><span>${esc(NICE(k))}</span>${rs([k])}</span><div class="pc"><label class="sf" style="width:100%"><input type="text" data-more="${esc(k)}" value="${esc(v)}" spellcheck="false" autocomplete="off" aria-label="${esc(NICE(k))}" style="width:100%;background:none;border:0;color:inherit;font:inherit;padding:0 8px"></label></div></div>`; }).join("")}</section>`;
    host.querySelectorAll("[data-more]").forEach((inp) => {
      inp.onkeydown = (e) => { if (e.key === "Enter") inp.blur(); };
      inp.onchange = () => { const k = inp.dataset.more, v = inp.value.trim(); (el._gsMore = el._gsMore || new Set()).add(k);
        if (!cssOk(k, v)) { inp.value = c.getPropertyValue(k).trim(); return; }
        setProp(k, v); E.markDirty(); I.show(el); };
    });
    host.querySelectorAll("[data-reset]").forEach((b) => b.onclick = () => { b.dataset.reset.split(",").forEach((k) => setProp(k, "")); E.markDirty(); I.show(el); });
  }
  function popMenu(btn, items, onPick) {
    document.querySelectorAll(".xmenu").forEach((x) => x.remove());
    if (!items.length) { if (window.toast) toast("Everything here is already added."); return; }
    const m = document.createElement("div"); m.className = "menu xmenu"; m.setAttribute("role", "menu");
    m.innerHTML = items.map(([k, l, tip]) => `<button type="button" role="menuitem" data-k="${k}"${tip ? ` title="${esc(tip)}"` : ""}><span>${l}</span></button>`).join("");
    document.body.appendChild(m);
    const r = btn.getBoundingClientRect(); m.style.left = Math.max(8, Math.min(r.right - m.offsetWidth, innerWidth - m.offsetWidth - 8)) + "px";
    m.style.top = Math.min(r.bottom + 6, innerHeight - m.offsetHeight - 8) + "px";
    const off = (e) => { if (!m.contains(e.target)) { m.remove(); document.removeEventListener("pointerdown", off, true); } };
    setTimeout(() => document.addEventListener("pointerdown", off, true), 0);
    m.querySelectorAll("[data-k]").forEach((b) => b.onclick = () => { m.remove(); document.removeEventListener("pointerdown", off, true); onPick(b.dataset.k); });
  }
  function wireMore(box) {
    const el = I.el; if (!el) return;
    box.querySelectorAll("[data-bstg], [data-bsttg]").forEach((bt) => { const dd = bt.nextElementSibling;
      const close = () => { dd.hidden = true; bt.setAttribute("aria-expanded", "false"); document.removeEventListener("pointerdown", off, true); };
      const off = (e) => { if (!bt.parentElement.contains(e.target)) close(); };
      bt.onclick = (e) => { e.stopPropagation(); if (!dd.hidden) return close(); dd.hidden = false; bt.setAttribute("aria-expanded", "true"); setTimeout(() => document.addEventListener("pointerdown", off, true), 0); }; });
    const lkb = box.querySelector("[data-szlock]");
    if (lkb) lkb.onclick = () => { if (E.markStep) E.markStep(); setRatioLock(!ratioLocked()); E.markDirty(); I.show(el);
      toast(ratioLocked() ? "Ratio locked: change the width or height and the other follows." : "Ratio unlocked."); };
    const ma = box.querySelector("[data-mmadd]");
    if (ma) ma.onclick = (e) => { e.stopPropagation(); const c = cs();
      popMenu(ma, MM.filter(([p]) => !mmOn(p, c)).map(([p, l]) => [p, l]), (p) => { (el._gsMM = el._gsMM || new Set()).add(p); I.show(el);
        setTimeout(() => { const i = document.querySelector(`[data-p="${p}"]`); if (i) i.focus(); }, 50); }); };
    { const sf = box.querySelector("[data-sidefix]"); if (sf) sf.onclick = () => { const v = sf.dataset.sidefix === "auto" ? "auto" : "0px";
        E.markStep && E.markStep(); setProp("margin-left", v); setProp("margin-right", v); if (sf.dataset.sidew) setProp("max-width", sf.dataset.sidew + "px"); /* no max width: it keeps its width, never jumps to full */ E.markDirty && E.markDirty(); E.save && E.save(); requestAnimationFrame(() => I.show(el)); }; }
    { const fx = box.querySelector("[data-fillfix]"); if (fx) fx.onclick = () => { let f = null; try { f = fillLimit(el); } catch (e) {} if (!f) return;
        E.markStep && E.markStep(); I.setFor(f.a, { "max-width": "none", width: "100%", "margin-left": "0px", "margin-right": "0px" }); E.save && E.save(); requestAnimationFrame(() => I.show(el)); }; }
    box.querySelectorAll("[data-mmrm]").forEach((b) => b.onclick = () => { const p = b.dataset.mmrm; if (el._gsMM) el._gsMM.delete(p); setProp(p, "");
      if (mmVal(p, cs()) !== "") setProp(p, /^max/.test(p) ? "none" : "0px"); E.markDirty(); I.show(el); });
    const tya = box.querySelector("[data-tyadd]");      // Typography "+": the text settings not shown yet
    if (tya) tya.onclick = (e) => { e.stopPropagation(); const c = cs();
      const tagIt = /^(H[1-6]|P)$/.test(el.tagName) && bp() !== "hover" && !tagShown(el) ? [["__tag", "Tag", "Change the HTML tag (H1–H6, P) without changing the look"]] : [];
      // "Save as text style" (Editor feedback 2026-11-14 #7): this text's look becomes a style any text can use
      const saveIt = bp() !== "hover" ? [["__save", "Save as text style", "Make a text style from how this text looks now"]] : [];
      popMenu(tya, [...saveIt, ...tagIt, ...TY.filter(([k]) => !tyOn(k, c) && !(k === "italic" && canItal())).map(([k, l, , , , , t]) => [k, l, t])], (k) => { if (k === "__save") return newStyleFromEl(); if (k === "__tag") { el._gsTagOn = true; return I.show(el); } tyAdd(k); E.markDirty(); I.show(el); }); };
    const itg = box.querySelector("[data-itg]"); if (itg) itg.onclick = () => { italToggle(); E.markDirty(); I.show(el); };
    box.querySelectorAll("[data-tyrm]").forEach((b) => b.onclick = () => { if (b.dataset.tyrm === "__tag") { el._gsTagOn = false; return I.show(el); } tyRemove(b.dataset.tyrm); E.markDirty(); I.show(el); });
    ddWire(box, "data-tsdd", (v) => useStyle(v), (k) => E.editTextStyle && E.editTextStyle(k, box.querySelector("[data-tsdd]")));
    const tsun = box.querySelector("[data-tsun]"); if (tsun) tsun.onclick = () => unlinkStyle();
    const tsh = box.querySelector("[data-tysh]"); if (tsh) tsh.onchange = () => { setProp("text-shadow", tsh.value); E.markDirty(); I.show(el); };
    const tcl = box.querySelector("[data-tyclamp]");
    if (tcl) { tcl.onchange = () => { tyClamp(tcl.value); E.markDirty(); I.show(el); };
      tcl.onkeydown = (e) => { if (e.key === "Enter") tcl.blur(); if (e.key !== "ArrowUp" && e.key !== "ArrowDown") return; e.preventDefault(); tcl.value = Math.max(1, (parseInt(tcl.value) || 1) + (e.key === "ArrowUp" ? 1 : -1)); tyClamp(tcl.value); E.markDirty(); }; }
    const add = box.querySelector("[data-xadd]");
    if (add) add.onclick = (e) => { e.stopPropagation(); popMenu(add, XTRA.filter(([p]) => !xOn(p)).map(([p, l, , t]) => [p, l, t]), (p) => { (el._gsX = el._gsX || new Set()).add(p); I.show(el); }); };
    box.querySelectorAll("[data-xrm]").forEach((b) => b.onclick = () => { const p = b.dataset.xrm; if (el._gsX) el._gsX.delete(p); setProp(p, ""); if (p === "mask-image") setProp("-webkit-mask-image", ""); E.markDirty(); I.show(el); });
    const mkSet = (m, live) => { const v = mkCss(m); if (live) { ["mask-image", "-webkit-mask-image"].forEach((p_) => { el.style.setProperty(p_, v || "none", "important"); (el._gsLive = el._gsLive || new Set()).add(p_); }); return; }
      unlive(el, "mask-image"); unlive(el, "-webkit-mask-image"); setProp("mask-image", v); setProp("-webkit-mask-image", v); E.markDirty(); };
    const mk = box.querySelector("[data-xmask]"); if (mk) mk.onchange = () => { if (mk.value === "custom") return; const cur = mkNow();
      mkSet(mk.value ? Object.assign({ k: mk.value }, MK_DEF[mk.value], cur.k === mk.value ? cur : {}) : { k: "" }); I.show(el); };
    box.querySelectorAll("[data-mkd]").forEach((b) => b.onclick = () => { mkSet(Object.assign(mkNow(), { dir: b.dataset.mkd })); I.show(el); });
    const mkp = box.querySelector("[data-mkp]"); if (mkp) mkp.onchange = () => { mkSet(Object.assign(mkNow(), { pos: mkp.value })); I.show(el); };
    box.querySelectorAll("[data-mk]").forEach((inp) => { const key = inp.dataset.mk, rg = box.querySelector(`[data-mkr="${key}"]`);
      const go = (n, live) => { const v = Math.max(0, Math.min(100, Math.round(+n || 0))); inp.value = v; if (rg) rg.value = v; mkSet(Object.assign(mkNow(), live ? (el._gsMk || {}) : {}, { [key]: v }), live); };
      inp.onchange = () => { go(inp.value); I.show(el); };
      inp.onkeydown = (e) => { if (e.key === "Enter") inp.blur(); if (e.key === "ArrowUp" || e.key === "ArrowDown") { e.preventDefault(); go((+inp.value || 0) + (e.key === "ArrowUp" ? 1 : -1) * (e.shiftKey ? 10 : 1)); } };
      if (rg) { rg.oninput = () => { el._gsMk = Object.assign(el._gsMk || {}, { [key]: +rg.value }); go(rg.value, true); }; rg.onchange = () => { el._gsMk = null; go(rg.value); I.show(el); }; } });
    // Style effects "+": shadow, the filters and the transforms in one plain list
    const sxa = box.querySelector("[data-sxadd]");
    if (sxa) sxa.onclick = (e) => { e.stopPropagation(); const { f, b } = fNow(), m = tMap(), c = cs();
      const shNow = !!(el._gsSh) || (own("box-shadow") && own("box-shadow") !== "none") || (!own("box-shadow") && !!shadowOf(c));
      const items = [
        ...(shNow ? [] : [["sh", "Shadow", "A soft shadow under it"]]),
        ...FL.filter(([k]) => !(k === "bgblur" ? b.blur != null : f[k] != null) && !(el._gsF && el._gsF.has(k))).map(([k, l]) => ["f:" + k, l, k === "bgblur" ? "Blurs what is behind it (shows when its fill is see-through)" : ""]),
        ...TF.filter(([k]) => !tOn(k, m)).map(([k, l]) => ["t:" + k, l, k === "perspective" ? "Makes the 3D tilts look deep (does nothing on its own)" : /^rotate[XY]$/.test(k) ? "A 3D turn; add 3D depth to see it in perspective" : ""]),
        ...(tOn("preserve", m) ? [] : [["t:preserve", "Keep 3D for what's inside", "Children keep their own 3D turn"]])];
      popMenu(sxa, items, (k) => {
        if (k === "sh") { el._gsSh = true; setProp("box-shadow", preCss("soft")); }
        else if (k.startsWith("f:")) { const fk = k.slice(2); (el._gsF = el._gsF || new Set()).add(fk); const d = FL.find((x) => x[0] === fk); fPut(fk, d[5]); }
        else (el._gsT = el._gsT || new Set()).add(k.slice(2));
        E.markDirty(); I.show(el); }); };
    box.querySelectorAll("[data-sxlook]").forEach((bt) => bt.onclick = () => { if (E.markStep) E.markStep(); const k = bt.dataset.sxlook;
      if (k === "soft") { el._gsSh = true; setProp("box-shadow", preCss("soft")); }
      if (k === "lifted") { el._gsSh = true; setProp("box-shadow", preCss("medium")); if (!parseFloat(cs().borderTopLeftRadius)) ["top-left", "top-right", "bottom-right", "bottom-left"].forEach((c_) => setProp(`border-${c_}-radius`, "16px")); }
      if (k === "glass") { (el._gsF = el._gsF || new Set()).add("bgblur"); fPut("bgblur", 14); }
      if (k === "faded") setProp("opacity", "0.6");
      E.markDirty(); I.show(el); toast(`${bt.textContent} added. Change or remove it below.`); });
    const shr = box.querySelector("[data-shrm]"); if (shr) shr.onclick = () => { el._gsSh = false; setProp("box-shadow", ""); if (shadowOf(cs())) setProp("box-shadow", "none"); E.markDirty(); I.show(el); };
    const fa = box.querySelector("[data-fadd]");
    if (fa) fa.onclick = (e) => { e.stopPropagation(); const { f, b } = fNow();
      popMenu(fa, FL.filter(([k]) => !(k === "bgblur" ? b.blur != null : f[k] != null) && !(el._gsF && el._gsF.has(k))).map(([k, l]) => [k, l, k === "bgblur" ? "Blurs only what is behind this layer, like frosted glass (shows when its fill is see-through)" : k === "blur" ? "Blurs the layer itself" : ""]),
        (k) => { (el._gsF = el._gsF || new Set()).add(k); const d = FL.find((x) => x[0] === k); fPut(k, d[5]); E.markDirty(); I.show(el); }); };
    box.querySelectorAll("[data-fv]").forEach((inp) => inp.onchange = () => { fPut(inp.dataset.fv, inp.value); E.markDirty(); I.show(el); });
    box.querySelectorAll("[data-fvr]").forEach((r) => { r.oninput = () => { const t = box.querySelector(`[data-fv="${r.dataset.fvr}"]`); if (t) t.value = r.value; fPut(r.dataset.fvr, r.value, true); };
      r.onchange = () => { fPut(r.dataset.fvr, r.value); E.markDirty(); I.show(el); }; });
    box.querySelectorAll("[data-frm]").forEach((b) => b.onclick = () => { const k = b.dataset.frm; if (el._gsF) el._gsF.delete(k); fPut(k, null); E.markDirty(); I.show(el); });
    const ta = box.querySelector("[data-tadd]");
    if (ta) ta.onclick = (e) => { e.stopPropagation(); const m = tMap();
      popMenu(ta, [...TF.map(([k, l]) => [k, l, k === "perspective" ? "Makes Tilt X / Tilt Y look 3D (does nothing on its own)" : /^rotate[XY]$/.test(k) ? "A 3D turn; add Depth to see it in perspective" : ""]), ["preserve", "Preserve 3D", "Children keep their own 3D turn"]].filter(([k]) => !tOn(k, m)),
        (k) => { (el._gsT = el._gsT || new Set()).add(k); I.show(el); }); };
    box.querySelectorAll("[data-trm]").forEach((b) => b.onclick = () => { const k = b.dataset.trm; if (el._gsT) el._gsT.delete(k);
      if (k === "preserve") setProp("transform-style", ""); else tPut(k, NaN); E.markDirty(); I.show(el); });
    box.querySelectorAll("[data-tf]").forEach((inp) => {
      inp.onchange = () => { tPut(inp.dataset.tf, inp.value === "" ? NaN : inp.value); E.markDirty(); I.show(el); };
      inp.onkeydown = (e) => { if (e.key !== "ArrowUp" && e.key !== "ArrowDown") return; e.preventDefault(); const d = TF.find((x) => x[0] === inp.dataset.tf);
        inp.value = (parseFloat(inp.value === "" ? d[3] : inp.value) || 0) + (e.key === "ArrowUp" ? 1 : -1) * (e.shiftKey ? 10 : 1); tPut(inp.dataset.tf, inp.value); E.markDirty(); };
    });
  }
  function wireEffects(box) {
    const sec = box.querySelector(".efx"); if (!sec) return;
    const cur = () => shadowOf(cs()) || { x: 0, y: 4, b: 12, s: 0, color: "rgb(0,0,0)", op: 15 };
    const redo = () => { E.markDirty(); if (bp() === "hover") hovPreview(); I.show(I.el); };
    const pick = sec.querySelector('[data-s="__shp"]');
    if (pick) pick.onchange = () => {
      const v = pick.value;
      // Custom stays Custom with its X, Y, Blur, Spread and colour (PDF notes 2026-11-14), even while it still equals a preset
      // (remembered with the shadow it set: any other change — a quick look, Remove, another preset — ends it by itself)
      if (I.el) I.el._gsShCustom = null;
      if (v === "design") setProp("box-shadow", ""); else if (v === "none") setProp("box-shadow", "none");
      else if (SH_PRE[v]) setProp("box-shadow", preCss(v));
      else { const css = shadowCss(cur()); setProp("box-shadow", css); if (I.el) I.el._gsShCustom = css; }
      redo();
    };
    sec.querySelectorAll("[data-ef]").forEach((inp) => inp.onchange = () => {
      const d = cur(), k = inp.dataset.ef, v = Math.max(+inp.dataset.min, Math.min(+inp.dataset.max, parseFloat(inp.value) || 0));
      d[k] = v; setProp("box-shadow", shadowCss(d)); redo();
    });
    const ins = sec.querySelector("[data-efin]"); if (ins) ins.onclick = () => { const d = cur(); d.inset = !d.inset; setProp("box-shadow", shadowCss(d)); redo(); };
    const blurSet = (prop, v) => {
      v = Math.max(0, Math.min(prop === "filter" ? 60 : 80, parseFloat(v) || 0));
      const base = String(own(prop) || "").replace(/\s*blur\([^)]*\)\s*/g, " ").trim();          // the other filters (grayscale…) stay
      const put = (val) => { setProp(prop, val); if (prop === "backdrop-filter") setProp("-webkit-backdrop-filter", val); };
      if (v) return put((base ? base + " " : "") + `blur(${v}px)`);
      put(base || (bp() === "hover" ? "none" : ""));
      const now = cs()[prop === "filter" ? "filter" : "backdropFilter"] || "";
      if (/blur\(/.test(now)) put(base ? base + " blur(0px)" : "none");            // a blur from the design or a bigger device: 0 turns it off
    };
    sec.querySelectorAll("[data-efb]").forEach((inp) => inp.onchange = () => { blurSet(inp.dataset.efb, inp.value); redo(); });
    // brightness / contrast / saturation / grayscale: one function each in the filter, the others (blur…) stay
    const DEF = { brightness: 100, contrast: 100, saturate: 100, grayscale: 0 };
    const effSet = (fn, v, liveOnly) => {
      v = Math.max(0, Math.min(fn === "grayscale" ? 100 : 200, parseFloat(v)));
      const base = String(own("filter") || "").replace(new RegExp("\\s*" + fn + "\\([^)]*\\)\\s*", "g"), " ").trim();
      const val = !isNaN(v) && v !== DEF[fn] ? (base ? base + " " : "") + `${fn}(${v}%)` : (base || (bp() === "hover" ? "none" : ""));
      if (liveOnly) { I.el.style.setProperty("filter", val || "none", "important"); (I.el._gsLive = I.el._gsLive || new Set()).add("filter"); return; }
      unlive(I.el, "filter"); setProp("filter", val);
    };
    sec.querySelectorAll("[data-eff]").forEach((inp) => inp.onchange = () => { effSet(inp.dataset.eff, inp.value === "" ? DEF[inp.dataset.eff] : inp.value); redo(); });
    sec.querySelectorAll("[data-effr]").forEach((r) => { r.oninput = () => { const t = sec.querySelector(`[data-eff="${r.dataset.effr}"]`); if (t) t.value = r.value; effSet(r.dataset.effr, r.value, true); };
      r.onchange = () => { effSet(r.dataset.effr, r.value); redo(); }; });
    sec.querySelectorAll("[data-efr]").forEach((r) => { r.oninput = () => { const t = sec.querySelector(`[data-efb="${r.dataset.efr}"]`); if (t) t.value = r.value; blurSet(r.dataset.efr, r.value); if (bp() === "hover") hovPreview(); }; r.onchange = redo; });
    const cb = sec.querySelector("[data-efc]");
    if (cb) cb.onclick = (e) => {
      e.stopPropagation(); const pop = $("cpop");
      if (!pop.hidden && pop.dataset.for === "shadow") { pop.hidden = true; return; }
      pop.dataset.for = "shadow";
      pop.innerHTML = `<p>Shadow colour</p><div class="cgrid"><button data-shv="rgb(0,0,0)"><i style="background:#000"></i><span>Black</span></button>${swatches().map((x) => `<button data-shv="var(${x.name})"><i style="background:${x.hex}"></i><span>${esc(x.label)}</span></button>`).join("")}</div>
        <div class="cfoot"><label class="cpick"><i></i>Custom<input type="color" value="${toHex(cur().color)}"></label></div>`;
      const r = cb.getBoundingClientRect(), pr = box.getBoundingClientRect();
      pop.style.top = (r.bottom - pr.top + box.scrollTop + 6) + "px"; pop.hidden = false;
      const put = (col) => { pop.hidden = true; const d = cur(); d.color = col; setProp("box-shadow", shadowCss(d)); redo(); };
      pop.querySelectorAll("[data-shv]").forEach((x) => x.onclick = () => put(x.dataset.shv));
      const ci = pop.querySelector("input[type=color]"); ci.onchange = () => put(ci.value);
    };
  }

  // Motion on hover (2026-10-25): its own small section, written into the hover look (so "all like this" moves together)
  function hovMotion() {
    const y = (/^\S+\s+(-?[\d.]+)px$/.exec(own("translate") || "") || [])[1], up = y ? -parseFloat(y) : 0;
    const sc = own("scale") ? Math.round(parseFloat(own("scale")) * 100) : 100, sp = own("--gs-sp") || "";
    const pre = !up && sc === 100 ? "none" : up === 3 && sc === 100 ? "lift" : !up && sc === 104 ? "grow" : up === 3 && sc === 104 ? "both" : "custom";
    const tile = (k, l, t) => `<button data-hm="${k}" class="${pre === k ? "on" : ""}" title="${esc(t)}">${l}</button>`;
    return `<section class="pg">${head("Motion", ["translate", "scale", "--gs-sp"])}
      ${row("Preset", `<div class="segs">${tile("none", "None", "Stays still")}${tile("lift", "Lift", "Moves up a little")}${tile("grow", "Grow", "Gets a little bigger")}${tile("both", "Both", "Moves up and grows")}</div>`)}
      ${row("Move up", `<label class="nf"><input inputmode="decimal" data-hmv="up" value="${up || ""}" placeholder="0"><i>px</i></label><input class="rng" type="range" min="0" max="12" step="1" value="${up}" data-hmr="up">`)}
      ${row("Size", `<label class="nf"><input inputmode="decimal" data-hmv="sc" value="${sc === 100 ? "" : sc}" placeholder="100"><i>%</i></label><input class="rng" type="range" min="90" max="115" step="1" value="${sc}" data-hmr="sc">`)}
      ${row("Speed", seg("--gs-sp", [["fast", "Fast", "0.14 s"], ["", "Normal", "0.25 s"], ["slow", "Slow", "0.45 s"]], sp))}
    </section>`;
  }
  function wireState(box) {
    const setUp = (v) => { v = Math.max(-40, Math.min(40, parseFloat(v) || 0)); setProp("translate", v ? `0 ${-v}px` : ""); };
    const setSc = (v) => { v = Math.max(50, Math.min(200, isNaN(parseFloat(v)) ? 100 : parseFloat(v))); setProp("scale", v === 100 ? "" : String(v / 100)); };
    const redo = () => { E.markDirty(); hovPreview(); I.show(I.el); };
    box.querySelectorAll("[data-hm]").forEach((b) => b.onclick = () => { const k = b.dataset.hm; setUp(k === "lift" || k === "both" ? 3 : 0); setSc(k === "grow" || k === "both" ? 104 : 100); redo(); });
    box.querySelectorAll("[data-hmv]").forEach((x) => x.onchange = () => { (x.dataset.hmv === "up" ? setUp : setSc)(x.value); redo(); });
    box.querySelectorAll("[data-hmr]").forEach((x) => { x.oninput = () => { const t = box.querySelector(`[data-hmv="${x.dataset.hmr}"]`); if (t) t.value = x.value; (x.dataset.hmr === "up" ? setUp : setSc)(x.value); hovPreview(); }; x.onchange = redo; });
    box.querySelectorAll("[data-pst]").forEach((b) => b.onclick = () => { I.state = b.dataset.pst; hovPreview(); I.show(I.el); });
    box.querySelectorAll("[data-hscope-sel]").forEach((b) => b.onchange = () => {
      const el = I.el, g = hovGroup(el), to = b.value, from = hovScope(el); if (to === from) return;
      const k = hgKey(g), mine = idOf(el);
      if (to === "all") {                        // back with the others: this one's own hover goes, the group's look applies
        if (I.edits[mine]) delete I.edits[mine].hover;
      } else {                                   // only this one: it starts from the group's look, changes stay its own
        I.edits[mine] = I.edits[mine] || {}; I.edits[mine].hover = { ...(((I.edits[k] || {}).hover) || {}) };
      }
      liveStyle(); persist(); E.markDirty(); hovPreview(); I.show(el);
    });
  }
  function wireHov(box) {
    const el = hovTarget(I.el), sec = box.querySelector(".hovp"); if (!el || !sec) { hovPreview(); return; }
    sec.querySelectorAll("[data-hsg]").forEach((b) => b.onclick = () => hovSet(el, b.dataset.hsg, b.dataset.v));
    sec.querySelectorAll("[data-hscope]").forEach((b) => b.onclick = () => hovSet(el, "__scope", b.dataset.hscope));
    const pv = sec.querySelector("[data-hprev]"); if (pv) pv.onchange = () => { I.hovPrev = pv.checked; hovPreview(); };
    const rs_ = sec.querySelector("[data-hreset]"); if (rs_) rs_.onclick = () => { const r = hovRec(el); if (r) { delete I.edits[r.id].hov; hovPreview(); liveStyle(); persist(); E.markDirty(); I.show(I.el); } };
    sec.querySelectorAll("[data-hcf]").forEach((b) => b.onclick = (e) => {
      e.stopPropagation();
      const pop = $("cpop"), k = b.dataset.hcf, cur = ((hovRec(el) || {}).rec || {})[k] || "";
      if (!pop.hidden && pop.dataset.for === "hov-" + k) { pop.hidden = true; return; }
      pop.dataset.for = "hov-" + k;
      pop.innerHTML = `<p>Theme colors</p><div class="cgrid">${swatchesOrdered().map((x) => `<button data-hv="var(${x.name})" class="${cur.includes(x.name) ? "on" : ""}"><i style="background:${x.hex}"></i><span>${esc(x.label)}</span></button>`).join("")}</div>
        <div class="cfoot"><label class="cpick"><i></i>Custom<input type="color" value="${/^#/.test(cur) ? cur.slice(0, 7) : "#3b82f6"}"></label><button data-hv="transparent">None</button><button data-hv="">As designed</button></div>`;
      const r = b.getBoundingClientRect(), pr = box.getBoundingClientRect();
      pop.style.top = (r.bottom - pr.top + box.scrollTop + 6) + "px"; pop.hidden = false;
      pop.querySelectorAll("[data-hv]").forEach((x) => x.onclick = () => { pop.hidden = true; hovSet(el, k, x.dataset.hv); });
      const ci = pop.querySelector("input[type=color]"); ci.onchange = () => { pop.hidden = true; hovSet(el, k, ci.value); };
    });
    hovPreview();
  }

  // ---------- effects and transitions (motion.js) ----------
  const fxOf = (el) => { const id = gsId(el); return id && I.edits[id] && I.edits[id].fx || null; };
  function renderFx() {
    const host = $("pFx"), el = I.el; if (!host || !el || !window.GSFx || el === E.getDoc().body) return;
    const dz = () => E.designOf ? E.designOf(el) : null;
    // the Motion panel (2026-11-16): a short "Motion effects" list here, everything else in the floating panel
    // (motionpanel.js); Click actions show on their own below it
    if (window.GSMotionPanel) {
      const api = { el, get: () => fxOf(el), set: (fx) => setFx(el, fx), design: dz, designAppear: (on) => { E.designAppear(el, on); }, idOf };
      host.innerHTML = GSMotionPanel.section(el, fxOf(el)); GSMotionPanel.wire(host); GSMotionPanel.follow(el, api);   // "Can be dragged" is a card in the Motion panel (2026-11-16)
      const gi = $("insp") && $("insp").querySelector(".gi"); if (gi) { gi.hidden = false; if (gi.previousElementSibling !== host) host.after(gi); }
      return;
    }
    host.innerHTML = GSFx.panel(el, fxOf(el), I.fxTab, dz());
    if (window.GSInt && GSInt.dragRow) { const sec = host.querySelector("section") || host; sec.insertAdjacentHTML("beforeend", GSInt.dragRow(el)); GSInt.wireDrag(host, el); }   // "Can be dragged" in Motion
    // the "when clicked, show / hide / scroll to…" actions belong to the Clicked tab of Motion and clicks
    { const t = (host.querySelector(".fx") || {}).dataset, gi = $("insp") && $("insp").querySelector(".gi"); if (gi && t) { gi.hidden = t.tab !== "press"; if (gi.previousElementSibling !== host) host.after(gi); } }
    GSFx.wire(host, { el, get: () => fxOf(el), set: (fx) => setFx(el, fx), design: dz, designAppear: (on) => { E.designAppear(el, on); }, tab: (k) => k ? (I.fxTab = k) : (I.fxTab || (host.querySelector("[data-fxsel]") || {}).value || "in"), rerender: renderFx });
  }
  I.fxOf = fxOf; I.refreshFx = () => renderFx();
  // the whole site's motion (Motion panel step 2): one feel + the change between pages, kept with the edits as "gs-site"
  I.siteMotion = (m) => {
    if (m === undefined) return (I.edits["gs-site"] && I.edits["gs-site"].motion) || {};
    const cur = I.edits["gs-site"] || {}; if (m && Object.keys(m).length) cur.motion = m; else delete cur.motion;
    if (Object.keys(cur).length) I.edits["gs-site"] = cur; else delete I.edits["gs-site"];
    if (m && m.smooth === true) fxTags();
    liveFx(); persist(); E.markDirty();
  };
  function setFx(el, fx) {
    // an effect on a group (a box that takes no room) would do nothing: it becomes a real stack first
    if (fx && el.hasAttribute && el.hasAttribute("data-gs-group")) { el.removeAttribute("data-gs-group"); I.setFor(el, { display: "flex", "flex-direction": "column" }, true); if (window.Editor && Editor.showLayers) setTimeout(() => Editor.showLayers(), 30); }
    const id = idOf(el); I.edits[id] = I.edits[id] || {};
    const hadIn = !!(I.edits[id].fx && I.edits[id].fx.in && I.edits[id].fx.in.type);
    if (fx) I.edits[id].fx = fx; else delete I.edits[id].fx;
    // only an Appear switched on / off changes the main sheet (opacity / filter / transform edits then drop !important)
    const mainToo = hadIn !== !!(fx && fx.in && fx.in.type);
    const tk = GSFx.tokens(fx);
    if (tk) el.setAttribute("data-gs-fx", tk); else el.removeAttribute("data-gs-fx");
    if (tk) fxTags();
    if (mainToo) liveStyle(); else liveFx();
    persist(); E.markDirty();
  }
  // the page that uses "appear" gets its two small tags: the switch in <head> (before the first paint) and the script
  function fxTags() {
    const d = E.getDoc(); if (!d || !d.head) return;
    const old = d.getElementById("gs-fx-boot"), mc = d.head.querySelector("meta[charset]");
    if (old && old.textContent !== GSFx.BOOT) old.textContent = GSFx.BOOT;                              // pages made with an older one
    if (old && mc && (old.compareDocumentPosition(mc) & Node.DOCUMENT_POSITION_FOLLOWING)) mc.after(old);  // after <meta charset>
    if (!d.getElementById("gs-fx-boot")) { const s = d.createElement("script"); s.id = "gs-fx-boot"; s.textContent = GSFx.BOOT; const cs = d.head.querySelector("meta[charset]"); cs ? cs.after(s) : d.head.prepend(s); }
    // the helper sits inline at the end of <body> (under 1 KB, no extra request: hero content shows as soon as it can)
    const oldJs = d.getElementById("gs-fx-js"); if (oldJs) oldJs.remove();                 // the earlier separate file
    let run = d.getElementById("gs-fx-run");
    if (!run) { run = d.createElement("script"); run.id = "gs-fx-run"; d.body.appendChild(run); }
    if (run.textContent !== GSFx.RUNTIME) run.textContent = GSFx.RUNTIME;
  }
  // a page holding an Appear effect (set here, or arrived in a shared header / footer) always has what it needs
  I.fxCheck = () => {
    // … and a page needs the script for "When the page is scrolled" and for smooth scrolling (a site switch) too
    const d = E.getDoc(); if (!d || !window.GSFx || !(d.querySelector('[data-gs-fx~="in"], [data-gs-fx~="tx"], [data-gs-fx~="stuck"]') || I.siteMotion().smooth === true)) return;
    const before = d.head.innerHTML.length + d.body.lastElementChild?.outerHTML;
    fxTags();
    if (d.head.innerHTML.length + d.body.lastElementChild?.outerHTML !== before) E.markDirty();
  };

  function unlive(el, prop) {                     // the live preview of a drag / colour wheel goes; the page's own inline style stays
    if (!el || !el._gsLive || !el._gsLive.has(prop)) return;
    el.style.removeProperty(prop); el._gsLive.delete(prop); if (!el.getAttribute("style")) el.removeAttribute("style");
  }
  // ONE row rule for number fields (QA 2026-11-22 B5: the "Use a size" icon sat on top of the next box in Padding / Margin and
  // every narrow field). A field shows its letter, the number, and on hover / while typing the steppers, the unit and the size
  // icon. When it is too narrow for all of that it becomes .nf-tight (less inner space, the number starts right after the
  // letter and nothing moves when the tools show: 2026-12-04), and if even that is too narrow, .nf-tight2 (the steppers
  // step aside: the arrow keys still step), then .nf-tight3 (the size icon sits over the letter's place on hover). Measured, so it follows the panel's width and any field anywhere in the panel.
  let nfRO = null, nfCtx = null;
  const nfText = (inp, s) => { nfCtx = nfCtx || document.createElement("canvas").getContext("2d"); const cs = getComputedStyle(inp); nfCtx.font = cs.fontWeight + " " + cs.fontSize + " " + cs.fontFamily;
    // digits as "0": the input draws tabular figures (every digit as wide as a 0), a canvas cannot (a "1" measured 3px short)
    return Math.ceil(nfCtx.measureText(String(s != null ? s : inp.value || inp.placeholder || "0").replace(/\d/g, "0")).width) + 3; };
  function nfFit(n) {
    if (!n.isConnected) { nfRO && nfRO.unobserve(n); return; }
    const inp = n.querySelector(":scope > input"); if (!inp) return;
    const w = n.getBoundingClientRect().width; if (!w) return;
    const lab = n.querySelector(":scope > b"); if (lab && lab.offsetWidth) n._nfLab = lab.offsetWidth;
    // an icon drawn as the field's ::before (Line height / Letter spacing) takes room like the letter (tester reports 2026-11-23)
    const pre = getComputedStyle(n, "::before"); if (pre.content && pre.content !== "none" && pre.display !== "none" && parseFloat(pre.width)) n._nfPre = parseFloat(pre.width);
    // the widest the unit gets (a tight2 field hides its arrow until hovered: measuring it then would flip the class back)
    const unit = n.querySelector(":scope > select.nf-u, :scope > i"); if (unit && unit.offsetWidth) n._nfU = Math.max(n._nfU || 0, unit.offsetWidth);
    const uw = unit ? n._nfU || 0 : 0;
    const st = n.querySelector(":scope > .nf-st") ? 13 : 0, tk = n.querySelector(":scope > .sz-tk") ? 18 : 0, txt = nfText(inp);
    const parts = (a) => a.filter(Boolean).length;
    // roomy: 9px sides, 6px gaps (the widest panel style); tight: 4px sides, 2px gaps, the letter stays (2026-12-04: nothing
    // moves on hover, so the letter keeps its room); tight2: no steppers either
    const roomy = 20 + (n._nfLab || 0) + (n._nfPre || 0) + txt + st + tk + uw + 6 * (parts([n._nfLab, n._nfPre, 1, st, tk, uw]) - 1);
    const tight = 10 + (n._nfLab || 0) + (n._nfPre || 0) + txt + st + tk + uw + 2 * (parts([n._nfLab, n._nfPre, 1, st, tk, uw]) - 1) + (unit && unit.tagName === "SELECT" ? 6 : 0);
    // tight3 (review 2026-12-04, Radius corners ~50px): even without steppers the letter + the number (an input is at least 2.5ch
    // wide) + the size icon do not fit; the size icon then sits over the letter's place on hover (the letter keeps its room
    // hidden), so the icon stays inside the box and the number still does not move
    // a tight field's input is never narrower than its number (app.css reads --nf-txt instead of a fixed 2.5ch floor)
    n.style.setProperty("--nf-txt", nfText(inp, inp.value || "0") + "px");   // the value only (a long "Mixed (12 · 24)" placeholder may clip)
    const tight2 = 10 + (n._nfLab || 0) + (n._nfPre || 0) + txt + tk + uw + 2 * (parts([n._nfLab, n._nfPre, 1, tk, uw]) - 1) + (unit && unit.tagName === "SELECT" ? 6 : 0);
    n.classList.toggle("nf-tight", w < roomy); n.classList.toggle("nf-tight2", w < tight); n.classList.toggle("nf-tight3", !!tk && !!(n._nfLab || n._nfPre) && w < tight2);
  }
  function nfWatch(box) {
    box.querySelectorAll(".nf").forEach((n) => {
      if (!n.querySelector(":scope > .nf-st, :scope > .sz-tk") || n._nfOn) return; n._nfOn = true;
      if (window.ResizeObserver) { nfRO = nfRO || new ResizeObserver((es) => es.forEach((e) => nfFit(e.target))); nfRO.observe(n); } else nfFit(n);
      const i = n.querySelector(":scope > input"); if (i) i.addEventListener("input", () => nfFit(n));
    });
  }
  function wire(box) {
    // size styles (2026-11-14): a number field can be linked to a named size; sizes-ui.js draws the icon, picker and chip
    if (window.SizesUI && I.el) { try { SizesUI.decorate(box, { ownUp, dev: bp(), el: I.el, keepDevices: sizeKeepDevices }); } catch (e) {} }
    const unitless = new Set(["line-height", "opacity", "grid-template-columns", "z-index"]);
    const typed = (p, raw) => { if (/^\s*var\(--gs-s\d{1,3}\)\s*$/i.test(String(raw))) return String(raw).trim().toLowerCase(); const m = /^\s*(-?[\d.]+)\s*(px|%|vw|vh|em|rem)?\s*$/i.exec(String(raw)); if (m && p === "line-height") return m[1] + (m[2] ? m[2].toLowerCase() : "");
      return m && m[2] && m[2].toLowerCase() !== "px" && !unitless.has(p) ? m[1] + m[2].toLowerCase() : value(p, m ? m[1] : raw); };
    const value = (p, v) => p === "opacity" ? String(Math.max(0, Math.min(100, +v)) / 100) : p === "grid-template-columns" ? `repeat(${Math.max(1, Math.round(+v))}, minmax(0, 1fr))` : unitless.has(p) || v === "auto" ? v : v + "px";
    const NONNEG = /^(width|height|min-width|min-height|max-width|max-height|padding|padding-\w+|gap|row-gap|column-gap|border(-\w+)?-width|border(-[\w-]+)?-radius|font-size|opacity)$/;
    const nudge = (inp, dir, big) => {
      const dec = /\.\d/.test(inp.value || inp.placeholder || "");     // 1.5 or -0.2 step by 0.1, whole numbers by 1
      const whole_ = WHOLE.test(inp.dataset.p || "") && !/[\d.]\s*(%|vw|vh|em|rem)\s*$/i.test(inp.value);   // margin / padding / radius in px: 1 at a time, never 0.1
      const step = whole_ ? 1 : (+inp.dataset.step || (dec ? 0.1 : 1)) * (window.event && window.event.altKey ? 0.1 : 1), min = inp.dataset.min === "" || inp.dataset.min === undefined ? (NONNEG.test(inp.dataset.p || "") ? 0 : -Infinity) : +inp.dataset.min;
      const unit = (/[\d.]\s*(%|vw|vh|em|rem)\s*$/i.exec(inp.value) || [])[1] || "";
      const cur = parseFloat(/^auto$/i.test(inp.value) ? "" : inp.value) || parseFloat(inp.dataset.cur) || parseFloat(inp.placeholder) || 0;
      inp.value = Math.max(min, Math.round((cur + dir * step * (big ? 10 : 1)) * 100) / 100) + unit;
      inp.dispatchEvent(new Event("change"));
    };
    // up/down steppers in every number field (tester report 2026-11-17): shown on hover or while typing, click = 1, Shift = 10;
    // they sit beside the number, before the unit and the "Use a size" icon
    box.querySelectorAll(".nf > input[data-p]").forEach((inp) => {
      if (inp.parentElement.querySelector(".nf-st") || inp.disabled || inp.readOnly) return;
      inp.insertAdjacentHTML("afterend", `<span class="nf-st" aria-hidden="true"><button type="button" tabindex="-1" data-stp="1" title="Up (Shift: 10)"><svg viewBox="0 0 10 6" width="8" height="5"><path d="M1 5l4-4 4 4" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/></svg></button><button type="button" tabindex="-1" data-stp="-1" title="Down (Shift: 10)"><svg viewBox="0 0 10 6" width="8" height="5"><path d="M1 1l4 4 4-4" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/></svg></button></span>`);
      inp.nextElementSibling.querySelectorAll("[data-stp]").forEach((b) => { b.onpointerdown = (e) => e.preventDefault(); b.onclick = (e) => { e.preventDefault(); e.stopPropagation(); nudge(inp, +b.dataset.stp, e.shiftKey); }; });
    });
    nfWatch(box);
    const live = (inp) => { try { I.el.style.setProperty(inp.dataset.p, typed(inp.dataset.p, inp.value), "important"); (I.el._gsLive = I.el._gsLive || new Set()).add(inp.dataset.p); } catch (e) {} };
    box.querySelectorAll("[data-p]").forEach((inp) => {
      inp.onkeydown = (e) => { if (e.key === "ArrowUp" || e.key === "ArrowDown") { e.preventDefault(); nudge(inp, e.key === "ArrowUp" ? 1 : -1, e.shiftKey); } if (e.key === "Enter") inp.blur(); };
      inp.onmouseup = (e) => { if (!inp._sel) { inp.select(); inp._sel = true; e.preventDefault(); } };
      inp.onblur = () => { inp._sel = false; };
      inp.onchange = () => {
        unlive(I.el, inp.dataset.p);
        const p = inp.dataset.p; let v = inp.value.trim().toLowerCase();
        // keep the cursor in this field after the panel redraws, so arrow keys keep working
        const focused = document.activeElement === inp, sel = `[data-p="${p}"]`;
        const reshow = () => I.show(I.el).then(() => { if (!focused) return; const n = $("insp").querySelector(sel); if (n) { n.focus(); const L = n.value.length; try { n.setSelectionRange(L, L); } catch (e) {} } });
        // the pin box, for each picked item on its own: typing a side that isn't pinned pins it instead of the other one; emptying
        // (or Auto on) the only pin of a direction hands it to the other side first, so the item never falls back into the flow
        if (inp.closest(".pinbox") && OPP[p]) {
          const o = OPP[p], at = bp(), set = (x) => Object.entries(x).forEach(([k2, v2]) => setProp(k2, v2)), clearing = v === "" || v === "auto";
          const sw = () => { splitInset(set, at);
            if (clearing && pinnedSide(p) && !pinnedSide(o)) setProp(o, Math.round(pinDist(I.el)[o]) + "px");
            if (!clearing && !pinnedSide(p) && pinnedSide(o)) letGo(set, o, at);
            if (clearing) letGo(set, p, at); };
          if (!fanEach(sw)) sw();
          if (clearing) return reshow();
        }
        // nothing typed → the natural value: Auto for sizes, 0 for spacing
        if (v === "") { if (inp.dataset.empty) v = inp.dataset.empty; else { setProp(p, ""); return reshow(); } }
        if (v !== "auto" && isNaN(parseFloat(v)) && !/^var\(--gs-s\d{1,3}\)$/.test(v)) return reshow();
        { const us = inp.closest(".nf") && inp.closest(".nf").querySelector("[data-u]");          // the unit picked next to the number
          if (us && /^-?[\d.]+$/.test(v) && !(p === "line-height" && us.value === "em") && !(us.value === "px" && p !== "line-height")) v = v + us.value; }
        if (WHOLE.test(p)) v = whole(v);
        if (p === "z-index" && v !== "" && cs().position === "static") setProp("position", "relative");   // z-index only works on a placed box
        if (/^padding(-left|-right)?$/.test(p)) {         // a section's side space lives in its inner box: moved to the section first
          const g = gutterBox(I.el);
          if (g) gutterToSection(g, p === "padding-left" ? ["right"] : p === "padding-right" ? ["left"] : []);
        }
        { const spread = () => {          // one corner changed: the other three keep how they look, on each box picked
        if (/^border-(top|bottom)-(left|right)-radius$/.test(p) && own("border-radius")) {
          const all = quad(own("border-radius")); CORNERS.forEach((x, i) => { if (`border-${x}-radius` !== p && own(`border-${x}-radius`) === undefined) setProp(`border-${x}-radius`, all[i]); });
        }
        if (/^border-(top|bottom)-(left|right)-radius$/.test(p) && !own("border-radius")) {      // corners from the design's own CSS: the other three keep how they look
          const c0 = cs(); CORNERS.forEach((x) => { if (`border-${x}-radius` !== p && own(`border-${x}-radius`) === undefined) setProp(`border-${x}-radius`, c0[ckey(x)] || "0px"); });
        }
          }; if (!fanEach(spread)) spread(); }
        if (/^padding-/.test(p) && own("padding")) {        // one side changed after "All sides": the other three keep that value
          const all = quad(own("padding")); ["top", "right", "bottom", "left"].forEach((sd, i) => { if ("padding-" + sd !== p && own("padding-" + sd) === undefined) setProp("padding-" + sd, all[i]); });
        }
        setProp(p, v === "auto" ? "auto" : typed(p, v));
        if (p === "max-width") widenForMax(v === "auto" ? "" : typed(p, v));
        if (p === "max-width") widenForMax(v === "auto" ? "" : typed(p, v));
        if (p === "padding") ["top", "right", "bottom", "left"].forEach((s) => setProp("padding-" + s, ""));
        if (/^padding-/.test(p)) setProp("padding", "");
        if (p === "border-width" && !/^(dashed|dotted|double)$/.test(own("border-style") || "")) setProp("border-style", "solid");
        if (p === "border-radius") CORNERS.forEach((x) => setProp(`border-${x}-radius`, ""));
        if (/^border-(top|bottom)-(left|right)-radius$/.test(p)) setProp("border-radius", "");
        { const m = /^border-(top|right|bottom|left)-width$/.exec(p); if (m && !/^(dashed|dotted|double)$/.test(own(`border-${m[1]}-style`) || own("border-style") || "")) setProp(`border-${m[1]}-style`, "solid"); }
        reshow();
      };
    });
    // a unit picker (font size px / em / rem, line height em / px / %, letter spacing px / em): the value is converted, so the text
    // stays the same size and only the unit changes (feedback 2026-11-10)
    box.querySelectorAll("[data-u]").forEach((us) => us.onchange = () => {
      const p = us.dataset.u, c = cs(), fs = parseFloat(c.fontSize) || 16, u = us.value, r2 = (x) => Math.round(x * 100) / 100;
      const pfs = parseFloat(E.getDoc().defaultView.getComputedStyle(I.el.parentElement || I.el).fontSize) || 16;
      let v = "";
      if (p === "font-size") v = u === "px" ? Math.round(fs) + "px" : u === "rem" ? r2(fs / 16) + "rem" : r2(fs / pfs) + "em";
      else if (p === "line-height") { const lpx = c.lineHeight === "normal" ? fs * 1.2 : parseFloat(c.lineHeight); v = u === "px" ? Math.round(lpx) + "px" : u === "%" ? Math.round(lpx / fs * 100) + "%" : String(r2(lpx / fs)); }
      else if (p === "letter-spacing") { const ls = c.letterSpacing === "normal" ? 0 : parseFloat(c.letterSpacing); v = u === "em" ? r2(ls / fs * 100) / 100 + "em" : r2(ls) + "px"; }
      if (v) { setProp(p, v); I.show(I.el); }
    });
    // drag a row's label left/right to change its value, like Framer
    box.querySelectorAll("[data-scrub]").forEach((lab) => {
      lab.onpointerdown = (e) => {
        const inp = box.querySelector(`[data-p="${lab.dataset.scrub}"]`); if (!inp) return;
        e.preventDefault(); lab.setPointerCapture(e.pointerId); document.body.classList.add("scrubbing");
        const x0 = e.clientX, v0 = parseFloat(/^auto$/i.test(inp.value) ? "" : inp.value) || parseFloat(inp.dataset.cur) || parseFloat(inp.placeholder) || 0, step = +inp.dataset.step || 1, min = inp.dataset.min === "" ? -Infinity : +inp.dataset.min;
        const unit = (/[\d.]\s*(%|vw|vh|em|rem)\s*$/i.exec(inp.value) || [])[1] || "";
        lab.onpointermove = (m) => { inp.value = Math.max(min, Math.round((v0 + Math.round((m.clientX - x0) / 3) * step) * 100) / 100) + unit; live(inp); };
        lab.onpointerup = () => { lab.onpointermove = null; document.body.classList.remove("scrubbing"); inp.dispatchEvent(new Event("change")); };
      };
    });
    box.querySelectorAll("[data-s]").forEach((sel) => sel.onchange = () => sel.dataset.s === "__tag" ? retag(sel.value) : sel.dataset.s === "__ts" ? useStyle(sel.value) : sel.dataset.s === "__pos" ? (setPosition(sel.value), I.show(I.el)) : sel.dataset.s.startsWith("__cms:") ? E.cmsConnect(I.el, sel.dataset.s.slice(6), sel.value) : sel.dataset.s.startsWith("__size:") ? (setSize(sel.dataset.s.slice(7), sel.value), I.show(I.el)) : (setProp(sel.dataset.s, sel.value), I.show(I.el)));
    box.querySelectorAll("[data-cmsl]").forEach((x) => x.onchange = () => E.cmsListSet(I.el, x.dataset.cmsl, x.value.trim()));
    { const lb = box.querySelector("[data-lfopen]"), el_ = I.el; if (lb) lb.onclick = () => openFilters(lb, el_);
      if (lfPop && lfPop._box !== I.el) closeFilters(); else if (lfPop && lb) lfPop._btn = lb; }
    box.querySelectorAll("[data-pin]").forEach((b) => b.onclick = () => { if (!I.el) return; E.markStep && E.markStep(); togglePin(b.dataset.pin); I.show(I.el); });
    { const pb = box.querySelector("[data-posback]"); if (pb) pb.onclick = () => { ["top", "right", "bottom", "left", "inset"].forEach((k) => setProp(k, "")); I.show(I.el); }; }
    box.querySelectorAll("[data-bside]").forEach((b) => b.onclick = () => { if (I.el) I.el._gsBside = b.dataset.bside; I.show(I.el); });
    ddWire(box, "data-bstdd", (v, key) => { const [sp, wp] = String(key).split("|"); if (v === "none") { setProp(sp, "none"); return I.show(I.el); }
      const w = parseFloat(own(wp) || "") || parseFloat(cs()[wp === "border-width" ? "borderTopWidth" : "border" + wp.split("-")[1][0].toUpperCase() + wp.split("-")[1].slice(1) + "Width"]) || 0;
      if (!w) setProp(wp, v === "double" ? "3px" : "1px"); else if (v === "double" && w < 3) setProp(wp, "3px");
      setProp(sp, v); I.show(I.el); });
    box.querySelectorAll("[data-bstyle]").forEach((b) => b.onclick = () => { const v = b.dataset.bstyle, wp = b.dataset.bwp;
      const w = parseFloat(own(wp) || "") || parseFloat(cs()[wp === "border-width" ? "borderTopWidth" : "border" + wp.split("-")[1][0].toUpperCase() + wp.split("-")[1].slice(1) + "Width"]) || 0;
      if (!w) setProp(wp, v === "double" ? "3px" : "1px"); else if (v === "double" && w < 3) setProp(wp, "3px");
      setProp(b.dataset.bsp, v); I.show(I.el); });
    box.querySelectorAll("[data-cop]").forEach((inp) => {
      const prop = inp.dataset.cop;
      const put = (n, keepFocus) => { const a = Math.max(0, Math.min(100, Math.round(n))) / 100;
        // several picked: each keeps its own colour, only the opacity changes
        const one = () => { const o = String(own(prop) || ""), base = /^(var\(|color-mix\(|#|rgba?\(|hsla?\()/i.test(o.trim()) ? o : cs()[colorKey(prop)];
          setProp(prop, withAlpha(base, a)); };
        if (!fanEach(one)) one();
        if (prop === "color" && iconOf(I.el) && currentColorize(iconOf(I.el))) E.markDirty();
        I.show(I.el).then(() => { if (!keepFocus) return; const n2 = $("insp").querySelector(`[data-cop="${prop}"]`); if (n2) { n2.focus(); n2.select(); } }); };
      inp.onchange = () => { const n = parseFloat(inp.value); put(isNaN(n) ? 100 : n, false); };
      inp.onkeydown = (e) => { if (e.key === "Enter") inp.blur();
        if (e.key === "ArrowUp" || e.key === "ArrowDown") { e.preventDefault(); put((parseFloat(inp.value) || 0) + (e.key === "ArrowUp" ? 1 : -1) * (e.shiftKey ? 10 : 1), true); } };
      inp.onmouseup = (e) => { if (!inp._sel) { inp.select(); inp._sel = true; e.preventDefault(); } }; inp.onblur = () => { inp._sel = false; };
    });
    box.querySelectorAll("[data-cx]").forEach((b) => b.onclick = (e) => { e.stopPropagation(); const prop = b.dataset.cx;
      // a gradient or picture fill goes too, leaving no fill (a tester 2026-11-18 #4)
      if (prop === "background-color" && fillKind(cs().backgroundImage) !== "solid") setProp("background-image", "none");
      setProp(prop, "transparent"); if (prop === "color" && iconOf(I.el) && currentColorize(iconOf(I.el))) E.markDirty(); I.show(I.el); });
    box.querySelectorAll("[data-crtg]").forEach((b) => b.onclick = (e) => { e.stopPropagation(); if (I.el) I.el._gsCopen = !I.el._gsCopen; I.show(I.el); });
    box.querySelectorAll("[data-cside]").forEach((b) => b.onclick = () => { if (I.el) I.el._gsCside = b.dataset.cside; I.show(I.el); });   // which corner the Corners row edits
    box.querySelectorAll("[data-sg]").forEach((b) => b.onclick = () => { b.dataset.sg === "__type" ? setType(b.dataset.v) : setProp(b.dataset.sg, b.dataset.v); I.show(I.el); });
    // the gap slider moves the page live and keeps the number beside it in step
    box.querySelectorAll("[data-rng]").forEach((r) => {
      const num = box.querySelector(`[data-p="${r.dataset.rng}"]`);
      r.oninput = () => { if (num) num.value = r.value; setProp(r.dataset.rng, r.value + "px"); };
      r.onchange = () => I.show(I.el);
    });
    const ptg = box.querySelector("[data-pdtg]"); if (ptg) ptg.onclick = () => { I.pdOpenEl = I.el; I.pdOpenVal = !ptg.classList.contains("on"); I.show(I.el); };
    const mtg = box.querySelector("[data-mgtg]"); if (mtg) mtg.onclick = () => { I.mgOpenEl = I.el; I.mgOpenVal = !mtg.classList.contains("on"); I.show(I.el); };
    // "Use Gap only": the items' own spaces go, the Gap (as shown) sets every space — the same path as typing a Gap
    const gfx = box.querySelector("[data-gapfix]"); if (gfx) gfx.onclick = () => { const g = box.querySelector('[data-p="gap"]') || box.querySelector('[data-p="row-gap"]');
      setProp(g ? g.dataset.p : "gap", ((g && parseFloat(g.value)) || 0) + "px"); I.show(I.el); };
    const gtg = box.querySelector("[data-gaptg]"); if (gtg) gtg.onclick = () => { I.gapOpenEl = I.el; I.gapOpenVal = !gtg.classList.contains("on");
      // linking again: one Gap (the X one) for both directions
      if (!I.gapOpenVal) { const cg = box.querySelector('[data-p="column-gap"]'); setProp("gap", ((cg && parseFloat(cg.value)) || 0) + "px"); }
      I.show(I.el); };
    const ctr = box.querySelector("[data-center]");
    if (ctr) ctr.onclick = () => { setProp("margin-left", "auto"); setProp("margin-right", "auto"); I.show(I.el); };
    // font: every Google font, searchable; the site's own fonts first
    const pf = $("pFont");
    if (pf) pf.onclick = () => FontPick.open(pf, { theme: themeFonts(), allowDefault: true, current: (own("font-family") || "").split(",")[0].replace(/"/g, ""),
      onPick: (v, fam) => { if (!v) setProp("font-family", ""); else if (v.startsWith("var(")) setProp("font-family", v); else { FontPick.load(E.getDoc(), fam); setProp("font-family", FontPick.stack(fam)); } I.show(I.el); },
      onEditTheme: async (val, fam) => {                    // a theme font swapped from here: every text using it follows
        const name = /^var\((--[\w-]+)\)$/.exec(val); if (!name || !E.saveThemeVars) return;
        FontPick.load(E.getDoc(), fam);
        const r = await E.saveThemeVars({ [name[1]]: FontPick.stack(fam) });
        if (r.error) return window.gsAlert && gsAlert(r.error === "ai_busy" ? "The AI is working on your site. Try again when it's done." : "Couldn't change the font. Please try again.");
        if (window.toast) toast(`${I.themeLabel(name[1])} is now ${fam}, everywhere on your site.`); if (I.el) I.show(I.el);
      } });
    // colour field → the site's theme colours (stay linked), a custom colour, or none
    box.querySelectorAll("[data-cf]").forEach((b) => b.onclick = (e) => {
      e.stopPropagation();
      if (b.dataset.cf === "color" && E.wordsWrap && E.typing && E.typing()) {     // highlighted words: their own colour
        const was = I.el, sp = E.wordsWrap(was);  // (the wrap draws the panel for the words; the picker opens once that has settled)
        if (sp && sp !== was) { setTimeout(() => I.show(sp).then(() => { const nb = $("insp").querySelector('[data-cf="color"]'); if (nb) nb.click(); }), 80); return; }
      }
      const pop = $("cpop"), prop = b.dataset.cf, ownv = own(prop) || "";
      if (!pop.hidden && pop.dataset.for === prop) { pop.hidden = true; return; }
      pop.dataset.for = prop;
      if (prop === "background-color") { const r = b.getBoundingClientRect(), pr = box.getBoundingClientRect(); pop.style.top = (r.bottom - pr.top + box.scrollTop + 6) + "px"; pop.hidden = false; pop._anchorTop = r.top; return fillPop(pop, fillKind(cs().backgroundImage)); }
      pop.classList.remove("cpop-fill"); pop._text = false;
      if (prop === "color" && isText(I.el) && !iconOf(I.el)) {          // text: Solid | Gradient
        if (textGrad()) { pop._text = true; pop._anchorTop = b.getBoundingClientRect().top; pop.hidden = false; return fillPop(pop, "gradient"); }
      }
      const cur0 = toHex(cs()[prop === "color" ? "color" : prop === "border-color" ? "borderTopColor" : /^border-\w+-color$/.test(prop) ? prop.replace(/-(\w)/g, (m, x) => x.toUpperCase()) : prop]);
      pop.innerHTML = `${prop === "color" && isText(I.el) && !iconOf(I.el) ? `<div class="fp-tabs" role="tablist"><button type="button" role="tab" class="on" aria-selected="true">Solid</button><button type="button" role="tab" data-tgrad aria-selected="false">Gradient</button></div>` : ""}<div class="cpk-host"><input type="color" data-native hidden value="${cur0 || "#3b82f6"}"></div>${alphaBar(prop)}${themeHead()}<div class="cgrid">${swatchesOrdered().map((x) => `<button data-sw="${prop}" data-v="var(${x.name})" class="${ownv.includes(x.name) ? "on" : ""}"><i style="background:${x.hex}"></i><span>${esc(x.label)}</span></button>`).join("")}</div>
        <div class="cfoot">
        <button data-sw="${prop}" data-v="transparent">None</button><button data-sw="${prop}" data-v="">Reset</button></div>`;
      const r = b.getBoundingClientRect(), pr = box.getBoundingClientRect();
      pop.style.top = (r.bottom - pr.top + box.scrollTop + 6) + "px"; pop.hidden = false; pop._anchorTop = r.top;
      const fixIcon = () => { const sv = prop === "color" && iconOf(I.el); if (sv && currentColorize(sv)) E.markDirty(); };
      pop.querySelectorAll("[data-sw]").forEach((x) => x.onclick = () => { setProp(prop, keepAlpha(prop, x.dataset.v)); fixIcon(); pop.hidden = true; I.show(I.el); });
      const ci = pop.querySelector(".cpk-host input[type=color]");
      const tg = pop.querySelector("[data-tgrad]");
      if (tg) tg.onclick = (e) => { e.stopPropagation(); pop._text = true; fillPop(pop, "gradient"); };
      if (window.gsColorPicker && gsColorPicker.inline) gsColorPicker.inline(pop.querySelector(".cpk-host"), ci);
      wireAlpha(pop, prop, I.el); wireNewStyle(pop, prop, I.el, () => { pop.hidden = true; I.show(I.el).then(() => { const x = $("insp").querySelector(`[data-cf="${prop}"]`); if (x) x.click(); }); });
      floatPop(pop);
      ci.oninput = () => { I.el.style.setProperty(prop, withAlpha(ci.value, winAlpha(pop, prop)), "important"); (I.el._gsLive = I.el._gsLive || new Set()).add(prop); paintField(prop); };
      ci.onchange = () => { const a = winAlpha(pop, prop); unlive(I.el, prop); setProp(prop, withAlpha(ci.value, a)); fixIcon(); if (pop._alphaPaint) pop._alphaPaint(a); paintField(prop); pop.querySelectorAll(".cgrid button.on").forEach((x) => x.classList.remove("on")); };   // stays open: keep adjusting
    });
    box.onclick = (e) => { const pop = $("cpop"); if (pop && !pop.hidden && !e.target.closest("#cpop") && !e.target.closest("[data-cf]")) { pop.hidden = true; pop.classList.remove("cpop-fill"); gradLine(null); if (pop.dataset.for === "background-color") I.show(I.el); } };
    box.querySelectorAll("[data-reset]").forEach((b) => {
      b.onpointerdown = (e) => e.stopPropagation();
      b.onclick = (e) => { e.stopPropagation(); b.dataset.reset.split(",").forEach((p) => setProp(p, "")); I.show(I.el); };
    });
    // G3 phase 1: the "Changed on" chips show / clear another device (a field's dot: one listener for the whole page, below)
    box.querySelectorAll("[data-devgo]").forEach((b) => b.onclick = (e) => { e.stopPropagation(); if (E.devGo) E.devGo(b.dataset.devgo); });
    box.querySelectorAll("[data-devclr]").forEach((b) => b.onclick = (e) => { e.stopPropagation(); clearDev(b.dataset.devclr); I.show(I.el); });
    wireLink(box); wireMedia(box); wireText();
    box.querySelectorAll("[data-stx]").forEach((b) => b.onclick = () => E.setState(+b.dataset.stx, +b.dataset.sti));
    if ($("pReset")) $("pReset").onclick = async () => { const id = eid(false);
      const word = I.el && I.el.tagName === "A" && !/btn|button/i.test(I.el.className) ? "links" : "buttons";
      if (id && id.startsWith("hg-") && I.edits[id] && I.edits[id].hover) {
        if (!await gsConfirm(`This resets the hover look of all ${hovCount(I.edits[id].hovSel)} ${word} like this one on your site.`, { title: "Reset the hover for all of them?", yes: "Reset all", danger: true })) return;
        delete I.edits[id]; liveStyle(); persist(); E.markDirty(); hovPreview(); return I.show(I.el);
      }
      if (id && I.edits[id]) { if (own("--gs-fold")) unfold(); delete I.edits[id][bp()];
        if (I.edits[id].deco) Object.values(I.edits[id].deco).forEach((w) => { if (w) delete w[bp()]; });      // its decorations too
        liveStyle(); persist(); } I.show(I.el); };
    if ($("pParent")) $("pParent").onclick = () => { const p = I.el.parentElement; if (p && p !== E.getDoc().body) E.select(p); };
  }

  // ---------- links: buttons, text and images can point to a page, a section or any web address ----------
  // the link around this element, or one we put inside a text element (it holds all of its words)
  const linkOf = (el) => el.closest("a") || (el.children.length === 1 && el.firstElementChild.tagName === "A" && el.firstElementChild.textContent.trim() === el.textContent.trim() ? el.firstElementChild : null);
  // a Stack / card can be a link too (Editor feedback 2026-11-14 #6): the whole box becomes the link — never a section, and
  // never a box holding its own links, buttons or form fields (a link can't hold those)
  const boxLinkable = (el) => !!el && /^(DIV|ARTICLE|LI|FIGURE|ASIDE)$/.test(el.tagName) && !el.hasAttribute("data-gs-section") && !(E.topSections && E.topSections().includes(el))
    && el.parentElement && el.parentElement !== E.getDoc().body && !el.querySelector("a,button,input,select,textarea,form,iframe,video,[data-gs-video],[data-gs-faq],[data-gs-slider]") && !el.closest("a,button");
  const linkable = (el) => !!linkOf(el) || el.tagName === "IMG" || (isText(el) && !el.querySelector("div,section,ul,ol,table") && !el.hasAttribute("data-gs-section")) || boxLinkable(el);
  function linkPanel(el) {
    const a = linkOf(el), href = a ? a.getAttribute("href") || "" : "", pages = (E.files && E.files.pages) || [];
    const secs = [...E.getDoc().querySelectorAll("[id]")].filter((x) => /^(SECTION|HEADER|FOOTER|DIV|MAIN|ARTICLE)$/.test(x.tagName) && !x.hasAttribute("data-gs-pop") && x.closest("body > *") && (x.parentElement === E.getDoc().body || x.hasAttribute("data-gs-section") || x.tagName === "SECTION"));
    const pops = window.PopupUI ? PopupUI.list(E.getDoc()) : [];             // popups on this page (media-ui.js): a link opens one
    // CMS item pages (2026-11-17, like Framer / Webflow): a card in a CMS list links to its own item's page; an item
    // page links to the next / previous item; anywhere, a link can go to one exact item, grouped by its collection
    const cms = E.cms || {}, ctx = E.cmsCtx ? E.cmsCtx(a || el) : null, cc = ctx && cms[ctx.coll];
    const tie = a ? a.getAttribute("data-gs-link") : null;
    const cmsOpts = [];
    if (ctx && ctx.copy && cc) cmsOpts.push({ v: "__item", g: cc.label || ctx.coll, k: "cms", l: "This item's page", s: cc.path ? "Each card opens its own item's page" : "Gives every item its own page first" });
    if (ctx && ctx.page && cc && cc.path) cmsOpts.push({ v: "__next", g: cc.label || ctx.coll, k: "cms", l: "Next item", s: "The page of the item after this one" }, { v: "__prev", g: cc.label || ctx.coll, k: "cms", l: "Previous item", s: "The page of the item before this one" });
    const tOf = (c) => { const tf = (c.fields || []).find((f) => /^(title|name|heading)$/.test(f.name)) || (c.fields || []).find((f) => (f.type || "text") === "text"); return (it) => String((tf && it[tf.name]) || it.slug); };
    const itemOpts = [];
    for (const [n, c] of Object.entries(cms)) {
      if (!c.path) continue; const t = tOf(c);
      for (const it of c.items || []) { const pg = it.slug && c.path.replace("{slug}", it.slug); if (!pg || it._draft || !pages.includes(pg)) continue;
        itemOpts.push({ v: pg, g: c.label || n, k: "cms", l: t(it), s: "/" + pg.replace(/\.html$/, "") }); }
    }
    const inItems = new Set(itemOpts.map((o) => o.v));
    // grouped choices with real names (2026-10-22: "Section · Section" ×10 told nobody where a link goes)
    const opts = [{ v: "", g: "", k: "none", l: "No link" }, ...cmsOpts,
      ...pages.filter((p) => !inItems.has(p)).map((p) => ({ v: p, g: "Pages", k: "page", l: pageName(p), s: p === "index.html" ? "/" : "/" + p.replace(/\.html$/, "") })),
      ...secs.map((x) => ({ v: "#" + x.id, g: "On this page", k: "sec", ...secLabel(x) })),
      ...pops.map((x) => ({ v: "#" + x.id, g: "Popups", k: "pop", l: x.name, s: "Opens over the page" })),
      ...itemOpts.map((o) => Object.assign(o, { g: o.g + " pages" })),
      { v: "__url", g: "Other", k: "url", l: "Web address", s: "A website, email or phone" }];
    const rh = E.rootOf ? E.rootOf(href) : href, special = tie === "" ? "__item" : tie === "next" ? "__next" : tie === "prev" ? "__prev" : "";
    const known = opts.some((o) => o.v && o.v !== "__url" && (o.v === href || o.v === rh)), cur = I.wantUrl === el ? "__url" : special && opts.some((o) => o.v === special) ? special : !href ? "" : known ? (opts.some((o) => o.v === href) ? href : rh) : "__url";
    const newTab = a && a.getAttribute("target") === "_blank", now = opts.find((o) => o.v === cur) || opts[0];
    I.linkOpts = opts; I.linkCur = cur;
    return `<section class="pg"><h4><span>Link</span>${window.CompSync ? CompSync.btn(el, "link") : ""}${a ? `<button class="rs" data-unlink title="Remove link">${IC.reset}</button>` : ""}</h4>${window.CompSync ? CompSync.note(el, "link") : ""}
      ${row("Link to", `<button class="lpick${cur ? "" : " none"}" id="lnTo" type="button" aria-haspopup="listbox">${LIC[now.k]}<span>${esc(cur === "__url" && href ? href.replace(/^https?:\/\//, "").replace(/^mailto:|^tel:/, "") : now.l)}</span>${IC.chev}</button>`)}
      ${cur === "__url" ? row("Address", `<label class="nf"><input id="lnUrl" value="${esc(href)}" placeholder="https://… or mailto:…" spellcheck="false"></label>`) : ""}
      ${a ? row("Open in", seg("__tab", [["", "Same tab"], ["_blank", "New tab"]], newTab ? "_blank" : "")) : ""}</section>`;
  }
  const pageName = (p) => p === "index.html" ? "Home" : p.replace(/\.html$/, "").split("/").pop().replace(/[-_]+/g, " ").replace(/^./, (c) => c.toUpperCase());
  const human = (t) => String(t || "").replace(/[-_]+/g, " ").trim().replace(/^./, (c) => c.toUpperCase());
  // a section's name: what the site calls it (data-gs-section / id), with its heading as the hint
  function secLabel(x) {
    const h = x.querySelector("h1, h2, h3"), head = h ? h.textContent.replace(/\s+/g, " ").trim() : "";
    const tag = x.getAttribute("data-gs-section") || x.getAttribute("data-review") || x.id;
    const l = x.tagName === "HEADER" ? "Header" : x.tagName === "FOOTER" ? "Footer" : human(tag) || head.split(" ").slice(0, 4).join(" ") || "Section";
    return { l, s: head && head.toLowerCase() !== l.toLowerCase() ? (head.length > 46 ? head.slice(0, 44) + "…" : head) : "" };
  }
  const LIC = {
    cms: ICON('<ellipse cx="12" cy="5.5" rx="8" ry="3" stroke="currentColor" stroke-width="1.5"/><path d="M4 5.5V12c0 1.66 3.58 3 8 3s8-1.34 8-3V5.5M4 12v6.5c0 1.66 3.58 3 8 3s8-1.34 8-3V12" stroke="currentColor" stroke-width="1.5"/>'),
    pop: ICON('<rect x="3" y="5" width="18" height="14" rx="3" stroke="currentColor" stroke-width="1.5"/><rect x="7" y="9" width="10" height="6" rx="1.5" stroke="currentColor" stroke-width="1.5"/>'),
    none: ICON('<path d="M5.25 5L19.25 19" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="1.5"/><path d="M22.25 12C22.25 6.47715 17.7728 2 12.25 2C6.72715 2 2.25 6.47715 2.25 12C2.25 17.5228 6.72715 22 12.25 22C17.7728 22 22.25 17.5228 22.25 12Z" stroke="currentColor" stroke-width="1.5"/>'), page: ICON('<path d="M8 7L16 7" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="1.5"/><path d="M8 11L12 11" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="1.5"/><path d="M13 21.5V21C13 18.1716 13 16.7574 13.8787 15.8787C14.7574 15 16.1716 15 19 15H19.5M20 13.3431V10C20 6.22876 20 4.34315 18.8284 3.17157C17.6569 2 15.7712 2 12 2C8.22877 2 6.34315 2 5.17157 3.17157C4 4.34314 4 6.22876 4 10L4 14.5442C4 17.7892 4 19.4117 4.88607 20.5107C5.06508 20.7327 5.26731 20.9349 5.48933 21.1139C6.58831 22 8.21082 22 11.4558 22C12.1614 22 12.5141 22 12.8372 21.886C12.9044 21.8623 12.9702 21.835 13.0345 21.8043C13.3436 21.6564 13.593 21.407 14.0919 20.9081L18.8284 16.1716C19.4065 15.5935 19.6955 15.3045 19.8478 14.9369C20 14.5694 20 14.1606 20 13.3431Z" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="1.5"/>'),
    sec: ICON('<path d="M14 21L18 3" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="1.5"/><path d="M6 21L10 3" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="1.5"/><path d="M5 8H21" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="1.5"/><path d="M3 16H19" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="1.5"/>'), url: ICON('<circle cx="12" cy="12" r="10" stroke="currentColor" stroke-width="1.5"/><path d="M8 12C8 18 12 22 12 22C12 22 16 18 16 12C16 6 12 2 12 2C12 2 8 6 8 12Z" stroke="currentColor" stroke-linejoin="round" stroke-width="1.5"/><path d="M21 15H3" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="1.5"/><path d="M21 9H3" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="1.5"/>'),
  };
  // the picker: a popover under the field, grouped, searchable when long, arrow keys + Enter + Esc
  function linkMenu(btn, onPick) {
    closeLinkMenu();
    const opts = I.linkOpts || [], cur = I.linkCur, long = opts.length > 9;
    const m = document.createElement("div"); m.className = "lmenu"; m.id = "lnMenu"; m.setAttribute("role", "listbox");
    m.innerHTML = (long ? `<div class="lm-search">${ICON('<path d="M17 17L21 21" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="1.5"/><path d="M19 11C19 6.58172 15.4183 3 11 3C6.58172 3 3 6.58172 3 11C3 15.4183 6.58172 19 11 19C15.4183 19 19 15.4183 19 11Z" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="1.5"/>')}<input placeholder="Find a page or section" spellcheck="false" autocomplete="off"></div>` : "") + `<div class="lm-list"></div>`;
    document.body.appendChild(m);
    const r = btn.getBoundingClientRect(), w = Math.max(r.width, 260), maxH = Math.min(420, innerHeight - 24);
    m.style.width = w + "px"; m.style.left = Math.max(10, Math.min(r.right - w, innerWidth - w - 10)) + "px";
    m.style.maxHeight = maxH + "px"; m.style.top = (r.bottom + 6 + maxH > innerHeight ? Math.max(10, r.top - 6 - Math.min(maxH, 60 + opts.length * 44)) : r.bottom + 6) + "px";
    const list = m.querySelector(".lm-list"), q = m.querySelector("input"); let shown = [], at = 0;
    const draw = () => {
      const t = (q && q.value.trim().toLowerCase()) || "";
      shown = opts.filter((o) => !t || (o.l + " " + (o.s || "")).toLowerCase().includes(t));
      let g = null;
      list.innerHTML = shown.map((o, i) => {
        const hd = o.g !== g && o.g ? `<p class="lm-g">${esc(o.g)}</p>` : ""; g = o.g;
        return hd + `<button type="button" role="option" data-i="${i}" class="lm-o${o.v === cur ? " on" : ""}${i === at ? " at" : ""}">${LIC[o.k]}<span><b>${esc(o.l)}</b>${o.s ? `<em>${esc(o.s)}</em>` : ""}</span>${o.v === cur ? ICON('<path d="M5 14L8.5 17.5L19 6.5" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="1.5"/>') : ""}</button>`;
      }).join("") || `<p class="lm-none">Nothing called "${esc(q.value)}"</p>`;
    };
    const pick = (i) => { const o = shown[i]; if (!o) return; closeLinkMenu(); onPick(o.v); };
    at = Math.max(0, opts.findIndex((o) => o.v === cur)); draw();
    list.onclick = (e) => { const b = e.target.closest("[data-i]"); if (b) pick(+b.dataset.i); };
    list.onmousemove = (e) => { const b = e.target.closest("[data-i]"); if (b && +b.dataset.i !== at) { at = +b.dataset.i; list.querySelectorAll(".lm-o").forEach((x) => x.classList.toggle("at", +x.dataset.i === at)); } };
    const key = (e) => {
      if (e.key === "Escape") { closeLinkMenu(); btn.focus(); }
      else if (e.key === "ArrowDown" || e.key === "ArrowUp") { e.preventDefault(); at = (at + (e.key === "ArrowDown" ? 1 : -1) + shown.length) % shown.length; draw(); const o = list.querySelector(".lm-o.at"); if (o) o.scrollIntoView({ block: "nearest" }); }
      else if (e.key === "Enter") { e.preventDefault(); pick(at); }
    };
    m.addEventListener("keydown", key);
    if (q) { q.oninput = () => { at = 0; draw(); }; setTimeout(() => q.focus(), 20); } else { m.tabIndex = -1; setTimeout(() => m.focus(), 20); }
    const sel = list.querySelector(".lm-o.on"); if (sel) sel.scrollIntoView({ block: "nearest" });
    setTimeout(() => document.addEventListener("pointerdown", I._lmOff = (e) => { if (!m.contains(e.target) && e.target !== btn && !btn.contains(e.target)) closeLinkMenu(); }), 0);
  }
  function closeLinkMenu() { const m = $("lnMenu"); if (m) m.remove(); if (I._lmOff) { document.removeEventListener("pointerdown", I._lmOff); I._lmOff = null; } }
  function setLink(href, tab, keepTie) {
    if (href && !safeUrl(href)) { gsAlert("That link can't be used. Use a page, an https:// address, an email or a phone number."); return; }
    const d = E.getDoc(); let el = I.el, a = linkOf(el);
    if (a && !keepTie && tab === undefined && a.hasAttribute("data-gs-link")) a.removeAttribute("data-gs-link");   // a page picked by hand: no CMS tie left to overwrite it
    if (!href) {                                   // remove the link, keep the look
      if (!a) return;
      if (a === el && a.hasAttribute("data-gs-boxlink")) {          // a linked Stack goes back to a plain box
        const n = d.createElement("div"); for (const x of a.attributes) if (!/^(href|target|rel|data-gs-boxlink)$/.test(x.name)) n.setAttribute(x.name, x.value);
        n.style.removeProperty("color"); n.style.removeProperty("text-decoration"); if (!n.getAttribute("style")) n.removeAttribute("style");
        n.innerHTML = a.innerHTML; a.replaceWith(n); el = n; E.markDirty(); return E.select(el);
      }
      if (a === el) { const n = d.createElement("span"); for (const x of a.attributes) if (!/^(href|target|rel)$/.test(x.name)) n.setAttribute(x.name, x.value); n.innerHTML = a.innerHTML; a.replaceWith(n); el = n; }
      else a.replaceWith(...a.childNodes);
    } else {
      if (!a) {
        if (el.tagName === "BUTTON") { a = d.createElement("a"); for (const x of el.attributes) if (x.name !== "type") a.setAttribute(x.name, x.value); a.innerHTML = el.innerHTML; el.replaceWith(a); el = a; }
        else if (el.tagName === "IMG") { a = d.createElement("a"); el.replaceWith(a); a.appendChild(el); }
        else if (boxLinkable(el)) {               // the whole box becomes the link, looking just as it did
          const w = d.defaultView, disp = w.getComputedStyle(el).display;
          a = d.createElement("a"); for (const x of el.attributes) a.setAttribute(x.name, x.value); a.setAttribute("data-gs-boxlink", "");
          a.style.setProperty("color", "inherit"); a.style.setProperty("text-decoration", "none");
          a.innerHTML = el.innerHTML; el.replaceWith(a); el = a;
          if (w.getComputedStyle(a).display !== disp) I.setFor(a, { display: disp }, true);
        }
        else if (el.hasAttribute("data-gs-field") || el.hasAttribute("data-gs-near") || el.hasAttribute("data-gs-count")) {
          // a text that shows a CMS field (a card's title): the link goes around it, not inside — the CMS writes the field's
          // words into the text, which would wipe a link inside it on the next build (2026-11-17)
          const disp = d.defaultView.getComputedStyle(el).display;
          a = d.createElement("a"); a.style.cssText = `display:${/^inline/.test(disp) ? "inline" : "block"};color:inherit;text-decoration:none`; el.replaceWith(a); a.appendChild(el);
        }
        else { a = d.createElement("a"); a.style.cssText = "color:inherit;text-decoration:inherit"; a.append(...el.childNodes); el.appendChild(a); }
      }
      a.setAttribute("href", href);
      if (tab !== undefined) { if (tab) { a.setAttribute("target", "_blank"); a.setAttribute("rel", "noopener"); } else { a.removeAttribute("target"); a.removeAttribute("rel"); } }
    }
    E.markDirty(); E.select(el);
  }
  // a CMS link: this item's page (each card its own), or the next / previous item's page on an item page
  async function cmsLink(v) {
    const el0 = I.el, ctx = E.cmsCtx(linkOf(el0) || el0); if (!ctx) return;
    const c = (E.cms || {})[ctx.coll] || {};
    if (!c.path) {                                 // no item pages yet: make them (the CMS asks where), then come back to link
      if (!(await gsConfirm(`Each card can open its own page once every item in ${c.label || ctx.coll} has one. You get a ready design you can change.`, { title: "Give every item its own page?", yes: "Create item pages" }))) return;
      return window.CMS && CMS.itemPages && CMS.itemPages(ctx.coll);
    }
    const href = v === "__item" && ctx.slug ? E.relPath(c.path.replace("{slug}", ctx.slug)) : "#";
    setLink(href, undefined, true);
    const a = linkOf(I.el) || (I.el && I.el.closest("a")); if (!a) return;
    await E.cmsConnect(a, "link", v === "__item" ? "__page" : v);
    if (v !== "__item" && window.toast) toast(v === "__next" ? "Links to the next item. On the last item it hides by itself." : "Links to the previous item. On the first item it hides by itself.");
    I.show(I.el);
  }
  function wireLink(box) {
    const to = $("lnTo"); if (!to) return;
    to.onclick = () => $("lnMenu") ? closeLinkMenu() : linkMenu(to, (v) => { I.wantUrl = null;
      if (v === "__url") { I.wantUrl = I.el; I.show(I.el).then(() => { const u = $("lnUrl"); if (u) { u.value = ""; u.focus(); } }); return; }
      if (v === "__item" || v === "__next" || v === "__prev") return cmsLink(v);
      setLink(/^[\w./-]+\.html(#.*)?$/.test(v) && E.relPath ? E.relPath(v) : v); });
    const u = $("lnUrl"); if (u) { u.onkeydown = (e) => { if (e.key === "Enter") u.blur(); }; u.onchange = () => { let v = u.value.trim(); if (v && !/^(https?:|mailto:|tel:|#|\/)/i.test(v) && !/\.html?$/i.test(v)) v = (/@/.test(v) ? "mailto:" : "https://") + v; I.wantUrl = null; setLink(v); }; }
    box.querySelectorAll('[data-sg="__tab"]').forEach((b) => b.onclick = (e) => { e.stopImmediatePropagation(); setLink(linkOf(I.el).getAttribute("href"), b.dataset.v); });
    const un = box.querySelector("[data-unlink]"); if (un) un.onclick = () => setLink("");
  }

  // ---------- what's showing: tabs, Monthly/Yearly, accordions (each state can be edited) ----------
  function statesPanel(el) {
    const list = (E.statesFor && E.statesFor(el)) || []; if (!list.length) return "";
    // plain words for each kind (2026-10-24: "the Showing part is very confusing"): what is hidden, how to open it here
    const kindOf = (st) => st.kind === "tabs" ? "tabs" : st.kind === "accordion" ? "accordion" : st.kind === "slides" ? "slides" : /month|year|annual/i.test(st.names.join(" ")) ? "prices" : "version";
    const COPY = {
      accordion: ["Opens and closes", "Some parts here open when a visitor clicks them. Open them all to see and edit what's inside."],
      tabs: ["Tabs", "Pick a tab to see and edit what it shows."],
      slides: ["Slides", "Visitors see one slide at a time. Pick a slide to see and edit it."],
      prices: ["Price options", "Switch to edit each set of prices."],
      version: ["Versions", "Switch to edit each version of this part."],
    };
    const optName = (st, nm, i) => st.kind === "accordion" ? (i === 0 ? "Closed, like visitors see it" : "Open all to edit") : nm;
    return `<section class="pg pstates">${head("Hidden content", [])}
      ${list.map(({ st, n }) => { const k = kindOf(st); return `<div class="pst"><span class="pl">${COPY[k][0]}${st.parts && st.parts.length > 1 ? ` (${st.parts.length})` : ""}</span><p class="pst-note">${COPY[k][1]}</p>
        <div class="pst-opts${st.kind === "tabs" ? " stack" : ""}">${st.names.map((nm, i) =>
        `<button data-stx="${n}" data-sti="${i}" class="${i === st.cur ? "on" : ""}" title="${esc(optName(st, nm, i))}">${esc(optName(st, nm, i))}</button>`).join("")}</div></div>`; }).join("")}
      <p class="pst-foot">Your published site always looks the way it was designed.</p></section>`;
  }

  // ---------- the words: type here, the page changes as you type ----------
  // Plain text (line breaks kept) is edited whole; a button or link with an icon keeps the icon and only its words
  // change; anything with richer markup inside is edited on the page itself (double-click).
  function textTarget(el) {
    if (!el.textContent.trim() || el.querySelector("div,section,ul,ol,img,picture,video,table,input,textarea,select")) return null;
    if ([...el.childNodes].every((n) => n.nodeType === 3 || n.nodeName === "BR")) return { kind: "plain" };
    const w = el.ownerDocument.createTreeWalker(el, NodeFilter.SHOW_TEXT), nodes = [];
    for (let n = w.nextNode(); n; n = w.nextNode()) if (n.textContent.trim() && !n.parentElement.closest("svg")) nodes.push(n);
    return nodes.length === 1 ? { kind: "node", node: nodes[0] } : { kind: "rich" };
  }
  const plainOf = (el) => [...el.childNodes].map((n) => n.nodeName === "BR" ? "\n" : n.textContent).join("").replace(/[ \t]*\n[ \t]*/g, "\n").replace(/[ \t]+/g, " ").trim();
  function textPanel(el) {
    if (!isText(el) || el.tagName === "IMG") return "";
    const t = textTarget(el); if (!t) return "";
    // a CMS field's words belong to the item: typed on the page they are saved to the CMS (2026-10-31)
    if (E.cmsOn && E.cmsOn() && el.closest("[data-gs-count]") && (el.closest("[data-gs-generated]") || E.getDoc().documentElement.hasAttribute("data-gs-item-of")))
      return `<section class="pg">${head("Text", [])}<p class="ptxt-note">This number counts the linked items in the CMS. It updates by itself when items are added or removed.</p></section>`;
    if (E.cmsOn && E.cmsOn() && el.closest("[data-gs-field],[data-gs-near]") && (el.closest("[data-gs-generated]") || E.getDoc().documentElement.hasAttribute("data-gs-item-of")))
      return `<section class="pg">${head("Text", [])}<p class="ptxt-note">These words come from this item's CMS field. Double-click them on the page to change them, or edit the item in the CMS.</p></section>`;
    if (t.kind === "rich") return `<section class="pg">${head("Text", [])}<p class="ptxt-note">This text has mixed styles inside. Double-click it on the page to type.</p></section>`;
    const v = t.kind === "plain" ? plainOf(el) : t.node.textContent.trim();
    const vb = window.CompSync ? CompSync.btn(el, "text") : "", vn = window.CompSync ? CompSync.note(el, "text") : "";   // a component variable (compsync.js)
    return `<section class="pg">${head("Text", []).replace("</h4>", vb + "</h4>")}${vn}<textarea class="ptxt" id="pTxt" rows="1" spellcheck="true">${esc(v)}</textarea></section>`;
  }
  function wireText() {
    const ta = $("pTxt"); if (!ta) return;
    const el = I.el, t = textTarget(el), d = el.ownerDocument;
    const fit = () => { ta.style.height = "auto"; ta.style.height = Math.min(220, ta.scrollHeight) + "px"; };
    fit();
    ta.oninput = () => {
      fit();
      if (t.kind === "plain") {
        el.textContent = "";
        ta.value.split("\n").forEach((line, i) => { if (i) el.appendChild(d.createElement("br")); el.appendChild(d.createTextNode(line)); });
      } else {
        const lead = t.node.textContent.match(/^\s*/)[0], trail = t.node.textContent.match(/\s*$/)[0];
        t.node.textContent = lead + ta.value.replace(/\n+/g, " ") + trail;
      }
      E.markDirty();
    };
    ta.onkeydown = (e) => { if (e.key === "Enter" && !e.shiftKey && t.kind === "node") { e.preventDefault(); ta.blur(); } };
  }

  // ---------- images: see it, replace it, describe it, fill or fit ----------
  function imagePanel(el, c) {
    const src = el.currentSrc || el.src || "";
    return `<section class="pg">${head("Image", ["object-fit"]).replace("</h4>", (window.CompSync ? CompSync.btn(el, "image") : "") + "</h4>")}${window.CompSync ? CompSync.note(el, "image") : ""}
      <div class="imgp"${can("focus9") && c.objectFit !== "contain" && !cmsPic(el) ? ` data-fkimgp` : ""}>${can("focus9") && c.objectFit !== "contain" && !cmsPic(el) ? `<div class="imgp-fk" title="Click or drag to set the focus · double-click to centre"><img data-fkimg src="${esc(src)}" alt="" draggable="false"><i class="fp-dot" data-fkdot tabindex="0" role="slider" aria-label="Focus point (arrow keys move it)"></i></div>` : `<img src="${esc(src)}" alt="">`}<div class="imgp-a"><button class="btn sm light" id="imgRep">Replace image</button>
        <span>${el.naturalWidth ? el.naturalWidth + " × " + el.naturalHeight : ""}</span></div>
        <p class="imgp-cr" id="imgCredit" hidden></p></div>
      ${row("Alt text", `<label class="nf"><input id="imgAlt" value="${esc(el.getAttribute("alt") || "")}" placeholder="Describe the photo" autocomplete="off"></label>`)}
      ${row("Fit", seg("object-fit", [["cover", "Fill", "Fill the box (edges may be cropped)"], ["contain", "Fit", "Show the whole image"]], c.objectFit === "contain" ? "contain" : "cover"), "", ["object-fit"])}${imgFocusRow(el, c)}</section>`;
  }
  // B18 on an Image layer: a Focus row under Fit, only for Fill (Fit shows the whole picture: nothing to aim)
  function imgFocusRow(el, c) {
    if (!can("focus9") || c.objectFit === "contain") return "";
    if (cmsPic(el)) return row("Focus", `<span class="fp-note" data-fkcms>Focus is set per item in the CMS</span>`);
    const xy = focusRead("object-position", c);
    return row("Focus", `<div class="fp-fkrow imgfk">${focusGrid(xy)}<div class="fp-fkside"><span class="fp-fkv" data-fkv>${focusTxt(xy)}</span><span class="fp-fkhint">Drag the dot on the picture</span></div></div>`, "", ["object-position"]);
  }
  // ---------- icons: any inline SVG — swap it for a Lucide / Heroicons icon, colour, line weight, size ----------
  const iconOf = (el) => el.tagName.toLowerCase() === "svg" ? el
    : el.children.length === 1 && el.firstElementChild.tagName.toLowerCase() === "svg" && !el.textContent.trim() ? el.firstElementChild : null;
  const swOf = (svg) => svg.getAttribute("stroke-width") || ((svg.querySelector("[stroke-width]") || {}).getAttribute || (() => ""))("stroke-width") || "";
  const isLine = (svg) => svg.getAttribute("fill") === "none" || !!svg.querySelector("[stroke]:not([stroke=none])") || (svg.getAttribute("stroke") || "none") !== "none";
  // the preview redraws the page's icon from drawing parts only (no scripts, links, styles or on* handlers can come along)
  const SVG_EL = /^(svg|g|path|circle|ellipse|line|polyline|polygon|rect|defs|clipPath|title)$/;
  const SVG_AT = /^(d|cx|cy|r|rx|ry|x|y|x1|y1|x2|y2|width|height|points|viewBox|fill|stroke|stroke-width|stroke-linecap|stroke-linejoin|fill-rule|clip-rule|transform|opacity)$/;
  const svgSafe = (n) => {
    if (n.nodeType === 3) return n.parentNode && n.parentNode.localName === "title" ? esc(n.textContent) : "";
    if (n.nodeType !== 1 || !SVG_EL.test(n.localName)) return "";
    const at = [...n.attributes].filter((a) => SVG_AT.test(a.name) && !/url\s*\(|javascript:/i.test(a.value)).map((a) => ` ${a.name}="${esc(a.value)}"`).join("");
    return `<${n.localName}${at}>${[...n.childNodes].map(svgSafe).join("")}</${n.localName}>`;
  };
  function iconPanel(svg, c) {
    const box = svg.getBoundingClientRect(), keep = ["viewBox", "fill", "stroke", "stroke-width", "stroke-linecap", "stroke-linejoin"];
    const prev = `<svg ${keep.filter((a) => svg.getAttribute(a)).map((a) => `${a}="${esc(svg.getAttribute(a))}"`).join(" ")} width="28" height="28">${[...svg.childNodes].map(svgSafe).join("")}</svg>`;
    return `<section class="pg">${head("Icon", ["color"])}
      <div class="icp"><span class="icp-prev" style="color:${esc(c.color)}">${prev}</span><div><b>${esc((svg.getAttribute("data-gs-icon") || "").split(":")[1] || "Icon").replace(/-/g, " ")}</b><span>SVG · color and size from here</span></div>
        <button class="btn sm light" id="icChange">Change</button></div>
      ${row("Color", colorField("color", c.color), "", ["color"])}
      ${isLine(svg) ? row("Line weight", `<label class="nf"><input id="icSw" inputmode="decimal" value="${esc(swOf(svg) || "2")}" data-step="0.25" autocomplete="off"><i>px</i></label>`) : ""}
      ${row("Size", `<label class="nf"><input id="icSize" inputmode="decimal" value="${Math.round(box.width) || 24}" data-step="1" autocomplete="off"><i>px</i></label>`)}</section>`;
  }
  // an icon drawn with fixed colours follows the Colour setting once it uses currentColor
  function currentColorize(svg) {
    let n = 0;
    [svg, ...svg.querySelectorAll("*")].forEach((x) => ["fill", "stroke"].forEach((a) => {
      const v = x.getAttribute(a);
      if (v && v !== "none" && v !== "currentColor" && !v.startsWith("url(")) { x.setAttribute(a, "currentColor"); n++; }
      if (x.style && x.style[a] && x.style[a] !== "none") { x.style[a] = "currentColor"; n++; }
    }));
    return n;
  }
  // an Unsplash photo's credit, shown here and not on the site (as Framer and Webflow do; 2026-10-31)
  async function photoCredit(el) {
    const ref = el.getAttribute("data-gs-local") || el.getAttribute("src") || "";
    if (!ref || /^(data:|blob:|[a-z]+:\/\/)/i.test(ref)) return;
    const rel = decodeURIComponent(new URL(ref, "https://site/" + E.page).pathname.slice(1));
    let c = {};
    try { c = await (await fetch(`${P}/w/${GS.ws.id}/api/photos/credit?path=${encodeURIComponent(rel)}`, { credentials: "same-origin", headers: { ...(window.siteHdr ? siteHdr() : {}) } })).json(); } catch (e) { return; }
    const box = $("imgCredit");
    if (!box || I.el !== el || !c.unsplash) return;
    const a = (h, t) => `<a href="${esc(h)}" target="_blank" rel="noopener">${esc(t)}</a>`;
    box.innerHTML = c.name ? `Photo by ${a(c.profile, c.name)} on ${a(c.unsplash, "Unsplash")}` : `Photo from ${a(c.photo, "Unsplash")}`;
    box.hidden = false;
  }
  function wireMedia(box) {
    const el = I.el, svg = iconOf(el);
    const rep = $("imgRep"); if (rep) rep.onclick = () => E.replaceImg(el);
    if ($("imgCredit")) photoCredit(el);
    if (box.querySelector("[data-fkimgp]") && box.querySelector(".imgfk")) wireFocus(box.querySelector("[data-fkimgp]").closest("section"), "object-position");
    const alt = $("imgAlt"); if (alt) { alt.onkeydown = (e) => { if (e.key === "Enter") alt.blur(); }; alt.onchange = () => { el.setAttribute("alt", alt.value.trim()); E.markDirty(); }; }
    if (!svg) return;
    const ch = $("icChange");
    if (ch) ch.onclick = () => IconPick.open(ch, { current: svg.getAttribute("data-gs-icon"), set: (svg.getAttribute("data-gs-icon") || "").split(":")[0],
      onPick: (set, name) => { IconPick.apply(svg, set, name); E.markDirty(); I.show(I.el); } });
    const num = (inp, fn) => {
      if (!inp) return;
      const set = () => { const v = parseFloat(inp.value); if (!isNaN(v)) fn(v); };
      inp.onchange = set;
      inp.onkeydown = (e) => {
        if (e.key === "Enter") inp.blur();
        if (e.key !== "ArrowUp" && e.key !== "ArrowDown") return;
        e.preventDefault(); const st = +inp.dataset.step || 1;
        inp.value = Math.max(0, Math.round(((parseFloat(inp.value) || 0) + (e.key === "ArrowUp" ? st : -st) * (e.shiftKey ? 10 : 1)) * 100) / 100); set();
      };
    };
    num($("icSw"), (v) => { svg.setAttribute("stroke-width", v); svg.dataset.gsSw = v; svg.querySelectorAll("[stroke-width]").forEach((x) => x.removeAttribute("stroke-width")); E.markDirty(); });
    num($("icSize"), (v) => { v = Math.max(8, Math.min(400, v)); svg.setAttribute("width", v); svg.setAttribute("height", v); E.markDirty(); });
  }

  // Heading ↔ paragraph: the same element, a different tag (search engines read headings as the page's outline)
  async function retag(tag, opts = {}) {
    const keep = opts.keep !== false;
    if (window.Multi && Multi.count() > 1) { if (window.toast) toast("Change the tag one element at a time."); return I.show(I.el); }
    const el = I.el, d = E.getDoc();
    if (!el || el.tagName === tag) return;
    if (tag === "H1" && !I._kindMany && d.querySelector("h1") && !(await gsConfirm("Search engines expect one main heading per page.", { title: "This page already has a Heading 1", yes: "Make it Heading 1 too" }))) return I.show(el);
    // the tag only (2026-11-14: "selecting a tag changes the text's look. It should only set the HTML tag and must not
    // change any text style"): the page's own rules for h1 / h2 / p differ, so what the text looks like on every device is
    // measured first and kept on the new tag wherever it would change
    const KEYS = ["font-family", "font-size", "font-weight", "font-style", "line-height", "letter-spacing", "text-transform", "color",
                  "text-align", "margin-top", "margin-bottom", "text-decoration-line"];
    const devs = [["desktop", 1440], ...(window.Devices ? Devices.small().map((v) => [v.id, Devices.view(v.id)]) : [])];
    const fr = document.getElementById("site"), w = d.defaultView;
    const atW = (px, fn) => { if (!px || !fr) return fn(); const old = fr.style.width; fr.style.width = px + "px"; void fr.offsetWidth; void d.body.offsetWidth;
      try { return fn(); } finally { fr.style.width = old; void fr.offsetWidth; void d.body.offsetWidth; } };
    const look = (x) => { const c = w.getComputedStyle(x); return Object.fromEntries(KEYS.map((k) => [k, c.getPropertyValue(k)])); };
    const was = keep ? Object.fromEntries(devs.map(([id, px]) => [id, atW(px, () => look(el))])) : null;
    // the style stays what it was (2026-11-14: "Changing the Tag must not affect any style"): an h2 made a paragraph is
    // still "Heading 2" in Text style
    const kindWas = keep && ![...el.classList].some((x) => x.startsWith("gs-ts-")) ? (el.getAttribute("data-gs-ts") || kindOfTag(el.tagName)) : "";
    // a theme colour or theme font stays linked to the theme (a later theme change still reaches this text)
    const norm = (v) => String(v || "").replace(/["']/g, "").replace(/\s*,\s*/g, ",").trim().toLowerCase();
    const linked = (k, v) => {
      if (k === "color") { const sw = swatches().find((x) => x.hex === toHex(v)); return sw ? `var(${sw.name})` : v; }
      if (k === "font-family") { const f = ((theme && theme.fonts) || []).find((x) => norm(x.value) === norm(v)); return f ? `var(${f.name})` : v; }
      return v;
    };
    const n = d.createElement(tag.toLowerCase());
    for (const a of el.attributes) n.setAttribute(a.name, a.value);
    n.innerHTML = el.innerHTML; el.replaceWith(n);
    if (kindWas && kindWas !== kindOfTag(tag)) n.setAttribute("data-gs-ts", kindWas); else n.removeAttribute("data-gs-ts");
    if (keep) devs.forEach(([id, px]) => {
      const now = atW(px, () => look(n)), fix = {};
      KEYS.forEach((k) => { if (now[k] !== was[id][k]) fix[k] = linked(k, was[id][k]); });
      if (Object.keys(fix).length) I.setFor(n, fix, id === "desktop" ? true : id);
    });
    E.markDirty(); E.select(n);
  }

  I.reload = () => { italFrom(null); DV.autoDef = false; autoWas = null; clearTimeout(saveT); saveT = null; saveFor = null; I.loaded = false; I.editsIn = false; I.loadP = null; I.loadFailed = false; I.edits = {}; I.state = "regular"; I.devices = DEV_DEF.map((d) => ({ ...d })); };
  I.loadEdits = load;
  // the canvas's padding handles (editor.js) change a side the same way the panel does: one saved rule per element and device
  // a duplicated element (and everything in it) gets ids of its own, with its edits copied: editing the copy never
  // changes the original (they shared a data-gs-id and a gse- class before)
  I.reId = (root) => {
    if (!root) return;
    if (window.CompSync) CompSync.fresh(root, I.edits);     // a pasted / duplicated copy: own styles of its own, never a 2nd main copy
    const map = {};
    [root, ...root.querySelectorAll("[data-gs-id]")].forEach((x) => {
      const old = x.getAttribute && x.getAttribute("data-gs-id"); if (!okId(old)) return;
      // inside a copy of a component (a duplicated card): its ids stay the component's, so a style edit reaches every copy (QA #10)
      if (x.closest && x.closest('[data-gs-part]:not([data-gs-own]):not([data-gs-part="new"])')) return;
      const nu = Math.random().toString(36).slice(2, 8); map[old] = nu;
      x.setAttribute("data-gs-id", nu); x.classList.remove("gse-" + old); x.classList.add("gse-" + nu);
      if (I.edits[old]) I.edits[nu] = JSON.parse(JSON.stringify(I.edits[old]));
    });
    // a part's hover tied to a button inside the copy follows the copy's button (it pointed at the original before)
    Object.values(map).forEach((nu) => { const e = I.edits[nu], hp = e && e.hovParent;
      if (typeof hp === "string" && hp.startsWith(".gse-") && map[hp.slice(5)]) e.hovParent = ".gse-" + map[hp.slice(5)]; });
    // a screen's copy duplicated with its original points at the new original; a copy on its own is just a copy
    [root, ...root.querySelectorAll("[data-gs-dvof]")].forEach((x) => { const r = x.getAttribute && x.getAttribute("data-gs-dvof"); if (!r) return;
      if (map[r]) x.setAttribute("data-gs-dvof", map[r]); else x.removeAttribute("data-gs-dvof"); });
    if (Object.keys(map).length) { liveStyle(); persist(); }
  };
  I.setFor = async (el, props) => {
    if (I.el !== el) await I.show(el);
    const st = I.state; I.state = "regular";        // the canvas handles change the normal look, even while Hover is open
    try { Object.entries(props).forEach(([k, v]) => setProp(k, v)); } finally { I.state = st; }
    I.show(el);
  };
  // edits made before .gse- classes: give their elements the class, so the rules (now class-based) still reach them
  // the instant Undo (2026-10-31: "super smooth like Figma or Framer"): the editor puts the earlier style edits back
  // on screen at once and drops the save still waiting; the server's own Undo then restores gs-edits.css in the background
  // set styles on any element (multi-select and Stack use it): the same path as the panel, so per-device rules, ids and saving hold
  // (base: true → the all-devices rule, whatever device is on screen: a Stack is structure, not a phone-only tweak;
  //  "tablet" / "phone" → that device's rule)
  // one element's own change, written by a tool (Stack, padding handles, Multi…): never spread to the other picked items
  // (2026-11-11: stacking a heading + text gave the heading the text's size and colour, so Stack said "can't")
  I.plainStack = (el) => plainStack(el);                   // editor.js: a box the panel shows as a Stack is one on the canvas too
  I.idInUse = (d, id) => idInUse(d, id);
  I.hiddenOn = (el) => { const prev = I.el; I.el = el; try { return ownUp("display")[0] === "none"; } finally { I.el = prev; } };   // hidden on the device on screen (editor.js hiddenHere)
  I.ratioLock = (el) => { const prev = I.el; I.el = el; try { return ratioLocked() ? ratioOf() : 0; } finally { I.el = prev; } };   // shapes.js: drags keep it
  // own value of a style at a size (with what bigger sizes give it), for free.js: which edges a free item is pinned by
  I.ownAt = (el, prop, base) => { const prev = I.el, dev = E.dev, stt = I.state; I.el = el; I.state = "regular"; if (base) E.dev = base === true ? "desktop" : base;
    try { return ownUp(prop)[0]; } finally { I.el = prev; E.dev = dev; I.state = stt; } };
  I.ensureId = (el) => { const prev = I.el; I.el = el; try { return eid(true); } finally { I.el = prev; } };
  // ---------- size styles (sizes-ui.js) ----------
  const SZ_AT = (vals, d) => d === "phone" ? (vals.phone || vals.tablet || vals.v) : d === "tablet" ? (vals.tablet || vals.v) : vals.v;
  // unlinking on desktop keeps the look on Tablet and Phone too: the size's own values there become this box's own
  function sizeKeepDevices(prop, vals) {
    const id = eid(false), e = (id && I.edits[id]) || {}, b = bp(), el = I.el;
    const put = (d) => { if (SZ_AT(vals, d) !== SZ_AT(vals, b) && !(e[d] && e[d][prop] !== undefined)) I.setFor(el, { [prop]: SZ_AT(vals, d) }, d); };
    if (b === "desktop") ["tablet", "phone"].forEach(put); else if (b === "tablet") put("phone");
  }
  const szRef = (k) => `var(${k})`;
  I.sizeUses = (key) => Object.values(I.edits || {}).filter((e) => e && typeof e === "object" && Object.values(e).some((p) => p && typeof p === "object" && Object.values(p).some((v) => String(v).trim() === szRef(key)))).length;
  // a size removed (keep the look: its values per device) or swapped (another size's key): every box's own edits follow
  I.replaceSizeVar = (key, to) => {
    let n = 0;
    for (const e of Object.values(I.edits || {})) {
      if (!e || typeof e !== "object") continue;
      for (const [b, props] of Object.entries(e)) {
        if (!props || typeof props !== "object" || Array.isArray(props)) continue;
        for (const [p, v] of Object.entries(props)) {
          if (String(v).trim() !== szRef(key)) continue;
          n++;
          if (typeof to === "string") { props[p] = szRef(to); continue; }
          props[p] = SZ_AT(to, b);
          const kids = b === "desktop" ? ["tablet", "phone"] : b === "tablet" ? ["phone"] : [];
          kids.forEach((d) => { if (SZ_AT(to, d) !== SZ_AT(to, b) && !(e[d] && e[d][p] !== undefined)) { e[d] = e[d] || {}; e[d][p] = SZ_AT(to, d); } });
        }
      }
    }
    if (n) { liveStyle(); persist(); }
    return n;
  };
  I.setFor = (el, props, base) => {
    const prev = I.el, dev = E.dev, stt = I.state, fan = I._fan; I.el = el; I._fan = true; if (base) { E.dev = base === true ? "desktop" : base; I.state = "regular"; }
    try { Object.entries(props).forEach(([k, v]) => setProp(k, v)); } finally { I.el = prev; I._fan = fan; if (base) { E.dev = dev; I.state = stt; } }
  };
  // A box holds what is pinned inside it (2026-12-01, Fully Alive hero: "every Stack defaults to Position Auto, it
  // should be Relative"). As in Framer, a stack / frame is where its Absolute items are measured from. A new stack starts
  // Relative, and an item made Absolute is placed inside its own parent. Never on a box that already has a position, takes no
  // room (a group: display contents) or is inline, and never when an Absolute item inside it is placed from a box further up
  // today (it would jump): old pages keep exactly what they show. Returns true when the box holds its Absolute items now.
  // the page's own CSS rules that set a position (imported / template CSS, every screen size), never Bilvo's own edits
  // (read once per moment: holdPinned runs per picked item; a page's rules don't change in between)
  let rulesMemo = null;
  const pageRules = (d) => { if (rulesMemo && rulesMemo.d === d) return rulesMemo.out; const out = [];
    const walk = (rules, n) => { for (const r of rules) { if (n > 4) return; if (r.selectorText && r.style && r.style.position) out.push([r.selectorText, r.style.position]);
      else if (r.cssRules && !r.selectorText) { try { walk(r.cssRules, n + 1); } catch (e) {} } } };
    for (const sh of d.styleSheets) { const n = sh.ownerNode, href = (n && n.getAttribute && n.getAttribute("href")) || "";
      if (n && (/^gs-/.test(n.id || "") || /gs-edits/.test(href))) continue;
      // a sheet from another site can't be read: unless it is only fonts, its rules are unknown → hold nothing (safe side)
      let rs = null; try { rs = sh.cssRules; } catch (e) {}
      if (!rs) { if (!/fonts\.(googleapis|bunny)|use\.typekit|fonts\./.test(href)) out.unknown = true; continue; }
      walk(rs, 0); }
    rulesMemo = { d, out }; setTimeout(() => { rulesMemo = null; }, 0);
    return out; };
  const hits = (el, sel) => { try { return el.matches(sel); } catch (e) { return false; } };
  I.holdPinned = (box, opt) => {
    const d = E.getDoc(); if (!box || !d || !box.isConnected || box === d.body || box === d.documentElement) return false;
    const w = d.defaultView, c = w.getComputedStyle(box);
    if (c.position !== "static") return c.display !== "contents";
    if (/^(contents|none|inline)$/.test(c.display)) return false;
    if (box.hasAttribute("data-gs-group")) return false;
    // free placement (Alt-drag, drawing) must not be cut off by a box that clips (rounded picture cards)
    if (opt && opt.noClip && (c.overflowX !== "visible" || c.overflowY !== "visible")) return false;
    // the page's own CSS places this box on some screen size, or pins an item inside it on another size: leave it (our
    // desktop Relative would win on every size and break that layout, or move that item there)
    const rules = pageRules(d); if (rules.unknown) return false;
    if (rules.some(([sel]) => hits(box, sel))) return false;
    const abs = rules.filter(([, p]) => p === "absolute");
    if (abs.length) { const all = box.querySelectorAll("*"); if (all.length > 3000) return false;
      for (const x of all) { if (w.getComputedStyle(x).position === "absolute") continue; if (abs.some(([sel]) => hits(x, sel))) return false; } }
    const id = box.getAttribute("data-gs-id"), ed = (id && I.edits[id]) || {};
    if (Object.keys(ed).some((b) => b !== "hover" && b !== "fx" && ed[b] && ed[b].position)) return false;   // a position chosen on some size
    const isPinnedSomewhere = (x) => { const i = x.getAttribute && x.getAttribute("data-gs-id"), e = (i && I.edits[i]) || {};
      return /^(absolute)$/.test(w.getComputedStyle(x).position) || Object.keys(e).some((b) => e[b] && /^absolute$/.test(String(e[b].position || ""))); };
    const inside = (p) => p && (p === box || box.contains(p));
    for (const x of box.querySelectorAll("*")) {
      if (!isPinnedSomewhere(x)) continue;
      // where it is measured from today: the nearest placed box above it (or the page)
      let p = x.parentElement; while (p && p !== d.body && w.getComputedStyle(p).position === "static") p = p.parentElement;
      if (!inside(p)) return false;
    }
    I.setFor(box, { position: "relative" }, true);
    return true;
  };
  // Copy style / Paste style (editor.js): the element's own changes; with none, the look it shows (colours, type, borders…)
  const LOOK = ["color", "background-color", "background-image", "font-family", "font-size", "font-weight", "font-style", "line-height", "letter-spacing", "text-transform", "text-align",
    "border-top-width", "border-right-width", "border-bottom-width", "border-left-width", "border-top-style", "border-right-style", "border-bottom-style", "border-left-style",
    "border-top-color", "border-right-color", "border-bottom-color", "border-left-color", "border-top-left-radius", "border-top-right-radius", "border-bottom-right-radius", "border-bottom-left-radius",
    "box-shadow", "opacity", "padding-top", "padding-right", "padding-bottom", "padding-left", "filter"];
  I.styleOf = (el) => {
    const id = el && el.getAttribute("data-gs-id");
    if (id && I.edits[id] && Object.keys(I.edits[id]).length) return JSON.parse(JSON.stringify(I.edits[id]));
    const c = E.getDoc().defaultView.getComputedStyle(el), o = {};
    LOOK.forEach((k) => { const v = c.getPropertyValue(k); if (v && v !== "none" && v !== "normal" || k === "background-image") o[k] = v; });
    if (o["background-image"] === "none") delete o["background-image"];
    return { desktop: o };
  };
  I.pasteStyle = (el, st) => {
    const prev = I.el; I.el = el; const id = eid(true); I.el = prev;
    I.edits[id] = JSON.parse(JSON.stringify(st || {})); liveStyle(); persist(); if (I.el === el) I.show(el);
  };
  I._setProp = (p, v) => setProp(p, v);          // the speed check (tools/uitest UIPERF_STYLE) and the batch test
  I.setEdits = (o) => { I.edits = o || {}; liveStyle(); if (I.el && I.el.isConnected) I.show(I.el); };
  I.pendingSave = () => !!saveT || !!saveRun;
  I.cssText = () => { try { return css(); } catch (e) { return null; } };          // the style edits as saved (editor.js zoneSend)
  I.persist = () => persist();                                 // collab.js: a merged / undone set of style edits goes out
  I.cancelPending = () => { clearTimeout(saveT); saveT = null; saveFor = null; };
  I.waitSaves = async () => { while (saveRun) await saveRun.catch(() => {}); };
  I.apply = () => {
    const d = E.getDoc(); let n = 0;
    if (d) d.querySelectorAll("[data-gs-id]").forEach((el) => { if (!gsId(el)) return; const c = "gse-" + gsId(el); if (!el.classList.contains(c)) { el.classList.add(c); n++; } });
    liveStyle(); if (n) E.markDirty();
    load().then(() => { liveStyle(); I.fxCheck(); });                 // the saved effects reach this page (and refresh) on open
  };

  // Arrow keys step every number box in the panel (2026-10-25: "most number values cannot be increased or
  // decreased using arrow keys"). Boxes with their own stepping keep it (they mark the key handled); every other box
  // that holds a number gets: ↑/↓ by its step (1, or 0.1 when it holds decimals), Shift ×10, Alt ×0.1, its unit kept,
  // its min / max respected, then the same input + change events as typing.
  document.addEventListener("keydown", (e) => {
    if (e.defaultPrevented || (e.key !== "ArrowUp" && e.key !== "ArrowDown") || e.metaKey || e.ctrlKey) return;
    const inp = e.target;
    if (!inp || inp.tagName !== "INPUT" || !/^(text|number|search|)$/.test(inp.type) || !inp.closest("#insp, #drawer, .setwin, .cms-sheet")) return;
    if (inp.type === "number") return;                         // the browser steps those itself
    const raw = (inp.value === "" ? inp.placeholder : inp.value) || "";
    const m = /^\s*(-?\d*\.?\d+)\s*(px|%|vw|vh|em|rem|ms|s|deg|x)?\s*$/i.exec(raw);
    if (!m) return;
    e.preventDefault();
    const dec = (m[1].split(".")[1] || "").length;
    let step = +inp.dataset.step || +inp.getAttribute("step") || (dec ? 0.1 : 1);
    step *= e.shiftKey ? 10 : e.altKey ? 0.1 : 1;
    const lo = inp.dataset.min !== undefined && inp.dataset.min !== "" ? +inp.dataset.min : inp.min !== "" ? +inp.min : -Infinity;
    const hi = inp.dataset.max !== undefined && inp.dataset.max !== "" ? +inp.dataset.max : inp.max !== "" ? +inp.max : Infinity;
    const places = Math.max(dec, (String(step).split(".")[1] || "").length);
    const v = Math.min(hi, Math.max(lo, +(+m[1] + (e.key === "ArrowUp" ? step : -step)).toFixed(places)));
    inp.value = String(v) + (inp.value !== "" && m[2] ? m[2] : "");
    // the panel may redraw on change: the same box gets the focus back, so the next press keeps stepping
    const attr = ["data-p", "data-ef", "data-efb", "data-fxk", "data-k", "id"].find((a) => inp.hasAttribute(a)), key = attr && inp.getAttribute(attr), root = inp.closest("#insp, #drawer, .setwin, .cms-sheet");
    inp.dispatchEvent(new Event("input", { bubbles: true })); inp.dispatchEvent(new Event("change", { bubbles: true }));
    const refocus = () => {
      if (inp.isConnected && document.activeElement === inp) return;
      const again = inp.isConnected ? inp : key && root && root.querySelector(`[${attr}="${CSS.escape(key)}"]`);
      if (again) { again.focus(); try { const n = again.value.length; again.setSelectionRange(n, n); } catch (x) {} }
    };
    refocus(); requestAnimationFrame(refocus); setTimeout(refocus, 120);
  });
})();
