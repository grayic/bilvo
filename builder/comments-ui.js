// The Comments button in the bottom tray (2026-11-10: comments on each website; "not on top, add a comment icon on the bottom tray"). It shows how many notes are
// open on this site and opens the comments viewer (view.html) over the editor: every page, pins, replies, Resolve. The
// owner gets a small notice here when a new note comes in (and an email from the server, at most every 10 minutes).
(() => {
  const P = window.P || "";
  const $ = (id) => document.getElementById(id);
  const on = () => !!(typeof GS !== "undefined" && GS.me && (GS.me.collab || (GS.ws && GS.ws.shared)) && GS.ws && GS.site && (location.hash === "#/site" || location.hash.startsWith("#/shared/")));
  const ref = () => GS.ws.shared ? GS.ws.id : GS.site;
  const state = { key: "", last: 0, open: 0, see: false, t: 0 };
  const ICON = '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20.5 12a8.5 8.5 0 0 1-12.3 7.6L3.5 20.5l.9-4.6A8.5 8.5 0 1 1 20.5 12Z"/><path d="M8.5 10.5h7M8.5 13.5h4.5"/></svg>';

  // the button sits at the end of the drawing tray when that tray shows; otherwise in a small tray of its own, same place
  function own() {
    let t = $("cmTray"); const cv = $("canvas"); if (!cv) return null;
    if (!t) { t = document.createElement("div"); t.id = "cmTray"; t.className = "draw cm-tray"; t.setAttribute("role", "toolbar"); t.setAttribute("aria-label", "Comments"); cv.appendChild(t); }
    return t;
  }
  function button() {
    const tray = $("drawC"), useTray = tray && !tray.hidden;
    let b = $("cmBtn");
    if (!b) { b = document.createElement("button"); b.type = "button"; b.id = "cmBtn"; b.className = "cm-tool"; b.dataset.tip = "Comments"; b.dataset.key = ""; b.onclick = openViewer; }
    let sep = $("cmSep");
    if (!sep) { sep = document.createElement("i"); sep.id = "cmSep"; sep.className = "dr-sep"; sep.setAttribute("aria-hidden", "true"); }
    const home = useTray ? tray : own(); if (!home) return null;
    // just before Ask AI, which stays on the very right (2026-11-10)
    if (useTray) { const ai = tray.querySelector(".dr-magic"), at = (ai && ai.previousElementSibling && ai.previousElementSibling.classList.contains("dr-sep") ? ai.previousElementSibling : ai) || tray.querySelector(".draw-tip");
      if (b.parentNode !== tray || b.nextElementSibling !== at) { tray.insertBefore(sep, at); tray.insertBefore(b, at); } }
    else if (b.parentNode !== home) { sep.remove(); home.appendChild(b); }
    const t = $("cmTray");
    if (t) {
      t.hidden = useTray || !b.isConnected || b.parentNode !== t || !on() || !state.see;
      if (!t.hidden) { const st = $("stage"), cv = $("canvas"); if (st && cv) { const A = cv.getBoundingClientRect(), R = st.getBoundingClientRect(); t.style.left = Math.round(R.left - A.left + R.width / 2) + "px"; } }
    }
    return b;
  }
  function draw() {
    const b = button(); if (!b) return;
    const show = on() && state.see;
    b.hidden = !show; const sep = $("cmSep"); if (sep) sep.hidden = !show;
    b.classList.toggle("has", !!state.open);
    b.innerHTML = `${ICON}${state.open ? `<i>${state.open > 99 ? "99+" : state.open}</i>` : ""}`;
    b.setAttribute("aria-label", state.open ? `Comments, ${state.open} open` : "Comments");
    b.dataset.tip = state.open ? `Comments · ${state.open} open` : "Comments";
  }
  // the drawing tray shows / hides as the mode changes: the button follows it at once
  let watched = null;
  setInterval(() => { const t = $("drawC"); if (t && t !== watched && window.MutationObserver) { watched = t; new MutationObserver(draw).observe(t, { attributes: true, attributeFilter: ["hidden"] }); } }, 1000);
  addEventListener("resize", () => draw());
  async function refresh() {
    if (!on()) { draw(); return; }
    const k = (GS.ws.id || "") + "|" + GS.site;
    try {
      const r = await fetch(`${P}/api/comments/count?site=${encodeURIComponent(ref())}`, { credentials: "same-origin" });
      if (!r.ok) { state.see = false; draw(); return; }
      const d = await r.json();
      if (k === state.key && d.last > state.last && d.open > state.open && !$("cmOver") && !state.quiet && window.toast) toast("New comment on this site. Open Comments in the bottom bar to read it.");
      state.quiet = false; state.key = k; state.last = d.last || 0; state.open = d.open || 0; state.see = !!d.see;
    } catch (e) {}
    draw();
  }
  function openViewer() {
    if ($("cmOver")) return;
    const pg = (window.Editor && Editor.page) || "index.html";
    const o = document.createElement("div"); o.id = "cmOver"; o.className = "cm-over";
    o.innerHTML = `<iframe title="Comments" src="${P}/review?site=${encodeURIComponent(ref())}&page=${encodeURIComponent(pg)}&embed=1&list=1&place=1"></iframe>`;
    document.body.appendChild(o);
  }
  function closeViewer() { const o = $("cmOver"); if (o) { o.remove(); state.quiet = true; refresh(); } }      // my own notes: no "new comment" notice
  addEventListener("message", (e) => {
    if (e.origin !== location.origin || !e.data || e.data.gsw !== "view") return;
    if (e.data.kind === "close") closeViewer();
  });
  window.GSComments = { refresh, open: openViewer, close: closeViewer };
  // follows the open site; asks the server once a minute (and right away when the site changes)
  setInterval(() => {
    const k = typeof GS !== "undefined" && GS.ws ? (GS.ws.id || "") + "|" + (GS.site || "") : "";
    if (k !== state.key || Date.now() - state.t > 60000) { state.t = Date.now(); if (k !== state.key) { state.open = 0; state.last = 0; state.see = false; } refresh().then(() => { state.key = k; }); }
    else draw();
  }, 2000);
})();
