// Saved order + folders for colours, text styles and sizes in Styles (G2, step 4, 2026-11-22: "Drag to reorder
// styles, plus folders for styles: a saved order and groups for colours, text styles and sizes").
// Offered only when the workspace lists "styleorder" (GS.can, wsd.CAPS): an older workspace = exactly today's Styles panel.
//  · the order lives in theme.css's gs-order note (ws/gstheme.py); the panel keeps its own copy (raw), changes it at once and
//    sends small operations (order_ops) with the next style save, never whole lists, so two editors moving different styles
//    both keep their move and a move never sends any style's settings
//  · folder open / closed is per person, in this browser (the owner's decision 4), never saved into the site
//  · the same rules as the server: a style the list doesn't have yet (new, AI-made) follows in today's order, and the
//    server's answer (the order as saved) replaces the copy
//  · drag = pointer events from the grip (the real mouse, so it is testable), Alt+↑ / Alt+↓ the keyboard way, ⋯ menu items
(() => {
  const SO = window.StyleOrder = {};
  const KINDS = ["colors", "text", "sizes"];
  SO.on = () => !!(window.GS && typeof GS.can === "function" && GS.can("styleorder"));
  const esc = (s) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
  const fname = (v) => String(v || "").replace(/[^\w\s&'()·-]/g, "").slice(0, 30).trim() || "Folder";      // like gstheme.folder_name
  let raw = {};                    // kind → {order: [...keys and folder ids, canonical], folders: [{id, name}], in: {key: folder id}}
  let ops = [], inflight = [];     // moves not saved yet / being saved
  const lastDef = {};              // each kind's default order the panel last drew (to re-apply moves over the server's answer)
  SO.renaming = null;              // the folder whose name is being typed

  // ---------- the model (mirrors gstheme._canon / apply_order_ops) ----------
  const fromView = (v) => { const out = {};
    Object.entries(v || {}).forEach(([k, d]) => { if (!KINDS.includes(k) || !d) return;
      const order = [], inn = {}, fs = (d.folders || []).map((f) => ({ id: f.id, name: f.name }));
      (d.list || []).forEach((x) => { order.push(x); const f = (d.folders || []).find((y) => y.id === x); if (f) (f.items || []).forEach((key) => { order.push(key); inn[key] = x; }); });
      out[k] = { order, folders: fs, in: inn }; });
    return out; };
  function canon(d, def) {
    const fids = d.folders.map((f) => f.id), seq = [];
    d.order.forEach((x) => { if (!seq.includes(x)) seq.push(x); });
    fids.forEach((f) => { if (!seq.includes(f)) seq.push(f); });
    def.forEach((k) => { if (!seq.includes(k)) seq.push(k); });
    const inn = {}; Object.entries(d.in || {}).forEach(([k, f]) => { if (seq.includes(k) && fids.includes(f)) inn[k] = f; });
    const out = []; seq.forEach((x) => { if (fids.includes(x)) { out.push(x); seq.forEach((k) => { if (inn[k] === x) out.push(k); }); } else if (!(x in inn)) out.push(x); });
    return { order: out, folders: d.folders.map((f) => ({ ...f })), in: inn };
  }
  const arrange = (kind, def) => { lastDef[kind] = def.slice(); return canon(raw[kind] || { order: [], folders: [], in: {} }, def); };
  function apply(kind, op, def) {
    const d = arrange(kind, def), seq = d.order, fids = d.folders.map((f) => f.id), before = op.before;
    const put = (x, folder) => {
      if (before && seq.includes(before) && before !== x) seq.splice(seq.indexOf(before), 0, x);
      else if (folder) { let last = seq.indexOf(folder); seq.forEach((y, i) => { if (d.in[y] === folder) last = i; }); seq.splice(last + 1, 0, x); }
      else seq.push(x);
    };
    if (op.op === "move" && op.key && !fids.includes(op.key)) {
      const folder = fids.includes(op.folder) ? op.folder : null;
      if (seq.includes(op.key)) seq.splice(seq.indexOf(op.key), 1);
      if (folder) d.in[op.key] = folder; else delete d.in[op.key];
      put(op.key, folder);
    } else if (op.op === "fadd" && /^#f[a-z0-9]{1,8}$/.test(op.id) && !fids.includes(op.id) && fids.length < 50) { d.folders.push({ id: op.id, name: fname(op.name) }); put(op.id, null); }
    else if (op.op === "fren" && fids.includes(op.id)) d.folders.find((f) => f.id === op.id).name = fname(op.name);
    else if (op.op === "fmove" && fids.includes(op.id)) { seq.splice(seq.indexOf(op.id), 1); put(op.id, null); }
    else if (op.op === "fdel" && fids.includes(op.id)) { seq.splice(seq.indexOf(op.id), 1); d.folders = d.folders.filter((f) => f.id !== op.id); Object.keys(d.in).forEach((k) => { if (d.in[k] === op.id) delete d.in[k]; }); }
    else return false;
    raw[kind] = canon(d, def); return true;
  }
  // one change, shown at once and kept for the next save
  SO.op = (kind, op, def) => { if (!apply(kind, op, def || lastDef[kind] || [])) return false; ops.push({ k: kind, ...op }); return true; };
  SO.load = (view) => { if (ops.length || inflight.length) return; raw = fromView(view); };
  SO.has = (kind) => !!raw[kind];
  SO.dirty = () => ops.length > 0;
  SO.take = () => { inflight = ops; ops = []; return inflight.slice(); };
  SO.saved = (view) => { if (view && typeof view === "object") { raw = fromView(view); ops.forEach((o) => apply(o.k, o, lastDef[o.k] || [])); } inflight = []; };
  SO.failed = () => { ops = inflight.concat(ops); inflight = []; };
  SO.folders = (kind) => (raw[kind] ? raw[kind].folders : []);
  SO.folderOf = (kind, key) => (raw[kind] && raw[kind].in[key]) || null;
  SO.view = (kind, def) => { const d = arrange(kind, def), fids = d.folders.map((f) => f.id);
    return { top: d.order.filter((x) => fids.includes(x) || !(x in d.in)), folders: d.folders.map((f) => ({ ...f, items: d.order.filter((k) => d.in[k] === f.id) })), d }; };
  // keys in the saved order, folders' styles in place (pickers elsewhere: display only)
  SO.sort = (kind, keys) => { if (!SO.on() || !raw[kind]) return keys.slice(); const d = canon(raw[kind], keys), pos = new Map(d.order.map((k, i) => [k, i]));
    return keys.slice().sort((a, b) => (pos.has(a) ? pos.get(a) : 1e6) - (pos.has(b) ? pos.get(b) : 1e6)); };
  // the item after `key` at its own level (in its folder, or the top level); null = it is the last
  const nextIn = (kind, key, def) => { const v = SO.view(kind, def), f = v.d.in[key], list = f ? v.folders.find((x) => x.id === f).items : v.top, i = list.indexOf(key);
    return i >= 0 && i + 1 < list.length ? list[i + 1] : null; };
  SO.nextIn = (kind, key) => nextIn(kind, key, lastDef[kind] || []);
  // a copy goes right below its original, in the same folder
  SO.placeAfter = (kind, orig, nk) => { if (!SO.on()) return; const def = (lastDef[kind] || []).concat(lastDef[kind] && lastDef[kind].includes(nk) ? [] : [nk]);
    if (!def.includes(orig)) return; SO.op(kind, { op: "move", key: nk, folder: SO.folderOf(kind, orig), before: nextIn(kind, orig, def) }, def); };

  // ---------- folder open / closed: per person, this browser ----------
  const fk = (kind, id) => `gsw_fold:${(window.GS && GS.site) || ""}:${kind}:${id}`;
  SO.isOpen = (kind, id) => { try { return localStorage.getItem(fk(kind, id)) !== "0"; } catch (e) { return true; } };
  SO.setOpen = (kind, id, on) => { try { if (on) localStorage.removeItem(fk(kind, id)); else localStorage.setItem(fk(kind, id), "0"); } catch (e) {} };
  SO.expandTo = (kind, key) => { const f = SO.folderOf(kind, key); if (f && !SO.isOpen(kind, f)) { SO.setOpen(kind, f, true); return true; } return false; };

  // ---------- drawing ----------
  const GRIP = '<svg viewBox="0 0 10 16" width="8" height="13" fill="currentColor" aria-hidden="true"><circle cx="2.5" cy="3" r="1.3"/><circle cx="7.5" cy="3" r="1.3"/><circle cx="2.5" cy="8" r="1.3"/><circle cx="7.5" cy="8" r="1.3"/><circle cx="2.5" cy="13" r="1.3"/><circle cx="7.5" cy="13" r="1.3"/></svg>';
  const CHEV = '<svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 6l6 6-6 6"/></svg>';
  const FOLD = '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round" aria-hidden="true"><path d="M3.5 7.5a2 2 0 0 1 2-2h3.6l2 2h7.4a2 2 0 0 1 2 2v7a2 2 0 0 1-2 2h-13a2 2 0 0 1-2-2z"/></svg>';
  const FOLDPLUS = '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3.5 7.5a2 2 0 0 1 2-2h3.6l2 2h7.4a2 2 0 0 1 2 2v7a2 2 0 0 1-2 2h-13a2 2 0 0 1-2-2z"/><path d="M12 11v5M9.5 13.5h5"/></svg>';
  const DOTS = '<svg viewBox="0 0 24 24" width="15" height="15" fill="currentColor" aria-hidden="true"><circle cx="5.5" cy="12" r="1.6"/><circle cx="12" cy="12" r="1.6"/><circle cx="18.5" cy="12" r="1.6"/></svg>';
  const grip = (label) => `<span class="so-grip" data-so-grip role="button" tabindex="0" title="Drag to reorder (Alt+↑ / Alt+↓)" aria-label="Move ${esc(label)}. Alt plus arrow up or down">${GRIP}</span>`;
  // a row of the panel, marked for moving: data-so-k on its own first tag and a grip inside it (rows keep their classes,
  // their data-* names and their place in the DOM, so every existing lookup still finds them)
  SO.row = (kind, key, html, label, loose) => !html ? "" : html.replace(/^(\s*<[a-z]+)([^>]*)>/i, (m, a, b) => `${a}${b} data-so-k="${esc(key)}" data-so-kind="${kind}"${loose ? " data-so-loose" : ""}>${grip(label || key)}`);
  // a whole list: rows at the top level and folders (header + their rows; a closed folder's rows are drawn hidden, never left out)
  SO.list = (kind, def, rowHtml, labelOf) => {
    const v = SO.view(kind, def);
    const rowOf = (k) => SO.row(kind, k, rowHtml(k), labelOf ? labelOf(k) : k);
    return v.top.map((x) => { const f = v.folders.find((y) => y.id === x); if (!f) return rowOf(x);
      const rows = f.items.map(rowOf).filter(Boolean), open = SO.isOpen(kind, f.id), ren = SO.renaming === kind + f.id;
      return `<div class="so-f${open ? " open" : ""}" data-so-f="${esc(f.id)}" data-so-kind="${kind}">
        <div class="so-fh">${grip("folder " + f.name)}<button type="button" class="so-ft" data-so-ft="${esc(f.id)}" aria-expanded="${open}" title="${open ? "Close" : "Open"} this folder (F2 renames)"><span class="so-chev">${CHEV}</span>${FOLD}${ren ? "" : `<b>${esc(f.name)}</b>`}</button>${ren ? `<input class="sty-name so-fn" data-so-fn="${esc(f.id)}" value="${esc(f.name)}" maxlength="30" aria-label="Folder name">` : ""}<i class="so-n" title="${rows.length} style${rows.length === 1 ? "" : "s"}">${rows.length}</i><button type="button" class="so-fm" data-so-fm="${esc(f.id)}" title="Rename or delete this folder" aria-label="More for this folder">${DOTS}</button></div>
        <div class="so-fb"${open ? "" : " hidden"}>${rows.join("") || `<p class="so-empty">Drag styles here</p>`}</div></div>`; }).join("");
  };
  SO.newBtn = (kind) => SO.on() ? `<button type="button" class="sty-add so-add" data-so-new="${kind}" title="New folder" aria-label="New folder">${FOLDPLUS}</button>` : "";
  SO.liveHtml = () => `<p class="so-live" aria-live="polite"></p>`;

  // ---------- wiring (once per panel host; the newest options win) ----------
  // o = { redraw(), label(kind, key), def(kind) → today's keys, delMany(kind, keys), addIn(kind) → new key }
  let cur = null;
  SO.wire = (host, o) => {
    if (!SO.on() || !host) return; host._so = o; cur = o;
    if (host._soWired) return; host._soWired = true;
    host.addEventListener("pointerdown", (e) => { const g = e.target.closest && e.target.closest("[data-so-grip]"); if (g && host.contains(g) && e.button === 0) startDrag(host, g, e); }, true);
    host.addEventListener("click", (e) => {
      const g = e.target.closest("[data-so-grip]"); if (g) { e.preventDefault(); e.stopPropagation(); return; }     // a grip inside a colour row never opens its picker
      const t = e.target.closest("[data-so-ft]"); if (t) { e.preventDefault(); const f = t.closest("[data-so-f]"); SO.setOpen(f.dataset.soKind, f.dataset.soF, !SO.isOpen(f.dataset.soKind, f.dataset.soF)); host._so.redraw(); focusIn(host, f.dataset.soKind, null, f.dataset.soF, "[data-so-ft]"); return; }
      const m = e.target.closest("[data-so-fm]"); if (m) { e.preventDefault(); e.stopPropagation(); const f = m.closest("[data-so-f]"), r = m.getBoundingClientRect(); folderMenu(host, f.dataset.soKind, f.dataset.soF, r.left, r.bottom + 4); return; }
      const n = e.target.closest("[data-so-new]"); if (n) { e.preventDefault(); SO.newFolder(host, n.dataset.soNew); }
    });
    host.addEventListener("contextmenu", (e) => { const h = e.target.closest(".so-fh"); if (!h) return; e.preventDefault(); e.stopPropagation(); const f = h.closest("[data-so-f]"); folderMenu(host, f.dataset.soKind, f.dataset.soF, e.clientX, e.clientY); }, true);
    host.addEventListener("keydown", (e) => {
      const fn = e.target.closest && e.target.closest("[data-so-fn]");
      if (fn) { e.stopPropagation(); if (e.key === "Enter") { e.preventDefault(); commitName(host, fn); } if (e.key === "Escape") { e.preventDefault(); SO.renaming = null; host._so.redraw(); } return; }
      const it = e.target.closest && e.target.closest("[data-so-k]:not([data-so-loose]), [data-so-f]");
      if (!it || !host.contains(it)) return;
      if (e.altKey && (e.key === "ArrowUp" || e.key === "ArrowDown") && !e.target.closest("[data-so-fb] input:not([type=color])")) {
        e.preventDefault(); e.stopPropagation(); SO.moveBy(host, it.dataset.soKind, it.dataset.soK || it.dataset.soF, e.key === "ArrowUp" ? -1 : 1, !it.dataset.soK); return; }
      if (it.dataset.soF && e.target.closest(".so-fh")) {
        if (e.key === "F2") { e.preventDefault(); SO.renaming = it.dataset.soKind + it.dataset.soF; host._so.redraw(); focusName(host, it.dataset.soF); }
      }
      if (e.target.matches("[data-so-grip]") && (e.key === "Enter" || e.key === " ")) e.preventDefault();
    }, true);
    host.addEventListener("focusout", (e) => { const fn = e.target.closest && e.target.closest("[data-so-fn]"); if (fn) commitName(host, fn, true); });
  };
  // a folder's typed name: Enter or leaving the box keeps it
  function commitName(host, fn, later) {
    const f = fn.closest("[data-so-f]"); if (!f) return;
    const kind = f.dataset.soKind, id = fn.dataset.soFn, v = fname(fn.value), was = (SO.folders(kind).find((x) => x.id === id) || {}).name;
    if (SO.renaming !== kind + id) return;
    SO.renaming = null; if (v !== was) { SO.op(kind, { op: "fren", id, name: v }); host._so.changed && host._so.changed(); }
    if (later) setTimeout(() => host._so.redraw(), 0); else { host._so.redraw(); focusIn(host, kind, null, id, "[data-so-ft]"); }
  }
  const focusName = (host, id) => { const i = host.querySelector(`[data-so-fn="${CSS.escape(id)}"]`); if (i) { i.focus(); i.select(); } };
  function focusIn(host, kind, key, fid, sel) {
    const it = key ? host.querySelector(`[data-so-kind="${kind}"][data-so-k="${CSS.escape(key)}"]`) : host.querySelector(`[data-so-kind="${kind}"][data-so-f="${CSS.escape(fid)}"]`);
    const t = it && (it.querySelector(sel || "[data-so-grip]")); if (t) { t.focus({ preventScroll: true }); try { it.scrollIntoView({ block: "nearest" }); } catch (e) {} }
  }
  const say = (host, t) => { const l = host.querySelector(".so-live"); if (l) { l.textContent = ""; setTimeout(() => { l.textContent = t; }, 30); } };
  const nameOf = (host, kind, key) => { if (/^#f/.test(key)) return "Folder " + ((SO.folders(kind).find((f) => f.id === key) || {}).name || ""); try { return host._so.label(kind, key) || key; } catch (e) { return key; } };
  const done = (host, kind, key, text) => { host._so.changed && host._so.changed(); host._so.redraw(); focusIn(host, kind, /^#f/.test(key) ? null : key, key); if (text) say(host, text); };

  // ---------- the keyboard way and the ⋯ items: one place up / down, in and out of folders at their edges ----------
  SO.moveBy = (host, kind, key, dir, isF) => {
    const def = host._so.def(kind), v = SO.view(kind, def);
    const shown = new Set([...host.querySelectorAll(`[data-so-kind="${kind}"][data-so-k]:not([data-so-loose])`)].map((x) => x.dataset.soK));
    const vis = (l) => l.filter((x) => /^#f/.test(x) || shown.has(x));
    const top = vis(v.top), fo = (id) => v.folders.find((f) => f.id === id);
    let op = null, what = "";
    if (isF) {
      const i = top.indexOf(key); if (i < 0) return false;
      if (dir < 0 && i > 0) { op = { op: "fmove", id: key, before: top[i - 1] }; what = "moved above " + nameOf(host, kind, top[i - 1]); }
      if (dir > 0 && i < top.length - 1) { op = { op: "fmove", id: key, before: top[i + 2] || null }; what = "moved below " + nameOf(host, kind, top[i + 1]); }
    } else {
      const f = v.d.in[key];
      if (f) {
        const m = vis(fo(f).items), i = m.indexOf(key);
        if (dir < 0) op = i > 0 ? { op: "move", key, folder: f, before: m[i - 1] } : { op: "move", key, folder: null, before: f };
        else op = i < m.length - 1 ? { op: "move", key, folder: f, before: m[i + 2] || null } : { op: "move", key, folder: null, before: top[top.indexOf(f) + 1] || null };
        what = i === (dir < 0 ? 0 : m.length - 1) ? "moved out of " + nameOf(host, kind, f) : "moved " + (dir < 0 ? "above " + nameOf(host, kind, m[i - 1]) : "below " + nameOf(host, kind, m[i + 1]));
      } else {
        const i = top.indexOf(key); if (i < 0) return false;
        const nb = top[i + dir];
        if (nb && /^#f/.test(nb)) { const items = fo(nb).items; op = { op: "move", key, folder: nb, before: dir < 0 ? null : items[0] || null }; what = "moved into " + nameOf(host, kind, nb); SO.setOpen(kind, nb, true); }
        else if (nb) { op = { op: "move", key, folder: null, before: dir < 0 ? nb : top[i + 2] || null }; what = "moved " + (dir < 0 ? "above " : "below ") + nameOf(host, kind, nb); }
      }
    }
    if (!op || !SO.op(kind, op, def)) return false;
    done(host, kind, key, nameOf(host, kind, key) + " " + what); return true;
  };
  // the ⋯ / right-click items of a style row (after its own Find / Rename / Duplicate / Delete)
  SO.menuItems = (host, kind, key) => {
    if (!SO.on() || !host || !host._so) return [];
    const f = SO.folderOf(kind, key), fs = SO.folders(kind);
    const items = [{ label: "Move up", icon: "up", run: () => SO.moveBy(host, kind, key, -1) }, { label: "Move down", icon: "down", run: () => SO.moveBy(host, kind, key, 1) },
      { label: "Move to folder…", icon: "folder", run: () => { const r = (host.querySelector(`[data-so-kind="${kind}"][data-so-k="${CSS.escape(key)}"]`) || host).getBoundingClientRect();
        window.Editor.miniMenu(r.left + 20, r.top + 20, "Move to folder", [...fs.filter((x) => x.id !== f).map((x) => ({ label: x.name, icon: "folder", run: () => into(x.id) })),
          { label: "New folder", icon: "folder", run: () => { const id = SO.newFolder(host, kind, true); if (id) into(id, true); } }]); } }];
    if (f) items.push({ label: "Remove from folder", icon: "folder", run: () => { const def = host._so.def(kind), v = SO.view(kind, def); if (SO.op(kind, { op: "move", key, folder: null, before: v.top[v.top.indexOf(f) + 1] || null }, def)) done(host, kind, key, nameOf(host, kind, key) + " moved out of " + nameOf(host, kind, f)); } });
    function into(id, quiet) { const def = host._so.def(kind); SO.setOpen(kind, id, true); if (SO.op(kind, { op: "move", key, folder: id, before: null }, def)) done(host, kind, key, quiet ? "" : nameOf(host, kind, key) + " moved into " + nameOf(host, kind, id)); }
    return items;
  };
  // a new folder: at the top of its section, its name ready to type
  SO.newFolder = (host, kind, noRename) => {
    const def = host._so.def(kind), v = SO.view(kind, def), n = v.folders.length + 1;
    let id; do { id = "#f" + Math.random().toString(36).slice(2, 8).replace(/[^a-z0-9]/g, "0"); } while (v.folders.some((f) => f.id === id));
    const shown = [...host.querySelectorAll(`[data-so-kind="${kind}"][data-so-k]:not([data-so-loose]), [data-so-kind="${kind}"][data-so-f]`)].map((x) => x.dataset.soK || x.dataset.soF);
    if (!SO.op(kind, { op: "fadd", id, name: "Folder " + n, before: v.top.find((x) => shown.includes(x)) || v.top[0] || null }, def)) return null;
    SO.setOpen(kind, id, true);
    if (!noRename) SO.renaming = kind + id;
    host._so.changed && host._so.changed(); host._so.redraw();
    if (!noRename) focusName(host, id);
    return id;
  };
  function folderMenu(host, kind, id, x, y) {
    const v = SO.view(kind, host._so.def(kind)), f = v.folders.find((z) => z.id === id); if (!f) return;
    const shown = new Set([...host.querySelectorAll(`[data-so-f="${CSS.escape(id)}"] [data-so-k]`)].map((r) => r.dataset.soK)), mine = f.items.filter((k) => shown.has(k));
    const items = [{ label: "Rename", icon: "text", run: () => { SO.renaming = kind + id; SO.setOpen(kind, id, true); host._so.redraw(); focusName(host, id); } }];
    if (host._so.addIn) items.push({ label: "Add style here", icon: "folder", run: () => { const k = host._so.addIn(kind); if (!k) return; SO.setOpen(kind, id, true); SO.op(kind, { op: "move", key: k, folder: id, before: null }); host._so.redraw(); host._so.focusNew && host._so.focusNew(kind, k); } });
    // deleting a folder keeps its styles (they move out, where the folder was); deleting them too is its own, red item
    items.push({ label: "Delete folder", icon: "del", danger: true, run: async () => {
      if (mine.length && !(await window.gsConfirm(`Its ${mine.length} style${mine.length === 1 ? "" : "s"} stay, where the folder was.`, { title: `Delete folder “${f.name}”?`, yes: "Delete folder", no: "Cancel" }))) return;
      if (SO.op(kind, { op: "fdel", id })) done(host, kind, mine[0] || null, `Folder ${f.name} deleted, its styles kept`); } });
    if (mine.length && host._so.delMany) items.push({ label: `Delete folder and its ${mine.length} style${mine.length === 1 ? "" : "s"}`, icon: "del", danger: true, run: async () => {
      if (!(await window.gsConfirm(`${mine.length} style${mine.length === 1 ? "" : "s"} go too. Layers that use them keep their look.`, { title: `Delete “${f.name}” and its styles?`, yes: "Delete all", danger: true }))) return;
      SO.op(kind, { op: "fdel", id }); await host._so.delMany(kind, mine); host._so.changed && host._so.changed(); host._so.redraw(); } });
    window.Editor.miniMenu(x, y, f.name, items);
  }

  // ---------- drag with the mouse (pointer events from the grip) ----------
  function startDrag(host, g, e0) {
    const it = g.closest("[data-so-k], [data-so-f]"); if (!it) return;
    e0.preventDefault(); e0.stopPropagation();
    const kind = it.dataset.soKind, key = it.dataset.soK || it.dataset.soF, isF = !it.dataset.soK, x0 = e0.clientX, y0 = e0.clientY;
    let on = false, tgt = null, line = null, hold = null, holdT = 0, scrollT = 0, lastY = y0;
    const sc = host.closest(".drawer-body") || host;
    const clear = () => { host.querySelectorAll(".so-into").forEach((x) => x.classList.remove("so-into")); };
    const find = (x, y) => {
      const el = document.elementFromPoint(x, y); if (!el || !host.contains(el)) return null;
      const def = host._so.def(kind);
      const fh = el.closest(`[data-so-kind="${kind}"][data-so-f] > .so-fh`), fb = el.closest(`[data-so-kind="${kind}"][data-so-f] > .so-fb`);
      let row = el.closest(`[data-so-kind="${kind}"][data-so-k]:not([data-so-loose])`);
      if (isF) {         // a folder moves among the top-level items
        const fe = el.closest(`[data-so-kind="${kind}"][data-so-f]`); const t = fe || (row && !row.closest("[data-so-f]") ? row : null); if (!t) return null;
        const id = t.dataset.soF || t.dataset.soK; if (id === key) return null;
        const r = t.getBoundingClientRect(), after = y > r.top + r.height / 2, v = SO.view(kind, def);
        return { op: { op: "fmove", id: key, before: after ? v.top[v.top.indexOf(id) + 1] || null : id }, line: [r.left, after ? r.bottom : r.top, r.width] };
      }
      if (fh) { const fe = fh.parentElement, id = fe.dataset.soF, r = fh.getBoundingClientRect();
        if (y < r.top + r.height * 0.3) return { op: { op: "move", key, folder: null, before: id }, line: [r.left, r.top, r.width] };
        return { op: { op: "move", key, folder: id, before: null }, into: fh, open: id }; }
      if (!row && fb) { const id = fb.parentElement.dataset.soF; return { op: { op: "move", key, folder: id, before: null }, into: fb.parentElement.querySelector(".so-fh") }; }
      if (!row || row.dataset.soK === key) return null;
      const rk = row.dataset.soK, f = SO.folderOf(kind, rk), r = row.getBoundingClientRect(), after = y > r.top + r.height / 2;
      return { op: { op: "move", key, folder: f, before: after ? nextIn(kind, rk, def) : rk }, line: [r.left, after ? r.bottom : r.top, r.width] };
    };
    const show = () => {
      clear(); if (line) line.hidden = true; if (!tgt) return;
      if (tgt.into) tgt.into.classList.add("so-into");
      if (tgt.line) { if (!line) { line = document.createElement("div"); line.className = "so-line"; document.body.appendChild(line); }
        line.hidden = false; line.style.left = tgt.line[0] + "px"; line.style.top = (tgt.line[1] - 1) + "px"; line.style.width = tgt.line[2] + "px"; }
    };
    const move = (e) => {
      if (!on) { if (Math.hypot(e.clientX - x0, e.clientY - y0) < 4) return; on = true; it.classList.add("so-dragging"); document.body.classList.add("so-busy");
        scrollT = setInterval(() => { const r = sc.getBoundingClientRect(); if (lastY < r.top + 36) sc.scrollTop -= 12; else if (lastY > r.bottom - 36) sc.scrollTop += 12; }, 30); }
      e.preventDefault(); lastY = e.clientY;
      tgt = find(e.clientX, e.clientY); show();
      // hovering a closed folder opens it (600 ms)
      const op_ = tgt && tgt.open && !SO.isOpen(kind, tgt.open) ? tgt.open : null;
      if (op_ !== hold) { clearTimeout(holdT); hold = op_; if (op_) holdT = setTimeout(() => { SO.setOpen(kind, op_, true); host._so.redraw(); }, 600); }
    };
    const end = (e, cancel) => {
      document.removeEventListener("pointermove", move, true); document.removeEventListener("pointerup", up, true); document.removeEventListener("keydown", esc_, true);
      clearInterval(scrollT); clearTimeout(holdT); clear(); if (line) line.remove(); document.body.classList.remove("so-busy");
      const me = host.querySelector(isF ? `[data-so-kind="${kind}"][data-so-f="${CSS.escape(key)}"]` : `[data-so-kind="${kind}"][data-so-k="${CSS.escape(key)}"]`); if (me) me.classList.remove("so-dragging");
      if (!on) return;
      const swallow = (ev) => { ev.preventDefault(); ev.stopPropagation(); }; document.addEventListener("click", swallow, true); setTimeout(() => document.removeEventListener("click", swallow, true), 0);
      if (cancel || !tgt) return;
      if (tgt.op.folder) SO.setOpen(kind, tgt.op.folder, true);
      if (SO.op(kind, tgt.op, host._so.def(kind))) done(host, kind, key, nameOf(host, kind, key) + " moved");
    };
    const up = (e) => end(e, false), esc_ = (e) => { if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); end(e, true); } };
    document.addEventListener("pointermove", move, true); document.addEventListener("pointerup", up, true); document.addEventListener("keydown", esc_, true);
  }
})();
