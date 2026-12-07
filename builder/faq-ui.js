// The FAQ in the visual builder (2026-11-08: block 2 of the ready-blocks plan). The FAQ is drawn by gsfaq.js (the
// same file the AI uses); its questions and answers are ordinary page text, edited by double-clicking like anything else.
// This file adds: FaqUI.build() for the Blocks panel, the "FAQ" card when the FAQ is picked (its questions as a list to
// open, add, move, duplicate and remove; one open at a time, first one open, icon, columns, look, Google FAQ data) and a
// small "Question" card when a question or answer is picked. Opening answers here is only for editing: the page keeps
// how they start (the editor's data-gs-ed-open0 mark, put back on save).
(function () {
  const esc = (s) => String(s ?? "").replace(/[&<>"'`]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;", "`": "&#96;" })[c]);
  const E = () => window.Editor, I = () => window.Inspector, F = () => window.GSFaq;
  const FU = window.FaqUI = {};
  const say = (m) => { if (window.toast) toast(m); };
  const ICON = (p, w) => `<svg viewBox="0 0 24 24" width="${w || 14}" height="${w || 14}" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${p}</svg>`;
  const ARROW = ICON('<path d="M9 6l6 6-6 6" stroke-width="1.6"/>');
  const Q_IC = ICON('<circle cx="12" cy="12" r="8.5"/><path d="M9.8 9.6a2.3 2.3 0 0 1 4.4.9c0 1.6-2.2 2-2.2 3.3M12 16.6h.01"/>');

  // ---------- a new FAQ (the Blocks panel) ----------
  function ensureHead(d) {
    d = d || (E().getDoc && E().getDoc()); if (!d || !F()) return false;
    let st = d.getElementById(F().STYLE_ID);
    if (!st) { st = d.createElement("style"); st.id = F().STYLE_ID; const cs = d.head && d.head.querySelector("meta[charset]"); if (cs) cs.after(st); else (d.head || d.documentElement).prepend(st); }   // early: the site's CSS wins
    if (st.textContent.trim() !== F().css.trim()) st.textContent = "\n" + F().css + "\n";
    let js = d.getElementById(F().SCRIPT_ID), ch = false;
    if (!js) { js = d.createElement("script"); js.id = F().SCRIPT_ID; d.head.appendChild(js); ch = true; }              // runs on the live site, never in the builder
    if (js.textContent !== F().RUNTIME) { js.textContent = F().RUNTIME; ch = true; }
    return ch;
  }
  FU.build = (d, preset) => {
    const t = d.createElement("template"); t.innerHTML = F().html(Object.assign({}, F().PRESETS[preset] || {}));
    const el = t.content.firstElementChild; el.setAttribute("data-gs-user", "");
    ensureHead(d);
    return el;
  };
  FU.attach = (d) => d && d.querySelector("[data-gs-faq]") ? ensureHead(d) : false;

  // ---------- what is picked ----------
  const boxOf = (el) => el && el.closest && el.closest("[data-gs-faq]");
  const itemsOf = (b) => b ? [...b.children].filter((x) => x.tagName === "DETAILS") : [];
  const itemOf = (el) => { const b = boxOf(el); if (!b || el === b) return null; let x = el; while (x && x.parentElement !== b) x = x.parentElement; return x && x.tagName === "DETAILS" ? x : null; };
  const qOf = (x) => x.querySelector(":scope > summary");
  const labelOf = (x, i) => ((qOf(x) || x).textContent || "").replace(/\s+/g, " ").trim().slice(0, 48) || "Question " + (i + 1);
  // open or close an answer here, for editing only: how it starts on the page is noted first and put back on save
  const setOpen = (x, v) => { if (!x.hasAttribute("data-gs-ed-open0")) x.setAttribute("data-gs-ed-open0", x.open ? "1" : "0"); x.open = v; };

  const row = (label, ctl, cls) => `<div class="pr${cls ? " " + cls : ""}"><span class="pl"><span>${label}</span></span><div class="pc">${ctl}</div></div>`;
  const onoff = (key, on) => `<div class="segs"><button type="button" data-fqt="${key}" data-v="0" class="${on ? "" : "on"}">Off</button><button type="button" data-fqt="${key}" data-v="1" class="${on ? "on" : ""}">On</button></div>`;
  const segs = (key, cur, opts) => `<div class="segs">${opts.map(([v, l]) => `<button type="button" data-fqs="${key}" data-v="${v}" class="${String(cur) === String(v) ? "on" : ""}">${l}</button>`).join("")}</div>`;

  FU.panel = (el) => {
    const b = boxOf(el); if (!b || !F()) return "";
    const it = itemOf(el);
    if (it) {                                                        // a question or its answer: a small card on top of its own settings
      const all = itemsOf(b), i = all.indexOf(it);
      return `<section class="pg tk" data-fq-item><h4><span>Question</span><span class="fm-meta">${i + 1} of ${all.length}</span></h4>
        <div class="tk-acts">
          <button type="button" class="tk-btn" data-fqi="prev" ${i <= 0 ? "disabled" : ""} title="Move up">${ICON('<path d="M6 15l6-6 6 6"/>')}</button>
          <button type="button" class="tk-btn" data-fqi="next" ${i >= all.length - 1 ? "disabled" : ""} title="Move down">${ICON('<path d="M6 9l6 6 6-6"/>')}</button>
          <button type="button" class="tk-btn grow" data-fqi="dup">Duplicate</button>
          <button type="button" class="tk-btn" data-fqi="del" title="Remove this question">${ICON('<path d="M5 7h14M10 11v6M14 11v6M6.5 7l1 12h9l1-12M9.5 7V5h5v2"/>')}</button></div>
        ${row("FAQ", `<button type="button" class="cf fm-pick" data-fqi="box" title="Open the FAQ's settings"><span>${esc(b.getAttribute("data-gs-name") || "FAQ")}</span>${ARROW}</button>`)}
        <p class="ptxt-note tk-dim">Double-click the question or the answer on the page to type.</p></section>`;
    }
    if (el !== b) return "";
    const c = F().read(b), all = itemsOf(b);
    return `<section class="pg tk" data-fq-box><h4><span>FAQ</span><span class="fm-meta">${all.length} question${all.length === 1 ? "" : "s"}</span></h4>
      <div class="fm-steps tk-items">${all.map((x, i) => `<div class="fm-step" data-fqgo="${i}" title="Click to open it here and edit it">
          <span class="fm-sn tk-ic">${Q_IC}</span><span class="tk-il">${esc(labelOf(x, i))}</span>
          <span class="fm-sacts">${i > 0 ? `<button type="button" class="fm-sx" data-fqup="${i}" title="Move up">${ICON('<path d="M6 15l6-6 6 6" stroke-width="1.8"/>')}</button>` : ""}<button type="button" class="fm-sx" data-fqdup="${i}" title="Duplicate">${ICON('<rect x="8.5" y="8.5" width="11" height="11" rx="2.5" stroke-width="1.6"/><path d="M15.5 8.5V6.5a2 2 0 00-2-2h-7a2 2 0 00-2 2v7a2 2 0 002 2h2" stroke-width="1.6"/>')}</button><button type="button" class="fm-sx" data-fqdel="${i}" title="Remove">${ICON('<path d="M7 7l10 10M17 7L7 17" stroke-width="1.8"/>')}</button></span></div>`).join("")}</div>
      <button type="button" class="tk-btn tk-add fq-add" data-fqadd>${ICON('<path d="M12 5v14M5 12h14" stroke-width="1.8"/>')}Add question</button>
      ${row("Answers", `<div class="segs"><button type="button" data-fqall="1">Open all</button><button type="button" data-fqall="0">Close all</button></div>`)}
      ${row("One at a time", onoff("one", c.one), "tk-wl")}
      ${row("First one open", onoff("first", c.first), "tk-wl")}
      ${row("Icon", segs("icon", c.icon, [["plus", "Plus"], ["chevron", "Arrow"], ["none", "None"]]))}
      ${row("Columns", segs("cols", c.cols, [[1, "1"], [2, "2"]]))}
      ${row("Look", segs("look", c.look, [["lines", "Lines"], ["cards", "Cards"]]))}
      ${row("Google FAQ data", onoff("ld", c.ld), "tk-wl")}
      <p class="ptxt-note tk-dim">Opening answers here is only for editing: visitors see them start the way you set above. Google FAQ data lets search engines and AI answers show your questions.</p>
    </section>`;
  };

  // a new question in the FAQ's own style: a copy of the last one with fresh words
  function newItem(b) {
    const all = itemsOf(b), last = all[all.length - 1], d = b.ownerDocument;
    let x;
    if (last) {
      x = last.cloneNode(true); I().reId(x);
      const s = qOf(x); if (s) s.textContent = "A new question";
      const a = [...x.children].find((n) => n.tagName !== "SUMMARY");
      if (a) { const ps = a.querySelectorAll("p"); if (ps.length) { ps.forEach((p, k) => { if (k) p.remove(); }); ps[0].textContent = "Write the answer here."; } else a.textContent = "Write the answer here."; }
      x.removeAttribute("data-gs-ed-open0"); x.removeAttribute("id");
    } else {
      const t = d.createElement("template"); t.innerHTML = F().item({ q: "A new question", a: "" }, false); x = t.content.firstElementChild;
    }
    x.open = true; x.setAttribute("data-gs-ed-open0", "0");                // open here to type; starts closed on the page
    return x;
  }

  FU.wire = (box, el) => {
    const b = boxOf(el); if (!b || !F()) return;
    const dirty = () => E().markDirty();
    const step = () => { E().markStep && E().markStep(); };
    const ic = box.querySelector("[data-fq-item]");
    if (ic) {
      const it = itemOf(el);
      if (it && !it.open) {                                          // a picked question opens here, so its answer can be edited
        if (b.hasAttribute("data-one")) itemsOf(b).forEach((y) => { if (y !== it && y.open) setOpen(y, false); });
        setOpen(it, true);
      }
      ic.querySelectorAll("[data-fqi]").forEach((x) => x.onclick = () => {
        const a = x.dataset.fqi; if (a === "box") return E().select(b);
        step();
        if (a === "prev" && it.previousElementSibling) it.previousElementSibling.before(it);
        if (a === "next" && it.nextElementSibling) it.nextElementSibling.after(it);
        if (a === "dup") { const c = it.cloneNode(true); I().reId(c); c.removeAttribute("id"); it.after(c); dirty(); E().select(qOf(c) || c); return say("Question duplicated"); }
        if (a === "del") { if (itemsOf(b).length <= 1) return say("A FAQ needs at least one question."); it.remove(); dirty(); E().select(b); return say("Question removed"); }
        F().apply(b, F().read(b));   // the first question may have changed: it keeps "first one open"
        dirty(); I().show(el);
      });
      return;
    }
    if (!box.querySelector("[data-fq-box]")) return;
    ensureHead(b.ownerDocument);
    const c = F().read(b);
    const save = () => { F().apply(b, c); dirty(); };
    box.querySelectorAll("[data-fqgo]").forEach((r) => r.onclick = (e) => {
      if (e.target.closest("button")) return; const x = itemsOf(b)[+r.dataset.fqgo]; if (!x) return;
      if (c.one) itemsOf(b).forEach((y) => { if (y !== x && y.open) setOpen(y, false); });
      setOpen(x, true); E().select(qOf(x) || x);
    });
    box.querySelectorAll("[data-fqup]").forEach((x) => x.onclick = () => { const all = itemsOf(b), i = +x.dataset.fqup; if (!all[i] || !all[i - 1]) return; step(); all[i - 1].before(all[i]); F().apply(b, c); dirty(); I().show(el); });
    box.querySelectorAll("[data-fqdel]").forEach((x) => x.onclick = () => { const all = itemsOf(b), i = +x.dataset.fqdel; if (all.length <= 1) return say("A FAQ needs at least one question."); step(); all[i].remove(); F().apply(b, c); dirty(); I().show(el); });
    box.querySelectorAll("[data-fqdup]").forEach((x) => x.onclick = () => { const all = itemsOf(b), s0 = all[+x.dataset.fqdup]; if (!s0) return; step(); const c2 = s0.cloneNode(true); I().reId(c2); c2.removeAttribute("id"); if (c2.hasAttribute("data-gs-ed-open0") || c2.open) c2.setAttribute("data-gs-ed-open0", "0"); s0.after(c2); dirty(); I().show(el); say("Question duplicated"); });
    const add = box.querySelector("[data-fqadd]");
    if (add) add.onclick = () => { step(); const x = newItem(b); b.appendChild(x); dirty(); (E().reveal ? E().reveal(x, "nearest", true) : x.scrollIntoView({ block: "nearest", behavior: "smooth" })); E().select(qOf(x) || x); say("Question added. Double-click it to type."); };
    box.querySelectorAll("[data-fqall]").forEach((x) => x.onclick = () => { const v = x.dataset.fqall === "1"; itemsOf(b).forEach((y) => setOpen(y, v)); I().show(el); });
    box.querySelectorAll("[data-fqs]").forEach((x) => x.onclick = () => { step(); const k = x.dataset.fqs; c[k] = k === "cols" ? +x.dataset.v : x.dataset.v; save(); box.querySelectorAll(`[data-fqs="${k}"]`).forEach((y) => y.classList.toggle("on", y === x)); });
    box.querySelectorAll("[data-fqt]").forEach((x) => x.onclick = () => { step(); const k = x.dataset.fqt; c[k] = x.dataset.v === "1"; save(); box.querySelectorAll(`[data-fqt="${k}"]`).forEach((y) => y.classList.toggle("on", y === x)); });
  };
})();
