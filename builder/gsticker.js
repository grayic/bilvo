// Bilvo item ticker (2026-11-07: "user may not always want text in ticker. They might want images, different cards and
// many more things"). A row of REAL page items — words, pictures, logos, cards, anything — that loops forever on the live site.
// ONE file makes it: the builder's Blocks panel loads it in the browser, the AI runs it with node, so both make the same thing.
//
// The saved page holds one set of items, plain and editable (click any item in the builder and change it like anything
// else). On the live site a tiny script (RUNTIME, put in <head> once) copies the items to fill the band and loops them on
// the compositor; no script → a still row. The builder shows it still; the panel's Play shows the motion there too.
//
// AI:  node /opt/gsws/gsticker.js ticker '<json>'     → prints the ticker's HTML (paste it where the band goes)
//      node /opt/gsws/gsticker.js css <page.html>     → puts the ticker styles + script into that page's <head> once
// json: {"items":[{"type":"text","text":"Fast setup"},{"type":"image","src":"assets/a.webp","alt":"…"},
//        {"type":"logo","src":"assets/logo-acme.svg","alt":"Acme"},{"type":"card","title":"“Loved it”","text":"Sara, London"}],
//        "dir":"left","speed":60,"gap":40,"height":56,"pause":true,"fade":true,"mono":false,"sep":"✦","class":"…"}
// dir: left right up down · speed: px a second (10–400) · gap: px between items · height: picture/logo height in px ·
// fade: soft edges on/off, fadeSize: how far in they fade, % of the band (2–45), fadeStrength: how much the very edge
// fades, % (10–100; 100 = fully, the default). The edges fade into whatever is behind the band (a tester 2026-11-18).
(function (root, make) {
  const T = make();
  if (typeof module === "object" && module.exports) module.exports = T; else root.GSTicker = T;
})(typeof window !== "undefined" ? window : globalThis, function () {
  const T = {};
  const esc = (s) => String(s == null ? "" : s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
  const cls = (v) => String(v == null ? "" : v).split(/\s+/).filter((c) => /^[A-Za-z_][\w-]{0,40}$/.test(c)).slice(0, 6).join(" ");
  const num = (v, d, lo, hi) => { const n = parseFloat(v); return isFinite(n) ? Math.max(lo, Math.min(hi, Math.round(n))) : d; };
  const src = (v) => { v = String(v == null ? "" : v).trim(); return /^(javascript|vbscript):/i.test(v) || /^data:(?!image\/)/i.test(v) ? "" : v.slice(0, 2000); };
  T.DIRS = ["left", "right", "up", "down"];
  T.SEPS = ["", "✦", "•", "·", "★", "◆", "—", "/", "|"];
  T.TYPES = ["text", "image", "logo", "card", "icon"];
  // a stand-in picture / logo until the owner picks theirs (plain SVG, works offline)
  T.placeholder = (kind, n) => {
    const svg = kind === "logo"
      ? `<svg xmlns="http://www.w3.org/2000/svg" width="160" height="48" viewBox="0 0 160 48"><rect x="2" y="12" width="24" height="24" rx="7" fill="#9ca3af"/><text x="36" y="31" font-family="Arial,Helvetica,sans-serif" font-size="18" font-weight="700" fill="#9ca3af">Logo ${n || ""}</text></svg>`
      : `<svg xmlns="http://www.w3.org/2000/svg" width="480" height="320" viewBox="0 0 480 320"><rect width="480" height="320" fill="#e5e7eb"/><circle cx="170" cy="120" r="30" fill="#cbd2da"/><path d="M60 270l120-110 80 70 60-45 100 85z" fill="#cbd2da"/></svg>`;
    return "data:image/svg+xml;charset=utf-8," + encodeURIComponent(svg);
  };
  T.defaults = { dir: "left", speed: 60, gap: 40, height: 56, pause: true, fade: true, fadeSize: 10, mono: false, sep: "✦", class: "",
    items: [{ type: "text", text: "Your first phrase" }, { type: "text", text: "a second one" }, { type: "text", text: "and a third" }] };
  // ready-made starts (the Blocks panel's tiles)
  T.PRESETS = {
    words: {},
    logos: { gap: 64, height: 40, mono: true, sep: "", items: [1, 2, 3, 4, 5, 6].map((n) => ({ type: "logo", src: "", alt: "Logo " + n, n })) },
    images: { gap: 16, height: 220, sep: "", fade: false, items: [1, 2, 3, 4, 5].map(() => ({ type: "image", src: "", alt: "" })) },
    cards: { gap: 20, speed: 40, sep: "", items: [["“The easiest decision we made all year.”", "Sara M. · Founder"], ["“Set up in an afternoon, results in a week.”", "James T. · Owner"],
      ["“Friendly, fast and they actually listen.”", "Priya K. · Director"], ["“We'd recommend them to anyone.”", "Tom R. · Manager"]].map(([t, s]) => ({ type: "card", title: t, text: s })) },
  };
  T.clean = (c) => {
    c = c && typeof c === "object" ? c : {}; const d = T.defaults;
    let items = Array.isArray(c.items) && c.items.length ? c.items : d.items;
    items = items.slice(0, 40).map((x, i) => {
      x = x && typeof x === "object" ? x : { type: "text", text: String(x == null ? "" : x) };
      const type = T.TYPES.includes(x.type) ? x.type : "text";
      return { type, text: String(x.text == null ? "" : x.text).slice(0, 300), title: String(x.title == null ? "" : x.title).slice(0, 200),
               src: src(x.src), alt: String(x.alt == null ? "" : x.alt).slice(0, 160), n: x.n || i + 1 };
    });
    return { dir: T.DIRS.includes(c.dir) ? c.dir : d.dir, speed: num(c.speed, d.speed, 10, 400), gap: num(c.gap, d.gap, 0, 200), height: num(c.height, d.height, 12, 600),
             pause: c.pause == null ? d.pause : !!c.pause, fade: c.fade == null ? d.fade : !!c.fade, fadeSize: num(c.fadeSize, d.fadeSize, 2, 45), fadeStrength: num(c.fadeStrength, 100, 10, 100), mono: !!c.mono,
             sep: T.SEPS.includes(c.sep) ? c.sep : d.sep, class: cls(c.class), items };
  };
  T.item = (x) => {
    if (x.type === "image") return `<img class="gs-mq-img" src="${esc(x.src || T.placeholder("image"))}" alt="${esc(x.alt)}" loading="lazy" decoding="async">`;
    if (x.type === "logo") return `<img class="gs-mq-logo" src="${esc(x.src || T.placeholder("logo", x.n))}" alt="${esc(x.alt || "Logo")}" loading="lazy" decoding="async">`;
    if (x.type === "card") return `<div class="gs-mq-card">${x.src ? `<img class="gs-mq-card-img" src="${esc(x.src)}" alt="${esc(x.alt)}" loading="lazy">` : ""}<p class="gs-mq-card-t">${esc(x.title || "Card title")}</p>${x.text ? `<p class="gs-mq-card-s">${esc(x.text)}</p>` : ""}</div>`;
    if (x.type === "icon") return `<svg class="gs-mq-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 3.5l2.6 5.3 5.9.9-4.3 4.1 1 5.8-5.2-2.7-5.2 2.7 1-5.8-4.3-4.1 5.9-.9z"/></svg>`;
    return `<span class="gs-mq-text">${esc(x.text || "Words")}</span>`;
  };
  // the band's settings live on it as attributes and CSS variables, never in its items (they stay the owner's own)
  T.attrs = (c) => {
    const st = [`--gs-mq-gap:${c.gap}px`, `--gs-mq-h:${c.height}px`, `--gs-mq-sep:${c.sep ? JSON.stringify(c.sep) : "none"}`, `--gs-mq-fade:${c.fadeSize}%`].concat(c.fadeStrength < 100 ? [`--gs-mq-fe:${(1 - c.fadeStrength / 100).toFixed(2)}`] : []).join(";");
    return { "data-dir": c.dir, "data-speed": String(c.speed), "data-pause": c.pause ? "" : null, "data-fade": c.fade ? "" : null, "data-mono": c.mono ? "" : null, style: st };
  };
  T.read = (el) => {                                                // the settings back from a band on the page
    const g = (k) => el.getAttribute(k), st = el.getAttribute("style") || "", v = (n) => { const m = new RegExp("--gs-mq-" + n + "\\s*:\\s*([^;]+)").exec(st); return m ? m[1].trim() : ""; };
    let sep = v("sep"); try { sep = sep && sep !== "none" ? JSON.parse(sep) : ""; } catch (e) { sep = ""; }
    return T.clean({ dir: g("data-dir"), speed: g("data-speed"), gap: v("gap"), height: v("h"), pause: el.hasAttribute("data-pause"), fade: el.hasAttribute("data-fade"), fadeSize: v("fade") || null, fadeStrength: v("fe") ? Math.round((1 - parseFloat(v("fe"))) * 100) : null, mono: el.hasAttribute("data-mono"), sep, items: [{}] });
  };
  T.apply = (el, c) => {                                            // settings onto a band, its items untouched
    const a = T.attrs(T.clean(Object.assign({}, c, { items: [{}] })));
    let st = (el.getAttribute("style") || "").replace(/--gs-mq-(gap|h|sep|fade|fe)\s*:[^;]*;?/g, "").trim().replace(/;$/, "");
    el.setAttribute("style", (st ? st + ";" : "") + a.style);
    ["data-dir", "data-speed", "data-pause", "data-fade", "data-mono"].forEach((k) => { if (a[k] == null) el.removeAttribute(k); else el.setAttribute(k, a[k]); });
  };
  T.html = (cfg) => {
    const c = T.clean(cfg), a = T.attrs(c);
    return `<div class="gs-mq${c.class ? " " + c.class : ""}" data-gs-ticker data-gs-name="Ticker"${Object.entries(a).filter(([, v]) => v != null).map(([k, v]) => ` ${k}="${esc(v)}"`).join("")}>`
      + `<div class="gs-mq-track">${c.items.map(T.item).join("")}</div></div>`;
  };
  // the looks: lowest priority (:where), so the site's CSS and the builder's edits always win
  T.css = [
    ":where(.gs-mq){position:relative;overflow:hidden;width:100%;padding:12px 0;direction:ltr}",
    ":where(.gs-mq-track){display:flex;align-items:center;width:max-content;direction:ltr}",          // right-to-left pages: the loop still starts at the left edge
    ":where(.gs-mq-track)>*{unicode-bidi:plaintext}",
    ":where(.gs-mq-track)>*{flex:none}",
    // the Gap (QA 2026-11-22 B3: "Gap 126 px but the pictures touch"): it was each item's margin at zero weight, so any site
    // reset (*{margin:0}, img{margin:0}) after it took it away. Now the track's own gap + the same space after the last item
    // (moving the track by half then loops with no seam), at class weight: a site's resets never reach it
    ".gs-mq-track{gap:var(--gs-mq-gap,40px);padding-inline-end:var(--gs-mq-gap,40px)}",
    ".gs-mq-track>[hidden]{display:none!important}",                  // the eye in Layers hides an item (items are display:block)
    ":where(.gs-mq[data-dir=up],.gs-mq[data-dir=down]){height:var(--gs-mq-vh,420px)}",
    ":where(.gs-mq[data-dir=up],.gs-mq[data-dir=down]) .gs-mq-track{flex-direction:column;width:100%}",
    ".gs-mq:is([data-dir=up],[data-dir=down])>.gs-mq-track{padding-inline-end:0;padding-block-end:var(--gs-mq-gap,40px)}",
    ":where(.gs-mq-text){display:inline-flex;align-items:center;gap:var(--gs-mq-gap,40px);font-size:28px;font-weight:600;white-space:nowrap;line-height:1.2}",
    ":where(.gs-mq-text)::after{content:var(--gs-mq-sep,none);opacity:.6;font-size:.8em}",
    ":where(.gs-mq-img){display:block;height:var(--gs-mq-h,220px);width:auto;max-width:none;border-radius:14px;object-fit:cover}",
    ":where(.gs-mq-logo){display:block;height:var(--gs-mq-h,40px);width:auto;max-width:none;object-fit:contain}",
    // the band's Picture / Logo size beats the site's general picture rules (img{height:auto}, img{max-width:100%}: 61 of our 102
    // templates have one, so the size field did nothing there — tester 2026-11-24); a size set on one item in the builder still wins
    ".gs-mq .gs-mq-img{height:var(--gs-mq-h,220px);width:auto;max-width:none}",
    ".gs-mq .gs-mq-logo{height:var(--gs-mq-h,40px);width:auto;max-width:none}",
    ":where(.gs-mq[data-mono]) .gs-mq-logo{filter:grayscale(1);opacity:.7;transition:filter .2s,opacity .2s}",
    ":where(.gs-mq[data-mono]) .gs-mq-logo:hover{filter:none;opacity:1}",
    ":where(.gs-mq-icon){display:block;width:32px;height:32px}",
    ":where(.gs-mq-card){width:300px;box-sizing:border-box;padding:22px 24px;border-radius:16px;border:1px solid color-mix(in srgb,currentColor 12%,transparent);background:color-mix(in srgb,currentColor 4%,transparent);white-space:normal}",
    ":where(.gs-mq-card-img){display:block;width:100%;height:150px;object-fit:cover;border-radius:10px;margin:0 0 14px}",
    ":where(.gs-mq-card-t){margin:0 0 10px;font-size:17px;line-height:1.45;font-weight:500}",
    ":where(.gs-mq-card-s){margin:0;font-size:14px;opacity:.65}",
    ":where(.gs-mq[data-fade]){-webkit-mask-image:linear-gradient(90deg,rgb(0 0 0/var(--gs-mq-fe,0)),#000 var(--gs-mq-fade,10%),#000 calc(100% - var(--gs-mq-fade,10%)),rgb(0 0 0/var(--gs-mq-fe,0)));mask-image:linear-gradient(90deg,rgb(0 0 0/var(--gs-mq-fe,0)),#000 var(--gs-mq-fade,10%),#000 calc(100% - var(--gs-mq-fade,10%)),rgb(0 0 0/var(--gs-mq-fe,0)))}",
    ":where(.gs-mq[data-fade][data-dir=up],.gs-mq[data-fade][data-dir=down]){-webkit-mask-image:linear-gradient(180deg,rgb(0 0 0/var(--gs-mq-fe,0)),#000 var(--gs-mq-fade,10%),#000 calc(100% - var(--gs-mq-fade,10%)),rgb(0 0 0/var(--gs-mq-fe,0)));mask-image:linear-gradient(180deg,rgb(0 0 0/var(--gs-mq-fe,0)),#000 var(--gs-mq-fade,10%),#000 calc(100% - var(--gs-mq-fade,10%)),rgb(0 0 0/var(--gs-mq-fe,0)))}",
    // the loop (the script marks .gs-mq-on once the items fill the band twice; reduced motion: still)
    "@keyframes gs-mq-x{to{transform:translate3d(-50%,0,0)}}@keyframes gs-mq-y{to{transform:translate3d(0,-50%,0)}}",
    ".gs-mq-on>.gs-mq-track,[data-gs-ed-play]>.gs-mq-track{animation:gs-mq-x var(--gs-mq-dur,30s) linear infinite;will-change:transform}",
    ".gs-mq-on:is([data-dir=up],[data-dir=down])>.gs-mq-track,[data-gs-ed-play]:is([data-dir=up],[data-dir=down])>.gs-mq-track{animation-name:gs-mq-y}",
    ".gs-mq-on:is([data-dir=right],[data-dir=down])>.gs-mq-track,[data-gs-ed-play]:is([data-dir=right],[data-dir=down])>.gs-mq-track{animation-direction:reverse}",
    "@media (hover:hover){.gs-mq-on[data-pause]:hover>.gs-mq-track{animation-play-state:paused}}",
    "@media (prefers-reduced-motion:reduce){.gs-mq-on>.gs-mq-track{animation:none}}",
  ].join("\n");
  // copy the items until one half of the track is at least as long as the band, then the whole set once more: moving the
  // track by exactly half loops with no seam. mark: the attribute copies get (the builder's own copies vanish on save).
  T.loop = (el, mark, dur) => {
    const t = el.querySelector(":scope > .gs-mq-track"); if (!t) return false;
    t.querySelectorAll(":scope > [" + mark + "]").forEach((x) => x.remove());
    const own = [...t.children]; if (!own.length) return false;
    const v = /^(up|down)$/.test(el.getAttribute("data-dir") || ""), len = () => v ? t.scrollHeight : t.scrollWidth, box = v ? el.clientHeight : el.clientWidth;
    const one = len(); if (!one) return false;
    const strip = (c) => { [c, ...c.querySelectorAll("*")].forEach((n) => { n.removeAttribute("contenteditable"); [...n.attributes].forEach((a) => { if (a.name.startsWith("data-gs-ed-") || a.name === "data-gs-id") n.removeAttribute(a.name); }); }); c.setAttribute(mark, ""); c.setAttribute("aria-hidden", "true"); return c; };
    const copy = () => own.forEach((x) => t.appendChild(strip(x.cloneNode(true))));
    let n = 1; while (one * n < box && n < 30) { copy(); n++; }
    const half = [...t.children]; half.forEach((x) => t.appendChild(strip(x.cloneNode(true))));
    const sp = parseFloat(el.getAttribute("data-speed")) || 60;
    const d = Math.max(2, (one * n) / sp).toFixed(2) + "s";
    if (dur) dur(d); else el.style.setProperty("--gs-mq-dur", d);
    return true;
  };
  T.RUNTIME = `(function(){var ED=function(){return document.documentElement.hasAttribute("data-gs-ed-on")||/[?&]edit=1/.test(location.search)};function L(el){if(ED())return;var t=el.querySelector(":scope > .gs-mq-track");if(!t)return;[].forEach.call(t.querySelectorAll(":scope > [data-gs-mq-copy]"),function(x){x.remove()});
[].slice.call(el.children).forEach(function(c){if(c!==t&&!/^(SCRIPT|STYLE)$/.test(c.tagName))t.appendChild(c)});
var own=[].slice.call(t.children);if(!own.length)return;if(window.matchMedia&&matchMedia("(prefers-reduced-motion: reduce)").matches){el.classList.remove("gs-mq-on");return}
if(!el.__img){el.__img=1;[].forEach.call(t.querySelectorAll("img"),function(im){if(!im.complete){im.loading="eager";im.addEventListener("load",function(){clearTimeout(el.__rt);el.__rt=setTimeout(function(){L(el)},60)},{once:true})}})}var v=/^(up|down)$/.test(el.getAttribute("data-dir")||""),len=function(){return v?t.scrollHeight:t.scrollWidth},box=v?el.clientHeight:el.clientWidth,one=len();if(!one||!box)return;
var cp=function(x){var c=x.cloneNode(true);c.setAttribute("data-gs-mq-copy","");c.setAttribute("aria-hidden","true");[].forEach.call(c.querySelectorAll("a,button,input"),function(a){a.tabIndex=-1});t.appendChild(c)};
var n=1;while(one*n<box&&n<30){own.forEach(cp);n++}[].slice.call(t.children).forEach(cp);
el.style.setProperty("--gs-mq-dur",Math.max(2,one*n/(parseFloat(el.getAttribute("data-speed"))||60)).toFixed(2)+"s");el.classList.add("gs-mq-on");el.__w=v?el.clientHeight:box}
function run(){if(ED())return;[].forEach.call(document.querySelectorAll("[data-gs-ticker]"),L)}
if(document.readyState==="loading")document.addEventListener("DOMContentLoaded",run);else run();addEventListener("load",run);if(document.fonts&&document.fonts.ready)document.fonts.ready.then(run);
var rt,chk=function(){clearTimeout(rt);rt=setTimeout(function(){[].forEach.call(document.querySelectorAll("[data-gs-ticker]"),function(el){var v=/^(up|down)$/.test(el.getAttribute("data-dir")||"");if((v?el.clientHeight:el.clientWidth)!==el.__w)L(el)})},150)};
addEventListener("resize",chk);if(window.ResizeObserver){var ro=new ResizeObserver(chk),obs=function(){[].forEach.call(document.querySelectorAll("[data-gs-ticker]"),function(el){if(!el.__ro){el.__ro=1;ro.observe(el)}})};if(document.readyState==="loading")document.addEventListener("DOMContentLoaded",obs);else obs()}})();`;
  T.STYLE_ID = "gs-mq-style"; T.SCRIPT_ID = "gs-mq-js";
  T.headTags = () => `<style id="${T.STYLE_ID}">\n${T.css}\n</style>\n<script id="${T.SCRIPT_ID}">${T.RUNTIME}</script>`;
  // a page's HTML with the ticker styles + script first in its <head> (once; refreshed when this file changes)
  T.withHead = (page) => {
    if (page.includes(T.headTags())) return page;                  // already there and up to date
    const reS = new RegExp(`<style id="${T.STYLE_ID}">[\\s\\S]*?</style>\\s*`), reJ = new RegExp(`<script id="${T.SCRIPT_ID}">[\\s\\S]*?</script>\\s*`);
    page = page.replace(reS, "").replace(reJ, "");
    const m = /<meta\s+charset[^>]*>/i.exec(page) || /<head[^>]*>/i.exec(page), tags = T.headTags();   // after the charset (first 1024 bytes)
    return m ? page.slice(0, m.index + m[0].length) + "\n" + tags + page.slice(m.index + m[0].length) : tags + page;
  };
  return T;
});

// ---------- the AI's command line ----------
if (typeof require !== "undefined" && typeof module !== "undefined" && require.main === module) {
  const T = module.exports, [cmd, arg] = process.argv.slice(2), fs = require("fs");
  if (cmd === "ticker") {
    let cfg = {}; try { cfg = arg ? JSON.parse(arg) : {}; } catch (e) { console.error("The settings aren't valid JSON: " + e.message); process.exit(2); }
    if (typeof cfg.preset === "string" && T.PRESETS[cfg.preset]) cfg = Object.assign({}, T.PRESETS[cfg.preset], cfg);
    process.stdout.write(T.html(cfg) + "\n");
    process.stderr.write("Paste this where the band goes, then run: node /opt/gsws/gsticker.js css <that page>.html\n");
  } else if (cmd === "css" && arg) {
    // one page, or many in one go (publish refreshes every ticker page with a single node start: review 2026-11-22)
    const pages = process.argv.slice(3); let bad = 0;
    for (const pg of pages) {
      if (!fs.existsSync(pg)) { console.error("No such page: " + pg); bad = 1; continue; }
      const before = fs.readFileSync(pg, "utf8"), after = T.withHead(before);
      if (after !== before) fs.writeFileSync(pg, after);
      console.log(after !== before ? "Ticker styles added to " + pg : "Ticker styles already in " + pg);
    }
    if (bad && pages.length === 1) process.exit(2);
  } else {
    console.error("Usage: node /opt/gsws/gsticker.js ticker '<json>'  |  node /opt/gsws/gsticker.js css <page.html>"); process.exit(2);
  }
}
