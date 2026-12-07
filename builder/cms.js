// The CMS page (Framer / Webflow style): collections on the left, a table of items, an editor sheet for one item,
// and a fields editor. Everything lives in the site's cms/ folder; saving rebuilds the pages that show it.
(function () {
  const C = window.CMS = { data: null, coll: null, q: "", item: null };
  const api = (name, opts) => (window.GS && GS.otherTab && opts && opts.method === "POST") ? Promise.resolve(new Response(JSON.stringify({ error: "other_tab" }), { status: 409 })) : fetch(`${P}/w/${GS.ws.id}/api/${name}`, { credentials: "same-origin", ...(opts || {}), headers: { "X-GSW": "1", ...(window.siteHdr ? siteHdr() : {}), ...((opts || {}).headers || {}) } });
  const post = (name, body) => api(name, { method: "POST", body: JSON.stringify(body), headers: { "Content-Type": "application/json" } });
  const SVG = (p, s) => `<svg viewBox="0 0 24 24" width="${s || 16}" height="${s || 16}" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${p}</svg>`;
  const IC = {
    coll: SVG('<rect x="3" y="4" width="18" height="16" rx="2.5"/><path d="M3 9h18M8 4v16"/>'), plus: SVG('<path d="M12.001 5.00003V19.002" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="1.5"/><path d="M19.002 12.002L4.99998 12.002" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="1.5"/>'),
    x: SVG('<path d="M18 6 6 18M6 6l12 12"/>'), search: SVG('<path d="M17 17L21 21" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="1.5"/><path d="M19 11C19 6.58172 15.4183 3 11 3C6.58172 3 3 6.58172 3 11C3 15.4183 6.58172 19 11 19C15.4183 19 19 15.4183 19 11Z" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="1.5"/>', 15),
    fields: SVG('<path d="M4 6h16M4 12h16M4 18h10"/>'), grip: SVG('<circle cx="9" cy="6" r="1"/><circle cx="15" cy="6" r="1"/><circle cx="9" cy="12" r="1"/><circle cx="15" cy="12" r="1"/><circle cx="9" cy="18" r="1"/><circle cx="15" cy="18" r="1"/>', 14),
    trash: SVG('<path d="M19.5 5.5L18.88 15.53C18.72 18.09 18.64 19.37 18 20.29C17.68 20.74 17.27 21.13 16.8 21.42C15.84 22 14.56 22 11.99 22C9.42 22 8.14 22 7.18 21.41C6.7 21.13 6.3 20.74 5.98 20.28C5.34 19.36 5.26 18.08 5.1 15.52L4.5 5.5"/><path d="M3 5.5H21M16.06 5.5L15.37 4.09C14.92 3.16 14.69 2.69 14.3 2.4C14.22 2.33 14.12 2.27 14.03 2.22C13.59 2 13.07 2 12.03 2C10.97 2 10.44 2 10 2.23C9.9 2.29 9.8 2.35 9.72 2.41C9.32 2.72 9.1 3.2 8.66 4.17L8.05 5.5"/>', 15),
    up: SVG('<path d="M17.9998 15C17.9998 15 13.5809 9.00001 11.9998 9C10.4187 8.99999 5.99985 15 5.99985 15" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="1.5"/>', 14), down: SVG('<path d="M18 9.00005C18 9.00005 13.5811 15 12 15C10.4188 15 6 9 6 9" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="1.5"/>', 14), back: SVG('<path d="M15 6C15 6 9.00001 10.4189 9 12C8.99999 13.5812 15 18 15 18" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="1.5"/>'),
    img: SVG('<circle cx="7.5" cy="7.5" r="1.5" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="1.5"/><path d="M2.5 12C2.5 7.52166 2.5 5.28249 3.89124 3.89124C5.28249 2.5 7.52166 2.5 12 2.5C16.4783 2.5 18.7175 2.5 20.1088 3.89124C21.5 5.28249 21.5 7.52166 21.5 12C21.5 16.4783 21.5 18.7175 20.1088 20.1088C18.7175 21.5 16.4783 21.5 12 21.5C7.52166 21.5 5.28249 21.5 3.89124 20.1088C2.5 18.7175 2.5 16.4783 2.5 12Z" stroke="currentColor" stroke-width="1.5"/><path d="M5 21C9.37246 15.775 14.2741 8.88406 21.4975 13.5424" stroke="currentColor" stroke-width="1.5"/>', 20),
    dup: SVG('<rect x="8.5" y="8.5" width="12" height="12" rx="2.5"/><path d="M15.5 8.5V6a2.5 2.5 0 0 0-2.5-2.5H6A2.5 2.5 0 0 0 3.5 6v7A2.5 2.5 0 0 0 6 15.5h2.5"/>', 15),
    more: SVG('<circle cx="5" cy="12" r="1.6" fill="currentColor" stroke="none"/><circle cx="12" cy="12" r="1.6" fill="currentColor" stroke="none"/><circle cx="19" cy="12" r="1.6" fill="currentColor" stroke="none"/>', 16),
    sheet: SVG('<rect x="3" y="3" width="18" height="18" rx="2.5"/><path d="M3 9h18M3 15h18M9 3v18"/>', 15),
    page: SVG('<path d="M14 3H7.5A2.5 2.5 0 0 0 5 5.5v13A2.5 2.5 0 0 0 7.5 21h9a2.5 2.5 0 0 0 2.5-2.5V8z"/><path d="M14 3v5h5M8.5 13h7M8.5 17h4"/>', 15),
    spark: SVG('<path d="M12 3l1.8 4.7L18.5 9.5l-4.7 1.8L12 16l-1.8-4.7L5.5 9.5l4.7-1.8z"/>'),
  };
  // field types, as people know them
  const TYPES = [["text", "Text", '<path d="M5 6h14M12 6v13"/>'], ["richtext", "Rich text", '<path d="M4 6h16M4 11h16M4 16h10"/>'], ["image", "Image", '<circle cx="7.5" cy="7.5" r="1.5" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="1.5"/><path d="M2.5 12C2.5 7.52166 2.5 5.28249 3.89124 3.89124C5.28249 2.5 7.52166 2.5 12 2.5C16.4783 2.5 18.7175 2.5 20.1088 3.89124C21.5 5.28249 21.5 7.52166 21.5 12C21.5 16.4783 21.5 18.7175 20.1088 20.1088C18.7175 21.5 16.4783 21.5 12 21.5C7.52166 21.5 5.28249 21.5 3.89124 20.1088C2.5 18.7175 2.5 16.4783 2.5 12Z" stroke="currentColor" stroke-width="1.5"/><path d="M5 21C9.37246 15.775 14.2741 8.88406 21.4975 13.5424" stroke="currentColor" stroke-width="1.5"/>'],
    ["date", "Date", '<rect x="3" y="5" width="18" height="16" rx="2.5"/><path d="M3 10h18M8 3v4M16 3v4"/>'], ["link", "Link", '<path d="M9.14339 10.691L9.35031 10.4841C11.329 8.50532 14.5372 8.50532 16.5159 10.4841C18.4947 12.4628 18.4947 15.671 16.5159 17.6497L13.6497 20.5159C11.671 22.4947 8.46279 22.4947 6.48405 20.5159C4.50532 18.5372 4.50532 15.329 6.48405 13.3503L6.9484 12.886" stroke="currentColor" stroke-linecap="round" stroke-width="1.5"/><path d="M17.0516 11.114L17.5159 10.6497C19.4947 8.67095 19.4947 5.46279 17.5159 3.48405C15.5372 1.50532 12.329 1.50532 10.3503 3.48405L7.48405 6.35031C5.50532 8.32904 5.50532 11.5372 7.48405 13.5159C9.46279 15.4947 12.671 15.4947 14.6497 13.5159L14.8566 13.309" stroke="currentColor" stroke-linecap="round" stroke-width="1.5"/>'],
    ["number", "Number", '<path d="M14 21L18 3" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="1.5"/><path d="M6 21L10 3" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="1.5"/><path d="M5 8H21" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="1.5"/><path d="M3 16H19" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="1.5"/>'], ["boolean", "Switch", '<rect x="2" y="7" width="20" height="10" rx="5"/><circle cx="16" cy="12" r="3"/>'],
    ["select", "Select", '<circle cx="12" cy="12" r="9"/><path d="m8 11 4 4 4-4"/>'], ["color", "Color", '<circle cx="12" cy="12" r="9"/><path d="M12 3a9 9 0 0 1 0 18"/>'],
    ["reference", "Reference", '<path d="M9.5 14.5l5-5"/><path d="M11 7.5l1.6-1.6a3.5 3.5 0 0 1 5 5L16 12.5M13 16.5l-1.6 1.6a3.5 3.5 0 0 1-5-5L8 11.5"/>'],
    ["multireference", "Multi-reference", '<rect x="3" y="4" width="8" height="7" rx="2"/><rect x="13" y="13" width="8" height="7" rx="2"/><path d="M11 7.5h3a2.5 2.5 0 0 1 2.5 2.5v3"/><path d="M3 15h6M3 19h6"/>']];
  const tIcon = (t) => SVG((TYPES.find((x) => x[0] === t) || TYPES[0])[2], 14);
  const TDESC = { text: "Names, titles, short lines", richtext: "Long text with headings", image: "A photo or picture", date: "A day, like a post date",
    link: "A web address", number: "Prices, counts, ratings", boolean: "On or off, like Featured", select: "One choice from a list", color: "A colour swatch",
    reference: "One item from another collection, like a post's category", multireference: "Several items from another collection, like tags" };
  // reference fields (2026-11-14) are stored as {type: "select", ref, multiple}; the screens show them as their own kinds
  const kindOf = (f) => f && f.ref ? (f.multiple ? "multireference" : "reference") : (f && f.type) || "text";
  const refVals = (v) => Array.isArray(v) ? v.map(String).filter(Boolean) : typeof v === "string" ? v.split(",").map((x) => x.trim()).filter(Boolean) : [];
  const DDCHEV = '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"><path d="M18 9s-4.4 6-6 6-6-6-6-6"/></svg>';
  const DDTICK = '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg>';
  // a custom dropdown (more than two choices, 2026-11-13); multi = several picks with ticks, the menu stays open
  const dd = (key, opts, cur, multi, ph, none) => {
    const on = (v) => multi ? (cur || []).includes(v) : String(cur ?? "") === String(v);
    const shown = multi ? opts.filter(([v]) => on(v)).map(([, l]) => l).join(", ") : ((opts.find(([v]) => on(v)) || [])[1] || "");
    return `<div class="vdd cms-dd" data-dd="${esc(key)}"${multi ? " data-multi" : ""}><button type="button" class="vdd-b" aria-haspopup="listbox" aria-expanded="false"><span class="${shown ? "" : "fdd-ph"}" data-ph="${esc(ph || "Choose…")}">${esc(shown || ph || "Choose…")}</span>${DDCHEV}</button>
      <div class="vdd-m" role="listbox" hidden>${opts.length ? opts.map(([v, l, d, ic]) => `<button type="button" role="option" data-v="${esc(v)}" class="${on(v) ? "on" : ""}${d ? " rich" : ""}" aria-selected="${on(v)}">${ic ? `<em class="dd-ic">${ic}</em>` : ""}<span>${esc(l)}${d ? `<i>${esc(d)}</i>` : ""}</span>${on(v) ? DDTICK : ""}</button>`).join("") : `<span class="cms-ref-none">${esc(none || "Nothing to pick yet")}</span>`}</div></div>`;
  };
  function wireDd(root, pick) {
    root.querySelectorAll("[data-dd]").forEach((w) => {
      const bt = w.querySelector(".vdd-b"), m = w.querySelector(".vdd-m"), multi = w.hasAttribute("data-multi");
      const shut = () => { m.hidden = true; bt.setAttribute("aria-expanded", "false"); w.classList.remove("open"); document.removeEventListener("pointerdown", out, true); };
      const out = (e) => { if (!w.contains(e.target)) shut(); };
      bt.onclick = (e) => { e.preventDefault(); if (!m.hidden) return shut(); m.hidden = false; bt.setAttribute("aria-expanded", "true"); w.classList.add("open"); document.addEventListener("pointerdown", out, true); const o = m.querySelector(".on") || m.querySelector("[data-v]"); o && o.focus(); };
      m.onclick = (e) => { e.preventDefault(); const o = e.target.closest("[data-v]"); if (!o) return;
        if (multi) { const was = o.classList.toggle("on"); o.setAttribute("aria-selected", was); o.innerHTML = `<span>${o.querySelector("span").innerHTML}</span>${was ? DDTICK : ""}`;
          const picked = [...m.querySelectorAll(".on")]; const sp = bt.querySelector("span"); sp.textContent = picked.map((x) => x.textContent).join(", ") || sp.dataset.ph || "Choose…"; sp.className = picked.length ? "" : "fdd-ph"; }
        else { shut(); m.querySelectorAll("[data-v]").forEach((x) => { const y = x === o; x.classList.toggle("on", y); x.setAttribute("aria-selected", y); x.innerHTML = `${x.querySelector(".dd-ic") ? x.querySelector(".dd-ic").outerHTML : ""}<span>${x.querySelector("span").innerHTML}</span>${y ? DDTICK : ""}`; }); bt.querySelector("span").textContent = (o.querySelector("span").firstChild || o).textContent; bt.querySelector("span").className = ""; }
        pick(w.dataset.dd, o.dataset.v, multi, w); };
      m.onkeydown = (e) => { const os = [...m.querySelectorAll("[data-v]")], i = os.indexOf(document.activeElement);
        if (e.key === "ArrowDown" || e.key === "ArrowUp") { e.preventDefault(); (os[(i + (e.key === "ArrowDown" ? 1 : os.length - 1)) % os.length] || os[0]).focus(); }
        if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); shut(); bt.focus(); } };
    });
  }
  // rich text toolbar (2026-10-25): text style, bold / italic / underline, link, lists, quote, clear, undo / redo
  const RI = (d) => `<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
  const RT = {
    bold: ["Bold (⌘B)", RI('<path d="M7 5h6a3.5 3.5 0 0 1 0 7H7zM7 12h7a3.5 3.5 0 0 1 0 7H7z" stroke-width="2"/>')],
    italic: ["Italic (⌘I)", RI('<path d="M14 5h-4M14 19h-4M14 5l-4 14"/>')],
    underline: ["Underline (⌘U)", RI('<path d="M7 4v7a5 5 0 0 0 10 0V4M5 20h14"/>')],
    link: ["Link (⌘K)", RI('<path d="M10 14a4 4 0 0 0 5.66 0l3-3a4 4 0 0 0-5.66-5.66l-1 1"/><path d="M14 10a4 4 0 0 0-5.66 0l-3 3a4 4 0 0 0 5.66 5.66l1-1"/>')],
    insertUnorderedList: ["Bullet list", RI('<path d="M9 6h11M9 12h11M9 18h11"/><circle cx="4.5" cy="6" r=".9" fill="currentColor"/><circle cx="4.5" cy="12" r=".9" fill="currentColor"/><circle cx="4.5" cy="18" r=".9" fill="currentColor"/>')],
    insertOrderedList: ["Numbered list", RI('<path d="M10 6h10M10 12h10M10 18h10M4 5l1.5-1V9M3.5 14.5a1.5 1.5 0 0 1 3 .5c0 1-3 2.5-3 3.5h3"/>')],
    image: ["Add a photo", RI('<rect x="3" y="4" width="18" height="16" rx="3"/><circle cx="8.5" cy="9.5" r="1.5"/><path d="M21 15l-5-5L6 20"/>')],
    video: ["Add a YouTube video", RI('<path d="M2.5 12c0-3 .2-4.6.6-5.4.4-.8 1.2-1.3 2.1-1.4C6.6 5 9.3 5 12 5s5.4 0 6.8.2c.9.1 1.7.6 2.1 1.4.4.8.6 2.4.6 5.4s-.2 4.6-.6 5.4c-.4.8-1.2 1.3-2.1 1.4-1.4.2-4.1.2-6.8.2s-5.4 0-6.8-.2c-.9-.1-1.7-.6-2.1-1.4-.4-.8-.6-2.4-.6-5.4z"/><path d="M10 9.5v5l4.5-2.5z" fill="currentColor"/>')],
    align: ["Align text", ""],
    blockquote: ["Quote", RI('<path d="M6 17h3l2-4V7H5v6h3M14 17h3l2-4V7h-6v6h3"/>')],
    removeFormat: ["Clear formatting", RI('<path d="M6 5h12M10 5l-3 14M4 19l16-16" /><path d="M13 13l6 6M19 13l-6 6"/>')],
    undo: ["Undo (⌘Z)", RI('<path d="M9 14L4 9l5-5"/><path d="M4 9h10.5a5.5 5.5 0 0 1 0 11H11"/>')],
    redo: ["Redo (⇧⌘Z)", RI('<path d="M15 14l5-5-5-5"/><path d="M20 9H9.5a5.5 5.5 0 0 0 0 11H13"/>')],
  };
  const RI_EXPAND = RI('<path d="M14 4h6v6M10 20H4v-6M20 4l-7 7M4 20l7-7"/>'), RI_SHRINK = RI('<path d="M19 11h-6V5M5 13h6v6M13 11l7-7M11 13l-7 7"/>');
  const AL_I = { left: RI('<path d="M4 6h16M4 10h10M4 14h16M4 18h10"/>'), center: RI('<path d="M4 6h16M7 10h10M4 14h16M7 18h10"/>'), right: RI('<path d="M4 6h16M10 10h10M4 14h16M10 18h10"/>') };
  RT.align[1] = AL_I.left;
  const rtBtn = (a) => `<button type="button" data-rt="${a}" title="${RT[a][0]}" aria-label="${RT[a][0]}">${RT[a][1]}</button>`;
  const rtBar = () => `<div class="cms-rtbar" role="toolbar" aria-label="Text formatting">
      <span class="cms-rtsel"><select data-rtblock aria-label="Text style"><option value="p">Text</option><option value="h2">Heading 2</option><option value="h3">Heading 3</option></select></span><i class="cms-rtsep"></i>
      ${["bold", "italic", "underline", "link"].map(rtBtn).join("")}<i class="cms-rtsep"></i><span class="cms-rtalw">${rtBtn("align")}<span class="cms-rtal" hidden role="menu">${["left", "center", "right"].map((a) => `<button type="button" role="menuitemradio" data-ral="${a}" title="${{ left: "Align left", center: "Centre", right: "Align right" }[a]}" aria-label="${{ left: "Align left", center: "Centre", right: "Align right" }[a]}">${AL_I[a]}</button>`).join("")}</span></span>${["insertUnorderedList", "insertOrderedList", "blockquote"].map(rtBtn).join("")}<i class="cms-rtsep"></i>${["image", "video", "removeFormat"].map(rtBtn).join("")}
      <span class="cms-rtend"><button type="button" data-rtfull title="Full screen" aria-label="Write in full screen">${RI_EXPAND}</button></span></div>`;
  const rtH = (k) => { try { const v = +localStorage.getItem("gs-rt-h:" + k); return v >= 90 && v <= 1200 ? v : 200; } catch (e) { return 200; } };
  const IMGSET = '<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" aria-hidden="true"><path d="M4 7h9M17 7h3M4 17h3M11 17h9"/><circle cx="15" cy="7" r="2"/><circle cx="9" cy="17" r="2"/></svg>';
  const GRIP = '<svg viewBox="0 0 24 24" width="14" height="14" fill="currentColor" aria-hidden="true"><circle cx="9" cy="6" r="1.5"/><circle cx="15" cy="6" r="1.5"/><circle cx="9" cy="12" r="1.5"/><circle cx="15" cy="12" r="1.5"/><circle cx="9" cy="18" r="1.5"/><circle cx="15" cy="18" r="1.5"/></svg>';
  const tName = (t) => (TYPES.find((x) => x[0] === t) || TYPES[0])[1];
  const refTitle = (target, slug) => { const tc = C.data && C.data.collections[target]; const it = tc && (tc.items || []).find((x) => x.slug === slug); return it ? titleOf(tc, it) : null; };
  const label = (fd) => fd.label || fd.name.replace(/[_-]+/g, " ").replace(/^./, (c) => c.toUpperCase());
  const siteUrl = (v) => !v ? "" : /^(https?:|data:)/.test(v) ? v : `${GS.ws.base}/p/site/${encodeURI(v)}`;
  const slugify = (s) => String(s || "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 80);
  const coll = () => C.data.collections[C.coll];
  const titleField = (c) => (c.fields || []).find((f) => /^(title|name|heading)$/.test(f.name)) || (c.fields || []).find((f) => f.type === "text");
  const titleOf = (c, it) => (titleField(c) && it[titleField(c).name]) || it.slug || "Untitled";
  const imgField = (c) => (c.fields || []).find((f) => f.type === "image");
  const $v = () => document.getElementById("cmsView");
  function toast(t) {
    if (window.gsToast) return gsToast(t);
    let el = document.getElementById("dToast"); if (!el) { el = document.createElement("div"); el.id = "dToast"; el.className = "dtoast"; document.body.appendChild(el); }
    el.textContent = t; el.classList.add("on"); clearTimeout(el._t); el._t = setTimeout(() => el.classList.remove("on"), 3200);
  }

  // ---------- open / close ----------
  C.open = async (focus) => {
    if (window.Editor && Editor.flush) await Editor.flush();
    document.body.classList.add("cms-open"); $v().hidden = false;
    $v().innerHTML = `<div class="cms-loading"><span class="spin"></span> Opening your CMS…</div>`;
    await load();
    const names = Object.keys(C.data.collections);
    if (focus) { const [c, slug] = String(focus).split(":"); if (C.data.collections[c]) { C.coll = c; draw(); const i = C.data.collections[c].items.findIndex((x) => x.slug === slug); if (i >= 0) sheet(i); return; } }
    if (!C.coll || !C.data.collections[C.coll]) C.coll = names[0] || null;
    draw();
  };
  // another tab of this browser changed the CMS (multi-tab editing, 2026-12-06): the open list reads it again, unless an
  // item is open or a change of this screen is waiting (that one merges with the newest items when it saves)
  C.remote = async () => {
    if (!document.body.classList.contains("cms-open") || C.pending.size || C.item != null || $v().contains(document.activeElement) && /^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement.tagName) || document.querySelector(".cms-sheet-wrap")) return;
    try { await load(); if (document.body.classList.contains("cms-open") && !C.pending.size) draw(); } catch (e) {}
  };
  C.close = () => {
    document.body.classList.remove("cms-open"); $v().hidden = true; $v().innerHTML = "";
    if (C.changed && window.Editor) { C.changed = false; Editor.load(); }       // the page shows the new content
  };
  // a big list from a spreadsheet (2026-10-24: an import brings 10 items per list, the rest come this way)
  function sheetImport() {
    const c = coll(), name = C.coll, cols = (c.fields || []).map((f) => label(f));
    const w = document.createElement("div"); w.className = "dlg-wrap";
    w.innerHTML = `<div class="dlg sheet-dlg" role="dialog" aria-modal="true"><h3>Add items from a spreadsheet</h3>
      <p>Add many ${esc(c.label || name)} at once. Use a CSV file from Excel, Google Sheets or Numbers, or the export file of your old site (Webflow, Shopify, Squarespace CSV, or a WordPress export).</p>
      <ol class="sh-steps"><li><a href="${GS.ws.base}/api/cms/csv?collection=${encodeURIComponent(name)}" download>Download the spreadsheet</a> — it has the right columns${c.items.length ? ` and your ${c.items.length} item${c.items.length === 1 ? "" : "s"}` : ""}.</li>
        <li>Fill in a row per item: <span class="sh-cols">${cols.map(esc).join(", ")}</span>. Photos can be web addresses.</li>
        <li>Upload it here.</li></ol>
      <label class="sh-drop"><input type="file" accept=".csv,.tsv,.txt,.xml" hidden><b>Choose a file</b><span>.csv or WordPress .xml · up to 2,000 items</span></label>
      <label class="sh-mode"><input type="checkbox" data-replace> Replace the items that are there now (otherwise new rows are added, and rows with the same slug update their item)</label>
      <p class="sh-msg" data-msg></p>
      <div class="dlg-acts"><button class="btn sm" data-n>Close</button></div></div>`;
    document.body.appendChild(w);
    const msg = w.querySelector("[data-msg]"), inp = w.querySelector("input[type=file]");
    w.querySelector("[data-n]").onclick = () => w.remove(); w.onclick = (e) => { if (e.target === w) w.remove(); };
    inp.onchange = async () => {
      const f = inp.files[0]; if (!f) return;
      if (f.size > 24 * 1024 * 1024) { msg.textContent = "That file is too big (24 MB at most)."; return; }
      if (w.querySelector("[data-replace]").checked && !(await gsConfirm(`Every item in ${c.label || name} now is replaced by the rows in the file.`, { title: "Replace all items?", yes: "Replace", danger: true }))) { inp.value = ""; return; }
      msg.className = "sh-msg"; msg.textContent = "Adding your items…";
      const r = await api(`cms/csv?collection=${encodeURIComponent(name)}&name=${encodeURIComponent(f.name)}&mode=${w.querySelector("[data-replace]").checked ? "replace" : "add"}`,
        { method: "POST", body: await f.arrayBuffer(), headers: { "Content-Type": "application/octet-stream" } });
      const d = await r.json().catch(() => ({})); inp.value = "";
      if (!r.ok) { msg.className = "sh-msg err"; msg.textContent = d.error === "ai_busy" ? "The AI is changing your site. Try again when it's done." : (d.error || "That file couldn't be read."); return; }
      msg.className = "sh-msg ok";
      msg.innerHTML = `<b>${d.added} added${d.updated ? `, ${d.updated} updated` : ""}${d.skipped ? `, ${d.skipped} empty rows skipped` : ""}.</b>`
        + (d.images ? ` Photos are being copied in now (${d.images}); they appear over the next few minutes.` : "")
        + (d.unmatched && d.unmatched.length ? `<br><span>Not used (no matching field): ${d.unmatched.map(esc).join(", ")}.</span>` : "")
        + (d.errors && d.errors.length ? `<br><span>${d.errors.map((e) => /bilvo\.io\/pricing/i.test(e) ? esc(e.replace(/:?\s*https?:\/\/\S+$/, ".")) + ` <a href="${esc(((window.GS && GS.me && GS.me.store) || "https://bilvo.io") + "/pricing")}" target="_blank" rel="noopener">See plans</a>` : esc(e)).join(" ")}</span>` : "");
      C.changed = true; await load(); draw();
    };
  }
  // ---------- saving safely next to the AI (2026-10-25) ----------
  // Each collection remembers what this screen loaded (C.base). A save says which version it started from; if the AI
  // (or another tab) changed the collection since, the server sends the newest items and only what changed here is put
  // on top of them, asking first when both changed the same item. While the AI works, a save waits on screen and goes
  // in by itself when the AI is done; and the CMS reloads itself when the AI finishes.
  C.base = {}; C.pending = new Set();
  // app.js before a forced sign-in again: every change waiting here goes out now (→ true when nothing is left waiting)
  C.flush = async () => { for (const n of [...C.pending]) { if (C.data && C.data.collections && C.data.collections[n]) await saveItems(n, true); } return !C.pending.size; };
  const copy = (x) => JSON.parse(JSON.stringify(x));
  const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
  // an item's key: its id, else its web address (slug); an item renamed in the editor carries its old key (__k) so the
  // merge still sees it as the same item (the server drops __k)
  const keyOf = (it) => it && (it.__k || it._id || it.slug) || null;
  async function load() {
    const r = await api("cms"); const fresh = await r.json().catch(() => ({ collections: {} }));
    if (!fresh.collections) fresh.collections = {};
    for (const n of C.pending) if (C.data && C.data.collections && C.data.collections[n] && fresh.collections[n]) fresh.collections[n].items = C.data.collections[n].items;   // a waiting save stays on screen
    for (const [n, c] of Object.entries(fresh.collections)) if (!C.pending.has(n)) C.base[n] = { version: c.version, items: copy(c.items || []) };
    C.data = fresh;
  }
  const keysOk = (list) => { const ks = list.map(keyOf); return ks.every(Boolean) && new Set(ks).size === ks.length; };
  // this screen's changes (from what it loaded) put on top of the newest items
  async function merge(n, theirs, mine, base) {
    const c = C.data.collections[n] || { fields: [] }, nm = (x) => titleOf(c, x);
    // items without a web address, or two with the same one, can't be matched up safely: the customer picks a side
    if (!keysOk(base) || !keysOk(theirs) || !keysOk(mine.filter((x) => base.some((y) => keyOf(y) === keyOf(x))))) {
      const keep = await gsConfirm("This list was changed while you were editing, probably by the AI. Keep your version of the whole list, or use the newer one?",
        { title: "Changed in two places", yes: "Keep mine", no: "Use the newer one" });
      return keep ? mine : theirs;
    }
    const bmap = new Map(base.map((x) => [keyOf(x), x])), mmap = new Map(mine.filter(keyOf).map((x) => [keyOf(x), x])), tmap = new Map(theirs.map((x) => [keyOf(x), x]));
    const plain = (x) => { if (!x) return x; const y = { ...x }; delete y.__k; return y; };
    const edited = mine.filter((x) => keyOf(x) && bmap.has(keyOf(x)) && !same(plain(x), bmap.get(keyOf(x))));
    const added = mine.filter((x) => !keyOf(x) || !bmap.has(keyOf(x)));
    const removed = base.filter((x) => !mmap.has(keyOf(x))).map(keyOf);
    // field by field (2026-12-06, the same site in two tabs: one changed an item's title, the other its photo — both stay):
    // a clash only when the newer list changed the same FIELD of the same item differently from this screen
    const fmerge = (bx, mx, tx) => {
      const out = { ...tx }, hit = []; const m0 = plain(mx);
      for (const k of new Set([...Object.keys(bx), ...Object.keys(m0)])) {
        if (same(m0[k], bx[k])) continue;                         // not changed here: theirs stays
        if (!same(tx[k], bx[k]) && !same(tx[k], m0[k])) hit.push(k);
        if (k in m0) out[k] = m0[k]; else delete out[k];
      }
      if (mx.__k) out.__k = mx.__k;
      return [out, hit.length ? hit : false];
    };
    const fm = new Map(edited.filter((x) => tmap.has(keyOf(x))).map((x) => [x, fmerge(bmap.get(keyOf(x)), x, tmap.get(keyOf(x)))]));
    const clash = edited.filter((x) => fm.has(x) && fm.get(x)[1]);
    let keepMine = true;
    if (clash.length) {
      keepMine = await gsConfirm(`While you were editing, ${clash.length === 1 ? `"${nm(clash[0])}" was` : clash.length + " of the same items were"} also changed in the same place (in another tab, or by the AI). Keep your version, or use the newer one?`,
        { title: "Changed in two places", yes: "Keep mine", no: "Use the newer one" });
    }
    let out = theirs.map((x) => { const m = mmap.get(keyOf(x)); if (!m || !edited.includes(m)) return x;
      if (clash.includes(m)) {                                      // the same field changed in both: that field from the side
        if (keepMine) return fm.get(m)[0];                          // picked; every other field keeps both sides' changes
        const o = { ...fm.get(m)[0] }; for (const k of fm.get(m)[1]) { if (k in x) o[k] = x[k]; else delete o[k]; } return o;
      }
      return fm.has(m) ? fm.get(m)[0] : m; });                        // different fields: both changes in
    for (const m of edited) if (!tmap.has(keyOf(m)) && keepMine) out.push(m);     // they removed it, you edited it: yours comes back
    out = out.filter((x) => !removed.includes(keyOf(x)));
    out = [...added, ...out];
    const order = mine.map(keyOf).filter(Boolean), bOrder = base.map(keyOf);
    if (!same(order.filter((k) => bmap.has(k)), bOrder.filter((k) => mmap.has(k)))) {           // you reordered: your order, newer items after
      const pos = new Map(order.map((k, i) => [k, i]));
      out.sort((a, b) => (pos.has(keyOf(a)) ? pos.get(keyOf(a)) : 1e6) - (pos.has(keyOf(b)) ? pos.get(keyOf(b)) : 1e6));
    }
    return out;
  }
  const inFlight = new Set();
  async function saveItems(n, quiet) {
    if (inFlight.has(n)) { await new Promise((r) => { const t = setInterval(() => { if (!inFlight.has(n)) { clearInterval(t); r(); } }, 120); }); }
    inFlight.add(n);
    try {
      // what this save is about, copied now: a reload while it is on its way can't swap it for the server's copy
      let mine = copy(C.data.collections[n].items), base = copy(C.base[n] || { version: "", items: [] });
      for (let round = 0; round < 3; round++) {
        const r = await post("cms", { collection: n, items: mine, base: base.version || "" });
        const d = await r.json().catch(() => ({}));
        if (r.ok) {
          const was = C.pending.delete(n); C.changed = true;
          if (C.data.collections[n]) C.data.collections[n].items = mine;
          await load();
          if (round) toast("Saved, together with the newer changes made meanwhile.");
          else if (was && quiet) toast("Your CMS change is saved.");
          if (was || round) draw();
          return true;
        }
        if (r.status === 409 && d.error === "changed" && Array.isArray(d.items)) {
          mine = await merge(n, d.items, mine, base.items || []);
          base = { version: d.version, items: copy(d.items) };
          if (C.data.collections[n]) C.data.collections[n].items = mine;
          continue;
        }
        if (r.status === 409 && d.error === "ai_busy") {
          const first = !C.pending.has(n); C.pending.add(n); waitForAi();
          if (first) toast("The AI is working on your site. Your change saves by itself when it's done.");
          banner();
          return "waiting";
        }
        // the plan's CMS items are used up (Free: 1,000 per site): the upgrade popup, and the screen goes back to what's saved,
        // so the item that didn't fit never blocks the next change to this list
        if (d.limit === "cms") { C.pending.delete(n); banner(); if (window.gsUpgrade) gsUpgrade(d.error); else gsAlert(d.error); await load(); draw(); return false; }
        // anything else ends the wait: the change can't go in by itself, so the customer is told
        if (C.pending.delete(n)) { banner(); gsAlert(`Your change to ${c_label(n)} couldn't be saved: ${d.error === "other_tab" ? "this site is open in another tab" : d.error || "please try again"}.`); }
        else if (!quiet) toast("Couldn't save: " + (d.error || "please try again"));
        return false;
      }
      if (!quiet) toast("Couldn't save: this list keeps changing. Try again in a moment.");
      return false;
    } finally { inFlight.delete(n); }
  }
  const c_label = (n) => { const c = C.data && C.data.collections[n]; return c ? (c.label || n) : n; };
  // a save waiting for the AI: tried again every few seconds (the server says when the AI is free)
  let waitT = null, waitRun = false;
  function waitForAi() {
    if (waitT) return;
    waitT = setInterval(async () => {
      if (waitRun) return; waitRun = true;              // one try at a time, never two of the same save
      try {
        if (!C.pending.size) { clearInterval(waitT); waitT = null; banner(); return; }
        for (const n of [...C.pending]) { if (!C.data.collections[n]) { C.pending.delete(n); continue; } if (await saveItems(n, true) === "waiting") break; }
        banner();
      } finally { waitRun = false; }
    }, 4000);
  }
  function banner() {
    const v = $v(); if (!v) return;
    let b = v.querySelector(".cms-wait");
    if (!C.pending.size) { if (b) b.remove(); return; }
    const host = v.querySelector(".cms-main") || v;
    if (!b) { b = document.createElement("div"); b.className = "cms-wait"; b.setAttribute("role", "status"); host.prepend(b); }
    b.innerHTML = `<span class="spin"></span><span>The AI is working on your site. Your change is safe here and saves by itself when it's done.</span>`;
  }
  // the AI finished (busy → free) while the CMS is open: show its changes (a waiting save goes first, merged)
  let wasBusy = false, refRun = false;
  setInterval(async () => {
    const busy = !!(window.GS && GS.busy), ended = wasBusy && !busy; wasBusy = busy;   // noted before any wait: one refresh per finish
    if (!ended || refRun || !document.body.classList.contains("cms-open") || !C.data) return;
    refRun = true;
    try {
      while (document.querySelector(".cms-sheet-wrap, .dlg-wrap")) await new Promise((r) => setTimeout(r, 800));   // after the open item is closed
      if (!document.body.classList.contains("cms-open")) return;
      const before = Object.fromEntries(Object.entries(C.data.collections).map(([n, c]) => [n, c.version]));
      for (const n of [...C.pending]) await saveItems(n, true);
      await load();
      if (Object.entries(C.data.collections).some(([n, c]) => before[n] !== c.version)) { draw(); toast("Updated with the AI's latest changes."); }
    } finally { refRun = false; }
  }, 2500);
  addEventListener("beforeunload", (e) => { if (C.pending.size) { e.preventDefault(); e.returnValue = ""; } });

  // ---------- the page ----------
  function draw() { drawPage(); banner(); overNote(); }    // the waiting-save notice survives every redraw
  // Free plan (2026-11-14: 1,000 CMS items per site): a site with more (an import, the AI) is told that only the first
  // 1,000 show on the live site, with the way to see plans
  function overNote() {
    const v = $v(), fl = window.GS && GS.me && GS.me.free_limits; if (!v || !fl || !C.data) return;
    const n = Object.values(C.data.collections).reduce((a, c) => a + ((c.items || []).length), 0), host = v.querySelector(".cms-main");
    let b = v.querySelector(".cms-over");
    if (n < fl.cms_items || !host) { if (b) b.remove(); return; }
    if (!b) { b = document.createElement("div"); b.className = "cms-wait cms-over"; b.setAttribute("role", "status"); host.prepend(b); }
    b.innerHTML = `<span>${n > fl.cms_items ? `This site has ${n.toLocaleString()} CMS items. The Free plan includes 1,000 per site, so only the first 1,000 show on your live site.` : "This site has used its 1,000 CMS items on the Free plan."} <a href="${esc(((GS.me && GS.me.store) || "https://bilvo.io") + "/pricing")}" target="_blank" rel="noopener">See plans</a></span>`;
  }
  function drawPage() {
    const names = Object.keys(C.data.collections), v = $v();
    const side = `<aside class="cms-side"><div class="cms-side-h"><button class="cms-back" data-c="close" title="Back to the site">${IC.back}<span>Site</span></button><b>CMS</b></div>
      <p class="cms-cap">Collections</p>
      <nav class="cms-nav">${names.map((n) => { const c = C.data.collections[n]; return `<div class="cms-nirow"><button class="cms-ni${n === C.coll ? " on" : ""}" data-coll="${esc(n)}">${IC.coll}<span>${esc(c.label || n)}</span><i>${c.items.length}</i></button><button type="button" class="cms-nimore" data-cmore="${esc(n)}" title="More" aria-label="More for ${esc(c.label || n)}">${IC.more}</button></div>`; }).join("")}</nav>
      <button class="cms-newcol" data-c="newcoll">${IC.plus}<span>New collection</span></button></aside>`;
    v.innerHTML = side + `<section class="cms-main">${names.length ? mainHtml() : emptyHtml()}</section>`;
    wire();
  }
  function emptyHtml() {
    const ideas = ["Blog posts", "Team members", "Events", "Products", "Jobs", "Customer reviews"];
    return `<div class="cms-empty"><div class="cms-empty-ic">${IC.coll}</div><h2>Manage your content in one place</h2>
      <p>Collections hold the things you add to over time, like posts, team members or events. Bilvo designs where they appear on your site.</p>
      <div class="cms-ideas">${ideas.map((x) => `<button data-idea="${esc(x)}">${IC.plus}${esc(x)}</button>`).join("")}</div>
      <button class="btn sm light" data-c="newcoll">Something else</button></div>`;
  }
  function cols(c) {
    const t = titleField(c);                     // every field in the order set in Fields (the title is the Name column)
    return (c.fields || []).filter((f) => f !== t).slice(0, 10);
  }
  function cell(f, v) {
    if (f.ref) { const ns = refVals(v).map((x) => refTitle(f.ref, x)).filter(Boolean);       // a deleted item is simply gone
      return ns.length ? ns.slice(0, 3).map((n) => `<span class="cms-tag">${esc(n)}</span>`).join(" ") + (ns.length > 3 ? ` +${ns.length - 3}` : "") : `<span class="cms-nil">—</span>`; }
    if (v === undefined || v === null || v === "") return `<span class="cms-nil">—</span>`;
    if (f.type === "boolean") return `<span class="cms-pill${v ? " on" : ""}">${v ? "Yes" : "No"}</span>`;
    if (f.type === "select") return `<span class="cms-tag">${esc(v)}</span>`;
    if (f.type === "date") { const d = new Date(v); return isNaN(d) ? esc(v) : d.toLocaleDateString([], { day: "numeric", month: "short", year: "numeric" }); }
    if (f.type === "color") return `<span class="cms-sw" style="background:${esc(v)}"></span>${esc(v)}`;
    if (f.type === "image") return `<img class="cms-mini" src="${esc(siteUrl(v))}" alt="">`;
    return esc(String(v).replace(/<[^>]+>/g, " ").slice(0, 80));
  }
  function mainHtml() {
    const c = coll(), q = C.q.trim().toLowerCase(), cs = cols(c), im = cs.some((f) => f.type === "image") ? null : imgField(c);
    const drafts = c.items.filter((i) => i._draft).length;
    const rows = c.items.map((it, i) => ({ it, i })).filter(({ it }) => !q || (titleOf(c, it) + " " + (it.slug || "")).toLowerCase().includes(q));
    const grid = `grid-template-columns: 30px 28px minmax(220px, 2fr) ${cs.map(() => "minmax(110px, 1fr)").join(" ")} 110px`;
    // several picked at once (2026-11-20: "Multi-select and delete should be available"): a tick per row, Shift for a run
    pruneSel(c); const shownKeys = rows.map(({ it }) => keyOf(it)), nSel = shownKeys.filter((k) => C.sel.has(k)).length;
    const allOn = rows.length && nSel === rows.length, someOn = nSel > 0 && !allOn;
    const tick = (on, attrs, lab) => `<label class="cms-tick" title="${lab}"><input type="checkbox" ${attrs}${on ? " checked" : ""} aria-label="${lab}"><i></i></label>`;
    return `<header class="cms-head"><div><h2>${esc(c.label || C.coll)}</h2><span>${c.items.length} item${c.items.length === 1 ? "" : "s"}${drafts ? ` · ${drafts} draft${drafts === 1 ? "" : "s"}` : ""}${c.sort ? ` · sorted by ${esc(c.sort.replace(/^-/, ""))} on your site` : ""}</span></div>
        <label class="cms-search">${IC.search}<input id="cmsQ" value="${esc(C.q)}" placeholder="Search items" autocomplete="off"></label>
        ${c.used ? "" : `<button class="btn sm cms-show" data-c="show" title="Not on your site yet: the AI builds a page for it">${IC.spark}Show on site</button>`}
        ${window.GS && GS.me && GS.me.imports ? `<button class="btn sm" data-c="sheet" title="Add many items at once from a spreadsheet (CSV) or a WordPress export">${IC.sheet}Import from spreadsheet</button>` : ""}
        <button class="btn sm" data-c="itempage" title="${c.path ? "Design the page every item gets" : "Give every item its own page, like a blog article"}">${IC.page}${c.path ? "Item page" : "Add item pages"}</button>
        <button class="btn sm" data-c="fields">${IC.fields}Fields</button><button class="btn sm light" data-c="new">${IC.plus}New item</button></header>
      <div class="cms-table" role="table">
        <div class="cms-tr cms-th" style="${grid}" role="row">${rows.length ? tick(allOn, `data-selall${someOn ? " data-some" : ""}`, allOn ? "Clear the selection" : "Select all") : "<span></span>"}<span></span><span>Name</span>${cs.map((f) => `<span>${tIcon(kindOf(f))}${esc(label(f))}</span>`).join("")}<span>Status</span></div>
        ${rows.length ? rows.map(({ it, i }) => `<div class="cms-tr${C.sel.has(keyOf(it)) ? " picked" : ""}" style="${grid}" role="row" data-i="${i}" draggable="${q ? "false" : "true"}">
            ${tick(C.sel.has(keyOf(it)), `data-pick="${i}"`, "Select " + esc(titleOf(c, it)))}
            <span class="cms-grip" title="Drag to reorder">${IC.grip}</span>
            <span class="cms-name">${im ? (it[im.name] ? `<img src="${esc(siteUrl(it[im.name]))}" alt="">` : `<i class="cms-noimg">${IC.img}</i>`) : ""}<span><b>${esc(titleOf(c, it))}${it._sample ? `<i class="cms-sample" title="Made by the AI as a stand-in: replace it with your real content">Sample</i>` : ""}</b>${cs.some((f) => f.name === "slug") ? "" : `<em>/${esc(it.slug || "")}</em>`}</span></span>
            ${cs.map((f) => `<span class="cms-td">${cell(f, it[f.name])}</span>`).join("")}
            <span><span class="cms-status${it._draft ? " draft" : ""}"><i></i>${it._draft ? "Draft" : "Published"}</span><button type="button" class="cms-dupb" data-dup="${i}" title="Duplicate" aria-label="Duplicate ${esc(titleOf(c, it))}">${IC.dup}</button></span></div>`).join("")
          : `<div class="cms-none">${q ? `No items match "${esc(C.q)}".` : `No items yet. <button class="linkbtn" data-c="new">Add the first one</button>`}</div>`}
      </div>${C.sel.size ? `<div class="cms-selbar" role="toolbar" aria-label="Selected items"><b>${C.sel.size} selected</b>
        <button type="button" class="btn sm" data-bulk="dup">${IC.dup}Duplicate</button><button type="button" class="btn sm" data-bulk="pub">Publish</button>
        <button type="button" class="btn sm" data-bulk="draft">Make draft</button><button type="button" class="btn sm cms-del" data-bulk="del">${IC.trash}Delete</button>
        <button type="button" class="ibtn" data-bulk="clear" title="Clear the selection" aria-label="Clear the selection">${IC.x}</button></div>` : ""}${undoBarHtml()}`;
  }
  // ---------- picking several items + the Undo strip (2026-11-20) ----------
  C.sel = new Set(); let lastPick = null, undoIt = null;
  function pruneSel(c) { const have = new Set(c.items.map(keyOf)); [...C.sel].forEach((k) => { if (!have.has(k)) C.sel.delete(k); }); }
  const undoBarHtml = () => undoIt ? `<div class="cms-undo" role="status"><span>${esc(undoIt.msg)}</span><button type="button" class="linkbtn" data-undo>Undo</button><button type="button" class="ibtn" data-undox aria-label="Close">${IC.x}</button></div>` : "";
  function offerUndo(msg, run) {                       // a strip with Undo for a few seconds after a delete
    clearTimeout(offerUndo.t); undoIt = { msg, run }; draw(); offerUndo.t = setTimeout(() => { undoIt = null; const u = document.querySelector("#cmsView .cms-undo"); if (u) u.remove(); }, 12000);
  }
  // how many items elsewhere link to these items (they lose the link)
  function linkUsers(collName, slugs) {
    const out = []; Object.entries(C.data.collections).forEach(([n2, c2]) => (c2.fields || []).filter((f) => f.ref === collName).forEach((f) => {
      const k2 = (c2.items || []).filter((x) => refVals(x[f.name]).some((s_) => slugs.includes(s_))).length; if (k2) out.push(`${k2} ${c2.label || n2}`); }));
    return out;
  }
  async function bulk(kind) {
    const c = coll(), keys = new Set(C.sel), picked = c.items.filter((it) => keys.has(keyOf(it))); if (!picked.length) return;
    if (kind === "clear") { C.sel.clear(); return draw(); }
    const before = JSON.parse(JSON.stringify(c.items)), n = picked.length, word = n === 1 ? "item" : "items";
    if (kind === "del") {
      const users = linkUsers(C.coll, picked.map((x) => x.slug));
      if (!(await gsConfirm(`${n} ${word} come${n === 1 ? "s" : ""} off your site too.${users.length ? ` ${users.join(" and ")} lose their link to ${n === 1 ? "it" : "them"}.` : ""} You can undo it right after.`,
        { title: `Delete ${n} ${word}?`, yes: `Delete ${n} ${word}`, danger: true }))) return;
      c.items = c.items.filter((it) => !keys.has(keyOf(it)));
    } else if (kind === "pub" || kind === "draft") {
      picked.forEach((it) => { it._draft = kind === "draft"; });
    } else if (kind === "dup") {
      const tf = titleField(c), taken = new Set(c.items.map((x) => x.slug)), out = [];
      c.items.forEach((it) => { out.push(it); if (!keys.has(keyOf(it))) return;
        const cp = JSON.parse(JSON.stringify(it)); delete cp._id; delete cp._sample; delete cp.__k;
        if (tf) cp[tf.name] = String(it[tf.name] || "").replace(/\s*\(copy( \d+)?\)$/, "") + " (copy)";
        const base = (it.slug || "item").replace(/-copy(-\d+)?$/, "") + "-copy"; let sl = base, k = 2; while (taken.has(sl)) sl = base + "-" + k++;
        taken.add(sl); cp.slug = sl; cp._draft = true; out.push(cp); });
      c.items = out;
    }
    const ok = await saveItems(C.coll); if (!ok) { await load(); return draw(); }
    C.sel.clear(); C.changed = true;
    const msg = kind === "del" ? `Deleted ${n} ${word}` : kind === "dup" ? `Duplicated ${n} ${word} as drafts` : kind === "pub" ? `Published ${n} ${word}` : `${n} ${word} set to draft`;
    const name = C.coll;
    offerUndo(msg, async () => { const cur = C.data.collections[name]; if (!cur) return; cur.items = before; const ok2 = await saveItems(name); if (ok2) { C.changed = true; toast("Undone"); } draw(); });
  }
  // ---------- a whole collection: the ⋯ menu and Delete (2026-11-20: "There is no way to delete an entire CMS list") ----------
  function collMenu(btn, name) {
    document.querySelectorAll(".cms-cmenu").forEach((m) => m.remove());
    const m = document.createElement("div"); m.className = "menu cms-cmenu"; m.setAttribute("role", "menu");
    m.innerHTML = `<button type="button" role="menuitem" data-cm="fields">${IC.fields}<span>Fields & settings</span></button><button type="button" role="menuitem" class="danger" data-cm="del">${IC.trash}<span>Delete collection</span></button>`;
    document.body.appendChild(m); const r = btn.getBoundingClientRect();
    m.style.left = Math.min(r.left, innerWidth - m.offsetWidth - 8) + "px"; m.style.top = Math.min(r.bottom + 4, innerHeight - m.offsetHeight - 8) + "px";
    const shut = () => { m.remove(); document.removeEventListener("pointerdown", out, true); };
    const out = (e) => { if (!m.contains(e.target)) shut(); }; setTimeout(() => document.addEventListener("pointerdown", out, true), 0);
    m.onclick = (e) => { const b = e.target.closest("[data-cm]"); if (!b) return; shut();
      if (b.dataset.cm === "fields") { C.coll = name; draw(); return fieldsEditor(); }
      deleteCollection(name); };
  }
  async function deleteCollection(name) {
    const c = C.data.collections[name]; if (!c) return;
    if (C.pending && C.pending.has(name)) await saveItems(name, true);
    const r = await post("cms/schema", { collection: name, delete: true, dry: true }); const d = await r.json().catch(() => ({}));
    if (!r.ok || !d.uses) return toast(d.error === "ai_busy" ? "The AI is changing your site. Try again when it's done." : "Couldn't check this collection: " + (d.error || "please try again"));
    const u = d.uses, li = [], plural = (k, w) => `${k} ${w}${k === 1 ? "" : "s"}`;
    li.push(`<li><b>${plural(u.items, "item")}</b> ${u.items === 1 ? "is" : "are"} deleted.</li>`);
    if (u.lists.length) li.push(`<li><b>${plural(u.lists.reduce((a, x) => a + x.lists, 0), "list")}</b> showing it come${u.lists.length === 1 && u.lists[0].lists === 1 ? "s" : ""} off ${u.lists.map((x) => esc(x.page.replace(/\.html$/, "").replace(/^index$/, "Home"))).join(", ")}.</li>`);
    if (u.item_pages || u.layout) li.push(`<li><b>${plural(u.item_pages, "item page")}</b>${u.layout ? " and their page layout" : ""} go${u.item_pages === 1 && !u.layout ? "es" : ""} away.</li>`);
    u.refs.forEach((x) => li.push(`<li>The <b>${esc(x.field_label)}</b> field in <b>${esc(x.collection_label)}</b> is removed${x.items ? ` (${plural(x.items, "item")} use${x.items === 1 ? "s" : ""} it)` : ""}, and what showed it on your pages.</li>`));
    const html = `<p>Nothing on your site is left pointing at it:</p><ul class="cms-delist">${li.join("")}</ul><p class="dim">You can undo it right after.</p>`;
    if (!(await gsConfirm("", { title: `Delete the "${c.label || name}" collection?`, html, yes: "Delete collection", danger: true }))) return;
    const r2 = await post("cms/schema", { collection: name, delete: true }); const d2 = await r2.json().catch(() => ({}));
    if (!r2.ok) return toast(d2.error === "ai_busy" ? "The AI is changing your site. Try again when it's done." : "Couldn't delete it: " + (d2.error || "please try again"));
    C.changed = true; C.sel.clear(); await load();
    if (C.coll === name || !C.data.collections[C.coll]) C.coll = Object.keys(C.data.collections)[0] || null;
    const span = d2.undo;
    offerUndo(`Deleted "${c.label || name}"`, async () => {
      const r3 = await api(`undo?from=${span[0]}&to=${span[1]}`, { method: "POST" }); const d3 = await r3.json().catch(() => ({}));
      if (!r3.ok || d3.error) return toast(d3.error === "later" ? "Something changed it since, so it can't be undone here. Use Undo in the builder." : "Couldn't undo it.");
      C.changed = true; await load(); C.coll = name; draw(); toast("Collection back");
    });
  }

  // ---------- events ----------
  function wire() {
    const v = $v();
    v.querySelectorAll("[data-some]").forEach((x) => { x.indeterminate = true; });      // some picked: the select-all box shows a dash
    v.onclick = (e) => {
      const a = e.target.closest("[data-c]"); if (a) {
        const k = a.dataset.c;
        if (k === "close") return C.close();
        if (k === "new") return sheet(-1);
        if (k === "fields") return fieldsEditor();
        if (k === "newcoll") return newCollection();
        if (k === "show") return askShow();
        if (k === "sheet") return sheetImport();
        if (k === "itempage") return C.itemPages(C.coll);
      }
      if (e.target.closest(".cms-tick")) {                // a tick: pick (Shift = every row between), never open the item
        const inp = e.target.closest(".cms-tick").querySelector("input"); if (e.target !== inp) return;     // the label passes the click to its box
        const c = coll(), q_ = C.q.trim().toLowerCase(), vis = c.items.map((it, i) => ({ it, i })).filter(({ it }) => !q_ || (titleOf(c, it) + " " + (it.slug || "")).toLowerCase().includes(q_));
        if (inp.hasAttribute("data-selall")) { const on = inp.checked; vis.forEach(({ it }) => on ? C.sel.add(keyOf(it)) : C.sel.delete(keyOf(it))); lastPick = null; return draw(); }
        const i = +inp.dataset.pick, pos = vis.findIndex((x) => x.i === i), on = inp.checked;
        if (e.shiftKey && lastPick != null) { const a = vis.findIndex((x) => x.i === lastPick); if (a >= 0) vis.slice(Math.min(a, pos), Math.max(a, pos) + 1).forEach(({ it }) => on ? C.sel.add(keyOf(it)) : C.sel.delete(keyOf(it))); }
        else on ? C.sel.add(keyOf(c.items[i])) : C.sel.delete(keyOf(c.items[i]));
        lastPick = i; return draw();
      }
      const bk = e.target.closest("[data-bulk]"); if (bk) return bulk(bk.dataset.bulk);
      if (e.target.closest("[data-undo]")) { const u = undoIt; undoIt = null; clearTimeout(offerUndo.t); if (u) u.run(); return; }
      if (e.target.closest("[data-undox]")) { undoIt = null; return draw(); }
      const cm = e.target.closest("[data-cmore]"); if (cm) return collMenu(cm, cm.dataset.cmore);
      const dp = e.target.closest("[data-dup]"); if (dp) return duplicate(+dp.dataset.dup);
      const n = e.target.closest("[data-coll]"); if (n) { if (C.coll !== n.dataset.coll) C.sel.clear(); C.coll = n.dataset.coll; C.q = ""; return draw(); }
      const idea = e.target.closest("[data-idea]"); if (idea) return askNew(idea.dataset.idea);
      const row = e.target.closest(".cms-tr[data-i]"); if (row && !e.target.closest(".cms-grip")) return sheet(+row.dataset.i);
    };
    const q = document.getElementById("cmsQ");
    if (q) q.oninput = () => { C.q = q.value; const pos = q.selectionStart; draw(); const n = document.getElementById("cmsQ"); n.focus(); n.setSelectionRange(pos, pos); };
    // drag rows to reorder (the order the site uses unless the collection is sorted by a field)
    let from = null;
    v.querySelectorAll(".cms-tr[draggable=true]").forEach((r) => {
      r.ondragstart = (e) => { from = +r.dataset.i; r.classList.add("dragging"); e.dataTransfer.effectAllowed = "move"; };
      r.ondragend = () => { r.classList.remove("dragging"); v.querySelectorAll(".drop-a,.drop-b").forEach((x) => x.classList.remove("drop-a", "drop-b")); };
      r.ondragover = (e) => { e.preventDefault(); const b = r.getBoundingClientRect(), after = e.clientY > b.top + b.height / 2;
        v.querySelectorAll(".drop-a,.drop-b").forEach((x) => x.classList.remove("drop-a", "drop-b")); r.classList.add(after ? "drop-b" : "drop-a"); r._after = after; };
      r.ondrop = async (e) => {
        e.preventDefault(); const to = +r.dataset.i; if (from === null || from === to) return;
        const its = coll().items, [m] = its.splice(from, 1);
        its.splice((to > from ? to - 1 : to) + (r._after ? 1 : 0), 0, m); draw();
        { const ok = await saveItems(C.coll); if (ok) { draw(); if (ok !== "waiting") toast("Order saved"); } }
      };
    });
  }

  // ---------- one item ----------
  function sheet(idx) {
    const c = coll(), it = idx >= 0 ? JSON.parse(JSON.stringify(c.items[idx])) : { _draft: false }, isNew = idx < 0;
    // a new item starts with today in its date fields (QA 2026-11-22 B1: new items had no date, so "Published Date: newest
    // first" had nothing to sort them by); it can be changed or cleared before saving
    if (isNew) { const d = new Date(), td = d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0");
      // only a publish date ("Published", "Date", "Post date"…): an "Event date" / "End date" stays empty (review 2026-11-22)
      (c.fields || []).forEach((f) => { if (f.type === "date" && !it[f.name] && /^(date|publish|posted|post date|created)/i.test(String(f.label || f.name || "").trim().replace(/[_-]+/g, " "))) it[f.name] = td; }); }
    // the list may be reloaded while this is open (a waiting save went in, the AI finished): the item is found again by its key
    const origKey = idx >= 0 ? keyOf(c.items[idx]) : null;
    const here = () => { const cur = coll() || c; return [cur, origKey ? cur.items.findIndex((x) => keyOf(x) === origKey) : -1]; };
    const tf = titleField(c);
    // the address follows the title while it is still the made-up one: a new item, or a copy whose address is "…-copy" or
    // matches its title (QA 2026-11-17 BUG-01: a duplicated post kept "-copy" after its title changed); typing it stops that
    let dirty = false, slugTouched = !isNew && !(it._draft && (/-copy(-\d+)?$/.test(it.slug || "") || (tf && it.slug === slugify(it[tf.name]))));
    const old = document.querySelector(".cms-sheet-wrap"); if (old) old.remove();
    const w = document.createElement("div"); w.className = "cms-sheet-wrap";
    const field = (fd) => {
      const k = esc(fd.name), v = it[fd.name] ?? "", lab = `<span class="cms-fl">${tIcon(kindOf(fd))}${esc(label(fd))}</span>`;
      if (fd.ref) {                               // pick an item (or several) of the linked collection (2026-11-14)
        const tc = C.data.collections[fd.ref], tl = tc ? (tc.label || fd.ref) : fd.ref;
        const opts = tc ? (tc.items || []).map((x) => [x.slug, titleOf(tc, x) + (x._draft ? " (draft)" : "")]) : [];
        const have = refVals(v).filter((x) => opts.some(([o]) => o === x));
        const none = tc ? `No ${tl} yet. Add some in ${tl} first.` : `The ${fd.ref} collection is gone.`;
        return `<div class="cms-f cms-ref">${lab}<input type="hidden" data-k="${k}"${fd.multiple ? " data-multi" : ""} value="${esc(have.join(","))}">
          ${dd("ref:" + fd.name, fd.multiple ? opts : [["", "None"], ...opts], fd.multiple ? have : (have[0] || ""), !!fd.multiple, fd.multiple ? `Pick ${tl}…` : "None", none)}</div>`;
      }
      if (fd.type === "richtext") return `<div class="cms-f">${lab}<div class="cms-rt" data-rtk="${k}">${rtBar()}
        <div class="cms-rtlink" hidden><input type="text" placeholder="Paste a link: https://… or a page like about.html" spellcheck="false" autocomplete="off"><label><input type="checkbox"> New tab</label><button type="button" class="btn sm light" data-rl="ok">Apply</button><button type="button" class="btn sm" data-rl="rm">Remove link</button></div>
        <div class="cms-rtvid" hidden><span class="cms-rtvid-i">${RT.video[1]}</span><input type="text" placeholder="Paste a YouTube link, like youtube.com/watch?v=…" spellcheck="false" autocomplete="off"><button type="button" class="btn sm light" data-rv="ok">Embed</button><button type="button" class="btn sm" data-rv="x">Cancel</button></div>
        <div class="cms-rtmedia" hidden><span class="cms-rtw">${[["left", "Align left", '<path d="M4 5h16M4 19h16"/><rect x="4" y="9" width="9" height="6" rx="1.5"/>'], ["center", "Centre", '<path d="M4 5h16M4 19h16"/><rect x="7.5" y="9" width="9" height="6" rx="1.5"/>'], ["right", "Align right", '<path d="M4 5h16M4 19h16"/><rect x="11" y="9" width="9" height="6" rx="1.5"/>']].map(([a, t, d]) => `<button type="button" data-mal="${a}" title="${t}" aria-label="${t}">${RI(d)}</button>`).join("")}</span><i class="cms-rtsep"></i><span class="cms-rtw">${["25", "50", "75", "100"].map((w, i) => `<button type="button" data-mw="${w}" title="${["Small", "Medium", "Large", "Full width"][i]}">${["S", "M", "L", "Full"][i]}</button>`).join("")}</span><i class="cms-rtsep"></i><button type="button" data-ma="alt" data-for="img" title="Alt text: describe the photo">Alt</button><button type="button" data-ma="replace" data-for="img" title="Replace photo">${RT.image[1]}</button><button type="button" data-ma="rm" class="del" title="Remove">${IC.trash}</button></div>
        <div class="cms-rtbody" contenteditable="true" data-k="${k}" data-ph="Start writing…" style="height:${rtH(k)}px">${cleanHTML(v)}</div>
        <div class="cms-rtfoot"><span data-rtw></span><span class="cms-rtgrip" data-rtgrip title="Drag to make the box taller or shorter" aria-hidden="true"><i></i></span></div></div></div>`;
      if (fd.type === "image") {                  // the photo; its fill / fit, focus and alt text wait behind a click (2026-10-25)
        const fit = it[k + "_fit"] === "contain" ? "contain" : "cover", pos = /^\d{1,3}% \d{1,3}%$/.test(it[k + "_pos"] || "") ? it[k + "_pos"] : "50% 50%", alt = it[k + "_alt"] || "";
        const ib = (a, t, ic, cls = "") => `<button type="button" class="cms-ib${cls}" ${a} title="${t}" aria-label="${t}">${ic}</button>`;
        return `<div class="cms-f">${lab}<div class="cms-imgw" data-imgw="${k}">
          <div class="cms-imgf${v ? "" : " empty"}${fit === "contain" ? " fit" : ""}" data-imgk="${k}">
            <img src="${esc(siteUrl(v))}" alt="${esc(alt)}" style="object-fit:${fit};object-position:${pos}">
            <span class="cms-altchip${alt ? " on" : ""}" title="${alt ? esc(alt) : "No alt text yet"}">${alt ? "ALT" : "No alt text"}</span>
            <div class="cms-imgtools">${ib(`data-imgset="${k}"`, "Photo settings", IMGSET)}${ib(`data-imgpick="${k}"`, "Replace photo", IC.img)}${ib(`data-imgdel="${k}"`, "Remove photo", IC.trash, " del")}</div>
            <div class="cms-imgf-e">${IC.img}<span>Drop an image or <u>choose one</u></span></div>
            <div class="cms-imgf-x">${IC.img}<span>This image can't be found.</span><u>Choose another</u></div></div>
          <div class="cms-imgpop" hidden>
            <div class="cms-pop-r"><span class="cms-pop-l">Size</span><div class="cms-seg" role="radiogroup" aria-label="How the photo fills its space"><button type="button" role="radio" data-fitv="cover" aria-checked="${fit === "cover"}">Fill</button><button type="button" role="radio" data-fitv="contain" aria-checked="${fit === "contain"}">Fit</button></div>
              <span class="cms-pop-h" data-fith>${fit === "cover" ? "Fills the space. Edges may be cropped." : "Shows the whole photo."}</span></div>
            <div class="cms-pop-r cms-focusr"${fit === "contain" ? " hidden" : ""}><span class="cms-pop-l">Focus</span><div class="cms-fpick" data-fpick title="Click what must stay in view"><img src="${esc(siteUrl(v))}" alt=""><span class="cms-focus" style="left:${pos.split(" ")[0]};top:${pos.split(" ")[1]}"></span></div>
              <span class="cms-pop-h">Click what must always stay in view, like a face.<button type="button" class="cms-lnk" data-fcenter>Center</button></span></div>
            <label class="cms-pop-r cms-altr"><span class="cms-pop-l">Alt text</span><input class="cms-in" data-k="${k}_alt" value="${esc(alt)}" maxlength="300" placeholder="e.g. A jar of pesto on a wooden table"></label>
            <p class="cms-pop-n">Alt text describes the photo for people using screen readers, and helps Google.</p>
          </div>
          <input type="hidden" data-k="${k}" value="${esc(v)}"><input type="hidden" data-k="${k}_fit" value="${esc(it[k + "_fit"] || "")}"><input type="hidden" data-k="${k}_pos" value="${esc(it[k + "_pos"] || "")}"></div></div>`;
      }
      if (fd.type === "boolean") return `<label class="cms-f cms-sw-f">${lab}<span class="cms-switch"><input type="checkbox" data-k="${k}" ${v ? "checked" : ""}><i></i></span></label>`;
      if (fd.type === "select" && (fd.options || []).length && fd.options.length <= 6)        // a few choices: one click each (click again to clear)
        return `<div class="cms-f">${lab}<div class="cms-pills" role="radiogroup"><input type="hidden" data-k="${k}" value="${esc(v)}">${fd.options.map((o) =>
          `<button type="button" role="radio" aria-checked="${o === v}" class="${o === v ? "on" : ""}" data-pv="${esc(o)}">${esc(o)}</button>`).join("")}</div></div>`;
      if (fd.type === "select") return `<label class="cms-f">${lab}<span class="cms-sel"><select data-k="${k}"><option value="">${(fd.options || []).length ? "Choose…" : "No choices yet (add them in Fields)"}</option>${(fd.options || []).map((o) => `<option${o === v ? " selected" : ""}>${esc(o)}</option>`).join("")}</select>${IC.down}</span></label>`;
      const type = { date: "date", number: "number", link: "url", color: "color" }[fd.type] || "text";
      return `<label class="cms-f">${lab}<input class="cms-in${fd === tf ? " big" : ""}" type="${type}" data-k="${k}" value="${esc(v)}"${fd.type === "link" ? ' placeholder="https://"' : ""}></label>`;
    };
    w.innerHTML = `<div class="cms-sheet" role="dialog" aria-modal="true">
      <header><div><span class="cms-cap">${esc(c.label || C.coll)}</span><h3>${isNew ? "New item" : esc(titleOf(c, it))}</h3></div>
        <div class="cms-seg"><button type="button" data-st="draft" class="${it._draft ? "on" : ""}">Draft</button><button type="button" data-st="pub" class="${it._draft ? "" : "on"}">Published</button></div>
        <button class="ibtn" data-s="close" aria-label="Close">${IC.x}</button></header>
      <div class="cms-sheet-b">${(c.fields || []).map(field).join("")}
        <label class="cms-f">${`<span class="cms-fl">${tIcon("link")}Address</span>`}<span class="cms-slug"><em>${esc(c.path ? "/" + c.path.replace(/\{slug\}.*$/, "") : "/")}</em><input data-slug value="${esc(it.slug || "")}" placeholder="made from the name"></span></label></div>
      <footer>${isNew ? "" : `<button class="btn sm cms-del" data-s="del">${IC.trash}Delete</button><button class="btn sm" data-s="dup" title="A copy of this item, as a draft">${IC.dup}Duplicate</button>`}<span class="grow"></span><span class="cms-hint">Ctrl/⌘ S</span>
        <button class="btn sm" data-s="close">Cancel</button><button class="btn sm light" data-s="save">${isNew ? "Create item" : "Save"}</button></footer></div>`;
    document.body.appendChild(w);
    requestAnimationFrame(() => w.classList.add("in"));
    const s = w.querySelector(".cms-sheet"), slugIn = s.querySelector("[data-slug]");
    const first = s.querySelector("input.cms-in, .cms-rtbody"); if (first && isNew) setTimeout(() => first.focus(), 120);
    s.addEventListener("input", (e) => {
      dirty = true;
      if (e.target === slugIn) slugTouched = true;
      else if (!slugTouched && tf && e.target.dataset.k === tf.name) slugIn.value = slugify(e.target.value);
    });
    wireDd(s, (key, v, multi, w) => {
      if (!key.startsWith("ref:")) return;
      const inp = w.parentElement.querySelector("input[data-k]"); dirty = true;
      inp.value = multi ? [...w.querySelectorAll(".vdd-m .on")].map((x) => x.dataset.v).join(",") : v;
    });
    s.querySelectorAll(".cms-pills").forEach((g) => g.onclick = (e) => {
      const b = e.target.closest("[data-pv]"); if (!b) return;
      const inp = g.querySelector("[data-k]"), v = inp.value === b.dataset.pv ? "" : b.dataset.pv; inp.value = v; dirty = true;
      g.querySelectorAll("[data-pv]").forEach((x) => { x.classList.toggle("on", x.dataset.pv === v); x.setAttribute("aria-checked", x.dataset.pv === v); });
    });
    s.querySelectorAll("[data-st]").forEach((b) => b.onclick = () => { it._draft = b.dataset.st === "draft"; dirty = true; s.querySelectorAll("[data-st]").forEach((x) => x.classList.toggle("on", x === b)); });
    // rich text: the browser's own editing commands, each checked; the toolbar shows what is on at the cursor
    try { document.execCommand("defaultParagraphSeparator", false, "p"); } catch (e) {}
    s.querySelectorAll("[data-rtk]").forEach((rt) => {
      const body = rt.querySelector(".cms-rtbody"), bar = rt.querySelector(".cms-rtbar"), lk = rt.querySelector(".cms-rtlink"), lin = lk.querySelector("input[type=text]"), ltab = lk.querySelector("input[type=checkbox]");
      const block = bar.querySelector("[data-rtblock]"); let saved = null;
      const inBody = () => { const sel = getSelection(); return sel.rangeCount && body.contains(sel.anchorNode); };
      const keepSel = () => { const sel = getSelection(); if (inBody()) saved = sel.getRangeAt(0).cloneRange(); };
      let restoring = false;
      const back = () => {                            // the place the person was writing (focus() alone puts the caret at the top)
        const keep = saved; restoring = true; body.focus(); restoring = false;
        const r = keep || (() => { const x = document.createRange(); x.selectNodeContents(body); x.collapse(false); return x; })();
        const sel = getSelection(); sel.removeAllRanges(); sel.addRange(r); saved = r;
      };
      const blockOf = () => { let n = getSelection().anchorNode; n = n && n.nodeType === 3 ? n.parentNode : n; return n && body.contains(n) ? n.closest("h2,h3,blockquote,li,p") : null; };
      const alignOf = () => { const b = blockOf(); const a = b && (b.style.textAlign || (b.closest("li") && b.closest("ul,ol") && b.closest("ul,ol").style.textAlign)); return a === "center" || a === "right" ? a : "left"; };
      const linkOf = () => { let n = getSelection().anchorNode; n = n && n.nodeType === 3 ? n.parentNode : n; return n && body.contains(n) ? n.closest("a") : null; };
      const words = () => { const t = body.innerText.trim(); const n = t ? t.split(/\s+/).length : 0; rt.querySelector("[data-rtw]").textContent = n ? `${n} word${n === 1 ? "" : "s"}` : ""; };
      const changed = () => { dirty = true; words(); rt.classList.toggle("empty", !body.textContent.trim() && !body.querySelector("li,img")); };
      const state = () => {
        if (!inBody()) return;
        keepSel();
        for (const c of ["bold", "italic", "underline", "insertUnorderedList", "insertOrderedList"]) { let on = false; try { on = document.queryCommandState(c); } catch (e) {} bar.querySelector(`[data-rt="${c}"]`).classList.toggle("on", on); }
        const b = blockOf(), tag = b ? b.localName : "p";
        block.value = tag === "h2" || tag === "h3" ? tag : "p";
        bar.querySelector('[data-rt="blockquote"]').classList.toggle("on", !!(b && b.closest("blockquote")));
        bar.querySelector('[data-rt="link"]').classList.toggle("on", !!linkOf());
        const al = alignOf(); const ab = bar.querySelector('[data-rt="align"]'); ab.innerHTML = AL_I[al]; ab.classList.toggle("on", al !== "left");
        bar.querySelectorAll("[data-ral]").forEach((x) => x.classList.toggle("on", x.dataset.ral === al));
      };
      const openLink = () => {
        keepSel(); const a = linkOf();
        lin.value = a ? a.getAttribute("href") || "" : ""; ltab.checked = !!(a && a.target === "_blank");
        lk.querySelector('[data-rl="rm"]').hidden = !a; lk.hidden = false; lk.classList.remove("bad"); setTimeout(() => { lin.focus(); lin.select(); }, 0);
      };
      const applyLink = () => {
        const raw = lin.value.trim(), u = safeUrl(raw);
        if (raw && !u) { lk.classList.add("bad"); lin.focus(); return toast("That link can't be used. Use a page like about.html or an https:// address."); }
        lk.hidden = true; back();
        let a = linkOf();
        if (!raw) { if (a) { const r = document.createRange(); r.selectNodeContents(a); getSelection().removeAllRanges(); getSelection().addRange(r); document.execCommand("unlink"); } changed(); return state(); }
        if (!a) {
          const sel = getSelection();
          if (sel.isCollapsed) document.execCommand("insertHTML", false, `<a href="${esc(u)}">${esc(raw.replace(/^https?:\/\//, "").replace(/\/$/, ""))}</a>`);   // nothing selected: the address becomes the text
          else document.execCommand("createLink", false, u);
          a = linkOf() || [...body.querySelectorAll("a")].find((x) => x.getAttribute("href") === u);
        } else a.setAttribute("href", u);
        if (a) { if (ltab.checked) { a.target = "_blank"; a.rel = "noopener"; } else { a.removeAttribute("target"); a.removeAttribute("rel"); } }
        changed(); state();
      };
      lk.querySelector('[data-rl="ok"]').onclick = applyLink;
      lk.querySelector('[data-rl="rm"]').onclick = () => { lin.value = ""; applyLink(); };
      lin.onkeydown = (e) => { if (e.key === "Enter") { e.preventDefault(); applyLink(); } if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); lk.hidden = true; back(); } };
      bar.querySelectorAll("[data-rt]").forEach((b) => b.onmousedown = (e) => {
        e.preventDefault(); const a = b.dataset.rt;
        if (!inBody()) back();
        if (a === "link") return lk.hidden ? openLink() : (lk.hidden = true);
        if (a === "image" || a === "video") return rt._media(a);
        if (a === "align") { const m = bar.querySelector(".cms-rtal"); m.hidden = !m.hidden; return; }
        if (a === "blockquote") { const q = blockOf() && blockOf().closest("blockquote"); document.execCommand("formatBlock", false, q ? "p" : "blockquote"); }
        else if (a === "removeFormat") {                 // back to plain text: styles, links and headings go
          const r = getSelection().rangeCount ? getSelection().getRangeAt(0) : null;          // only the steps needed: one Undo puts it back
          const hit = (q) => r && [...body.querySelectorAll(q)].some((x) => r.intersectsNode(x));
          if (hit("b,strong,i,em,u,s,code,span")) document.execCommand("removeFormat");
          if (hit("a")) document.execCommand("unlink");
          const bl = blockOf(); if (bl && /^(h2|h3)$/.test(bl.localName) || hit("blockquote")) document.execCommand("formatBlock", false, "p");
        }
        else document.execCommand(a);
        changed(); state();
      });
      block.onmousedown = keepSel;
      bar.querySelectorAll("[data-ral]").forEach((b) => b.onmousedown = (e) => {      // the browser's own justify, kept by the cleaner as text-align
        e.preventDefault(); if (!inBody()) back();
        document.execCommand({ left: "justifyLeft", center: "justifyCenter", right: "justifyRight" }[b.dataset.ral]);
        body.querySelectorAll('[style*="text-align: left"], [style*="text-align:left"]').forEach((x) => { x.style.textAlign = ""; if (!x.getAttribute("style")) x.removeAttribute("style"); });
        bar.querySelector(".cms-rtal").hidden = true; changed(); state();
      });
      w.addEventListener("pointerdown", (e) => { const m = bar.querySelector(".cms-rtal"); if (!m.hidden && !e.target.closest(".cms-rtalw")) m.hidden = true; });
      block.onchange = () => { back(); document.execCommand("formatBlock", false, block.value); changed(); state(); };
      body.addEventListener("keyup", state); body.addEventListener("mouseup", state); body.addEventListener("focus", () => { if (!restoring) state(); });
      body.addEventListener("input", changed);
      body.addEventListener("keydown", (e) => {
        if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") { e.preventDefault(); openLink(); }
        if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "u") { e.preventDefault(); document.execCommand("underline"); changed(); state(); }
      });
      body.addEventListener("paste", (e) => {           // pasted text keeps its headings, lists and links, never another site's styles
        const cd = e.clipboardData; if (!cd) return; e.preventDefault();
        const pf = [...(cd.files || [])].find((x) => /^image\//.test(x.type));
        if (pf) { keepSel(); upImg(pf).then((path) => { if (path) put(rtImg(path, "", "100")); }); return; }
        if (!cd.getData("text/html") && ytId(cd.getData("text/plain")) && cd.getData("text/plain").trim().split(/\s+/).length === 1) { keepSel(); put(rtVideo(ytId(cd.getData("text/plain")))); return; }   // a YouTube link pasted alone: the video
        const h = cd.getData("text/html"), t = cd.getData("text/plain");
        if (h) {
          const t2 = document.createElement("template"); t2.innerHTML = cleanHTML(h);
          t2.content.querySelectorAll("span, a:not([href])").forEach((x) => x.replaceWith(...x.childNodes));     // refused links become plain words
          document.execCommand("insertHTML", false, t2.innerHTML); prep();
        }
        else document.execCommand("insertText", false, t);
        changed();
      });
      body.addEventListener("click", (e) => { const a = e.target.closest("a"); if (a && (e.metaKey || e.ctrlKey)) window.open(a.href, "_blank", "noopener"); });
      // drag the bottom edge: taller or shorter (remembered for this field)
      const grip = rt.querySelector("[data-rtgrip]");
      rt.querySelector(".cms-rtfoot").onpointerdown = (e) => {
        if ((!e.target.closest("[data-rtgrip]") && e.target !== e.currentTarget) || rt.classList.contains("full")) return;
        e.preventDefault(); const y0 = e.clientY, h0 = body.offsetHeight, ft = e.currentTarget; ft.setPointerCapture(e.pointerId); rt.classList.add("sizing");
        const mv = (ev) => { body.style.height = Math.max(90, Math.min(1200, h0 + ev.clientY - y0)) + "px"; };
        const up = () => { ft.removeEventListener("pointermove", mv); ft.removeEventListener("pointerup", up); rt.classList.remove("sizing"); try { localStorage.setItem("gs-rt-h:" + rt.dataset.rtk, parseInt(body.style.height)); } catch (e) {} };
        ft.addEventListener("pointermove", mv); ft.addEventListener("pointerup", up);
      };
      grip.ondblclick = () => { body.style.height = Math.max(200, Math.min(1200, body.scrollHeight + 4)) + "px"; };   // double-click: fit the text
      // photos and YouTube videos inside the text (2026-10-25): uploaded into the site, shown here, cleaned on save
      const prep = () => body.querySelectorAll("figure.gs-rt-img, figure.gs-rt-video").forEach((f) => {
        f.contentEditable = "false";
        const im = f.querySelector("img");
        if (im && !im.dataset.gsSrc && !/^https?:/.test(im.getAttribute("src") || "")) { im.dataset.gsSrc = im.getAttribute("src"); im.src = siteUrl(im.dataset.gsSrc); }
      });
      const put = (html) => {                         // at the cursor (or the end), always with a line to keep writing after it
        back();
        document.execCommand("insertHTML", false, html + "<p><br></p>"); prep(); changed(); state();
      };
      const upImg = async (file) => {
        if (!file || !/^image\//.test(file.type)) return;
        rt.classList.add("busy");
        const r = await api("asset?name=" + encodeURIComponent((file.name || "photo.png").toLowerCase().replace(/[^a-z0-9.]+/g, "-")), { method: "POST", body: file }).catch(() => null);
        const d = r ? await r.json().catch(() => ({})) : {}; rt.classList.remove("busy");
        if (!r || !r.ok || !d.path) return toast(d.error === "ai_busy" ? "The AI is working on your site. Try again when it's done." : (d.message || "Couldn't upload that photo."));
        return d.path;
      };
      const pickImg = () => new Promise((res) => { const p = document.getElementById("imgPick"); p.onchange = () => { const f = p.files[0]; p.value = ""; res(f); }; p.click(); });
      const vid = rt.querySelector(".cms-rtvid"), vin = vid.querySelector("input");
      const embed = () => {
        const id = ytId(vin.value); if (!id) { vid.classList.add("bad"); vin.focus(); return toast("That isn't a YouTube link. Copy it from the Share button on YouTube."); }
        vid.hidden = true; put(rtVideo(id));
      };
      vid.querySelector('[data-rv="ok"]').onclick = embed;
      vid.querySelector('[data-rv="x"]').onclick = () => { vid.hidden = true; back(); };
      vin.onkeydown = (e) => { if (e.key === "Enter") { e.preventDefault(); embed(); } if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); vid.hidden = true; back(); } };
      rt._media = async (a) => {
        if (a === "image") { keepSel(); const f = await pickImg(); const path = await upImg(f); if (path) put(rtImg(path, "", "100")); }
        if (a === "video") { keepSel(); lk.hidden = true; vid.hidden = false; vid.classList.remove("bad"); vin.value = ""; setTimeout(() => vin.focus(), 0); }
      };
      // a click on a photo or video selects it: a small bar for its size, alt text, replace and remove
      const mbar = rt.querySelector(".cms-rtmedia"); let cur = null;
      const place = () => {
        if (!cur || !body.contains(cur)) return unsel();
        const a = cur.getBoundingClientRect(), b = rt.getBoundingClientRect();
        const half = mbar.offsetWidth / 2, x = Math.min(Math.max(a.left - b.left + a.width / 2, half + 6), b.width - half - 6);   // never past the box's edges
        mbar.style.top = Math.max(4, a.top - b.top + 8) + "px"; mbar.style.left = x + "px";
      };
      const dropFig = (f) => {                        // through the browser's own delete: ⌘Z brings it back
        body.focus(); const r = document.createRange(); r.selectNode(f); const sl = getSelection(); sl.removeAllRanges(); sl.addRange(r);
        document.execCommand("delete"); if (body.contains(f)) f.remove(); changed(); state();
      };
      // 1: Backspace / Delete next to a photo selects it first (a second press removes it): never gone by accident
      body.addEventListener("keydown", (e) => {
        if (cur || (e.key !== "Backspace" && e.key !== "Delete")) return;
        const sl = getSelection(); if (!sl.isCollapsed || !inBody()) return;
        let n = sl.anchorNode; const blk = (n.nodeType === 3 ? n.parentNode : n).closest("p,h2,h3,li,blockquote,div:not(.cms-rtbody)");
        const b2 = blk && body.contains(blk) && blk !== body ? blk : null; if (!b2) return;
        const r = sl.getRangeAt(0), pre = document.createRange(); pre.selectNodeContents(b2);
        const atStart = (pre.setEnd(r.startContainer, r.startOffset), !pre.toString().length);
        const post = document.createRange(); post.selectNodeContents(b2); post.setStart(r.endContainer, r.endOffset); const atEnd = !post.toString().length;
        const sib = e.key === "Backspace" ? (atStart && b2.previousElementSibling) : (atEnd && b2.nextElementSibling);
        if (!sib || !sib.matches("figure.gs-rt-img, figure.gs-rt-video")) return;
        e.preventDefault(); sel(sib);                    // the photo is picked first; the next press removes it (and ⌘Z brings it back)
      });
      const unsel = () => { if (cur) cur.classList.remove("sel"); cur = null; mbar.hidden = true; };
      const sel = (f) => {
        unsel(); cur = f; f.classList.add("sel"); const img = f.classList.contains("gs-rt-img");
        mbar.querySelectorAll('[data-for="img"]').forEach((x) => { x.hidden = !img; });
        const w = (/max-width:\s*(\d+)%/.exec(f.getAttribute("style") || "") || [0, "100"])[1], al = rtAlignOf(f.getAttribute("style"));
        mbar.querySelectorAll("[data-mw]").forEach((x) => x.classList.toggle("on", x.dataset.mw === w));
        mbar.querySelectorAll("[data-mal]").forEach((x) => { x.classList.toggle("on", x.dataset.mal === al); x.disabled = w === "100"; x.title = w === "100" ? "Make it smaller first to move it left or right" : x.getAttribute("aria-label"); });
        const alt = img && f.querySelector("img").getAttribute("alt"); const ab = mbar.querySelector('[data-ma="alt"]'); ab.classList.toggle("on", !!alt); ab.title = alt ? "Alt text: " + alt : "Alt text: describe the photo";
        mbar.hidden = false; place();
      };
      body.addEventListener("click", (e) => { const f = e.target.closest("figure.gs-rt-img, figure.gs-rt-video"); if (f && body.contains(f)) { e.preventDefault(); sel(f); } else unsel(); });
      body.addEventListener("keydown", (e) => {
        if (!cur) return;
        if (e.key === "Backspace" || e.key === "Delete") { e.preventDefault(); const f = cur; unsel(); dropFig(f); }
        else unsel();
      }, true);
      body.addEventListener("scroll", place);
      mbar.onmousedown = (e) => e.preventDefault();
      mbar.querySelectorAll("[data-mw]").forEach((b) => b.onclick = () => { if (!cur) return; cur.style.maxWidth = b.dataset.mw + "%"; changed(); sel(cur); });
      const MARG = { center: "1.4em auto", left: "1.4em auto 1.4em 0", right: "1.4em 0 1.4em auto" };
      mbar.querySelectorAll("[data-mal]").forEach((b) => b.onclick = () => { if (!cur || b.disabled) return; cur.style.margin = MARG[b.dataset.mal]; changed(); sel(cur); });
      mbar.querySelector('[data-ma="rm"]').onclick = () => { if (!cur) return; const f = cur; unsel(); dropFig(f); };
      mbar.querySelector('[data-ma="alt"]').onclick = async () => {
        if (!cur) return; const f = cur, im = f.querySelector("img");
        const v = await gsPrompt("A short description of the photo, for people using screen readers and for Google.", { title: "Alt text", value: im.getAttribute("alt") || "", placeholder: "e.g. A jar of pesto on a wooden table" });
        if (v === null) return; im.setAttribute("alt", String(v).trim().slice(0, 300)); changed(); if (body.contains(f)) sel(f);
      };
      mbar.querySelector('[data-ma="replace"]').onclick = async () => {
        if (!cur) return; const f = cur, im = f.querySelector("img"); const path = await upImg(await pickImg());
        if (path) { im.dataset.gsSrc = path; im.src = siteUrl(path); changed(); }
      };
      body.addEventListener("dragover", (e) => { if ([...(e.dataTransfer.items || [])].some((x) => x.kind === "file")) { e.preventDefault(); rt.classList.add("over"); } });
      body.addEventListener("dragleave", () => rt.classList.remove("over"));
      body.addEventListener("drop", async (e) => {
        const f = [...(e.dataTransfer.files || [])].find((x) => /^image\//.test(x.type)); rt.classList.remove("over"); if (!f) return;
        e.preventDefault();
        const r = document.caretRangeFromPoint ? document.caretRangeFromPoint(e.clientX, e.clientY) : (() => {   // Firefox has only caretPositionFromPoint
          const c = document.caretPositionFromPoint && document.caretPositionFromPoint(e.clientX, e.clientY); if (!c) return null;
          const x = document.createRange(); x.setStart(c.offsetNode, c.offset); x.collapse(true); return x; })(); if (r) { getSelection().removeAllRanges(); getSelection().addRange(r); }
        keepSel(); const path = await upImg(f); if (path) put(rtImg(path, "", "100"));
      });
      prep();
      // full screen (2026-10-25): the same editor, moved into a big window in the middle (every tool keeps working)
      const full = rt.querySelector("[data-rtfull]");
      full.onclick = () => {
        if (rt.classList.contains("full")) return rt._unfull();
        keepSel();
        const home = document.createComment("rt"), wrap = document.createElement("div"); wrap.className = "cms-rtmodal";
        const lab = rt.closest(".cms-f").querySelector(".cms-fl"), t = s.querySelector(`[data-k="${tf ? tf.name : ""}"]`);
        wrap.innerHTML = `<div class="cms-rtm-box" role="dialog" aria-modal="true" aria-label="Write in full screen"><header class="cms-rtm-h"><div><b>${esc(lab ? lab.textContent.trim() : "Text")}</b><span>${esc((t && t.value) || "")}</span></div><button type="button" class="btn sm light" data-rtdone>Done</button></header><div class="cms-rtm-in"></div></div>`;
        rt.replaceWith(home); wrap.querySelector(".cms-rtm-in").appendChild(rt); document.body.appendChild(wrap);
        const h = body.style.height; body.style.height = ""; rt.classList.add("full");
        full.title = "Exit full screen"; full.ariaLabel = "Exit full screen"; full.innerHTML = RI_SHRINK; full.classList.add("on");
        const esc2 = (e) => { if (e.key === "Escape" && !(e.target.closest && e.target.closest(".cms-rtlink, .cms-rtvid")) && !document.querySelector(".dlg-wrap")) { e.preventDefault(); e.stopImmediatePropagation(); rt._unfull(); } };
        document.addEventListener("keydown", esc2, true);
        rt._unfull = () => {
          document.removeEventListener("keydown", esc2, true); rt.classList.remove("full"); body.style.height = h;
          home.replaceWith(rt); wrap.remove(); full.title = "Full screen"; full.ariaLabel = "Write in full screen"; full.innerHTML = RI_EXPAND; full.classList.remove("on");
          body.focus();
        };
        wrap.querySelector("[data-rtdone]").onclick = () => rt._unfull();
        wrap.onclick = (e) => { if (e.target === wrap) rt._unfull(); };
        requestAnimationFrame(() => { wrap.classList.add("in"); back(); });
      };
      words(); rt.classList.toggle("empty", !body.textContent.trim());
    });
    // images: click, drop or replace; uploaded into the site's images/
    const upload = async (k, file) => {
      const box = s.querySelector(`[data-imgk="${k}"]`); box.classList.add("busy");
      const r = await api("asset?name=" + encodeURIComponent(file.name.toLowerCase().replace(/[^a-z0-9.]+/g, "-")), { method: "POST", body: file });
      const d = await r.json().catch(() => ({})); box.classList.remove("busy");
      if (!r.ok) return toast(d.message || "Couldn't upload that image.");
      s.querySelector(`input[data-k="${k}"]`).value = d.path; box.querySelector("img").src = siteUrl(d.path); box.classList.remove("empty", "broken");
      s.querySelector(`input[data-k="${k}_pos"]`).value = ""; dirty = true; imgState(k);          // a new photo starts centred
    };
    const pick = (k) => { const p = document.getElementById("imgPick"); p.onchange = () => { const f = p.files[0]; p.value = ""; if (f) upload(k, f); }; p.click(); };
    const imgState = (k) => {                      // the preview, focus dot and texts follow fill / fit / focus / alt
      const w2 = s.querySelector(`[data-imgw="${k}"]`), box = w2.querySelector(".cms-imgf"), img = box.querySelector("img");
      const fit = w2.querySelector(`input[data-k="${k}_fit"]`).value === "contain" ? "contain" : "cover", pos = w2.querySelector(`input[data-k="${k}_pos"]`).value || "50% 50%";
      const alt = w2.querySelector(`input[data-k="${k}_alt"]`).value.trim();
      img.style.objectFit = fit; img.style.objectPosition = pos; img.alt = alt; box.classList.toggle("fit", fit === "contain");
      const f = w2.querySelector(".cms-focus"); [f.style.left, f.style.top] = pos.split(" ");
      w2.querySelectorAll("[data-fitv]").forEach((b) => b.setAttribute("aria-checked", String(b.dataset.fitv === fit)));
      w2.querySelector("[data-fith]").textContent = fit === "cover" ? "Fills the space. Edges may be cropped." : "Shows the whole photo.";
      w2.querySelector(".cms-focusr").hidden = fit === "contain";
      const ch = w2.querySelector(".cms-altchip"); ch.classList.toggle("on", !!alt); ch.textContent = alt ? "ALT" : "No alt text"; ch.title = alt || "No alt text yet";
      w2.querySelector(".cms-fpick img").src = img.src;
    };
    const imgPop = (k, open) => {
      const w2 = s.querySelector(`[data-imgw="${k}"]`), pop = w2.querySelector(".cms-imgpop");
      open = open === undefined ? pop.hidden : open; pop.hidden = !open; w2.classList.toggle("open", open);
      if (open) pop.scrollIntoView({ block: "nearest", behavior: "smooth" });
    };
    s.querySelectorAll("[data-imgw]").forEach((w2) => {
      const k = w2.dataset.imgw, img = w2.querySelector(".cms-imgf img");
      w2.querySelectorAll("[data-fitv]").forEach((b) => b.onclick = () => { w2.querySelector(`input[data-k="${k}_fit"]`).value = b.dataset.fitv; dirty = true; imgState(k); });
      w2.querySelector("[data-fpick]").onclick = (e) => {
        const r = e.currentTarget.getBoundingClientRect(), x = Math.round(Math.min(100, Math.max(0, (e.clientX - r.left) / r.width * 100))), y = Math.round(Math.min(100, Math.max(0, (e.clientY - r.top) / r.height * 100)));
        w2.querySelector(`input[data-k="${k}_pos"]`).value = `${x}% ${y}%`; dirty = true; imgState(k);
      };
      w2.querySelector("[data-fcenter]").onclick = () => { w2.querySelector(`input[data-k="${k}_pos"]`).value = ""; dirty = true; imgState(k); };
      w2.querySelector(`input[data-k="${k}_alt"]`).oninput = () => { dirty = true; imgState(k); };
      w2.querySelector("[data-imgset]").onclick = (e) => { e.stopPropagation(); imgPop(k); };
      img.onerror = () => { if (img.getAttribute("src")) w2.querySelector(".cms-imgf").classList.add("broken"); };
      img.onload = () => w2.querySelector(".cms-imgf").classList.remove("broken");
    });
    s.addEventListener("pointerdown", (e) => {            // a click elsewhere folds the photo settings away
      s.querySelectorAll(".cms-imgw.open").forEach((w2) => { if (!w2.contains(e.target)) imgPop(w2.dataset.imgw, false); });
    });
    s.querySelectorAll("[data-imgk]").forEach((box) => {
      const k = box.dataset.imgk;
      box.onclick = (e) => {
        if (e.target.closest("button")) return;
        if (box.classList.contains("empty") || box.classList.contains("broken")) return pick(k);
        imgPop(k);                                    // the photo itself opens its settings
      };
      box.ondragover = (e) => { e.preventDefault(); box.classList.add("over"); };
      box.ondragleave = () => box.classList.remove("over");
      box.ondrop = (e) => { e.preventDefault(); box.classList.remove("over"); const f = e.dataTransfer.files[0]; if (f && f.type.startsWith("image/")) upload(k, f); };
    });
    s.querySelectorAll("[data-imgpick]").forEach((b) => b.onclick = () => pick(b.dataset.imgpick));
    s.querySelectorAll("[data-imgdel]").forEach((b) => b.onclick = () => { const k = b.dataset.imgdel; s.querySelector(`input[data-k="${k}"]`).value = ""; ["_alt", "_fit", "_pos"].forEach((x) => { s.querySelector(`input[data-k="${k}${x}"]`).value = ""; }); s.querySelector(`[data-imgk="${k}"]`).classList.remove("broken"); s.querySelector(`[data-imgk="${k}"]`).classList.add("empty"); dirty = true; imgState(k); imgPop(k, false); });
    const close = async () => { document.querySelectorAll(".cms-rt.full").forEach((r) => r._unfull && r._unfull()); if (dirty && !(await gsConfirm("Your changes to this item will be lost.", { title: "Close without saving?", yes: "Close", danger: true }))) return; w.classList.remove("in"); setTimeout(() => w.remove(), 200); document.removeEventListener("keydown", keys, true); };
    const save = async () => {
      document.querySelectorAll(".cms-rt.full").forEach((r) => r._unfull && r._unfull());   // the text comes home before it's read
      s.querySelectorAll("[data-k]").forEach((el) => {
        const k = el.dataset.k;
        it[k] = el.classList.contains("cms-rtbody") ? cleanHTML(el.innerHTML).trim() : el.type === "checkbox" ? el.checked : el.type === "number" ? (el.value === "" ? "" : +el.value) : el.hasAttribute("data-multi") ? refVals(el.value) : el.value;
      });
      const badLink = (c.fields || []).find((f) => f.type === "link" && String(it[f.name] || "").trim() && !safeUrl(it[f.name]));
      if (badLink) { toast(`${label(badLink)} can't be used. Use a page like about.html or an https:// address.`); return; }
      it.slug = slugify(slugIn.value) || slugify(tf ? it[tf.name] : "") || undefined;
      delete it._sample;                           // edited and saved by the owner: it's theirs now, not a sample
      if (tf && !String(it[tf.name] || "").trim()) { toast(`Give it a ${label(tf).toLowerCase()} first.`); return; }
      const b = s.querySelector('[data-s="save"]'); b.disabled = true; b.innerHTML = `<span class="spin"></span> Saving`;
      { const [cur, j] = here(); if (origKey && it.slug !== origKey && !it._id) it.__k = origKey; if (isNew || j < 0) cur.items.unshift(it); else cur.items[j] = it; }
      const ok = await saveItems(C.coll);
      if (ok) { dirty = false; close(); draw(); if (ok !== "waiting") toast(isNew ? "Item created" : "Saved"); }
      else { b.disabled = false; b.textContent = "Save"; await load(); }
    };
    const keys = (e) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "s") { e.preventDefault(); const sb = s.querySelector('[data-s="save"]'); if (!sb || !sb.disabled) save(); }
      if (e.key === "Escape") {
        const lk = e.target.closest && e.target.closest(".cms-rtlink"); if (lk) return;
        if (document.querySelector(".dlg-wrap")) return;                    // a question on top answers Esc itself
        const vb = e.target.closest && e.target.closest(".cms-rtvid"); if (vb) return;
        if (document.querySelector(".cms-rtmodal")) return;                 // full screen writing closes first          // the link box closes itself first
        const ip = s.querySelector(".cms-imgw.open"); if (ip) { e.preventDefault(); ip.querySelector(".cms-imgpop").hidden = true; ip.classList.remove("open"); return; }
        e.preventDefault(); close();
      }
    };
    document.addEventListener("keydown", keys, true);
    w._kill = () => { document.removeEventListener("keydown", keys, true); w.remove(); };     // closed from outside: no listener left behind
    s.querySelectorAll('[data-s="close"]').forEach((b) => b.onclick = close);
    s.querySelector('[data-s="save"]').onclick = save;
    w.onclick = (e) => { if (e.target === w) close(); };
    const dupB = s.querySelector('[data-s="dup"]');
    if (dupB) dupB.onclick = async () => {               // unsaved changes go in first, so the copy has them too
      if (dirty && !(await gsConfirm("Save your changes first, then make the copy?", { title: "Duplicate this item?", yes: "Save and duplicate" }))) return;
      if (dirty) { await save(); if (dirty) return; } else { w.classList.remove("in"); setTimeout(() => w.remove(), 200); document.removeEventListener("keydown", keys, true); }
      const [cur, j] = here(); if (j >= 0) duplicate(j, cur);
    };
    const del = s.querySelector('[data-s="del"]');
    if (del) del.onclick = async () => {
      // items elsewhere that link to it lose the link (like Framer); say how many first (2026-11-14)
      const users = []; Object.entries(C.data.collections).forEach(([n2, c2]) => (c2.fields || []).filter((f) => f.ref === C.coll).forEach((f) => {
        const k2 = (c2.items || []).filter((x) => refVals(x[f.name]).includes(it.slug)).length; if (k2) users.push(`${k2} ${c2.label || n2}`); }));
      if (!(await gsConfirm(users.length ? `It comes off your site too, and ${users.join(" and ")} lose${users.length === 1 && /^1 /.test(users[0]) ? "s" : ""} their link to it.` : "It comes off your site too.", { title: `Delete "${titleOf(c, it)}"?`, yes: "Delete", danger: true }))) return;
      { const [cur, j] = here(); if (j >= 0) cur.items.splice(j, 1); }
      { const ok = await saveItems(C.coll); if (ok) { dirty = false; close(); draw(); if (ok !== "waiting") toast("Deleted"); } }
    };
  }

  // ---------- duplicate an item (QA report 2026-11-14, like Webflow / Framer): a draft copy right below it, opened ----------
  async function duplicate(idx, cur) {
    const c = cur || coll(), src = c.items[idx]; if (!src) return;
    const tf = titleField(c), it = JSON.parse(JSON.stringify(src));
    delete it._id; delete it._sample; delete it.__k;
    if (tf) it[tf.name] = String(src[tf.name] || "").replace(/\s*\(copy( \d+)?\)$/, "") + " (copy)";
    const taken = new Set(c.items.map((x) => x.slug)); let base = (src.slug || "item").replace(/-copy(-\d+)?$/, "") + "-copy", sl = base, k = 2;
    while (taken.has(sl)) sl = base + "-" + k++;
    it.slug = sl; it._draft = true;                      // a draft until it's ready, so the copy never shows twice on the site
    c.items.splice(idx + 1, 0, it);
    const ok = await saveItems(C.coll); draw();
    if (!ok) return;
    if (ok !== "waiting") toast("Duplicated as a draft");
    const j = coll().items.findIndex((x) => x.slug === sl); if (j >= 0) sheet(j);
  }

  // ---------- fields ----------
  function fieldsEditor() {
    const c = coll(); let fields = JSON.parse(JSON.stringify(c.fields || [])).map((f) => f.ref ? Object.assign(f, { type: kindOf(f) }) : f), name = c.label || C.coll, newType = "text";
    let fields0 = JSON.stringify(fields);           // what was loaded: the item page switch saves field edits first
    const others = () => Object.entries(C.data.collections).map(([n, x]) => [n, x.label || n]);
    const w = document.createElement("div"); w.className = "dlg-wrap";
    const render = () => {
      w.innerHTML = `<div class="dlg cms-fdlg" role="dialog" aria-modal="true"><h3>Collection settings</h3>
        <label class="cms-f"><span class="cms-fl">Name</span><input class="cms-in" id="cfName" value="${esc(name)}"></label>
        <p class="cms-cap" style="margin:14px 0 8px">Fields</p>
        <div class="cms-flist">${fields.map((f, i) => `<div class="cms-frow" data-i="${i}"><button type="button" class="cms-fgrip" data-grip="${i}" title="Drag to reorder" aria-label="Move ${esc(label(f))}: drag, or use the arrow keys">${GRIP}</button><span class="cms-ft" title="${tName(f.type)}">${tIcon(f.type)}</span>
            <input class="cms-in sm" data-fl="${i}" value="${esc(label(f))}">${/reference$/.test(f.type) ? `<span class="cms-fref">${f.type === "multireference" ? "Many" : "One"} from ${dd("fref:" + i, others(), f.ref || "", false, "Pick a collection")}</span>` : `<span class="cms-ftn">${tName(f.type)}</span>`}
            ${f.type === "select" ? `<div class="cms-opts" data-fo="${i}">${(f.options || []).map((o, j) => `<span class="cms-chip">${esc(o)}<button type="button" data-fox="${i}:${j}" aria-label="Remove ${esc(o)}">×</button></span>`).join("")}<input data-foi="${i}" placeholder="${(f.options || []).length ? "Add a choice" : "Add the first choice, e.g. Full time"}" maxlength="60"><span class="cms-optk">Enter</span></div>` : ""}
            <span class="cms-fa"><button class="ibtn" data-fx="${i}" title="Remove field" aria-label="Remove ${esc(label(f))}">${IC.trash}</button></span></div>`).join("")}</div>
        <div class="cms-addf cms-addrow">${dd("newtype", TYPES.map(([t, l, ic]) => [t, l, TDESC[t] || "", SVG(ic, 15)]), newType)}
          <button type="button" class="btn sm light" id="cfAdd">${IC.plus}Add field</button></div>
        <div class="cms-ipg"><span><b>A page for each item</b><i>${c.path ? `On · /${esc(c.path.replace(/\{slug\}.*$/, ""))}item-name` : "Off · items show in lists only"}</i></span>
          <label class="shv-sw"><input type="checkbox" id="cfIpg" role="switch" aria-label="A page for each item"${c.path ? " checked" : ""}><span></span></label></div>
        <p class="cms-pick-n">${IC.spark}<span>New fields are ready to fill in. To show one on your site, ask the AI, e.g. “show the author on each post”.</span></p>
        <div class="dlg-acts"><button class="btn sm" data-n>Cancel</button><button class="btn sm light" data-y>Save fields</button></div></div>`;
      const sync = () => {
        name = w.querySelector("#cfName").value;
        w.querySelectorAll("[data-fl]").forEach((x) => { fields[+x.dataset.fl].label = x.value; });
        w.querySelectorAll("[data-foi]").forEach((x) => addOpt(+x.dataset.foi, x.value));        // a choice typed but not yet added counts too
      };
      const addOpt = (i, v) => {
        const f = fields[i], vals = String(v || "").split(",").map((o) => o.trim().slice(0, 60)).filter(Boolean);
        f.options = f.options || []; vals.forEach((o) => { if (!f.options.some((x) => x.toLowerCase() === o.toLowerCase()) && f.options.length < 50) f.options.push(o); });
        return vals.length;
      };
      w.querySelectorAll("[data-foi]").forEach((x) => x.onkeydown = (e) => {
        const i = +x.dataset.foi;
        if (e.key === "Enter" || e.key === ",") { e.preventDefault(); if (!x.value.trim()) return; sync(); render(); const n = w.querySelector(`[data-foi="${i}"]`); if (n) n.focus(); }
        else if (e.key === "Backspace" && !x.value && (fields[i].options || []).length) { sync(); fields[i].options.pop(); render(); const n = w.querySelector(`[data-foi="${i}"]`); if (n) n.focus(); }
      });
      w.querySelectorAll(".cms-opts").forEach((o) => o.onclick = (e) => { if (e.target === o) o.querySelector("input").focus(); });
      wireDd(w, (key, v) => { if (key === "newtype") newType = v; else if (key.startsWith("fref:")) { sync(); fields[+key.slice(5)].ref = v; render(); } });
      w.querySelectorAll("[data-fox]").forEach((b) => b.onclick = () => { const [i, j] = b.dataset.fox.split(":").map(Number); sync(); fields[i].options.splice(j, 1); render(); });
      const reorder = (order, focus) => { sync(); fields = order.map((i) => fields[i]); render(); if (focus != null) { const g = w.querySelector(`[data-grip="${focus}"]`); if (g) g.focus(); } };
      w.querySelectorAll("[data-grip]").forEach((g) => {
        g.onkeydown = (e) => {                         // keyboard: arrow keys move the field
          const i = +g.dataset.grip, j = e.key === "ArrowUp" ? i - 1 : e.key === "ArrowDown" ? i + 1 : -1;
          if (j < 0 || j >= fields.length) return; e.preventDefault();
          const order = fields.map((_, k) => k); [order[i], order[j]] = [order[j], order[i]]; reorder(order, j);
        };
        g.onpointerdown = (e) => dragRow(e, g.closest(".cms-frow"), (order) => reorder(order));
      });
      w.querySelectorAll("[data-fx]").forEach((b) => b.onclick = () => { sync(); const f = fields[+b.dataset.fx];
        gsConfirm("Its content goes from every item, and the site stops showing it.", { title: `Remove the "${label(f)}" field?`, yes: "Remove field", danger: true }).then((ok) => { if (ok) { fields.splice(+b.dataset.fx, 1); render(); } }); });
      w.querySelector("#cfAdd").onclick = () => { sync(); const ft_ = newType, oth = Object.keys(C.data.collections).filter((n) => n !== C.coll);
        fields.push(Object.assign({ name: "", label: /reference$/.test(ft_) ? (oth[0] ? (C.data.collections[oth[0]].label || oth[0]) : "Related") : "New " + tName(ft_).toLowerCase(), type: ft_, _new: true }, /reference$/.test(ft_) ? { ref: oth[0] || C.coll } : {})); render();
        const ins = w.querySelectorAll("[data-fl]"); const last = ins[ins.length - 1]; last.focus(); last.select(); last.scrollIntoView({ block: "nearest", behavior: "smooth" }); };
      w.querySelector("[data-n]").onclick = () => w.remove();
      w.querySelector("#cfIpg").onchange = async (e) => { sync(); const on = e.target.checked; e.target.checked = !on;
        if ((name.trim() !== (c.label || C.coll) || JSON.stringify(fields) !== fields0) && !(await saveFields())) return;   // field edits first, never lost
        if (on) { w.remove(); return C.itemPages(C.coll); }
        if (await C.itemPagesOff(C.coll)) w.remove();
      };
      const saveFields = async () => {
        sync();
        const out = fields.map((f) => Object.assign({ name: f._new ? slugify(f.label).replace(/-/g, "_") : f.name, label: f.label, type: f.type, options: f.options, required: f.required }, f.ref ? { ref: f.ref } : {}));
        const r = await post("cms/schema", { collection: C.coll, label: name.trim(), fields: out });
        const d = await r.json().catch(() => ({}));
        if (!r.ok) { toast(d.error === "ai_busy" ? "The AI is changing your site. Try again when it's done." : "Couldn't save: " + (d.error || "please try again")); return false; }
        C.changed = true; await load(); draw(); fields0 = JSON.stringify(fields); return true;
      };
      w.querySelector("[data-y]").onclick = async () => { if (await saveFields()) { w.remove(); toast("Fields saved"); } };
    };
    render(); document.body.appendChild(w);
    w.onclick = (e) => { if (e.target === w) w.remove(); };
  }

  // drag a field row by its handle: the row follows the pointer, the others slide out of its way (2026-10-25)
  function dragRow(e, row, done) {
    if (e.button !== 0) return; e.preventDefault();
    const list = row.parentElement, rows = () => [...list.children];
    const gap = parseFloat(getComputedStyle(list).rowGap) || 6;
    let base = e.clientY, moved = false;
    row.setPointerCapture(e.pointerId); row.classList.add("drag"); list.classList.add("dragging");
    const slide = (el, dy) => { el.style.transition = "none"; el.style.transform = `translateY(${dy}px)`; requestAnimationFrame(() => { el.style.transition = "transform .16s ease"; el.style.transform = ""; }); };
    const move = (ev) => {
      if (Math.abs(ev.clientY - base) > 2) moved = true;
      for (let n = 0; n < 50; n++) {                  // a fast flick passes several rows at once
        const dy = ev.clientY - base, nx = row.nextElementSibling, pv = row.previousElementSibling;
        if (nx && dy > nx.offsetHeight / 2 + gap / 2) { list.insertBefore(nx, row); base += nx.offsetHeight + gap; slide(nx, nx.offsetHeight + gap); }
        else if (pv && dy < -(pv.offsetHeight / 2 + gap / 2)) { list.insertBefore(row, pv); base -= pv.offsetHeight + gap; slide(pv, -(pv.offsetHeight + gap)); }
        else break;
      }
      row.style.transform = `translateY(${ev.clientY - base}px)`;
    };
    const up = () => {
      row.removeEventListener("pointermove", move); row.removeEventListener("pointerup", up); row.removeEventListener("pointercancel", up);
      row.style.transition = "transform .16s ease"; row.style.transform = "";
      setTimeout(() => {
        row.classList.remove("drag"); list.classList.remove("dragging"); row.style.transition = "";
        const order = rows().map((r) => +r.dataset.i);
        if (moved && order.some((v, k) => v !== k)) done(order);
      }, 170);
    };
    row.addEventListener("pointermove", move); row.addEventListener("pointerup", up); row.addEventListener("pointercancel", up);
  }

  // starter fields for a collection made by hand (any name not listed gets title, image and text)
  const STARTERS = [
    [/blog|post|article|news|journal/, [["title", "text"], ["date", "date"], ["cover", "image", "Cover image"], ["summary", "text"], ["body", "richtext"]]],
    [/team|people|staff|member/, [["name", "text"], ["role", "text"], ["photo", "image"], ["bio", "richtext"]]],
    [/event|class|workshop|session/, [["title", "text"], ["date", "date"], ["location", "text"], ["image", "image"], ["description", "richtext"]]],
    [/product|shop|menu|dish/, [["name", "text"], ["price", "number"], ["image", "image"], ["description", "richtext"]]],
    [/job|career|role|vacanc/, [["title", "text"], ["location", "text"], ["type", "select", "Job type", ["Full time", "Part time", "Contract"]], ["description", "richtext"]]],
    [/review|testimon|quote/, [["name", "text"], ["quote", "richtext"], ["rating", "number"], ["photo", "image"]]],
    [/faq|question/, [["question", "text"], ["answer", "richtext"]]],
    [/project|portfolio|case|work/, [["title", "text"], ["client", "text"], ["cover", "image", "Cover image"], ["body", "richtext"]]],
  ];
  const starter = (label) => ((STARTERS.find(([rx]) => rx.test(label.toLowerCase())) || [0, [["title", "text"], ["image", "image"], ["body", "richtext", "Text"]]])[1])
    .map(([name, type, lab, options]) => ({ name, type, label: lab, options }));
  async function createManual(label) {
    const r = await post("cms/schema", { create: true, label, fields: starter(label) });
    const d = await r.json().catch(() => ({}));
    if (!r.ok) return toast(d.error === "ai_busy" ? "The AI is changing your site. Try again when it's done." : "Couldn't create it: " + (d.error || "please try again"));
    await load(); C.coll = d.collection; C.q = ""; draw();
    toast(`"${label}" is ready. Add items, then use Show on site when you want it on a page.`);
  }
  function askShow() {
    const c = coll(); C.close();
    window.setPanel && setPanel("chat"); document.body.classList.remove("chat-folded");
    window.sendMsg(`Show my "${c.label || C.coll}" CMS collection (cms/${C.coll}) on my site: add a page or section for it in the site's style, with a page for each item if that suits it, and link it in the menu. Use its existing fields and items; don't add or remove items.`);
  }

  // ---------- a page for each item (2026-11-17, like Framer's "New CMS page → Detail page") ----------
  // On: a ready design (the site's header + footer, every field tied, Previous / Next) the builder opens at once; every item
  // gets its own page from it. Already on: opens the first item's page, where the design is edited.
  const RESERVED = new Set(["cms", "parts", "uploads", "images", "img", "assets", "css", "js", "fonts", "media", "video", "videos", "files", "dist-cache", "node_modules"]);
  const firstPage = (c) => { const it = (c.items || []).find((x) => !x._draft && x.slug); return c.path && it ? c.path.replace("{slug}", it.slug) : null; };
  const openPage = async (pg) => { C.close(); if (window.setPanel) setPanel("pages"); return window.Editor && Editor.openPage ? Editor.openPage(pg) : false; };
  C.itemPages = async (name) => {
    await load();                                  // fresh: the AI or another tab may have turned them on since
    const c = C.data.collections[name]; if (!c) return;
    if (c.path) { const pg = firstPage(c);
      if (!pg) return toast("Add an item and publish it: its page appears in Pages, where you design it.");
      return openPage(pg); }
    const taken = new Set(Object.values(C.data.collections).filter((x) => x.path).map((x) => x.path.split("/")[0]));
    const pages = (window.Editor && Editor.files && Editor.files.pages) || [];
    let base = slugify(c.label || name).slice(0, 34).replace(/-$/, "") || "items"; if (RESERVED.has(base)) base += "-pages"; const want = base; for (let i = 2; taken.has(base) || pages.some((p) => p.startsWith(base + "/")); i++) base = want + "-" + i;
    const w = document.createElement("div"); w.className = "dlg-wrap";
    w.innerHTML = `<form class="dlg cms-ipdlg" role="dialog" aria-modal="true" aria-labelledby="ipT" novalidate><h3 id="ipT">A page for each item</h3>
      <p>Every item in ${esc(c.label || name)} gets its own page, all from one design. You get a ready design with your header and footer and the item's fields already connected. Change it like any page.</p>
      <label class="cms-f"><span class="cms-fl">Address</span><span class="cms-slug"><em>/</em><input id="ipDir" value="${esc(base)}" maxlength="40" autocomplete="off" spellcheck="false"><em>/item-name</em></span></label>
      <p class="sh-msg" data-msg></p>
      <div class="dlg-acts"><button type="button" class="btn sm" data-n>Cancel</button><button class="btn sm light" type="submit">Create item pages</button></div></form>`;
    document.body.appendChild(w);
    const dir = w.querySelector("#ipDir"), msg = w.querySelector("[data-msg]"); setTimeout(() => { dir.focus(); dir.select(); }, 30);
    const end = () => w.remove(); w.querySelector("[data-n]").onclick = end; w.onclick = (e) => { if (e.target === w) end(); };
    w.querySelector("form").onsubmit = async (e) => {
      e.preventDefault(); const d0 = slugify(dir.value).slice(0, 40);
      if (!d0) { msg.className = "sh-msg err"; msg.textContent = "Give the address a name, like blog."; return dir.focus(); }
      if (RESERVED.has(d0)) { msg.className = "sh-msg err"; msg.textContent = `/${d0}/ holds your site's files. Pick another address.`; return dir.focus(); }
      if (taken.has(d0)) { msg.className = "sh-msg err"; msg.textContent = "Another collection's pages use that address. Pick another one."; return dir.focus(); }
      if (pages.some((p) => p.startsWith(d0 + "/"))) { msg.className = "sh-msg err"; msg.textContent = `Pages are already in /${d0}/. Pick another address.`; return dir.focus(); }
      const btn = w.querySelector("[type=submit]"); btn.disabled = true; btn.textContent = "Creating…"; msg.textContent = "";
      if (window.Editor && Editor.flush) await Editor.flush();
      const r = await post("cms/schema", { collection: name, item_pages: { path: d0 + "/{slug}.html", starter: true } });
      const d = await r.json().catch(() => ({}));
      if (!r.ok) { btn.disabled = false; btn.textContent = "Create item pages"; msg.className = "sh-msg err"; msg.textContent = d.error === "ai_busy" ? "The AI is changing your site. Try again when it's done." : "Couldn't make them: " + (d.error || "please try again"); return; }
      end(); C.changed = false; await load();
      if (!d.page) { draw(); return toast("Item pages are on. Add an item and its page appears in Pages, where you design it."); }
      await openPage(d.page);
      toast(`Every item in ${c.label || name} now has its own page. Change this design and they all follow.`);
    };
  };
  C.itemPagesOff = async (name) => {
    const c = C.data && C.data.collections[name]; if (!c || !c.path) return true;
    if (!(await gsConfirm("Each item's own page is removed from your site, and cards that opened them stop linking anywhere. The design is kept in case you turn it back on.", { title: "Turn off item pages?", yes: "Turn off", danger: true }))) return false;
    if (window.Editor && Editor.flush) await Editor.flush();
    const r = await post("cms/schema", { collection: name, item_pages: { off: true } }); const d = await r.json().catch(() => ({}));
    if (!r.ok) { toast(d.error === "ai_busy" ? "The AI is changing your site. Try again when it's done." : "Couldn't turn them off: " + (d.error || "please try again")); return false; }
    await load(); draw(); C.changed = true;
    if (window.Editor && Editor.files && (Editor.files.items || {})[Editor.page]) { C.close(); Editor.openPage("index.html"); }
    toast("Item pages are off."); return true;
  };

  // ---------- a new collection: the AI designs where it shows, with real first items ----------
  function askNew(what, detail) {
    C.close();
    window.setPanel && setPanel("chat"); document.body.classList.remove("chat-folded");
    // a page per item, or none (2026-10-25): without item pages, nothing anywhere links to an item
    const det = detail ? "Give each item its own page, and make each card link to it."
      : "No page for each item: show the items in sections only. Don't add any link, button, arrow or \"read more\" to an item anywhere on the site, and don't make item pages.";
    window.sendMsg(`Add a CMS collection to my site: ${what}. Design where it shows (matching the site's style), with 3 real items for this business, and make every item editable in the CMS. ${det}`);
  }
  // New collection (2026-10-25: "the tab should come first", "make the design so much better"): first how to
  // start (AI or by hand), then only what that way needs: AI = describe it (or a quick start) → Generate; by hand =
  // a name → Create. Closing is the × at the top, never a button next to the main one.
  const NC_QUICK = [
    ["Blog posts", "Blog posts with a title, date, cover photo, short summary and the full article", '<path d="M5 4h14v16H5z"/><path d="M8 8h8M8 12h8M8 16h5"/>'],
    ["Team", "Our team: each person's name, role, photo and a short bio", '<circle cx="9" cy="8" r="3"/><path d="M3.5 19a5.5 5.5 0 0 1 11 0"/><circle cx="17" cy="9" r="2.4"/><path d="M15.5 14.2A4.5 4.5 0 0 1 21 18.5"/>'],
    ["Events", "Events with a name, date and time, place, photo and a short description", '<rect x="3.5" y="5" width="17" height="15" rx="2.5"/><path d="M3.5 10h17M8 3v4M16 3v4"/>'],
    ["Products", "Products with a name, price, photo, category and description", '<path d="M4 8l8-4 8 4v8l-8 4-8-4z"/><path d="M4 8l8 4 8-4M12 12v8"/>'],
    ["Jobs", "Job openings with a title, place, type (full or part time) and what the job involves", '<rect x="3.5" y="7" width="17" height="12" rx="2.5"/><path d="M9 7V5h6v2"/>'],
    ["Reviews", "Customer reviews with the person's name, star rating and what they said", '<path d="M12 4l2.4 4.9 5.4.8-3.9 3.8.9 5.4L12 16.4 7.2 18.9l.9-5.4L4.2 9.7l5.4-.8z"/>'],
    ["FAQ", "Frequently asked questions, each with a question and its answer", '<circle cx="12" cy="12" r="8.5"/><path d="M9.6 9.6a2.5 2.5 0 1 1 3.4 2.3c-.6.3-1 .8-1 1.5v.4M12 17h.01"/>'],
  ];
  let ncWay = "ai", ncDet = true;
  // quick starts that usually want a page per item (articles, jobs, events), others usually not
  const NC_DET = { "Blog posts": true, Events: true, Jobs: true, Products: true, Team: false, Reviews: false, FAQ: false };
  function newCollection() {
    const w = document.createElement("div"); w.className = "dlg-wrap";
    const QI = (d) => `<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
    w.innerHTML = `<form class="dlg ncw" role="dialog" aria-modal="true" aria-labelledby="ncwT" novalidate>
      <header class="ncw-h"><div><h3 id="ncwT">New collection</h3><p>A list you manage in the CMS, like blog posts or your team.</p></div>
        <button type="button" class="ncw-x" data-x aria-label="Close">${SVG('<path d="M18 6 6 18M6 6l12 12"/>', 18)}</button></header>
      <p class="ncw-step">How do you want to start?</p>
      <div class="ncw-tabs" role="tablist" aria-label="How to start">
        <button type="button" role="tab" data-way="ai" aria-selected="${ncWay === "ai"}">${IC.spark}<span>Create with AI</span></button>
        <button type="button" role="tab" data-way="manual" aria-selected="${ncWay === "manual"}">${IC.coll}<span>Create manually</span></button></div>
      <div class="ncw-pane" data-pane="ai">
        <label class="ncw-l" for="ncDesc">What should it hold?</label>
        <textarea id="ncDesc" rows="3" maxlength="400" placeholder="e.g. Our team: each person's name, role, photo and a short bio"></textarea>
        <p class="ncw-l2">Or start from one of these</p>
        <div class="ncw-q">${NC_QUICK.map(([n, , ic]) => `<button type="button" data-q="${esc(n)}">${QI(ic)}<span>${esc(n)}</span></button>`).join("")}</div>
        <p class="ncw-l ncw-dl">A page for each item?</p>
        <div class="ncw-det" role="radiogroup" aria-label="A page for each item">
          <label><input type="radio" name="ncDet" value="yes"${ncDet ? " checked" : ""}><span><b>Yes, each gets its own page</b><i>Cards link to a full page, like a blog article</i></span></label>
          <label><input type="radio" name="ncDet" value="no"${ncDet ? "" : " checked"}><span><b>No, just show them</b><i>Shown in sections only, with no links</i></span></label></div>
        <div class="ncw-note">${IC.spark}<span>The AI adds it to your site in your style, with 3 real items. You can edit everything after.</span></div>
      </div>
      <div class="ncw-pane" data-pane="manual" hidden>
        <label class="ncw-l" for="ncName">Name</label>
        <input id="ncName" maxlength="60" placeholder="e.g. Blog posts" autocomplete="off">
        <div class="ncw-q sm">${NC_QUICK.map(([n, , ic]) => `<button type="button" data-n="${esc(n)}">${QI(ic)}<span>${esc(n)}</span></button>`).join("")}</div>
        <div class="ncw-note plain">${IC.coll}<span>Starts empty, with fields that suit it. Add items now and show it on a page when you're ready.</span></div>
      </div>
      <footer class="ncw-f"><span class="ncw-k" data-k></span><button type="submit" class="btn grad ncw-go" data-go disabled></button></footer></form>`;
    document.body.appendChild(w);
    const f = w.querySelector("form"), desc = w.querySelector("#ncDesc"), name = w.querySelector("#ncName"), go = w.querySelector("[data-go]"), key = w.querySelector("[data-k]");
    const mac = /Mac|iPhone|iPad/.test(navigator.platform);
    const sync = () => {
      const ai = ncWay === "ai", v = (ai ? desc : name).value.trim();
      w.querySelectorAll("[data-way]").forEach((t) => t.setAttribute("aria-selected", t.dataset.way === ncWay));
      w.querySelectorAll("[data-pane]").forEach((p) => p.hidden = p.dataset.pane !== ncWay);
      go.innerHTML = ai ? `${IC.spark}<span>Generate</span>` : `<span>Create collection</span>`; go.disabled = !v;
      key.textContent = ai ? (mac ? "⌘ Enter to generate" : "Ctrl Enter to generate") : "Enter to create";
      w.querySelectorAll("[data-q]").forEach((b) => b.classList.toggle("on", desc.value.trim() === (NC_QUICK.find((x) => x[0] === b.dataset.q) || [])[1]));
      w.querySelectorAll("[data-n]").forEach((b) => b.classList.toggle("on", name.value.trim() === b.dataset.n));
    };
    const focusNow = () => setTimeout(() => (ncWay === "ai" ? desc : name).focus(), 30);
    w.querySelectorAll("[data-way]").forEach((t) => t.onclick = () => { ncWay = t.dataset.way; sync(); focusNow(); });
    w.querySelector(".ncw-tabs").onkeydown = (e) => { if (e.key === "ArrowLeft" || e.key === "ArrowRight") { ncWay = ncWay === "ai" ? "manual" : "ai"; sync(); w.querySelector(`[data-way="${ncWay}"]`).focus(); } };
    const setDet = (v) => { ncDet = v; w.querySelectorAll('input[name="ncDet"]').forEach((r) => r.checked = (r.value === "yes") === v); };
    w.querySelectorAll('input[name="ncDet"]').forEach((r) => r.onchange = () => { ncDet = r.value === "yes"; });
    w.querySelectorAll("[data-q]").forEach((b) => b.onclick = () => { desc.value = NC_QUICK.find((x) => x[0] === b.dataset.q)[1]; if (b.dataset.q in NC_DET) setDet(NC_DET[b.dataset.q]); sync(); desc.focus(); desc.setSelectionRange(desc.value.length, desc.value.length); });
    w.querySelectorAll("[data-n]").forEach((b) => b.onclick = () => { name.value = b.dataset.n; sync(); name.focus(); });
    desc.oninput = sync; name.oninput = sync;
    desc.onkeydown = (e) => { if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) { e.preventDefault(); f.requestSubmit(); } };
    const esc_ = (e) => { if (e.key === "Escape" && document.body.contains(w) && !document.querySelector(".gsd")) { e.preventDefault(); e.stopPropagation(); close(); } };
    const close = () => { document.removeEventListener("keydown", esc_, true); w.remove(); };
    w._kill = close;
    w.querySelector("[data-x]").onclick = close; w.onclick = (e) => { if (e.target === w) close(); };
    document.addEventListener("keydown", esc_, true);                // Escape works wherever the focus is
    f.onsubmit = (e) => {
      e.preventDefault();
      if (ncWay === "ai") { const v = desc.value.trim(); if (!v) return desc.focus(); close(); askNew(v, ncDet); }
      else { const v = name.value.trim(); if (!v) return name.focus(); close(); createManual(v); }
    };
    sync(); focusNow();
  }

  document.addEventListener("keydown", (e) => { if (e.key === "Escape" && document.body.classList.contains("cms-open") && !document.querySelector(".cms-sheet-wrap, .dlg-wrap")) C.close(); });
})();
