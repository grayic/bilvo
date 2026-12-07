// Bilvo forms (2026-11-07: "when the AI builds a form it should use our Form builder, so everything is synced").
// ONE file makes every form: the builder's Form tool loads it in the browser, the AI runs it with node, so a form the AI
// builds is the same form the Form tool adds — same parts, same marks, the same panel controls it (Form / Field / Send to /
// Design: Form · Success · Error). Sending itself: gateway forms.py (it finds data-gs-form="bilvo").
//
// AI:  node /opt/gsws/gsform.js form '<json>'      → prints the form's HTML (paste it where the form goes)
//      node /opt/gsws/gsform.js css <page.html>   → puts the form styles into that page's <head> once (run after pasting)
// json: {"name":"Quote request","fields":[{"label":"Name","name":"name","type":"text","required":true,"placeholder":"Your name"},…],
//        "button":"Send message","button_class":"btn btn-primary","success_title":"Thank you!","success_text":"…",
//        "error_text":"…","redirect":"thank-you.html","class":"contact-form","vars":{"radius":"999px","accent":"var(--brand)"}}
// field types: text email tel number date url textarea select (options: ["A","B"]) checkbox (a consent line)
//   choice (cards, pick one: options) choices (cards, pick any: options) rating (1–5 stars)
//   file (a JPG, PNG or PDF the visitor adds; "multiple": true = up to 5; "accept": "images" or "pdf" narrows it; kept privately
//   for the owner, linked in the email).
// steps (2026-11-07, multi-step forms): "steps":[{"title":"About you","fields":[…]},{"title":"Your project","fields":[…]}]
//   in place of "fields"; "progress": bar | dots | text | none; "next" / "back": the button words. With no script every step
//   shows as one long form (still sends); the page script (gateway forms.py) shows one step at a time with Next / Back.
// Looks: the styles only set layout and a neutral field look from the text colour (currentColor), at the lowest priority, so
// the site's own CSS and the builder's edits always win. vars tune it per form: radius gap max field border accent.
(function (root, make) {
  const F = make();
  if (typeof module === "object" && module.exports) module.exports = F; else root.GSForm = F;
})(typeof window !== "undefined" ? window : globalThis, function () {
  const F = {};
  const esc = (s) => String(s == null ? "" : s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
  const cls = (v) => String(v == null ? "" : v).split(/\s+/).filter((c) => /^[A-Za-z_][\w-]{0,40}$/.test(c)).slice(0, 6).join(" ");
  const nameOk = (v, d) => String(v || d || "").trim().replace(/\s+/g, "-").replace(/[^\w\-.]/g, "").slice(0, 60) || d;
  // file (2026-12-04): a JPG / PNG / PDF the visitor adds; the page script sends it to private storage (gateway formfiles.py)
  F.TYPES = ["text", "email", "tel", "number", "date", "url", "textarea", "select", "checkbox", "choice", "choices", "rating", "file"];
  F.ACCEPT = ".jpg,.jpeg,.png,.pdf,image/jpeg,image/png,application/pdf";
  F.ACCEPTS = { all: F.ACCEPT, images: ".jpg,.jpeg,.png,image/jpeg,image/png", pdf: ".pdf,application/pdf" };
  F.PROGRESS = ["bar", "dots", "text", "none"];
  // hidden fields (2026-11-07): sent with every message, never shown. value = fixed text, or auto = filled on the
  // visitor's side when they send (page, title, referrer = where they first came from, utm_* = the ad / link that brought
  // them, kept from the first page they landed on, param:<name> = any ?name= in the address)
  F.AUTO = ["page", "title", "referrer", "utm_source", "utm_medium", "utm_campaign", "utm_term", "utm_content"];
  F.autoOk = (a) => F.AUTO.includes(a) || /^param:[\w\-.]{1,40}$/.test(a || "");
  F.VARS = { radius: "--gs-form-radius", gap: "--gs-form-gap", max: "--gs-form-max", field: "--gs-form-field", border: "--gs-form-border", accent: "--gs-form-accent", star: "--gs-form-star", arrow: "--gs-form-arrow" };
  F.defaults = {
    name: "Contact form", button: "Send message", button_class: "",
    success_title: "Thank you!", success_text: "Your message has been sent. We'll get back to you soon.",
    error_text: "Sorry, your message couldn't be sent. Please try again.", redirect: "", class: "", vars: {},
    progress: "bar", next: "Next", back: "Back", hidden: [],
    fields: [{ label: "Name", name: "name", type: "text", required: true, placeholder: "Your name" },
             { label: "Email", name: "email", type: "email", required: true, placeholder: "you@example.com" },
             { label: "Message", name: "message", type: "textarea", required: false, placeholder: "How can we help?" }],
  };
  // the settings, cleaned: anything hand- or AI-written is clamped to what a form can be
  F.clean = (c) => {
    c = c && typeof c === "object" ? c : {}; const d = F.defaults, txt = (v, dv, n) => String(v == null || v === "" ? dv : v).slice(0, n || 200);
    const seen = new Set(); let n = 0;
    const one = (f) => {
      f = f && typeof f === "object" ? f : {}; n++;
      const type = F.TYPES.includes(f.type) ? f.type : "text", opt = /^(select|choice|choices)$/.test(type);
      let name = nameOk(f.name, (f.label || type + n).toLowerCase()); while (seen.has(name)) name += "-2"; seen.add(name);
      return { label: txt(f.label, type === "checkbox" ? "I agree" : type === "rating" ? "Your rating" : type === "file" ? "Upload a file" : "Field", 160), name, type, required: !!f.required, placeholder: txt(f.placeholder, "", 120),
               multiple: type === "file" && !!f.multiple,
               accept: type === "file" && typeof f.accept === "string" && Object.prototype.hasOwnProperty.call(F.ACCEPTS, f.accept) ? f.accept : "all",
               options: opt ? (Array.isArray(f.options) && f.options.length ? f.options : ["Option 1", "Option 2"]).slice(0, 30).map((o) => txt(o, "", 80)).filter(Boolean) : [] };
    };
    let steps = null;
    if (Array.isArray(c.steps) && c.steps.length) {
      steps = c.steps.slice(0, 10).map((st, i) => { st = st && typeof st === "object" ? st : {};
        return { title: txt(st.title, "Step " + (i + 1), 80), fields: (Array.isArray(st.fields) ? st.fields : []).slice(0, 20).map(one) }; });
      if (!steps.some((st) => st.fields.length)) steps[0].fields = d.fields.map(one);
    }
    const fields = steps ? [].concat(...steps.map((st) => st.fields)) : (Array.isArray(c.fields) && c.fields.length ? c.fields : d.fields).slice(0, 20).map(one);
    const vars = {}; Object.entries(c.vars && typeof c.vars === "object" ? c.vars : {}).forEach(([k, v]) => {
      v = String(v == null ? "" : v).trim(); if (F.VARS[k] && /^[#\w\s.,%()\-\/]{1,60}$/.test(v) && !/url\(|expression/i.test(v)) vars[k] = v; });
    return { name: txt(c.name, d.name, 80), button: txt(c.button, d.button, 60), button_class: cls(c.button_class),
             success_title: txt(c.success_title, d.success_title, 120), success_text: txt(c.success_text, d.success_text, 300),
             error_text: txt(c.error_text, d.error_text, 300), redirect: /^(?!\s*(javascript|data|vbscript):)[\w\-./#?=&%]{1,200}$/i.test(c.redirect || "") ? c.redirect : "",
             class: cls(c.class), vars, fields, steps, progress: F.PROGRESS.includes(c.progress) ? c.progress : d.progress,
             next: txt(c.next, d.next, 40), back: txt(c.back, d.back, 40),
             hidden: (Array.isArray(c.hidden) ? c.hidden : []).slice(0, 10).map((h) => { h = h && typeof h === "object" ? h : {};
               let name = nameOk(h.name, ""); if (!name) return null; while (seen.has(name)) name += "-2"; seen.add(name);
               return { name, value: txt(h.value, "", 200), auto: F.autoOk(h.auto) ? h.auto : "" }; }).filter(Boolean) };
  };
  F.field = (f) => {
    const req = f.required ? " required" : "", ph = f.placeholder ? ` placeholder="${esc(f.placeholder)}"` : "";
    if (f.type === "choice" || f.type === "choices") {
      const many = f.type === "choices", t = many ? "checkbox" : "radio";
      return `<fieldset class="gs-field gs-choices" data-gs-choices="${many ? "many" : "one"}"${many && f.required ? " data-gs-required" : ""}><legend class="gs-field-label">${esc(f.label)}</legend><div class="gs-choice-grid">`
        + f.options.map((o) => `<label class="gs-choice"><input type="${t}" name="${esc(f.name)}" value="${esc(o)}"${!many ? req : ""}><span>${esc(o)}</span></label>`).join("") + `</div></fieldset>`;
    }
    if (f.type === "rating") {
      let s = ""; for (let v = 5; v >= 1; v--) s += `<label class="gs-star"><input type="radio" name="${esc(f.name)}" value="${v}" aria-label="${v} of 5"${req}><span aria-hidden="true">★</span></label>`;
      return `<fieldset class="gs-field gs-rating" data-gs-rating><legend class="gs-field-label">${esc(f.label)}</legend><div class="gs-stars">${s}</div></fieldset>`;
    }
    if (f.type === "file") return `<label class="gs-field"><span class="gs-field-label">${esc(f.label)}</span><input class="gs-input gs-file" type="file" name="${esc(f.name)}" accept="${F.ACCEPTS[f.accept] || F.ACCEPT}"${f.multiple ? " multiple" : ""}${req}></label>`;
    if (f.type === "checkbox") return `<label class="gs-check"><input class="gs-checkbox" type="checkbox" name="${esc(f.name)}" value="yes"${req}><span>${esc(f.label)}</span></label>`;
    const ctl = f.type === "textarea" ? `<textarea class="gs-input" name="${esc(f.name)}" rows="4"${ph}${req}></textarea>`
      : f.type === "select" ? `<select class="gs-input" name="${esc(f.name)}"${req}>${f.placeholder ? `<option value="">${esc(f.placeholder)}</option>` : ""}${f.options.map((o) => `<option>${esc(o)}</option>`).join("")}</select>`
      : `<input class="gs-input" type="${f.type}" name="${esc(f.name)}"${ph}${req}${f.type === "email" ? ' autocomplete="email"' : f.name === "name" ? ' autocomplete="name"' : f.type === "tel" ? ' autocomplete="tel"' : ""}>`;
    return `<label class="gs-field"><span class="gs-field-label">${esc(f.label)}</span>${ctl}</label>`;
  };
  F.hiddenField = (h) => `<input type="hidden" name="${esc(h.name)}" value="${esc(h.auto ? "" : h.value)}"${h.auto ? ` data-gs-hidden="${esc(h.auto)}"` : ""}>`;
  F.success = (c) => `<div class="gs-form-success" data-gs-form-success hidden role="status" data-gs-name="Success message"><h3>${esc(c.success_title)}</h3><p>${esc(c.success_text)}</p></div>`;
  F.error = (c) => `<div class="gs-form-error" data-gs-form-error hidden role="alert" data-gs-name="Error message"><p>${esc(c.error_text)}</p></div>`;
  // a multi-step form's parts: the progress (its look: bar · dots · text · none), one fieldset per step, Next / Back
  F.track = (titles) => titles.map((t) => `<li><span>${esc(t)}</span></li>`).join("");
  F.progress = (c, titles) => `<div class="gs-form-progress" data-gs-progress="${c.progress}" aria-hidden="true"><ol class="gs-form-track">${F.track(titles)}</ol>`
    + `<p class="gs-form-count">Step <span class="gs-form-now"></span> of <span class="gs-form-total">${titles.length}</span></p></div>`;
  F.step = (st, i) => `<fieldset class="gs-step" data-gs-step data-gs-name="Step ${i + 1}"><legend class="gs-step-title">${esc(st.title)}</legend>${st.fields.map(F.field).join("")}</fieldset>`;
  F.btnCls = (c) => c.button_class ? " " + c.button_class : " gs-form-btn--plain";
  F.back = (c) => `<button type="button" class="gs-form-back" data-gs-back>${esc(c.back)}</button>`;
  F.next = (c) => `<button type="button" class="gs-form-next gs-form-btn${F.btnCls(c)}" data-gs-next>${esc(c.next)}</button>`;
  F.html = (cfg) => {
    const c = F.clean(cfg), st = Object.entries(c.vars).map(([k, v]) => `${F.VARS[k]}:${v}`).join(";");
    const submit = `<button type="submit" class="gs-form-btn${F.btnCls(c)}">${esc(c.button)}</button>`;
    return `<form class="gs-form${c.class ? " " + c.class : ""}" data-gs-form="bilvo" method="post"${c.steps ? " data-gs-steps" : ""} data-gs-form-name="${esc(c.name)}" data-gs-name="${esc(c.name)}"${c.redirect ? ` data-gs-redirect="${esc(c.redirect)}"` : ""}${st ? ` style="${esc(st)}"` : ""}>`
      + c.hidden.map(F.hiddenField).join("")
      + (c.steps ? F.progress(c, c.steps.map((s) => s.title)) + c.steps.map(F.step).join("") : c.fields.map(F.field).join(""))
      + F.error(c)
      + (c.steps ? `<div class="gs-form-nav">${F.back(c)}${F.next(c)}${submit}</div>` : submit)
      + F.success(c) + `</form>`;
  };
  // the form styles: layout + a neutral look, at the lowest priority (:where), first in <head> so the site's CSS and the
  // builder's edits (gs-edits.css) always win
  F.css = [
    ":where(.gs-form){display:flex;flex-direction:column;gap:var(--gs-form-gap,16px);width:100%;max-width:var(--gs-form-max,560px)}",
    ":where(.gs-form) .gs-field{display:flex;flex-direction:column;gap:6px;width:100%}",
    ":where(.gs-form) .gs-field-label{font-size:14px;font-weight:500}",
    ":where(.gs-form) .gs-input{box-sizing:border-box;width:100%;padding:12px 14px;border-radius:var(--gs-form-radius,10px);border:1px solid var(--gs-form-border,color-mix(in srgb,currentColor 22%,transparent));background:var(--gs-form-field,transparent);color:inherit;font:inherit;font-size:15px}",
    ":where(.gs-form) textarea.gs-input{min-height:120px;resize:vertical}",
    // a dropdown draws its own arrow, about 20px in from the end: the browser's own arrow sat on the border and ignores padding
    // (2026-12-06). The arrow is the field row's ::after, laid over the select's grid cell (so it stays centred
    // whatever the field's height), not a background on the select: the Fill controls, site CSS with the background
    // shorthand and copy/paste style all leave it alone (review 2026-12-06). :has() sits inside :where() so these rules
    // weigh the same as the field rules above and the site's own CSS still wins. The select is pinned to row 2 so a hidden
    // or screen-reader-only label leaves the arrow on it. Arrow colour: --gs-form-arrow (default: the row's text colour).
    // Browsers without :has() keep their own arrow; High Contrast mode gets it back.
    ":where(.gs-form) .gs-field:where(:has(>select.gs-input)){display:grid;grid-template-columns:minmax(0,1fr);grid-template-rows:auto auto;row-gap:6px;position:relative}",
    ":where(.gs-form .gs-field:has(>select.gs-input)>select).gs-input{grid-row:2;grid-column:1;-webkit-appearance:none;appearance:none;padding-inline-end:46px;cursor:pointer}",
    ":where(.gs-form) .gs-field:where(:has(>select.gs-input))::after{content:\"\";position:absolute;grid-row:2;grid-column:1;top:50%;inset-inline-end:21px;box-sizing:border-box;width:8px;height:8px;margin-top:-6px;border:solid var(--gs-form-arrow,currentColor);border-width:0 1.5px 1.5px 0;transform:rotate(45deg);pointer-events:none}",
    "@media (forced-colors:active){:where(.gs-form .gs-field:has(>select.gs-input)>select).gs-input{-webkit-appearance:auto;appearance:auto}:where(.gs-form) .gs-field:where(:has(>select.gs-input))::after{display:none}}",
    ":where(.gs-form) .gs-file{padding:10px 12px;cursor:pointer;font-size:14px}",
    ":where(.gs-form) .gs-input:focus{outline:2px solid var(--gs-form-accent,currentColor);outline-offset:1px}",
    ":where(.gs-form) .gs-check{display:flex;gap:10px;align-items:flex-start;font-size:14px}",
    ":where(.gs-form) .gs-form-btn{align-self:flex-start;cursor:pointer}",
    ":where(.gs-form) .gs-form-btn--plain{padding:12px 22px;border:0;border-radius:var(--gs-form-radius,10px);background:var(--gs-form-accent,#111827);color:#fff;font:inherit;font-size:15px;font-weight:600}",
    ":where(.gs-form) .gs-form-error{padding:12px 16px;border-radius:10px;border:1px solid rgba(229,72,77,.4);background:rgba(229,72,77,.1)}",
    ":where(.gs-form) .gs-form-error p{margin:0;font-size:14px}",
    ":where(.gs-form) .gs-form-success{padding:32px 24px;border-radius:14px;background:color-mix(in srgb,currentColor 6%,transparent);text-align:center}",
    ":where(.gs-form) .gs-form-success h3{margin:0 0 6px;font-size:22px}",
    ":where(.gs-form) .gs-form-success p{margin:0;opacity:.8}",
    "[data-gs-form-success][hidden],[data-gs-form-error][hidden]{display:none!important}",
    // choice cards · rating (any form, so not only under .gs-form)
    ":where(.gs-choices,.gs-rating,.gs-step){border:0;margin:0;padding:0;min-width:0}",
    ":where(.gs-choices,.gs-rating)>legend{float:left;width:100%;padding:0;margin:0 0 6px}",
    ":where(.gs-choice-grid){clear:both;display:grid;grid-template-columns:repeat(auto-fill,minmax(150px,1fr));gap:10px}",
    ":where(.gs-choice){position:relative;display:flex;align-items:center;gap:10px;padding:13px 14px;border:1px solid var(--gs-form-border,color-mix(in srgb,currentColor 22%,transparent));border-radius:var(--gs-form-radius,10px);background:var(--gs-form-field,transparent);cursor:pointer;font-size:15px;line-height:1.3}",
    ":where(.gs-choice)::before{content:\"\";flex:none;width:16px;height:16px;box-sizing:border-box;border-radius:50%;border:1.5px solid color-mix(in srgb,currentColor 40%,transparent)}",
    ":where([data-gs-choices=many] .gs-choice)::before{border-radius:4px}",
    ":where(.gs-choice) input{position:absolute;opacity:0;width:1px;height:1px;margin:0;pointer-events:none}",
    ":where(.gs-choice:has(input:checked)){border-color:var(--gs-form-accent,currentColor);box-shadow:inset 0 0 0 1px var(--gs-form-accent,currentColor);background:color-mix(in srgb,var(--gs-form-accent,currentColor) 7%,transparent)}",
    ":where(.gs-choice:has(input:checked))::before{border:5px solid var(--gs-form-accent,currentColor)}",
    ":where(.gs-choice:has(input:focus-visible)){outline:2px solid var(--gs-form-accent,currentColor);outline-offset:1px}",
    ":where(.gs-stars){clear:both;display:inline-flex;flex-direction:row-reverse;justify-content:flex-end;gap:4px}",
    ":where(.gs-star){position:relative;cursor:pointer;font-size:30px;line-height:1;color:color-mix(in srgb,currentColor 20%,transparent);transition:color .12s}",
    ":where(.gs-star) input{position:absolute;opacity:0;width:1px;height:1px;margin:0}",
    ":where(.gs-star:has(input:checked),.gs-star:has(input:checked)~.gs-star){color:var(--gs-form-star,#f5b301)}",
    ".gs-stars:hover .gs-star{color:color-mix(in srgb,currentColor 20%,transparent)}.gs-stars .gs-star:hover,.gs-stars .gs-star:hover~.gs-star{color:var(--gs-form-star,#f5b301)}",
    ":where(.gs-star:has(input:focus-visible)){outline:2px solid var(--gs-form-accent,currentColor);outline-offset:2px;border-radius:4px}",
    // multi-step: the steps, the progress, Next / Back
    ":where(.gs-step){display:flex;flex-direction:column;gap:var(--gs-form-gap,16px)}",
    ":where(.gs-step-title){float:left;width:100%;padding:0;margin:0 0 4px;font-size:20px;font-weight:600}",
    ":where(.gs-step)>legend+*{clear:both}",
    ":where(.gs-form-progress){counter-reset:gs-now;display:flex;flex-direction:column;gap:8px}",
    ":where(.gs-form-track){counter-reset:gs-dot;list-style:none;margin:0;padding:0;display:flex;gap:6px}",
    ":where(.gs-form-track li){counter-increment:gs-dot;flex:1;height:4px;border-radius:999px;background:color-mix(in srgb,currentColor 14%,transparent);transition:background .2s}",
    ":where(.gs-form-track li) span{position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(0 0 0 0);white-space:nowrap}",
    ":where(.gs-form-track li:is([data-gs-cur],[data-gs-past],[data-gs-ed-cur],[data-gs-ed-past])){counter-increment:gs-dot gs-now;background:var(--gs-form-accent,currentColor)}",
    ":where(.gs-form-count){margin:0;font-size:13px;opacity:.7}",
    ":where(.gs-form-now)::before{content:counter(gs-now)}",
    ":where([data-gs-progress=dots] .gs-form-track){gap:8px}",
    ":where([data-gs-progress=dots] .gs-form-track li){height:auto;background:none;display:flex;flex-direction:column;align-items:center;gap:6px;text-align:center;font-size:13px;opacity:.55}",
    ":where([data-gs-progress=dots] .gs-form-track li)::before{content:counter(gs-dot);display:grid;place-items:center;width:30px;height:30px;border-radius:50%;border:1.5px solid currentColor;font-weight:600;font-size:13px;box-sizing:border-box}",
    ":where([data-gs-progress=dots] .gs-form-track li:is([data-gs-cur],[data-gs-past],[data-gs-ed-cur],[data-gs-ed-past])){background:none;opacity:1}",
    ":where([data-gs-progress=dots] .gs-form-track li:is([data-gs-cur],[data-gs-past],[data-gs-ed-cur],[data-gs-ed-past]))::before{background:var(--gs-form-accent,currentColor);border-color:var(--gs-form-accent,currentColor);-webkit-text-fill-color:#fff}",
    ":where([data-gs-progress=dots] .gs-form-track li) span{position:static;width:auto;height:auto;clip:auto;white-space:normal}",
    ":where([data-gs-progress=dots] .gs-form-count){display:none}",
    ":where([data-gs-progress=text] .gs-form-track){visibility:hidden;height:0;overflow:hidden}",
    ":where(.gs-form-nav){display:flex;align-items:center;gap:12px;flex-wrap:wrap}",
    ":where(.gs-form-nav) .gs-form-btn{align-self:auto}",
    ":where(.gs-form-back){padding:12px 4px;border:0;background:none;color:inherit;font:inherit;font-size:15px;opacity:.75;cursor:pointer}",
    ":where(.gs-form-back):hover{opacity:1}",
  ].join("\n");
  // which step shows (the page script marks data-gs-at / data-gs-cur / data-gs-last; the builder data-gs-ed-*, never saved).
  // With neither, every step shows: a long form that still sends.
  F.stepCss = "form[data-gs-steps][data-gs-at] [data-gs-step]:not([data-gs-cur]),form[data-gs-steps][data-gs-ed-at] [data-gs-step]:not([data-gs-ed-cur]){display:none!important}"
    + "form[data-gs-steps]:not([data-gs-at]):not([data-gs-ed-at]) :is([data-gs-next],[data-gs-back],.gs-form-progress){display:none!important}"
    + "form[data-gs-steps][data-gs-at]:not([data-gs-last]) .gs-form-nav [type=submit],form[data-gs-steps][data-gs-at]:not([data-gs-last]) .gs-form-nav button:not([type]),form[data-gs-steps][data-gs-ed-at]:not([data-gs-ed-last]) .gs-form-nav [type=submit],form[data-gs-steps][data-gs-ed-at]:not([data-gs-ed-last]) .gs-form-nav button:not([type]){display:none!important}"
    + "form[data-gs-steps]:is([data-gs-last],[data-gs-ed-last]) [data-gs-next]{display:none!important}"
    + "form[data-gs-steps]:is([data-gs-at='1'],[data-gs-ed-at='1']) [data-gs-back]{display:none!important}";   // display, not visibility: a hidden Back kept its room in the nav row and pushed Next right (2026-12-05)
  F.css += "\n" + F.stepCss;
  F.STYLE_ID = "gs-form-style";
  F.styleTag = () => `<style id="${F.STYLE_ID}">\n${F.css}\n</style>`;
  // a page's HTML with the form styles first in its <head> (once; refreshed when this file's styles change)
  F.withCss = (page) => {
    const tag = F.styleTag(), re = new RegExp(`<style id="${F.STYLE_ID}">[\\s\\S]*?</style>`);
    if (re.test(page)) return page.replace(re, tag);
    const m = /<meta\s+charset[^>]*>/i.exec(page) || /<head[^>]*>/i.exec(page);         // after the charset: it must stay in the first 1024 bytes
    return m ? page.slice(0, m.index + m[0].length) + "\n" + tag + page.slice(m.index + m[0].length) : tag + page;
  };
  return F;
});

// ---------- the AI's command line ----------
if (typeof require !== "undefined" && typeof module !== "undefined" && require.main === module) {
  const F = module.exports, [cmd, arg] = process.argv.slice(2), fs = require("fs");
  if (cmd === "form") {
    let cfg = {}; try { cfg = arg ? JSON.parse(arg) : {}; } catch (e) { console.error("The settings aren't valid JSON: " + e.message); process.exit(2); }
    process.stdout.write(F.html(cfg) + "\n");
    process.stderr.write("Paste this where the form goes, then run: node /opt/gsws/gsform.js css <that page>.html\n");
  } else if (cmd === "css" && arg) {
    if (!fs.existsSync(arg)) { console.error("No such page: " + arg); process.exit(2); }
    const before = fs.readFileSync(arg, "utf8"), after = F.withCss(before);
    if (after !== before) fs.writeFileSync(arg, after);
    console.log(after !== before ? "Form styles added to " + arg : "Form styles already in " + arg);
  } else {
    console.error("Usage: node /opt/gsws/gsform.js form '<json>'  |  node /opt/gsws/gsform.js css <page.html>"); process.exit(2);
  }
}
