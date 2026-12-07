// Interactions (bug reports 2026-11-10, Framer-style): on any element, "when clicked / hovered → show, hide, show-or-hide,
// scroll to, or close" another element; an element can start hidden and open as an overlay (a menu, a dropdown, a popup);
// Drag (move it around, or snap back) and Lightbox (a picture opens full screen).
// Saved in the page as plain attributes, so nothing breaks without them:
//   trigger  data-gs-on="click toggle k3f9aa,hover show self"   (rules: trigger, action, target id or self)
//   target   data-gs-iid="k3f9aa"  data-gs-start="hidden"  data-gs-overlay
//   effects  data-gs-drag="" | "back"    data-gs-lightbox (on a picture)
// A small script + style in the page's <head> (#gs-int-js / #gs-int-style) makes them work on the live site and in Preview;
// in the builder nothing moves or hides, so every part stays easy to edit.
(function () {
  const GI = window.GSInt = {};
  const esc = (s) => String(s ?? "").replace(/[&<>"'`]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;", "`": "&#96;" })[c]);
  const E = () => window.Editor, I = () => window.Inspector;
  const say = (m) => { if (window.toast) toast(m); };
  GI.CSS = `.gs-int-on [data-gs-start=hidden]:not([data-gs-shown]),.gs-int-on [data-gs-hid]{display:none!important}
.gs-int-on [data-gs-hvh]{opacity:0!important}
.gs-int-on [data-gs-overlay][data-gs-shown]{position:fixed!important;inset:0!important;margin:auto!important;z-index:1000!important;width:min(92vw,var(--gs-ov-w,560px))!important;height:fit-content!important;max-height:90vh!important;overflow:auto!important;box-shadow:0 30px 80px rgba(0,0,0,.35)}
html.gs-ov-open::after{content:"";position:fixed;inset:0;z-index:999;background:rgba(10,10,14,.55);backdrop-filter:blur(2px)}
html.gs-ov-open{overflow:hidden}
.gs-int-on [data-gs-on]{cursor:pointer}
.gs-int-on [data-gs-drag]{cursor:grab;touch-action:none;user-select:none}
.gs-int-on [data-gs-drag].gs-dragging{cursor:grabbing}
.gs-int-on img[data-gs-lightbox]{cursor:zoom-in}
.gs-lb{position:fixed;inset:0;z-index:1001;display:grid;place-items:center;background:rgba(10,10,14,.88);cursor:zoom-out;animation:gsLb .18s ease}
.gs-lb img{max-width:92vw;max-height:90vh;border-radius:8px;box-shadow:0 30px 80px rgba(0,0,0,.5)}
@keyframes gsLb{from{opacity:0}to{opacity:1}}
@media (prefers-reduced-motion:reduce){.gs-lb{animation:none}}`;
  GI.RUNTIME = `(function(){var R=document.documentElement;if(R.hasAttribute("data-gs-ed-on")||/[?&]edit=1/.test(location.search))return;R.classList.add("gs-int-on");
function T(id,me){return id==="self"?me:document.querySelector('[data-gs-iid="'+id+'"]')}
function ov(){R.classList.toggle("gs-ov-open",!!document.querySelector("[data-gs-overlay][data-gs-shown]"))}
function trapped(t){for(var a=t.parentElement;a&&a!==document.body;a=a.parentElement){var c=getComputedStyle(a);if(c.transform!=="none"||c.filter!=="none"||c.perspective!=="none"||(c.contain||"").indexOf("paint")>=0||c.backdropFilter&&c.backdropFilter!=="none")return true}return false}
function set(t,o,soft){if(!t)return;var O=t.hasAttribute("data-gs-overlay");if(o){if(O&&!t.__ph&&trapped(t)){t.__ph=document.createComment("gs-overlay");t.before(t.__ph);document.body.appendChild(t)}t.removeAttribute("data-gs-hid");t.removeAttribute("data-gs-hvh");t.setAttribute("data-gs-shown","");t.removeAttribute("hidden")}else{t.removeAttribute("data-gs-shown");if(t.getAttribute("data-gs-start")!=="hidden")t.setAttribute(soft?"data-gs-hvh":"data-gs-hid","");if(t.__ph){t.__ph.replaceWith(t);t.__ph=null}}if(O)ov()}
function unshow(t){if(!t)return;t.removeAttribute("data-gs-shown");if(t.__ph){t.__ph.replaceWith(t);t.__ph=null}if(t.hasAttribute("data-gs-overlay"))ov()}
function snap(t){return[t.hasAttribute("data-gs-shown"),t.hasAttribute("data-gs-hid"),t.hasAttribute("data-gs-hvh")]}
function back(t,w){if(w[0]&&!t.hasAttribute("data-gs-shown"))set(t,1);else if(!w[0]&&t.hasAttribute("data-gs-shown"))unshow(t);["data-gs-hid","data-gs-hvh"].forEach(function(k,i){if(w[i+1])t.setAttribute(k,"");else t.removeAttribute(k)})}
function shown(t){return !t.hasAttribute("data-gs-hid")&&!t.hasAttribute("data-gs-hvh")&&(t.hasAttribute("data-gs-shown")||(t.getAttribute("data-gs-start")!=="hidden"&&getComputedStyle(t).display!=="none"))}
function act(a,t,me,soft){if(!t)return;if(a==="show")set(t,1);else if(a==="hide")set(t,0,soft);else if(a==="toggle")set(t,!shown(t),soft);else if(a==="scroll")t.scrollIntoView({behavior:matchMedia("(prefers-reduced-motion: reduce)").matches?"auto":"smooth",block:"start"});else if(a==="close"){var o=me.closest("[data-gs-overlay][data-gs-shown],[data-gs-start=hidden][data-gs-shown]")||t;unshow(o)}}
function wire(me){if(me.__gi)return;me.__gi=1;(me.getAttribute("data-gs-on")||"").split(",").forEach(function(r){var p=r.trim().split(/\\s+/);if(p.length<2)return;var on=p[0],a=p[1],id=p[2]||"self";
if(on==="click")me.addEventListener("click",function(e){var t=T(id,me);if(!t)return;if(me.tagName==="A"&&/^#?$/.test(me.getAttribute("href")||"")||a!=="scroll")e.preventDefault();e.stopPropagation();act(a,t,me)});
else if(on==="hover"){var tm,was=null,t0=function(){return T(id,me)},leave=function(){clearTimeout(tm);tm=setTimeout(function(){var t=t0();if(t&&was)back(t,was);was=null},180)};
me.addEventListener("mouseenter",function(){clearTimeout(tm);var t=t0();if(!t)return;if(a==="scroll"){act(a,t,me);return}if(!was)was=snap(t);act(a,t,me,1)});me.addEventListener("mouseleave",leave);var t=t0();if(t&&t!==me){t.addEventListener("mouseenter",function(){clearTimeout(tm)});t.addEventListener("mouseleave",leave)}}})}
function drag(el){if(el.__gd)return;el.__gd=1;var back=el.getAttribute("data-gs-drag")==="back",x0=0,y0=0,dx=0,dy=0,on=0;
el.addEventListener("pointerdown",function(e){if(e.button>0)return;on=1;x0=e.clientX-dx;y0=e.clientY-dy;el.setPointerCapture(e.pointerId);el.classList.add("gs-dragging");el.style.transition="none"});
el.addEventListener("pointermove",function(e){if(!on)return;dx=e.clientX-x0;dy=e.clientY-y0;el.style.translate=dx+"px "+dy+"px"});
var up=function(){if(!on)return;on=0;el.classList.remove("gs-dragging");if(back){el.style.transition="translate .45s cubic-bezier(.34,1.56,.64,1)";dx=dy=0;el.style.translate="0px 0px"}};el.addEventListener("pointerup",up);el.addEventListener("pointercancel",up);
el.addEventListener("dragstart",function(e){e.preventDefault()})}
function lb(img){if(img.__gl)return;img.__gl=1;img.addEventListener("click",function(e){e.preventDefault();e.stopPropagation();var b=document.createElement("div");b.className="gs-lb";b.setAttribute("role","dialog");b.setAttribute("aria-label","Picture");
var i=document.createElement("img");i.src=img.currentSrc||img.src;i.alt=img.alt||"";b.appendChild(i);var x=function(){b.remove();removeEventListener("keydown",k)},k=function(e){if(e.key==="Escape")x()};b.onclick=x;addEventListener("keydown",k);document.body.appendChild(b)})}
function run(){[].forEach.call(document.querySelectorAll("[data-gs-on]"),wire);[].forEach.call(document.querySelectorAll("[data-gs-drag]"),drag);[].forEach.call(document.querySelectorAll("img[data-gs-lightbox]"),lb)}
document.addEventListener("click",function(e){var o=document.querySelectorAll("[data-gs-overlay][data-gs-shown]");if(!o.length)return;[].forEach.call(o,function(x){if(!x.contains(e.target))unshow(x)})});
document.addEventListener("keydown",function(e){if(e.key==="Escape")[].forEach.call(document.querySelectorAll("[data-gs-overlay][data-gs-shown],[data-gs-start=hidden][data-gs-shown]"),function(x){unshow(x)})});
if(document.readyState==="loading")document.addEventListener("DOMContentLoaded",run);else run()})();`;
  GI.STYLE_ID = "gs-int-style"; GI.SCRIPT_ID = "gs-int-js";
  // the page carries the style + script while anything on it uses them (and loses them with the last one)
  GI.sync = (d) => {
    d = d || (E() && E().getDoc && E().getDoc()); if (!d || !d.head) return false;
    const used = !!d.querySelector("[data-gs-on], [data-gs-start], [data-gs-overlay], [data-gs-drag], [data-gs-lightbox]");
    let st = d.getElementById(GI.STYLE_ID), js = d.getElementById(GI.SCRIPT_ID), ch = false;
    if (!used) { if (st) { st.remove(); ch = true; } if (js) { js.remove(); ch = true; } return ch; }
    if (!st) { st = d.createElement("style"); st.id = GI.STYLE_ID; d.head.appendChild(st); ch = true; }
    if (st.textContent !== GI.CSS) { st.textContent = GI.CSS; ch = true; }
    if (!js) { js = d.createElement("script"); js.id = GI.SCRIPT_ID; d.head.appendChild(js); ch = true; }
    if (js.textContent !== GI.RUNTIME) { js.textContent = GI.RUNTIME; ch = true; }
    return ch;
  };

  const rulesOf = (el) => (el.getAttribute("data-gs-on") || "").split(",").map((r) => r.trim().split(/\s+/)).filter((p) => p.length >= 2).map(([on, act, id]) => ({ on, act, id: id || "self" }));
  const writeRules = (el, rs) => { const v = rs.map((r) => [r.on, r.act, r.id].join(" ")).join(","); if (v) el.setAttribute("data-gs-on", v); else el.removeAttribute("data-gs-on"); };
  const byId = (d, id) => d.querySelector(`[data-gs-iid="${CSS.escape(id)}"]`);
  const idFor = (t) => { let id = t.getAttribute("data-gs-iid"); if (!id) { id = (t.getAttribute("data-gs-id") || Math.random().toString(36).slice(2, 8)).replace(/[^\w-]/g, ""); t.setAttribute("data-gs-iid", id); } return id; };
  const ON = { click: "Clicked", hover: "Hovered" };
  const ACT = { toggle: "Show / hide", show: "Show", hide: "Hide", scroll: "Scroll to", close: "Close the overlay" };
  const nameOf = (el) => (E() && E().nameOf ? E().nameOf(el) : el.tagName.toLowerCase()) || "element";
  const draft = new WeakMap();                              // an interaction being made: { on, act, id }

  GI.panel = (el) => {
    if (!el) return "";
    const d = el.ownerDocument, rs = rulesOf(el), dr = draft.get(el), isImg = el.tagName === "IMG";
    const tName = (id) => id === "self" ? "This element" : (byId(d, id) ? nameOf(byId(d, id)) : "Missing — pick it again");
    const usedBy = [...d.querySelectorAll("[data-gs-on]")].filter((x) => rulesOf(x).some((r) => r.id === el.getAttribute("data-gs-iid")) && x !== el);
    // "Starts shown / hidden" and "Opens as" only matter for something another element opens (a menu, a popup)
    const tgt = usedBy.length > 0 || el.hasAttribute("data-gs-start") || el.hasAttribute("data-gs-overlay") || rulesOf(el).some((r) => r.id === "self");
    const opt = (o, v) => Object.entries(o).map(([k, l]) => `<option value="${k}"${v === k ? " selected" : ""}>${l}</option>`).join("");
    return `<section class="pg gi">
      <h4 title="Make something happen when this is clicked or hovered. Works on the live site and in Preview; here everything stays visible and still."><span>Interactions</span><button class="pg-plus" data-giadd title="Add an interaction" aria-label="Add an interaction"><svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><path d="M12 5v14M5 12h14"/></svg></button></h4>
      ${rs.length ? rs.map((r, i) => `<div class="gi-rule"><span class="gi-w">When ${(ON[r.on] || r.on).toLowerCase()}</span><b>${ACT[r.act] || r.act}</b><span class="gi-t">${esc(r.act === "close" ? "" : tName(r.id))}</span><button class="pg-x" data-girm="${i}" title="Remove" aria-label="Remove"><svg viewBox="0 0 24 24" width="12" height="12" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><path d="M6 6l12 12M18 6L6 18"/></svg></button></div>`).join("")
        : ""}
      ${dr ? `<div class="gi-new">
        <div class="pr"><span class="pl"><span>When</span></span><div class="pc"><label class="sf"><select data-gi="on">${opt(ON, dr.on)}</select></label></div></div>
        <div class="pr"><span class="pl"><span>Do</span></span><div class="pc"><label class="sf"><select data-gi="act">${opt(ACT, dr.act)}</select></label></div></div>
        ${dr.act === "close" ? "" : `<div class="pr"><span class="pl"><span>What</span></span><div class="pc"><button type="button" class="cf gi-pick" data-gipick><span>${esc(dr.id ? tName(dr.id) : "Pick it on the page")}</span></button>${dr.id && dr.id !== "self" ? `<button type="button" class="ibtn gi-up" data-giup title="Use the box around it instead"><svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M12 19V5M6 11l6-6 6 6"/></svg></button>` : ""}</div></div>`}
        <div class="gi-acts"><button type="button" class="btn sm" data-gix>Cancel</button><button type="button" class="btn sm light" data-giok${dr.act !== "close" && !dr.id ? " disabled" : ""}>Add</button></div></div>` : ""}
      <div class="gi-sep"></div>
      ${tgt ? `<p class="gi-tg">Opened by ${usedBy.length ? esc(usedBy.map(nameOf).slice(0, 2).join(", ")) : "a click"}: how it shows</p>
      <div class="pr"><span class="pl"><span>Starts</span></span><div class="pc"><div class="segs"><button data-gistart="" class="${el.getAttribute("data-gs-start") === "hidden" ? "" : "on"}">Shown</button><button data-gistart="hidden" class="${el.getAttribute("data-gs-start") === "hidden" ? "on" : ""}" title="Hidden until an interaction shows it (stays visible here in the builder)">Hidden</button></div></div></div>       <div class="pr"><span class="pl"><span>Opens as</span></span><div class="pc"><div class="segs"><button data-giov="" class="${el.hasAttribute("data-gs-overlay") ? "" : "on"}">In place</button><button data-giov="1" class="${el.hasAttribute("data-gs-overlay") ? "on" : ""}" title="A window over the page, with the page dimmed behind it">Overlay</button></div></div></div>` : ""}
      ${isImg ? `<div class="pr"><span class="pl"><span>Full screen on click</span></span><div class="pc"><div class="segs"><button data-gilb="" class="${el.hasAttribute("data-gs-lightbox") ? "" : "on"}">Off</button><button data-gilb="1" class="${el.hasAttribute("data-gs-lightbox") ? "on" : ""}" title="A click opens the picture full screen">On</button></div></div></div>` : ""}

    </section>`;
  };

  // copies (Duplicate, Paste) never share a target name with the original: theirs is dropped
  GI.fresh = (root) => { const d = root.ownerDocument; [root, ...root.querySelectorAll("[data-gs-iid]")].forEach((x) => { const id = x.getAttribute && x.getAttribute("data-gs-iid"); if (id && [...d.querySelectorAll(`[data-gs-iid="${CSS.escape(id)}"]`)].length > 1) x.removeAttribute("data-gs-iid"); }); };
  // "Can be dragged" lives in the Motion section (2026-11-16: drag is how it moves; the inspector puts it there)
  GI.dragRow = (el) => `<div class="pr"><span class="pl"><span>Draggable</span></span><div class="pc"><div class="segs"><button data-gidrag="off" class="${el.hasAttribute("data-gs-drag") ? "" : "on"}">Off</button><button data-gidrag="" class="${el.getAttribute("data-gs-drag") === "" ? "on" : ""}" title="Visitors can move it around">Free</button><button data-gidrag="back" class="${el.getAttribute("data-gs-drag") === "back" ? "on" : ""}" title="Springs back when let go">Snap</button></div></div></div>`;
  // the Motion panel's "Can be dragged" card: v = null (off), "" (free) or "back" (springs back)
  GI.setDrag = (el, v) => { if (!el) return; E().markStep && E().markStep();
    if (v == null) el.removeAttribute("data-gs-drag"); else el.setAttribute("data-gs-drag", v);
    GI.sync(el.ownerDocument); E().markDirty(); };
  GI.wireDrag = (box, el) => {
    if (!box || !el) return;
    box.querySelectorAll("[data-gidrag]").forEach((b) => b.onclick = () => { E().markStep && E().markStep();
      if (b.dataset.gidrag === "off") el.removeAttribute("data-gs-drag"); else el.setAttribute("data-gs-drag", b.dataset.gidrag);
      GI.sync(el.ownerDocument); E().markDirty(); I().show(el); });
  };
  GI.wire = (box, el) => {
    const sec = box.querySelector(".gi"); if (!sec || !el) return;
    if (E().pickFor && !draft.get(el)) E().pickFor = null;
    const done = () => { GI.sync(el.ownerDocument); E().markDirty(); I().show(el); };
    const step = () => { E().markStep && E().markStep(); };
    sec.querySelector("[data-giadd]").onclick = () => { draft.set(el, { on: "click", act: "toggle", id: "" }); I().show(el); };
    sec.querySelectorAll("[data-girm]").forEach((b) => b.onclick = () => { step(); const rs = rulesOf(el); rs.splice(+b.dataset.girm, 1); writeRules(el, rs); done(); });
    const dr = draft.get(el);
    if (dr) {
      sec.querySelectorAll("[data-gi]").forEach((s) => s.onchange = () => { dr[s.dataset.gi] = s.value; I().show(el); });
      const pk = sec.querySelector("[data-gipick]");
      if (pk) pk.onclick = () => {
        say("Click the element on the page it should " + ({ toggle: "show and hide", show: "show", hide: "hide", scroll: "scroll to" }[dr.act] || "use") + ". Press Esc to stop.");
        pk.querySelector("span").textContent = "Click it on the page…"; pk.classList.add("on");
        const stop = (ev) => { if (ev.key === "Escape") { E().pickFor = null; removeEventListener("keydown", stop, true); I().show(el); } };
        addEventListener("keydown", stop, true);
        E().pickFor = (t) => { removeEventListener("keydown", stop, true); if (!t || t === el.ownerDocument.body) { E().select(el); return; }
          dr.id = t === el ? "self" : idFor(t); E().select(el); };
      };
      const up = sec.querySelector("[data-giup]");
      if (up) up.onclick = () => { const t = byId(el.ownerDocument, dr.id), p = t && t.parentElement; if (!p || p === el.ownerDocument.body || p === el.ownerDocument.documentElement) return; dr.id = p === el ? "self" : idFor(p); I().show(el); };
      sec.querySelector("[data-gix]").onclick = () => { E().pickFor = null; draft.delete(el); I().show(el); };
      sec.querySelector("[data-giok]").onclick = () => {
        if (dr.act !== "close" && !dr.id) return;
        E().pickFor = null; step(); const rs = rulesOf(el); rs.push({ on: dr.on, act: dr.act, id: dr.act === "close" ? "self" : dr.id }); writeRules(el, rs); draft.delete(el);
        // a show / show-hide target usually starts hidden: offer it at once
        const t = dr.id && dr.id !== "self" ? byId(el.ownerDocument, dr.id) : null;
        if (t && (dr.act === "toggle" || dr.act === "show") && !t.hasAttribute("data-gs-start")) { t.setAttribute("data-gs-start", "hidden"); say(`“${nameOf(t)}” now starts hidden on the live site and shows when ${ON[dr.on].toLowerCase()}.`); }
        done();
      };
    }
    sec.querySelectorAll("[data-gistart]").forEach((b) => b.onclick = () => { step(); if (b.dataset.gistart) el.setAttribute("data-gs-start", "hidden"); else el.removeAttribute("data-gs-start"); idFor(el); done(); });
    sec.querySelectorAll("[data-giov]").forEach((b) => b.onclick = () => { step(); if (b.dataset.giov) { el.setAttribute("data-gs-overlay", ""); if (!el.hasAttribute("data-gs-start")) el.setAttribute("data-gs-start", "hidden"); } else el.removeAttribute("data-gs-overlay"); idFor(el); done(); });
    sec.querySelectorAll("[data-gilb]").forEach((b) => b.onclick = () => { step(); if (b.dataset.gilb) el.setAttribute("data-gs-lightbox", ""); else el.removeAttribute("data-gs-lightbox"); done(); });
  };
})();
