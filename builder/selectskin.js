// Every dropdown in the builder opens our own list (2026-11-14: "Every dropdown in the builder must be branded inside our
// builder"). The panels keep their <select> (its closed look is already ours, and all their code reads / sets its value and
// listens for "change"); only the list that opens is replaced: the browser's grey system menu never shows. A select opts out
// with data-native; multi-selects and list boxes (size > 1) stay as they are. Works for selects added at any time.
// ONE placement rule for every pop-up and dropdown list (QA 2026-11-22 G1: B7's field-type list was cut off by the Add field
// window, the colour picker ran off the bottom). Float.place(pop, anchor) puts it under the anchor, or above when there is more
// room there; it never goes past the window's edges (8px), a list taller than the room scrolls inside, and it is position: fixed,
// so no scrolling panel or window around the anchor can cut it off. Every in-place dropdown list (.vdd > .vdd-m, opened by
// any of the panels' own code) floats by this rule by itself the moment it shows, and follows its button when a panel scrolls.
(() => {
  if (window.Float) return;
  const M = 8, clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  // a transformed / filtered ancestor (a dialog's backdrop blur) is where a fixed box's 0,0 sits: measured, never assumed
  const origin = (el) => {
    for (let p = el.parentElement; p && p !== document.documentElement; p = p.parentElement) {
      const s = getComputedStyle(p);
      if (s.transform !== "none" || s.filter !== "none" || (s.backdropFilter && s.backdropFilter !== "none") || (s.webkitBackdropFilter && s.webkitBackdropFilter !== "none")
        || s.perspective !== "none" || /transform|filter|perspective/.test(s.willChange) || /paint|layout|strict|content/.test(s.contain)) {
        const r = p.getBoundingClientRect(); return [r.left + p.clientLeft, r.top + p.clientTop];
      }
    }
    return [0, 0];
  };
  // o: { gap, side: "down" | "up" (preferred), x: left edge to keep (default: the anchor's), width, maxHeight (its own cap) }
  function place(el, anchor, o = {}) {
    const vw = innerWidth, vh = innerHeight, gap = o.gap ?? 6;
    const r = anchor && anchor.getBoundingClientRect ? anchor.getBoundingClientRect() : anchor;
    const st = el.style; st.position = "fixed"; st.right = "auto"; st.bottom = "auto"; st.margin = "0"; st.maxHeight = "none";
    if (o.width != null) st.width = st.minWidth = st.maxWidth = Math.min(o.width, vw - 2 * M) + "px";   // a % width in its CSS would now mean the window
    const w = Math.min(el.offsetWidth, vw - 2 * M), full = el.scrollHeight, cap = o.maxHeight || Infinity, h = Math.min(full, cap);
    const below = vh - r.bottom - gap - M, above = r.top - gap - M;
    const up = o.side === "up" ? !(h > above && below > above) : h > below && above > below;
    const room = Math.max(60, up ? above : below), hh = Math.min(h, room);
    if (full > hh) { st.maxHeight = hh + "px"; st.overflowY = "auto"; }
    const x = clamp(o.x ?? r.left, M, vw - M - w), y = clamp(up ? r.top - gap - hh : r.bottom + gap, M, Math.max(M, vh - M - hh));
    const [ox, oy] = origin(el); st.left = Math.round(x - ox) + "px"; st.top = Math.round(y - oy) + "px";
    el.classList.toggle("fl-up", up); return { up, x, y, w, h: hh };
  }
  // in-place dropdown lists: measured where their own CSS puts them (width, left edge, opening up or down), then floated
  const open = new Set();
  function floatMenu(m) {
    const a = m.parentElement; if (!a || !a.isConnected) return;
    if (!m.dataset.float) {
      // layout numbers (offset*), never the box on screen: its opening animation scales it
      m._flCss = m.style.cssText; const own = m.offsetParent === a, ar = a.getBoundingClientRect(), mr = m.getBoundingClientRect();
      const cs = getComputedStyle(m), cap = parseFloat(cs.maxHeight);
      m._fl = { dx: own ? m.offsetLeft + a.clientLeft : mr.left - ar.left, width: m.offsetWidth, side: (own ? m.offsetTop < 0 : mr.top < ar.top) ? "up" : "down", maxHeight: cap > 0 ? cap : 0 };
      m.dataset.float = "1"; open.add(m);
    }
    const f = m._fl, ar = a.getBoundingClientRect(), b = a.querySelector(":scope > .vdd-b") || a;
    place(m, b.getBoundingClientRect(), { x: ar.left + f.dx, width: f.width, side: f.side, maxHeight: f.maxHeight || Math.max(240, innerHeight * .6) });
  }
  function unfloat(m) { if (!m.dataset.float) return; delete m.dataset.float; m.style.cssText = m._flCss || ""; m.classList.remove("fl-up"); open.delete(m); }
  const isMenu = (n) => n && n.nodeType === 1 && n.classList.contains("vdd-m") && !n.classList.contains("gss-m") && n.parentElement && n.parentElement.classList.contains("vdd");
  const shown = (m) => m.isConnected && !m.hidden && getComputedStyle(m).display !== "none";
  new MutationObserver((recs) => {
    for (const r of recs) {
      if (r.type === "attributes") { if (isMenu(r.target)) (shown(r.target) ? floatMenu : unfloat)(r.target); continue; }
      r.addedNodes.forEach((n) => { if (isMenu(n) && shown(n)) floatMenu(n); });
      r.removedNodes.forEach((n) => { if (n.nodeType === 1 && open.has(n)) unfloat(n); });
    }
  }).observe(document.documentElement, { subtree: true, childList: true, attributes: true, attributeFilter: ["hidden"] });
  // a panel scrolls or the window changes size: the open list stays with its button (not when the list itself scrolls)
  const follow = (e) => { open.forEach((m) => { if (!m.isConnected || !shown(m)) return unfloat(m); if (!(e && e.target && e.target.nodeType === 1 && m.contains(e.target))) floatMenu(m); }); };
  document.addEventListener("scroll", follow, true); addEventListener("resize", follow);
  window.Float = { place, origin };
})();
(() => {
  if (window.SelectSkin) return;
  const TICK = '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" aria-hidden="true"><path d="M5 14L8.5 17.5L19 6.5" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>';
  const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
  const ours = (s) => s && s.tagName === "SELECT" && !s.multiple && !(s.size > 1) && !s.disabled && !s.hasAttribute("data-native") && !s.closest("[data-native]");
  let menu = null, cur = null, quietUntil = 0;
  const close = (refocus) => {
    if (!menu) return; menu.remove(); menu = null; document.removeEventListener("pointerdown", outside, true);
    removeEventListener("resize", onMove); document.removeEventListener("scroll", onScroll, true);
    const s = cur; cur = null; if (s) { s.removeAttribute("data-gss-open"); if (refocus && s.isConnected) s.focus({ preventScroll: true }); }
  };
  const outside = (e) => { if (menu && !menu.contains(e.target) && e.target !== cur) close(false); };
  const onMove = () => close(false);
  // a scroll we caused while opening (bringing a box at the panel's edge into view) arrives a frame later: it never closes the list
  const onScroll = (e) => { if (performance.now() < quietUntil) return; if (menu && !menu.contains(e.target)) close(false); };
  // what the list sits under: the select's visible box (a label or a number field wrapping it), else the select itself
  const anchorOf = (s) => s.closest(".sf, .nf, .ts-ub, .cms-sel, .sw-sel") || s;
  function pick(s, v) {
    if (s.value !== v) {
      s.value = v;
      s.dispatchEvent(new Event("input", { bubbles: true }));
      s.dispatchEvent(new Event("change", { bubbles: true }));
    }
    close(true);
  }
  function open(s) {
    close(false); if (!ours(s) || !s.isConnected) return;
    cur = s; s.setAttribute("data-gss-open", "");
    // a box partly off screen (opened from the keyboard) comes into view first, so the list sits right under it
    { const b = anchorOf(s).getBoundingClientRect(); if (b.bottom > innerHeight || b.top < 0) anchorOf(s).scrollIntoView({ block: "nearest" }); } quietUntil = performance.now() + 300;
    const m = document.createElement("div"); m.className = "vdd-m gss-m"; m.setAttribute("role", "listbox"); m.tabIndex = -1;
    const row = (o) => `<button type="button" role="option" data-gi="${o.index}" class="${o.selected ? "on" : ""}" aria-selected="${o.selected}"${o.disabled ? " disabled" : ""}><span>${esc(o.textContent.trim() || o.value || " ")}</span>${o.selected ? TICK : ""}</button>`;
    m.innerHTML = [...s.children].map((c) => c.tagName === "OPTGROUP"
      ? `<p class="gss-g">${esc(c.label || "")}</p>` + [...c.children].filter((o) => !o.hidden).map(row).join("")
      : c.tagName === "OPTION" && !c.hidden ? row(c) : "").join("");
    document.body.appendChild(m); menu = m;
    // under the box (or above it when there's no room), at least as wide as the box, never off screen
    const r = anchorOf(s).getBoundingClientRect();
    m.style.minWidth = Math.min(Math.max(r.width, 160), innerWidth - 16) + "px";
    Float.place(m, r, { maxHeight: 320 });                  // the one pop-up rule (above, under, inside the window)
    const on = m.querySelector(".on") || m.querySelector("[data-gi]:not([disabled])");
    if (on) { on.scrollIntoView({ block: "nearest" }); on.focus({ preventScroll: true }); }
    m.onclick = (e) => { const b = e.target.closest("[data-gi]"); if (!b || b.disabled) return; e.preventDefault(); const o = s.options[+b.dataset.gi]; if (o) pick(s, o.value); };
    m.onkeydown = (e) => {
      const bs = [...m.querySelectorAll("[data-gi]:not([disabled])")], i = bs.indexOf(document.activeElement);
      if (e.key === "ArrowDown" || e.key === "ArrowUp") { e.preventDefault(); e.stopPropagation(); (bs[i < 0 ? 0 : (i + (e.key === "ArrowDown" ? 1 : bs.length - 1)) % bs.length] || bs[0]).focus(); }
      else if (e.key === "Home" || e.key === "End") { e.preventDefault(); (e.key === "Home" ? bs[0] : bs[bs.length - 1]).focus(); }
      else if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); close(true); }
      else if (e.key === "Tab") close(true);
      else if (e.key === "Enter" || e.key === " ") { e.preventDefault(); e.stopPropagation(); if (document.activeElement && document.activeElement.dataset.gi != null) document.activeElement.click(); }
      else if (e.key.length === 1 && /\S/.test(e.key)) {                       // type a letter: the next choice starting with it
        const k = e.key.toLowerCase(), start = i + 1, all = bs.concat(bs);
        const hit = all.slice(start, start + bs.length).find((b) => b.textContent.trim().toLowerCase().startsWith(k)); if (hit) hit.focus();
      }
    };
    document.addEventListener("pointerdown", outside, true); addEventListener("resize", onMove); document.addEventListener("scroll", onScroll, true);
  }
  // a press on any of our selects opens our list (the browser's menu never opens: its default is stopped)
  document.addEventListener("mousedown", (e) => {
    const s = e.target && e.target.closest ? e.target.closest("select") : null;
    if (!ours(s) || e.button !== 0) return;
    e.preventDefault(); s.focus({ preventScroll: true });
    if (cur === s) close(true); else open(s);
  }, true);
  // and from the keyboard: Enter, Space, the arrow keys or Alt+↓ open it
  document.addEventListener("keydown", (e) => {
    const s = e.target; if (!ours(s) || menu) return;
    if (["Enter", " ", "ArrowDown", "ArrowUp", "F4"].includes(e.key) || (e.altKey && e.key === "ArrowDown")) { e.preventDefault(); e.stopPropagation(); open(s); }
  }, true);
  window.SelectSkin = { open, close, isOpen: () => !!menu };
})();
