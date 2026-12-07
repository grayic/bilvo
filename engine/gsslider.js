// Bilvo slider / carousel (2026-11-08: "start building the other blocks" — Slider first, plan in
// an internal plan). A row of REAL page items (pictures, cards, reviews, big hero
// slides — anything) that pages sideways with arrows, dots, swipe, keys and optional autoplay.
// ONE file makes it: the builder's Blocks panel loads it in the browser, the AI runs it with node, so both make the same thing.
//
// The saved page holds the slides, plain and editable. The row is a native scroll-snap strip, so with no script at all it
// still swipes on phones and scrolls with a trackpad. On the live site a small script (RUNTIME, in <head> once) wires the
// arrows and dots, autoplay and keys. In the builder it stays still; the panel's arrows move it to reach every slide.
//
// AI:  node /opt/gsws/gsslider.js slider '<json>'     → prints the slider's HTML (paste it where it goes)
//      node /opt/gsws/gsslider.js css <page.html>     → puts the slider styles + script into that page's <head> once
// json: {"preset":"cards","slides":[{"type":"card","src":"assets/a.webp","alt":"…","title":"Fast setup","text":"…"},
//        {"type":"image","src":"assets/b.webp","alt":"…"},{"type":"review","title":"“Loved it”","text":"Sara M. · Founder"},
//        {"type":"hero","src":"assets/c.webp","alt":"…","title":"Big headline","text":"One line","button":"Book now","href":"#book"}],
//        "per":3,"perTablet":2,"perPhone":1,"gap":20,"peek":false,"arrows":true,"dots":true,"nav":"below","loop":true,
//        "auto":0,"ratio":"4/3","height":520,"class":"…"}
// per*: slides in view on desktop / tablet / phone · gap: px · peek: a slice of the next slide shows · nav: below | sides ·
// auto: seconds between slides (0 = off) · ratio: picture shape (4/3 1/1 3/4 16/9 3/2) · height: hero slide height px.
// More (all optional): loopKind smooth|rewind · drag · motion step|glide (glide: px per second, dir left|right: a nonstop ticker) ·
// fx slide|crossfade|fadeoutin|fadeinout|fadeover|slideover (one slide shows) · dur ms + ease smooth|linear|snappy|bouncy ·
// hoverPause · offPause · align start|center · fxO/fxS (other slides' opacity / size %) fxR (rotate °) fxT (3D tilt °) ·
// cur none|lift|outline · overflow hide|show · fade (edge fade px) · asz/abg/afg (arrow size px, background, icon colour) ·
// dsz/dc (dot size px, colour) · dotPos nav|over · nav below|left|right|split|top|sides.
(function (root, make) {
  const S = make();
  if (typeof module === "object" && module.exports) module.exports = S; else root.GSSlider = S;
})(typeof window !== "undefined" ? window : globalThis, function () {
  const S = {};
  const esc = (s) => String(s == null ? "" : s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
  const cls = (v) => String(v == null ? "" : v).split(/\s+/).filter((c) => /^[A-Za-z_][\w-]{0,40}$/.test(c)).slice(0, 6).join(" ");
  const num = (v, d, lo, hi) => { const n = parseFloat(v); return isFinite(n) ? Math.max(lo, Math.min(hi, Math.round(n))) : d; };
  const src = (v) => { v = String(v == null ? "" : v).trim(); return /^(javascript|vbscript):/i.test(v) || /^data:(?!image\/)/i.test(v) ? "" : v.slice(0, 2000); };
  const href = (v) => { v = String(v == null ? "" : v).trim(); return !v || /^(javascript|vbscript|data):/i.test(v) ? "#" : v.slice(0, 2000); };
  S.TYPES = ["image", "card", "review", "hero"];
  S.RATIOS = ["4/3", "1/1", "3/4", "16/9", "3/2"];
  S.NAVS = ["below", "sides", "left", "right", "split", "top"];
  S.placeholder = (wide) => "data:image/svg+xml;charset=utf-8," + encodeURIComponent(wide
    ? `<svg xmlns="http://www.w3.org/2000/svg" width="1600" height="800" viewBox="0 0 1600 800"><rect width="1600" height="800" fill="#d6dae0"/><circle cx="520" cy="300" r="70" fill="#c3c9d1"/><path d="M180 700l360-300 240 200 180-130 460 230z" fill="#c3c9d1"/></svg>`
    : `<svg xmlns="http://www.w3.org/2000/svg" width="800" height="600" viewBox="0 0 800 600"><rect width="800" height="600" fill="#e5e7eb"/><circle cx="280" cy="220" r="44" fill="#cbd2da"/><path d="M90 520l200-180 130 110 100-75 190 145z" fill="#cbd2da"/></svg>`);
  S.defaults = { per: 3, perTablet: 2, perPhone: 1, gap: 20, peek: false, arrows: true, dots: true, nav: "below", loop: true, auto: 0, ratio: "4/3", height: 520, class: "",
    // the upgrades (feedback 2026-11-10, items 14–17). A slider saved before them reads back as it was: rewind loop, no drag, plain slide.
    loopKind: "smooth", drag: true, vertical: false, vh: 480, motion: "step", glide: 40, dir: "left", fx: "slide", dur: 0, ease: "smooth", hoverPause: true, offPause: true,
    align: "start", fxO: 100, fxS: 100, fxR: 0, fxT: 0, cur: "none", overflow: "hide", fade: 0, asz: 44, abg: "", afg: "", dsz: 8, dc: "", dotPos: "nav",
    slides: [1, 2, 3, 4, 5].map(() => ({ type: "image", src: "", alt: "" })) };
  // ready-made starts (the Blocks panel's tiles)
  S.PRESETS = {
    images: {},
    cards: { per: 3, slides: [["Quick to start", "Up and running the same day, with nothing to install."], ["Made for you", "Every part shaped around how your business works."],
      ["Here when needed", "Real people who answer, every weekday."], ["Fair pricing", "One clear price. No surprises at the end of the month."], ["Results you can see", "Simple reports that show what's working."]]
      .map(([t, s]) => ({ type: "card", title: t, text: s })) },
    reviews: { per: 2, perTablet: 2, perPhone: 1, gap: 24, slides: [["“The easiest decision we made all year. Friendly, fast and they actually listen.”", "Sara M. · Founder"],
      ["“Set up in an afternoon and we saw results within a week.”", "James T. · Owner"], ["“Clear, honest and always one step ahead of what we need.”", "Priya K. · Director"],
      ["“We'd recommend them to anyone looking for a team they can trust.”", "Tom R. · Manager"]].map(([t, s]) => ({ type: "review", title: t, text: s })) },
    hero: { per: 1, perTablet: 1, perPhone: 1, gap: 0, nav: "sides", auto: 6, height: 560, slides: [["A headline that says what you do", "One short line on why it matters to them.", "Get started"],
      ["Your second big idea", "Another short line that makes them want more.", "See how"], ["And a third worth telling", "End on the one thing you want them to do.", "Contact us"]]
      .map(([t, s, b]) => ({ type: "hero", title: t, text: s, button: b, href: "#" })) },
  };
  S.FX = ["slide", "crossfade", "fadeoutin", "fadeinout", "fadeover", "slideover"];
  S.EASES = ["smooth", "linear", "snappy", "bouncy"];
  const colr = (v) => { v = String(v == null ? "" : v).trim(); return /^(#[0-9a-fA-F]{3,8}|var\(--[\w-]{1,40}\)|rgba?\([\d.,\s%]{5,40}\)|currentColor|transparent)$/.test(v) ? v : ""; };
  const pick = (v, list, dv) => list.includes(v) ? v : dv;
  S.clean = (c) => {
    c = c && typeof c === "object" ? c : {}; const d = S.defaults;
    let slides = Array.isArray(c.slides) && c.slides.length ? c.slides : d.slides;
    slides = slides.slice(0, 40).map((x) => {
      x = x && typeof x === "object" ? x : { type: "card", title: String(x == null ? "" : x) };
      const type = S.TYPES.includes(x.type) ? x.type : "card";
      return { type, title: String(x.title == null ? "" : x.title).slice(0, 300), text: String(x.text == null ? "" : x.text).slice(0, 400), src: src(x.src),
               alt: String(x.alt == null ? "" : x.alt).slice(0, 160), button: String(x.button == null ? "" : x.button).slice(0, 60), href: href(x.href) };
    });
    const bool = (v, dv) => v == null ? dv : !!v;
    return { per: num(c.per, d.per, 1, 6), perTablet: num(c.perTablet, d.perTablet, 1, 4), perPhone: num(c.perPhone, d.perPhone, 1, 3), gap: num(c.gap, d.gap, 0, 80),
             peek: bool(c.peek, d.peek), arrows: bool(c.arrows, d.arrows), dots: bool(c.dots, d.dots), nav: S.NAVS.includes(c.nav) ? c.nav : d.nav, loop: bool(c.loop, d.loop),
             auto: c.auto ? num(c.auto, 0, 2, 20) : 0, ratio: S.RATIOS.includes(c.ratio) ? c.ratio : d.ratio, height: num(c.height, d.height, 240, 900), class: cls(c.class),
             loopKind: pick(c.loopKind, ["rewind", "smooth"], d.loopKind), drag: bool(c.drag, d.drag), vertical: bool(c.vertical, d.vertical), vh: num(c.vh, d.vh, 160, 1400), motion: pick(c.motion, ["step", "glide"], d.motion),
             glide: num(c.glide, d.glide, 5, 400), dir: pick(c.dir, ["left", "right"], d.dir), fx: pick(c.fx, S.FX, d.fx), dur: c.dur ? num(c.dur, 0, 100, 3000) : 0,
             ease: pick(c.ease, S.EASES, d.ease), hoverPause: bool(c.hoverPause, d.hoverPause), offPause: bool(c.offPause, d.offPause), align: pick(c.align, ["start", "center"], d.align),
             fxO: num(c.fxO, d.fxO, 0, 100), fxS: num(c.fxS, d.fxS, 50, 100), fxR: num(c.fxR, d.fxR, -45, 45), fxT: num(c.fxT, d.fxT, -60, 60), cur: pick(c.cur, ["none", "lift", "outline"], d.cur),
             overflow: pick(c.overflow, ["hide", "show"], d.overflow), fade: num(c.fade, d.fade, 0, 240), asz: num(c.asz, d.asz, 24, 80), abg: colr(c.abg), afg: colr(c.afg),
             dsz: num(c.dsz, d.dsz, 4, 16), dc: colr(c.dc), dotPos: pick(c.dotPos, ["nav", "over"], d.dotPos), slides };
  };
  S.slide = (x) => {
    if (x.type === "image") return `<img class="gs-sl-img" src="${esc(x.src || S.placeholder())}" alt="${esc(x.alt)}" loading="lazy" decoding="async">`;
    if (x.type === "review") return `<figure class="gs-sl-review"><div class="gs-sl-stars" role="img" aria-label="5 out of 5 stars">★★★★★</div>`
      + `<blockquote class="gs-sl-quote">${esc(x.title || "“A few kind words from a happy customer.”")}</blockquote><figcaption class="gs-sl-who">${esc(x.text || "Name · Role")}</figcaption></figure>`;
    if (x.type === "hero") return `<div class="gs-sl-hero"><img class="gs-sl-hero-img" src="${esc(x.src || S.placeholder(true))}" alt="${esc(x.alt)}" loading="lazy" decoding="async">`
      + `<div class="gs-sl-hero-cap"><h2 class="gs-sl-hero-t">${esc(x.title || "A big headline")}</h2>${x.text ? `<p class="gs-sl-hero-s">${esc(x.text)}</p>` : ""}`
      + `${x.button ? `<a class="gs-sl-hero-btn" href="${esc(x.href)}">${esc(x.button)}</a>` : ""}</div></div>`;
    return `<div class="gs-sl-card"><img class="gs-sl-card-img" src="${esc(x.src || S.placeholder())}" alt="${esc(x.alt)}" loading="lazy" decoding="async">`
      + `<h3 class="gs-sl-card-t">${esc(x.title || "Card title")}</h3>${x.text ? `<p class="gs-sl-card-s">${esc(x.text)}</p>` : ""}</div>`;
  };
  const VARS = ["per", "per-t", "per-m", "gap", "peek", "ratio", "h", "vh", "fade", "asz", "abg", "afg", "dsz", "dc"];
  const ATTRS = ["data-vertical", "data-nav", "data-arrows", "data-dots", "data-loop", "data-auto", "data-drag", "data-glide", "data-dir", "data-fx", "data-dur", "data-ease", "data-hover",
    "data-offscreen", "data-align", "data-eff", "data-cur", "data-overflow", "data-fade", "data-dotpos"];
  // the slider's settings live on it as attributes and CSS variables, never in its slides (they stay the owner's own)
  S.attrs = (c) => {
    const st = [`--gs-sl-per:${c.per}`, `--gs-sl-per-t:${c.perTablet}`, `--gs-sl-per-m:${c.perPhone}`, `--gs-sl-gap:${c.gap}px`, `--gs-sl-peek:${c.peek ? ".22" : "0"}`,
      `--gs-sl-ratio:${c.ratio}`, `--gs-sl-h:${c.height}px`];
    if (c.fade) st.push(`--gs-sl-fade:${c.fade}px`);
    if (c.vertical) st.push(`--gs-sl-vh:${c.vh}px`);
    if (c.asz !== 44) st.push(`--gs-sl-asz:${c.asz}px`);
    if (c.abg) st.push(`--gs-sl-abg:${c.abg}`);
    if (c.afg) st.push(`--gs-sl-afg:${c.afg}`);
    if (c.dsz !== 8) st.push(`--gs-sl-dsz:${c.dsz}px`);
    if (c.dc) st.push(`--gs-sl-dc:${c.dc}`);
    const glide = c.motion === "glide", eff = [c.fxO < 100 ? "o" + c.fxO : "", c.fxS < 100 ? "s" + c.fxS : "", c.fxR ? "r" + c.fxR : "", c.fxT ? "t" + c.fxT : ""].filter(Boolean).join(" ");
    return { "data-vertical": c.vertical ? "" : null, "data-nav": c.nav, "data-arrows": c.arrows ? "" : null, "data-dots": c.dots ? "" : null, "data-loop": c.loop ? (c.loopKind === "smooth" ? "smooth" : "") : null,
      "data-auto": c.auto ? String(c.auto) : null, "data-drag": c.drag ? "" : null, "data-glide": glide ? String(c.glide) : null, "data-dir": glide && c.dir === "right" ? "right" : null,
      "data-fx": c.fx !== "slide" ? c.fx : null, "data-dur": c.dur ? String(c.dur) : null, "data-ease": c.ease !== "smooth" ? c.ease : null,
      "data-hover": c.hoverPause ? null : "play", "data-offscreen": c.offPause ? null : "play", "data-align": c.align === "center" ? "center" : null, "data-eff": eff || null,
      "data-cur": c.cur !== "none" ? c.cur : null, "data-overflow": c.overflow === "show" ? "show" : null, "data-fade": c.fade ? "" : null, "data-dotpos": c.dotPos === "over" ? "over" : null,
      style: st.join(";") };
  };
  S.read = (el) => {                                                // the settings back from a slider on the page
    const g = (k) => el.getAttribute(k), h = (k) => el.hasAttribute(k), st = el.getAttribute("style") || "", v = (n) => { const m = new RegExp("--gs-sl-" + n + "\\s*:\\s*([^;]+)").exec(st); return m ? m[1].trim() : null; };
    const eff = {}; (g("data-eff") || "").replace(/([ostr])(-?\d+)/g, (_, k, n) => { eff[k] = +n; });
    return S.clean({ per: v("per"), perTablet: v("per-t"), perPhone: v("per-m"), gap: v("gap"), peek: parseFloat(v("peek")) > 0, ratio: v("ratio"), height: v("h"),
      nav: g("data-nav"), arrows: h("data-arrows"), dots: h("data-dots"), loop: h("data-loop"), auto: g("data-auto"), slides: [{}],
      loopKind: g("data-loop") === "smooth" ? "smooth" : "rewind", drag: h("data-drag"), vertical: h("data-vertical"), vh: v("vh") || 480, motion: h("data-glide") ? "glide" : "step", glide: g("data-glide"), dir: g("data-dir") || "left",
      fx: g("data-fx") || "slide", dur: g("data-dur"), ease: g("data-ease") || "smooth", hoverPause: g("data-hover") !== "play", offPause: g("data-offscreen") !== "play",
      align: g("data-align") || "start", fxO: eff.o == null ? 100 : eff.o, fxS: eff.s == null ? 100 : eff.s, fxR: eff.r || 0, fxT: eff.t || 0, cur: g("data-cur") || "none",
      overflow: g("data-overflow") || "hide", fade: h("data-fade") ? v("fade") : 0, asz: v("asz") || 44, abg: v("abg"), afg: v("afg"), dsz: v("dsz") || 8, dc: v("dc"),
      dotPos: g("data-dotpos") || "nav" });
  };
  S.apply = (el, c) => {                                            // settings onto a slider, its slides untouched
    const a = S.attrs(S.clean(Object.assign({}, c, { slides: [{}] })));
    let st = (el.getAttribute("style") || "").replace(new RegExp("--gs-sl-(" + VARS.join("|") + ")\\s*:[^;]*;?", "g"), "").trim().replace(/;$/, "");
    el.setAttribute("style", (st ? st + ";" : "") + a.style);
    ATTRS.forEach((k) => { if (a[k] == null) el.removeAttribute(k); else el.setAttribute(k, a[k]); });
  };
  const CHEV = (d) => `<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${d}"/></svg>`;
  S.nav = () => `<div class="gs-sl-nav"><button type="button" class="gs-sl-prev" aria-label="Previous slide">${CHEV("M15 5l-7 7 7 7")}</button>`
    + `<div class="gs-sl-dots"></div><button type="button" class="gs-sl-next" aria-label="Next slide">${CHEV("M9 5l7 7-7 7")}</button></div>`;
  S.html = (cfg) => {
    const c = S.clean(cfg), a = S.attrs(c);
    return `<div class="gs-sl${c.class ? " " + c.class : ""}" data-gs-slider data-gs-name="Slider"${Object.entries(a).filter(([, v]) => v != null).map(([k, v]) => ` ${k}="${esc(v)}"`).join("")}>`
      + `<div class="gs-sl-track">${c.slides.map(S.slide).join("")}</div>${S.nav()}</div>`;
  };
  // the looks: lowest priority (:where), so the site's CSS and the builder's edits always win
  S.css = [
    ":where(.gs-sl){position:relative;width:100%;--gs-sl-p:var(--gs-sl-per,3)}",
    "@media (max-width:991px){:where(.gs-sl){--gs-sl-p:var(--gs-sl-per-t,2)}}",
    "@media (max-width:640px){:where(.gs-sl){--gs-sl-p:var(--gs-sl-per-m,1)}}",
    ":where(.gs-sl-track){display:flex;gap:var(--gs-sl-gap,20px);overflow-x:auto;overflow-y:hidden;scroll-snap-type:x mandatory;scroll-behavior:smooth;overscroll-behavior-x:contain;scrollbar-width:none;-webkit-overflow-scrolling:touch;direction:ltr;outline:none}",
    ".gs-sl-track::-webkit-scrollbar{display:none}",
    ":where(.gs-sl-track)>*{flex:0 0 calc((100% - (var(--gs-sl-p) - 1) * var(--gs-sl-gap,20px)) / (var(--gs-sl-p) + var(--gs-sl-peek,0)));min-width:0;box-sizing:border-box;scroll-snap-align:start;unicode-bidi:plaintext;margin:0}",
    ".gs-sl-track>[hidden]{display:none!important}",                  // the eye in Layers hides a slide
    ":where(.gs-sl-track:focus-visible){outline:2px solid currentColor;outline-offset:4px}",
    ":where(.gs-sl[data-align=center]) .gs-sl-track>*{scroll-snap-align:center}",
    // vertical (bug report 2026-11-10): the slides go up and down inside a box of a set height
    ":where(.gs-sl[data-vertical]) .gs-sl-track{flex-direction:column;overflow-x:hidden;overflow-y:auto;scroll-snap-type:y mandatory;overscroll-behavior-y:contain;height:var(--gs-sl-vh,480px)}",
    ":where(.gs-sl[data-vertical]) .gs-sl-track>*{width:100%;min-height:0;overflow:hidden}",
    ":where(.gs-sl[data-vertical]) .gs-sl-img{height:100%;aspect-ratio:auto}",
    ":where(.gs-sl[data-vertical]) .gs-sl-card-img{flex:1 1 0;min-height:0;height:auto;aspect-ratio:auto}",
    ":where(.gs-sl[data-vertical]) .gs-sl-hero{min-height:0;height:100%}",
    ":where(.gs-sl[data-vertical]) :is(.gs-sl-prev,.gs-sl-next) svg{transform:rotate(90deg)}",
    ".gs-sl-glide[data-vertical]{height:var(--gs-sl-vh,480px)}",
    ":where(.gs-sl[data-vertical][data-fade]:not(.gs-sl-glide)) .gs-sl-track,:where(.gs-sl-glide[data-vertical][data-fade]){-webkit-mask-image:linear-gradient(180deg,transparent,#000 var(--gs-sl-fade,48px),#000 calc(100% - var(--gs-sl-fade,48px)),transparent);mask-image:linear-gradient(180deg,transparent,#000 var(--gs-sl-fade,48px),#000 calc(100% - var(--gs-sl-fade,48px)),transparent)}",
    // the arrows and dots: below the row (centred, left, right or spread out), above it on the right, or on its sides
    ":where(.gs-sl-nav){display:flex;align-items:center;justify-content:center;gap:16px;margin-top:22px}",
    ":where(.gs-sl[data-nav=left]) .gs-sl-nav{justify-content:flex-start}",
    ":where(.gs-sl[data-nav=right]) .gs-sl-nav{justify-content:flex-end}",
    ":where(.gs-sl[data-nav=split]) .gs-sl-nav{justify-content:space-between}",
    ":where(.gs-sl[data-nav=top]){display:flex;flex-direction:column}",
    ":where(.gs-sl[data-nav=top]) .gs-sl-nav{order:-1;justify-content:flex-end;margin:0 0 18px}",
    ":where(.gs-sl:not([data-arrows])) :is(.gs-sl-prev,.gs-sl-next),:where(.gs-sl:not([data-dots])) .gs-sl-dots{display:none}",
    ":where(.gs-sl:not([data-arrows]):not([data-dots])) .gs-sl-nav,.gs-sl-one .gs-sl-nav{display:none}",
    ":where(.gs-sl-prev,.gs-sl-next){display:inline-grid;place-items:center;flex:none;width:var(--gs-sl-asz,44px);height:var(--gs-sl-asz,44px);padding:0;border-radius:999px;border:1px solid color-mix(in srgb,currentColor 18%,transparent);background:var(--gs-sl-abg,transparent);color:var(--gs-sl-afg,inherit);cursor:pointer;transition:background .2s,opacity .2s,border-color .2s}",
    ":where(.gs-sl-prev,.gs-sl-next):hover{background:var(--gs-sl-abg,color-mix(in srgb,currentColor 8%,transparent))}",
    ":where(.gs-sl-prev,.gs-sl-next):disabled{opacity:.35;cursor:default}",
    ":where(.gs-sl-nav) svg{width:calc(var(--gs-sl-asz,44px) * .45);height:calc(var(--gs-sl-asz,44px) * .45)}",
    // a picture of the owner's own as the arrow (the next arrow's picture, turned round for the previous one)
    ":where(.gs-sl-aic){display:block;width:50%;height:50%;object-fit:contain;pointer-events:none}",
    ":where(.gs-sl-prev) .gs-sl-aic{transform:scaleX(-1)}",
    ":where(.gs-sl-prev,.gs-sl-next):has(.gs-sl-aic) svg{display:none}",
    ":where(.gs-sl-dots){display:flex;align-items:center;gap:8px}",
    ":where(.gs-sl-dots)>button{width:var(--gs-sl-dsz,8px);height:var(--gs-sl-dsz,8px);padding:0;border:0;border-radius:999px;background:var(--gs-sl-dc,currentColor);opacity:.25;cursor:pointer;transition:width .25s,opacity .25s}",
    ":where(.gs-sl-dots)>button[aria-current=true]{width:calc(var(--gs-sl-dsz,8px) * 3);opacity:1}",
    ":where(.gs-sl[data-nav=sides]) .gs-sl-nav{position:absolute;inset:0;margin:0;pointer-events:none;justify-content:space-between;padding:0 16px}",
    ":where(.gs-sl[data-nav=sides]) :is(.gs-sl-prev,.gs-sl-next){pointer-events:auto;background:var(--gs-sl-abg,rgba(255,255,255,.92));color:var(--gs-sl-afg,#111);border-color:transparent;box-shadow:0 2px 10px rgba(0,0,0,.12)}",
    ":where(.gs-sl[data-nav=sides]) .gs-sl-dots{position:absolute;left:50%;bottom:18px;transform:translateX(-50%);pointer-events:auto;color:#fff}",
    // dots on the slides' bottom edge
    ":where(.gs-sl[data-dotpos=over]) .gs-sl-dots{position:absolute;left:50%;bottom:18px;transform:translateX(-50%);z-index:3;color:#fff}",
    ":where(.gs-sl[data-dotpos=over][data-arrows]:not([data-nav=sides]):not([data-nav=top])) .gs-sl-dots{bottom:calc(40px + var(--gs-sl-asz,44px))}",
    ":where(.gs-sl[data-dotpos=over]:not([data-arrows])) .gs-sl-nav{margin:0}",
    // fade edges · show the slides past the slider's edges (to the window's edges)
    ":where(.gs-sl[data-fade]:not(.gs-sl-glide)) .gs-sl-track,:where(.gs-sl-glide[data-fade]){-webkit-mask-image:linear-gradient(90deg,transparent,#000 var(--gs-sl-fade,48px),#000 calc(100% - var(--gs-sl-fade,48px)),transparent);mask-image:linear-gradient(90deg,transparent,#000 var(--gs-sl-fade,48px),#000 calc(100% - var(--gs-sl-fade,48px)),transparent)}",
    ":where(.gs-sl[data-overflow=show]) .gs-sl-track{margin-inline:calc(50% - 50vw);padding-inline:calc(50vw - 50%);scroll-padding-inline:calc(50vw - 50%)}",
    "html:has(.gs-sl[data-overflow=show]){overflow-x:clip}",
    // the current slide stands out · the others can fade, shrink and turn (the live script sets them as the row moves)
    ":where(.gs-sl[data-cur=lift]) .gs-sl-track{padding-block:12px 30px}",
    ":where(.gs-sl[data-eff]) .gs-sl-track{perspective:1200px}",
    ":where(.gs-sl[data-eff]) .gs-sl-track>*{transform-origin:50% 50%}",
    ".gs-sl-on[data-cur] .gs-sl-track>*{transition:box-shadow .35s,translate .35s,outline-color .35s}",
    ".gs-sl-on[data-cur=lift] .gs-sl-track>.gs-sl-cur{box-shadow:0 18px 40px -14px rgba(0,0,0,.3);translate:0 -6px}",
    ".gs-sl-on[data-cur=outline] .gs-sl-track>*{outline:2px solid transparent;outline-offset:-2px}",
    ".gs-sl-on[data-cur=outline] .gs-sl-track>.gs-sl-cur{outline-color:currentColor}",
    // moving by the live script: dragging, a timed move (no snapping in between)
    ".gs-sl-on[data-drag] .gs-sl-track{cursor:grab}",
    ".gs-sl-on[data-drag] .gs-sl-track img{-webkit-user-drag:none;user-select:none}",
    ".gs-sl-drag .gs-sl-track{cursor:grabbing;user-select:none}",
    ".gs-sl-drag .gs-sl-track,.gs-sl-anim .gs-sl-track{scroll-snap-type:none!important;scroll-behavior:auto!important}",
    // glide nonstop (an endless ticker row)
    ".gs-sl-glide{overflow:hidden}",
    ".gs-sl-glide[data-overflow=show]{overflow:visible}",
    ".gs-sl-glide .gs-sl-track{overflow:visible;scroll-snap-type:none;will-change:transform}",
    ".gs-sl-glide .gs-sl-nav{display:none}",
    // fades: the slides lie on top of each other and one shows (only once the live script runs; in the builder they stay a row)
    ".gs-sl-stack .gs-sl-track{display:grid;overflow:hidden;scroll-snap-type:none}",
    ".gs-sl-stack .gs-sl-track>*{grid-area:1/1;width:100%;visibility:hidden;opacity:0;z-index:0}",
    ".gs-sl-stack .gs-sl-track>.gs-sl-cur{visibility:visible;opacity:1;z-index:1}",
    ".gs-sl-stack .gs-sl-track>.gs-sl-out{visibility:visible;opacity:1;z-index:1}",
    ".gs-sl-stack .gs-sl-track>.gs-sl-in{visibility:visible;z-index:2}",
    // the slides
    ":where(.gs-sl-img){display:block;width:100%;height:auto;aspect-ratio:var(--gs-sl-ratio,4/3);object-fit:cover;border-radius:16px}",
    ":where(.gs-sl-card){display:flex;flex-direction:column;padding:16px 16px 22px;border-radius:18px;border:1px solid color-mix(in srgb,currentColor 12%,transparent);background:color-mix(in srgb,currentColor 3%,transparent)}",
    ":where(.gs-sl-card-img){display:block;width:100%;height:auto;aspect-ratio:var(--gs-sl-ratio,4/3);object-fit:cover;border-radius:12px;margin:0 0 18px}",
    ":where(.gs-sl-card-t){margin:0 6px 8px;font-size:20px;line-height:1.3;font-weight:600}",
    ":where(.gs-sl-card-s){margin:0 6px;font-size:15px;line-height:1.55;opacity:.7}",
    ":where(.gs-sl-review){display:flex;flex-direction:column;gap:18px;margin:0;padding:30px 32px;border-radius:18px;border:1px solid color-mix(in srgb,currentColor 12%,transparent);background:color-mix(in srgb,currentColor 3%,transparent)}",
    ":where(.gs-sl-stars){font-size:16px;letter-spacing:3px;color:#f5a524}",
    ":where(.gs-sl-quote){margin:0;font-size:20px;line-height:1.5;font-weight:500}",
    ":where(.gs-sl-who){margin-top:auto;font-size:14px;opacity:.65}",
    ":where(.gs-sl-hero){position:relative;display:flex;align-items:flex-end;min-height:var(--gs-sl-h,520px);border-radius:20px;overflow:hidden;color:#fff;isolation:isolate}",
    ":where(.gs-sl-hero) .gs-sl-hero-img{position:absolute;inset:0;width:100%;height:100%;object-fit:cover;z-index:-2}",
    ":where(.gs-sl-hero)::before{content:\"\";position:absolute;inset:0;z-index:-1;background:linear-gradient(180deg,rgba(0,0,0,0) 35%,rgba(0,0,0,.55))}",
    ":where(.gs-sl-hero-cap){max-width:680px;padding:56px 64px 64px}",
    ":where(.gs-sl-hero-t){margin:0 0 12px;font-size:clamp(30px,4.2vw,56px);line-height:1.08;font-weight:700;letter-spacing:-.02em}",
    ":where(.gs-sl-hero-s){margin:0 0 26px;font-size:18px;line-height:1.5;opacity:.9}",
    ":where(.gs-sl-hero-btn){display:inline-flex;align-items:center;height:48px;padding:0 24px;border-radius:999px;background:#fff;color:#111;font-weight:600;text-decoration:none}",
    ":where(.gs-sl[data-nav=sides][data-arrows]) .gs-sl-hero-cap{padding-left:96px;padding-right:96px}",
    "@media (max-width:640px){:where(.gs-sl-hero-cap),:where(.gs-sl[data-nav=sides][data-arrows]) .gs-sl-hero-cap{padding:32px 26px 56px}:where(.gs-sl[data-nav=sides]) :is(.gs-sl-prev,.gs-sl-next){display:none}}",   // phones swipe
    // words take the colour of where the slider sits (a site's h2/h3/blockquote colour would vanish on a dark band or photo)
    ".gs-sl-card-t,.gs-sl-card-s,.gs-sl-quote,.gs-sl-who,.gs-sl-hero-t,.gs-sl-hero-s{color:inherit}",
    "@media (prefers-reduced-motion:reduce){:where(.gs-sl-track){scroll-behavior:auto}}",
  ].join("\n");
  // the live page: arrows, dots, keys, autoplay (pauses on hover, focus, touch, off-screen and in a hidden tab; never with reduced motion),
  // the endless loop (copies of the slides on both ends, marked data-gs-sl-clone, made on the live page only), glide nonstop, dragging, fades, effects
  S.RUNTIME = `(function(){
var ED=function(){return document.documentElement.hasAttribute("data-gs-ed-on")||/[?&]edit=1/.test(location.search)};
var EAS={smooth:[function(p){return 1-Math.pow(1-p,3)},"cubic-bezier(.22,1,.36,1)"],linear:[function(p){return p},"linear"],
snappy:[function(p){return p<.5?16*p*p*p*p*p:1-Math.pow(-2*p+2,5)/2},"cubic-bezier(.83,0,.17,1)"],
bouncy:[function(p){var c=1.70158,d=c+1;return 1+d*Math.pow(p-1,3)+c*Math.pow(p-1,2)},"cubic-bezier(.34,1.56,.64,1)"]};
function S(el){if(ED()||el.__sl||!el.classList.contains("gs-sl"))return;var t=el.querySelector(":scope > .gs-sl-track");if(!t)return;
var vis0=function(x){return !x.hidden&&getComputedStyle(x).display!=="none"};
var real=[].filter.call(t.children,vis0);if(!real.length)return;el.__sl=1;
var A=function(k){return el.getAttribute(k)},H=function(k){return el.hasAttribute(k)};
var V=H("data-vertical"),SLK=V?"scrollTop":"scrollLeft",OL=V?"offsetTop":"offsetLeft",OW=V?"offsetHeight":"offsetWidth",CW=V?"clientHeight":"clientWidth",SW=V?"scrollHeight":"scrollWidth",CX=V?"clientY":"clientX",GP=V?"rowGap":"columnGap";
var nav=el.querySelector(":scope > .gs-sl-nav"),pv=nav&&nav.querySelector(".gs-sl-prev"),nx=nav&&nav.querySelector(".gs-sl-next"),dw=nav&&nav.querySelector(".gs-sl-dots");
var red=window.matchMedia&&matchMedia("(prefers-reduced-motion: reduce)").matches;
var n=real.length,lp=H("data-loop"),sm=lp&&A("data-loop")==="smooth"&&n>1,fx=A("data-fx")||"slide",stack=fx!=="slide"&&n>1,glide=parseFloat(A("data-glide"))||0;
var dur=parseFloat(A("data-dur"))||0,ez=EAS[A("data-ease")]||EAS.smooth,drag=H("data-drag");
var pz=0,vis=true,until=0,hold=function(){until=Date.now()+8000};
if(A("data-hover")!=="play"){el.addEventListener("mouseenter",function(){pz|=1});el.addEventListener("mouseleave",function(){pz&=~1})}
el.addEventListener("focusin",function(){pz|=2});el.addEventListener("focusout",function(){pz&=~2});
if(A("data-offscreen")!=="play"&&window.IntersectionObserver)new IntersectionObserver(function(es){vis=es[es.length-1].isIntersecting}).observe(el);
var paused=function(){return pz||!vis||document.hidden||!el.isConnected};
el.setAttribute("aria-roledescription","carousel");if(!H("aria-label"))el.setAttribute("aria-label",A("data-gs-name")||"Slider");
if(!t.hasAttribute("tabindex"))t.tabIndex=0;
var mk=function(x){var c=x.cloneNode(true);c.setAttribute("data-gs-sl-clone","");c.setAttribute("aria-hidden","true");c.inert=true;c.removeAttribute("id");
[].forEach.call(c.querySelectorAll("[id]"),function(y){y.removeAttribute("id")});return c};
var moved=0;t.addEventListener("click",function(e){if(moved){e.preventDefault();e.stopPropagation();moved=0}},true);
var au=parseFloat(A("data-auto"))||0;
// ---- glide nonstop: the row runs on its own, endlessly ----
if(glide>0){el.classList.add("gs-sl-glide","gs-sl-on");
var show=A("data-overflow")==="show",dirR=A("data-dir")==="right",x=0,setW=0,base=0,last=0,dg=false;
var build=function(){[].forEach.call(t.querySelectorAll(":scope > [data-gs-sl-clone]"),function(c){c.remove()});
var gap=parseFloat(getComputedStyle(t)[GP])||0;setW=real[n-1][OL]+real[n-1][OW]+gap-real[0][OL];if(setW<2)return;
base=show&&!V?Math.max(0,el.getBoundingClientRect().left):0;var need=setW+(show&&!V?innerWidth:el[CW])+4,have=setW,k=0;
while(have<need&&k<40){real.forEach(function(r){t.appendChild(mk(r))});have+=setW;k++}};
var wrap=function(){if(setW<2)return;var hi=-base,lo=-base-setW;while(x>hi)x-=setW;while(x<=lo)x+=setW};
var paint=function(){t.style.transform=V?"translate3d(0,"+x.toFixed(2)+"px,0)":"translate3d("+x.toFixed(2)+"px,0,0)"};
var tick=function(ts){var dt=last?Math.min(64,ts-last):0;last=ts;if(!dg&&!paused()&&!red&&setW>1){x+=(dirR?1:-1)*glide*dt/1000;wrap();paint()}requestAnimationFrame(tick)};
build();x=-base;wrap();paint();requestAnimationFrame(tick);
el.__ui=function(){var k=x+base;build();x=k-base;wrap();paint()};
if(drag){var gx=null,g0=0;t.style.touchAction=V?"pan-x":"pan-y";
t.addEventListener("pointerdown",function(e){if(e.button>0)return;gx=e[CX];g0=x;moved=0});
addEventListener("pointermove",function(e){if(gx==null)return;var d=e[CX]-gx;if(!moved&&Math.abs(d)>5){moved=1;dg=true;el.classList.add("gs-sl-drag")}if(moved){x=g0+d;wrap();g0=x-d;paint()}});
var gu=function(){if(gx==null)return;gx=null;dg=false;el.classList.remove("gs-sl-drag");setTimeout(function(){moved=0},0)};
addEventListener("pointerup",gu);addEventListener("pointercancel",gu)}
return}
// ---- fades: the slides lie on top of each other, one shows ----
if(stack){el.classList.add("gs-sl-stack","gs-sl-on");var cur=0,busy=null,D=red?0:(dur||600),EZ=ez[1];
real.forEach(function(x,i){x.classList.toggle("gs-sl-cur",i===0)});
var sui=function(){if(pv)pv.disabled=!lp&&cur<=0;if(nx)nx.disabled=!lp&&cur>=n-1;el.classList.toggle("gs-sl-one",n<2);
if(dw){if(dw.__n!==n){dw.textContent="";if(n<24)for(var k=0;k<n;k++)(function(k){var b=document.createElement("button");b.type="button";b.setAttribute("data-gs-sl-dot","");b.setAttribute("aria-label","Go to slide "+(k+1));b.onclick=function(){sgo(k);hold()};dw.appendChild(b)})(k);dw.__n=n}
[].forEach.call(dw.children,function(b,k){b.setAttribute("aria-current",k===cur?"true":"false")})}};
var sgo=function(i,fw){if(i>=n)i=lp?0:n-1;if(i<0)i=lp?n-1:0;if(i===cur)return;
if(busy){busy.forEach(function(a){a.cancel()});busy=null;real.forEach(function(x,k){x.classList.remove("gs-sl-in","gs-sl-out");x.classList.toggle("gs-sl-cur",k===cur)})}
var a=real[cur],b=real[i],dn=fw==null?(i>cur?1:-1):(fw?1:-1);cur=i;sui();
if(!D||!b.animate){a.classList.remove("gs-sl-cur");b.classList.add("gs-sl-cur");return}
a.classList.remove("gs-sl-cur");a.classList.add("gs-sl-out");b.classList.add("gs-sl-in");
var o={duration:D,easing:EZ,fill:"both"},h1={duration:D/2,easing:EZ,fill:"both"},h2={duration:D/2,easing:EZ,fill:"both",delay:D/2},an=[];
if(fx==="crossfade")an.push(a.animate([{opacity:1},{opacity:0}],o),b.animate([{opacity:0},{opacity:1}],o));
else if(fx==="fadeoutin")an.push(a.animate([{opacity:1},{opacity:0}],h1),b.animate([{opacity:0},{opacity:1}],h2));
else if(fx==="fadeinout")an.push(b.animate([{opacity:0},{opacity:1}],h1),a.animate([{opacity:1},{opacity:0}],h2));
else if(fx==="fadeover")an.push(b.animate([{opacity:0},{opacity:1}],o));
else an.push(b.animate([{opacity:1,transform:(V?"translateY(":"translateX(")+(dn*100)+"%)"},{opacity:1,transform:"none"}],o));
busy=an;Promise.all(an.map(function(z){return z.finished})).then(function(){if(busy!==an)return;busy=null;b.classList.add("gs-sl-cur");b.classList.remove("gs-sl-in");a.classList.remove("gs-sl-out");an.forEach(function(z){z.cancel()})}).catch(function(){})};
if(pv)pv.addEventListener("click",function(e){e.preventDefault();sgo(cur-1,false);hold()});if(nx)nx.addEventListener("click",function(e){e.preventDefault();sgo(cur+1,true);hold()});
t.addEventListener("keydown",function(e){if(e.target!==t)return;if(e.key==="ArrowRight"){e.preventDefault();sgo(cur+1,true);hold()}else if(e.key==="ArrowLeft"){e.preventDefault();sgo(cur-1,false);hold()}});
var sx=null;t.style.touchAction=V?"pan-x":"pan-y";
t.addEventListener("pointerdown",function(e){if(e.button>0||(e.pointerType==="mouse"&&!drag))return;sx=e[CX];moved=0;hold()});
addEventListener("pointerup",function(e){if(sx==null)return;var d=e[CX]-sx;sx=null;if(Math.abs(d)>40){moved=1;setTimeout(function(){moved=0},0);if(d<0)sgo(cur+1,true);else sgo(cur-1,false)}});
if(au>0&&!red)setInterval(function(){if(paused()||Date.now()<until)return;sgo(cur+1>=n?0:cur+1,true)},Math.max(2,au)*1000);
sui();el.__ui=sui;return}
// ---- the row (today's slider), with an endless loop, timed moves, dragging and effects ----
el.classList.add("gs-sl-on");var cl=0;
if(sm){var pre=document.createDocumentFragment();real.forEach(function(r){pre.appendChild(mk(r))});t.insertBefore(pre,t.firstChild);real.forEach(function(r){t.appendChild(mk(r))});cl=n}
var K,gap=0,ctr=A("data-align")==="center";
var kids=function(){K=[].filter.call(t.children,vis0);gap=parseFloat(getComputedStyle(t)[GP])||0};kids();
var lim=function(){return Math.max(0,t[SW]-t[CW])};
var raw=function(i){var x=K[i];if(!x)return 0;var o=x[OL]-K[0][OL];return ctr?o+(K[0][OL]-t[OL])+x[OW]/2-t[CW]/2:o};
var pos=function(i){return Math.max(0,Math.min(lim(),raw(i)))};
var mx=function(){if(sm)return K.length-1;var L=lim();for(var i=0;i<K.length;i++)if(pos(i)>=L-2)return i;return K.length-1};
var at=function(){var x=t[SLK],b=0,bd=1e9;for(var i=0;i<K.length;i++){var d=Math.abs(pos(i)-x);if(d<bd-.5){bd=d;b=i}}return Math.min(b,mx())};
var ri=function(a){return sm?((a-cl)%n+n)%n:a};
var anim=0,busyA=false;
var scrollTo=function(L,force){cancelAnimationFrame(anim);var d0=red?0:(dur||(force?380:0));
if(!d0){if(red||force){t[SLK]=L;settle()}else t.scrollTo({[V?"top":"left"]:L,behavior:"smooth"});return}
var s0=t[SLK],dd=L-s0,t0=performance.now();busyA=true;el.classList.add("gs-sl-anim");
var f=function(now){var p=Math.min(1,(now-t0)/d0);t[SLK]=s0+dd*ez[0](p);if(p<1)anim=requestAnimationFrame(f);else{busyA=false;el.classList.remove("gs-sl-anim");settle()}};anim=requestAnimationFrame(f)};
var tg=-1,tgT=0;var go=function(a,force){if(!K.length)return;var m=mx();if(!sm&&lp){if(a>m)a=0;if(a<0)a=m}a=Math.max(0,Math.min(m,a));tg=a;tgT=Date.now();scrollTo(pos(a),force)};
var setW=function(){return K[cl+n]?K[cl+n][OL]-K[cl][OL]:0};
var jump=function(dx){el.classList.add("gs-sl-anim");t[SLK]+=dx;requestAnimationFrame(function(){if(!busyA)el.classList.remove("gs-sl-anim")})};
var settle=function(){if(!sm||busyA||dg)return;var a=at(),w=setW();if(!w)return;if(a<cl)jump(w);else if(a>=cl+n)jump(-w)};
var E={o:100,s:100,r:0,t:0};(A("data-eff")||"").replace(/([ostr])(-?\\d+)/g,function(_,k,v){E[k]=+v});var hasE=E.o<100||E.s<100||E.r||E.t,cK=-1;
var paintFx=function(){var L=t[SLK],b=-1,bd=1e9;for(var i=0;i<K.length;i++){var x=K[i],p=pos(i),d=Math.abs(p-L);if(d<bd-.5){bd=d;b=i}
if(hasE){var w=x[OW]+gap,k=Math.min(1,d/(w||1)),sg=p>L?1:-1;
x.style.opacity=k>.001?(1-(1-E.o/100)*k).toFixed(3):"";
x.style.transform=k>.001?("scale("+(1-(1-E.s/100)*k).toFixed(3)+")"+(E.r?" rotate("+(E.r*k*sg).toFixed(2)+"deg)":"")+(E.t?(V?" rotateX(":" rotateY(")+((V?1:-1)*E.t*k*sg).toFixed(2)+"deg)":"")):""}}
if(b!==cK){if(K[cK])K[cK].classList.remove("gs-sl-cur");cK=b;if(K[b])K[b].classList.add("gs-sl-cur")}};
var dots=function(){return sm?n:mx()+1};
var ui=function(){var m=mx(),a=at(),r=ri(a),nd=dots();if(pv)pv.disabled=!lp&&a<=0;if(nx)nx.disabled=!lp&&a>=m;el.classList.toggle("gs-sl-one",!sm&&m===0);
if(dw){if(dw.__n!==nd){dw.textContent="";if(nd>1&&nd<25)for(var k=0;k<nd;k++)(function(k){var b=document.createElement("button");b.type="button";b.setAttribute("data-gs-sl-dot","");b.setAttribute("aria-label","Go to slide "+(k+1));b.onclick=function(){go(sm?cl+k:k);hold()};dw.appendChild(b)})(k);dw.__n=nd}
[].forEach.call(dw.children,function(b,k){b.setAttribute("aria-current",k===r?"true":"false")})}paintFx()};
var step=function(s){var a=(tg>=0&&Date.now()-tgT<(dur||700)+150)?tg:at();if(sm){if(a+s<0||a+s>K.length-1){settle();a=at()}}go(a+s);hold()};
if(pv)pv.addEventListener("click",function(e){e.preventDefault();step(-1)});if(nx)nx.addEventListener("click",function(e){e.preventDefault();step(1)});
var rq,st;t.addEventListener("scroll",function(){cancelAnimationFrame(rq);rq=requestAnimationFrame(ui);clearTimeout(st);st=setTimeout(settle,140)},{passive:true});
t.addEventListener("keydown",function(e){if(e.target!==t)return;if(e.key==="ArrowRight"){e.preventDefault();step(1)}else if(e.key==="ArrowLeft"){e.preventDefault();step(-1)}});
["pointerdown","touchstart","wheel"].forEach(function(k){t.addEventListener(k,hold,{passive:true})});
var dg=false;
if(drag){var dx=null,ds=0;
t.addEventListener("pointerdown",function(e){if(e.pointerType!=="mouse"||e.button>0)return;cancelAnimationFrame(anim);busyA=false;dx=e[CX];ds=t[SLK];moved=0});
addEventListener("pointermove",function(e){if(dx==null)return;var d=e[CX]-dx;if(!moved&&Math.abs(d)>5){moved=1;dg=true;el.classList.add("gs-sl-drag")}if(moved){t[SLK]=ds-d;
if(sm){var w=setW(),a=at();if(w&&a<cl){t[SLK]+=w;ds+=w}else if(w&&a>=cl+n){t[SLK]-=w;ds-=w}}}});
var du=function(e){if(dx==null)return;var d=e[CX]-dx;dx=null;if(!moved)return;dg=false;var a=at(),L=t[SLK];
if(Math.abs(d)>30){if(d<0&&pos(a)<L-1)a++;else if(d>0&&pos(a)>L+1)a--}go(a,true);el.classList.remove("gs-sl-drag");setTimeout(function(){moved=0},0)};
addEventListener("pointerup",du);addEventListener("pointercancel",du)}
if(au>0&&!red)setInterval(function(){if(paused()||dg||Date.now()<until)return;var a=at();if(sm){if(a+1>K.length-1){settle();a=at()}go(a+1)}else go(a>=mx()?0:a+1)},Math.max(2,au)*1000);
if(sm){el.classList.add("gs-sl-anim");t[SLK]=pos(cl);requestAnimationFrame(function(){el.classList.remove("gs-sl-anim")})}
ui();el.__ui=function(){kids();if(sm){el.classList.add("gs-sl-anim");t[SLK]=pos(cl+ri(at()));requestAnimationFrame(function(){el.classList.remove("gs-sl-anim")})}ui()}}
function run(){if(ED())return;[].forEach.call(document.querySelectorAll("[data-gs-slider]"),S)}
var all=function(){[].forEach.call(document.querySelectorAll("[data-gs-slider]"),function(el){if(el.__ui)el.__ui()})};
if(document.readyState==="loading")document.addEventListener("DOMContentLoaded",run);else run();addEventListener("load",function(){run();all()});
var rt;addEventListener("resize",function(){clearTimeout(rt);rt=setTimeout(all,150)});
if(window.ResizeObserver){var ro=new ResizeObserver(function(){clearTimeout(rt);rt=setTimeout(all,150)}),obs=function(){[].forEach.call(document.querySelectorAll("[data-gs-slider]"),function(el){ro.observe(el)})};if(document.readyState==="loading")document.addEventListener("DOMContentLoaded",obs);else obs()}})();`;
  S.STYLE_ID = "gs-sl-style"; S.SCRIPT_ID = "gs-sl-js";
  S.headTags = () => `<style id="${S.STYLE_ID}">\n${S.css}\n</style>\n<script id="${S.SCRIPT_ID}">${S.RUNTIME}</script>`;
  // a page's HTML with the slider styles + script first in its <head> (once; refreshed when this file changes)
  S.withHead = (page) => {
    if (page.includes(S.headTags())) return page;
    const reS = new RegExp(`<style id="${S.STYLE_ID}">[\\s\\S]*?</style>\\s*`), reJ = new RegExp(`<script id="${S.SCRIPT_ID}">[\\s\\S]*?</script>\\s*`);
    page = page.replace(reS, "").replace(reJ, "");
    const m = /<meta\s+charset[^>]*>/i.exec(page) || /<head[^>]*>/i.exec(page), tags = S.headTags();
    return m ? page.slice(0, m.index + m[0].length) + "\n" + tags + page.slice(m.index + m[0].length) : tags + page;
  };
  return S;
});

// ---------- the AI's command line ----------
if (typeof require !== "undefined" && typeof module !== "undefined" && require.main === module) {
  const S = module.exports, [cmd, arg] = process.argv.slice(2), fs = require("fs");
  if (cmd === "slider") {
    let cfg = {}; try { cfg = arg ? JSON.parse(arg) : {}; } catch (e) { console.error("The settings aren't valid JSON: " + e.message); process.exit(2); }
    if (typeof cfg.preset === "string" && S.PRESETS[cfg.preset]) cfg = Object.assign({}, S.PRESETS[cfg.preset], cfg);
    process.stdout.write(S.html(cfg) + "\n");
    process.stderr.write("Paste this where the slider goes, then run: node /opt/gsws/gsslider.js css <that page>.html\n");
  } else if (cmd === "css" && arg) {
    if (!fs.existsSync(arg)) { console.error("No such page: " + arg); process.exit(2); }
    const before = fs.readFileSync(arg, "utf8"), after = S.withHead(before);
    if (after !== before) fs.writeFileSync(arg, after);
    console.log(after !== before ? "Slider styles added to " + arg : "Slider styles already in " + arg);
  } else {
    console.error("Usage: node /opt/gsws/gsslider.js slider '<json>'  |  node /opt/gsws/gsslider.js css <page.html>"); process.exit(2);
  }
}
