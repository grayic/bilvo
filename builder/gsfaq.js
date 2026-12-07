// Bilvo FAQ / accordion (2026-11-08: "Build it" — FAQ is block 2 of the plan in
// an internal plan). Questions that open to show their answers.
// ONE file makes it: the builder's Blocks panel loads it in the browser, the AI runs it with node, so both make the same thing.
//
// The saved page holds plain <details>/<summary> items, so it opens and closes with no script at all and every answer is
// in the page for Google. A small script (RUNTIME, in <head> once) adds "one open at a time" on the live site. In the
// builder answers open with the panel's list or the "Show all" view; nothing runs there.
// When the published site is made, the FAQ's questions and answers also go into the page as FAQPage data (ws/gsfaqld.py).
//
// AI:  node /opt/gsws/gsfaq.js faq '<json>'     → prints the FAQ's HTML (paste it where it goes)
//      node /opt/gsws/gsfaq.js css <page.html>  → puts the FAQ styles + script into that page's <head> once
// json: {"items":[{"q":"How long does it take?","a":"Most projects take two weeks."},…],"one":true,"first":true,
//        "icon":"plus","cols":1,"look":"lines","ld":true,"class":"…"}
// one: only one answer open at a time · first: the first answer starts open · icon: plus | chevron | none ·
// cols: 1 | 2 (phones always 1) · look: lines | cards · ld: FAQ data for Google and AI search.
(function (root, make) {
  const F = make();
  if (typeof module === "object" && module.exports) module.exports = F; else root.GSFaq = F;
})(typeof window !== "undefined" ? window : globalThis, function () {
  const F = {};
  const esc = (s) => String(s == null ? "" : s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
  const cls = (v) => String(v == null ? "" : v).split(/\s+/).filter((c) => /^[A-Za-z_][\w-]{0,40}$/.test(c)).slice(0, 6).join(" ");
  F.ICONS = ["plus", "chevron", "none"];
  F.LOOKS = ["lines", "cards"];
  F.defaults = { one: true, first: true, icon: "plus", cols: 1, look: "lines", ld: true, class: "",
    items: [
      ["How does it work?", "Tell us what you need, we send a clear plan and price, and we get started as soon as you say yes."],
      ["How long does it take?", "Most projects are ready in one to two weeks. We give you a firm date before we begin."],
      ["How much does it cost?", "Every project gets one fixed price up front, so there are no surprises later."],
      ["Can I make changes later?", "Yes. Small changes are always included, and bigger ones are quoted before any work starts."],
      ["How do I get in touch?", "Send us a message through the contact page and we reply within one working day."],
    ].map(([q, a]) => ({ q, a })) };
  // ready-made starts (the Blocks panel's tiles)
  F.PRESETS = {
    faq: {},
    faq2: { cols: 2, look: "cards", icon: "chevron", first: false, items: F.defaults.items.concat([{ q: "Do you work with small businesses?", a: "Most of our clients are small teams. We keep things simple and friendly." }]) },
  };
  F.clean = (c) => {
    c = c && typeof c === "object" ? c : {}; const d = F.defaults;
    let items = Array.isArray(c.items) && c.items.length ? c.items : d.items;
    items = items.slice(0, 60).map((x) => {
      x = x && typeof x === "object" ? x : { q: String(x == null ? "" : x) };
      return { q: String(x.q == null ? "" : x.q).replace(/\s+/g, " ").trim().slice(0, 300), a: String(x.a == null ? "" : x.a).trim().slice(0, 3000) };
    });
    const bool = (v, dv) => v == null ? dv : !!v;
    return { one: bool(c.one, d.one), first: bool(c.first, d.first), icon: F.ICONS.includes(c.icon) ? c.icon : d.icon, cols: +c.cols === 2 ? 2 : 1,
             look: F.LOOKS.includes(c.look) ? c.look : d.look, ld: bool(c.ld, d.ld), class: cls(c.class), items };
  };
  // an answer: plain paragraphs (a blank line starts a new one)
  const answer = (a) => (a || "Write the answer here.").split(/\n\s*\n/).map((p) => `<p>${esc(p.trim()).replace(/\n/g, "<br>")}</p>`).join("");
  F.item = (x, open) => `<details class="gs-faq-item"${open ? " open" : ""}><summary class="gs-faq-q">${esc(x.q || "A question people ask")}</summary>`
    + `<div class="gs-faq-a">${answer(x.a)}</div></details>`;
  // the FAQ's settings live on it as attributes and one CSS variable, never in its questions (they stay the owner's own)
  F.attrs = (c) => ({ "data-icon": c.icon, "data-look": c.look, "data-one": c.one ? "" : null, "data-first": c.first ? "" : null, "data-ld": c.ld ? "" : null, "data-cols": c.cols === 2 ? "2" : null, style: `--gs-faq-cols:${c.cols}` });
  const itemsOf = (el) => [...el.children].filter((x) => x.tagName === "DETAILS");
  // "first one open" is a setting on the FAQ (data-first): the page always starts with only its top question open, whatever
  // was opened while editing or moved to the top (the builder applies it on every save, see F.settle)
  F.read = (el) => {
    const st = el.getAttribute("style") || "", m = /--gs-faq-cols\s*:\s*(\d)/.exec(st);
    return F.clean({ one: el.hasAttribute("data-one"), first: el.hasAttribute("data-first"), icon: el.getAttribute("data-icon"), cols: m ? +m[1] : 1,
      look: el.getAttribute("data-look"), ld: el.hasAttribute("data-ld"), items: [{}] });
  };
  F.apply = (el, c) => {                                            // settings onto a FAQ, its questions untouched
    c = F.clean(Object.assign({}, c, { items: [{}] })); const a = F.attrs(c);
    const st = (el.getAttribute("style") || "").replace(/--gs-faq-cols\s*:[^;]*;?/g, "").trim().replace(/;$/, "");
    el.setAttribute("style", (st ? st + ";" : "") + a.style);
    ["data-icon", "data-look", "data-one", "data-first", "data-ld", "data-cols"].forEach((k) => { if (a[k] == null) el.removeAttribute(k); else el.setAttribute(k, a[k]); });
    itemsOf(el).forEach((x, i) => {                                  // first one open (or not); the others start closed
      const want = i === 0 && c.first;
      if (x.hasAttribute("data-gs-ed-open0")) x.setAttribute("data-gs-ed-open0", want ? "1" : "0");
      else if (want) x.setAttribute("open", ""); else x.removeAttribute("open");
    });
  };
  // how the page starts: the top question open when "first one open" is on, all others closed (a saved page never keeps
  // what was opened only for editing)
  F.settle = (el) => itemsOf(el).forEach((x, i) => { if (i === 0 && el.hasAttribute("data-first")) x.setAttribute("open", ""); else x.removeAttribute("open"); });
  F.html = (cfg) => {
    const c = F.clean(cfg), a = F.attrs(c);
    return `<div class="gs-faq${c.class ? " " + c.class : ""}" data-gs-faq data-gs-name="FAQ"${Object.entries(a).filter(([, v]) => v != null).map(([k, v]) => ` ${k}="${esc(v)}"`).join("")}>`
      + c.items.map((x, i) => F.item(x, i === 0 && c.first)).join("") + `</div>`;
  };
  // the looks: lowest priority (:where), so the site's CSS and the builder's edits always win
  F.css = [
    ":where(.gs-faq){display:grid;grid-template-columns:repeat(var(--gs-faq-cols,1),minmax(0,1fr));column-gap:48px;align-items:start;width:100%;interpolate-size:allow-keywords}",
    "@media (max-width:767px){:where(.gs-faq){grid-template-columns:minmax(0,1fr)}}",
    ":where(.gs-faq-item){margin:0;min-width:0}",
    ":where(.gs-faq[data-look=lines]) .gs-faq-item{border-bottom:1px solid color-mix(in srgb,currentColor 15%,transparent)}",
    ":where(.gs-faq[data-look=lines]){border-top:1px solid color-mix(in srgb,currentColor 15%,transparent)}",
    // two columns only when there is room for them (a FAQ in a narrow column of the page stacks by itself)
    ":where(.gs-faq[data-cols=\"2\"]){grid-template-columns:repeat(auto-fill,minmax(min(100%,max(300px,calc((100% - 48px) / 2))),1fr))}",
    ":where(.gs-faq[data-look=cards]){row-gap:12px;column-gap:16px}",
    ":where(.gs-faq[data-look=cards]) .gs-faq-item{padding:0 24px;border-radius:16px;background:color-mix(in srgb,currentColor 5%,transparent)}",
    ":where(.gs-faq-q){display:flex;align-items:center;justify-content:space-between;gap:24px;padding:22px 0;cursor:pointer;list-style:none;font-size:18px;line-height:1.4;font-weight:600;color:inherit}",
    ".gs-faq-q::-webkit-details-marker{display:none}",
    ":where(.gs-faq-q):focus-visible{outline:2px solid currentColor;outline-offset:4px;border-radius:4px}",
    // the icon: a plus that turns into a minus, or a chevron that turns over
    ":where(.gs-faq-q)::after{content:\"\";flex:none;width:14px;height:14px;transition:transform .3s,background-size .3s}",
    ":where(.gs-faq[data-icon=plus]) .gs-faq-q::after{background:linear-gradient(currentColor,currentColor) center/100% 1.6px no-repeat,linear-gradient(currentColor,currentColor) center/1.6px 100% no-repeat}",
    ":where(.gs-faq[data-icon=plus]) .gs-faq-item[open]>.gs-faq-q::after{background-size:100% 1.6px,1.6px 0}",
    ":where(.gs-faq[data-icon=chevron]) .gs-faq-q::after{width:8px;height:8px;margin:0 3px 4px;border-right:1.6px solid;border-bottom:1.6px solid;transform:rotate(45deg)}",
    ":where(.gs-faq[data-icon=chevron]) .gs-faq-item[open]>.gs-faq-q::after{transform:translate(0,4px) rotate(-135deg)}",
    ":where(.gs-faq[data-icon=none]) .gs-faq-q::after{display:none}",
    ":where(.gs-faq-a){padding:0 38px 24px 0;font-size:16px;line-height:1.65;opacity:.78}",
    ":where(.gs-faq[data-icon=none]) .gs-faq-a{padding-right:0}",
    ":where(.gs-faq-a)>*{margin:0 0 .8em}:where(.gs-faq-a)>:last-child{margin-bottom:0}",
    ".gs-faq-a,.gs-faq-a p{color:inherit}",
    "@media (max-width:640px){:where(.gs-faq-a){padding-right:0}:where(.gs-faq-q){font-size:17px;padding:18px 0}:where(.gs-faq[data-look=cards]) .gs-faq-item{padding:0 18px}}",
    // opening glides where the browser can (newer Chrome); elsewhere it simply opens
    ".gs-faq-item::details-content{block-size:0;overflow-y:clip;transition:block-size .3s ease,content-visibility .3s allow-discrete}",
    ".gs-faq-item[open]::details-content{block-size:auto}",
    "@media (prefers-reduced-motion:reduce){.gs-faq-item::details-content,:where(.gs-faq-q)::after{transition:none}}",
    "@media print{.gs-faq-item::details-content{block-size:auto;content-visibility:visible}}",
  ].join("\n");
  // the live page: one open at a time, and a link to #an-item-id opens it
  F.RUNTIME = `(function(){var ED=function(){return document.documentElement.hasAttribute("data-gs-ed-on")||/[?&]edit=1/.test(location.search)};
document.addEventListener("toggle",function(e){var d=e.target;if(ED()||!d||d.tagName!=="DETAILS"||!d.open)return;var f=d.parentElement;
if(!f||!f.hasAttribute("data-gs-faq")||!f.hasAttribute("data-one"))return;[].forEach.call(f.children,function(x){if(x!==d&&x.tagName==="DETAILS"&&x.open)x.open=false})},true);
function hash(){if(ED()||!location.hash)return;var id;try{id=decodeURIComponent(location.hash.slice(1))}catch(e){return}var el=id&&document.getElementById(id);
if(el&&el.tagName==="DETAILS"&&el.parentElement&&el.parentElement.hasAttribute("data-gs-faq"))el.open=true}
if(document.readyState==="loading")document.addEventListener("DOMContentLoaded",hash);else hash();addEventListener("hashchange",hash)})();`;
  F.STYLE_ID = "gs-faq-style"; F.SCRIPT_ID = "gs-faq-js";
  F.headTags = () => `<style id="${F.STYLE_ID}">\n${F.css}\n</style>\n<script id="${F.SCRIPT_ID}">${F.RUNTIME}</script>`;
  // a page's HTML with the FAQ styles + script first in its <head> (once; refreshed when this file changes)
  F.withHead = (page) => {
    if (page.includes(F.headTags())) return page;
    const reS = new RegExp(`<style id="${F.STYLE_ID}">[\\s\\S]*?</style>\\s*`), reJ = new RegExp(`<script id="${F.SCRIPT_ID}">[\\s\\S]*?</script>\\s*`);
    page = page.replace(reS, "").replace(reJ, "");
    const m = /<meta\s+charset[^>]*>/i.exec(page) || /<head[^>]*>/i.exec(page), tags = F.headTags();
    return m ? page.slice(0, m.index + m[0].length) + "\n" + tags + page.slice(m.index + m[0].length) : tags + page;
  };
  return F;
});

// ---------- the AI's command line ----------
if (typeof require !== "undefined" && typeof module !== "undefined" && require.main === module) {
  const F = module.exports, [cmd, arg] = process.argv.slice(2), fs = require("fs");
  if (cmd === "faq") {
    let cfg = {}; try { cfg = arg ? JSON.parse(arg) : {}; } catch (e) { console.error("The settings aren't valid JSON: " + e.message); process.exit(2); }
    if (typeof cfg.preset === "string" && F.PRESETS[cfg.preset]) cfg = Object.assign({}, F.PRESETS[cfg.preset], cfg);
    process.stdout.write(F.html(cfg) + "\n");
    process.stderr.write("Paste this where the FAQ goes, then run: node /opt/gsws/gsfaq.js css <that page>.html\n");
  } else if (cmd === "css" && arg) {
    if (!fs.existsSync(arg)) { console.error("No such page: " + arg); process.exit(2); }
    const before = fs.readFileSync(arg, "utf8"), after = F.withHead(before);
    if (after !== before) fs.writeFileSync(arg, after);
    console.log(after !== before ? "FAQ styles added to " + arg : "FAQ styles already in " + arg);
  } else {
    console.error("Usage: node /opt/gsws/gsfaq.js faq '<json>'  |  node /opt/gsws/gsfaq.js css <page.html>"); process.exit(2);
  }
}
