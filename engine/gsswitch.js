// Bilvo price switch + tabs (2026-11-14: "the AI hand-built a Yearly/Monthly switch with click show/hide while the
// builder already has one"). ONE file makes both, for the builder's AI (node), the Bilvo MCP (gsblockcli.js) and later the
// Blocks panel (browser), so every switch and tab set on a Bilvo site is the same editable thing.
//
// The saved page keeps EVERY state in its HTML, so the editor's switcher (editor.js scanStates) shows and edits each one:
//   switch  buttons data-gs-set="monthly" / "yearly" in one role="group"; each text that changes carries every value:
//           <span data-monthly="$12" data-yearly="$9">$9</span>   (its text = the value of the state that starts on)
//           links / pictures that change: data-yearly-href="…" / data-yearly-src="…"
//   tabs    role="tablist" > role="tab" aria-controls → role="tabpanel" panels, all but the open one `hidden`
// A small script (RUNTIME, in <head> once) runs them on the live site; it never runs in the builder (data-gs-ed-on).
//
// AI:  node /opt/gsws/gsswitch.js switch '<json>'   → prints the switch (paste it above the prices it changes)
//      node /opt/gsws/gsswitch.js tabs '<json>'     → prints the tab set (paste it where it goes)
//      node /opt/gsws/gsswitch.js css <page.html>   → puts the styles + script into that page's <head> once
// switch json: {"options":[{"id":"monthly","label":"Monthly"},{"id":"yearly","label":"Yearly","badge":"Save 20%"}],
//               "start":"yearly","label":"Billing period","class":"…"}
// tabs json:   {"tabs":[{"label":"Design","title":"…","text":"…","src":"images/x.webp","alt":"…","button":"…","href":"…"}],
//               "start":0,"look":"pills"|"line","label":"…","class":"…"}
(function (root, make) {
  const S = make();
  if (typeof module === "object" && module.exports) module.exports = S; else root.GSSwitch = S;
})(typeof window !== "undefined" ? window : globalThis, function () {
  const S = {};
  const esc = (s) => String(s == null ? "" : s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
  const cls = (v) => String(v == null ? "" : v).split(/\s+/).filter((c) => /^[A-Za-z_][\w-]{0,40}$/.test(c)).slice(0, 6).join(" ");
  const key = (v) => String(v || "").toLowerCase().replace(/[^a-z0-9-]+/g, "-").replace(/^-+|-+$/g, "").replace(/^gs-?/, "").slice(0, 20);
  const href = (h) => { h = String(h || "").trim(); return /^(javascript|data|vbscript):/i.test(h) ? "#" : h; };
  const uid = () => Math.random().toString(36).slice(2, 7);
  S.LOOKS = ["pills", "line"];
  S.defaults = {
    switch: { options: [{ id: "monthly", label: "Monthly" }, { id: "yearly", label: "Yearly", badge: "Save 20%" }], start: "yearly", label: "Billing period", class: "" },
    tabs: { start: 0, look: "pills", label: "", class: "", tabs: [
      { label: "Plan", title: "Plan it together", text: "We start with a short call and a clear plan you can say yes to." },
      { label: "Build", title: "Built for you", text: "We do the work and show you progress every week." },
      { label: "Launch", title: "Ready to go", text: "We launch, check everything, and stay on hand for questions." }] },
  };
  S.PRESETS = { switch: {}, tabs: {} };

  S.cleanSwitch = (c) => {
    c = c && typeof c === "object" ? c : {}; const d = S.defaults.switch;
    let opts = (Array.isArray(c.options) && c.options.length >= 2 ? c.options : d.options).slice(0, 4)
      .map((o) => ({ id: key(o && (o.id || o.label)), label: String((o && o.label) || "").slice(0, 40), badge: String((o && o.badge) || "").slice(0, 30) }))
      .filter((o) => o.id && o.label);
    const seen = new Set(); opts = opts.filter((o) => !seen.has(o.id) && seen.add(o.id));
    if (opts.length < 2) opts = d.options.map((o) => Object.assign({ badge: "" }, o));
    const start = opts.some((o) => o.id === key(c.start)) ? key(c.start) : opts[opts.length - 1].id;
    return { options: opts, start, label: String(c.label || d.label).slice(0, 60), class: cls(c.class) };
  };
  S.switchHtml = (cfg) => {
    const c = S.cleanSwitch(cfg);
    const btn = (o) => `<button type="button" class="gs-switch-opt${o.id === c.start ? " is-on" : ""}" data-gs-set="${esc(o.id)}" aria-pressed="${o.id === c.start}">${esc(o.label)}${o.badge ? ` <span class="gs-switch-badge">${esc(o.badge)}</span>` : ""}</button>`;
    return `<div class="gs-switch${c.class ? " " + c.class : ""}" data-gs-switch role="group" aria-label="${esc(c.label)}" data-gs-name="Price switch">${c.options.map(btn).join("")}</div>`;
  };

  S.cleanTabs = (c) => {
    c = c && typeof c === "object" ? c : {}; const d = S.defaults.tabs;
    const tabs = (Array.isArray(c.tabs) && c.tabs.length >= 2 ? c.tabs : d.tabs).slice(0, 8).map((t) => ({
      label: String((t && t.label) || "Tab").slice(0, 40), title: String((t && t.title) || "").slice(0, 120), text: String((t && t.text) || "").slice(0, 1200),
      src: /^[\w./-]{1,200}$|^https:\/\/images\.unsplash\.com\//.test(String((t && t.src) || "")) ? String(t.src) : "", alt: String((t && t.alt) || "").slice(0, 160),
      button: String((t && t.button) || "").slice(0, 40), href: href(t && t.href) }));
    const start = Math.max(0, Math.min(tabs.length - 1, parseInt(c.start, 10) || 0));
    return { tabs, start, look: S.LOOKS.includes(c.look) ? c.look : d.look, label: String(c.label || "").slice(0, 60), class: cls(c.class) };
  };
  S.tabsHtml = (cfg) => {
    const c = S.cleanTabs(cfg), id = uid();
    const tab = (t, i) => `<button type="button" role="tab" class="gs-tab${i === c.start ? " is-on" : ""}" id="gst-${id}-${i + 1}" aria-controls="gsp-${id}-${i + 1}" aria-selected="${i === c.start}">${esc(t.label)}</button>`;
    const panel = (t, i) => `<div class="gs-tab-panel" role="tabpanel" id="gsp-${id}-${i + 1}" aria-labelledby="gst-${id}-${i + 1}"${i === c.start ? "" : " hidden"}>`
      + `<div class="gs-tab-text">${t.title ? `<h3 class="gs-tab-title">${esc(t.title)}</h3>` : ""}${t.text ? t.text.split(/\n\s*\n/).map((p) => `<p>${esc(p)}</p>`).join("") : ""}`
      + `${t.button ? `<a class="gs-tab-btn" href="${esc(t.href || "#")}">${esc(t.button)}</a>` : ""}</div>`
      + `${t.src ? `<img class="gs-tab-img" src="${esc(t.src)}" alt="${esc(t.alt)}" loading="lazy">` : ""}</div>`;
    return `<div class="gs-tabs${c.class ? " " + c.class : ""}" data-gs-tabs data-look="${c.look}" data-gs-name="Tabs">`
      + `<div class="gs-tab-list" role="tablist" data-gs-tcls="is-on"${c.label ? ` aria-label="${esc(c.label)}"` : ""}>${c.tabs.map(tab).join("")}</div>`
      + c.tabs.map(panel).join("") + `</div>`;
  };
  S.html = (type, cfg) => type === "tabs" ? S.tabsHtml(cfg) : S.switchHtml(cfg);

  // styles: low weight (:where) so the site's own CSS always wins; colours from the theme
  S.css = [
    ":where(.gs-switch){display:inline-flex;align-items:center;gap:4px;padding:4px;border-radius:999px;background:var(--gs-surface,#f3f3f1);border:1px solid var(--gs-border,rgba(0,0,0,.1))}",
    ":where(.gs-switch-opt){appearance:none;border:0;background:transparent;color:var(--gs-text,inherit);font:inherit;font-size:15px;font-weight:600;line-height:1;padding:11px 18px;border-radius:999px;cursor:pointer;display:inline-flex;align-items:center;gap:8px;transition:background .2s,color .2s}",
    ":where(.gs-switch-opt.is-on){background:var(--gs-brand,#111);color:var(--gs-on-brand,#fff)}",
    ":where(.gs-switch-badge){font-size:12px;font-weight:600;padding:4px 8px;border-radius:999px;background:color-mix(in srgb,var(--gs-accent,#ffd23f) 30%,transparent);color:inherit}",
    ":where(.gs-tabs){display:flex;flex-direction:column;gap:28px}",
    ":where(.gs-tab-list){display:flex;flex-wrap:wrap;gap:6px}",
    ":where(.gs-tab){appearance:none;border:0;background:transparent;color:var(--gs-muted,inherit);font:inherit;font-size:15px;font-weight:600;padding:11px 18px;border-radius:999px;cursor:pointer;transition:background .2s,color .2s}",
    ":where(.gs-tabs[data-look=pills]) :where(.gs-tab.is-on){background:var(--gs-brand,#111);color:var(--gs-on-brand,#fff)}",
    ":where(.gs-tabs[data-look=line]) :where(.gs-tab-list){gap:24px;border-bottom:1px solid var(--gs-border,rgba(0,0,0,.12))}",
    ":where(.gs-tabs[data-look=line]) :where(.gs-tab){border-radius:0;padding:12px 0;margin-bottom:-1px;border-bottom:2px solid transparent}",
    ":where(.gs-tabs[data-look=line]) :where(.gs-tab.is-on){color:var(--gs-text,inherit);border-bottom-color:var(--gs-brand,#111)}",
    ":where(.gs-tab-panel){display:flex;gap:40px;align-items:center}:where(.gs-tab-panel)[hidden]{display:none}",
    ":where(.gs-tab-text){flex:1 1 0%;display:flex;flex-direction:column;gap:14px;align-items:flex-start}:where(.gs-tab-text p){margin:0}",
    ":where(.gs-tab-title){margin:0}:where(.gs-tab-img){flex:1 1 0%;min-width:0;width:100%;aspect-ratio:4/3;object-fit:cover;border-radius:16px}",
    ":where(.gs-tab-btn){display:inline-flex;padding:12px 20px;border-radius:999px;background:var(--gs-brand,#111);color:var(--gs-on-brand,#fff);text-decoration:none;font-weight:600}",
    "@media (max-width:640px){:where(.gs-tab-panel){flex-direction:column;align-items:stretch;gap:20px}}",
  ].join("\n");
  // the live page: a switch changes every data-<state> text in its section; tabs open their panel (same rules as gs-ui.js)
  S.RUNTIME = `(function(){if(window.__gsSwitch)return;window.__gsSwitch=1;var ED=function(){return document.documentElement.hasAttribute("data-gs-ed-on")||/[?&]edit=1/.test(location.search)};
function txt(x,t){var n=null;for(var i=0;i<x.childNodes.length;i++){var c=x.childNodes[i];if(c.nodeType===3&&c.nodeValue.trim()){n=c;break}}if(n)n.nodeValue=n.nodeValue.replace(/\\S[\\s\\S]*\\S|\\S/,t);else if(!x.children.length)x.textContent=t;else x.insertBefore(document.createTextNode(t),x.firstChild)}
document.addEventListener("click",function(e){if(ED())return;var b=e.target.closest&&e.target.closest("[data-gs-set]");if(b){e.preventDefault();var v=b.getAttribute("data-gs-set"),box=b.closest("[data-gs-section]")||document.body,grp=b.closest('[role="group"],[role="tablist"],[role="radiogroup"]')||b.parentNode,sib=[].slice.call(grp.querySelectorAll("[data-gs-set]"));
[].forEach.call(box.querySelectorAll("[data-"+v+"],[data-"+v+"-href],[data-"+v+"-src]"),function(x){if(x.hasAttribute("data-"+v))txt(x,x.getAttribute("data-"+v));var ok=function(u){return!/^\\s*(javascript|data|vbscript):/i.test(u||"")};if(x.hasAttribute("data-"+v+"-href")&&ok(x.getAttribute("data-"+v+"-href")))x.setAttribute("href",x.getAttribute("data-"+v+"-href"));if(x.hasAttribute("data-"+v+"-src")&&ok(x.getAttribute("data-"+v+"-src")))x.setAttribute("src",x.getAttribute("data-"+v+"-src"))});
sib.forEach(function(o){var on=o.getAttribute("data-gs-set")===v;o.setAttribute("aria-pressed",on?"true":"false");o.classList.toggle("is-on",on);box.classList.remove("gs-"+o.getAttribute("data-gs-set"))});box.classList.add("gs-"+v);box.setAttribute("data-gs-state",v);return}
var t=e.target.closest&&e.target.closest('[role="tab"]'),l=t&&t.closest('[role="tablist"]');if(!l||!l.closest("[data-gs-tabs]"))return;e.preventDefault();var tc=l.getAttribute("data-gs-tcls")||"is-on";
[].forEach.call(l.querySelectorAll('[role="tab"]'),function(o){var on=o===t;o.setAttribute("aria-selected",on?"true":"false");o.classList.toggle(tc,on);var p=document.getElementById(o.getAttribute("aria-controls")||"");if(p)p.hidden=!on})},false);
document.addEventListener("keydown",function(e){if(ED()||(e.key!=="ArrowRight"&&e.key!=="ArrowLeft"))return;var t=e.target.closest&&e.target.closest('[data-gs-tabs] [role="tab"]');if(!t)return;var ts=[].slice.call(t.parentNode.querySelectorAll('[role="tab"]')),n=ts[(ts.indexOf(t)+(e.key==="ArrowRight"?1:ts.length-1))%ts.length];n.focus();n.click()})})();`;
  S.STYLE_ID = "gs-switch-style"; S.SCRIPT_ID = "gs-switch-js";
  S.headTags = () => `<style id="${S.STYLE_ID}">\n${S.css}\n</style>\n<script id="${S.SCRIPT_ID}">${S.RUNTIME}</script>`;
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
  if (cmd === "switch" || cmd === "tabs") {
    let cfg = {}; try { cfg = arg ? JSON.parse(arg) : {}; } catch (e) { console.error("The settings aren't valid JSON: " + e.message); process.exit(2); }
    process.stdout.write(S.html(cmd, cfg) + "\n");
    process.stderr.write(cmd === "switch"
      ? "Paste this above the prices it changes. Give every changing text all its values: <span data-monthly=\"$12\" data-yearly=\"$9\">$9</span> (its text = the start state's value). Then run: node /opt/gsws/gsswitch.js css <that page>.html\n"
      : "Paste this where the tabs go, then run: node /opt/gsws/gsswitch.js css <that page>.html\n");
  } else if (cmd === "css" && arg) {
    if (!fs.existsSync(arg)) { console.error("No such page: " + arg); process.exit(2); }
    const before = fs.readFileSync(arg, "utf8"), after = S.withHead(before);
    if (after !== before) fs.writeFileSync(arg, after);
    console.log(after !== before ? "Switch / tabs styles added to " + arg : "Switch / tabs styles already in " + arg);
  } else {
    console.error("Usage: node /opt/gsws/gsswitch.js switch '<json>'  |  tabs '<json>'  |  css <page.html>"); process.exit(2);
  }
}
