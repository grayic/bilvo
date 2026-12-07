// Bilvo "Embed code" block (2026-11-15: a live HTML/CSS/JS demo in the Bilvo homepage hero instead of a heavy video, and the
// same for every customer: a widget, an animation, a booking or map snippet). ONE file makes it: the builder's Blocks panel
// loads it in the browser, the AI and the MCP run it with node, so all of them make the same thing.
//
// Safe by design (the owner: "make sure there is no loophole and make sure it doesn't break the user's site"):
// - the pasted code is kept in the page only as base64 text in data-code (never markup: page cleaners and AI edits leave it alone,
//   and it can't run in the page itself);
// - it runs only inside a sealed frame (sandbox WITHOUT allow-same-origin: its own blank origin). On the live site and in Preview
//   the small RUNTIME writes the frame's page itself (srcdoc). The builder's canvas runs no scripts at all (and a srcdoc frame
//   would take that rule along), so there the editor points the frame at assets/bilvo-embed.htm, a page the workspace serves
//   (bilvo-embed.htm here, made by `node gsembed.js loader`), which runs the code only when it is sealed and framed. So the code
//   can't read or change the website around it, the builder, the visitor's or owner's sign-in or other sites, and can't move the page;
// - broken code only breaks its own box: the box keeps the size set here (no layout shift), the page around it never waits on it.
// In the builder the editor puts the frame in (editor.js / embed-ui.js), on the live site and in Preview the small RUNTIME does.
//
// AI:  node /opt/gsws/gsembed.js embed '<json>'   → prints the block (paste it where it goes)
//      node /opt/gsws/gsembed.js css <page.html>  → puts its styles + script into that page's <head> once
// json: {"code":"<div>…</div><style>…</style><script>…</script>", "height":"auto"|"fixed"|"ratio", "h":400, "ratio":"16/9",
//        "transparent":true, "lazy":true, "title":"What it shows", "class":"…"}
(function (root, make) {
  const M = make();
  if (typeof module === "object" && module.exports) module.exports = M; else root.GSEmbed = M;
})(typeof window !== "undefined" ? window : globalThis, function () {
  const M = {};
  const esc = (s) => String(s == null ? "" : s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
  const cls = (v) => String(v == null ? "" : v).split(/\s+/).filter((c) => /^[A-Za-z_][\w-]{0,40}$/.test(c) && c !== "gs-embed").slice(0, 6).join(" ");
  M.MAX_KB = 150;                                     // the code, in kB (UTF-8): plenty for an animated demo with inline SVG
  M.HEIGHTS = ["auto", "fixed", "ratio"];
  M.HEIGHT_NAMES = { auto: "Fit the content", fixed: "Fixed height", ratio: "Aspect ratio" };
  M.RATIOS = ["16/9", "4/3", "1/1", "3/4", "9/16", "21/9"];
  M.LOADER = "assets/bilvo-embed.htm";               // served by the workspace (wsd.py) and written into every publish that needs it
  // never allow-same-origin / top navigation, and a popup it opens stays sealed too (QA 2026-11-15: with
  // allow-popups-to-escape-sandbox, window.open() gave a page that could send the visitor's tab to another site)
  M.SANDBOX = "allow-scripts allow-forms allow-popups";
  M.defaults = { code: "", height: "auto", h: 400, ratio: "16/9", transparent: true, lazy: true, title: "", class: "" };
  const onOff = (v, d) => v == null || v === "" ? d : v === true || v === 1 || v === "1" || v === "true";

  // UTF-8 text ⇄ base64url (no padding), in node and in the browser
  M.enc = (s) => {
    s = String(s || ""); if (!s) return "";
    if (typeof Buffer !== "undefined") return Buffer.from(s, "utf8").toString("base64").replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
    const u = new TextEncoder().encode(s); let b = "";
    for (let i = 0; i < u.length; i += 0x8000) b += String.fromCharCode.apply(null, u.subarray(i, i + 0x8000));
    return btoa(b).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
  };
  M.dec = (s) => {
    s = String(s || ""); if (!/^[A-Za-z0-9_-]{1,400000}$/.test(s)) return "";
    try {
      const b64 = s.replace(/-/g, "+").replace(/_/g, "/");
      if (typeof Buffer !== "undefined") return Buffer.from(b64, "base64").toString("utf8");
      const b = atob(b64), u = new Uint8Array(b.length); for (let i = 0; i < b.length; i++) u[i] = b.charCodeAt(i);
      return new TextDecoder("utf-8").decode(u);
    } catch (e) { return ""; }
  };
  M.bytes = (s) => typeof Buffer !== "undefined" ? Buffer.byteLength(String(s || ""), "utf8") : new TextEncoder().encode(String(s || "")).length;

  M.clean = (c, loose) => {
    c = c && typeof c === "object" ? c : {}; const d = M.defaults;
    let code = String(c.code == null ? "" : c.code).replace(/\r\n?/g, "\n");
    if (!code.trim()) code = "";
    if (!loose && M.bytes(code) > M.MAX_KB * 1024) throw new Error(`The code is too long (${Math.round(M.bytes(code) / 1024)} kB). Embed code can be up to ${M.MAX_KB} kB: put big pictures or libraries in files and link to them.`);
    const h = Math.round(+c.h);
    return { code, height: M.HEIGHTS.includes(c.height) ? c.height : d.height, h: isNaN(h) ? d.h : Math.max(40, Math.min(4000, h)),
             ratio: M.RATIOS.includes(c.ratio) ? c.ratio : d.ratio, transparent: onOff(c.transparent, d.transparent), lazy: onOff(c.lazy, d.lazy),
             title: String(c.title || "").replace(/\s+/g, " ").trim().slice(0, 120), class: cls(c.class) };
  };
  M.attrs = (c) => ({ "data-code": c.code ? M.enc(c.code) : null, "data-height": c.height, "data-bg": c.transparent ? null : "0",
    "data-lazy": c.lazy ? "" : null, "data-title": c.title || null, style: `--gs-embed-h:${c.h}px;--gs-embed-ratio:${c.ratio}` });
  const ATTRS = ["data-code", "data-height", "data-bg", "data-lazy", "data-title"];
  M.html = (cfg) => {
    const c = M.clean(cfg), a = M.attrs(c);
    return `<div class="gs-embed${c.class ? " " + c.class : ""}" data-gs-embed data-gs-name="Embed code"${Object.entries(a).filter(([, v]) => v != null).map(([k, v]) => ` ${k}="${esc(v)}"`).join("")}></div>`;
  };
  M.read = (el) => {
    const st = el.getAttribute("style") || "", h = /--gs-embed-h\s*:\s*(\d+)px/.exec(st), r = /--gs-embed-ratio\s*:\s*([\d/]+)/.exec(st);
    // loose: a block made elsewhere with more code than the panel allows keeps it (a settings change never drops the code)
    return M.clean({ code: M.dec(el.getAttribute("data-code")), height: el.getAttribute("data-height"), h: h ? +h[1] : 400, ratio: r ? r[1] : "16/9",
      transparent: el.getAttribute("data-bg") !== "0", lazy: el.hasAttribute("data-lazy"), title: el.getAttribute("data-title") }, true);
  };
  M.apply = (el, cfg, loose) => {                            // new settings onto a block (its own classes and style edits stay)
    const c = M.clean(cfg, loose), a = M.attrs(c);
    ATTRS.forEach((k) => { if (a[k] == null) el.removeAttribute(k); else el.setAttribute(k, a[k]); });
    const st = (el.getAttribute("style") || "").replace(/--gs-embed-(h|ratio)\s*:[^;]*;?/g, "").trim().replace(/;$/, "");
    el.setAttribute("style", (st ? st + ";" : "") + a.style);
    return c;
  };
  // the page inside the frame: the code + the base style (see-through or white) + the height reporter for "Fit the content".
  // ONE function for the live site (RUNTIME, as srcdoc) and the builder's loader page (bilvo-embed.htm)
  M.DOC = function (code, bg, baseHref) {
    // NOT ONE "less-than + letter, slash or !" in this function's source (comments too): it goes into the page head as an
    // inline script (RUNTIME), and tools that add things before the first closing head tag (the preview's gsfprint, gsfaqld…)
    // would otherwise land inside it and print the rest of the script on the page (2026-11-15, Bilvo homepage Preview).
    // So every less-than is written \x3c. tests/test_gsembed.py checks it.
    var base = '\x3cstyle id="gs-embed-base">html,body{margin:0}html{background:' + (bg ? "transparent" : "#fff") + '}\x3c/style>';
    // the builder's canvas: the code's own links (images/a.webp, ../x.js) work from the PAGE's address, like on the live site
    if (baseHref) base = '\x3cbase href="' + String(baseHref).replace(/["\x3c>]/g, encodeURIComponent) + '">' + base;
    // the content's own height (never scrollHeight: Safari gives at least the frame's height there, so the box could only grow)
    var rep = '\x3cscript>(function(){if(window.parent===window)return;var last=-1,q=0;function h(){var b=document.body;if(!b)return 0;'
      + 'var y=window.scrollY||0,r=b.getBoundingClientRect(),cs=getComputedStyle(b),m=r.bottom+y+(parseFloat(cs.marginBottom)||0);'
      + 'for(var i=0,k=b.children;k.length>i;i++){var c=k[i],p=getComputedStyle(c).position;if(p==="fixed")continue;var e=c.getBoundingClientRect().bottom+y+(parseFloat(getComputedStyle(c).marginBottom)||0);if(e>m)m=e}'
      + 'return Math.ceil(Math.max(0,m))}'
      // code sized by the frame (100vh + padding) is always a bit taller than its frame: after 3 such steps it stops growing
      + 'var grow=0;function send(){q=0;var v=Math.min(6000,h());if(2>Math.abs(v-last))return;'
      + 'if(last>0&&v>last&&3>Math.abs(innerHeight-last)){if(++grow>3)return}else if(last>=v)grow=0;last=v;try{parent.postMessage({gsEmbed:1,h:v},"*")}catch(e){}}'
      + 'function soon(){if(!q)q=setTimeout(send,16)}'      // a timer, not requestAnimationFrame: Safari pauses that in a frame below the screen
      + 'try{new ResizeObserver(soon).observe(document.documentElement);if(document.body)new ResizeObserver(soon).observe(document.body)}catch(e){}'
      + 'addEventListener("load",soon);document.addEventListener("DOMContentLoaded",soon);[50,300,1000,3000].forEach(function(t){setTimeout(soon,t)});soon()})();\x3c/script>';
    code = String(code || "");
    if (/\x3chtml[\s>]|\x3c!doctype/i.test(code)) {
      var d = /\x3chead[^>]*>/i.test(code) ? code.replace(/\x3chead[^>]*>/i, function (x) { return x + base; }) : base + code;
      return /\x3c\/body>/i.test(d) ? d.replace(/\x3c\/body>(?![\s\S]*\x3c\/body>)/i, function () { return rep + "\x3c/body>"; }) : d + rep;
    }
    return '\x3c!doctype html>\x3chtml>\x3chead>\x3cmeta charset="utf-8">\x3cmeta name="viewport" content="width=device-width,initial-scale=1">' + base + "\x3c/head>\x3cbody>" + code + rep + "\x3c/body>\x3c/html>";
  };
  // the builder's loader page (bilvo-embed.htm): the code comes in its address (#gs1.<bg>.<base64url>)
  M.loaderHtml = () => `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="robots" content="noindex,nofollow"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Embed</title>
<style>html,body{margin:0;background:transparent}</style>
</head><body><script>
/* Bilvo "Embed code" block, the builder's canvas (made by: node gsembed.js loader > bilvo-embed.htm; never edit by hand).
   Runs the code ONLY when this page is inside a sealed frame (sandbox without same-origin: origin "null"). Opened on its own,
   or framed without the seal, it runs nothing. */
(function () {
  var sealed = false; try { sealed = String(self.origin) === "null"; } catch (e) {}
  if (!sealed || window.parent === window) return;
  var m = /^#gs1\\.([01])\\.([A-Za-z0-9_-]{1,400000})$/.exec(location.hash || "");
  if (!m) return;
  var code = "";
  try {
    var b = atob(m[2].replace(/-/g, "+").replace(/_/g, "/")), u = new Uint8Array(b.length);
    for (var i = 0; i < b.length; i++) u[i] = b.charCodeAt(i);
    code = new TextDecoder("utf-8").decode(u);
  } catch (e) { return; }
  // ?p=<page>: the page the block is on (its links work from there, like on the live site); this page is in assets/
  var pg = (/[?&]p=([^&#]{1,300})/.exec(location.search) || [])[1], bh = "";
  try { pg = pg ? decodeURIComponent(pg) : ""; if (/^[A-Za-z0-9_\\-.\\/]{1,300}$/.test(pg) && pg.split("/").indexOf("..") < 0 && pg.charAt(0) !== "/") bh = new URL("../" + pg, location.href).href; } catch (e) {}
  var doc = (${M.DOC.toString()})(code, m[1] === "1", bh);
  function go() { document.open(); document.write(doc); document.close(); }
  // after this page's own load: swapped in earlier (DOMContentLoaded), Chrome cut off the code's own script files (ERR_ABORTED)
  if (document.readyState === "complete") setTimeout(go, 0); else addEventListener("load", function () { setTimeout(go, 0); });
})();
</script></body></html>
`;
  // the builder's frame address: up = "../" per folder the page is in
  // root: "../" per folder the page is in, or the site's full address (the builder's canvas: its preview-key address, which
  // a sealed frame can load without the sign-in cookie, the same address Preview already uses); page: the page's path
  M.src = (el, root, page) => {
    const code = el.getAttribute("data-code") || "";
    if (!/^[A-Za-z0-9_-]{1,400000}$/.test(code)) return "";
    root = /^(\.\.\/){0,12}$/.test(root || "") || /^https?:\/\/[^"'<>\s#?]+\/$/.test(root || "") ? root || "" : "";
    const p = /^[A-Za-z0-9_\-./]{1,300}$/.test(page || "") && !String(page).split("/").includes("..") ? "?p=" + encodeURIComponent(page) : "";
    return root + M.LOADER + p + "#gs1." + (el.getAttribute("data-bg") === "0" ? "0" : "1") + "." + code;
  };
  M.css = [
    ":where(.gs-embed){position:relative;display:block;width:100%;overflow:hidden}",
    ":where(.gs-embed)>iframe{display:block;width:100%;border:0;background:transparent;color-scheme:normal}",
    ".gs-embed[data-height=fixed]{height:var(--gs-embed-h,400px)}",
    ".gs-embed[data-height=ratio]{aspect-ratio:var(--gs-embed-ratio,16/9)}",
    ".gs-embed[data-height=fixed]>iframe,.gs-embed[data-height=ratio]>iframe{position:absolute;inset:0;height:100%}",
    ".gs-embed[data-height=auto]>iframe{height:var(--gs-embed-h,400px)}",
    ".gs-embed[data-height=auto]:empty{height:var(--gs-embed-h,400px)}",
    ":where(.gs-embed:not([data-code])){display:none}",
  ].join("\n");
  // the live site and Preview: each block gets its sealed frame (when it comes near the screen, if "Load when visible" is on);
  // "Fit the content" frames take the height their content reports (a number, from that frame only, kept between 20 and 6000)
  M.RUNTIME = "(" + function () {
    if (document.documentElement.hasAttribute("data-gs-ed-on") || /[?&]edit=1/.test(location.search)) return;   // the builder puts its own in
    var SB = "allow-scripts allow-forms allow-popups", DOC = __DOC__;
    function dec(s) {
      var b = atob(s.replace(/-/g, "+").replace(/_/g, "/")), u = new Uint8Array(b.length);
      for (var i = 0; i < b.length; i++) u[i] = b.charCodeAt(i);
      return new TextDecoder("utf-8").decode(u);
    }
    function make(el) {
      if (el.querySelector("iframe[data-gs-embed-live][srcdoc]")) return;
      [].forEach.call(el.querySelectorAll("iframe"), function (x) { x.remove(); });   // never a saved frame: only the one made here
      var c = el.getAttribute("data-code") || "", code; if (!/^[A-Za-z0-9_-]{1,400000}$/.test(c)) return;
      try { code = dec(c); } catch (e) { return; }
      var f = document.createElement("iframe");
      f.setAttribute("data-gs-embed-live", ""); f.setAttribute("sandbox", SB); f.setAttribute("referrerpolicy", "no-referrer");
      f.setAttribute("title", el.getAttribute("data-title") || "Embedded content");
      f.srcdoc = DOC(code, el.getAttribute("data-bg") !== "0");
      el.appendChild(f);
    }
    addEventListener("message", function (e) {
      var d = e.data; if (!d || d.gsEmbed !== 1 || typeof d.h !== "number" || !isFinite(d.h)) return;
      var fs = document.querySelectorAll("iframe[data-gs-embed-live]");
      for (var i = 0; i < fs.length; i++) if (fs[i].contentWindow === e.source) {
        if (fs[i].parentNode.getAttribute("data-height") === "auto") fs[i].style.height = Math.max(20, Math.min(6000, Math.round(d.h))) + "px";
        return;
      }
    });
    function init() {
      var els = document.querySelectorAll("[data-gs-embed][data-code]"), io = null;
      for (var i = 0; i < els.length; i++) {
        var el = els[i];
        if (el.hasAttribute("data-lazy") && "IntersectionObserver" in window) {
          io = io || new IntersectionObserver(function (es) { es.forEach(function (x) { if (x.isIntersecting) { io.unobserve(x.target); make(x.target); } }); }, { rootMargin: "400px 0px" });
          io.observe(el);
        } else make(el);
      }
    }
    if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init); else init();
  }.toString().replace("__DOC__", M.DOC.toString()) + ")();";
  M.STYLE_ID = "gs-embed-style"; M.SCRIPT_ID = "gs-embed-js";
  M.headTags = () => `<style id="${M.STYLE_ID}">\n${M.css}\n</style>\n<script id="${M.SCRIPT_ID}">${M.RUNTIME}</script>`;
  M.withHead = (page) => {
    if (page.includes(M.headTags())) return page;
    const reS = new RegExp(`<style id="${M.STYLE_ID}">[\\s\\S]*?</style>\\s*`), reJ = new RegExp(`<script id="${M.SCRIPT_ID}">[\\s\\S]*?</script>\\s*`);
    page = page.replace(reS, "").replace(reJ, "");
    const m = /<meta\s+charset[^>]*>/i.exec(page) || /<head[^>]*>/i.exec(page), tags = M.headTags();
    return m ? page.slice(0, m.index + m[0].length) + "\n" + tags + page.slice(m.index + m[0].length) : tags + page;
  };
  return M;
});

// ---------- the AI's command line ----------
if (typeof require !== "undefined" && typeof module !== "undefined" && require.main === module) {
  const M = module.exports, [cmd, arg] = process.argv.slice(2), fs = require("fs");
  if (cmd === "embed") {
    let cfg = {}; try { cfg = arg ? JSON.parse(arg) : {}; } catch (e) { console.error("The settings aren't valid JSON: " + e.message); process.exit(2); }
    try { process.stdout.write(M.html(cfg) + "\n"); } catch (e) { console.error(e.message); process.exit(2); }
    process.stderr.write("Paste this where it goes, then run: node /opt/gsws/gsembed.js css <that page>.html\n");
  } else if (cmd === "loader") {
    process.stdout.write(M.loaderHtml());
  } else if (cmd === "css" && arg) {
    if (!fs.existsSync(arg)) { console.error("No such page: " + arg); process.exit(2); }
    const before = fs.readFileSync(arg, "utf8"), after = M.withHead(before);
    if (after !== before) fs.writeFileSync(arg, after);
    console.log(after !== before ? "Embed styles added to " + arg : "Embed styles already in " + arg);
  } else {
    console.error("Usage: node /opt/gsws/gsembed.js embed '<json>'  |  node /opt/gsws/gsembed.js css <page.html>"); process.exit(2);
  }
}
