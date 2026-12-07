// Live collaboration (2026-11-04: "User should invite others in a project as Viewer or Editor. And they can
// collaborate live in the editor. Make sure collision is properly handled so that anyone's work is not lost." — then
// "Make sure nothing breaks in current editor").
// Collab.on is true ONLY while the open site has people on it (or this person is a guest on someone's site). While it is
// off, every hook in the editor is a no-op and the editor works exactly as before.
//  - each save carries the version the page was loaded at; the workspace merges with what others saved since
//  - others' saves come in place (only the parts that changed), never under the text you are typing
//  - who is here: avatars in the top bar, a coloured outline + name on what each person has selected, and the element
//    someone types in can't be typed in by anyone else until they're done
//  - Undo takes back only your own last change
//  - Viewers: the same canvas, nothing saves
// Versions are on for EVERY site (2026-11-14: an MCP / AI edit made while a tab was open got wiped by the tab's next save):
// one person alone still sends the version each save comes from (the workspace merges with the outside edit), and the open
// page checks every 15 s whether it changed from outside and takes the change in place.
(() => {
  const P = window.P || "";
  const $ = (id) => document.getElementById(id);
  const esc = (s) => String(s ?? "").replace(/[&<>"'`]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;", "`": "&#96;" })[c]);
  const C = window.Collab = { on: false, readOnly: false, ver: {}, css: null, people: [], seq: 0, boot: "", key: "" };
  // every call goes to the site that was open when collaboration started (a "bye" after switching sites reaches the old one)
  const api = (name, o = {}, to) => { const t = to || (C.on && C.at) || { id: GS.ws.id, site: GS.site };
    return fetch(`${P}/w/${t.id}/api/${name}`, Object.assign({ credentials: "same-origin" }, o, {
      headers: Object.assign({ "X-GSW": "1", "Content-Type": "application/json", "X-GS-Site": t.site || "" }, o.headers || {}) })); };
  const say = (t) => window.toast && toast(t);
  const doc = () => (window.Editor && Editor.getDoc && Editor.getDoc()) || null;
  const me = () => (GS.me && GS.me.email) || "";
  const enabled = () => !!(GS.me && (GS.me.collab || GS.ws && GS.ws.shared));
  const vk = (page) => (GS.site || "") + "|" + page;              // versions are per site and page
  C.version = (page) => C.ver[vk(page)];

  // what I'm doing right now that a page coming in must never land on: unsaved changes, typing, a drag or a click
  // being handled (the editor changes the page before it marks it as changed)
  let userAt = 0, pressed = false;
  const touch = (e) => { userAt = Date.now(); if (e.type === "pointerdown") pressed = true; if (e.type === "pointerup" || e.type === "pointercancel") pressed = false; };
  ["pointerdown", "pointerup", "pointercancel", "keydown"].forEach((t) => addEventListener(t, touch, true));
  C.watchFrame = (d) => { try { ["pointerdown", "pointerup", "pointercancel", "keydown"].forEach((t) => d.addEventListener(t, touch, true)); } catch (e) {} };
  const typing = () => { const d = doc(); return !!(d && d.querySelector('[contenteditable="true"]')); };
  const busy = () => pressed || Date.now() - userAt < 500;
  const mineWaiting = () => !!(window.Editor && Editor.dirty) || !!(window.Inspector && Inspector.pendingSave && Inspector.pendingSave());

  // ---------- on / off: follows the site that is open ----------
  C.sync = async () => {
    if (!enabled() || !GS.ws || !GS.site) return stop();
    const k = GS.ws.id + "|" + GS.site;
    if (k === C.key && Date.now() - (C.checked || 0) < 30000) return drawBar();
    if (C.key && k !== C.key) stop();                 // another site: its own live state from the start
    C.key = k; C.checked = Date.now();
    let members = [];
    if (GS.ws.shared) members = [1];
    else {
      try { const r = await fetch(`${P}/api/share?site=${encodeURIComponent(GS.site)}`, { credentials: "same-origin" }); if (r.ok) members = (await r.json()).members || []; } catch (e) {}
    }
    if (k !== C.key) return;
    C.readOnly = !!(GS.ws.shared && GS.ws.shared.role !== "editor");
    document.documentElement.classList.toggle("gs-guest", !!GS.ws.shared);
    document.documentElement.classList.toggle("gs-view-only", C.readOnly);
    document.documentElement.classList.toggle("gs-guest-noai", !!(GS.ws.shared && !GS.ws.shared.ai));
    if (members.length) start(); else stop(true);
    drawBar();
  };
  function start() {
    if (C.on) return;
    C.on = true; C.seq = 0; C.boot = ""; C.at = { id: GS.ws.id, site: GS.site }; C.loopId = (C.loopId || 0) + 1; loop(C.loopId);
    hello(); C.beat = setInterval(hello, 15000);
    // the page on screen was opened before the site was shared (no version yet): it opens again so every save can merge
    if (window.Editor && Editor.getDoc && Editor.getDoc() && !C.version(Editor.page)) Editor.flush().then(() => { if (!C.version(Editor.page) && !typing()) Editor.load(); });
    if (window.Inspector && Inspector.loaded && !(C.css && C.css.site === GS.site && C.css.ver) && Inspector.flush && Inspector.reload && Inspector.loadEdits)     // the same for style edits
      Inspector.flush().then(() => { Inspector.reload(); return Inspector.loadEdits(); }).then(() => Inspector.apply && Inspector.apply()).catch(() => {});
  }
  function stop(keepBar) {
    if (C.on && C.at) { try { api("collab/bye", { method: "POST", body: "{}" }, C.at); } catch (e) {} }
    C.on = false; C.loopId = (C.loopId || 0) + 1; clearInterval(C.beat); C.people = []; clearTimeout(retryT); pendingRemote = null;
    drawPeers();
    if (!keepBar) { const b = $("collabBar"); if (b) b.innerHTML = ""; document.documentElement.classList.remove("gs-guest", "gs-view-only", "gs-guest-noai"); C.readOnly = false; C.key = ""; }
  }
  C.forget = () => stop();

  // ---------- live: what the others did ----------
  async function loop(id) {
    let fails = 0;
    while (C.on && id === C.loopId) {
      let d = null;
      try { const r = await api(`collab/wait?since=${C.seq}&t=25&boot=${encodeURIComponent(C.boot)}`); d = r.ok ? await r.json() : null; } catch (e) { d = null; }
      if (!C.on || id !== C.loopId) return;
      if (!d) { fails++; await new Promise((ok) => setTimeout(ok, Math.min(15000, 1000 * fails))); continue; }
      fails = 0;
      if (d.off) { stop(true); drawBar(); return; }
      const first = !C.seq && !C.boot, restarted = !!d.reset && !first;
      C.seq = d.seq || 0; C.boot = d.boot || C.boot;
      C.people = (d.people || []).filter((p) => p.who !== me());
      drawBar(); drawPeers();
      if (restarted) { refreshStyles(); refreshTheme(); refreshPage({ page: Editor.page, ver: null }); continue; }   // the workspace started again: catch up
      if (!first) for (const e of d.events || []) await onEvent(e);
    }
  }
  async function onEvent(e) {
    if (e.kind !== "saved" || e.by === me()) return;
    if (e.conflicts && e.conflicts.length && e.over === me()) notice(e);       // my wording was the one replaced: say so
    if (e.page === "gs-edits.css") return refreshStyles();
    if (e.page === "theme.css" || e.page === "theme-sizes.css") return refreshTheme();
    if (window.Editor && e.page === Editor.page && e.ver !== C.version(e.page)) return refreshPage(e);
  }
  function notice(e) {
    say(`${e.name || "Someone"} changed the same part as you at the same time. Their version shows now; yours is kept in History.`);
  }

  // ---------- versions ----------
  C.attached = (d, page) => {                     // a page opened in the editor: the version it was loaded at
    const m = d && d.querySelector('meta[name="gs-ver"]');
    if (m) { C.ver[vk(page)] = m.content; m.remove(); }
    C.watchFrame(d);
  };
  // every site: an outside edit merges, never wiped. The tab's id rides along so Undo in this tab takes back only its own
  // changes while the site is open in another tab too (multi-tab editing, 2026-12-06)
  // (a save about to go out is told to the other tabs first: their quick Undo must not take it back while it travels)
  C.base = (page) => { if (C.multiTab()) tabSaid("saving");
    return C.version(page) ? Object.assign({ base: C.version(page) }, C.multiTab() ? { tab: C.tab } : {}) : {}; };
  C.saved = async (page, d) => {                  // after my save
    if (!d) return;
    if (d.ver) tabSaid("saved", { page, ver: d.ver, parts: !!(d.parts && d.parts.length) });     // my other tabs on this site take it in at once
    if (d.conflicts && d.conflicts.length) say(C.on ? "Someone changed the same part at the same moment: your version shows. Theirs is kept in History."
      : "This part was also changed from outside (an AI or a connected app) at the same moment: your version shows. The other is kept in History.");
    if (!d.merged) { if (d.ver) C.ver[vk(page)] = d.ver; reflush = 0; return; }
    if (!window.Editor || Editor.page !== page || (Editor.docPage && Editor.docPage() !== page)) return;     // that page isn't the one on the canvas any more
    const free = !mineWaiting() && !typing() && !busy();
    // merged with someone's change: it comes in place; if it can't (a whole section added or moved, the page's head), the
    // page opens again — nothing of mine is unsaved, so nothing is lost
    if (free && d.text && applyHtml(d.text)) { C.ver[vk(page)] = d.ver; reflush = 0; dropQuick(); return; }
    if (free) { reflush = 0; return Editor.load(); }
    // I changed more meanwhile: my page counts as coming from what I sent (sent) and goes out again, so the merge brings
    // their change back. Never more than twice in a row (then it opens again once my change is in)
    C.ver[vk(page)] = d.sent || C.version(page);
    if (++reflush > 2) { reflush = 0; return later(async () => { await Editor.flush(); if (!mineWaiting() && !typing()) Editor.load(); }); }
    Editor.dirty = true; later(() => { if (!typing()) Editor.flush(); });
  };
  let reflush = 0;
  // style edits: the version + the edits as they were in that version (the base of the next merge)
  C.cssLoaded = (ver, edits) => { C.css = { site: GS.site, ver: ver || null, base: JSON.parse(JSON.stringify(edits || {})) }; };
  C.cssBody = () => {           // (the Undo mark goes with the very next style save only, sent or not)
    const u = C.cssUndoing; C.cssUndoing = false;
    if (C.multiTab()) tabSaid("saving");          // (a style save on its way: the other tabs' quick Undo waits for it too)
    return C.css && C.css.site === GS.site && C.css.ver ? Object.assign({ base: C.css.ver }, u ? { undo: true } : {}, C.multiTab() ? { tab: C.tab } : {}) : {};
  };
  C.cssSaved = (ver, sentText) => { if (C.css && ver) { C.css.ver = ver; C.css.base = editsOf(sentText || ""); tabSaid("css", { ver }); } };
  // my style save found newer style edits from someone else: merge theirs into mine, then the save goes again
  C.cssStale = async (r) => {
    const d = await r.json().catch(() => null);
    if (!d || d.error !== "stale") return false;
    mergeEditsWith(d.text || "", d.ver);
    return true;
  };
  const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
  const isObj = (x) => x && typeof x === "object" && !Array.isArray(x);
  function merge3(b, m, t) {                      // 3-way, per key: theirs where only they changed, mine otherwise
    if (same(m, t) || same(t, b)) return m;
    if (same(m, b)) return t;
    if (isObj(m) && isObj(t)) {
      const out = {}, bb = isObj(b) ? b : {};
      for (const k of new Set([...Object.keys(m), ...Object.keys(t), ...Object.keys(bb)])) {
        const v = merge3(bb[k], m[k], t[k]); if (v !== undefined) out[k] = v;
      }
      return out;
    }
    return m === undefined ? t : m;              // both changed one value: mine; one removed + the other changed: kept
  }
  function editsOf(text) {
    const mm = String(text).match(/\/\*\s*gs-edits:\s*(\{[\s\S]*?\})\s*\*\//);
    try { return mm ? JSON.parse(mm[1].replace(/\*\\\//g, "*/")) : {}; } catch (e) { return {}; }
  }
  C.mergeEdits = (base, theirs) => merge3(base || {}, (window.Inspector && Inspector.edits) || {}, theirs || {});
  function mergeEditsWith(text, ver) {
    if (!window.Inspector || !Inspector.setEdits) return;
    const theirs = editsOf(text), merged = merge3((C.css && C.css.base) || {}, Inspector.edits || {}, theirs);
    C.css = { site: GS.site, ver: ver || (C.css && C.css.ver), base: theirs };
    Inspector.setEdits(merged);
    if (Inspector.apply) Inspector.apply();
    return merged;
  }
  async function refreshStyles() {
    try {
      const r = await api("src?path=gs-edits.css"); if (!r.ok) return;
      const v = r.headers.get("X-GS-Ver"); if (v && C.css && v === C.css.ver) return;
      mergeEditsWith(await r.text(), v);          // my own unsaved style changes stay in: they go out with the next save
    } catch (e) {}
  }

  // ---------- the site's styles (theme.css: colours, fonts, sizes) changed from outside ----------
  // (2026-11-15: an AI changed the Orvesta sizes while the builder was open; the canvas kept the old ones until a
  // reload). The theme files are fetched again and the size styles read again; never over my own unsaved Styles changes.
  C.theme = { site: null, ver: null };
  async function refreshTheme() {
    try {
      const site = GS.site, r = await api("src?path=theme.css"); if (!r.ok || GS.site !== site) return;
      const v = r.headers.get("X-GS-Ver"); if (!v) return;
      // first look on this site: refreshed too (a change between opening and this first look would otherwise stay unseen)
      const first = C.theme.site !== site;
      if (!first && v === C.theme.ver) return;
      if ((Editor.styleDirty && Editor.styleDirty()) || (window.SizesUI && SizesUI.dirty && SizesUI.dirty())) return;   // mine first
      C.theme = { site, ver: v };
      const d = Editor.getDoc && Editor.getDoc();
      // a fresh copy right after each theme file (id gs-ed-…: the builder's own, never saved into the page), the old copy goes
      if (d) d.querySelectorAll('link[rel="stylesheet"][href]:not([id^="gs-ed-"])').forEach((l) => { const h = l.getAttribute("href");
        if (!/(^|\/)theme(-sizes)?\.css(\?|$)/.test(h)) return;
        const id = "gs-ed-th-" + (/sizes/.test(h) ? "s" : "t"), old = d.getElementById(id), n = d.createElement("link");
        n.rel = "stylesheet"; n.id = id; n.href = h.replace(/\?.*$/, "") + "?v=" + v.slice(0, 12);
        if (old) n.onload = () => old.remove();
        n.onerror = () => n.remove();                                               // never a pile of failed copies
        l.after(n); });
      if (window.SizesUI && SizesUI.refresh) await SizesUI.refresh();
      if (!first && Editor.themeChanged) Editor.themeChanged();              // the Styles panel (when open, nothing unsaved) and the preview follow
    } catch (e) {}
  }
  C.refreshTheme = refreshTheme;
  // style changes send no "saved" event (only pages do), so a shared site checks them the same way, every 15 s
  let themeRun = false;
  setInterval(async () => {
    if (themeRun || !C.on || document.hidden || !window.Editor || !GS.ws || !GS.ws.id || !GS.site || GS.busy || Editor.mode !== "edit") return;
    themeRun = true; try { await refreshTheme(); } finally { themeRun = false; }
  }, 15000);

  // ---------- someone else saved the page I'm on ----------
  let pendingRemote = null, retryT = null;
  const later = (fn) => { clearTimeout(retryT); retryT = setTimeout(fn, 900); };
  async function refreshPage(e, again) {
    if (!window.Editor) return;
    if (typing() || busy()) { pendingRemote = e; return later(() => C.idle()); }          // never under typing or a drag
    if (mineWaiting()) {                                                                     // my save merges with theirs
      pendingRemote = null;
      if (window.Inspector && Inspector.flush) await Inspector.flush();
      await Editor.flush();
      if (!again && !mineWaiting()) setTimeout(() => refreshPage(e, true), 300);    // their change still not in? fetch it
      return;
    }
    pendingRemote = null;
    try {
      const r = await fetch(`${GS.ws.base}/p/site/${encodeURI(e.page)}?v=${Date.now()}&edit=1`, { credentials: "same-origin" });
      if (!r.ok || e.page !== Editor.page || (Editor.docPage && Editor.docPage() !== e.page)) return;     // never into another page's document
      const text = await r.text();
      if (mineWaiting() || typing() || busy()) { pendingRemote = e; return later(() => C.idle()); }     // I changed something meanwhile
      const m = /<meta name="gs-ver" content="([0-9a-f]{16})">/.exec(text);
      if (m && m[1] === C.version(e.page)) return;                                         // already this version
      if (applyHtml(text)) { if (m) C.ver[vk(e.page)] = m[1]; dropQuick(); }
      else if (!mineWaiting() && !typing()) Editor.load();          // couldn't swap in place: the page opens again (nothing unsaved)
    } catch (x) {}
  }
  C.idle = () => { if (pendingRemote) refreshPage(pendingRemote); };     // typing / drag finished

  // ---------- alone on the site, changed from outside (the MCP, the AI, a script) — 2026-11-14 ----------
  // with nobody else here there is no live channel: the open page checks its version every 15 s (and when the tab comes
  // back) and takes an outside change in place; my own unsaved changes are saved first and merged with it
  let soloRun = false;
  async function soloCheck() {
    if (soloRun || C.on || C.readOnly || document.hidden || !window.Editor || !GS.ws || !GS.ws.id || !GS.site || GS.busy) return;
    if (Editor.mode !== "edit" || Editor.aiZone || (window.I18N && I18N.lang) || !(Editor.getDoc && Editor.getDoc())) return;
    const page = Editor.page, site = GS.site; if (!C.version(page)) return;
    soloRun = true;
    try {
      const r = await api(`src?path=${encodeURIComponent(page)}`, {}, { id: GS.ws.id, site });
      const nv = r.ok && r.headers.get("X-GS-Ver");
      if (nv && nv !== C.version(page) && !C.on && Editor.page === page && GS.site === site) await refreshPage({ page, ver: nv });
      if (!C.on && GS.site === site && C.css && C.css.site === site && C.css.ver) await refreshStyles();
      if (!C.on && GS.site === site) await refreshTheme();
    } catch (x) {} finally { soloRun = false; }
  }
  C.soloCheck = soloCheck;
  setInterval(soloCheck, 15000);
  document.addEventListener("visibilitychange", () => { if (!document.hidden) soloCheck(); });
  const skip = (k) => (k.id || "").startsWith("gs-ed-") || k.hasAttribute("data-gs-ed-clone") || (k.tagName === "IFRAME" && k.classList.contains("fx-scan"));
  const attrs = (n) => [...n.attributes].map((t) => t.name + "=" + t.value).sort().join("\u0001");
  const texts = (n) => [...n.childNodes].filter((x) => x.nodeType === 3).map((x) => x.nodeValue.replace(/\s+/g, " ").trim()).join("\u0001");
  // the new page in place: only elements that differ are swapped. → true when done; false = nothing changed on screen
  // (the caller opens the page again, or keeps mine). Only ever called with nothing of mine unsaved.
  function applyHtml(text) {
    const d = doc(); if (!d || !Editor.clean) return false;
    // compared without the fingerprinted file addresses (gsfprint): the page on screen is compared through Editor.clean, which
    // drops them, so the server's copy must too, or every outside change reloaded the whole page
    const tgt = new DOMParser().parseFromString(Editor.unV ? Editor.unV(text) : text, "text/html");
    const mt = tgt.querySelector('meta[name="gs-ver"]'); if (mt) mt.remove();
    const sel = Editor.cur && Editor.cur();
    // the page's head and its <html>/<body> settings (title, SEO, fonts, scripts) can't be swapped in place: they differ →
    // the caller opens the page again (never their head change lost under my next save)
    // (<noscript> reads as text in the editor frame and as tags here: it never counts, or every change would reload the page)
    const headOf = (h) => { const c = h.cloneNode(true); c.querySelectorAll("[id^='gs-ed-'], meta[name='gs-ver'], noscript").forEach((x) => x.remove()); return c; };
    const ch = Editor.clean(d.head);
    const rootA = (n) => [...n.attributes].filter((t) => !t.name.startsWith("data-gs-ed") && t.name !== "style" && t.name !== "class").map((t) => t.name + "=" + t.value).sort().join("\u0001");
    if (!headOf(ch).isEqualNode(headOf(tgt.head)) || rootA(d.documentElement) !== rootA(tgt.documentElement)) return false;
    const clean = Editor.clean(d.body), swaps = [];
    let ok = true;
    // isEqualNode never looks inside <template> (a CMS item design lives there): those are compared by their markup too
    const tplSame = (a, b) => { const x = [...a.querySelectorAll("template")], y = [...b.querySelectorAll("template")];
      return x.length === y.length && x.every((t, i) => t.innerHTML === y[i].innerHTML); };
    function walk(L, Cn, T) {
      if (!ok) return;
      // an item design itself: isEqualNode and tplSame (querySelectorAll) never see inside it, so its markup decides
      // (bestwebdesigntools 2026-12-04: a card made a component from outside never reached the open tab's item design, and
      // the tab's next save put the old plain card back on the home page)
      if (Cn.tagName === "TEMPLATE") { if (Cn.innerHTML !== T.innerHTML || attrs(Cn) !== attrs(T)) swaps.push([L, T]); return; }
      if (Cn.isEqualNode(T) && tplSame(Cn, T)) return;
      const lk = [...L.children], ck = [...Cn.children];
      if (lk.length !== ck.length) { ok = false; return; }
      const keepI = lk.map((k, i) => (skip(k) ? -1 : i)).filter((i) => i >= 0), tk = [...T.children];
      const same = Cn.tagName === T.tagName && attrs(Cn) === attrs(T) && keepI.length === tk.length && texts(Cn) === texts(T);
      if (same) { keepI.forEach((i, j) => walk(lk[i], ck[i], tk[j])); return; }
      if (L === d.body) { ok = false; return; }
      swaps.push([L, T]);
    }
    try { walk(d.body, clean, tgt.body); } catch (x) { ok = false; }
    if (!ok) return false;
    for (const [L, T] of swaps) {                  // all or nothing: worked out first, then swapped
      const fresh = d.importNode(T, true);
      L.replaceWith(fresh);
      if (Editor.unhide) Editor.unhide(fresh);     // the editor's own "show hidden parts" for the new part (never saved)
    }
    if (swaps.length) {
      if (sel && !sel.isConnected && Editor.select) Editor.select(null);       // what I had selected was replaced
      if (Editor.showLayers && $("layers") && !$("layers").hidden) setTimeout(Editor.showLayers, 30);
      if (Editor.rebase) Editor.rebase();
    }
    drawPeers();
    return true;
  }

  // ---------- where everyone is ----------
  function pathOf(el) {
    const d = doc(); if (!d || !el || !d.body.contains(el)) return "";
    const out = [];
    for (let x = el; x && x !== d.body; x = x.parentElement) {
      const kids = [...x.parentElement.children].filter((k) => !skip(k)); out.unshift(kids.indexOf(x));
    }
    return out.join(".");
  }
  function byPath(p) {
    const d = doc(); if (!d || p == null || p === "") return null;
    let el = d.body;
    for (const i of String(p).split(".")) { const kids = [...el.children].filter((k) => !skip(k)); el = kids[+i]; if (!el) return null; }
    return el;
  }
  function hello() {
    if (!C.on || !window.Editor) return;
    const ed = doc() && doc().querySelector('[contenteditable="true"]');
    const b = { page: Editor.page, sel: pathOf(Editor.cur && Editor.cur()), typing: ed ? pathOf(ed) : "" };
    api("collab/hello", { method: "POST", body: JSON.stringify(b) }).catch(() => {});
  }
  let helloT = null;
  const soon = () => { tabSoon(); if (!C.on) return; clearTimeout(helloT); helloT = setTimeout(hello, 250); };
  C.selected = soon; C.page = soon;
  C.typing = (el) => { soon(); if (!el) setTimeout(C.idle, 300); };
  C.locked = (el) => {                             // someone else (or my other tab) is typing in this element (or one inside / around it)
    if (!(C.on || C.tabsOn) || !el) return null;
    for (const p of everyone()) {
      if (!p.typing || p.page !== (window.Editor && Editor.page)) continue;
      const x = byPath(p.typing); if (x && (x === el || x.contains(el) || el.contains(x))) return p;
    }
    return null;
  };
  C.pathOf = pathOf;                                // (for the builder test)
  C.lockedSay = (p) => say(p.tab ? "You're typing here in another tab. Finish there first, or try again in a moment." : `${p.name || "Someone"} is typing here right now. Try again in a moment.`);
  // View only: one quiet note when the person tried to change something (never for the editor's own automatic saves)
  let saidRO = 0;
  C.roSave = () => { if (Date.now() - userAt < 1500 && Date.now() - saidRO > 4000) { saidRO = Date.now(); say("You can view this site. Ask its owner to make you an Editor to change it."); } };

  // others' boxes: the editor draws them over the page (editor.js drawOverlay) from C.marks, so nothing goes into the page
  const PEER_COLORS = ["#2F6BFF", "#E5484D", "#12A594", "#F76B15", "#8E4EC6", "#D6409F", "#0090FF", "#46A758"];
  C.marks = [];
  function drawPeers() {
    const d = doc(); if (!d) { C.marks = []; return; }
    // pages opened before 2026-11-09 had outlines and name tags inside the page: take any left over away
    d.querySelectorAll("[data-gs-ed-peer]").forEach((x) => x.removeAttribute("data-gs-ed-peer"));
    d.querySelectorAll("[id^='gs-ed-peertag'], #gs-ed-peers").forEach((x) => x.remove());
    const marks = [];
    for (const p of everyone()) {
      if (p.page !== (window.Editor && Editor.page)) continue;
      const el = byPath(p.typing || p.sel); if (!el || el === d.body) continue;
      const ci = Math.max(0, PEER_COLORS.indexOf(p.color));
      marks.push({ el, color: PEER_COLORS[ci], label: (p.name || "Someone") + (p.typing ? " is typing…" : "") });
    }
    C.marks = marks;
  }
  setInterval(() => { if ((C.on && C.people.length) || C.tabsOn) drawPeers(); }, 1500);       // follows scrolling and layout changes

  // ---------- top bar: people + Share ----------
  const initials = (e) => (String(e || "?").split("@")[0].replace(/[^a-z0-9]/gi, " ").trim().split(/\s+/).map((x) => x[0]).join("").slice(0, 2) || "?").toUpperCase();
  function drawBar() {
    let b = $("collabBar");
    if (!b) { const pub = $("tPublish"); if (!pub) return; b = document.createElement("div"); b.id = "collabBar"; b.className = "collab-bar"; pub.before(b); }
    if (!enabled() || !GS.ws || !GS.site) { b.innerHTML = ""; return; }
    const ppl = [], seen = new Set();
    for (const p of C.people) { if (seen.has(p.who)) continue; seen.add(p.who); ppl.push(p); }
    const av = ppl.slice(0, 4).map((p) => `<span class="cb-av" style="background:${esc(p.color || "#2F6BFF")}" title="${esc((p.name || p.who) + (p.role === "viewer" ? " · viewing" : p.role === "owner" ? " · owner" : "") + (p.page && p.page !== Editor.page ? " · on " + p.page.replace(/\.html$/, "") : ""))}">${esc(initials(p.name || p.who))}</span>`).join("") +
      (ppl.length > 4 ? `<span class="cb-av more">+${ppl.length - 4}</span>` : "");
    const role = GS.ws.shared ? `<span class="cb-role">${C.readOnly ? "View only" : "Editor"}</span>` : "";
    // the owner's Share button carries the faces of whoever is on the site right now, green dot = here (2026-11-10:
    // "same as other buttons… world-class… when someone invited visits, add their avatar inside the button")
    const faces = ppl.slice(0, 3).map((p) => `<span class="cb-av" style="background:${esc(p.color || "#2F6BFF")}" title="${esc((p.name || p.who) + (p.role === "viewer" ? " · viewing" : " · editing") + (p.page && p.page !== Editor.page ? " · on " + p.page.replace(/\.html$/, "") : ""))}">${esc(initials(p.name || p.who))}<i class="cb-dot"></i></span>`).join("")
      + (ppl.length > 3 ? `<span class="cb-av more">+${ppl.length - 3}</span>` : "");
    const ADD = '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="10" cy="8" r="3.5"/><path d="M3.5 20c.7-3.4 3.3-5.5 6.5-5.5 1.3 0 2.5.3 3.5 1M18 14v6M15 17h6"/></svg>';
    const share = GS.ws.shared ? "" : `<button type="button" class="cb-share" id="tShare" title="${ppl.length ? esc(ppl.length + (ppl.length === 1 ? " person is" : " people are") + " on this site now · invite more") : "Invite people to view or edit this site"}">${ppl.length ? `<span class="cb-avs">${faces}</span>` : ADD}<span>Share</span></button>`;
    const nt = C.tabsOn ? tabsHere().length + 1 : 0;
    const chip = nt ? `<span class="cb-tabs" title="This site is open in ${nt} tabs of this browser. A change in one shows in the others; Undo takes back only this tab's changes.">${nt} tabs</span>` : "";
    b.innerHTML = GS.ws.shared ? `<div class="cb-avs">${av}</div>${role}${chip}` : chip + share;
    const s = $("tShare"); if (s) s.onclick = () => openShare();      // (never the click event as the site)
  }

  // ---------- the Share window (owner) ----------
  async function openShare(forSite) {
    const SITE = typeof forSite === "string" && forSite ? forSite : GS.site;      // a site from the dashboard's card menu (2026-11-13), else the open one
    const w = document.createElement("div"); w.className = "dlg-wrap gsd sh-top";
    // Share window v2 (2026-11-12: "very confusing… use a tab for Share and Duplicate… less text… links are hard to see"):
    // two tabs; invite on one line; each link in its own card, readable, with one Copy button; good news as a toast
    w.innerHTML = `<div class="dlg gsd2 share-dlg v2" role="dialog" aria-modal="true" aria-labelledby="shT">
      <div class="gd-head"><h3 id="shT">Share this site</h3><button type="button" class="gd-x" data-x aria-label="Close">×</button></div>
      <div class="sh-tabs" id="shTabs" role="tablist" hidden><button type="button" role="tab" data-tab="share" class="on" aria-selected="true">Share</button><button type="button" role="tab" data-tab="dup" aria-selected="false">Duplicate</button></div>
      <div class="sh-pane" data-pane="share">
        <form class="sh-form" id="shForm"><div class="sh-fields"><input id="shEmail" type="email" placeholder="Invite by email" aria-label="Email address" autocomplete="off" spellcheck="false" required>
          <span class="sh-sel"><select id="shRole" aria-label="Role"><option value="editor">Can edit</option><option value="viewer">Can view</option></select></span>
          <button class="gd-b main sh-invite" type="submit">Invite</button></div></form>
        <div class="sh-msg" id="shMsg" data-msg hidden></div>
        <div class="sh-h"><span>People with access</span><button type="button" class="sh-tlink" id="shCopy"><svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M10 14a4.5 4.5 0 0 0 6.4 0l3-3a4.5 4.5 0 0 0-6.4-6.4l-1 1"/><path d="M14 10a4.5 4.5 0 0 0-6.4 0l-3 3a4.5 4.5 0 0 0 6.4 6.4l1-1"/></svg>Copy invite link</button></div>
        <div class="sh-list" id="shList"><div class="sh-empty">Loading…</div></div>
        <div class="sh-view" id="shView" hidden>
          <div class="sh-h"><span>Public link</span></div>
          <div class="sh-box">
            <div class="sh-brow"><span class="shv-ic"><svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3c2.5 2.6 3.8 5.6 3.8 9s-1.3 6.4-3.8 9c-2.5-2.6-3.8-5.6-3.8-9S9.5 5.6 12 3Z"/></svg></span><span class="sh-who"><b>Anyone with the link can view</b><small id="shViewHelp">Off</small></span>
              <label class="shv-sw"><input type="checkbox" id="shViewOn" role="switch" aria-label="Anyone with the link can view"><span></span></label></div>
            <div class="shv-link" id="shViewLink" hidden><input class="sh-link" id="shViewUrl" readonly aria-label="View link"><button type="button" class="gd-b main shv-copy" id="shViewCopy">Copy</button></div>
            <div class="sh-brow sh-cmrow"><span class="sh-who"><b>Comments</b><small id="shCmHelp"></small></span>
              <span class="sh-sel sm"><select id="shCm" aria-label="Who can comment"><option value="invited">Invited people</option><option value="anyone">Anyone with the link</option><option value="nobody">Off</option></select></span></div>
          </div>
        </div>
      </div>
      <div class="sh-pane" data-pane="dup" hidden>
        <div class="sh-box" id="shCopyL">
          <div class="sh-brow"><span class="shv-ic"><svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="8" y="8" width="12" height="12" rx="2.5"/><path d="M16 8V6.5A2.5 2.5 0 0 0 13.5 4h-7A2.5 2.5 0 0 0 4 6.5v7A2.5 2.5 0 0 0 6.5 16H8"/></svg></span><span class="sh-who"><b>Duplicate link</b><small id="shCpHelp">Off</small></span>
            <label class="shv-sw"><input type="checkbox" id="shCpOn" role="switch" aria-label="Duplicate link"><span></span></label></div>
          <div class="shv-link" id="shCpLink" hidden><input class="sh-link" id="shCpUrl" readonly aria-label="Duplicate link"><button type="button" class="gd-b main shv-copy" id="shCpCopy">Copy</button></div>
          <div class="sh-cpfoot" id="shCpFoot" hidden><button type="button" class="sh-tlink" id="shCpNew">Make a new link</button></div>
        </div>
        <div class="sh-msg" data-msg hidden></div>
        <p class="sh-note">Anyone with the link gets their own copy to edit. Yours stays as it is. Domains, logins, form messages and chat are never copied.</p>
      </div>
    </div>`;
    w.querySelectorAll("[data-tab]").forEach((t) => t.onclick = () => {
      w.querySelectorAll("[data-tab]").forEach((x) => { const on = x === t; x.classList.toggle("on", on); x.setAttribute("aria-selected", on ? "true" : "false"); });
      w.querySelectorAll("[data-pane]").forEach((p) => { p.hidden = p.dataset.pane !== t.dataset.tab; });
      w.querySelectorAll("[data-msg]").forEach((m) => { m.hidden = true; m.textContent = ""; });
    });
    w.querySelector("#shTabs").onkeydown = (e) => {
      if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return;
      const ts = [...w.querySelectorAll("[data-tab]")], i = ts.findIndex((x) => x.classList.contains("on"));
      const n = ts[(i + (e.key === "ArrowRight" ? 1 : ts.length - 1)) % ts.length]; e.preventDefault(); n.click(); n.focus();
    };
    document.body.appendChild(w);
    const close = () => { w.remove(); document.removeEventListener("keydown", key, true); C.checked = 0; C.sync(); };
    const key = (e) => {          // Esc closes this window only when it's on top (a "Turn off?" box above it closes first)
      if (e.key !== "Escape") return;
      const top = [...document.querySelectorAll(".dlg-wrap")].pop(); if (top !== w) return;
      e.preventDefault(); close();
    };
    document.addEventListener("keydown", key, true);
    w.onclick = (e) => { if (e.target === w || e.target.hasAttribute("data-x")) close(); };
    let link = "";
    // a message shows in the tab you're on (an error on Duplicate never lands, unseen, on Share)
    const msg = (t, bad) => {
      w.querySelectorAll("[data-msg]").forEach((m) => { m.hidden = true; m.textContent = ""; });
      const pane = [...w.querySelectorAll("[data-pane]")].find((p) => !p.hidden), m = pane && pane.querySelector("[data-msg]");
      if (!m || !t) return; m.hidden = false; m.textContent = t; m.classList.toggle("bad", !!bad);
    };
    // one change at a time: a second click while the first is on its way does nothing (no crossed requests)
    let busy = false;
    const once = (fn) => async (...a) => { if (busy) return; busy = true; w.classList.add("sh-busy"); try { return await fn(...a); } finally { busy = false; w.classList.remove("sh-busy"); } };
    // the view-only link + who may comment (viewlink.py, 2026-11-10)
    const CM_HELP = { invited: "", anyone: "Visitors add their name", nobody: "" };
    const drawView = (v) => {
      if (!v) return;
      const box = w.querySelector("#shView"); box.hidden = false;
      w.querySelector("#shViewOn").checked = !!v.on;
      w.querySelector("#shViewLink").hidden = !v.on; w.querySelector("#shViewUrl").value = v.link || "";
      w.querySelector("#shViewHelp").textContent = v.on ? "On · no sign-in, can't edit" : "Off";
      w.querySelector(".sh-cmrow").hidden = false;
      w.querySelector("#shCm").value = v.comment || "invited";
      const ch = CM_HELP[v.comment || "invited"] + (v.comment === "anyone" && !v.on ? (CM_HELP.anyone ? " · " : "") + "turn the link on" : "");
      const chEl = w.querySelector("#shCmHelp"); chEl.textContent = ch; chEl.hidden = !ch;
    };
    async function setView(body) {
      const r = await fetch(`${P}/api/share/view`, { method: "POST", credentials: "same-origin", headers: { "X-GSW": "1", "Content-Type": "application/json" }, body: JSON.stringify(Object.assign({ site: SITE }, body)) }).catch(() => null);
      const d = r && r.ok ? await r.json().catch(() => null) : null;
      if (!d) { msg("That didn't work. Try again.", true); load(); return null; }
      drawView(d); if (window.GSComments) GSComments.refresh(); return d;
    }
    w.querySelector("#shViewOn").onchange = (e) => { if (busy) { e.target.checked = !e.target.checked; return; } viewOn(e); };
    const viewOn = once(async (e) => {
      const on = e.target.checked;
      if (!on && !(await gsConfirm("The view link stops working right away. If you turn it on again, you get a new link.", { title: "Turn off the view link?", yes: "Turn off", danger: true }))) { e.target.checked = true; return; }
      const d = await setView({ on }); if (d) say(on ? "View link is on" : "View link is off");
    });
    w.querySelector("#shCm").onchange = once((e) => setView({ comment: e.target.value }).then((d) => d && say("Saved")));
    w.querySelector("#shViewCopy").onclick = async () => {
      const i = w.querySelector("#shViewUrl"), l = i.value; if (!l) return;
      try { await navigator.clipboard.writeText(l); say("View link copied"); } catch (e) { i.focus(); i.select(); }
    };
    // the copy link (copylink.py): anyone with it gets their own copy of this site in their sites
    const drawCopy = (c) => {
      if (!c) return;
      w.querySelector("#shTabs").hidden = false;
      w.querySelector("#shCpOn").checked = !!c.on;
      w.querySelector("#shCpLink").hidden = !c.on; w.querySelector("#shCpFoot").hidden = !c.on; w.querySelector("#shCpUrl").value = c.link || "";
      w.querySelector("#shCpHelp").textContent = c.on ? "On · anyone with it gets a copy" : "Off";
    };
    async function setCopy(body) {
      const r = await fetch(`${P}/api/share/copy`, { method: "POST", credentials: "same-origin", headers: { "X-GSW": "1", "Content-Type": "application/json" }, body: JSON.stringify(Object.assign({ site: SITE }, body)) }).catch(() => null);
      const d = r && r.ok ? await r.json().catch(() => null) : null;
      if (!d) { msg("That didn't work. Try again.", true); load(); return null; }
      drawCopy(d); return d;
    }
    w.querySelector("#shCpOn").onchange = (e) => { if (busy) { e.target.checked = !e.target.checked; return; } cpOn(e); };
    const cpOn = once(async (e) => {
      const on = e.target.checked;
      if (!on && !(await gsConfirm("The link stops working right away. Copies people already made stay theirs.", { title: "Turn off the duplicate link?", yes: "Turn off", danger: true }))) { e.target.checked = true; return; }
      const d = await setCopy({ on }); if (d) say(on ? "Duplicate link is on" : "Duplicate link is off");
    });
    w.querySelector("#shCpNew").onclick = once(async () => {
      if (!(await gsConfirm("The old link stops working right away.", { title: "Make a new link?", yes: "Make new link" }))) return;
      const d = await setCopy({ regen: true }); if (d) say("New link made. The old one no longer works.");
    });
    w.querySelectorAll(".sh-link").forEach((i) => { i.onfocus = () => i.select(); });
    w.querySelector("#shCpCopy").onclick = async () => {
      const i = w.querySelector("#shCpUrl"), l = i.value; if (!l) return;
      try { await navigator.clipboard.writeText(l); say("Duplicate link copied"); } catch (e) { i.focus(); i.select(); }
    };
    const draw = (d) => {
      link = d.link || link;
      if (d.view) drawView(d.view);
      if (d.copy) drawCopy(d.copy);
      const L = w.querySelector("#shList"), ms = d.members || [];
      // you first, as the owner, then the people you invited (2026-11-07: "make this UI better")
      const me = (GS.me && GS.me.email) || "";
      const you = `<div class="sh-p sh-you"><span class="cb-av" style="background:var(--accent, #4d7bff)">${esc(initials(me))}</span>
        <span class="sh-who"><b>${esc(me)} <i>(you)</i></b><small>Owner</small></span></div>`;
      if (!ms.length) { L.innerHTML = you; return; }
      L.innerHTML = you + ms.map((m) => `<div class="sh-p" data-e="${esc(m.email)}">
        <span class="cb-av" style="background:${esc(m.color)}">${esc(initials(m.email))}</span>
        <span class="sh-who"><b>${esc(m.email)}</b><small>${m.joined ? "Joined" : "Invited"}${m.role === "editor" ? `<label class="sh-ai" title="Let this person ask your AI to make changes on this site. It uses your AI plan."><input type="checkbox" data-ai ${m.ai ? "checked" : ""}> Can use AI</label>` : ""}</small></span>
        <span class="sh-sel sm"><select data-role aria-label="Role"><option value="editor" ${m.role === "editor" ? "selected" : ""}>Can edit</option><option value="viewer" ${m.role === "viewer" ? "selected" : ""}>Can view</option></select></span>
        <button type="button" class="sh-rm" data-rm aria-label="Remove ${esc(m.email)}" title="Remove">×</button></div>`).join("");
      L.querySelectorAll(".sh-p[data-e]").forEach((row) => {      // (not the "you" row: it has no role or remove)
        const e = row.dataset.e;
        row.querySelector("[data-role]").onchange = (ev) => act("set", { email: e, role: ev.target.value });
        const ai = row.querySelector("[data-ai]"); if (ai) ai.onchange = () => act("set", { email: e, ai: ai.checked });
        row.querySelector("[data-rm]").onclick = async () => { if (await gsConfirm(`${e} won't be able to open this site any more.`, { title: "Remove this person?", yes: "Remove", danger: true })) act("remove", { email: e }); };
      });
    };
    async function act(a, body) {
      const r = await fetch(`${P}/api/share/${a}`, { method: "POST", credentials: "same-origin", headers: { "X-GSW": "1", "Content-Type": "application/json" }, body: JSON.stringify(Object.assign({ site: SITE }, body)) });
      const d = await r.json().catch(() => ({}));
      if (!r.ok && d.upgrade && window.gsUpgrade) { gsUpgrade(d.message); load(); return null; }   // Free plan: you + 3 editors
      if (!r.ok) { msg(d.message || (r.status === 404 ? "This site couldn't be found. Reload the page and try again." : r.status === 401 ? "Please sign in again, then try." : "That didn't work. Try again."), true); load(); return null; }
      draw(d); return d;
    }
    // never stuck on "Loading…": a failed read says so, with a way to try again
    async function load() {
      const r = await fetch(`${P}/api/share?site=${encodeURIComponent(SITE)}`, { credentials: "same-origin" }).catch(() => null);
      if (r && r.ok) return draw(await r.json());
      const L = w.querySelector("#shList"); L.innerHTML = `<div class="sh-empty">Couldn't load who has access. <button type="button" class="linkbtn" id="shRetry">Try again</button></div>`;
      L.querySelector("#shRetry").onclick = () => { L.innerHTML = `<div class="sh-empty">Loading…</div>`; load(); };
    }
    w.querySelector("#shForm").onsubmit = (ev) => { ev.preventDefault(); invite(); };
    const invite = once(async () => {
      msg("");
      const em = w.querySelector("#shEmail"), role = w.querySelector("#shRole").value;
      const d = await act("invite", { email: em.value.trim(), role });
      if (d) { const who = em.value.trim(); em.value = "";
        if (d.mailed === false) msg("Added, but the email didn't send. Use Copy invite link and send it to them yourself.");
        else { msg(""); say(`Invited ${who}`); } }
    });
    // the link is known without asking the server (the same address it gives): Copy always has something to copy, and
    // where the clipboard is blocked the link is shown selected, ready to copy by hand
    const linkNow = () => link || (GS.ws && GS.ws.id && SITE ? `${location.origin}${P}/#/shared/${GS.ws.id}~${SITE}` : "");
    w.querySelector("#shCopy").onclick = async () => {
      const l = linkNow(); if (!l) return msg("The link isn't ready yet. Try again in a moment.", true);
      try { await navigator.clipboard.writeText(l); say("Invite link copied"); }
      catch (e) { const m = w.querySelector("#shMsg"); m.hidden = false; m.classList.remove("bad"); m.innerHTML = `<input class="sh-link" readonly value="${esc(l)}">`; const i = m.querySelector("input"); i.focus(); i.select(); }
    };
    setTimeout(() => w.querySelector("#shEmail").focus(), 20);
    load();
  }
  C.openShare = openShare;

  // ---------- "Shared with you": on the sites list and the first screens ----------
  C.drawShared = (m) => {
    const list = (m && m.signed_in && m.shared) || [];
    for (const [view, anchor] of [["vDash", ".dash-head"], ["vNew", null], ["vOnb", null]]) {
      const v = $(view); if (!v) continue;
      let box = v.querySelector(".shared-box");
      if (!list.length) { if (box) box.remove(); continue; }
      if (!box) {
        box = document.createElement("section"); box.className = "shared-box";
        // on the welcome steps it sits at the top of the main column: added to the page itself it became a third column and
        // squeezed the form into a strip (QA report 2026-11-14, #1)
        const inner = view === "vOnb" ? v.querySelector(".onb-main") : null;
        const a = anchor && v.querySelector(anchor); if (a) a.after(box); else if (inner) inner.prepend(box); else v.prepend(box);
      }
      box.innerHTML = `<h2>Shared with you</h2><div class="sh-cards">${list.map((s) => `<a class="sh-card" href="#/shared/${esc(s.id)}">
        <b>${esc(s.name)}</b><small>${esc(String(s.owner || "").split("@")[0])} · ${s.role === "editor" ? "you can edit" : "view only"}</small></a>`).join("")}</div>`;
    }
  };

  // ---------- the same site in several tabs of this browser (multi-tab editing) ----------
  // (2026-12-06: "Can we allow multiple editing from different browser tab on a single project? Just like live
  // collaboration idea?" — before, the second tab was locked.) The tabs talk to each other directly (BroadcastChannel: no
  // server work, nothing more for big sites): who is where, what each has selected or types in, and every change one makes
  // reaches the others at once. Saves still go through the workspace's 3-way merge (every site, since 2026-11-14), so two
  // tabs never overwrite each other; Undo takes back only this tab's own changes while another tab changed the site too.
  // Another device or browser has no channel: its changes come in by the 15 s check (soloCheck) and merge the same way.
  C.tab = (Math.random().toString(36).slice(2, 10) + Date.now().toString(36)).replace(/[^a-z0-9]/g, "").slice(0, 16);
  const tch = (() => { try { return new BroadcastChannel("gs-tabs2"); } catch (e) { return null; } })();
  C.multiTab = () => !!tch && enabled();
  C.tabsOn = false;
  const tabs = new Map();                          // other tab → { ws, site, page, sel, typing, at, n }
  let tabN = 0, otherAt = 0, mineAt = 0, mineKind = "";
  const inSite = () => typeof route === "function" && route() === "site" && !!(GS.ws && GS.ws.id && GS.site);
  const tabsHere = () => [...tabs.values()].filter((t) => GS.ws && t.ws === GS.ws.id && t.site === GS.site && Date.now() - t.at < (t.hidden ? 100000 : 12000));   // a hidden tab beats about once a minute
  function everyone() {                            // people on a shared site + my other tabs on this site
    const out = C.on ? C.people.slice() : [];
    for (const t of tabsHere()) out.push({ who: "tab:" + t.tab, tab: true, name: "Your other tab", color: PEER_COLORS[(t.n - 1) % PEER_COLORS.length], page: t.page, sel: t.sel, typing: t.typing });
    return out;
  }
  function tabSaid(t, extra) {
    if (!tch || !C.multiTab() || !GS.ws || !GS.ws.id || !GS.site) return;
    if (t !== "here" && t !== "bye" && t !== "saving") { fresh(); mineAt = Date.now(); if (t === "saved" || t === "css") mineKind = "save"; }
    try { tch.postMessage(Object.assign({ t, tab: C.tab, ws: GS.ws.id, site: GS.site }, extra || {})); } catch (e) {}
  }
  function here() {
    if (!C.multiTab()) return;
    if (!inSite() || !window.Editor) return tabSaid("bye");
    const hid = document.hidden;
    // alone (no other tab heard yet): only that this tab is here, nothing read from the page (a new tab asks, and gets the rest)
    if (!tabsHere().length) return tabSaid("here", { page: Editor.page, hidden: hid, sel: "", typing: "" });
    const d = doc(), ed = d && d.querySelector('[contenteditable="true"]');                    // a tab out of sight holds no selection or typing lock
    tabSaid("here", { page: Editor.page, hidden: hid, sel: hid ? "" : pathOf(Editor.cur && Editor.cur()), typing: ed && !hid ? pathOf(ed) : "" });
  }
  let tabT = null;
  const tabSoon = () => { if (!C.multiTab() || !tabsHere().length) return; clearTimeout(tabT); tabT = setTimeout(here, 120); };
  function tabsChanged() {
    const on = C.multiTab() && inSite() && tabsHere().length > 0, was = C.tabsOn;
    if (on !== C.tabsOn) { C.tabsOn = on; drawBar(); }
    // (the outlines only while another tab is here, or once to take them away: drawing reads the whole page, and a lone
    // tab on a 3 MB page did that every 4 s — speed gate 2026-12-06)
    if (on || was || C.on) drawPeers();
  }
  setInterval(() => { here(); for (const [k, t] of tabs) if (Date.now() - t.at > (t.hidden ? 110000 : 15000)) tabs.delete(k); tabsChanged(); }, 4000);
  addEventListener("hashchange", () => setTimeout(() => { here(); tabsChanged(); }, 50));
  // what Undo knows (another tab's last change, mine) belongs to one site: another site opened in this tab starts fresh
  const curKey = () => (GS.ws && GS.ws.id || "") + "/" + (GS.site || "");
  let stateKey = "";
  const fresh = () => { const k = curKey(); if (k !== stateKey) { stateKey = k; otherAt = mineAt = 0; mineKind = ""; } };
  document.addEventListener("visibilitychange", () => here());
  addEventListener("pagehide", () => { if (tch) try { tch.postMessage({ t: "bye", tab: C.tab }); } catch (e) {} });
  // what another tab changed: brought in here the way an invited editor's change is (never under typing or unsaved work)
  // the page here is fetched again once, a moment after the last change came in (a run of CMS cell edits or a menu save
  // and the pages written after it: one fetch), and only in the editor on screen: a hidden tab, Preview or a language
  // view catches up by the usual check when it comes back (soloCheck: same version → no fetch)
  let tabPgT = null;
  const tabPage = (ms) => { clearTimeout(tabPgT); tabPgT = setTimeout(() => {
    if (!window.Editor || document.hidden || Editor.mode !== "edit" || Editor.aiZone || (window.I18N && I18N.lang) || !(Editor.getDoc && Editor.getDoc())) return;
    refreshPage({ page: Editor.page, ver: null }); }, ms); };
  async function fromTab(kind) {
    if (/^(theme|theme\/adopt|looks)$/.test(kind)) { refreshTheme(); return refreshStyles(); }
    if (kind === "menu" || kind === "parts") {
      tabPage(1500);                               // the other pages are written just after the other tab's answer
      if (kind === "menu" && Editor._menuRefresh) Editor._menuRefresh();
      if (kind === "parts" && Editor.loadLib) Editor.loadLib();
      return;
    }
    if (/^cms/.test(kind)) { if (window.CMS && CMS.remote) CMS.remote(); return tabPage(1500); }
    if (kind === "page" || kind === "settings" || kind === "upload/remove" || kind === "seo/fix") {
      if (Editor.reloadFiles) Editor.reloadFiles();
      tabPage(300);
    }
  }
  if (tch) tch.onmessage = (ev) => {
    const m = ev.data || {};
    if (!m.tab || m.tab === C.tab || !C.multiTab()) return;
    if (m.t === "bye") { tabs.delete(m.tab); return tabsChanged(); }
    if (m.t === "here") {
      const old = tabs.get(m.tab), fresh = !old;
      tabs.set(m.tab, Object.assign({}, m, { at: Date.now(), n: old ? old.n : ++tabN }));
      if (fresh) here();                           // a tab just opened: it learns about this one at once
      return tabsChanged();
    }
    if (!(GS.ws && m.ws === GS.ws.id && m.site === GS.site) || !inSite() || !window.Editor) return;
    const t = tabs.get(m.tab); if (t) t.at = Date.now();
    fresh(); otherAt = Date.now();
    if (m.t === "saving") return;                    // (only that a change is on its way: Undo here knows)
    if (m.t === "saved") {
      if (m.page === Editor.page && m.ver !== C.version(m.page) && !document.hidden && Editor.mode === "edit" && !(window.I18N && I18N.lang)) refreshPage({ page: m.page, ver: m.ver || null });
      else if (m.parts && m.page !== Editor.page) tabPage(2000);     // a header / footer changed there: this page gets it a moment later
      return;
    }
    if (m.t === "css") return refreshStyles();
    if (m.t === "chg" && typeof m.kind === "string") return fromTab(m.kind);
  };
  // the panels' own saves (Menu, Styles, CMS, components, pages, settings): seen as they go out, told to the other tabs
  // (only watched: the request itself is untouched)
  const KINDS = /\/w\/[^/?#]+\/api\/(menu|theme|theme\/adopt|looks|cms|cms\/schema|cms\/field|cms\/csv|parts|page|settings|seo\/fix|upload\/remove)(?:[?#]|$)/;
  if (window.fetch && tch) {
    const f0 = window.fetch;
    window.fetch = function (u, o) {
      try { if (o && /^post$/i.test(o.method || "") && typeof u === "string" && KINDS.test(u) && C.multiTab()) tabSaid("saving"); } catch (e) {}
      const pr = f0.apply(this, arguments);
      try {
        const m = o && /^post$/i.test(o.method || "") && typeof u === "string" && KINDS.exec(u);
        if (m && C.multiTab()) { const k = m[1]; pr.then((r) => { if (r && r.ok) { fresh(); mineKind = k; tabSaid("chg", { kind: k }); } }, () => {}); }
      } catch (e) {}
      return pr;
    };
  }
  // Undo in this tab: while another tab changed the site too (or did in the last 10 minutes), only this tab's own page and
  // style changes are taken back (the workspace keeps them per tab). A Menu / Styles / CMS change made here last, with
  // nothing from another tab since, goes back the usual way.
  C.otherAt = () => { fresh(); return otherAt; };
  C.tabsBusy = () => { fresh(); return !C.on && C.multiTab() && !!otherAt && (C.tabsOn || Date.now() - otherAt < 600000); };
  C.tabUndo = async () => {
    if (!C.tabsBusy()) return false;
    const top = window.Editor && Editor.undoStack && Editor.undoStack[Editor.undoStack.length - 1];
    if (mineKind && mineKind !== "save" && !(top && top.t > mineAt)) {    // (a page edit made since is the one to take back)           // a panel change (Menu, Styles, CMS, a page added or deleted…)
      if (otherAt < mineAt) return false;          // my panel change is still the site's last change: the usual Undo
      say("Another tab changed the site after your last change here. Change it back in its panel, or Undo in that tab."); return true;
    }
    return C.undo(true);
  };
  // a page that took in another tab's change: the quick Undo's saved copies of it are from before, so they go (else an
  // Undo here would put the other tab's change back out)
  const dropQuick = () => { if (window.Editor && Array.isArray(Editor.undoStack)) Editor.undoStack.length = 0; };

  // ---------- Undo: only my own last change ----------
  C.undo = async (tab) => {
    if (!C.on && !tab) return false;
    if (C.readOnly) { say("You can view this site. Ask its owner to make you an Editor to change it."); return true; }
    if (window.Inspector && Inspector.flush) await Inspector.flush();
    await Editor.flush();
    const r = await api(tab ? `undo?mine=1&tab=${C.tab}` : "undo?mine=1", { method: "POST", body: "{}" }); const d = await r.json().catch(() => ({}));
    if (tab && d.ok) { mineAt = Date.now(); mineKind = "save"; tabSaid("saved", { page: d.page, ver: d.ver || "", parts: /data-gs-part=/.test(d.text || "") }); }
    if (!d.ok) { say(d.error === "changed_since" ? (tab ? "That part was changed in another tab after you, so it stays as it is now." : "Someone changed that part after you, so it stays as they made it.") : d.error === "too_old" ? "That change is too old to undo." : tab ? "There's nothing of yours to undo in this tab." : "There's nothing of yours to undo here."); return true; }
    if (d.page === "gs-edits.css" && d.css_undo) {              // my style change back: the editor merges and saves it
      const back = C.mergeEdits(editsOf(d.css_undo.after), editsOf(d.css_undo.before));
      C.cssUndoing = true;                                      // that save is an Undo, not a new change to undo later
      Inspector.setEdits(back); if (Inspector.apply) Inspector.apply(); if (Inspector.persist) Inspector.persist();
      say("Undone: your last style change is back as it was."); return true;
    }
    if (d.page === Editor.page && d.text) {
      if (applyHtml(d.text)) C.ver[vk(d.page)] = d.ver;
      else Editor.load();
    }
    say("Undone: your last change is back as it was.");
    return true;
  };
  // a guest's sign-in (the composer, AI pickers, sign-ins) never belongs to the owner's workspace
  C.guestAi = () => !!(GS.ws && GS.ws.shared && GS.ws.shared.ai);
  addEventListener("pagehide", () => { if (C.on && C.at) try { fetch(`${P}/w/${C.at.id}/api/collab/bye`, { method: "POST", keepalive: true, credentials: "same-origin", headers: { "X-GSW": "1", "Content-Type": "application/json", "X-GS-Site": C.at.site || "" }, body: "{}" }); } catch (e) {} });
})();
