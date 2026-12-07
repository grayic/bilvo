// The view-only viewer (view.html, 2026-11-10): every page of a site, view only, with comments pinned on the page.
// Opened from a view link (/v/<token>, no sign-in) or by the owner / invited people (/review?site=…, also inside the
// builder as an overlay). The page itself is sealed (its own origin): vpin.js inside it draws the pins and picks spots.
(() => {
  const P = window.P || "", CFG = window.GSVIEW || {};
  const $ = (id) => document.getElementById(id);
  const esc = (s) => String(s ?? "").replace(/[&<>"'`]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;", "`": "&#96;" })[c]);
  const base = `${P}/vw/${encodeURIComponent(CFG.ref || "")}`;
  const store = { get(k) { try { return localStorage.getItem(k); } catch (e) { return null; } }, set(k, v) { try { localStorage.setItem(k, v); } catch (e) {} } };
  let vid = store.get("gsv_vid");
  if (!vid || !/^[0-9a-f]{32}$/.test(vid)) { vid = [...crypto.getRandomValues(new Uint8Array(16))].map((b) => b.toString(16).padStart(2, "0")).join(""); store.set("gsv_vid", vid); }
  const H = { "X-GSW": "1", "X-GS-Visitor": vid, "Content-Type": "application/json" };
  const frame = $("vFrame"), pop = $("vPop");
  const devOf = (t) => (t.anchor && t.anchor.dev) || "desktop";       // notes made before devices had their own: desktop
  const DEVN = { desktop: "desktop", tablet: "tablet", phone: "phone" };
  const S = { dev: "desktop", info: null, page: CFG.page || "index.html", threads: [], rights: { see: false, write: false, resolve: false }, placing: false, open: null, tab: "open", all: false, draft: null };
  if (CFG.embed) document.documentElement.classList.add("embed");
  if (CFG.mode === "public") {             // the viewer around the page: no save / print / view-source shortcuts either
    document.addEventListener("contextmenu", (e) => { if (!e.target.closest("input,textarea")) e.preventDefault(); });
    document.addEventListener("keydown", (e) => { if ((e.metaKey || e.ctrlKey) && ["s", "u", "p"].includes((e.key || "").toLowerCase())) e.preventDefault(); }, true);
  }

  let tT = null;
  const toast = (t) => { const x = $("vToast"); x.textContent = t; x.hidden = false; clearTimeout(tT); tT = setTimeout(() => (x.hidden = true), 3200); };
  const pgName = (p) => p === "index.html" ? "Home" : p.replace(/\.html?$/, "").split("/").map((x) => x.replace(/[-_]+/g, " ").replace(/^./, (c) => c.toUpperCase())).join(" › ");
  const initials = (n) => (String(n || "?").replace(/@.*/, "").replace(/[^a-z0-9]/gi, " ").trim().split(/\s+/).map((x) => x[0]).join("").slice(0, 2) || "?").toUpperCase();
  const ago = (t) => { const s = Date.now() / 1000 - t; return s < 60 ? "just now" : s < 3600 ? Math.floor(s / 60) + " min ago" : s < 86400 ? Math.floor(s / 3600) + " h ago" : new Date(t * 1000).toLocaleDateString(); };
  const XI = '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg>';
  // the page's scrollbar follows the viewer's theme (2026-11-10: "use dark scroll on dark mode"), like the editor's
  const theme = () => toFrame({ kind: "theme", dark: document.documentElement.dataset.theme !== "light" });
  const toFrame = (m) => { try { frame.contentWindow.postMessage(Object.assign({ gsw: "builder" }, m), "*"); } catch (e) {} };

  // ---------- pages ----------
  function go(page, push) {
    S.page = page; closePop();          // comment mode stays on across pages (the new page picks it up when it's ready)
    frame.src = `${base}/p/site/${page.split("/").map(encodeURIComponent).join("/")}`;
    $("vPage").value = page;
    if (push !== false) try { history.replaceState(null, "", "#" + encodeURIComponent(page)); } catch (e) {}
    drawList();
  }
  async function boot() {
    let r;
    try { r = await fetch(`${base}/api/info`, { headers: H, credentials: "same-origin" }); } catch (e) { r = null; }
    if (!r || !r.ok) { document.body.innerHTML = `<div style="margin:auto;text-align:center;color:var(--mut)"><h2 style="color:var(--fg)">This link isn't available</h2><p>The owner turned it off, or it was typed wrong.</p></div>`; return; }
    S.info = await r.json(); S.rights = S.info.rights || S.rights;
    $("vName").textContent = S.info.name || "Website"; document.title = (S.info.name || "Website") + " · View only";
    const pages = (S.info.pages || []).length ? S.info.pages : ["index.html"];
    $("vPage").innerHTML = pages.map((p) => `<option value="${esc(p)}">${esc(pgName(p))}</option>`).join("");
    const want = decodeURIComponent((location.hash || "").slice(1));
    if (pages.includes(want)) S.page = want; else if (!pages.includes(S.page)) S.page = pages[0];
    $("vClose").hidden = !CFG.embed;
    if (CFG.mode !== "public") $("vTag").hidden = true;
    S.dev = curDev();
    go(S.page, false);
    await loadComments();
    setInterval(loadComments, 20000);
  }
  $("vPage").onchange = (e) => go(e.target.value);
  document.querySelectorAll("[data-dev]").forEach((b) => b.onclick = () => {
    document.querySelectorAll("[data-dev]").forEach((x) => x.classList.toggle("on", x === b));
    $("vFrameBox").className = "vframe " + (b.dataset.dev === "desktop" ? "" : b.dataset.dev);
    S.btnDev = S.dev = b.dataset.dev; closePop(); counts(); drawList(); setTimeout(sendPins, 320);     // each screen size shows only its own notes
  });
  $("vClose").onclick = () => parent.postMessage({ gsw: "view", kind: "close" }, location.origin);

  // ---------- comments ----------
  async function loadComments() {
    try {
      const r = await fetch(`${base}/api/comments`, { headers: H, credentials: "same-origin" });
      if (!r.ok) return;
      const d = await r.json(); took(d);
    } catch (e) {}
  }
  function took(d) {
    S.threads = d.threads || []; S.rights = d.rights || S.rights;
    $("vComment").hidden = !S.rights.write; $("vComment").nextElementSibling.hidden = !S.rights.write;
    $("vList").hidden = !S.rights.see;
    $("vTray").hidden = !S.rights.write && !S.rights.see;
    if (CFG.place && !S.placedOnce && S.rights.write) { S.placedOnce = true; setPlacing(true); }      // opened from the builder's Comment button: ready to click a spot
    counts(); sendPins(); drawList();
    if (S.open && !S.threads.find((t) => t.id === S.open.id)) closePop();
    else if (S.open && !pop.hidden && !pop.querySelector("textarea:focus")) showThread(S.open.id, S.open.x, S.open.y, true);
  }
  function counts() {
    const open = S.threads.filter((t) => !t.resolved && devOf(t) === S.dev).length;
    $("vCount").textContent = open > 99 ? "99+" : open; $("vCount").hidden = !open; $("vList").classList.toggle("has", !!open);
    $("vList").dataset.tip = open ? `All comments · ${open} open` : "All comments";
    if (!S.rights.see) { $("vSide").hidden = true; }
  }
  function sendPins(fresh) {
    const draft = S.draft ? [{ id: "draft", anchor: S.draft, resolved: false, color: "#1e3bff", initials: "+", title: "Your new comment goes here", active: true, fresh: "draft", draft: true }] : [];
    toFrame({ kind: "pins", pins: draft.concat(S.threads.filter((t) => t.page === S.page && devOf(t) === S.dev).map((t) => ({ id: t.id, anchor: t.anchor, resolved: t.resolved,
      color: t.by.color, initials: initials(t.by.name), title: t.by.name + ": " + t.text.slice(0, 80), active: S.open && S.open.id === t.id, fresh: fresh === t.id }))) });
  }
  async function send(body) {
    const r = await fetch(`${base}/api/comments`, { method: "POST", headers: H, credentials: "same-origin", body: JSON.stringify(body) }).catch(() => null);
    const d = r ? await r.json().catch(() => ({})) : {};
    if (!r || !r.ok) { toast(d.error || "That didn't work. Check your connection and try again."); return null; }
    took(d); return d;
  }

  function setPlacing(on) {
    S.placing = !!on && S.rights.write;
    $("vComment").classList.toggle("on", S.placing);
    $("vStage").classList.toggle("placing", S.placing);
    $("vHint").hidden = !S.placing;
    $("vComment").dataset.tip = S.placing ? "Stop adding comments" : "Click a spot to comment";
    toFrame({ kind: "placing", on: S.placing });
  }
  $("vComment").onclick = () => { closePop(); setPlacing(!S.placing); };
  $("vHintX").onclick = () => setPlacing(false);

  // where a point in the page is on the screen
  const at = (x, y) => { const r = frame.getBoundingClientRect(); return { x: r.left + x, y: r.top + y }; };
  function place(x, y) {
    pop.hidden = false;
    const w = pop.offsetWidth, h = pop.offsetHeight;
    const st = $("vStage").getBoundingClientRect(), R = st.right - 12;      // stays over the page, never over the Comments panel
    let L = x + 14, T = y - 10;
    if (L + w > R) L = Math.max(st.left + 12, x - w - 14);
    if (T + h > innerHeight - 12) T = Math.max(66, innerHeight - h - 12);
    pop.style.left = L + "px"; pop.style.top = Math.max(66, T) + "px";
  }
  function closePop() { pop.hidden = true; pop.innerHTML = ""; const had = S.open || S.draft; S.open = null; S.draft = null; if (had) sendPins(); }
  // a visitor types their name once (kept in this browser); after that it's shown, with a way to change it
  const nameBox = () => CFG.mode !== "public" ? "" : store.get("gsv_name")
    ? `<div class="vp-note" id="vpAs">Commenting as <b>${esc(store.get("gsv_name"))}</b> · <button type="button" class="vp-link" id="vpChg">change</button></div>`
    : `<input class="vp-name" id="vpName" maxlength="40" placeholder="Your name" aria-label="Your name">`;
  pop.addEventListener("click", (e) => { if (e.target.id === "vpChg") { const a = $("vpAs"); a.outerHTML = `<input class="vp-name" id="vpName" maxlength="40" placeholder="Your name" aria-label="Your name" value="${esc(store.get("gsv_name") || "")}">`; $("vpName").focus(); } });
  const myName = () => { const n = $("vpName"); if (!n) return CFG.mode === "public" ? (store.get("gsv_name") || true) : true; const v = n.value.trim(); if (!v) { n.focus(); toast("Add your name so the owner knows who wrote."); return false; } store.set("gsv_name", v); return v; };

  // the screen size a note belongs to: the button that's on, or (where the buttons are hidden, on a phone) the width the
  // page really has, so a visitor on a phone never leaves "desktop" notes on the phone layout
  function curDev() {
    if (getComputedStyle(document.querySelector(".vb-dev")).display !== "none") return S.btnDev || "desktop";
    const w = frame.getBoundingClientRect().width;
    return w < 640 ? "phone" : w < 1024 ? "tablet" : "desktop";
  }
  const syncDev = () => { const d = curDev(); if (d !== S.dev) { S.dev = d; closePop(); counts(); drawList(); sendPins(); } };
  addEventListener("resize", syncDev);
  function compose(anchor, x, y, keep) {
    S.draft = anchor; S.open = null; sendPins();
    pop.innerHTML = `<div class="vp-head"><b>New comment</b><span class="sp"></span><button type="button" class="vb-x sm" id="vpCancelX" aria-label="Close">${XI}</button></div>
      <div class="vp-form">${nameBox()}<textarea class="vp-in" id="vpText" maxlength="2000" placeholder="Add a comment…" aria-label="Comment"></textarea>
      <div class="vp-row">${CFG.mode === "public" ? `<span class="vp-note">The site owner sees your name and comment.</span>` : ""}<span class="sp"></span><button type="button" class="vp-b" id="vpCancel">Cancel</button><button type="button" class="vp-b main" id="vpSend">Comment</button></div></div>`;
    const p = at(x, y); place(p.x, p.y);
    const ta = $("vpText"); if (keep) ta.value = keep;
    setTimeout(() => ((CFG.mode === "public" && !store.get("gsv_name")) ? $("vpName") : ta).focus(), 20);
    $("vpCancel").onclick = closePop; $("vpCancelX").onclick = closePop;
    const go_ = async () => {
      const name = myName(); if (!name) return;
      const text = ta.value.trim(); if (!text) return ta.focus();
      $("vpSend").disabled = true;
      const d = await send({ do: "add", page: S.page, anchor: Object.assign({}, anchor, { dev: S.dev }), text, name: typeof name === "string" ? name : undefined });
      if (!d) { $("vpSend").disabled = false; return; }
      const mine = d.threads[d.threads.length - 1];
      closePop(); if (mine) sendPins(mine.id);
      toast(S.placing ? "Comment added. Click another spot to add one more." : "Comment added.");
    };
    $("vpSend").onclick = go_;
    ta.onkeydown = (e) => { if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) { e.preventDefault(); go_(); } if (e.key === "Escape") { e.stopPropagation(); closePop(); } };
  }

  function showThread(id, x, y, keep) {
    const t = S.threads.find((z) => z.id === id); if (!t) return;
    const draft = keep && $("vpText") ? $("vpText").value : "";
    S.open = { id, x, y }; S.draft = null;
    const msg = (m, rid) => `<div class="vp-msg"><span class="av" style="background:${esc(m.by.color)}">${esc(initials(m.by.name))}</span><div>
      <div class="n">${esc(m.by.name)}<small>${m.by.guest ? "Guest · " : ""}${esc(ago(m.t))}</small>${(m.by.mine || S.info.kind === "owner") ? `<button type="button" data-del="${esc(rid || "")}" title="Delete">Delete</button>` : ""}</div>
      <p>${esc(m.text)}</p></div></div>`;
    const n = 1 + t.replies.length;
    pop.innerHTML = `<div class="vp-head"><b>${t.resolved ? "Resolved" : "Comment"}</b>${n > 1 ? `<span class="vp-note">${n} messages</span>` : ""}<span class="sp"></span>
        ${S.rights.resolve ? `<button type="button" class="vp-b" id="vpRes">${t.resolved ? "Reopen" : `<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg>Resolve`}</button>` : ""}<button type="button" class="vb-x sm" id="vpX" aria-label="Close">${XI}</button></div>
      <div class="vp-msgs">${msg(t, "")}${t.replies.map((r) => msg(r, r.id)).join("")}</div>
      ${S.rights.write ? `<div class="vp-form">${nameBox()}<textarea class="vp-in" id="vpText" maxlength="2000" placeholder="Reply…" aria-label="Reply"></textarea>
      <div class="vp-row"><span class="vp-note">⌘ Enter to send</span><span class="sp"></span><button type="button" class="vp-b main" id="vpSend">Reply</button></div></div>` : ""}`;
    if (draft && $("vpText")) $("vpText").value = draft;
    place(at(x, y).x, at(x, y).y);
    sendPins();
    $("vpX").onclick = closePop;
    if ($("vpRes")) $("vpRes").onclick = () => send({ do: t.resolved ? "reopen" : "resolve", id });
    pop.querySelectorAll("[data-del]").forEach((b) => b.onclick = async () => {
      if (b.dataset.armed !== "1") { b.dataset.armed = "1"; b.textContent = "Sure?"; setTimeout(() => { b.dataset.armed = ""; b.textContent = "Delete"; }, 3000); return; }
      await send(b.dataset.del ? { do: "delete", id, reply: b.dataset.del } : { do: "delete", id });
      if (!b.dataset.del) closePop();
    });
    const ta = $("vpText");
    if (ta) {
      const go_ = async () => {
        const name = myName(); if (!name) return;
        const text = ta.value.trim(); if (!text) return ta.focus();
        $("vpSend").disabled = true; ta.value = "";
        const d = await send({ do: "reply", id, text, name: typeof name === "string" ? name : undefined });
        if (!d) { ta.value = text; $("vpSend").disabled = false; return; }
        showThread(id, x, y);
      };
      $("vpSend").onclick = go_;
      ta.onkeydown = (e) => { if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) { e.preventDefault(); go_(); } if (e.key === "Escape") { e.stopPropagation(); closePop(); } };
    }
    const box = pop.querySelector(".vp-msgs"); box.scrollTop = box.scrollHeight;
  }

  addEventListener("message", (e) => {
    if (e.source !== frame.contentWindow || !e.data || e.data.gsw !== "site") return;
    const d = e.data;
    if (d.kind === "ready") { theme(); sendPins(); if (S.placing) toFrame({ kind: "placing", on: true }); }     // a page that loaded after comment mode was on
    // comment mode stays on until it's turned off (2026-11-10): a click on another spot while writing moves the new
    // comment there and keeps what was typed
    if (d.kind === "place" && S.placing) { const t = S.draft && $("vpText") ? $("vpText").value : ""; compose(d.anchor, +d.x || 0, +d.y || 0, t); }
    if (d.kind === "place-cancel" || (d.kind === "key" && d.key === "Escape")) { if (!pop.hidden) closePop(); else setPlacing(false); }
    if (d.kind === "pin") { if (S.open && S.open.id === d.id && !d.quiet) return closePop(); showThread(d.id, +d.x || 0, +d.y || 0); }
    if (d.kind === "link") {                   // a link in the site: its own pages open here, other sites in a new tab
      let u; try { u = new URL(d.href); } catch (x) { return; }
      const mine = `${location.origin}${base}/p/site/`;
      if (u.href.startsWith(mine)) {
        let pg = decodeURIComponent(u.href.slice(mine.length).split(/[?#]/)[0]) || "index.html";
        if (pg.endsWith("/")) pg += "index.html";
        if (!/\.html?$/.test(pg)) pg += ".html";
        if ((S.info.pages || []).includes(pg)) return go(pg);
        return toast("That page isn't part of this preview.");
      }
      if (/^https?:$/.test(u.protocol)) window.open(u.href, "_blank", "noopener,noreferrer");
    }
  });

  // ---------- the list ----------
  function drawList() {
    const L = $("vSList"); if (!L || $("vSide").hidden) return;
    const all = S.threads.filter((t) => (S.all || t.page === S.page) && devOf(t) === S.dev);
    $("vSideDev").textContent = "· " + DEVN[S.dev] + " view";
    const open = all.filter((t) => !t.resolved), done = all.filter((t) => t.resolved);
    $("vnOpen").textContent = open.length; $("vnDone").textContent = done.length;
    const list = (S.tab === "open" ? open : done).slice().sort((a, b) => b.t - a.t);
    if (!list.length) { L.innerHTML = `<div class="vs-empty">${S.tab === "open" ? `<b>No open comments${S.all ? "" : " on this page"} in ${DEVN[S.dev]} view</b>${S.rights.write ? "Click Comment, then click any spot on the page." : ""}` : "<b>Nothing resolved yet</b>Resolved comments show here."}</div>`; return; }
    L.innerHTML = list.map((t) => `<button type="button" class="vs-item${t.resolved ? " res" : ""}${S.open && S.open.id === t.id ? " on" : ""}" data-id="${esc(t.id)}">
      <span class="m"><span class="av" style="background:${esc(t.by.color)}">${esc(initials(t.by.name))}</span><b>${esc(t.by.name)}</b>${S.all ? `<span>· ${esc(pgName(t.page))}</span>` : ""}<span class="t">${esc(ago(t.t))}</span></span>
      <p>${esc(t.text)}</p>${t.replies.length ? `<small>${t.replies.length} ${t.replies.length === 1 ? "reply" : "replies"}</small>` : ""}</button>`).join("");
    L.querySelectorAll(".vs-item").forEach((b) => b.onclick = () => {
      const t = S.threads.find((z) => z.id === b.dataset.id); if (!t) return;
      const show = () => toFrame({ kind: "goto", id: t.id });
      if (t.page !== S.page) { go(t.page); frame.addEventListener("load", () => setTimeout(() => { sendPins(); show(); }, 300), { once: true }); }
      else show();
    });
  }
  const side = (on) => { $("vSide").hidden = !on; $("vList").classList.toggle("on", on); drawList(); setTimeout(sendPins, 50); };
  $("vList").onclick = () => side($("vSide").hidden);
  $("vSideX").onclick = () => side(false);
  document.querySelectorAll("[data-tab]").forEach((b) => b.onclick = () => { S.tab = b.dataset.tab; document.querySelectorAll("[data-tab]").forEach((x) => x.classList.toggle("on", x === b)); drawList(); });
  $("vAll").onchange = (e) => { S.all = e.target.checked; drawList(); };
  addEventListener("keydown", (e) => { if (e.key === "Escape") { if (!pop.hidden) closePop(); else if (S.placing) setPlacing(false); else if (CFG.embed) $("vClose").click(); } });
  addEventListener("resize", () => closePop());
  if (CFG.openList) side(true);
  boot();
})();
