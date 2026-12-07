// Bilvo smart blocks (2026-10-27: "a ticker shows as 'icon' in Layers, I cannot control the text, the width of the
// shape, anything"). A smart block is a part of the page that is drawn FROM SETTINGS — the settings live on the element
// (data-gs-cfg), the builder shows them as a simple card, and the page stays plain HTML that looks right with no script
// (the editor runs none). ONE file draws every block: the builder loads it in the browser, the AI runs it with node
// (`node /opt/gsws/gsblocks.js ticker '<json>'`), so the two can never draw a block differently.
//
// Blocks: ticker — words running along a band, flat or curved (the curved one is the Nubi arc marquee).
(function (root, make) {
  const B = make();
  if (typeof module === "object" && module.exports) module.exports = B; else root.GSBlocks = B;
})(typeof window !== "undefined" ? window : globalThis, function () {
  const B = {};
  const esc = (s) => String(s == null ? "" : s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
  const num = (v, d, lo, hi) => { const n = parseFloat(v); return isFinite(n) ? Math.max(lo, Math.min(hi, n)) : d; };
  // a colour the settings may hold: a hex, rgb()/hsl(), a theme variable, or "" (= as the design styled it)
  const colour = (v) => { v = String(v == null ? "" : v).trim(); return /^(#[0-9a-f]{3,8}|(rgb|hsl)a?\([\d\s.,%\/-]{3,40}\)|var\(--[\w-]{1,40}(,\s*#[0-9a-f]{3,8})?\))$/i.test(v) ? v : ""; };
  const cls = (v) => String(v == null ? "" : v).split(/\s+/).filter((c) => /^[A-Za-z_][\w-]{0,40}$/.test(c)).slice(0, 4).join(" ");
  const uid = () => "t" + Math.random().toString(36).slice(2, 8);
  const SEPS = ["✦", "•", "·", "★", "◆", "—", "/", "|", ""];

  // ---------- ticker ----------
  const T = B.ticker = {
    label: "Ticker",
    defaults: { items: ["Your first phrase", "a second one", "and a third"], sep: "✦", curve: 0, thick: 64, size: 30, weight: 600,
                band: "var(--gs-accent, #f3df94)", color: "var(--gs-text, #1d1d1f)", speed: 45, dir: "left", vw: 1600, vh: 0, base: 0, dy: 0,
                motion: "builder", wrap: "", bandCls: "", textCls: "" },
  };
  // the settings, cleaned: anything hand- or AI-written is clamped to what the block can draw
  T.clean = (c) => {
    c = c && typeof c === "object" ? c : {}; const d = T.defaults;
    let items = Array.isArray(c.items) ? c.items : String(c.items || "").split(/\n/);
    items = items.map((x) => String(x == null ? "" : x).replace(/\s+/g, " ").trim().slice(0, 80)).filter(Boolean).slice(0, 20);
    if (!items.length) items = d.items.slice();
    const converted = !!(c.bandCls || c.textCls);          // made from a design's own ticker: its CSS still styles it
    const out = {
      id: /^t[a-z0-9]{3,10}$/.test(c.id || "") ? c.id : uid(),
      items, sep: SEPS.includes(c.sep) ? c.sep : d.sep,
      curve: num(c.curve, d.curve, 0, 320),
      thick: c.thick === "" || c.thick == null ? (converted ? "" : d.thick) : num(c.thick, d.thick, 12, 200),
      size: c.size === "" || c.size == null ? (converted ? "" : d.size) : num(c.size, d.size, 10, 120),
      weight: num(c.weight, d.weight, 100, 900),
      band: c.band == null ? (converted ? "" : d.band) : colour(c.band),
      color: c.color == null ? (converted ? "" : d.color) : colour(c.color),
      speed: num(c.speed, d.speed, 5, 200), dir: c.dir === "right" ? "right" : "left",
      vw: num(c.vw, d.vw, 600, 4000), vh: num(c.vh, 0, 0, 1200), base: num(c.base, 0, 0, 1200), dy: num(c.dy, 0, -100, 100),
      motion: c.motion === "site" ? "site" : "builder", own: converted,
      wrap: cls(c.wrap), bandCls: cls(c.bandCls), textCls: cls(c.textCls),
    };
    return out;
  };
  // the drawing's height: the band at the top of the arc, down to where the band leaves the visible box (a new ticker shows
  // the middle ~77% of its drawing, so its ends are cropped) — never empty space under the band
  const geom = (c) => {
    const thick = c.thick === "" ? 74 : c.thick;
    if (c.own) { const vh = c.vh || Math.round(Math.max(thick + 40, c.curve + thick + 30)), base = c.base || Math.round(vh - thick / 2 - 12); return { vh, base, ctrl: base - c.curve * 2 }; }
    const apex = Math.round(thick / 2 + 14), base = apex + c.curve, edge = apex + c.curve * 0.6;
    return { vh: Math.round(edge + thick / 2 + 14), base, ctrl: base - c.curve * 2 };     // a quadratic curve reaches half its control height
  };
  // a design's own ticker keeps its exact path ends; a new one reaches well past both screen edges
  T.path = (c) => { const g = geom(c), o = c.own ? 40 : 300; return `M${-o} ${g.base} Q${c.vw / 2} ${g.ctrl} ${c.vw + o} ${g.base}`; };
  // the words, repeated until one half covers the band at least once more (then written twice: a seamless loop)
  T.text = (c) => {
    const one = c.items.join(c.sep ? ` ${c.sep} ` : "   ") + (c.sep ? ` ${c.sep} ` : "   ");
    const size = c.size === "" ? 34 : c.size, w = Math.max(1, one.length * size * 0.56);
    const reps = Math.max(1, Math.ceil((c.vw + 600) / w));
    const half = one.repeat(reps);
    return half + half;
  };
  // the block's own look (once per page is enough; repeating it is harmless) and its motion script
  // a new ticker's drawing is 130% of its box (never under 1100px, so the words stay readable on a phone), centred, its height
  // following the drawing; a design's own ticker keeps its own CSS for the drawing
  const STYLE = `<style data-gs-blocks>.gs-tk{position:relative;overflow:hidden;pointer-events:none}.gs-tk>svg.gs-tk-d{display:block;width:max(1100px,130%);max-width:none;height:auto;margin-left:50%;transform:translateX(-50%);overflow:visible}` +
    `.gs-tk-sr{position:absolute!important;width:1px;height:1px;overflow:hidden;clip:rect(0 0 0 0);white-space:nowrap}</style>`;
  // moves the words along the band (only on the published page: the editor runs no scripts). People who ask their device for
  // less motion get a still band. A design's own ticker (motion "site") keeps the script that design already ships.
  const MOTION = `<script data-gs-blocks>(function(){if(window.__gsTicker)return;window.__gsTicker=1;function go(){if(window.matchMedia&&matchMedia("(prefers-reduced-motion: reduce)").matches)return;` +
    `[].forEach.call(document.querySelectorAll('[data-gs-block="ticker"][data-gs-motion="builder"] textPath'),function(tp){var b=tp.closest("[data-gs-block]"),sp=+b.getAttribute("data-gs-speed")||45,` +
    `rt=b.getAttribute("data-gs-dir")==="right",len=(tp.getComputedTextLength?tp.getComputedTextLength():2400)/2||1200,off=0,last=performance.now(),vis=true;` +
    `if("IntersectionObserver"in window)new IntersectionObserver(function(e){vis=e[0].isIntersecting}).observe(b);` +
    `function f(n){var dt=Math.min(100,n-last);last=n;if(vis){off=(off+dt*sp/1000)%len;tp.setAttribute("startOffset",(rt?off-len:-off).toFixed(1))}requestAnimationFrame(f)}requestAnimationFrame(f)})}` +
    `document.readyState==="loading"?document.addEventListener("DOMContentLoaded",go):go()})()</script>`;
  // the attributes the block's own element carries (its classes, the design's own wrapper class and any other attribute
  // the page gave it stay as they are)
  T.attrs = (c) => {
    const a = { "data-gs-block": "ticker", "data-gs-cfg": JSON.stringify(c), "data-gs-motion": c.motion, "data-gs-speed": String(c.speed), "data-gs-dir": c.dir };
    a.style = "";                                         // the height follows the drawing (or, for a design's own ticker, its CSS)
    return a;
  };
  T.inner = (c) => {
    const g = geom(c), pid = "gs-tk-" + c.id;
    const bandSt = [c.band ? `stroke:${c.band}` : "", c.thick !== "" ? `stroke-width:${c.thick}` : "", c.bandCls ? "" : "fill:none"].filter(Boolean).join(";");
    const textSt = [c.color ? `fill:${c.color}` : "", c.size !== "" ? `font-size:${c.size}px` : "", c.textCls ? "" : `font-weight:${c.weight}`].filter(Boolean).join(";");
    return STYLE + `<svg viewBox="0 0 ${c.vw} ${g.vh}"${c.own ? "" : ' class="gs-tk-d"'} aria-hidden="true" focusable="false">` +
      `<path id="${pid}" d="${T.path(c)}"${c.bandCls ? ` class="${esc(c.bandCls)}"` : ""} style="${bandSt}${c.bandCls ? "" : ";stroke-linecap:butt"}"/>` +
      `<text${c.textCls ? ` class="${esc(c.textCls)}"` : ""} dy="${c.dy || Math.round((c.size === "" ? 34 : c.size) * 0.35)}" style="${textSt}">` +
      `<textPath href="#${pid}">${esc(T.text(c))}</textPath></text></svg>` +
      `<span class="gs-tk-sr">${esc(c.items.join(", "))}</span>` + (c.motion === "builder" ? MOTION : "");
  };
  T.html = (c) => {
    c = T.clean(c); const a = T.attrs(c);
    return `<div class="gs-tk${c.wrap ? " " + esc(c.wrap) : ""}"${Object.entries(a).filter(([, v]) => v !== "").map(([k, v]) => ` ${k}="${esc(v)}"`).join("")}>${T.inner(c)}</div>`;
  };
  // a design's own curved/flat text ticker (an <svg> whose text runs along a <path>), read back as settings — so a site built
  // before smart blocks becomes editable without changing how it looks or moves. null when it isn't one.
  T.fromSvg = (svg) => {
    if (!svg || !/^svg$/i.test(svg.tagName)) return null;
    const tp = svg.querySelector("textPath"); if (!tp) return null;
    const href = (tp.getAttribute("href") || tp.getAttribute("xlink:href") || "").replace(/^#/, "");
    const path = href && svg.querySelector('[id="' + href.replace(/"/g, "") + '"]'); if (!path || !/^path$/i.test(path.tagName)) return null;
    const raw = (tp.textContent || "").replace(/\s+/g, " ").trim(); if (raw.length < 3) return null;
    const sep = SEPS.find((s) => s && raw.includes(s)) || "";
    let parts = (sep ? raw.split(sep) : [raw]).map((x) => x.trim()).filter(Boolean);
    // the text is the phrases repeated: keep one cycle
    for (let n = 1; n <= parts.length; n++) if (parts.every((p, i) => p === parts[i % n])) { parts = parts.slice(0, n); break; }
    const vb = (svg.getAttribute("viewBox") || "").split(/[\s,]+/).map(Number);
    const m = /M\s*(-?[\d.]+)[\s,]+(-?[\d.]+)\s*Q\s*(-?[\d.]+)[\s,]+(-?[\d.]+)\s+(-?[\d.]+)[\s,]+(-?[\d.]+)/i.exec(path.getAttribute("d") || "");
    const m2 = /M\s*(-?[\d.]+)[\s,]+(-?[\d.]+)\s*[LH]/i.exec(path.getAttribute("d") || "");
    if (!m && !m2) return null;
    const base = m ? +m[2] : +m2[2], ctrl = m ? +m[4] : base;
    const host = svg.parentElement, tx = tp.closest("text");
    return T.clean({ items: parts, sep, curve: Math.max(0, (base - ctrl) / 2), vw: vb[2] || 1720, vh: vb[3] || 0, base, dy: tx ? parseFloat(tx.getAttribute("dy")) || 0 : 0,
      band: "", color: "", thick: "", size: "", motion: "site", wrap: host ? host.getAttribute("class") || "" : "",
      bandCls: path.getAttribute("class") || "", textCls: tx ? tx.getAttribute("class") || "" : "" });
  };
  // the ticker an element is (or holds): its <svg>, when that svg is a text-on-a-path ticker
  T.findSvg = (el) => {
    if (!el || el.nodeType !== 1) return null;
    const s = /^svg$/i.test(el.tagName) ? el : (el.children.length <= 3 ? [...el.children].find((c) => /^svg$/i.test(c.tagName)) : null);
    return s && T.fromSvg(s) ? s : null;
  };
  // settings of a block element ({} when its JSON is broken: the card then starts from the defaults)
  B.cfgOf = (el) => { try { return JSON.parse(el.getAttribute("data-gs-cfg") || "{}") || {}; } catch (e) { return {}; } };
  B.typeOf = (el) => (el && el.getAttribute && B[el.getAttribute("data-gs-block")] && B[el.getAttribute("data-gs-block")].html) ? el.getAttribute("data-gs-block") : "";
  // draw a block element again from new settings, in place: its classes, data-gs-id (its size and style edits) and any other
  // attribute stay; only its settings, height and drawing change
  B.redraw = (el, type, cfg) => {
    const K = B[type]; if (!K || !K.html) return null;
    const c = K.clean(cfg);
    // a duplicated section carries the same drawing id: the copy being edited gets its own, so the other never follows it
    const d = el.ownerDocument, twin = d && [...d.querySelectorAll('[id="gs-tk-' + c.id + '"]')].some((x) => !el.contains(x));
    if (twin) c.id = uid();
    const a = K.attrs(c);
    if (c.wrap) c.wrap.split(" ").forEach((x) => el.classList.add(x)); el.classList.add("gs-tk");
    for (const [k, v] of Object.entries(a)) { if (k !== "style") el.setAttribute(k, v); }
    el.innerHTML = K.inner(c);
    return c;
  };

  // ---------- the AI's command line ----------
  if (typeof require !== "undefined" && typeof module !== "undefined" && require.main === module) {
    const [type, json] = process.argv.slice(2);
    if (!type || !B[type] || !B[type].html) {
      console.log('usage: node gsblocks.js ticker \'{"items":["…","…"],"curve":100,"band":"var(--gs-accent)","color":"var(--gs-text)","speed":45}\'\n' +
        "Prints the block's HTML: put it where the ticker goes. curve 0 = flat, 100–200 = an arc. Never hand-draw a ticker.");
      process.exit(1);
    }
    let cfg = {}; try { cfg = json ? JSON.parse(json) : {}; } catch (e) { console.error("The settings are not valid JSON."); process.exit(1); }
    process.stdout.write(B[type].html(cfg) + "\n");
  }
  return B;
});
