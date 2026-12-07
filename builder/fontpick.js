// Font picker: every Google font, searchable, each shown in its own face (loaded on demand, just the letters of its
// name). The site's own theme fonts come first, so picking them keeps the site linked to its theme.
(function () {
  const esc = (s) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
  const CAT = { s: "Sans", r: "Serif", d: "Display", h: "Script", m: "Mono" };
  const FALLBACK = { s: "system-ui, sans-serif", r: "Georgia, serif", d: "system-ui, sans-serif", h: "cursive", m: "ui-monospace, monospace" };
  const POPULAR = ["Inter", "DM Sans", "Manrope", "Plus Jakarta Sans", "Outfit", "Space Grotesk", "Work Sans", "Figtree", "Onest", "Geist", "Sora",
    "Bricolage Grotesque", "Albert Sans", "Funnel Display", "Funnel Sans", "Fraunces", "Playfair Display", "Lora", "Newsreader", "DM Serif Display",
    "Cormorant Garamond", "Libre Baskerville", "IBM Plex Sans", "IBM Plex Serif", "Archivo", "Syne", "Instrument Sans", "Rubik", "Nunito Sans", "Lexend"];
  let FONTS = null;
  const F = window.FontPick = {};
  // a test account's builder (served from /static-b/, window.GS_TEST) reads the test release's own list: the workspace's Python
  // uses the copy in its image, so both sides make the same font addresses (review #4, 2026-11-22). Everyone else: as before.
  F.src = () => window.GS_TEST ? `${P}/static-b/fonts.json?v=${window.GS_BUILD || 0}` : `${P}/static/fonts.json`;
  const get = async (u) => { const r = await fetch(u); if (!r.ok) throw new Error("fonts " + r.status); return r.json(); };
  F.list = async () => FONTS || (FONTS = await (window.GS_TEST ? get(F.src()).catch(() => get(`${P}/static/fonts.json`)) : (await fetch(F.src())).json()));   // no test copy yet: the usual list
  // fonts.json: family → "<category>:<weights>", e.g. "s:3457" = sans with 300/400/500/700 (from Google's own list, 2026-10-24).
  // Asking Google for a weight a font doesn't have fails the whole request, so every request asks only for real ones.
  const cat = (f) => ((FONTS && FONTS[f]) || "s")[0];
  F.has = (f) => !!(FONTS && FONTS[f]);
  F.stack = (f) => `"${f}", ${FALLBACK[cat(f)]}`;
  F.weights = (f) => { const w = ((FONTS && FONTS[f]) || "s:4").split(":")[1] || "4"; return [...w].map((d) => +d * 100); };
  // real italic letters (B19, decision 6, 2026-11-22): fonts.json's optional 3rd part = the weights with an italic ("s:3457:47",
  // tools/fonts_ital.py). Asked for only on a site that has them on — a new site, or its owner turned italic on (the workspace
  // says so: /__theme "ital", ws/gsital.py) — so an existing site's font addresses stay exactly as they are on every save.
  // ws/gsedits.py _italw / _spec(f, ital) is the twin (tests/test_gsedits_parity.py).
  F.italWeights = (f) => { const p = ((FONTS && FONTS[f]) || "").split(":")[2] || ""; return [...p].map((d) => +d * 100).filter((x) => x > 0); };
  let ITAL = false;
  F.setItal = (on) => { ITAL = !!on; };
  F.italOn = () => ITAL;
  const spec = (f) => { const w = F.weights(f).filter((x) => x >= 300 && x <= 800);
    const plain = w.length > 1 ? ":wght@" + w.join(";") : w.length === 1 && w[0] !== 400 ? ":wght@" + w[0] : "";
    const iw = ITAL ? F.italWeights(f).filter((x) => x >= 300 && x <= 800) : [];
    return w.length && iw.length ? ":ital,wght@" + [...w.map((x) => "0," + x), ...iw.map((x) => "1," + x)].join(";") : plain; };
  // has this font real italic letters? true / false, or null when it isn't known (a system font, the site's own CSS): no warning then
  F.hasItalic = (fam) => { const up = F.italics(fam); if (up && up.length) return true;
    if (own && own.some((x) => x.family === fam)) return false; if (!F.has(fam)) return null; return F.italWeights(fam).length > 0; };
  // italics just turned on: the Google fonts already on the page are asked again, now with their italic letters
  F.relink = (doc) => { if (!doc) return; doc.querySelectorAll('link[id^="gs-ed-font-"]').forEach((l) => {
    try { const fam = (new URL(l.href).searchParams.get("family") || "").split(":")[0]; if (fam && F.has(fam)) { const u = F.url([fam]); if (l.href !== u) l.href = u; } } catch (e) {} }); };
  F.url = (fams, text) => "https://fonts.googleapis.com/css2?" + fams.map((f) => "family=" + encodeURIComponent(f).replace(/%20/g, "+") + (text ? "" : spec(f))).join("&") + (text ? "&text=" + encodeURIComponent(text) : "") + "&display=swap";
  // the whole font into a page (the site preview or this builder)
  F.load = (doc, fam) => {
    if (!doc || !fam) return;
    if ((own || []).some((x) => x.family === fam)) return linkOnPage(doc);   // the site's own font: its file, fresh (not Google)
    const id = "gs-ed-font-" + fam.replace(/\W/g, "");
    if (doc.getElementById(id)) return;
    const l = doc.createElement("link"); l.id = id; l.rel = "stylesheet"; l.href = F.url([fam]); doc.head.appendChild(l);
  };
  // just the letters of each name, so the list can show every font in its own face cheaply
  const previewed = new Set();
  function preview(fams) {
    const todo = fams.filter((f) => !previewed.has(f)); if (!todo.length) return;
    for (let i = 0; i < todo.length; i += 20) {
      const chunk = todo.slice(i, i + 20); chunk.forEach((f) => previewed.add(f));
      const l = document.createElement("link"); l.rel = "stylesheet"; l.href = F.url(chunk, chunk.join("") + "Aa"); document.head.appendChild(l);
    }
  }

  let pop = null;
  const UPI = '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 16V4M7 9l5-5 5 5M5 20h14"/></svg>';
  const LNK = '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M10 14a4 4 0 0 0 5.66 0l3-3a4 4 0 0 0-5.66-5.66l-1 1"/><path d="M14 10a4 4 0 0 0-5.66 0l-3 3a4 4 0 0 0 5.66 5.66l1-1"/></svg>';
  const PENCIL = '<svg viewBox="0 0 24 24" width="12" height="12" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 20h4L19 9a2.8 2.8 0 0 0-4-4L4 16v4z"/><path d="M13.5 6.5l4 4"/></svg>';
  let under = null;                                       // the list a side list (a theme font's replacement) opened from
  F.close = () => { if (pop) { pop.remove(); pop = null; } if (under) { under.remove(); under = null; } };
  // ---------- the site's own fonts (feedback 2026-11-10): uploaded files and web-font links (gsfonts.py) ----------
  const api = (q, opts) => fetch(`${P}/w/${GS.ws.id}/api/fonts${q || ""}`, { credentials: "same-origin", ...(opts || {}), headers: { "X-GSW": "1", ...(window.siteHdr ? siteHdr() : {}), ...((opts || {}).headers || {}) } });
  let own = null;
  F.own = async (fresh) => { if (own && !fresh) return own; try { own = (await (await api()).json()).fonts || []; } catch (e) { own = own || []; } ownPreview(); return own; };
  // their letters in the picker: the same rules the site uses, pointing at the site's files
  function ownPreview() {
    let st = document.getElementById("gsOwnFonts"); if (!st) { st = document.createElement("style"); st.id = "gsOwnFonts"; document.head.appendChild(st); }
    const base = (GS.ws && (GS.ws.pbase || GS.ws.base) || "") + "/p/site/";
    st.textContent = (own || []).map((x) => x.kind === "css" ? `@import url("${x.src}");` : `@font-face { font-family: "${x.family}"; src: url("${x.kind === "file" ? base + x.src : x.src}"); font-weight: ${x.weight || 400}; font-style: ${x.style || "normal"}; font-display: swap; }`).join("\n");
  }
  // the page in the editor loads gs-fonts.css at once (the server linked every saved page; this one is on screen)
  function linkOnPage(dd) {
    const d = dd || (window.Editor && Editor.getDoc && Editor.getDoc()); if (!d || !d.head) return;
    const href = "../".repeat(Math.max(0, (Editor.page || "").split("/").length - 1)) + "gs-fonts.css";
    if (![...d.querySelectorAll('link[rel="stylesheet"]')].some((x) => /gs-fonts\.css/.test(x.getAttribute("href") || "") && x.id !== "gs-ed-fonts-live")) {
      const l = d.createElement("link"); l.rel = "stylesheet"; l.setAttribute("href", href); d.head.appendChild(l); if (Editor.markDirty) Editor.markDirty(); }
    // a fresh copy for the editor only (an editor id: never saved), so a font just added shows without a reload
    let lv = d.getElementById("gs-ed-fonts-live"); if (!lv) { lv = d.createElement("link"); lv.id = "gs-ed-fonts-live"; lv.rel = "stylesheet"; d.head.appendChild(lv); }
    lv.setAttribute("href", href + "?v=" + Date.now());
  }
  // for Styles → Custom fonts (editor.js)
  F.isOwn = (fam) => (own || []).some((x) => x.family === fam);
  // the weights an uploaded font has an italic file for (QA 2026-11-22 B10: the text style Weight list showed no italics even
  // when "Satoshi-BoldItalic.woff2" was uploaded; gsfonts keeps each file's style) → ["400", "700"]; null until the list is in
  F.italics = (fam) => own ? [...new Set(own.filter((x) => x.family === fam && x.kind === "file" && x.style === "italic").map((x) => String(x.weight || "400")))].sort() : null;
  F.addFile = (f) => addOwn(f, `?name=${encodeURIComponent(f.name)}`);
  F.addLink = (url, family) => addOwn(JSON.stringify({ url, family }));
  F.removeOwn = async (family) => { await api("", { method: "POST", body: JSON.stringify({ remove: family }), headers: { "Content-Type": "application/json" } }).catch(() => null); return F.own(true); };
  async function addOwn(body, q) {
    const r = await api(q, { method: "POST", body, headers: q ? {} : { "Content-Type": "application/json" } }).catch(() => null);
    const d = r ? await r.json().catch(() => ({})) : {};
    if (!r || !r.ok || !d.font) { if (window.gsAlert) gsAlert(d.error || "That font couldn't be added. Try again.", { title: "Font not added" }); return null; }
    await F.own(true); linkOnPage(); return d.font;
  }
  F.spec = spec;
  F.open = async (anchor, opts) => {
    if (opts.side && pop) { if (under) under.remove(); under = pop; pop = null; } else F.close();
    // the list opens and its search box takes the keys AT ONCE; the fonts load after (video tutorial 2026-12-03: the first
    // letter typed was lost — "Fraunces" became "raunces" — while the box waited for the site's own fonts to come back)
    pop = document.createElement("div"); pop.className = "fpop";
    const me = pop;
    pop.innerHTML = `<div class="fsearch"><svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M17 17L21 21" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="1.5"/><path d="M19 11C19 6.58172 15.4183 3 11 3C6.58172 3 3 6.58172 3 11C3 15.4183 6.58172 19 11 19C15.4183 19 19 15.4183 19 11Z" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="1.5"/></svg>
      <input placeholder="Search ${FONTS ? Object.keys(FONTS).length.toLocaleString() + " " : ""}Google fonts" autocomplete="off" spellcheck="false"></div><div class="flist"></div>`;
    document.body.appendChild(pop);
    const r = anchor.getBoundingClientRect(), h = Math.min(420, window.innerHeight - 40);
    pop.style.width = Math.max(260, r.width) + "px"; pop.style.left = Math.min(r.left, window.innerWidth - Math.max(260, r.width) - 10) + "px";
    pop.style.top = (r.bottom + 6 + h > window.innerHeight ? Math.max(10, r.top - h - 6) : r.bottom + 6) + "px"; pop.style.maxHeight = h + "px";
    // from the right panel: it floats beside the panel, over the canvas (2026-11-10), at the height of its field
    const rp = document.getElementById("rpanel");
    if (rp && document.body.classList.contains("agent-right") && rp.contains(anchor)) {
      const pr = rp.getBoundingClientRect(), w = 300;
      pop.classList.add("fpop-float"); pop.style.width = w + "px"; pop.style.left = Math.max(10, pr.left - w - 12) + "px";
      pop.style.top = Math.max(12, Math.min(r.top - 40, window.innerHeight - h - 12)) + "px";
    }
    if (under) {                                            // beside the list it came from, like Framer (2026-11-10)
      const ur = under.getBoundingClientRect(), w = Math.max(260, ur.width), l = ur.left - w - 10 >= 8 ? ur.left - w - 10 : Math.min(innerWidth - w - 8, ur.right + 10);
      pop.classList.add("fpop-side", "fpop-float"); pop.style.width = w + "px"; pop.style.left = Math.round(l) + "px"; pop.style.top = Math.round(ur.top) + "px";
      if (opts.title) pop.insertAdjacentHTML("afterbegin", `<p class="fside-h">${esc(opts.title)}</p>`);
    }
    pop.querySelector(".fsearch").insertAdjacentHTML("afterend", `<div class="fcats">${[["", "All"], ...Object.entries(CAT)].map(([k, l]) => `<button data-cat="${k}" class="${k ? "" : "on"}">${l}</button>`).join("")}</div>`);
    // your own font: one small upload button in the search bar (2026-11-14: "the custom font adding option should be cleaner")
    if (window.Editor && Editor.openCustomFonts) {
      pop.querySelector(".fsearch").insertAdjacentHTML("beforeend", `<button type="button" class="fup" data-fmanage title="Add your own font" aria-label="Add your own font">${UPI}</button>`);
      pop.querySelector("[data-fmanage]").onclick = () => { F.close(); Editor.openCustomFonts(); };
    }
    const input = pop.querySelector("input"), list = pop.querySelector(".flist");
    input.focus();
    input.onkeydown = (e) => { if (e.key === "Escape") F.close(); if (e.key === "Enter") { const b = list.querySelector("[data-f]"); if (b) b.click(); } };
    // a click elsewhere closes it, also while it loads (review 2026-12-03)
    setTimeout(() => document.addEventListener("pointerdown", function off(e) { if (!pop) return document.removeEventListener("pointerdown", off);
      if (pop.contains(e.target) || e.target === anchor) return;
      if (under && under.contains(e.target)) { pop.remove(); pop = under; under = null; return; }      // back to the first list
      F.close(); document.removeEventListener("pointerdown", off); }), 0);
    { const d = window.Editor && Editor.getDoc && Editor.getDoc(); if (d) d.addEventListener("pointerdown", () => F.close(), { capture: true, once: true }); }   // a click on the page closes it too
    // fresh each time: a font added in another tab or by a teammate shows too. The list couldn't load: no empty box left behind
    try { await Promise.all([F.list(), F.own(true)]); } catch (e) { if (pop === me) F.close(); return; }
    if (pop !== me) return;                     // closed, or another list opened, while they loaded
    input.placeholder = `Search ${Object.keys(FONTS).length.toLocaleString()} Google fonts`;
    let only = "";
    const item = (f, sub, val) => `<button class="fitem${opts.current === f ? " on" : ""}" data-f="${esc(val || f)}" data-fam="${esc(f)}"><span style="font-family:'${esc(f)}', ${FALLBACK[cat(f)]}">${esc(f)}</span><i>${esc(sub)}</i></button>`;
    // every Google font is listed (2026-10-24); each one's letters load only when it scrolls into view
    const seen = new IntersectionObserver((es) => {
      const fams = es.filter((e) => e.isIntersecting).map((e) => { seen.unobserve(e.target); return e.target.dataset.fam; }).filter((f) => f && FONTS[f]);
      if (fams.length) preview(fams);
    }, { root: list, rootMargin: "200px 0px" });
    const render = () => {
      const q = input.value.trim().toLowerCase();
      // (2026-11-14: "I can see variable fonts too"): a theme font that only points at another one (var(--gs-font-heading))
      // or has no real name is left out, and each family shows once
      const theme = (opts.theme || []).filter((t) => t && t.family && !/^var\(/.test(String(t.family)) && !/^--/.test(String(t.family)))
        .filter((t, i, a) => a.findIndex((y) => y.family === t.family) === i)
        .map((t) => /^--/.test(String(t.label || "")) || /^Font \d+$/.test(String(t.label || "")) ? Object.assign({}, t, { label: "" }) : t)
        .filter((t) => !q || t.family.toLowerCase().includes(q) || (t.label || "").toLowerCase().includes(q));
      let all = Object.keys(FONTS).filter((f) => !only || cat(f) === only);
      if (q) all = all.filter((f) => f.toLowerCase().includes(q)).sort((a, b) => (a.toLowerCase().startsWith(q) ? 0 : 1) - (b.toLowerCase().startsWith(q) ? 0 : 1));
      const pop1 = q ? [] : POPULAR.filter((f) => FONTS[f] && (!only || cat(f) === only)), rest = all.filter((f) => q || !pop1.includes(f));
      list.innerHTML = (opts.allowDefault && !q ? `<button class="fitem${!opts.current ? " on" : ""}" data-f=""><span>As designed</span></button>` : "") +
        ((own || []).filter((x, i, a) => a.findIndex((y) => y.family === x.family) === i).filter((x) => !q || x.family.toLowerCase().includes(q)).length ? `<p>Your own fonts</p>` + (own || []).filter((x, i, a) => a.findIndex((y) => y.family === x.family) === i).filter((x) => !q || x.family.toLowerCase().includes(q)).map((x) => `<button class="fitem${opts.current === x.family ? " on" : ""}" data-f="${esc(x.value)}" data-fam="${esc(x.family)}"><span style="font-family:'${esc(x.family)}', system-ui">${esc(x.family)}</span><i>${x.kind === "file" ? "Uploaded" : "Web font"}</i></button>`).join("") : "") +

        (theme.length ? `<p>Your site's fonts</p>` + theme.map((t) => item(t.family, t.label, t.value).replace(/<\/button>$/, opts.onEditTheme && /^var\(/.test(t.value) ? `<span class="sw-ed fed" role="button" tabindex="0" data-fed="${esc(t.value)}" title="Change this font everywhere on your site">${PENCIL}</span></button>` : "</button>")).join("") : "") +
        (pop1.length ? `<p>Popular</p>` + pop1.map((f) => item(f, CAT[cat(f)])).join("") : "") +
        (rest.length ? `<p>${q ? rest.length.toLocaleString() + " found" : "All Google fonts · " + rest.length.toLocaleString()}</p>` + rest.map((f) => item(f, CAT[cat(f)])).join("") : q ? `<p>No font called "${esc(q)}"</p>` : "");
      list.scrollTop = 0;
      list.querySelectorAll(".fitem[data-fam]").forEach((b) => seen.observe(b));
      list.querySelectorAll("[data-f]").forEach((b) => b.onclick = () => { const v = b.dataset.f, fam = b.dataset.fam; F.close(); opts.onPick(v, fam); });

      const up = list.querySelector("[data-fup]"), lk = list.querySelector("[data-flink]");
      if (up) up.onclick = () => {
        const fi = document.createElement("input"); fi.type = "file"; fi.accept = ".woff2,.woff,.ttf,.otf"; fi.multiple = true;
        fi.onchange = async () => {
          let last = null; up.querySelector("span").textContent = "Adding…";
          for (const f of fi.files) { const x = await addOwn(f, `?name=${encodeURIComponent(f.name)}`); if (x) last = x; }
          if (last) { F.close(); opts.onPick(last.value, last.family); if (window.toast) toast(`“${last.family}” added to your fonts.`); } else render();
        };
        fi.click();
      };
      if (lk) lk.onclick = () => {
        lk.parentElement.outerHTML = `<form class="flink"><input name="u" placeholder="https://… link to the font (stylesheet or file)" autocomplete="off" spellcheck="false" required>
          <input name="n" placeholder="Font name (as the font site shows it)" autocomplete="off" spellcheck="false"><div><button type="button" class="btn sm" data-fx>Cancel</button><button class="btn sm light">Add font</button></div></form>`;
        const fm = list.querySelector(".flink"); fm.querySelector("input").focus();
        fm.querySelector("[data-fx]").onclick = () => render();
        fm.onsubmit = async (e) => { e.preventDefault(); const b = fm.querySelector("button.light"); b.disabled = true; b.textContent = "Adding…";
          const x = await addOwn(JSON.stringify({ url: fm.u.value.trim(), family: fm.n.value.trim() }));
          if (x) { F.close(); opts.onPick(x.value, x.family); if (window.toast) toast(`“${x.family}” added to your fonts.`); } else { b.disabled = false; b.textContent = "Add font"; } };
      };
      // a theme font's pencil (2026-11-09): pick its replacement; the site's theme changes, everywhere it's used
      list.querySelectorAll("[data-fed]").forEach((p) => p.addEventListener("click", (e) => { e.preventDefault(); e.stopPropagation();
        const val = p.dataset.fed, fam0 = p.closest("[data-fam]").dataset.fam, label = (p.closest(".fitem").querySelector("i") || {}).textContent || "font";
        const edit = opts.onEditTheme;
        F.open(anchor, { side: true, current: fam0, title: "Change " + label, onPick: (v, fam) => { if (fam && fam !== fam0) edit(val, fam); } });
      }, true));
    };
    pop.querySelectorAll("[data-cat]").forEach((b) => b.onclick = () => { only = b.dataset.cat; pop.querySelectorAll("[data-cat]").forEach((x) => x.classList.toggle("on", x === b)); render(); });
    input.oninput = render; render(); if (document.activeElement !== input && (!document.activeElement || document.activeElement === document.body || pop.contains(document.activeElement) || document.activeElement === anchor)) input.focus();
    { const on = list.querySelector(".fitem.on"); if (on) requestAnimationFrame(() => { const g = list.getBoundingClientRect(), r = on.getBoundingClientRect(); list.scrollTop += (r.top - g.top) - list.clientHeight / 2 + r.height / 2; }); }   // the font in use is in view
  };
})();
