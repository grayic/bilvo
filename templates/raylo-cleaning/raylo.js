/* Raylo — behaviour: header that docks on scroll, services dropdown, mobile drawer, FAQ (one open at a time), simple reveals, counters. ?static turns all motion off. */
(function () {
  var root = document.documentElement;
  var STATIC = /[?&]static\b/.test(location.search) || matchMedia("(prefers-reduced-motion: reduce)").matches;
  root.classList.add(STATIC ? "static" : "js");
  if (STATIC) root.style.scrollBehavior = "auto";
  var $ = function (s, r) { return (r || document).querySelector(s); };
  var $$ = function (s, r) { return Array.prototype.slice.call((r || document).querySelectorAll(s)); };

  /* header: floats over the hero, docks to the top once you scroll past it */
  var head = $(".site-head");
  if (head) {
    var onS = function () { head.classList.toggle("is-fixed", scrollY > 160); };
    onS(); addEventListener("scroll", onS, { passive: true });
  }

  /* dropdown: hover-intent on desktop, click everywhere */
  $$(".nav-dd").forEach(function (dd) {
    var btn = $("button", dd), t;
    var set = function (on) { dd.classList.toggle("open", on); btn.setAttribute("aria-expanded", on); };
    btn.addEventListener("click", function (e) { e.stopPropagation(); set(!dd.classList.contains("open")); });
    dd.addEventListener("mouseenter", function () { clearTimeout(t); set(true); });
    dd.addEventListener("mouseleave", function () { t = setTimeout(function () { set(false); }, 160); });
    document.addEventListener("click", function (e) { if (!dd.contains(e.target)) set(false); });
    document.addEventListener("keydown", function (e) { if (e.key === "Escape") set(false); });
  });

  /* mobile drawer */
  var drawer = $(".nav-drawer"), tog = $(".nav-end .nav-toggle");
  if (drawer && tog) {
    var open = function (on) { drawer.classList.toggle("open", on); tog.setAttribute("aria-expanded", on); document.body.style.overflow = on ? "hidden" : ""; };
    tog.addEventListener("click", function () { open(true); });
    $$(".nav-drawer__close, a", drawer).forEach(function (el) { el.addEventListener("click", function () { open(false); }); });
    document.addEventListener("keydown", function (e) { if (e.key === "Escape") open(false); });
  }

  /* FAQ: one answer open at a time */
  $$(".faq").forEach(function (f) {
    $$("details", f).forEach(function (d) {
      d.addEventListener("toggle", function () { if (d.open) $$("details", f).forEach(function (o) { if (o !== d) o.open = false; }); });
    });
  });

  /* reveals — when motion/motion.js is installed (html.m-js) it owns them */
  if (!root.classList.contains("m-js")) {
    $$("[data-reveal-group]").forEach(function (g) { $$(":scope > *", g).forEach(function (c, i) { c.setAttribute("data-reveal", ""); c.style.setProperty("--i", i); }); });
    var targets = $$("[data-reveal]");
    if (STATIC || !("IntersectionObserver" in window)) targets.forEach(function (el) { el.classList.add("in"); });
    else {
      var io = new IntersectionObserver(function (es) { es.forEach(function (en) { if (en.isIntersecting) { en.target.classList.add("in"); io.unobserve(en.target); } }); }, { threshold: .12, rootMargin: "0px 0px -6% 0px" });
      targets.forEach(function (el) { io.observe(el); });
    }
  }

  /* counters: <b data-count="2400" data-suffix="+"> */
  $$("[data-count]").forEach(function (el) {
    var end = parseFloat(el.dataset.count), dec = (el.dataset.count.split(".")[1] || "").length, suf = el.dataset.suffix || "", pre = el.dataset.prefix || "";
    var fmt = function (v) { return pre + v.toFixed(dec).replace(/\B(?=(\d{3})+(?!\d))/g, ",") + suf; };
    if (STATIC || !("IntersectionObserver" in window)) { el.textContent = fmt(end); return; }
    el.textContent = fmt(0);
    var io2 = new IntersectionObserver(function (es) {
      if (!es[0].isIntersecting) return; io2.disconnect();
      var t0 = performance.now(), d = 1400;
      (function tick(t) { var k = Math.min(1, (t - t0) / d), e = 1 - Math.pow(1 - k, 3); el.textContent = fmt(end * e); if (k < 1) requestAnimationFrame(tick); })(t0);
    }, { threshold: .4 });
    io2.observe(el);
  });
})();
