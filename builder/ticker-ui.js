// The item ticker in the visual builder (2026-11-07: a ticker that holds words, pictures, logos, cards…). The band is
// drawn by gsticker.js (the same file the AI uses); its items are ordinary page parts, edited by clicking them like anything
// else. This file adds: TickerUI.build() for the Blocks panel, the "Ticker" + "Look" cards when the band is picked (its items
// as a list to click, add, move and remove; direction, speed, gap, sizes, pause, fade, grey logos; Play to see it move
// here), and a small "Ticker item" card on top of the normal panel when one of its items is picked.
(function () {
  const esc = (s) => String(s ?? "").replace(/[&<>"'`]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;", "`": "&#96;" })[c]);
  const E = () => window.Editor, I = () => window.Inspector, T = () => window.GSTicker;
  const TU = window.TickerUI = {};
  const say = (m) => { if (window.toast) toast(m); };
  const nid = () => Math.random().toString(36).slice(2, 8);
  const ICON = (p, w) => `<svg viewBox="0 0 24 24" width="${w || 14}" height="${w || 14}" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${p}</svg>`;
  const CHEV = ICON('<path d="M18 9C18 9 13.58 15 12 15C10.42 15 6 9 6 9" stroke-width="1.5"/>');
  const ARROW = ICON('<path d="M9 6l6 6-6 6" stroke-width="1.6"/>');
  const KIND_IC = { text: ICON('<path d="M5.5 7V5.5h13V7M12 5.5v13M9.5 18.5h5"/>'), image: ICON('<rect x="3.5" y="5" width="17" height="14" rx="3"/><circle cx="9" cy="10" r="1.6"/><path d="M5 17l4.5-4 3 2.5 3-2.5L20 17"/>'),
    logo: ICON('<rect x="3.5" y="8" width="5.5" height="5.5" rx="1.6"/><path d="M12 10.75h8.5"/>'), icon: ICON('<path d="M12 4l2.4 4.9 5.4.8-3.9 3.8.9 5.4L12 16.4 7.2 18.9l.9-5.4-3.9-3.8 5.4-.8z"/>'), card: ICON('<rect x="3.5" y="5" width="17" height="14" rx="3"/><path d="M7 10h10M7 13.5h6"/>'), other: ICON('<rect x="4" y="4" width="16" height="16" rx="4"/>') };

  // ---------- a new band (the Blocks panel) ----------
  function ensureHead(d) {
    d = d || (E().getDoc && E().getDoc()); if (!d || !T()) return;
    let st = d.getElementById(T().STYLE_ID);
    if (!st) { st = d.createElement("style"); st.id = T().STYLE_ID; const cs = d.head && d.head.querySelector("meta[charset]"); if (cs) cs.after(st); else (d.head || d.documentElement).prepend(st); }   // early: the site's CSS wins
    let ch = false;
    if (st.textContent.trim() !== T().css.trim()) { st.textContent = "\n" + T().css + "\n"; ch = true; }   // saved, so Preview and the live site get it too
    let js = d.getElementById(T().SCRIPT_ID);
    if (!js) { js = d.createElement("script"); js.id = T().SCRIPT_ID; d.head.appendChild(js); ch = true; }              // runs on the live site, never in the builder
    if (js.textContent !== T().RUNTIME) { js.textContent = T().RUNTIME; ch = true; }
    return ch;
  }
  TU.build = (d, preset) => {
    const cfg = Object.assign({}, T().PRESETS[preset] || {});
    const t = d.createElement("template"); t.innerHTML = T().html(cfg);
    const el = t.content.firstElementChild; el.setAttribute("data-gs-user", "");
    ensureHead(d); edCss(d);
    return el;
  };
  TU.styleNew = () => ensureHead();

  // ---------- in the builder: still, every item reachable; Play shows the loop (copies the builder drops on save) ----------
  function edCss(d) {
    d = d || E().getDoc(); if (!d || d.getElementById("gs-ed-mq")) return;
    const s = d.createElement("style"); s.id = "gs-ed-mq";
    s.textContent = "[data-gs-ed-clone]{pointer-events:none!important}[data-gs-ticker]:not([data-gs-ed-play])>.gs-mq-track>*{animation:none}";   // no scroll box: items past the edge are reached from the panel's list
    (d.head || d.documentElement).appendChild(s);
  }
  let playing = null;
  function stop() {
    if (!playing) return;
    const el = playing; playing = null;
    el.removeAttribute("data-gs-ed-play");
    el.querySelectorAll("[data-gs-ed-clone]").forEach((x) => x.remove());
    const s = el.ownerDocument.getElementById("gs-ed-mqdur"); if (s) s.remove();
  }
  function play(el) {
    stop(); const d = el.ownerDocument; edCss(d); ensureHead(d);
    el.scrollLeft = 0;
    const ok = T().loop(el, "data-gs-ed-clone", (dur) => {
      let s = d.getElementById("gs-ed-mqdur"); if (!s) { s = d.createElement("style"); s.id = "gs-ed-mqdur"; d.head.appendChild(s); }
      // the builder stills every animation while editing (*{animation:none!important}): Play's own rule wins over it
      s.textContent = `[data-gs-ed-play]{--gs-mq-dur:${dur}}[data-gs-ed-play]>.gs-mq-track{animation:gs-mq-x ${dur} linear infinite!important}`
        + `[data-gs-ed-play]:is([data-dir=up],[data-dir=down])>.gs-mq-track{animation-name:gs-mq-y!important}[data-gs-ed-play]:is([data-dir=right],[data-dir=down])>.gs-mq-track{animation-direction:reverse!important}`;
    });
    if (!ok) return say("Add an item first.");
    el.setAttribute("data-gs-ed-play", ""); playing = el;
  }
  TU.stop = stop;
  const SKIPN = (n) => n.nodeType !== 1 || /^(SCRIPT|STYLE)$/.test(n.tagName) || (n.id || "").startsWith("gs-ed-") || n.hasAttribute("data-gs-ed-clone") || n.classList.contains("gs-mq-track");
  TU.attach = (d) => { if (!d) return false; stop(); TU.watch(d); let ch = TU.clean(d) > 0;
    d.querySelectorAll("[data-gs-ticker]").forEach((b) => { if (!trackOf(b)) { const t = d.createElement("div"); t.className = "gs-mq-track"; while (b.firstChild) t.appendChild(b.firstChild); b.appendChild(t); ch = true; } });   // a band that lost its track: a ticker again
    if (d.querySelector("[data-gs-ticker]")) { edCss(d); ch = ensureHead(d) || ch; } return ch; };
  TU.watch = (d) => {
    if (!d || d._gsMqWatch || !window.MutationObserver) return; d._gsMqWatch = true;
    const fix = (band) => { const t = trackOf(band); if (!t) return; let before = true; const first = t.firstChild;
      [...band.children].forEach((c) => { if (c === t) { before = false; return; } if (SKIPN(c)) return; if (before) t.insertBefore(c, first); else t.appendChild(c); }); };
    new MutationObserver((ms) => { const seen = new Set(); ms.forEach((m) => { if (m.target && m.target.hasAttribute && m.target.hasAttribute("data-gs-ticker") && [...m.addedNodes].some((n) => !SKIPN(n))) seen.add(m.target); }); seen.forEach(fix); })
      .observe(d.body || d.documentElement, { childList: true, subtree: true });
    d.querySelectorAll("[data-gs-ticker]").forEach(fix);
  };
  // a page saved with the live loop's copies in it (2026-11-07 bug): back to its own items as soon as it opens
  TU.clean = (d) => {
    if (!d) return 0; const cs = d.querySelectorAll("[data-gs-mq-copy]"); cs.forEach((x) => x.remove());
    d.querySelectorAll(".gs-mq-on").forEach((x) => { x.classList.remove("gs-mq-on"); x.style.removeProperty("--gs-mq-dur"); });
    return cs.length;
  };

  // ---------- what is picked ----------
  const bandOf = (el) => el && el.closest && el.closest("[data-gs-ticker]");
  const trackOf = (b) => b && b.querySelector(":scope > .gs-mq-track");
  const itemsOf = (b) => { const t = trackOf(b); return t ? [...t.children].filter((x) => !x.hasAttribute("data-gs-ed-clone") && !x.hasAttribute("data-gs-mq-copy")) : []; };
  const itemOf = (el) => { const b = bandOf(el), t = trackOf(b); if (!t || el === b || el === t) return null; let x = el; while (x && x.parentElement !== t) x = x.parentElement; return x; };
  const kindOf = (x) => /^svg$/i.test(x.tagName) || x.matches(".gs-mq-icon") ? "icon" : x.matches(".gs-mq-logo") || (x.tagName === "IMG" && /logo/i.test(x.className + x.alt)) ? "logo" : x.tagName === "IMG" || x.tagName === "PICTURE" ? "image" : x.matches(".gs-mq-card") ? "card" : x.matches(".gs-mq-text") || !x.children.length ? "text" : "other";
  const labelOf = (x) => { const k = kindOf(x);
    if (k === "image" || k === "logo") return (x.getAttribute("alt") || "").trim() || (k === "logo" ? "Logo" : "Picture");
    if (k === "icon") return "Icon";
    const first = k === "card" ? [...x.querySelectorAll("p, h3, h4, span, b, strong")].find((n) => n.textContent.trim()) : null;
    return ((first || x).textContent || "").replace(/\s+/g, " ").trim().slice(0, 40) || (k === "card" ? "Card" : "Item"); };

  const row = (label, ctl, cls) => `<div class="pr${cls ? " " + cls : ""}"><span class="pl"><span>${label}</span></span><div class="pc">${ctl}</div></div>`;
  const num = (key, val, min, max, unit) => `<label class="nf tk-n"><input data-mq="${key}" inputmode="numeric" autocomplete="off" value="${esc(val)}" data-min="${min}" data-max="${max}" aria-label="${key}">${unit ? `<i>${unit}</i>` : ""}</label>`
    + `<input class="rng" type="range" data-mqr="${key}" min="${min}" max="${max}" step="1" value="${esc(val)}" aria-label="${key}">`;
  const onoff = (key, on) => `<div class="segs"><button type="button" data-mqt="${key}" data-v="0" class="${on ? "" : "on"}">Off</button><button type="button" data-mqt="${key}" data-v="1" class="${on ? "on" : ""}">On</button></div>`;
  // 2026-11-07: an Add button with a small menu of the simple items; cards (or anything) go in by dragging them onto the band
  const ADD = [["image", "Image", KIND_IC.image], ["text", "Text", KIND_IC.text], ["icon", "Icon", KIND_IC.icon]];

  TU.panel = (el) => {
    if (playing && (!el || el !== playing)) stop();                    // Play is only while the ticker itself is picked: items stay still to edit
    const b = bandOf(el); if (!b || !T()) return "";
    const it = itemOf(el);
    if (it) {                                                        // an item: a small card on top of its own settings
      const all = itemsOf(b), i = all.indexOf(it);
      return `<section class="pg tk" data-mq-item><h4><span>Ticker item</span><span class="fm-meta">${i + 1} of ${all.length}</span></h4>
        <div class="tk-acts">
          <button type="button" class="tk-btn" data-mqi="prev" ${i <= 0 ? "disabled" : ""} title="Move earlier">${ICON('<path d="M15 6l-6 6 6 6"/>')}</button>
          <button type="button" class="tk-btn" data-mqi="next" ${i >= all.length - 1 ? "disabled" : ""} title="Move later">${ICON('<path d="M9 6l6 6-6 6"/>')}</button>
          <button type="button" class="tk-btn grow" data-mqi="dup">Duplicate</button>
          <button type="button" class="tk-btn" data-mqi="del" title="Remove this item">${ICON('<path d="M5 7h14M10 11v6M14 11v6M6.5 7l1 12h9l1-12M9.5 7V5h5v2"/>')}</button></div>
        ${row("Ticker", `<button type="button" class="cf fm-pick" data-mqi="band" title="Open the ticker's settings"><span>${esc(b.getAttribute("data-gs-name") || "Ticker")}</span>${ARROW}</button>`)}</section>`;
    }
    if (el !== b && el !== trackOf(b)) return "";
    const c = T().read(b), items = itemsOf(b), kinds = new Set(items.map(kindOf));
    const pics = kinds.has("image") || kinds.has("logo");
    const isPlaying = playing === b;
    return `<section class="pg tk" data-mq-band><h4><span>Ticker</span><span class="fm-meta">${items.length} item${items.length === 1 ? "" : "s"}</span></h4>
      <div class="fm-steps tk-items">${items.map((x, i) => `<div class="fm-step" data-mqgo="${i}" title="Click to edit this item on the page">
          <span class="fm-sn tk-ic">${KIND_IC[kindOf(x)]}</span><span class="tk-il">${esc(labelOf(x))}</span>
          <span class="fm-sacts">${i > 0 ? `<button type="button" class="fm-sx" data-mqup="${i}" title="Move earlier">${ICON('<path d="M6 15l6-6 6 6" stroke-width="1.8"/>')}</button>` : ""}<button type="button" class="fm-sx" data-mqdup="${i}" title="Duplicate">${ICON('<rect x="8.5" y="8.5" width="11" height="11" rx="2.5" stroke-width="1.6"/><path d="M15.5 8.5V6.5a2 2 0 00-2-2h-7a2 2 0 00-2 2v7a2 2 0 002 2h2" stroke-width="1.6"/>')}</button><button type="button" class="fm-sx" data-mqdel="${i}" title="Remove">${ICON('<path d="M7 7l10 10M17 7L7 17" stroke-width="1.8"/>')}</button></span></div>`).join("")}</div>
      <div class="tk-addw"><button type="button" class="tk-btn tk-add" data-mqadd aria-haspopup="menu" aria-expanded="false">${ICON('<path d="M12 5v14M5 12h14" stroke-width="1.8"/>')}Add item</button>
        <div class="tk-menu" role="menu" hidden>${ADD.map(([v, l, ic]) => `<button type="button" role="menuitem" data-mqnew="${v}">${ic}<span>${l}</span></button>`).join("")}</div></div>
      <p class="ptxt-note tk-dim">Cards or anything else: drag them onto the ticker.</p>
      ${row("Direction", `<div class="segs tk-dir">${[["left", "←", "Moves left"], ["right", "→", "Moves right"], ["up", "↑", "Moves up"], ["down", "↓", "Moves down"]].map(([v, l, t]) => `<button type="button" data-mqd="${v}" class="${c.dir === v ? "on" : ""}" title="${t}">${l}</button>`).join("")}</div>`)}
      ${row("Speed", num("speed", c.speed, 10, 400, ""))}
      ${row("Gap", num("gap", c.gap, 0, 200, "px"))}
      ${pics ? row(kinds.has("logo") && !kinds.has("image") ? "Logo size" : "Picture size", num("height", c.height, 12, 600, "px")) : ""}
      ${kinds.has("text") ? row("Between", `<label class="sf"><select data-mq="sep">${T().SEPS.map((v) => `<option value="${esc(v)}"${c.sep === v ? " selected" : ""}>${v ? v : "Nothing"}</option>`).join("")}</select>${CHEV}</label>`) : ""}
      ${row("Pause on hover", onoff("pause", c.pause), "tk-wl")}
      ${row("Fade edges", onoff("fade", c.fade), "tk-wl")}
      ${c.fade ? row("Fade size", num("fadeSize", c.fadeSize, 2, 45, "%")) + row("Fade strength", num("fadeStrength", c.fadeStrength == null ? 100 : c.fadeStrength, 10, 100, "%")) + `<p class="ptxt-note tk-dim" data-mqfadenote>The edges fade into whatever is behind the ticker, so they always match its background.</p>` : ""}
      ${kinds.has("logo") ? row("Grey logos", onoff("mono", c.mono), "tk-wl") : ""}
      <button type="button" class="tk-btn tk-play${isPlaying ? " on" : ""}" data-mqplay>${isPlaying ? ICON('<rect x="7" y="7" width="10" height="10" rx="2"/>') + "Stop" : ICON('<path d="M8 5.5v13l10.5-6.5z"/>') + "Play here"}</button>
      <p class="ptxt-note tk-dim">It moves on your live site and in Preview. Click any item on the page to change it.</p>
    </section>`;
  };

  // a new item in the band's own style: a copy of the nearest item of that kind when there is one, else the maker's
  function newItem(b, kind) {
    const items = itemsOf(b), d = b.ownerDocument;
    if (kind === "copy") { const last = items[items.length - 1]; const c = last.cloneNode(true); I().reId(c); return c; }
    const like = items.filter((x) => (kindOf(x) === kind || (kind === "image" && kindOf(x) === "logo")) && x.tagName !== "PICTURE").pop();
    let x;
    if (like) {
      x = like.cloneNode(true); I().reId(x);
      if (kind === "text") { const leaf = [...x.querySelectorAll("*")].filter((n) => !n.children.length && n.textContent.trim()).pop() || x; leaf.textContent = "New words"; }
      if (kind === "card") { const ps = [...x.querySelectorAll("p, h3, h4, span")].filter((n) => !n.children.length); if (ps[0]) ps[0].textContent = "“A few words about you.”"; if (ps[1]) ps[1].textContent = "Name · Role"; }
      if (kind === "image" || kind === "logo") { const lg = kindOf(like) === "logo"; x.setAttribute("src", T().placeholder(lg ? "logo" : "image", items.length + 1)); x.setAttribute("alt", lg ? "Logo " + (items.length + 1) : ""); x.removeAttribute("srcset"); }
    } else {
      const t = d.createElement("template"); t.innerHTML = T().item(T().clean({ items: [{ type: kind, text: "New words", title: "“A few words about you.”", n: items.length + 1 }] }).items[0]); x = t.content.firstElementChild;
      x.setAttribute("data-gs-id", nid()); x.classList.add("gse-" + x.getAttribute("data-gs-id"));
    }
    return x;
  }

  TU.wire = (box, el) => {
    const b = bandOf(el); if (!b || !T()) return;
    edCss(b.ownerDocument); TU.watch(b.ownerDocument);
    const dirty = () => E().markDirty();
    const step = () => { E().markStep && E().markStep(); };
    const ic = box.querySelector("[data-mq-item]");
    if (ic) {
      const it = itemOf(el);
      ic.querySelectorAll("[data-mqi]").forEach((x) => x.onclick = () => {
        const a = x.dataset.mqi; if (a === "band") return E().select(b);
        step();
        if (a === "prev" && it.previousElementSibling) it.previousElementSibling.before(it);
        if (a === "next" && it.nextElementSibling) it.nextElementSibling.after(it);
        if (a === "dup") { const c = it.cloneNode(true); I().reId(c); it.after(c); dirty(); E().select(c); return say("Item duplicated"); }
        if (a === "del") { if (itemsOf(b).length <= 1) return say("A ticker needs at least one item."); it.remove(); dirty(); E().select(b); return say("Item removed"); }
        dirty(); I().show(el);
      });
      return;
    }
    if (!box.querySelector("[data-mq-band]")) return;
    ensureHead(b.ownerDocument);
    const c = T().read(b);
    const save = (soon) => { T().apply(b, c); dirty(); if (playing === b) play(b); };
    // the items
    box.querySelectorAll("[data-mqgo]").forEach((r) => r.onclick = (e) => { if (e.target.closest("button")) return; const x = itemsOf(b)[+r.dataset.mqgo]; if (!x) return; stop(); try { x.scrollIntoView({ block: "nearest", inline: "center" }); } catch (er) {} E().select(x); });
    box.querySelectorAll("[data-mqup]").forEach((x) => x.onclick = () => { const all = itemsOf(b), i = +x.dataset.mqup; if (!all[i] || !all[i - 1]) return; step(); all[i - 1].before(all[i]); dirty(); I().show(el); });
    box.querySelectorAll("[data-mqdel]").forEach((x) => x.onclick = () => { const all = itemsOf(b), i = +x.dataset.mqdel; if (all.length <= 1) return say("A ticker needs at least one item."); step(); all[i].remove(); dirty(); I().show(el); });
    box.querySelectorAll("[data-mqdup]").forEach((x) => x.onclick = () => { const all = itemsOf(b), it0 = all[+x.dataset.mqdup]; if (!it0) return; step(); const c = it0.cloneNode(true); I().reId(c); it0.after(c); dirty(); I().show(el); say("Item duplicated"); });
    const addB = box.querySelector("[data-mqadd]"), menu = box.querySelector(".tk-menu");
    const closeMenu = () => { if (menu) menu.hidden = true; if (addB) addB.setAttribute("aria-expanded", "false"); document.removeEventListener("pointerdown", outside, true); };
    const outside = (e) => { if (!e.target.closest || !e.target.closest(".tk-addw")) closeMenu(); };
    if (menu) menu.onkeydown = (e) => { if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); closeMenu(); addB.focus(); } };
    const fd = () => E().getDoc && E().getDoc();
    const closeAll = () => { closeMenu(); const d = fd(); if (d) d.removeEventListener("pointerdown", closeAll, true); };
    if (addB) addB.onclick = () => { const open = menu.hidden; closeMenu(); if (open) { menu.hidden = false; addB.setAttribute("aria-expanded", "true"); document.addEventListener("pointerdown", outside, true); const d = fd(); if (d) d.addEventListener("pointerdown", closeAll, true); } };   // a click on the page closes it too
    box.querySelectorAll("[data-mqnew]").forEach((m) => m.onclick = () => {
      const k = m.dataset.mqnew; closeMenu(); stop(); step();
      const x = newItem(b, k); trackOf(b).appendChild(x); dirty();
      try { if (b.scrollHeight > b.clientHeight + 2) b.scrollTop = b.scrollHeight; else b.scrollLeft = b.scrollWidth; } catch (er) {}
      E().select(x);
      say(k === "image" ? "Added. Use Replace image on the right to choose your picture." : k === "icon" ? "Added. Use Change icon on the right to pick another." : "Added. Double-click it to type.");
    });
    // settings
    box.querySelectorAll("[data-mqd]").forEach((x) => x.onclick = () => { step(); c.dir = x.dataset.mqd; save(); I().show(el); });
    // Picture size / Logo size is for every picture in the band (tester 2026-11-24: "the images keep their old size"): a size
    // a picture got on its own (its Width / Height in the panel, on any device) is let go, in the same undo step
    const freePics = () => { const ed = I() && I().edits; let n0 = 0;
      itemsOf(b).forEach((x) => { const k = kindOf(x); if (k !== "image" && k !== "logo") return;
        [x, ...x.querySelectorAll("img")].forEach((im) => {
          ["height", "width", "min-height", "max-height"].forEach((p) => { if (im.style && im.style.getPropertyValue(p)) { im.style.removeProperty(p); n0++; } });
          if (im.getAttribute("style") === "") im.removeAttribute("style");
          const e = ed && ed[im.getAttribute("data-gs-id")]; if (!e) return;
          ["desktop", "tablet", "phone"].forEach((dv) => { const o = e[dv] || {}, kill = {};
            ["height", "width", "min-height", "max-height", "aspect-ratio"].forEach((p) => { if (o[p] != null) kill[p] = ""; });
            if (Object.keys(kill).length) { I().setFor(im, kill, dv === "desktop" ? true : dv); n0++; } });
        }); });
      return n0; };
    box.querySelectorAll("[data-mqr]").forEach((r) => {
      const key = r.dataset.mqr, n = box.querySelector(`input[data-mq="${key}"]`); let stepped = false;
      r.oninput = () => { if (!stepped) { step(); stepped = true; } if (n) n.value = r.value; c[key] = +r.value; if (key === "height") freePics(); save(true); };
      if (n) {
        const set = () => { const v = parseFloat(n.value); if (!isFinite(v)) { n.value = c[key]; return; } const k = Math.max(+n.dataset.min, Math.min(+n.dataset.max, Math.round(v))); n.value = k; r.value = k; step(); c[key] = k; if (key === "height") freePics(); save(); };
        n.onchange = set;
        n.onkeydown = (e) => { if (e.key === "Enter") { e.preventDefault(); set(); n.blur(); }
          if (e.key === "ArrowUp" || e.key === "ArrowDown") { e.preventDefault(); n.value = (parseFloat(n.value) || c[key]) + (e.key === "ArrowUp" ? 1 : -1) * (e.shiftKey ? 10 : 1); set(); } };
      }
    });
    const sp = box.querySelector('[data-mq="sep"]'); if (sp) sp.onchange = () => { step(); c.sep = sp.value; save(); };
    box.querySelectorAll("[data-mqt]").forEach((x) => x.onclick = () => { step(); c[x.dataset.mqt] = x.dataset.v === "1"; save(); if (x.dataset.mqt === "fade") return I().show(el); box.querySelectorAll(`[data-mqt="${x.dataset.mqt}"]`).forEach((y) => y.classList.toggle("on", y === x)); });
    const pl = box.querySelector("[data-mqplay]"); if (pl) pl.onclick = () => { if (playing === b) stop(); else play(b); I().show(el); };
  };
})();
