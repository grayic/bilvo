// Decorations (2026-11-10, importing bilvo.io: "I cannot select or change this pattern", "how do I change this dot,
// border or background colour", "how do I change these gradient lines"). Sites draw a lot of their look with an element's
// ::before / ::after — a dot pattern behind the hero, the dot inside a chip, coloured lines over a section, a glow, a noise
// band. Those aren't elements, so they can't be clicked or found in Layers. When an element is picked, its decorations show
// here: what each one is, its colours (each one changeable), how strong it is, its size for a pattern or a line, and Show /
// Hide. Saved like any style edit (gs-edits.css, per device), as `.gse-<id>::before { … }`.
(function () {
  const esc = (s) => String(s ?? "").replace(/[&<>"'`]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;", "`": "&#96;" })[c]);
  const I = () => window.Inspector, E = () => window.Editor;
  const D = window.DecoUI = {};
  const WHICH = ["before", "after"];
  const COLOR = /rgba?\([^()]*\)|color\(srgb[^()]*\)/gi;
  const clear = (v) => !v || v === "transparent" || /rgba\([^)]*,\s*0\)$/.test(v) || /\/\s*0\)$/.test(v);

  // ---------- reading what an element's decorations are ----------
  function css(el, w) { try { return el.ownerDocument.defaultView.getComputedStyle(el, "::" + w); } catch (e) { return null; } }
  // pictures in a decoration as the site keeps them (from its root): the builder shows pages from …/site/…
  function rootUrls(v, el) {
    let bad = false;
    const out = String(v || "").replace(/url\(\s*(["']?)([^"')]+)\1\s*\)/g, (m, q, u) => {
      if (/^data:/i.test(u)) { bad = true; return m; }
      const i = u.indexOf("/site/");
      if (/^[a-z]+:/i.test(u) || u.startsWith("/")) { if (i < 0) { bad = true; return m; } return `url("${u.slice(i + 6).split("?")[0]}")`; }
      return `url("${u}")`;
    });
    return bad ? null : out;
  }
  function toHex(v) { const c = document.createElement("canvas").getContext("2d"); c.fillStyle = "#000"; c.fillStyle = v; return /^#/.test(c.fillStyle) ? c.fillStyle : "#000000"; }
  function alphaOf(v) {
    const m = /rgba\([^,]+,[^,]+,[^,]+,\s*([\d.]+)\)/.exec(v) || /\/\s*([\d.]+)\)$/.exec(v);
    return m ? Math.max(0, Math.min(1, parseFloat(m[1]))) : 1;
  }
  function withAlpha(hex, a) {
    const n = parseInt(hex.slice(1), 16), r = (n >> 16) & 255, g = (n >> 8) & 255, b = n & 255;
    return a >= 0.999 ? `rgb(${r}, ${g}, ${b})` : `rgba(${r}, ${g}, ${b}, ${Math.round(a * 1000) / 1000})`;
  }
  function info(el, w) {
    const c = css(el, w); if (!c) return null;
    const mine = I().getDeco(el, w), off = mine.display === "none";
    if ((c.content === "none" || c.content === "normal") && !off) return null;
    const bi = c.backgroundImage, bg = c.backgroundColor, bw = parseFloat(c.borderTopWidth) || 0;
    const txt = /^["'].+["']$/.test(c.content) && c.content.length > 2;
    const paints = (bi && bi !== "none") || !clear(bg) || (bw > 0 && c.borderTopStyle !== "none") || (c.boxShadow && c.boxShadow !== "none") || txt;
    if (!paints && !off) return null;
    const Wd = parseFloat(c.width) || 0, Ht = parseFloat(c.height) || 0, bs = c.backgroundSize || "", bsz = parseFloat(bs) || 0;
    let kind = "Shape";
    if (/url\(/.test(bi)) kind = "Picture";
    else if (/radial-gradient/.test(bi) && /px/.test(bs) && bsz && bsz <= 64) kind = "Dot pattern";
    else if (/gradient/.test(bi) && /px/.test(bs) && bsz && bsz <= 64) kind = "Line pattern";
    else if (/gradient/.test(bi) && ((Ht && Ht <= 24) || (Wd && Wd <= 24))) kind = "Coloured lines";
    else if (/gradient/.test(bi)) kind = /radial/.test(bi) ? "Glow" : "Gradient";
    else if (txt) kind = "Symbol";
    else if (Wd && Ht && Wd <= 16 && Ht <= 16) kind = "Dot";
    else if ((Ht && Ht <= 4) || (Wd && Wd <= 4)) kind = "Line";
    const biRoot = bi && bi !== "none" ? rootUrls(bi, el) : null;
    const colors = [];
    const add = (src, tok) => { if (tok && !clear(tok) && !colors.some((x) => x.tok === tok && x.src === src) && colors.length < 8) colors.push({ src, tok }); };
    if (biRoot) (biRoot.match(COLOR) || []).forEach((t) => add("bi", t));
    add("bg", bg);
    if (bw > 0 && c.borderTopStyle !== "none") add("border", c.borderTopColor);
    if (txt) add("color", c.color);
    return { w, c, kind, off, bi, biRoot, colors, Wd, Ht, bs, bsz, opacity: parseFloat(c.opacity), mine };
  }
  D.list = (el) => WHICH.map((w) => info(el, w)).filter(Boolean);

  // ---------- the panel ----------
  const ROW = (label, controls) => `<div class="pr"><span class="pl"><span>${label}</span></span><div class="pc">${controls}</div></div>`;
  const nf = (key, val, unit, min, step) => `<label class="nf"><input inputmode="decimal" autocomplete="off" data-dk="${key}" value="${esc(val)}" data-step="${step || 1}" data-min="${min ?? ""}"><i>${unit}</i></label>`;
  // a fade on the element itself (mask-image: soft edges on a picture, a pattern or a glow)
  const masked = (el) => { try { const c = el.ownerDocument.defaultView.getComputedStyle(el); return (c.maskImage && c.maskImage !== "none") || (c.webkitMaskImage && c.webkitMaskImage !== "none"); } catch (e) { return false; } };
  const maskOff = (el) => { const id = el.getAttribute("data-gs-id"), e = id && I().edits[id]; return !!(e && (e[E().dev || "desktop"] || {})["mask-image"] === "none"); };
  D.panel = (el) => {
    const ds = D.list(el), mk = masked(el) || maskOff(el); if (!ds.length && !mk) return "";
    const theme = (I().swatches && I().swatches()) || [];
    const card = (d, i) => {
      const prev = d.bi && d.bi !== "none" ? `background-image:${d.bi};background-size:${/px/.test(d.bs) ? d.bs : "cover"};background-color:${d.c.backgroundColor}` : `background:${clear(d.c.backgroundColor) ? d.c.borderTopColor : d.c.backgroundColor}`;
      const sw = d.colors.map((x, j) => `<label class="cf dc-c" title="Change this colour"><i style="background:${esc(x.tok)}"></i><span>${toHex(x.tok).toUpperCase()}</span><input type="color" data-dc="${i}:${j}" value="${toHex(x.tok)}" hidden></label>`).join("");
      const themeRow = d.colors.length && theme.length ? `<div class="dc-th" data-dct="${i}">${theme.slice(0, 10).map((t) => `<button type="button" data-dctc="${esc(t.hex)}" title="Use ${esc(t.label || t.name || t.hex)}" style="background:${esc(t.hex)}"></button>`).join("")}</div>` : "";
      const pat = /pattern/.test(d.kind) && d.bsz ? ROW("Pattern size", nf(`${i}:bsz`, Math.round(d.bsz), "px", 2, 1)) : "";
      const thick = d.kind === "Coloured lines" || d.kind === "Line" ? ROW("Thickness", nf(`${i}:${d.Ht && d.Ht <= 24 ? "height" : "width"}`, Math.round(d.Ht && d.Ht <= 24 ? d.Ht : d.Wd), "px", 0, 1)) : "";
      const dot = d.kind === "Dot" ? ROW("Size", nf(`${i}:dot`, Math.round(d.Wd), "px", 0, 1)) : "";
      const sym = d.kind === "Symbol" ? ROW("Symbol", `<label class="nf"><input data-dsym="${i}" value="${esc(String(d.c.content).replace(/^["']|["']$/g, "").replace(/\\(.)/g, "$1"))}" maxlength="8" spellcheck="false"></label>`) : "";
      return `<div class="dc-card${d.off ? " off" : ""}" data-dci="${i}">
        <div class="dc-h"><i class="dc-pv" style="${esc(prev)}"></i><b>${esc(d.kind)}</b><span>${d.w === "before" ? "Behind" : "On top"}</span>
          <div class="segs dc-show"><button type="button" data-dshow="${i}" data-v="" class="${d.off ? "" : "on"}">Show</button><button type="button" data-dshow="${i}" data-v="none" class="${d.off ? "on" : ""}">Hide</button></div></div>
        ${d.off ? "" : `${d.colors.length ? ROW(d.colors.length > 1 ? "Colours" : "Colour", `<div class="dc-cs">${sw}</div>`) + (themeRow ? `<div class="pr pr-sub"><span class="pl"></span><div class="pc">${themeRow}</div></div>` : "")
          : d.biRoot === null && /url\(/.test(d.bi || "") ? ROW("Colour", `<span class="dim small">A picture: hide it, or change how strong it is</span>`) : ""}
        ${ROW("Strength", nf(`${i}:opacity`, Math.round((isNaN(d.opacity) ? 1 : d.opacity) * 100), "%", 0, 5))}${pat}${thick}${dot}${sym}
        ${Object.keys(d.mine).length ? `<div class="pr"><span class="pl"></span><div class="pc"><button type="button" class="dc-rs" data-drs="${i}">Back to the original</button></div></div>` : ""}`}
      </div>`;
    };
    return `<section class="pg dc">${`<h4><span>Decorations</span></h4>`}
      <p class="dim small dc-why">Shapes the design draws on this element: patterns, dots, lines and glows. Change them here.</p>
      ${ds.map(card).join("")}
      ${mk ? `<div class="dc-card"><div class="dc-h"><i class="dc-pv" style="background:linear-gradient(90deg,transparent,currentColor)"></i><b>Fade edges</b><span>Soft edges on this element</span>
        <div class="segs dc-show"><button type="button" data-dmask="" class="${maskOff(el) ? "" : "on"}">Keep</button><button type="button" data-dmask="none" class="${maskOff(el) ? "on" : ""}">Remove</button></div></div></div>` : ""}</section>`;
  };

  // ---------- changes ----------
  D.wire = (box, el) => {
    box.querySelectorAll("[data-dmask]").forEach((b) => b.onclick = () => {
      const v = b.dataset.dmask; I().setFor(el, { "mask-image": v, "-webkit-mask-image": v }); setTimeout(() => I().show(el), 30); });
    const ds = D.list(el); if (!ds.length) return;
    const again = () => setTimeout(() => I().show(el), 30);
    const set = (d, prop, v) => I().setDeco(el, d.w, prop, v);
    const recolor = (d, j, hex) => {
      const x = d.colors[j]; if (!x) return;
      const nu = withAlpha(hex, alphaOf(x.tok));
      if (x.src === "bi" && d.biRoot) set(d, "background-image", d.biRoot.split(x.tok).join(nu));
      else if (x.src === "bg") set(d, "background-color", nu);
      else if (x.src === "border") set(d, "border-color", nu);
      else if (x.src === "color") set(d, "color", nu);
    };
    box.querySelectorAll("[data-dc]").forEach((inp) => {
      const [i, j] = inp.dataset.dc.split(":").map(Number);
      inp.addEventListener("input", () => { recolor(ds[i], j, inp.value); });
      inp.addEventListener("change", again);
    });
    box.querySelectorAll("[data-dctc]").forEach((b) => b.onclick = () => {
      const i = +b.closest("[data-dct]").dataset.dct, d = ds[i]; if (!d || !d.colors.length) return;
      // a theme colour: the first colour of the decoration (the main one) takes it, keeping its see-through amount
      recolor(d, 0, toHex(b.dataset.dctc)); again();
    });
    box.querySelectorAll("[data-dshow]").forEach((b) => b.onclick = () => { const d = ds[+b.dataset.dshow]; set(d, "display", b.dataset.v || ""); again(); });
    box.querySelectorAll("[data-dsym]").forEach((inp) => inp.addEventListener("change", () => {
      const d = ds[+inp.dataset.dsym], t = inp.value.replace(/["\\\n\r]/g, "").slice(0, 8);
      set(d, "content", t ? `"${t}"` : ""); again(); }));
    box.querySelectorAll("[data-drs]").forEach((b) => b.onclick = () => {
      const d = ds[+b.dataset.drs]; Object.keys(d.mine).forEach((k) => set(d, k, "")); again();
    });
    box.querySelectorAll("[data-dk]").forEach((inp) => inp.addEventListener("change", () => {
      const [i, k] = inp.dataset.dk.split(":"), d = ds[+i], n = parseFloat(inp.value); if (!d) return;
      if (inp.value.trim() === "") { set(d, { opacity: "opacity", bsz: "background-size", height: "height", width: "width", dot: "width" }[k], ""); if (k === "dot") set(d, "height", ""); return again(); }
      if (isNaN(n)) return;
      if (k === "opacity") set(d, "opacity", String(Math.max(0, Math.min(100, n)) / 100));
      else if (k === "bsz") { const parts = String(d.bs).split(/\s+/).map(parseFloat), r = parts[1] && parts[0] ? parts[1] / parts[0] : 1; set(d, "background-size", `${Math.max(1, n)}px ${Math.max(1, Math.round(n * r * 10) / 10)}px`); }
      else if (k === "height" || k === "width") {
        // stripes drawn at fixed pixel stops: thicker lines scale the whole stripe set (each band keeps its share)
        set(d, k, Math.max(0, n) + "px");
        if (d.biRoot && /linear-gradient/.test(d.biRoot) && (k === "height" ? d.Ht : d.Wd)) {
          const f = Math.max(0, n) / (k === "height" ? d.Ht : d.Wd);
          set(d, "background-image", d.biRoot.replace(/(-?[\d.]+)px/g, (m, v) => Math.round(parseFloat(v) * f * 100) / 100 + "px"));
        }
      }
      else if (k === "dot") { set(d, "width", Math.max(0, n) + "px"); set(d, "height", Math.max(0, n) + "px"); }
      again();
    }));
  };

  // ---------- the saved CSS ----------
  // the panel's own check, with room for a decoration's long backgrounds (several gradients and a picture): only the length
  // limit differs, every other rule (no url to another site, no breaking out of the rule, no comments) stays
  const safe = (k, v, ok) => {
    if (ok(k, v)) return true;
    if (!/^background(-image)?$/.test(k)) return false;
    const t = String(v);
    let depth = 0; for (const ch of t) { if (ch === "(") depth++; else if (ch === ")" && --depth < 0) return false; }
    return depth === 0 && t.length <= 6000 && t.split('"').length % 2 === 1 && t.split("'").length % 2 === 1 &&
      !/[;{}<>\\\r\n]/.test(t) && !/\/\*|\*\/|expression\s*\(|javascript:|@import/i.test(t) && !/url\(\s*['"]?\s*(?:[a-z]+:|\/\/)/i.test(t);
  };
  D.css = (edits, BP, ok, okId) => {
    const small = window.Devices ? Devices.small().map((d) => d.id) : ["tablet", "phone"];      // the site's devices, biggest first
    const out = { desktop: [] }; small.forEach((k) => { out[k] = []; });
    for (const [id, e] of Object.entries(edits || {})) {
      if (!okId(id) || !e || !e.deco) continue;
      for (const w of WHICH) {
        const per = e.deco[w]; if (!per) continue;
        for (const [bp, props] of Object.entries(per)) {
          if (!out[bp] || !props) continue;
          const decl = Object.entries(props).filter(([k, v]) => safe(k, v, ok)).map(([k, v]) => `${k}: ${v} !important;`);
          if (decl.length) out[bp].push(`.gse-${id}::${w} { ${decl.join(" ")} }`);
        }
      }
    }
    if (!Object.values(out).some((a) => a.length)) return "";
    return "\n/* decorations */\n" + out.desktop.join("\n") + small.map((k) => out[k].length ? `\n${BP[k]} {\n${out[k].join("\n")}\n}` : "").join("") + "\n";
  };
})();
