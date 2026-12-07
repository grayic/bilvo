// The settings card of a smart block in the properties panel (2026-10-27: "I cannot control the text, width of the
// shape, anything"). A ticker is edited here as words and sliders; the block is drawn again by gsblocks.js (the same file the
// AI draws it with) and saved like any other edit. A design's own text-on-a-curve ticker gets one button that makes it
// editable, keeping its look and its motion. Only data-bk-* controls live here, so the panel's own wiring never touches them.
(function () {
  const esc = (s) => String(s ?? "").replace(/[&<>"'`]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;", "`": "&#96;" })[c]);
  const E = () => window.Editor, G = () => window.GSBlocks;
  const BU = window.BlockUI = {};
  const SEPS = [["✦", "✦ Sparkle"], ["•", "• Dot"], ["·", "· Small dot"], ["★", "★ Star"], ["◆", "◆ Diamond"], ["—", "— Dash"], ["/", "/ Slash"], ["", "None"]];
  const toHex = (v) => { const m = String(v || "").match(/\d+(\.\d+)?/g); return m && m.length >= 3 ? "#" + m.slice(0, 3).map((x) => Math.round(+x).toString(16).padStart(2, "0")).join("") : "#000000"; };

  // what the selected element is: a smart block, a design's own ticker that can become one, or nothing
  BU.kind = (el) => {
    if (!el || !G()) return null;
    const type = G().typeOf(el);
    if (type) return { mode: "block", type, cfg: G()[type].clean(G().cfgOf(el)) };
    const svg = G().ticker.findSvg(el);
    return svg ? { mode: "convert", svg } : null;
  };
  // the same parts as every other card in the panel (.pg / .pr / .nf / .rng / .sf / .segs / .cf), nothing of its own but the
  // colour palette that opens under a colour row (2026-11-07: "match the overall design style")
  const row = (label, ctl, cls) => `<div class="pr${cls ? " " + cls : ""}"><span class="pl"><span>${label}</span></span><div class="pc">${ctl}</div></div>`;
  const CHEV = '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" aria-hidden="true"><path d="M18 9C18 9 13.58 15 12 15C10.42 15 6 9 6 9" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/></svg>';
  const num = (key, val, min, max, unit, ph) => `<label class="nf tk-n"><input data-tk="${key}" inputmode="numeric" autocomplete="off" value="${val === "" ? "" : esc(val)}" placeholder="${esc(ph || "Auto")}" data-min="${min}" data-max="${max}" aria-label="${key}">${unit ? `<i>${unit}</i>` : ""}</label>`
    + `<input class="rng" type="range" data-tkr="${key}" min="${min}" max="${max}" step="1" value="${val === "" ? Math.round((min + max) / 3) : esc(val)}" aria-label="${key}">`;
  const swName = (v) => { if (!v) return "As designed"; const m = /^var\((--[\w-]+)/.exec(v); if (m && window.Inspector && Inspector.swatches) { const s = Inspector.swatches().find((x) => x.name === m[1]); if (s) return s.label; } return /^#/.test(v) ? v.toUpperCase() : "Custom"; };
  const colour = (key, label, val, shown) => row(label, `<button type="button" class="cf tk-cf" data-tkc="${key}" aria-expanded="false"><i style="background:${esc(val || shown || "transparent")}"></i><span>${esc(swName(val))}</span>${CHEV}</button>`)
    + `<div class="tk-pal" data-tkp="${key}" hidden></div>`;

  BU.panel = (el) => {
    const k = BU.kind(el); if (!k) return "";
    if (k.mode === "convert") return `<section class="pg tk"><h4><span>Ticker</span></h4>
      <p class="ptxt-note">This moving text was drawn as a picture, so its words and shape can't be changed yet.</p>
      <button type="button" class="btn sm light tk-wide" data-tkconv>Make it editable</button>
      <p class="ptxt-note tk-dim">It keeps its look and how it moves. You can undo it.</p></section>`;
    const c = k.cfg, d = el.ownerDocument.defaultView, path = el.querySelector("path"), text = el.querySelector("text");
    const band = path ? d.getComputedStyle(path).stroke : "", ink = text ? d.getComputedStyle(text).fill : "", own = c.motion === "builder", curved = +c.curve > 0;
    return `<section class="pg tk"><h4><span>Ticker</span></h4>
      <div class="pr tk-tall"><span class="pl"><span>Words</span></span><div class="pc"><label class="nf fm-ta"><textarea data-tk="items" rows="${Math.min(7, Math.max(3, c.items.length))}" placeholder="One phrase per line" spellcheck="true">${esc(c.items.join("\n"))}</textarea></label></div></div>
      ${row("Between", `<label class="sf"><select data-tk="sep">${SEPS.map(([v, l]) => `<option value="${esc(v)}"${c.sep === v ? " selected" : ""}>${esc(l)}</option>`).join("")}</select>${CHEV}</label>`)}
      ${own ? row("Direction", `<div class="segs"><button type="button" data-tkd="left" class="${c.dir === "left" ? "on" : ""}">← Left</button><button type="button" data-tkd="right" class="${c.dir === "right" ? "on" : ""}">Right →</button></div>`)
        + row("Speed", num("speed", c.speed, 5, 150, "", "45")) : ""}
      <p class="ptxt-note tk-dim">${own ? "It moves on your live site and in Preview. It stays still here so you can edit." : "It moves the way this design made it."}</p>
    </section>
    <section class="pg tk"><h4><span>Look</span></h4>
      ${row("Shape", `<div class="segs"><button type="button" data-tkshape="flat" class="${curved ? "" : "on"}">Flat</button><button type="button" data-tkshape="curve" class="${curved ? "on" : ""}">Curved</button></div>`)}
      ${curved ? row("Curve", num("curve", c.curve, 1, 250, "", "")) : ""}
      ${row("Band", num("thick", c.thick, 12, 200, "px"))}
      ${row("Text size", num("size", c.size, 10, 120, "px"))}
      ${colour("band", "Band colour", c.band, band)}
      ${colour("color", "Text colour", c.color, ink)}
    </section>`;
  };

  BU.wire = (box, el) => {
    const secs = box.querySelectorAll("section.tk"); if (!secs.length || !el) return;
    const conv = box.querySelector("[data-tkconv]");
    if (conv) {
      conv.onclick = () => {
        const svg = G().ticker.findSvg(el); if (!svg) return;
        const cfg = G().ticker.fromSvg(svg); if (!cfg) return;
        // the svg's own box becomes the block when it holds nothing else (its classes and CSS stay); otherwise a new box around it
        let host = svg.parentElement;
        const others = host ? [...host.children].filter((x) => x !== svg && !/^(STYLE|SCRIPT)$/.test(x.tagName)) : [];
        if (!host || others.length || host === el.ownerDocument.body || host.hasAttribute("data-gs-section")) {
          host = el.ownerDocument.createElement("div"); svg.replaceWith(host); host.appendChild(svg); cfg.wrap = "";
        }
        E().markStep && E().markStep();
        G().redraw(host, "ticker", cfg);
        E().markDirty(); E().select(host);
        if (window.toast) toast("Your ticker can now be edited");
      };
      return;
    }
    const type = BU.kind(el).type;
    let cfg = G()[type].clean(G().cfgOf(el)), t = null, stepped = false;
    const step = () => { if (!stepped && E().markStep) { E().markStep(); stepped = true; } };   // one Undo step per visit to the card
    const apply = (soon) => {
      step(); clearTimeout(t);
      t = setTimeout(() => { if (!el.isConnected) return; cfg = G().redraw(el, type, cfg) || cfg; E().markDirty(); }, soon ? 90 : 400);
    };
    const now = () => { step(); clearTimeout(t); cfg = G().redraw(el, type, cfg) || cfg; E().markDirty(); if (window.Inspector) Inspector.show(el); };
    const q = (s) => box.querySelector(s);
    const items = q('[data-tk="items"]'); if (items) items.oninput = () => { cfg.items = items.value.split("\n").map((x) => x.trim()).filter(Boolean); apply(false); };
    const sep = q('[data-tk="sep"]'); if (sep) sep.onchange = () => { cfg.sep = sep.value; apply(true); };
    // a number box and its slider, kept together
    box.querySelectorAll("[data-tkr]").forEach((r) => {
      const key = r.dataset.tkr, n = q(`input[data-tk="${key}"]`);
      r.oninput = () => { if (n) n.value = r.value; cfg[key] = +r.value; apply(true); };
      if (n) {
        const set = () => { const v = parseFloat(n.value); if (!isFinite(v)) { n.value = cfg[key] === "" ? "" : cfg[key]; return; }
          const c = Math.max(+n.dataset.min, Math.min(+n.dataset.max, Math.round(v))); n.value = c; r.value = c; cfg[key] = c; apply(true); };
        n.onchange = set;
        n.onkeydown = (e) => { if (e.key === "Enter") { e.preventDefault(); set(); n.blur(); }
          if (e.key === "ArrowUp" || e.key === "ArrowDown") { e.preventDefault(); const v = (parseFloat(n.value) || +r.value) + (e.key === "ArrowUp" ? 1 : -1) * (e.shiftKey ? 10 : 1); n.value = v; set(); } };
      }
    });
    box.querySelectorAll("[data-tkd]").forEach((b) => b.onclick = () => { cfg.dir = b.dataset.tkd; box.querySelectorAll("[data-tkd]").forEach((x) => x.classList.toggle("on", x === b)); apply(true); });
    box.querySelectorAll("[data-tkshape]").forEach((b) => b.onclick = () => {
      const curve = b.dataset.tkshape === "curve"; if (curve === +cfg.curve > 0) return;
      cfg.curve = curve ? 110 : 0; now();
    });
    // colours: the theme's colours first (they follow a theme change), then any colour, or back to the design's
    box.querySelectorAll("[data-tkc]").forEach((b) => b.onclick = () => {
      const key = b.dataset.tkc, pal = q(`[data-tkp="${key}"]`); if (!pal) return;
      const open = pal.hidden; box.querySelectorAll(".tk-pal").forEach((p) => { p.hidden = true; }); box.querySelectorAll("[data-tkc]").forEach((x) => x.setAttribute("aria-expanded", "false"));
      if (!open) return;
      const sw = (window.Inspector && Inspector.swatches) ? Inspector.swatches() : [], cur = cfg[key] || "";
      const hex = (v) => /^#[0-9a-f]{6}$/i.test(v) ? v : "#" + (b.querySelector("i").style.background.match(/\d+/g) || [0, 0, 0]).slice(0, 3).map((x) => (+x).toString(16).padStart(2, "0")).join("");
      pal.innerHTML = (sw.length ? `<div class="tk-sws">${sw.map((x) => `<button type="button" data-tkv="var(${esc(x.name)}, ${esc(x.hex)})" class="${cur.startsWith("var(" + x.name) ? "on" : ""}" title="${esc(x.label)}"><i style="background:${esc(x.hex)}"></i></button>`).join("")}</div>` : "")
        + `<div class="tk-pfoot"><label class="tk-own"><i style="background:${esc(cur || "transparent")}"></i><span>Custom colour</span><input type="color" value="${esc(hex(cur))}"></label><button type="button" class="fm-link" data-tkv="">As designed</button></div>`;
      pal.hidden = false; b.setAttribute("aria-expanded", "true");
      pal.querySelectorAll("[data-tkv]").forEach((x) => x.onclick = () => { cfg[key] = x.dataset.tkv || (cfg.own ? "" : G()[type].defaults[key]); now(); });
      const ci = pal.querySelector("input[type=color]");
      ci.oninput = () => { cfg[key] = ci.value; b.querySelector("i").style.background = ci.value; b.querySelector("span").textContent = ci.value.toUpperCase(); pal.querySelector(".tk-own i").style.background = ci.value; apply(true); };
    });
  };
})();
