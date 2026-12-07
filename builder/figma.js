// Figma in the builder (2026-11-04: "allow user to connect with their Figma … and build website live from
// Figma"). Two ways to connect, both the customer's own: their AI tool signs in to Figma's connector (Claude, ChatGPT,
// Cursor — a paid Figma seat), or their Figma key (every AI, free Figma accounts too: about 20 design reads a month).
// Then: "From Figma" on the new-site screen, any Figma link in a site's chat, and "Update from Figma" on a site made
// from Figma. Nothing here runs until the person opens it.
(() => {
  const P = window.P || "";
  const $ = (id) => document.getElementById(id);
  const esc = (s) => String(s ?? "").replace(/[&<>"'`]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;", "`": "&#96;" })[c]);
  const F = window.Figma = {};
  const LOGO = `<svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><path fill="#F24E1E" d="M8 2h4v6.67H8A3.33 3.33 0 0 1 8 2z"/><path fill="#FF7262" d="M12 2h4a3.33 3.33 0 0 1 0 6.67h-4z"/><path fill="#A259FF" d="M8 8.67h4v6.66H8a3.33 3.33 0 0 1 0-6.66z"/><path fill="#1ABCFE" d="M12 12a3.33 3.33 0 1 1 6.67 0A3.33 3.33 0 0 1 12 12z"/><path fill="#0ACF83" d="M8 15.33h4V18.7A3.33 3.33 0 1 1 8 15.33z"/></svg>`;
  F.LOGO = LOGO;
  F.LINK = /https:\/\/(?:www\.)?figma\.com\/(?:design|file|proto|make)\/[A-Za-z0-9]{10,64}[^\s"'<>]*/;
  const ws = () => (GS.me && GS.me.ws && !GS.me.ws.shared && GS.me.ws.id) || (GS.ws && !GS.ws.shared && GS.ws.id) || null;
  const call1 = (name, body) => fetch(`${P}/w/${ws()}/api/${name}`, { method: "POST", credentials: "same-origin",
    headers: Object.assign({ "X-GSW": "1", "Content-Type": "application/json" }, window.siteHdr ? siteHdr() : {}), body: JSON.stringify(body || {}) }).then((r) => r.json().catch(() => ({}))).catch(() => ({}));
  // a sleeping workspace is woken first (Settings and the new-site screen can be opened while it sleeps)
  const call = async (name, body) => {
    let r = await call1(name, body);
    for (let i = 0; i < 12 && r && r.error === "asleep"; i++) {
      if (!i) await fetch(`${P}/api/ws/start`, { method: "POST", credentials: "same-origin", headers: { "X-GSW": "1" } }).catch(() => {});
      await new Promise((ok) => setTimeout(ok, 2500)); r = await call1(name, body);
    }
    return r;
  };
  F.state = () => (((GS.me && GS.me.ws && GS.me.ws.status) || GS.st || {}).figma) || { key: false, ai: false };
  F.connected = () => { const s = F.state(); return !!(s.key || s.ai); };
  // Figma can't be connected any more, web or Mac (2026-11-19: "We need to hide the Figma option too" … "On both Web
  // and Mac"). A Figma already connected keeps working: its row, Manage (Disconnect) and Update from Figma stay.
  F.canConnect = () => false;
  const agent = () => ((GS.me && GS.me.ws && GS.me.ws.status) || GS.st || {}).agent || "claude";
  const viaAi = () => ["claude", "codex", "cursor"].includes(agent());     // Copilot isn't on Figma's list of AI tools
  const AI_NAME = { claude: "Claude", codex: "ChatGPT", cursor: "Cursor", copilot: "Copilot" };

  // ---------- the Connect Figma window ----------
  F.open = (after) => {
    if (!F.canConnect() && !F.connected()) return window.gsAlert && gsAlert("Figma can't be connected right now.", { title: "Figma" });
    if (!ws()) return window.gsAlert && gsAlert("Figma connects once your first site exists.", { title: "Connect Figma" });
    const st = F.state(), w = document.createElement("div"); w.className = "dlg-wrap gsd";
    const ai = viaAi();
    w.innerHTML = `<div class="dlg gsd2 fig-dlg" role="dialog" aria-modal="true" aria-labelledby="fgT">
      <div class="gd-head"><span class="fig-logo">${LOGO}</span><h3 id="fgT">Connect Figma</h3><button type="button" class="gd-x" data-x aria-label="Close">×</button></div>
      <p class="sh-sub">Build your website from your own Figma design. Bilvo reads the design you link, and only that.</p>
      ${st.key || st.ai ? `<div class="fig-on">${st.account ? "Connected through your Claude account (manage it on claude.ai)" : st.ai ? `Connected through ${esc(AI_NAME[st.ai_tool] || "your AI")}` : ""}${st.ai && st.key ? " · " : ""}${st.key ? "Figma key saved" : ""}
        ${st.key || (st.ai && !st.account) ? `<button type="button" class="linkbtn" data-off>Disconnect</button>` : ""}</div>` : ""}
      ${F.canConnect() ? `      <div class="fig-tabs" role="tablist">
        <button type="button" role="tab" data-tab="ai" class="${ai ? "on" : ""}" ${ai ? "" : "disabled"}>Sign in with Figma</button>
        <button type="button" role="tab" data-tab="key" class="${ai ? "" : "on"}">Use a Figma key</button></div>
      <div class="fig-pane" data-pane="ai" ${ai ? "" : "hidden"}>
        <p>Best with a paid Figma seat (Dev or Full). Your ${esc(AI_NAME[agent()] || "AI")} connects to Figma's own connector.</p>
        <ol class="fig-steps"><li>Click <b>Open Figma</b> and choose <b>Allow access</b>.</li>
          <li>The tab then says it <b>can't be reached</b>. That's expected: copy its address and paste it here.</li></ol>
        <div class="sh-row"><button type="button" class="gd-b main" data-go>Open Figma</button></div>
        <div class="sh-row fig-paste" hidden><input data-url placeholder="Paste the address of that tab (http://localhost…)" spellcheck="false"><button type="button" class="gd-b main" data-finish>Finish</button></div>
      </div>
      <div class="fig-pane" data-pane="key" ${ai ? "hidden" : ""}>
        <p>Works with every AI and with free Figma accounts${agent() !== "claude" ? ` (the way to connect Figma with ${esc(AI_NAME[agent()] || "your AI")})` : ""}.</p>
        <ol class="fig-steps"><li>In Figma, open <b>Settings → Security → Personal access tokens</b> and click <b>Generate new token</b>.</li>
          <li>Give it <b>File content: Read only</b> and <b>Current user: Read only</b> (nothing else is needed), then copy it.</li><li>Paste it here.</li></ol>
        <div class="sh-row"><input data-key type="password" placeholder="figd_…" autocomplete="off" spellcheck="false"><button type="button" class="gd-b main" data-save>Save key</button></div>
        <p class="st-fine">Figma lets free accounts read designs about 20 times a month. Bilvo uses 2–3 reads to bring a design in.</p>
      </div>
` : ""}
      <div class="sh-msg" data-msg hidden></div>
    </div>`;
    document.body.appendChild(w);
    const close = (ok) => { w.remove(); document.removeEventListener("keydown", key, true); if (ok && after) after(); };
    const key = (e) => { if (e.key === "Escape") { e.preventDefault(); close(); } };
    document.addEventListener("keydown", key, true);
    w.onclick = (e) => { if (e.target === w || e.target.hasAttribute("data-x")) close(); };
    const msg = (t, bad) => { const m = w.querySelector("[data-msg]"); m.hidden = !t; m.textContent = t || ""; m.classList.toggle("bad", !!bad); };
    const done = async (t) => { msg(t); if (window.tick) await tick(); setTimeout(() => close(true), 900); };
    w.querySelectorAll("[data-tab]").forEach((b) => b.onclick = () => {
      w.querySelectorAll("[data-tab]").forEach((x) => x.classList.toggle("on", x === b));
      w.querySelectorAll("[data-pane]").forEach((p) => { p.hidden = p.dataset.pane !== b.dataset.tab; });
    });
    const off = w.querySelector("[data-off]");
    if (off) off.onclick = async () => { await call("figma/forget", { what: "all" }); if (window.tick) await tick(); close(); window.toast && toast("Figma disconnected."); };
    if (w.querySelector("[data-go]")) w.querySelector("[data-go]").onclick = async (e) => {
      const b = e.target; b.disabled = true; b.textContent = "Opening Figma…"; msg("This can take up to a minute: Figma's sign-in is sometimes slow, and Bilvo keeps trying.");
      const win = window.open("about:blank", "_blank");
      const r = await call("figma/start");
      if (r.ok) { if (win) win.close(); return done("Figma connected."); }
      if (!r.url) { if (win) win.close(); b.disabled = false; b.textContent = "Try again";
        return msg(r.error === "use_key" ? "Your AI can't sign in to Figma itself. Use a Figma key instead." : "Figma didn't open. Try again, or use a Figma key.", true); }
      if (win && !win.closed) win.location = r.url;
      else if (!window.open(r.url, "_blank")) {                 // the tab was closed or blocked: a link to click instead
        msg(""); const a = document.createElement("a"); a.href = r.url; a.target = "_blank"; a.rel = "noopener"; a.className = "gd-b main"; a.textContent = "Open Figma's page";
        b.replaceWith(a);
      }
      b.textContent = "Opened"; msg(""); w.querySelector(".fig-paste").hidden = false; w.querySelector("[data-url]").focus();
    };
    const inp = w.querySelector("[data-url]"), fin = w.querySelector("[data-finish]");
    if (!inp) return;
    inp.onpaste = () => setTimeout(() => fin.click(), 50);
    fin.onclick = async () => {
      const url = inp.value.trim();
      if (!/^https?:\/\/(localhost|127\.0\.0\.1)/.test(url)) return msg("Copy the address of the Figma tab that says \"can't be reached\".", true);
      fin.disabled = true; fin.textContent = "Connecting…";
      const r = await call("figma/finish", { url });
      if (r.ok) return done("Figma connected.");
      fin.disabled = false; fin.textContent = "Finish"; msg("That didn't go through. Click Open Figma and try again, or use a Figma key.", true);
    };
    w.querySelector("[data-save]").onclick = async (e) => {
      const k = w.querySelector("[data-key]").value.trim();
      if (!/^fig[a-z]{0,3}_/.test(k)) return msg("That doesn't look like a Figma key. It starts with figd_.", true);
      e.target.disabled = true; e.target.textContent = "Checking…";
      const r = await call("figma/key", { key: k });
      e.target.disabled = false; e.target.textContent = "Save key";
      if (r.ok) return done(`Figma key saved${r.handle ? " for " + r.handle : ""}.`);
      msg(r.message || (r.error === "bad_key" ? "That doesn't look like a Figma key." : "Figma didn't accept that key."), true);
    };
  };

  // ---------- Settings: a row in "Design tools" ----------
  F.settingsRow = (row) => {
    const st = F.state(), on = st.key || st.ai;
    if (!on && !F.canConnect()) return "";
    const sub = !ws() ? "Connects once your first site exists." : on
      ? (st.ai ? "Connected through your AI." : "Connected with your Figma key.") + (st.reads ? ` ${st.reads} design read${st.reads === 1 ? "" : "s"} this month.` : "")
      : "Build websites from your own Figma designs.";
    const right = !ws() ? "" : on ? `<span class="st-on">Connected</span><button class="linkbtn" data-figma>Manage</button>` : `<button class="btn sm light" data-figma>Connect</button>`;
    return row(LOGO, "Figma", sub, right);
  };
  document.addEventListener("click", (e) => { if (e.target.closest && e.target.closest("[data-figma]")) { e.preventDefault(); F.open(() => window.Settings && Settings.refresh && Settings.refresh()); } });

  // ---------- the builder: "Update from Figma" on a site made from Figma ----------
  F.drawUpdate = () => {
    const pub = $("tPublish"); if (!pub) return;
    let b = $("tFigma");
    const show = !!(GS.st && GS.st.figma_site) && !(GS.ws && GS.ws.shared) && (F.connected() || F.canConnect());      // the owner's own Figma (a guest never uses it)
    if (!show) { if (b) b.remove(); return; }
    if (!b) {
      b = document.createElement("button"); b.type = "button"; b.id = "tFigma"; b.className = "cb-share fig-up"; b.title = "Bring in what you changed in Figma";
      b.innerHTML = LOGO + "<span>Update from Figma</span>";
      b.onclick = () => {
        if (!F.connected()) return F.open(() => F.update());
        F.update();
      };
      const bar = $("collabBar"); (bar || pub).before(b);
    }
  };
  F.update = () => { if (window.sendMsg) sendMsg("Update from Figma: bring in what changed in the design since the last time."); };
})();
