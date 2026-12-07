// The slider in the visual builder (2026-11-08: the next ready block after the ticker). The slider is drawn by
// gsslider.js (the same file the AI uses); its slides are ordinary page parts, edited by clicking them like anything else.
// This file adds: SliderUI.build() for the Blocks panel, the "Slider" card when the slider is picked (its slides as a list
// to click, add, move, duplicate and remove; arrows to see the next slides here; slides in view per screen, gap, peek,
// arrows, dots, loop, autoplay, picture shape, slide height) and a small "Slide" card when one of its slides is picked.
// In the builder the row stays still (no page scripts run here); it slides on the live site and in Preview.
(function () {
  const esc = (s) => String(s ?? "").replace(/[&<>"'`]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;", "`": "&#96;" })[c]);
  const E = () => window.Editor, I = () => window.Inspector, S = () => window.GSSlider;
  const SU = window.SliderUI = {};
  const say = (m) => { if (window.toast) toast(m); };
  const nid = () => Math.random().toString(36).slice(2, 8);
  const ICON = (p, w) => `<svg viewBox="0 0 24 24" width="${w || 14}" height="${w || 14}" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${p}</svg>`;
  const CHEV = ICON('<path d="M18 9C18 9 13.58 15 12 15C10.42 15 6 9 6 9" stroke-width="1.5"/>');
  const ARROW = ICON('<path d="M9 6l6 6-6 6" stroke-width="1.6"/>');
  const KIND_IC = { image: ICON('<rect x="3.5" y="5" width="17" height="14" rx="3"/><circle cx="9" cy="10" r="1.6"/><path d="M5 17l4.5-4 3 2.5 3-2.5L20 17"/>'),
    card: ICON('<rect x="3.5" y="5" width="17" height="14" rx="3"/><path d="M7 10h10M7 13.5h6"/>'), review: ICON('<path d="M5 6.5h14v9H10l-4 3v-3H5z"/>'),
    hero: ICON('<rect x="3" y="4.5" width="18" height="15" rx="3"/><path d="M7 14h7M7 16.5h4"/>'), other: ICON('<rect x="4" y="4" width="16" height="16" rx="4"/>') };

  // ---------- a new slider (the Blocks panel) ----------
  function ensureHead(d) {
    d = d || (E().getDoc && E().getDoc()); if (!d || !S()) return false;
    let st = d.getElementById(S().STYLE_ID);
    if (!st) { st = d.createElement("style"); st.id = S().STYLE_ID; const cs = d.head && d.head.querySelector("meta[charset]"); if (cs) cs.after(st); else (d.head || d.documentElement).prepend(st); }   // early: the site's CSS wins
    if (st.textContent.trim() !== S().css.trim()) st.textContent = "\n" + S().css + "\n";
    let js = d.getElementById(S().SCRIPT_ID), ch = false;
    if (!js) { js = d.createElement("script"); js.id = S().SCRIPT_ID; d.head.appendChild(js); ch = true; }              // runs on the live site, never in the builder
    if (js.textContent !== S().RUNTIME) { js.textContent = S().RUNTIME; ch = true; }
    return ch;
  }
  SU.build = (d, preset) => {
    const cfg = Object.assign({}, S().PRESETS[preset] || {});
    const t = d.createElement("template"); t.innerHTML = S().html(cfg);
    const el = t.content.firstElementChild; el.setAttribute("data-gs-user", "");
    ensureHead(d); edCss(d);
    return el;
  };
  // in the builder: dots are drawn by the live script, so a quiet stand-in shows where they go
  function edCss(d) {
    d = d || E().getDoc(); if (!d || d.getElementById("gs-ed-sl")) return;
    const s = d.createElement("style"); s.id = "gs-ed-sl";
    s.textContent = "[data-gs-slider][data-dots] .gs-sl-dots:empty::before{content:\"\";display:block;width:48px;height:8px;opacity:.3;background:radial-gradient(circle,currentColor 3.5px,transparent 4px) 0 0/16px 8px repeat-x}"
      + "[data-gs-slider] .gs-sl-track{scroll-behavior:smooth}";
    (d.head || d.documentElement).appendChild(s);
  }
  SU.attach = (d) => {
    if (!d) return false; let ch = false;
    d.querySelectorAll("[data-gs-sl-dot]").forEach((x) => { x.remove(); ch = true; });                 // a page saved with the live dots in it
    d.querySelectorAll("[data-gs-slider]").forEach((b) => { if (!trackOf(b)) { const t = d.createElement("div"); t.className = "gs-sl-track"; [...b.children].filter((c) => !c.matches(".gs-sl-nav")).forEach((c) => t.appendChild(c)); b.prepend(t); ch = true; } });
    if (d.querySelector("[data-gs-slider]")) { edCss(d); ch = ensureHead(d) || ch; }
    return ch;
  };

  // ---------- what is picked ----------
  const boxOf = (el) => el && el.closest && el.closest("[data-gs-slider]");
  const trackOf = (b) => b && b.querySelector(":scope > .gs-sl-track");
  const slidesOf = (b) => { const t = trackOf(b); return t ? [...t.children] : []; };
  const slideOf = (el) => { const b = boxOf(el), t = trackOf(b); if (!t || el === b || el === t || !t.contains(el)) return null; let x = el; while (x && x.parentElement !== t) x = x.parentElement; return x; };
  const kindOf = (x) => x.matches(".gs-sl-hero") ? "hero" : x.matches(".gs-sl-review, figure") ? "review" : x.matches(".gs-sl-card") ? "card" : x.tagName === "IMG" || x.tagName === "PICTURE" ? "image" : "other";
  const labelOf = (x, i) => { const k = kindOf(x);
    if (k === "image") return (x.getAttribute("alt") || "").trim() || "Picture " + (i + 1);
    const first = [...x.querySelectorAll("h1, h2, h3, h4, blockquote, p, span, b, strong")].find((n) => n.textContent.trim());
    return ((first || x).textContent || "").replace(/\s+/g, " ").trim().slice(0, 40) || "Slide " + (i + 1); };
  // the row in the builder: show slide i at the start (the row scrolls; the live script does this with its arrows)
  const show = (b, i) => { const all = slidesOf(b), t = trackOf(b); if (!all[i] || !t) return; const v = b.hasAttribute("data-vertical");
    t.scrollTo(v ? { top: all[i].offsetTop - all[0].offsetTop, behavior: "smooth" } : { left: all[i].offsetLeft - all[0].offsetLeft, behavior: "smooth" }); };
  const firstShown = (b) => { const all = slidesOf(b), t = trackOf(b); if (!t || !all.length) return 0; let best = 0, bd = 1e9; all.forEach((x, i) => { const d = Math.abs(x.offsetLeft - all[0].offsetLeft - t.scrollLeft); if (d < bd) { bd = d; best = i; } }); return best; };

  const row = (label, ctl, cls) => `<div class="pr${cls ? " " + cls : ""}"><span class="pl"><span>${label}</span></span><div class="pc">${ctl}</div></div>`;
  const num = (key, val, min, max, unit) => `<label class="nf tk-n"><input data-sl="${key}" inputmode="numeric" autocomplete="off" value="${esc(val)}" data-min="${min}" data-max="${max}" aria-label="${key}">${unit ? `<i>${unit}</i>` : ""}</label>`
    + `<input class="rng" type="range" data-slr="${key}" min="${min}" max="${max}" step="1" value="${esc(val)}" aria-label="${key}">`;
  const onoff = (key, on) => `<div class="segs"><button type="button" data-slt="${key}" data-v="0" class="${on ? "" : "on"}">Off</button><button type="button" data-slt="${key}" data-v="1" class="${on ? "on" : ""}">On</button></div>`;
  const per = (key, val, max, label) => `<label class="sl-per" title="Slides in view on ${label.toLowerCase()}"><span>${label}</span><span class="sf"><select data-sl="${key}">${Array.from({ length: max }, (_, k) => k + 1).map((n) => `<option${n === val ? " selected" : ""}>${n}</option>`).join("")}</select>${CHEV}</span></label>`;
  // the upgrades (feedback 2026-11-10): choices as buttons, a list, a colour
  const segs = (key, opts, val) => `<div class="segs">${opts.map(([v, l]) => `<button type="button" data-sls="${key}" data-v="${v}" class="${String(val) === String(v) ? "on" : ""}">${l}</button>`).join("")}</div>`;
  const sel = (key, opts, val) => `<label class="sf"><select data-sl="${key}" aria-label="${key}">${opts.map(([v, l]) => `<option value="${v}"${String(val) === String(v) ? " selected" : ""}>${l}</option>`).join("")}</select>${CHEV}</label>`;
  const col = (key, val, label) => `<span class="sl-col"><label title="${label}"><input type="color" data-slc="${key}" value="${/^#[0-9a-f]{6}$/i.test(val) ? val : "#ffffff"}" aria-label="${label}"><i>${val ? label : label + ": auto"}</i></label>${val ? `<button type="button" class="sl-colx" data-slcx="${key}" title="Back to auto">×</button>` : ""}</span>`;
  const sub = (t) => `<p class="sl-h">${t}</p>`;
  const FX_NAMES = [["slide", "Slide"], ["crossfade", "Cross fade"], ["fadeoutin", "Fade out, then in"], ["fadeinout", "Fade in, then out"], ["fadeover", "Fade over"], ["slideover", "Slide over"]];
  const NAV_NAMES = [["below", "Below, centred"], ["left", "Below, left"], ["right", "Below, right"], ["split", "Below, spread out"], ["top", "Above, right"], ["sides", "On the slides"]];
  const EASE_NAMES = [["smooth", "Smooth"], ["snappy", "Snappy"], ["linear", "Even"], ["bouncy", "Bouncy"]];
  const ADD = [["like", "Like the last one", ICON('<rect x="8.5" y="8.5" width="11" height="11" rx="2.5"/><path d="M15.5 8.5V6.5a2 2 0 00-2-2h-7a2 2 0 00-2 2v7a2 2 0 002 2h2"/>')],
    ["image", "Picture", KIND_IC.image], ["card", "Card", KIND_IC.card], ["review", "Review", KIND_IC.review], ["hero", "Big slide", KIND_IC.hero]];
  const RATIO_NAMES = { "4/3": "Landscape 4:3", "3/2": "Landscape 3:2", "16/9": "Wide 16:9", "1/1": "Square", "3/4": "Portrait 3:4" };

  SU.panel = (el) => {
    const b = boxOf(el); if (!b || !S()) return "";
    const it = slideOf(el);
    if (it) {                                                        // a slide: a small card on top of its own settings
      const all = slidesOf(b), i = all.indexOf(it);
      return `<section class="pg tk" data-sl-item><h4><span>Slide</span><span class="fm-meta">${i + 1} of ${all.length}</span></h4>
        <div class="tk-acts">
          <button type="button" class="tk-btn" data-sli="prev" ${i <= 0 ? "disabled" : ""} title="Move earlier">${ICON('<path d="M15 6l-6 6 6 6"/>')}</button>
          <button type="button" class="tk-btn" data-sli="next" ${i >= all.length - 1 ? "disabled" : ""} title="Move later">${ICON('<path d="M9 6l6 6-6 6"/>')}</button>
          <button type="button" class="tk-btn grow" data-sli="dup">Duplicate</button>
          <button type="button" class="tk-btn" data-sli="del" title="Remove this slide">${ICON('<path d="M5 7h14M10 11v6M14 11v6M6.5 7l1 12h9l1-12M9.5 7V5h5v2"/>')}</button></div>
        ${row("Slider", `<button type="button" class="cf fm-pick" data-sli="box" title="Open the slider's settings"><span>${esc(b.getAttribute("data-gs-name") || "Slider")}</span>${ARROW}</button>`)}</section>`;
    }
    if (el !== b && el !== trackOf(b)) return "";
    const c = S().read(b), all = slidesOf(b), kinds = new Set(all.map(kindOf)), glide = c.motion === "glide", hasIcon = !!b.querySelector(":scope > .gs-sl-nav .gs-sl-aic");
    return `<section class="pg tk" data-sl-box><h4><span>Slider</span><span class="fm-meta">${all.length} slide${all.length === 1 ? "" : "s"}</span></h4>
      <div class="fm-steps tk-items">${all.map((x, i) => `<div class="fm-step" data-slgo="${i}" title="Click to edit this slide on the page">
          <span class="fm-sn tk-ic">${KIND_IC[kindOf(x)]}</span><span class="tk-il">${esc(labelOf(x, i))}</span>
          <span class="fm-sacts">${i > 0 ? `<button type="button" class="fm-sx" data-slup="${i}" title="Move earlier">${ICON('<path d="M6 15l6-6 6 6" stroke-width="1.8"/>')}</button>` : ""}<button type="button" class="fm-sx" data-sldup="${i}" title="Duplicate">${ICON('<rect x="8.5" y="8.5" width="11" height="11" rx="2.5" stroke-width="1.6"/><path d="M15.5 8.5V6.5a2 2 0 00-2-2h-7a2 2 0 00-2 2v7a2 2 0 002 2h2" stroke-width="1.6"/>')}</button><button type="button" class="fm-sx" data-sldel="${i}" title="Remove">${ICON('<path d="M7 7l10 10M17 7L7 17" stroke-width="1.8"/>')}</button></span></div>`).join("")}</div>
      <div class="sl-addrow"><div class="tk-addw"><button type="button" class="tk-btn tk-add" data-sladd aria-haspopup="menu" aria-expanded="false">${ICON('<path d="M12 5v14M5 12h14" stroke-width="1.8"/>')}Add slide</button>
        <div class="tk-menu" role="menu" hidden>${ADD.map(([v, l, ic]) => `<button type="button" role="menuitem" data-slnew="${v}">${ic}<span>${l}</span></button>`).join("")}</div></div>
        <div class="sl-peekb"><button type="button" class="tk-btn" data-slsee="-1" title="See earlier slides here">${ICON('<path d="M15 6l-6 6 6 6"/>')}</button><button type="button" class="tk-btn" data-slsee="1" title="See later slides here">${ICON('<path d="M9 6l6 6-6 6"/>')}</button></div></div>
      <p class="ptxt-note tk-dim">Anything can be a slide: drag it onto the slider.</p>
      <div class="sl-inview"><span class="sl-ivh">Slides in view</span><div class="sl-pers">${per("per", c.per, 6, "Desktop")}${per("perTablet", c.perTablet, 4, "Tablet")}${per("perPhone", c.perPhone, 3, "Phone")}</div></div>
      ${row("Gap", num("gap", c.gap, 0, 80, "px"))}
      ${row("Peek next", onoff("peek", c.peek), "tk-wl")}
      ${sub("Motion")}
      ${row("Direction", segs("vertical", [["0", "Horizontal"], ["1", "Vertical"]], c.vertical ? "1" : "0"))}
      ${c.vertical ? row("Height", num("vh", c.vh, 160, 1400, "px")) : ""}
      ${row("Moves", segs("motion", [["step", "Slide by slide"], ["glide", "Nonstop"]], c.motion))}
      ${glide ? row("Glides", segs("dir", c.vertical ? [["left", "Up"], ["right", "Down"]] : [["left", "Left"], ["right", "Right"]], c.dir)) + row("Speed", num("glide", c.glide, 5, 400, "px/s"))
        : row("Transition", sel("fx", FX_NAMES, c.fx)) + row("Duration", num("dur", c.dur || "", 0, 3000, "ms").replace('value=""', 'value="" placeholder="Auto"'))
          + (c.dur || c.fx !== "slide" ? row("Easing", sel("ease", EASE_NAMES, c.ease)) : "")
          + row("Loop", segs("loopMode", [["off", "Off"], ["rewind", "Back to start"], ["smooth", "Endless"]], !c.loop ? "off" : c.loopKind))
          + row("Autoplay", onoff("autoOn", c.auto > 0), "tk-wl") + (c.auto > 0 ? row("Every", num("auto", c.auto, 2, 20, "s")) : "")}
      ${row("Draggable", onoff("drag", c.drag), "tk-wl")}
      ${glide || c.auto > 0 ? row("Pause on hover", onoff("hoverPause", c.hoverPause), "tk-wl") + row("Pause off-screen", onoff("offPause", c.offPause), "tk-wl") : ""}
      ${!glide && c.fx === "slide" ? sub("Effects") + row("Align", segs("align", [["start", "Start"], ["center", "Centre"]], c.align))
        + row("Others' opacity", num("fxO", c.fxO, 0, 100, "%")) + row("Others' size", num("fxS", c.fxS, 50, 100, "%"))
        + row("Rotate", num("fxR", c.fxR, -45, 45, "°")) + row("3D tilt", num("fxT", c.fxT, -60, 60, "°"))
        + row("Current slide", segs("cur", [["none", "Plain"], ["lift", "Lift"], ["outline", "Outline"]], c.cur)) : ""}
      ${sub("Edges")}
      ${row("Overflow", segs("overflow", [["hide", "Hide"], ["show", "Show"]], c.overflow))}
      ${row("Fade edges", num("fade", c.fade, 0, 240, "px"))}
      ${glide ? "" : sub("Arrows") + row("Arrows", onoff("arrows", c.arrows), "tk-wl")
        + (c.arrows ? row("Size", num("asz", c.asz, 24, 80, "px")) + row("Colours", col("abg", c.abg, "Fill") + col("afg", c.afg, "Icon"))
          + row("Icon", `<div class="segs"><button type="button" data-slicon>${hasIcon ? "Replace" : "Upload"}</button>${hasIcon ? `<button type="button" data-slicx>Default</button>` : ""}</div>`) : "")
        + (c.arrows || c.dots ? row("Place", sel("nav", NAV_NAMES, c.nav)) : "")
        + sub("Dots") + row("Dots", onoff("dots", c.dots), "tk-wl")
        + (c.dots ? row("Size", num("dsz", c.dsz, 4, 16, "px")) + row("Colour", col("dc", c.dc, "Dots")) + row("Dots sit", segs("dotPos", [["nav", "With arrows"], ["over", "On slides"]], c.dotPos)) : "")}
      ${kinds.has("image") || kinds.has("card") || kinds.has("hero") ? sub("Slides") : ""}
      ${kinds.has("image") || kinds.has("card") ? row("Picture shape", `<label class="sf"><select data-sl="ratio">${S().RATIOS.map((v) => `<option value="${v}"${c.ratio === v ? " selected" : ""}>${RATIO_NAMES[v] || v}</option>`).join("")}</select>${CHEV}</label>`) : ""}
      ${kinds.has("hero") ? row("Slide height", num("height", c.height, 240, 900, "px")) : ""}
      <p class="ptxt-note tk-dim">It slides on your live site and in Preview${glide || c.fx !== "slide" ? " (here it stays a still row, so every slide is easy to edit)" : ""}. Click any slide on the page to change it.</p>
    </section>`;
  };

  // a new slide in the slider's own style: a copy of the nearest slide of that kind when there is one, else the maker's
  function newSlide(b, kind) {
    const all = slidesOf(b), d = b.ownerDocument;
    const like = kind === "like" ? all[all.length - 1] : all.filter((x) => kindOf(x) === kind).pop();
    let x;
    if (like) {
      x = like.cloneNode(true); I().reId(x);
      if (kind !== "like") {
        const k = kindOf(like), imgs = k === "image" ? [x] : [...x.querySelectorAll("img")];
        imgs.forEach((im) => { im.setAttribute("src", S().placeholder(k === "hero")); im.setAttribute("alt", ""); im.removeAttribute("srcset"); });
        const ts = [...x.querySelectorAll("h1, h2, h3, h4, blockquote, p, figcaption")].filter((n) => !n.children.length);
        const words = { card: ["New card", "A short line about it."], review: ["“A few kind words from a happy customer.”", "Name · Role"], hero: ["A new headline", "One short line under it."] }[k] || [];
        ts.forEach((n, j) => { if (words[j]) n.textContent = words[j]; });
      }
    } else {
      const t = d.createElement("template"); t.innerHTML = S().slide(S().clean({ slides: [{ type: kind === "like" ? "card" : kind, button: kind === "hero" ? "Get started" : "", href: "#" }] }).slides[0]); x = t.content.firstElementChild;
      x.setAttribute("data-gs-id", nid()); x.classList.add("gse-" + x.getAttribute("data-gs-id"));
    }
    return x;
  }

  SU.wire = (box, el) => {
    const b = boxOf(el); if (!b || !S()) return;
    edCss(b.ownerDocument);
    const dirty = () => E().markDirty();
    const step = () => { E().markStep && E().markStep(); };
    const ic = box.querySelector("[data-sl-item]");
    if (ic) {
      const it = slideOf(el);
      ic.querySelectorAll("[data-sli]").forEach((x) => x.onclick = () => {
        const a = x.dataset.sli; if (a === "box") return E().select(b);
        step();
        if (a === "prev" && it.previousElementSibling) it.previousElementSibling.before(it);
        if (a === "next" && it.nextElementSibling) it.nextElementSibling.after(it);
        if (a === "dup") { const c = it.cloneNode(true); I().reId(c); it.after(c); dirty(); E().select(c); show(b, slidesOf(b).indexOf(c)); return say("Slide duplicated"); }
        if (a === "del") { if (slidesOf(b).length <= 1) return say("A slider needs at least one slide."); it.remove(); dirty(); E().select(b); return say("Slide removed"); }
        dirty(); I().show(el);
      });
      return;
    }
    if (!box.querySelector("[data-sl-box]")) return;
    ensureHead(b.ownerDocument);
    const c = S().read(b);
    const save = () => { S().apply(b, c); dirty(); };
    // the slides
    box.querySelectorAll("[data-slgo]").forEach((r) => r.onclick = (e) => { if (e.target.closest("button")) return; const i = +r.dataset.slgo, x = slidesOf(b)[i]; if (!x) return; show(b, i); E().select(x); });
    box.querySelectorAll("[data-slup]").forEach((x) => x.onclick = () => { const all = slidesOf(b), i = +x.dataset.slup; if (!all[i] || !all[i - 1]) return; step(); all[i - 1].before(all[i]); dirty(); I().show(el); });
    box.querySelectorAll("[data-sldel]").forEach((x) => x.onclick = () => { const all = slidesOf(b), i = +x.dataset.sldel; if (all.length <= 1) return say("A slider needs at least one slide."); step(); all[i].remove(); dirty(); I().show(el); });
    box.querySelectorAll("[data-sldup]").forEach((x) => x.onclick = () => { const all = slidesOf(b), s0 = all[+x.dataset.sldup]; if (!s0) return; step(); const c2 = s0.cloneNode(true); I().reId(c2); s0.after(c2); dirty(); I().show(el); say("Slide duplicated"); });
    box.querySelectorAll("[data-slsee]").forEach((x) => x.onclick = () => show(b, Math.max(0, Math.min(slidesOf(b).length - 1, firstShown(b) + +x.dataset.slsee))));
    const addB = box.querySelector("[data-sladd]"), menu = box.querySelector(".tk-menu");
    const closeMenu = () => { if (menu) menu.hidden = true; if (addB) addB.setAttribute("aria-expanded", "false"); document.removeEventListener("pointerdown", outside, true); };
    const outside = (e) => { if (!e.target.closest || !e.target.closest(".tk-addw")) closeMenu(); };
    if (menu) menu.onkeydown = (e) => { if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); closeMenu(); addB.focus(); } };
    const fd = () => E().getDoc && E().getDoc();
    const closeAll = () => { closeMenu(); const d = fd(); if (d) d.removeEventListener("pointerdown", closeAll, true); };
    if (addB) addB.onclick = () => { const open = menu.hidden; closeMenu(); if (open) { menu.hidden = false; addB.setAttribute("aria-expanded", "true"); document.addEventListener("pointerdown", outside, true); const d = fd(); if (d) d.addEventListener("pointerdown", closeAll, true); } };
    box.querySelectorAll("[data-slnew]").forEach((m) => m.onclick = () => {
      const k = m.dataset.slnew; closeMenu(); step();
      const x = newSlide(b, k); trackOf(b).appendChild(x); dirty();
      show(b, slidesOf(b).length - 1); E().select(x);
      say(kindOf(x) === "image" ? "Slide added. Use Replace image on the right to choose your picture." : "Slide added. Double-click its words to type.");
    });
    // settings
    box.querySelectorAll("select[data-sl]").forEach((s) => s.onchange = () => { step(); const k = s.dataset.sl; c[k] = /^-?\d+$/.test(s.value) ? +s.value : s.value; save(); if (k === "fx" || k === "nav") I().show(el); });
    box.querySelectorAll("[data-sls]").forEach((x) => x.onclick = () => {
      const k = x.dataset.sls, v = x.dataset.v; step();
      if (k === "loopMode") { c.loop = v !== "off"; if (v !== "off") c.loopKind = v; } else if (k === "vertical") c.vertical = v === "1"; else c[k] = v;
      save(); I().show(el);
    });
    box.querySelectorAll("[data-slc]").forEach((x) => { let st0 = false;
      x.oninput = () => { if (!st0) { step(); st0 = true; } c[x.dataset.slc] = x.value; save(); };
      x.onchange = () => I().show(el); });
    box.querySelectorAll("[data-slcx]").forEach((x) => x.onclick = () => { step(); c[x.dataset.slcx] = ""; save(); I().show(el); });
    // the arrows' own picture: one upload, used for both (the previous arrow shows it turned round)
    const icB = box.querySelector("[data-slicon]"), icX = box.querySelector("[data-slicx]");
    if (icB) icB.onclick = async () => {
      const p = await E().uploadAsset(); if (!p) return; step();
      const src = "../".repeat((E().page || "").split("/").length - 1) + p;
      b.querySelectorAll(":scope > .gs-sl-nav :is(.gs-sl-prev, .gs-sl-next)").forEach((btn) => {
        btn.querySelectorAll(".gs-sl-aic").forEach((x) => x.remove());
        const im = b.ownerDocument.createElement("img"); im.className = "gs-sl-aic"; im.src = src; im.alt = ""; btn.appendChild(im); });
      dirty(); I().show(el); say("Arrow icon added");
    };
    if (icX) icX.onclick = () => { step(); b.querySelectorAll(".gs-sl-aic").forEach((x) => x.remove()); dirty(); I().show(el); };
    box.querySelectorAll("[data-slnav]").forEach((x) => x.onclick = () => { step(); c.nav = x.dataset.slnav; save(); box.querySelectorAll("[data-slnav]").forEach((y) => y.classList.toggle("on", y === x)); });
    box.querySelectorAll("[data-slr]").forEach((r) => {
      const key = r.dataset.slr, n = box.querySelector(`input[data-sl="${key}"]`); let stepped = false;
      r.oninput = () => { if (!stepped) { step(); stepped = true; } if (n) n.value = r.value; c[key] = +r.value; save(); };
      if (n) {
        const set = () => { const v = parseFloat(n.value); if (!isFinite(v)) { n.value = c[key]; return; } const k = Math.max(+n.dataset.min, Math.min(+n.dataset.max, Math.round(v))); n.value = k; r.value = k; step(); c[key] = k; save(); };
        n.onchange = () => { const was = c[key]; set(); if (key === "dur" && !was !== !c[key]) I().show(el); };
        n.onkeydown = (e) => { if (e.key === "Enter") { e.preventDefault(); set(); n.blur(); }
          if (e.key === "ArrowUp" || e.key === "ArrowDown") { e.preventDefault(); n.value = (parseFloat(n.value) || c[key]) + (e.key === "ArrowUp" ? 1 : -1) * (e.shiftKey ? 10 : 1); set(); } };
      }
    });
    box.querySelectorAll("[data-slt]").forEach((x) => x.onclick = () => {
      const k = x.dataset.slt, on = x.dataset.v === "1"; step();
      if (k === "autoOn") c.auto = on ? (c.auto || 5) : 0; else c[k] = on;
      save();
      if (k === "autoOn" || k === "arrows" || k === "dots") return I().show(el);       // rows that come and go
      box.querySelectorAll(`[data-slt="${k}"]`).forEach((y) => y.classList.toggle("on", y === x));
    });
  };
})();
