// Bilvo visual builder: the finished site in a canvas. Edit mode loads the page with its scripts off, so what
// you see is the page's own HTML; changes are written straight back to that file (history kept for Undo).
// Text: click and type. Images: click → Replace. Sections: hover → move, duplicate, remove, ask AI.
// CMS items: click → edit in Content. Style: colour + font tokens. Publish: Netlify / Vercel / GitHub.
(function () {
  const $ = (id) => document.getElementById(id);
  const esc = (s) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
  const href = (u) => /^https?:\/\//i.test(String(u || "")) ? esc(u) : "#";      // server links: web addresses only
  const NET = "Couldn't reach the server. Try again.";
  const wsApi = (name, opts) => (window.GS && GS.otherTab && opts && opts.method === "POST") ? Promise.resolve(new Response(JSON.stringify({ error: "other_tab" }), { status: 409 })) : fetch(`${P}/w/${GS.ws.id}/api/${name}`, { credentials: "same-origin", ...(opts || {}), headers: { "X-GSW": "1", ...(window.siteHdr ? siteHdr() : {}), ...((opts || {}).headers || {}) } });
  const jpost = (b) => ({ method: "POST", body: JSON.stringify(b), headers: { "Content-Type": "application/json" } });
  const TEXT = "h1,h2,h3,h4,h5,h6,p,li,a,button,span,blockquote,figcaption,label,small,strong,em,b,i,td,th,dt,dd,cite,q,summary";   // summary: a FAQ question (2026-11-08)
  const VIEW = {
    key: () => "gsw_view_" + ((window.GS && GS.ws && GS.ws.id) || "") + (GS.site ? "_" + GS.site : ""),
    get() { try { return JSON.parse(localStorage.getItem(this.key()) || "{}"); } catch (e) { return {}; } },
    set(patch) { try { localStorage.setItem(this.key(), JSON.stringify(Object.assign(this.get(), patch))); } catch (e) {} },
  };
  window.BuilderView = VIEW;
  const E = window.Editor = { page: "index.html", mode: "edit", dev: "desktop", dirty: false, files: null, live: false };
  let doc = null, active = null, hoverSec = null, saveT = null, lastDigest = null, lastRev = null;
  // the page the document on the canvas was loaded from. E.page changes the moment another page is picked, but the page
  // on screen (doc) stays until the new one has loaded: a save in that gap sent the old page's content under the new
  // page's name (2026-11-23, a customer site: another page's content saved over the home page). Saves, Undo snapshots and
  // outside changes go by docPage, never by E.page.
  let docPage = null;
  let saving = null;                               // the last page save of the chain (null: none on the way; E.flush)
  const pgSaving = new Map();                      // site|page → its save on the way (a page never opens before it)
  const pk = (pg, site) => (site === undefined ? GS.site || "" : site || "") + "|" + pg;

  // ---------- open / load ----------
  E.open = async () => {
    if (window.I18N && I18N.opened) I18N.opened();          // another site: back to its main language (i18n.js)
    if (window.FormUI) FormUI.reset();               // where form messages go is per site
    E.stopped = !!(window.buildStopped && buildStopped());   // stopped part way: editable like a finished site (2026-10-27)
    E.live = !(GS.st || {}).handed_over && !E.stopped;       // still building: watch it live under the dark progress cover
    document.body.classList.toggle("live-build", E.live);
    const sb = $("sampleBar"); if (sb) sb.remove();    // the last site's sample-items bar never stays over a new build (2026-10-27)
    if (E.live) {
      E.page = "index.html"; $("pgSel").innerHTML = `<option>home</option>`; chrome(); renderLive();
      if (!(GS.st || {}).has_index) { lastRev = null; $("site").removeAttribute("src"); $("frameWrap").classList.remove("site-loading"); $("frameWrap").classList.add("waiting"); placeholder(true); return; }   // nothing written yet: the cover on a calm placeholder page
      lastRev = (GS.st || {}).live_rev; return loadLive();
    }
    if ($("phPage")) { $("frameWrap").classList.remove("waiting"); placeholder(false); }   // a finished site: never the build's placeholder
    // back where you were (Edit/Preview, device, page); Preview the first time and right after a build finishes
    const v = VIEW.get();
    E.mode = "edit"; E.justFinished = false;       // always the editor (2026-10-24); Preview is its own full screen
    document.querySelectorAll("[data-mode]").forEach((x) => x.classList.remove("on"));
    if (v.page) E.page = v.page;
    if (v.dev && v.dev !== E.dev) { const b = document.querySelector(`[data-dev="${v.dev}"]`); if (b) b.click(); }
    if (v.w) E.applyW(v.w);
    try { await loadFiles(); } catch (e) { $("frameWrap").classList.remove("site-loading"); throw e; }
    E.load();
  };
  // another site was opened: nothing of the last one carries over
  E.forget = () => {
    const sb = $("sampleBar"); if (sb) sb.remove();
    E.page = "index.html"; E.files = null; E.dirty = false; E.live = false; lastDigest = null; lastRev = null; E._lastPage = null;
    // the last site's page never stays on screen while the next one loads (2026-10-25: "it shows the old project
    // for a few seconds"): the frame is emptied and a quiet loading look shows until the new site's page is in
    if (E.dropPreload) E.dropPreload(); if (E.geoForget) E.geoForget();
    E._loadSeq = (E._loadSeq || 0) + 1; document.querySelectorAll("#frameWrap iframe.site-next").forEach((f) => f.remove());
    const fr = $("site"); if (fr) { fr.onload = null; try { fr.src = "about:blank"; } catch (e) {} }   // its old onload would remove it
    doc = null; docPage = null;                                     // nothing of the last site's page can be saved into this one
    $("frameWrap").classList.add("site-loading");
    clearTimeout(E._slT); E._slT = setTimeout(() => $("frameWrap").classList.remove("site-loading"), 20000);   // never a spinner forever
    if (window.resetHomeAlert) resetHomeAlert();
    E.home();                                   // and it opens on Home: no panel, window or menu of the last site left open
    // the building screen's placeholder page and its "waiting" look never carry over to the next site (the owner
    // 2026-10-23: the build's wireframe stayed on top of a finished site opened during the build)
    const ph = $("phPage"); if (ph) ph.remove(); clearInterval(actT); actT = null;
    $("frameWrap").classList.remove("waiting"); document.body.classList.remove("live-build");
    $("liveCover").hidden = true; $("busyCover").hidden = true; $("edbar").hidden = true; $("sechip").hidden = true;
    // the last site's AI reload never carries over (2026-11-22: its "Loading the new version · 100%" cover showed on the next
    // site): any reload still waiting ends here, its timers and swap do nothing (new token)
    E.reloading = false; E._rlTok = (E._rlTok || 0) + 1; E._afterSwap = null; E.endReload = null; E.aiTarget = null; E.aiZone = null;
    E.finishTail = false; E.justFinished = false; E.wasBusy = false; E._afterAttach = null;
    if (window.Inspector) Inspector.reload();
  };
  // before the first page exists: the page assembles itself like a puzzle (pieces fly in and snap into place, one
  // pops out and back now and then), and a fast activity stream shows the work — the AI's real steps as they arrive,
  // with what that stage of a Bilvo build is doing in between
  const ACT = {
    plan: ["Reading your brief", "Matching sections to your business", "Choosing the hero layout", "Planning the page rhythm", "Picking fonts for your niche",
      "Setting your color palette", "Writing the headline", "Drafting section copy", "Ordering the sections", "Planning photo spots"],
    photos: ["Searching for photos", "Comparing photo candidates", "Checking photo sharpness", "Checking light and color", "Cropping for the hero",
      "Matching photos to sections", "Writing photo descriptions"],
    build: ["Writing the hero section", "Laying out the grid", "Styling buttons", "Setting spacing between sections", "Building the phone layout",
      "Adding hover effects", "Linking the menu", "Writing alt text", "Adding page titles for search"],
    checks: ["Checking text contrast", "Measuring line lengths", "Testing the phone layout", "Checking heading order", "Checking spacing rhythm",
      "Testing the menu on scroll", "Checking every link", "Reviewing new sections", "Comparing against the plan"],
  };
  const phaseNow = () => { const d = new Set((GS.st || {}).done || []);
    return d.has("checks") || d.has("reviews") ? "checks" : d.has("photos") ? "build" : d.has("picked") || d.has("plan") ? "photos" : "plan"; };
  let actT = null;
  function actLine(text, real) {
    const box = $("phAct"); if (!box) return;
    const li = document.createElement("li"); li.className = real ? "real" : ""; li.textContent = text;
    box.appendChild(li); while (box.children.length > 4) box.firstElementChild.remove();
  }
  E.activity = (text) => { if ($("phPage") && $("phAct") && text && text !== "Working") actLine(text, true); };
  function placeholder(on) {
    const old = $("phPage");
    if (!on) { if (old) old.remove(); clearInterval(actT); actT = null; renderLive(); return; }
    if (old) return;
    const d = document.createElement("div"); d.id = "phPage"; d.className = "ph-page"; d.setAttribute("aria-hidden", "true");
    // a line drawing of a page sketching itself (2026-11-10: "take the user to the builder instantly and show a nice
    // animated line illustration"): nav, hero copy and the hero photo draw in, hold, fade, redraw,
    // while a small brand-blue pen travels the hero. Pure SVG strokes (pathLength=1), so it scales to any frame size.
    let k = 0; const L = (d, cls = "") => `<path class="ln ${cls}" pathLength="1" style="--d:${k++}" d="${d}"/>`;
    const R = (x, y, w, h, r, cls = "") => L(`M${x + r} ${y}H${x + w - r}Q${x + w} ${y} ${x + w} ${y + r}V${y + h - r}Q${x + w} ${y + h} ${x + w - r} ${y + h}H${x + r}Q${x} ${y + h} ${x} ${y + h - r}V${y + r}Q${x} ${y} ${x + r} ${y}Z`, cls);
    d.innerHTML = `<svg class="ph-lines" viewBox="0 0 1200 500" preserveAspectRatio="xMidYMin meet">
      ${L("M60 52a14 14 0 1 0 28 0a14 14 0 1 0 -28 0", "acc")}${L("M100 52H190", "thick")}
      ${L("M640 52H700")}${L("M730 52H790")}${L("M820 52H880")}${L("M910 52H970")}${R(1010, 32, 130, 40, 20, "acc")}
      ${L("M60 150H210", "acc")}${L("M60 205H560", "xl")}${L("M60 262H470", "xl")}
      ${L("M60 318H540")}${L("M60 346H520")}${L("M60 374H400")}
      ${R(60, 412, 170, 54, 27, "acc")}${R(250, 412, 150, 54, 27)}
      ${R(640, 130, 500, 350, 22)}${L("M640 420L770 300L860 380L960 270L1140 430", "soft")}${L("M1040 210a28 28 0 1 0 56 0a28 28 0 1 0 -56 0", "acc")}
      <circle class="ph-pen" r="6"/></svg><i class="ph-sheen"></i>`;
    $("site").after(d); renderLive();
    // a piece pops out and snaps back in now and then: the page is still being worked on
    const pieces = [...d.querySelectorAll(".wf")];            // (the line drawing has none: its loop is pure CSS)
    let n = 0;
    actT = setInterval(() => {
      const pool = ACT[phaseNow()], last = ($("phAct") || {}).lastElementChild;
      let pick; do { pick = pool[Math.floor(Math.random() * pool.length)]; } while (last && pick === last.textContent && pool.length > 1);
      actLine(pick, false);
      if (++n % 6 === 0 && pieces.length) { const p = pieces[Math.floor(Math.random() * pieces.length)]; p.classList.remove("redo"); void p.offsetWidth; p.classList.add("redo"); }
    }, 420);
    (GS.step ? [GS.step] : []).forEach((t) => actLine(t, true));
  }
  // live build: the page as the AI writes it, reloaded whenever a page or stylesheet changes
  function loadLive() {
    const { y = 0, h = 0 } = E.fpos || {};
    E.follow = { y, h };          // applied when the new page reports its height (plink.js): follow the newest section, else keep the place
    swapIn(`${GS.ws.pbase || GS.ws.base}/p/live/index.html?v=${Date.now()}`, SEALED, null, false);
  }
  // The site preview runs sealed (no same-origin: its scripts can't reach bilvo.io, security review 2026-10-22).
  // Edit mode stays readable but script-free (the gateway also sends script-src 'none' for it).
  const SEALED = "allow-scripts allow-forms allow-popups allow-popups-to-escape-sandbox allow-modals";
  // Safari (and every iPhone/iPad browser) never runs the builder's own click/type handlers inside a frame sandboxed without
  // allow-scripts (2026-10-27, cross-browser check: clicks did nothing there). The edit view's scripts stay off through
  // the gateway's script-src 'none' header, which also blocks inline handlers and javascript: links; the sandbox still stops
  // forms, popups and top-page navigation.
  const EDIT_SB = "allow-same-origin allow-scripts";
  const toFrame = (f, m) => { try { f.contentWindow.postMessage(Object.assign({ gsw: "builder" }, m), "*"); } catch (e) {} };
  window.addEventListener("message", (e) => {
    const pvf = document.querySelector("#pvFull iframe");
    if (pvf && e.source === pvf.contentWindow && e.data && e.data.gsw === "site") {
      if (e.data.kind === "link" && E._pvLink) E._pvLink(String(e.data.href || ""));
      if (e.data.kind === "key" && e.data.key === "Escape" && E.closePreview) E.closePreview();
      if (e.data.kind === "shown" && E._pvShown) E._pvShown();      // the top of the page is ready: shown now (gsfprint)
      return;
    }
    const d = e.data, cur = $("site"), next = document.querySelector("iframe.site-next:not(.site-pre)");
    if (!d || d.gsw !== "site" || !(cur && e.source === cur.contentWindow || next && e.source === next.contentWindow)) return;
    const f = cur && e.source === cur.contentWindow ? cur : next;
    if (d.kind === "scroll" || d.kind === "ready") {
      if (f === $("site")) E.fpos = { y: +d.y || 0, h: +d.h || 0 };
      if (d.kind === "ready" && E.follow && E.live) {
        const { y, h } = E.follow, nh = +d.h || 0, grow = h && nh > h + 40; E.follow = null;
        toFrame(f, { kind: "scroll", y: grow ? Math.max(0, nh - (+d.ih || 0)) : y, smooth: grow });
      }
      if (d.kind === "ready" && E.live) toFrame(f, { kind: "auto", on: true, delay: 2500 });   // the building preview drifts slowly
      if (d.kind === "ready" && f._hash) { toFrame(f, { kind: "hash", id: f._hash }); f._hash = null; }
    }
    if (d.kind === "shown" && f._swap) f._swap();          // a sealed preview's first screen is ready (gsfprint): swap in now
    if (d.kind === "link" && !E.live) previewLink(String(d.href || ""));
  });
  const STEP_ORDER = ["brief", "plan", "picked", "photos", "checks", "reviews", "director", "ready"];
  // short, playful progress lines from what the build is really doing (2026-10-22); a new one every 7 seconds
  const QUIP = {
    build: ["Building your {s} right now", "Your {s} is going up, brick by brick", "{S} is taking shape. {N} is next in line", "Fussing over every pixel of your {s}", "{S} first. {N} is warming up"],
    buildLast: ["Building your {s} right now", "Last one on the home page: your {s}", "Putting the final touches on your {s}"],
    page: ["Writing your {p} page", "Your {p} page is on the workbench", "{P} page: words in, pixels next"],
    fight: ["Your {f} section is fighting back. We're winning", "A picky reviewer sent your {f} back. Fixing it", "Arm-wrestling your {f} into shape", "Your {f} needs a second coat. On it"],
    review: ["Picky reviewers are checking every section", "{k} of {t} sections passed the picky reviewers", "Squinting at the spacing so you never have to", "Checking every photo, word and button"],
    director: ["The design director is having a final look", "Final inspection. Straightening the ties", "One last walk through every page"],
  };
  const capQ = (x) => String(x || "").replace(/^./, (c) => c.toUpperCase());
  const NICE = { faq: "FAQ", faqs: "FAQ", cta: "call to action", seo: "SEO", ai: "AI" };
  // section names come from the build plan ("fitting-hero [new]"): drop the plan's tags and its prefixes, keep the plain part
  const SEC_WORDS = /^(hero|services|service|pricing|prices|packages|faq|faqs|team|contact|footer|cta|steps|process|reviews|testimonials|about|gallery|features|story|results|proof|stats|booking|menu|offer|benefits|how|intro)$/i;
  const nice = (x) => {
    let w = String(x || "").replace(/\[[^\]]*\]/g, "").replace(/[-_]+/g, " ").replace(/\s+/g, " ").trim().split(" ").filter(Boolean);
    const k = w.findIndex((y) => SEC_WORDS.test(y)); if (w.length > 1 && k >= 0) w = [w[k]];
    return w.map((y) => NICE[y.toLowerCase()] || y.toLowerCase()).join(" ");
  };
  function quip(story) {
    if (!story) return "";
    story = Object.assign({}, story, { section: nice(story.section), next: nice(story.next), page: nice(String(story.page || "").toLowerCase()), fighting: (story.fighting || []).map(nice) });
    const t = Math.floor(Date.now() / 7000), pickOf = (k) => QUIP[k][t % QUIP[k].length];
    let k = story.phase === "build" ? (story.next ? "build" : "buildLast") : story.phase === "page" ? "page"
      : story.phase === "director" ? "director" : (story.fighting || []).length ? "fight" : "review";
    let line = pickOf(k);
    if (k === "review" && !story.passed && /\{k\}/.test(line)) line = QUIP.review[0];
    const f = (story.fighting || [])[t % Math.max(1, (story.fighting || []).length)];
    return line.replace(/\{S\}/g, capQ(story.section)).replace(/\{s\}/g, story.section || "").replace(/\{N\}/g, capQ(story.next)).replace(/\{p\}/g, story.page || "")
      .replace(/\{P\}/g, capQ(story.page)).replace(/\{f\}/g, f || "").replace(/\{k\}/g, story.passed || 0).replace(/\{t\}/g, story.total || "all");
  }
  // the site frame's scrollbar follows the builder's theme (2026-10-26: a white bar next to the dark builder)
  function themeScroll(doc) {
    if (!doc || !doc.head) return;
    const dark = document.documentElement.dataset.theme !== "light";
    const track = dark ? "#0b0b0d" : "#f5f6f4", thumb = dark ? "rgba(255,255,255,.22)" : "rgba(0,0,0,.18)", hov = dark ? "rgba(255,255,255,.36)" : "rgba(0,0,0,.3)";
    let st = doc.getElementById("gs-ed-scroll"); if (!st) { st = doc.createElement("style"); st.id = "gs-ed-scroll"; doc.head.appendChild(st); }
    st.textContent = `html{scrollbar-width:thin;scrollbar-color:${thumb} ${track}}::-webkit-scrollbar{width:10px;height:10px}::-webkit-scrollbar-track{background:${track}}
      ::-webkit-scrollbar-thumb{background:${thumb};border-radius:99px;border:3px solid ${track};background-clip:padding-box}::-webkit-scrollbar-thumb:hover{background:${hov};border:3px solid ${track};background-clip:padding-box}::-webkit-scrollbar-corner{background:${track}}`;
  }
  E.themeScroll = themeScroll;
  // canvas zoom (2026-10-26): ⌘/Ctrl + / − / 0, ⌘+wheel or pinch over the page, and the − 100% + control in the top bar.
  // The frame element itself is zoomed (CSS zoom on #frameWrap), never the page: its viewport width and responsive layout stay
  // exactly as the device buttons set them. Overlays in the stage map page px → stage px through zf().
  const ZOOMS = [.5, .67, .75, .9, 1, 1.1, 1.25, 1.5, 2];
  E.zoom = (() => { try { const v = parseFloat(localStorage.getItem("gsw_zoom")); return v >= .5 && v <= 2 ? v : 1; } catch (e) { return 1; } })();
  // Fit (2026-11-01, small screens like a 13" MacBook): until you zoom yourself, a desktop page is scaled down just
  // enough to show its real desktop layout (at least 1280px wide), never the tablet one; on a big screen it stays 100%
  E.zoomAuto = (() => { try { const v = localStorage.getItem("gsw_zoom"); return !v || v === "auto"; } catch (e) { return true; } })();
  const FIT_W = 1280;
  function applyZoom(d) {
    d = d || (typeof E.getDoc === "function" ? E.getDoc() : null); const p = $("zoomPct");
    if (p) { const fit = E.zoomAuto && E.zoom < 1; p.textContent = fit ? "Fit" : Math.round(E.zoom * 100) + "%"; p.classList.toggle("fit", fit);
      p.title = fit ? `Fitted to your screen (${Math.round(E.zoom * 100)}%) so you see the desktop layout. Click for 100%.` : E.zoomAuto ? "100% (⌘ 0)" : "Back to Fit: the page sized to your screen"; }   // runs once before getDoc exists
    if (!d || !d.head) return;
    const old = d.getElementById("gs-ed-zoom"); if (old) old.remove();       // zoom lives on the frame, never inside the page
  }
  const zf = () => E.zoom || 1;                                                   // page px → stage px
  // the frame box itself: its device width × zoom (CSS --z for the device classes, inline for a dragged custom width)
  function zoomFrame() {
    const fw = $("frameWrap"), st = $("stage"); if (!fw) return;
    // never while the stage is hidden (dashboard): Chrome keeps a stale layout for a zoom set on a 0-sized box and the frame
    // then stays at the stage width with a shrunken page viewport; the stage observer below applies it once it shows
    if (st && !st.clientWidth) return;
    const desk = !fw.classList.contains("sized") && !fw.classList.contains("tablet") && !fw.classList.contains("phone");
    if (E.zoomAuto && st) {                                                       // Fit: the scale that shows the desktop layout
      const want = desk ? Math.max(.5, Math.min(1, Math.floor((st.clientWidth - 52) / FIT_W * 20) / 20)) : 1;
      if (want !== E.zoom) { E.zoom = want; applyZoom(); ["sechip", "addsec", "padov"].forEach((id) => { const el = $(id); if (el) el.hidden = true; }); setTimeout(() => { try { placeBar(); } catch (e) {} }, 0); }
    }
    const z = E.zoom; fw.style.zoom = z === 1 ? "" : String(z);
    // the window bar above the page keeps its real size at every zoom (Undo and the save status live there since 2026-11-16:
    // at Fit they shrank to half and were hard to hit), like Figma's own bars
    { const ch = fw.querySelector(".chrome"); if (ch) ch.style.zoom = z === 1 ? "" : String(1 / z); }
    fw.style.setProperty("--fz", String(z));                                     // the notice bar keeps below that real-size window bar (app.css .samplebar)
    fw.classList.toggle("zoomed", z !== 1);                                      // zoomed: the frame may be wider than the stage (it scrolls)
    // desktop has no fixed width (100% of the stage); under CSS zoom a percentage keeps its screen size and would shrink the page's
    // viewport instead, so while zoomed the desktop frame is pinned to the width it has at 100% and scales from there
    // zoomed out, the page gets the room: its width grows so it still fills the stage (zooming out shows the wider layout,
    // as the "zoom out" hints promise); zoomed in, it keeps its 100% width and the stage scrolls
    if (desk) fw.style.width = z === 1 || !st ? "" : (z < 1 ? Math.round((st.clientWidth - 52) / z) : Math.min(1480, st.clientWidth - 52)) + "px";
  }
  function setZoom(z) {
    if (z === "auto") { E.zoomAuto = true; try { localStorage.setItem("gsw_zoom", "auto"); } catch (e) {} applyZoom(); zoomFrame(); return; }
    z = Math.min(2, Math.max(.5, Math.round(z * 100) / 100)); const was = E.zoomAuto; E.zoomAuto = false; if (z === E.zoom) { try { localStorage.setItem("gsw_zoom", String(z)); } catch (e) {} if (was) { applyZoom(); zoomFrame(); } return; }
    E.zoom = z; try { localStorage.setItem("gsw_zoom", String(z)); } catch (e) {}
    applyZoom(); zoomFrame(); try { placeBar(); } catch (e) {}
    ["sechip", "addsec", "padov"].forEach((id) => { const el = $(id); if (el) el.hidden = true; });   // placed for the old scale; the next hover redraws them
    geoChanged();
  }
  const zoomStep = (dir) => setZoom(dir > 0 ? (ZOOMS.find((v) => v > E.zoom + 1e-6) || 2) : ([...ZOOMS].reverse().find((v) => v < E.zoom - 1e-6) || .5));
  const zoomWheel = (e) => { if (!(e.ctrlKey || e.metaKey) || !document.body.classList.contains("mode-builder")) return; e.preventDefault(); setZoom(E.zoom * (e.deltaY < 0 ? 1.08 : 1 / 1.08)); };
  const zoomKeys = (e) => {
    if (!(e.metaKey || e.ctrlKey) || e.altKey || !document.body.classList.contains("mode-builder")) return;
    const t = e.target; if (t && (/^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName) || t.isContentEditable)) return;
    if (e.key === "=" || e.key === "+") { e.preventDefault(); zoomStep(1); } else if (e.key === "-" || e.key === "_") { e.preventDefault(); zoomStep(-1); } else if (e.key === "0") { e.preventDefault(); setZoom(1); }
  };
  addEventListener("keydown", zoomKeys, true);
  const stageEl = $("stage"); if (stageEl) stageEl.addEventListener("wheel", zoomWheel, { passive: false });
  if ($("zoomC")) $("zoomC").onclick = (e) => { const b = e.target.closest("[data-z]"); if (!b) return; b.dataset.z === "+" ? zoomStep(1) : b.dataset.z === "-" ? zoomStep(-1) : setZoom(E.zoomAuto && E.zoom < 1 ? 1 : E.zoomAuto ? 1 : "auto"); };   // the % button: Fit ↔ 100%
  E.setZoom = setZoom; applyZoom(); zoomFrame();
  // small screens (2026-11-01, 13" MacBook): the left panel floats over the page (CSS body.solo) instead of pushing
  // it, so the page never moves when panels come and go ("total canvas jumps"); picking something on the page tucks the
  // floating panel away, a rail tool brings it back. The fold made here is never saved as the customer's own choice.
  const SOLO_W = 1520; let soloFolded = false;
  const soloOn = () => innerWidth < SOLO_W && document.body.classList.contains("mode-builder") && !E.live;
  const folded = () => document.body.classList.contains("chat-folded");
  const fold = (v) => { document.body.classList.toggle("chat-folded", v); if ($("chatOpen")) $("chatOpen").hidden = !v; };
  function soloSync() {
    document.body.classList.toggle("solo", soloOn());
    document.querySelectorAll("#rail .tool").forEach((t) => {        // slim rail: our own name chip on hover, not the slow browser one too
      if (soloOn() && t.title) { t.dataset.tt = t.title; t.removeAttribute("title"); } else if (!soloOn() && t.dataset.tt) { t.title = t.dataset.tt; delete t.dataset.tt; } });
    if (!soloOn() && soloFolded && folded()) { fold(false); soloFolded = false; }
  }
  addEventListener("resize", soloSync); setTimeout(soloSync, 0);
  // UX review 2026-11-16 (the owner "Fix 3"): the left panel sits beside the page (app.css), so a pick no longer tucks it away
  E.soloPick = () => { soloSync(); };
  // a left tool opened by hand: the panel is the customer's own again
  document.addEventListener("click", (e) => { if (soloOn() && e.target.closest && e.target.closest("#chatOpen, #rail .tool, [data-ptab]")) soloFolded = false; }, true);
  // opening a panel by hand ends "closed by hand"
  document.addEventListener("click", (e) => { if (e.target.closest && e.target.closest("#chatOpen, #rail .tool, [data-ptab]") && window.BuilderView) BuilderView.set({ folded: false }); }, true);
  if (window.ResizeObserver && $("stage")) {                                   // pinned desktop width follows the stage; zoom applied when it shows
    let stageW = $("stage").clientWidth;
    new ResizeObserver(() => {
      const w = $("stage").clientWidth, shown = !stageW && w; stageW = w;
      if (!w || (E.zoom === 1 && !E.zoomAuto)) return;                  // Fit follows the stage at any zoom
      zoomFrame();
      if (shown) { const fw = $("frameWrap"); fw.style.display = "none"; void fw.offsetWidth; fw.style.display = ""; }   // fresh layout for the zoomed box
    }).observe($("stage"));
  }
  addEventListener("gstheme", () => { try { themeScroll(E.getDoc()); } catch (e) {} document.querySelectorAll(".pvf-frame iframe").forEach((f) => { try { themeScroll(f.contentDocument); } catch (e) {} }); });
  function renderLive() {
    const st = GS.st || {}, c = $("liveCover");
    if (!E.live || st.paused || (st.limited && !st.busy) || GS.askWait) { c.hidden = true; return; }   // stopped or waiting for the AI plan: the site as it is, no running "building" card
    const done = new Set(st.done || []);
    const pct0 = Math.max(st.progress || 0, Math.round(100 * STEP_ORDER.filter((k) => done.has(k)).length / STEP_ORDER.length), 5);
    const B = GS.build && Date.now() - GS.build.at < 10000 ? GS.build : null;     // the same numbers as the chat bar (app.js)
    // no AI build running (an import copying its pages, its pages being made editable): the real numbers and its own words,
    // the same card as the change cover (app.js noAiCard), never a fixed 5% with AI build steps (2026-11-22)
    const nh = !B && window.noAiCard && noAiCard();
    if (nh) { c.hidden = false; if (c._work !== nh.html) { c.innerHTML = `<div class="live-card live-work">${nh.html}</div>`; c._work = nh.html; } return; }
    if (c._work) { c.innerHTML = ""; c._work = null; }                            // back to the build card
    const pct = B ? B.pct : window.creepPct ? creepPct(st, pct0) : pct0;      // keeps moving through review rounds (app.js)
    const lbl = (document.querySelector(".m.steps:last-of-type .lbl") || {}).textContent || "";
    const step = GS.step || (/steps done$|^Done$/.test(lbl) ? "" : lbl) || "Building your site…";
    const mins = (st.since || st.started) ? Math.max(0, Math.round((st.now - (st.since || st.started)) / 60)) : null;
    c.hidden = false;
    // built once, then only its parts change, so the activity stream inside keeps running
    if (!c.querySelector(".live-card")) c.innerHTML = `<div class="live-card"><p class="eyebrow">Live preview · not ready yet</p><h3 id="lcTitle"></h3>
      <div class="bar-prog"><i id="lcBar"></i></div><div class="live-meta"><span><span class="spin"></span> <span id="lcStep"></span></span><span id="lcTime"></span></div>
      <div class="lc-pages" id="lcPages" hidden></div>
      <div class="lc-act" id="lcAct" hidden><ul id="phAct"></ul></div>
      <p class="dim small">Bilvo checks and polishes everything before it's ready. Editing opens then. You can close this tab: the build keeps going.</p></div>`;
    $("lcTitle").textContent = st.has_index ? "Your site is coming together" : "Your first sections are on the way";
    const q = quip(st.story), ls = $("lcStep"), txt = q || step.replace(/…$/, "");
    if (ls.textContent !== txt) { ls.textContent = txt; ls.classList.remove("in"); void ls.offsetWidth; ls.classList.add("in"); }
    $("lcBar").style.width = pct + "%";
    // time in plain words (2026-10-22: "20 min of ~54" read as a puzzle): how long so far, and roughly how long is left
    const est = parseInt(st.estimate, 10) + (st.since && st.started && st.started > st.since ? Math.round((st.started - st.since) / 60) : 0), left = est && mins != null ? est - mins : null;
    $("lcTime").textContent = B ? `${B.pct}%` + (B.time ? " · " + B.time : "") : `${pct}%` + (mins == null ? "" : mins < 1 ? " · just started" : ` · ${mins} min in`)
      + (left == null ? "" : left > 1 ? ` · about ${left} min left` : " · almost there");
    $("lcAct").hidden = !$("phPage");
    // which pages this build makes, and where it is (2026-10-22)
    const pp = st.plan_pages || [], lp = $("lcPages"), ICON = { done: "✓", writing: "", todo: "", later: "" };   // "later" = after the home page (home first)
    const ph = pp.length ? `<p>Pages</p><div>${pp.map((x) => `<span class="lcp ${x.state}">${x.state === "writing" ? '<i class="spin"></i>' : `<b>${ICON[x.state] || ""}</b>`}${esc(x.name)}</span>`).join("")}</div>` : "";
    if (lp._h !== ph) { lp.innerHTML = ph; lp._h = ph; } lp.hidden = !pp.length;
  }
  E.renderLive = renderLive;                       // the regression test draws the cover from a status it sets
  E.reloadFiles = () => loadFiles().catch(() => {});        // another tab added / renamed a page (multi-tab editing)
  async function loadFiles() {
    const r = await wsApi("files"); E.files = await r.json().catch(() => ({ pages: [] }));
    const sel = $("pgSel"), pages = E.files.pages || [];
    if (!pages.includes(E.page)) E.page = pages[0] || "index.html";
    try { $("barMid")._h = ""; if (window.GS && GS.me && typeof bar === "function") bar(GS.me); } catch (e) {}     // the top bar's page menu, at once
    sel.innerHTML = pages.map((p) => `<option value="${esc(p)}"${p === E.page ? " selected" : ""}>${esc(p === "index.html" ? "home" : p.replace(/\.html$/, ""))}</option>`).join("");
  }
  // ---------- the page picker in the frame's address bar (2026-11-11: "Why double arrow? … make this dropdown design
  // custom, add a multi-level dropdown for CMS page and also add a search button for easier finding"): our own list instead of
  // the browser's, pages in folders and a CMS collection's item pages each one level down, a search box on top. The hidden
  // <select> stays the one place the page is chosen (everything else reads and sets it), so this only shows and sets it.
  const pickName = (p) => p === "index.html" ? "Home" : p.replace(/\.html$/, "").split("/").pop().replace(/[-_]+/g, " ").replace(/^./, (c) => c.toUpperCase());
  function pickSync() { const sel = $("pgSel"), t = $("pgPickT"); if (!sel || !t) return; t.textContent = sel.value ? (sel.value === "index.html" ? "Home" : pickName(sel.value)) : "Home"; t.parentElement.title = sel.value ? "/" + sel.value.replace(/\.html$/, "").replace(/^index$/, "") : ""; }
  (() => { const sel = $("pgSel"); if (!sel || sel._pick) return; sel._pick = true;
    const d = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, "value");
    Object.defineProperty(sel, "value", { configurable: true, get() { return d.get.call(this); }, set(v) { d.set.call(this, v); pickSync(); } });
    sel.addEventListener("change", pickSync); new MutationObserver(pickSync).observe(sel, { childList: true, subtree: true, attributes: true });
    const b = $("pgPick"); if (b) b.onclick = (e) => { e.stopPropagation(); pagePick(b); }; })();
  function pageTree(only) {
    const pages = only || (E.files && E.files.pages) || [], items = (E.files && E.files.items) || {}, root = { kids: new Map(), pages: [] };
    for (const p of pages) {
      if (items[p]) { const [c, label] = items[p], k = "cms:" + c; if (!root.kids.has(k)) root.kids.set(k, { name: label || c, cms: true, kids: new Map(), pages: [] }); root.kids.get(k).pages.push(p); continue; }
      const parts = p.split("/"); let n = root;
      parts.slice(0, -1).forEach((f) => { if (!n.kids.has(f)) n.kids.set(f, { name: f.replace(/[-_]+/g, " ").replace(/^./, (c) => c.toUpperCase()), kids: new Map(), pages: [] }); n = n.kids.get(f); });
      n.pages.push(p);
    }
    return root;
  }
  // opts (the Menu panel's "where it goes"): { pages, cur, onPick(page), extra: [[key, title, sub, icon]] } — the same list,
  // search and keys, picking for the caller instead of opening the page
  function pagePick(btn, opts) {
    const old = $("pgPop"); if (old) { const was = old._btn; old._close ? old._close() : old.remove(); if (was === btn) return; }
    // while the AI builds the site the frame shows its progress: pages open once it is done (a page picked then loaded nothing)
    if (!opts && E.live) return toast("You can open the other pages when the AI has finished building.");
    const pop = document.createElement("div"); pop.id = "pgPop"; pop.className = "pgpop"; pop.setAttribute("role", "dialog"); pop.setAttribute("aria-label", "Pages"); pop._btn = btn;
    const PAGES = (opts && opts.pages) || (E.files && E.files.pages) || [];
    const tree = pageTree(opts && opts.pages), open = new Set(), cur = opts ? opts.cur : E.page, N = PAGES.length;
    const EXTRA = (opts && opts.extra) || [];
    const count = (n) => n.pages.length + [...n.kids.values()].reduce((t, k) => t + count(k), 0);
    const has = (n, p) => n.pages.includes(p) || [...n.kids.values()].some((k) => has(k, p));
    const walkOpen = (n, path) => n.kids.forEach((k, key) => { const id = path + "/" + key; if (has(k, cur)) { open.add(id); walkOpen(k, id); } });
    walkOpen(tree, "");
    const CHK = '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 13l4 4L19 7"/></svg>';
    const CHV = '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 6l6 6-6 6"/></svg>';
    const FOLD = '<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 7.5C3 6.1 4.1 5 5.5 5H9l2 2.2h7.5C19.9 7.2 21 8.3 21 9.7v7.8c0 1.4-1.1 2.5-2.5 2.5h-13C4.1 20 3 18.9 3 17.5z"/></svg>';
    const DB = '<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.5" aria-hidden="true"><ellipse cx="12" cy="5.5" rx="8" ry="3"/><path d="M4 5.5V12c0 1.66 3.58 3 8 3s8-1.34 8-3V5.5M4 12v6.5c0 1.66 3.58 3 8 3s8-1.34 8-3V12"/></svg>';
    const PG = '<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round" aria-hidden="true"><path d="M6 3h8l4 4v14H6z"/><path d="M14 3v4h4"/></svg>';
    const HOME = '<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round" aria-hidden="true"><path d="M4 11l8-7 8 7v9H4z"/><path d="M10 20v-6h4v6"/></svg>';
    const leaf = (p, depth, sub) => `<button type="button" class="pp-i${p === cur ? " on" : ""}" data-pp="${esc(p)}" style="--d:${depth}"><span class="pp-ic">${p === "index.html" ? HOME : PG}</span><span class="pp-t"><b>${esc(pickName(p))}</b>${sub ? `<i>${esc(sub)}</i>` : ""}</span>${p === cur ? CHK : ""}</button>`;
    const node = (n, path, depth) => [...n.pages].sort((a, b) => (a === "index.html" ? -1 : b === "index.html" ? 1 : 0)).map((p) => leaf(p, depth)).join("") +
      [...n.kids.entries()].map(([key, k]) => { const id = path + "/" + key, on = open.has(id);
        return `<button type="button" class="pp-g${on ? " open" : ""}${has(k, cur) ? " has" : ""}" data-pg-open="${esc(id)}" style="--d:${depth}" aria-expanded="${on}"><span class="pp-chv">${CHV}</span><span class="pp-ic">${k.cms ? DB : FOLD}</span><span class="pp-t"><b>${esc(k.name)}</b>${k.cms ? '<em>CMS</em>' : ""}</span><span class="pp-n">${count(k)}</span></button>` + (on ? node(k, id, depth + 1) : ""); }).join("");
    const ext = (t) => EXTRA.filter((x) => !t || (x[1] + " " + (x[2] || "")).toLowerCase().includes(t)).map(([k, title, sub, ic]) =>
      `<button type="button" class="pp-i pp-x${k === cur ? " on" : ""}" data-pp="${esc(k)}" style="--d:0"><span class="pp-ic">${ic || PG}</span><span class="pp-t"><b>${esc(title)}</b>${sub ? `<i>${esc(sub)}</i>` : ""}</span>${k === cur ? CHK : ""}</button>`).join("");
    const draw = () => {
      const q = (pop.querySelector(".pp-q input") || {}).value || "", list = pop.querySelector(".pp-l");
      if (q.trim()) {
        const t = q.trim().toLowerCase(), all = PAGES;
        const hit = all.filter((p) => pickName(p).toLowerCase().includes(t) || p.toLowerCase().includes(t)).slice(0, 80), xs = ext(t);
        list.innerHTML = hit.length || xs ? hit.map((p) => leaf(p, 0, p.includes("/") ? "/" + p.replace(/\.html$/, "") : "")).join("") + xs : `<p class="pp-none">No page matches "${esc(q.trim())}"</p>`;
      } else list.innerHTML = node(tree, "", 0) + (EXTRA.length ? `<hr class="pp-hr">` + ext("") : "");
      list.querySelectorAll("[data-pp]").forEach((x) => { x.onclick = () => go(x.dataset.pp);
        if (!opts) x.onpointerdown = (e) => { if (e.button === 0 && E.preload) E.preload(x.dataset.pp); }; });   // starts opening while pressed (builder speed)
      list.querySelectorAll("[data-pg-open]").forEach((x) => x.onclick = () => { const id = x.dataset.pgOpen; open.has(id) ? open.delete(id) : open.add(id); draw(); const again = list.querySelector(`[data-pg-open="${CSS.escape(id)}"]`); if (again) again.focus(); });
    };
    const go = (p) => { close(); if (opts) { if (p !== cur) opts.onPick(p); if (btn.isConnected) btn.focus(); return; } const sel = $("pgSel"); if (p === E.page || !sel || ![...sel.options].some((o) => o.value === p)) return; sel.value = p; sel.dispatchEvent(new Event("change")); };
    pop.innerHTML = `<label class="pp-q">${'<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" aria-hidden="true"><circle cx="11" cy="11" r="6.5"/><path d="M20 20l-4.2-4.2"/></svg>'}<input type="search" placeholder="Search ${N} pages" aria-label="Search pages" autocomplete="off" spellcheck="false"></label><div class="pp-l" role="listbox"></div>`;
    document.body.appendChild(pop);
    const r = btn.getBoundingClientRect(), w = 300;
    pop.style.left = Math.max(8, Math.min(r.left + r.width / 2 - w / 2, innerWidth - w - 8)) + "px"; pop.style.top = (r.bottom + 8) + "px";
    pop.style.maxHeight = Math.max(220, innerHeight - r.bottom - 24) + "px";
    draw();
    const q = pop.querySelector(".pp-q input"); q.oninput = draw; setTimeout(() => q.focus(), 0);
    const on = pop.querySelector(".pp-i.on"); if (on) rowIntoView(on, true);
    const items = () => [...pop.querySelectorAll(".pp-l button")];
    pop.addEventListener("keydown", (e) => {
      e.stopPropagation();
      if (e.key === "Escape") { e.preventDefault(); close(); btn.focus(); return; }
      if (e.key === "ArrowDown" || e.key === "ArrowUp") { e.preventDefault(); const L = items(); if (!L.length) return; const i = L.indexOf(document.activeElement); L[e.key === "ArrowDown" ? (i < 0 ? 0 : Math.min(L.length - 1, i + 1)) : (i <= 0 ? 0 : i - 1)].focus(); if (e.key === "ArrowUp" && i <= 0) q.focus(); }
      if (e.key === "Enter" && e.target === q) { e.preventDefault(); const f = pop.querySelector(".pp-l [data-pp]"); if (f) go(f.dataset.pp); }
      if ((e.key === "ArrowRight" || e.key === "ArrowLeft") && document.activeElement && document.activeElement.dataset.pgOpen) { const id = document.activeElement.dataset.pgOpen; if ((e.key === "ArrowRight") !== open.has(id)) { e.preventDefault(); document.activeElement.click(); } }
    });
    const off = (e) => { if (!pop.contains(e.target) && !btn.contains(e.target)) close(); };
    const onScroll = (e) => { if (!pop.contains(e.target)) close(); };          // the list stays under its button: a scroll closes it
    function close() { pop.remove(); document.removeEventListener("pointerdown", off, true); removeEventListener("resize", close); document.removeEventListener("scroll", onScroll, true); btn.setAttribute("aria-expanded", "false"); }
    pop._close = close; btn.setAttribute("aria-expanded", "true");
    setTimeout(() => { document.addEventListener("pointerdown", off, true); addEventListener("resize", close); document.addEventListener("scroll", onScroll, true); }, 0);
    return pop;
  }
  E.pagePick = pagePick;
  // a page's IDs to jump to (Menu panel, 2026-11-12): rows [id, title, sub], searchable, in the same look as the page list
  function idPick(btn, rows, cur, onPick) {
    const old = $("pgPop"); if (old) { const was = old._btn; old._close ? old._close() : old.remove(); if (was === btn) return; }
    const pop = document.createElement("div"); pop.id = "pgPop"; pop.className = "pgpop"; pop.setAttribute("role", "dialog"); pop.setAttribute("aria-label", "Sections"); pop._btn = btn;
    const CHK = '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 13l4 4L19 7"/></svg>';
    const HASH = '<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" aria-hidden="true"><path d="M9 4L7 20M17 4l-2 16M4 9h16M3 15h16"/></svg>';
    const TOP = '<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 4h14M12 20V9M7 13l5-5 5 5"/></svg>';
    // just the ID names (2026-11-12: "We don't need those small texts, only ID names are required"); the search still
    // finds a section by the words on it
    const all = [["", "Top of the page", "", TOP], ...rows.map(([id, t]) => [id, id, t, HASH])];
    const rowH = ([k, t, said, ic]) => `<button type="button" class="pp-i pp-id${k ? "" : " pp-top"}${k === cur ? " on" : ""}" data-pp="${esc(k)}"${said ? ` title="${esc(said)}"` : ""}><span class="pp-ic">${ic}</span><span class="pp-t"><b>${esc(t)}</b></span>${k === cur ? CHK : ""}</button>`;
    pop.innerHTML = `<label class="pp-q">${'<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" aria-hidden="true"><circle cx="11" cy="11" r="6.5"/><path d="M20 20l-4.2-4.2"/></svg>'}<input type="search" placeholder="Search ${rows.length} section${rows.length === 1 ? "" : "s"}" aria-label="Search sections" autocomplete="off" spellcheck="false"></label><div class="pp-l" role="listbox"></div>`;
    const draw = () => {
      const t = pop.querySelector(".pp-q input").value.trim().toLowerCase(), list = pop.querySelector(".pp-l");
      const hit = t ? all.filter((x) => (x[0] + " " + x[1] + " " + (x[2] || "")).toLowerCase().includes(t)) : all;
      list.innerHTML = hit.length ? hit.map(rowH).join("") : `<p class="pp-none">Nothing matches "${esc(t)}"</p>`;
      list.querySelectorAll("[data-pp]").forEach((x) => x.onclick = () => { close(); if (x.dataset.pp !== cur) onPick(x.dataset.pp); if (btn.isConnected) btn.focus(); });
    };
    document.body.appendChild(pop);
    const r = btn.getBoundingClientRect(), w = 300;
    pop.style.left = Math.max(8, Math.min(r.left, innerWidth - w - 8)) + "px"; pop.style.top = (r.bottom + 6) + "px";
    pop.style.maxHeight = Math.max(220, innerHeight - r.bottom - 24) + "px";
    draw();
    const q = pop.querySelector(".pp-q input"); q.oninput = draw; setTimeout(() => q.focus(), 0);
    const items = () => [...pop.querySelectorAll(".pp-l button")];
    pop.addEventListener("keydown", (e) => {
      e.stopPropagation();
      if (e.key === "Escape") { e.preventDefault(); close(); btn.focus(); return; }
      if (e.key === "ArrowDown" || e.key === "ArrowUp") { e.preventDefault(); const L = items(); if (!L.length) return; const i = L.indexOf(document.activeElement); L[e.key === "ArrowDown" ? (i < 0 ? 0 : Math.min(L.length - 1, i + 1)) : (i <= 0 ? 0 : i - 1)].focus(); if (e.key === "ArrowUp" && i <= 0) q.focus(); }
      if (e.key === "Enter" && e.target === q) { e.preventDefault(); const f = pop.querySelector(".pp-l [data-pp]"); if (f) f.click(); }
    });
    const off = (e) => { if (!pop.contains(e.target) && !btn.contains(e.target)) close(); };
    const onScroll = (e) => { if (!pop.contains(e.target)) close(); };          // the list stays under its button: a scroll closes it
    function close() { pop.remove(); document.removeEventListener("pointerdown", off, true); removeEventListener("resize", close); document.removeEventListener("scroll", onScroll, true); btn.setAttribute("aria-expanded", "false"); }
    pop._close = close; btn.setAttribute("aria-expanded", "true");
    setTimeout(() => { document.addEventListener("pointerdown", off, true); addEventListener("resize", close); document.addEventListener("scroll", onScroll, true); }, 0);
  }
  // the site's name sits in the page frame's address bar; a click renames it (2026-11-11: "Show the name here and
  // allow to rename the project from here"), the same rename as on the Sites page
  const siteName = () => GS.siteName || String((GS.st || {}).project || "Your site").replace(/[-_]/g, " ").replace(/^work$/, "Your site");
  function renameSite() {
    const h = $("urlHost"); if (!h || !GS.site || h.hidden) return;
    const was = siteName(), inp = document.createElement("input");
    inp.className = "host-in"; inp.value = was; inp.maxLength = 60; inp.setAttribute("aria-label", "Site name");
    h.hidden = true; h.after(inp); inp.focus(); inp.select();
    let done = false;
    const finish = async (keep) => {
      if (done) return; done = true;
      const v = inp.value.trim(); inp.remove(); h.hidden = false;
      if (!keep || !v || v === was) return;
      h.textContent = v;
      const r = await api("/api/sites/rename", jpost({ id: GS.site, name: v })).catch(() => null);
      if (r && r.ok) {
        GS.siteName = v; const s = window.Dash && Dash.list && Dash.list.sites && Dash.list.sites.find((x) => x.id === GS.site); if (s) s.name = v;
        toast("Site renamed");
      } else { h.textContent = was; toast(r && r.d && r.d.error === "ai_busy" ? "Your AI is working on this site. Rename it when it's done." : "Couldn't rename the site. Please try again."); }
    };
    inp.onkeydown = (e) => { e.stopPropagation(); if (e.key === "Enter") { e.preventDefault(); finish(true); } if (e.key === "Escape") { e.preventDefault(); finish(false); } };
    inp.onblur = () => finish(true);
  }
  function chrome() {
    document.body.classList.toggle("editing", E.mode === "edit" && !E.live && !(window.I18N && I18N.lang));
    { const h = $("urlHost"); if (h && h.tagName === "BUTTON") { h.textContent = siteName(); h.onclick = renameSite; } }
    if (E.live || E.mode !== "edit") { $("chromeR").textContent = E.live ? "Building" : "Preview"; $("chromeR").classList.remove("has-dev"); }
    else drawDevBtn();
  }
  // Load a page into a second frame behind the current one and swap only when it's ready — no white flash,
  // and the same scroll position when it's the same page.
  // opts.wait: a promise first (that page's own save still on its way); opts.pre: a frame already loading this page (a press
  // on a page list row, E.preload), taken over instead of a new one
  function swapIn(src, sandbox, ready, keepScroll, opts) {
    const old = $("site"), pre_ = opts && opts.pre;
    let y = (E.fpos || {}).y || 0; try { y = old.contentWindow.scrollY; } catch (e) {}
    const f = pre_ || document.createElement("iframe");
    f.title = old.title; f.className = "site-next";
    if (sandbox && !pre_) f.setAttribute("sandbox", sandbox);
    const myLoad = (E._loadSeq = (E._loadSeq || 0) + 1);
    let swapped = false;
    const swap = () => {
      if (swapped) return; swapped = true;
      if (myLoad !== E._loadSeq) { f.remove(); return; }           // a newer load replaced this one
      try { if (keepScroll && y) f.contentWindow.scrollTo(0, y); } catch (e) { if (keepScroll && y) toFrame(f, { kind: "scroll", y }); }
      old.removeAttribute("id"); f.id = "site"; f.className = ""; $("frameWrap").classList.remove("site-loading");
      requestAnimationFrame(() => { old.remove(); });
      ready && ready(f);
      if (E._afterSwap) { const a = E._afterSwap; E._afterSwap = null; requestAnimationFrame(a); }
    };
    f.onload = swap; f._swap = swap;
    // in by the time the page itself and the photos at its top are ready, not after every photo far down has loaded
    // (2026-10-25: "Loading the new version" stayed for seconds after the build was done)
    let tDoc = 0;
    const t0 = Date.now(), early = setInterval(() => {
      if (swapped || !f.isConnected || Date.now() - t0 > 15000) return clearInterval(early);
      let d = null; try { d = f.contentDocument; } catch (e) { return clearInterval(early); }          // a sealed preview: its own load only
      if (!d || !d.body || d.readyState === "loading" || d.URL === "about:blank") return;
      // the page's own styles first, always (a page shown before its CSS is blank or unstyled, and attach() measures it)
      if (![...d.querySelectorAll('link[rel~="stylesheet"]')].every((l) => l.sheet)) return;
      if (!tDoc) tDoc = Date.now();                  // the page and its styles are in: the photos at its top get a short wait from here
      const h = (f.clientHeight || 800) * 1.1;
      const top = [...d.images].filter((im) => { const r = im.getBoundingClientRect(); return r.top < h && r.bottom > 0 && im.loading !== "lazy"; });
      // (a slow photo finishes in place: waited for at most 0.3 s, 2026-12-02 "Yes to both"; was 1 s)
      if (top.every((im) => im.complete) || Date.now() - tDoc > 300) { clearInterval(early); swap(); }
    }, 60);
    if (pre_) return;                                // already loading (or in): the check above swaps it in
    const go = () => { if (swapped || myLoad !== E._loadSeq) { f.remove(); return; } f.src = src; };
    // (no src until then: an empty frame's own load would swap a blank page in)
    // (a save that hangs is waited for at most 25 s: the page then opens, and that save, when it lands, is merged on the server)
    if (opts && opts.wait) { f.onload = null; $("frameWrap").classList.add("site-loading"); Promise.race([opts.wait, new Promise((res) => setTimeout(() => { if (opts.job) opts.job.capped = true; res(); }, 25000))]).catch(() => {}).then(() => { f.onload = swap; go(); }); }
    else go();
    old.after(f);
  }
  // ---------- a page pressed in a page list starts opening at once (builder speed 2026-12-02): a hidden second frame loads it
  // while the mouse is still down, and the click takes that frame over. A press that ends anywhere else drops it. Edit mode
  // only; never a page whose own save is still on its way; E._loadSeq is untouched until the click (nothing else is replaced)
  let pre = null;
  E.dropPreload = () => { if (pre) { if (pre.f.isConnected) pre.f.remove(); clearTimeout(pre.tm); pre = null; } };
  E.preload = (page) => {
    if (!page || E.mode !== "edit" || E.live || (window.I18N && I18N.lang) || !GS.ws || !GS.ws.base || page === E.page || pgSaving.has(pk(page))) return;
    if (pre && pre.page === page && pre.f.isConnected) return;
    E.dropPreload();
    const old = $("site"); if (!old) return;
    const f = document.createElement("iframe"); f.title = old.title; f.className = "site-next site-pre"; f.setAttribute("sandbox", EDIT_SB);
    f.setAttribute("aria-hidden", "true"); f.tabIndex = -1;
    f.src = `${GS.ws.base}/p/site/${encodeURI(page)}?v=${Date.now()}&edit=1`;
    old.after(f);
    const me = pre = { page, f, site: GS.site, t: Date.now() };
    const end = () => { removeEventListener("pointerup", end, true); removeEventListener("pointercancel", end, true); clearTimeout(me.tm); me.tm = setTimeout(() => { if (pre === me) E.dropPreload(); }, 400); };
    addEventListener("pointerup", end, true); addEventListener("pointercancel", end, true);
    me.tm = setTimeout(() => { if (pre === me) E.dropPreload(); }, 4000);   // the release went elsewhere (onto the page frame)
  };
  function takePre(page) {
    const p = pre; if (!p) return null;
    pre = null; clearTimeout(p.tm);
    if (p.page !== page || p.site !== GS.site || !p.f.isConnected || E.mode !== "edit" || Date.now() - p.t > 8000 || pgSaving.has(pk(page))) { if (p.f.isConnected) p.f.remove(); return null; }
    p.f.classList.remove("site-pre"); p.f.removeAttribute("aria-hidden"); p.f.removeAttribute("tabindex");
    return p.f;
  }
  // a page's address as the published site has it (2026-11-11: "Websites cannot have .html in their url. Also, homepage
  // cannot have /index separately"): index.html → "", pricing.html → pricing, team/index.html → team/. Only for viewing, and
  // only once the workspace answers those addresses (it says so in its file list); the editor still reads the real file.
  const pageAddr = (pg) => { const s = String(pg || "index.html");
    const lp = window.I18N && I18N.lang && !/^_gs-part\//.test(s) ? I18N.prefix() + "/" : "";     // another language: under <code>/ (i18n.js)
    if (!(E.files && E.files.clean) || !/\.html$/i.test(s) || /^_gs-part\//.test(s)) return encodeURI(lp + s);
    return encodeURI(lp + (/(^|\/)index\.html$/i.test(s) ? s.replace(/index\.html$/i, "") : s.replace(/\.html$/i, ""))); };
  E.pageAddr = pageAddr;
  E.load = () => {
    hideBars(); chrome(); if (E.pvWarm) E.pvWarm(5000);     // (later than a save's 2.5 s: a quick run of page switches doesn't load each preview)
    if (window.Collab && (Collab.on || Collab.multiTab && Collab.multiTab())) Collab.page();
    const same = E._lastPage === E.page; E._lastPage = E.page;
    // another language (i18n.js): its page is made by the workspace from the main page; the editor never saves it
    if (window.I18N && I18N.lang && !E.live) {
      doc = null; docPage = null; E.dropPreload();
      return swapIn(I18N.src(E.page, E.mode === "edit"), E.mode === "edit" ? EDIT_SB : SEALED, E.mode === "edit" ? (f) => I18N.attach(f) : () => {}, same);
    }
    // edit mode: no scripts, so the DOM is exactly the file; preview: the real page
    const pg_ = E.page;                                 // the page this frame shows (E.page may move on while it loads)
    // its own save still on the way (a quick switch back): opened once that save is in, never before it
    const pf = E.mode === "edit" ? takePre(pg_) : (E.dropPreload(), null), wait = pf ? null : pgSaving.get(pk(pg_)), job = wait && wait.job;
    swapIn(`${E.mode === "edit" ? GS.ws.base : GS.ws.pbase || GS.ws.base}/p/site/${E.mode === "edit" ? encodeURI(E.page) : pageAddr(E.page)}?v=${Date.now()}${E.mode === "edit" ? "&edit=1" : ""}`, E.mode === "edit" ? EDIT_SB : SEALED,
      E.mode === "edit" ? () => attach(pg_) : () => { doc = null; docPage = null; if (!$("layers").hidden) E.showLayers(); }, same, { pre: pf, wait, job });
  };
  // Preview: a link to another page of the site switches pages the smooth way (second frame, no white flash) and
  // the page menu follows; links to other websites open in a new tab instead of leaving the builder.
  function previewLink(href) {
    const base = new URL(`${GS.ws.pbase || GS.ws.base}/p/site/`, location.href);
    let u; try { u = new URL(href); } catch (x) { return; }
    if (!/^https?:$/.test(u.protocol)) return;
    if (u.origin !== location.origin) { window.open(u.href, "_blank", "noopener"); return; }
    if (!u.pathname.startsWith(base.pathname)) return;                                  // never leave the site
    let rel = decodeURI(u.pathname.slice(base.pathname.length)); const pages = (E.files && E.files.pages) || [];
    if (window.I18N && I18N.lang && rel.startsWith(I18N.prefix() + "/")) rel = rel.slice(I18N.prefix().length + 1);   // a language page
    const page = [rel, rel.replace(/\/$/, "") + ".html", (rel.replace(/\/$/, "") ? rel.replace(/\/$/, "") + "/" : "") + "index.html"].find((x) => pages.includes(x));
    if (!page) { window.open(u.href, "_blank", "noopener"); return; }                   // a file of the site (PDF, image)
    const hash = u.hash ? decodeURIComponent(u.hash.slice(1)) : "";
    if (page === E.page) { if (hash) toFrame($("site"), { kind: "hash", id: hash }); return; }
    E.page = page; $("pgSel").value = page; VIEW.set({ page });
    swapIn(`${GS.ws.pbase || GS.ws.base}/p/site/${pageAddr(page)}?v=${Date.now()}`, SEALED, (nf) => { E._lastPage = page; }, false);
    if (hash) { const nf = document.querySelector("iframe.site-next:not(.site-pre)"); if (nf) nf._hash = hash; }
  }
  // a page picked (builder speed 2026-12-02): the page being left is read for its save at once, before anything waits, and
  // saved in the background while the next page opens beside it (it used to wait for the save first: ~0.3 s a switch)
  $("pgSel").onchange = () => {
    const job = takeSave(); if (job) queueSave(job).catch(() => {});
    E.page = $("pgSel").value; VIEW.set({ page: E.page }); E.load();
  };
  // a device: its own edits, and the canvas at its width (built-in Tablet / Phone keep their preview widths until changed)
  function devGo(id) {
    const DV = window.Devices, d = DV && DV.get(id); if (!d && id !== "desktop") id = "desktop";
    E.dev = id; VIEW.set({ dev: E.dev, w: null });
    document.querySelectorAll("[data-dev]").forEach((x) => x.classList.toggle("on", x.dataset.dev === id));
    if (E.onDev) setTimeout(E.onDev, 350);                // the Style panel shows that device's text styles
    const fw = $("frameWrap");
    if (id === "desktop") { fw.className = "frame-wrap "; fw.style.width = ""; }
    else if (d && d.view && (id === "tablet" || id === "phone")) { fw.className = "frame-wrap " + id; fw.style.width = ""; }
    else { const w = DV.view(id); fw.className = "frame-wrap sized" + (w < 600 ? " phone" : ""); fw.style.width = w + "px"; }
    zoomFrame(); drawDevBtn(); geoChanged();             // (the observers follow the frame while it settles)
    // the Design panel shows this device's values and says where changes go
    // (the owner "Fix 6", 2026-11-16: it read the sizes while the canvas was still changing width, so Phone showed 1016 px) — it waits
    // until the page inside has kept the same width for a few frames
    if (window.Inspector && Inspector.el && Inspector.el.isConnected && !(window.Multi && Multi.count() > 1)) {
      const t0 = performance.now(); let last = -1, same = 0;
      const settle = () => { const f = $("site"), w = f && f.contentWindow ? f.contentWindow.innerWidth : 0; same = w === last ? same + 1 : 0; last = w;
        if (same < 4 && performance.now() - t0 < 1500) return requestAnimationFrame(settle);
        if (Inspector.el && Inspector.el.isConnected && !(window.Multi && Multi.count() > 1)) Inspector.show(Inspector.el); };
      setTimeout(() => requestAnimationFrame(settle), 120);
    }
  }
  E.devGo = devGo;
  $("barCenter").addEventListener("click", (e) => { const b = e.target.closest("[data-dev]"); if (b) devGo(b.dataset.dev); });
  // the toolbar shows a button for each of the site's own devices too (after the three built in)
  const DEV_IC = '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="4" y="3" width="16" height="18" rx="2.5"/><path d="M10 18h4"/></svg>';
  const devIcon = (w) => { const S = (x) => `<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${x}</svg>`;
    return w >= 1280 ? S('<rect x="4" y="5" width="16" height="11" rx="1.5"/><path d="M2 19h20"/>')                    // laptop
      : w >= 900 ? S('<rect x="3" y="5" width="18" height="14" rx="2.5"/><path d="M11 16h2"/>')                          // tablet, landscape
      : w >= 600 ? S('<rect x="5" y="3" width="14" height="18" rx="2.5"/><path d="M11 18h2"/>')                         // small tablet
      : w >= 420 ? S('<rect x="6" y="3" width="12" height="18" rx="2.5"/><path d="M10.5 18h3"/><path d="M6 6.5h12"/>')   // large phone
      : S('<rect x="7" y="3" width="10" height="18" rx="2.5"/><path d="M11 18h2"/>'); };                                    // phone
  function renderDevs() {
    const seg = document.querySelector("#barCenter .seg.dev"); if (!seg || !window.Devices) return;
    seg.querySelectorAll("[data-dev^='c']").forEach((x) => x.remove());
    Devices.list().forEach((d) => {
      const b0 = seg.querySelector(`[data-dev="${d.id}"]`);
      if (b0) { b0.title = `${d.name}${d.max ? " · up to " + d.max + " px" : ""}`; b0.setAttribute("aria-label", d.name); return; }
      const b = document.createElement("button"); b.type = "button"; b.dataset.dev = d.id; b.className = "dev-c";
      // its own icon by its width, no number under it (2026-11-12: "This looks weird here"): the name and width show on hover
      b.title = `${d.name} · up to ${d.max} px`; b.setAttribute("aria-label", `${d.name}, up to ${d.max} px`);
      b.innerHTML = devIcon(d.max); seg.appendChild(b);
    });
    // custom devices sit by width among the built-in ones
    const order = ["desktop", ...Devices.small().map((d) => d.id)];
    [...seg.querySelectorAll("[data-dev]")].sort((a, b) => order.indexOf(a.dataset.dev) - order.indexOf(b.dataset.dev)).forEach((x) => seg.appendChild(x));
    if (E.dev !== "desktop" && E.dev !== "hover" && !Devices.get(E.dev)) devGo("desktop");
    else if (E.dev && Devices.get(E.dev)) devGo(E.dev);                    // a changed width shows at once
    // the site's default device (2026-11-12: "Allow to set any device as the default view"): the builder opens on it;
    // switching devices after that works as always
    const df = Devices.list().find((d) => d.def), dk = "gsw_devdef_" + VIEW.key();
    let seen = true; try { seen = !!sessionStorage.getItem(dk); sessionStorage.setItem(dk, "1"); } catch (e) {}
    if (df && !seen) { E._devRestored = true; if (E.dev !== df.id) devGo(df.id); }
    const v = VIEW.get(); if (v.dev && v.dev !== E.dev && Devices.get(v.dev) && !E._devRestored) { E._devRestored = true; devGo(v.dev); }
  }
  addEventListener("gsdevices", renderDevs);
  // ---------- device sizes (2026-11-11): the frame bar shows the device on screen; click it to set each device's
  // width and add your own, up to 5 in all. Each device keeps its own design changes for screens up to its width. ----------
  const DEV_SM = '<svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="2.5" y="4" width="13" height="10" rx="1.5"/><rect x="16.5" y="8" width="5" height="12" rx="1.2"/><path d="M6 18h6"/></svg>';
  const DEV_CHEV = '<svg viewBox="0 0 24 24" width="12" height="12" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M6 9l6 6 6-6"/></svg>';
  function drawDevBtn() {
    const c = $("chromeR"); if (!c || E.live || E.mode !== "edit") return;
    const d = (window.Devices && Devices.get(E.dev)) || { name: "Desktop" };
    const h = `<button type="button" class="dvb" id="devBtn" title="Device sizes" aria-haspopup="dialog">${DEV_SM}<b>${esc(d.name)}</b><span>${E.dev === "desktop" || !d.max ? "All screens" : "up to " + d.max + " px"}</span>${DEV_CHEV}</button>`;
    if (c._h !== h) { c.innerHTML = h; c._h = h; } c.classList.add("has-dev");
  }
  $("chromeR").addEventListener("click", (e) => { if (e.target.closest("#devBtn")) { e.stopPropagation(); devPop(); } });
  function devPop() {
    const old = $("devPop"); if (old) { old.remove(); return; }
    const DV = window.Devices; if (!DV) return;
    let L = DV.list().map((d) => ({ ...d }));
    const ro = !!(window.Collab && Collab.readOnly);                      // view only: the sizes show, nothing changes
    const pop = document.createElement("div"); pop.id = "devPop"; pop.className = "devpop"; pop.setAttribute("role", "dialog"); pop.setAttribute("aria-label", "Device sizes");
    document.body.appendChild(pop);
    const place = () => { const b = $("devBtn"); if (!b) return; const r = b.getBoundingClientRect(); pop.style.top = Math.round(r.bottom + 8) + "px"; pop.style.left = Math.round(Math.max(10, Math.min(r.right - 340, innerWidth - 350))) + "px"; };
    const icon = (d) => d.id === "desktop" ? (document.querySelector('#barCenter [data-dev="desktop"]') || {}).innerHTML || DEV_IC
      : (document.querySelector(`#barCenter [data-dev="${d.id}"] svg`) || {}).outerHTML || DEV_IC;
    const draw = (err, errId) => {
      const small = L.filter((d) => d.id !== "desktop").sort((a, b) => b.max - a.max);
      const isDef = (d) => d.id === "desktop" ? !L.some((x) => x.def) : !!d.def;
      const defBtn = (d) => `<button type="button" class="dp-def${isDef(d) ? " on" : ""}" data-def="${d.id}" aria-pressed="${isDef(d)}" title="${isDef(d) ? `The builder opens on ${esc(d.name)}` : `Open the builder on ${esc(d.name)}`}" aria-label="${isDef(d) ? "Default device" : "Make " + esc(d.name) + " the default"}">${BI('<path d="M12 3.5l2.6 5.3 5.9.9-4.3 4.1 1 5.8-5.2-2.7-5.2 2.7 1-5.8-4.3-4.1 5.9-.9z" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round"/>')}${isDef(d) ? "<span>Default</span>" : ""}</button>`;
      pop.innerHTML = `<div class="dp-head"><b>Device sizes</b><span>Each device has its own design changes. They show on screens up to its width; smaller devices follow bigger ones unless changed.</span></div>
        <div class="dp-rows">
          <div class="dp-row is-desk${E.dev === "desktop" ? " on" : ""}" data-id="desktop"><button type="button" class="dp-go" title="Show Desktop">${icon(L[0])}</button><span class="dp-nm">Desktop</span><span class="dp-all">All screens</span>${defBtn(L[0])}</div>
          ${small.map((d) => `<div class="dp-row${E.dev === d.id ? " on" : ""}${errId === d.id ? " bad" : ""}" data-id="${d.id}">
            <button type="button" class="dp-go" title="Show ${esc(d.name)}">${icon(d)}</button>
            <input class="dp-name" value="${esc(d.name)}" maxlength="24" aria-label="Device name">
            <label class="dp-w" title="Its changes show on screens up to this width"><span>up to</span><input type="number" min="240" max="2400" step="1" value="${d.max}" aria-label="${esc(d.name)} width"><i>px</i></label>
            ${defBtn(d)}
            ${/^c/.test(d.id) ? `<button type="button" class="dp-x" title="Remove ${esc(d.name)}" aria-label="Remove ${esc(d.name)}">${BI('<path d="M18 6L6 18M6 6L18 18" stroke="currentColor" stroke-width="1.5"/>')}</button>` : `<span class="dp-x-sp"></span>`}
          </div>`).join("")}
        </div>
        ${err ? `<p class="dp-err">${esc(err)}</p>` : ""}
        ${(() => { // the smallest device too narrow for today's phones (2026-11-12: Mailzo's Phone was "up to 390", real iPhones
          // are 393–440 px, so they got the in-between look and the page slid sideways on real phones)
          const ph = small[small.length - 1]; if (!ph || ph.max >= 430) return "";
          const up = small[small.length - 2];
          return `<div class="dp-warn" role="note"><p><b>${esc(ph.name)} misses most phones.</b> Phones today are 393 to 440 px wide, so up to ${ph.max} px they'd get ${up ? `the ${esc(up.name)} look` : "the Desktop look"} instead.</p><button type="button" class="btn sm" data-dpfix="${esc(ph.id)}">Cover every phone (up to 480 px)</button></div>`; })()}
        <div class="dp-foot"><button type="button" class="dp-add"${L.length >= DV.MAX || ro ? " disabled" : ""}>${BI('<path d="M12 5v14M5 12h14" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/>')}<span>Add device</span></button><span class="dp-n">${L.length} of ${DV.MAX} devices</span></div>`;
      if (ro) pop.querySelectorAll(".dp-name, .dp-w input, .dp-x, .dp-def").forEach((x) => { x.disabled = true; });
      place();
    };
    const commit = (focusId) => { DV.set(L); L = DV.list().map((d) => ({ ...d })); draw(); if (focusId) { const i = pop.querySelector(`[data-id="${focusId}"] .dp-name`); if (i) { i.focus(); i.select(); } } };
    pop.addEventListener("change", (e) => {
      const row = e.target.closest(".dp-row"); if (!row) return; const d = L.find((x) => x.id === row.dataset.id); if (!d) return;
      if (e.target.classList.contains("dp-name")) { const v = e.target.value.replace(/[<>"'`\\]/g, "").trim().slice(0, 24); if (!v) return draw("A device needs a name.", d.id); d.name = v; return commit(); }
      if (e.target.type === "number") {
        const v = Math.round(+e.target.value);
        if (!(v >= 240 && v <= 2400)) return draw("Pick a width between 240 and 2400 px.", d.id);
        if (L.some((x) => x !== d && x.max === v)) return draw(`${L.find((x) => x !== d && x.max === v).name} already uses ${v} px. Pick another width.`, d.id);
        d.max = v; delete d.view; return commit();                      // the canvas now previews at exactly this width
      }
    });
    pop.addEventListener("keydown", (e) => { if (e.key === "Enter" && e.target.tagName === "INPUT") e.target.blur(); if (e.key === "Escape") { e.preventDefault(); close(); } });
    pop.addEventListener("click", async (e) => {
      const go = e.target.closest(".dp-go"); if (go) { devGo(go.closest(".dp-row").dataset.id); draw(); return; }
      const fx = e.target.closest("[data-dpfix]"); if (fx) { if (ro) return; const d = L.find((x) => x.id === fx.dataset.dpfix); if (!d) return;
        const w = [480, 479, 470, 460, 450, 440].find((v) => !L.some((x) => x !== d && x.max === v)) || 480;     // never the same width as another device
        if (L.some((x) => x !== d && x.max && x.max <= w && x.max > d.max)) return draw(`Another device sits between ${d.max} and ${w} px. Change it first.`, d.id);
        d.max = w; if (!d.view) d.view = 390; commit(); toast(`${d.name} now covers every phone (up to ${w} px). Your phone design shows on real phones.`); return; }
      const df = e.target.closest(".dp-def"); if (df) { if (ro) return; const id = df.dataset.def;
        L.forEach((d) => { if (d.id === id && id !== "desktop") d.def = true; else delete d.def; });
        commit(); if (id !== E.dev) devGo(id); draw(); toast(`The builder now opens on ${(L.find((d) => d.id === id) || { name: "Desktop" }).name}.`); return; }
      if (e.target.closest(".dp-add")) {
        if (L.length >= DV.MAX) return;
        const id = ["c1", "c2", "c3", "c4", "c5", "c6", "c7", "c8", "c9"].find((x) => !L.some((d) => d.id === x));
        const used = new Set(L.map((d) => d.max)), w = [768, 480, 1280, 360, 1180, 900, 560, 320].find((x) => !used.has(x)) || 600;
        const n = L.filter((d) => /^c/.test(d.id)).length + 1;
        L.push({ id, name: n > 1 ? "Device " + n : "Device", max: w }); return commit(id);
      }
      const x = e.target.closest(".dp-x"); if (x) {
        const id = x.closest(".dp-row").dataset.id, d = L.find((y) => y.id === id); if (!d) return;
        const n = Object.values((window.Inspector && Inspector.edits) || {}).filter((ed) => ed && ed[id] && Object.keys(ed[id]).length).length;
        if (n && window.gsConfirm && !await gsConfirm(`Its design changes on ${n} element${n === 1 ? "" : "s"} are removed too. Bigger devices' changes then show on these screens.`, { title: `Remove ${d.name}?`, yes: "Remove device", danger: true })) return;
        L = L.filter((y) => y.id !== id); return commit();
      }
    });
    const off = (e) => { if (!pop.contains(e.target) && !e.target.closest("#devBtn") && !e.target.closest(".gs-dialog, .dlg, [role=alertdialog]")) close(); };
    const close = () => { pop.remove(); document.removeEventListener("pointerdown", off, true); removeEventListener("resize", place); };
    setTimeout(() => document.addEventListener("pointerdown", off, true), 0); addEventListener("resize", place);
    draw();
  }
  // Drag either side of the frame to any width (2026-10-22). The frame stays centred, so each side moves by
  // half the change; the width shows while dragging and is remembered like the device.
  function setW(px) {
    const fw = $("frameWrap"), max = $("stage").clientWidth - 52;
    const w = Math.round(Math.max(320, Math.min(px, max)));
    fw.style.width = w + "px"; fw.className = "frame-wrap sized" + (w < 600 ? " phone" : ""); zoomFrame();   // keeps the zoomed marker
    const fd = window.Devices ? Devices.forWidth(w) : (w < 600 ? "phone" : w < 1000 ? "tablet" : "desktop");
    document.querySelectorAll("[data-dev]").forEach((x) => x.classList.toggle("on", x.dataset.dev === fd));
    return w;
  }
  E.applyW = (w) => { if (w) setW(w); };
  ["l", "r"].forEach((side) => {
    const h = document.createElement("div"); h.className = "fw-grip " + side; h.title = "Drag to resize";
    h.innerHTML = "<i></i>"; $("stage").appendChild(h);         // just outside the frame's side, so it never covers the site
    h.addEventListener("pointerdown", (e) => {
      e.preventDefault(); h.setPointerCapture(e.pointerId);
      const fw = $("frameWrap"), x0 = e.clientX, zf = E.zoom || 1, w0 = fw.getBoundingClientRect().width / zf;   // widths in the device's own px
      let tag = $("fwSize");
      if (!tag) { tag = document.createElement("div"); tag.id = "fwSize"; tag.className = "fw-size"; $("stage").appendChild(tag); }
      document.body.classList.add("fw-drag"); hideBars();
      const move = (ev) => { const w = setW(w0 + (side === "r" ? 1 : -1) * (ev.clientX - x0) * 2 / zf); tag.textContent = w + " px"; tag.hidden = false; placeGrips(); };
      const up = () => {
        h.removeEventListener("pointermove", move); h.removeEventListener("pointerup", up); h.removeEventListener("pointercancel", up);
        document.body.classList.remove("fw-drag"); tag.hidden = true;
        VIEW.set({ w: Math.round(fw.getBoundingClientRect().width / zf) }); if (E.mode === "edit") placeBar();
      };
      h.addEventListener("pointermove", move); h.addEventListener("pointerup", up); h.addEventListener("pointercancel", up);
    });
    h.addEventListener("dblclick", () => document.querySelector('[data-dev="desktop"]').click());   // double-click: back to full width
  });
  // the bars sit 8px outside the frame, centred on the part of it you can see; they follow every width change
  function placeGrips() {
    const st = $("stage"), fr = $("frameWrap").getBoundingClientRect(), sr = st.getBoundingClientRect();
    const top = Math.max(fr.top, sr.top), bot = Math.min(fr.bottom, sr.bottom), y = (top + bot) / 2 - sr.top + st.scrollTop;
    st.querySelectorAll(".fw-grip").forEach((g) => {
      g.style.top = y + "px"; g.style.left = (g.classList.contains("l") ? fr.left - sr.left - 22 : fr.right - sr.left + 2) + st.scrollLeft + "px";
    });
  }
  new ResizeObserver(placeGrips).observe($("frameWrap")); new ResizeObserver(placeGrips).observe($("stage"));
  $("frameWrap").addEventListener("transitionend", placeGrips); addEventListener("resize", placeGrips);
  document.querySelectorAll("[data-mode]").forEach((b) => b.onclick = async (ev) => {
    if (b.dataset.mode === "preview") { if (ev && ev.isTrusted && !E.live) {
      // Styles changes not saved yet (2026-11-09: "I changed the color in Style but preview is not updated"): saved first
      if (E.styleDirty && E.styleDirty() && E.styleFlush) { try { await E.styleFlush(); } catch (x) {} }
      // a canvas design change still being saved (2026-12-04: "preview didn't update"; on a big site that save sends
      // the whole edits file, seconds): saved first, so the preview never shows the page from before it
      if (window.Inspector && Inspector.flush) { try { await Inspector.flush(); } catch (x) {} }
      await E.flush(); openPreview(); } return; }   // the editor stays as it is underneath
    await E.flush(); E.mode = b.dataset.mode; VIEW.set({ mode: E.mode }); document.querySelectorAll("[data-mode]").forEach((x) => x.classList.toggle("on", x === b)); E.load();
    if (E.mode === "edit" && !E.hinted) { E.hinted = true; toast("Click a section to pick it, click again to go inside. Double-click text to type."); }
  });

  // ---------- the preview, ready before it's asked for (2026-11-14: "Better, but not so fast like Framer") ----------
  // While you edit, the page is quietly loaded in a hidden sealed frame; Preview moves that frame in as it is (moveBefore keeps
  // it loaded), so it shows at once. Right after, the page is fetched again: anything changed since (Style panel, AI, CMS),
  // and the preview reloads by itself. Browsers without moveBefore load it the usual way.
  const PVW = { f: null, key: "", t: null, seq: 0 };
  const pvKey = () => [GS.site, E.page, E.saveSeq || 0, (window.I18N && I18N.lang) || ""].join("|");
  const pvSrc = (pg) => `${GS.ws.pbase || GS.ws.base}/p/site/${pageAddr(pg)}`;
  const pvHash = async (pg) => {
    try {
      const r = await fetch(pvSrc(pg) + "?v=" + Date.now(), { credentials: "same-origin", cache: "no-store" });
      if (!r.ok) return ""; const t = await r.text(); let h = 0;
      for (let i = 0; i < t.length; i++) h = (h * 31 + t.charCodeAt(i)) | 0;
      return t.length + ":" + h;
    } catch (x) { return ""; }
  };
  E.pvWarm = (wait) => {
    clearTimeout(PVW.t);
    if (!Element.prototype.moveBefore) return;
    PVW.t = setTimeout(async () => {
      if (!GS.ws || E.live || document.hidden || $("pvFull") || (window.I18N && I18N.lang) || E.dirty || !E.files) return;
      const key = pvKey(); if (PVW.f && PVW.key === key && PVW.f.isConnected) return;
      const my = ++PVW.seq, pg = E.page, h = await pvHash(pg);
      if (my !== PVW.seq || !h || pvKey() !== key || $("pvFull")) return;
      let box = $("pvWarm");
      if (!box) {
        box = document.createElement("div"); box.id = "pvWarm"; box.setAttribute("aria-hidden", "true");
        box.style.cssText = "position:fixed;left:-30000px;top:0;width:1280px;height:800px;visibility:hidden;pointer-events:none;overflow:hidden";
        document.body.appendChild(box);
      }
      if (PVW.f) PVW.f.remove();
      const f = document.createElement("iframe"); f.title = "Your site"; f.setAttribute("sandbox", SEALED); f.tabIndex = -1;
      f.style.cssText = "width:100%;height:100%;border:0"; f._h = h; f._pg = pg; f.src = pvSrc(pg) + "?v=" + Date.now();
      box.appendChild(f); PVW.f = f; PVW.key = key;
    }, wait == null ? 2500 : wait);
  };
  E._pvTake = () => {
    const f = PVW.f; if (!f || !f.isConnected || PVW.key !== pvKey() || E.dirty || !Element.prototype.moveBefore) return null;
    PVW.f = null; PVW.key = ""; return f;
  };
  E._pvCheck = async (f, go, sel) => { const h = await pvHash(f._pg); if (f.isConnected && h && h !== f._h && sel.value === f._pg) go(f._pg); };

  // Full-screen preview (2026-10-24: "a completely dedicated screen where no distraction, just like Framer"): the
  // site alone on a dark stage, one slim bar (back, page, device sizes, reload). Esc or Back returns to the builder.
  function openPreview() {
    if ($("pvFull")) return;
    const pages = (E.files && E.files.pages) || [E.page], nice = (p) => p === "index.html" ? "Home" : p.replace(/\.html$/, "").split("/").pop().replace(/[-_]+/g, " ").replace(/^./, (c) => c.toUpperCase());
    const devIc = (d) => (document.querySelector(`#barCenter [data-dev="${d}"]`) || {}).innerHTML || "";
    const w = document.createElement("div"); w.id = "pvFull"; w.className = "pvfull"; w.setAttribute("role", "dialog"); w.setAttribute("aria-label", "Preview");
    w.innerHTML = `<div class="pvf-bar">
        <button type="button" class="pvf-back" title="Back to the builder (Esc)">${BI('<path d="M15 6C15 6 9 10.4189 9 12C9 13.5812 15 18 15 18" stroke="currentColor" stroke-width="1.5"/>')}<span>Back</span></button>
        <select class="pvf-page" aria-label="Page">${pages.map((p) => `<option value="${esc(p)}"${p === E.page ? " selected" : ""}>${esc(nice(p))}</option>`).join("")}</select>
        <span class="pvf-grow"></span>
        <div class="pvf-dev" role="group" aria-label="Device">${(window.Devices ? ["desktop", ...Devices.small().map((x) => x.id)] : ["desktop", "tablet", "phone"]).map((d) => { const dv = window.Devices && Devices.get(d), nm = dv ? dv.name : d[0].toUpperCase() + d.slice(1);
          return `<button type="button" data-pvdev="${d}" title="${esc(nm)}${dv && dv.max ? " · up to " + dv.max + " px" : ""}" aria-label="${esc(nm)}"${d === "desktop" ? ' class="on"' : ""}>${/^c/.test(d) ? DEV_IC : devIc(d) || DEV_IC}</button>`; }).join("")}</div>
        <span class="pvf-grow"></span>
        <button type="button" class="pvf-reload" title="Reload" aria-label="Reload">${BI('<path d="M20.4879 15C19.2524 18.4956 15.9187 21 12 21C7.02944 21 3 16.9706 3 12C3 7.02944 7.02944 3 12 3C15.7292 3 18.9286 5.26806 20.2941 8.5" stroke="currentColor" stroke-width="1.5"/><path d="M15 9H18C19.4142 9 20.1213 9 20.5607 8.56066C21 8.12132 21 7.41421 21 6V3" stroke="currentColor" stroke-width="1.5"/>')}</button>
      </div>
      <div class="pvf-stage"><span class="pvf-wait"><span class="spin"></span></span><div class="pvf-frame"><iframe title="Your site" sandbox="${SEALED}"></iframe><span class="pvf-grip" data-side="-1" title="Drag to resize"></span><span class="pvf-grip" data-side="1" title="Drag to resize"></span><span class="pvf-w"></span></div></div>`;
    // editor panels never sit over the preview (QA session 7 BUG-07: the floating Motion panel stayed open over the page):
    // the ones with a close close (saving what they hold), every other floating editor part is hidden by body.pv-open in
    // app.css, and "gs:preview" tells any panel that wants to tidy up itself
    try { if (window.GSMotionPanel && GSMotionPanel.isOpen()) GSMotionPanel.close(); } catch (e) {}
    try { document.dispatchEvent(new CustomEvent("gs:preview", { detail: { open: true } })); } catch (e) {}
    document.body.appendChild(w); document.body.classList.add("pv-open");
    let f = w.querySelector("iframe"); const fr = w.querySelector(".pvf-frame"), sel = w.querySelector(".pvf-page");
    const warm = E._pvTake();                                   // loaded in the background already: moved in, shown at once
    if (warm) { fr.moveBefore(warm, f); f.remove(); f = warm; f.removeAttribute("style"); w.classList.add("pvf-ready", "pvf-instant"); }
    // the "Built with Bilvo" badge, as the live site shows it (2026-11-13): always on the Free plan, else when the
    // site's own setting (Site settings → General) has it on. Drawn over the page (the preview is sealed), where the site has it
    (async () => {
      let on = !!(GS.me && GS.me.plan === "Free");
      if (!on) { try { const r = await wsApi("settings"); const j = r && r.ok ? await r.json() : null; on = !!(j && j.site && j.site.badge === true); } catch (e) {} }
      if (on && w.isConnected && !fr.querySelector(".pvf-badge")) fr.insertAdjacentHTML("beforeend", `<a class="pvf-badge" href="https://bilvo.io/?ref=badge" target="_blank" rel="noopener"><svg viewBox="20 16 62 70" width="13" height="14" aria-hidden="true" style="display:block;flex:none"><polygon points="23,19 54,19 67,32 67,46 36,46 23,33" fill="#FFD60A"/><polygon points="23,52 66,52 79,65 79,83 36,83 23,70" fill="#FFFFFF"/></svg>Built with Bilvo</a>`);
    })();
    // dark and a spinner until the page has loaded, then it fades in (2026-10-24: no white screen first)
    f.onload = () => f.getAttribute("src") && requestAnimationFrame(() => setTimeout(() => w.classList.add("pvf-ready"), 120));
    // shown as soon as the page's styles and the photos on its first screen are in (2026-11-14: "Still taking 6/7 sec
    // to load"): photos further down finish in place instead of keeping the whole preview dark
    E._pvShown = () => { if (w.isConnected && f.getAttribute("src")) w.classList.add("pvf-ready"); };
    const go = (pg) => { w.classList.remove("pvf-ready"); f.src = `${GS.ws.pbase || GS.ws.base}/p/site/${pageAddr(pg)}?v=${Date.now()}`; };
    f.addEventListener("load", () => { try { themeScroll(f.contentDocument); } catch (e) {} });
    const close = () => { w.remove(); document.body.classList.remove("pv-open"); removeEventListener("keydown", key, true); E.closePreview = null; E._pvLink = null; E._pvShown = null; E.pvWarm(600); };
    const key = (e) => { if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); close(); } };
    w.querySelector(".pvf-back").onclick = close;
    w.querySelector(".pvf-reload").onclick = () => go(sel.value);
    sel.onchange = () => go(sel.value);
    w.querySelectorAll("[data-pvdev]").forEach((b) => b.onclick = () => {
      w.querySelectorAll("[data-pvdev]").forEach((x) => x.classList.toggle("on", x === b));
      const id = b.dataset.pvdev, dv = window.Devices && Devices.get(id);
      if (id === "desktop" || (dv && dv.view && (id === "tablet" || id === "phone"))) { fr.dataset.dev = id; fr.style.width = ""; }
      else { fr.dataset.dev = "custom"; fr.style.width = Devices.view(id) + "px"; }
    });
    // drag either side to any width (2026-10-24: "the side width changer bar"), both sides move together, the width shows
    const stage = w.querySelector(".pvf-stage"), wl = w.querySelector(".pvf-w");
    w.querySelectorAll(".pvf-grip").forEach((g) => g.onpointerdown = (e) => {
      e.preventDefault(); g.setPointerCapture(e.pointerId);
      const x0 = e.clientX, w0 = fr.getBoundingClientRect().width, side = +g.dataset.side, max = stage.clientWidth;
      if (fr.dataset.dev === "desktop") fr.dataset.dev = "custom";
      w.classList.add("pvf-drag");
      const move = (ev) => {
        const nw = Math.round(Math.max(320, Math.min(max, w0 + 2 * side * (ev.clientX - x0))));
        fr.style.width = nw + "px"; wl.textContent = nw + " px";
        const fd = window.Devices ? Devices.forWidth(nw) : (nw < 600 ? "phone" : nw < 1000 ? "tablet" : "desktop");
        w.querySelectorAll("[data-pvdev]").forEach((x) => x.classList.toggle("on", x.dataset.pvdev === fd));
      };
      const up = () => { w.classList.remove("pvf-drag"); g.removeEventListener("pointermove", move); g.removeEventListener("pointerup", up); g.removeEventListener("pointercancel", up); if (fr.dataset.dev !== "desktop") fr.dataset.dev = "custom"; };
      g.addEventListener("pointermove", move); g.addEventListener("pointerup", up); g.addEventListener("pointercancel", up);
    });
    fr.dataset.dev = "desktop"; addEventListener("keydown", key, true);
    if (warm) E._pvCheck(f, go, sel); else go(E.page);
    E.closePreview = close;
    // a link clicked in the preview: another page of the site opens in the preview itself, other sites in a new tab
    E._pvLink = (href) => {
      const base = new URL(`${GS.ws.pbase || GS.ws.base}/p/site/`, location.href);
      let u; try { u = new URL(href); } catch (x) { return; }
      if (!/^https?:$/.test(u.protocol)) return;
      if (u.origin !== location.origin || !u.pathname.startsWith(base.pathname)) { window.open(u.href, "_blank", "noopener"); return; }
      let rel = decodeURI(u.pathname.slice(base.pathname.length));
      if (window.I18N && I18N.lang && rel.startsWith(I18N.prefix() + "/")) rel = rel.slice(I18N.prefix().length + 1);   // a language page
      const pg = [rel, rel.replace(/\/$/, "") + ".html", (rel.replace(/\/$/, "") ? rel.replace(/\/$/, "") + "/" : "") + "index.html"].find((x) => pages.includes(x));
      if (!pg) { window.open(u.href, "_blank", "noopener"); return; }
      const hash = u.hash ? decodeURIComponent(u.hash.slice(1)) : "";
      if (pg === sel.value && hash) { try { f.contentWindow.postMessage({ gsw: "builder", kind: "hash", id: hash }, "*"); } catch (x) {} return; }
      sel.value = pg; go(pg);
      if (hash) f.addEventListener("load", () => { try { f.contentWindow.postMessage({ gsw: "builder", kind: "hash", id: hash }, "*"); } catch (x) {} }, { once: true });
    };
  }
  E.openPreview = openPreview;

  // reload after the AI finishes a turn (it may have changed files), and lock editing while it works
  GS.onIdle.push(async () => {
    if (GS.mode !== "builder" || E.live) return;
    const t = E.aiTarget; E.aiTarget = null;
    if (t && t.page === E.page && Date.now() - t.at < 3600000) E._afterAttach = () => showChanged(t);
    // the cover stays until the new version is on screen (2026-10-24: the old section showed ~10 s after "done")
    E.reloading = true; if (!E.aiZone) $("busyCover").hidden = false;
    if (!t && E.aiZone && E.aiZone.page === E.page) E._afterAttach = () => showChanged(E.aiZone || {});
    const tok = (E._rlTok = (E._rlTok || 0) + 1);            // this reload's own: an older reload's timer can't end it
    const box = document.querySelector("#busyCover > div");
    if (box) { box._h = ""; box.innerHTML = `<p class="eyebrow">Updating your site</p><h3>${esc((GS.turn || {}).title || "Your changes are ready")}</h3><div class="bar-prog"><i style="width:100%"></i></div>
      <div class="live-meta"><span><span class="spin"></span><b>Loading the new version</b></span><span>100%</span></div>`; }
    const done = () => { if (!E.reloading || tok !== E._rlTok) return; E.reloading = false; if (!GS.busy) { $("busyCover").hidden = true; E.aiZone = null; } };
    E.endReload = done; setTimeout(done, 20000);       // never stuck behind the cover
    const known = new Set((E.files && E.files.pages) || []);
    await E.flush(); await loadFiles(); E._idleAt = Date.now();
    if (tok !== E._rlTok) return;                       // another site opened (E.forget) or a newer reload took over meanwhile
    const added = (E.files.pages || []).filter((p) => !known.has(p));
    if (added.length && known.size) {
      const want = GS.turn && GS.turn.kind === "page" ? GS.turn.title.replace(/^Building your | page$/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "-") : "";
      const pick = added.find((p) => want && p.replace(/\.html$/, "").split("/").pop().includes(want.replace(/^-|-$/g, ""))) || added[0];
      E.page = pick; $("pgSel").value = pick; VIEW.set({ page: pick }); E._afterAttach = null;
      toast(`Your ${pick.replace(/\.html$/, "").split("/").pop().replace(/[-_]+/g, " ")} page is ready. You're looking at it now.`);
    }
    if (tok !== E._rlTok) return;                       // a newer reload took over
    E._afterSwap = done; E.load();                      // set right before this load: no other swap uses it up
  });
  // scroll to the section the AI just changed, light it up for a moment, and say so (2026-10-24: "it should
  // auto refresh there after it's done" — it did reload, but nothing showed what changed)
  function showChanged(t) {
    if (!doc) return;
    const tops = topSections();
    const el = (t.sec && doc.querySelector(`[data-gs-section="${CSS.escape(t.sec)}"]`)) || (t.id && doc.querySelector(`[data-gs-id="${CSS.escape(t.id)}"]`))
      || (t.head && tops.find((x) => headOf(x) === t.head)) || null;
    if (!el) return;
    const w = doc.defaultView, r = el.getBoundingClientRect();
    w.scrollTo({ top: Math.max(0, w.scrollY + r.top - 60), behavior: "smooth" });
    el.setAttribute("data-gs-ed-flash", ""); setTimeout(() => el.removeAttribute("data-gs-ed-flash"), 2600);
    const nm = E.nameOf(el); toast(`Updated: ${nm && nm !== "Section" ? nm : t.name && t.name !== "Section" ? t.name : t.head || "your section"}`);
  }
  function toast(msg, kind) { if (window.gsToast) return gsToast(msg, kind); }   // toast.js draws them (one stack for every panel)
  setInterval(() => {
    if (GS.mode !== "builder") return;
    const st = GS.st || {};
    if (E.live) {
      // the cover never sits on an old status (2026-11-22, a finished import stayed "5%"): no news for 15 s → ask again now
      if (Date.now() - (GS.stAt || 0) > 15000 && !E._liveAsk && window.tickNow) { E._liveAsk = true; Promise.resolve(tickNow()).catch(() => {}).finally(() => { E._liveAsk = false; }); }
      if (st.handed_over) {                                 // the handover: lift the cover, open the editor
        E.live = false; E.justFinished = true; document.body.classList.remove("live-build"); $("liveCover").hidden = true;
        E.finishTail = !!GS.busy;      // the build's own last steps may still be running: never a "Making your changes" card for them
        E.open(); toast("Your site is ready. Click any text or photo to edit it.");
        return;
      }
      if (window.buildStopped && buildStopped()) {          // the customer stopped it: the site opens for editing
        E.live = false; document.body.classList.remove("live-build"); $("liveCover").hidden = true;
        E.open(); toast("Build stopped. You can edit your site now.");
        return;
      }
      renderLive();
      if (st.has_index && st.live_rev && st.live_rev !== lastRev) { lastRev = st.live_rev; $("frameWrap").classList.remove("waiting"); placeholder(false); loadLive(); }
      return;
    }
    if (E.stopped && !st.handed_over && !(window.buildStopped && buildStopped())) {   // carried on: back to the live build view
      E.stopped = false; E.flush().catch(() => {}).finally(() => { E.dirty = false; E.open(); }); return;   // an unsaved edit is saved first
    }
    // (2026-10-31: "bottom part is saying site is ready and top part is still moving": the first build's own
    // wrap-up after the handover showed the change card; it stays hidden until that turn ends)
    if (E.finishTail && !GS.busy) E.finishTail = false;
    $("busyCover").hidden = (!GS.busy || E.finishTail || zoneOn()) && !(E.reloading && !E.aiZone);
    if (GS.busy && !E.finishTail && !zoneOn() && window.coverStep) coverStep();                 // keeps the time on the progress card current
    const d = (GS.st || {}).digest, ended = E.wasBusy && !GS.busy;
    // the AI's turn ending is handled by the idle reload above; this catches other changes (a digest move), once
    if (d && lastDigest && d !== lastDigest && !GS.busy && !E.dirty && !E.reloading && Date.now() - (E._idleAt || 0) > 8000) afterChange();
    lastDigest = d; E.wasBusy = GS.busy;
  }, 1500);
  // after the AI changed the site: reload, and if it added a page, open that page (the one asked for)
  async function afterChange() {
    const known = new Set((E.files && E.files.pages) || []);
    await loadFiles();
    const added = (E.files.pages || []).filter((p) => !known.has(p));
    if (added.length && known.size) {
      const want = GS.turn && GS.turn.kind === "page" ? GS.turn.title.replace(/^Building your | page$/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "-") : "";
      const pick = added.find((p) => want && p.replace(/\.html$/, "").split("/").pop().includes(want.replace(/^-|-$/g, ""))) || added[0];
      E.page = pick; $("pgSel").value = pick; VIEW.set({ page: pick });
      toast(`Your ${pick.replace(/\.html$/, "").split("/").pop().replace(/[-_]+/g, " ")} page is ready. You're looking at it now.`);
    }
    E.load();
  }

  // ---------- Ctrl/Cmd+Z: undo the last change (typing keeps its own undo) ----------
  const overlayOpen = () => !!document.querySelector("#pvFull, .setwin, .dlg-wrap, #askPop, #looksPop");
  E.overlayOpen = overlayOpen;
  function undoKey(e) {
    if (!(e.ctrlKey || e.metaKey) || e.key.toLowerCase() !== "z" || e.shiftKey || GS.mode !== "builder" || E.live || overlayOpen()) return;
    const t = e.target, tag = (t && t.tagName) || "";
    if (/INPUT|TEXTAREA|SELECT/.test(tag) || (t && t.isContentEditable)) return;
    e.preventDefault(); $("tUndo").click();
  }
  document.addEventListener("keydown", undoKey);

  // ---------- edit mode wiring ----------
  // ---------- effects the design already has (2026-10-24): read from a hidden preview, where its scripts run ----------
  const DFX = { page: null, ids: {}, paths: {}, frame: null, t: 0, hover: null };
  const pathOf = (el) => { const p = []; for (let n = el; n && n !== doc.body; n = n.parentElement) { if (!n.parentElement) return null; p.unshift([...n.parentElement.children].indexOf(n)); } return p.join("."); };
  function scanDesign() {
    clearTimeout(DFX.t); if (DFX.frame) DFX.frame.remove(); DFX.frame = null;
    if (!doc || E.mode !== "edit" || E.live) return;
    // headings turned off before 2026-11-09 got data-m="none", which the word-split ignores: give them data-m-off too
    const old = [...doc.querySelectorAll('[data-gs-dm][data-m="none"]:not([data-m-off])')].filter((h) => /^H[1-6]$/.test(h.tagName));
    if (old.length) { old.forEach((h) => h.setAttribute("data-m-off", "")); save(); }
    const page = E.page, f = document.createElement("iframe"), w = Math.round($("site").getBoundingClientRect().width / zf()) || 1280;   // page px, not the zoomed frame
    f.setAttribute("sandbox", SEALED); f.setAttribute("aria-hidden", "true"); f.tabIndex = -1; f.className = "fx-scan";
    f.style.cssText = `position:fixed;left:-30000px;top:0;width:${w}px;height:900px;opacity:0;pointer-events:none;border:0`;
    f.src = `${GS.ws.pbase || GS.ws.base}/p/site/${pageAddr(page)}?v=${Date.now()}`;
    f._page = page; DFX.frame = f; document.body.appendChild(f);
    DFX.t = setTimeout(() => { if (DFX.frame === f) { f.remove(); DFX.frame = null; } }, 20000);       // never left running
  }
  window.addEventListener("message", (e) => {
    const f = DFX.frame, d = e.data; if (!f || e.source !== f.contentWindow || !d || d.gsw !== "site") return;
    if (d.kind === "ready") toFrame(f, { kind: "fx-scan" });
    if (d.kind === "fx-scan" && Array.isArray(d.items)) {
      DFX.page = f._page; DFX.ids = {}; DFX.paths = {};
      d.items.slice(0, 600).forEach((x) => { if (!x || typeof x !== "object") return; const v = { in: String(x.in || "").slice(0, 40), loop: String(x.loop || "").slice(0, 40), engine: String(x.engine || ""), kind: String(x.kind || "").slice(0, 40) };
        if (x.id && /^[a-z0-9_-]{1,40}$/i.test(x.id)) DFX.ids[x.id] = v; else if (Array.isArray(x.path)) DFX.paths[x.path.join(".")] = v; });
      clearTimeout(DFX.t); f.remove(); DFX.frame = null;
      if (!$("layers").hidden) E.showLayers();
      if (window.Inspector && Inspector.el && Inspector.refreshFx) Inspector.refreshFx();
    }
  });
  // hover from the site's own CSS: rules whose last part ends in :hover and move, scale, fade or lift the element
  function hoverRules() {
    if (DFX.hover && DFX.hover.doc === doc) return DFX.hover.list;
    const list = [], walk = (rules) => { for (const r of rules) {
      if (r.cssRules && !r.selectorText) { try { walk(r.cssRules); } catch (x) {} continue; }
      if (!r.selectorText || !r.selectorText.includes(":hover")) continue;
      const st = r.style, moves = st.transform && st.transform !== "none" || st.translate || st.scale || st.rotate, shadow = st.boxShadow && st.boxShadow !== "none", op = st.opacity !== "";
      if (!moves && !shadow && !op) continue;
      r.selectorText.split(",").forEach((part) => { const m = /^(.*):hover\s*$/.exec(part.trim()); if (m && m[1]) list.push({ base: m[1].replace(/:hover/g, ""), t: st.transform, tr: st.translate, sc: st.scale, sh: shadow, op: st.opacity }); });
    } };
    // (never the builder's own edits: the live copies and the saved gs-edits.css. Its hover rules all start with
    // html:not([data-gs-ed-on]), so none matches while editing; on a big site 2026-12-06 that was 6,746 page searches, ~0.8 s
    // of every page switch on a laptop)
    [...doc.styleSheets].forEach((ss) => { try { const n = ss.ownerNode; if (n && (/^gs-ed-(live|fx|hovmirror)$/.test(n.id || "") || (n.tagName === "LINK" && /(^|\/)gs-edits\.css(\?|$)/.test(n.getAttribute("href") || "")))) return; walk(ss.cssRules); } catch (x) {} });
    DFX.hover = { doc, list }; return list;
  }
  // which elements a design :hover rule moves, found once per page state (one querySelectorAll per rule) instead of testing
  // every hover rule against every Layers row on every click (2026-11-20 "the builder feels laggy": ~25 ms a click on a big
  // page). Marked stale by any change to the page's elements or classes; the builder's own marks (data-gs-ed-…) don't count.
  let HIX = null;
  function hoverIndex() {
    if (HIX && HIX.doc === doc && HIX.list === hoverRules() && !HIX.stale) return HIX.map;
    const map = new Map(), list = hoverRules();
    for (const r of list) { try { doc.querySelectorAll(r.base).forEach((x) => { if (!map.has(x)) map.set(x, r); }); } catch (x) {} }
    if (!HIX || HIX.doc !== doc) {
      try { HIX && HIX.mo && HIX.mo.disconnect(); } catch (x) {}
      const mo = new MutationObserver(() => { if (HIX) HIX.stale = true; });
      try { mo.observe(doc, { subtree: true, childList: true, attributes: true, attributeFilter: ["class", "id", "data-gs-id"] }); } catch (x) {}
      HIX = { doc, mo };
    }
    Object.assign(HIX, { list, map, stale: false });
    return map;
  }
  function hoverLabel(r) {
    const t = (r.t || "") + " " + (r.tr || "") + " " + (r.sc || ""), y = /translateY\(\s*(-?[\d.]+)/.exec(t) || /translate(?:3d)?\([^,]+,\s*(-?[\d.]+)/.exec(t) || /^\s*\S+\s+(-?[\d.]+)px/.exec(r.tr || "");
    const s = /scale\(\s*([\d.]+)/.exec(t) || /^([\d.]+)/.exec((r.sc || "").trim());
    if (y && +y[1] < 0) return "Lift"; if (s && +s[1] > 1) return "Grow"; if (s && +s[1] < 1) return "Shrink"; if (r.sh) return "Glow"; if (r.op) return "Dim"; return "Move";
  }
  E.designOf = (el) => {
    if (!doc || !el || el.nodeType !== 1) return null;
    const id = el.getAttribute("data-gs-id"), v = (DFX.page === E.page && ((id && DFX.ids[id]) || DFX.paths[pathOf(el)])) || null;
    let hover = null; try { const r = hoverIndex().get(el); if (r) hover = hoverLabel(r); } catch (x) {}
    const off = el.hasAttribute("data-gs-dm");
    if (!v && !hover && !off) return null;
    return { in: v && v.in || (off ? el.getAttribute("data-gs-dm") : ""), loop: v && v.loop || "", hover, engine: v && v.engine || (off ? "m" : ""), kind: v && v.kind || "", off,
      canOff: off || !!(v && v.in && (v.engine === "m" || v.engine === "aos")) };
  };
  // turn the design's own entrance off (and back on): the motion engine skips data-m="none" / data-m-off; AOS loses data-aos
  E.designAppear = (el, on) => {
    if (!el) return;
    if (!on) {
      const d = E.designOf(el) || {}; el.setAttribute("data-gs-dm", d.in || "Design");
      if (el.hasAttribute("data-aos")) { el.setAttribute("data-gs-aos", el.getAttribute("data-aos")); el.removeAttribute("data-aos"); }
      // headings are split into rising words by the engine, which only skips data-m-off (it ignores data-m="none"; bug 2026-11-09)
      else if (d.kind === "stagger" || d.kind === "split" || /^H[1-6]$/.test(el.tagName)) el.setAttribute("data-m-off", "");
      else el.setAttribute("data-m", "none");
    } else {
      el.removeAttribute("data-gs-dm");
      if (el.hasAttribute("data-gs-aos")) { el.setAttribute("data-aos", el.getAttribute("data-gs-aos")); el.removeAttribute("data-gs-aos"); }
      el.removeAttribute("data-m-off"); if (el.getAttribute("data-m") === "none") el.removeAttribute("data-m");
      // read the design's animation again once saved, so picking another one right after still switches it off
      clearTimeout(DFX.idle); DFX.idle = setTimeout(scanDesign, 1500);
    }
    save();
  };
  // sample content on this page (the AI's stand-ins for reviews, team…; 2026-10-25): a small bar says so, with
  // Show (scrolls to the first) and Edit in CMS
  // closed once = stays closed on this page (2026-10-31: "it comes back every time I reload"), until the number of
  // samples changes; Publish still asks about them. Kept in this browser only (a convenience, never needed to work)
  const barKey = (kind) => "gsw_bar_" + kind + ":" + ((GS.ws && GS.ws.id) || "") + "/" + (GS.site || "") + "/" + E.page;
  const barClosed = (kind, n) => { try { return localStorage.getItem(barKey(kind)) === String(n); } catch (x) { return false; } };
  const barClose = (kind, n) => { try { localStorage.setItem(barKey(kind), String(n)); } catch (x) {} };
  function sampleBar() {
    const old = $("sampleBar"); if (old) old.remove();
    if (!doc || E.live) return;
    const els = [...doc.querySelectorAll("[data-gs-sample]")]; if (!els.length) return itemBar();
    if (barClosed("sample", els.length)) return;
    const gen = els.map((x) => (x.getAttribute("data-gs-generated") || "").split(":")[0]).filter(Boolean);
    const bar = document.createElement("div"); bar.id = "sampleBar"; bar.className = "samplebar"; bar.setAttribute("role", "status");
    bar.innerHTML = `<span class="sb-dot"></span><span class="sb-short">${els.length} sample${els.length === 1 ? "" : "s"}</span><span class="sb-t"><b>${els.length} sample item${els.length === 1 ? "" : "s"} on this page.</b><i class="sb-more"> Replace ${els.length === 1 ? "it" : "them"} with real content before you publish.</i></span>
      <span class="sb-acts"><button type="button" data-sb="show">Show</button>${gen.length ? `<button type="button" data-sb="cms">Edit in CMS</button>` : ""}<button type="button" class="sb-x" data-sb="x" aria-label="Hide">×</button></span>`;
    $("frameWrap").appendChild(bar);
    let k = 0;
    bar.querySelector('[data-sb="show"]').onclick = () => { const el = els[k++ % els.length]; if (el && el.isConnected) { reveal(el, "center", true); E.select && E.select(el); } };
    const c = bar.querySelector('[data-sb="cms"]'); if (c) c.onclick = () => { if (window.CMS && CMS.open) CMS.open(gen[0]); else $("tCms") && $("tCms").click(); };
    bar.querySelector('[data-sb="x"]').onclick = () => { barClose("sample", els.length); bar.remove(); };
    setTimeout(() => bar.classList.add("sb-mini"), 4000);
  }
  // a CMS item's own page (an imported blog post / service; 2026-10-30): its layout is every item's
  function itemBar() {
    const of = doc.documentElement.getAttribute("data-gs-item-of"); if (!of || barClosed("item", 1)) return;
    const label = doc.documentElement.getAttribute("data-gs-item-label") || "CMS";
    const bar = document.createElement("div"); bar.id = "sampleBar"; bar.className = "samplebar itembar"; bar.setAttribute("role", "status");
    bar.title = "Layout changes apply to all of them. Words and photos are this item's.";
    // the item switcher (2026-11-17, like Framer's item menu over a detail page): see the design with any item
    const [coll, slug] = of.split(":"), mine = Object.entries((E.files && E.files.items) || {}).filter(([, g]) => g[0] === coll).map(([pg]) => pg);
    bar.innerHTML = `<span class="sb-dot"></span><span class="sb-short">CMS item</span><span class="sb-t"><b>${esc(label)} item page.</b><i class="sb-more"> Design changes apply to every item. Words and photos are this item's.</i></span>
      <span class="sb-acts">${mine.length > 1 ? `<button type="button" class="sb-items" data-sb="items" aria-haspopup="listbox" title="See this design with another item"><span>${esc(pickName(E.page))}</span><svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><path d="M18 9s-4.4 6-6 6-6-6-6-6"/></svg></button>` : ""}
      <button type="button" data-sb="ai" title="The AI designs this page for every item, in your site's style">Design with AI</button><button type="button" data-sb="cms">Edit in CMS</button><button type="button" class="sb-x" data-sb="x" aria-label="Hide">×</button></span>`;
    $("frameWrap").appendChild(bar);
    const titles = {};
    const tOf = (pg) => titles[pg] || pickName(pg);
    cmsLoad().then((all) => { const c = (all || {})[coll]; if (!c || !c.path) return;
      const tf = (c.fields || []).find((f) => /^(title|name|heading)$/.test(f.name)) || (c.fields || []).find((f) => (f.type || "text") === "text");
      (c.items || []).forEach((it) => { if (it.slug) titles[c.path.replace("{slug}", it.slug)] = String((tf && it[tf.name]) || it.slug); });
      const sp = bar.querySelector(".sb-items span"); if (sp) sp.textContent = tOf(E.page); });
    const ib = bar.querySelector('[data-sb="items"]');
    if (ib) ib.onclick = (e) => { e.stopPropagation();
      const old = $("sbItems"); if (old) { old.remove(); return; }
      const m = document.createElement("div"); m.id = "sbItems"; m.className = "menu sbitems"; m.setAttribute("role", "listbox");
      m.innerHTML = `<p class="lm-g">See the design with</p>` + mine.map((pg) => `<button type="button" role="option" data-pg="${esc(pg)}" class="${pg === E.page ? "on" : ""}" aria-selected="${pg === E.page}"><span>${esc(tOf(pg))}</span></button>`).join("");
      document.body.appendChild(m); const r = ib.getBoundingClientRect();
      m.style.top = r.bottom + 6 + "px"; m.style.left = Math.max(8, Math.min(r.left, innerWidth - m.offsetWidth - 8)) + "px";
      const off = (ev) => { if (!m.contains(ev.target)) { m.remove(); document.removeEventListener("pointerdown", off, true); } };
      document.addEventListener("pointerdown", off, true);
      m.onclick = (ev) => { const b = ev.target.closest("[data-pg]"); if (!b) return; m.remove(); document.removeEventListener("pointerdown", off, true);
        if (b.dataset.pg !== E.page) { $("pgSel").value = b.dataset.pg; $("pgSel").dispatchEvent(new Event("change")); } };
    };
    bar.querySelector('[data-sb="ai"]').onclick = () => {
      if (window.setPanel) setPanel("chat"); document.body.classList.remove("chat-folded");
      window.sendMsg && sendMsg(`Design the item page of my "${label}" CMS collection (cms/${coll}) in my site's style: this page is the one design every item's page uses. Keep each part tied to the item's CMS fields (data-gs-field), keep the Previous / Next item links, and don't change the items themselves.`);
    };
    bar.querySelector('[data-sb="cms"]').onclick = () => { if (window.CMS && CMS.open) CMS.open(coll + ":" + slug); else $("tCms") && $("tCms").click(); };
    bar.querySelector('[data-sb="x"]').onclick = () => { barClose("item", 1); bar.remove(); };
    setTimeout(() => bar.classList.add("sb-mini"), 4000);      // on a phone or tablet frame it then folds into a small chip (app.css)
  }
  E.sampleBar = () => sampleBar();
  // load the page (or wait for the load already asked for) until its document is really in, not a fixed pause
  E.loaded = (reload) => new Promise((res) => {
    if (reload) E.load();
    const want = E._loadSeq || 0, t0 = Date.now();
    const iv = setInterval(() => { if ((E.attachedSeq || 0) >= want || Date.now() - t0 > 12000) { clearInterval(iv); res(); } }, 80);
  });
  E.doc = () => doc;
  // the design's own hover rules (".btn--ink:hover { background: … }") copied for the editor's "show hover" look, so the
  // panel's Hover tab shows and edits the real hover, not the regular look (2026-10-27: "I cannot see the existing
  // hover settings"). Editor-only: gs-ed-* styles never reach the saved page.
  // (builder speed 2026-12-02: a stylesheet's hover rules are read once per tab — by its versioned address, or its own text —
  // not again on every page open; a page's sheets are mostly the same ones)
  const HMC = new Map();
  const hmKey = (sh) => { if (sh.href) return /\/_v\/|[?&]v=/.test(sh.href) ? "h:" + sh.href : null;
    const t = sh.ownerNode && sh.ownerNode.textContent; if (t == null) return null; let h = 0; for (let i = 0; i < t.length; i++) h = (h * 31 + t.charCodeAt(i)) | 0; return "t:" + t.length + ":" + h; };
  function hoverMirror(d) {
    let out = [];
    const walk = (rules, wrap) => {
      for (const r of rules) {
        if (out.length > 600) return;
        if (r.cssRules && !r.selectorText) {          // the at-rules a design's hover can sit in; any other kind is skipped
          const k = r.constructor && r.constructor.name;
          const w = k === "CSSMediaRule" ? "@media " + r.media.mediaText : k === "CSSSupportsRule" ? "@supports " + r.conditionText
            : k === "CSSContainerRule" ? "@container " + r.conditionText : k === "CSSLayerBlockRule" ? "@layer " + (r.name || "") : null;
          if (w && !wrap) walk(r.cssRules, w);
        } else if (r.selectorText && /:hover\b/.test(r.selectorText) && r.style && r.style.length) {
          const sel = r.selectorText.split(",").filter((s) => /:hover\b/.test(s)).map((s) => s.replace(/:hover\b/g, "[data-gs-ed-hp]")).join(",");
          if (sel) out.push((wrap ? wrap + "{" : "") + sel + "{" + r.style.cssText + "}" + (wrap ? "}" : ""));
        }
      }
    };
    const all = [];
    for (const sh of d.styleSheets) {
      if (all.length > 600) break;
      if (sh.ownerNode && /^gs-ed-/.test(sh.ownerNode.id || "")) continue;
      const k = hmKey(sh); if (k && HMC.has(k)) { all.push(...HMC.get(k)); continue; }
      out = [];
      try { walk(sh.cssRules, null); } catch (e) { continue; }        // a font service's sheet can't be read: nothing to copy there
      if (k) { if (HMC.size > 200) HMC.clear(); HMC.set(k, out); }
      all.push(...out);
    }
    out = all.slice(0, 601);
    let m = d.getElementById("gs-ed-hovmirror");
    if (!m) { m = d.createElement("style"); m.id = "gs-ed-hovmirror"; }
    m.textContent = out.join("\n"); d.head.appendChild(m);        // last in <head>: the site's own stylesheets come before it
  }
  // inside a layer that is closed on purpose: an overlay (fixed / absolute) that is faded out or hidden, or marked hidden
  function inClosedLayer(el) {
    const w = el.ownerDocument.defaultView;
    for (let p = el.parentElement; p && p !== el.ownerDocument.body; p = p.parentElement) {
      if (p.getAttribute("aria-hidden") === "true" || p.hasAttribute("inert")) return true;
      const c = w.getComputedStyle(p);
      if ((c.opacity === "0" || c.visibility === "hidden") && /^(absolute|fixed)$/.test(c.position)) return true;
    }
    return false;
  }
  // a slide / tab pane that is not the one on show: a sibling of the same kind (same tag, a shared class) sits in the SAME place
  // (stacked) and is on screen by the site's own CSS, and this one is marked hidden for screen readers, or the shown one
  // carries an "on" class this one lacks. Its site shows one at a time, so un-hiding it draws every slide over the others
  // (video tutorial 2026-12-03: Vardo "Every journey has a story", the 3 quotes on top of each other). Scroll-in effects
  // never match: their items sit side by side, not on top of each other (review: a reveal script's "is-visible" cards).
  // The owner switches slides in the right panel ("Slides", scanStates).
  const ON_CLASS = /^(is-|)(on|active|current|selected|show|shown|visible|open)$/;
  function offSlide(el) {
    const p = el.parentElement; if (!p || p.children.length < 2 || p.children.length > 40 || !el.classList.length) return false;   // a long list is no slider
    const w = el.ownerDocument.defaultView, mine = [...el.classList], hid = el.getAttribute("aria-hidden") === "true";
    let r = null;
    for (const s of p.children) {
      if (s === el || s.tagName !== el.tagName || s.hasAttribute("data-gs-ed-style")) continue;   // one the editor forced open is not "on show"
      if (!mine.some((c) => s.classList.contains(c))) continue;
      if (!(hid && s.getAttribute("aria-hidden") !== "true") && ![...s.classList].some((k) => ON_CLASS.test(k) && !el.classList.contains(k))) continue;
      const c = w.getComputedStyle(s); if (c.opacity === "0" || c.visibility === "hidden" || c.display === "none") continue;
      r = r || el.getBoundingClientRect(); const q = s.getBoundingClientRect();
      const ix = Math.min(r.right, q.right) - Math.max(r.left, q.left), iy = Math.min(r.bottom, q.bottom) - Math.max(r.top, q.top);
      const small = Math.min(r.width * r.height, q.width * q.height);
      if (small > 0 && ix > 0 && iy > 0 && ix * iy >= small * 0.5) return true;          // stacked in one place: a slide set
    }
    return false;
  }
  // el or a parent of it is a slide not on show (a part inside one inherits its "hidden" and would be shown on its own)
  function inOffSlide(el, memo) {
    const w = el.ownerDocument.defaultView;
    for (let p = el; p && p !== el.ownerDocument.body; p = p.parentElement) {
      if (memo.has(p)) { if (memo.get(p)) return true; continue; }
      const c = w.getComputedStyle(p), off = (c.opacity === "0" || c.visibility === "hidden") && offSlide(p);
      memo.set(p, off); if (off) { p.setAttribute("data-gs-ed-offslide", ""); return true; }    // editor-only mark (never saved): the Slides switch
    }
    return false;
  }
  function unhideIn(list) {
    const memo = new Map();
    list.forEach((el) => {
      const cs = el.ownerDocument.defaultView.getComputedStyle(el);
      if (/^(INPUT|SELECT|TEXTAREA|OPTION)$/.test(el.tagName) || /^(absolute|fixed)$/.test(cs.position)) return;   // (absolute fade slides were never shown here: they stay as they are)
      if (!(cs.opacity === "0" || cs.visibility === "hidden")) return;     // shown already: nothing to do (checked first: the walk up below is the slow part)
      if (inOffSlide(el, memo)) return;   // a slide that is not on show (or a part of one): the site shows one at a time
      if (inClosedLayer(el)) return;      // a closed phone menu / dropdown / pop-up: its links stay hidden, or they catch clicks over the page (2026-10-31)
      {
        el.setAttribute("data-gs-ed-style", el.getAttribute("style") || "");
        el.style.setProperty("opacity", "1", "important"); el.style.setProperty("visibility", "visible", "important");
        el.style.setProperty("transform", "none", "important");
      }
    });
  }
  function attach(pg) {
    doc = $("site").contentDocument; docPage = doc ? (pg || E.page) : null; if (!doc) return;
    if (window.Collab) Collab.attached(doc, docPage);          // a shared site: the version this page was loaded at
    cmsWatch(true);
    setTimeout(() => E.pubWarm && E.pubWarm(), 2500);          // Publish opens from memory (warmed quietly once a site is open)
    E.attachedSeq = E._loadSeq;                 // E.loaded() waits for this: the page on screen is the one asked for
    DFX.hover = null; clearTimeout(DFX.idle); DFX.idle = setTimeout(scanDesign, 1200);
    // the component library: this site's copy from the last page is used at once and asked for again in the background; the
    // copies are marked "as opened" again only when the library really changed and nothing was edited meanwhile (builder
    // speed 2026-12-02: every switch waited for this request before the components were ready)
    E.libV = Date.now();
    { const d0 = doc, libReady = () => {
        if (window.CompSync && doc) CompSync.reset(doc);          // copies of a component as opened: unchanged (compsync.js; needs the library: buttons stay out)
        if (E.pendingComp && doc) { const el = doc.querySelector(`[data-gs-part="${CSS.escape(E.pendingComp)}"][data-gs-main]`) || doc.querySelector(`[data-gs-part="${CSS.escape(E.pendingComp)}"]`); E.pendingComp = null; if (el) { reveal(el, "center"); setTimeout(() => E.select(el), 150); } }
      };
      if (E._libSite && E._libSite === GS.site && Array.isArray(E.lib)) {
        const sig = JSON.stringify(E.lib); libReady();
        E.loadLib().then(() => { if (doc !== d0 || JSON.stringify(E.lib) === sig || !window.CompSync) return;
          if (!E.dirty && !CompSync.editing && !pgSaving.has(pk(docPage))) CompSync.reset(doc); else E._libResetDue = doc; });     // edits waiting: after their save
      } else E.loadLib().then(() => { if (doc === d0) libReady(); });
    }
    E.namedOnce = false; secKind = new WeakMap();
    setTimeout(sampleBar, 300);
    doc.addEventListener("input", (e) => {             // typed over on the page: the owner's own words now, not a sample
      const sm = e.target && e.target.closest && e.target.closest("[data-gs-sample]");
      if (sm && !sm.hasAttribute("data-gs-generated")) { sm.removeAttribute("data-gs-sample"); sampleBar(); }
    }, true);
    doc.addEventListener("pointerdown", () => E.pubOutside && E.pubOutside(null), true);    // a click on the page closes Publish
    doc.addEventListener("focusin", () => window.gsShellFix && window.gsShellFix(), true);   // typing in the page never slides the builder (app.js)
    doc.addEventListener("input", () => window.gsShellFix && window.gsShellFix(), true);
    doc.documentElement.setAttribute("data-gs-ed-on", "");     // effects: hover / press stay still while editing (motion.js)
    const st = doc.createElement("style"); st.id = "gs-ed-style";
    st.textContent = `*{animation:none!important;transition:none!important;scroll-behavior:auto!important}
      body,body *{cursor:default!important}
      [data-gs-ed-sel]:is(h1,h2,h3,h4,h5,h6,p,li,blockquote,figcaption,label,span,em,strong,b,i,small,a,button,td,th,dt,dd){cursor:text!important}
      [contenteditable=true]{outline:none!important;cursor:text!important}
      [data-gs-ed-sel][data-gs-group]>*{outline:1.5px dashed #3b82f6!important;outline-offset:2px!important}
      [data-gs-ed-imgdrop]{outline:3px solid #2f6bff!important;outline-offset:-3px!important;filter:brightness(.92)}
      [contenteditable=true] *{cursor:text!important}
      [data-gs-ed-draw],[data-gs-ed-draw] *{cursor:crosshair!important}
      #gs-ed-rsz [data-gs-rz=e],#gs-ed-rsz [data-gs-rz=w]{cursor:ew-resize!important}#gs-ed-rsz [data-gs-rz=n],#gs-ed-rsz [data-gs-rz=s]{cursor:ns-resize!important}#gs-ed-rsz [data-gs-rz=ne],#gs-ed-rsz [data-gs-rz=sw]{cursor:nesw-resize!important}#gs-ed-rsz [data-gs-rz=nw],#gs-ed-rsz [data-gs-rz=se]{cursor:nwse-resize!important}#gs-ed-grad [data-gs-gk]{cursor:grab!important}
      [data-gs-ed-flash]{outline:2px solid #3b82f6!important;outline-offset:-2px;box-shadow:inset 0 0 0 9999px rgba(59,130,246,.06)!important;transition:outline-color 1.2s,box-shadow 1.2s!important}
      ::highlight(gs-word){background-color:rgba(59,130,246,.32)}
      [data-gs-ed-sel][data-gs-ed-word="hl"]{outline:none!important}
      [data-gs-ed-sel][data-gs-ed-word=""],[data-gs-ed-sel][data-gs-ed-word=""] *{outline:none!important;box-shadow:none!important;background:#3b82f6!important;background-clip:border-box!important;-webkit-background-clip:border-box!important;color:#fff!important;-webkit-text-fill-color:#fff!important;border-radius:3px}
      [data-gs-ed-sel][data-gs-ed-word=""] *{background:none!important}
      [data-gs-ed-hidepanel]{display:none!important}
      [data-gs-ed-slideon]{opacity:1!important;visibility:visible!important;transform:none!important}
      [data-gs-ed-slideoff]{opacity:0!important;visibility:hidden!important;pointer-events:none!important}
      [data-gs-ed-offslide]:not([data-gs-ed-slideon]){pointer-events:none!important}
      html[data-gs-ed-quiet] #gs-ed-rsz,html[data-gs-ed-quiet] [data-gs-ed-sel]{outline-color:transparent!important}
      html[data-gs-ed-quiet] #gs-ed-rsz{opacity:0!important}
      [data-gs-ed-busy]{pointer-events:none!important}
      [data-gs-sample]{outline:1.5px dashed rgba(245,158,11,.85)!important;outline-offset:2px}`;
    doc.head.appendChild(st);
    hoverMirror(doc);
    themeScroll(doc); applyZoom(doc); geoWatch();
    doc.addEventListener("wheel", zoomWheel, { passive: false, capture: true }); doc.addEventListener("keydown", zoomKeys, true);
    // content hidden until a script reveals it (scroll animations) — show it while editing, put it back on save
    // Never form controls or layers laid over something (a transparent radio covering a boat card, a hover photo): those are
    // hidden on purpose (Tidewell 2026-10-22: the booking cards showed giant radio circles in Edit).
    unhideIn(doc.querySelectorAll("body *"));
    doc.addEventListener("mouseover", over, true);
    doc.addEventListener("mousemove", gapMove, true);
    doc.addEventListener("scroll", () => gapHide(), true);
    doc.addEventListener("click", click, true);
    doc.addEventListener("click", (e) => setTimeout(() => { E.soloPick && E.soloPick(E.cur()); if (e.isTrusted) E.showDesign(); }, 0), true);   // small screens; a pick shows its settings
    doc.addEventListener("pointerdown", (e) => window.Draw && Draw.down(e), true);   // Text / Shape tools and resize handles first (shapes.js)
    doc.addEventListener("pointerdown", (e) => window.Free && Free.down(e), true);   // free move / box select first (it stops the reorder drag)
    doc.addEventListener("pointerdown", mvDown, true);
    doc.addEventListener("pointerdown", (e) => { downInText = !!(active && e.target && active.contains(e.target)); }, true);   // after mvDown: it may start the typing
    doc.addEventListener("dragstart", (e) => { if (E.mode === "edit" && !active) e.preventDefault(); }, true);   // a photo or link is moved by our drag, not the browser's
    doc.addEventListener("pointermove", (e) => window.Draw && Draw.move(e), true);
    doc.addEventListener("pointermove", (e) => window.Free && Free.move(e), true);
    doc.addEventListener("pointermove", mvMove, true);
    doc.addEventListener("pointermove", (e) => { const fr = $("site").getBoundingClientRect(); padHot(e.clientX * zf() + fr.left, e.clientY * zf() + fr.top); }, true);
    doc.documentElement.addEventListener("mouseleave", () => padHot(-9, -9));
    // the pointer left the page (onto the canvas, a panel or the toolbar): its hover box goes too (2026-11-10: "when I
    // click or hover outside of the design, the blue lines stay there")
    const hoverOff = () => { if (!doc) return; doc.querySelectorAll("[data-gs-ed-hover]").forEach((x) => x.removeAttribute("data-gs-ed-hover")); hoverSec = null; };
    doc.documentElement.addEventListener("mouseleave", hoverOff);
    doc.defaultView.addEventListener("blur", hoverOff);
    if (!$("site")._hoverOff) { $("site")._hoverOff = true; $("site").addEventListener("mouseleave", () => { try { hoverOff(); } catch (x) {} }); }
    doc.addEventListener("pointerup", (e) => window.Draw && Draw.up(e), true);
    doc.addEventListener("pointerup", (e) => window.Free && Free.up(e), true);
    doc.addEventListener("pointerup", (e) => mvEnd(true), true);
    doc.addEventListener("pointercancel", () => mvEnd(false), true);         // the browser took the pointer: put it back, no copy left
    doc.addEventListener("dblclick", dblclick, true);
    doc.addEventListener("keydown", (e) => window.Draw && Draw.key(e), true);       // T R O L, and Esc lets go of a tool
    doc.addEventListener("keydown", delKey, true);
    doc.addEventListener("keydown", dupKey, true); doc.addEventListener("keydown", compKey, true); E.wireImgDrop(doc);
    { const d0 = doc; let tries = 0; const ov = () => {         // faked overlaps are repaired once the page and its edits are in (multi.js)
        if (doc !== d0 || ++tries > 40) return;
        if (!(window.Inspector && Inspector.editsIn) || E.mode !== "edit" || (window.Collab && Collab.readOnly) || (window.GS && GS.busy)) return setTimeout(ov, 500);
        try { window.Multi && Multi.fixOverlaps && Multi.fixOverlaps(); } catch (x) { console.warn("overlaps", x); } };
      setTimeout(ov, 1500); }
    doc.addEventListener("keydown", clipKey, true);
    doc.addEventListener("contextmenu", (e) => {
      if (active && active.contains(e.target)) return;                 // typing: the browser's own menu (spelling)
      e.preventDefault();
      const mh = window.Multi && Multi.count() > 1 ? Multi.hit(e.target) : null;
      const cur = mh || (selEl && selEl.isConnected && selEl.hasAttribute("data-gs-ed-sel") && (selEl === e.target || selEl.contains(e.target)) ? selEl : pickFor(e.target, e.metaKey || e.ctrlKey));
      if (cur !== selEl && !mh) E.select(cur);
      const fr = $("site").getBoundingClientRect();
      ctxMenu(cur, fr.left + e.clientX * zf(), fr.top + e.clientY * zf());
    }, true);
    doc.addEventListener("pointerdown", (e) => { if (e.button !== 2) closeCtx(); }, true);
    doc.addEventListener("keydown", undoKey, true);
    doc.addEventListener("keydown", (e) => window.Multi && Multi.key(e), true);
    doc.addEventListener("keydown", (e) => window.Free && Free.key(e), true);
    if (window.Draw) Draw.sync();
    if (E.soloPick) setTimeout(() => { soloSync(); zoomFrame(); }, 0);    // small screens: one panel at a time, and Fit for this page                                       // the Text / Shape tools show for canvas accounts
    // Shift-click picks one more thing: it never selects the page's text on the way (2026-10-31 screenshot)
    doc.addEventListener("mousedown", (e) => { if (e.shiftKey && !active && window.Multi && Multi.on()) { e.preventDefault(); try { doc.getSelection().removeAllRanges(); } catch (x) {} } }, true);
    doc.addEventListener("keydown", (e) => {
      if (e.key !== "Escape") return;
      if (mv) return mvEnd(false);
      if (active) return stopEdit();
      if (window.Multi && Multi.count() > 1) { E.select(null); return; }  // several picked: Esc lets go of all of them
      const path = selEl && selEl.isConnected ? steps(pathTo(selEl)) : [];  // up one level (past see-through wrappers), then nothing
      E.select(path.length > 1 ? path[path.length - 2] : null);
    }, true);
    doc.addEventListener("scroll", hideBars, true);
    doc.defaultView.addEventListener("scroll", () => { placeBar(); hoverSec = null; $("sechip").hidden = true; }, true);
    scanStates();
    if (!$("layers").hidden) E.showLayers();
    if (window.Inspector) { Inspector.apply(); Inspector.show(null); }
    if (window.FormUI && FormUI.attach) { try { FormUI.attach(doc); } catch (e) {} }          // multi-step forms show step 1, not every step stacked
    if (window.SliderUI && SliderUI.attach && SliderUI.attach(doc)) setTimeout(() => E.markDirty && E.markDirty(), 400);
    if (window.GSInt && GSInt.sync(doc)) setTimeout(() => E.markDirty && E.markDirty(), 400);              // interactions: their script up to date   // sliders: their styles present
    if (window.FaqUI && FaqUI.attach && FaqUI.attach(doc)) setTimeout(() => E.markDirty && E.markDirty(), 400);         // FAQs (gsfaq.js): same
    if (window.VideoUI && VideoUI.attach && VideoUI.attach(doc)) setTimeout(() => E.markDirty && E.markDirty(), 400);     // videos (gsvideo.js): same
    if (window.BookingUI && BookingUI.attach && BookingUI.attach(doc)) setTimeout(() => E.markDirty && E.markDirty(), 400);   // booking calendars (gsbooking.js): same
    if (window.EmbedUI && EmbedUI.attach) { try { if (EmbedUI.attach(doc)) setTimeout(() => E.markDirty && E.markDirty(), 400); } catch (e) { console.warn("embed", e); } }   // Embed code: its sealed frames play here
    if (window.PopupUI && PopupUI.attach && PopupUI.attach(doc)) setTimeout(() => E.markDirty && E.markDirty(), 400);     // popups (gspopup.js): same
    if (window.TickerUI && TickerUI.attach && TickerUI.attach(doc)) setTimeout(() => E.markDirty && E.markDirty(), 400);   // tickers: watched, cleaned, their styles present   // copies saved by the old loop bug: removed and saved
    if (E.aiZone && E.aiZone.base && E.aiZone.base[E.page] == null) E.aiZone.base[E.page] = serialize();   // beside the AI: where this page starts
    if (E._afterAttach) { const f = E._afterAttach; E._afterAttach = null; setTimeout(f, 60); }
    // a fresh page: a fresh instant-Undo history, its "before" state once the style edits are in
    E.undoStack = []; E.base = null; E.lastChg = 0;
    Promise.resolve(window.Inspector && Inspector.loadEdits ? Inspector.loadEdits() : null).then(() => { if (doc) E.rebase(); }, () => {});
  }
  // the whole piece of text, not a styled part of it (2026-10-24: a word in a heading with a lighter first half
  // edited only that half, so selecting letters across it failed): inline formatting climbs to its heading / paragraph /
  // button / link — the way Framer edits a text block
  const INLINE = /^(SPAN|STRONG|EM|B|I|U|S|SMALL|MARK|CITE|Q|SUB|SUP|CODE|ABBR|TIME|BR)$/;
  // a button or link holding two or more separate bits of text (a tab: title + line; a card link: heading + text)
  function richCard(x) { return [...x.querySelectorAll("*")].filter((k) => [...k.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim())).length >= 2; }
  const textEl = (t) => {
    let el = t.closest && t.closest(TEXT);
    // (inside a button or link that holds a whole card — a tab's title and its line — a span set on its own line is its own
    // text, not part of the card; in a heading or paragraph a line-break span stays part of its text as before)
    const ownLine = (x) => { const box = x.parentElement && x.parentElement.closest("button, a"); return !!box && richCard(box) && !/^inline/.test(x.ownerDocument.defaultView.getComputedStyle(x).display); };
    while (el && INLINE.test(el.tagName) && el.parentElement && el.parentElement.closest(TEXT) && !el.hasAttribute("data-gs-field") && !ownLine(el)) {
      const up = el.parentElement.closest(TEXT);
      if (up.querySelector("div,section,ul,ol,img,picture,video,table") || up.matches("[data-gs-generated]")) break;
      // a button / link made of an icon and ONE label (a tab: icon + "Sorted for you"): the label is the text, so the icon is
      // never in the typing and a Space types (2026-11-12: "Why type spacing is not working here?")
      if (/^(BUTTON|A)$/.test(up.tagName) && el.parentElement === up && up.textContent.trim() === el.textContent.trim() && [...up.children].some((k) => k !== el && !k.textContent.trim())) break;
      el = up;
    }
    return el && el.textContent.trim() && !el.querySelector("div,section,ul,ol,img,picture,video,table") ? el : null;
  };
  const cmsItem = (t) => t.closest && t.closest("[data-gs-generated]");
  // a picked word or phrase is marked like selected text WITHOUT painting over it (2026-11-10, Mailzo: the old blue
  // paint hid the word's own highlight, and the Design panel read the paint — #3B82F6 / white — instead of its real look).
  // The CSS Highlight API paints over the letters only; older browsers get the old paint (attribute value "").
  function wordMark(el) {
    try { const W = doc && doc.defaultView; if (!W || !W.CSS || !W.CSS.highlights || !W.Highlight) return false;
      W.CSS.highlights.delete("gs-word"); if (!el) return true;
      const r = doc.createRange(); r.selectNodeContents(el); W.CSS.highlights.set("gs-word", new W.Highlight(r)); return true; } catch (x) { return false; }
  }
  // Styled words (2026-11-10, Mailzo: "No catch." had a green highlighter the builder could not reach): a word or
  // phrase inside a heading / paragraph / button with a look of its own — a highlight or marker, an underline, gradient
  // letters, its own colour or font — is a layer of that text: it shows under it in Layers and a click picks it once its
  // text is picked (Cmd/Ctrl-click straight away). Double-click still types the whole text.
  const PART = /^(SPAN|STRONG|EM|B|I|U|S|SMALL|MARK|CITE|Q|SUB|SUP|CODE|ABBR|DEL|INS)$/;
  const PART_HOST = "h1,h2,h3,h4,h5,h6,p,blockquote,li,figcaption,label,button,a,dt,dd,td,th";
  function partLook(x) {
    try {
      const W = doc.defaultView, c = W.getComputedStyle(x), p = W.getComputedStyle(x.parentElement);
      const clear = (v) => !v || v === "transparent" || /rgba\([^)]*,\s*0\)$/.test(v);
      if (/text/.test(c.webkitBackgroundClip || c.backgroundClip || "") && c.backgroundImage !== "none") return "Gradient words";
      if (!clear(c.backgroundColor) || c.backgroundImage !== "none" || x.tagName === "MARK") return "Highlight";
      for (const w of ["::before", "::after"]) { const d = W.getComputedStyle(x, w);
        if (d.content && d.content !== "none" && d.content !== "normal" && (!clear(d.backgroundColor) || d.backgroundImage !== "none" || parseFloat(d.borderBottomWidth) > 0)) return "Marker"; }
      if ((c.textDecorationLine || "none") !== "none" && c.textDecorationLine !== p.textDecorationLine) return "Underline";
      if (parseFloat(c.borderBottomWidth) > 0 && c.borderBottomStyle !== "none") return "Underline";
      if (c.color !== p.color || c.fontStyle !== p.fontStyle || c.fontWeight !== p.fontWeight || c.fontFamily !== p.fontFamily || c.textTransform !== p.textTransform) return "Styled words";
    } catch (e) {}
    return "";
  }
  function styledParts(el) {
    if (!el || !el.matches || !doc || !el.matches(PART_HOST)) return [];
    return [...el.children].filter((x) => PART.test(x.tagName) && x.textContent.trim() && !x.querySelector("img,svg,video,picture,div") && !(x.id || "").startsWith("gs-ed-") && (x.hasAttribute("data-gs-words") || partLook(x)));
  }
  const partHost = (x) => x && x.parentElement && PART.test(x.tagName) && styledParts(x.parentElement).includes(x) ? x.parentElement : null;
  // the styled part under the click: inside the picked text, or a neighbour of the picked part
  const partAt = (t, cur) => { const host = cur && (styledParts(cur).length ? cur : partHost(cur)); return host ? styledParts(host).find((x) => x === t || x.contains(t)) || null : null; };
  E.styledParts = styledParts; E.partLook = partLook;
  // ---------- icons and small shapes inside a text (2026-11-11: "these are still not editable… AI generates these,
  // but we cannot update this kind of shapes or icons" — a tag's icon, a status dot): a text is one layer, so the click
  // always stopped at the text. Now a click on the icon or shape, with its text picked, picks it (⌘/Ctrl-click straight
  // away), and Layers lists them under their text. An icon gets the Icon panel (Change, colour, size); a shape is a Shape. ----------
  function shapeLike(x) {                        // an empty mark that shows: a dot, a bar, a ring, a small badge drawing
    if (!x || x.nodeType !== 1 || x.children.length || x.textContent.trim() || !/^(I|SPAN|B|EM|S|U|SMALL|MARK|DIV)$/.test(x.tagName)) return false;
    try {
      const r = x.getBoundingClientRect(); if (r.width < 2 || r.height < 2 || r.width > 240 || r.height > 240) return false;
      const cs = doc.defaultView.getComputedStyle(x);
      return !/rgba\(\d+,\s*\d+,\s*\d+,\s*0\)|transparent/.test(cs.backgroundColor) || cs.backgroundImage !== "none"
        || ["Top", "Right", "Bottom", "Left"].some((d) => parseFloat(cs["border" + d + "Width"]) > 0 && cs["border" + d + "Style"] !== "none") || cs.boxShadow !== "none"
        || cs.maskImage && cs.maskImage !== "none" || drawnBy(x);
    } catch (e) { return false; }
  }
  // drawn by its ::before / ::after (a FAQ's plus made of two bars, a chevron): the Decorations panel edits those
  function drawnBy(x) {
    const w = doc.defaultView;
    return ["::before", "::after"].some((p) => { const c = w.getComputedStyle(x, p);
      return c.content && c.content !== "none" && c.content !== "normal" && (!/rgba\(\d+,\s*\d+,\s*\d+,\s*0\)|transparent/.test(c.backgroundColor) || parseFloat(c.borderTopWidth) > 0 || parseFloat(c.borderLeftWidth) > 0 || c.content.replace(/["']/g, "").trim()); });
  }
  // an icon in its own little box (a tinted circle or square holding one icon or picture): the box is a layer too
  function iconBox(x) {
    // (or a small drawing made of shapes: a toggle switch's track and knob, a ring with a dot)
    if (!x || x.nodeType !== 1 || !x.children.length || x.children.length > 4 || x.textContent.trim() || /^(svg|a|button|label)$/i.test(x.tagName)) return false;
    const c = x.children[0]; if (![...x.children].every((k) => /^(svg|img)$/i.test(k.tagName) || shapeLike(k))) return false;
    try {
      const r = x.getBoundingClientRect(), rc = c.getBoundingClientRect(); if (r.width < 6 || r.height < 6 || r.width > 160 || r.height > 160) return false;
      const cs = doc.defaultView.getComputedStyle(x);
      return !/rgba\(\d+,\s*\d+,\s*\d+,\s*0\)|transparent/.test(cs.backgroundColor) || cs.backgroundImage !== "none" || cs.boxShadow !== "none"
        || ["Top", "Right", "Bottom", "Left"].some((d) => parseFloat(cs["border" + d + "Width"]) > 0 && cs["border" + d + "Style"] !== "none") || r.width > rc.width + 6;
    } catch (e) { return false; }
  }
  const smallImg = (x) => x && x.tagName === "IMG" && (() => { const r = x.getBoundingClientRect(); return r.width >= 4 && r.width <= 120 && r.height <= 120; })();
  // the icon, icon box, small picture or shape under the pointer: the outermost one (an icon box before its icon), or with
  // deep (⌘/Ctrl-click) the innermost
  function artOf(t, deep) {
    if (!t || t.nodeType !== 1 || !t.closest) return null;
    let s = t.closest("svg");
    if (s) { for (let up = s.parentElement && s.parentElement.closest("svg"); up; up = up.parentElement && up.parentElement.closest("svg")) s = up; }
    const inner = s || (smallImg(t) || shapeLike(t) ? t : null);
    if (inner) return !deep && iconBox(inner.parentElement) ? inner.parentElement : inner;
    return iconBox(t) ? t : null;
  }
  // the icons and shapes inside a text (its layers), in page order
  function artsIn(el) {
    if (!el || !el.querySelectorAll) return [];
    const out = [];
    el.querySelectorAll("svg, img, i, span, b, em, s, u, small, mark, div").forEach((x) => {
      if (x === el || (x.tagName.toLowerCase() === "svg" && x.parentElement && x.parentElement.closest("svg"))) return;
      if (x.closest("svg") && x.tagName.toLowerCase() !== "svg") return;
      if (iconBox(x)) { out.push(x); return; }
      if (iconBox(x.parentElement) && el.contains(x.parentElement) && x.parentElement !== el) return;   // shown inside its box
      if (x.tagName.toLowerCase() === "svg" ? x.getBoundingClientRect().width >= 4 : x.tagName === "IMG" ? smallImg(x) : shapeLike(x)) out.push(x);
    });
    return out.slice(0, 12);
  }
  const leafKids = (el) => [...styledParts(el), ...artsIn(el).filter((a) => !styledParts(el).some((p) => p.contains(a)))];
  E.artOf = artOf;
  // Click like Framer: the first click picks the whole section; with a section (or a group) picked, a click inside
  // goes one level deeper; a click elsewhere picks at the same level. Cmd/Ctrl-click goes straight to the
  // deepest thing; double-click types; Esc goes back up one level.
  function pathTo(t) {
    const sec = sectionOf(t); if (!sec) return [];
    const path = [sec]; let x = sec;
    for (let i = 0; i < 12 && !isLeaf(x) && (cmsOn() || !x.hasAttribute("data-gs-generated")); i++) {          // into a CMS item too (CMS editing on): its layers are the item design
      const next = kids(x).find((k) => k === t || k.contains(t)); if (!next) break;
      path.push(next); x = next;
    }
    return path;
  }
  // a wrapper nobody can see (Framer-style clicks skip it, the owner 2026-11-19): the same size as the layer it sits in, no fill,
  // border, shadow or words of its own, and nothing special (a component, stack, CMS item, link, block). Layers still shows it.
  function ghost(x, up) {
    if (!x || !up || isLeaf(x) || directText(x) || boxy(x)) return false;
    if (x.matches("a, button, form, label, [data-gs-user], [data-gs-part], [data-gs-stack], [data-gs-generated], [data-gs-collection], [data-gs-block], [data-gs-faq], [data-gs-slider], [data-gs-ticker], [data-gs-name]")) return false;
    const a = x.getBoundingClientRect(), b = up.getBoundingClientRect();
    return a.width > 0 && Math.abs(a.left - b.left) <= 1 && Math.abs(a.top - b.top) <= 1 && Math.abs(a.right - b.right) <= 1 && Math.abs(a.bottom - b.bottom) <= 1;
  }
  // the levels a click steps through: the section, then every layer you can see, down to the one under the cursor
  const steps = (path) => path.filter((x, i) => i === 0 || i === path.length - 1 || !ghost(x, path[i - 1]));
  // a picture that fills the box it sits in (a card's background photo): clicking it means the box, not the photo
  const coversNext = (leaf, nxt) => { if (!nxt || nxt === leaf) return false; const a = leaf.getBoundingClientRect(), b = nxt.getBoundingClientRect();
    return b.width * b.height > 0 && (a.width * a.height) / (b.width * b.height) > 0.9; };
  function pickFor(t, deep) {
    const path = pathTo(t);
    if (!path.length) return cmsItem(t) || (t.tagName === "IMG" ? t : null) || textEl(t) || t;
    const leaf = path[path.length - 1], art = artOf(t), inLeaf = !!(art && leaf !== art && leaf.contains(art) && !(cmsItem(art) && !cmsOn()));
    if (deep) return (!cmsOn() && cmsItem(t)) || (inLeaf ? artOf(t, true) : null) || partAt(t, leaf) || leaf;
    const cur = selEl && selEl.isConnected && selEl.hasAttribute("data-gs-ed-sel") ? selEl : null;
    if (inLeaf && cur && cur === art && art !== artOf(t, true)) return artOf(t, true);        // an icon box picked: its icon next
    if (inLeaf && cur && (cur === art || cur === leaf || (leaf.contains(cur) && cur.contains(art)))) return art;   // the text is picked: its icon / shape next
    const own = t.closest && t.closest("[data-gs-user]");             // a text or shape the customer added: one click picks it (Figma)
    // …but a ready block from the Blocks panel (FAQ, slider, ticker, form) works like the page's own boxes: once it is picked,
    // the next click goes inside it (a question, a slide), found in a real-use test 2026-11-08
    // …and so does anything else of theirs that holds layers: a whole section or a box the AI or Bilvo MCP added carries the
    // same mark (the owner 2026-11-19, on a site: "I cannot select inside element except the main section" — every click on the
    // product cards gave back the section). Only a single text or shape is picked in one click.
    const block = own && (own.matches("[data-gs-faq], [data-gs-slider], [data-gs-ticker], form, [data-gs-block]") || (!isLeaf(own) && kids(own).length > 0));
    if (own && path.includes(own) && !(block && cur && (cur === own || own.contains(cur)))) return own;
    if (!cur) return path[0];
    { const pt = partAt(t, cur); if (pt) return pt; }                  // the text is picked: a click on its styled words picks them
    const lv = steps(path); let i = lv.indexOf(cur);
    if (i < 0 && path.includes(cur)) { const nx = path.slice(path.indexOf(cur) + 1).find((x) => lv.includes(x)); return nx || cur; }   // picked in Layers: the next layer you can see
    // inside what's picked, a click on words picks those words at once, not one box-level at a time (2026-11-12: "I need
    // to click on multiple times to a text"); a click on them again then types
    // (QA report 2026-11-14 #6: "items inside AI cards need several clicks"): a picture, button or video too
    if (i >= 0 && i < lv.length - 1 && (leaf === textEl(t) || (isLeaf(leaf) && (leaf === t || leaf.contains(t)) && leaf.matches("img,picture,video,button,svg,[data-gs-video],[data-gs-embed],[data-gs-booking]") && !coversNext(leaf, path[path.length - 2])))) return leaf;
    if (i >= 0) return lv[Math.min(i + 1, lv.length - 1)];              // inside what's picked: one level in
    const curPath = steps(pathTo(cur));
    if (curPath[0] !== path[0]) return path[0];                         // another section: pick that section
    return lv[Math.min(curPath.length - 1, lv.length - 1)];             // same section: same level as before
  }
  function over(e) {
    doc.querySelectorAll("[data-gs-ed-hover]").forEach((x) => x.removeAttribute("data-gs-ed-hover"));
    const t = e.target; if (!t || t === doc.body) return;
    if (window.CompSync && CompSync.stageChrome && CompSync.stageChrome(t)) return;
    const el = pickFor(t, e.metaKey || e.ctrlKey);
    if (el && el !== hoverSec) { hoverSec = el; showSecChip(el); }
    if (el && el.getAttribute("contenteditable") !== "true") el.setAttribute("data-gs-ed-hover", "");
  }
  function topSection(t) { let el = t; while (el && el.parentElement && el.parentElement !== doc.body) el = el.parentElement; return el && el.parentElement === doc.body ? el : null; }
  // a click or press on the text that is already picked types right there (the cursor lands where it was, like Figma)
  function typeHere(e, t) {
    return !e.metaKey && !e.ctrlKey && !e.altKey && selEl && selEl.isConnected && selEl.contains(t) && textEl(t) && textEl(t) === selEl && pickFor(t, false) === selEl   // (a styled word inside is picked as before)
      && !(cmsItem(selEl) && (!cmsOn() || selEl.closest("[data-gs-field],[data-gs-count]"))) && !(selEl.closest && selEl.closest("[data-gs-block]"));
  }
  function typeAt(e) {
    const el = selEl; startEdit(el);
    try { const r = doc.caretRangeFromPoint && doc.caretRangeFromPoint(e.clientX, e.clientY); if (r && active && active.contains(r.startContainer)) { const sl = doc.getSelection(); sl.removeAllRanges(); sl.addRange(r); } } catch (x) {}
    const a_ = active; if (a_) showBar(a_, [["Ask AI", () => askAi(a_, false), { kind: "dark", icon: "ai" }]], textKind(a_));
  }
  let downInText = false;          // the press began inside the text being typed in (set on every press)
  function click(e) {
    const t = e.target;
    // a click the page's own script made (tabs that move on by themselves every few seconds) is never the customer picking:
    // it never ends the typing or changes what is picked, and in the editor it doesn't happen at all (the owner
    // 2026-11-12: "When I am trying to type here, it's auto leaving me from typing" — the auto tabs clicked the next tab)
    if (!e.isTrusted) { e.preventDefault(); e.stopPropagation(); return; }
    if (E.pickFor) { e.preventDefault(); e.stopPropagation(); const cb = E.pickFor; E.pickFor = null; return cb(t); }   // Interactions: "pick it on the page"
    // a press inside the text being typed in, let go outside it (selecting words, the hand drifts past the end — the owner
    // 2026-11-15 video): still typing, the words stay selected; it never picks the box around and so Delete never removes it
    if (active && downInText && !active.contains(t)) { downInText = false; e.preventDefault(); e.stopPropagation(); return; }
    if (active && active.contains(t)) {                            // typing inside the text being edited
      // …text inside a link or button (the logo's tagline, a button label): the click only moves the cursor, it never
      // follows the link (it reloaded the page and lost the typing — 2026-10-24)
      if (t.closest && t.closest("a[href], button, label, summary") || (active.closest && active.closest("a[href], button, label, summary"))) e.preventDefault();
      return;
    }
    if (Date.now() - (E.movedAt || 0) < 350) { e.preventDefault(); e.stopPropagation(); return; }   // the click that ends a drag
    e.preventDefault(); e.stopPropagation();
    stopEdit();
    if (window.CompSync && CompSync.stageClick && CompSync.stageClick(t)) return;   // the component screen's own frames, names, Add variant
    if (!t || t === doc.body || t === doc.documentElement) return E.select(null);
    const tab = t.closest && t.closest('[role="tab"]');
    if (tab) states.forEach((st) => { if (st.kind === "tabs") { const i = st.tabs.indexOf(tab); if (i >= 0 && i !== st.cur) st.set(i); } });
    if (e.shiftKey && window.Multi && Multi.on()) { Multi.add(pickFor(t, e.metaKey || e.ctrlKey)); showInLayers(); return; }   // several at once (canvas Phase 1)
    // a picture spot (Image tool) that is already picked: a click opens the picture box (2026-11-07)
    if (t.tagName === "IMG" && t.hasAttribute("data-gs-placeholder") && selEl === t && !e.metaKey && !e.ctrlKey) return replaceImg(t);
    // a click on a text that is already picked starts typing right there (2026-11-12: "To edit any text, I need to click
    // on multiple times to a text, that's confusing") — the cursor lands where the click was, like Figma and Framer
    if (typeHere(e, t)) { typeAt(e); return; }
    E.select(pickFor(t, e.metaKey || e.ctrlKey));
    showInLayers();
  }
  // a click on the page opens Layers at what was picked (2026-10-28), unless a message for the AI is being written
  // in the chat (they may be pointing at the thing to ask about) or the panel is a phone drawer
  function showInLayers() {
    if (E.live || !window.setPanel || matchMedia("(max-width: 900px)").matches) return;
    const inp = document.getElementById("input");
    if (inp && (inp.value.trim() || document.activeElement === inp) && !$("msgs").hidden) return;
    // closed by hand: it stays closed (2026-11-12: "if I close this panel, it shouldn't open again in my next click on
    // any layer … it's becoming very difficult to edit in small screens"); a rail tool or the open button brings it back
    if (document.body.classList.contains("chat-folded") && (window.BuilderView && BuilderView.get().folded)) return;
    if (document.body.classList.contains("chat-folded") && $("chatOpen")) $("chatOpen").click();
    if ($("layers").hidden) setPanel("layers");
    const r = $("layers").querySelector(".lrow.sel"); if (r) rowIntoView(r, !fromLayers());
  }
  // a CMS item's words are typed on the page too (2026-10-24): the field under the cursor is edited in place and saved
  // to that item in the CMS (every page that shows it updates); photos, links and dates stay in the CMS editor
  function cmsField(t) {
    const it = cmsItem(t), f = it && t.closest && t.closest("[data-gs-field]");
    if (!f || !it.contains(f) || /^(IMG|PICTURE|VIDEO|A|TIME)$/.test(f.tagName) || f.hasAttribute("data-gs-video") || !f.textContent.trim()) return null;
    const [coll, slug] = it.getAttribute("data-gs-generated").split(":");
    return { el: f, coll, slug, field: f.getAttribute("data-gs-field"), rich: !!f.querySelector("b,strong,i,em,a,br,p,li") };
  }
  // what is being typed in, as a designer names it (2026-10-24): H1–H6, P, ButtonText, Link, List item…
  function textKind(el) {
    const t = el.tagName, b = el.closest("button, [role=button], a");
    if (b && b.tagName !== "A") return "Button Text";
    if (b) {                    // a link that looks like a button: a fill or a border, and room around its words
      const cs = el.ownerDocument.defaultView.getComputedStyle(b);
      const filled = cs.backgroundColor !== "rgba(0, 0, 0, 0)" || parseFloat(cs.borderTopWidth) >= 1 || /\b(btn|button|cta)\b/i.test(b.className);
      if (filled && parseFloat(cs.paddingLeft) >= 8) return "Button Text";
    }
    if (/^H[1-6]$/.test(t)) return "Heading " + t[1];
    return { P: "Paragraph", LI: "List item", A: "Link", BLOCKQUOTE: "Quote", FIGCAPTION: "Caption", LABEL: "Label", TD: "Cell", TH: "Cell", SMALL: "Small text" }[t] || "Text";
  }
  // ---------- drag to move, on the page (2026-10-24: "super smooth like Figma or Framer") ----------
  // Press on what is selected and drag: it fades in place, a small tag with its name follows the cursor, and a line shows
  // exactly where it will land — between sections for a section, between its neighbours for anything inside one (side
  // by side in a row, above / below in a column). The page scrolls by itself near the edges. Drop: it glides into place.
  // Like Framer (2026-10-31): no click first — press on anything and drag moves what a click there would pick; inside
  // a section the item itself slides into its new spot as you drag (its neighbours move aside), into another box too, or
  // into an empty box. Sections keep the line (a tall section jumping around under the cursor is hard to follow).
  let mv = null;
  const isInline = (x) => { const d = doc.defaultView.getComputedStyle(x).display; return d === "inline" || d === "contents"; };
  function mvDown(e) {
    if (mv) mvEnd(false);                                  // a drag whose release was missed never leaves its copy or faded item behind
    if (E.mode !== "edit" || active || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey) return;
    let sel = selEl && selEl.isConnected && selEl.hasAttribute("data-gs-ed-sel") && selEl.contains(e.target) ? selEl : null;
    // a press INSIDE a picked box that has no neighbours to swap with (a stack alone in its section, like the Lifetime page's
    // column of text + button) moves what a click there picks, not the whole box (2026-11-24: "When I try to change
    // the position of the button using drag, it's jumping and creating duplicated buttons" - the whole stack was grabbed,
    // a shrunken copy of it, button and all, rode the cursor and the stack jumped into other sections). A picked card among
    // cards still moves as a whole, like Figma.
    if (sel && e.target !== sel && !mvMovable(sel)) { const p = pickFor(e.target, false); if (p && p !== sel && sel.contains(p)) sel = p; }
    // not picked yet: the same level as what is picked in this section (a card next to the picked card), else the item
    // under the cursor (dragItem) — a whole section moves only once it is picked itself
    if (!sel) { if (window.Multi && Multi.count() > 1) return; sel = pickFor(e.target, false); if (sel && topSections().includes(sel)) sel = dragItem(e.target); }
    if (sel && partHost(sel)) return;                      // styled words stay in their line of text (they are typed, not dragged)
    // a press on the text that is already picked starts typing there, so a drag selects words instead of moving the text
    // (2026-11-15: "clicking text starts moving it"). Text not picked yet still moves on a drag, like Framer.
    // (buttons and links still move on a drag: they are moved far more often than their words are selected)
    if (e.isTrusted && sel === selEl && typeHere(e, e.target) && !(sel.closest && sel.closest("a[href], button, [role=button]"))) { typeAt(e); return; }   // a real press only (like click)
    if (!sel || sel === doc.body || sel === doc.documentElement || !sel.isConnected || (cmsOn() ? sel.hasAttribute("data-gs-generated") : sel.closest("[data-gs-generated]")) || sel.closest("template")) return;   // CMS items keep the CMS's order
    mv = { el: sel, x: e.clientX, y: e.clientY, on: false, sec: topSections().includes(sel), id: e.pointerId };
  }
  // can this box change places with a neighbour? (another visible, in-flow layer beside it)
  function mvMovable(el) {
    const P = el.parentElement; if (!P || P === doc.body || topSections().includes(el)) return true;
    return [...P.children].some((x) => x !== el && !x.hasAttribute("data-gs-ed-clone") && !(x.id || "").startsWith("gs-ed-") && !/^(SCRIPT|STYLE|TEMPLATE)$/.test(x.tagName)
      && x.getClientRects().length && !/^(absolute|fixed)$/.test(doc.defaultView.getComputedStyle(x).position));
  }
  // what a press-and-drag grabs when nothing in its section is picked: the smallest layer that is one of a repeated set (a
  // card among cards, a button among buttons, a list item), so a chart or a line inside a card never gets pulled out of
  // it (2026-10-31 test); nothing repeated: the exact layer under the cursor (a heading, a photo)
  function dragItem(t) {
    const path = pathTo(t);
    const key = (x) => x.tagName + "." + ((x.classList && [...x.classList].find((c) => !/^gse-/.test(c))) || "");
    for (let i = path.length - 1; i >= 1; i--) {
      const x = path[i], p = x.parentElement;
      if (p && [...p.children].some((s) => s !== x && key(s) === key(x))) return x;
    }
    return path.length > 1 ? path[path.length - 1] : null;
  }
  // an empty box (a column, a card waiting for content) takes a drop inside it; never a photo box, an overlay or a decoration
  function emptyBox(t) {
    if (t.children.length || t.textContent.trim() || t.hasAttribute("aria-hidden") || !/^(DIV|SECTION|ARTICLE|ASIDE|LI|UL|OL|NAV|FIGURE|MAIN)$/.test(t.tagName)) return false;
    const cs = doc.defaultView.getComputedStyle(t), r = t.getBoundingClientRect();
    return !/^(absolute|fixed)$/.test(cs.position) && cs.backgroundImage === "none" && r.width >= 40 && r.height >= 24;
  }
  // the item itself goes to its new spot while dragging; what moved aside glides there (no flicker: one slide per 110 ms)
  function liveMove(tg, now) {
    const el = mv.el, ref = tg.el, C = mv.clone && mv.clone.el;
    if (tg.inside ? el.parentElement === ref : (tg.before ? ref.previousElementSibling : ref.nextElementSibling) === el) return;
    if (ref.closest("[id^='gs-ed-'], [data-gs-ed-clone]") || ref === doc.body) return;          // never into the builder's own frames
    if (!now && Date.now() - (mv.liveT || 0) < 110) return;
    const near = [...el.parentElement.children, ...(tg.inside ? [] : ref.parentElement.children), el].filter((x) => x !== C);
    const was = new Map(near.map((x) => [x, x.getBoundingClientRect()]));
    tg.inside ? ref.append(el) : tg.before ? ref.before(el) : ref.after(el);
    mv.liveT = Date.now(); mv.moved = true;
    was.forEach((r, x) => {
      const n = x.getBoundingClientRect(), dx = r.left - n.left, dy = r.top - n.top;
      if (Math.abs(dx) + Math.abs(dy) < 1) return;
      try { x.animate([{ transform: `translate(${dx}px, ${dy}px)` }, { transform: "none" }], { duration: 200, easing: "cubic-bezier(.2,.8,.2,1)" }); } catch (_) {}
    });
  }
  // the Blocks rules hold for dragging on the page too: no ticker, form or block inside a ticker; a ticker keeps at least one item
  function mvTarget(cx, cy) {
    const r = mvTarget0(cx, cy); if (!r || !mv.el || mv.sec) return r;
    const dest = r.inside ? r.el : r.el.parentElement, into = dest && dest.closest && dest.closest(".gs-mq-track, .gs-sl-track");
    if (into && (mv.el.matches(".gs-mq, .gs-tk, .gs-sl, form, [data-gs-ticker], [data-gs-slider], [data-gs-block]") || mv.el.querySelector(".gs-mq, .gs-tk, .gs-sl, form, [data-gs-block]"))) return null;
    const faq = dest && dest.hasAttribute && dest.hasAttribute("data-gs-faq") ? dest : null;           // a FAQ (gsfaq.js) holds only its questions
    if (faq && mv.el.tagName !== "DETAILS") return null;
    if (mv.el.tagName === "DETAILS" && mv.el.parentElement && mv.el.parentElement.hasAttribute("data-gs-faq") && faq !== mv.el.parentElement
        && mv.el.parentElement.querySelectorAll(":scope > details").length <= 1) return null;
    const own = mv.el.parentElement && mv.el.parentElement.matches(".gs-mq-track, .gs-sl-track") ? mv.el.parentElement : null;
    if (own && into !== own && ![...own.children].some((x) => x !== mv.el && !x.hasAttribute("data-gs-ed-clone") && !x.hasAttribute("data-gs-mq-copy"))) return null;
    return r;
  }
  // a card grid (or a wrapping row of cards): the dragged card's own box, or null (2026-11-15: a wide card dragged
  // across a 4-column grid jumped out of it over the gaps and back, jerky, and "it should automatically show the grids in
  // dotted border where I can move this card")
  function mvGrid() {
    const P = mv && !mv.sec && mv.el.parentElement; if (!P || P === doc.body || topSections().includes(P)) return null;
    if (P.matches(".gs-mq-track, .gs-sl-track, [data-gs-faq], [data-gs-generated]") || P.closest("[data-gs-generated], template")) return null;
    const cs = doc.defaultView.getComputedStyle(P);
    return /grid/.test(cs.display) || (/flex/.test(cs.display) && /wrap/.test(cs.flexWrap) && !/column/.test(cs.flexDirection)) ? P : null;
  }
  const mvKids = (P) => [...P.children].filter((x) => x !== mv.el && !x.hasAttribute("data-gs-ed-clone") && !(x.id || "").startsWith("gs-ed-") && !/^(SCRIPT|STYLE|TEMPLATE)$/.test(x.tagName) && x.getBoundingClientRect().width > 0);
  function mvTargetGrid(cx, cy, P) {
    const pr = P.getBoundingClientRect(), pad = 24;
    if (cx < pr.left - pad || cx > pr.right + pad || cy < pr.top - pad || cy > pr.bottom + pad) return undefined;   // left the grid: anywhere
    const own = mv.el.getBoundingClientRect();
    if (cx >= own.left && cx <= own.right && cy >= own.top && cy <= own.bottom) return null;         // over its own new spot: stay
    const kids = mvKids(P); if (!kids.length) return null;
    const dist = (r) => Math.hypot(Math.max(r.left - cx, 0, cx - r.right), Math.max(r.top - cy, 0, cy - r.bottom));
    let best = kids[0], bd = 1e9; kids.forEach((k) => { const d = dist(k.getBoundingClientRect()); if (d < bd) { bd = d; best = k; } });
    const r = best.getBoundingClientRect(), dx = (cx - r.left - r.width / 2) / r.width, dy = (cy - r.top - r.height / 2) / r.height;
    const row = [...P.children].some((k) => k !== best && Math.abs(k.getBoundingClientRect().top - r.top) < 4);
    return { el: best, before: row ? (Math.abs(dy) > Math.abs(dx) ? dy < 0 : dx < 0) : dy < 0, axis: row ? "x" : "y", r };
  }
  function mvSlots(tg) {                            // the grid's spots, dotted, while a card moves in it; where it lands, solid
    const P = mvGrid(); if (!P) { if (mv && mv.slots) mv.slots.hidden = true; return; }
    if (!mv.slots) { mv.slots = document.createElement("div"); mv.slots.className = "mv-slots"; $("stage").appendChild(mv.slots); }
    const fr = $("site").getBoundingClientRect(), st = $("stage").getBoundingClientRect(), z = zf(), x0 = fr.left - st.left, y0 = fr.top - st.top + $("stage").scrollTop;
    const box = (r, k) => `<i class="${k}" style="left:${x0 + r.left * z}px;top:${y0 + r.top * z}px;width:${r.width * z}px;height:${r.height * z}px"></i>`;
    mv.slots.hidden = false;
    mv.slots.innerHTML = mvKids(P).slice(0, 150).map((k) => box(k.getBoundingClientRect(), tg && tg.el === k ? "to" : "")).join("") + box(mv.el.getBoundingClientRect(), "me");
  }
  function mvTarget0(cx, cy) {
    { const G = mvGrid(); if (G) { const g = mvTargetGrid(cx, cy, G); if (g !== undefined) return g; } }
    // the page's own layer under the cursor, never the builder's (2026-11-24, "it's jumping and creating duplicated
    // buttons"): the picked box's resize frame (#gs-ed-rsz) lies over the page, so elementFromPoint gave one of its handles,
    // an "empty box" — the button was dropped INTO the selection frame, flicked to its corner and back into the stack on
    // every move, and a drop there lost it from the saved page (gs-ed-* is never saved)
    const t0 = (doc.elementsFromPoint(cx, cy) || []).find((x) => !(x.closest && x.closest("[id^='gs-ed-'], [data-gs-ed-clone], [data-gs-ed-busy]"))); if (!t0) return null;
    if (mv.sec) {
      const t = topSections().find((x) => x === t0 || x.contains(t0)); if (!t || t === mv.el) return null;
      const r = t.getBoundingClientRect(), before = cy < r.top + r.height / 2;
      return { el: t, before, axis: "y", r };
    }
    let t = t0;
    // over one of its neighbours: it lands beside that neighbour, never inside it (2026-10-31 test: a card dropped into the
    // list inside the next card); between neighbours or elsewhere: anywhere, into another box too
    if (!mv.sec) for (let x = t0; x && x !== doc.body; x = x.parentElement) if (x !== mv.el && x.parentElement === mv.el.parentElement && !isInline(x)) { t = x; break; }
    while (t && t !== doc.body && (isInline(t) || mv.el.contains(t) || t.contains(mv.el))) t = t.parentElement;
    // never inside a line of text (2026-10-24: a heading landed in the middle of a paragraph): a block inside a
    // paragraph, heading, link or button counts as that whole piece of text
    const TXT = "p,h1,h2,h3,h4,h5,h6,a,button,label,figcaption,blockquote,summary,dt,dd,caption,th,td";
    for (let up = t && t.parentElement && t.parentElement.closest(TXT); up && up !== doc.body; up = up.parentElement.closest(TXT)) { if (up.contains(mv.el)) break; t = up; if (!up.parentElement) break; }
    if (t && t.contains(mv.el)) return null;
    if (t && t.matches && t.matches(".gs-mq-track, [data-gs-ticker], .gs-sl-track, [data-gs-slider]")) {   // an item ticker (gsticker.js) or slider (gsslider.js): into its row
      const tr = t.matches(".gs-mq-track, .gs-sl-track") ? t : t.querySelector(":scope > .gs-mq-track, :scope > .gs-sl-track"), band = tr && tr.parentElement;
      if (tr) { const v = /^(up|down)$/.test(band.getAttribute("data-dir") || ""), its = [...tr.children].filter((x) => x !== mv.el && !x.hasAttribute("data-gs-ed-clone"));
        if (!its.length) return { el: tr, inside: true, axis: v ? "y" : "x", r: tr.getBoundingClientRect() };
        let best = its[0], bd = 1e9; its.forEach((x) => { const r = x.getBoundingClientRect(), d = v ? Math.abs((r.top + r.bottom) / 2 - cy) : Math.abs((r.left + r.right) / 2 - cx); if (d < bd) { bd = d; best = x; } });
        const r = best.getBoundingClientRect(); return { el: best, before: v ? cy < (r.top + r.bottom) / 2 : cx < (r.left + r.right) / 2, axis: v ? "y" : "x", r }; }
    }
    if (!t || t === doc.body || !t.parentElement || t.parentElement === doc.body || topSections().includes(t)) return null;   // stays inside a section
    if (t.closest("template") || (cmsOn() ? t.hasAttribute("data-gs-generated") || copyOf(t) !== copyOf(mv.el) : t.closest("[data-gs-generated]"))) return null;   // inside one CMS item only
    if (!mv.sec && emptyBox(t)) return { el: t, inside: true, axis: "y", r: t.getBoundingClientRect() };
    if (/^(UL|OL)$/.test(t.parentElement.tagName) !== (mv.el.tagName === "LI")) return null;   // a list holds list items only
    const pcs = doc.defaultView.getComputedStyle(t.parentElement), r = t.getBoundingClientRect();
    const row = (/flex/.test(pcs.display) && !/column/.test(pcs.flexDirection)) || (/grid/.test(pcs.display) && [...t.parentElement.children].some((k) => k !== t && Math.abs(k.getBoundingClientRect().top - r.top) < 4));
    // a grid goes by the nearest side (above a card in a two-column grid means above it, not to its right)
    const dx = (cx - r.left - r.width / 2) / r.width, dy = (cy - r.top - r.height / 2) / r.height, grid = /grid/.test(pcs.display);
    const before = grid ? (Math.abs(dy) > Math.abs(dx) ? dy < 0 : dx < 0) : row ? dx < 0 : dy < 0;
    return { el: t, before, axis: row ? "x" : "y", r };
  }
  function mvMove(e) {
    if (!mv) return;
    if (!mv.on) {
      if (Math.hypot(e.clientX - mv.x, e.clientY - mv.y) < 6) return;
      mv.on = true; stopEdit();
      if (mv.el !== selEl) E.select(mv.el);                                     // pressed without a click first: it is picked now
      hideBars();
      mv.home = { p: mv.el.parentElement, n: mv.el.nextElementSibling };       // where Esc puts it back
      const n0 = E.undoStack.length; E.markStep(); mv.step = E.undoStack.length > n0;   // the move is its own Undo step
      mv.op = mv.el.style.opacity; mv.pe = mv.el.style.pointerEvents;
      try { mv.el.setPointerCapture(mv.id); } catch (x) {}                       // moves keep coming, even fast ones
      mv.el.style.opacity = "0.35"; mv.el.style.pointerEvents = "none";          // see through it to what is underneath
      doc.documentElement.style.userSelect = "none"; doc.documentElement.style.cursor = "grabbing";
      const g = document.createElement("div"); g.className = "mv-ghost"; g.textContent = E.nameOf(mv.el); $("stage").appendChild(g); mv.ghost = g;
      // a see-through copy of the element rides with the cursor (2026-10-24), placed next to the original so the
      // site's own styles still reach it; big things are shown smaller
      try {
        const r0 = mv.el.getBoundingClientRect(), c = mv.el.cloneNode(true);
        [c, ...c.querySelectorAll("*")].forEach((x) => { x.removeAttribute("id"); x.removeAttribute("data-gs-id"); [...x.attributes].forEach((a) => { if (a.name.startsWith("data-gs-ed-")) x.removeAttribute(a.name); }); });
        c.setAttribute("data-gs-ed-clone", "");
        // never full size: a full-size copy read as a second card (2026-11-15: "it created a duplicate card")
        const sc = Math.min(r0.width > 280 || r0.height > 180 ? 0.6 : 1, 420 / Math.max(1, r0.width), 260 / Math.max(1, r0.height));   // small things (a button) keep their size
        c.style.cssText += `;position:fixed!important;left:0!important;top:0!important;margin:0!important;width:${r0.width}px!important;height:${r0.height}px!important;max-width:none!important;z-index:2147483646!important;pointer-events:none!important;opacity:.85!important;transform-origin:0 0!important;transition:none!important;box-shadow:0 18px 40px rgba(0,0,0,.28)!important`;
        mv.el.after(c);
        const b = c.getBoundingClientRect();                                   // where 0,0 really is (a transformed parent moves it)
        mv.clone = { el: c, bx: b.left, by: b.top, sc, dx: (mv.x - r0.left) * sc, dy: (mv.y - r0.top) * sc };
      } catch (x) { mv.clone = null; }
      const l = document.createElement("div"); l.className = "mv-line"; l.hidden = true; $("stage").appendChild(l); mv.line = l;
    }
    e.preventDefault();
    const fr = $("site").getBoundingClientRect(), st = $("stage").getBoundingClientRect(), off = (x, y) => [fr.left - st.left + x * zf(), fr.top - st.top + y * zf() + $("stage").scrollTop];
    const [gx, gy] = off(e.clientX, e.clientY);
    mv.ghost.style.transform = `translate(${gx + 14}px, ${gy + 14}px)`;
    if (mv.clone) { const C = mv.clone; C.el.style.setProperty("transform", `translate(${e.clientX - C.bx - C.dx}px, ${e.clientY - C.by - C.dy}px) scale(${C.sc}) rotate(1.5deg)`, "important"); }
    // near the top or bottom of the page view: scroll, faster the closer to the edge
    const vh = doc.defaultView.innerHeight, edge = 70;
    clearInterval(mv.scrollT);
    const sp = e.clientY < edge ? -(edge - e.clientY) / 3 : e.clientY > vh - edge ? (e.clientY - (vh - edge)) / 3 : 0;
    if (sp) mv.scrollT = setInterval(() => { doc.defaultView.scrollBy(0, sp); mvPlace(mv.last[0], mv.last[1]); }, 16);
    mv.last = [e.clientX, e.clientY]; mvPlace(e.clientX, e.clientY);
  }
  function mvPlace(cx, cy) {
    if (!mv || !mv.on) return;
    const tg = mvTarget(cx, cy);
    if (!mv.sec) { mv.line.hidden = true; if (tg) liveMove(tg); mvSlots(tg); if (tg && mv.slotT !== 1) { mv.slotT = 1; setTimeout(() => { if (mv) { mv.slotT = 0; mvSlots(null); } }, 230); } return; }   // spots again once the slide settles
    mv.to = tg;
    if (!tg) { mv.line.hidden = true; return; }
    const fr = $("site").getBoundingClientRect(), st = $("stage").getBoundingClientRect(), r = tg.el.getBoundingClientRect();
    const x0 = fr.left - st.left, y0 = fr.top - st.top + $("stage").scrollTop;
    mv.line.hidden = false; mv.line.classList.toggle("v", tg.axis === "x");
    const z = zf();
    if (tg.axis === "y") mv.line.style.cssText = `left:${x0 + r.left * z}px;top:${y0 + (tg.before ? r.top : r.bottom) * z - 1.5}px;width:${r.width * z}px;height:3px`;
    else mv.line.style.cssText = `left:${x0 + (tg.before ? r.left : r.right) * z - 1.5}px;top:${y0 + r.top * z}px;width:3px;height:${r.height * z}px`;
  }
  function mvEnd(drop) {
    if (!mv) return;
    if (drop && mv.on && !mv.sec && mv.last) { const tg = mvTarget(mv.last[0], mv.last[1]); if (tg) liveMove(tg, true); }   // where it was let go, even right after a slide
    const m = mv; mv = null; clearInterval(m.scrollT);
    if (!m.on) return;
    E.movedAt = Date.now();
    m.el.style.opacity = m.op; m.el.style.pointerEvents = m.pe; if (!m.el.getAttribute("style")) m.el.removeAttribute("style");
    doc.documentElement.style.userSelect = ""; doc.documentElement.style.cursor = "";
    m.ghost.remove(); m.line.remove(); if (m.clone) m.clone.el.remove(); if (m.slots) m.slots.remove();
    if (!m.sec) {                                  // it is already where it was dropped
      if (!drop && m.moved) (m.home.n && m.home.n.parentElement === m.home.p) ? m.home.n.before(m.el) : m.home.p.append(m.el);
      if (!drop || !m.moved) { if (m.step) E.undoStack.pop(); E.select(m.el); return; }
      save(); E.select(m.el); toast("Moved. Press Ctrl/⌘ Z to undo."); return;
    }
    if (!drop || !m.to) { if (m.step) E.undoStack.pop(); E.select(m.el); return; }
    const first = m.el.getBoundingClientRect();
    m.to.before ? m.to.el.before(m.el) : m.to.el.after(m.el);
    const last = m.el.getBoundingClientRect();
    try { m.el.animate([{ transform: `translate(${first.left - last.left}px, ${first.top - last.top}px)` }, { transform: "none" }], { duration: 260, easing: "cubic-bezier(.2,.8,.2,1)" }); } catch (x) {}
    if (m.sec) nameSections(topSections());
    save(); E.select(m.el); toast("Moved. Press Ctrl/⌘ Z to undo.");
  }
  window.addEventListener("keydown", (e) => { if (e.key === "Escape" && mv) mvEnd(false); });
  window.addEventListener("pointerup", () => { if (mv) mvEnd(true); }, true);   // let go outside the page (a panel, the top bar): the drag still ends
  function dblclick(e) {
    const cf = cmsField(e.target);
    if (cf) {
      e.preventDefault(); E.select(cf.el); cf.el._cms = cf; startEdit(cf.el);
      showBar(cf.el, [["Edit in CMS", () => { stopEdit(); openCms(cf.coll + ":" + cf.slug); }]], textKind(cf.el) + " · saved to the CMS");
      return;
    }
    if (e.target.closest && e.target.closest("[data-gs-block]")) return;        // a smart block's words live in its settings card
    // double-click a picture: choose another one (not a CMS list's own pictures: those change in the CMS)
    if (e.target.tagName === "IMG" && !e.target.closest("[data-gs-generated]")) { e.preventDefault(); E.select(e.target); return replaceImg(e.target); }
    { const a = artOf(e.target), host = a && textEl(a); if (a && host && host !== a && host.contains(a)) { e.preventDefault(); return E.select(a); } }
    let el = textEl(e.target);
    // a double-click on a card's empty part (a tab's padding, between its title and its line) typed into the whole button: the
    // letters landed outside both texts and the typing broke at once (2026-11-12: "it's auto leaving me from typing",
    // "after first letter"). The text nearest the click is the one typed in.
    if (el && /^(BUTTON|A)$/.test(el.tagName) && richCard(el)) {
      const leaves = [...el.querySelectorAll("*")].filter((k) => [...k.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim()) && k.getClientRects().length);
      const dist = (k) => { const r = k.getBoundingClientRect(), dx = Math.max(r.left - e.clientX, 0, e.clientX - r.right), dy = Math.max(r.top - e.clientY, 0, e.clientY - r.bottom); return dx * dx + dy * dy; };
      const near = leaves.sort((a, b) => dist(a) - dist(b))[0];
      if (near) { const up = textEl(near); el = up && up !== el && el.contains(up) ? up : near; }
    }
    if (!el || (cmsItem(el) && (!cmsOn() || el.closest("[data-gs-field],[data-gs-count]")))) return;
    e.preventDefault(); E.select(el); startEdit(el);
    showBar(el, [["Ask AI", () => askAi(el, false), { kind: "dark", icon: "ai" }]], textKind(el));   // a click outside or Esc finishes (no Done button)
  }
  // ---------- components (shared parts): the site's own component library, 2026-10-23 ----------
  E.lib = [];
  const libOf = (name) => E.lib.find((x) => x.name === name);
  function compOf(el) { const c = el && el.closest && el.closest("[data-gs-part]"); return c && c.getAttribute("data-gs-part") !== "new" ? c : null; }
  function compLabel(cp, label) {
    const n = cp.getAttribute("data-gs-part"), l = libOf(n), name = (l && l.label) || n.replace(/-/g, " ");
    if (cp.hasAttribute("data-gs-own")) return name + " · own version on this page";
    const k = l ? l.pages.length : 0;
    // a button component (2026-10-28): its words and link are this button's own; only its look is shared
    if (l && l.kind === "button") return active ? "This button's words · its look is the " + name : name + " · its look is shared";
    // components v2 (2026-11-16): the main copy (or Edit main) changes every copy; any other copy only itself
    const main = window.CompSync && CompSync.mainSrc(cp);
    if (active) return main ? "Editing the main · every copy follows" : name + " · this copy only";
    return name + (main ? " · main" : " · copy") + (k > 1 ? " · " + k + " pages" : "");
  }
  E.loadLib = async () => { const site = GS.site; try { const r = await wsApi("parts"); const d = await r.json(); if (site !== GS.site) return E.lib; E.lib = d.library || []; if (r.ok) E._libSite = site; } catch (e) {} if (!$("complib").hidden) E.showComponents(); return E.lib; };
  async function compAction(cp, a) {
    const n = cp.getAttribute("data-gs-part"), l = libOf(n), name = (l && l.label) || n;
    if (a === "detach") {
      if (!(await gsConfirm(`This page gets its own copy of the ${name}. Changes here stay on this page, and changes to the shared ${name} won't reach it. You can link it again any time (right-click it).`,
        { title: `Unlink the ${name}?`, yes: "Unlink", no: "Keep linked", safe: true }))) return;
      cp.setAttribute("data-gs-own", ""); save(); await E.flush(); await E.loadLib(); E.select(cp); toast(`The ${name} on this page is unlinked`); return;
    }
    if (a === "relink") {
      if (!(await gsConfirm(`This page's own changes to the ${name} are replaced by the shared ${name}.`, { title: "Link to the shared component?", yes: "Link it", safe: true }))) return;
      // one step on the workspace: never save the page first, or its own version would be taken as an edit of the shared one
      await E.flush(); await wsApi("parts", jpost({ op: "relink", page: E.page, name: n })); await E.loadLib(); E.load(); toast(`Back to the shared ${name}`); return;
    }
  }
  // a component may be made from a layer inside a component's main (nested, components v2), never inside a normal copy
  const inMainOf = (el) => { const h = window.CompSync && el && el.parentElement ? CompSync.copyOf(el.parentElement) : null; return !!h && CompSync.mainSrc(h) && h !== el; };
  const compOk = (el) => !!el && !/^(HEADER|FOOTER|NAV|BODY|MAIN|HTML)$/.test(el.tagName) && (!el.closest("[data-gs-part], header, footer, [data-gs-generated], template") || (inMainOf(el) && !el.closest("[data-gs-generated], template") && !el.hasAttribute("data-gs-part"))) && !partHost(el);
  E.compOk = compOk; E.makeComp = (el) => makeComp(el); E.compAction = (cp, a) => compAction(cp, a);
  // open a component's main copy (on its page)
  E.gotoMain = (n) => { const l = libOf(n); if (!l || !l.main) return; if (l.main === E.page) { const el = doc && doc.querySelector(`[data-gs-part="${CSS.escape(n)}"][data-gs-main]`); if (el) { reveal(el, "center"); setTimeout(() => E.select(el), 150); } return; }
    E.pendingComp = n; const ps = $("pgSel"); if (![...ps.options].some((o) => o.value === l.main)) ps.insertAdjacentHTML("beforeend", `<option value="${esc(l.main)}">${esc(l.main)}</option>`); ps.value = l.main; ps.dispatchEvent(new Event("change")); };
  // ⌥⌘K (Figma's shortcut): what is picked becomes a component; several picked are grouped into one box first
  function compKey(e) {
    if (!(e.altKey && (e.metaKey || e.ctrlKey)) || e.code !== "KeyK" || overlayOpen() || active) return;
    const t = e.target; if (t && (/^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName) || t.isContentEditable)) return;
    if (window.Multi && Multi.count() > 1) { e.preventDefault(); return Multi.act("comp"); }
    const el = E.cur(); if (compOk(el)) { e.preventDefault(); makeComp(el); }
  }
  document.addEventListener("keydown", compKey);
  async function makeComp(sec) {
    if (sec && sec.closest && sec.closest("#gs-ed-cstage")) return toast("Make components on the page. Back to page first.");   // the component screen is never saved
    const sug = E.nameOf(sec);
    const label = await (window.gsPrompt || gsPrompt)("Save this to your components, so you can add it to any page and edit it once for all of them.", { title: "Create a component", value: sug, yes: "Create component" });
    if (label == null) return;
    const lab = label.trim() || sug;
    // in place (2026-11-16: "it took almost 10 seconds … full page loaded … Nothing should move"): the editor names
    // it and keys its layers itself, saves the page once, and the workspace only writes the component — no reload, no scroll
    const fast = !!(window.CompSync && CompSync.ensureKeys);
    let nm = "new";
    if (fast) {
      const taken = new Set(["new", ...(E.lib || []).map((c) => c.name), ...[...doc.querySelectorAll("[data-gs-part]")].map((x) => x.getAttribute("data-gs-part"))]);
      const b = (lab.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 30)) || "section";
      nm = b; for (let i = 2; taken.has(nm); i++) nm = `${b}-${i}`;
    }
    const nested = !!(sec.parentElement && sec.parentElement.closest("[data-gs-part]"));
    sec.setAttribute("data-gs-part", nm); sec.removeAttribute("data-gs-own");
    if (fast) { CompSync.ensureKeys(sec); if (!nested) sec.setAttribute("data-gs-main", ""); }
    const undo_ = () => { sec.removeAttribute("data-gs-part"); sec.removeAttribute("data-gs-main"); save(); };
    save(); await E.flush();
    let r = null; try { r = await wsApi("parts", jpost(Object.assign({ op: "make", page: E.page, label: lab }, fast ? { name: nm } : {}))); } catch (x) { r = null; }
    if (!r) { undo_(); return gsAlert("Couldn't make the component. Please try again."); }   // offline: the mark never stays
    const d = await r.json().catch(() => ({}));
    if (!r.ok) { undo_(); return gsAlert(d.error || "Couldn't make the component. Please try again."); }
    await E.loadLib();
    if (!fast || d.changed !== false || d.name !== nm) { E.load(); return toast(`${lab} is now a component`); }   // the workspace had to change the page: open it as saved
    if (sec.isConnected) E.select(sec);
    if (!$("layers").hidden) E.showLayers();
    toast(`${lab} is now a component`);
  }
  E.getDoc = () => doc;
  E.docPage = () => docPage;                        // the page the canvas document belongs to (null: none)
  // videos on the page play only while you can see them (2026-11-13: "This video is auto playing inside our builder
  // editor. Isn't it killing our bandwidth?"): in the editor a video pauses when the builder tab is in the background or
  // the video is scrolled out of view, and plays again when it's back. The published site is unchanged.
  function videoSaver() {
    let d = null; try { d = doc; } catch (e) { return; }
    if (!d || !d.defaultView) return;
    const vids = d.querySelectorAll("video"); if (!vids.length) return;
    const win = d.defaultView, vh = win.innerHeight || 800, away = document.hidden;
    vids.forEach((v) => {
      const r = v.getBoundingClientRect(), seen = !away && r.bottom > -100 && r.top < vh + 100 && r.width > 0 && r.height > 0;
      const wants = v.autoplay || v.hasAttribute("autoplay") || v._gsPaused;
      if (!seen && !v.paused && wants) { try { v.pause(); v._gsPaused = true; } catch (e) {} }
      else if (seen && v.paused && v._gsPaused) { v._gsPaused = false; const pr = v.play(); if (pr && pr.catch) pr.catch(() => {}); }
    });
  }
  E.videoSaver = videoSaver;
  setInterval(videoSaver, 700);
  document.addEventListener("visibilitychange", videoSaver);
  E.cur = () => (selEl && selEl.isConnected && selEl.hasAttribute("data-gs-ed-sel") ? selEl : null);
  // UX review 2026-11-16 (the owner "Fix 1"): picking something yourself (on the page or in Layers) shows its settings, even when
  // the right panel was on the AI Designer; never while a message to the AI is being written
  E.showDesign = () => {
    const rp = $("rpanel"); if (!E.cur() || !rp || rp.dataset.tab !== "agent" || !document.body.classList.contains("agent-right") || !window.rpTab) return;
    const inp = $("input"); if (inp && (document.activeElement === inp || inp.value.trim())) return;
    rpTab("design");
  };
  E.markDirty = () => save();
  E.nameOf = (el) => { if (!el) return ""; { const sn = window.CompSync && CompSync.stageName && CompSync.stageName(el); if (sn) return sn; } const own_ = el.getAttribute && (el.getAttribute("data-gs-name") || "").trim(); if (own_) return own_.slice(0, 40); const dv = el.getAttribute && el.getAttribute("data-gs-dv"), dd = dv && window.Devices && Devices.get(dv);
    if (dd) { const base = E.nameOf.base(el); return `${base} · ${dd.name} version`; } const tops = topSections(); if (!secNames.size) nameSections(tops); return tops.includes(el) ? (secNames.get(el) || "Section") : info(el, 1).name; };
  E.nameOf.base = (el) => { const tops = topSections(); if (!secNames.size) nameSections(tops); return tops.includes(el) ? (secNames.get(el) || "Section") : info(el, 1).name; };
  E.select = (el) => {
    if (!doc) return;
    if (el && zoneHas(el)) { toast("The AI is working on this part. You can edit everything else meanwhile."); el = null; }
    if (window.Collab && (Collab.on || Collab.tabsOn)) Collab.selected(el);
    if (window.Multi && !E._multiSel) Multi.clear();
    doc.querySelectorAll("[data-gs-ed-sel]").forEach((x) => x.removeAttribute("data-gs-ed-sel"));
    doc.querySelectorAll("[data-gs-ed-word]").forEach((x) => x.removeAttribute("data-gs-ed-word")); wordMark(null);
    if (!el) { hideBars(); window.Inspector && Inspector.show(null); return; }
    markLayer(el); el.setAttribute("data-gs-ed-sel", "");          // markLayer clears old marks, so mark after it
    // a word or phrase inside a line of text is shown like selected text, not boxed (2026-10-24)
    // (inline-block counts too: styled words like "Designer-made" in a heading)
    try {
      const dsp = doc.defaultView.getComputedStyle(el).display, par = el.parentElement;
      const inText = par && ([...par.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim()) || par.closest("h1,h2,h3,h4,h5,h6,p,li,blockquote,figcaption,label"));
      if (/^inline/.test(dsp) && dsp !== "inline-grid" && inText && !el.querySelector("img,svg,video,picture") && el.textContent.trim()) el.setAttribute("data-gs-ed-word", wordMark(el) ? "hl" : "");
    } catch (x) {}
    window.Inspector && Inspector.show(el);
    const tops = topSections(), isSec = tops.includes(el), btns = [];
    if (el.tagName === "IMG") btns.push(["Replace", () => replaceImg(el)], ["Alt text", () => altText(el)]);
    else if (el.hasAttribute("data-gs-generated")) btns.push(["Edit in CMS", () => openCms(el.getAttribute("data-gs-generated"))], ["Double-click text to edit it here", () => {}, { kind: "hint" }]);
    else if (textEl(el) === el) btns.push(["Edit text", () => { startEdit(el); showBar(el, [["Ask AI", () => askAi(el, false), { kind: "dark", icon: "ai" }]], textKind(el)); }]);
    const link = el.closest("a"); if (link && !isSec) btns.push(["Link", () => editLink(link)]);
    const cp = compOf(el);
    if (isSec) btns.push(["Move up", () => { secAction(el, "up"); E.select(el); }, { kind: "icon", icon: "up" }], ["Move down", () => { secAction(el, "down"); E.select(el); }, { kind: "icon", icon: "down" }],
      ["Duplicate", () => secAction(el, "dup"), { kind: "icon", icon: "dup" }], "|");
    else if (btns.length) btns.push("|");
    // ONE AI button (2026-10-24): it opens a small box — say how, add a reference photo, or let the AI decide.
    // Component actions (unlink, link again, make one) live in the right-click menu, in the page and in Layers.
    btns.push([isSec ? "Redesign" : "Ask AI", () => askAi(el, isSec), { kind: "dark", icon: isSec ? "spark" : "ai" }]);
    // any item, group or section can become a component straight from its bar too (2026-11-11: "I need option to make
    // any element or layer, or group as custom component"); right-click and ⌥⌘K do the same
    if (compOk(el)) btns.push(["Create component (⌥⌘K)", () => makeComp(el), { kind: "icon", icon: "comp" }]);
    if (isSec) btns.push("|", ["Delete section", () => { secAction(el, "del"); E.select(null); }, { kind: "icon", icon: "del", danger: true }]);
    showBar(el, btns, E.nameOf(el));
    $("sechip").hidden = true; hoverSec = null;
  };
  // on the component screen its variants stand for the page's sections (picking, Layers)
  const stageTops = () => (window.CompSync && CompSync.stageTops ? CompSync.stageTops(doc) : null);
  function sectionOf(t) {
    const tops = stageTops() || topSections();
    return tops.find((s) => s === t || s.contains(t)) || t.closest("[data-gs-section]");
  }
  function selectSection(sec) {
    if (!sec) return;
    stopEdit(); doc.querySelectorAll("[data-gs-ed-sel]").forEach((x) => x.removeAttribute("data-gs-ed-sel"));
    sec.setAttribute("data-gs-ed-sel", ""); markLayer(sec);
    if (!secNames.size) nameSections(topSections());
    const hid = hiddenHere(sec);
    showBar(sec, [["Move up", () => { secAction(sec, "up"); selectSection(sec); }, { kind: "icon", icon: "up" }], ["Move down", () => { secAction(sec, "down"); selectSection(sec); }, { kind: "icon", icon: "down" }],
      ["Duplicate", () => secAction(sec, "dup"), { kind: "icon", icon: "dup" }], [hid ? "Show section" : "Hide section", () => { setHidden(sec, !hiddenHere(sec)); hideBars(); }, { kind: "icon", icon: hid ? "show" : "hide" }],
      "|", ["Redesign", () => askAi(sec, true), { kind: "dark", icon: "spark" }],
      "|", ["Delete section", () => { secAction(sec, "del"); hideBars(); }, { kind: "icon", icon: "del", danger: true }]], secNames.get(sec));
    $("sechip").hidden = true; hoverSec = null;
  }
  function startEdit(el) {
    // never the whole card (a tab button with a title and a line): its first text is typed in instead
    const mayMove = el && !el._cms && !(el.closest && el.closest("[data-gs-generated], [data-gs-field]"));   // CMS words stay where the CMS saves them
    const label = mayMove && /^(BUTTON|A)$/.test(el.tagName) && ![...el.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim())
      && [...el.children].filter((k) => k.textContent.trim()).length === 1 ? [...el.children].find((k) => k.textContent.trim()) : null;   // icon + one label
    if (label && !label.querySelector("div,section,ul,ol,img,picture,video,table")) { el = label; if (selEl !== el) E.select(el); }
    else if (mayMove && /^(BUTTON|A)$/.test(el.tagName) && richCard(el)) {
      const leaf = [...el.querySelectorAll("*")].find((k) => [...k.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim()) && k.getClientRects().length);
      if (leaf) { const up = textEl(leaf); el = up && up !== el && el.contains(up) ? up : leaf; if (selEl !== el) E.select(el); }
    }
    if (window.Collab && (Collab.on || Collab.tabsOn)) {          // View only, or someone else (my other tab) is typing in it
      if (Collab.readOnly) return toast("You can view this site. Ask its owner to make you an Editor to change it.");
      const by = Collab.locked(el); if (by) return Collab.lockedSay(by);
    }
    active = el; el.removeAttribute("data-gs-ed-hover");
    el.setAttribute("contenteditable", "true"); el.focus();
    el._before = el.innerHTML;
    el.addEventListener("input", onInput); el.addEventListener("paste", plainPaste);
    wordsBar = false; doc.addEventListener("selectionchange", onWordsSel);
    // a FAQ question, and the words of a button (a tab's title: 2026-11-12 "Why type spacing is not working here?"): Space
    // and Enter type / finish, never press the button or open the question (a browser eats a Space typed in a button)
    if (el.closest("summary, button")) el.addEventListener("keydown", summaryKeys);
    // an icon beside the words (a tab: icon + title, a button: arrow + label) can't be typed over or deleted: it is held while
    // typing, and Backspace / Delete next to it leave it alone
    [...el.children].forEach((k) => { if (!k.textContent.trim() && k.tagName !== "BR") { k.setAttribute("contenteditable", "false"); k.setAttribute("data-gs-ed-icon", ""); } });
    if (el.querySelector("[data-gs-ed-icon]")) el.addEventListener("keydown", iconKeys);
    if (window.Collab && (Collab.on || Collab.tabsOn)) Collab.typing(el);
  }
  // a selection reaching over an icon (⌘A, or dragged to the edge) is kept to the words, so typing or deleting never takes the icon
  function keepIcons() {
    const sel = doc.getSelection(); if (!active || !sel || !sel.rangeCount || sel.isCollapsed) return;
    const r = sel.getRangeAt(0), icons = [...active.querySelectorAll("[data-gs-ed-icon]")];
    if (!icons.some((k) => r.intersectsNode(k))) return;
    const w = doc.createTreeWalker(active, 4, { acceptNode: (n) => n.parentElement && n.parentElement.closest("[data-gs-ed-icon]") ? 2 : 1 }), texts = [];
    for (let n = w.nextNode(); n; n = w.nextNode()) texts.push(n);
    if (!texts.length) return;
    const first = texts[0], last = texts[texts.length - 1], b = doc.createRange(); b.setStart(first, 0); b.setEnd(last, last.length);
    if (r.compareBoundaryPoints(Range.START_TO_START, b) < 0) r.setStart(first, 0);
    if (r.compareBoundaryPoints(Range.END_TO_END, b) > 0) r.setEnd(last, last.length);
    sel.removeAllRanges(); sel.addRange(r);
  }
  // the words chosen are replaced here, not by the browser: it took the icon beside them along when all the words went
  function replaceSel(t) {
    const sel = doc.getSelection(); if (!sel || !sel.rangeCount) return false;
    const r = sel.getRangeAt(0); r.deleteContents();
    // nothing left: an invisible letter holds the place to type in (taken out again when the typing ends)
    const n = doc.createTextNode(t || "\u200B"); r.insertNode(n);
    r.setStart(n, n.length); r.collapse(true); sel.removeAllRanges(); sel.addRange(r);
    E.dirty = true; return true;
  }
  const iconSel = () => { const sel = doc.getSelection(); return !!(active && active.querySelector("[data-gs-ed-icon]") && sel && sel.rangeCount && !sel.isCollapsed); };
  function iconKeys(e) {
    if (e.key === "Backspace" || e.key === "Delete" || (e.key.length === 1 && !e.metaKey && !e.ctrlKey)) {
      keepIcons();
      if (iconSel() && e.key !== " ") { e.preventDefault(); replaceSel(e.key.length === 1 ? e.key : ""); return; }
    }
    if (e.key !== "Backspace" && e.key !== "Delete") return;
    const sel = doc.getSelection(); if (!sel || !sel.rangeCount || !sel.isCollapsed) return;
    // the last letter going: the browser took the icon with it, so it is cleared here (the place to type stays)
    { const w = doc.createTreeWalker(active, 4, { acceptNode: (n) => n.parentElement && n.parentElement.closest("[data-gs-ed-icon]") ? 2 : 1 }), ts = [];
      for (let n = w.nextNode(); n; n = w.nextNode()) ts.push(n);
      const len = ts.map((n) => n.data).join("").replace(/\u200B/g, "").length;
      if (ts.length && !len) { e.preventDefault(); return; }                       // nothing left to delete
      let pos = -1; if (ts.includes(sel.anchorNode)) { pos = 0; for (const n of ts) { if (n === sel.anchorNode) { pos += n.data.slice(0, sel.anchorOffset).replace(/\u200B/g, "").length; break; } pos += n.data.replace(/\u200B/g, "").length; } }
      if (ts.length && len === 1 && (pos < 0 || (e.key === "Backspace" ? pos > 0 : pos < 1))) {
        e.preventDefault(); const r0 = doc.createRange(); r0.setStart(ts[0], 0); r0.setEnd(ts[ts.length - 1], ts[ts.length - 1].length);
        sel.removeAllRanges(); sel.addRange(r0); replaceSel(""); return; } }
    const r = sel.getRangeAt(0), n = r.startContainer, at = r.startOffset;
    const side = (node, back) => { let x = node; while (x && x !== active) { const s_ = back ? x.previousSibling : x.nextSibling; if (s_) return s_; x = x.parentNode; } return null; };
    let nb;
    if (n.nodeType === 3) nb = e.key === "Backspace" ? (at === 0 ? side(n, true) : null) : (at === n.length ? side(n, false) : null);
    else nb = e.key === "Backspace" ? n.childNodes[at - 1] : n.childNodes[at];
    while (nb && nb.nodeType === 3 && !nb.textContent.length) nb = e.key === "Backspace" ? nb.previousSibling : nb.nextSibling;
    if (nb && nb.nodeType === 1 && nb.hasAttribute("data-gs-ed-icon")) e.preventDefault();
  }
  function summaryKeys(e) {
    if (e.key === " " || e.key === "Spacebar") { e.preventDefault(); keepIcons(); if (iconSel()) replaceSel(" "); else doc.execCommand("insertText", false, " "); }
    else if (e.key === "Enter") { e.preventDefault(); stopEdit(); }
  }
  function onInput() { E.dirty = true; if (window.gsReadyTick) gsReadyTick("text"); }
  // words highlighted while typing (2026-11-11: "I cannot change this text color since there is no option for it
  // when I select it" — he highlighted the blue words of a heading and the panel showed the whole heading): inside styled
  // words, the panel shows those words; any other words get "Style these words", which makes them their own piece
  let wordsBar = false;
  function wordsRange() {
    if (!active || !doc) return null; const s = doc.getSelection(); if (!s || !s.rangeCount) return null;
    const r = s.getRangeAt(0), t = r.toString().trim();
    // all of the text highlighted (⌘A) is the text itself: its changes go to it, not to a new piece
    return !r.collapsed && active.contains(r.commonAncestorContainer) && t && t !== active.textContent.trim() ? r : null;
  }
  function onWordsSel() {
    if (!active) return;
    const r = wordsRange(); let tgt = active;
    if (r) { let n = r.commonAncestorContainer; if (n.nodeType !== 1) n = n.parentElement;
      const part = styledParts(active).find((x) => x === n || x.contains(n)); if (part) tgt = part; }
    if (window.Inspector && Inspector.el !== tgt) Inspector.show(tgt);
    const want = !!r && tgt === active;
    if (want !== wordsBar) { wordsBar = want; const el = active;
      showBar(el, [["Ask AI", () => askAi(el, false), { kind: "dark", icon: "ai" }], ...(want ? [["Style these words", styleWords]] : [])], textKind(el)); }
  }
  // the panel's text settings reach highlighted words straight away (2026-11-11: "when I manually select some text,
  // I should be able to change their colors"): words not yet their own piece become one, picked, and get the change
  E.wordsWrap = (el) => {
    if (!active || el !== active) return null;
    const r = wordsRange(); if (!r) return null;
    let n = r.commonAncestorContainer; if (n.nodeType !== 1) n = n.parentElement;
    const part = styledParts(active).find((x) => x === n || x.contains(n)); if (part) return part;
    return styleWords();
  };
  function styleWords() {
    const r = wordsRange(); if (!r) return;
    E.markStep();
    const sp = doc.createElement("span"); sp.setAttribute("data-gs-words", "");
    try { r.surroundContents(sp); } catch (x) {                                   // across other styled words: they are split
      sp.appendChild(r.extractContents()); r.insertNode(sp);
      // the split-off half keeps its look (its gse- class) but not the id: one id is one element (two would share every edit
      // and confuse picking)
      sp.querySelectorAll("[data-gs-id]").forEach((k) => { const id = k.getAttribute("data-gs-id"); if ([...doc.querySelectorAll(`[data-gs-id="${CSS.escape(id)}"]`)].some((o) => o !== k)) k.removeAttribute("data-gs-id"); });
    }
    E.dirty = true;
    const s = doc.getSelection(), nr = doc.createRange(); nr.selectNodeContents(sp); s.removeAllRanges(); s.addRange(nr);
    wordsBar = false; if (window.Inspector) Inspector.show(sp);
    const el = active; if (el) showBar(el, [["Ask AI", () => askAi(el, false), { kind: "dark", icon: "ai" }]], textKind(el));
    return sp;
  }
  function plainPaste(e) { e.preventDefault(); if (active && active.querySelector("[data-gs-ed-icon]")) { keepIcons(); if (iconSel()) return replaceSel((e.clipboardData || window.clipboardData).getData("text/plain")); } const t = (e.clipboardData || window.clipboardData).getData("text/plain"); doc.execCommand("insertText", false, t); }
  function stopEdit() {
    if (!active) return hideBars();
    const el = active; active = null;
    doc.removeEventListener("selectionchange", onWordsSel); wordsBar = false;
    if (window.Inspector && Inspector.el && Inspector.el !== el && el.contains(Inspector.el)) Inspector.show(el);   // the panel goes back to the text
    el.removeAttribute("contenteditable"); el.removeEventListener("input", onInput); el.removeEventListener("paste", plainPaste); el.removeEventListener("keydown", summaryKeys);
    { const w = doc.createTreeWalker(el, 4); for (let n = w.nextNode(); n; n = w.nextNode()) if (n.data.includes("\u200B")) n.data = n.data.replace(/\u200B/g, ""); }
    el.removeEventListener("keydown", iconKeys); el.querySelectorAll("[data-gs-ed-icon]").forEach((k) => { k.removeAttribute("contenteditable"); k.removeAttribute("data-gs-ed-icon"); });
    if (el._cms) { const cf = el._cms; el._cms = null; if (el.innerHTML !== el._before) saveCms(el, cf); hideBars(); if (window.Collab && (Collab.on || Collab.tabsOn)) Collab.typing(null); return; }
    if (el.innerHTML !== el._before && !splitText(el)) save();
    hideBars();
    if (window.Collab && (Collab.on || Collab.tabsOn)) Collab.typing(null);
  }
  // Text per screen (2026-11-12: "I changed this button text on mobile device, why did it change on Desktop too?
  // Changing on below device should not reflect on upper device"). A page has one text, so words changed on a smaller
  // screen become that screen's own copy, like Webflow: the copy shows on that screen (and smaller ones), the original
  // everywhere else. Words changed on the copy stay on the copy. Its look starts as the original's.
  // a screen's own copy goes where its original goes: moved with it, gone with it (a copy left behind would still show
  // on the phone after the button was deleted or moved on desktop)
  function keepTwins() {
    if (!doc) return;
    const twins = [...doc.querySelectorAll("[data-gs-dvof]")]; if (!twins.length) return;
    const by = {}; twins.forEach((x) => (by[x.getAttribute("data-gs-dvof")] = by[x.getAttribute("data-gs-dvof")] || []).push(x));
    Object.entries(by).forEach(([root, xs]) => {
      // copies of one component share their ids (compsync.js): each copy's screen text stays beside the original in ITS copy
      const scopes = new Map(); xs.forEach((x) => { const sc = x.closest("[data-gs-part]") || doc; (scopes.get(sc) || scopes.set(sc, []).get(sc)).push(x); });
      if (scopes.size > 1 || (scopes.size === 1 && !scopes.has(doc))) { scopes.forEach((ys, sc) => {
        const o = sc.querySelector(`[data-gs-id="${CSS.escape(root)}"]:not([data-gs-dvof])`);
        if (!o || !o.parentElement) { ys.forEach((x) => x.remove()); return; }
        let at = o; ys.forEach((x) => { if (at.nextElementSibling !== x) at.after(x); at = x; });
      }); return; }
      const o = doc.querySelector(`[data-gs-id="${CSS.escape(root)}"]:not([data-gs-dvof])`);
      if (!o || !o.parentElement) { xs.forEach((x) => x.remove()); return; }
      let at = o;
      xs.forEach((x) => { if (at.nextElementSibling !== x) at.after(x); at = x; });
    });
  }
  function splitText(el) {
    const I = window.Inspector, DV = window.Devices, dev = E.dev || "desktop";
    if (!I || !DV || dev === "desktop" || !DV.get(dev) || !DV.get(dev).max) return false;
    const hold = el.closest("[data-gs-dv]"), own = (hold && hold.getAttribute("data-gs-dv")) || "desktop";
    if (own === dev || !DV.chain(dev).includes(own)) return false;          // its own screen's copy: a plain change
    if (el.closest("[data-gs-generated]") || topSections().includes(el)) return false;   // a CMS item's words come from the CMS
    const nu = el.innerHTML, win = doc.defaultView, shown = win.getComputedStyle(el).display;
    el.innerHTML = el._before; E.markStep();
    if (!el.getAttribute("data-gs-id") && I.ensureId) I.ensureId(el);      // its edits key, so the copy can point back at it
    const c = el.cloneNode(true); c.innerHTML = nu;
    [c, ...c.querySelectorAll("*")].forEach((x) => [...x.attributes].forEach((a) => { if (/^data-gs-ed-/.test(a.name) || a.name === "contenteditable") x.removeAttribute(a.name); }));
    uniqIds(c);
    const root = el.getAttribute("data-gs-dvof") || el.getAttribute("data-gs-id") || "";
    if (!root || !I.reId) { el.innerHTML = nu; return false; }
    I.reId(c);
    c.setAttribute("data-gs-dv", dev); c.setAttribute("data-gs-dvof", root);
    // the design's look or scripts that know it by its ID, or by its place among its neighbours (":last-child"), would
    // miss the copy or change the others: then the words stay one text on every screen (said so)
    const fam = [el, ...el.parentElement.children].filter((x, i, a) => a.indexOf(x) === i);
    const LK = ["color", "background-color", "margin-top", "margin-right", "margin-bottom", "margin-left", "padding-left", "padding-right", "border-top-width", "border-left-width", "font-size", "font-weight", "order"];
    const look = () => fam.map((x) => { const q = win.getComputedStyle(x); return LK.map((k) => q.getPropertyValue(k)).join("|"); }).join("/");
    const idUsed = [el, ...el.querySelectorAll("[id]")].some((x) => x.id && I.idInUse && I.idInUse(doc, x.id));
    const st0 = c.getAttribute("style"); c.style.setProperty("display", "none", "important");   // no space taken while checking
    const was = look(); el.after(c); const now = look();
    if (st0 == null) c.removeAttribute("style"); else c.setAttribute("style", st0);
    if (idUsed || was !== now) {
      c.remove(); el.innerHTML = nu; const cid0 = c.getAttribute("data-gs-id"); if (cid0) delete I.edits[cid0];
      toast("This text is tied into the design here, so the new words show on every screen.");
      return false;
    }
    const cid = c.getAttribute("data-gs-id");
    if (cid && I.edits[cid]) for (const b of DV.chain(dev)) if (b !== dev && b !== "desktop" && I.edits[cid][b]) delete I.edits[cid][b].display;
    I.setFor(c, { display: "none" }, true);                                  // not on the bigger screens…
    I.setFor(c, { display: shown === "none" ? "block" : shown }, dev);       // …shown on this one
    I.setFor(el, { display: "none" }, dev);                                  // and the original steps aside here
    // a smaller screen that already has its own copy keeps it (two copies would show there)
    const sib = [...el.parentElement.children].filter((x) => x !== c && x.getAttribute("data-gs-dvof") === root && x.getAttribute("data-gs-dv"));
    sib.forEach((x) => { const d = x.getAttribute("data-gs-dv"); if (DV.chain(d).includes(dev) && d !== dev) I.setFor(c, { display: "none" }, d); });
    save(); setTimeout(() => { if (!selEl || selEl === el || !selEl.isConnected) E.select(c); }, 0);   // a click elsewhere keeps its pick
    toast(`${DV.get(dev).name} now has its own text here. Bigger screens keep the original.`);
    return true;
  }

  // ---------- floating bars ----------
  let barFor = null;
  // the selection bar (2026-10-22: "far better, icons for duplicate and delete"): the name, then quick icon actions with
  // tooltips, then the two AI actions as pills. A button is [label, fn, {icon, kind}]; "|" draws a divider.
  const BI = (p) => `<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${p}</svg>`;
  const BAR_IC = {
    up: BI('<path d="M12 5.5V19" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="1.5"/><path d="M18 11C18 11 13.5811 5.00001 12 5C10.4188 4.99999 6 11 6 11" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="1.5"/>'), down: BI('<path d="M12 18.502V5.00195" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="1.5"/><path d="M18 13.002C18 13.002 13.5811 19.0019 12 19.002C10.4188 19.002 6 13.002 6 13.002" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="1.5"/>'),
    comp: BI('<path d="M9.19671 6.83999C9.33456 7.11818 9.59244 7.37605 10.1082 7.89181C10.6239 8.40756 10.8818 8.66544 11.16 8.80329C11.6893 9.06557 12.3107 9.06557 12.84 8.80329C13.1182 8.66544 13.3761 8.40756 13.8918 7.89181C14.4076 7.37605 14.6654 7.11818 14.8033 6.83999C15.0656 6.31071 15.0656 5.68929 14.8033 5.16001C14.6654 4.88182 14.4076 4.62395 13.8918 4.10819C13.3761 3.59244 13.1182 3.33456 12.84 3.19671C12.3107 2.93443 11.6893 2.93443 11.16 3.19671C10.8818 3.33456 10.6239 3.59244 10.1082 4.10819C9.59244 4.62395 9.33456 4.88182 9.19671 5.16001C8.93443 5.68929 8.93443 6.31071 9.19671 6.83999Z" stroke="currentColor" stroke-linejoin="round" stroke-width="1.5"/><path d="M3.19671 12.84C3.33456 13.1182 3.59244 13.3761 4.10819 13.8918C4.62395 14.4076 4.88182 14.6654 5.16001 14.8033C5.68929 15.0656 6.31071 15.0656 6.83999 14.8033C7.11818 14.6654 7.37605 14.4076 7.89181 13.8918C8.40756 13.3761 8.66544 13.1182 8.80329 12.84C9.06557 12.3107 9.06557 11.6893 8.80329 11.16C8.66544 10.8818 8.40756 10.6239 7.89181 10.1082C7.37605 9.59244 7.11818 9.33456 6.83999 9.19671C6.31071 8.93443 5.68929 8.93443 5.16001 9.19671C4.88182 9.33456 4.62395 9.59244 4.10819 10.1082C3.59244 10.6239 3.33456 10.8818 3.19671 11.16C2.93443 11.6893 2.93443 12.3107 3.19671 12.84Z" stroke="currentColor" stroke-linejoin="round" stroke-width="1.5"/><path d="M15.1967 12.84C15.3346 13.1182 15.5924 13.3761 16.1082 13.8918C16.6239 14.4076 16.8818 14.6654 17.16 14.8033C17.6893 15.0656 18.3107 15.0656 18.84 14.8033C19.1182 14.6654 19.3761 14.4076 19.8918 13.8918C20.4076 13.3761 20.6654 13.1182 20.8033 12.84C21.0656 12.3107 21.0656 11.6893 20.8033 11.16C20.6654 10.8818 20.4076 10.6239 19.8918 10.1082C19.3761 9.59244 19.1182 9.33456 18.84 9.19671C18.3107 8.93443 17.6893 8.93443 17.16 9.19671C16.8818 9.33456 16.6239 9.59244 16.1082 10.1082C15.5924 10.6239 15.3346 10.8818 15.1967 11.16C14.9344 11.6893 14.9344 12.3107 15.1967 12.84Z" stroke="currentColor" stroke-linejoin="round" stroke-width="1.5"/><path d="M9.19671 18.84C9.33456 19.1182 9.59244 19.3761 10.1082 19.8918C10.6239 20.4076 10.8818 20.6654 11.16 20.8033C11.6893 21.0656 12.3107 21.0656 12.84 20.8033C13.1182 20.6654 13.3761 20.4076 13.8918 19.8918C14.4076 19.3761 14.6654 19.1182 14.8033 18.84C15.0656 18.3107 15.0656 17.6893 14.8033 17.16C14.6654 16.8818 14.4076 16.6239 13.8918 16.1082C13.3761 15.5924 13.1182 15.3346 12.84 15.1967C12.3107 14.9344 11.6893 14.9344 11.16 15.1967C10.8818 15.3346 10.6239 15.5924 10.1082 16.1082C9.59244 16.6239 9.33456 16.8818 9.19671 17.16C8.93443 17.6893 8.93443 18.3107 9.19671 18.84Z" stroke="currentColor" stroke-linejoin="round" stroke-width="1.5"/>'),
    detach: BI('<path d="M12.1434 10.691L12.3503 10.4841C14.329 8.50532 17.5372 8.50532 19.5159 10.4841C21.4947 12.4628 21.4947 15.671 19.5159 17.6497L16.6497 20.5159C14.671 22.4947 11.4628 22.4947 9.48405 20.5159C7.50532 18.5372 7.50532 15.329 9.48405 13.3503L9.9484 12.886" stroke="currentColor" stroke-linecap="round" stroke-width="1.5"/><path d="M20.0516 11.114L20.5159 10.6497C22.4947 8.67095 22.4947 5.46279 20.5159 3.48405C18.5372 1.50532 15.329 1.50532 13.3503 3.48405L10.4841 6.35031C8.50532 8.32904 8.50532 11.5372 10.4841 13.5159C12.4628 15.4947 15.671 15.4947 17.6497 13.5159L17.8566 13.309" stroke="currentColor" stroke-linecap="round" stroke-width="1.5"/><path d="M4.5 4L6 6M2 8L5 9M3 13.5L5 12" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="1.5"/>'),
    dup: BI('<path d="M7.5 14.5C7.5 11.2002 7.5 9.55025 8.52513 8.52513C9.55025 7.5 11.2002 7.5 14.5 7.5C17.7998 7.5 19.4497 7.5 20.4749 8.52513C21.5 9.55025 21.5 11.2002 21.5 14.5C21.5 17.7998 21.5 19.4497 20.4749 20.4749C19.4497 21.5 17.7998 21.5 14.5 21.5C11.2002 21.5 9.55025 21.5 8.52513 20.4749C7.5 19.4497 7.5 17.7998 7.5 14.5Z" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="1.5"/><path d="M7.5 16.5C6.10355 16.5 5.40533 16.5 4.84402 16.3036C3.83866 15.9518 3.0482 15.1613 2.69641 14.156C2.5 13.5947 2.5 12.8964 2.5 11.5V9.5C2.5 6.20017 2.5 4.55025 3.52513 3.52513C4.55025 2.5 6.20017 2.5 9.5 2.5H11.5C12.8964 2.5 13.5947 2.5 14.156 2.69641C15.1613 3.0482 15.9518 3.83866 16.3036 4.84402C16.5 5.40533 16.5 6.10355 16.5 7.5" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="1.5"/>'),
    del: BI('<path d="M19.5 5.5L18.8803 15.5251C18.7219 18.0864 18.6428 19.3671 18.0008 20.2879C17.6833 20.7431 17.2747 21.1273 16.8007 21.416C15.8421 22 14.559 22 11.9927 22C9.42312 22 8.1383 22 7.17905 21.4149C6.7048 21.1257 6.296 20.7408 5.97868 20.2848C5.33688 19.3626 5.25945 18.0801 5.10461 15.5152L4.5 5.5" stroke="currentColor" stroke-linecap="round" stroke-width="1.5"/><path d="M3 5.5H21M16.0557 5.5L15.3731 4.09173C14.9196 3.15626 14.6928 2.68852 14.3017 2.39681C14.215 2.3321 14.1231 2.27454 14.027 2.2247C13.5939 2 13.0741 2 12.0345 2C10.9688 2 10.436 2 9.99568 2.23412C9.8981 2.28601 9.80498 2.3459 9.71729 2.41317C9.32164 2.7167 9.10063 3.20155 8.65861 4.17126L8.05292 5.5" stroke="currentColor" stroke-linecap="round" stroke-width="1.5"/><path d="M9.5 16.5L9.5 10.5" stroke="currentColor" stroke-linecap="round" stroke-width="1.5"/><path d="M14.5 16.5L14.5 10.5" stroke="currentColor" stroke-linecap="round" stroke-width="1.5"/>'),
    spark: BI('<path d="M15 2L15.5387 4.39157C15.9957 6.42015 17.5798 8.00431 19.6084 8.46127L22 9L19.6084 9.53873C17.5798 9.99569 15.9957 11.5798 15.5387 13.6084L15 16L14.4613 13.6084C14.0043 11.5798 12.4202 9.99569 10.3916 9.53873L8 9L10.3916 8.46127C12.4201 8.00431 14.0043 6.42015 14.4613 4.39158L15 2Z" stroke="currentColor" stroke-linejoin="round" stroke-width="1.5"/><path d="M7 12L7.38481 13.7083C7.71121 15.1572 8.84275 16.2888 10.2917 16.6152L12 17L10.2917 17.3848C8.84275 17.7112 7.71121 18.8427 7.38481 20.2917L7 22L6.61519 20.2917C6.28879 18.8427 5.15725 17.7112 3.70827 17.3848L2 17L3.70827 16.6152C5.15725 16.2888 6.28879 15.1573 6.61519 13.7083L7 12Z" stroke="currentColor" stroke-linejoin="round" stroke-width="1.5"/>'),
    ai: BI('<path d="M21.5 12C21.5 17.2467 17.2467 21.5 12 21.5C10.3719 21.5 8.8394 21.0904 7.5 20.3687C5.63177 19.362 4.37462 20.2979 3.26592 20.4658C3.09774 20.4913 2.93024 20.4302 2.80997 20.31C2.62741 20.1274 2.59266 19.8451 2.6935 19.6074C3.12865 18.5818 3.5282 16.6382 2.98341 15C2.6698 14.057 2.5 13.0483 2.5 12C2.5 6.75329 6.75329 2.5 12 2.5C17.2467 2.5 21.5 6.75329 21.5 12Z" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="1.5"/><path d="M12.1257 12H12.0007M8.125 12H8M16.125 12H16M12.2507 12C12.2507 12.1381 12.1388 12.25 12.0007 12.25C11.8627 12.25 11.7507 12.1381 11.7507 12C11.7507 11.8619 11.8627 11.75 12.0007 11.75C12.1388 11.75 12.2507 11.8619 12.2507 12ZM8.25 12C8.25 12.1381 8.13807 12.25 8 12.25C7.86193 12.25 7.75 12.1381 7.75 12C7.75 11.8619 7.86193 11.75 8 11.75C8.13807 11.75 8.25 11.8619 8.25 12ZM16.25 12C16.25 12.1381 16.1381 12.25 16 12.25C15.8619 12.25 15.75 12.1381 15.75 12C15.75 11.8619 15.8619 11.75 16 11.75C16.1381 11.75 16.25 11.8619 16.25 12Z" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="1.5"/>'),
    sec: BI('<path d="M3.89124 20.1088C2.5 18.7175 2.5 16.4783 2.5 12C2.5 7.52166 2.5 5.28249 3.89124 3.89124C5.28248 2.5 7.52166 2.5 12 2.5C16.4783 2.5 18.7175 2.5 20.1088 3.89124C21.5 5.28248 21.5 7.52166 21.5 12C21.5 16.4783 21.5 18.7175 20.1088 20.1088C18.7175 21.5 16.4783 21.5 12 21.5C7.52166 21.5 5.28249 21.5 3.89124 20.1088Z" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="1.5"/><path d="M2.5 9L21.5 9" stroke="currentColor" stroke-width="1.5"/><path d="M8 21.5L8 9" stroke="currentColor" stroke-width="1.5"/>'),
    hide: BI('<path d="M19.439 15.439C20.3636 14.5212 21.0775 13.6091 21.544 12.955C21.848 12.5287 22 12.3155 22 12C22 11.6845 21.848 11.4713 21.544 11.045C20.1779 9.12944 16.6892 5 12 5C11.0922 5 10.2294 5.15476 9.41827 5.41827M6.74742 6.74742C4.73118 8.1072 3.24215 9.94266 2.45604 11.045C2.15201 11.4713 2 11.6845 2 12C2 12.3155 2.15201 12.5287 2.45604 12.955C3.8221 14.8706 7.31078 19 12 19C13.9908 19 15.7651 18.2557 17.2526 17.2526" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="1.5"/><path d="M9.85786 10C9.32783 10.53 9 11.2623 9 12.0711C9 13.6887 10.3113 15 11.9289 15C12.7377 15 13.47 14.6722 14 14.1421" stroke="currentColor" stroke-linecap="round" stroke-width="1.5"/><path d="M3 3L21 21" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="1.5"/>'),
    show: BI('<path d="M21.544 11.045C21.848 11.4713 22 11.6845 22 12C22 12.3155 21.848 12.5287 21.544 12.955C20.1779 14.8706 16.6892 19 12 19C7.31078 19 3.8221 14.8706 2.45604 12.955C2.15201 12.5287 2 12.3155 2 12C2 11.6845 2.15201 11.4713 2.45604 11.045C3.8221 9.12944 7.31078 5 12 5C16.6892 5 20.1779 9.12944 21.544 11.045Z" stroke="currentColor" stroke-width="1.5"/><path d="M15 12C15 10.3431 13.6569 9 12 9C10.3431 9 9 10.3431 9 12C9 13.6569 10.3431 15 12 15C13.6569 15 15 13.6569 15 12Z" stroke="currentColor" stroke-width="1.5"/>'),
  };
  function showBar(el, btns, label) {
    barFor = el; const b = $("edbar");
    // inside a shared component: the bar turns the component colour and says it reaches every page (2026-10-23)
    const cp = el && compOf(el), own = cp && cp.hasAttribute("data-gs-own");
    b.classList.toggle("comp", !!cp && !own); b.classList.toggle("comp-own", !!own);
    const lab = cp ? compLabel(cp, label) : label;
    b.innerHTML = (lab ? `<span class="eb-l">${cp && !own ? BAR_IC.comp : BAR_IC.sec}<b>${esc(lab)}</b></span>` : "") + btns.map((x, i) => {
      if (x === "|") return `<i class="eb-sep"></i>`;
      const [l, , o = {}] = x;
      if (o.kind === "icon") return `<button data-i="${i}" class="eb-ic${o.danger ? " danger" : ""}" aria-label="${esc(l)}" data-tip="${esc(l)}">${BAR_IC[o.icon]}</button>`;
      return `<button data-i="${i}" class="${o.kind ? "eb-" + o.kind : ""}">${o.icon ? BAR_IC[o.icon] : ""}<span>${esc(l)}</span></button>`;
    }).join("");
    b.querySelectorAll("button[data-i]").forEach((x) => x.onclick = (ev) => { ev.preventDefault(); btns[+x.dataset.i][1](); });
    b.hidden = true; placeBar();                       // no floating bar any more: everything is in the right-click menu
    try { if (el && !localStorage.getItem("gsw_ctx_hint")) { localStorage.setItem("gsw_ctx_hint", "1"); toast("Tip: right-click anything on the page for its options."); } } catch (x) {}
  }
  function placeBar() {
    if (!barFor) return;
    if (!padDragging) drawPad(barFor);
    if ($("edbar").hidden) return;
    const fr = $("site").getBoundingClientRect(), st = $("stage").getBoundingClientRect(), r = barFor.getBoundingClientRect();
    const z = zf(), bw = $("edbar").offsetWidth || 280, top = fr.top - st.top + Math.max(r.top * z, 8) - 50 + $("stage").scrollTop;
    const mid = fr.left - st.left + (Math.max(0, r.left * z) + Math.min(fr.width, r.right * z)) / 2;     // centred over what is selected
    $("edbar").style.top = Math.max(4, top) + "px"; $("edbar").style.left = Math.max(4, Math.min(mid - bw / 2, st.width - bw - 8)) + "px";
  }
  // ---------- selection, hover and typing boxes (2026-11-09: "the outlines look ugly") ----------
  // Drawn over the page frame from each element's real box, never as CSS outlines on the element: an outline was clipped
  // by a parent's overflow:hidden, covered by the next section, lost its sides at the page edge and overlapped the other
  // outlines. Here every box is a complete rectangle with all four sides, kept inside the visible page, a typing box also
  // holds the text caret, and someone else's box sits just outside mine with its name pill attached. Nothing of this is
  // in the page itself, so nothing can be saved with it.
  const OV = { sig: "" };
  // ---------- builder speed (2026-12-02): the overlays drawn every frame (selection boxes, empty-section areas, resize
  // handles) used to search the whole page every frame (5 full searches + every section's computed style, ~60 times a
  // second even with nothing happening). The page's structure is now watched: a change to the canvas document (any node,
  // attribute or text) bumps domVer, and the lists are worked out again only then (or when the frame's width changes);
  // every frame reads just the boxes' positions. Idle = next to no work.
  const DV_ = { doc: null, n: 0, mo: null };
  function domVer() {
    if (DV_.doc !== doc) {
      if (DV_.mo) DV_.mo.disconnect(); DV_.doc = doc; DV_.mo = null; DV_.n++;
      if (doc) try { DV_.mo = new doc.defaultView.MutationObserver(() => { DV_.n++; }); DV_.mo.observe(doc.documentElement, { subtree: true, childList: true, attributes: true, characterData: true }); } catch (x) { DV_.mo = null; }
    }
    if (!DV_.mo) DV_.n++;                          // nothing watching: every frame counts as changed (as before)
    return DV_.n + ":" + (doc && doc.documentElement ? doc.documentElement.clientWidth : 0);
  }
  E.domVer = domVer;
  const OVC = { k: null, list: null };
  function ovItems() {
    const k = domVer();
    if (OVC.k !== k || !OVC.list) { OVC.k = k; OVC.list = ovItemsNow(); }
    const out = OVC.list.filter((it) => it.el.isConnected && it.el.ownerDocument === doc);
    const pm = (window.Collab && (Collab.on || Collab.tabsOn) && Collab.marks) || [];     // others' boxes: not in the page, read every frame
    pm.forEach((m) => { if (m.el && m.el.isConnected && m.el.ownerDocument === doc && m.el !== doc.body && m.el !== doc.documentElement) out.push({ el: m.el, kind: "peer", color: m.color, label: m.label }); });
    return out;
  }
  function ovItemsNow() {
    const out = [], add = (el, kind, extra) => { if (el && el.isConnected && el.ownerDocument === doc && el !== doc.body && el !== doc.documentElement) out.push(Object.assign({ el, kind }, extra || {})); };
    const part = (el) => !!el.closest("[data-gs-part]:not([data-gs-own])");
    doc.querySelectorAll("[data-gs-ed-sec]").forEach((x) => add(x, "sec"));
    const ed = active && active.isConnected ? active : doc.querySelector("[contenteditable=true]");
    const sel = [...doc.querySelectorAll("[data-gs-ed-sel]")].filter((x) => !x.hasAttribute("data-gs-ed-word") && x !== ed);   // typing: the typing box only
    const multi = [...doc.querySelectorAll("[data-gs-ed-multi]")];
    multi.forEach((x) => { if (!sel.includes(x)) add(x, "multi"); });
    sel.forEach((x) => add(x, x.hasAttribute("data-gs-own") ? "own" : part(x) ? "part" : "sel"));
    if (ed) add(ed, part(ed) ? "editp" : "edit");
    const hv = doc.querySelector("[data-gs-ed-hover]");
    // no box just for the mouse passing over the page (2026-11-10: "only show this when clicked"); a row
    // hovered in Layers still shows where that layer is
    if (hv && hv.getAttribute("data-gs-ed-hover") === "layer" && !sel.includes(hv) && hv !== ed && !multi.includes(hv)) add(hv, "hover");
    return out;
  }
  // the box of an element in page px; a text being typed in also covers its lines (a tall font's caret pokes out of a tight line-height)
  function ovRect(it) {
    const r = it.el.getBoundingClientRect(); let x1 = r.left, y1 = r.top, x2 = r.right, y2 = r.bottom;
    if (it.kind === "edit" || it.kind === "editp") {
      try { const rg = doc.createRange(); rg.selectNodeContents(it.el); for (const q of rg.getClientRects()) { if (!q.width && !q.height) continue; x1 = Math.min(x1, q.left); y1 = Math.min(y1, q.top); x2 = Math.max(x2, q.right); y2 = Math.max(y2, q.bottom); } } catch (x) {}
    }
    return { x1, y1, x2, y2 };
  }
  const OV_STYLE = {
    hover: { c: "#3b82f6", w: 1, gap: 0 },
    sec: { c: "rgba(59,130,246,.55)", w: 1, gap: 0, inset: true },
    sel: { c: "#3b82f6", w: 2, gap: 1 },
    part: { c: "#3b82f6", w: 2, gap: 1, halo: "rgba(59,130,246,.14)" },
    own: { c: "#9b9ba3", w: 1.5, gap: 1, dash: true },
    multi: { c: "#3b82f6", w: 2, gap: 1, halo: "rgba(59,130,246,.14)" },
    edit: { c: "#ff8a3d", w: 2, gap: 3 },
    editp: { c: "#3b82f6", w: 2, gap: 3 },
    peer: { w: 2, gap: 1 },
  };
  // while the item is changed from the right panel or a colour window, its selection lines fade out so the change shows
  // clearly (2026-11-11: "hide the selection blue lines during the change so that I can clearly see the changes");
  // they come back a moment after the last change, at once when the pointer goes back to the page
  const QUIET = { t: 0, down: false };
  const quiet = (on) => {
    clearTimeout(QUIET.t); document.body.classList.toggle("sel-quiet", !!on);
    try { if (doc) doc.documentElement.toggleAttribute("data-gs-ed-quiet", !!on); } catch (x) {}
  };
  const quietSoon = () => { clearTimeout(QUIET.t); QUIET.t = setTimeout(() => { if (!QUIET.down) quiet(false); else quietSoon(); }, 1200); };
  const inPanel = (t) => t && t.closest && t.closest("#insp, #cpop, .cpk:not(.cpk-inline)") && !t.closest(".insp-tabs");
  const onChange = (e) => { if (E.mode !== "edit" || !inPanel(e.target) || !(doc && doc.querySelector("[data-gs-ed-sel]"))) return; quiet(true); quietSoon(); };
  document.addEventListener("input", onChange, true); document.addEventListener("change", onChange, true);
  document.addEventListener("pointerdown", (e) => { if (inPanel(e.target) && /^(INPUT|SELECT)$/.test(e.target.tagName || "") || (e.target.closest && e.target.closest(".cpk-sv, .cpk-hue, .gx-bar, [data-gdial]"))) { QUIET.down = true; onChange(e); } }, true);
  const up = () => { if (QUIET.down) { QUIET.down = false; if (document.body.classList.contains("sel-quiet")) quietSoon(); } };
  document.addEventListener("pointerup", up, true); document.addEventListener("pointercancel", up, true); addEventListener("blur", up);   // let go outside the window too
  document.addEventListener("pointerover", (e) => { if (e.buttons === 0) QUIET.down = false;
    if (document.body.classList.contains("sel-quiet") && !QUIET.down && e.target.closest && e.target.closest("#stage")) quiet(false); }, true);
  E.quiet = quiet;
  function drawOverlay() {
    const stage = $("stage"), site = $("site");
    let L = $("selov");
    const off = () => { if (L && !L.hidden) { L.hidden = true; L.innerHTML = ""; OV.sig = ""; } };
    if (!doc || !doc.body || !stage || !site || E.mode !== "edit" || !stage.clientWidth || site.contentDocument !== doc) return off();
    let items; try { items = ovItems(); } catch (x) { return off(); }
    if (!items.length) return off();
    const z = zf(), fr = site.getBoundingClientRect(), st = stage.getBoundingClientRect(), de = doc.documentElement;
    const vw = (de.clientWidth || doc.defaultView.innerWidth) * z, vh = (de.clientHeight || doc.defaultView.innerHeight) * z;
    const cl = Math.round(fr.left - st.left - stage.clientLeft + stage.scrollLeft), ct = Math.round(fr.top - st.top - stage.clientTop + stage.scrollTop);
    const boxes = [], mine = [];
    for (const it of items) {
      const S = OV_STYLE[it.kind]; let { x1, y1, x2, y2 } = ovRect(it);
      if (x2 - x1 < 1 && y2 - y1 < 1) continue;
      x1 *= z; y1 *= z; x2 *= z; y2 *= z;                               // page px → screen px (the frame may be zoomed)
      let g = S.gap;
      if (it.kind === "peer" && mine.some((m) => m.el === it.el || m.el.contains(it.el) || it.el.contains(m.el))) g += 3;   // never on top of my own box
      if (!S.inset) { x1 -= g + S.w; y1 -= g + S.w; x2 += g + S.w; y2 += g + S.w; }
      // all four sides stay on screen: a full-width section or a box at the page edge keeps its left and right lines
      x1 = Math.max(0, x1); x2 = Math.min(vw, x2);
      if (x2 - x1 < 2 * S.w) continue;
      if (it.kind !== "peer" && it.kind !== "hover") mine.push(it);
      boxes.push({ it, S, x: Math.round(x1), y: Math.round(y1), w: Math.round(x2) - Math.round(x1), h: Math.round(y2) - Math.round(y1) });
    }
    const sig = cl + "," + ct + "," + Math.round(vw) + "," + Math.round(vh) + "|" + boxes.map((b) => [b.it.kind, b.x, b.y, b.w, b.h, b.it.color || "", b.it.label || ""].join(",")).join("|");
    if (!L) { L = document.createElement("div"); L.id = "selov"; L.className = "selov"; L.setAttribute("aria-hidden", "true"); stage.appendChild(L); }
    if (sig === OV.sig && !L.hidden) return;
    OV.sig = sig; L.hidden = false;
    L.style.cssText = `left:${cl}px;top:${ct}px;width:${Math.round(vw)}px;height:${Math.round(vh)}px`;
    L.innerHTML = boxes.map((b) => {
      const S = b.S, c = b.it.color || S.c;
      const st2 = `left:${b.x}px;top:${b.y}px;width:${b.w}px;height:${b.h}px;border:${S.w}px ${S.dash ? "dashed" : "solid"} ${c}` + (S.halo ? `;box-shadow:0 0 0 3px ${S.halo}` : "");
      let tag = "";
      if (b.it.label) {                                                   // the name pill: on the box's top edge, inside the page
        const below = b.y < 22;
        tag = `<span class="sv-tag${below ? " in" : ""}" style="background:${c};left:${-S.w}px">${esc(b.it.label)}</span>`;
      }
      return `<div class="sv-b sv-${b.it.kind}" style="${st2}">${tag}</div>`;
    }).join("");
  }
  (function ovLoop() { try { drawOverlay(); } catch (x) {} try { gapLine(); } catch (x) {} requestAnimationFrame(ovLoop); })();
  // ---------- padding handles on the canvas (2026-10-24: "all padding can be visually changed — Framer does this
  // very well"): the selected element's padding shows as tinted bands with a handle on each side. Drag a handle to change
  // that side; Alt changes the opposite side too, Shift all four. The value shows while dragging; saved like the panel's. ----------
  const PAD = ["top", "right", "bottom", "left"];
  function drawPad(el) {
    let ov = $("padov");
    if (padDragging) return;                              // mid-drag: the handle under the cursor stays put
    if (!el || E.mode !== "edit" || active || !el.isConnected || el.hasAttribute("data-gs-ed-word") || blankSec(el)) { if (ov) ov.hidden = true; return; }   // an empty section: its handles would cross the drop area's words
    const r = el.getBoundingClientRect(); if (r.width < 24 || r.height < 16) { if (ov) ov.hidden = true; return; }
    if (!ov) { ov = document.createElement("div"); ov.id = "padov"; ov.className = "padov"; $("stage").appendChild(ov); }
    const fr = $("site").getBoundingClientRect(), st = $("stage").getBoundingClientRect(), cs = doc.defaultView.getComputedStyle(el);
    const P = PAD.map((k) => parseFloat(cs["padding" + k[0].toUpperCase() + k.slice(1)]) || 0);
    const z = zf(), x0 = (fr.left - st.left) / z + r.left, y0 = (fr.top - st.top + $("stage").scrollTop) / z + r.top;
    ov.hidden = false; ov.style.cssText = `left:${x0}px;top:${y0}px;width:${r.width}px;height:${r.height}px;zoom:${z};--pz-z:${z}`;
    ov.innerHTML = PAD.map((k, i) => `<div class="pz pz-${k}" style="${k === "top" ? `height:${P[0]}px` : k === "bottom" ? `height:${P[2]}px` : k === "left" ? `width:${P[3]}px` : `width:${P[1]}px`}"></div>`).join("") +
      PAD.map((k, i) => `<button type="button" class="ph-h ph-${k}${P[i] < 1 ? " zero" : ""}" data-side="${k}" title="Drag to change the ${k} padding (Alt: both sides, Shift: all sides)"
        style="${k === "top" ? `top:${Math.max(P[0] / 2, 16)}px` : k === "bottom" ? `bottom:${Math.max(P[2] / 2, 16)}px` : k === "left" ? `left:${Math.max(P[3] / 2, 16)}px` : `right:${Math.max(P[1] / 2, 16)}px`}"></button>`).join("") + `<span class="pz-v" hidden></span>`;
    ov._el = el; ov._pad = P;
    ov.onpointerover = (e) => { if (e.target.closest && e.target.closest(".ph-h, .gp-h, .wd-h")) gapHide(true); };   // on a handle: the + never covers it
    ov.querySelectorAll(".ph-h").forEach((h) => h.onpointerdown = (e) => padDrag(e, el, h.dataset.side, P));
    // text width (2026-11-09: "control its width using drag like Figma"): a heading or paragraph gets a handle on its
    // right edge (both edges when it's centred); drag it to set its width, double-click it to go back to the automatic width
    if (textWidthOk(el)) {
      const mid = centred(el, cs);
      ov.querySelectorAll(".ph-left, .ph-right").forEach((h) => { if (h.classList.contains("zero")) h.remove(); });   // no 0px side-padding handle on the edge
      (mid ? ["left", "right"] : ["right"]).forEach((side) => {
        const h = document.createElement("button"); h.type = "button"; h.className = "wd-h wd-" + side;
        h.title = "Drag to change the width · double-click for automatic width";
        h.onpointerdown = (e) => widthDrag(e, el, side, mid);
        h.ondblclick = async (e) => { e.preventDefault(); e.stopPropagation(); if (!window.Inspector) return;
          await Inspector.setFor(el, { width: "", "max-width": "" }); save(); requestAnimationFrame(() => { drawPad(el); placeBar(); }); };
        ov.appendChild(h);
      });
    }
    // the space BETWEEN stacked items (2026-10-24): in a row or column (flex / grid), each gap shows as a band with a
    // handle; dragging it changes the container's gap — every gap at once, like Framer's stacks
    const gaps = gapZones(el, cs, r);
    gaps.forEach((g) => {
      const z = document.createElement("div"); z.className = "gz gz-" + g.axis; z.style.cssText = `left:${g.x}px;top:${g.y}px;width:${g.w}px;height:${g.h}px`;
      const h = document.createElement("button"); h.type = "button"; h.className = "gp-h gp-" + g.axis; h.title = "Drag to change the space between these items";
      h.style.cssText = `left:${g.x + g.w / 2}px;top:${g.y + g.h / 2}px`;
      h.onpointerdown = (e) => gapDrag(e, el, g);
      g.zone = z; g.r0 = r; ov.appendChild(z); ov.appendChild(h);
    });
    // the item's edges belong to its resize handles (2026-11-12: "Manually size changing with mouse drag is not working"):
    // a padding or gap handle sitting on an edge (no padding there, a gap right at the side) caught the drag first, so the
    // edge changed the gap instead of the size. Such handles step aside; texts keep their own width handles.
    if (!/^(H[1-6]|P|LI|LABEL|BLOCKQUOTE|FIGCAPTION|DT|DD)$/.test(el.tagName) && !topSections().includes(el)) {
      const o = ov.getBoundingClientRect(), near = 12;
      ov.querySelectorAll(".ph-h, .gp-h").forEach((h) => { const b = h.getBoundingClientRect(), cx = (b.left + b.right) / 2, cy = (b.top + b.bottom) / 2;
        if (cx - o.left < near || o.right - cx < near || cy - o.top < near || o.bottom - cy < near) h.style.display = "none"; });
    }
  }
  function gapZones(el, cs, r, depth = 0) {
    const W = el.ownerDocument.defaultView;
    const flex = /flex/.test(cs.display), grid = /grid/.test(cs.display);
    const kids = [...el.children].filter((k) => { const kc = W.getComputedStyle(k); const kr = k.getBoundingClientRect();
      return kc.display !== "none" && !/^(absolute|fixed)$/.test(kc.position) && kr.width > 0 && kr.height > 0 && !/^(SCRIPT|STYLE|TEMPLATE|BR)$/.test(k.tagName); });
    // a section holding one wrapper: the wrapper's spacing is the section's (Framer shows the stack inside); anything
    // else shows only its OWN gaps — never a stack nested inside it (2026-10-27: selecting one stack showed the
    // buttons' and the proof row's spacing too). Select the inner stack to change its spacing.
    if (kids.length === 1 && depth < 2 && (el.hasAttribute("data-gs-section") || depth > 0)) return gapZones(kids[0], W.getComputedStyle(kids[0]), r, depth + 1);
    if (kids.length < 2) return [];
    const inner = (out) => out.slice(0, 24);
    if (!flex && !grid) {          // plain blocks stacked one under another: the space between two of them is their margins
      // 2026-11-24 ("all the items are inside one stack, still some space are moving, some not"): a box the panel shows
      // as a Stack is one here too — dragging any of its spaces sets its Gap (it becomes a real stack, every space follows),
      // never one pair of margins at a time
      const stack = !!(window.Inspector && Inspector.plainStack && Inspector.plainStack(el));
      const out = [];
      for (let i = 0; i < kids.length - 1; i++) {
        const a = kids[i].getBoundingClientRect(), b = kids[i + 1].getBoundingClientRect();
        if (b.top < a.bottom - 1 || W.getComputedStyle(kids[i]).display.startsWith("inline")) continue;
        out.push({ axis: "y", kind: stack ? "plain" : "margin", box: el, prop: "row-gap", a: kids[i], b: kids[i + 1], x: Math.min(a.left, b.left) - r.left, y: a.bottom - r.top,
                   w: Math.max(a.right, b.right) - Math.min(a.left, b.left), h: Math.max(2, b.top - a.bottom), cur: Math.round(b.top - a.bottom) });
      }
      return inner(out);
    }
    const out = [], seen = {};
    for (let i = 0; i < kids.length - 1; i++) {
      const a = kids[i].getBoundingClientRect(), b = kids[i + 1].getBoundingClientRect();
      const sameRow = Math.abs(a.top - b.top) < Math.min(a.height, b.height) / 2 && b.left >= a.right - 1;
      const axis = sameRow ? "x" : b.top >= a.bottom - 1 ? "y" : null;
      if (!axis || seen[axis + i % 1]) continue;
      // side by side = column gap, one above the other = row gap — also in a row that wraps onto a second line
      // (2026-10-24: dragging the space under a wrapped heading changed nothing)
      const prop = axis === "x" ? "column-gap" : "row-gap";
      // 2026-10-31: "Space between" spreads items further than the Gap, so the label said 0px over a big space
      // (and the panel showed the real one). Both now show the space you see; dragging it switches Distribute to Start.
      const gp = parseFloat(cs[prop === "row-gap" ? "rowGap" : "columnGap"]) || 0;
      const spreads = flex && /^space-/.test(cs.justifyContent) && (axis === "x") === !cs.flexDirection.startsWith("column");
      const shownGap = (d) => Math.max(gp, Math.round(d));
      if (axis === "x") out.push({ box: el, axis, prop, x: a.right - r.left, y: Math.min(a.top, b.top) - r.top, w: Math.max(2, b.left - a.right), h: Math.max(a.bottom, b.bottom) - Math.min(a.top, b.top), cur: shownGap(b.left - a.right), spread: spreads, a: kids[i], b: kids[i + 1] });
      else out.push({ box: el, axis, prop, x: Math.min(a.left, b.left) - r.left, y: a.bottom - r.top, w: Math.max(a.right, b.right) - Math.min(a.left, b.left), h: Math.max(2, b.top - a.bottom), cur: shownGap(b.top - a.bottom), spread: spreads, a: kids[i], b: kids[i + 1] });
    }
    return inner(out);
  }
  function gapDrag(e, sel, g) {
    e.preventDefault(); e.stopPropagation();
    if (g.kind === "margin") return marginDrag(e, sel, g);
    const el = g.box || sel;
    const ov = $("padov"), v = ov.querySelector(".pz-v"), hnd = e.currentTarget, sx = e.clientX, sy = e.clientY, g0 = g.cur;
    try { hnd.setPointerCapture(e.pointerId); } catch (x) {}
    padDragging = { el }; ov.classList.add("dragging", "gapping"); let nv = g0; const inline0 = el.style.getPropertyValue(g.prop), prio0 = el.style.getPropertyPriority(g.prop);
    const jc0 = el.style.getPropertyValue("justify-content"), jp0 = el.style.getPropertyPriority("justify-content");
    // 2026-10-31: the handle sometimes stood still — the space was the items' own margins, so the Gap (0) could not
    // shrink it and the handle never moved. Items' own margins along the stack fold into the Gap, so the space follows the mouse.
    // 2026-11-24: EVERY item's, not only the two beside this space — else the other spaces kept their margins on top
    // of the Gap and stood still while this one moved ("some space are moving, some not"). The Gap is the only space.
    const [ma, mb] = g.axis === "x" ? ["margin-right", "margin-left"] : ["margin-bottom", "margin-top"];
    const W = el.ownerDocument.defaultView, plain = g.kind === "plain";
    const items = [...el.children].filter((k) => { const kc = W.getComputedStyle(k); return kc.display !== "none" && !/^(absolute|fixed)$/.test(kc.position) && !/^(SCRIPT|STYLE|TEMPLATE|BR)$/.test(k.tagName); });
    const keep = [];
    items.forEach((k) => [ma, mb].forEach((p_) => { if (plain || (parseFloat(W.getComputedStyle(k).getPropertyValue(p_)) || 0) > 0.5) keep.push([k, p_, k.style.getPropertyValue(p_), k.style.getPropertyPriority(p_)]); }));
    // a plain box shows as the stack it becomes while dragging (display / direction back as they were after the drop)
    const lay0 = plain ? ["display", "flex-direction"].map((p_) => [p_, el.style.getPropertyValue(p_), el.style.getPropertyPriority(p_)]) : [];
    // (inline things — a button, a chip — keep their own width in it, as the panel's switch keeps them: inlineKeep)
    if (plain) { const ta = W.getComputedStyle(el).textAlign, as_ = /center/.test(ta) ? "center" : /right|end/.test(ta) ? "flex-end" : "flex-start";
      items.filter((k) => /^inline/.test(W.getComputedStyle(k).display)).forEach((k) => keep.push([k, "align-self", k.style.getPropertyValue("align-self"), k.style.getPropertyPriority("align-self"), as_])); }
    const follow = () => {                       // the band and the handle sit on the space as it is now
      if (!g.a || !g.b || !g.zone) return;
      const a = g.a.getBoundingClientRect(), b = g.b.getBoundingClientRect(), r = g.r0;
      if (g.axis === "x") { g.zone.style.left = (a.right - r.left) + "px"; g.zone.style.width = Math.max(2, b.left - a.right) + "px"; hnd.style.left = (a.right - r.left + Math.max(2, b.left - a.right) / 2) + "px"; }
      else { g.zone.style.top = (a.bottom - r.top) + "px"; g.zone.style.height = Math.max(2, b.top - a.bottom) + "px"; hnd.style.top = (a.bottom - r.top + Math.max(2, b.top - a.bottom) / 2) + "px"; }
    };
    const move = (ev) => {
      const d = (g.axis === "x" ? ev.clientX - sx : ev.clientY - sy) / zf();
      nv = Math.max(0, Math.round((g0 + d) / 2) * 2);
      if (plain) { el.style.setProperty("display", "flex", "important"); el.style.setProperty("flex-direction", "column", "important"); }
      el.style.setProperty(g.prop, nv + "px", "important");             // live, and above an earlier saved edit
      if (g.spread) el.style.setProperty("justify-content", "flex-start", "important");   // the Gap you drag is the space you get
      keep.forEach(([x, p_, , , to]) => x.style.setProperty(p_, to || "0px", "important"));
      follow();
      v.hidden = false; v.textContent = nv + "px"; vAt(v, ov, ev);
    };
    const up = async () => {
      hnd.removeEventListener("pointermove", move); hnd.removeEventListener("pointerup", up); hnd.removeEventListener("pointercancel", up);
      padDragging = null; ov.classList.remove("dragging", "gapping");
      if (g.spread) { if (jc0) el.style.setProperty("justify-content", jc0, jp0); else el.style.removeProperty("justify-content"); }
      keep.forEach(([x, p_, v0, p0]) => { if (v0) x.style.setProperty(p_, v0, p0); else x.style.removeProperty(p_); if (!x.getAttribute("style")) x.removeAttribute("style"); });
      lay0.forEach(([p_, v0, p0]) => { if (v0) el.style.setProperty(p_, v0, p0); else el.style.removeProperty(p_); });
      if (inline0) el.style.setProperty(g.prop, inline0, prio0); else { el.style.removeProperty(g.prop); if (!el.getAttribute("style")) el.removeAttribute("style"); }
      // the panel's own Gap path (Inspector setProp): a plain box becomes a stack, every item's own space along it goes,
      // one Gap holds them all
      if (nv !== g0 && window.Inspector) {
        await Inspector.setFor(el, { [plain ? "gap" : g.prop]: nv + "px" }); await Inspector.show(sel); save(); }   // the panel shows the new Gap too
      requestAnimationFrame(() => { drawPad(sel); placeBar(); });
    };
    hnd.addEventListener("pointermove", move); hnd.addEventListener("pointerup", up); hnd.addEventListener("pointercancel", up);
  }
  let padDragging = null;
  const TXTW = "p,h1,h2,h3,h4,h5,h6,blockquote,figcaption,label,dd,dt,li";
  function textWidthOk(el) {
    if (!el.matches || !el.matches(TXTW) || el.closest("a,button,nav,[data-gs-dd]")) return false;
    if (el.hasAttribute("data-gs-user") || el.hasAttribute("data-gs-free") || el.hasAttribute("data-gs-magic")) return false;   // the Text tool's own handles (shapes.js)
    const p = el.parentElement, W = el.ownerDocument.defaultView;
    return !(p && /flex/.test(W.getComputedStyle(p).display) && !W.getComputedStyle(p).flexDirection.startsWith("column"));   // a word in a row: its row decides
  }
  function centred(el, cs) {
    const p = el.parentElement; if (!p) return false;
    const pr = p.getBoundingClientRect(), r = el.getBoundingClientRect(), W = el.ownerDocument.defaultView, pc = W.getComputedStyle(p);
    const autoM = parseFloat(cs.marginLeft) > 0.5 && Math.abs(parseFloat(cs.marginLeft) - parseFloat(cs.marginRight)) < 2;
    const flexMid = /flex/.test(pc.display) && pc.flexDirection.startsWith("column") && /center/.test(cs.alignSelf === "auto" ? pc.alignItems : cs.alignSelf);
    return (autoM || flexMid) && Math.abs((r.left + r.right) / 2 - (pr.left + pr.right) / 2) < 3;
  }
  function widthDrag(e, el, side, mid) {
    e.preventDefault(); e.stopPropagation();
    const ov = $("padov"), v = ov.querySelector(".pz-v"), hnd = e.currentTarget, sx = e.clientX;
    const w0 = el.getBoundingClientRect().width, maxW = (el.parentElement || el).clientWidth || w0;
    const keep = ["width", "max-width"].map((k) => [k, el.style.getPropertyValue(k), el.style.getPropertyPriority(k)]);
    try { hnd.setPointerCapture(e.pointerId); } catch (x) {}
    padDragging = { el }; ov.classList.add("dragging", "widthing"); let nw = Math.round(w0);
    const move = (ev) => {
      const d = (ev.clientX - sx) / zf() * (side === "left" ? -1 : 1) * (mid ? 2 : 1);
      nw = Math.max(24, Math.min(Math.round(maxW), Math.round(w0 + d)));
      el.style.setProperty("width", nw + "px", "important"); el.style.setProperty("max-width", "100%", "important");   // live
      const r = el.getBoundingClientRect(), fr = $("site").getBoundingClientRect(), st = $("stage").getBoundingClientRect();   // the box follows, as drawPad places it
      ov.style.left = ((fr.left - st.left) / zf() + r.left) + "px"; ov.style.width = r.width + "px";
      v.hidden = false; v.textContent = "W " + nw + "px"; vAt(v, ov, ev);
    };
    const up = async () => {
      hnd.removeEventListener("pointermove", move); hnd.removeEventListener("pointerup", up); hnd.removeEventListener("pointercancel", up);
      padDragging = null; ov.classList.remove("dragging", "widthing");
      keep.forEach(([k, v0, p0]) => { if (v0) el.style.setProperty(k, v0, p0); else el.style.removeProperty(k); });
      if (!el.getAttribute("style")) el.removeAttribute("style");
      if (nw !== Math.round(w0) && window.Inspector) { await Inspector.setFor(el, { width: nw + "px", "max-width": "100%" }); save(); if (Inspector.show) Inspector.show(el); }
      requestAnimationFrame(() => { drawPad(el); placeBar(); });
    };
    hnd.addEventListener("pointermove", move); hnd.addEventListener("pointerup", up); hnd.addEventListener("pointercancel", up);
  }
  // the size number rides next to the cursor, where you are dragging — never in the middle of the box (2026-10-24)
  function vAt(v, ov, ev) {
    const o = ov.getBoundingClientRect();
    v.style.cssText = `left:${(ev.clientX - o.left) / zf() + 14}px;top:${(ev.clientY - o.top) / zf() - 30}px;transform:none`;
  }
  function padDrag(e, el, side, P0) {
    e.preventDefault(); e.stopPropagation();
    const ov = $("padov"), v = ov.querySelector(".pz-v"), i = PAD.indexOf(side), horiz = side === "left" || side === "right";
    const sx = e.clientX, sy = e.clientY;
    // the space follows the cursor (2026-11-11: "to reduce the space I drag up, but that increases it"): the bottom
    // handle moves with the box's bottom edge when the box grows with its content, so dragging down adds space there and up
    // takes it away; a box of fixed height keeps its edge, and then its content edge is what follows the cursor
    let dir = side === "top" || side === "left" ? 1 : -1;
    if (side === "bottom" || side === "right") {                       // (the right edge of a box that hugs its content too)
      const k = "padding-" + side, sz = () => side === "bottom" ? el.getBoundingClientRect().height : el.getBoundingClientRect().width;
      const s0 = sz(), pv = el.style.getPropertyValue(k), pp = el.style.getPropertyPriority(k);
      el.style.setProperty(k, (P0[i] + 20) + "px", "important");
      const grows = sz() > s0 + 10;
      if (pv) el.style.setProperty(k, pv, pp); else el.style.removeProperty(k);
      if (!el.getAttribute("style")) el.removeAttribute("style");
      if (grows) dir = 1;
    }
    const linked = (ev) => ev.shiftKey ? [0, 1, 2, 3] : ev.altKey ? [i, (i + 2) % 4] : [i];
    padDragging = { el, vals: P0.slice() }; const inline0 = PAD.map((k) => [el.style.getPropertyValue("padding-" + k), el.style.getPropertyPriority("padding-" + k)]);
    const hnd = e.currentTarget; try { hnd.setPointerCapture(e.pointerId); } catch (x) {}   // moves over the page still reach the handle
    ov.classList.add("dragging"); ov.dataset.side = side;
    const move = (ev) => {
      const d = Math.round((horiz ? ev.clientX - sx : ev.clientY - sy) * dir / zf()), nv = Math.max(0, Math.round((P0[i] + d) / 2) * 2);   // 2px steps
      padDragging.vals = P0.slice(); linked(ev).forEach((k) => { padDragging.vals[k] = nv; });
      PAD.forEach((k, j) => el.style.setProperty("padding-" + k, padDragging.vals[j] + "px", "important"));   // live, and above an earlier saved edit
      v.hidden = false; v.textContent = nv + "px"; v.dataset.side = side; vAt(v, ov, ev);
      ov.classList.toggle("all", ev.shiftKey); ov.classList.toggle("pair", ev.altKey && !ev.shiftKey);
    };
    const up = async () => {
      hnd.removeEventListener("pointermove", move); hnd.removeEventListener("pointerup", up); hnd.removeEventListener("pointercancel", up);
      const vals = padDragging.vals; padDragging = null;
      PAD.forEach((k, j) => { const [v0, p0] = inline0[j]; if (v0) el.style.setProperty("padding-" + k, v0, p0); else el.style.removeProperty("padding-" + k); });   // the page's own inline padding is never lost
      if (!el.getAttribute("style")) el.removeAttribute("style");
      ov.classList.remove("dragging", "all", "pair");
      if (vals.some((x, k) => x !== P0[k]) && window.Inspector) {
        const props = {}; PAD.forEach((k, j) => { if (vals[j] !== P0[j]) props["padding-" + k] = vals[j] + "px"; });
        await Inspector.setFor(el, props); save();
      }
      requestAnimationFrame(() => { drawPad(el); placeBar(); });
    };
    hnd.addEventListener("pointermove", move); hnd.addEventListener("pointerup", up); hnd.addEventListener("pointercancel", up);
  }
  function marginDrag(e, sel, g) {
    const ov = $("padov"), v = ov.querySelector(".pz-v"), hnd = e.currentTarget, sy = e.clientY, g0 = g.cur;
    try { hnd.setPointerCapture(e.pointerId); } catch (x) {}
    padDragging = { el: sel }; ov.classList.add("dragging", "gapping"); let nv = g0;
    const keep = [g.a.style.getPropertyValue("margin-bottom"), g.a.style.getPropertyPriority("margin-bottom"), g.b.style.getPropertyValue("margin-top"), g.b.style.getPropertyPriority("margin-top")];
    const move = (ev) => {
      nv = Math.max(0, Math.round((g0 + (ev.clientY - sy) / zf()) / 2) * 2);
      g.a.style.setProperty("margin-bottom", "0px", "important"); g.b.style.setProperty("margin-top", nv + "px", "important");   // live
      if (g.zone) { const a = g.a.getBoundingClientRect(), b = g.b.getBoundingClientRect(), h_ = Math.max(2, b.top - a.bottom); g.zone.style.top = (a.bottom - g.r0.top) + "px"; g.zone.style.height = h_ + "px"; hnd.style.top = (a.bottom - g.r0.top + h_ / 2) + "px"; }
      v.hidden = false; v.textContent = nv + "px"; vAt(v, ov, ev);
    };
    const up = async () => {
      hnd.removeEventListener("pointermove", move); hnd.removeEventListener("pointerup", up); hnd.removeEventListener("pointercancel", up);
      padDragging = null; ov.classList.remove("dragging", "gapping");
      [[g.a, "margin-bottom", keep[0], keep[1]], [g.b, "margin-top", keep[2], keep[3]]].forEach(([x, p_, v0, p0]) => {
        if (v0) x.style.setProperty(p_, v0, p0); else x.style.removeProperty(p_); if (!x.getAttribute("style")) x.removeAttribute("style"); });
      if (nv !== g0 && window.Inspector) {            // the space between two stacked items: the upper one's bottom margin 0, the lower one's top margin = the space
        await Inspector.setFor(g.a, { "margin-bottom": "0px" }); await Inspector.setFor(g.b, { "margin-top": nv + "px" }); await Inspector.show(sel); save();
      }
      requestAnimationFrame(() => { drawPad(sel); placeBar(); });
    };
    hnd.addEventListener("pointermove", move); hnd.addEventListener("pointerup", up); hnd.addEventListener("pointercancel", up);
  }
  // the space under the mouse gets a soft tint, only that one, so you see where you are; nothing while dragging (2026-10-24)
  function padHot(x, y) {
    const ov = $("padov"); if (!ov || ov.hidden) return;
    let hot = null;
    if (!padDragging) for (const z of ov.querySelectorAll(".pz, .gz")) { const r = z.getBoundingClientRect();
      if (r.width && r.height && x >= r.left && x <= r.right && y >= r.top && y <= r.bottom && (!hot || r.width * r.height < hot._a)) { hot = z; hot._a = r.width * r.height; } }
    ov.querySelectorAll(".hot").forEach((z) => z !== hot && z.classList.remove("hot")); if (hot) hot.classList.add("hot");
  }
  E.drawPad = drawPad;
  E.isTyping = () => !!active || !!padDragging;          // a quiet update never refreshes mid-edit
  function hideBars() {
    const po = $("padov"); if (po) po.hidden = true;
    $("edbar").hidden = true; barFor = null; $("sechip").hidden = true; hoverSec = null;
    const g = $("addsec"); if (g) g.hidden = true; gapAt = null;
    if (E.mode !== "edit" && $("addPop")) $("addPop").remove();
  }
  // a click anywhere on the canvas outside the page (or on the browser bar) clears the selection
  $("stage").addEventListener("pointerdown", (e) => {
    // the editor's own controls on the canvas are not "empty canvas" (Add section stopped working: this cleared its spot)
    if (E.mode !== "edit" || e.target.closest("#edbar, #sechip, #addsec, #padov, #wandov, select, .url")) return;
    stopEdit(); E.select(null); $("sechip").hidden = true; hoverSec = null;
  });
  // the hover name chip ("Hero Area", "Text"…) is gone (2026-11-09: "remove this hint box completely"): the hover box
  // already shows what a click picks, and Layers names it
  function showSecChip() { $("sechip").hidden = true; }
  // ---------- "+ Add section" on the line between two sections (2026-10-22): describe it, or give a reference picture ----------
  let gapAt = null;
  function gapMove(e) {
    if (E.mode !== "edit" || E.live || $("addPop")) return;
    if (padDragging || e.buttons) return gapHide(true);    // any drag (padding, gap, width, a move, a resize, a selection): the + never sits in the way
    const tops = topSections(); let hit = null;
    for (let i = 0; i < tops.length - 1; i++) {
      const y = tops[i].getBoundingClientRect().bottom;
      if (Math.abs(e.clientY - y) < 18) { hit = { i, y }; break; }
    }
    if (!hit) return gapHide();
    gapAt = { i: hit.i, before: tops[hit.i + 1], after: tops[hit.i] };
    let g = $("addsec");
    if (!g) {
      g = document.createElement("div"); g.id = "addsec"; g.className = "addsec";
      g.innerHTML = `<i></i><button type="button">${BI('<path d="M12.001 5.00003V19.002" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="1.5"/><path d="M19.002 12.002L4.99998 12.002" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="1.5"/>')}</button>`;
      g.querySelector("button").setAttribute("aria-label", "Add section"); g.querySelector("button").title = "Add section";   // only the + (2026-12-02: "Keep only the plus there"); the name is a tooltip
      $("stage").appendChild(g);
      const btn = g.querySelector("button"); let at = null;
      btn.onpointerdown = () => { at = gapAt; };                  // the spot as it was when pressed
      btn.onclick = () => { const a = at || gapAt; at = null; addBlankSection(a); };     // (a keyboard Enter later uses the spot shown then)
    }
    const fr = $("site").getBoundingClientRect(), st = $("stage").getBoundingClientRect();
    g.style.top = fr.top - st.top + hit.y * zf() + $("stage").scrollTop + "px"; g.style.left = fr.left - st.left + "px"; g.style.width = fr.width + "px"; g.hidden = false;
    gapLine();
    // only a small round + on the line (2026-12-02: the "Add section" pill covered the padding handles of the sections
    // above and below); it moves sideways off any padding / gap / width handle it would touch
    const b = g.querySelector("button"); b.style.setProperty("--ax", "0px");
    // (handles that show: not a 0px side's hidden one, not while the panel quiets them; and never past the frame's edges)
    const hs = document.body.classList.contains("sel-quiet") ? [] : [...document.querySelectorAll("#padov:not([hidden]) .ph-h:not(.zero), #padov:not([hidden]) .gp-h, #padov:not([hidden]) .wd-h")].map((h) => h.getBoundingClientRect()).filter((r) => r.width && r.height);
    const room = Math.max(0, fr.width / 2 - 20);
    if (hs.length) for (let k = 0, ax = 0; k < 8; k++) {
      const r = b.getBoundingClientRect();
      if (!hs.some((h) => h.left < r.right + 8 && h.right > r.left - 8 && h.top < r.bottom + 8 && h.bottom > r.top - 8)) break;
      ax = (k % 2 ? -1 : 1) * (Math.floor(k / 2) + 1) * 44;
      if (Math.abs(ax) > room) { b.style.setProperty("--ax", "0px"); break; }    // no room beside them: centred (the handles sit above the + anyway)
      b.style.setProperty("--ax", ax + "px");
    }
  }
  // a selected section above or below (alone or in a multi-select) already draws its box edge on this line: no second blue
  // line next to it (the owner's screenshot 2026-12-02 showed a double line there). Checked every frame (ovLoop), so a click,
  // Layers or a shortcut that changes the selection while the + shows never leaves it stale; two attribute reads, only while shown
  function gapLine() {
    const g = $("addsec"); if (!g || g.hidden || !gapAt) return;
    const on = [gapAt.after, gapAt.before].some((x) => x && x.isConnected && (x.hasAttribute("data-gs-ed-sel") || x.hasAttribute("data-gs-ed-multi")));
    if (g.classList.contains("on-sel") !== on) g.classList.toggle("on-sel", on);
  }
  // force: also while the pointer is on the + (a padding handle was reached, the canvas changed size)
  function gapHide(force) { const g = $("addsec"); if (g && !$("addPop") && (force === true || !g.matches(":hover"))) g.hidden = true; }
  // ---------- the canvas changed size (device, zoom, a resized window or panel, the page's own height): what is placed once —
  // the Add section line, the padding handles, the toolbar — is placed again for the new boxes, never left at the old ones
  // (2026-12-02: "When I sometime change device, this kind of blue line comes": a desktop-wide line and handles over Phone)
  // inPage: only the page's own height changed (a late picture, a co-editor's change): the + stays if the pointer is on it
  let geoRaf = 0;
  function geoChanged(inPage) {
    const g = $("addsec"); if (!(inPage === true && g && g.matches(":hover"))) { gapHide(true); gapAt = null; }
    cancelAnimationFrame(geoRaf);
    geoRaf = requestAnimationFrame(() => {
      const ov = $("padov");
      if (ov && !ov.hidden && !padDragging) { const el = ov._el;
        if (!(el && el.isConnected && doc && el.ownerDocument === doc)) ov.hidden = true;
        else if (el !== barFor) drawPad(el); }                     // (the selected one: placeBar below draws it, once)
      try { placeBar(); } catch (x) {}
    });
  }
  E.geoChanged = geoChanged;
  const geoRO = window.ResizeObserver ? new ResizeObserver(() => geoChanged()) : null;
  E.geoForget = () => { if (geoIn) { try { geoIn.disconnect(); } catch (x) {} geoIn = null; } };   // a page left: its observer goes with it
  let geoIn = null;                                         // the observer inside the page (its own window's)
  function geoWatch() {
    if (!geoRO) return;
    geoRO.disconnect(); ["stage", "frameWrap", "site"].forEach((id) => { const x = $(id); if (x) geoRO.observe(x); });
    if (geoIn) { try { geoIn.disconnect(); } catch (x) {} geoIn = null; }
    try { if (doc && doc.defaultView.ResizeObserver) { geoIn = new doc.defaultView.ResizeObserver(() => geoChanged(true)); geoIn.observe(doc.documentElement); if (doc.body) geoIn.observe(doc.body); } } catch (x) {}
  }
  geoWatch(); addEventListener("resize", geoChanged);
  $("stage").addEventListener("pointerdown", (e) => { if (e.target.closest && e.target.closest("#padov")) gapHide(true); }, true);   // a handle grabbed: the + goes
  // A reference image only shows the layout: anything over ~16 megapixels or 15 MB (a tall Figma frame at 2x) is scaled down
  // in the browser to fit the workspace's photo limits (20 MB, 40 MP), instead of being refused there.
  async function refFit(f) {
    try {
      if (!window.createImageBitmap || /gif|svg/.test(f.type)) return f;
      const bm = await createImageBitmap(f), px = bm.width * bm.height, MAX = 16e6;
      if (px <= MAX && f.size <= 15 * 1024 * 1024) { bm.close && bm.close(); return f; }
      const k = Math.min(1, Math.sqrt(MAX / px), 4096 / bm.width), c = document.createElement("canvas");
      c.width = Math.max(1, Math.round(bm.width * k)); c.height = Math.max(1, Math.round(bm.height * k));
      const x = c.getContext("2d"); x.fillStyle = "#fff"; x.fillRect(0, 0, c.width, c.height); x.drawImage(bm, 0, 0, c.width, c.height); bm.close && bm.close();
      const b = await new Promise((ok) => c.toBlob(ok, "image/jpeg", 0.88));
      return b ? new File([b], f.name.replace(/\.[^.]+$/, "") + ".jpg", { type: "image/jpeg" }) : f;
    } catch (e) { return f; }
  }
  // ---------- Add section (2026-11-09: "it will create a blank section; in the middle of it a single AI wand button that
  // works like the current system"): a click puts an empty section in the gap and picks it, so it can be built by hand
  // (Text, Shapes, Blocks) or by the AI from the wand in its middle. The wand only shows while the section is empty. ----------
  function addBlankSection(at) {
    if (!at || !at.before || !at.before.isConnected) return;
    if (window.Collab && Collab.readOnly) return Collab.roSave();
    stopEdit(); E.markStep();
    const sec = doc.createElement("section"), id = "section-" + Math.random().toString(36).slice(2, 6);
    sec.setAttribute("data-gs-section", id);
    // the same breathing room as the section next to it: its top/bottom padding and the width of its content column, so what
    // is dropped in lines up with the rest of the page instead of touching the edges
    const nb = at.before, W = doc.defaultView, cs = W.getComputedStyle(nb), nr = nb.getBoundingClientRect();
    const py = 120;                     // 2026-11-09: 120px top and bottom, a light grey so it stands apart from the others
    const col = [...nb.querySelectorAll(":scope > *, :scope > * > *")].map((k) => k.getBoundingClientRect()).filter((r) => r.width > 200 && r.width < nr.width - 20).sort((x, y) => y.width - x.width)[0];
    const cw = col ? Math.round(col.width) : Math.round(nr.width - 48);
    sec.setAttribute("style", `padding:${py}px max(24px, calc((100% - ${cw}px) / 2));background-color:#f4f4f5;display:flex;flex-direction:column;align-items:center;gap:16px`);   // a centred stack (2026-11-09)
    at.before.before(sec);
    // a header that floats over the page (fixed / absolute / sticky) would cover its top: start below it
    // (2026-11-09: "don't overlap on existing section")
    const sr = sec.getBoundingClientRect();
    const over = topSections().filter((k) => k !== sec && /fixed|absolute|sticky/.test(W.getComputedStyle(k).position))
      .map((k) => k.getBoundingClientRect()).filter((r) => r.bottom > sr.top && r.top <= sr.top + 4 && r.height < 400).reduce((m, r) => Math.max(m, r.bottom - sr.top), 0);
    if (over > 0) sec.style.paddingTop = Math.ceil(over) + py + "px";
    const g = $("addsec"); if (g) g.hidden = true; gapAt = null;
    nameSections(topSections()); save(); E.select(sec);
    toast("Empty section added. Drop an element into it, or ask the AI to design it.");
  }
  E.addBlankSection = addBlankSection;
  const blankSec = (x) => !!x && x.isConnected && !x.children.length && !x.textContent.trim() && !/url\(/.test(x.style.backgroundImage || "");
  // the empty section's drop area (2026-11-09: "a dotted area; inside it: Drop an element here, or Ask AI to design it"):
  // drawn over the page, never in it. The box lets drags through to the page (Blocks drop into the section); only its two
  // links take clicks: "Drop an element here" opens Blocks, "Ask AI to design it" opens the AI box for this section.
  const WAND = { k: null, blank: [], others: [] };
  function drawWand() {
    const stage = $("stage"), site = $("site"); let L = $("wandov");
    const off = () => { if (L && !L.hidden) { L.hidden = true; L.innerHTML = ""; L._sig = ""; } };
    if (!doc || !doc.body || !stage || !site || E.mode !== "edit" || E.live || !stage.clientWidth || site.contentDocument !== doc) return off();
    // the sections and which are empty: worked out again only when the page changed (domVer); no empty section → nothing to do
    const k = domVer();
    if (WAND.k !== k) { WAND.k = k; const tops = topSections(); WAND.blank = tops.filter(blankSec); WAND.others = WAND.blank.length ? tops.filter((x) => !blankSec(x)) : []; }
    if (!WAND.blank.length) return off();
    const z = zf(), fr = site.getBoundingClientRect(), st = stage.getBoundingClientRect(), de = doc.documentElement;
    const vw = de.clientWidth * z, vh = de.clientHeight * z, IN = 14;
    // the dotted area never covers another section (a header floating over the page, a sticky bar): it starts below / ends above it
    const others = WAND.others.map((k) => k.getBoundingClientRect()).filter((r) => r.width && r.height);
    const list = WAND.blank.map((x) => { const r = x.getBoundingClientRect(); let t = r.top, b = r.bottom;
        others.forEach((k) => { if (k.right <= r.left || k.left >= r.right || k.bottom <= t || k.top >= b) return;
          if (k.top <= t + 1) t = Math.max(t, k.bottom); else if (k.bottom >= b - 1) b = Math.min(b, k.top); });
        return { x, l: r.left * z + IN, t: t * z + IN, r: r.right * z - IN, b: b * z - IN }; })
      .filter((o) => o.b > 0 && o.t < vh && o.r - o.l > 60 && o.b - o.t > 60);
    if (!list.length) return off();
    const cl = Math.round(fr.left - st.left - stage.clientLeft + stage.scrollLeft), ct = Math.round(fr.top - st.top - stage.clientTop + stage.scrollTop);
    const sig = cl + "," + ct + "," + Math.round(vw) + "," + Math.round(vh) + "|" + list.map((o) => [o.l, o.t, o.r, o.b].map(Math.round).join(",")).join("|");
    if (!L) { L = document.createElement("div"); L.id = "wandov"; L.className = "wandov"; stage.appendChild(L); }
    if (L._sig === sig && !L.hidden) return;
    L._sig = sig; L.hidden = false; L.style.cssText = `left:${cl}px;top:${ct}px;width:${Math.round(vw)}px;height:${Math.round(vh)}px`;
    while (L.children.length > list.length) L.lastChild.remove();
    list.forEach((o, i) => {
      let b = L.children[i];
      if (!b) { b = document.createElement("div"); b.className = "blankph";
        b.innerHTML = `<div class="bp-in"><button type="button" class="bp-ic" aria-label="Add an element" aria-haspopup="menu" title="Add an element"><svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" aria-hidden="true"><path d="M12 5v14M5 12h14"/></svg></button>
          <button type="button" class="bp-drop">Drop an element here</button>
          <span class="bp-or">or <button type="button" class="bp-ai">Ask AI to design it</button></span></div>`;
        b.querySelector(".bp-drop").onclick = (e) => { e.stopPropagation(); blankMenu(b, b.querySelector(".bp-ic")); };   // the words open the same menu as the +
        b.querySelector(".bp-ai").onclick = (e) => { e.stopPropagation(); wandFor(b._sec, e.currentTarget); };
        b.querySelector(".bp-ic").onclick = (e) => { e.stopPropagation(); blankMenu(b, e.currentTarget); };
        L.appendChild(b); }
      b._sec = o.x;
      const t = Math.max(o.t, 0), bt = Math.min(o.b, vh);            // the part on screen keeps its words in view
      b.style.cssText = `left:${Math.round(o.l)}px;top:${Math.round(o.t)}px;width:${Math.round(o.r - o.l)}px;height:${Math.round(o.b - o.t)}px`;
      b.querySelector(".bp-in").style.top = Math.round((t + bt) / 2 - o.t) + "px";
    });
  }
  (function wandLoop() { try { drawWand(); } catch (x) {} requestAnimationFrame(wandLoop); })();
  // the + in an empty section (2026-11-09): a short menu — Text, Image, Shape, or the Blocks panel
  function blankMenu(ph, btn) {
    const old = $("bpMenu"); if (old) { old._close(); if (old._btn === btn) return; }    // the × (or the words again) closes it
    const m = document.createElement("div"); m.id = "bpMenu"; m.className = "bpmenu"; m.setAttribute("role", "menu"); m._btn = btn;
    const I = (d) => `<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
    const items = [
      ["text", "Text", I('<path d="M5 7V5h14v2M12 5v14M9 19h6"/>')],
      ["image", "Image", I('<rect x="3" y="4" width="18" height="16" rx="3"/><circle cx="8.5" cy="9.5" r="1.5"/><path d="M21 16l-5-5-9 9"/>')],
      ["rect", "Shape", I('<rect x="4" y="4" width="16" height="16" rx="2"/>')],
    ];
    m.innerHTML = items.map(([k, n, ic]) => `<button type="button" role="menuitem" data-k="${k}">${ic}<span>${n}</span></button>`).join("") +
      `<i class="bpm-sep"></i><button type="button" role="menuitem" data-k="blocks">${I('<rect x="3" y="3" width="7" height="7" rx="1.5"/><rect x="14" y="3" width="7" height="7" rx="1.5"/><rect x="3" y="14" width="7" height="7" rx="1.5"/><rect x="14" y="14" width="7" height="7" rx="1.5"/>')}<span>Use Blocks</span></button>`;
    document.body.appendChild(m);
    const r = btn.getBoundingClientRect();
    m.style.left = Math.max(8, Math.min(r.left + r.width / 2 - m.offsetWidth / 2, innerWidth - m.offsetWidth - 8)) + "px";
    m.style.top = (r.bottom + 8 + m.offsetHeight > innerHeight ? r.top - 8 - m.offsetHeight : r.bottom + 8) + "px";
    const opener = ph.querySelector(".bp-drop");
    btn.classList.add("open"); btn.setAttribute("aria-label", "Close"); btn.title = "Close";       // open: the + turns into a ×
    const pageDoc = doc;
    const close = () => { m.remove(); btn.classList.remove("open"); btn.setAttribute("aria-label", "Add an element"); btn.title = "Add an element";
      document.removeEventListener("pointerdown", off, true); removeEventListener("keydown", esc0, true);
      if (pageDoc) { pageDoc.removeEventListener("pointerdown", off, true); pageDoc.removeEventListener("keydown", esc0, true); } };
    m._close = close;
    // a click anywhere else closes it: in the builder or on the page itself (the page is its own frame, so it is listened to as well)
    const off = (e) => { const t = e.target; if (m.contains(t) || btn.contains(t) || (opener && opener.contains(t))) return; close(); };
    const esc0 = (e) => { if (e.key === "Escape") { e.stopPropagation(); close(); } };
    setTimeout(() => { document.addEventListener("pointerdown", off, true); addEventListener("keydown", esc0, true);
      if (pageDoc) { pageDoc.addEventListener("pointerdown", off, true); pageDoc.addEventListener("keydown", esc0, true); } }, 0);
    m.querySelectorAll("[data-k]").forEach((x) => x.onclick = () => {
      const k = x.dataset.k; close();
      // the empty section is picked, so what is added from Blocks (a ready section) goes into it (QA session 7 BUG-03)
      if (k === "blocks") { if (ph._sec && ph._sec.isConnected) E.select(ph._sec); if (window.showPagesPanel) showPagesPanel("blocks"); return; }
      const pr = ph.getBoundingClientRect();                         // the middle of the empty section, on screen
      const ok = window.Draw && Draw.dropAt && Draw.dropAt(k, pr.left + pr.width / 2, pr.top + pr.height / 2);
      if (!ok) toast("Couldn't add it here. Try dragging it in from the Blocks panel.");
    });
    const first = m.querySelector("button"); if (first) first.focus();
  }
  function wandFor(sec, btn) {
    if (!sec || !sec.isConnected || $("addPop")) return;
    const tops = topSections(), i = tops.indexOf(sec);
    addSectionForm({ after: tops[i - 1] || null, before: tops[i + 1] || null, blank: sec, anchor: btn });
  }
  function addSectionForm(at) {
    if (!at) return;
    const g = at.anchor ? null : $("addsec"), w = document.createElement("div"); w.id = "addPop"; w.className = "addpop";
    const a = at.after ? E.nameOf(at.after) : "", b = at.before ? E.nameOf(at.before) : ""; let file = null;
    const where = a && b ? `Between ${esc(a)} and ${esc(b)}` : a ? `After ${esc(a)}` : b ? `Before ${esc(b)}` : "On this page";
    w.innerHTML = `<div class="ap-head"><b>${at.blank ? "Build this section with AI" : "New section"}</b><span>${where}</span></div>
      <textarea id="apText" rows="3" placeholder="What should it show? e.g. Three reviews from guests, with their photo and a star rating"></textarea>
      <label class="ap-drop" id="apDrop"><input type="file" accept="image/*" hidden><span class="ap-ic">${BI('<circle cx="7.5" cy="7.5" r="1.5" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="1.5"/><path d="M2.5 12C2.5 7.52166 2.5 5.28249 3.89124 3.89124C5.28249 2.5 7.52166 2.5 12 2.5C16.4783 2.5 18.7175 2.5 20.1088 3.89124C21.5 5.28249 21.5 7.52166 21.5 12C21.5 16.4783 21.5 18.7175 20.1088 20.1088C18.7175 21.5 16.4783 21.5 12 21.5C7.52166 21.5 5.28249 21.5 3.89124 20.1088C2.5 18.7175 2.5 16.4783 2.5 12Z" stroke="currentColor" stroke-width="1.5"/><path d="M5 21C9.37246 15.775 14.2741 8.88406 21.4975 13.5424" stroke="currentColor" stroke-width="1.5"/>')}</span>
        <span class="ap-t"><b>Add a reference image</b><i>Optional. We copy its layout, in your site's own style.</i></span></label>
      <div class="ap-acts"><button class="btn sm" data-x>Cancel</button><button class="btn sm light" data-go>${BI('<path d="M15 2L15.5387 4.39157C15.9957 6.42015 17.5798 8.00431 19.6084 8.46127L22 9L19.6084 9.53873C17.5798 9.99569 15.9957 11.5798 15.5387 13.6084L15 16L14.4613 13.6084C14.0043 11.5798 12.4202 9.99569 10.3916 9.53873L8 9L10.3916 8.46127C12.4201 8.00431 14.0043 6.42015 14.4613 4.39158L15 2Z" stroke="currentColor" stroke-linejoin="round" stroke-width="1.5"/><path d="M7 12L7.38481 13.7083C7.71121 15.1572 8.84275 16.2888 10.2917 16.6152L12 17L10.2917 17.3848C8.84275 17.7112 7.71121 18.8427 7.38481 20.2917L7 22L6.61519 20.2917C6.28879 18.8427 5.15725 17.7112 3.70827 17.3848L2 17L3.70827 16.6152C5.15725 16.2888 6.28879 15.1573 6.61519 13.7083L7 12Z" stroke="currentColor" stroke-linejoin="round" stroke-width="1.5"/>')}Create section</button></div>`;
    document.body.appendChild(w);
    const r = (at.anchor || g.querySelector("button")).getBoundingClientRect(), W = 380;
    w.style.left = Math.max(10, Math.min(r.left + r.width / 2 - W / 2, innerWidth - W - 10)) + "px";
    w.style.top = (r.bottom + 10 + 330 > innerHeight ? Math.max(10, r.top - 340) : r.bottom + 10) + "px";
    const ta = w.querySelector("#apText"), drop = w.querySelector("#apDrop"), inp = drop.querySelector("input");
    const setFile = (f) => {
      if (!f || !/^image\//.test(f.type)) return; if (f.size > 60 * 1024 * 1024) return gsAlert("That image is over 60 MB.", { title: "Image too big" });
      file = f; drop.classList.add("has");
      drop.querySelector(".ap-ic").innerHTML = `<img alt="" src="${URL.createObjectURL(f)}">`;
      drop.querySelector(".ap-t").innerHTML = `<b>${esc(f.name)}</b><i>We copy its layout, in your site's own style. <u>Change</u></i>`;
    };
    inp.onchange = () => setFile(inp.files[0]);
    drop.ondragover = (e) => { e.preventDefault(); drop.classList.add("over"); }; drop.ondragleave = () => drop.classList.remove("over");
    drop.ondrop = (e) => { e.preventDefault(); drop.classList.remove("over"); setFile(e.dataTransfer.files[0]); };
    const close = () => { w.remove(); document.removeEventListener("pointerdown", off, true); if (g) g.hidden = true; };
    const off = (e) => { if (!w.contains(e.target) && !(g && g.contains(e.target)) && !(at.anchor && at.anchor.contains(e.target))) close(); };
    setTimeout(() => document.addEventListener("pointerdown", off, true), 0);
    w.querySelector("[data-x]").onclick = close;
    w.addEventListener("keydown", (e) => { if (e.key === "Escape") close(); if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) w.querySelector("[data-go]").click(); });
    w.querySelector("[data-go]").onclick = async () => {
      const what = ta.value.trim();
      if (!what && !file) { ta.focus(); ta.classList.add("need"); return; }
      const go = w.querySelector("[data-go]"); go.disabled = true; go.innerHTML = `<span class="spin"></span> Starting`;
      let ref = "", refName = "";
      const reset = () => { go.disabled = false; go.textContent = "Create section"; };
      if (file) {
        const send = await refFit(file);          // big design exports (tall Figma frames) are made smaller first: the AI only needs the layout
        let up, d = {};
        try { up = await fetch(`${P}/w/${GS.ws.id}/api/upload?name=${encodeURIComponent(send.name)}`, { method: "POST", body: send, headers: { "X-GSW": "1", ...(window.siteHdr ? siteHdr() : {}) }, credentials: "same-origin" }); d = await up.json().catch(() => ({})); } catch (e) { up = null; }
        if (!up || !up.ok || !d.saved) { reset(); return gsAlert(d.message || "Couldn't upload that image. Check your connection and try again.", { title: "Image not added" }); }
        refName = d.saved;
        ref = ` Use my reference image uploads/${d.saved} for the layout only (how things are arranged), never its colors, fonts or words.`;
      }
      const pg = E.page.replace(/\.html$/, "");
      const sa = at.after ? at.after.getAttribute("data-gs-section") || a : "", sb = at.before ? at.before.getAttribute("data-gs-section") || b : "";
      stopEdit(); E.select(null);
      if (at.blank) {                                   // the empty section is in the saved page first, so the AI finds it
        if (!at.blank.isConnected || !blankSec(at.blank)) { reset(); close(); return toast("That section isn't empty any more."); }
        E.dirty = true; await E.flush();
        {                                               // the fast path (tokens first, one quick answer; a picture read by Haiku first)
          close(); const blank = at.blank;
          return fastAi("new", blank, what || "a section in the layout of the reference picture", () => zoneSend(blank, `On the ${pg} page, the empty section data-gs-section="${blank.getAttribute("data-gs-section")}" is where a new section goes: build it there, in place of that empty section (keep its data-gs-section name). It should show: ${what || "what the reference image shows"}. Build it in this site's own style: its colors, fonts, spacing and components. Change nothing else.${ref}`), refName);
        }
      }
      // the popover stays open until the request is really sent: a refusal (AI not connected, site still coming in, busy) is shown here
      const spot = at.blank ? `the empty section data-gs-section="${at.blank.getAttribute("data-gs-section")}"${sa && sb ? ` (between the "${sa}" and "${sb}" sections)` : ""} is where a new section goes: build it there, in place of that empty section (keep its data-gs-section name).`
        : `add a new section between the "${sa}" section and the "${sb}" section.`;
      const ok = await window.sendMsg(`On the ${pg} page, ${spot} ${what ? "It should show: " + what + "." : "Work out what it should show from the reference image and this business."}${ref} Build it in this site's own style: its colors, fonts, spacing and components. Change nothing else.`);
      if (ok === true) return close();
      reset();
      const why = ($("compNote") && $("compNote").textContent) || "Couldn't send. Try again.";
      gsAlert(/^(Connect your AI plan first|Add your AI first)/.test(why || "") ? (window.webAI && webAI() ? "Add your AI first (Bilvo AI or an API key in Settings → AI tools), then click Create section again." : "Connect your AI first (in the chat on the left), then click Create section again.") : why, { title: "Section not started" });
    };
    setTimeout(() => ta.focus(), 30);
  }
  async function secAction(sec, a) {
    if (a === "ai") return askAi(sec, false);
    if (a === "del" && !(await gsConfirm("You can bring it back with Undo.", { title: `Delete the ${E.nameOf(sec)} section?`, yes: "Delete section", danger: true }))) return;
    if (a === "del") E.markStep();
    if (a === "up" && sec.previousElementSibling) sec.parentNode.insertBefore(sec, sec.previousElementSibling);
    if (a === "down" && sec.nextElementSibling) sec.parentNode.insertBefore(sec.nextElementSibling, sec);
    if (a === "dup") { const c = sec.cloneNode(true); uniqIds(c); if (c.hasAttribute("data-gs-section")) c.setAttribute("data-gs-section", c.getAttribute("data-gs-section") + "-copy"); sec.after(c); if (window.Inspector && Inspector.reId) Inspector.reId(c); }
    if (a === "del") { sec.remove(); $("sechip").hidden = true; hoverSec = null; save(); return; }
    nameSections(topSections()); save();
  }

  // ---------- tabs, accordions and Monthly/Yearly prices: a small switcher shows each state so every one can be edited ----------
  // Edit mode runs the page without its scripts, so a hidden tab or the yearly prices would stay out of reach. Each group
  // gets a bar above it; choosing a state only marks the page for the editor (data-gs-ed-*), which saving strips again —
  // except text typed into a non-default variant, which is written back into its data-<variant> attribute.
  let states = [];
  // show a hidden panel with its own layout (grid, flex…): read it with hidden off, then pin it for the editor only
  function showPanel(p, on) {
    if (on && !p.hasAttribute("data-gs-ed-show")) {
      p.removeAttribute("hidden"); const disp = doc.defaultView.getComputedStyle(p).display; p.setAttribute("hidden", "");
      if (!p.hasAttribute("data-gs-ed-style")) p.setAttribute("data-gs-ed-style", p.getAttribute("style") || "");
      p.setAttribute("data-gs-ed-show", ""); p.style.setProperty("display", disp === "none" ? "block" : disp, "important");
    } else if (!on && p.hasAttribute("data-gs-ed-show")) {
      const o = p.getAttribute("data-gs-ed-style"); o ? p.setAttribute("style", o) : p.removeAttribute("style");
      p.removeAttribute("data-gs-ed-style"); p.removeAttribute("data-gs-ed-show");
    }
  }
  const cap = (x) => x.replace(/[-_]+/g, " ").replace(/^./, (c) => c.toUpperCase());
  function scanStates() {
    states = []; if (!doc) return drawStates();
    // tabs: role="tablist" with role="tab" pointing at its panels
    doc.querySelectorAll('[role="tablist"]').forEach((list) => {
      const tabs = [...list.querySelectorAll('[role="tab"]')]; if (tabs.length < 2) return;
      const wrap = list.closest("[data-tabs]") || list.parentElement;
      const panels = tabs.map((t, i) => doc.getElementById(t.getAttribute("aria-controls") || "") || [...wrap.querySelectorAll('[role="tabpanel"]')][i]);
      if (!panels.some(Boolean)) return;
      const on = Math.max(0, panels.findIndex((p) => p && !p.hidden));
      // the page's own "selected" look: classes the open tab (or its row) has and the others don't
      const rowOf = (t) => t.closest("li") && list.contains(t.closest("li")) ? t.closest("li") : t;
      const look = (el, others) => [...el.classList].filter((c) => others.every((o) => !o.classList.contains(c)));
      const onTab = tabs[Math.max(0, panels.findIndex((p) => p && !p.hidden))];
      const tabLook = look(onTab, tabs.filter((t) => t !== onTab)), rowLook = rowOf(onTab) !== onTab ? look(rowOf(onTab), tabs.filter((t) => t !== onTab).map(rowOf)) : [];
      const keepCls = (el) => { if (!el.hasAttribute("data-gs-ed-cls0")) el.setAttribute("data-gs-ed-cls0", el.getAttribute("class") || ""); };
      states.push({ kind: "tabs", el: list, tabs, scope: list.closest("[data-gs-section],section") || list.parentElement, names: tabs.map((t, i) => { const w = t.textContent.trim().replace(/\s+/g, " ").replace(/^\d+[.)]?\s*/, "");
          const short = w.split(" ").slice(0, 3).join(" "); return w ? `${i + 1}. ${short.length > 18 ? short.slice(0, 18) : short}${short.length < w.length ? "…" : ""}` : "Tab " + (i + 1); }), cur: on,
        set(i) {
          panels.forEach((p, j) => { if (!p) return; p.removeAttribute("data-gs-ed-hidepanel");
            if (j === i && p.hasAttribute("data-gs-ed-offslide")) { p.setAttribute("data-gs-ed-slideon", ""); unhideIn(p.querySelectorAll("*")); } else p.removeAttribute("data-gs-ed-slideon");   // a pane faded out by the site's CSS
            showPanel(p, j === i && p.hidden); if (j !== i && !p.hidden) p.setAttribute("data-gs-ed-hidepanel", ""); });
          tabs.forEach((t, j) => {
            [[t, tabLook], [rowOf(t), rowLook]].forEach(([el, cls]) => { if (!cls.length) return; keepCls(el); cls.forEach((c) => el.classList.toggle(c, j === i)); });
            if (!t.hasAttribute("data-gs-ed-ars0")) t.setAttribute("data-gs-ed-ars0", t.getAttribute("aria-selected") || "");
            t.setAttribute("aria-selected", j === i ? "true" : "false");
          });
          this.cur = i;
        } });
    });
    // text with variants: elements carrying the same pair of data-* values (data-monthly / data-yearly…), grouped by section
    const groups = new Map();
    doc.querySelectorAll("body *").forEach((x) => {
      if (x.children.length) return;
      const vs = [...x.attributes].filter((a) => a.name.startsWith("data-") && !a.name.startsWith("data-gs") && a.name !== "data-mi" && !/^data-mi?-/.test(a.name) && a.value.trim()).map((a) => a.name.slice(5));
      if (vs.length < 2) return;
      const t = x.textContent.trim(), def = vs.find((v) => x.getAttribute("data-" + v).trim() === t); if (!def) return;
      const key = (x.closest("[data-gs-section],section") || doc.body); const sig = vs.slice().sort().join("|");
      const g = groups.get(key) || {}; (g[sig] = g[sig] || { vs: vs.slice().sort((a, b) => (a === def ? -1 : b === def ? 1 : 0)), els: [], def }).els.push(x); groups.set(key, g);
    });
    groups.forEach((g) => Object.values(g).forEach((v) => {
      const scope = v.els[0].closest("[data-billing]") || v.els[0].closest("[data-gs-section],section") || doc.body, anchor = v.els[0];
      states.push({ kind: "variants", el: anchor, scope, names: v.vs.map(cap), cur: 0,
        set(i) {
          const want = v.vs[i];
          v.els.forEach((x) => {
            const shown = x.getAttribute("data-gs-ed-var") || v.def;
            x.setAttribute("data-" + shown, x.textContent);                 // keep what was typed in the variant on show
            if (want === v.def) { x.textContent = x.getAttribute("data-" + v.def); x.removeAttribute("data-gs-ed-var"); x.removeAttribute("data-gs-ed-txt"); }
            else { x.setAttribute("data-gs-ed-txt", x.getAttribute("data-" + v.def)); x.setAttribute("data-gs-ed-var", want); x.textContent = x.getAttribute("data-" + want); }
          });
          this.cur = i;
        } });
    }));
    // slides: a slider showing one slide at a time (the others faded out by the site's CSS and left hidden here, unhideIn /
    // offSlide). One switch per slider: pick a slide to see and edit it; visitors still see them one at a time.
    const tabbed = new Set(states.filter((st) => st.kind === "tabs").flatMap((st) => st.tabs.map((t) => doc.getElementById(t.getAttribute("aria-controls") || ""))).filter(Boolean));
    const slideSets = new Map();
    doc.querySelectorAll("[data-gs-ed-offslide]").forEach((x) => { const p = x.parentElement; if (p && !slideSets.has(p)) slideSets.set(p, x); });
    slideSets.forEach((first, p) => {
      // the slide set: siblings of the same tag carrying the classes every hidden slide shares and the one on show has too
      // (q is-on / q q-2 / q q-3 → "q"; a baked-in swiper-slide swiper-slide-next → "swiper-slide")
      const tag = first.tagName, same = [...p.children].filter((k) => k.tagName === tag), off = same.filter((k) => k.hasAttribute("data-gs-ed-offslide"));
      let common = [...first.classList].filter((c) => off.every((k) => k.classList.contains(c)));
      const shown = same.filter((k) => !k.hasAttribute("data-gs-ed-offslide")).map((k) => common.filter((c) => k.classList.contains(c))).sort((a, b) => b.length - a.length)[0];
      if (shown && shown.length) common = shown;
      if (!common.length) return;
      const kidsOf = () => [...p.children].filter((k) => k.tagName === tag && common.every((c) => k.classList.contains(c)));   // read live: a slide duplicated / deleted since
      const kids = kidsOf();
      if (kids.length < 2 || kids.some((k) => k.getAttribute("role") === "tabpanel" || tabbed.has(k))) return;     // tabs have their own switch
      const on = kids.findIndex((k) => k.hasAttribute("data-gs-ed-slideon") || (!k.hasAttribute("data-gs-ed-offslide") && !k.hasAttribute("data-gs-ed-slideoff")));   // the slide showing now (kept on a rescan)
      states.push({ kind: "slides", el: p, scope: p.closest("[data-gs-section],section") || p, cur: Math.max(0, on),
        get names() { return kidsOf().map((_, i) => "Slide " + (i + 1)); },
        set(i) {               // only when the owner picks a slide: the site's own slide on show is left alone until then
          const ks = kidsOf(); i = Math.min(i, ks.length - 1);
          ks.forEach((k, j) => {
            k.removeAttribute("data-gs-ed-slideon"); k.removeAttribute("data-gs-ed-slideoff");
            if (j !== i) k.setAttribute("data-gs-ed-slideoff", "");        // the others hidden here (an invisible slide on top never catches the clicks)
            else if (k.hasAttribute("data-gs-ed-offslide")) { k.setAttribute("data-gs-ed-slideon", ""); unhideIn(k.querySelectorAll("*")); }
          });
          this.cur = i;
        } });
    });
    // accordions: <details>, or buttons with aria-expanded that point at a panel
    const acc = new Map();
    doc.querySelectorAll("details").forEach((d) => { const k = d.parentElement; if (k && k.hasAttribute("data-gs-faq")) return; (acc.get(k) || acc.set(k, []).get(k)).push({ d }); });   // a FAQ block opens from its own card
    doc.querySelectorAll('[aria-expanded][aria-controls]').forEach((b) => {
      if (b.closest("header,nav")) return;                                       // the menu button isn't content
      const p = doc.getElementById(b.getAttribute("aria-controls")); if (!p) return;
      const k = b.closest("[data-gs-section],section") || b.parentElement; (acc.get(k) || acc.set(k, []).get(k)).push({ p });
    });
    // one switch per section for everything in it that opens and closes (2026-11-11: "this is very confusing" — a help
    // page's ten "Show all" lists each got their own switch, and all ten showed for anything picked in that section)
    const bySec = new Map();
    acc.forEach((items, k) => { if (!items.some((it) => (it.d && !it.d.open) || (it.p && it.p.hidden))) return;
      const sc = (items[0].d || k).closest("[data-gs-section],section") || k; (bySec.get(sc) || bySec.set(sc, []).get(sc)).push(...items); });
    bySec.forEach((items, sc) => {
      states.push({ kind: "accordion", el: items[0].d || items[0].p, scope: sc, parts: items.map((it) => it.d || it.p), names: ["As designed", "Show all"], cur: 0,
        set(i) {
          items.forEach((it) => {
            if (it.d) { if (!it.d.hasAttribute("data-gs-ed-open0")) it.d.setAttribute("data-gs-ed-open0", it.d.open ? "1" : "0"); it.d.open = i === 1 || it.d.getAttribute("data-gs-ed-open0") === "1"; }
            if (it.p) showPanel(it.p, i === 1 && it.p.hidden);
          });
          this.cur = i;
        } });
    });
    drawStates();
  }
  function drawStates() { if (window.Inspector && Inspector.el) Inspector.show(Inspector.el); }
  // the switches that belong to what's selected (its section), for the right panel
  // (open-and-close parts only for the section itself or something that holds one or sits in one: never for a row next to them)
  // A site imported from Framer can keep a copy of a part per screen size (only one shows at a time): Hidden content lists
  // the copy on screen, not every copy (2026-11-22, db.agency: "Why same things 3 times?" — Tabs listed 4 times)
  const sizeHidden = (e) => {                     // inside a screen-size copy (Framer's hidden-<id>) hidden at this size
    for (let a = e; a && a.nodeType === 1; a = a.parentElement)
      if ([...a.classList].some((c) => c.startsWith("hidden-")) && a.ownerDocument.defaultView.getComputedStyle(a).display === "none") return true;
    return false;
  };
  E.statesFor = (el) => {
    const all = states.map((st, n) => ({ st, n })).filter(({ st }) => el && (st.parts
      ? (st.scope === el || el.contains(st.scope) || st.parts.some((x) => x && (x === el || x.contains(el) || el.contains(x))))
      : (st.scope === el || st.scope.contains(el) || el.contains(st.scope))));
    if (all.length < 2) return all;
    const shown = all.filter(({ st }) => !sizeHidden(st.el || (st.parts && st.parts[0]) || st.scope));
    return shown.length ? shown : all;
  };
  E.setState = (n, i) => { const st = states[n]; if (!st) return; stopEdit(); st.set(i); hideBars(); if (selEl && selEl.isConnected) E.select(selEl); };
  E.scanStates = scanStates;

  // ---------- one set of actions for any element: layer buttons, the right-click menu and the Delete key ----------
  // Hide / Show is ONE setting everywhere (2026-11-12: "Layer hide and show should be connected to this hide and show.
  // These should be same"): the eye in Layers, the right-click menu, the section bar and the panel's Visible all write the
  // panel's per-device "display: none" for the device on screen (Desktop = every screen, a smaller device = it and smaller).
  // An old page-wide hide (the hidden attribute) still counts as hidden and turns into the same setting when changed.
  function hiddenHere(el) { return !!el && (el.hasAttribute("hidden") || !!(window.Inspector && Inspector.hiddenOn && Inspector.hiddenOn(el))); }
  E.hiddenHere = hiddenHere;
  function setHidden(el, hide) {
    const I = window.Inspector; if (!el || !I || !I.setFor) return;
    E.markStep();
    const dev = E.dev && E.dev !== "hover" ? E.dev : "desktop", bucket = dev === "desktop" ? true : dev;
    el.removeAttribute("hidden");
    I.setFor(el, { display: hide ? "none" : (el.hasAttribute("data-gs-group") && bucket === true ? "contents" : "") }, bucket);
    if (!hide && el.ownerDocument.defaultView.getComputedStyle(el).display === "none") I.setFor(el, { display: (I.edits[el.getAttribute("data-gs-id")] || {})[dev === "desktop" ? "desktop" : dev]?.["--gs-disp"] || "block" }, bucket);
    // its screen-only copies (text changed on a phone) go and come back with it when it's hidden everywhere
    if (dev === "desktop" && !el.hasAttribute("data-gs-dvof") && el.getAttribute("data-gs-id"))
      doc.querySelectorAll(`[data-gs-dvof="${CSS.escape(el.getAttribute("data-gs-id"))}"]`).forEach((t) => {
        const dv = t.getAttribute("data-gs-dv"), tid = t.getAttribute("data-gs-id"), own = ((I.edits[tid] || {})[dv] || {});
        if (!dv) return;
        if (hide) { if (own.display && own.display !== "none") I.setFor(t, { "--gs-dvshow": own.display }, dv); I.setFor(t, { display: "none" }, dv); }
        else I.setFor(t, { display: own["--gs-dvshow"] || "block", "--gs-dvshow": "" }, dv);
      });
    save();
    if (I.el === el) I.show(el);
  }
  E.setHidden = setHidden;
  E.elAction = (el, a) => elAction(el, a);
  function elAction(el, a) {
    if (!el || !el.isConnected) return;
    // a variant on the component screen is the component itself: it never goes, copies or moves (Edit fields removes a variant)
    if (window.CompSync && CompSync.isStageRoot && CompSync.isStageRoot(el) && /^(del|dup|up|down|eye|cut|wrap|stack|unwrap)$/.test(a)) return toast(a === "del" ? "This is the component itself. To remove a variant, use Edit fields." : "This is the component itself: change what's inside it.");
    if (window.TickerUI && TickerUI.stop) TickerUI.stop();                 // Play copies never get duplicated or edited
    if (el.tagName === "SUMMARY" && el.parentElement && el.parentElement.parentElement && el.parentElement.parentElement.hasAttribute("data-gs-faq") && /^(del|dup|up|down)$/.test(a)) el = el.parentElement;   // a FAQ question's words: the whole question goes, copies or moves (never a bare "Details")
    if (a === "del" && el.tagName === "DETAILS" && el.parentElement && el.parentElement.hasAttribute("data-gs-faq") && el.parentElement.querySelectorAll(":scope > details").length <= 1) return toast("A FAQ needs at least one question. Delete the FAQ itself instead.");
    if (a === "del" && el.parentElement && el.parentElement.classList.contains("gs-sl-track") && el.parentElement.children.length <= 1) return toast("A slider needs at least one slide. Delete the slider itself instead.");
    if (a === "del" && el.parentElement && el.parentElement.classList.contains("gs-mq-track") && [...el.parentElement.children].filter((x) => !x.hasAttribute("data-gs-ed-clone")).length <= 1) return toast("A ticker needs at least one item. Delete the ticker itself instead.");
    if (el.hasAttribute("data-gs-generated") && /^(del|dup|up|down|eye)$/.test(a)) return toast(a === "eye" ? "To hide one item, make it a draft in the CMS, or use the list's Filter." : "Add, remove or reorder CMS items in the CMS. Edit inside one item and every item follows.");
    if (/^(del|dup|up|down|eye)$/.test(a) && !(a === "del" && topSections().includes(el))) E.markStep();   // each is its own Undo step (a section delete marks it after "Delete?")
    // styled words (a highlight in a heading) are part of a line of text: moving or copying them would jumble the words
    if (partHost(el) && /^(up|down|dup)$/.test(a)) return toast("These words are part of their text. Double-click the text to change them.");
    const isSec = topSections().includes(el);
    if (a === "ai") return askAi(el, false);
    if (a === "redesign") return askAi(el, true);
    if (a === "unlink" || a === "relink") { const cp = compOf(el); if (cp) compAction(cp, a === "unlink" ? "detach" : "relink"); return; }
    if (a === "makecomp") return makeComp(el);
    if (a === "parent") { const p = el.parentElement; if (p && p !== doc.body) E.select(p); return; }
    if (a === "eye") { setHidden(el, !hiddenHere(el)); E.select(el); return; }
    if (isSec) { secAction(el, a); if (a === "del") E.select(null); else if (el.isConnected) E.select(a === "dup" ? el.nextElementSibling : el); return; }
    if (a === "del") {
      const next = el.parentElement;         // a grid on any device (the one being edited may show it as a column)
      if (!(window.Multi && Multi.gridDel && next && next !== doc.body && next.children.length > 1 && Multi.gridDel(el))) el.remove();
      stopEdit(); save();
      E.select(next && next !== doc.body ? next : null);
      toast("Deleted. Press Ctrl/⌘ Z to bring it back."); return;
    }
    if (a === "up" && el.previousElementSibling) el.parentNode.insertBefore(el, el.previousElementSibling);
    if (a === "down" && el.nextElementSibling) el.parentNode.insertBefore(el.nextElementSibling, el);
    if (a === "dup") { const c = el.cloneNode(true); uniqIds(c); el.after(c); if (window.Inspector && Inspector.reId) Inspector.reId(c); if (window.GSInt && GSInt.fresh) GSInt.fresh(c); save(); E.select(c); return; }
    save(); E.select(el);
  }
  E.action = elAction;
  E.layerKids = (el) => kids(el);       // what Layers shows inside a box (one-thing wrappers skipped): the panel's Align reaches through them
  E.save = () => save(); E.topSections = () => topSections(); E.stopEdit = () => stopEdit();
  // a new text from the Text tool (shapes.js): typing at once, its placeholder word picked so the first key replaces it
  E.editText = (el) => {
    E.select(el); startEdit(el);
    try { const r = doc.createRange(); r.selectNodeContents(el); const s = doc.getSelection(); s.removeAllRanges(); s.addRange(r); } catch (x) {}
    showBar(el, [["Ask AI", () => askAi(el, false), { kind: "dark", icon: "ai" }]], textKind(el));
  };
  E.typing = () => !!active; E.sectionOf = (t) => sectionOf(t); E.leafSel = () => LEAF;   // for free.js (canvas Phase 3)
  window.toast = window.toast || toast;           // the editor's small notes, for the other panels (multi-select, Inspector)
  // right-click: a small menu for the thing under the pointer (what a click would pick, or what's picked already)
  function ctxMenu(el, x, y) {
    closeCtx(); if (!el) return;
    if (window.Multi && Multi.count() > 1 && Multi.has(el)) return Multi.menu(x, y);
    const isSec = topSections().includes(el), hid = hiddenHere(el);
    // add-ons (gsaddons): extra items for this element — E.menuExtras holds fn(el, isSec) → [{label, icon, run}]
    const extra = (E.menuExtras || []).flatMap((f) => { try { return f(el, isSec) || []; } catch (e) { return []; } });
    const ic = (k) => `<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${LIC[k] || ""}</svg>`;
    const item = (a, label, k, cls) => `<button data-ca="${a}" class="${cls || ""}">${ic(k)}<span>${label}</span></button>`;
    const m = document.createElement("div"); m.className = "menu ctxmenu"; m.id = "ctxMenu"; m.setAttribute("role", "menu");
    // what the floating bar used to offer is here now (2026-10-24: "remove these bars, keep those in the right click")
    const own = [];
    // a photo, or a frame holding just one photo (a <picture>, a wrapper)
    // (only a real frame: one thing inside, down to the photo — a Stack holding a photo and a row is not a photo; 2026-11-11)
    const frameOf = (x) => { if (x.tagName === "PICTURE") return x.querySelector("img"); while (x && x.children.length === 1 && !x.textContent.trim()) { x = x.firstElementChild; if (x.tagName === "IMG") return x; if (x.tagName === "PICTURE") return x.querySelector("img"); } return null; };
    const im = el.tagName === "IMG" ? el : frameOf(el);
    if (im) own.push(item("x-img", "Replace image", "image"), item("x-alt", "Alt text", "text"));
    else if (el.hasAttribute("data-gs-generated")) own.push(item("x-cms", "Edit in CMS", "card"));
    else if (cmsField(el)) own.push(item("x-cmsf", "Edit in CMS", "card"));
    else if (textEl(el) === el) own.push(item("x-text", "Edit text", "text"));
    if (!isSec && el.closest("a")) own.push(item("x-link", "Edit link", "link"));
    if (el.closest('[data-gs-part="header"], header, nav')) own.push(item("x-menu", "Edit menu", "menu"));
    // CMS (2026-10-31): bring any collection here, or turn repeated cards into one
    const inCms = el.closest("[data-gs-collection], template");
    // only in an empty box, where a list would go (it showed on every Stack: "why CMS option?" 2026-11-11)
    if (cmsOn() && !inCms && !el.firstElementChild && !el.textContent.trim() && !el.matches("img, picture, video, svg, br, hr, input") && !copyOf(el)) own.push(item("x-cmsadd", "Add CMS list here", "card"));
    const twins = !inCms && el.children.length >= 2 && [...el.children].filter((k) => k.tagName === el.children[0].tagName && (k.getAttribute("class") || "") === (el.children[0].getAttribute("class") || "")).length >= 2;
    if (cmsOn() && twins && !isSec) own.push(item("x-cmsmake", "Make this a CMS list", "card"));
    m.innerHTML = `<div class="ctx-h">${esc(E.nameOf(el))}</div>` + (own.length ? own.join("") + `<hr>` : "") +
      item("x-cut", "Cut", "copy").replace("</span>", "</span><kbd>⌘X</kbd>") + item("x-copy", "Copy", "copy").replace("</span>", "</span><kbd>⌘C</kbd>") +
      (clipOk() ? item("x-paste", "Paste", "paste").replace("</span>", "</span><kbd>⌘V</kbd>") + item("x-pastein", "Paste to replace", "paste").replace("</span>", "</span><kbd>⇧⌘V</kbd>") : "") +
      item("x-cstyle", "Copy style", "brush").replace("</span>", "</span><kbd>⌥⌘C</kbd>") + (clipStyle ? item("x-pstyle", "Paste style", "brush").replace("</span>", "</span><kbd>⌥⌘V</kbd>") : "") + `<hr>` +
      // (Move up / down and Select parent are gone from the menu: Layers drag and the panel's parent arrow do those; 2026-11-11)
      item("x-rename", "Rename", "text") + item("dup", "Duplicate", "dup") + item("eye", hid ? "Show" : "Hide", hid ? "eye" : "eyeoff") +
      `<hr>` + (lookOk(el) ? item("x-look", (LOOKS.get(lookKey(el)) || {}).left === 0 ? "See all looks" : "Try another look", "looks") : "") +
      extra.map((x, i) => item("x-addon" + i, esc(x.label), x.icon || "sparkle")).join("") +
      (isSec ? item("redesign", "Redesign with AI", "sparkle") : "") + item("ai", "Ask AI about this", "chat") +
      (() => { const cp = compOf(el); if (cp && !cp.hasAttribute("data-gs-own")) return `<hr>` + item("unlink", "Unlink component", "unlink");
        if (cp) return `<hr>` + item("relink", "Link to shared component", "link");
        return compOk(el) ? `<hr>` + item("makecomp", "Create component", "comp").replace("</span>", "</span><kbd>⌥⌘K</kbd>") : ""; })() +
      // (Add div / Add section are gone from the menu too: the toolbar's Div and Section tools add them; 2026-11-11)
      (window.Multi && Multi.canStack && Multi.canStack(el) ? `<hr>` + item("x-stack", "Add stack", "stack").replace("</span>", "</span><kbd>⇧A</kbd>") : "") +
      (el.hasAttribute("data-gs-stack") && window.Multi && Multi.on() ? (Multi.canStack && Multi.canStack(el) ? "" : `<hr>`) + item("x-unstack", "Ungroup", "group") : "") +
      `<hr>` + item("del", "Delete", "del", "danger");
    document.body.appendChild(m);
    const w = m.offsetWidth, h = m.offsetHeight;
    m.style.left = Math.min(x, innerWidth - w - 8) + "px"; m.style.top = Math.min(y, innerHeight - h - 8) + "px";
    const X = { "x-img": () => replaceImg(im), "x-alt": () => altText(im), "x-cms": () => openCms(el.getAttribute("data-gs-generated")),
      "x-cmsf": () => { const cf = cmsField(el); if (cf) openCms(cf.coll + ":" + cf.slug); }, "x-text": () => startEdit(el), "x-link": () => editLink(el.closest("a")), "x-menu": () => openMenu(), "x-rename": () => E.renameLayer(el), "x-copy": () => copyEl(el), "x-cut": () => cutEl(el), "x-paste": () => pasteEl(el), "x-pastein": () => pasteEl(el, true), "x-cstyle": () => copyStyle(el), "x-pstyle": () => pasteStyle(el),
      "x-adddiv": () => addDiv(el), "x-addsec": () => { const sec = topSections().find((t) => t === el || t.contains(el)); if (sec) addBlankSection({ before: sec.nextElementSibling || sec }); }, "x-look": () => tryLook(el), "x-unstack": () => Multi.unstack(el), "x-stack": () => Multi.stackOne(el),
      "x-cmsadd": () => E.cmsPick(x, y, false, (n) => E.addCmsList(el, n, "cards")), "x-cmsmake": () => E.cmsPick(x, y, true, (n) => E.makeCmsList(el, n)) };
    extra.forEach((xa, i) => { X["x-addon" + i] = () => xa.run(el); });
    m.querySelectorAll("[data-ca]").forEach((b) => b.onclick = () => { closeCtx(); const a = b.dataset.ca; X[a] ? X[a]() : elAction(el, a); });
    if (lookOk(el)) lookPeek(el, m);
  }
  const closeCtx = () => { const m = $("ctxMenu"); if (m) m.remove(); };
  // a small right-click menu in the same look as the canvas one (#ctxMenu): items = [{ label, icon (LIC key), run, danger }]
  E.miniMenu = (x, y, title, items) => {
    closeCtx(); if (!items.length) return;
    const ic = (k) => `<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${LIC[k] || ""}</svg>`;
    const m = document.createElement("div"); m.className = "menu ctxmenu"; m.id = "ctxMenu"; m.setAttribute("role", "menu");
    m.innerHTML = (title ? `<div class="ctx-h">${esc(title)}</div>` : "") + items.map((it, i) => (it.danger && i ? "<hr>" : "") + `<button data-mi="${i}" class="${it.danger ? "danger" : ""}">${ic(it.icon)}<span>${esc(it.label)}</span></button>`).join("");
    document.body.appendChild(m);
    const w = m.offsetWidth, h = m.offsetHeight; m.style.left = Math.min(x, innerWidth - w - 8) + "px"; m.style.top = Math.min(y, innerHeight - h - 8) + "px";
    m.querySelectorAll("[data-mi]").forEach((b) => b.onclick = () => { closeCtx(); items[+b.dataset.mi].run(); });
  };
  // ---------- Copy / Paste (bug report 2026-11-10): an element with its look, or a look alone ----------
  // The copy is kept for this browser tab (sessionStorage), so it can be pasted on another page of the same site.
  let clip = null, clipStyle = null;
  try { clip = JSON.parse(sessionStorage.getItem("gsClip") || "null"); clipStyle = JSON.parse(sessionStorage.getItem("gsClipStyle") || "null"); } catch (e) {}
  const keepClip = (k, v) => { try { sessionStorage.setItem(k, JSON.stringify(v)); } catch (e) {} };
  const clipOk = () => !!(clip && clip.site === GS.site);
  const canHold = (el) => !!el && el.children.length > 0 && !/^(P|H[1-6]|A|BUTTON|IMG|SPAN|LI|LABEL|INPUT|TEXTAREA|SVG|VIDEO|PICTURE)$/.test(el.tagName) && /flex|grid|block/.test(doc.defaultView.getComputedStyle(el).display);
  // the look each part of a copy shows here: a colour, border or type that comes from where it sits (a tinted icon box in
  // the second card only, a dark section's white text) is put on the pasted copy, so it looks the same wherever it goes
  // (2026-11-11: "when I copy any item and paste it anywhere else, it doesn't carry its own style")
  const COPY_LOOK = ["color", "background-color", "background-image", "background-size", "background-position", "border-top-left-radius", "border-top-right-radius",
    "border-bottom-right-radius", "border-bottom-left-radius", "box-shadow", "opacity", "font-family", "font-size", "font-weight", "font-style", "line-height",
    "letter-spacing", "text-transform", "text-align", "padding-top", "padding-right", "padding-bottom", "padding-left",
    ...["top", "right", "bottom", "left"].flatMap((d) => ["border-" + d + "-width", "border-" + d + "-style", "border-" + d + "-color"])];
  const lookNodes = (el) => [el, ...el.querySelectorAll("*")].filter((x) => !(x.closest("svg") && x.tagName.toLowerCase() !== "svg")).slice(0, 300);
  const lookOf = (x) => { const c = doc.defaultView.getComputedStyle(x); return COPY_LOOK.map((k) => c.getPropertyValue(k)); };
  function copyEl(el) {
    const I = window.Inspector, eds = {};
    [el, ...el.querySelectorAll("[data-gs-id]")].forEach((x) => { const id = x.getAttribute && x.getAttribute("data-gs-id"); if (id && I && I.edits && I.edits[id]) eds[id] = I.edits[id]; });
    const c = el.cloneNode(true);
    [c, ...c.querySelectorAll("*")].forEach((x) => [...x.attributes].forEach((a) => { if (/^data-gs-ed-/.test(a.name)) x.removeAttribute(a.name); }));
    let looks = null; try { looks = lookNodes(el).map(lookOf); } catch (e) {}
    // where it came from (Paste in place puts it back there: 2026-11-11): the page and the path of child positions to its box
    const path = []; for (let x = el.parentElement; x && x !== doc.body && x.parentElement; x = x.parentElement) path.unshift([...x.parentElement.children].indexOf(x));
    const from = { page: E.page, path, index: [...el.parentElement.children].indexOf(el) };
    clip = { html: c.outerHTML, edits: JSON.parse(JSON.stringify(eds)), sec: topSections().includes(el), site: GS.site, name: E.nameOf(el), looks, from }; keepClip("gsClip", clip);
    if (!quietCopy) toast(`Copied “${clip.name}”. Pick where it goes and paste (⌘/Ctrl V).`);
  }
  let quietCopy = false;
  // Cut (⌘X): copied, then taken off the page (one Undo brings it back); Paste or Paste in place puts it somewhere again
  function cutEl(el) {
    if (window.Collab && Collab.readOnly) return Collab.roSave();
    quietCopy = true; try { copyEl(el); } finally { quietCopy = false; }
    const mine = clip;
    elAction(el, "del");
    // a section asks first ("Delete the … section?"): it is a cut only once it has really gone
    const done = () => { if (el.isConnected || clip !== mine) return false; clip.cut = true; keepClip("gsClip", clip);
      toast(`Cut “${clip.name}”. Paste it anywhere (⌘V), or over a picked item to replace it (⇧⌘V).`); return true; };
    if (!done()) { let n = 0; const iv = setInterval(() => { if (done() || ++n > 240 || clip !== mine) clearInterval(iv); }, 500); }
  }
  // the box it was copied from, on this page (null when it isn't here any more)
  function clipHome() {
    if (!clip || !clip.from || clip.from.page !== E.page) return null;
    let x = doc.body; for (const i of clip.from.path) { x = x && x.children[i]; if (!x) return null; }
    return x;
  }
  function pasteEl(at, inPlace) {
    if (!clipOk()) return toast("Copy something on this site first (right-click → Copy).");
    if (window.Collab && Collab.readOnly) return Collab.roSave();
    const t = doc.createElement("template"); t.innerHTML = clip.html; const c = t.content.firstElementChild; if (!c) return; uniqIds(c);
    const tops = topSections(), I = window.Inspector, added = [];
    // a cut that came back (Undo): the original is on the page again, so this is a copy beside it, never a twin in front of it
    if (clip.cut) { const rid = (/data-gs-id="([\w-]+)"/.exec(clip.html) || [])[1]; if (rid && doc.querySelector(`[data-gs-id="${CSS.escape(rid)}"]`)) { clip.cut = false; keepClip("gsClip", clip); } }
    // Paste in place on a picked item = paste to replace (2026-11-12: "it should paste … and replace which element I am
    // currently selecting"): the copy takes the picked item's spot and the picked item goes, in one Undo step. A section
    // replaces a section; anything else replaces anything but a whole section (then it goes inside it, like Paste).
    const swap = inPlace && at && at.isConnected && at !== doc.body && (clip.sec ? tops.includes(at) : !tops.includes(at)) &&
      !at.closest("[data-gs-generated]") && !at.contains(c) ? at : null;
    if (inPlace && at && !swap) inPlace = false;          // something picked that can't be replaced: a plain Paste next to it, never its old place
    const home = inPlace && !swap ? clipHome() : null;
    if (inPlace && !home && !swap) { if (!at && !clip.sec) return toast("Its place isn't on this page. Pick where it goes, then paste (⌘V)."); }
    if (!home && !swap && !clip.sec && !at) return toast("Pick where it goes first, then paste.");
    stopEdit(); E.markStep();
    if (I && I.edits) Object.entries(clip.edits || {}).forEach(([id, v]) => { if (!I.edits[id]) { I.edits[id] = JSON.parse(JSON.stringify(v)); added.push(id); } });
    let gone = "", swapPos = null;
    if (swap) {                                           // replace: the copy where the picked item was, the picked item off the page
      gone = E.nameOf(swap);
      // the copy takes the picked item's place as it is placed: freely placed (its spot on every device), or in the flow
      const POSK = ["position", "top", "left", "right", "bottom", "z-index", "translate", "transform"], sid = swap.getAttribute("data-gs-id");
      swapPos = { free: swap.hasAttribute("data-gs-free"), eds: (sid && I && I.edits && I.edits[sid]) ? JSON.parse(JSON.stringify(I.edits[sid])) : {}, keys: POSK };
      swap.before(c); swap.remove();
      if (clip.sec && c.hasAttribute("data-gs-section")) { c.setAttribute("data-gs-section", c.getAttribute("data-gs-section").replace(/-copy\w*$/, "") + "-copy" + Math.random().toString(36).slice(2, 5)); c.removeAttribute("data-gs-part"); }
    } else if (home) {                                    // in place: the same box, the same spot (after the original when it's still there)
      const i = Math.min(clip.from.index + (clip.cut ? 0 : 1), home.children.length);
      home.insertBefore(c, home.children[i] || null);
      if (clip.sec) { if (c.hasAttribute("data-gs-section")) c.setAttribute("data-gs-section", c.getAttribute("data-gs-section").replace(/-copy\w*$/, "") + (clip.cut ? "" : "-copy" + Math.random().toString(36).slice(2, 5))); if (!clip.cut) c.removeAttribute("data-gs-part"); }
    } else if (clip.sec) {
      const sAt = at && tops.find((x) => x === at || x.contains(at)); if (sAt) sAt.after(c); else (tops[tops.length - 1] || doc.body).after(c);
      if (c.hasAttribute("data-gs-section")) c.setAttribute("data-gs-section", c.getAttribute("data-gs-section").replace(/-copy\w*$/, "") + "-copy" + Math.random().toString(36).slice(2, 5));
      c.removeAttribute("data-gs-part");
    } else if (tops.includes(at) || canHold(at)) {
      const inner = tops.includes(at) && at.children.length === 1 && at.firstElementChild.children.length ? at.firstElementChild : at; inner.appendChild(c);
    } else at.after(c);
    if (I && I.reId) I.reId(c);
    // pasted somewhere else (2026-11-14: "It should get the position of the stack and paste there. This should be the
    // common rule for all regular copy and pasting"): a freely placed item (a drawn shape, an Alt-dragged item) keeps page
    // coordinates that mean nothing in its new box, so it joins that box's flow and sits where the box is.
    // Paste in place and Paste to replace keep their own spot (that is what they are for).
    if (!swap && !home && !clip.sec && I && I.setFor) {
      const POSK = ["position", "top", "left", "right", "bottom", "z-index", "translate", "transform", "inset"];
      // only what was placed by hand in the builder (drawn, Alt-dragged): a design's own pinned part (a "New" badge in a card's
      // corner) keeps its place, as its new box gives it
      const cid0 = c.getAttribute("data-gs-id"), ed0 = (cid0 && I.edits && I.edits[cid0]) || {};
      const wasFree = c.hasAttribute("data-gs-free") || Object.keys(ed0).some((b) => b !== "hover" && /absolute|fixed/.test(String((ed0[b] || {}).position || "")));
      if (wasFree) {
        const cid = c.getAttribute("data-gs-id"), eds = (cid && I.edits && I.edits[cid]) || {};
        Object.keys(eds).filter((b) => b !== "hover").forEach((b) => { const clr = {}; POSK.forEach((k) => { if (eds[b] && eds[b][k] != null && eds[b][k] !== "") clr[k] = ""; }); if (Object.keys(clr).length) I.setFor(c, clr, b === "desktop" ? true : b); });
        c.removeAttribute("data-gs-free");

      }
    }
    if (swapPos && I && I.setFor) {
      const devs = ["desktop", ...((window.Devices && Devices.small()) || []).map((v) => v.id)];
      devs.forEach((b) => { const was = swapPos.eds[b] || {}, set = {};
        swapPos.keys.forEach((k) => { set[k] = swapPos.free && was[k] != null ? was[k] : ""; });
        I.setFor(c, set, b === "desktop" ? true : b); });
      if (swapPos.free) c.setAttribute("data-gs-free", ""); else c.removeAttribute("data-gs-free");
    }
    if (window.GSInt && GSInt.fresh) GSInt.fresh(c);
    if (added.length) { added.forEach((id) => delete I.edits[id]); if (I.persist) I.persist(); }
    // what looks different here than where it was copied (its card's tint, its section's text colour): kept on the copy
    if (!clip.sec && Array.isArray(clip.looks) && I && I.setFor) {
      try {
        const nodes = lookNodes(c);
        if (nodes.length === clip.looks.length) nodes.forEach((x, i) => {
          const now = lookOf(x), was = clip.looks[i], pin = {};
          COPY_LOOK.forEach((k, j) => { if (was[j] != null && now[j] !== was[j]) pin[k] = was[j]; });
          if (Object.keys(pin).length) I.setFor(x, pin, true);
        });
      } catch (e) { console.warn("paste look", e); }
    }
    if (clip.cut) {                                       // pasting again makes copies, next to this one (its box and spot)
      clip.cut = false; const path = []; for (let x = c.parentElement; x && x !== doc.body && x.parentElement; x = x.parentElement) path.unshift([...x.parentElement.children].indexOf(x));
      clip.from = { page: E.page, path, index: Math.max(0, [...c.parentElement.children].indexOf(c)) }; keepClip("gsClip", clip); }
    nameSections(topSections()); save(); E.select(c);
    toast(swap ? `Replaced “${gone}” with “${clip.name}”. ⌘Z brings it back.` : home ? `Pasted “${clip.name}” in place.` : `Pasted “${clip.name}”.`);
  }
  function copyStyle(el) {
    const I = window.Inspector; clipStyle = I && I.styleOf ? I.styleOf(el) : null; keepClip("gsClipStyle", clipStyle);
    toast(clipStyle ? "Style copied. Pick another element and choose Paste style." : "Couldn't copy this style.");
  }
  function pasteStyle(el) {
    if (!clipStyle || !window.Inspector || !Inspector.pasteStyle) return;
    if (window.Collab && Collab.readOnly) return Collab.roSave();
    E.markStep(); Inspector.pasteStyle(el, clipStyle); save(); toast("Style pasted.");
  }
  // an empty Div: a box that holds what's dropped into it (a stack), inside a section / box, or below the picked element
  const DIV_LOOK = { display: "flex", "flex-direction": "column", gap: "16px", padding: "24px", "min-height": "120px", width: "100%", "box-sizing": "border-box", "border-radius": "12px", "background-color": "rgba(0, 0, 0, 0.04)" };
  function addDiv(el) {
    if (window.Collab && Collab.readOnly) return Collab.roSave();
    stopEdit(); E.markStep();
    const d = doc.createElement("div"), id = Math.random().toString(36).slice(2, 8);
    d.setAttribute("data-gs-id", id); d.classList.add("gse-" + id); d.setAttribute("data-gs-user", ""); d.setAttribute("data-gs-stack", ""); d.setAttribute("data-gs-name", "Div");
    const tops = topSections();
    if (tops.includes(el)) { const inner = el.children.length === 1 && el.firstElementChild.children.length ? el.firstElementChild : el; inner.appendChild(d); }
    else if (canHold(el)) el.appendChild(d); else el.after(d);
    if (window.Inspector && Inspector.setFor) Inspector.setFor(d, DIV_LOOK, true);
    if (window.Inspector && Inspector.holdPinned) Inspector.holdPinned(d);   // a new box starts Relative: what's pinned inside stays inside
    save(); E.select(d); toast("Div added. Drop elements into it.");
  }
  E.addDiv = addDiv;
  function clipKey(e) {
    if (!(e.ctrlKey || e.metaKey) || overlayOpen()) return;
    const k = e.code === "KeyC" ? "c" : e.code === "KeyV" ? "v" : e.code === "KeyX" ? "x" : ""; if (!k) return;
    if (e.shiftKey && k !== "v") return;                       // ⇧⌘V is Paste to replace (in place when nothing is picked); other ⇧ combinations aren't ours
    const t = e.target, typing = active || (t && (/^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName) || t.isContentEditable));
    const sel = (t && t.ownerDocument && t.ownerDocument.getSelection && String(t.ownerDocument.getSelection())) || String(getSelection());
    if (typing || E.mode !== "edit" || ((k === "c" || k === "x") && sel)) return;
    const el = selEl && selEl.isConnected && selEl.hasAttribute("data-gs-ed-sel") ? selEl : null;
    if ((k === "c" || k === "x") && !el) return;
    if (k === "x" && e.altKey) return;
    if (k === "v" && (e.altKey ? !clipStyle || !el : !clipOk())) return;
    e.preventDefault(); e.stopPropagation();
    if (k === "x") return cutEl(el);
    if (k === "c") e.altKey ? copyStyle(el) : copyEl(el); else e.altKey ? pasteStyle(el) : pasteEl(el, e.shiftKey);
  }
  document.addEventListener("keydown", clipKey);
  document.addEventListener("pointerdown", (e) => { if (!e.target.closest("#ctxMenu")) closeCtx(); });
  window.addEventListener("blur", closeCtx);
  $("layers").addEventListener("contextmenu", (e) => {
    const row = e.target.closest(".lrow"); if (!row || !doc) return;
    e.preventDefault(); const el = layerEls[+row.dataset.l];
    if (window.Multi && Multi.count() > 1 && Multi.has(el)) return Multi.menu(e.clientX, e.clientY);   // several picked: keep them all
    E.select(el); ctxMenu(el, e.clientX, e.clientY);
  });
  // Delete / Backspace removes what's picked (not while typing anywhere)
  function delKey(e) {
    if ((e.key !== "Delete" && e.key !== "Backspace") || overlayOpen()) return;
    const t = e.target, typing = active || (t && (/^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName) || t.isContentEditable));
    if (typing || E.mode !== "edit" || !selEl || !selEl.isConnected || !selEl.hasAttribute("data-gs-ed-sel")) return;
    e.preventDefault(); if (window.Multi && Multi.count() > 1) return Multi.act("del"); elAction(selEl, "del");
  }
  document.addEventListener("keydown", delKey);
  // Ctrl / ⌘ + D duplicates what's picked (instead of the browser's bookmark), like Figma and Framer
  function dupKey(e) {
    if (!(e.ctrlKey || e.metaKey) || e.shiftKey || e.altKey || e.key.toLowerCase() !== "d" || overlayOpen()) return;
    const t = e.target, typing = active || (t && (/^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName) || t.isContentEditable));
    if (typing || E.mode !== "edit" || !selEl || !selEl.isConnected || !selEl.hasAttribute("data-gs-ed-sel")) return;
    e.preventDefault(); if (window.Multi && Multi.count() > 1) return Multi.act("dup"); elAction(selEl, "dup");
  }
  document.addEventListener("keydown", dupKey);


  // ---------- "Try another look" (2026-10-28): a section swapped, in place, to another layout of the same kind from
  // the site's own design library, with the customer's words and photos (ws/gslooks.py fills it; no AI). One normal save,
  // so Ctrl/⌘ Z undoes it. Once every ready-made look was shown: "See all looks" — every look tried, the original too —
  // and "Design a new look with AI" (3 per section, counted by the workspace).
  const LOOKS = new Map();                                     // page|section → { left, library } (the menu's label)
  const lookKey = (sec) => E.page + "|" + secKey(sec);
  function secKey(sec) {
    const k = sec.getAttribute("data-gs-section") || sec.id || "s" + topSections().indexOf(sec);
    return k.replace(/[^\w.:-]+/g, "-").slice(0, 80) || "s0";
  }
  function lookOk(el) {
    if (!el || !doc || !topSections().includes(el) || /^(HEADER|FOOTER|NAV)$/.test(el.tagName) || compOf(el)) return false;
    if (el.querySelector("h1") || el.hasAttribute("data-hero-variant")) return false;          // heroes: not for now
    if (/hero|header|footer|nav/i.test((el.getAttribute("data-gs-section") || "") + " " + el.id + " " + (el.getAttribute("class") || ""))) return false;
    const c = LOOKS.get(lookKey(el)); return !(c && c.library === false);
  }
  // the menu asks quietly how many looks are left, and fixes its own label when the answer comes back
  function lookPeek(el, m) {
    const key = lookKey(el), sec = secKey(el);
    wsApi(`looks?page=${encodeURIComponent(E.page)}&sec=${encodeURIComponent(sec)}`).then((r) => r.ok ? r.json() : null).then((d) => {
      if (!d) return;
      const c = Object.assign(LOOKS.get(key) || {}, { library: d.library !== false }); if (typeof d.left === "number") c.left = d.left; LOOKS.set(key, c);
      const b = m.isConnected && m.querySelector('[data-ca="x-look"]'); if (!b) return;
      if (c.library === false) b.remove(); else if (c.left === 0) b.querySelector("span").textContent = "See all looks";
    }).catch(() => {});
  }
  function secHtml(sec) { const w = doc.createElement("div"); w.appendChild(sec.cloneNode(true)); cleanTree(w); return w.firstElementChild ? w.firstElementChild.outerHTML : ""; }
  const lookErr = (d) => d.error === "ai_busy" ? "The AI is working on your site. Try again when it's done." : d.error === "other_tab" ? "This site is open in another tab."
    : d.message || (typeof d.error === "string" && d.error.length > 12 ? d.error : "That didn't work. Try again.");
  let looking = false;
  async function tryLook(sec) {
    if (looking || !sec || !sec.isConnected) return;
    const key = lookKey(sec), c = LOOKS.get(key);
    if (c && c.left === 0) return openLooks(sec);
    looking = true;
    try {
      const r = await wsApi("looks", jpost({ op: "next", page: E.page, sec: secKey(sec), html: secHtml(sec) }));
      const d = await r.json().catch(() => ({}));
      if (!r.ok) return toast(lookErr(d));
      LOOKS.set(key, { left: d.left, library: d.library !== false });
      if (d.frame) return toast("This section's look can't be changed yet.");
      if (!d.html) { if (d.error) toast(d.error); return openLooks(sec, d); }       // every ready-made look seen: the panel
      swapLook(sec, d.html, d.css);
      toast(d.left ? `New look: ${d.label}. Press Ctrl/⌘ Z to go back.` : "That was the last ready-made look. Right-click again to see them all.");
    } finally { looking = false; }
  }
  // the rules the looks need, live while editing (the saved page links assets/gs-looks.css; this copy is never saved)
  function looksCss(css) {
    if (css == null) return;
    let l = [...doc.querySelectorAll('link[rel="stylesheet"]')].find((x) => /(^|\/)assets\/gs-looks\.css(\?|$)/.test(x.getAttribute("href") || ""));
    if (!l && css) {
      l = doc.createElement("link"); l.rel = "stylesheet"; l.setAttribute("href", relPath("assets/gs-looks.css"));
      const ed = doc.querySelector('link[href*="gs-edits.css"]'); if (ed) ed.before(l); else doc.head.appendChild(l);   // before the customer's own style edits: theirs win
    }
    if (!l) return;
    let s = doc.getElementById("gs-ed-looks"); if (!s) { s = doc.createElement("style"); s.id = "gs-ed-looks"; }
    l.after(s); s.textContent = css;
  }
  function swapLook(sec, html, css) {
    const t = doc.createElement("template"); t.innerHTML = String(html || "").trim();
    const el = t.content.firstElementChild; if (!el || !sec.isConnected) return null;
    const key = secKey(sec);
    stopEdit(); E.select(null); looksCss(css);
    const nu = doc.importNode(el, true);
    if (!nu.hasAttribute("data-gs-section")) nu.setAttribute("data-gs-section", key);
    sec.replaceWith(nu);
    unhideIn([nu, ...nu.querySelectorAll("*")]);
    nameSections(topSections()); scanStates(); save();
    E.select(nu); nu.setAttribute("data-gs-ed-flash", ""); setTimeout(() => nu.removeAttribute("data-gs-ed-flash"), 1600);
    return nu;
  }
  // a small picture of a look: the section alone in a frame with the page's own styles (no scripts), scaled down
  function lookFrame(html) {
    const keepAttr = (x) => [...x.attributes].filter((a) => !/^(style|data-gs-ed-)/.test(a.name)).map((a) => `${a.name}="${esc(a.value)}"`).join(" ");
    const head = [...doc.querySelectorAll('link[rel="stylesheet"], style')].filter((x) => !/^gs-ed-(?!looks$)/.test(x.id || ""))
      .map((x) => x.tagName === "LINK" ? `<link rel="stylesheet" href="${esc(x.href)}">` : `<style>${x.textContent.replace(/<\/style/gi, "")}</style>`).join("");
    const f = document.createElement("iframe");
    f.setAttribute("sandbox", "allow-same-origin"); f.setAttribute("aria-hidden", "true"); f.tabIndex = -1; f.loading = "lazy";
    f.srcdoc = `<!doctype html><html ${keepAttr(doc.documentElement)}><head><meta charset="utf-8"><base href="${esc(doc.baseURI)}">${head}<style>*{animation:none!important;transition:none!important}html,body{margin:0!important;overflow:hidden!important}</style></head><body ${keepAttr(doc.body)}>${String(html).replace(/<script[\s\S]*?<\/script>/gi, "")}</body></html>`;
    f.onload = () => { try { const d = f.contentDocument; unhideIn(d.querySelectorAll("body *")); } catch (x) {} };
    return f;
  }
  async function openLooks(sec, pre) {
    closeLooks();
    let d = pre && pre.items ? pre : null;
    if (!d) {
      const r = await wsApi("looks", jpost({ op: "list", page: E.page, sec: secKey(sec), html: secHtml(sec) }));
      d = await r.json().catch(() => ({}));
      if (!r.ok) return toast(lookErr(d));
    }
    LOOKS.set(lookKey(sec), { left: d.left || 0, library: d.library !== false });
    looksCss(d.css);
    const name = E.nameOf(sec), w = document.createElement("div"); w.id = "looksPop"; w.className = "lookpop"; w.setAttribute("role", "dialog"); w.setAttribute("aria-label", "Looks for " + name);
    const aiLeft = d.ai_left || 0;
    w.innerHTML = `<div class="lk-head"><span>Looks for <b>${esc(name)}</b></span><button type="button" class="ak-x" aria-label="Close" title="Close (Esc)">${BI('<path d="M18 6L6 18M6 6L18 18" stroke="currentColor" stroke-width="1.5"/>')}</button></div>
      <p class="lk-sub">${d.items.length > 1 ? "Every look you've tried. Pick one to put it back: your words and photos stay." : "This section has no other ready-made look yet. Ask the AI for a new one."}</p>
      <div class="lk-grid">${d.items.map((it, i) => `<button type="button" class="lk-card${it.ref === d.current ? " on" : ""}" data-i="${i}"><span class="lk-shot"></span><span class="lk-name">${esc(it.label)}</span>${it.ref === d.current ? `<span class="lk-tag">Showing</span>` : ""}</button>`).join("")}</div>
      <div class="lk-foot"><button type="button" class="lk-ai"${aiLeft ? "" : " disabled"}>${ico("sparkle", 15)}<span>Design a new look with AI</span></button>
        <p class="lk-note">${aiLeft ? `${aiLeft} of ${d.ai_max || 3} AI designs left for this section` : `You've used the ${d.ai_max || 3} AI designs for this section`}</p></div>`;
    const sc = document.createElement("div"); sc.className = "ak-scrim"; document.body.append(sc, w); w._scrim = sc;
    w.querySelectorAll(".lk-card").forEach((b) => { const it = d.items[+b.dataset.i]; b.querySelector(".lk-shot").appendChild(lookFrame(it.html));
      b.onclick = () => { closeLooks(); if (it.ref === d.current) return; if (swapLook(sec, it.html, d.css)) toast(`Back to: ${it.label}. Press Ctrl/⌘ Z to undo.`); }; });
    w.querySelector(".ak-x").onclick = closeLooks; sc.onclick = closeLooks;
    w.querySelector(".lk-ai").onclick = () => aiLook(sec, w);
    w._key = (e) => { if (e.key === "Escape") { e.preventDefault(); closeLooks(); } }; addEventListener("keydown", w._key, true);
  }
  function closeLooks() { const w = $("looksPop"); if (!w) return; removeEventListener("keydown", w._key, true); if (w._scrim) w._scrim.remove(); w.remove(); }
  async function aiLook(sec, w) {
    const b = w.querySelector(".lk-ai"); b.disabled = true;
    const r = await wsApi("looks/ai", jpost({ page: E.page, sec: secKey(sec), html: secHtml(sec) }));
    const d = await r.json().catch(() => ({}));
    if (!r.ok) {
      if (d.error === "limit") { w.querySelector(".lk-note").textContent = "You've used the 3 AI designs for this section"; return; }
      b.disabled = false; return toast(lookErr(d));
    }
    closeLooks(); aimAt(sec); stopEdit(); E.select(null);
    fastAi("redesign", sec, "", () => zoneSend(sec, describe(sec) + "redesign this section in a new layout in the same style, keeping its words and photos. Change only this section."));
  }
  E.looks = { tryLook, openLooks };
  E.menuExtras = E.menuExtras || [];      // add-ons add right-click items here (see ctxMenu)
  // add-ons: a whole new section put on the page (one normal save; Ctrl/⌘ Z undoes it). css = the add-on's stylesheet text,
  // kept live while editing (the saved page links cssFile). where: the section to go after (else before the footer).
  // where a whole new section goes when a box is picked (E.insertSection): { el, blank } or null (= after the pick's section)
  const NOHOLD = /^(UL|OL|DL|MENU|TABLE|THEAD|TBODY|TFOOT|TR|COLGROUP|DETAILS|FIELDSET|SELECT|DATALIST|A|SPAN|STRONG|EM|B|I|U|SMALL|LABEL|BUTTON|SUMMARY|SUP|SUB|MARK|CODE|TIME|ABBR|FORM|HTML|BODY|HEAD)$/;
  const addedIn = new WeakSet();          // sections put inside a box by insertSection (the next one goes beside them)
  function insertHost(el) {
    if (!el || !el.isConnected || el.nodeType !== 1 || el.ownerDocument !== doc) return null;
    const tops = topSections();
    // a page section itself (picked by its padding, in Layers, or the one just added, which stays picked): after it, as
    // before, so adding sections one after another never nests them (review 2026-11-24). Only an empty section is filled.
    if (tops.includes(el)) return blankSec(el) ? { el, blank: true } : null;
    if (el.matches(LEAF) || NOHOLD.test(el.tagName) || el.hasAttribute("data-gs-shape")) return null;
    // [data-gs-field]: a CMS item's rich text, rewritten by every item fill (gscms.py), so a section there would vanish
    if (el.closest('header, footer, nav, [data-gs-part], [data-gs-generated], template, [data-gs-collection], [data-gs-field], [data-gs-ticker], [data-gs-slider], [data-gs-faq], [data-gs-block], form, a, button, .gs-tk, .gs-mq-track, .gs-sl-track')) return null;
    const W = doc.defaultView, c = W.getComputedStyle(el);
    if (/^inline/.test(c.display) || c.display === "contents") return null;
    if (!tops.some((t) => t.contains(el))) return null;                       // only inside a page section
    // a row or grid box would make the full-width section one more column: it goes after the box (out of every row / grid
    // around it); a section already inside a box (one added before, still picked): beside it, not inside it
    const row = (x) => { const s = W.getComputedStyle(x); return /grid/.test(s.display) || (/flex/.test(s.display) && !/column/.test(s.flexDirection)); };
    if (el.tagName === "SECTION" || addedIn.has(el) || row(el)) {
      let ref = el;
      while (ref.parentElement && !tops.includes(ref.parentElement) && row(ref.parentElement)) ref = ref.parentElement;
      return { el: ref, after: true };
    }
    return { el, blank: false };
  }
  E.insertSection = (html, css, cssFile, after) => {
    if (!doc) return null;
    const t = doc.createElement("template"); t.innerHTML = String(html || "").trim();
    const el = t.content.firstElementChild; if (!el) return null;
    if (cssFile) {
      let l = [...doc.querySelectorAll('link[rel="stylesheet"]')].find((x) => (x.getAttribute("href") || "").split("?")[0].endsWith(cssFile));
      if (!l) { l = doc.createElement("link"); l.rel = "stylesheet"; l.setAttribute("href", relPath(cssFile)); const ed = doc.querySelector('link[href*="gs-edits.css"]'); if (ed) ed.before(l); else doc.head.appendChild(l); }
      const sid = "gs-ed-addon-" + cssFile.replace(/[^\w]+/g, "-");
      let s = doc.getElementById(sid); if (!s) { s = doc.createElement("style"); s.id = sid; }
      l.after(s); s.textContent = css || "";
    }
    stopEdit(); E.select(null);
    const nu = doc.importNode(el, true), secs = topSections();
    const foot = secs.find((x) => x.tagName === "FOOTER" || /footer/i.test(x.getAttribute("data-gs-section") || "") || x.getAttribute("data-gs-part") === "footer");
    // a box picked on the page that can hold things (a section, a container, a stack): the new section goes INSIDE it, as its
    // last child (QA session 7 BUG-03: "it lands at the bottom of the page as a new section instead of inside the selected
    // container"). An empty section is filled: the new one takes its place. Nothing picked, or a pick that holds no layers
    // (a text, a picture, a button, a smart block, the header / footer, a component, a CMS list): after that pick's section as before.
    const into = insertHost(after);
    if (into && into.blank) {
      // the empty section keeps its own name and builder look (its gse- class + data-gs-id carry the styles set on it)
      const old = into.el;
      if (old.getAttribute("data-gs-name") && !nu.hasAttribute("data-gs-name")) nu.setAttribute("data-gs-name", old.getAttribute("data-gs-name"));
      if (old.getAttribute("data-gs-id") && !nu.hasAttribute("data-gs-id")) { nu.setAttribute("data-gs-id", old.getAttribute("data-gs-id")); [...old.classList].filter((k) => k.startsWith("gse-")).forEach((k) => nu.classList.add(k)); }
      if (old.id && !nu.id) nu.id = old.id;
      old.replaceWith(nu);
    } else if (into) {
      if (nu.hasAttribute("data-gs-section")) {                        // a part of a section now, not a page section of its own
        if (!nu.hasAttribute("data-gs-name")) nu.setAttribute("data-gs-name", (nu.getAttribute("data-gs-section") || "Section").replace(/[-_]+/g, " ").replace(/^./, (c) => c.toUpperCase()).slice(0, 40));
        nu.removeAttribute("data-gs-section");
      }
      if (into.after) into.el.after(nu); else into.el.appendChild(nu);
      addedIn.add(nu);
    } else {
      const at = after && after.isConnected ? (topSections().find((x) => x === after || x.contains(after)) || null) : null;
      if (at) at.after(nu); else if (foot) foot.before(nu); else if (secs.length) secs[secs.length - 1].after(nu); else (doc.querySelector("main") || doc.body).appendChild(nu);
    }
    unhideIn([nu, ...nu.querySelectorAll("*")]);
    nameSections(topSections()); scanStates(); save();
    E.select(nu); nu.scrollIntoView({ block: "start", behavior: "smooth" });
    nu.setAttribute("data-gs-ed-flash", ""); setTimeout(() => nu.removeAttribute("data-gs-ed-flash"), 1600);
    return nu;
  };

  // ---------- actions ----------
  // what the AI is asked about, said so it can't be mistaken for a neighbour: the section's id and its own heading
  // (2026-10-24: a redesign went to the coupons section instead of the one on screen)
  const headOf = (x) => { const h = x && x.querySelector && x.querySelector("h1,h2,h3"); return h ? h.textContent.trim().replace(/\s+/g, " ").slice(0, 90) : ""; };
  function describe(el) {
    const sec = el.closest("[data-gs-section]") || topSections().find((t) => t === el || t.contains(el));
    const sid = (x) => x && x.getAttribute("data-gs-section"), isSec = topSections().includes(el) || (el.hasAttribute && el.hasAttribute("data-gs-section"));
    const secTxt = (x) => `the ${sid(x) ? `"${sid(x)}" ` : ""}section${headOf(x) ? ` whose heading is "${headOf(x)}"` : ""}`;
    // the words as a reader sees them (innerText keeps the gaps between boxes: "Re: Lunch next Tuesday? To Daniel", never
    // "Lunch next Tuesday?To Daniel"); a box holding several parts is named by what it is, with a short sample of its words
    const read = (x) => String((x && (x.innerText || x.textContent)) || "").replace(/\s+/g, " ").trim();
    const many = el.children && [...el.children].filter((k) => read(k)).length > 1;
    const nm = E.nameOf ? E.nameOf(el) : "";
    const what = el.tagName === "IMG" ? `the image "${el.getAttribute("alt") || el.getAttribute("src")}"` :
      isSec ? secTxt(el) : many ? `the ${nm ? `"${nm}" ` : ""}block that starts "${read(el).slice(0, 60)}"` : `the text "${read(el).slice(0, 80)}"`;
    // " ⟫ " ends the note: the chat shows the customer's own words with a small tag instead of this note (2026-11-11)
    return `On the ${E.page.replace(/\.html$/, "")} page, ${what}${sec && sec !== el ? ` (in ${secTxt(sec)})` : ""} ⟫ `;
  }
  // remember what was asked about, so the page shows it once the AI is done
  function aimAt(el) {
    const sec = topSections().find((t) => t === el || t.contains(el)) || el;
    E.aiTarget = { page: E.page, sec: sec.getAttribute("data-gs-section") || "", id: sec.getAttribute("data-gs-id") || "", head: headOf(sec), name: E.nameOf(sec), at: Date.now() };
  }
  // ---------- the AI works on one part, the rest stays yours (2026-11-10: "when a change is made on a specific section,
  // item or illustration, instead of locking the full website, show a nice AI magic effect on that area"). A redesign / Ask AI
  // / new section sent from the canvas covers only that part with the AI effect; everything else stays editable. Saves made
  // meanwhile go with the page as it was when the AI started (ai_base): the workspace keeps them and merges them onto the
  // AI's work when it ends (wsd.py ai_wait). A shared site, or a message while the AI is already busy, keeps the full lock. ----------
  E.aiZone = null;
  function zoneOn() { return !!(E.aiZone && E.aiZone.sent && (GS.busy || E.reloading)); }
  E.zoneOn = zoneOn;
  function zoneEl() {
    if (fastBusy && fastBusy.isConnected) return fastBusy;            // a quick AI answer on its way: the same effect, a few seconds
    const z = E.aiZone; if (!zoneOn() || !doc || z.page !== E.page) return null;
    if (z.el && z.el.isConnected && z.el.ownerDocument === doc && z.el.getClientRects().length) return z.el;   // hidden here (phone view): its section
    const tops = topSections();
    return (z.sec && doc.querySelector(`[data-gs-section="${CSS.escape(z.sec)}"]`)) || (z.id && doc.querySelector(`[data-gs-id="${CSS.escape(z.id)}"]`))
      || (z.head && tops.find((x) => headOf(x) === z.head)) || null;
  }
  function zoneHas(el) { let z = null; try { z = zoneEl(); } catch (x) {} return !!(z && el && (z === el || z.contains(el))); }
  E.zoneHas = zoneHas;
  // set up the effect on el before a request about it is sent (also from the chat box, Ask AI's tag): null = the usual lock
  async function zoneArm(el, label) {
    const wsNew = !!(GS.st && GS.st.turn_est && typeof GS.st.turn_est === "object");
    if (!wsNew || (window.Collab && Collab.on) || GS.busy || GS.queued || !doc || E.mode !== "edit" || !el || !el.isConnected || el.ownerDocument !== doc) return null;
    aimAt(el);
    try { await E.flush(); if (window.Inspector && Inspector.flush) await Inspector.flush(); } catch (x) {}
    const z = Object.assign({}, E.aiTarget, { base: { [E.page]: serialize() }, css: window.Inspector && Inspector.cssText ? Inspector.cssText() : null,
      label: label || "Working on this part", sent: true, el: el && el.isConnected ? el : null });   // the item itself while it stays on screen
    E.aiZone = z;
    return z;
  }
  E.zoneArm = zoneArm;
  E.zoneDrop = (z) => { if (z && E.aiZone === z) E.aiZone = null; };
  E.zoneSent = () => toast("The AI is on it. You can keep editing the rest of the page.");
  // (an older workspace — its status has no turn_est — would refuse edits made while the AI works and could save over the
  // AI's work after: it keeps the full lock until it restarts with the new version)
  async function zoneSend(el, msg, label) {
    const z = await zoneArm(el, label);
    if (!z) return window.sendMsg(msg);
    let ok; try { ok = await window.sendMsg(msg); } catch (x) { ok = false; }
    if (ok !== true) E.zoneDrop(z); else E.zoneSent();
    return ok;
  }
  E.zoneSend = zoneSend;
  // the effect: drawn over the canvas like the selection boxes; it also catches clicks, so that part can't be edited meanwhile
  const AZ_SPARK = '<svg viewBox="0 0 24 24" width="15" height="15" fill="none" aria-hidden="true"><path d="M15 2L15.54 4.39C16 6.42 17.58 8 19.61 8.46L22 9L19.61 9.54C17.58 10 16 11.58 15.54 13.61L15 16L14.46 13.61C14 11.58 12.42 10 10.39 9.54L8 9L10.39 8.46C12.42 8 14 6.42 14.46 4.39L15 2Z" fill="currentColor"/><path d="M7 12L7.38 13.71C7.71 15.16 8.84 16.29 10.29 16.62L12 17L10.29 17.38C8.84 17.71 7.71 18.84 7.38 20.29L7 22L6.62 20.29C6.29 18.84 5.16 17.71 3.71 17.38L2 17L3.71 16.62C5.16 16.29 6.29 15.16 6.62 13.71L7 12Z" fill="currentColor" opacity=".7"/></svg>';
  function drawZone() {
    const stage = $("stage"), site = $("site");
    let Z = $("aizone");
    const el = doc && stage && site && site.contentDocument === doc && E.mode === "edit" ? zoneEl() : null;
    if (!el || !stage.clientWidth) { if (Z && !Z.hidden) { Z.hidden = true; Z._sig = ""; } return; }
    if (!Z) {
      Z = document.createElement("div"); Z.id = "aizone"; Z.className = "aizone";
      // the label sits on the overlay, not in the part: on a small part (a menu, a button) it goes just below it instead of
      // being squeezed inside (2026-11-11: "when an item is small, AI edits look like this")
      Z.innerHTML = `<div class="az-box" role="status" aria-live="polite"><i class="az-ring"><i></i></i><i class="az-glow"></i><i class="az-sweep"></i><i class="az-dots"></i></div><span class="az-pill"><span class="az-spark">${AZ_SPARK}</span><b></b><em></em></span>`;
      stage.appendChild(Z);
      const box = Z.firstChild;
      box.addEventListener("wheel", (e) => { if (!doc) return; e.preventDefault(); doc.defaultView.scrollBy(e.deltaX / zf(), e.deltaY / zf()); }, { passive: false });
      box.addEventListener("pointerdown", (e) => { e.preventDefault(); e.stopPropagation(); });
      box.addEventListener("click", (e) => { e.preventDefault(); toast("The AI is working on this part. You can edit everything else meanwhile."); });
      box.addEventListener("contextmenu", (e) => e.preventDefault());
    }
    const z = zf(), fr = site.getBoundingClientRect(), st = stage.getBoundingClientRect(), de = doc.documentElement;
    const vw = (de.clientWidth || doc.defaultView.innerWidth) * z, vh = (de.clientHeight || doc.defaultView.innerHeight) * z;
    const cl = Math.round(fr.left - st.left - stage.clientLeft + stage.scrollLeft), ct = Math.round(fr.top - st.top - stage.clientTop + stage.scrollTop);
    const r = el.getBoundingClientRect(), x = Math.round(Math.max(0, r.left * z)), y = Math.round(r.top * z), w = Math.round(Math.min(vw, r.right * z) - x), h = Math.round(r.height * z);
    const quick = fastBusy && fastBusy === el, T = GS.turn || { kind: "change", pct: 4, phase: 0 };
    const L = !quick && !E.reloading && window.turnLive ? turnLive(T) : null;          // real time, against how long these really take
    const qs = quick && E._fastT0 ? Math.max(0, Math.round((Date.now() - E._fastT0) / 1000)) : 0;
    const pct = L ? L.pct + "% · " + L.ago + " · " + L.left : quick ? qs + " s · usually under 30 s" : "";
    const what = quick ? "Designing it" : E.reloading ? "Putting it in place" : (typeof phaseLabel === "function" && GS.turn ? phaseLabel(T) : "") || "Working";
    const title = quick ? "Quick AI" : (GS.turn && GS.turn.title) || (E.aiZone && E.aiZone.label) || "AI at work";
    const py = Math.max(14, Math.min(h - 50, -y + 14));                // the label stays in sight while the part scrolls
    const sig = [cl, ct, vw, vh, x, y, w, h, title, what, pct].join(",");
    if (Z._sig === sig && !Z.hidden) return;
    Z._sig = sig; Z.hidden = false;
    Z.style.cssText = `left:${cl}px;top:${ct}px;width:${Math.round(vw)}px;height:${Math.round(vh)}px`;
    const box = Z.firstChild; box.style.cssText = `left:${x}px;top:${y}px;width:${w}px;height:${h}px;--az-d:${Math.ceil(Math.hypot(w, h)) + 4}px`;   // the turning border covers the box at every angle
    const small = h < 96 || w < 280; box.classList.toggle("az-small", small); box.style.borderRadius = small ? Math.max(4, Math.min(10, Math.round(h / 2))) + "px" : "";
    const pill = Z.querySelector(".az-pill"); pill.classList.toggle("az-out", small);
    const below = y + h + 10 + 40 <= vh || y - 50 < 0;
    pill.querySelector("b").textContent = title; pill.querySelector("em").textContent = what + (pct ? " · " + pct : "");
    pill.style.top = (small ? (below ? y + h + 10 : y - 50) : y + py) + "px";
    const half = Math.min(vw / 2, (pill.offsetWidth || 280) / 2 + 10);                // the whole label stays on the page
    pill.style.left = Math.round(Math.min(Math.max(x + w / 2, half), vw - half)) + "px";
  }
  (function zoneLoop() { try { drawZone(); } catch (x) {} requestAnimationFrame(zoneLoop); })();
  // ---------- fast AI edits (2026-11-09: "the AI will instantly access the style guides and tokens first, then do the
  // job following all the tokens … make sure AI cost is very less"). The workspace reads the site's tokens, makes ONE tool-less
  // call to the customer's AI and returns just the element (gsfast.py); it goes in place here as one Undo step. Seconds,
  // not minutes, and a fraction of the AI plan a full chat turn uses. Anything it can't do goes to the full AI as before. ----------
  let fastBusy = null;
  async function fastAi(mode, el, request, fallback, ref) {
    if (fastBusy) return toast("The AI is already designing something. One moment.");
    const tops = topSections(), sec = tops.find((t) => t === el || t.contains(el)) || el, i = tops.indexOf(sec);
    const target = mode === "change" ? el : sec;
    const part = mode === "new" ? "" : mode === "change" ? (() => { const c = E.clean(el); return c.outerHTML; })() : secHtml(sec);
    if (part.length > 60000) return fallback();                        // too big for one quick answer
    const body = { page: E.page, mode, request: request || "", html: part, ref: ref || "", name: E.nameOf(mode === "change" ? el : sec), sid: sec.getAttribute && sec.getAttribute("data-gs-section") || "",
      before: i > 0 ? secHtml(tops[i - 1]) : "", after: i >= 0 && i < tops.length - 1 ? secHtml(tops[i + 1]) : "" };
    stopEdit(); E.select(null);
    fastBusy = target; target.setAttribute("data-gs-ed-busy", ""); const fastT0 = Date.now(); E._fastT0 = fastT0;
    const note = say2(mode === "new" ? "Designing your section…" : mode === "redesign" ? "Redesigning this section…" : "Making the change…");
    let r, d = {};
    try { r = await wsApi("ai/edit", jpost(body)); d = await r.json().catch(() => ({})); } catch (e) { r = null; }
    fastBusy = null; if (target.isConnected) target.removeAttribute("data-gs-ed-busy"); note();
    if (!r || !r.ok || !d.html || !target.isConnected) {
      if (d.error === "ai" || d.error === "signed_out") return gsAlert("Connect your AI first (in the AI Designer tab), then try again.", { title: "AI not connected" });
      if (!target.isConnected) return;
      toast("Handing this one to the full AI…"); return fallback();
    }
    const t = doc.createElement("template"); t.innerHTML = String(d.html).trim();
    const nu0 = t.content.firstElementChild; if (!nu0) return fallback();
    E.markStep();
    const nu = doc.importNode(nu0, true);
    if (mode !== "change" && !nu.hasAttribute("data-gs-section") && body.sid) nu.setAttribute("data-gs-section", body.sid);
    if (mode === "change" && target.hasAttribute("data-gs-section") && !nu.hasAttribute("data-gs-section")) nu.setAttribute("data-gs-section", target.getAttribute("data-gs-section"));
    // the site's shared components (buttons, cards…) stay exactly the site's own: an AI copy that differs would change it on
    // every page. Each one is the site's own copy again, with the AI's words and link (2026-11-09 staging test)
    [...nu.querySelectorAll("[data-gs-part]")].forEach((x) => {
      if (!x.isConnected && !nu.contains(x)) return;
      const n = x.getAttribute("data-gs-part"), src = [...doc.querySelectorAll("[data-gs-part]")].find((y) => y.getAttribute("data-gs-part") === n);
      if (!src) { x.removeAttribute("data-gs-part"); return; }
      const c = src.cloneNode(true), href = x.getAttribute("href"), txt = x.textContent.trim().replace(/\s+/g, " ");
      if (href && c.hasAttribute("href")) c.setAttribute("href", href);
      const own = [c, ...c.querySelectorAll("*")].find((e) => [...e.childNodes].some((t) => t.nodeType === 3 && t.textContent.trim()));
      if (txt && own && c.textContent.trim().length < 80) { const tn = [...own.childNodes].find((t) => t.nodeType === 3 && t.textContent.trim()); tn.textContent = txt; }
      c.removeAttribute("data-gs-id"); c.querySelectorAll("[data-gs-id]").forEach((k) => k.removeAttribute("data-gs-id"));
      x.replaceWith(c);
    });
    [nu, ...nu.querySelectorAll("[id]")].forEach((x) => { const o = x.id && doc.getElementById(x.id); if (o && o !== target && !target.contains(o)) x.removeAttribute("id"); });   // never a second #id on the page
    target.replaceWith(nu);
    unhideIn([nu, ...nu.querySelectorAll("*")]);
    if (window.Inspector && Inspector.reId) Inspector.reId(nu);
    nameSections(topSections()); scanStates(); save();
    E.select(nu); nu.setAttribute("data-gs-ed-flash", ""); setTimeout(() => nu.removeAttribute("data-gs-ed-flash"), 1600);
    toast((mode === "new" ? "Section designed" : mode === "redesign" ? "Section redesigned" : "Done") + ` in ${Math.max(1, Math.round((Date.now() - fastT0) / 1000))} s. Press Ctrl/⌘ Z to undo.`);
  }
  E.fastAi = fastAi;
  // a status that stays until the answer is in (a toast would time out)
  function say2(text) {
    const n = document.createElement("div"); n.className = "fastnote"; n.innerHTML = `<span class="fn-spin"></span><span>${esc(text)}</span>`;
    document.body.appendChild(n); requestAnimationFrame(() => n.classList.add("in"));
    return () => { n.classList.remove("in"); setTimeout(() => n.remove(), 250); };
  }
  // one click: the AI gives this section a fresh layout, keeping its words and the site's look
  function redesign(sec) {
    const name = E.nameOf(sec);
    aimAt(sec); stopEdit(); E.select(null);
    zoneSend(sec, describe(sec) + `redesign this "${name}" section with a genuinely new layout made for this business, not a ready-made block from the design. Keep its message and content, and the site's colors, fonts and style. Change only this section.`);
  }
  // Ask AI: what it's about goes on a tag above the message box (not into the text, so it can't be typed over);
  // the tag's words are added in front of the message when it's sent
  // Ask AI opens a small box right under the bar (2026-10-22: people won't notice the chat on the left); the request
  // goes to the chat with what it's about, exactly as before. No bar on screen → the tag above the chat box, as before.
  // a typed redesign wish that needs real design work, not a quick reshuffle: long, or asking for top-quality / new artwork
  const bigAsk = (t) => { t = String(t || "").trim(); if (!t) return false;
    return t.split(/\s+/).length >= 15 || /world[- ]?class|senior|premium|award|stunning|from scratch|complete(ly)? (new|different)|illustrat|bento|creative|wow|polish/i.test(t); };
  E.bigAsk = bigAsk;
  function askAi(el, redo) {
    // one AI button (2026-10-24): a small box under it — say how you want it, add a reference photo, or let the AI decide
    const pg = E.page === "index.html" ? "Home" : E.page.replace(/\.html$/, "").split("/").pop().replace(/[-_]+/g, " ").replace(/^./, (c) => c.toUpperCase());
    const btn = $("edbar") && !$("edbar").hidden && $("edbar").querySelector(".eb-dark");
    if (!btn && !redo) return window.setAiContext({ text: describe(el), label: `${pg} · ${E.nameOf(el)}`, el });     // el: the AI effect goes on it
    const old = $("askPop"); if (old) { if (old._close) old._close(); else { old.remove(); if (old._scrim) old._scrim.remove(); } if (old._for === el) return; }
    const w = document.createElement("div"); w.id = "askPop"; w.className = "askpop"; w._for = el;
    const name = E.nameOf(el), hd = headOf(topSections().find((t) => t === el || t.contains(el)) || el), ideas = redo ? ["More photos, less text", "A bolder layout", "Simpler and calmer"] : el.tagName === "IMG" ? ["Use a brighter photo", "Show the team at work"]
      : ["Make it shorter", "Make it friendlier", "Fix the wording"];
    w.innerHTML = `<div class="ak-head">${BI('<path d="M15 2L15.5387 4.39157C15.9957 6.42015 17.5798 8.00431 19.6084 8.46127L22 9L19.6084 9.53873C17.5798 9.99569 15.9957 11.5798 15.5387 13.6084L15 16L14.4613 13.6084C14.0043 11.5798 12.4202 9.99569 10.3916 9.53873L8 9L10.3916 8.46127C12.4201 8.00431 14.0043 6.42015 14.4613 4.39158L15 2Z" stroke="currentColor" stroke-linejoin="round" stroke-width="1.5"/><path d="M7 12L7.38481 13.7083C7.71121 15.1572 8.84275 16.2888 10.2917 16.6152L12 17L10.2917 17.3848C8.84275 17.7112 7.71121 18.8427 7.38481 20.2917L7 22L6.61519 20.2917C6.28879 18.8427 5.15725 17.7112 3.70827 17.3848L2 17L3.70827 16.6152C5.15725 16.2888 6.28879 15.1573 6.61519 13.7083L7 12Z" stroke="currentColor" stroke-linejoin="round" stroke-width="1.5"/>')}<span>${redo ? "Redesign" : "Ask AI about"} <b>${esc(name)}</b>${hd ? `<i class="ak-sec">${esc(hd)}</i>` : ""}</span><button type="button" class="ak-x" aria-label="Close" title="Close (Esc)">${BI('<path d="M18 6L6 18M6 6L18 18" stroke="currentColor" stroke-width="1.5"/>')}</button></div>
      <div class="ak-box"><textarea rows="2" placeholder="${redo ? "How should it look? (optional) e.g. a big photo on the left and three short points" : "What should change? e.g. make the headline shorter and warmer"}"></textarea>
        <button class="ak-send" aria-label="Send" disabled>${BI('<path d="M12 5.5V19" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="1.5"/><path d="M18 11C18 11 13.5811 5.00001 12 5C10.4188 4.99999 6 11 6 11" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="1.5"/>')}</button></div>
      <div class="ak-ref" hidden></div>
      <div class="ak-row"><label class="ak-photo" title="A screenshot or photo of a design you like">${BI('<circle cx="7.5" cy="7.5" r="1.5" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="1.5"/><path d="M2.5 12C2.5 7.52166 2.5 5.28249 3.89124 3.89124C5.28249 2.5 7.52166 2.5 12 2.5C16.4783 2.5 18.7175 2.5 20.1088 3.89124C21.5 5.28249 21.5 7.52166 21.5 12C21.5 16.4783 21.5 18.7175 20.1088 20.1088C18.7175 21.5 16.4783 21.5 12 21.5C7.52166 21.5 5.28249 21.5 3.89124 20.1088C2.5 18.7175 2.5 16.4783 2.5 12Z" stroke="currentColor" stroke-width="1.5"/><path d="M5 21C9.37246 15.775 14.2741 8.88406 21.4975 13.5424" stroke="currentColor" stroke-width="1.5"/>')}<span>Add reference photo</span>
        <input type="file" accept=".jpg,.jpeg,.png,.webp" hidden></label>
        ${redo ? `<button type="button" class="ak-auto">${BI('<path d="M15 2L15.5387 4.39157C15.9957 6.42015 17.5798 8.00431 19.6084 8.46127L22 9L19.6084 9.53873C17.5798 9.99569 15.9957 11.5798 15.5387 13.6084L15 16L14.4613 13.6084C14.0043 11.5798 12.4202 9.99569 10.3916 9.53873L8 9L10.3916 8.46127C12.4201 8.00431 14.0043 6.42015 14.4613 4.39158L15 2Z" stroke="currentColor" stroke-linejoin="round" stroke-width="1.5"/><path d="M7 12L7.38481 13.7083C7.71121 15.1572 8.84275 16.2888 10.2917 16.6152L12 17L10.2917 17.3848C8.84275 17.7112 7.71121 18.8427 7.38481 20.2917L7 22L6.61519 20.2917C6.28879 18.8427 5.15725 17.7112 3.70827 17.3848L2 17L3.70827 16.6152C5.15725 16.2888 6.28879 15.1573 6.61519 13.7083L7 12Z" stroke="currentColor" stroke-linejoin="round" stroke-width="1.5"/>')}<span>Let AI decide</span></button>` : ""}</div>
      <div class="ak-ideas">${ideas.map((x) => `<button type="button">${esc(x)}</button>`).join("")}</div>`;
    document.body.appendChild(w);
    if (btn) {      // under the bar's AI button, with its arrow
      const r = btn.getBoundingClientRect(), W = 400;
      w.style.left = Math.max(10, Math.min(r.left + r.width / 2 - W / 2, innerWidth - W - 10)) + "px"; w.style.top = r.bottom + 12 + "px";
      w.style.setProperty("--ak-arrow", Math.round(r.left + r.width / 2 - parseFloat(w.style.left)) + "px");
    } else {      // from the right-click menu or Layers (2026-10-24): the middle of the screen, over a soft scrim that closes it
      w.classList.add("askpop--center");
      const sc = document.createElement("div"); sc.className = "ak-scrim"; document.body.insertBefore(sc, w); w._scrim = sc;
    }
    const ta = w.querySelector("textarea"), go = w.querySelector(".ak-send"), refBox = w.querySelector(".ak-ref"), pick = w.querySelector(".ak-photo input");
    let ref = null;
    const auto = w.querySelector(".ak-auto");
    // Redesign has ONE button (2026-11-10: "two buttons are confusing… I mistakenly click Let AI decide"): it reads
    // "Let AI decide" while the box is empty and "Redesign" once something is typed or a photo is added, and always uses them
    const fit = () => { ta.style.height = "auto"; ta.style.height = Math.min(160, ta.scrollHeight) + "px"; go.disabled = !ta.value.trim() && !ref;
      if (auto) { const has = !!ta.value.trim() || !!ref; auto.classList.toggle("has", has); const l = auto.querySelector("span"); if (l) l.textContent = has ? "Redesign" : "Let AI decide"; } };
    const close = () => { w.remove(); if (w._scrim) w._scrim.remove(); document.removeEventListener("pointerdown", off, true); removeEventListener("keydown", esc_, true); };
    w._close = close;
    const esc_ = (e) => { if (e.key === "Escape") { e.preventDefault(); close(); } };   // Esc anywhere, not only in the text box
    addEventListener("keydown", esc_, true);
    w.querySelector(".ak-x").onclick = () => close();
    const off = (e) => { if (!w.contains(e.target) && !(btn && btn.contains(e.target))) close(); };
    const refLine = () => ref ? ` Use the reference photo I added (~/work/uploads/${ref}) as the look to aim for: its layout, spacing and feel, never its words, brand or logo.` : "";
    const keep = ` Keep its message and content, and the site's colors, fonts and style. Change only this ${redo ? "section" : "part"}.`;
    const send = (auto) => {
      const t = ta.value.trim(); if (!t && !ref && !auto) return;
      close(); stopEdit(); E.select(null);
      aimAt(el);
      if (redo && auto && !ref) return redesign(el);
      const full = () => zoneSend(el, describe(el) + (redo ? `redesign this "${name}" section with a genuinely new layout made for this business${t ? ": " + t : ""}.` + refLine() + keep : (t || "improve it") + "." + refLine()));
      // a big creative ask goes straight to the full AI (2026-11-10: the quick answer gave a careful reshuffle for
      // "make the bento world-class, illustrations like a senior designer"): it can look at the page and check its work
      if (redo && bigAsk(t)) { toast("A big redesign: the full AI is on it. It takes a few minutes."); return full(); }
      // a reference photo: the cheapest model that can see reads its layout first (gsfast.py), then the same quick answer
      fastAi(redo ? "redesign" : "change", el, t || (redo ? "" : "improve it"), full, ref || "");
    };
    pick.onchange = () => { const f = pick.files[0]; pick.value = ""; if (f) addRef(f); };
    ta.addEventListener("paste", (e) => {        // a copied screenshot or photo pastes straight in (2026-10-24)
      const f = [...((e.clipboardData && e.clipboardData.files) || [])].find((x) => /^image\/(jpeg|png|webp)$/.test(x.type));
      if (f) { e.preventDefault(); addRef(f.name && f.name !== "image.png" ? f : new File([f], "pasted-" + Date.now() + "." + f.type.split("/")[1], { type: f.type })); }
    });
    const addRef = async (f) => {
      refBox.hidden = false; refBox.innerHTML = `<span class="ak-up">Adding ${esc(f.name)}…</span>`;
      const res = await fetch(`${P}/w/${GS.ws.id}/api/upload?name=${encodeURIComponent(f.name)}`, { method: "POST", body: f, credentials: "same-origin", headers: { "X-GSW": "1", ...(window.siteHdr ? siteHdr() : {}) } });
      const d = await res.json().catch(() => ({}));
      if (!res.ok || !d.saved) { refBox.hidden = true; ref = null; fit(); return gsAlert(d.message || "That photo couldn't be added."); }
      ref = d.saved;
      refBox.innerHTML = `<img alt="" src="${URL.createObjectURL(f)}"><span>${esc(d.saved)}</span><button type="button" aria-label="Remove the reference photo">×</button>`;
      refBox.querySelector("button").onclick = () => { ref = null; refBox.hidden = true; refBox.innerHTML = ""; fit(); };
      fit();
    };
    if (auto) { auto.onclick = () => send(!ta.value.trim() && !ref); go.hidden = true; w.classList.add("ak-one"); fit(); }
    ta.oninput = fit; go.onclick = () => send(false);
    // Enter does what the one button says (Let AI decide when empty, Redesign with the words typed)
    ta.onkeydown = (e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); if (auto) auto.click(); else send(false); } if (e.key === "Escape") close(); };
    w.querySelectorAll(".ak-ideas button").forEach((b) => b.onclick = () => { ta.value = b.textContent; fit(); ta.focus(); });
    setTimeout(() => { document.addEventListener("pointerdown", off, true); ta.focus(); }, 0);
  }
  function editLink(a) {
    gsPrompt("A page like about.html, or a full web address.", { title: "Where should this link go?", value: a.getAttribute("href") || "", placeholder: "https://" }).then((v) => {
      if (v === null) return; if (v.trim() && !safeUrl(v.trim())) return gsAlert("That link can't be used. Use a page, an https:// address, an email or a phone number.");
      a.setAttribute("href", v.trim()); save(); });
  }
  function altText(img) {
    gsPrompt("Describe this image for people who can't see it. Search engines read it too.", { title: "Image description", value: img.getAttribute("alt") || "", placeholder: "e.g. A wooden sailing boat on the Tagus at sunset" })
      .then((v) => { if (v === null) return; img.setAttribute("alt", v.trim()); save(); });
  }
  function replaceImg(img) {
    const pick = $("imgPick");
    pick.onchange = async () => {
      const f = pick.files[0]; pick.value = ""; if (!f) return;
      return imgInto(img, f);
    };
    pick.click();
  }
  // a picture file dropped from the computer onto a picture on the page replaces it (2026-11-11: "I cannot drag and
  // drop inside it from the visual builder"); dropped anywhere else, the browser never opens the file instead of the builder
  const dropImg = (e) => { const t = e.target && e.target.closest ? e.target : null; if (!t) return null;
    const im = t.closest("img") || (t.querySelectorAll && t.querySelectorAll("img").length === 1 && !t.textContent.trim() ? t.querySelector("img") : null);
    if (im) return im.closest("[data-gs-generated], template") ? null : im;
    // a box whose picture is its background (a photo card, a hero backdrop): that picture is replaced
    for (let x = t, n = 0; x && x.nodeType === 1 && n < 4 && x !== x.ownerDocument.body; x = x.parentElement, n++) {
      if (x.closest("[data-gs-generated], template")) return null;
      if (/url\(/.test(x.ownerDocument.defaultView.getComputedStyle(x).backgroundImage)) return x;
    }
    return null; };
  const hasFiles = (e) => e.dataTransfer && [...(e.dataTransfer.types || [])].includes("Files");
  let dropOn = null;
  const dropMark = (im) => { if (dropOn === im) return; if (dropOn) dropOn.removeAttribute("data-gs-ed-imgdrop"); dropOn = im; if (im) im.setAttribute("data-gs-ed-imgdrop", ""); };
  E.wireImgDrop = (d) => {
    d.addEventListener("dragover", (e) => { if (!hasFiles(e) || E.mode !== "edit") return; e.preventDefault(); const im = dropImg(e); e.dataTransfer.dropEffect = im ? "copy" : "none"; dropMark(im); }, true);
    d.addEventListener("dragleave", (e) => { if (!e.relatedTarget) dropMark(null); }, true);
    d.addEventListener("drop", (e) => {
      if (!hasFiles(e)) return; e.preventDefault(); e.stopPropagation(); const im = dropImg(e); dropMark(null);
      if (E.mode !== "edit") return;
      if (!im) return toast("Drop the picture onto an image on the page to replace it.");
      const f = [...e.dataTransfer.files].find((x) => /^image\//.test(x.type)); if (!f) return toast("That file isn't a picture.");
      E.markStep(); E.select(im); imgInto(im, f);
    }, true);
  };
  async function imgInto(img, f) {
    if (img.tagName !== "IMG") {                            // a background picture: uploaded, then set as the box's Fill picture
      const r = await wsApi("asset?name=" + encodeURIComponent(f.name.toLowerCase().replace(/[^a-z0-9.]+/g, "-")), { method: "POST", body: f });
      const d = await r.json().catch(() => ({}));
      if (!r.ok) return gsAlert(d.error === "ai_busy" ? "The AI is working on your site. Try again when it's done." : (d.message || "Couldn't upload that image."));
      // its layers split at top-level commas: tints (gradients) stay, the picture layer becomes the new one
      const bg = doc.defaultView.getComputedStyle(img).backgroundImage, layers = []; let dep = 0, cur = "";
      for (const ch of bg) { if (ch === "(") dep++; if (ch === ")") dep--; if (ch === "," && !dep) { layers.push(cur.trim()); cur = ""; } else cur += ch; }
      if (cur.trim()) layers.push(cur.trim());
      let put = false; const next = layers.map((l) => /^url\(/.test(l) ? (put ? null : (put = true, `url("${d.path}")`)) : l).filter(Boolean);
      if (!put) next.push(`url("${d.path}")`);
      if (window.Inspector && Inspector.setFor) Inspector.setFor(img, { "background-image": next.join(", "), "background-size": "cover", "background-position": "center" }, true);
      save(); if (window.Inspector) Inspector.show(img); return;
    }
    {
      const name = f.name.toLowerCase().replace(/[^a-z0-9.]+/g, "-");
      const r = await wsApi("asset?name=" + encodeURIComponent(name), { method: "POST", body: f });
      const d = await r.json().catch(() => ({}));
      if (!r.ok) return gsAlert(d.error === "ai_busy" ? "The AI is working on your site. Try again when it's done." : (d.message || "Couldn't upload that image."));
      const rel = relPath(d.path);
      img.setAttribute("src", rel); img.removeAttribute("srcset"); img.removeAttribute("data-gs-placeholder");
      const pic = img.closest("picture"); if (pic) pic.querySelectorAll("source").forEach((s) => s.remove());
      save();
      img.addEventListener("load", () => { if (window.Inspector && Inspector.el === img) Inspector.show(img); }, { once: true });
    }
  }
  E.replaceImg = replaceImg;
  // a picture for a box's Fill (inspector fillPop): uploaded like a replaced image; → its path from the site's root, or null
  E.uploadAsset = () => new Promise((res) => {
    const pick = $("imgPick");
    pick.onchange = async () => {
      const f = pick.files[0]; pick.value = ""; if (!f) return res(null);
      const r = await wsApi("asset?name=" + encodeURIComponent(f.name.toLowerCase().replace(/[^a-z0-9.]+/g, "-")), { method: "POST", body: f });
      const d = await r.json().catch(() => ({}));
      if (!r.ok) { gsAlert(d.error === "ai_busy" ? "The AI is working on your site. Try again when it's done." : (d.message || "Couldn't upload that image.")); return res(null); }
      res(d.path);
    };
    pick.click();
  });
  const relPath = (p) => "../".repeat(E.page.split("/").length - 1) + p;
  E.relPath = relPath;
  // a link as written on this page ("../pricing.html#x") → from the site root ("pricing.html#x"); other addresses as they are
  E.rootOf = (h) => { h = String(h || ""); if (!h || /^([a-z][\w+.-]*:|\/|#)/i.test(h)) return h;
    const out = E.page.split("/").slice(0, -1); for (const x of h.split("/")) { if (x === "..") { if (!out.length) return h; out.pop(); } else if (x !== ".") out.push(x); } return out.join("/"); };

  // ---------- save (the page's own HTML, minus the editor's marks) ----------
  E.serialize = () => serialize();          // what a save sends (tests: the builder's own marks never reach the page)
  function serialize() {
    const root = doc.documentElement.cloneNode(true);
    root.querySelectorAll("#gs-ed-style, [id^='gs-ed-'], #gs-ts-live, [data-gs-ed-clone], iframe.fx-scan").forEach((x) => x.remove());
    [...root.style].filter((k) => k.startsWith("--gs-")).forEach((k) => root.style.removeProperty(k));   // Style-panel previews
    if (!root.getAttribute("style")) root.removeAttribute("style");
    root.removeAttribute("data-gs-ed-on"); root.removeAttribute("data-gs-ed-cmode");
    if (window.CompSync) { try { CompSync.beforeSave(root); } catch (x) { console.warn("[compsync]", x); } }   // a copy open in Edit main saves as the copy
    cleanTree(root);
    const dt = doc.doctype ? "<!DOCTYPE " + doc.doctype.name + ">\n" : "<!DOCTYPE html>\n";
    return dt + root.outerHTML + "\n";
  }
  // the editor's own marks off a copy of the page (or of one section, wrapped): what a save writes
  E.clean = (el) => { const c = el.cloneNode(true); cleanTree(c); return c; };     // collab.js: compare with the saved page
  E.unhide = (root) => unhideIn([root, ...root.querySelectorAll("*")]);          // collab.js: a part swapped in from someone else
  // the workspace shows each page with its files at fingerprinted addresses the browser keeps (gsfprint: _v/<tag>/images/a.webp);
  // what is saved, copied or sent to the AI always has the files' own addresses (2026-11-15: page switching speed)
  const VTAG = /(^|[^A-Za-z0-9_.-])_v\/[0-9a-f]{10}\//g, VATTR = ["src", "href", "srcset", "poster", "data-src", "data-srcset", "imagesrcset", "style", "data-gs-local", "data-gs-srcset", "data-gs-local-srcset"];
  const unV = (v) => v && v.includes("_v/") ? v.replace(VTAG, "$1") : v;
  E.unV = unV;
  function unVTree(root) {
    [root, ...root.querySelectorAll("*")].forEach((x) => { if (!x.getAttribute) return; VATTR.forEach((a) => { const v = x.getAttribute(a); if (v && v.includes("_v/")) x.setAttribute(a, unV(v)); }); });
    root.querySelectorAll && root.querySelectorAll("style").forEach((st) => { if (st.textContent.includes("_v/")) st.textContent = unV(st.textContent); });
  }
  function cleanTree(root) {
    unVTree(root);
    root.querySelectorAll('link[href*="gs-edits.css"][disabled]').forEach((l) => l.removeAttribute("disabled"));   // heals pages saved with it                                              // "editing": hover effects stay still
    root.querySelectorAll("[data-gs-ed-multi]").forEach((x) => x.removeAttribute("data-gs-ed-multi"));
    root.querySelectorAll("[data-gs-ed-mnnew]").forEach((x) => x.remove());                 // a menu item shown before its save
    root.querySelectorAll("[data-gs-ed-gone]").forEach((x) => x.removeAttribute("data-gs-ed-gone"));
    // the Menu panel's instant look (names, links, order) is only on screen: the page file keeps what it had until the
    // menu's own save rebuilds the header (a page save in between never writes half a menu change)
    root.querySelectorAll("[data-gs-ed-ord]").forEach((p) => { const ks = [...p.children];
      if (ks.every((k) => k.hasAttribute("data-gs-ed-i"))) ks.sort((a, b) => a.getAttribute("data-gs-ed-i") - b.getAttribute("data-gs-ed-i")).forEach((k) => p.appendChild(k));
      p.removeAttribute("data-gs-ed-ord"); });
    root.querySelectorAll("[data-gs-ed-i]").forEach((x) => x.removeAttribute("data-gs-ed-i"));
    root.querySelectorAll("[data-gs-ed-href0]").forEach((a) => { a.setAttribute("href", a.getAttribute("data-gs-ed-href0")); a.removeAttribute("data-gs-ed-href0"); });
    root.querySelectorAll("[data-gs-ed-txt0]").forEach((a) => { const t = [...a.childNodes].find((n) => n.nodeType === 3 && n.textContent.trim()); if (t) t.textContent = a.getAttribute("data-gs-ed-txt0"); a.removeAttribute("data-gs-ed-txt0"); });
    root.querySelectorAll("[data-gs-ed-popopen]").forEach((x) => x.removeAttribute("data-gs-ed-popopen"));   // a popup open only for editing
    root.querySelectorAll("iframe[data-gs-embed-live]").forEach((x) => x.remove());                        // Embed code's sealed frame: the builder's own
    [root, ...root.querySelectorAll("[data-gs-ed-draw]")].forEach((x) => x.removeAttribute && x.removeAttribute("data-gs-ed-draw"));   // a tool picked (shapes.js)
    root.querySelectorAll("[data-gs-ed-hover],[data-gs-ed-sec],[data-gs-ed-sel],[data-gs-ed-word],[data-gs-ed-flash]").forEach((x) => { ["data-gs-ed-hover", "data-gs-ed-sec", "data-gs-ed-sel", "data-gs-ed-word", "data-gs-ed-flash"].forEach((a) => x.removeAttribute(a)); });
    root.querySelectorAll("[contenteditable]").forEach((x) => x.removeAttribute("contenteditable"));
    root.querySelectorAll("[data-gs-ed-icon]").forEach((x) => x.removeAttribute("data-gs-ed-icon"));
    root.querySelectorAll("[data-gs-ed-style]").forEach((x) => {
      const o = x.getAttribute("data-gs-ed-style"); if (o) x.setAttribute("style", o); else x.removeAttribute("style"); x.removeAttribute("data-gs-ed-style");
    });
    // a price (or any text with variants) edited while "Yearly" was showing goes into data-yearly; the page keeps its default
    root.querySelectorAll("[data-gs-ed-var]").forEach((x) => {
      x.setAttribute("data-" + x.getAttribute("data-gs-ed-var"), x.textContent);
      x.textContent = x.getAttribute("data-gs-ed-txt") || "";
    });
    root.querySelectorAll("[data-gs-ed-cls0]").forEach((x) => { const c = x.getAttribute("data-gs-ed-cls0"); c ? x.setAttribute("class", c) : x.removeAttribute("class"); });
    root.querySelectorAll("[data-gs-ed-ars0]").forEach((x) => { const v = x.getAttribute("data-gs-ed-ars0"); v ? x.setAttribute("aria-selected", v) : x.removeAttribute("aria-selected"); });
    root.querySelectorAll("details[data-gs-ed-open0]").forEach((x) => { if (x.getAttribute("data-gs-ed-open0") === "0") x.removeAttribute("open"); else x.setAttribute("open", ""); });
    if (window.GSFaq && GSFaq.settle) root.querySelectorAll("[data-gs-faq]").forEach((f) => GSFaq.settle(f));   // FAQ blocks start the way their settings say
    // a text-animation preview (motion.js playText) caught by a save: its word / letter pieces go, the plain text stays
    // (and the live page's own pieces, if its effects script ever ran on the editing page: span.gs-u / .gs-w / .gs-sr)
    root.querySelectorAll("span.gs-sr").forEach((x) => x.remove());
    root.querySelectorAll("span.gs-u, span.gs-w, span.gs-tl").forEach((x) => { if (/^gs-(u|w|tl)$/.test(x.className.trim())) x.setAttribute("data-gs-ed-u", ""); });
    root.querySelectorAll("[style*='--gs-n']").forEach((x) => { x.style.removeProperty("--gs-n"); if (!x.getAttribute("style")) x.removeAttribute("style"); });
    { const us = root.querySelectorAll("[data-gs-ed-u]"); if (us.length) { const ps = new Set(); us.forEach((u) => { if (u.parentNode) { ps.add(u.parentNode); u.replaceWith(...u.childNodes); } }); ps.forEach((p) => p.isConnected !== false && p.normalize && p.normalize()); } }
    root.querySelectorAll("*").forEach((x) => { for (const a of [...x.attributes]) if (a.name.startsWith("data-gs-ed-")) x.removeAttribute(a.name); });
    // the page's own scripts' marks for "now" (shown on scroll, scrolled, menu open) never go into the file: a saved
    // "gs-in" kept an on-load fade from ever playing again (2026-10-29, Sasonix's hero)
    root.querySelectorAll(".gs-in").forEach((x) => { x.classList.remove("gs-in"); if (!x.getAttribute("class")) x.removeAttribute("class"); });
    root.querySelectorAll("[data-gs-open]").forEach((x) => x.removeAttribute("data-gs-open"));
    root.querySelectorAll("[data-gs-mq-copy], [data-gs-sl-dot]").forEach((x) => x.remove());   // + sliders (gsslider.js): the live dots                          // item tickers (gsticker.js): the loop's copies
    root.querySelectorAll(".gs-mq-on").forEach((x) => { x.classList.remove("gs-mq-on"); x.style.removeProperty("--gs-mq-dur"); if (!x.getAttribute("style")) x.removeAttribute("style"); });
    if (root.classList) { ["gs-fx", "gs-fx-ok", "gs-scrolled"].forEach((c) => root.classList.remove(c)); if (root.getAttribute && !root.getAttribute("class")) root.removeAttribute("class"); }
    // last: any editor mark still left never reaches the page — the lists above miss <html> itself (a hover on the whole page
    // saved data-gs-ed-hover on 7 pages, 2026-11-16) and any mark a newer tool adds; every save path cleans through here
    for (const x of [root, ...root.querySelectorAll("*")]) if (x.attributes) for (const a of [...x.attributes]) if (a.name.startsWith("data-gs-ed-")) x.removeAttribute(a.name);
  }
  async function saveCms(el, cf) {
    SaveState.pending();
    const value = cf.rich ? el.innerHTML : el.innerText;
    const r = await wsApi("cms/field", jpost({ collection: cf.coll, slug: cf.slug, field: cf.field, value }));
    const d = await r.json().catch(() => ({}));
    if (!r.ok) { el.innerHTML = el._before; SaveState.dirty = false; if (window.drawSave) drawSave(); return toast(d.error === "other_tab" ? "This site is open in another tab." : "Couldn't save to the CMS: " + (d.error || "please try again")); }
    SaveState.dirty = false; SaveState.at = Date.now(); SaveState.err = null; if (window.drawSave) drawSave(); toast("Saved to the CMS");
    // the same item shown elsewhere on this page gets the new words too
    doc.querySelectorAll('[data-gs-generated="' + cf.coll + ":" + cf.slug + '"] [data-gs-field="' + cf.field + '"]').forEach((x) => { if (x !== el) x.innerHTML = el.innerHTML; });
  }
  // ---------- CMS item design (2026-10-31: "this can be a CMS item, but I should be able to restructure it as I want") ----------
  // A CMS list writes one copy of its item design (<template data-gs-item>) per item. Any change made inside any copy —
  // style, move, add, delete, wrap, words that are not tied to a field — becomes the item design, and every other copy is
  // drawn again from it with its own item's values. So you edit one item and all follow, like Framer and Webflow. Words in
  // a layer tied to a field still belong to that one item (saved to the CMS, as before).
  // A part of the page swapped in fresh (Undo, a CMS item drawn again) starts hidden when the page's scroll-in animations
  // had to "show" it (Raylo's motion.js: [data-m] + .m-in; Effects: .gs-in) — the page's watcher only knew the old nodes
  // (2026-10-31: Ctrl Z left the page blank under the header). The fresh part takes over what was already shown.
  const RUN_CLS = /^(m-in|m-done|gs-in|is-(in|visible|inview|shown|revealed)|in-view|aos-animate|animated|revealed|visible)$/;
  function keepShown(old, fresh) {
    if (!old || !fresh) return;
    const by = {}; [old, ...old.querySelectorAll("*")].forEach((y) => (by[y.tagName] = by[y.tagName] || []).push(y));
    const seen = {};
    [fresh, ...fresh.querySelectorAll("*")].forEach((x) => {
      const i = seen[x.tagName] = (seen[x.tagName] || 0) + 1, y = (by[x.tagName] || [])[i - 1]; if (!y) return;
      y.classList.forEach((c) => { if (RUN_CLS.test(c) && !x.classList.contains(c)) x.classList.add(c); });
      for (const a of y.attributes) if (/^data-m($|-)/.test(a.name) && !x.hasAttribute(a.name)) x.setAttribute(a.name, a.value);
      ["opacity", "transform", "translate", "visibility", "filter", "clip-path"].forEach((p) => { if (y.style.getPropertyValue(p) && !x.style.getPropertyValue(p)) x.style.setProperty(p, y.style.getPropertyValue(p), y.style.getPropertyPriority(p)); });
    });
  }
  const cmsDirty = new Set(); let cmsObs = null, cmsMute = false;
  // on for the accounts in GSWEB_CMS_EDIT only (the owner's own first, 2026-10-31); everyone else keeps CMS items as one locked block
  const cmsOn = () => !!(window.GS && GS.me && GS.me.cms_edit);
  E.cmsOn = cmsOn;
  const copyOf = (x) => { const n = x && (x.nodeType === 1 ? x : x.parentElement); return n && n.closest ? n.closest("[data-gs-generated]") : null; };
  const listOf = (c) => c && c.parentElement && c.parentElement.closest("[data-gs-collection]");
  function cmsNote(recs) {
    for (const r of recs) {
      if (r.type === "attributes" && /^(data-gs-ed-|contenteditable|spellcheck|data-gs-sample$|style$|aria-|tabindex$)/.test(r.attributeName)) continue;   // the editor's own marks, and the page's scripts moving things (inline styles)
      if (r.type === "attributes" && r.attributeName === "class") {        // only a design class (gse-…) is an edit; "in view" and the like are the page's scripts
        const a = new Set((r.oldValue || "").split(/\s+/).filter(Boolean)), b = new Set((r.target.getAttribute("class") || "").split(/\s+/).filter(Boolean));
        if (![...a, ...b].some((c) => (a.has(c) !== b.has(c)) && c.startsWith("gse-"))) continue;
      }
      const c = copyOf(r.target); if (c && listOf(c)) cmsDirty.add(c);
    }
  }
  let cmsReady = false;
  const cmsLoad = () => { const site = GS.site; return wsApi("cms").then((r) => r.json()).then((d) => { if (site !== GS.site) return E.cms; E.cms = (d && d.collections) || {}; cmsReady = true; E._cmsSite = site; return E.cms; }).catch(() => E.cms); };
  function cmsWatch(fresh) {
    if (cmsObs) { if (!fresh) cmsNote(cmsObs.takeRecords()); cmsObs.disconnect(); }
    // a page opened: this site's collections as read for the last page count at once, read again in the background (builder
    // speed 2026-12-02); the panel and Layers are drawn again only when they changed
    const had = fresh && E._cmsSite === GS.site;
    if (fresh) { cmsDirty.clear(); cmsReady = false; }       // (a save writes CMS items only from the fresh read, as before)
    cmsObs = null;
    if (!doc || !cmsOn()) return;
    // once the fields are known, the panel and Layers read them (a list picked straight away showed no collections)
    if (fresh) { const sig = had ? JSON.stringify(E.cms) : null;
      cmsLoad().then(() => { if (sig !== null && JSON.stringify(E.cms) === sig) return; if (window.Inspector && Inspector.el && Inspector.el.isConnected && Inspector.el.ownerDocument === doc) Inspector.show(Inspector.el); if (!$("layers").hidden) E.showLayers(); }); }
    if (!doc.querySelector("[data-gs-collection]")) return;
    cmsObs = new doc.defaultView.MutationObserver((recs) => { if (!cmsMute) cmsNote(recs); });
    cmsObs.observe(doc.documentElement, { subtree: true, childList: true, characterData: true, attributes: true, attributeOldValue: true });
  }
  E.cmsWatch = cmsWatch; E.cmsLoad = cmsLoad;
  E.cms = {};
  // ---------- connected collections + list filters (2026-11-14): the browser's copy of gscms.resolve / parse_filter / matches ----------
  const refOf = (f) => f && /^[a-z0-9_]{1,40}$/.test(String(f.ref || "")) ? f.ref : null;
  const refVals = (v) => Array.isArray(v) ? v.map(String).filter(Boolean) : typeof v === "string" ? v.split(",").map((x) => x.trim()).filter(Boolean) : [];
  const fieldMap = (coll) => { const m = {}; ((E.cms[coll] || {}).fields || []).forEach((f) => (m[f.name] = f)); return m; };
  const titleOfIt = (c, it) => { const fs = (c || {}).fields || [], tf = fs.find((f) => /^(title|name|heading)$/.test(f.name)) || fs.find((f) => (f.type || "text") === "text" && !refOf(f)); return String((tf && it[tf.name]) || it.slug || ""); };
  const splitPath = (fm, name) => { name = String(name || ""); for (const sep of [".", "__"]) { const i = name.indexOf(sep); if (i > 0 && refOf(fm[name.slice(0, i)])) return [name.slice(0, i), name.slice(i + sep.length)]; } return [name, null]; };
  const liveBy = (coll) => { const m = {}; ((E.cms[coll] || {}).items || []).forEach((i) => { if (!i._draft) m[i.slug] = i; }); return m; };
  // → [type, value, field]: a reference shows its picked items (type "ref"), a path the picked items' own field
  function cmsResolve(coll, it, name) {
    const fm = fieldMap(coll), [head, sub] = splitPath(fm, name), f = fm[head];
    if (!refOf(f)) return [(f && f.type) || (name === "slug" ? "slug" : null), it[name], f];
    const by = liveBy(f.ref), picked = refVals(it[head]).map((s_) => by[s_]).filter(Boolean);
    if (sub == null) return ["ref", picked, f];
    const sf = fieldMap(f.ref)[sub] || (sub === "slug" ? { name: "slug", type: "slug" } : null);
    if (!sf) return ["text", "", null];
    if (refOf(sf)) return ["text", picked.map((x) => titleOfIt(E.cms[f.ref], x)).join(", "), sf];
    const vals = picked.map((x) => x[sub] ?? "");
    return [sf.type || "text", f.multiple ? vals : (vals[0] ?? ""), sf];
  }
  // count of linked items (2026-12-04): data-gs-count="tools.categories" = how many live tools pick this item in their
  // reference field "categories" (the browser's copy of gscms.count_of; "count__tools__categories" is the MCP's form)
  const countSpec = (v) => { v = String(v || "").trim(); if (v.startsWith("count__") && v.split("__").length >= 3) { const i = v.lastIndexOf("__"); v = v.slice(7, i) + "." + v.slice(i + 2); }
    const m = /^([a-z0-9_-]{1,40})\.([a-z0-9_]{1,40})$/.exec(v); return m ? [m[1], m[2]] : null; };
  function cmsCount(coll, it, spec) {
    const s_ = countSpec(spec); if (!s_ || !E.cms[s_[0]] || !it || !it.slug) return 0;
    if (refOf(fieldMap(s_[0])[s_[1]]) !== coll) return 0;
    return Object.values(liveBy(s_[0])).filter((x) => refVals(x[s_[1]]).includes(String(it.slug))).length;
  }
  const cmsVal = (coll, it, k) => { const [t, v] = cmsResolve(coll, it, k); return Array.isArray(v) && t !== "ref" ? (v[0] ?? "") : v; };
  const F_OPS = ["is", "not", "contains", "gt", "lt", "any", "has", "set", "empty"];
  const dec = (x) => { try { return decodeURIComponent(x.trim()); } catch (e) { return x.trim(); } };
  function parseFilter(s) {
    s = String(s || "").trim(); let mode = "all";
    const m0 = /^(any|all)\s*;/.exec(s); if (m0) { mode = m0[1]; s = s.slice(m0[0].length); }
    const out = [];
    for (let part of s.split(";")) {
      part = part.trim(); if (!part) continue;
      const m = /^([a-z0-9_.]{1,90})(?::([a-z]+))?(?:=([\s\S]*))?$/.exec(part); if (!m) continue;
      const f = m[1], op = m[2] || "is", v = m[3];
      if (!F_OPS.includes(op)) continue;
      if (op === "set" || op === "empty") { out.push([f, op, []]); continue; }
      if (v == null) continue;
      out.push([f, op, op === "any" || op === "has" ? v.split(",").filter((x) => x.trim()).map(dec) : [v.includes("%") ? dec(v) : v.trim()]]);
    }
    return { mode, conds: out };
  }
  const enc = (x) => encodeURIComponent(String(x)).replace(/%20/g, " ").replace(/%40/g, "@").replace(/%3A/g, ":").replace(/%2F/g, "/");
  function filterText(conds, mode) {
    const out = conds.filter((c) => c[0]).map(([f, op, vals]) => op === "set" || op === "empty" ? `${f}:${op}` : op === "is" ? `${f}=${enc(vals[0] ?? "")}` : `${f}:${op}=${vals.map(enc).join(",")}`);
    return (mode === "any" && out.length > 1 ? "any; " : "") + out.join("; ");
  }
  const numOf = (v) => { const n = parseFloat(v); return v === "" || v == null || isNaN(n) ? null : n; };
  // a date field's value as "YYYY-MM-DD" (+ "THH:MM"), or "" when it holds no date — the same rule as gscms.date_key, so the
  // canvas, Preview and the published site sort "newest first" alike (QA 2026-11-22 B1: "March 3, 2026" sorted as text)
  const MON = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12 };
  function dateKey(v) {
    const s = String(v ?? "").trim(); if (!s) return "";
    const p2 = (n) => String(n).padStart(2, "0");
    const ymd = (y, mo, d, hh, mm) => { y = +y; mo = +mo; d = +d; const t = new Date(Date.UTC(y, mo - 1, d));
      if (t.getUTCFullYear() !== y || t.getUTCMonth() !== mo - 1 || t.getUTCDate() !== d) return "";
      return String(y).padStart(4, "0") + "-" + p2(mo) + "-" + p2(d) + (hh != null ? "T" + p2(hh) + ":" + p2(mm) : ""); };
    let m = s.match(/(\d{4})-(\d{1,2})-(\d{1,2})(?:[T ](\d{1,2}):(\d{2}))?/); if (m) return ymd(m[1], m[2], m[3], m[4], m[5]);
    m = s.match(/\b(\d{1,2})\/(\d{1,2})\/(\d{4})\b/); if (m) return ymd(m[3], m[1], m[2]);
    const tm = s.match(/\b(\d{1,2}):(\d{2})\b/), hh = tm ? tm[1] : null, mm = tm ? tm[2] : null;
    for (const x of s.matchAll(/\b([A-Za-z]{3,})\.?\s+(\d{1,2})(?:st|nd|rd|th)?,?\s+(\d{4})\b/g)) { const k = MON[x[1].slice(0, 3).toLowerCase()]; if (k) return ymd(x[3], k, x[2], hh, mm); }
    for (const x of s.matchAll(/\b(\d{1,2})(?:st|nd|rd|th)?\s+([A-Za-z]{3,})\.?,?\s+(\d{4})\b/g)) { const k = MON[x[2].slice(0, 3).toLowerCase()]; if (k) return ymd(x[3], k, x[1], hh, mm); }
    return "";
  }
  E.cmsDateKey = dateKey;
  function cmsMatches(coll, it, conds, mode, cur) {
    if (!conds.length) return true;
    const fm = fieldMap(coll), today = new Date().toISOString().slice(0, 10);
    const want = (f, fd, vals) => { const out = [];
      for (const w of vals) { if (w !== "@current") { out.push(w); continue; } if (!cur) return null;
        if (refOf(fd) === cur.coll) out.push(cur.it.slug); else if (cur.coll === coll) out.push(...(refOf(fd) ? refVals(cur.it[f]) : [String(cur.it[f] ?? "")])); }
      return out; };
    const one = ([f, op, vals]) => {
      const fd = fm[f] || {}, v = it[f], isRef = !!refOf(fd), have = isRef ? refVals(v) : null;
      const filled = isRef ? have.length > 0 : !(v == null || v === "" || v === false || (Array.isArray(v) && !v.length)) && String(v).trim() !== "";
      if (op === "set") return filled; if (op === "empty") return !filled;
      const w = want(f, fd, vals); if (w == null) return false;
      if (isRef) { const hit = w.some((x) => have.includes(x)); return op === "not" ? !hit : hit; }
      const t = fd.type || "text";
      if (t === "boolean") { const on = v === true || /^(true|1|yes|on)$/i.test(String(v)); const hit = w.some((x) => /^(true|1|yes|on)$/i.test(String(x)) === on); return op === "not" ? !hit : hit; }
      const sv = String(v ?? "").trim().toLowerCase();
      if (op === "gt" || op === "lt") {
        if (!w.length || !filled) return false; const x = String(w[0]).trim();
        let a, b; if (t === "date" || /^\d{4}-\d\d-\d\d/.test(x) || x === "@today") { a = (dateKey(v) || sv).slice(0, 10); b = x === "@today" ? today : (dateKey(x) || x).slice(0, 10); }
        else { a = numOf(v); b = numOf(x); if (a == null || b == null) return false; }
        return op === "gt" ? a > b : a < b;
      }
      if (op === "contains") return w.some((x) => String(x).trim() && sv.includes(String(x).trim().toLowerCase()));
      const hit = t === "number" && numOf(v) != null && w.every((x) => numOf(x) != null) ? w.some((x) => numOf(x) === numOf(v)) : w.map((x) => String(x).trim().toLowerCase()).includes(sv);
      return op === "not" ? !hit : hit;
    };
    const r = conds.map(one); return mode === "any" ? r.some(Boolean) : r.every(Boolean);
  }
  E.cmsRef = { refOf, refVals, fieldMap, titleOfIt, splitPath, resolve: cmsResolve, parseFilter, filterText, matches: cmsMatches, countSpec, count: cmsCount };
  const fType = (coll, name, el) => {
    const [rt] = cmsResolve(coll, {}, name); if (rt === "ref") return "ref";
    if (rt) return rt;
    const f = ((E.cms[coll] || {}).fields || []).find((x) => x.name === name);
    if (f) return f.type || "text";
    return el.tagName === "IMG" ? "image" : el.tagName === "A" || el.hasAttribute("data-gs-video") ? "link" : el.tagName === "TIME" ? "date" : /url\(/.test(el.style.backgroundImage || "") ? "image" : "text";
  };
  const fieldsIn = (root) => [...(root.matches("[data-gs-field]") ? [root] : []), ...root.querySelectorAll("[data-gs-field]")];
  // an item's own page link (data-gs-link=""); Previous / Next (="prev" / "next") are the item page's own and filled by the server
  const linksIn = (root) => [...(root.matches("[data-gs-link]") ? [root] : []), ...root.querySelectorAll("[data-gs-link]")].filter((a) => !/^(prev|next)$/.test(a.getAttribute("data-gs-link")));
  const tiesIn = (root, a) => [...(root.hasAttribute(a) ? [root] : []), ...root.querySelectorAll("[" + a + "]")];
  // one item's values out of a copy: what is left is the design
  function unfill(d, coll) {
    for (const el of fieldsIn(d)) {
      const t = fType(coll, el.getAttribute("data-gs-field"), el);
      if (t === "image") { if (el.tagName === "IMG") ["src", "srcset", "sizes", "alt"].forEach((a) => el.removeAttribute(a)); else { el.style.removeProperty("background-image"); el.removeAttribute("role"); el.removeAttribute("aria-label"); if (!el.getAttribute("style")) el.removeAttribute("style"); } }
      else if (t === "link" && el.hasAttribute("data-gs-video")) el.removeAttribute("href");    // a Video block keeps its player
      else if (t === "link") { if (el.textContent.trim() === (el.getAttribute("href") || "")) el.textContent = ""; el.removeAttribute("href"); }
      else if (t === "ref" && el.tagName === "A") { el.removeAttribute("href"); if (!el.children.length) el.textContent = ""; }
      else if (t === "boolean") el.removeAttribute("hidden");
      else { el.textContent = ""; if (t === "date") el.removeAttribute("datetime"); }
    }
    for (const [a, p] of [["data-gs-color", "color"], ["data-gs-bgcolor", "background-color"]]) tiesIn(d, a).forEach((x) => { x.style.removeProperty(p); if (!x.getAttribute("style")) x.removeAttribute("style"); });
    linksIn(d).forEach((a) => a.removeAttribute("href"));
    tiesIn(d, "data-gs-bg").forEach((x) => { x.style.removeProperty("background-image"); if (!x.getAttribute("style")) x.removeAttribute("style"); });
    tiesIn(d, "data-gs-if").forEach((x) => x.removeAttribute("hidden"));
    tiesIn(d, "data-gs-count").forEach((x) => { x.textContent = ""; });
    d.removeAttribute("data-gs-generated"); d.removeAttribute("data-gs-sample");
    [d, ...d.querySelectorAll("*")].forEach((x) => [...x.attributes].forEach((a) => { if (a.name.startsWith("data-gs-v-")) x.removeAttribute(a.name); }));   // Filters values: the server's (gsfilter.js)
    return d;
  }
  // a copy's own item values put into a fresh copy of the design
  function refill(fresh, old, coll) {
    const by = {}; fieldsIn(old).forEach((o) => (by[o.getAttribute("data-gs-field")] = by[o.getAttribute("data-gs-field")] || []).push(o));
    const seen = {};
    for (const el of fieldsIn(fresh)) {
      const n = el.getAttribute("data-gs-field"), i = seen[n] = (seen[n] || 0) + 1, o = (by[n] || [])[i - 1] || (by[n] || [])[0]; if (!o) continue;
      const t = fType(coll, n, el);
      if (t === "image") { if (el.tagName === "IMG") ["src", "srcset", "sizes", "alt"].forEach((a) => o.hasAttribute(a) && el.setAttribute(a, o.getAttribute(a)));
        else { if (o.style.backgroundImage) el.style.backgroundImage = o.style.backgroundImage; ["role", "aria-label"].forEach((a) => o.hasAttribute(a) && el.setAttribute(a, o.getAttribute(a))); } }
      else if (t === "link" && el.hasAttribute("data-gs-video")) { if (o.hasAttribute("data-url")) el.setAttribute("data-url", o.getAttribute("data-url")); else el.removeAttribute("data-url"); el.innerHTML = o.innerHTML; }
      else if (t === "link" || (t === "ref" && el.tagName === "A")) { if (o.hasAttribute("href")) el.setAttribute("href", o.getAttribute("href")); if (!el.textContent.trim() && !el.children.length) el.innerHTML = o.innerHTML; }
      else if (t === "boolean") { if (o.hasAttribute("hidden")) el.setAttribute("hidden", ""); }
      else { el.innerHTML = o.innerHTML; if (o.hasAttribute("datetime")) el.setAttribute("datetime", o.getAttribute("datetime")); }
    }
    const ol = linksIn(old), fl = linksIn(fresh);
    fl.forEach((a, i) => { const o = ol[i] || ol[0]; if (o && o.hasAttribute("href")) a.setAttribute("href", o.getAttribute("href")); });
    const ob = tiesIn(old, "data-gs-bg"); tiesIn(fresh, "data-gs-bg").forEach((x, i) => { const o = ob[i]; if (o && o.style.backgroundImage) x.style.backgroundImage = o.style.backgroundImage; });
    const oi = tiesIn(old, "data-gs-if"); tiesIn(fresh, "data-gs-if").forEach((x, i) => { const o = oi[i]; if (o && o.hasAttribute("hidden")) x.setAttribute("hidden", ""); });
    const on_ = tiesIn(old, "data-gs-count"); tiesIn(fresh, "data-gs-count").forEach((x, i) => { const o = on_[i]; if (o) x.textContent = o.textContent; });
    for (const [a, p] of [["data-gs-color", "color"], ["data-gs-bgcolor", "background-color"]]) { const oc = tiesIn(old, a); tiesIn(fresh, a).forEach((x, i) => { const o = oc[i], v = o && o.style.getPropertyValue(p); if (v) x.style.setProperty(p, v); }); }
  }
  function cmsSpread(copy) {
    const box = listOf(copy), key = copy.getAttribute("data-gs-generated"), coll = key.split(":")[0];
    const tpl = box && [...box.querySelectorAll("template[data-gs-item]")].find((t) => t.closest("[data-gs-collection]") === box);
    if (!tpl) return false;
    const pieces = (k) => [...box.querySelectorAll('[data-gs-generated="' + CSS.escape(k) + '"]')].filter((x) => listOf(x) === box);
    const mine = pieces(key), idx = mine.indexOf(copy), parts = [...tpl.content.children];
    if (idx < 0 || parts.length !== mine.length) return false;              // a design this can't map one to one: left alone
    const w = doc.createElement("div"); w.appendChild(copy.cloneNode(true)); cleanTree(w);
    const design = unfill(w.firstElementChild, coll);
    [design, ...design.querySelectorAll("[data-gs-main]")].forEach((x) => x.removeAttribute("data-gs-main"));   // a list item is never a main copy…
    const des_ = design.cloneNode(true);
    // …the item design keeps each main copy it holds (itself or a card inside it), by its place among the component copies
    const compsIn = (n) => [n, ...n.querySelectorAll("[data-gs-part]")].filter((x) => x.hasAttribute("data-gs-part"));
    const was_ = compsIn(parts[idx]), now_ = compsIn(des_);
    was_.forEach((x, i) => { if (!x.hasAttribute("data-gs-main")) return;
      // (by place first: every copy of a component carries its main's layer key, so the key can't tell two copies apart)
      const nm = x.getAttribute("data-gs-part");
      const y = (now_[i] && now_[i].getAttribute("data-gs-part") === nm) ? now_[i] : now_.find((z) => z.getAttribute("data-gs-part") === nm);
      if (y) y.setAttribute("data-gs-main", ""); });
    parts[idx].replaceWith(des_);
    const keys = [...new Set([...box.querySelectorAll("[data-gs-generated]")].filter((x) => listOf(x) === box).map((x) => x.getAttribute("data-gs-generated")))];
    for (const k of keys) {
      if (k === key) continue;
      const old = pieces(k)[idx]; if (!old) continue;
      const fresh = design.cloneNode(true); fresh.setAttribute("data-gs-generated", k);
      if (old.hasAttribute("data-gs-sample")) fresh.setAttribute("data-gs-sample", "");
      refill(fresh, old, k.split(":")[0]); keepShown(old, fresh); old.replaceWith(fresh);
    }
    return true;
  }
  function cmsSync() {
    if (!cmsObs) return;
    cmsNote(cmsObs.takeRecords());
    if (!cmsDirty.size || !cmsReady) return;          // not yet loaded: it goes with the next save
    const list = [...cmsDirty].filter((c) => c.isConnected); cmsDirty.clear();
    cmsMute = true;
    try { const done = new Set(); for (const c of list) { const b = listOf(c); if (c.isConnected && !done.has(b)) { if (cmsSpread(c)) done.add(b); } } }
    catch (e) { console.warn("cms design", e); }
    finally { cmsObs.takeRecords(); cmsMute = false; }
  }
  E.cmsSync = cmsSync;
  // ---------- connect a layer to a field (2026-10-31: "connect each layer with available CMS fields") ----------
  // Inside a CMS item (or on an item's own page) any layer can show a field: a text its words, a photo its image, a link
  // the item's page or a link field, a box a background photo; and any layer can show only when a field is on / filled.
  const IMG_SITE = (v) => !v ? "" : /^(?:[a-z][\w+.-]*:|\/|#|data:)/i.test(v) ? v : relPath(v);
  // only a YYYY-MM-DD value gets the builder's format; "March 3, 2026" shows exactly as written, as before (review 2026-11-22)
  const fmtDate = (v) => { if (!/^\d{4}-\d\d-\d\d/.test(String(v || ""))) return String(v || ""); const d = new Date(String(v).slice(0, 10) + "T12:00:00"); return isNaN(d) ? String(v || "") : d.toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" }); };
  function cmsCtx(el) {
    if (!el || el === doc.body) return null;
    const copy = copyOf(el), of = doc.documentElement.getAttribute("data-gs-item-of");
    const key = copy ? copy.getAttribute("data-gs-generated") : (of && !el.closest("[data-gs-collection]") ? of : "");
    if (!key) return null;
    const [coll, slug] = key.split(":"), c = E.cms[coll];
    if (!c) return null;
    const isImg = el.tagName === "IMG", isLink = el.tagName === "A" || el.matches("[data-gs-link]");
    const kind = el.hasAttribute("data-gs-video") ? "video" : isImg ? "image" : isLink ? "link" : textEl(el) === el ? "text" : "box";
    return { coll, slug, copy, label: c.label || coll, fields: c.fields || [], path: !!c.path, kind, page: !copy,
      field: el.getAttribute("data-gs-field") || "", link: el.getAttribute("data-gs-link") === "", near: /^(prev|next)$/.test(el.getAttribute("data-gs-link") || "") ? el.getAttribute("data-gs-link") : "",
      nearText: el.getAttribute("data-gs-near") || "", bg: el.getAttribute("data-gs-bg") || "", show: el.getAttribute("data-gs-if") || "",
      color: el.getAttribute("data-gs-color") || "", bgcolor: el.getAttribute("data-gs-bgcolor") || "", count: el.getAttribute("data-gs-count") || "" };
  }
  E.cmsCtx = (el) => doc && cmsOn() ? cmsCtx(el) : null;
  // a link field tied to a Video block: the item's video plays and its cover shows (gscms.fill_video, 2026-12-07)
  function cmsVideo(el, v) {
    const G = window.GSVideo; el.removeAttribute("href"); if (!G) return;
    const c = G.read(el); c.url = String(v || "").trim();
    if (el.hasAttribute("data-gs-autoposter")) { c.poster = ""; el.removeAttribute("data-poster"); el.removeAttribute("data-gs-autoposter"); }   // Vimeo's cover of the design's own video
    const p = G.parse(c.url); if (p) el.setAttribute("data-url", c.url); else el.removeAttribute("data-url");
    el.innerHTML = G.inner(c);
    const vid = el.querySelector("video"), img = el.querySelector("img.gs-video-cover");       // site files from this page (media-ui.js set)
    if (vid && p && p.kind === "file" && !p.web) vid.setAttribute("src", IMG_SITE(p.src));
    if (vid && c.poster) vid.setAttribute("poster", IMG_SITE(c.poster));
    if (img && c.poster) img.setAttribute("src", IMG_SITE(c.poster));
  }
  // one item's values written into the ties inside root (the browser's version of gscms.fill, so it shows at once)
  function fillTies(root, coll, it) {
    const c = E.cms[coll] || {}, types = {}; (c.fields || []).forEach((f) => (types[f.name] = f.type || "text"));
    tiesIn(root, "data-gs-count").forEach((x) => { x.textContent = String(cmsCount(coll, it, x.getAttribute("data-gs-count"))); });
    for (const el of fieldsIn(root)) {
      const n = el.getAttribute("data-gs-field"); let [t, v] = cmsResolve(coll, it, n); t = t || types[n] || fType(coll, n, el);
      if (t === "ref") {                         // picked items: their names, or a link to the first one's page
        const f = fieldMap(coll)[splitPath(fieldMap(coll), n)[0]], tc = E.cms[f.ref] || {}, names = v.map((x) => titleOfIt(tc, x)).join(", ");
        if (el.tagName === "A") { el.setAttribute("href", tc.path && v[0] ? relPath(tc.path.replace("{slug}", v[0].slug)) : "#"); if (!el.children.length) el.textContent = names; }
        else el.textContent = names;
        continue;
      }
      if (Array.isArray(v)) v = ["image", "link", "date", "color"].includes(t) ? (v[0] ?? "") : t === "boolean" ? v.some(Boolean) : v.filter((x) => String(x)).join(", ");
      if (t === "image") { if (el.tagName === "IMG") { el.setAttribute("src", IMG_SITE(v)); el.setAttribute("alt", it[n + "_alt"] || it.title || it.name || ""); el.removeAttribute("srcset"); } else el.style.backgroundImage = v ? `url('${IMG_SITE(v)}')` : ""; }
      else if (t === "richtext") el.innerHTML = String(v || "");
      else if (t === "link" && el.hasAttribute("data-gs-video")) cmsVideo(el, v);
      else if (t === "link") { el.setAttribute("href", v || "#"); if (!el.textContent.trim() && !el.children.length) el.textContent = v || ""; }
      else if (t === "date") { el.textContent = fmtDate(v); if (el.tagName === "TIME") el.setAttribute("datetime", (dateKey(v) || String(v || "")).slice(0, 10)); }
      else if (t === "boolean") { if (v) el.removeAttribute("hidden"); else el.setAttribute("hidden", ""); }
      else el.textContent = v == null ? "" : String(v);
    }
    if (c.path && it.slug) linksIn(root).forEach((a) => a.setAttribute("href", relPath(c.path.replace("{slug}", it.slug))));
    else if (!c.path) linksIn(root).forEach((a) => a.setAttribute("href", "#"));        // item pages turned off (gscms.fill)
    tiesIn(root, "data-gs-bg").forEach((x) => { const v = cmsVal(coll, it, x.getAttribute("data-gs-bg")); x.style.backgroundImage = v ? `url('${IMG_SITE(v)}')` : ""; });
    for (const [a, p] of [["data-gs-color", "color"], ["data-gs-bgcolor", "background-color"]]) tiesIn(root, a).forEach((x) => { const v = String(cmsVal(coll, it, x.getAttribute(a)) || "").trim(); if (v && /^(#[0-9a-f]{3,8}|(rgb|rgba|hsl|hsla|oklch)\([^;{}]{1,60}\)|[a-z]{3,20})$/i.test(v)) x.style.setProperty(p, v); else x.style.removeProperty(p); });
    tiesIn(root, "data-gs-if").forEach((x) => { const k = x.getAttribute("data-gs-if"), neg = k.startsWith("!"), v = cmsVal(coll, it, k.replace(/^!/, ""));
      const on = !!v && v !== "false" && v !== "0" && !(Array.isArray(v) && !v.length); (on !== neg) ? x.removeAttribute("hidden") : x.setAttribute("hidden", ""); });
  }
  E.fillTies = fillTies;
  function fillList(box) {
    for (const c of box.querySelectorAll("[data-gs-generated]")) {
      if (listOf(c) !== box) continue;
      const [coll, slug] = c.getAttribute("data-gs-generated").split(":"), it = ((E.cms[coll] || {}).items || []).find((x) => x.slug === slug);
      if (it) fillTies(c, coll, it);
    }
  }
  E.fillList = fillList;
  // what: field | link | bg | show; value "" = not connected (the layer keeps what it shows now, as fixed content)
  E.cmsConnect = async (el, what, value) => {
    const ctx = cmsCtx(el); if (!ctx) return;
    E.markStep(); await cmsLoad();
    if (what === "field") { el.removeAttribute("data-gs-near"); el.removeAttribute("data-gs-count");
      if (/^__count:/.test(value) && countSpec(value.slice(8))) { el.removeAttribute("data-gs-field"); el.setAttribute("data-gs-count", countSpec(value.slice(8)).join(".")); }    // count of linked items
      else if (/^__near:(prev|next)$/.test(value)) { el.removeAttribute("data-gs-field"); el.setAttribute("data-gs-near", value.slice(7)); }     // the next / previous item's title
      else value ? el.setAttribute("data-gs-field", value) : el.removeAttribute("data-gs-field"); }
    if (what === "link") {
      el.removeAttribute("data-gs-link"); if (el.getAttribute("data-gs-field") && ctx.fields.some((f) => f.name === el.getAttribute("data-gs-field") && f.type === "link")) el.removeAttribute("data-gs-field");
      if (value === "__page") el.setAttribute("data-gs-link", ""); else if (value === "__next" || value === "__prev") el.setAttribute("data-gs-link", value.slice(2)); else if (value) el.setAttribute("data-gs-field", value);
    }
    if (what === "bg") value ? el.setAttribute("data-gs-bg", value) : (el.removeAttribute("data-gs-bg"), el.style.removeProperty("background-image"));
    if (what === "show") { value ? el.setAttribute("data-gs-if", value) : el.removeAttribute("data-gs-if"); if (!value) el.removeAttribute("hidden"); }
    if (what === "color" || what === "bgcolor") { const a = "data-gs-" + what; value ? el.setAttribute(a, value) : (el.removeAttribute(a), el.style.removeProperty(what === "color" ? "color" : "background-color")); }
    if (ctx.copy) {                                // the tie is part of the item design: every item shows its own value
      cmsSync(); cmsMute = true;
      try { fillList(listOf(copyOf(el)) || doc); } finally { if (cmsObs) cmsObs.takeRecords(); cmsMute = false; }
    } else {
      const it = ((E.cms[ctx.coll] || {}).items || []).find((x) => x.slug === ctx.slug); if (it) fillTies(el, ctx.coll, it);
    }
    save(); if (window.Inspector) Inspector.show(el);
    toast(value ? "Connected to the CMS." : "Not connected any more: it keeps what it shows now.");
  };
  // ---------- a CMS list anywhere, and its settings (steps 3–4) ----------
  // A list box draws its items from the CMS on screen exactly like gscms.build does on the server (same order, filter,
  // count, skip, "not this item", empty note), so what you set is what the published page shows.
  const tplOf = (box) => [...box.querySelectorAll("template[data-gs-item]")].find((t) => t.closest("[data-gs-collection]") === box);
  function listItems(box) {
    const coll = box.getAttribute("data-gs-collection"), c = E.cms[coll] || {};
    let its = (c.items || []).filter((i) => !i._draft);
    const of = doc.documentElement.getAttribute("data-gs-item-of");
    if (box.hasAttribute("data-gs-not-current") && of && of.startsWith(coll + ":")) its = its.filter((i) => i.slug !== of.split(":")[1]);
    const only = box.getAttribute("data-gs-only");
    if (only) { const by = Object.fromEntries(its.map((i) => [i.slug, i])); return only.split(",").map((x) => by[x]).filter(Boolean); }
    const flt = box.getAttribute("data-gs-filter");
    if (flt) {                                   // conditions, all or any; "@current" = this item page's item (2026-11-14)
      const { mode, conds } = parseFilter(flt), [cc, cs] = (of || "").split(":"), cit = cc && ((E.cms[cc] || {}).items || []).find((x) => x.slug === cs && !x._draft);
      its = its.filter((i) => cmsMatches(coll, i, conds, mode, cit ? { coll: cc, it: cit } : null));
    }
    const sort = box.getAttribute("data-gs-sort") || c.sort;
    if (sort) { const k = sort.replace(/^-/, ""), dn = sort.startsWith("-"), ft = (fieldMap(coll)[k] || {}).type, num = ft === "number";   // 7 before 10, like the server
      const key = (x) => ft === "date" ? dateKey(x[k]) : num && numOf(x[k]) != null ? numOf(x[k]) : String(x[k] ?? "");
      // nothing to sort by (no date yet, an empty field): after the others in both orders, in CMS order (B1, as gscms.ordered)
      const has = (x) => ft !== "date" || dateKey(x[k]) !== "";     // (only dates: text / number sorts keep their old order)
      its = [...its.filter(has).sort((a, b) => { const A = key(a), B = key(b); return (A < B ? -1 : A > B ? 1 : 0) * (dn ? -1 : 1); }), ...its.filter((x) => !has(x))]; }
    const skip = parseInt(box.getAttribute("data-gs-skip") || "0", 10); if (skip > 0) its = its.slice(skip);
    const lim = parseInt(box.getAttribute("data-gs-limit") || "", 10); if (lim > 0) its = its.slice(0, lim);
    return its;
  }
  function renderList(box) {
    const tpl = tplOf(box); if (!tpl) return;
    const coll = box.getAttribute("data-gs-collection");
    cmsMute = true;
    try {
      const ref = [...box.querySelectorAll("[data-gs-generated]")].find((x) => x.closest("[data-gs-collection]") === box);   // shown already: the new ones are too
      [...box.querySelectorAll("[data-gs-generated], [data-gs-empty-note]")].filter((x) => x.closest("[data-gs-collection]") === box).forEach((x) => x.remove());
      let after = tpl; const its = listItems(box);
      for (const it of its) for (const part of tpl.content.children) {
        const c = doc.importNode(part, true); c.setAttribute("data-gs-generated", coll + ":" + it.slug); if (it._sample) c.setAttribute("data-gs-sample", "");
        [c, ...c.querySelectorAll("[data-gs-main]")].forEach((x) => x.removeAttribute("data-gs-main"));     // never a main copy (gscms.build)
        fillTies(c, coll, it); keepShown(ref, c); after.after(c); after = c;
      }
      const empty = box.getAttribute("data-gs-empty");
      if (!its.length && empty) { const p_ = doc.createElement("p"); p_.setAttribute("data-gs-empty-note", ""); p_.textContent = empty; after.after(p_); }
    } finally { if (cmsObs) cmsObs.takeRecords(); cmsMute = false; }
  }
  E.renderList = renderList;
  E.cmsList = (el) => cmsOn() && el && el.hasAttribute && el.hasAttribute("data-gs-collection") ? { coll: el.getAttribute("data-gs-collection"), all: E.cms } : null;
  E.cmsListSet = async (box, attr, value) => {
    E.markStep(); await cmsLoad();
    const a = "data-gs-" + attr;
    if (value === "" || value == null) box.removeAttribute(a); else box.setAttribute(a, value);
    if (attr === "collection") {                      // the design stays; ties to fields the new collection lacks are listed
      const names = new Set(((E.cms[value] || {}).fields || []).map((f) => f.name)), tpl = tplOf(box);
      const lost = tpl ? [...tpl.content.querySelectorAll("[data-gs-field],[data-gs-bg],[data-gs-if]")].map((x) => (x.getAttribute("data-gs-field") || x.getAttribute("data-gs-bg") || x.getAttribute("data-gs-if") || "").replace(/^!/, "")).filter((n) => n && !names.has(n)) : [];
      if (tpl) tpl.content.querySelectorAll("[data-gs-count]").forEach((x) => { const s_ = countSpec(x.getAttribute("data-gs-count")); if (!s_ || refOf(fieldMap(s_[0])[s_[1]]) !== value) lost.push("count of " + (s_ ? s_[0] : "?")); });
      box.removeAttribute("data-gs-filter"); box.removeAttribute("data-gs-sort"); box.removeAttribute("data-gs-only");
      if (lost.length) toast("Connect these again for the new collection: " + [...new Set(lost)].join(", "));
    }
    if (attr === "filter" || attr === "sort") box.removeAttribute("data-gs-only");     // picked items give way to the rule you set
    renderList(box); save(); if (window.Inspector) Inspector.show(box);
  };
  // a starter design from a collection's fields: photo, small label, title, text, date, "Read more" to the item's page
  const PRIVATE_FIELDS = new Set(["submitted_by"]);    // a form entry's private "Submitted by" note (gateway formcms): never put on a card by itself
  const pubFields = (c) => (c.fields || []).filter((f) => !PRIVATE_FIELDS.has(f.name));
  function starterCard(c) {
    const F = (t) => pubFields(c).filter((f) => f.type === t);
    const tx = pubFields(c).filter((f) => ["text", "number", "select", "slug"].includes(f.type || "text"));
    const title = tx.find((f) => /^(title|name|heading)$/.test(f.name)) || tx[0], rest = tx.filter((f) => f !== title);
    // a short card (QA 2026-11-17 BUG-05: the full article showed in every card): a summary-like text first, else another
    // short text; long text (rich text) only when there is nothing else, cut to three lines
    const img = F("image")[0], rich = F("richtext")[0], date = F("date")[0], tag = rest.find((f) => f.type === "select") || null;
    const short = rest.filter((f) => f !== tag && (f.type || "text") === "text"), body = short.find((f) => /excerpt|summary|description|intro|subtitle|teaser|lead/.test(f.name)) || short[0] || null;
    const clip = !body && rich ? ` style="display:-webkit-box;-webkit-line-clamp:3;-webkit-box-orient:vertical;overflow:hidden"` : "";
    return `<article>${img ? `<img data-gs-field="${img.name}" alt="">` : ""}${tag ? `<span data-gs-field="${tag.name}"></span>` : ""}${title ? `<h3 data-gs-field="${title.name}"></h3>` : ""}` +
      `${body ? `<p data-gs-field="${body.name}"></p>` : rich ? `<p data-gs-field="${rich.name}"${clip}></p>` : ""}${date ? `<time data-gs-field="${date.name}"></time>` : ""}${c.path ? `<a data-gs-link>Read more</a>` : ""}</article>`;
  }
  const looks = {
    cards: { box: { display: "grid", "grid-template-columns": "repeat(3, minmax(0, 1fr))", gap: "24px" }, card: { display: "flex", "flex-direction": "column", gap: "10px" }, img: { width: "100%", height: "220px", "object-fit": "cover", "border-radius": "12px" } },
    list: { box: { display: "flex", "flex-direction": "column", gap: "16px" }, card: { display: "flex", "flex-direction": "row", gap: "20px", "align-items": "center" }, img: { width: "160px", height: "110px", "object-fit": "cover", "border-radius": "10px" } },
  };
  E._starterCard = starterCard; E._guessTies = (card, c) => guessTies(card, c);     // the builder test (formcmsnote)
  E.addCmsList = async (where, coll, look, name) => {
    await cmsLoad(); const c = E.cms[coll]; if (!c || !where) return;
    E.markStep();
    const box = doc.createElement("div"); box.setAttribute("data-gs-collection", coll);
    if (name) box.setAttribute("data-gs-name", String(name).slice(0, 40));       // "Collection cards" from Blocks (QA BUG-05)
    const t = doc.createElement("template"); t.setAttribute("data-gs-item", ""); t.innerHTML = starterCard(c); box.appendChild(t);
    const inBox = !isLeaf(where) && !textEl(where) && where.tagName !== "IMG";
    inBox ? where.appendChild(box) : where.after(box);
    renderList(box);
    const L = looks[look] || looks.cards;
    if (window.Inspector) {
      Inspector.setFor(box, L.box, true);
      // dropped into a grid (a 3-column Container): the list takes the whole row, so its own columns fit (QA BUG-05)
      const pc = box.parentElement && doc.defaultView.getComputedStyle(box.parentElement);
      if (pc && /grid/.test(pc.display)) Inspector.setFor(box, { "grid-column": "1 / -1", "min-width": "0" }, true);
      const first = box.querySelector("[data-gs-generated]");
      if (first) { Inspector.setFor(first, L.card, true); const im = first.querySelector("img"); if (im) Inspector.setFor(im, L.img, true); }
    }
    cmsWatch();
    const first = box.querySelector("[data-gs-generated]"); if (first) { cmsDirty.add(first); }
    save(); E.select(box);
    toast(`Showing "${c.label || coll}" here. Edit one item and every item follows.`);
  };
  // your own card as a list's item design (QA 2026-11-17 BUG-06): the card moves in as the one design every item is drawn
  // from, keeps its look (its style classes come with it), and its parts are tied to fields by what they are; the old design
  // goes. Undo brings everything back.
  E.cmsUseDesign = async (box, card) => {
    await cmsLoad(); const coll = box.getAttribute("data-gs-collection"), c = E.cms[coll], tpl = tplOf(box);
    if (!c || !tpl || !card || card.contains(box) || copyOf(card)) return;
    E.markStep();
    const w = doc.createElement("div"); w.appendChild(card.cloneNode(true)); cleanTree(w);
    const design = w.firstElementChild;
    design.querySelectorAll("[data-gs-id]").forEach((x) => x.removeAttribute("data-gs-id")); design.removeAttribute("data-gs-id");
    if (!design.querySelector("[data-gs-field],[data-gs-link]") && !design.hasAttribute("data-gs-field")) guessTies(design, c);
    tpl.innerHTML = ""; tpl.content.appendChild(design);
    card.remove(); renderList(box); cmsWatch(); save(); E.select(box);
    const n = design.querySelectorAll("[data-gs-field],[data-gs-link]").length;
    toast(n ? `Your card is now the design of every "${c.label || coll}" item. ${n} part${n === 1 ? " is" : "s are"} connected to fields; connect more in the CMS panel.`
      : `Your card is now the design of every "${c.label || coll}" item. Pick a text or picture in it to connect it to a field.`);
  };
  // repeated cards → a CMS list: the first card is the design; fields are matched by what each layer is
  function guessTies(card, c) {
    const fs = pubFields(c), used = new Set(), take = (pred) => { const f = fs.find((x) => !used.has(x.name) && pred(x)); if (f) used.add(f.name); return f; };
    const im = card.querySelector("img"); if (im) { const f = take((x) => x.type === "image"); if (f) im.setAttribute("data-gs-field", f.name); }
    const h = card.querySelector("h1,h2,h3,h4,h5,h6"); if (h) { const f = take((x) => /^(title|name|heading)$/.test(x.name) && (x.type || "text") === "text") || take((x) => (x.type || "text") === "text"); if (f) h.setAttribute("data-gs-field", f.name); }
    // the card's words: a short field — a summary-like one first, then another short text. The long article (rich text) only
    // when the layer is clearly a body block, and then cut to three lines (QA 2026-11-18 BUG-07: a "Single Blog" card used as
    // the item design showed the whole article and pushed over the columns)
    const pp = card.querySelector("p"); if (pp) {
      const bodyish = /(^|[\s_-])(body|content|article|rich|prose|post-text|entry)([\s_-]|$)/i.test((pp.getAttribute("class") || "") + " " + (pp.id || ""));
      const short = (x) => (x.type || "text") === "text" && !/^(title|name|heading|slug)$/.test(x.name);
      const f = bodyish ? take((x) => x.type === "richtext") || take(short)
        : take((x) => short(x) && /excerpt|summary|description|intro|subtitle|teaser|lead/.test(x.name)) || take(short);
      if (f) { pp.setAttribute("data-gs-field", f.name);
        if (f.type === "richtext") { pp.style.display = "-webkit-box"; pp.style.setProperty("-webkit-line-clamp", "3"); pp.style.setProperty("-webkit-box-orient", "vertical"); pp.style.overflow = "hidden"; } } }
    const tm = card.querySelector("time"); if (tm) { const f = take((x) => x.type === "date"); if (f) tm.setAttribute("data-gs-field", f.name); }
    const a = card.matches("a[href]") ? card : card.querySelector("a[href]"); if (a && c.path) a.setAttribute("data-gs-link", "");
  }
  // the cards' own words and photos become the new collection's first items
  function cardsToItems(cards) {
    const site = (src) => { if (!src || /^(?:[a-z][\w+.-]*:|\/|data:)/i.test(src)) return src || ""; const up = (E.page.match(/\//g) || []).length; let s_ = src; for (let i = 0; i < up && s_.startsWith("../"); i++) s_ = s_.slice(3); return s_; };
    return cards.map((k, i) => {
      const h = k.querySelector("h1,h2,h3,h4,h5,h6"), pp = k.querySelector("p"), im = k.querySelector("img"), a = k.matches("a[href]") ? k : k.querySelector("a[href]");
      const it = { title: (h ? h.textContent : k.textContent).trim().replace(/\s+/g, " ").slice(0, 120) || "Item " + (i + 1) };
      if (pp && pp !== h) it.text = pp.textContent.trim().replace(/\s+/g, " ");
      if (im) it.image = site(im.getAttribute("src"));
      if (a && a.getAttribute("href") && a.getAttribute("href") !== "#") it.link = a.getAttribute("href");
      return it;
    });
  }
  E.makeCmsList = async (box, coll) => {
    const cards = [...box.children].filter((k) => !/^(TEMPLATE|SCRIPT|STYLE)$/.test(k.tagName));
    if (cards.length < 1) return;
    E.markStep();
    if (coll === "__new") {                          // a new collection from these cards: fields from the first, items from all
      const its = cardsToItems(cards), has = (k) => its.some((i) => i[k]);
      const fields = [{ name: "title", type: "text", label: "Title" }, ...(has("text") ? [{ name: "text", type: "text", label: "Text" }] : []), ...(has("image") ? [{ name: "image", type: "image", label: "Image" }] : []), ...(has("link") ? [{ name: "link", type: "link", label: "Link" }] : [])];
      const label = (E.nameOf(box) || "Items").replace(/^(Grid|Row|Stack|Box)$/, "Items");
      const r = await wsApi("cms/schema", jpost({ create: true, label, fields })); const d = await r.json().catch(() => ({}));
      if (!r.ok || !d.collection) return toast("Couldn't make the collection: " + (d.error || "please try again"));
      coll = d.collection;
      const r2 = await wsApi("cms", jpost({ collection: coll, items: its })); if (!r2.ok) return toast("The collection was made, but its items couldn't be saved. Add them in the CMS.");
    }
    await cmsLoad(); const c = E.cms[coll]; if (!c) return toast("That collection isn't there any more.");
    const design = cards[0].cloneNode(true); guessTies(design, c);
    if (coll && !cards[0].closest("[data-gs-collection]")) {
      const w = doc.createElement("div"); w.appendChild(design); cleanTree(w);
      const t = doc.createElement("template"); t.setAttribute("data-gs-item", ""); t.content.appendChild(unfill(w.firstElementChild, coll));
      cards.forEach((k) => k.remove()); box.prepend(t); box.setAttribute("data-gs-collection", coll);
      renderList(box); cmsWatch(); save(); E.select(box);
      toast(`These cards now come from "${c.label || coll}". Edit one and every card follows.`);
    }
  };
  // a small menu of collections next to the pointer
  E.cmsPick = async (x, y, withNew, onPick) => {
    await cmsLoad(); closeCtx();
    const m = document.createElement("div"); m.className = "menu ctxmenu"; m.id = "ctxMenu"; m.setAttribute("role", "menu");
    const cs_ = Object.entries(E.cms);
    m.innerHTML = `<div class="ctx-h">Show which collection?</div>` + cs_.map(([n, c]) => `<button data-cp="${esc(n)}"><span>${esc(c.label || n)}</span><span class="dim small" style="margin-left:auto">${(c.items || []).length}</span></button>`).join("") +
      (withNew ? `<hr><button data-cp="__new"><span>New collection from these cards</span></button>` : "") + (!cs_.length && !withNew ? `<div class="ctx-h">No collections yet. Make one in the CMS.</div>` : "");
    document.body.appendChild(m);
    m.style.left = Math.min(x, innerWidth - m.offsetWidth - 8) + "px"; m.style.top = Math.min(y, innerHeight - m.offsetHeight - 8) + "px";
    m.querySelectorAll("[data-cp]").forEach((b) => b.onclick = () => { closeCtx(); onPick(b.dataset.cp); });
  };
  // Layers: a small chip with the field a layer shows
  E.cmsTie = (el) => el.getAttribute("data-gs-field") || ({ prev: "previous item", next: "next item" }[el.getAttribute("data-gs-link")] || (el.hasAttribute("data-gs-link") ? "item page" : ""))
    || ({ prev: "previous title", next: "next title" }[el.getAttribute("data-gs-near")] || "") || (el.getAttribute("data-gs-count") ? "count of " + el.getAttribute("data-gs-count").split(".")[0] : "") || (el.getAttribute("data-gs-bg") ? el.getAttribute("data-gs-bg") : "") || (el.getAttribute("data-gs-if") ? "if " + el.getAttribute("data-gs-if").replace(/^!/, "not ") : "");
  function save() {
    if (window.Collab && Collab.readOnly) { E.dirty = false; return Collab.roSave(); }      // View only: nothing is saved
    keepTwins(); if (window.CompSync && doc) { try { CompSync.sync(doc); } catch (x) { console.warn("[compsync]", x); } } cmsSync(); E.noteChange(); E.dirty = true; SaveState.pending(); clearTimeout(saveT); saveT = setTimeout(() => E.flush().catch(() => {}), 700); if (!$("layers").hidden) setTimeout(E.showLayers, 50); }
  // a save already on its way is waited for too: Undo sent while a save was still writing took half a change and opened
  // another page (2026-10-24, Jiffy Lube)
  // Builder speed (2026-12-02 "Yes to both"): a page switch no longer waits for the page's save. The save is READ at
  // once (takeSave: the canvas document as it is, under its own page = docPage) and sent in the background, one save after
  // another (queueSave); the next page opens at the same time. A page is never opened while its own save is still on the way
  // (pgSaving), so it never comes up without the change just made.
  // (saving / pgSaving: declared at the top, E.load reads them)
  function takeSave() {
    clearTimeout(saveT);
    if (window.I18N && I18N.lang && !doc) { E.dirty = false; return null; }      // another language on the canvas: nothing of the page is saved
    if (!E.dirty || !doc || E.mode !== "edit") return null;
    E.dirty = false;
    if (window.Collab && Collab.readOnly) return null;                         // View only: nothing is saved
    const page = docPage || E.page;                // the page this document IS, even while another page is opening
    const zb = E.aiZone && E.aiZone.base && E.aiZone.base[page];              // beside the AI: kept, merged onto its work when it ends
    const cx = window.CompSync ? CompSync.saveExtra() : {};                    // components v2: a main changed in Edit main goes with the page
    // the version it was loaded at: read when it is sent (a save of the same page before it moves it on; keyed by page, so
    // another page opening meanwhile never changes it)
    return { page, text: serialize(), cx, zb, tries: 0, ws: GS.ws && GS.ws.id, site: GS.site };   // the site it belongs to, whatever opens next
  }
  function queueSave(job) {
    const run = Promise.resolve(saving).catch(() => {}).then(() => sendSave(job));
    const key = pk(job.page, job.site);
    run.job = job;                                 // (E.load: a page opened before this save lands marks it "capped")
    saving = run; pgSaving.set(key, run);
    run.catch(() => {}).finally(() => { if (saving === run) saving = null; if (pgSaving.get(key) === run) pgSaving.delete(key); });
    return run;
  }
  // saves of two different pages never land within 1.6 s of each other: the server keeps copies closer than 1.5 s as ONE
  // change, and Undo on the next page would then take the page left back too (review 2026-12-02, round 2)
  const lastSave = { page: null, at: 0 };
  async function sendSave(job) {
    let r = null;
    { const gap = lastSave.page && lastSave.page !== job.page ? 1600 - (Date.now() - lastSave.at) : 0; if (gap > 0) await new Promise((res) => setTimeout(res, gap)); }
    const same = !!(GS.ws && GS.ws.id === job.ws) && GS.site === job.site;     // another site opened meanwhile: still saved into its own
    const body = Object.assign({ path: job.page, text: job.text }, job.cx, same && window.Collab ? Collab.base(job.page) : {}, typeof job.zb === "string" ? { ai_base: job.zb } : {});
    try {
      r = same ? await wsApi("save", jpost(body)) : job.ws ? await fetch(`${window.P || ""}/w/${job.ws}/api/save`, { method: "POST", credentials: "same-origin", body: JSON.stringify(body),
        headers: { "X-GSW": "1", "Content-Type": "application/json", ...(job.site ? { "X-GS-Site": job.site } : {}) } }) : null;
    } catch (x) { r = null; }
    if (!same && r && r.ok) return;                // nothing of it belongs on this canvas
    // the canvas still shows the page this save is for AND it is not being left (review 2026-12-02: a save that failed before
    // the next page was in counted as "here", so it was never tried again and the page left lost its change)
    // (a newer load of the page still coming in — away and straight back — is not "here" either: that frame was read before
    // this save, so the change lives only in this save)
    const here = same && !job.capped && docPage === job.page && E.page === job.page && !!doc && !((E._loadSeq || 0) > (E.attachedSeq || 0));
    if (r && r.ok) { lastSave.page = job.page; lastSave.at = Date.now(); }
    if (!here && r && r.ok) E._bgSaveAt = Date.now();
    if (job.capped && r && r.ok && same && E.page === job.page && E.mode === "edit") partsReload(job.page);   // opened without it: again, with it   // a page left landed now (instant Undo never reaches over it)
    if (!r || !r.ok) {
      if (here) { E.dirty = true; if (!r) throw new Error("offline"); return; }   // the save status shows why; clicking it tries again (offline: the caller stops, as before)
      // the page was left: its change is only in this save. A network or server hiccup (offline, 5xx) is tried again for about
      // 20 s (that page waits to reopen meanwhile, so it never opens without the change); a refusal (4xx) is said at once
      const st = r ? r.status : 0, again = !r || st >= 500 || st === 0 || st === 408 || st === 429;
      if (again && ++job.tries <= 4) { await new Promise((res) => setTimeout(res, [1500, 3000, 5000, 8000][job.tries - 1])); return sendSave(job); }
      const nm = job.page === "index.html" ? "Home" : job.page.replace(/\.html$/, "");
      if (window.SaveState && SaveState.fail) SaveState.fail(`Your last change on ${nm} wasn't saved.`);
      toast(`Your last change on ${nm} couldn't be saved${!r ? " (you seem to be offline)" : ""}. Open that page and make it again.`);
      return;
    }
    E.saveSeq = (E.saveSeq || 0) + 1; E.pvWarm();          // the background preview follows the saved page
    if (here) E.rebase();                                 // the instant Undo's "before" state (only for the page it is about)
    const d = await r.clone().json().catch(() => ({})), names = { header: "menu", footer: "footer", cta: "CTA band" };
    if (window.Collab) Collab.saved(job.page, d);         // others' (or an MCP / AI) changes merged in come in place
    if (window.CompSync && same && docPage === job.page) CompSync.saved(job.cx);     // (the mains sent: not sent again)
    // the component library changed while this page had edits waiting (attach): the copies are marked "as opened" now that
    // everything is saved
    if (here && E._libResetDue === doc && !E.dirty && window.CompSync && !CompSync.editing) { E._libResetDue = null; CompSync.reset(doc); }
    if (d.parts && d.parts.length) toast("Updated on every page: " + d.parts.map((n) => (libOf(n) && libOf(n).label) || names[n] || n.replace(/-/g, " ")).join(" and "));
    if (d.parts_own && d.parts_own.length) toast("A copy of " + d.parts_own.map((n) => (libOf(n) && libOf(n).label) || n.replace(/-/g, " ")).join(" and ") + " now has its own layout (its layers changed).");
    if (d.parts && d.parts.length) {
      E.loadLib();
      // a shared header / footer / component changed on the page that was left: the page opened meanwhile may have been
      // read before the server updated it, so it opens again quietly (only when it holds one of those parts, if it is in)
      if (same && E.page !== job.page && E.mode === "edit" && !(window.I18N && I18N.lang)) {
        const pg = E.page, att = docPage === pg && doc;
        if (!att || d.parts.some((n) => doc.querySelector(`[data-gs-part="${CSS.escape(n)}"]`))) partsReload(pg);
      }
    }
    // a CMS item page's design was saved: the server writes it into every item page of that collection — a sibling opened
    // meanwhile may have been read before that
    { const its = (E.files && E.files.items) || {}, a = its[job.page], b = its[E.page];
      if (same && a && b && a[0] === b[0] && E.page !== job.page && E.mode === "edit" && !(window.I18N && I18N.lang)) partsReload(E.page); }
  }
  // the page on screen opens again quietly (its own unsaved change saved first); never under the typing caret
  let prWait = null;
  function partsReload(pg) {
    if (prWait === pg) return; prWait = pg;                       // one reload, however many saves asked for it
    const go = async () => {
      if (E.page !== pg || E.mode !== "edit") { prWait = null; return; }
      if (active || mv) return setTimeout(go, 500);              // never under typing or a drag: when it ends
      prWait = null;
      try { await E.flush(); } catch (x) { return; }
      if (E.page === pg && E.mode === "edit" && !active && !mv) { E._partsReload = (E._partsReload || 0) + 1; E.load(); }
    };
    go();
  }
  E.flush = async () => {
    clearTimeout(saveT);
    if (window.I18N && I18N.lang && !doc) { E.dirty = false; return; }      // another language on the canvas: nothing of the page is saved
    while (saving) await saving.catch(() => {});
    const job = takeSave(); if (job) await queueSave(job);
  };
  E._pgSaving = (pg) => pgSaving.get(pk(pg)) || null;
  E._savesWaiting = () => pgSaving.size > 0;
  // inspector.js: how long a style save waits so it never lands within 1.6 s of a page left's save (server Undo groups)
  E._saveGap = () => lastSave.page && lastSave.page !== docPage ? Math.max(0, 1600 - (Date.now() - lastSave.at)) : 0;       // app.js: "Leave site?" while a page's save is still on its way (or retrying)
  $("saveSt").onclick = () => { if (SaveState.err && E.dirty) { SaveState.err = null; E.flush(); } };
  drawSave();
  // Undo puts back one whole change (every file it touched) and shows exactly what came back: it stays on this page when
  // the change touched it, scrolls to the changed element and selects it (2026-10-24: it jumped to random pages)
  let undoing = false;
  // ---------- instant Undo (2026-10-31: "super smooth like Figma or Framer"): every change keeps the page as it was
  // just before it (HTML + style edits). Undo puts that back on screen at once — only the part that changed is swapped, no
  // reload, no jump — and the server's Undo follows in the background for exactly that change (everything saved since it
  // started, ?ago=). Anything it can't do in place (another page, an AI change, a whole-page swap) takes the old path.
  E.undoStack = []; E.base = null; E.lastChg = 0;
  const snapState = () => ({ page: docPage || E.page, html: serialize(), edits: JSON.stringify((window.Inspector && Inspector.edits) || {}), t: Date.now() });
  E.rebase = () => { if (doc && E.mode === "edit") E.base = snapState(); };
  // a deliberate action (Stack, Delete, Duplicate…) starts its own Undo step, even right after an automatic save — unless a
  // save is still waiting (that one would land inside the step on the server, so they stay one step on both sides)
  E.markStep = () => {
    if (!doc || E.mode !== "edit" || E.dirty || (window.Inspector && Inspector.pendingSave && Inspector.pendingSave())) return;
    E.undoStack.push(snapState()); if (E.undoStack.length > 60) E.undoStack.shift();
    E.lastChg = Date.now();
  };
  E.noteChange = () => {
    if (!doc || E.mode !== "edit") return;
    const now = Date.now();
    if (now - E.lastChg > 1500 && E.base && E.base.page === (docPage || E.page)) {     // the server keeps copies closer than 1.5 s as ONE change too
      E.undoStack.push(Object.assign({}, E.base, { t: now }));
      if (E.undoStack.length > 60) E.undoStack.shift();
    }
    E.lastChg = now;
  };
  function morphTo(oldHtml) {
    const P = new DOMParser(), A = P.parseFromString(oldHtml, "text/html").body, B = P.parseFromString(serialize(), "text/html").body;
    // (isEqualNode never looks inside a <template>: a CMS item design that changed is a change too)
    const tplHtml = (n) => (n.tagName === "TEMPLATE" ? [n] : [...n.querySelectorAll("template")]).map((x) => x.innerHTML).join("\u0001");
    const same = (a, b) => a.isEqualNode(b) && tplHtml(a) === tplHtml(b);
    if (same(A, B)) return { el: null };                              // only style edits changed
    const attrs = (n) => [...n.attributes].map((t) => t.name + "=" + t.value).join();
    const path = []; let x = A, y = B;
    for (let depth = 0; depth < 60; depth++) {
      const ka = [...x.children], kb = [...y.children];
      if (ka.length !== kb.length) break;
      const diff = kb.map((k, i) => same(ka[i], k) ? -1 : i).filter((i) => i >= 0);
      if (diff.length !== 1) break;
      const i = diff[0];
      if (ka[i].tagName !== kb[i].tagName || attrs(ka[i]) !== attrs(kb[i]) || !ka[i].children.length) { path.push(i); x = ka[i]; y = kb[i]; break; }
      path.push(i); x = ka[i]; y = kb[i];
    }
    if (!path.length) return topLevel(A, B);                          // a whole section added / deleted: one swap; else the old path
    let el = doc.body;
    for (const i of path) { const kids = [...el.children].filter((k) => !(k.id || "").startsWith("gs-ed-") && !k.hasAttribute("data-gs-ed-clone") && !(k.tagName === "IFRAME" && k.classList.contains("fx-scan"))); if (!kids[i]) return null; el = kids[i]; }
    // the part on screen must be exactly the one that changed (a page the browser reads back differently, or a part the
    // editor added, would swap the wrong part): anything unsure takes the old path (the server's Undo, then a reload)
    const w = doc.createElement("div"); w.appendChild(el.cloneNode(true)); cleanTree(w);
    w.querySelectorAll("#gs-ed-style, [id^='gs-ed-'], [data-gs-ed-clone], iframe.fx-scan").forEach((k) => k.remove());
    const now = P.parseFromString(w.innerHTML, "text/html").body.firstElementChild;
    if (!now || !same(now, y)) return null;
    const fresh = doc.importNode(x, true);
    keepShown(el, fresh);
    if (window.TickerUI && TickerUI.stop) TickerUI.stop();          // a playing ticker swapped for one without copies would scroll into a gap
    el.replaceWith(fresh);
    if (window.FormUI && FormUI.resync) FormUI.resync(doc);           // the swapped part has no 'shown step' mark: show the same step again
    return { el: fresh };
  }
  // a whole section deleted (or added) right under the page: put that one section back (or take it out) instead of the
  // server's Undo + a full reload (QA report 2026-11-14 #3: "Undo takes a long time after deleting")
  function topLevel(A, B) {
    const ka = [...A.children], kb = [...B.children];
    if (Math.abs(ka.length - kb.length) !== 1) return null;
    const L = ka.length > kb.length ? ka : kb, S = L === ka ? kb : ka;
    let i = 0; while (i < S.length && L[i].isEqualNode(S[i])) i++;
    for (let j = i; j < S.length; j++) if (!L[j + 1].isEqualNode(S[j])) return null;     // more than one thing changed
    const live = [...doc.body.children].filter((k) => !(k.id || "").startsWith("gs-ed-") && !k.hasAttribute("data-gs-ed-clone") && !(k.tagName === "IFRAME" && k.classList.contains("fx-scan")) && k.tagName !== "SCRIPT" && k.tagName !== "STYLE");
    const kbL = kb.filter((k) => k.tagName !== "SCRIPT" && k.tagName !== "STYLE");
    if (live.length !== kbL.length || L[i].tagName === "SCRIPT" || L[i].tagName === "STYLE") return null;
    const at = kbL.indexOf(L === kb ? L[i] : (S[i] || null));        // where it is (or goes) among the parts on screen
    if (L === ka) {                                                   // Undo a delete: the section comes back in its place
      const fresh = doc.importNode(L[i], true), next = S[i] ? live[at] : null;
      if (S[i] && !next) return null;
      if (next) next.before(fresh); else if (live.length) live[live.length - 1].after(fresh); else doc.body.prepend(fresh);
      if (window.FormUI && FormUI.resync) FormUI.resync(doc);
      return { el: fresh };
    }
    const gone = live[at]; if (!gone) return null;                    // Undo an add: it goes
    gone.remove(); return { el: null };
  }
  function keepInView(el) {                                          // scroll only when the change is off screen, smoothly
    const w = doc.defaultView, r = el.getBoundingClientRect();
    if (r.bottom > 60 && r.top < w.innerHeight - 40) return;
    w.scrollTo({ top: Math.max(0, w.scrollY + r.top - Math.max(80, (w.innerHeight - Math.min(r.height, w.innerHeight)) / 2)), behavior: "smooth" });
  }
  function instantUndo() {
    const top = E.undoStack[E.undoStack.length - 1];
    if (!top || !doc || top.page !== E.page || docPage !== E.page || E.mode !== "edit" || E.reloading) return false;
    // a page left a moment ago is still saving, or its save landed after this change began: the server's "everything since"
    // would take that page's change back too, so the usual one-change Undo runs instead (review 2026-12-02)
    if ([...pgSaving.keys()].some((k) => k !== pk(docPage)) || (E._bgSaveAt && E._bgSaveAt >= top.t - 200)) return false;
    // the same for another tab of this site that changed something since (multi-tab, review 2026-12-06: its saves would go
    // back too): this tab's own Undo runs instead (Collab.tabUndo)
    if (window.Collab && Collab.otherAt && Collab.otherAt() >= top.t - 400) return false;
    let m; try { m = morphTo(top.html); } catch (x) { m = null; }
    if (!m) return false;
    E.undoStack.pop();
    clearTimeout(saveT); E.dirty = false;                            // the change that was still waiting is simply not sent
    if (window.Inspector) { if (Inspector.cancelPending) Inspector.cancelPending(); if (Inspector.setEdits) Inspector.setEdits(JSON.parse(top.edits || "{}")); if (Inspector.apply) Inspector.apply(); }
    E.base = top; E.lastChg = 0;
    if (window.CompSync && CompSync.editing && CompSync.undone) { try { CompSync.undone(doc); } catch (x) { console.warn("[compsync]", x); } }   // the component screen shows the main as it is again
    else if (m.el && m.el.tagName !== "TEMPLATE") { keepInView(m.el); E.select(m.el); }   // (an item design has no box on screen)
    if (!$("layers").hidden) setTimeout(E.showLayers, 30);
    const ago = Date.now() - top.t;
    SaveState.pending();
    (async () => {                                                   // the server catches up: in-flight saves land first, then its Undo
      try {
        while (saving) await saving.catch(() => {});
        if (window.Inspector && Inspector.waitSaves) await Inspector.waitSaves();
        // the AI is working on another part: the server can't Undo now, so the page as it is on screen goes with the edits
        // waiting for the AI (else the undone edit would come back when the AI is done)
        if (zoneOn()) { E.dirty = true; await E.flush(); if (window.Inspector && Inspector.persist) Inspector.persist(); return; }
        const r = await wsApi("undo?page=" + encodeURIComponent(E.page) + "&ago=" + Math.round(ago + 200), { method: "POST" });
        const d = await r.json().catch(() => ({}));
        if (d.paths && d.paths.some((p) => p.endsWith(".html") && p !== E.page && !p.startsWith("parts/"))) loadFiles();
        SaveState.done && SaveState.done();
      } catch (x) { E.dirty = true; save(); }                        // the server missed it: save the page as it is now on screen
    })();
    return true;
  }
  $("tUndo").onclick = async () => {
    if (undoing) return;
    if (window.Collab && Collab.on) {                            // a shared site: Undo takes back only my own last change
      undoing = true; try { await Collab.undo(); } finally { setTimeout(() => { undoing = false; }, 300); }
      return;
    }
    if (doc && docPage && docPage !== E.page) return;      // another page is still opening: Undo would act on the wrong one
    // the quick Undo first: its copies are this tab's own (they go when another tab's change comes in), and a stack /
    // group that moved things is taken back with it
    // (not when another tab saved after this change began: see instantUndo)
    if (instantUndo()) return;
    if (window.Collab && Collab.tabUndo) {                      // the site open in another tab too: only this tab's own change
      undoing = true; let done = false;
      try { done = await Collab.tabUndo(); } finally { setTimeout(() => { undoing = false; }, 300); }
      if (done) return;
      undoing = false;
    }
    if (zoneOn()) return toast("The AI is working on part of your site. This Undo works again when it's done.");
    undoing = true;
    try {
      if (window.Inspector && Inspector.flush) await Inspector.flush();     // a style change still waiting to be saved
      await E.flush();
      const before = doc ? { page: E.page, html: serialize(), edits: JSON.stringify((window.Inspector && Inspector.edits) || {}),
                             y: (() => { try { return $("site").contentWindow.scrollY; } catch (x) { return 0; } })() } : null;
      const r = await wsApi("undo?page=" + encodeURIComponent(E.page), { method: "POST" }); const d = await r.json().catch(() => ({}));
      if (d.error === "nothing") return gsAlert("There's nothing to undo yet.");
      const prev = before && JSON.parse(before.edits);
      if (window.Inspector) Inspector.reload();
      if (d.path && d.path.endsWith(".html")) E.page = d.path;
      if (E.page !== (before && before.page)) { const ps = $("pgSel"); if (ps) ps.value = E.page; }
      E._afterAttach = async () => {
        let el = null;
        if (before && before.page === E.page) el = changedEl(before.html);
        if (!el && prev && window.Inspector && Inspector.loadEdits) {          // a style change only: the element whose edit changed
          await Inspector.loadEdits(); const now = Inspector.edits || {};
          const k = [...new Set([...Object.keys(prev), ...Object.keys(now)])].find((k) => JSON.stringify(prev[k]) !== JSON.stringify(now[k]));
          if (k) el = doc.querySelector(`[data-gs-id="${CSS.escape(k)}"]`);
        }
        if (el) revealUndo(el); else if (before && before.page === E.page) try { $("site").contentWindow.scrollTo(0, before.y); } catch (x) {}
      };
      await loadFiles(); E.load();
    } finally { setTimeout(() => { undoing = false; }, 300); }
  };
  // the element that differs between the page before Undo and now (the deepest one that holds the whole change)
  function changedEl(oldHtml) {
    const P = new DOMParser(), a = P.parseFromString(oldHtml, "text/html").body, b = P.parseFromString(serialize(), "text/html").body;
    const path = []; let x = a, y = b;
    for (let depth = 0; depth < 40; depth++) {
      if (x.isEqualNode(y)) return null;
      const ka = [...x.children], kb = [...y.children];
      if (x.tagName !== y.tagName || [...x.attributes].map((t) => t.name + "=" + t.value).join() !== [...y.attributes].map((t) => t.name + "=" + t.value).join()) break;
      const diff = kb.map((k, i) => (ka[i] && ka[i].isEqualNode(k)) ? -1 : i).filter((i) => i >= 0);
      if (ka.length !== kb.length) { if (diff.length) path.push(diff[0]); break; }     // something added / removed / moved: show where
      if (diff.length !== 1) break;
      path.push(diff[0]); x = ka[diff[0]]; y = kb[diff[0]];
    }
    // the same path in the live page (it carries the builder's own extra nodes, which the saved copy has not)
    let el = doc.body;
    for (const i of path) { const kids = [...el.children].filter((k) => !(k.id || "").startsWith("gs-ed-")); if (!kids[i]) break; el = kids[i]; }
    if (el === doc.body) return null;
    while (el && el !== doc.body && el.getBoundingClientRect().height < 4) el = el.parentElement;       // something hidden: its box
    return el === doc.body ? null : el;
  }
  function revealUndo(el) {
    // scrolled by hand: scrollIntoView does nothing on pages whose html / body clip their overflow (Jiffy Lube)
    const w = doc.defaultView, r = el.getBoundingClientRect();
    w.scrollTo(0, Math.max(0, w.scrollY + r.top - Math.max(80, (w.innerHeight - Math.min(r.height, w.innerHeight)) / 2)));
    requestAnimationFrame(() => { E.select(el); toast("Undone: " + E.nameOf(el) + " is back as it was."); });
  }

  // ---------- drawers: Style, Content (CMS), Publish ----------
  // Style and SEO open in the left panel, in place of the chat (2026-10-24); Publish stays on the right
  function drawer(title, html) {
    const left = title === "Style" || title === "Styles" || title === "SEO" || title === "Menu", d = $("drawer");
    if (left && document.body.classList.contains("chat-folded") && $("chatOpen")) $("chatOpen").click();
    const home = left ? $("chat") : $("canvas"); if (d.parentElement !== home) home.appendChild(d);
    d.classList.toggle("left", left);
    $("drawerTitle").textContent = title; $("drawerBody").innerHTML = html; d.hidden = false;
    document.querySelectorAll(".tool").forEach((t) => t.classList.toggle("on", t.textContent.trim() === title));
    return $("drawerBody");
  }
  $("drawerClose").onclick = async () => {
    // Styles closed with changes on screen (2026-11-09): they're saved, never left showing in the editor only
    if (E.styleDirty && E.styleDirty() && E.styleFlush) { try { await E.styleFlush(); } catch (x) {} if (E.styleDirty()) return; }   // didn't save: Styles stays open with its changes
    $("drawer").hidden = true; document.querySelectorAll(".tool").forEach((t) => t.classList.remove("on")); };
  // in the left panel, picking Chat / Layers / Components puts that tab back in front
  document.querySelectorAll("[data-ptab]").forEach((t) => t.addEventListener("click", () => { if ($("drawer").classList.contains("left")) $("drawerClose").click(); }));

  // ---------- Layers: the page as a tidy tree (sections → groups → items), in page order ----------
  const LEAF = "h1,h2,h3,h4,h5,h6,p,img,picture,video,button,blockquote,input,textarea,select,svg,table,iframe,hr,[data-gs-block],[data-gs-video],[data-gs-embed],[data-gs-booking]";   // a smart block is one layer; so is a ready video (2026-11-13)
  // a button that holds a whole card (a tab with its title and its line, a menu item with a description) is a group you can
  // go into, not one piece (2026-11-12: "It is almost impossible to select these items and change their font sizes …
  // I cannot even control gap between them"): two or more separate bits of text inside. A plain button ("Download for Mac",
  // an icon and a word) stays one piece.
  const richBtn = (x) => x.tagName === "BUTTON" && richCard(x);
  const isLeaf = (x) => !!x && x.matches(LEAF) && !richBtn(x);
  E.isLeaf = isLeaf;
  const SECT = /^(SECTION|HEADER|FOOTER|ARTICLE|ASIDE|NAV|MAIN)$/;
  const SKIPT = new Set(["SCRIPT", "STYLE", "TEMPLATE", "NOSCRIPT", "BR", "LINK", "META"]);
  // 24-grid, 2px icons (one family with the rest of the builder)
  const LIC = {
    folder: '<path d="M3.5 7.5a2 2 0 0 1 2-2h3.6l2 2h7.4a2 2 0 0 1 2 2v7a2 2 0 0 1-2 2h-13a2 2 0 0 1-2-2z" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round"/>',
    reset: '<path d="M4 12a8 8 0 1 0 2.3-5.6"/><path d="M4 4v4h4"/>',
    copy: '<rect x="8.5" y="8.5" width="12" height="12" rx="2.5" stroke="currentColor" stroke-width="1.5"/><path d="M15.5 8.5V6a2.5 2.5 0 0 0-2.5-2.5H6A2.5 2.5 0 0 0 3.5 6v7A2.5 2.5 0 0 0 6 15.5h2.5" stroke="currentColor" stroke-width="1.5"/>',
    paste: '<path d="M9 4.5H7.5A2.5 2.5 0 0 0 5 7v11.5A2.5 2.5 0 0 0 7.5 21h9a2.5 2.5 0 0 0 2.5-2.5V7a2.5 2.5 0 0 0-2.5-2.5H15" stroke="currentColor" stroke-width="1.5"/><rect x="9" y="3" width="6" height="3.5" rx="1.2" stroke="currentColor" stroke-width="1.5"/><path d="M9 12h6M9 15.5h4" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/>',
    brush: '<path d="M14.5 4.5l5 5-7.8 7.8a3 3 0 0 1-2.1.9H5.5v-4.1a3 3 0 0 1 .9-2.1z" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round"/><path d="M12 7l5 5" stroke="currentColor" stroke-width="1.5"/>',
    stack: '<rect x="4" y="4" width="16" height="16" rx="3" stroke="currentColor" stroke-width="1.5"/><path d="M8 9h8M8 12.5h8M8 16h5" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/>',
    looks: '<path d="M3 7H6.5C8.5 7 9.7 7.9 10.8 9.6L13.2 13.4C14.3 15.1 15.5 16 17.5 16H21" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/><path d="M3 16H6.5C8.5 16 9.7 15.1 10.8 13.4M13.2 9.6C14.3 7.9 15.5 7 17.5 7H21" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/><path d="M18.5 4.5L21 7L18.5 9.5M18.5 13.5L21 16L18.5 18.5" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/>',
    sparkle: '<path d="M15 2L15.5387 4.39157C15.9957 6.42015 17.5798 8.00431 19.6084 8.46127L22 9L19.6084 9.53873C17.5798 9.99569 15.9957 11.5798 15.5387 13.6084L15 16L14.4613 13.6084C14.0043 11.5798 12.4202 9.99569 10.3916 9.53873L8 9L10.3916 8.46127C12.4201 8.00431 14.0043 6.42015 14.4613 4.39158L15 2Z" stroke="currentColor" stroke-linejoin="round" stroke-width="1.5"/><path d="M7 12L7.38481 13.7083C7.71121 15.1572 8.84275 16.2888 10.2917 16.6152L12 17L10.2917 17.3848C8.84275 17.7112 7.71121 18.8427 7.38481 20.2917L7 22L6.61519 20.2917C6.28879 18.8427 5.15725 17.7112 3.70827 17.3848L2 17L3.70827 16.6152C5.15725 16.2888 6.28879 15.1573 6.61519 13.7083L7 12Z" stroke="currentColor" stroke-linejoin="round" stroke-width="1.5"/>',
    chat: '<path d="M21.5 12C21.5 17.2467 17.2467 21.5 12 21.5C10.3719 21.5 8.8394 21.0904 7.5 20.3687C5.63177 19.362 4.37462 20.2979 3.26592 20.4658C3.09774 20.4913 2.93024 20.4302 2.80997 20.31C2.62741 20.1274 2.59266 19.8451 2.6935 19.6074C3.12865 18.5818 3.5282 16.6382 2.98341 15C2.6698 14.057 2.5 13.0483 2.5 12C2.5 6.75329 6.75329 2.5 12 2.5C17.2467 2.5 21.5 6.75329 21.5 12Z" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="1.5"/><path d="M12.1257 12H12.0007M8.125 12H8M16.125 12H16M12.2507 12C12.2507 12.1381 12.1388 12.25 12.0007 12.25C11.8627 12.25 11.7507 12.1381 11.7507 12C11.7507 11.8619 11.8627 11.75 12.0007 11.75C12.1388 11.75 12.2507 11.8619 12.2507 12ZM8.25 12C8.25 12.1381 8.13807 12.25 8 12.25C7.86193 12.25 7.75 12.1381 7.75 12C7.75 11.8619 7.86193 11.75 8 11.75C8.13807 11.75 8.25 11.8619 8.25 12ZM16.25 12C16.25 12.1381 16.1381 12.25 16 12.25C15.8619 12.25 15.75 12.1381 15.75 12C15.75 11.8619 15.8619 11.75 16 11.75C16.1381 11.75 16.25 11.8619 16.25 12Z" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="1.5"/>',
    unlink: '<path d="M12.1434 10.691L12.3503 10.4841C14.329 8.50532 17.5372 8.50532 19.5159 10.4841C21.4947 12.4628 21.4947 15.671 19.5159 17.6497L16.6497 20.5159C14.671 22.4947 11.4628 22.4947 9.48405 20.5159C7.50532 18.5372 7.50532 15.329 9.48405 13.3503L9.9484 12.886" stroke="currentColor" stroke-linecap="round" stroke-width="1.5"/><path d="M20.0516 11.114L20.5159 10.6497C22.4947 8.67095 22.4947 5.46279 20.5159 3.48405C18.5372 1.50532 15.329 1.50532 13.3503 3.48405L10.4841 6.35031C8.50532 8.32904 8.50532 11.5372 10.4841 13.5159C12.4628 15.4947 15.671 15.4947 17.6497 13.5159L17.8566 13.309" stroke="currentColor" stroke-linecap="round" stroke-width="1.5"/><path d="M4.5 4L6 6M2 8L5 9M3 13.5L5 12" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="1.5"/>',
    comp: '<path d="M9.19671 6.83999C9.33456 7.11818 9.59244 7.37605 10.1082 7.89181C10.6239 8.40756 10.8818 8.66544 11.16 8.80329C11.6893 9.06557 12.3107 9.06557 12.84 8.80329C13.1182 8.66544 13.3761 8.40756 13.8918 7.89181C14.4076 7.37605 14.6654 7.11818 14.8033 6.83999C15.0656 6.31071 15.0656 5.68929 14.8033 5.16001C14.6654 4.88182 14.4076 4.62395 13.8918 4.10819C13.3761 3.59244 13.1182 3.33456 12.84 3.19671C12.3107 2.93443 11.6893 2.93443 11.16 3.19671C10.8818 3.33456 10.6239 3.59244 10.1082 4.10819C9.59244 4.62395 9.33456 4.88182 9.19671 5.16001C8.93443 5.68929 8.93443 6.31071 9.19671 6.83999Z" stroke="currentColor" stroke-linejoin="round" stroke-width="1.5"/><path d="M3.19671 12.84C3.33456 13.1182 3.59244 13.3761 4.10819 13.8918C4.62395 14.4076 4.88182 14.6654 5.16001 14.8033C5.68929 15.0656 6.31071 15.0656 6.83999 14.8033C7.11818 14.6654 7.37605 14.4076 7.89181 13.8918C8.40756 13.3761 8.66544 13.1182 8.80329 12.84C9.06557 12.3107 9.06557 11.6893 8.80329 11.16C8.66544 10.8818 8.40756 10.6239 7.89181 10.1082C7.37605 9.59244 7.11818 9.33456 6.83999 9.19671C6.31071 8.93443 5.68929 8.93443 5.16001 9.19671C4.88182 9.33456 4.62395 9.59244 4.10819 10.1082C3.59244 10.6239 3.33456 10.8818 3.19671 11.16C2.93443 11.6893 2.93443 12.3107 3.19671 12.84Z" stroke="currentColor" stroke-linejoin="round" stroke-width="1.5"/><path d="M15.1967 12.84C15.3346 13.1182 15.5924 13.3761 16.1082 13.8918C16.6239 14.4076 16.8818 14.6654 17.16 14.8033C17.6893 15.0656 18.3107 15.0656 18.84 14.8033C19.1182 14.6654 19.3761 14.4076 19.8918 13.8918C20.4076 13.3761 20.6654 13.1182 20.8033 12.84C21.0656 12.3107 21.0656 11.6893 20.8033 11.16C20.6654 10.8818 20.4076 10.6239 19.8918 10.1082C19.3761 9.59244 19.1182 9.33456 18.84 9.19671C18.3107 8.93443 17.6893 8.93443 17.16 9.19671C16.8818 9.33456 16.6239 9.59244 16.1082 10.1082C15.5924 10.6239 15.3346 10.8818 15.1967 11.16C14.9344 11.6893 14.9344 12.3107 15.1967 12.84Z" stroke="currentColor" stroke-linejoin="round" stroke-width="1.5"/><path d="M9.19671 18.84C9.33456 19.1182 9.59244 19.3761 10.1082 19.8918C10.6239 20.4076 10.8818 20.6654 11.16 20.8033C11.6893 21.0656 12.3107 21.0656 12.84 20.8033C13.1182 20.6654 13.3761 20.4076 13.8918 19.8918C14.4076 19.3761 14.6654 19.1182 14.8033 18.84C15.0656 18.3107 15.0656 17.6893 14.8033 17.16C14.6654 16.8818 14.4076 16.6239 13.8918 16.1082C13.3761 15.5924 13.1182 15.3346 12.84 15.1967C12.3107 14.9344 11.6893 14.9344 11.16 15.1967C10.8818 15.3346 10.6239 15.5924 10.1082 16.1082C9.59244 16.6239 9.33456 16.8818 9.19671 17.16C8.93443 17.6893 8.93443 18.3107 9.19671 18.84Z" stroke="currentColor" stroke-linejoin="round" stroke-width="1.5"/>',
    section: '<path d="M3.89124 20.1088C2.5 18.7175 2.5 16.4783 2.5 12C2.5 7.52166 2.5 5.28249 3.89124 3.89124C5.28248 2.5 7.52166 2.5 12 2.5C16.4783 2.5 18.7175 2.5 20.1088 3.89124C21.5 5.28248 21.5 7.52166 21.5 12C21.5 16.4783 21.5 18.7175 20.1088 20.1088C18.7175 21.5 16.4783 21.5 12 21.5C7.52166 21.5 5.28249 21.5 3.89124 20.1088Z" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="1.5"/><path d="M2.5 9L21.5 9" stroke="currentColor" stroke-width="1.5"/><path d="M8 21.5L8 9" stroke="currentColor" stroke-width="1.5"/>',
    header: '<path d="M3.89124 20.1088C2.5 18.7175 2.5 16.4783 2.5 12C2.5 7.52166 2.5 5.28249 3.89124 3.89124C5.28248 2.5 7.52166 2.5 12 2.5C16.4783 2.5 18.7175 2.5 20.1088 3.89124C21.5 5.28248 21.5 7.52166 21.5 12C21.5 16.4783 21.5 18.7175 20.1088 20.1088C18.7175 21.5 16.4783 21.5 12 21.5C7.52166 21.5 5.28249 21.5 3.89124 20.1088Z" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="1.5"/><path d="M2.5 9L21.5 9" stroke="currentColor" stroke-width="1.5"/>',
    footer: '<path d="M20.1088 3.89124C21.5 5.28249 21.5 7.52166 21.5 12C21.5 16.4783 21.5 18.7175 20.1088 20.1088C18.7175 21.5 16.4783 21.5 12 21.5C7.52166 21.5 5.28248 21.5 3.89124 20.1088C2.5 18.7175 2.5 16.4783 2.5 12C2.5 7.52166 2.5 5.28248 3.89124 3.89124C5.28249 2.5 7.52166 2.5 12 2.5C16.4783 2.5 18.7175 2.5 20.1088 3.89124Z" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="1.5"/><path d="M21.5 15L2.5 15" stroke="currentColor" stroke-width="1.5"/>',
    shape: '<rect x="3.5" y="3.5" width="10" height="10" rx="2" stroke="currentColor" stroke-width="1.5"/><circle cx="15.5" cy="15.5" r="5" stroke="currentColor" stroke-width="1.5"/>',
    block: '<path d="M3 15c5-5 13-5 18 0"/><path d="M3 10c5-5 13-5 18 0" opacity=".45"/><path d="M8 13.5l1-1M15 13.5l-1-1"/>',
    group: '<path d="M19 12L21.5 12" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="1.5"/><path d="M13.5 12L16 12" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="1.5"/><path d="M8 12L10.5 12" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="1.5"/><path d="M2.5 12H5" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="1.5"/>',
    stack: '<path d="M20.1088 3.89124C21.5 5.28249 21.5 7.52166 21.5 12C21.5 16.4783 21.5 18.7175 20.1088 20.1088C18.7175 21.5 16.4783 21.5 12 21.5C7.52166 21.5 5.28249 21.5 3.89124 20.1088C2.5 18.7175 2.5 16.4783 2.5 12C2.5 7.52166 2.5 5.28249 3.89124 3.89124C5.28249 2.5 7.52166 2.5 12 2.5C16.4783 2.5 18.7175 2.5 20.1088 3.89124Z" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="1.5"/><path d="M21.5 12L2.50078 12" stroke="currentColor" stroke-linecap="round" stroke-width="1.5"/>',
    row: '<path d="M3.89124 3.89124C5.28249 2.5 7.52166 2.5 12 2.5C16.4783 2.5 18.7175 2.5 20.1088 3.89124C21.5 5.28249 21.5 7.52166 21.5 12C21.5 16.4783 21.5 18.7175 20.1088 20.1088C18.7175 21.5 16.4783 21.5 12 21.5C7.52166 21.5 5.28249 21.5 3.89124 20.1088C2.5 18.7175 2.5 16.4783 2.5 12C2.5 7.52166 2.5 5.28249 3.89124 3.89124Z" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="1.5"/><path d="M12 2.5V21.5" stroke="currentColor" stroke-linecap="round" stroke-width="1.5"/>',
    card: '<path d="M16.5 2V5M7.5 2V5M12 2V5" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="1.5"/><path d="M13 3.5H11C7.70017 3.5 6.05025 3.5 5.02513 4.52513C4 5.55025 4 7.20017 4 10.5V15C4 18.2998 4 19.9497 5.02513 20.9749C6.05025 22 7.70017 22 11 22H13C16.2998 22 17.9497 22 18.9749 20.9749C20 19.9497 20 18.2998 20 15V10.5C20 7.20017 20 5.55025 18.9749 4.52512C17.9497 3.5 16.2998 3.5 13 3.5Z" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="1.5"/><path d="M8 15H12M8 11H16" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="1.5"/>',
    heading: '<path d="M6 4V20" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="1.5"/><path d="M18 4V20" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="1.5"/><path d="M6 12H18" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="1.5"/>', text: '<path d="M14 19L11.1069 10.7479C9.76348 6.91597 9.09177 5 8 5C6.90823 5 6.23652 6.91597 4.89309 10.7479L2 19M4.5 12H11.5" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="1.5"/><path d="M21.9692 13.9392V18.4392M21.9692 13.9392C22.0164 13.1161 22.0182 12.4891 21.9194 11.9773C21.6864 10.7709 20.4258 10.0439 19.206 9.89599C18.0385 9.75447 17.1015 10.055 16.1535 11.4363M21.9692 13.9392L19.1256 13.9392C18.6887 13.9392 18.2481 13.9603 17.8272 14.0773C15.2545 14.7925 15.4431 18.4003 18.0233 18.845C18.3099 18.8944 18.6025 18.9156 18.8927 18.9026C19.5703 18.8724 20.1955 18.545 20.7321 18.1301C21.3605 17.644 21.9692 16.9655 21.9692 15.9392V13.9392Z" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="1.5"/>',
    image: '<circle cx="7.5" cy="7.5" r="1.5" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="1.5"/><path d="M2.5 12C2.5 7.52166 2.5 5.28249 3.89124 3.89124C5.28249 2.5 7.52166 2.5 12 2.5C16.4783 2.5 18.7175 2.5 20.1088 3.89124C21.5 5.28249 21.5 7.52166 21.5 12C21.5 16.4783 21.5 18.7175 20.1088 20.1088C18.7175 21.5 16.4783 21.5 12 21.5C7.52166 21.5 5.28249 21.5 3.89124 20.1088C2.5 18.7175 2.5 16.4783 2.5 12Z" stroke="currentColor" stroke-width="1.5"/><path d="M5 21C9.37246 15.775 14.2741 8.88406 21.4975 13.5424" stroke="currentColor" stroke-width="1.5"/>',
    video: '<path d="M2 11C2 7.70017 2 6.05025 3.02513 5.02513C4.05025 4 5.70017 4 9 4H10C13.2998 4 14.9497 4 15.9749 5.02513C17 6.05025 17 7.70017 17 11V13C17 16.2998 17 17.9497 15.9749 18.9749C14.9497 20 13.2998 20 10 20H9C5.70017 20 4.05025 20 3.02513 18.9749C2 17.9497 2 16.2998 2 13V11Z" stroke="currentColor" stroke-width="1.5"/><path d="M17 8.90585L17.1259 8.80196C19.2417 7.05623 20.2996 6.18336 21.1498 6.60482C22 7.02628 22 8.42355 22 11.2181V12.7819C22 15.5765 22 16.9737 21.1498 17.3952C20.2996 17.8166 19.2417 16.9438 17.1259 15.198L17 15.0941" stroke="currentColor" stroke-linecap="round" stroke-width="1.5"/><circle cx="11.5" cy="9.5" r="1.5" stroke="currentColor" stroke-width="1.5"/>',
    button: '<path d="M12.0033 19.4056L9.88486 13.3197L9.88485 13.3197C9.08816 11.031 8.68981 9.88664 9.28857 9.28834C9.88733 8.69005 11.0326 9.08809 13.3231 9.88417L19.401 11.9966C20.6716 12.4382 21.3069 12.659 21.4441 13.0867C21.4819 13.2045 21.4949 13.329 21.4824 13.4521C21.4369 13.8989 20.8612 14.2464 19.7097 14.9415C18.9714 15.3872 18.6023 15.61 18.5039 15.9462C18.476 16.0414 18.4641 16.1405 18.4686 16.2396C18.4845 16.5896 18.7902 16.8935 19.4018 17.5012L21.4116 19.4988L21.4117 19.4988C21.7125 19.7979 21.863 19.9474 21.932 20.1147C22.0223 20.3335 22.0227 20.5792 21.9329 20.7983C21.8644 20.9657 21.7143 21.1157 21.4142 21.4155L21.4142 21.4156C21.1148 21.7147 20.9652 21.8642 20.7979 21.9328C20.5791 22.0224 20.3337 22.0224 20.1149 21.9328C19.9476 21.8642 19.7979 21.7147 19.4986 21.4156L19.4986 21.4155L17.4812 19.3998L17.4812 19.3998C16.8797 18.7987 16.5789 18.4982 16.2338 18.4802C16.1293 18.4747 16.0247 18.4875 15.9246 18.5179C15.594 18.6185 15.3745 18.9825 14.9355 19.7106L14.9355 19.7106C14.2491 20.8492 13.9059 21.4185 13.4653 21.4686C13.3353 21.4833 13.2037 21.4696 13.0796 21.4284C12.6588 21.2887 12.4403 20.661 12.0033 19.4056Z" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="1.5"/><path d="M10.8576 7.08329C11.0714 7.43808 11.5323 7.55239 11.8871 7.33861C12.2419 7.12483 12.3562 6.66392 12.1424 6.30913L10.8576 7.08329ZM6.30914 12.1424C6.66392 12.3562 7.12483 12.2419 7.33861 11.8871C7.55239 11.5323 7.43808 11.0714 7.08329 10.8576L6.30914 12.1424ZM5.75 8.5C5.75 6.98122 6.98123 5.75 8.5 5.75V4.25C6.15281 4.25 4.25 6.15279 4.25 8.5H5.75ZM8.5 5.75C9.49944 5.75 10.3752 6.28272 10.8576 7.08329L12.1424 6.30913C11.3999 5.07687 10.0469 4.25 8.5 4.25V5.75ZM7.08329 10.8576C6.28272 10.3752 5.75 9.49945 5.75 8.5H4.25C4.25 10.0469 5.07688 11.3999 6.30914 12.1424L7.08329 10.8576Z" fill="currentColor"/><path d="M14.2515 8.13498C14.2778 8.54836 14.6342 8.86216 15.0476 8.83587C15.461 8.80958 15.7748 8.45316 15.7485 8.03979L14.2515 8.13498ZM8.04118 15.7485C8.45457 15.7747 8.81093 15.4608 8.83714 15.0475C8.86335 14.6341 8.54948 14.2777 8.1361 14.2515L8.04118 15.7485ZM2.75 8.50661C2.75 5.32733 5.32736 2.75 8.50664 2.75V1.25C4.49895 1.25 1.25 4.49889 1.25 8.50661H2.75ZM8.50664 2.75C11.561 2.75 14.0604 5.12926 14.2515 8.13498L15.7485 8.03979C15.5074 4.24925 12.3576 1.25 8.50664 1.25V2.75ZM8.1361 14.2515C5.12986 14.0609 2.75 11.5614 2.75 8.50661H1.25C1.25 12.358 4.25002 15.5081 8.04118 15.7485L8.1361 14.2515Z" fill="currentColor"/>',
    link: '<path d="M9.14339 10.691L9.35031 10.4841C11.329 8.50532 14.5372 8.50532 16.5159 10.4841C18.4947 12.4628 18.4947 15.671 16.5159 17.6497L13.6497 20.5159C11.671 22.4947 8.46279 22.4947 6.48405 20.5159C4.50532 18.5372 4.50532 15.329 6.48405 13.3503L6.9484 12.886" stroke="currentColor" stroke-linecap="round" stroke-width="1.5"/><path d="M17.0516 11.114L17.5159 10.6497C19.4947 8.67095 19.4947 5.46279 17.5159 3.48405C15.5372 1.50532 12.329 1.50532 10.3503 3.48405L7.48405 6.35031C5.50532 8.32904 5.50532 11.5372 7.48405 13.5159C9.46279 15.4947 12.671 15.4947 14.6497 13.5159L14.8566 13.309" stroke="currentColor" stroke-linecap="round" stroke-width="1.5"/>',
    list: '<path d="M8 5.5L20 5.5" stroke="currentColor" stroke-linecap="round" stroke-width="1.5"/><path d="M8 12.5L20 12.5" stroke="currentColor" stroke-linecap="round" stroke-width="1.5"/><path d="M8 19.5L20 19.5" stroke="currentColor" stroke-linecap="round" stroke-width="1.5"/><path d="M4.375 5.5H4.25M4.5 5.5C4.5 5.63807 4.38807 5.75 4.25 5.75C4.11193 5.75 4 5.63807 4 5.5C4 5.36193 4.11193 5.25 4.25 5.25C4.38807 5.25 4.5 5.36193 4.5 5.5Z" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="1.5"/><path d="M4.375 12.5H4.25M4.5 12.5C4.5 12.6381 4.38807 12.75 4.25 12.75C4.11193 12.75 4 12.6381 4 12.5C4 12.3619 4.11193 12.25 4.25 12.25C4.38807 12.25 4.5 12.3619 4.5 12.5Z" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="1.5"/><path d="M4.375 19.5H4.25M4.5 19.5C4.5 19.6381 4.38807 19.75 4.25 19.75C4.11193 19.75 4 19.6381 4 19.5C4 19.3619 4.11193 19.25 4.25 19.25C4.38807 19.25 4.5 19.3619 4.5 19.5Z" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="1.5"/>',
    menu: '<path d="M4 5L20 5" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="1.5"/><path d="M4 12L20 12" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="1.5"/><path d="M4 19L20 19" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="1.5"/>', icon: '<path d="M22 12C22 6.47715 17.5228 2 12 2C6.47715 2 2 6.47715 2 12C2 17.5228 6.47715 22 12 22C17.5228 22 22 17.5228 22 12Z" stroke="currentColor" stroke-width="1.5"/><path d="M12.8638 7.72209L13.7437 9.49644C13.8637 9.74344 14.1837 9.98035 14.4536 10.0257L16.0485 10.2929C17.0684 10.4643 17.3083 11.2103 16.5734 11.9462L15.3335 13.1964C15.1236 13.4081 15.0086 13.8164 15.0736 14.1087L15.4285 15.6562C15.7085 16.8812 15.0636 17.355 13.9887 16.7148L12.4939 15.8226C12.2239 15.6613 11.7789 15.6613 11.504 15.8226L10.0091 16.7148C8.93925 17.355 8.28932 16.8761 8.56929 15.6562L8.92425 14.1087C8.98925 13.8164 8.87426 13.4081 8.66428 13.1964L7.42442 11.9462C6.6945 11.2103 6.92947 10.4643 7.94936 10.2929L9.54419 10.0257C9.80916 9.98035 10.1291 9.74344 10.2491 9.49644L11.129 7.72209C11.609 6.7593 12.3889 6.7593 12.8638 7.72209Z" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="1.5"/>',
    form: '<path d="M13 3.5H11C7.70017 3.5 6.05025 3.5 5.02513 4.52513C4 5.55025 4 7.20017 4 10.5V15C4 18.2998 4 19.9497 5.02513 20.9749C6.05025 22 7.70017 22 11 22H14L20 16V10.5C20 7.20017 20 5.55025 18.9749 4.52513C17.9497 3.5 16.2998 3.5 13 3.5Z" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="1.5"/><path d="M8 14H11.5M8 10H16" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="1.5"/><path d="M20 16C17.1716 16 15.7574 16 14.8787 16.8787C14 17.7574 14 19.1716 14 22" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="1.5"/><path d="M16.5 2V5M7.5 2V5M12 2V5" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="1.5"/>',
    content: '<path d="M3 12C3 7.75736 3 5.63604 4.31802 4.31802C5.63604 3 7.75736 3 12 3C16.2426 3 18.364 3 19.682 4.31802C21 5.63604 21 7.75736 21 12C21 16.2426 21 18.364 19.682 19.682C18.364 21 16.2426 21 12 21C7.75736 21 5.63604 21 4.31802 19.682C3 18.364 3 16.2426 3 12Z" stroke="currentColor" stroke-width="1.5"/><path d="M3 12H21" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="1.5"/><path d="M11 7.5L17 7.5" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="1.5"/><path d="M7.125 7.5H7M7.25 7.5C7.25 7.63807 7.13807 7.75 7 7.75C6.86193 7.75 6.75 7.63807 6.75 7.5C6.75 7.36193 6.86193 7.25 7 7.25C7.13807 7.25 7.25 7.36193 7.25 7.5Z" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="1.5"/><path d="M11 16.5L17 16.5" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="1.5"/><path d="M7.125 16.5H7M7.25 16.5C7.25 16.6381 7.13807 16.75 7 16.75C6.86193 16.75 6.75 16.6381 6.75 16.5C6.75 16.3619 6.86193 16.25 7 16.25C7.13807 16.25 7.25 16.3619 7.25 16.5Z" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="1.5"/>',
    eye: '<path d="M21.544 11.045C21.848 11.4713 22 11.6845 22 12C22 12.3155 21.848 12.5287 21.544 12.955C20.1779 14.8706 16.6892 19 12 19C7.31078 19 3.8221 14.8706 2.45604 12.955C2.15201 12.5287 2 12.3155 2 12C2 11.6845 2.15201 11.4713 2.45604 11.045C3.8221 9.12944 7.31078 5 12 5C16.6892 5 20.1779 9.12944 21.544 11.045Z" stroke="currentColor" stroke-width="1.5"/><path d="M15 12C15 10.3431 13.6569 9 12 9C10.3431 9 9 10.3431 9 12C9 13.6569 10.3431 15 12 15C13.6569 15 15 13.6569 15 12Z" stroke="currentColor" stroke-width="1.5"/>',
    eyeoff: '<path d="M19.439 15.439C20.3636 14.5212 21.0775 13.6091 21.544 12.955C21.848 12.5287 22 12.3155 22 12C22 11.6845 21.848 11.4713 21.544 11.045C20.1779 9.12944 16.6892 5 12 5C11.0922 5 10.2294 5.15476 9.41827 5.41827M6.74742 6.74742C4.73118 8.1072 3.24215 9.94266 2.45604 11.045C2.15201 11.4713 2 11.6845 2 12C2 12.3155 2.15201 12.5287 2.45604 12.955C3.8221 14.8706 7.31078 19 12 19C13.9908 19 15.7651 18.2557 17.2526 17.2526" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="1.5"/><path d="M9.85786 10C9.32783 10.53 9 11.2623 9 12.0711C9 13.6887 10.3113 15 11.9289 15C12.7377 15 13.47 14.6722 14 14.1421" stroke="currentColor" stroke-linecap="round" stroke-width="1.5"/><path d="M3 3L21 21" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="1.5"/>',
    up: '<path d="M17.9998 15C17.9998 15 13.5809 9.00001 11.9998 9C10.4187 8.99999 5.99985 15 5.99985 15" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="1.5"/>', down: '<path d="M18 9.00005C18 9.00005 13.5811 15 12 15C10.4188 15 6 9 6 9" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="1.5"/>',
    dup: '<path d="M7.5 14.5C7.5 11.2002 7.5 9.55025 8.52513 8.52513C9.55025 7.5 11.2002 7.5 14.5 7.5C17.7998 7.5 19.4497 7.5 20.4749 8.52513C21.5 9.55025 21.5 11.2002 21.5 14.5C21.5 17.7998 21.5 19.4497 20.4749 20.4749C19.4497 21.5 17.7998 21.5 14.5 21.5C11.2002 21.5 9.55025 21.5 8.52513 20.4749C7.5 19.4497 7.5 17.7998 7.5 14.5Z" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="1.5"/><path d="M7.5 16.5C6.10355 16.5 5.40533 16.5 4.84402 16.3036C3.83866 15.9518 3.0482 15.1613 2.69641 14.156C2.5 13.5947 2.5 12.8964 2.5 11.5V9.5C2.5 6.20017 2.5 4.55025 3.52513 3.52513C4.55025 2.5 6.20017 2.5 9.5 2.5H11.5C12.8964 2.5 13.5947 2.5 14.156 2.69641C15.1613 3.0482 15.9518 3.83866 16.3036 4.84402C16.5 5.40533 16.5 6.10355 16.5 7.5" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="1.5"/>',
    del: '<path d="M19.5 5.5L18.8803 15.5251C18.7219 18.0864 18.6428 19.3671 18.0008 20.2879C17.6833 20.7431 17.2747 21.1273 16.8007 21.416C15.8421 22 14.559 22 11.9927 22C9.42312 22 8.1383 22 7.17905 21.4149C6.7048 21.1257 6.296 20.7408 5.97868 20.2848C5.33688 19.3626 5.25945 18.0801 5.10461 15.5152L4.5 5.5" stroke="currentColor" stroke-linecap="round" stroke-width="1.5"/><path d="M3 5.5H21M16.0557 5.5L15.3731 4.09173C14.9196 3.15626 14.6928 2.68852 14.3017 2.39681C14.215 2.3321 14.1231 2.27454 14.027 2.2247C13.5939 2 13.0741 2 12.0345 2C10.9688 2 10.436 2 9.99568 2.23412C9.8981 2.28601 9.80498 2.3459 9.71729 2.41317C9.32164 2.7167 9.10063 3.20155 8.65861 4.17126L8.05292 5.5" stroke="currentColor" stroke-linecap="round" stroke-width="1.5"/><path d="M9.5 16.5L9.5 10.5" stroke="currentColor" stroke-linecap="round" stroke-width="1.5"/><path d="M14.5 16.5L14.5 10.5" stroke="currentColor" stroke-linecap="round" stroke-width="1.5"/>',
  };
  const ico = (k, sz) => `<svg viewBox="0 0 24 24" width="${sz || 14}" height="${sz || 14}" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${LIC[k] || LIC.group}</svg>`;
  const human = (s) => String(s || "").replace(/[-_]+/g, " ").replace(/\b\w/, (c) => c.toUpperCase());
  function kids(el) {
    // collapse wrappers that hold just one thing, so the tree shows what people see, not the scaffolding
    const out = [];
    if (el.hasAttribute && el.hasAttribute("data-gs-ticker")) { const tr = el.querySelector(":scope > .gs-mq-track"); if (tr) el = tr; }   // a ticker shows its items, not its inner track
    let tail = null;                                                  // a slider: its slides, then its arrows and dots
    if (el.hasAttribute && el.hasAttribute("data-gs-slider")) { const tr = el.querySelector(":scope > .gs-sl-track"); if (tr) { tail = el.querySelector(":scope > .gs-sl-nav"); el = tr; } }
    for (const c of tail ? [...el.children, tail] : el.children) {
      if (SKIPT.has(c.tagName) || c.id === "gs-ed-style" || (c.id || "").startsWith("gs-ed-")) continue;
      if (c.hasAttribute("data-gs-ed-clone") || c.hasAttribute("data-gs-mq-copy")) continue;      // Play / live-loop copies are never layers
      if (blank(c)) continue;          // an empty box nobody can see (imported sites' spacers): not a layer
      if (srOnly(c)) continue;         // a "Skip to content" link for screen readers: invisible on the page, so not a layer (2026-10-31)
      let x = c;
      while (!isLeaf(x) && !x.hasAttribute("data-gs-section") && !x.hasAttribute("data-gs-generated") && !SECT.test(x.tagName)
             && !x.hasAttribute("data-gs-ticker") && !x.hasAttribute("data-gs-slider") && !x.hasAttribute("data-gs-faq") && !x.hasAttribute("data-gs-block") && x.tagName !== "FORM"
             && !x.hasAttribute("data-gs-stack")     // a Stack is always its own layer, even holding one item (2026-11-09)
             && !x.hasAttribute("data-gs-part")      // so is a component (2026-11-11: deleting the logo's words left only its
                                                      // icon, Layers skipped the one-thing box and the Logo component seemed deleted)
             && x.children.length === 1 && !directText(x) && !SKIPT.has(x.children[0].tagName) && !boxy(x)) x = x.children[0];
      out.push(x);
    }
    return out;
  }
  // shown only to screen readers / keyboard users: the usual classes, or clipped to 1px off-screen
  const srOnly = (el) => {
    if (el.matches(".sr-only, .visually-hidden, .screen-reader-text, .skip-link, .skip-to-content, a.skip")) return true;
    // a layer hidden with its eye is 0×0 too: it stays in Layers, faded, so it can be shown again (2026-11-10: hiding
    // the hero's app window — absolute, overflow hidden — made its row vanish)
    if (el.hasAttribute("hidden")) return false;
    try { const c = doc.defaultView.getComputedStyle(el), r = el.getBoundingClientRect();
      return c.position === "absolute" && r.width <= 2 && r.height <= 2 && (c.clip !== "auto" || c.clipPath !== "none" || c.overflow === "hidden"); } catch (x) { return false; }
  };
  const directText = (el) => [...el.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim());
  // 2026-10-27 (Framer imports showed blank layers): an empty div/span with no fill, picture, border or shadow is
  // layout scaffolding, so Layers leaves it out (it stays on the page, the layout never changes)
  function blank(el) {
    if (el.children.length || el.textContent.trim() || !/^(DIV|SPAN)$/.test(el.tagName) || el.hasAttribute("data-gs-section")) return false;
    try {
      const cs = doc.defaultView.getComputedStyle(el);
      const fill = !/rgba\(\d+,\s*\d+,\s*\d+,\s*0\)|transparent/.test(cs.backgroundColor) || cs.backgroundImage !== "none";
      const line = ["Top", "Right", "Bottom", "Left"].some((d) => parseFloat(cs["border" + d + "Width"]) > 0 && cs["border" + d + "Style"] !== "none");
      return !fill && !line && cs.boxShadow === "none" && cs.outlineStyle === "none" && !decorated(el);
    } catch (e) { return false; }
  }
  // a wrapper people can SEE (2026-10-26: an icon's tile behind it couldn't be picked or found in Layers): it
  // has its own fill, border, shadow or padding, so it is a thing of its own, never folded into what it holds
  function boxy(el) {
    try {
      const cs = (el.ownerDocument.defaultView || window).getComputedStyle(el);
      const clear = (c) => !c || c === "transparent" || /rgba\([^)]*,\s*0\)$/.test(c);
      if (!clear(cs.backgroundColor) || (cs.backgroundImage && cs.backgroundImage !== "none")) return true;
      if (["Top", "Right", "Bottom", "Left"].some((k) => parseFloat(cs["border" + k + "Width"]) > 0 && cs["border" + k + "Style"] !== "none")) return true;
      if (cs.boxShadow && cs.boxShadow !== "none") return true;
      if (decorated(el)) return true;                  // a dot, pattern or line drawn on it (Decorations) is something to see
    } catch (e) {}
    return false;
  }
  // a ::before / ::after that draws something: a wrapper or an empty box with one is never folded away or left out of
  // Layers, so its Decorations can be reached (2026-11-10)
  function decorated(el) {
    try { const w = el.ownerDocument.defaultView;
      return ["::before", "::after"].some((p) => { const c = w.getComputedStyle(el, p);
        return c && c.content !== "none" && c.content !== "normal" && ((c.backgroundImage && c.backgroundImage !== "none") || !/^(transparent|rgba\([^)]*,\s*0\))$/.test(c.backgroundColor) ||
          (parseFloat(c.borderTopWidth) > 0 && c.borderTopStyle !== "none") || (c.boxShadow && c.boxShadow !== "none")); }); } catch (e) { return false; }
  }
  const KINDS = [[/hero|banner|masthead|^intro|top-?fold/, "Hero Area"], [/testimon|review|quote|feedback/, "Reviews"], [/faq|question|accordion/, "FAQ"],
    [/pric|plan|package|tier/, "Pricing"], [/\bcta\b|call-?to-?action|get-?started|signup|book-?now/, "Call to Action"], [/contact|enquir|booking|reserve/, "Contact"],
    [/feature|benefit|why|advantage|value/, "Benefits"], [/service|offer|what-?we/, "Services"], [/team|people|staff|founder/, "Team"],
    [/gallery|portfolio|work|project|case/, "Gallery"], [/logo|client|partner|trusted|press/, "Logos"], [/stat|number|metric|count/, "Stats"],
    [/process|step|how-?it|journey/, "How It Works"], [/about|story|mission|intro/, "About"], [/blog|post|news|journal|article/, "Blog"],
    [/newsletter|subscribe/, "Newsletter"], [/map|visit|location|find-?us|where/, "Location"], [/product|showcase|demo|app/, "Product"],
    [/compare|versus|\bvs\b/, "Comparison"], [/event|class|schedule|session/, "Events"], [/menu-?(list|items)|dishes/, "Menu"]];
  function sectionKind(el, isFirst) {
    const t = el.tagName;
    if (t === "HEADER") return "Header"; if (t === "FOOTER") return "Footer";
    if (window.GSBlocks && GSBlocks.typeOf(el)) return (el.getAttribute("data-gs-name") || "").trim().slice(0, 40) || GSBlocks[GSBlocks.typeOf(el)].label;   // a block between sections: "Ticker"
    if (el.hasAttribute("data-gs-ticker")) return (el.getAttribute("data-gs-name") || "Ticker").trim().slice(0, 40);
    if (el.hasAttribute("data-gs-slider")) return (el.getAttribute("data-gs-name") || "Slider").trim().slice(0, 40);
    if (el.hasAttribute("data-gs-faq")) return (el.getAttribute("data-gs-name") || "FAQ").trim().slice(0, 40);
    if (el.tagName === "FORM") return (el.getAttribute("data-gs-form-name") || "Form").trim().slice(0, 40);
    const key = [el.getAttribute("data-gs-section"), el.id, el.getAttribute("class"), el.getAttribute("aria-label")].join(" ").toLowerCase();
    if (/footer/.test(key)) return "Footer"; if (/(^|\s)(header|nav|site-?head|topbar)/.test(key)) return "Header";
    for (const [rx, nm] of KINDS) if (rx.test(key)) return nm;
    // no label: read the content
    const txt = el.textContent || "", imgs = el.querySelectorAll("img").length, words = txt.trim().split(/\s+/).length;
    if (isFirst) return "Hero Area";
    if (el.querySelector("details, summary, [aria-expanded]")) return "FAQ";
    if (el.querySelectorAll("blockquote").length >= 2 || /★|⭐/.test(txt)) return "Reviews";
    if ((txt.match(/[£$€]\s?\d/g) || []).length >= 2) return "Pricing";
    if (el.querySelector("input[type=email]") && words < 80) return "Newsletter";
    if (el.querySelector("form, input, textarea")) return "Contact";
    if (imgs >= 6 && words < 80) return imgs >= 8 && el.querySelectorAll("img[width], img").length && words < 30 ? "Logos" : "Gallery";
    if ((txt.match(/\b\d+(\.\d+)?\s?(%|\+|k|m|x|min)\b/gi) || []).length >= 3 && words < 120) return "Stats";
    if (el.querySelector("ol") || /\b0?1\b[\s\S]*\b0?2\b[\s\S]*\b0?3\b/.test(txt.slice(0, 600)) && words < 250) return "How It Works";
    if (words < 45 && el.querySelector("a, button")) return "Call to Action";
    if (el.querySelectorAll("h3, h4").length >= 3) return "Benefits";
    const h = el.querySelector("h1,h2,h3");
    return h ? human(h.textContent.trim().split(/\s+/).slice(0, 3).join(" ").replace(/[,.:;!?]+$/, "")) : "Section";
  }
  let secNames = new Map(), secKind = new WeakMap();
  function nameSections(list) {
    // each top section gets a clear name, decided once per page load (moving it doesn't rename it);
    // repeats are numbered (Gallery, Gallery 2)
    secNames = new Map(); const seen = {};
    const firstContent = list.find((x) => !/^(HEADER|NAV)$/.test(x.tagName) && !/header|nav/i.test(x.getAttribute("data-gs-section") || x.className || ""));
    list.forEach((el) => {
      if (!secKind.has(el)) secKind.set(el, sectionKind(el, el === firstContent && !E.namedOnce));
      const base = secKind.get(el);
      seen[base] = (seen[base] || 0) + 1;
      secNames.set(el, seen[base] > 1 ? `${base} ${seen[base]}` : base);
    });
    E.namedOnce = true;
  }
  const LAYER_WORDS = /^(hero|card|cards|header|footer|title|heading|headline|copy|text|body|media|image|images|photo|photos|gallery|grid|list|stats?|price|pricing|plans?|features?|steps?|team|members?|quotes?|reviews?|testimonials?|cta|faq|logos?|badges?|form|contact|about|services?|intro|content|actions|buttons?|meta|eyebrow|panel|banner|chart|wave|sidebar|menu|social|links?|tags?|labels?|icons?|avatar|author|date|caption|notes?|summary|details|cover|tabs?|timeline|map|video|player|bars?|progress|table|columns?|split|box|tiles?|posts?|article|news|blog|events?|projects?|clients?|partners?|numbers?|counter|highlights?|benefits?|process|kicker|lead|subtitle|description|marquee|ticker|slider|carousel|footnote|signup|newsletter|search|filters?|cart|product|products|shop|checkout|booking|schedule|hours|location|address|phone|email|legal|copyright|brand|wordmark)$/;
  function info(el, depth) {
    // a readable class name only: skip motion/utility ones (v-in, reveal, js-…, short codes)
    const t = el.tagName, cls = (el.getAttribute("class") || "").split(/\s+/).find((c) => c.length > 3 && !/^(v-|is-|js-|has-|u-|mi-|reveal|anim|motion|fade|in-view|wrap$|container$|inner$)/i.test(c)
      // platform and machine-made names read as nothing (2026-10-27: Framer imports showed "Framer 1kn07pu")
      && !/^(framer|ssr|wf|w|css|sc|jsx|svelte|elementor|wp|sqs|wix|comp|chakra|mui|tw|astro|ember|ng|vue|data|x)[-_]/i.test(c) && !/\d/.test(c)) || "";
    if (depth === 0 || el.hasAttribute("data-gs-section")) {
      const nm = secNames.get(el) || sectionKind(el, false), h = el.querySelector("h1,h2,h3");
      return { k: nm === "Header" ? "header" : nm === "Footer" ? "footer" : "section", name: nm, title: h ? h.textContent.trim().replace(/\s+/g, " ") : "" };
    }
    // 2026-10-31: hovering one should say it is a CMS item, which collection it comes from and how to edit it
    if (el.hasAttribute("data-gs-generated")) { const [cn, sl] = el.getAttribute("data-gs-generated").split(":"), it_ = ((E.cms[cn] || {}).items || []).find((x) => x.slug === sl);
      return { k: "content", name: "CMS item · " + (it_ && (it_.title || it_.name) ? String(it_.title || it_.name).slice(0, 40) : human(sl)), tip: cmsOn() ? `CMS item from the "${(E.cms[cn] || {}).label || human(cn)}" collection. Change anything inside it and every item follows; words tied to a field stay this item's own. Right-click → Edit in CMS for its content.` : `CMS item from the "${human(cn)}" collection. Double-click its text to edit it here, or right-click → Edit in CMS.` }; }
    if (el.hasAttribute("data-gs-collection")) { const cn = el.getAttribute("data-gs-collection"), lb = (E.cms[cn] || {}).label || human(cn);
      return { k: "content", name: (el.getAttribute("data-gs-name") || "").trim().slice(0, 40) || "CMS list · " + lb, tip: cmsOn() ? `Shows the "${lb}" CMS collection. Pick it to choose the collection, order, filter and how many show.` : `Shows every item of the "${lb}" CMS collection. Add, remove or reorder items in the CMS.` }; }
    // a smart block (gsblocks.js) reads by its kind, with its words; a design's own text-on-a-curve ticker is named the same
    if (window.GSBlocks && GSBlocks.typeOf(el)) { const c = GSBlocks.cfgOf(el); return { k: "block", name: (el.getAttribute("data-gs-name") || "").trim().slice(0, 40) || GSBlocks[GSBlocks.typeOf(el)].label, tip: Array.isArray(c.items) && c.items.length ? "Words: " + c.items.join(" · ") : "" }; }   // a block reads by its name (2026-11-07: "it should say Ticker")
    if (window.GSBlocks && (t === "SVG" || t === "svg") && GSBlocks.ticker.findSvg(el)) return { k: "block", name: "Ticker", snip: "not editable yet" };
    if (el.hasAttribute("data-gs-ticker")) return { k: "block", name: (el.getAttribute("data-gs-name") || "Ticker").trim().slice(0, 40) };   // an item ticker (gsticker.js)
    if (el.classList && el.classList.contains("gs-mq-track") && el.parentElement && el.parentElement.hasAttribute("data-gs-ticker")) return { k: "group", name: "Items" };
    if (el.hasAttribute("data-gs-slider")) return { k: "block", name: (el.getAttribute("data-gs-name") || "Slider").trim().slice(0, 40) };   // a slider (gsslider.js)
    if (el.parentElement && el.parentElement.classList.contains("gs-sl-track") && el.parentElement.parentElement && el.parentElement.parentElement.hasAttribute("data-gs-slider")) { const i = [...el.parentElement.children].indexOf(el) + 1; return { k: "group", name: "Slide " + i }; }
    if (el.classList && el.classList.contains("gs-sl-nav")) return { k: "group", name: "Arrows and dots" };
    if (el.hasAttribute("data-gs-faq")) return { k: "block", name: (el.getAttribute("data-gs-name") || "FAQ").trim().slice(0, 40) };   // a FAQ (gsfaq.js)
    if (el.tagName === "DETAILS" && el.parentElement && el.parentElement.hasAttribute("data-gs-faq")) { const q = el.querySelector(":scope > summary"); return { k: "group", name: "Question " + ([...el.parentElement.querySelectorAll(":scope > details")].indexOf(el) + 1), tip: q ? q.textContent.trim().slice(0, 80) : "" }; }
    if (el.classList && el.classList.contains("gs-faq-a") && el.closest("[data-gs-faq]")) return { k: "group", name: "Answer" };
    if (el.hasAttribute("data-gs-magic")) return { k: "block", name: (el.getAttribute("data-gs-name") || "New part") + " · building", tip: "The AI is building what you asked for here." };
    if (el.hasAttribute("data-gs-group")) return { k: "group", name: (el.getAttribute("data-gs-name") || "Group").trim().slice(0, 40), tip: "A group keeps its items exactly where they are. Change its layout to make it a stack." };
    if (el.hasAttribute("data-gs-embed")) return { k: "video", name: (el.getAttribute("data-gs-name") || "Embed code").trim().slice(0, 40), snip: el.getAttribute("data-title") || "" };   // Embed code: one layer
    if (el.hasAttribute("data-gs-booking")) return { k: "video", name: (el.getAttribute("data-gs-name") || "Booking calendar").trim().slice(0, 40), snip: el.getAttribute("data-url") ? el.getAttribute("data-url").replace(/^https:\/\//, "") : "" };   // Booking calendar: one layer
    if (el.hasAttribute("data-gs-video")) return { k: "video", name: (el.getAttribute("data-gs-name") || "Video").trim().slice(0, 40), snip: el.getAttribute("data-title") || "" };   // the ready Video block: one layer
    if (el.hasAttribute("data-gs-shape")) return { k: "shape", name: ({ rect: "Rectangle", circle: "Circle", line: "Line" })[el.getAttribute("data-gs-shape")] || "Shape" };
    if (/^H[1-6]$/.test(t)) return { k: "heading", name: "Heading " + t[1], snip: el.textContent };
    if (t === "IMG" || t === "PICTURE" || t === "VIDEO") return { k: t === "VIDEO" ? "video" : "image", name: t === "VIDEO" ? "Video" : "Image", snip: (el.querySelector && el.querySelector("img") || el).getAttribute("alt") };
    if (t === "BUTTON" || (t === "A" && /btn|button|cta/i.test(el.className))) return { k: "button", name: "Button", snip: el.textContent };
    if (t === "A") return { k: "link", name: "Link", snip: el.textContent || el.getAttribute("aria-label") };
    if (t === "UL" || t === "OL") return { k: "list", name: "List" };
    if (t === "SVG" || t === "svg") return { k: "icon", name: "Icon" };
    if (iconBox(el)) return [...el.children].some((k) => /^(svg|img)$/i.test(k.tagName)) ? { k: "icon", name: "Icon box" } : { k: "shape", name: "Shape" };
    if (shapeLike(el) && drawnBy(el) && /rgba\(\d+,\s*\d+,\s*\d+,\s*0\)|transparent/.test(doc.defaultView.getComputedStyle(el).backgroundColor)) return { k: "icon", name: "Icon" };   // drawn by its ::before / ::after
    if (shapeLike(el)) { const cs_ = doc.defaultView.getComputedStyle(el), r_ = el.getBoundingClientRect();     // a dot, a bar, a ring (2026-11-11)
      return { k: "shape", name: Math.abs(r_.width - r_.height) < 2 && parseFloat(cs_.borderTopLeftRadius) >= r_.width / 2 - 1 ? "Dot" : r_.height <= 4 || r_.width <= 4 ? "Line" : "Shape" }; }
    // a tile, badge or circle that only holds an icon or a small picture (no words)
    if (!el.textContent.trim() && el.children.length === 1 && /^(svg|SVG|IMG|I)$/.test(el.children[0].tagName)) return { k: "icon", name: el.children[0].tagName === "IMG" ? "Picture box" : "Icon box" };
    if (t === "FORM") return { k: "form", name: (el.getAttribute("data-gs-form-name") || el.getAttribute("data-gs-name") || "Form").trim().slice(0, 40) };
    if (el.hasAttribute("data-gs-step") && el.parentElement && el.parentElement.tagName === "FORM") { const lg = el.querySelector(":scope > legend"); return { k: "group", name: (el.getAttribute("data-gs-name") || "Step") + (lg && lg.textContent.trim() ? " · " + lg.textContent.trim().slice(0, 30) : "") }; }
    if (t === "INPUT" || t === "TEXTAREA" || t === "SELECT") return { k: "form", name: "Field", snip: el.getAttribute("name") || "" };
    if (partHost(el)) return { k: "text", name: partLook(el) || "Styled words", snip: el.textContent };
    if (t === "P" || t === "SPAN" || t === "LI" || t === "BLOCKQUOTE" || t === "LABEL" || (directText(el) && !el.children.length)) return { k: "text", name: t === "LI" ? "Item" : "Text", snip: el.textContent };
    if (t === "NAV") return { k: "menu", name: "Menu" };
    if (!el.children.length && !el.textContent.trim() && /^(DIV|SPAN)$/.test(t)) return { k: "group", name: "Shape" };
    // the designer's own layer name from the original site (Framer's data-framer-name, or one the AI gave: data-gs-name),
    // never its state names (Desktop / Variant 2), so Layers reads "Feature Card 03", not "Stack" (2026-10-28)
    const given = (el.getAttribute("data-gs-name") || el.getAttribute("data-framer-name") || "").trim();
    const named = given && given.length <= 40 && !/^(desktop|tablet|phone|mobile|variant ?\d*|default|primary|hover|pressed|active|inactive|open|closed|container|wrapper|frame ?\d*|stack ?\d*)$/i.test(given) ? given : "";
    // a code name reads as a name only through its real design words (2026-10-31: "Cb flow outs", "Mk ad", "Shead"):
    // "pricing-card" → Pricing card, "mk-glass-card" → Card, "cb-flow-outs" → what it is (Grid, Row, Stack, Card)
    const fw = cls.toLowerCase().split(/[-_]+/).filter((w) => LAYER_WORDS.test(w)).slice(-2).join(" ");
    const friendly = fw ? fw[0].toUpperCase() + fw.slice(1) : "";
    const twin = cls && el.parentElement && [...el.parentElement.children].some((s) => s !== el && (s.getAttribute("class") || "").split(/\s+/).includes(cls));
    if (/card|tile|item|post|plan|member|quote/i.test(cls)) return { k: "card", name: named || friendly || "Card" };
    let dir = "", grid = false; try { const cs = doc.defaultView.getComputedStyle(el); grid = cs.display.includes("grid"); dir = grid || (cs.display.includes("flex") && !cs.flexDirection.startsWith("column")) ? "row" : "stack"; } catch (e) {}
    if (twin && el.children.length && el.textContent.trim()) return { k: "card", name: named || friendly || "Card" };
    return { k: dir || "group", name: named || friendly || (grid ? "Grid" : dir === "row" ? "Row" : "Stack") };
  }
  let layerEls = [], openSet = new WeakSet(), selEl = null;
  function topSections() {
    // the page's sections in order, even when they sit inside a <main> or a wrapper
    const out = [];
    const sectiony = (x) => x.hasAttribute("data-gs-section") || /^(SECTION|HEADER|FOOTER|ARTICLE|ASIDE|NAV)$/.test(x.tagName);
    const walk = (list) => list.forEach((c) => {
      const inner = c.hasAttribute("data-gs-section") ? [] : kids(c);
      // …also a wrapper that holds marked sections deeper down (imported sites: Framer / Webflow nest them in divs)
      if (c.tagName === "MAIN" || inner.filter(sectiony).length >= 2 || (!sectiony(c) && c.querySelector("[data-gs-section]"))) walk(inner); else out.push(c);
    });
    walk(kids(doc.body));
    return out;
  }
  function fxMark(c) {
    const mine = window.Inspector && Inspector.fxOf ? Inspector.fxOf(c) : null, dz = E.designOf(c), names = [];
    if (mine) names.push(...(window.GSFx ? GSFx.names(mine) : []));
    if (dz && !dz.off) { if (dz.in) names.push("On Appear: " + dz.in + " (design)"); if (dz.loop) names.push("Loop: " + dz.loop + " (design)"); if (dz.hover) names.push("On Hover: " + dz.hover + " (design)"); }
    if (!names.length) return "";
    return `<span class="lfx${mine ? " mine" : ""}" title="${esc(names.join(" · "))}"><svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M4 12c2.5-5 5-5 8 0s5.5 5 8 0"/><path d="M4 17c2.5-5 5-5 8 0"/></svg></span>`;
  }
  function rows(el, depth) {
    const list = depth === 0 ? (stageTops() || topSections()) : (isLeaf(el) ? leafKids(el) : (!cmsOn() && el.hasAttribute("data-gs-generated")) ? [] : kids(el));
    return list.map((c) => {
      // every depth (2026-10-28: a 6-level cap hid deep Framer layers, so a selected pill had no row): only open groups
      // draw their children, so a big imported page stays quick; selecting something opens its whole path (markLayer)
      const open = openSet.has(c), hasKids = c.hasAttribute("data-gs-video") || c.hasAttribute("data-gs-embed") || c.hasAttribute("data-gs-booking") ? false : isLeaf(c) ? leafKids(c).length > 0 : (cmsOn() || !c.hasAttribute("data-gs-generated")) && kids(c).length > 0;
      const i = layerEls.push(c) - 1, inf = info(c, depth), sub = hasKids && open ? rows(c, depth + 1) : "", hid = hiddenHere(c);
      const snip = inf.snip && String(inf.snip).trim() ? String(inf.snip).trim().replace(/\s+/g, " ").slice(0, 48) : "";
      // text-like layers lead with what they say; containers with their name
      const cname_ = c.hasAttribute("data-gs-part") ? ((libOf(c.getAttribute("data-gs-part")) || {}).label || "") : "";   // a component reads by its library name
      const ownName = (c.getAttribute("data-gs-name") || "").trim().slice(0, 40);     // a name they gave it (double-click to rename)
      // components v2: the main copy reads "main", any other copy "copy"; a layer this copy changed has a yellow dot
      const cv2_ = cname_ && window.CompSync && CompSync.isInst(c), cmain_ = cv2_ && CompSync.mainSrc(c), cdot_ = c.hasAttribute("data-gs-ov") && window.CompSync && CompSync.copyOf(c) && !CompSync.mainSrc(CompSync.copyOf(c));
      const stg_ = !!(window.CompSync && CompSync.isStageRoot && CompSync.isStageRoot(c)), sv_ = stg_ ? c.getAttribute("data-gs-ed-sv") : "";   // the component screen: one row per look
      const primary = stg_ ? (sv_ ? ((((libOf(c.getAttribute("data-gs-part")) || {}).variants || []).find((v) => v.id === sv_) || {}).label || sv_) : "Default") : ownName || cname_ || snip || inf.name,
        meta = stg_ ? (sv_ ? "variant" : "main") : cname_ ? (cv2_ ? (cmain_ ? "main" : "copy") : "component") : snip ? inf.name : (hasKids && depth > 0 ? String(kids(c).length) : "");
      const isSec = depth === 0 && !stg_;
      const acts = (isSec ? `<button data-la="up" title="Move up">${ico("up")}</button><button data-la="down" title="Move down">${ico("down")}</button>` : "") +
        `<button data-la="eye" class="eye" title="${hid ? "Show" : "Hide"}">${ico(hid ? "eyeoff" : "eye")}</button>`;
      const comp = c.hasAttribute("data-gs-part") && c.getAttribute("data-gs-part") !== "new" ? (c.hasAttribute("data-gs-own") ? "own" : "comp") : "";
      return `<li class="${hid ? "hid" : ""}${isSec ? " sec" : ""}${comp ? " l" + comp : ""}${cv2_ && !cmain_ ? " lcopy" : ""}"><div class="lrow k-${inf.k}${c === selEl || (window.Multi && Multi.has(c)) ? " sel" : ""}${cdot_ ? " lov" : ""}" data-l="${i}" style="--d:${depth}"${comp === "comp" ? (cv2_ ? (cmain_ ? ' title="Main component: changes here go to every copy"' : ' title="A copy of a component: changes here stay on this copy"') : ' title="Component: shared on every page that uses it"') : comp ? ' title="This page\'s own version of a component"' : cdot_ ? ' title="Changed in this copy"' : inf.tip ? ` title="${esc(inf.tip)}"` : ""}>
          <span class="caret${hasKids ? "" : " none"}${open ? " open" : ""}" data-caret="${i}"></span><span class="lic">${comp ? BAR_IC.comp : ico(inf.k)}</span>
          <span class="lname" title="${esc(inf.title ? inf.title + " · " : "")}Double-click to rename">${esc(primary)}</span>${fxMark(c)}${(() => { const t = cmsOn() && (copyOf(c) || doc.documentElement.hasAttribute("data-gs-item-of")) && E.cmsTie(c); return t ? `<span class="lcms" title="Shows the CMS field “${esc(t)}”">${esc(t)}</span>` : ""; })()}${meta ? `<span class="lmeta">${esc(meta)}</span>` : ""}<span class="lacts">${acts}</span></div>
        ${hasKids && open ? `<ul style="--d:${depth}">${sub}</ul>` : ""}</li>`;
    }).join("");
  }
  // ---------- the Components tab: the site's component library, browsed and used without the AI ----------
  // icon buttons on each component card (2026-10-24: "instead of text buttons, use icons"), names in the tooltips
  const CL_IC = {
    add: '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><path d="M12 5v14M5 12h14"/></svg>',
    edit: '<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M14.5 5.5l4 4M4 20l1-4.5L15.8 4.7a1.5 1.5 0 0 1 2.1 0l1.4 1.4a1.5 1.5 0 0 1 0 2.1L8.5 19 4 20Z"/></svg>',
  };
  E.showComponents = async (fresh) => {
    const box = $("complib");
    if (E.live) { box.innerHTML = `<div class="lempty">Your components appear here when your site is ready.</div>`; return; }
    if (fresh !== false && !E.lib.length) await E.loadLib();
    const here = new Set(doc ? [...doc.querySelectorAll("[data-gs-part]")].map((x) => x.getAttribute("data-gs-part")) : []);
    const pv = (n) => `${GS.ws.pbase || GS.ws.base}/p/site/_gs-part/${encodeURIComponent(n)}.html?v=${E.libV || 0}`;
    const pageName = (p) => GS.pgName ? GS.pgName(p) : p;
    // a search box and two columns (2026-10-24); the search keeps its words when the list redraws
    const q0 = E.clQ || "";
    box.innerHTML = `<div class="clhead"><div><b>Components</b><span>${E.lib.length ? E.lib.length + " in this site" : "None yet"}</span></div></div>` +
      (E.lib.length > 1 ? `<label class="clsearch"><svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"><circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/></svg><input id="clQ" type="search" placeholder="Search components" autocomplete="off" spellcheck="false" value="${esc(q0)}"></label><p class="clnone" id="clNone" hidden>No component matches.</p>` : "") +
      (E.lib.length ? `<div class="cllist">${E.lib.map((c) => `<div class="clcard" data-c="${esc(c.name)}">
        <div class="clshot"><iframe src="${esc(pv(c.name))}" sandbox="allow-scripts" loading="lazy" tabindex="-1" aria-hidden="true" scrolling="no"></iframe><span class="cldia">${BAR_IC.comp}</span></div>
        <div class="clmeta"><button class="clname" data-cr="${esc(c.name)}" title="Rename">${esc(c.label)}</button>
          <span class="clpages" title="${esc(c.pages.map(pageName).join(", "))}">${c.pages.length ? "On " + c.pages.length + " page" + (c.pages.length === 1 ? "" : "s") + ": " + esc(c.pages.slice(0, 3).map(pageName).join(", ")) + (c.pages.length > 3 ? "…" : "") : "Not on any page yet"}${c.own.length ? ` · ${c.own.length} own version${c.own.length === 1 ? "" : "s"}` : ""}</span></div>
        <div class="clacts">${here.has(c.name) ? "" : `<button class="clib add" data-ca="${esc(c.name)}" title="Add to this page" aria-label="Add to this page">${CL_IC.add}</button>`}${here.has(c.name) || c.pages.length ? `<button class="clib" data-ce="${esc(c.name)}" title="Edit it" aria-label="Edit it">${CL_IC.edit}</button>` : ""}<button class="clib" data-cm="${esc(c.name)}" title="More" aria-label="More actions">⋯</button></div></div>`).join("")}</div>`
      : `<div class="lempty"><p>Components are sections your site reuses: change one and every page that uses it updates.</p><p class="dim">Select any section in Edit mode and click <b>Make component</b>. The AI adds the ones it builds here too.</p></div>`);
    box.querySelectorAll(".clshot iframe").forEach((f) => { const w = f.parentElement.clientWidth || 280; f.style.transform = `scale(${w / 1440})`; });
    const qi = $("clQ");
    if (qi) {
      const filter = () => {
        const q = qi.value.trim().toLowerCase(); E.clQ = qi.value; let n = 0;
        box.querySelectorAll(".clcard").forEach((c) => { const l = libOf(c.dataset.c) || {}, hit = !q || `${l.label || ""} ${c.dataset.c} ${(l.pages || []).join(" ")}`.toLowerCase().includes(q); c.hidden = !hit; n += hit; });
        $("clNone").hidden = n > 0;
      };
      qi.oninput = filter; qi.onkeydown = (e) => { if (e.key === "Escape") { qi.value = ""; filter(); } }; filter();
    }
  };
  // a component's ⋯ in the Components tab (components v2): edit its main, rename, duplicate, delete
  function compMenu(btn, n) {
    const l = libOf(n) || {}, r = btn.getBoundingClientRect(), m = document.createElement("div"); m.className = "menu ctxmenu"; m.id = "ctxMenu"; m.setAttribute("role", "menu");
    m.innerHTML = (l.main ? `<button data-cmo="main">Edit main component</button>` : "") + `<button data-cmo="rename">Rename</button><button data-cmo="dup">Duplicate</button><hr><button data-cmo="del" class="danger">Delete…</button>`;
    closeCtx(); document.body.appendChild(m);
    m.style.left = Math.max(8, Math.min(r.right - m.offsetWidth, innerWidth - m.offsetWidth - 8)) + "px"; m.style.top = Math.min(r.bottom + 4, innerHeight - m.offsetHeight - 8) + "px";
    m.querySelectorAll("[data-cmo]").forEach((b) => b.onclick = async () => {
      closeCtx(); const o = b.dataset.cmo;
      if (o === "main") { if (E.mode !== "edit") document.querySelector('[data-mode="edit"]').click(); return E.gotoMain(n); }
      if (o === "rename") { const v = await gsPrompt("", { title: "Rename this component", value: l.label || n, yes: "Rename" }); if (v == null || !v.trim()) return; await wsApi("parts", jpost({ op: "rename", name: n, label: v.trim() })); return E.loadLib(); }
      if (o === "dup") {
        const v = await gsPrompt("A separate component made from this one. Changing one never changes the other.", { title: "Duplicate component", value: (l.label || n) + " copy", yes: "Duplicate" }); if (v == null) return;
        const rr = await wsApi("parts", jpost({ op: "duplicate", name: n, label: v.trim() })).catch(() => null);
        if (!rr || !rr.ok) return gsAlert("That component couldn't be duplicated. Try again.");
        await E.loadLib(); return toast(`Made "${v.trim() || (l.label || n) + " copy"}". Add it to any page from here.`);
      }
      if (o === "del") {
        const nc = l.copies || 0, keep = await gsConfirm(`${nc ? `It is used ${nc} time${nc === 1 ? "" : "s"}. ` : ""}Keep its copies on the pages as normal layers (they look the same, they just stop being linked), or remove them too?`,
          { title: `Delete the ${l.label || n} component?`, yes: "Delete, keep the copies", no: "Cancel", safe: true });
        if (!keep) return;
        await E.flush();
        const rr = await wsApi("parts", jpost({ op: "delete", name: n, keep: true })).catch(() => null);
        if (!rr || !rr.ok) return gsAlert("That component couldn't be deleted. Try again.");
        await E.loadLib(); E.load(); return toast(`Deleted the ${l.label || n} component. Its copies stay as normal layers (Undo brings it back).`);
      }
    });
  }
  // add a component: at a spot dropped on the canvas ({ el, before }), else after the selected section, else before the footer
  async function addComp(n, at) {
    const tops = topSections(), sel = selEl && tops.find((t) => t === selEl || t.contains(selEl));
    const kind_ = (libOf(n) || {}).kind, btn = kind_ === "button" || kind_ === "element";   // a button or an item component goes next to what's picked, inside its section
    const ph = doc.createElement(kind_ === "button" ? "a" : kind_ === "element" ? "div" : "section"); ph.setAttribute("data-gs-part", n); ph.setAttribute("data-gs-fill", "");   // filled by the build, never an edit
    // components v2: a card or button may go inside a component's main (its main copy, or Edit main) — never inside itself
    const hostC = window.CompSync && selEl ? CompSync.copyOf(selEl) : null, inMain = !!(btn && hostC && CompSync.mainSrc(hostC) && selEl !== hostC);
    if (inMain && (hostC.getAttribute("data-gs-part") === n || selEl.closest(`[data-gs-part="${CSS.escape(n)}"]`))) return gsAlert("A component can't hold itself.");
    if (at && at.el) at.before ? at.el.before(ph) : at.el.after(ph);
    else if (inMain) selEl.after(ph);
    else if (btn && selEl && !tops.includes(selEl) && selEl !== doc.body) {
      // never inside another component, a CMS item or a text: next to the outermost one of those instead
      let at = selEl; for (const q of ["[data-gs-generated]", "[data-gs-part]"]) { const o = at.closest(q); if (o && !tops.includes(o)) { let top = o; while (top.parentElement && top.parentElement.closest(q) && !tops.includes(top.parentElement.closest(q))) top = top.parentElement.closest(q); at = top; } }
      if (at.closest("[data-gs-part]") && tops.includes(at.closest("[data-gs-part]"))) { const s0 = at.closest("[data-gs-part]"); s0.after(ph); } else at.after(ph);
    }
    else if (btn && sel) sel.appendChild(ph);
    else if (sel && !/^(HEADER|NAV)$/.test(sel.tagName) && sel.getAttribute("data-gs-part") !== "footer") sel.after(ph);
    else { const ft = tops.find((t) => t.tagName === "FOOTER" || t.getAttribute("data-gs-part") === "footer"); ft ? ft.before(ph) : (doc.querySelector("main") || doc.body).appendChild(ph); }
    save(); await E.flush();
    const r = await wsApi("parts", jpost({ op: "build" })).catch(() => null);
    if (!r || !r.ok) {                                   // not filled (the AI is busy, or offline): the empty spot goes again
      ph.remove(); save(); await E.flush();
      const x = r ? await r.json().catch(() => ({})) : {};
      return gsAlert(x.error === "ai_busy" ? "The AI is working on your site. Add the component when it's done." : "That component couldn't be added. Try again.");
    }
    await E.loadLib(); E.load();
    const l = libOf(n); toast(`Added ${l ? l.label : n} to this page`);
  }
  // drag a component card onto the page (2026-10-24): a line shows where it lands, between sections; never above the
  // header or under the footer. The card's buttons still click as usual.
  let cdrag = null;
  $("complib").addEventListener("pointerdown", (e) => {
    const card = e.target.closest(".clcard"); if (!card || e.button !== 0 || e.target.closest("button, input")) return;
    cdrag = { n: card.dataset.c, x: e.clientX, y: e.clientY, id: e.pointerId, card, on: false };
    try { card.setPointerCapture(e.pointerId); } catch (x) {}          // moves keep coming while over the page's frame
  });
  function compSpot(cx, cy) {
    if (!doc) return null;
    const fr = $("site").getBoundingClientRect(); if (cx < fr.left || cx > fr.right || cy < fr.top || cy > fr.bottom) return null;
    const y = (cy - fr.top) / zf(), tops = topSections().filter((t) => t.getBoundingClientRect().height > 0); if (!tops.length) return null;
    // the gap between sections nearest the cursor (never above the header or under the footer)
    const isHead = (x) => /^(HEADER|NAV)$/.test(x.tagName) || x.getAttribute("data-gs-part") === "header", isFoot = (x) => x.tagName === "FOOTER" || x.getAttribute("data-gs-part") === "footer";
    const gaps = [];
    tops.forEach((t, i) => { const r = t.getBoundingClientRect();
      if (!isHead(t)) gaps.push({ el: t, before: true, line: r.top });
      if (!isFoot(t) && (i === tops.length - 1 || !gaps.length || true)) gaps.push({ el: t, before: false, line: r.bottom }); });
    const g = gaps.filter((x, i, a) => !(x.before === false && a[i + 1] && a[i + 1].before && Math.abs(a[i + 1].line - x.line) < 2)).sort((a, b) => Math.abs(a.line - y) - Math.abs(b.line - y))[0];
    return g ? { ...g, fr } : null;
  }
  document.addEventListener("pointermove", (e) => {
    if (!cdrag || e.pointerId !== cdrag.id) return;
    if (!cdrag.on) {
      if (Math.hypot(e.clientX - cdrag.x, e.clientY - cdrag.y) < 6) return;
      if (E.mode !== "edit" || !doc) { cdrag = null; return; }
      cdrag.on = true; document.body.classList.add("cdragging"); cdrag.card.classList.add("dragging");
      const g = document.createElement("div"); g.className = "cl-ghost"; g.innerHTML = `${BAR_IC.comp}<span>${esc((libOf(cdrag.n) || {}).label || cdrag.n)}</span>`; document.body.appendChild(g); cdrag.ghost = g;
      const l = document.createElement("div"); l.className = "mv-line cl-line"; l.hidden = true; document.body.appendChild(l); cdrag.line = l;
    }
    e.preventDefault();
    cdrag.ghost.style.transform = `translate(${e.clientX + 14}px, ${e.clientY + 14}px)`;
    const sp = compSpot(e.clientX, e.clientY); cdrag.spot = sp;
    if (!sp) { cdrag.line.hidden = true; return; }
    cdrag.line.hidden = false; cdrag.line.style.cssText = `position:fixed;left:${sp.fr.left}px;top:${sp.fr.top + Math.max(0, Math.min(sp.fr.height - 3, sp.line * zf() - 1.5))}px;width:${sp.fr.width}px;height:3px`;   // kept in view
    // near the top or bottom of the page view: scroll it, so any spot can be reached
    const vy = e.clientY - sp.fr.top, edge = 60, W = doc.defaultView;
    clearInterval(cdrag.scrollT);
    const v = vy < edge ? -(edge - vy) / 3 : vy > sp.fr.height - edge ? (vy - (sp.fr.height - edge)) / 3 : 0;
    const cx = e.clientX, cy = e.clientY;
    if (v) cdrag.scrollT = setInterval(() => {          // while the page scrolls, the drop spot (and its line) follow
      W.scrollBy(0, v);
      if (!cdrag) return; const s2 = compSpot(cx, cy); cdrag.spot = s2;
      if (s2) cdrag.line.style.top = `${s2.fr.top + Math.max(0, Math.min(s2.fr.height - 3, s2.line * zf() - 1.5))}px`;
    }, 16);
  });
  const cdragEnd = async (e, drop) => {
    if (!cdrag || (e && e.pointerId !== cdrag.id)) return;
    const d = cdrag; cdrag = null; clearInterval(d.scrollT);
    if (!d.on) return;
    document.body.classList.remove("cdragging"); d.card.classList.remove("dragging"); d.ghost.remove(); d.line.remove();
    E.cdragAt = Date.now();                                              // the click that follows the drop is not a click
    if (drop && d.spot) await addComp(d.n, { el: d.spot.el, before: d.spot.before });
  };
  document.addEventListener("pointerup", (e) => cdragEnd(e, true)); document.addEventListener("pointercancel", (e) => cdragEnd(e, false));
  window.addEventListener("keydown", (e) => { if (e.key === "Escape" && cdrag) cdragEnd(null, false); });
  $("complib").addEventListener("click", async (e) => {
    if (E.cdragAt && Date.now() - E.cdragAt < 300) return;
    const a = e.target.closest("[data-ca]"), ed = e.target.closest("[data-ce]"), rn = e.target.closest("[data-cr]"), cm = e.target.closest("[data-cm]");
    if (cm) return compMenu(cm, cm.dataset.cm);
    if (a) {                                       // add it to the page: after the selected section, else before the footer
      if (E.mode !== "edit" || !doc) { document.querySelector('[data-mode="edit"]').click(); return setTimeout(() => a.click(), 900); }
      return addComp(a.dataset.ca, null);
    }
    if (ed) {                                      // edit it: its main copy (components v2), else on this page if it's here, else the first page that uses it
      if (libOf(ed.dataset.ce) && libOf(ed.dataset.ce).main) { if (E.mode !== "edit") document.querySelector('[data-mode="edit"]').click(); return E.gotoMain(ed.dataset.ce); }
      const n = ed.dataset.ce, el = doc && doc.querySelector(`[data-gs-part="${CSS.escape(n)}"]`);
      if (el) { if (E.mode !== "edit") document.querySelector('[data-mode="edit"]').click(); reveal(el, "center"); return setTimeout(() => E.select(el), 150); }
      const l = libOf(n); if (l && l.pages[0]) { E.pendingComp = n; const ps = $("pgSel"); if (![...ps.options].some((o) => o.value === l.pages[0])) ps.insertAdjacentHTML("beforeend", `<option value="${esc(l.pages[0])}">${esc(l.pages[0])}</option>`); ps.value = l.pages[0]; ps.dispatchEvent(new Event("change")); setTimeout(() => { if (window.bar && GS.me) { $("barMid")._h = ""; bar(GS.me); } }, 300); }
      return;
    }
    if (rn) {
      const n = rn.dataset.cr, l = libOf(n), v = await gsPrompt("", { title: "Rename this component", value: l ? l.label : n, yes: "Rename" });
      if (v == null || !v.trim()) return;
      await wsApi("parts", jpost({ op: "rename", name: n, label: v.trim() })); await E.loadLib(); return;
    }
  });
  E.showLayers = () => {
    const box = $("layers");
    // a name being typed is never wiped by a redraw (2026-11-12: "I should have change the layer name by double
    // clicking on the name" — on a real site Layers redraws often: after saves, while the AI works, when edits arrive; each
    // redraw threw the name box away, so the double-click seemed to do nothing). The redraw waits until the name is kept.
    if (box.querySelector(".lname-in")) { E._layersLater = true; return; }
    if (E.live) { box.innerHTML = `<div class="lempty">Layers open when your site is ready.</div>`; return; }
    if (E.mode === "edit" && !doc) { box.innerHTML = `<div class="lempty">Loading layers…</div>`; return; }     // the page is still opening (a refresh): they fill in when it's there
    if (E.mode !== "edit") {
      box.innerHTML = `<div class="lempty"><p>Layers work in Edit mode.</p><button class="btn sm" id="lEdit">Switch to Edit</button></div>`;
      $("lEdit").onclick = () => document.querySelector('[data-mode="edit"]').click();
      return;
    }
    layerEls = []; nameSections(topSections());
    const top = box.scrollTop;
    box.innerHTML = `<div class="lhead"><div>${stageTops() ? `<b>${esc(((E.lib || []).find((c) => c.name === CompSync.editing.name) || {}).label || "Component")}</b><span>Component · ${stageTops().length} looks</span>` : `<b>${esc(E.page === "index.html" ? "Home" : human(E.page.replace(/\.html$/, "")))}</b><span>${topSections().length} sections</span>`}</div>
      <button class="ibtn" id="lFold" title="Collapse all">${ico("up", 16)}</button></div><ul class="ltree">${rows(doc.body, 0)}</ul>`;
    $("lFold").onclick = () => { openSet = new WeakSet(); E.showLayers(); };
    box.scrollTop = top;
    if (selEl && selEl.isConnected && !box.querySelector(".lrow.sel")) {
      // a wrapper the tree folds away, or a part inside a text block: its nearest row (inside first, then outside), on
      // every redraw (an edit redraws the list), not only when it was picked
      let d = selEl; while (d && layerEls.indexOf(d) < 0 && d.children.length === 1) d = d.children[0];
      if (!d || layerEls.indexOf(d) < 0) { d = selEl.parentElement; while (d && d !== doc.body && layerEls.indexOf(d) < 0) d = d.parentElement; }
      const k = d ? layerEls.indexOf(d) : -1, r = k >= 0 ? box.querySelector(`.lrow[data-l="${k}"]`) : null; if (r) r.classList.add("sel");
    }
  };
  // a row brought into view inside its own list only: the browser's scrollIntoView also slides the boxes around the list
  // (the whole builder moved sideways: 2026-11-12 "this sidebar goes hidden … screen jumps"). center: the picked layer
  // comes to eye level, the middle of the list (2026-11-12) — but not when it was clicked in the list itself, where the
  // list stays still under the pointer
  function rowIntoView(row, center) {
    let box = row && row.parentElement;
    while (box && box !== document.body) { const o = getComputedStyle(box).overflowY; if (/auto|scroll/.test(o) && box.scrollHeight > box.clientHeight) break; box = box.parentElement; }
    if (!row || !box || box === document.body) return;
    const br = box.getBoundingClientRect(), r = row.getBoundingClientRect(), top = box.scrollTop + (r.top - br.top);
    if (center) box.scrollTop = Math.max(0, top - (box.clientHeight - r.height) / 2);
    else if (r.top < br.top + 8) box.scrollTop = Math.max(0, top - 8);
    else if (r.bottom > br.bottom - 8) box.scrollTop = top - box.clientHeight + r.height + 8;
  }
  E.rowIntoView = rowIntoView;
  let layersPress = 0;
  document.addEventListener("pointerdown", (e) => { if (e.target.closest && e.target.closest("#layers")) layersPress = Date.now(); }, true);
  const fromLayers = () => Date.now() - layersPress < 800 || !!(document.activeElement && document.activeElement.closest && document.activeElement.closest("#layers"));   // clicked or keyed in the list
  // a copy never shares an ID with what it was copied from (two "#pricing" on one page: links jump to the first one) — the
  // copy's IDs get -2, -3 …, and its own tabs / labels that pointed at them follow (2026-11-12, with the ID field)
  E.uniqIds = (c) => uniqIds(c);
  function uniqIds(c) {
    const map = {}, taken = (x) => !!doc.getElementById(x) || Object.values(map).includes(x);
    // only an ID already on the page is renamed (a cut pasted back keeps its own)
    [c, ...c.querySelectorAll("[id]")].forEach((x) => { const id = x.id; if (!id || /^gs-ed-/.test(id) || !doc.getElementById(id)) return; let n = 2, to = id + "-" + n; while (taken(to)) to = id + "-" + (++n); map[id] = to; x.id = to; });
    if (!Object.keys(map).length) return;
    [c, ...c.querySelectorAll("*")].forEach((x) => ["aria-controls", "aria-labelledby", "aria-describedby", "for"].forEach((at) => { const v = x.getAttribute && x.getAttribute(at); if (v) x.setAttribute(at, v.split(/\s+/).map((q) => map[q] || q).join(" ")); }));
  }
  function markLayer(el) {
    if (!el || !doc) return;
    selEl = el;
    doc.querySelectorAll("[data-gs-ed-sel]").forEach((x) => x.removeAttribute("data-gs-ed-sel"));
    let p = el.parentElement; while (p && p !== doc.body) { openSet.add(p); p = p.parentElement; }   // its parents open, not the picked group itself (2026-11-10)
    if (!$("layers").hidden) {
      E.showLayers();
      const r = $("layers").querySelector(".lrow.sel"); if (r) rowIntoView(r, !fromLayers());
    }
  }
  // several picked (canvas or Layers): every one of them is open and marked in Layers (2026-10-31)
  E.layersFor = (els) => {
    if (!doc) return;
    els.forEach((el) => { let p = el.parentElement; while (p && p !== doc.body) { openSet.add(p); p = p.parentElement; } });
    if (!$("layers").hidden) E.showLayers();
  };
  // bring an item into view by scrolling up or down only: scrollIntoView also scrolls sideways, and an item wider than the
  // page (a picture sticking out on the right) shifted the whole page left (2026-11-11: "when I select this layer,
  // it looks like this")
  function reveal(el, block, smooth) {
    if (!el || !doc) return; const w = doc.defaultView, r = el.getBoundingClientRect(), vh = w.innerHeight;
    let y = w.scrollY;
    if (block === "center") y += r.top - Math.max(0, (vh - Math.min(r.height, vh)) / 2);
    else if (block === "start") y += r.top;
    else { if (r.top < 0) y += r.top - 16; else if (r.bottom > vh) y += Math.min(r.top - 16, r.bottom - vh + 16); else return; }
    w.scrollTo({ left: w.scrollX, top: Math.max(0, y), behavior: smooth ? "smooth" : "auto" });
    // inside a box that scrolls up and down by itself (a list, a body that scrolls instead of the page): that box too
    for (let p = el.parentElement; p && p !== doc.documentElement; p = p.parentElement) {
      const c = w.getComputedStyle(p); if (!/(auto|scroll)/.test(c.overflowY) || p.scrollHeight <= p.clientHeight + 1) continue;
      const pr = p.getBoundingClientRect(), er = el.getBoundingClientRect();
      if (er.top < pr.top || er.bottom > pr.bottom) p.scrollTop += er.top - pr.top - Math.max(0, (pr.height - Math.min(er.height, pr.height)) / 2);
    }
  }
  E.reveal = reveal;
  function selectLayer(el) {
    if (!doc) return;
    stopEdit(); reveal(el, "center"); setTimeout(() => E.select(el), 120);
  }
  $("layers").addEventListener("click", (e) => {
    const car = e.target.closest("[data-caret]");
    if (car) { const el = layerEls[+car.dataset.caret]; openSet.has(el) ? openSet.delete(el) : openSet.add(el); return E.showLayers(); }
    const act = e.target.closest("[data-la]"), row = e.target.closest(".lrow"); if (!row) return;
    const el = layerEls[+row.dataset.l];
    if (act) {
      return elAction(el, act.dataset.la);
    }
    // Shift-click (or Ctrl/⌘+Shift): everything between the last picked layer and this one, like Figma and Framer
    // (2026-11-10); Ctrl/⌘-click alone adds or removes one
    if (e.shiftKey && window.Multi && Multi.on() && E.layerAnchor && E.layerAnchor.isConnected && E.layerAnchor !== el) {
      stopEdit(); const rows = [...$("layers").querySelectorAll(".lrow[data-l]")].map((r) => layerEls[+r.dataset.l]);
      const a = rows.indexOf(E.layerAnchor), b = rows.indexOf(el);
      if (a >= 0 && b >= 0) {
        let range = rows.slice(Math.min(a, b), Math.max(a, b) + 1);
        if (E.layerAnchor.parentElement === el.parentElement) range = range.filter((x) => x.parentElement === el.parentElement);   // same level: just those
        range = range.filter((x) => !range.some((y) => y !== x && y.contains(x)));                      // never a box and its own child
        if (e.metaKey || e.ctrlKey) range = [...new Set([...Multi.list(), ...range])].filter((x, i, all) => !all.some((y) => y !== x && y.contains(x)));
        return Multi.set(range);
      }
    }
    if ((e.shiftKey || e.metaKey || e.ctrlKey) && window.Multi && Multi.on()) { stopEdit(); E.layerAnchor = el; return Multi.add(el); }
    E.layerAnchor = el;
    selectLayer(el);
  });
  // drag any layer to move it: between its neighbours (line) or into a group (highlight). Sections move among
  // sections; everything else moves inside the page, never out to the top level and never into itself.
  let drag = null;
  $("layers").addEventListener("pointerdown", (e) => {
    const row = e.target.closest(".lrow");
    if (!row || e.button !== 0 || e.target.closest("[data-la],[data-caret]") || !doc) return;
    if (partHost(layerEls[+row.dataset.l])) return;        // styled words: a layer of their text, never dragged out of it
    drag = { row, el: layerEls[+row.dataset.l], sec: row.parentElement.classList.contains("sec"), x: e.clientX, y: e.clientY, on: false, id: e.pointerId };
  });
  window.addEventListener("pointermove", (e) => {
    if (!drag) return;
    if (!drag.on) {
      if (Math.hypot(e.clientX - drag.x, e.clientY - drag.y) < 5) return;
      drag.on = true; document.body.classList.add("ldragging"); drag.row.classList.add("dragsrc");
      const r = drag.row.getBoundingClientRect(), g = drag.row.cloneNode(true);
      g.className = "lrow lghost"; g.style.width = r.width + "px"; g.style.setProperty("--d", 0);
      drag.dx = e.clientX - r.left; drag.dy = e.clientY - r.top; drag.ghost = g; document.body.appendChild(g);
      drag.line = document.createElement("div"); drag.line.className = "ldrop"; $("layers").appendChild(drag.line);
    }
    e.preventDefault();
    drag.ghost.style.transform = `translate(${e.clientX - drag.dx}px, ${e.clientY - drag.dy}px)`;
    const box = $("layers"), br = box.getBoundingClientRect();
    if (e.clientY < br.top + 36) box.scrollTop -= 10; else if (e.clientY > br.bottom - 36) box.scrollTop += 10;   // edge auto-scroll
    drag.to = null; drag.line.hidden = true;
    box.querySelectorAll(".lrow.dropin").forEach((x) => x.classList.remove("dropin"));
    const row = document.elementFromPoint(e.clientX, e.clientY)?.closest?.("#layers .lrow");
    if (!row || row === drag.row) return;
    const el = layerEls[+row.dataset.l], tSec = row.parentElement.classList.contains("sec");
    if (!el || el === drag.el || drag.el.contains(el)) return;
    const r = row.getBoundingClientRect(), f = (e.clientY - r.top) / r.height;
    if (copyOf(el) !== copyOf(drag.el) || drag.el.hasAttribute("data-gs-generated")) return;   // layers stay inside their CMS item
    const canIn = !drag.sec && !tSec ? (cmsOn() && el.hasAttribute("data-gs-collection")) || (!isLeaf(el) && (cmsOn() || !el.hasAttribute("data-gs-generated"))) : !drag.sec && tSec;
    let where = f < 0.3 ? "before" : f > 0.7 ? "after" : canIn ? "in" : f < 0.5 ? "before" : "after";
    if (drag.sec !== tSec && where !== "in") return;               // sections stay sections, parts stay inside
    if (where === "in" && !canIn) return;
    drag.to = { el, where };
    if (where === "in") row.classList.add("dropin");
    else {
      const d = +getComputedStyle(row).getPropertyValue("--d") || 0;
      drag.line.hidden = false;
      drag.line.style.top = (where === "before" ? r.top : r.bottom) - br.top + box.scrollTop - 1 + "px";
      drag.line.style.left = 8 + 20 + d * 16 + "px";
    }
  }, { passive: false });
  const endDrag = (drop) => {
    if (!drag) return;
    const d = drag; drag = null;
    if (!d.on) return;
    E.draggedAt = Date.now();
    document.body.classList.remove("ldragging"); d.ghost.remove(); d.line.remove();
    $("layers").querySelectorAll(".dropin,.dragsrc").forEach((x) => x.classList.remove("dropin", "dragsrc"));
    if (!drop || !d.to) return;
    const { el, where } = d.to;
    // several layers picked: they all move, in page order (2026-11-11: "if I select multiple layers and try to move
    // them into a group, only 1 layer moves"); never one into itself or into one of the others
    let group = [d.el];
    if (window.Multi && Multi.count() > 1 && Multi.has(d.el)) {
      const tops_ = topSections();                     // the same rules the dragged layer follows: sections stay sections, CMS
      group = Multi.list().filter((x) => x.isConnected && !x.contains(el) && !(where === "in" ? false : x === el)   // items and styled words stay in their item / text
          && tops_.includes(x) === !!d.sec && copyOf(x) === copyOf(d.el) && !x.hasAttribute("data-gs-generated") && !partHost(x))
        .filter((x, _, all) => !all.some((o) => o !== x && o.contains(x)))
        .sort((a, b) => (a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING ? -1 : 1));
      if (!group.length) return;
    }
    // a card dropped onto a CMS list becomes the list's item design (QA 2026-11-17 BUG-06), like Webflow / Framer
    if (where === "in" && el.hasAttribute("data-gs-collection") && cmsOn()) {
      if (group.length !== 1 || topSections().includes(d.el)) return toast("Drop one card on the list to use it as the design of every item.");
      return E.cmsUseDesign(el, d.el);
    }
    const froms = new Map(group.map((x) => [x, x.parentElement]));
    let last = null;
    group.forEach((x) => {
      if (where === "before") el.parentNode.insertBefore(x, el);
      else if (where === "after") (last || el).after(x);
      else { el.appendChild(x); openSet.add(el); }
      last = x;
    });
    // a freely placed item moved into another box joins that box's flow: its spot was measured from its old place, so it kept
    // showing there (2026-11-11: a picture dragged into the logo in Layers still sat over the hero)
    group.forEach((x) => {
      if (x.parentElement === froms.get(x) || !x.hasAttribute("data-gs-free") || !window.Inspector || !Inspector.setFor) return;
      const clr = { position: "", top: "", left: "", right: "", bottom: "", "z-index": "" };
      Inspector.setFor(x, clr, true); ((window.Devices && Devices.small()) || []).forEach((v) => Inspector.setFor(x, clr, v.id));
      x.removeAttribute("data-gs-free");
    });
    if (group.length > 1) { save(); if (window.Multi && Multi.set) Multi.set(group); toast(`Moved ${group.length} layers.`); return; }
    if (d.sec) nameSections(topSections());
    save(); E.select(d.el); reveal(d.el, "nearest", true);
    setTimeout(() => { const r = $("layers").querySelector(".lrow.sel"); if (r) r.classList.add("lmoved"); }, 80);
  };
  window.addEventListener("pointerup", () => endDrag(true));
  window.addEventListener("keydown", (e) => { if (e.key === "Escape" && drag) endDrag(false); });
  $("layers").addEventListener("click", (e) => { if (e.target.closest(".lrow") && Date.now() - (E.draggedAt || 0) < 300) e.stopImmediatePropagation(); }, true);
  $("layers").addEventListener("click", (e) => { if (e.isTrusted && e.target.closest(".lrow")) setTimeout(E.showDesign, 0); });
  // rename a layer: double-click its name (feedback 2026-11-10: "layer names cannot be renamed"); Enter keeps it, Esc cancels,
  // an empty name goes back to the automatic one. Kept on the element as data-gs-name (the AI and Layers read it)
  $("layers").addEventListener("dblclick", (e) => {
    // anywhere on the row, not only on the words (2026-11-11: "suddenly I cannot rename any layers" — a double-click a
    // little beside the name, on its icon or the empty part of the row, did nothing); never on its arrow or its buttons
    const row0 = e.target.closest(".lrow"); if (!row0 || e.target.closest(".caret, button, [data-eye], .lact, input")) return;
    const el = layerEls[+row0.dataset.l]; if (!el || !el.isConnected) return;
    if (window.Collab && Collab.readOnly) return;
    e.preventDefault(); e.stopPropagation();
    openRename(el);
  }, true);
  // 2026-11-12: "After a few updates, the Layer renaming stops working" — the browser only sees a double-click when both
  // clicks land on the same row element; the first click picks the layer and Layers draws itself again (more often once edits
  // are saving), so the second click hit a new row and no double-click came. Two presses on the same LAYER count here, and the
  // name box opens at once (letters typed straight after the double-click went to the page before).
  $("layers").addEventListener("pointerdown", (e) => {
    if (e.button !== 0) return;
    const row0 = e.target.closest(".lrow"); if (!row0 || e.target.closest(".caret, button, [data-eye], .lact, input")) { E._lpd = null; return; }
    const el = layerEls[+row0.dataset.l]; if (!el) return;
    const p = E._lpd, now = Date.now();
    if (p && p.el === el && now - p.t < 500 && Math.hypot(e.clientX - p.x, e.clientY - p.y) < 8 && !(window.Collab && Collab.readOnly)) {
      E._lpd = null; e.preventDefault(); e.stopPropagation(); openRename(el); return;
    }
    E._lpd = { el, t: now, x: e.clientX, y: e.clientY };
  }, true);
  function openRename(el, tries = 10) {
    if (!el || !el.isConnected || $("layers").querySelector(".lname-in")) return;
    if (!renameLayer(el) && tries) setTimeout(() => openRename(el, tries - 1), 50);   // its row is being drawn again: a moment later
  }
  // Rename from the right-click menu too (2026-11-12: "why cannot I rename layers or group?" — double-clicking the name
  // in Layers was the only way): Layers opens if it isn't showing, the layer is picked and its name box opens
  E.renameLayer = (el) => {
    if (!el || !el.isConnected || (window.Collab && Collab.readOnly)) return;
    if ($("layers").hidden && window.setPanel) setPanel("layers");
    if (selEl !== el) E.select(el); else E.showLayers();
    setTimeout(() => { const r = [...$("layers").querySelectorAll(".lrow")].find((x) => layerEls[+x.dataset.l] === el); if (r) rowIntoView(r, true); openRename(el); }, 120);
  };
  function renameLayer(el) {
    if ($("layers").querySelector(".lname-in")) return true;
    const row = [...$("layers").querySelectorAll(".lrow")].find((r) => layerEls[+r.dataset.l] === el), nm = row && row.querySelector(".lname"); if (!nm) return false;
    E._renameAt = Date.now();
    const was = nm.textContent, inp = document.createElement("input");
    inp.className = "lname-in"; inp.value = (el.getAttribute("data-gs-name") || was).trim(); inp.maxLength = 40; inp.setAttribute("aria-label", "Layer name");
    nm.replaceWith(inp); inp.focus(); inp.select();
    let done = false;
    const finish = (keep) => {
      if (done) return; done = true;
      const v = inp.value.replace(/\s+/g, " ").trim();
      if (keep && v !== was.trim()) { E.markStep(); if (v) el.setAttribute("data-gs-name", v); else el.removeAttribute("data-gs-name"); if (topSections().includes(el)) nameSections(topSections()); save(); }
      inp.remove(); E._layersLater = false; E.showLayers();
    };
    inp.onkeydown = (k) => { k.stopPropagation(); if (k.key === "Enter") { k.preventDefault(); finish(true); } else if (k.key === "Escape") { k.preventDefault(); finish(false); } };
    inp.onblur = () => finish(true);
    inp.onclick = (k) => k.stopPropagation(); inp.onpointerdown = (k) => k.stopPropagation();
    return true;
  }
  $("layers").addEventListener("mouseover", (e) => {
    if (!doc) return;
    doc.querySelectorAll("[data-gs-ed-hover]").forEach((x) => x.removeAttribute("data-gs-ed-hover"));
    const row = e.target.closest(".lrow"); if (row) { const el = layerEls[+row.dataset.l]; if (el) el.setAttribute("data-gs-ed-hover", "layer"); }
  });

  // Style: the site's theme (theme.css) — every colour and font of every section is linked to it
  // Colour themes RECOLOUR the site: every colour keeps its lightness (so text stays readable and dark parts stay
  // dark), neutrals take the theme's tint, colourful parts take its brand / accent hue.
  // nh/ns: neutral tint hue + strength · bh/bs: brand hue + saturation · ah/as: accent hue + saturation
  const PRESETS = [
    ["Paper & ink", { nh: 35, ns: 0.10, bh: 14, bs: 0.62, ah: 150, as: 0.30 }],
    ["Ocean", { nh: 210, ns: 0.14, bh: 211, bs: 0.78, ah: 174, as: 0.55 }],
    ["Forest", { nh: 100, ns: 0.08, bh: 145, bs: 0.40, ah: 45, as: 0.65 }],
    ["Sunset", { nh: 25, ns: 0.14, bh: 18, bs: 0.85, ah: 38, as: 0.85 }],
    ["Plum", { nh: 290, ns: 0.10, bh: 282, bs: 0.45, ah: 335, as: 0.60 }],
    ["Sand", { nh: 38, ns: 0.18, bh: 26, bs: 0.52, ah: 110, as: 0.18 }],
    ["Mono", { nh: 0, ns: 0, bh: 0, bs: 0, ah: 0, as: 0 }],
    ["Indigo", { nh: 230, ns: 0.16, bh: 236, bs: 0.80, ah: 165, as: 0.55 }],
  ];
  const hslOf = (hex) => {
    const n = parseInt(hex.slice(1), 16), r = (n >> 16) / 255, g = ((n >> 8) & 255) / 255, b = (n & 255) / 255;
    const mx = Math.max(r, g, b), mn = Math.min(r, g, b), l = (mx + mn) / 2; let h = 0, s2 = 0;
    if (mx !== mn) { const d = mx - mn; s2 = l > .5 ? d / (2 - mx - mn) : d / (mx + mn);
      h = mx === r ? ((g - b) / d + (g < b ? 6 : 0)) : mx === g ? ((b - r) / d + 2) : ((r - g) / d + 4); h *= 60; }
    return [h, s2, l];
  };
  const hexOf = (h, s2, l) => {
    const a = s2 * Math.min(l, 1 - l), f = (k) => { const x = (k + h / 30) % 12; return l - a * Math.max(-1, Math.min(x - 3, 9 - x, 1)); };
    return "#" + [f(0), f(8), f(4)].map((v) => Math.round(Math.max(0, Math.min(1, v)) * 255).toString(16).padStart(2, "0")).join("");
  };
  const hueDist = (a, b) => { const d = Math.abs(a - b) % 360; return d > 180 ? 360 - d : d; };
  function recolour(hex, P, oldBrandH, oldAccentH) {
    const [h, s2, l] = hslOf(hex);
    if (s2 < 0.14 || l < 0.03 || l > 0.975) {                         // neutral: same lightness, the theme's quiet tint
      const k = 1 - Math.min(1, Math.abs(l - 0.5) * 1.6);              // near-black/near-white stay nearly pure
      return hexOf(P.nh, Math.min(0.35, P.ns * (0.35 + 0.65 * k) + s2 * 0.2), l);
    }
    const toAccent = oldAccentH != null && oldBrandH != null && hueDist(h, oldAccentH) < hueDist(h, oldBrandH);
    const nh = toAccent ? P.ah : P.bh, ns = toAccent ? P.as : P.bs;
    return hexOf(nh, Math.max(0, Math.min(1, ns * (0.55 + 0.45 * s2 / 0.6))), l);   // colorful: new hue, same lightness
  }
  const FONTS = ["Inter", "DM Sans", "Manrope", "Plus Jakarta Sans", "Outfit", "Sora", "Space Grotesk", "Work Sans", "Albert Sans", "Figtree",
    "Onest", "Geist", "IBM Plex Sans", "Rubik", "Nunito Sans", "Lexend", "Bricolage Grotesque", "Archivo", "Syne",
    "Fraunces", "Playfair Display", "Lora", "Libre Baskerville", "DM Serif Display", "Source Serif 4", "Newsreader", "Cormorant Garamond", "IBM Plex Serif"];
  const SERIF = new Set(["Fraunces", "Playfair Display", "Lora", "Libre Baskerville", "DM Serif Display", "Source Serif 4", "Newsreader", "Cormorant Garamond", "IBM Plex Serif"]);
  const PAIRS = [["Modern", "Inter", "Inter"], ["Friendly", "Outfit", "DM Sans"], ["Bold", "Bricolage Grotesque", "Inter"], ["Tech", "Space Grotesk", "IBM Plex Sans"],
    ["Editorial", "Fraunces", "Inter"], ["Classic", "Playfair Display", "Lora"], ["Elegant", "Cormorant Garamond", "Manrope"]];
  const MAIN = ["--gs-bg", "--gs-text", "--gs-brand", "--gs-accent", "--gs-dark"];
  const famOf = (v) => String(v || "").split(",")[0].trim().replace(/^["']|["']$/g, "");
  const stack = (f) => `"${f}", ${SERIF.has(f) ? "Georgia, serif" : "system-ui, sans-serif"}`;
  function toHex(v) {
    v = String(v || "").trim(); if (/^#[0-9a-f]{6}$/i.test(v)) return v.toLowerCase(); if (/^#[0-9a-f]{3}$/i.test(v)) return "#" + [...v.slice(1)].map((c) => c + c).join("");
    const c = toHex.c || (toHex.c = document.createElement("canvas").getContext("2d")); c.fillStyle = "#000"; c.fillStyle = v; const f = c.fillStyle;
    if (/^#/.test(f)) return f;
    // a colour the canvas hands back as rgba(…) or color(srgb …) — what a theme mix (color-mix) or a see-through colour computes to
    // (2026-11-16: "Cards and bands", "Secondary text", "Lines and borders" all showed #000000)
    const h2 = (n) => Math.max(0, Math.min(255, Math.round(n))).toString(16).padStart(2, "0");
    let m = /^rgba?\(\s*([\d.]+)[\s,]+([\d.]+)[\s,]+([\d.]+)/i.exec(f) || /^rgba?\(\s*([\d.]+)[\s,]+([\d.]+)[\s,]+([\d.]+)/i.exec(v);
    if (m) return "#" + h2(+m[1]) + h2(+m[2]) + h2(+m[3]);
    m = /color\(\s*srgb\s+([\d.e-]+)\s+([\d.e-]+)\s+([\d.e-]+)/i.exec(f) || /color\(\s*srgb\s+([\d.e-]+)\s+([\d.e-]+)\s+([\d.e-]+)/i.exec(v);
    if (m) return "#" + h2(m[1] * 255) + h2(m[2] * 255) + h2(m[3] * 255);
    return "#000000";
  }
  const lum = (h) => { const f = (x) => { x /= 255; return x <= .03928 ? x / 12.92 : ((x + .055) / 1.055) ** 2.4; }; const n = parseInt(h.slice(1), 16); return .2126 * f(n >> 16) + .7152 * f((n >> 8) & 255) + .0722 * f(n & 255); };
  const contrast = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + .05) / (y + .05); };
  // the colour a variable shows right now (theme values can be mixes of other theme colours)
  // Read for every theme colour in one go and kept until a colour changes (2026-11-14: "Style panel… takes too long to
  // load… changing style is making too much lag": the Bilvo website has 512 shades; each was read on its own, a page-wide
  // restyle every time: 3.5 s before the panel showed, 0.25 s per click)
  let shownMap = null, shownA = null;
  // a colour's opacity 0–100 from any CSS colour text (rgba(…), color(srgb … / a), #rrggbbaa)
  function alphaOf(v) { v = String(v || "").trim(); let m = /^#[0-9a-f]{8}$/i.exec(v); if (m) return Math.round(parseInt(v.slice(7), 16) / 2.55);
    m = /rgba?\([^)]*?[,/]\s*([\d.]+)(%)?\s*\)$/i.exec(v) || /color\([^)]*\/\s*([\d.]+)(%)?\s*\)$/i.exec(v); if (!m) return 100;
    const a = m[2] ? +m[1] : +m[1] * 100; return isFinite(a) ? Math.max(0, Math.min(100, Math.round(a))) : 100; }
  function shownAll() {
    shownMap = {}; shownA = {};
    try { const d = $("site").contentDocument, w = d.defaultView, names = theme ? [...theme.roles, ...(theme.extras || []), ...(theme.custom || [])].map((x) => x.name) : [];
      if (!names.length) return;
      const box = d.createElement("div"); box.setAttribute("data-gs-ed-probe", ""); box.setAttribute("aria-hidden", "true"); box.style.cssText = "display:none!important";
      names.forEach((n) => { const i = d.createElement("i"); i.style.color = `var(${n})`; box.appendChild(i); });
      d.body.appendChild(box); [...box.children].forEach((i, k) => { const cc = w.getComputedStyle(i).color; shownMap[names[k]] = toHex(cc); shownA[names[k]] = alphaOf(cc); }); box.remove();
    } catch (e) {}
  }
  function shown(name) {
    if (!shownMap) shownAll();
    if (shownMap && name in shownMap) return shownMap[name];
    try { const d = $("site").contentDocument, el = d.createElement("i"); el.style.color = `var(${name})`; d.body.appendChild(el);
      const c = getComputedStyle(el).color; el.remove(); return toHex(c); } catch (e) { return "#000000"; }
  }
  let theme = null, pending = {}, fontsPicked = {};
  // text styles (2026-10-24): one style per kind of text, like Framer; saved in theme.css (gstheme.TEXT_SEL)
  const TS = [["h1", "Heading 1", "h1"], ["h2", "Heading 2", "h2"], ["h3", "Heading 3", "h3"], ["h4", "Heading 4", "h4"], ["h5", "Heading 5", "h5"], ["h6", "Heading 6", "h6"],   // apart (QA 2026-11-18)
    ["p", "Paragraph", "p, li, blockquote"], ["button", "Buttons", '.btn, button, a[class*="btn"], a[class*="button"]'],
    ["link", "Links", 'a:not(.btn):not([class*="btn"]):not([class*="button"])'], ["small", "Small text", "small, figcaption, label"]];
  const TS_CSS = { font: "font-family", weight: "font-weight", style: "font-style", size: "font-size", lh: "line-height", ls: "letter-spacing", case: "text-transform",
    deco: "text-decoration-line", align: "text-align", stroke: "-webkit-text-stroke", wrap: "text-wrap" };          // decoration, align, outline (feedback 2026-11-10)
  let text = {}, textDirty = false, labels = {}, removed = {};
  let namesDirty = false, cRename = null, tsRename = null, tsDrag = null;     // tsDrag: kept when the panel redraws mid-drag     // colour names typed (any colour, QA 2026-11-18) · the colour being renamed
  const PLUS = '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><path d="M12.001 5.00003V19.002" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="1.5"/><path d="M19.002 12.002L4.99998 12.002" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="1.5"/></svg>';
  const tsOpen = new Set();
  let tsPanelOpen = null;     // the Styles panel's open cards while a style's own box is open over it (they share tsOpen)
  let styLoading = 0;         // openStyle is reading the styles (a box may say "Loading…"): nothing is drawn from the old ones
  // one open at a time across the Styles panel (2026-11-16): a text style opening closes the others and any open size
  const tsOpenOne = (k, shut) => { tsOpen.clear(); if (!shut) { tsOpen.add(k); if (window.SizesUI && SizesUI.closeAll) SizesUI.closeAll(); } };
  let tsItalWait = false;     // the uploaded fonts' list asked for once (Weight's italics, B10)
  // saved order + folders (G2, step 4; style-order.js): only when the workspace supports it, else today's panel exactly
  const SOn = () => !!(window.StyleOrder && StyleOrder.on());
  const soDef = { text: [], colors: [] };
  let tsDev = null;           // the device tab in a text style; follows the builder's device until picked by hand
  // one text style in a small box beside the right panel (2026-11-19: "when I click the edit icon, it should open that
  // specific style's box here instead of the style panel because that's confusing"): the SAME Styles code draws into it
  // (renderStyle → styHost), showing only that style; Styles keeps its own editing as it is
  let styHost = null, styOnly = null;
  function liveText() {
    if (window.Inspector && Inspector.liveTextStyles) Inspector.liveTextStyles(text);      // the Style dropdown follows at once
    let d; try { d = $("site").contentDocument; } catch (e) { return; }
    if (!d || !d.head) return;
    let st = d.getElementById("gs-ed-ts-live"); if (!st) { st = d.createElement("style"); st.id = "gs-ed-ts-live"; d.head.appendChild(st); }   // gs-ed-*: the save drops it (2026-11-16: as "gs-ts-live" it was saved into ~130 pages with old values, a Heading 1 set to Semibold showed Medium)
    const rule = (sel, t) => t ? `${sel} { ${Object.entries(t).filter(([n]) => TS_CSS[n]).map(([n, v]) => `${TS_CSS[n]}: ${v} !important;`).join(" ")} }` : "";
    const all = [...TS.filter(([k]) => text[k]).map(([k, , sel]) => [`:where(${sel})`, text[k], k]), ...Object.keys(text).filter((k) => /^u-/.test(k)).map((k) => [".gs-ts-" + k + ":not(#gs-t)", text[k], k])];   // like gstheme.text_css: over the site's own !important rules
    // G3 phase 1 (workspace lists "devsrc"): big headings without a phone size shrink on phones here too, like the published site
    // Auto text sizes on (G3 phase 2): every smaller device gets its Auto sizes under its own values, like gstheme.text_css
    if (window.Devices && Devices.autoOn && Devices.autoOn()) {
      const L = Devices.textDevs(), au = Devices.textAuto(text, L);
      st.textContent = all.map(([sel, t]) => rule(sel, t)).join("\n") + L.filter((d) => d.id !== "desktop").sort((a, b) => b.max - a.max).map((d) =>
        `\n@media (max-width: ${d.max}px) { ${all.map(([sel, t, k]) => { const m = Object.assign({}, (au[k] || {})[d.id] || {}, (d.id === "tablet" || d.id === "phone") && t[d.id] && typeof t[d.id] === "object" ? t[d.id] : {}); return Object.keys(m).length ? rule(sel, m) : ""; }).join(" ")} }`).join("");
      return;
    }
    const phoneOf = (t, k) => { const z = window.GS && GS.can && GS.can("devsrc") && window.Devices && Devices.phoneScale ? Devices.phoneScale(k, t) : null; return z ? Object.assign({}, t.phone || {}, { size: z }) : t.phone; };
    st.textContent = all.map(([sel, t]) => rule(sel, t)).join("\n") +
      `\n${(window.Devices && Devices.bp("tablet")) || "@media (max-width: 1024px)"} { ${all.map(([sel, t]) => rule(sel, t.tablet)).join(" ")} }\n${(window.Devices && Devices.bp("phone")) || "@media (max-width: 640px)"} { ${all.map(([sel, t, k]) => rule(sel, phoneOf(t, k))).join(" ")} }`;
  }
  addEventListener("gsdevices", () => { if (theme && Object.keys(text).length) liveText(); });
  addEventListener("gsauto", () => { if (theme && Object.keys(text).length) liveText(); const b_ = $("drawerBody"); if (b_ && b_.querySelector(".ts-list") && !b_.contains(document.activeElement)) renderStyle(); });   // the Auto text switch changed (or was undone)   // new Tablet / Phone widths: text styles follow on the canvas
  function live(name, value) { shownMap = null; try { $("site").contentDocument.documentElement.style.setProperty(name, value); } catch (e) {} }
  function liveFont(fam) {
    if (window.FontPick && FontPick.isOwn && FontPick.isOwn(fam)) { try { FontPick.load($("site").contentDocument, fam); } catch (e) {} return; }
    try { const d = $("site").contentDocument, id = "gs-ed-font-" + fam.replace(/\W/g, "");
      if (!d.getElementById(id)) { const l = d.createElement("link"); l.id = id; l.rel = "stylesheet"; l.href = FontPick.url([fam]); d.head.appendChild(l); } } catch (e) {}
  }
  // ---------- colours: rename, find, delete (QA 2026-11-18: "no Rename", "no Delete", "add Find (where used)") ----------
  const cItem = (n) => theme ? [...(theme.roles || []), ...(theme.extras || []), ...(theme.custom || [])].find((x) => x.name === n) : null;
  const cLabel = (n) => labels[n] || (cItem(n) || {}).label || "This color";
  function renameColour(n) {
    cRename = n; if (SOn()) StyleOrder.expandTo("colors", n); renderStyle();
    const f = $("drawerBody").querySelector(`[data-cname="${CSS.escape(n)}"]`); if (f) { f.scrollIntoView({ block: "nearest" }); f.focus(); f.select(); }
  }
  // deleting a colour that is used DETACHES it, like Framer (batch 5, 2026-11-18): it leaves the panel and every layer keeps
  // its look (the server keeps the value defined, hidden); one nothing uses simply goes
  async function delColour(n, quiet) {
    const here = usage[n] || 0, site = (cItem(n) || {}).uses || 0;
    if ((here || site) && !quiet && !(await window.gsConfirm(`Used by ${here || site} ${here ? "layer" : "place"}${(here || site) === 1 ? "" : "s"}. They keep their look.`, { title: `Delete ${cLabel(n)}?`, yes: "Delete", danger: true }))) return;
    delete pending[n]; delete labels[n]; if (cRename === n) cRename = null;
    const saved = (theme._saved || []).includes(n) || [...(theme.roles || []), ...(theme.extras || [])].some((x) => x.name === n);
    if (saved) removed[n] = 1; else theme.custom = (theme.custom || []).filter((x) => x.name !== n);
    if (quiet) return;
    renderStyle(); styleSoon(300);
  }
  // the layers on this page a colour reaches: lit up for a moment, the first one picked (its layer opens), like Framer
  function flashFound(d, els, label) {
    let lay = d.getElementById("gs-ed-findhl"); if (lay) lay.remove();
    lay = d.createElement("div"); lay.id = "gs-ed-findhl"; lay.setAttribute("aria-hidden", "true");
    lay.style.cssText = "position:absolute;left:0;top:0;width:0;height:0;z-index:2147483646;pointer-events:none";
    const sx = d.defaultView.scrollX, sy = d.defaultView.scrollY;
    els.slice(0, 200).forEach((e) => { const r = e.getBoundingClientRect(); if (r.width < 1 || r.height < 1) return;
      const b = d.createElement("div"); b.style.cssText = `position:absolute;left:${r.left + sx}px;top:${r.top + sy}px;width:${r.width}px;height:${r.height}px;outline:1.5px solid #1e3bff;outline-offset:-1px;background:rgba(30,59,255,.07);border-radius:3px`;
      lay.appendChild(b); });
    d.body.appendChild(lay); setTimeout(() => { if (lay.isConnected) lay.remove(); }, 2600);
  }
  function showFound(els, what) {
    let d; try { d = $("site").contentDocument; } catch (e) { return 0; }
    const set = new Set(els), top = els.filter((el) => !set.has(el.parentElement));      // a parent and its text children: the parent
    if (!top.length) { gsToast(`${what} isn't used on this page.`); return 0; }
    flashFound(d, top, what);
    try { E.select(top[0]); } catch (e) {}
    try { top[0].scrollIntoView({ block: "center", behavior: "smooth" }); } catch (e) {}
    gsToast(`${what}: ${top.length} layer${top.length === 1 ? "" : "s"} on this page`);
    return top.length;
  }
  E.findColour = (n) => {
    let d; try { d = $("site").contentDocument; } catch (e) { return 0; } if (!d || !d.body) return 0;
    const root = d.documentElement, w = d.defaultView, was = root.style.getPropertyValue(n), PROBE = "rgb(253, 1, 254)";
    root.style.setProperty(n, PROBE);
    const P = ["color", "backgroundColor", "borderTopColor", "borderRightColor", "borderBottomColor", "borderLeftColor", "fill", "stroke", "outlineColor"];
    let hits = [];
    try { hits = [...d.body.querySelectorAll("*")].filter((el) => { if (el.id && /^gs-ed-/.test(el.id)) return false; const c = w.getComputedStyle(el);
      return P.some((p) => c[p] === PROBE) || String(c.boxShadow || "").includes(PROBE) || String(c.backgroundImage || "").includes(PROBE); }); }
    finally { if (was) root.style.setProperty(n, was); else root.style.removeProperty(n); }
    return showFound(hits.filter((el) => el.getClientRects().length), cLabel(n));
  };
  E.findTextStyle = (k, sel, name) => {
    let d; try { d = $("site").contentDocument; } catch (e) { return 0; } if (!d || !d.body) return 0;
    let els = []; try { els = [...d.body.querySelectorAll(/^u-/.test(k) ? ".gs-ts-" + k : sel)].filter((el) => el.getClientRects().length && !el.closest("[id^='gs-ed-']")); } catch (e) {}
    return showFound(els, name || "This style");
  };
  // ---------- text styles: rename (built-in kinds too), delete only when unused, reorder (QA 2026-11-18) ----------
  function renameTextStyle(k) {
    tsRename = k; if (SOn()) StyleOrder.expandTo("text", k); renderStyle();
    const f = $("drawerBody").querySelector(`[data-tsrn="${CSS.escape(k)}"]`); if (f) { f.scrollIntoView({ block: "nearest" }); f.focus(); f.select(); }
  }
  // deleting a used style DETACHES it (batch 5, 2026-11-18): its look stays on every text using it (the rules stay, marked hidden),
  // it leaves the panel and the style lists; an unused one simply goes
  async function delTextStyle(k, sel, name, quiet) {
    const own = /^u-/.test(k); let here = 0;
    try { here = [...$("site").contentDocument.body.querySelectorAll(own ? ".gs-ts-" + k : sel)].filter((el) => el.getClientRects().length).length; } catch (e) {}
    const site = own ? ((theme && theme.text_uses) || {})[k] || 0 : 0, n = here || site;
    if (n && text[k] && Object.keys(text[k]).some((x) => !/^(name|tag|hidden)$/.test(x))) {
      if (quiet) { text[k].hidden = true; tsOpen.delete(k); textDirty = true; return; }
      if (!(await window.gsConfirm(`Used by ${n} ${here ? "layer" : "text"}${n === 1 ? "" : "s"}. They keep their look.`, { title: `Delete ${name}?`, yes: "Delete", danger: true }))) return;
      text[k].hidden = true; tsOpen.delete(k); textDirty = true; liveText(); renderStyle(); styleSoon(300); return;
    }
    delete text[k]; tsOpen.delete(k); textDirty = true; if (quiet) return; liveText(); renderStyle(); styleSoon(300);
  }
  // own styles keep the order you drag them into (text is saved in its key order)
  function moveTextStyle(from, to, after) {
    if (!text[from] || from === to) return;
    const keys = Object.keys(text).filter((x) => x !== from), at = keys.indexOf(to); if (at < 0) return;
    keys.splice(after ? at + 1 : at, 0, from);
    const old = text; text = {}; keys.forEach((x) => { text[x] = old[x]; });
  }
  function setVar(name, value) {
    pending[name] = value; live(name, value);
    if (name === "--gs-brand") { const on = contrast(toHex(value), "#ffffff") >= 4.5 ? "#ffffff" : "#111111"; pending["--gs-on-brand"] = on; live("--gs-on-brand", on); }
  }
  async function openStyle(only, anchor) {
    styLoading++;
    try {
      if (typeof only !== "string") only = null;                   // a click event is never "one style"
      if (!only) tsPopClose(true);                                 // the full Styles panel takes over from the small box
      if (document.body.classList.contains("cms-open") && window.CMS) CMS.close();
      if (E.mode !== "edit" && !E.live) { document.querySelector('[data-mode="edit"]').click(); await new Promise((r) => setTimeout(r, 700)); }
      // the panel shows at once; saving the last edit and reading the styles run side by side (2026-11-14: "it takes too
      // long to open the style bar"); the size picker may have read the styles already (SizesUI.takeTheme)
      const body = only ? tsPopOpen(only, anchor) : drawer("Styles", `<p class="dim small">Loading…</p>`);
      if (only) { tsOpen.clear(); tsOpen.add(only); }               // (the box's quiet close before it cleared the open card)
      const pre = window.SizesUI && SizesUI.takeTheme ? SizesUI.takeTheme() : null;
      theme = (await Promise.all([E.flush().catch(() => {}), pre || wsApi("theme").then((r) => r.json()).catch(() => null)]))[1];   // a failed save never leaves "Loading…"
      if (!theme && pre) theme = await wsApi("theme").then((r) => r.json()).catch(() => null);
      if (!theme || !theme.roles || !theme.roles.length) {
        // not linked yet (normally done the moment a site is ready): link it now, no question
        body.innerHTML = `<p class="dim small"><span class="spin"></span> Setting up your site's style…</p>`;
        const x = await wsApi("theme/adopt", { method: "POST" });
        if (!x.ok) { body.innerHTML = `<p class="dim">The AI is working on your site. Style opens when it's done.</p>`; return; }
        theme = await (await wsApi("theme")).json().catch(() => null);
        await loadFiles(); E.load();
        if (!theme || !theme.roles || !theme.roles.length) { body.innerHTML = `<p class="dim">Couldn't read this site's style. Ask the AI in the chat for color or font changes.</p>`; return; }
      }
      if (window.SizesUI) { try { theme = await SizesUI.prepare(theme); } catch (e) {} }      // size styles (sizes-ui.js)
      theme._saved = (theme.custom || []).map((x) => x.name);
      if (window.StyleOrder) StyleOrder.load(theme.order);          // the saved order + folders (kept while moves are unsaved)
      pending = {}; fontsPicked = {}; baseCache = null; shownMap = null; extrasAll = false; text = JSON.parse(JSON.stringify(theme.text || {})); textDirty = false; labels = {}; removed = {}; namesDirty = false; cRename = null; tsRename = null;
      // the panel opens at once (2026-11-13: "Style panel sometimes takes too long to load"): which colours the page
      // really uses is worked out in the background, a few at a time, and remembered for this page (reopening is instant)
      const uKey = E.page + "|" + [...theme.roles, ...(theme.extras || [])].map((x) => x.name + "=" + (x.value || "")).join(",");
      if (usageCache[uKey] && Date.now() - usageCache[uKey].t < 120000) { usage = usageCache[uKey].usage; usageName = usageCache[uKey].names; } else { usage = {}; usageName = {}; setTimeout(() => probeLater(uKey), 60); }
      if (!document.getElementById("gs-pair-fonts")) {                // so the font-pair buttons show their own fonts
        const l = document.createElement("link"); l.id = "gs-pair-fonts"; l.rel = "stylesheet";
        l.href = "https://fonts.googleapis.com/css2?" + [...new Set(PAIRS.map((x) => x[1]))].map((f) => "family=" + f.replace(/ /g, "+") + ":wght@600").join("&") + "&display=swap";
        document.head.appendChild(l);
      }
      renderStyle();
    } finally { styLoading--; }
  }
  // brand + accent always show the theme's colour (a black-button site gets real colour), at a shade that reads
  // well on this site's background; everything else keeps its own lightness
  function themed(k, v, P, base) {
    if ((k === "--gs-brand" || k === "--gs-accent") && P.bs > 0) {
      const [, s0, l0] = hslOf(v), bgL = hslOf(base.vars["--gs-bg"] || "#ffffff")[2];
      if (s0 < 0.14) {
        const L = bgL > 0.5 ? (k === "--gs-brand" ? 0.40 : 0.45) : (k === "--gs-brand" ? 0.62 : 0.58);
        return k === "--gs-brand" ? hexOf(P.bh, P.bs, L) : hexOf(P.ah, P.as, L);
      }
    }
    return recolour(v, P, base.bh, base.ah);
  }
  // Which theme colours visibly change THIS page: paint each one a test colour for a moment and count what turns
  // that colour. Colours that change nothing aren't listed, so every swatch in the panel does something.
  let usage = {}, usageName = {}, extrasAll = false;
  const usageCache = {};
  // one colour at a time, a pause between each (the page never freezes, and never shows a probe colour: each one is set and
  // put back inside a single step); then the panel redraws, unless something is being typed in it
  async function probeLater(key) {
    await new Promise((r) => window.requestIdleCallback ? requestIdleCallback(r, { timeout: 500 }) : setTimeout(r, 0));
    if ($("drawer").hidden || !/Styles/.test($("drawerTitle").textContent) || !theme) return;      // closed or another panel meanwhile
    const u = {}, un = {}; probeAll([...theme.roles, ...(theme.extras || [])].map((x) => x.name), u, un);
    usageCache[key] = { usage: u, names: un, t: Date.now() };
    if (uKeyNow() !== key) return;
    usage = u; usageName = un;
    const dr = $("drawer"), typing = dr && dr.contains(document.activeElement) && /INPUT|TEXTAREA|SELECT/.test(document.activeElement.tagName);
    // never under an open colour picker or font list (a redraw would close it): the next redraw uses the result
    const picking = !!document.querySelector(".cpk:not([hidden]), .fpop:not([hidden])");
    if (dr && !dr.hidden && !typing && !picking && $("drawerTitle") && /Styles/.test($("drawerTitle").textContent)) { const y = $("drawerBody").scrollTop; renderStyle(); $("drawerBody").scrollTop = y; }
  }
  const uKeyNow = () => theme ? E.page + "|" + [...theme.roles, ...(theme.extras || [])].map((x) => x.name + "=" + (x.value || "")).join(",") : "";
  // every colour gets its own test colour at once (253, i>>8, i&255 at 99.6%), the page is read once and every colour put back,
  // all in one step (never painted). Was one colour at a time: 512 page-wide restyles on the Bilvo website.
  const PROBE_RX = /rgba\(253, (\d+), (\d+), 0\.99\d*\)/g;
  function probeAll(names, u, un) {
    let d; try { d = $("site").contentDocument; } catch (e) { return; }
    if (!d || !d.body || !names.length) return;
    const els = [...d.body.querySelectorAll("*")].filter((e) => !e.closest("svg") || e.tagName.toLowerCase() === "svg").slice(0, 1800), root = d.documentElement, w = d.defaultView;
    const before = names.map((n) => root.style.getPropertyValue(n)), kinds = {}, bodyW = d.body.clientWidth || 1;
    names.forEach((n) => { u[n] = 0; kinds[n] = {}; });
    const hit = (str) => { const out = []; if (!str || str.indexOf("253, ") < 0) return out; for (const m of str.matchAll(PROBE_RX)) { const n = names[(+m[1] << 8) + +m[2]]; if (n) out.push(n); } return out; };
    try {
      names.forEach((n, i) => root.style.setProperty(n, `rgba(253, ${(i >> 8) & 255}, ${i & 255}, 0.996)`));
      for (const el of els) {
        const cs = w.getComputedStyle(el), seen = {};
        const mark = (list, kind) => list.forEach((n) => { if (!seen[n]) seen[n] = kind; else if (kind === "fill") seen[n] = "fill"; else if (kind === "text" && seen[n] === "line") seen[n] = "text"; });
        mark(hit(cs.color).concat(hit(cs.fill)), "text"); mark(hit(cs.backgroundColor).concat(hit(cs.backgroundImage)), "fill"); mark(hit(cs.borderTopColor).concat(hit(cs.borderBottomColor)), "line");
        const ns = Object.keys(seen); if (!ns.length) continue;
        const btn = !!el.closest("a.btn, .btn, button, [class*=button], [class*=cta]");
        let big = null;
        for (const n of ns) {
          const fill = seen[n] === "fill", text = seen[n] === "text";
          if (fill && !btn && big === null) big = el.getBoundingClientRect().width > bodyW * 0.8;
          const k = fill ? (btn ? "Button color" : big ? "Section background" : "Card background") : text ? (btn ? "Button text" : "Text") : "Lines and borders";
          u[n]++; kinds[n][k] = (kinds[n][k] || 0) + (fill && big ? 3 : 1);
        }
      }
    } finally { names.forEach((n, i) => { if (before[i]) root.style.setProperty(n, before[i]); else root.style.removeProperty(n); }); }
    // every way it is used, most used first (labelOf keeps a role's own name while it is used for that role at all)
    names.forEach((n) => { un[n] = Object.entries(kinds[n]).sort((a, b) => b[1] - a[1]).map((x) => x[0]); });
  }
  const visible = (n) => !(n in usage) || usage[n] > 0;
  let baseCache = null;
  function baseColours() {
    if (baseCache) return baseCache;
    const vars = {};
    [...theme.roles, ...theme.extras].forEach((x) => { if (!/font/.test(x.name)) vars[x.name] = shown(x.name); });
    const sat = (h) => hslOf(h)[1];
    const bh = vars["--gs-brand"] && sat(vars["--gs-brand"]) >= 0.14 ? hslOf(vars["--gs-brand"])[0] : null;
    const ah = vars["--gs-accent"] && sat(vars["--gs-accent"]) >= 0.14 ? hslOf(vars["--gs-accent"])[0] : null;
    return (baseCache = { vars, bh, ah: ah != null && bh != null && hueDist(ah, bh) > 25 ? ah : null });
  }
  // Custom fonts (2026-11-10: "custom font adding option should be a unique option in the settings panel"): the site's
  // own uploaded or linked fonts have their own place in Styles; every font list then offers them (fontpick.js "Your own fonts")
  const CF_UP = '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 16V4M7 9l5-5 5 5M5 20h14"/></svg>';
  const CF_LINK = '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M10 14a4 4 0 0 0 5.66 0l3-3a4 4 0 0 0-5.66-5.66l-1 1"/><path d="M14 10a4 4 0 0 0-5.66 0l-3 3a4 4 0 0 0 5.66 5.66l1-1"/></svg>';
  // 2026-11-10: "instead of showing everything for Custom font, add a Plus icon… add custom font from a modal":
  // the section is the list + a "+"; Upload / Add a link live in a small window
  function cfSection() {
    return `<section class="sty-sec" id="cfSec"><div class="cf-h"><h5>Custom fonts</h5><button type="button" class="pg-plus cf-add" data-cfadd title="Add a custom font" aria-label="Add a custom font"><svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true"><path d="M12 5v14M5 12h14"/></svg></button></div>
      <div class="cf-list"><p class="cf-empty">Loading…</p></div></section>`;
  }
  function cfModal(after) {
    const w = document.createElement("div"); w.className = "dlg-wrap gsd";
    w.innerHTML = `<div class="dlg cf-dlg" role="dialog" aria-modal="true" aria-label="Add a custom font"><button type="button" class="ibtn st-x" aria-label="Close">✕</button>
      <h3>Add a custom font</h3><p class="cf-lead">It then shows in every font list on this site.</p>
      <div class="cf-opts"><button type="button" class="cf-opt" data-cfup>${CF_UP}<b>Upload a file</b><span>.woff2, .woff, .ttf or .otf, up to 8 MB</span></button>
        <button type="button" class="cf-opt" data-cflink>${CF_LINK}<b>Add from a link</b><span>Google Fonts, Bunny Fonts, Fontshare…</span></button></div>
      <form class="cf-form" hidden><label>Link to the font<input name="u" placeholder="https://fonts.bunny.net/css?family=…" autocomplete="off" spellcheck="false" required></label>
        <label>Font name <i>(as the font site shows it)</i><input name="n" placeholder="e.g. Satoshi" autocomplete="off" spellcheck="false"></label>
        <div class="cf-fa"><button type="button" class="btn sm" data-cfback>Back</button><button type="submit" class="btn sm light">Add font</button></div></form>
      <p class="cf-note">Use fonts you have the right to use on a website.</p></div>`;
    document.body.appendChild(w);
    const q = (x) => w.querySelector(x), form = q(".cf-form"), opts = q(".cf-opts");
    const close = () => { w.remove(); document.removeEventListener("keydown", key, true); };
    const key = (e) => { if (e.key === "Escape") { e.preventDefault(); close(); } };
    document.addEventListener("keydown", key, true);
    q(".st-x").onclick = close; w.onclick = (e) => { if (e.target === w) close(); };
    q("[data-cfup]").onclick = () => {
      const fi = document.createElement("input"); fi.type = "file"; fi.accept = ".woff2,.woff,.ttf,.otf"; fi.multiple = true;
      fi.onchange = async () => {
        const lab = q("[data-cfup] b"); lab.textContent = "Adding…"; let n = 0, last = null;
        for (const f of fi.files) { const x = await FontPick.addFile(f); if (x) { n++; last = x; } }
        lab.textContent = "Upload a file";
        if (n) { close(); if (window.toast) toast(n === 1 ? `“${last.family}” added. Pick it in any font list.` : `${n} font files added. Pick them in any font list.`); after(); }
      };
      fi.click();
    };
    q("[data-cflink]").onclick = () => { opts.hidden = true; form.hidden = false; form.u.focus(); };
    q("[data-cfback]").onclick = () => { form.reset(); form.hidden = true; opts.hidden = false; };
    form.onsubmit = async (e) => {
      e.preventDefault(); const b = form.querySelector("button[type=submit]"); b.disabled = true; b.textContent = "Adding…";
      const x = await FontPick.addLink(form.u.value.trim(), form.n.value.trim());
      b.disabled = false; b.textContent = "Add font";
      if (x) { close(); if (window.toast) toast(`“${x.family}” added. Pick it in any font list.`); after(); }
    };
  }
  function cfWire(body) {
    const sec = body.querySelector("#cfSec"); if (!sec || !window.FontPick || !FontPick.own) return;
    const list = sec.querySelector(".cf-list");
    const draw = async (fresh) => {
      const fs = await FontPick.own(fresh); if (!sec.isConnected) return;
      const fams = [...new Map(fs.map((x) => [x.family, x])).values()];
      list.innerHTML = fams.length ? fams.map((x) => {
        const ws = fs.filter((y) => y.family === x.family && y.kind === "file").map((y) => (y.weight || "400") + (y.style === "italic" ? " italic" : ""));
        return `<div class="cf-row"><b style="font-family:'${esc(x.family)}', system-ui">${esc(x.family)}</b><i>${x.kind === "file" ? "Uploaded" + (ws.length ? " · " + ws.join(", ") : "") : "Web font"}</i>`
          + `<button type="button" class="cf-x" data-cfx="${esc(x.family)}" title="Remove this font" aria-label="Remove ${esc(x.family)}"><svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><path d="M6 6l12 12M18 6L6 18"/></svg></button></div>`;
      }).join("") : `<p class="cf-empty">No custom fonts yet. Add one with +.</p>`;
      list.querySelectorAll("[data-cfx]").forEach((b) => b.onclick = async () => {
        const f = b.dataset.cfx;
        if (window.gsConfirm && !await gsConfirm(`Text that uses “${f}” shows its fallback font instead.`, { title: "Remove this font?", yes: "Remove font", danger: true })) return;
        await FontPick.removeOwn(f); draw(true); if (window.toast) toast(`“${f}” removed.`);
      });
    };
    draw();
    sec.querySelector("[data-cfadd]").onclick = () => cfModal(() => draw(true));
  }
  E.openCustomFonts = async () => {
    if (!document.getElementById("cfSec")) { openStyle(); for (let i = 0; i < 40 && !document.getElementById("cfSec"); i++) await new Promise((r) => setTimeout(r, 100)); }
    const s = document.getElementById("cfSec"); if (!s) return;
    s.scrollIntoView({ block: "start", behavior: "smooth" }); s.classList.add("cf-flash"); setTimeout(() => s.classList.remove("cf-flash"), 1600);
  };
  function renderStyle() {
    const body = styHost || $("drawerBody"), byName = Object.fromEntries([...theme.roles, ...theme.fonts, ...theme.extras].map((x) => [x.name, x]));
    const val = (n) => pending[n] ?? shown(n);
    const EXPECT = { "--gs-bg": /background/i, "--gs-surface": /background/i, "--gs-dark": /background/i, "--gs-text": /text/i, "--gs-muted": /text/i,
      "--gs-on-brand": /text/i, "--gs-on-dark": /text/i, "--gs-brand": /button|text/i, "--gs-accent": /./, "--gs-border": /line/i };
    const labelOf = (n, lab) => {
      const ks = [].concat(usageName[n] || []).filter(Boolean), u = ks[0];
      if (!u) return lab;
      if (/^--gs-c\d+$/.test(n)) return u;                                    // extras: say what they color
      if (n === "--gs-brand" || n === "--gs-accent") return lab;              // the brand keeps its name
      // a role used differently: say how. Used for its own job too, it keeps its name (video tutorial 2026-12-03: the white
      // background, also the colour of 109 white texts, read "Text" next to "Text and headings")
      return EXPECT[n] && !ks.some((k) => EXPECT[n].test(k)) ? u : lab;
    };
    const seenLab = {};
    const uniq = (l) => { seenLab[l] = (seenLab[l] || 0) + 1; return seenLab[l] > 1 ? `${l} ${seenLab[l]}` : l; };
    const undo = (n) => n in pending ? `<button class="sty-undo" data-unpend="${n}" title="Back to the original">${'<svg viewBox="0 0 24 24" width="12" height="12" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M20.5 5.5H9.5C5.78672 5.5 3 8.18503 3 12" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="1.5"/><path d="M3.5 18.5H14.5C18.2133 18.5 21 15.815 21 12" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="1.5"/><path d="M18.5 3C18.5 3 21 4.84122 21 5.50002C21 6.15882 18.5 8 18.5 8" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="1.5"/><path d="M5.49998 16C5.49998 16 3.00001 17.8412 3 18.5C2.99999 19.1588 5.5 21 5.5 21" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="1.5"/></svg>'}</button>` : "";
    // a colour with its opacity (2026-11-16: "same color opacity option here like side panel"); the pencil opens the
    // picker ("no option to edit … these colors": the whole row always opened it, nothing said so)
    const alphaOfN = (n) => n in pending ? alphaOf(pending[n]) : (shownA && n in shownA ? shownA[n] : 100);
    // a colour's name: typed now, else the customer's own name, else what the design calls it (QA 2026-11-18: any colour renames)
    // worked out ONCE per colour per draw (batch 5, 2026-11-18: every name showed " 2" — the row asked twice and uniq() counts calls)
    const cNames = {};
    const cName = (n, lab, own) => labels[n] != null ? labels[n] : (n in cNames ? cNames[n] : (cNames[n] = own || (byName[n] || {}).named ? lab : uniq(labelOf(n, lab))));
    const row = (n, lab, own) => `<label class="sty-c${own ? " own" : ""}"><span class="sty-sw" style="background:${esc(toHex(val(n)))}${alphaOfN(n) < 100 ? ";opacity:" + Math.max(.15, alphaOfN(n) / 100) : ""}"><input type="color" data-v="${n}" data-alpha="${alphaOfN(n)}" value="${toHex(val(n))}"></span>
      <span class="sty-cn">${own || cRename === n ? `<input class="sty-name" data-cname="${n}" value="${esc(cName(n, lab, own))}" maxlength="30" aria-label="Color name">` : `<b title="${esc(cName(n, lab, own))}">${esc(cName(n, lab, own))}</b>`}</span>${undo(n)}<span class="sty-meta"><code>${esc(toHex(val(n)).toUpperCase())}${alphaOfN(n) < 100 ? `<em> ${alphaOfN(n)}%</em>` : ""}</code>${usage[n] ? `<button type="button" class="sty-use" data-cfind="${n}" title="Show where it is used">${usage[n]} on this page</button>` : ""}</span><button type="button" class="sty-x sty-edit" data-cedit="${n}" title="Edit this color" aria-label="Edit this color"><svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 20h4L19 9l-4-4L4 16z"/><path d="M13.5 6.5l4 4"/></svg></button><button class="sty-x sty-dup" data-cdup="${n}" title="Duplicate this color" aria-label="Duplicate this color"><svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round" aria-hidden="true"><rect x="8" y="8" width="12" height="12" rx="2.5"/><path d="M16 8V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h2"/></svg></button>${own ? `<button class="sty-x" data-cx="${n}" title="Remove this color">×</button>` : ""}<button type="button" class="sty-more" data-cmore="${n}" title="Rename, find, duplicate or delete" aria-label="More for this color"><svg viewBox="0 0 24 24" width="15" height="15" fill="currentColor" aria-hidden="true"><circle cx="5.5" cy="12" r="1.6"/><circle cx="12" cy="12" r="1.6"/><circle cx="18.5" cy="12" r="1.6"/></svg></button></label>`;
    const fontSel = (n, lab) => {
      const cur = famOf(pending[n] || (byName[n] || {}).value);
      return `<div class="sty-f"><span>${esc(lab)}</span>${undo(n)}<button class="sty-ff" data-fp="${n}"><b style="font-family:'${esc(cur)}'">${esc(cur || "Choose a font")}</b><svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2"><path d="M18 9.00005C18 9.00005 13.5811 15 12 15C10.4188 15 6 9 6 9" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="1.5"/></svg></button></div>`;
    };
    const ct = contrast(toHex(val("--gs-text")), toHex(val("--gs-bg")));
    const roles = theme.roles.filter((x) => MAIN.includes(x.name) && visible(x.name) && !(x.name in removed)), more = theme.roles.filter((x) => !MAIN.includes(x.name) && visible(x.name) && !(x.name in removed));
    // other shades: only the ones this page uses (known once the page is read), most used first; 12, then "Show all"
    const extrasUsed = theme.extras.filter((x) => usage[x.name] > 0 && !(x.name in removed)).sort((a, b) => usage[b.name] - usage[a.name]), extras = extrasAll ? extrasUsed : extrasUsed.slice(0, 12);
    const base = baseColours();
    const hf = famOf(pending["--gs-font-heading"] || (byName["--gs-font-heading"] || {}).value), bf = famOf(pending["--gs-font-body"] || (byName["--gs-font-body"] || {}).value);
    const n = Object.keys(pending).filter((k) => k !== "--gs-on-brand").length + (textDirty ? 1 : 0) + (namesDirty ? 1 : 0) + Object.keys(removed).length + (window.SizesUI && SizesUI.dirty() ? 1 : 0) + (SOn() && StyleOrder.dirty() ? 1 : 0);
    if (!n) E.styPreset = null;
    const CHK = '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M5 14L8.5 17.5L19 6.5" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="1.5"/></svg>';
    // Style panel v2 (2026-10-22: "make it far better and usable"): themes as little previews of the site, colours as
    // rows you click, font pairs written in their own fonts, and one sticky bar that says what is unsaved.
    // what each kind of text looks like now on this page: the first one found, and how many there are
    let sd = null; try { sd = $("site").contentDocument; } catch (e) {}
    // (Editor feedback 2026-11-14 #5: "only the three default heading styles appear"): a heading or paragraph style shows even
    // when this page has none of it, read from a hidden sample, so it can be set before it's used
    // a heading / paragraph kind is ALWAYS read from a sample at the page's top level, never from the first one found (an eyebrow
    // label made Paragraph read 12px; 2026-11-18 "3 different data"): the same sample the Text style list and picking use
    const now = (sel) => { const kindSel = /^(h[1-6]|p)$/.test(String(sel).split(",")[0].trim()); let el = !kindSel && sd && sd.body && [...sd.body.querySelectorAll(sel)].find((x) => x.offsetParent !== null && x.textContent.trim()), probe = null;
      if (!el) { const tg = String(sel).split(",")[0].trim(); if (!sd || !sd.body || !/^(h[1-6]|p)$/.test(tg)) return null;
        probe = el = sd.createElement(tg); el.textContent = "Ag"; el.setAttribute("aria-hidden", "true"); el.setAttribute("data-gs-ed-probe", ""); el.style.cssText = "position:absolute!important;left:-9999px!important;visibility:hidden!important"; sd.body.appendChild(el); }
      try { const r = look_(el, sel, !!probe); if (kindSel && sd && sd.body) r.n = sd.body.querySelectorAll(sel).length; return r; } finally { if (probe) probe.remove(); } };
    const look_ = (el, sel, probe) => {
      const c = sd.defaultView.getComputedStyle(el), fs = parseFloat(c.fontSize);
      return { fam: c.fontFamily.split(",")[0].replace(/["']/g, "").trim(), weight: c.fontWeight, style: c.fontStyle, size: Math.round(fs), lh: c.lineHeight === "normal" ? "1.2" : String(Math.round(parseFloat(c.lineHeight) / fs * 100) / 100),
               ls: c.letterSpacing === "normal" ? "0" : String(Math.round(parseFloat(c.letterSpacing) / fs * 1000) / 1000), case: c.textTransform, n: probe ? 0 : sd.body.querySelectorAll(sel).length }; };
    const dev = tsDev || E.dev || "desktop";
    const DEV_IC = { desktop: '<rect x="3" y="4" width="18" height="12" rx="2"/><path d="M8 20h8M12 16v4"/>', tablet: '<rect x="5" y="3" width="14" height="18" rx="2"/><path d="M11 18h2"/>', phone: '<rect x="7" y="3" width="10" height="18" rx="2"/><path d="M11 18h2"/>' };
    const famShown = (v) => !v ? "" : v.startsWith("var(") ? (v.includes("heading") ? hf : bf) : famOf(v);
    const tsRow = ([k, lab, sel]) => {
      const all = text[k] || {}; if (all.hidden) return ""; let cur = now(sel); if (!cur && !Object.keys(all).length) return "";
      const t = dev === "desktop" ? all : all[dev] || {};
      // tablet / phone carry the desktop values unless changed there (QA 2026-11-18: "Font, line height and letter spacing set
      // on desktop don't carry to tablet/phone" — they did on the site, but the panel showed "As designed" and the canvas)
      const inh = dev === "phone" ? Object.assign({}, all, all.tablet || {}) : dev === "tablet" ? Object.assign({}, all) : {};
      delete inh.tablet; delete inh.phone; delete inh.name; delete inh.tag;
      const from = dev === "phone" && all.tablet && Object.keys(all.tablet).length ? "From tablet" : "From desktop";
      if (dev !== "desktop" && Object.keys(inh).length) { cur = Object.assign({}, cur || {});
        if (inh.font) cur.fam = famShown(inh.font); if (inh.size) cur.size = parseFloat(inh.size); if (inh.weight) cur.weight = inh.weight;
        if (inh.lh) cur.lh = inh.lh; if (inh.ls) cur.ls = parseFloat(inh.ls); if (inh.case) cur.case = inh.case; }
      // G3 phase 1: on a phone a big heading with no phone size gets the published site's smaller size (SCALE): said so
      const srcOn = !!(window.GS && GS.can && GS.can("devsrc")), DNm = (id) => (window.Devices && Devices.get(id) || {}).name || id[0].toUpperCase() + id.slice(1);
      // Auto text sizes on (G3 phase 2): the Auto size of this style on tablet / phone (the phone shrink above is then not used)
      const autoOn_ = !!(window.Devices && Devices.autoOn && Devices.autoOn());
      const autoOf = (sty) => autoOn_ && dev !== "desktop" ? ((Devices.textAuto({ [k]: sty })[k] || {})[dev] || null) : null, autoA = autoOf(all);
      const autoSz = autoOn_ ? (autoA && !t.size ? autoA.size : null) : srcOn && dev === "phone" && !t.size && window.Devices && Devices.phoneScale ? Devices.phoneScale(k, all) : null;
      if (autoSz) { cur = Object.assign({}, cur || {}); cur.size = parseFloat(autoSz); if (autoA && autoA.lh && !t.lh) cur.lh = autoA.lh; }
      // where each number comes from on this device: own (a dot resets it) or from a bigger device (grey, its title says which)
      const srcAt = (n) => {
        if (!srcOn) return { attr: "", dot: "", title: "" };
        const fromDev = dev === "phone" && all.tablet && all.tablet[n] != null ? "tablet" : "desktop", fv = fromDev === "tablet" ? all.tablet[n] : all[n];
        const back = autoOn_ && n === "size" && t[n] ? autoOf(Object.assign({}, all, { [dev]: Object.assign({}, t, { size: undefined }) })) : null;
        if (t[n] != null && t[n] !== "") { const tt = dev === "desktop" ? "Back to the design" : back && back.size ? `Back to Auto (${back.size})` : fv != null && fv !== "" ? `Use the ${DNm(fromDev)} value (${fv})` : n === "size" && dev === "phone" && Devices.phoneScale(k, Object.assign({}, all, { phone: {} })) ? `Back to Auto (${Devices.phoneScale(k, Object.assign({}, all, { phone: {} }))})` : "Back to the design";
          return { attr: ' data-src="own"', title: "", dot: `<span class="fd-dot" data-tsfr="${k}" data-tn="${n}" role="button" title="${esc(tt)}" aria-label="${esc(tt)}"></span>` }; }
        if (n === "size" && autoSz) { const fromT = dev === "phone" && all.tablet && all.tablet.size, big = fromT ? all.tablet.size : all.size;
          return { attr: ' data-src="auto"', dot: '<span class="src-auto" aria-hidden="true">Auto</span>', title: autoOn_ ? `Auto · ${autoSz} (${DNm(fromT ? "tablet" : "desktop")} ${big} shrinks on smaller screens)` : `Auto on phones: big headings shrink (${DNm(all.tablet && all.tablet.size ? "tablet" : "desktop")} ${big} → ${autoSz})` }; }
        if (dev !== "desktop" && fv != null && fv !== "") return { attr: ' data-src="inh"', dot: "", title: `From ${DNm(fromDev)} · ${fv}` };
        return { attr: "", dot: "", title: "" };
      };
      const fam = famShown(t.font) || (cur && cur.fam) || "", sz = t.size ? parseFloat(t.size) : cur && cur.size, wt = t.weight || (cur && cur.weight);
      const lh = t.lh || (cur && cur.lh), ls = t.ls ? parseFloat(t.ls) : cur && +cur.ls, cs = t.case || (cur && cur.case) || "none", open = tsOpen.has(k), set = Object.keys(all).filter((x) => x !== "name").length, own = /^u-/.test(k);
      // Weight with the italics the font really has (QA 2026-11-22 B10): an uploaded font's italic files show as "400 · Regular
      // Italic"; picking one sets weight + style (font-style: italic). The list of uploads may still be loading: drawn again then.
      const ital = window.FontPick && FontPick.italics ? FontPick.italics(fam) : [];
      if (ital === null && window.FontPick && !tsItalWait) { tsItalWait = true; FontPick.own().then(() => { const b_ = styHost || $("drawerBody"); if (b_ && b_.querySelector(".ts-list")) renderStyle(); }).catch(() => {}); }
      // the Italic switch beside Weight (B19, step 5; only when the workspace supports it): one value with the Weight list's
      // italics (t.style). The list keeps "700 · Bold Italic" for uploaded fonts with italic files; a Google font's italic shows
      // on the switch only. Off = as designed / the bigger device's (t.style removed), or "normal" over a design italic.
      const capI = !!(window.Inspector && Inspector.canItal && Inspector.canItal());
      const itBase = (dev !== "desktop" && inh.style) || (t.style ? "normal" : (cur && cur.style) || "normal");
      const itOn = (t.style || itBase) !== "normal";
      const wCur = String(t.weight || "") + (t.style === "italic" && (!capI || (ital || []).length) ? " italic" : "");
      const itWarn = capI && itOn && fam && window.Inspector && Inspector.fakeItal && Inspector.fakeItal(fam, sd);
      const wOpts = [["", false], ...["300", "400", "500", "600", "700", "800", "900"].flatMap((w) => [[w, false], ...((ital || []).includes(w) || wCur === w + " italic" ? [[w, true]] : [])])];
      // a number with its unit picker (line height em px %, letter spacing em px): the unit is part of the saved value
      const uinp = (n, pre, title, v, ph, units, step) => { const m = /^(-?[\d.]+)\s*(px|rem|em|%)?$/.exec(String(v || "")), u = m ? (m[2] || "") : (n === "ls" ? "em" : n === "size" ? "px" : "");
        const sm = srcAt(n);
        return `<div class="ts-col"><em>${title}</em><label class="nf ts-in ts-u"${sm.attr} title="${esc(sm.title ? title + " · " + sm.title : title)}">${sm.dot}<input inputmode="decimal" data-ts="${k}" data-tn="${n}" value="${m ? m[1] : ""}" placeholder="${ph ?? ""}" data-step="${u === "px" ? 1 : u === "%" ? 5 : step}" aria-label="${title}"><span class="ts-ub">${(units.find((x) => x[0] === u) || units[0])[1]}<select data-tsu="${k}" data-tn="${n}" aria-label="${title} unit">${units.map(([x, l]) => `<option value="${x}"${x === u ? " selected" : ""}>${l}</option>`).join("")}</select></span></label></div>`; };
      const inp = (n, v, ph, unit, step) => `<label class="nf ts-in"><input inputmode="decimal" data-ts="${k}" data-tn="${n}" value="${v ?? ""}" placeholder="${ph ?? ""}" data-step="${step || 1}"><i>${unit}</i></label>`;
      return `<div class="ts${open ? " open" : ""}${set ? " set" : ""}" data-tsrow="${k}"${own && !SOn() ? ` draggable="true" title="Drag to reorder"` : ""}><button type="button" class="ts-more" data-tsmore="${k}" title="Find, rename, duplicate or delete" aria-label="More for this style"><svg viewBox="0 0 24 24" width="15" height="15" fill="currentColor" aria-hidden="true"><circle cx="5.5" cy="12" r="1.6"/><circle cx="12" cy="12" r="1.6"/><circle cx="18.5" cy="12" r="1.6"/></svg></button>
        ${tsRename === k ? `<div class="ts-h">` : `<button class="ts-h" data-tso="${k}">`}${tsRename === k ? `<input class="sty-name ts-rn" data-tsrn="${k}" value="${esc(all.name || lab)}" maxlength="30" aria-label="Style name">` : `<b title="${esc(all.name || lab)}" style="font-family:'${esc(fam)}', system-ui;font-weight:${esc(wt || 400)}">${esc(all.name || lab)}</b>`}
          <i>${esc([fam, wt ? wt + (t.style === "italic" ? " italic" : "") : "", sz ? sz + "px" : ""].filter(Boolean).join(" · "))}</i>${set ? `<span class="ts-dot" title="Changed in this site's style"></span>` : ""}<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2"><path d="M18 9.00005C18 9.00005 13.5811 15 12 15C10.4188 15 6 9 6 9" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="1.5"/></svg>${tsRename === k ? "</div>" : "</button>"}
        ${open ? `<div class="ts-b">
          ${(() => {                     // one tidy top row (2026-11-14: "make these look nice, icons instead of text" + "the device
            // selection … looks out of place"): the screen sizes as one switch, the style's actions as small icon buttons
            const ICO = (d) => `<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
            const DUP = '<rect x="8" y="8" width="12" height="12" rx="2.5"/><path d="M16 8V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h2"/>';
            const RST = '<path d="M4 12a8 8 0 1 0 2.3-5.6"/><path d="M4 4v4h4"/>', DEL = '<path d="M4 7h16M9 7V5a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2M6.5 7l1 12a1 1 0 0 0 1 1h7a1 1 0 0 0 1-1l1-12"/>';
            const BACK = '<path d="M9 14L4 9l5-5"/><path d="M4 9h11a5 5 0 0 1 0 10h-3"/>';
            const DN = { desktop: "Desktop: every screen", tablet: "Tablet: tablets and phones", phone: "Phone only" };
            const acts = [dev !== "desktop" && Object.keys(t).length ? `<button type="button" class="ts-ab" data-tsd="${k}" title="Use the desktop values on ${dev}" aria-label="Use the desktop values on ${dev}">${ICO(BACK)}</button>` : "",
              `<button type="button" class="ts-ab" data-tsdup="${k}" title="Duplicate this style" aria-label="Duplicate this style">${ICO(DUP)}</button>`,
              own ? `<button type="button" class="ts-ab danger" data-tsr="${k}" title="Remove this style" aria-label="Remove this style">${ICO(DEL)}</button>`
                : set ? `<button type="button" class="ts-ab" data-tsr="${k}" title="Reset to the design" aria-label="Reset to the design">${ICO(RST)}</button>` : ""].join("");
            return `<div class="ts-top"><div class="ts-devs" role="group" aria-label="Screen size">${["desktop", "tablet", "phone"].map((v) => `<button type="button" data-tsdev="${v}" class="${dev === v ? "on" : ""}${v !== "desktop" && all[v] ? " has" : ""}" title="${DN[v]}" aria-label="${DN[v]}" aria-pressed="${dev === v}">${ICO(DEV_IC[v])}</button>`).join("")}</div>
              <div class="ts-acts">${acts}</div></div>${dev === "desktop" ? "" : `<p class="ts-devnote">${dev === "tablet" ? "Changes here are for tablets and phones" : "Changes here are for phones only"}</p>`}`;
          })()}
          ${own ? `<div class="ts-r"><span>Name</span><input class="sty-name ts-nm" data-tsname="${k}" value="${esc(t.name || all.name || "")}" maxlength="30" aria-label="Style name"></div>` : ""}
          ${own && window.Inspector && Inspector.tagDrop ? `<div class="ts-r"><span>Tag</span>${Inspector.tagDrop(k, all.tag || "")}</div>` : ""}
          <div class="ts-r"><span>Font</span><button class="sty-ff" data-tsf="${k}">${fam ? `<b style="font-family:'${esc(fam)}', system-ui">${esc(t.font ? fam : (inh.font ? from : "As designed") + " · " + fam)}</b>` : `<b>As designed</b>`}<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2"><path d="M18 9.00005C18 9.00005 13.5811 15 12 15C10.4188 15 6 9 6 9" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="1.5"/></svg></button></div>
          <div class="ts-r"><span>Weight</span><label class="sf ts-sel"><select data-ts="${k}" data-tn="weight"${capI && (ital || []).length ? " data-itl" : ""}>${wOpts.map(([w, it]) => { const v = w + (it ? " italic" : "");
            // (B19: italic with no weight of its own is "As designed · Italic", picked — not a list matching nothing)
            const edge = capI && !w && !t.weight && t.style === "italic";
            return `<option value="${v}"${wCur === v || edge ? " selected" : ""}>${w ? w + " · " + ({ 300: "Light", 400: "Regular", 500: "Medium", 600: "Semibold", 700: "Bold", 800: "Extra bold", 900: "Black" })[w] + (it ? " Italic" : "") : (inh.weight ? from : "As designed") + (cur && cur.weight ? " · " + cur.weight : "") + (edge ? " · Italic" : "")}</option>`; }).join("")}</select><svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2"><path d="M18 9.00005C18 9.00005 13.5811 15 12 15C10.4188 15 6 9 6 9" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="1.5"/></svg></label>${capI ? `<button type="button" class="lk it-tg${itOn ? " on" : ""}" data-tsit="${k}" data-base="${esc(itBase)}" aria-pressed="${itOn}" title="${itOn ? "Italic is on: click for upright letters" : "Italic"}" aria-label="Italic"><svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true"><path d="M10 4.5h8M6 19.5h8M14.6 4.5l-5.2 15"/></svg></button>` : ""}${itWarn ? `<p class="ty-warn" data-itwarn>This font has no italic letters, so browsers slant it (fake italic).</p>` : ""}</div>
          <div class="ts-r"><span>Size</span><div class="ts-cols ts-one">${uinp("size", "", "Font size", t.size, cur && cur.size, [["px", "px"], ["em", "em"], ["rem", "rem"], ["%", "%"]], 1).replace(/<em>[^<]*<\/em>/, "")}</div></div>
          <div class="ts-r ts-two"><span>Spacing</span><div class="ts-cols">${uinp("lh", "Line", "Line height", t.lh, cur && cur.lh, [["", "em"], ["px", "px"], ["%", "%"]], 0.05)}${uinp("ls", "Letter", "Letter spacing", t.ls, cur && cur.ls != null ? +(+cur.ls).toFixed(3) : "", [["em", "em"], ["rem", "rem"], ["px", "px"]], 0.005)}</div></div>
          <div class="ts-r"><span>Transform</span><label class="sf ts-sel"><select data-tscs="${k}" aria-label="Text transform">${[["", "As designed"], ["none", "None"], ["uppercase", "UPPERCASE"], ["lowercase", "lowercase"], ["capitalize", "Capitalize Each Word"]].map(([v, l]) => `<option value="${v}"${(t.case || "") === v ? " selected" : ""}>${l}</option>`).join("")}</select><svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2"><path d="M18 9.00005C18 9.00005 13.5811 15 12 15C10.4188 15 6 9 6 9" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="1.5"/></svg></label></div>
          <div class="ts-r"><span>Line</span><div class="segs ts-deco">${[["none", "Aa", "No line"], ["underline", "<u>U</u>", "Underline"], ["line-through", "<s>S</s>", "Strike through"], ["overline", "<span style=\"text-decoration:overline\">O</span>", "Line above"]].map(([v, l, tt]) => `<button data-tsdeco="${k}" data-v="${v}" class="${(t.deco || (cur && cur.deco) || "none") === v ? "on" : ""}" title="${tt}">${l}</button>`).join("")}</div></div>
          <div class="ts-r"><span>Align</span><div class="segs ts-al">${[["left", "Left", "M4 6h16M4 10h10M4 14h16M4 18h10"], ["center", "Centre", "M4 6h16M7 10h10M4 14h16M7 18h10"], ["right", "Right", "M4 6h16M10 10h10M4 14h16M10 18h10"], ["justify", "Justify", "M4 6h16M4 10h16M4 14h16M4 18h16"]].map(([v, l, d]) => `<button data-tsal="${k}" data-v="${v}" class="${t.align === v ? "on" : ""}" title="${l}${t.align === v ? " (click again: as designed)" : ""}" aria-label="${l}"><svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><path d="${d}"/></svg></button>`).join("")}</div></div>
          <div class="ts-r"><span>Balance</span><div class="segs ts-wrap">${[["", "Auto", "Lines break the way the site's design says"], ["balance", "Balance", "Evens out the line lengths, so a heading never ends with one lonely word"]].map(([v, l, tt]) => `<button data-tswrap="${k}" data-v="${v}" class="${(t.wrap || "") === v ? "on" : ""}" title="${tt}">${l}</button>`).join("")}</div></div>

        </div>` : ""}</div>`;
    };
    // other fonts: one that only follows the headings or body font (var(--gs-font-heading)) changes with it, so it isn't a row;
    // one without a name gets a readable one, never the code name (2026-11-14: "Style panel looks so buggy")
    const otherFonts = theme.fonts.filter((f) => !["--gs-font-heading", "--gs-font-body"].includes(f.name) && (f.name in pending || !/^\s*var\(\s*--gs-font-(heading|body)\s*\)\s*$/.test(f.value || "")));
    const fontLabel = (n) => { const w = n.replace(/^--gs-font-?/, "").replace(/[-_]+/g, " ").trim(); return w ? w[0].toUpperCase() + w.slice(1) + " font" : "Font"; };
    const allColours = [...roles, ...more], custom = (theme.custom || []).filter((x) => !(x.name in removed));
    const mine = Object.keys(text).filter((k) => /^u-/.test(k) && !text[k].hidden).map((k) => [k, text[k].name || k.slice(2), ".gs-ts-" + k]);
    // G2: one ordered list per kind (folders inside) when the workspace supports it; without a saved order = today's order
    const so = SOn(), tsBy = Object.fromEntries([...TS, ...mine].map((r) => [r[0], r]));
    soDef.text = [...TS.map((r) => r[0]), ...Object.keys(text).filter((k) => /^u-/.test(k))];
    soDef.colors = [...allColours.map((x) => x.name), ...custom.map((x) => x.name)];
    const tsLab = (k) => (text[k] && text[k].name) || (tsBy[k] || [])[1] || k;
    const tsHtml = so ? StyleOrder.list("text", soDef.text, (k) => tsBy[k] ? tsRow(tsBy[k]) : "", tsLab) : TS.map(tsRow).join("") + mine.map(tsRow).join("");
    // colours: today's layout (Colors, Your colors, Other shades) until the first move or folder; then one list in that order,
    // with any extra shade that was placed in it (the rest stay in "Other shades", most used first, as before)
    const cBy = {}; allColours.forEach((x) => { cBy[x.name] = () => row(x.name, x.label); }); custom.forEach((x) => { cBy[x.name] = () => row(x.name, labels[x.name] || x.label, true); });
    const placed = so && StyleOrder.has("colors") ? new Set(StyleOrder.view("colors", soDef.colors).d.order.filter((k) => /^--gs-c\d+$/.test(k))) : new Set();
    theme.extras.forEach((x) => { if (placed.has(x.name) && !(x.name in removed)) cBy[x.name] = () => row(x.name, x.label); });
    const cWrap = (n, h, loose) => so ? StyleOrder.row("colors", n, h, cLabel(n), loose) : h;
    const colHtml = so && StyleOrder.has("colors")
      ? `<div class="sty-list">${StyleOrder.list("colors", soDef.colors, (k) => cBy[k] ? cBy[k]() : "", cLabel)}</div>`
      : `<div class="sty-list">${allColours.map((x) => cWrap(x.name, row(x.name, x.label))).join("")}</div>
        ${custom.length ? `<h6>Your colors</h6><div class="sty-list">${custom.map((x) => cWrap(x.name, row(x.name, labels[x.name] || x.label, true))).join("")}</div>` : ""}`;
    const extrasShown = extras.filter((x) => !placed.has(x.name));
    // Style panel v3 (2026-10-24: "more organized"): 1 fonts and a style per kind of text, 2 the colour
    // variables, 3 the one-click colour themes and font pairs
    body.innerHTML = `<div class="sty">
      <section class="sty-sec"><h5>Text styles</h5>
        ${window.Devices && Devices.autoCan && Devices.autoCan() ? `<label class="sty-shtg ts-autosw" title="Sizes you set shrink by themselves on smaller screens (92px → 73px on tablet, 54px on phone). 16px and smaller stay as they are. A size you set on a tablet or phone always wins."><span>Auto-size text on tablet and phone</span><input type="checkbox" id="tsAutoSw"${Devices.autoOn() ? " checked" : ""} aria-label="Auto-size text on tablet and phone"><i aria-hidden="true"></i></label>` : ""}
        <div class="ts-list">${tsHtml}</div>
        ${so ? `<div class="so-adds"><button class="sty-add" id="tsAdd">${PLUS}<span>Add text style</span></button>${StyleOrder.newBtn("text")}</div>` : `<button class="sty-add" id="tsAdd">${PLUS}<span>Add text style</span></button>`}
        ${otherFonts.length ? `<div class="sty-fonts">${otherFonts.map((f) => fontSel(f.name, /^--/.test(f.label || "") ? fontLabel(f.name) : f.label)).join("")}</div>` : ""}</section>
      ${window.SizesUI ? SizesUI.html() : ""}
      ${cfSection()}
      <section class="sty-sec"><h5>Colors</h5>${colHtml}
        ${so ? `<div class="so-adds"><button class="sty-add" id="cAdd">${PLUS}<span>Add color</span></button>${StyleOrder.newBtn("colors")}</div>` : `<button class="sty-add" id="cAdd">${PLUS}<span>Add color</span></button>`}
        ${extrasShown.length ? `<label class="sty-shtg"><span>Other shades in your design</span><input type="checkbox" id="cShades"${shadesOn() ? " checked" : ""} aria-label="Show other shades"><i aria-hidden="true"></i></label>
          ${shadesOn() ? `<div class="sty-list">${extrasShown.map((x) => cWrap(x.name, row(x.name, x.label), true)).join("")}</div>${extrasUsed.length > extras.length ? `<button class="linkbtn sty-all" id="cAll">Show all ${extrasUsed.length} shades</button>` : ""}` : ""}` : ""}
        ${ct < 4.5 ? `<p class="sty-warn">Text is hard to read on this background (contrast ${ct.toFixed(1)}, aim for 4.5+).</p>` : ""}</section>
      <!-- Quick themes removed (2026-11-14: "We are not offering those anymore") -->
      <p class="sty-auto" id="styAuto" aria-live="polite">${n ? "Saving…" : "Changes save by themselves"}</p>${so ? StyleOrder.liveHtml() : ""}</div>`;
    if (styOnly) tsPopTrim(body);
    if (n) styleSoon(500);
    if (window.SizesUI) { SizesUI.onOpen = () => tsOpen.clear(); SizesUI.wire(body, renderStyle); }
    if (so) StyleOrder.wire(body, { redraw: () => { const sc = $("drawerBody"), y = sc.scrollTop; renderStyle(); sc.scrollTop = y; }, changed: () => styleSoon(400),
      def: (k) => k === "sizes" ? (window.SizesUI && SizesUI.keys ? SizesUI.keys() : []) : soDef[k] || [],
      label: (k, key) => k === "text" ? tsLab(key) : k === "colors" ? cLabel(key) : (window.SizesUI ? SizesUI.nameOf(key) : key),
      // a folder deleted with its styles: the same delete as each style's own (used ones detach), one question for all
      delMany: async (k, keys) => { for (const key of keys) {
        if (k === "text") { const own = /^u-/.test(key); await delTextStyle(key, own ? ".gs-ts-" + key : (TS.find((x) => x[0] === key) || [])[2], tsLab(key), true); }
        else if (k === "colors") await delColour(key, true);
        else if (window.SizesUI && SizesUI.drop) SizesUI.drop(key); }
        if (k === "text") liveText(); styleSoon(300); },
      addIn: (k) => { const was = new Set(k === "text" ? Object.keys(text) : k === "colors" ? (theme.custom || []).map((x) => x.name) : (SizesUI.keys ? SizesUI.keys() : []));
        const b = $(k === "text" ? "tsAdd" : k === "colors" ? "cAdd" : "szAdd"); if (!b) return null; b.click();
        return (k === "text" ? Object.keys(text) : k === "colors" ? (theme.custom || []).map((x) => x.name) : (SizesUI.keys ? SizesUI.keys() : [])).find((x) => !was.has(x)) || null; },
      focusNew: (k, key) => { const f = $("drawerBody").querySelector(k === "text" ? `[data-tsname="${key}"]` : k === "colors" ? `[data-cname="${key}"]` : `[data-szname="${key}"]`); if (f) { f.focus(); f.select(); } } });
    // right-click any style (2026-11-16: "On right clicks to all styles, allow to Duplicate, Delete the style in one
    // click"): text styles, sizes and colours; a kind of text that comes with the site (Heading 1…) resets instead of going
    body.oncontextmenu = (e) => {
      const ts = e.target.closest(".ts"), sz = e.target.closest("[data-szrow]"), cr = e.target.closest(".sty-c");
      const go = (sel) => { const b = body.querySelector(sel); if (b) b.click(); };
      let title = "", items = [];
      if (ts) { const k = ts.querySelector("[data-tso]").dataset.tso, own = /^u-/.test(k), set = !!text[k] && Object.keys(text[k]).some((x) => x !== "name");
        title = (ts.querySelector(".ts-h b") || {}).textContent || "Text style";
        const sel = own ? ".gs-ts-" + k : (TS.find((x) => x[0] === k) || [])[2];
        items = [{ label: "Find", icon: "eye", run: () => E.findTextStyle(k, sel, title) }, { label: "Rename", icon: "text", run: () => renameTextStyle(k) },
          { label: "Duplicate", icon: "dup", run: () => body.querySelector(`[data-tsdup="${k}"]`) ? go(`[data-tsdup="${k}"]`) : (tsOpenOne(k), renderStyle(), go(`[data-tsdup="${k}"]`)) },
          { label: "Delete", icon: "del", danger: true, run: () => delTextStyle(k, sel, title) }]; }
      else if (sz && window.SizesUI && SizesUI.dup) { const k = sz.dataset.szrow; title = SizesUI.nameOf(k);
        items = [{ label: "Duplicate", icon: "dup", run: () => SizesUI.dup(k) }, { label: "Delete", icon: "del", danger: true, run: () => SizesUI.del(k) }]; }
      else if (cr) { const n = (cr.querySelector("input[data-v]") || {}).dataset; if (!n) return; const v = n.v;
        title = ((cr.querySelector(".sty-name") || {}).value || (cr.querySelector(".sty-cn b") || {}).textContent || "Color").trim();
        items = [{ label: "Edit", icon: "brush", run: () => go(`[data-cedit="${v}"]`) }, { label: "Rename", icon: "text", run: () => renameColour(v) },
          { label: "Find", icon: "eye", run: () => E.findColour(v) }, { label: "Duplicate", icon: "dup", run: () => go(`[data-cdup="${v}"]`) },
          { label: "Delete", icon: "del", danger: true, run: () => delColour(v) }]; }
      if (!items.length) return;
      if (so) { const k_ = ts ? "text" : sz ? "sizes" : "colors", row_ = (ts || sz || cr).closest("[data-so-k]");      // Move up / down / to a folder (G2)
        if (row_ && !row_.hasAttribute("data-so-loose")) items = items.concat(StyleOrder.menuItems(body, k_, row_.dataset.soK)); }
      e.preventDefault(); E.miniMenu(e.clientX, e.clientY, title, items);
    };
    // text styles: open a row, change a value, see it on the page at once
    const tsSet = (k, n, v) => {
      text[k] = text[k] || {}; const B = dev === "desktop" ? text[k] : (text[k][dev] = text[k][dev] || {});
      if (v === "" || v == null) delete B[n]; else B[n] = v;
      if (dev !== "desktop" && !Object.keys(B).length) delete text[k][dev];
      if (!Object.keys(text[k]).length) delete text[k];
      textDirty = true; liveText(); styleSoon(900);
    };
    // Auto text sizes (G3 phase 2): one click turns them on or off for the whole site (saved with the edits: Undo takes it back)
    { const sw = body.querySelector("#tsAutoSw"); if (sw) sw.onchange = () => { if (window.Inspector && Inspector.setAutoText) Inspector.setAutoText(sw.checked); renderStyle(); }; }
    body.querySelectorAll("[data-tsdev]").forEach((b) => b.onclick = () => { tsDev = b.dataset.tsdev === (E.dev || "desktop") ? null : b.dataset.tsdev; renderStyle(); });
    body.querySelectorAll("[data-tsd]").forEach((b) => b.onclick = () => { const t = text[b.dataset.tsd]; if (t) { delete t[dev]; if (!Object.keys(t).length) delete text[b.dataset.tsd]; } textDirty = true; liveText(); renderStyle(); });
    // G3 phase 1: one number of a style back to where it comes from on this device (the dot beside it)
    body.querySelectorAll("[data-tsfr]").forEach((b) => { b.onpointerdown = b.onmousedown = (e) => { e.preventDefault(); e.stopPropagation(); };
      b.onclick = (e) => { e.preventDefault(); e.stopPropagation(); tsSet(b.dataset.tsfr, b.dataset.tn, ""); renderStyle(); }; });
    // a style's default tag (2026-11-14): text that gets the style becomes this tag; the Tag option can still change it
    if (window.Inspector && Inspector.wireTagDrop) Inspector.wireTagDrop(body, (v, k) => { const x = text[k]; if (!x) return; if (v) x.tag = v; else delete x.tag; textDirty = true; liveText(); renderStyle(); });
    // your own styles (2026-10-24): add a text style or a color by name
    $("tsAdd").onclick = () => {
      const i = Object.keys(text).filter((k) => /^u-/.test(k)).length + 1, k = "u-" + Date.now().toString(36).slice(-6);
      text[k] = { name: "Text style " + i }; textDirty = true; tsOpenOne(k); renderStyle(); liveText();
      const f = $("drawerBody").querySelector(`[data-tsname="${k}"]`); if (f) { f.focus(); f.select(); }
    };
    // Duplicate (Editor feedback 2026-11-14 #3): a copy of a colour or a text style, to change from there
    body.querySelectorAll("[data-cdup]").forEach((b) => b.onclick = (e) => {
      e.preventDefault(); e.stopPropagation(); const src = b.dataset.cdup, hex = toHex(val(src));
      const used = new Set([...(theme.custom || []).map((x) => x.name), ...Object.keys(pending)]); let i = 1; while (used.has("--gs-u" + i)) i++;
      const n = "--gs-u" + i, base = (b.closest(".sty-c").querySelector(".sty-name") || {}).value || (b.closest(".sty-c").querySelector(".sty-cn b") || {}).textContent || "Color";
      const nm = (base + " copy").slice(0, 30); theme.custom = [...(theme.custom || []), { name: n, label: nm, value: hex }];
      labels[n] = nm; setVar(n, hex); if (SOn() && StyleOrder.has("colors")) StyleOrder.placeAfter("colors", src, n); renderStyle();
      const f = $("drawerBody").querySelector(`[data-cname="${n}"]`); if (f) { f.focus(); f.select(); }
    });
    body.querySelectorAll("[data-tsdup]").forEach((b) => b.onclick = () => {
      const k = b.dataset.tsdup, srcT = JSON.parse(JSON.stringify(text[k] || {})), row = TS.find((x) => x[0] === k);
      const cur = row ? now(row[2]) : null;          // a heading kind "as designed": the copy takes the look it has now
      if (cur) { if (!srcT.font && cur.fam) srcT.font = `"${cur.fam}", sans-serif`; if (!srcT.weight && cur.weight) srcT.weight = String(cur.weight); if (!srcT.size && cur.size) srcT.size = cur.size + "px";
        if (!srcT.lh && cur.lh) srcT.lh = String(cur.lh); if (!srcT.ls && cur.ls && cur.ls !== "0") srcT.ls = cur.ls + "em"; if (!srcT.case && cur.case && cur.case !== "none") srcT.case = cur.case;
        if (!srcT.tag && /^(h[1-4]|p)$/.test(k)) srcT.tag = k; }
      const nk = "u-" + Date.now().toString(36).slice(-6), baseName = srcT.name || (row ? row[1] : "Text style");
      srcT.name = (baseName.replace(/–6$/, "") + " copy").slice(0, 30); text[nk] = srcT; textDirty = true; tsOpenOne(nk);
      if (SOn() && StyleOrder.has("text")) StyleOrder.placeAfter("text", k, nk);        // the copy right below its original (a site with a saved order)
      renderStyle(); liveText();
      const f = $("drawerBody").querySelector(`[data-tsname="${nk}"]`); if (f) { f.focus(); f.select(); }
    });
    if ($("cAll")) $("cAll").onclick = () => { extrasAll = true; const y = $("drawerBody").scrollTop; renderStyle(); $("drawerBody").scrollTop = y; };
    $("cAdd").onclick = () => {
      const used = new Set([...(theme.custom || []).map((x) => x.name), ...Object.keys(pending)]); let i = 1; while (used.has("--gs-u" + i)) i++;
      const n = "--gs-u" + i, nm = "Color " + ((theme.custom || []).length + 1); theme.custom = [...(theme.custom || []), { name: n, label: nm, value: "#3b82f6" }];
      labels[n] = nm; setVar(n, "#3b82f6"); renderStyle();
      const f = $("drawerBody").querySelector(`[data-cname="${n}"]`); if (f) { f.focus(); f.select(); }
    };
    // names are typed right in the list (2026-10-24: no pop-ups)
    body.querySelectorAll("[data-cname]").forEach((f) => { f.onclick = (e) => { e.preventDefault(); e.stopPropagation(); }; f.oninput = () => { labels[f.dataset.cname] = f.value.slice(0, 30); namesDirty = true; };
      f.onblur = () => { if (cRename === f.dataset.cname) { cRename = null; renderStyle(); } };
      f.onchange = () => { namesDirty = true; renderStyle(); styleSoon(400); }; f.onkeydown = (e) => { if (e.key === "Enter") f.blur(); if (e.key === "Escape") { delete labels[f.dataset.cname]; cRename = null; renderStyle(); } }; });
    body.querySelectorAll("[data-cmore], [data-tsmore]").forEach((b) => b.onclick = (e) => { e.preventDefault(); e.stopPropagation(); const r = b.getBoundingClientRect();
      b.closest(".sty-c, .ts").dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true, clientX: r.left, clientY: r.bottom + 4 })); });
    body.querySelectorAll("[data-cfind]").forEach((b) => b.onclick = (e) => { e.preventDefault(); e.stopPropagation(); E.findColour(b.dataset.cfind); });
    body.querySelectorAll("[data-tsname]").forEach((f) => { f.oninput = () => { const t = text[f.dataset.tsname]; if (t) { t.name = f.value.slice(0, 30) || "Text style"; textDirty = true; if (window.Inspector && Inspector.liveTextStyles) Inspector.liveTextStyles(text); } };
      f.onchange = () => renderStyle(); f.onkeydown = (e) => { if (e.key === "Enter") f.blur(); }; });
    body.querySelectorAll("[data-cx]").forEach((b) => b.onclick = (e) => { e.preventDefault(); e.stopPropagation(); delColour(b.dataset.cx); });
    body.querySelectorAll("[data-tso]").forEach((b) => b.onclick = () => { const k = b.dataset.tso; tsOpenOne(k, tsOpen.has(k)); renderStyle(); });
    body.querySelectorAll("[data-tsrn]").forEach((f) => { const k = f.dataset.tsrn;
      const done = (keep) => { if (tsRename !== k) return; tsRename = null; const v = f.value.replace(/[^\w\s&'-]/g, "").slice(0, 30).trim();
        if (keep && v) { text[k] = text[k] || {}; if (v !== (TS.find((x) => x[0] === k) || [])[1]) text[k].name = v; else if (!/^u-/.test(k)) delete text[k].name;
          if (!Object.keys(text[k]).length) delete text[k]; textDirty = true; liveText(); styleSoon(400); }
        renderStyle(); };
      f.onkeydown = (e) => { e.stopPropagation(); if (e.key === "Enter") done(true); if (e.key === "Escape") done(false); }; f.onblur = () => done(true); f.onclick = (e) => e.stopPropagation(); });
    // your own text styles: drag one above or below another (QA 2026-11-18: "make text styles draggable"); the order is saved
    body.querySelectorAll("[data-tsrow][draggable]").forEach((r) => {
      r.ondragstart = (e) => { if (e.target.closest("input, select, textarea")) return e.preventDefault(); tsDrag = r.dataset.tsrow; r.classList.add("dragging"); try { e.dataTransfer.setData("text/plain", tsDrag); e.dataTransfer.effectAllowed = "move"; } catch (x) {} };
      r.ondragend = () => { tsDrag = null; body.querySelectorAll(".ts.drop-a, .ts.drop-b, .ts.dragging").forEach((x) => x.classList.remove("drop-a", "drop-b", "dragging")); };
      r.ondragover = (e) => { if (!tsDrag || tsDrag === r.dataset.tsrow) return; e.preventDefault(); const b = r.getBoundingClientRect(), after = e.clientY > b.top + b.height / 2;
        r.classList.toggle("drop-b", after); r.classList.toggle("drop-a", !after); };
      r.ondragleave = () => r.classList.remove("drop-a", "drop-b");
      r.ondrop = (e) => { e.preventDefault(); const to = r.dataset.tsrow, after = r.classList.contains("drop-b"); r.classList.remove("drop-a", "drop-b");
        if (tsDrag && tsDrag !== to) { moveTextStyle(tsDrag, to, after); textDirty = true; liveText(); renderStyle(); styleSoon(400); } };
    });
    body.querySelectorAll("input[data-ts]").forEach((inp) => {
      const us = inp.closest(".nf") && inp.closest(".nf").querySelector("[data-tsu]");
      const unit = us ? us.value : { size: "px", ls: "em", lh: "" }[inp.dataset.tn];
      const apply = () => { const v = inp.value.trim(); tsSet(inp.dataset.ts, inp.dataset.tn, v === "" || isNaN(parseFloat(v)) ? "" : (inp.dataset.tn === "size" && unit === "px" ? Math.max(6, Math.round(parseFloat(v))) : unit === "px" || unit === "%" ? Math.round(parseFloat(v) * (inp.dataset.tn === "ls" ? 10 : 1)) / (inp.dataset.tn === "ls" ? 10 : 1) : parseFloat(v)) + unit); };
      inp.oninput = apply; inp.onchange = () => { apply(); renderStyle(); };
      inp.onkeydown = (e) => { if (e.key !== "ArrowUp" && e.key !== "ArrowDown") return; e.preventDefault();
        const st = +inp.dataset.step * (e.shiftKey ? 10 : 1), v0 = parseFloat(inp.value || inp.placeholder) || 0; inp.value = Math.round((v0 + (e.key === "ArrowUp" ? st : -st)) * 1000) / 1000; apply(); };
    });
    body.querySelectorAll("select[data-tsu]").forEach((us) => us.onchange = () => {
      const k = us.dataset.tsu, n = us.dataset.tn, inp = us.closest(".nf").querySelector("input"), t = (dev === "desktop" ? text[k] : (text[k] || {})[dev]) || {};
      const fs = parseFloat(t.size) || parseFloat(body.querySelector(`input[data-ts="${k}"][data-tn="size"]`)?.placeholder) || 16;
      const m = /^(-?[\d.]+)\s*(px|rem|em|%)?$/.exec(String(t[n] || "")), v = m ? +m[1] : parseFloat(inp.placeholder), was = m ? (m[2] || "") : (n === "ls" ? "em" : n === "size" ? "px" : "");
      if (!isFinite(v)) { inp.focus(); return; }
      const base = n === "size" ? (parseFloat(getComputedStyle(doc.documentElement).fontSize) || 16) : fs;      // a font size's em/% count from its parent (≈ the page's 16px)
      const px = was === "px" ? v : was === "rem" ? v * 16 : was === "%" ? v / 100 * base : n === "size" && !was ? v : v * base, u = us.value, r = (x, d) => Math.round(x * d) / d;
      const nv = u === "px" ? r(px, n === "ls" ? 10 : 1) : u === "rem" ? r(px / 16, 1000) : u === "%" ? Math.round(px / base * 100) : r(px / base, 1000);
      tsSet(k, n, nv + u); renderStyle();
    });
    body.querySelectorAll("select[data-ts]").forEach((sel) => sel.onchange = () => {
      if (sel.dataset.tn === "weight") { const [w, it] = sel.value.split(" ");     // "400 italic" (B10)
        // with the Italic switch (B19): a plain weight turns italic off only when the list itself shows italic entries for
        // this font (an uploaded font's italic files); a Google font's weight change keeps the switch as it is
        const capI = !!(window.Inspector && Inspector.canItal && Inspector.canItal());
        if (!capI || it === "italic" || sel.hasAttribute("data-itl")) tsSet(sel.dataset.ts, "style", it === "italic" ? "italic" : "");
        if (capI && it === "italic") Inspector.italOn();
        tsSet(sel.dataset.ts, "weight", w || ""); }
      else tsSet(sel.dataset.ts, sel.dataset.tn, sel.value); renderStyle(); });
    const tsOf = (k) => (dev === "desktop" ? text[k] : (text[k] || {})[dev]) || {};
    // the Italic switch (B19): on → italic (or our "normal" taken away over a design italic); off → ours taken away, or
    // "normal" over an italic that comes from the design / a bigger device. Turning it on keeps real italics on for the site.
    body.querySelectorAll("[data-tsit]").forEach((b) => b.onclick = () => { const k = b.dataset.tsit, own_ = tsOf(k).style || "", base = b.dataset.base || "normal";
      if (b.getAttribute("aria-pressed") === "true") tsSet(k, "style", own_ === "italic" && base === "normal" ? "" : "normal");
      else { tsSet(k, "style", own_ === "normal" && base !== "normal" ? "" : "italic"); Inspector.italOn(); }
      renderStyle(); });
    body.querySelectorAll("[data-tsdeco]").forEach((b) => b.onclick = () => { const k = b.dataset.tsdeco; tsSet(k, "deco", tsOf(k).deco === b.dataset.v ? "" : b.dataset.v); renderStyle(); });   // the picked one again: as designed
    body.querySelectorAll("[data-tsal]").forEach((b) => b.onclick = () => { const k = b.dataset.tsal; tsSet(k, "align", tsOf(k).align === b.dataset.v ? "" : b.dataset.v); renderStyle(); });
    const stroke = (k) => { const w = body.querySelector(`[data-tsw="${k}"]`), c = body.querySelector(`[data-tskc="${k}"]`), n = parseFloat(w && w.value);
      tsSet(k, "stroke", n > 0 ? `${Math.min(20, Math.round(n * 10) / 10)}px ${c ? c.value : "currentColor"}` : ""); };
    body.querySelectorAll("[data-tsw]").forEach((inp) => { inp.oninput = () => stroke(inp.dataset.tsw); inp.onchange = () => { stroke(inp.dataset.tsw); renderStyle(); }; });
    body.querySelectorAll("[data-tskc]").forEach((sel) => sel.onchange = () => { stroke(sel.dataset.tskc); renderStyle(); });
    body.querySelectorAll("[data-tswrap]").forEach((b) => b.onclick = () => { tsSet(b.dataset.tswrap, "wrap", b.dataset.v); renderStyle(); });
    body.querySelectorAll("[data-tscs]").forEach((x) => x.onchange = () => { tsSet(x.dataset.tscs, "case", x.value); renderStyle(); });
    cfWire(body);
    body.querySelectorAll("[data-tsc]").forEach((b) => b.onclick = () => { tsSet(b.dataset.tsc, "case", b.dataset.v === "none" ? ((dev === "desktop" ? text[b.dataset.tsc] : (text[b.dataset.tsc] || {})[dev]) || {}).case ? "none" : "" : b.dataset.v); renderStyle(); });
    body.querySelectorAll("[data-tsr]").forEach((b) => b.onclick = () => { delete text[b.dataset.tsr]; textDirty = true; liveText(); renderStyle(); });
    body.querySelectorAll("[data-tsf]").forEach((b) => b.onclick = () => FontPick.open(b, { allowDefault: true, current: famShown(((dev === "desktop" ? text[b.dataset.tsf] : (text[b.dataset.tsf] || {})[dev]) || {}).font),
      theme: [{ family: hf, label: "Headings font", value: "var(--gs-font-heading)" }, { family: bf, label: "Body font", value: "var(--gs-font-body)" }].filter((x) => x.family),
      onPick: (v, fam) => { if (v && !v.startsWith("var(")) { liveFont(fam); fontsPicked[fam] = 1; v = FontPick.stack(fam); } tsSet(b.dataset.tsf, "font", v || ""); renderStyle(); } }));
    const withA = (hex, a) => { a = +a; if (!(a < 100)) return hex; const n = parseInt(hex.slice(1), 16); return `rgba(${n >> 16}, ${(n >> 8) & 255}, ${n & 255}, ${Math.round(a) / 100})`; };
    body.querySelectorAll("input[data-v]").forEach((inp) => inp.oninput = () => { const a = inp.dataset.alpha === undefined ? 100 : +inp.dataset.alpha; setVar(inp.dataset.v, withA(inp.value, a)); const sw = inp.parentElement; sw.style.background = inp.value; sw.style.opacity = a < 100 ? String(Math.max(.15, a / 100)) : "";
      inp.closest(".sty-c").querySelector("code").innerHTML = esc(inp.value.toUpperCase()) + (a < 100 ? `<em> ${a}%</em>` : ""); });
    body.querySelectorAll("[data-cedit]").forEach((b) => b.onclick = (e) => { e.preventDefault(); e.stopPropagation(); const i = b.closest(".sty-c").querySelector("input[data-v]"); if (i) i.click(); });
    body.querySelectorAll("input[data-v]").forEach((inp) => inp.onchange = () => renderStyle());
    body.querySelectorAll("[data-p]").forEach((b) => b.onclick = () => {
      const P = PRESETS[+b.dataset.p][1]; E.styPreset = +b.dataset.p;
      Object.entries(base.vars).forEach(([k, v]) => { if (k !== "--gs-on-brand") setVar(k, themed(k, v, P, base), true); });
      renderStyle();
    });
    body.querySelectorAll("[data-fp]").forEach((b) => b.onclick = () => FontPick.open(b, { current: famOf(pending[b.dataset.fp] || (byName[b.dataset.fp] || {}).value),
      onPick: (v, fam) => { liveFont(fam); fontsPicked[fam] = 1; setVar(b.dataset.fp, FontPick.stack(fam)); renderStyle(); } }));
    body.querySelectorAll("[data-pair]").forEach((b) => b.onclick = () => {
      const [, h, bd] = PAIRS[+b.dataset.pair]; [h, bd].forEach((f) => { liveFont(f); fontsPicked[f] = 1; });
      setVar("--gs-font-heading", stack(h)); setVar("--gs-font-body", stack(bd)); renderStyle();
    });
    body.querySelectorAll("[data-unpend]").forEach((b) => b.onclick = (e) => {
      e.preventDefault(); e.stopPropagation(); const n = b.dataset.unpend;
      delete pending[n]; shownMap = null; try { $("site").contentDocument.documentElement.style.removeProperty(n); } catch (x) {}
      if (n === "--gs-brand") { delete pending["--gs-on-brand"]; try { $("site").contentDocument.documentElement.style.removeProperty("--gs-on-brand"); } catch (x) {} }
      renderStyle();
    });
    // a single colour change must stay readable: warn when text and its background get too close
    const pairs = [["--gs-text", "--gs-bg", "Text on the background"], ["--gs-on-brand", "--gs-brand", "Button text"], ["--gs-on-dark", "--gs-dark", "Text on dark sections"]];
    const bad = pairs.filter(([a, b]) => { const x = pending[a] || shown(a), y = pending[b] || shown(b); return x && y && contrast(toHex(x), toHex(y)) < 3; });
    // Quick themes are gone (2026-11-14): the warning sits under the colours (it pointed at .sty-themes and broke the panel)
    const warnAt = body.querySelector(".sty-themes") || [...body.querySelectorAll(".sty-sec")].find((x) => /^Colors/.test((x.querySelector("h5") || {}).textContent || "")) || body.querySelector(".sty-sec:last-of-type");
    if (bad.length && warnAt) warnAt.insertAdjacentHTML(warnAt.classList.contains("sty-sec") ? "beforeend" : "afterend", `<p class="sty-warn">${esc(bad.map((x) => x[2]).join(", "))} will be hard to read. Pick a lighter or darker color.</p>`);
  }
  // Styles save by themselves (2026-11-16: "Remove this Save button. Style should be auto saved"): a change waits a
  // moment (typing goes on), then theme.css is written the way the Save button did; saves run one after another and the
  // panel stays open as it is (no reload, no redraw while typing)
  let styT = 0, styChain = Promise.resolve(), styLast = 0;
  const styleSoon = (ms) => { clearTimeout(styT); styT = setTimeout(() => { styT = 0; E.styleFlush(); }, ms == null ? 700 : ms); };
  E.styleSoon = styleSoon;
  E._toHex = toHex; E._alphaOf = alphaOf;            // (for the builder test)
  E.styleFlush = () => { clearTimeout(styT); styT = 0; styChain = styChain.then(styleSave).catch(() => {}); return styChain; };
  async function styleSave() {
    if (!theme) return;
    if (window.Inspector && Inspector._italP) await Inspector._italP.catch(() => {});   // italics just turned on: the fonts ask for them
    const szDirty = !!(window.SizesUI && SizesUI.dirty());
    const soDirty = SOn() && StyleOrder.dirty();
    if (!Object.keys(pending).length && !textDirty && !namesDirty && !Object.keys(removed).length && !szDirty && !soDirty) return;
    const sentNames = namesDirty; namesDirty = false;
    const note = (t) => { const x = $("styAuto"); if (x) x.textContent = t; };
    note("Saving…");
    const used = [...Object.values({ ...Object.fromEntries(theme.fonts.map((f) => [f.name, f.value])), ...pending }), ...Object.values(text).map((t) => t.font || "")];
    const google = [...new Set([...Object.keys(fontsPicked), ...used.filter((v) => typeof v === "string" && v.includes('"')).map(famOf)])].filter((f) => FONTS.includes(f) || FontPick.has(f));
    const sent = { ...pending }, sentRemoved = { ...removed }, sentText = textDirty ? JSON.parse(JSON.stringify(text)) : null;
    const vars = { ...sent }; Object.keys(sentRemoved).forEach((k) => { vars[k] = ""; });
    const weights = Object.fromEntries(google.map((f) => [f, FontPick.spec(f)]));      // only the weights each font really has
    // moves are sent as small operations, never the styles themselves (two editors can't overwrite each other's settings)
    const soOps = soDirty ? StyleOrder.take() : null;
    const x = await wsApi("theme", jpost({ vars, labels, google, weights, ...(sentText ? { text: sentText, text_base: theme.text || {} } : {}), ...(szDirty ? { sizes: SizesUI.payload() } : {}), ...(soOps ? { order_ops: soOps } : {}) })).catch(() => null);
    if (!x || !x.ok) { if (soOps) StyleOrder.failed(); if (sentNames) namesDirty = true; const d = x ? await x.json().catch(() => ({})) : {}; note("Not saved yet"); if (x) gsAlert(d.error === "ai_busy" ? "The AI is working on your site. Your style changes save when it's done." : "Couldn't save the style."); return; }
    if (szDirty) { SizesUI.beforeSave(); SizesUI.saved(); if (window.Inspector && Inspector.flush) await Inspector.flush(); }   // removed sizes: the boxes keep their look
    // a colour something still uses is never removed (the server checks every page): it stays, and we say where
    let res0 = {};
    { const res = res0 = await x.clone().json().catch(() => ({})); if (soOps) StyleOrder.saved(res.order); (res.kept || []).filter((kx) => !kx.detached).forEach((kx) => { delete sentRemoved[kx.name]; delete removed[kx.name];
      gsToast(`${cLabel(kx.name)} is still used in ${kx.uses} place${kx.uses === 1 ? "" : "s"}, so it was kept.`); }); }
    styLast = Date.now();
    // what was sent is now the saved style; anything changed meanwhile stays waiting for the next save
    const all = [...theme.roles, ...theme.fonts, ...(theme.extras || []), ...(theme.custom || [])];
    Object.entries(sent).forEach(([k, v]) => { const it = all.find((y) => y.name === k); if (it) it.value = v; if (pending[k] === v) delete pending[k]; });
    Object.keys(sentRemoved).forEach((k) => { delete removed[k]; ["custom", "roles", "extras"].forEach((g) => { theme[g] = (theme[g] || []).filter((y) => y.name !== k); }); });
    if (sentNames) [...theme.roles, ...(theme.extras || [])].forEach((y) => { if (labels[y.name] != null) { y.label = labels[y.name]; y.named = !!labels[y.name]; } });
    theme._saved = (theme.custom || []).map((y) => y.name);
    if (sentText) {
      // merged with another tab's text styles: the panel shows the merged set when nothing new waits; else the next save
      // starts from what was sent and merges again
      const same_ = JSON.stringify(text) === JSON.stringify(sentText);
      if (res0.text_merged && res0.text && same_) { theme.text = res0.text; text = JSON.parse(JSON.stringify(res0.text)); textDirty = false; liveText(); }
      else { theme.text = sentText; if (same_) textDirty = false; }
    }
    shownMap = null; note("Saved");
    if (window.Inspector && Inspector.refreshTheme) Inspector.refreshTheme().catch(() => {});
    if (Object.keys(pending).length || textDirty || namesDirty || Object.keys(removed).length || (window.SizesUI && SizesUI.dirty()) || (SOn() && StyleOrder.dirty())) styleSoon(300);
  }
  // the extra shades sit behind a switch, hidden until wanted (2026-11-14), remembered on this computer
  const shadesOn = () => { try { return localStorage.getItem("gsw_shades") === "1"; } catch (e) { return false; } };
  document.addEventListener("change", (e) => { if (e.target && e.target.id === "cShades") { try { localStorage.setItem("gsw_shades", e.target.checked ? "1" : "0"); } catch (x) {} renderStyle(); } });
  $("tTheme").onclick = () => openStyle();
  function tsPopOpen(k, anchor) {
    tsPopClose(true);
    const box = document.createElement("div"); box.id = "tsPop"; box.className = "ts-pop"; box.setAttribute("role", "dialog"); box.setAttribute("aria-label", "Edit text style");
    box.innerHTML = `<div class="ts-pop-h"><div><b class="ts-pop-t">Text style</b><i class="ts-pop-n"></i></div><button type="button" class="ts-pop-x" aria-label="Close" title="Close (Esc)"><svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><path d="M6 6l12 12M18 6 6 18"/></svg></button></div><div class="ts-pop-b"><p class="dim small">Loading…</p></div>`;
    document.body.appendChild(box); styHost = box.querySelector(".ts-pop-b"); styOnly = k; tsPopPlace(anchor);
    box.querySelector(".ts-pop-x").onclick = () => tsPopClose();
    // Esc or a click outside closes it; the font list, colour picker and menus it opens are part of it
    const key = (e) => { if (e.key === "Escape" && !document.querySelector(".fpop:not([hidden]), .cpk:not([hidden])")) { e.preventDefault(); e.stopPropagation(); tsPopClose(); } };
    const out = (e) => { const t = e.target; if (box.contains(t) || (t.closest && t.closest(".fpop, .cpk, .xmenu, .pmenu, .mini-menu, .vdd-m, [data-tsdd], .sz-pop, .gsp-box"))) return; tsPopClose(); };
    addEventListener("keydown", key, true); setTimeout(() => document.addEventListener("pointerdown", out, true), 0);
    box._off = () => { removeEventListener("keydown", key, true); document.removeEventListener("pointerdown", out, true); };
    return styHost;
  }
  // beside the right panel, level with the Typography rows it was opened from, always fully on screen
  function tsPopPlace(anchor) {
    const box = $("tsPop"); if (!box) return;
    const rp = document.querySelector(".rpanel") || $("insp"), rr = rp ? rp.getBoundingClientRect() : { left: innerWidth - 300 };
    const ar = anchor && anchor.getBoundingClientRect ? anchor.getBoundingClientRect() : (document.querySelector("#insp [data-tsdd]") || rp || document.body).getBoundingClientRect();
    const w = 300; box.style.width = w + "px"; box.style.left = Math.max(12, rr.left - w - 12) + "px";
    const h = Math.min(box.offsetHeight || 420, innerHeight - 24); box.style.top = Math.max(12, Math.min(ar.top - 12, innerHeight - h - 12)) + "px";
  }
  // only that style: the other rows, the add buttons and the other sections are not part of the box
  function tsPopTrim(body) {
    const sty = body.querySelector(".sty"); if (!sty) return;
    [...sty.children].forEach((c, i) => { if (!c.classList.contains("sty-auto") && !(i === 0 && c.classList.contains("sty-sec"))) c.hidden = true; });
    const sec = sty.querySelector(".sty-sec"); if (!sec) return;
    [...sec.children].forEach((c) => { if (!c.classList.contains("ts-list")) c.hidden = true; });
    let row = null; sec.querySelectorAll(".ts").forEach((x) => { const me = x.dataset.tsrow === styOnly; x.hidden = !me; if (me) row = x; });
    // folders (G2): only the style's own folder stays, open and without its header
    sec.querySelectorAll(".so-f").forEach((f) => { const has = !!row && f.contains(row); f.hidden = !has; if (has) { f.querySelector(".so-fh").hidden = true; f.querySelector(".so-fb").hidden = false; } });
    const box = $("tsPop"); if (!row || !box) return;
    const name = (row.querySelector(".ts-h b") || {}).textContent || "Text style"; box.querySelector(".ts-pop-t").textContent = name;
    // where it is used: on this page, the same count Find gives
    let n = 0; try { const d = $("site").contentDocument, sel = /^u-/.test(styOnly) ? ".gs-ts-" + styOnly : (TS.find((x) => x[0] === styOnly) || [])[2]; if (d && sel) n = d.body.querySelectorAll(sel).length; } catch (e) {}
    box.querySelector(".ts-pop-n").textContent = n === 1 ? "Used on 1 text on this page" : "Used on " + n + " texts on this page";
    const hd = row.querySelector(".ts-h"); if (hd) { hd.onclick = (e) => { e.preventDefault(); }; hd.tabIndex = -1; }
    tsPopPlace();
  }
  async function tsPopClose(quiet) {
    const box = $("tsPop"); if (!box) { styHost = null; styOnly = null; return; }
    if (box._off) box._off();
    // a name being typed in the box is kept (a field removed while focused may never get its blur)
    if (box.contains(document.activeElement)) { try { document.activeElement.blur(); } catch (e) {} }
    box.remove(); styHost = null; styOnly = null; tsOpen.clear();          // gone at once; what was changed still saves
    if (tsPanelOpen) { tsPanelOpen.forEach((k) => tsOpen.add(k)); tsPanelOpen = null; }
    // the Styles panel open behind it shows what was changed in the box (it was drawn only into the box meanwhile)
    // (a moment later: a click into the panel that closed the box lands on the row it was aimed at first)
    if (!quiet && !$("drawer").hidden && $("drawerBody") && $("drawerBody").querySelector(".sty"))
      setTimeout(() => { if (!styHost && !$("drawer").hidden && $("drawerBody").querySelector(".sty") && !$("drawer").contains(document.activeElement)) { try { renderStyle(); } catch (e) {} } }, 250);
    if (!quiet && E.styleFlush) { try { await E.styleFlush(); } catch (e) {} }
  }
  E.tsPopClose = tsPopClose;
  // edit one text style straight from the Text style list (2026-11-14): Styles opens with that style open and in view
  E.editTextStyle = async (k, anchor) => {
    const key = k;                                   // Heading 5 and 6 have their own styles now (QA 2026-11-18)
    // always in its own small box beside the right panel (2026-11-19; 2026-12-04: "even if the style panel is opened,
    // that edit button will open the edit panel on the side"). Styles closed: the styles are read for the box.
    if ($("drawer").hidden || !$("drawerBody").querySelector(".sty")) {
      // a box already open (another style's pencil): the styles it holds are used as they are, never read again (a change
      // made in it a moment ago, not saved yet, would be lost — review 2026-12-04)
      if ($("tsPop") && styHost) {
        // still reading (the box says "Loading…"): the new box takes its place and is drawn when the read is done
        if (styLoading) { tsPopOpen(key, anchor); tsOpen.clear(); tsOpen.add(key); return; }
        if (theme && theme.roles && theme.roles.length) { tsPopOpen(key, anchor); tsOpen.clear(); tsOpen.add(key); renderStyle(); return; }
      }
      if (styLoading && !$("drawer").hidden) return;                // the Styles panel is opening: it shows every style in a moment
      tsOpen.clear(); tsOpen.add(key); return openStyle(key, anchor);
    }
    // Styles already open (maybe with changes not saved yet): the box uses the same styles the panel has, never read again
    // (that would lose those changes); the panel is drawn again when the box closes
    if (SOn()) StyleOrder.expandTo("text", key);                     // a style inside a closed folder: the folder opens
    const keep = tsPanelOpen || [...tsOpen];                        // the panel's open cards come back when the box closes
    tsPopOpen(key, anchor); tsPanelOpen = keep; tsOpen.clear(); tsOpen.add(key); renderStyle();
  };
  // the site's styles changed from outside (collab.js refreshTheme): the Styles panel reads them again when it's open with
  // nothing unsaved, and the background preview starts over (its page may be the same while its styles are not)
  E.themeChanged = () => { shownMap = null; baseCache = null;
    if (!$("drawer").hidden && $("drawerBody").querySelector(".sty") && !E.styleDirty() && Date.now() - styLast > 30000 && !$("drawer").contains(document.activeElement) && !$("tsPop")) openStyle();   // (never closes a style's own box under the user)
    E.saveSeq = (E.saveSeq || 0) + 1; E.pvWarm(); };
  E.styleDirty = () => !$("drawer").hidden && !!$("drawerBody").querySelector(".sty") && (Object.keys(pending).length > 0 || textDirty || namesDirty || Object.keys(removed).length > 0 || !!(window.SizesUI && SizesUI.dirty()) || (SOn() && StyleOrder.dirty()));
  // one theme colour or font changed from a picker (2026-11-09: "update variable colors or typography directly from
  // here"): live at once, then saved to theme.css the same way the Styles panel saves (its Google fonts kept)
  E.saveThemeVars = async (vars) => {
    const t = await (await wsApi("theme")).json().catch(() => null);
    if (!t || !t.roles || !t.roles.length) return { error: "no_theme" };
    vars = { ...vars };
    if (vars["--gs-brand"]) vars["--gs-on-brand"] = contrast(toHex(vars["--gs-brand"]), "#ffffff") >= 4.5 ? "#ffffff" : "#111111";
    Object.entries(vars).forEach(([k, v]) => { live(k, v); if (/font/.test(k) && v.includes('"')) liveFont(famOf(v)); });
    const used = [...Object.values({ ...Object.fromEntries((t.fonts || []).map((f) => [f.name, f.value])), ...vars }), ...Object.values(t.text || {}).map((x) => (x && x.font) || "")];
    const google = [...new Set(used.filter((v) => typeof v === "string" && v.includes('"')).map(famOf))].filter((f) => FONTS.includes(f) || FontPick.has(f));
    const weights = Object.fromEntries(google.map((f) => [f, FontPick.spec(f)]));
    const x = await wsApi("theme", jpost({ vars, labels: {}, google, weights }));
    if (!x.ok) { const d = await x.json().catch(() => ({})); return { error: d.error || "failed" }; }
    if (window.Inspector && Inspector.refreshTheme) await Inspector.refreshTheme();
    return { ok: true };
  };
  // one new colour style saved from a colour window (2026-11-11: "From this color panel, I need way to create new
  // color style easily"): the next free --gs-uN in theme.css with its name, shown in Styles like every colour added there
  E.addColorStyle = async (value, label) => {
    const t = await (await wsApi("theme")).json().catch(() => null);
    if (!t || !t.roles || !t.roles.length) return { error: "no_theme" };
    // a name the page already uses is never taken, even one the theme list missed (it would recolour whatever uses it)
    const onPage = (k) => { try { const d = $("site").contentDocument; return !!getComputedStyle(d.documentElement).getPropertyValue(k).trim(); } catch (e) { return false; } };
    const used = new Set((t.custom || []).map((x) => x.name)); let i = 1; while (used.has("--gs-u" + i) || onPage("--gs-u" + i)) i++;
    const n = "--gs-u" + i, name = String(label || "").trim().slice(0, 30) || "Color " + ((t.custom || []).length + 1);
    value = toHex(value); if (!/^#[0-9a-f]{6}$/i.test(value)) return { error: "bad_color" };
    // the site's Google fonts go along (a save without them would drop them from theme.css), like saveThemeVars
    const usedF = [...(t.fonts || []).map((f) => f.value), ...Object.values(t.text || {}).map((z) => (z && z.font) || "")];
    const google = [...new Set(usedF.filter((v) => typeof v === "string" && v.includes('"')).map(famOf))].filter((f) => FONTS.includes(f) || FontPick.has(f));
    const weights = Object.fromEntries(google.map((f) => [f, FontPick.spec(f)]));
    const x = await wsApi("theme", jpost({ vars: { [n]: value }, labels: { [n]: name }, google, weights }));
    if (!x.ok) { const d = await x.json().catch(() => ({})); return { error: d.error || "failed" }; }
    live(n, value);
    if (window.Inspector && Inspector.refreshTheme) await Inspector.refreshTheme();
    return { ok: true, name: n, label: name };
  };
  // one new text style saved from the Design panel (inspector.js "+ New style from this text"): kept with the others in
  // theme.css, shown on the canvas at once
  E.saveTextStyle = async (k, props) => {
    const t = await (await wsApi("theme")).json().catch(() => null);
    if (!t) return { error: "no_theme" };
    const all = Object.assign({}, t.text || {}, { [k]: props });
    const used = [...(t.fonts || []).map((f) => f.value), ...Object.values(all).map((x) => (x && x.font) || "")];
    const google = [...new Set(used.filter((v) => typeof v === "string" && v.includes('"')).map(famOf))].filter((f) => FONTS.includes(f) || FontPick.has(f));
    const weights = Object.fromEntries(google.map((f) => [f, FontPick.spec(f)]));
    const x = await wsApi("theme", jpost({ vars: {}, labels: {}, google, weights, text: all, text_base: t.text || {} }));
    if (!x.ok) { const d = await x.json().catch(() => ({})); return { error: d.error || "failed" }; }
    // unsaved changes open in Styles stay (the new style joins them); else the saved set
    // the saved set now has it: Reset in an open Styles panel must not take it away again (PDF notes 2026-11-14: "shows only the last one")
    if (theme) theme.text = JSON.parse(JSON.stringify(all));
    text = textDirty ? Object.assign(text, { [k]: JSON.parse(JSON.stringify(props)) }) : JSON.parse(JSON.stringify(all)); liveText();
    if (window.Inspector && Inspector.refreshTheme) await Inspector.refreshTheme();
    return { ok: true };
  };
  // the site's Google theme fonts saved again with the font addresses as they are now (B19: real italics just turned on); also
  // asked for on the page at once. Nothing else in theme.css changes; no Google fonts = nothing to do.
  E.refreshThemeFonts = async () => {
    const t = await (await wsApi("theme")).json().catch(() => null);
    if (!t || !t.roles || !t.roles.length) return { error: "no_theme" };
    const used = [...(t.fonts || []).map((f) => f.value), ...Object.values(t.text || {}).map((x) => (x && x.font) || "")];
    const google = [...new Set(used.filter((v) => typeof v === "string" && v.includes('"')).map(famOf))].filter((f) => FONTS.includes(f) || FontPick.has(f));
    if (!google.length) return { ok: true, none: true };
    google.forEach((f) => liveFont(f));
    const weights = Object.fromEntries(google.map((f) => [f, FontPick.spec(f)]));
    const x = await wsApi("theme", jpost({ vars: {}, labels: {}, google, weights }));
    return x.ok ? { ok: true } : { error: "failed" };
  };
  E.liveVar = (k, v) => v ? live(k, v) : (() => { try { $("site").contentDocument.documentElement.style.removeProperty(k); } catch (e) {} })();
  E.onDev = () => { tsDev = null; if (!$("drawer").hidden && $("drawerTitle").textContent === "Style" && theme && $("drawerBody").querySelector(".sty")) renderStyle(); };

  // Content: CMS collections
  // the CMS has its own page now (cms.js); this keeps "Edit in CMS" on a list item working
  async function openCms(focus) { return window.CMS.open(focus); }
  $("tCms").onclick = () => { if ($("drawer").classList.contains("left") && !$("drawer").hidden) $("drawerClose").click(); openCms(); };
  // Home: straight back to the page you were editing or previewing, from the CMS, Style or SEO
  const goHome = () => {
    if (document.body.classList.contains("cms-open") && window.CMS) CMS.close(); if (!$("drawer").hidden) $("drawerClose").click();
    if (window.setPanel) setPanel("chat");                                       // Home always shows the chat (not Layers or Pages)
    if (document.body.classList.contains("chat-folded")) { document.body.classList.remove("chat-folded"); if ($("chatOpen")) $("chatOpen").hidden = true; window.BuilderView && BuilderView.set({ folded: false }); }
  };
  // every site opened from the dashboard starts on Home (2026-10-25: "it still shows the old menu I opened and all
  // old data"): CMS, SEO / Styles / Menu, Pages, Settings and any open pop-up close; the left panel goes back to Chat
  E.home = () => {
    goHome();
    // each window closes its own way (listeners and dimmed backgrounds go with it); one with unsaved changes asks first
    ["setWin", "ftpWin", "pgSetWin", "askPop"].forEach((id) => { const w = $(id); if (!w) return; if (w._kill) w._kill(); else if (w._close) w._close(); else { w.remove(); if (w._scrim) w._scrim.remove(); } });
    document.querySelectorAll(".cms-sheet-wrap, .dlg-wrap").forEach((x) => { if (x._kill) x._kill(); else x.remove(); });
    document.querySelectorAll(".ak-scrim, .menu.dmenu, #pgMenu").forEach((x) => x.remove());
    if (window.setPanel) setPanel("chat");
    if (window.GS) GS.blankPanel = null;       // a blank site then opens on Layers again (app.js tick)
    document.querySelectorAll(".tool").forEach((t) => t.classList.remove("on"));
  };
  // UX review 2026-11-16 (the owner "Fix 2"): with the AI in the right panel, the Layer button only opens and closes Layers (it
  // used to switch the right panel to the AI Designer, losing the settings you were in); narrow windows keep Home = chat
  $("tHome").onclick = () => {
    if (!document.body.classList.contains("agent-right")) return goHome();
    if (document.body.classList.contains("cms-open") && window.CMS) CMS.close(); if (!$("drawer").hidden) $("drawerClose").click();
    const on = document.querySelector("[data-ptab].on"), shown = !document.body.classList.contains("chat-folded") && on && on.dataset.ptab === "layers";
    if (shown) { if ($("chatFold")) $("chatFold").click(); return; }
    if (window.setPanel) setPanel("layers");
    if (document.body.classList.contains("chat-folded") && $("chatOpen")) $("chatOpen").click();
  };
  if ($("tPages")) $("tPages").onclick = () => window.showPagesPanel && showPagesPanel();

  // SEO (2026-10-25: "design it like a world-class designer", "one click fix buttons", "readable for non-tech
  // users"): a score with a plain verdict, one Fix everything button, then This page (how it looks in Google and when
  // shared, its title and summary, what to fix) and Whole site (site-wide items and every page). Each problem says what
  // it is in plain words, why it matters, and has its own fix: done here (safe changes, words taken from the page) or by the AI.
  let seoTab = "page";
  const SEO_STEPS = ["Reading your pages", "Checking titles and summaries", "Looking at photos and links", "Adding up your score"];
  const seoLoading = (body, label) => {
    body.innerHTML = `<div class="seo seo-load" aria-busy="true"><div class="seo-hero"><span class="sk sk-ring"></span><div class="seo-hero-t"><span class="sk sk-l" style="width:46%"></span><span class="sk sk-l" style="width:88%"></span><span class="sk sk-l" style="width:64%"></span></div></div>
      <p class="seo-step"><span class="seo-pulse"></span><span data-step>${esc(label || SEO_STEPS[0])}…</span></p>
      <span class="sk sk-tabs"></span><span class="sk sk-serp"></span><span class="sk sk-row"></span><span class="sk sk-row"></span><span class="sk sk-row" style="width:80%"></span></div>`;
    if (label) return;
    let i = 0; const st = body.querySelector("[data-step]");
    const t = setInterval(() => { if (!st.isConnected) return clearInterval(t); i = Math.min(i + 1, SEO_STEPS.length - 1); st.textContent = SEO_STEPS[i] + "…"; }, 900);
  };
  const seoName = (rel) => { const n = rel.replace(/\.html$/, "").replace(/(^|\/)index$/, "$1").replace(/\/$/, ""); return n ? n.split("/").pop().replace(/[-_]+/g, " ").replace(/^./, (c) => c.toUpperCase()) : "Home"; };
  const SEO_AI = {
    h1: (P) => `On the ${P} page, make sure there is exactly one main heading (H1) that says what the page is about. Keep the look exactly the same.`,
    headings: (P) => `On the ${P} page, put the headings in order with no skipped levels. Keep the look exactly the same.`,
    main: (P) => `On the ${P} page, wrap the main content (between the header and the footer) in a <main> element. Keep the look exactly the same.`,
    alt: (P) => `On the ${P} page, add a short, accurate description (alt text) to every image that has none. Purely decorative images get alt="".`,
    link_empty: (P, x) => `On the ${P} page: ${x.why} Give that link clear words or an aria-label.`,
    link_vague: (P, x) => `On the ${P} page: ${x.why} Rewrite that link text so it says where it goes.`,
    broken: (P, x) => `On the ${P} page: ${x.why} Point it at the right page, or remove it if that page doesn't exist.`,
    jsonld: () => `Add business details (JSON-LD, LocalBusiness or Organization) to the home page, using only facts already on the site. Never invent an address, phone number or opening hours.`,
    nohome: () => `This site has no home page (index.html). Make the main page the home page.`,
  };
  const seoAiMsg = (items) => "Fix these SEO problems. Change nothing else on the pages, and keep my wording where it's already good:\n" + items.map(([rel, x]) => "- " + (SEO_AI[x.id] ? SEO_AI[x.id](seoName(rel), x) : `${seoName(rel)} page: ${x.title}. ${x.why}`)).join("\n");
  const SEO_BTN = { auto: "Fix", write: "Write it", ai: "Fix with AI", settings: "Add it" };

  async function openSeo(fresh) {
    if (document.body.classList.contains("cms-open") && window.CMS) CMS.close();
    await E.flush();
    if (E.mode !== "edit") { document.querySelector('[data-mode="edit"]').click(); await new Promise((r) => setTimeout(r, 700)); }
    const body = drawer("SEO", "");
    let rep = fresh || null;
    if (!rep) { seoLoading(body); rep = await (await wsApi("seo")).json().catch(() => null); }
    if (!body.isConnected || $("drawer").hidden) return;
    if (!rep || !rep.pages) { body.innerHTML = `<div class="seo-empty"><b>Couldn't check your pages</b><span>${esc(NET)}</span><button class="sw-btn" data-again>Try again</button></div>`; body.querySelector("[data-again]").onclick = () => openSeo(); return; }
    if (!doc) await E.loaded();
    const d = doc; if (!d) return;
    const m = (sel) => d.head.querySelector(sel);
    const pg = rep.pages[E.page] || { issues: [], title: "", description: "" }, sum = rep.summary;
    const title = pg.title || (d.querySelector("title") || {}).textContent || "", desc = pg.description || (m('meta[name="description"]') || {}).content || "", img = (m('meta[property="og:image"]') || {}).content || "";
    const every = [...Object.entries(rep.pages).flatMap(([rel, r]) => (r.issues || []).map((x) => [rel, x])), ...(rep.site.issues || []).map((x) => [null, x])];
    const here = every.filter(([rel, x]) => rel === E.page), siteIs = every.filter(([rel]) => rel === null);
    const fixable = every.filter(([, x]) => x.fix === "auto" || x.fix === "write"), forAi = every.filter(([, x]) => x.fix === "ai");
    const score = sum.score, grade = score >= 90 ? "Great" : score >= 75 ? "Good" : score >= 50 ? "Needs some work" : "Needs work";
    const tone = score >= 90 ? "ok" : score >= 75 ? "good" : score >= 50 ? "meh" : "bad";
    const verdict = !sum.fixes && !sum.tips ? "Google can read every page well. Nothing to fix." : sum.fixes
      ? `Google can find your site. Fixing ${sum.fixes === 1 ? "1 problem" : sum.fixes + " problems"} will help more people find it.`
      : `Google can read your site well. ${sum.tips === 1 ? "1 small tip" : sum.tips + " small tips"} can make it even better.`;
    const C = 2 * Math.PI * 26;
    const card = ([rel, x], showPage) => `<div class="si ${x.sev}"><span class="si-dot"></span><div class="si-t"><b>${esc(x.title)}</b><i>${esc(x.why)}</i>${showPage && rel ? `<em>${esc(seoName(rel))} page</em>` : ""}</div>
        <button type="button" class="si-go${x.fix === "ai" ? " ai" : ""}" data-fix="${esc(x.id)}" data-rel="${esc(rel || "")}">${x.fix === "ai" ? `<svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round" aria-hidden="true"><path d="M12 3l1.8 4.9L19 9.7l-5.2 1.8L12 16.5l-1.8-5L5 9.7l5.2-1.8L12 3z"/></svg>` : ""}${SEO_BTN[x.fix] || "Fix"}</button></div>`;
    const group = (list, showPage) => {
      const f = list.filter(([, x]) => x.sev === "fix"), t = list.filter(([, x]) => x.sev === "tip");
      return `${f.map((it) => card(it, showPage)).join("")}${t.length ? `<details class="si-tips"${f.length ? "" : " open"}><summary><span>${t.length === 1 ? "1 small tip" : t.length + " small tips"}</span><i>Nice to have</i></summary>${t.map((it) => card(it, showPage)).join("")}</details>` : ""}`;
    };
    const host = esc(GS.siteHost || "yoursite.com");
    const slug = esc(E.page.replace(/\.html$/, "").replace(/(^|\/)index$/, ""));
    const imgSrc = img ? (/^https?:/.test(img) ? img : GS.ws.base + "/p/site/" + img.replace(/^(\.\.\/)+/, "")) : "";
    const pagesList = Object.entries(rep.pages).sort((a, b) => (a[0] === "index.html" ? -1 : b[0] === "index.html" ? 1 : 0) || (b[1].issues.filter((x) => x.sev === "fix").length - a[1].issues.filter((x) => x.sev === "fix").length) || a[0].localeCompare(b[0]))
      .map(([rel, r]) => { const f = r.issues.filter((x) => x.sev === "fix").length, t = r.issues.length - f;
        return `<button type="button" class="sp" data-pg="${esc(rel)}"><span class="seo-dot ${f ? "bad" : t ? "meh" : "ok"}"></span><span class="sp-n"><b>${esc(seoName(rel))}</b><i>/${esc(rel.replace(/\.html$/, "").replace(/(^|\/)index$/, "$1"))}</i></span><span class="sp-s ${f ? "bad" : t ? "meh" : "ok"}">${f ? f + " to fix" : t ? t + (t === 1 ? " tip" : " tips") : "All good"}</span><svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 6l6 6-6 6"/></svg></button>`; }).join("");
    const nFix = (l) => l.filter(([, x]) => x.sev === "fix").length;
    body.innerHTML = `<div class="seo">
      <section class="seo-hero ${tone}">
        <span class="seo-ring" role="img" aria-label="SEO score ${score} out of 100"><svg viewBox="0 0 64 64" width="64" height="64"><circle cx="32" cy="32" r="26" class="tr"/><circle cx="32" cy="32" r="26" class="fg" stroke-dasharray="${C}" stroke-dashoffset="${C * (1 - score / 100)}"/></svg><b>${score}</b></span>
        <div class="seo-hero-t"><h3>${grade}</h3><p>${esc(verdict)}</p></div>
      </section>
      ${!fixable.length && !forAi.length && window.gsReadyTick ? (gsReadyTick("seo"), "") : ""}${fixable.length || forAi.length ? `<div class="seo-all"><button type="button" class="btn grad seo-allbtn" id="seoAll"><svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round" aria-hidden="true"><path d="M12 3l1.8 4.9L19 9.7l-5.2 1.8L12 16.5l-1.8-5L5 9.7l5.2-1.8L12 3z"/><path d="M19 15l.8 2.2L22 18l-2.2.8L19 21l-.8-2.2L16 18l2.2-.8L19 15z"/></svg>Fix everything</button>
        <p>${fixable.length ? `${fixable.length} fixed right away` : ""}${fixable.length && forAi.length ? " · " : ""}${forAi.length ? `${forAi.length} by the AI` : ""}. Every change can be undone.</p></div>` : ""}
      <div class="seo-tabs" role="tablist"><button type="button" role="tab" data-tab="page" aria-selected="${seoTab === "page"}">This page${nFix(here) ? `<i>${nFix(here)}</i>` : ""}</button><button type="button" role="tab" data-tab="site" aria-selected="${seoTab === "site"}">All pages${sum.fixes ? `<i>${sum.fixes}</i>` : ""}</button></div>
      <div class="seo-pane" data-pane="page"${seoTab === "page" ? "" : " hidden"}>
        <p class="seo-h">How it looks in Google</p>
        <div class="serp"><span class="u">${host}${slug ? " › " + slug : ""}</span><span class="t" id="serpT">${esc(title)}</span><span class="d" id="serpD">${esc(desc)}</span></div>
        <div class="seo-f"><div class="seo-fl"><label for="seoTitle">Title</label><button type="button" class="seo-write" data-write="title">Write it for me</button></div>
          <input type="text" id="seoTitle" value="${esc(title)}" maxlength="90" spellcheck="true"><div class="seo-meter"><span><i id="tBar"></i></span><em id="tLen"></em></div>
          <p class="seo-help">The blue headline in Google. Say what the page is about, then your business name.</p></div>
        <div class="seo-f"><div class="seo-fl"><label for="seoDesc">Summary</label><button type="button" class="seo-write" data-write="desc">Write it for me</button></div>
          <textarea id="seoDesc" rows="3" maxlength="220" spellcheck="true">${esc(desc)}</textarea><div class="seo-meter"><span><i id="dBar"></i></span><em id="dLen"></em></div>
          <p class="seo-help">The grey text under it. One or two sentences that make people want to click.</p></div>
        <p class="seo-h">When someone shares this page</p>
        <div class="seo-share"><button type="button" class="seo-share-img" id="seoImg" title="Change the picture">${imgSrc ? `<img id="seoImgPrev" src="${esc(imgSrc)}" alt="">` : `<img id="seoImgPrev" alt="" hidden><span class="seo-noimg">Add a picture</span>`}<span class="seo-share-chg">Change picture</span></button>
          <div class="seo-share-t"><i>${host.toUpperCase()}</i><b id="shareT">${esc(title)}</b><span id="shareD">${esc(desc)}</span></div></div>
        <div class="seo-save" id="seoSaveBar" hidden><span>Unsaved changes</span><button type="button" class="sw-btn ghost" id="seoUndo">Cancel</button><button type="button" class="btn sm grad" id="seoSave">Save</button></div>
        <p class="seo-h">${here.length ? "To fix on this page" : "This page"}</p>
        ${here.length ? group(here, false) : `<div class="seo-good"><span>✓</span><div><b>Nothing to fix on this page</b><i>Google can read it well.</i></div></div>`}
      </div>
      <div class="seo-pane" data-pane="site"${seoTab === "site" ? "" : " hidden"}>
        ${siteIs.length ? `<p class="seo-h">For the whole site</p>${group(siteIs, false)}` : ""}
        <p class="seo-h">Every page <span>${sum.pages}</span></p><div class="sp-list">${pagesList}</div>
        <div class="seo-auto"><p>Done for you each time you publish</p>${(rep.site.auto || []).map((x) => `<span><svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg>${esc(x)}</span>`).join("")}</div>
        <button type="button" class="sw-btn seo-askai" id="seoAi">Ask the AI to review every page</button>
      </div></div>`;
    const q = (sel) => body.querySelector(sel);
    body.querySelectorAll("[data-tab]").forEach((t) => t.onclick = () => { seoTab = t.dataset.tab; body.querySelectorAll("[data-tab]").forEach((x) => x.setAttribute("aria-selected", x === t)); body.querySelectorAll("[data-pane]").forEach((x) => x.hidden = x.dataset.pane !== seoTab); });
    const meter = (v, lo, hi, best, bar, len) => {
      const n = v.length, okk = n >= lo && n <= hi; bar.style.width = Math.min(100, n / best * 100) + "%"; bar.className = !n ? "" : okk ? "ok" : "meh";
      len.textContent = !n ? "Empty" : `${n} letters · ${okk ? "good length" : n < lo ? "a bit short" : "a bit long"}`; len.className = !n ? "bad" : okk ? "ok" : "meh";
    };
    let newImg = null;
    const dirty = () => q("#seoTitle").value.trim() !== title.trim() || q("#seoDesc").value.trim() !== desc.trim() || !!newImg;
    const lens = () => {
      const t = q("#seoTitle").value.trim(), dd = q("#seoDesc").value.trim();
      meter(t, 20, 65, 65, q("#tBar"), q("#tLen")); meter(dd, 70, 165, 165, q("#dBar"), q("#dLen"));
      q("#serpT").textContent = t || "Your page title"; q("#serpD").textContent = dd || "A short summary of the page appears here."; q("#shareT").textContent = t; q("#shareD").textContent = dd;
      q("#seoSaveBar").hidden = !dirty();
    };
    q("#seoTitle").oninput = lens; q("#seoDesc").oninput = lens; lens();
    q("#seoUndo").onclick = () => { q("#seoTitle").value = title; q("#seoDesc").value = desc; newImg = null; const pv = q("#seoImgPrev"); if (imgSrc) pv.src = imgSrc; lens(); };
    q("#seoImg").onclick = () => {
      const pick = $("imgPick");
      pick.onchange = async () => {
        const f = pick.files[0]; pick.value = ""; if (!f) return;
        const r = await wsApi("asset?name=" + encodeURIComponent("share-" + f.name.toLowerCase().replace(/[^a-z0-9.]+/g, "-")), { method: "POST", body: f });
        const x = await r.json().catch(() => ({})); if (!r.ok) return gsAlert(x.message || "Couldn't upload that picture.");
        newImg = relPath(x.path); const pv = q("#seoImgPrev"); pv.src = GS.ws.base + "/p/site/" + x.path; pv.hidden = false; const ni = q(".seo-noimg"); if (ni) ni.remove(); lens();
      };
      pick.click();
    };
    const page0 = E.page;
    q("#seoSave").onclick = async () => {
      const t = q("#seoTitle").value.trim(), dd = q("#seoDesc").value.trim(), sv = q("#seoSave");
      // the page on screen now, and only if it is still the page these fields belong to (never another page's file)
      const d = doc;
      if (!d || E.page !== page0 || !String(d.location && d.location.pathname).endsWith("/" + encodeURI(page0))) return gsAlert("The page is still loading. Try Save again in a moment.");
      const setMeta = (attr, key, val) => {
        let el = d.head.querySelector(`meta[${attr}="${key}"]`);
        if (!el) { el = d.createElement("meta"); el.setAttribute(attr, key); d.head.appendChild(el); }
        el.setAttribute("content", val);
      };
      sv.disabled = true; sv.innerHTML = `<span class="spin"></span> Saving`;
      let te = d.querySelector("title"); if (!te) { te = d.createElement("title"); d.head.appendChild(te); }
      te.textContent = t; setMeta("name", "description", dd); setMeta("property", "og:title", t); setMeta("property", "og:description", dd);
      if (newImg) setMeta("property", "og:image", newImg);
      E.dirty = true; await E.flush(); toast("Saved"); openSeo();
    };
    // fixes made here change the page files: the page on screen is reloaded, then the panel shows the new report
    const fixHere = async (bd, btn) => {
      const t0 = btn.innerHTML; btn.disabled = true; btn.innerHTML = `<span class="spin"></span>`;
      await E.flush();
      const r = await wsApi("seo/fix", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(bd) }).catch(() => null);
      const x = r ? await r.json().catch(() => ({})) : {};
      if (!r || !r.ok) { btn.disabled = false; btn.innerHTML = t0; return gsAlert(x.error === "ai_busy" ? "The AI is working on your site. Try again when it's done." : x.error || NET), null; }
      if ((x.pages || []).includes(E.page)) await E.loaded(true);
      return x;
    };
    const toAi = (items) => { if (!items.length) return; $("drawer").hidden = true; document.querySelectorAll(".tool").forEach((t) => t.classList.remove("on")); window.sendMsg(seoAiMsg(items)); };
    body.querySelectorAll("[data-fix]").forEach((btn) => btn.onclick = async () => {
      const id = btn.dataset.fix, rel = btn.dataset.rel || null, it = every.find(([r_, x]) => (r_ || "") === (rel || "") && x.id === id);
      if (!it) return;
      const how = it[1].fix;
      if (how === "ai") return toAi([it]);
      if (how === "settings") { $("drawer").hidden = true; return openSettings("general"); }
      const x = await fixHere({ page: rel, id }, btn); if (!x) return;
      const left = Object.entries(x.report.pages).some(([r_, v]) => (rel === null || r_ === rel) && v.issues.some((y) => y.id === id)) || (rel === null && (x.report.site.issues || []).some((y) => y.id === id));
      toast(!x.pages.length || left ? (how === "write" ? "There isn't enough text on the page to write it from. Type it in instead." : "That couldn't be fixed here. Try Fix with AI from the chat.")
        : how === "write" ? "Written from your page and saved. You can change it any time." : "Fixed");
      openSeo(x.report);
    });
    body.querySelectorAll("[data-write]").forEach((btn) => btn.onclick = async () => {
      const which = btn.dataset.write, other = which === "title" ? "#seoDesc" : "#seoTitle", typed = q(other).value, otherDirty = typed.trim() !== (which === "title" ? desc : title).trim();
      const x = await fixHere({ page: E.page, id: which, force: true }, btn); if (!x) return;
      const now = (x.report.pages[E.page] || {})[which === "title" ? "title" : "description"] || "";
      toast(!x.pages.length || !now ? "There isn't enough text on the page to write it from. Type it in instead." : "Written from your page and saved. You can change it any time.");
      await openSeo(x.report);
      if (otherDirty) { const el = body.querySelector(other); if (el) { el.value = typed; el.dispatchEvent(new Event("input")); } }   // what you typed in the other box stays
    });
    const all = q("#seoAll");
    if (all) all.onclick = async () => {
      let x = null;
      if (fixable.length) { seoLoading(body, "Fixing " + (fixable.length === 1 ? "1 problem" : fixable.length + " problems")); x = await fixHere({ page: null, id: "all" }, all); if (!x) return openSeo(); }
      if (forAi.length) { toast(fixable.length ? "Fixed what could be fixed here. The AI is doing the rest." : "The AI is fixing these now."); return toAi(forAi); }
      const left = x ? [...Object.values(x.report.pages).flatMap((v) => v.issues), ...(x.report.site.issues || [])].filter((y) => y.fix === "auto" || y.fix === "write").length : 0;
      toast(!left ? "All fixed" : `Fixed what could be fixed. ${left === 1 ? "1 needs" : left + " need"} your words: see the list.`); openSeo(x && x.report);
    };
    q("#seoAi").onclick = () => { $("drawer").hidden = true; window.sendMsg("Check the SEO of every page (run gssite check) and fix everything it finds. Keep my wording where it's already good."); };
    body.querySelectorAll("[data-pg]").forEach((x) => x.onclick = async () => {
      seoTab = "page"; seoLoading(body, "Opening " + seoName(x.dataset.pg));
      await E.flush();                                  // this page's unsaved edits go to this page, never the next one
      E.page = x.dataset.pg; $("pgSel").value = E.page; await E.loaded(true); openSeo(rep);
    });
  }
  $("tSeo").onclick = () => openSeo();

  // Menu (2026-10-24: "we need easy option to change menus and dropdown menus"): the site's menu as a list — names,
  // where each goes, drag to reorder, dropdown items under any item. The workspace (gsmenu.py) rebuilds the header's desktop
  // bar AND phone menu from it, in the site's own markup, on every page.
  async function openMenu() {
    if (document.body.classList.contains("cms-open") && window.CMS) CMS.close();
    await E.flush();
    const body = drawer("Menu", `<p class="dim small">Reading your menu…</p>`);
    if (E._menuFlush) await E._menuFlush().catch(() => {});      // a save still waiting from the last time it was open goes first
    // QA 2026-11-22 B2: every failed read (workspace waking up, another tab's site, a network blip, a server error) was shown
    // as "This site's header has no menu", even on the starter site whose header has one. Only the workspace's own answer
    // "no_menu" / "no_header" (or an empty list) means there is no menu; anything else is retried once, then "try again".
    const readMenu = async () => { const r = await wsApi("menu").catch(() => null); return { r, d: r ? await r.json().catch(() => ({})) : { error: "net" } }; };
    let { r, d } = await readMenu();
    const failed = (r, d) => !r || (!r.ok && !["no_menu", "no_header", "ai_busy"].includes(d.error));
    if (failed(r, d)) { await new Promise((ok) => setTimeout(ok, 1500)); ({ r, d } = await readMenu()); }
    if (failed(r, d)) {
      body.innerHTML = `<p class="err">${!r ? NET : "Couldn't read your menu just now."}</p><div class="row-btns"><button class="btn sm" id="mnRetry">Try again</button></div>`;
      const b = $("mnRetry"); if (b) b.onclick = () => openMenu();
      return;
    }
    if (d.error || !(d.items || []).length) {
      body.innerHTML = `<p class="dim small">${d.error === "ai_busy" ? "The AI is working on your site. Try again when it's done." : "This site's header has no menu the builder can edit yet."}</p>
        <div class="row-btns"><button class="btn sm grad" id="mnAi">Ask AI to add a menu</button></div>`;
      const b = $("mnAi"); if (b) b.onclick = () => window.askAiWith("Add a clear menu to the header with a link to every page, and make sure it works on phones too.");
      return;
    }
    // every menu on the site (2026-10-24: "customer can have multiple menus"): tabs on top, one list at a time
    const pages = d.pages || [], menus = (d.menus && d.menus.length ? d.menus : [{ id: "main", name: "Main menu", where: "header", dropdowns: true, items: d.items }]);
    // every item carries a tag (_k) from here on: the page's links are found by what the SAVED menu says (what the page
    // shows), then belong to the item with the same tag, however its name or link has been changed since
    let K = 0; const tag = (L) => (L || []).forEach((it) => { it._k = it._k || ++K; tag(it.children); });
    menus.forEach((m) => tag(m.items));
    let cur = menus.find((m) => m.id === E.menuTab) || menus[0], items = JSON.parse(JSON.stringify(cur.items));
    const nice = (p) => p === "index.html" ? "Home" : p.replace(/\.html$/, "").split("/").pop().replace(/[-_]+/g, " ").replace(/^./, (c) => c.toUpperCase());
    let dragFrom = null, timer = 0, saving = false, again = false;
    // where it goes (2026-11-12: "Make these dropdowns custom and like page selection dropdown. Add search option too.
    // When a page is selected … if that page has any ID, show them below in another dropdown"): the page list of the top
    // bar (search, folders, CMS) plus "Web address", and under a page the IDs on it to jump to
    const SVG = (d) => `<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
    const IC_PG = SVG('<path d="M6 3h8l4 4v14H6z"/><path d="M14 3v4h4"/>'), IC_HOME = SVG('<path d="M4 11l8-7 8 7v9H4z"/><path d="M10 20v-6h4v6"/>');
    const IC_WEB = SVG('<circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3c2.5 2.6 3.8 5.6 3.8 9s-1.3 6.4-3.8 9c-2.5-2.6-3.8-5.6-3.8-9S9.5 5.6 12 3z"/>');
    const IC_HASH = SVG('<path d="M9 4L7 20M17 4l-2 16M4 9h16M3 15h16"/>'), IC_TOP = SVG('<path d="M5 4h14M12 20V9M7 13l5-5 5 5"/>');
    const CHEV = '<svg class="mn-chev" viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 9l6 6 6-6"/></svg>';
    // "about.html", "./about", "/about", "blog/", "#faq", "about.html#team" → { page, id }; a web address → null
    const splitHref = (h) => {
      h = String(h || "").trim(); if (!h || /^[a-z][a-z0-9+.-]*:/i.test(h) || h.startsWith("//")) return null;
      const i = h.indexOf("#"), a = (i < 0 ? h : h.slice(0, i)).split("?")[0].replace(/^\.?\//, ""), id = i < 0 ? "" : h.slice(i + 1);
      const cands = !a ? ["index.html"] : [a, a + ".html", a.replace(/\/$/, "") + "/index.html", a === "" ? "index.html" : ""];
      const page = cands.find((c) => c && pages.includes(c)); return page ? { page, id } : null;
    };
    const ids = {};                                     // page → [[id, title, sub]] (read from the saved page, once per opening)
    const idsOf = (page) => ids[page] || (ids[page] = (async () => {
      try {
        const r = await wsApi("src?path=" + encodeURIComponent(page)); if (!r.ok) return [];
        const dp = new DOMParser().parseFromString(await r.text(), "text/html"), seen = new Set(), out = [];
        dp.querySelectorAll("[id]").forEach((x) => {
          const id = x.id; if (!/^[A-Za-z][\w-]{0,63}$/.test(id) || /^gs-/i.test(id) || seen.has(id)) return;
          if (/^(INPUT|SELECT|TEXTAREA|OPTION|LABEL|SCRIPT|STYLE|TEMPLATE|META|LINK|BUTTON)$/.test(x.tagName)) return;
          if (x.closest("svg, head, header, [data-gs-part='header'], [data-gs-section='header'], template")) return;   // the menu itself, icon parts
          seen.add(id);
          const hd = x.matches("h1,h2,h3,h4,h5,h6") ? x : x.querySelector("h1,h2,h3,h4");
          const said = (x.getAttribute("data-gs-name") || x.getAttribute("aria-label") || (hd && hd.textContent) || x.textContent || "").replace(/\s+/g, " ").trim();
          const kind = /^(SECTION|FOOTER|MAIN|ARTICLE)$/.test(x.tagName) || x.hasAttribute("data-gs-section") ? "Section" : /^H\d$/.test(x.tagName) ? "Heading" : x.tagName === "FORM" ? "Form" : "Block";
          out.push([id, said ? (said.length > 48 ? said.slice(0, 46) + "…" : said) : "#" + id, `#${id} · ${kind}`]);
        });
        return out;
      } catch (e) { return []; }
    })());
    const linkSel = (href, path) => {
      const sp = splitHref(href);
      if (!sp) return `<button type="button" class="mn-dd mn-pg" data-path="${path}" aria-haspopup="dialog" aria-label="Where it goes: web address">${IC_WEB}<span>Web address</span>${CHEV}</button>
        <input class="mn-url" data-path="${path}" value="${esc(href)}" placeholder="https://… or mailto:… or tel:…" spellcheck="false" aria-label="Web address">`;
      return `<button type="button" class="mn-dd mn-pg" data-path="${path}" aria-haspopup="dialog" aria-label="Where it goes: ${esc(nice(sp.page))}">${sp.page === "index.html" ? IC_HOME : IC_PG}<span>${esc(nice(sp.page))}</span>${CHEV}</button>
        <button type="button" class="mn-dd mn-sec" data-path="${path}" data-page="${esc(sp.page)}" data-id="${esc(sp.id)}" aria-haspopup="dialog"${sp.id ? "" : " hidden"}>${sp.id ? IC_HASH : IC_TOP}<span>${sp.id ? esc(sp.id) : "Top of the page"}</span>${CHEV}</button>`;
    };
    // the section button says what the ID is once the page is read; a page without IDs shows none (unless the link has one)
    const secLabels = () => body.querySelectorAll(".mn-sec").forEach((b) => idsOf(b.dataset.page).then((L) => {
      if (!b.isConnected) return;
      const id = b.dataset.id, hit = L.find((x) => x[0] === id);
      b.hidden = !id && !L.length;
      b.classList.toggle("bad", !!id && !hit);
      b.querySelector("span").textContent = !id ? "Top of the page" : hit ? id : `${id} (not on this page)`;
      b.title = !id ? "Pick a section of this page to jump to" : hit ? hit[1] : "This ID isn't on the page any more. Pick another section.";
      b.setAttribute("aria-label", "Section: " + b.querySelector("span").textContent);
    }));
    const row = (it, path, sub) => `<div class="mn-row${sub ? " sub" : ""}" data-path="${path}" draggable="false">
        <span class="mn-grip" title="Drag to reorder" aria-hidden="true">${BI('<circle cx="9" cy="6" r="1" fill="currentColor"/><circle cx="15" cy="6" r="1" fill="currentColor"/><circle cx="9" cy="12" r="1" fill="currentColor"/><circle cx="15" cy="12" r="1" fill="currentColor"/><circle cx="9" cy="18" r="1" fill="currentColor"/><circle cx="15" cy="18" r="1" fill="currentColor"/>')}</span>
        <div class="mn-main"><input class="mn-label" data-path="${path}" value="${esc(it.label)}" placeholder="Name" maxlength="60" aria-label="Name">
          <div class="mn-where">${it.design && !it.href ? "" : linkSel(it.href || "", path)}${it.design ? `<span class="mn-design" title="${esc((it.children || []).map((c) => c.label).join(" · "))}">${SVG('<path d="M4 6h16M4 12h16M4 18h10"/>')}<span>Dropdown · ${it.count || (it.children || []).length} links</span></span>` : ""}</div></div>
        <div class="mn-acts">${sub || !cur.dropdowns || it.design ? "" : `<button type="button" class="mn-add-sub" data-path="${path}" title="Add a dropdown item under it" aria-label="Add a dropdown item">${BI('<path d="M12 4V20M4 12H20" stroke="currentColor" stroke-width="1.5"/>')}</button>`}
          <button type="button" class="mn-del" data-path="${path}" title="Remove" aria-label="Remove">${BI('<path d="M18 6L6 18M6 6L18 18" stroke="currentColor" stroke-width="1.5"/>')}</button></div></div>`;
    const get = (path) => { const [a, b] = path.split(".").map(Number); return b == null ? items[a] : items[a].children[b]; };
    const listOf = (path) => { const [a, b] = path.split(".").map(Number); return b == null ? items : items[a].children; };
    const render = () => {
      const note = cur.id === "main" ? `Your top menu${d.phone ? " and phone menu" : ""}, on every page. Drag to reorder; <b>+</b> adds a dropdown item.`
        : cur.where === "footer" ? "This list in your footer, on every page. Drag to reorder." : `This menu in your header${d.phone ? " (and its links in the phone menu)" : ""}, on every page. Drag to reorder.`;
      // which menu: one dropdown, grouped Header / Footer (2026-10-24: "show this as dropdown")
      const opt = (m) => `<option value="${esc(m.id)}"${m.id === cur.id ? " selected" : ""}>${esc(m.name.replace(/^Footer: /, ""))}</option>`;
      const hd = menus.filter((m) => m.where !== "footer"), ft = menus.filter((m) => m.where === "footer");
      body.innerHTML = `${menus.length > 1 ? `<label class="mn-pick"><span class="label">Menu to edit</span>
          <select id="mnPick" aria-label="Menu to edit">${hd.length ? `<optgroup label="Header">${hd.map(opt).join("")}</optgroup>` : ""}${ft.length ? `<optgroup label="Footer">${ft.map(opt).join("")}</optgroup>` : ""}</select></label>` : ""}
        <p class="dim small mn-note">${note}</p>
        <div class="mn-list">${items.map((it, i) => row(it, String(i), false) + (it.design ? "" : (it.children || []).map((c, j) => row(c, i + "." + j, true)).join(""))).join("")}</div>
        ${items.some((it) => it.design) ? `<p class="dim small mn-note">A dropdown from the design keeps its own look. Rename, move or remove it here; change its links on the page.</p>` : ""}
        <button type="button" class="btn sm mn-add" ${items.length >= 12 ? "disabled" : ""}>${BI('<path d="M12 4V20M4 12H20" stroke="currentColor" stroke-width="1.5"/>')}<span>${cur.where === "footer" ? "Add link" : "Add menu item"}</span></button>
        <p class="dim small mn-state" id="mnState" aria-live="polite"></p>`;
      wire();
    };
    const state = (t) => { const x = $("mnState"); if (x) x.textContent = t; };
    // the page shows a change at once (2026-11-11: "I removed menu from the panel, but takes too long to update in the
    // editor"): each item's links on the page are found when the panel opens; a removed one is hidden and a renamed one says
    // its new name right away, while the save (all pages) runs behind. Only editor marks: never saved into the page.
    const byK = new Map(), els = { get: (it) => it && byK.get(it._k), set: (it, v) => { if (it) byK.set(it._k, v); } };
    const linksOf = (m) => { if (!doc || E.mode !== "edit") return [];
      const roots = [...doc.querySelectorAll(m.where === "footer" ? 'footer, [data-gs-part="footer"]' : 'header, [data-gs-part="header"], nav')];
      const foot = (a) => a.closest('footer, [data-gs-part="footer"]');           // a header menu never touches the footer's links
      return [...new Set(roots.flatMap((r) => [...r.querySelectorAll("a[href]")]))].filter((a) => m.where === "footer" || !foot(a)); };
    const mapItems = () => { const all = linksOf(cur), norm = (t) => String(t || "").replace(/\s+/g, " ").trim().toLowerCase();
      byK.clear();
      const walk = (L) => L.forEach((it) => { els.set(it, all.filter((a) => norm(a.textContent) === norm(it.label) && (a.getAttribute("href") || "") === (it.href || ""))); walk(it.children || []); });
      walk(cur.items); };
    const hideNow = (it) => { (els.get(it) || []).forEach((a) => { const li = a.parentElement && a.parentElement.tagName === "LI" && a.parentElement.children.length === 1 ? a.parentElement : a; li.setAttribute("data-gs-ed-gone", ""); });
      (it.children || []).forEach(hideNow);
      if (doc && !doc.getElementById("gs-ed-mngone")) { const st = doc.createElement("style"); st.id = "gs-ed-mngone"; st.textContent = "[data-gs-ed-gone]{display:none!important}"; (doc.head || doc.documentElement).appendChild(st); } };
    // a new item shows at once too (2026-11-12: "Why saving menu takes too much time and still cannot update in
    // real-time?" — a new item only appeared after the save rebuilt every page, so renaming it showed nothing): a copy of
    // the last item's link stands in for it until the page comes back from the save (an editor mark: never saved)
    const addNow = (it) => {
      const prev = [...items].reverse().find((x) => x !== it && (els.get(x) || []).some((a) => a.isConnected)); if (!prev) return;
      const made = [];
      (els.get(prev) || []).filter((a) => a.isConnected).forEach((a) => {
        const unit = a.parentElement && a.parentElement.tagName === "LI" && a.parentElement.children.length === 1 ? a.parentElement : a;
        const c = unit.cloneNode(true), ca = c.tagName === "A" ? c : c.querySelector("a"); if (!ca) return;
        [c, ...c.querySelectorAll("*")].forEach((x) => { ["id", "data-gs-id", "aria-current"].forEach((k) => x.removeAttribute(k)); [...x.attributes].forEach((t) => { if (/^data-gs-ed-/.test(t.name)) x.removeAttribute(t.name); }); });
        c.setAttribute("data-gs-ed-mnnew", ""); ca.setAttribute("href", it.href || "#"); ca.textContent = it.label;
        unit.after(c); made.push(ca);
      });
      els.set(it, made);
    };
    // a new order shows at once: in each copy of the menu (desktop bar, phone menu) its links are put in the list's order
    const orderNow = (L) => {
      const unitOf = (a) => a.parentElement && a.parentElement.tagName === "LI" && a.parentElement.children.length === 1 ? a.parentElement : a;
      const groups = new Map();
      L.forEach((it) => (els.get(it) || []).filter((a) => a.isConnected).forEach((a) => { const u = unitOf(a), par = u.parentElement; if (!par) return;
        if (!groups.has(par)) groups.set(par, []); const g = groups.get(par); if (!g.includes(u)) g.push(u); }));
      groups.forEach((us, par) => { if (us.length < 2) return;
        if (!par.hasAttribute("data-gs-ed-ord")) { par.setAttribute("data-gs-ed-ord", ""); [...par.children].forEach((k, i) => k.setAttribute("data-gs-ed-i", i)); }
        const first = us.slice().sort((x, y) => (x.compareDocumentPosition(y) & 4 ? -1 : 1))[0], mk = doc.createComment("");
        par.insertBefore(mk, first); us.forEach((u) => par.insertBefore(u, mk)); mk.remove(); });
    };
    const linkNow = (it) => (els.get(it) || []).forEach((a) => { if (!a.isConnected) return;
      if (!a.hasAttribute("data-gs-ed-href0") && !a.closest("[data-gs-ed-mnnew]")) a.setAttribute("data-gs-ed-href0", a.getAttribute("href") || "");
      a.setAttribute("href", it.href || "#"); });
    const nameNow = (it) => (els.get(it) || []).forEach((a) => { const t = [...a.childNodes].filter((n) => n.nodeType === 3 && n.textContent.trim());
      if (t.length === 1 && a.children.length <= 1 && !a.hasAttribute("data-gs-ed-txt0")) a.setAttribute("data-gs-ed-txt0", t[0].textContent);
      if (t.length === 1 && a.children.length <= 1) t[0].textContent = t[0].textContent.replace(/\S.*\S|\S/s, () => it.label); });
    // after a save the page is reloaded: the links are found again (by what they say now) before the next change
    const fresh = () => { const any = []; const walk = (L) => L.forEach((x) => { any.push(...(els.get(x) || [])); walk(x.children || []); }); walk(items);
      if (!any.length || any.some((a) => !a.isConnected || a.ownerDocument !== doc)) mapItems(); };     // (a reloaded page is a new document)
    mapItems();
    // typing waits a moment; a removal, a new item, a new order or a new link saves at once
    const save = (now) => { clearTimeout(timer); timer = setTimeout(send, now ? 0 : 700); state("Saving…"); };
    // saves run one after another, each with the menu and items it was made for (switching menus mid-save loses nothing)
    let chain = Promise.resolve(), pend = 0;
    const send = () => {
      timer = 0;
      if (items.some((it) => !it.label.trim() || (it.children || []).some((c) => !c.label.trim()))) { state("Every item needs a name."); return chain; }
      // a web address still being typed ("https://" alone) is never saved as a link that goes nowhere
      const half = (h) => /^(|h|ht|htt|https?|https?:|https?:\/{1,2}|https?:\/\/[^.\s/]*|mailto:|tel:)$/i.test(String(h || "").trim());
      if (items.some((it) => (!(it.design && !it.href) && half(it.href)) || (!it.design && (it.children || []).some((c) => half(c.href))))) { state("Finish the web address (https://…, mailto:… or tel:…) to save."); return chain; }
      // base = the list these items grew from (what this panel last opened, sent or took in), never m.items: a merged
      // list this panel has not taken in yet (typing went on) must still count as the other tab's change next time
      const m = cur, snap = JSON.parse(JSON.stringify(items));
      pend++;
      chain = chain.then(async () => {
        const base = m._base || m.items;          // read when it goes out: a save queued behind another starts from that one
        await E.flush();                        // typing in the page is saved first, so the reload never overwrites it
        // with the list it started from: a change made meanwhile in another tab (or device) is merged in, never lost
        const res = await wsApi("menu", jpost({ menu: m.id, items: snap, base, fast: true, page: E.page })).catch(() => null); const x = res ? await res.json().catch(() => ({})) : {};
        if (!res) { state("Couldn't save — check your connection and try again."); return; }
        if (!res.ok) { state(""); gsAlert(x.error === "ai_busy" ? "The AI is working on your site. Try again when it's done." : x.error || "The menu couldn't be saved."); return; }
        const merged = x.merged && Array.isArray(x.items);
        // the server's list keeps each item's tag (found by name + link in what was sent), so the page's links stay found
        if (merged) { const flat = []; const f = (L) => (L || []).forEach((it) => { flat.push(it); f(it.children); }); f(snap);
          const re = (L) => (L || []).forEach((it) => { const i = flat.findIndex((o) => o.label === it.label && (o.href || "") === (it.href || ""));
            if (i >= 0) { it._k = flat[i]._k; if (flat[i].count != null && it.count == null) it.count = flat[i].count; flat.splice(i, 1); } re(it.children); });
          re(x.items); tag(x.items); }
        m.items = merged ? x.items : snap; m._base = snap; if (m === cur) state("Saved on every page");
        // taken in only when nothing new waits (in the timer, or in a send already queued): those merge next time instead
        if (merged && m === cur && !timer && pend === 1) { items = JSON.parse(JSON.stringify(m.items)); m._base = m.items; mapItems(); render(); }
        await loadFiles(); E.load();
      }).catch(() => state(NET)).finally(() => { pend--; });
      return chain;
    };
    E._menuFlush = () => { if (timer) { clearTimeout(timer); return send(); } return chain; };
    // another tab saved a menu: this panel reads them again, unless a change of its own is waiting (that one merges)
    E._menuRefresh = () => chain.then(() => {
      if (timer || $("drawer").hidden || $("drawerTitle").textContent !== "Menu" || !body.isConnected || body.contains(document.activeElement)) return;
      openMenu();
    });
    const wire = () => {
      const pick = $("mnPick");
      if (pick) pick.onchange = async () => {
        if (pick.value === cur.id) return;
        const to = pick.value;
        if (timer) { clearTimeout(timer); await send(); } else await chain;       // the open list is saved before switching
        cur = menus.find((m) => m.id === to) || cur; E.menuTab = cur.id; items = JSON.parse(JSON.stringify(cur.items)); cur._base = cur.items; mapItems(); render();
      };
      body.querySelectorAll(".mn-label").forEach((x) => x.oninput = () => { fresh(); const it = get(x.dataset.path); it.label = x.value; if (x.value.trim()) nameNow(it); save(); });
      body.querySelectorAll(".mn-pg").forEach((x) => x.onclick = (e) => {
        e.stopPropagation(); const it = get(x.dataset.path), sp = splitHref(it.href);
        pagePick(x, { pages, cur: sp ? sp.page : "__url", extra: [["__url", "Web address", "A site, email (mailto:) or phone (tel:)", IC_WEB]], onPick: (p) => {
          if (p === "__url") { fresh(); it.href = /^(https?:|mailto:|tel:)/.test(it.href) ? it.href : "https://"; render(); const u = body.querySelector(`.mn-url[data-path="${x.dataset.path}"]`); if (u) { u.focus(); u.select(); } return; }
          fresh(); it.href = p; linkNow(it); render(); save(true);
          const nb0 = body.querySelector(`.mn-pg[data-path="${x.dataset.path}"]`); if (nb0) nb0.focus();
          const nb = body.querySelector(`.mn-sec[data-path="${x.dataset.path}"]`);   // a page with sections: its list is right there
          if (nb) idsOf(p).then((L) => { if (L.length && nb.isConnected) { nb.classList.add("pulse"); setTimeout(() => nb.classList.remove("pulse"), 900); } });
        } });
      });
      body.querySelectorAll(".mn-sec").forEach((x) => x.onclick = async (e) => {
        e.stopPropagation(); const it = get(x.dataset.path), page = x.dataset.page;
        if ($("pgPop") && $("pgPop")._btn === x) return $("pgPop")._close();
        await E.flush(); delete ids[page]; const L = await idsOf(page);
        if (!x.isConnected) return;
        idPick(x, L, x.dataset.id, (id) => { fresh(); it.href = id ? page + "#" + id : page; linkNow(it); render(); save(true); });
      });
      secLabels();
      body.querySelectorAll(".mn-url").forEach((x) => x.oninput = () => { fresh(); const it_ = get(x.dataset.path); it_.href = x.value.trim(); linkNow(it_); if (/^(https?:\/\/[^/\s]+\.|#[\w-]|mailto:\S+@|tel:\+?\d)/.test(x.value.trim())) save(); });
      body.querySelectorAll(".mn-del").forEach((x) => x.onclick = () => {
        const L = listOf(x.dataset.path), i = Number(x.dataset.path.split(".").pop());
        if (L === items && items.length === 1) return gsAlert("The menu needs at least one item.");
        fresh(); hideNow(L[i]); L.splice(i, 1); render(); save(true);
      });
      body.querySelectorAll(".mn-add-sub").forEach((x) => x.onclick = () => {
        const it = get(x.dataset.path); it.children = it.children || [];
        if (it.children.length >= 12) return;
        it.children.push({ label: "New item", href: pages[0] || "index.html", _k: ++K }); render(); save(true);
        const inp = body.querySelector(`.mn-label[data-path="${x.dataset.path}.${it.children.length - 1}"]`); if (inp) { inp.focus(); inp.select(); }
      });
      const add = body.querySelector(".mn-add");
      add.onclick = () => { fresh(); const it = { label: "New item", href: pages[0] || "index.html", children: [], _k: ++K }; items.push(it); addNow(it); render(); save(true);
        const inp = body.querySelector(`.mn-label[data-path="${items.length - 1}"]`); if (inp) { inp.focus(); inp.select(); } };
      // drag by the grip: top-level rows move among the top level, dropdown rows within their own dropdown
      body.querySelectorAll(".mn-row").forEach((rw) => {
        const g = rw.querySelector(".mn-grip");
        g.onpointerdown = () => { rw.draggable = true; };
        rw.ondragstart = (e) => { dragFrom = rw.dataset.path; rw.classList.add("dragging"); e.dataTransfer.effectAllowed = "move"; try { e.dataTransfer.setData("text/plain", dragFrom); } catch (_) {} };
        rw.ondragend = () => { rw.draggable = false; rw.classList.remove("dragging"); body.querySelectorAll(".drop-a,.drop-b").forEach((z) => z.classList.remove("drop-a", "drop-b")); };
        rw.ondragover = (e) => {
          if (!dragFrom) return;
          const same = dragFrom.includes(".") === rw.dataset.path.includes(".") && (!dragFrom.includes(".") || dragFrom.split(".")[0] === rw.dataset.path.split(".")[0]);
          if (!same) return;
          e.preventDefault(); const r = rw.getBoundingClientRect(), below = e.clientY > r.top + r.height / 2;
          rw.classList.toggle("drop-b", below); rw.classList.toggle("drop-a", !below);
        };
        rw.ondragleave = () => rw.classList.remove("drop-a", "drop-b");
        rw.ondrop = (e) => {
          e.preventDefault(); if (!dragFrom || dragFrom === rw.dataset.path) return;
          const L = listOf(dragFrom), from = Number(dragFrom.split(".").pop()); let to = Number(rw.dataset.path.split(".").pop());
          if (rw.classList.contains("drop-b")) to += 1;
          const [mv] = L.splice(from, 1); if (from < to) to -= 1; L.splice(to, 0, mv);
          dragFrom = null; fresh(); orderNow(L); render(); save(true);
        };
      });
    };
    render();
  }
  E.openMenu = openMenu;
  if ($("tMenu")) $("tMenu").onclick = openMenu;

  // Publish: the customer's own hosting
  const PICON = {
    grayskills: `<svg class="bv-mark" viewBox="0 0 100 100" width="20" height="20" aria-hidden="true"><rect width="100" height="100" rx="22" fill="#1E3BFF"/><polygon points="23,19 54,19 67,32 67,46 36,46 23,33" fill="#FFD60A"/><polygon points="23,52 66,52 79,65 79,83 36,83 23,70" fill="#FFFFFF"/></svg>`,
    vercel: `<svg viewBox="0 0 76 65" width="15" height="13"><path fill="currentColor" d="M37.5 0 75 65H0z"/></svg>`,
    github: `<svg viewBox="0 0 24 24" width="17" height="17"><path fill="currentColor" d="M12 .3a12 12 0 0 0-3.8 23.4c.6.1.8-.3.8-.6v-2c-3.3.7-4-1.6-4-1.6-.6-1.4-1.4-1.8-1.4-1.8-1-.7.1-.7.1-.7 1.2.1 1.8 1.2 1.8 1.2 1.1 1.8 2.8 1.3 3.5 1 0-.8.4-1.3.7-1.6-2.7-.3-5.5-1.3-5.5-5.9 0-1.3.5-2.4 1.2-3.2 0-.4-.5-1.6.2-3.2 0 0 1-.3 3.3 1.2a11.5 11.5 0 0 1 6 0C17.3 4.7 18.3 5 18.3 5c.7 1.6.2 2.9.1 3.2.8.8 1.2 1.9 1.2 3.2 0 4.6-2.8 5.6-5.5 5.9.5.4.9 1 .9 2.2v3.3c0 .3.1.7.8.6A12 12 0 0 0 12 .3"/></svg>`,
    cloudflare: `<svg viewBox="0 0 24 24" width="18" height="18" fill="none"><path d="M16.5 15.5H6.2a3.2 3.2 0 0 1-.4-6.37A4.6 4.6 0 0 1 14.6 7.6a3.9 3.9 0 0 1 5.6 3.5 2.4 2.4 0 0 1-.3 4.4" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/></svg>`,
    ftp: `<svg viewBox="0 0 24 24" width="17" height="17" fill="none"><path d="M2 7C2 5.11 2 4.17 2.59 3.59 3.17 3 4.11 3 6 3h12c1.89 0 2.83 0 3.41.59C22 4.17 22 5.11 22 7s0 2.83-.59 3.41C20.83 11 19.89 11 18 11H6c-1.89 0-2.83 0-3.41-.59C2 9.83 2 8.89 2 7ZM2 17c0-1.89 0-2.83.59-3.41C3.17 13 4.11 13 6 13h12c1.89 0 2.83 0 3.41.59.59.58.59 1.52.59 3.41s0 2.83-.59 3.41c-.58.59-1.52.59-3.41.59H6c-1.89 0-2.83 0-3.41-.59C2 19.83 2 18.89 2 17Z" stroke="currentColor" stroke-width="1.5"/><path d="M6 7h.01M6 17h.01" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"/></svg>`,
    netlify: `<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"><path d="M12 3l9 9-9 9-9-9z"/><path d="M12 8v8M8 12h8"/></svg>`,
  };
  // into / part (Site settings, 2026-10-24): the same Publish screens drawn inside the settings window — "domain" (Bilvo
  // address + own domain) or "hosting" (your own Vercel / GitHub / Netlify)
  // what Publish showed last, per site: the panel opens from it at once and the fresh answer follows (2026-10-31:
  // "publish panel should load much faster, almost instantly"); warmed when a site opens, so even the first open is quick
  const PUBC = {};
  const pubKeyOf = () => (GS.ws && GS.ws.site) || "x";
  // the own-domain answer comes with it (2026-11-01: the panel showed the free address first, then switched to the
  // domain a few seconds later): the first drawing is already the right one
  // every call about "this site" says which site this tab is on (2026-11-14: "User can load unlimited different projects
  // of his own in many tabs, and that should not cause any issue"): the server then answers for this tab's site, never the
  // one another tab opened last (the Publish panel showed another site's address)
  const getPJ = (u) => fetch(P + u, { credentials: "same-origin", headers: { ...(window.siteHdr ? siteHdr() : {}) } }).then((r) => r.ok ? r.json() : null).catch(() => null);
  const PUBF = {};               // a load on its way (warming, or the open before): Publish waits for it instead of asking twice
  const pubFetch = (force) => { const k = pubKeyOf(); if (PUBF[k] && !force) return PUBF[k];      // force: after an action, never an older answer
    const f = PUBF[k] = Promise.all([getPJ("/api/hosting"), getPJ("/api/sitename"), getPJ("/api/domain")])
      .then(([d, sn, dm]) => { if (d && sn && pubKeyOf() === k) PUBC[k] = { d, sn, dm, at: Date.now() }; if (dm && pubKeyOf() === k) domainBox.live = domLive(dm); return [d, sn, dm]; })
      .finally(() => { if (PUBF[k] === f) delete PUBF[k]; });
    return f; };
  E.pubWarm = () => { const c = PUBC[pubKeyOf()]; if (!c || Date.now() - c.at > 60000) pubFetch(); };
  // a plan limit on Publish (2026-11-17: Free builds and previews, going live is on paid plans): the server's message
  // ends with the pricing address → the friendly upgrade popup ("See plans"), never red error text
  const pubPlan = window.pubPlan = (x) => { const m = String((x && (x.error || x.message)) || "");
    if (window.gsUpgrade && /bilvo\.io\/pricing/i.test(m)) { gsUpgrade(m); return true; } return false; };
  // A publish runs on the server as a job (one per site: a second Publish joins it, never starts another). The panel follows
  // that job wherever it is opened (2026-12-05: closed and opened again, it showed "Publish" while his big site was
  // still publishing): after a reopen, a reload or in another tab it asks /api/publish/status and shows the same
  // "Publishing… / Uploading your site" until the job ends. One watcher per tab and site; every open panel paints from it.
  const PUBW = { p: null, k: null, st: null, mine: 0, mineEnd: 0, away: null, again: null, done: null };
  const pubStatusOf = (hdr) => fetch(P + "/api/publish/status", { credentials: "same-origin", headers: { "X-GSW": "1", ...hdr } }).then((x) => x.ok ? x.json() : null).catch(() => null);
  const pubLine = (x) => { const n = x && x.total ? ` · ${Math.min(x.done || 0, x.total)} of ${x.total} files` : "";
    return `<span class="spin"></span> ${x && x.stage === "connect" ? "Connecting to your server" : "Uploading your site"}${n}. You can close this window: it keeps going.`; };
  const pubPaint = () => document.querySelectorAll(".pub-prog").forEach((l) => { l.innerHTML = pubLine(PUBW.st); });
  const pubReset = () => {         // every panel back to normal (no job followed any more)
    PUBW.p = null; PUBW.k = null; PUBW.st = null; document.querySelectorAll(".pub-prog").forEach((l) => l.remove());
    document.querySelectorAll("[data-pubbusy]").forEach((b) => { b.disabled = false; b.textContent = b.dataset.pubbusy; b.removeAttribute("data-pubbusy"); });
  };
  const pubWatch = (st) => {       // the job's end: { ok, x } exactly like the publish request's own answer
    if (st) PUBW.st = st;
    if (PUBW.p && PUBW.k === pubKeyOf() && PUBW.done !== PUBW.p) return PUBW.p;
    const hdr = window.siteHdr ? siteHdr() : {}, k = pubKeyOf();    // this site's job, even if the tab opens another one meanwhile
    const p = (async () => {
      try {
        for (let i = 0, miss = 0; i < 600; i++) {                      // up to ~30 minutes (the server stops at 25)
          await new Promise((r) => setTimeout(r, 3000));
          if (PUBW.done === p) return { ok: true, x: {}, quiet: true };  // this tab's own click already has the answer
          const r = await pubStatusOf(hdr);
          if (!r) {                                                     // a blip: ask again; a minute of no answer: say so
            if (++miss >= 20) return { ok: false, x: { error: "We couldn't check on your publish. Reload the page to see how it went." } };
            continue;
          }
          miss = 0;
          if (r.running) { if (PUBW.p === p) { PUBW.st = r; pubPaint(); } continue; }
          if (r.none) return { ok: false, x: { error: "Your publish was interrupted. Press Publish again: it carries on with what's left." } };
          return { ok: (r.status || 500) < 400, x: r.result || {} };
        }
        return { ok: false, x: { error: "Your publish is taking very long. Check back in a few minutes." } };
      } finally {
        if (PUBW.p === p) pubReset();     // every panel back to normal; the click that started it (if any) then says how it went
      }
    })();
    PUBW.p = p; PUBW.k = k;
    return p;
  };
  // a site over the publish limit is told what to do about it (2026-12-05: the popup only said "too big")
  const pubTooBig = (res) => {
    const e = res && !res.ok && res.x && res.x.error;
    if (typeof e === "string" && /too big to publish/i.test(e) && !/make it smaller/i.test(e)) res.x = Object.assign({}, res.x, { error: e.replace(/\s*$/, "") + " To publish it, make it smaller: delete photos, videos and pages you don't use, or swap big photos for smaller ones. If your site really needs to be this big, contact Bilvo support." });
    return res;
  };
  // the end of a job this tab's own click isn't waiting for (opened after a reload, in another tab, or the panel was drawn
  // again): said once, and the panel, if it is still open, shows the fresh state
  const pubDoneAway = (res) => {
    const x = (res && res.x) || {};
    if (res && res.ok) toast(x.site && x.site.warn ? "Uploaded. Open Publish to see why it isn't showing yet." : "Your site is published.");
    else if (!pubPlan(x)) { const e_ = res && !res.ok ? pubTooBig({ ok: false, x }).x.error : x.error; gsAlert(typeof e_ === "string" && !/^[a-z_]+$/.test(e_) ? e_ : "Publishing failed. Try again."); }
    if (PUBW.again) PUBW.again();
  };
  async function openPublish(into, part, fresh) {
    if (window.BILVO_OSS) {           // Bilvo Self-Hosted: no cloud hosting — the site's files, ready for any host
      await E.flush();
      const dl = `<p class="pv-head">Publish your site</p><p class="pv-lead">Download every page, photo and file in one .zip, then upload it to any web host
        (Netlify, Vercel, GitHub Pages, Cloudflare Pages or your own server).</p>
        <a class="pv-dl" href="${GS.ws.base}/p/__zip"><span class="pv-dl-t"><b>Download your website</b><i>Plain HTML, CSS and pictures · ready to host anywhere</i></span></a>
        <p class="dim small" style="white-space:normal;margin-top:14px">Want hosting, a domain and Bilvo AI? <a href="https://bilvo.io" target="_blank" rel="noopener">Try Bilvo Cloud → bilvo.io</a></p>`;
      if (into) { into.innerHTML = dl; return; }
      drawer("Publish", dl); return;
    }
    // never over another tab or another panel (a publish that ends after the drawer was closed must not pop it open again,
    // or draw over Styles); after an action, always the fresh state
    const shown = () => into ? into.isConnected && (!part || E.setSec === part) : !$("drawer").hidden && $("drawerTitle").textContent === "Publish";
    const again = () => { if (!shown()) return; return openPublish(into, part, true); };
    // 2026-10-31: "it takes time to open the publish panel" — the drawer opens at once with a light placeholder, and
    // the save, the hosting list and the site's address load side by side (they used to wait for each other)
    if (!into && ($("drawer").hidden || $("drawerTitle").textContent !== "Publish"))
      drawer("Publish", `<div class="pub-skel"><i></i><i></i><i class="s"></i><i class="b"></i></div>`);
    const getJ = (u) => fetch(u, { credentials: "same-origin", headers: { ...(window.siteHdr ? siteHdr() : {}) } }).then((r) => r.json()).catch(() => null);
    const cached = !fresh && PUBC[pubKeyOf()];
    let d, sn0, dm0;
    if (cached) { d = JSON.parse(JSON.stringify(cached.d)); sn0 = { ...cached.sn }; dm0 = cached.dm; E.flush();
      // the fresh answer follows; drawn again only when something changed (and the panel is still this one)
      pubFetch().then(([d2, s2, m2]) => { if (d2 && s2 && JSON.stringify([d2, s2, m2]) !== JSON.stringify([cached.d, cached.sn, cached.dm])) again(); }); }
    else [, [d, sn0, dm0]] = await Promise.all([E.flush(), pubFetch(fresh)]);
    if (dm0) domainBox.live = domLive(dm0);
    if (!d) { const m = `<p class="err">${NET}</p>`; if (!into) drawer("Publish", m); else if (into.isConnected && (!part || E.setSec === part)) into.innerHTML = m; return; }
    d.providers = d.providers || {};
    const ago = (t) => { if (!t) return ""; const m = Math.round((Date.now() / 1000 - t) / 60); return m < 1 ? "just now" : m < 60 ? m + " min ago" : m < 1440 ? Math.round(m / 60) + " h ago" : Math.round(m / 1440) + " d ago"; };
    const host = (u) => esc(String(u || "").replace(/^https?:\/\//, "").replace(/\/$/, ""));
    const ext = `<svg viewBox="0 0 24 24" width="12" height="12" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M11.0991 3.00012C7.45013 3.00669 5.53932 3.09629 4.31817 4.31764C3.00034 5.63568 3.00034 7.75704 3.00034 11.9997C3.00034 16.2424 3.00034 18.3638 4.31817 19.6818C5.63599 20.9999 7.75701 20.9999 11.9991 20.9999C16.241 20.9999 18.3621 20.9999 19.6799 19.6818C20.901 18.4605 20.9906 16.5493 20.9972 12.8998" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="1.5"/><path d="M20.556 3.49612L11.0487 13.0586M20.556 3.49612C20.062 3.00151 16.7343 3.04761 16.0308 3.05762M20.556 3.49612C21.05 3.99074 21.0039 7.32273 20.9939 8.02714" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="1.5"/></svg>`;
    const order = ["vercel", "cloudflare", "netlify", "github", "ftp"];
    // their own domain on that host (2026-10-24: "can't these platforms add the domain like we publish?"): we add it
    // at the host with the same connection; the customer only copies the DNS records shown, and we check until it's live
    const hostDom = (p, v) => {
      const dom = v.site && v.site.domain;
      return `<div class="hd${dom ? " has" : ""}" data-hd="${esc(p)}" data-dom="${esc(dom || "")}">
        ${dom ? `<div class="hd-on"><span class="hd-globe">${BI('<circle cx="12" cy="12" r="10" stroke="currentColor" stroke-width="1.5"/><path d="M8 12C8 18 12 22 12 22C12 22 16 18 16 12C16 6 12 2 12 2C12 2 8 6 8 12Z" stroke="currentColor" stroke-linejoin="round" stroke-width="1.5"/><path d="M21 15H3M21 9H3" stroke="currentColor" stroke-linecap="round" stroke-width="1.5"/>')}</span><span class="hd-name"><i>Your domain</i><b>${esc(dom)}</b></span><span class="hd-pill" data-hdpill>Checking…</span><span class="hd-acts"><button type="button" class="sw-btn" data-hdopen>Change</button><button type="button" class="sw-btn ghost" data-hdrm>Remove</button></span></div><div class="hd-recs" data-hdrecs></div>`
              : `<button type="button" class="hd-add" data-hdopen><span>+</span> Use your own domain on ${esc(v.label)}</button>`}
        <div class="hd-box" hidden><p class="hd-lead">Type your domain. We add it to your ${esc(v.label)} ${p === "github" ? "site" : "project"} for you, then show the one or two records to copy where you bought it.</p>
          <div class="hd-f"><input type="text" placeholder="yourbusiness.com" value="${esc(dom || "")}" spellcheck="false" autocomplete="off" aria-label="Your domain on ${esc(v.label)}"><button type="button" class="btn sm grad" data-hdsave>${dom ? "Save" : "Add domain"}</button></div>
          <p class="err" hidden></p></div></div>`;
    };
    const provs = Object.entries(d.providers || {}).sort((a, b) => (b[1].available - a[1].available) || order.indexOf(a[0]) - order.indexOf(b[0]));
    const sn = sn0 || {};
    // Publish drawer (2026-10-26): the hosting they publish to is the main card; everything else folds under "Other ways".
    // Remembered per site in this browser the moment they publish somewhere; until then the latest publish wins, else Bilvo hosting.
    const pubKey = "gsw_pub:" + ((GS.ws && GS.ws.site) || "x");
    let pref = ""; try { pref = localStorage.getItem(pubKey) || ""; } catch (e) {}
    const usable = (p) => p === "grayskills" ? !!sn.name : !!(d.providers[p] && d.providers[p].available && d.providers[p].connected && (d.usage || {}).tier !== "free");
    if (!usable(pref)) {
      const pubd = provs.filter(([p, v]) => usable(p) && v.site && v.site.at).sort((a, b) => (b[1].site.at || 0) - (a[1].site.at || 0));
      const gsAt = sn.live ? (sn.at || 1) : 0;
      pref = pubd.length && (pubd[0][1].site.at || 0) > gsAt ? pubd[0][0] : sn.live ? "grayskills" : pubd.length ? pubd[0][0] : "grayskills";
    }
    const chosen = usable(pref) ? pref : "grayskills";
    // hosting limits (2026-10-24): the plan's space and monthly visitor traffic, and on Free the files stay with us
    const U = d.usage || {}, free = U.tier === "free", PRICING = "https://bilvo.io/pricing";
    const sz = (n) => n >= 1073741824 ? (n / 1073741824).toFixed(n >= 10737418240 ? 0 : 1).replace(/\.0$/, "") + " GB" : Math.max(n ? 1 : 0, Math.round(n / 1048576)) + " MB";
    // usage meters (2026-10-24: "make this bar better designed"): label, the amount, a clear bar that is never
    // invisible when something is used, and the percentage / when it resets
    const nextMonth = (() => { const d = new Date(); return new Date(d.getFullYear(), d.getMonth() + 1, 1).toLocaleDateString(undefined, { month: "short", day: "numeric" }); })();
    const bar = (lab, n, max, note) => {
      const raw = max ? n / max * 100 : 0, pc = Math.min(100, raw), shown = n > 0 ? Math.max(pc, 1.6) : 0;
      const lvl = pc >= 100 ? " full" : pc >= 80 ? " warn" : "";
      return `<div class="hu${lvl}"><div class="hu-t"><span>${lab}</span><b>${sz(n)} <i>of ${sz(max)}</i></b></div>
        <div class="hu-b"><i style="width:${shown.toFixed(1)}%"></i></div>
        <div class="hu-s"><span>${raw < 1 && n > 0 ? "Less than 1%" : Math.round(raw) + "%"} used</span>${note ? `<span>${note}</span>` : ""}</div></div>`;
    };
    const meters = U.tier ? `<div class="hus">${U.storage_max >= 2 ** 40 ? `<p class="hu-note">Storage: ${sz(U.storage || 0)} used · unlimited on your plan</p>` : bar("Storage", U.storage || 0, U.storage_max, "All your websites: pages, photos and files")}${free ? bar("Visitors this month", U.traffic || 0, U.traffic_max, "Resets on " + nextMonth) : `<p class="hu-note">Bandwidth this month: ${sz(U.traffic || 0)} used · unlimited</p>`}
        ${U.paused ? `<p class="hu-note bad">Your site is paused until the 1st: it used this month's visitor traffic. <a href="${PRICING}" target="_blank" rel="noopener">Upgrade</a> to bring it back now.</p>`
          : free ? `<p class="hu-note">Free plan · 1 live site. <a href="${PRICING}" target="_blank" rel="noopener">Upgrade</a> for more sites, space and visitors.</p>`
          // Extra hosting on any paid plan (2026-10-27): $5 a month a unit, bought on Stripe, changed or stopped from Billing
          : `<p class="hu-note">${U.addons ? `Includes ${U.addons} × extra hosting. ` : ""}Bandwidth is unlimited on your plan (fair use: up to 200 GB a month per website).</p>`}</div>` : "";
    // a connected host can be changed or disconnected (2026-11-08: a customer couldn't fix wrong FTP details once saved)
    const hostActs = (p, v) => !v || !v.connected ? "" : `<div class="pv-acts">${p === "ftp" ? `<button type="button" class="pv-act" data-ftpedit>Change details</button>` : ""}<button type="button" class="pv-act" data-disconnect="${esc(p)}">Disconnect</button></div>`;
    const rowOf = ([p, v]) => {
      if (free && v.available) return `<div class="pv"><span class="pv-ic ${esc(p)}">${PICON[p] || ""}</span><div class="pv-t"><b>${esc(v.label)}</b><div class="pv-l"><span class="pv-sub">On paid plans</span></div></div><a class="btn sm pv-btn" href="${PRICING}" target="_blank" rel="noopener">Upgrade</a></div>`;
      const sub = v.site && v.site.domain && v.site.url ? `<a class="pv-url pv-dom" href="https://${esc(v.site.domain)}" target="_blank" rel="noopener"><span>${esc(v.site.domain)}</span>${ext}</a>${v.site.url ? `<span class="pv-also">also ${host(v.site.url)}</span>` : ""}`
        : v.site && v.site.domain ? `<span class="pv-also">${esc(v.site.domain)} goes live after your first publish</span>`
        : v.site && v.site.url ? `<a class="pv-url" href="${href(v.site.url)}" target="_blank" rel="noopener" title="${host(v.site.url)}"><span>${host(v.site.url)}</span>${ext}</a>`
        : !v.available ? `<span class="pv-sub">Coming soon</span>`
        : p === "ftp" && v.connected ? `<span class="pv-sub">${esc(((v.account || {}).protocol || "").toUpperCase())} · ${esc((v.account || {}).name || "")} · ${esc((v.account || {}).folder || "")}${v.site && v.site.at ? "" : " · not published yet"}</span>`
        : v.connected ? `<span class="pv-sub">Connected · not published yet</span>`
        : `<span class="pv-sub">${p === "github" ? "Free · public GitHub project" : p === "ftp" ? "cPanel, Hostinger, GoDaddy, Bluehost and others" : p === "cloudflare" ? "Your own account · free and very fast" : "Your own account · free plan works"}</span>`;
      const btn = !v.available ? "" : !v.connected ? `<button class="btn sm pv-btn" data-connect="${esc(p)}">Connect</button>` : `<button class="btn sm pv-btn ${v.site ? "" : "solid"}" data-pub="${esc(p)}"${v.site && v.site.at ? ` title="Last published ${ago(v.site.at)}"` : ""}>${v.site ? "Update" : "Publish"}</button>`;
      const defRow = part === "hosting" && usable(p) ? (chosen === p ? `<div class="pv-defrow"><span class="pv-def">Default for Publish</span></div>` : `<div class="pv-defrow"><button type="button" class="pv-setdef" data-setdef="${esc(p)}">Make default for Publish</button></div>`) : "";
      return `<div class="pv${v.available ? "" : " off"}"><span class="pv-ic ${esc(p)}">${PICON[p] || ""}</span><div class="pv-t"><b>${esc(v.label)}</b><div class="pv-l">${sub}</div>${defRow}${v.available ? hostActs(p, v) : ""}</div>${btn}</div>${v.site && v.site.domain ? `<button type="button" class="pv-dlink" data-godomain>${BI('<circle cx="12" cy="12" r="10" stroke="currentColor" stroke-width="1.5"/><path d="M8 12C8 18 12 22 12 22C12 22 16 18 16 12C16 6 12 2 12 2C12 2 8 6 8 12Z" stroke="currentColor" stroke-linejoin="round" stroke-width="1.5"/><path d="M21 15H3M21 9H3" stroke="currentColor" stroke-linecap="round" stroke-width="1.5"/>')}<span>${esc(v.site.domain)}</span><i>Manage domain</i></button>` : ""}`;
    };
    const rows = provs.map(rowOf).join("");
    const gs = sn.name ? `<section class="ph">
        <div class="ph-top"><span class="ph-logo">${PICON.grayskills}</span><div class="ph-tt"><b>Bilvo hosting</b><span>Free, fast and secure</span></div>
          ${sn.live ? `<span class="ph-state on"><i></i>Live</span>` : `<span class="ph-state">Not published</span>`}</div>
        ${!sn.live && window.GS && GS.me && GS.me.free_nolive ? `<p class="ph-free">On the Free plan you can build and preview your site. Putting a site live is part of the paid plans. <button type="button" class="lnk" data-freeplans>See plans</button></p>` : ""}
        ${(() => { const dm = sn.live && domainBox.live && domainBox.live.site === pubKeyOf() ? domainBox.live.url : ""; return `<div class="ph-dom"${dm ? "" : " hidden"}><span class="ph-lb">Address</span><a class="gsh-dom" href="${href(dm || "#")}" target="_blank" rel="noopener">${BI('<circle cx="12" cy="12" r="10" stroke="currentColor" stroke-width="1.5"/><path d="M8 12C8 18 12 22 12 22C12 22 16 18 16 12C16 6 12 2 12 2C12 2 8 6 8 12Z" stroke="currentColor" stroke-linejoin="round" stroke-width="1.5"/><path d="M21 15H3M21 9H3" stroke="currentColor" stroke-linecap="round" stroke-width="1.5"/>')}<b>${host(dm)}</b>${ext}</a></div>`; })()}
        <label class="ph-addr"${sn.live && domainBox.live && domainBox.live.site === pubKeyOf() ? " hidden" : ""}><span class="ph-lb">Address</span><span class="gsh-f"><input id="gsName" value="${esc(sn.name)}" spellcheck="false" autocomplete="off" maxlength="40" aria-label="Site name"><span>.${esc(sn.domain)}</span></span></label>
        <p class="gsh-s" id="gsNameS">${sn.live ? (() => { const dm = domainBox.live && domainBox.live.site === ((GS.ws && GS.ws.site) || "") ? domainBox.live.url : "";
          return dm ? domFree(sn.url, sn.at ? ago(sn.at) : "") : `<a href="${href(sn.url)}" target="_blank" rel="noopener">${host(sn.url)} ${ext}</a>${sn.at ? ` <span class="pv-at">· updated ${ago(sn.at)}</span>` : ""}`; })() : `<span class="ok">✓ Available</span>`}</p>
        <button class="btn grad ph-go" id="gsPub">${sn.live ? "Update site" : "Publish"}</button>
        <div id="gsDom"></div></section>` : "";
    // one Domain page (2026-10-24: "move own-domain setup into one Domain page"): the free address, then your own
    // domain — typed once, pointed at the host the site is published on; the records card and Live status follow it
    const own = () => {
      const hostsOn = provs.filter(([pp, v]) => v.available && v.connected && pp !== "ftp");     // FTP hosting: the domain is already theirs
      const withDom = hostsOn.filter(([, v]) => v.site && v.site.domain);
      const ftpV = (provs.find(([pp, v]) => pp === "ftp" && v.available && v.connected) || [])[1];
      const ftpOff = !ftpV && provs.some(([pp, v]) => pp === "ftp" && v.available);     // their own hosting, not connected yet
      // their own web hosting (2026-10-25): the domain already points there, so no records; filled by ftpDom()
      const ftpCard = ftpV ? `<div class="dmn fd" data-ftpdom><div class="fd-h"><span class="pv-ic ftp">${PICON.ftp || ""}</span><span class="fd-t"><b>Your web hosting</b><i>${esc((ftpV.account || {}).name || "")}${(ftpV.account || {}).folder ? " · " + esc(ftpV.account.folder) : ""}</i></span><span class="hd-pill" data-fdpill>Checking…</span></div><div data-fdbody><p class="hd-note">Checking your domain…</p></div></div>` : "";
      const head = `<p class="pv-head">Your own domain <a class="hlp-lnk" href="https://bilvo.io/help/connect-your-domain" target="_blank" rel="noopener">Step-by-step guide</a></p>` + ftpCard;   // help center link (2026-11-07)
      if (withDom.length) return head + withDom.map(([pp, v]) => `<p class="dm-on">Pointed at <b>${esc(v.label)}</b>${v.site && v.site.url ? ` · ${host(v.site.url)}` : ""}</p>` + hostDom(pp, v)).join("");
      if (free) return head + `<div class="dmn"><p class="hd-lead">Use a domain like yourbusiness.com. Your own domain on Vercel, Netlify or GitHub Pages is on paid plans; on Bilvo hosting it's coming soon.</p><a class="sw-btn" href="${PRICING}" target="_blank" rel="noopener">See plans</a></div>`;
      if (!hostsOn.length && ftpV) return head;
      if (!hostsOn.length) return head + `<div class="dmn"><p class="hd-lead">Use a domain like yourbusiness.com. Connect where your site is published first (Vercel, Netlify, GitHub Pages or your own web hosting like Hostinger), then add the domain here. On Bilvo hosting it's coming soon.</p><div class="dm-btns">${ftpOff ? `<button type="button" class="sw-btn" data-connect="ftp">Connect your web hosting</button>` : ""}<button type="button" class="sw-btn ghost" data-gohosting>Go to Hosting</button></div></div>`;
      return head + `<div class="dmn"><p class="hd-lead">Type your domain and choose where your site is published. We add the domain there for you, then show the one or two records to copy where you bought it.</p>
        <div class="dm-hosts" role="radiogroup" aria-label="Where your site is published">${hostsOn.map(([pp, v], i) => `<label class="dm-h"><input type="radio" name="dmHost" value="${esc(pp)}"${i === 0 ? " checked" : ""}><span class="pv-ic ${esc(pp)}">${PICON[pp] || ""}</span><span><b>${esc(v.label)}</b><i>${v.site && v.site.url ? host(v.site.url) : "Not published yet: we add it after your first publish"}</i></span></label>`).join("")}
          ${ftpOff ? `<button type="button" class="dm-h dm-conn" data-connect="ftp" title="Connect your web hosting (FTP / SFTP)"><span class="pv-ic ftp">${PICON.ftp || ""}</span><span><b>Your web hosting</b><i>Connect it first</i></span></button>` : ""}
          <label class="dm-h off" title="Coming soon"><input type="radio" name="dmHost" disabled><span class="pv-ic grayskills">${PICON.grayskills}</span><span><b>Bilvo hosting</b><i>Coming soon</i></span></label></div>
        <div class="hd-f"><input type="text" id="dmIn" placeholder="yourbusiness.com" spellcheck="false" autocomplete="off" aria-label="Your domain"><button type="button" class="btn sm grad" id="dmGo">Add domain</button></div>
        <p class="err" id="dmErr" hidden></p></div>`;
    };
    const html = part === "domain" ? (gs || `<p class="dim small">Your site's address appears here once it's ready.</p>`) + own() + `<p class="err" id="pubErr" hidden></p>` : null;
    // Hosting page (2026-10-24: "I'm hosting on Vercel, then what are these for?"): every place the site can be
    // published, as equals. Bilvo hosting is one of them, and its space / visitor meters sit inside its own card only.
    const gsRow = part === "hosting" && sn.name ? `<div class="pv gs-row"><span class="pv-ic grayskills">${PICON.grayskills}</span><div class="pv-t"><b>Bilvo hosting</b>
        <div class="pv-l">${sn.live ? `<a class="pv-url" href="${href(sn.url)}" target="_blank" rel="noopener"><span>${host(sn.url)}</span>${ext}</a>` : `<span class="pv-sub">Free · ${esc(sn.name)}.${esc(sn.domain)}</span>`}</div>
        ${chosen === "grayskills" ? `<div class="pv-defrow"><span class="pv-def">Default for Publish</span></div>` : `<div class="pv-defrow"><button type="button" class="pv-setdef" data-setdef="grayskills">Make default for Publish</button></div>`}</div>
        <button class="btn sm pv-btn ${sn.live ? "" : "solid"}" data-gspub>${sn.live ? "Update" : "Publish"}</button></div>
        ${meters ? `<div class="gs-use"><p class="gs-use-h">Bilvo hosting usage${U.plan ? ` <span class="hu-plan">${esc(U.plan)} plan</span>` : ""}</p>${meters}</div>` : ""}` : "";
    const mainCard = (() => {
      if (chosen === "grayskills") return gs;
      const v = d.providers[chosen], s = v.site || {}, url = s.domain ? "https://" + s.domain : s.url, live = !!(s.at || s.url);
      return `<section class="ph pv-main"><div class="ph-top"><span class="pv-ic ${esc(chosen)}">${PICON[chosen] || ""}</span><div class="ph-tt"><b>${esc(v.label)}</b><span>${s.at ? `Last published ${ago(s.at)}` : live ? "Published" : "Connected · not published yet"}</span></div>
          ${live ? `<span class="ph-state on"><i></i>Live</span>` : `<span class="ph-state">Not published</span>`}</div>
        ${url ? `<p class="gsh-s"><a href="${href(url)}" target="_blank" rel="noopener">${host(url)} ${ext}</a>${s.domain && s.url ? ` <span class="pv-at">· also ${host(s.url)}</span>` : ""}</p>` : ""}
        ${chosen === "ftp" && v.account ? `<p class="pv-sub ph-acct">${esc((v.account.protocol || "").toUpperCase())} · ${esc(v.account.name || "")}${v.account.port ? " · port " + esc(String(v.account.port)) : ""} · ${esc(v.account.folder || "")}</p>` : ""}
        <button class="btn grad ph-go" data-pub="${esc(chosen)}">${live ? "Update site" : "Publish"}</button>${hostActs(chosen, v)}</section>`;
    })();
    const gsMini = sn.name && chosen !== "grayskills" ? `<div class="pv gs-row"><span class="pv-ic grayskills">${PICON.grayskills}</span><div class="pv-t"><b>Bilvo hosting</b><div class="pv-l">${sn.live ? `<a class="pv-url" href="${href(sn.url)}" target="_blank" rel="noopener"><span>${host(sn.url)}</span>${ext}</a>` : `<span class="pv-sub">Free · ${esc(sn.name)}.${esc(sn.domain)}</span>`}</div></div><button class="btn sm pv-btn ${sn.live ? "" : "solid"}" data-gspub>${sn.live ? "Update" : "Publish"}</button></div>` : "";
    const otherNames = (chosen === "grayskills" ? [] : ["Bilvo hosting"]).concat(provs.filter(([p, v]) => p !== chosen && v.available).map(([, v]) => v.label.replace(/ \(.*\)/, "")));
    const drawerList = `<details class="pv-more"><summary><span>${chosen === "grayskills" ? "Or use your own hosting" : "Other ways to publish"}</span><i>${esc(otherNames.slice(0, 4).join(" · "))}</i></summary>
      <div class="pv-list">${gsMini}${provs.filter(([p]) => p !== chosen).map(rowOf).join("")}</div></details>`;
    const LOCK = BI('<path d="M4.27 16.07C4.5 17.71 5.85 19 7.51 19.08C8.9 19.14 10.32 19.17 11.88 19.17C13.43 19.17 14.85 19.14 16.25 19.08C17.9 19 19.26 17.71 19.48 16.07C19.63 15 19.75 13.9 19.75 12.77C19.75 11.65 19.63 10.54 19.48 9.47C19.26 7.83 17.9 6.54 16.25 6.47C14.85 6.4 13.43 6.37 11.88 6.37C10.32 6.37 8.9 6.4 7.51 6.47C5.85 6.54 4.5 7.83 4.27 9.47C4.13 10.54 4 11.65 4 12.77C4 13.9 4.13 15 4.27 16.07Z" stroke="currentColor" stroke-width="1.5"/><path d="M7.5 6.37V4.83C7.5 2.95 9.46 1.92 11.88 1.92C14.29 1.92 16.25 2.95 16.25 4.83V6.37" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/><path d="M11.87 14.5V11" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/>');
    const hostHtml = part === "hosting" ? `<p class="pv-head">Where your site is published</p><p class="pv-lead">Publish to any of these. You only need one. <a class="hlp-lnk" href="https://bilvo.io/help/publish-your-site" target="_blank" rel="noopener">Which one should I pick?</a></p>
      <div class="pv-list">${gsRow}${rows}</div>
      <p class="pv-safe">${LOCK}<span><b>Your hosting logins are encrypted and secure.</b> Tokens and passwords are locked with AES-256 encryption as soon as you connect, kept only on Bilvo's server, never shown again, never shared with the AI, and used only to publish your site.</span></p>` : drawerList;
    if (into && (!into.isConnected || (part && E.setSec !== part))) return;      // the settings window moved on while loading
    const body = into && part === "domain" ? ((into.innerHTML = html), into) : (into ? (x) => ((into.innerHTML = x), into) : (x) => drawer("Publish", x))(`${part === "hosting" ? "" : mainCard}
      ${hostHtml}
      ${free ? `<a class="pv-dl" href="${PRICING}" target="_blank" rel="noopener" title="Downloading your site's files is on paid plans"><svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><rect x="4" y="11" width="16" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/></svg><span class="pv-dl-t"><b>Download your website</b><i>Every page, photo and file in one .zip · on paid plans</i></span></a>` : `<a class="pv-dl" href="${GS.ws.base}/p/__zip" onclick="if(window.ensureOwner){event.preventDefault();const h=this.href;ensureOwner().then((ok)=>{if(ok)location.href=h;});}"><svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M16.9504 12.1817C17.1981 12.814 16.5076 13.5726 15.1267 15.0899C13.6702 16.6902 12.9201 17.4904 12 17.5C11.0799 17.4904 10.3298 16.6902 8.87331 15.0899C7.49239 13.5726 6.80193 12.814 7.04964 12.1817C7.05868 12.1586 7.06851 12.1359 7.0791 12.1135C7.34928 11.542 8.24477 11.5029 10 11.5002V4.99998C10 4.53501 10 4.30253 10.0511 4.11179C10.1898 3.59414 10.5941 3.1898 11.1118 3.05111C11.3025 3 11.535 3 12 3C12.4649 3 12.6974 3 12.8882 3.05111C13.4058 3.1898 13.8102 3.59414 13.9489 4.11179C14 4.30253 14 4.53501 14 4.99998V11.5002C15.7552 11.5029 16.6507 11.542 16.9209 12.1135C16.9315 12.1359 16.9413 12.1586 16.9504 12.1817Z" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="1.5"/><path d="M5.00006 21H19.0001" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="1.5"/></svg><span class="pv-dl-t"><b>Download your website</b><i>Every page, photo and file in one .zip, ready to host anywhere</i></span></a>`}
      <p class="err" id="pubErr" hidden></p>`);
    const q = (s) => body.querySelector(s);      // never $(): a hidden Publish drawer can hold the same ids
    if (window.FormUI && part !== "domain" && part !== "hosting") FormUI.publishNote(body);   // a form that can't reach the owner yet (forms-ui.js)
    const pj00 = (url, b) => fetch(P + url, { credentials: "same-origin", ...jpost(b), headers: { "X-GSW": "1", "Content-Type": "application/json", ...(window.siteHdr ? siteHdr() : {}) } })
      .then(async (r) => ({ ok: r.ok, x: await r.json().catch(() => ({})) })).catch(() => ({ ok: false, x: { error: NET } }));
    // never a code on screen (2026-11-14: "verify_owner" showed under the address): an imported site asks for the
    // owner's proof right there and tries again; the other codes become plain words
    const PUB_ERR = { site_changed: "Another tab opened a different site. Reload this page to publish this one.", asleep: "Your site is waking up. Try again in a few seconds.",
      no_site: "Open a site first, then publish it.", not_connected: "Connect that hosting first, then publish.", bad_request: "Something went wrong. Try again.",
      ai_busy: "The AI is changing your site. Publish again when it's done.", verify_owner: "Confirm the original website is yours first, then publish." };
    const plain = (res) => { if (!res.ok && res.x && typeof res.x.error === "string" && /^[a-z_]+$/.test(res.x.error) && !/^(publish_running|running)$/.test(res.x.error)) res.x = Object.assign({}, res.x, { code: res.x.error, error: res.x.message || PUB_ERR[res.x.error] || "That didn't work. Try again." }); return pubTooBig(res); };
    const pj0 = async (url, b) => {
      let res = await pj00(url, b);
      if (!res.ok && res.x && res.x.error === "verify_owner" && window.ensureOwner) {
        if (!(await ensureOwner(res.x.domain))) return { ok: false, x: { cancelled: true } };
        res = await pj00(url, b);
      }
      return plain(res);
    };
    // sample content still on the site (2026-10-25): sample reviews must never go live as if real, so Publish asks first
    const pj = async (url, b) => {
      if (url === "/api/publish") {
        const r = await wsApi("samples").catch(() => null); const d = r && r.ok ? await r.json().catch(() => null) : null;
        const n = d ? d.n + (d.cms || []).reduce((a, c) => a + c.n, 0) : 0;
        if (n) {
          const what = [...(d.cms || []).map((c) => `${c.n} in ${c.label}`), ...(d.pages || []).length ? [`on ${d.pages.length} page${d.pages.length === 1 ? "" : "s"}`] : []].join(", ");
          const go = await gsConfirm(`Your site still has sample content the AI made for you (${what}). Visitors would see it as real, and sample reviews on a live site count as fake reviews. Replace it first, or publish anyway.`,
            { title: "Sample content is still on your site", yes: "Publish anyway", no: "Replace it first", danger: true });
          if (!go) { if (d.cms && d.cms.length && window.CMS && CMS.open) { if (!$("drawer").hidden) $("drawerClose").click(); const sw = $("setWin"); if (sw && sw._close) await sw._close(); CMS.open(d.cms[0].collection); } return { ok: false, x: { error: "", cancelled: true } }; }
        }
      }
      if (url !== "/api/publish") return pj0(url, b);
      PUBW.mine++;                         // this tab's own click waits for the end: the panel's resume doesn't say it twice
      const k0 = pubKeyOf();               // the site this click publishes (the tab may show another one when it answers)
      try {
        await E.flush();
        let res = await pj0(url, b);
        // a long upload (own hosting, a big site) answers "running" (or another tab's publish of this site is on its way: the
        // server joins it, never starts a second one): show how far it is and wait for the real result, never a false
        // "Try again" (2026-11-11: an SFTP customer kept getting "Your last publish is still running")
        if (res.x && res.x.error === "publish_running") res = await followPublish(res.x);
        if (res.ok && window.gsReadyTick) try { gsReadyTick("live"); } catch (e) {}          // "Get your site ready": really published (every way of publishing)
        // the answer is here: a watcher the panel started meanwhile (drawn again during the click) stops showing "Publishing…"
        if (res.ok && PUBW.p && PUBW.k === k0) { PUBW.done = PUBW.p; pubReset(); }
        return finishPub(plain(res));
      } finally { PUBW.mine--; PUBW.mineEnd = Date.now(); }
    };
    const followPublish = (st) => { pubBusy(st); return pubWatch(st); };
    // the panel as it is while a publish runs: its publish buttons busy, the progress line under them
    const pubBusy = (st) => {
      if (st) PUBW.st = st;
      const pv = (PUBW.st && PUBW.st.provider) || "grayskills";
      [q("#gsPub"), q("[data-gspub]"), ...body.querySelectorAll("[data-pub], [data-fdpub]")].forEach((b) => {
        if (!b) return;
        if (!b.hasAttribute("data-pubbusy")) b.dataset.pubbusy = b.querySelector(".spin") ? (b.dataset.pub || b.hasAttribute("data-fdpub") ? "Publish" : sn.live ? (b.id === "gsPub" ? "Update site" : "Update") : "Publish") : b.textContent;
        b.disabled = true;
        const main = pv === "grayskills" ? b.id === "gsPub" || b.hasAttribute("data-gspub") : b.dataset.pub === pv || (pv === "ftp" && b.hasAttribute("data-fdpub"));
        if (main) b.innerHTML = `<span class="spin"></span> ${pv === "grayskills" && sn.live ? "Updating…" : "Publishing…"}`;
      });
      let line = body.querySelector(".pub-prog");
      if (!line) { line = document.createElement("p"); line.className = "pub-prog"; body.appendChild(line); }
      line.innerHTML = pubLine(PUBW.st);
    };
    // opened (or drawn again) while this site's publish runs, here or in another tab, or before a reload: carry on showing it
    const pubResume = async () => {
      const live = PUBW.p && PUBW.k === pubKeyOf() && PUBW.done !== PUBW.p;
      let st = live ? PUBW.st : null;
      if (!st && !live) {
        st = await pubStatusOf(window.siteHdr ? siteHdr() : {});
        if (!st || !st.running) return;
      }
      if (!shown() || !body.isConnected) return;
      pubBusy(st); PUBW.again = again;
      const p = pubWatch(st);
      if (PUBW.away === p) return;                     // already followed: its end is said once
      PUBW.away = p;
      const k = pubKeyOf();      // said only while this tab still shows that site (a click here says it itself)
      p.then((res) => { if (res.quiet || pubKeyOf() !== k || PUBW.mine > 0 || Date.now() - PUBW.mineEnd < 8000) return; pubDoneAway(plain(res)); });
    };
    const finishPub = (res) => {
      // own hosting: uploaded but the domain doesn't show it (wrong folder) — say so, never just "published"
      if (res.ok && res.x.site && res.x.site.warn) setTimeout(() => gsAlert(res.x.site.warn, { title: "Uploaded, but not showing yet" }), 300);
      return res;
    };
    const nm = q("#gsName");
    if (nm) {
      const st = q("#gsNameS"), pub = q("#gsPub"); let tm = null, okName = sn.name;
      nm.oninput = () => {
        const v = nm.value.toLowerCase().replace(/[^a-z0-9-]/g, "-").replace(/-{2,}/g, "-"); if (v !== nm.value) nm.value = v;
        okName = null; pub.disabled = true; st.innerHTML = `<span class="dim">Checking…</span>`; clearTimeout(tm);
        tm = setTimeout(async () => {
          const x = await getJ(P + "/api/sitename?name=" + encodeURIComponent(nm.value.replace(/^-|-$/g, "")));
          if (!x) { st.innerHTML = `<span class="bad">${NET}</span>`; return; }
          if (x.name !== nm.value.replace(/^-|-$/g, "")) return;
          if (x.ok) { okName = x.name; pub.disabled = false; st.innerHTML = x.name === sn.name && sn.live ? `<span class="ok">✓ Your current address</span>` : `<span class="ok">✓ Available</span>`; pub.textContent = x.name === sn.name && sn.live ? "Update site" : "Publish"; }
          else st.innerHTML = `<span class="bad">${esc(x.reason || "Not available.")}</span>${x.suggest ? ` Try <button class="lnk" data-sug="${esc(x.suggest)}">${esc(x.suggest)}</button>` : ""}`;
          const sg = st.querySelector("[data-sug]"); if (sg) sg.onclick = () => { nm.value = sg.dataset.sug; nm.oninput(); };
        }, 350);
      };
      nm.onkeydown = (e) => { if (e.key === "Enter" && !pub.disabled) pub.click(); };
      pub.onclick = async () => {
        if (!okName || pub.disabled) return;
        if (sn.live && okName !== sn.name && !(await gsConfirm("The old address will stop working.", { title: `Move your site to ${okName}.${sn.domain}?`, yes: "Move it" }))) return;
        const label = pub.textContent;
        pub.disabled = true; pub.innerHTML = `<span class="spin"></span> ${sn.live ? "Updating…" : "Publishing…"}`;     // at once (2026-10-31: it lagged a few seconds)
        if (window.ensureOwner && !(await ensureOwner())) { pub.disabled = false; pub.textContent = label; return; }   // an imported site: proven theirs first
        const { ok, x } = await pj("/api/publish", { provider: "grayskills", name: okName });
        if (!ok && x.cancelled) { st.innerHTML = ""; pub.disabled = false; pub.textContent = label; return; }
        if (!ok && pubPlan(x)) { st.innerHTML = ""; pub.disabled = false; pub.textContent = label; return; }
        if (!ok && !st.isConnected) return gsAlert(x.error || "Publishing failed. Try again.");     // the panel was drawn again meanwhile
        if (!ok) { st.innerHTML = `<span class="bad">${esc(x.error || "Publishing failed. Try again.")}</span>`; pub.disabled = false; pub.textContent = "Try again"; return; }
        await again(); const s2 = q("#gsNameS"); if (s2) s2.insertAdjacentHTML("afterbegin", `<span class="ok">✓ Published.</span> `);
      };
    }
    if (sn.live && domainBox.live && domainBox.live.site === pubKeyOf()) domSwap(body, domainBox.live.url, sn.url);
    if (q("#gsDom")) domainBox(sn, body, into ? () => again() : () => openPublish(undefined, undefined, true), dm0);
    body.querySelectorAll("[data-freeplans]").forEach((b) => b.onclick = () => window.open(((window.GS && GS.me && GS.me.store) || "https://bilvo.io") + "/pricing", "_blank", "noopener"));
    body.querySelectorAll("[data-ftpedit]").forEach((b) => b.onclick = () => connectFtp(() => again(), ((d.providers.ftp || {}).account) || {}));
    body.querySelectorAll("[data-disconnect]").forEach((b) => b.onclick = async () => {
      const p = b.dataset.disconnect, lb = ((d.providers[p] || {}).label || "this host").replace(/ \(.*\)/, "");
      if (!(await gsConfirm(`Bilvo stops publishing to ${lb} and forgets its login. Your site already there stays online. You can connect again any time.`, { title: `Disconnect ${lb}?`, yes: "Disconnect", danger: true }))) return;
      const r = await fetch(P + "/api/hosting/" + encodeURIComponent(p) + "/disconnect", { method: "POST", credentials: "same-origin", headers: { "X-GSW": "1", ...(window.siteHdr ? siteHdr() : {}) } }).catch(() => null);
      if (!r || !r.ok) return gsAlert(NET);
      toast(lb + " disconnected."); again();
    });
    body.querySelectorAll("[data-connect]").forEach((b) => b.onclick = () => {
      if (b.dataset.connect === "ftp") return connectFtp(() => again());
      if (window.connectHosting) connectHosting(b.dataset.connect, () => again());   // Bilvo's sign-in app, or a token from their account
      else GS.popup = window.open(`${P}/oauth/${b.dataset.connect}/start`, "gsw_oauth", "width=620,height=760");
    });
    const recCard = (x, title) => {
      const rs = (x.records || []).filter((r) => r.type === "A" || r.type === "CNAME" || r.type === "TXT");
      return `<div class="dns"><div class="dns-h"><span class="dns-ic">${BI('<path d="M12 22C17.5228 22 22 17.5228 22 12C22 6.47715 17.5228 2 12 2C6.47715 2 2 6.47715 2 12C2 17.5228 6.47715 22 12 22Z" stroke="currentColor" stroke-width="1.5"/><path d="M12 8V13" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/><path d="M11.992 16H12.001" stroke="currentColor" stroke-width="2" stroke-linecap="round"/>')}</span>
          <div><b>${title || `Add ${rs.length === 1 ? "this record" : "these " + rs.length + " records"} where you bought your domain`}</b><i>In your domain's DNS settings at GoDaddy, Namecheap, Cloudflare or similar. Copy each value exactly.</i></div></div>
        <div class="dns-l">${rs.map((r) => `<div class="dns-r${r.ok ? " ok" : ""}">
            <div class="dns-c"><span>Type</span><span class="dns-line"><b>${esc(r.type)}</b></span></div>
            <div class="dns-c"><span>Name</span><span class="dns-line"><b class="m">${esc(r.name)}</b>${r.name !== "@" ? "" : `<i>bare domain</i>`}</span></div>
            <div class="dns-c dns-v"><span>Value</span><span class="dns-line dns-vv"><b class="m">${esc(r.value)}</b><button type="button" class="dns-copy" data-copy="${esc(r.value)}">${CPY}<em>Copy</em></button></span></div>
            <div class="dns-c dns-st"><span>Status</span><span class="dns-line">${r.ok ? `<span class="ok">✓ Found</span>` : r.ok === false ? `<span class="wait">Waiting</span>` : ""}</span></div></div>`).join("")}</div></div>`;
    };
    const recTable = (x) => `<table class="dom-t"><thead><tr><th>Type</th><th>Name</th><th>Value</th><th></th></tr></thead><tbody>${(x.records || []).map((r) => `<tr><td>${esc(r.type)}</td><td><code>${esc(r.name)}</code></td>
        <td><span class="dom-v"><code>${esc(r.value)}</code><button class="dom-copy" data-copy="${esc(r.value)}" aria-label="Copy" data-tip="Copy">${CPY}</button></span></td>
        <td>${r.ok ? `<span class="ok">✓</span>` : r.ok === false ? `<span class="dim" title="${esc(r.why || "")}">…</span>` : ""}</td></tr>`).join("")}</tbody></table>`;
    const hdStatus = async (box) => {
      const p = box.dataset.hd, pill = box.querySelector("[data-hdpill]"), recs = box.querySelector("[data-hdrecs]"); if (!pill) return;
      const r = await fetch(P + "/api/hosting-domain?provider=" + encodeURIComponent(p), { credentials: "same-origin", headers: { "X-GSW": "1", ...(window.siteHdr ? siteHdr() : {}) } }).catch(() => null); const x = r ? await r.json().catch(() => ({})) : {};
      if (!box.isConnected) return;
      if (!r || !r.ok || !x.domain) { pill.textContent = "Couldn't check"; return; }
      if (x.pending) { pill.className = "hd-pill wait"; pill.textContent = "Publish first"; recs.innerHTML = `<p class="hd-note">Publish to this host once: we add your domain to it right after.</p>` + recCard(x); }
      else if (x.live) { pill.className = "hd-pill on"; pill.textContent = "● Live"; recs.innerHTML = `<p class="hd-note">Your site is live on <a href="https://${esc(x.domain)}" target="_blank" rel="noopener">${esc(x.domain)}</a>. Secure (https) is set up for you.</p>`; }
      else {
        pill.className = "hd-pill wait"; pill.textContent = "Waiting for DNS";
        const why = (x.records || []).filter((r) => r.ok === false && r.why).map((r) => r.why).filter((v, i, a) => a.indexOf(v) === i);
        recs.innerHTML = recCard(x) + `<div class="dns-foot">${why.length ? `<span class="dns-why">${esc(why[0])}</span>` : `<span class="dns-why">We check about every minute. It's usually live within an hour.</span>`}<button type="button" class="sw-btn" data-hdchk>Check now</button></div>`;
        const c = recs.querySelector("[data-hdchk]"); if (c) c.onclick = () => { pill.textContent = "Checking…"; hdStatus(box); };
        clearTimeout(box._t); box._t = setTimeout(() => { if (box.isConnected) hdStatus(box); }, 45000);
      }
      recs.querySelectorAll("[data-copy]").forEach((b) => b.onclick = () => { navigator.clipboard.writeText(b.dataset.copy); const h = b.innerHTML; b.innerHTML = OKI + "<em>Copied</em>"; b.classList.add("done"); setTimeout(() => { b.innerHTML = h; b.classList.remove("done"); }, 1400); });
      if (x.republish) {               // it just went live: publish once more so Google and the sitemap use the domain
        fetch(P + "/api/publish", { credentials: "same-origin", ...jpost({ provider: p }), headers: { "X-GSW": "1", "Content-Type": "application/json", ...(window.siteHdr ? siteHdr() : {}) } })
          .then((r) => { if (r.status === 200) toast("Your domain is live. We published your site there again so Google uses it."); }).catch(() => {});   // 202 = still uploading
      }
    };
    body.querySelectorAll("[data-godomain]").forEach((b) => b.onclick = () => openSettings("domain"));
    const gp = body.querySelector("[data-gspub]");
    if (gp) gp.onclick = async () => {
      if (gp.disabled) return;
      gp.disabled = true; gp.innerHTML = `<span class="spin"></span> Publishing…`;
      if (window.ensureOwner && !(await ensureOwner())) { gp.disabled = false; gp.textContent = sn.live ? "Update" : "Publish"; return; }
      const { ok, x } = await pj("/api/publish", { provider: "grayskills", name: sn.name });
      if (!ok && x.cancelled) { gp.disabled = false; gp.textContent = "Publish"; return; }
      if (!ok && pubPlan(x)) { gp.disabled = false; gp.textContent = "Publish"; return; }
      if (!ok) { gp.disabled = false; gp.textContent = "Try again"; return gsAlert(x.error || "Publishing failed. Try again."); }
      toast("Published on Bilvo hosting."); again();
    };
    body.querySelectorAll("[data-gohosting]").forEach((b) => b.onclick = () => openSettings("hosting"));
    const dmGo = body.querySelector("#dmGo");
    if (dmGo) {
      const dmIn = body.querySelector("#dmIn"), dmErr = body.querySelector("#dmErr");
      dmGo.onclick = async () => {
        const v = dmIn.value.trim(); if (!v) return dmIn.focus();
        const pp = (body.querySelector('input[name="dmHost"]:checked') || {}).value; if (!pp) return;
        dmGo.disabled = true; dmGo.innerHTML = `<span class="spin"></span> Adding…`; dmErr.hidden = true;
        const { ok, x } = await pj("/api/hosting-domain", { provider: pp, domain: v });
        dmGo.disabled = false; dmGo.textContent = "Add domain";
        if (!ok) { dmErr.textContent = x.error || "That didn't work. Try again."; dmErr.hidden = false; return; }
        again();
      };
      dmIn.onkeydown = (e) => { if (e.key === "Enter") dmGo.click(); };
    }
    body.querySelectorAll("[data-hd]").forEach((box) => {
      const p = box.dataset.hd, inner = box.querySelector(".hd-box"), inp = box.querySelector("input"), err = box.querySelector(".err");
      if (box.dataset.dom) hdStatus(box);
      const send = async (domain) => {
        const { ok, x } = await pj("/api/hosting-domain", { provider: p, domain });
        if (!ok) { err.textContent = x.error || "That didn't work. Try again."; err.hidden = false; inner.hidden = false; return false; }
        return true;
      };
      box.querySelectorAll("[data-hdopen]").forEach((b) => b.onclick = () => { inner.hidden = !inner.hidden; if (!inner.hidden) inp.focus(); });
      const sv = box.querySelector("[data-hdsave]");
      sv.onclick = async () => {
        if (!inp.value.trim()) return inp.focus();
        sv.disabled = true; sv.innerHTML = `<span class="spin"></span> Adding…`;
        const t0 = sv.dataset.t || (sv.dataset.t = box.dataset.dom ? "Save" : "Add domain");
        if (await send(inp.value.trim())) { const pb = body.querySelector(`[data-pub="${CSS.escape(p)}"]`); again(); if (pb && pb.textContent.trim() === "Update") toast("Domain added. Now copy the records shown where you bought your domain."); }
        sv.disabled = false; sv.textContent = t0;
      };
      inp.onkeydown = (e) => { if (e.key === "Enter") sv.click(); };
      const rm = box.querySelector("[data-hdrm]"); if (rm) rm.onclick = async () => {
        if (rm.disabled || !(await gsConfirm("Your site stops opening on this domain. Your other address keeps working.", { title: `Remove ${box.dataset.dom}?`, yes: "Remove domain", danger: true }))) return;
        rm.disabled = true; const ok = await send(""); rm.disabled = false; if (ok) again();
      };
    });
    // the FTP domain card: what their domain shows right now, read back from the marker each upload leaves
    const ftpDom = async (box) => {
      const pill = box.querySelector("[data-fdpill]"), bd = box.querySelector("[data-fdbody]");
      const me = (box._n = (box._n || 0) + 1); box._busy = true;        // one check at a time; only the newest answer shows
      const r = await fetch(P + "/api/hosting-domain?provider=ftp", { credentials: "same-origin", headers: { "X-GSW": "1", ...(window.siteHdr ? siteHdr() : {}) } }).catch(() => null);
      const x = r ? await r.json().catch(() => ({})) : {};
      if (me !== box._n) return; box._busy = false;
      if (!box.isConnected) return;
      if (!r || !r.ok) { pill.className = "hd-pill"; pill.textContent = "Couldn't check"; bd.innerHTML = `<p class="hd-note">${esc(x.error || NET)}</p>`; return; }
      const form = (v) => `<div class="hd-f"><input type="text" placeholder="yourbusiness.com" value="${esc(v || "")}" spellcheck="false" autocomplete="off" aria-label="Your domain"><button type="button" class="btn sm grad" data-fdsave>Save</button></div><p class="err" hidden></p>`;
      if (!x.domain) {
        pill.className = "hd-pill"; pill.textContent = "No domain yet";
        bd.innerHTML = `<p class="hd-lead">Your domain already points to your hosting, so there's nothing to set up there. Type it here so Google, your sitemap and shared links use it, and we'll check it shows your latest version.</p>` + form("");
      } else {
        const D = esc(x.domain), F = esc(x.folder || "public_html"), A = `<a href="https://${esc(x.address || x.domain)}" target="_blank" rel="noopener">${D}</a>`;
        const S = {
          publish: ["wait", "Publish first", `Publish to your hosting once, then we check that ${D} shows it.`, "Publish now"],
          live: ["on", "● Live", `${A} shows your latest version.`],
          nohttps: ["wait", "Not secure", `${A} shows your site, but without https (the padlock). Turn on the free SSL certificate in your hosting panel. It's often called SSL or Let's Encrypt.`],
          old: ["wait", "Older version", `${A} shows an earlier upload. Publish again. If it still shows the old one, your domain may use another folder than <b>${F}</b>.`, "Publish again"],
          other: ["wait", "Different site", `${A} opens, but not this site. At your hosting, check that ${D} uses the folder <b>${F}</b>, or change the folder in Hosting.`],
          down: ["wait", "Not reachable", `We can't reach ${D}. At your hosting, check that the domain is added and pointed there. A new domain can take up to an hour.`],
          nocheck: ["", "Can't check", `We can't check addresses with a custom port. Open ${A} to see it.`],
        }[x.state] || ["", "Couldn't check", "Try again in a minute."];
        pill.className = "hd-pill" + (S[0] ? " " + S[0] : ""); pill.textContent = S[1];
        const pubBtn = S[3] || (x.stale ? "Publish again" : "");
        bd.innerHTML = `<div class="hd-on"><span class="hd-globe">${BI('<circle cx="12" cy="12" r="10" stroke="currentColor" stroke-width="1.5"/><path d="M8 12C8 18 12 22 12 22C12 22 16 18 16 12C16 6 12 2 12 2C12 2 8 6 8 12Z" stroke="currentColor" stroke-linejoin="round" stroke-width="1.5"/><path d="M21 15H3M21 9H3" stroke="currentColor" stroke-linecap="round" stroke-width="1.5"/>')}</span><span class="hd-name"><i>Your domain</i><b>${esc(x.address || x.domain)}</b></span><span class="hd-acts"><button type="button" class="sw-btn" data-fdedit>Change</button><button type="button" class="sw-btn ghost" data-fdrm>Remove</button></span></div>
          <div class="hd-box" hidden>${form(x.domain)}</div>
          <p class="hd-note fd-note">${S[2]}${x.stale && x.state !== "publish" ? ` Publish once more so Google and shared links use ${D}.` : ""}</p>
          <div class="dns-foot"><span class="dns-why">${x.state === "live" ? "" : "We check each time you open this page."}</span>${pubBtn ? `<button type="button" class="btn sm grad" data-fdpub>${pubBtn}</button>` : ""}<button type="button" class="sw-btn" data-fdchk>Check now</button></div>`;
      }
      const err = bd.querySelector(".err"), inp = bd.querySelector("input");
      const send = async (domain) => {
        const { ok, x: y } = await pj("/api/hosting-domain", { provider: "ftp", domain });
        if (!ok) { if (err) { err.textContent = y.error || "That didn't work. Try again."; err.hidden = false; const hb = bd.querySelector(".hd-box"); if (hb) hb.hidden = false; } return false; }
        return true;
      };
      const sv = bd.querySelector("[data-fdsave]");
      if (sv) {
        sv.onclick = async () => {
          if (!inp.value.trim()) return inp.focus();
          sv.disabled = true; sv.innerHTML = `<span class="spin"></span> Saving…`;
          if (await send(inp.value.trim())) { toast("Saved. Publish to your hosting so Google and shared links use your domain."); return ftpDom(box); }
          sv.disabled = false; sv.textContent = "Save";
        };
        inp.onkeydown = (e) => { if (e.key === "Enter") sv.click(); };
      }
      const ed = bd.querySelector("[data-fdedit]"); if (ed) ed.onclick = () => { const hb = bd.querySelector(".hd-box"); hb.hidden = !hb.hidden; if (!hb.hidden) hb.querySelector("input").focus(); };
      const rm = bd.querySelector("[data-fdrm]"); if (rm) rm.onclick = async () => {
        if (!(await gsConfirm("Your site keeps opening on it, since the domain points to your hosting. Google and shared links stop using it after your next publish.", { title: `Remove ${x.domain}?`, yes: "Remove", danger: true }))) return;
        if (await send("")) ftpDom(box);
      };
      const ck = bd.querySelector("[data-fdchk]"); if (ck) ck.onclick = () => { if (box._busy) return; pill.className = "hd-pill"; pill.textContent = "Checking…"; ck.disabled = true; ftpDom(box); };
      const pb = bd.querySelector("[data-fdpub]"); if (pb) pb.onclick = async () => {
        if (window.ensureOwner && !(await ensureOwner())) return;
        pb.disabled = true; pb.innerHTML = `<span class="spin"></span> Publishing…`;
        const { ok, x: y } = await pj("/api/publish", { provider: "ftp" });
        if (!ok && y.cancelled) { pb.disabled = false; pb.textContent = "Publish"; return; }
        if (!ok && pubPlan(y)) { pb.disabled = false; pb.textContent = "Publish"; return; }
        if (!ok) { pb.disabled = false; pb.textContent = "Try again"; return gsAlert(y.error || "Publishing failed. Try again."); }
        toast("Published to your hosting."); ftpDom(box);
      };
    };
    body.querySelectorAll("[data-ftpdom]").forEach((b) => ftpDom(b));
    body.querySelectorAll("[data-pub]").forEach((b) => b.addEventListener("click", () => { try { localStorage.setItem(pubKey, b.dataset.pub); } catch (e) {} }));
    body.querySelectorAll("[data-setdef]").forEach((b) => b.onclick = () => { try { localStorage.setItem(pubKey, b.dataset.setdef); } catch (e) {} toast("Publish now goes to " + (b.dataset.setdef === "grayskills" ? "Bilvo hosting" : (d.providers[b.dataset.setdef] || {}).label || b.dataset.setdef) + "."); again(); });
    [q("#gsPub"), body.querySelector("[data-gspub]")].forEach((b) => b && b.addEventListener("click", () => { try { localStorage.setItem(pubKey, "grayskills"); } catch (e) {} }));
    body.querySelectorAll("[data-pub]").forEach((b) => b.onclick = async () => {
      if (b.disabled) return;
      const label = b.textContent;
      b.disabled = true; b.innerHTML = `<span class="spin"></span> Publishing…`;
      if (window.ensureOwner && !(await ensureOwner())) { b.disabled = false; b.textContent = label; return; }   // an imported site: proven theirs first
      const { ok, x } = await pj("/api/publish", { provider: b.dataset.pub });
      if (!ok && x.cancelled) { b.disabled = false; b.textContent = label; return; }
      if (!ok && pubPlan(x)) { b.disabled = false; b.textContent = label; return; }
      if (!ok) { const e = q("#pubErr"); if (e) { e.textContent = x.error || "Publishing failed."; e.hidden = false; } b.disabled = false; b.textContent = "Try again"; return; }
      again();
    });
    pubResume();                                 // a publish of this site already on its way: shown as such, never offered again
  }
  // ---------- Site settings (2026-10-24): General, Redirects, Domain, Hosting, Custom code — one window ----------
  // General and the pages' titles / descriptions / share images / search choices are written into the pages at once
  // (gssettings.py); redirects and custom code go into the published copy.
  const SET_IC = {
    general: '<path d="M15.5 12C15.5 13.933 13.933 15.5 12 15.5C10.067 15.5 8.5 13.933 8.5 12C8.5 10.067 10.067 8.5 12 8.5C13.933 8.5 15.5 10.067 15.5 12Z" stroke="currentColor" stroke-width="1.5"/><path d="M21.011 14.0965C21.5329 13.9558 21.7939 13.8854 21.8969 13.7508C22 13.6163 22 13.3998 22 12.9669V11.0332C22 10.6003 22 10.3838 21.8969 10.2493C21.7938 10.1147 21.5329 10.0443 21.011 9.90358C19.0606 9.37759 17.8399 7.33851 18.3433 5.40087C18.4817 4.86799 18.5509 4.60156 18.4848 4.44529C18.4187 4.28902 18.2291 4.18134 17.8497 3.96596L16.125 2.98673C15.7528 2.77539 15.5667 2.66972 15.3997 2.69222C15.2326 2.71472 15.0442 2.90273 14.6672 3.27873C13.208 4.73448 10.7936 4.73442 9.33434 3.27864C8.95743 2.90263 8.76898 2.71463 8.60193 2.69212C8.43489 2.66962 8.24877 2.77529 7.87653 2.98663L6.15184 3.96587C5.77253 4.18123 5.58287 4.28891 5.51678 4.44515C5.45068 4.6014 5.51987 4.86787 5.65825 5.40081C6.16137 7.3385 4.93972 9.37763 2.98902 9.9036C2.46712 10.0443 2.20617 10.1147 2.10308 10.2492C2 10.3838 2 10.6003 2 11.0332V12.9669C2 13.3998 2 13.6163 2.10308 13.7508C2.20615 13.8854 2.46711 13.9558 2.98902 14.0965C4.9394 14.6225 6.16008 16.6616 5.65672 18.5992C5.51829 19.1321 5.44907 19.3985 5.51516 19.5548C5.58126 19.7111 5.77092 19.8188 6.15025 20.0341L7.87495 21.0134C8.24721 21.2247 8.43334 21.3304 8.6004 21.3079C8.76746 21.2854 8.95588 21.0973 9.33271 20.7213C10.7927 19.2644 13.2088 19.2643 14.6689 20.7212C15.0457 21.0973 15.2341 21.2853 15.4012 21.3078C15.5682 21.3303 15.7544 21.2246 16.1266 21.0133L17.8513 20.034C18.2307 19.8187 18.4204 19.711 18.4864 19.5547C18.5525 19.3984 18.4833 19.132 18.3448 18.5991C17.8412 16.6616 19.0609 14.6226 21.011 14.0965Z" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/>',
    redirects: '<path d="M16.5 3.5L20.5 7.5L16.5 11.5" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/><path d="M20.5 7.5H10C6.96243 7.5 4.5 9.96243 4.5 13V13C4.5 16.0376 6.96243 18.5 10 18.5H14" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/>',
    domain: '<circle cx="12" cy="12" r="10" stroke="currentColor" stroke-width="1.5"/><path d="M8 12C8 18 12 22 12 22C12 22 16 18 16 12C16 6 12 2 12 2C12 2 8 6 8 12Z" stroke="currentColor" stroke-linejoin="round" stroke-width="1.5"/><path d="M21 15H3M21 9H3" stroke="currentColor" stroke-linecap="round" stroke-width="1.5"/>',
    hosting: '<path d="M2 7C2 5.11438 2 4.17157 2.58579 3.58579C3.17157 3 4.11438 3 6 3H18C19.8856 3 20.8284 3 21.4142 3.58579C22 4.17157 22 5.11438 22 7C22 8.88562 22 9.82843 21.4142 10.4142C20.8284 11 19.8856 11 18 11H6C4.11438 11 3.17157 11 2.58579 10.4142C2 9.82843 2 8.88562 2 7Z" stroke="currentColor" stroke-width="1.5"/><path d="M2 17C2 15.1144 2 14.1716 2.58579 13.5858C3.17157 13 4.11438 13 6 13H18C19.8856 13 20.8284 13 21.4142 13.5858C22 14.1716 22 15.1144 22 17C22 18.8856 22 19.8284 21.4142 20.4142C20.8284 21 19.8856 21 18 21H6C4.11438 21 3.17157 21 2.58579 20.4142C2 19.8284 2 18.8856 2 17Z" stroke="currentColor" stroke-width="1.5"/><path d="M6 7H6.01M6 17H6.01" stroke="currentColor" stroke-width="2" stroke-linecap="round"/>',
    code: '<path d="M17 8L18.8398 9.85008C19.6133 10.6279 20 11.0168 20 11.5C20 11.9832 19.6133 12.3721 18.8398 13.1499L17 15" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/><path d="M7 8L5.16019 9.85008C4.38673 10.6279 4 11.0168 4 11.5C4 11.9832 4.38673 12.3721 5.16019 13.1499L7 15" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/><path d="M14.5 4L9.5 20" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/>',
  };
  const SET_SECS = [["general", "General"], ["look", "Appearance"], ["redirects", "Redirects"], ["cookies", "Cookie banner"], ["domain", "Domain"], ["hosting", "Hosting"], ["github", "Backup"], ["code", "Custom code"], ["mcp", "AI apps (MCP)"]];
  SET_IC.cookies = '<path d="M21 12a9 9 0 1 1-9-9 3 3 0 0 0 3 3 3 3 0 0 0 3 3 3 3 0 0 0 3 3z" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round"/><circle cx="9" cy="10" r="1" fill="currentColor"/><circle cx="14.5" cy="15" r="1" fill="currentColor"/><circle cx="8.5" cy="15.5" r=".7" fill="currentColor"/>';
  SET_IC.look = '<circle cx="12" cy="12" r="4.2" stroke="currentColor" stroke-width="1.5"/><path d="M12 2.5v2.2M12 19.3v2.2M21.5 12h-2.2M4.7 12H2.5M18.7 5.3l-1.6 1.6M6.9 17.1l-1.6 1.6M18.7 18.7l-1.6-1.6M6.9 6.9L5.3 5.3" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/>';
  SET_IC.mcp = '<path d="M9 7H7a5 5 0 0 0 0 10h2M15 7h2a5 5 0 0 1 0 10h-2M8 12h8" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/>';
  SET_IC.github = '<path d="M12 2.5a9.5 9.5 0 0 0-3 18.5c.48.09.65-.2.65-.46v-1.6c-2.66.58-3.22-1.28-3.22-1.28-.43-1.1-1.06-1.4-1.06-1.4-.87-.6.07-.58.07-.58.96.07 1.46.98 1.46.98.85 1.47 2.24 1.04 2.79.8.09-.62.33-1.04.6-1.28-2.12-.24-4.35-1.06-4.35-4.72 0-1.04.37-1.9.98-2.56-.1-.24-.43-1.21.09-2.53 0 0 .8-.26 2.62.98a9 9 0 0 1 4.77 0c1.82-1.24 2.62-.98 2.62-.98.52 1.32.19 2.29.1 2.53.6.67.97 1.52.97 2.56 0 3.67-2.23 4.48-4.36 4.71.34.3.65.88.65 1.78v2.64c0 .26.17.56.66.46A9.5 9.5 0 0 0 12 2.5z" stroke="currentColor" stroke-width="1.4" stroke-linejoin="round"/>';
  // (Forms moved to the form's own panel in the visual builder, 2026-11-07: forms-ui.js)
  SET_IC.forms = '<path d="M3 7.5C3 6.1 4.1 5 5.5 5h13C19.9 5 21 6.1 21 7.5v9c0 1.4-1.1 2.5-2.5 2.5h-13A2.5 2.5 0 0 1 3 16.5v-9Z" stroke="currentColor" stroke-width="1.5"/><path d="M3.5 6.5 12 13l8.5-6.5" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round"/>';
  async function openSettings(sec) {
    await E.flush();
    const old = $("setWin"); if (old && old._go) return old._go(sec || E.setSec || "general");   // already open: switch section (keeps its guard and listener)
    if (old) old.remove();
    const w = document.createElement("div"); w.id = "setWin"; w.className = "setwin"; w.setAttribute("role", "dialog"); w.setAttribute("aria-label", "Site settings");
    w.innerHTML = `<div class="sw-box"><aside class="sw-nav"><p class="sw-h">Site settings</p>
        ${SET_SECS.filter(([k]) => k !== "mcp" || (window.McpUI && GS.me && GS.me.mcp)).map(([k, l]) => `<button type="button" data-sec="${k}">${BI(SET_IC[k])}<span>${l}</span></button>`).join("")}</aside>
      <section class="sw-main"><header class="sw-top"><h2 id="swTitle"></h2><button type="button" class="sw-x" aria-label="Close" title="Close (Esc)">${BI('<path d="M18 6L6 18M6 6L18 18" stroke="currentColor" stroke-width="1.5"/>')}</button></header>
        <div class="sw-body" id="swBody"></div></section></div>`;
    document.body.appendChild(w);
    const dirty = () => { const b = $("swBody"); return !!b && ([...b.querySelectorAll(".sw-state")].some((x) => /unsaved/i.test(x.textContent))); };
    const leave = async () => !dirty() || await gsConfirm("Your changes on this page aren't saved yet.", { title: "Leave without saving?", yes: "Leave without saving", danger: true });
    const close = async () => { if (!(await leave())) return; w.remove(); removeEventListener("keydown", key, true); };
    w._close = close;                                // "Open chat" from the AI's notice closes Settings the same way (unsaved check first)
    w._kill = () => { w.remove(); removeEventListener("keydown", key, true); };   // another site opened: this one's settings simply go
    const key = (e) => {
      if (e.key !== "Escape" || document.querySelector(".dlg-wrap, #ftpWin, #pgSetWin, #askPop")) return;   // a window on top closes first
      e.preventDefault(); close();
    };
    addEventListener("keydown", key, true);
    w.querySelector(".sw-x").onclick = close;
    w.onclick = (e) => { if (e.target === w) close(); };
    let D = null;
    const load = async () => { const r = await wsApi("settings").catch(() => null); D = r ? await r.json().catch(() => null) : null; if (!r || !r.ok || !D || D.error) D = null; };
    const bodyEl = () => $("swBody");
    const nice = (p) => p === "index.html" ? "Home" : p.replace(/\.html$/, "").split("/").map((x) => x.replace(/[-_]+/g, " ").replace(/^./, (c) => c.toUpperCase())).join(" / ");
    const imgSrc = (v) => !v ? "" : /^https?:/.test(v) ? v : GS.ws.base + "/p/site/" + v.replace(/^\/+/, "");
    const upload = (prefix) => new Promise((res) => {
      const pick = $("imgPick");
      pick.onchange = async () => {
        const f = pick.files[0]; pick.value = ""; if (!f) return res(null);
        const r = await wsApi("asset?name=" + encodeURIComponent(prefix + "-" + f.name.toLowerCase().replace(/[^a-z0-9.]+/g, "-")), { method: "POST", body: f });
        const x = await r.json().catch(() => ({})); if (!r.ok || !x.path) { gsAlert(x.error === "ai_busy" ? "The AI is working on your site. Try again when it's done." : (x.message || "Couldn't upload that image.")); return res(null); }
        res(x.path);
      };
      pick.click();
    });
    const save = async (payload, btn, ok) => {
      await E.flush();
      if (btn) { btn.disabled = true; btn.dataset.t = btn.textContent; btn.innerHTML = `<span class="spin"></span> Saving…`; }
      const r = await wsApi("settings", jpost(payload)).catch(() => null); const x = r ? await r.json().catch(() => ({})) : {};
      if (btn) { btn.disabled = false; btn.textContent = btn.dataset.t; }
      if (!r || !r.ok) { gsAlert(x.error === "ai_busy" ? "The AI is working on your site. Try again when it's done." : x.error || "Couldn't save. Try again."); return false; }
      if (ok) ok();
      if ((x.pages || []).length) { await loadFiles(); E.load(); }
      await load(); return true;
    };
    const toggle = (id, on, title, sub) => `<label class="sw-tg"><span class="sw-tg-t"><b>${title}</b><i>${sub}</i></span><input type="checkbox" id="${id}"${on ? " checked" : ""}><span class="sw-sw" aria-hidden="true"></span></label>`;
    const imgField = (id, v, label, hint, square) => `<div class="sw-img${square ? " sq" : ""}"><div class="sw-img-p" id="${id}P">${v ? `<img src="${esc(imgSrc(v))}" alt="">` : `<span>None</span>`}</div>
        <div class="sw-img-t">${label ? `<b>${label}</b>` : ""}${hint ? `<i>${hint}</i>` : ""}<span class="sw-img-a"><button type="button" class="sw-btn" id="${id}Up">${v ? "Replace" : "Upload"}</button>${v ? `<button type="button" class="sw-btn ghost" id="${id}Rm">Remove</button>` : ""}</span></div></div>`;
    const R = {
      async mcp() { bodyEl().innerHTML = window.McpUI && McpUI.siteBody ? McpUI.siteBody(GS.site) : `<p class="dim small">Open Settings → AI apps.</p>`; },
      async general() {
        const S = D.site, b = bodyEl();
        const LANGS = [["en", "English"], ["es", "Spanish"], ["fr", "French"], ["de", "German"], ["it", "Italian"], ["pt", "Portuguese"], ["nl", "Dutch"], ["sv", "Swedish"], ["da", "Danish"], ["no", "Norwegian"], ["fi", "Finnish"], ["pl", "Polish"], ["tr", "Turkish"], ["ar", "Arabic"], ["he", "Hebrew"], ["hi", "Hindi"], ["bn", "Bengali"], ["ur", "Urdu"], ["id", "Indonesian"], ["ms", "Malay"], ["th", "Thai"], ["vi", "Vietnamese"], ["zh", "Chinese"], ["ja", "Japanese"], ["ko", "Korean"], ["ru", "Russian"], ["uk", "Ukrainian"], ["el", "Greek"], ["cs", "Czech"], ["ro", "Romanian"], ["hu", "Hungarian"]];
        const curLang = (S.language || "en").split("-")[0];
        const badgeFree = !!(window.GS && GS.me && GS.me.plan === "Free");      // Free plans: the badge always shows (locked on)
        b.innerHTML = `<p class="sw-sec">Site</p><div class="sw-card">
            <div class="sw-r"><div class="sw-r-t"><b>Site name</b><i>Shown in Google and when your site is shared.</i></div><input type="text" id="sgName" class="sw-in" value="${esc(S.site_name || "")}" maxlength="80" placeholder="Your business name"></div>
            <div class="sw-r"><div class="sw-r-t"><b>Favicon</b><i>The small icon in the browser tab. A square PNG or SVG, 512×512.</i></div>${imgField("sgFav", S.favicon, "", "", true)}</div>
            <div class="sw-r"><div class="sw-r-t"><b>Share image</b><i>Shown when a link to your site is posted on Facebook, WhatsApp or X. 1200×630.</i></div>${imgField("sgOg", S.og_image, "", "", false)}</div>
            <div class="sw-r"><div class="sw-r-t"><b>Language</b><i>The language your pages are written in.</i></div><select id="sgLang" class="sw-in sw-sel">${LANGS.map(([k, l]) => `<option value="${k}"${k === curLang ? " selected" : ""}>${l}</option>`).join("")}${LANGS.some(([k]) => k === curLang) ? "" : `<option value="${esc(S.language)}" selected>${esc(S.language)}</option>`}</select></div>
            ${badgeFree ? `<label class="sw-tg sw-tg-lock"><span class="sw-tg-t"><b>Show "Built with Bilvo" badge</b><i>A small badge in the corner of every page. Always on with the Free plan. <a href="https://bilvo.io/pricing" target="_blank" rel="noopener">Upgrade</a> to hide it.</i></span><input type="checkbox" id="sgBadge" checked disabled><span class="sw-sw" aria-hidden="true"></span></label>` : toggle("sgBadge", S.badge === true, 'Show "Built with Bilvo" badge', "A small badge in the corner of every page, on your own domain and other hosting. Publish to apply it. Free bilvo.live addresses always show it.")}</div>
          ${S.motion ? `<p class="sw-sec">Motion</p><div class="sw-card">${toggle("sgMotion", S.motion.on, "Motion+ effects", "The scroll and hover movement the AI added to your site. You see it in Preview and on your live site, never while editing. Publish to apply it live.")}</div>` : ""}
          <p class="sw-sec">Search</p><div class="sw-card">
            ${toggle("sgSearch", S.search, "Show in Google search", "Google and other search engines may list your site. Turn off to keep the whole site out of search.")}
            ${toggle("sgAi", S.ai_search, "Show in AI search", "ChatGPT, Claude, Perplexity and Google's AI may read your site and mention it in answers.")}</div>
          <p class="sw-sec">Pages <span>How each page looks in Google and when it's shared</span></p><div class="sw-card sw-card-pages">
            <div class="sw-pages">${D.pages.map((pg, i) => `<details class="sw-pg" data-i="${i}"><summary><span class="sw-pg-n">${esc(nice(pg.path))}</span><span class="sw-pg-t">${esc(pg.title || "No title")}</span>${pg.search ? "" : `<span class="sw-pill">Hidden from search</span>`}</summary>
                <div class="sw-pg-b"><div class="serp"><span class="u">${esc(((S.site_name || "yoursite").toLowerCase().replace(/[^a-z0-9]+/g, "") || "yoursite") + ".com")} › ${esc(pg.path.replace(/(^|\/)index\.html$/, "").replace(/\.html$/, ""))}</span><span class="t">${esc(pg.title)}</span><span class="d">${esc(pg.description)}</span></div>
                <label class="fld"><span>Page title <i class="dim" data-len="t"></i></span><input type="text" data-k="title" value="${esc(pg.title)}" maxlength="90"></label>
                <label class="fld"><span>Description <i class="dim" data-len="d"></i></span><textarea data-k="description" rows="3" maxlength="220">${esc(pg.description)}</textarea></label>
                ${imgField("spImg" + i, pg.og_image, "Share image for this page", "Leave empty to use the site's share image.", false)}
                ${toggle("spS" + i, pg.search, "Show this page in search", "Turn off for pages like a thank-you page.")}</div></details>`).join("")}</div></div>
          <div class="sw-foot"><span class="sw-state" id="sgState"></span><button class="sw-save" id="sgSave">Save changes</button></div>`;
        const st = { site: { ...S }, pages: {} }; delete st.site.motion;   // Motion+ is sent only when its switch is changed (never a stale value back over the AI's)
        const mark = () => { $("sgState").textContent = "Unsaved changes"; $("sgState").classList.add("dirty"); };
        $("sgName").oninput = () => { st.site.site_name = $("sgName").value; mark(); };
        $("sgLang").onchange = () => { st.site.language = $("sgLang").value; mark(); };
        $("sgSearch").onchange = () => { st.site.search = $("sgSearch").checked; mark(); };
        $("sgAi").onchange = () => { st.site.ai_search = $("sgAi").checked; mark(); };
        if (!badgeFree) $("sgBadge").onchange = () => { st.site.badge = $("sgBadge").checked; mark(); };
        if ($("sgMotion")) $("sgMotion").onchange = () => { st.site.motion = { on: $("sgMotion").checked }; mark(); };   // Motion+ on/off
        const wireImg = (id, get, set, prefix) => {
          const up = $(id + "Up"), rm = $(id + "Rm");
          if (up) up.onclick = async () => { const v = await upload(prefix); if (!v) return; set(v); $(id + "P").innerHTML = `<img src="${esc(imgSrc(v))}" alt="">`; up.textContent = "Replace"; mark(); };
          if (rm) rm.onclick = () => { set(""); $(id + "P").innerHTML = "<span>None</span>"; rm.remove(); if (up) up.textContent = "Upload"; mark(); };
        };
        wireImg("sgFav", () => st.site.favicon, (v) => st.site.favicon = v, "favicon");
        wireImg("sgOg", () => st.site.og_image, (v) => st.site.og_image = v, "share");
        b.querySelectorAll(".sw-pg").forEach((el) => {
          const i = +el.dataset.i, pg = D.pages[i], e = () => (st.pages[pg.path] = st.pages[pg.path] || { path: pg.path });
          const t = el.querySelector('[data-k="title"]'), d = el.querySelector('[data-k="description"]');
          const lens = () => {
            const tl = el.querySelector('[data-len="t"]'), dl = el.querySelector('[data-len="d"]');
            tl.textContent = `${t.value.trim().length}/60`; tl.style.color = t.value.trim().length < 20 || t.value.trim().length > 65 ? "var(--wait)" : "";
            dl.textContent = `${d.value.trim().length}/160`; dl.style.color = d.value.trim().length < 70 || d.value.trim().length > 165 ? "var(--wait)" : "";
            el.querySelector(".serp .t").textContent = t.value; el.querySelector(".serp .d").textContent = d.value; el.querySelector(".sw-pg-t").textContent = t.value || "No title";
          };
          t.oninput = () => { e().title = t.value; lens(); mark(); }; d.oninput = () => { e().description = d.value; lens(); mark(); }; lens();
          const sw = $("spS" + i); sw.onchange = () => { e().search = sw.checked; mark(); };
          wireImg("spImg" + i, () => pg.og_image, (v) => e().og_image = v, "share-" + pg.path.replace(/\.html$/, "").replace(/[^a-z0-9]+/gi, "-"));
        });
        $("sgSave").onclick = () => save({ site: st.site, pages: Object.values(st.pages) }, $("sgSave"), () => { $("sgState").textContent = "Saved"; $("sgState").classList.remove("dirty"); }).then((ok) => ok && R.general());
      },
      async look() {
        // Appearance (2026-10-26): Light / Dark / System for the builder itself. Saved in this browser (localStorage), applied at once by window.gsTheme.
        const b = bodyEl(), cur = (window.gsTheme && gsTheme.pref()) || "dark";
        const card = (v, label, sub) => `<label class="look-opt${cur === v ? " on" : ""}"><input type="radio" name="gsLook" value="${v}"${cur === v ? " checked" : ""}>
            <span class="look-pv ${v}" aria-hidden="true"><i class="lp-bar"></i><i class="lp-side"></i><i class="lp-main"><u></u><u></u></i>${v === "system" ? '<i class="lp-half"><i class="lp-bar"></i><i class="lp-side"></i><i class="lp-main"><u></u><u></u></i></i>' : ""}</span>
            <b>${label}</b><i>${sub}</i></label>`;
        b.innerHTML = `<p class="sw-sec">Builder theme <span>Only how the builder looks for you, on this device. Your website isn't changed.</span></p>
          <div class="sw-card sw-look"><div class="look-opts">
            ${card("light", "Light", "Bright panels, dark text.")}
            ${card("dark", "Dark", "The classic Bilvo look.")}
            ${card("system", "System", "Follows your device's light or dark setting.")}
          </div></div>`;
        b.querySelectorAll('input[name="gsLook"]').forEach((r) => r.onchange = () => {
          if (window.gsTheme) gsTheme.set(r.value);
          b.querySelectorAll(".look-opt").forEach((o) => o.classList.toggle("on", o.querySelector("input").value === r.value));
          toast(r.value === "system" ? "Following your device's setting." : r.value === "light" ? "Light mode on." : "Dark mode on.");
        });
      },
      // Cookie banner (2026-11-08): a built-in GDPR banner on every published page (ws/gscookies.py). Tracking code in
      // Custom code can wait for the visitor's OK.
      async cookies() {
        const b = bodyEl(), C = { ...(D.cookies || {}) }, pagesAll = (D.pages || []).map((x) => x.path);
        let snips = JSON.parse(JSON.stringify(D.snippets || []));
        const TRACK = /googletagmanager|google-analytics|gtag\(|fbq\(|connect\.facebook\.net|static\.hotjar|clarity\.ms|analytics\.tiktok|ttq\.|snap\.licdn|_linkedin_partner|pintrk|s\.pinimg\.com\/ct|plausible\.io|cdn\.segment|mixpanel|js\.hs-scripts|js\.hs-analytics|sc-static\.net|bat\.bing/i;
        const ADS = /fbq\(|connect\.facebook\.net|analytics\.tiktok|ttq\.|snap\.licdn|_linkedin_partner|pintrk|s\.pinimg\.com\/ct|googleads|doubleclick|AW-\d|sc-static\.net|bat\.bing/i;
        const loose = () => snips.filter((x) => x.on && !x.consent && TRACK.test(x.code || ""));
        const polPage = pagesAll.find((x) => /privacy|cookie|gdpr|datenschutz|privacidad|confidential/i.test(x));
        if (!C.policy && polPage && !C.on) C.policy = polPage;
        const pills = (k, opts) => `<div class="cdx-pills ck-pills">${opts.map(([v, l]) => `<button type="button" data-ck="${k}" data-v="${v}" class="${C[k] === v ? "on" : ""}">${l}</button>`).join("")}</div>`;
        const nm = (x) => x === "index.html" ? "Home" : x.replace(/\.html$/, "").split("/").map((y) => y.replace(/[-_]+/g, " ").replace(/^./, (c) => c.toUpperCase())).join(" / ");
        const isPage = (v) => !v || pagesAll.includes(v);
        const draw = () => {
          const lo = loose();
          b.innerHTML = `<div class="sw-card">${toggle("ckOn", C.on, "Show a cookie banner", "Asks visitors before any tracking cookies are used, as the GDPR and UK law require. Shown on every page of your live site.")}</div>
            <div class="ck-wrap${C.on ? "" : " ck-off"}">
            <div class="ck-pv ck-s-${C.style} ck-t-${C.theme}" aria-hidden="true"><div class="ck-pv-page"><i></i><i></i><i></i><i></i></div>
              <div class="ck-pv-b" style="--ckb:${esc(C.color)}"><div class="ck-pv-t"><b>${esc(C.title)}</b><span>${esc(C.text)}${C.policy ? ` <u>${esc(C.policy_label)}</u>` : ""}</span></div>
                <div class="ck-pv-btns"><em>${esc(C.reject)}</em><em>${esc(C.accept)}</em><em class="o">${esc(C.choose)}</em></div></div></div>
            <p class="sw-sec">Look</p><div class="sw-card">
              <div class="sw-r"><div class="sw-r-t"><b>Shape</b><i>A bar along the bottom, or a box in the corner.</i></div>${pills("style", [["bar", "Bar"], ["box", "Box"]])}</div>
              <div class="sw-r"><div class="sw-r-t"><b>Colours</b><i>A light or dark banner.</i></div>${pills("theme", [["light", "Light"], ["dark", "Dark"]])}</div>
              <div class="sw-r"><div class="sw-r-t"><b>Button colour</b><i>Use your brand colour. Accept and Reject look the same, so saying no is as easy as yes.</i></div>
                <span class="ck-col"><input type="color" id="ckColP" value="${esc(C.color)}" aria-label="Button colour"><input type="text" id="ckCol" class="sw-in" value="${esc(C.color)}" maxlength="7" spellcheck="false"></span></div></div>
            <p class="sw-sec">Words <span>Change them if your site is in another language</span></p><div class="sw-card">
              <div class="sw-r"><div class="sw-r-t"><b>Title</b></div><input type="text" class="sw-in" data-ckt="title" value="${esc(C.title)}" maxlength="80"></div>
              <div class="sw-r ck-msg"><div class="sw-r-t"><b>Message</b></div><textarea class="sw-in" data-ckt="text" rows="3" maxlength="400">${esc(C.text)}</textarea></div>
              <div class="sw-r"><div class="sw-r-t"><b>Buttons</b></div><span class="ck-btns">
                <input type="text" class="sw-in" data-ckt="accept" value="${esc(C.accept)}" maxlength="30" aria-label="Accept button" title="Accept button">
                <input type="text" class="sw-in" data-ckt="reject" value="${esc(C.reject)}" maxlength="30" aria-label="Reject button" title="Reject button">
                <input type="text" class="sw-in" data-ckt="choose" value="${esc(C.choose)}" maxlength="30" aria-label="Choose button" title="Choose button">
                <input type="text" class="sw-in" data-ckt="save" value="${esc(C.save)}" maxlength="30" aria-label="Save choices button" title="Save choices button"></span></div></div>
            <p class="sw-sec">Policy page</p><div class="sw-card">
              <div class="sw-r"><div class="sw-r-t"><b>Link to your policy</b><i>The page that explains what you collect and why.</i></div>
                <select id="ckPol" class="sw-in sw-sel"><option value="">No link</option>${pagesAll.map((q) => `<option value="${esc(q)}"${C.policy === q ? " selected" : ""}>${esc(nm(q))}</option>`).join("")}<option value="__url"${isPage(C.policy) ? "" : " selected"}>Another address…</option></select></div>
              ${isPage(C.policy) ? "" : `<div class="sw-r"><div class="sw-r-t"><b>Address</b></div><input type="text" class="sw-in" id="ckPolUrl" value="${esc(C.policy)}" placeholder="https://…" spellcheck="false"></div>`}
              <div class="sw-r"><div class="sw-r-t"><b>Link words</b></div><input type="text" class="sw-in" data-ckt="policy_label" value="${esc(C.policy_label)}" maxlength="40"></div>
              ${polPage ? "" : `<div class="sw-r ck-ai"><div class="sw-r-t"><b>No privacy page yet?</b><i>The AI can write a privacy and cookie policy page for your business and link it in the footer.</i></div><button type="button" class="sw-btn" id="ckAi">Ask the AI to write it</button></div>`}</div>
            <p class="sw-sec">Choices</p><div class="sw-card">
              ${toggle("ckA", C.analytics, "Analytics", "Visitors can allow or block statistics tools like Google Analytics.")}
              ${toggle("ckM", C.marketing, "Marketing", "Visitors can allow or block ad tools like the Meta Pixel or Google Ads.")}
              ${toggle("ckCorner", C.corner, "Cookie button in the corner", "After choosing, a small round button lets visitors change their mind. A link to #cookie-settings does the same.")}</div>
            <p class="sw-sec">Tracking code</p><div class="sw-card ck-track">
              ${(D.tracked_pages || []).length ? `<div class="sw-r"><div class="sw-r-t"><b>Tracking code is written into ${D.tracked_pages.length === 1 ? `the ${esc(nm(D.tracked_pages[0]))} page` : `${D.tracked_pages.length} pages`}</b><i>The banner can't hold back code inside a page. The AI can move it to Custom code so it waits for the visitor's OK.</i></div><button type="button" class="sw-btn" id="ckMove">Ask the AI to move it</button></div>` : ""}
              ${lo.length ? `<div class="sw-r"><div class="sw-r-t"><b>${lo.length === 1 ? `“${esc(lo[0].name)}” runs` : `${lo.length} pieces of code run`} before visitors agree</b><i>Make ${lo.length === 1 ? "it" : "them"} wait until the visitor says yes. Statistics code waits for Analytics, ad code for Marketing.</i></div><button type="button" class="sw-btn" id="ckWait">Make ${lo.length === 1 ? "it" : "them"} wait</button></div>`
                : `<div class="sw-r"><div class="sw-r-t"><b>${snips.some((x) => x.consent) ? "Tracking code in Custom code waits for the visitor's OK" : "No tracking code in Custom code"}</b><i>Code you add in Custom code can wait for Analytics or Marketing consent. Set it under each code's “Runs”.</i></div><button type="button" class="sw-btn ghost" id="ckCode">Open Custom code</button></div>`}</div>
            </div>
            <div class="sw-foot"><span class="sw-state" id="ckState"></span><button class="sw-save" id="ckSave">Save</button></div>`;
          const mark = () => { const st = $("ckState"); st.textContent = "Unsaved changes"; st.classList.add("dirty"); };
          const redraw = () => { const keep = $("ckState").textContent; const y = b.scrollTop; draw(); if (keep) mark(); b.scrollTop = y; };
          const pv = () => {
            const box = b.querySelector(".ck-pv"); box.className = `ck-pv ck-s-${C.style} ck-t-${C.theme}`;
            box.querySelector(".ck-pv-b").style.setProperty("--ckb", C.color);
            box.querySelector(".ck-pv-t b").textContent = C.title; box.querySelector(".ck-pv-t span").innerHTML = esc(C.text) + (C.policy ? ` <u>${esc(C.policy_label)}</u>` : "");
            const em = box.querySelectorAll(".ck-pv-btns em"); em[0].textContent = C.reject; em[1].textContent = C.accept; em[2].textContent = C.choose;
          };
          $("ckOn").onchange = (e) => { C.on = e.target.checked; mark(); b.querySelector(".ck-wrap").classList.toggle("ck-off", !C.on); };
          b.querySelectorAll("[data-ck]").forEach((x) => x.onclick = () => { C[x.dataset.ck] = x.dataset.v; b.querySelectorAll(`[data-ck="${x.dataset.ck}"]`).forEach((y) => y.classList.toggle("on", y === x)); pv(); mark(); });
          b.querySelectorAll("[data-ckt]").forEach((x) => x.oninput = () => { C[x.dataset.ckt] = x.value; pv(); mark(); });
          const col = (v) => { if (!/^#[0-9a-f]{6}$/i.test(v)) return; C.color = v.toLowerCase(); $("ckColP").value = C.color; pv(); mark(); };
          $("ckColP").oninput = (e) => { $("ckCol").value = e.target.value; col(e.target.value); };
          $("ckCol").oninput = (e) => { let v = e.target.value.trim(); if (v && v[0] !== "#") v = "#" + v; col(v); };
          $("ckPol").onchange = (e) => { C.policy = e.target.value === "__url" ? "https://" : e.target.value; mark(); redraw(); };
          if ($("ckPolUrl")) $("ckPolUrl").oninput = (e) => { C.policy = e.target.value.trim(); pv(); mark(); };
          $("ckA").onchange = (e) => { C.analytics = e.target.checked; mark(); };
          $("ckM").onchange = (e) => { C.marketing = e.target.checked; mark(); };
          $("ckCorner").onchange = (e) => { C.corner = e.target.checked; mark(); };
          if ($("ckAi")) $("ckAi").onclick = async () => { if (w._close) await w._close(); if ($("setWin")) return; window.sendMsg && window.sendMsg("Add a Privacy & Cookie Policy page for my business (what we collect through forms and cookies, why, how long we keep it, the visitor's rights under the GDPR and how to contact us). Match my site's design, keep it out of search if you like, and link it in the footer of every page."); };
          if ($("ckMove")) $("ckMove").onclick = async () => { if (w._close) await w._close(); if ($("setWin")) return; window.sendMsg && window.sendMsg("Some of my pages have tracking code (analytics or ad pixels) written into the page: " + D.tracked_pages.join(", ") + ". Move it to Custom code so my cookie banner can hold it back (gscookies.py code, see the Cookie banner rules)."); };
          if ($("ckWait")) $("ckWait").onclick = () => { loose().forEach((x) => { x.consent = ADS.test(x.code) ? "marketing" : "analytics"; }); C._snips = true; mark(); redraw(); toast("Done. Save to keep it."); };
          if ($("ckCode")) $("ckCode").onclick = () => w._go("code");
          $("ckSave").onclick = () => {
            if (C.on && C.policy === "https://") return gsAlert("Add the address of your policy page, or pick “No link”.");
            const { _snips, ...ck } = C; const pay = { cookies: ck }; if (_snips) pay.snippets = snips;
            save(pay, $("ckSave"), () => { const st = $("ckState"); st.classList.remove("dirty"); st.textContent = "Saved. Publish to make it live."; }).then((ok) => { if (ok) { delete C._snips; snips = JSON.parse(JSON.stringify(D.snippets || [])); Object.assign(C, D.cookies || {}); } });
          };
        };
        draw();
      },
      async redirects() {
        const b = bodyEl(); const rows = (D.redirects || []).map((r) => ({ ...r }));
        const draw = () => {
          b.innerHTML = `<div class="sw-card"><p class="dim small">Send visitors from an old address to a new one, for example after renaming a page. A permanent (301) redirect also tells Google to move the old page's ranking to the new one.</p>
            <div class="sw-rd-h"><span>Old address</span><span></span><span>New address</span><span>Type</span><span></span></div>
            <div class="sw-rds">${rows.map((r, i) => `<div class="sw-rd" data-i="${i}"><input data-k="from" value="${esc(r.from)}" placeholder="/old-page" spellcheck="false"><span class="sw-arrow">→</span>
                <input data-k="to" value="${esc(r.to)}" placeholder="/new-page or https://…" spellcheck="false" list="swPages"><select data-k="code"><option value="301"${r.code !== 302 ? " selected" : ""}>Permanent</option><option value="302"${r.code === 302 ? " selected" : ""}>Temporary</option></select>
                <button type="button" class="sw-rd-x" aria-label="Remove">${BI('<path d="M18 6L6 18M6 6L18 18" stroke="currentColor" stroke-width="1.5"/>')}</button></div>`).join("") || `<p class="dim small sw-empty">No redirects yet.</p>`}</div>
            <datalist id="swPages">${D.pages.map((pg) => `<option value="/${esc(pg.path.replace(/(^|\/)index\.html$/, "$1").replace(/\.html$/, ""))}">${esc(nice(pg.path))}</option>`).join("")}</datalist>
            <button type="button" class="sw-btn" id="rdAdd">${BI('<path d="M12 4V20M4 12H20" stroke="currentColor" stroke-width="1.5"/>')}<span>Add redirect</span></button>
            <p class="dim small sw-note">Redirects start working the next time you publish. They work on Bilvo hosting, Netlify, Vercel and GitHub Pages.</p></div>
            <div class="sw-foot"><span class="sw-state" id="rdState"></span><button class="sw-save" id="rdSave">Save redirects</button></div>`;
          b.querySelectorAll(".sw-rd").forEach((el) => {
            const r = rows[+el.dataset.i];
            el.querySelectorAll("[data-k]").forEach((x) => x.oninput = x.onchange = () => { r[x.dataset.k] = x.dataset.k === "code" ? +x.value : x.value.trim(); $("rdState").textContent = "Unsaved changes"; });
            el.querySelector(".sw-rd-x").onclick = () => { rows.splice(+el.dataset.i, 1); draw(); $("rdState").textContent = "Unsaved changes"; };
          });
          $("rdAdd").onclick = () => { rows.push({ from: "", to: "", code: 301 }); draw(); const ins = b.querySelectorAll('.sw-rd [data-k="from"]'); ins[ins.length - 1].focus(); };
          $("rdSave").onclick = () => save({ redirects: rows.filter((r) => r.from || r.to) }, $("rdSave"), () => { $("rdState").textContent = "Saved. Publish to make them live."; });
        };
        draw();
      },
      async domain() { bodyEl().innerHTML = `<p class="dim small">Loading…</p>`; await openPublish(bodyEl(), "domain"); },
      async hosting() { bodyEl().innerHTML = `<p class="dim small">Loading…</p>`; await openPublish(bodyEl(), "hosting"); },
      // GitHub backup and sync (2026-10-25): a private repository per site, backed up as you work, changes made
      // elsewhere brought back in (the server never overwrites them)
      async github() {
        const b = bodyEl(); b.innerHTML = `<p class="dim small">Looking at GitHub…</p>`;
        const r = await api("/api/git").catch(() => null); if (E.setSec !== "github") return;
        const g = r && r.d; if (!r || !g || (!r.ok && !g.connected && g.error)) { b.innerHTML = `<p class="err">${esc((g && g.error) || NET)}</p>`; return; }
        const ago = (t) => { if (!t) return "not yet"; const m = Math.round((Date.now() / 1000 - t) / 60); return m < 1 ? "just now" : m < 60 ? m + " min ago" : m < 1440 ? Math.round(m / 60) + " h ago" : Math.round(m / 1440) + " days ago"; };
        const busy = (btn, on, label) => { btn.disabled = on; if (on) { btn._t = btn.textContent; btn.innerHTML = `<span class="spin"></span>${label}`; } else btn.textContent = btn._t || btn.textContent; };
        const show_ = (k) => { if (E.setSec === "github") show(k); };              // only while Backup is still the section on screen
        // the GitHub login expired or was removed (2026-10-25): connect again right here, never another page
        // once connected again, a backup that had failed is tried at once, so its old error doesn't stay on screen
        E.ghAfterConnect = async () => { if (g.connected) await post({ op: "backup" }); show_("github"); };
        const reconnect = () => window.connectHosting && connectHosting("github", () => E.ghAfterConnect());
        const post = async (body, btn, label) => { if (btn) busy(btn, true, label); const x = await api("/api/git", jpost(body)).catch(() => null); if (btn) busy(btn, false); return x; };
        // not set up yet (2026-10-25: "like a senior UI designer"): what it does in three tiles, then one clear step
        const IC3 = {
          save: '<path d="M12 3v12m0 0l-4-4m4 4l4-4" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/><path d="M4 15v2a4 4 0 0 0 4 4h8a4 4 0 0 0 4-4v-2" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/>',
          any: '<rect x="3" y="4" width="13" height="10" rx="2" stroke="currentColor" stroke-width="1.6"/><rect x="15" y="9" width="6" height="11" rx="1.6" stroke="currentColor" stroke-width="1.6"/><path d="M7 18h5" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/>',
          safe: '<path d="M12 3l7 3v5c0 4.5-3 8.2-7 10-4-1.8-7-5.5-7-10V6l7-3z" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"/><path d="M9 12l2 2 4-4" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/>' };
        const tiles = `<div class="bk-tiles">${[["save", "Always backed up", "Every change you save is on GitHub minutes later, with full history."],
          ["any", "Work from anywhere", "Edit the files on any computer or tool, then bring them back in one click."],
          ["safe", "Nothing overwritten", "If both sides changed, the builder asks first and keeps a copy in Undo."]].map(([k, t, d]) => `<div class="bk-tile"><span>${BI(IC3[k])}</span><b>${t}</b><i>${d}</i></div>`).join("")}</div>`;
        const hero = (sub) => `<div class="bk-hero"><span class="bk-hero-ic">${BI(SET_IC.github)}</span><div><h3>Back up to GitHub</h3><p>${sub}</p></div></div>`;
        if (!g.github) {
          b.innerHTML = `<div class="bk bk-start">${hero("Keep a safe copy of this website in your own GitHub account, and work on it from anywhere.")}${tiles}
            <div class="bk-step"><div class="bk-step-t"><b>Step 1 of 2 · Connect GitHub</b><i>A free GitHub account is enough. You approve access on GitHub.</i></div><button class="sw-save" id="ghConn">Connect GitHub</button></div></div>`;
          $("ghConn").onclick = () => window.connectHosting && connectHosting("github", () => show_("github"));
          return;
        }
        if (!g.connected) {
          const def = ((GS.siteName || "") + "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 50) || "my-website";
          b.innerHTML = `<div class="bk bk-start">${hero("Keep a safe copy of this website in your own GitHub account, and work on it from anywhere.")}${tiles}
            <div class="bk-step"><div class="bk-step-t"><b>Create your backup</b><i>A new private repository: only you can see it, and you can delete it on GitHub any time.</i></div>
              <div class="bk-make"><label class="bk-repo"><span>github.com/${esc(g.login || "you")}/</span><input id="ghName" value="${esc(def)}" maxlength="60" spellcheck="false" aria-label="Repository name"></label>
                <button class="sw-save" id="ghMake">Create backup</button></div><p class="err" id="ghErr" hidden></p></div></div>`;
          const nameIn = $("ghName"); nameIn.oninput = () => { nameIn.value = nameIn.value.toLowerCase().replace(/[^a-z0-9-]+/g, "-").replace(/-{2,}/g, "-").slice(0, 60); };
          nameIn.onkeydown = (e) => { if (e.key === "Enter") $("ghMake").click(); };
          $("ghMake").onclick = async () => {
            const x = await post({ op: "connect", name: nameIn.value.trim() }, $("ghMake"), "Backing up…");
            if (!x || !x.ok) {
              const e = $("ghErr"); e.textContent = (x && x.d && x.d.error) || NET; e.hidden = false;
              if (x && x.d && x.d.reconnect) { e.insertAdjacentHTML("beforeend", ` <button type="button" class="sw-btn bk-recon" id="ghRecon">Connect GitHub</button>`); $("ghRecon").onclick = reconnect; }
              return;
            }
            toast("Backed up to GitHub"); show_("github");
          };
          return;
        }
        const st = g.ahead ? ["warn", "Changes on GitHub"] : !g.auto ? ["off", "Automatic backup paused"] : g.error ? ["bad", "Last backup failed"] : ["ok", g.at ? "Backed up · " + ago(g.at) : "Waiting for the first backup"];
        const ARW = '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 12h16M14 6l6 6-6 6"/></svg>';
        const BLD = '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="4" width="18" height="14" rx="3"/><path d="M3 9h18M8 21h8"/></svg>';
        b.innerHTML = `<div class="bk">
            <header class="bk-head">
              <span class="bk-mark">${BI(SET_IC.github)}</span>
              <div class="bk-id"><a href="${href(g.url)}" target="_blank" rel="noopener">${esc(g.owner)}/<b>${esc(g.repo)}</b></a><span class="bk-tags"><i>Private</i><i>main</i>${g.files ? `<i>${g.files} files</i>` : ""}</span></div>
              <span class="bk-pill ${st[0]}"><i></i>${esc(st[1])}</span>
            </header>
            ${g.ahead ? `<div class="bk-alert"><div><b>Someone changed this website on GitHub.</b><span>Click Bring in changes below to see them here. Backups wait until then, so nothing gets overwritten.</span></div></div>` : ""}
            ${g.error && !g.ahead ? `<div class="bk-alert bad"><div><b>The last backup didn't go through.</b><span>${esc(g.error)}</span></div>${/Connect GitHub/.test(g.error) || !g.github ? `<button type="button" class="sw-btn bk-recon" id="ghRecon">Connect GitHub</button>` : ""}</div>` : ""}
            <div class="bk-flow">
              <div class="bk-node"><span class="bk-ic">${BLD}</span><b>Builder</b><i>Where you design</i></div>
              <div class="bk-lanes">
                <div class="bk-lane"><span>Backed up</span>${ARW}<em>${ago(g.at)}</em></div>
                <div class="bk-lane back"><span>Brought in</span>${ARW}<em>${g.at_in ? ago(g.at_in) : "never"}</em></div>
              </div>
              <div class="bk-node"><span class="bk-ic">${BI(SET_IC.github)}</span><b>GitHub</b><i>Your backup and history</i></div>
            </div>
            <div class="bk-actions">
              <button class="${g.ahead ? "sw-btn" : "sw-save"}" id="ghNow">Back up now</button>
              <button class="${g.ahead ? "sw-save" : "sw-btn"}" id="ghIn">Bring in changes</button>
            </div>
            <label class="sw-tg bk-auto"><span class="sw-tg-t"><b>Automatic backup</b><i>Every change you save goes to GitHub a few minutes later. Turn off to back up only when you click.</i></span><input type="checkbox" id="ghAuto"${g.auto ? " checked" : ""}><span class="sw-sw" aria-hidden="true"></span></label>
            <details class="bk-how"><summary>Work on your website somewhere else</summary>
              <ol><li>Open <a href="${href(g.url)}" target="_blank" rel="noopener">your repository on GitHub</a>.</li><li>Change the files there, or download them and edit them on any computer, then upload them back to GitHub.</li><li>Come back here and click <b>Bring in changes</b>. Anything you changed here in the meantime is kept.</li></ol></details>
            <footer class="bk-foot"><a class="bk-open" href="${href(g.url)}" target="_blank" rel="noopener">Open on GitHub <span aria-hidden="true">↗</span></a><button class="bk-stop" id="ghOff">Stop backups</button></footer>
          </div>`;
        if ($("ghRecon")) $("ghRecon").onclick = reconnect;
        $("ghAuto").onchange = async () => { const x = await post({ op: "auto", on: $("ghAuto").checked }); if (!x || !x.ok) { $("ghAuto").checked = !$("ghAuto").checked; gsAlert((x && x.d && x.d.error) || NET); } };
        $("ghNow").onclick = async () => { const x = await post({ op: "backup" }, $("ghNow"), "Backing up…"); if (!x || !x.ok) gsAlert((x && x.d && x.d.error) || NET); else toast("Backed up to GitHub"); show_("github"); };
        const bringIn = async (btn) => {
          const pv = await post({ op: "preview" }, btn, "Looking…");
          if (!pv || !pv.ok) return gsAlert((pv && pv.d && pv.d.error) || NET);
          const inc = pv.d.incoming; if (!inc) { toast("Everything is up to date."); return show_("github"); }
          const nm = (l) => l.slice(0, 6).map((x) => GS.pgName && /\.html$/.test(x) ? GS.pgName(x) : x).join(", ") + (l.length > 6 ? ` and ${l.length - 6} more` : "");
          const txt = `${inc.changed.length ? `Changed on GitHub: ${nm(inc.changed)}. ` : ""}${inc.deleted.length ? `Deleted on GitHub: ${nm(inc.deleted)}. ` : ""}${inc.both.length ? `Also changed here: ${nm(inc.both)}. GitHub's version is used, yours stays in Undo. ` : ""}Your other changes stay as they are.`;
          btn.disabled = true; const go = await gsConfirm(txt, { title: `Bring in ${inc.n} change${inc.n === 1 ? "" : "s"} from GitHub?`, yes: "Bring them in" }); btn.disabled = false;
          if (!go) return;
          const x = await post({ op: "pull" }, btn, "Bringing in…");
          if (!x || !x.ok) return gsAlert((x && x.d && x.d.error) || NET);
          toast(`Brought in ${x.d.brought.wrote + x.d.brought.deleted} change${x.d.brought.wrote + x.d.brought.deleted === 1 ? "" : "s"} from GitHub`);
          await loadFiles(); E.load(); show_("github");
        };
        $("ghIn").onclick = () => bringIn($("ghIn")); if ($("ghIn2")) $("ghIn2").onclick = () => bringIn($("ghIn2"));
        $("ghOff").onclick = async () => {
          if (!await gsConfirm("Backups stop. The repository and its history stay on GitHub; you can delete it there if you like.", { title: "Stop backing up to GitHub?", yes: "Stop backups" })) return;
          const x = await post({ op: "disconnect" }); if (!x || !x.ok) return gsAlert(NET); toast("GitHub backups stopped"); show_("github");
        };
      },
      // Custom code as snippets (2026-10-25): as many as you like, each with a name, where it goes and which pages get it
      async code() {
        const b = bodyEl(); let list = JSON.parse(JSON.stringify(D.snippets || [])), open = null, dirtyNow = false, pgOpen = false;
        const pagesAll = (D.pages || []).map((x) => x.path);
        const nm = (x) => x === "index.html" ? "Home" : x.replace(/\.html$/, "").split("/").pop().replace(/[-_]+/g, " ").replace(/^./, (c) => c.toUpperCase());
        const STARTERS = [["Google Analytics", "head", "<!-- Paste the Google tag (gtag.js) from Google Analytics here -->", "chart"], ["Meta Pixel", "head", "<!-- Paste your Meta Pixel code here -->", "pixel"],
          ["Chat widget", "body", "<!-- Paste the chat widget code here -->", "chat"], ["Cookie banner (built in)", "head", "", "cookie"]];
        const SI = (d, w = 16) => `<svg viewBox="0 0 24 24" width="${w}" height="${w}" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
        const IC = { head: SI('<rect x="3" y="3" width="18" height="18" rx="3"/><path d="M3 8.5h18"/>'), body: SI('<rect x="3" y="3" width="18" height="18" rx="3"/><path d="M3 15.5h18"/>'),
          more: SI('<circle cx="5" cy="12" r="1" fill="currentColor"/><circle cx="12" cy="12" r="1" fill="currentColor"/><circle cx="19" cy="12" r="1" fill="currentColor"/>'),
          chev: SI('<path d="M6 9l6 6 6-6"/>', 14), chart: SI('<path d="M4 20V10M10 20V4M16 20v-7M22 20H2"/>'), pixel: SI('<circle cx="12" cy="12" r="3"/><path d="M12 2v3M12 19v3M2 12h3M19 12h3"/>'),
          chat: SI('<path d="M4 5h16v11H9l-5 4z"/>'), cookie: SI('<path d="M21 12a9 9 0 1 1-9-9 3 3 0 0 0 3 3 3 3 0 0 0 3 3 3 3 0 0 0 3 3z"/><circle cx="9" cy="10" r=".8" fill="currentColor"/><circle cx="14" cy="15" r=".8" fill="currentColor"/>') };
        const nid = () => "s" + Math.random().toString(36).slice(2, 9);
        const mark = () => { dirtyNow = true; const st = $("cdState"); if (st) { st.textContent = "Unsaved changes"; st.classList.add("dirty"); } };
        const where = (x) => x.where === "body" ? "End of page" : "Start of page";
        const reach = (x) => x.pages === "all" ? "All pages" : !x.pages.length ? "No pages" : x.pages.length === 1 ? nm(x.pages[0]) : `${x.pages.length} pages`;
        const lines = (c) => Math.max(1, (c || "").split("\n").length);
        const looksOff = (c) => c.trim() && !/<\s*(script|link|meta|style|noscript|iframe|div|img|!--)/i.test(c);
        const row = (x, i) => `<div class="cdx${open === x.id ? " open" : ""}${x.on ? "" : " off"}" data-i="${i}">
            <div class="cdx-row">
              <span class="cdx-ic ${x.where === "body" ? "end" : "start"}" title="${where(x)}">${IC[x.where === "body" ? "body" : "head"]}</span>
              <button type="button" class="cdx-main" data-open aria-expanded="${open === x.id}"><b>${esc(x.name || "Custom code")}</b><span>${where(x)} · ${esc(reach(x))}${!x.code.trim() ? ` · <em>empty</em>` : ""}${x.consent ? " · waits for consent" : ""}${!x.on ? " · off" : ""}</span></button>
              <label class="cd-sw" title="${x.on ? "On: added when you publish" : "Off: not added"}"><input type="checkbox" data-on${x.on ? " checked" : ""} aria-label="${esc(x.name)} on or off"><i></i></label>
              <span class="cdx-menu-w"><button type="button" class="cdx-more" data-more aria-haspopup="menu" aria-label="More for ${esc(x.name)}">${IC.more}</button></span>
            </div>
            ${open === x.id ? editor(x) : ""}</div>`;
        const editor = (x) => {
          const sel = x.pages === "all" ? null : new Set(x.pages);
          return `<div class="cdx-ed">
            <label class="cdx-f"><span>Name</span><input class="sw-in" data-f="name" value="${esc(x.name)}" maxlength="60" placeholder="e.g. Google Analytics"></label>
            <div class="cdx-two">
              <div class="cdx-f"><span>Position</span><div class="cdx-pills"><button type="button" data-where="head" class="${x.where !== "body" ? "on" : ""}">${IC.head}Start of page</button><button type="button" data-where="body" class="${x.where === "body" ? "on" : ""}">${IC.body}End of page</button></div></div>
              <div class="cdx-f cdx-pgw"><span>Pages</span><button type="button" class="cdx-pgbtn" data-pgbtn aria-haspopup="true" aria-expanded="${pgOpen}"><b>${esc(reach(x))}</b>${IC.chev}</button>
                ${pgOpen ? `<div class="cdx-pp" role="dialog" aria-label="Pages for this code">
                  <label class="cdx-pc all"><input type="checkbox" data-all${!sel ? " checked" : ""}><span>All pages</span><i>also new ones</i></label><hr>
                  ${pagesAll.map((q) => `<label class="cdx-pc"><input type="checkbox" data-page="${esc(q)}"${!sel || sel.has(q) ? " checked" : ""}${!sel ? " disabled" : ""}><span>${esc(nm(q))}</span><i>/${esc(q === "index.html" ? "" : q.replace(/\.html$/, ""))}</i></label>`).join("")}</div>` : ""}</div>
            </div>
            <div class="cdx-f"><span>Runs</span><select class="sw-in sw-sel cdx-runs" data-f="consent">
                <option value=""${!x.consent ? " selected" : ""}>Always</option>
                <option value="analytics"${x.consent === "analytics" ? " selected" : ""}>After the visitor allows Analytics cookies</option>
                <option value="marketing"${x.consent === "marketing" ? " selected" : ""}>After the visitor allows Marketing cookies</option></select>
              <i class="cdx-hint">${(D.cookies || {}).on ? "Your cookie banner is on, so code set to wait runs only after the visitor says yes." : "Turn on the cookie banner in Site settings for this to work."}</i></div>
            <div class="cdx-f"><span>Code</span>
              <div class="cdx-code"><div class="cdx-code-h"><span>HTML</span><i data-lines>${lines(x.code)} line${lines(x.code) === 1 ? "" : "s"}</i></div>
                <div class="cdx-code-b"><pre class="cdx-gut" aria-hidden="true">${Array.from({ length: lines(x.code) }, (_, k) => k + 1).join("\n")}</pre><textarea data-f="code" spellcheck="false" autocomplete="off" placeholder="<!-- paste the code here -->" rows="${Math.min(18, Math.max(6, lines(x.code) + 1))}">${esc(x.code)}</textarea></div></div>
              <p class="cdx-warn" data-warn${looksOff(x.code) ? "" : " hidden"}>This doesn't look like code from a service. Snippets usually start with &lt;script&gt;, &lt;link&gt; or &lt;meta&gt;.</p></div>
            <div class="cdx-ed-foot"><button type="button" class="sw-btn" data-done>Done</button></div></div>`;
        };
        const draw = () => {
          b.innerHTML = `<div class="cdv">
              <div class="cdv-head"><div><b>Code on your pages</b><span>Add code from other tools, like analytics, a chat widget or a cookie banner. It's added when you publish, so it never affects the editor.</span></div>
                <button type="button" class="sw-save" id="cdAdd">${SI('<path d="M12 5v14M5 12h14"/>', 15)}Add code</button></div>
              ${list.length ? `<div class="cdv-list">${list.map(row).join("")}</div>` : `<div class="cdv-empty"><b>No code yet</b><span>Start with one of these, or add your own.</span>
                <div class="cdv-st">${STARTERS.map(([n, , , ic], k) => `<button type="button" data-st="${k}">${IC[ic]}<span>${esc(n)}</span></button>`).join("")}</div></div>`}
              ${list.length ? `<div class="cdv-quick"><span>Quick add</span>${STARTERS.map(([n, , , ic], k) => `<button type="button" data-st="${k}">${IC[ic]}${esc(n)}</button>`).join("")}</div>` : ""}
              <p class="cdv-note">${SI('<path d="M12 9v4M12 17h.01"/><circle cx="12" cy="12" r="9"/>', 14)}Only paste code from services you trust: it runs on your live site for every visitor.</p></div>
            <div class="sw-foot"><span class="sw-state${dirtyNow ? " dirty" : ""}" id="cdState">${dirtyNow ? "Unsaved changes" : ""}</span><button class="sw-save" id="cdSave">Save code</button></div>`;
          const add = (n, w, c) => { const x = { id: nid(), name: n || `Custom code ${list.length + 1}`, where: w || "head", pages: "all", code: c || "", on: true }; list.push(x); open = x.id; pgOpen = false; mark(); draw();
            const t = b.querySelector(`.cdx[data-i="${list.length - 1}"] [data-f="${n ? "code" : "name"}"]`); if (t) { t.focus(); if (!n) t.select(); t.scrollIntoView({ block: "nearest", behavior: "smooth" }); } };
          $("cdAdd").onclick = () => add();
          b.querySelectorAll("[data-st]").forEach((x) => x.onclick = () => { const [n, wh, c, ic] = STARTERS[+x.dataset.st]; if (ic === "cookie") return $("setWin")._go("cookies"); add(n, wh, c); });
          b.querySelectorAll(".cdx").forEach((el) => {
            const i = +el.dataset.i, x = list[i];
            el.querySelector("[data-open]").onclick = () => { open = open === x.id ? null : x.id; pgOpen = false; draw(); };
            el.querySelector("[data-on]").onchange = (e) => { x.on = e.target.checked; mark(); draw(); };
            el.querySelector("[data-more]").onclick = (e) => {
              e.stopPropagation(); const w = e.currentTarget.parentElement, old = w.querySelector(".cdx-menu"); document.querySelectorAll(".cdx-menu").forEach((m) => m.remove()); if (old) return;
              w.insertAdjacentHTML("beforeend", `<div class="cdx-menu" role="menu"><button role="menuitem" data-m="edit">Edit</button><button role="menuitem" data-m="dup">Duplicate</button><button role="menuitem" data-m="del" class="del">Delete</button></div>`);
              w.querySelectorAll("[data-m]").forEach((m) => m.onclick = async () => {
                const a = m.dataset.m; w.querySelector(".cdx-menu").remove();
                if (a === "edit") { open = x.id; draw(); }
                if (a === "dup") { const c = JSON.parse(JSON.stringify(x)); c.id = nid(); c.name = (x.name || "Custom code") + " (copy)"; list.splice(i + 1, 0, c); open = c.id; mark(); draw(); }
                if (a === "del") { if (x.code.trim() && !await gsConfirm(`“${x.name}” comes off your site the next time you publish.`, { title: "Delete this code?", yes: "Delete", danger: true })) return; list.splice(i, 1); if (open === x.id) open = null; mark(); draw(); }
              });
            };
            if (open !== x.id) return;
            const ta = el.querySelector('[data-f="code"]'), gut = el.querySelector(".cdx-gut");
            el.querySelector('[data-f="name"]').oninput = (e) => { x.name = e.target.value; mark(); el.querySelector(".cdx-main b").textContent = x.name || "Custom code"; };
            ta.oninput = () => {
              x.code = ta.value; mark(); const n = lines(x.code);
              gut.textContent = Array.from({ length: n }, (_, k) => k + 1).join("\n"); ta.rows = Math.min(18, Math.max(6, n + 1));
              el.querySelector("[data-lines]").textContent = `${n} line${n === 1 ? "" : "s"}`; el.querySelector("[data-warn]").hidden = !looksOff(x.code);
              el.querySelector(".cdx-main span").innerHTML = `${where(x)} · ${esc(reach(x))}${!x.code.trim() ? " · <em>empty</em>" : ""}`;
            };
            ta.onscroll = () => { gut.scrollTop = ta.scrollTop; };
            ta.onkeydown = (e) => { if (e.key === "Tab") { e.preventDefault(); const a = ta.selectionStart; ta.setRangeText("  ", a, ta.selectionEnd, "end"); ta.oninput(); } };   // Tab indents, doesn't leave
            el.querySelectorAll("[data-where]").forEach((w) => w.onclick = () => { x.where = w.dataset.where; mark(); draw(); });
            el.querySelector('[data-f="consent"]').onchange = (e) => { x.consent = e.target.value; mark(); };
            el.querySelector("[data-pgbtn]").onclick = (e) => { e.stopPropagation(); pgOpen = !pgOpen; draw(); };
            const all = el.querySelector("[data-all]"); if (all) all.onchange = () => { x.pages = all.checked ? "all" : [...pagesAll]; mark(); draw(); };
            el.querySelectorAll("[data-page]").forEach((c) => c.onchange = () => { const q = c.dataset.page; const cur = Array.isArray(x.pages) ? x.pages : [...pagesAll]; x.pages = c.checked ? [...new Set([...cur, q])] : cur.filter((y) => y !== q); mark(); el.querySelector("[data-pgbtn] b").textContent = reach(x); el.querySelector(".cdx-main span").innerHTML = `${where(x)} · ${esc(reach(x))}`; });
            el.querySelector("[data-done]").onclick = () => { open = null; pgOpen = false; draw(); };
          });
          b.onclick = (e) => {
            if (!e.target.closest(".cdx-menu-w")) document.querySelectorAll(".cdx-menu").forEach((m) => m.remove());
            if (pgOpen && !e.target.closest(".cdx-pgw")) { pgOpen = false; draw(); }
          };
          $("cdSave").onclick = () => save({ snippets: list }, $("cdSave"), () => { dirtyNow = false; const st = $("cdState"); st.classList.remove("dirty"); st.textContent = "Saved. Publish to make it live."; });
        };
        draw();
      },
    };
    const show = async (k) => {
      E.setSec = k;
      w.querySelectorAll("[data-sec]").forEach((x) => x.classList.toggle("on", x.dataset.sec === k));
      $("swTitle").textContent = (SET_SECS.find((x) => x[0] === k) || [])[1] || "";
      if (!D && !["domain", "hosting", "look", "mcp"].includes(k)) { bodyEl().innerHTML = `<p class="dim small">Loading…</p>`; await load(); }
      if (E.setSec !== k || !w.isConnected) return;          // another section was picked meanwhile
      if (!D && !["domain", "hosting", "look", "mcp"].includes(k)) { bodyEl().innerHTML = `<p class="dim small">Your site's settings couldn't be read. Try again in a moment.</p>`; return; }
      await R[k]();
    };
    w._go = async (k) => { if (k !== E.setSec && !(await leave())) return; show(k); };
    w.querySelectorAll("[data-sec]").forEach((x) => x.onclick = () => w._go(x.dataset.sec));
    show(sec || E.setSec || "general");
  }
  // Page settings (2026-10-24: "page settings where we can set page title, slug etc"): one page's title, address,
  // description, share image and search choice. A new address renames the page; every link follows and the old one redirects.
  async function openPageSettings(page) {
    await E.flush();
    const r = await wsApi("settings").catch(() => null); const D = r ? await r.json().catch(() => null) : null;
    const pg = D && (D.pages || []).find((x) => x.path === page);
    if (!r || !r.ok || !pg) return gsAlert("This page's settings couldn't be read. Try again in a moment.");
    const S = D.site || {}, home = page === "index.html", dir = page.includes("/") ? page.slice(0, page.lastIndexOf("/") + 1) : "";
    const slug0 = home ? "" : page.slice(dir.length).replace(/\.html$/, "");
    const dom = ((S.site_name || "yoursite").toLowerCase().replace(/[^a-z0-9]+/g, "") || "yoursite") + ".com";
    const imgSrc = (v) => !v ? "" : /^https?:/.test(v) ? v : GS.ws.base + "/p/site/" + v.replace(/^\/+/, "");
    const old = $("pgSetWin"); if (old) (old._kill || (() => old.remove()))();
    const w = document.createElement("div"); w.id = "pgSetWin"; w.className = "setwin pgset"; w.setAttribute("role", "dialog"); w.setAttribute("aria-label", "Page settings");
    w.innerHTML = `<div class="ps-box"><header class="sw-top"><div><h2>Page settings</h2><p class="ps-sub">${esc(GS.pgName ? GS.pgName(page) : page)}</p></div>
        <button type="button" class="sw-x" aria-label="Close" title="Close (Esc)">${BI('<path d="M18 6L6 18M6 6L18 18" stroke="currentColor" stroke-width="1.5"/>')}</button></header>
      <div class="ps-body">
        <label class="ps-f"><span>Page title <i id="psTL"></i></span><input type="text" id="psTitle" class="sw-in" value="${esc(pg.title)}" maxlength="90" placeholder="What this page is about | ${esc(S.site_name || "Your business")}"></label>
        <label class="ps-f"><span>Page address</span>
          <span class="ps-slug${home ? " off" : ""}"><b>${esc(dom)}/${esc(dir)}</b><input type="text" id="psSlug" value="${esc(slug0)}" maxlength="60" spellcheck="false" autocomplete="off" ${home ? 'disabled placeholder="(home page)"' : 'placeholder="about-us"'}></span>
          <i class="ps-hint" id="psSlugH">${home ? "The home page is always at the main address." : "Letters, numbers and dashes. Links on your site update by themselves, and the old address forwards here."}</i></label>
        <label class="ps-f"><span>Description <i id="psDL"></i></span><textarea id="psDesc" class="sw-in" rows="3" maxlength="220" placeholder="One or two sentences that make people want to click.">${esc(pg.description)}</textarea></label>
        <div class="ps-f"><span>Google preview</span><div class="serp"><span class="u" id="psU"></span><span class="t" id="psT"></span><span class="d" id="psD"></span></div></div>
        <div class="ps-f"><span>Share image</span><div class="sw-img ps-img"><div class="sw-img-p" id="psImgP">${pg.og_image || S.og_image ? `<img src="${esc(imgSrc(pg.og_image || S.og_image))}" alt="">` : "<span>None</span>"}</div>
          <div class="sw-img-t"><i id="psImgN">${pg.og_image ? "This page's own image." : S.og_image ? "Using the site's share image." : "No share image yet."}</i><span class="sw-img-a"><button type="button" class="sw-btn" id="psImgUp">${pg.og_image ? "Replace" : "Upload"}</button>${pg.og_image ? `<button type="button" class="sw-btn ghost" id="psImgRm">Use the site's image</button>` : ""}</span></div></div></div>
        <label class="sw-tg ps-tg"><span class="sw-tg-t"><b>Show this page in search</b><i>${S.search === false ? "Your whole site is hidden from search (Site settings → General)." : "Turn off for pages like a thank-you page."}</i></span><input type="checkbox" id="psSearch"${pg.search ? " checked" : ""}><span class="sw-sw" aria-hidden="true"></span></label>
        <div class="ps-acts">${home ? "" : `<button type="button" class="sw-btn" data-psact="home"${dir ? ' disabled title="Only pages in your site\'s main folder can be the home page."' : ""}>Make this the home page</button>`}<button type="button" class="sw-btn" data-psact="duplicate">Duplicate page</button>${home ? "" : `<button type="button" class="sw-btn ghost ps-del" data-psact="delete">Delete page</button>`}</div>
      </div>
      <footer class="ps-foot"><span class="sw-state" id="psState"></span><button type="button" class="sw-btn" id="psCancel">Cancel</button><button type="button" class="sw-save" id="psSave">Save</button></footer></div>`;
    document.body.appendChild(w);
    const kill = () => { w.remove(); removeEventListener("keydown", key, true); }; w._kill = kill;
    const leave = async () => !/unsaved/i.test($("psState").textContent) || await gsConfirm("Your changes to this page aren't saved yet.", { title: "Leave without saving?", yes: "Leave without saving", danger: true });
    const close = async () => { if (await leave()) kill(); };
    const key = (e) => {
      if (document.querySelector(".dlg-wrap")) return;          // a dialog on top handles its own keys
      if (e.key === "Escape") { e.preventDefault(); e.stopImmediatePropagation(); close(); } if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) $("psSave").click();
    };
    addEventListener("keydown", key, true);
    w.querySelector(".sw-x").onclick = close; $("psCancel").onclick = close; w.onclick = (e) => { if (e.target === w) close(); };
    w.querySelectorAll("[data-psact]").forEach((x) => x.onclick = async () => { if (!await leave()) return; kill(); pageAction(x.dataset.psact, page); });
    const t = $("psTitle"), d = $("psDesc"), sl = $("psSlug"); let img;      // img: undefined = unchanged, "" = the site's image
    const clean = (v) => v.toLowerCase().replace(/[^a-z0-9-]+/g, "-").replace(/-{2,}/g, "-").replace(/^-/, "");
    const dirty = () => { $("psState").textContent = "Unsaved changes"; $("psState").classList.add("dirty"); };
    const draw = () => {
      const tl = t.value.trim().length, dl = d.value.trim().length;
      $("psTL").textContent = tl + "/60"; $("psTL").className = tl < 20 || tl > 65 ? "warn" : "";
      $("psDL").textContent = dl + "/160"; $("psDL").className = dl < 70 || dl > 165 ? "warn" : "";
      $("psU").textContent = dom + (home ? "" : " › " + (dir + (sl.value.replace(/-$/, "") || slug0)).replace(/\//g, " › "));
      $("psT").textContent = t.value || "Untitled page"; $("psD").textContent = d.value || "No description yet: Google will pick some text from the page.";
    };
    t.oninput = () => { draw(); dirty(); }; d.oninput = () => { draw(); dirty(); };
    if (!home) sl.oninput = () => { const v = clean(sl.value); if (v !== sl.value) sl.value = v; draw(); dirty(); $("psSlugH").classList.toggle("bad", !v); };
    $("psSearch").onchange = dirty; draw();
    $("psImgUp").onclick = () => {
      const pick = $("imgPick");
      pick.onchange = async () => {
        const f = pick.files[0]; pick.value = ""; if (!f) return;
        const r2 = await wsApi("asset?name=" + encodeURIComponent("share-" + (slug0 || "home") + "-" + f.name.toLowerCase().replace(/[^a-z0-9.]+/g, "-")), { method: "POST", body: f }).catch(() => null);
        const x = r2 ? await r2.json().catch(() => ({})) : {}; if (!r2 || !r2.ok || !x.path) return gsAlert(r2 ? (x.message || "Couldn't upload that image.") : NET);
        img = x.path; $("psImgP").innerHTML = `<img src="${esc(imgSrc(img))}" alt="">`; $("psImgN").textContent = "This page's own image."; $("psImgUp").textContent = "Replace"; dirty();
      };
      pick.click();
    };
    if ($("psImgRm")) $("psImgRm").onclick = () => { img = ""; $("psImgP").innerHTML = S.og_image ? `<img src="${esc(imgSrc(S.og_image))}" alt="">` : "<span>None</span>"; $("psImgN").textContent = S.og_image ? "Using the site's share image." : "No share image yet."; $("psImgRm").remove(); dirty(); };
    $("psSave").onclick = async () => {
      const slug = home ? "" : sl.value.replace(/-+$/, "");
      if (!home && !slug) { sl.focus(); return; }
      const edit = { path: page, title: t.value, description: d.value, search: $("psSearch").checked };
      if (img !== undefined) edit.og_image = img;
      const body = { pages: [edit] };
      if (!home && slug !== slug0) { body.rename = { from: page, to: slug }; body.fast = true; }   // the other pages' links follow just after
      const b = $("psSave"); b.disabled = true; b.innerHTML = `<span class="spin"></span> Saving…`;
      await E.flush();
      const r2 = await wsApi("settings", jpost(body)).catch(() => null); const x = r2 ? await r2.json().catch(() => ({})) : {};
      b.disabled = false; b.textContent = "Save";
      if (!r2 || !r2.ok) return gsAlert(x.error === "ai_busy" ? "The AI is working on your site. Try again when it's done." : x.error || (r2 ? "Couldn't save. Try again." : NET));
      kill();
      if (x.moved && E.page === page) { E.page = x.moved; VIEW.set({ page: E.page }); }
      await loadFiles(); E.load();
      if ($("barMid")) $("barMid")._h = "";
      if (window.bar && GS.me) bar(GS.me);
      toast(x.moved ? `Saved. The page is now at /${x.moved.replace(/\.html$/, "")}, and the old address forwards there.` : "Page settings saved.");
    };
    setTimeout(() => t.focus(), 30);
  }
  // Your own web hosting (2026-10-24): FTP / FTPS / SFTP for cPanel, Hostinger, GoDaddy, Bluehost… The login is
  // checked on the server (log in, open the folder, nothing written), then sealed with AES-256 (gateway/vault.py).
  function connectFtp(after, was) {
    was = was && was.host ? was : null;
    const old = $("ftpWin"); if (old) (old._kill || (() => old.remove()))();
    const w = document.createElement("div"); w.id = "ftpWin"; w.className = "setwin pgset"; w.setAttribute("role", "dialog"); w.setAttribute("aria-label", "Connect your web hosting");
    w.innerHTML = `<form class="ps-box" autocomplete="off"><header class="sw-top"><div><h2>${was ? "Change your web hosting details" : "Connect your web hosting"}</h2><p class="ps-sub">Use the FTP details from your hosting company (cPanel → FTP Accounts, or their welcome email). <a class="hlp-lnk" href="https://bilvo.io/help/own-web-hosting" target="_blank" rel="noopener">Step-by-step guide</a></p></div>
        <button type="button" class="sw-x" aria-label="Close">${BI('<path d="M18 6L6 18M6 6L18 18" stroke="currentColor" stroke-width="1.5"/>')}</button></header>
      <div class="ps-body">
        <div class="ps-f"><span>Connection type</span><div class="ft-seg" role="radiogroup">
          <label><input type="radio" name="ftProto" value="sftp" checked><b>SFTP</b><i>Recommended · encrypted</i></label>
          <label><input type="radio" name="ftProto" value="ftps"><b>FTPS</b><i>Encrypted</i></label>
          <label><input type="radio" name="ftProto" value="ftp"><b>FTP</b><i>Not encrypted</i></label></div></div>
        <div class="ft-row"><label class="ps-f ft-host"><span>Server address</span><input class="sw-in" id="ftHost" placeholder="ftp.yourbusiness.com" spellcheck="false" autocomplete="off"></label>
          <label class="ps-f ft-port"><span>Port</span><input class="sw-in" id="ftPort" value="22" inputmode="numeric" maxlength="5"></label></div>
        <div class="ft-row"><label class="ps-f"><span>Username</span><input class="sw-in" id="ftUser" spellcheck="false" autocomplete="off"></label>
          <label class="ps-f"><span>Password</span><span class="ft-pw"><input class="sw-in" id="ftPass" type="password" autocomplete="new-password"><button type="button" class="ft-eye" aria-label="Show password">Show</button></span></label></div>
        <label class="ps-f"><span>Your website's address</span><input class="sw-in" id="ftUrl" placeholder="yourbusiness.com" spellcheck="false"><i class="ps-hint">We use it to find the right folder on your server for you, and so Google uses your address.</i></label>
        <details class="ft-more" id="ftMore"><summary>Choose the folder yourself <i>(optional)</i></summary>
          <label class="ps-f"><span>Folder for your website</span><input class="sw-in" id="ftDir" placeholder="Leave empty: we find it" spellcheck="false"><i class="ps-hint">Leave it empty and we find the folder your address shows, then check it with a tiny test file. Your site's files go in there; nothing else on your server is touched or deleted.</i></label></details>
        <div class="ft-pick" id="ftPick" hidden></div>
        <label class="ft-plain" id="ftPlain" hidden><input type="checkbox" id="ftPlainOk"> <span>I understand plain FTP sends my login and site without encryption. Use SFTP or FTPS if your host has it.</span></label>
        <p class="pv-safe">${BI('<path d="M4.27 16.07C4.5 17.71 5.85 19 7.51 19.08C8.9 19.14 10.32 19.17 11.88 19.17C13.43 19.17 14.85 19.14 16.25 19.08C17.9 19 19.26 17.71 19.48 16.07C19.63 15 19.75 13.9 19.75 12.77C19.75 11.65 19.63 10.54 19.48 9.47C19.26 7.83 17.9 6.54 16.25 6.47C14.85 6.4 13.43 6.37 11.88 6.37C10.32 6.37 8.9 6.4 7.51 6.47C5.85 6.54 4.5 7.83 4.27 9.47C4.13 10.54 4 11.65 4 12.77C4 13.9 4.13 15 4.27 16.07Z" stroke="currentColor" stroke-width="1.5"/><path d="M7.5 6.37V4.83C7.5 2.95 9.46 1.92 11.88 1.92C14.29 1.92 16.25 2.95 16.25 4.83V6.37" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/>')}<span><b>Your login is encrypted and secure.</b> Your password is locked with AES-256 encryption the moment you connect, kept only on Bilvo's server, never shown again, never shared with the AI, and used only to upload your site. With SFTP we also check it's really your server every time.</span></p>
        <p class="err" id="ftErr" hidden></p>
      </div>
      <footer class="ps-foot"><span class="sw-state"></span><button type="button" class="sw-btn" id="ftCancel">Cancel</button><button type="submit" class="sw-save" id="ftGo">Connect</button></footer></form>`;
    document.body.appendChild(w);
    const close = () => { w.remove(); removeEventListener("keydown", key, true); }; w._kill = close;
    const key = (e) => { if (e.key === "Escape" && !document.querySelector(".dlg-wrap")) { e.preventDefault(); e.stopImmediatePropagation(); close(); } };
    addEventListener("keydown", key, true);
    w.querySelector(".sw-x").onclick = close; $("ftCancel").onclick = close; w.onclick = (e) => { if (e.target === w) close(); };
    const proto = () => (w.querySelector('input[name="ftProto"]:checked') || {}).value;
    w.querySelectorAll('input[name="ftProto"]').forEach((r) => r.onchange = () => {
      const port = $("ftPort"); if (["21", "22", ""].includes(port.value)) port.value = proto() === "sftp" ? "22" : "21";
      $("ftPlain").hidden = proto() !== "ftp";
    });
    w.querySelector(".ft-eye").onclick = (e) => { const i = $("ftPass"); i.type = i.type === "password" ? "text" : "password"; e.target.textContent = i.type === "password" ? "Show" : "Hide"; };
    if (was) {
      const r_ = w.querySelector(`input[name="ftProto"][value="${was.protocol || "sftp"}"]`); if (r_) r_.checked = true;
      $("ftHost").value = was.host || ""; $("ftPort").value = String(was.port || (was.protocol === "sftp" ? 22 : 21)); $("ftUser").value = was.username || "";
      $("ftDir").value = ""; $("ftDir").placeholder = (was.folder ? "Now: " + was.folder + " · leave empty to find it again" : "Leave empty: we find it"); $("ftUrl").value = was.url || ""; $("ftPlain").hidden = proto() !== "ftp";
      $("ftPass").placeholder = "Type your password again"; $("ftGo").textContent = "Save";
    }
    setTimeout(() => (was ? $("ftPass") : $("ftHost")).focus(), 30);
    // the folder (2026-11-08): the server finds the folder the address really shows and proves it with a test
    // file; only when it can't, the customer picks from the folders we found (the likely one first)
    const pickBox = $("ftPick"); let picked = null;
    const showPick = (pk) => {
      const dom = pk.domain ? esc(pk.domain) : "your website";
      const why = pk.why === "down" ? `${dom} doesn't open yet, so we couldn't test which folder it shows.` : pk.why === "nourl" ? `Add your website's address above and we'll find the folder for you, or pick it here.` : `We couldn't find the folder ${dom} shows.`;
      const list = (pk.folders || []);
      picked = pk.guess || list[0] || "";
      pickBox.innerHTML = `<p class="ft-pick-h"><b>Which folder is your website in?</b> ${why}</p>` + (list.length ? `<div class="ft-pick-l" role="radiogroup">${list.map((f) => `<label><input type="radio" name="ftPickR" value="${esc(f)}"${f === picked ? " checked" : ""}><span>${f === "." ? "The folder your login opens in" : esc(f)}</span>${f === pk.guess ? "<i>Most likely</i>" : ""}</label>`).join("")}</div>` : `<p class="ps-hint">We didn't find any folders. Type the folder from your hosting company's help page.</p>`)
        + `<p class="ps-hint">Not sure? Your hosting company's File Manager shows it: it's the folder that holds your website's files (on Hostinger: domains/yourdomain/public_html).</p>`;
      pickBox.hidden = false;
      pickBox.querySelectorAll('input[name="ftPickR"]').forEach((r) => r.onchange = () => { picked = r.value; });
      if (!list.length) { $("ftMore").open = true; picked = null; }
      $("ftGo").textContent = list.length ? "Use this folder" : (was ? "Save" : "Connect");
      pickBox.scrollIntoView({ block: "nearest" });
    };
    w.querySelector("form").onsubmit = async (e) => {
      e.preventDefault();
      const err = $("ftErr"); err.hidden = true;
      const usePick = !pickBox.hidden && picked;
      const body = { protocol: proto(), host: $("ftHost").value.trim(), port: $("ftPort").value.trim(), username: $("ftUser").value.trim(), password: $("ftPass").value,
                     folder: usePick ? picked : $("ftDir").value.trim(), url: $("ftUrl").value.trim(), plain_ok: $("ftPlainOk").checked, folder_pick: !!usePick };
      if (!body.host) return $("ftHost").focus(); if (!body.username) return $("ftUser").focus(); if (!body.password) return $("ftPass").focus();
      const go = $("ftGo"); go.disabled = true; go.innerHTML = `<span class="spin"></span> ${usePick ? "Checking the folder…" : "Finding your website's folder…"}`;
      const r = await fetch(P + "/api/hosting-ftp", { credentials: "same-origin", ...jpost(body), headers: { "X-GSW": "1", "Content-Type": "application/json", ...(window.siteHdr ? siteHdr() : {}) } }).catch(() => null);
      const x = r ? await r.json().catch(() => ({})) : {};
      go.disabled = false; go.textContent = was ? "Save" : "Connect";
      if (!r || !r.ok) { err.textContent = x.error || "Couldn't connect. Check the details and try again."; err.hidden = false; return; }
      if (x.pick) return showPick(x.pick);
      $("ftPass").value = ""; close();
      toast(x.proven ? `Connected. Found your website's folder (${x.folder}) and checked it works. Press Publish to upload your site.` : "Connected to your web hosting. Press Publish to upload your site.");
      if (after) after();
    };
    ["ftHost", "ftUser", "ftPort", "ftUrl", "ftDir"].forEach((id) => $(id).addEventListener("input", () => { if (!pickBox.hidden) { pickBox.hidden = true; picked = null; go_(); } }));
    const go_ = () => { $("ftGo").textContent = was ? "Save" : "Connect"; };
  }
  window.connectFtp = connectFtp;
  E.openPageSettings = openPageSettings;

  // set as home / duplicate / delete (2026-10-25): the workspace moves the files and every link follows
  let pageBusy = false;
  async function pageAction(op, page) {
    if (pageBusy) return; const name = GS.pgName ? GS.pgName(page) : page;
    const unbuilt = ((E.files && E.files.states) || {})[page] === "waiting";
    if (op === "home" && !await gsConfirm(`${unbuilt ? `“${name}” isn't built yet: your home page would be an empty placeholder until the AI builds it. ` : ""}“${name}” opens at your main address. Your current home page keeps its content and moves to its own address. Links on your site update by themselves.`, { title: unbuilt ? "This page isn't built yet" : "Make this the home page?", yes: "Make it the home page", danger: unbuilt })) return;
    if (op === "delete" && !await gsConfirm(`“${name}” is removed and leaves your menus. Other links to it go to your home page instead. You can bring it back with Undo.`, { title: "Delete this page?", yes: "Delete page", danger: true })) return;
    pageBusy = true;
    try {
      await E.flush();
      // a delete: the page shown next gets the menu change at once, every other page just after (fast)
      const r = await wsApi("page", jpost({ op, page, fast: true, open: op === "delete" && E.page === page ? "index.html" : E.page })).catch(() => null); const x = r ? await r.json().catch(() => ({})) : null;
      if (!r || !r.ok) return gsAlert(!x ? "Couldn't reach the server. Try again." : x.error === "ai_busy" ? "The AI is working on your site. Try again when it's done." : x.error || "That didn't work. Try again.");
      const cur = E.page; await loadFiles();
      const go = op === "home" ? "index.html" : op === "duplicate" ? x.page : op === "delete" && cur === page ? "index.html" : cur;
      E.page = (E.files.pages || []).includes(go) ? go : "index.html"; $("pgSel").value = E.page; VIEW.set({ page: E.page }); E.load();
      if (window.bar && GS.me) { const m = $("barMid"); if (m) m._h = ""; bar(GS.me); }
      if (window.refreshPagesPanel) refreshPagesPanel();
      toast(op === "home" ? `“${name}” is now your home page.` : op === "duplicate" ? `Copy made: ${GS.pgName ? GS.pgName(x.page) : x.page}` : `“${name}” deleted.`);
    } finally { pageBusy = false; }
  }
  E.pageAction = pageAction;
  // rename a page straight from the Pages list (2026-11-10): the name is its address, so "About us" → /about-us;
  // the same move as Page settings → address (links on the site follow and the old address forwards to the new one)
  E.renamePage = async (page, name) => {
    const dir = page.includes("/") ? page.slice(0, page.lastIndexOf("/") + 1) : "";
    const slug = String(name || "").toLowerCase().normalize("NFKD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 60);
    if (!slug || page === "index.html") return false;
    if (dir + slug + ".html" === page) return true;
    await E.flush();
    const r2 = await wsApi("settings", jpost({ rename: { from: page, to: slug }, fast: true })).catch(() => null); const x = r2 ? await r2.json().catch(() => ({})) : {};
    if (!r2 || !r2.ok) { gsAlert(x.error === "ai_busy" ? "The AI is working on your site. Try again when it's done." : x.error || "Couldn't rename the page. Try again."); return false; }
    if (x.moved && E.page === page) { E.page = x.moved; VIEW.set({ page: E.page }); }
    await loadFiles(); E.load();
    if ($("barMid")) $("barMid")._h = ""; if (window.bar && GS.me) bar(GS.me);
    toast(x.moved ? `Renamed. The page is now at /${x.moved.replace(/\.html$/, "")}, and the old address forwards there.` : "Renamed.");
    return true;
  };
  // Add a page (2026-11-10: "Create page does nothing"): made at once with the site's header and footer and one empty
  // section, then opened; what they wrote for it goes to the fast AI for that section (it can also be filled by hand)
  E.newPage = async (name, nav, what) => {
    if (pageBusy) return; pageBusy = true;
    let x = null;
    try {
      await E.flush();
      const r = await wsApi("page", jpost({ op: "new", name, nav: !!nav, fast: true })).catch(() => null); x = r ? await r.json().catch(() => ({})) : null;
      if (!r || !r.ok || !x || !x.page) return gsAlert(!x ? "Couldn't reach the server. Try again." : x.error === "ai_busy" ? "The AI is working on your site. Try again when it's done." : x.error || "The page couldn't be made. Try again.");
      await loadFiles();
      E.page = x.page; $("pgSel").value = E.page; VIEW.set({ page: E.page }); E.load();
      if (window.bar && GS.me) { const m = $("barMid"); if (m) m._h = ""; bar(GS.me); }
      if (window.refreshPagesPanel) refreshPagesPanel();
    } finally { pageBusy = false; }
    await E.loaded();
    const sec = topSections().find(blankSec);
    if (!sec) return toast(`“${name}” page added.`);
    reveal(sec, "center"); E.select(sec);
    if (what) fastAi("new", sec, what, () => zoneSend(sec, `On the ${E.page.replace(/\.html$/, "")} page, the empty section data-gs-section="${sec.getAttribute("data-gs-section")}" is where the page's content goes: build it there (keep its data-gs-section name). It should show: ${what}. In this site's own style. Change nothing else.`));
    else toast(`“${name}” page added${nav ? " and linked in your menu" : ""}. Drop elements into it, or ask the AI to design it.`);
  };
  // open a page the server just made (a CMS collection's first item page, 2026-11-17): the page list first, then the page
  E.openPage = async (pg) => {
    await E.flush(); await loadFiles();
    if (!(E.files.pages || []).includes(pg)) return false;
    E.page = pg; $("pgSel").value = pg; VIEW.set({ page: pg }); E.load();
    if (window.bar && GS.me) { const m = $("barMid"); if (m) m._h = ""; bar(GS.me); }
    if (window.refreshPagesPanel) refreshPagesPanel();
    await E.loaded(); return true;
  };
  E.openSettings = openSettings;
  if ($("tSettings")) $("tSettings").onclick = () => openSettings();
  if ($("tGit")) $("tGit").onclick = () => openSettings("github");
  // theme switch at the bottom of the rail (2026-10-26): one click flips light ↔ dark; System stays in Settings → Appearance
  if ($("tLook") && window.gsTheme) {
    const SUN = '<circle cx="12" cy="12" r="4"/><path d="M12 2.5v2M12 19.5v2M21.5 12h-2M4.5 12h-2M18.7 5.3l-1.4 1.4M6.7 17.3l-1.4 1.4M18.7 18.7l-1.4-1.4M6.7 6.7L5.3 5.3"/>';
    const MOON = '<path d="M20 14.5A8 8 0 0 1 9.5 4a8 8 0 1 0 10.5 10.5z"/>';
    const draw = () => { const light = gsTheme.theme() === "light"; const b = $("tLook"); b.querySelector("svg").innerHTML = light ? MOON : SUN; b.querySelector("span").textContent = light ? "Dark" : "Light"; b.title = light ? "Switch to dark mode" : "Switch to light mode"; };
    $("tLook").onclick = () => { gsTheme.set(gsTheme.theme() === "light" ? "dark" : "light"); document.querySelectorAll('input[name="gsLook"]').forEach((r) => r.checked = r.value === gsTheme.pref()); document.querySelectorAll(".look-opt").forEach((o) => o.classList.toggle("on", o.querySelector("input").checked)); };
    addEventListener("gstheme", draw); draw();
  }

  // Own domain on Bilvo hosting: included in paid plans (2026-10-26, was $9/month per site; 2026-10-27: Standard 5, Pro 20, lifetime 5-50), Pro
  // unlimited, Free none. Add the DNS records, we do the rest.
  const CPY = `<svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M7.5 14.5C7.5 11.2002 7.5 9.55025 8.52513 8.52513C9.55025 7.5 11.2002 7.5 14.5 7.5C17.7998 7.5 19.4497 7.5 20.4749 8.52513C21.5 9.55025 21.5 11.2002 21.5 14.5C21.5 17.7998 21.5 19.4497 20.4749 20.4749C19.4497 21.5 17.7998 21.5 14.5 21.5C11.2002 21.5 9.55025 21.5 8.52513 20.4749C7.5 19.4497 7.5 17.7998 7.5 14.5Z" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="1.5"/><path d="M7.5 16.5C6.10355 16.5 5.40533 16.5 4.84402 16.3036C3.83866 15.9518 3.0482 15.1613 2.69641 14.156C2.5 13.5947 2.5 12.8964 2.5 11.5V9.5C2.5 6.20017 2.5 4.55025 3.52513 3.52513C4.55025 2.5 6.20017 2.5 9.5 2.5H11.5C12.8964 2.5 13.5947 2.5 14.156 2.69641C15.1613 3.0482 15.9518 3.83866 16.3036 4.84402C16.5 5.40533 16.5 6.10355 16.5 7.5" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="1.5"/></svg>`;
  const OKI = `<svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M5 14L8.5 17.5L19 6.5" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="1.5"/></svg>`;
  // under a live custom domain: the free address, when it was updated, and Change (shows the free address's box again)
  function domFree(free, ago_) {
    const h = (u) => esc(String(u || "").replace(/^https?:\/\//, "").replace(/\/$/, ""));
    return `<span class="gsh-free">Free address <a href="${href(free)}" target="_blank" rel="noopener">${h(free)}</a>${ago_ ? ` · updated ${ago_}` : ""} · <button type="button" class="lnk" data-chfree>Change</button></span>`;
  }
  function domSwap(root, url, free) {        // the box shows the domain (first time it's known on this open)
    const dw = root.querySelector(".ph-dom"), ad = root.querySelector(".ph-addr"), s2 = root.querySelector("#gsNameS"); if (!dw || !ad || !s2) return;
    if (url) { const a = dw.querySelector(".gsh-dom"); a.href = href(url); a.querySelector("b").textContent = String(url).replace(/^https?:\/\//, "").replace(/\/$/, ""); }
    dw.hidden = !url; ad.hidden = !!url;
    if (url && !s2.querySelector(".gsh-free")) { const at = s2.querySelector(".pv-at"); s2.innerHTML = domFree(free, at ? at.textContent.replace(/^·\s*updated\s*/, "") : ""); }
    const ch = s2.querySelector("[data-chfree]"); if (ch) ch.onclick = () => { ad.hidden = false; ch.remove(); const i = root.querySelector("#gsName"); if (i) i.focus(); };
  }
  // the site's own domain, when it is live: the address box shows it in place of the free address
  function domLive(x) { return x && x.enabled && x.live && x.url && x.domain && !/^(lapsed|checkout)$/.test(x.status || "") ? { site: (GS.ws && GS.ws.site) || "", url: x.url } : null; }
  async function domainBox(sn, root, redraw, pre) {         // pre: the answer Publish already has (drawn at once, no second fetch)
    const q = (s) => root.querySelector(s), box = q("#gsDom"); if (!box) return;
    const x = pre || await fetch(P + "/api/domain", { credentials: "same-origin", headers: { ...(window.siteHdr ? siteHdr() : {}) } }).then((r) => r.json()).catch(() => ({}));
    // remembered for the next open, so the domain leads at once (no flash of the free address first)
    domainBox.live = domLive(x);
    if (!x.enabled || !box.isConnected) {
      box.innerHTML = "";        // the Domain page shows "Your own domain" below (own hosts; Bilvo hosting coming soon)
      return;
    }
    const post = (url, body) => fetch(P + url, { credentials: "same-origin", ...jpost(body || {}), headers: { "X-GSW": "1", "Content-Type": "application/json", ...(window.siteHdr ? siteHdr() : {}) } })
      .catch(() => new Response(JSON.stringify({ error: NET }), { status: 503 }));
    const pay = async (dom, btn) => {
      btn.disabled = true; btn.innerHTML = `<span class="spin"></span> Connecting…`;
      const r = await post("/api/domain", { domain: dom }); const y = await r.json().catch(() => ({}));
      if (y.checkout) { location.href = y.checkout; return; }
      if (r.ok) { domainBox(sn, root, redraw); return; }
      const e = q("#domErr"); if (e) { e.textContent = y.error || "Something went wrong. Try again."; e.hidden = false; } btn.disabled = false; btn.textContent = "Connect domain";
      // another Bilvo account connected it first: the owner proves it's theirs with one TXT record, then connects again
      const c = y.claim; let cb = q("#domClaim"); if (cb) cb.remove();
      if (c && e) {
        e.insertAdjacentHTML("afterend", `<div class="dom-claim" id="domClaim"><table class="dom-t"><thead><tr><th>Type</th><th>Name</th><th>Value</th></tr></thead><tbody>
          <tr><td>${esc(c.type)}</td><td><code>${esc(c.name)}</code></td><td><span class="dom-v"><code>${esc(c.value)}</code><button class="dom-copy" data-copy="${esc(c.value)}" aria-label="Copy" data-tip="Copy">${CPY}</button></span></td></tr></tbody></table>
          <p class="dim small">It can take a few minutes to show up. Then click Connect domain again.</p></div>`);
        cb = q("#domClaim"); cb.querySelectorAll("[data-copy]").forEach((x) => x.onclick = () => { navigator.clipboard.writeText(x.dataset.copy); x.innerHTML = OKI; setTimeout(() => x.innerHTML = CPY, 1200); });
      }
    };
    // the site's links, sitemap and Google's canonical tags follow the address it lives at: published again when that changed
    const refresh = async (url) => {
      if (domainBox.busy || !sn.name) return; domainBox.busy = true;
      if (window.ensureOwner && !(await ensureOwner())) { domainBox.busy = false; return; }   // an imported site: proven theirs first
      const r = await post("/api/publish", { provider: "grayskills", name: sn.name }); domainBox.busy = false;
      if (r.ok && box.isConnected && url) { const s2 = q("#gsNameS"); if (s2) s2.innerHTML = `Live at <a href="${href(url)}" target="_blank" rel="noopener">${esc(String(url || "").replace(/^https:\/\//, ""))}</a>`; }
    };
    if (x.status === "lapsed") {          // stopped (plan ended or over its domains): say so, connect again or remove
      box.innerHTML = `<div class="dom">
        <div class="dom-h"><b>${esc(x.domain)}</b><span class="dom-pill wait">Stopped</span></div>
        <p class="dim small">${x.plan_needed ? "This domain stopped because custom domains come with paid plans. Your site is on its free address." : "This domain stopped. Your site is on its free address. Connect it again, or remove it."}</p>
        <div class="dom-a">${x.plan_needed ? `<a class="btn sm grad" href="${href(x.pricing)}" target="_blank" rel="noopener">See plans</a>` : `<button class="btn sm grad" id="domAgain">Connect again</button>`}<button class="lnk bad" id="domRm">Remove</button></div>
        <p class="err" id="domErr" hidden></p></div>`;
      const ag = q("#domAgain"); if (ag) ag.onclick = () => pay(x.domain, ag);
      q("#domRm").onclick = async () => {
        const r = await post("/api/domain/remove"); const y = await r.json().catch(() => ({}));
        if (!r.ok) { const e = q("#domErr"); if (e) { e.textContent = y.error || "Try again."; e.hidden = false; } return; }
        domainBox(sn, root, redraw);
      };
      if (x.needs_update) refresh(x.free_url);
      return;
    }
    if (!x.domain || x.status === "checkout") {
      box.innerHTML = `<div class="dom">
        <div class="dom-h"><b>Use your own domain</b><span class="dom-price">${esc(x.plan_needed || /standard/i.test(x.price || "") ? "Paid plans" : x.price)}</span></div>
        <p class="dim small">${x.plan_needed ? "Connect a domain you own, like yourbusiness.com. Custom domains come with paid plans." : x.published ? "Like yourbusiness.com. Your free address keeps working too." + (x.limit ? ` Your plan includes ${x.limit} custom domains (${x.used} in use).` : "") : "Publish above first (it's free), then connect a domain like yourbusiness.com."}</p>
        ${x.plan_needed ? `<div class="dom-f"><a class="btn sm grad" href="${href(x.pricing)}" target="_blank" rel="noopener">See plans</a></div>` : x.published ? `<div class="dom-f"><input id="domIn" placeholder="yourbusiness.com" value="${esc(x.domain || "")}" spellcheck="false" autocomplete="off" aria-label="Your domain"><button class="btn sm grad" id="domGo">Connect domain</button></div>` : ""}
        <p class="err" id="domErr" hidden></p></div>`;
      const go = q("#domGo"), inp = q("#domIn");
      if (go) { go.onclick = () => inp.value.trim() && pay(inp.value.trim(), go); inp.onkeydown = (e) => { if (e.key === "Enter") go.click(); }; }
      if (x.needs_update) refresh(x.free_url);            // a domain was removed (here or in Settings): links go back to the free address
      return;
    }
    if (sn.live) domSwap(root, domainBox.live ? x.url : "", sn.url);
    const pill = x.live ? `<span class="dom-pill on">● Live</span>` : `<span class="dom-pill wait">Waiting for DNS</span>`;
    const rows = (x.records || []).map((r) => `<tr><td>${esc(r.type)}</td><td><code>${esc(r.name)}</code></td>
        <td><span class="dom-v"><code>${esc(r.value)}</code><button class="dom-copy" data-copy="${esc(r.value)}" aria-label="Copy" data-tip="Copy">${CPY}</button></span></td>
        <td>${r.ok ? `<span class="ok">✓</span>` : `<span class="dim" title="${esc(r.why)}">…</span>`}</td></tr>`).join("");
    const why = (x.records || []).filter((r) => !r.ok && r.why).map((r) => `<li><b>${esc(r.host)}</b>: ${esc(r.why)}</li>`).join("");
    box.innerHTML = `<div class="dom">
      <div class="dom-h"><b>${x.url ? `<a href="${href(x.url)}" target="_blank" rel="noopener">${esc(x.domain)}</a>` : esc(x.domain)}</b>${pill}</div>
      ${x.status === "grace" ? `<p class="dom-warn">${x.why === "over" ? `Your plan includes ${x.limit} custom domains and you have ${x.used}. Remove one or choose a bigger plan before ${new Date(x.grace_ends * 1000).toLocaleDateString()}, or this one stops (your free address keeps working).` : x.plan ? `Custom domains come with paid plans. Choose a plan before ${new Date(x.grace_ends * 1000).toLocaleDateString()}, or the domain stops (your free address keeps working).` : `Your last payment didn't go through. Update your card from Stripe's email before ${new Date(x.grace_ends * 1000).toLocaleDateString()}, or the domain stops (your free address keeps working).`}</p>` : ""}
      ${x.live && !why ? `<p class="dim small">Your site is live on your domain. Secure (https) is set up for you.</p>` :
        `<p class="dim small">Add these records where you bought your domain (GoDaddy, Namecheap, Cloudflare…). We check every minute; it's usually live within an hour.</p>
      <table class="dom-t"><thead><tr><th>Type</th><th>Name</th><th>Value</th><th></th></tr></thead><tbody>${rows}</tbody></table>
      ${why ? `<ul class="dom-why">${why}</ul>` : ""}`}
      <div class="dom-a">${x.live && !why ? "" : `<button class="btn sm" id="domChk">Check now</button>`}<button class="lnk" id="domChg">Change domain</button><button class="lnk bad" id="domRm">Remove</button></div>
      <p class="err" id="domErr" hidden></p></div>`;
    box.querySelectorAll("[data-copy]").forEach((b) => b.onclick = () => { navigator.clipboard.writeText(b.dataset.copy); b.innerHTML = OKI; setTimeout(() => b.innerHTML = CPY, 1200); });
    const chk = q("#domChk"); if (chk) chk.onclick = () => { chk.innerHTML = `<span class="spin"></span> Checking…`; domainBox(sn, root, redraw); };
    q("#domChg").onclick = async () => {
      const v = await gsPrompt("Your site moves to the new domain. No extra charge.", { title: "Change domain", value: x.domain, yes: "Change" });
      if (v && v.trim() && v.trim() !== x.domain) pay(v.trim(), q("#domChg"));
    };
    q("#domRm").onclick = async () => {
      if (!(await gsConfirm("Your site stops opening on this domain and goes back to its free address.", { title: `Remove ${x.domain}?`, yes: "Remove domain", danger: true }))) return;
      // 2026-11-01: removing took ~20 s with nothing on screen. The button answers at once, the panel shows the free
      // address as soon as the domain is gone, and the site's links are updated in the background (busy: no second publish)
      const rm = q("#domRm"); rm.disabled = true; rm.innerHTML = `<span class="spin"></span> Removing…`;
      const r = await post("/api/domain/remove"); const y = await r.json().catch(() => ({}));
      if (!r.ok) { rm.disabled = false; rm.textContent = "Remove"; const e = q("#domErr"); if (e) { e.textContent = y.error || "Try again."; e.hidden = false; } return; }
      domainBox.live = null; delete PUBC[pubKeyOf()];
      if (window.ensureOwner && !(await ensureOwner())) { if (redraw) redraw(); return; }   // an imported site: proven theirs first
      domainBox.busy = true;
      const done = post("/api/publish", { provider: "grayskills", name: sn.name }).finally(() => { domainBox.busy = false; });
      if (redraw) redraw(); else domainBox(sn, root, redraw);
      toast(`${x.domain} removed. Updating your site's links…`);
      done.then((p) => toast(p.ok ? "Your site now uses its free address." : "Your site's links couldn't be updated. Press Update site."));
    };
    // the domain just went live: publish again so links, sitemap and Google's canonical tags use it
    if (x.needs_update && !domainBox.busy && sn.name) {
      domainBox.busy = true;
      if (window.ensureOwner && !(await ensureOwner())) { domainBox.busy = false; return; }   // an imported site: proven theirs first
      const r = await post("/api/publish", { provider: "grayskills", name: sn.name }); domainBox.busy = false;
      if (r.ok && box.isConnected) { const s2 = q("#gsNameS"); if (s2) { s2.innerHTML = domFree(sn.url, "just now"); domSwap(root, x.url, sn.url); } }
    }
    clearTimeout(domainBox.t);
    if (!x.live || why) domainBox.t = setTimeout(() => { if (box.isConnected && (!$("drawer").hidden || $("setWin"))) domainBox(sn, root, redraw); }, 30000);
  }
  // back from Stripe's payment page: open Publish on the domain
  if (new URLSearchParams(location.search).get("domain")) {
    history.replaceState(null, "", location.pathname + location.hash);
    const iv = setInterval(() => { if (GS.ws && document.body.classList.contains("mode-builder")) { clearInterval(iv); openPublish(); } }, 500);
    setTimeout(() => clearInterval(iv), 60000);
  }
  $("tPublish").onclick = () => openPublish();   // never the click event as "into"
  // a click anywhere outside the Publish panel closes it (2026-11-12) — on the page in the frame too. Not while a window
  // it opened is up (a confirm, the domain steps, a sign-in), nor a click on Publish itself (that one toggles it)
  E.pubOutside = (t) => {
    const d = $("drawer"); if (!d || d.hidden || $("drawerTitle").textContent !== "Publish") return;
    if (t && t.closest && (t.closest("#drawer, #tPublish, .dlg-wrap, .menu, .ctxmenu, .gsd, #toast, .toast") || !t.isConnected)) return;
    if (document.querySelector(".dlg-wrap")) return;
    $("drawerClose").click();
  };
  document.addEventListener("pointerdown", (e) => E.pubOutside(e.target), true);
  $("tPublish").addEventListener("pointerenter", () => E.pubWarm());   // the pointer on its way: the answer is ready by the click
  window.addEventListener("message", (e) => {
    if (!(e.origin === location.origin && e.source && e.source === GS.popup && e.data && e.data.gsw === "hosting" && e.data.provider !== "unsplash")) return;
    if ($("setWin") && E.setSec === "github" && e.data.provider === "github") {      // Backup: carry on right there
      if (e.data.ok === false) { gsAlert(e.data.message || "GitHub didn't connect. Try again."); return openSettings("github"); }
      toast("GitHub connected."); return E.ghAfterConnect ? E.ghAfterConnect() : openSettings("github");
    }
    else if ($("setWin") && ["hosting", "domain"].includes(E.setSec)) { const b = $("swBody"); if (b) openPublish(b, E.setSec); }
    // the Publish panel closes on a click outside it (2026-11-12), e.g. while the sign-in window was open: it opens again to show the result
    else openPublish();
  });
})();
