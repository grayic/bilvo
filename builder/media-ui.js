// Videos and popups in the visual builder (2026-11-10: "a video component where we can host our video (max 10 mb) or
// YouTube or Vimeo" and "a dedicated overlay building system … video popups"). Drawn by gsvideo.js and gspopup.js (the same
// files the AI uses). This file adds: VideoUI / PopupUI .build() for the Blocks panel, the "Video" card when a video is picked
// (upload, YouTube / Vimeo link, cover picture, shape, corners, background video), and the "Popup" card when a popup or
// anything in it is picked (name, size, backdrop, open by itself, which buttons open it). A popup shows on the canvas while
// it is picked; any link can open it ("Link to" → Popups). Nothing runs in the builder: covers show, popups don't animate.
(function () {
  const esc = (s) => String(s ?? "").replace(/[&<>"'`]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;", "`": "&#96;" })[c]);
  const E = () => window.Editor, I = () => window.Inspector, V = () => window.GSVideo, PP = () => window.GSPopup;
  const say = (m) => { if (window.toast) toast(m); };
  const row = (label, ctl, cls) => `<div class="pr${cls ? " " + cls : ""}"><span class="pl"><span>${label}</span></span><div class="pc">${ctl}</div></div>`;
  const segs = (key, cur, opts) => `<div class="segs">${opts.map(([v, l, t]) => `<button type="button" data-${key}="${v}" class="${String(cur) === String(v) ? "on" : ""}"${t ? ` title="${esc(t)}"` : ""}>${l}</button>`).join("")}</div>`;
  const up = () => "../".repeat(Math.max(0, String(E().page || "").split("/").length - 1));       // a page in a folder
  const fromRoot = (p) => p && !/^(https?:|\/\/|data:)/i.test(p) ? up() + p.replace(/^\.?\//, "") : p;
  const toRoot = (p) => { const u = up(); return p && u && p.startsWith(u) ? p.slice(u.length) : p; };

  function ensureHead(d, M) {
    d = d || (E().getDoc && E().getDoc()); if (!d || !M) return false;
    let st = d.getElementById(M.STYLE_ID), ch = false;
    if (!st) { st = d.createElement("style"); st.id = M.STYLE_ID; const cs = d.head && d.head.querySelector("meta[charset]"); if (cs) cs.after(st); else (d.head || d.documentElement).prepend(st); ch = true; }
    if (st.textContent.trim() !== M.css.trim()) { st.textContent = "\n" + M.css + "\n"; ch = true; }
    let js = d.getElementById(M.SCRIPT_ID);
    if (!js) { js = d.createElement("script"); js.id = M.SCRIPT_ID; d.head.appendChild(js); ch = true; }              // runs on the live site, never in the builder
    if (js.textContent !== M.RUNTIME) { js.textContent = M.RUNTIME; ch = true; }
    return ch;
  }
  async function upload(file, kind) {
    const okV = /\.(mp4|webm|m4v)$/i.test(file.name) || /^video\/(mp4|webm)$/.test(file.type);
    if (kind === "video") {
      // iPhone and Mac videos are .MOV: they're shown in the picker so the owner learns what to do instead of not finding them
      if (/\.mov$/i.test(file.name) || file.type === "video/quicktime") { say("iPhone and Mac videos (.MOV) can't be added here. Put it on YouTube or Vimeo and paste its link, or save it as an MP4 (up to " + (V().MAX_MB || 10) + " MB) and upload that."); return null; }
      if (!okV) { say("Pick an MP4 or WebM video."); return null; }
      if (file.size > (V().MAX_MB || 10) * 1024 * 1024) { say(`That video is ${Math.round(file.size / 1048576)} MB. Videos can be up to ${V().MAX_MB} MB here: for a longer one, put it on YouTube or Vimeo and paste its link.`); return null; }
      say("Uploading the video…");                                     // only once it can go up
    }
    const name = file.name.toLowerCase().replace(/[^a-z0-9.]+/g, "-");
    const r = await wsApi("asset?name=" + encodeURIComponent(name), { method: "POST", body: file });
    if (!r.ok) { say(r.d && r.d.error === "too_big" ? `Videos can be up to ${r.d.max_mb} MB.` : r.d && r.d.error === "ai_busy" ? "The AI is working on your site. Try again when it's done." : (r.d && r.d.message) || "Couldn't upload that file."); return null; }
    return r.d.path;
  }

  // ======================= Video =======================
  const VU = window.VideoUI = {};
  VU.build = (d, cfg) => {
    const t = d.createElement("template"); t.innerHTML = V().html(cfg || {});
    const el = t.content.firstElementChild; el.setAttribute("data-gs-user", ""); ensureHead(d, V());
    return el;
  };
  VU.attach = (d) => d && d.querySelector("[data-gs-video]") ? ensureHead(d, V()) : false;
  const vBox = (el) => el && el.closest && el.closest("[data-gs-video]");
  // the Video card (2026-11-13): where the video comes from (a link first, or an upload), cover, shape (a dropdown),
  // corners, and plain on/off switches: Auto play, Mute, Mute on phones, Show controls, Loop
  const RATIO_NAMES = { "16/9": "16:9 · Wide", "4/3": "4:3 · Classic", "1/1": "1:1 · Square", "9/16": "9:16 · Tall", "21/9": "21:9 · Cinema" };
  const sw = (k, on, dis, tip) => `<label class="vu-sw${dis ? " dis" : ""}"${tip ? ` title="${esc(tip)}"` : ""}><input type="checkbox" data-vu-k="${k}"${on ? " checked" : ""}${dis ? " disabled" : ""}><i></i></label>`;
  const CHEV = '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" aria-hidden="true"><path d="M18 9.00005C18 9.00005 13.5811 15 12 15C10.4188 15 6 9 6 9" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/></svg>';
  const TICK = '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" aria-hidden="true"><path d="M5 14L8.5 17.5L19 6.5" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>';
  const drop = (key, cur, opts) => `<div class="vdd" data-vdd="${key}"><button type="button" class="vdd-b" aria-haspopup="listbox" aria-expanded="false"><span>${esc((opts.find((o) => o[0] === cur) || opts[0])[1])}</span>${CHEV}</button>
    <div class="vdd-m" role="listbox" hidden>${opts.map(([v, l]) => `<button type="button" role="option" data-v="${esc(v)}" class="${v === cur ? "on" : ""}" aria-selected="${v === cur}"><span>${esc(l)}</span>${v === cur ? TICK : ""}</button>`).join("")}</div></div>`;
  VU.panel = (el) => {
    const b = vBox(el); if (!b || !V()) return "";
    const c = V().read(b), v = V().parse(c.url);
    // the corners the video really shows (the site's own styles or a Radius set in Style can differ from the saved setting)
    const shownR = (() => { try { const n = parseFloat(b.ownerDocument.defaultView.getComputedStyle(b).borderTopLeftRadius); return isNaN(n) ? c.radius : Math.round(n); } catch (e) { return c.radius; } })();
    const tab = b._vuTab || (v && v.kind === "file" && !v.web ? "up" : "link");
    const kind = !v ? "" : v.kind === "youtube" ? "YouTube" : v.kind === "vimeo" ? "Vimeo" : v.web ? "Video link" : "";
    const linkVal = v && (v.kind !== "file" || v.web) ? c.url : "";
    return `<section class="pg vu"><h4><span>Video</span></h4>
      <div class="vu-src"><div class="segs vu-tabs" role="tablist"><button type="button" role="tab" data-vu-tab="link" class="${tab === "link" ? "on" : ""}">Use link</button><button type="button" role="tab" data-vu-tab="up" class="${tab === "up" ? "on" : ""}">Upload</button></div>
      ${tab === "link"
        ? `<label class="nf vu-url"><input data-vu-url value="${esc(linkVal)}" placeholder="Paste a YouTube, Vimeo or video link" spellcheck="false">${kind ? `<i class="vu-kind">${esc(kind)}</i>` : ""}</label>`
        : `<div class="vu-upw"><button type="button" class="btn sm vu-upb" data-vu-up>${v && v.kind === "file" && !v.web ? "Replace video" : "Upload a video"}</button><input type="file" accept="video/mp4,video/webm,video/quicktime,.mp4,.webm,.m4v,.mov" data-vu-file hidden>
           <span class="dim small">${v && v.kind === "file" && !v.web ? esc(c.url.split("/").pop()) : `MP4 or WebM, up to ${V().MAX_MB} MB`}</span></div>`}</div>
      ${row("Cover", `${(() => { const pic = c.poster ? fromRoot(c.poster) : V().cover(v); return pic ? `<span class="vu-cov" title="${c.poster ? "The cover picture" : "YouTube's own picture (add one to change it)"}"><img src="${esc(pic)}" alt=""></span>` : ""; })()}<button type="button" class="btn sm" data-vu-cover>${c.poster ? "Change" : V().cover(v) ? "Change" : "Add a picture"}</button>${c.poster ? `<button type="button" class="btn sm ghost" data-vu-nocover>Remove</button>` : ""}<input type="file" accept="image/*" data-vu-cfile hidden>`)}
      ${row("Shape", drop("ratio", c.ratio, V().RATIOS.map((r) => [r, RATIO_NAMES[r] || r.replace("/", ":")])))}
      ${row("Corners", `<label class="nf"><input data-vu-radius inputmode="decimal" value="${shownR}"><i>px</i></label>`)}
      <div class="vu-sws">
        ${row("Auto play", sw("autoplay", c.autoplay))}
        ${row("Mute", sw("muted", c.muted, c.autoplay, c.autoplay ? "Browsers only play a video by itself when it's muted" : ""))}
        ${c.muted ? "" : row("Mute on phones", sw("mutePhone", c.mutePhone))}
        ${row("Show controls", sw("controls", c.controls))}
        ${row("Loop", sw("loop", c.loop))}
      </div>
      ${c.autoplay ? `<p class="vu-note">Plays by itself, muted. Browsers don't allow sound until the visitor clicks.</p>` : ""}
    </section>`;
  };
  VU.wire = (box, el) => {
    const b = vBox(el); if (!b || !box.querySelector(".vu")) return;
    const cur = () => Object.assign(V().read(b), { poster: b.getAttribute("data-poster") || "" });
    let refocus = null;
    const redraw = () => setTimeout(() => { const f = refocus; refocus = null; const pr = I().show(el.isConnected ? el : b);
      if (f) Promise.resolve(pr).then(() => setTimeout(() => { const n = document.querySelector("#insp " + f); if (n) { n.focus(); const L = n.value.length; try { n.setSelectionRange(L, L); } catch (e) {} } }, 0)); }, 30);
    const set = (patch, quiet) => {
      if (E().markStep) E().markStep();
      const c = Object.assign(cur(), patch); V().apply(b, c); ensureHead(b.ownerDocument, V());
      // what the page shows is relative to the page: the settings keep site-root paths, the <video> / cover point at them
      const vid = b.querySelector("video"), img = b.querySelector("img.gs-video-cover");
      if (vid && V().parse(c.url) && V().parse(c.url).kind === "file") vid.setAttribute("src", fromRoot(c.url));
      if (vid && c.poster) vid.setAttribute("poster", fromRoot(c.poster));
      if (img && c.poster) img.setAttribute("src", fromRoot(c.poster));
      // Corners win over the site's own styles and a Radius set in Style (2026-11-14: "the video corner radius is not
      // working"): the same value is the box's own corner edit, on every device, and the video inside is clipped to it
      if ("radius" in patch && I() && I().setFor) {
        const r = Math.max(0, Math.min(48, Math.round(+patch.radius) || 0)), CORN = ["border-top-left-radius", "border-top-right-radius", "border-bottom-right-radius", "border-bottom-left-radius"];
        const clr = Object.fromEntries(["border-radius", ...CORN].map((k) => [k, ""]));
        ((window.Devices && Devices.small()) || []).forEach((d) => I().setFor(b, clr, d.id));
        I().setFor(b, Object.assign({}, Object.fromEntries(CORN.map((k) => [k, ""])), { "border-radius": r + "px" }, b.tagName !== "VIDEO" ? { overflow: "hidden" } : {}), true);
      }
      E().save(); if (!quiet) redraw();       // quiet: only the page changes (Corners keeps its cursor while arrows step it)
    };
    box.querySelectorAll("[data-vu-tab]").forEach((x) => x.onclick = () => { b._vuTab = x.dataset.vuTab; redraw(); });
    const f = box.querySelector("[data-vu-file]");
    if (f) {
      box.querySelector("[data-vu-up]").onclick = () => f.click();
      f.onchange = async () => { const file = f.files[0]; f.value = ""; if (!file) return; const p = await upload(file, "video"); if (p) { set({ url: p }); say("Video added."); } };
    }
    const u = box.querySelector("[data-vu-url]");
    if (u) u.onchange = async () => {
      let val = u.value.trim(); if (!val) return;
      if (/^(www\.|m\.)?(youtube\.com|youtu\.be|vimeo\.com)\//i.test(val)) val = "https://" + val;
      const v = V().parse(val); if (!v || (v.kind === "file" && !v.web)) return say("Paste a YouTube or Vimeo link, or a link to an MP4 or WebM video.");
      // a Vimeo video has no picture address we can work out, so the box was black: its cover is asked from Vimeo once.
      // A cover picked that way goes again when the link changes; one the owner chose stays (2026-11-10 bug check)
      const auto = b.hasAttribute("data-gs-autoposter"), patch = { url: val };
      if (auto) { patch.poster = ""; b.removeAttribute("data-gs-autoposter"); }
      set(patch);
      if (v.kind === "vimeo" && !b.getAttribute("data-poster")) {
        try {
          const r = await fetch("https://vimeo.com/api/oembed.json?width=1280&url=" + encodeURIComponent(val), { credentials: "omit" });
          const j = r.ok ? await r.json() : null, th = j && j.thumbnail_url;
          if (th && /^https:\/\/i\.vimeocdn\.com\//.test(th) && b.getAttribute("data-url") === val && !b.getAttribute("data-poster")) { b.setAttribute("data-gs-autoposter", ""); set({ poster: th }); }
        } catch (e) {}
      }
    };
    const cf = box.querySelector("[data-vu-cfile]");
    box.querySelector("[data-vu-cover]").onclick = () => cf.click();
    // a cover that doesn't load shows nothing, never a broken picture (2026-11-14)
    box.querySelectorAll(".vu-cov img").forEach((im) => { const gone = () => { const w = im.closest(".vu-cov"); if (w) w.remove(); };
      im.addEventListener("error", gone); if (im.complete && !im.naturalWidth) gone(); });
    cf.onchange = async () => { const file = cf.files[0]; cf.value = ""; if (!file) return; const p = await upload(file, "image"); if (p) { b.removeAttribute("data-gs-autoposter"); set({ poster: p }); } };
    const nc = box.querySelector("[data-vu-nocover]"); if (nc) nc.onclick = () => { b.removeAttribute("data-gs-autoposter"); set({ poster: "" }); };
    // the Shape dropdown
    box.querySelectorAll("[data-vdd]").forEach((w) => {
      const bt = w.querySelector(".vdd-b"), m = w.querySelector(".vdd-m");
      const shut = () => { m.hidden = true; bt.setAttribute("aria-expanded", "false"); w.classList.remove("open"); document.removeEventListener("pointerdown", out, true); };
      const out = (e) => { if (!w.contains(e.target)) shut(); };
      bt.onclick = () => { if (!m.hidden) return shut(); m.hidden = false; bt.setAttribute("aria-expanded", "true"); w.classList.add("open"); document.addEventListener("pointerdown", out, true); const on = m.querySelector(".on") || m.firstElementChild; on && on.focus(); };
      m.onclick = (e) => { const o = e.target.closest("[data-v]"); if (!o) return; shut(); if (w.dataset.vdd === "ratio") set({ ratio: o.dataset.v }); };
      m.onkeydown = (e) => { const os = [...m.querySelectorAll("[data-v]")], i = os.indexOf(document.activeElement);
        if (e.key === "ArrowDown" || e.key === "ArrowUp") { e.preventDefault(); (os[(i + (e.key === "ArrowDown" ? 1 : os.length - 1)) % os.length] || os[0]).focus(); }
        if (e.key === "Escape") { e.preventDefault(); shut(); bt.focus(); } };
    });
    box.querySelectorAll("[data-vu-k]").forEach((x) => x.onchange = () => {
      const k = x.dataset.vuK, on = x.checked, patch = { [k]: on };
      if (k === "autoplay" && on) Object.assign(patch, { muted: true, loop: true, controls: false });      // a video that plays by itself: muted, looping, no controls (each can change after)
      if (k === "autoplay" && !on) Object.assign(patch, { controls: true, muted: false, loop: false });
      set(patch);
    });
    // Corners: arrow keys step it (Shift: 10) and the field keeps the cursor, so holding the key keeps going (2026-11-14)
    const rd = box.querySelector("[data-vu-radius]");
    rd.onchange = () => set({ radius: parseFloat(rd.value) || 0 }, true);
    rd.onkeydown = (e) => {
      if (e.key === "Enter") { rd.blur(); return; }
      if (e.key !== "ArrowUp" && e.key !== "ArrowDown") return;
      e.preventDefault(); e.stopImmediatePropagation(); const n = Math.max(0, Math.min(48, (parseFloat(rd.value) || 0) + (e.key === "ArrowUp" ? 1 : -1) * (e.shiftKey ? 10 : 1)));
      rd.value = n; set({ radius: n }, true);
      // if anything redraws the panel meanwhile (the save, the layers), the new Corners box takes the cursor back
      // (unless the owner clicks somewhere else meanwhile)
      let clicked = false; const onDown = () => { clicked = true; }; document.addEventListener("pointerdown", onDown, { capture: true, once: true });
      [40, 160, 400].forEach((ms) => setTimeout(() => { if (ms === 400) document.removeEventListener("pointerdown", onDown, true); if (clicked) return;
        const nn = document.querySelector("#insp [data-vu-radius]"), ae = document.activeElement;
        if (ae && ae !== nn && ae.isConnected && /^(INPUT|TEXTAREA|SELECT|BUTTON)$/.test(ae.tagName) && !ae.matches("[data-vu-radius]")) return;     // tabbed to another field: it keeps the cursor
        if (nn && document.activeElement !== nn) { nn.focus(); const L = nn.value.length; try { nn.setSelectionRange(L, L); } catch (x) {} } }, ms));
    };
  };

  // ======================= Booking calendar (2026-11-22: "Add booking block") =======================
  // A Cal.com or Calendly booking page in the page (gsbooking.js). The builder runs no scripts, so the canvas shows a card that
  // says which calendar goes there; the calendar itself loads on the live site and in Preview. The card: the link, Height,
  // Colours (Cal.com's own light / dark look) and Corners.
  const BK = () => window.GSBooking;
  const BU = window.BookingUI = {};
  BU.build = (d, cfg) => {
    const t = d.createElement("template"); t.innerHTML = BK().html(cfg || {});
    const el = t.content.firstElementChild; el.setAttribute("data-gs-user", ""); ensureHead(d, BK());
    return el;
  };
  BU.attach = (d) => d && d.querySelector("[data-gs-booking]") ? ensureHead(d, BK()) : false;
  const bBox = (el) => el && el.closest && el.closest("[data-gs-booking]");
  BU.panel = (el) => {
    const b = bBox(el); if (!b || !BK()) return "";
    const c = BK().read(b), v = BK().parse(c.url);
    const kind = !v ? "" : v.kind === "calendly" ? "Calendly" : "Cal.com";
    const shownR = (() => { try { const n = parseFloat(b.ownerDocument.defaultView.getComputedStyle(b).borderTopLeftRadius); return isNaN(n) ? c.radius : Math.round(n); } catch (e) { return c.radius; } })();
    return `<section class="pg vu bku"><h4><span>Booking calendar</span></h4>
      <label class="nf vu-url"><input data-bk-url value="${esc(c.url)}" placeholder="Paste a Cal.com or Calendly link" spellcheck="false">${kind ? `<i class="vu-kind">${esc(kind)}</i>` : ""}</label>
      ${row("Height", `<label class="nf"><input data-bk-h inputmode="numeric" value="${c.height}"><i>px</i></label>`)}
      ${v && v.kind === "calendly" ? "" : row("Colours", segs("bk-theme", c.theme, [["auto", "Auto", "Follows the visitor's light or dark setting"], ["light", "Light"], ["dark", "Dark"]]))}
      ${row("Corners", `<label class="nf"><input data-bk-radius inputmode="decimal" value="${shownR}"><i>px</i></label>`)}
      <p class="vu-note">${v ? "The calendar shows on your published site (Preview can't run booking calendars). Here you see where it goes." : "Copy the link of your booking page in Cal.com or Calendly (for example cal.com/you/15min) and paste it above."}</p>
    </section>`;
  };
  BU.wire = (box, el) => {
    const b = bBox(el); if (!b || !box.querySelector(".bku")) return;
    const redraw = () => setTimeout(() => I().show(el.isConnected ? el : b), 30);
    const set = (patch, quiet) => {
      if (E().markStep) E().markStep();
      BK().apply(b, Object.assign(BK().read(b), patch)); ensureHead(b.ownerDocument, BK());
      if ("radius" in patch && I() && I().setFor) {                // Corners win over the site's own styles (as on the Video card)
        const r = Math.max(0, Math.min(48, Math.round(+patch.radius) || 0)), CORN = ["border-top-left-radius", "border-top-right-radius", "border-bottom-right-radius", "border-bottom-left-radius"];
        const clr = Object.fromEntries(["border-radius", ...CORN].map((k) => [k, ""]));
        ((window.Devices && Devices.small()) || []).forEach((d) => I().setFor(b, clr, d.id));
        I().setFor(b, Object.assign({}, Object.fromEntries(CORN.map((k) => [k, ""])), { "border-radius": r + "px", overflow: "hidden" }), true);
      }
      E().save(); if (!quiet) redraw();
    };
    const u = box.querySelector("[data-bk-url]");
    if (u) u.onchange = () => {
      const val = u.value.trim();
      if (!val) return set({ url: "" });
      if (!BK().parse(val)) return say("Paste the link of a Cal.com or Calendly booking page, like cal.com/you/15min.");
      set({ url: val }); say("Booking calendar set. Open Preview to see it.");
    };
    const h = box.querySelector("[data-bk-h]");
    if (h) { h.onchange = () => set({ height: parseFloat(h.value) || 640 }, true);
      h.onkeydown = (e) => { if (e.key === "Enter") return h.blur(); if (e.key !== "ArrowUp" && e.key !== "ArrowDown") return;
        e.preventDefault(); const n = Math.max(320, Math.min(1400, (parseFloat(h.value) || 640) + (e.key === "ArrowUp" ? 1 : -1) * (e.shiftKey ? 50 : 10))); h.value = n; set({ height: n }, true); }; }
    box.querySelectorAll("[data-bk-theme]").forEach((x) => x.onclick = () => set({ theme: x.dataset.bkTheme }));
    const rd = box.querySelector("[data-bk-radius]");
    if (rd) { rd.onchange = () => set({ radius: parseFloat(rd.value) || 0 }, true);
      rd.onkeydown = (e) => { if (e.key === "Enter") return rd.blur(); if (e.key !== "ArrowUp" && e.key !== "ArrowDown") return;
        e.preventDefault(); const n = Math.max(0, Math.min(48, (parseFloat(rd.value) || 0) + (e.key === "ArrowUp" ? 1 : -1) * (e.shiftKey ? 10 : 1))); rd.value = n; set({ radius: n }, true); }; }
  };

  // ======================= Popup =======================
  const PU = window.PopupUI = {};
  const taken = (d) => (id) => !!d.getElementById(id);
  PU.build = (d, kind) => {
    const preset = kind === "pop-video" ? "video" : "message";
    const cfg = Object.assign({}, PP().PRESETS[preset]);
    const t = d.createElement("template"); t.innerHTML = PP().html(cfg, V(), taken(d));
    const el = t.content.firstElementChild; el.setAttribute("data-gs-user", "");
    ensureHead(d, PP()); if (cfg.video) ensureHead(d, V());
    return el;
  };
  PU.attach = (d) => {
    if (!d) return false; let ch = false;
    if (d.querySelector("[data-gs-pop]")) ch = ensureHead(d, PP()) || ch;
    return ch;
  };
  const pBox = (el) => el && el.closest && el.closest("[data-gs-pop]");
  // only the picked popup shows on the canvas (an editing mark, never saved: the editor strips data-gs-ed-popopen)
  PU.showOnly = (p) => { const d = E().getDoc && E().getDoc(); if (!d) return; d.querySelectorAll("[data-gs-pop][data-gs-ed-popopen]").forEach((x) => { if (x !== p) x.removeAttribute("data-gs-ed-popopen"); }); if (p) p.setAttribute("data-gs-ed-popopen", ""); };
  const openers = (p) => [...p.ownerDocument.querySelectorAll(`a[href="#${CSS.escape(p.id)}"], [data-gs-pop-open="${CSS.escape(p.id)}"]`)].filter((a) => !p.contains(a));
  PU.panel = (el) => {
    const p = pBox(el); PU.showOnly(p || null);
    if (!p || !PP()) return "";
    const c = PP().read(p), ops = openers(p);
    return `<section class="pg pu"><h4><span>Popup</span></h4>
      <p class="dim small">It shows here while you work on it. On the site it opens from any link set to it.</p>
      ${row("Name", `<label class="nf"><input data-pu-name value="${esc(c.name)}"></label>`)}
      ${row("Size", segs("pu-size", c.size, [["sm", "S"], ["md", "M"], ["lg", "L"], ["full", "Full", "Covers the whole screen"]]))}
      ${row("Backdrop", segs("pu-shade", c.shade, [["dark", "Dark"], ["light", "Light"], ["blur", "Blur"]]))}
      ${row("Opens by itself", `<label class="nf"><input data-pu-auto inputmode="decimal" value="${c.auto || ""}" placeholder="Off" data-step="1" data-min="0"><i>sec</i></label>`)}
      ${c.auto ? row("Once", segs("pu-once", c.once ? "1" : "0", [["1", "Once per visitor"], ["0", "Every visit"]])) : ""}
      ${row("Opened by", ops.length ? `<span class="small">${ops.length} ${ops.length === 1 ? "button or link" : "buttons or links"}</span> <button type="button" class="btn sm" data-pu-go>Show</button>` : `<span class="dim small">Nothing yet: pick a button, then set its Link to this popup</span>`)}
      ${row("", `<button type="button" class="btn sm" data-pu-close>Close it here</button>`)}
    </section>`;
  };
  PU.wire = (box, el) => {
    const p = pBox(el); if (!p || !box.querySelector(".pu")) return;
    const set = (patch) => { if (E().markStep) E().markStep(); PP().apply(p, Object.assign(PP().read(p), patch)); E().save(); setTimeout(() => I().show(el), 30); };
    const n = box.querySelector("[data-pu-name]"); n.onchange = () => set({ name: n.value });
    box.querySelectorAll("[data-pu-size]").forEach((x) => x.onclick = () => set({ size: x.dataset.puSize }));
    box.querySelectorAll("[data-pu-shade]").forEach((x) => x.onclick = () => set({ shade: x.dataset.puShade }));
    box.querySelectorAll("[data-pu-once]").forEach((x) => x.onclick = () => set({ once: x.dataset.puOnce === "1" }));
    const au = box.querySelector("[data-pu-auto]"); au.onchange = () => set({ auto: parseFloat(au.value) || 0 });
    const go = box.querySelector("[data-pu-go]"); if (go) go.onclick = () => { const a = openers(p)[0]; if (a) { PU.showOnly(null); E().select(a); (E().reveal ? E().reveal(a, "center", true) : a.scrollIntoView({ block: "center", behavior: "smooth" })); } };
    box.querySelector("[data-pu-close]").onclick = () => { PU.showOnly(null); E().select(null); };
  };
  // the link picker's "Popups" group (inspector.js): every popup on this page
  PU.list = (d) => [...(d || E().getDoc()).querySelectorAll("[data-gs-pop][id]")].map((x) => ({ id: x.id, name: (x.getAttribute("aria-label") || "Popup").trim() }));
})();
