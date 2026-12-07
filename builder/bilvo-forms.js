/* Bilvo Self-Hosted — the form sender for published pages.
 * Copyright (C) 2026 Grayic LLC. Licensed under the Functional Source License, Version 1.1, ALv2 Future License (FSL-1.1-ALv2; see LICENSE).
 *
 * Sends every Bilvo form on the page (form[data-gs-form="bilvo"]) to the address in this script's data-endpoint:
 * the owner's webhook or form service (Zapier, Make, n8n, Formspree, Web3Forms, their own app) in a downloaded site,
 * or the local Bilvo server in the preview. Shows one step at a time on multi-step forms, fills hidden fields
 * (page, title, referrer, utm_*, param:<name>), then shows the form's own success / error message or opens its
 * thank-you page. Sent as a plain form post (no files), so any webhook can take it without extra setup. */
(function () {
  if (window.__bilvoForms) return; window.__bilvoForms = 1;
  var me = document.currentScript, END = (me && me.getAttribute("data-endpoint")) || "";
  var UTM = ["utm_source", "utm_medium", "utm_campaign", "utm_term", "utm_content"];
  var Q = new URLSearchParams(location.search);
  try {                                           // the first page they landed on keeps the ad / link that brought them
    var k = "bilvo_first", v = JSON.parse(sessionStorage.getItem(k) || "null");
    if (!v) { v = { referrer: document.referrer || "" }; UTM.forEach(function (u) { if (Q.get(u)) v[u] = Q.get(u); }); sessionStorage.setItem(k, JSON.stringify(v)); }
    var FIRST = v;
  } catch (e) { FIRST = { referrer: document.referrer || "" }; }
  function auto(a) {
    if (a === "page") return location.href;
    if (a === "title") return document.title;
    if (a === "referrer") return FIRST.referrer || "";
    if (UTM.indexOf(a) >= 0) return FIRST[a] || Q.get(a) || "";
    if (a.indexOf("param:") === 0) return Q.get(a.slice(6)) || "";
    return "";
  }
  function steps(f) { return [].slice.call(f.querySelectorAll("[data-gs-step]")); }
  function show(f, i) {
    var s = steps(f); if (!s.length) return;
    i = Math.max(0, Math.min(i, s.length - 1));
    f.setAttribute("data-gs-at", String(i + 1));
    if (i === s.length - 1) f.setAttribute("data-gs-last", ""); else f.removeAttribute("data-gs-last");
    s.forEach(function (x, j) { if (j === i) x.setAttribute("data-gs-cur", ""); else x.removeAttribute("data-gs-cur"); });
    [].slice.call(f.querySelectorAll(".gs-form-track li")).forEach(function (li, j) {
      if (j === i) li.setAttribute("data-gs-cur", ""); else li.removeAttribute("data-gs-cur");
      if (j < i) li.setAttribute("data-gs-past", ""); else li.removeAttribute("data-gs-past");
    });
    var c = f.querySelector(".gs-form-count"); if (c) c.textContent = "Step " + (i + 1) + " of " + s.length;
  }
  function at(f) { return (+f.getAttribute("data-gs-at") || 1) - 1; }
  function valid(box) {
    var ins = box.querySelectorAll("input, select, textarea");
    for (var i = 0; i < ins.length; i++) if (ins[i].willValidate && !ins[i].checkValidity()) { ins[i].reportValidity(); return false; }
    return true;
  }
  function msg(f, ok) {
    var s = f.querySelector("[data-gs-form-success]"), e = f.querySelector("[data-gs-form-error]");
    if (e) e.hidden = ok;
    if (ok && s) {
      s.hidden = false;
      [].slice.call(f.children).forEach(function (x) { if (x !== s && !x.hasAttribute("data-gs-form-error")) x.style.display = "none"; });
    }
  }
  function send(f, btn) {
    if (!END) { msg(f, false); if (window.console) console.warn("Bilvo form: no webhook set. Open the form in Bilvo → Send to."); return; }
    [].slice.call(f.querySelectorAll("input[type=hidden][data-gs-hidden]")).forEach(function (x) { x.value = auto(x.getAttribute("data-gs-hidden")); });
    var body = new URLSearchParams();
    new FormData(f).forEach(function (v, k) { if (typeof v === "string" && k.charAt(0) !== "_") body.append(k, v); });
    body.append("_form", f.getAttribute("data-gs-form-name") || "Form");
    body.append("_page", location.href);
    if (btn) btn.disabled = true;
    // a "simple" cross-site post: no preflight, so any webhook or form service accepts it
    fetch(END, { method: "POST", body: body, mode: "no-cors", credentials: "omit" }).then(function () {
      var r = f.getAttribute("data-gs-redirect");
      if (r) { location.href = r; return; }
      msg(f, true);
    }, function () { msg(f, false); }).then(function () { if (btn) btn.disabled = false; });
  }
  function wire(f) {
    if (f.__bv) return; f.__bv = 1;
    if (f.hasAttribute("data-gs-steps") && steps(f).length > 1) show(f, 0);
    f.addEventListener("click", function (e) {
      var n = e.target.closest && e.target.closest("[data-gs-next]"), b = e.target.closest && e.target.closest("[data-gs-back]");
      if (n) { e.preventDefault(); if (valid(steps(f)[at(f)] || f)) show(f, at(f) + 1); }
      if (b) { e.preventDefault(); show(f, at(f) - 1); }
    });
    f.addEventListener("submit", function (e) {
      e.preventDefault();
      if (f.hasAttribute("data-gs-at") && !f.hasAttribute("data-gs-last")) { if (valid(steps(f)[at(f)] || f)) show(f, at(f) + 1); return; }
      if (!valid(f)) return;
      send(f, e.submitter || f.querySelector("[type=submit]"));
    });
  }
  function all() { [].slice.call(document.querySelectorAll('form[data-gs-form="bilvo"]')).forEach(wire); }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", all); else all();
})();
