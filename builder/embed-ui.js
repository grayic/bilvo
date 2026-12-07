// The "Embed code" block in the visual builder (2026-11-15). Drawn by gsembed.js (the same file the AI and the MCP use).
// This file adds: EmbedUI.build() for the Blocks panel, the sealed frames on the canvas (the page here may not run scripts,
// so the builder puts each block's frame in itself: the code plays while you edit), their "Fit the content" height, and the
// "Embed code" card when a block is picked (code, height, background, load when visible).
// The frames are the builder's own (data-gs-ed-clone + data-gs-embed-live): never saved, never layers. The code runs only in
// a sealed frame (gsembed.js SANDBOX, no same-origin), so it can't reach the builder, the account or the site.
(function () {
  const esc = (s) => String(s ?? "").replace(/[&<>"'`]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;", "`": "&#96;" })[c]);
  const E = () => window.Editor, I = () => window.Inspector, M = () => window.GSEmbed;
  const say = (m) => { if (window.toast) toast(m); };
  const EU = window.EmbedUI = {};
  // test accounts first (2026-11-15, live is frozen): the tile shows with the test accounts' builder screens (/static-b/),
  // on staging and locally. Blocks already on a page always work (settings card, frames), whoever opens it.
  // the code is the site owner's: an invited editor sees and moves a block but never adds one or changes its code
  // (like Site settings → Custom code; the workspace refuses it too, wsd.py /__save + gsembeds.member_guard)
  EU.owner = () => !(window.GS && GS.ws && GS.ws.shared);
  EU.on = () => !!M() && EU.owner() && (window.GS_EMBED === true || !!document.querySelector('script[src*="/static-b/"]') || /^(buildstage\.|localhost$|127\.0\.0\.1$)/.test(location.hostname));
  const up = () => "../".repeat(Math.max(0, String((E() && E().page) || "").split("/").length - 1));
  // the sealed frame can't send the sign-in cookie, so on the canvas it loads from the site's preview-key address (the one
  // Preview already uses, scoped to this site): the code's own files (assets/…, images/…) load in the editor as in Preview
  const root = () => { try { return GS.ws.pbase ? new URL(GS.ws.pbase + "/p/site/", location.href).href : up(); } catch (e) { return up(); } };
  const row = (label, ctl, cls) => `<div class="pr${cls ? " " + cls : ""}"><span class="pl"><span>${label}</span></span><div class="pc">${ctl}</div></div>`;
  const sw = (k, on, tip) => `<label class="vu-sw"${tip ? ` title="${esc(tip)}"` : ""}><input type="checkbox" data-eu-k="${k}"${on ? " checked" : ""}><i></i></label>`;
  const CHEV = '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" aria-hidden="true"><path d="M18 9.00005C18 9.00005 13.5811 15 12 15C10.4188 15 6 9 6 9" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/></svg>';
  const TICK = '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" aria-hidden="true"><path d="M5 14L8.5 17.5L19 6.5" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>';
  const drop = (key, cur, opts) => `<div class="vdd" data-eudd="${key}"><button type="button" class="vdd-b" aria-haspopup="listbox" aria-expanded="false"><span>${esc((opts.find((o) => o[0] === cur) || opts[0])[1])}</span>${CHEV}</button>
    <div class="vdd-m" role="listbox" hidden>${opts.map(([v, l]) => `<button type="button" role="option" data-v="${esc(v)}" class="${v === cur ? "on" : ""}" aria-selected="${v === cur}"><span>${esc(l)}</span>${v === cur ? TICK : ""}</button>`).join("")}</div></div>`;

  // the block's styles + script in the page's <head> (the script runs on the live site and in Preview, never here)
  function ensureHead(d) {
    d = d || (E().getDoc && E().getDoc()); if (!d || !M()) return false;
    let st = d.getElementById(M().STYLE_ID), ch = false;
    if (!st) { st = d.createElement("style"); st.id = M().STYLE_ID; const cs = d.head && d.head.querySelector("meta[charset]"); if (cs) cs.after(st); else (d.head || d.documentElement).prepend(st); ch = true; }
    if (st.textContent.trim() !== M().css.trim()) { st.textContent = "\n" + M().css + "\n"; ch = true; }
    let js = d.getElementById(M().SCRIPT_ID);
    if (!js) { js = d.createElement("script"); js.id = M().SCRIPT_ID; d.head.appendChild(js); ch = true; }
    if (js.textContent !== M().RUNTIME) { js.textContent = M().RUNTIME; ch = true; }
    return ch;
  }
  // the builder's look for a block while editing: an empty one says what to do; frames don't take the clicks (the block is picked)
  // never empty-looking while editing (2026-11-15): a faint outline and a small "Embed code" label (its layer name) on
  // every block, and a minimum height, whatever its code shows (or before it has loaded); never on the live site or Preview
  const ED_CSS = `[data-gs-embed]>iframe[data-gs-embed-live]{pointer-events:none!important}
    .gs-embed[data-gs-embed]{outline:1px dashed rgba(100,116,139,.45);outline-offset:-1px;min-height:48px}
    .gs-embed[data-gs-embed][data-code]::after{content:"</> " attr(data-gs-name);position:absolute;left:8px;top:8px;z-index:2;pointer-events:none;
      font:600 11px/1 system-ui,sans-serif;letter-spacing:.01em;color:#334155;background:rgba(255,255,255,.88);border:1px solid rgba(100,116,139,.3);
      border-radius:6px;padding:4px 7px;box-shadow:0 1px 2px rgba(15,23,42,.06)}
    .gs-embed[data-gs-embed]:not([data-code]){display:grid!important;place-items:center;min-height:140px;height:auto!important;aspect-ratio:auto!important;border:1.5px dashed rgba(100,116,139,.45);border-radius:12px;background:repeating-linear-gradient(135deg,rgba(148,163,184,.10) 0 12px,rgba(148,163,184,.04) 12px 24px)}
    .gs-embed[data-gs-embed]:not([data-code])::after{content:"Embed code · paste your code in the panel on the right";font:500 13px/1.4 system-ui,sans-serif;color:#64748b;padding:16px;text-align:center}`;

  // one sealed frame per block (again when its code or background changes)
  EU.live = (el) => {
    if (!el || !M()) return;
    el.querySelectorAll(":scope > iframe[data-gs-embed-live]").forEach((f) => f.remove());
    const src = M().src(el, root(), (E() && E().page) || "index.html"); if (!src) return;
    const d = el.ownerDocument, f = d.createElement("iframe");
    f.setAttribute("data-gs-embed-live", ""); f.setAttribute("data-gs-ed-clone", ""); f.setAttribute("sandbox", M().SANDBOX);
    f.setAttribute("referrerpolicy", "no-referrer"); f.setAttribute("title", el.getAttribute("data-title") || "Embedded content"); f.tabIndex = -1;
    f._gsKey = (el.getAttribute("data-code") || "") + "|" + el.getAttribute("data-bg");
    f.src = src; el.appendChild(f);
  };
  const key = (el) => (el.getAttribute("data-code") || "") + "|" + el.getAttribute("data-bg");
  const sync = (d) => d.querySelectorAll("[data-gs-embed]").forEach((el) => {
    const f = el.querySelector(":scope > iframe[data-gs-embed-live]");
    if (!el.hasAttribute("data-code")) { if (f) f.remove(); return; }
    if (!f || f._gsKey !== key(el)) EU.live(el);
  });
  // a new page in the canvas: styles, frames, heights, and a watch for blocks added, pasted, undone or changed later
  EU.attach = (d) => {
    if (!d || !M()) return false;
    const w = d.defaultView; let ch = false;
    if (!d.getElementById("gs-ed-embed")) { const s = d.createElement("style"); s.id = "gs-ed-embed"; s.textContent = ED_CSS; (d.head || d.documentElement).appendChild(s); }
    if (w && !w._gsEmbedMsg) {
      w._gsEmbedMsg = true;
      w.addEventListener("message", (e) => {
        const m = e.data; if (!m || m.gsEmbed !== 1 || typeof m.h !== "number" || !isFinite(m.h)) return;
        for (const f of d.querySelectorAll("iframe[data-gs-embed-live]")) if (f.contentWindow === e.source) {
          if (f.parentNode && f.parentNode.getAttribute("data-height") === "auto") f.style.height = Math.max(20, Math.min(6000, Math.round(m.h))) + "px";
          return;
        }
      });
    }
    if (d.querySelector("[data-gs-embed]")) { ch = ensureHead(d); sync(d); }
    if (w && !d._gsEmbedObs && w.MutationObserver) {
      let t = 0;
      d._gsEmbedObs = new w.MutationObserver((ms) => {
        if (!ms.some((m) => m.type === "attributes" ? m.target.hasAttribute && m.target.hasAttribute("data-gs-embed")
          : [...m.addedNodes].some((n) => n.nodeType === 1 && n.tagName !== "IFRAME" && (n.matches("[data-gs-embed]") || n.querySelector("[data-gs-embed]"))))) return;
        clearTimeout(t); t = setTimeout(() => sync(d), 60);
      });
      d._gsEmbedObs.observe(d.body || d.documentElement, { subtree: true, childList: true, attributes: true, attributeFilter: ["data-code", "data-bg"] });
    }
    return ch;
  };
  EU.build = (d, cfg) => {
    const t = d.createElement("template"); t.innerHTML = M().html(cfg || {});
    const el = t.content.firstElementChild; el.setAttribute("data-gs-user", ""); ensureHead(d); EU.attach(d);
    return el;
  };

  // ---------- the card ----------
  const box = (el) => el && el.closest && el.closest("[data-gs-embed]");
  const kb = (s) => { const n = M().bytes(s); return n < 1024 ? n + " bytes" : Math.round(n / 102.4) / 10 + " kB"; };
  EU.panel = (el) => {
    const b = box(el); if (!b || !M()) return "";
    const own = EU.owner(), c = M().read(b), RN = { "16/9": "16:9 · Wide", "4/3": "4:3 · Classic", "1/1": "1:1 · Square", "3/4": "3:4 · Portrait", "9/16": "9:16 · Tall", "21/9": "21:9 · Cinema" };
    return `<section class="pg vu eu"><h4><span>Embed code</span></h4>
      <div class="eu-code"><label class="nf fm-ta"><textarea data-eu-code rows="9"${own ? "" : " readonly"} spellcheck="false" autocomplete="off" autocapitalize="off" placeholder="Paste HTML, CSS and JavaScript here, like a widget's embed code or your own animation" aria-label="Embed code">${esc(c.code)}</textarea></label>
        <div class="eu-bar"><span class="dim small" data-eu-size>${!own ? "Only the site owner can change this code" : c.code ? kb(c.code) + " of " + M().MAX_KB + " kB" : "Up to " + M().MAX_KB + " kB"}</span>${own ? `<button type="button" class="btn sm" data-eu-apply>Update</button>` : ""}</div></div>
      ${row("Height", drop("height", c.height, M().HEIGHTS.map((h) => [h, M().HEIGHT_NAMES[h]])))}
      ${c.height === "ratio" ? row("Ratio", drop("ratio", c.ratio, M().RATIOS.map((r) => [r, RN[r] || r.replace("/", ":")])))
        : row(c.height === "auto" ? "Start height" : "Height", `<label class="nf"><input data-eu-h inputmode="numeric" value="${c.h}" aria-label="Height in pixels"><i>px</i></label>`, "", )}
      <div class="vu-sws">
        ${row("See-through background", sw("transparent", c.transparent, "Off: the box has a white background"))}
        ${row("Load when visible", sw("lazy", c.lazy, "Starts when a visitor scrolls near it: a faster page. Turn off for the top of the page"))}
      </div>
      ${row("Description", `<label class="nf"><input data-eu-title value="${esc(c.title)}" placeholder="What it shows (for screen readers)"></label>`)}
      <p class="vu-note">It runs in a sealed box: it can't change your website, see your account or reach the builder. If the code breaks, only this box is empty.${c.height === "auto" ? " The box grows and shrinks with what's inside it." : ""}</p>
    </section>`;
  };
  EU.wire = (bx, el) => {
    const b = box(el); if (!b || !bx.querySelector(".eu")) return;
    const redraw = () => setTimeout(() => I().show(el.isConnected ? el : b), 30);
    const set = (patch, quiet) => {
      let c;
      const loose = !("code" in patch);                      // the size limit is checked when the code changes, never on other settings
      try { c = Object.assign(M().read(b), patch); M().clean(c, loose); } catch (e) { say(e.message); return false; }
      if (E().markStep) E().markStep();
      M().apply(b, c, loose); ensureHead(b.ownerDocument);
      const f = b.querySelector(":scope > iframe[data-gs-embed-live]");
      if (f) { f.setAttribute("title", c.title || "Embedded content"); if (c.height !== "auto") f.style.height = ""; }
      sync(b.ownerDocument);
      E().save(); if (!quiet) redraw();
      return true;
    };
    const ta = bx.querySelector("[data-eu-code]"), sz = bx.querySelector("[data-eu-size]");
    const apply = () => { if (!EU.owner()) return; if (ta.value !== M().read(b).code && set({ code: ta.value }, true)) { say(ta.value.trim() ? "Embed code updated." : "Embed code cleared."); redraw(); } };
    ta.oninput = () => { if (!EU.owner()) return; sz.textContent = ta.value ? kb(ta.value) + " of " + M().MAX_KB + " kB" : "Up to " + M().MAX_KB + " kB"; };
    ta.onchange = apply;
    ta.onkeydown = (e) => {
      e.stopPropagation();                                            // typing code never triggers the builder's shortcuts
      if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) { e.preventDefault(); apply(); }
      if (e.key === "Tab" && !e.shiftKey && EU.owner()) { e.preventDefault(); const s = ta.selectionStart, en = ta.selectionEnd; ta.setRangeText("  ", s, en, "end"); ta.oninput(); }
    };
    const ap = bx.querySelector("[data-eu-apply]"); if (ap) ap.onclick = apply;
    bx.querySelectorAll("[data-eudd]").forEach((w) => {
      const bt = w.querySelector(".vdd-b"), m = w.querySelector(".vdd-m");
      const shut = () => { m.hidden = true; bt.setAttribute("aria-expanded", "false"); w.classList.remove("open"); document.removeEventListener("pointerdown", out, true); };
      const out = (e) => { if (!w.contains(e.target)) shut(); };
      bt.onclick = () => { if (!m.hidden) return shut(); m.hidden = false; bt.setAttribute("aria-expanded", "true"); w.classList.add("open"); document.addEventListener("pointerdown", out, true); const on = m.querySelector(".on") || m.firstElementChild; on && on.focus(); };
      m.onclick = (e) => { const o = e.target.closest("[data-v]"); if (!o) return; shut(); set({ [w.dataset.eudd]: o.dataset.v }); };
      m.onkeydown = (e) => { const os = [...m.querySelectorAll("[data-v]")], i = os.indexOf(document.activeElement);
        if (e.key === "ArrowDown" || e.key === "ArrowUp") { e.preventDefault(); (os[(i + (e.key === "ArrowDown" ? 1 : os.length - 1)) % os.length] || os[0]).focus(); }
        if (e.key === "Escape") { e.preventDefault(); shut(); bt.focus(); } };
    });
    const h = bx.querySelector("[data-eu-h]");
    if (h) {
      h.onchange = () => set({ h: parseFloat(h.value) || 400 }, true);
      h.onkeydown = (e) => { if (e.key === "Enter") h.blur(); if (e.key !== "ArrowUp" && e.key !== "ArrowDown") return;
        e.preventDefault(); e.stopImmediatePropagation(); const n = Math.max(40, Math.min(4000, (parseFloat(h.value) || 0) + (e.key === "ArrowUp" ? 1 : -1) * (e.shiftKey ? 10 : 1))); h.value = n; set({ h: n }, true); };
    }
    bx.querySelectorAll("[data-eu-k]").forEach((x) => x.onchange = () => set({ [x.dataset.euK]: x.checked }));
    const ti = bx.querySelector("[data-eu-title]"); ti.onchange = () => set({ title: ti.value }, true);
  };
})();
