// Bilvo popups (2026-11-10: "We need to create a dedicated overlay building system, otherwise how do we control this
// kind of video popups?"). A popup is a box over the page with a dimmed backdrop: a video, a sign-up, an offer, any content.
// ONE file makes it: the builder's Blocks panel loads it in the browser, the AI runs it with node, so both make the same thing.
//
// The popup lives at the end of the page, hidden. Anything that links to "#pop-<name>" opens it (a button, a link, a picture),
// so a button opens a popup by setting its link to the popup in the builder. It closes with its ✕, a click on the backdrop or
// Esc; a video inside stops when it closes. It can also open by itself after some seconds (once per visitor if wanted).
// In the builder the popup shows while it (or something in it) is picked, so it is edited like any other part.
//
// AI:  node /opt/gsws/gspopup.js popup '<json>'   → prints the popup's HTML (paste it right before </body>)
//      node /opt/gsws/gspopup.js css <page.html>  → puts the popup styles + script into that page's <head> once
// json: {"name":"Video","preset":"video" | "message","size":"sm"|"md"|"lg"|"full","shade":"dark"|"light"|"blur",
//        "auto":0,"once":true,"video":{…gsvideo settings…},"html":"<h2>…</h2><p>…</p>" (your own content),"class":"…"}
// A button opens it with href="#pop-<name>" (the popup's id is printed with it).
(function (root, make) {
  const P = make();
  if (typeof module === "object" && module.exports) module.exports = P; else root.GSPopup = P;
})(typeof window !== "undefined" ? window : globalThis, function () {
  const P = {};
  const esc = (s) => String(s == null ? "" : s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
  const cls = (v) => String(v == null ? "" : v).split(/\s+/).filter((c) => /^[A-Za-z_][\w-]{0,40}$/.test(c)).slice(0, 6).join(" ");
  P.SIZES = ["sm", "md", "lg", "full"];
  P.SHADES = ["dark", "light", "blur"];
  P.slug = (n) => "pop-" + (String(n || "popup").toLowerCase().normalize("NFKD").replace(/[^\w\s-]/g, "").trim().replace(/[\s_]+/g, "-").replace(/-+/g, "-").slice(0, 30) || "popup");
  P.defaults = { name: "Popup", size: "md", shade: "dark", auto: 0, once: true, class: "" };
  P.PRESETS = {
    message: { name: "Popup", size: "md" },
    video: { name: "Video", size: "lg", video: { url: "", ratio: "16/9" } },
  };
  P.clean = (c) => {
    c = c && typeof c === "object" ? c : {}; const d = P.defaults; const a = Math.round(+c.auto);
    return { name: String(c.name || d.name).replace(/\s+/g, " ").trim().slice(0, 40) || d.name, size: P.SIZES.includes(c.size) ? c.size : d.size,
             shade: P.SHADES.includes(c.shade) ? c.shade : d.shade, auto: isNaN(a) ? 0 : Math.max(0, Math.min(120, a)), once: c.once == null ? d.once : !!c.once, class: cls(c.class) };
  };
  const X = '<svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>';
  P.body = (cfg, VideoMaker) => {
    if (cfg.video && VideoMaker) return VideoMaker.html(Object.assign({ autoplay: false }, cfg.video));
    if (typeof cfg.html === "string" && cfg.html.trim()) return cfg.html;      // the AI's own content (the page's own styles)
    return `<h2 class="gs-pop-t">${esc(cfg.title || "A short headline")}</h2><p class="gs-pop-p">${esc(cfg.text || "One or two sentences that say why this matters.")}</p>`
      + `<a class="gs-pop-btn" href="${esc(cfg.href || "#")}">${esc(cfg.button || "Get started")}</a>`;
  };
  P.attrs = (c, id) => ({ id, "data-gs-name": "Popup: " + c.name, role: "dialog", "aria-modal": "true", "aria-label": c.name,
    "data-size": c.size, "data-shade": c.shade, "data-auto": c.auto ? String(c.auto) : null, "data-once": c.auto && c.once ? "" : null });
  P.html = (cfg, VideoMaker, taken) => {
    const c = P.clean(cfg); let id = P.slug(c.name), k = 2;
    while (taken && taken(id)) id = P.slug(c.name) + "-" + k++;
    const a = P.attrs(c, id), video = !!(cfg && cfg.video);
    return `<div class="gs-pop${video ? " gs-pop--video" : ""}${c.class ? " " + c.class : ""}" data-gs-pop${Object.entries(a).filter(([, v]) => v != null).map(([k_, v]) => ` ${k_}="${esc(v)}"`).join("")}>`
      + `<div class="gs-pop-bg" data-gs-pop-close></div><div class="gs-pop-box"><button type="button" class="gs-pop-x" data-gs-pop-close aria-label="Close">${X}</button>`
      + `<div class="gs-pop-body">${P.body(cfg || {}, VideoMaker)}</div></div></div>`;
  };
  P.read = (el) => P.clean({ name: (el.getAttribute("aria-label") || "").trim() || "Popup", size: el.getAttribute("data-size"), shade: el.getAttribute("data-shade"),
    auto: el.getAttribute("data-auto"), once: el.hasAttribute("data-once") || !el.hasAttribute("data-auto") });
  P.apply = (el, cfg) => {                                            // settings onto a popup, its content untouched (its id stays: links point at it)
    const c = P.clean(cfg), a = P.attrs(c, el.id);
    ["data-gs-name", "aria-label", "data-size", "data-shade", "data-auto", "data-once"].forEach((k) => { if (a[k] == null) el.removeAttribute(k); else el.setAttribute(k, a[k]); });
  };
  // the looks: lowest priority (:where), so the site's CSS and the builder's edits always win
  P.css = [
    ":where(.gs-pop){position:fixed;inset:0;z-index:2147483000;display:none;align-items:center;justify-content:center;padding:24px}",
    ".gs-pop.is-open,.gs-pop[data-gs-ed-popopen]{display:flex}",
    ":where(.gs-pop-bg){position:absolute;inset:0;background:rgba(8,9,14,.62)}",
    ":where(.gs-pop[data-shade=light]) .gs-pop-bg{background:rgba(255,255,255,.72)}",
    ":where(.gs-pop[data-shade=blur]) .gs-pop-bg{background:rgba(8,9,14,.35);-webkit-backdrop-filter:blur(10px);backdrop-filter:blur(10px)}",
    ":where(.gs-pop-box){position:relative;width:100%;max-width:560px;max-height:calc(100vh - 48px);overflow:auto;border-radius:20px;background:#fff;color:#111;box-shadow:0 30px 80px rgba(0,0,0,.35)}",
    ":where(.gs-pop[data-size=sm]) .gs-pop-box{max-width:420px}",
    ":where(.gs-pop[data-size=lg]) .gs-pop-box{max-width:960px}",
    ":where(.gs-pop[data-size=full]) .gs-pop-box{max-width:none;height:100%;max-height:none;border-radius:0}",
    ":where(.gs-pop[data-size=full]){padding:0}",
    ":where(.gs-pop-body){padding:36px}",
    ":where(.gs-pop--video) .gs-pop-box{background:#000;overflow:visible}:where(.gs-pop--video) .gs-pop-body{padding:0}",
    ":where(.gs-pop--video) .gs-pop-x{top:-44px;right:0;color:#fff;background:rgba(255,255,255,.14)}",
    ":where(.gs-pop-x){position:absolute;top:12px;right:12px;z-index:2;width:36px;height:36px;border:0;border-radius:50%;display:grid;place-items:center;cursor:pointer;color:inherit;background:rgba(0,0,0,.06)}",
    ":where(.gs-pop-x):focus-visible{outline:2px solid currentColor;outline-offset:2px}",
    ":where(.gs-pop-t){margin:0 0 10px;font-size:26px;line-height:1.2}",
    ":where(.gs-pop-p){margin:0 0 22px;font-size:16px;line-height:1.6;opacity:.75}",
    ":where(.gs-pop-btn){display:inline-block;padding:12px 20px;border-radius:12px;background:#111;color:#fff;text-decoration:none;font-weight:600}",
    "html.gs-pop-lock{overflow:hidden}",
    "@media (prefers-reduced-motion:no-preference){.gs-pop.is-open .gs-pop-box{animation:gs-pop-in .28s cubic-bezier(.2,.8,.2,1)}.gs-pop.is-open .gs-pop-bg{animation:gs-pop-fade .2s ease}}",
    "@keyframes gs-pop-in{from{opacity:0;transform:translateY(12px) scale(.98)}}@keyframes gs-pop-fade{from{opacity:0}}",
    "@media (max-width:640px){:where(.gs-pop){padding:12px}:where(.gs-pop-body){padding:26px 22px}:where(.gs-pop--video) .gs-pop-x{top:-42px}}",
  ].join("\n");
  // the live page: links to #pop-… open their popup; ✕, the backdrop and Esc close it; a video inside stops on close
  P.RUNTIME = `(function(){var ED=function(){return document.documentElement.hasAttribute("data-gs-ed-on")||/[?&]edit=1/.test(location.search)};
var last=null,keep={};
function pop(id){var el=id&&document.getElementById(id);return el&&el.hasAttribute("data-gs-pop")?el:null}
function open(el){if(!el||el.classList.contains("is-open"))return;last=document.activeElement;
[].forEach.call(el.querySelectorAll("[data-gs-video]"),function(v){if(!(v.id in keep)){v.id=v.id||"gsv-"+Math.random().toString(36).slice(2,8);keep[v.id]=v.innerHTML}});
el.classList.add("is-open");document.documentElement.classList.add("gs-pop-lock");
var v=el.querySelector("[data-gs-video]");if(v){var f=v.querySelector("video");if(f){try{f.play()}catch(e){}}else if(window.GSVideoPlay)window.GSVideoPlay(v,false)}
var x=el.querySelector("[data-gs-pop-close].gs-pop-x");if(x)setTimeout(function(){try{x.focus()}catch(e){}},30)}
function close(el){if(!el||!el.classList.contains("is-open"))return;el.classList.remove("is-open");
if(!document.querySelector(".gs-pop.is-open"))document.documentElement.classList.remove("gs-pop-lock");
[].forEach.call(el.querySelectorAll("[data-gs-video]"),function(v){var f=v.querySelector("video");if(f){try{f.pause()}catch(e){}}if(v.querySelector("iframe")&&v.id in keep)v.innerHTML=keep[v.id]});
if(last&&last.focus)try{last.focus()}catch(e){}}
window.GSPopup={open:function(id){open(pop(id))},close:function(id){close(pop(id))}};
document.addEventListener("click",function(e){if(ED())return;var a=e.target.closest&&e.target.closest("a[href^='#pop-'],[data-gs-pop-open]");
if(a){var el=pop(a.getAttribute("data-gs-pop-open")||a.getAttribute("href").slice(1));if(el){e.preventDefault();open(el);return}}
var c=e.target.closest&&e.target.closest("[data-gs-pop-close]");if(c){e.preventDefault();close(c.closest("[data-gs-pop]"))}});
document.addEventListener("keydown",function(e){if(e.key==="Escape"){var o=document.querySelectorAll(".gs-pop.is-open");if(o.length)close(o[o.length-1])}});
function init(){if(ED())return;var h=location.hash&&pop(location.hash.slice(1));if(h)open(h);
[].forEach.call(document.querySelectorAll("[data-gs-pop][data-auto]"),function(el){var s=+el.getAttribute("data-auto");if(!(s>0))return;
var k="gs-pop-seen:"+location.pathname+"#"+el.id;try{if(el.hasAttribute("data-once")&&localStorage.getItem(k))return}catch(e){}
setTimeout(function(){if(document.querySelector(".gs-pop.is-open"))return;open(el);try{if(el.hasAttribute("data-once"))localStorage.setItem(k,"1")}catch(e){}},s*1000)})}
if(document.readyState==="loading")document.addEventListener("DOMContentLoaded",init);else init()})();`;
  P.STYLE_ID = "gs-pop-style"; P.SCRIPT_ID = "gs-pop-js";
  P.headTags = () => `<style id="${P.STYLE_ID}">\n${P.css}\n</style>\n<script id="${P.SCRIPT_ID}">${P.RUNTIME}</script>`;
  P.withHead = (page) => {
    if (page.includes(P.headTags())) return page;
    const reS = new RegExp(`<style id="${P.STYLE_ID}">[\\s\\S]*?</style>\\s*`), reJ = new RegExp(`<script id="${P.SCRIPT_ID}">[\\s\\S]*?</script>\\s*`);
    page = page.replace(reS, "").replace(reJ, "");
    const m = /<meta\s+charset[^>]*>/i.exec(page) || /<head[^>]*>/i.exec(page), tags = P.headTags();
    return m ? page.slice(0, m.index + m[0].length) + "\n" + tags + page.slice(m.index + m[0].length) : tags + page;
  };
  return P;
});

// ---------- the AI's command line ----------
if (typeof require !== "undefined" && typeof module !== "undefined" && require.main === module) {
  const P = module.exports, [cmd, arg] = process.argv.slice(2), fs = require("fs");
  let V = null; try { V = require("./gsvideo.js"); } catch (e) {}
  if (cmd === "popup") {
    let cfg = {}; try { cfg = arg ? JSON.parse(arg) : {}; } catch (e) { console.error("The settings aren't valid JSON: " + e.message); process.exit(2); }
    if (typeof cfg.preset === "string" && P.PRESETS[cfg.preset]) cfg = Object.assign({}, P.PRESETS[cfg.preset], cfg);
    const h = P.html(cfg, V); process.stdout.write(h + "\n");
    process.stderr.write(`Paste this right before </body>, run: node /opt/gsws/gspopup.js css <that page>.html${cfg.video ? " (and node /opt/gsws/gsvideo.js css <that page>.html)" : ""}\nA button opens it with href="#${/id="([^"]+)"/.exec(h)[1]}"\n`);
  } else if (cmd === "css" && arg) {
    if (!fs.existsSync(arg)) { console.error("No such page: " + arg); process.exit(2); }
    const before = fs.readFileSync(arg, "utf8"), after = P.withHead(before);
    if (after !== before) fs.writeFileSync(arg, after);
    console.log(after !== before ? "Popup styles added to " + arg : "Popup styles already in " + arg);
  } else {
    console.error("Usage: node /opt/gsws/gspopup.js popup '<json>'  |  node /opt/gsws/gspopup.js css <page.html>"); process.exit(2);
  }
}
