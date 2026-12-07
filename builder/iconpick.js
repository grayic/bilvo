// Icon picker: Lucide and Heroicons (line + solid), searchable, each shown as itself. A picked icon replaces the
// selected SVG in place as plain inline SVG drawn with currentColor, so the panel's colour, line weight and size work.
(function () {
  const esc = (s) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
  let DATA = null, pop = null;
  const K = window.IconPick = {};
  K.load = async () => DATA || (DATA = await (await fetch(`${P}/static/icons.json`)).json());
  const svg = (set, name, sw) => {
    const s = DATA.sets[set], body = s.icons[name];
    return s.kind === "solid" ? `<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">${body}</svg>`
      : `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="${sw || s.sw}" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${body}</svg>`;
  };
  // put the picked icon into the page's own <svg>, keeping its size, class and editor id
  K.apply = (el, set, name) => {
    const s = DATA.sets[set];
    el.setAttribute("viewBox", "0 0 24 24");
    ["fill", "stroke", "stroke-width", "stroke-linecap", "stroke-linejoin"].forEach((a) => el.removeAttribute(a));
    if (s.kind === "solid") el.setAttribute("fill", "currentColor");
    else { el.setAttribute("fill", "none"); el.setAttribute("stroke", "currentColor"); el.setAttribute("stroke-width", el.dataset.gsSw || s.sw);
      el.setAttribute("stroke-linecap", "round"); el.setAttribute("stroke-linejoin", "round"); }
    el.innerHTML = s.icons[name];
    el.setAttribute("data-gs-icon", set + ":" + name);
    if (!el.getAttribute("width") && !el.style.width) { el.setAttribute("width", "24"); el.setAttribute("height", "24"); }
  };
  K.close = () => { if (pop) { pop.remove(); pop = null; } };
  K.open = async (anchor, opts) => {
    K.close(); await K.load();
    let set = opts.set && DATA.sets[opts.set] ? opts.set : "lucide";
    pop = document.createElement("div"); pop.className = "ipop";
    pop.innerHTML = `<div class="ipop-tabs">${Object.entries(DATA.sets).map(([k, s]) => `<button data-set="${k}"${k === set ? ' class="on"' : ""}>${esc(s.name.replace("Heroicons solid", "Solid"))}</button>`).join("")}</div>
      <div class="fsearch"><svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M17 17L21 21" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="1.5"/><path d="M19 11C19 6.58172 15.4183 3 11 3C6.58172 3 3 6.58172 3 11C3 15.4183 6.58172 19 11 19C15.4183 19 19 15.4183 19 11Z" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="1.5"/></svg><input placeholder="Search icons, e.g. phone, star, leaf" autocomplete="off" spellcheck="false"></div>
      <div class="igrid"></div><p class="ipop-f">${esc(DATA.credit)} · free to use</p>`;
    document.body.appendChild(pop);
    const r = anchor.getBoundingClientRect(), w = 320, h = Math.min(460, window.innerHeight - 40);
    pop.style.width = w + "px"; pop.style.maxHeight = h + "px";
    pop.style.left = Math.max(10, Math.min(r.right - w, window.innerWidth - w - 10)) + "px";
    pop.style.top = (r.bottom + 6 + h > window.innerHeight ? Math.max(10, r.top - h - 6) : r.bottom + 6) + "px";
    const input = pop.querySelector("input"), grid = pop.querySelector(".igrid");
    let shown = 0, list = [];
    const more = () => {
      const chunk = list.slice(shown, shown + 120); shown += chunk.length;
      grid.insertAdjacentHTML("beforeend", chunk.map((n) => `<button class="ii${opts.current === set + ":" + n ? " on" : ""}" data-i="${esc(n)}" title="${esc(n.replace(/-/g, " "))}">${svg(set, n)}</button>`).join(""));
    };
    const render = () => {
      const q = input.value.trim().toLowerCase(), names = Object.keys(DATA.sets[set].icons);
      // names first (starting with the word, then containing it), then icons tagged with that word
      const qq = q.replace(/\s+/g, "-"), rank = (n) => n === qq ? 0 : n.startsWith(qq) ? 1 : n.includes(qq) ? 2 : 3;
      const tagHit = (n) => set === "lucide" && (DATA.tags[n] || []).some((t) => t.split(/[\s-]+/).some((w) => w === q || (q.length > 3 && w.startsWith(q))));
      list = !q ? names : names.filter((n) => rank(n) < 3 || tagHit(n)).sort((a, b) => rank(a) - rank(b));
      grid.innerHTML = list.length ? "" : `<p class="ipop-none">No icon called "${esc(q)}". Try another word.</p>`; shown = 0; more(); grid.scrollTop = 0;
    };
    grid.onscroll = () => { if (grid.scrollTop + grid.clientHeight > grid.scrollHeight - 120 && shown < list.length) more(); };
    grid.onclick = (e) => { const b = e.target.closest("[data-i]"); if (!b) return; K.close(); opts.onPick(set, b.dataset.i); };
    pop.querySelectorAll("[data-set]").forEach((b) => b.onclick = () => { set = b.dataset.set; pop.querySelectorAll("[data-set]").forEach((x) => x.classList.toggle("on", x === b)); render(); input.focus(); });
    input.oninput = render; render(); setTimeout(() => input.focus(), 30);
    input.onkeydown = (e) => { if (e.key === "Escape") K.close(); };
    setTimeout(() => document.addEventListener("pointerdown", function off(e) { if (pop && !pop.contains(e.target) && e.target !== anchor) { K.close(); document.removeEventListener("pointerdown", off); } }), 0);
  };
})();
