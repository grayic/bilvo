// Components v2 on the canvas (2026-11-16: "if I create a component and then copy that to reuse … when I make a change
// on a text or photo on any component (except the parent one), all still change. Also, I need option to create dynamic values
// on the parent component like Figma, Framer or Webflow … Also, I want to create multiple variants of a component").
// Plan: an internal plan · the same engine in Python: ws/gscomp.py (+ gsparts.py).
//
// One main (the library's parts/<name>.html), many copies. A change on a copy is that copy's own (words, picture, link,
// hidden, style, other attributes — marked data-gs-ov on the layer). The main changes only on its main copy
// (data-gs-main) or in "Edit main" on any copy; then every copy on the canvas follows at once, keeping its own changes.
// A copy's own style lives under its own id (data-gs-oid="o-…", class gse-o-…, lifted over the main's by gs-edits.css).
// Properties (data-gs-prop on a main's layer, old name data-gs-var) show as simple fields on every copy; styles
// ("variants": data-gs-variant on a copy) are picked from a dropdown and designed in Edit main.
// Button components are left alone: their words and link are already each button's own (gsparts.py).
(function () {
  const OV = "data-gs-ov", OID = "data-gs-oid", HIDE = "data-gs-hide", MAIN = "data-gs-main", VARI = "data-gs-variant", PROP = "data-gs-prop", OLDVAR = "data-gs-var", NK = "data-gs-nk";
  const VAR = OLDVAR;                                   // old name kept for inspector.js callers
  const TOKS = "tilhsa";
  const IMG_A = ["src", "srcset", "sizes", "alt"], LINK_A = ["href", "target", "rel"];
  const NOKEY = new Set(["script", "style", "template", "noscript", "br", "wbr", "source", "track", "head", "meta", "link", "title"]);
  const INLINE = new Set(["span", "em", "strong", "b", "i", "u", "s", "small", "mark", "sup", "sub", "code", "abbr", "cite", "q", "kbd", "time", "del", "ins", "br", "wbr", "a", "font", "bdi", "bdo", "data", "var", "samp", "dfn"]);
  const NOTTEXT = new Set(["img", "svg", "picture", "video", "iframe", "input", "select", "textarea", "canvas"]);
  // a copy's own placement on its page, never the shared design
  const ROOT_OWN = /^(id|style|data-gs-free|data-gs-name|data-gs-fill|data-gs-dv|data-gs-dvof|data-m|data-m-[\w-]+|data-delay|data-anim[\w-]*|data-aos[\w-]*|aria-current|data-gs-main|data-gs-variant|data-gs-ov|data-gs-oid|data-gs-hide|data-gs-iid)$/;
  const RT_ATTR = /^(contenteditable|spellcheck|draggable|data-gs-ed-[\w-]*|aria-(hidden|expanded|selected|pressed|current|checked|live|busy|roledescription)|inert|tabindex|open|data-gs-sl-[\w-]*|data-gs-mq-[\w-]*)$/;
  const RT_CLS = /^(gs-(sl|mq)-[\w-]+|gs-in|is-[\w-]+|has-[\w-]+|js-[\w-]+|w--[\w-]+|active|current|on|open|selected|show|shown|visible|in-view|aos-[\w-]+)$/;
  const RT_NODES = ["data-gs-sl-clone", "data-gs-mq-copy", "data-gs-generated"];
  const A_SKIP = /^(data-gs-id|data-gs-ov|data-gs-oid|data-gs-hide|data-gs-prop|data-gs-var|data-gs-nk|data-gs-part|data-gs-main|data-gs-variant|src|srcset|sizes|alt|href|target|rel)$/;
  const ID = /^[a-z0-9_-]{1,40}$/i;
  // a CMS tie (gscomp.CMS_TIE): which item field fills this layer — each copy's own, never the main's, never an own change
  const CMS_TIE = /^data-gs-(field|link|if|bg|alt|color|bgcolor|near|count)$/;      // count: 2026-12-04
  const URL_A = ["href", "src", "srcset", "poster", "action", "data-src"];
  const ABS = /^(?:[a-z][a-z0-9+.-]*:|\/|#|\?|\{|data:)/i;
  const E = () => window.Editor;
  const esc = (s) => String(s == null ? "" : s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
  const rid = (n) => { let s = ""; while (s.length < (n || 6)) s += Math.random().toString(36).slice(2); return s.slice(0, n || 6); };
  const libOf = (n) => ((E() && E().lib) || []).find((c) => c.name === n);
  const toast = (m) => window.toast && window.toast(m);
  // the builder's own dialogs (app.js gsPrompt / gsConfirm), the browser's only outside the builder
  const ask = async (text, value, title, yes) => { const v = window.gsPrompt ? await window.gsPrompt(text, { title, value, yes: yes || "OK" }) : window.prompt(text, value); return v == null ? "" : String(v); };
  const sure = (text, title, yes) => window.gsConfirm ? window.gsConfirm(text, { title, yes: yes || "OK", safe: true }) : Promise.resolve(window.confirm(text));

  // ---------------------------------------------------------------- the engine (ws/gscomp.py, line for line)
  const toks = (n) => new Set(String(n.getAttribute(OV) || "").split(/\s+/).filter((x) => x && TOKS.includes(x)));
  function setToks(n, ts) { const s = [...TOKS].filter((t) => ts.has(t)).join(" "); if (s) n.setAttribute(OV, s); else n.removeAttribute(OV); }
  // written by a page script, the CMS or the editor itself (a drag ghost, a menu item before its save, a live embed frame)
  const isRt = (n) => RT_NODES.some((a) => n.hasAttribute(a)) || n.hasAttribute("data-gs-ed-clone") || n.hasAttribute("data-gs-ed-mnnew") ||
    (n.localName === "iframe" && n.hasAttribute("data-gs-embed-live")) || String(n.id || "").startsWith("gs-ed-");
  const TEXT_TAGS = new Set(["h1", "h2", "h3", "h4", "h5", "h6", "p", "li", "span", "a", "button", "label", "blockquote", "figcaption", "dt", "dd", "td", "th", "small", "strong", "em", "b", "i", "q", "cite", "caption", "summary", "legend"]);
  function texty(n) {
    if (!n || n.nodeType !== 1 || NOKEY.has(n.localName) || NOTTEXT.has(n.localName)) return false;
    let has = false;
    const w = n.ownerDocument.createTreeWalker(n, 1 | 4);
    for (let d = w.nextNode(); d; d = w.nextNode()) {
      if (d.nodeType === 1) { if (!INLINE.has(d.localName) || d.hasAttribute("data-gs-part")) return false; }
      else if (d.nodeValue.trim()) has = true;
    }
    if (!has) return TEXT_TAGS.has(n.localName) && !!n.firstElementChild;      // an emptied text (its styled words left) is still one text layer
    if ([...n.childNodes].some((c) => c.nodeType === 3 && c.nodeValue.trim())) return true;
    const kids = [...n.children];
    return kids.length === 1 && kids[0].localName !== "a" && texty(kids[0]);
  }
  function layers(root) {
    const out = [];
    const key = (n, pre) => { const i = n.getAttribute("data-gs-id"); return i && ID.test(i) ? pre + i : null; };
    (function walk(n, pre, top) {
      if (NOKEY.has(n.localName) || isRt(n) || (!top && n.hasAttribute("data-gs-dvof"))) return;   // a phone-only twin goes with its layer
      if (!top && n.localName === "tbody" && !n.getAttribute("data-gs-id")) { for (const c of n.children) walk(c, pre, false); return; }   // the browser's own table body
      if (!top && n.hasAttribute("data-gs-part")) { const nk = n.getAttribute(NK); pre = pre + ((nk && ID.test(nk) ? nk : "?") + "."); }
      out.push([key(n, pre), n]);
      if (texty(n) || n.localName === "svg") return;
      for (const c of n.children) walk(c, pre, false);
    })(root, "", true);
    return out;
  }
  // gscomp.ensure_keys: every layer of a main keyed (a nested copy placed by its data-gs-nk); the editor runs it before
  // "Create component" so the server has nothing to change on the page (no reload, 2026-11-16)
  function ensureKeys(root) {
    const L = layers(root), have = new Set(L.map(([, n]) => n.getAttribute("data-gs-id")).filter(Boolean)), seen = new Set(), nks = new Set();
    let hit = false;
    for (const [, n] of L) {
      if (n !== root && (n.parentElement && n.parentElement.closest("[data-gs-part]")) !== root) continue;
      if (n !== root && n.hasAttribute("data-gs-part")) {
        const nk = n.getAttribute(NK);
        if (!(nk && ID.test(nk)) || nks.has(nk)) { n.setAttribute(NK, rid(4)); hit = true; }
        nks.add(n.getAttribute(NK));
        const i = n.getAttribute("data-gs-id"); if (i && ID.test(i)) continue;
      }
      if (n.getAttribute("data-gs-id") && seen.has(n.getAttribute("data-gs-id"))) n.removeAttribute("data-gs-id");
      if (n.getAttribute("data-gs-id")) seen.add(n.getAttribute("data-gs-id"));
      const i = n.getAttribute("data-gs-id");
      if (!i || !ID.test(i)) { let k = rid(); while (have.has(k)) k = rid(); n.setAttribute("data-gs-id", k); have.add(k); seen.add(k); hit = true; }
    }
    return hit;
  }
  function align(copy, main) {
    const A = layers(main), B = layers(copy), keysA = new Set(A.map((x) => x[0]).filter(Boolean));
    if (A.length === B.length && A.every((a, i) => a[1].localName === B[i][1].localName)) {
      if (!A.some((a, i) => { const kb = B[i][0], ka = a[0]; return kb && ka && kb !== ka && keysA.has(kb); })) {
        const m = new Map(); A.forEach((a, i) => { if (a[0]) m.set(a[0], B[i][1]); }); return [m, true];
      }
    }
    const mb = new Map(); B.forEach(([kb, b]) => { if (kb && !mb.has(kb)) mb.set(kb, b); });
    const m = new Map(); A.forEach(([ka, a]) => { if (ka && mb.has(ka) && mb.get(ka).localName === a.localName) m.set(ka, mb.get(ka)); });
    return [m, false];
  }
  const ws = (s) => String(s || "").replace(/\s+/g, " ").trim();
  function inner(n) { const c = n.cloneNode(true); c.querySelectorAll("*").forEach((x) => { for (const a of [...x.attributes]) if (RT_ATTR.test(a.name)) x.removeAttribute(a.name); }); return ws(c.innerHTML); }
  const pic = (n) => n.parentElement && n.parentElement.localName === "picture" ? [...n.parentElement.querySelectorAll("source")].map((x) => x.getAttribute("srcset")) : [];
  function attrsOf(n, root) {
    const d = [];
    for (const a of [...n.attributes]) {
      if (A_SKIP.test(a.name) || RT_ATTR.test(a.name) || CMS_TIE.test(a.name) || (root && ROOT_OWN.test(a.name))) continue;
      let v = a.value;
      // the layer's own key class (gse-<its data-gs-id>) only switches its shared style on: never a change of its own
      if (a.name === "class") { if (root) continue; const kc = "gse-" + (n.getAttribute("data-gs-id") || ""); v = v.split(/\s+/).filter((c) => c && !c.startsWith("gse-o-") && !RT_CLS.test(c) && c !== kc).sort().join(" "); if (!v) continue; }
      if (a.name === "style") v = ws(v).replace(/;$/, "");
      d.push([a.name, v]);
    }
    return JSON.stringify(d.sort((x, y) => x[0] < y[0] ? -1 : x[0] > y[0] ? 1 : 0));
  }
  function facets(n, root) {
    const f = {};
    if (texty(n)) f.t = inner(n);
    if (n.localName === "img") f.i = JSON.stringify([IMG_A.map((a) => n.getAttribute(a)), pic(n)]);
    if (n.localName === "a") f.l = JSON.stringify(LINK_A.map((a) => n.getAttribute(a)));
    f.h = n.hasAttribute(HIDE); f.s = n.getAttribute(OID) || ""; f.a = attrsOf(n, root);
    return f;
  }
  function put(node, src, t, root) {
    if (t === "t") node.innerHTML = src.innerHTML;
    else if (t === "i") {
      IMG_A.forEach((a) => src.hasAttribute(a) ? node.setAttribute(a, src.getAttribute(a)) : node.removeAttribute(a));
      const sp = src.parentElement, np = node.parentElement;
      if (sp && np && sp.localName === "picture" && np.localName === "picture") { const ys = [...sp.querySelectorAll("source")]; [...np.querySelectorAll("source")].forEach((x, i) => { if (ys[i] && ys[i].hasAttribute("srcset")) x.setAttribute("srcset", ys[i].getAttribute("srcset")); }); }
    } else if (t === "l") LINK_A.forEach((a) => src.hasAttribute(a) ? node.setAttribute(a, src.getAttribute(a)) : node.removeAttribute(a));
    else if (t === "h") { if (src.hasAttribute(HIDE)) node.setAttribute(HIDE, ""); else node.removeAttribute(HIDE); }
    else if (t === "s") {
      [...node.classList].filter((c) => c.startsWith("gse-o-")).forEach((c) => node.classList.remove(c));
      const o = src.getAttribute(OID);
      if (o && ID.test(o)) { node.setAttribute(OID, o); node.classList.add("gse-" + o); } else node.removeAttribute(OID);
      if (!node.classList.length) node.removeAttribute("class");
    } else if (t === "a" && !root) {
      const keep = [...node.attributes].filter((a) => A_SKIP.test(a.name) && ![OV, HIDE].includes(a.name)).map((a) => [a.name, a.value]);   // (its own style id stays)
      const oc = [...node.classList].filter((c) => c.startsWith("gse-o-"));
      [...node.attributes].forEach((a) => node.removeAttribute(a.name));
      for (const a of [...src.attributes]) if (!A_SKIP.test(a.name) && !RT_ATTR.test(a.name) && !CMS_TIE.test(a.name)) node.setAttribute(a.name, a.value);
      keep.forEach(([a, v]) => node.setAttribute(a, v));
      if (src.hasAttribute(HIDE)) node.setAttribute(HIDE, "");
      oc.forEach((c) => node.classList.add(c));
    }
  }
  function frag(doc, html) { const t = doc.createElement("template"); t.innerHTML = String(html || "").trim(); return t.content.firstElementChild; }
  // the main written into this copy, with every one of the copy's own changes kept (gscomp.instance)
  function instance(mainEl, copy) {
    const nw = mainEl.cloneNode(true);
    const [m] = align(copy, nw);
    for (const [k, node] of layers(nw)) {
      const src = k ? m.get(k) : (node === nw ? copy : null); if (!src) continue;
      const ts = toks(src), isRoot = node === nw;
      for (const t of TOKS) if (ts.has(t)) put(node, src, t, isRoot);
      if (isRoot) ts.delete("a");
      setToks(node, ts);
      if (src.getAttribute("aria-current")) node.setAttribute("aria-current", src.getAttribute("aria-current"));   // this page's menu link
    }
    for (const a of [...copy.attributes]) if (ROOT_OWN.test(a.name) && ![OV, OID, HIDE].includes(a.name)) nw.setAttribute(a.name, a.value);
    ["data-gs-variant", "data-gs-main", "data-gs-free"].forEach((a) => { if (nw.hasAttribute(a) && !copy.hasAttribute(a)) nw.removeAttribute(a); });
    const base = [...nw.classList], extra = [...copy.classList].filter((c) => !base.includes(c) && !c.startsWith("gse-o-") && !c.startsWith("gs-ed"));
    extra.forEach((c) => nw.classList.add(c));
    nw.setAttribute("data-gs-part", copy.getAttribute("data-gs-part"));
    if (copy.getAttribute(NK)) nw.setAttribute(NK, copy.getAttribute(NK));      // its place inside an outer main
    twins(nw, copy);
    if (copy.hasAttribute("data-gs-item")) ["data-gs-item", "hidden"].forEach((a) => { if (copy.hasAttribute(a)) nw.setAttribute(a, copy.getAttribute(a)); });   // an older list's item design stays one
    if (!keepTies(nw, copy)) return copy.cloneNode(true);   // a CMS tie with no place in the main: the copy stays as it is
    return nw;
  }
  // gscomp._own_tie_nodes / drop_ties / keep_ties: CMS ties stay each copy's own; a list the component holds keeps its ties
  function ownTieNodes(el) {
    const inner = new Set();
    [...el.querySelectorAll("*")].filter((x) => x.hasAttribute("data-gs-item") || isRt(x)).forEach((it) => { inner.add(it); it.querySelectorAll("*").forEach((x) => inner.add(x)); });
    return [el, ...el.querySelectorAll("*")].filter((x) => !inner.has(x));
  }
  function tieKey(x, root) {                         // gscomp._tie_key: data-gs-id behind every nested copy's data-gs-nk
    if (x === root) return ":";                      // the roots always pair (a copy's own root id, or one inside an outer copy)
    const i = x.getAttribute("data-gs-id"); if (!i) return null;
    const pre = [];
    for (let pa = x.parentElement; pa && pa !== root; pa = pa.parentElement) if (pa.hasAttribute("data-gs-part")) pre.push(pa.getAttribute(NK) || "?");
    if (x !== root && x.hasAttribute("data-gs-part") && x.getAttribute(NK)) pre.unshift(x.getAttribute(NK));
    return pre.reverse().join(".") + ":" + i;
  }
  const tiesOf = (n) => [...n.attributes].filter((a) => CMS_TIE.test(a.name)).map((a) => [a.name, a.value]);
  function dropTies(el) { ownTieNodes(el).forEach((x) => tiesOf(x).forEach(([a]) => x.removeAttribute(a))); return el; }
  function keepTies(nw, copy) {
    const A = ownTieNodes(copy), B = ownTieNodes(nw);
    if (!A.some((a) => tiesOf(a).length)) { dropTies(nw); return true; }
    const same = A.length === B.length && A.every((x, i) => x.localName === B[i].localName);
    const ka = A.map((a) => tieKey(a, copy)), kbl = B.map((b) => tieKey(b, nw));
    let pairs = [];
    if (same && !A.some((a, i) => ka[i] && kbl[i] && ka[i] !== kbl[i])) pairs = A.map((a, i) => [a, B[i]]);   // same layers, same order
    else {
      const kb = new Map();
      B.forEach((b, i) => { if (i && kbl[i] && !kb.has(kbl[i])) kb.set(kbl[i], b); });
      for (let i = 0; i < A.length; i++) {
        const a = A[i];
        let b = a === copy ? nw : (ka[i] ? kb.get(ka[i]) || null : null);
        if (b && b.localName !== a.localName) b = null;
        if (!b) { if (tiesOf(a).length) return false; continue; }
        pairs.push([a, b]);
      }
    }
    pairs.forEach(([, b]) => tiesOf(b).forEach(([n]) => b.removeAttribute(n)));
    pairs.forEach(([a, b]) => tiesOf(a).forEach(([n, v]) => b.setAttribute(n, v)));
    return true;
  }
  // a copy's device twins (a phone-only text: data-gs-dvof="<layer key>") stay with that layer in the copy (gscomp._twins)
  function twins(nw, copy) {
    const tw = [...copy.querySelectorAll("[data-gs-dvof]")].filter((x) => !x.parentElement.closest("[data-gs-dvof]"));
    if (!tw.length) return;
    const keyed = new Map(layers(nw).filter(([, n]) => n.getAttribute("data-gs-id")).map(([, n]) => [n.getAttribute("data-gs-id"), n]));
    for (const x of tw) {
      const tgt = keyed.get(x.getAttribute("data-gs-dvof")); if (!tgt) continue;
      nw.querySelectorAll("[data-gs-dvof]").forEach((y) => { if (y.getAttribute("data-gs-dvof") === x.getAttribute("data-gs-dvof") && (y.getAttribute("data-gs-dv") || "") === (x.getAttribute("data-gs-dv") || "")) y.remove(); });
      let at = tgt; while (at.nextElementSibling && at.nextElementSibling.getAttribute("data-gs-dvof") === x.getAttribute("data-gs-dvof")) at = at.nextElementSibling;
      at.after(x.cloneNode(true));
    }
  }
  // mark the copy's own changes against the main, in place (gscomp.marks); loose: by key even when the shape differs
  function marks(copy, main, loose) {
    const [m, shape] = align(copy, main);
    if (!shape && !loose) return false;
    for (const [k, node] of layers(main)) {
      const src = k ? m.get(k) : null; if (!src) continue;
      const isRoot = node === main;
      if (k && src.getAttribute("data-gs-id") !== node.getAttribute("data-gs-id")) src.setAttribute("data-gs-id", node.getAttribute("data-gs-id"));
      const fa = facets(node, isRoot), fb = facets(src, isRoot), now = new Set();
      for (const t of TOKS) { if (t === "a" && isRoot) continue; if (fa[t] !== fb[t]) now.add(t); }
      setToks(src, now);
    }
    return shape;
  }
  // a copy taken as the main's design (gscomp.main_of + gsparts.main_from's root classes): placement, marks, own changes out
  function mainOf(el, base, forSig) {
    const c = el.cloneNode(true);
    [...c.querySelectorAll("*")].filter(isRt).forEach((x) => x.remove());        // before E.clean drops the marks that show what they are
    if (E() && E().clean) { const cc = E().clean(c); if (cc) return mainOf2(cc, base, forSig); }
    return mainOf2(c, base, forSig);
  }
  const ED_ATTR = /^(contenteditable|spellcheck|draggable|data-gs-ed-[\w-]*|data-gs-sl-[\w-]*|data-gs-mq-[\w-]*)$/;
  function mainOf2(c, base, forSig) {
    // what page scripts add while they run (a slider's slide copies, a ticker's copies, CMS items) is never the design; for
    // comparing, neither is their state (current slide, open FAQ, aria marks) — but a written main keeps real classes / aria
    c.querySelectorAll(RT_NODES.map((a) => "[" + a + "]").join(",")).forEach((x) => x.remove());
    [...c.querySelectorAll("*")].filter(isRt).forEach((x) => x.remove());          // nor what the editor shows only while editing (a drag ghost…)
    [c, ...c.querySelectorAll("*")].forEach((x) => { for (const a of [...x.attributes]) if ((forSig ? RT_ATTR : ED_ATTR).test(a.name)) x.removeAttribute(a.name);
      if (forSig && x !== c && x.classList && x.classList.length) { [...x.classList].filter((k) => RT_CLS.test(k)).forEach((k) => x.classList.remove(k)); if (!x.classList.length) x.removeAttribute("class"); } });
    for (const a of [...c.attributes]) if (ROOT_OWN.test(a.name) && a.name !== "id" && a.name !== "data-gs-name") c.removeAttribute(a.name);
    for (const [, n] of layers(c)) {
      n.removeAttribute(OV); n.removeAttribute(OID);
      [...n.classList].filter((x) => x.startsWith("gse-o-")).forEach((x) => n.classList.remove(x));
      if (n.hasAttribute("class") && !n.classList.length) n.removeAttribute("class");
    }
    c.querySelectorAll("[" + MAIN + "]").forEach((x) => x.removeAttribute(MAIN));      // a nested copy is never a main copy
    dropTies(c);                                                                        // a CMS-tied copy made the main: its ties stay its own
    if (c.hasAttribute("data-gs-item")) { c.removeAttribute("data-gs-item"); c.removeAttribute("hidden"); }     // an older list's item design never makes every copy one
    const rk = c.getAttribute("data-gs-id") || "", b = base || [];
    // the main's classes, plus its own key's style class; any other class on the box stays this copy's own (gsparts.main_from)
    const cls = [...b, ...[...c.classList].filter((x) => !b.includes(x) && x === "gse-" + rk)];
    c.removeAttribute("class"); cls.forEach((x) => c.classList.add(x));
    if (!c.classList.length) c.removeAttribute("class");
    return c;
  }
  // a subfolder page: the main's links as seen from here (gsparts._shift)
  function shift(el, up) {
    if (!up) return el;
    [el, ...el.querySelectorAll("*")].forEach((t) => URL_A.forEach((a) => {
      const v = t.getAttribute(a); if (!v) return;
      const one = (u) => { u = u.trim(); return !u || ABS.test(u) ? u : "../".repeat(up) + u; };
      t.setAttribute(a, a === "srcset" ? v.split(",").map((x) => { const p = x.trim().split(/\s+/); return [one(p[0]), ...p.slice(1)].join(" "); }).join(", ") : one(v));
    }));
    return el;
  }
  const depth = () => Math.max(0, String((E() && E().page) || "").split("/").length - 1);

  // ---------------------------------------------------------------- copies on the page
  const isInst = (x) => {
    const n = x.getAttribute("data-gs-part");
    if (!n || n === "new" || x.hasAttribute("data-gs-own") || x.hasAttribute("data-gs-fill") || x.closest("[data-gs-generated], template")) return false;
    // only a component the library knows, and never a button component (each button's words and link are its own)
    if (/^(A|BUTTON)$/.test(x.tagName)) return false;
    const l = libOf(n); return !!l && l.kind !== "button";
  };
  const topInst = (x) => isInst(x) && !(x.parentElement && x.parentElement.closest("[data-gs-part]") && isInst(x.parentElement.closest("[data-gs-part]")));
  const insts = (doc) => doc ? [...doc.querySelectorAll("[data-gs-part]")].filter(topInst) : [];
  // the copy an element belongs to (the outermost; the element may be the copy itself)
  function copyOf(el) {
    let c = el && el.nodeType === 1 ? el.closest("[data-gs-part]") : null, top = null;
    while (c) { if (isInst(c)) top = c; c = c.parentElement && c.parentElement.closest("[data-gs-part]"); }
    return top;
  }
  // old callers: the copy an element is inside (never the copy itself)
  const instOf = (el) => { const c = copyOf(el); return c && c !== el ? c : null; };
  const isMainCopy = (x) => !!x && x.hasAttribute(MAIN);
  const mainSrc = (x) => !!x && (isMainCopy(x) || isStage(x) || (S.editing && S.editing.x === x));       // edits here are the main's (the component screen too)
  const lastMain = {};                                   // the main's markup as this page last saw it (page-space)
  const pend = {};                                       // mains changed in Edit main, sent with the next save
  function mainEl(doc, name) {
    const h = lastMain[name] != null ? lastMain[name] : (libOf(name) || {}).html;
    if (!h) return null;
    const m = frag(doc, h); return m && (lastMain[name] != null ? m : shift(m, depth()));
  }
  function morph(x, nw) {
    if (x.outerHTML === nw.outerHTML) return false;
    for (const a of [...x.attributes]) if (!nw.hasAttribute(a.name) && !a.name.startsWith("data-gs-ed-")) x.removeAttribute(a.name);
    for (const a of [...nw.attributes]) if (x.getAttribute(a.name) !== a.value) x.setAttribute(a.name, a.value);
    x.replaceChildren(...[...nw.childNodes]);
    return true;
  }
  const sigOf = (x) => { const c = mainOf(x, null, true); return c.outerHTML.replace(/\s+/g, " "); };
  let lastSig = {}, obs = null, tmr = 0, busy = false;
  const QUIET = /^(style|contenteditable|spellcheck|data-gs-ed-.*|aria-(hidden|expanded|selected|pressed|current|checked|live|busy)|inert|tabindex|open)$/;
  // the main changed on its main copy (or in Edit main): every other copy on the page follows, its own changes kept
  function syncNow(doc) {
    let n = 0;
    const by = {}; insts(doc).forEach((x) => (by[x.getAttribute("data-gs-part")] = by[x.getAttribute("data-gs-part")] || []).push(x));
    for (const [name, xs] of Object.entries(by)) {
      const src = xs.find((x) => S.editing && S.editing.x === x) || xs.find(mainSrc); if (!src) continue;
      const sig = sigOf(src); if (lastSig[name] === sig) continue;
      if (lastSig[name] == null) { lastSig[name] = sig; continue; }      // as the page opened
      const old = mainEl(doc, name), nw = mainOf(src, old ? [...old.classList] : []);
      xs.forEach((x) => { if (x === src) return; if (old) marks(x, old, true); if (morph(x, instance(nw, x))) n++; });
      lastMain[name] = nw.outerHTML; lastSig[name] = sig;
      if (S.editing && S.editing.x === src) pend[name] = nw.outerHTML;
    }
    return n;
  }
  // a copy whose layers were added, removed or moved (D3, 2026-11-16): ask — the main, or only this copy
  let asked = new WeakSet();
  function shapeCheck(doc) {
    for (const x of insts(doc)) {
      if (mainSrc(x) || asked.has(x)) continue;
      const m = mainEl(doc, x.getAttribute("data-gs-part")); if (!m) continue;
      if (align(x, m)[1]) continue;
      asked.add(x); askShape(doc, x, m); return;
    }
  }
  function askShape(doc, x, m) {
    const l = libOf(x.getAttribute("data-gs-part")) || {}, n = (l.copies || 2) - 1;
    const d = document.createElement("div"); d.className = "cs-ask"; d.setAttribute("role", "dialog");
    d.innerHTML = `<div class="cs-ask-box"><b>This is a copy of ${esc(l.label || "this component")}</b><p>You added, removed or moved a layer. Where should that change go?</p>
      <button class="btn primary" data-csa="main">Change the main <span>(every copy${n > 0 ? ", " + n + " more" : ""})</span></button>
      <button class="btn" data-csa="own">Only this copy <span>(it gets its own layout)</span></button></div>`;
    document.body.appendChild(d);
    d.addEventListener("click", (e) => {
      const b = e.target.closest("[data-csa]"); if (!b) return; d.remove();
      if (b.dataset.csa === "own") { x.setAttribute("data-gs-own", ""); toast("This copy now has its own layout. The main and other copies stay as they were."); E().markDirty(); return; }
      // the copy's layout becomes the main's; what was this copy's own goes back to the main's value there
      marks(x, m, true);
      const nw = mainOf(x, [...m.classList]), [mm] = align(nw, m);
      for (const [k, node] of layers(nw)) { const mn = k && layers(m).find((y) => y[0] === k); if (!mn) continue; const src = x.querySelector(`[data-gs-id="${k}"]`) || (k === x.getAttribute("data-gs-id") ? x : null);
        if (src) toks(src).forEach((t) => { if (t !== "s") put(node, mn[1], t, node === nw); }); }
      void mm;
      const name = x.getAttribute("data-gs-part"); pend[name] = nw.outerHTML;
      busy = true;
      try {
        insts(doc).filter((y) => y.getAttribute("data-gs-part") === name).forEach((y) => { if (y !== x) marks(y, m, true); morph(y, instance(nw, y)); });
      } finally { if (obs) obs.takeRecords(); busy = false; }
      lastMain[name] = nw.outerHTML; lastSig[name] = null; asked = new WeakSet();
      toast("Changed the main: every copy follows."); E().markDirty();
    });
  }

  // ---------------------------------------------------------------- the component screen (2026-11-17: "for variation
  // creation, we need a different screen inside the editor like Framer, otherwise it's confusing")
  // The page steps aside; one clean canvas shows the main and every variant side by side, each a working copy of the main
  // (data-gs-ed-sv="<variant>") inside a stand-in of the copy's own parents (display: contents, so the page's CSS still
  // reaches it). A change on any of them is the main's (words, pictures, layers: every variant); a look change (colour,
  // size, spacing…) on a variant is only that variant's (v__<variant>__<key>). The screen is #gs-ed-cstage: never saved,
  // never a layer of the page, never in an Undo snapshot (editor.js skips every #gs-ed-… node).
  const S = { editing: null };
  const STG = "gs-ed-cstage", SV = "data-gs-ed-sv";
  const stageOf = (doc) => (doc && doc.getElementById(STG)) || null;
  const isStage = (x) => !!(x && x.nodeType === 1 && x.hasAttribute(SV) && x.closest("#" + STG));
  const stageClones = (doc) => { const s = stageOf(doc); return s ? [...s.querySelectorAll("[" + SV + "]")].filter((x) => !x.parentElement.closest("[" + SV + "]")) : []; };
  const svOf = (x) => (x && x.getAttribute(SV)) || "";
  // the copy's own parents as stand-ins: same tags, classes and attributes (the page's CSS ".pricing .card" still matches),
  // no box of their own; never a section, a component or a layer of the page
  function ghosts(doc, x) {
    const chain = []; let p = x && x.parentElement;
    while (p && p !== doc.body && p !== doc.documentElement) { chain.unshift(p); p = p.parentElement; }
    let top = null, cur = null;
    for (const a of chain) {
      const g = doc.createElement(a.localName);
      for (const at of [...a.attributes]) if (!/^(data-gs-|style$|contenteditable$|draggable$|on)/.test(at.name)) g.setAttribute(at.name, at.value);
      [...g.classList].filter((k) => k.startsWith("gse-")).forEach((k) => g.classList.remove(k));
      g.setAttribute("data-gs-ed-ghost", ""); g.setAttribute("style", "display:contents!important");
      if (cur) cur.appendChild(g); else top = g;
      cur = g;
    }
    return { top, inner: cur };
  }
  // what the copy sits on (a dark band, a tinted card row): the frame shows the same, so the variant reads as on the page
  function backOf(x) {
    const W = x.ownerDocument.defaultView;
    for (let p = x.parentElement; p; p = p.parentElement) {
      const c = W.getComputedStyle(p).backgroundColor;
      if (c && !/rgba?\([^)]*[,\/]\s*0(\.0+)?\s*\)|^transparent$/.test(c)) return c;
    }
    return "#ffffff";
  }
  function stageCss(doc) {
    if (doc.getElementById("gs-ed-cs")) return;
    const s = doc.createElement("style"); s.id = "gs-ed-cs";
    s.textContent = `html[data-gs-ed-cmode],html[data-gs-ed-cmode] body{overflow:hidden!important}
#${STG}{all:unset;position:fixed;inset:0;z-index:2147483000;display:block;overflow:auto;box-sizing:border-box;padding:40px 32px 96px;background:#ebebe8;font:13px/1.4 -apple-system,BlinkMacSystemFont,"Segoe UI",system-ui,sans-serif}
#${STG} [data-gs-ed-ui]{box-sizing:border-box}
#${STG} .gs-ed-cs-row{all:unset;display:flex;flex-wrap:wrap;align-items:flex-start;justify-content:center;gap:40px 32px}
#${STG} .gs-ed-cs-f{all:unset;display:flex;flex-direction:column;gap:8px;max-width:100%;min-width:0}
#${STG} .gs-ed-cs-lab{all:unset;display:flex;align-items:center;gap:8px;font:500 13px/1.3 -apple-system,BlinkMacSystemFont,"Segoe UI",system-ui,sans-serif;color:#6b6b68;cursor:pointer;user-select:none}
#${STG} .gs-ed-cs-lab i{all:unset;width:8px;height:8px;border-radius:2px;transform:rotate(45deg);background:#c9c9c4}
#${STG} .gs-ed-cs-lab span{all:unset;font-size:11.5px;color:#9a9a96}
#${STG} .gs-ed-cs-f.on .gs-ed-cs-lab{color:#1a1a1a}
#${STG} .gs-ed-cs-f.on .gs-ed-cs-lab i{background:#ffd60a}
#${STG} .gs-ed-cs-box{all:unset;display:block;box-sizing:content-box;padding:24px;border-radius:16px;max-width:calc(100% - 48px);box-shadow:0 0 0 1px rgba(0,0,0,.06),0 2px 8px rgba(0,0,0,.04)}
#${STG} .gs-ed-cs-f.on .gs-ed-cs-box{box-shadow:0 0 0 2px #ffd60a,0 2px 8px rgba(0,0,0,.06)}
#${STG} .gs-ed-cs-add{all:unset;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:6px;align-self:stretch;min-height:140px;width:200px;margin-top:29px;border:1.5px dashed #b9b9b4;border-radius:16px;color:#55554f;font:500 13px/1.3 -apple-system,BlinkMacSystemFont,"Segoe UI",system-ui,sans-serif;cursor:pointer;text-align:center}
#${STG} .gs-ed-cs-add:hover{border-color:#1a1a1a;color:#1a1a1a;background:rgba(255,255,255,.5)}
#${STG} .gs-ed-cs-add b{all:unset;font-size:22px;line-height:1;font-weight:400}
#${STG} .gs-ed-cs-add span{all:unset;font-size:11.5px;color:#8a8a85;max-width:160px}`;
    doc.head.appendChild(s);
  }
  // open the screen on the copy x (or the main copy), showing variant v picked
  function enter(x, v) {
    const doc = x.ownerDocument, name = x.getAttribute("data-gs-part");
    if (S.editing) done(true);
    const m = mainEl(doc, name);
    if (!m) return toast("This component couldn't be read. Reload the page and try again.");
    try { if (E().select) E().select(null); } catch (e) {}
    try { CS.sync(doc); } catch (e) {}                                // a change still waiting reaches the main first
    const r = x.getBoundingClientRect(), W = doc.defaultView;
    S.editing = { x: null, name, studio: true, variant: v || "", from: x, y: W.scrollY, w: Math.round(r.width) || 360, bg: backOf(x) };
    stageCss(doc);
    const st = doc.createElement("div"); st.id = STG; st.setAttribute("data-gs-ed-ui", "stage");
    doc.body.appendChild(st);
    doc.documentElement.setAttribute("data-gs-ed-cmode", "");
    draw(v || "");
    bar();
    const c = stageClones(doc).find((y) => svOf(y) === (v || "")) || stageClones(doc)[0];
    if (c) { focusClone(c); try { E().select(c); } catch (e) {} }
    if (!S.seen) { S.seen = 1; toast("Component screen: change the main and its variants here. Back to page when you're done."); }
  }
  // the frames, built fresh from the main as it is now (after an Add variant, a rename, an Undo)
  function draw(pick) {
    const ed = S.editing; if (!ed || !ed.studio) return;
    const doc = ed.from.ownerDocument, st = stageOf(doc); if (!st) return;
    if (ed.x && ed.x.isConnected) { try { CS.sync(doc); } catch (e) {} }
    const keep = pick != null ? pick : svOf(ed.x);
    const m = mainEl(doc, ed.name); if (!m) return;
    const l = libOf(ed.name) || {}, vs = [{ id: "", label: "Default" }, ...(l.variants || [])];
    busy = true;
    try {
      st.textContent = "";
      const row = doc.createElement("div"); row.className = "gs-ed-cs-row"; row.setAttribute("data-gs-ed-ui", "row"); st.appendChild(row);
      for (const v of vs) {
        const f = doc.createElement("div"); f.className = "gs-ed-cs-f"; f.setAttribute("data-gs-ed-ui", "frame"); f.setAttribute("data-v", v.id);
        const lab = doc.createElement("div"); lab.className = "gs-ed-cs-lab"; lab.setAttribute("data-gs-ed-ui", "lab"); lab.setAttribute("data-v", v.id);
        lab.innerHTML = `<i></i>${esc(v.label)}<span>${v.id ? "variant" : "main · every variant starts here"}</span>`;
        const box = doc.createElement("div"); box.className = "gs-ed-cs-box"; box.setAttribute("data-gs-ed-ui", "box");
        box.style.width = ed.w + "px"; box.style.background = ed.bg;
        const c = m.cloneNode(true);
        c.setAttribute(SV, v.id); if (v.id) c.setAttribute(VARI, v.id); else c.removeAttribute(VARI);
        c.removeAttribute(MAIN); c.removeAttribute("data-gs-ed-sel"); c.removeAttribute("data-gs-ed-hover");
        // what the page's scripts would animate in (appear effects) is shown as it ends: the screen never waits for a scroll
        [c, ...c.querySelectorAll("*")].forEach((n) => { for (const a of [...n.attributes]) if (/^(data-m|data-m-[\w-]+|data-anim[\w-]*|data-aos[\w-]*|data-delay)$/.test(a.name)) n.removeAttribute(a.name); });
        const g = ghosts(doc, ed.from);
        if (g.top) { g.inner.appendChild(c); box.appendChild(g.top); } else box.appendChild(c);
        f.append(lab, box); row.appendChild(f);
      }
      const add = doc.createElement("button"); add.type = "button"; add.className = "gs-ed-cs-add"; add.setAttribute("data-gs-ed-ui", "add");
      add.innerHTML = `<b>+</b>Add variant<span>Another look: Dark, Compact, Outline…</span>`;
      row.appendChild(add);
    } finally { if (obs) obs.takeRecords(); busy = false; }
    const c = stageClones(doc).find((y) => svOf(y) === keep) || stageClones(doc)[0];
    ed.x = null; if (c) focusClone(c);
  }
  // the variant being changed: edits on it are the main's (its look: that variant's), the others follow
  function focusClone(c) {
    const ed = S.editing; if (!ed || !ed.studio || !c || ed.x === c) return;
    const doc = c.ownerDocument;
    if (ed.x && ed.x.isConnected) { try { CS.sync(doc); } catch (e) {} }   // the last one's change first, or it would be lost
    ed.x = c; ed.variant = svOf(c);
    lastSig[ed.name] = sigOf(c);
    const st = stageOf(doc); if (st) st.querySelectorAll(".gs-ed-cs-f").forEach((f) => f.classList.toggle("on", f.contains(c)));
    bar();
  }
  // back to the page: every copy there already shows the main's changes
  function done(quiet) {
    const ed = S.editing; if (!ed) return;
    const doc = ed.from.ownerDocument;
    if (ed.x && ed.x.isConnected) { try { CS.sync(doc); } catch (e) {} }
    try { if (E().select) E().select(null); } catch (e) {}
    const st = stageOf(doc); if (st) st.remove();
    doc.documentElement.removeAttribute("data-gs-ed-cmode");
    S.editing = null; bar();
    try { doc.defaultView.scrollTo(0, ed.y || 0); } catch (e) {}
    if (quiet) return;
    if (pend[ed.name]) E().markDirty();
    if (E().showLayers && !document.getElementById("layers").hidden) E().showLayers();
    const back = ed.from && ed.from.isConnected ? ed.from : null;
    if (back) { try { E().select(back); } catch (e) {} }
  }
  // the editor's click on the screen itself (editor.js click()): the frame around a variant, its name, Add variant
  function stageClick(t) {
    const ed = S.editing; if (!ed || !ed.studio || !t || !t.closest) return false;
    const st = t.closest("#" + STG); if (!st) return false;
    if (t.closest("[" + SV + "]")) return false;                       // inside a variant: the editor picks as usual
    const ui = t.closest("[data-gs-ed-ui]"), k = ui && ui.getAttribute("data-gs-ed-ui");
    if (k === "add") { addVariant(ed.from); return true; }
    if (k === "lab" || k === "box") { const f = ui.closest(".gs-ed-cs-f"), c = f && f.querySelector("[" + SV + "]"); if (c) { focusClone(c); E().select(c); } return true; }
    E().select(null); return true;
  }
  const stageChrome = (t) => !!(S.editing && S.editing.studio && t && t.closest && t.closest("#" + STG) && !t.closest("[" + SV + "]"));
  const stageTops = (doc) => (S.editing && S.editing.studio && stageOf(doc) ? stageClones(doc) : null);
  const stageName = (n) => { if (!isStage(n) || n.parentElement.closest("[" + SV + "]")) return ""; const l = libOf(n.getAttribute("data-gs-part")) || {}; return (l.label || "Component") + " · " + vlab(l, svOf(n)); };
  const stageDraw = (p) => draw(p);
  const isStageRoot = (n) => !!(isStage(n) && !n.parentElement.closest("[" + SV + "]"));
  // the bar at the top while the screen is open (outside the canvas: the builder's own look)
  function bar() {
    let b = document.getElementById("csBar");
    const ed = S.editing;
    if (!ed) { if (b) b.remove(); return; }
    if (!b) { b = document.createElement("div"); b.id = "csBar"; b.className = "cs-bar"; document.body.appendChild(b); }
    const l = libOf(ed.name) || {}, n = (l.variants || []).length;
    b.innerHTML = `<span class="cs-dia" aria-hidden="true"></span><b>${esc(l.label || ed.name)}</b><span class="cs-sub">Component · ${n ? n + 1 + " looks" : "no variants yet"}${l.copies ? " · used " + l.copies + "×" : ""}</span>
      <button type="button" class="cs-ef" id="csFields">Properties</button><button type="button" class="cs-ef" id="csAdd">+ Add variant</button>
      <button class="btn primary" id="csDone">Back to page</button>`;
    b.querySelector("#csDone").onclick = () => done();
    b.querySelector("#csAdd").onclick = () => addVariant(ed.from);
    b.querySelector("#csFields").onclick = () => fieldsDlg(ed.from);
  }
  // after an Undo while the screen is open: the main as the page now has it, the frames again
  function undone(doc) {
    const ed = S.editing; if (!ed || !ed.studio || !doc) return;
    const mc = insts(doc).find((y) => y.getAttribute("data-gs-part") === ed.name && isMainCopy(y));
    if (mc) { const m0 = mainEl(doc, ed.name); const nw = mainOf(mc, m0 ? [...m0.classList] : []); lastMain[ed.name] = nw.outerHTML; pend[ed.name] = nw.outerHTML; }
    ed.x = null; draw(ed.variant);
  }
  async function meta(name, body) {
    const r = await fetch(`${window.P || ""}/w/${GS.ws.id}/api/parts`, { method: "POST", credentials: "same-origin", headers: { "X-GSW": "1", "Content-Type": "application/json", ...(window.siteHdr ? siteHdr() : {}) }, body: JSON.stringify(Object.assign({ op: "meta", name }, body)) });
    const d = await r.json().catch(() => ({}));
    if (!r.ok) { toast(d.message || "That couldn't be saved. Try again."); return null; }
    const l = libOf(name); if (l && d.meta) { l.props = d.meta.props || []; l.variants = d.meta.variants || []; }
    return d;
  }
  async function newVariant(name) {
    const l = libOf(name) || {}, vs = l.variants || [];
    const lab = (await ask("A variant is another look of this component (for example Dark, Compact, Outline). Each copy picks one.", "Variant " + (vs.length + 2), "New variant", "Make variant")).trim().slice(0, 40);
    if (!lab) return null;
    let id = lab.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 30) || "variant", i = 2; const base = id;
    while (id === "default" || vs.some((v) => v.id === id)) id = base + "-" + i++;
    const d = await meta(name, { variants: [...vs, { id, label: lab }] });
    if (d) toast(`"${lab}" made. Change its look now: only copies set to "${lab}" show it.`);
    return d ? id : null;
  }

  // ---------------------------------------------------------------- the style target of a layer (inspector.js eid)
  // a layer in a normal copy: its own style id (o-…); in the main / Edit main with a variant picked: v__<variant>__<key>
  function styleId(el, make) {
    if (!el || el.nodeType !== 1 || el.tagName === "BODY") return null;
    const x = copyOf(el);
    if (!x) {
      // a copy that became its own version still carries the component's layer ids: its style changes stay its own too
      const own = el.closest('[data-gs-part][data-gs-own]');
      if (!own || /^(A|BUTTON)$/.test(own.tagName) || !libOf(own.getAttribute("data-gs-part")) || libOf(own.getAttribute("data-gs-part")).kind === "button") return null;
      let o = el.getAttribute(OID);
      if (!o || !ID.test(o)) { if (!make) return null; o = "o-" + rid(); el.setAttribute(OID, o); }
      if (make) el.classList.add("gse-" + o);
      return o;
    }
    if (mainSrc(x)) {
      const v = isStage(x) ? svOf(x) : "";
      if (!v) return null;
      let k = el.getAttribute("data-gs-id");
      if (!k || !ID.test(k)) { if (!make) return null; k = rid(); el.setAttribute("data-gs-id", k); }
      if (make) el.classList.add("gse-" + k);
      return "v__" + v + "__" + k;
    }
    let o = el.getAttribute(OID);
    if (!o || !ID.test(o)) {
      if (!make) return null;
      o = "o-" + rid(); el.setAttribute(OID, o);
    }
    if (make) { el.classList.add("gse-" + o); const t = toks(el); t.add("s"); setToks(el, t); }
    return o;
  }

  // ---------------------------------------------------------------- the Component card (top of the right panel)
  const ICD = '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round" aria-hidden="true"><path d="M12 3l9 9-9 9-9-9z"/></svg>';
  const ICR = '<svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 12a8 8 0 1 0 2.3-5.7"/><path d="M4 4v4h4"/></svg>';
  const WHAT = { t: "Words", i: "Picture", l: "Link", h: "Hidden", s: "Style", a: "Settings" };
  function layerName(n) { return (E() && E().nameOf && E().nameOf(n)) || n.localName; }
  // a layer as the Layers panel shows it: its own words for a text ("Celebration buffet"), else its name (Picture, Body…)
  function layerLabel(n) { const w = texty(n) ? n.textContent.replace(/\s+/g, " ").trim() : ""; return w ? (w.length > 24 ? w.slice(0, 23) + "…" : w) : n.localName === "img" && n.getAttribute("alt") ? n.getAttribute("alt").slice(0, 24) : layerName(n); }
  function propLayer(x, p) {
    if (typeof p === "string") p = ((libOf(x.getAttribute("data-gs-part")) || {}).props || []).find((y) => y.key === p) || { key: p };
    if (p.css || p.by === "layer") {                       // a value property (colour, padding, visibility…): found by its layer's key
      if (!p.layer) return null;
      if (x.getAttribute("data-gs-id") === p.layer) return x;
      return [...x.querySelectorAll(`[data-gs-id="${CSS.escape(p.layer)}"]`)].find((n) => copyOf(n) === x) || null;
    }
    // the copy itself may be the field (a component made from one text or picture — tester 2026-11-18: "the Text component
    // has no way to create variables": its field was made but no copy could find it, querySelectorAll skips the root)
    const sel = `[${PROP}="${CSS.escape(p.key)}"], [${OLDVAR}="${CSS.escape(p.key)}"]`;
    if (x.matches(sel)) return x;
    return [...x.querySelectorAll(sel)].find((n) => copyOf(n) === x) || null;
  }
  // ---- value properties (2026-11-16: "I want almost every value as dynamic like colors, border, font colors, padding,
  // visibility"): a ◇ beside a value on the main makes it a property; each copy gets a field that writes its own value
  const ICDF = ICD.replace('fill="none"', 'fill="currentColor"');
  const pkind = (p) => { const c = (p.css || [])[0] || ""; return /color$/.test(c) ? "color" : /^border(-[a-z]+)?-width$/.test(c) ? "border" : c === "opacity" ? "opacity" : "size"; };
  const KNAME = { text: "Text", image: "Image", link: "Link", toggle: "Boolean" };
  const pwhat = (p) => p.css ? (pkind(p) === "color" ? "Color" : p.what || "Value") : KNAME[p.type] || p.what || "Value";
  const sameCss = (a, b) => (a || []).join(",") === (b || []).join(",");
  function mainCtx(el) {
    const x = el && copyOf(el); if (!x || el.closest("[data-gs-generated]")) return null;
    const main = mainSrc(x);
    return { x, main, l: libOf(x.getAttribute("data-gs-part")) || {} };
  }
  function findProp(l, el, css, type) {
    const k = el.getAttribute("data-gs-id"); if (!k) return null;
    return (l.props || []).find((p) => p.layer === k && (type ? p.type === type && !p.css : sameCss(p.css, css))) || null;
  }
  // the ◇ in a panel row (inspector.js row()): on the main it makes the value a property; on a copy it shows it is one
  function pbtn(el, label, css) {
    if (!css || !css.length || /^(hover)$/.test((E() && E().dev) || "")) return "";
    const c = mainCtx(el); if (!c) return "";
    const toggle = css.length === 1 && css[0] === "display", p = toggle ? findProp(c.l, el, null, "toggle") : findProp(c.l, el, css);
    if (!c.main) return p ? `<span class="cs-pb on" title="A property: change it at the top of the panel">${ICDF}</span>` : "";
    return `<button type="button" class="cs-pb vis${p ? " on" : ""}" data-cs="pb" data-css="${esc(css.join(","))}" data-lab="${esc(String(label).replace(/<[^>]*>/g, ""))}" title="${p ? "Linked to the property " + esc(p.label) + ": click to rename or remove" : "Link to a property: every copy can change it"}" aria-label="${p ? "Property " + esc(p.label) : "Link to a property"}">${p ? ICDF : ICD}</button>`;
  }
  const hex = (v) => { if (/rgba?\([^)]*[,\/]\s*0(\.0+)?\s*\)|^transparent$/.test(String(v || "").trim())) return ""; const m = String(v || "").match(/rgba?\(\s*(\d+)[,\s]+(\d+)[,\s]+(\d+)/); return m ? "#" + [m[1], m[2], m[3]].map((n) => (+n).toString(16).padStart(2, "0")).join("").toUpperCase() : String(v || ""); };
  function ownCss(n, p) {                                   // this copy's own value for the property (any device)
    const o = n.getAttribute(OID), e = o && window.Inspector && Inspector.edits && Inspector.edits[o];
    return !!e && Object.values(e).some((d) => d && typeof d === "object" && (p.css || []).some((c) => d[c] != null || (c === "padding" || c === "margin") && ["top", "right", "bottom", "left"].some((sd) => d[c + "-" + sd] != null) || /^border(-[a-z]+)?-width$/.test(c) && (d["border-color"] != null || d["border-width"] != null)));
  }
  function valField(n, p) {
    const cs = n.ownerDocument.defaultView.getComputedStyle(n), c0 = p.css[0], kind = pkind(p);
    const k = esc(p.key);
    if (kind === "color") { const v = hex(cs.getPropertyValue(c0)); return `<label class="cs-sw" style="background:${esc(cs.getPropertyValue(c0))}"><input type="color" data-cs-v="${k}" data-part="c" value="${esc(/^#[0-9A-F]{6}$/i.test(v) ? v : "#000000")}"></label><label class="nf"><input data-cs-v="${k}" data-part="c" value="${esc(v)}" placeholder="None" autocomplete="off" spellcheck="false"></label>`; }
    if (kind === "border") { const w = parseFloat(cs.borderTopWidth) || 0, bc = hex(cs.borderTopColor); return `<label class="nf" title="Border width"><input data-cs-v="${k}" data-part="w" value="${w}" inputmode="decimal" autocomplete="off"><i>px</i></label><label class="cs-sw" style="background:${esc(cs.borderTopColor)}"><input type="color" data-cs-v="${k}" data-part="c" value="${esc(/^#[0-9A-F]{6}$/i.test(bc) ? bc : "#000000")}"></label>`; }
    if (kind === "opacity") return `<label class="nf"><input data-cs-v="${k}" data-part="o" value="${Math.round((parseFloat(cs.opacity) || 0) * 100)}" inputmode="decimal" autocomplete="off"><i>%</i></label>`;
    let v = cs.getPropertyValue(c0);
    if (!v && (c0 === "padding" || c0 === "margin")) v = ["top", "right", "bottom", "left"].map((sd) => cs.getPropertyValue(c0 + "-" + sd)).join(" ");
    return `<label class="nf"><input data-cs-v="${k}" data-part="v" value="${esc(String(v).replace(/(\d)\.\d+px/g, "$1px"))}" autocomplete="off" spellcheck="false"></label>`;
  }
  function writeVal(n, p, part, raw) {
    const I = window.Inspector; if (!I || !I.setFor) return;
    const c0 = p.css[0], v = String(raw).trim(), o = {};
    const px = (s) => /^-?\d+(\.\d+)?$/.test(s) ? s + "px" : s;
    if (part === "c") { if (!/^#?[0-9a-f]{3,8}$|^rgb|^hsl|^var\(|^[a-z]+$/i.test(v)) return; const cv = /^[0-9a-f]{3,8}$/i.test(v) ? "#" + v : v; if (pkind(p) === "border") o["border-color"] = cv; else o[c0] = cv; }
    else if (part === "w") { const w = parseFloat(v); if (isNaN(w) || w < 0) return; o["border-width"] = w + "px"; o["border-style"] = w > 0 ? "solid" : "none"; }
    else if (part === "o") { const w = parseFloat(v); if (isNaN(w)) return; o.opacity = String(Math.max(0, Math.min(100, w)) / 100); }
    else {
      if (!v) return;
      if (c0 === "padding" || c0 === "margin") { const a = v.split(/\s+/).map(px), q = [a[0], a[1] || a[0], a[2] || a[0], a[3] || a[1] || a[0]]; ["top", "right", "bottom", "left"].forEach((sd, i) => (o[c0 + "-" + sd] = q[i])); }
      else o[c0] = /^(font-size|width|height|gap|border-radius|letter-spacing|top|left|right|bottom|min-width|max-width|min-height|max-height)$/.test(c0) ? px(v) : v;
    }
    I.setFor(n, o, true); E().markDirty();
  }
  function resetVal(n, p) {
    const I = window.Inspector, o = n.getAttribute(OID), e = o && I && I.edits && I.edits[o]; if (!e) return;
    const drop = (c) => [c, ...(c === "padding" || c === "margin" ? ["top", "right", "bottom", "left"].map((sd) => c + "-" + sd) : []), ...(/^border(-[a-z]+)?-width$/.test(c) ? ["border-width", "border-style", "border-color", ...["top", "right", "bottom", "left"].flatMap((sd) => ["width", "style", "color"].map((t) => `border-${sd}-${t}`))] : [])];
    for (const d of Object.values(e)) if (d && typeof d === "object") (p.css || []).flatMap(drop).forEach((c) => delete d[c]);
    if (!Object.values(e).some((d) => d && typeof d === "object" && Object.keys(d).length)) { delete I.edits[o]; n.removeAttribute(OID); n.classList.remove("gse-" + o); const ts = toks(n); ts.delete("s"); setToks(n, ts); }
    if (I.setEdits) I.setEdits(I.edits); if (I.persist) I.persist(); E().markDirty();
  }
  // a ◇ just made a property: filled and yellow right away, and the main's property list above shows it (no redraw, no jump)
  function markOn(btn, key) {
    if (btn && btn.isConnected) {
      const ix = window.Inspector && Inspector.el && copyOf(Inspector.el), lp = ix && ((libOf(ix.getAttribute("data-gs-part")) || {}).props || []).find((p) => p.key === key);
      btn.classList.add("on"); btn.innerHTML = ICDF + (btn.classList.contains("cs-pbl") ? `<span>${esc((lp && lp.label) || "Property")}</span>` : ""); btn.title = "Linked to a property: click to rename or remove";
    }
    const I = window.Inspector, el = I && I.el, cd = document.querySelector("#insp .cs-card");
    if (cd && el) { const t = document.createElement("div"); t.innerHTML = cd.classList.contains("cs-end") ? cardEnd(el) : card(el); const nw = t.firstElementChild; if (nw) cd.replaceWith(nw); }
  }
  function pbMenu(btn, x, el) {
    const c = mainCtx(el), css = btn.dataset.css.split(","), toggle = css.length === 1 && css[0] === "display";
    const p = toggle ? findProp(c.l, el, null, "toggle") : findProp(c.l, el, css);
    if (!p) return makeProp(x, el, toggle ? "toggle" : "style", toggle ? null : css, btn.dataset.lab, (k) => markOn(btn, k));
    const r = btn.getBoundingClientRect(), m = document.createElement("div"); m.className = "menu ctxmenu"; m.id = "ctxMenu"; m.setAttribute("role", "menu");
    m.innerHTML = `<button data-csm="prename">Rename "${esc(p.label)}"</button><button data-csm="pdel">Remove property</button>`;
    document.querySelectorAll("#ctxMenu").forEach((z) => z.remove()); document.body.appendChild(m);
    m.style.left = Math.max(8, Math.min(r.left, innerWidth - m.offsetWidth - 8)) + "px"; m.style.top = r.bottom + 4 + "px";
    const off = (e) => { if (!m.contains(e.target)) { m.remove(); document.removeEventListener("pointerdown", off, true); } };
    setTimeout(() => document.addEventListener("pointerdown", off, true), 0);
    m.onclick = (e) => { const b = e.target.closest("[data-csm]"); if (!b) return; m.remove(); propAct(b.dataset.csm, x, p.key, el); };
  }
  function changes(x) {
    const m = mainEl(x.ownerDocument, x.getAttribute("data-gs-part")); if (!m) return [];
    const c = x.cloneNode(true); marks(c, m, true);
    const out = [], ml = new Map(layers(m).filter((y) => y[0]));
    for (const [k, n] of layers(c)) {
      if (!k || !ml.has(k)) continue;
      const ts = toks(n); if (n === c) ts.delete("a");
      if (ts.size) out.push({ k, ts: [...ts], name: layerName(x.querySelector(`[data-gs-id="${k}"]`) || x) });
    }
    return out;
  }
  function resetLayer(x, k, only) {
    const m = mainEl(x.ownerDocument, x.getAttribute("data-gs-part")); if (!m) return;
    const mn = (layers(m).find((y) => y[0] === k) || [])[1], n = k === x.getAttribute("data-gs-id") ? x : x.querySelector(`[data-gs-id="${k}"]`);
    if (!mn || !n) return;
    for (const t of only || TOKS) {
      if (t === "s") { const o = n.getAttribute(OID); if (o && window.Inspector && Inspector.edits) delete Inspector.edits[o]; n.removeAttribute(OID); [...n.classList].filter((c) => c.startsWith("gse-o-")).forEach((c) => n.classList.remove(c)); }
      else put(n, mn, t, n === x);
      const ts = toks(n); ts.delete(t); setToks(n, ts);
    }
  }
  // a small menu under a button (the ⋯ menu's look): items [[key, label, on?]] → pick(key)
  function menuAt(btn, items, pick, right) {
    const r = btn.getBoundingClientRect(), m = document.createElement("div"); m.className = "menu ctxmenu cs-menu"; m.id = "ctxMenu"; m.setAttribute("role", "menu");
    m.innerHTML = items.map(([k, t, on]) => k === "|" ? '<hr>' : `<button data-csm="${esc(k)}"${on ? ' class="on"' : ""}>${esc(t)}</button>`).join("");
    document.querySelectorAll("#ctxMenu").forEach((z) => z.remove()); document.body.appendChild(m);
    m.style.left = Math.max(8, Math.min(right ? r.right - m.offsetWidth : r.left, innerWidth - m.offsetWidth - 8)) + "px";
    m.style.top = Math.min(r.bottom + 4, innerHeight - m.offsetHeight - 8) + "px";
    const off = (e) => { if (!m.contains(e.target)) { m.remove(); document.removeEventListener("pointerdown", off, true); } };
    setTimeout(() => document.addEventListener("pointerdown", off, true), 0);
    m.onclick = (e) => { const b = e.target.closest("[data-csm]"); if (!b) return; m.remove(); document.removeEventListener("pointerdown", off, true); pick(b.dataset.csm); };
    return m;
  }
  const head4 = (x, l, main, ed) => `<h4><span class="cs-dia${main ? " on" : ""}">${ICD}</span><span>${esc(l.label || x.getAttribute("data-gs-part"))}</span><span class="cs-chip">${ed ? esc(ed) : main ? "Main" : "Copy"}</span>
      ${ed ? "" : `<button type="button" class="pg-plus cs-more" data-cs="more" title="More" aria-label="More component actions">⋯</button>`}</h4>`;
  const vlab = (l, id) => !id ? "Default" : ((l.variants || []).find((v) => v.id === id) || {}).label || id;
  const CHEV = '<svg viewBox="0 0 24 24" width="12" height="12" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 9l6 6 6-6"/></svg>';
  // top of the panel: a copy's fields (2026-11-16: the main's list goes to the bottom, behind "Edit fields")
  function card(el) {
    const x = copyOf(el); if (!x) return "";
    const name = x.getAttribute("data-gs-part"), l = libOf(name) || {}, vs = l.variants || [], ps = l.props || [];
    if (isStage(x)) focusClone(x);
    if (mainSrc(x)) return "";
    let h = `<section class="pg cs-card">` + head4(x, l, false, false);
    if (vs.length) h += `<div class="pr"><span class="pl"><span>Variant</span></span><div class="pc"><button type="button" class="cs-dd" data-cs="vdd">${esc(vlab(l, x.getAttribute(VARI) || ""))}${CHEV}</button></div></div>`;
    const ch = changes(x), chk = new Set(ch.map((c) => c.k));
    for (const p of ps) {
      const n = propLayer(x, p); if (!n) continue;
      const k = n.getAttribute("data-gs-id"), dirty = p.css ? ownCss(n, p) : p.by === "layer" && p.type === "toggle" ? toks(n).has("h") : chk.has(k);
      const rs = dirty ? `<button class="rs" data-cs="${p.css ? "pvreset" : "preset"}" data-k="${esc(p.css ? p.key : k)}" title="Back to the main's value">${ICR}</button>` : "";
      let f = "";
      if (p.css) f = valField(n, p);
      else if (p.type === "toggle") f = `<label class="sw"><input type="checkbox" data-cs-p="${esc(p.key)}" data-t="toggle"${n.hasAttribute(HIDE) ? "" : " checked"}><span></span></label>`;
      else if (p.type === "image") f = `<button class="cs-img" data-cs="pick" data-k="${esc(k)}" title="Change the picture"><img src="${esc(n.getAttribute("src") || "")}" alt=""><span>Change</span></button>`;
      else if (p.type === "link") f = `<label class="nf"><input data-cs-p="${esc(p.key)}" data-t="link" value="${esc(n.getAttribute("href") || "")}" placeholder="Link" autocomplete="off"></label>`;
      else f = `<label class="nf"><input data-cs-p="${esc(p.key)}" data-t="text" value="${esc(n.textContent.trim())}" autocomplete="off"${n.children.length ? ' readonly title="These words have their own styles: change them on the canvas (double-click the text)"' : ""}></label>`;
      h += `<div class="pr cs-pr"><span class="pl"><span>${esc(p.label)}</span>${dirty ? '<i class="cs-dot" title="Changed in this copy"></i>' : ""}</span><div class="pc">${f}${rs}</div></div>`;
    }
    if (!ps.length) h += `<p class="cs-note dim">No properties yet. The main decides what each copy can change: Properties → + Add property.</p>`;
    const other = ch.filter((c) => !ps.some((p) => { const n = propLayer(x, p); return n && n.getAttribute("data-gs-id") === c.k; }));
    if (other.length) h += `<div class="cs-ch"><span class="dim small">Changed in this copy</span>${other.slice(0, 12).map((c) => `<div class="cs-crow"><i class="cs-dot"></i><span>${esc(c.name)}: ${c.ts.map((t) => WHAT[t]).join(", ")}</span><button class="rs" data-cs="lreset" data-k="${esc(c.k)}" title="Back to the main's look">${ICR}</button></div>`).join("")}</div>`;
    h += `<div class="cs-btns"><button type="button" class="cs-ef" data-cs="fields">Properties</button><button type="button" class="cs-ef" data-cs="edit">Edit component</button></div>`;
    return h + `</section>`;
  }
  // bottom of the panel on the main (2026-11-16: "move this to: Bottom of the panel when this is parent component")
  function cardEnd(el) {
    const x = copyOf(el); if (!x || !mainSrc(x)) return "";
    const stage = isStage(x);
    const name = x.getAttribute("data-gs-part"), l = libOf(name) || {}, vs = l.variants || [], ps = l.props || [];
    let h = `<section class="pg cs-card cs-end">` + head4(x, l, true, stage ? vlab(l, svOf(x)) : "");
    if (stage) {
      const v = svOf(x);
      h += v ? `<p class="cs-note">You're changing the <b>${esc(vlab(l, v))}</b> variant. Colours, sizes and spacing you change here show only on copies set to ${esc(vlab(l, v))}.</p><p class="cs-note dim">Words, pictures and layers are shared: changing them here changes every variant.</p>`
             : `<p class="cs-note">You're changing the main. Every copy and every variant follows, unless a variant changed that setting itself.</p>`;
    } else h += `<p class="cs-note">The main copy: changes here go to every copy${l.copies > 1 ? " (" + l.copies + ")" : ""}.</p>`;
    h += `<div class="cs-ph"><b>Properties</b><span class="dim small">each copy can change these</span></div>`;
    h += ps.length ? `<div class="cs-plist">${ps.map((p) => { const n = propLayer(x, p); return `<button type="button" class="cs-prow" data-cs="psel" data-k="${esc(p.key)}" title="Pick the linked layer"><span class="cs-pi on">${ICDF}</span><span class="cs-pn">${esc(p.label)}</span><span class="cs-pt">${esc(pwhat(p))}</span><span class="dim small cs-pln">${n ? esc(layerLabel(n)) : ""}</span></button>`; }).join("")}</div>`
      : `<p class="cs-note dim">None yet. Add one, or click ${'<span class="cs-pi">' + ICD + "</span>"} beside the Text box, a picture, a link or a colour above.</p>`;
    h += `<button type="button" class="cs-ef cs-addp" data-cs="addprop" aria-haspopup="menu">+ Add property</button>`;
    h += `<div class="cs-sum"><span>Variants</span><span class="dim">${esc(["Default", ...vs.map((v) => v.label)].join(", "))}</span></div>`;
    h += stage ? `<div class="cs-btns"><button type="button" class="cs-ef" data-cs="fields">Properties</button><button type="button" class="cs-ef" data-cs="addvar">+ Add variant</button></div>`
               : `<div class="cs-btns"><button type="button" class="cs-ef" data-cs="fields">Properties</button><button type="button" class="cs-ef" data-cs="edit">Edit component</button></div><p class="cs-note dim cs-hint">Variants are made and changed in Edit component.</p>`;
    return h + `</section>`;
  }
  // a new variant: made, then shown on the component screen, picked, ready to change
  async function addVariant(x) {
    const name = x.getAttribute("data-gs-part"), id = await newVariant(name); if (!id) return;
    const ed = S.editing;
    if (ed && ed.studio && ed.name === name) { draw(id); bar(); const c = ed.x; if (c) { try { E().select(c); } catch (e) {} } return; }
    enter(isStage(x) && ed ? ed.from : x, id);
  }
  // ---- Edit fields (2026-11-16: "a popup to edit/remove the fields, adding default values etc, not just renaming")
  // what in the main can become a field (tester 2026-11-18: "Add component variables (text, image, link, color)… Link this to the
  // Edit fields button"): every text, picture and link layer, and the colours of texts and boxes — the ones not fields yet
  function fieldChoices(mc) {
    if (!mc) return [];
    const l = libOf(mc.getAttribute("data-gs-part")) || {}, ps = l.props || [], out = [];
    const has = (n, type, css) => ps.some((p) => p.layer === n.getAttribute("data-gs-id") && (css ? sameCss(p.css, css) : !p.css && p.type === type));
    for (const [, n] of layers(mc)) {
      if (copyOf(n) !== mc || n.hasAttribute("data-gs-dvof")) continue;
      const nm = layerLabel(n);
      if (n.localName === "img") { if (!has(n, "image")) out.push({ n, type: "image", lab: "Picture", nm }); continue; }
      if (n.localName === "a" && n.getAttribute("href") != null && !has(n, "link")) out.push({ n, type: "link", lab: "Link", nm });
      if (texty(n)) {
        if (!n.children.length && !has(n, "text")) out.push({ n, type: "text", lab: "Text", nm });
        if (!has(n, "style", ["color"])) out.push({ n, type: "style", css: ["color"], what: "Color", lab: "Text colour", nm });
      } else if (n === mc || n.children.length) {
        if (!has(n, "style", ["background-color"])) out.push({ n, type: "style", css: ["background-color"], what: "Fill", lab: "Background colour", nm });
      }
      if (n !== mc && !has(n, "toggle")) out.push({ n, type: "toggle", lab: "Show / hide", nm });
    }
    const G = { text: 0, image: 1, link: 2, style: 3, toggle: 4 };
    return out.sort((a, b) => G[a.type] - G[b.type]).filter((c, i, a) => a.slice(0, i).filter((y) => y.type === c.type).length < 15);
  }
  function addFieldMenu(btn, mc, before, after) {
    const ch = fieldChoices(mc);
    document.querySelectorAll("#ctxMenu").forEach((z) => z.remove());
    const r = btn.getBoundingClientRect(), m = document.createElement("div"); m.className = "menu ctxmenu cs-addf"; m.id = "ctxMenu"; m.setAttribute("role", "menu");
    const GN = { text: "Text", image: "Image", link: "Link", style: "Color", toggle: "Boolean" };
    m.innerHTML = (ch.length ? ch.map((c, i) => (i && ch[i - 1].type === c.type ? "" : `<div class="ctx-h">${GN[c.type]}</div>`) + `<button role="menuitem" data-af="${i}"><span>${esc(c.lab)}</span><span class="dim small" style="margin-left:auto;padding-left:12px">${esc(c.nm)}</span></button>`).join("")
      : `<div class="ctx-h">Everything here is a property already.</div>`) + `<div class="ctx-h">Variant</div><button role="menuitem" data-af="var"><span>+ Add variant</span><span class="dim small" style="margin-left:auto;padding-left:12px">another look each copy picks</span></button>`;
    document.body.appendChild(m);
    m.style.left = Math.max(8, Math.min(r.left, innerWidth - m.offsetWidth - 8)) + "px";
    m.style.top = (r.bottom + 4 + m.offsetHeight > innerHeight ? Math.max(8, r.top - 4 - m.offsetHeight) : r.bottom + 4) + "px";
    m.style.zIndex = "2147483000"; m.style.maxHeight = "60vh"; m.style.overflow = "auto";
    const off = (e) => { if (!m.contains(e.target) && e.target !== btn) { m.remove(); document.removeEventListener("pointerdown", off, true); } };
    setTimeout(() => document.addEventListener("pointerdown", off, true), 0);
    m.onclick = async (e) => {
      const b = e.target.closest("[data-af]"); if (!b) return; m.remove(); document.removeEventListener("pointerdown", off, true);
      if (b.dataset.af === "var") { before && before(); return addVariant(mc); }
      const c = ch[+b.dataset.af]; if (!c) return;
      before && before();
      await makeProp(mc, c.n, c.type, c.css || null, c.what || "", null);
      after && after();
    };
  }
  function fieldsDlg(x) {
    const name = x.getAttribute("data-gs-part"), doc = x.ownerDocument;
    // default values are the main's: on the component screen its Default frame, else the main copy on this page
    const mcOf = () => (S.editing && S.editing.studio && S.editing.name === name ? stageClones(doc).find((y) => !svOf(y)) : insts(doc).find((y) => y.getAttribute("data-gs-part") === name && isMainCopy(y))) || null;
    document.querySelectorAll(".cs-fdw").forEach((z) => z.remove());
    const w = document.createElement("div"); w.className = "cs-ask cs-fdw"; document.body.appendChild(w);
    const close = () => { w.remove(); document.removeEventListener("keydown", key, true); if (window.Inspector && Inspector.el) Inspector.show(Inspector.el); };
    const key = (e) => { if (e.key === "Escape" && !document.querySelector(".dlg-wrap, .gs-dlg")) { e.stopPropagation(); close(); } };
    document.addEventListener("keydown", key, true);
    const draw = () => {
      const l = libOf(name) || {}, ps = l.props || [], vs = l.variants || [], mc = mcOf();
      const val = (p) => {
        const n = mc && propLayer(mc, p); if (!n) return `<span class="dim small">—</span>`;
        if (p.css) return valField(n, p).replace(/data-cs-v=/g, "data-fd-v=");
        if (p.type === "toggle") return `<label class="sw"><input type="checkbox" data-fd-v="${esc(p.key)}" data-part="t"${n.hasAttribute(HIDE) ? "" : " checked"}><span></span></label>`;
        if (p.type === "image") return `<button type="button" class="cs-img" data-fd="pick" data-k="${esc(p.key)}" title="Pick it on the page to change the picture"><img src="${esc(n.getAttribute("src") || "")}" alt=""><span>Change</span></button>`;
        if (p.type === "link") return `<label class="nf"><input data-fd-v="${esc(p.key)}" data-part="l" value="${esc(n.getAttribute("href") || "")}" placeholder="Link" autocomplete="off"></label>`;
        return `<label class="nf"><input data-fd-v="${esc(p.key)}" data-part="x" value="${esc(n.textContent.trim())}" autocomplete="off"${n.children.length ? " readonly title=\"These words have their own styles: change them on the page\"" : ""}></label>`;
      };
      w.innerHTML = `<div class="cs-ask-box cs-fd" role="dialog" aria-modal="true" aria-label="Properties">
        <div class="cs-fd-h"><b>Properties of ${esc(l.label || name)}</b><button type="button" class="cs-fd-x" data-fd="close" aria-label="Close">✕</button></div>
        <p>Each copy can change these. The default value is what every copy shows until that copy changes it.</p>
        ${ps.length ? `<div class="cs-fd-g"><span class="cs-fd-c">Name</span><span class="cs-fd-c">Default value</span><span></span>
          ${ps.map((p, i) => `<label class="nf cs-fd-n"><input data-fd-name="${esc(p.key)}" value="${esc(p.label)}" maxlength="40" autocomplete="off"><i>${esc(pwhat(p))}</i></label>
            <div class="cs-fd-v">${val(p)}</div>
            <div class="cs-fd-a"><button type="button" class="rs" data-fd="up" data-k="${esc(p.key)}" title="Move up" aria-label="Move up"${i ? "" : " disabled"}>↑</button><button type="button" class="rs" data-fd="del" data-k="${esc(p.key)}" title="Remove property" aria-label="Remove property">✕</button></div>`).join("")}</div>`
          : `<p class="cs-fd-empty">No properties yet. Add one below, or pick a layer of the main and click its ◇ (next to the Text box, a picture, a link, a colour…).</p>`}
        ${mc ? `<div class="cs-fd-add"><button type="button" class="cs-ef" data-fd="addf" aria-haspopup="menu">+ Add property</button><span class="dim small">Text, Image, Link, Color, Boolean (show / hide) or Variant</span></div>` : ""}
        <p class="cs-fd-tip"><span class="cs-pi">${ICD}</span> You can also pick a layer of the main and click the ◇ beside a setting (the Text box, padding, border, visible…) to link it to a property.</p>
        ${mc ? "" : `<p class="cs-fd-tip">The main copy is on another page. <button type="button" class="lk" data-fd="editmain">Edit the main here</button> to change default values.</p>`}
        <div class="cs-fd-h2"><b>Variants</b><span class="dim small">Other looks of this component (Dark, Compact…). Each copy picks one.</span></div>
        <div class="cs-fd-vs"><div class="cs-fd-vr"><span>Default</span></div>${vs.map((v) => `<div class="cs-fd-vr"><label class="nf"><input data-fd-vname="${esc(v.id)}" value="${esc(v.label)}" maxlength="40" autocomplete="off"></label><button type="button" class="lk" data-fd="vedit" data-k="${esc(v.id)}">Change its look</button><button type="button" class="rs" data-fd="vdel" data-k="${esc(v.id)}" title="Remove variant" aria-label="Remove variant">✕</button></div>`).join("")}</div>
        <div class="cs-fd-f"><button type="button" class="cs-ef" data-fd="addvar">+ Add variant</button><button type="button" class="btn primary" data-fd="close">Done</button></div></div>`;
    };
    draw();
    const lib = () => libOf(name) || {};
    const write = (inp) => {
      const mc = mcOf(), p = (lib().props || []).find((y) => y.key === inp.dataset.fdV), n = mc && p && propLayer(mc, p); if (!n) return;
      if (!inp._step) { inp._step = 1; if (E().markStep) E().markStep(); }
      const pt = inp.dataset.part;
      if (pt === "t") { if (inp.checked) n.removeAttribute(HIDE); else n.setAttribute(HIDE, ""); }
      else if (pt === "l") n.setAttribute("href", inp.value);
      else if (pt === "x") { if (n.children.length) return; n.textContent = inp.value; }
      else { writeVal(n, p, pt, inp.value); if (inp.type === "color") { const sw = inp.closest(".cs-sw"); if (sw) sw.style.background = inp.value; } return; }
      E().markDirty();
    };
    w.addEventListener("input", (e) => { const i = e.target.closest("[data-fd-v]"); if (i && (i.type === "color" || i.dataset.part === "x" || i.dataset.part === "l")) write(i); });
    w.addEventListener("change", async (e) => {
      const i = e.target.closest("[data-fd-v]"); if (i) { if (i.type !== "color" && !["x", "l"].includes(i.dataset.part)) write(i); i._step = 0; return; }
      const nm = e.target.closest("[data-fd-name]");
      if (nm) { const lab = nm.value.trim().slice(0, 40); const ps = (lib().props || []).map((p) => p.key === nm.dataset.fdName && lab ? Object.assign({}, p, { label: lab }) : p); await meta(name, { props: ps }); return; }
      const vn = e.target.closest("[data-fd-vname]");
      if (vn) { const lab = vn.value.trim().slice(0, 40); const vs = (lib().variants || []).map((v) => v.id === vn.dataset.fdVname && lab ? Object.assign({}, v, { label: lab }) : v); await meta(name, { variants: vs }); if (S.editing && S.editing.studio && S.editing.name === name) stageDraw(null); bar(); }
    });
    w.addEventListener("keydown", (e) => { if (e.key === "Enter" && e.target.matches("input:not([type=checkbox])")) { e.preventDefault(); e.target.blur(); } });
    w.addEventListener("click", async (e) => {
      if (e.target === w) return close();
      const b = e.target.closest("[data-fd]"); if (!b) return;
      const k = b.dataset.fd, l = lib();
      if (k === "close") return close();
      if (k === "up") { const ps = (l.props || []).slice(), i = ps.findIndex((p) => p.key === b.dataset.k); if (i > 0) { [ps[i - 1], ps[i]] = [ps[i], ps[i - 1]]; l.props = ps; draw(); await meta(name, { props: ps }); } return; }
      if (k === "del") {
        const p = (l.props || []).find((y) => y.key === b.dataset.k); if (!p) return;
        if (!await sure("Copies keep what they show now; the property goes away.", `Remove the property "${p.label}"?`, "Remove")) return;
        doc.querySelectorAll(`[${PROP}="${CSS.escape(p.key)}"], [${OLDVAR}="${CSS.escape(p.key)}"]`).forEach((n) => { n.removeAttribute(PROP); n.removeAttribute(OLDVAR); });
        await meta(name, { props: (l.props || []).filter((y) => y !== p) }); E().markDirty(); return draw();
      }
      if (k === "pick") { const p = (l.props || []).find((y) => y.key === b.dataset.k), mc = mcOf(), n = mc && p && propLayer(mc, p); close(); if (n && E().select) E().select(n); return; }
      if (k === "editmain") { enter(x); return draw(); }
      if (k === "addvar") { close(); return addVariant(x); }
      if (k === "addf") return addFieldMenu(b, mcOf(), () => { close(); }, () => fieldsDlg(x));
      if (k === "vedit") { close(); const ed = S.editing;
        if (ed && ed.studio && ed.name === name) { const c = stageClones(doc).find((y) => svOf(y) === b.dataset.k); if (c) { focusClone(c); E().select(c); } return; }
        return enter(x, b.dataset.k); }
      if (k === "vdel") {
        const v = (l.variants || []).find((y) => y.id === b.dataset.k); if (!v) return;
        if (!await sure(`Copies using "${v.label}" go back to Default.`, `Remove the variant "${v.label}"?`, "Remove")) return;
        doc.querySelectorAll(`[data-gs-part="${CSS.escape(name)}"][${VARI}="${CSS.escape(v.id)}"]`).forEach((y) => { if (!isStage(y)) y.removeAttribute(VARI); });
        await meta(name, { variants: (l.variants || []).filter((y) => y !== v) }); E().markDirty();
        if (S.editing && S.editing.studio && S.editing.name === name) { const was = svOf(S.editing.x); stageDraw(was === v.id ? "" : was); }
        bar(); return draw();
      }
    });
    return w;
  }
  function more(btn, x) {
    const isMain = isMainCopy(x), l = libOf(x.getAttribute("data-gs-part")) || {};
    const items = [!isMain && ["edit", "Edit component"], !isMain && l.main && ["gomain", "Go to main copy"], !isMain && ["resetall", "Reset all changes"],
      !isMain && ["push", "Push changes to main"], !isMain && ["mkmain", "Make this the main copy"], ["detach", "Detach (make it normal layers)"], ["dup", "Duplicate as new component"]].filter(Boolean);
    const r = btn.getBoundingClientRect(), m = document.createElement("div"); m.className = "menu ctxmenu"; m.id = "ctxMenu"; m.setAttribute("role", "menu");
    m.innerHTML = items.map(([k, t]) => `<button data-csm="${k}">${esc(t)}</button>`).join("");
    document.querySelectorAll("#ctxMenu").forEach((z) => z.remove()); document.body.appendChild(m);
    m.style.left = Math.max(8, Math.min(r.right - m.offsetWidth, innerWidth - m.offsetWidth - 8)) + "px"; m.style.top = r.bottom + 4 + "px";
    const off = (e) => { if (!m.contains(e.target)) { m.remove(); document.removeEventListener("pointerdown", off, true); } };
    setTimeout(() => document.addEventListener("pointerdown", off, true), 0);
    m.onclick = (e) => { const b = e.target.closest("[data-csm]"); if (!b) return; m.remove(); act(b.dataset.csm, x); };
  }
  async function act(k, x, extra) {
    const I = window.Inspector, name = x.getAttribute("data-gs-part"), l = libOf(name) || {};
    const redraw = () => { if (I) I.show(E().cur() || I.el || x); };
    if (k === "edit") return enter(x);
    if (k === "gomain") return E().gotoMain && E().gotoMain(name);
    if (E().markStep) E().markStep();
    if (k === "resetall") { changes(x).forEach((c) => resetLayer(x, c.k)); toast("This copy looks like the main again."); E().markDirty(); return redraw(); }
    if (k === "lreset" || k === "preset") { resetLayer(x, extra); E().markDirty(); return redraw(); }
    if (k === "push") {
      if (!await sure(`Every copy of ${l.label || name}${l.copies > 1 ? " (" + l.copies + ")" : ""} gets this copy's changes. Copies with their own value for the same thing keep theirs.`, "Push changes to the main?", "Push to main")) return;
      const doc = x.ownerDocument, m = mainEl(doc, name); if (!m) return;
      const nw = mainOf(x, [...m.classList]);
      changes(x).forEach((c) => { if (c.ts.includes("s")) { const n = x.querySelector(`[data-gs-id="${c.k}"]`) || x, o = n.getAttribute(OID), mn = (layers(nw).find((y) => y[0] === c.k) || [])[1];
        if (o && mn && I && I.edits && I.edits[o]) { const kk = mn.getAttribute("data-gs-id"); I.edits[kk] = Object.assign(I.edits[kk] || {}, JSON.parse(JSON.stringify(I.edits[o]))); mn.classList.add("gse-" + kk); } } });
      pend[name] = nw.outerHTML;
      busy = true;
      try { insts(doc).filter((y) => y.getAttribute("data-gs-part") === name).forEach((y) => { if (y !== x) marks(y, m, true); morph(y, instance(nw, y)); }); changes(x).forEach((c) => resetLayer(x, c.k)); }
      finally { if (obs) obs.takeRecords(); busy = false; }
      lastMain[name] = nw.outerHTML; lastSig[name] = null;
      if (I && I.persistNow) I.persistNow();
      toast("Every copy now has these changes."); E().markDirty(); return redraw();
    }
    if (k === "mkmain") { const r = await partsOp({ op: "main_copy", name, page: E().page, nth: insts(x.ownerDocument).filter((y) => y.getAttribute("data-gs-part") === name).indexOf(x) }); if (r) { x.ownerDocument.querySelectorAll(`[data-gs-part="${CSS.escape(name)}"][${MAIN}]`).forEach((y) => y.removeAttribute(MAIN)); x.setAttribute(MAIN, ""); E().loadLib && E().loadLib(); toast("This is the main copy now."); redraw(); } return; }
    if (k === "detach") { if (E().compAction) return E().compAction(x, "detach"); return; }
    if (k === "dup") {
      const lab = (await ask("This copy becomes a separate component. Changing one never changes the other.", (l.label || name) + " copy", "Duplicate as new component", "Duplicate")).trim(); if (!lab) return;
      const r = await partsOp({ op: "duplicate", name, label: lab });
      if (r && r.name) {
        // this copy becomes a copy of the new component (its own changes kept, its layers re-keyed like the new main)
        const ids = r.ids || {};
        [x, ...x.querySelectorAll("[data-gs-id]")].forEach((n) => { const i = n.getAttribute("data-gs-id"); if (ids[i]) { n.setAttribute("data-gs-id", ids[i]); if (n.classList.contains("gse-" + i)) { n.classList.remove("gse-" + i); n.classList.add("gse-" + ids[i]); } if (I && I.edits && I.edits[i]) I.edits[ids[i]] = JSON.parse(JSON.stringify(I.edits[i])); } });
        x.setAttribute("data-gs-part", r.name); x.setAttribute(MAIN, "");
        if (I && I.persistNow) I.persistNow();
        await (E().loadLib && E().loadLib()); toast(`"${lab}" made: a separate component.`); E().markDirty(); redraw();
      }
      return;
    }
  }
  async function partsOp(body) {
    try {
      const r = await fetch(`${window.P || ""}/w/${GS.ws.id}/api/parts`, { method: "POST", credentials: "same-origin", headers: { "X-GSW": "1", "Content-Type": "application/json", ...(window.siteHdr ? siteHdr() : {}) }, body: JSON.stringify(body) });
      const d = await r.json().catch(() => ({})); if (!r.ok) { toast(d.message || "That didn't work. Try again."); return null; } return d;
    } catch (e) { toast("That didn't work. Try again."); return null; }
  }
  async function makeProp(x, el, type, css, what, now) {
    const name = x.getAttribute("data-gs-part"), l = libOf(name) || {}, ps = l.props || [];
    const byLayer = !!css || type === "toggle";
    const sug = css ? (layerName(el) + " " + String(what || "value").toLowerCase()).slice(0, 40) : type === "toggle" ? "Show " + layerName(el).toLowerCase() : el.localName === "img" ? "Image" : /^h[1-6]$/.test(el.localName) ? "Title" : el.localName === "a" ? "Link" : "Text";
    const lab = (await ask("Every copy of this component can change this property. Give it a name.", sug, "New property", "Add property")).trim().slice(0, 40); if (!lab) return;
    if (E().markStep) E().markStep();
    let k = el.getAttribute("data-gs-id"); if (!k || !ID.test(k)) { k = rid(); el.setAttribute("data-gs-id", k); }
    let key = lab.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 30) || "prop", i = 2; const b0 = key;
    while (ps.some((p) => p.key === key)) key = b0 + "-" + i++;
    if (!byLayer) el.setAttribute(PROP, key);
    // instant (2026-11-16 "Make sure it's instant"): the panel shows the property at once; the save follows, and
    // a save that fails takes it back
    const nps = [...ps, Object.assign({ key, label: lab, type, layer: k }, css ? { css, what: String(what || "").slice(0, 30) } : byLayer ? { by: "layer" } : {})];
    l.props = nps; if (now) now(key);
    const d = await meta(name, { props: nps });
    if (!d) { l.props = ps; if (!byLayer) el.removeAttribute(PROP); if (window.Inspector && Inspector.el) Inspector.show(Inspector.el); return; }
    E().markDirty(); toast(`"${lab}" is a property now: every copy can change it.`); return key;
  }
  async function propAct(k, x, key, el) {
    const I = window.Inspector, name = x.getAttribute("data-gs-part"), l = libOf(name) || {};
    const ps = (l.props || []).slice(), p = ps.find((y) => y.key === key); if (!p) return;
    if (k === "prename") { const lab = (await ask("", p.label, "Rename this property", "Rename")).trim().slice(0, 40); if (!lab) return; ps[ps.indexOf(p)] = Object.assign({}, p, { label: lab }); await meta(name, { props: ps }); return I && I.show(el); }
    if (!await sure(`Copies keep what they show now; the property goes away.`, `Remove the property "${p.label}"?`, "Remove")) return;
    x.ownerDocument.querySelectorAll(`[${PROP}="${CSS.escape(p.key)}"], [${OLDVAR}="${CSS.escape(p.key)}"]`).forEach((n) => { if (copyOf(n) === x) { n.removeAttribute(PROP); n.removeAttribute(OLDVAR); } });
    await meta(name, { props: ps.filter((y) => y !== p) }); E().markDirty(); return I && I.show(el);
  }
  // panel events
  // the ◇ sits in a row's label, which drags the value when pressed: a press on it is a click only
  document.addEventListener("pointerdown", (e) => { if (e.target.closest && e.target.closest("#insp .cs-pb")) e.stopPropagation(); }, true);
  document.addEventListener("click", async (e) => {
    const b = e.target.closest && e.target.closest("#insp [data-cs]"); if (!b) return;
    e.preventDefault(); const I = window.Inspector, el = I && I.el; if (!el) return;
    const x = copyOf(el); if (!x) return;
    const k = b.dataset.cs, name = x.getAttribute("data-gs-part"), l = libOf(name) || {};
    if (k === "more") return more(b, x);
    if (k === "fields") return fieldsDlg(x);
    if (k === "addvar") return addVariant(x);
    if (k === "addprop") return addFieldMenu(b, x, null, () => { if (I.el) I.show(I.el); });
    if (k === "psel") { const p = (l.props || []).find((y) => y.key === b.dataset.k), n = p && propLayer(x, p); if (n && E().select) E().select(n); return; }
    if (k === "vdd") {
      const vs = l.variants || [], cur = x.getAttribute(VARI) || "";
      return menuAt(b, [["", "Default", !cur], ...vs.map((v) => [v.id, v.label, v.id === cur]), ["|"], ["__new", "+ Add variant"]], (v) => {
        if (v === "__new") return addVariant(x);
        if (E().markStep) E().markStep(); if (v) x.setAttribute(VARI, v); else x.removeAttribute(VARI); E().markDirty(); I.show(el);
      });
    }
    if (k === "mkprop") return makeProp(x, el, b.dataset.t).then(() => I.show(el));
    if (k === "pb") { const m = mainCtx(el); if (!m || !m.main) return; return pbMenu(b, x, el); }
    if (k === "pbk") {
      const m = mainCtx(el); if (!m || !m.main) return;
      if (!b.dataset.k) { const t = CS.target(el, b.dataset.t); return t && makeProp(x, t, b.dataset.t, null, null, (k_) => { markOn(b, k_); b.dataset.k = k_; }); }
      const r = b.getBoundingClientRect(), mm = document.createElement("div"); mm.className = "menu ctxmenu"; mm.id = "ctxMenu";
      mm.innerHTML = `<button data-csm="prename">Rename property</button><button data-csm="pdel">Remove property</button>`;
      document.querySelectorAll("#ctxMenu").forEach((z) => z.remove()); document.body.appendChild(mm);
      mm.style.left = Math.max(8, Math.min(r.left, innerWidth - mm.offsetWidth - 8)) + "px"; mm.style.top = r.bottom + 4 + "px";
      const off = (ev) => { if (!mm.contains(ev.target)) { mm.remove(); document.removeEventListener("pointerdown", off, true); } };
      setTimeout(() => document.addEventListener("pointerdown", off, true), 0);
      mm.onclick = (ev) => { const bb = ev.target.closest("[data-csm]"); if (!bb) return; mm.remove(); propAct(bb.dataset.csm, x, b.dataset.k, el); };
      return;
    }
    if (k === "pvreset") { const p = (l.props || []).find((y) => y.key === b.dataset.k), n = p && propLayer(x, p); if (!n) return; if (E().markStep) E().markStep(); resetVal(n, p); return I.show(el); }
    if (k === "pick") { const n = x.querySelector(`[data-gs-id="${b.dataset.k}"]`); if (n && E().select) E().select(n); return; }
    if (k === "pdel" || k === "prename") return propAct(k, x, b.dataset.k, el);
    await act(k, x, b.dataset.k);
  });
  document.addEventListener("input", (e) => {
    const f = e.target.closest && e.target.closest("#insp [data-cs-p]"); if (!f || f.dataset.t === "toggle") return;
    const I = window.Inspector, x = I && I.el && copyOf(I.el); if (!x) return;
    const n = propLayer(x, f.dataset.csP); if (!n) return;
    if (!f._step) { f._step = 1; if (E().markStep) E().markStep(); }
    if (f.dataset.t === "link") n.setAttribute("href", f.value); else n.textContent = f.value;
    E().markDirty();
  });
  const valIn = (e, done) => {
    const f = e.target.closest && e.target.closest("#insp [data-cs-v]"); if (!f) return false;
    const I = window.Inspector, x = I && I.el && copyOf(I.el); if (!x) return true;
    const p = ((libOf(x.getAttribute("data-gs-part")) || {}).props || []).find((y) => y.key === f.dataset.csV), n = p && propLayer(x, p); if (!n) return true;
    if (f.type !== "color" && !done) return true;                     // typed values go in on Enter / leaving the field
    if (!f._step) { f._step = 1; if (E().markStep) E().markStep(); }
    writeVal(n, p, f.dataset.part, f.value);
    if (f.type === "color") { const sw = f.closest(".cs-sw"); if (sw) sw.style.background = f.value; }
    if (done) { f._step = 0; I.show(I.el); }
    return true;
  };
  document.addEventListener("input", (e) => { if (e.target.closest && e.target.closest("#insp [data-cs-v]")) valIn(e, false); }, true);
  document.addEventListener("keydown", (e) => { if (e.key === "Enter" && e.target.closest && e.target.closest("#insp [data-cs-v]")) { e.preventDefault(); e.target.blur(); } }, true);
  document.addEventListener("change", (e) => {
    if (valIn(e, true)) return;
    const I = window.Inspector, x = I && I.el && copyOf(I.el); if (!x) return;
    const v = e.target.closest && e.target.closest("#insp [data-cs-var]");
    if (v) { if (E().markStep) E().markStep(); if (v.value) x.setAttribute(VARI, v.value); else x.removeAttribute(VARI); E().markDirty(); return; }
    const f = e.target.closest && e.target.closest("#insp [data-cs-p]");
    if (f && f.dataset.t === "toggle") { const n = propLayer(x, f.dataset.csP); if (!n) return; if (E().markStep) E().markStep(); if (f.checked) n.removeAttribute(HIDE); else n.setAttribute(HIDE, ""); E().markDirty(); I.show(I.el); }
    if (f && f.dataset.t !== "toggle") f._step = 0;
  });

  // ---------------------------------------------------------------- the editor's hooks
  const CS = {
    VAR, OV, OID, MAIN, PROP,
    instOf, copyOf, isInst, isMainCopy, mainSrc, layers, align, marks, instance, mainOf, keepTies, dropTies, texty, facets, frag, shift, card, styleId, enter, done, changes,
    get editing() { return S.editing; },
    // a page opened: every copy as it is now is "unchanged"
    reset(doc) {
      if (S.editing) { S.editing = null; bar(); }
      if (doc) { const st0 = stageOf(doc); if (st0) st0.remove(); }
      for (const k of Object.keys(lastMain)) delete lastMain[k];
      for (const k of Object.keys(pend)) delete pend[k];
      lastSig = {}; asked = new WeakSet();
      if (doc) { doc.documentElement.removeAttribute("data-gs-ed-cmode"); insts(doc).forEach((x) => { if (mainSrc(x)) lastSig[x.getAttribute("data-gs-part")] = sigOf(x); }); }
      if (obs) obs.disconnect();
      if (!doc) return;
      obs = new MutationObserver((ms) => {
        if (busy || !ms.some((m) => m.type !== "attributes" || !QUIET.test(m.attributeName))) return;
        if (!ms.some((m) => { const t = m.target.nodeType === 1 ? m.target : m.target.parentElement; return t && t.closest && t.closest("[data-gs-part]"); })) return;
        clearTimeout(tmr); tmr = setTimeout(() => { try { CS.sync(doc); shapeCheck(doc); } catch (x) { console.warn("[compsync]", x); } }, 80);
      });
      obs.observe(doc.documentElement, { subtree: true, childList: true, characterData: true, attributes: true });
    },
    // called on every change (editor.js save()): the main's change reaches the other copies on the page
    sync(doc) {
      clearTimeout(tmr); busy = true;
      try { return syncNow(doc); } finally { if (obs) obs.takeRecords(); busy = false; }
    },
    // editor.js serialize(): the copy open in Edit main is saved as the copy (its own changes back), never as the main
    beforeSave(root) { const st0 = root.querySelector("#" + STG); if (st0) st0.remove(); },   // (editor.js drops every #gs-ed-… node first)
    // what a page save sends besides the page (wsd.py /__save comp_main): mains changed in Edit main
    saveExtra() {
      if (S.editing && S.editing.x && S.editing.x.isConnected) { try { syncNow(S.editing.x.ownerDocument); } catch (e) {} }   // the component screen's last change
      const cm = Object.assign({}, pend);
      return Object.keys(cm).length ? { comp_main: cm, comp: 2 } : { comp: 2 };
    },
    saved(sentExtra) { if (sentExtra && sentExtra.comp_main && !S.editing) Object.keys(sentExtra.comp_main).forEach((k) => delete pend[k]); },
    // inspector.js reId (a pasted or duplicated copy): its own styles get ids of their own, it is never a second main copy
    fresh(root, edits) {
      [root, ...root.querySelectorAll("[" + OID + "]")].forEach((n) => {
        const o = n.getAttribute && n.getAttribute(OID); if (!o) return;
        const nu = "o-" + rid(); n.setAttribute(OID, nu); n.classList.remove("gse-" + o); n.classList.add("gse-" + nu);
        if (edits && edits[o]) edits[nu] = JSON.parse(JSON.stringify(edits[o]));
      });
      [root, ...root.querySelectorAll("[" + MAIN + "]")].forEach((n) => n.removeAttribute && n.removeAttribute(MAIN));
      root.removeAttribute && root.removeAttribute("data-gs-ed-edmain");
    },
    // old variable switch on the Text / Image / Link sections: the Component card does it now
    target(el, kind) { if (!el) return null; if (kind === "link") return el.tagName === "A" ? el : el.closest("a") || (el.children.length === 1 && el.firstElementChild.tagName === "A" ? el.firstElementChild : null); return el; },
    can(el, kind) { const t = CS.target(el, kind); return !!(t && copyOf(t) && !t.closest("[data-gs-generated]")); },
    btn(el, kind) {
      const t = CS.target(el, kind); if (!t) return "";
      const c = mainCtx(t); if (!c || copyOf(t) !== c.x) return "";
      if (kind === "text" && !texty(t)) return "";
      const p = (c.l.props || []).find((y) => !y.css && y.by !== "layer" && (t.getAttribute(PROP) === y.key || t.getAttribute(OLDVAR) === y.key));
      if (!c.main) return p ? `<span class="cs-pb on" title="A property: change it at the top of the panel">${ICDF}</span>` : "";
      return `<button type="button" class="cs-pb cs-pbl${p ? " on" : ""}" data-cs="pbk" data-t="${kind}" data-k="${p ? esc(p.key) : ""}" title="${p ? "Linked to the property " + esc(p.label) + ": click to rename or remove" : "Link to a property: every copy can change it"}" aria-label="${p ? "Property " + esc(p.label) : "Link to a property"}">${p ? ICDF : ICD}<span>${p ? esc(p.label) : "Property"}</span></button>`;
    },
    pbtn,
    note(el, kind) {
      const t = CS.target(el, kind), x = t && copyOf(t); if (!x || mainSrc(x)) return "";
      const what = { image: "i", link: "l", text: "t" }[kind], c = changes(x).find((y) => y.k === t.getAttribute("data-gs-id"));
      if (!c || !c.ts.includes(what)) return "";
      return `<p class="pg-varnote"><i class="cs-dot"></i> Changed in this copy · <button type="button" class="lk" data-cs="lreset" data-k="${esc(c.k)}">Back to the main's</button></p>`;
    },
    toggle() {},
    ensureKeys, cardEnd, fieldsDlg, addVariant,
    stageClick, stageChrome, stageTops, stageName, isStageRoot, undone, isStage,
  };
  window.CompSync = CS;
  const st = document.createElement("style");
  st.textContent = `#insp .cs-card h4{gap:6px}
#insp .cs-dia{display:inline-grid;place-items:center;width:18px;height:18px;border-radius:5px;color:var(--ink-2)}
#insp .cs-dia.on{background:var(--comp);color:var(--on-comp,#1a1a1a)}
#insp .cs-chip{font-size:11px;font-weight:500;padding:1px 7px;border-radius:100px;background:var(--hover);color:var(--ink-2)}
#insp .cs-more{margin-left:auto}
#insp .cs-note{margin:2px 0 8px;font-size:12px;line-height:1.45;color:var(--ink-2)}
#insp .cs-note.dim{color:var(--ink-3)}
#insp .cs-card .btn.small{width:100%;justify-content:center;margin-top:4px}
#insp .cs-make{display:flex;flex-direction:column;gap:6px;margin:6px 0 8px}
#insp .cs-props,#insp .cs-ch{display:flex;flex-direction:column;gap:4px;margin:4px 0 8px}
#insp .cs-prow,#insp .cs-crow{display:flex;align-items:center;gap:6px;font-size:12px;min-height:24px}
#insp .cs-prow>.cs-pl,#insp .cs-crow>span{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
#insp .cs-vars{display:flex;align-items:center;gap:6px;font-size:12px;margin:4px 0}
#insp .cs-vars>.dim{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
#insp .cs-dot{display:inline-block;width:6px;height:6px;border-radius:50%;background:var(--comp);margin-left:5px;vertical-align:middle;flex:none}
#insp .cs-pr .pc{display:flex;align-items:center;gap:4px}
#insp .cs-pr .pc .nf{flex:1;min-width:0}
#insp .cs-pr .pc .nf input{min-width:0;width:100%}
#insp .cs-img{display:flex;align-items:center;gap:8px;border:1px solid var(--line);background:var(--l1);border-radius:8px;padding:3px 8px 3px 3px;cursor:pointer;color:var(--ink-2);font-size:12px}
#insp .cs-img img{width:32px;height:32px;object-fit:cover;border-radius:6px;background:var(--hover)}
.cs-bar{position:fixed;left:50%;top:64px;transform:translateX(-50%);z-index:60;display:flex;align-items:center;gap:10px;padding:6px 6px 6px 16px;border-radius:100px;background:var(--l2);color:var(--ink);box-shadow:0 4px 16px rgba(0,0,0,.08),0 0 0 1.5px var(--comp);font-size:13px}
.cs-bar .cs-dia{width:10px;height:10px;transform:rotate(45deg);background:var(--comp);border-radius:2px}
.cs-bar b,.cs-bar .cs-sub,.cs-bar .cs-vlab{white-space:nowrap}
.cs-bar .cs-sub{color:var(--ink-3)}
@media (max-width:1100px){.cs-bar .cs-sub{display:none}}
.cs-bar .cs-vlab{display:flex;align-items:center;gap:6px;color:var(--ink-2)}
.cs-bar .btn{border-radius:100px}
.cs-ask{position:fixed;inset:0;z-index:90;display:grid;place-items:center;background:rgba(0,0,0,.18)}
.cs-ask-box{width:min(380px,calc(100% - 32px));background:var(--l2);color:var(--ink);border-radius:16px;padding:20px;box-shadow:0 8px 32px rgba(0,0,0,.08);display:flex;flex-direction:column;gap:10px}
.cs-ask-box p{margin:0 0 4px;color:var(--ink-2);font-size:13px;line-height:1.5}
.cs-ask-box .btn{justify-content:flex-start;text-align:left}
.cs-ask-box .btn span{color:var(--ink-3);font-weight:400;margin-left:4px}
#insp .cs-pb{display:inline-grid;place-items:center;width:0;height:18px;margin-left:0;padding:0;border:0;border-radius:5px;background:none;color:var(--ink-3);cursor:pointer;opacity:0;flex:none;vertical-align:middle;overflow:hidden}
#insp .pr:hover .cs-pb,#insp .mg-cap:hover .cs-pb,#insp h4:hover .cs-pb,#insp .cs-pb:focus-visible,#insp .cs-pb.on{opacity:1;width:18px;margin-left:4px}
#insp .cs-pb:hover{color:var(--ink);background:var(--hover)}
#insp .cs-pb.on{opacity:1;color:var(--comp)}
#insp .cs-pb.vis{opacity:.55;width:18px;margin-left:4px}
#insp .cs-pb.vis:hover,#insp .cs-pb.vis.on{opacity:1}
#insp .cs-pb.cs-pbl{opacity:1;width:auto;max-width:130px;height:20px;margin-left:auto;padding:0 7px;gap:4px;display:inline-flex;align-items:center;border:1px solid var(--line-2);border-radius:100px;font:inherit;font-size:11px;font-weight:500;color:var(--ink-2);white-space:nowrap}
#insp .cs-pb.cs-pbl span{overflow:hidden;text-overflow:ellipsis}
#insp .cs-pb.cs-pbl.on{color:var(--comp);border-color:color-mix(in srgb,var(--comp) 45%,transparent)}
#insp .cs-ph{display:flex;align-items:baseline;gap:8px;margin:10px 0 6px}
#insp .cs-plist{display:flex;flex-direction:column;gap:2px}
#insp .cs-prow{display:flex;align-items:center;gap:8px;width:100%;height:30px;padding:0 6px;border:0;border-radius:8px;background:none;color:var(--ink);font:inherit;font-size:12.5px;text-align:left;cursor:pointer}
#insp .cs-prow:hover{background:var(--hover)}
#insp .cs-prow .cs-pi{color:var(--comp)}
#insp .cs-pn{flex:none;max-width:45%;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
#insp .cs-pt{flex:none;padding:1px 6px;border-radius:100px;background:var(--hover);font-size:11px;color:var(--ink-2)}
#insp .cs-pln{margin-left:auto;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
#insp span.cs-pb{cursor:default}
#insp .cs-pb svg{width:12px;height:12px}
#insp .cs-pi{display:inline-grid;place-items:center;color:var(--comp);vertical-align:-2px}
#insp .cs-pi svg{width:11px;height:11px}
#insp .cs-vars .lk{margin-left:auto}
#insp .cs-sw{position:relative;flex:none;width:22px;height:22px;border-radius:6px;box-shadow:inset 0 0 0 1px var(--line);overflow:hidden;cursor:pointer}
#insp .cs-sw input{position:absolute;inset:0;opacity:0;cursor:pointer;width:100%;height:100%;border:0;padding:0}
#insp .cs-prow .rs,#insp .cs-vars .lk{background:none;border:0;box-shadow:none;color:var(--ink-3);padding:2px 5px;min-width:0;width:auto;height:auto;font-size:12px;cursor:pointer;border-radius:5px}
#insp .cs-prow .rs:hover,#insp .cs-vars .lk:hover{color:var(--ink);background:var(--hover)}
.cs-bar b{font-weight:600}
.cs-bar .cs-ef{display:inline-flex;align-items:center;height:32px;padding:0 14px;border-radius:100px;border:1px solid var(--line-2);background:none;color:var(--ink);font:inherit;font-size:12.5px;font-weight:500;cursor:pointer;white-space:nowrap}
.cs-bar .cs-ef:hover{background:var(--hover)}
#insp .cs-hint{margin-top:6px}
.cs-bar .cs-dd,#insp .cs-dd{display:inline-flex;align-items:center;justify-content:space-between;gap:8px;min-width:120px;height:30px;padding:0 10px;border-radius:8px;border:1px solid var(--line);background:var(--l1);color:var(--ink);font:inherit;font-size:12.5px;cursor:pointer}
#insp .cs-dd{width:100%}
.cs-bar .cs-dd:hover,#insp .cs-dd:hover{border-color:var(--line-2)}
.cs-menu button.on{color:var(--ink);font-weight:600}
.cs-menu hr{border:0;border-top:1px solid var(--line);margin:4px 0}
#insp .cs-ef,.cs-fd .cs-ef{display:flex;align-items:center;justify-content:center;width:100%;height:32px;margin-top:6px;border-radius:8px;border:1px solid var(--line-2);background:none;color:var(--ink);font:inherit;font-size:12.5px;font-weight:500;cursor:pointer}
#insp .cs-ef:hover,.cs-fd .cs-ef:hover{background:var(--hover)}
#insp .cs-btns{display:flex;gap:6px}
#insp .cs-btns .cs-ef{flex:1}
#insp .cs-lk{display:block;margin-top:8px;font-size:12px}
#insp .cs-sum{display:flex;gap:8px;font-size:12px;line-height:1.45;margin:4px 0}
#insp .cs-sum>span:first-child{flex:none;width:58px;color:var(--ink-2)}
#insp .cs-sum .dim{min-width:0;color:var(--ink-3)}
.cs-fd{width:min(560px,calc(100% - 32px))!important;max-height:calc(100vh - 80px);overflow:auto;gap:12px!important}
.cs-fd-h,.cs-fd-f{display:flex;align-items:center;justify-content:space-between;gap:8px}
.cs-fd-add{display:flex;align-items:center;gap:10px;margin:10px 0 2px}
.cs-fd-h b{font-size:15px}
.cs-fd-x{border:0;background:none;color:var(--ink-3);cursor:pointer;font-size:14px;padding:4px}
.cs-fd-g{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1.1fr) auto;gap:8px;align-items:center}
.cs-fd-c{font-size:11px;color:var(--ink-3);text-transform:uppercase;letter-spacing:.04em}
.cs-fd-n i{font-style:normal;color:var(--ink-3);font-size:11px;white-space:nowrap}
.cs-fd .nf{display:flex;align-items:center;gap:6px;min-width:0}
.cs-fd .nf input{min-width:0;width:100%}
.cs-fd-v{display:flex;align-items:center;gap:6px;min-width:0}
.cs-fd-a{display:flex;gap:2px}
.cs-fd .rs{border:0;background:none;color:var(--ink-3);cursor:pointer;padding:4px 6px;border-radius:6px}
.cs-fd .rs:hover{background:var(--hover);color:var(--ink)}
.cs-fd .rs[disabled]{opacity:.3;cursor:default}
.cs-fd-tip,.cs-fd-empty{font-size:12px!important;color:var(--ink-3)!important}
.cs-fd-h2{display:flex;flex-direction:column;gap:2px;margin-top:6px;padding-top:12px;border-top:1px solid var(--line)}
.cs-fd-vs{display:flex;flex-direction:column;gap:6px}
.cs-fd-vr{display:flex;align-items:center;gap:8px;font-size:13px;min-height:30px}
.cs-fd-vr .nf{flex:1}
.cs-fd .cs-sw{position:relative;flex:none;width:22px;height:22px;border-radius:6px;box-shadow:inset 0 0 0 1px var(--line);overflow:hidden;cursor:pointer}
.cs-fd .cs-sw input{position:absolute;inset:0;opacity:0;cursor:pointer;width:100%;height:100%;border:0;padding:0}
.cs-fd .cs-img{display:flex;align-items:center;gap:8px;border:1px solid var(--line);background:var(--l1);border-radius:8px;padding:3px 8px 3px 3px;cursor:pointer;color:var(--ink-2);font-size:12px}
.cs-fd .cs-img img{width:28px;height:28px;object-fit:cover;border-radius:6px}
.cs-fd .cs-pi{display:inline-grid;place-items:center;color:var(--comp);vertical-align:-2px}
.cs-fd-f .cs-ef{width:auto;margin:0;padding:0 14px}
.cs-fd-f .btn,.cs-bar .btn{height:32px;padding:0 18px;border-radius:100px;justify-content:center}
.cs-bar .btn{font-size:12.5px;font-weight:600}
.cs-bar{top:58px}
#insp .pg-varnote{margin:-2px 0 8px;font-size:11.5px;line-height:1.4;color:var(--ink-3)}`;
  document.head.appendChild(st);
})();
