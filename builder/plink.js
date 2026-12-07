// Runs inside the site preview, which is sealed off from the builder: its own opaque origin, so the site's scripts can never
// reach bilvo.io or the customer's session (security review 2026-10-22). It tells the builder about link clicks and
// scrolling, and takes scroll requests, by postMessage only. The gateway adds it to preview and live pages.
(function () {
  if (window.parent === window) return;
  window.__gsT0 = performance.now();
  const send = (m) => parent.postMessage(Object.assign({ gsw: "site" }, m), "*");
  const where = () => ({ y: scrollY, h: document.documentElement.scrollHeight, ih: innerHeight });
  document.addEventListener("click", (e) => {
    const a = e.target.closest && e.target.closest("a[href]");
    if (!a || e.defaultPrevented || e.metaKey || e.ctrlKey || e.shiftKey) return;
    const raw = a.getAttribute("href") || "";
    if (/^(mailto:|tel:|javascript:|#)/i.test(raw.trim())) return;          // the page's own anchors scroll as usual
    let u; try { u = new URL(raw, location.href); } catch (x) { return; }
    e.preventDefault(); send({ kind: "link", href: u.href });
  }, true);
  // Esc pressed inside the page: the builder closes its full-screen preview (the page is sealed, so it can't see the key)
  addEventListener("keydown", (e) => { if (e.key === "Escape") send({ kind: "key", key: "Escape" }); });
  let t; addEventListener("scroll", () => { clearTimeout(t); t = setTimeout(() => send(Object.assign({ kind: "scroll" }, where())), 80); }, { passive: true });
  addEventListener("load", () => send(Object.assign({ kind: "ready" }, where())));
  addEventListener("message", (e) => {
    if (e.source !== parent || !e.data || e.data.gsw !== "builder") return;
    const d = e.data;
    if (d.kind === "scroll") scrollTo({ top: +d.y || 0, behavior: d.smooth ? "smooth" : "auto" });
    if (d.kind === "hash") { const el = document.getElementById(String(d.id || "")); if (el) el.scrollIntoView(); }
    if (d.kind === "auto") auto(!!d.on, +d.delay || 0);
    if (d.kind === "fx-scan") setTimeout(() => send({ kind: "fx-scan", items: fxScan() }), Math.max(0, 1400 - (performance.now() - (window.__gsT0 || 0))));
  });
  // What the design itself animates (2026-10-24: "most websites already have some effect"), read here because here
  // the site's own scripts really run. The builder opens a hidden copy of the page and asks; it maps each element back by
  // its data-gs-id, or by its place among the body's children (scripts only add nodes at the end or inside headings).
  const APPEAR = { up: "Rise", fade: "Fade", pop: "Zoom", panel: "Zoom", wipe: "Wipe", img: "Photo reveal", node: "Pop in", grow: "Grow", count: "Count up", line: "Draw" };
  const AOS = (v) => /zoom/.test(v) ? "Zoom" : /fade-up|slide-up/.test(v) ? "Rise" : /fade-down|slide-down/.test(v) ? "Drop" : /fade-left|slide-left/.test(v) ? "From right" : /fade-right|slide-right/.test(v) ? "From left" : /flip/.test(v) ? "Flip" : "Fade";
  function pathOf(el) { const p = []; for (let n = el; n && n !== document.body; n = n.parentElement) { if (!n.parentElement) return null; p.unshift([...n.parentElement.children].indexOf(n)); } return p; }
  function fxScan() {
    const out = [], seen = new Set(), ih = innerHeight;
    const add = (el, what) => {
      if (!el || el.closest("[data-gs-ed-clone], script, style, template")) return;
      let o = seen.has(el) ? out.find((x) => x.el === el) : null;
      if (!o) { o = { el, id: el.getAttribute("data-gs-id") || "", path: pathOf(el) }; out.push(o); seen.add(el); }
      Object.assign(o, what);
    };
    document.querySelectorAll("[data-m]").forEach((el) => { const t = el.getAttribute("data-m"); if (APPEAR[t] && !el.closest(".m-split")) add(el, { in: APPEAR[t], engine: "m", kind: t }); });
    document.querySelectorAll(".m-split").forEach((el) => add(el, { in: "Words rise", engine: "m", kind: "split" }));
    document.querySelectorAll("[data-m-stagger-done]").forEach((el) => add(el, { in: "One by one", engine: "m", kind: "stagger" }));
    document.querySelectorAll("[data-aos]").forEach((el) => add(el, { in: AOS(el.getAttribute("data-aos")), engine: "aos", kind: el.getAttribute("data-aos") }));
    // anything else hidden below the first screen until it scrolls in: an entrance from the design's own code
    if (scrollY < 10) document.querySelectorAll("body *").forEach((el, i) => {
      if (i > 4000 || seen.has(el) || el.closest("[data-m], .m-split, [data-aos]")) return;
      const r = el.getBoundingClientRect(); if (r.top < ih || r.width < 8 || r.height < 8) return;
      const cs = getComputedStyle(el); if (+cs.opacity > 0.05 || cs.visibility === "hidden" || cs.display === "none") return;
      if (el.parentElement && +getComputedStyle(el.parentElement).opacity <= 0.05) return;     // only the outermost one
      add(el, { in: "Fade", engine: "css", kind: "hidden" });
    });
    // never-ending motion: floats, pulses, the design's little product animations
    document.querySelectorAll("[data-m-float], [data-mi]").forEach((el) => add(el, { loop: el.hasAttribute("data-mi") ? "Product animation" : "Float", engine: "m" }));
    if (document.getAnimations) document.getAnimations().forEach((a) => {
      const t = a.effect && a.effect.target; if (!t || t.nodeType !== 1 || !a.effect.getTiming || a.effect.getTiming().iterations !== Infinity) return;
      if (!seen.has(t) || !out.find((x) => x.el === t).loop) add(t, { loop: "Loop" });
    });
    return out.slice(0, 600).map(({ el, ...x }) => x);
  }
  // While the site is still building, the preview drifts slowly down the page and glides back up, so the first look
  // feels alive (2026-10-22). A wheel, touch or key from the viewer pauses it; it picks up again after a while.
  const A = { on: false, y: 0, last: 0, hold: 0, raf: 0 };
  const SPEED = 34;                                         // px per second
  function auto(on, delay) {
    A.on = on && !(matchMedia && matchMedia("(prefers-reduced-motion: reduce)").matches);
    cancelAnimationFrame(A.raf);
    if (!A.on) return;
    A.y = scrollY; A.last = 0; A.hold = performance.now() + delay;
    A.raf = requestAnimationFrame(step);
  }
  function step(t) {
    if (!A.on) return;
    A.raf = requestAnimationFrame(step);
    if (t < A.hold) { A.last = 0; return; }
    if (!A.last) { A.last = t; A.y = scrollY; return; }
    const dt = Math.min(0.1, (t - A.last) / 1000); A.last = t;
    const max = document.documentElement.scrollHeight - innerHeight;
    if (max <= 4) return;
    if (A.y >= max - 1) {                                   // the bottom: rest, glide back to the top, rest, go again
      A.hold = t + 2500;
      setTimeout(() => { if (A.on) { scrollTo({ top: 0, behavior: "smooth" }); A.y = 0; A.hold = performance.now() + 4500; } }, 2400);
      A.y = 0; A.last = 0; return;
    }
    A.y = Math.min(max, A.y + SPEED * dt);
    scrollTo(0, A.y);
  }
  const pause = () => { if (!A.on) return; A.hold = performance.now() + 8000; A.last = 0; };
  ["wheel", "touchstart", "keydown", "mousedown"].forEach((ev) => addEventListener(ev, pause, { passive: true }));
})();
