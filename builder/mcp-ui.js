// Settings → AI apps (MCP) (2026-11-11; redesigned 2026-11-12: "If a user like me has 10+ websites, it looks very
// messy and hard to find the website … too long and unorganized"). Four tabs instead of one long page:
//   Connect — the account address, then a searchable, scrolling list of every website's own address
//   Permissions — the switches, grouped by what they cover
//   Apps — connected apps and keys
//   Activity — what connected apps did (searchable)
// Data: GET /api/mcp; changes: POST /api/mcp/<act> (mcp.py). settings.js draws the page; this file fills #mcpBox.
(function () {
  const esc = (s) => String(s ?? "").replace(/[&<>"'`]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;", "`": "&#96;" })[c]);
  const M = window.McpUI = { d: null, at: 0, busy: false, tab: "connect", q: "", aq: "", more: 40 };
  try { M.tab = localStorage.getItem("gsw_mcp_tab") || "connect"; } catch (e) {}
  const when = (t) => { if (!t) return "never"; const s = Date.now() / 1000 - t; return s < 90 ? "just now" : s < 3600 ? Math.round(s / 60) + " min ago" : s < 86400 ? Math.round(s / 3600) + " h ago" : new Date(t * 1000).toLocaleDateString([], { day: "numeric", month: "short" }); };
  const GROUPS = [
    ["Building pages", ["edit", "pages_add", "pages_address", "pages_delete", "forms", "settings", "redirects", "custom_code"]],
    ["Content and files", ["cms", "cms_delete", "upload", "comments", "undo"]],
    ["Websites", ["sites_create", "sites_import", "sites_delete", "download"]],
    ["Going live", ["publish", "publish_own", "domains", "hosting", "github", "forms_dest"]],
    ["Other people", ["sharing"]],
  ];
  const IC = {
    copy: `<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="9" y="9" width="11" height="11" rx="2.5"/><path d="M5 15V6a2 2 0 0 1 2-2h8"/></svg>`,
    search: `<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true"><circle cx="11" cy="11" r="6.5"/><path d="M20 20l-4.2-4.2"/></svg>`,
    globe: `<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.6" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M3.5 12h17M12 3c2.5 2.6 3.5 5.6 3.5 9s-1 6.4-3.5 9c-2.5-2.6-3.5-5.6-3.5-9s1-6.4 3.5-9z"/></svg>`,
  };

  // ---------- styles (once; builder tokens, so light and dark both work)
  const CSS = `
  #mcpBox{padding:0}
  .mcp-tabs{display:flex;gap:4px;padding:12px 14px;border-bottom:1px solid var(--hair);overflow-x:auto;scrollbar-width:none}.mcp-tabs::-webkit-scrollbar{display:none}
  .mcp-tabs button{flex:none;border:0;background:none;color:var(--ink-3);font:500 13.5px var(--f-sans);height:32px;padding:0 12px;border-radius:9px;cursor:pointer;display:inline-flex;align-items:center;gap:6px}
  .mcp-tabs button:hover{color:var(--ink)} .mcp-tabs button.on{background:var(--surface-2);color:var(--ink)}
  .mcp-tabs .n{font-size:11.5px;color:var(--ink-3);background:var(--l3,rgba(127,127,127,.12));border-radius:100px;padding:1px 7px}
  .mcp-pane{padding:18px}
  .mcp-h{font:600 13px var(--f-sans);color:var(--ink);margin:0 0 4px}
  .mcp-sub{font-size:13px;color:var(--ink-3);margin:0 0 12px;line-height:1.5}
  .mcp-addr{display:flex;align-items:center;gap:10px;border:1px solid var(--hair);border-radius:12px;padding:10px 10px 10px 14px;background:var(--surface)}
  .mcp-addr code{flex:1;min-width:0;font:13px var(--f-mono);color:var(--ink-2);overflow:hidden;text-overflow:ellipsis;white-space:nowrap;user-select:all}
  .mcp-cp{flex:none;display:inline-flex;align-items:center;gap:6px;height:30px;padding:0 12px;border-radius:100px;border:1px solid var(--hair);background:var(--surface-2);color:var(--ink);font:500 12.5px var(--f-sans);cursor:pointer}
  .mcp-cp:hover{border-color:var(--ink-3)} .mcp-cp.ok{color:var(--ok,#1fa971)}
  .mcp-block+.mcp-block{margin-top:22px}
  .mcp-find{position:relative;margin-bottom:8px}
  .mcp-find svg{position:absolute;left:12px;top:50%;transform:translateY(-50%);color:var(--ink-3)}
  .mcp-find input{width:100%;box-sizing:border-box;height:38px;border-radius:10px;border:1px solid var(--hair);background:var(--surface);color:var(--ink);font:14px var(--f-sans);padding:0 12px 0 36px;outline:0}
  .mcp-find input:focus{border-color:var(--accent)}
  .mcp-list{border:1px solid var(--hair);border-radius:12px;max-height:340px;overflow-y:auto;background:var(--surface)}
  .mcp-site{display:flex;align-items:center;gap:12px;padding:10px 12px;border-top:1px solid var(--hair)}
  .mcp-site:first-child{border-top:0}
  .mcp-site .ic{flex:none;width:30px;height:30px;border-radius:8px;display:grid;place-items:center;background:var(--surface-2);color:var(--ink-3)}
  .mcp-site .t{flex:1;min-width:0;display:grid;gap:1px}
  .mcp-site b{font-weight:500;font-size:14px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
  .mcp-site small{font:12px var(--f-mono);color:var(--ink-3);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
  .mcp-empty{padding:18px;text-align:center;color:var(--ink-3);font-size:13px}
  .mcp-count{font-size:12px;color:var(--ink-3);margin:8px 2px 0}
  .mcp-steps{margin:22px 0 0;padding:14px 16px;border-radius:12px;background:var(--surface-2);font-size:13px;color:var(--ink-2);line-height:1.6}
  .mcp-steps b{color:var(--ink);font-weight:500}
  .mcp-grp{margin:0 0 6px;font:600 11.5px var(--f-sans);letter-spacing:.06em;text-transform:uppercase;color:var(--ink-3)}
  .mcp-grp:not(:first-child){margin-top:22px}
  .mcp-perm{display:flex;align-items:center;gap:14px;padding:10px 0;border-top:1px solid var(--hair)}
  .mcp-grp+.mcp-perm{border-top:0}
  .mcp-perm .t{flex:1;min-width:0;display:grid;gap:2px}
  .mcp-perm b{font-weight:500;font-size:14px} .mcp-perm span{font-size:12.5px;color:var(--ink-3)}
  .mcp-perm .seg button{height:28px;padding:0 10px;font-size:12.5px}
  .mcp-perm .seg button.on[data-v="ask"]{color:var(--wait,#c98a00)} .mcp-perm .seg button.on[data-v="off"]{color:var(--ink-3)}
  .mcp-row{display:flex;align-items:center;gap:12px;padding:12px 0;border-top:1px solid var(--hair)}
  .mcp-row:first-child{border-top:0}
  .mcp-row .t{flex:1;min-width:0;display:grid;gap:2px} .mcp-row b{font-weight:500;font-size:14px} .mcp-row span{font-size:12.5px;color:var(--ink-3)}
  .mcp-act{display:grid;grid-template-columns:auto 1fr;gap:2px 12px;padding:10px 0;border-top:1px solid var(--hair);font-size:13px}
  .mcp-act:first-child{border-top:0}
  .mcp-act time{color:var(--ink-3);font-size:12px;white-space:nowrap;padding-top:1px}
  .mcp-act b{font-weight:500} .mcp-act span{color:var(--ink-3)} .mcp-act .bad{color:var(--wait,#c98a00)}
  .mcp-wait{margin:14px 14px 0;border:1px solid var(--accent);border-radius:12px;padding:12px 14px}
  .mcp-wait .mcp-row{padding:8px 0}
  .mcp-top{display:flex;align-items:center;justify-content:space-between;gap:12px;margin-bottom:10px}
  @media (max-width:640px){.mcp-pane{padding:14px}.mcp-perm{flex-wrap:wrap;gap:8px}.mcp-perm .seg{margin-left:auto}}`;
  function style() { if (!document.getElementById("mcpCss")) { const s = document.createElement("style"); s.id = "mcpCss"; s.textContent = CSS; document.head.appendChild(s); } }

  async function load(force) {
    if (M.busy || (!force && M.d && Date.now() - M.at < 10000)) return;
    M.busy = true;
    try { const r = await api("/api/mcp"); if (r.ok) { M.d = r.d; M.at = Date.now(); } } finally { M.busy = false; }
    paint();
  }
  const paint = () => { const b = document.getElementById("mcpBox"); if (!b) return; const f = document.activeElement && document.activeElement.dataset ? document.activeElement.dataset.mcpq : null; b.innerHTML = inner(); if (f) { const i = b.querySelector(`[data-mcpq="${f}"]`); if (i) { i.focus(); i.setSelectionRange(i.value.length, i.value.length); } } };

  const copyBtn = (url) => `<button type="button" class="mcp-cp" data-mcp="copy" data-url="${esc(url)}">${IC.copy}Copy</button>`;
  function siteRows() {
    const d = M.d, q = M.q.trim().toLowerCase();
    const all = d.site_urls || [], list = q ? all.filter((x) => (x.name || "").toLowerCase().includes(q) || (x.id || "").includes(q)) : all;
    if (!list.length) return `<div class="mcp-empty">${q ? "No website matches “" + esc(M.q) + "”." : "No websites yet."}</div>`;
    return list.map((x) => `<div class="mcp-site"><span class="ic">${IC.globe}</span><div class="t"><b>${esc(x.name)}</b><small>${esc(x.url)}</small></div>${copyBtn(x.url)}</div>`).join("");
  }
  function connect() {
    const d = M.d, n = (d.site_urls || []).length;
    // one address per Bilvo account (2026-12-01): an AI app can then hold several Bilvo accounts side by side
    const au = d.acct_url || d.url;
    return `<div class="mcp-block"><p class="mcp-h">Your whole account</p><p class="mcp-sub">Your AI app can work on all your websites and make new ones.${d.acct_url ? " This address is only for this Bilvo account, so you can connect other Bilvo accounts (a client's, say) in the same AI app too." : ""}</p>
      <div class="mcp-addr" data-mcpacct><code>${esc(au)}</code>${copyBtn(au)}</div></div>
      <div class="mcp-block"><p class="mcp-h">Just one website</p><p class="mcp-sub">Your AI app can then only work on that website — nothing else in your account.</p>
      ${n > 6 ? `<div class="mcp-find">${IC.search}<input type="search" data-mcpq="site" placeholder="Find a website" value="${esc(M.q)}" aria-label="Find a website"></div>` : ""}
      <div class="mcp-list" id="mcpSites">${siteRows()}</div>${n > 6 ? `<p class="mcp-count">${n} websites</p>` : ""}</div>
      <div class="mcp-steps"><b>How to connect:</b> copy an address, paste it in your AI app (Claude: Settings → Connectors → Add custom connector ·
      ChatGPT: Settings → Apps &amp; Connectors · Cursor: Settings → MCP), then click <b>Connect</b> on the Bilvo page that opens.</div>`;
  }
  function seg(k, v) {
    return `<div class="seg" role="group" aria-label="Allow">${[["on", "On"], ["ask", "Ask me"], ["off", "Off"]].map(([x, l]) =>
      `<button type="button" data-mcp="perm" data-k="${esc(k)}" data-v="${x}"${v === x ? ' class="on" aria-pressed="true"' : ' aria-pressed="false"'}>${l}</button>`).join("")}</div>`;
  }
  function perms() {
    const d = M.d, by = Object.fromEntries(d.switches.map((s) => [s.key, s]));
    const used = new Set(GROUPS.flatMap((g) => g[1]));
    const groups = GROUPS.concat([["More", d.switches.map((s) => s.key).filter((k) => k !== "read" && !used.has(k))]]);
    return `<p class="mcp-sub"><b>On</b> = allowed · <b>Ask me</b> = your AI app asks you each time · <b>Off</b> = never. Reading your sites is always allowed while an app is connected. Paying, passwords and logins are never possible through an AI app.</p>` +
      groups.filter((g) => g[1].some((k) => by[k])).map(([title, keys]) => `<p class="mcp-grp">${esc(title)}</p>` +
        keys.filter((k) => by[k]).map((k) => `<div class="mcp-perm"><div class="t"><b>${esc(by[k].label)}</b><span>${esc(by[k].info)}</span></div>${seg(k, d.perms[k])}</div>`).join("")).join("");
  }
  function apps() {
    const d = M.d;
    let h = `<div class="mcp-top"><p class="mcp-sub" style="margin:0">${d.apps.length ? "Disconnect an app and it stops at once." : "No AI app is connected yet."}</p>
      <button class="btn sm light" data-mcp="newkey">New key</button></div>`;
    h += d.apps.map((a) => `<div class="mcp-row"><div class="t"><b>${esc(a.name)}</b><span>${a.kind === "pat" ? "Key" : "Connected app"} · last used ${when(a.last_used)} · ${a.sites === "*" ? "all websites" : (a.sites || []).length === 1 ? "1 website" : (a.sites || []).length + " websites"}</span></div>
      <button class="btn sm" data-mcp="revoke" data-id="${esc(a.id)}">Disconnect</button></div>`).join("");
    if (d.apps.length > 1) h += `<div class="mcp-row"><div class="t"></div><button class="linkbtn" data-mcp="alloff">Disconnect all</button></div>`;
    h += `<p class="mcp-sub" style="margin-top:14px">Keys are only for apps without a Connect button. A key is shown once — keep it private, like a password.</p>`;
    return h;
  }
  function activityRows() {
    const q = M.aq.trim().toLowerCase();
    const rows = (M.d.activity || []).filter((x) => !/^(key_created|app_connected)$/.test(x.tool) && (!q || JSON.stringify([x.app, x.tool, x.what]).toLowerCase().includes(q)));
    if (!rows.length) return `<div class="mcp-empty">${q ? "Nothing matches." : "Nothing yet."}</div>`;
    return rows.slice(0, M.more).map((x) => `<div class="mcp-act"><time>${when(x.t)}</time><div><b>${esc(x.app || "AI app")}</b> · ${esc(String(x.tool || "").replace(/_/g, " "))}${x.result !== "ok" ? ` <span class="bad">· ${esc(x.result)}</span>` : ""}<br><span>${esc((x.what || "").slice(0, 160))}</span></div></div>`).join("") +
      (rows.length > M.more ? `<div class="mcp-empty"><button class="linkbtn" data-mcp="more">Show more</button></div>` : "");
  }
  function activity() {
    return `<div class="mcp-find">${IC.search}<input type="search" data-mcpq="act" placeholder="Search activity" value="${esc(M.aq)}" aria-label="Search activity"></div><div id="mcpAct">${activityRows()}</div>`;
  }
  function inner() {
    const d = M.d;
    if (!d) return `<div class="mcp-pane"><div class="mcp-empty">Loading…</div></div>`;
    const tabs = [["connect", "Connect"], ["perms", "Permissions"], ["apps", "Apps", d.apps.length], ["activity", "Activity"]];
    if (!tabs.some((t) => t[0] === M.tab)) M.tab = "connect";
    const wait = (d.pending || []).length ? `<div class="mcp-wait"><p class="mcp-h">Waiting for your OK</p>` + d.pending.map((p) =>
      `<div class="mcp-row"><div class="t"><b>${esc(p.what)}</b><span>Asked ${when(p.t)}</span></div><button class="btn sm light" data-mcp="approve" data-id="${esc(p.id)}">Approve</button><button class="btn sm" data-mcp="decline" data-id="${esc(p.id)}">Decline</button></div>`).join("") + `</div>` : "";
    return wait + `<div class="mcp-tabs" role="tablist">${tabs.map(([k, l, n]) => `<button type="button" role="tab" data-mcp="tab" data-t="${k}"${M.tab === k ? ' class="on" aria-selected="true"' : ' aria-selected="false"'}>${l}${n ? `<span class="n">${n}</span>` : ""}</button>`).join("")}</div>` +
      `<div class="mcp-pane" role="tabpanel">${M.tab === "perms" ? perms() : M.tab === "apps" ? apps() : M.tab === "activity" ? activity() : connect()}</div>`;
  }
  // Site settings → AI apps (MCP) (2026-11-14: "the site's own MCP option should be here too"): this one website's
  // address, ready to copy, and a way to the full page (permissions, connected apps, activity) in account Settings
  M.siteBody = (sid) => {
    style();
    const draw = () => {
      const b = document.getElementById("mcpSiteBox"); if (!b) return;
      const d = M.d; if (!d) { b.innerHTML = `<p class="dim small">Loading…</p>`; return; }
      // a website someone shared with you: AI apps work on websites in your own account only
      if (typeof sharedRef === "function" && sharedRef()) { b.innerHTML = `<p class="dim small">AI apps connect to the websites in your own account. This website belongs to someone else: its owner can connect an AI app to it.</p>`; return; }
      // a website made a moment ago may not be in the list yet: its address is always the account address + /s/<id>
      const x = (d.site_urls || []).find((y) => y.id === sid) || (/^[0-9a-f]{8}$/.test(String(sid || "")) && d.url ? { id: sid, url: d.url.replace(/\/$/, "") + "/s/" + sid } : null);
      if (!x) { b.innerHTML = `<p class="dim small">This website's address couldn't be found. Open AI apps in Settings to see all your addresses.</p>`; return; }
      b.innerHTML = `<div class="mcp-pane"><div class="mcp-block"><p class="mcp-h">This website's address</p>
          <p class="mcp-sub">Paste it in your AI app (Claude, ChatGPT, Cursor or Codex). The app can only work on this website.</p>
          <div class="mcp-addr"><code>${esc(x.url)}</code>${copyBtn(x.url)}</div></div>
        <div class="mcp-steps"><b>How to connect:</b> Claude: Settings → Connectors → Add custom connector · ChatGPT: Settings → Apps &amp; Connectors ·
          Cursor: Settings → MCP. Then click <b>Connect</b> on the Bilvo page that opens.</div>
        <div class="mcp-block"><p class="mcp-h">What your AI app may do</p><p class="mcp-sub">Choose what it may change, see connected apps and undo what they did.</p>
          <a class="mcp-cp" href="#/settings/mcp" data-mcpsite="open">Open AI apps settings</a></div></div>`;
      b.querySelectorAll('[data-mcp="copy"]').forEach((c) => c.onclick = async () => {
        try { await navigator.clipboard.writeText(c.dataset.url); c.classList.add("ok"); c.lastChild.textContent = "Copied"; setTimeout(() => { c.classList.remove("ok"); c.lastChild.textContent = "Copy"; }, 1500); }
        catch (e) { const code = b.querySelector(".mcp-addr code"); if (code) { const r = document.createRange(); r.selectNodeContents(code); const sl = getSelection(); sl.removeAllRanges(); sl.addRange(r); } c.lastChild.textContent = /Mac/.test(navigator.platform) ? "Press ⌘C" : "Press Ctrl+C"; setTimeout(() => { c.lastChild.textContent = "Copy"; }, 2500); }
      });
      const o = b.querySelector('[data-mcpsite="open"]'); if (o) o.onclick = () => { const w = document.getElementById("setWin"); if (w) w.remove(); };
    };
    setTimeout(async () => { if (!M.d || Date.now() - M.at > 10000) { try { const r = await api("/api/mcp"); if (r.ok) { M.d = r.d; M.at = Date.now(); } } catch (e) {} } draw(); }, 0);
    return `<div id="mcpSiteBox"><p class="dim small">Loading…</p></div>`;
  };
  M.body = () => { style(); if (!M.d) setTimeout(() => load(), 0); return `<div id="mcpBox">${inner()}</div>`; };

  // typing in a search box filters the list only (the page doesn't redraw under the cursor)
  document.addEventListener("input", (e) => {
    const i = e.target; if (!i || !i.dataset || !i.dataset.mcpq) return;
    if (i.dataset.mcpq === "site") { M.q = i.value; const l = document.getElementById("mcpSites"); if (l) l.innerHTML = siteRows(); }
    else { M.aq = i.value; M.more = 40; const l = document.getElementById("mcpAct"); if (l) l.innerHTML = activityRows(); }
  });
  document.addEventListener("click", async (e) => {
    const b = e.target.closest("[data-mcp]"); if (!b || !document.getElementById("mcpBox")) return;
    const a = b.dataset.mcp, post = async (act, body) => { const r = await api("/api/mcp/" + act, jpost(body || {})); if (r.ok && r.d && r.d.perms) { M.d = r.d; M.at = Date.now(); paint(); } return r; };
    if (a === "tab") { M.tab = b.dataset.t; try { localStorage.setItem("gsw_mcp_tab", M.tab); } catch (x) {} return paint(); }
    if (a === "more") { M.more += 60; const l = document.getElementById("mcpAct"); if (l) l.innerHTML = activityRows(); return; }
    if (a === "copy") { try { await navigator.clipboard.writeText(b.dataset.url || M.d.url); b.classList.add("ok"); b.lastChild.textContent = "Copied"; setTimeout(() => { b.classList.remove("ok"); b.lastChild.textContent = "Copy"; }, 1500); } catch (x) {} return; }
    if (a === "perm") {
      const k = b.dataset.k, v = b.dataset.v;
      if (v === "on" && ["publish", "publish_own", "sites_delete", "custom_code", "domains", "hosting", "sharing", "forms_dest"].includes(k)
        && !(await gsConfirm("Your AI app could then do this without asking you first. You can turn it back to Ask me any time.", { title: "Allow without asking?", yes: "Allow" }))) return;
      return post("settings", { perms: { [k]: v } });
    }
    if (a === "approve" || a === "decline") return post(a, { id: b.dataset.id });
    if (a === "revoke") { if (!(await gsConfirm("That app can't use your Bilvo account any more until you connect it again.", { title: "Disconnect it?", yes: "Disconnect", danger: true }))) return; return post("revoke", { id: b.dataset.id }); }
    if (a === "alloff") { if (!(await gsConfirm("Every connected app and key stops at once.", { title: "Disconnect all?", yes: "Disconnect all", danger: true }))) return; return post("revoke-all"); }
    if (a === "newkey") {
      const w = document.createElement("div"); w.className = "dlg-wrap gsd";
      w.innerHTML = `<div class="dlg st-dlg" role="dialog" aria-modal="true"><button class="ibtn st-x" aria-label="Close">✕</button><h3>New key</h3>
        <p class="st-lead">Only for an AI app without a Connect button (some Cursor, Codex or Claude Code setups). It can do what you allowed under Permissions.</p>
        <div class="paste-row"><input class="mk-n" maxlength="60" placeholder="Name, e.g. Cursor on my laptop"></div>
        <p class="small dim">Lasts <select class="mk-d"><option value="30">30 days</option><option value="90" selected>90 days</option><option value="365">1 year</option></select></p>
        <div class="mk-out" hidden><p class="small">Copy it now — it won't be shown again:</p><div class="paste-row"><input class="mk-k" readonly><button class="btn sm light mk-c">Copy</button></div></div>
        <p class="err st-err" hidden></p><div style="margin-top:12px"><button class="btn sm mk-go">Make key</button></div></div>`;
      document.body.appendChild(w);
      const q = (s) => w.querySelector(s), close = () => w.remove();
      q(".st-x").onclick = close; w.onclick = (x) => { if (x.target === w) close(); };
      q(".mk-go").onclick = async () => {
        q(".mk-go").disabled = true;
        const r = await api("/api/mcp/token", jpost({ name: q(".mk-n").value.trim() || "My AI app", days: +q(".mk-d").value }));
        if (!r.ok || !r.d.token) { q(".mk-go").disabled = false; const er = q(".st-err"); er.textContent = (r.d && r.d.error) || "Couldn't make a key. Try again."; er.hidden = false; return; }
        q(".mk-k").value = r.d.token; q(".mk-out").hidden = false; q(".mk-go").hidden = true; M.d = r.d.view; paint();
        q(".mk-c").onclick = async () => { try { await navigator.clipboard.writeText(r.d.token); q(".mk-c").textContent = "Copied"; } catch (x) { q(".mk-k").select(); } };
      };
    }
  });
  window.addEventListener("hashchange", () => { if (location.hash === "#/settings/mcp") load(true); });
})();
