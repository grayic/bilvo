// Forms in the visual builder (2026-11-07: "create a form in the visual builder just like Framer and control its
// settings from the sidebar"). Three parts:
//  - FormUI.build(): the Form tool (shapes.js) drops a ready contact form in the site's own fonts / button style.
//  - the "Form" card in the properties panel when a form (or anything in it) is picked: its name, what happens after
//    sending (a thank-you message or another page), add a field, and where messages go (an email the owner confirms
//    and / or a webhook; one setting for every form on the site, kept by the gateway: forms.py, /api/forms).
//  - the "Field" card when an input is picked: its name, placeholder, type and Required.
// Only data-fm controls live here, so the panel's own wiring never touches them. Sending itself: gateway forms.py.
(function () {
  const esc = (s) => String(s ?? "").replace(/[&<>"'`]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;", "`": "&#96;" })[c]);
  const E = () => window.Editor, I = () => window.Inspector;
  const FU = window.FormUI = {};
  const say = (m) => { if (window.gsToast) gsToast(m); };
  const NET = "Couldn't reach the server. Try again.";
  const nid = () => Math.random().toString(36).slice(2, 8);
  const TYPES = [["text", "Text"], ["email", "Email"], ["tel", "Phone"], ["number", "Number"], ["date", "Date"], ["url", "Web address"], ["textarea", "Long text"]];
  const EXTRA = [["choice", "Choice cards"], ["choices", "Pick many"], ["rating", "Star rating"], ["file", "File upload"]];   // added from "Add a field…" only
  // what a File upload field takes (the gateway accepts only these three; "accept" narrows the visitor's picker; the server takes any of the three)
  const KINDS = [["all", "JPG, PNG or PDF", ".jpg,.jpeg,.png,.pdf,image/jpeg,image/png,application/pdf"],
    ["images", "Pictures (JPG, PNG)", ".jpg,.jpeg,.png,image/jpeg,image/png"], ["pdf", "PDF only", ".pdf,application/pdf"]];
  const kindOf = (el) => { const a = (el.getAttribute("accept") || "").toLowerCase(); const pic = /jpe?g|png|image\/\*/.test(a); const pdf = /pdf/.test(a); return pic && !pdf ? "images" : pdf && !pic ? "pdf" : "all"; };
  const FFON = () => !!(window.GS && GS.me && GS.me.formfiles);   // file uploads in forms (gateway GSWEB_FORMFILES, test accounts first)
  const MAILON = () => !!(window.GS && GS.me && GS.me.formmail);   // "Email me new entries" per form (gateway GSWEB_FORMMAIL, test accounts first)
  const extras = () => EXTRA.filter(([v]) => v !== "file" || FFON());
  const SERVICES = /formsubmit\.co|formspree\.io|getform\.io|web3forms\.com|basin|formcarry|hsforms|kwesforms|fabform|staticforms|netlify/i;

  // ---------- a new form (the Form tool) ----------
  // a site button to copy (its classes give the submit button the site's own look), else a plain dark button
  function siteButton(d) {
    const W = d.defaultView;
    const cands = [...d.querySelectorAll("main a, main button, section a, section button, body a, body button")]
      .filter((b) => /btn|button|cta/i.test(b.className || "") && !b.closest("header, nav, footer, form"));
    for (const b of cands) {
      const c = W.getComputedStyle(b), bg = c.backgroundColor;
      if (bg && !/rgba\(0, 0, 0, 0\)|transparent/.test(bg)) return [...b.classList].filter((x) => !/^gse-/.test(x) && !/^(is-|active|on)$/.test(x)).join(" ");
    }
    return "";
  }
  function mk(d, tag, attrs) {
    const e = d.createElement(tag), id = nid();
    e.setAttribute("data-gs-id", id); e.classList.add("gse-" + id); e.setAttribute("data-gs-user", "");   // the customer's own: the AI never removes it
    Object.entries(attrs || {}).forEach(([k, v]) => { if (v !== false && v != null) e.setAttribute(k, v === true ? "" : v); });
    return e;
  }
  const looks = [];                                   // per-element looks to apply after insertion (older paths)
  // one form maker for the Form tool and the AI (gsform.js): the same parts, marks and styles either way
  // multi: the Blocks panel's "Multi-step form" — a 3-step starter the owner renames and fills from the panel
  const STARTER = [{ title: "About you", fields: [{ label: "Name", name: "name", type: "text", required: true, placeholder: "Your name" }, { label: "Email", name: "email", type: "email", required: true, placeholder: "you@example.com" }] },
    { title: "What you need", fields: [{ label: "What can we help with?", name: "topic", type: "choice", required: true, options: ["Option 1", "Option 2", "Option 3"] }] },
    { title: "Details", fields: [{ label: "Message", name: "message", type: "textarea", placeholder: "Tell us a bit more" }] }];
  FU.build = (d, multi) => {
    looks.length = 0;
    const t = d.createElement("template"); t.innerHTML = GSForm.html(multi ? { name: "Multi-step form", steps: STARTER, button_class: siteButton(d) } : { button_class: siteButton(d) });
    const form = t.content.firstElementChild; form.setAttribute("data-gs-user", "");      // the customer's own: the AI never removes it
    return form;
  };
  function ensureCss(d) {
    d = d || (E().getDoc && E().getDoc()); if (!d) return;
    const had = d.getElementById(GSForm.STYLE_ID);
    if (had) { if (had.textContent.trim() !== GSForm.css.trim()) had.textContent = "\n" + GSForm.css + "\n"; return; }   // older form styles: brought up to date (steps, choice cards)
    const s = d.createElement("style"); s.id = GSForm.STYLE_ID; s.textContent = "\n" + GSForm.css + "\n";
    const cs = d.head && d.head.querySelector("meta[charset]"); if (cs) cs.after(s); else (d.head || d.documentElement).prepend(s);               // first: the site's own CSS and the builder's edits win
  }
  const fromHtml = (d, h) => { const t = d.createElement("template"); t.innerHTML = h; return t.content.firstElementChild; };
  function thanks(d, text) { const c = GSForm.clean({ success_text: text || "" }); return fromHtml(d, GSForm.success(c)); }
  function errBox(d) { return fromHtml(d, GSForm.error(GSForm.clean({}))); }
  const viewOf = (f) => f.hasAttribute("data-gs-ed-done") ? "done" : f.hasAttribute("data-gs-ed-err") ? "err" : "form";
  const submitOf = (f) => { const b = [...f.querySelectorAll("button, input[type=submit]")].filter((b) => (b.type || "submit") === "submit").pop(); if (b && b.tagName === "BUTTON" && !b.hasAttribute("type")) b.setAttribute("type", "submit"); return b; };   // the step CSS finds it by [type=submit]
  // in the editor: a form showing its thank-you box (data-gs-ed-done, never saved) — the box is hidden everywhere else
  function edCss() {
    const d = E().getDoc(); if (!d || d.getElementById("gs-ed-forms")) return;
    const s = d.createElement("style"); s.id = "gs-ed-forms";
    s.textContent = "[data-gs-form-success][hidden],[data-gs-form-error][hidden]{display:none!important}form[data-gs-ed-done]>:not([data-gs-form-success]){display:none!important}form[data-gs-ed-done]>[data-gs-form-success][hidden],form[data-gs-ed-done]>[data-gs-form-success]{display:block!important}form[data-gs-ed-err] [data-gs-form-error][hidden],form[data-gs-ed-err] [data-gs-form-error]{display:block!important}" + GSForm.stepCss;
    (d.head || d.documentElement).appendChild(s);
  }
  FU.styleNew = () => { ensureCss(); looks.forEach(([el, st]) => I().setFor(el, st, true)); looks.length = 0; };   // after it's on the page

  // ---------- multi-step forms (2026-11-07: "very easy even for non-coders") ----------
  // A step is a <fieldset data-gs-step> right inside the form; the builder shows one at a time with data-gs-ed-* marks
  // (never saved), the page script with data-gs-at / data-gs-cur (gateway forms.py). The panel: One page | Steps, a list
  // of steps to click, rename, add and remove, the progress look, and a "Step" picker on every field to move it.
  const stepsOf = (f) => f ? [...f.querySelectorAll("[data-gs-step]")].filter((x) => x.closest("form") === f) : [];   // right in the form, or in its layout wrapper
  const multi = (f) => !!f && f.hasAttribute("data-gs-steps") && stepsOf(f).length > 0;
  const stepTitle = (st, i) => ((st.querySelector(":scope > legend") || {}).textContent || "").trim() || "Step " + (i + 1);
  const cur = (f) => Math.max(0, Math.min(stepsOf(f).length - 1, (parseInt(f.getAttribute("data-gs-ed-at"), 10) || 1) - 1));
  const fieldsIn = (st) => [...st.querySelectorAll("input, textarea, select")].filter((x) => x.name && x.name !== "_gotcha").map((x) => x.name).filter((n, i, a) => a.indexOf(n) === i).length;
  function edShow(f, i) {                                           // the builder shows step i (0-based)
    const S = stepsOf(f); if (!S.length) return;
    i = Math.max(0, Math.min(S.length - 1, i));
    f.setAttribute("data-gs-ed-at", String(i + 1)); f.toggleAttribute("data-gs-ed-last", i === S.length - 1);
    S.forEach((x, k) => x.toggleAttribute("data-gs-ed-cur", k === i));
    f.querySelectorAll(".gs-form-progress li").forEach((x, k) => { x.toggleAttribute("data-gs-ed-cur", k === i); x.toggleAttribute("data-gs-ed-past", k < i); });
  }
  function syncTrack(f) {                                           // the progress follows the steps (names, how many)
    const S = stepsOf(f), pr = f.querySelector(".gs-form-progress"); if (!pr) return;
    const ol = pr.querySelector(".gs-form-track"); if (ol) ol.innerHTML = GSForm.track(S.map(stepTitle));
    const tot = pr.querySelector(".gs-form-total"); if (tot) tot.textContent = String(S.length);
    S.forEach((x, k) => x.setAttribute("data-gs-name", "Step " + (k + 1)));
  }
  const kids = (f) => [...f.children].filter((c) => !c.matches("[data-gs-form-error], [data-gs-form-success], .gs-form-progress, .gs-form-nav, [data-gs-step], input[type=hidden], input[name=_gotcha], script, style, .gs-form-note"));
  function submitHost(f, c) { c = c || f; const b = submitOf(f); return b && c.contains(b) ? (b.parentElement === c ? b : [...c.children].find((k) => k.contains(b))) : null; }
  // where the fields really are: a template form often wraps them all in one layout box (a grid); the steps go in there
  const nCtl = (x) => new Set([...x.querySelectorAll("input, textarea, select")].filter((i) => i.name && !/^(hidden|submit|button|reset|image)$/i.test(i.type || "") && i.name !== "_gotcha").map((i) => i.name)).size;
  function fieldBoxOf(f) {
    let c = f;
    for (let n = 0; n < 6; n++) { const ks = kids(c).filter((k) => nCtl(k)); if (ks.length === 1 && nCtl(ks[0]) >= 2 && !ks[0].matches("label, .gs-field, fieldset")) c = ks[0]; else break; }
    return c;
  }
  function newStep(d, title) { return fromHtml(d, GSForm.step({ title, fields: [] }, 0)); }
  function toSteps(f) {                                             // One page → Steps: the fields split in two, Next / Back added
    const d = f.ownerDocument, bt = submitOf(f), box = fieldBoxOf(f), host = submitHost(f, box) || submitHost(f);
    const fl = kids(box).filter((c) => c !== host && nCtl(c));
    const long = fl.findIndex((c) => c.querySelector("textarea"));
    let cut = fl.length < 2 ? fl.length : long > 0 && long >= fl.length - 2 ? long : Math.ceil(fl.length / 2);
    const s1 = newStep(d, fl.slice(0, cut).some((c) => c.querySelector("input[type=email], [name=name]")) ? "Your details" : "Step 1");
    const s2 = newStep(d, fl.slice(cut).some((c) => c.querySelector("textarea")) ? "Your message" : "Step 2");
    const first = fl[0] || box.querySelector(":scope > [data-gs-form-error]") || (host && host.parentElement === box ? host : null);
    box.insertBefore(s1, first || null); s1.after(s2);
    fl.slice(0, cut).forEach((c) => s1.appendChild(c)); fl.slice(cut).forEach((c) => s2.appendChild(c));
    if (!fl.slice(cut).length) { const t = GSForm.clean({ fields: [{ label: "Message", name: "message", type: "textarea" }] }).fields[0]; s2.appendChild(fromHtml(d, GSForm.field(t))); }
    const c = GSForm.clean({ button_class: bt ? [...bt.classList].filter((x) => !/^gse-|^gs-form-btn/.test(x)).join(" ") : "" });
    s1.before(fromHtml(d, GSForm.progress(c, [stepTitle(s1, 0), stepTitle(s2, 1)])));
    const nav = fromHtml(d, `<div class="gs-form-nav">${GSForm.back(c)}</div>`);
    let nx;
    if (bt) { nx = bt.cloneNode(true); I().reId(nx); nx.type = "button"; nx.removeAttribute("name"); nx.setAttribute("data-gs-next", ""); nx.classList.add("gs-form-next"); if (nx.tagName === "INPUT") nx.value = "Next"; else nx.textContent = "Next"; }
    else nx = fromHtml(d, GSForm.next(c));
    nav.appendChild(nx);
    if (host) host.before(nav); else box.appendChild(nav);
    if (bt) nav.appendChild(bt); else nav.appendChild(fromHtml(d, `<button type="submit" class="gs-form-btn${GSForm.btnCls(c)}">Send message</button>`));
    if (host && host !== bt && host.isConnected && !host.querySelector("*") && !host.textContent.trim()) host.remove();
    f.setAttribute("data-gs-steps", ""); FU.styleNew(); edShow(f, 0);
  }
  function toOne(f) {                                               // Steps → One page: every field back in order, one Send button
    const S = stepsOf(f), nav = f.querySelector(".gs-form-nav");
    S.forEach((st) => { [...st.children].filter((c) => c.tagName !== "LEGEND").forEach((c) => st.before(c)); st.remove(); });   // fields stay where their step was
    const pr = f.querySelector(".gs-form-progress"); if (pr) pr.remove();
    if (nav) { const bt = nav.querySelector("[type=submit], button:not([type])"); nav.querySelectorAll("[data-gs-next], [data-gs-back]").forEach((x) => x.remove()); if (bt) nav.replaceWith(bt); else nav.remove(); }
    ["data-gs-steps", "data-gs-ed-at", "data-gs-ed-last"].forEach((a) => f.removeAttribute(a));
  }
  function addStep(f) {
    const S = stepsOf(f), st = newStep(f.ownerDocument, "Step " + (S.length + 1));
    S[S.length - 1].after(st); syncTrack(f); edShow(f, S.length);
    return st;
  }
  function delStep(f, i) {                                          // its fields go to the step before (or after, for step 1)
    const S = stepsOf(f); if (S.length < 2) return;
    const to = S[i === 0 ? 1 : i - 1], moved = [...S[i].children].filter((c) => c.tagName !== "LEGEND");
    if (i === 0) { const lg = to.querySelector(":scope > legend"); moved.reverse().forEach((c) => to.insertBefore(c, lg ? lg.nextSibling : to.firstChild)); } else moved.forEach((c) => to.appendChild(c));
    S[i].remove(); syncTrack(f);
    if (stepsOf(f).length < 2) { toOne(f); return -1; }
    edShow(f, Math.max(0, i - 1)); return moved.length;
  }
  function moveStep(f, i, by) {
    const S = stepsOf(f), j = i + by; if (j < 0 || j >= S.length) return;
    if (by < 0) S[j].before(S[i]); else S[j].after(S[i]);
    syncTrack(f); edShow(f, j);
  }
  // the part of a field to move between steps: its label / wrapper right inside the step
  const fieldBox = (el) => { const st = el.closest("[data-gs-step]"); if (!st) return null; let x = el; while (x.parentElement && x.parentElement !== st) x = x.parentElement; return x.parentElement === st ? x : null; };
  // ---------- hidden fields (2026-11-07): sent with every message, never shown ----------
  const HKINDS = [["", "Fixed text"], ["page", "Page address"], ["title", "Page title"], ["referrer", "Where they came from"], ["utm_source", "UTM source"],
    ["utm_medium", "UTM medium"], ["utm_campaign", "UTM campaign"], ["utm_term", "UTM term"], ["utm_content", "UTM content"], ["param", "Link parameter"]];
  const hiddenOf = (f) => [...f.querySelectorAll(":scope > input[type=hidden]")].filter((x) => x.name && !x.name.startsWith("_") && x.name !== "g-recaptcha-response");
  const hKind = (x) => { const a = x.getAttribute("data-gs-hidden") || ""; return a.startsWith("param:") ? "param" : a; };
  const groupOf = (el) => el && el.closest && el.closest(".gs-choices, .gs-rating, [data-gs-choices], [data-gs-rating]");

  // ---------- where messages go (one setting per site, from the gateway) ----------
  let ST = null, loading = null;
  const load = (fresh) => {
    if (ST && !fresh) return Promise.resolve(ST);
    if (!loading) loading = api("/api/forms").then((r) => { ST = r.ok ? r.d : { error: (r.d && r.d.error) || NET }; return ST; }).catch(() => (ST = { error: NET })).finally(() => { loading = null; });
    return loading;
  };
  // Publish: a page with a form whose messages can't reach anyone yet gets one line on top, with a way to fix it
  FU.publishNote = async (box) => {
    if (!FU.on() || !box || !E().getDoc) return;
    const d = E().getDoc(); if (!d) return;
    const f = [...d.querySelectorAll("form")].find((x) => !external(x) && x.getAttribute("data-gs-form") !== "off" && x.querySelector("input, textarea"));
    if (!f) return;
    const F = await load();
    if (!box.isConnected || !F || F.error || F.verified || F.webhook || box.querySelector(".fm-pubnote")) return;
    const n = document.createElement("div"); n.className = "fm-pubnote";
    n.innerHTML = `<span>Your form's messages won't reach you yet. Add your email first.</span><button type="button" class="btn sm light">Set up</button>`;
    n.querySelector("button").onclick = () => { const dr = document.getElementById("drawer"); if (dr && dr.contains(box)) dr.hidden = true; E().select(f); try { (E().reveal ? E().reveal(f, "center", true) : f.scrollIntoView({ block: "center", behavior: "smooth" })); } catch (e) {} };
    box.prepend(n);
  };
  FU.resync = (d) => { if (d) d.querySelectorAll("form[data-gs-steps]").forEach((f) => { if (multi(f)) edShow(f, cur(f)); }); };
  FU.attach = (d) => { if (!d) return; edCss(); d.querySelectorAll("form[data-gs-steps]").forEach((f) => edShow(f, 0)); };
  FU.reset = () => { ST = null; hookOpen = false; };                     // another site opened
  const post = async (body, btn, label) => {
    if (btn) { btn.disabled = true; btn._t = btn.textContent; btn.innerHTML = `<span class="spin"></span>${label}`; }
    const x = await api("/api/forms", { method: "POST", body: JSON.stringify(body), headers: { "Content-Type": "application/json" } }).catch(() => null);
    if (btn && btn.isConnected) { btn.disabled = false; btn.textContent = btn._t; }
    if (!x || !x.ok) { gsAlert((x && x.d && x.d.error) || NET); return null; }
    ST = x.d; return x.d;
  };

  // ---------- "Email me new entries" for ONE form (gateway /api/forms op mail_off / mail_on, 2026-12-06) ----------
  FU.mailHtml = (F, nm) => {
    const off = !!nm && (F.mail_off || []).includes(nm);
    const cms = !!(nm && F.forms_cms && F.forms_cms[nm] && F.forms_cms[nm].on), kept = cms || !!F.webhook;
    const where = [cms ? "arrive as CMS drafts" : "", F.webhook ? "go to your webhook" : ""].filter(Boolean).join(" and ");
    const note = !nm ? "Give this form a name first (Name, at the top of this panel)."
      : !off ? "Each new entry is emailed to you."
      : kept ? `No emails for this form. Entries still ${where}, and count toward this month. If one can't be kept there, you get the email anyway.`
      : "Emails still come: this form isn't saved to the CMS or a webhook, so the email is the only copy. Turn on Save to CMS or add a webhook.";
    return `<h4><span title="Per form: an email for every new entry">Email me new entries</span></h4>
      <div class="fmc-card"><label class="fmc-sw"><input type="checkbox" data-fm-mailon ${off ? "" : "checked"} ${nm ? "" : "disabled"}><i></i><span>${off ? "Off" : "On"}</span></label></div>
      <p class="ptxt-note fm-foot" data-fm-mailnote>${esc(note)}</p>`;
  };
  FU.wireMail = (mc, f, F, redraw) => {
    if (!mc) return;
    if (!F || F.error || !Array.isArray(F.mail_off)) { mc.hidden = true; return; }      // the switch isn't on for this account
    const nm = (f.getAttribute("data-gs-form-name") || "").trim().slice(0, 80);       // as the server keeps it
    mc.hidden = false; mc.innerHTML = FU.mailHtml(F, nm);
    const sw = mc.querySelector("[data-fm-mailon]");
    sw.onchange = async () => {
      const want = sw.checked; sw.disabled = true;
      const x = await (FU._post || post)({ op: want ? "mail_on" : "mail_off", form: nm });       // FU._post: the builder test's stand-in
      if (!x) { if (sw.isConnected) { sw.checked = !want; sw.disabled = false; } return; }
      say(want ? "New entries of this form are emailed to you again." : "No more emails for this form's entries.");
      redraw ? redraw(x) : FU.wireMail(mc, f, x);
    };
  };

  // ---------- the panel ----------
  const formOf = (el) => el && el.closest && el.closest("form");
  const isField = (el) => el && /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName) && !/^(hidden|submit|button|reset|image)$/i.test(el.type || "");
  const external = (f) => { const a = (f.getAttribute("action") || "").trim(); return a && !a.startsWith("#") && !/^javascript:/i.test(a) ? a : ""; };
  const row = (label, ctl) => `<div class="pr"><span class="pl"><span>${label}</span></span><div class="pc">${ctl}</div></div>`;
  const depth = () => Math.max(0, String(E().page || "index.html").split("/").length - 1);
  const relTo = (p) => "../".repeat(depth()) + p;                                   // site path → link from this page
  const fromRel = (r) => { let x = String(r || ""), d = depth(); while (x.startsWith("../") && d > 0) { x = x.slice(3); d--; } return x.replace(/^\.\//, ""); };
  const pageName = (p) => p === "index.html" ? "Home" : p.replace(/\.html$/, "").split("/").pop().replace(/[-_]+/g, " ").replace(/^./, (c) => c.toUpperCase());
  const ICON = (p) => `<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${p}</svg>`;
  const CHEV = ICON('<path d="M18 9.00005C18 9.00005 13.5811 15 12 15C10.4188 15 6 9 6 9" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="1.5"/>');
  const ARROW = ICON('<path d="M9 6l6 6-6 6" stroke-width="1.6"/>');
  const COPY = ICON('<rect x="8.5" y="8.5" width="11" height="11" rx="2.5" stroke-width="1.5"/><path d="M15.5 8.5V6.5a2 2 0 00-2-2h-7a2 2 0 00-2 2v7a2 2 0 002 2h2" stroke-width="1.5"/>');
  const sel = (key, opts, cur) => `<label class="sf"><select data-fm="${key}">${opts.map(([v, l]) => `<option value="${esc(v)}"${String(cur) === String(v) ? " selected" : ""}>${esc(l)}</option>`).join("")}</select>${CHEV}</label>`;
  const nf = (key, val, ph, type) => `<label class="nf"><input data-fm="${key}"${type ? ` type="${type}"` : ""} value="${esc(val)}" placeholder="${esc(ph)}" spellcheck="false" autocomplete="off"></label>`;
  const pick = (f) => row("Form", `<button type="button" class="cf fm-pick" data-fm-select title="Open this form's settings"><span>${esc(f.getAttribute("data-gs-form-name") || "Form")}</span>${ARROW}</button>`);

  FU.on = () => !!(window.GS && GS.me && GS.me.forms);           // GSWEB_FORMS on the gateway (off on live until the owner's OK)
  // the same parts as every other card in the panel (.pg / .pr / .nf / .sf / .segs / .ptxt), nothing of its own but the
  // small status dot, the action line under a field and the month count
  FU.panel = (el) => {
    if (!FU.on()) return "";
    const d0 = E().getDoc && E().getDoc();
    if (d0) d0.querySelectorAll("form[data-gs-ed-done], form[data-gs-ed-err]").forEach((x) => { if (!el || !x.contains(el)) { x.removeAttribute("data-gs-ed-done"); x.removeAttribute("data-gs-ed-err"); } });   // left the form: back to its fields
    const f = formOf(el); if (!f) return "";
    if (d0) d0.querySelectorAll("form[data-gs-steps]").forEach((x) => { if (!x.hasAttribute("data-gs-ed-at")) edShow(x, 0); });
    if (multi(f)) { const st = el.closest("[data-gs-step]"); if (st && st.closest("form") === f) { const k = stepsOf(f).indexOf(st); if (k !== cur(f)) edShow(f, k); } }
    const stepRow = (x) => multi(f) && fieldBox(x) ? row("Step", sel("fstep", stepsOf(f).map((st, k) => [k, `${k + 1}. ${stepTitle(st, k)}`]), cur(f))) : "";
    const g = groupOf(el);
    if (g && f.contains(g)) {
      const rating = g.matches(".gs-rating, [data-gs-rating]"), many = g.getAttribute("data-gs-choices") === "many" || !!g.querySelector("input[type=checkbox]");
      const ins = [...g.querySelectorAll("input")], req = many ? g.hasAttribute("data-gs-required") : ins.some((x) => x.required);
      const opts = [...g.querySelectorAll(".gs-choice, label")].filter((l) => l.querySelector("input")).map((l) => l.textContent.trim());
      return `<section class="pg fm" data-fm-group><h4><span>${rating ? "Star rating" : "Choice cards"}</span></h4>
        ${row("Name", nf("gname", (ins[0] && ins[0].name) || "", "Label in your email"))}
        ${rating ? "" : row("Pick", `<div class="segs"><button type="button" data-fm-many="0" class="${many ? "" : "on"}">One</button><button type="button" data-fm-many="1" class="${many ? "on" : ""}">Many</button></div>`)}
        ${rating ? "" : `<div class="pr fm-tall"><span class="pl"><span>Options</span></span><div class="pc"><label class="nf fm-ta"><textarea data-fm="opts" rows="${Math.min(8, Math.max(3, opts.length))}" spellcheck="false" placeholder="One per line">${esc(opts.join("\n"))}</textarea></label></div></div>`}
        ${row("Required", `<div class="segs"><button type="button" data-fm-req="0" class="${req ? "" : "on"}">Optional</button><button type="button" data-fm-req="1" class="${req ? "on" : ""}">Required</button></div>`)}
        ${stepRow(g)}${pick(f)}</section>`;
    }
    if (isField(el)) {
      const t = el.tagName === "TEXTAREA" ? "textarea" : (el.getAttribute("type") || "text").toLowerCase();
      if (t === "file") return `<section class="pg fm" data-fm-field><h4><span>File upload</span></h4>
        ${row("Name", nf("fname", el.getAttribute("name") || "", "Label in your email"))}
        ${row("Type", sel("ftype", [...TYPES, ["file", "File upload"]], "file"))}
        ${row("Accepts", sel("fkinds", KINDS.map(([v, l]) => [v, l]), kindOf(el)))}
        ${row("Files", `<div class="segs"><button type="button" data-fm-multi="0" class="${el.multiple ? "" : "on"}">One</button><button type="button" data-fm-multi="1" class="${el.multiple ? "on" : ""}">Up to 5</button></div>`)}
        ${row("Required", `<div class="segs"><button type="button" data-fm-req="0" class="${el.required ? "" : "on"}">Optional</button><button type="button" data-fm-req="1" class="${el.required ? "on" : ""}">Required</button></div>`)}
        <p class="ptxt-note fm-foot">${FFON() ? "Visitors can add JPG, PNG or PDF files. Up to 10 files per form in total. You get a link in the form email, and every file is in the form's Files list." : "File uploads aren't on for this account yet, so files visitors pick are not sent."}</p>
        ${stepRow(el)}${pick(f)}</section>`;
      const types0 = FFON() ? [...TYPES, ["file", "File upload"]] : TYPES, types = types0.some(([v]) => v === t) ? types0 : [...types0, [t, t]];
      return `<section class="pg fm" data-fm-field><h4><span>Field</span></h4>
        ${row("Name", nf("fname", el.getAttribute("name") || "", "Label in your email"))}
        ${el.tagName !== "SELECT" && !/^(checkbox|radio)$/.test(t) ? row("Type", sel("ftype", types, t)) : ""}
        ${el.tagName !== "SELECT" && !/^(checkbox|radio)$/.test(t) ? row("Placeholder", nf("fph", el.getAttribute("placeholder") || "", "Shown when empty")) : ""}
        ${row("Required", `<div class="segs"><button type="button" data-fm-req="0" class="${el.required ? "" : "on"}">Optional</button><button type="button" data-fm-req="1" class="${el.required ? "on" : ""}">Required</button></div>`)}
        ${stepRow(el)}${pick(f)}</section>`;
    }
    if (el !== f) return `<section class="pg fm"><h4><span>Form</span></h4>${pick(f)}</section>`;
    const ext = external(f), redir = fromRel(f.getAttribute("data-gs-redirect") || ""), pages = (E().files && E().files.pages) || [];
    if (ext || f.getAttribute("data-gs-form") === "off") {
      return `<section class="pg fm"><h4><span>Form</span></h4>
        <p class="ptxt-note">${ext ? `This form sends to ${esc((ext.match(/^https?:\/\/([^/]+)/) || [, ext])[1])}${SERVICES.test(ext) ? ", an outside form service" : ""}.` : "This form doesn't send messages."} Switch to Bilvo to get messages by email or webhook, with no outside account.</p>
        <button type="button" class="btn sm light fm-wide" data-fm-own>Send with Bilvo</button></section>`;
    }
    const M = multi(f), S = stepsOf(f), at = M ? cur(f) : 0, pr = f.querySelector(".gs-form-progress"), look = (pr && pr.getAttribute("data-gs-progress")) || "bar";
    const stepsCard = !M ? "" : `<section class="pg fm" data-fm-steps><h4><span>Steps</span><span class="fm-meta">${S.length}</span></h4>
      <div class="fm-steps">${S.map((st, k) => { const n = fieldsIn(st); return `<div class="fm-step${k === at ? " on" : ""}" data-fm-sgo="${k}" title="Show this step on the page">
        <span class="fm-sn">${k + 1}</span><label class="nf"><input data-fm-stitle="${k}" value="${esc(stepTitle(st, k))}" placeholder="Step ${k + 1}" spellcheck="false" autocomplete="off" aria-label="Step ${k + 1} title"></label>
        <span class="fm-sct">${n ? n + (n === 1 ? " field" : " fields") : "empty"}</span>
        <span class="fm-sacts">${k > 0 ? `<button type="button" class="fm-sx" data-fm-sup="${k}" title="Move up">${ICON('<path d="M6 15l6-6 6 6" stroke-width="1.8"/>')}</button>` : ""}${S.length > 1 ? `<button type="button" class="fm-sx" data-fm-sdel="${k}" title="Remove this step (its fields move to the step before)">${ICON('<path d="M7 7l10 10M17 7L7 17" stroke-width="1.8"/>')}</button>` : ""}</span></div>`; }).join("")}</div>
      <button type="button" class="fm-link fm-sadd" data-fm-sadd>+ Add a step</button>
      ${row("Progress", `<div class="segs">${[["bar", "Bar"], ["dots", "Dots"], ["text", "Text"], ["none", "None"]].map(([v, l]) => `<button type="button" data-fm-prog="${v}" class="${look === v ? "on" : ""}">${l}</button>`).join("")}</div>`)}
    </section>`;
    return `<section class="pg fm"><h4><span>Form</span></h4>
      ${row("Name", nf("name", f.getAttribute("data-gs-form-name") || "", "Contact form"))}
      ${row("Layout", `<div class="segs"><button type="button" data-fm-steps-on="0" class="${M ? "" : "on"}">Single</button><button type="button" data-fm-steps-on="1" class="${M ? "on" : ""}">Multi-step</button></div>`)}
      ${row("After send", `<div class="segs"><button type="button" data-fm-after="msg" class="${redir ? "" : "on"}">Message</button><button type="button" data-fm-after="page" class="${redir ? "on" : ""}">Page</button></div>`)}
      ${redir ? row("Page", sel("redirect", [...pages.map((p) => [p, pageName(p)]), ...(pages.includes(redir) ? [] : [[redir, redir]])], redir)) : ""}
      ${row("Design", `<div class="fm-views">${[["form", "Form", '<rect x="8" y="6" width="32" height="5" rx="2" class="l"/><rect x="8" y="14" width="32" height="5" rx="2" class="l"/><rect x="8" y="23" width="13" height="5" rx="2.5" class="a"/>'],
          ...(redir ? [] : [["done", "Success", '<circle cx="24" cy="12" r="6" class="a"/><path d="M21.3 12.2l1.8 1.8 3.6-3.7" class="c"/><rect x="13" y="22" width="22" height="3" rx="1.5" class="l"/><rect x="17" y="27" width="14" height="2.5" rx="1.25" class="l"/>']]),
          ["err", "Error", '<rect x="8" y="5" width="32" height="4" rx="2" class="l"/><rect x="8" y="12" width="32" height="9" rx="2.5" class="e"/><path d="M12.5 14.7v2.6M12.5 18.9v.1" class="c"/><rect x="16" y="15.3" width="18" height="2.4" rx="1.2" class="l"/><rect x="8" y="24.5" width="13" height="5" rx="2.5" class="a"/>']]
          .map(([v, l, svg]) => { const on = v === viewOf(f); return `<button type="button" data-fm-view="${v}" class="fm-view${on ? " on" : ""}" aria-pressed="${on}"><svg viewBox="0 0 48 34" aria-hidden="true">${svg}</svg><span>${l}</span></button>`; }).join("")}</div>`)}
      ${row("Fields", sel("add", [["", M ? `Add a field to step ${at + 1}…` : "Add a field…"], ...TYPES, ...extras()], ""))}
      ${hiddenOf(f).length ? "" : `<button type="button" class="fm-link fm-more" data-fm-hadd title="Extra information sent with every message, never shown to visitors">+ Hidden field</button>`}
    </section>${stepsCard}${!hiddenOf(f).length ? "" : `<section class="pg fm" data-fm-hidden><h4><span title="Sent with every message, never shown to visitors">Hidden fields</span><span class="fm-meta">${hiddenOf(f).length}</span></h4>
      ${hiddenOf(f).map((x, i) => { const k = hKind(x), a = x.getAttribute("data-gs-hidden") || "";
        return `<div class="fm-hf">${row("Name", `<label class="nf fm-in"><input data-fm-hn="${i}" value="${esc(x.name)}" placeholder="Label in your email" spellcheck="false" autocomplete="off"></label><button type="button" class="fm-sx fm-hx" data-fm-hdel="${i}" title="Remove this hidden field">${ICON('<path d="M7 7l10 10M17 7L7 17" stroke-width="1.8"/>')}</button>`)}
          ${row("Value", sel("hk-" + i, HKINDS, k))}
          ${k === "" ? row("Text", nf("hv-" + i, x.getAttribute("value") || "", "e.g. Homepage form")) : k === "param" ? row("Parameter", nf("hp-" + i, a.slice(6), "e.g. ref")) : ""}</div>`; }).join("")}
      <button type="button" class="fm-link fm-sadd" data-fm-hadd>+ Add a hidden field</button></section>`}
    <section class="pg fm" data-fm-dest><h4><span>Send to</span></h4><p class="ptxt-note">Loading…</p></section>${MAILON() ? `<section class="pg fm" data-fm-mail hidden></section>` : ""}${window.FormCMS ? FormCMS.cardHtml() : ""}${FFON() ? `
    <section class="pg fm" data-fm-files><h4><span>Files</span></h4><p class="ptxt-note">Loading…</p></section>` : ""}`;
  };

  // ---------- files visitors sent (gateway formfiles.py, /api/formfiles): usage, open, download, delete, zip ----------
  const FS = { scope: "site", more: false };
  const hsize = (n) => { n = +n || 0; const u = ["bytes", "KB", "MB", "GB"]; let i = 0; while (n >= 1024 && i < 3) { n /= 1024; i++; } return (i ? (Math.round(n * 10) / 10) : n) + " " + u[i]; };
  const fdate = (t) => { try { return new Date(t * 1000).toLocaleDateString(undefined, { day: "numeric", month: "short", year: new Date(t * 1000).getFullYear() === new Date().getFullYear() ? undefined : "numeric" }); } catch (e) { return ""; } };
  const UPG = ` <a href="https://bilvo.io/pricing" target="_blank" rel="noopener">Upgrade</a>`;
  FU.filesHtml = (X) => filesHtml(X);
  function filesHtml(X) {
    if (!X || X.error) return `<h4><span>Files</span></h4><p class="ptxt-note">${esc((X && X.error) || NET)}</p>`;
    const pct = X.total ? Math.min(100, Math.round(X.used * 100 / X.total)) : 0, list = X.files || [], shown = FS.more ? list : list.slice(0, 8);
    const up = X.plan === "agency" ? "" : UPG;
    return `<h4><span title="Files visitors sent with your forms (all your sites share this space)">Files</span><span class="fm-meta${pct >= 100 ? " full" : ""}">${hsize(X.used)} of ${hsize(X.total)}</span></h4>
      <div class="fm-bar" role="progressbar" aria-valuenow="${pct}" aria-valuemin="0" aria-valuemax="100"><i style="width:${Math.max(pct, X.used ? 2 : 0)}%" class="${pct >= 100 ? "full" : pct >= 80 ? "warn" : ""}"></i></div>
      ${pct >= 100 ? `<p class="ptxt-note fm-foot fm-full">Full. Visitors can still send messages, but not files. Delete files you don't need.${up}</p>`
        : pct >= 80 ? `<p class="ptxt-note fm-foot">Almost full (${pct}%). Delete files you don't need.${up}</p>` : ""}
      <div class="segs fm-fscope"><button type="button" data-fm-fscope="site" class="${X.scope !== "all" ? "on" : ""}">This site</button><button type="button" data-fm-fscope="all" class="${X.scope === "all" ? "on" : ""}">All sites</button></div>
      ${list.length ? `<div class="fm-files">${shown.map((x) => `<div class="fm-file" data-fm-fid="${esc(x.id)}">
          <button type="button" class="fm-fname" data-fm-fopen title="${x.kind === "pdf" ? "Download" : "Open"} ${esc(x.name)}"><span>${esc(x.name)}</span></button>
          <span class="fm-fmeta">${fdate(x.at)} · ${hsize(x.size)}${X.scope === "all" && x.site_name ? " · " + esc(x.site_name) : ""}</span>
          <span class="fm-sacts"><button type="button" class="fm-sx" data-fm-fdl title="Download">${ICON('<path d="M12 4v11M7 10l5 5 5-5M5 20h14" stroke-width="1.8"/>')}</button><button type="button" class="fm-sx" data-fm-fdel title="Delete">${ICON('<path d="M7 7l10 10M17 7L7 17" stroke-width="1.8"/>')}</button></span></div>`).join("")}</div>
        ${list.length > shown.length ? `<button type="button" class="fm-link fm-sadd" data-fm-fmore>Show all ${X.count || list.length}</button>`
          : (X.count || 0) > list.length ? `<button type="button" class="fm-link fm-sadd" data-fm-folder>Show older files (${X.count - list.length} more)</button>` : ""}
        <div class="fm-fbar"><button type="button" class="fm-link" data-fm-fzip>Download all (zip)</button><button type="button" class="fm-link" data-fm-fdelall>Delete all</button></div>`
        : `<p class="ptxt-note">No files yet. Add a File upload field (Fields → Add a field…), and files visitors send show here.</p>`}
      <p class="ptxt-note fm-foot">JPG, PNG or PDF · up to ${hsize(X.per_file)} each.${X.keep_days ? ` On Free, files are removed ${X.keep_days} days after they arrive.` : ""}</p>`;
  }
  // a tiny zip writer (stored, not compressed: JPG/PNG/PDF are compressed already); the browser builds it, nothing passes bilvo.io
  const CRC = (() => { const t = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
  const crc32 = (u8) => { let c = 0xFFFFFFFF; for (let i = 0; i < u8.length; i++) c = CRC[(c ^ u8[i]) & 255] ^ (c >>> 8); return (c ^ 0xFFFFFFFF) >>> 0; };
  FU.zip = (items) => {                                   // [{name, data: Uint8Array, at}] → Blob
    const enc = new TextEncoder(), parts = [], cen = []; let off = 0;
    const dos = (t) => { const d = new Date((t || Date.now() / 1000) * 1000); return [((d.getHours() << 11) | (d.getMinutes() << 5) | (d.getSeconds() >> 1)) & 0xFFFF, (((Math.max(1980, d.getFullYear()) - 1980) << 9) | ((d.getMonth() + 1) << 5) | d.getDate()) & 0xFFFF]; };
    for (const it of items) {
      const nm = enc.encode(it.name), crc = crc32(it.data), [tm, dt] = dos(it.at), n = it.data.length;
      const h = new DataView(new ArrayBuffer(30)); h.setUint32(0, 0x04034b50, true); h.setUint16(4, 20, true); h.setUint16(6, 0x0800, true); h.setUint16(8, 0, true);
      h.setUint16(10, tm, true); h.setUint16(12, dt, true); h.setUint32(14, crc, true); h.setUint32(18, n, true); h.setUint32(22, n, true); h.setUint16(26, nm.length, true); h.setUint16(28, 0, true);
      parts.push(h.buffer, nm, it.data);
      const c = new DataView(new ArrayBuffer(46)); c.setUint32(0, 0x02014b50, true); c.setUint16(4, 20, true); c.setUint16(6, 20, true); c.setUint16(8, 0x0800, true); c.setUint16(10, 0, true);
      c.setUint16(12, tm, true); c.setUint16(14, dt, true); c.setUint32(16, crc, true); c.setUint32(20, n, true); c.setUint32(24, n, true); c.setUint16(28, nm.length, true); c.setUint32(42, off, true);
      cen.push(c.buffer, nm); off += 30 + nm.length + n;
    }
    const cs = cen.reduce((a, b) => a + b.byteLength, 0), e = new DataView(new ArrayBuffer(22));
    e.setUint32(0, 0x06054b50, true); e.setUint16(8, items.length, true); e.setUint16(10, items.length, true); e.setUint32(12, cs, true); e.setUint32(16, off, true);
    return new Blob([...parts, ...cen, e.buffer], { type: "application/zip" });
  };
  const fapi = (body) => api("/api/formfiles", { method: "POST", body: JSON.stringify(body), headers: { "Content-Type": "application/json" } }).catch(() => null);
  const fetchIn = (url) => { const fr = document.createElement("iframe"); fr.hidden = true; fr.src = url; document.body.appendChild(fr); setTimeout(() => fr.remove(), 60000); };   // a download (the file says "attachment")
  async function zipAll(X, btn) {
    btn.disabled = true;
    for (let k = 0; k < 20 && (X.count || 0) > (X.files || []).length; k++) {   // every file, not only the ones shown
      btn.textContent = "Listing files…";
      const last = X.files.slice(-1)[0], r = await api("/api/formfiles?before=" + encodeURIComponent(last.at) + (X.scope === "all" ? "&scope=all" : ""), { timeout: 20000 }).catch(() => null);
      if (!r || !r.ok) break;
      if ((r.d.scope || "") !== (X.scope || "") || (r.d.site || "") !== (X.site || "")) { btn.disabled = false; btn.textContent = "Download all (zip)"; return gsAlert("This site changed in another tab. Close the form panel and open it again."); }
      X.count = r.d.count;                                       // files may have gone meanwhile
      const have = new Set(X.files.map((y) => y.id)), add = (r.d.files || []).filter((y) => !have.has(y.id));
      if (!add.length) { X.count = X.files.length; break; }
      X.files = X.files.concat(add);
    }
    btn.disabled = false; btn.textContent = "Download all (zip)";
    const files = (X.files || []).slice(0, 5000); if (!files.length) return;
    if ((X.files || []).length > 5000) return gsAlert("That's more than 5,000 files. Download them from “This site” one site at a time.");
    if ((X.count || 0) > files.length) return gsAlert("Some older files couldn't be listed. Please try again.");
    const total = files.reduce((a, x) => a + (+x.size || 0), 0);
    if (total > 1.5 * 1024 ** 3) return gsAlert("That's more than 1.5 GB of files. Download them from “This site” one site at a time, or a few at a time with the download buttons.");
    btn.disabled = true; const items = [], seen = {};
    try {
      for (let i = 0; i < files.length; i += 10) {            // 10 links at a time, fetched at once (each lives 5 minutes)
        const x = await fapi({ op: "links", ids: files.slice(i, i + 10).map((f) => f.id) });
        if (!x || !x.ok) throw new Error((x && x.d && x.d.error) || NET);
        for (const f of x.d.files) {
          btn.textContent = `Downloading ${items.length + 1} of ${files.length}…`;
          const r = await fetch(f.url, { credentials: "omit", cache: "no-store" }); if (!r.ok) throw new Error("A file couldn't be downloaded. Try again.");
          let nm = f.name, k = 2; while (seen[nm.toLowerCase()]) nm = f.name.replace(/(\.\w+)?$/, ` (${k++})$1`); seen[nm.toLowerCase()] = 1;
          items.push({ name: nm, data: new Uint8Array(await r.arrayBuffer()), at: f.at });
        }
      }
      const a = document.createElement("a"); a.href = URL.createObjectURL(FU.zip(items)); a.download = "form-files-" + new Date().toISOString().slice(0, 10) + ".zip";
      document.body.appendChild(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 30000);
      say(`${items.length} file${items.length === 1 ? "" : "s"} zipped`);
    } catch (e) { gsAlert(e.message || NET); }
    finally { if (btn.isConnected) { btn.disabled = false; btn.textContent = "Download all (zip)"; } }
  }
  function wireFiles(box) {
    const sec = box.querySelector("[data-fm-files]"); if (!sec) return;
    let X = null;
    const load_ = () => api("/api/formfiles" + (FS.scope === "all" ? "?scope=all" : ""), { timeout: 20000 }).then((r) => (r.ok ? r.d : { error: (r.d && r.d.error === "off") ? "File uploads aren't on for this account." : (r.d && r.d.error) || NET })).catch(() => ({ error: NET }));
    const draw = (x) => {
      if (!sec.isConnected) return; X = x; sec.innerHTML = filesHtml(x);
      sec.querySelectorAll("[data-fm-fscope]").forEach((b) => b.onclick = () => { FS.scope = b.dataset.fmFscope; FS.more = false; load_().then(draw); });
      const mo = sec.querySelector("[data-fm-fmore]"); if (mo) mo.onclick = () => { FS.more = true; draw(X); };
      const ol = sec.querySelector("[data-fm-folder]");
      if (ol) ol.onclick = async () => {                         // the next 500, older than the last one shown
        const last = (X.files || []).slice(-1)[0]; if (!last) return; ol.disabled = true;
        const r = await api("/api/formfiles?before=" + encodeURIComponent(last.at) + (FS.scope === "all" ? "&scope=all" : ""), { timeout: 20000 }).catch(() => null);
        if (!r || !r.ok) { ol.disabled = false; return gsAlert((r && r.d && r.d.error) || NET); }
        const have = new Set(X.files.map((y) => y.id)); X.files = X.files.concat((r.d.files || []).filter((y) => !have.has(y.id)));
        FS.more = true; draw(X);
      };
      sec.querySelectorAll(".fm-file").forEach((rw) => {
        const id = rw.dataset.fmFid, f = (X.files || []).find((y) => y.id === id) || {};
        const open = async (download) => {
          const w = !download && f.kind !== "pdf" ? window.open("about:blank", "_blank") : null;    // opened now (a pop-up after the wait is blocked)
          const x2 = await fapi({ op: "link", id, download: download || f.kind === "pdf" });
          if (!x2 || !x2.ok) { if (w) w.close(); return gsAlert((x2 && x2.d && x2.d.error) || NET); }
          if (w) { try { w.opener = null; } catch (e) {} w.location = x2.d.url; } else fetchIn(x2.d.url);
        };
        rw.querySelector("[data-fm-fopen]").onclick = () => open(false);
        rw.querySelector("[data-fm-fdl]").onclick = () => open(true);
        rw.querySelector("[data-fm-fdel]").onclick = async () => {
          if (!(await gsConfirm(`“${f.name}” is deleted for good. It can't be brought back.`, { title: "Delete this file?", yes: "Delete", danger: true }))) return;
          const x2 = await fapi({ op: "delete", ids: [id] }); if (!x2 || !x2.ok) return gsAlert((x2 && x2.d && x2.d.error) || NET);
          say("File deleted"); load_().then(draw);
        };
      });
      const z = sec.querySelector("[data-fm-fzip]"); if (z) z.onclick = () => zipAll(X, z);
      const da = sec.querySelector("[data-fm-fdelall]");
      if (da) da.onclick = async () => {
        const n = X.count || (X.files || []).length; if (!n) return;
        if (!(await gsConfirm(`All ${n} file${n === 1 ? "" : "s"} ${X.scope === "all" ? "from every site" : "from this site"} are deleted for good. They can't be brought back. Download them first if you need them.`, { title: "Delete all files?", yes: "Delete all", danger: true }))) return;
        da.disabled = true; let done = 0, err = "";
        for (let k = 0; k < 500; k++) {                          // the server deletes 200 per call
          da.textContent = `Deleting… ${done} of ${n}`;
          const x2 = await fapi({ op: "delete_all", scope: X.scope === "all" ? "all" : "site", site: X.site || "" });
          if (!x2 || !x2.ok) { err = (x2 && x2.d && x2.d.error) || NET; break; }
          done += x2.d.deleted || 0; if (!x2.d.left || !x2.d.deleted) break;
        }
        if (err) gsAlert(err); else say(`${done} file${done === 1 ? "" : "s"} deleted`);
        load_().then(draw);
      };
    };
    load_().then(draw);
  }

  // Changing the email: a window in the middle of the page area while the new address is confirmed. It checks by itself every
  // few seconds and closes once the link is pressed; "Skip for now" (or Esc) keeps messages going where they went.
  function confirmWin(F, redraw) {
    const to = F.pending; if (!to) return;
    const old = document.getElementById("fmConfirm"); if (old) old._close(false);
    const st = document.getElementById("frameWrap") || document.getElementById("stage") || document.body, w = document.createElement("div");
    w.id = "fmConfirm"; w.className = "dlg-wrap gsd fm-modal";
    w.innerHTML = `<div class="dlg gsd2 t-info" role="dialog" aria-modal="true" aria-labelledby="fmcT">
      <div class="gd-head"><span class="gd-ico">${ICON('<rect x="3" y="5" width="18" height="14" rx="3" stroke-width="1.8"/><path d="M3.5 7l8.5 6 8.5-6" stroke-width="1.8"/>')}</span>
        <h3 id="fmcT">Confirm this email first</h3><button type="button" class="gd-x" data-x aria-label="Skip for now">×</button></div>
      <div class="gd-msg">It's not your account email, so open the link we sent to <b>${esc(to)}</b>.</div>
      <p class="fm-mnote" data-note>Until then, messages go to ${esc(F.email || "your account email")}.</p>
      <div class="gd-acts"><button type="button" class="gd-b quiet" data-skip>Skip for now</button><button type="button" class="gd-b quiet" data-resend>Resend</button><button type="button" class="gd-b main" data-check>I've confirmed</button></div></div>`;
    document.body.appendChild(w);
    // over the page itself (the part of it on screen), never the chat or the panels
    const place = () => { const r = st.getBoundingClientRect(), t = Math.max(0, r.top), b = Math.min(innerHeight, r.bottom), rt = Math.min(innerWidth, r.right);
      const ch = document.getElementById("chat"), cr = ch && ch.offsetParent ? ch.getBoundingClientRect() : null;   // the chat panel can sit over the page's left side
      const l = Math.max(0, r.left, cr && cr.right > r.left && cr.left <= r.left + 4 ? cr.right : 0);
      Object.assign(w.style, { left: l + "px", top: t + "px", width: Math.max(0, rt - l) + "px", height: Math.max(0, b - t) + "px" }); };
    place(); addEventListener("resize", place);
    let timer = null, done = false;
    const close = (ok) => { if (done) return; done = true; clearInterval(timer); removeEventListener("resize", place); document.removeEventListener("keydown", key, true); w.remove(); };
    w._close = close;
    const finish = (x) => { close(true); ST = x; redraw && redraw(x); say("Confirmed. Messages now go to " + x.email); };
    const check = async (manual) => {
      const r = await api("/api/forms").catch(() => null); if (done || !r || !r.ok) return;
      if (!r.d.pending && r.d.email === to) return finish(r.d);
      if (!r.d.pending) { close(false); ST = r.d; redraw && redraw(r.d); return; }      // skipped or changed elsewhere
      if (manual) { const n = w.querySelector("[data-note]"); n.textContent = "Not confirmed yet. Check your inbox."; n.classList.add("warn"); }
    };
    const skip = async () => { close(false); const x = await post({ op: "skip" }); if (x) { redraw && redraw(x); say("Skipped. Messages keep going to " + x.email); } };
    const key = (e) => { if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); skip(); } };
    document.addEventListener("keydown", key, true);
    w.querySelector("[data-x]").onclick = skip; w.querySelector("[data-skip]").onclick = skip;
    w.querySelector("[data-check]").onclick = () => check(true);
    w.querySelector("[data-resend]").onclick = async (e) => { const x = await post({ op: "resend" }, e.currentTarget, "Sending…"); if (x) say("Sent again to " + to); };
    timer = setInterval(() => check(false), 4000);
    setTimeout(() => { const b = w.querySelector("[data-check]"); if (b) b.focus(); }, 30);
  }

  let hookOpen = false;                                 // the Webhook box shows once asked for (or set)
  FU.destHtml = (F) => destHtml(F);                        // (the builder test reads the Send to box from a status)
  function destHtml(F) {
    if (window.BILVO_OSS && F && !F.error) return ossDest(F);
    if (!F || F.error) return `<h4><span>Send to</span></h4><p class="ptxt-note">${esc(F && F.error === "no_site" ? "Only the site's owner can choose where form messages go." : (F && F.error) || NET)}</p>`;
    const L = F.webhook_last, ago = (t) => { const m = Math.round((Date.now() / 1000 - t) / 60); return m < 1 ? "just now" : m < 60 ? m + " min ago" : m < 1440 ? Math.round(m / 60) + " h ago" : Math.round(m / 1440) + " d ago"; };
    const full = F.month_max && F.month_used >= F.month_max;
    const act = (k, ...a) => `<button type="button" class="fm-link" data-fm-do="${k}">${a[0]}</button>`;
    const acct = (F.account || (window.GS && GS.me && GS.me.email) || "").toLowerCase();
    const eVal = F.email || acct;                                                   // in use now: their login email unless they chose another
    const eDot = F.pending ? "warn" : "ok", hDot = !F.webhook ? "" : L && !L.ok ? "bad" : "ok";
    const eLine = F.pending ? `<span class="warn" title="Waiting for ${esc(F.pending)} to be confirmed">Confirming…</span>${act("modal", "Open")}${act("skip", "Skip")}`
      : F.default ? `<span>Your account email</span>${act("test", "Test")}` : `<span>Confirmed</span>${act("test", "Test")}${act("remove", "Use account email")}`;
    const hLine = !F.webhook ? `<span></span>`
      : `<span class="${L && !L.ok ? "bad" : ""}" title="${L ? esc((L.ok ? "Last sent " : "Last try failed ") + ago(L.at) + " (" + L.status + ")") : ""}">${L ? (L.ok ? "Working" : "Failed") : "Saved"}</span>${act("hook_test", "Test")}${act("copy", "Secret").replace("fm-link", "fm-link\" title=\"Copy the signing secret")}${act("hook_off", "Remove")}`;
    return `<h4><span title="Used by every form on this site">Send to</span>${F.month_max ? `<span class="fm-meta${full ? " full" : ""}" title="Form messages this month">${F.month_used} / ${F.month_max} this month</span>` : ""}</h4>
      ${row("Email", `<label class="nf fm-in"><input data-fm="email" type="email" value="${esc(eVal)}" placeholder="you@business.com" spellcheck="false" autocomplete="email">${eDot ? `<i class="fm-dot ${eDot}"></i>` : ""}</label>`)}
      <div class="fm-line" data-fm-line="email">${eLine}</div>
      <button type="button" class="fm-go" data-fm-do="set" data-fm-for="email" hidden>Send confirmation link</button>
      ${F.webhook || hookOpen ? row("Webhook", `<label class="nf fm-in"><input data-fm="hook" type="url" value="${esc(F.webhook || "")}" placeholder="https://… (Zapier, Make, n8n)" spellcheck="false" autocomplete="off">${hDot ? `<i class="fm-dot ${hDot}"></i>` : ""}</label>`) + `<div class="fm-line" data-fm-line="hook">${hLine}</div><button type="button" class="fm-go" data-fm-do="hook" data-fm-for="hook"${F.webhook ? " hidden" : ""}>Save webhook</button>` : `<button type="button" class="fm-link fm-more" data-fm-do="hookopen">+ Webhook</button>`}
      ${F.spam ? `<p class="ptxt-note fm-foot fm-spam" title="${esc("Blocked so far. Latest: " + (F.spam_last || []).map((s) => ago(s.at) + " · " + (String(s.why).startsWith("fix:") ? "asked to fix " + String(s.why).slice(4) : "bot") + (s.look ? " · " + s.look : "")).join("\n"))}">Spam blocked: ${F.spam}</p>` : ""}
      ${F.free || full ? `<p class="ptxt-note fm-foot">${full ? (F.free ? "Monthly limit reached. " : "Monthly limit reached. Resets on the 1st.") : "Free: 10 a month. "}${F.free ? `<a href="https://bilvo.io/pricing" target="_blank" rel="noopener">Upgrade</a>` : ""}</p>` : ""}`;
  }

  // Bilvo Self-Hosted: no email service here. Messages go to a webhook or form service the owner picks (Zapier, Make, n8n,
  // Formspree, Web3Forms or their own app); messages sent from the preview are also kept on this computer (CSV download).
  function ossDest(F) {
    const L = F.webhook_last, hDot = !F.webhook ? "" : L && !L.ok ? "bad" : "ok";
    const act = (k, l) => `<button type="button" class="fm-link" data-fm-do="${k}">${l}</button>`;
    const hLine = !F.webhook ? `<span>Not set yet</span>` : `<span class="${L && !L.ok ? "bad" : ""}">${L ? (L.ok ? "Working" : "Failed") : "Saved"}</span>${act("hook_test", "Test")}${act("hook_off", "Remove")}`;
    const n = +F.entries || 0;
    return `<h4><span title="Used by every form on this site">Send to</span></h4>
      ${row("Webhook", `<label class="nf fm-in"><input data-fm="hook" type="url" value="${esc(F.webhook || "")}" placeholder="https://… (Zapier, Make, n8n, Formspree)" spellcheck="false" autocomplete="off">${hDot ? `<i class="fm-dot ${hDot}"></i>` : ""}</label>`)}
      <div class="fm-line" data-fm-line="hook">${hLine}</div><button type="button" class="fm-go" data-fm-do="hook" data-fm-for="hook"${F.webhook ? " hidden" : ""}>Save webhook</button>
      <p class="ptxt-note fm-foot">Every message goes to this address, from your downloaded site too.${n ? ` ${n} message${n === 1 ? "" : "s"} from your preview kept here: <a href="${esc(F.entries_csv || "")}" download>Download CSV</a>.` : ""}</p>`;
  }

  function setType(el, t) {
    const d = el.ownerDocument; let n = el;
    const toArea = t === "textarea", isArea = el.tagName === "TEXTAREA";
    if (toArea !== isArea) {
      n = d.createElement(toArea ? "textarea" : "input");
      for (const a of el.attributes) if (!(toArea && a.name === "type") && a.name !== "rows") n.setAttribute(a.name, a.value);
      if (toArea) n.setAttribute("rows", "4");
      el.replaceWith(n);
    }
    if (!toArea) n.setAttribute("type", t);
    if (t === "file") { n.setAttribute("accept", GSForm.ACCEPT); n.removeAttribute("placeholder"); n.classList.add("gs-file"); }
    else { n.removeAttribute("accept"); n.removeAttribute("multiple"); n.classList.remove("gs-file"); }
    return n;
  }
  function addField(f, t) {
    const d = f.ownerDocument, L = { text: "Text", email: "Email", tel: "Phone", number: "Number", date: "Date", url: "Website", textarea: "Message", choice: "Choose one", choices: "Choose any", rating: "Your rating", file: "Upload a file" }[t] || "Field";
    const taken = new Set([...f.querySelectorAll("[name]")].map((x) => x.getAttribute("name")));
    let name = L.toLowerCase(), i = 2; while (taken.has(name)) name = L.toLowerCase() + "-" + i++;
    // a copy of the form's own field look when it has one (its classes and gse styles come along with new ids)
    const like = EXTRA.some(([v]) => v === t) ? null : [...f.querySelectorAll("label")].find((l) => l.querySelector("input:not([type=checkbox]):not([type=radio]), textarea"));
    let lab, inp;
    if (like) {
      lab = like.cloneNode(true); I().reId(lab);
      const old = lab.querySelector("input, textarea"), span = [...lab.querySelectorAll("*")].find((x) => x.children.length === 0 && x.textContent.trim() && x !== old);
      inp = setType(old, t); inp.setAttribute("name", name); inp.removeAttribute("required"); inp.setAttribute("placeholder", ""); inp.value = "";
      if (span) span.textContent = L;
    } else {
      const o = /^choices?$/.test(t) ? ["Option 1", "Option 2", "Option 3"] : undefined;
      lab = fromHtml(d, GSForm.field(GSForm.clean({ fields: [{ label: L, name, type: t, options: o }] }).fields[0])); inp = lab.querySelector("input, textarea, select");
      if (EXTRA.some(([v]) => v === t) && t !== "file") inp = lab;
    }
    if (multi(f)) { stepsOf(f)[cur(f)].appendChild(lab); FU.styleNew(); return inp; }
    const btn = [...f.querySelectorAll("button, input[type=submit]")].filter((b) => (b.type || "submit") === "submit").pop();
    let at = btn ? (btn.parentElement === f ? btn : [...f.children].find((c) => c.contains(btn))) : null;
    const eb = f.querySelector(":scope > [data-gs-form-error]"); if (eb && (!at || eb.compareDocumentPosition(at) & 4)) at = eb;   // fields go above the error box
    f.insertBefore(lab, at || null);
    if (!like) FU.styleNew();
    return inp;
  }

  FU.wire = (box, el) => {
    if (!FU.on()) return;
    const f = formOf(el); if (!f) return;
    const secs = box.querySelectorAll("section.fm"); if (!secs.length) return;
    const dirty = () => E().markDirty();
    box.querySelectorAll("[data-fm-select]").forEach((b) => b.onclick = () => E().select(f));
    // the field
    const fs = box.querySelector("[data-fm-field]");
    if (fs) {
      const nm = fs.querySelector('[data-fm="fname"]');
      if (nm) nm.onchange = () => { const v = nm.value.trim().replace(/\s+/g, "-").replace(/[^\w\-.]/g, "").slice(0, 60); if (v) el.setAttribute("name", v); else el.removeAttribute("name"); nm.value = v; dirty(); };
      const ph = fs.querySelector('[data-fm="fph"]'); if (ph) ph.onchange = () => { ph.value.trim() ? el.setAttribute("placeholder", ph.value.trim()) : el.removeAttribute("placeholder"); dirty(); };
      const ty = fs.querySelector('[data-fm="ftype"]'); if (ty) ty.onchange = () => { E().markStep && E().markStep(); const n = setType(el, ty.value); dirty(); E().select(n); };
      fs.querySelectorAll("[data-fm-req]").forEach((b) => b.onclick = () => { el.toggleAttribute("required", b.dataset.fmReq === "1"); fs.querySelectorAll("[data-fm-req]").forEach((x) => x.classList.toggle("on", x === b)); dirty(); });
      const kd = fs.querySelector('[data-fm="fkinds"]'); if (kd) kd.onchange = () => { E().markStep && E().markStep(); el.setAttribute("accept", (KINDS.find(([v]) => v === kd.value) || KINDS[0])[2]); dirty(); };
      fs.querySelectorAll("[data-fm-multi]").forEach((b) => b.onclick = () => { el.toggleAttribute("multiple", b.dataset.fmMulti === "1"); fs.querySelectorAll("[data-fm-multi]").forEach((x) => x.classList.toggle("on", x === b)); dirty(); });
    }
    const gc = box.querySelector("[data-fm-group]"), g = gc && groupOf(el);
    if (gc && g) {
      const ins = () => [...g.querySelectorAll("input")];
      const nm = gc.querySelector('[data-fm="gname"]');
      if (nm) nm.onchange = () => { const v = nm.value.trim().replace(/\s+/g, "-").replace(/[^\w\-.]/g, "").slice(0, 60); nm.value = v; if (v) ins().forEach((x) => x.setAttribute("name", v)); dirty(); };
      const many = () => g.getAttribute("data-gs-choices") === "many" || !!g.querySelector("input[type=checkbox]");
      const setReq = (on) => { if (many()) { g.toggleAttribute("data-gs-required", on); ins().forEach((x) => x.removeAttribute("required")); } else ins().forEach((x) => x.toggleAttribute("required", on)); };
      gc.querySelectorAll("[data-fm-req]").forEach((b) => b.onclick = () => { setReq(b.dataset.fmReq === "1"); gc.querySelectorAll("[data-fm-req]").forEach((x) => x.classList.toggle("on", x === b)); dirty(); });
      gc.querySelectorAll("[data-fm-many]").forEach((b) => b.onclick = () => {
        const req = many() ? g.hasAttribute("data-gs-required") : ins().some((x) => x.required), m = b.dataset.fmMany === "1";
        g.setAttribute("data-gs-choices", m ? "many" : "one"); ins().forEach((x) => x.type = m ? "checkbox" : "radio"); setReq(req);
        gc.querySelectorAll("[data-fm-many]").forEach((x) => x.classList.toggle("on", x === b)); dirty();
      });
      const op = gc.querySelector('[data-fm="opts"]');
      if (op) op.onchange = () => {
        const list = op.value.split("\n").map((x) => x.trim()).filter(Boolean).slice(0, 30); if (!list.length) { op.value = [...g.querySelectorAll(".gs-choice")].map((l) => l.textContent.trim()).join("\n"); return; }
        E().markStep && E().markStep();
        const cards = [...g.querySelectorAll("label")].filter((l) => l.querySelector("input")), proto = cards[0], at = cards[cards.length - 1];
        if (!proto) return;
        const nm0 = proto.querySelector("input").name, req = !many() && ins().some((x) => x.required);
        let last = at;
        list.forEach((t, k) => {
          let c = cards[k];
          if (!c) { c = proto.cloneNode(true); I().reId(c); c.querySelector("input").checked = false; last.after(c); }
          const i = c.querySelector("input"); i.value = t; i.name = nm0; i.toggleAttribute("required", req);
          const sp = [...c.querySelectorAll("*")].find((x) => x.children.length === 0 && x !== i) || c; sp.textContent = t; last = c;
        });
        cards.slice(list.length).forEach((c) => c.remove());
        dirty();
      };
    }
    const fst = box.querySelector('[data-fm="fstep"]');
    if (fst) fst.onchange = () => {
      const k = +fst.value, x = fieldBox(g && f.contains(g) ? g : el), S = stepsOf(f); if (!x || !S[k]) return;
      E().markStep && E().markStep(); S[k].appendChild(x); edShow(f, k); dirty(); E().select(el); say(`Moved to step ${k + 1}`);
    };
    if (el !== f) return;
    const own = box.querySelector("[data-fm-own]");
    if (own) own.onclick = () => { E().markStep && E().markStep(); f.removeAttribute("action"); f.setAttribute("method", "post"); f.setAttribute("data-gs-form", "bilvo"); dirty(); E().select(f); say("This form now sends with Bilvo"); };
    const nm = box.querySelector('[data-fm="name"]');
    if (nm) nm.onchange = () => { const v = nm.value.trim().slice(0, 80); v ? f.setAttribute("data-gs-form-name", v) : f.removeAttribute("data-gs-form-name"); dirty(); };
    edCss(); if (f.classList.contains("gs-form")) ensureCss();     // a form the AI made: its styles in the page
    box.querySelectorAll("[data-fm-view]").forEach((b) => b.onclick = () => {
      f.removeAttribute("data-gs-ed-done"); f.removeAttribute("data-gs-ed-err");
      if (b.dataset.fmView === "err") {
        if (!f.querySelector("[data-gs-form-error]")) {            // an older form: an error box above its button
          E().markStep && E().markStep(); looks.length = 0;
          const bt = submitOf(f), at = bt ? (bt.parentElement === f ? bt : [...f.children].find((c) => c.contains(bt))) : null;
          f.insertBefore(errBox(f.ownerDocument), at || null); FU.styleNew(); dirty();
        }
        f.setAttribute("data-gs-ed-err", "");
        say("This shows above the button if a message can't be sent. Double-click the words to change them.");
      } else if (b.dataset.fmView === "done") {
        if (!f.querySelector("[data-gs-form-success]")) {          // an older form: its thank-you words become a box to design
          E().markStep && E().markStep(); looks.length = 0;
          f.appendChild(thanks(f.ownerDocument, f.getAttribute("data-gs-success") || "")); FU.styleNew(); f.removeAttribute("data-gs-success"); dirty();
        }
        f.setAttribute("data-gs-ed-done", "");
        say("This is what visitors see after sending. Double-click the words to change them.");
      }
      I().show(f);
    });
    const rd = box.querySelector('[data-fm="redirect"]'); if (rd) rd.onchange = () => { f.setAttribute("data-gs-redirect", relTo(rd.value)); dirty(); };
    box.querySelectorAll("[data-fm-after]").forEach((b) => b.onclick = () => {
      if (b.dataset.fmAfter === "page") { const ps = (E().files && E().files.pages) || []; f.setAttribute("data-gs-redirect", relTo(ps.find((p) => /thank|success|merci/i.test(p)) || ps[0] || "index.html")); }
      else f.removeAttribute("data-gs-redirect");
      dirty(); I().show(f);
    });
    box.querySelectorAll("[data-fm-steps-on]").forEach((b) => b.onclick = () => {
      const on = b.dataset.fmStepsOn === "1"; if (on === multi(f)) return;
      E().markStep && E().markStep(); looks.length = 0;
      if (on) { toSteps(f); say("Your form now has 2 steps. Click a step to see it, or add more."); }
      else { toOne(f); say("Single form: all fields show together."); }
      dirty(); I().show(f);
    });
    const sc = box.querySelector("[data-fm-steps]");
    if (sc) {
      sc.querySelectorAll("[data-fm-sgo]").forEach((r) => r.onclick = (e) => {
        if (e.target.closest("input, button")) return;
        f.removeAttribute("data-gs-ed-done"); f.removeAttribute("data-gs-ed-err");
        edShow(f, +r.dataset.fmSgo); I().show(f);
      });
      sc.querySelectorAll("[data-fm-stitle]").forEach((i) => {
        i.onfocus = () => { const k = +i.dataset.fmStitle; if (k !== cur(f)) { edShow(f, k); sc.querySelectorAll(".fm-step").forEach((r, j) => r.classList.toggle("on", j === k)); } };
        i.onchange = () => {
          const st = stepsOf(f)[+i.dataset.fmStitle]; if (!st) return;
          let lg = st.querySelector(":scope > legend"); if (!lg) { lg = fromHtml(f.ownerDocument, `<legend class="gs-step-title"></legend>`); st.prepend(lg); }
          lg.textContent = i.value.trim().slice(0, 80) || "Step " + (+i.dataset.fmStitle + 1); i.value = lg.textContent; syncTrack(f); edShow(f, cur(f)); dirty();
        };
        i.onkeydown = (e) => { if (e.key === "Enter") { e.preventDefault(); i.blur(); } };
      });
      const sa = sc.querySelector("[data-fm-sadd]");
      if (sa) sa.onclick = () => { E().markStep && E().markStep(); const n = stepsOf(f).length + 1; addStep(f); dirty(); I().show(f); say(`Step ${n} added. Use “Add a field” above to fill it.`);
        setTimeout(() => { const t = box.querySelector(`[data-fm-stitle="${n - 1}"]`); if (t) { t.focus(); t.select(); } }, 30); };
      sc.querySelectorAll("[data-fm-sdel]").forEach((b) => b.onclick = async () => {
        const k = +b.dataset.fmSdel, st = stepsOf(f)[k], n = st ? fieldsIn(st) : 0;
        if (n && !(await gsConfirm(`Its ${n === 1 ? "field moves" : n + " fields move"} to ${k === 0 ? "the next step" : "step " + k}.`, { title: `Remove step ${k + 1}?`, yes: "Remove" }))) return;
        E().markStep && E().markStep(); const r = delStep(f, k); dirty(); I().show(f);
        say(r === -1 ? "One step left, so the form is a single form again." : "Step removed.");
      });
      sc.querySelectorAll("[data-fm-sup]").forEach((b) => b.onclick = () => { E().markStep && E().markStep(); moveStep(f, +b.dataset.fmSup, -1); dirty(); I().show(f); });
      sc.querySelectorAll("[data-fm-prog]").forEach((b) => b.onclick = () => {
        const pr = f.querySelector(".gs-form-progress"); if (!pr) return;
        pr.setAttribute("data-gs-progress", b.dataset.fmProg); sc.querySelectorAll("[data-fm-prog]").forEach((x) => x.classList.toggle("on", x === b)); dirty();
      });
    }
    box.querySelectorAll("[data-fm-hadd]").forEach((b) => b.onclick = () => {
      E().markStep && E().markStep();
      const taken = new Set([...f.querySelectorAll("[name]")].map((x) => x.name)); let n = "source", i = 2; while (taken.has(n)) n = "source-" + i++;
      const h = fromHtml(f.ownerDocument, GSForm.hiddenField({ name: n, value: f.getAttribute("data-gs-form-name") || "Website form", auto: "" }));
      const last = hiddenOf(f).pop(); if (last) last.after(h); else f.prepend(h);
      dirty(); I().show(f); say("Hidden field added. It's sent with every message but visitors never see it.");
      setTimeout(() => { const t = box.isConnected ? null : document.querySelector(`[data-fm-hn="${hiddenOf(f).length - 1}"]`); if (t) { t.focus(); t.select(); } }, 40);
    });
    const hc = box.querySelector("[data-fm-hidden]");
    if (hc) {
      const H = hiddenOf(f);
      hc.querySelectorAll("[data-fm-hn]").forEach((i) => i.onchange = () => { const x = H[+i.dataset.fmHn]; let v = i.value.trim().replace(/\s+/g, "-").replace(/[^\w\-.]/g, "").replace(/^_+/, "").slice(0, 60);
        if (x && v && v !== x.name) {                                   // never the name of another field (the server joins same names: an 'email' would spoil the visitor's address)
          const taken = new Set([...f.querySelectorAll("[name]")].filter((y) => y !== x).map((y) => y.name)); let n = v, j = 2; while (taken.has(n)) n = v + "-" + j++;
          if (n !== v) say(`“${v}” is already a field in this form, so it's called “${n}”.`);
          x.setAttribute("name", n); dirty();
        }
        i.value = x ? x.name : v; });
      hc.querySelectorAll("[data-fm-hdel]").forEach((b) => b.onclick = () => { const x = H[+b.dataset.fmHdel]; if (!x) return; E().markStep && E().markStep(); x.remove(); dirty(); I().show(f); });
      H.forEach((x, i) => {
        const k = hc.querySelector(`[data-fm="hk-${i}"]`), v = hc.querySelector(`[data-fm="hv-${i}"]`), pp = hc.querySelector(`[data-fm="hp-${i}"]`);
        if (k) k.onchange = () => {
          if (k.value === "") x.removeAttribute("data-gs-hidden"); else { x.setAttribute("data-gs-hidden", k.value === "param" ? "param:ref" : k.value); x.setAttribute("value", ""); }
          if (/^source(-\d+)?$/.test(x.name) && k.value && k.value !== "param") {   // still the starter name: named after what it holds
            const taken = new Set([...f.querySelectorAll("[name]")].filter((y) => y !== x).map((y) => y.name)); let n = k.value === "referrer" ? "came_from" : k.value, j = 2; while (taken.has(n)) n = k.value + "-" + j++; x.setAttribute("name", n); }
          dirty(); I().show(f);
        };
        if (v) v.onchange = () => { x.setAttribute("value", v.value.slice(0, 200)); dirty(); };
        if (pp) pp.onchange = () => { const n = pp.value.trim().replace(/[^\w\-.]/g, "").slice(0, 40); if (n) { x.setAttribute("data-gs-hidden", "param:" + n); dirty(); } pp.value = n || (x.getAttribute("data-gs-hidden") || "").slice(6); };
      });
    }
    const ad = box.querySelector('[data-fm="add"]');
    if (ad) ad.onchange = () => { const t = ad.value; ad.value = ""; if (!t) return; E().markStep && E().markStep(); const inp = addField(f, t); dirty(); E().select(inp);
      say(t === "file" ? "File upload added. Visitors can send a JPG, PNG or PDF with their message." : /^choices?$/.test(t) ? "Added. Type your options in the panel, one per line." : multi(f) ? `Added to step ${cur(f) + 1}. Double-click its label to rename it.` : "Field added. Click its label on the page to rename it."); };
    wireFiles(box);
    // where messages go
    const dest = box.querySelector("[data-fm-dest]"); if (!dest) return;
    const draw = (F) => {
      if (!dest.isConnected) return;
      dest.innerHTML = destHtml(F);
      if (window.FormCMS && F && !F.error) FormCMS.wire(box, f, F);           // "Save to CMS" (formcms-ui.js)
      mailCard(F);
      const v = (k) => (dest.querySelector(`[data-fm="${k}"]`) || {}).value || "";
      dest.querySelectorAll("[data-fm-do]").forEach((b) => b.onclick = async () => {
        const op = b.dataset.fmDo, F0 = ST || {};
        if (op === "hookopen") { hookOpen = true; draw(ST); const h = dest.querySelector('[data-fm="hook"]'); if (h) h.focus(); return; }
        if (op === "copy") { try { await navigator.clipboard.writeText(F0.webhook_secret); say("Secret copied"); } catch (e) { gsAlert(F0.webhook_secret, { title: "Your signing secret" }); } return; }
        if (op === "set") { const e = v("email").trim(); if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e)) return gsAlert("Type the email address messages should go to.");
          const x = await post({ op, email: e }, b, "Sending…"); if (!x) return;
          draw(x);
          if (x.instant) say("Messages now go to " + x.email);
          else if (x.pending) confirmWin(x, draw);
          return; }
        if (op === "modal") return confirmWin(F0, draw);
        if (op === "hook") { const u = v("hook").trim(); if (!u) return gsAlert("Paste the webhook address from your tool (Zapier, Make, n8n or your own app).");
          const x = await post({ op, url: u }, b, "Saving…"); if (x) { say("Webhook saved. Press Test to check it."); draw(x); } return; }
        if (op === "hook_off" && !(await gsConfirm(window.BILVO_OSS ? "Messages stop going to your webhook." : "Messages stop going to your webhook. Your email keeps getting them.", { title: "Remove the webhook?", yes: "Remove", danger: true }))) return;
        const x = await post({ op }, b, "…"); if (!x) return;
        if (op === "test") say("Test email sent to " + x.email);
        if (op === "remove") say("Messages now go to " + x.email);
        if (op === "resend") say("Sent again. Check your inbox.");
        if (op === "hook_test") x.test.ok ? say("Test sent. Your webhook answered " + x.test.status + ".") : gsAlert(`Your webhook didn't accept the test (${x.test.status}). Check the address in your tool.`);
        draw(x);
      });
      // a "Save" / "Send link" appears in the line under a box once what's typed differs from what's saved
      const saved = { email: F && !F.error ? (F.email || "") : "", hook: F && !F.error ? (F.webhook || "") : "" };
      const acct0 = ((F && F.account) || (window.GS && GS.me && GS.me.email) || "").toLowerCase();
      dest.querySelectorAll('[data-fm="email"], [data-fm="hook"]').forEach((i) => {
        const k = i.dataset.fm, line = dest.querySelector(`[data-fm-line="${k}"]`);
        const btn = dest.querySelector(`[data-fm-for="${k}"]`);
        const sync = () => {
          const v = i.value.trim(), changed = !!v && v.toLowerCase() !== saved[k].toLowerCase();
          if (line) line.classList.toggle("changed", changed);
          if (btn) { btn.hidden = !changed; if (k === "email") btn.textContent = v.toLowerCase() === acct0 ? "Use account email" : "Send confirmation link"; }
        };
        i.oninput = sync; sync();
        i.onkeydown = (e) => { if (e.key === "Enter") { e.preventDefault(); dest.querySelector(`[data-fm-do="${k === "email" ? "set" : "hook"}"]`).click(); } if (e.key === "Escape") { i.value = saved[k]; sync(); i.blur(); } };
      });
    };
    // "Email me new entries" for THIS form (default on). Off = no email while its entries are kept as CMS drafts or sent to
    // the webhook; with neither the server keeps emailing (an entry is never lost), and the card says so.
    function mailCard(F) { FU.wireMail(box.querySelector("[data-fm-mail]"), f, F, draw); }
    if (ST) draw(ST);                                 // the last answer at once, then the fresh one
    load(true).then(draw);
  };
})();
