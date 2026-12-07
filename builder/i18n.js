// Languages (plan: an internal plan). A language picker next to the device switcher.
// The main language is the site itself; another language is a word list kept by the workspace (gsi18n.py). Picking one
// shows that language's page in the canvas: click any text and type. Layout changes are made in the main language.
// Nothing here ever saves a page file: language words go to POST settings {i18n: {op: "set"}}.
(function () {
  const $ = (id) => document.getElementById(id);
  const esc = (s) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
  const P = window.P || "";
  const call = (q, opts) => fetch(`${P}/w/${GS.ws.id}/api/settings${q || ""}`, { credentials: "same-origin", ...(opts || {}),
    headers: { "X-GSW": "1", "Content-Type": "application/json", ...(window.siteHdr ? siteHdr() : {}), ...((opts || {}).headers || {}) } });
  const post = async (body) => {
    let r; try { r = await call("", { method: "POST", body: JSON.stringify({ i18n: body }) }); } catch (e) { return { ok: false, d: { error: "Couldn't reach the server. Try again." } }; }
    const d = await r.json().catch(() => ({}));
    if (r.status === 409 && !d.job && /busy|ai|build|other_tab/i.test(JSON.stringify(d))) d.error = d.error === "other_tab" ? "This site is open in another tab. Edit it there." : "Bilvo AI is working on this site right now. Try again when it's done.";
    if ((r.status === 403 || r.status === 404) && !d.error) d.error = "Only the site's owner can change its languages.";
    return { ok: r.ok, d }; };
  const toast = (m, k) => window.gsToast ? gsToast(m, k) : window.toast && toast(m);
  const I = window.I18N = { lang: "", st: null, max: null };
  const stripPh = (s) => String(s || "").replace(/<\/?\d{1,3}\/?>/g, "").replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">");

  // ---------------------------------------------------------------- the plan's number of extra languages per site
  // 2026-11-11: Starter 1, Pro 3, Ultra unlimited. Free 0. Paid without a Starter/Pro/Ultra plan: 1 (for now).
  // The workspace checks this number too; the server-side check comes with the next gateway release (plan §3.17 #2).
  async function planMax() {
    if (I.max != null) return I.max;
    // the server's number (2026-11-14: Free = 1 language per site; paid plans unlimited)
    const me_ = window.GS && GS.me;
    if (me_ && typeof me_.lang_max === "number") { I.max = me_.lang_max; I.planName = me_.lang_max ? "current" : "Free"; return I.max; }
    let d = {}; try { const r = await fetch(`${P}/api/settings`, { credentials: "same-origin", headers: { "X-GSW": "1" } }); d = await r.json(); } catch (e) {}
    const t = (((d.ai || {}).bilvo_ai || {}).tier || "").toLowerCase(), plan = String((d.account || {}).plan || "").toLowerCase();
    const h = ((d.hosting_use || {}).tier || "").toLowerCase();
    const pick = (s) => /ultra|\bpro\b|starter/.test(s) ? 50 : null;      // unlimited on every paid plan since 2026-11-12
    I.max = pick(t) ?? pick(plan) ?? (h === "free" || !h ? 0 : 50);
    const nm = (s) => /ultra/.test(s) ? "Ultra" : /\bpro\b/.test(s) ? "Pro" : /starter/.test(s) ? "Starter" : null;
    I.planName = nm(t) || nm(plan) || (h === "free" || !h ? "Free" : "current");
    return I.max;
  }

  // ---------------------------------------------------------------- state
  async function load() {
    try {
      const r = await call("?i18n=1");
      if (r.status === 403 || r.status === 404) { const w = $("tLang"); if (w) w.hidden = true; closeSide(); return null; }   // a shared site's guest: owner only
      if (!r.ok) return null; I.st = await r.json(); if ($("tLang")) $("tLang").hidden = false;
    } catch (e) { return null; }
    if (I.lang && !(I.st.languages || []).some((x) => x.code === I.lang)) I.lang = "";
    draw(); if ($("i18nSide") && !load.inSide) { load.inSide = true; try { await side(); } finally { load.inSide = false; } } return I.st;
  }
  I.opened = () => { I.lang = ""; I.st = null; closePanel(); closeMenu(); closeSide(); clearInterval(poll); setTimeout(load, 300); };
  I.active = () => !!I.lang && window.Editor && Editor.mode === "edit" && !Editor.live;
  I.prefix = () => { const x = ((I.st || {}).languages || []).find((y) => y.code === I.lang); return x ? (x.path || x.code) : ""; };
  I.src = (page, edit) => `${GS.ws.base}/p/site/${encodeURI(I.prefix() + "/" + page)}?v=${Date.now()}${edit ? "&edit=1" : ""}`;
  const name = (c) => { const a = ((I.st || {}).all || []).find((x) => x.code === c); return a ? a.own : c; };

  // ---------------------------------------------------------------- the picker
  function ensure() {                          // no box in the top bar (2026-11-11): the rail's Language button is the way in
    css(); railBtn();
  }
  // the left tools rail (2026-11-11: "put Multi-lingual on the left menu"): Languages, right under SEO
  function railBtn() {
    if ($("tLang") || !$("rail")) return;
    const b = document.createElement("button"); b.type = "button"; b.className = "tool"; b.id = "tLang";
    b.title = "Languages: your site in other languages"; b.innerHTML = `<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.5" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3c2.5 2.6 3.8 5.6 3.8 9s-1.3 6.4-3.8 9c-2.5-2.6-3.8-5.6-3.8-9S9.5 5.6 12 3Z"/></svg><span>Language</span>`;
    const seo = $("tSeo"); if (seo) seo.before(b); else { const after = $("tBlocks") || $("tMenu"); if (after) after.after(b); else $("rail").appendChild(b); }   // Layer, Pages, CMS, Styles, Menu, Blocks, Language, SEO, Settings (2026-11-13)
    b.onclick = () => $("i18nSide") ? closeSide() : side();
    $("rail").addEventListener("click", (e) => { const x = e.target.closest && e.target.closest(".tool"); if (x && x.id !== "tLang") closeSide(); });
  }

  // ---------------------------------------------------------------- the Languages panel (from the rail)
  // inside the left panel's column, like the builder's other left tools (2026-11-11), a little narrower than it
  function place() {
    const s = $("i18nSide"); if (!s) return;
    const col = $("chat"), r = col && col.offsetWidth ? col.getBoundingClientRect() : null, rail = $("rail") ? $("rail").getBoundingClientRect() : { right: 64, top: 56 };
    const sr = $("stage") ? $("stage").getBoundingClientRect() : null;
    // a panel of its own (2026-11-14: "For Language, we need a dedicated panel so that it doesn't look messy"): it takes
    // the whole left column, like Pages or CMS, so the layers never show under it
    if (r) {
      s.classList.add("i18n-full");
      Object.assign(s.style, { left: r.left + "px", top: r.top + "px", width: r.width + "px", height: r.height + "px", maxHeight: "", background: getComputedStyle(col).backgroundColor || "" });
      const stg0 = $("stage");                    // the page never sits under the panel
      if (stg0) { stg0.style.paddingLeft = ""; const base = parseFloat(getComputedStyle(stg0).paddingLeft) || 0, need = r.left + r.width + 16 - stg0.getBoundingClientRect().left; if (need > base) stg0.style.paddingLeft = need + "px"; }
      return placeBanner();
    }
    s.classList.remove("i18n-full"); s.style.height = ""; s.style.background = "";
    const left = rail.right + 10, top = (sr ? sr.top : 56) + 10, w = 280;
    Object.assign(s.style, { left: left + "px", top: top + "px", width: w + "px", maxHeight: `calc(100vh - ${top + 12}px)` });
    // the page never sits under the panel: the canvas makes room while it's open (2026-11-11: "overlapping")
    const stg = $("stage");
    if (stg) {
      stg.style.paddingLeft = ""; const base = parseFloat(getComputedStyle(stg).paddingLeft) || 0, sl = stg.getBoundingClientRect().left;
      const need = left + w + 16 - sl; if (need > base) stg.style.paddingLeft = need + "px";
    }
    placeBanner();
  }
  addEventListener("resize", place);
  // the left column folded or resized while Language is open: the panel follows it (never left covering the page)
  if (window.ResizeObserver) { let ro = null; const hook = () => { const c = $("chat"); if (!c || ro) return; ro = new ResizeObserver(() => { if ($("i18nSide")) place(); }); ro.observe(c); }; hook(); addEventListener("load", hook); }
  function closeSide() { const s = $("i18nSide"); if (s) s.remove(); document.body.classList.remove("i18n-side-on"); if ($("stage")) $("stage").style.paddingLeft = ""; placeBanner(); const b = $("tLang"); if (b) b.classList.remove("on"); }
  async function side() {
    closeMenu(); closePanel();
    let s = $("i18nSide");
    if (!s) {
      if ($("drawer") && !$("drawer").hidden) { const x = $("drawer").querySelector(".x, [data-close], .dclose"); if (x) x.click(); else $("drawer").hidden = true; }
      s = document.createElement("div"); s.id = "i18nSide"; s.className = "i18n-side"; document.body.appendChild(s); document.body.classList.add("i18n-side-on");
      document.querySelectorAll("#rail .tool").forEach((x) => x.classList.toggle("on", x.id === "tLang"));
    }
    place();
    const st = I.st || (await load()) || { languages: [], main: "en" }, mx = await planMax(), used = (st.languages || []).length;
    const job = st.job && st.job.state === "running" ? st.job : null;
    const line = (x) => job && job.lang === x.code ? `Translating ${job.total ? Math.round(100 * job.done / job.total) : 0}%`
      : x.pct === 100 ? "" : `${x.missing + x.changed} left`;
    // clean (2026-11-11): names, one short status, the switches; no explanations
    s.innerHTML = `<div class="i18n-sh"><b>Languages</b><button type="button" class="i18n-x" aria-label="Close">×</button></div>
      <div class="i18n-card">
        <div class="i18n-lr main${!I.lang ? " cur" : ""}"><span class="i18n-c">${esc(st.main.split("-")[0].toUpperCase())}</span><span class="i18n-n">${esc(st.main_name || name(st.main))}<i>Main${!I.lang ? " · editing" : ""}</i></span>
          ${I.lang ? '<button type="button" class="i18n-sm" data-edit="">Edit</button>' : ""}<span class="i18n-more-sp"></span></div>
        ${(st.languages || []).map((x) => `<div class="i18n-lr${I.lang === x.code ? " cur" : ""}" data-c="${esc(x.code)}"><span class="i18n-c">${esc(x.code.split("-")[0].toUpperCase())}</span>
          <span class="i18n-n">${esc(x.own)}<i title="${x.blocked ? `Your site already has its own “${esc(x.code)}” folder or page, so this language can't be published there.` : (x.over_plan || (!mx && x.live)) ? "Your plan includes fewer languages than are switched on, so this one isn't published." : ""}">${I.lang === x.code ? "Editing · " : ""}${x.blocked ? '<b class="todo">Folder taken</b>' : (x.over_plan || (!mx && x.live)) ? '<b class="todo">Over plan</b>' : x.live ? "Live" : "Draft"}${line(x) ? ` · <b class="todo">${line(x)}</b>` : ""}</i></span>
          <label class="i18n-tg" title="${x.live ? "Live: visitors see it after you publish" : "Draft: visitors don't see it yet"}"><input type="checkbox" data-live="${esc(x.code)}"${x.live ? " checked" : ""} aria-label="Show ${esc(x.own)} to visitors"><span></span></label>
          ${I.lang === x.code ? "" : `<button type="button" class="i18n-sm" data-edit="${esc(x.code)}">Edit</button>`}
          <button type="button" class="i18n-more" data-more="${esc(x.code)}" aria-label="More for ${esc(x.own)}">⋯</button></div>`).join("")}
      </div>
      ${used ? `<div class="i18n-sec">Content</div><div class="i18n-card i18n-cms" id="i18nCms"><p class="i18n-hint" style="padding:10px 12px">${I.lang ? "Loading…" : "Pick <b>Edit</b> on a language to translate your blog posts and other CMS items."}</p></div>` : ""}
      <button type="button" class="i18n-add" data-add${mx && mx < 50 && used >= mx ? " disabled" : ""}>＋ Add language</button>
      <p class="i18n-plan">${mx >= 50 ? "Unlimited languages on your plan" : mx ? `${used} of ${mx} extra language${mx === 1 ? "" : "s"} used` : `The Free plan includes 1 language per site. <a href="${esc(((window.GS && GS.me && GS.me.store) || "https://bilvo.io") + "/pricing")}" target="_blank" rel="noopener">Upgrade</a> for unlimited languages.`}</p>
      ${used && st.switcher === false ? '<button type="button" class="i18n-link" data-sw>Put the language switcher back in the header</button>' : ""}
      ${used ? (() => { const L = st.look || { style: "dropdown", label: "code", flags: false }, seg = (k, opts) => `<div class="i18n-seg" data-k="${k}">${opts.map(([v, l]) => `<button type="button" data-v="${v}" class="${String(L[k]) === String(v) ? "on" : ""}">${l}</button>`).join("")}</div>`;
        return `<div class="i18n-card i18n-look"><div class="i18n-o"><span>Match visitor's language<i class="i18n-sub2">Visitors whose browser is in ${esc((st.languages[0] || {}).name || "French")} see your ${esc((st.languages[0] || {}).name || "French")} site automatically.</i></span>
          <label class="i18n-tg"><input type="checkbox" data-auto${st.auto_lang !== false ? " checked" : ""} aria-label="Match visitor's language"><span></span></label></div></div>
        <div class="i18n-sec">Language switcher</div>
        <div class="i18n-card i18n-look">
          <div class="i18n-o"><span>Style</span>${seg("style", [["dropdown", "Dropdown"], ["buttons", "Buttons"], ["toggle", "Toggle"]])}</div>
          <div class="i18n-o"><span>Show</span>${seg("label", [["code", "EN"], ["name", "English"]])}</div>
          <div class="i18n-o"><span>Flags</span><label class="i18n-tg"><input type="checkbox" data-flags${L.flags ? " checked" : ""} aria-label="Show flags"><span></span></label></div>
        </div>
        ${L.style !== "dropdown" && (used > 1 || L.label === "name") ? `<p class="i18n-hint">${L.label === "name" && used > 1 ? "With 3 or more languages, full names show as a dropdown so your header stays tidy." : "On phones and tablets it shows as a small dropdown so it always fits."}</p>` : ""}
        <p class="i18n-hint">To change its colors or size, switch to ${esc(name(st.main))} and click it in your header.</p>`; })() : ""}`;
    s.querySelector(".i18n-x").onclick = closeSide;
    s.querySelector("[data-add]").onclick = () => mx ? addDialog() : gsUpgrade("The Free plan includes 1 language per site. Upgrade to a paid plan for unlimited languages: https://bilvo.io/pricing");
    s.querySelectorAll("[data-edit]").forEach((b) => b.onclick = () => pick(b.dataset.edit));
    s.querySelectorAll("[data-live]").forEach((c) => c.onchange = async () => {
      const r = await post({ op: "update", lang: c.dataset.live, live: c.checked, max: mx });
      if (!r.ok) { c.checked = !c.checked; return gsAlert(r.d.error || "That didn't save. Try again."); }
      I.st = r.d; draw(); side(); toast(c.checked ? `${name(c.dataset.live)} goes live on your next Publish.` : `${name(c.dataset.live)} is a draft: hidden from visitors after your next Publish.`);
    });
    const look = async (o) => { const r = await post(Object.assign({ op: "look" }, o)); if (!r.ok) return gsAlert(r.d.error || "That didn't save. Try again."); I.st = r.d; side(); if (window.Editor) Editor.load(); };
    s.querySelectorAll(".i18n-seg button").forEach((b) => b.onclick = () => look({ [b.parentNode.dataset.k]: b.dataset.v }));
    const fl = s.querySelector("[data-flags]"); if (fl) fl.onchange = () => look({ flags: fl.checked });
    if (I.lang && $("i18nCms")) cmsList();
    const au = s.querySelector("[data-auto]");
    if (au) au.onchange = async () => { const r = await post({ op: "auto", on: au.checked }); if (!r.ok) { au.checked = !au.checked; return gsAlert(r.d.error || "That didn't save. Try again."); } I.st = r.d;
      toast(au.checked ? "Visitors will see your site in their own language, after your next Publish." : "Everyone starts in " + name(I.st.main) + " after your next Publish."); };
    const sw = s.querySelector("[data-sw]");
    if (sw) sw.onclick = async () => { const r = await post({ op: "switcher" }); if (!r.ok) return gsAlert(r.d.error || "That didn't work. Try again."); I.st = r.d; side(); toast("The language switcher is back in your header."); if (window.Editor) Editor.load(); };
    s.querySelectorAll("[data-more]").forEach((b) => b.onclick = (e) => {
      e.stopPropagation(); closeMenu(); const code = b.dataset.more;
      const m = document.createElement("div"); m.id = "i18nMenu"; m.className = "i18n-menu";
      m.innerHTML = `<button type="button" class="i18n-act" data-a="ai">Translate what's missing with AI</button>
        <button type="button" class="i18n-act" data-a="texts">All texts on this page</button>
        <button type="button" class="i18n-act danger" data-a="remove">Remove ${esc(name(code))}</button>`;
      document.body.appendChild(m); const r = b.getBoundingClientRect(); m.style.top = r.bottom + 6 + "px"; m.style.left = Math.max(8, r.right - m.offsetWidth) + "px";
      addEventListener("pointerdown", outside, true);
      m.querySelectorAll("[data-a]").forEach((x) => x.onclick = async () => {
        closeMenu(); const a = x.dataset.a;
        if (a === "ai") return translate(code);
        if (a === "texts") { if (I.lang !== code) await pick(code); return panel(); }
        if (!(await gsConfirm(`Remove ${name(code)} from this site? Its translations are kept, so adding it back later brings them back.`, { title: "Remove language", yes: "Remove", danger: true }))) return;
        const rr = await post({ op: "remove", lang: code }); if (rr.ok) { I.st = rr.d; if (I.lang === code) pick(""); else side(); toast("Language removed."); }
      });
    });
  }
  function draw() {
    ensure(); document.body.classList.toggle("i18n-on", !!I.lang);
    const b = $("tLang"); if (b) b.classList.toggle("i18n-active", !!I.lang);
    strip();
  }
  function closeMenu() { document.querySelectorAll(".i18n-menu").forEach((m) => m.remove()); removeEventListener("pointerdown", outside, true); }
  function outside(e) { const m = $("i18nMenu"); if (m && !m.contains(e.target)) closeMenu(); }
  async function pick(code) {
    if (window.Editor && Editor.flush) await Editor.flush();
    I.lang = code; closePanel(); draw(); if ($("i18nSide")) side();       // the panel shows which language is being edited
    if (window.Editor) { if (Editor.mode !== "edit") document.querySelector('[data-mode="edit"]') && document.querySelector('[data-mode="edit"]').click(); else Editor.load(); }
  }
  // a thin strip on the canvas: which language, and where design changes go
  // a clear banner at the top of the canvas (2026-11-11): which language, only words can change here, where the
  // design is changed, and how many texts still need translating
  function strip() {
    let s = $("i18nStrip"); const stage = $("stage");
    if (!I.lang || !stage) { if (s) s.remove(); document.body.classList.remove("i18n-banner-on"); if (stage) stage.style.removeProperty("padding-top"); return; }
    if (!s) { s = document.createElement("div"); s.id = "i18nStrip"; s.className = "i18n-banner"; document.body.appendChild(s); }
    document.body.classList.add("i18n-banner-on");
    const x = ((I.st || {}).languages || []).find((y) => y.code === I.lang) || {}, main = esc(name((I.st || {}).main || "en"));
    const left = (x.missing || 0) + (x.changed || 0);
    s.innerHTML = `<span class="i18n-c">${esc(I.lang.split("-")[0].toUpperCase())}</span>
      <span class="i18n-bt"><b>You're editing the ${esc(name(I.lang))} version${x.live ? "" : " (draft)"}</b>
        <span class="i18n-long">Only the words can be changed here: click any text and type. To change the design, switch to ${main}.</span>
        <span class="i18n-short">Words only here. Design changes: ${main}.</span></span>
      ${left ? `<button type="button" class="i18n-bl" id="i18nLeft" title="Texts with a red dashed outline are still in ${main}">${left} not translated</button>` : ""}
      <button type="button" class="i18n-bb" id="i18nBack">Switch to ${main}</button>`;
    $("i18nBack").onclick = () => pick("");
    if ($("i18nLeft")) $("i18nLeft").onclick = () => panel();
    placeBanner();
  }
  function placeBanner() {
    const s = $("i18nStrip"), st = $("stage"); if (!s || !st) return;
    const r = st.getBoundingClientRect(), side = $("i18nSide"), ch = $("chat");
    // never under the Languages panel, nor under the left panel where it floats over the page (small screens, "solo")
    const floatCh = ch && ch.offsetWidth && getComputedStyle(ch).position === "absolute" && getComputedStyle(ch).display !== "none" ? ch.getBoundingClientRect().right : 0;
    const left = Math.max(r.left + 12, side ? side.getBoundingClientRect().right + 12 : 0, floatCh ? floatCh + 12 : 0);
    const tp = $("i18nPanel"), right = Math.min(r.right - 12, tp && tp.offsetWidth ? tp.getBoundingClientRect().left - 12 : 1e9);   // never under the texts list
    const bw = Math.max(240, right - left);
    Object.assign(s.style, { left: left + "px", width: bw + "px", top: r.top + 10 + "px" });
    s.classList.toggle("narrow", bw < 680); s.classList.toggle("tiny", bw < 470);      // less room: shorter words, then two rows
    const need = s.offsetHeight + 22;                       // the page starts under the banner, however many lines it takes
    if (Math.abs((parseFloat(st.style.paddingTop) || 0) - need) > 1) st.style.setProperty("padding-top", need + "px", "important");
  }
  addEventListener("resize", placeBanner);
  if (window.MutationObserver) new MutationObserver(() => { if ($("i18nStrip")) placeBanner(); }).observe(document.body, { attributes: true, attributeFilter: ["class"] });
  if (window.ResizeObserver) setTimeout(() => { const ch = $("chat"); if (ch) new ResizeObserver(() => { placeBanner(); place(); }).observe(ch); }, 1000);
  if (window.ResizeObserver) new ResizeObserver(placeBanner).observe(document.documentElement);

  // ---------------------------------------------------------------- adding a language
  // Two steps (2026-11-20: "make this modal two steps … Don't use too much text"): 1. pick the language,
  // 2. translate it with AI (about how many credits) or do it by hand (a help guide).
  // Credits: the AI translates in ≤900-word batches with Sonnet; ~$0.05 per 1,000 words at Bilvo AI's $0.0027 a credit.
  const CR_PER_1K = 18;
  const aiCredits = (words) => { const c = Math.max(1, Math.ceil(words / 1000 * CR_PER_1K)); return c > 20 ? Math.ceil(c / 5) * 5 : c; };
  I.aiCredits = aiCredits;
  const HAND_GUIDE = "/help/translate-by-hand";
  const SEARCH_IC = '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true"><circle cx="11" cy="11" r="7"/><path d="M20 20l-3.5-3.5"/></svg>';
  async function addDialog() {
    await load(); const mx = await planMax(), st = I.st || { languages: [], all: [] }, used = st.languages.length;
    const w = document.createElement("div"); w.className = "i18n-dlg-wrap";
    const words = st.words || 0, can = used < mx;
    const bilvoAI = (() => { try { return typeof crOn === "function" && crOn(); } catch (e) { return false; } })();
    const left = bilvoAI && window.GS && GS.cr && typeof GS.cr.left === "number" ? GS.cr.left : null;
    const store = ((window.GS && GS.me && GS.me.store) || "https://bilvo.io").replace(/\/$/, "");
    const sub = can ? (mx >= 50 ? "" : `${used} of ${mx} extra language${mx === 1 ? "" : "s"} used`)
      : mx ? `Your ${esc(I.planName)} plan's ${mx} extra language${mx === 1 ? " is" : "s are"} used. Upgrade for more.` : "The Free plan includes 1 language per site. Upgrade for more.";
    w.innerHTML = `<div class="i18n-dlg" role="dialog" aria-label="Add a language" data-step="1"></div>`;
    document.body.appendChild(w);
    const box = w.firstElementChild;
    let sel = "", q = "", how = "ai";
    const taken = new Set([st.main, ...st.languages.map((x) => x.code)]);
    const lang = (c) => (st.all || []).find((x) => x.code === c) || { code: c, own: name(c), name: name(c) };
    const close = () => { w.remove(); document.removeEventListener("keydown", onKey, true); };
    const onKey = (e) => {
      if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); return box.dataset.step === "2" ? step1() : close(); }
      if (e.key === "Enter" && box.dataset.step === "1" && sel && can && !e.isComposing) { e.preventDefault(); step2(); }
    };
    document.addEventListener("keydown", onKey, true);
    w.onclick = (e) => { if (e.target === w) close(); };

    function list() {
      const ql = q.toLowerCase(), L = $("i18nList"); if (!L) return;
      L.innerHTML = (st.all || []).filter((x) => !taken.has(x.code) && (!ql || (x.name + " " + x.own + " " + x.code).toLowerCase().includes(ql)))
        .map((x) => `<button type="button" class="i18n-li${x.code === sel ? " on" : ""}" data-c="${esc(x.code)}"${can ? "" : " disabled"}><b>${esc(x.own)}</b><span>${esc(x.name)}</span></button>`).join("") || '<p class="i18n-none">No language found.</p>';
      L.querySelectorAll("[data-c]").forEach((b) => {
        b.onclick = () => { sel = b.dataset.c; $("i18nNext").disabled = !can; L.querySelectorAll(".i18n-li.on").forEach((x) => x.classList.remove("on")); b.classList.add("on"); };
        b.ondblclick = () => { sel = b.dataset.c; if (can) step2(); };
      });
    }
    function step1() {
      box.dataset.step = "1";
      box.innerHTML = `<div class="i18n-dh"><h3>Add a language</h3>${sub ? `<p class="i18n-sub">${sub}${!can ? ` <a href="${esc(store)}/pricing" target="_blank" rel="noopener">See plans</a>` : ""}</p>` : ""}</div>
        <label class="gs-search">${SEARCH_IC}<input type="search" id="i18nQ" placeholder="Search languages" autocomplete="off" spellcheck="false" value="${esc(q)}" ${can ? "" : "disabled"}></label>
        <div class="i18n-list" id="i18nList"></div>
        <div class="i18n-foot"><button type="button" class="i18n-cancel">Cancel</button><button type="button" class="i18n-go" id="i18nNext"${sel && can ? "" : " disabled"}>Next</button></div>`;
      list();
      $("i18nQ").oninput = (e) => { q = e.target.value; list(); };
      box.querySelector(".i18n-cancel").onclick = close;
      $("i18nNext").onclick = () => { if (sel && can) step2(); };
      if (can) { $("i18nQ").focus(); const on = box.querySelector(".i18n-li.on"); if (on) on.scrollIntoView({ block: "nearest" }); }
    }
    function step2() {
      const x = lang(sel), cr = aiCredits(words), short = left != null && left < cr;
      box.dataset.step = "2";
      const aiLine = !words ? "Nothing to translate yet" : bilvoAI ? `≈ ${cr.toLocaleString()} credit${cr === 1 ? "" : "s"} · ${words.toLocaleString()} words` : `Uses your own AI · ${words.toLocaleString()} words`;
      box.innerHTML = `<div class="i18n-dh"><div><h3>${esc(x.own)}</h3><p class="i18n-sub">${esc(x.name === x.own ? "How should we fill it in?" : x.name + " · how should we fill it in?")}</p></div></div>
        <div class="i18n-how" role="radiogroup" aria-label="How to translate">
          <label class="i18n-opt${how === "ai" ? " on" : ""}"><input type="radio" name="i18nHow" value="ai"${how === "ai" ? " checked" : ""}>
            <span class="i18n-oi" aria-hidden="true"><svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3l1.8 4.7L18.5 9.5l-4.7 1.8L12 16l-1.8-4.7L5.5 9.5l4.7-1.8z"/><path d="M19 15l.8 2.2L22 18l-2.2.8L19 21l-.8-2.2L16 18l2.2-.8z"/></svg></span>
            <span class="i18n-ot"><b>Translate with AI</b><i id="i18nCr">${aiLine}</i>${short ? `<em class="i18n-warn">You have ${left.toLocaleString()} left: the rest can be done by hand.</em>` : ""}</span><span class="i18n-dot" aria-hidden="true"></span></label>
          <label class="i18n-opt${how === "hand" ? " on" : ""}"><input type="radio" name="i18nHow" value="hand"${how === "hand" ? " checked" : ""}>
            <span class="i18n-oi" aria-hidden="true"><svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M4 20h4L19 9l-4-4L4 16z"/><path d="M13.5 6.5l4 4"/></svg></span>
            <span class="i18n-ot"><b>I'll do it myself</b><i>Click any text and type</i></span><span class="i18n-dot" aria-hidden="true"></span></label>
        </div>
        <a class="i18n-help" href="${esc(store + HAND_GUIDE)}" target="_blank" rel="noopener">How to translate by hand<svg viewBox="0 0 24 24" width="12" height="12" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M7 17L17 7M8 7h9v9"/></svg></a>
        <div class="i18n-foot"><button type="button" class="i18n-cancel" data-back>Back</button><button type="button" class="i18n-go" id="i18nGo">Add language</button></div>`;
      box.querySelectorAll('input[name="i18nHow"]').forEach((r) => r.onchange = () => { how = r.value; box.querySelectorAll(".i18n-opt").forEach((o) => o.classList.toggle("on", o.querySelector("input").checked)); });
      box.querySelector("[data-back]").onclick = step1;
      $("i18nGo").onclick = go; $("i18nGo").focus();
    }
    async function go() {
      if (!sel) return; const b = $("i18nGo"); b.disabled = true; b.textContent = "Adding…";
      const r = await post({ op: "add", lang: sel, max: mx });
      if (!r.ok) { b.disabled = false; b.textContent = "Add language"; return gsAlert(r.d.error || "That language couldn't be added. Try again."); }
      const first = !st.languages.length, ai = how === "ai" && words > 0, code = sel; I.st = r.d; close();
      await pick(code);
      toast(`${name(code)} added as a draft${first ? ". A language switcher was put into your header" : ""}. Make it live from this menu when it's ready.`);
      if (ai) translate(code);
    }
    step1();
  }

  // ---------------------------------------------------------------- AI translation (background, the canvas follows)
  let poll = null;
  async function translate(code) {
    const r = await post({ op: "translate", lang: code });
    if (!r.ok) return gsAlert(r.d.error || "The translation couldn't start. Try again.");
    I.st = r.d; toast(`Translating into ${name(code)}…`);
    if ($("i18nStrip") && !$("i18nProg")) $("i18nStrip").querySelector(".i18n-bb").insertAdjacentHTML("beforebegin", `<span class="i18n-prog" id="i18nProg">AI translating…</span>`);
    if ($("i18nSide")) side();
    watch();
  }
  function watch() {
    clearInterval(poll); let last = -1;
    poll = setInterval(async () => {
      const st = await load(); const j = (st || {}).job || {};
      const p = $("i18nProg");
      if (j.state === "running") {
        if (!p && $("i18nStrip")) $("i18nStrip").querySelector(".i18n-bb").insertAdjacentHTML("beforebegin", `<span class="i18n-prog" id="i18nProg"></span>`);
        const pct = j.total ? Math.round(100 * j.done / j.total) : 0; if ($("i18nProg")) $("i18nProg").textContent = `AI translating ${pct}%`;
        if (I.lang === j.lang && j.done !== last && last >= 0 && window.Editor) Editor.load();          // the canvas fills in as batches land
        last = j.done; return;
      }
      clearInterval(poll); if (p) p.remove();
      if (j.state === "done") { toast(`${name(j.lang)} is translated. Click any text to change it.`); if (I.lang === j.lang && window.Editor) Editor.load(); refreshPanel(); if ($("i18nPanel") && $("i18nPanel").dataset.mode === "cms") cmsPanel($("i18nPanel").dataset.col, true); cmsList(); }
      else if (j.state === "error") gsAlert(/limit|plan|429|credit/i.test(j.error || "") ? "Your AI limit is used up for now. What's translated so far is kept; you can translate the rest by hand or try again when it refills." : "The translation stopped: " + (j.error || "unknown problem") + ". What's done so far is kept.");
    }, 1500);
  }

  // ---------------------------------------------------------------- editing on the canvas
  // The canvas page comes from the workspace with every text marked: data-gs-i18n (place), -h (key), -st (state).
  // Inline pieces carry data-gs-i18n-ix so a changed text goes back as "<0>…</0>" placeholders.
  function enc(el) {
    let s = "";
    el.childNodes.forEach((n) => {
      if (n.nodeType === 3) s += n.nodeValue.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
      else if (n.nodeType === 1) {
        const ix = n.getAttribute("data-gs-i18n-ix");
        if (ix == null) s += enc(n);                                 // something the browser added while typing: its words only
        else if (/^(BR|IMG|WBR|SVG|PICTURE|INPUT)$/i.test(n.tagName) || n.tagName.toLowerCase() === "svg") s += `<${ix}/>`;
        else s += `<${ix}>${enc(n)}</${ix}>`;
      }
    });
    return s;
  }
  I.attach = (f) => {
    const d = f && f.contentDocument; if (!d) return;
    const st = d.createElement("style");
    st.textContent = `[data-gs-i18n]{cursor:text;transition:outline-color .15s}[data-gs-i18n]:hover{outline:1.5px solid rgba(30,59,255,.7);outline-offset:3px}
      [data-gs-i18n][contenteditable]{outline:2px solid #1e3bff!important;outline-offset:3px}
      body.gs-i18n-marks [data-gs-i18n-st=missing]{outline:1.5px dashed rgba(229,72,77,.75);outline-offset:3px}
      body.gs-i18n-marks [data-gs-i18n-st=changed]{outline:1.5px dashed rgba(229,72,77,.75);outline-offset:3px}`;
    d.head && d.head.appendChild(st); d.body && d.body.classList.add("gs-i18n-marks");
    d.querySelectorAll("[data-gs-i18n]").forEach((el) => { if (!el.title) el.title = el.getAttribute("data-gs-i18n-st") === "done" ? "Click to change this text" : "Not translated yet: click to translate it"; });
    d.addEventListener("click", (e) => {
      const a = e.target.closest && e.target.closest("a,button,summary,label"); if (a) e.preventDefault();       // never leave the page or submit
      const el = e.target.closest && e.target.closest("[data-gs-i18n]"); if (!el || el.isContentEditable) return;
      e.preventDefault(); edit(el, d);
    }, true);
    d.addEventListener("submit", (e) => e.preventDefault(), true);
  };
  function edit(el, d) {
    const before = enc(el); el.setAttribute("contenteditable", "plaintext-only"); if (el.contentEditable !== "plaintext-only") el.setAttribute("contenteditable", "true");
    el.focus();
    const sel = d.getSelection(); const rg = d.createRange(); rg.selectNodeContents(el); sel.removeAllRanges(); sel.addRange(rg);
    if (el.dataset.gsI18nWas && el.getAttribute("data-gs-i18n-st") === "changed") toast(`Before the ${name(I.st.main)} text changed, this said: “${el.dataset.gsI18nWas}”`);
    const done = async (save) => {
      el.removeEventListener("blur", onBlur); el.removeEventListener("keydown", onKey); el.removeAttribute("contenteditable");
      const now = enc(el).replace(/\s+/g, " ").trim();
      if (!save || now === before.replace(/\s+/g, " ").trim()) return;
      const r = await post({ op: "set", lang: I.lang, items: [{ h: el.getAttribute("data-gs-i18n-h"), t: now }] });
      if (r.ok && r.d.saved) { d.querySelectorAll(`[data-gs-i18n-h="${el.getAttribute("data-gs-i18n-h")}"]`).forEach((x) => { x.setAttribute("data-gs-i18n-st", "done"); if (x !== el) x.innerHTML = el.innerHTML; }); load(); }
      else { toast(r.ok ? "Keep the links and bold words in that text, then type again." : (r.d.error || "That couldn't be saved. Try again."), "err"); if (window.Editor) Editor.load(); }
    };
    const onBlur = () => done(true);
    const onKey = (e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); el.blur(); } else if (e.key === "Escape") { e.preventDefault(); done(false); if (window.Editor) Editor.load(); } };
    el.addEventListener("blur", onBlur); el.addEventListener("keydown", onKey);
  }

  // ---------------------------------------------------------------- CMS items in a language (2026-11-11)
  async function cmsData() { const r = await call(`?i18n=1&lang=${encodeURIComponent(I.lang)}&cms=1`); return r.ok ? (await r.json()).collections || [] : []; }
  async function cmsList() {
    const box = $("i18nCms"); if (!box) return; const cols = await cmsData();
    if (!$("i18nCms")) return;
    box.innerHTML = cols.length ? cols.map((c) => `<button type="button" class="i18n-cr" data-col="${esc(c.name)}"><span class="i18n-n">${esc(c.label)}<i>${c.items.length} item${c.items.length === 1 ? "" : "s"}${c.missing ? ` · <b class="todo">${c.missing} left</b>` : ""}</i></span><span class="i18n-go2">Translate ›</span></button>`).join("")
      : '<p class="i18n-hint" style="padding:10px 12px">Your site has no CMS items yet.</p>';
    box.querySelectorAll("[data-col]").forEach((b) => b.onclick = () => cmsPanel(b.dataset.col));
  }
  async function cmsPanel(col, keepFilter) {
    let p = $("i18nPanel"); const filt = keepFilter && p && p.dataset.cf ? p.dataset.cf : "todo", q0 = keepFilter && p && p.dataset.q ? p.dataset.q : "";
    if (!p) { p = document.createElement("div"); p.id = "i18nPanel"; p.className = "i18n-panel"; document.body.appendChild(p); }
    p.dataset.mode = "cms"; p.dataset.col = col; p.dataset.cf = filt; p.dataset.q = q0; placeBanner();
    const c = (await cmsData()).find((x) => x.name === col); if (!c) return closePanel();
    const qq = q0.toLowerCase();
    const items = c.items.filter((it) => (filt === "all" || it.texts.some((x) => x.state !== "done")) && (!qq || (it.title + " " + it.texts.map((x) => x.src + " " + x.t).join(" ")).toLowerCase().includes(qq)));
    const ph = (x) => /<\d/.test(x.src) ? "Keep the <0>…</0> marks around linked or bold words" : "Not translated yet";
    p.innerHTML = `<div class="i18n-ph"><b>${esc(c.label)} · ${esc(name(I.lang))}</b><button type="button" class="i18n-x" aria-label="Close">×</button></div>
      <div class="i18n-chips"><button type="button" data-f="todo" class="${filt === "todo" ? "on" : ""}">To do ${c.items.filter((it) => it.texts.some((x) => x.state !== "done")).length}</button><button type="button" data-f="all" class="${filt === "all" ? "on" : ""}">All ${c.items.length}</button></div>
      <div class="i18n-srch"><input type="search" placeholder="Search items" value="${esc(q0)}"></div>
      <div class="i18n-rows">${items.map((it) => `<div class="i18n-item"><div class="i18n-ih"><b>${esc(it.title)}</b>${it.page ? `<button type="button" class="i18n-link" data-open="${esc(it.page)}">Open page</button>` : '<i>Not on a page yet</i>'}</div>
        ${it.texts.map((x) => `<div class="i18n-r ${x.state}"><p><em>${esc(x.field)}</em> ${esc(stripPh(x.src))}</p><textarea data-h="${esc(x.h)}" data-src="${esc(x.src)}" rows="${Math.min(6, Math.max(1, Math.ceil(stripPh(x.src).length / 42)))}" placeholder="${esc(ph(x))}">${esc(x.t)}</textarea></div>`).join("")}</div>`).join("") || '<p class="i18n-none">Everything here is translated.</p>'}</div>
      <div class="i18n-pf"><button type="button" class="i18n-go" data-act="ai">Translate what's missing with AI</button></div>`;
    p.querySelector(".i18n-x").onclick = closePanel;
    p.querySelectorAll("[data-f]").forEach((b) => b.onclick = () => { p.dataset.cf = b.dataset.f; cmsPanel(col, true); });
    const sq = p.querySelector(".i18n-srch input"); let st_; sq.oninput = () => { clearTimeout(st_); st_ = setTimeout(() => { p.dataset.q = sq.value; cmsPanel(col, true).then(() => { const n = $("i18nPanel").querySelector(".i18n-srch input"); n.focus(); n.setSelectionRange(n.value.length, n.value.length); }); }, 300); };
    p.querySelector('[data-act="ai"]').onclick = () => translate(I.lang);
    p.querySelectorAll("[data-open]").forEach((b) => b.onclick = () => { const s = $("pgSel"); if (s && [...s.options].some((o) => o.value === b.dataset.open)) { s.value = b.dataset.open; s.dispatchEvent(new Event("change")); } });
    p.querySelectorAll("textarea[data-h]").forEach((ta) => ta.onchange = async () => {
      const r = await post({ op: "set", lang: I.lang, items: [{ h: ta.dataset.h, t: ta.value.trim() }] });
      if (r.ok && r.d.saved) { ta.closest(".i18n-r").className = "i18n-r " + (ta.value.trim() ? "done" : "missing"); if (window.Editor) Editor.load(); load(); cmsList(); }
      else toast(/<\d/.test(ta.dataset.src) ? "This text has linked or bold words: keep the <0>…</0> marks around them." : (r.d.error || "That couldn't be saved."), "err");
    });
  }

  // ---------------------------------------------------------------- all texts of the page, side by side
  function closePanel() { const p = $("i18nPanel"); if (p) p.remove(); placeBanner(); }
  async function refreshPanel() { if ($("i18nPanel") && $("i18nPanel").dataset.mode !== "cms") panel(true); }
  async function panel(keep) {
    if (!I.lang || !window.Editor) return;
    let p = $("i18nPanel"); const filt = (p && p.dataset.f) || "todo";
    if (!p) { p = document.createElement("div"); p.id = "i18nPanel"; p.className = "i18n-panel"; document.body.appendChild(p); }
    p.dataset.f = filt; p.dataset.mode = "page"; placeBanner();
    const r = await call(`?i18n=1&lang=${encodeURIComponent(I.lang)}&page=${encodeURIComponent(Editor.page)}`); const d = await r.json().catch(() => ({ texts: [] }));
    const T = d.texts || [], pg = d.page || {};
    const show = T.filter((x) => filt === "all" || (filt === "todo" ? x.state !== "done" : filt === x.state));
    const n = (s) => T.filter((x) => s === "todo" ? x.state !== "done" : x.state === s).length;
    p.innerHTML = `<div class="i18n-ph"><b>${esc(name(I.lang))} · ${esc(Editor.page === "index.html" ? "Home" : Editor.page.replace(/\.html$/, ""))}</b><button type="button" class="i18n-x" aria-label="Close">×</button></div>
      <div class="i18n-chips">${[["todo", `To do ${n("todo")}`], ["changed", `Changed ${n("changed")}`], ["all", `All ${T.length}`]].map(([k, l]) => `<button type="button" data-f="${k}" class="${k === filt ? "on" : ""}">${l}</button>`).join("")}</div>
      <div class="i18n-seo"${pg.has_title || pg.has_description ? "" : " hidden"}><label${pg.has_title ? "" : " hidden"}>Page title in ${esc(name(I.lang))}<input data-pg="title" value="${esc(pg.title)}" maxlength="90" placeholder="Same as the translated page title"></label>
        <label${pg.has_description ? "" : " hidden"}>Description in ${esc(name(I.lang))}<textarea data-pg="description" rows="2" maxlength="220" placeholder="Shown in Google">${esc(pg.description)}</textarea></label></div>
      <div class="i18n-rows">${show.map((x) => `<div class="i18n-r ${x.state}"><p>${esc(stripPh(x.src))}${x.kind !== "html" && x.kind !== "text" ? ` <em>${esc(x.kind.replace("attr:", "").replace("title", "page title").replace("aria-label", "label").replace("alt", "image text"))}</em>` : ""}</p>
        <textarea data-h="${esc(x.h)}" rows="${Math.min(5, Math.max(1, Math.ceil(stripPh(x.src).length / 42)))}" placeholder="${esc(x.state === "changed" ? "Was: " + stripPh(x.suggest) : "Not translated yet")}">${esc(x.t)}</textarea></div>`).join("") || '<p class="i18n-none">Nothing left to translate on this page.</p>'}</div>
      <div class="i18n-pf"><button type="button" class="i18n-go" data-act="ai">Translate what's missing with AI</button></div>`;
    p.querySelector(".i18n-x").onclick = closePanel;
    p.querySelectorAll("[data-f]").forEach((b) => b.onclick = () => { p.dataset.f = b.dataset.f; panel(true); });
    p.querySelector('[data-act="ai"]').onclick = () => translate(I.lang);
    p.querySelectorAll("textarea[data-h]").forEach((ta) => ta.onchange = async () => {
      const x = T.find((y) => y.h === ta.dataset.h);
      const r = await post({ op: "set", lang: I.lang, items: [{ h: ta.dataset.h, t: ta.value.trim() }] });
      if (r.ok && r.d.saved) { ta.closest(".i18n-r").className = "i18n-r " + (ta.value.trim() ? "done" : "missing"); Editor.load(); load(); }
      else toast(/<\d/.test((x || {}).src || "") ? "This text has links or bold words: keep the <0>…</0> marks around them." : (r.d.error || "That couldn't be saved."), "err");
    });
    p.querySelectorAll("[data-pg]").forEach((inp) => inp.onchange = async () => {
      const r = await post({ op: "page", lang: I.lang, page: Editor.page, [inp.dataset.pg]: inp.value });
      if (!r.ok) toast(r.d.error || "That couldn't be saved.", "err"); else toast("Saved.");
    });
  }

  // ---------------------------------------------------------------- styles (kept here: no shared stylesheet edits)
  function css() {
    if ($("i18nCss")) return;
    const s = document.createElement("style"); s.id = "i18nCss";
    s.textContent = `.i18n-pick{display:inline-flex;margin-left:6px}.i18n-btn{display:inline-flex;align-items:center;gap:6px;height:30px;padding:0 10px;border:0;border-radius:8px;background:none;color:var(--ink-3);font:500 12px var(--f-sans);cursor:pointer}
      .i18n-btn:hover{background:var(--hover);color:var(--ink)}.i18n-pick.on .i18n-btn{background:rgba(var(--accent-rgb),.16);color:var(--ink)}.i18n-btn b{font-weight:600;letter-spacing:.04em}
      .i18n-menu{position:fixed;z-index:85;min-width:280px;max-width:340px;padding:6px;border-radius:16px;background:var(--l3);border:1px solid var(--hair);box-shadow:0 16px 40px rgba(0,0,0,.28);font:13px var(--f-sans);color:var(--ink)}
      .i18n-h{margin:6px 10px 4px;color:var(--ink-3);font-size:11px;text-transform:uppercase;letter-spacing:.06em}
      .i18n-row,.i18n-act{display:flex;align-items:center;gap:10px;width:100%;padding:8px 10px;border:0;border-radius:10px;background:none;color:inherit;font:inherit;text-align:left;cursor:pointer}
      .i18n-row:hover,.i18n-act:hover{background:var(--hover)}.i18n-row.on{background:var(--sel)}.i18n-c{width:28px;height:22px;display:grid;place-items:center;border-radius:6px;background:var(--l5);font-size:11px;font-weight:600}
      .i18n-n{display:flex;flex-direction:column;flex:1}.i18n-n i{font-style:normal;color:var(--ink-3);font-size:12px}.i18n-ck{color:var(--accent-3)}.i18n-sep{height:1px;background:var(--hair);margin:6px 4px}
      .i18n-act.danger{color:var(--err)}
      body.i18n-on #layers{pointer-events:none;opacity:.35}
      .i18n-pick[hidden],.i18n-panel [hidden]{display:none!important}
      body.pv-open .i18n-banner,body.pv-open .i18n-panel,body.pv-open .i18n-side{display:none!important}
      .i18n-side{position:fixed;z-index:28;left:74px;top:66px;max-height:calc(100vh - 78px);width:280px;display:flex;flex-direction:column;gap:12px;padding:16px;overflow:auto;border-radius:20px;background:var(--l2);border:1px solid var(--hair);box-shadow:0 16px 40px rgba(0,0,0,.25);color:var(--ink);font:13px var(--f-sans)}
      .i18n-side.i18n-full{border-radius:0;border:0;border-right:1px solid var(--hair);box-shadow:none;padding:16px 14px 20px;max-height:none}
      .i18n-sh{display:flex;align-items:center;justify-content:space-between}.i18n-sh b{font-size:15px}.i18n-sp,.i18n-plan,.i18n-tip{margin:0;color:var(--ink-3);font-size:12.5px;line-height:1.5}
      .i18n-card{display:flex;flex-direction:column;border-radius:14px;background:var(--l3);border:1px solid var(--hair)}
      .i18n-lr{display:flex;align-items:center;gap:10px;padding:10px 12px;border-radius:13px;box-shadow:inset 0 0 0 1.5px transparent}
      .i18n-lr.cur{background:rgba(var(--accent-rgb),.14);box-shadow:inset 0 0 0 1.5px rgba(var(--accent-rgb),.75)}.i18n-lr.cur .i18n-c{background:var(--accent);color:#fff}
      .rail #tLang.i18n-active svg{color:var(--accent-3)}.i18n-lr+.i18n-lr{border-top:1px solid var(--hair)}
      .i18n-sm{height:28px;padding:0 10px;border:1px solid var(--line);border-radius:100px;background:none;color:var(--ink);font:500 12px var(--f-sans);cursor:pointer}.i18n-sm.on{background:var(--inv-bg);color:var(--inv-ink);border-color:transparent}
      .i18n-more{width:28px;height:28px;border:0;border-radius:8px;background:none;color:var(--ink-3);font-size:16px;cursor:pointer}.i18n-more:hover{background:var(--hover);color:var(--ink)}
      .i18n-tg{display:inline-flex;align-items:center;gap:5px;cursor:pointer}.i18n-tg input{display:none}.i18n-tg span{width:26px;height:15px;border-radius:100px;background:var(--l6);position:relative;transition:background .2s}
      .i18n-tg span::after{content:"";position:absolute;top:2px;left:2px;width:11px;height:11px;border-radius:50%;background:#fff;transition:left .2s}.i18n-tg input:checked+span{background:var(--ok-2)}.i18n-tg input:checked+span::after{left:13px}
      .i18n-tg em{font-style:normal;font-size:11px;color:var(--ink-3);width:30px}
      .i18n-add{width:100%;height:38px;border:1px dashed var(--line-2);border-radius:12px;background:none;color:var(--ink);font:500 13px var(--f-sans);cursor:pointer}.i18n-add:hover{background:var(--hover)}.i18n-add:disabled{opacity:.45;cursor:default}
      .i18n-sec{margin-top:6px;color:var(--ink-3);font-size:11px;text-transform:uppercase;letter-spacing:.06em}
      .i18n-look{padding:4px 12px}.i18n-o{display:flex;align-items:center;justify-content:space-between;gap:10px;padding:8px 0}.i18n-o+.i18n-o{border-top:1px solid var(--hair)}.i18n-o>span{color:var(--ink-2)}
      .i18n-seg{display:inline-flex;padding:2px;border-radius:9px;background:var(--l1)}.i18n-seg button{height:26px;padding:0 9px;border:0;border-radius:7px;background:none;color:var(--ink-3);font:500 12px var(--f-sans);cursor:pointer}
      .i18n-seg button.on{background:var(--l5);color:var(--ink)}.i18n-hint{margin:0;color:var(--ink-3);font-size:12px;line-height:1.45}
      .i18n-sub2{display:block;font-style:normal;color:var(--ink-3);font-size:11.5px;margin-top:3px;line-height:1.4}.i18n-look .i18n-o>span:first-child{min-width:0;flex:1}
      .i18n-cms{padding:4px}.i18n-cr{display:flex;align-items:center;gap:8px;width:100%;padding:9px 10px;border:0;border-radius:10px;background:none;color:inherit;font:inherit;text-align:left;cursor:pointer}
      .i18n-cr:hover{background:var(--hover)}.i18n-go2{margin-left:auto;color:var(--ink-3);font-size:12px;white-space:nowrap}
      .i18n-srch{padding:0 16px 10px}.i18n-srch input{width:100%;box-sizing:border-box;height:34px;padding:0 10px;border-radius:9px;border:1px solid var(--line);background:var(--l1);color:var(--ink);font:13px var(--f-sans)}
      .i18n-item{display:flex;flex-direction:column;gap:10px;padding:12px;border-radius:12px;background:var(--l3);border:1px solid var(--hair)}
      .i18n-ih{display:flex;align-items:center;justify-content:space-between;gap:8px}.i18n-ih b{font-size:13px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.i18n-ih i{font-style:normal;color:var(--ink-4);font-size:11.5px;white-space:nowrap}
      .i18n-r p em{font-style:normal;color:var(--ink-4);text-transform:capitalize;margin-right:4px}
      .i18n-n b{font-weight:400}.i18n-n b.todo{color:var(--wait)}.i18n-side .i18n-lr{gap:8px;padding:9px 10px}.i18n-side .i18n-sm{padding:0 9px}.i18n-side .i18n-more{width:24px}
      .i18n-side .i18n-n{min-width:0}.i18n-side .i18n-n,.i18n-side .i18n-n i{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.i18n-side{padding:14px}.i18n-more-sp{width:28px;flex:none}.i18n-plan{text-align:center;font-size:12px}.i18n-link{border:0;background:none;color:var(--accent-3);font:500 12.5px var(--f-sans);text-align:left;padding:0;cursor:pointer}
      body.mode-builder .rail .tool{width:56px;font-size:10px}.rail #tLang span{white-space:nowrap}
      .i18n-tip .i18n-leg{display:flex;gap:6px;align-items:center;margin-top:4px}
      .i18n-leg{display:inline-flex;align-items:center;gap:14px;color:var(--ink-3);font-size:12px}.i18n-leg>span{display:inline-flex;align-items:center;gap:6px;height:16px;line-height:16px}.i18n-leg i{align-self:center;margin:0!important;flex:none}
      .i18n-leg i{width:12px;height:0;border-top:2px dashed;display:inline-block}.i18n-leg i.m{color:#e5484d}.i18n-leg i.c{color:#f76b15}
      .i18n-banner{position:fixed;z-index:24;display:flex;align-items:center;gap:12px;min-height:52px;box-sizing:border-box;padding:8px 8px 8px 12px;border-radius:14px;
        background:rgba(var(--accent-rgb),.16);border:1px solid rgba(var(--accent-rgb),.55);color:var(--ink);font:13px var(--f-sans)}
      .i18n-banner .i18n-c{width:30px;height:30px;border-radius:100px;background:var(--accent);color:#fff;font-size:11px;flex:none}
      .i18n-bt{display:flex;flex-direction:column;gap:2px;flex:1;min-width:0}.i18n-bt b{font-weight:600}.i18n-bt span{color:var(--ink-2);font-size:12.5px}
      .i18n-bl{height:32px;padding:0 12px;border-radius:100px;border:1px dashed #e5484d;background:none;color:var(--ink);font:500 12px var(--f-sans);cursor:pointer;white-space:nowrap}
      .i18n-bb{height:32px;padding:0 14px;border:0;border-radius:100px;background:var(--inv-bg);color:var(--inv-ink);font:500 12.5px var(--f-sans);cursor:pointer;white-space:nowrap}
      .i18n-bt span{display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden}.i18n-bt b{white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
      .i18n-banner .i18n-short,.i18n-banner.narrow .i18n-long{display:none}.i18n-banner.narrow .i18n-short{display:-webkit-box}
      .i18n-banner.tiny{flex-wrap:wrap;row-gap:8px}.i18n-banner.tiny .i18n-bt{flex-basis:calc(100% - 46px)}.i18n-banner.tiny .i18n-bl{margin-left:0}.i18n-banner.tiny .i18n-bb{margin-left:auto}
      .i18n-prog{padding:2px 8px;border-radius:100px;background:var(--accent);color:#fff;font-size:11px;font-weight:600}
      .i18n-dlg-wrap{position:fixed;inset:0;z-index:9500;display:grid;place-items:center;padding:16px;background:rgba(0,0,0,.45);backdrop-filter:blur(3px);-webkit-backdrop-filter:blur(3px)}
      .i18n-dlg{width:min(480px,100%);height:min(600px,calc(100vh - 40px));box-sizing:border-box;display:flex;flex-direction:column;gap:16px;padding:24px;border-radius:20px;background:var(--l2);border:1px solid var(--hair);box-shadow:0 30px 80px rgba(0,0,0,calc(.5 * var(--sh, 1)));color:var(--ink);font:13px var(--f-sans)}
      .i18n-dlg[data-step="2"]{height:auto}
      .i18n-dlg>*{flex:none}.i18n-dlg>.i18n-list{flex:1 1 auto}
      .i18n-dh{display:flex;align-items:flex-start;gap:10px}.i18n-dh>div{min-width:0}
      .i18n-dlg h3{margin:0;font:600 18px/1.3 var(--f-sans);letter-spacing:-.01em}.i18n-sub{margin:4px 0 0;color:var(--ink-3);font-size:13px}.i18n-sub a{color:var(--accent)}
      .i18n-dh:not(:has(.i18n-sub)) h3{line-height:1.2}
      .i18n-list{min-height:140px;overflow:auto;display:grid;grid-template-columns:1fr 1fr;gap:4px;align-content:start;margin:0 -6px;padding:0 6px}
      .i18n-li{display:flex;flex-direction:column;align-items:flex-start;gap:1px;padding:9px 12px;border:1px solid transparent;border-radius:12px;background:none;color:inherit;font:inherit;cursor:pointer;text-align:left}
      .i18n-li b{font-weight:600}.i18n-li:hover{background:var(--hover)}.i18n-li.on{border-color:rgba(var(--accent-rgb),.7);background:rgba(var(--accent-rgb),.1)}.i18n-li span{color:var(--ink-3);font-size:12px}.i18n-li:disabled{opacity:.5;cursor:default}
      .i18n-how{display:flex;flex-direction:column;gap:8px}
      .i18n-opt{position:relative;display:flex;align-items:center;gap:12px;padding:14px;border:1px solid var(--line);border-radius:14px;cursor:pointer;transition:border-color .15s,background .15s}
      .i18n-opt:hover{background:var(--hover)}.i18n-opt.on{border-color:rgba(var(--accent-rgb),.75);background:rgba(var(--accent-rgb),.08)}
      .i18n-opt input{position:absolute;opacity:0;pointer-events:none}.i18n-opt:has(input:focus-visible){box-shadow:0 0 0 3px rgba(var(--accent-rgb),.25)}
      .i18n-oi{flex:none;display:grid;place-items:center;width:36px;height:36px;border-radius:10px;background:var(--l3);color:var(--ink-2)}.i18n-opt.on .i18n-oi{background:rgba(var(--accent-rgb),.16);color:var(--accent)}
      .i18n-ot{flex:1;min-width:0;display:flex;flex-direction:column;gap:2px}.i18n-ot b{font-weight:600;font-size:14px}.i18n-ot i{font-style:normal;color:var(--ink-3);font-size:12.5px}
      .i18n-warn{font-style:normal;color:#e5484d;font-size:12px}
      .i18n-dot{flex:none;width:18px;height:18px;border-radius:50%;border:1.5px solid var(--line-2,var(--line));box-sizing:border-box}.i18n-opt.on .i18n-dot{border:5px solid var(--accent)}
      .i18n-help{align-self:flex-start;display:inline-flex;align-items:center;gap:4px;margin-top:-4px;color:var(--ink-3);font-size:12.5px;text-decoration:none}.i18n-help:hover{color:var(--ink);text-decoration:underline}
      .i18n-foot{display:flex;justify-content:flex-end;gap:8px}.i18n-foot button,.i18n-go{height:38px;padding:0 18px;border:0;border-radius:100px;font:500 13px var(--f-sans);cursor:pointer}
      .i18n-cancel{background:var(--l4);color:var(--ink)}.i18n-go{background:var(--inv-bg);color:var(--inv-ink)}.i18n-go:disabled{opacity:.4;cursor:default}.i18n-none{color:var(--ink-3);padding:8px;grid-column:1/-1}
      .i18n-panel{position:fixed;right:16px;top:64px;bottom:16px;width:340px;z-index:28;display:flex;flex-direction:column;border-radius:20px;background:var(--l2);border:1px solid var(--hair);box-shadow:0 16px 40px rgba(0,0,0,.25);color:var(--ink);font:13px var(--f-sans);overflow:hidden}
      .i18n-ph{display:flex;align-items:center;justify-content:space-between;padding:14px 16px 8px}.i18n-x{border:0;background:none;color:var(--ink-3);font-size:20px;cursor:pointer}
      .i18n-chips{display:flex;gap:6px;padding:0 16px 10px}.i18n-chips button{border:1px solid var(--line);border-radius:100px;padding:4px 10px;background:none;color:var(--ink-2);font:500 12px var(--f-sans);cursor:pointer}.i18n-chips button.on{background:var(--inv-bg);color:var(--inv-ink);border-color:transparent}
      .i18n-seo{display:flex;flex-direction:column;gap:8px;padding:0 16px 10px;border-bottom:1px solid var(--hair)}.i18n-seo label{display:flex;flex-direction:column;gap:4px;color:var(--ink-3);font-size:12px}
      .i18n-panel input,.i18n-panel textarea{width:100%;box-sizing:border-box;padding:7px 9px;border-radius:9px;border:1px solid var(--line);background:var(--l1);color:var(--ink);font:13px var(--f-sans);resize:vertical}
      .i18n-rows{flex:1;overflow:auto;padding:8px 16px;display:flex;flex-direction:column;gap:12px}.i18n-r p{margin:0 0 4px;color:var(--ink-2);font-size:12px}.i18n-r p em{font-style:normal;color:var(--ink-4)}
      .i18n-r.missing textarea{border-color:rgba(229,72,77,.6)}.i18n-r.changed textarea{border-color:rgba(247,107,21,.8)}
      .i18n-pf{padding:12px 16px;border-top:1px solid var(--hair)}.i18n-pf .i18n-go{width:100%}`;
    document.head.appendChild(s);
  }

  // the editor opens a site: show the picker and read the languages (a site with none just shows the main language)
  const boot = () => { if (window.GS && GS.ws && GS.ws.id && $("barCenter")) { ensure(); load(); } };
  document.addEventListener("gs-site-open", boot);
  setTimeout(boot, 1500); setInterval(() => { if (!$("tLang") && window.GS && GS.ws && GS.ws.id) boot(); }, 5000);
})();
