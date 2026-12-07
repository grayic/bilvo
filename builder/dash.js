// The dashboard: every site of this customer, newest first. Open one to build or edit it, start a new one,
// rename, visit or delete. Small live previews come from the workspace (/p/thumb/<site>/).
(function () {
  const D = window.Dash = { list: null, q: "", sort: "edited", filter: "all", waking: false };
  const ago = (t) => {
    if (!t) return "";
    const s = Math.max(0, Date.now() / 1000 - t), m = s / 60, h = m / 60, d = h / 24;
    return s < 60 ? "just now" : m < 60 ? `${Math.round(m)} min ago` : h < 24 ? `${Math.round(h)} hour${Math.round(h) === 1 ? "" : "s"} ago`
      : d < 30 ? `${Math.round(d)} day${Math.round(d) === 1 ? "" : "s"} ago` : new Date(t * 1000).toLocaleDateString();
  };
  const IC = {
    plus: '<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M12.001 5.00003V19.002" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="1.5"/><path d="M19.002 12.002L4.99998 12.002" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="1.5"/></svg>',
    more: '<svg viewBox="0 0 24 24" width="18" height="18" fill="currentColor"><path d="M6.00449 12.5V12M18.0045 12.5V12M12.0045 12.5V12M7.00449 12.5C7.00449 11.9477 6.55677 11.5 6.00449 11.5C5.4522 11.5 5.00449 11.9477 5.00449 12.5C5.00449 13.0523 5.4522 13.5 6.00449 13.5C6.55677 13.5 7.00449 13.0523 7.00449 12.5ZM19.0045 12.5C19.0045 11.9477 18.5568 11.5 18.0045 11.5C17.4522 11.5 17.0045 11.9477 17.0045 12.5C17.0045 13.0523 17.4522 13.5 18.0045 13.5C18.5568 13.5 19.0045 13.0523 19.0045 12.5ZM13.0045 12.5C13.0045 11.9477 12.5568 11.5 12.0045 11.5C11.4522 11.5 11.0045 11.9477 11.0045 12.5C11.0045 13.0523 11.4522 13.5 12.0045 13.5C12.5568 13.5 13.0045 13.0523 13.0045 12.5Z" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="1.5"/></svg>',
    search: '<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M17 17L21 21" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="1.5"/><path d="M19 11C19 6.58172 15.4183 3 11 3C6.58172 3 3 6.58172 3 11C3 15.4183 6.58172 19 11 19C15.4183 19 19 15.4183 19 11Z" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="1.5"/></svg>',
    globe: '<svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="12" cy="12" r="10" stroke="currentColor" stroke-width="1.5"/><path d="M8 12C8 18 12 22 12 22C12 22 16 18 16 12C16 6 12 2 12 2C12 2 8 6 8 12Z" stroke="currentColor" stroke-linejoin="round" stroke-width="1.5"/><path d="M21 15H3" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="1.5"/><path d="M21 9H3" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="1.5"/></svg>',
    arrow: '<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M18.5 12L4.99997 12" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="1.5"/><path d="M13 18C13 18 19 13.5811 19 12C19 10.4188 13 6 13 6" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="1.5"/></svg>',
  };
  const STATE = {
    ready: (s) => s.url ? ["live", "Live"] : ["", "Draft"],          // one word (grey, not the green "ready" dot) for "not published" (UX review 2026-11-16)
    building: (s) => ["work", s.progress ? `Building · ${s.progress}%` : "Building"],
    working: () => ["work", "AI is working"],
    starting: () => ["wait", "Waiting to start"],
    waiting: () => ["wait", "Waiting for your reply"],
    stopped: () => ["", "Build stopped"],
  };

  async function load() {
    const r = await api("/api/sites");
    if (!r.ok) return;
    D.list = r.d;
    // an asleep workspace lists its sites and shows their previews from the saved copies: it never wakes just for this list
    // (2026-10-23); opening a site, renaming or deleting one wakes it
  }

  const okSite = (id) => typeof id === "string" && /^[0-9a-f]{8}$/.test(id);   // site ids are 8 hex; anything else isn't ours
  // the preview (2026-10-24: "previews are taking too long to load"): one small picture of the home page that the
  // workspace makes and keeps (_thumb.webp), in a little browser frame. The monogram shows until it arrives, or if there's none.
  const host = (s) => s.url ? s.url.replace(/^https?:\/\//, "").replace(/\/$/, "") : (s.name || "your-site").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") + ".site";
  function shot(s, d, big) {
    const mono = `<span class="dmono">${esc((s.name || "?").trim()[0] || "?").toUpperCase()}</span>`;
    const building = s.state === "building" || s.state === "starting";
    const img = (d.running || d.saved) && s.has_index && !building
      ? `<img src="${esc(d.pbase || d.base)}/p/thumb/${esc(s.id)}/_thumb.webp?v=${Math.round(s.edited || 0)}" alt="" loading="${big ? "eager" : "lazy"}" decoding="async">` : "";
    return `<div class="dshot${img ? "" : " none"}${building ? " is-building" : ""}">
      <div class="dpic">${mono}${img}${building ? `<span class="dprog"><i style="width:${Math.max(6, Math.min(100, s.progress || 8))}%"></i></span>` : ""}</div></div>`;
  }
  function card(s, d) {
    if (!okSite(s.id)) return "";
    const [cls, label] = (STATE[s.state] || STATE.starting)(s);
    const thumb = shot(s, d);
    const live = s.url ? `<a class="dlive" href="${esc(s.url)}" target="_blank" rel="noopener">${IC.globe}<span>${esc(s.url.replace(/^https:\/\//, ""))}</span></a>`
      : `<span class="dlive off">Not published yet</span>`;
    return `<article class="dcard${s.open ? " is-open" : ""}" data-id="${esc(s.id)}">
      <button class="dthumb" data-open="${esc(s.id)}" aria-label="Open ${esc(s.name)}">${thumb}
        <span class="dstate ${cls}"><i></i>${esc(label)}</span><span class="dgo">Open ${IC.arrow}</span></button>
      <div class="dmeta">
        <div class="dname"><b title="${esc(s.name)}">${esc(s.name)}</b><button class="dmore" data-more="${esc(s.id)}" aria-label="More">${IC.more}</button></div>
        <p>${s.edited ? "Edited " + ago(s.edited) : "New"}${s.pages ? ` · ${s.pages} page${s.pages === 1 ? "" : "s"}` : ""}</p>
        ${live}
      </div></article>`;
  }

  function draw() {
    const box = $("vDash"); if (!box || box.hidden || !D.list) return;
    const d = D.list, q = D.q.trim().toLowerCase();
    let sites = d.sites.filter((s) => !q || (s.name + " " + (s.prompt || "") + " " + (s.url || "")).toLowerCase().includes(q));
    const nLive = d.sites.filter((s) => s.url).length, nDraft = d.sites.length - nLive;
    if (D.filter === "live") sites = sites.filter((s) => s.url); else if (D.filter === "draft") sites = sites.filter((s) => !s.url);
    document.querySelectorAll("[data-filter]").forEach((b) => { b.classList.toggle("on", b.dataset.filter === D.filter); const n = b.querySelector("i"); if (n) n.textContent = { all: d.sites.length, live: nLive, draft: nDraft }[b.dataset.filter]; });
    sites = D.sort === "name" ? sites.sort((a, b) => a.name.localeCompare(b.name)) : sites.sort((a, b) => (b.edited || 0) - (a.edited || 0));
    const aiSite = d.ai_site || (d.sites.find((s) => s.open) || {}).id;      // the site the AI works in (may differ from the one on screen)
    const busy = d.sites.find((s) => s.id === aiSite && (s.state === "working" || s.state === "building"));
    const live = d.sites.filter((s) => s.url).length;
    $("dashSub").textContent = `${d.sites.length} site${d.sites.length === 1 ? "" : "s"}${live ? ` · ${live} live` : ""}`;
    const note = $("dashNote");
    note.hidden = !busy;
    // other sites open and edit by hand meanwhile; what is asked of the AI for them runs after (2026-10-23)
    if (busy) note.innerHTML = `<span class="spin"></span><span>Your AI is ${busy.state === "building" ? "building" : "working on"} <b>${esc(busy.name || "your new site")}</b>. You can still open and edit your other sites.</span><button class="btn sm" data-open="${esc(busy.id)}">Watch it</button>`;
    // "continue where you left off": the latest site, large, when nothing is searched or filtered
    // 2026-11-13: "We don't want one featured card. All cards should be same." — the latest site is the first card
    const recent = null;
    const rs = recent ? (STATE[recent.state] || STATE.starting)(recent) : null;
    const hero = recent ? `<article class="dhero" data-id="${esc(recent.id)}"><button class="dhero-pic" data-open="${esc(recent.id)}" aria-label="Open ${esc(recent.name)}">${shot(recent, d, true)}</button>
        <div class="dhero-t"><p class="eyebrow">Continue where you left off</p><h2 title="${esc(recent.name)}">${esc(recent.name)}</h2>
          <p class="dhero-m"><span class="dstate ${rs[0]}"><i></i>${esc(rs[1])}</span><span>${recent.edited ? "Edited " + ago(recent.edited) : "New"}</span>${recent.pages ? `<span>${recent.pages} page${recent.pages === 1 ? "" : "s"}</span>` : ""}</p>
          ${recent.url ? `<a class="dlive" href="${esc(recent.url)}" target="_blank" rel="noopener">${IC.globe}<span>${esc(recent.url.replace(/^https:\/\//, ""))}</span></a>` : `<span class="dlive off">Not published yet</span>`}
          <div class="dhero-a"><button class="btn grad" data-open="${esc(recent.id)}">Open in builder ${IC.arrow}</button><button class="dmore" data-more="${esc(recent.id)}" aria-label="More">${IC.more}</button></div></div></article>` : "";
    const rest = recent ? sites.slice(1) : sites;
    const html = `<button class="dcard dnew" id="dashNew2"><span class="dplus">${IC.plus}</span><b>New site</b><span>Describe a business, Bilvo builds it</span></button>` +
      (rest.length ? rest.map((s) => card(s, d)).join("") : q ? `<p class="dempty">No site matches "${esc(D.q)}".</p>` : D.filter !== "all" ? `<p class="dempty">No ${D.filter === "live" ? "live" : "draft"} sites yet.</p>` : "");
    const hb = $("dashHero"); if (hb && hb._h !== hero) { hb.innerHTML = hero; hb._h = hero; hb.hidden = !hero; }
    const grid = $("dashGrid");
    if (grid._h !== html) { grid.innerHTML = html; grid._h = html; }
    // a preview shows once its picture has loaded (no inline handlers: the page's CSP), else the monogram stays
    document.querySelectorAll("#vDash .dpic img:not([data-w])").forEach((im) => {
      im.dataset.w = "1"; const box = im.closest(".dshot");
      const ok = () => box.classList.add("in"), bad = () => box.classList.add("none");
      if (im.complete) (im.naturalWidth ? ok() : bad()); else { im.addEventListener("load", ok, { once: true }); im.addEventListener("error", bad, { once: true }); }
    });
  }


  async function open(id) {
    if (!okSite(id)) return;
    if (id !== GS.site && window.gsSavesFirst) await gsSavesFirst();      // the page saves still on their way land first
    const s = D.list && D.list.sites.find((x) => x.id === id);
    if (s && !s.open) {
      const b = document.querySelector(`.dcard[data-id="${CSS.escape(id)}"] .dgo`); if (b) b.innerHTML = `<span class="spin"></span> Opening`;
      const r = await api("/api/sites/open", jpost({ id }));
      if (!r.ok) {
        if (b) b.innerHTML = `Open ${IC.arrow}`;
        return toast(r.d.error === "ai_busy" ? "Your AI is still working on another site. Open it when it's done, or stop it from its chat." : "Couldn't open that site. Please try again.");
      }
    }
    if (window.setTabSite) setTabSite(id);                     // this tab keeps this site, whatever other tabs open
    GS.blankAt = 0;                                            // (Start from scratch's "no AI card" is only for the site it made)
    if (window.Editor && Editor.home) Editor.home();            // a site always opens on Home, even the one you had open
    go("#/site");
  }

  function menu(btn, id) {
    closeMenu();
    const s = D.list.sites.find((x) => x.id === id); if (!s) return;
    const m = document.createElement("div"); m.className = "menu dmenu"; m.id = "dMenu";
    m.innerHTML = `<button data-a="open">Open</button>${s.url ? `<a href="${esc(s.url)}" target="_blank" rel="noopener">Visit live site</a>` : ""}<button data-a="share">Share</button><button data-a="rename">Rename</button><button data-a="duplicate">Duplicate</button><hr><button data-a="delete" class="danger">Delete site</button>`;
    document.body.appendChild(m);
    const r = btn.getBoundingClientRect();
    // the last row (2026-12-06: "I cannot see the full menu"): no room below → it opens above the button, always on screen
    const h = m.offsetHeight, below = window.innerHeight - r.bottom - 6;
    m.style.top = (h <= below - 8 || r.top - 6 - h < 8 ? Math.max(8, Math.min(r.bottom + 6, window.innerHeight - h - 8)) : r.top - 6 - h) + "px"; m.style.left = Math.min(r.right - 180, window.innerWidth - 196) + "px";
    m.querySelectorAll("[data-a]").forEach((b) => b.onclick = () => { closeMenu(); ({ open: () => open(id), share: () => share(id), rename: () => rename(id), duplicate: () => dup(id), delete: () => del(id) })[b.dataset.a](); });
  }
  const closeMenu = () => { const m = $("dMenu"); if (m) m.remove(); };
  // Share from the card's menu (2026-11-13): the builder's own Share window, for this site (it works on any site you own)
  function share(id) {
    if (!window.Collab || !Collab.openShare) return;
    Collab.openShare(id);
  }
  document.addEventListener("pointerdown", (e) => { if (!e.target.closest("#dMenu") && !e.target.closest("[data-more]")) closeMenu(); });
  // the menu sits where its "…" button was: a scroll anywhere (the page or the list) or a resize closes it (2026-11-08:
  // "this bar is floating when it's opened and I scroll the page")
  window.addEventListener("scroll", closeMenu, { capture: true, passive: true });
  window.addEventListener("resize", closeMenu, { passive: true });

  function rename(id) {
    const el = document.querySelector(`.dcard[data-id="${id}"] .dname b`) || document.querySelector(`.dhero[data-id="${id}"] h2`); if (!el) return;
    const s = D.list.sites.find((x) => x.id === id);
    const inp = document.createElement("input"); inp.className = "drename"; inp.value = s.name; inp.maxLength = 60;
    el.replaceWith(inp); inp.focus(); inp.select();
    let done = false;
    const finish = async (save) => {
      if (done) return; done = true;
      const v = inp.value.trim();
      if (save && v && v !== s.name) {
        const r = await api("/api/sites/rename", jpost({ id, name: v }));
        if (r.ok) s.name = v; else toast(r.d && r.d.error === "ai_busy" ? "Your AI is working on this site. Rename it when it's done." : "Couldn't rename that site. Please try again.");
      }
      $("dashGrid")._h = ""; if ($("dashHero")) $("dashHero")._h = ""; draw();
    };
    inp.onkeydown = (e) => { if (e.key === "Enter") finish(true); if (e.key === "Escape") finish(false); };
    inp.onblur = () => finish(true);
  }

  // Duplicate (2026-11-08): a copy of the whole site — pages, photos, styles, CMS, settings — as a new draft
  // ("<name> copy"), without the chat, the live address or the domain
  let dupping = false;
  async function dup(id) {
    const s = D.list.sites.find((x) => x.id === id); if (!s || dupping) return;
    dupping = true; toast(`Copying "${s.name}"…`);
    try {
      const r = await api("/api/sites/duplicate", jpost({ id }));
      if (!r.ok) {
        const e = (r.d && r.d.error) || "";
        if (e === "plan_limit" && r.d.limit === "projects" && window.gsUpgrade) return void gsUpgrade(r.d.message, { plan: r.d.next_plan });
        return toast(e === "ai_busy" ? "Your AI is working on this site. Duplicate it when it's done."
          : e === "updating" ? "Bilvo has an update for your workspace. It installs once your AI finishes what it's doing, then you can duplicate."
          : e === "not_ready" ? "This site isn't finished yet. Duplicate it once it's built."
          : e === "plan_limit" ? (r.d.message || "Your plan's websites are used up.")
          : "Couldn't duplicate that site. Please try again.");
      }
      await load(); $("dashGrid")._h = ""; if ($("dashHero")) $("dashHero")._h = ""; draw();
      toast(`Made "${r.d.name || s.name + " copy"}". It's a draft until you publish it.`);
    } finally { dupping = false; }
  }

  async function del(id) {
    const s = D.list.sites.find((x) => x.id === id); if (!s) return;
    const ok = await confirmBox(`Delete "${s.name}"?`, `Its pages, photos and chat are removed for good${s.url ? `, and ${s.url.replace(/^https:\/\//, "")} goes offline` : ""}. This can't be undone.`, "Delete site");
    if (!ok) return;
    const r = await api("/api/sites/delete", jpost({ id }));
    if (!r.ok) return toast(r.d.error === "ai_busy" ? "Your AI is working on this site. Stop it first, then delete." : "Couldn't delete that site. Please try again.");
    await load(); $("dashGrid")._h = ""; draw(); toast(`"${s.name}" deleted.`);
  }

  function confirmBox(title, text, yes) {
    return new Promise((done) => {
      const w = document.createElement("div"); w.className = "dlg-wrap";
      w.innerHTML = `<div class="dlg" role="dialog" aria-modal="true"><h3>${esc(title)}</h3><p>${esc(text)}</p>
        <div class="dlg-acts"><button class="btn sm" data-n>Cancel</button><button class="btn sm danger" data-y>${esc(yes)}</button></div></div>`;
      document.body.appendChild(w);
      const end = (v) => { w.remove(); done(v); };
      w.querySelector("[data-n]").onclick = () => end(false); w.querySelector("[data-y]").onclick = () => end(true);
      w.onclick = (e) => { if (e.target === w) end(false); };
      w.querySelector("[data-n]").focus();
    });
  }
  function toast(t) {
    if (window.gsToast) return gsToast(t);
    let el = $("dToast"); if (!el) { el = document.createElement("div"); el.id = "dToast"; el.className = "dtoast"; document.body.appendChild(el); }
    el.textContent = t; el.classList.add("on"); clearTimeout(el._t); el._t = setTimeout(() => el.classList.remove("on"), 3800);
  }

  const greet = () => { const h = new Date().getHours(); return h < 5 ? "Good evening" : h < 12 ? "Good morning" : h < 18 ? "Good afternoon" : "Good evening"; };
  D.show = async (m) => {
    const first = !D.list;
    // a first name only when the email clearly starts with one ("sara.k@…" → Sara); "j.doe42" or "info@" gets no name
    // (2026-10-27: "Good afternoon, F")
    const w = m && m.email ? m.email.split("@")[0].split(/[._+-]/)[0] : "";
    const nm = /^[a-z]{3,14}$/i.test(w) && !/^(info|hello|hi|admin|contact|mail|team|office|sales|support|me|test|user|web|the)$/i.test(w) ? w[0].toUpperCase() + w.slice(1).toLowerCase() : "";
    $("dashHello").textContent = greet() + (nm ? ", " + nm : "");
    if (first) { $("dashGrid").innerHTML = `<div class="dcard dskel"></div>`.repeat(3); $("dashGrid")._h = ""; if ($("dashHero")) { $("dashHero").hidden = true; $("dashHero")._h = ""; } }
    await load(); draw();
  };
  D.reset = () => { D.list = null; };
  D.load = load; D.open = open;          // the site switcher in the top bar (app.js siteMenu)

  $("dashQ").oninput = () => { D.q = $("dashQ").value; draw(); };
  document.querySelectorAll("[data-filter]").forEach((b) => b.onclick = () => { D.filter = b.dataset.filter; draw(); });
  document.querySelectorAll("[data-sort]").forEach((b) => b.onclick = () => {
    D.sort = b.dataset.sort; document.querySelectorAll("[data-sort]").forEach((x) => x.classList.toggle("on", x === b)); draw();
  });
  $("vDash").addEventListener("click", (e) => {
    const o = e.target.closest("[data-open]"); if (o) return open(o.dataset.open);
    const mo = e.target.closest("[data-more]"); if (mo) { e.stopPropagation(); return menu(mo, mo.dataset.more); }
    if (e.target.closest("#dashNew, #dashNew2")) go("#/new");
  });
})();
