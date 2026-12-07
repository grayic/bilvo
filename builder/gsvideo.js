// Bilvo video (2026-11-10: "a video component where we can host our video (max 10 mb) or YouTube or Vimeo").
// ONE file makes it: the builder's Blocks panel loads it in the browser, the AI runs it with node, so both make the same thing.
//
// A video from the site's own files (videos/…, uploaded in the builder, 10 MB at most) is a plain <video>. A YouTube or
// Vimeo video starts as its cover picture with a play button and turns into the player only when it is clicked (the page
// stays quick and nothing is sent to YouTube / Vimeo until then; YouTube's privacy-enhanced address). A background video
// (autoplay) plays silently on a loop, no controls. A small script (RUNTIME, in <head> once) swaps the cover for the player
// on the live site; in the builder nothing runs, so the cover shows.
//
// AI:  node /opt/gsws/gsvideo.js video '<json>'   → prints the video's HTML (paste it where it goes)
//      node /opt/gsws/gsvideo.js css <page.html>  → puts the video styles + script into that page's <head> once
// json: {"url":"https://www.youtube.com/watch?v=…" | "https://vimeo.com/…" | "videos/clip.mp4","poster":"images/cover.webp",
//        "ratio":"16/9","autoplay":false,"muted":false,"mutePhone":false,"controls":true,"loop":false,
//        "title":"What the video shows","radius":16,"class":"…"}
// url may also be a direct link to a video file on the web (https://…/clip.mp4 or .webm).
// Defaults follow autoplay: a video that plays by itself is muted (browsers only allow that), loops and has no controls;
// one that plays on click has controls and sound.
(function (root, make) {
  const V = make();
  if (typeof module === "object" && module.exports) module.exports = V; else root.GSVideo = V;
})(typeof window !== "undefined" ? window : globalThis, function () {
  const V = {};
  const esc = (s) => String(s == null ? "" : s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
  const cls = (v) => String(v == null ? "" : v).split(/\s+/).filter((c) => /^[A-Za-z_][\w-]{0,40}$/.test(c)).slice(0, 6).join(" ");
  V.RATIOS = ["16/9", "4/3", "1/1", "9/16", "21/9"];
  V.MAX_MB = 10;
  // which video a link is: { kind: "youtube" | "vimeo" | "file", id, hash } or null
  V.parse = (u) => {
    u = String(u || "").trim(); let m;
    // a link pasted without https:// ("youtube.com/watch?v=…", "www.vimeo.com/…") is still that video (2026-11-10 bug check)
    if (/^(?:www\.|m\.|player\.)?(?:youtube\.com|youtu\.be|youtube-nocookie\.com|vimeo\.com)\//i.test(u)) u = "https://" + u;
    if ((m = /^(?:https?:)?\/\/(?:www\.|m\.)?(?:youtube\.com\/(?:watch\?(?:.*&)?v=|embed\/|shorts\/|live\/|v\/)|youtu\.be\/|youtube-nocookie\.com\/embed\/)([\w-]{11})/i.exec(u))) return { kind: "youtube", id: m[1] };
    if ((m = /^(?:https?:)?\/\/(?:www\.|player\.)?vimeo\.com\/(?:video\/|channels\/[\w-]+\/|groups\/[\w-]+\/videos\/)?(\d{5,12})(?:\/([0-9a-f]{6,20}))?/i.exec(u)))
      return { kind: "vimeo", id: m[1], hash: m[2] || (/[?&]h=([0-9a-f]{6,20})/i.exec(u) || [])[1] || "" };   // an unlisted video's key
    if (/^(?!https?:|\/\/|data:|javascript:)[\w./-]+\.(mp4|webm)$/i.test(u) && !u.split("/").includes("..")) return { kind: "file", src: u.replace(/^\.?\//, "") };
    // a video file somewhere on the web (2026-11-13: "a link from YouTube, Vimeo or Custom")
    if (/^https:\/\/[\w.-]+\.[a-z]{2,}\/[\w./%~+-]*\.(mp4|webm|m4v|ogv)(\?[\w=&%.-]*)?$/i.test(u)) return { kind: "file", src: u, web: true };
    return null;
  };
  V.defaults = { url: "", poster: "", ratio: "16/9", autoplay: false, muted: null, mutePhone: false, controls: null, loop: null, title: "", radius: 16, class: "" };
  const onOff = (v, d) => v == null || v === "" ? d : v === true || v === 1 || v === "1" || v === "true";
  V.clean = (c) => {
    c = c && typeof c === "object" ? c : {}; const d = V.defaults;
    const poster = /^(?!javascript:|data:)[\w./:%?=&-]{1,500}$/i.test(String(c.poster || "")) && (/^https:\/\//.test(c.poster) || !/^[a-z]+:/i.test(c.poster)) ? String(c.poster) : "";
    const r = Math.round(+c.radius);
    const auto = onOff(c.autoplay, false);
    return { url: V.parse(c.url) ? String(c.url).trim() : "", poster, ratio: V.RATIOS.includes(c.ratio) ? c.ratio : d.ratio, autoplay: auto,
             muted: auto ? true : onOff(c.muted, false), mutePhone: onOff(c.mutePhone, false), controls: onOff(c.controls, !auto), loop: onOff(c.loop, auto),
             title: String(c.title || "").replace(/\s+/g, " ").trim().slice(0, 120), radius: isNaN(r) ? d.radius : Math.max(0, Math.min(48, r)), class: cls(c.class) };
  };
  V.cover = (v) => v && v.kind === "youtube" ? `https://i.ytimg.com/vi/${v.id}/hqdefault.jpg` : "";
  // the player's address for these settings (c: cleaned settings, or true/false for the old "background video" form)
  V.player = (v, c, phone) => {
    if (!v) return "";
    if (typeof c !== "object") c = V.clean({ autoplay: !!c });
    const mute = c.muted || (phone && c.mutePhone);
    if (v.kind === "youtube") return `https://www.youtube-nocookie.com/embed/${v.id}?rel=0&playsinline=1&autoplay=1${mute ? "&mute=1" : ""}${c.controls ? "" : "&controls=0"}${c.loop ? "&loop=1&playlist=" + v.id : ""}`;
    if (v.kind === "vimeo") return `https://player.vimeo.com/video/${v.id}?dnt=1${v.hash ? "&h=" + v.hash : ""}&autoplay=1${mute ? "&muted=1" : ""}${c.loop ? "&loop=1" : ""}${c.controls ? "" : "&controls=0"}${c.autoplay && !c.controls ? "&background=1" : ""}`;
    return "";
  };
  const PLAY = '<svg viewBox="0 0 24 24" width="28" height="28" aria-hidden="true"><path d="M8 5.5v13l11-6.5z" fill="currentColor"/></svg>';
  // what goes inside the box: a <video> for the site's own file, the cover + play button for YouTube / Vimeo
  V.inner = (c) => {
    const v = V.parse(c.url), t = c.title || "Video";
    if (!v) return `<div class="gs-video-empty"><span>Add a video: upload one (up to ${V.MAX_MB} MB) or paste a YouTube or Vimeo link</span></div>`;
    if (v.kind === "file") return `<video class="gs-video-el" src="${esc(v.src)}"${c.poster ? ` poster="${esc(c.poster)}"` : ""}${c.autoplay ? " autoplay" : ""}${c.muted ? " muted" : ""}${c.loop ? " loop" : ""}${c.controls ? " controls" : ""} playsinline preload="${c.autoplay ? "auto" : "metadata"}" aria-label="${esc(t)}"></video>`
      + (!c.autoplay && !c.controls ? `<button type="button" class="gs-video-play" aria-label="Play ${esc(t)}">${PLAY}</button>` : "");
    const pic = c.poster || V.cover(v);
    return `${pic ? `<img class="gs-video-cover" src="${esc(pic)}" alt="" loading="lazy" decoding="async">` : `<span class="gs-video-cover gs-video-blank"></span>`}`
      + (c.autoplay ? "" : `<button type="button" class="gs-video-play" aria-label="Play ${esc(t)}">${PLAY}</button>`);
  };
  V.attrs = (c) => ({ "data-url": c.url || null, "data-poster": c.poster || null, "data-autoplay": c.autoplay ? "" : null, "data-title": c.title || null,
    "data-muted": c.muted ? "1" : "0", "data-controls": c.controls ? "1" : "0", "data-loop": c.loop ? "1" : "0", "data-mute-phone": c.mutePhone ? "" : null,
    style: `--gs-video-ratio:${c.ratio};--gs-video-radius:${c.radius}px` });
  V.html = (cfg) => {
    const c = V.clean(cfg), a = V.attrs(c);
    return `<div class="gs-video${c.class ? " " + c.class : ""}" data-gs-video data-gs-name="Video"${Object.entries(a).filter(([, v]) => v != null).map(([k, v]) => ` ${k}="${esc(v)}"`).join("")}>${V.inner(c)}</div>`;
  };
  V.read = (el) => {
    const st = el.getAttribute("style") || "", r = /--gs-video-ratio\s*:\s*([\d/]+)/.exec(st), rd = /--gs-video-radius\s*:\s*(\d+)px/.exec(st);
    return V.clean({ url: el.getAttribute("data-url"), poster: el.getAttribute("data-poster"), autoplay: el.hasAttribute("data-autoplay"),
      muted: el.getAttribute("data-muted"), controls: el.getAttribute("data-controls"), loop: el.getAttribute("data-loop"), mutePhone: el.hasAttribute("data-mute-phone"),
      title: el.getAttribute("data-title"), ratio: r ? r[1] : "16/9", radius: rd ? +rd[1] : 16 });
  };
  V.apply = (el, cfg) => {                                           // new settings onto a video (its own classes and edits stay)
    const c = V.clean(cfg), a = V.attrs(c);
    ["data-url", "data-poster", "data-autoplay", "data-title", "data-muted", "data-controls", "data-loop", "data-mute-phone"].forEach((k) => { if (a[k] == null) el.removeAttribute(k); else el.setAttribute(k, a[k]); });
    const st = (el.getAttribute("style") || "").replace(/--gs-video-(ratio|radius)\s*:[^;]*;?/g, "").trim().replace(/;$/, "");
    el.setAttribute("style", (st ? st + ";" : "") + a.style);
    el.innerHTML = V.inner(c);
  };
  V.css = [
    ":where(.gs-video){position:relative;width:100%;aspect-ratio:var(--gs-video-ratio,16/9);border-radius:var(--gs-video-radius,16px);overflow:hidden;background:#0b0c12;isolation:isolate}",
    ":where(.gs-video) .gs-video-el,:where(.gs-video) .gs-video-cover,:where(.gs-video) iframe{position:absolute;inset:0;width:100%;height:100%;border:0;object-fit:cover;display:block}",
    ":where(.gs-video) .gs-video-el:not([autoplay]){object-fit:contain;background:#000}",
    ":where(.gs-video) .gs-video-blank{background:linear-gradient(135deg,#1c1f2b,#0b0c12)}",
    ":where(.gs-video-play){position:absolute;left:50%;top:50%;width:72px;height:72px;margin:-36px 0 0 -36px;border:0;border-radius:50%;display:grid;place-items:center;cursor:pointer;color:#111;background:rgba(255,255,255,.92);box-shadow:0 10px 30px rgba(0,0,0,.25);transition:transform .2s}",
    ":where(.gs-video-play):hover{transform:scale(1.06)}:where(.gs-video-play) svg{margin-left:3px}",
    ":where(.gs-video-play):focus-visible{outline:3px solid #fff;outline-offset:3px}",
    // an upright (9:16) video is never wider than a phone: at full width it was nearly two screens tall (2026-11-10 bug check)
    ":where(.gs-video[style*='ratio:9/16']){max-width:min(100%,420px);margin-inline:auto}",
    ":where(.gs-video-empty){position:absolute;inset:0;display:grid;place-items:center;padding:24px;text-align:center;font:500 14px/1.5 system-ui,sans-serif;color:rgba(255,255,255,.75);background:repeating-linear-gradient(135deg,#151824 0 12px,#11131d 12px 24px)}",
  ].join("\n");
  // the live page: the cover turns into the player on click (or at once for a background video)
  // the live page: the cover turns into the player on click (or at once when it plays by itself); "mute on phones" applies
  // on phones; a site video with no controls plays from its own play button
  V.RUNTIME = "(" + function () {
    var ED = function () { return document.documentElement.hasAttribute("data-gs-ed-on") || /[?&]edit=1/.test(location.search); };
    var PHONE = function () { return !!(window.matchMedia && matchMedia("(max-width: 767px)").matches); };
    function opt(el, k, d) { var v = el.getAttribute("data-" + k); return v === "1" ? true : v === "0" ? false : d; }
    function url(el, auto) {
      var u = el.getAttribute("data-url") || "", m, a = auto || el.hasAttribute("data-autoplay");
      var mute = opt(el, "muted", a) || a || (el.hasAttribute("data-mute-phone") && PHONE()), ctl = opt(el, "controls", !a), loop = opt(el, "loop", a);
      if ((m = /(?:youtube\.com\/(?:watch\?(?:.*&)?v=|embed\/|shorts\/|live\/|v\/)|youtu\.be\/|youtube-nocookie\.com\/embed\/)([\w-]{11})/i.exec(u)))
        return "https://www.youtube-nocookie.com/embed/" + m[1] + "?rel=0&playsinline=1&autoplay=1" + (mute ? "&mute=1" : "") + (ctl ? "" : "&controls=0") + (loop ? "&loop=1&playlist=" + m[1] : "");
      if ((m = /vimeo\.com\/(?:video\/|channels\/[\w-]+\/|groups\/[\w-]+\/videos\/)?(\d{5,12})(?:\/([0-9a-f]{6,20}))?/i.exec(u))) {
        var h = m[2] || ((/[?&]h=([0-9a-f]{6,20})/i.exec(u) || [])[1] || "");
        return "https://player.vimeo.com/video/" + m[1] + "?dnt=1" + (h ? "&h=" + h : "") + "&autoplay=1" + (mute ? "&muted=1" : "") + (loop ? "&loop=1" : "") + (ctl ? "" : "&controls=0") + (a && !ctl ? "&background=1" : "");
      }
      return "";
    }
    function play(el, auto) {
      var vid = el.querySelector("video");
      if (vid) { var b0 = el.querySelector(".gs-video-play"); if (b0) b0.remove(); try { var p = vid.play(); if (p && p.catch) p.catch(function () {}); } catch (e) {} return; }
      var src = url(el, auto); if (!src || el.querySelector("iframe")) return;
      var f = document.createElement("iframe"); f.src = src; f.title = el.getAttribute("data-title") || "Video";
      f.allow = "autoplay; fullscreen; picture-in-picture; encrypted-media"; f.allowFullscreen = true; f.loading = "lazy";
      // YouTube refuses a player that arrives without the site's address ("Error 153", 2026-12): the builder's pages send
      // none by default (same-origin / no-referrer), so the frame asks for the site's origin itself
      f.setAttribute("referrerpolicy", "strict-origin-when-cross-origin"); el.appendChild(f);
      var b = el.querySelector(".gs-video-play"); if (b) b.remove();
      var c = el.querySelector(".gs-video-cover"); if (c && !auto) setTimeout(function () { c.remove(); }, 400);
    }
    window.GSVideoPlay = play;
    function init() {
      if (ED()) return;
      [].forEach.call(document.querySelectorAll("[data-gs-video]"), function (el) {
        if (el.hasAttribute("data-gs-v-ready")) return; el.setAttribute("data-gs-v-ready", "");
        var vid = el.querySelector("video");
        if (vid && el.hasAttribute("data-mute-phone") && PHONE()) vid.muted = true;
        if (el.hasAttribute("data-autoplay") && !el.closest("[data-gs-pop]")) return vid ? null : play(el, true);
        var b = el.querySelector(".gs-video-play"); if (b) b.addEventListener("click", function (e) { e.preventDefault(); play(el, false); });
      });
    }
    if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init); else init();
  }.toString() + ")();";
  V.STYLE_ID = "gs-video-style"; V.SCRIPT_ID = "gs-video-js";
  V.headTags = () => `<style id="${V.STYLE_ID}">\n${V.css}\n</style>\n<script id="${V.SCRIPT_ID}">${V.RUNTIME}</script>`;
  V.withHead = (page) => {
    if (page.includes(V.headTags())) return page;
    const reS = new RegExp(`<style id="${V.STYLE_ID}">[\\s\\S]*?</style>\\s*`), reJ = new RegExp(`<script id="${V.SCRIPT_ID}">[\\s\\S]*?</script>\\s*`);
    page = page.replace(reS, "").replace(reJ, "");
    const m = /<meta\s+charset[^>]*>/i.exec(page) || /<head[^>]*>/i.exec(page), tags = V.headTags();
    return m ? page.slice(0, m.index + m[0].length) + "\n" + tags + page.slice(m.index + m[0].length) : tags + page;
  };
  return V;
});

// ---------- the AI's command line ----------
if (typeof require !== "undefined" && typeof module !== "undefined" && require.main === module) {
  const V = module.exports, [cmd, arg] = process.argv.slice(2), fs = require("fs");
  if (cmd === "video") {
    let cfg = {}; try { cfg = arg ? JSON.parse(arg) : {}; } catch (e) { console.error("The settings aren't valid JSON: " + e.message); process.exit(2); }
    if (cfg.url && !V.parse(cfg.url)) { console.error("Not a YouTube / Vimeo link or a videos/….mp4 file of the site: " + cfg.url); process.exit(2); }
    process.stdout.write(V.html(cfg) + "\n");
    process.stderr.write("Paste this where the video goes, then run: node /opt/gsws/gsvideo.js css <that page>.html\n");
  } else if (cmd === "css" && arg) {
    if (!fs.existsSync(arg)) { console.error("No such page: " + arg); process.exit(2); }
    const before = fs.readFileSync(arg, "utf8"), after = V.withHead(before);
    if (after !== before) fs.writeFileSync(arg, after);
    console.log(after !== before ? "Video styles added to " + arg : "Video styles already in " + arg);
  } else {
    console.error("Usage: node /opt/gsws/gsvideo.js video '<json>'  |  node /opt/gsws/gsvideo.js css <page.html>"); process.exit(2);
  }
}
