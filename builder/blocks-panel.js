// The Blocks panel (2026-11-07: "a new panel for our pre-built components", named "Blocks"). Opened from the rail; ready
// parts shown as pictures in groups, with a search. Click a block, then click where it goes (the same placing as the bottom
// toolbar, shapes.js) — or drag it straight onto the page. Each block is drawn by its own maker (Form: gsform.js via
// forms-ui.js, Ticker: gsticker.js, Slider: gsslider.js), so what the panel adds is exactly what the AI adds. New blocks: one line in LIST.
(function () {
  const $ = (id) => document.getElementById(id);
  const D = () => window.Draw, E = () => window.Editor;
  const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
  const BP = window.BlocksPanel = {};
  const formsOn = () => !!(window.FormUI && FormUI.on());
  const canvas = () => !!(D() && D().canvas());

  // pictures (2026-11-11 "redesign the thumbs … like a senior UI designer"): 96×64, one quiet language — hairline
  // outlines (.s), soft fills (.f1 .f2, .bgf), text bars (.t .t2), the brand blue (.a) only where it explains the block;
  // moving blocks fade at both edges (mask #bkfade, in DEFS)
  const P = {
  form: `<g class="s"><rect x="26" y="11" width="44" height="8" rx="2"/><rect x="26" y="23" width="44" height="8" rx="2"/><rect x="26" y="35" width="44" height="12" rx="2"/></g>
    <rect x="26" y="51" width="16" height="5" rx="2.5" class="a"/>`,
  form2: `<path d="M38 12h20" class="s"/><circle cx="34" cy="12" r="3.2" class="a"/><circle cx="48" cy="12" r="3.2" class="s bgf"/><circle cx="62" cy="12" r="3.2" class="s bgf"/>
    <g class="s"><rect x="26" y="22" width="44" height="8" rx="2"/><rect x="26" y="34" width="44" height="8" rx="2"/></g>
    <rect x="26" y="49" width="10" height="5" rx="2.5" class="t"/><rect x="56" y="49" width="14" height="5" rx="2.5" class="a"/>`,
  "mq-logos": `<g mask="url(#bkfade)" class="t2"><circle cx="8" cy="32" r="4"/><rect x="15" y="30" width="12" height="4" rx="2"/>
    <rect x="35" y="28" width="8" height="8" rx="2"/><rect x="46" y="30" width="10" height="4" rx="2"/>
    <path d="M64 36l4-8 4 8z"/><rect x="75" y="30" width="12" height="4" rx="2"/><circle cx="96" cy="32" r="4"/></g>`,
  "mq-images": `<g mask="url(#bkfade)"><rect x="-6" y="19" width="26" height="26" rx="3" class="f1"/><rect x="24" y="19" width="26" height="26" rx="3" class="f2"/>
    <rect x="54" y="19" width="26" height="26" rx="3" class="f1"/><rect x="84" y="19" width="26" height="26" rx="3" class="f2"/>
    <path d="M27 41l6-6 4 4 3-3 7 5" class="s"/><circle cx="31" cy="26" r="2" class="t2"/></g>`,
  "mq-cards": `<g mask="url(#bkfade)"><g class="s bgf"><rect x="-8" y="17" width="30" height="30" rx="3"/><rect x="27" y="17" width="30" height="30" rx="3"/><rect x="62" y="17" width="30" height="30" rx="3"/></g>
    <g class="t"><rect x="32" y="23" width="14" height="3" rx="1.5"/><rect x="32" y="30" width="20" height="2.5" rx="1.25"/><rect x="32" y="35" width="16" height="2.5" rx="1.25"/>
    <rect x="67" y="23" width="14" height="3" rx="1.5"/><rect x="67" y="30" width="20" height="2.5" rx="1.25"/><rect x="67" y="35" width="16" height="2.5" rx="1.25"/>
    <rect x="-3" y="30" width="20" height="2.5" rx="1.25"/></g></g>`,
  "mq-words": `<g mask="url(#bkfade)"><g class="t2"><rect x="-4" y="30" width="22" height="4" rx="2"/><rect x="28" y="30" width="16" height="4" rx="2"/><rect x="54" y="30" width="24" height="4" rx="2"/><rect x="88" y="30" width="18" height="4" rx="2"/></g>
    <g class="a"><circle cx="23" cy="32" r="1.4"/><circle cx="49" cy="32" r="1.4"/><circle cx="83" cy="32" r="1.4"/></g></g>`,
  ticker: `<g mask="url(#bkfade)"><path d="M-4 41 L100 25 L100 37 L-4 53 Z" class="f1"/>
    <g class="t2" transform="rotate(-8.7 48 39)"><rect x="2" y="37" width="18" height="4" rx="2"/><rect x="30" y="37" width="14" height="4" rx="2"/><rect x="54" y="37" width="20" height="4" rx="2"/><rect x="84" y="37" width="16" height="4" rx="2"/></g>
    <g class="a" transform="rotate(-8.7 48 39)"><circle cx="25" cy="39" r="1.4"/><circle cx="49" cy="39" r="1.4"/><circle cx="79" cy="39" r="1.4"/></g></g>`,
  "sl-images": `<g mask="url(#bkfade)"><rect x="-10" y="14" width="24" height="28" rx="3" class="f1"/><rect x="82" y="14" width="24" height="28" rx="3" class="f1"/></g>
    <rect x="20" y="10" width="56" height="36" rx="3" class="f2"/><path d="M26 40l12-11 8 7 6-5 18 9" class="s"/><circle cx="33" cy="20" r="2.5" class="t2"/>
    <rect x="42" y="52" width="6" height="2.4" rx="1.2" class="a"/><g class="t"><circle cx="52" cy="53.2" r="1.2"/><circle cx="56" cy="53.2" r="1.2"/></g>`,
  "sl-cards": `<g class="s bgf"><rect x="10" y="12" width="23" height="30" rx="3"/><rect x="37" y="12" width="23" height="30" rx="3"/><rect x="64" y="12" width="23" height="30" rx="3"/></g>
    <g class="f2"><rect x="13" y="15" width="17" height="11" rx="2"/><rect x="40" y="15" width="17" height="11" rx="2"/><rect x="67" y="15" width="17" height="11" rx="2"/></g>
    <g class="t"><rect x="13" y="30" width="13" height="2.5" rx="1.25"/><rect x="40" y="30" width="13" height="2.5" rx="1.25"/><rect x="67" y="30" width="13" height="2.5" rx="1.25"/>
    <rect x="13" y="35" width="9" height="2.5" rx="1.25"/><rect x="40" y="35" width="9" height="2.5" rx="1.25"/><rect x="67" y="35" width="9" height="2.5" rx="1.25"/></g>
    <g class="s"><circle cx="42" cy="52" r="4"/><circle cx="54" cy="52" r="4"/><path d="M42.8 50.2L41 52l1.8 1.8M53.2 50.2L55 52l-1.8 1.8"/></g>`,
  "sl-reviews": `<g class="s bgf"><rect x="12" y="12" width="34" height="32" rx="3"/><rect x="50" y="12" width="34" height="32" rx="3"/></g>
    <g class="a"><path d="M17 20.5c0-1.6 1-2.6 2.6-2.9l.4 1c-.8.3-1.2.8-1.2 1.4h1.4v2.8H17z"/><path d="M55 20.5c0-1.6 1-2.6 2.6-2.9l.4 1c-.8.3-1.2.8-1.2 1.4h1.4v2.8H55z"/></g>
    <g class="t"><rect x="17" y="27" width="24" height="2.5" rx="1.25"/><rect x="17" y="32" width="18" height="2.5" rx="1.25"/><rect x="55" y="27" width="24" height="2.5" rx="1.25"/><rect x="55" y="32" width="18" height="2.5" rx="1.25"/></g>
    <g class="t2"><circle cx="19" cy="39.5" r="2"/><circle cx="57" cy="39.5" r="2"/></g>
    <rect x="42" y="51" width="6" height="2.4" rx="1.2" class="a"/><circle cx="52" cy="52.2" r="1.2" class="t"/>`,
  "sl-hero": `<rect x="10" y="9" width="76" height="46" rx="3" class="f1"/>
    <rect x="22" y="22" width="30" height="5" rx="2.5" class="t2"/><rect x="22" y="31" width="22" height="3" rx="1.5" class="t"/><rect x="22" y="40" width="14" height="5" rx="2.5" class="a"/>
    <g class="s"><path d="M16 30l-2.5 2.5L16 35"/><path d="M80 30l2.5 2.5L80 35"/></g>
    <rect x="44" y="50" width="6" height="2" rx="1" class="t2"/><g class="t"><circle cx="54" cy="51" r="1"/><circle cx="58" cy="51" r="1"/></g>`,
  faq: `<g class="t2"><rect x="22" y="12" width="30" height="3.5" rx="1.75"/><rect x="22" y="35" width="26" height="3.5" rx="1.75"/><rect x="22" y="47" width="32" height="3.5" rx="1.75"/></g>
    <g class="t"><rect x="22" y="19" width="44" height="2.5" rx="1.25"/><rect x="22" y="24" width="34" height="2.5" rx="1.25"/></g>
    <g class="s"><path d="M24 30.5h50M24 42.5h50"/><path d="M70 13.75h5"/><path d="M70 36.75h5M72.5 34.25v5M70 48.75h5M72.5 46.25v5"/></g>`,
  faq2: `<g class="s bgf"><rect x="12" y="13" width="34" height="11" rx="2.5"/><rect x="50" y="13" width="34" height="11" rx="2.5"/><rect x="12" y="27" width="34" height="11" rx="2.5"/><rect x="50" y="27" width="34" height="11" rx="2.5"/><rect x="12" y="41" width="34" height="11" rx="2.5"/><rect x="50" y="41" width="34" height="11" rx="2.5"/></g>
    <g class="t2"><rect x="16" y="17" width="16" height="3" rx="1.5"/><rect x="54" y="17" width="14" height="3" rx="1.5"/><rect x="16" y="31" width="13" height="3" rx="1.5"/><rect x="54" y="31" width="17" height="3" rx="1.5"/><rect x="16" y="45" width="15" height="3" rx="1.5"/><rect x="54" y="45" width="12" height="3" rx="1.5"/></g>
    <g class="s"><path d="M39 18.5h4M41 16.5v4M77 18.5h4M79 16.5v4M39 32.5h4M41 30.5v4M77 32.5h4M79 30.5v4M39 46.5h4M41 44.5v4M77 46.5h4M79 44.5v4"/></g>`,
  video: `<rect x="18" y="12" width="60" height="40" rx="3" class="f2"/><circle cx="48" cy="32" r="8" class="a"/><path d="M45.8 28.4v7.2l5.8-3.6z" class="w"/>
    <rect x="24" y="46" width="48" height="1.5" rx=".75" class="t"/><rect x="24" y="46" width="18" height="1.5" rx=".75" class="t2"/>`,
  "pop-video": `<rect x="6" y="6" width="84" height="52" rx="3" class="f1"/><rect x="22" y="15" width="52" height="34" rx="3" class="f2 sh"/>
    <circle cx="48" cy="32" r="6.5" class="a"/><path d="M46.2 29.1v5.8l4.7-2.9z" class="w"/><path d="M78 10l4 4M82 10l-4 4" class="s"/>`,
  pop: `<rect x="6" y="6" width="84" height="52" rx="3" class="f1"/><rect x="28" y="14" width="40" height="36" rx="3" class="s bgf sh"/>
    <rect x="34" y="21" width="20" height="3.5" rx="1.75" class="t2"/><rect x="34" y="28" width="28" height="2.5" rx="1.25" class="t"/><rect x="34" y="33" width="22" height="2.5" rx="1.25" class="t"/>
    <rect x="34" y="40" width="14" height="5" rx="2.5" class="a"/><path d="M61 19.5l3 3M64 19.5l-3 3" class="s"/>`,
  cookies: `<rect x="10" y="8" width="76" height="48" rx="3" class="s"/><rect x="16" y="14" width="30" height="3.5" rx="1.75" class="t"/><rect x="16" y="21" width="44" height="2.5" rx="1.25" class="t"/>
    <rect x="14" y="38" width="68" height="14" rx="3" class="s bgf sh"/><rect x="18" y="42" width="24" height="2.5" rx="1.25" class="t"/><rect x="18" y="46.5" width="16" height="2.5" rx="1.25" class="t"/>
    <rect x="52" y="42.5" width="12" height="5" rx="2.5" class="s"/><rect x="66" y="42.5" width="12" height="5" rx="2.5" class="a"/>`,
  booking: `<rect x="20" y="10" width="56" height="44" rx="4" class="s bgf"/><path d="M20 20h56" class="s"/><path d="M32 7v6M64 7v6" class="s"/>
    <g class="t"><rect x="27" y="26" width="8" height="6" rx="1.5"/><rect x="39" y="26" width="8" height="6" rx="1.5"/><rect x="63" y="26" width="8" height="6" rx="1.5"/><rect x="27" y="36" width="8" height="6" rx="1.5"/><rect x="39" y="36" width="8" height="6" rx="1.5"/><rect x="51" y="36" width="8" height="6" rx="1.5"/></g>
    <rect x="51" y="26" width="8" height="6" rx="1.5" class="a"/><rect x="27" y="46" width="44" height="4" rx="2" class="t2"/>`,
  embed: `<rect x="16" y="11" width="64" height="42" rx="3" class="s bgf"/><path d="M16 19h64" class="s"/><g class="t2"><circle cx="21" cy="15" r="1.2"/><circle cx="25" cy="15" r="1.2"/><circle cx="29" cy="15" r="1.2"/></g>
    <path d="M40 28l-6 6 6 6M56 28l6 6-6 6" class="a-s"/><path d="M51 26l-6 16" class="s"/>`,
  section: `<rect x="12" y="10" width="72" height="9" rx="2" class="f1"/><rect x="12" y="23" width="72" height="18" rx="2" class="s dash"/><rect x="12" y="45" width="72" height="9" rx="2" class="f1"/>
    <path d="M48 28.5v7M44.5 32h7" class="a-s"/>`,
  div: `<rect x="24" y="14" width="48" height="36" rx="4" class="s bgf"/><rect x="31" y="21" width="34" height="9" rx="2" class="f1"/><rect x="31" y="34" width="34" height="9" rx="2" class="f1"/>`,
  text: `<text x="48" y="40" text-anchor="middle" class="tt">Aa</text><path d="M37 46h22" class="a-s"/>`,
  image: `<rect x="24" y="14" width="48" height="36" rx="3" class="f2"/><path d="M28 46l13-12 9 8 7-6 11 10" class="s"/><circle cx="36" cy="24" r="3" class="t2"/>`,
  rect: `<rect x="30" y="16" width="36" height="32" rx="3" class="f2 s"/>`,
  circle: `<circle cx="48" cy="32" r="16" class="f2 s"/>`,
  line: `<path d="M30 44L66 20" class="s thick"/><circle cx="30" cy="44" r="2" class="a"/><circle cx="66" cy="20" r="2" class="a"/>`,
  "cms-cards": `<g class="s bgf"><rect x="12" y="12" width="22" height="40" rx="3"/><rect x="37" y="12" width="22" height="40" rx="3"/><rect x="62" y="12" width="22" height="40" rx="3"/></g>
    <g class="f2"><rect x="15" y="15" width="16" height="12" rx="2"/><rect x="40" y="15" width="16" height="12" rx="2"/><rect x="65" y="15" width="16" height="12" rx="2"/></g>
    <g class="a"><rect x="15" y="31" width="9" height="3" rx="1.5"/><rect x="40" y="31" width="9" height="3" rx="1.5"/><rect x="65" y="31" width="9" height="3" rx="1.5"/></g>
    <g class="t"><rect x="15" y="38" width="15" height="2.5" rx="1.25"/><rect x="40" y="38" width="15" height="2.5" rx="1.25"/><rect x="65" y="38" width="15" height="2.5" rx="1.25"/>
    <rect x="15" y="43" width="11" height="2.5" rx="1.25"/><rect x="40" y="43" width="11" height="2.5" rx="1.25"/><rect x="65" y="43" width="11" height="2.5" rx="1.25"/></g>`,
  "cms-list": `<g class="s bgf"><rect x="14" y="10" width="68" height="13" rx="3"/><rect x="14" y="26" width="68" height="13" rx="3"/><rect x="14" y="42" width="68" height="13" rx="3"/></g>
    <g class="f2"><rect x="17" y="12.5" width="14" height="8" rx="1.5"/><rect x="17" y="28.5" width="14" height="8" rx="1.5"/><rect x="17" y="44.5" width="14" height="8" rx="1.5"/></g>
    <g class="t"><rect x="35" y="14" width="26" height="2.5" rx="1.25"/><rect x="35" y="30" width="26" height="2.5" rx="1.25"/><rect x="35" y="46" width="26" height="2.5" rx="1.25"/></g>
    <g class="a"><rect x="35" y="18.5" width="9" height="2.5" rx="1.25"/><rect x="35" y="34.5" width="9" height="2.5" rx="1.25"/><rect x="35" y="50.5" width="9" height="2.5" rx="1.25"/></g>`,
  magic: `<path d="M48 17l2.7 7.6a2 2 0 001.3 1.3l7.6 2.7-7.6 2.7a2 2 0 00-1.3 1.3L48 40.2l-2.7-7.6a2 2 0 00-1.3-1.3l-7.6-2.7 7.6-2.7a2 2 0 001.3-1.3z" class="a"/><path d="M62 40.5l.9 2.4 2.4.9-2.4.9-.9 2.4-.9-2.4-2.4-.9 2.4-.9z" class="a" opacity=".55"/>`,
};
  const DEFS = `<defs><linearGradient id="bkfadeg" x1="0" x2="1"><stop offset="0" stop-color="#fff" stop-opacity="0"/><stop offset=".22" stop-color="#fff"/><stop offset=".78" stop-color="#fff"/><stop offset="1" stop-color="#fff" stop-opacity="0"/></linearGradient><mask id="bkfade" maskUnits="userSpaceOnUse" x="0" y="0" width="96" height="64"><rect width="96" height="64" fill="url(#bkfadeg)"/></mask></defs>`;

  // [kind, name, words to search, who may add it]
  const LIST = [
    // Basics first (tester UX-01 2026-11-18: the most-used group sat at the bottom)
    ["Basics", [["section", "Section", "section band area block empty new", "canvas"], ["div", "Div", "div box container frame group stack wrapper", "canvas"], ["text", "Text", "text words heading paragraph", "canvas"], ["image", "Image", "image picture photo", "canvas"], ["rect", "Rectangle", "rectangle box shape square", "canvas"],
                ["circle", "Ellipse", "ellipse circle round shape", "canvas"], ["line", "Line", "line divider rule", "canvas"], ["magic", "Ask AI", "ask ai spark anything custom describe build", "canvas"]]],
    ["Forms", [["form", "Contact form", "contact form email message enquiry", "ready"], ["form2", "Multi-step form", "multi step steps wizard quote booking onboarding quiz form", "ready"]]],
    ["Tickers", [["mq-logos", "Logo ticker", "logo logos clients brands ticker marquee strip scrolling", "ready"], ["mq-images", "Picture ticker", "picture image photo gallery ticker marquee scrolling", "ready"],
                 ["mq-cards", "Card ticker", "card cards review reviews testimonial quote ticker marquee scrolling", "ready"], ["mq-words", "Word ticker", "words text ticker marquee scrolling band", "ready"],
                 ["ticker", "Curved ticker", "curved arc words ticker marquee band", "ready"]]],
    ["Sliders", [["sl-images", "Picture slider", "picture image photo gallery slider carousel slideshow swipe", "ready"], ["sl-cards", "Card slider", "card cards feature services slider carousel", "ready"],
                 ["sl-reviews", "Review slider", "review reviews testimonial testimonials quote slider carousel", "ready"], ["sl-hero", "Hero slider", "hero banner big slideshow slider carousel header top", "ready"]]],
    // CMS (QA report 2026-11-14: "no collection list in Blocks, so CMS content can't be added to a page directly")
    ["CMS", [["cms-cards", "Collection cards", "cms collection list blog posts items dynamic cards grid team products news", "cms"],
             ["cms-list", "Collection list", "cms collection list blog posts items dynamic rows list news events jobs", "cms"]]],
    ["Content", [["faq", "FAQ", "faq faqs questions answers accordion help support collapse expand", "ready"], ["faq2", "FAQ in two columns", "faq faqs questions answers accordion two columns grid cards", "ready"]]],
    ["Media", [["video", "Video", "video youtube vimeo mp4 clip film movie embed player upload", "ready"], ["pop-video", "Video popup", "video popup lightbox modal overlay youtube vimeo play watch", "ready"],
               ["pop", "Popup", "popup pop up modal overlay lightbox dialog offer newsletter announcement", "ready"],
               ["booking", "Booking calendar", "booking calendar book call appointment schedule meeting demo calendly cal.com cal time slot reservation", "ready"],
               ["embed", "Embed code", "embed code html css javascript js script widget custom animation iframe snippet map demo", "embed"]]],
    ["Whole site", [["cookies", "Cookie banner", "cookie cookies gdpr consent privacy banner popup notice law", "site"]]],
  ];
  const allowed = (who) => who === "embed" ? formsOn() && !!(window.EmbedUI && EmbedUI.on()) : who === "cms" ? !!(E() && E().cmsOn && E().cmsOn()) : who === "ready" || who === "site" ? formsOn() : canvas();
  const SITE = { cookies: "cookies" };            // whole-site blocks: not placed on a page, they open their part of Site settings
  const openSite = (k) => { if (window.Editor && Editor.openSettings) Editor.openSettings(SITE[k]); };
  // add-ons (gsaddons) add their own tab beside Blocks: BP.register({id, label, any(), draw(box)}) — the core names none
  BP.tabs = []; let tab = "blocks";
  try { tab = sessionStorage.getItem("gsBlocksTab") || "blocks"; } catch (e) {}
  BP.register = (t) => { if (t && t.id && !BP.tabs.some((x) => x.id === t.id)) { BP.tabs.push(t); BP.syncRail(); BP.refresh(); } };
  BP.tab = () => tab;
  BP.show = (id) => { tab = id; try { sessionStorage.setItem("gsBlocksTab", id); } catch (e) {} if (window.showPagesPanel) showPagesPanel("blocks"); BP.refresh(); };
  const tabsOn = () => BP.tabs.filter((t) => !t.any || t.any());
  BP.any = () => LIST.some(([, xs]) => xs.some((x) => allowed(x[3]))) || tabsOn().length > 0;
  BP.syncRail = () => { const b = $("tBlocks"); if (b) b.hidden = !BP.any(); };

  let q = "";
  BP.draw = (box) => {
    box = box || $("blocklist"); if (!box) return;
    const tbs = tabsOn(), on = tbs.find((t) => t.id === tab);
    const seg = tbs.length ? `<div class="bk-seg" role="tablist">${[{ id: "blocks", label: "Blocks" }, ...tbs].map((t) =>
      `<button type="button" role="tab" data-bktab="${esc(t.id)}" aria-selected="${(on ? on.id : "blocks") === t.id}" class="${(on ? on.id : "blocks") === t.id ? "on" : ""}">${esc(t.label)}</button>`).join("")}</div>` : "";
    const wireSeg = () => box.querySelectorAll("[data-bktab]").forEach((b) => b.onclick = () => { tab = b.dataset.bktab; try { sessionStorage.setItem("gsBlocksTab", tab); } catch (e) {} BP.draw(box); });
    if (on) {
      box.innerHTML = `<div class="bk-h"><b>Blocks</b><span>${esc(on.sub || "Click to add, or drag onto the page")}</span></div>${seg}<div class="bk-tab"></div>`;
      wireSeg(); try { on.draw(box.querySelector(".bk-tab")); } catch (e) { console.error(e); }
      return;
    }
    const words = q.trim().toLowerCase().split(/\s+/).filter(Boolean);
    const groups = LIST.map(([g, xs]) => [g, xs.filter((x) => allowed(x[3]) && words.every((w) => (x[1] + " " + x[2]).toLowerCase().includes(w)))]).filter(([, xs]) => xs.length);
    const keep = box.querySelector(".bk-search input"), had = keep && document.activeElement === keep;
    box.innerHTML = `<div class="bk-h"><b>Blocks</b><span>Drag onto the page, or click to place</span></div>${seg}
      <label class="nf bk-search"><svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" aria-hidden="true"><circle cx="11" cy="11" r="6.5"/><path d="M16 16l4 4"/></svg><input type="search" placeholder="Search blocks" value="${esc(q)}" spellcheck="false" autocomplete="off" aria-label="Search blocks"></label>
      ${groups.length ? groups.map(([g, xs]) => `<div class="bk-g"><h5>${g}</h5><div class="bk-grid">${xs.map(([k, n]) =>
        `<button type="button" class="bk-t${D() && D().tool() === k ? " on" : ""}" data-blk="${k}" title="${esc(n)}: ${SITE[k] ? "shown on every page. Click to set it up" : "drag it onto the page, or click and then click where it goes"}"><svg viewBox="0 0 96 64" aria-hidden="true">${DEFS}${P[k] || ""}</svg><span>${esc(n)}</span></button>`).join("")}</div></div>`).join("")
        : `<p class="bk-none">No blocks match “${esc(q)}”.</p>`}`;
    const si = box.querySelector(".bk-search input");
    si.oninput = () => { q = si.value; BP.draw(box); };
    si.onkeydown = (e) => { if (e.key === "Escape" && q) { e.stopPropagation(); q = ""; BP.draw(box); } };
    if (had) { si.focus(); si.setSelectionRange(si.value.length, si.value.length); }
    box.querySelectorAll("[data-blk]").forEach(wire); wireSeg();
  };
  BP.refresh = () => { const b = $("blocklist"); if (b && !b.hidden) BP.draw(b); };

  // ---------- click to place, or drag onto the page ----------
  let drag = null;
  function wire(b) {
    b.onpointerdown = (e) => {
      if (e.button !== 0) return;
      drag = { k: b.dataset.blk, b, x: e.clientX, y: e.clientY, on: false, id: e.pointerId };
      try { b.setPointerCapture(e.pointerId); } catch (x) {}
    };
    b.onpointermove = (e) => {
      if (!drag || drag.b !== b) return;
      if (!drag.on && Math.hypot(e.clientX - drag.x, e.clientY - drag.y) < 6) return;
      if (SITE[drag.k]) return;                                        // a whole-site block isn't dragged anywhere
      if (!drag.on) start(b);
      move(e.clientX, e.clientY);
    };
    b.onpointerup = (e) => { if (drag && drag.b === b) finish(e.clientX, e.clientY); };
    b.onpointercancel = () => end();
    b.onclick = (e) => e.preventDefault();
  }
  // the drag ends where the mouse is let go. The button normally keeps the mouse (pointer capture), but the browser can
  // drop it mid-drag; the page then gets the mouse-up instead, and the "Drop to add" box stayed stuck on the screen
  // (a customer 2026-11-10, dragging Video): the page's mouse-up and mouse-move drive the drag too
  function finish(x, y) {
    if (!drag) return;
    { const d0 = drag; end();
      if (SITE[d0.k]) return openSite(d0.k);
      if (!d0.on) {                                                     // a click: the tool is on, click on the page to place
        if (!D()) return; D().pick(d0.k); BP.refresh();
        if (D().tool() === d0.k && E() && E().soloPick) E().soloPick(true);   // small screens: the floating panel tucks away so the page is free
        return;
      }
      if (!D() || !D().dropAt(d0.k, x, y)) { if (!D() || !D().pageAt(x, y)) say("Drop it on the page."); } }
  }
  const frame = () => { const d = E() && E().getDoc && E().getDoc(); return d && d.defaultView && d.defaultView.frameElement; };
  const outer = (e) => {                    // a mouse position inside the page → the builder window's (the page can be zoomed)
    const f = frame(); if (!f) return [e.clientX, e.clientY];
    const r = f.getBoundingClientRect(), s = f.clientWidth ? r.width / f.clientWidth : 1;
    return [r.left + (e.clientX * s) + (f.clientLeft || 0), r.top + (e.clientY * s) + (f.clientTop || 0)];
  };
  const winUp = (e) => { if (drag && drag.on) finish(e.clientX, e.clientY); };
  const winMove = (e) => { if (drag && drag.on) move(e.clientX, e.clientY); };
  const pageUp = (e) => { if (drag && drag.on) { const [x, y] = outer(e); finish(x, y); } };
  const pageMove = (e) => { if (drag && drag.on) { const [x, y] = outer(e); move(x, y); } };
  const pageWin = () => { const f = frame(); try { return f && f.contentWindow; } catch (x) { return null; } };
  const say = (m) => { if (window.toast) toast(m); };
  function start(b) {
    drag.on = true;
    const g = document.createElement("div"); g.className = "bk-ghost"; g.innerHTML = b.innerHTML + '<em class="bk-gn"></em>';
    document.body.appendChild(g); drag.g = g; document.body.classList.add("bk-dragging");
    addEventListener("keydown", esc0, true); addEventListener("pointerup", winUp, true); addEventListener("pointermove", winMove, true);
    const w = pageWin(); if (w) { drag.w = w; w.addEventListener("pointerup", pageUp, true); w.addEventListener("pointermove", pageMove, true); }
  }
  const esc0 = (e) => { if (e.key === "Escape" && drag) { e.preventDefault(); e.stopPropagation(); end(); } };
  function mark(el) {
    const d = E() && E().getDoc && E().getDoc(); if (!d) return;
    d.querySelectorAll("[data-gs-ed-drop]").forEach((x) => x !== el && x.removeAttribute("data-gs-ed-drop"));
    if (el) el.setAttribute("data-gs-ed-drop", "");
    if (!d.getElementById("gs-ed-dropcss")) { const s = d.createElement("style"); s.id = "gs-ed-dropcss"; s.textContent = "[data-gs-ed-drop]{outline:2px dashed #3b82f6!important;outline-offset:-2px!important;background-color:rgba(59,130,246,.06)!important}"; d.head.appendChild(s); }
  }
  function move(x, y) {
    const g = drag.g; g.style.left = x + 12 + "px"; g.style.top = y + 12 + "px";
    const p = D() && D().pageAt(x, y), bad = p ? D().why(p.t, drag.k) : "Drop it on the page";
    const sec = p && !bad && E().sectionOf ? E().sectionOf(p.t) : null;
    mark(sec || null);
    g.classList.toggle("bad", !!bad && !!p); g.classList.toggle("off", !p);
    g.querySelector(".bk-gn").textContent = !p ? "" : bad ? "Not here" : "Drop to add";
  }
  function end() {
    if (drag && drag.g) drag.g.remove();
    if (drag) { try { drag.b.releasePointerCapture(drag.id); } catch (x) {} }
    if (drag && drag.w) { try { drag.w.removeEventListener("pointerup", pageUp, true); drag.w.removeEventListener("pointermove", pageMove, true); } catch (x) {} }
    drag = null; document.body.classList.remove("bk-dragging"); removeEventListener("keydown", esc0, true);
    removeEventListener("pointerup", winUp, true); removeEventListener("pointermove", winMove, true); mark(null);
  }

  // the rail button
  const tb = $("tBlocks");
  if (tb) tb.onclick = () => window.showPagesPanel && showPagesPanel("blocks");
})();
