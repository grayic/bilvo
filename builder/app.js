// Bilvo Builder — sign in → "what should we build" → chat while it builds → visual builder + chat bar.
const P = window.P || "";
const $ = (id) => document.getElementById(id);
const esc = (s) => String(s ?? "").replace(/[&<>"'`]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;", "`": "&#96;" })[c]);
// a link someone typed or a page held: http(s), mailto:, tel:, #anchor, /path or a relative page only — never
// javascript:/data:/vbscript: (checked after undoing entities, case and hidden whitespace). "" = not allowed.
const safeUrl = window.safeUrl = (u) => {
  const s = String(u ?? "").trim(); if (!s) return "";
  const t = s.replace(/&#x([0-9a-f]+);?/gi, (m, n) => String.fromCharCode(parseInt(n, 16) % 65536)).replace(/&#(\d+);?/g, (m, n) => String.fromCharCode(+n % 65536))
    .replace(/&colon;?/gi, ":").replace(/&(tab|newline);?/gi, "").replace(/[\u0000-\u0020\u007f-\u009f]+/g, "").toLowerCase();
  const m = /^([a-z][a-z0-9+.-]*):/.exec(t);
  return !m || /^(https?|mailto|tel)$/.test(m[1]) ? s : "";
};
// rich text from a CMS item: parsed inert (DOMParser runs nothing), only basic text tags and safe a[href] survive, plus
// photos and YouTube videos in one fixed form (2026-10-25): figure.gs-rt-img > img, figure.gs-rt-video > a
// youtube-nocookie iframe, rebuilt from scratch so nothing else can ride along
const RT_W = ["25", "50", "75", "100"];
const ytId = window.ytId = (u) => {
  const m = /^(?:https?:\/\/)?(?:www\.|m\.)?(?:youtube(?:-nocookie)?\.com\/(?:watch\?(?:.*&)?v=|embed\/|shorts\/|live\/|v\/)|youtu\.be\/)([A-Za-z0-9_-]{11})/.exec(String(u || "").trim());
  return m ? m[1] : "";
};
// alignment (2026-10-25) lives in the margin: left, centre or right, nothing else
const RT_AL = { center: "1.4em auto", left: "1.4em auto 1.4em 0", right: "1.4em 0 1.4em auto" };
const rtAlignOf = window.rtAlignOf = (style) => {          // read from the margin however the browser wrote it (0 / 0px, 2 or 4 parts)
  const t = ((/margin:\s*([^;]+)/.exec(style || "") || [])[1] || "").trim().split(/\s+/);
  const r = t.length >= 2 ? t[1] : t[0], l = t.length === 4 ? t[3] : r, zero = (v) => /^0(px|em|%)?$/.test(v || "");
  return l === "auto" && zero(r) ? "right" : r === "auto" && zero(l) ? "left" : "center";
};
const rtBox = (w, al, full) => `max-width:${RT_W.includes(String(w)) ? w : "100"}%;margin:${RT_AL[al] || (full ? "1.4em auto" : RT_AL.center)}`;
const rtImg = window.rtImg = (src, alt, w, al) => `<figure class="gs-rt-img" style="${rtBox(w, al)}"><img src="${String(src).replace(/"/g, "&quot;")}" alt="${String(alt || "").replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;")}" style="display:block;width:100%;height:auto;border-radius:12px"></figure>`;
const rtVideo = window.rtVideo = (id, w, al) => `<figure class="gs-rt-video" style="${rtBox(w, al)}"><iframe src="https://www.youtube-nocookie.com/embed/${id}" title="YouTube video" style="display:block;width:100%;aspect-ratio:16/9;height:auto;border:0;border-radius:12px" allow="accelerometer; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share" allowfullscreen loading="lazy" referrerpolicy="strict-origin-when-cross-origin"></iframe></figure>`;
const rtSrcOk = (v) => { const s = String(v || "").trim(); return /^https:\/\/[^\s"'<>]+$/i.test(s) || /^[\w][\w./-]*\.(?:webp|png|jpe?g|gif|avif|svg)$/i.test(s) && !s.includes(".."); };
const TA_OK = /^(p|h2|h3|h4|blockquote|li|ul|ol)$/;
// "Tidewell &amp; Fern" → "Tidewell & Fern": a name read from page code can arrive escaped (shown escaped again by esc())
const unent = window.unent = (v) => { if (typeof v !== "string" || !v.includes("&")) return v; const t = document.createElement("textarea"); t.innerHTML = v; t.innerHTML = t.value; return t.value; };
const cleanHTML = window.cleanHTML = (html) => {
  const doc = new DOMParser().parseFromString(`<!doctype html><body>${String(html ?? "")}`, "text/html");
  const KEEP = /^(p|br|strong|b|em|i|u|s|a|ul|ol|li|h2|h3|h4|blockquote|code|pre|span)$/,
    DROP = /^(script|style|iframe|frame|frameset|object|embed|svg|math|template|form|noscript|noembed|xmp|textarea|select|button|input|link|meta|base|title|head)$/;
  const media = (c) => {                     // a photo or a video → its one safe form, or nothing
    const box = doc.createElement("div");
    if (c.localName === "figure" && c.classList.contains("gs-rt-video")) {
      const f = c.querySelector("iframe"), id = f && ytId(f.getAttribute("src")), w = (/max-width:\s*(\d+)%/.exec(c.getAttribute("style") || "") || [])[1];
      if (id) box.innerHTML = rtVideo(id, w, rtAlignOf(c.getAttribute("style")));
    } else {
      const im = c.localName === "img" ? c : c.querySelector("img"); if (!im) return null;
      const src = im.getAttribute("data-gs-src") || im.getAttribute("src");
      if (!rtSrcOk(src)) return null;
      const w = (/max-width:\s*(\d+)%/.exec(c.getAttribute("style") || "") || [])[1];
      box.innerHTML = rtImg(src, im.getAttribute("alt"), w, rtAlignOf(c.getAttribute("style")));
    }
    return box.firstChild;
  };
  const walk = (n) => { for (const c of [...n.childNodes]) {
    if (c.nodeType === 3) continue;
    if (c.nodeType === 1 && (c.localName === "img" || c.localName === "figure" && (c.classList.contains("gs-rt-img") || c.classList.contains("gs-rt-video")))) {
      const m = media(c); if (m) c.replaceWith(m); else c.remove(); continue;
    }
    if (c.nodeType !== 1 || DROP.test(c.localName)) { c.remove(); continue; }      // comments, scripts & co: gone with their content
    const ta = /^(center|right)$/.test(c.style && c.style.textAlign) ? c.style.textAlign : "";    // text alignment (2026-10-25): centre / right only
    walk(c);
    if (!KEEP.test(c.localName)) {                                                    // unknown tag: keep its words (and its alignment)
      if (ta && c.localName === "div") {
        const blocks = [...c.children].filter((x) => TA_OK.test(x.localName));
        if (blocks.length) blocks.forEach((x) => { if (!x.style.textAlign) x.style.textAlign = ta; });
        else { const pp = doc.createElement("p"); pp.style.textAlign = ta; pp.append(...c.childNodes); c.replaceWith(pp); continue; }
      }
      c.replaceWith(...c.childNodes); continue;
    }
    for (const a of [...c.attributes]) if (!(c.localName === "a" && (a.name === "href" || a.name === "target"))) c.removeAttribute(a.name);
    if (ta && TA_OK.test(c.localName)) c.setAttribute("style", "text-align:" + ta);
    if (c.localName === "a") {
      const h = safeUrl(c.getAttribute("href")); if (h) c.setAttribute("href", h); else c.removeAttribute("href");
      if (c.hasAttribute("target")) { c.setAttribute("target", "_blank"); c.setAttribute("rel", "noopener"); }
    }
  } };
  walk(doc.body); return doc.body.innerHTML;
};
// which site this tab is editing: the workspace refuses a save meant for another site (two tabs, 2026-10-23)
const siteHdr = () => (GS.site ? { "X-GS-Site": GS.site } : {});
window.siteHdr = siteHdr;
const api = async (path, opts = {}) => {
  if (GS.otherTab && opts.method === "POST" && /\/w\/[^/]+\/api\//.test(path)) return { ok: false, status: 409, d: { error: "other_tab" }, r: null };
  // opts.timeout (ms): the status checks give up on a request that never answers (2026-11-22, the owner "Seems like its stuck":
  // a status request held through a workspace restart froze the whole status loop, so a finished import's "building" cover
  // never closed). Other calls (publish, uploads, imports) keep no limit, as before.
  const { timeout, ...o } = opts; let ac = null, tm = null;
  if (timeout && !o.signal && window.AbortController) { ac = new AbortController(); o.signal = ac.signal; tm = setTimeout(() => ac.abort(), timeout); }
  let r; try { r = await fetch(P + path, { credentials: "same-origin", ...o, headers: { "X-GSW": "1", ...siteHdr(), ...(o.headers || {}) } }); } finally { clearTimeout(tm); }
  let d = {}; try { d = await r.clone().json(); } catch (e) {}
  return { ok: r.ok, status: r.status, d, r };
};
const wsApi = (name, opts) => api(`/w/${GS.ws.id}/api/${name}`, opts);
// Bilvo dialogs (2026-10-22: "these confirmations must be branded"): never the browser's own alert/confirm/prompt.
//   await gsAlert(text, {title})   await gsConfirm(text, {title, yes, no, danger}) → true/false   await gsPrompt(text, {title, value, placeholder, yes}) → string|null
function gsDialog(kind, text, o = {}) {
  return new Promise((done) => {
    const w = document.createElement("div"); w.className = "dlg-wrap gsd";
    const title = o.title || { alert: "", confirm: "Are you sure?", prompt: "" }[kind];
    // o.html: a body the builder itself writes (never user text); o.cls: a look of its own
    // 2026-11-01 ("these popups are boring… make sure the user really reads it"): an icon that says what kind of
    // moment it is, the title, the point itself in a tinted callout, and buttons that say what happens. Dialogs with a
    // design of their own (o.cls) keep it.
    const tone = o.tone || (o.danger ? "danger" : kind === "alert" ? (/couldn.?t|can.?t|failed|error|not |isn.?t|too /i.test(text + " " + title) ? "bad" : "info") : kind === "prompt" ? "edit" : "ask");
    const GI = { danger: '<path d="M12 9v4M12 16.5v.01"/><path d="M10.3 4.3L2.9 17.2A2 2 0 004.6 20h14.8a2 2 0 001.7-2.8L13.7 4.3a2 2 0 00-3.4 0z"/>',
      bad: '<circle cx="12" cy="12" r="9"/><path d="M12 7.5v5.5M12 16.5v.01"/>', info: '<circle cx="12" cy="12" r="9"/><path d="M12 11v5.5M12 7.5v.01"/>',
      ask: '<circle cx="12" cy="12" r="9"/><path d="M9.6 9.3a2.5 2.5 0 014.8 1c0 1.7-2.4 2.2-2.4 3.7M12 17v.01"/>', edit: '<path d="M4 20h4L19 9a2.8 2.8 0 00-4-4L4 16v4z"/><path d="M13.5 6.5l4 4"/>' };
    const head = title || (kind === "alert" ? text : "");
    const body = head === text ? "" : text;
    const yesL = o.yes || (kind === "alert" ? "OK" : kind === "prompt" ? "Save" : "Continue");
    w.innerHTML = o.cls ? `<div class="dlg${o.danger ? " danger" : ""} ${o.cls}" role="${kind === "alert" ? "alertdialog" : "dialog"}" aria-modal="true">
      ${o.top || ""}${title ? `<h3>${esc(title)}</h3>` : ""}${text ? `<p>${esc(text)}</p>` : ""}${o.html || ""}
      ${kind === "prompt" ? `<input class="gsd-in" value="${esc(o.value || "")}" placeholder="${esc(o.placeholder || "")}" spellcheck="false">` : ""}
      <div class="dlg-acts">${kind === "alert" ? "" : `<button class="btn sm${o.safe ? " light" : ""}" data-n>${esc(o.no || "Cancel")}</button>`}<button class="btn sm ${o.safe ? "ghost quiet-danger" : o.danger ? "danger" : "light"}" data-y>${esc(yesL)}</button></div></div>`
    : `<div class="dlg gsd2 t-${tone}" role="${kind === "alert" ? "alertdialog" : "dialog"}" aria-modal="true" aria-labelledby="gdT">
      <div class="gd-head"><span class="gd-ico"><svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${GI[tone] || GI.info}</svg></span>
        <h3 id="gdT">${esc(head)}</h3>${kind === "alert" ? "" : `<button type="button" class="gd-x" data-n aria-label="Close">×</button>`}</div>
      ${o.top || ""}${body ? `<div class="gd-msg">${esc(body)}</div>` : ""}${o.html || ""}
      ${kind === "prompt" ? `<input class="gsd-in" value="${esc(o.value || "")}" placeholder="${esc(o.placeholder || "")}" spellcheck="false">` : ""}
      <div class="gd-acts">${kind === "alert" ? "" : `<button class="gd-b ${o.safe ? "main" : "quiet"}" data-n>${esc(o.no || "Cancel")}${o.safe ? "" : `<kbd>Esc</kbd>`}</button>`}<button class="gd-b ${o.safe ? "quiet risky" : o.danger ? "main danger" : "main"}" data-y>${esc(yesL)}${o.safe ? "" : `<kbd>↵</kbd>`}</button></div></div>`;
    document.body.appendChild(w);
    const inp = w.querySelector(".gsd-in"), prev = document.activeElement;
    const end = (v) => { w.remove(); document.removeEventListener("keydown", key, true); try { prev && prev.focus(); } catch (e) {} done(v); };
    const yes = () => end(kind === "prompt" ? inp.value : kind === "confirm" ? true : undefined), no = () => end(kind === "prompt" ? null : kind === "confirm" ? false : undefined);
    const key = (e) => { if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); no(); } else if (e.key === "Enter" && (kind !== "prompt" || document.activeElement === inp) && !(document.activeElement && document.activeElement.tagName === "TEXTAREA")) { e.preventDefault(); e.stopPropagation(); yes(); } };
    document.addEventListener("keydown", key, true); w._kill = no;        // closed from outside (another site opened): answered "no"
    w.querySelector("[data-y]").onclick = yes; w.querySelectorAll("[data-n]").forEach((b) => b.onclick = no); const n = w.querySelector(".gd-acts [data-n], .dlg-acts [data-n]");
    w.onclick = (e) => { if (e.target === w) no(); };
    setTimeout(() => { if (inp) { inp.focus(); inp.select(); } else (o.danger && n ? n : w.querySelector("[data-y]")).focus(); }, 20);
  });
}
const gsAlert = window.gsAlert = (t, o) => PRICING_RX.test(String(t || "")) ? gsUpgrade(t) : gsDialog("alert", t, o);
// Plan limits (2026-11-14: Free = 1,000 CMS items, 1 language, you + 3 editors per site): the server's message ends with
// the pricing address; it becomes a friendly upgrade popup with a "See plans" button instead of a bare link.
const PRICING_RX = /https?:\/\/(?:www\.)?bilvo\.io\/pricing/i;
const gsUpgrade = window.gsUpgrade = async (t, o) => {
  const plan = o && /^(Solo|Pro|Agency)$/.test(o.plan || "") ? o.plan : "";      // the plan one step up (projects at a time, 2026-11-24)
  const txt = String(t || "").replace(/^(?:couldn.?t save|your change[^:]*couldn.?t be saved):\s*/i, "").replace(/:?\s*https?:\/\/\S+?\.?\s*$/i, ".").replace(/\.\.$/, ".").trim();
  if (await gsDialog("confirm", txt, { title: plan ? "Upgrade to " + plan : "Upgrade for more", yes: plan ? "See " + plan : "See plans", no: "Not now", tone: "info" }))
    window.open(((window.GS && GS.me && GS.me.store) || "https://bilvo.io") + "/pricing", "_blank", "noopener");
};

// An imported site is published or downloaded only once it's proven theirs (2026-10-24: "simple and quick"): asked once
// per domain — automatic when their email is at that domain, else a code on the site, else a code by email.
// Redesign (2026-12-06, a customer stuck on a framer.app import): the code on the site comes FIRST with a short guide for
// the platform the site is on (from its address, else the import's own scan of the page); the code reads dark and monospace;
// email is a small second way, and is left out for free platform addresses (x.framer.app can't receive mail).
const OWN_PLATFORMS = [   // a free address on a site platform → which platform it is
  [/\.framer\.(app|website|ai|media|photos)$/, "framer"], [/\.webflow\.io$/, "webflow"], [/\.(wixsite\.com|wixstudio\.io|wixstudio\.com)$/, "wix"],
  [/\.squarespace\.com$/, "squarespace"], [/\.(wordpress\.com|wpcomstaging\.com)$/, "wordpress"], [/\.myshopify\.com$/, "shopify"],
];
// addresses nobody receives email at (a platform's free sub-site): no email way for these
const OWN_NOMAIL = /\.(framer\.(app|website|ai|media|photos)|webflow\.io|wixsite\.com|wixstudio\.(io|com)|squarespace\.com|wordpress\.com|wpcomstaging\.com|myshopify\.com|github\.io|netlify\.app|vercel\.app|pages\.dev|carrd\.co|notion\.site|weebly\.com|godaddysites\.com|square\.site|webnode\.page|strikingly\.com|mystrikingly\.com|hostinger\.site|durable\.co)$/;
// where to paste the code on each platform (checked against each platform's own help pages, 2026-12-06)
const OWN_GUIDES = {
  framer: { name: "Framer", plan: "Custom code may need a paid Framer site plan.", steps: ["Open your project in Framer and click the gear icon (<b>Site Settings</b>).", "Open the <b>Custom Code</b> section and click <b>Add Script</b> (or <b>+</b>).", "Paste the line and set it to the <b>start of the &lt;head&gt;</b>, on all pages.", "Click <b>Save</b>, then <b>Publish</b> (top right)."] },
  webflow: { name: "Webflow", plan: "Webflow allows custom code on paid site plans.", steps: ["In your Webflow dashboard, open the site's <b>Site settings</b>.", "Go to the <b>Custom code</b> tab.", "Paste the line into <b>Head code</b> and click <b>Save</b>.", "Open the Designer and click <b>Publish</b>."] },
  wix: { name: "Wix", plan: "Wix allows custom code on premium plans with a connected domain.", steps: ["In your Wix dashboard, go to <b>Settings</b>.", "Under <b>Development &amp; integrations</b>, click <b>Custom Code</b>.", "Click <b>+ Add Custom Code</b> and paste the line.", "Choose <b>All pages</b> and place it in <b>Head</b>, then click <b>Apply</b>."] },
  squarespace: { name: "Squarespace", plan: "Squarespace allows code injection on Core, Plus and Advanced plans.", steps: ["In Squarespace, open the <b>Pages</b> panel.", "Scroll down to <b>Website Tools</b> and click <b>Code Injection</b>.", "Paste the line into the <b>Header</b> box.", "Click <b>Save</b>. It's live right away."] },
  wordpress: { name: "WordPress", plan: "On WordPress.com, adding code needs a paid plan.", steps: ["In your WordPress admin, go to <b>Plugins → Add New</b> and install the free <b>WPCode</b> plugin.", "Go to <b>Code Snippets → Header &amp; Footer</b>.", "Paste the line into the <b>Header</b> box.", "Click <b>Save Changes</b>."] },
  shopify: { name: "Shopify", steps: ["In Shopify admin, go to <b>Online Store → Themes</b>.", "On your live theme, click <b>…</b> → <b>Edit code</b>.", "Open <b>theme.liquid</b> and paste the line just above <b>&lt;/head&gt;</b>.", "Click <b>Save</b>."] },
};
const OWN_GENERIC = { name: "", steps: ["Open your website's settings on the platform you built it with.", "Find the box for custom code in the <b>head</b> (it may be called Head code, Header code or Code injection).", "Paste the line there and save.", "Publish your site so the change is live."] };
const OWN_ICON = {   // the Copy button's icon (2026-12-06: "Add a copy icon beside copy text"), a tick once copied
  copy: `<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="9" y="9" width="11" height="11" rx="2.5"/><path d="M5 15V6a2 2 0 0 1 2-2h8"/></svg>`,
  done: `<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg>`,
};
function ownPlatform(dom) {
  for (const [rx, p] of OWN_PLATFORMS) if (rx.test(dom)) return p;
  const sc = ((window.GS && GS.st) || {}).import, scan = sc && sc.scan;   // a custom domain: what the import saw on the page
  return scan && String(scan.domain || sc.domain || "").replace(/^www\./, "") === dom && Object.prototype.hasOwnProperty.call(OWN_GUIDES, scan.platform || "") ? scan.platform : "";
}
async function ensureOwner(domain) {
  // (a domain from the server's own answer, e.g. a Publish that said "verify_owner": exactly that one is asked about)
  const r0 = await api("/api/owner" + (domain ? "?domain=" + encodeURIComponent(domain) : ""));             // the builder knows whether the site on screen was imported
  if (!r0.ok || r0.d.owned || !r0.d.domain) return true;    // can't tell: go ahead, the publish itself is checked on the server
  const dom = r0.d.domain, plat = ownPlatform(dom), g = (plat && OWN_GUIDES[plat]) || OWN_GENERIC, mail = !OWN_NOMAIL.test(dom);
  return new Promise((done) => {
    const w = document.createElement("div"); w.className = "dlg-wrap gsd";
    w.innerHTML = `<div class="dlg own-dlg" role="dialog" aria-modal="true" data-plat="${esc(plat || "other")}">
      <button class="own-x" data-x aria-label="Close">✕</button>
      <h3>Confirm ${esc(dom)} is yours</h3>
      <p>You only do this once. Then you can publish and download this site any time.</p>
      <div class="own-way" data-way="tag"><div class="ow-h"><b>Add this code to your ${g.name ? esc(g.name) + " " : ""}site</b><i>about 2 minutes</i></div>
        <div class="ow-b"><div class="ow-tag"><code data-tag>${esc(r0.d.tag)}</code><button class="btn sm ow-copy" data-copy>${OWN_ICON.copy}<span>Copy</span></button></div>
        <p class="ow-help">It's only for this check. You can remove it once you're confirmed.</p>
        <div class="ow-guide"><p class="ow-gh">${g.name ? "Where to paste it in " + esc(g.name) : "Where to paste it"}</p>
          <ol class="ow-steps">${g.steps.map((s) => `<li>${s}</li>`).join("")}<li>Come back here and press <b>Check my site</b>.</li></ol>${g.plan ? `<p class="ow-plan">${esc(g.plan)}</p>` : ""}</div>
        <div class="ow-row"><button class="btn sm grad" data-check>Check my site</button></div><p class="ow-msg" data-tmsg></p></div></div>
      ${mail ? `<details class="own-alt" data-way="mail"><summary>Or get a code by email instead</summary>
        <div class="ow-b"><p class="ow-help">Use an email address at <b>${esc(dom)}</b>.</p>
        <div class="ow-row"><input class="ow-in" data-mail type="email" placeholder="Your email at ${esc(dom)}" autocomplete="email" aria-label="Your email at ${esc(dom)}"><button class="btn sm light" data-send>Send code</button></div>
        <div class="ow-row" data-coderow hidden><input class="ow-in ow-code" data-code inputmode="numeric" maxlength="6" placeholder="6-digit code" aria-label="6-digit code"><button class="btn sm grad" data-ok>Confirm</button></div>
        <p class="ow-msg" data-mmsg></p></div></details>` : ""}
    </div>`;
    document.body.appendChild(w);
    const end = (v) => { w.remove(); document.removeEventListener("keydown", key, true); done(v); };
    const key = (e) => { if (e.key === "Escape") { e.preventDefault(); end(false); } };
    document.addEventListener("keydown", key, true);
    const $w = (q) => w.querySelector(q), say = (el, t, ok) => { el.textContent = t || ""; el.classList.toggle("ok", !!ok); };
    $w("[data-x]").onclick = () => end(false); w.onclick = (e) => { if (e.target === w) end(false); };
    if (mail) {
      $w("[data-send]").onclick = async (e) => {
        const b = e.currentTarget, addr = $w("[data-mail]").value.trim(); b.disabled = true;
        const r = await api("/api/owner/email", jpost({ domain: dom, email: addr })); b.disabled = false;
        if (!r.ok) return say($w("[data-mmsg]"), r.d.message || "We couldn't send it. Check the address.");
        say($w("[data-mmsg]"), "Code sent to " + r.d.to + ". Check your inbox (and spam).", true); $w("[data-coderow]").hidden = false; $w("[data-code]").focus(); b.textContent = "Send again";
      };
      const confirmCode = async () => {
        const r = await api("/api/owner/code", jpost({ domain: dom, code: $w("[data-code]").value }));
        if (!r.ok) return say($w("[data-mmsg]"), r.d.message || "That code isn't right.");
        end(true);
      };
      $w("[data-ok]").onclick = confirmCode; $w("[data-code]").onkeydown = (e) => { if (e.key === "Enter") confirmCode(); };
      $w("[data-mail]").onkeydown = (e) => { if (e.key === "Enter") $w("[data-send]").click(); };
      $w(".own-alt").ontoggle = (e) => { if (e.currentTarget.open) setTimeout(() => $w("[data-mail]").focus(), 30); };
    }
    $w("[data-copy]").onclick = async (e) => {
      const b = e.currentTarget, say = (icon, t) => { b.innerHTML = OWN_ICON[icon] + "<span></span>"; b.lastChild.textContent = t; };
      try { await navigator.clipboard.writeText(r0.d.tag); say("done", "Copied"); clearTimeout(b._t); b._t = setTimeout(() => say("copy", "Copy"), 2500); }
      catch (x) { const s = getSelection(), rg = document.createRange(); rg.selectNodeContents($w("[data-tag]")); s.removeAllRanges(); s.addRange(rg); say("copy", /Mac|iPhone|iPad/.test(navigator.platform || "") ? "Selected: press ⌘C" : "Selected: press Ctrl+C"); }   // no clipboard (http, old browser): the line is selected for ⌘C
    };
    $w("[data-check]").onclick = async (e) => {
      const b = e.currentTarget; b.disabled = true; b.textContent = "Checking…";
      const r = await api("/api/owner/check", jpost({ domain: dom })); b.disabled = false; b.textContent = "Check my site";
      if (!r.ok) return say($w("[data-tmsg]"), r.d.message || "We couldn't find the code yet.");
      end(true);
    };
    setTimeout(() => $w("[data-copy]").focus(), 30);
  });
}
window.ensureOwner = ensureOwner;
const gsConfirm = window.gsConfirm = (t, o) => gsDialog("confirm", t, o);
const gsPrompt = window.gsPrompt = (t, o) => gsDialog("prompt", t, o);

// "4 min in · about 30 min left" (2026-10-22: "20 min of ~54" read as a puzzle)
const timeLeft = (mins, est) => {
  if (mins == null) return "";
  const left = est ? est - mins : null;
  return (mins < 1 ? "Just started" : `${mins} min in`) + (left == null ? "" : left > 1 ? ` · about ${left} min left` : " · almost there");
};
window.timeLeft = timeLeft;
// a new tab opened inside the click (so pop-up blockers allow it) shows a branded "getting ready" page, never a blank one,
// until the real sign-in page is ready to load in it (2026-10-22: a blank tab looked broken)
const waitTab = window.waitTab = (what) => {
  const t = window.open("about:blank", "_blank"); if (!t) return null;
  const LIGHT = document.documentElement.dataset.theme === "light";   // follows Settings → Appearance
  try {
    t.document.write(`<!doctype html><meta charset="utf-8"><title>Opening ${esc(what)}…</title><link rel="icon" href="${location.origin}${P}/static/favicon.svg">
<body style="margin:0;height:100vh;display:grid;place-items:center;background:${LIGHT ? "#f5f6f4" : "#020202"};color:${LIGHT ? "#0d0d10" : "#fff"};font:15px/1.5 system-ui,-apple-system,sans-serif">
<div style="text-align:center"><img src="${location.origin}${P}/static/${LIGHT ? "logo-dark" : "logo"}.svg" alt="Bilvo" style="height:18px;margin-bottom:28px">
<div style="width:26px;height:26px;margin:0 auto 18px;border:2.5px solid ${LIGHT ? "#d9d9de" : "#333"};border-top-color:${LIGHT ? "#0d0d10" : "#fff"};border-radius:50%;animation:s .8s linear infinite"></div>
<p style="margin:0;font-weight:600">Opening ${esc(what)}…</p><p style="margin:6px 0 0;color:#85858c;font-size:13.5px">This takes a few seconds. Keep this tab open.</p></div>
<style>@keyframes s{to{transform:rotate(360deg)}}</style>`);
    t.document.close();
  } catch (e) {}
  return t;
};
// one top-up pack (1,000 credits, $10) straight from the chat: Stripe's checkout, then back to Plan & usage
async function buyPack(b) {
  const t = b.innerHTML; b.disabled = true; b.innerHTML = `<span class="spin"></span> Opening…`;
  const r = await api("/api/credits/buy", jpost({ pack: 1000, auto: false }));
  if (r.ok && r.d.url && /^https:\/\/checkout\.stripe\.com\//.test(r.d.url)) { location.href = r.d.url; return; }
  b.disabled = false; b.innerHTML = t; gsAlert((r.d && r.d.error) || "We couldn't open the payment page. Please try again in a minute.");
}
// Credits under the message box (2026-11-13: "Don't show it directly, maybe use a nice custom icon and inside
// that, add a nice tooltip"): a small coin whose ring shows how much is left; hover, focus or tap opens the details.
const crN = (v) => Number(v || 0).toLocaleString("en-US");
const crDayOf = (k) => { if (!k) return ""; const d = new Date(k + "T00:00:00Z"); return d.toLocaleDateString([], { day: "numeric", month: "short", timeZone: "UTC" }); };
// shown only while the site builds on Bilvo AI (2026-11-13: "When user is connected to their own AI session or API,
// hide our usage fully"): the workspace says bilvo_ai only when none of their own AI is connected
const crOn = () => { try { return !!aiSt().bilvo_ai; } catch (e) { return false; } };
function crSync() {                     // called with every status update: appears / disappears as AI tools are (dis)connected
  const on = crOn(); if (on === GS._crOnWas) return; GS._crOnWas = on;
  if (on) creditsCheck().catch(() => {});
  else { const w = $("crWrap"), l = $("crLow"); if (w) w.hidden = true; if (l) { l.hidden = true; l.innerHTML = ""; } }
}
// Free under the new rules (2026-11-27): 300 on day one, then 100 a day, at most 500, first 30 days only
const crIn = (ts) => { const m = Math.max(1, Math.ceil((ts * 1000 - Date.now()) / 6e4)), h = Math.floor(m / 60); return h ? `${h} h ${m % 60} min` : `${m} min`; };
const crAt = (ts) => new Date(ts * 1000).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
const crDate = (ts) => new Date(ts * 1000).toLocaleDateString([], { day: "numeric", month: "short" });
// what the next free day brings: never more than the month has left; on the last day, the free month ends instead
const crNext = (c) => { const v = c.daily, n = Math.min(c.per_day, Math.floor(v.month_left)), last = v.day + 1 >= (c.free_days || 30);
  return last || n < 1 ? `Your free month of Bilvo AI ends in ${crIn(v.next_day_at)}.` : `${n} more in ${crIn(v.next_day_at)} (${crAt(v.next_day_at)}).`; };
function creditsChipDaily(c, w, b, t) {
  const v = c.daily, ended = c.free_ended || Date.now() / 1000 >= v.ends_at, monthOut = v.month_left < 1 || !!c.domain_blocked, dayOut = !monthOut && !ended && v.day_left < 1;
  const allow = Math.max(1, v.allow || c.per_day), frac = ended || monthOut ? 0 : Math.max(0, Math.min(1, v.day_left / allow));
  const st = (ended || monthOut || dayOut) ? (c.topup_left > 0 ? "low" : "out") : v.day_left < Math.min(25, allow * 0.25) ? "low" : "ok", R = 8.25, L = 2 * Math.PI * R;
  w.hidden = false; w.dataset.st = st;
  b.setAttribute("aria-label", c.domain_blocked ? "Free Bilvo AI isn't available for this email domain" : ended ? "Your free month of Bilvo AI has ended" : monthOut ? "Your free Bilvo AI credits are used up" : dayOut ? "Today's free Bilvo AI credits are used" : `${crN(v.day_left)} Bilvo AI credits left today`);
  b.innerHTML = `<svg viewBox="0 0 22 22" width="22" height="22" aria-hidden="true"><defs><linearGradient id="crG" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#ffd60a"/><stop offset=".45" stop-color="#ff8a3d"/><stop offset="1" stop-color="#1e3bff"/></linearGradient></defs>
    <circle cx="11" cy="11" r="${R}" fill="none" class="cr-track" stroke-width="2"/>
    <circle cx="11" cy="11" r="${R}" fill="none" class="cr-ring" stroke-width="2" stroke-linecap="round" stroke-dasharray="${(L * frac).toFixed(2)} ${L.toFixed(2)}" transform="rotate(-90 11 11)"/>
    <path class="cr-spark" d="M11 6.6l1.05 2.75 2.75 1.05-2.75 1.05L11 14.2l-1.05-2.75L7.2 10.4l2.75-1.05z"/></svg>${st !== "ok" ? `<i class="cr-dot" aria-hidden="true"></i>` : ""}`;
  const pct = (x) => Math.round(100 * Math.max(0, Math.min(1, x)));
  const warn = c.domain_blocked ? `<p class="ct-warn out">Free Bilvo AI goes to the first 3 accounts of a company email domain. Paid plans come with monthly credits.</p>`
    : ended ? `<p class="ct-warn out">Your free month of Bilvo AI has ended. Paid plans come with monthly credits.</p>`
    : monthOut ? `<p class="ct-warn out">Your 500 free credits are used up. Paid plans come with monthly credits.</p>`
    : dayOut ? `<p class="ct-warn">Today's free credits are used. ${esc(crNext(c))}</p>` : "";
  t.innerHTML = `<p class="ct-k">Free Bilvo AI credits</p>
    <div class="ct-big"><b>${ended || monthOut ? "0" : crN(v.day_left)}</b><span>left today</span></div>
    <div class="ct-bar" aria-hidden="true"><i class="p" style="width:${pct(frac)}%"></i></div>
    <div class="ct-rows">
      <div><i class="p" aria-hidden="true"></i><span>Today</span><b>${crN(Math.max(0, v.day_left))} <em>of ${crN(v.allow)}</em></b></div>
      <div><i class="t" aria-hidden="true"></i><span>Free month</span><b>${crN(v.month_left)} <em>of ${crN(c.plan_credits)}</em></b></div>
      ${c.topup_left > 0 ? `<div><i class="t" aria-hidden="true"></i><span>Top-up</span><b>${crN(c.topup_left)}</b></div>` : ""}
      ${ended || monthOut || c.domain_blocked ? "" : `<div class="ct-when"><svg viewBox="0 0 24 24" width="12" height="12" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 12a9 9 0 1 0 3-6.7L3 8"/><path d="M3 3v5h5"/></svg><span>Next</span><b>${esc(crNext(c).replace(/\.$/, ""))}</b></div>
      <div class="ct-when"><span>Free AI until</span><b>${esc(crDate(v.ends_at))}</b></div>`}</div>
    ${warn || `<div class="ct-cost"><p>Typical cost</p><div><span>Homepage<b>~130</b></span><span>New page<b>75–110</b></span><span>Section<b>40–75</b></span><span>Small edit<b>3–15</b></span></div></div>`}
    <div class="ct-acts">${warn ? `<a class="btn sm grad" href="${(GS.me && GS.me.store) || "https://bilvo.io"}/pricing" target="_blank" rel="noopener">See plans</a>` : ""}<button type="button" class="btn sm light" id="crTipMore">Plan & usage</button></div>`;
  $("crTipMore").onclick = (e) => { e.stopPropagation(); crClose(); go("#/settings/plan"); };
}
function creditsChip(c) {
  const w = $("crWrap"), b = $("crChip"), t = $("crTip"); if (!w || !b || !t) return;
  if (!c || !crOn()) { w.hidden = true; return; }
  if (c.daily) return creditsChipDaily(c, w, b, t);
  const total = Math.max(1, c.plan_credits + c.topup_left), frac = Math.max(0, Math.min(1, c.left / total));
  const st = c.out ? "out" : c.low ? "low" : "ok", R = 8.25, L = 2 * Math.PI * R;
  w.hidden = false; w.dataset.st = st;
  b.setAttribute("aria-label", c.out ? "You're out of Bilvo AI credits" : `${crN(c.left)} Bilvo AI credits left`);
  b.innerHTML = `<svg viewBox="0 0 22 22" width="22" height="22" aria-hidden="true"><defs><linearGradient id="crG" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#ffd60a"/><stop offset=".45" stop-color="#ff8a3d"/><stop offset="1" stop-color="#1e3bff"/></linearGradient></defs>
    <circle cx="11" cy="11" r="${R}" fill="none" class="cr-track" stroke-width="2"/>
    <circle cx="11" cy="11" r="${R}" fill="none" class="cr-ring" stroke-width="2" stroke-linecap="round" stroke-dasharray="${(L * frac).toFixed(2)} ${L.toFixed(2)}" transform="rotate(-90 11 11)"/>
    <path class="cr-spark" d="M11 6.6l1.05 2.75 2.75 1.05-2.75 1.05L11 14.2l-1.05-2.75L7.2 10.4l2.75-1.05z"/></svg>${st !== "ok" ? `<i class="cr-dot" aria-hidden="true"></i>` : ""}`;
  const planPct = Math.round(100 * c.plan_left / total), topPct = Math.round(100 * c.topup_left / total);
  t.innerHTML = `<p class="ct-k">Bilvo AI credits</p>
    <div class="ct-big"><b>${c.out ? "0" : crN(c.left)}</b><span>credits left</span></div>
    <div class="ct-bar" aria-hidden="true"><i class="p" style="width:${planPct}%"></i><i class="t" style="width:${topPct}%"></i></div>
    <div class="ct-rows">
      <div><i class="p" aria-hidden="true"></i><span>${esc(c.plan)} plan</span><b>${crN(c.plan_left)} <em>of ${crN(c.plan_credits)}</em></b></div>
      <div><i class="t" aria-hidden="true"></i><span>Top-up <em>· never expire</em></span><b>${crN(c.topup_left)}</b></div>
      <div class="ct-when"><svg viewBox="0 0 24 24" width="12" height="12" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 12a9 9 0 1 0 3-6.7L3 8"/><path d="M3 3v5h5"/></svg><span>${c.once ? "Free credits" : "Plan refills"}</span><b>${c.once ? "One time" : esc(crDayOf(c.resets_on))}</b></div></div>
    ${c.out && c.can_topup === false ? `<p class="ct-warn out">Your free credits are used up. Paid plans come with monthly credits.</p>` : c.low && c.can_topup === false ? `<p class="ct-warn">Running low. Paid plans come with monthly credits.</p>` : c.out ? `<p class="ct-warn out">You're out of credits. Add 1,000 for $10 to keep building.</p>` : c.low ? `<p class="ct-warn">Running low. Add 1,000 for $10 so your builds don't stop.</p>` : `<div class="ct-cost"><p>Typical cost</p><div><span>Homepage<b>~130</b></span><span>New page<b>75–110</b></span><span>Section<b>40–75</b></span><span>Small edit<b>3–15</b></span></div></div>`}
    <div class="ct-acts">${c.can_buy && (c.out || c.low) ? `<button type="button" class="btn sm grad" id="crTipBuy">Add 1,000 · $10</button>` : ""}${c.can_topup === false && (c.out || c.low) ? `<a class="btn sm grad" href="${(GS.me && GS.me.store) || "https://bilvo.io"}/pricing" target="_blank" rel="noopener">See plans</a>` : ""}<button type="button" class="btn sm light" id="crTipMore">${c.can_buy ? "Add credits" : "Plan & usage"}</button></div>`;
  const tb = $("crTipBuy"); if (tb) tb.onclick = (e) => { e.stopPropagation(); buyPack(tb); };
  $("crTipMore").onclick = (e) => { e.stopPropagation(); crClose(); go("#/settings/plan"); };
}
function crClose() { const w = $("crWrap"); if (w) { w.classList.remove("open"); $("crChip").setAttribute("aria-expanded", "false"); } }
(function crWire() {
  const w = $("crWrap"); if (!w) return;
  // tap / click pins it open (phones have no hover); Escape or a click elsewhere closes it
  $("crChip").addEventListener("click", (e) => { e.stopPropagation(); const o = !w.classList.contains("open"); w.classList.toggle("open", o); $("crChip").setAttribute("aria-expanded", String(o)); if (o) creditsCheck().catch(() => {}); });
  w.addEventListener("mouseenter", () => { if (Date.now() - (GS._crAt || 0) > 30000) creditsCheck().catch(() => {}); });
  document.addEventListener("click", (e) => { if (!w.contains(e.target)) crClose(); });
  document.addEventListener("keydown", (e) => { if (e.key === "Escape") crClose(); });
  setTimeout(() => creditsCheck().catch(() => {}), 1500);
})();
// the low-credit line above the message box: after an AI turn, when few credits are left (once per level per tab)
async function creditsCheck() {
  const el = $("crLow");
  if (!crOn()) { creditsChip(null); if (el) { el.hidden = true; el.innerHTML = ""; } return; }    // their own AI: no request, nothing shown
  const r = await api("/api/credits"); const c = r.ok && r.d && r.d.credits;
  GS._crAt = Date.now(); GS.cr = c || null; creditsChip(c || null);
  if (!el) return;
  if (c && c.daily && crOn()) {
    const v = c.daily, ended = c.free_ended || Date.now() / 1000 >= v.ends_at, monthOut = v.month_left < 1 || !!c.domain_blocked, dayOut = !monthOut && !ended && v.day_left < 1;
    if (c.topup_left > 0 && (ended || monthOut || dayOut)) { el.hidden = true; el.innerHTML = ""; return; }   // bought top-ups still pay
    const kd = "d:" + v.day + ":" + (ended ? "e" : monthOut ? "m" : dayOut ? "o" : Math.floor(v.day_left / 25));
    if (!(ended || monthOut || dayOut || v.day_left < 25) || GS._crX === kd) { el.hidden = true; el.innerHTML = ""; return; }
    const msg = c.domain_blocked ? "Free Bilvo AI isn't available for this email domain." : ended ? "Your free month of Bilvo AI has ended." : monthOut ? "Your 500 free credits are used up."
      : dayOut ? `Today's free credits are used. ${crNext(c)}` : `Only ${crN(v.day_left)} free credits left today.`;
    el.innerHTML = `<span>${esc(msg)} Paid plans come with monthly credits.</span>
      <a class="btn sm grad" href="${(GS.me && GS.me.store) || "https://bilvo.io"}/pricing" target="_blank" rel="noopener">See plans</a><button type="button" class="ibtn" id="crLowX" aria-label="Hide">✕</button>`;
    el.hidden = false; $("crLowX").onclick = () => { GS._crX = kd; el.hidden = true; }; return;
  }
  if (!c || !(c.low || c.out) || !crOn()) { el.hidden = true; el.innerHTML = ""; return; }
  const k = (c.out ? "out" : "low") + ":" + (c.resets_on || "") + ":" + Math.floor(c.left / 25);
  if (GS._crX === k) return;
  if (c.can_topup === false) {
    el.innerHTML = `<span>${c.out ? "Your free credits are used up." : `Only ${Number(c.left).toLocaleString("en-US")} free credits left.`} Paid plans come with monthly credits.</span>
      <a class="btn sm grad" href="${(GS.me && GS.me.store) || "https://bilvo.io"}/pricing" target="_blank" rel="noopener">See plans</a><button type="button" class="ibtn" id="crLowX" aria-label="Hide">✕</button>`;
    el.hidden = false; $("crLowX").onclick = () => { GS._crX = k; el.hidden = true; }; return;
  }
  el.innerHTML = `<span>${c.out ? "You're out of credits." : `Only ${Number(c.left).toLocaleString("en-US")} credits left.`} Add 1,000 credits for $10${c.out ? " to keep going" : " so your builds don't stop"}.</span>
    ${c.can_buy ? `<button type="button" class="btn sm grad" id="crLowBuy">Add 1,000 · $10</button>` : ""}<button type="button" class="ibtn" id="crLowX" aria-label="Hide">✕</button>`;
  el.hidden = false;
  const bb = $("crLowBuy"); if (bb) bb.onclick = () => buyPack(bb);
  $("crLowX").onclick = () => { GS._crX = k; el.hidden = true; };
}
const jpost = (body) => ({ method: "POST", body: JSON.stringify(body), headers: { "Content-Type": "application/json" } });

// a Bilvo sign-in link from the store's email lands here with #s=<session>; held in memory only for the one exchange and
// taken out of the address bar. The builder shares bilvo.io with the store, whose own login lives in localStorage
// "gs_session": read it (already signed in there → signed in here), never write or remove it (that would sign people out of the store).
let storeSession = "";
if (location.hash.startsWith("#s=")) {
  try { storeSession = decodeURIComponent(location.hash.slice(3)); } catch (e) {}
  history.replaceState(null, "", location.pathname + location.search);
}
if (!storeSession) try { storeSession = localStorage.getItem("gs_session") || ""; } catch (e) {}
const STORE = "https://bilvo.io";
const THEN = (() => { const t = new URLSearchParams(location.search).get("then") || ""; return /^\/(?![\/\\])[A-Za-z0-9\-._~\/?=&%+]*$/.test(t) && t.length <= 300 ? t : ""; })();
// "Use template" from outside the builder (2026-12-06: the template preview's button only opened the Templates page;
// "it should also open that specific template use popup"): build.bilvo.io/?use=<template id> (the public preview's
// "<style>/<variant>" and "own/<id>" work too). Taken out of the address bar and kept in this browser for 30 minutes, so it
// lives through signing in or signing up (email link, Google); the Templates page then opens that template's start window once.
const USE_TPL = (() => {
  const norm = (v) => { v = String(v || "").trim().toLowerCase(); if (v.startsWith("own/")) v = v.slice(4); v = v.replace("/", "-"); return /^[a-z0-9][a-z0-9-]{1,100}$/.test(v) ? v : ""; };
  let kept = false;                                 // in this browser's storage: the stored copy decides (expiry, used in another tab)
  const q = new URLSearchParams(location.search), raw = q.get("use"); let id = THEN ? "" : norm(raw);   // a store-page sign-in: never both
  if (raw !== null) { q.delete("use"); const s = q.toString(); history.replaceState(null, "", location.pathname + (s ? "?" + s : "") + location.hash); }
  try {
    if (id) { localStorage.setItem("gsw_use_tpl", JSON.stringify({ id, at: Date.now() })); kept = true; }
    else if (!THEN) { const o = JSON.parse(localStorage.getItem("gsw_use_tpl") || "null"); if (o && Date.now() - o.at < 30 * 60 * 1000 && Date.now() >= o.at) { id = norm(o.id); kept = !!id; } else localStorage.removeItem("gsw_use_tpl"); }
  } catch (e) {}
  return { id, kept };
})();
const useTplDone = () => { USE_TPL.id = ""; try { localStorage.removeItem("gsw_use_tpl"); } catch (e) {} };
// used up in another tab (an email link opens a new one): this tab forgets it too, so the window never opens twice
addEventListener("storage", (e) => { if ((e.key === "gsw_use_tpl" || e.key === null) && !e.newValue) USE_TPL.id = ""; });
if (THEN && storeSession && location.origin !== STORE) location.replace(STORE + THEN + "#s=" + encodeURIComponent(storeSession));

// ---------------- save status: every change the builder writes shows "Saving…" → "Saved" (or why it didn't) ----------------
const SaveState = window.SaveState = { n: 0, dirty: false, err: null, at: 0 };
const SAVES = /\/w\/[^/]+\/api\/(save|asset|undo|cms|cms\/schema|theme|parts)(\?|$)/;
const _fetch = window.fetch.bind(window);
window.fetch = (u, o) => {
  const p = _fetch(u, o);
  if (!(o && o.method === "POST" && SAVES.test(String(u)))) return p;
  SaveState.n++; SaveState.dirty = false; drawSave();
  return p.then(async (r) => {
    SaveState.n--;
    if (r.ok) { SaveState.at = Date.now(); SaveState.err = null; }
    else { const d = await r.clone().json().catch(() => ({})); SaveState.err = d.error === "ai_busy" ? "The AI is changing your site. Edit again when it's done." : d.error === "site_changed" ? "Another tab opened a different site. Reload this page to keep editing." : "Your last change wasn't saved. Click to try again."; }
    drawSave(); return r;
  }, (e) => { SaveState.n--; SaveState.err = "You seem to be offline. Your last change wasn't saved."; drawSave(); throw e; });
};
SaveState.pending = () => { SaveState.dirty = true; SaveState.err = null; drawSave(); };
SaveState.fail = (msg) => { SaveState.err = msg; drawSave(); };
function drawSave() {
  const b = document.getElementById("saveSt"); if (!b) return;
  const S = SaveState, saving = S.n > 0 || S.dirty;
  const html = saving ? `<span class="spin"></span>Saving…`
    : S.err ? `<i class="sv-err"></i>Not saved`
    : `<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M5 14L8.5 17.5L19 6.5" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="1.5"/></svg>Saved`;
  b.className = "savest" + (saving ? " busy" : S.err ? " err" : "");
  b.title = S.err || (S.at ? "All changes saved · " + new Date(S.at).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" }) : "All changes saved");
  if (b._h !== html) { b.innerHTML = html; b._h = html; }
}
window.drawSave = drawSave;
// another site is about to open (the workspace switches to it): the page saves still on their way land first — the
// workspace refuses a save for a site that is no longer open (builder speed 2026-12-02: those saves run in the background)
window.gsSavesFirst = async () => {
  const E_ = window.Editor, I_ = window.Inspector;
  if (!E_ || !E_.flush || !(E_.dirty || (E_._savesWaiting && E_._savesWaiting()) || (I_ && I_.pendingSave && I_.pendingSave()))) return;
  if (window.toast) toast("Saving your last change…");
  try { if (I_ && I_.flush) await I_.flush(); } catch (e) {}
  try { await E_.flush(); } catch (e) {} };
window.addEventListener("beforeunload", (e) => { if (SaveState.n > 0 || SaveState.dirty || (window.Editor && (Editor.dirty || (Editor._savesWaiting && Editor._savesWaiting())))) { e.preventDefault(); e.returnValue = ""; } });

// shared state (editor.js reads it too)
const GS = window.GS = { me: null, ws: null, st: {}, seq: 0, busy: false, mode: null, aiStage: "start", onIdle: [] };
GS.onIdle.push(() => { creditsCheck().catch(() => {}); });        // credits running low: a line above the message box
// builder features the workspace supports (review #3, 2026-11-22): screens and workspace images are released apart (the
// screens follow the viewer, the image the site's owner), so a new screen can meet an older workspace. The workspace's status
// lists what its code supports (wsd.py CAPS); a feature is offered only when GS.can(name). An older workspace sends no list:
// nothing new is offered, the builder works exactly as before. A status-less moment (asleep) keeps the last list of that
// workspace. Elements marked data-gs-cap="name" show only when supported; "gscaps" fires when the list changes.
GS.caps = []; GS.capsWs = null;
GS.can = (name) => GS.caps.includes(name);
function capsCss() {
  let st = document.getElementById("gs-caps-css");
  if (!st) { st = document.createElement("style"); st.id = "gs-caps-css"; document.head.appendChild(st); }
  st.textContent = "[data-gs-cap]" + GS.caps.filter((x) => /^[\w-]{1,40}$/.test(x)).map((x) => `:not([data-gs-cap="${x}"])`).join("") + " { display: none !important; }";
}
capsCss();
function capsFrom(ws) {
  const st = ws && ws.status, id = ws && ws.id;
  const next = st && typeof st === "object" ? (Array.isArray(st.caps) ? st.caps.filter((x) => typeof x === "string") : []) : (id && id === GS.capsWs ? GS.caps : []);
  const changed = next.join(",") !== GS.caps.join(",");
  GS.caps = next; GS.capsWs = id || null;
  capsCss();
  if (changed) dispatchEvent(new CustomEvent("gscaps", { detail: next.slice() }));
}

// ---------------- views ----------------
function show(v) {
  // a new site from the dashboard or the builder opens as a window over it (2026-11-10: "show those cards in a modal…
  // should not close when someone mistakenly clicks outside"); a first site / a fresh load of #/new stays a full page
  if (v === "vNew" && $("vNew").hidden) { GS.newStep = "pick"; if (typeof renderNewPicks === "function") setTimeout(renderNewPicks, 0); }   // every opening starts at the three cards
  const modal = v === "vNew" && GS.me && GS.me.ws && !GS.me.new_site && !GS.me.onboard && ["vDash", "vWs", "vTpl"].includes(GS.lastView);
  document.body.classList.toggle("new-modal", !!modal);
  if (modal) { for (const id of ["vOut", "vOnb", "vDash", "vSet", "vNew", "vWs", "vTpl"]) $(id).hidden = id !== v && id !== GS.lastView; return; }
  GS.lastView = v;
  for (const id of ["vOut", "vOnb", "vDash", "vSet", "vNew", "vWs", "vTpl"]) $(id).hidden = id !== v;
  document.body.classList.toggle("mode-ws", v === "vWs");
  document.body.classList.toggle("mode-out", v !== "vWs");
  document.body.classList.toggle("mode-sign", v === "vOut" || v === "vOnb");   // sign-in and onboarding are full height, no top bar
  document.body.classList.toggle("mode-app", v === "vDash" || v === "vSet" || v === "vTpl");     // Your sites + Settings: the app sidebar (appnav.js)
  document.body.classList.toggle("mode-dash", v === "vDash");                    // the search in the top bar
  if (window.AppNav) AppNav.draw();
  if (v !== "vWs" && GS.mode) { GS.mode = null; document.body.classList.remove("mode-builder", "live-build"); placeAcct(); $("canvas").hidden = true; }   // the builder's tools belong to a site
}
// where the customer is: the dashboard (#/), a new site (#/new), one site (#/site) or Settings (#/settings, one page each: #/settings/ai)
const route = () => location.hash === "#/site" || sharedRef() ? "site" : location.hash === "#/new" ? "new" : /^#\/settings(\/[a-z]+)?$/.test(location.hash) ? "settings" : location.hash === "#/templates" ? "templates" : location.hash === "#/welcome" ? "welcome" : "dash";
// the browser tab says which site is open (2026-11-14: "show project name first in the browser tab, like: Mailzo
// Original - Building at Bilvo"); anywhere else it's "Bilvo Builder". Kept up to date as the site opens, closes or is renamed.
const tabTitle = () => route() === "site" && GS.siteName ? `${GS.siteName} - Building at Bilvo` : "Bilvo Builder";
setInterval(() => { if (GS.blinkT || Date.now() < (GS.titleHold || 0)) return; const t = tabTitle(); if (document.title !== t) document.title = t; }, 800);
// a site someone shared with me (collab.js): #/shared/<their workspace>~<site>
function sharedRef() { const m = /^#\/shared\/([0-9a-f]{12}~[0-9a-f]{8})$/.exec(location.hash); return m ? m[1] : ""; }
function go(h) { if (location.hash !== h && updateOnNav(h)) return; if (location.hash !== h) { if (h.startsWith("#/settings") && !location.hash.startsWith("#/settings")) GS.setFrom = location.hash || "#/"; history.pushState(null, "", h === "#/" ? location.pathname + location.search : h); } tick(); }
// Settings → back where you came from (a site, a new site or your sites), else your sites (2026-10-29)
if ($("btnSetBack")) $("btnSetBack").onclick = () => go(GS.setFrom && !GS.setFrom.startsWith("#/settings") ? GS.setFrom : "#/");
window.go = go;
window.addEventListener("popstate", () => tick());
function setBuilder(on) {
  if (GS.mode === (on ? "builder" : "chat")) return;
  GS.mode = on ? "builder" : "chat";
  document.body.classList.toggle("mode-builder", on);
  placeAcct();
  $("canvas").hidden = !on;
  if (on && window.Editor) {
    Editor.open();
    const v = window.BuilderView ? BuilderView.get() : {};
    if (v.folded) $("chatFold").click();
    // back on the panel you had (Layers, Components or Chat) — straight away, so a refresh never flashes the chat first
    if (v.panel === "layers" || v.panel === "components") setPanel(v.panel, true);
  }
}

const mi = (id, label, path) => `<button id="${id}" role="menuitem"><svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${path}</svg><span>${label}</span></button>`;
function bar(m) {
  const right = $("barRight"), mid = $("barMid");
  if (!m.signed_in) { right.innerHTML = ""; mid.innerHTML = ""; right._h = mid._h = ""; return; }
  const ws = m.ws, st = (ws && ws.status) || {};
  let pill = "";
  // the bar only speaks when something needs attention or is happening; a finished, idle site says nothing (2026-10-22)
  if (ws) { const s = state(ws); if (!["done", "idle", "asleep", "booting"].includes(s.key)) pill = `<span class="pill ${s.cls}"><i></i>${esc(s.label)}</span>`; }
  const inSite = route() === "site" && ws;
  // (2026-11-11) the site's name is not in the top bar: it sits in the page frame's address bar, where it's renamed.
  // While the site is still being built (no frame yet) it shows here, so the bar never goes nameless.
  const name = inSite && st.project && GS.mode !== "builder" ? `<span class="name">${esc(GS.siteName || st.project.replace(/[-_]/g, " ").replace(/^work$/, "Your site"))}</span>` : "";
  const back = inSite ? `<a class="back" href="#/" id="btnSites" title="All sites"><svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M15 6C15 6 9.00001 10.4189 9 12C8.99999 13.5812 15 18 15 18" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="1.5"/></svg>Sites</a><span class="crumb">/</span>` : "";
  // the page menu shows at once on a reload (2026-11-11: "the page dropdown doesn't show instantly"): it needs only the
  // page open now; the menu reads the list of pages itself when clicked
  const ed = window.Editor, pages = inSite && GS.mode === "builder" && ed && !ed.live;
  const pgName = (p) => p === "index.html" ? "Home" : p.replace(/\.html$/, "").split("/").pop().replace(/[-_]+/g, " ").replace(/^./, (c) => c.toUpperCase());
  const pg = pages ? `${name ? '<span class="crumb">/</span>' : ""}<button class="pgbtn" id="pgBtn" aria-haspopup="menu" title="Pages"><svg viewBox="0 0 24 24" width="15" height="15" fill="none" aria-hidden="true"><path d="M5 9.5C5 6.2 5 4.55 6.03 3.53C7.05 2.5 8.7 2.5 12 2.5C15.3 2.5 16.95 2.5 17.97 3.53C19 4.55 19 6.2 19 9.5V14.5C19 17.8 19 19.45 17.97 20.47C16.95 21.5 15.3 21.5 12 21.5C8.7 21.5 7.05 21.5 6.03 20.47C5 19.45 5 17.8 5 14.5V9.5Z" stroke="currentColor" stroke-width="1.5"/></svg>${esc(pgName(ed.page))}<svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M18 9.00005C18 9.00005 13.5811 15 12 15C10.4188 15 6 9 6 9" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="1.5"/></svg></button>` : "";
  GS.pgName = pgName;
  const html = (name || pg ? back : back.replace(/<span class="crumb">\/<\/span>$/, "")) + name + pg + (inSite ? pill : "");
  if (mid._h !== html) {
    mid.innerHTML = html; mid._h = html;
    const b = $("btnSites"); if (b) b.onclick = (e) => { e.preventDefault(); go("#/"); };
    const pb = $("pgBtn"); if (pb) pb.onclick = (e) => { e.stopPropagation(); pageMenu(pb); };
    // no site switcher on the site name (2026-11-11: "Remove site switcher from the editor"): Sites goes back to them all
  }
  // the site switcher: recent sites (this one ticked) and All sites
async function siteMenu(btn) {
  const old = $("siteMenu"); if (old) { old.remove(); return; }
  // "menu" gives it the panel (background, border, shadow): without it the list floated see-through over the page (2026-11-10)
  const m = document.createElement("div"); m.id = "siteMenu"; m.className = "menu acct-menu pgmenu sitemenu"; m.setAttribute("role", "menu");
  m.innerHTML = `<p class="sm-h">Your sites</p><div class="sm-list"><p class="sm-load">Loading…</p></div><hr><button type="button" role="menuitem" data-all>All sites</button>`;
  document.body.appendChild(m);
  const r = btn.getBoundingClientRect(); m.style.left = Math.max(8, Math.min(r.left, innerWidth - m.offsetWidth - 8)) + "px"; m.style.top = r.bottom + 6 + "px";
  const pd = window.Editor && Editor.getDoc && Editor.getDoc();
  const close = () => { m.remove(); document.removeEventListener("pointerdown", off, true); removeEventListener("keydown", esc_, true); if (pd) pd.removeEventListener("pointerdown", close, true); };
  const off = (e) => { if (!m.contains(e.target) && !btn.contains(e.target)) close(); };
  const esc_ = (e) => { if (e.key === "Escape") { e.preventDefault(); close(); } };
  setTimeout(() => { document.addEventListener("pointerdown", off, true); addEventListener("keydown", esc_, true); if (pd) pd.addEventListener("pointerdown", close, true); }, 0);   // a click on the page closes it too
  m.querySelector("[data-all]").onclick = () => { close(); go("#/"); };
  if (window.Dash && Dash.load) { try { await Dash.load(); } catch (e) {} }     // always fresh: a site made a minute ago is in it
  const all = ((window.Dash && Dash.list && Dash.list.sites) || []).slice().sort((a, b) => (b.edited || 0) - (a.edited || 0));
  // the one you're on comes first, even before the list knows it (a site still being made)
  const here = all.find((x) => x.id === GS.site) || (GS.site ? { id: GS.site, name: GS.siteName || "This site" } : null);
  const sites = [...(here ? [here] : []), ...all.filter((x) => x.id !== (here && here.id))].slice(0, 8);
  const list = m.querySelector(".sm-list"); if (!list) return;
  if (!sites.length) { list.innerHTML = `<p class="sm-load">No other sites yet.</p>`; return; }
  list.innerHTML = sites.map((x) => `<button type="button" role="menuitem" data-site="${esc(x.id)}" class="${x.id === GS.site ? "on" : ""}"><span>${esc(x.name || "Untitled site")}</span>${x.id === GS.site ? "<i>Open</i>" : ""}</button>`).join("");
  list.querySelectorAll("[data-site]").forEach((b) => b.onclick = async () => {
    close(); if (b.dataset.site === GS.site) return;
    if (window.Editor && Editor.flush) { try { await Editor.flush(); } catch (e) {} }
    Dash.open(b.dataset.site);
  });
}
// the account: one quiet avatar with a small menu
// In the builder the avatar lives at the bottom of the left rail (2026-10-26); elsewhere it stays in the top bar.
function placeAcct() {
  const acct = document.querySelector(".acct"); if (!acct) return;
  const rail = $("rail"), right = $("barRight"), inBuilder = document.body.classList.contains("mode-builder");
  if (inBuilder && rail && acct.parentElement !== rail) rail.appendChild(acct);
  else if (!inBuilder && right && acct.parentElement !== right) right.appendChild(acct);
}
window.placeAcct = placeAcct;
  const rh = `<div class="acct"><button class="avatar${m.avatar ? " pic" : ""}" id="btnAcct" aria-haspopup="menu" title="${esc(m.email)}">${m.avatar ? `<img src="${esc(m.avatar)}" alt="" referrerpolicy="no-referrer" loading="lazy">` : esc((m.email || "?")[0].toUpperCase())}</button>
    <div class="menu acct-menu" id="acctMenu" role="menu" hidden>
      <div class="am-who"><span class="am-av${m.avatar ? " pic" : ""}">${m.avatar ? `<img src="${esc(m.avatar)}" alt="" referrerpolicy="no-referrer" loading="lazy">` : esc((m.email || "?")[0].toUpperCase())}</span><span><b>${esc(m.email)}</b><i>${esc(m.plan || "Free")} plan</i></span></div>
      ${ws ? `${mi("btnAll", "All sites", '<rect x="3" y="3" width="7" height="7" rx="1.5"/><rect x="14" y="3" width="7" height="7" rx="1.5"/><rect x="3" y="14" width="7" height="7" rx="1.5"/><rect x="14" y="14" width="7" height="7" rx="1.5"/>')}
        ${mi("btnNew", "New site", '<path d="M12.001 5.00003V19.002" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="1.5"/><path d="M19.002 12.002L4.99998 12.002" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="1.5"/>')}${route() === "site" && GS.me && GS.me.team ? mi("btnTerm", "Open the terminal", '<path d="m5 8 4 4-4 4M12 16h7"/>') : ""}` : ""}
      ${mi("btnSet", "Settings", '<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z"/>')}
      ${mi("btnOwnAI", "Use your own AI tool", '<path d="M4 17l6-6-6-6"/><path d="M12 19h8"/>')}
      <hr>${mi("btnOut", "Sign out", '<path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4M16 17l5-5-5-5M21 12H9"/>')}</div></div>`;
  if (right._h !== rh) {
    document.querySelectorAll("#rail .acct").forEach((x) => x.remove());   // a copy moved into the rail earlier
    right.innerHTML = rh; right._h = rh;
    $("btnAcct").onclick = (e) => { e.stopPropagation(); $("acctMenu").hidden = !$("acctMenu").hidden; };
    $("btnOut").onclick = async () => { await api("/api/signout", { method: "POST" }); location.reload(); };
    $("btnSet").onclick = () => { $("acctMenu").hidden = true; go("#/settings"); };
    // 2026-10-27: the old way stays available next to the builder (install Bilvo in Claude Code, Cursor, Antigravity…)
    $("btnOwnAI").onclick = () => { $("acctMenu").hidden = true; window.open(P + "/go/account?then=" + encodeURIComponent("/own-ai"), "_blank", "noopener"); };   // signed in on bilvo.io (/account itself forwards back here)
    placeAcct();
    if (ws) {
      $("btnNew").onclick = () => { $("acctMenu").hidden = true; go("#/new"); };
      $("btnAll").onclick = () => { $("acctMenu").hidden = true; go("#/"); };
      if ($("btnTerm")) $("btnTerm").onclick = () => { $("acctMenu").hidden = true; toggleTerm(true); };
    }
  }
}
document.addEventListener("click", (e) => { const m = $("acctMenu"); if (m && !m.hidden && !e.target.closest(".acct")) m.hidden = true; });

// side panel: Chat or Layers; the whole panel can fold away for a bigger canvas
function setPanel(tab, restoring) {
  if (agentRight()) {
    if (tab === "chat") { rpTab("agent"); const on = document.querySelector("[data-ptab].on"); if (!on || on.dataset.ptab === "chat") setPanel("layers", true); return; }
  }
  if (tab === "chat") { const t = document.querySelector('[data-ptab="chat"]'); if (t) t.classList.remove("unread"); const n = $("chatNote"); if (n) n.remove(); }
  if (!restoring && window.BuilderView) BuilderView.set({ panel: tab });
  document.querySelectorAll("[data-ptab]").forEach((b) => b.classList.toggle("on", b.dataset.ptab === tab));
  const layers = tab === "layers", comps = tab === "components", pgs = tab === "pages", blk = tab === "blocks";
  $("layers").hidden = !layers; $("complib").hidden = !comps; if ($("pagelist")) $("pagelist").hidden = !pgs; if ($("blocklist")) $("blocklist").hidden = !blk;
  if (!agentRight()) ["chatTop", "msgs", "composer"].forEach((id) => { $(id).hidden = layers || comps || pgs || blk; });
  if ($("tPages")) $("tPages").classList.toggle("on", pgs);
  if ($("tBlocks")) $("tBlocks").classList.toggle("on", blk);
  if (pgs) { pageMenu(null, $("pagelist")); return; }
  if (blk) { if (window.BlocksPanel) BlocksPanel.draw($("blocklist")); return; }
  setTimeout(needsWatch, 0);
  if (comps && window.Editor) { Editor.showComponents(); return; }
  // choosing Layers yourself switches to Edit (that's where layers work); restoring it after a refresh doesn't
  if (layers && window.Editor && !restoring && Editor.mode !== "edit" && !Editor.live) document.querySelector('[data-mode="edit"]').click();
  else if (layers && window.Editor) Editor.showLayers();
}
document.querySelectorAll("[data-ptab]").forEach((b) => b.onclick = () => setPanel(b.dataset.ptab));
// ---------- the right panel: Design | AI Agent (2026-11-09: "move the chatbox to the right panel ... Design will be
// the default tab"). On a computer in the builder the chat's own parts (chatTop, msgs, composer) move into the AI Agent tab;
// on a phone or narrow window, or outside the builder, they go back to the left panel as before. The parts are moved, never
// copied, so everything that talks to them keeps working; "chat hidden" still means #msgs.hidden. ----------
function agentRight() { return document.body.classList.contains("mode-builder") && innerWidth > 900; }
let rpCur = "design";
function chatTab() { return agentRight() ? $("rpAgent") : document.querySelector('[data-ptab="chat"]'); }
function rpSync() {
  const rp = $("rpanel"); if (!rp) return;
  const right = agentRight(), editing = document.body.classList.contains("editing");
  const tab = right && !editing ? "agent" : rpCur;                 // nothing to design (the AI is building): the chat shows
  if (rp.dataset.tab !== tab) rp.dataset.tab = tab;
  rp.querySelectorAll("[data-rp]").forEach((b) => { b.classList.toggle("on", b.dataset.rp === tab); b.disabled = b.dataset.rp === "design" && !editing; });
  if (right) ["chatTop", "msgs", "composer"].forEach((id) => { const el = $(id), h = tab !== "agent"; if (el && el.hidden !== h) el.hidden = h; });
}
function rpTab(t) {
  rpCur = t; rpSync();
  if (t === "agent") { const a = $("rpAgent"); if (a) a.classList.remove("unread", "needs-dot"); const n = $("chatNote"); if (n) n.remove();
    const box = $("msgs"); if (box) requestAnimationFrame(() => { box.scrollTop = box.scrollHeight; }); }
  setTimeout(() => { try { needsWatch(); } catch (e) {} }, 0);
}
window.rpTab = rpTab;
function placeAgent() {
  const right = agentRight(), into = right ? $("agentPane") : $("chat"); if (!into) return;
  if (document.body.classList.contains("agent-right") !== right) document.body.classList.toggle("agent-right", right);
  let moved = false;
  ["chatTop", "msgs", "composer"].forEach((id) => { const el = $(id); if (el && el.parentElement !== into) { into.appendChild(el); moved = true; } });
  if (!moved) return rpSync();
  if (right) { const on = document.querySelector("[data-ptab].on"); if (!on || on.dataset.ptab === "chat") setPanel("layers", true); rpSync(); }
  else { const on = document.querySelector("[data-ptab].on"); setPanel(document.body.classList.contains("mode-builder") && on ? on.dataset.ptab : "chat", true); }   // outside the builder the chat is all there is
}
document.querySelectorAll("#rpTabs [data-rp]").forEach((b) => b.onclick = () => { if (!b.disabled) rpTab(b.dataset.rp); });
addEventListener("resize", placeAgent);
new MutationObserver(placeAgent).observe(document.body, { attributes: true, attributeFilter: ["class"] });
setTimeout(placeAgent, 0);
// QA 2026-11-22 B9: a panel dragged wider never squeezes the page area below PAGE_MIN; whatever the window, the panels keep
// their own minimum (the page area gives way first)
const PAGE_MIN = 420;
function panelRoom(el) {
  const st = document.getElementById("stage"); if (!st || !st.offsetWidth) return Infinity;
  return Math.max(0, el.getBoundingClientRect().width + st.getBoundingClientRect().width - PAGE_MIN);
}
// drag the right panel's left edge to make it wider (2026-11-09: "the chat window is very narrow"); remembered on this computer
(() => {
  const MIN = 320, MAX = 640, rp = $("rpanel"); if (!rp) return;      // 320: narrower and the panel's rows break (2026-11-11)
  const h = document.createElement("div"); h.className = "rp-rs"; h.title = "Drag to resize · double-click to reset"; rp.appendChild(h);
  const set = (w) => {
    if (!w) { document.body.classList.remove("rp-sized"); document.body.style.removeProperty("--rp-w"); return; }
    document.body.style.setProperty("--rp-w", Math.round(Math.max(MIN, Math.min(MAX, w, innerWidth * 0.45, panelRoom(rp)))) + "px"); document.body.classList.add("rp-sized");
  };
  addEventListener("resize", (e) => { if (!e.isTrusted || document.body.classList.contains("chat-resizing")) return; let w = 0; try { w = +localStorage.getItem("gsw_rp_w"); } catch (e) {} if (w) set(w); });   // a smaller window: still room for the page
  try { const w = +localStorage.getItem("gsw_rp_w"); if (w) set(w); } catch (e) {}
  h.onpointerdown = (e) => {
    e.preventDefault(); h.setPointerCapture(e.pointerId); h.classList.add("on"); document.body.classList.add("chat-resizing");
    const x0 = e.clientX, w0 = rp.getBoundingClientRect().width;
    const move = (ev) => { set(w0 - (ev.clientX - x0)); window.dispatchEvent(new Event("resize")); };
    const up = () => {      // the drag always ends, whatever happens to the pointer (same as the left panel's)
      h.removeEventListener("pointermove", move); h.removeEventListener("pointerup", up); h.removeEventListener("pointercancel", up);
      h.removeEventListener("lostpointercapture", up); removeEventListener("blur", up); removeEventListener("pointerup", up, true);
      h.classList.remove("on"); document.body.classList.remove("chat-resizing");
      try { localStorage.setItem("gsw_rp_w", Math.round(rp.getBoundingClientRect().width)); } catch (x) {}
    };
    h.addEventListener("pointermove", move); h.addEventListener("pointerup", up); h.addEventListener("pointercancel", up);
    h.addEventListener("lostpointercapture", up); addEventListener("blur", up); addEventListener("pointerup", up, true);
  };
  h.ondblclick = () => { set(0); try { localStorage.removeItem("gsw_rp_w"); } catch (x) {} window.dispatchEvent(new Event("resize")); };
})();
$("chatFold").onclick = () => { document.body.classList.add("chat-folded"); $("chatOpen").hidden = false; window.BuilderView && BuilderView.set({ folded: true }); };
$("chatOpen").onclick = () => { document.body.classList.remove("chat-folded"); $("chatOpen").hidden = true; window.BuilderView && BuilderView.set({ folded: false }); };
window.setPanel = setPanel;
// drag the panel's right edge to make it wider or narrower (within limits); remembered on this computer
(() => {
  // 260: the left panel's narrowest usable width (it is 280 on a laptop-size window, QA 2026-11-22 B9: it could not be resized there)
  const MIN = 260, MAX = 560, chat = $("chat"); if (!chat) return;
  const h = document.createElement("div"); h.className = "chat-rs"; h.title = "Drag to resize · double-click to reset"; chat.appendChild(h);
  const set = (w) => {
    if (!w) { document.body.classList.remove("chat-sized"); document.body.style.removeProperty("--chat-w"); return; }
    document.body.style.setProperty("--chat-w", Math.round(Math.max(MIN, Math.min(MAX, w, innerWidth * 0.45, panelRoom(chat)))) + "px"); document.body.classList.add("chat-sized");
  };
  addEventListener("resize", (e) => { if (!e.isTrusted || document.body.classList.contains("chat-resizing")) return; let w = 0; try { w = +localStorage.getItem("gsw_chat_w"); } catch (e) {} if (w) set(w); });
  try { const w = +localStorage.getItem("gsw_chat_w"); if (w) set(w); } catch (e) {}
  h.onpointerdown = (e) => {
    e.preventDefault(); h.setPointerCapture(e.pointerId); h.classList.add("on"); document.body.classList.add("chat-resizing");
    const x0 = e.clientX, w0 = chat.getBoundingClientRect().width;
    const move = (ev) => { set(w0 + ev.clientX - x0); window.dispatchEvent(new Event("resize")); };
    // the drag always ends (2026-10-30: a lost pointer capture left body.chat-resizing on, which turns the page frame's mouse
    // off, so the editor and preview could no longer scroll or be clicked until a reload)
    const up = () => {
      h.removeEventListener("pointermove", move); h.removeEventListener("pointerup", up); h.removeEventListener("pointercancel", up);
      h.removeEventListener("lostpointercapture", up); removeEventListener("blur", up); removeEventListener("pointerup", up, true);
      h.classList.remove("on"); document.body.classList.remove("chat-resizing");
      try { localStorage.setItem("gsw_chat_w", Math.round(chat.getBoundingClientRect().width)); } catch (x) {}
    };
    h.addEventListener("pointermove", move); h.addEventListener("pointerup", up); h.addEventListener("pointercancel", up);
    h.addEventListener("lostpointercapture", up); addEventListener("blur", up); addEventListener("pointerup", up, true);
  };
  h.ondblclick = () => { set(0); try { localStorage.removeItem("gsw_chat_w"); } catch (x) {} window.dispatchEvent(new Event("resize")); };
})();

// the customer stopped a part-built site that has a page: it opens in the editor (2026-10-27), "Continue" locks it again
window.buildStopped = () => { const st = GS.st || {}; return !!(st.project && !st.handed_over && st.paused && st.has_index && !GS.busy && !GS.queued); };
// the AI's last message is a question for the customer (the same test the chat uses to pin it)
const aiAsked = () => { try { return !!GS.openQ || /\?\s*$/m.test(String(lastAiText || "")) || /\bChoices:/i.test(String(lastAiText || "")); } catch (e) { return true; } };   // never a startup error (lastAiText is declared further down)
function state(ws) {
  const st = ws.status;
  const ai = aiName(st && st.agent);
  if (ws.local && !ws.running) return { key: "mac", label: "Open Bilvo on your Mac", cls: "wait" };   // Bilvo for Mac: only the customer can start it
  if (!ws.running) return { key: "asleep", label: "Asleep", cls: "" };
  if (!st) return { key: "booting", label: "Getting ready", cls: "work" };
  // an import the builder makes editable by itself (no AI, 2026-10-29) needs no AI: no sign-in card while it copies,
  // and it is ready without one
  if (!st.signed_in && GS.me && GS.me.auto_import && importing()) return { key: "importing", label: "Importing", cls: "work" };
  // a blank site being made (no project yet): never the AI card; anything else (an AI build, another site) shows it as always
  if (!st.signed_in && !st.handed_over && !st.project && GS.blankAt && Date.now() - GS.blankAt < 3 * 60 * 1000) return { key: "booting", label: "Getting ready", cls: "work" };
  if (!st.signed_in && !st.handed_over) return { key: "connect", label: "Waiting for you: connect " + ai, cls: "wait" };
  if (st.paused && !st.handed_over && !GS.busy) return { key: "paused", label: "Build stopped", cls: "" };
  // no top-bar status for the AI plan's limit (2026-11-15: "We don't need this badge there. The info can be inside
  // the Chatbox only"): the chat's limit card says it, with the reset time and what to do
  if (GS.busy) return { key: "work", label: st.handed_over ? "AI is editing" : "Building", cls: "work" };
  if (st.handed_over) return { key: "done", label: "Site ready", cls: "ok" };
  // "your reply" only for a real question (2026-10-27: it showed after an AI that stopped mid-build without asking
  // anything); an unfinished build whose AI went quiet says so, with a way to carry on
  if (GS.lastRole === "ai" && aiAsked()) return { key: "you", label: "Waiting for your reply", cls: "wait" };
  if (GS.lastRole === "ai" && st.project && !st.handed_over) return { key: "stalled", label: "Build stopped", cls: "" };
  return { key: "idle", label: "Ready", cls: "" };
}

// One site per tab (team report 2026-11-07, the owner: "allow multisite editing"): a tab remembers the site it opened, and
// keeps editing that one even when another tab opens a different site (the server pins every request to it). Going to
// the sites list or a new site lets go; a deleted site lets go by itself.
const tabSite = () => { try { return sessionStorage.getItem("gsw_tab_site") || ""; } catch (e) { return GS._tabSite || ""; } };
const setTabSite = window.setTabSite = (v) => { GS._tabSite = v || ""; try { v ? sessionStorage.setItem("gsw_tab_site", v) : sessionStorage.removeItem("gsw_tab_site"); } catch (e) {} };
async function tick() {
  const shRef = sharedRef();
  if (!shRef && (route() === "dash" || route() === "new")) setTabSite("");
  const pinQ = !shRef && route() === "site" && tabSite() ? "?site=" + encodeURIComponent(tabSite()) : "";
  // a check that didn't get a real answer (the server restarting, a network blip: 502/503, a proxy page, no JSON) never
  // signs anyone out on screen (2026-11-07: "sometimes the builder goes back to the login screen for a few
  // seconds"): the tab stays where it is and asks again shortly; only a real "not signed in" shows the sign-in page
  let res; try { res = await api("/api/me" + (shRef ? "?shared=" + encodeURIComponent(shRef) : pinQ), { timeout: 20000 }); } catch (e) { res = null; }
  if (!res || !res.ok || !res.d || typeof res.d.signed_in !== "boolean") {
    if (GS.me && GS.me.signed_in) { clearTimeout(GS.meRetry); GS.meRetry = setTimeout(tick, Math.min(15000, 1500 * (GS.meFails = (GS.meFails || 0) + 1))); return; }
    if (!res) { clearTimeout(GS.meRetry); GS.meRetry = setTimeout(tick, 3000); return; }
  }
  GS.meFails = 0;
  const m = res.d;
  if (m.pin_gone) setTabSite("");
  if (!shRef && route() === "site" && m.ws && m.ws.site && !m.ws.local && !tabSite()) setTabSite(m.ws.site);
  // a site shared with me: the builder opens it in its owner's workspace, with what my role allows (collab.js)
  if (shRef && m.signed_in && m.shared_ws) { m.own_ws = m.ws; m.ws = m.shared_ws; m.onboard = false; m.new_site = false; }
  if (shRef && m.signed_in && m.shared_gone) {
    history.replaceState(null, "", location.pathname + location.search);
    gsAlert("This site isn't shared with this account. Sign in with the email address the invite was sent to, or ask the owner to invite you again.", { title: "Can't open this site" });
    return tick();
  }
  // Bilvo for Mac: the sites moved between the Mac and the server (macsync.py) → this page opens them where they are now
  if (m.mac_sync && GS.me && GS.me.ws && m.ws && GS.me.ws.id !== m.ws.id) { location.reload(); return; }
  // the builder's bilvo.io connection dropped and can't be renewed in the background (2026-11-07): open work is
  // saved first, then a clean sign-out, then the sign-in page says why (and the page comes back here after signing in)
  // The session stays valid meanwhile (every open tab can still save): each tab waits until nothing is being typed, dragged
  // or uploaded, saves, keeps the chat draft, then shows the sign-in page itself. Signing in again replaces the session.
  if (m.signed_in && m.reauth) {
    if (GS.reauthShown) return show("vOut");
    if (GS.reauthing) return; GS.reauthing = true;
    try {
      const t0 = Date.now();
      while (busyNow() && Date.now() - t0 < 10 * 60 * 1000) await new Promise((ok) => setTimeout(ok, 2000));
      if (window.Inspector && Inspector.flush) await Inspector.flush();
      if (window.Editor && Editor.flush) await Editor.flush();
      if (window.CMS && CMS.flush && !(await CMS.flush())) { GS.reauthing = false; return; }   // CMS changes waiting for the AI: later
    } catch (x) {}
    if (window.SaveState && SaveState.err) { GS.reauthing = false; return; }        // something didn't save: try again next check
    try {
      sessionStorage.setItem("gsw_resume", JSON.stringify({ at: Date.now(), route: location.hash, draft: $("input") ? $("input").value : "",
        chatY: 0, siteY: 0, mode: window.Editor ? Editor.mode : null }));
    } catch (x) {}
    if (window.SaveState) { SaveState.n = 0; SaveState.dirty = false; } if (window.Editor) Editor.dirty = false;
    GS.reauthShown = true; GS.reauthing = false; show("vOut");
    gsAlert("Your connection to your Bilvo account ended. Your work is saved. Sign in again to carry on.", { title: "Please sign in again" });
    return;
  }
  if (GS.reauthShown) GS.reauthShown = false;                 // signed in again: back to work in this same tab
  // signed in after opening a copy link (copylink.py): back to that link's "Get a copy" page, once per tab
  if (m.copy_next && /^[A-Za-z0-9_-]{30,64}$/.test(m.copy_next)) {
    let seen = ""; try { seen = sessionStorage.getItem("gsw_copy_back") || ""; } catch (e) {}
    if (seen !== m.copy_next) { useTplDone(); try { sessionStorage.setItem("gsw_copy_back", m.copy_next); } catch (e) {} location.replace(P + "/c/" + m.copy_next); return; }
  }
  GS.me = m; GS.meAt = Date.now(); bar(m); renderUnsplash(m); renderAiPick(); macDefault(m);
  if (window.Collab && Collab.drawShared) Collab.drawShared(m);
  // an import the plan couldn't take after its copy (rare: the store refused it), said once, plainly
  const il = m.imports && m.imports.last;
  if (m.tpl_refused && GS.tplSaid !== m.tpl_refused) { GS.tplSaid = m.tpl_refused; gsAlert(m.tpl_refused, { title: "We couldn't start your site" }); }
  if (il && il.state === "signin" && GS.impSaid !== il.url + il.message) { GS.impSaid = il.url + il.message; gsAlert(il.message, { title: "Sign in again to finish" }); }
  if (il && il.state === "refused" && GS.impSaid !== il.url + il.message) { GS.impSaid = il.url + il.message; gsAlert(il.message || "Your plan's websites are used up.", { title: "We couldn't add that site" }); }
  const ik = JSON.stringify(m.imports || null);
  if (!$("vNew").hidden && GS.impKey !== ik) { GS.impKey = ik; renderNewPicks(); }      // only when what's allowed changed
  // a newer builder went live while this tab was open (2026-10-24: "users shouldn't know"): save their work,
  // wait for a calm moment, refresh quietly and put them back where they were — no message, no button
  if (m.build && window.GS_BUILD && m.build > window.GS_BUILD) quietUpdate(m.build);
  if (!m.signed_in) {
    // already signed in on bilvo.io (same site): sign in here too, no extra step. While that runs, a quiet
    // "Signing you in…" shows, never the sign-in page (2026-10-23: it flashed before the dashboard)
    const sess = storeSession;
    if (sess && !GS.triedSession) {
      GS.triedSession = true; storeSession = ""; $("signing").hidden = false;
      const r = await api("/api/connect/session", jpost({ session: sess }));
      if (r.d.state === "ok") { await tick(); $("signing").hidden = true; return; }
      $("signing").hidden = true; show("vOut");
      // not on the builder's guest list yet: the shared sign-in still works for them, it just goes on to their bilvo.io account
      if (r.d.state === "not_invited") { location.replace(STORE + (THEN || "/account") + "#s=" + encodeURIComponent(sess)); return; }
      else if (r.d.message) gsAlert(r.d.message);
    } else show("vOut");
    return;
  }
  const r = route();
  { const tl = $("anTpl"); if (tl) tl.hidden = !(m && m.templates); }       // the sidebar's Templates link, once the account is known
  if (r !== "site" && window.Collab && Collab.on) Collab.forget();      // off a site: no live loop or presence left running
  if (THEN && !GS.thenDone) { GS.thenDone = true; location.replace(P + "/go/account?then=" + encodeURIComponent(THEN)); return; }   // a sign-in for a store page
  // onboarding v2 once more for everyone (2026-12-06 "this is the last time"): the server says onb_again until a fresh answer;
  // never on the editor's address (#/site): it waits until they go to the dashboard or reload elsewhere; once finished in this
  // tab (GS.onbDone) a late /api/me answer from before the save cannot bring it back
  const onbDue = ((m.onboard && !m.profile) || (m.onb_again && !GS.onbDone && !sharedRef() && r !== "site")) && r !== "new";
  if (r !== "welcome" && !onbDue && GS.tourLive) { GS.tourLive = false; tourStop(); }   // left the tour: its clip stops
  // a "Use template" link (USE_TPL): the sign-up questions first when they are due, then the Templates page opens its window
  if (USE_TPL.id && USE_TPL.kept) { let o = null; try { o = JSON.parse(localStorage.getItem("gsw_use_tpl") || "null"); } catch (e) {}
    if (!o || o.id !== USE_TPL.id || !(Date.now() - o.at < 30 * 60 * 1000)) USE_TPL.id = ""; }   // used elsewhere, or 30 minutes passed
  if (USE_TPL.id && !m.templates) useTplDone();
  const useNow = !!USE_TPL.id && (r === "dash" || r === "new" || r === "templates");
  // only the first screen this tab shows signed in (or after the welcome questions): an editor, Settings or shared-site start
  // drops it, so it never pops up later over other work (review 2026-12-06)
  if (USE_TPL.id && !USE_TPL.seen) { USE_TPL.seen = true; if (!useNow && r !== "welcome") useTplDone(); }
  if (r === "settings") { show("vSet"); return Settings.show(m); }
  if (useNow && !onbDue && r !== "templates") { go("#/templates"); return; }
  if (r === "templates" && m.templates && !(useNow && onbDue)) { show("vTpl"); return tplPage(m); }
  if (onbDue) { show("vOnb"); return onbShow(m); }   // the sign-up questions, once (and once more for everyone, onb_again)
  if (r === "welcome") { show("vOnb"); return onbShow(m); }          // the onboarding again (test accounts try it here)
  if (r !== "new") GS.recStart = null;                               // "Recommended" is for the first new-site screen only
  // answered but no site yet (it is still being made, or it didn't start): the new-site screen, never an empty builder
  if (m.onboard && m.profile && r === "site" && !(GS.blankAt && Date.now() - GS.blankAt < 3 * 60 * 1000)) { go("#/new"); return; }
  if (m.ws && r === "dash") { show("vDash"); return Dash.show(m); }
  if (!m.ws || r === "new" || m.new_site) {
    // the ways to start are drawn before the page shows (2026-10-25: a refresh showed 2 tabs, then all 4)
    if (GS.impKey !== JSON.stringify(m.imports || null) || !GS.picksDrawn) { GS.impKey = JSON.stringify(m.imports || null); GS.picksDrawn = true; renderNewPicks(); }
    show("vNew"); $("hello").textContent = "Signed in as " + m.email; $("btnKeep").hidden = !m.ws || !!m.onboard;
    const ais = m.ws && m.ws.status && m.ws.status.ais, has = anyAi(ais);
    // no AI connected yet: no AI picker in the box at all (2026-11-10); the connect step comes after "Start building"
    $("pickBig").hidden = true; $("pickSmall").hidden = !has; if (has) renderAiPick();
    $("newFine").textContent = newPickVal("mode") === "blank" ? BOX.blank.fine : newPickVal("mode") === "import" ? IMPORT_FINE
      : buildFine(has);
    // a new site starts empty (2026-10-24: never the previous site's prompt); rotating examples guide what to write
    if (GS.prefilled) { GS.prefilled = false; $("prompt").value = ""; if (window.fitPrompt) fitPrompt(); }
    if (window.createReady) createReady();
    startHints();
    return;
  }
  show("vWs");
  if (!GS.ws || GS.ws.id !== m.ws.id || GS.resetAt !== m.ws.reset_at || GS.site !== m.ws.site) {
    // another site opened (or a new one): fresh chat, and the builder loads that site
    GS.seq = 0; $("msgs").innerHTML = ""; GS.termLoaded = false;
    // the AI's state belongs to the site it was read for (2026-11-22, the owner: "AI is working on another project, then why in
    // another project, I am seeing this?"): "busy" carried over from the last site made the first poll of this one look like a
    // finished turn, and its "Loading the new version · 100%" cover covered a site the AI never touched. A poll still on its
    // way for the last site is dropped (chatGen), never applied here.
    GS.chatGen = (GS.chatGen || 0) + 1; GS.busy = false; GS.queued = 0; GS.nextStep = false; GS.held = 0; GS.turn = null; GS.polling = false;
    // its chat loads as history, never as news (2026-11-16: "whenever I come back to this project, it shows [The AI is
    // done] even if I read that AI message already"): the history's last "done" popped the notice up again on every return
    GS.chatLoaded = false; { const cn = $("chatNote"); if (cn) cn.remove(); }
    // a site that was just started: never an empty screen while the workspace boots (2026-10-22)
    if (GS.pendingFirst) { $("msgs").innerHTML = `<div class="m user pending">${esc(GS.pendingFirst)}</div><div class="m ai pending"><span class="spin"></span> ${/^Import my website:/i.test(GS.pendingFirst) ? importStep() : "Reading your request"}…</div>`; GS.pendingFirst = null; } GS.aiStage = "start"; GS.lastRole = null; GS.resetAt = m.ws.reset_at;
    if (GS.site && GS.site !== m.ws.site) { GS.mode = null; document.body.classList.remove("mode-builder"); placeAcct(); $("canvas").hidden = true; if (window.Editor && Editor.forget) Editor.forget(); }
    GS.site = m.ws.site; GS.siteName = unent(m.ws.site_name) || null;
    claimTab();
    const s = window.Dash && Dash.list && Dash.list.sites.find((x) => x.id === m.ws.site); if (s) GS.siteName = unent(s.name);
  }
  GS.ws = m.ws; GS.st = m.ws.status || {}; GS.stAt = Date.now();
  capsFrom(m.ws);
  renderTop(); renderComposer(); onbBar(); readyCard();
  if (window.Collab) Collab.sync();
  if (window.Figma) Figma.drawUpdate();                         // a site made from Figma: "Update from Figma"                              // live collaboration: only while the site has people on it
  // a site that has its builder opens it before the chat history loads (a refresh showed the full-screen chat first)
  // a site just started here (2026-11-11: "it briefly shows the old chat screen"): the builder with its loading
  // animation from the first moment, until the build's own folder exists (then the usual rule below takes over)
  // it belongs to the site that was started: opening any other site, or the build's folder appearing, ends it
  // (the site is the one started here only once the workspace was reset for it: a late answer about the previous site never counts)
  if (GS.startedAt && !GS.startedSite && (!m.ws.reset_at || m.ws.reset_at * 1000 >= GS.startedAt - 10000)) GS.startedSite = m.ws.site;
  // the request never got going (an error, the AI's limit on the very first step): after 5 minutes idle, the usual screen
  const stuck = GS.startedAt && Date.now() - GS.startedAt > 300000 && !(GS.st.busy || GS.busy);
  if (GS.startedAt && (GS.st.project || stuck || (GS.startedSite && GS.startedSite !== m.ws.site))) { GS.startedAt = 0; GS.startedSite = null; }
  const starting = !!GS.startedAt && !GS.st.handed_over;
  // a website import on its way is the builder's job too (2026-11-22, the owner "On browser refresh, it took me on this screen"):
  // before a refresh the builder stayed open only by GS.startedAt (this tab's memory), so a refresh mid-copy landed on the
  // chat with another progress design. The workspace's own status decides now (builderView), the same before and after a refresh.
  if (builderView(GS.st) || starting) setBuilder(true);
  if (m.ws.running && m.ws.status) await pollChat();
  bar(m);                                                        // again, now that the chat knows if the AI is busy
  // the builder opens as soon as the first page exists (live view under a cover), fully after the handover
  // the builder opens once the build itself starts (the answers are in), not only once the first page exists
  // 2026-11-10: the builder opens the moment a build starts (the line drawing plays on the canvas, the chat sits beside it)
  setBuilder(builderView(GS.st) || !!(GS.startedAt && !GS.st.handed_over));
  // a blank site opens on Layers, not the chat (2026-11-09): once per opening (Editor.home lets go of it)
  if (GS.st.blank && !GS.busy && GS.blankPanel !== m.ws.site && document.body.classList.contains("mode-builder")) { GS.blankPanel = m.ws.site; setPanel("layers"); }
  readyCheck(GS.st);
  if (m.ws.running && m.ws.status && !GS.termLoaded && !m.ws.shared) { GS.termLoaded = true; $("term").src = `${P}/w/${m.ws.id}/term/`; }
}

// ---------------- top of the chat: progress, or the AI sign-in card ----------------
const STEPS = ["brief", "plan", "picked", "photos", "checks", "reviews", "director", "ready"];
// stop this site's build for good, whatever state it is in (2026-10-23: a build stuck on the AI plan's limit had no way out)
// the bar never sits still while the AI works (2026-10-23: review rounds held it at 82% for 20 min): past its step's
// percentage it creeps on with the time spent against the estimate, slower and slower, never past 97% before the handover
function creepPct(st, pct) {
  const est = parseInt(st.estimate, 10), mins = st.started ? (st.now - st.started) / 60 : 0;
  let target = pct;
  if (est && mins && GS.busy) {
    const byTime = 100 * (1 - Math.exp(-1.6 * mins / est));       // ~80% at the estimate, then slowing
    target = Math.min(97, Math.max(pct, pct + (byTime - pct) * 0.6));
  }
  // time alone never carries the bar past the step it is in (2026-10-31: "85% · almost there" at 36 min with the
  // design reviews and the final check still to come)
  const done = new Set(st.done || []);
  if (!done.has("ready")) target = Math.min(target, Math.max(pct, done.has("director") ? 97 : done.has("reviews") ? 90 : done.has("checks") ? 82 : 75));
  return smoothPct(st, target);
}
// what the customer sees moves like a real progress bar (2026-10-24: "stuck for a long time and suddenly jumps
// +20-30%"): never backwards, a finished step's jump is spread over about a minute (at most ~0.4% a second), and while
// nothing finishes it still ticks forward (see below)
const SMOOTH = { key: null, v: 0, t: 0 };
function smoothPct(st, target) {
  const key = (st.project || "") + "|" + (st.since || st.started || ""), now = Date.now() / 1000;   // never reset by a restarted build clock
  if (SMOOTH.key !== key) {
    let saved = null; try { saved = JSON.parse(sessionStorage.getItem("gsw_pct") || "null"); } catch (e) {}
    Object.assign(SMOOTH, { key, v: saved && saved.key === key ? Math.min(saved.v, target + 6) : target, t: now });
  }
  const dt = Math.min(30, Math.max(0, now - SMOOTH.t)); SMOOTH.t = now;
  if (target >= 100) SMOOTH.v = 100;
  else if (target > SMOOTH.v) SMOOTH.v = Math.min(target, SMOOTH.v + Math.max(0.4 * dt, (target - SMOOTH.v) * 0.02 * dt));
  // nothing finished: keep ticking — about 1% every 30 s far from the end, slower and slower near it, so it never
  // stands still and never reaches 99% before the handover (2026-10-24: "stuck at 77% for a long time")
  else if (GS.busy) SMOOTH.v = Math.min(98.9, SMOOTH.v + dt * Math.min(2, Math.max(0.12, (99 - SMOOTH.v) / 11)) / 60);
  try { sessionStorage.setItem("gsw_pct", JSON.stringify({ key, v: SMOOTH.v })); } catch (e) {}
  return Math.floor(SMOOTH.v);
}
window.creepPct = creepPct;
// "Upgrade to a Bilvo design" (2026-10-24: "like a senior designer would design it"): the picture explains it
// first — the site as it is now beside a new design taking shape — then one promise, what's kept, honest timing, one button
function upgradeDialog() {
  return new Promise((done) => {
    const I = (p, sz = 16, sw = 1.6) => `<svg viewBox="0 0 24 24" width="${sz}" height="${sz}" fill="none" stroke="currentColor" stroke-width="${sw}" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${p}</svg>`;
    const SPARK = '<path d="M12 3l1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8z"/><path d="M19 15l.7 1.8 1.8.7-1.8.7-.7 1.8-.7-1.8-1.8-.7 1.8-.7z"/>';
    const page = (GS.ws && (GS.ws.pbase || GS.ws.base)) ? `${GS.ws.pbase || GS.ws.base}/p/site/${window.Editor && Editor.files && Editor.files.clean ? "" : "index.html"}?v=${Date.now()}` : "";
    const w = document.createElement("div"); w.className = "dlg-wrap gsd";
    w.innerHTML = `<div class="ud" role="dialog" aria-modal="true" aria-labelledby="udT">
      <button class="ud-x" data-n aria-label="Close">${I('<path d="M6 6l12 12M18 6 6 18"/>', 16, 1.8)}</button>
      <div class="ud-art" aria-hidden="true">
        <figure class="ud-shot now"><div class="ud-bar"><i></i><i></i><i></i></div><div class="ud-view">${page ? `<iframe src="${esc(page)}" sandbox="allow-scripts" tabindex="-1" scrolling="no" loading="lazy"></iframe>` : ""}</div><figcaption>Now</figcaption></figure>
        <span class="ud-arrow">${I('<path d="M5 12h14M13 6l6 6-6 6"/>', 18, 1.8)}</span>
        <figure class="ud-shot new"><div class="ud-bar"><i></i><i></i><i></i></div><div class="ud-view ud-sk">
          <b class="h1"></b><b class="h2"></b><b class="cta"></b><span class="img"></span><span class="row"><b></b><b></b><b></b></span><em></em></div>
          <figcaption>${I(SPARK, 12, 1.8)}Bilvo design</figcaption></figure>
      </div>
      <div class="ud-body">
        <h3 id="udT">Give your site a professional design <span class="ud-free">Free</span></h3>
        <p class="ud-lead">Bilvo picks the design that fits your business and rebuilds every page in it. Your content comes along.</p>
        <p class="ud-kh">Kept exactly as they are</p>
        <ul class="ud-keep">
          <li>${I('<path d="M5 12.5l4.5 4.5L19 7.5"/>', 14, 2)}Pages, text and photos</li>
          <li>${I('<path d="M5 12.5l4.5 4.5L19 7.5"/>', 14, 2)}CMS and prices</li>
          <li>${I('<path d="M5 12.5l4.5 4.5L19 7.5"/>', 14, 2)}Live site stays online</li>
        </ul>
        <p class="ud-meta"><span>${I('<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>', 14)}About 30 minutes</span><span>${I('<path d="M20 12v8H4v-8M2 7h20v5H2zM12 22V7M12 7H8a2.5 2.5 0 0 1 0-5c3 0 4 5 4 5ZM12 7h4a2.5 2.5 0 0 0 0-5c-3 0-4 5-4 5Z"/>', 14)}No extra payment · counts as 1 website on your plan</span><span>${I('<path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2Z"/>', 14)}Your current design stays in Sites</span></p>
      </div>
      <div class="ud-acts"><button class="btn sm ud-no" data-n>Not now</button><button class="btn ud-go" data-y>${I(SPARK, 15, 1.7)}Upgrade the design</button></div>
    </div>`;
    document.body.appendChild(w);
    // the live thumbnail: the real page at desktop width, scaled into the little frame
    const f = w.querySelector(".ud-view iframe"); if (f) { const fit = () => { const vw = f.parentElement.clientWidth || 200; f.style.transform = `scale(${vw / 1280})`; }; fit(); f.onload = () => { fit(); f.parentElement.classList.add("ready"); }; }
    const prev = document.activeElement;
    const end = (v) => { w.classList.add("out"); setTimeout(() => w.remove(), 160); document.removeEventListener("keydown", key, true); try { prev && prev.focus(); } catch (e) {} done(v); };
    const key = (e) => { if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); end(false); }
      if (e.key === "Tab") { const fs = [...w.querySelectorAll("button")]; const i = fs.indexOf(document.activeElement); if (e.shiftKey && i <= 0) { e.preventDefault(); fs[fs.length - 1].focus(); } else if (!e.shiftKey && i === fs.length - 1) { e.preventDefault(); fs[0].focus(); } } };
    document.addEventListener("keydown", key, true);
    w.querySelectorAll("[data-n]").forEach((b) => b.onclick = () => end(false)); w.querySelector("[data-y]").onclick = () => end(true);
    w.onclick = (e) => { if (e.target === w) end(false); };
    setTimeout(() => w.querySelector("[data-y]").focus(), 30);
  });
}
// a Quick build site → a Bilvo design: same pages, text, photos and CMS, new design (2026-10-23)
async function upgradeDesign() {
  if (GS.upgrading) return;
  if (!(await upgradeDialog())) return;
  GS.upgrading = true; const ub = $("btnUpgrade"); if (ub) ub.disabled = true;
  const r = await api("/api/sites/upgrade", jpost({})); GS.upgrading = false;
  if (!r.ok) return gsAlert(r.d.error === "ai_busy" ? "Your AI is busy with another site. Try again when it's done." : "Couldn't start the upgrade. Please try again.");
  GS.mode = null; tick();
}
async function stopBuild() {
  if (!(await gsConfirm("Your site is only part way built. If you stop now, you can edit what is there, and Bilvo finishes the rest (keeping your changes) when you carry on.",
    { title: "Stop building your site?", yes: "Stop building", no: "Keep building", danger: true, safe: true }))) return;
  await wsApi("build/pause", { method: "POST" }); pollChat(); tick();
}
// Bilvo for Mac (2026-10-28): inside the app, building on this Mac is the default — signed in and not paired, the
// app is handed its link by itself, once per page load. "Build on the server instead" in Settings switches it off for good.
async function macDefault(m) {
  if (GS.macAuto || !m || !m.signed_in || !m.mac || m.mac.paired || m.mac.optout) return;
  if (!(window.bilvoMac && window.webkit && window.webkit.messageHandlers && window.webkit.messageHandlers.bilvo)) return;
  GS.macAuto = true;
  const r = await api("/api/local/pair", { method: "POST" });
  if (!r.ok || !r.d.token) { GS.macAuto = false; return; }
  window.webkit.messageHandlers.bilvo.postMessage({ type: "pair", workspace: r.d.workspace, token: r.d.token, link: r.d.link, env: r.d.env });
}
const upKey = () => "gsw_upx_" + (GS.site || "");
// a stopped build's card, once closed, stays closed for that site until a new build starts (2026-10-27)
const stopKey = () => "gsw_stopx_" + (GS.site || "") + "_" + ((GS.st || {}).started || "");
const stopHidden = () => { try { return !!localStorage.getItem(stopKey()); } catch (e) { return false; } };
const upHidden = () => { try { return !!localStorage.getItem(upKey()); } catch (e) { return false; } };
// The AI plan's usage limit (2026-11-07): a choice in the chat — stop here and edit by hand, or wait for the plan
// to reset (with the time left). Waiting with the page open carries on by itself once the reset time has passed.
const limKey = () => "gsw_lim_" + (GS.site || "") + "_" + (((GS.st || {}).limited || {}).at || "");
const limChoice = () => { try { return localStorage.getItem(limKey()) || ""; } catch (e) { return GS._lim && GS._lim[limKey()] || ""; } };
const limSet = (v) => { GS._lim = GS._lim || {}; GS._lim[limKey()] = v; try { localStorage.setItem(limKey(), v); } catch (e) {} };
function limitReset(st) {
  // the plan's own reset time (the AI tool reports it with its usage), else what its limit message says
  const L = st.limited || {}, u = (((st.usage || {})[st.agent || "claude"]) || {}).windows || {}, txt = String(L.text || "");
  let t = 0; const hitAt = L.at ? (L.at > 1e12 ? L.at : L.at * 1000) : 0;
  // (a reset time from before the limit hit is old usage, never this limit's)
  for (const w of Object.values(u)) if ((w.pct || 0) >= 99 && w.resets) { const x = w.resets > 1e12 ? w.resets : w.resets * 1000; if (x > t && x > hitAt) t = x; }
  if (!t) {
    const m = txt.match(/(?:try again|resets?)\s+in\s+(?:(\d+)\s*(?:hours?|hrs?|h)\b)?[\s,and]*(?:(\d+)\s*(?:minutes?|mins?|m)\b)?/i);
    if (m && (m[1] || m[2])) t = (L.at ? (L.at > 1e12 ? L.at : L.at * 1000) : Date.now()) + ((+m[1] || 0) * 60 + (+m[2] || 0)) * 6e4;
  }
  const clock = t ? "" : ((txt.match(/(?:try again at|resets(?: at)?)\s+(\d{1,2}(?::\d{2})?\s*(?:am|pm)?)/i) || [])[1] || "");
  return { t, clock };
}
function limLive(st) {
  if (!st.limited) return false;
  try { if (limChoice() === "edit") return false; } catch (e) {}
  const L = st.limited, at = L.at ? (L.at > 1e12 ? L.at : L.at * 1000) : 0, { t } = limitReset(st);
  if (t) return Date.now() < t + 60000;
  return !at || Date.now() - at < 24 * 36e5;
}
function limLeft(t) {
  const m = Math.max(0, Math.ceil((t - Date.now()) / 6e4));
  if (m < 1) return "a moment";
  if (m < 60) return m + " min";
  const h = Math.floor(m / 60), r = m % 60;
  return h + (h === 1 ? " hour" : " hours") + (h < 5 && r >= 5 ? " " + r + " min" : "");
}
// Bilvo AI's own limits (2026-11-10: "Why this?" — the generic card said "Your Claude plan reached its usage limit"
// for Bilvo AI's per-build guard). Its own words, and the right next step for each kind of limit.
const BILVO_LIM = /Bilvo AI|Your own monthly AI limit|Your free Bilvo AI/;
function bilvoLimitCard(st) {
  const txt = String((st.limited && st.limited.text) || ""), building = st.project && !st.handed_over;
  const freeBusy = /very busy for new free accounts/i.test(txt);
  const step = /build (step )?reached/i.test(txt), busy = !freeBusy && /very busy|Another Bilvo AI step|couldn.t size/i.test(txt), own = /Your own monthly/i.test(txt);
  const title = freeBusy ? "Free AI is busy today" : step ? "This step used its share of Bilvo AI" : busy ? "Bilvo AI is busy" : own ? "Your monthly AI limit is reached"
    : /free/i.test(txt) ? "Your free Bilvo AI is used up" : /month/i.test(txt) ? "This month's Bilvo AI is used up" : "This week's Bilvo AI is used up";
  const p = step ? "Each AI step has a safety limit, so a long build happens in parts. Continue and Bilvo carries on where it stopped, from what's left of this week."
    : freeBusy ? "Free Bilvo AI for new accounts is busy today. Please try again later, or tomorrow. Paid plans don't wait. Your site is saved, and editing by hand still works."
    : busy ? "Please try again in a little while. Your site is saved." : esc(txt.replace(/\s*You can still.*$/, "")) + " Your site is saved, and editing by hand still works.";
  const go = step || busy ? `<button class="btn sm grad" id="limGo">Continue</button>`
    : own ? `<button class="btn sm grad" data-goset>Change my limit</button>` : `<a class="btn sm grad" href="${esc((GS.me && GS.me.store) || "https://bilvo.io")}/pricing" target="_blank" rel="noopener">Upgrade</a>`;
  return `<div class="prog prog-build prog-limit lim-ask" role="dialog" aria-labelledby="limT"><b id="limT">${esc(title)}</b>
    <p class="lim-p">${p}</p><div class="lim-acts">${building && !st.has_index ? "" : `<button class="btn sm light" id="limEdit">${building ? "Stop the build and edit" : "Edit by hand"}</button>`}${go}</div></div>`;
}
// Bilvo AI credits (2026-11-13): out of credits → one plain offer, one button: add 1,000 credits for $10
function creditsCard(st) {
  const txt = String((st.limited && st.limited.text) || ""), building = st.project && !st.handed_over, free = /free/i.test(txt);
  const buy = !!(GS.cr && GS.cr.can_buy);       // buying top-ups open for this account (live payments); else refill / upgrade only
  const low = /nearly/i.test(txt);                // a few credits are left, but not enough for the next AI step (2026-11-26)
  const paused = /paused for today/i.test(txt);    // free AI shared by one network is used up for today: not "used up" (audit 2026-11-27)
  const today = /used for today/i.test(txt), ended = /free month of Bilvo AI has ended/i.test(txt), domain = /not available for this email domain/i.test(txt);
  const p = today ? esc(txt.replace(/^Your free Bilvo AI credits are used for today(: too few are left today for this step)?\.\s*/i, (m0, few) => few ? "Too few free credits are left today for this step. " : "").replace(/\s*Upgrade for monthly credits:.*$/i, "")) + " Paid plans come with monthly credits."
    : ended ? "Your free month of Bilvo AI has ended. Upgrade to a paid plan for monthly credits and keep building. Your site is saved, and editing by hand still works."
    : domain ? "Free Bilvo AI goes to the first 3 accounts of a company email domain. Upgrade for monthly credits. Your site is saved, and editing by hand still works."
    : paused ? "Free Bilvo AI is paused for today on your network. Your credits are still there: try again tomorrow, or upgrade for monthly credits. Your site is saved, and editing by hand still works."
    : free && low ? "Only a few free credits are left, not enough for this AI step. Upgrade to a paid plan for monthly credits and keep building. Your site is saved, and editing by hand still works."
    : free ? "Your free credits are used up. Upgrade to a paid plan for monthly credits and keep building. Your site is saved."
    : !buy ? "Your credits refill on the 1st. Bigger plans include more credits each month. Your site is saved, and editing by hand still works."
    : /nearly/i.test(txt) ? "Too few credits are left for this step. Add 1,000 credits for $10 to keep going. Your site is saved."
    : "Add 1,000 credits for $10 to keep going, or wait for your credits to refill on the 1st. Your site is saved, and editing by hand still works.";
  return `<div class="prog prog-build prog-limit lim-ask" role="dialog" aria-labelledby="limT"><b id="limT">${today ? (/free month of Bilvo AI ends in/i.test(txt) ? "Your free month is ending" : /too few are left today/i.test(txt) ? "Not enough free credits today" : "Today's free credits are used") : ended ? "Your free month has ended" : domain ? "Free AI isn't available here" : paused ? "Free AI is paused for today" : low ? "Not enough credits for this step" : "You're out of credits"}</b>
    <p class="lim-p">${p}</p><div class="lim-acts">${building && !st.has_index ? "" : `<button class="btn sm light" id="limEdit">${building ? "Stop the build and edit" : "Edit by hand"}</button>`}
    ${free || !buy ? `<a class="btn sm grad" href="${(GS.me && GS.me.store) || "https://bilvo.io"}/pricing" target="_blank" rel="noopener">See plans</a>` : `<button class="btn sm grad" id="limBuy">Add 1,000 credits · $10</button>`}</div></div>`;
}
function limitCard(st) {
  if (/Bilvo AI credits are/i.test(String((st.limited && st.limited.text) || ""))) return creditsCard(st);
  if (BILVO_LIM.test(String((st.limited && st.limited.text) || ""))) return bilvoLimitCard(st);
  const ai = aiName(st.agent), { t, clock } = limitReset(st), building = st.project && !st.handed_over;
  const at = t ? new Date(t).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" }) + (t - Date.now() > 20 * 36e5 ? " " + new Date(t).toLocaleDateString([], { weekday: "short" }) : "") : "";
  const left = t ? limLeft(t) : "";
  if (limChoice() === "wait") {
    // they chose to wait: a calm line, and when the time has passed (page open) Bilvo carries on by itself
    if (t && Date.now() > t + 60000 && !GS.busy && GS._limGo !== limKey()) { GS._limGo = limKey(); setTimeout(() => sendMsg(building ? "Continue building my site from where you stopped." : "continue"), 0); }
    return `<div class="prog prog-build prog-stopped prog-limit"><div class="pb-row"><span class="pb-dot" aria-hidden="true"></span><div class="pb-txt"><b>Waiting for your ${esc(ai)} plan</b>
      <span class="pb-time">${t ? (Date.now() < t ? `Resets in about ${esc(left)} (${esc(at)}). Keep this page open and Bilvo carries on by itself.` : "It has reset. Carrying on…") : `${clock ? "It resets at " + esc(clock) + ". " : ""}When it resets, send "continue".`}</span></div>
      <button class="btn sm light" id="limEdit">${building ? "Stop and edit" : "Edit by hand"}</button></div></div>`;
  }
  return `<div class="prog prog-build prog-limit lim-ask" role="dialog" aria-labelledby="limT"><b id="limT">Your ${esc(ai)} plan reached its usage limit</b>
    <p class="lim-p">${esc(ai)} can't work again until your plan resets${t ? `, in about <b>${esc(left)}</b> (${esc(at)})` : clock ? ` at <b>${esc(clock)}</b>` : ""}. Your site is saved.${building && !st.has_index ? " Nothing is built yet to edit." : ""}</p>
    <div class="lim-acts">${building && !st.has_index ? "" : `<button class="btn sm light" id="limEdit">${building ? "Stop the build and edit" : "Edit by hand meanwhile"}</button>`}
      <button class="btn sm grad" id="limWait">${t ? "Wait " + esc(left) : "Wait for the reset"}</button></div></div>`;
}
async function limEdit() {
  const st = GS.st || {};
  limSet("edit");
  if (st.project && !st.handed_over && !st.paused) await wsApi("build/pause", { method: "POST" });
  if (window.toast) toast(st.handed_over ? "Edit by hand any time. Ask the AI again once your plan resets." : "Build stopped. Edit your site by hand. Send \"continue\" later and Bilvo finishes the rest, keeping your changes.");
  const slot = $("chatProg"); if (slot) slot._h = null;
  pollChat(); tick();
}
function renderTop() {
  crSync();
  const ws = GS.ws, st = GS.st, s = state(ws), top = $("chatTop");
  let html = "";
  GS.build = null;                     // set again below while the first build runs
  if (s.key === "mac") {               // the site is built on the customer's Mac and that Mac isn't connected: never a spinner that waits forever
    // inside the Bilvo app (window.bilvoMac) the box can be started right here; in a browser, the app has to be opened
    const app = !!(window.bilvoMac && window.webkit && window.webkit.messageHandlers && window.webkit.messageHandlers.bilvo);
    const mh = `<div class="prog prog-build prog-stopped"><div class="pb-row"><span class="pb-dot" aria-hidden="true"></span><div class="pb-txt"><b>${app ? "Your Mac workspace is off" : "Your site is on your Mac"}</b>
      <span class="pb-time">${app ? "Start it to keep building. It takes a few seconds." : "Open the Bilvo app on your Mac to keep building. Your published sites stay online."}</span></div>${app
        ? `<button class="btn sm light" id="btnMacGo">Start it</button>` : `<button class="btn sm light" id="btnMacSet">Options</button>`}</div></div>`;
    $("vWs").classList.remove("ws-opening");
    if (top._h !== mh) { top.innerHTML = mh; top._h = mh; const s1 = $("btnMacSet"), s2 = $("btnMacGo");
      if (s1) s1.onclick = () => go("#/settings/mac");
      if (s2) s2.onclick = () => { s2.disabled = true; s2.innerHTML = `<span class="spin"></span> Starting…`; window.webkit.messageHandlers.bilvo.postMessage({ type: "start" }); }; }
    const tu = $("tUpgrade"); if (tu) tu.hidden = true;
    const card = $("aiCard"); if (card) card.remove();
    return;
  }
  if (s.key !== "asleep" && st.tidy_ready && st.signed_in && st.handed_over && !GS.busy)
    html = `<div class="up-strip"><button class="up-go" id="btnTidy"><svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3l1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8z"/></svg><span>Tidy my import with AI</span><em>Phone and tablet versions, switches</em></button></div>`;
  else if (s.key !== "asleep" && st.quick && st.handed_over && st.upgrading)
    html = `<div class="prog"><b>Upgrade on its way</b><span class="prog-note">It starts by itself as soon as your AI is free.</span></div>`;
  // "Get a Bilvo redesign" removed everywhere (2026-11-13: "Let's remove this from everywhere"): no strip, no top-bar button
  else if (false)
    // one slim line, never a block (2026-10-24: "don't block a space permanently"); closed, it lives in the top bar
    html = upHidden() ? "" : `<div class="up-strip"><button class="up-go" id="btnUpgrade"><svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3l1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8z"/></svg><span>Get a Bilvo redesign</span><em>Free</em></button><button class="up-x" id="btnUpX" title="Hide (it stays in the top bar)" aria-label="Hide">✕</button></div>`;
  // the customer never sees a workspace sleep or wake (2026-10-27): while it opens, the site view shows only a quiet
  // loading look (#vWs.ws-opening); only a failed open says anything, and then only "couldn't open your site"
  GS.askWait = s.key === "you" && !!st.project && !st.handed_over;      // the preview cover stops its "building" card too (editor.js)
  const opening = (s.key === "asleep" || s.key === "booting") && !GS.wakeFailed;
  $("vWs").classList.toggle("ws-opening", opening && !$("msgs").children.length);
  if (s.key === "asleep" && GS.wakeFailed) html = `<div class="prog">Couldn't open your site. <button class="btn sm grad" id="btnWake">Try again</button></div>`;
  else if (s.key === "asleep" || s.key === "booting") html = "";
  else if (st.project && !st.handed_over && st.paused && stopHidden()) html = "";      // closed by the customer: the chat note says how to carry on
  else if (st.project && !st.handed_over && st.paused) {
    // a calm card above the message box like the building one (2026-10-27: the wrapped top bar "looked broken")
    html = `<div class="prog prog-build prog-stopped"><div class="pb-row"><span class="pb-dot" aria-hidden="true"></span><div class="pb-txt"><b>Build stopped</b>
      <span class="pb-time">${st.has_index ? "Edit it any time. Bilvo keeps your changes." : "Your site is saved."}</span></div><button class="btn sm light" id="btnResume">Continue building</button><button class="sb-x pb-x" id="btnStopX" title="Hide" aria-label="Hide">×</button></div></div>`;
  } else if (st.limited && (st.project || st.handed_over) && limChoice() !== "edit" && (limChoice() === "wait" || limLive(st))) {
    html = limitCard(st);
  } else if (st.project && !st.handed_over && s.key === "stalled") {
    html = `<div class="prog prog-build prog-stopped"><div class="pb-row"><span class="pb-dot" aria-hidden="true"></span><div class="pb-txt"><b>Your build stopped partway</b>
      <span class="pb-time">Your site is saved.</span></div><button class="btn sm light" id="btnResume">Continue building</button></div></div>`;
  } else if (st.project && !st.handed_over && s.key === "you" && GS.openQ) {
    html = "";                                       // the pinned question above says it, with its own answer box
  } else if (st.project && !st.handed_over && s.key === "you") {
    // the AI asked something and waits (2026-10-27: "Building 5% · 9 min left" under a question was confusing):
    // no running bar or clock, just what to do
    html = `<div class="prog prog-build prog-ask"><div class="pb-row"><span class="pb-dot" aria-hidden="true"></span><b>Bilvo needs your answer</b>
      <button class="linkbtn prog-stop" id="btnStopBuild" title="Stop this build">Stop</button></div><span class="pb-time">Reply to the question above and the build continues.</span></div>`;
  } else if (GS.me && GS.me.auto_import && importing() && !st.signed_in && !["scan", "planned"].includes((st.import || {}).state)) {
    // the import without AI can't be stopped half way: no AI build card, no 11-minute estimate. Its real numbers show in ONE
    // place (noAiCard: the builder's live cover); here only while nothing reports yet, with no fixed time (2026-11-22: "about
    // a minute" here, "a few minutes" on the chat card, real minutes on the cover all at once)
    html = noAiCard() ? "" : `<div class="prog prog-build"><div class="pb-row"><span class="pb-dot" aria-hidden="true"></span><b>Making your site editable</b></div>
      <div class="bar-prog bar-wait"><i style="width:100%"></i></div><span class="pb-time">No AI needed</span></div>`;
  } else if (st.project && !st.handed_over && st.signed_in === false && !st.busy) {
    // nothing runs until an AI is connected (bug 2026-11-09: a moving "Building your site 5%" looked stuck): say what to do
    html = `<div class="prog prog-build prog-ask"><div class="pb-row"><span class="pb-dot" aria-hidden="true"></span><b>Waiting for your AI</b>
      <button class="linkbtn prog-stop" id="btnStopBuild" title="Stop this build">Stop</button></div><span class="pb-time">Connect your AI above and the build starts.</span></div>`;
  } else if (st.project && !st.handed_over) {
    const done = new Set(st.done || []);
    // the bar never goes back for a build (2026-11-01: "why suddenly it went back to below 90%?" — a check that passes and
    // later fails again takes its step back; the highest number already shown stays)
    const raw = creepPct(st, Math.max(st.progress || 0, Math.round(100 * STEPS.filter((k) => done.has(k)).length / STEPS.length), 4));
    const pkey = "gsw_pct_" + (st.site_id || st.project || ""); let seenPct = 0;
    try { seenPct = parseInt(sessionStorage.getItem(pkey) || "0", 10) || 0; } catch (e) {}
    GS.pctSeen = GS.pctSeen || {}; seenPct = Math.max(seenPct, GS.pctSeen[pkey] || 0);
    const pct = Math.min(98, Math.max(raw, seenPct)); GS.pctSeen[pkey] = pct;
    try { sessionStorage.setItem(pkey, String(pct)); } catch (e) {}
    // the estimate counts from the build clock; shown against the real start, it moves by the same few minutes
    const t0 = st.since || st.started, mins = t0 ? Math.max(0, Math.round((st.now - t0) / 60)) : null,
      est = parseInt(st.estimate, 10) + (st.since && st.started && st.started > st.since ? Math.round((st.started - st.since) / 60) : 0);
    // one set of numbers for the chat bar and the cover over the preview (2026-10-25: they disagreed), and the
    // time never contradicts the bar ("just started · 26 min left" at 88%)
    // what is left counts the steps still to come (measured on real builds, 2026-10-31): after the first quality check the
    // design reviews take ~10-25 min, after them the final design check ~5; "almost there" only once that check is done
    const floor = done.has("director") ? 0 : done.has("reviews") ? 5 : done.has("checks") ? 10 : 0;
    const time = mins == null ? "" : done.has("director") ? (mins < 1 ? "Almost there" : `${mins} min in · almost there`)
      : floor && est && mins >= est - floor ? `${mins} min in · about ${floor} min left`
      : est && mins > est + 2 ? `${mins} min in · taking a little longer` : timeLeft(mins, est);
    GS.build = { pct, time, at: Date.now() };
    html = `<div class="prog prog-build"><div class="pb-row"><span class="pb-dot" aria-hidden="true"></span><b>Building your site</b><span class="pb-pct">${pct}%</span>
      <button class="linkbtn prog-stop" id="btnStopBuild" title="Stop this build">Stop</button></div>
      <div class="bar-prog"><i style="width:${pct}%"></i></div><span class="pb-time">${time}</span></div>`;
  }
  // asleep and the customer is looking at this site: wake it by itself (2026-10-23); the button stays only as a
  // fallback if waking fails. Hidden tabs never wake a workspace, and an automatic try happens at most once a minute.
  if (s.key === "asleep" && !GS.wakeFailed && route() === "site" && document.visibilityState === "visible" && Date.now() - (GS.autoWake || 0) > 20000) {
    GS.autoWake = Date.now(); wake(true); return;
  }
  // the build's progress sits just above the message box (2026-10-24), where the eye already is; other notices stay on top
  const prog = /prog-build/.test(html), slot = $("chatProg");
  if (slot) {
    const ph = prog ? html : "";
    if (slot._h !== ph) { slot.innerHTML = ph; slot._h = ph; slot.hidden = !ph; const sb = slot.querySelector("#btnStopBuild"); if (sb) sb.onclick = stopBuild;
      const rb = slot.querySelector("#btnResume"); if (rb) rb.onclick = () => sendMsg("Continue building my site from where you stopped.");
      const le = slot.querySelector("#limEdit"); if (le) le.onclick = limEdit;
      const lw = slot.querySelector("#limWait"); if (lw) lw.onclick = () => { limSet("wait"); slot._h = null; renderTop(); };
      const lg = slot.querySelector("#limGo"); if (lg) lg.onclick = () => sendMsg((GS.st || {}).handed_over ? "continue" : "Continue building my site from where you stopped.");
      const ls = slot.querySelector("[data-goset]"); if (ls) ls.onclick = () => go("#/settings");
      const lb = slot.querySelector("#limBuy"); if (lb) lb.onclick = () => buyPack(lb);
      const rx = slot.querySelector("#btnStopX"); if (rx) rx.onclick = () => { try { localStorage.setItem(stopKey(), "1"); } catch (e) {} slot.innerHTML = ""; slot._h = ""; slot.hidden = true; }; }
    if (prog) html = "";
  }
  if (top._h !== html) {
    top.innerHTML = html; top._h = html; const b = $("btnWake"); if (b) b.onclick = () => wake();
    const sb = $("btnStopBuild"); if (sb) sb.onclick = stopBuild;
    const rb = $("btnResume"); if (rb) rb.onclick = () => sendMsg("Continue building my site from where you stopped.");
    const tb = $("btnTidy"); if (tb) tb.onclick = () => sendMsg("Tidy it with AI");
    const ub = $("btnUpgrade"); if (ub) ub.onclick = upgradeDesign;
    const ux = $("btnUpX"); if (ux) ux.onclick = () => { try { localStorage.setItem(upKey(), "1"); } catch (e) {} top._h = null; renderTop(); };
  }
  // the top-bar sparkle: the same offer, always one click away on a Default AI Build site
  const tu = $("tUpgrade"); if (tu) tu.hidden = true;           // "Get a Bilvo redesign" removed (2026-11-13)
  // the AI sign-in card sits at the top of the conversation until it's done
  let card = $("aiCard");
  if (s.key === "connect") {
    const h = aiCard(st);
    if (!card) { card = document.createElement("div"); card.id = "aiCard"; $("msgs").prepend(card); }
    if (card._h !== h) { card.innerHTML = h; card._h = h; wireAi(); }
  } else if (card) card.remove();
}

// Every AI the customer can build with (2026-10-26). Each is its maker's own tool, signed in on the maker's own page
// with the customer's own plan; `flow` is how that sign-in finishes (ws/wsd.py AIS): paste a code back, type a short code
// on the maker's page, or just approve.
const AI_INFO = {
  claude: { name: "Claude", tool: "Claude Code", maker: "Anthropic", page: "Claude", plan: "Pro or Max plan", flow: "paste", hint: "Builds with your Claude plan" },
  codex: { name: "ChatGPT", tool: "Codex", maker: "OpenAI", page: "OpenAI", plan: "Plus or Pro plan", flow: "code", hint: "Builds with your ChatGPT plan" },
  cursor: { name: "Cursor", tool: "Cursor's agent", maker: "Cursor", page: "Cursor", plan: "Cursor plan", flow: "link", hint: "Builds with your Cursor plan" },
  copilot: { name: "Copilot", tool: "GitHub Copilot", maker: "GitHub", page: "GitHub", plan: "GitHub Copilot plan", flow: "code", hint: "Builds with your GitHub Copilot plan" },
};
const AI_KEYS = Object.keys(AI_INFO);
window.AI_INFO = AI_INFO;
// Cursor and Copilot show as "Soon" until they're tested (2026-10-27); the server says which (GSWEB_NEW_AIS)
const aiSoon = window.aiSoon = (a) => !(a === "cursor" && window.BilvoDesktop && typeof window.BilvoDesktop === "object")      // the Mac app: Cursor is ready (2026-11-19)
  && (GS.me && Array.isArray(GS.me.ai_soon) ? GS.me.ai_soon : ["cursor", "copilot"]).includes(a);
const SOON = '<span class="soon">Soon</span>';
const aiName = (a) => (AI_INFO[a] || AI_INFO.claude).name;
const anyAi = (ais) => !!ais && AI_KEYS.some((a) => ais[a]);
// the web builder (2026-11-19: "In the web version, hide all the options for session connect. Keep only Bilvo AI and
// API key connection option"): every account except one that builds on its own Mac (Bilvo for Mac)
// … and the Bilvo Mac app (2026-11-19 "Allow Cursor"): it uses the same online workspace, but signs in with the
// customer's own Claude, ChatGPT or Cursor plan (bridge.js sets window.BilvoDesktop in the app's windows)
const inMacApp = window.inMacApp = () => !!(window.BilvoDesktop && typeof window.BilvoDesktop === "object");
function webAI() {
  if (inMacApp() || window.BILVO_OSS) return false;   // Bilvo Self-Hosted: sign in with your own AI plan right here
  if (!(GS.me && GS.me.ws && GS.me.ws.local)) return true;
  try { return !!aiSt().signin_off; } catch (e) { return false; }
}
window.webAI = webAI;
// the AI sign-in link comes from the workspace: only a real https page of the AI's maker may become a link
const okLogin = (u) => { try { const x = new URL(u); return x.protocol === "https:" && /(^|\.)(claude\.ai|claude\.com|anthropic\.com|openai\.com|chatgpt\.com|cursor\.com|github\.com)$|^accounts\.google\.com$/i.test(x.hostname); } catch (e) { return false; } };
function aiCard(st) {
  // web builder (2026-11-10): no AI plan sign-in here; an API key, Bilvo AI (paid plans) or the Bilvo Mac app
  if (st.signin_off || webAI()) { GS.keyOpen = true;
    return `<div class="sys wait slim"><h2>Add your AI to start</h2>
      <p>Paste an Anthropic API key and your site starts building. Usage is billed to your key, and you can set a monthly limit in Settings → AI tools.</p>
      <p class="err" id="aiErr" hidden></p>${keyRow()}
      <p class="small dim" style="margin:12px 0 0">No key? Paid plans include Bilvo AI. <a href="${esc((GS.me && GS.me.store) || "https://bilvo.io")}/pricing" target="_blank" rel="noopener">See plans</a></p></div>`; }
  if (st.login_url && !okLogin(st.login_url)) st = { ...st, login_url: "" };
  if (st.login_failed && GS.aiStage !== "start" && Date.now() - (GS.connectAt || 0) > 8000) GS.aiStage = "retry";
  const a = AI_INFO[st.agent] ? st.agent : "claude", I = AI_INFO[a], ai = I.name;
  const tip = `Bilvo runs ${I.tool} (${I.maker}'s builder) for you. You sign in on ${I.page}'s own page with your ${I.plan}. Bilvo never keeps your login, and usage stays on your plan.`;
  const info = `<span class="info" tabindex="0" aria-label="${esc(tip)}">i<span class="tip">${esc(tip)}</span></span>`;
  const link = st.login_url
    ? `<a class="btn grad" id="btnAi" href="${esc(st.login_url)}" target="_blank" rel="noopener">Connect ${ai}</a>`
    : `<button class="btn grad" id="btnAiWait" disabled><span class="spin"></span> Getting ${ai} ready…</button>`;
  const other = AI_KEYS.find((x) => x !== a && st.ais && st.ais[x]);
  const req = other ? `<p class="small dim" style="margin:10px 0 0"><button class="linkbtn" id="aiNotNow" data-ai="${other}" style="padding:0">Not now, keep using ${aiName(other)}</button></p>`
    : GS.ws.prompt ? `<p class="waiting">Waiting to start · <i>${esc(GS.ws.prompt.slice(0, 90))}</i></p>` : "";
  // a short-code sign-in shows its code first, with the maker's page one click away (2026-10-25: opening the page
  // straight away left people there with no idea where the code was)
  if (I.flow === "code" && st.login_code) return `<div class="sys wait slim"><h2>Enter this code ${info}</h2>
      <p>On ${I.page}'s page, sign in and enter this code. This connects by itself.</p>
      <div class="st-code" style="margin:10px 0"><b class="st-codev">${esc(st.login_code)}</b>${st.login_url ? `<a class="btn sm" href="${esc(st.login_url)}" target="_blank" rel="noopener">Open ${I.page}'s page</a>` : ""}</div>
      <p class="st-waitln"><span class="spin"></span> Waiting for you to enter the code…</p></div>`;
  if (GS.aiStage === "start" || GS.aiStage === "retry")
    return `<div class="sys wait slim"><div class="sys-row"><div><h2>${GS.aiStage === "retry" ? "Let's try that again" : "Connect " + ai} ${info}</h2>
      <p>${GS.aiStage === "retry" ? "That code expired. Here's a fresh sign-in." : "Sign in once with your " + ({ copilot: "GitHub" }[a] || ai) + " account, then your site starts building."}</p></div>${link}</div>
      <p class="err" id="aiErr" hidden></p>${req}${a === "claude" ? keyRow() : ""}</div>`;
  if (I.flow === "link") return `<div class="sys wait slim"><h2>Almost there ${info}</h2>
      <p>On ${I.page}'s page, sign in and approve. This connects by itself.</p>
      <p class="st-waitln"><span class="spin"></span> Waiting for ${I.page}…</p>
      ${st.login_url ? `<p class="small"><a href="${esc(st.login_url)}" target="_blank" rel="noopener">Open ${I.page} again</a></p>` : ""}</div>`;
  if (a === "codex") return `<div class="sys wait slim"><h2>Almost there ${info}</h2>
      <p>After you click <b>Continue</b>, ChatGPT's tab shows "can't be reached". Copy that tab's address and paste it here.</p>
      <div class="paste-row"><input id="cbUrl" placeholder="Paste the address here" autocomplete="off" spellcheck="false"><button class="btn grad" id="btnFinish">Finish</button></div>
      <p class="err" id="aiErr" hidden></p>${st.login_url ? `<p class="small"><a href="${esc(st.login_url)}" target="_blank" rel="noopener">Open ChatGPT again</a></p>` : ""}</div>`;
  const how = "On Claude's page click <b>Authorize</b>, then <b>Copy Code</b>, and come back here.";
  return `<div class="sys wait slim"><div class="sys-row"><div><h2>${GS.aiStage === "pasted" ? "Finishing…" : "Almost there"} ${info}</h2>
      <p>${how}</p></div>
      <button class="btn grad" id="btnPaste">Paste code</button></div>
      <p class="err" id="aiErr" hidden></p>
      <p class="small dim" style="margin:10px 0 0">${st.login_url ? `<a href="${esc(st.login_url)}" target="_blank" rel="noopener">Open ${I.page} again</a> · ` : ""}<button class="linkbtn" id="btnTerm2" style="padding:0">Paste in the terminal instead</button></p></div>`;
}
// Claude Code's other sign-in: the customer's own Anthropic API key (Anthropic's hosting rules: a host keeps every sign-in
// method). Billed by Anthropic to the key's owner, never by Bilvo.
const keyRow = () => `<div class="ai-key"><button class="linkbtn" id="aiKeyBtn"${GS.keyOpen ? " hidden" : ""}>Have an Anthropic API key? Use it instead</button>
  <div id="aiKeyRow"${GS.keyOpen ? "" : " hidden"}><p class="small dim">Usage is billed to your key by Anthropic. Bilvo never charges for it or shows the key again.</p>
  <div class="paste-row"><input id="aiKey" type="password" placeholder="sk-ant-…" autocomplete="off" spellcheck="false"><button class="btn sm light" id="aiKeySave">Use key</button></div></div></div>`;
const aiErr = (m) => { const e = $("aiErr"); if (e) { e.textContent = m; e.hidden = false; } };
function wireAi() {
  const b = $("btnAi");
  if (b) b.onclick = () => { setTimeout(() => { GS.aiStage = "approve"; GS.connectAt = Date.now(); GS.st.login_failed = false; renderTop(); }, 50); };
  if (GS.aiStage === "retry" && GS.st.login_failed && !GS.retrying) {   // a used/expired code: ask for a fresh link
    GS.retrying = true; wsApi("connect", { method: "POST" }).finally(() => { GS.retrying = false; });
  }
  const p = $("btnPaste");
  if (p) p.onclick = async () => {
    let text = "";
    try { text = (await navigator.clipboard.readText()).trim(); } catch (e) { return aiErr("Your browser blocked the paste. Use the terminal instead (link below)."); }
    if (!/^[A-Za-z0-9#_\-.~/]{20,400}$/.test(text)) return aiErr("That doesn't look like Claude's code. On Claude's page click Copy Code, then try again.");
    if (!typeIntoTerminal(text, true)) return aiErr("The terminal isn't ready. Wait a moment and try again.");
    GS.aiStage = "pasted"; GS.connectAt = Date.now() - 5000; renderTop();
  };
  const t2 = $("btnTerm2"); if (t2) t2.onclick = () => toggleTerm(true);
  const kb = $("aiKeyBtn"); if (kb) kb.onclick = () => { GS.keyOpen = true; kb.hidden = true; $("aiKeyRow").hidden = false; $("aiKey").focus(); };
  const ks = $("aiKeySave");
  if (ks) ks.onclick = async () => {
    const key = ($("aiKey").value || "").trim();
    if (!/^sk-ant-[A-Za-z0-9_\-]{20,300}$/.test(key)) return aiErr("That doesn't look like an Anthropic API key. It starts with sk-ant-.");
    ks.disabled = true; ks.innerHTML = `<span class="spin"></span>`;
    const r = await wsApi("connect/apikey", jpost({ key }));
    ks.disabled = false; ks.textContent = "Use key";
    if (!r.ok || r.d.error) return aiErr(r.d.error === "rejected" ? "Anthropic didn't accept that key. Check it in your Claude Console." : "Couldn't check the key with Anthropic. Please try again.");
    $("aiKey").value = ""; GS.keyOpen = false; tick();
  };
  const nn = $("aiNotNow"); if (nn) nn.onclick = () => connectAi(nn.dataset.ai);
  const f = $("btnFinish"), cb = $("cbUrl");
  if (cb) cb.onpaste = () => setTimeout(() => f.click(), 50);
  if (f) f.onclick = async () => {
    const url = (cb.value || "").trim();
    if (!/^https?:\/\/(127\.0\.0\.1|localhost):1455\/auth\/callback\?/.test(url)) return aiErr("That's not the right address. Copy the address of the tab that says \"This site can't be reached\".");
    f.disabled = true; f.textContent = "Finishing…";
    const r = await wsApi("callback", jpost({ url }));
    if (r.d.signed_in) { GS.aiStage = "start"; return tick(); }
    GS.aiStage = "start"; renderTop();
    aiErr(r.d.error === "denied" ? "Sign-in was cancelled. Click Connect ChatGPT to try again." : "That sign-in didn't go through (each one works once). Click Connect ChatGPT to try again.");
  };
}
// the Claude code goes straight into Claude Code's own "Paste code here" prompt, as if typed in the terminal
function typeIntoTerminal(text, enter) {
  try {
    const t = $("term").contentWindow.term;
    if (!t) return false;
    t.paste(text);
    if (enter) setTimeout(() => (t.input ? t.input("\r", true) : null), 250);
    return true;
  } catch (e) { return false; }
}
function toggleTerm(open) { $("termDrawer").classList.toggle("open", open); $("termDrawer").setAttribute("aria-hidden", open ? "false" : "true"); }
$("termClose").onclick = () => toggleTerm(false);

// ---------------- chat ----------------
function md(text) {
  // small, safe markdown: paragraphs, lists, **bold**, `code`, links, and "Choices: a | b" → buttons
  const lines = String(text).split("\n");
  let out = "", list = null, para = [];
  const inline = (s) => esc(s).replace(/\*\*(.+?)\*\*/g, "<b>$1</b>").replace(/`([^`]+)`/g, "<code>$1</code>")
    .replace(/\[([^\]]+)\]\((https?:[^)\s]+)\)/g, '<a href="$2" target="_blank" rel="noopener">$1</a>')
    .replace(/(^|[\s(])(https?:\/\/[^\s<)]+)/g, '$1<a href="$2" target="_blank" rel="noopener">$2</a>');
  const close = () => { if (list) { out += `</${list}>`; list = null; } };
  const flush = () => { if (para.length) { out += `<p>${para.map(inline).join("<br>")}</p>`; para = []; } };
  for (const raw of lines) {
    const l = raw.trimEnd();
    const pic = l.match(/^\s*\**Picture\**:\**\s*([a-z0-9-]{1,60})\s*$/i);    // a picture the AI made for its question (imports only)
    if (pic && GS.ws && (GS.st || {}).import) { flush(); close(); out += `<div class="q-pic"><img alt="" loading="lazy" src="${esc(GS.ws.base)}/api/import/shot?n=q-${esc(pic[1].toLowerCase())}"></div>`; continue; }
    const ch = l.match(/^\s*\**Choices:?\**:?\s*(.+)$/i);
    if (ch) {
      flush(); close(); const opts = ch[1].split("|").map((x) => x.trim()).filter(Boolean);
      // colour choices carry their real colours (2026-11-01): "Warm clay and cream [#B5653A #F3E9DC #2A1E17]" → a palette card
      const pal = (o) => { const m = o.match(/^(.*?)\s*[\[(]\s*((?:#[0-9a-f]{3,8}[\s,]*){2,5})[\])]\s*(\(recommended\))?\s*$/i);
        return m ? { label: (m[1] + (m[3] ? " " + m[3] : "")).trim(), cols: m[2].match(/#[0-9a-f]{3,8}/gi) } : null; };
      const pals = opts.map(pal);
      if (pals.filter(Boolean).length >= 2) {
        out += `<div class="choices pals">${opts.map((o, i) => { const p = pals[i];
          if (!p) return `<button class="choice c-pal" data-c="${esc(o)}"><span class="pal pal-none"></span><span class="pal-l">${esc(o)}</span></button>`;
          const rec = /\(recommended\)/i.test(p.label), name = p.label.replace(/\s*\(recommended\)/i, "");
          // a tiny page in these colours: the main colour is the page, the text colour two lines of text, the accent a button
          const [bg, ac, tx] = [p.cols[0], p.cols[1] || p.cols[0], p.cols[2] || p.cols[1] || "#000"];
          return `<button class="choice c-pal" data-c="${esc(name + " (colours " + p.cols.join(", ") + ")")}"><span class="pal" style="--m:${esc(bg)};--a:${esc(ac)};--t:${esc(tx)}"><b class="pl1"></b><b class="pl2"></b><b class="pbtn"></b><span class="pdots">${p.cols.map((c) => `<i style="background:${esc(c)}"></i>`).join("")}</span></span>` +
                 `<span class="pal-l">${esc(name)}${rec ? `<em>Recommended</em>` : ""}</span></button>`; }).join("")}</div>`;
      } else out += `<div class="choices">${opts.map((o) => `<button class="choice" data-c="${esc(o)}">${esc(o.replace(/\s*\(no change\)\s*$/i, ""))}</button>`).join("")}</div>`;
      continue;
    }
    const ul = l.match(/^\s*[-*•]\s+(.*)$/), ol = l.match(/^\s*\d+[.)]\s+(.*)$/);
    if (ul || ol) { flush(); const k = ul ? "ul" : "ol"; if (list !== k) { close(); out += `<${k}>`; list = k; } out += `<li>${inline((ul || ol)[1])}</li>`; continue; }
    if (!l.trim()) { flush(); close(); continue; }
    close(); para.push(l);
  }
  flush(); close();
  return out;
}

let stepBox = null, lastRendered = null;
const CHECK = `<svg viewBox="0 0 24 24" width="12" height="12" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"><path d="M5 14L8.5 17.5L19 6.5" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="1.5"/></svg>`;

// An AI message's questions ("**2. Which pages?** help…" followed by a Choices line) become one tidy answer card
function shapeQuestions(msg) {
  const qs = [];
  msg.querySelectorAll(":scope > .choices").forEach((ch) => {
    // the question is the line before its choices: a plain line, or (when the AI numbers its questions) a list item
    let p = ch.previousElementSibling, list = null, pic = null;
    if (p && p.classList.contains("q-pic")) { pic = p; p = p.previousElementSibling; }
    if (p && (p.tagName === "OL" || p.tagName === "UL") && p.lastElementChild) { list = p; p = p.lastElementChild; }
    const q = document.createElement("div"); q.className = "q";
    let title = "", help = "";
    if (p && (p.tagName === "P" || p.tagName === "LI")) {
      const box = p.querySelector(":scope > p") || p, first = box.firstElementChild;
      if (first && first.tagName === "B" && box.innerHTML.trim().startsWith("<b>")) {
        title = first.innerHTML; first.remove(); help = box.innerHTML.replace(/^(\s|<br>)+/, "");
      } else { title = box.innerHTML; }
      p.remove(); if (list && !list.children.length) list.remove();
    }
    title = title.replace(/^\s*\d+[.)]\s*/, "");
    q.innerHTML = `<div class="q-head"><span class="q-n">${qs.length + 1}</span><div><div class="q-t">${title || "Pick one"}</div>${help ? `<div class="q-h">${help}</div>` : ""}</div></div>`;
    ch.before(q); if (pic) q.appendChild(pic); q.appendChild(ch);
    q.dataset.title = (q.querySelector(".q-t").textContent || "").trim();
    q.querySelectorAll(".choice").forEach((c) => c.insertAdjacentHTML("afterbegin", `<i class="ck">${CHECK}</i>`));
    qs.push(q);
  });
  if (!qs.length) return;
  const card = document.createElement("div"); card.className = "qcard" + (qs.length === 1 ? " single" : "");
  qs[0].before(card); qs.forEach((q) => card.appendChild(q));
  const hurry = /just build it/i.test(msg.textContent);
  if (hurry) [...msg.querySelectorAll(":scope > p")].forEach((p) => { if (/just build it/i.test(p.textContent)) p.remove(); });
  if (qs.length > 1 || hurry) {
    card.insertAdjacentHTML("beforeend", `<div class="q-foot"><span class="q-prog">0 of ${qs.length} answered · the rest: AI decides</span>
      <span class="grow"></span>${hurry ? `<button class="q-skip" data-send="Just build it">Just build it</button>` : ""}
      ${qs.length > 1 ? `<button class="q-send" disabled>Send answers</button>` : ""}</div>`);
  }
  // the short notes after the questions read as small print
  let n = card.nextElementSibling;
  while (n) { if (n.tagName === "P") n.classList.add("fine-note"); n = n.nextElementSibling; }
}

// a request about something picked on the page arrives as "On the index page, the … (in …) ⟫ <their words>": the bubble shows
// their words with a small tag naming what was picked (2026-11-11: "This AI messages looks weird")
function pickedTag(text) {
  const m = /^On the ([\w./-]+?) page, ([\s\S]{1,700}?) ⟫ /.exec(text || ""); if (!m) return null;
  const d = m[2], block = /^the "([^"]{1,60})" block\b/.exec(d), item = /^the (?:image|text) "([^"]{1,90})"/.exec(d),
    sec = /^the (?:"[^"]*" )?section whose heading is "([^"]{1,90})"/.exec(d), anyHead = /whose heading is "([^"]{1,90})"/.exec(d);
  let label = ((block || item || sec || anyHead || [0, "your selection"])[1]).trim();
  if (label.length > 42) label = label.slice(0, 40).trim() + "…";
  return { label: (m[1] === "index" ? "" : m[1] + " · ") + label, body: text.slice(m[0].length) };
}
function answersBubble(text) {
  const pt = pickedTag(text);
  if (pt) return `<div class="bub"><span class="pick-tag" title="${esc(pt.label)}"><svg viewBox="0 0 24 24" width="12" height="12" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 4l7 17 2.5-7.5L21 11z"/></svg>${esc(pt.label)}</span>${esc(pt.body)}</div>`;
  const [head, ...rest] = text.split("\n\n");
  const lines = head.split("\n").filter(Boolean), rows = lines.map((l) => l.match(/^(.+?)\s→\s(.+)$/));
  if (lines.length > 1 && rows.every(Boolean))
    return `<div class="bub answers">${rows.map((m) => `<div><span>${esc(m[1])}</span><b>${esc(m[2])}</b></div>`).join("")}${rest.length ? `<p class="note">${esc(rest.join("\n\n"))}</p>` : ""}</div>`;
  return `<div class="bub">${esc(text)}</div>`;
}

// While the AI works, its in-between notes ("Writing your pricing section…") fold into the progress line;
// only its last word in a turn, or a question, stays as a full message.
let provisional = null;
const rawData = (t) => { t = String(t || "").trim(); if (!/^[{[]/.test(t)) return false; try { JSON.parse(t); return true; } catch (x) { return (t.match(/":/g) || []).length >= 3; } };
const plainNote = (t) => String(t).replace(/\*\*/g, "").replace(/[✅✨👋]\s*/gu, "").replace(/\s+/g, " ").trim();
function demote() {
  const el = provisional; provisional = null;
  if (!el || !el.isConnected) return;
  const note = plainNote(el.dataset.text || "");
  const prev = el.previousElementSibling;
  if (prev && prev.classList.contains("steps")) stepBox = prev;
  else { stepBox = document.createElement("details"); stepBox.className = "m steps";
    stepBox.innerHTML = `<summary><span class="st-ic"><span class="spin"></span></span><span class="lbl"></span><span class="chev"></span></summary><ul></ul>`; el.before(stepBox); }
  if (note) { stepBox.querySelector("ul").insertAdjacentHTML("beforeend", `<li class="note">${esc(note.slice(0, 160))}</li>`); stepBox.querySelector(".lbl").textContent = note.slice(0, 80); }
  el.remove(); lastRendered = "step";
  if (note) { GS.step = note.replace(/^Step \d+ of \d+\s*[·:-]\s*/i, "").slice(0, 80); coverStep(); }
}
// the cover over the preview while the AI changes the site: what is being built, how far along, the step now
// and the time so far. Progress comes from the steps the AI reports ("Step 2 of 7" when it says so), never faked
// past 95% before it's done.
// The AI's tools don't run in a tidy order (checks can run mid-build, planning again after writing), so the card
// shows six stages that only move forward, each a fixed share of the bar, instead of whatever ran last.
const PHASES = ["Reading your request", "Planning the changes", "Building it", "Checking the quality", "Final design review", "Finishing up"];
const PHASE_OF = { "Noting your request": 0, "Making your changes": 0, "Reading your brief": 0, "Reading your answers": 0, "Reading files": 0,
  "Planning the design": 1, "Choosing your design": 1, "Loading your design system": 1,
  "Writing your page": 2, "Styling the design": 2, "Adding the interactions": 2, "Saving your content": 2, "Drawing the graphics": 2,
  "Writing files": 2, "Choosing photos": 2, "Updating your content": 2,
  "Running quality checks": 3, "Working on several parts at once": 3, "Design Director review": 4, "Preparing your site": 5, "Finishing your site": 5 };
const PHASE_PCT = [4, 14, 30, 66, 84, 94];
// real progress (2026-11-10: "make sure the estimated time/progress is realtime and real"): the time is the real time
// since the AI started, counted every second; "left" compares it with how long this kind of change really took on this
// workspace (its last ones, measured by the workspace: status.turn_est) — before there are two, with what changes like it
// take across Bilvo (measured 2026-11-10: a change ~1-2 min, a section redesign ~3 min). The bar follows that time and
// never drops below the stage the AI has really reached.
const TURN_DEF = { change: 110, section: 260, page: 600, site: 1200 };     // seconds, before this workspace has its own measures
function turnEst(kind) { const m = GS.st && GS.st.turn_est, v = m && m[kind]; return v > 15 ? v : TURN_DEF[kind] || 150; }
function turnLive(T) {
  const real = GS.st && GS.st.now > 1e9, now = real ? GS.st.now + (Date.now() - (GS.stAt || Date.now())) / 1000 : Date.now() / 1000;
  const start = (GS.st && GS.st.turn_t0) || T.start || now;
  const el = Math.max(0, now - start), est = turnEst(T.kind), f = el / est;
  const tp = f <= 1 ? 4 + 88 * f : 92 + 5 * (1 - Math.exp(-(f - 1) * 1.5));
  T.pct = Math.round(Math.min(97, Math.max(T.pct || 4, PHASE_PCT[T.phase] || 4, tp)));
  const left = est - el, mm = Math.floor(el / 60), ss = Math.floor(el % 60);
  const ago = el < 5 ? "Just started" : mm ? `${mm} min ${String(ss).padStart(2, "0")} s` : `${ss} s`;
  const lt = f > 1.3 ? "taking longer than usual" : left < 40 ? "almost done" : left < 90 ? "about a minute left" : `about ${Math.round(left / 60)} min left`;
  return { pct: T.pct, el, ago, left: lt, time: ago + " · " + lt };
}
window.turnLive = turnLive;
// the first build's step line follows the build's stage, not the last tool it ran (2026-10-31: "Choosing photos"
// at 97%, when the final check was swapping one hero photo): late fix rounds re-run photo and check tools
function stageLabel(t) {
  const st = GS.st, done = new Set((st && st.project && !st.handed_over && st.done) || []), ph = PHASE_OF[t];
  if (done.has("reviews") && (ph == null || ph <= 3)) return "Final design check";
  if (done.has("checks") && (ph == null || ph <= 3) && t !== "Working") return "Design reviews";
  return t;
}
// how big a change is, from what was asked (the same rules as the workspace's turn_kind in wsd.py, which records how long each
// kind really took): 2026-11-12 "For bigger redesign or section creation, we need to fix our estimated time. It always
// shows 2 mins" — the builder's own Redesign button ("redesign this section …", no quoted name) and the empty "build a
// section here" box were read as small changes, and whole-site work had no size at all
const SITE_RX = /\b(?:redesign|restyle|rewrite|rebuild|translate|check)\b[^.]{0,60}?\b(?:every|each|all(?: the| my)?) (?:pages?|sections?)\b|\bwhole (?:site|website)\b|\bentire (?:site|website|page)\b|\b(?:redesign|restyle|rebrand|rebuild) (?:the |my |this )?(?:whole |entire )?(?:site|website)\b|\bBuild the pages that aren't built yet\b/i;
function newTurn(e) {
  const t = String(e.text || "");
  let m, kind = "change", title = "Making your changes";
  if (SITE_RX.test(t)) { kind = "site"; title = /\bBuild the pages\b/i.test(t) ? "Building your pages" : "Updating your whole site"; }
  else if ((m = t.match(/new page called "([^"]+)"/i)) || (m = t.match(/\b(?:add|create|make|build) (?:a |an |the )?(?:new )?((?:(?!\b(?:on|every|each|all|this|that|to|in|of|for)\b)[\w &'-]){2,30}?) page\b/i)) || (m = t.match(/^Build (.{2,40}?) next \(/i)))
    { kind = "page"; title = `Building your ${m[1].trim().replace(/^./, (c) => c.toUpperCase())} page`; }
  else if ((m = t.match(/redesign this "([^"]+)" section/i))) { kind = "section"; title = `Redesigning ${m[1]}`; }
  else if (/\bempty section data-gs-section\b|\b(new|add|another) [\w -]{0,20}section\b/i.test(t)) { kind = "section"; title = "Building a new section"; }
  else if (/\bredesign\b|\bnew layout\b/i.test(t)) { kind = "section"; title = "Redesigning a section"; }
  GS.turn = { start: e.t || Date.now() / 1000, kind, title, pct: 4, phase: 0, est: kind === "site" ? 20 : kind === "page" ? 12 : kind === "section" ? 6 : 4 };
}
function turnStep(text, isNote) {
  const T = GS.turn; if (!T || isNote) return;
  const ph = PHASE_OF[text];
  if (ph != null && ph > T.phase) { T.phase = ph; T.pct = Math.max(T.pct, PHASE_PCT[ph]); }
}
// what the long checking stages really do, one line at a time, so the wait reads as care rather than delay
const WHY = {
  3: ["Reading every heading and paragraph so lines are a comfortable length", "Making sure all text is easy to read on its background",
      "Measuring the spacing between sections so the page breathes evenly", "Opening it on a phone screen so nothing overlaps or spills",
      "Checking every photo is sharp, bright and fits its frame", "Fixing what it finds before you see it"],
  4: ["A second AI looks it over the way a senior designer would", "Making sure it feels like one design with the rest of your site",
      "Polishing the small details: alignment, rhythm, last words on a line"],
};
// while a website import is being copied or set up, the first steps say what is really happening (2026-10-27)
// (function declarations: hoisted, so the early "pending" line can use them before this point runs)
function importStep() { return "We are checking and planning the import for this website"; }
function importing() { const im = (GS.st || {}).import; return !!(im && im.state !== "failed" && !(GS.st || {}).handed_over); }
// the site view the workspace's status asks for, whoever looks (a refresh, another tab): the builder once the site is built or
// being built — an AI build (project), a finished site, or an import on its way (looking, planned, copying), whose progress
// shows on the builder's live cover. Only a failed import (its card says why) and a new empty site stay on the chat.
function builderView(st) { st = st || {}; const im = st.import; return !!(st.handed_over || st.project || (im && im.state !== "failed")); }
window.builderView = builderView;
const phaseLabel = (T) => T.phase <= 1 && importing() ? importStep() : T.phase === 2 && T.kind === "page" ? "Building the page" : T.phase === 2 && T.kind === "section" ? "Building the section" : PHASES[T.phase];
// a long job's real numbers (2026-11-20 "When pages are importing, we should live update of how many are left and
// actual time"): whoever runs it (the builder or the AI), the workspace reports pages done of total, the page now, and the
// time left from the real pace so far (status.work, ws/gswork.py). Never a guessed percentage: no total yet → "Finding pages…"
const fmtDur = (s) => { s = Math.max(0, Math.round(s)); const m = Math.floor(s / 60); return m ? `${m} min ${String(s % 60).padStart(2, "0")} s` : `${s} s`; };
// a page's address as people say it (2026-11-22, the owner "Looking bad": the card read "Now: /"): "/" → Home, "/team/anna" →
// "Team › Anna"; anything that isn't a site path (a file name, a label) stays as it is
function pageWord(p) {
  const s = String(p || "").trim();
  if (!s || s === "/" || /^\/?index(\.html?)?$/i.test(s)) return "Home";
  if (!s.startsWith("/")) return s;
  return s.replace(/[?#].*$/, "").replace(/\.html?$/i, "").split("/").filter(Boolean).map((x) => { let d = x; try { d = decodeURIComponent(x); } catch (e) {} d = d.replace(/[-_]+/g, " ").trim(); return d.charAt(0).toUpperCase() + d.slice(1); }).join(" › ") || "Home";
}
window.pageWord = pageWord;
function workCard(W, now) {
  const el = Math.max(0, now - (W.t0 || now)), known = W.total > 0;
  const left = W.left == null ? null : Math.max(0, W.left - Math.max(0, now - (W.at || now)));
  const pct = known ? Math.max(1, Math.min(99, Math.round(100 * (W.frac || 0)))) : 0;
  const lt = !known ? "" : left == null ? "working out time left" : left < 45 ? "under a minute left" : left < 90 ? "about a minute left" : `about ${Math.round(left / 60)} min left`;
  const head = known ? `${W.stage || W.label} · ${W.done} of ${W.total}` : "Finding pages…";
  return `<p class="eyebrow">${esc(W.label || "Working")} · live</p><h3 class="work-h">${esc(head)}</h3>
    <div class="bar-prog${known ? "" : " bar-wait"}"><i style="width:${known ? pct : 100}%"></i></div>
    <div class="live-meta"><span><span class="spin"></span><b id="busyStep">${esc(W.current ? "Now: " + pageWord(W.current) : known ? W.stage : "Looking through your site")}</b></span><span>${known ? pct + "% · " : ""}${lt && lt !== "working out time left" ? lt : fmtDur(el)}</span></div>
    ${window.Collab && Collab.readOnly ? "" : `<div class="live-acts"><button type="button" class="live-stop" data-livestop title="Stop. What's done so far stays">Stop</button></div>`}`;
}
window.workCard = workCard;
// what runs without the AI (2026-11-22, the owner "The progress bar is stuck at 5% always"): an import copying its pages, the
// builder making them editable. ONE card for both progress screens (the change cover here and the live-build cover in
// editor.js), from the workspace's real numbers (st.work / st.auto), so neither ever shows a fixed 5% with AI build steps.
// → {html, step} or null when nothing of the kind runs.
function noAiCard(now) {
  const st = GS.st || {};
  now = now || (st.now > 1e9 ? st.now + (Date.now() - (GS.stAt || Date.now())) / 1000 : Date.now() / 1000);
  const W = st.work;
  if (W) return { html: workCard(W, now), step: W.current || "" };
  const A = st.auto;
  if (A) {
    const n = A.n || 1, pg = `${n} page${n === 1 ? "" : "s"}`;
    let pct, step, est, left;
    if (A.stage === "copy") {
      const tot = A.total || 0, dn = Math.min(A.done || 0, tot);
      pct = tot ? Math.round(5 + 50 * (dn + Math.min(A.cleaned || 0, tot)) / (2 * tot)) : 5;
      step = tot ? `Copying ${Math.max(1, dn)} of ${tot}` : "Finding the pages";
      est = Math.max(2, Math.ceil(n * 1.4)) + Math.max(1, Math.ceil(n * 1.2)); left = null;
    } else {
      const el = Math.max(0, now - (A.tidy_at || now)), need = 60 + 60 * n;          // about a minute a page, plus setting up
      pct = Math.round((A.more ? 58 : 10) + Math.min(A.more ? 37 : 85, (A.more ? 37 : 85) * el / need));
      step = A.more ? "Making the new pages editable" : "Making your homepage editable";
      left = Math.max(0, Math.ceil((need - el) / 60)); est = null;
    }
    const mins = Math.max(0, Math.floor((now - (A.t || now)) / 60));
    const time = (mins < 1 ? "Just started" : `${mins} min in`) + (left == null ? ` · usually ${est} min for ${pg}` : left > 1 ? ` · about ${left} min left` : left === 1 ? " · about a minute left" : " · taking a little longer");
    const nstep = A.more ? (A.stage === "copy" ? 1 : 2) : 1, of = A.more ? 2 : 1;
    const html = `<p class="eyebrow">Bringing in your pages · no AI needed</p><h3>${esc(A.more ? `Bringing in ${pg}` : "Setting up your import")}</h3><div class="bar-prog"><i style="width:${Math.min(95, pct)}%"></i></div>
      <div class="live-meta"><span><span class="spin"></span><b id="busyStep">${esc(step)}</b><em>Step ${nstep} of ${of}</em></span><span>${Math.min(95, pct)}% · ${time}</span></div>
      <p class="live-why" id="busyWhy"><span>You can keep this tab open or close it: it keeps going.</span></p>`;
    return { html, step };
  }
  // the plan is shown and waits for the customer's "Import homepage" (in the chat): nothing runs, so no spinner or bar
  if (importing() && !st.project && (st.import || {}).state === "planned") return { html: `<p class="eyebrow">Importing your site</p><h3 class="work-h">Your import plan is ready</h3><div class="live-meta"><span><b>Check it in the chat, then choose Import homepage</b></span><span></span></div>`, step: "plan" };
  // an import that hasn't started copying yet (looking at the site, waiting for "Import"): its own words, no build steps
  if (importing() && !st.project) return { html: `<p class="eyebrow">Importing your site · live</p><h3 class="work-h">Looking through your site</h3><div class="bar-prog bar-wait"><i style="width:100%"></i></div><div class="live-meta"><span><span class="spin"></span><b>Finding your pages</b></span><span></span></div>`, step: "find" };
  return null;
}
window.noAiCard = noAiCard;
function coverStep() {
  const box = document.querySelector("#busyCover > div"); if (!box) return;
  let T = GS.turn || { title: "Making your changes", pct: 4, phase: 0, est: 4 };
  // the first build is still running (an answer mid-build is not a separate change): show the build's own numbers
  const B = GS.st && GS.st.project && !GS.st.handed_over && GS.build && Date.now() - GS.build.at < 10000 ? GS.build : null;
  if (B) T = { ...T, title: "Building your site", pct: B.pct };
  const real = GS.st && GS.st.now > 1e9, now = real ? GS.st.now + (Date.now() - (GS.stAt || Date.now())) / 1000 : Date.now() / 1000;   // the workspace's clock
  // the builder itself is bringing pages in / making them editable (no AI): its own two steps and real numbers
  // (2026-11-08: "stuck in 4% for a long time" during "Bring in the next 5 pages")
  const nh = !B && noAiCard(now);
  if (nh) { if (box._h !== nh.html) { box.innerHTML = nh.html; box._h = nh.html; box._step = nh.step; } return; }

  const mins = T.start ? Math.max(0, Math.floor((now - T.start) / 60)) : 0;
  const lines = WHY[T.phase], why = lines ? lines[Math.floor(now / 6) % lines.length] : "";   // a new line every 6 seconds
  const time = B ? B.time : turnLive(T).time;
  // past what this kind of change usually takes, a percentage would only be a guess sitting near full: the bar turns into a
  // "still working" sweep and the time is shown as it really is (2026-11-20: "97% · 15 min … tells him nothing")
  const over = !B && T.start && (now - ((GS.st && GS.st.turn_t0) || T.start)) > turnEst(T.kind) * 1.3;
  const html = `<p class="eyebrow">${B ? "Live preview · not ready yet" : "Updating your site"}</p><h3>${esc(T.title)}</h3><div class="bar-prog${over ? " bar-wait" : ""}"><i style="width:${over ? 100 : T.pct}%"></i></div>
    <div class="live-meta"><span><span class="spin"></span><b id="busyStep">${esc(B ? (GS.step || "Working on your site").replace(/…$/, "") : phaseLabel(T))}</b>${B ? "" : `<em>Step ${T.phase + 1} of 6</em>`}</span><span>${over ? "" : T.pct + "%"}${time ? (over ? "" : " · ") + time : ""}</span></div>${why ? `<p class="live-why" id="busyWhy"><svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 14L8.5 17.5L19 6.5" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="1.5"/></svg><span>${esc(why)}</span></p>` : ""}
    ${window.Collab && Collab.readOnly ? "" : `<div class="live-acts"><button type="button" class="live-stop" data-livestop title="Stop the AI. What it changed so far stays and can be undone">Stop</button></div>`}`;
  if (box._h !== html) {
    const changed = (box._step || "") !== phaseLabel(T);
    box.innerHTML = html; box._h = html; box._step = phaseLabel(T);
    if (changed) { const b = $("busyStep"); b.classList.remove("in"); void b.offsetWidth; b.classList.add("in"); }
    if (why && box._why !== why) { const w = $("busyWhy"); w.classList.add("in"); }
    box._why = why;
  }
}
window.coverStep = coverStep;
// the AI answered or asked something while Chat wasn't on screen (2026-10-25: a reviews build "was gone" — it had
// asked a question behind the Pages panel): a dot on the Chat tab and a notice with Open chat
let lastAiText = "";
const chatHidden = () => { const m = $("msgs"); return !m || m.hidden || (agentRight() ? false : document.body.classList.contains("chat-folded")) || document.body.classList.contains("cms-open") || !!document.querySelector("#setWin, #drawer:not([hidden])"); };
// Home button alert (2026-10-25: "when I am on another page and AI is running or done, show an alert on the home
// menu with a nice tooltip"): while the chat is covered, a dot on Home says the AI is working (blue, pulsing), is done
// (green) or has a question (amber); hovering shows what, and a finish shows it by itself for a few seconds
let homeDone = null;
function homeAlert() {
  const btn = $("tHome"); if (!btn) return;
  // the chat lives in the right panel now (AI Agent tab, which gets its own unread mark): no dot or "The AI is done" bubble on
  // the Layer button any more (2026-11-13: "This should not show here anymore since chatbox is not here anymore")
  { const d0 = btn.querySelector(".home-dot"); if (d0) d0.remove(); btn.classList.remove("has-alert"); btn._tip = null; hideHomeTip(); return; }
  if (!document.body.classList.contains("mode-builder")) { const d0 = btn.querySelector(".home-dot"); if (d0) d0.remove(); btn.classList.remove("has-alert"); hideHomeTip(); return; }
  const hidden = chatHidden();
  if (!hidden) homeDone = null;
  const T = GS.turn, state = hidden && homeDone ? homeDone.kind : hidden && GS.busy ? "busy" : "";
  let dot = btn.querySelector(".home-dot");
  if (!state) { if (dot) dot.remove(); btn.classList.remove("has-alert"); hideHomeTip(); return; }
  if (!dot) { dot = document.createElement("span"); dot.className = "home-dot"; dot.setAttribute("aria-hidden", "true"); btn.appendChild(dot); }
  dot.className = "home-dot " + state; btn.classList.add("has-alert");
  const pct = T ? Math.round(Math.min(97, T.pct || 0)) : 0;
  btn._tip = state === "busy" ? { kind: "busy", h: (T && T.title) || "The AI is working on your site", p: T ? `${PHASES[T.phase] || "Working"} · ${pct}%` : "You can keep editing here", pct }
    : { kind: state, h: state === "ask" ? "The AI has a question for you" : "The AI is done", p: homeDone.text };
  btn.setAttribute("aria-label", "Home. " + btn._tip.h);
  const tip = $("homeTip"); if (tip && !tip.hidden) showHomeTip(false);
}
function showHomeTip(auto) {
  const btn = $("tHome"), t = btn && btn._tip; if (!t) return;
  let tip = $("homeTip"); if (!tip) { tip = document.createElement("div"); tip.id = "homeTip"; tip.className = "home-tip"; tip.setAttribute("role", "status"); document.body.appendChild(tip); }
  tip.className = "home-tip " + t.kind;
  tip.innerHTML = `<span class="home-tip-dot"></span><div><b>${esc(t.h)}</b><span>${esc(t.p || "")}</span>${t.kind === "busy" ? `<i class="home-tip-bar"><i style="width:${t.pct || 4}%"></i></i>` : `<em>Click Home to see it</em>`}</div>`;
  const r = btn.getBoundingClientRect(); tip.style.top = Math.max(8, r.top + r.height / 2) + "px"; tip.style.left = r.right + 10 + "px";
  tip.hidden = false; requestAnimationFrame(() => tip.classList.add("in"));
  if (auto) { clearTimeout(tip._t); tip._t = setTimeout(hideHomeTip, 5000); }      // a refresh of its text never cancels the auto-hide
}
function hideHomeTip() { const tip = $("homeTip"); if (tip) { tip.classList.remove("in"); tip.hidden = true; } }
if ($("tHome")) { $("tHome").addEventListener("mouseenter", () => { if ($("tHome")._tip && $("tHome").classList.contains("has-alert")) showHomeTip(false); }); $("tHome").addEventListener("mouseleave", hideHomeTip); $("tHome").addEventListener("click", () => { hideHomeTip(); setTimeout(homeAlert, 80); }); }   // the alert clears once the chat really shows
// another site opened: the last site's "done" never shows on the next one
window.resetHomeAlert = () => { homeDone = null; lastAiText = ""; GS.openQ = null; renderAsk(); hideHomeTip(); homeAlert(); };
setInterval(homeAlert, 1500);
function chatNotice() {
  if (!GS.chatLoaded || !chatHidden() || !lastAiText) return;
  const q = /\?\s*$/.test(lastAiText.trim()) || /\b(please send|could you|can you|which|let me know|tell me)\b/i.test(lastAiText);
  homeDone = { kind: q ? "ask" : "done", text: lastAiText.replace(/[*_#`>]/g, "").split("\n")[0].slice(0, 110) }; homeAlert(); showHomeTip(true);
  const tab = chatTab(); if (tab) tab.classList.add("unread");
  const old = $("chatNote"); if (old) old.remove();
  const n = document.createElement("div"); n.id = "chatNote"; n.className = "chatnote" + (q ? " ask" : ""); n.setAttribute("role", "status");
  n.innerHTML = `<span class="chatnote-dot"></span><div><b>${q ? "The AI has a question for you" : "The AI is done"}</b><span>${esc(lastAiText.replace(/[*_#`>]/g, "").slice(0, 120))}${lastAiText.length > 120 ? "…" : ""}</span></div>
    <button type="button" class="btn sm light" data-open>Open chat</button><button type="button" class="chatnote-x" data-x aria-label="Dismiss">×</button>`;
  document.body.appendChild(n); requestAnimationFrame(() => n.classList.add("in"));
  const go = () => {
    n.remove();
    const sw = $("setWin"); if (sw && sw._close) sw._close(); else if (sw) sw.querySelector(".sw-x, [data-close]")?.click();
    if (document.body.classList.contains("cms-open") && window.CMS) CMS.close();
    if (!$("drawer").hidden) $("drawerClose").click();
    document.body.classList.remove("chat-folded"); if ($("chatOpen")) $("chatOpen").hidden = true;
    setPanel("chat"); const box = $("msgs"); if (box) box.scrollTo({ top: box.scrollHeight, behavior: "smooth" });
    const inp = $("input"); if (inp && q) inp.focus();
  };
  n.querySelector("[data-open]").onclick = go; n.querySelector("[data-x]").onclick = () => n.remove();
  if (!q) setTimeout(() => n.remove(), 12000);
}
// the AI's open question, pinned right above the progress bar with its own answer box (2026-10-27: "show them on top
// of the progress bar and allow to answer from there"); it goes once the customer answers, here or in the chat
function renderAsk() {
  const slot = $("chatProg"); if (!slot) return;
  let pin = $("askPin");
  const Q = GS.openQ && GS.openQ.el && GS.openQ.el.isConnected ? GS.openQ : null;
  if (!Q) { if (pin) pin.remove(); return; }
  if (!pin) { pin = document.createElement("div"); pin.id = "askPin"; pin.className = "askpin"; pin.setAttribute("role", "status"); slot.before(pin); }
  const key = Q.text; if (pin._k === key) return; pin._k = key;
  const wire = () => { const x = pin.querySelector(".ap-x"); if (x) x.onclick = () => { GS.openQ = null; renderAsk(); needsWatch(); }; };
  setTimeout(wire, 0);
  if (Q.cards) {         // questions with choices: answered in their card in the chat
    pin.innerHTML = `<div class="ap-head"><span class="ap-dot"></span><b>Bilvo has ${Q.cards === 1 ? "a question" : Q.cards + " questions"} for you</b><button type="button" class="ap-x" aria-label="Hide" title="Hide">×</button></div>${GS.st && GS.st.project && !GS.st.handed_over ? `<p class="ap-note">Bilvo keeps building meanwhile and adds your answers when you send them.</p>` : ""}
      <button type="button" class="btn sm grad ap-go">Answer</button>`;
    pin.querySelector(".ap-go").onclick = () => { const c = Q.el.querySelector(".qcard"); (c || Q.el).scrollIntoView({ block: "center", behavior: "smooth" }); };
    setTimeout(() => { try { needsWatch(); } catch (e) {} }, 60);    // hidden while the questions are on screen
    return;
  }
  const lines = String(Q.text).replace(/[*_#`>]/g, "").split("\n").map((x) => x.trim()).filter(Boolean);
  const q = [...lines].reverse().find((x) => /\?$/.test(x)) || lines[lines.length - 1] || "";
  pin.innerHTML = `<div class="ap-head"><span class="ap-dot"></span><span class="ap-chip">Bilvo asks</span><button type="button" class="ap-x" aria-label="Hide" title="Hide">×</button></div><p class="ap-q">${esc(q.slice(0, 280))}</p>${GS.st && GS.st.project && !GS.st.handed_over ? `<p class="ap-note">Bilvo keeps building meanwhile and adds your answer when you send it.</p>` : ""}
    <div class="ap-form"><input class="ap-in" type="text" maxlength="2000" placeholder="Type your answer…" aria-label="Your answer"><button class="btn sm grad" type="button">Send</button></div>`;
  const inp = pin.querySelector("input"), btn = pin.querySelector(".ap-form button");      // a div, not a form: the chat panel sits in one
  // the answer says which question it answers: an AI that reads it after its current step still knows what it's for
  const go = async () => { const v = inp.value.trim(); if (!v) return inp.focus(); btn.disabled = true; try { await sendMsg(q ? `${q} → ${v}` : v); } finally { btn.disabled = false; } };
  btn.onclick = go; inp.onkeydown = (ev) => { if (ev.key === "Enter" && !ev.isComposing) { ev.preventDefault(); ev.stopPropagation(); go(); } };
  if (!document.activeElement || document.activeElement === document.body) setTimeout(() => { if (document.activeElement === document.body) inp.focus({ preventScroll: true }); }, 50);
}
function addEvent(e) {
  const box = $("msgs");
  if (e.role === "ai" && e.text && !rawData(e.text)) lastAiText = String(e.text);
  if (e.role === "user") { lastAiText = ""; if (GS.openQ) { GS.openQ = null; renderAsk(); } }
  if (e.role === "idle") chatNotice();
  if (e.role === "user" || e.role === "ai") box.querySelectorAll(".m.pending").forEach((x) => x.remove());   // the real conversation takes over
  const atEnd = box.scrollHeight - box.scrollTop - box.clientHeight < 80;
  if (e.role === "busy") { provisional = null; return; }
  if (e.role === "idle") { provisional = null; GS.step = ""; coverStep(); return; }      // the turn's last message stays
  if (e.role === "ai" && rawData(e.text)) return;            // tool output never shows as a message
  if (provisional && ["ai", "step"].includes(e.role)) demote();
  if (e.role !== "step") stepBox = null;
  if (e.role === "user") {
    GS.step = ""; newTurn(e); coverStep();
    box.querySelectorAll(".qcard:not(.done)").forEach((c) => c.classList.add("done"));   // answered: lock earlier cards
    box.insertAdjacentHTML("beforeend", `<div class="m user">${answersBubble(e.text)}</div>`);
  } else if (e.role === "ai") {
    turnStep(e.text, true);
    const d = document.createElement("div"); d.className = "m ai" + (lastRendered === "ai" ? " cont" : "");
    d.innerHTML = `<div class="who"><i></i>Bilvo</div><div class="body">${md(e.text)}</div>`;
    shapeQuestions(d.querySelector(".body"));
    // a message the customer must not miss (2026-10-24): a question or choice for them, the site ready, a quality stop
    const ask = d.querySelector(".qcard") || /\?\s*$/m.test(e.text) || /\bChoices:/i.test(e.text);
    const ready = /website is ready|site is ready|home page is ready|is ready in the builder/i.test(e.text);
    const stop = /quality standard|needs your (answer|ok|choice)/i.test(e.text);
    if (ask || ready || stop) {
      d.classList.add("key", ready ? "key-ready" : stop ? "key-stop" : "key-ask"); d.classList.remove("cont");   // always with its label
      d.querySelector(".who").insertAdjacentHTML("beforeend", `<span class="key-chip">${ready ? "Ready" : stop ? "Needs you" : "Your turn"}</span>`);
    }
    box.appendChild(d);
    // a later progress note keeps the open question (the AI asks, then keeps building: 2026-10-27); only a new
    // question replaces it, and the customer's answer (or ×) clears it
    if (ask && !ready && !stop) { GS.openQ = { el: d, text: e.text, cards: d.querySelectorAll(".qcard .q").length }; renderAsk(); }
    // a note without a question may fold into the progress line once more work follows in the same turn
    if (!d.classList.contains("key") && !d.querySelector(".qcard") && !/\?\s*$/m.test(e.text) && e.text.length < 600) { d.dataset.text = e.text; provisional = d; }   // never fold a message that matters
  } else if (e.role === "step") {
    // older workspaces name the file ("Writing hero.css"): say it in plain words
    e.text = String(e.text).replace(/^Writing \S+\.html?$/i, "Writing your page").replace(/^Writing \S+\.css$/i, "Styling the design")
      .replace(/^Writing \S+\.js$/i, "Adding the interactions").replace(/^Writing \S+\.json$/i, "Saving your content").replace(/^Writing \S+\.\w+$/i, "Writing files");
    if (!stepBox && box.lastElementChild && box.lastElementChild.classList.contains("steps")) stepBox = box.lastElementChild;
    if (!stepBox) {
      stepBox = document.createElement("details"); stepBox.className = "m steps";
      stepBox.innerHTML = `<summary><span class="st-ic"><span class="spin"></span></span><span class="lbl"></span><span class="chev"></span></summary><ul></ul>`;
      box.appendChild(stepBox);
    }
    const ul = stepBox.querySelector("ul"), generic = e.text === "Working";
    // "Working" only when nothing better is known; never the same line twice in a row
    if (!generic || !ul.children.length) GS.step = stageLabel(e.text);
    turnStep(e.text, false);
    if (window.Editor && Editor.activity) Editor.activity(e.text);          // the build's live activity stream
    const firstBuild = GS.st && GS.st.project && !GS.st.handed_over;     // the build's own steps, never a restart at "Reading your request" (2026-10-27)
    stepBox.querySelector(".lbl").textContent = firstBuild ? (generic ? "Building your site" : e.text) : GS.turn ? phaseLabel(GS.turn) : (generic && ul.children.length ? stepBox.querySelector(".lbl").textContent : e.text);
    coverStep();
    const last = [...ul.children].reverse().find((x) => !x.classList.contains("note"));
    if (!(generic && ul.children.length) && (!last || last.textContent !== e.text || ul.lastElementChild.classList.contains("note"))) {
      ul.querySelectorAll("li.cur").forEach((x) => x.classList.remove("cur"));
      ul.insertAdjacentHTML("beforeend", `<li class="cur">${esc(e.text)}</li>`);
    }
  } else if (e.role === "error") {
    box.insertAdjacentHTML("beforeend", `<div class="m notice err"><b>The AI stopped unexpectedly.</b> Your site is safe. Send "continue" to pick up where it left off.</div>`);
  } else if (e.role === "signin") {
    // the AI's own sign-in stopped working (2026-11-20 "Why AI suddenly stopped?": "OAuth session expired and could not
    // be refreshed" showed as "stopped unexpectedly"): say what happened and give the one button that fixes it
    const ai = AI_ROLE_NAMES[e.ai] ? e.ai : "claude", nm = esc(e.text || AI_ROLE_NAMES[ai]);
    box.insertAdjacentHTML("beforeend", `<div class="m notice signin"><b>Your ${nm} sign-in has expired.</b> Reconnect it to keep going. Your site is safe.
      <div class="nt-acts"><button type="button" class="btn sm grad" data-reconnect="${esc(ai)}">Reconnect ${nm}</button></div></div>`);
  } else if (e.role === "limit") {
    box.insertAdjacentHTML("beforeend", `<div class="m notice limit"><b>Your AI plan reached its usage limit.</b> ${esc(e.text)} Everything is saved.</div>`);
  } else if (e.role === "note") {
    box.insertAdjacentHTML("beforeend", `<div class="m note">${esc(e.text)}</div>`);
  }
  if (["user", "ai", "step"].includes(e.role)) lastRendered = e.role; else lastRendered = null;
  if (["user", "ai"].includes(e.role)) GS.lastRole = e.role;
  // every new AI message brings the chat to its end, so nothing new is missed (2026-10-24)
  if (atEnd || e.role === "user" || e.role === "ai") box.scrollTo({ top: box.scrollHeight, behavior: GS.chatLoaded ? "smooth" : "auto" });
}
function settleSteps() {
  // finished step groups: a quiet tick and how many steps, details on click
  const all = document.querySelectorAll("#msgs .m.steps"), lastBox = all[all.length - 1];
  const userAfter = lastBox && [...$("msgs").children].slice([...$("msgs").children].indexOf(lastBox) + 1).some((x) => x.classList.contains("user"));
  all.forEach((s) => {
    const ic = s.querySelector(".st-ic");
    if (GS.busy && s === lastBox && !userAfter) {                    // still working here: spinner, never a tick
      s.classList.add("live"); if (ic && !ic.querySelector(".spin")) ic.innerHTML = `<span class="spin"></span>`;
      const lbl = s.querySelector(".lbl"), cur = s.querySelector("li.cur:last-child") || [...s.querySelectorAll("li:not(.note)")].pop();
      if (cur && /\bsteps done$|^Done$/.test(lbl.textContent)) lbl.textContent = cur.textContent;
      return;
    }
    s.classList.remove("live"); s.querySelectorAll("li.cur").forEach((x) => x.classList.remove("cur"));
    if (ic && ic.querySelector(".spin")) ic.innerHTML = CHECK;
    const n = s.querySelectorAll("li:not(.note)").length;
    s.querySelector(".lbl").textContent = n > 1 ? `${n} steps done` : ((s.querySelector("li") || {}).textContent || "Done");
  });
}
function typing(on) {
  let t = $("typing");
  const live = ($("msgs").lastElementChild && $("msgs").lastElementChild.classList.contains("steps")) || !!document.querySelector("#msgs .m.steps.live");
  on = on && !live;                                     // a running step already shows the AI is working
  if (on && !t) { t = document.createElement("div"); t.id = "typing"; t.className = "m ai cont"; t.innerHTML = `<div class="typing"><i></i><i></i><i></i></div>`; }
  if (on && t !== $("msgs").lastElementChild) $("msgs").appendChild(t);
  if (!on && t) t.remove();
}

async function pollChat() {
  if (GS.polling || !GS.ws) return; GS.polling = true;
  const gen = GS.chatGen || 0, site = GS.site;           // the site this poll asks about (see GS.chatGen above)
  try {
    const r = await wsApi("chat?after=" + GS.seq, { timeout: 20000 });
    if (gen !== (GS.chatGen || 0) || site !== GS.site) return;     // another site opened meanwhile: this answer is not about it
    if (!r.ok) return;
    const wasBusy = GS.busy;
    for (const e of r.d.events || []) { addEvent(e); GS.seq = e.seq; }
    GS.chatLoaded = true;                    // after the first load, new messages glide into view
    GS.busy = !!r.d.busy; GS.queued = r.d.queued || 0; GS.nextStep = !!r.d.next_step; GS.held = r.d.held || 0;
    typing(GS.busy); settleSteps(); renderComposer();
    if (wasBusy && !GS.busy) GS.onIdle.forEach((f) => f());
  } finally { if (gen === (GS.chatGen || 0)) GS.polling = false; }
}

function renderComposer() {
  const st = GS.st || {}, ready = GS.ws && GS.ws.running && (st.signed_in || anyAi(st.ais)), typed = !!$("input").value.trim();
  const noAi = !ready && GS.me && ((GS.me.auto_import && (importing() || st.handed_over)) || (st.blank && st.handed_over));     // an import without AI (2026-10-29), a blank site (2026-11-07)
  renderAiPick();
  // a request waiting for the AI (busy with another site) can be cancelled with the same button
  $("stop").hidden = !(GS.busy || (st.ai_away && GS.queued)) || typed || noAi; $("send").hidden = !$("stop").hidden;
  $("send").disabled = !ready;
  const ims = ((st.import || {}).state) || "";
  $("input").placeholder = noAi ? (ims === "scan" ? "Looking at your site…" : ims === "planned" ? "Press Import homepage when you're ready…" : importing() ? "Your site is coming in. No AI needed…" : "Click anything to edit it. Connect your AI in Settings to chat…")
    : !ready ? (webAI() ? "Add your AI first…" : "Connect your AI plan first…") : GS.aiCtx ? "What should change here?" : GS.mode === "builder" && !(window.Editor && Editor.live) ? "Ask for a change…" : "Message Bilvo…";
  // the AI is busy with another of their sites (2026-10-23): edit here by hand, AI requests start by themselves after
  const away = st.ai_away, other = away && (away.name || "your other site");
  if (away && ready && !GS.aiCtx) $("input").placeholder = "Ask for a change… it starts when your AI is free";
  else if (GS.hint && ready && !GS.aiCtx && !GS.busy) $("input").placeholder = GS.hint;
  // held = messages a plan limit stopped earlier: they go with the next message (like "continue"), never by themselves
  // held = messages a plan limit stopped earlier: they go with the next message (like "continue"), never by themselves
  let note = "";
  if (GS.held && !GS.queued && !GS.busy) note = "Your earlier messages are saved and go to the AI with your next message.";
  else if (away) note = GS.queued ? `Waiting for ${other} to finish.`        // short (2026-11-16: "Looks too much")
    : `AI is busy on ${other}.`;
  else if (GS.queued) note = GS.nextStep ? "The AI reads your message at its next step." : "Your message will be sent when the AI finishes this step.";
  else if (GS.busy && st.handed_over) note = "Working… you can close this tab, it keeps going.";   // the first build says it in its progress box
  // no AI yet (blank site, import): typing to the AI says where to connect it (2026-11-09: AI is added later, in Settings)
  if (!note && !ready && typed && (noAi || (st.blank && !GS.busy))) {
    const h = `To ask the AI, ${webAI() ? "use Bilvo AI from a paid plan or add an API key" : "connect your AI plan or an API key"} in <button type="button" class="linkbtn" data-goset style="padding:0;font:inherit;text-decoration:underline">Settings → AI tools</button>.`;
    if ($("compNote")._h !== h) { $("compNote").innerHTML = h; $("compNote")._h = h; $("compNote").querySelector("[data-goset]").onclick = () => go("#/settings/ai"); }
  } else { $("compNote").textContent = note; $("compNote")._h = null; }
  nextCard(); importCard(); needsWatch();
}

// A question for the customer must never be missed (2026-10-24): while one waits for an answer, a bar sits above the
// message box (and a dot on the Chat tab when another panel is open) until they answer; one tap brings them to it.
function waitingAsk() {
  const box = $("msgs"); if (!box) return null;
  const last = [...box.querySelectorAll(":scope > .m.user, :scope > .m.ai.key-ask")].pop();
  return last && last.classList.contains("key-ask") ? last : null;
}
function needsWatch() {
  const ask = waitingAsk(), bar = $("needsBar"), tab = chatTab();
  // questions with choices: their own card in the chat is the answer box, so the pinned note shows only while that card
  // is scrolled out of view (2026-10-27: both on screen at once)
  const pinEl = $("askPin");
  if (pinEl && GS.openQ && GS.openQ.cards) {
    const card = GS.openQ.el.querySelector(".qcard") || GS.openQ.el, rr = card.getBoundingClientRect(), mb = $("msgs").getBoundingClientRect();
    pinEl.hidden = !$("msgs").hidden && rr.bottom > mb.top + 40 && rr.top < mb.bottom - 40;
  }
  const n = ask ? Math.max(1, ask.querySelectorAll(".qcard .q").length) : 0;
  const onChat = !$("msgs").hidden, r = ask && ask.getBoundingClientRect(), box = $("msgs").getBoundingClientRect();
  const seen = onChat && r && r.bottom > box.top + 40 && r.top < box.bottom - 40;
  // beside the AI Agent tab (on Design / Layers) it's a small tooltip on that tab, not a big banner (2026-11-10)
  const tipMode = !onChat && agentRight();
  bar.hidden = tipMode || !ask || !!seen || !!GS.busy || (onChat && !!$("askPin") && !$("askPin").hidden);     // on Chat the pinned question above says it (2026-10-27)
  needsTip(tipMode && !!ask && !GS.busy ? (n > 1 ? `Bilvo needs your answer on ${n} things` : "Bilvo needs your answer") : "");
  // on Chat it sits right above the message box; on Layers / Components, right under the tabs (where the eyes are)
  const head = agentRight() ? $("rpanel").querySelector(".rp-head") : document.querySelector("#chat .chat-head"), home = $("chatProg");
  if (onChat && bar.nextElementSibling !== home && home) home.before(bar);
  else if (!onChat && head && bar.previousElementSibling !== head) head.after(bar);
  bar.classList.toggle("top", !onChat);
  if (ask) bar.querySelector(".nd-t").textContent = n > 1 ? `Bilvo needs your answer on ${n} things` : "Bilvo needs your answer";
  if (tab) tab.classList.toggle("needs-dot", !!ask && !onChat && !GS.busy);
  titleBlink(!!ask && !GS.busy);
}
// the tooltip under the AI Agent tab: one short line, a click opens the agent on the question
function needsTip(text) {
  let t = $("needsTip"); const tab = $("rpAgent");
  if (!text || !tab) { if (t) t.remove(); return; }
  if (!t) { t = document.createElement("span"); t.id = "needsTip"; t.className = "nd-tip"; t.setAttribute("role", "status");
    t.onclick = (e) => { e.stopPropagation(); $("needsBar").onclick(); }; }
  if (t.parentElement !== tab) tab.appendChild(t);
  if (t.textContent !== text) t.textContent = text;
  // starts under the tab's own text (2026-11-10: "align from under the AI agent tab"); never past the window's edge
  const tr = tab.getBoundingClientRect(), lab = tab.querySelector("span") || tab, lr = lab.getBoundingClientRect();
  let x = Math.round(lr.left - tr.left) - 4; x = Math.min(x, Math.floor(innerWidth - 8 - tr.left - t.offsetWidth));
  t.style.top = Math.round(lr.bottom - tr.top + 9) + "px";          // just under the words, not under the whole tab
  t.style.left = x + "px"; t.style.setProperty("--ar", Math.max(10, Math.round(lr.left - tr.left + Math.min(28, lr.width / 2) - x - 5)) + "px");
}
// While the AI waits for an answer and this tab isn't in front, its title takes turns with "Your answer needed", so it
// stands out among the tabs (2026-10-25); back on the tab, the title is the page's own again
function titleBlink(on) {
  on = on && document.hidden;
  if (on && !GS.blinkT) {
    GS.title0 = tabTitle(); let k = 0;
    GS.blinkT = setInterval(() => { k++; document.title = k % 2 ? "● Your answer needed" : (GS.title0 || "Bilvo Builder"); }, 1100);
  } else if (!on && GS.blinkT) { clearInterval(GS.blinkT); GS.blinkT = null; document.title = GS.title0 || document.title; }
}
document.addEventListener("visibilitychange", () => { try { needsWatch(); } catch (e) {} });
$("needsBar").onclick = () => {
  const ask = waitingAsk(); if (!ask) return;
  if ($("msgs").hidden && window.setPanel) setPanel("chat");
  document.body.classList.remove("chat-folded"); $("chatOpen").hidden = true;
  ask.scrollIntoView({ block: "center", behavior: "smooth" });
  ask.classList.remove("flash"); void ask.offsetWidth; ask.classList.add("flash"); setTimeout(needsWatch, 600);
};
$("msgs").addEventListener("scroll", () => { clearTimeout(GS.ndT); GS.ndT = setTimeout(needsWatch, 120); }, { passive: true });

// "Import my website": the copy's progress while the pages come in, then what came in — or why it couldn't
function importCard() {
  const im = (GS.st || {}).import, box = $("msgs"); let c = $("impCard");
  if (!im || !box || !GS.ws) { if (c) c.remove(); return; }
  // ONE progress design for the copy (2026-11-22, the owner "On browser refresh, it took me on this screen"): while the pages come
  // in, the builder's live cover shows the job's real numbers (noAiCard, from the workspace's st.work); the chat adds no second
  // card with its own bar and its own time. Only when no cover is on screen does the chat show that same card.
  const copying = im.state === "queued" || im.state === "copying";
  if (copying && GS.mode === "builder") { if (c) c.remove(); return; }
  if (!c) { c = document.createElement("div"); c.id = "impCard"; c.className = "m imp-card"; box.prepend(c); }
  const fromZip = /^upload:/.test(im.url || "");
  const host = fromZip ? String(im.url).slice(7) : String(im.domain || im.url || "").replace(/^https?:\/\//, "").replace(/\/$/, "");
  const ic = '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10" stroke="currentColor" stroke-width="1.5"/><path d="M8 12C8 18 12 22 12 22C12 22 16 18 16 12C16 6 12 2 12 2C12 2 8 6 8 12Z" stroke="currentColor" stroke-linejoin="round" stroke-width="1.5"/><path d="M21 15H3" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="1.5"/><path d="M21 9H3" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="1.5"/></svg>';
  let h = "", key = im.state;
  const PLAT = { webflow: "Webflow", framer: "Framer", wordpress: "WordPress", shopify: "Shopify", squarespace: "Squarespace", wix: "Wix" };
  if (im.state === "scan") {
    h = `<div class="ic-h">${ic}<b>Looking at ${esc(host)}</b><span class="spin"></span></div>
      <p>Finding its pages, CMS lists, forms and moving parts, so you see the whole plan before anything is copied. About 20 seconds.</p>`;
  } else if (im.state === "planned" && im.scan) {
    // the plan first (2026-10-30): what the site has, then one step at a time
    const sc = im.scan, cms = sc.cms || [], forms = sc.forms || {}, nf = Object.values(forms).reduce((a, b) => a + b, 0);
    const PN = { sliders: "Sliders", tabs: "Tabs", switches: "Monthly / Yearly switch", faqs: "FAQ / dropdowns", tickers: "Moving strips", counters: "Counting numbers", videos: "Videos", maps: "Maps", animations: "Animations" };
    const parts = Object.keys(PN).filter((k) => (sc.parts || {})[k]).map((k) => PN[k]);
    const n = im.static || sc.pages_total || 1, batch = im.batch || 30, cap = (im.pages || 300), rest = Math.max(0, Math.min(n, cap) - 1), over = Math.max(0, n - cap);
    const tile = (num, lbl, sub) => `<div class="ip-tile"><b>${num}</b><span>${esc(lbl)}</span>${sub ? `<i>${esc(sub)}</i>` : ""}</div>`;
    h = `<div class="ic-h ok">${ic}<b>Import plan for ${esc(host)}</b>${PLAT[sc.platform] ? `<span class="ip-plat">${PLAT[sc.platform]}</span>` : ""}</div>
      <div class="ip-tiles">${tile(n, n === 1 ? "page" : "pages", "homepage first")}${tile(sc.cms_items || 0, "CMS items", cms.length ? cms.map((x) => x.label).join(" · ") : "none found")}${tile(nf, nf === 1 ? "form" : "forms", nf ? "you choose where they send" : "")}${tile(parts.length, "moving parts", parts.slice(0, 4).join(" · "))}</div>
      <ol class="ip-steps"><li class="on"><b>Your homepage</b><span>Lists on it bring their first 10 items. You see its progress live.</span></li>
        ${rest ? `<li><b>The other ${rest} page${rest === 1 ? "" : "s"}</b><span>${rest > batch ? `${batch} at a time, when you're ready` : "When you're ready"}${over ? ` · ${over} more ${over === 1 ? "is" : "are"} beyond your plan's page limit` : ""}</span></li>` : ""}
        ${cms.length ? `<li><b>All your CMS items</b><span>From an export file of your ${PLAT[sc.platform] || "site"} CMS: we show you how</span></li>` : ""}</ol>
      <div class="choices"><button class="btn grad" data-imp="home">Import homepage</button></div>`;
  } else if (im.state === "zipwait") {
    h = `<div class="ic-h">${ic}<b>Opening ${esc(host)}</b><span class="spin"></span></div><p>Your ZIP is on its way into the builder. A few seconds.</p>`;
  } else if (copying) {
    const nh = noAiCard(); h = nh ? `<div class="live-card live-work">${nh.html}</div>` : "";
    key += ":" + h;
  } else if (im.state === "failed") {
    h = `<div class="ic-h err">${ic}<b>We couldn't ${fromZip ? "read" : "copy"} ${esc(host)}</b></div><p>${esc(im.message || (fromZip ? "Make a new ZIP of your site's folder and try again." : "Check the address and try again."))}</p>
      <div class="choices"><button class="choice" data-imp="again">${fromZip ? "Try another ZIP" : "Try another address"}</button></div>
      <p class="fine-note">This empty site can be deleted from your sites list (← Sites).</p>`;
  } else if (im.state === "copied") {
    const lists = (im.lists || []).filter((x) => x.copied && x.total > x.copied);
    // homepage first (2026-10-27): the other pages wait and come in 5 at a time on request
    h = `<div class="ic-h ok">${ic}<b>${(im.pages || []).length === 1 ? "Your homepage was" : `${(im.pages || []).length} pages were`} copied from ${esc(host)}</b></div>
      ${im.waiting ? `<p>${im.waiting} more page${im.waiting === 1 ? " is" : "s are"} ready to bring in, ${im.batch || 5} at a time.</p>${im.scan && (GS.st || {}).handed_over && !GS.busy ? `<div class="choices"><button class="choice" data-imp="more">Bring in the next ${Math.min(im.batch || 5, im.waiting)} page${Math.min(im.batch || 5, im.waiting) === 1 ? "" : "s"}</button></div>` : ""}` : ""}
      ${lists.length ? `<p>${lists.map((x) => `${esc(x.folder.replace(/[-_]+/g, " "))}: the first ${x.copied} of ${x.total} items`).join(" · ")}. Add the rest later from a spreadsheet.</p>` : ""}
      ${im.left_out ? `<p class="fine-note">${im.left_out} more page${im.left_out === 1 ? "" : "s"} weren't copied (your plan's page limit). Ask for any of them later.</p>` : ""}`;
  }
  key += ":" + ((GS.st || {}).handed_over ? 1 : 0) + (GS.busy ? 1 : 0);
  // while pages are being copied the progress sits at the bottom of the chat, under the latest message, where the eye is
  // (2026-11-08: at the top it was missed once "Import my homepage" had scrolled it away); the plan and the result
  // stay at the top
  const live = im.state === "queued" || im.state === "copying";
  // (just above the typing dots / "What's next?" card, which keep the very last place)
  let tail = null; for (let x = box.lastElementChild; x && (x.id === "typing" || x.id === "nextCard"); x = x.previousElementSibling) tail = x;
  if (tail === c) tail = null;
  if (live ? (tail ? c.nextElementSibling !== tail : box.lastElementChild !== c) : box.firstElementChild !== c) {
    const near = box.scrollHeight - box.scrollTop - box.clientHeight < 160;
    if (!live) box.prepend(c); else if (tail) box.insertBefore(c, tail); else box.append(c);
    if (live && near) requestAnimationFrame(() => { box.scrollTop = box.scrollHeight; });
  }
  if (c._k === key) return; c._k = key; c.innerHTML = h;
  const hb = c.querySelector('[data-imp="home"]'); if (hb) hb.onclick = () => { hb.disabled = true; hb.innerHTML = `<span class="spin"></span> Starting…`; sendMsg("Import my homepage"); };
  const mb = c.querySelector('[data-imp="more"]'); if (mb) mb.onclick = () => { mb.disabled = true; sendMsg(mb.textContent.trim()); };
  const a = c.querySelector('[data-imp="again"]');
  if (a) a.onclick = () => { const i = document.querySelector('input[name="bmode"][value="import"]'); if (i) i.checked = true; renderNewPicks(); go("#/new"); };
}

// what an "Ask AI" message is about: a tag above the box, added to the message on send
function setAiContext(ctx) {
  GS.aiCtx = ctx || null;
  const c = $("ctxChip");
  if (!ctx) { c.hidden = true; c.innerHTML = ""; return; }
  c.innerHTML = `<svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M5.10772 14.3857L5.58594 7.91256C5.61875 7.46854 5.64642 7.05187 5.67232 6.66186C5.85017 3.98379 5.94481 2.55876 7.04807 2.10979C8.15132 1.66082 9.2022 2.61969 11.1771 4.42168C11.4647 4.68413 11.772 4.96446 12.1018 5.26093L16.9102 9.58273C18.2626 10.7983 18.9389 11.4062 18.9934 11.9885C19.0309 12.3882 18.9067 12.7862 18.6489 13.0924C18.2733 13.5385 17.3734 13.6473 15.5737 13.8647C14.8156 13.9563 14.4365 14.0021 14.2073 14.2038C14.0479 14.344 13.9376 14.5321 13.8925 14.7404C13.8277 15.0399 13.9707 15.3964 14.2567 16.1095L15.7394 19.8058C15.9107 20.2328 15.9963 20.4464 15.995 20.6429C15.9932 20.9078 15.8865 21.1609 15.6986 21.3462C15.5591 21.4837 15.3471 21.57 14.9232 21.7425C14.4993 21.915 14.2873 22.0013 14.0921 22C13.8292 21.9982 13.5778 21.8907 13.3939 21.7015C13.2574 21.561 13.1717 21.3475 13.0004 20.9204L11.5177 17.2241C11.2317 16.5111 11.0887 16.1545 10.8355 15.9844C10.6595 15.8662 10.4503 15.8081 10.239 15.8187C9.935 15.834 9.63074 16.0663 9.02224 16.5308C7.57763 17.6337 6.85532 18.1851 6.27746 18.1269C5.88085 18.0871 5.51701 17.8877 5.26831 17.574C4.90595 17.1169 4.9732 16.2065 5.10772 14.3857Z" stroke="currentColor" stroke-linejoin="round" stroke-width="1.5"/></svg><span>${esc(ctx.label)}</span><button type="button" aria-label="Remove">✕</button>`;
  c.hidden = false; c.querySelector("button").onclick = () => { setAiContext(null); $("input").focus(); };
  if (window.setPanel) setPanel("chat");
  document.body.classList.remove("chat-folded"); $("chatOpen").hidden = true;
  const i = $("input"); i.placeholder = "What should change here?"; i.focus();
}
window.setAiContext = setAiContext;
// a panel's "Ask AI to …" button (QA 2026-11-22 B2: the Menu panel's button hid its panel and the Pages list showed, the AI
// chat never opened): the AI chat opens (right panel on a computer, left on a phone), its box holds the request ready to
// send or change, nothing is sent (and no AI credit spent) until the person presses Send
function askAiWith(text) {
  const dr = $("drawer"); if (dr && dr.classList.contains("left")) { dr.hidden = true; document.querySelectorAll(".tool").forEach((x) => x.classList.remove("on")); }
  setPanel("chat"); if (agentRight()) rpTab("agent");
  document.body.classList.remove("chat-folded"); if ($("chatOpen")) $("chatOpen").hidden = true;
  const i = $("input"); if (!i) return;
  i.value = text; i.dispatchEvent(new Event("input", { bubbles: true }));
  try { autosize(); } catch (e) {}
  i.focus(); try { i.setSelectionRange(i.value.length, i.value.length); } catch (e) {}
}
window.askAiWith = askAiWith;
// The server is short of memory (rare, 2026-10-23): customers never see a line or our limits, so the page keeps the
// normal "Starting…" / "Sending…" look and retries quietly until there's room.
async function inLine(call, busy, tries = 360) {
  const once = async () => { try { return await call(); } catch (e) { return { ok: false, status: 0, d: { error: "network" } }; } };
  const full = (x) => x.d && ((x.status === 429 && x.d.error === "ai_queue") || (x.status === 503 && x.d.error === "full"));
  let r = await once();
  for (let i = 0; i < tries && full(r); i++) {
    busy(); await new Promise((ok) => setTimeout(ok, 10000)); r = await once();
  }
  return r;
}
async function sendMsg(text) {
  if (GS.sending) return;                 // already sending (Enter pressed twice): never sent twice
  if (document.querySelector("#upChips .up.loading")) { $("compNote").textContent = "Your files are still uploading. Send when they're done."; return; }
  GS.sending = true;                     // set before anything waits (a save, a wake), released in sendNow's end
  try { return await sendNow(text); } finally { GS.sending = false; $("send").disabled = false; }
}
async function sendNow(text) {
  if (GS.ws && GS.ws.local && !GS.ws.running) { $("compNote").textContent = window.bilvoMac ? "Start your Mac workspace first (above). Your message stays here." : "Open the Bilvo app on your Mac first. Your message stays here."; return; }
  if (GS.ws && !GS.ws.running) {          // asleep: wake it, then send (the message stays in the box meanwhile)
    $("compNote").textContent = "Sending…";
    await wake(true);
    for (let i = 0; i < 30 && !(GS.ws && GS.ws.running && GS.st && GS.st.signed_in !== undefined); i++) { await new Promise((ok) => setTimeout(ok, 1000)); await tick(); }
    $("compNote").textContent = "";
    if (!(GS.ws && GS.ws.running)) { $("compNote").textContent = "Couldn't open your site. Try again."; return; }
  }
  text = (text || "").trim();
  let zoneEl = null;                     // Ask AI's tag: the AI effect goes on that part, the rest stays editable (editor.js zoneArm)
  if (text && GS.aiCtx) { zoneEl = GS.aiCtx.el || null; text = GS.aiCtx.text + text; setAiContext(null); }
  const ups = [...document.querySelectorAll("#upChips span")].map((s) => s.dataset.name).filter(Boolean);
  if (ups.length) text += (text ? "\n\n" : "") + "(I added " + (ups.length === 1 ? "a file" : ups.length + " files") + ": " + ups.join(", ") + ")";   // the AI gets how to read each one from the workspace
  if (!text) return;
  if (window.Editor && Editor.flush) await Editor.flush();          // save any open edit before the AI touches files
  const zone_ = zoneEl && window.Editor && Editor.zoneArm ? await Editor.zoneArm(zoneEl) : null;
  // the message stays in the box until it is really sent: nothing is lost if sending takes a while or fails
  const typed = $("input").value; $("send").disabled = true;
  const ai_ = aiPick();
  const page_ = (window.Editor && Editor.page) || null;      // the page open in the editor: "this page" means it (2026-11-13)
  const r = await inLine(() => wsApi("chat", jpost({ text, ai: ai_, page: page_ })), () => { $("compNote").textContent = "Sending…"; }, 30);
  $("compNote").textContent = "";
  if (r.ok && !(r.d && r.d.error) && GS.site && !$("canvas").hidden && window.gsReadyTick) gsReadyTick("ai");   // "Get your site ready": really sent
  if (!r.ok || r.d.error) {
    if (zone_) Editor.zoneDrop(zone_);
    const e = r.d && r.d.error;
    $("compNote").textContent = e === "not_signed_in" ? (webAI() ? "Add your AI first: Bilvo AI or an API key in Settings → AI tools." : "Connect your AI plan first.") : e === "site_changed" ? "Another tab opened a different site. Reload this page to keep going." :
      e === "too_many_waiting" ? "That's a lot of waiting requests for this site. They run together when your AI is free; send more after." :
      e === "import_pending" ? "Your site is still coming in. You can ask for changes as soon as it's ready." :
      e === "template_failed" ? "This template didn't finish starting. Delete this site from your sites list and pick the template again." : (r.d && r.d.message) || "Couldn't send. Try again.";
    return;
  }
  if ($("input").value === typed) { $("input").value = ""; autosize(); }   // they may have typed more meanwhile
  GS.hint = null;
  $("upChips").querySelectorAll('img[src^="blob:"]').forEach((i) => URL.revokeObjectURL(i.src)); $("upChips").innerHTML = "";
  if (GS.st) GS.st.paused = false;       // a stopped build carries on: never a stale "stopped" that reopens the editor (2026-10-27)
  GS.busy = true; renderComposer(); pollChat();
  if (zone_ && Editor.zoneSent) Editor.zoneSent();
  return true;                           // really sent (callers like the New section popover wait for this)
}
window.sendMsg = sendMsg;

// ---------------- home first: approve, then pick the next page; "What's next?" after every page (2026-10-23) ----------------
// Built by the builder from the site's state (never typed by the AI), shown under the conversation when nothing is running.
const apprKey = () => "gs_appr_" + (GS.site || "");
function approved() { try { return localStorage.getItem(apprKey()) === "1"; } catch (e) { return true; } }
function approve() { try { localStorage.setItem(apprKey(), "1"); } catch (e) {} }
// the AI is waiting for an answer (2026-10-25): the buttons under the chat answer IT, not "What's next?"
const isAsk = (t) => /\?\s*$/.test(String(t || "").trim()) || /\b(please send|could you|can you|would you|do you want|shall i|should i|which|let me know|tell me|send me)\b/i.test(t || "");
function answerChips(t) {
  const x = String(t || "").toLowerCase();
  if (/review|testimonial|quote/.test(x)) return ["Use sample reviews for now", "I'll send them in the chat", "Skip the reviews section"];
  if (/photo|image|picture|logo/.test(x)) return ["Use good stock photos for now", "I'll upload my own", "Skip it for now"];
  if (/team|staff|member|people|names?\b/.test(x)) return ["Use sample team cards for now", "I'll send the names in the chat", "Skip the team section"];
  if (/price|pricing|cost|plan/.test(x)) return ["Leave the prices out for now", "I'll send the prices in the chat", "Show 'Contact us for a quote'"];
  if (/^(should|shall|do you|would you|can i|may i|is it ok|ok to|want me)/.test(x.trim()) || /\b(should i|shall i|do you want|would you like)\b/.test(x)) return ["Yes, go ahead", "No, leave it as it is", "Decide for me"];
  return ["Decide for me", "Use sample content for now", "Skip this for now"];
}
function nextCard() {
  let el = $("nextCard");
  const st = GS.st || {}, nx = st.next, show = st.handed_over && !GS.busy && !GS.queued && !st.ai_away && !st.upgrading && GS.mode === "builder";
  if (!show) { if (el) el.remove(); return; }
  const pages = (nx && nx.pages) || [];
  let h;
  if ($("msgs").querySelector(".qcard:not(.done)")) { if (el) el.remove(); return; }         // the AI's own choices card answers it
  if (lastAiText && isAsk(lastAiText)) {
    h = `<p class="nc-q">Answer the AI</p><div class="choices">${answerChips(lastAiText).map((a) => `<button class="choice nc-ans" data-nc="answer" data-a="${esc(a)}">${esc(a)}</button>`).join("")}</div><p class="nc-hint">Or type your answer below.</p>`;
  } else if (pages.length && (nx.built || 0) <= 1 && !approved()) {      // only after the home page alone, once per site
    h = `<p class="nc-q">Your home page is ready. How does it look?</p><div class="choices">
      <button class="choice" data-nc="approve">Looks great, build the next page</button><button class="choice" data-nc="change">Change something first</button></div>`;
  } else {
    const opts = pages.map((p) => `<button class="choice" data-nc="page" data-f="${esc(p.file)}" data-n="${esc(p.name)}">${esc(p.name)}<i class="nc-min">~${p.minutes} min</i></button>`);
    if (nx && nx.group && nx.group.length > 1) {
      const names = nx.group.map((f) => (pages.find((p) => p.file === f) || {}).name || f);
      opts.push(`<button class="choice nc-group" data-nc="group">${nx.all ? "Build the rest" : "Build " + esc(names.join(" + "))}<i class="nc-min">~${nx.group_minutes} min</i></button>`);
    }
    // the AI's own ideas for THIS site, like a senior designer (2026-11-13); the fixed four only when it left none
    const ideas = Array.isArray(st.ideas) ? st.ideas.filter((x) => x && x.label && x.ask).slice(0, 4) : [];
    const edits = ideas.length ? ideas.map((x) => `<button class="choice nc-edit nc-idea" data-nc="idea" data-a="${esc(x.ask)}" title="${esc(x.ask)}">${esc(x.label)}</button>`)
      : [["hero", "Change the hero"], ["reviews", "Add a reviews section"], ["style", "Update colors and fonts"], ["page", "Add a new page"]]
      .map(([k, t]) => `<button class="choice nc-edit" data-nc="edit" data-k="${k}">${t}</button>`);
    h = pages.length ? `<p class="nc-q">Which page next?</p><div class="choices">${opts.join("")}</div><p class="nc-q nc-sub">Or change something</p><div class="choices">${edits.join("")}</div>`
      : `<p class="nc-q">What's next?</p><div class="choices">${edits.join("")}</div>`;
  }
  if (!el) { el = document.createElement("div"); el.id = "nextCard"; el.className = "nextcard"; }
  if (el._h !== h) { el.innerHTML = h; el._h = h; }
  if (el.parentNode !== $("msgs") || el !== $("msgs").lastElementChild) $("msgs").appendChild(el);
}
function buildPages(files, names) {
  approve();
  const label = names.length === 1 ? `the ${names[0]} page` : `the ${names.slice(0, -1).join(", ")} and ${names[names.length - 1]} pages`;
  sendMsg(`Build ${label} next (${files.join(", ")}).`);
}
$("msgs").addEventListener("click", (e) => {
  const b = e.target.closest("[data-nc]"); if (!b) return;
  const st = GS.st || {}, nx = st.next || {}, k = b.dataset.nc;
  if (k === "approve") { approve(); $("nextCard")._h = ""; nextCard(); return; }
  if (k === "answer") { sendMsg(b.dataset.a); return; }
  if (k === "idea") { sendMsg(b.dataset.a); return; }
  if (k === "change") { approve(); GS.hint = "What should change on the home page?"; renderComposer(); $("input").focus(); return; }
  if (k === "page") return buildPages([b.dataset.f], [b.dataset.n]);
  if (k === "group") return buildPages(nx.group, nx.group.map((f) => ((nx.pages || []).find((p) => p.file === f) || {}).name || f));
  if (k === "edit") {
    const i = $("input");
    if (b.dataset.k === "style") { const t = $("tTheme"); if (t) t.click(); return; }
    if (b.dataset.k === "reviews") return sendMsg("Add a reviews section to the home page.");
    i.value = b.dataset.k === "hero" ? "On the index page, change the hero: " : "Add a new page: ";
    autosize(); i.focus(); i.setSelectionRange(i.value.length, i.value.length);
  }
});

// the plan's websites are used up (a Quick build counts like any website): the store's own words + the way to more
function planLimit(e, d) {
  if (d && d.limit === "projects") { e.hidden = true; return void gsUpgrade(d.message, { plan: d.next_plan }); }   // projects at a time: the upgrade popup
  e.innerHTML = `${esc(String(d.message || "Your plan's websites are used up.").replace(/\s*See https?:\S+/, "").replace(/:?\s*https?:\/\/\S+\s*$/, ".").replace(/\.\.$/, "."))} <a href="${esc(d.pricing || "https://bilvo.io/pricing")}" target="_blank" rel="noopener">See plans</a>`;
  e.hidden = false;
}

// ---------------- one editing tab per site (2026-10-23: two tabs on the same site overwrote each other) ----------------
// The newest tab that opens a site edits it; older tabs of this browser on the same site show a notice and stop
// editing until "Edit here instead" (which hands editing back to them).
const TAB_ID = Math.random().toString(36).slice(2);
const tabsCh = (() => { try { return new BroadcastChannel("gs-tabs"); } catch (e) { return null; } })();
function claimTab() {
  GS.otherTab = false; showTabLock();
  if (tabsCh && GS.site) tabsCh.postMessage({ site: GS.site, tab: TAB_ID });
}
function showTabLock() {
  let el = $("tabLock");
  if (!GS.otherTab) { if (el) el.hidden = true; return; }
  if (!el) {
    el = document.createElement("div"); el.id = "tabLock"; el.className = "tablock";
    el.innerHTML = `<div class="tablock-card"><b>This site is open in another tab</b><p>To keep your changes safe, edit it in one tab at a time.</p><button class="btn sm grad" id="tabHere">Edit here instead</button></div>`;
    document.body.appendChild(el); $("tabHere").onclick = () => { if (window.Editor && Editor.forget) Editor.forget(); claimTab(); GS.mode = null; tick(); };   // the builder opens again (not left blank)
  }
  el.hidden = false;
}
// the sites list is never locked; opening a site in this tab takes editing over for it
window.addEventListener("popstate", () => { updateOnNav(null); });   // Back / Forward: the page changes anyway
window.addEventListener("hashchange", () => { if (route() === "site") claimTab(); else if (GS.otherTab) { GS.otherTab = false; showTabLock(); } });
if (tabsCh) tabsCh.onmessage = (e) => {
  const d = e.data || {};
  // multi-tab editing (2026-12-06): every tab edits; changes reach the other tabs live and saves merge (collab.js). Only a
  // builder without it (an older tab still open from before the update) is locked by a newer one, as before
  if (window.Collab && Collab.multiTab && Collab.multiTab()) { if (GS.otherTab) { GS.otherTab = false; showTabLock(); } return; }
  if (d.tab !== TAB_ID && d.site && d.site === GS.site && route() === "site") { GS.otherTab = true; showTabLock(); }
};
document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible" && route() === "site" && GS.ws && !GS.ws.running) tick(); });
window.addEventListener("beforeunload", (e) => { if (GS.sending) { e.preventDefault(); e.returnValue = ""; } });   // a message still sending

// ---------------- pages: switch, or ask the AI for a new one (designed like the rest of the site) ----------------
// into: the Pages panel on the left (2026-10-25) draws the same list there instead of a floating menu
// Builder speed (2026-12-02): drawn at once from the page list the editor already has; the server's list is asked for beside
// it and the menu drawn again only when it differs (it waited ~0.3 s for that answer before showing anything)
async function pageMenu(btn, into) {
  const old = $("pgMenu"); if (old && !into) { old.remove(); return; }
  const F = window.Editor && Editor.files;
  const sigOf = (pages, states, items) => JSON.stringify([pages || [], states || {}, items || {}]);
  const take = (d) => { const pages = (d && d.pages) || (Editor.files && Editor.files.pages) || [];
    const states = (d && d.states) || (Editor.files && Editor.files.states) || {};       // ready / building / waiting (2026-10-25)
    const items = (d && d.items) || (Editor.files && Editor.files.items) || {};        // pages the CMS writes from one design
    if (Editor.files) { Editor.files.pages = pages; Editor.files.states = states; Editor.files.items = items; }
    return [pages, states, items]; };
  if (F && Array.isArray(F.pages) && F.pages.length) {
    const sig = sigOf(F.pages, F.states, F.items), m = pageMenuDraw(btn, into, F.pages, F.states || {}, F.items || {});
    wsApi("files").then((r) => {
      if (!r || !r.d || !Array.isArray(r.d.pages) || window.Editor && Editor.files !== F) return;      // no answer, or another site since
      const [pages, states, items] = take(r.d);
      if (sigOf(pages, states, items) === sig) return;
      if (into ? into.isConnected && !into.hidden && !pageRename.on : m && m.isConnected) pageMenuDraw(btn, into, pages, states, items, m);
    }).catch(() => {});
    return;
  }
  if (!into) { if (pageMenu.busy) return; pageMenu.busy = true; }          // a second click while it loads: one menu, not two
  const r = await wsApi("files").catch(() => ({ d: {} })).finally(() => { if (!into) pageMenu.busy = false; });
  const [pages, states, itemsOf] = take(r.d);
  pageMenuDraw(btn, into, pages, states, itemsOf);
}
// m0: the open dropdown drawn again in place (its spot, its search words and focus stay)
function pageMenuDraw(btn, into, pages, states, itemsOf, m0) {
  const ST = { ready: ["Ready", "AI built this page"], building: ["Building", "The AI is building this page now"], waiting: ["Not built yet", "A placeholder: ask the AI to build this page"] };
  const nReady = pages.filter((x) => (states[x] || "ready") === "ready").length;
  if (!into && !m0 && $("pgMenu")) $("pgMenu").remove();
  const m = into || m0 || document.createElement("div"); if (!into && !m0) { m.className = "menu pgmenu"; m.id = "pgMenu"; m.setAttribute("role", "menu"); }
  const q0 = m0 && m0.querySelector(".pgm-q input"), qv = q0 ? q0.value : "", qf = !!q0 && document.activeElement === q0;
  const ic = '<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M8 7L16 7" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="1.5"/><path d="M8 11L12 11" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="1.5"/><path d="M13 21.5V21C13 18.1716 13 16.7574 13.8787 15.8787C14.7574 15 16.1716 15 19 15H19.5M20 13.3431V10C20 6.22876 20 4.34315 18.8284 3.17157C17.6569 2 15.7712 2 12 2C8.22877 2 6.34315 2 5.17157 3.17157C4 4.34314 4 6.22876 4 10L4 14.5442C4 17.7892 4 19.4117 4.88607 20.5107C5.06508 20.7327 5.26731 20.9349 5.48933 21.1139C6.58831 22 8.21082 22 11.4558 22C12.1614 22 12.5141 22 12.8372 21.886C12.9044 21.8623 12.9702 21.835 13.0345 21.8043C13.3436 21.6564 13.593 21.407 14.0919 20.9081L18.8284 16.1716C19.4065 15.5935 19.6955 15.3045 19.8478 14.9369C20 14.5694 20 14.1606 20 13.3431Z" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="1.5"/></svg>';
  const home = '<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 12C3 7.75736 3 5.63604 4.31802 4.31802C5.63604 3 7.75736 3 12 3C16.2426 3 18.364 3 19.682 4.31802C21 5.63604 21 7.75736 21 12C21 16.2426 21 18.364 19.682 19.682C18.364 21 16.2426 21 12 21C7.75736 21 5.63604 21 4.31802 19.682C3 18.364 3 16.2426 3 12Z" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="1.5"/><path d="M3 9H21" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="1.5"/></svg>';
  const gear = '<svg viewBox="0 0 24 24" width="15" height="15" fill="none" aria-hidden="true"><path d="M15.5 12C15.5 13.933 13.933 15.5 12 15.5C10.067 15.5 8.5 13.933 8.5 12C8.5 10.067 10.067 8.5 12 8.5C13.933 8.5 15.5 10.067 15.5 12Z" stroke="currentColor" stroke-width="1.5"/><path d="M21.011 14.0965C21.5329 13.9558 21.7939 13.8854 21.8969 13.7508C22 13.6163 22 13.3998 22 12.9669V11.0332C22 10.6003 22 10.3838 21.8969 10.2493C21.7938 10.1147 21.5329 10.0443 21.011 9.90358C19.0606 9.37759 17.8399 7.33851 18.3433 5.40087C18.4817 4.86799 18.5509 4.60156 18.4848 4.44529C18.4187 4.28902 18.2291 4.18134 17.8497 3.96596L16.125 2.98673C15.7528 2.77539 15.5667 2.66972 15.3997 2.69222C15.2326 2.71472 15.0442 2.90273 14.6672 3.27873C13.208 4.73448 10.7936 4.73442 9.33434 3.27864C8.95743 2.90263 8.76898 2.71463 8.60193 2.69212C8.43489 2.66962 8.24877 2.77529 7.87653 2.98663L6.15184 3.96587C5.77253 4.18123 5.58287 4.28891 5.51678 4.44515C5.45068 4.6014 5.51987 4.86787 5.65825 5.40081C6.16137 7.3385 4.93972 9.37763 2.98902 9.9036C2.46712 10.0443 2.20617 10.1147 2.10308 10.2492C2 10.3838 2 10.6003 2 11.0332V12.9669C2 13.3998 2 13.6163 2.10308 13.7508C2.20615 13.8854 2.46711 13.9558 2.98902 14.0965C4.9394 14.6225 6.16008 16.6616 5.65672 18.5992C5.51829 19.1321 5.44907 19.3985 5.51516 19.5548C5.58126 19.7111 5.77092 19.8188 6.15025 20.0341L7.87495 21.0134C8.24721 21.2247 8.43334 21.3304 8.6004 21.3079C8.76746 21.2854 8.95588 21.0973 9.33271 20.7213C10.7927 19.2644 13.2088 19.2643 14.6689 20.7212C15.0457 21.0973 15.2341 21.2853 15.4012 21.3078C15.5682 21.3303 15.7544 21.2246 16.1266 21.0133L17.8513 20.034C18.2307 19.8187 18.4204 19.711 18.4864 19.5547C18.5525 19.3984 18.4833 19.132 18.3448 18.5991C17.8412 16.6616 19.0609 14.6226 21.011 14.0965Z" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/></svg>';
  const dots = '<svg viewBox="0 0 24 24" width="16" height="16" fill="currentColor" aria-hidden="true"><circle cx="5" cy="12" r="1.6"/><circle cx="12" cy="12" r="1.6"/><circle cx="19" cy="12" r="1.6"/></svg>';
  const nItem = pages.filter((x) => itemsOf[x]).length, nRows = pages.length - nItem + new Set(pages.filter((x) => itemsOf[x]).map((x) => itemsOf[x][0])).size;
  m.innerHTML = `<div class="pgm-h"><b>Pages</b><span class="pgm-r"><span class="pgm-n" title="${nReady - nItem} of ${pages.length - nItem} pages built${nItem ? ` · ${nItem} pages made by the CMS` : ""}">${nReady === pages.length ? nRows : `${nReady - nItem} of ${pages.length - nItem} ready`}</span><button type="button" class="pgm-add" title="Add a page" aria-label="Add a page"><svg viewBox="0 0 24 24" width="16" height="16" fill="none" aria-hidden="true"><path d="M12.001 4.00101V20.001" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="1.5"/><path d="M20.001 12.001L4.00098 12.001" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="1.5"/></svg></button></span></div>${nRows >= (GS.pgSearchMin || 7) ? `<label class="pgm-q"><svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" aria-hidden="true"><circle cx="11" cy="11" r="6.5"/><path d="M16 16l4 4"/></svg><input type="search" placeholder="Search pages" value="${esc(into ? into._pgq || "" : "")}" spellcheck="false" autocomplete="off" aria-label="Search pages"></label>` : ""}<div class="pgm-l">${(() => {
      const one = (p) => `<div class="pgi-w"><button class="pgi${p === Editor.page ? " on" : ""}" data-pg="${esc(p)}" role="menuitemradio">
      <span class="pgi-ic">${p === "index.html" ? home : ic}</span><span class="pgi-t"><b>${esc(GS.pgName(p))}${states[p] === "building" ? `<em class="pgst building" title="${ST.building[1]}">${ST.building[0]}</em>` : ""}</b><i>/${esc(p === "index.html" ? "" : p.replace(/\.html$/, ""))}</i></span>
      ${p === Editor.page ? '<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M5 14L8.5 17.5L19 6.5" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="1.5"/></svg>' : ""}</button><button class="pgi-set" data-pgset="${esc(p)}" title="Settings, duplicate, set as home" aria-label="More for ${esc(GS.pgName(p))}" aria-haspopup="menu">${dots}</button></div>`;
      // a CMS collection's item pages (blog posts …) are one design: one row for all of them (2026-11-08: "for CMS
      // pages, shouldn't we have one template page for that blog, why do I see all CMS item pages?")
      const groups = {}, order = [];
      for (const x of pages) { const g = itemsOf[x]; if (!g) continue; if (!groups[g[0]]) { groups[g[0]] = { label: g[1], pages: [] }; order.push(g[0]); } groups[g[0]].pages.push(x); }
      const cmsIc = '<svg viewBox="0 0 24 24" width="15" height="15" fill="none" aria-hidden="true"><ellipse cx="12" cy="5.5" rx="8" ry="3" stroke="currentColor" stroke-width="1.5"/><path d="M4 5.5V12c0 1.66 3.58 3 8 3s8-1.34 8-3V5.5M4 12v6.5c0 1.66 3.58 3 8 3s8-1.34 8-3V12" stroke="currentColor" stroke-width="1.5"/></svg>';
      const group = (n) => { const g = groups[n], on = g.pages.includes(Editor.page), first = on ? Editor.page : g.pages[0], folder = first.includes("/") ? first.slice(0, first.lastIndexOf("/") + 1) : "";
        return `<div class="pgi-w"><button class="pgi${on ? " on" : ""}" data-pg="${esc(first)}" role="menuitemradio" title="Every item's page is made from this one design: change it on any of them and they all follow">
          <span class="pgi-ic">${cmsIc}</span><span class="pgi-t"><b>${esc(g.label)}<em class="pgst" style="margin-left:6px">CMS layout</em></b><i>/${esc(folder)}… · ${g.pages.length} ${g.pages.length === 1 ? "item" : "items"}${on ? " · " + esc(GS.pgName(Editor.page)) : ""}</i></span>
          ${on ? '<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M5 14L8.5 17.5L19 6.5" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="1.5"/></svg>' : ""}</button><button class="pgi-set" data-pgcms="${esc(n)}" title="Edit the ${esc(g.label.toLowerCase())} in the CMS" aria-label="Edit ${esc(g.label)} in the CMS">${dots}</button></div>`; };
      const plain = pages.filter((x) => !itemsOf[x]);
      const done = plain.filter((x) => states[x] !== "waiting"), todo = plain.filter((x) => states[x] === "waiting");
      return done.map(one).join("") + order.map(group).join("") + (todo.length ? `<div class="pgm-sep"><span>Not built yet</span><i>${todo.length}</i></div><div class="pgm-todo">${todo.map(one).join("")}</div>
        <button class="pgm-build" type="button" data-pgbuild><span>✦</span>Ask the AI to build ${todo.length === 1 ? "it" : "them"}</button>` : "");
    })()}</div>
`;   // Add a page: the + next to the count at the top (2026-11-13), not at the end of a long list
  if (!into && !m0) {
    document.body.appendChild(m);
    const b = btn.getBoundingClientRect(); m.style.top = b.bottom + 8 + "px"; m.style.left = Math.max(8, Math.min(b.left - 8, innerWidth - m.offsetWidth - 8)) + "px";
  }
  if (q0) { const q1 = m.querySelector(".pgm-q input"); if (q1) { q1.value = qv; if (qf) q1.focus(); } }
  // the page switches at once (editor.js saves the page left in the background), so the top bar's name follows at once too
  m.querySelectorAll("[data-pg]").forEach((x) => { x.onclick = () => { if (into) setTimeout(() => refreshPagesPanel(), 450); else m.remove(); if (x.dataset.pg === Editor.page) return; $("pgSel").value = x.dataset.pg; $("pgSel").dispatchEvent(new Event("change")); $("barMid")._h = ""; bar(GS.me); };
    x.onpointerdown = (e) => { if (e.button === 0 && x.dataset.pg !== Editor.page && Editor.preload) Editor.preload(x.dataset.pg); }; });   // starts opening while pressed
  m.querySelectorAll("[data-pgset]").forEach((x) => x.onclick = (e) => { e.stopPropagation(); pageActs(x, x.dataset.pgset, { gear, home }); });
  // double-click a page's name to rename it (not Home: its address is always /, nor a CMS layout row)
  m.querySelectorAll(".pgi[data-pg]").forEach((x) => x.ondblclick = (e) => { const p = x.dataset.pg; if (p === "index.html" || itemsOf[p]) return; e.preventDefault(); pageRename(p); });
  m.querySelectorAll("[data-pgcms]").forEach((x) => x.onclick = (e) => { e.stopPropagation(); if (!into) m.remove(); if (window.CMS && CMS.open) CMS.open(x.dataset.pgcms); });
  m.querySelector(".pgm-add").onclick = (e) => { e.stopPropagation(); if (!into) m.remove(); addPage(); };
  // search (2026-11-15: "Add search option on the page dropdown and list page"): by name or address, as you type;
  // Enter opens the first match, Esc clears. The words stay while the list redraws (a save, another page)
  { const q = m.querySelector(".pgm-q input");
    if (q) {
      const run = () => { if (into) into._pgq = q.value; filterPages(m, q.value); };   // the list keeps its words; the dropdown starts empty
      q.oninput = run; q.onclick = (e) => e.stopPropagation(); q.onkeydown = (e) => { e.stopPropagation();
        if (e.key === "Escape" && q.value) { e.preventDefault(); q.value = ""; run(); }
        if (e.key === "Enter") { const f = [...m.querySelectorAll(".pgm-l .pgi[data-pg]")].find((x) => !x.closest(".pgi-w").hidden); if (f) f.click(); } };
      filterPages(m, q.value); if (!into && !m0) setTimeout(() => q.focus(), 30);
    } }
  const pb = m.querySelector("[data-pgbuild]");
  if (pb) pb.onclick = () => {                     // the placeholder pages, built next, in the site's own look
    const names = pages.filter((x) => states[x] === "waiting").map((x) => GS.pgName(x));
    if (!into) m.remove(); setPanel("chat"); document.body.classList.remove("chat-folded"); $("chatOpen").hidden = true;
    sendMsg(`Build the pages that aren't built yet: ${names.join(", ")}. Match the rest of the site (same header, footer, fonts, colours and style) with real content for this business.`);
  };
  return m;
}
// the Pages panel in the left box: opened from the rail, kept fresh while it shows (a building page turns ready by itself)
window.showPagesPanel = showPagesPanel;
function showPagesPanel(which) {
  const box = $(which === "blocks" ? "blocklist" : "pagelist"); if (!box || !window.Editor) return;
  if (document.body.classList.contains("cms-open") && window.CMS) CMS.close();
  if (!$("drawer").hidden) $("drawerClose").click();
  if (document.body.classList.contains("chat-folded")) { document.body.classList.remove("chat-folded"); $("chatOpen").hidden = true; }
  setPanel(which === "blocks" ? "blocks" : "pages");
}
const refreshPagesPanel = window.refreshPagesPanel = () => { const box = $("pagelist"); if (box && !box.hidden && !pageRename.on) pageMenu(null, box); };   // never while a name is being typed
setInterval(() => { if (!document.hidden) refreshPagesPanel(); }, 8000);
document.addEventListener("pointerdown", (e) => {
  const a = $("pgActs"); if (a && !a.contains(e.target) && !e.target.closest("[data-pgset]")) a.remove();
  const m = $("pgMenu"); if (m && !m.contains(e.target) && !e.target.closest("#pgBtn") && !e.target.closest("#pgActs")) m.remove();
});
// a page's own actions (2026-10-25): settings, duplicate, set as home, delete
function pageActs(btn, page, ic) {
  const was = $("pgActs"); if (was) { was.remove(); if (was._for === page) return; }
  const isHome = page === "index.html", sub = page.includes("/");
  const svg = (d) => `<svg viewBox="0 0 24 24" width="15" height="15" fill="none" aria-hidden="true">${d}</svg>`;
  const dup = svg('<path d="M9 15C9 12.1716 9 10.7574 9.87868 9.87868C10.7574 9 12.1716 9 15 9H16C18.8284 9 20.2426 9 21.1213 9.87868C22 10.7574 22 12.1716 22 15V16C22 18.8284 22 20.2426 21.1213 21.1213C20.2426 22 18.8284 22 16 22H15C12.1716 22 10.7574 22 9.87868 21.1213C9 20.2426 9 18.8284 9 16V15Z" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/><path d="M16.9999 9C16.9975 6.04291 16.9528 4.51121 16.092 3.46243C15.9258 3.25989 15.7401 3.07418 15.5376 2.90796C14.4312 2 12.7875 2 9.5 2C6.21252 2 4.56878 2 3.46243 2.90796C3.25989 3.07417 3.07418 3.25989 2.90796 3.46243C2 4.56878 2 6.21252 2 9.5C2 12.7875 2 14.4312 2.90796 15.5376C3.07417 15.7401 3.25989 15.9258 3.46243 16.092C4.51121 16.9528 6.04291 16.9975 9 16.9999" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/>');
  const house = svg('<path d="M3 11.9896V14.5C3 17.7998 3 19.4497 4.02513 20.4749C5.05025 21.5 6.70017 21.5 10 21.5H14C17.2998 21.5 18.9497 21.5 19.9749 20.4749C21 19.4497 21 17.7998 21 14.5V11.9896C21 10.3083 21 9.46773 20.6441 8.74005C20.2882 8.01237 19.6247 7.49628 18.2976 6.46411L16.2976 4.90855C14.2331 3.30285 13.2009 2.5 12 2.5C10.7991 2.5 9.76689 3.30285 7.70242 4.90855L5.70241 6.46411C4.37533 7.49628 3.71179 8.01237 3.3559 8.74005C3 9.46773 3 10.3083 3 11.9896Z" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/><path d="M15 17C14.2005 17.6224 13.1502 18 12 18C10.8498 18 9.79952 17.6224 9 17" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/>');
  const bin = svg('<path d="M19.5 5.5L18.8803 15.5251C18.7219 18.0864 18.6428 19.3671 18.0008 20.2879C17.6833 20.7431 17.2747 21.1273 16.8007 21.416C15.8421 22 14.559 22 11.9927 22C9.42312 22 8.1383 22 7.17905 21.4149C6.7048 21.1257 6.296 20.7408 5.97868 20.2848C5.33688 19.3626 5.25945 18.0801 5.10461 15.5152L4.5 5.5" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/><path d="M3 5.5H21M16.0557 5.5L15.3731 4.09173C14.9196 3.15626 14.6928 2.68852 14.3017 2.39681C14.215 2.3321 14.1231 2.27454 14.027 2.2247C13.5939 2 13.0741 2 12.0345 2C10.9688 2 10.436 2 9.99568 2.23412C9.8981 2.28601 9.80498 2.3459 9.71729 2.41317C9.32164 2.7167 9.10063 3.20155 8.65861 4.17126L8.05292 5.5" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/>');
  const a = document.createElement("div"); a.className = "menu pgacts"; a.id = "pgActs"; a._for = page; a.setAttribute("role", "menu");
  a.innerHTML = `<button role="menuitem" data-act="settings">${ic.gear}<span>Page settings</span></button>
    ${isHome ? "" : `<button role="menuitem" data-act="rename">${svg('<path d="M4 20h4L19 9l-4-4L4 16v4zM13.5 6.5l4 4" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/>')}<span>Rename</span></button>`}
    <button role="menuitem" data-act="duplicate">${dup}<span>Duplicate</span></button>
    ${isHome ? "" : `<button role="menuitem" data-act="home"${sub ? ' disabled title="Only pages in your site\'s main folder can be the home page."' : ""}>${house}<span>Set as home page</span></button>
    <div class="pga-sep"></div><button role="menuitem" class="pga-del" data-act="delete">${bin}<span>Delete page</span></button>`}`;
  document.body.appendChild(a);
  const b = btn.getBoundingClientRect();
  a.style.top = Math.min(b.top, innerHeight - a.offsetHeight - 8) + "px";
  a.style.left = (b.right + 8 + a.offsetWidth < innerWidth ? b.right + 8 : Math.max(8, b.right - a.offsetWidth)) + "px";
  a.querySelectorAll("[data-act]").forEach((x) => x.onclick = (e) => {
    e.stopPropagation(); a.remove(); const pm = $("pgMenu"); if (pm) pm.remove();
    if (!window.Editor) return;
    if (x.dataset.act === "rename") return pageRename(page);
    if (x.dataset.act === "settings") Editor.openPageSettings && Editor.openPageSettings(page); else Editor.pageAction && Editor.pageAction(x.dataset.act, page);
  });
}
// the page's name becomes a text box in its row; Enter saves, Esc or clicking away keeps the old name
function pageRename(page) {
  const row = document.querySelector(`.pgi[data-pg="${CSS.escape(page)}"]`), b = row && row.querySelector(".pgi-t b"); if (!b || !Editor.renamePage) return;
  const inp = document.createElement("input"); inp.className = "pgi-rn"; inp.value = GS.pgName(page); inp.maxLength = 60; inp.setAttribute("aria-label", "Page name");
  b.replaceWith(inp); inp.focus(); inp.select(); row.classList.add("renaming"); pageRename.on = true;
  ["click", "pointerdown", "dblclick"].forEach((t) => inp.addEventListener(t, (e) => e.stopPropagation()));
  let done = false;
  const end = async (save) => {
    if (done) return; done = true;
    const v = inp.value.trim();
    if (save && v && v !== GS.pgName(page)) { inp.disabled = true; await Editor.renamePage(page, v); }
    pageRename.on = false; row.classList.remove("renaming"); refreshPagesPanel();
  };
  inp.onkeydown = (e) => { e.stopPropagation(); if (e.key === "Enter") end(true); if (e.key === "Escape") end(false); };
  inp.onblur = () => end(true);
}
function filterPages(m, words) {
  const w = String(words || "").trim().toLowerCase().split(/\s+/).filter(Boolean), rows = [...m.querySelectorAll(".pgm-l .pgi-w")];
  rows.forEach((r) => { const t = (r.querySelector(".pgi-t") || r).textContent.toLowerCase(); r.hidden = !w.every((x) => t.includes(x)); });
  m.querySelectorAll(".pgm-sep, .pgm-build").forEach((x) => { x.hidden = !!w.length; });
  let none = m.querySelector(".pgm-none"); const any = rows.some((r) => !r.hidden);
  if (!any && w.length) { if (!none) { none = document.createElement("p"); none.className = "pgm-none"; m.querySelector(".pgm-l").appendChild(none); } none.textContent = `No pages match “${String(words || "").trim()}”.`; }
  else if (none) none.remove();
}
function addPage() {
  const w = document.createElement("div"); w.className = "dlg-wrap";
  // two kinds (2026-11-17, like Framer's New page / New CMS page): a page, or the one design every CMS item's page uses
  w.innerHTML = `<form class="dlg pgdlg" role="dialog" aria-modal="true"><h3>Add a page</h3>
    <div class="np-kind" role="tablist" aria-label="What kind of page" hidden><button type="button" role="tab" data-kind="page" aria-selected="true">Page</button><button type="button" role="tab" data-kind="cms" aria-selected="false">CMS item page</button></div>
    <div class="np-cms" hidden><p>One design for every item of a collection, like a page for each blog post. Pick the collection.</p><div class="np-colls"></div></div>
    <div class="np-plain"><p>A new page with your header and footer, ready to fill. Say what should be on it and the AI designs it in your site's style.</p>
    <label class="fld"><span>Page name</span><input id="npName" maxlength="60" placeholder="e.g. About us, Services, Contact" autocomplete="off"></label>
    <div class="np-sug">${["About", "Services", "Pricing", "Contact", "FAQ", "Blog"].map((x) => `<button type="button" data-sug="${x}">${x}</button>`).join("")}</div>
    <label class="fld"><span>What should be on it? <i>(optional)</i></span><textarea id="npWhat" rows="3" maxlength="800" placeholder="e.g. Our story, the team with photos, and our values"></textarea></label>
    <label class="np-chk"><input type="checkbox" id="npNav" checked> Add it to the menu</label></div>
    <div class="dlg-acts"><button type="button" class="btn sm" data-n>Cancel</button><button class="btn sm light" type="submit">Create page</button></div></form>`;
  document.body.appendChild(w);
  wsApi("cms").then((x) => (x && x.d) || {}).then((d) => {
    const cs = Object.entries((d && d.collections) || {}); if (!cs.length || !w.isConnected || !(GS.me && GS.me.cms_edit)) return;     // the CMS on this plan only
    const tabs = w.querySelector(".np-kind"); tabs.hidden = false;
    const pg = '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M14 3H7.5A2.5 2.5 0 0 0 5 5.5v13A2.5 2.5 0 0 0 7.5 21h9a2.5 2.5 0 0 0 2.5-2.5V8z"/><path d="M14 3v5h5M8.5 13h7M8.5 17h4"/></svg>';
    w.querySelector(".np-colls").innerHTML = cs.map(([n, c]) => `<button type="button" data-coll="${esc(n)}">${pg}<span><b>${esc(c.label || n)}</b><i>${c.path ? `Has item pages · /${esc(c.path.replace(/\{slug\}.*$/, ""))}… · open the design` : `${(c.items || []).length} item${(c.items || []).length === 1 ? "" : "s"} · no item pages yet`}</i></span></button>`).join("");
    const kind = (k) => { tabs.querySelectorAll("[data-kind]").forEach((b) => b.setAttribute("aria-selected", b.dataset.kind === k)); w.querySelector(".np-plain").hidden = k !== "page"; w.querySelector(".np-cms").hidden = k !== "cms"; w.querySelector("[type=submit]").hidden = k !== "page"; if (k === "page") name.focus(); };
    tabs.querySelectorAll("[data-kind]").forEach((b) => b.onclick = () => kind(b.dataset.kind));
    w.querySelectorAll("[data-coll]").forEach((b) => b.onclick = () => { w.remove(); if (window.CMS && CMS.itemPages) CMS.itemPages(b.dataset.coll); });
  }).catch(() => {});
  const name = w.querySelector("#npName"); setTimeout(() => name.focus(), 30);
  w.querySelectorAll("[data-sug]").forEach((b) => b.onclick = () => { name.value = b.dataset.sug; name.focus(); });
  const end = () => w.remove();
  w.querySelector("[data-n]").onclick = end; w.onclick = (e) => { if (e.target === w) end(); };
  w.querySelector("form").onsubmit = (e) => {
    e.preventDefault();
    const n = name.value.trim(); if (!n) { name.focus(); return; }
    const what = w.querySelector("#npWhat").value.trim(), nav = w.querySelector("#npNav").checked;
    end();
    if (window.Editor && Editor.newPage) return Editor.newPage(n, nav, what);       // made at once (2026-11-10), not left to the AI
  };
}

// ---------------- which AI answers: Claude (its models) or ChatGPT, both can be connected ----------------
const AI_OPTS = [
  { v: "claude", ai: "claude", name: "Claude", model: "Auto", hint: "Picks the right model for each step" },
  { v: "claude:opus", ai: "claude", name: "Claude", model: "Opus", hint: "Best for big changes and redesigns" },
  { v: "claude:sonnet", ai: "claude", name: "Claude", model: "Sonnet", hint: "Fast and smart for everyday edits" },
  { v: "claude:haiku", ai: "claude", name: "Claude", model: "Haiku", hint: "Quickest, for small text changes" },
  { v: "codex", ai: "codex", name: "ChatGPT", model: "Codex", hint: "Builds with your ChatGPT plan" },
  { v: "cursor", ai: "cursor", name: "Cursor", model: "Cursor", hint: "Builds with your Cursor plan" },
  { v: "copilot", ai: "copilot", name: "Copilot", model: "Copilot", hint: "Builds with your GitHub Copilot plan" },
];
const WIN = { five_hour: "5-hour limit", seven_day: "Weekly limit", seven_day_opus: "Weekly · Opus", seven_day_sonnet: "Weekly · Sonnet", primary: "Short limit", secondary: "Weekly limit" };
function whenReset(t) {
  if (!t) return "";
  const d = new Date((t > 1e12 ? t : t * 1000)), now = new Date(), h = (d - now) / 36e5;
  if (h <= 0) return "resets soon";
  return "resets " + (h < 20 ? d.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" }) : d.toLocaleDateString([], { weekday: "short", hour: "numeric" }));
}
// the customer's own plan limits, as their AI tool reports them (after its first reply here)
function usageBars(u, compact) {
  if (!u || !u.windows || !Object.keys(u.windows).length) return `<p class="ub-none">Usage shows after its first reply.</p>`;
  return Object.entries(u.windows).filter(([k]) => WIN[k]).map(([k, w]) => {
    const p = Math.max(0, Math.min(100, w.pct || 0)), cls = p >= 90 ? "hot" : p >= 70 ? "warm" : "";
    return `<div class="ub ${cls}${compact ? " sm" : ""}"><div class="ub-t"><span>${WIN[k]}</span><span>${Math.round(p)}% used${w.resets ? " · " + whenReset(w.resets) : ""}</span></div><div class="ub-bar"><i style="width:${p}%"></i></div></div>`;
  }).join("");
}
window.usageBars = usageBars;
// the workspace's AI state: the open site's, or the account's last known one (the new-site screen)
// the freshest copy: /api/me is read on every screen, the site's own status only while a site is open (2026-10-25:
// ChatGPT, just connected, didn't show on the new-site screen until a refresh)
const aiSt = () => { const me = GS.me && GS.me.ws && GS.me.ws.status, st = GS.st;
  if (me && me.ais && (!st || !st.ais || (GS.meAt || 0) >= (GS.stAt || 0))) return me;
  return (st && st.ais) ? st : (me || {}); };
function aiPick() {
  const st = aiSt(), ais = st.ais || {};
  let v = ""; try { v = localStorage.getItem("gsw_ai") || ""; } catch (e) {}
  const o = AI_OPTS.find((x) => x.v === v);
  if (o && (ais[o.ai] || !st.ais)) return o.v;
  return AI_KEYS.find((a) => ais[a]) || (st.agent || "claude");
}
// two of them: under the chat box, and on the new-site screen (connected AIs only there)
const PICKERS = [{ btn: "aiPick", menu: "aiMenu", connect: true }, { btn: "aiPick2", menu: "aiMenu2", connect: false }];
function renderAiPick() {
  const ais = aiSt().ais || {}, o = AI_OPTS.find((x) => x.v === aiPick()) || AI_OPTS[0], bai = !!aiSt().bilvo_ai;
  const html = `<span class="aidot ${bai ? "bilvo" : o.ai}"></span>${bai ? "Bilvo AI" : o.name}<span class="aim">${!bai && o.ai === "claude" && o.model !== "Auto" ? o.model : ""}</span><svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M18 9.00005C18 9.00005 13.5811 15 12 15C10.4188 15 6 9 6 9" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="1.5"/></svg>`;
  PICKERS.forEach((p) => {
    const b = $(p.btn); if (!b) return;
    if (b._h !== html) { b.innerHTML = html; b._h = html; }
    if (p.btn === "aiPick") b.hidden = !anyAi(ais);
    if (!$(p.menu).hidden) drawAiMenu(p);
  });
}
// The AI picker (2026-10-26: five AIs, "make the dropdown much easier"): one plain list. Each connected AI is one
// row, a click builds with it; the chosen one shows a tick, Claude's model as small pills and its plan usage under it.
// AIs not connected yet sit below under "Add another AI", each with one Connect button.
const AI_TICK = '<svg class="air-tick" viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M5 14L8.5 17.5L19 6.5" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="1.6"/></svg>';
const USAGE_AIS = ["claude", "codex"];        // the AI tools that tell us how much of the plan is used
const aiLogo = (a) => `<span class="ailogo ${a}" aria-hidden="true">${aiName(a)[0]}</span>`;
// What the AI remembers (2026-11-10): the site's lasting instructions, sent with every request; the customer sees
// and edits them here (one line each)
const memRow = (p) => p.connect && GS.me && GS.me.notes ? `<div class="aim-mem"><button type="button" class="linkbtn" data-aimem>What the AI remembers about this site</button></div>` : "";
async function aiMemory() {
  const r = await wsApi("notes");
  if (!r.ok) return gsAlert("Couldn't open the AI's notes right now. Please try again in a moment.");
  let val = ((r.d && r.d.notes) || []).join("\n");
  const grab = (e) => { if (e.target && e.target.id === "aiMemT") val = e.target.value; };
  document.addEventListener("input", grab, true);
  const ok = await gsConfirm("Lasting instructions the AI follows on every change, one per line. The AI adds to these when you tell it something that should stick; you can change or remove any of them.",
    { title: "What the AI remembers", yes: "Save", tone: "edit", html: `<textarea id="aiMemT" class="gsd-ta" rows="8" spellcheck="true" placeholder="e.g. Never use green&#10;Our phone number is 555-0101">${esc(val)}</textarea>` });
  document.removeEventListener("input", grab, true);
  if (!ok) return;
  const notes = val.split("\n").map((x) => x.trim()).filter(Boolean);
  const s = await wsApi("notes", jpost({ notes }));
  if (!s.ok || (s.d && s.d.error)) return gsAlert("Couldn't save the notes. Please try again.");
  if (window.toast) toast(notes.length ? "Saved. The AI follows these on every change." : "Notes cleared.");
}
function drawAiMenu(p) {
  p = p || PICKERS[0];
  const st = aiSt(), ais = st.ais || {}, cur = aiPick(), u = st.usage || {};
  const curAi = (AI_OPTS.find((x) => x.v === cur) || AI_OPTS[0]).ai;
  const on = AI_KEYS.filter((a) => ais[a]), off = AI_KEYS.filter((a) => !ais[a]);
  const models = (a) => a !== "claude" ? "" : `<div class="air-models" role="radiogroup" aria-label="Claude model">${AI_OPTS.filter((o) => o.ai === "claude")
    .map((o) => `<button type="button" class="air-m${o.v === cur ? " on" : ""}" data-ai="${o.v}" role="radio" aria-checked="${o.v === cur}" title="${esc(o.hint)}">${o.model}</button>`).join("")}</div>
    <p class="air-hint">${esc((AI_OPTS.find((o) => o.v === cur) || AI_OPTS[0]).hint)}</p>`;
  const row = (a) => {
    const sel = a === curAi, I = AI_INFO[a];
    return `<div class="air${sel ? " on" : ""}"><button type="button" class="air-main" data-ai="${a === "claude" && sel ? cur : a}" role="menuitemradio" aria-checked="${sel}">
      ${aiLogo(a)}<span class="air-t"><b>${I.name}</b><i>${sel ? "Building with this" : esc(I.hint)}</i></span>${sel ? AI_TICK : ""}</button>
      ${sel ? models(a) + (USAGE_AIS.includes(a) ? `<div class="air-u">${usageBars(u[a], true)}</div>` : "") : ""}</div>`;
  };
  const add = st.signin_off || webAI() ? (p.connect && !st.claude_key ? `<div class="aim-add"><p class="aimenu-h">Use your own API key</p><p class="air-hint" style="padding:0 12px 10px">Add an Anthropic API key in <button type="button" class="linkbtn" data-goset style="padding:0">Settings → AI tools</button>.</p></div>` : "")
    : p.connect && off.length ? `<div class="aim-add"><p class="aimenu-h">Add another AI</p>${off.map((a) => `<div class="air off${aiSoon(a) ? " is-soon" : ""}">${aiLogo(a)}<span class="air-t"><b>${AI_INFO[a].name}</b><i>${esc(AI_INFO[a].plan)}</i></span>
      ${aiSoon(a) ? SOON : `<button type="button" class="air-c" data-aiconnect="${a}">Connect</button>`}</div>`).join("")}</div>` : "";
  if (st.bilvo_ai) {          // Bilvo AI: only when none of their own AI is connected (it disappears the moment one is)
    const brow = `<div class="air on"><button type="button" class="air-main" data-ai="claude" role="menuitemradio" aria-checked="true">
      <span class="ailogo bilvo" aria-hidden="true">B</span><span class="air-t"><b>Bilvo AI</b><i>Included in your plan · picks the right model for each job</i></span>${AI_TICK}</button></div>`;
    $(p.menu).innerHTML = `<p class="aimenu-h">Build with</p><div class="aim-list">${brow}</div>${add.replace("Add another AI", "Or use your own AI")}${memRow(p)}`;
    return;
  }
  $(p.menu).innerHTML = `<p class="aimenu-h">Build with</p><div class="aim-list">${on.map(row).join("")}</div>${add}${memRow(p)}`;
}
PICKERS.forEach((p) => {
  if (!$(p.btn)) return;
  $(p.btn).onclick = (e) => { e.stopPropagation(); const m = $(p.menu); m.hidden = !m.hidden; if (!m.hidden) drawAiMenu(p); };
  $(p.menu).onclick = (e) => {
    e.stopPropagation();
    if (e.target.closest("[data-goset]")) { $(p.menu).hidden = true; return go("#/settings/ai"); }
    if (e.target.closest("[data-aimem]")) { $(p.menu).hidden = true; return aiMemory(); }
    const c = e.target.closest("[data-aiconnect]");
    if (c) { $(p.menu).hidden = true; return connectAi(c.dataset.aiconnect); }
    const o = e.target.closest("[data-ai]");
    if (!o) return;
    const model = o.classList.contains("air-m");
    try { localStorage.setItem("gsw_ai", o.dataset.ai); } catch (x) {}
    if (model) { drawAiMenu(p); renderAiPick(); return; }      // a model: the menu stays open, so the choice is seen
    $(p.menu).hidden = true; renderAiPick();
  };
});
document.addEventListener("click", (e) => { PICKERS.forEach((p) => { const m = $(p.menu); if (m && !m.hidden && !e.target.closest(".aip-wrap")) m.hidden = true; }); });
// connect the other AI tool too: its own sign-in opens in the chat, the connected one keeps working
async function connectAi(ai) {
  if (webAI() && !((aiSt().own || {})[ai])) return go("#/settings/ai");      // web: no plan sign-in, only Bilvo AI or a key
  GS.aiStage = "start"; GS.st.signed_in = false; GS.st.agent = ai; renderTop();
  await wsApi("connect", jpost(inMacApp() ? { ai, desktop: 1 } : { ai }));
  try { localStorage.setItem("gsw_ai", ai); } catch (x) {}
  tick();
}
window.connectAi = connectAi;
const AI_ROLE_NAMES = { claude: "Claude", codex: "ChatGPT", cursor: "Cursor", copilot: "Copilot" };
// Reconnect on an expired sign-in: the Mac app signs in again right here; the web builder opens Settings → AI (Bilvo AI, a key)
document.addEventListener("click", (e) => { const b = e.target.closest && e.target.closest("[data-reconnect]"); if (!b) return; e.preventDefault(); connectAi(b.dataset.reconnect); });
$("composer").onsubmit = (e) => { e.preventDefault(); sendMsg($("input").value); };
$("input").addEventListener("keydown", (e) => { if (e.key === "Enter" && !e.shiftKey && !e.isComposing) { e.preventDefault(); sendMsg($("input").value); } });
// hidden (a panel covers the chat): it measures 0 and would shrink to a cut-off sliver (2026-10-25), so its own size stays
const autosize = () => { const i = $("input"); i.style.height = "auto"; if (!i.offsetParent || !i.scrollHeight) { i.style.height = ""; return renderComposer(); } i.style.height = Math.min(i.scrollHeight, 200) + "px"; i.style.overflowY = i.scrollHeight > 200 ? "auto" : "hidden"; renderComposer(); };
$("input").addEventListener("input", autosize);
// shown again after a panel covered it: sized again, so a long draft isn't left as one cut-off row
if (window.ResizeObserver) { let wasHidden = false; new ResizeObserver(() => { const i = $("input"), h = !i.offsetParent; if (wasHidden && !h) autosize(); wasHidden = h; }).observe($("input")); }
// a Stop on the "Making your changes" card itself (QA report 2026-11-14 #2: no way to cancel while the AI works): the same as the chat's Stop
document.addEventListener("click", (e) => { const b = e.target.closest && e.target.closest("[data-livestop]"); if (!b) return; e.preventDefault(); b.disabled = true; b.textContent = "Stopping…"; $("stop").onclick(); });
$("stop").onclick = async () => {
  // stopping the first build leaves a half-finished site, so ask first (2026-10-22); stopping an edit doesn't ask
  if (!(GS.st || {}).ai_away && !(GS.st || {}).handed_over && !(await gsConfirm("Your site is only part way built. If you stop now, you can edit what is there, and Bilvo finishes the rest (keeping your changes) when you carry on.",
    { title: "Stop building your site?", yes: "Stop building", no: "Keep building", danger: true, safe: true }))) return;
  // the first build stops the same way as the card's Stop (2026-10-27: this button only halted the AI, so the build was never
  // marked stopped — no editing, no "Build stopped" card, still "in progress" for us); stopping an edit only halts the AI
  const first = (GS.st || {}).project && !(GS.st || {}).handed_over;
  await wsApi(first ? "build/pause" : "chat/stop", { method: "POST" }); pollChat(); if (first) tick();
};
$("msgs").addEventListener("click", (e) => {
  const send = e.target.closest("[data-send]"); if (send) return sendMsg(send.dataset.send);
  const card = e.target.closest(".qcard"); if (!card || card.classList.contains("done")) return;
  const qs = [...card.querySelectorAll(".q")];
  const c = e.target.closest(".choice");
  if (c) {
    if (qs.length === 1) { c.classList.add("on"); return sendMsg(c.dataset.c); }      // one question: answer at once
    c.parentElement.querySelectorAll(".choice").forEach((x) => x.classList.toggle("on", x === c));
    if (/type it|i'll type|i will type|write it|my own words/i.test(c.dataset.c)) {   // they want to type: put the cursor there
      const t = c.closest(".q").dataset.title.split(/[,?]/)[0];
      $("input").value = ($("input").value ? $("input").value + "\n" : "") + t + ": "; autosize(); $("input").focus();
    }
    const n = card.querySelectorAll(".choice.on").length;
    card.querySelector(".q-prog").textContent = n === qs.length ? "All answered" : `${n} of ${qs.length} answered · the rest: AI decides`;
    card.querySelector(".q-send").disabled = !n;
    return;
  }
  if (e.target.closest(".q-send")) {
    // the AI gets each question with its answer; unanswered ones are left to it
    const text = qs.map((q) => `${q.dataset.title} → ${(q.querySelector(".choice.on") || {}).dataset?.c || "Let AI decide"}`).join("\n");
    const typed = $("input").value.trim();                       // anything they typed goes along with the answers
    sendMsg(text + (typed ? "\n\n" + typed : ""));
  }
});

// uploads from the composer (paperclip or drop) — 2026-10-24: photos, PDFs, Word and text files the AI reads and takes
// notes from. Safe limits here (a message) and in the workspace (each file's kind and size, the site's total).
// 2026-11-10: at most 5 photos in one message, each at most 5 MB (the workspace checks the same, so nothing gets round it)
const UP_KINDS = /\.(jpe?g|png|webp|gif|pdf|docx|txt|md|csv|json)$/i, UP_MAX_FILES = 10, UP_MAX_MB = 60, UP_MAX_IMGS = 5;
const UP_IMG = /\.(jpe?g|png|webp|gif)$/i, UP_TXT = /\.(txt|md|csv|json)$/i;
const upCap = (n) => UP_IMG.test(n) ? 5 : UP_TXT.test(n) ? 0.25 : /\.docx$/i.test(n) ? 15 : 20;      // MB per file, by kind
async function upload(files) {
  if (!GS.ws || !GS.ws.running) return;
  const chips = [...$("upChips").querySelectorAll("span.up")], have = chips.length, bad = [], ok = [];   // uploads still running count too
  let imgs = chips.filter((c) => UP_IMG.test(c.dataset.name || "")).length;
  for (const f of files) {
    if (!UP_KINDS.test(f.name)) bad.push(f.name + ": this kind of file can't be added");
    else if (f.size > upCap(f.name) * 1024 * 1024) bad.push(`${f.name}: over ${upCap(f.name) < 1 ? "250 KB" : upCap(f.name) + " MB"}`);
    else if (UP_IMG.test(f.name) && imgs >= UP_MAX_IMGS) { if (!bad.some((b) => b.startsWith("At most 5 photos"))) bad.push(`At most ${UP_MAX_IMGS} photos in one message (send these first, then add more)`); }
    else { if (UP_IMG.test(f.name)) imgs++; ok.push(f); }
  }
  if (have + ok.length > UP_MAX_FILES) { bad.push(`At most ${UP_MAX_FILES} files in one message (send these first, then add more)`); ok.splice(Math.max(0, UP_MAX_FILES - have)); }
  let total = 0; const fit = ok.filter((f) => (total += f.size) <= UP_MAX_MB * 1024 * 1024);
  if (fit.length < ok.length) bad.push(`Files in one message can add up to ${UP_MAX_MB} MB`);
  for (const f of fit) {
    // a photo shows as itself (2026-11-12: "When I paste or upload any image, show the image preview here"): a small
    // picture with a spinner while it uploads and × to take it back; other files stay a name
    const pic = UP_IMG.test(f.name) || /^image\//.test(f.type || ""), url = pic ? URL.createObjectURL(f) : "";
    // "loading" until the workspace has it: Send waits for that (the old check looked for a chip with no name, and every chip
    // had one from the start, so a message could go before its file — 2026-11-12 bug sweep)
    const chip = document.createElement("span"); chip.className = pic ? "up up-img loading" : "up loading"; chip.dataset.name = f.name;
    if (pic) { chip.title = "Uploading " + f.name + "…"; chip.innerHTML = `<img src="${url}" alt=""><span class="up-spin spin"></span>`; }
    else chip.textContent = "Uploading " + f.name + "…";
    $("upChips").appendChild(chip);
    const drop = () => { chip.remove(); if (url) URL.revokeObjectURL(url); };
    const send_ = () => fetch(`${P}/w/${GS.ws.id}/api/upload?name=${encodeURIComponent(f.name)}`, { method: "POST", body: f, headers: { "X-GSW": "1", ...siteHdr() }, credentials: "same-origin" });
    let r = await send_().catch(() => null);
    for (let i = 0; r && r.status === 429 && i < 5; i++) { await new Promise((ok) => setTimeout(ok, 3000)); r = await send_().catch(() => null); }   // busy: a short wait, then again
    if (!r) { drop(); bad.push(f.name + ": couldn't be added (check your connection)"); continue; }
    const d = await r.json().catch(() => ({}));
    if (r.ok && d.saved) {
      chip.dataset.name = d.saved; chip.classList.remove("loading");
      if (pic) { chip.title = d.saved; chip.innerHTML = `<img src="${url}" alt="${esc(d.saved)}"><button type="button" class="up-x" aria-label="Remove ${esc(d.saved)} from this message">×</button>`; }
      else chip.innerHTML = `${d.kind === "image" ? "🖼" : "📄"} ${esc(d.saved)}<button type="button" class="up-x" aria-label="Remove from this message">×</button>`;
      chip.querySelector(".up-x").onclick = () => { drop(); renderComposer(); wsApi("upload/remove", jpost({ name: d.saved })); };   // taken back: deleted, never sent
    } else { drop(); bad.push(d.message || f.name + ": couldn't be added"); }
  }
  if (bad.length) gsAlert(bad.join("\n"), { title: bad.length === 1 ? "One file wasn't added" : "Some files weren't added" });
  renderComposer();
}
$("attach").onchange = (e) => { upload([...e.target.files]); e.target.value = ""; };
["chat", "agentPane"].forEach((id) => { const z = $(id); if (!z) return;
  z.addEventListener("dragover", (e) => e.preventDefault());
  z.addEventListener("drop", (e) => { e.preventDefault(); upload([...e.dataTransfer.files]); }); });
// paste copied files or a screenshot straight into the message box (2026-10-24); plain text pastes as before
$("input").addEventListener("paste", (e) => {
  const fs = [...((e.clipboardData && e.clipboardData.files) || [])];
  if (!fs.length) return;
  // Word, Excel and Sheets put text AND a picture of it on the clipboard: the text is what was meant
  if (fs.every((f) => /^image\//.test(f.type)) && (e.clipboardData.getData("text/plain") || "").trim()) return;
  e.preventDefault();
  upload(fs.map((f, i) => f.name && !/^image\.(png|jpe?g|gif|webp)$/i.test(f.name) ? f
    : new File([f], `pasted-${Date.now()}${fs.length > 1 ? "-" + (i + 1) : ""}.${(f.type.split("/")[1] || "png").replace("jpeg", "jpg")}`, { type: f.type })));
});

// ---------------- workspace actions ----------------
async function wake(auto) {
  $("chatTop").innerHTML = ""; $("chatTop")._h = ""; GS.wakeFailed = false;
  if (!auto) { GS.autoWake = Date.now(); $("vWs").classList.add("ws-opening"); }
  let r; try { r = await api("/api/ws/start", { method: "POST" }); } catch (e) { r = { ok: false }; }
  // an automatic try that fails gets one quiet retry; after that a plain "couldn't open" with a button
  if (!r.ok) { if (auto && !GS.wakeRetried) GS.wakeRetried = true; else { GS.wakeFailed = true; GS.wakeRetried = false; } }
  else GS.wakeRetried = false;
  GS.termLoaded = false; tick();
}

// ---------------- Unsplash: one click (Bilvo is the sign-in app), on the start screen and in the chat ----------------
const UNS_LOGO = `<svg viewBox="0 0 32 32" width="18" height="18" aria-hidden="true"><path fill="currentColor" d="M10 9V0h12v9H10zm12 5h10v18H0V14h10v9h12v-9z"/></svg>`;
// GS.popup = the sign-in pop-up the builder opened last (editor.js uses it too): the only window we take messages from.
// Sealed preview frames ({gsw:"site"}, opaque origin) and any other page fail this check and are ignored.
function connectUnsplash() { GS.popup = window.open(P + "/oauth/unsplash/start", "gsw_unsplash", "width=560,height=760"); }
window.addEventListener("message", (e) => {
  if (!GS.popup || e.source !== GS.popup || e.origin !== location.origin || !e.data || e.data.provider !== "unsplash") return;
  if (!e.data.ok && e.data.message) gsAlert(e.data.message, { title: "Unsplash didn't connect" });
  tick();
});
// Unsplash: the customer's AI tool signs in to Unsplash itself. One click opens Unsplash, they click Authorize,
// and paste back the address that tab ends on. Already in their Claude account? Then nothing is shown at all.
const CLAUDE_UNSPLASH = "https://claude.ai/directory/unsplash";
// one switch for every Unsplash entry point (2026-11-10: "Hide unsplash modal for now"; true brings it back). Settings →
// Photos reads it too, so its Connect never leads to a card that is switched off (fresh-account check 2026-11-19).
window.UNS_CARD_ON = false;
function renderUnsplash(m) {
  const u = m.unsplash || {};
  const row = $("unsRow"); if (row) row.hidden = true;            // needs the workspace, so it lives in the chat
  // this site's AI is Claude and Claude is signed in (2026-10-24: never show the photos bar to a ChatGPT user)
  const claudeOn = (st) => st.ais ? !!st.ais.claude && (st.agent || "claude") === "claude" : st.agent === "claude";
  let card = $("unsCard");
  // connected on claude.ai while we waited: close the tab we opened for it and say so here
  if (u.connected && GS.unsStage === "claude") {
    try { if (GS.unsWin && !GS.unsWin.closed) GS.unsWin.close(); } catch (e) {}
    GS.unsWin = null; GS.unsStage = "done"; window.focus();
    GS.titleHold = Date.now() + 8000; document.title = "✓ Unsplash connected";   // easy to spot among tabs
    if (card) { card.innerHTML = `<span class="uns-logo">${UNS_LOGO}</span><div class="uns-txt"><b>Unsplash connected</b><span>Bilvo will pick real photos for your site.</span></div>`; card._h = ""; setTimeout(() => card.remove(), 4000); }
    return;
  }
  const want = window.UNS_CARD_ON && m.ws && m.ws.running && m.ws.status && m.ws.status.signed_in && !u.connected && !GS.unsDismissed && (!u.skipped || GS.unsForce)
    && claudeOn(m.ws.status);                                       // Unsplash works through Claude only: shown only to a Claude user
  if (!want) { if (card && GS.unsStage !== "done") card.remove(); return; }
  const stage = GS.unsStage || "start";
  const viaClaude = m.ws && m.ws.status && m.ws.status.ais ? m.ws.status.ais.claude : (m.ws && m.ws.status && (m.ws.status.agent || "claude") === "claude");
  const html = stage === "claude"
    ? `<span class="uns-logo">${UNS_LOGO}</span><div class="uns-txt"><b>Finish on Claude's page</b><span class="uns-step">Click <b>Connect</b>, then <b>Allow</b> on Unsplash, then come back to this tab. It updates by itself.</span>
       <span class="uns-wait"><span class="spin"></span> Waiting for Unsplash… <button class="linkbtn" id="unsAgain">Open the page again</button></span></div><button class="ibtn" id="unsX" aria-label="Not now">✕</button>`
    : stage === "start"
    ? `<span class="uns-logo">${UNS_LOGO}</span><div class="uns-txt"><b>Get better photos using Unsplash</b><span>Connect your free Unsplash account so Bilvo can pick real photos for you.</span></div>
       <button class="btn sm light" id="unsGo">Connect</button><button class="ibtn" id="unsX" aria-label="Not now">✕</button>`
    : `<span class="uns-logo">${UNS_LOGO}</span><div class="uns-txt"><b>Almost there</b><span>Click <b>Authorize</b> on Unsplash. That tab then shows "can't be reached": copy its address and paste it here.</span>
       <div class="paste-row" style="margin-top:8px"><input id="unsUrl" placeholder="Paste the address here" autocomplete="off" spellcheck="false"><button class="btn sm light" id="unsDone">Finish</button></div>
       <p class="err" id="unsErr" hidden></p></div><button class="ibtn" id="unsX" aria-label="Not now">✕</button>`;
  if (!card) { card = document.createElement("div"); card.id = "unsCard"; card.className = "uns-card"; $("chatTop").after(card); }
  if (card._h === html) return;
  card.innerHTML = html; card._h = html;
  $("unsX").onclick = () => { GS.unsDismissed = true; card.remove(); };
  const openClaude = () => {
    // claude.ai can't be shown inside the builder or closed by it (its own security settings), so it opens in a tab
    GS.unsWin = window.open(CLAUDE_UNSPLASH, "_blank");
    wsApi("unsplash/watch", { method: "POST" });                  // the workspace checks every few seconds now
  };
  const again = $("unsAgain"); if (again) again.onclick = openClaude;
  const go = $("unsGo");
  if (go && viaClaude) go.onclick = () => { openClaude(); GS.unsStage = "claude"; renderUnsplash(GS.me); };
  else if (go) go.onclick = async () => {
    go.disabled = true; go.textContent = "Opening…";
    const win = waitTab("Unsplash");
    const r = await wsApi("unsplash/start", { method: "POST" });
    if (!r.ok || !r.d.url) { if (win) win.close(); go.disabled = false; go.textContent = "Try again"; return; }
    if (win) win.location = r.d.url; else window.open(r.d.url, "_blank");
    GS.unsStage = "paste"; renderUnsplash(GS.me);
  };
  const done = $("unsDone"), inp = $("unsUrl");
  if (inp) inp.onpaste = () => setTimeout(() => done.click(), 50);
  if (done) done.onclick = async () => {
    const url = inp.value.trim(), err = $("unsErr");
    if (!/^https?:\/\/(localhost|127\.0\.0\.1)/.test(url)) { err.textContent = "Copy the address of the tab that says \"can't be reached\"."; err.hidden = false; return; }
    done.disabled = true; done.textContent = "Connecting…";
    const r = await wsApi("unsplash/finish", jpost({ url }));
    if (r.d.ok) { GS.unsStage = "done"; card.innerHTML = `<span class="uns-logo">${UNS_LOGO}</span><div class="uns-txt"><b>Unsplash connected</b><span>Bilvo will pick real photos for your site.</span></div>`; setTimeout(() => card.remove(), 4000); return tick(); }
    done.disabled = false; done.textContent = "Finish"; GS.unsStage = "start";
    err.textContent = "That didn't go through. Click ✕ and try Connect again."; err.hidden = false;
  };
}

// ---------------- sign in + new site ----------------
// 2026-11-18 the owner "Yes, remove it": the connection-code button left the sign-in page (server /api/connect/* stays); guarded so a
// missing button can never stop startup
if ($("btnConnect")) $("btnConnect").onclick = async () => {
  const b = $("btnConnect"); b.disabled = true;
  const win = waitTab("Bilvo sign-in");
  const r = await api("/api/connect/start", { method: "POST" });
  if (!r.ok) { b.disabled = false; if (win) win.close(); gsAlert("Bilvo is not reachable right now. Please try again."); return; }
  if (!safeUrl(r.d.link)) { b.disabled = false; if (win) win.close(); return; }
  if (win) win.location = r.d.link;
  $("userCode").textContent = r.d.user_code; $("connectLink").href = r.d.link; $("connectWait").hidden = false;
  const poll = async () => {
    const q = await api("/api/connect/poll", { method: "POST" });
    if (q.d.state === "ok") return tick();
    if (q.d.state === "waiting") return setTimeout(poll, (r.d.interval || 5) * 1000);
    b.disabled = false; $("connectWait").hidden = true;
    gsAlert(q.d.state === "access_denied" ? "The connection was cancelled." : q.d.state === "not_invited" ? "The Bilvo Builder is in private beta and this account isn't invited yet. We'll email you when it opens." : "That took too long. Please click Connect again.");
  };
  setTimeout(poll, 3000);
};
$("btnKeep").onclick = async () => { if (GS.me && GS.me.new_site) await api("/api/ws/keep", { method: "POST" }); go("#/"); };
// import: the button also stays off until "this is my website" is ticked (2026-12-03); see createReady
function impGate() { createReady(); }
$("impOwnBox").addEventListener("change", impGate);
$("btnCreate").onclick = async () => {
  const b = $("btnCreate"), e = $("createErr"); e.hidden = true;
  const prompt = $("prompt").value.trim(), imp = newPickVal("mode") === "import", url = $("impUrl").value.trim(), zip = imp && GS.impZip && GS.impZip.zip ? GS.impZip : null;
  if (imp && GS.impZip && !zip) { e.textContent = "Your ZIP is still uploading. Start the import when it's done."; e.hidden = false; return; }
  if (imp) {
    if (!zip && !/^(https?:\/\/)?([a-z0-9-]+\.)+[a-z]{2,}(\/\S*)?$/i.test(url)) { e.textContent = "Type your website's address, e.g. yourbusiness.com"; e.hidden = false; $("impUrl").focus(); return; }
    if (!$("impOwnBox").checked) { e.textContent = "Please tick the box to confirm it's your website."; e.hidden = false; $("impOwnBox").closest("label").classList.add("shake"); setTimeout(() => $("impOwnBox").closest("label").classList.remove("shake"), 500); return; }
  } else if (newPickVal("mode") === "figma") {
    const fu = $("figUrl").value.trim();
    if (!window.Figma || !Figma.LINK.test(fu)) { e.textContent = "Paste the link of your Figma design (in Figma: Share → Copy link)."; e.hidden = false; $("figUrl").focus(); return; }
    if (!Figma.connected()) return Figma.open(() => { figNote(); if (Figma.connected()) $("btnCreate").click(); });
  } else if (newPickVal("mode") === "blank") {
    // Start from scratch (2026-11-07): no AI, no description; the name is optional
    b.disabled = true; b.textContent = "Creating…";
    await gsSavesFirst();
    const r0 = await inLine(() => api("/api/ws", jpost({ mode: "blank", name: prompt.slice(0, 60), agent: (document.querySelector('input[name="agent"]:checked') || {}).value || "claude" })), () => {}, 200);
    b.disabled = false; b.textContent = BOX.blank.btn;
    if (!r0.ok) {
      if (r0.d.error === "plan_limit") return planLimit(e, r0.d);
      e.textContent = r0.d.message || (r0.d.error === "ai_busy" ? "Your AI is still working on another site. Start this one when it's done." : "Something went wrong. Please try again."); e.hidden = false; return;
    }
    GS.pendingFirst = null; GS.blankAt = Date.now();      // never the AI sign-in card while the blank site is made
    if (window.Collab) Collab.forget();
    GS.ws = null; GS.mode = null; document.body.classList.remove("mode-builder"); placeAcct(); $("canvas").hidden = true; $("prompt").value = "";
    const d0 = document.querySelector('input[name="bmode"][value="design"]'); if (d0) { d0.checked = true; renderNewPicks(); }
    if (window.setTabSite) setTabSite(r0.d.site || "");
    Dash.reset(); return go("#/site");
  } else if (prompt.length < 3) { e.textContent = "Tell us a little about your business first."; e.hidden = false; return; }
  const small = !$("pickSmall").hidden, ai = small ? aiPick() : "";
  const agent = small ? ai.split(":")[0] : (document.querySelector('input[name="agent"]:checked') || {}).value || "claude";
  try { localStorage.setItem("gsw_agent", agent);        // the chat's AI picker follows the AI the site was started with (2026-10-30:
    if (!small && (localStorage.getItem("gsw_ai") || "").split(":")[0] !== agent) localStorage.setItem("gsw_ai", agent); } catch (x) {}   // chose Claude, chat said ChatGPT)
  b.disabled = true; b.textContent = "Starting…";
  const tplPick = newPickVal("mode") === "template";
  if (tplPick && !GS.tpl) { b.disabled = false; b.textContent = "Fill this template"; return tplGallery(); }
  const figPick = newPickVal("mode") === "figma";
  const mode = imp ? "import" : tplPick ? "template" : figPick ? "figma" : (document.querySelector('input[name="bmode"]:checked') || {}).value === "quick" ? "quick" : "";
  await gsSavesFirst();
  const r = await inLine(() => api("/api/ws", jpost(imp ? (zip ? { prompt, agent, ai, mode, zip: zip.zip, own: true } : { prompt, agent, ai, mode, url, own: true }) : tplPick ? { prompt, agent, ai, mode, template: GS.tpl.id }
    : figPick ? { prompt, agent, ai, mode, figma: $("figUrl").value.trim() } : { prompt, agent, ai, mode })), () => {}, 90);
  b.disabled = false; b.textContent = BOX[imp ? "import" : tplPick ? "template" : figPick ? "figma" : "build"].btn; impGate();
  if (!r.ok) {
    if (r.d.error === "plan_limit" || r.d.error === "import_limit") return planLimit(e, r.d);
    if (r.d.error === "zip") zipReset();             // an expired upload: choose the file again
    e.textContent = r.d.message || (r.d.error === "ai_busy" ? "Your AI is still working on another site. Start this one when it's done." : "Something went wrong. Please try again."); e.hidden = false; return;
  }
  GS.blankAt = 0;                       // an AI site: its connect card shows as always
  GS.startedAt = Date.now(); GS.startedSite = null;   // the builder (and its loading animation) opens at once, never the old chat screen first
  GS.pendingFirst = imp ? "Import my website: " + (zip ? zip.name : url.replace(/^https?:\/\//i, "")) + (prompt ? "\n" + prompt : "") : prompt;
  if (imp) { $("impUrl").value = ""; $("impOwnBox").checked = false; zipReset(); impGate(); }
  if (tplPick) GS.tpl = null;          // shown in the new chat right away, until the workspace's own first message arrives
  if (window.Collab) Collab.forget();
  GS.ws = null; GS.mode = null; document.body.classList.remove("mode-builder"); placeAcct(); $("canvas").hidden = true; $("prompt").value = "";
  const d_ = document.querySelector('input[name="bmode"][value="design"]'); if (d_) { d_.checked = true; renderNewPicks(); }   // the next new site starts on Build with Bilvo
  Dash.reset(); go("#/site");
};
try { const a = localStorage.getItem("gsw_agent"); if (a) { const i = document.querySelector(`input[name="agent"][value="${a}"]`); if (i) i.checked = true; } } catch (e) {}

// the new-site box (2026-10-24): which AI plan and how to build sit in the box as small pills, like the chat bar
const CHEV = '<svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M18 9.00005C18 9.00005 13.5811 15 12 15C10.4188 15 6 9 6 9" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="1.5"/></svg>';
const TICK = '<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M5 14L8.5 17.5L19 6.5" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="1.5"/></svg>';
const NEWPICKS = {
  plan: { input: "agent", title: "Which AI plan do you have?", opts: [
    { v: "claude", name: "Claude", hint: "Pro or Max plan", dot: "claude" },
    { v: "codex", name: "ChatGPT", hint: "Plus or Pro plan · builds with Codex", dot: "codex" },
    { v: "cursor", name: "Cursor", hint: "Your Cursor plan", dot: "cursor" },
    { v: "copilot", name: "Copilot", hint: "Your GitHub Copilot plan", dot: "copilot" }] },
  mode: { input: "bmode", title: "How should we build it?", opts: [
    { v: "design", name: "Build with Bilvo", hint: "A professional design, checked by our design reviews",
      ic: '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M15 2L15.5387 4.39157C15.9957 6.42015 17.5798 8.00431 19.6084 8.46127L22 9L19.6084 9.53873C17.5798 9.99569 15.9957 11.5798 15.5387 13.6084L15 16L14.4613 13.6084C14.0043 11.5798 12.4202 9.99569 10.3916 9.53873L8 9L10.3916 8.46127C12.4201 8.00431 14.0043 6.42015 14.4613 4.39158L15 2Z" stroke="currentColor" stroke-linejoin="round" stroke-width="1.5"/><path d="M7 12L7.38481 13.7083C7.71121 15.1572 8.84275 16.2888 10.2917 16.6152L12 17L10.2917 17.3848C8.84275 17.7112 7.71121 18.8427 7.38481 20.2917L7 22L6.61519 20.2917C6.28879 18.8427 5.15725 17.7112 3.70827 17.3848L2 17L3.70827 16.6152C5.15725 16.2888 6.28879 15.1573 6.61519 13.7083L7 12Z" stroke="currentColor" stroke-linejoin="round" stroke-width="1.5"/></svg>' },
    { v: "blank", name: "Start from scratch", hint: "A blank page you design yourself. No AI needed", ic: '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><rect x="3.5" y="3.5" width="17" height="17" rx="3.5"/><path d="M12 8.5v7M8.5 12h7"/></svg>' },
    { v: "quick", name: "Default AI Build", hint: "Your AI designs it on its own. Faster, simpler look",
      ic: '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M5.22576 11.3294L12.224 2.34651C12.7713 1.64397 13.7972 2.08124 13.7972 3.01707V9.96994C13.7972 10.5305 14.1995 10.985 14.6958 10.985H18.0996C18.8729 10.985 19.2851 12.0149 18.7742 12.6706L11.776 21.6535C11.2287 22.356 10.2028 21.9188 10.2028 20.9829V14.0301C10.2028 13.4695 9.80048 13.015 9.3042 13.015H5.90035C5.12711 13.015 4.71494 11.9851 5.22576 11.3294Z" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="1.5"/></svg>' },
    { v: "figma", name: "From Figma", hint: "Your own Figma design, built as a website you can edit here", ic: '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M8.5 2h3.5v6.5H8.5a3.25 3.25 0 0 1 0-6.5z"/><path d="M12 2h3.5a3.25 3.25 0 0 1 0 6.5H12z"/><path d="M8.5 8.5H12V15H8.5a3.25 3.25 0 0 1 0-6.5z"/><circle cx="15.5" cy="11.75" r="3.25"/><path d="M8.5 15H12v3.25A3.25 3.25 0 1 1 8.5 15z"/></svg>' },
    { v: "template", name: "Start from a template", hint: "Pick a finished design; your AI adds your words, colours and photos. Fastest",
      ic: '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="3" width="7" height="9" rx="1.5"/><rect x="14" y="3" width="7" height="5" rx="1.5"/><rect x="14" y="12" width="7" height="9" rx="1.5"/><rect x="3" y="16" width="7" height="5" rx="1.5"/></svg>' },
    { v: "import", name: "Import my website", hint: "Bring your live site in, tidy and editable",
      ic: '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M16.9504 12.1817C17.1981 12.814 16.5076 13.5726 15.1267 15.0899C13.6702 16.6902 12.9201 17.4904 12 17.5C11.0799 17.4904 10.3298 16.6902 8.87331 15.0899C7.49239 13.5726 6.80193 12.814 7.04964 12.1817C7.05868 12.1586 7.06851 12.1359 7.0791 12.1135C7.34928 11.542 8.24477 11.5029 10 11.5002V4.99998C10 4.53501 10 4.30253 10.0511 4.11179C10.1898 3.59414 10.5941 3.1898 11.1118 3.05111C11.3025 3 11.535 3 12 3C12.4649 3 12.6974 3 12.8882 3.05111C13.4058 3.1898 13.8102 3.59414 13.9489 4.11179C14 4.30253 14 4.53501 14 4.99998V11.5002C15.7552 11.5029 16.6507 11.542 16.9209 12.1135C16.9315 12.1359 16.9413 12.1586 16.9504 12.1817Z" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="1.5"/><path d="M5.00006 21H19.0001" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="1.5"/></svg>' }] },
};
const newPickVal = (k) => (document.querySelector(`input[name="${NEWPICKS[k].input}"]:checked`) || {}).value || NEWPICKS[k].opts[0].v;
// "Import my website" (2026-10-24): the box asks for the address, a short promise it's theirs, and says what's left
// "Start from a template" (2026-10-24): the demos as finished designs; the AI only writes the customer's words
async function tplGallery() {
  if (document.querySelector(".tpl-wrap") || GS.tplOpening) return;          // one gallery at a time
  const opener = document.activeElement; GS.tplOpening = true;
  let list = GS.tplList;
  if (!list) { const r = await api("/api/templates"); list = r.ok ? r.d.templates || [] : null; if (list && list.length) GS.tplList = list; }
  GS.tplOpening = false;
  if (!list) { gsAlert("The templates didn't load. Please try again in a moment."); return; }
  const kinds = [...new Set(list.flatMap((t) => t.kind || []))].sort();
  // the picker (2026-10-25: "too many buttons, not focused"): a card is one click to choose; Preview is a small
  // link that shows on hover; the chosen one carries the brand tick
  const w = document.createElement("div"); w.className = "dlg-wrap tpl-wrap";
  // Hugeicons "view" (eye), the builder's own icon family
  const EYE = '<svg viewBox="0 0 24 24" width="15" height="15" fill="none" aria-hidden="true"><path d="M21.544 11.045C21.848 11.4713 22 11.6845 22 12C22 12.3155 21.848 12.5287 21.544 12.955C20.1779 14.8706 16.6892 19 12 19C7.31078 19 3.8221 14.8706 2.45604 12.955C2.15201 12.5287 2 12.3155 2 12C2 11.6845 2.15201 11.4713 2.45604 11.045C3.8221 9.12944 7.31078 5 12 5C16.6892 5 20.1779 9.12944 21.544 11.045Z" stroke="currentColor" stroke-width="1.5"/><path d="M15 12C15 10.3431 13.6569 9 12 9C10.3431 9 9 10.3431 9 12C9 13.6569 10.3431 15 12 15C13.6569 15 15 13.6569 15 12Z" stroke="currentColor" stroke-width="1.5"/></svg>';
  const TICK2 = '<svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg>';
  w.innerHTML = `<div class="dlg tpl-dlg" role="dialog" aria-modal="true" aria-label="Pick a template">
    <div class="tpl-top"><div><h3>Pick a template</h3><p>A finished design. Your AI adds your words, brand colours, fonts and photos, and hides what you don't need.</p></div>
      <button class="tpl-x" data-x aria-label="Close"><svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M18 6 6 18M6 6l12 12"/></svg></button></div>
    <div class="tpl-bar"><label class="tpl-search"><svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><circle cx="11" cy="11" r="7"/><path d="M20 20l-3.5-3.5"/></svg><input class="tpl-q" placeholder="Search by business: dental, restaurant, law, SaaS…" spellcheck="false" aria-label="Search templates"></label>
      <div class="tpl-kwrap"><button type="button" class="tpl-ka l" aria-label="Scroll categories left" hidden>‹</button><div class="tpl-kinds"><button class="on" data-k="">All <i>${list.length}</i></button>${kinds.map((k) => `<button data-k="${esc(k)}">${esc(k.replace(/-/g, " "))}</button>`).join("")}</div><button type="button" class="tpl-ka r" aria-label="Scroll categories right" hidden>›</button></div></div>
    <div class="tpl-grid"></div></div>`;
  document.body.appendChild(w);
  let kind = "", q = "";
  const draw = () => {
    const rows = list.filter((t) => (!kind || (t.kind || []).includes(kind)) && (!q || (t.style + " " + t.name + " " + (t.best_for || []).join(" ") + " " + (t.kind || []).join(" ") + " " + t.summary).toLowerCase().includes(q)));
    w.querySelector(".tpl-grid").innerHTML = rows.length ? rows.map((t) => { const on = GS.tpl && GS.tpl.id === t.id;
      return `<div class="tpl-card${on ? " on" : ""}"><button type="button" class="tpl-pickbtn" data-use="${esc(t.id)}" aria-label="Use the ${esc(t.name)} template">
          <span class="tpl-img"><img loading="lazy" alt="" src="${P}/api/templates/${esc(t.id)}/thumb.jpg"><span class="tpl-use">${on ? "Chosen" : "Use template"}</span></span>
          <span class="tpl-meta"><b>${esc(t.name)}</b><span>${esc((t.best_for || []).slice(0, 2).join(", "))}</span></span></button>
        ${on ? `<span class="tpl-tick">${TICK2}</span>` : ""}
        <a class="tpl-pv" href="${P}/tpl/${esc(t.id)}/index.html" target="_blank" rel="noopener" title="Preview" aria-label="Preview ${esc(t.name)} in a new tab">${EYE}</a></div>`; }).join("")
      : `<p class="tpl-none">No templates match. Try another word.</p>`;
  };
  draw();
  const end = () => { w.remove(); document.removeEventListener("keydown", key, true); renderNewPicks(); try { (opener && opener.isConnected ? opener : $("prompt")).focus(); } catch (x) {} };
  const key = (e) => { if (e.key === "Escape") { e.preventDefault(); end(); } };
  document.addEventListener("keydown", key, true); w._kill = end;
  w.querySelector("[data-x]").onclick = end; w.onclick = (e) => { if (e.target === w) end(); };
  w.querySelector(".tpl-q").oninput = (e) => { q = e.target.value.trim().toLowerCase(); draw(); };
  // the category row scrolls with a mouse too (team report 2026-11-07: only a trackpad could reach the right side): the
  // wheel moves it sideways, and arrows show at an end that has more
  const kr = w.querySelector(".tpl-kinds"), kl = w.querySelector(".tpl-ka.l"), kR = w.querySelector(".tpl-ka.r");
  const kArrows = () => { const max = kr.scrollWidth - kr.clientWidth; kl.hidden = kr.scrollLeft <= 2; kR.hidden = kr.scrollLeft >= max - 2; };
  kr.addEventListener("wheel", (e) => { if (kr.scrollWidth <= kr.clientWidth || Math.abs(e.deltaX) > Math.abs(e.deltaY)) return; e.preventDefault(); kr.scrollLeft += e.deltaY; }, { passive: false });
  kr.addEventListener("scroll", kArrows, { passive: true });
  kl.onclick = () => kr.scrollBy({ left: -kr.clientWidth * 0.7, behavior: "smooth" }); kR.onclick = () => kr.scrollBy({ left: kr.clientWidth * 0.7, behavior: "smooth" });
  requestAnimationFrame(kArrows); window.addEventListener("resize", kArrows);
  w.querySelector(".tpl-kinds").onclick = (e) => { const b = e.target.closest("[data-k]"); if (!b) return; kind = b.dataset.k; w.querySelectorAll(".tpl-kinds button").forEach((x) => x.classList.toggle("on", x === b)); draw(); };
  w.querySelector(".tpl-grid").onclick = (e) => {
    if (e.target.closest(".tpl-pv")) return;                     // Preview opens in a new tab, nothing chosen
    const b = e.target.closest("[data-use]"); if (!b) return;
    GS.tpl = list.find((t) => t.id === b.dataset.use); const i = document.querySelector('input[name="bmode"][value="template"]'); if (i) i.checked = true;
    end(); $("prompt").focus();
  };
  setTimeout(() => w.querySelector(".tpl-q").focus(), 30);
}

// The Templates page (2026-11-12: "Add templates here. When they click, show the full template list in the right
// side, don't show in a modal. User can check live link of the template or can get started with a template as it is"):
// every template on the page itself, with Live preview, Use template (the AI adds your words) and Start as it is
// Templates page (2026-11-13): a category dropdown (most templates first, with its own search), the designs mixed so
// one skill's templates never sit together, and two small windows: "Start as it is" and "Customize with AI"
const TPL_WORDS = { ai: "AI", saas: "SaaS", seo: "SEO", ppc: "PPC", hr: "HR", b2b: "B2B", pr: "PR" };
const tplKindName = (k) => String(k).split(/[-_ ]+/).map((w, i) => TPL_WORDS[w.toLowerCase()] || (i ? w : w.charAt(0).toUpperCase() + w.slice(1))).join(" ");
function tplMix(L) {                               // round-robin over the skills, in a fixed (seeded) order: the same each visit
  const h = (x) => { let n = 2166136261; for (const c of String(x)) n = Math.imul(n ^ c.charCodeAt(0), 16777619); return n >>> 0; };
  const g = {}; L.forEach((t) => { const k = t.style || t.id; (g[k] = g[k] || []).push(t); });
  const groups = Object.entries(g).sort((a, b) => h(a[0]) - h(b[0])).map(([, a]) => a.sort((p, q) => h(p.id) - h(q.id)));
  const out = []; for (let i = 0; out.length < L.length; i++) groups.forEach((a) => { if (a[i]) out.push(a[i]); });
  return out;
}
// the window for one template: kind "asis" (start it exactly as it looks) or "ai" (tell the AI about your business)
function tplModal(t, kind, o = {}) {
  if (document.querySelector(".tpm-wrap")) return Promise.resolve(null);      // a quick second click never opens a second window
  return new Promise((done) => {
    const ai = kind === "ai", w = document.createElement("div"); w.className = "dlg-wrap tpm-wrap";
    w.innerHTML = `<div class="tpm" role="dialog" aria-modal="true" aria-labelledby="tpmT">
      <button type="button" class="tpm-x" data-n aria-label="Close"><svg viewBox="0 0 24 24" width="16" height="16" fill="none" aria-hidden="true"><path d="M18.9991 19L5 5.00098" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="1.5"/><path d="M19 5L5.00092 18.999" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="1.5"/></svg></button>
      <a class="tpm-shot" href="${P}/tpl/${esc(t.id)}/index.html" target="_blank" rel="noopener" title="Live preview (new tab)"><img alt="" src="${P}/api/templates/${esc(t.id)}/thumb.jpg"><span class="tpm-live"><svg viewBox="0 0 24 24" width="13" height="13" fill="none" aria-hidden="true"><path d="M21.544 11.045C21.848 11.4713 22 11.6845 22 12C22 12.3155 21.848 12.5287 21.544 12.955C20.1779 14.8706 16.6892 19 12 19C7.31078 19 3.8221 14.8706 2.45604 12.955C2.15201 12.5287 2 12.3155 2 12C2 11.6845 2.15201 11.4713 2.45604 11.045C3.8221 9.12944 7.31078 5 12 5C16.6892 5 20.1779 9.12944 21.544 11.045Z" stroke="currentColor" stroke-width="1.5"/><path d="M15 12C15 10.3431 13.6569 9 12 9C10.3431 9 9 10.3431 9 12C9 13.6569 10.3431 15 12 15C13.6569 15 15 13.6569 15 12Z" stroke="currentColor" stroke-width="1.5"/></svg>Live preview</span></a>
      <div class="tpm-b">
        <h3 id="tpmT">${ai ? "Customize " + esc(t.name) : "Start with " + esc(t.name)}</h3>
        <p>${ai ? "Tell the AI about your business. It keeps this design and adds your words, colours and photos." : "Exactly as it looks. Change anything in the editor."}</p>
        ${ai ? `<textarea class="tpm-in" rows="4" maxlength="4000" placeholder="e.g. Brightside Dental, a family dentist in Denver. Online booking, 3 dentists, warm and friendly."></textarea><p class="tpm-err" hidden></p>` : ""}
        <div class="tpm-acts"><button type="button" class="gd-b quiet" data-n>Cancel<kbd>Esc</kbd></button><button type="button" class="gd-b main" data-y>${ai ? `<svg viewBox="0 0 24 24" width="15" height="15" fill="none" aria-hidden="true"><path d="M15 2L15.5387 4.39157C15.9957 6.42015 17.5798 8.00431 19.6084 8.46127L22 9L19.6084 9.53873C17.5798 9.99569 15.9957 11.5798 15.5387 13.6084L15 16L14.4613 13.6084C14.0043 11.5798 12.4202 9.99569 10.3916 9.53873L8 9L10.3916 8.46127C12.4201 8.00431 14.0043 6.42015 14.4613 4.39158L15 2Z" stroke="currentColor" stroke-linejoin="round" stroke-width="1.5"/><path d="M7 12L7.38481 13.7083C7.71121 15.1572 8.84275 16.2888 10.2917 16.6152L12 17L10.2917 17.3848C8.84275 17.7112 7.71121 18.8427 7.38481 20.2917L7 22L6.61519 20.2917C6.28879 18.8427 5.15725 17.7112 3.70827 17.3848L2 17L3.70827 16.6152C5.15725 16.2888 6.28879 15.1573 6.61519 13.7083L7 12Z" stroke="currentColor" stroke-linejoin="round" stroke-width="1.5"/></svg>Customize with AI` : "Start my site"}</button></div>
        ${window.BILVO_OSS ? "" : `<p class="tpm-fine">Uses 1 of your plan's websites.</p>`}
      </div></div>`;
    document.body.appendChild(w);
    const ta = w.querySelector(".tpm-in"), err = w.querySelector(".tpm-err"), prev = document.activeElement;
    const end = (v) => { w.remove(); document.removeEventListener("keydown", key, true); try { prev && prev.focus(); } catch (e) {} done(v); };
    const yes = () => {
      if (!ai) return end(true);
      const v = ta.value.trim();
      if (v.length < 3) { err.textContent = "Tell the AI a little about your business first."; err.hidden = false; ta.focus(); return; }
      end(v);
    };
    const key = (e) => {
      if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); end(null); }
      else if (e.key === "Enter" && document.activeElement && document.activeElement.closest && document.activeElement.closest("[data-n]")) { e.preventDefault(); end(null); }   // Enter on Cancel / ✕ cancels
      else if (e.key === "Enter" && (!ai || e.metaKey || e.ctrlKey)) { e.preventDefault(); yes(); }
    };
    document.addEventListener("keydown", key, true); w._kill = () => end(null);
    w.querySelectorAll("[data-n]").forEach((b) => b.onclick = () => end(null));
    w.querySelector("[data-y]").onclick = yes;
    w.onclick = (e) => { if (e.target === w) end(null); };
    if (ta) { ta.oninput = () => { err.hidden = true; }; setTimeout(() => ta.focus(), 30); } else setTimeout(() => w.querySelector(o.link ? ".tpm-x" : "[data-y]").focus(), 30);   // opened by an outside link: a stray Enter cancels
  });
}
async function tplPage(m) {
  const grid = $("tplvGrid"); if (!grid) return;
  if (!GS.tplList) { grid.innerHTML = `<div class="tplv-card dskel"></div>`.repeat(6);
    const r = await api("/api/templates"); if (r.ok && r.d.templates && r.d.templates.length) GS.tplList = r.d.templates; }
  const raw = GS.tplList;
  if (!raw) { useTplDone(); grid.innerHTML = `<p class="tpl-none">The templates didn't load. <button class="btn sm" data-tplv-retry>Try again</button></p>`;
    grid.querySelector("[data-tplv-retry]").onclick = () => tplPage(m); return; }
  const list = GS.tplMixed && GS.tplMixed.src === raw ? GS.tplMixed.list : (GS.tplMixed = { src: raw, list: tplMix(raw) }).list;
  const asis = !!m.tpl_asis;
  const count = {}; list.forEach((t) => (t.kind || []).forEach((k) => { count[k] = (count[k] || 0) + 1; }));
  const kinds = Object.keys(count).sort((a, b) => count[b] - count[a] || tplKindName(a).localeCompare(tplKindName(b)));   // most templates first
  $("tplvSub").textContent = window.BILVO_OSS ? `${list.length} free starter designs. Preview any of them live, or start with one as it is.` : `${list.length} finished designs. Preview any of them live, start with one as it is, or customize one with AI.`;
  const st = GS.tplv = GS.tplv || { kind: "", q: "" };
  const EYE = '<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M2.5 12S6 5 12 5s9.5 7 9.5 7-3.5 7-9.5 7S2.5 12 2.5 12Z"/><circle cx="12" cy="12" r="3"/></svg>';
  const SPARK = '<svg viewBox="0 0 24 24" width="15" height="15" fill="none" aria-hidden="true"><path d="M15 2L15.5387 4.39157C15.9957 6.42015 17.5798 8.00431 19.6084 8.46127L22 9L19.6084 9.53873C17.5798 9.99569 15.9957 11.5798 15.5387 13.6084L15 16L14.4613 13.6084C14.0043 11.5798 12.4202 9.99569 10.3916 9.53873L8 9L10.3916 8.46127C12.4201 8.00431 14.0043 6.42015 14.4613 4.39158L15 2Z" stroke="currentColor" stroke-linejoin="round" stroke-width="1.5"/><path d="M7 12L7.38481 13.7083C7.71121 15.1572 8.84275 16.2888 10.2917 16.6152L12 17L10.2917 17.3848C8.84275 17.7112 7.71121 18.8427 7.38481 20.2917L7 22L6.61519 20.2917C6.28879 18.8427 5.15725 17.7112 3.70827 17.3848L2 17L3.70827 16.6152C5.15725 16.2888 6.28879 15.1573 6.61519 13.7083L7 12Z" stroke="currentColor" stroke-linejoin="round" stroke-width="1.5"/></svg>';
  // the category dropdown
  const cb = $("tplvCat"), cm = $("tplvCatM"), cq = $("tplvCatQ"), cl = $("tplvCatList");
  const catList = () => {
    const q = cq.value.trim().toLowerCase(), ks = kinds.filter((k) => !q || tplKindName(k).toLowerCase().includes(q));
    cl.innerHTML = (q ? "" : `<button type="button" role="option" class="${st.kind ? "" : "on"}" data-k=""><span>All categories</span><i>${list.length}</i></button>`)
      + ks.map((k) => `<button type="button" role="option" class="${st.kind === k ? "on" : ""}" data-k="${esc(k)}"><span>${esc(tplKindName(k))}</span><i>${count[k]}</i></button>`).join("")
      + (ks.length || !q ? "" : `<p class="tplv-catnone">No category called “${esc(cq.value.trim())}”</p>`);
  };
  const catOpen = (on) => { cm.hidden = !on; cb.setAttribute("aria-expanded", String(on)); cb.classList.toggle("open", on); if (on) { cq.value = ""; catList(); setTimeout(() => cq.focus(), 20); } };
  const catLabel = () => { $("tplvCatL").textContent = st.kind ? tplKindName(st.kind) : "All categories"; $("tplvCatN").textContent = st.kind ? count[st.kind] || 0 : ""; cb.classList.toggle("set", !!st.kind); };
  cb.onclick = (e) => { e.stopPropagation(); catOpen(cm.hidden); };
  cm.onclick = (e) => { e.stopPropagation(); const b = e.target.closest("[data-k]"); if (!b) return; st.kind = b.dataset.k; catOpen(false); draw(); };
  cq.oninput = catList;
  cq.onkeydown = (e) => { if (e.key === "Enter") { e.preventDefault(); const f = cl.querySelector("[data-k]"); if (f) f.click(); } if (e.key === "Escape") { e.stopPropagation(); catOpen(false); cb.focus(); } };
  if (!GS.tplvDoc) { GS.tplvDoc = true; document.addEventListener("click", (e) => { const m_ = $("tplvCatM"); if (m_ && !m_.hidden && !e.target.closest("#tplvCatW")) { m_.hidden = true; $("tplvCat").setAttribute("aria-expanded", "false"); $("tplvCat").classList.remove("open"); } }); }
  if (st.kind && !count[st.kind]) st.kind = "";
  const draw = () => {
    catLabel();
    const rows = list.filter((t) => (!st.kind || (t.kind || []).includes(st.kind)) && (!st.q || (t.style + " " + t.name + " " + (t.best_for || []).join(" ") + " " + (t.kind || []).join(" ") + " " + (t.summary || "")).toLowerCase().includes(st.q)));
    // minimal, like Wix (2026-11-14: "Too many buttons here"): the picture and the name; Use template and Preview show
    // over the picture on hover (on a phone, a tap opens the preview, whose top bar has the buttons)
    grid.innerHTML = rows.length ? rows.map((t) => `<article class="tplv-card">
        <div class="tplv-img" data-tplv-view="${esc(t.id)}"><img loading="lazy" alt="" src="${P}/api/templates/${esc(t.id)}/thumb.jpg">
          <div class="tplv-hov"><button type="button" class="tplv-b main" ${asis ? `data-tplv-asis` : `data-tplv-use`}="${esc(t.id)}">Use template</button><button type="button" class="tplv-b" data-tplv-view="${esc(t.id)}">Preview</button></div></div>
        <div class="tplv-meta"><b>${esc(t.name)}</b><span>${esc((t.best_for || []).slice(0, 3).join(", ") || (t.kind || []).map(tplKindName).join(", "))}</span></div></article>`).join("")
      : `<p class="tpl-none">No templates match. Try another word${st.kind ? ` or <button class="linkbtn" data-tplv-all>all categories</button>` : ""}.</p>`;
  };
  draw();
  $("tplvQ").value = st.q;
  $("tplvQ").oninput = (e) => { st.q = e.target.value.trim().toLowerCase(); draw(); };
  const startAi = async (t, o) => {                 // Customize with AI: their details here, then the build starts
      const words = await tplModal(t, "ai", o); if (!words) return;
      GS.tpl = t; const i = document.querySelector('input[name="bmode"][value="template"]'); if (i) i.checked = true;
      go("#/new"); GS.newStep = "form"; renderNewPicks(); $("prompt").value = words;
      setTimeout(() => $("btnCreate").onclick(), 30);   // the same start as the New site window (its errors show there)
  };
  const startAsis = async (t, as, o) => {
    if (as && as.disabled) return;
    if (!await tplModal(t, "asis", o)) return;
    as = as || document.createElement("button");
    as.disabled = true; const was = as.textContent; as.textContent = "Starting…";
    let agent = "claude"; try { agent = localStorage.getItem("gsw_agent") || "claude"; } catch (x) {}
    await gsSavesFirst();
    const r = await api("/api/ws", jpost({ prompt: t.name + " template", agent, mode: "template", template: t.id, asis: true }));
    as.disabled = false; as.textContent = was;
    if (!r.ok) {
      if (r.d.error === "plan_limit" && r.d.limit === "projects") return gsUpgrade(r.d.message, { plan: r.d.next_plan });
      if (r.d.error === "plan_limit") return gsAlert(r.d.message || "You've used all the websites on your plan. Upgrade to add more, or delete a site you don't need.");
      return gsAlert(r.d.message || (r.d.error === "full" ? "We're very busy right now. Please try again in a minute." : "Something went wrong. Please try again."));
    }
    GS.pendingFirst = null; GS.blankAt = Date.now();  // no AI start: never the AI sign-in card while it opens
    if (window.Collab) Collab.forget();
    GS.ws = null; GS.mode = null; document.body.classList.remove("mode-builder"); placeAcct(); $("canvas").hidden = true;
    Dash.reset(); go("#/site");
  };
  const byId = (id) => list.find((x) => x.id === id);
  if (USE_TPL.id) {                                 // came from a "Use template" link: that template's start window, once
    const t = byId(USE_TPL.id); useTplDone();
    if (t && !document.querySelector(".tpm-wrap")) setTimeout(() => { if (location.hash === "#/templates") (asis ? startAsis(t, null, { link: true }) : startAi(t, { link: true })); }, 0);
  }
  grid.onclick = (e) => {
    if (e.target.closest("[data-tplv-all]")) { st.kind = ""; return draw(); }
    const use = e.target.closest("[data-tplv-use]"); if (use) { const t = byId(use.dataset.tplvUse); if (t) startAi(t); return; }
    const as = e.target.closest("[data-tplv-asis]"); if (as) { const t = byId(as.dataset.tplvAsis); if (t) startAsis(t, as); return; }
    const pv = e.target.closest("[data-tplv-view]"); if (pv) { const t = byId(pv.dataset.tplvView); if (t) tplPreview(t, { asis, startAi, startAsis }); }
  };
}

// a template's live preview inside Bilvo, with a top bar like Wix (2026-11-14: "We need a top bar like Wix on every
// template preview so that user can start using the template easily without getting lost"): back to Templates, the name,
// Desktop / Tablet / Phone, and the two ways to start
function tplPreview(t, o) {
  const old = $("tplPv"); if (old) old.remove();
  const MARK = '<svg viewBox="0 0 100 100" width="26" height="26" aria-hidden="true"><rect width="100" height="100" rx="26" fill="#1E3BFF"/><polygon points="23,19 54,19 67,32 67,46 36,46 23,33" fill="#FFD60A"/><polygon points="23,52 66,52 79,65 79,83 36,83 23,70" fill="#FFFFFF"/></svg>';
  const DEV = { desktop: ['<rect x="3" y="4" width="18" height="12" rx="2"/><path d="M8 20h8M12 16v4"/>', "Desktop", ""], tablet: ['<rect x="5" y="3" width="14" height="18" rx="2"/><path d="M11 18h2"/>', "Tablet", "820px"], phone: ['<rect x="7" y="3" width="10" height="18" rx="2"/><path d="M11 18h2"/>', "Phone", "390px"] };
  const w = document.createElement("div"); w.id = "tplPv"; w.className = "tplpv"; w.setAttribute("role", "dialog"); w.setAttribute("aria-label", "Preview of " + t.name);
  w.innerHTML = `<header class="tplpv-bar">
      <div class="tplpv-l"><button type="button" class="tplpv-back" data-pv-close title="Back to Templates (Esc)"><svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M15 18l-6-6 6-6"/></svg>${MARK}</button>
        <span class="tplpv-n"><b>${esc(t.name)}</b><i>Template</i></span></div>
      <div class="tplpv-dev" role="group" aria-label="Screen size">${Object.entries(DEV).map(([k, [ic, l]]) => `<button type="button" data-pv-dev="${k}" class="${k === "desktop" ? "on" : ""}" title="${l}" aria-label="${l}"><svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ic}</svg></button>`).join("")}</div>
      <div class="tplpv-r"><button type="button" class="tplpv-ai" data-pv-ai><svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round" aria-hidden="true"><path d="M12 3l1.9 5.1L19 10l-5.1 1.9L12 17l-1.9-5.1L5 10l5.1-1.9z"/></svg><span>Customize with AI</span></button>
        <button type="button" class="tplpv-use" data-pv-use>Use template</button></div></header>
    <div class="tplpv-stage"><div class="tplpv-frame"><iframe title="${esc(t.name)}" src="${P}/tpl/${esc(t.id)}/index.html" sandbox="allow-scripts allow-forms allow-popups"></iframe></div></div>`;
  document.body.appendChild(w); document.body.classList.add("tplpv-on");
  const fr = w.querySelector(".tplpv-frame");
  const close = () => { w.remove(); document.body.classList.remove("tplpv-on"); document.removeEventListener("keydown", key, true); };
  const key = (e) => { if (e.key === "Escape" && !document.querySelector(".tpm-wrap")) { e.preventDefault(); close(); } };
  document.addEventListener("keydown", key, true);
  w.querySelector("[data-pv-close]").onclick = close;
  w.querySelectorAll("[data-pv-dev]").forEach((b) => b.onclick = () => { w.querySelectorAll("[data-pv-dev]").forEach((x) => x.classList.toggle("on", x === b)); fr.style.width = DEV[b.dataset.pvDev][2] || ""; fr.classList.toggle("dev", !!DEV[b.dataset.pvDev][2]); });
  const ai = w.querySelector("[data-pv-ai]");
  if (!o.asis) ai.remove();                         // only one way to start: one button
  else ai.onclick = async () => { await o.startAi(t); if (location.hash !== "#/templates") close(); };
  const use = w.querySelector("[data-pv-use]");
  use.onclick = async () => { if (o.asis) { await o.startAsis(t, use); if (location.hash !== "#/templates") close(); } else { await o.startAi(t); if (location.hash !== "#/templates") close(); } };
  setTimeout(() => use.focus(), 30);
}

// The box follows the tab: import (an address + a promise it's theirs), template (the chosen design), or a build (2026-10-24)
// what happens after "Start building": an AI that can build already, the web's API key / Bilvo AI, or an AI plan (Mac)
// the note under the import box (2026-12-03): most things come over as they are; the AI chat adds what's missing
const IMPORT_FINE = "We bring over most of your site as it is. If anything is missing, just ask the AI chat in the editor to add it.";
function buildFine(has) { return has ? "Your site starts building right away, and you can chat while it builds. You can close this tab at any time and the build keeps going."
  : webAI() ? "Next, you'll add your Anthropic API key (paid plans include Bilvo AI), then chat while your site builds. You can close this tab at any time and the build keeps going."
  : "Next, you'll connect your AI plan, then chat while your site builds. You can close this tab at any time and the build keeps going."; }
const BOX = {
  build: { h1: "What should we build?", lead: "Describe your business in a sentence or two. Bilvo will ask anything else it needs.", ph: null, btn: "Start building", rows: 4,
    fine: "Next, you'll connect your AI plan, then chat while your site builds. You can close this tab at any time and the build keeps going." },
  import: { h1: "Bring your website in", lead: "Type your site's address. We copy it, then make it editable here: same look, tidy and organised.",
    ph: "Anything to change while we bring it in? (optional)", btn: "Import my website", rows: 2,
    fine: "We copy your pages, then your AI makes them editable in the builder: same look, with your styles, components and CMS. It asks you when something isn't clear." },
  blank: { h1: "Start from scratch", lead: "Name your website, then design it yourself in the editor. The AI is in the chat whenever you want help.",
    ph: "Website name", btn: "Create site", rows: 1,
    fine: "You get a simple starter page to make your own: click any text to change it, and add text, pictures, shapes, forms and ready-made blocks." + (window.BILVO_OSS ? "" : " It counts as one of your plan's websites.") },
  figma: { h1: "Build from your Figma design", lead: "Paste the link of your Figma design. Your AI builds it as a real website, then you edit it here.",
    ph: "Anything to add? The business name, pages you want, or what to change from the design (optional)", btn: "Build from Figma", rows: 2,
    fine: "Your AI builds the same layout, colours, fonts, words and pictures. Change the design in Figma later and press Update from Figma." },
  template: { h1: "Start from a template", lead: "Pick a finished design, then tell us about your business. Your AI adds your words, colours and photos, so it's quick.",
    ph: "Your business: name, what you do, where", btn: "Use this template", rows: 3,
    fine: "We keep the layout exactly as it is, put in your words, brand colours, fonts and photos, and hide sections you don't need (you can show them again any time)." },
};
// the import without AI is on for a few accounts while it's tried (gateway AUTO_IMPORT_FOR, 2026-10-29)
const NOAI_FINE = "No AI needed: we copy your pages and make them editable in the builder in about a minute, same look, with your styles and components. Connect your AI any time for more.";
function renderImport() {
  const mode = newPickVal("mode"), box = mode === "import" ? "import" : mode === "template" ? "template" : mode === "figma" ? "figma" : mode === "blank" ? "blank" : "build", im = (GS.me && GS.me.imports) || null;
  const nb = document.querySelector("#vNew .newbox"); if (nb) nb.classList.toggle("is-blank", box === "blank");     // no AI picker for a blank site
  if (box === "import" && im) $("impLeft").textContent = im.free
    ? (im.left ? `The Free plan includes 1 import (up to ${im.pages} pages). It counts as one of your 5 websites.` : "Your Free import is used. Upgrade to import more sites.")
    : im.per_month >= 100000 ? `Unlimited imports · up to ${im.pages} pages each`
    : `${im.left} of ${im.per_month} imports left this month · up to ${im.pages} pages each`;
  if (GS.boxMode === box) return createReady();          // the same kind of box: leave it (placeholder hints, typing, focus) alone
  const was = GS.boxMode; GS.boxMode = box; const b = BOX[box];
  $("impRow").hidden = box !== "import"; $("impUnder").hidden = box !== "import"; $("unsRow").classList.toggle("imp-hide", box !== "build");
  if ($("figRow")) { $("figRow").hidden = box !== "figma"; $("figNote").hidden = box !== "figma"; }
  $("prompt").rows = b.rows; $("btnCreate").textContent = b.btn;
  const h1 = document.querySelector("#vNew h1"), lead = document.querySelector("#vNew .lead");
  if (h1) h1.textContent = b.h1; if (lead) lead.textContent = b.lead; $("newFine").textContent = box === "import" ? IMPORT_FINE : box === "build" ? buildFine(anyAi(GS.me && GS.me.ws && GS.me.ws.status && GS.me.ws.status.ais)) : b.fine;
  const calm = ["build", "blank", "template"].includes(box);        // the three cards say it all (2026-11-10: "too many text")
  if (lead) lead.hidden = calm; $("newFine").hidden = calm; if ($("hello")) $("hello").hidden = true;
  if (b.ph) $("prompt").placeholder = b.ph;
  else { let h0 = "A website for my bakery in Austin."; try { h0 = HINTS[0]; } catch (x) {} $("prompt").placeholder = h0; if (was && window.startHints) startHints(); }
  if (box === "import") setTimeout(() => $("impUrl").focus(), 30);
  if (box === "figma") { setTimeout(() => $("figUrl").focus(), 30); figNote(); }
  createReady();
}
// the start button stays off until the box it needs has something in it (2026-11-10): the address for an import,
// the link for Figma, the words for everything else
function createReady() {
  const b = $("btnCreate"); if (!b || b.dataset.busy) return;
  const m = newPickVal("mode"), f = m === "import" ? $("impUrl") : m === "figma" ? $("figUrl") : $("prompt");
  b.disabled = !(f && f.value.trim()) || (m === "import" && !$("impOwnBox").checked);
}
["prompt", "impUrl", "figUrl"].forEach((id) => { const el = $(id); if (el) el.addEventListener("input", createReady); });
// Import from a ZIP of the site's files (2026-11-10): for a site that isn't online yet (a Next.js out/ folder, a Webflow
// export…). The file uploads as soon as it's picked (with progress), then "Import my website" starts from it.
const ZIP_MAX = 200 * 1024 * 1024;
function zipShow(text, on, bad) {
  const z = $("impZip"); if (!z) return;
  z.classList.toggle("on", !!on); z.classList.toggle("bad", !!bad); $("impZipX").hidden = !on && !bad;
  $("impRow").classList.toggle("zip-on", !!on);
  $("impZipTxt").innerHTML = text;
  const pk = $("impZipPick"); if (pk) pk.onclick = () => $("impZipFile").click();
}
function zipReset() {
  if (GS.impZipXhr) { try { GS.impZipXhr.abort(); } catch (x) {} GS.impZipXhr = null; }
  GS.impZip = null; if ($("impZipFile")) $("impZipFile").value = "";
  // only once the server takes ZIPs (its /api/me says so): before that the link would only fail
  // ZIP upload switched off for now (2026-12-03: "remove the Zip upload option for now")
  if (true || !(GS.me && GS.me.zip_import)) { zipShow(""); return; }
  zipShow(`Not online yet? <button type="button" class="iz-link" id="impZipPick">Upload a ZIP</button>`);
}
function zipUpload(f) {
  if (!f) return;
  if (!/\.zip$/i.test(f.name)) return zipShow(`That isn't a .zip file. <button type="button" class="iz-link" id="impZipPick">Choose a ZIP</button>`, false, true);
  if (f.size > ZIP_MAX) return zipShow(`That ZIP is bigger than 200 MB. Leave out videos and big downloads. <button type="button" class="iz-link" id="impZipPick">Choose another</button>`, false, true);
  GS.impZip = { name: f.name };
  const x = new XMLHttpRequest(); GS.impZipXhr = x;
  zipShow(`<span class="spin"></span> Uploading ${esc(f.name)}… 0%`, true);
  x.upload.onprogress = (ev) => { if (ev.lengthComputable && GS.impZipXhr === x) zipShow(`<span class="spin"></span> Uploading ${esc(f.name)}… ${Math.round(99 * ev.loaded / ev.total)}%`, true); };
  x.onload = () => {
    if (GS.impZipXhr !== x) return; GS.impZipXhr = null;
    let d = {}; try { d = JSON.parse(x.responseText); } catch (er) {}
    if (x.status !== 200 || !d.zip) { GS.impZip = null; return zipShow(`${esc(d.message || "The upload didn't work. Please try again.")} <button type="button" class="iz-link" id="impZipPick">Choose a ZIP</button>`, false, true); }
    GS.impZip = { zip: d.zip, name: d.name, pages: d.pages };
    zipShow(`<b>${esc(d.name)}</b> · ${d.pages} page${d.pages === 1 ? "" : "s"} found. Tick the box below, then Import my website.`, true);
  };
  x.onerror = () => { if (GS.impZipXhr !== x) return; GS.impZipXhr = null; GS.impZip = null; zipShow(`The upload didn't work. Check your connection. <button type="button" class="iz-link" id="impZipPick">Try again</button>`, false, true); };
  x.open("POST", P + "/api/import/zip"); x.withCredentials = true;
  x.setRequestHeader("X-GSW", "1"); x.setRequestHeader("X-File-Name", encodeURIComponent(f.name)); x.setRequestHeader("Content-Type", "application/zip");
  x.send(f);
}
if ($("impZipFile")) {
  $("impZipFile").onchange = () => zipUpload($("impZipFile").files[0]);
  $("impZipPick").onclick = () => $("impZipFile").click();
  $("impZipX").onclick = () => { zipReset(); setTimeout(() => $("impUrl").focus(), 30); };
}
// From Figma: whether Figma is connected yet, said under the link box (2026-11-04)
function figNote() {
  const n = $("figNote"); if (!n || !window.Figma) return;
  n.innerHTML = Figma.connected() ? "Figma is connected. Paste the link of the frame or file to build." : `Connect Figma first so your AI can read the design. <button type="button" class="linkbtn" id="figConn">Connect Figma</button>`;
  const c = $("figConn"); if (c) c.onclick = () => Figma.open(figNote);
}
function renderNewPicks() {
  // "Import my website" shows only where the builder has it switched on (staging until it's approved)
  // 2026-11-10: "remove the Default AI Build from here" (Quick builds still run for Figma / no-template cases) and
  // Start from scratch is picked first
  // 2026-11-10 (later): three separate cards only — Start from scratch, Build with AI, Start with a template
  // (import and Figma leave this screen for now; their code stays)
  const has = (v) => ["quick", "figma"].includes(v) ? false : v === "import" ? !!(GS.me && GS.me.imports) : v === "template" ? !!(GS.me && GS.me.templates) : v === "figma" ? !!(GS.me && GS.me.figma_on && GS.me.ws) : true;
  if (!has(newPickVal("mode"))) { const d0 = document.querySelector('input[name="bmode"][value="blank"]'); if (d0) d0.checked = true; }
  Object.keys(NEWPICKS).forEach((k) => {
    if (k === "plan" && aiSoon(newPickVal(k))) { const c0 = document.querySelector('input[name="agent"][value="claude"]'); if (c0) c0.checked = true; }
    const d = Object.assign({}, NEWPICKS[k], { opts: NEWPICKS[k].opts.filter((x) => has(x.v)) }), cur = newPickVal(k), o = d.opts.find((x) => x.v === cur) || d.opts[0];
    $(k + "Pick").innerHTML = (o.dot ? `<span class="aidot ${o.dot}"></span>` : o.ic) + o.name + (o.dot ? `<span class="aim">${o.hint.split(" · ")[0]}</span>` : "") + CHEV;
    $(k + "Menu").innerHTML = `<p class="aimenu-h">${d.title}</p>` + d.opts.map((x) => `<button type="button" class="aio${x.v === cur ? " on" : ""}${k === "plan" && aiSoon(x.v) ? " is-soon" : ""}" data-v="${x.v}" role="menuitemradio" aria-checked="${x.v === cur}"${k === "plan" && aiSoon(x.v) ? " disabled" : ""}>`
      + (x.dot ? `<span class="aidot ${x.dot}"></span>` : `<span class="aio-ic">${x.ic}</span>`) + `<span><b>${x.name}</b><i>${x.hint}</i></span>${k === "plan" && aiSoon(x.v) ? SOON : x.v === cur ? TICK : ""}</button>`).join("");
  });
  // the ways to start are tabs above the box (2026-10-24: "people may miss this dropdown")
  const cur = newPickVal("mode"), opts = NEWPICKS.mode.opts.filter((x) => has(x.v) && x.v !== "import");   // import: its own small card under these (2026-11-13)
  const short = { design: "Build with AI", quick: "Default AI Build", template: "Start with a template", import: "Import your website", figma: "From Figma", blank: "Start from scratch" };
  // each way to start is a card that says what it is (2026-10-25: "user needs to understand each feature")
  // six ways side by side (2026-11-07: "all side by side… reduce text… make the cards smaller"): a name and one short line
  const card = { design: ["AI builds it for you", ""], quick: ["Your AI designs it, fast", ""], template: ["Pick a ready design", ""],
    import: ["Bring your site in", ""], figma: ["Build your Figma design", ""], blank: ["Design it yourself", ""] };     // short (2026-11-10: "too many text")
  if (GS.recStart && card[GS.recStart]) card[GS.recStart][1] = "Recommended";      // what fits their answers (onboarding v2, 2026-12-03)
  $("modeTabs").setAttribute("role", "radiogroup");
  // Start from scratch first (2026-11-07): the way that needs nothing but the editor
  const ORDER = ["blank", "design", "template"]; opts.sort((a, b) => (ORDER.indexOf(a.v) + 99 * (ORDER.indexOf(a.v) < 0)) - (ORDER.indexOf(b.v) + 99 * (ORDER.indexOf(b.v) < 0)));
  // a clean line drawing per card (2026-11-10: "make the cards longer… clean and minimal line illustrations")
  const W = (d, cls = "") => `<path class="${cls}" d="${d}"/>`;
  const FRAME = W("M24 30a10 10 0 0 1 10-10h252a10 10 0 0 1 10 10v150a10 10 0 0 1-10 10H34a10 10 0 0 1-10-10z") + W("M24 44h272", "soft")
    + `<circle cx="38" cy="32" r="2.6" class="dot"/><circle cx="48" cy="32" r="2.6" class="dot"/><circle cx="58" cy="32" r="2.6" class="dot"/>`;
  const ART = {
    blank: FRAME + W("M120 84h80v62h-80z", "dash march") + W("M160 104v22M149 115h22", "acc plus") + W("M214 150l12 30 6-12 13-3z", "acc fill cur"),
    design: FRAME + W("M44 66h96", "thick shim") + W("M44 82h72", "thick shim s2") + W("M44 100h104") + W("M44 112h88") + W("M44 132h40a8 8 0 0 1 0 16H44z", "acc")
      + W("M176 62h100v84H176z") + W("M176 132l26-24 18 16 22-20 34 28", "soft")
      + W("M238 168l4 10 10 4-10 4-4 10-4-10-10-4 10-4z", "acc spark") + W("M266 150l2.4 6 6 2.4-6 2.4-2.4 6-2.4-6-6-2.4 6-2.4z", "acc spark s2"),
    template: [[48, 22, ""], [168, 22, "pick"], [48, 112, ""], [168, 112, ""]].map(([x, y, c]) =>
      `<g class="tl ${c}">` + W(`M${x + 8} ${y}h88a8 8 0 0 1 8 8v58a8 8 0 0 1-8 8h-88a8 8 0 0 1-8-8v-58a8 8 0 0 1 8-8z`, c ? "acc" : "")
      + W(`M${x + 14} ${y + 22}h44`, c ? "acc" : "thick") + W(`M${x + 14} ${y + 38}h30`, "soft") + `</g>`).join(""),
  };
  $("modeTabs").innerHTML = opts.map((x) => { const c = card[x.v] || [x.hint, ""], on = x.v === cur;
    return `<button type="button" role="radio" aria-checked="${on}" class="ntab${on ? " on" : ""}" data-v="${x.v}">${ART[x.v] ? `<span class="ntab-art" aria-hidden="true"><svg viewBox="-6 -40 332 290">${ART[x.v]}</svg></span>` : ""}<span class="ntab-top"><span class="ntab-ic">${x.ic}</span><span class="ntab-ok" aria-hidden="true"><svg viewBox="0 0 24 24" width="12" height="12" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg></span></span>
      <b>${short[x.v] || x.name}</b><span class="ntab-d">${c[0]}</span>${c[1] ? `<i class="ntab-tag${c[1] === "Recommended" ? " is-rec" : ""}">${c[1]}</i>` : ""}</button>`; }).join("");
  $("modeHint").textContent = "";
  const tc = $("tplChosen"), showT = cur === "template" && GS.tpl;
  tc.hidden = cur !== "template";
  if (showT) tc.innerHTML = `<img alt="" src="${P}/api/templates/${esc(GS.tpl.id)}/thumb.jpg"><div><b>${esc(GS.tpl.name)}</b><span>${esc(GS.tpl.style)} template</span></div>
    <a class="btn sm" href="${P}/tpl/${esc(GS.tpl.id)}/index.html" target="_blank" rel="noopener">Preview</a><button type="button" class="btn sm" data-tplchange>Change</button>`;
  else if (cur === "template") {
    // nothing chosen yet: the first step, clearly (2026-10-25), with a peek at real templates
    const L = GS.tplList || [], peek = L.slice(0, 3);
    if (!GS.tplList && !GS.tplPeeking) { GS.tplPeeking = true; api("/api/templates").then((r) => { if (r.ok && r.d.templates && r.d.templates.length) { GS.tplList = r.d.templates; if (newPickVal("mode") === "template" && !GS.tpl) renderNewPicks(); } }).catch(() => {}); }
    tc.innerHTML = `<button type="button" class="tpl-pick" data-tplchange><span class="tpl-peek">${peek.length ? peek.map((t) => `<img alt="" src="${P}/api/templates/${esc(t.id)}/thumb.jpg">`).join("") : `<i></i><i></i><i></i>`}</span>
      <span class="tpl-pick-t"><b>Choose a design to start from</b><i>${L.length ? L.length + " finished designs" : "Finished designs"} for every kind of business</i></span><span class="tpl-pick-go">Browse templates</span></button>`;
  }
  const ch = tc.querySelector("[data-tplchange]"); if (ch) ch.onclick = () => tplGallery();
  renderImport();
  // two steps (2026-11-10: "3 single cards, not tabs… the UX should be little changed"): first only the three cards,
  // a card opens its own box; "Other ways to start" goes back to the cards
  const pick = GS.newStep !== "form", v = $("vNew");
  v.classList.toggle("step-pick", pick); v.classList.toggle("step-form", !pick);
  const isImp = !pick && newPickVal("mode") === "import";
  v.classList.toggle("is-import", isImp);   // import: no AI picker (2026-12-03)
  // import box (2026-12-03: "Move the button and agreement position"): the button sits in the address row and the
  // "this is my website" tick inside the box under it; other ways to start put them back where they were
  { const own = document.querySelector("#vNew .imp-own"), btn = $("btnCreate"), row = $("impRow"), foot = document.querySelector("#vNew .newfoot"), under = $("impUnder");
    if (own && btn && row && foot && under) {
      if (isImp) { if (btn.parentNode !== row) row.appendChild(btn); if (own.parentNode !== foot) foot.prepend(own); }
      else { if (btn.parentNode !== foot) foot.appendChild(btn); if (own.parentNode !== under) under.insertBefore(own, $("impLeft")); } } }
  impGate();
  const h = document.querySelector("#vNew h1"); if (h) h.textContent = pick ? "What should we build?" : (short[cur] || "What should we build?");
  // a quiet line under the heading in the window (2026-11-10 redesign)
  const sub = { pick: "Pick a way to start. You can change everything later.", design: "Describe your business. Bilvo designs and builds the site.",
    template: "Choose a design, then tell us about your business.", blank: "A blank page, ready for you to design.",
    import: "We copy your site and make it editable here." };
  const mh = $("modeHint"); if (mh) mh.textContent = document.body.classList.contains("new-modal") ? (pick ? sub.pick : sub[cur] || "") : "";
  if ($("modeBack")) $("modeBack").hidden = pick;
  if ($("modeImport")) $("modeImport").hidden = !(pick && GS.me && GS.me.imports);   // the small "Import your website" card
  { const mi = $("modeImport"); if (mi) { const rec = GS.recStart === "import"; mi.classList.toggle("rec", rec);
    // no "Recommended" pill on this row (2026-12-03: "Don't show recommend tag here"); the blue edge alone points to it
    const t = mi.querySelector(".nimp-rec"); if (t) t.remove(); } }
}
if ($("modeBack")) $("modeBack").onclick = () => { GS.newStep = "pick"; renderNewPicks(); };
// the window's ✕ (only way to close it besides finishing): back where you were
if ($("newClose")) $("newClose").onclick = () => { GS.newStep = "pick"; if (history.length > 1 && GS.lastView) history.back(); else go("#/"); };
addEventListener("hashchange", () => { if (location.hash === "#/new") { GS.newStep = "pick"; renderNewPicks(); } });
Object.keys(NEWPICKS).forEach((k) => {
  $(k + "Pick").onclick = (e) => { e.stopPropagation(); const m = $(k + "Menu"), open = m.hidden;
    document.querySelectorAll("#vNew .aimenu").forEach((x) => { x.hidden = true; }); m.hidden = !open; };
  $(k + "Menu").onclick = (e) => {
    e.stopPropagation(); const o = e.target.closest("[data-v]"); if (!o || o.disabled) return;
    const i = document.querySelector(`input[name="${NEWPICKS[k].input}"][value="${o.dataset.v}"]`); if (i) i.checked = true;
    $(k + "Menu").hidden = true; renderNewPicks();
    if (newPickVal("mode") === "template") return tplGallery();
    if (newPickVal("mode") !== "import") $("prompt").focus();
  };
});
document.addEventListener("click", (e) => { if (!e.target.closest("#vNew .aip-wrap")) document.querySelectorAll("#planMenu, #modeMenu").forEach((m) => { m.hidden = true; }); });
document.addEventListener("keydown", (e) => { if (e.key === "Escape") document.querySelectorAll("#planMenu, #modeMenu").forEach((m) => { m.hidden = true; }); });
setTimeout(renderNewPicks, 0);       // after the whole file has run (it reads HINTS, defined below)
$("modeTabs").onclick = async (e) => {
  const b = e.target.closest("[data-v]"); if (!b) return;
  const i = document.querySelector(`input[name="bmode"][value="${b.dataset.v}"]`); if (i) i.checked = true;
  // Start from scratch opens the builder straight away, no second step (2026-11-10); the site can be renamed later
  if (b.dataset.v === "blank") {
    if (b.classList.contains("busy")) return;
    b.classList.add("busy"); const d = b.querySelector(".ntab-d"), was = d ? d.textContent : "";
    if (d) d.textContent = "Opening the builder…";
    $("prompt").value = ""; $("createErr").hidden = true;
    try { await $("btnCreate").onclick(); } finally { b.classList.remove("busy"); if (d) d.textContent = was; }
    return;
  }
  // Start with a template: the Templates page in the dashboard (2026-11-13), where each design can be previewed,
  // started as it is or customised with AI
  if (b.dataset.v === "template" && GS.me && GS.me.templates) { GS.newStep = "pick"; GS.tpl = null; return go("#/templates"); }
  GS.newStep = "form"; renderNewPicks();
  if (b.dataset.v === "template" && !GS.tpl) return tplGallery();
  if (b.dataset.v !== "import") $("prompt").focus();
};
if ($("modeImport")) $("modeImport").onclick = () => {
  const i = document.querySelector('input[name="bmode"][value="import"]'); if (i) i.checked = true;
  GS.newStep = "form"; renderNewPicks();
};
$("impUrl").addEventListener("keydown", (e) => { if (e.key === "Enter") { e.preventDefault(); $("btnCreate").click(); } });

// the new-site box's placeholder: a few real examples, one after another, while the box is empty
const HINTS = [
  "A website for my bakery in Austin. We sell sourdough and run weekend baking classes.",
  "A dental clinic in Leeds with 3 dentists. Patients book check-ups and whitening online.",
  "Redesign my site: paste its address, e.g. www.yourbusiness.com, and say what to keep.",
  "A yoga studio in Lisbon with morning classes, a teacher training course and a calm feel.",
  "A plumbing company serving Denver. 24/7 emergency calls, free quotes, family run.",
  "A SaaS app that helps small shops track stock. Show pricing and a free trial.",
];
function startHints() {
  if (GS.hintT) return;
  const ta = $("prompt"); let i = 0; if (!GS.boxMode || GS.boxMode === "build") ta.placeholder = HINTS[0];   // a blank site keeps its "name" hint
  GS.hintT = setInterval(() => {
    // only the plain "describe your business" box rotates; import and template have their own hint (2026-10-27: a template's
    // box showed "Redesign my site…" — the rotation's fade landed right after the switch)
    const own = () => document.hidden || $("vNew").hidden || ta.value || GS.boxMode !== "build" || ["import", "template"].includes(newPickVal("mode"));
    if (own()) return;
    i = (i + 1) % HINTS.length; ta.classList.add("hint-out");
    setTimeout(() => { ta.classList.remove("hint-out"); if (!own()) ta.placeholder = HINTS[i]; }, 250);
  }, 4000);
}

// "your website is ready" (2026-10-24): once per finished build, in the middle of the builder — what was designed,
// its design score, and one clear way to see it. Only for a build this tab watched (never for old sites on opening them).
function readyCheck(st) {
  const site = st.site_id || st.project || "";
  if (!site) return;
  GS.watched = GS.watched || {};
  if (st.project && !st.handed_over) { GS.watched[site] = true; return; }
  if (!st.handed_over || !GS.watched[site] || GS.busy) return;
  const key = "gsw_ready_" + site + "_" + (st.digest || st.score || "");
  try { if (localStorage.getItem(key)) return; localStorage.setItem(key, "1"); } catch (e) {}
  GS.watched[site] = false;
  const pages = (st.built_pages || ["Home"]).filter(Boolean), nx = st.next || {}, later = (nx.pages || []).filter((x) => x && x.name);
  const list = (a) => a.length < 2 ? a.join("") : a.slice(0, -1).join(", ") + " and " + a[a.length - 1];
  // the truth about a multi-page site (2026-10-24): which pages are done, which are still to come — and the next one a click away
  const title = !later.length ? "Your website is ready" : pages.length === 1 ? `Your ${pages[0].toLowerCase() === "home" ? "home" : pages[0]} page is ready` : `${list(pages)} are ready`;
  const sub = later.length ? `${later.length} more ${later.length === 1 ? "page is" : "pages are"} planned. We build them one at a time, so you can check each one first.` : "";
  const grp = nx.group && nx.group.length > 1 ? nx.group : null;
  const w = document.createElement("div"); w.className = "dlg-wrap ready-wrap";
  w.innerHTML = `<div class="dlg ready" role="dialog" aria-modal="true" aria-labelledby="rdyT">
    <div class="rdy-badge">${CHECK}</div><h3 id="rdyT">${esc(title)}</h3>${sub ? `<p class="rdy-sub">${esc(sub)}</p>` : ""}
    <ul class="rdy-facts">
      <li><span>Designed</span><b>${esc(list(pages))}</b></li>
      ${st.score ? `<li><span>Design review</span><b>${esc(String(st.score))}/100${st.reviewed_sections ? ` · ${st.reviewed_sections} sections checked` : ""}</b></li>` : ""}
      ${later.length ? `<li><span>Still to build</span><b>${esc(list(later.map((x) => x.name)))}</b></li>` : ""}
    </ul>
    <div class="rdy-acts"><button class="btn grad" data-show>Show me the ${later.length ? "page" : "website"}</button></div>
    ${later.length ? `<p class="rdy-next">Happy with it? Build the next page:</p><div class="rdy-pages">
      ${later.map((x) => `<button class="choice" data-pg="${esc(x.file)}" data-nm="${esc(x.name)}">${esc(x.name)}${x.minutes ? `<i class="nc-min">~${x.minutes} min</i>` : ""}</button>`).join("")}
      ${grp ? `<button class="choice nc-group" data-grp>${nx.all ? "Build the rest" : "Build " + esc(grp.map((f) => (later.find((x) => x.file === f) || {}).name || f).join(" + "))}<i class="nc-min">~${nx.group_minutes} min</i></button>` : ""}</div>` : ""}
    <button class="linkbtn rdy-later" data-later>${later.length ? "Not now, keep chatting" : "Keep chatting"}</button></div>`;
  document.body.appendChild(w);
  const close = () => { w.remove(); document.removeEventListener("keydown", esc_, true); };
  const esc_ = (e) => { if (e.key === "Escape") close(); };
  document.addEventListener("keydown", esc_, true);
  w.querySelector("[data-later]").onclick = close; w.onclick = (e) => { if (e.target === w) close(); };
  w.querySelector("[data-show]").onclick = () => {
    close();
    if (window.Editor && Editor.reloading && !GS.busy) { Editor.reloading = false; $("busyCover").hidden = true; }   // you asked to see it: the "loading" card goes now (and stays gone)
    const pv = document.querySelector('[data-mode="edit"]'); if (pv) pv.click();   // a finished build opens in the editor (2026-10-24)
    try { $("site").contentWindow.scrollTo({ top: 0, behavior: "smooth" }); } catch (e) {}
  };
  w.querySelectorAll("[data-pg]").forEach((b) => b.onclick = () => { close(); buildPages([b.dataset.pg], [b.dataset.nm]); });
  const gb = w.querySelector("[data-grp]");
  if (gb) gb.onclick = () => { close(); buildPages(grp, grp.map((f) => (later.find((x) => x.file === f) || {}).name || f)); };
  setTimeout(() => w.querySelector("[data-show]").focus(), 30);
}

// ---------------- quiet updates ----------------
let lastInput = Date.now();
["keydown", "pointerdown", "wheel", "input"].forEach((t) => window.addEventListener(t, () => { lastInput = Date.now(); }, true));
function busyNow() {
  const a = document.activeElement, typing = a && (/^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName) || a.isContentEditable);
  return typing || Date.now() - lastInput < 4000                                 // they're in the middle of something
    || document.querySelector(".dlg-wrap, #askPop, #addPop, #ctxMenu, .padov.dragging, #upChips .up.loading")
    || (window.Editor && Editor.isTyping && Editor.isTyping()) || SaveState.n > 0;
}
// A newer builder never refreshes the page in front of them (2026-11-08: "when I visit the builder after some
// time, it reloads by itself — Framer and Webflow don't"). It only waits, and takes the new version at a moment the
// page changes anyway — going from the dashboard to a site, a site to the dashboard, Settings — or while the tab sits
// in the background for 2+ minutes (they come back to the same view, already up to date). No message, no button.
// 2026-11-18 the owner: "Yes, for everyone" — an open tab also shows a small calm "New version ready · Reload" chip
// (bottom corner). Never reloads by itself; a click saves first, then reloads to the same site, page and selection.
// × hides it until the next new version. The quiet update on navigation stays as it was.
function quietUpdate(b) {
  b = +b || 0; if (b > (GS.updBuild || 0)) GS.updBuild = b;
  updChip();
  if (GS.updateReady) return; GS.updateReady = true;
  if (document.hidden) laterInBackground();
}
function updChip(msg) {
  if (!GS.updateReady && !GS.updBuild) { if (!msg) return; }
  const b = GS.updBuild || 1;
  if (!msg && GS.updHidden && GS.updHidden >= b) return;                         // closed for this version
  let c = document.getElementById("updChip");
  if (!c) {
    c = document.createElement("div"); c.id = "updChip"; c.setAttribute("role", "status");
    c.innerHTML = '<span class="uc-dot"></span><span class="uc-t">New version ready</span><button type="button" class="uc-go">Reload</button><button type="button" class="uc-x" aria-label="Hide">\u00d7</button>';
    c.querySelector(".uc-go").onclick = () => reloadNow();
    c.querySelector(".uc-x").onclick = () => { GS.updHidden = GS.updBuild || 1; c.hidden = true; };
    document.body.appendChild(c);
  }
  c.querySelector(".uc-t").textContent = msg || "New version ready";
  c.classList.toggle("uc-err", !!msg); c.hidden = false;
}
async function reloadNow() {
  const c = document.getElementById("updChip"), go = c && c.querySelector(".uc-go");
  if (go) { go.disabled = true; go.textContent = "Saving\u2026"; }
  const ok = await takeUpdate(false, true);
  if (!ok && go) { go.disabled = false; go.textContent = "Reload"; updChip("Couldn't save yet \u2014 try again"); }
}
// test accounts' screens (/static-b/) change without the live build number moving: their tab asks its own page
GS.checkPageBuild = async (force) => {
  if (!window.GS_TEST || (document.hidden && !force) || GS.updating) return;
  try {
    const t = await (await fetch(location.pathname + location.search, { cache: "no-store", credentials: "same-origin" })).text();
    const m = /window\.GS_BUILD = (\d+)/.exec(t);
    if (m && +m[1] > window.GS_BUILD) quietUpdate(+m[1]);
  } catch (e) {}
};
setInterval(GS.checkPageBuild, 3 * 60 * 1000);
function laterInBackground() {
  clearTimeout(GS.updBgT);
  if (GS.updateReady && document.hidden) GS.updBgT = setTimeout(() => { if (document.hidden) takeUpdate(false); }, 2 * 60 * 1000);
}
document.addEventListener("visibilitychange", () => { if (document.hidden) laterInBackground(); else clearTimeout(GS.updBgT); });
// a click that changes the page (go / back): true = the new version opens there instead
function updateOnNav(h) {
  if (!GS.updateReady || GS.updating) return false;
  const a = document.activeElement, typing = a && (/^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName) || a.isContentEditable) && a.value;
  if (typing || SaveState.n > 0 || SaveState.err || document.querySelector(".dlg-wrap, #upChips .up.loading")) return false;
  if (h != null && location.hash !== h) history.pushState(null, "", h === "#/" ? location.pathname + location.search : h);
  takeUpdate(true); return true;
}
async function takeUpdate(nav, manual) {   // manual = they clicked Reload: true when it reloads, false when something couldn't save
  if (GS.updating) return false; GS.updating = true;
  if (!nav && !manual && (document.querySelector(".dlg-wrap, #askPop, #addPop, #upChips .up.loading") || (window.Editor && Editor.isTyping && Editor.isTyping()))) { GS.updating = false; laterInBackground(); return; }   // a window or half-typed text: wait
  try {
    if (window.Inspector && Inspector.flush) await Inspector.flush();
    if (window.Editor && Editor.flush) await Editor.flush();
    if (window.CMS && CMS.flush && !(await CMS.flush())) { GS.updating = false; laterInBackground(); return false; }   // CMS changes waiting: later
  } catch (e) {}
  if (manual) for (let i = 0; i < 40 && SaveState.n > 0 && !SaveState.err; i++) await new Promise((r) => setTimeout(r, 250));   // let saves in flight land
  if (SaveState.err || SaveState.n > 0) { GS.updating = false; laterInBackground(); return false; }   // something didn't save: never refresh over it
  if (!nav) try {                                                                 // in the background: the same view when they come back
    sessionStorage.setItem("gsw_resume", JSON.stringify({ at: Date.now(), route: location.hash, draft: $("input") ? $("input").value : "",
      chatY: $("msgs") ? $("msgs").scrollTop : 0, siteY: (() => { try { return $("site").contentWindow.scrollY; } catch (e) { return 0; } })(),
      mode: window.Editor ? Editor.mode : null, page: window.Editor ? Editor.page : null,
      sel: (() => { try { const x = window.Editor && Editor.cur && Editor.cur(); return (x && x.getAttribute("data-gs-id")) || ""; } catch (e) { return ""; } })() }));
  } catch (e) {}
  SaveState.n = 0; SaveState.dirty = false; if (window.Editor) Editor.dirty = false;    // saved: no "leave page?" prompt
  (GS.reloadFn || (() => location.reload()))(); return true;   // GS.reloadFn: uitest only
}
// after a quiet refresh: the same view, the half-written message, the same scroll
(function resumeAfterUpdate() {
  let r = null; try { r = JSON.parse(sessionStorage.getItem("gsw_resume") || "null"); sessionStorage.removeItem("gsw_resume"); } catch (e) {}
  if (!r || Date.now() - r.at > 60000) return;
  GS.resume = r;
  const put = () => {
    if ($("input") && r.draft && !$("input").value) { $("input").value = r.draft; $("input").dispatchEvent(new Event("input")); }
    if ($("msgs") && r.chatY) $("msgs").scrollTop = r.chatY;
    if (r.mode && window.Editor && Editor.mode !== r.mode && !Editor.live) { const b = document.querySelector(`[data-mode="${r.mode}"]`); if (b) b.click(); }
    try { if (r.siteY) $("site").contentWindow.scrollTo(0, r.siteY); } catch (e) {}
    try {                                                                         // the same part selected again
      if (r.sel && window.Editor && Editor.getDoc && Editor.select && (!r.page || Editor.page === r.page)) {
        const cur = Editor.cur && Editor.cur(), d = Editor.getDoc(), x = d && d.querySelector('[data-gs-id="' + CSS.escape(r.sel) + '"]');
        if (x && (!cur || cur.getAttribute("data-gs-id") !== r.sel)) Editor.select(x);
      }
    } catch (e) {}
  };
  setTimeout(put, 1500); setTimeout(put, 4000);
})();

// ---------------- loop ----------------
async function loop() {
  // the loop never waits on one check for ever (2026-11-22): a check still running after 30 s is left to finish on its own,
  // and the next one starts
  try { if (!document.hidden) await Promise.race([tick(), new Promise((ok) => setTimeout(ok, 30000))]); } catch (e) { console.warn(e); }
  setTimeout(loop, GS.busy ? 1500 : 3500);
}
document.readyState === "loading" ? document.addEventListener("DOMContentLoaded", loop) : setTimeout(loop);   // after every script (dashboard, editor) is in
document.addEventListener("visibilitychange", () => { if (!document.hidden) tick(); });
window.tickNow = () => tick();
document.querySelector(".logo").addEventListener("click", (e) => { if (GS.me && GS.me.signed_in) { e.preventDefault(); go("#/"); } });   // the logo = your sites

// onboarding v2 (2026-12-03, plan v4): account → about you (2 short questions) → a 1-minute tour that earns trust
// first (5 short silent clips; a last "what you save" slide when they came from another tool) → how to start (#/new, with the
// way that fits them marked Recommended). "How did you find us?" is one tap later, in the editor's checklist.
// #/welcome plays it again for an account that already answered (how the test accounts see it).
// tour clips sit next to this file: test accounts get their screens from /static-b/, so their clips come from there too
const ONB_MEDIA = (document.querySelector('script[src*="/static-b/app.js"]') ? P + "/static-b" : P + "/static") + "/onb/";
// the smallest file this browser plays (VP9 WebM ~0.3-0.5 MB, else H.264 MP4); ?v= lets the browser keep them for a year
// (2026-12-03: "optimize those videos so that they load faster") — bump ONB_V when the clips change
const ONB_V = "3", ONB_EXT = (() => { try { return document.createElement("video").canPlayType('video/webm; codecs="vp9"') ? ".webm" : ".mp4"; } catch (x) { return ".mp4"; } })();
const onbClip = (n) => ONB_MEDIA + n + ONB_EXT + "?v=" + ONB_V;
const ONB_TOOLS = ["Framer", "Webflow", "Wix", "Squarespace", "WordPress"];            // a site we can bring over → Recommended: import
// what they'd pay elsewhere for the same set-up (yearly billing, the tools' own price pages, checked 2026-12-03). Honest on
// purpose: their entry plan, plus the add-ons Bilvo includes. Bilvo = Solo, yearly ($7 a month).
const ONB_CMP = {
  Framer: { url: "https://www.framer.com/pricing", rows: [["Basic plan", "$10/mo", "$7/mo"], ["Team editors", "+$20/mo each", "Unlimited"], ["Languages", "+$20/mo each", "Unlimited"], ["Download your site's code", "Not possible", "Included"]], save: 516 },
  Webflow: { url: "https://webflow.com/pricing", rows: [["Plan with CMS", "$25/mo", "$7/mo"], ["Team editors", "+$15/mo each", "Unlimited"], ["Languages", "+$9/mo each", "Unlimited"], ["CMS items", "Up to 20,000", "Unlimited"], ["Download your site's code", "Without CMS", "Included"]], save: 504 },
  Wix: { url: "https://www.wix.com/plans", rows: [["Entry plan (Light)", "$17/mo", "$7/mo"], ["Team editors", "2 at most", "Unlimited"], ["Download your site's code", "Not possible", "Included"], ["Publish to your own hosting", "Not possible", "Included"]], save: 120 },
  Squarespace: { url: "https://www.squarespace.com/pricing", rows: [["Plan with unlimited editors", "$17/mo", "$7/mo"], ["Languages", "+$14/mo (Weglot)", "Unlimited"], ["Download your site's code", "Not possible", "Included"], ["Publish to your own hosting", "Not possible", "Included"]], save: 290 },
};
// real brand marks (Simple Icons, CC0 paths) on each brand's own colours, for the "Why switch" slide
const ONB_LOGO = {
  Framer: { bg: "#000", fg: "#fff", d: "M4 0h16v8h-8zM4 8h8l8 8H4zM4 16h8v8z" },
  Webflow: { bg: "#146EF5", fg: "#fff", w: 18, d: "m24 4.515-7.658 14.97H9.149l3.205-6.204h-.144C9.566 16.713 5.621 18.973 0 19.485v-6.118s3.596-.213 5.71-2.435H0V4.515h6.417v5.278l.144-.001 2.622-5.277h4.854v5.244h.144l2.72-5.244H24Z" },
  Wix: { bg: "#fff", fg: "#000", w: 22, d: "m0 7.354 2.113 9.292h.801a1.54 1.54 0 0 0 1.506-1.218l1.351-6.34a.171.171 0 0 1 .167-.137c.08 0 .15.058.167.137l1.352 6.34a1.54 1.54 0 0 0 1.506 1.218h.805l2.113-9.292h-.565c-.62 0-1.159.43-1.296 1.035l-1.26 5.545-1.106-5.176a1.76 1.76 0 0 0-2.19-1.324c-.639.176-1.113.716-1.251 1.365l-1.094 5.127-1.26-5.537A1.33 1.33 0 0 0 .563 7.354H0zm13.992 0a.951.951 0 0 0-.951.95v8.342h.635a.952.952 0 0 0 .951-.95V7.353h-.635zm1.778 0 3.158 4.66-3.14 4.632h1.325c.368 0 .712-.181.918-.486l1.756-2.59a.12.12 0 0 1 .197 0l1.754 2.59c.206.305.55.486.918.486h1.326l-3.14-4.632L24 7.354h-1.326c-.368 0-.712.181-.918.486l-1.772 2.617a.12.12 0 0 1-.197 0L18.014 7.84a1.108 1.108 0 0 0-.918-.486H15.77z" },
  Squarespace: { bg: "#fff", fg: "#000", w: 17, d: "M22.655 8.719c-1.802-1.801-4.726-1.801-6.564 0l-7.351 7.35c-.45.45-.45 1.2 0 1.65.45.449 1.2.449 1.65 0l7.351-7.351c.899-.899 2.362-.899 3.264 0 .9.9.9 2.364 0 3.264l-7.239 7.239c.9.899 2.362.899 3.263 0l5.589-5.589c1.836-1.838 1.836-4.763.037-6.563zm-2.475 2.437c-.451-.45-1.201-.45-1.65 0l-7.354 7.389c-.9.899-2.361.899-3.262 0-.45-.45-1.2-.45-1.65 0s-.45 1.2 0 1.649c1.801 1.801 4.726 1.801 6.564 0l7.351-7.35c.449-.487.449-1.239.001-1.688zm-2.439-7.35c-1.801-1.801-4.726-1.801-6.564 0l-7.351 7.351c-.45.449-.45 1.199 0 1.649s1.2.45 1.65 0l7.395-7.351c.9-.899 2.371-.899 3.27 0 .451.45 1.201.45 1.65 0 .421-.487.421-1.199-.029-1.649h-.021zm-2.475 2.437c-.45-.45-1.2-.45-1.65 0l-7.351 7.389c-.899.9-2.363.9-3.265 0-.9-.899-.9-2.363 0-3.264l7.239-7.239c-.9-.9-2.362-.9-3.263 0L1.35 8.719c-1.8 1.8-1.8 4.725 0 6.563 1.801 1.801 4.725 1.801 6.564 0l7.35-7.351c.451-.488.451-1.238 0-1.688h.002z" },
};
const TOUR = [
  { v: "tour-1-start", h: "Start your way", p: "Bring your old site over, describe your business and let the AI build it, or pick a ready-made template." },
  { v: "tour-2-ai", h: "Build from your AI app with MCP", p: "Build, change, fix and publish your site by chatting in Claude, ChatGPT or Cursor. No credit limit here. Then edit in Bilvo by hand or with AI." },
  { v: "tour-3-edit", h: "Edit & Customize Everything", p: "Change text, colours, photos and spacing with a click, or ask Bilvo's AI in your own words. No code." },
  { v: "tour-4-seo", h: "Fix SEO & AIO in one click", p: "Get found on Google and ChatGPT. Bilvo checks every page and fixes what's missing with one button." },
  { v: "tour-5-live", h: "Go live in one click & own your code", p: "Publish on your own domain with fast, secure Bilvo hosting. Download your source code anytime and host it anywhere." },
];
const onbPick = (n) => (document.querySelector(`input[name="${n}"]:checked`) || {}).value || "";
const onbErr = (id, t, focus) => { const e = $(id); e.textContent = t; e.hidden = !t; if (focus) focus.focus(); };
const onbToolV = () => (($("onbTool") || {}).value || "");   // the dropdown (2026-12-05); empty is fine
// the price comparison comes first, right after the questions, then the tour (2026-12-05)
// the comparison title stays on two lines (2026-12-05): shrink a little for a long name; if even 18px can't fit
// (a narrow window, a very long name), let it wrap rather than run into the price table. Again on every window resize.
function onbFitCmpTitle() {
  const h = $("tourH"); if (!h || !h.closest(".tour-frame.is-cmp")) return;
  h.style.fontSize = ""; h.style.whiteSpace = "";
  if (!h.clientWidth || getComputedStyle(h).whiteSpace !== "pre") return;
  let px = parseFloat(getComputedStyle(h).fontSize);
  while (h.scrollWidth > h.clientWidth + 1 && px > 18) { px -= 1; h.style.fontSize = px + "px"; }
  if (h.scrollWidth > h.clientWidth + 1) h.style.whiteSpace = "pre-line";
}
addEventListener("resize", () => { if (!$("onbS2") || $("onbS2").hidden) return; clearTimeout(onbFitCmpTitle.t); onbFitCmpTitle.t = setTimeout(onbFitCmpTitle, 80); });
const onbSlides = () => (ONB_CMP[onbToolV()] ? [{ cmp: onbToolV() }] : []).concat(TOUR);
// one row of bars for the whole onboarding (2026-12-05: "these numbers are not matching"): the questions are the first bar,
// then one per tour slide; the welcome card and the tour draw the same row
function helloBars() { $("helloDots").innerHTML = '<span class="on"><i style="transform:scaleX(.4)"></i></span>' + onbSlides().map(() => "<span><i></i></span>").join(""); }
function onbShow(m) {
  $("onbWho").textContent = "Signed in as " + m.email;
  const step = GS.onbStep || 0;
  ["onbS1", "onbS2"].forEach((id, i) => { $(id).hidden = i !== step; });
  if (step === 0) helloBars();
  document.querySelectorAll("#onbSteps li").forEach((li, i) => { const k = i - 1;     // the first item (the account) is always done
    li.classList.toggle("on", k === step); li.classList.toggle("done", k < step); li.querySelector("i").textContent = k < step ? "✓" : i + 1; });
  // the main loop re-renders every few seconds: the tour is drawn once per visit, then only Next / Back / the dots change it
  if (step === 1) { if (!GS.tourLive) { GS.tourLive = true; tourShow(GS.tourAt || 0); } } else { GS.tourLive = false; tourStop(); }
  if (!GS.onbFocused) { GS.onbFocused = true; setTimeout(() => { if (!$("onbS1").hidden && !$("onbName").value) $("onbName").focus(); }, 60); }
}
// log out / another account from the onboarding (Mamun's report 2026-11-10: "no logout or switch-account option")
$("onbOut").onclick = async () => { const b = $("onbOut"); b.disabled = true; b.textContent = "Logging out…";
  await api("/api/signout", { method: "POST" }).catch(() => null); location.replace(location.pathname); };
$("onbTool").addEventListener("change", () => { $("onbErr1").hidden = true; helloBars(); });
// Our own list for the website tool dropdown on a computer: the Mac's built-in list keeps its own small text whatever we set
// (2026-12-05: "These fonts still look too small"). The real <select> stays (value, keyboard, phones keep their picker).
(function onbToolMenu() {
  const sel = $("onbTool"), wrap = sel.parentNode;
  let menu = null;
  const close = () => { if (menu) { menu.remove(); menu = null; wrap.classList.remove("open"); } };
  const pick = (v) => { if (sel.value !== v) { sel.value = v; sel.dispatchEvent(new Event("change", { bubbles: true })); } close(); sel.focus(); };
  // on a computer the <select> takes no clicks (CSS: pointer-events none), so the browser's own list never opens; the box does
  wrap.addEventListener("mousedown", (e) => {
    if (matchMedia("(pointer: coarse)").matches || (menu && menu.contains(e.target))) return;
    e.preventDefault();
    if (menu) return close();
    sel.focus();
    menu = document.createElement("div");
    menu.className = "onb-menu"; menu.setAttribute("role", "listbox");
    [...sel.options].forEach((o) => {
      const b = document.createElement("button");
      b.type = "button"; b.setAttribute("role", "option"); b.textContent = o.textContent;
      if (!o.value) b.classList.add("ph");
      if (o.value === sel.value) { b.classList.add("on"); b.setAttribute("aria-selected", "true"); }
      b.addEventListener("click", () => pick(o.value));
      menu.appendChild(b);
    });
    wrap.appendChild(menu); wrap.classList.add("open");
  });
  sel.addEventListener("keydown", (e) => { if (menu && (e.key === "Escape" || e.key === "Tab")) close(); });
  document.addEventListener("mousedown", (e) => { if (menu && !wrap.contains(e.target)) close(); });
})();
$("onbS1").onsubmit = (ev) => {
  ev.preventDefault(); onbErr("onbErr1", "");
  if ($("onbName").value.trim().length < 1) return onbErr("onbErr1", "Please type your name.", $("onbName"));
  GS.onbStep = 1; GS.tourAt = 0; onbShow(GS.me);
};
// the tour: one clip at a time, muted and looping; Next / the dots / ← → move; a clip that can't play says so
const tourReduce = () => matchMedia("(prefers-reduced-motion: reduce)").matches;
// no lone last word on its own line (2026-12-03): glue the last two words; CSS text-wrap: pretty does the rest
const tourNoOrphan = (t) => t.replace(/ (\S+)$/, "\u00a0$1");
function tourStop() { const v = $("tourVid"); if (v) { try { v.pause(); } catch (x) {} } }
function tourShow(i) {
  const S = onbSlides(); i = Math.max(0, Math.min(S.length - 1, i)); GS.tourAt = i;
  const s = S[i], v = $("tourVid"), cmp = $("tourCmp"), last = i === S.length - 1;
  if (s.cmp) {
    const c = ONB_CMP[s.cmp]; tourStop(); v.hidden = true; $("tourPlay").hidden = true; cmp.hidden = false; $("tourMedia").classList.remove("noclip"); $("tourMedia").classList.add("is-cmp"); $("tourMedia").parentNode.classList.add("is-cmp");
    const fn = ($("onbName").value.trim().split(/\s+/)[0] || "").slice(0, 24);   // first name only (2026-12-05: "little personalized")
    $("tourH").textContent = `${fn ? fn + ", bring" : "Bring"} site from ${s.cmp}\n& save $${c.save}+ a year`;   // the benefit first (2026-12-05)
    requestAnimationFrame(onbFitCmpTitle);
    // the free move, said plainly (2026-12-05: "clearly mention that we do the full migration for free for a limited time")
    $("tourP").classList.add("is-offer"); $("tourTag").hidden = false;
    // fewer words (2026-12-05: "too many text and people often don't read it"): tag + title + three ticks + one link
    $("tourP").innerHTML = `<span class="cmp-line">${esc(`We bring your full ${s.cmp} site over,`)}<br>${esc("exactly as it is.")}</span><span class="cmp-list">${["Every page", "Every CMS item", "Same URLs, SEO & AIO intact"].map((t) => `<span><i aria-hidden="true"></i>${esc(t)}</span>`).join("")}`
      + `<a class="cmp-req" href="https://bilvo.io/support" target="_blank" rel="noopener">Request Free Migration<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M7 17L17 7"/><path d="M8 7h9v9"/></svg></a></span>`;
    // the comparison, redesigned (2026-12-03: "far far better and world-class. Use real brand logos"): their real logo
    // vs ours, Bilvo's column lifted as one glowing panel, ticks / crosses, and the yearly total at the bottom
    const L = ONB_LOGO[s.cmp], yr = c.save + 84, val = (t, us) => {
      const ok = us && /^(Included|Unlimited)$/.test(t), no = !us && t === "Not possible";
      return `<span class="vs-v">${ok ? '<i class="vs-ic vs-ok" aria-hidden="true"><svg viewBox="0 0 16 16" width="10" height="10" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M3.5 8.5l3 3 6-7"/></svg></i>' : ""}${no ? '<i class="vs-ic vs-no" aria-hidden="true"><svg viewBox="0 0 16 16" width="8" height="8" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"><path d="M4 4l8 8M12 4l-8 8"/></svg></i>' : ""}${esc(t)}</span>`; };
    cmp.innerHTML = `<table class="vs-t"><caption class="vs-sr">${esc(s.cmp)} compared with Bilvo</caption><thead><tr><th scope="col"><span class="vs-kick">Same site, per month</span></th>
      <th scope="col" class="vs-them"><span class="vs-brand"><span class="vs-logo" style="background:${L.bg};color:${L.fg}"><svg viewBox="0 0 24 24" width="${L.w || 15}" height="${L.w || 15}" fill="currentColor" aria-hidden="true"><path d="${L.d}"/></svg></span>${esc(s.cmp)}</span></th>
      <th scope="col" class="vs-us"><span class="vs-brand"><span class="vs-logo vs-bilvo"><svg viewBox="0 0 100 100" width="30" height="30" aria-hidden="true"><rect width="100" height="100" rx="22" fill="#1E3BFF"/><polygon points="23,19 54,19 67,32 67,46 36,46 23,33" fill="#FFD60A"/><polygon points="23,52 66,52 79,65 79,83 36,83 23,70" fill="#fff"/></svg></span>Bilvo</span></th></tr></thead>
      <tbody>${c.rows.map((r) => `<tr><th scope="row">${esc(r[0])}</th><td class="vs-them">${val(r[1])}</td><td class="vs-us">${val(r[2], 1)}</td></tr>`).join("")}</tbody>
      <tfoot><tr><th scope="row">Per year</th><td class="vs-them">$${yr}</td><td class="vs-us"><span class="vs-tot">$84</span><span class="vs-save">Save $${c.save}</span></td></tr></tfoot></table>
      <p class="tc-src">Yearly prices, Dec 2026 · <a href="${esc(c.url)}" target="_blank" rel="noopener">${esc(s.cmp)} pricing</a></p>`;
  } else {
    cmp.hidden = true; v.hidden = false; $("tourMedia").classList.remove("is-cmp"); $("tourMedia").parentNode.classList.remove("is-cmp"); $("tourH").style.fontSize = ""; $("tourH").style.whiteSpace = ""; $("tourH").textContent = s.h; $("tourP").classList.remove("is-offer"); $("tourTag").hidden = true; $("tourP").textContent = tourNoOrphan(s.p);
    const src = onbClip(s.v);
    if (v.dataset.src !== src) { v.dataset.src = src; v.poster = ONB_MEDIA + s.v + ".jpg?v=" + ONB_V; v.src = src; }
    $("tourPlay").hidden = true; $("tourMedia").classList.toggle("noclip", !!v.error);
    if (tourReduce()) { v.pause(); $("tourPlay").hidden = false; }
    else { const pr = v.play(); if (pr && pr.catch) pr.catch(() => { if (!v.error && v.dataset.src === src && !v.hidden && GS.tourLive) $("tourPlay").hidden = false; }); }
    const nx = S[i + 1]; if (nx && nx.v) { const h = onbClip(nx.v); if (![...document.querySelectorAll('link[rel="prefetch"]')].some((x) => x.getAttribute("href") === h)) { const l = document.createElement("link"); l.rel = "prefetch"; l.setAttribute("href", h); document.head.appendChild(l); } }
  }
  // story-style bars: the ones before are full, this one fills as its clip plays (the "Why switch" slide is full at once)
  $("tourDots").innerHTML = '<button type="button" class="done" data-k="-1" aria-label="Your answers"><i></i></button>' + S.map((x, k) => `<button type="button" role="tab" aria-selected="${k === i}" aria-label="${esc(x.cmp ? "Why switch" : x.h)}" data-k="${k}" class="${k < i ? "done" : k === i ? "on" + (s.cmp ? " done" : "") : ""}"><i></i></button>`).join("");
  $("tourNext").innerHTML = (last ? "Let's build " : s.cmp ? "Explore Bilvo " : "Next ") + `<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M18.5 12L5 12"/><path d="M13 18C13 18 19 13.58 19 12C19 10.42 13 6 13 6"/></svg>`;
  $("tourSkip").hidden = last;
}
$("tourDots").onclick = (e) => { const b = e.target.closest("[data-k]"); if (!b) return; if (+b.dataset.k < 0) { GS.onbStep = 0; return onbShow(GS.me); } tourShow(+b.dataset.k); };
$("tourPlay").onclick = () => { const v = $("tourVid"); const pr = v.play(); $("tourPlay").hidden = true; if (pr && pr.catch) pr.catch(() => { $("tourPlay").hidden = false; }); };
$("tourVid").addEventListener("error", () => { $("tourPlay").hidden = true; $("tourMedia").classList.add("noclip"); });
$("tourVid").addEventListener("loadeddata", () => { $("tourMedia").classList.remove("noclip"); });
$("tourVid").addEventListener("timeupdate", () => { const v = $("tourVid"), b = document.querySelector("#tourDots button.on i");
  if (b && v.duration) b.style.transform = `scaleX(${Math.min(1, v.currentTime / v.duration)})`; });
$("tourBack").onclick = () => { if ((GS.tourAt || 0) > 0) return tourShow(GS.tourAt - 1); GS.onbStep = 0; onbShow(GS.me); };
$("tourNext").onclick = () => { const S = onbSlides(); if ((GS.tourAt || 0) < S.length - 1) return tourShow((GS.tourAt || 0) + 1); onbFinish("done"); };
$("tourSkip").onclick = () => onbFinish("skipped");
addEventListener("keydown", (e) => { if ($("onbS2").hidden || $("vOnb").hidden || e.altKey || e.ctrlKey || e.metaKey || e.shiftKey || e.target.closest("input, textarea, dialog, [role=dialog]") || document.querySelector("dialog[open]")) return;
  if (e.key === "ArrowRight") tourShow((GS.tourAt || 0) + 1); else if (e.key === "ArrowLeft") tourShow((GS.tourAt || 0) - 1); });
// the answers are kept, then the ways to start open with the one that fits them marked Recommended
async function onbFinish(how) {
  onbErr("onbErr2", ""); if (onbFinish.busy) return; onbFinish.busy = true;
  const b = $("tourNext"), label = b.innerHTML; b.disabled = true; b.innerHTML = `<span class="spin"></span> One moment`;
  const prof = { name: $("onbName").value.trim(), tool: onbToolV() };     // "Your site is for" removed (2026-12-03)
  // a replay (#/welcome) by someone who already answered is only a look: the server replaces the whole profile, so it is not sent
  const replay = !!(GS.me && GS.me.profile && !GS.me.onb_again), em = (GS.me && GS.me.email) || "";
  const hasSite = !!(GS.me && (GS.me.has_sites || (GS.me.ws && GS.me.ws.site)) && !GS.me.onboard), again = !!(GS.me && GS.me.onb_again);   // has sites (server: also while the workspace sleeps), not a workspace still starting
  const p = replay ? { ok: true } : await api("/api/profile", jpost(prof)).catch(() => ({ ok: false }));
  onbFinish.busy = false; b.disabled = false; b.innerHTML = label;
  if (!p.ok) return onbErr("onbErr2", "Something went wrong. Please try again.");
  try { if (!replay) localStorage.setItem("gs_prof:" + em, JSON.stringify(prof)); localStorage.setItem("gs_onbtour", how + ":" + (GS.tourAt || 0)); if (!hasSite) localStorage.setItem("gs_ready", em); } catch (x) {}
  tourStop(); GS.tourLive = false;
  GS.recStart = ONB_TOOLS.includes(prof.tool) && GS.me && GS.me.imports && GS.me.imports.left > 0 ? "import" : "design";
  GS.onbStep = 0; GS.tourAt = 0; GS.onbReplay = false; GS.newStep = "pick"; GS.picksDrawn = false;
  if (!replay) GS.onbDone = true;
  if (GS.me) { GS.me.profile = true; GS.me.onb_again = false; }
  // the once-more round for someone who already has sites: back to their sites, not the new-site screen
  const to = again && hasSite ? "#/" : "#/new";
  if (location.hash === "#/welcome") { history.replaceState(null, "", to === "#/" ? location.pathname + location.search : to); tick(); } else go(to);   // ✕ / Back never lands in the tour again
}
// "Get your site ready" (onboarding v2, 2026-12-03): 5 small tasks in the editor, the same things the tour showed, the
// last one Go live. Only for people who came through the new onboarding (gs_ready), until done or closed. Each task opens its
// tool; it ticks itself when they really use it. Underneath, once: "How did you find us?" as one tap.
const READY = [
  { k: "text", t: "Change any text", d: "Click a heading on the page and type", go: () => { if (window.toast) toast("Click any text on your page, then type your own words."); } },
  { k: "ai", t: "Ask the AI for a change", d: "Say it in your own words", go: () => { const i = $("input"); if (i) { i.focus(); i.scrollIntoView({ block: "nearest" }); } } },
  { k: "phone", t: "Check it on a phone", d: "See the phone version", go: () => { const b = document.querySelector('#barCenter [data-dev="phone"]'); if (b) b.click(); } },
  { k: "seo", t: "Fix your SEO", d: "One click for Google", go: () => { const b = $("tSeo"); if (b) b.click(); } },
  { k: "live", t: "Go live", d: "Your own domain, from $7/month", go: () => { const b = $("tPublish"); if (b) b.click(); } },
];
const FOUND = ["Google", "YouTube", "AI chat", "A friend", "Social media", "Other"];
const readyKey = () => "gs_ready:" + ((GS.me && GS.me.email) || "");
function readyGet() { try { return JSON.parse(localStorage.getItem(readyKey()) || "null"); } catch (x) { return null; } }
function readySet(v) { try { localStorage.setItem(readyKey(), JSON.stringify(v)); } catch (x) {} }
function readyMark(k) { const st = readyGet(); if (!st || st.off || st.done.includes(k)) return; st.done.push(k); readySet(st); readyCard(); }
function readyCard() {
  // the onboarding just finished on this browser: start the list for this account
  try { const g = localStorage.getItem("gs_ready"); if (g && GS.me && GS.me.email && g === GS.me.email) { localStorage.removeItem("gs_ready"); if (!readyGet()) readySet({ done: [], off: false, min: innerHeight < 760 }); } } catch (x) {}
  const st = readyGet(), on = !!(st && !st.off && document.body.classList.contains("mode-builder") && GS.site && !sharedRef() && !$("canvas").hidden);
  let c = $("readyCard");
  if (!on) { if (c) c.hidden = true; return; }
  if (!c) { c = document.createElement("aside"); c.id = "readyCard"; c.className = "ready-card"; c.setAttribute("aria-label", "Get your site ready"); document.body.appendChild(c); }
  c.hidden = false;
  const n = READY.filter((x) => st.done.includes(x.k)).length, all = n === READY.length;
  const em = (GS.me && GS.me.email) || ""; let found = ""; try { const fd = localStorage.getItem("gs_found:" + em); found = localStorage.getItem("gs_prof:" + em) && !fd ? "ask" : fd === "thanks" ? "thanks" : ""; } catch (x) {}
  const mini = st.min || (GS.readyTight && !GS.readyForce);
  const html = mini ? `<button type="button" class="rc-pill" data-rc="open"><span class="rc-ring" style="--p:${n / READY.length}"></span>Get your site ready · ${n}/${READY.length}</button>`
    : `<div class="rc-h"><b>${all ? "Your site is ready" : "Get your site ready"}</b><span>${n}/${READY.length}</span><button type="button" class="rc-x" data-rc="min" aria-label="Make it smaller" title="Make it smaller"><svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true"><path d="M6 12h12"/></svg></button><button type="button" class="rc-x" data-rc="off" aria-label="Close the checklist" title="Close"><svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg></button></div>
      <div class="rc-bar"><i style="width:${n / READY.length * 100}%"></i></div>
      <ul class="rc-list">${READY.map((x) => { const d = st.done.includes(x.k); return `<li><button type="button" class="rc-it${d ? " ok" : ""}" data-go="${x.k}"><i aria-hidden="true">${d ? "✓" : ""}</i><span><b>${esc(x.t)}</b><em>${esc(x.d)}</em></span></button></li>`; }).join("")}</ul>
      ${found === "ask" ? `<div class="rc-found"><p>Quick one: how did you find us?</p><div>${FOUND.map((f) => `<button type="button" data-found="${esc(f)}">${esc(f)}</button>`).join("")}</div></div>` : found === "thanks" ? `<p class="rc-thanks">Thanks for telling us!</p>` : ""}`;
  if (c._h !== html) { c.innerHTML = html; c._h = html; }
  // the chat box can sit at the bottom of the left panel (AI on the left): the card goes above it, or stays small if there's no room
  const inp = $("input"), ir = inp && inp.offsetParent ? inp.getBoundingClientRect() : null;
  const lift = ir && ir.left < 64 + 292 && ir.right > 64 ? Math.max(16, Math.round(innerHeight - ir.top + 24)) : 16;
  if (c.style.bottom !== lift + "px") c.style.bottom = lift + "px";
  if (!mini && !GS.readyForce && innerHeight - lift - 90 < c.offsetHeight) { GS.readyTight = true; return readyCard(); }   // no room: small, not saved
}
document.addEventListener("click", (e) => {
  const c = e.target.closest("#readyCard");
  if (c) {
    const st = readyGet() || { done: [], off: false, min: false }, b = e.target.closest("[data-rc],[data-go],[data-found]"); if (!b) return;
    if (b.dataset.rc === "min") { st.min = true; GS.readyForce = false; readySet(st); return readyCard(); }
    if (b.dataset.rc === "open") { st.min = false; GS.readyForce = true; readySet(st); return readyCard(); }   // asked for: opens even if tight
    if (b.dataset.rc === "off") { st.off = true; readySet(st); if (window.toast) toast("Checklist closed."); return readyCard(); }
    if (b.dataset.go) { const x = READY.find((r) => r.k === b.dataset.go); if (x) x.go(); return; }
    if (b.dataset.found) {
      const em = (GS.me && GS.me.email) || "", fk = "gs_found:" + em; let prof = null; try { prof = JSON.parse(localStorage.getItem("gs_prof:" + em) || "null"); } catch (x) {}
      if (!prof || !prof.name || c.dataset.busy) return;
      c.dataset.busy = "1";                 // the answers they gave a moment ago + this one (the server keeps the whole profile as sent)
      api("/api/profile", jpost(Object.assign({}, prof, { found: b.dataset.found }))).then((r) => r && r.ok, () => false).then((ok) => {
        delete c.dataset.busy; if (!ok) { if (window.toast) toast("Couldn't save that. Please try again."); return; }
        try { localStorage.setItem(fk, "thanks"); } catch (x) {} readyCard();
        setTimeout(() => { try { localStorage.setItem(fk, "1"); } catch (x) {} readyCard(); }, 2500);
      });
    }
    return;
  }
  // the real thing ticks its task: the phone view opened, Fix everything pressed (text typed: editor.js; the AI asked: sendNow;
  // published: the Publish window, all through gsReadyTick)
  if (!readyGet()) return;
  if (e.target.closest('#barCenter [data-dev="phone"]')) readyMark("phone");
  else if (e.target.closest("#seoAll")) readyMark("seo");
}, true);
window.gsReadyTick = (k) => { if (GS.me && GS.me.email && !sharedRef()) readyMark(k); };
setInterval(() => { if (!document.hidden) readyCard(); }, 1500);
addEventListener("resize", () => { GS.readyTight = false; });      // more room now: measured again on the next check
function onbBar() {
  let on = false; try { on = localStorage.getItem("gs_onb") === "1"; } catch (x) {}
  const st = GS.st || {}, m = GS.me || {}, bar = $("onbBar");
  if (on && (st.handed_over || (st.done || []).includes("checks"))) { try { localStorage.removeItem("gs_onb"); } catch (x) {} on = false; }
  if (!on) { if (bar) bar.remove(); return; }
  const signed = !!st.signed_in, uns = !!(m.unsplash && (m.unsplash.connected || m.unsplash.skipped)) || GS.unsDismissed || !!(st.ais && !st.ais.claude);
  const cur = !signed ? 1 : !uns ? 2 : 4;
  // the first steps now happen before the site opens; once only "your site is built" is left, the chat's own
  // progress says it all, so the bar goes away (2026-10-22)
  if (cur === 4) { try { localStorage.removeItem("gs_onb"); } catch (x) {} if (bar) bar.remove(); return; }
  const names = ["Connect your AI", "Better photos", "Your business", "Your site is built"];
  const hint = cur === 1 ? (webAI() ? "Add your Anthropic API key below. Your site starts building the moment it's in." : "Connect your AI plan below. Your site starts building the moment you're in.")
    : cur === 2 ? "Your site is already building. Connect Unsplash below for real photos, or skip it."
    : "Sit back: your site is building. Watch it come together, then edit anything.";
  const html = `<ol>${names.map((n, i) => `<li class="${i + 1 < cur ? "done" : i + 1 === cur ? "on" : ""}"><i>${i + 1 < cur ? "✓" : i + 1}</i>${esc(n)}</li>`).join("")}</ol><p>${esc(hint)}</p>`;
  let b = bar; if (!b) { b = document.createElement("div"); b.id = "onbBar"; b.className = "onb-bar"; $("chatTop").before(b); }
  if (b._h !== html) { b.innerHTML = html; b._h = html; }
}

// sign in / sign up (2026-10-22): the store's own sign-in on this page. A one-time email link (it also creates a free
// account) comes back to /builder/#s=<session>; "Continue with Google" uses the store's Google sign-in and comes back here too.
(function signIn() {
  const f = $("signForm"); if (!f) return;
  const here = location.pathname.replace(/[^A-Za-z0-9\-._~\/]/g, "") || "/";
  // back to this page after the link / Google: a path while the builder still shares bilvo.io, the full address on build.bilvo.io
  // + the template a "Use template" link chose (USE_TPL): it comes back in the address, even when the email link opens elsewhere
  const nq = [THEN ? "then=" + encodeURIComponent(THEN) : "", USE_TPL.id ? "use=" + USE_TPL.id : ""].filter(Boolean).join("&");
  const NEXT = (location.origin === STORE ? here : location.origin + here) + (nq ? "?" + nq : "");
  const q = new URLSearchParams(location.search);
  if (q.get("expired")) { $("signErr").textContent = "That link expired or was already used. Send yourself a new one."; $("signErr").hidden = false; }
  if (q.get("inactive")) { $("signErr").textContent = "This account doesn't have an active plan. Questions? bilvo.io/support"; $("signErr").hidden = false; }
  f.onsubmit = async (e) => {
    e.preventDefault();
    const email = $("signEmail").value.trim(), err = $("signErr"), b = $("signSend");
    err.hidden = true;
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) { err.textContent = "That email doesn't look right."; err.hidden = false; $("signEmail").focus(); return; }
    b.disabled = true; b.innerHTML = `<span class="spin"></span> Sending`;
    let ok = false, msg = "";
    try { const r = await fetch(STORE + "/api/auth/email", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ email, next: NEXT }) });
      ok = r.ok; if (!ok) msg = ((await r.json().catch(() => ({}))).message || ""); } catch (x) { msg = "Bilvo isn't reachable right now. Please try again."; }
    b.disabled = false; b.textContent = "Email me a sign-in link";
    if (!ok) { err.textContent = msg || "Couldn't send the link. Please try again."; err.hidden = false; return; }
    $("signTo").textContent = email; f.hidden = true; $("signGoogle").hidden = true; $("signOr").hidden = true; $("signSent").hidden = false;
  };
  $("signAgain").onclick = () => { $("signSent").hidden = true; f.hidden = false; if (GS.google) { $("signGoogle").hidden = false; $("signOr").hidden = false; } $("signEmail").select(); };
  // Google: shown only when the store has it switched on
  fetch(STORE + "/api/collections/users/auth-methods", { cache: "no-store" }).then((r) => r.ok ? r.json() : null).then((j) => {
    const g = j && j.oauth2 && j.oauth2.enabled ? (j.oauth2.providers || []).find((x) => x.name === "google") : null;
    if (!g) return;
    GS.google = g; $("signGoogle").hidden = false; $("signOr").hidden = false;
    $("signGoogle").onclick = () => {          // Google's return page lives on the store: it starts there and comes back here
      $("signGoogle").disabled = true; $("signGoogle").querySelector("span").textContent = "Opening Google…";
      if (location.origin === STORE) {
        try { sessionStorage.setItem("gs_google", JSON.stringify({ state: g.state, verifier: g.codeVerifier, next: NEXT })); } catch (x) {}
        location.href = g.authURL + encodeURIComponent(location.origin + "/auth/google");
      } else location.href = STORE + "/go/google?next=" + encodeURIComponent(NEXT);   // a quiet "Opening Google…" page, never the website's login
    };
  }).catch(() => {});
})();

// signed-out page demo (v3, 2026-10-22): a real Bilvo site (Castbay, a copy in static/demo) inside the window —
// describe → build → explore → edit a heading → add a section with AI → change the style → SEO check → publish.
(function demoLoop() {
  const d = document.querySelector("#vOut .demo"), t = $("demoType"); if (!d || !t) return;
  const MSG = "A website for Castbay: podcast hosting that clips every episode. Warm and friendly, for independent shows.";
  const site = d.querySelector(".demo-site"), frame = $("dsFrame"), ifr = $("dsIframe"), cur = $("dsCur"), toast = $("dsToast"), sel = $("dsSel");
  const labels = [...d.querySelectorAll(".demo-labels li")];
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const step = (n, label) => { d.dataset.step = n; labels.forEach((l, i) => l.classList.toggle("on", i === label)); };
  let scale = 1;
  const fit = () => { scale = frame.clientWidth / 1280 || 1; ifr.style.transform = `scale(${scale})`; ifr.style.height = frame.clientHeight / scale + "px"; };
  addEventListener("resize", fit);
  const win = () => ifr.contentWindow, doc = () => ifr.contentDocument;
  // an element inside the site → a box in the demo's own coordinates
  const box = (el) => { const r = el.getBoundingClientRect(); return { x: frame.offsetLeft + r.left * scale, y: frame.offsetTop + r.top * scale, w: r.width * scale, h: r.height * scale }; };
  const pt = (x, y) => { cur.style.left = x / site.clientWidth * 100 + "%"; cur.style.top = y / site.clientHeight * 100 + "%"; };
  const at = (el, fx = 0.5, fy = 0.5) => { const r = el.getBoundingClientRect(), a = site.getBoundingClientRect(); pt(r.left - a.left + r.width * fx, r.top - a.top + r.height * fy); };
  const atIn = (el, fx = 0.5, fy = 0.5) => { const b = box(el); pt(b.x + b.w * fx, b.y + b.h * fy); };
  const click = async (el) => { cur.classList.add("click"); el && el.classList.add("press"); await wait(160); cur.classList.remove("click"); el && el.classList.remove("press"); };
  const say = async (txt, ms) => { toast.textContent = txt; toast.classList.add("on"); await wait(ms); toast.classList.remove("on"); };
  const scrollTo = async (y, ms = 1400) => { win().scrollTo({ top: Math.max(0, y), behavior: "smooth" }); await wait(ms); };
  const secTop = (q) => { const e = doc().querySelector(q); return e ? e.getBoundingClientRect().top + win().scrollY : 0; };
  const typeTo = async (el, text, ms) => { el.textContent = ""; for (let i = 1; i <= text.length; i++) { el.textContent = text.slice(0, i); await wait(ms); } };
  const THEME = { "--accent": "#0F766E", "--accent-hover": "#0B5F58", "--accent-soft": "#E6F4F2", "--accent-rgb": "15, 118, 110", "--btn-glint": "#5EC4B6" };
  const NEW = `<section class="section wrap" data-demo-new style="opacity:0;transform:translateY(16px);transition:opacity .6s,transform .6s">
    <h2 style="margin:0 0 32px;font-size:44px;letter-spacing:-.02em">Hosts love their clips</h2>
    <div style="display:grid;grid-template-columns:repeat(3,1fr);gap:20px">${[["face-kofi", "Kofi", "Clips were up before I'd finished editing the episode."], ["face-maya", "Maya", "Our listeners tripled after we posted the weekly clips."], ["face-theo", "Theo", "Show notes write themselves now. I just record."]]
      .map(([f, n, q]) => `<figure style="margin:0;padding:28px;border-radius:20px;background:var(--paper);border:1px solid var(--line)"><blockquote style="margin:0 0 20px;font-size:19px;line-height:1.5">“${q}”</blockquote>
        <figcaption style="display:flex;align-items:center;gap:12px;font-weight:600"><img src="assets/${f}.webp" alt="" style="width:44px;height:44px;border-radius:50%;object-fit:cover">${n}<span style="margin-left:auto;color:var(--accent)">★★★★★</span></figcaption></figure>`).join("")}</div></section>`;
  let h1html = null, loaded = false;
  const reset = () => {
    const D = doc(); if (!D) return;
    const h = D.querySelector("h1"); if (h && h1html != null) h.innerHTML = h1html;
    D.querySelectorAll("[data-demo-new]").forEach((x) => x.remove());
    Object.keys(THEME).forEach((k) => D.documentElement.style.removeProperty(k));
    win().scrollTo(0, 0);
    ["dsPanel", "dsSeo", "dsAdd", "dsAsk", "dsWork"].forEach((id) => $(id).classList.remove("on")); sel.classList.remove("on");
    $("dsT2").classList.remove("on"); d.querySelector(".ds-panel .t1").classList.remove("off");
    d.querySelectorAll(".ds-seo li").forEach((x) => x.classList.remove("ok")); $("dsRing").style.strokeDashoffset = 97.4; $("dsScore").textContent = "0";
    const b = $("dsBuild"); b.style.transition = "none"; b.classList.remove("go"); void b.offsetWidth; b.style.transition = "";
    toast.classList.remove("on"); pt(site.clientWidth * 0.85, site.clientHeight * 0.9);
  };
  (async () => {
    for (;;) {
      if ($("vOut").hidden || document.hidden) { await wait(1000); continue; }
      if (!loaded) {            // the site loads only when someone is actually on this page
        ifr.src = P + "/static/demo/castbay/index.html"; fit();
        await new Promise((r) => { ifr.onload = r; setTimeout(r, 8000); }); loaded = true; fit();
        const h = doc() && doc().querySelector("h1"); h1html = h ? h.innerHTML : null;
      }
      if (!doc() || !doc().querySelector("h1")) { await wait(2000); continue; }
      reset(); step(0, 0); t.textContent = "";
      for (let i = 1; i <= MSG.length; i++) { t.textContent = MSG.slice(0, i); await wait(i % 12 ? 26 : 70); }
      await wait(400); step(1, 0); await wait(1700);
      step(2, 1); $("dsBuild").classList.add("go"); await wait(2700);
      // explore: scroll through a few real sections, then back up
      step(3, 2);
      for (const q of ['[data-section="features"]', '[data-section="proof"]', '[data-section="pricing"]']) await scrollTo(secTop(q) - 40, 1700);
      await scrollTo(0, 1300);
      // edit text: the main heading
      step(4, 3); const h = doc().querySelector("h1"), hb = box(h);
      atIn(h, 0.3, 0.55); await wait(1000); await click();
      Object.assign(sel.style, { left: hb.x - 4 + "px", top: hb.y - 4 + "px", width: hb.w + 8 + "px", height: hb.h + 8 + "px" }); sel.classList.add("on"); await wait(400);
      await typeTo(h, "Talk once. We clip all week.", 45); await wait(300); sel.classList.remove("on"); await say("Saved", 1000);
      // add a section with AI, before the pricing
      step(5, 4); await scrollTo(secTop('[data-section="pricing"]') - frame.clientHeight / scale * 0.55, 1300);
      const pr = doc().querySelector('[data-section="pricing"]'), gy = box(pr).y;
      $("dsAdd").style.top = gy + "px"; $("dsAdd").classList.add("on"); at($("dsAdd").querySelector("span")); await wait(1000); await click();
      $("dsAdd").classList.remove("on"); $("dsAsk").style.top = gy + 14 + "px"; $("dsAsk").classList.add("on"); $("dsAskT").textContent = ""; await wait(350);
      await typeTo($("dsAskT"), "Three reviews from podcast hosts, with their photo", 30);
      at($("dsAsk").querySelector("b")); await wait(800); await click(); $("dsAsk").classList.remove("on");
      $("dsWork").style.top = gy + "px"; $("dsWork").classList.add("on"); await wait(1700); $("dsWork").classList.remove("on");
      pr.insertAdjacentHTML("beforebegin", NEW); const nw = doc().querySelector("[data-demo-new]");
      requestAnimationFrame(() => { nw.style.opacity = 1; nw.style.transform = "none"; });
      await scrollTo(secTop("[data-demo-new]") - 60, 1300); await say("Section added in your site's style", 1500);
      // change the style
      step(6, 5); await scrollTo(0, 900); at($("dsStyle")); await wait(900); await click($("dsStyle")); $("dsPanel").classList.add("on"); await wait(600);
      at($("dsT2")); await wait(900); await click(); $("dsT2").classList.add("on"); d.querySelector(".ds-panel .t1").classList.add("off");
      Object.entries(THEME).forEach(([k, v]) => doc().documentElement.style.setProperty(k, v)); await wait(1500); $("dsPanel").classList.remove("on");
      // SEO check
      step(7, 6); at($("dsSeoBtn")); await wait(900); await click($("dsSeoBtn")); $("dsSeo").classList.add("on"); await wait(300);
      $("dsRing").style.strokeDashoffset = 97.4 * (1 - 0.96);
      for (let n = 0; n <= 96; n += 4) { $("dsScore").textContent = n; await wait(28); }
      for (const li of d.querySelectorAll(".ds-seo li")) { li.classList.add("ok"); await wait(260); }
      await wait(900); $("dsSeo").classList.remove("on");
      // publish
      step(8, 7); at($("dsPub")); await wait(900); await click($("dsPub")); await say("Live at castbay.bilvo.live", 2400);
      await wait(700);
    }
  })();
})();

// the new-site box grows with what's typed (up to ~half the screen, then scrolls) and ⌘/Ctrl+Enter starts the build
(function () {
  const ta = $("prompt"); if (!ta) return;
  const fit = () => { ta.style.height = "auto"; ta.style.height = Math.min(ta.scrollHeight + 2, innerHeight * 0.46) + "px"; };
  // no MutationObserver here: fit() changes the box's style, which re-triggered it forever and froze the page (2026-10-22)
  ta.addEventListener("input", fit); ta.addEventListener("focus", fit); window.fitPrompt = fit; setTimeout(fit, 0);
  ta.addEventListener("keydown", (e) => { if (e.key === "Enter" && (e.metaKey || e.ctrlKey || (ta.id === "prompt" && newPickVal("mode") === "blank"))) { e.preventDefault(); const b = $("btnCreate"); if (b) b.click(); } });
})();

// The builder's own frame never scrolls (2026-11-12: "When I edit any element, this sidebar goes hidden. When I move the
// mouse, it comes back again. that's why screen jumps"): the page, the workspace and the canvas are fixed boxes with their
// overflow hidden, but a browser still slides such a box sideways to keep something focused in view (a word being typed in
// the page frame, a field in a panel). Any such slide is put straight back; the boxes that are meant to scroll (the stage, the
// panels, the layer list) are not touched.
(() => {
  const SHELL = () => [document.documentElement, document.body, document.getElementById("vWs"), document.getElementById("canvas")];
  // only in the editor: the Sites list, the new-site steps and the other views scroll the page as they should
  const fix = (t) => { if (t && document.body.classList.contains("mode-builder") && (t.scrollLeft || t.scrollTop)) { t.scrollLeft = 0; t.scrollTop = 0; } };
  addEventListener("scroll", (e) => {
    const t = e.target === document ? document.scrollingElement : e.target;
    if (SHELL().includes(t)) fix(t);
  }, true);
  // a slide that came with no scroll event (some browsers move an overflow-hidden box silently on focus): checked on focus too
  window.gsShellFix = () => requestAnimationFrame(() => SHELL().forEach(fix));
  addEventListener("focusin", window.gsShellFix, true);
})();
