// The builder's small notes (2026-11-01: "use better design on the toasts"): one stack for every panel (editor,
// CMS, sites list), bottom centre above the canvas tool bar. A card with an icon by kind (done / problem / note), the
// newest at the bottom, at most 3; the same words again refresh the note instead of stacking; the pointer on it holds it.
(() => {
  const ICON = {
    ok: '<path d="M5 12.5L9.5 17L19 7.5"/>',
    bad: '<path d="M12 8v5M12 16.5v.01"/><circle cx="12" cy="12" r="9"/>',
    info: '<circle cx="12" cy="12" r="9"/><path d="M12 11v5M12 7.5v.01"/>',
  };
  // what the words say: a problem, something done, or just a note
  const kindOf = (m) => /couldn.?t|can.?t|failed|not allowed|try again|error|went wrong|is full|too (big|large)|reload the page/i.test(m) ? "bad"
    : /^(added|saved|published|removed|deleted|duplicated|updated|undone|copied|connected|moved|done|✓)|\b(is ready|is live|now uses|is back|are back)\b|\bupdated\b/i.test(m) ? "ok" : "info";
  let box = null;
  function stack() {
    if (box && box.isConnected) return box;
    box = document.createElement("div"); box.className = "toasts"; box.setAttribute("role", "status"); box.setAttribute("aria-live", "polite");
    document.body.appendChild(box); return box;
  }
  function close(t) {
    if (!t || t._gone) return; t._gone = true; clearTimeout(t._t);
    t.classList.remove("in"); setTimeout(() => t.remove(), 260);
  }
  function arm(t, ms) { clearTimeout(t._t); t._t = setTimeout(() => close(t), ms); }
  window.gsToast = (msg, kind) => {
    msg = String(msg == null ? "" : msg).trim(); if (!msg) return;
    if (/bilvo\.io\/pricing/i.test(msg) && window.gsUpgrade) return void gsUpgrade(msg);   // a plan limit: the upgrade popup
    const b = stack(), k = kind || kindOf(msg), ms = Math.min(9000, Math.max(3500, msg.length * 70));
    const same = [...b.children].find((x) => !x._gone && x._msg === msg);
    if (same) { arm(same, ms); same.classList.remove("bump"); void same.offsetWidth; same.classList.add("bump"); return same; }
    const t = document.createElement("div"); t.className = "toast2 t-" + k; t._msg = msg;
    t.innerHTML = `<span class="tk"><svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICON[k]}</svg></span><span class="tm"></span><button type="button" class="tx" aria-label="Close">×</button>`;
    t.querySelector(".tm").textContent = msg;
    t.querySelector(".tx").onclick = () => close(t);
    t.onpointerenter = () => clearTimeout(t._t); t.onpointerleave = () => arm(t, 2000);
    b.appendChild(t);
    const live = [...b.children].filter((x) => !x._gone); if (live.length > 3) close(live[0]);
    void t.offsetWidth; setTimeout(() => t.classList.add("in"), 16);          // a plain timer: it also runs in a background tab
    arm(t, ms); return t;
  };
})();
