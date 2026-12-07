// Ready blocks for the Bilvo MCP (gsdom.py): the same makers the Blocks panel uses (gsform, gsticker, gsslider, gsfaq,
// gsvideo, gspopup, gsblocks, gsbooking, gsfilter), so a block an outside AI app adds is exactly the builder's.
//   stdin {op:"html", type, cfg}  → {html}          stdin {op:"head", types:[…], page}  → {page}  (styles + scripts once)
const D = __dirname, req = (n) => require(D + "/" + n);
const MAKERS = { form: "gsform.js", ticker: "gsticker.js", slider: "gsslider.js", faq: "gsfaq.js", video: "gsvideo.js", popup: "gspopup.js", smart: "gsblocks.js", switch: "gsswitch.js", embed: "gsembed.js", booking: "gsbooking.js", filters: "gsfilter.js" };
const KIND = (t) => t === "form" || t === "form2" ? "form" : t.startsWith("mq-") ? "ticker" : t.startsWith("sl-") ? "slider" : t === "faq" || t === "faq2" ? "faq"
  : t === "video" ? "video" : t === "pop" || t === "pop-video" ? "popup" : t === "ticker" ? "smart" : t === "switch" || t === "tabs" ? "switch" : t === "embed" ? "embed" : t === "booking" ? "booking" : t === "filters" ? "filters" : null;
const STEPS = [{ title: "About you", fields: [{ label: "Name", name: "name", type: "text", required: true }, { label: "Email", name: "email", type: "email", required: true }] },
  { title: "Your message", fields: [{ label: "Message", name: "message", type: "textarea", required: true }] }];
let inp = ""; process.stdin.on("data", (c) => (inp += c)); process.stdin.on("end", () => {
  try {
    const a = JSON.parse(inp), out = {};
    if (a.op === "html") {
      const k = KIND(String(a.type || "")); if (!k) throw new Error("Unknown block type " + a.type);
      const M = req(MAKERS[k]); let cfg = Object.assign({}, a.cfg || {});
      const preset = a.type.includes("-") ? a.type.split("-").slice(1).join("-") : a.type === "faq2" ? "faq2" : a.type === "faq" ? "faq" : a.type === "pop" ? "message" : null;
      if (k === "popup" && a.type === "pop-video") cfg = Object.assign({}, M.PRESETS.video || {}, cfg);
      else if (preset && M.PRESETS && M.PRESETS[preset]) cfg = Object.assign({}, M.PRESETS[preset], cfg);
      if (a.type === "form2" && !cfg.steps) cfg = Object.assign({ name: "Multi-step form", steps: STEPS }, cfg);
      if (k === "video" && cfg.url && !M.parse(cfg.url)) throw new Error("Use a YouTube or Vimeo link, or a videos/….mp4 file of the site.");
      if (k === "booking" && cfg.url && !M.parse(cfg.url)) throw new Error("Use a Cal.com or Calendly booking link, like https://cal.com/name/15min.");
      out.html = k === "switch" ? M.html(a.type, cfg) : k === "smart" ? M.ticker.html(cfg) : k === "popup" ? M.html(cfg, req("gsvideo.js")) : M.html(cfg);
    } else if (a.op === "head") {
      let page = String(a.page || "");
      for (const k of new Set((a.types || []).map(KIND).filter(Boolean))) {
        if (k === "smart") continue;
        const M = req(MAKERS[k]); page = k === "form" ? M.withCss(page) : M.withHead(page);
        if (k === "popup") page = req("gsvideo.js").withHead(page);
      }
      out.page = page;
    } else throw new Error("op?");
    process.stdout.write(JSON.stringify(out));
  } catch (e) { process.stdout.write(JSON.stringify({ error: String(e.message || e) })); }
});
