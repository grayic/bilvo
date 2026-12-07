// Add-ons (gsaddons, 2026-11-15): the core loads whatever add-ons this release ships (addons/index.json, made by
// tools/addons_sync.py) and knows none by name. No add-ons → an empty list, and nothing happens.
(function () {
  const base = (document.currentScript && document.currentScript.src || "").replace(/[^/]*$/, "") + "addons/";
  fetch(base + "index.json", { cache: "no-cache" }).then((r) => r.ok ? r.json() : []).then((list) => {
    (Array.isArray(list) ? list : []).forEach((a) => {
      if (!/^[a-z][a-z0-9-]{1,30}$/.test(a.id || "")) return;
      const v = "?v=" + encodeURIComponent(a.v || "1");
      (a.css || []).forEach((c) => { const l = document.createElement("link"); l.rel = "stylesheet"; l.href = base + a.id + "/" + c + v; document.head.appendChild(l); });
      (a.js || []).forEach((j) => { const s = document.createElement("script"); s.src = base + a.id + "/" + j + v; s.async = false; document.body.appendChild(s); });
    });
  }).catch(() => {});
})();
