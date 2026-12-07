// Text and Shape tools (2026-11-01, Phase 2 of an internal plan), like Figma / Framer:
// - Pick a tool in the top bar (or press T text, R rectangle, O circle, L line), then on the page:
//   click → it goes into the layout at that spot (it moves with the page on every device);
//   drag  → it is drawn at exactly that size and spot (placed freely, as free.js does; Shift: square / circle).
// - New things are the customer's own (data-gs-user; shapes also data-gs-shape="rect|circle|line"): the AI never removes them.
// - A picked shape, text or freely placed item gets resize handles (Shift keeps the shape, Alt resizes from the centre).
// - Never inside the header / footer (on every page), a CMS list (rebuilt by the CMS) or a smart block. One Undo per add.
// Same accounts as multi-select (GS.me.canvas).
(() => {
  const D = window.Draw = {};
  const E = () => window.Editor, doc = () => E() && E().getDoc();
  const say = (m) => { if (window.toast) window.toast(m); };
  const $ = (id) => document.getElementById(id);
  // 2026-11-07 ("open the Form button to all"): the bar shows for every account when forms are on, with only the Form
  // tool; Text, Shapes, Image, Spark and the resize handles stay for the canvas accounts (GS.me.canvas).
  D.canvas = () => !!(window.GS && GS.me && GS.me.canvas);
  const formsOn = () => !!(window.FormUI && FormUI.on());
  const cmsOn = () => !!(E() && E().cmsOn && E().cmsOn());
  // may this account add a ready block? CMS lists follow the CMS editing switch, the others the forms switch
  const readyOn = (k) => String(k).startsWith("cms-") ? cmsOn() : formsOn();
  D.on = () => (D.canvas() || formsOn() || cmsOn()) && !!E() && E().mode === "edit" && !E().live
    && !!$("canvas") && !$("canvas").hidden && !!doc();                // a site is open (never on the sites list)
  const MAX = 150;                                                    // customer-added things per page (page weight)
  const NAMES = { div: "Div", section: "Section", text: "Text", rect: "Rectangle", circle: "Ellipse", line: "Line", image: "Image", magic: "Ask AI", form: "Form", form2: "Multi-step form", ticker: "Curved ticker", "mq-words": "Ticker", "mq-logos": "Logo ticker", "mq-images": "Picture ticker", "mq-cards": "Card ticker", "sl-images": "Picture slider", "sl-cards": "Card slider", "sl-reviews": "Review slider", "faq": "FAQ", "faq2": "FAQ in two columns", "sl-hero": "Hero slider", video: "Video", pop: "Popup", "pop-video": "Video popup", "cms-cards": "Collection cards", "cms-list": "Collection list", embed: "Embed code", booking: "Booking calendar" };
  // ready blocks (the Blocks panel, blocks-panel.js): placed like the Form tool, open to every account when forms are on
  const READY = ["form", "form2", "ticker", "mq-words", "mq-logos", "mq-images", "mq-cards", "sl-images", "sl-cards", "sl-reviews", "sl-hero", "faq", "faq2", "video", "pop", "pop-video", "cms-cards", "cms-list", "embed", "booking"];
  const inRow = (t) => t && t.closest && t.closest("[data-gs-ticker], [data-gs-slider], [data-gs-faq]");   // a ticker's or slider's row: ready blocks go outside
  D.ready = (t) => READY.includes(t);
  const KEYS = { t: "text", r: "rect", o: "circle", e: "circle", l: "line", i: "image", s: "magic" };   // forms: the Blocks panel (2026-11-07)
  const SHAPES = ["rect", "circle", "line"];
  const SICON = { rect: '<rect x="4.75" y="5.75" width="14.5" height="12.5" rx="2.25"/>', circle: '<circle cx="12" cy="12" r="7.25"/>', line: '<path d="M5.5 18.5L18.5 5.5"/>' };
  const SKEY = { rect: "R", circle: "O", line: "L" };
  let lastShape = "rect", picture = null;                             // the shape button's own; the picture the Image tool places
  let tool = null, st = null, rz = null;
  const cs = (el) => doc().defaultView.getComputedStyle(el);
  const F = () => window.Free;

  // ---------- the tool buttons ----------
  D.sync = () => {
    const c = $("drawC"); if (!c) return;
    c.hidden = !D.on() || !D.canvas(); c.classList.toggle("tool-on", !!tool); place();   // ready blocks (forms, tickers) come from the Blocks panel, not this bar
    c.querySelectorAll("[data-tool]").forEach((b) => b.classList.toggle("on", b.dataset.tool === tool || (b.dataset.tool === "shape" && SHAPES.includes(tool))));
    const sb = c.querySelector('[data-tool="shape"]');                // the shape button shows the shape it adds
    if (sb && sb.dataset.s !== lastShape) { sb.dataset.s = lastShape; sb.dataset.tip = NAMES[lastShape]; sb.dataset.key = SKEY[lastShape]; sb.setAttribute("aria-label", `${NAMES[lastShape]} (${SKEY[lastShape]})`);
      sb.querySelector(".dr-ico").innerHTML = `<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${SICON[lastShape]}</svg>`; }
    const tip = c.querySelector(".draw-tip");                         // what to do next, above the bar (a toast would cover it)
    if (tip) { tip.hidden = !tool; tip.textContent = !tool ? "" : tool === "text" ? "Click to add text, or drag a text box · Esc cancels"
      : tool === "image" ? "Click to place a picture, or drag to set its size · Esc cancels"
      : tool === "magic" ? "Ask AI: click or drag where the new part should go · Esc cancels"
      : READY.includes(tool) ? `Click where the ${NAMES[tool].toLowerCase()} should go · Esc cancels`
      : `Click to add ${tool === "circle" ? "an ellipse" : "a " + NAMES[tool].toLowerCase()}, or drag to draw it${tool === "line" ? "" : " · Shift: perfect " + (tool === "circle" ? "circle" : "square")} · Esc cancels`; }
    const d = doc(); if (d && d.documentElement) d.documentElement.toggleAttribute("data-gs-ed-draw", !!tool);
    if (!tool) clearPreview();
    if (window.BlocksPanel) { BlocksPanel.syncRail(); document.querySelectorAll("#blocklist [data-blk]").forEach((b) => b.classList.toggle("on", b.dataset.blk === tool)); }
  };
  // centred on the page area (the stage), not the whole canvas with its side panel (2026-11-01)
  function place() {
    const c = $("drawC"), st = $("stage"), cv = $("canvas"); if (!c || !st || !cv || c.hidden) return;
    const a = cv.getBoundingClientRect(), r = st.getBoundingClientRect();
    c.style.left = Math.round(r.left - a.left + r.width / 2) + "px";
  }
  if (window.ResizeObserver) addEventListener("load", () => { const st = $("stage"); if (st) new ResizeObserver(place).observe(st); });
  addEventListener("resize", place);
  D.pick = async (t) => {
    if (t === "shape") t = lastShape;
    if (READY.includes(t) && !readyOn(t)) return;
    if (t && !READY.includes(t) && !D.canvas()) return;              // only the ready blocks outside the canvas accounts
    if (SHAPES.includes(t)) lastShape = t;
    if (t && !D.on()) return;
    if (t && window.Inspector && Inspector.state === "hover") return say("Switch the panel back to Regular to add things. Hover only changes looks.");
    tool = t && t !== tool ? t : null;
    if (tool && E().typing()) E().select(E().cur());              // finish typing first
    D.sync();
  };
  D.tool = () => tool;
  // the Blocks panel's drag (blocks-panel.js): x, y on the builder's window; null when the point isn't over the page
  D.pageAt = (cx, cy) => {
    const fr = $("site") && $("site").getBoundingClientRect(); if (!fr || !doc()) return null;
    if (cx < fr.left || cx > fr.right || cy < fr.top || cy > fr.bottom) return null;
    const z = (E().zoom || 1), x = (cx - fr.left) / z, y = (cy - fr.top) / z, t = doc().elementFromPoint(x, y);
    return t ? { t, x, y } : null;
  };
  D.dropAt = (kind, cx, cy) => {
    const p = D.pageAt(cx, cy); if (!p) return false;
    if (READY.includes(kind) ? !readyOn(kind) : !D.canvas()) return false;
    if (!D.on()) return false;
    tool = null; D.sync(); add(kind, p.t, p.x, p.y, null); return true;
  };
  D.why = (t, kind) => why(t) || (READY.includes(kind) && inRow(t) ? (inRow(t).hasAttribute("data-gs-slider") ? "Not inside a slider" : inRow(t).hasAttribute("data-gs-faq") ? "Not inside a FAQ" : "Not inside a ticker") : "");
  document.addEventListener("click", (e) => {
    const m = e.target.closest && e.target.closest("#drawC [data-shapes]"), it = e.target.closest && e.target.closest("#drawC [data-shape-pick]");
    const menu = $("drawC") && $("drawC").querySelector(".dr-menu");
    if (it) { menu.hidden = true; return D.pick(it.dataset.shapePick); }
    if (m) {                                                          // the little arrow: every shape, with its key
      menu.innerHTML = SHAPES.map((k) => `<button type="button" role="menuitem" data-shape-pick="${k}" class="${k === lastShape ? "on" : ""}"><svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${SICON[k]}</svg><span>${NAMES[k]}</span><kbd>${SKEY[k]}</kbd></button>`).join("");
      menu.hidden = !menu.hidden; return;
    }
    if (menu && !menu.hidden && !e.target.closest(".dr-menu")) menu.hidden = true;
    const b = e.target.closest && e.target.closest("#drawC [data-tool]"); if (b) D.pick(b.dataset.tool);
  });

  // ---------- where a new thing can go ----------
  const NOKIDS = /^(UL|OL|DL|MENU|TABLE|THEAD|TBODY|TFOOT|TR|COLGROUP|DETAILS|FIELDSET|SELECT|DATALIST)$/;   // a <p> or <div> isn't allowed straight inside
  const INLINE = /^(A|SPAN|STRONG|EM|B|I|U|SMALL|LABEL|BUTTON|SUMMARY|SUP|SUB|MARK|CODE|TIME|ABBR)$/;
  function why(t) {
    if (!t || !t.closest) return "Add it inside a section of the page.";
    if (t.closest("[data-gs-generated], template, [data-gs-collection]")) return "CMS lists are filled by the CMS. Add it outside the list, or change the item design.";
    if (t.closest('header, footer, nav, [data-gs-part="header"], [data-gs-part="footer"]')) return "The header and footer are on every page. Add it inside a section.";
    if (!E().sectionOf(t)) return "Add it inside a section of the page.";
    if (t.closest(".gs-tk")) return "This ticker is drawn from its settings: change it in the panel on the right.";
    return "";
  }
  // the box it goes in: the box under the pointer, never a text, picture, button or smart block (they hold no layers)
  function hostAt(t, x, y) {
    let el = t;
    while (el && el !== doc().body) {
      const leaf = el.matches(E().leafSel()) || INLINE.test(el.tagName) || NOKIDS.test(el.tagName) || el.hasAttribute("data-gs-shape") || /^inline/.test(cs(el).display);
      if (!leaf) break;
      el = el.parentElement;
    }
    if (!el || el === doc().body) return null;
    if (E().topSections().includes(el)) {                             // the section's padding: its inner column, if it has one
      const inner = [...el.children].filter((k) => !(k.id || "").startsWith("gs-ed-") && !/absolute|fixed/.test(cs(k).position) && !k.matches(E().leafSel()))
        .map((k) => ({ k, r: k.getBoundingClientRect() })).filter((o) => o.r.width > 40 && x >= o.r.left && x <= o.r.right)
        .sort((a, b) => dist(a.r, y) - dist(b.r, y))[0];
      if (inner) el = inner.k;
    }
    return el;
  }
  const dist = (r, y) => y < r.top ? r.top - y : y > r.bottom ? y - r.bottom : 0;
  // the spot inside the box: before the first item past the pointer (left-right in a row, top-down otherwise)
  function spotIn(host, x, y) {
    const c = cs(host), row = /flex/.test(c.display) && !c.flexDirection.startsWith("column"), grid = /grid/.test(c.display);
    const ks = [...host.children].filter((k) => !(k.id || "").startsWith("gs-ed-") && !/^(SCRIPT|STYLE|TEMPLATE)$/.test(k.tagName) && !/absolute|fixed/.test(cs(k).position) && cs(k).display !== "none");
    if (grid) {
      let best = null, bd = 1e9;
      ks.forEach((k) => { const r = k.getBoundingClientRect(), d = Math.hypot((r.left + r.right) / 2 - x, (r.top + r.bottom) / 2 - y); if (d < bd) { bd = d; best = k; } });
      if (!best) return null;
      const r = best.getBoundingClientRect(); return x < (r.left + r.right) / 2 ? best : best.nextElementSibling;
    }
    return ks.find((k) => { const r = k.getBoundingClientRect(); return row ? x < (r.left + r.right) / 2 : y < (r.top + r.bottom) / 2; }) || null;
  }

  // ---------- making one ----------
  const PLACEHOLDER = "data:image/svg+xml," + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="800" height="560" viewBox="0 0 800 560">'
    + '<rect width="800" height="560" fill="#E8E8EC"/><g fill="none" stroke="#9A9AA6" stroke-width="10" stroke-linecap="round" stroke-linejoin="round" transform="translate(340 220)">'
    + '<rect x="0" y="0" width="120" height="96" rx="16"/><circle cx="38" cy="34" r="11"/><path d="M8 84l34-34 22 22 18-16 30 28"/></g></svg>');
  window.GS_IMG_PLACEHOLDER = PLACEHOLDER;
  function make(kind) {
    const d = doc(), el = d.createElement(kind === "text" ? "p" : "div"), id = Math.random().toString(36).slice(2, 8);
    el.setAttribute("data-gs-id", id); el.classList.add("gse-" + id); el.setAttribute("data-gs-user", "");   // its own id at once (styles never leak)
    if (kind === "text") el.textContent = "Text";
    else if (kind === "div") { el.setAttribute("data-gs-stack", ""); el.setAttribute("data-gs-name", "Div"); }
    else if (kind === "image") {
      // a placeholder first (2026-11-07): placed and sized like a shape, then the picture is chosen by clicking it
      // (or Replace image in the panel). It's a plain image the whole time, so it can be styled, moved and published.
      const im = d.createElement("img");
      for (const a of el.attributes) im.setAttribute(a.name, a.value);
      im.setAttribute("src", PLACEHOLDER); im.setAttribute("alt", ""); im.setAttribute("data-gs-placeholder", ""); return im; }
    else if (kind === "magic") { el.removeAttribute("data-gs-user"); el.setAttribute("data-gs-magic", id); el.innerHTML = `<span>✦ Ask AI</span>`; }   // the AI replaces it (not "the customer's own")
    else { el.setAttribute("data-gs-shape", kind); el.setAttribute("aria-hidden", "true"); }
    return el;
  }
  const looks = (kind, w, h) => kind === "div" ? { display: "flex", "flex-direction": "column", height: (h || 120) + "px", width: "100%", "box-sizing": "border-box", "background-color": "rgba(0, 0, 0, 0.04)" }   // only a fill and a height (QA report 2026-11-14 #11: no padding, corners, gap or min height to undo)
    : kind === "rect" ? { width: w + "px", height: h + "px", "max-width": "100%", "background-color": "#d9d9d9", "flex-shrink": "0" }
    : kind === "circle" ? { width: w + "px", height: h + "px", "max-width": "100%", "background-color": "#d9d9d9", "border-radius": "50%", "flex-shrink": "0" }
    : kind === "line" ? { width: w + "px", height: "2px", "max-width": "100%", "background-color": "currentColor", "flex-shrink": "0" }
    // no corner rounding of its own (QA 2026-11-22 B8: "every new image or icon gets Radius 12 px, our Corner styles are 0"): its
    // corners are the site's own (its CSS, its corner styles), and a Radius set by hand; ws/gsdom.py IMG_LOOK is the same
    : kind === "image" ? { width: w + "px", "max-width": "100%", height: h ? h + "px" : "auto", "object-fit": "cover", display: "block", "flex-shrink": "0" }
    : kind === "magic" ? { width: w ? w + "px" : "100%", "max-width": "100%", "min-height": (h || 160) + "px", display: "grid", "place-items": "center", "border-radius": "16px",
        border: "1.5px dashed rgba(77,123,255,.55)", "background-color": "rgba(77,123,255,.06)", color: "#4d7bff", "font-size": "14px", "flex-shrink": "0" } : {};
  function add(kind, t, x, y, R) {
    const w0 = why(t) || (READY.includes(kind) && inRow(t) ? "Ready blocks go outside a ticker, slider or FAQ." : ""); if (w0) return say(w0);
    let host = hostAt(t, x, y); if (!host) return say("Add it inside a section of the page.");
    if (kind === "section") {                                        // a new empty section, below the one it was dropped on
      const sec = E().topSections().find((q) => q === host || q.contains(host)); if (!sec) return say("Drop it on the page.");
      tool = null; D.sync(); return E().addBlankSection({ before: sec.nextElementSibling || sec });
    }
    if (doc().querySelectorAll("[data-gs-user]").length >= MAX) return say(`A page can hold ${MAX} added texts and shapes. Delete some first.`);
    if ((kind === "form" || kind === "form2") && host.closest("form")) return say("This is already inside a form. Add it outside the form.");
    if (kind === "cms-cards" || kind === "cms-list") {                // a CMS collection list (Blocks › CMS, QA report 2026-11-14)
      tool = null; D.sync();
      const fr = $("site").getBoundingClientRect(), z = E().zoom || 1, look = kind === "cms-list" ? "list" : "cards", go = (n) => E().addCmsList(host, n, look, NAMES[kind]);
      E().cmsLoad().then(() => { const names = Object.keys(E().cms || {});
        if (!names.length) { say("Make a collection in the CMS first (blog posts, team, products…), then add it here."); if (window.CMS) CMS.open(); return; }
        if (names.length === 1) return go(names[0]);
        E().cmsPick(fr.left + x * z, fr.top + y * z, false, go); });
      return;
    }
    E().markStep();
    // the first item in an empty section goes into a Stack (2026-11-09: "why does Layers still show the single item?"),
    // a centred column the width of the section, so what comes next lines up with it; a freely drawn item stays free
    if (!R && E().topSections().includes(host) && !host.children.length && !host.textContent.trim() && window.Inspector && Inspector.setFor) {
      const st = doc().createElement("div"); st.setAttribute("data-gs-stack", ""); host.appendChild(st);
      Inspector.setFor(st, { display: "flex", "flex-direction": "column", "align-items": "center", gap: "16px", width: "100%" }, true);
      if (Inspector.holdPinned) Inspector.holdPinned(st);
      host = st;
    }
    if (kind === "form" || kind === "form2") {                        // a ready form in the layout (forms-ui.js), never placed freely
      const f = window.FormUI.build(doc(), kind === "form2"); host.insertBefore(f, spotIn(host, x, y)); window.FormUI.styleNew();
      E().save(); E().select(f); return say(kind === "form2" ? "Multi-step form added. Manage its steps in the panel on the right." : "Form added. Set where its messages go in the panel on the right.");
    }
    if (kind.startsWith("mq-")) {                                    // an item ticker (ticker-ui.js / gsticker.js): logos, pictures, cards, words
      const b = window.TickerUI.build(doc(), kind.slice(3)); host.insertBefore(b, spotIn(host, x, y));
      E().save(); E().select(b); return say(`${NAMES[kind]} added. Click any item to change it; add more in the panel on the right.`);
    }
    if (kind.startsWith("sl-")) {                                    // a slider (slider-ui.js / gsslider.js): pictures, cards, reviews, big slides
      const b = window.SliderUI.build(doc(), kind.slice(3)); host.insertBefore(b, spotIn(host, x, y));
      E().save(); E().select(b); return say(`${NAMES[kind]} added. Click any slide to change it; add more in the panel on the right.`);
    }
    if (kind === "faq" || kind === "faq2") {                          // a FAQ (faq-ui.js / gsfaq.js)
      const b = window.FaqUI.build(doc(), kind); host.insertBefore(b, spotIn(host, x, y));
      E().save(); E().select(b); return say("FAQ added. Double-click a question or answer to type; add more in the panel on the right.");
    }
    if (kind === "video") {                                           // a video (media-ui.js / gsvideo.js): upload, YouTube or Vimeo
      const b = window.VideoUI.build(doc(), {}); host.insertBefore(b, spotIn(host, x, y));
      E().save(); E().select(b); return say("Video added. Upload one or paste a YouTube or Vimeo link in the panel on the right.");
    }
    if (kind === "booking") {                                         // a Cal.com / Calendly calendar (media-ui.js / gsbooking.js)
      const b = window.BookingUI.build(doc(), {}); host.insertBefore(b, spotIn(host, x, y));
      E().save(); E().select(b); return say("Booking calendar added. Paste your Cal.com or Calendly link in the panel on the right.");
    }
    if (kind === "embed") {                                           // custom HTML / CSS / JS in a sealed frame (embed-ui.js / gsembed.js)
      const b = window.EmbedUI.build(doc(), {}); host.insertBefore(b, spotIn(host, x, y));
      E().save(); E().select(b); return say("Embed code added. Paste your code in the panel on the right.");
    }
    if (kind === "pop" || kind === "pop-video") {                     // a popup (media-ui.js / gspopup.js): lives at the end of the page
      const b = window.PopupUI.build(doc(), kind); doc().body.appendChild(b);
      // dropped on a button or link: that one opens it straight away
      const t = doc().elementFromPoint ? doc().elementFromPoint(x, y) : null, a = t && t.closest && t.closest("a, button");
      if (a && a.tagName === "A" && !a.closest("[data-gs-pop]")) a.setAttribute("href", "#" + b.id);
      E().save(); E().select(b.querySelector(".gs-pop-body > *") || b);
      return say(a && a.tagName === "A" ? "Popup added: that button now opens it. Change what's in it right here." : "Popup added. Pick a button and set its Link to this popup to open it.");
    }
    if (kind === "ticker") {                                          // a smart ticker (gsblocks.js), edited from its own card
      const t0 = doc().createElement("template"); t0.innerHTML = window.GSBlocks.ticker.html({});
      const tk = t0.content.firstElementChild; tk.setAttribute("data-gs-user", ""); host.insertBefore(tk, spotIn(host, x, y));
      E().save(); E().select(tk); return say("Ticker added. Change its words, speed and colours in the panel on the right.");
    }
    const el = make(kind), I = window.Inspector;
    if (R && inRow(host)) R = null;             // in a ticker it joins the row (never a free, floating item)
    // in a link, a button or a shared component it joins what is there too: a free item is placed from the section, so a
    // picture drawn in the logo landed far away over the hero, and on other pages somewhere else again (2026-11-11)
    if (R && host.closest("a, button, [data-gs-part]")) { if (kind === "image" || kind === "rect" || kind === "circle") R = { ...R, inflow: true }; else R = null; }
    // drawn inside a Stack or grid, it joins that layout in order (tester report 2026-11-17: every drawn text or picture came out
    // Absolute, Top 494 / Left 49.1%, floating over the Stack): a picture or shape keeps the size it was drawn, a text hugs its words
    if (R && !R.inflow && /flex|grid/.test(cs(host).display)) { if (kind === "text") R = null; else R = { ...R, inflow: true }; }
    if (R && !R.inflow) host.appendChild(el); else host.insertBefore(el, spotIn(host, x, y));
    const W = R ? Math.max(8, Math.round(R.w)) : kind === "line" ? 240 : kind === "image" ? 320 : kind === "magic" ? 0 : 160, H = R ? Math.max(kind === "line" ? 2 : 8, Math.round(R.h)) : kind === "image" || kind === "magic" ? 0 : 160;
    // a new text has no margins of its own: the site's paragraph spacing (18px above and below) showed as Margin T18 / B18 on it
    if (kind === "text") { I.setFor(el, { margin: "0px" }, true); if (R && R.w > 24) I.setFor(el, { width: W + "px", "max-width": "100%" }, true);
      const hc = cs(host); if (/flex/.test(hc.display) && hc.flexDirection.startsWith("column") && hc.alignItems === "center") I.setFor(el, { "text-align": "center" }, true); }   // in a centred stack (a new section) the words centre too
    else if (kind === "image") I.setFor(el, looks(kind, W, H), true);
    else if (kind === "magic") el.setAttribute("style", Object.entries(looks(kind, W, H)).map(([k, v]) => `${k}:${v}`).join(";"));   // on the box: it goes with it when the AI builds the part
    else {
      I.setFor(el, looks(kind, W, H), true);
      if (kind === "div" && I.holdPinned) I.holdPinned(el);           // a new Div starts Relative (Framer: it holds what is pinned in it)
      const hc = cs(host);                                            // centred words around it: the shape sits in the middle too
      if (!R && !/flex|grid/.test(hc.display) && /center/.test(hc.textAlign)) I.setFor(el, { "margin-left": "auto", "margin-right": "auto" }, true);
    }
    if (R && R.inflow) I.setFor(el, { "flex-shrink": "0" }, true);    // in the row, at the size it was drawn
    else if (R && F() && F().makeFree) {                              // drawn: free, at exactly the spot it was drawn
      F().makeFree(el);
      const r = el.getBoundingClientRect(), c = cs(el), b = F().bucket(), cb = el.offsetParent || el.parentElement;
      I.setFor(el, { top: Math.round((parseFloat(c.top) || 0) + R.y - r.top) + "px", left: F().pct((parseFloat(c.left) || 0) + R.x - r.left, cb.clientWidth || 1) }, b);
      if (b === true && kind !== "text") I.setFor(el, { width: W + "px" }, "phone");   // on phones it joins the flow, at its own size
    }
    E().save(); E().select(el);
    if (kind === "text") E().editText(el);
    if (kind === "image") say("Picture spot added. Click it to choose your picture, or use Replace image on the right.");
    if (kind === "magic") magicAsk(el);
  }

  // ---------- Spark (the owner's name, 2026-11-01): say what should go here, the AI builds it on that spot ----------
  // its layer is named from the request at once (data-gs-name, what Layers shows), and the AI keeps that name on what it builds
  const SMALL = new Set(["a", "an", "the", "with", "and", "of", "for", "to", "in", "on", "my", "our", "some", "that", "this", "showing", "show"]);
  const nameFrom = (t) => { const w = String(t).replace(/[^\p{L}\p{N}\s-]/gu, " ").split(/\s+/).filter(Boolean);
    const core = []; for (const x of w) { if (core.length && SMALL.has(x.toLowerCase())) break; if (!SMALL.has(x.toLowerCase()) && !/^\d+$/.test(x)) core.push(x); if (core.length === 3) break; }
    return (core.length ? core : ["New part"]).map((x) => x.length > 1 && x === x.toUpperCase() ? x : x[0].toUpperCase() + x.slice(1).toLowerCase()).join(" ").slice(0, 32); };   // FAQ stays FAQ
  const IDEAS = ["Pricing table with 3 plans", "Customer reviews", "Contact form", "FAQ", "Logo strip of clients", "Stats with big numbers", "Team members", "Newsletter sign-up"];
  function magicAsk(el) {
    const old = $("mgPop"); if (old) old.remove();
    const w = document.createElement("div"); w.id = "mgPop"; w.className = "mgpop"; w.setAttribute("role", "dialog"); w.setAttribute("aria-label", "Ask AI");
    w.innerHTML = `<div class="mg-h"><span class="mg-badge"><svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 3.5l1.6 4.4a2 2 0 001.2 1.2l4.4 1.6-4.4 1.6a2 2 0 00-1.2 1.2L12 17.9l-1.6-4.4a2 2 0 00-1.2-1.2L4.8 10.7l4.4-1.6a2 2 0 001.2-1.2z"/></svg></span>
        <div><b>Ask AI · what should go here?</b><span>Describe it and the AI builds it on this spot, in your site's style.</span></div><button type="button" class="mg-x" aria-label="Cancel">×</button></div>
      <div class="mg-box"><textarea rows="3" placeholder="e.g. Three pricing cards: Starter, Pro and Team, with the Pro card highlighted"></textarea>
        <button type="button" class="mg-go" disabled aria-label="Create"><svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 19V5.5M6 11l6-6 6 6"/></svg></button></div>
      <div class="mg-ideas">${IDEAS.map((x) => `<button type="button">${x}</button>`).join("")}</div>
      <p class="mg-foot">Enter to create · Esc cancels</p>`;
    document.body.appendChild(w);
    // under the spot (or above it when there's no room), inside the window
    const fr = $("site").getBoundingClientRect(), z = (E().zoom || 1), r = el.getBoundingClientRect(), W = 420;
    const x = fr.left + (r.left + r.width / 2) * z - W / 2, yB = fr.top + r.bottom * z + 12, H = w.offsetHeight || 260;
    w.style.left = Math.max(12, Math.min(x, innerWidth - W - 12)) + "px";
    w.style.top = (yB + H < innerHeight - 12 ? yB : Math.max(12, fr.top + r.top * z - H - 12)) + "px";
    const ta = w.querySelector("textarea"), go = w.querySelector(".mg-go");
    const fit = () => { go.disabled = !ta.value.trim(); };
    let sent = false;
    const close = (cancel) => {
      w.remove(); removeEventListener("keydown", key, true); document.removeEventListener("pointerdown", off, true);
      if (cancel && !sent && el.isConnected) { el.remove(); E().save(); E().select(null); }        // nothing asked: the spot goes again
    };
    const send = () => {
      const t = ta.value.trim(); if (!t) return; sent = true; close(false);
      const sec = E().sectionOf(el), head = sec && sec.querySelector("h1,h2,h3"), prev = el.previousElementSibling, page = String(E().page || "index.html").replace(/\.html$/, "");
      const nm = nameFrom(t); el.setAttribute("data-gs-name", nm); E().save(); E().select(null);
      window.sendMsg(`On the ${page} page${head ? `, in the section whose heading is "${head.textContent.trim().replace(/\s+/g, " ").slice(0, 60)}"` : ""}, I placed an empty box marked data-gs-magic="${el.getAttribute("data-gs-magic")}"` +
        (prev && prev.textContent.trim() ? ` (right after "${prev.textContent.trim().replace(/\s+/g, " ").slice(0, 60)}")` : "") +
        `. Replace that box with this, built right there: ${t}. Make it a real, finished part of the page in the site's own style (fonts, colors, corners, spacing), sized to fit that spot, with real content for this business. Remove the placeholder look and the data-gs-magic attribute. Put data-gs-name="${nm}" on the new part's outer box (its layer name). Change nothing else on the page.`);
      if (window.toast) toast(`The AI is building "${nm}"…`);
    };
    const key = (e) => { if (e.key === "Escape") { e.preventDefault(); e.stopImmediatePropagation(); close(true); } else if (e.key === "Enter" && !e.shiftKey && document.activeElement === ta) { e.preventDefault(); send(); } };
    const off = (e) => { if (!w.contains(e.target)) close(true); };
    addEventListener("keydown", key, true); setTimeout(() => document.addEventListener("pointerdown", off, true), 0);
    w.querySelector(".mg-x").onclick = () => close(true);
    w.querySelectorAll(".mg-ideas button").forEach((b) => b.onclick = () => { ta.value = b.textContent; fit(); ta.focus(); });
    ta.oninput = fit; go.onclick = send; setTimeout(() => ta.focus(), 30);
  }

  // ---------- pointer (inside the page; runs before the other canvas handlers) ----------
  function preview(R, kind) {
    const d = doc(); let p = d.getElementById("gs-ed-draw");
    if (!p) { p = d.createElement("div"); p.id = "gs-ed-draw"; d.body.appendChild(p); }
    p.style.cssText = `position:fixed;z-index:2147483646;pointer-events:none;left:${R.x}px;top:${R.y}px;width:${R.w}px;height:${kind === "line" ? 2 : kind === "text" ? Math.max(R.h, 24) : R.h}px;` +
      (kind === "text" ? "border:1px dashed #3b82f6;" : `background:rgba(59,130,246,.18);border:1px solid #3b82f6;${kind === "circle" ? "border-radius:50%;" : ""}`);
  }
  function clearPreview() { const p = doc() && doc().getElementById("gs-ed-draw"); if (p) p.remove(); }
  function rect(s, e) {
    let w = e.clientX - s.x, h = e.clientY - s.y;
    if (e.shiftKey && s.kind !== "line" && s.kind !== "text") { const m = Math.max(Math.abs(w), Math.abs(h)); w = Math.sign(w || 1) * m; h = Math.sign(h || 1) * m; }
    if (s.kind === "line") h = 2;
    return { x: Math.min(s.x, s.x + w), y: Math.min(s.y, s.y + h), w: Math.abs(w), h: Math.abs(h) };
  }
  const stop = (e) => { e.preventDefault(); e.stopImmediatePropagation(); };
  D.down = (e) => {
    if (e.button !== 0) return;
    const gk = e.target.closest && e.target.closest("[data-gs-gk]");    // an end of the gradient line (inspector)
    if (gk && window.Inspector && Inspector.gradGrab) { stop(e); return Inspector.gradGrab(e); }
    const h = e.target.closest && e.target.closest("[data-gs-rz]");
    if (h && D.on() && D.canvas()) { stop(e); try { h.setPointerCapture(e.pointerId); } catch (x) {} return rzStart(h.getAttribute("data-gs-rz"), e); }
    if (!tool || !D.on()) return;
    stop(e);
    st = { kind: tool, t: e.target, x: e.clientX, y: e.clientY, on: false };
    try { e.target.setPointerCapture(e.pointerId); } catch (x) {}   // a drag that leaves the page still ends here
  };
  D.move = (e) => {
    if (rz) { stop(e); return rzMove(e); }
    if (!st) return;
    stop(e);
    if (!st.on && Math.hypot(e.clientX - st.x, e.clientY - st.y) < 4) return;
    st.on = true; preview(rect(st, e), st.kind);
  };
  D.up = (e) => {
    if (rz) { stop(e); E().movedAt = Date.now(); return rzEnd(); }
    if (!st) return;
    const s = st; st = null; stop(e); E().movedAt = Date.now();       // the click after it picks nothing
    clearPreview();
    tool = null; D.sync();                                            // one thing per pick, like Figma
    add(s.kind, s.t, s.x, s.y, s.on ? rect(s, e) : null);
  };

  // ---------- keys: T R O L pick a tool, Esc lets go ----------
  D.key = (e) => {
    if (!D.on() || e.metaKey || e.ctrlKey || e.altKey) return;
    const t = e.target;
    if (E().typing() || (t && (/^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName) || t.isContentEditable))) return;
    if (E().overlayOpen && E().overlayOpen()) return;
    if (e.key === "Escape" && (tool || st)) { st = null; clearPreview(); tool = null; D.sync(); e.preventDefault(); e.stopImmediatePropagation(); return; }
    const k = KEYS[(e.key || "").toLowerCase()]; if (!k || e.shiftKey) return;
    if (!D.canvas()) return;
    e.preventDefault(); D.pick(k);
  };
  document.addEventListener("keydown", D.key, true);

  // ---------- resize handles on a picked shape, added text or free item ----------
  const userish = (el) => el.hasAttribute("data-gs-user") || el.hasAttribute("data-gs-free") || el.hasAttribute("data-gs-magic");
  // any item on the page can be sized by dragging (2026-11-11: "allow to change any item's width or height manually
  // with drag"): its right edge sets the width, its bottom edge the height, the corner both. Not a whole section (its
  // padding handles do that), not words inside a text, not a CMS list's items (they follow the item design).
  const inflow = (el) => {
    const d = el.ownerDocument; if (el === d.body || el === d.documentElement || E().topSections().includes(el)) return false;
    if (el.closest("[data-gs-generated], template, [data-gs-collection], .gs-tk")) return false;
    const c = cs(el); if (/^(inline|contents|none|table-row|table-cell)$/.test(c.display)) return false;
    return !(el.id || "").startsWith("gs-ed-");
  };
  let szMemo = { el: null, t: 0, v: false };           // the handles redraw every frame: the check runs a few times a second
  const sizable = (el) => { if (!el || !el.isConnected || (el.hasAttribute && el.hasAttribute("data-gs-group"))) return false; const now = Date.now();
    const dv = E().domVer ? E().domVer() : null;        // the page unchanged since: the same answer (no new search of its sections)
    if (szMemo.el === el && (now - szMemo.t < 400 || (dv && szMemo.dv === dv))) return szMemo.v;
    const v = userish(el) ? !why(el) : inflow(el); szMemo = { el, t: now, v, dv }; return v; };
  const TEXTY = /^(H[1-6]|P|LI|LABEL|BLOCKQUOTE|FIGCAPTION|DT|DD)$/;
  const DIRS = ["nw", "n", "ne", "e", "se", "s", "sw", "w"];
  function dirsFor(el) {
    // every side and corner (2026-11-12: "why only 3 points always? Also, why the corner point?"): any edge sets that
    // size, a corner sets both; a text: its width only (its lines set the height; the width handles on its sides do the rest)
    if (!userish(el)) return TEXTY.test(el.tagName) ? ["e"] : DIRS;
    const free = /absolute|fixed/.test(cs(el).position), shape = el.hasAttribute("data-gs-shape"), line = el.getAttribute("data-gs-shape") === "line";
    if (line || !shape) return free ? ["w", "e"] : ["e"];            // a line and a text: width only
    return ["nw", "ne", "se", "sw"];                                  // a shape: the 4 corners only (2026-11-09)
  }
  function handles() {
    const d = doc(); if (!d || !d.body) return;
    const el = D.on() && D.canvas() && !E().typing() && !(window.Multi && Multi.count() > 1) ? E().cur() : null;
    let box = d.getElementById("gs-ed-rsz");
    if (!sizable(el)) { if (box && !rz) box.remove(); return; }
    const want = dirsFor(el).join(",");
    if (!box) { box = d.createElement("div"); box.id = "gs-ed-rsz"; box.style.cssText = "position:fixed;inset:0;pointer-events:none;z-index:2147483645"; d.body.appendChild(box); }
    if (box.dataset.d !== want) {
      box.dataset.d = want;
      const cur = (k) => k.length === 2 ? k + "-resize" : k === "e" || k === "w" ? "ew-resize" : "ns-resize";
      // the whole edge takes the drag, not only the small square (2026-11-11: "when I try to reduce width by dragging,
      // it doesn't work; it should work smoothly" — an 8px square was easy to miss, and then the item moved instead)
      box.innerHTML = dirsFor(el).filter((k) => k.length === 1).map((k) => `<b data-gs-rz="${k}" data-strip style="position:absolute;pointer-events:auto;cursor:${cur(k)}"></b>`).join("")
        + dirsFor(el).map((k) => `<i data-gs-rz="${k}" style="position:absolute;width:10px;height:10px;margin:-5px 0 0 -5px;box-sizing:border-box;background:#fff;border:1.5px solid #3b82f6;border-radius:2px;pointer-events:auto;cursor:${cur(k)}"></i>`).join("");
    }
    const r = el.getBoundingClientRect(), z = Math.max(0.5, Math.min(2, 1 / ((window.Editor && Editor.zoom) || 1))), T = 10 * z;
    // nothing moved: nothing written (builder speed 2026-12-02: the handles were re-styled every frame, a style recalculation
    // of the whole page ~60 times a second while something was selected)
    const key = [want, r.left, r.top, r.width, r.height, z, (window.Editor && Editor.zoom) || 1].join(",");
    if (box._k === key) return; box._k = key;
    box.querySelectorAll("[data-gs-rz]").forEach((h) => {
      const k = h.dataset.gsRz;
      if (h.hasAttribute("data-strip")) {                     // a thin band along the edge: 4px inside, 6px outside
        const v = k === "e" || k === "w";
        Object.assign(h.style, v ? { left: (k === "e" ? r.right - 4 * z : r.left - 6 * z) + "px", top: r.top + "px", width: T + "px", height: Math.max(0, r.height) + "px" }
          : { left: r.left + "px", top: (k === "s" ? r.bottom - 4 * z : r.top - 6 * z) + "px", width: Math.max(0, r.width) + "px", height: T + "px" });
        return;
      }
      const x = k.includes("w") ? r.left : k.includes("e") ? r.right : (r.left + r.right) / 2, y = k.includes("n") ? r.top : k.includes("s") ? r.bottom : (r.top + r.bottom) / 2;
      h.style.left = x + "px"; h.style.top = y + "px"; h.style.transform = `scale(${z})`;
      // a small thing (a 40 × 40 number badge) gets small corner handles only: big squares on every side buried it
      // (Editor feedback 2026-11-14 #1); its edges still drag along the whole side
      const small = Math.min(r.width, r.height) * ((window.Editor && Editor.zoom) || 1) < 64;
      h.style.width = h.style.height = (small ? 7 : 10) + "px"; h.style.margin = small ? "-3.5px 0 0 -3.5px" : "-5px 0 0 -5px";
      h.style.display = small && k.length === 1 ? "none" : "";
    });
  }
  (function loop() { try { handles(); } catch (x) {} requestAnimationFrame(loop); })();

  function rzStart(dir, e) {
    const el = E().cur(); if (!sizable(el)) return;
    const c = cs(el), r = el.getBoundingClientRect();
    rz = { el, dir, x: e.clientX, y: e.clientY, w: r.width, h: r.height, free: /absolute|fixed/.test(c.position), top: parseFloat(c.top) || 0, left: parseFloat(c.left) || 0,
           ratio: r.width / Math.max(1, r.height), on: false, keep: el.getAttribute("style") || "", any: !userish(el), minH: parseFloat(c.minHeight) || 0, fit: c.objectFit === "fill",
           lock: (window.Inspector && Inspector.ratioLock && Inspector.ratioLock(el)) || 0,
           // a box whose width leaves out its padding and border (box-sizing: content-box): the drag sets the outer size, so the
           // number written is the outer size minus them (it came out wider than where the mouse let go)
           padW: c.boxSizing === "content-box" ? (parseFloat(c.paddingLeft) || 0) + (parseFloat(c.paddingRight) || 0) + (parseFloat(c.borderLeftWidth) || 0) + (parseFloat(c.borderRightWidth) || 0) : 0,
           padH: c.boxSizing === "content-box" ? (parseFloat(c.paddingTop) || 0) + (parseFloat(c.paddingBottom) || 0) + (parseFloat(c.borderTopWidth) || 0) + (parseFloat(c.borderBottomWidth) || 0) : 0 };
  }
  function rzMove(e) {
    const s = rz, el = s.el;
    if (!s.on) { if (Math.hypot(e.clientX - s.x, e.clientY - s.y) < 2) return; s.on = true; E().markStep(); el.setAttribute("data-gs-ed-style", s.keep); doc().documentElement.style.userSelect = "none"; }
    let dx = e.clientX - s.x, dy = e.clientY - s.y;
    const k = s.dir, sx = k.includes("e") ? 1 : k.includes("w") ? -1 : 0, sy = k.includes("s") ? 1 : k.includes("n") ? -1 : 0, mid = e.altKey && s.free ? 2 : 1;
    let w = s.w + sx * dx * mid, h = s.h + sy * dy * mid;
    if (e.shiftKey && el.hasAttribute("data-gs-shape") && el.getAttribute("data-gs-shape") !== "line") {   // keep the shape
      if (!sy) h = w / s.ratio; else if (!sx) w = h * s.ratio; else if (Math.abs(sx * dx) > Math.abs(sy * dy)) h = w / s.ratio; else w = h * s.ratio;
    }
    if (s.lock) {                                   // ratio locked (Size panel): the width leads, the height follows by itself
      if (!sx) w = h * s.lock; else if (sy && Math.abs(sy * dy) * s.lock > Math.abs(sx * dx)) w = h * s.lock;
      w = Math.max(8, Math.round(w)); s.nw = Math.max(1, w - s.padW); s.nh = null;
      el.style.setProperty("width", s.nw + "px", "important"); el.style.setProperty("max-width", "none", "important");
      if (s.free) { s.nl = sx < 0 ? s.left + (s.w - w) : s.left; s.nt = s.top; el.style.setProperty("left", Math.round(s.nl) + "px", "important"); }
      return;
    }
    w = Math.max(8, Math.round(w)); h = Math.max(el.getAttribute("data-gs-shape") === "line" ? 1 : 8, Math.round(h));
    s.nw = Math.max(1, w - s.padW); s.nh = (sy || e.shiftKey) ? Math.max(1, h - s.padH) : null;
    el.style.setProperty("width", s.nw + "px", "important"); el.style.setProperty("max-width", "none", "important");
    if (s.nh != null && (el.hasAttribute("data-gs-shape") || s.any)) { el.style.setProperty("height", s.nh + "px", "important"); if (s.any && s.nh < s.minH) el.style.setProperty("min-height", "0px", "important");
      if (s.any && /^(IMG|VIDEO)$/.test(el.tagName) && s.fit) el.style.setProperty("object-fit", "cover", "important"); }
    if (s.any && !sx) { delete s.nw; el.style.removeProperty("width"); el.style.removeProperty("max-width"); if (s.keep) el.setAttribute("style", s.keep); el.style.setProperty("height", s.nh + "px", "important"); if (s.nh < s.minH) el.style.setProperty("min-height", "0px", "important"); }
    if (s.free) {                                                     // the far side stays put (or the centre, with Alt)
      s.nl = mid === 2 ? s.left - (w - s.w) / 2 : sx < 0 ? s.left + (s.w - w) : s.left;
      const oh = s.nh != null ? s.nh + s.padH : s.h;                // the outer height, like s.h
      s.nt = mid === 2 ? s.top - (oh - s.h) / 2 : sy < 0 ? s.top + (s.h - oh) : s.top;
      el.style.setProperty("left", Math.round(s.nl) + "px", "important"); el.style.setProperty("top", Math.round(s.nt) + "px", "important");
    }
  }
  function rzEnd() {
    const s = rz; rz = null; doc().documentElement.style.userSelect = "";
    if (!s.on) return;
    const el = s.el, I = window.Inspector;
    el.removeAttribute("data-gs-ed-style"); if (s.keep) el.setAttribute("style", s.keep); else el.removeAttribute("style");
    const p = s.nw != null ? { width: s.nw + "px", "max-width": "100%" } : {};
    // drawn wider than the box it sits in (2026-11-15: a picture "always going back to its original size" — the
    // saved max-width 100% pulled it back to the box): the size drawn holds, reaching past the box like in Framer (a box
    // that hides overflow crops it); phones keep it within the screen
    let wide = false;
    if (s.nw != null && !s.free && el.parentElement) { const pc = cs(el.parentElement), room = el.parentElement.clientWidth - (parseFloat(pc.paddingLeft) || 0) - (parseFloat(pc.paddingRight) || 0);
      if (s.nw + s.padW > room + 1) { p["max-width"] = "none"; wide = true; } }
    // in a row that shares out its space (flex: 1), a width alone does nothing: it stops growing and starts from that width
    { const pc = el.parentElement ? cs(el.parentElement) : null, c = cs(el), along = pc && /flex/.test(pc.display) ? (pc.flexDirection.startsWith("column") ? "h" : "w") : "";
      if (along === "w" && s.nw != null && (parseFloat(c.flexGrow) > 0 || c.flexBasis !== "auto")) Object.assign(p, { "flex-grow": "0", "flex-basis": "auto" });
      if (along === "h" && s.nh != null && (parseFloat(c.flexGrow) > 0 || c.flexBasis !== "auto")) Object.assign(p, { "flex-grow": "0", "flex-basis": "auto" }); }
    if (s.nh != null && (el.hasAttribute("data-gs-shape") || s.any)) { p.height = s.nh + "px"; if (s.any && s.nh < s.minH) p["min-height"] = "0px";
      // a picture given its own height fills it without stretching (crops like a photo frame)
      if (s.any && /^(IMG|VIDEO)$/.test(el.tagName) && s.fit) p["object-fit"] = "cover"; }
    if (s.free) { const cb = el.offsetParent || el.parentElement; p.top = Math.round(s.nt) + "px"; p.left = F().pct(s.nl, cb.clientWidth || 1); }
    const bk = F() ? F().bucket() : true;
    I.setFor(el, p, bk);
    if (wide && bk !== "phone") I.setFor(el, { "max-width": "100%" }, "phone");
    E().save(); E().select(el);
  }
})();
