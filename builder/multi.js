// Several things picked at once + Stack / Unstack (2026-10-31, Phase 1 of an internal plan).
// Shift-click (canvas) or Shift/⌘-click (Layers) adds or removes an item; Delete, ⌘D and the right-click menu act on all of
// them; Shift+A wraps them in a Stack (Figma's auto layout) without anything jumping; Unstack takes it apart again. Only for
// accounts with GS.me.canvas (the owner's first). Every change is one normal save, so ⌘Z puts it back.
(() => {
  const M = window.Multi = {};
  let list = [];
  const E = () => window.Editor, doc = () => E() && E().getDoc();
  const say = (m) => { if (window.toast) window.toast(m); else if (window.gsAlert) gsAlert(m); };
  M.on = () => !!(window.GS && GS.me && GS.me.canvas) && !!E() && E().mode === "edit" && !E().live;
  const live = () => (list = list.filter((x) => x && x.isConnected));
  M.count = () => live().length;
  M.has = (el) => live().includes(el);
  M.hit = (t) => live().find((x) => x === t || x.contains(t)) || null;
  // the CMS rebuilds these, a section is a page block, the page itself is no item
  // inside a CMS item (2026-10-31) its layers are the item design: pick them like any, but all from one item
  const copyOf = (x) => x && x.closest && x.closest("[data-gs-generated]");
  const locked = (el) => !el || el === doc().body || !!el.closest("template") || E().topSections().includes(el)
    || (E().cmsOn && E().cmsOn() ? el.hasAttribute("data-gs-generated") || live().some((x) => x !== el && copyOf(x) !== copyOf(el)) : !!el.closest("[data-gs-generated]"));

  function mark() {
    const d = doc(); if (!d) return;
    d.querySelectorAll("[data-gs-ed-multi]").forEach((x) => x.removeAttribute("data-gs-ed-multi"));
    if (live().length > 1) list.forEach((x) => x.setAttribute("data-gs-ed-multi", ""));
    if (E().layersFor) E().layersFor(list);                 // Layers shows every picked item, opened and marked
  }
  function selectFirst() { const Ed = E(); Ed._multiSel = true; try { Ed.select(list[0] || null); } finally { Ed._multiSel = false; } }
  // nothing picked together: nothing to clear (every click calls this; it redrew the whole Layers list each time, 2026-11-20
  // "the builder feels laggy": ~25 ms a click on a big page)
  M.clear = () => { if (!list.length && !(doc() && doc().querySelector("[data-gs-ed-multi]"))) return; list = []; mark(); };
  M.set = (els) => {                                       // box select (free.js): exactly these
    els = (els || []).filter((x) => x && x.isConnected);
    if (els.length <= 1) { list = []; mark(); E().select(els[0] || null); return; }
    list = els; selectFirst(); mark(); M.panel();
  };
  M.list = () => [...live()];
  M.add = (el) => {
    if (!el || !doc()) return;
    const cur = E().cur();
    if (!live().length && cur && cur !== el) list = [cur];
    if (list.includes(el)) list = list.filter((x) => x !== el);
    else { list = list.filter((x) => !x.contains(el) && !el.contains(x)); list.push(el); }   // never a box and its own child together
    if (list.length <= 1) { const one = list[0] || null; list = []; mark(); E().select(one); return; }
    selectFirst(); mark(); M.panel();
  };

  // ---------- what they share ----------
  // Layers skips boxes that hold just one thing, so two items can look side by side there while one sits inside such a box
  // (Mailzo Terms page: "Stack" and "Grid", the Grid inside a .container). Picked items are taken up through those boxes
  // until they share one (2026-11-11 "check for bugs like these")
  const lift = () => {
    if (list.length < 2 || new Set(list.map((x) => x.parentElement)).size === 1) return;
    const tops = E().topSections();
    const chains = list.map((x) => { const c = [x]; let y = x; while (y.parentElement && y.parentElement.children.length === 1 && !tops.includes(y.parentElement) && y.parentElement !== y.ownerDocument.body) { y = y.parentElement; c.push(y); } return c; });
    for (const cand of chains[0]) {
      const P = cand.parentElement, pick = chains.map((c) => c.find((z) => z.parentElement === P));
      if (P && pick.every(Boolean) && new Set(pick).size === pick.length) { list = pick; mark(); return; }
    }
  };
  const sameParent = () => { lift(); const p = list[0] && list[0].parentElement; return p && list.every((x) => x.parentElement === p) ? p : null; };
  function stackWhy() {
    if (list.some((x) => E().topSections().includes(x))) return "Sections can't go in a stack. Pick things inside a section.";
    if (list.some(locked)) return "CMS list items are rebuilt from the CMS, so they can't be stacked here.";
    if (!sameParent()) return "Stack works on items that sit in the same box. Pick items next to each other.";
    return "";
  }
  // measured where things really sit: a scroll-in animation waiting to play nudges items (translate 0 32px…), which read
  // as "moved" and blocked the stack (2026-11-10: a heading + text in a card couldn't be stacked)
  function still(d, fn) {
    const h = d.documentElement; if (h.hasAttribute("data-gs-measuring")) return fn();      // already inside a measurement
    const st = d.createElement("style");                // only for the measurement, removed at once (never saved with the page)
    st.textContent = "* , *::before, *::after { transform: none !important; translate: none !important; rotate: none !important; scale: none !important; transition: none !important; animation: none !important; }";
    h.setAttribute("data-gs-measuring", ""); (d.head || h).appendChild(st); void d.body.offsetWidth;
    try { return fn(); } finally { st.remove(); h.removeAttribute("data-gs-measuring"); }
  }
  const devWidths = () => [["desktop", 1440], ...(window.Devices ? Devices.small().map((d) => [d.id, Devices.view(d.id)]) : [["tablet", 834], ["phone", 400]])];
  const inDom = (a, b) => (a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING ? -1 : 1);

  // ---------- Stack: wrap them in a new box that lays them out, keeping how they look ----------
  M.stack = () => {
    live(); if (!list.length) return;
    const why = stackWhy(); if (why) return say(why);
    E().markStep();
    const d = doc(), w = d.defaultView, par = sameParent(), els = [...list].sort(inDom);
    // what each item's own style edits were before this stack (the last step puts them back exactly)
    const snapEd = new Map(els.map((x) => { const id = x.getAttribute("data-gs-id"), I0 = window.Inspector; return [x, JSON.parse(JSON.stringify((I0 && I0.edits && id && I0.edits[id]) || {}))]; }));
    const sy0 = w.scrollY, top0 = els[0].getBoundingClientRect().top;      // where the first item is on screen now
    // everything is measured at each device width (the frame is resized and put back inside this one step, so nothing is
    // drawn in between): items side by side on desktop are often one under the other on a phone, and the page's sizes differ
    const fr = document.getElementById("site");
    const DEV = devWidths();   // desktop as visitors see it, not the editor's frame width; then each of the site's devices
    // (the page's scroll is put back after each width: 2026-11-11 "when I stack any item, it doesn't hold the scroll
    // position and moves down always" — measuring at phone width made the page taller and the browser moved the view)
    const at = (px, fn) => still(d, () => { if (!px || !fr) return fn(); const old = fr.style.width, sy = w.scrollY; fr.style.width = px + "px"; void fr.offsetWidth; void d.body.offsetWidth;
      try { return fn(); } finally { fr.style.width = old; void fr.offsetWidth; void d.body.offsetWidth; if (w.scrollY !== sy) w.scrollTo(0, sy); } });
    // the page's own rules often reach an item through its box (".copy > p { max-width }", "> * + * { margin }"); inside the
    // new stack those rules stop, so what changes is pinned back (2026-10-31 staging test: a heading moved 38px left)
    const KEEP = ["margin-left", "margin-right", "margin-top", "margin-bottom", "max-width", "font-size", "line-height", "font-weight",
                  "letter-spacing", "color", "text-align", "padding-top", "padding-right", "padding-bottom", "padding-left", "background-color",
                  ...["top", "right", "bottom", "left"].flatMap((d) => ["border-" + d + "-width", "border-" + d + "-style", "border-" + d + "-color"])];   // dividers ("> * + *")
    const look = (x) => { const c = w.getComputedStyle(x); return Object.fromEntries(KEEP.map((k) => [k, c.getPropertyValue(k)])); };
    // is its width automatic (it fills what it may, up to its max-width)? Its box is made a little wider than that max for a
    // moment and it is measured as it is and with width: auto — a width of its own ("min(100% - 48px, 760px)") gives a different size
    const autoW = (el, mw) => {
      const p = el.parentElement, kp = p.style.getPropertyValue("width"), kpp = p.style.getPropertyPriority("width"), ke = el.style.getPropertyValue("width"), kep = el.style.getPropertyPriority("width");
      try { p.style.setProperty("width", (mw + 40) + "px", "important"); const w1 = el.getBoundingClientRect().width;
        el.style.setProperty("width", "auto", "important"); const w2 = el.getBoundingClientRect().width; return Math.abs(w1 - w2) <= 1;
      } finally { if (ke) el.style.setProperty("width", ke, kep); else el.style.removeProperty("width"); if (!el.getAttribute("style")) el.removeAttribute("style");
        if (kp) p.style.setProperty("width", kp, kpp); else p.style.removeProperty("width"); if (!p.getAttribute("style")) p.removeAttribute("style"); }
    };
    // centred by auto side margins ("margin: 0 auto" in the page's own rule or its style)? getComputedStyle only gives the
    // measured px (360px each side), and pinning those froze the item at the width it had that day: Width / Max width did
    // nothing after (2026-11-28, Orvesta hero text stuck at 540px). Tested by putting auto there for a moment: it
    // counts when nothing moves.
    const autoSide = (x) => {
      const c = w.getComputedStyle(x); if (/^(absolute|fixed)$/.test(c.position) || /^(inline|contents|none)/.test(c.display)) return false;
      const ml = parseFloat(c.marginLeft) || 0, mr = parseFloat(c.marginRight) || 0;
      if (!(ml > 0.5 && mr > 0.5 && Math.abs(ml - mr) < 2)) return false;
      const st0 = x.getAttribute("style"), r0 = x.getBoundingClientRect();
      try { ["margin-left", "margin-right"].forEach((k) => x.style.setProperty(k, "auto", "important")); const r1 = x.getBoundingClientRect();
        return Math.abs(r0.left - r1.left) <= 1 && Math.abs(r0.width - r1.width) <= 1;
      } finally { if (st0 == null) x.removeAttribute("style"); else x.setAttribute("style", st0); }   // exactly as it was
    };
    const plan = (rs0) => {                               // → row?, the order on screen, the gap between them
      // an item hidden on this device (a phone's menu button on desktop) has no place on screen: it is left out of the order
      // and the spacing, and goes back in where it is in the page (2026-11-12: "I am trying to stack these two, but not
      // working" — the hidden menu button counted as sitting at the far left, came first and the Download button moved)
      const hidOf = new Set(rs0.filter((x) => !x.el.getClientRects().length).map((x) => x.el));
      const rs = hidOf.size < rs0.length ? rs0.filter((x) => !hidOf.has(x.el)) : rs0;
      let row = rs.length > 1;                            // one item: a column stack keeps it as wide as it was
      for (let i = 1; i < rs.length && row; i++) { const a = rs[i - 1].r, b = rs[i].r; if (!(b.top < a.bottom - 2 && b.bottom > a.top + 2)) row = false; }
      const line = (p, q) => p.r.top < q.r.bottom - 2 && p.r.bottom > q.r.top + 2;
      const o = [...rs].sort((p, q) => row || line(p, q) ? p.r.left - q.r.left : p.r.top - q.r.top), g = [];
      const lead = o[0];
      if (rs !== rs0) rs0.filter((x) => hidOf.has(x.el)).forEach((h) => {        // (rs0 is in page order)
        let at_ = 0; o.forEach((x, i) => { if (h.el.compareDocumentPosition(x.el) & 2) at_ = i + 1; }); o.splice(at_, 0, h); });
      for (let i = 1, pv = o[0].el && !hidOf.has(o[0].el) ? o[0] : null; i < o.length; i++) {
        if (hidOf.has(o[i].el) && rs !== rs0) { g.push(null); continue; }
        g.push(pv ? Math.max(0, row ? o[i].r.left - pv.r.right : o[i].r.top - pv.r.bottom) : null); pv = o[i];
      }
      const pr = par.getBoundingClientRect(), pc = w.getComputedStyle(par), inner = pr.width - parseFloat(pc.paddingLeft) - parseFloat(pc.paddingRight);
      // items in a grid (stats, cards): how many sit on one line, so the stack can take exactly the cells they used
      const f0 = lead.r, n = Math.max(1, rs.filter((x) => x.r.top < f0.bottom - 2 && x.r.bottom > f0.top + 2).length);   // on one line = their heights overlap
      const line1 = o.filter((x) => rs.includes(x)).slice(0, n), sumW = line1.reduce((t, x) => t + x.r.width, 0) || 1;
      return { grid: /grid/.test(pc.display), n, rows: Math.ceil(o.length / n), cg: parseFloat(pc.columnGap) || 0, rg: parseFloat(pc.rowGap) || 0,
               share: new Map(o.map((x) => [x.el, x.r.width / sumW])),                        // each item's part of its line, as the cells had it
               align: pc.alignItems === "normal" ? "stretch" : pc.alignItems,
               flexCol: /flex/.test(pc.display) && /column/.test(pc.flexDirection),   // a box that already lines things up in a column
               row, order: o.map((x) => x.el), gap:
               // the gap is the smallest space between them; a bigger space stays as that item's own extra margin, so nothing
               // moves (an average moved a heading 5px and the stack was refused: 2026-11-11, Mailzo "Download thank you")
               row, hid: hidOf.size, order: o.map((x) => x.el), lead: lead.el, gap: g.some((x) => x != null) ? Math.round(Math.min(...g.filter((x) => x != null))) : 0, gaps: g,
               // full width = fills its box exactly; one WIDER than its box (a fixed 1240px block on a tablet) is not "full": pinning
               // it to 100% shrank it and the stack was refused (2026-11-11 Mailzo Terms page, "same issue again on stacking")
               // …and a block that fills all the room it may take (its box, or its max-width when that is smaller: a 820px-capped
               // line in a 1240px box) is full too, or in the stack it shrank to its words (2026-11-11 "Download thank you")
               full: rs.every((x) => Math.abs(x.r.width - inner) <= 2), fullOne: new Set(rs.filter((x) => { if (Math.abs(x.r.width - inner) <= 2) return true;
                 const c = w.getComputedStyle(x.el), mw = parseFloat(c.maxWidth);
                 return !/^inline|^contents|^none/.test(c.display) && !/absolute|fixed/.test(c.position) && mw > 0 && mw < inner && Math.abs(x.r.width - mw) <= 2 && autoW(x.el, mw); }).map((x) => x.el)),
               first: lead.r, rect: new Map(o.map((x) => [x.el, x.r])) };
    };
    const rel = (el) => { const r = el.getBoundingClientRect(), q = par.getBoundingClientRect();     // to its box: resizing scrolls the page
      return { top: r.top - q.top, bottom: r.bottom - q.top, left: r.left - q.left, right: r.right - q.left, width: r.width, height: r.height }; };
    const before = Object.fromEntries(DEV.map(([k, px]) => [k, at(px, () => ({ p: plan(els.map((el) => ({ el, r: rel(el) }))),
                                                                              looks: new Map(els.map((x) => [x, look(x)])),
                                                                              auto: new Set(els.filter(autoSide)),
                                                                              // the neighbours too: a stack must never push the next card over
                                                                              sib: new Map([...par.children].filter((c) => !els.includes(c) && c.getClientRects().length).map((c) => [c, rel(c)])) }))]));
    // a device where some are hidden can't say which way they line up: it takes the way of one where all of them show (else
    // desktop, with the phone's menu button hidden, made a column, and every width between the devices stacked them up)
    { const all = DEV.map(([k]) => before[k].p).find((P) => !P.hid && P.order.length > 1);
      if (all) DEV.forEach(([k]) => { const P = before[k].p; if (!P.hid) return; P.row = all.row;
        // one or none showing here: no space of its own between them, so the space where they all show
        if (P.hid >= P.order.length - 1 || !P.gaps.some((x) => x != null)) { P.gap = all.gap; P.gaps = all.gaps.slice(); } }); }
    const base = before.desktop.p;
    if (els.length === 1 && /^(absolute|fixed)$/.test(w.getComputedStyle(els[0]).position)) return stackFree(els[0]);
    const box = d.createElement("div"); box.setAttribute("data-gs-stack", "");
    par.insertBefore(box, els[0]);
    base.order.forEach((x) => box.appendChild(x));        // the DOM follows the desktop reading order
    const I = window.Inspector;
    // items one under the other, in a box that centres what it holds: the new stack fills the width like a block would (it
    // shrank to its widest item, so a box sized "100% of its parent" inside it changed size on phones — 2026-11-11)
    { const pc = w.getComputedStyle(par);
      if (I && I.setFor && !base.row && els.length > 1 && /flex/.test(pc.display) && pc.flexDirection.startsWith("column") && !/^(stretch|normal)$/.test(pc.alignItems))
        I.setFor(box, { "align-self": "stretch" }, true); }
    const wPinned = new Set();                             // items given a width on a bigger device (it reaches the smaller ones)
    if (I && I.setFor) {
      DEV.forEach(([dev, px]) => {                        // desktop first (it applies everywhere), then each smaller device
        const B = before[dev], P = B.p, bucket = dev === "desktop" ? true : dev, same = dev !== "desktop" && P.row === base.row;
        const len = els.length, wrap = P.grid && P.n > 1 && P.n < len;
        const lay = P.grid
          ? { display: "flex", "flex-direction": P.n === 1 ? "column" : "row", "flex-wrap": wrap ? "wrap" : "nowrap", gap: "", "column-gap": P.cg + "px",
              "row-gap": P.rg + "px", "align-items": P.align, "grid-column": "span " + P.n, "grid-row": P.rows > 1 ? "span " + P.rows : "" }
          : { display: "flex", "flex-direction": P.row ? "row" : "column", gap: P.gap + "px",
              // a column inside a box that centres (or right-aligns) its items keeps that: they stay where they were
              "align-items": P.row ? "flex-start" : (P.flexCol ? P.align : P.full ? "stretch" : "flex-start") };
        if (dev === "desktop") I.setFor(box, lay, true);
        else if (P.grid || base.grid) I.setFor(box, lay, bucket);         // a grid changes columns per device: its own full rule
        else { const diff = {}; if (!same) Object.assign(diff, lay); else if (P.gap !== base.gap) diff.gap = P.gap + "px"; if (Object.keys(diff).length) I.setFor(box, diff, bucket); }
        at(px, () => {
          els.forEach((x) => {                            // pin what the move changed, then the axis spacing goes to the gap
            const now = look(x), was = B.looks.get(x), pin = {};
            KEEP.forEach((k) => { if (now[k] !== was[k]) pin[k] = was[k]; });
            const c = w.getComputedStyle(x);
            if (dev === "desktop" && /^(absolute|fixed)$/.test(c.position)) Object.assign(pin, { position: "", top: "", left: "", right: "", bottom: "" });
            // centred by auto margins: they stay auto (never the px they measure at today's width), so the item keeps
            // following its Width / Max width. It still fills what it filled: width 100% (capped by its max-width) where it
            // filled its room, because align-self: stretch does nothing beside auto margins.
            const autoX = !P.row && !P.grid && B.auto.has(x);
            if (autoX && (pin["margin-left"] != null || pin["margin-right"] != null)) { pin["margin-left"] = "auto"; pin["margin-right"] = "auto"; }
            const ax = P.row ? ["margin-left", "margin-right"] : ["margin-top", "margin-bottom"];
            ax.forEach((k) => { if (parseFloat(pin[k] != null ? pin[k] : c.getPropertyValue(k))) pin[k] = "0px"; });
            if (!P.grid && P.gaps) { const i = P.order.indexOf(x), extra = i > 0 ? Math.round(P.gaps[i - 1] - P.gap) : 0;
              if (extra > 0) pin[ax[0]] = extra + "px"; }
            if (P.grid) {                                 // the same widths the cells had
              const n = P.n, len = els.length;
              if (n > 1) Object.assign(pin, { flex: `0 0 calc((100% - ${(n - 1) * P.cg}px) * ${P.share.get(x).toFixed(5)})`, "min-width": "0" });
              else pin.flex = "";
              ["margin-left", "margin-right", "margin-top", "margin-bottom"].forEach((k) => { if (parseFloat(c.getPropertyValue(k))) pin[k] = "0px"; });
            // a full-width block stays full width: it stretches across the stack (a width of its own, like "min(100% - 48px, 760px)",
            // still wins, where width: 100% overrode it and moved it on phones — 2026-11-11)
            } else if (!P.row && !P.full && P.fullOne.has(x) && !autoX) pin["align-self"] = "stretch";
            if (Object.keys(pin).length) I.setFor(x, pin, bucket);
            if (!P.row && !P.grid && (autoX || wPinned.has(x)) && P.rect.get(x) && P.rect.get(x).width > 0) {
              // beside auto margins a flex item shrinks to its words, and a bigger device's width pin reaches this one too: where
              // its width is not what it was, it gets it back here, on this device only (checked again on each smaller device)
              let wNow = x.getBoundingClientRect().width; const wWas = P.rect.get(x).width;
              // not centred here: its own sizing back first (width auto, stretched across like a block: exact at every width)
              if (!autoX && Math.abs(wNow - wWas) > 1) { I.setFor(x, { width: "auto", "align-self": "stretch" }, bucket); wNow = x.getBoundingClientRect().width;
                if (Math.abs(wNow - wWas) > 1) { I.setFor(x, { "align-self": "" }, bucket); wNow = x.getBoundingClientRect().width; } }
              if (Math.abs(wNow - wWas) > 1) {
                const c2 = w.getComputedStyle(x), pad = c2.boxSizing === "border-box" ? 0 : ["paddingLeft", "paddingRight", "borderLeftWidth", "borderRightWidth"].reduce((t, k) => t + (parseFloat(c2[k]) || 0), 0);
                const minus = (v) => pad > 0.5 ? "calc(" + v + " - " + Math.round(pad * 100) / 100 + "px)" : v;
                let wv = "";
                if (P.fullOne.has(x)) wv = minus("100%");                 // fills its room, capped by its max-width as before
                else { const bc = w.getComputedStyle(box), room = box.clientWidth - (parseFloat(bc.paddingLeft) || 0) - (parseFloat(bc.paddingRight) || 0);
                  if (room > 0) wv = minus(Math.round((wWas / room) * 10000) / 100 + "%"); }   // its own share of the room (a phone's 90%)
                if (wv) { I.setFor(x, { width: wv }, bucket); wPinned.add(x); }
              }
            }

          });
          // the stack starts where its first item did (its outer space on the axis moved to the stack)
          if (P.grid) return;                             // in a grid the cells place it
          const f0 = P.lead, b = rel(f0), a = P.first;
          const dy = Math.round(a.top - b.top), dx = Math.round(a.left - b.left);
          if (!P.row && dy) I.setFor(box, { "margin-top": (parseFloat(w.getComputedStyle(box).marginTop) + dy) + "px" }, bucket);
          if (P.row && dx) I.setFor(box, { "margin-left": (parseFloat(w.getComputedStyle(box).marginLeft) + dx) + "px" }, bucket);
        });
      });
    }
    // one item that isn't full width (2026-11-09: "it shows that it's stacked, but it doesn't" — the new stack ran the
    // whole width, so nothing looked any different): the stack hugs it, and centring by auto margins moves to the stack
    if (els.length === 1 && I && I.setFor && !base.full) {
      const x = els[0], xid = x.getAttribute("data-gs-id"), c = w.getComputedStyle(x);
      const ml = parseFloat(c.marginLeft) || 0, mr = parseFloat(c.marginRight) || 0, centred = ml > 0.5 && mr > 0.5 && Math.abs(ml - mr) < 2;
      I.setFor(box, { width: "fit-content", "max-width": "100%" }, true);
      if (centred) {                                    // centred: the stack is centred, the item sits snug inside it
        I.setFor(box, { "margin-left": "auto", "margin-right": "auto" }, true); I.setFor(x, { "margin-left": "0px", "margin-right": "0px" }, true);
        devWidths().slice(1).forEach(([b]) => I.setFor(x, { "margin-left": "", "margin-right": "" }, b));
      } else {                                          // its side spacing goes to the stack, so the stack's outline is the item's
        const ed = (I.edits && xid && I.edits[xid]) || {};
        devWidths().map(([b]) => b).forEach((b) => { const r = ed[b] || {}, mv = {}, clr = {};
          ["margin-left", "margin-right"].forEach((k) => { if (r[k] != null && r[k] !== "" && parseFloat(r[k])) { mv[k] = r[k]; clr[k] = b === "desktop" ? "0px" : ""; } });
          if (Object.keys(mv).length) { const bk = b === "desktop" ? true : b; I.setFor(box, mv, bk); I.setFor(x, clr, bk); } });
      }
    }
    // last guard: every item must sit exactly where it did, on every device. Some layouts can't be stacked without changing
    // (cards in a grid: the new stack takes ONE grid cell) — then it is taken back at once and the customer is told why
    const off = (a, b) => !a || !b || Math.abs(a.top - b.top) > 2 || Math.abs(a.left - b.left) > 2 || Math.abs(a.width - b.width) > 2 || Math.abs(a.height - b.height) > 2;
    const movedNow = () => DEV.some(([dev, px]) => at(px, () => els.some((x) => off(before[dev].p.rect.get(x), rel(x)))
      || [...before[dev].sib].some(([c, r]) => c.isConnected && off(r, rel(c)))));
    let moved = movedNow(), adjusted = false;
    // stacking never gives up (2026-11-14: "fix the stacking issue from the core" … "change something on that group so
    // that it becomes stack automatically, user never sees that as a group, Framer does it"): when the first way moves
    // anything, other ways are tried, each scored by the biggest shift of any item or neighbour on any device, and the best
    // real stack is kept. A few pixels of change (spacing settling, like Framer) is fine; only a visible jump falls back to a
    // group (below). Ways: 1 fill the width like the item did · 2 the items' exact width per device · 3 in a grid: span the
    // columns the items covered
    if (moved && I && I.setFor) {
      const bkt = (dev) => dev === "desktop" ? true : dev;
      const shift = (a, b) => !a || !b ? 9999 : Math.max(Math.abs(a.top - b.top), Math.abs(a.left - b.left), Math.abs(a.width - b.width), Math.abs(a.height - b.height));
      // a stack that now sits on top of a neighbour it didn't touch before (wider than its grid cell) is never "fine"
      const cover = (a, b) => Math.min(a.right, b.right) - Math.max(a.left, b.left) > 2 && Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 2;
      const worst = () => Math.max(0, ...DEV.map(([dev, px]) => at(px, () => {
        const bx = rel(box), was = els.map((x) => before[dev].p.rect.get(x)).filter(Boolean);
        const lap = [...before[dev].sib].some(([c, r]) => c.isConnected && bx.width > 0 && cover(bx, rel(c)) && !was.some((q) => cover(q, r)));
        return Math.max(lap ? 9999 : 0, ...els.map((x) => shift(before[dev].p.rect.get(x), rel(x))),
          ...[...before[dev].sib].filter(([c]) => c.isConnected).map(([c, r]) => shift(r, rel(c))));
      })));
      const bid0 = I.ensureId ? I.ensureId(box) : box.getAttribute("data-gs-id");
      const snapA = JSON.parse(JSON.stringify((I.edits && I.edits[bid0]) || {}));
      const restoreA = () => {                               // the box back to the first way's own settings
        const now = (I.edits && I.edits[bid0]) || {};
        Object.keys({ ...now, ...snapA }).filter((b) => b !== "hover" && b !== "fx").forEach((b) => {
          const a0 = snapA[b] || {}, n0 = now[b] || {}, fix = {};
          Object.keys({ ...a0, ...n0 }).forEach((k) => { if ((a0[k] ?? "") !== (n0[k] ?? "")) fix[k] = a0[k] ?? ""; });
          if (Object.keys(fix).length) I.setFor(box, fix, bkt(b));
        });
      };
      const spanOf = (dev, px) => at(px, () => {             // how many grid columns the items covered on this device
        const pc = w.getComputedStyle(par); if (!/grid/.test(pc.display)) return 0;
        const tr = pc.gridTemplateColumns.split(/\s+/).map(parseFloat).filter((n) => n > 0), cg = parseFloat(pc.columnGap) || 0;
        const rs = els.map((x) => before[dev].p.rect.get(x)).filter(Boolean); if (!tr.length || !rs.length) return 0;
        const L = Math.min(...rs.map((r) => r.left)), R = Math.max(...rs.map((r) => r.right)), pl = parseFloat(pc.paddingLeft) || 0;
        let x0 = pl, n = 0; tr.forEach((wd) => { const a = x0, b = x0 + wd; if (b > L + 2 && a < R - 2) n++; x0 = b + cg; });
        return n;
      });
      const WAYS = [
        ["first", () => {}],
        ["fill", () => I.setFor(box, { width: "100%", "max-width": "100%", "align-self": "stretch" }, true)],
        ["exact", () => DEV.forEach(([dev]) => {
          const rs = els.map((x) => before[dev].p.rect.get(x)).filter(Boolean); if (!rs.length) return;
          const wpx = Math.round(Math.max(...rs.map((r) => r.right)) - Math.min(...rs.map((r) => r.left)));
          I.setFor(box, { width: wpx + "px", "max-width": "100%", "align-self": "" }, bkt(dev));
        })],
        ["grid", () => { let any = false; DEV.forEach(([dev, px]) => { const n = spanOf(dev, px); if (n > 1) { any = true; I.setFor(box, { "grid-column": "span " + n, width: "100%", "max-width": "100%" }, bkt(dev)); } }); return any; }],
      ];
      let best = { name: "first", score: worst() };
      for (const [name, apply] of WAYS.slice(1)) {
        if (best.score <= 2) break;
        restoreA(); if (apply() === false) continue;
        const sc = worst(); if (sc < best.score) best = { name, score: sc };
      }
      restoreA(); const pick = WAYS.find((x) => x[0] === best.name); if (pick) pick[1]();
      moved = best.score > 2; adjusted = moved && best.score <= 40;       // a little settling is fine: it stays a real stack
      if (adjusted) moved = false;
    }
    // the guaranteed last step (2026-11-14: "Make sure you fix the stacking issue from the core"): rebuilding the
    // layout can miss a case (a grid cell, a capped width, a video…), so instead of refusing, the stack becomes a GROUP that
    // takes no room of its own (display: contents): every item stays exactly where it was, on every device. It is a real
    // layer (select, move, hide, delete); the first style change on it turns it into a normal stack (inspector.js).
    if (moved && I && I.setFor) {
      const PROPS = (ed) => Object.fromEntries(Object.entries(ed || {}).filter(([b]) => b !== "hover"));
      els.forEach((x) => {                                   // each item's own edits back to what they were
        const id = x.getAttribute("data-gs-id"); if (!id) return;
        const was = snapEd.get(x) || {}, now = (I.edits && I.edits[id]) || {};
        Object.keys({ ...PROPS(now), ...PROPS(was) }).forEach((b) => {
          const a0 = was[b] || {}, n0 = now[b] || {}, fix = {};
          Object.keys({ ...a0, ...n0 }).forEach((k) => { if ((a0[k] ?? "") !== (n0[k] ?? "")) fix[k] = a0[k] ?? ""; });
          if (Object.keys(fix).length) I.setFor(x, fix, b === "desktop" ? true : b);
        });
      });
      const bid = box.getAttribute("data-gs-id"), bed = (bid && I.edits && I.edits[bid]) || {};
      Object.keys(PROPS(bed)).forEach((b) => { const clr = {}; Object.keys(bed[b] || {}).forEach((k) => { clr[k] = ""; }); if (Object.keys(clr).length) I.setFor(box, clr, b === "desktop" ? true : b); });
      els.forEach((x) => box.appendChild(x));               // in their page order again
      I.setFor(box, { display: "contents" }, true);
      box.setAttribute("data-gs-group", "");
      moved = movedNow();
    }
    if (!box.hasAttribute("data-gs-group") && I && I.holdPinned) I.holdPinned(box);     // a new stack holds what is pinned inside it (Framer)
    list = []; mark(); E().save(); E().select(box);
    const stay = (el) => { w.scrollTo(0, sy0); if (el && el.isConnected) { const dy = el.getBoundingClientRect().top - top0; if (Math.abs(dy) > 1) w.scrollBy(0, dy); } };
    stay(box); requestAnimationFrame(() => stay(box));                    // the view stays put: the stack sits where its items were
    if (moved) {
      document.getElementById("tUndo").click(); setTimeout(() => w.scrollTo(0, sy0), 60);
      return say("These can't be stacked without moving things: pick items that sit next to each other in one block (for example a whole row of cards). Nothing was changed.");
    }
    say(box.hasAttribute("data-gs-group") ? "Grouped: everything stays exactly where it is. Change its layout to make it a stack. Ctrl/⌘ Z to undo." : adjusted ? "Stacked (spacing adjusted a little to fit). Press Ctrl/⌘ Z to undo." : "Stacked. Press Ctrl/⌘ Z to undo.");
  };
  // ---------- one freely placed item (drawn with the Text / Shape tool, or Alt-dragged): the stack takes its spot ----------
  // (2026-11-09) the item's place on the page (position, top/left…, per device) moves to the new stack and the item
  // sits inside it in the flow, so it stays exactly where it was and the stack can still be dragged freely
  const POS = ["position", "top", "right", "bottom", "left", "z-index", "transform", "translate", "rotate"];
  function stackFree(x) {
    const d = doc(), w = d.defaultView, I = window.Inspector, id = x.getAttribute("data-gs-id");
    const r0 = x.getBoundingClientRect(), ed = (I && I.edits && id && I.edits[id]) || {};
    const box = d.createElement("div"); box.setAttribute("data-gs-stack", "");
    x.before(box); box.appendChild(x);
    if (x.hasAttribute("data-gs-free")) { x.removeAttribute("data-gs-free"); box.setAttribute("data-gs-free", ""); }
    if (I && I.setFor) {
      I.setFor(box, { display: "flex", "flex-direction": "column", gap: "0px", "align-items": "flex-start" }, true);
      Object.keys(ed).filter((b) => b !== "hover").forEach((b) => {   // every device's own placement goes along
        const rule = ed[b] || {}, mv = {}, clr = {};
        POS.forEach((k) => { if (rule[k] != null && rule[k] !== "") { mv[k] = rule[k]; clr[k] = ""; } });
        if (!Object.keys(mv).length) return;
        const bucket = b === "desktop" ? true : b;
        I.setFor(box, mv, bucket); I.setFor(x, clr, bucket);
      });
      // placed by the page's own CSS rather than the editor: take what the screen shows now
      if (/^(absolute|fixed)$/.test(w.getComputedStyle(x).position)) {
        const c = w.getComputedStyle(x); I.setFor(box, { position: c.position, top: c.top, left: c.left }, true); I.setFor(x, { position: "static", top: "", left: "" }, true);
      }
    }
    const r1 = x.getBoundingClientRect(); let moved = Math.abs(r0.top - r1.top) > 2 || Math.abs(r0.left - r1.left) > 2 || Math.abs(r0.width - r1.width) > 2;
    // never refused (2026-11-14): its placement goes back on the item, and the stack is a group that takes no room,
    // so the item stays exactly where it was; the first change to the group makes it a normal stack (inspector.js)
    if (moved && I && I.setFor) {
      Object.keys(ed).filter((b) => b !== "hover" && b !== "fx").forEach((b) => { const rule = ed[b] || {}, put = {};
        POS.forEach((k) => { if (rule[k] != null && rule[k] !== "") put[k] = rule[k]; }); if (Object.keys(put).length) I.setFor(x, put, b === "desktop" ? true : b); });
      const bid = box.getAttribute("data-gs-id"), bed = (bid && I.edits && I.edits[bid]) || {};
      Object.keys(bed).filter((b) => b !== "hover" && b !== "fx").forEach((b) => { const clr = {}; Object.keys(bed[b] || {}).forEach((k) => { clr[k] = ""; }); if (Object.keys(clr).length) I.setFor(box, clr, b === "desktop" ? true : b); });
      if (box.hasAttribute("data-gs-free")) { box.removeAttribute("data-gs-free"); x.setAttribute("data-gs-free", ""); }
      I.setFor(box, { display: "contents" }, true); box.setAttribute("data-gs-group", "");
      const r2 = x.getBoundingClientRect(); moved = Math.abs(r0.top - r2.top) > 2 || Math.abs(r0.left - r2.left) > 2 || Math.abs(r0.width - r2.width) > 2;
    }
    if (!box.hasAttribute("data-gs-group") && I && I.holdPinned) I.holdPinned(box);     // (already placed itself: no change)
    list = []; mark(); E().save(); E().select(box);
    if (moved) { document.getElementById("tUndo").click(); return say("This can't be stacked without moving it. Nothing was changed."); }
    say("Stacked. Press Ctrl/⌘ Z to undo.");
  }
  // one item from the right-click menu or the shortcut
  M.canStack = (el) => !!el && M.on() && !E().topSections().includes(el) && !locked(el);
  M.stackOne = (el) => { if (!M.canStack(el)) return; list = [el]; M.stack(); };

  // ---------- Unstack: the items go back where the stack was ----------
  M.unstack = (box) => {
    if (!box || !box.hasAttribute("data-gs-stack") || !box.isConnected) return;
    E().markStep();
    const d = doc(), w = d.defaultView, par = box.parentElement, kids = [...box.children], I = window.Inspector, sy0 = w.scrollY;
    const fr = document.getElementById("site"), DEV = devWidths();
    // (the page's scroll is put back after each width: 2026-11-11 "when I stack any item, it doesn't hold the scroll
    // position and moves down always" — measuring at phone width made the page taller and the browser moved the view)
    const at = (px, fn) => still(d, () => { if (!px || !fr) return fn(); const old = fr.style.width, sy = w.scrollY; fr.style.width = px + "px"; void fr.offsetWidth; void d.body.offsetWidth;
      try { return fn(); } finally { fr.style.width = old; void fr.offsetWidth; void d.body.offsetWidth; if (w.scrollY !== sy) w.scrollTo(0, sy); } });
    const rel = (el) => { const r = el.getBoundingClientRect(), q = par.getBoundingClientRect(); return { top: r.top - q.top, left: r.left - q.left }; };
    // where each item sits now, and which way the stack ran, on every device
    const was = Object.fromEntries(DEV.map(([k, px]) => [k, at(px, () => ({ row: /^row/.test(w.getComputedStyle(box).flexDirection), pos: new Map(kids.map((x) => [x, rel(x)])) }))]));
    kids.forEach((k) => box.before(k)); box.remove();
    // the stack's gap and its own outer space become the items' own spacing, so nothing moves (one device after another)
    if (I && I.setFor) DEV.forEach(([dev, px]) => at(px, () => kids.forEach((x) => {
      const W = was[dev], a = W.pos.get(x), b = rel(x), c = w.getComputedStyle(x), bucket = dev === "desktop" ? true : dev;
      if (W.row) { const dx = Math.round(a.left - b.left); if (dx) I.setFor(x, { "margin-left": (parseFloat(c.marginLeft) + dx) + "px" }, bucket); }
      else { const dy = Math.round(a.top - b.top); if (dy) I.setFor(x, { "margin-top": (parseFloat(c.marginTop) + dy) + "px" }, bucket); }
    })));
    E().save(); list = kids.length > 1 ? kids : []; if (list.length) { selectFirst(); mark(); M.panel(); } else E().select(kids[0] || null);
    w.scrollTo(0, sy0); requestAnimationFrame(() => w.scrollTo(0, sy0));      // the view stays put
    say("Ungrouped. Press Ctrl/⌘ Z to undo.");
  };

  // ---------- Delete / Duplicate together ----------
  // ---------- Delete inside a grid: the item next to the gap grows into it ----------
  // AI grids often pin each card to its own cell (".sum { grid-column: 2; grid-row: 2 }"): deleting one left an empty hole
  // the other cards never filled (2026-11-11: "I deleted one card, but other cards didn't auto fit this space").
  // Measured at each device width; where a hole would stay, the card beside it (same height) — or above / below it (same
  // width) — takes over its cells. Other devices keep exactly what the design gives that card there. Returns true when it
  // removed the element itself.
  M.gridDel = (el) => {
    const d = doc(), w = d && d.defaultView, par = el && el.parentElement, I = window.Inspector;
    if (!w || !par || !I || !I.setFor) return false;
    const fr = document.getElementById("site"), DEV = devWidths();
    const at = (px, fn) => still(d, () => { if (!px || !fr) return fn(); const old = fr.style.width, sy = w.scrollY; fr.style.width = px + "px"; void fr.offsetWidth; void d.body.offsetWidth;
      try { return fn(); } finally { fr.style.width = old; void fr.offsetWidth; void d.body.offsetWidth; if (w.scrollY !== sy) w.scrollTo(0, sy); } });
    const kidsOf = () => [...par.children].filter((k) => k !== el && !/^(SCRIPT|STYLE|TEMPLATE)$/.test(k.tagName) && (() => { const c = w.getComputedStyle(k); return c.display !== "none" && !/absolute|fixed/.test(c.position); })());
    // the grid lines an item covers: read from where it sits on the grid's tracks, so named areas ("grid-area: sum"), spans
    // and counted-from-the-end lines (1 / -1) all come out as plain line numbers
    const tracks = (pc, ax) => String(ax === "Column" ? pc.gridTemplateColumns : pc.gridTemplateRows).replace(/\[[^\]]*\]/g, " ").trim().split(/\s+/).map(parseFloat).filter((x) => !isNaN(x));
    const lines = (pc, ax) => { const t = tracks(pc, ax); if (!t.length) return null;
      const pr = par.getBoundingClientRect(), g = parseFloat(ax === "Column" ? pc.columnGap : pc.rowGap) || 0;
      const s0 = ax === "Column" ? pr.left + (parseFloat(pc.borderLeftWidth) || 0) + (parseFloat(pc.paddingLeft) || 0) : pr.top + (parseFloat(pc.borderTopWidth) || 0) + (parseFloat(pc.paddingTop) || 0);
      const room = ax === "Column" ? par.clientWidth - (parseFloat(pc.paddingLeft) || 0) - (parseFloat(pc.paddingRight) || 0) : par.clientHeight - (parseFloat(pc.paddingTop) || 0) - (parseFloat(pc.paddingBottom) || 0);
      const used = t.reduce((a, b) => a + b, 0) + g * (t.length - 1), free = Math.max(0, room - used), j = String(ax === "Column" ? pc.justifyContent : pc.alignContent);
      if (/space-/.test(j) && free > 2) return null;                                // spread-out tracks: the gaps aren't the gap
      let x = s0 + (/center/.test(j) ? free / 2 : /end|right|bottom/.test(j) ? free : 0); const st = [], en = [];
      t.forEach((v) => { st.push(x); en.push(x + v); x += v + g; });
      return { st, en }; };
    const near1 = (arr, v) => { let b = -1, bd = 1e9; arr.forEach((x, i) => { const dd = Math.abs(x - v); if (dd < bd) { bd = dd; b = i; } }); return bd < 3 ? b : -1; };
    const line = (r, L, ax) => { if (!L) return null; const a = near1(L.st, ax === "Column" ? r.left : r.top), b = near1(L.en, ax === "Column" ? r.right : r.bottom);
      return a < 0 || b < a ? null : [a + 1, b + 2]; };
    const plan = {};
    let any = false;
    DEV.forEach(([dev, px]) => { plan[dev] = at(px, () => {
      const pc = w.getComputedStyle(par); if (!/grid/.test(pc.display)) return null;
      const kids = kidsOf(), keep = new Map(kids.map((k) => { const c = w.getComputedStyle(k); return [k, `${c.gridColumnStart} / ${c.gridColumnEnd}`, `${c.gridRowStart} / ${c.gridRowEnd}`]; }).map(([k, a, b]) => [k, { col: a, row: b }]));
      const ec = w.getComputedStyle(el); if (ec.display === "none") return { keep };
      // an ordinary grid (every item placed by itself, no named areas): the items close up and the end is simply shorter —
      // a neighbour never grows into the empty spot (QA report 2026-11-14 #8: "items lose their positions after deleting").
      // Only a hand-placed (bento) grid fills the hole.
      const placed = (c) => c.gridColumnStart !== "auto" && !/^span/.test(c.gridColumnStart) || c.gridRowStart !== "auto" && !/^span/.test(c.gridRowStart) || /span\s*[2-9]/.test(c.gridColumnEnd + c.gridRowEnd + c.gridColumnStart + c.gridRowStart);
      if ((!pc.gridTemplateAreas || pc.gridTemplateAreas === "none") && ![el, ...kids].some((k) => placed(w.getComputedStyle(k)))) return { keep };
      const D = el.getBoundingClientRect(); if (D.width < 2 || D.height < 2) return { keep };
      const LC = lines(pc, "Column"), LR = lines(pc, "Row"), dc = line(D, LC, "Column"), dr = line(D, LR, "Row");
      const old = el.style.getPropertyValue("display"), oldP = el.style.getPropertyPriority("display");
      el.style.setProperty("display", "none", "important"); void par.offsetWidth;
      try {
        const rs = kids.map((k) => ({ k, r: k.getBoundingClientRect() })), cx = D.left + D.width / 2, cy = D.top + D.height / 2;
        if (rs.some(({ r }) => cx >= r.left && cx <= r.right && cy >= r.top && cy <= r.bottom)) return { keep };   // the grid closed up by itself
        if (!dc || !dr) return { keep };
        const near = (a, b) => Math.abs(a - b) < 3, cg = parseFloat(pc.columnGap) || 0, rg = parseFloat(pc.rowGap) || 0;
        const side = rs.find(({ r }) => near(r.top, D.top) && near(r.bottom, D.bottom) && (Math.abs(r.left - D.right - cg) < 4 || Math.abs(D.left - r.right - cg) < 4))
          || null;
        const vert = side ? null : rs.find(({ r }) => near(r.left, D.left) && near(r.right, D.right) && (Math.abs(r.top - D.bottom - rg) < 4 || Math.abs(D.top - r.bottom - rg) < 4));
        const nb = side || vert; if (!nb) return { keep };
        const mc = line(nb.r, LC, "Column"), mr = line(nb.r, LR, "Row");
        if (!mc || !mr) return { keep };
        const c2 = side ? [Math.min(mc[0], dc[0]), Math.max(mc[1], dc[1])] : mc, r2 = side ? mr : [Math.min(mr[0], dr[0]), Math.max(mr[1], dr[1])];
        any = true;
        return { keep, nb: nb.k, set: { "grid-column": `${c2[0]} / ${c2[1]}`, "grid-row": `${r2[0]} / ${r2[1]}` } };
      } finally { if (old) el.style.setProperty("display", old, oldP); else el.style.removeProperty("display"); if (!el.getAttribute("style")) el.removeAttribute("style"); }
    }); });
    if (!any) return false;
    el.remove();
    const grown = new Set(DEV.map(([dev]) => plan[dev] && plan[dev].nb).filter(Boolean));
    DEV.forEach(([dev]) => {                               // desktop first (it applies everywhere), then each smaller device
      const P = plan[dev], bucket = dev === "desktop" ? true : dev;
      grown.forEach((k) => {
        if (P && P.nb === k) I.setFor(k, P.set, bucket);
        else if (dev !== "desktop" && P && P.keep && P.keep.get(k)) { const kp = P.keep.get(k); I.setFor(k, { "grid-column": kp.col, "grid-row": kp.row }, bucket); }
      });
    });
    return true;
  };
  // ---------- faked overlaps, repaired when a page opens (2026-11-11: "did you fix the core issue of the overlapping?")
  // A block pulled up into the empty bottom padding of the one above it (margin-top: -90px under padding-bottom: 160px) looks
  // fine but sits inside that block's box: picking one outlined both, and drags, stacks and sizes went wrong. On every device
  // where that is the case, the padding above shrinks by the pull and the pull goes, so nothing moves. Only when the space
  // pulled into is empty and invisible (no fill, no border): a real design overlap (a card over a photo's edge) stays. ----------
  const ovDone = new WeakSet();
  // the elements of the page that may get a negative top margin: matched by a rule (in any media / supports / layer, imported
  // sheets too) or a style attribute that sets margin-top / margin / margin-block(-start) to something that can be below zero
  // (a minus, calc / min / max / clamp, or a variable). → [elements in the body], null when that can't be told for sure, or
  // undefined while one of the page's own sheets is still loading (its rules can't be read yet: ask again a moment later).
  const PULL = /(^|[\s(,])-(\d|\.)|calc\(|min\(|max\(|clamp\(|var\(|env\(|attr\(|inherit/i;
  // (the logical ones too: in a vertical writing mode the top margin is an inline one)
  const PULL_PROPS = ["margin-top", "margin-block-start", "margin-block-end", "margin-inline-start", "margin-inline-end"];
  // (a shorthand only counts through its longhands; with a variable in it the longhands read "" until used: then the
  // shorthand itself is looked at)
  const FONT_CSS = /^https:\/\/(fonts\.googleapis\.com|fonts\.bunny\.net|use\.typekit\.net|p\.typekit\.net|api\.fontshare\.com|fonts\.cdnfonts\.com|rsms\.me\/inter)\//i;
  M.mayPull = (d) => {
    const sels = new Set(); let unsure = false, loading = false;
    const own = (href) => { try { return new URL(href, d.baseURI).origin === d.location.origin; } catch (x) { return false; } };
    const pulls = (st) => PULL_PROPS.some((k) => PULL.test(st.getPropertyValue(k) || ""))
      || ["margin", "margin-block", "margin-inline"].some((k) => /var\(|env\(|attr\(/i.test(st.getPropertyValue(k) || ""));
    const walk = (rules, depth) => {
      for (const r of rules) {
        if (unsure) return;
        if (r.type === 1) {                                   // a style rule
          if (r.cssRules && r.cssRules.length) { unsure = true; return; }     // nested CSS: its selectors are relative
          if (pulls(r.style)) sels.add(r.selectorText);
        } else if (r.type === 3) {                            // @import
          if (FONT_CSS.test(r.href || "")) continue;           // a web-font service's sheet
          let rr = null; try { rr = r.styleSheet && r.styleSheet.cssRules; } catch (x) { if (own(r.href)) loading = true; unsure = true; return; }
          if (rr && depth < 8) walk(rr, depth + 1); else { if (!rr && own(r.href)) loading = true; unsure = true; return; }
        } else if (r.constructor && r.constructor.name === "CSSScopeRule") { unsure = true; return; }   // @scope: :scope / & are relative
        // (by name: the page's rules come from its own window, so instanceof with this window's class is never true)
        else if (r.cssRules) { if (depth < 8) walk(r.cssRules, depth + 1); else { unsure = true; return; } }   // @media, @supports, @layer, @container…
      }
    };
    if (d.adoptedStyleSheets && d.adoptedStyleSheets.length) return null;     // sheets set by a script: not walked
    for (const sh of d.styleSheets) {
      // another site's sheet can't be read: unsure, except a web-font service's (only @font-face, never a margin)
      let rr; try { rr = sh.cssRules; } catch (x) { if (FONT_CSS.test(sh.href || "")) continue; if (sh.href && own(sh.href)) loading = true; unsure = true; break; }
      walk(rr, 0); if (unsure) break;
    }
    if (unsure) return loading ? undefined : null;
    const out = new Set();
    for (const s of sels) {
      // pseudo-elements are no elements; a state (:hover, :focus…) is dropped so the element counts whatever its state
      const q = String(s).replace(/::?(before|after|first-line|first-letter|marker|placeholder|selection|backdrop|file-selector-button)\b(\([^)]*\))?/gi, "")
        .replace(/:(hover|focus-visible|focus-within|focus|active|visited|target)\b/gi, "");
      const parts = []; let dep = 0, cur = "";             // its top-level parts (commas inside :is() / :not() stay)
      for (const ch of q) { if (ch === "(" || ch === "[") dep++; else if (ch === ")" || ch === "]") dep--; if (ch === "," && !dep) { parts.push(cur); cur = ""; } else cur += ch; }
      parts.push(cur);
      let found; try { found = d.body.querySelectorAll(parts.map((x) => x.trim() || "*").join(",")); } catch (x) { return null; }
      for (const x of found) out.add(x);
    }
    for (const x of d.body.querySelectorAll("[style]")) if (pulls(x.style)) out.add(x);
    return [...out];
  };
  M.fixOverlaps = (tries) => {
    const d = doc(), w = d && d.defaultView, I = window.Inspector;
    if (!w || !I || !I.setFor || !d.body || ovDone.has(d)) return 0;
    ovDone.add(d);                                            // once per opened page (never a mark saved into it)
    const fr = document.getElementById("site"), DEV = devWidths();
    // builder speed (2026-12-02): the check lays the page out at every device width (~40-65 ms each time a page opens). A page
    // found clean is remembered for this tab by its exact version (the page's and the style edits'): opened again unchanged,
    // it is not checked again. Without a known version it is always checked, as before.
    // (the site's own stylesheets go by their fingerprinted addresses: a theme / CSS change gives a new key; a page whose fonts
    // are not in yet is never remembered as clean)
    const pv = window.Collab && Collab.version && E().docPage ? Collab.version(E().docPage()) : null;
    const cv = window.Collab && Collab.css && Collab.css.site === (window.GS && GS.site) && Collab.css.ver;
    const sheets = [...d.querySelectorAll('link[rel~="stylesheet"]')].map((l) => l.getAttribute("href") || "").join(",") + "#" + [...d.querySelectorAll("style:not([id^='gs-ed-'])")].map((x) => x.textContent.length).join(",");
    let sh = 0; for (let i = 0; i < sheets.length; i++) sh = (sh * 31 + sheets.charCodeAt(i)) | 0;
    const ck = pv && cv ? "gs-ovok:" + [window.GS && GS.site, E().docPage(), pv, cv, sh, DEV.map((x) => x.join("=")).join(";")].join("|") : "";
    try { if (ck && sessionStorage.getItem(ck)) return 0; } catch (x) {}
    const clean = () => { try { if (ck && (!d.fonts || d.fonts.status === "loaded")) sessionStorage.setItem(ck, "1"); } catch (x) {} return 0; };
    const at = (px, fn) => still(d, () => { if (!px || !fr) return fn(); const old = fr.style.width, sy = w.scrollY; fr.style.width = px + "px"; void fr.offsetWidth; void d.body.offsetWidth;
      try { return fn(); } finally { fr.style.width = old; void fr.offsetWidth; void d.body.offsetWidth; if (w.scrollY !== sy) w.scrollTo(0, sy); } });
    const clear = (c) => (/rgba?\([^)]*,\s*0\)$/.test(c.backgroundColor) || c.backgroundColor === "transparent") && c.backgroundImage === "none" && !(parseFloat(c.borderBottomWidth) > 0) && c.boxShadow === "none";
    const inFlow = (c) => !/absolute|fixed/.test(c.position) && c.display !== "none" && c.float === "none";
    const skip = (x) => x.closest("[data-gs-generated], template, svg, [data-gs-part]") || (x.id || "").startsWith("gs-ed-");
    // which elements CAN have a negative top margin, from the style sheets (any media) and style attributes: only those are
    // read below (a big site, 2026-12-06: reading every element's style at every device width froze the 3 MB templates page
    // ~2.7 s after it opened). null = can't tell (a sheet that can't be read, nested CSS, an odd selector): every element.
    const mayPull = M.mayPull(d);
    if (mayPull === undefined && (tries || 0) < 20) {        // a sheet of the page still loading: again in a moment
      ovDone.delete(d);                                       // (only while the page may still be edited: as editor.js asks)
      const again = (n) => setTimeout(() => {
        if (doc() !== d || n > 40) return;
        if (E().mode !== "edit" || (window.Collab && Collab.readOnly) || (window.GS && GS.busy)) return again(n + 1);   // wait, never while busy
        M.fixOverlaps((tries || 0) + 1); }, 400);
      again(0);
      return 0;
    }
    if (mayPull && !mayPull.length) return clean();
    // the pairs: on any device, a block with a clear negative top margin right under a block whose bottom padding takes it
    const pairs = new Map();
    DEV.forEach(([dev, px]) => at(px, () => {
      for (const x of mayPull || d.body.querySelectorAll("*")) {
        if (skip(x)) continue; const c = w.getComputedStyle(x), mt = -parseFloat(c.marginTop);
        if (!(mt > 4) || !inFlow(c)) continue;
        const p = x.previousElementSibling; if (!p || skip(p)) continue; const pc = w.getComputedStyle(p);
        if (!inFlow(pc) || !clear(pc) || parseFloat(pc.paddingBottom) < mt - 1) continue;
        if (!pairs.has(x)) pairs.set(x, p);
      }
    }));
    if (!pairs.size) return clean();
    // what each pair is on each device, then the repair per device (the other devices keep exactly what they had)
    const plan = new Map(), before = new Map();
    pairs.forEach((p, x) => { plan.set(x, {}); DEV.forEach(([dev, px]) => at(px, () => {
      const c = w.getComputedStyle(x), pc = w.getComputedStyle(p), mt = -parseFloat(c.marginTop), pb = parseFloat(pc.paddingBottom);
      const hack = mt > 4 && inFlow(c) && inFlow(pc) && clear(pc) && pb >= mt - 1;
      plan.get(x)[dev] = { hack, pb, mt: c.marginTop, newPb: Math.max(0, Math.round(pb - mt)) };
      const nx = x.nextElementSibling; before.set(x.tagName + dev + [...pairs.keys()].indexOf(x), [x.getBoundingClientRect().top, nx ? nx.getBoundingClientRect().top : null]);
    })); });
    E().markStep();
    let n = 0;
    pairs.forEach((p, x) => {
      const P = plan.get(x), desk = P.desktop || {};
      DEV.forEach(([dev]) => {
        const v = P[dev]; if (!v) return; const bucket = dev === "desktop" ? true : dev;
        if (v.hack) { I.setFor(p, { "padding-bottom": v.newPb + "px" }, bucket); I.setFor(x, { "margin-top": "0px" }, bucket); n++; }
        else if (dev !== "desktop" && desk.hack) { I.setFor(p, { "padding-bottom": v.pb + "px" }, bucket); I.setFor(x, { "margin-top": v.mt }, bucket); }
      });
    });
    // nothing may move: checked on every device, else the repair is taken back at once
    let moved = false;
    pairs.forEach((p, x) => DEV.forEach(([dev, px]) => at(px, () => {
      const b = before.get(x.tagName + dev + [...pairs.keys()].indexOf(x)); if (!b) return; const nx = x.nextElementSibling;
      if (Math.abs(x.getBoundingClientRect().top - b[0]) > 2 || (nx && b[1] != null && Math.abs(nx.getBoundingClientRect().top - b[1]) > 2)) moved = true;
    })));
    if (moved) { document.getElementById("tUndo").click(); return 0; }
    if (n) { E().save(); say(pairs.size === 1 ? "Fixed a block that overlapped the one above it, so each can be picked and edited on its own. Nothing moved." : `Fixed ${pairs.size} blocks that overlapped the ones above them, so each can be picked and edited on its own. Nothing moved.`); }
    return pairs.size;
  };
  M.act = (a) => {
    live(); if (!list.length) return;
    E().stopEdit(); E().markStep();
    const ok = list.filter((x) => !x.closest("template") && (E().cmsOn && E().cmsOn() ? !x.hasAttribute("data-gs-generated") : !x.closest("[data-gs-generated]")));
    if (a === "del") {
      if (ok.some((x) => E().topSections().includes(x))) return say("Delete sections one at a time.");
      ok.forEach((x) => { if (!x.isConnected) return; if (!(x.parentElement && M.gridDel(x))) x.remove(); }); list = []; mark(); E().save(); E().select(null);
      return say("Deleted " + ok.length + ". Press Ctrl/⌘ Z to bring them back.");
    }
    if (a === "comp") {                      // a group as one component: Stack makes the box, the box becomes the component
      const why = stackWhy(); if (why) return say(why);
      const par = sameParent(), probe = par && par.ownerDocument.createElement("div");
      if (!par || !E().compOk || (par.appendChild(probe), !E().compOk(probe))) { if (probe) probe.remove(); return say("These can't be one component here (inside a header, footer, another component or a CMS list)."); }
      probe.remove();
      const items = [...list]; M.stack(); const box = E().cur();
      if (box && box.hasAttribute("data-gs-stack") && items.every((x) => x.parentElement === box)) E().makeComp(box);   // a refused stack was undone: nothing to make
      return;
    }
    if (a === "dup") {
      if (ok.some((x) => E().topSections().includes(x))) return say("Duplicate sections one at a time.");
      const copies = [...ok].sort(inDom).reverse().map((x) => { const c = x.cloneNode(true); if (E().uniqIds) E().uniqIds(c); x.after(c); if (window.Inspector && Inspector.reId) Inspector.reId(c); return c; }).reverse();
      E().save(); list = copies; selectFirst(); mark(); M.panel();
      return say("Duplicated " + copies.length + ".");
    }
  };

  // ---------- the panel and the right-click menu ----------
  // several picked (2026-11-10: "keep the current panel, just like Framer or Figma"): the normal Design panel,
  // showing the first one's values; every change in it goes to all of them (inspector.js setProp), with the
  // Selection actions at the top
  M.panel = () => { live(); if (window.Inspector && list.length) Inspector.show(list[0]); };
  M.actsHtml = () => {
    const why = stackWhy();
    return `<div class="ms-bar"><button class="btn sm grad" data-msact="stack"${why ? ` disabled title="${why.replace(/"/g, "")}"` : ""}>Stack<kbd>⇧A</kbd></button>
      <button class="btn sm" data-msact="dup">Duplicate</button><button class="btn sm" data-msact="comp"${why ? " disabled" : ""}>Component</button><button class="btn sm" data-msact="del">Delete</button></div>`;
  };
  document.addEventListener("click", (e) => { const b = e.target.closest("#insp [data-msact]"); if (!b || b.disabled) return;
    const a = b.dataset.msact; a === "stack" ? M.stack() : M.act(a); });
  M.menu = (x, y) => {
    const old = document.getElementById("ctxMenu"); if (old) old.remove();
    const m = document.createElement("div"); m.className = "menu ctxmenu"; m.id = "ctxMenu"; m.setAttribute("role", "menu");
    const why = stackWhy();
    m.innerHTML = `<div class="ctx-h">${M.count()} selected</div><button data-ma="stack"${why ? " disabled title=\"" + why.replace(/"/g, "") + "\"" : ""}><span>Stack</span><kbd>⇧A</kbd></button>
      <button data-ma="dup"><span>Duplicate</span></button><button data-ma="comp"${why ? " disabled" : ""}><span>Create component</span><kbd>⌥⌘K</kbd></button><hr><button data-ma="del" class="danger"><span>Delete</span></button>`;
    document.body.appendChild(m);
    m.style.left = Math.min(x, innerWidth - m.offsetWidth - 8) + "px"; m.style.top = Math.min(y, innerHeight - m.offsetHeight - 8) + "px";
    m.querySelectorAll("[data-ma]").forEach((b) => b.onclick = () => { m.remove(); b.dataset.ma === "stack" ? M.stack() : M.act(b.dataset.ma); });
  };

  // ---------- Shift+A (never while typing or with a window open) ----------
  M.key = (e) => {
    // the A key itself (any keyboard layout), Shift held (2026-10-31: "cannot create stack using shortcut")
    if (!M.on() || !(e.code === "KeyA" || (e.key || "").toLowerCase() === "a") || !(e.shiftKey || e.ctrlKey) || (e.shiftKey && e.ctrlKey) || e.metaKey || e.altKey) return;   // Shift+A, or Ctrl+A (2026-11-09)
    const t = e.target;
    if (t && (/^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName) || t.isContentEditable)) return;
    if (E().overlayOpen && E().overlayOpen()) return;
    if (M.count() > 1) { e.preventDefault(); M.stack(); return; }
    const one = E().cur();                                       // one item: wrap it in a stack, like Figma's Shift+A
    if (M.canStack(one)) { e.preventDefault(); list = [one]; M.stack(); }
  };
  document.addEventListener("keydown", M.key);
})();
