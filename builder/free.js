// Free placement on the canvas (2026-10-31, Phase 3 of an internal plan):
// - Alt-drag a selected item: it leaves the layout and goes exactly where you drop it inside its section (Absolute, pinned
//   where it was so nothing jumps). An item that is already free moves with a plain drag.
// - Smart guides: it snaps to the section's edges and centre, the page column and the other items (⌘/Ctrl held: no snap).
// - Arrow keys nudge a free item 1px (Shift: 10px). Shift-drag on the page draws a box that selects what is inside it.
// - Phones: a free item joins the normal flow there (its desktop spot can't fit a 400px screen), unless it is placed by hand
//   while the phone is on screen. Across and its width are kept as a share of its box (%), so a narrower screen (a tablet, a
//   laptop with the panels open) keeps it in proportion instead of off the edge.
// Same accounts as multi-select (GS.me.canvas). Each move is one Undo step.
(() => {
  const F = window.Free = {};
  const E = () => window.Editor, doc = () => E() && E().getDoc();
  const say = (m) => { if (window.toast) window.toast(m); };
  F.on = () => !!(window.GS && GS.me && GS.me.canvas) && !!E() && E().mode === "edit" && !E().live;
  const SNAP = 6;
  let st = null;                                                       // the drag or box being drawn
  const cs = (el) => doc().defaultView.getComputedStyle(el);
  const pct = (px, W) => (Math.round(px / W * 10000) / 100) + "%";      // a share of its box, two decimals
  const cbOf = (el) => el.offsetParent || el.parentElement;
  const isFree = (el) => /^(absolute|fixed)$/.test(cs(el).position);
  // the device whose layout the canvas really shows: in "desktop" view a narrow window shows the tablet or phone layout
  // (the page's own media rules follow the frame's width), and a spot placed there must be that device's spot
  const shownW = () => { try { return doc().defaultView.innerWidth; } catch (x) { return 1440; } };
  const bucket = () => { const w = shownW(), fw = window.Devices ? Devices.forWidth(w) : (w <= 640 ? "phone" : w <= 1024 ? "tablet" : "desktop");
    return fw !== "desktop" ? fw : E().dev && E().dev !== "desktop" && E().dev !== "hover" ? E().dev : true; };
  let warned = 0;
  const note = () => {
    // only when Desktop is picked but the window shows the smaller layout (2026-11-01: it showed in Phone view too,
    // where placing for phones is exactly what was asked)
    const b = bucket(); if (b === true || (E().dev && E().dev !== "desktop") || Date.now() - warned < 60000) return;
    warned = Date.now();
    say(`Placed for ${((window.Devices && Devices.get(b)) || { name: "smaller" }).name.toLowerCase()}-size screens: your canvas is ${shownW()}px wide. To place it for desktop, widen the window or zoom out (⌘ −).`);
  };
  const blocked = (el) => {
    if (!el || el === doc().body) return "";
    if (E().topSections().includes(el)) return "A whole section can't be placed freely. Pick something inside it.";
    if (el.closest("[data-gs-generated], template")) return "CMS list items are placed by the CMS.";
    if (el.closest("[data-gs-faq]") && !el.hasAttribute("data-gs-faq")) return "Questions stay in their FAQ. Move the FAQ itself, or reorder questions in its panel.";
    if (el.closest(".gs-sl-track")) return "Slides stay in their slider's row. Move the slider itself, or reorder slides in its panel.";
    if (el.closest("[data-gs-ticker]") && !el.hasAttribute("data-gs-ticker")) return "Items in a ticker stay in its row. Move the ticker itself, or reorder items in its panel.";
    if (el.closest('header, footer, nav, [data-gs-part="header"], [data-gs-part="footer"]')) return "The header and footer keep their layout on every page.";
    return "";
  };

  // ---------- pulling an item out of the layout, so nothing jumps ----------
  function makeFree(el) {
    const d = doc(), I = window.Inspector, sec = E().sectionOf(el) || el.parentElement;
    const r = el.getBoundingClientRect();
    // the box it is placed in: its own parent, which holds it (made Relative, as in Framer: 2026-12-01 "an Absolute
    // item in a Stack showed outside it"); a parent that can't (a group, inline, or one whose other pinned items are measured
    // from further up, or one that clips: the item would be cut off) → the nearest positioned box inside its section, else the section itself (made Relative)
    let cb = el.parentElement;
    if (!(cb && cb !== sec && sec.contains(cb) && I.holdPinned && I.holdPinned(cb, { noClip: true }))) {
      while (cb && cb !== sec && cs(cb).position === "static") cb = cb.parentElement;
      if (cb === sec && cs(sec).position === "static") I.setFor(sec, { position: "relative" }, true);
    }
    const b = bucket(), q = cb.getBoundingClientRect(), qc = cs(cb);
    // its own outer space stays (phones still use it in the flow): the position takes it into account instead
    const ec = cs(el), mt = parseFloat(ec.marginTop) || 0, ml = parseFloat(ec.marginLeft) || 0;
    const top = Math.round(r.top - q.top - parseFloat(qc.borderTopWidth) - mt), left = Math.round(r.left - q.left - parseFloat(qc.borderLeftWidth) - ml);
    const W = cb.clientWidth || q.width || 1;
    I.setFor(el, { position: "absolute", top: top + "px", left: pct(left, W), width: Math.round(r.width) + "px", "max-width": "100%",
                   "z-index": cs(el).zIndex === "auto" ? "2" : cs(el).zIndex }, b);
    if (b === true) I.setFor(el, { position: "static", width: "auto", "max-width": "" }, "phone");   // joins the flow on phones
    el.setAttribute("data-gs-free", "");                              // placed by the customer: the AI never moves it (AGENTS.md)
    const r2 = el.getBoundingClientRect(), dy = Math.round(r.top - r2.top), dx = Math.round(r.left - r2.left);   // one correction, as setPosition
    if (dy || dx) I.setFor(el, { top: (top + dy) + "px", left: pct(left + dx, W) }, b);
    E().save();
  }

  // ---------- smart guides ----------
  function lines(el) {
    const sec = E().sectionOf(el) || doc().body, s = sec.getBoundingClientRect(), xs = [], ys = [];
    const add = (r, kind) => { xs.push([r.left, kind], [r.right, kind], [(r.left + r.right) / 2, kind]); ys.push([r.top, kind], [r.bottom, kind], [(r.top + r.bottom) / 2, kind]); };
    add(s, "section");
    const col = sec.querySelector(".wrap, .container, [class*='wrap']"); if (col) { const c = col.getBoundingClientRect(); xs.push([c.left, "column"], [c.right, "column"]); }
    let n = 0;
    for (const k of sec.querySelectorAll("*")) {
      if (n > 120) break;
      if (k === el || el.contains(k) || k.contains(el) || k.id && k.id.startsWith("gs-ed-")) continue;
      const r = k.getBoundingClientRect(); if (r.width < 24 || r.height < 16 || r.width * r.height < 900) continue;
      add(r, "item"); n++;
    }
    return { xs, ys };
  }
  function snap(rect, L, off) {                                       // → {dx, dy, gx, gy} the nudge that lines it up
    const pick = (cands, vals) => { let best = null; vals.forEach((v) => cands.forEach(([c]) => { const d = c - v; if (Math.abs(d) <= SNAP && (!best || Math.abs(d) < Math.abs(best.d))) best = { d, at: c }; })); return best; };
    if (off) return { dx: 0, dy: 0 };
    const bx = pick(L.xs, [rect.left, rect.right, (rect.left + rect.right) / 2]), by = pick(L.ys, [rect.top, rect.bottom, (rect.top + rect.bottom) / 2]);
    return { dx: bx ? bx.d : 0, dy: by ? by.d : 0, gx: bx && bx.at, gy: by && by.at };
  }
  function guides(gx, gy) {
    const d = doc(); let g = d.getElementById("gs-ed-guides");
    if (!g) { g = d.createElement("div"); g.id = "gs-ed-guides"; g.style.cssText = "position:fixed;inset:0;pointer-events:none;z-index:2147483646"; d.body.appendChild(g); }
    g.innerHTML = (gx != null ? `<i style="position:absolute;left:${gx}px;top:0;bottom:0;width:1px;background:#ff3d8a"></i>` : "") +
                  (gy != null ? `<i style="position:absolute;top:${gy}px;left:0;right:0;height:1px;background:#ff3d8a"></i>` : "");
  }
  const clearGuides = () => { const g = doc() && doc().getElementById("gs-ed-guides"); if (g) g.remove(); };

  // ---------- which edges hold a free item (2026-12-01, Fully Alive hero: "The absolute item is stuck at the bottom
  // even if I move it to top side") ----------
  // An item pinned by Top AND Bottom stretches between them; a move that wrote only Top left its bottom edge glued in place.
  // Like Framer, a move keeps the edges it is pinned by: Bottom-only moves Bottom, both move together (its size stays). A side
  // is let go from the Position panel's pin box. Same for Left / Right. (`inset` counts per side: "0 auto auto 0" = top + left.)
  const quad4 = (v) => { const t = String(v || "").trim().split(/\s+(?![^(]*\))/).filter(Boolean); return t.length ? [t[0], t[1] ?? t[0], t[2] ?? t[0], t[3] ?? t[1] ?? t[0]] : []; };
  function pinsOf(el) {
    const I = window.Inspector, b = bucket(), c = cs(el);
    const raw = (p) => String((I && I.ownAt ? I.ownAt(el, p, b) : "") ?? "").trim();
    const iq = quad4(raw("inset"));
    const has = (p) => !!(I && I.sideAt && I.sideAt(el, p, b));        // edits, inset, or the page's own HTML / CSS
    const axis = (near, far) => has(near) && has(far) ? "both" : has(far) ? "far" : "near";
    return { v: axis("top", "bottom"), h: axis("left", "right"), inset: !!iq.length, top: parseFloat(c.top) || 0, bottom: parseFloat(c.bottom) || 0,
             left: parseFloat(c.left) || 0, right: parseFloat(c.right) || 0,
             W: c.position === "fixed" ? (doc().documentElement.clientWidth || 1) : (cbOf(el).clientWidth || 1) };   // Fixed: a share of the screen
  }
  // the item moved by dy / dx: its edges as style values (live = on the canvas during a drag, px; saved = Left / Right as a share)
  function placed(p, dy, dx, live) {
    const o = {}, px = (n) => Math.round(n) + "px", side = (n) => live ? px(n) : pct(Math.round(n), p.W);
    if (p.v === "far") o.bottom = px(p.bottom - dy); else { o.top = px(p.top + dy); if (p.v === "both") o.bottom = px(p.bottom - dy); }
    if (p.h === "far") o.right = side(p.right - dx); else { o.left = side(p.left + dx); if (p.h === "both") o.right = side(p.right - dx); }
    if (!live && p.inset) o.inset = "";             // the shorthand goes: every side it pinned is written out above, on its own
    return o;
  }
  const liveSet = (el, o) => Object.entries(o).forEach(([k, v]) => el.style.setProperty(k, v || "auto", "important"));
  const liveClear = (el) => ["top", "left", "bottom", "right"].forEach((k) => el.style.removeProperty(k));

  // ---------- pointer ----------
  F.down = (e) => {
    if (!F.on() || E().typing() || e.button !== 0 || e.metaKey || e.ctrlKey) return;
    const sel = E().cur(), d = doc();
    const inSel = sel && (sel === e.target || sel.contains(e.target));
    let el = inSel ? sel : null;
    // an item placed freely moves with a press-and-drag, no click first (2026-10-31: "like Figma or Framer")
    if (!e.altKey && !e.shiftKey && !(el && isFree(el)) && !(window.Multi && Multi.count() > 1)) {
      const f = e.target.closest && e.target.closest("[data-gs-free]");
      if (f && f !== el && isFree(f) && (!el || el.contains(f))) el = f;
    }
    if (el && el !== d.body && (e.altKey || isFree(el))) {           // a free move
      const why = blocked(el); if (why) { if (e.altKey) { e.preventDefault(); e.stopImmediatePropagation(); say(why); } return; }
      e.preventDefault(); e.stopImmediatePropagation();
      st = { kind: "move", el, x: e.clientX, y: e.clientY, on: false, id: e.pointerId };
      return;
    }
    if (e.shiftKey && !(window.Multi && Multi.hit(e.target)) && E().sectionOf(e.target)) {   // maybe a box select (starts once it moves)
      st = { kind: "box", sec: E().sectionOf(e.target), x: e.clientX, y: e.clientY, on: false };
    }
  };
  F.move = (e) => {
    if (!st) return;
    const d = doc();
    if (!st.on) {
      if (Math.hypot(e.clientX - st.x, e.clientY - st.y) < 4) return;
      st.on = true; E().markStep();
      if (st.kind === "move") {
        if (st.el !== E().cur()) E().select(st.el);
        if (!isFree(st.el)) makeFree(st.el);
        st.p = pinsOf(st.el); st.L = lines(st.el);
        // a save during the drag writes the item's own style, never the drag's live position (cleanTree puts this back)
        st.el.setAttribute("data-gs-ed-style", st.el.getAttribute("style") || "");
        try { st.el.setPointerCapture(st.id); } catch (x) {}
        d.documentElement.style.userSelect = "none"; d.documentElement.style.cursor = "grabbing";
      } else {
        const b = d.createElement("div"); b.id = "gs-ed-marquee";
        b.style.cssText = "position:fixed;z-index:2147483646;pointer-events:none;border:1px solid #3b82f6;background:rgba(59,130,246,.08)";
        d.body.appendChild(b); st.box = b; d.documentElement.style.userSelect = "none";
      }
    }
    e.preventDefault(); e.stopImmediatePropagation();
    if (st.kind === "move") {
      const dy = e.clientY - st.y, dx = e.clientX - st.x;
      liveSet(st.el, placed(st.p, dy, dx, true));
      const s = snap(st.el.getBoundingClientRect(), st.L, e.metaKey || e.ctrlKey);
      st.dy = Math.round(dy + s.dy); st.dx = Math.round(dx + s.dx);
      liveSet(st.el, placed(st.p, st.dy, st.dx, true));
      guides(s.gx, s.gy);
    } else {
      const x1 = Math.min(st.x, e.clientX), y1 = Math.min(st.y, e.clientY);
      Object.assign(st.box.style, { left: x1 + "px", top: y1 + "px", width: Math.abs(e.clientX - st.x) + "px", height: Math.abs(e.clientY - st.y) + "px" });
      st.rect = { left: x1, top: y1, right: Math.max(st.x, e.clientX), bottom: Math.max(st.y, e.clientY) };
    }
  };
  F.up = (e) => {
    if (!st) return;
    const s = st, d = doc(); st = null;
    d.documentElement.style.userSelect = ""; d.documentElement.style.cursor = "";
    if (!s.on) return;
    e.preventDefault(); e.stopImmediatePropagation(); E().movedAt = Date.now();      // the click that ends it picks nothing
    if (s.kind === "move") {
      clearGuides();
      liveClear(s.el);
      const own = s.el.getAttribute("data-gs-ed-style"); s.el.removeAttribute("data-gs-ed-style");
      if (own) s.el.setAttribute("style", own); else if (!s.el.getAttribute("style")) s.el.removeAttribute("style");
      if (s.dy != null) window.Inspector.setFor(s.el, placed(s.p, s.dy, s.dx, false), bucket());
      E().select(s.el); note();
      return;
    }
    s.box.remove();
    if (!s.rect) return;
    // what is fully inside the box: whole pieces (a heading, a photo, a button, a stack), never a part and its own box
    const sel = E().leafSel() + ",[data-gs-stack],[data-gs-free]", R = s.rect;
    let hits = [...s.sec.querySelectorAll(sel)].filter((k) => {
      if (k.closest("[data-gs-generated], template") || (k.id || "").startsWith("gs-ed-")) return false;
      const r = k.getBoundingClientRect(); return r.width > 2 && r.height > 2 && r.left >= R.left && r.right <= R.right && r.top >= R.top && r.bottom <= R.bottom;
    });
    hits = hits.filter((k) => !hits.some((o) => o !== k && o.contains(k)));
    if (window.Multi) Multi.set(hits);
  };

  // ---------- arrow keys ----------
  F.key = (e) => {
    if (!F.on() || !/^Arrow(Up|Down|Left|Right)$/.test(e.key) || e.metaKey || e.ctrlKey || e.altKey) return;
    const t = e.target; if (E().typing() || (t && (/^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName) || t.isContentEditable))) return;
    if (E().overlayOpen && E().overlayOpen()) return;
    const els = window.Multi && Multi.count() > 1 ? Multi.list() : [E().cur()].filter(Boolean);
    if (!els.length || !els.every(isFree)) return;                   // only free items move with the arrows
    e.preventDefault();
    const n = e.shiftKey ? 10 : 1, dy = e.key === "ArrowUp" ? -n : e.key === "ArrowDown" ? n : 0, dx = e.key === "ArrowLeft" ? -n : e.key === "ArrowRight" ? n : 0;
    els.forEach((el) => window.Inspector.setFor(el, placed(pinsOf(el), dy, dx, false), bucket()));
  };
  document.addEventListener("keydown", F.key);
  F.makeFree = makeFree; F.bucket = bucket; F.pct = pct;             // the Shape tools draw things straight into a free spot (shapes.js)
})();
