// Form entries → CMS drafts (2026-12-05: "plan this properly so that user can easily connect the form fields with CMS
// fields" → "Yes, build it"). The "Save entries to CMS" card in a form's panel and its matching window: each question next to a
// dropdown that offers only fields its answer fits (pictures → image, web address → link …), matched automatically by name and
// type, "+ Add new field" straight from a question, a private "Submitted by" note or "Leave out" for the rest, a live preview
// of one entry as an item, a warning while Name is unmatched (Save stays off), and "Send a test entry". The rules live on the
// server (gateway formcms.py, /api/forms op cms_*): this file only shows them, so the builder and AI apps always agree.
(function () {
  const esc = (s) => String(s ?? "").replace(/[&<>"'`]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;", "`": "&#96;" })[c]);
  const say = (m) => { if (window.gsToast) gsToast(m); };
  const NET = "Couldn't reach the server. Try again.";
  const FC = window.FormCMS = {};
  FC.on = () => !!(window.GS && GS.me && GS.me.formcms);
  const KIND = { text: "Text", textarea: "Long text", email: "Email", tel: "Phone", hidden: "Hidden", url: "Web address", number: "Number", range: "Number",
    date: "Date", checkbox: "Yes / no", choices: "Pick many", select: "Choice", "select-one": "Choice", radio: "Choice", choice: "Choice", rating: "Star rating", file: "Pictures" };
  const TYPE = { text: "Text", richtext: "Rich text", image: "Image", date: "Date", link: "Link", number: "Number", boolean: "Yes / no", select: "Choice", color: "Colour" };
  const NOTE = "@note", SKIP = "@skip", NEW = "@new";

  const call = (path, o) => (FC._api || api)(path, o);             // FC._api: the builder test's stand-in server
  const post = async (body) => {
    const x = await call("/api/forms", { method: "POST", body: JSON.stringify(body), headers: { "Content-Type": "application/json" } }).catch(() => null);
    return x || { ok: false, d: { error: NET } };
  };
  const formName = (f) => (f.getAttribute("data-gs-form-name") || "").trim();

  // ---------- the form's questions, read from the page (the same list the server reads for AI apps) ----------
  const textOf = (n, skip) => { let t = ""; n.childNodes.forEach((c) => { if (c.nodeType === 3) t += c.textContent; else if (c.nodeType === 1 && !skip(c)) t += " " + textOf(c, skip); }); return t; };
  const isCtl = (c) => /^(INPUT|SELECT|TEXTAREA|OPTION|BUTTON|SCRIPT|STYLE)$/.test(c.tagName) || c.matches(".gs-choice, .gs-file-box, [data-gs-file-box]");
  function labelFor(el) {
    const f = el.closest("form"), d = el.ownerDocument;
    let lab = el.id ? f.querySelector(`label[for="${CSS.escape(el.id)}"]`) : null;
    if (!lab) lab = el.closest("label");
    const grp = el.closest(".gs-choices, .gs-rating, [data-gs-choices], [data-gs-rating]");
    if (grp && (!lab || grp.contains(lab))) {
      const lg = grp.querySelector("legend, .gs-choices-label, .gs-label, [data-gs-label]");
      lab = lg || (grp.previousElementSibling && grp.previousElementSibling.tagName === "LABEL" ? grp.previousElementSibling : null);
    }
    if (!lab && el.previousElementSibling && el.previousElementSibling.tagName === "LABEL") lab = el.previousElementSibling;
    const t = lab ? textOf(lab, isCtl).replace(/\s+/g, " ").trim() : "";
    return t || (el.getAttribute("aria-label") || el.getAttribute("placeholder") || "").trim();
  }
  FC.questions = (f) => {
    const out = [], by = {};
    f.querySelectorAll("input, select, textarea").forEach((el) => {
      if (el.closest("form") !== f) return;
      const n = (el.getAttribute("name") || "").trim(), t0 = el.tagName === "SELECT" ? "select" : el.tagName === "TEXTAREA" ? "textarea" : (el.getAttribute("type") || "text").toLowerCase();
      if (!n || n.startsWith("_") || /^(submit|button|reset|image)$/.test(t0) || n === "g-recaptcha-response") return;
      if (by[n]) {                                       // a group of choice cards / radios: one question, its values are the options
        if (/^(radio|checkbox)$/.test(t0) && el.value && !by[n].options.includes(el.value)) by[n].options.push(el.value);
        if (t0 === "checkbox") by[n].type = "choices";
        return;
      }
      const q = { name: n, label: labelFor(el), type: t0, required: el.required, multiple: !!el.multiple, accept: el.getAttribute("accept") || "",
        options: t0 === "select" ? [...el.options].filter((o) => o.value !== "" && o.textContent.trim()).map((o) => o.value || o.textContent.trim()) : (/^(radio|checkbox)$/.test(t0) && el.value ? [el.value] : []) };
      if (t0 === "select" && el.multiple) q.type = "choices";
      if (el.closest(".gs-rating, [data-gs-rating]")) q.type = "rating";
      by[n] = q; out.push(q);
    });
    return out;
  };

  // ---------- which fields a question may go into (same rules as formcms.fits) ----------
  function fits(q, f, FITS) {
    if (!f || f.ref || String(f.name || "").startsWith("_")) return false;
    let k = q.type || "text"; if (k === "file" && q.pdf) return false;
    const ok = FITS[k] || FITS.text; if (!ok.includes(f.type || "text")) return false;
    if (f.type === "select") {
      const opts = new Set((f.options || []).map((o) => String(o).trim().toLowerCase())), qo = (q.options || []).map((o) => String(o).trim().toLowerCase());
      if (!opts.size || !qo.length || qo.some((o) => !opts.has(o))) return false;
    }
    return true;
  }

  // ---------- the card in the form's panel ----------
  FC.cardHtml = () => FC.on() ? `<section class="pg fm" data-fm-cms><h4><span title="Every entry becomes a hidden draft you check and publish">Save to CMS</span></h4><p class="ptxt-note">Loading…</p></section>` : "";
  FC.wire = (box, f, F) => {
    const sec = box.querySelector("[data-fm-cms]"); if (!sec) return;
    const nm = formName(f), cfg = F && F.forms_cms ? F.forms_cms[nm] : null;
    const on = !!(cfg && cfg.on);
    sec.innerHTML = `<h4><span title="Every entry becomes a hidden draft you check and publish">Save to CMS</span>${cfg && cfg.waiting ? `<span class="fm-meta" title="Entries waiting to be added">${cfg.waiting} waiting</span>` : ""}</h4>
      <div class="fmc-card"><label class="fmc-sw"><input type="checkbox" data-fmc-on ${on ? "checked" : ""}><i></i><span>${on ? "On" : "Off"}${on ? ` · ${esc(cfg.label || cfg.collection)}` : ""}</span></label>
      <button type="button" class="fm-link" data-fmc-open>${cfg ? "Edit matching" : "Set up"}</button></div>
      <p class="ptxt-note fm-foot">${on ? `${cfg.matched} of ${cfg.total} questions matched. Entries arrive as hidden drafts; your email keeps coming.` : "Also save each entry as a hidden draft in a CMS collection, ready to check and publish."}</p>
      ${cfg && cfg.failed ? `<div class="fmc-fail" data-fmc-fail><span>⚠ ${cfg.failed} ${cfg.failed === 1 ? "entry" : "entries"} couldn't be saved: ${esc(cfg.failed_why || "")}</span>${on ? `<button type="button" class="fm-link" data-fmc-retry>Try again</button>` : ""}</div>` : ""}`;
    const open = () => {
      if (!nm) return gsAlert("Give this form a name first (Name, at the top of this panel). The matching is kept per form name.");
      FC.open(f, () => { ST_reload(box, f); });
    };
    sec.querySelector("[data-fmc-open]").onclick = open;
    const rt = sec.querySelector("[data-fmc-retry]");
    if (rt) rt.onclick = async () => {
      rt.disabled = true;
      const x = await post({ op: "cms_retry", form: nm });
      if (!x.ok) { rt.disabled = false; return gsAlert((x.d && x.d.error) || NET); }
      say(x.d.retried ? `Trying again: ${x.d.retried} ${x.d.retried === 1 ? "entry" : "entries"} will be added as drafts in a moment.` : "Nothing to try again."); ST_reload(box, f);
    };
    sec.querySelector("[data-fmc-on]").onchange = async (e) => {
      if (e.target.checked) { e.target.checked = false; return open(); }
      const x = await post({ op: "cms_off", form: nm });
      if (!x.ok) { e.target.checked = true; return gsAlert((x.d && x.d.error) || NET); }
      say("Entries of this form no longer go to the CMS."); ST_reload(box, f);
    };
  };
  const ST_reload = (box, f) => call("/api/forms").then((r) => {
    if (!r.ok) return;
    FC.wire(box, f, r.d);
    if (window.FormUI && FormUI.wireMail) FormUI.wireMail(box.querySelector("[data-fm-mail]"), f, r.d);   // its words depend on Save to CMS
  }).catch(() => {});

  // ---------- the matching window ----------
  FC.open = async (f, done) => {
    const nm = formName(f), qs = FC.questions(f);
    if (!qs.length) return gsAlert("This form has no fields with a name yet.");
    const w = document.createElement("div"); w.className = "dlg-wrap gsd fmc-wrap"; w.id = "fmcWin";
    w.innerHTML = `<div class="dlg fmc" role="dialog" aria-modal="true" aria-labelledby="fmcT"><div class="fmc-hd"><div><h3 id="fmcT">Save form entries to your CMS</h3>
      <p>Form “${esc(nm)}” · every entry becomes a hidden draft you check and publish. Emails keep coming as now.</p></div><button type="button" class="gd-x" data-x aria-label="Close">×</button></div>
      <div class="fmc-body"><p class="ptxt-note">Reading your CMS…</p></div></div>`;
    document.body.appendChild(w);
    let closed = false;
    const close = () => { if (closed) return; closed = true; document.removeEventListener("keydown", key, true); w.remove(); done && done(); };
    const key = (e) => { if (e.key === "Escape" && !e.target.closest("select")) { e.preventDefault(); e.stopPropagation(); close(); } };
    document.addEventListener("keydown", key, true);
    w.querySelector("[data-x]").onclick = close;
    w.addEventListener("mousedown", (e) => { if (e.target === w) close(); });
    const body = w.querySelector(".fmc-body");
    let G = null, coll = null, mp = {}, on = true, dirty = false, pv = null, pvT = null, seq = 0, busy = false;
    const load = async (cname) => {
      const x = await post({ op: "cms_get", form: nm, questions: qs, collection: cname || undefined });
      if (closed) return;
      if (!x.ok) { body.innerHTML = `<p class="ptxt-note">${esc(x.d && x.d.error === "asleep" ? "Your workspace is starting. Try again in a moment." : (x.d && x.d.error) || NET)}</p>`; return; }
      G = x.d; coll = G.collection; mp = Object.assign({}, G.map || {}); on = G.cms ? G.cms.on !== false : true;
      if (!coll && G.collections.length === 1) return load(G.collections[0].name);
      draw(); preview();
    };
    const col = () => (G.collections || []).find((c) => c.name === coll);
    const qsOk = () => G.questions || [];
    const used = () => { const u = {}; Object.entries(mp).forEach(([n, v]) => (Array.isArray(v) ? v : [v]).forEach((x) => { if (x && !x.startsWith("@")) u[x] = n; })); return u; };
    function ddHtml(q, v, slot) {
      const c = col(), U = used(), fs = (c ? c.fields : []).filter((f) => fits(q, f, G.fits) && (q.type !== "file" || f.type === "image"));
      const cur = Array.isArray(v) ? v[slot || 0] : v;
      const opt = (val, lab, extra) => `<option value="${esc(val)}"${cur === val ? " selected" : ""}>${esc(lab)}${extra ? " — " + esc(extra) : ""}</option>`;
      let h = "";
      if (fs.length) h += `<optgroup label="${q.type === "file" ? "Image fields" : "Fields this fits"}">${fs.map((f) => opt(f.name, f.label || f.name, (U[f.name] && U[f.name] !== q.name ? "already used · " : "") + (TYPE[f.type] || f.type))).join("")}</optgroup>`;
      if (slot) return `<select data-fmc-q="${esc(q.name)}" data-fmc-slot="${slot}"><option value="">No 2nd picture</option>${h}</select>`;
      h += `<optgroup label="Other">${q.type !== "file" || !q.pdf ? opt(NEW, `+ Add new field “${q.label || q.name}”`) : ""}${q.type !== "file" ? opt(NOTE, "Put in “Submitted by” note (private)") : ""}${opt(SKIP, "Leave out")}</optgroup>`;
      return `<select data-fmc-q="${esc(q.name)}">${h}</select>`;
    }
    function draw() {
      const c = col();
      const nAuto = Object.entries(G.suggest || {}).filter(([n, v]) => v && !String(v).startsWith("@")).length;
      const need = qsOk().filter((q) => mp[q.name] === NOTE && q.type !== "email").length;
      body.innerHTML = `<div class="fmc-top"><label class="fmc-sw"><input type="checkbox" data-fmc-on2 ${on ? "checked" : ""}><i></i><span><b>Also save entries as drafts</b></span></label>
          <span class="fmc-l">Collection</span><label class="sf fmc-coll"><select data-fmc-coll><option value="">Choose…</option>${(G.collections || []).map((x) => `<option value="${esc(x.name)}"${x.name === coll ? " selected" : ""}>${esc(x.label)} (${x.count})</option>`).join("")}</select></label>
          ${c ? `<span class="fmc-pill ok">${nAuto} matched automatically</span>${need ? `<span class="fmc-pill warn">${need} need${need === 1 ? "s" : ""} you</span>` : ""}` : ""}</div>
        ${!c ? `<p class="ptxt-note fmc-pad">${(G.collections || []).length ? "Pick the collection entries should go into." : "This site has no CMS collection yet. Make one in the CMS first (for example “Submissions”), then come back."}</p>` : `
        <div class="fmc-grid"><div class="fmc-rows"><div class="fmc-msgs" data-fmc-msgs></div>
          <div class="fmc-rh"><span>Form question</span><span></span><span>Goes into CMS field</span></div>
          ${qsOk().map((q) => { const v = mp[q.name], auto = (G.suggest || {})[q.name], isAuto = v && JSON.stringify(v) === JSON.stringify(auto) && !String(v).startsWith("@");
            return `<div class="fmc-r${isAuto ? " auto" : ""}${v === NEW ? " new" : ""}"><div class="fmc-q"><b>${esc(q.label || q.name)}</b><i>${esc(KIND[q.type] || q.type)}${q.type === "file" && q.multiple ? " · up to 5" : ""}${q.required ? " · required" : ""}${q.type === "hidden" ? " · hidden" : ""}</i></div><span class="fmc-arr">→</span>
              <div class="fmc-dd"><label class="sf">${ddHtml(q, v)}</label>${q.type === "file" && q.multiple && Array.isArray(v) ? `<label class="sf fmc-2nd"><span>2nd picture</span>${ddHtml(q, v, 1)}</label>` : ""}</div></div>`; }).join("")}
        </div><div class="fmc-side"><h5>One entry will look like this</h5><div class="fmc-item" data-fmc-item><p class="ptxt-note">…</p></div></div></div>`}
        <div class="fmc-ft"><button type="button" class="gd-b quiet" data-fmc-test ${c ? "" : "disabled"}>Send a test entry</button><span class="fmc-hint">${c ? "Makes one draft marked “Test” so you can see it in the CMS." : ""}</span>
          <span class="fmc-sp"></span><button type="button" class="gd-b quiet" data-fmc-cancel>Cancel</button><button type="button" class="gd-b main" data-fmc-save ${c ? "" : "disabled"}>Save</button></div>`;
      body.querySelector("[data-fmc-coll]").onchange = (e) => { dirty = true; body.innerHTML = `<p class="ptxt-note">Reading your CMS…</p>`; load(e.target.value); };
      body.querySelector("[data-fmc-on2]").onchange = (e) => { on = e.target.checked; dirty = true; };
      body.querySelectorAll("select[data-fmc-q]").forEach((s) => s.onchange = () => {
        const n = s.dataset.fmcQ, q = qsOk().find((x) => x.name === n), v = s.value;
        if (s.dataset.fmcSlot) { const a = Array.isArray(mp[n]) ? mp[n].slice() : [mp[n]]; if (v) a[1] = v; else a.length = 1; mp[n] = a; }
        else if (q && q.type === "file" && q.multiple && v && !v.startsWith("@")) { const a = Array.isArray(mp[n]) ? mp[n].slice() : []; a[0] = v; mp[n] = a.filter(Boolean); }
        else mp[n] = v;
        dirty = true; draw(); preview();
      });
      body.querySelector("[data-fmc-cancel]").onclick = close;
      const sv = body.querySelector("[data-fmc-save]"), ts = body.querySelector("[data-fmc-test]");
      if (sv) sv.onclick = () => { if (!busy) save(sv); };
      if (ts) ts.onclick = () => test(ts);
      if (pv) showPreview(pv);
    }
    function showPreview(x) {
      pv = x; const box = body.querySelector("[data-fmc-item]"), msgs = body.querySelector("[data-fmc-msgs]"); if (!box) return;
      const c = col(), F = {}; (c ? c.fields : []).concat(x.new_fields || []).forEach((f) => F[f.name] = f);
      const it = x.item || {}, pics = x.pictures || [];
      const rows = Object.entries(it).filter(([k]) => k !== "slug" && !pics.includes(k) && k !== "title");
      box.innerHTML = `${pics.length ? `<div class="fmc-img"><span>DRAFT</span><em>${esc(pics.map((p) => (F[p] || {}).label || p).join(" · "))}: the visitor's picture, web size</em></div>` : `<div class="fmc-img none"><span>DRAFT</span></div>`}
        <div class="fmc-in"><h4>${esc(it.title || it[Object.keys(it)[0]] || "")}</h4>${rows.map(([k, v]) => `<div class="fmc-kv"><span>${esc((F[k] || {}).label || k)}</span><span>${esc(typeof v === "boolean" ? (v ? "Yes" : "No") : Array.isArray(v) ? v.join(", ") : String(v)).slice(0, 160)}</span></div>`).join("")}</div>
        <div class="fmc-kv addr"><span>Address</span><span>${esc(x.path || it.slug || "")}</span></div><div class="fmc-kv addr"><span>Status</span><span>Hidden draft</span></div>`;
      if (msgs) msgs.innerHTML = (x.problems || []).map((p) => `<div class="fmc-m bad">⚠ ${esc(p)}</div>`).join("") + ((x.problems || []).length ? "" : `<div class="fmc-m ok">✓ Name is matched, so every entry gets its own address</div>`)
        + (x.new_fields || []).filter((f) => f.name !== G.note_field).map((f) => `<div class="fmc-m fmc-new">+ “${esc(f.label)}” (${esc(TYPE[f.type] || f.type)}) will be added to ${esc(c ? c.label : "the collection")} when you save</div>`).join("")
        + (x.warnings || []).map((p) => `<div class="fmc-m warn">⚠ ${esc(p)}</div>`).join("");
      const sv = body.querySelector("[data-fmc-save]"); if (sv) sv.disabled = !!(x.problems || []).length;
    }
    function preview() {
      if (!col()) return;
      clearTimeout(pvT); const my = ++seq;
      pvT = setTimeout(async () => {
        const x = await post({ op: "cms_preview", form: nm, questions: qs, collection: coll, map: mp });
        if (closed || my !== seq) return;
        if (!x.ok) { const m = body.querySelector("[data-fmc-msgs]"); if (m) m.innerHTML = `<div class="fmc-m bad">⚠ ${esc((x.d && x.d.error) || NET)}</div>`; const sv = body.querySelector("[data-fmc-save]"); if (sv) sv.disabled = true; return; }
        showPreview(x.d);
      }, 180);
    }
    async function save(btn, quiet) {
      if (busy && !quiet) return false;
      btn.disabled = true; const t = btn.textContent; btn.innerHTML = `<span class="spin"></span>Saving…`;
      const x = await post({ op: "cms_set", form: nm, questions: qs, collection: coll, map: mp, on });
      if (btn.isConnected) { btn.disabled = false; btn.textContent = t; }
      if (!x.ok) { gsAlert((x.d && x.d.error) || NET); return false; }
      dirty = false;
      if (!quiet) { say(on ? `Saved. New entries of “${nm}” go into ${col().label} as drafts.` : "Saved. Entries don't go to the CMS while it's off."); close(); }
      return true;
    }
    async function test(btn) {
      if (busy) return; busy = true;
      try {
        if (dirty || !G.cms) {
          if (!(await save(body.querySelector("[data-fmc-save]"), true))) return;
          await load(coll);                             // the fields just made are now real fields: a later Save doesn't make them again
          if (closed) return;
          btn = body.querySelector("[data-fmc-test]") || btn;
        }
        if (!on) return gsAlert("Turn on “Also save entries as drafts” first.");
        await sendTest(btn);
      } finally { busy = false; }
    }
    async function sendTest(btn) {
      btn.disabled = true; const t = btn.textContent; btn.innerHTML = `<span class="spin"></span>Sending…`;
      const x = await post({ op: "cms_test", form: nm });
      if (btn.isConnected) { btn.disabled = false; btn.textContent = t; }
      if (!x.ok) return gsAlert((x.d && x.d.error) || NET);
      const r = x.d.test || {};
      if (r.ok) say(`Test draft “${r.title || r.slug}” added to ${col() ? col().label : r.collection}. Open the CMS to see it.`);
      else if (r.error === "waiting" || !r.error) gsAlert("The test entry is waiting: your site is busy. It will be added in a few minutes.");
      else gsAlert(r.error);
    }
    load();
  };
})();
