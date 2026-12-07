// Bilvo booking calendar (2026-11-22: "Add booking block"). A customer site's "Book a call" tab needed its Cal.com
// calendar, and Cal.com shows "Error 500" inside the Embed code block: that frame is sealed (sandbox without same-origin, on
// purpose) and Cal.com's app can't run there. This block shows a Cal.com or Calendly booking page in a normal frame, the way
// the Video block shows YouTube: only those booking sites, only their booking pages, nothing else can be put in.
// ONE file makes it: the builder's Blocks panel loads it in the browser, the AI runs it with node, so both make the same thing.
//
// The saved page holds a placeholder card (what the builder shows: it runs no scripts). A small script (RUNTIME, in <head>
// once) puts the calendar in on the live site and in Preview.
//
// AI:  node /opt/gsws/gsbooking.js booking '<json>'   → prints the block's HTML (paste it where it goes)
//      node /opt/gsws/gsbooking.js css <page.html>    → puts the block's styles + script into that page's <head> once
// json: {"url":"https://cal.com/name/15min" | "https://calendly.com/name/30min","height":640,"theme":"auto"|"light"|"dark",
//        "title":"Book a call","radius":16,"class":"…"}
(function (root, make) {
  const B = make();
  if (typeof module === "object" && module.exports) module.exports = B; else root.GSBooking = B;
})(typeof window !== "undefined" ? window : globalThis, function () {
  const B = {};
  const esc = (s) => String(s == null ? "" : s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
  const cls = (v) => String(v == null ? "" : v).split(/\s+/).filter((c) => /^[A-Za-z_][\w-]{0,40}$/.test(c)).slice(0, 6).join(" ");
  B.THEMES = ["auto", "light", "dark"];
  B.HOSTS = "Cal.com or Calendly";
  // which booking page a link is: { kind: "cal" | "calendly", host, path } or null. Only these sites, only a plain page path
  // (letters, digits, - _ . and /), so nothing else can ever be loaded in the frame.
  B.parse = (u) => {
    u = String(u || "").trim();
    if (/^(?:www\.|app\.)?(?:cal\.com|cal\.eu|calendly\.com)\//i.test(u)) u = "https://" + u;   // pasted without https://
    const m = /^https:\/\/(?:www\.|app\.)?(cal\.com|cal\.eu|calendly\.com)\/([A-Za-z0-9][\w.-]{0,80}(?:\/[\w.-]{1,80}){0,3})\/?(?:[?#].*)?$/i.exec(u);
    if (!m || m[2].split("/").some((p) => p === "." || p === "..")) return null;
    const host = m[1].toLowerCase();
    return { kind: host === "calendly.com" ? "calendly" : "cal", host, path: m[2] };
  };
  B.defaults = { url: "", height: 640, theme: "auto", title: "", radius: 16, class: "" };
  B.clean = (c) => {
    c = c && typeof c === "object" ? c : {}; const d = B.defaults;
    const h = Math.round(+c.height), r = Math.round(+c.radius), v = B.parse(c.url);
    return { url: v ? `https://${v.host}/${v.path}` : "", height: isNaN(h) ? d.height : Math.max(320, Math.min(1400, h)),
             theme: B.THEMES.includes(c.theme) ? c.theme : d.theme, title: String(c.title || "").replace(/\s+/g, " ").trim().slice(0, 120),
             radius: isNaN(r) ? d.radius : Math.max(0, Math.min(48, r)), class: cls(c.class) };
  };
  // the frame's address (domain: the site's own host, which Calendly asks for)
  B.frame = (c, domain) => {
    const v = B.parse(c.url); if (!v) return "";
    if (v.kind === "calendly") return `https://calendly.com/${v.path}?embed_type=Inline&hide_gdpr_banner=1${domain ? "&embed_domain=" + encodeURIComponent(domain) : ""}`;
    return `https://${v.host}/${v.path}?embed=true&layout=month_view${c.theme !== "auto" ? "&theme=" + c.theme : ""}`;
  };
  const CAL = '<svg viewBox="0 0 24 24" width="26" height="26" fill="none" aria-hidden="true"><rect x="3.5" y="5" width="17" height="15.5" rx="3" stroke="currentColor" stroke-width="1.6"/><path d="M3.5 10h17M8 3v4M16 3v4" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/><path d="M8.5 14.5h2M13.5 14.5h2M8.5 17.5h2" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/></svg>';
  // what the saved page holds: a card that says which calendar goes here (the live site puts the calendar over it)
  B.inner = (c) => {
    const v = B.parse(c.url);
    return `<div class="gs-booking-ph">${CAL}<b>${v ? "Booking calendar" : "Add a booking calendar"}</b><span>${v ? esc(v.host + "/" + v.path) : `Paste a ${B.HOSTS} link in the panel on the right`}</span>${v ? "<em>The calendar shows on your published site</em>" : ""}</div>`;
  };
  B.attrs = (c) => ({ "data-url": c.url || null, "data-theme": c.theme !== "auto" ? c.theme : null, "data-title": c.title || null,
    style: `--gs-booking-h:${c.height}px;--gs-booking-radius:${c.radius}px` });
  B.html = (cfg) => {
    const c = B.clean(cfg), a = B.attrs(c);
    return `<div class="gs-booking${c.class ? " " + c.class : ""}" data-gs-booking data-gs-name="Booking calendar"${Object.entries(a).filter(([, v]) => v != null).map(([k, v]) => ` ${k}="${esc(v)}"`).join("")}>${B.inner(c)}</div>`;
  };
  B.read = (el) => {
    const st = el.getAttribute("style") || "", h = /--gs-booking-h\s*:\s*(\d+)px/.exec(st), rd = /--gs-booking-radius\s*:\s*(\d+)px/.exec(st);
    return B.clean({ url: el.getAttribute("data-url"), theme: el.getAttribute("data-theme") || "auto", title: el.getAttribute("data-title"),
      height: h ? +h[1] : 640, radius: rd ? +rd[1] : 16 });
  };
  B.apply = (el, cfg) => {                                           // new settings onto a block (its own classes and edits stay)
    const c = B.clean(cfg), a = B.attrs(c);
    ["data-url", "data-theme", "data-title"].forEach((k) => { if (a[k] == null) el.removeAttribute(k); else el.setAttribute(k, a[k]); });
    const st = (el.getAttribute("style") || "").replace(/--gs-booking-(h|radius)\s*:[^;]*;?/g, "").trim().replace(/;$/, "");
    el.setAttribute("style", (st ? st + ";" : "") + a.style);
    el.innerHTML = B.inner(c);
  };
  B.css = [
    ":where(.gs-booking){position:relative;width:100%;height:var(--gs-booking-h,640px);border-radius:var(--gs-booking-radius,16px);overflow:hidden;isolation:isolate}",
    ":where(.gs-booking)>iframe{position:absolute;inset:0;width:100%;height:100%;border:0;display:block;background:transparent}",
    ":where(.gs-booking-ph){position:absolute;inset:0;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:8px;padding:24px;text-align:center;font:500 14px/1.45 system-ui,sans-serif;color:inherit;background:repeating-linear-gradient(135deg,rgba(100,116,139,.07) 0 12px,rgba(100,116,139,.03) 12px 24px);border:1.5px dashed rgba(100,116,139,.4);border-radius:inherit}",
    ":where(.gs-booking-ph) b{font-weight:600;font-size:15px}:where(.gs-booking-ph) span{word-break:break-all;max-width:100%;opacity:.7}:where(.gs-booking-ph) em{font-style:normal;font-size:12px;opacity:.65}",
    ":where(.gs-booking.gs-booking-on) .gs-booking-ph{display:none}",
    ":where(.gs-booking-ph) a{margin-top:4px;font-weight:600;color:inherit;text-decoration:underline;text-underline-offset:3px}",
  ].join("\n");
  // the live page: the calendar goes in (lazily); the placeholder hides once the frame is there
  B.RUNTIME = "(" + function () {
    var ED = function () { return document.documentElement.hasAttribute("data-gs-ed-on") || /[?&]edit=1/.test(location.search); };
    var RX = /^https:\/\/(?:www\.|app\.)?(cal\.com|cal\.eu|calendly\.com)\/([A-Za-z0-9][\w.-]{0,80}(?:\/[\w.-]{1,80}){0,3})\/?$/i;
    function src(el) {
      var m = RX.exec(el.getAttribute("data-url") || ""); if (!m || /(^|\/)\.\.?(\/|$)/.test(m[2])) return "";
      var host = m[1].toLowerCase(), th = el.getAttribute("data-theme");
      if (host === "calendly.com") return "https://calendly.com/" + m[2] + "?embed_type=Inline&hide_gdpr_banner=1&embed_domain=" + encodeURIComponent(location.hostname || "localhost");
      return "https://" + host + "/" + m[2] + "?embed=true&layout=month_view" + (th === "light" || th === "dark" ? "&theme=" + th : "");
    }
    // Preview (and any sealed page: origin "null", no storage) can't run booking sites: Cal.com shows "Error 500" there
    // (Bilvo's Preview is sealed on purpose). The card stays, says so, and links to the booking page (2026-11-22)
    function sealed() { if (self.origin === "null") return true; try { return !window.localStorage; } catch (e) { return true; } }
    function note(el, u) {
      var ph = el.querySelector(".gs-booking-ph"); if (!ph || ph.querySelector("a")) return;
      var em = ph.querySelector("em"); if (em) em.textContent = "Preview can't show booking calendars. It shows on your published site.";
      var a = document.createElement("a"); a.href = u.split("?")[0]; a.target = "_blank"; a.rel = "noopener"; a.textContent = "Open the booking page"; ph.appendChild(a);
    }
    function init() {
      if (ED()) return;
      [].forEach.call(document.querySelectorAll("[data-gs-booking]"), function (el) {
        if (el.hasAttribute("data-gs-b-ready")) return; var u = src(el); if (!u) return; el.setAttribute("data-gs-b-ready", "");
        if (sealed()) return note(el, u);
        var f = document.createElement("iframe"); f.src = u; f.title = el.getAttribute("data-title") || "Booking calendar";
        f.loading = "lazy"; f.allow = "payment; fullscreen"; f.referrerPolicy = "strict-origin-when-cross-origin";
        el.appendChild(f); el.classList.add("gs-booking-on");
      });
    }
    if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init); else init();
  }.toString() + ")();";
  B.STYLE_ID = "gs-booking-style"; B.SCRIPT_ID = "gs-booking-js";
  B.headTags = () => `<style id="${B.STYLE_ID}">\n${B.css}\n</style>\n<script id="${B.SCRIPT_ID}">${B.RUNTIME}</script>`;
  B.withHead = (page) => {
    if (page.includes(B.headTags())) return page;
    const reS = new RegExp(`<style id="${B.STYLE_ID}">[\\s\\S]*?</style>\\s*`), reJ = new RegExp(`<script id="${B.SCRIPT_ID}">[\\s\\S]*?</script>\\s*`);
    page = page.replace(reS, "").replace(reJ, "");
    const m = /<meta\s+charset[^>]*>/i.exec(page) || /<head[^>]*>/i.exec(page), tags = B.headTags();
    return m ? page.slice(0, m.index + m[0].length) + "\n" + tags + page.slice(m.index + m[0].length) : tags + page;
  };
  return B;
});

// ---------- the AI's command line ----------
if (typeof require !== "undefined" && typeof module !== "undefined" && require.main === module) {
  const B = module.exports, [cmd, arg] = process.argv.slice(2), fs = require("fs");
  if (cmd === "booking") {
    let cfg = {}; try { cfg = arg ? JSON.parse(arg) : {}; } catch (e) { console.error("The settings aren't valid JSON: " + e.message); process.exit(2); }
    if (cfg.url && !B.parse(cfg.url)) { console.error("Not a Cal.com or Calendly booking link: " + cfg.url); process.exit(2); }
    process.stdout.write(B.html(cfg) + "\n");
    process.stderr.write("Paste this where the calendar goes, then run: node /opt/gsws/gsbooking.js css <that page>.html\n");
  } else if (cmd === "css" && arg) {
    if (!fs.existsSync(arg)) { console.error("No such page: " + arg); process.exit(2); }
    const before = fs.readFileSync(arg, "utf8"), after = B.withHead(before);
    if (after !== before) fs.writeFileSync(arg, after);
    console.log(after !== before ? "Booking styles added to " + arg : "Booking styles already in " + arg);
  } else {
    console.error("Usage: node /opt/gsws/gsbooking.js booking '<json>'  |  node /opt/gsws/gsbooking.js css <page.html>"); process.exit(2);
  }
}
