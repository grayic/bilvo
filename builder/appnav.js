// The app sidebar on Your sites and Settings (2026-11-10: "a fixed left sidebar like the builder, with menus like
// Workspace, Settings… at the bottom, the user's email and info"). The menu itself is in index.html; this marks the page
// you're on and fills the account box at the bottom (email, plan, and a small menu: settings, theme, sign out).
(function () {
  const N = window.AppNav = {};
  const nav = $("appNav"); if (!nav) return;
  const I = (d) => `<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
  const IC = {
    up: I('<path d="M7 14.5l5-5 5 5"/>'),
    user: I('<circle cx="12" cy="8" r="3.5"/><path d="M5 20c.8-3.5 3.6-5.5 7-5.5s6.2 2 7 5.5"/>'),
    sun: I('<circle cx="12" cy="12" r="4"/><path d="M12 2.5v2M12 19.5v2M21.5 12h-2M4.5 12h-2M18.7 5.3l-1.4 1.4M6.7 17.3l-1.4 1.4M18.7 18.7l-1.4-1.4M6.7 6.7L5.3 5.3"/>'),
    moon: I('<path d="M20 14.5A8 8 0 0 1 9.5 4a8 8 0 1 0 10.5 10.5z"/>'),
    term: I('<path d="M4 17l6-6-6-6"/><path d="M12 19h8"/>'),
    out: I('<path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4M16 17l5-5-5-5M21 12H9"/>'),
  };

  N.draw = () => {
    if (!document.body.classList.contains("mode-app")) return;
    const r = /^#\/settings/.test(location.hash) ? "settings" : location.hash === "#/templates" ? "templates" : "dash";
    const tl = $("anTpl"); if (tl) tl.hidden = !(GS.me && GS.me.templates);
    nav.querySelectorAll("[data-an]").forEach((a) => { const on = a.dataset.an === r; a.classList.toggle("on", on); if (on) a.setAttribute("aria-current", "page"); else a.removeAttribute("aria-current"); });
    const m = GS.me; if (!m || !m.signed_in) return;
    const plan = (m.plan || "Free") + " plan", free = !m.plan || /free/i.test(m.plan);
    // Upgrade sits above the account card on its own line (2026-11-17: "Upgrade button should be on top")
    const h = `${free ? `<a class="an-up" href="${P}/go/account?then=${encodeURIComponent("/pricing")}" target="_blank" rel="noopener">${IC.up}<span>Upgrade</span></a>` : ""}<button type="button" class="an-who" id="anWho" aria-haspopup="menu" aria-expanded="false" title="${esc(m.email)}">
        <span class="an-av${m.avatar ? " pic" : ""}">${m.avatar ? `<img src="${esc(m.avatar)}" alt="" referrerpolicy="no-referrer" loading="lazy">` : esc((m.email || "?")[0].toUpperCase())}</span>
        <span class="an-id"><b>${esc(m.email)}</b><i>${esc(plan)}</i></span>${IC.up}</button>`;
    const box = $("anMe");
    if (box._h !== h) { box.innerHTML = h; box._h = h; }
  };

  // the small account menu, opening upwards from the box
  function menu() {
    const old = $("anMenu"); if (old) { old.remove(); $("anWho").setAttribute("aria-expanded", "false"); return; }
    const light = window.gsTheme && gsTheme.theme() === "light";
    const m = document.createElement("div"); m.className = "menu an-menu-pop"; m.id = "anMenu"; m.setAttribute("role", "menu");
    m.innerHTML = `<button role="menuitem" data-m="acct">${IC.user}<span>Account settings</span></button>
      <button role="menuitem" data-m="look">${light ? IC.moon : IC.sun}<span>${light ? "Dark mode" : "Light mode"}</span></button>
      <button role="menuitem" data-m="own">${IC.term}<span>Use your own AI tool</span></button>
      <hr><button role="menuitem" data-m="out">${IC.out}<span>Sign out</span></button>`;
    $("anMe").appendChild(m); $("anWho").setAttribute("aria-expanded", "true");
    m.onclick = async (e) => {
      const b = e.target.closest("[data-m]"); if (!b) return;
      m.remove(); $("anWho").setAttribute("aria-expanded", "false");
      const a = b.dataset.m;
      if (a === "acct") go("#/settings/account");
      if (a === "look" && window.gsTheme) gsTheme.set(light ? "dark" : "light");
      if (a === "own") window.open(P + "/go/account?then=" + encodeURIComponent("/own-ai"), "_blank", "noopener");
      if (a === "out") { await api("/api/signout", { method: "POST" }); location.reload(); }
    };
  }

  nav.addEventListener("click", (e) => {
    if (e.target.closest("#anWho")) { e.stopPropagation(); return menu(); }
    if (e.target.closest("#anNew")) return go("#/new");
    const a = e.target.closest("a[data-an]");
    if (a && !(e.metaKey || e.ctrlKey || e.shiftKey)) { e.preventDefault(); go(a.dataset.an === "settings" ? "#/settings" : a.dataset.an === "templates" ? "#/templates" : "#/"); }
  });
  const bn = $("barNew"); if (bn) bn.addEventListener("click", () => go("#/new"));      // the top bar's New site (Your sites)
  document.addEventListener("pointerdown", (e) => { const m = $("anMenu"); if (m && !e.target.closest("#anMe")) { m.remove(); $("anWho").setAttribute("aria-expanded", "false"); } });
  document.addEventListener("keydown", (e) => { const m = $("anMenu"); if (m && e.key === "Escape") { m.remove(); $("anWho").focus(); } });
  addEventListener("popstate", () => setTimeout(N.draw, 0));
  // "/" jumps to the search on Your sites (the small key shown in the search box)
  document.addEventListener("keydown", (e) => {
    if (e.key !== "/" || e.metaKey || e.ctrlKey || e.altKey || !document.body.classList.contains("mode-dash")) return;
    const a = document.activeElement; if (a && (/^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName) || a.isContentEditable)) return;
    const q = $("dashQ"); if (q) { e.preventDefault(); q.focus(); }
  });
  addEventListener("gstheme", () => { const m = $("anMenu"); if (m) m.remove(); });
})();
// an account picture that can't load (expired link, offline): back to the letter (2026-11-10)
document.addEventListener("error", (e) => {
  const im = e.target; if (!(im instanceof HTMLImageElement)) return;
  const box = im.closest(".an-av.pic, .avatar.pic, .am-av.pic, .st-av.pic"); if (!box) return;
  box.classList.remove("pic"); im.remove(); box.textContent = ((window.GS && GS.me && GS.me.email) || "?")[0].toUpperCase();
}, true);
