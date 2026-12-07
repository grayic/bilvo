// Bilvo "Filters" bar for a CMS list (2026-12-02, the bilvo.io/templates marketplace: "more filters … sorting: at
// least New and Popular", "the category should be in dropdown too with a search"). Visitors narrow and order a CMS list on
// the live page: a search box, a drop-down menu with its own search (or a plain drop-down, or choice buttons) per field, a
// sort drop-down, a live count, "Clear filters" and a "nothing matches" note. ONE file for the builder's AI (node), the
// Bilvo MCP (gsblockcli.js) and later the Blocks panel, like gsswitch.js.
//
// How it works
//   - The bar sits in the same section as a CMS list (data-gs-collection), or names it: data-gs-for="<the list's id>".
//   - gscms.build_lists sees a bar on the page and writes each item's field values on its top element:
//       <article data-gs-generated="templates:keystone" data-gs-v-category="SaaS &amp; apps" data-gs-v-pages="1">
//     (a multi-choice field joins its values with |). Nothing changes on a page without a bar.
//   - Controls (plain markup, editable in the builder; the values live in attributes):
//       menu       <div class="gs-f-menu" data-gs-ff="category" data-gs-fmenu> button + pop-up with a search box and
//                  <button data-gs-fv="SaaS &amp; apps">SaaS &amp; apps <span data-gs-fn></span></button> per choice
//       choices    <div role="group" data-gs-ff="category" [data-gs-multi]> <button data-gs-fv="">All</button> …
//       drop-down  the same menu without the search box (look "select"; 2026-12-02: "all dropdowns must be custom
//                  designed"). Pages made before that keep a <select data-gs-ff="pages"> and it still works
//       values:    "x" = the field is x (or holds x) · ">1" / "<3" / ">=2" / "<=2" = a number compared · "" = everything
//       search     <input type="search" data-gs-fq>
//       sort       <div class="gs-f-menu gs-f-sort" data-gs-fmenu data-gs-fsortmenu> … <button data-gs-fs="date:desc">Newest</button>
//                  (older pages: <select data-gs-fsort><option value="date:desc">Newest</option> …, still works)
//       count      <span data-gs-fcount>101</span>     clear  <button data-gs-fclear>     none  <div data-gs-fnone hidden>
//   - The choices are kept in the address (?category=…&sort=…&q=…) so a filtered page can be shared.
//   - It never runs in the builder (data-gs-ed-on): there every item stays visible to edit.
//
// AI:  node /opt/gsws/gsfilter.js filters '<json>'   → prints the bar (paste it above the CMS list, same section)
//      node /opt/gsws/gsfilter.js css <page.html>    → puts the styles + script into that page's <head> once
// json: {"search":"Search templates","groups":[{"field":"category","label":"Category","look":"menu","all":"All",
//        "find":"Find a category","options":["SaaS & apps",{"label":"Law","value":"Finance & law"}]},
//        {"field":"pages","label":"Pages","look":"select","all":"Any","options":[{"label":"One page","value":"1"},
//        {"label":"Several pages","value":">1"}]}],
//        "sort":[{"label":"Newest","by":"date:desc"},{"label":"Most popular","by":"popularity:desc"},{"label":"A–Z","by":"title:asc"}],
//        "noun":"templates","none":"Nothing matches these filters.","clear":"Clear filters"}
(function (root, make) {
  const S = make();
  if (typeof module === "object" && module.exports) module.exports = S; else root.GSFilter = S;
})(typeof window !== "undefined" ? window : globalThis, function () {
  const S = {};
  const esc = (s) => String(s == null ? "" : s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
  const cls = (v) => String(v == null ? "" : v).split(/\s+/).filter((c) => /^[A-Za-z_][\w-]{0,40}$/.test(c)).slice(0, 6).join(" ");
  S.field = (v) => String(v || "").toLowerCase().replace(/[^a-z0-9_-]+/g, "").slice(0, 40);      // same rule as gscms.filter_attr
  const str = (v, n) => String(v == null ? "" : v).slice(0, n);
  S.LOOKS = ["menu", "select", "pills"];
  S.RESERVED = ["q", "sort", "edit"];        // the address keeps search + sort under these names
  S.defaults = {
    search: "Search", noun: "items", none: "Nothing matches these filters.", clear: "Clear filters",
    groups: [{ field: "category", label: "Category", look: "menu", all: "All", options: [] }],
    sort: [{ label: "Newest", by: "date:desc" }, { label: "A–Z", by: "title:asc" }],
  };
  S.PRESETS = { filters: {} };
  const sortBy = (v) => { const m = /^([a-z0-9_-]{1,40}):(asc|desc)$/.exec(String(v || "").trim().toLowerCase()); return m ? m[1] + ":" + m[2] : ""; };

  S.clean = (c) => {
    c = c && typeof c === "object" ? c : {}; const d = S.defaults;
    const groups = (Array.isArray(c.groups) ? c.groups : d.groups).slice(0, 6).map((g) => {
      g = g && typeof g === "object" ? g : {};
      const seen = new Set();
      const options = (Array.isArray(g.options) ? g.options : []).slice(0, 60).map((o) => (o && typeof o === "object"
        ? { label: str(o.label != null ? o.label : o.value, 60), value: str(o.value != null ? o.value : o.label, 120) }
        : { label: str(o, 60), value: str(o, 120) })).filter((o) => o.label && o.value && !seen.has(o.value) && seen.add(o.value));
      const look = S.LOOKS.includes(g.look) ? g.look : "menu";
      const field = S.field(g.field);
      return { field: S.RESERVED.includes(field) ? "" : field, label: str(g.label || "", 40), look, all: str(g.all == null ? "All" : g.all, 40) || "All",
        find: str(g.find || "Search", 40), multi: !!g.multi && look === "pills", options };
    }).filter((g) => g.field && g.options.length);
    const sseen = new Set();
    const sort = (Array.isArray(c.sort) ? c.sort : c.sort === false ? [] : d.sort).slice(0, 8)
      .map((o) => ({ label: str(o && o.label, 40), by: sortBy(o && o.by) })).filter((o) => o.label && o.by && !sseen.has(o.by) && sseen.add(o.by));
    return { search: c.search === false ? "" : str(c.search == null ? d.search : c.search, 60), groups, sort,
      noun: str(c.noun == null ? d.noun : c.noun, 30), none: str(c.none || d.none, 160), clear: str(c.clear || d.clear, 40),
      label: str(c.label || "Filters", 60), class: cls(c.class), for: /^[A-Za-z][\w-]{0,60}$/.test(String(c.for || "")) ? String(c.for) : "" };
  };

  const IC_SEARCH = '<svg class="gs-f-ic" viewBox="0 0 24 24" width="18" height="18" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/></svg>';
  const IC_DOWN = '<svg class="gs-f-chev" viewBox="0 0 24 24" width="12" height="12" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><path d="m6 9 6 6 6-6"/></svg>';
  S.html = (cfg) => {
    const c = S.clean(cfg);
    const lab = (g) => esc(g.label || g.field);
    const opt = (attr, value, label, on, n) => `<button type="button" class="gs-f-opt${on ? " is-on" : ""}" ${attr}="${esc(value)}" aria-pressed="${on ? "true" : "false"}">`
      + `${esc(label)}${n ? ' <span class="gs-f-n" data-gs-fn></span>' : ""}</button>`;
    const menu = (head, attrs, popCls, inner) => `<div class="gs-f-menu${head.cls || ""}"${attrs} data-gs-fmenu>`
      + `<button type="button" class="gs-f-mbtn" aria-haspopup="true" aria-expanded="false"><span class="gs-f-lab">${head.label}</span> <span class="gs-f-val" data-gs-fval>${esc(head.val)}</span>${IC_DOWN}</button>`
      + `<div class="gs-f-pop${popCls}" data-gs-fpop hidden>${inner}</div></div>`;
    const group = (g) => {
      if (g.look === "menu" || g.look === "select") {
        const find = g.look === "menu";
        return menu({ label: lab(g), val: g.all }, ` data-gs-ff="${esc(g.field)}"`, find ? "" : " gs-f-pop-s",
          (find ? `<label class="gs-f-msearch">${IC_SEARCH}<input type="search" data-gs-fmq placeholder="${esc(g.find)}" aria-label="${esc(g.find)}" autocomplete="off"></label>` : "")
          + `<div class="gs-f-opts" role="group" aria-label="${lab(g)}">${opt("data-gs-fv", "", g.all, true, true)}${g.options.map((o) => opt("data-gs-fv", o.value, o.label, false, true)).join("")}</div>`
          + (find ? `<p class="gs-f-mnone" data-gs-fmnone hidden>No match</p>` : ""));
      }
      return `<div class="gs-f-group" role="group" aria-label="${lab(g)}" data-gs-ff="${esc(g.field)}"${g.multi ? " data-gs-multi" : ""}>`
        + `<button type="button" class="gs-f-opt is-on" data-gs-fv="" aria-pressed="true">${esc(g.all)}</button>`
        + g.options.map((o) => `<button type="button" class="gs-f-opt" data-gs-fv="${esc(o.value)}" aria-pressed="false">${esc(o.label)}</button>`).join("") + `</div>`;
    };
    const sort = c.sort.length ? menu({ label: "Sort", val: c.sort[0].label, cls: " gs-f-sort" }, " data-gs-fsortmenu", " gs-f-pop-s gs-f-pop-end",
      `<div class="gs-f-opts" role="group" aria-label="Sort">${c.sort.map((o, i) => opt("data-gs-fs", o.by, o.label, !i, false)).join("")}</div>`) : "";
    return `<div class="gs-filters${c.class ? " " + c.class : ""}" data-gs-filters${c.for ? ` data-gs-for="${esc(c.for)}"` : ""} role="search" aria-label="${esc(c.label)}" data-gs-name="Filters">`
      + (c.search ? `<label class="gs-f-search">${IC_SEARCH}<input type="search" data-gs-fq placeholder="${esc(c.search)}" aria-label="${esc(c.search)}" autocomplete="off"></label>` : "")
      + `<div class="gs-f-row">${c.groups.map(group).join("")}`
      + `<button type="button" class="gs-f-clear" data-gs-fclear hidden>${esc(c.clear)}</button><span class="gs-f-space"></span>`
      + `<p class="gs-f-count"><span data-gs-fcount></span>${c.noun ? " " + esc(c.noun) : ""}</p>${sort}</div>`
      + `<div class="gs-f-none" data-gs-fnone hidden><p>${esc(c.none)}</p></div></div>`;
  };

  // styles: the layout is low weight (:where) so the site's own CSS wins; the controls' insides are one class deeper
  S.css = [
    ":where(.gs-filters){display:flex;flex-direction:column;gap:20px;min-width:0;max-width:100%}",
    ":where(.gs-f-search,.gs-f-msearch,.gs-f-pop){box-sizing:border-box}",
    ":where(.gs-f-search){display:flex;align-items:center;gap:10px;width:100%;max-width:460px;margin:0 auto;padding:0 16px;min-height:48px;border-radius:12px;background:var(--gs-surface,#f3f3f1);color:var(--gs-muted,#80838f)}",
    ":where(.gs-f-row){display:flex;flex-wrap:wrap;align-items:center;gap:8px 24px}:where(.gs-f-space){flex:1}",
    ":where(.gs-f-lab){color:var(--gs-text,inherit);font-weight:500;white-space:nowrap}",
    ":where(.gs-f-menu){position:relative}",
    ":where(.gs-f-val){color:var(--gs-muted,#80838f)}:where(.gs-f-chev){color:var(--gs-muted,#80838f)}",
    ":where(.gs-f-menu.is-set .gs-f-val,.gs-f-sel.is-set select){color:var(--gs-brand,#2b3bf2)}",
    ".gs-filters :is(.gs-f-search,.gs-f-msearch) input{flex:1;min-width:0;margin:0;border:0;border-radius:0;background:transparent;box-shadow:none;outline:none;-webkit-appearance:none;appearance:none;font:inherit;font-size:15px;color:var(--gs-text,inherit);padding:12px 0}",
    ".gs-filters .gs-f-mbtn{-webkit-appearance:none;appearance:none;border:0;margin:0 -10px;background:transparent;box-shadow:none;font:inherit;font-size:14px;line-height:1.3;display:inline-flex;align-items:center;gap:6px;padding:8px 10px;border-radius:10px;cursor:pointer;color:var(--gs-text,inherit);transition:background-color .15s}",
    ".gs-filters .gs-f-mbtn:hover,.gs-filters .gs-f-mbtn[aria-expanded=true],.gs-filters .gs-f-mbtn:focus-visible{background:var(--gs-surface,#f3f3f1)}",
    ".gs-filters .gs-f-chev{flex:none;transition:transform .2s}.gs-filters .gs-f-mbtn[aria-expanded=true] .gs-f-chev{transform:rotate(180deg)}",
    ".gs-filters .gs-f-pop{position:absolute;top:calc(100% + 8px);left:-10px;z-index:50;width:300px;max-width:calc(100vw - 32px);margin:0;background:var(--gs-bg,#fff);border:1px solid var(--gs-border,rgba(0,0,0,.08));border-radius:14px;box-shadow:0 18px 48px rgba(20,24,60,.14),0 2px 6px rgba(20,24,60,.06);padding:6px;text-align:left}",
    ".gs-filters .gs-f-pop-s{width:max-content;min-width:200px}.gs-filters .gs-f-pop-end{left:auto;right:-10px}",
    ".gs-filters .gs-f-msearch{display:flex;align-items:center;gap:8px;margin:0 0 4px;padding:0 12px;border-radius:9px;background:var(--gs-surface,#f3f3f1);color:var(--gs-muted,#80838f)}",
    ".gs-filters .gs-f-msearch input{padding:9px 0;font-size:14px}.gs-filters .gs-f-msearch .gs-f-ic{width:16px;height:16px}",
    ".gs-filters .gs-f-opts{display:flex;flex-direction:column;gap:2px;max-height:320px;overflow:auto}",
    ".gs-filters .gs-f-pop .gs-f-opt{-webkit-appearance:none;appearance:none;border:0;margin:0;width:100%;min-height:0;background:transparent;box-shadow:none;font:inherit;font-size:14px;font-weight:400;line-height:1.3;letter-spacing:inherit;text-align:left;text-transform:none;display:flex;align-items:center;gap:16px;padding:9px 12px;border-radius:9px;cursor:pointer;color:var(--gs-text,inherit)}",
    ".gs-filters .gs-f-pop .gs-f-opt:hover,.gs-filters .gs-f-pop .gs-f-opt:focus-visible{background:var(--gs-surface,#f3f3f1)}.gs-filters .gs-f-pop .gs-f-opt.is-on{font-weight:600}",
    ".gs-filters .gs-f-pop [data-gs-fs].is-on::after{content:\"\";flex:none;margin-left:auto;width:14px;height:14px;background:currentColor;-webkit-mask:url(\"data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none' stroke='black' stroke-width='2.5' stroke-linecap='round' stroke-linejoin='round'%3E%3Cpath d='m5 12 5 5 9-10'/%3E%3C/svg%3E\") center/contain no-repeat;mask:url(\"data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none' stroke='black' stroke-width='2.5' stroke-linecap='round' stroke-linejoin='round'%3E%3Cpath d='m5 12 5 5 9-10'/%3E%3C/svg%3E\") center/contain no-repeat}",
    ".gs-filters .gs-f-n{margin-left:auto;font-size:12px;font-weight:500;font-variant-numeric:tabular-nums;color:var(--gs-muted,#80838f)}",
    ".gs-filters .gs-f-mnone{margin:0;padding:10px 12px;font-size:14px;color:var(--gs-muted,#80838f)}",
    ".gs-filters :is(.gs-f-pop,.gs-f-clear,.gs-f-none,.gs-f-mnone,.gs-f-opt)[hidden]{display:none}",
    ".gs-filters :is(:focus,:focus-visible){outline:none}",
    ".gs-filters :is(.gs-f-mbtn,.gs-f-opt,.gs-f-clear,input,select):is(:focus,:focus-visible){box-shadow:none}",
    ".gs-filters :is(.gs-f-clear,.gs-f-sel select):focus-visible{text-decoration:underline;text-underline-offset:4px}",
    ".gs-filters .gs-f-group .gs-f-opt:focus-visible{box-shadow:0 0 0 2px var(--gs-bg,#fff),0 0 0 4px var(--gs-muted,#80838f)}",
    ":where(.gs-f-group){display:flex;flex-wrap:wrap;gap:8px}",
    ":where(.gs-f-group .gs-f-opt){appearance:none;border:1px solid var(--gs-border,rgba(0,0,0,.1));background:transparent;color:var(--gs-text,inherit);font:inherit;font-size:14px;font-weight:600;line-height:1;padding:10px 16px;border-radius:999px;cursor:pointer}",
    ":where(.gs-f-group .gs-f-opt.is-on){background:var(--gs-brand,#111);border-color:var(--gs-brand,#111);color:var(--gs-on-brand,#fff)}",
    ":where(.gs-f-count){margin:0;font-size:14px;color:var(--gs-muted,#80838f);white-space:nowrap}",
    ":where(.gs-f-clear){appearance:none;border:0;background:none;font:inherit;font-size:14px;font-weight:600;color:var(--gs-brand,inherit);cursor:pointer;padding:0}",
    ":where(.gs-f-none){padding:48px 16px;text-align:center;color:var(--gs-muted,inherit)}",
    ":where(.gs-f-sel){display:inline-flex;align-items:center;gap:6px;font-size:14px;position:relative}",
    ":where(.gs-f-sel select){appearance:none;-webkit-appearance:none;border:0;background:transparent url(\"data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none' stroke='%2380838f' stroke-width='2.5' stroke-linecap='round'%3E%3Cpath d='m6 9 6 6 6-6'/%3E%3C/svg%3E\") no-repeat right center/12px;font:inherit;font-size:14px;color:var(--gs-muted,#80838f);padding:8px 18px 8px 2px;cursor:pointer;outline:none;field-sizing:content}",
    "[data-gs-generated][data-gs-fout]:not(#gs-fo):not(#gs-fo):not(#gs-fo){display:none!important}",
    "@media (max-width:640px){:where(.gs-f-row){flex-wrap:nowrap;overflow-x:auto;min-width:0;max-width:100%;scrollbar-width:none;gap:14px}:where(.gs-f-row)::-webkit-scrollbar{display:none}:where(.gs-f-count){display:none}:where(.gs-f-menu){position:static}.gs-filters .gs-f-mbtn{margin:0}.gs-filters :is(.gs-f-search,.gs-f-msearch) input{font-size:16px}.gs-filters .gs-f-pop,.gs-filters .gs-f-pop-end{left:16px;right:16px;width:auto;min-width:0;top:auto;margin-top:6px}:where(.gs-filters){position:relative}:where(.gs-f-group){flex-wrap:nowrap}:where(.gs-f-group .gs-f-opt){flex:none}}",
  ].join("\n");

  // the live page (never in the builder)
  S.RUNTIME = `(function(){if(window.__gsFilter)return;window.__gsFilter=1;var ED=function(){return document.documentElement.hasAttribute("data-gs-ed-on")||/[?&]edit=1/.test(location.search)};
var A=function(x,s){return[].slice.call(x.querySelectorAll(s))},low=function(s){return String(s||"").toLowerCase().trim()},own=function(x){var t="";for(var i=0;i<x.childNodes.length;i++)if(x.childNodes[i].nodeType===3)t+=x.childNodes[i].nodeValue;return t.trim()};
function listOf(bar){var f=bar.getAttribute("data-gs-for");if(f){var l=document.getElementById(f);if(l)return l.matches("[data-gs-collection]")?l:l.querySelector("[data-gs-collection]")}
var sec=bar.closest("[data-gs-section]")||bar.parentNode,c=sec&&A(sec,"[data-gs-collection]").filter(function(x){return!bar.contains(x)});if(c&&c.length)return c[0];
var all=A(document,"[data-gs-collection]");for(var i=0;i<all.length;i++)if(bar.compareDocumentPosition(all[i])&4)return all[i];return null}
function hit(have,want){var m=/^(>=|<=|>|<)\\s*(-?[\\d.]+)$/.exec(want);if(m){var b=parseFloat(m[2]);return have.some(function(h){var a=parseFloat(h);if(isNaN(a))return false;return m[1]===">"?a>b:m[1]==="<"?a<b:m[1]===">="?a>=b:a<=b})}want=low(want);return have.indexOf(want)>=0}
function setup(bar){if(bar.__gsf)return;var list=listOf(bar);if(!list)return;bar.__gsf=1;
var items=A(list,"[data-gs-generated]").filter(function(c){return c.closest("[data-gs-collection]")===list&&!(c.parentNode&&c.parentNode.closest&&c.parentNode.closest("[data-gs-generated]"))});items.forEach(function(c,i){c.__gsi=i});
var box=items.length?items[0].parentNode:list,oneBox=items.every(function(i){return i.parentNode===box}),mark=document.createComment("gs-filter-end"),lastIt=items[items.length-1];if(oneBox)box.insertBefore(mark,lastIt?lastIt.nextSibling:null);
var v=function(it,f){return it.getAttribute("data-gs-v-"+f)||""},vals=function(it,f){return v(it,f).split("|").map(low).filter(Boolean)},st={f:{},q:"",sort:""},qs=new URLSearchParams(location.search),sortSel=bar.querySelector("select[data-gs-fsort]"),sortM=bar.querySelector("[data-gs-fsortmenu]"),sortOpts=sortM?A(sortM,"[data-gs-fs]"):[],sb=function(o){return o.getAttribute("data-gs-fs")},kb=0,qIn=bar.querySelector("[data-gs-fq]");
var groups=A(bar,"[data-gs-ff]");
groups.forEach(function(g){var f=g.getAttribute("data-gs-ff"),w=qs.getAll(f).filter(Boolean);if(!g.hasAttribute("data-gs-multi"))w=w.slice(0,1);st.f[f]=w});
if(qIn&&qs.get("q")){st.q=qs.get("q");qIn.value=st.q}
if(sortSel){var s0=qs.get("sort");if(s0&&A(sortSel,"option").some(function(o){return o.value===s0}))sortSel.value=s0;st.sort=sortSel.value}
if(sortM&&sortOpts.length){var s2=qs.get("sort");st.sort=s2&&sortOpts.some(function(o){return sb(o)===s2})?s2:sb(sortOpts[0])}
var seen0={};items.forEach(function(it){var s=it.getAttribute("data-gs-generated");if(seen0[s])return;seen0[s]=1;groups.forEach(function(g){A(g,"[data-gs-fv]").forEach(function(b){var x=b.getAttribute("data-gs-fv");b.__gsn=(b.__gsn||0)+(!x||hit(vals(it,g.getAttribute("data-gs-ff")),x)?1:0)})})});
groups.forEach(function(g){A(g,"[data-gs-fv]").forEach(function(b){var n=b.querySelector("[data-gs-fn]");if(n)n.textContent=b.__gsn||0})});
function paint(){groups.forEach(function(g){var f=g.getAttribute("data-gs-ff"),w=st.f[f]||[];if(g.tagName==="SELECT"){g.value=w[0]||"";var l=g.closest(".gs-f-sel");if(l)l.classList.toggle("is-set",!!w.length);return}
A(g,"[data-gs-fv]").forEach(function(b){var x=b.getAttribute("data-gs-fv"),on=x?w.indexOf(x)>=0:!w.length;b.classList.toggle("is-on",on);b.setAttribute("aria-pressed",on?"true":"false");
if(on&&g.hasAttribute("data-gs-fmenu")){var lab=g.querySelector("[data-gs-fval]");if(lab)lab.textContent=own(b)}});if(g.hasAttribute("data-gs-fmenu"))g.classList.toggle("is-set",!!w.length)});
sortOpts.forEach(function(o){var on=sb(o)===st.sort;o.classList.toggle("is-on",on);o.setAttribute("aria-pressed",on?"true":"false");if(on){var l2=sortM.querySelector("[data-gs-fval]");if(l2)l2.textContent=own(o)}})}
function hay(it){if(it.__gsh==null){var t=[it.textContent];for(var k=0;k<it.attributes.length;k++){var a=it.attributes[k];if(a.name.indexOf("data-gs-v-")===0)t.push(a.value)}it.__gsh=low(t.join(" "))}return it.__gsh}
function ok(it){for(var f in st.f){var w=st.f[f];if(!w.length)continue;var have=vals(it,f);if(!w.some(function(x){return hit(have,x)}))return false}
var words=low(st.q).split(/\\s+/).filter(Boolean);return words.every(function(x){return hay(it).indexOf(x)>=0})}
function cmp(a,b){var p=st.sort.split(":"),f=p[0],d=p[1]==="desc"?-1:1;if(!f)return a.__gsi-b.__gsi;var x=v(a,f),y=v(b,f);
if((x==="")!==(y===""))return x===""?1:-1;var r=(/^-?[\\d.]+$/.test(x)&&/^-?[\\d.]+$/.test(y))?parseFloat(x)-parseFloat(y):x.localeCompare(y,undefined,{numeric:true,sensitivity:"base"});return r?r*d:a.__gsi-b.__gsi}
function apply(push){var n=0,okBy={},frag=document.createDocumentFragment();items.forEach(function(it){var s=it.getAttribute("data-gs-generated");okBy[s]=okBy[s]||ok(it)});
var seen={};items.slice().sort(cmp).forEach(function(it){if(oneBox)frag.appendChild(it);var s=it.getAttribute("data-gs-generated");if(okBy[s]){it.removeAttribute("data-gs-fout");if(!seen[s]){seen[s]=1;n++}}else it.setAttribute("data-gs-fout","")});
if(oneBox)box.insertBefore(frag,mark);
var mine=function(sel){var r=A(bar,sel);if(r.length)return r;var sec=bar.closest("[data-gs-section]");return sec?A(sec,sel).filter(function(x){return!x.closest("[data-gs-filters]")}):[]};var busy=st.q||Object.keys(st.f).some(function(f){return st.f[f].length});mine("[data-gs-fcount]").forEach(function(x){x.textContent=n});mine("[data-gs-fnone]").forEach(function(x){x.hidden=n>0||!(busy&&items.length)});A(bar,"[data-gs-fclear]").forEach(function(x){x.hidden=!busy});paint();
if(push&&window.history&&history.replaceState){var u=new URLSearchParams(location.search);groups.forEach(function(g){var f=g.getAttribute("data-gs-ff");u.delete(f);(st.f[f]||[]).forEach(function(x){u.append(f,x)})});
if(qIn){st.q?u.set("q",st.q):u.delete("q")}if(sortSel||sortOpts.length){var s1=sortSel?sortSel.options[0]&&sortSel.options[0].value:sb(sortOpts[0]);st.sort&&st.sort!==s1?u.set("sort",st.sort):u.delete("sort")}
var t=u.toString();try{history.replaceState(history.state,"",location.pathname+(t?"?"+t:"")+location.hash)}catch(e){}}}
function shut(except){A(bar,"[data-gs-fmenu]").forEach(function(m){if(m===except)return;var p=m.querySelector("[data-gs-fpop]"),b=m.querySelector(".gs-f-mbtn");if(p&&!p.hidden){var had=p.contains(document.activeElement);p.hidden=true;if(b){b.setAttribute("aria-expanded","false");if(had)try{b.focus({preventScroll:true})}catch(x){}}}})}
function opts(m){return A(m,"[data-gs-fpop] .gs-f-opt").filter(function(o){return!o.hidden})}
function mfind(m){var q=m.querySelector("[data-gs-fmq]"),w=low(q&&q.value),k=0;A(m,"[data-gs-fv]").forEach(function(b){var y=!w||low(own(b)).indexOf(w)>=0;b.hidden=!y;if(y)k++});var nn=m.querySelector("[data-gs-fmnone]");if(nn)nn.hidden=k>0}
bar.addEventListener("click",function(e){var mb=e.target.closest&&e.target.closest(".gs-f-mbtn");if(mb&&bar.contains(mb)){e.preventDefault();var m=mb.closest("[data-gs-fmenu]"),p=m.querySelector("[data-gs-fpop]");shut(m);if(p){p.hidden=!p.hidden;mb.setAttribute("aria-expanded",p.hidden?"false":"true");if(!p.hidden){var q=p.querySelector("[data-gs-fmq]");if(q){q.value="";mfind(m);try{q.focus({preventScroll:true})}catch(x){}}else if(kb){var o1=p.querySelector(".gs-f-opt.is-on")||opts(m)[0];if(o1)try{o1.focus({preventScroll:true})}catch(x){}}}}return}
var so=e.target.closest&&e.target.closest("[data-gs-fs]");if(so&&bar.contains(so)){e.preventDefault();st.sort=sb(so);shut();apply(1);return}
var b=e.target.closest&&e.target.closest("[data-gs-fv],[data-gs-fclear]");if(!b||!bar.contains(b))return;e.preventDefault();
if(b.hasAttribute("data-gs-fclear")){for(var f in st.f)st.f[f]=[];st.q="";if(qIn)qIn.value="";return apply(1)}
var g=b.closest("[data-gs-ff]"),f2=g.getAttribute("data-gs-ff"),x=b.getAttribute("data-gs-fv"),w=(st.f[f2]||[]).slice();
if(!x)w=[];else if(g.hasAttribute("data-gs-multi")){var i=w.indexOf(x);i>=0?w.splice(i,1):w.push(x)}else w=w.length===1&&w[0]===x&&!g.hasAttribute("data-gs-fmenu")?[]:[x];st.f[f2]=w;if(g.hasAttribute("data-gs-fmenu"))shut();apply(1)});
bar.addEventListener("input",function(e){if(e.target.matches&&e.target.matches("[data-gs-fmq]"))mfind(e.target.closest("[data-gs-fmenu]"))});
bar.addEventListener("change",function(e){var t=e.target;if(t.matches("select[data-gs-ff]")){st.f[t.getAttribute("data-gs-ff")]=t.value?[t.value]:[];apply(1)}else if(t===sortSel){st.sort=sortSel.value;apply(1)}});
document.addEventListener("click",function(e){if(!bar.contains(e.target))shut()});document.addEventListener("keydown",function(e){kb=1;if(e.key==="Escape")shut()});document.addEventListener("mousedown",function(){kb=0},true);
bar.addEventListener("focusout",function(e){var m=e.target.closest&&e.target.closest("[data-gs-fmenu]");if(m&&e.relatedTarget&&!m.contains(e.relatedTarget))shut()});
bar.addEventListener("keydown",function(e){if(e.key!=="ArrowDown"&&e.key!=="ArrowUp")return;var m=e.target.closest&&e.target.closest("[data-gs-fmenu]"),p=m&&m.querySelector("[data-gs-fpop]");if(!p||p.hidden)return;var l=opts(m);if(!l.length)return;e.preventDefault();var i=l.indexOf(document.activeElement);i=i<0?(e.key==="ArrowDown"?0:l.length-1):(i+(e.key==="ArrowDown"?1:-1)+l.length)%l.length;try{l[i].focus({preventScroll:true})}catch(x){}});
if(qIn){var tm;qIn.addEventListener("input",function(){clearTimeout(tm);tm=setTimeout(function(){st.q=qIn.value;apply(1)},120)})}
apply(0)}
function go(){if(ED())return;A(document,"[data-gs-filters]").forEach(setup)}
if(document.readyState==="loading")document.addEventListener("DOMContentLoaded",go);else go()})();`;
  S.STYLE_ID = "gs-filter-style"; S.SCRIPT_ID = "gs-filter-js";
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
  if (cmd === "filters") {
    let cfg = {}; try { cfg = arg ? JSON.parse(arg) : {}; } catch (e) { console.error("The settings aren't valid JSON: " + e.message); process.exit(2); }
    process.stdout.write(S.html(cfg) + "\n");
    process.stderr.write("Paste this above the CMS list, in the same section (or give \"for\": the list's id). Then run: node /opt/gsws/gsfilter.js css <that page>.html\n");
  } else if (cmd === "css" && arg) {
    if (!fs.existsSync(arg)) { console.error("No such page: " + arg); process.exit(2); }
    const before = fs.readFileSync(arg, "utf8"), after = S.withHead(before);
    if (after !== before) fs.writeFileSync(arg, after);
    console.log(after !== before ? "Filter styles added to " + arg : "Filter styles already in " + arg);
  } else {
    console.error("Usage: node /opt/gsws/gsfilter.js filters '<json>'  |  css <page.html>"); process.exit(2);
  }
}
