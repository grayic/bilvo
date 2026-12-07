// Settings (#/settings/<page>): account, plan & usage, billing and every connection, one page per menu item (2026-11-10:
// "each settings menu have their own page, not a single scroll page"; before that it was one long page, 2026-10-22: the
// bilvo.io account page goes away). Plan and receipts come from the store through /api/settings; connecting an
// AI tool or Unsplash happens in a site's chat (they need the workspace), so those buttons open the site and start it there.
(function () {
  const ST = window.Settings = { d: null, at: 0, busy: false };
  const IC = {
    // real brand logos (2026-10-28): Simple Icons (CC0) and LobeHub icons (MIT); one-colour ones follow the text colour
    claude: `<svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><path d="M4.709 15.955l4.72-2.647.08-.23-.08-.128H9.2l-.79-.048-2.698-.073-2.339-.097-2.266-.122-.571-.121L0 11.784l.055-.352.48-.321.686.06 1.52.103 2.278.158 1.652.097 2.449.255h.389l.055-.157-.134-.098-.103-.097-2.358-1.596-2.552-1.688-1.336-.972-.724-.491-.364-.462-.158-1.008.656-.722.881.06.225.061.893.686 1.908 1.476 2.491 1.833.365.304.145-.103.019-.073-.164-.274-1.355-2.446-1.446-2.49-.644-1.032-.17-.619a2.97 2.97 0 01-.104-.729L6.283.134 6.696 0l.996.134.42.364.62 1.414 1.002 2.229 1.555 3.03.456.898.243.832.091.255h.158V9.01l.128-1.706.237-2.095.23-2.695.08-.76.376-.91.747-.492.584.28.48.685-.067.444-.286 1.851-.559 2.903-.364 1.942h.212l.243-.242.985-1.306 1.652-2.064.73-.82.85-.904.547-.431h1.033l.76 1.129-.34 1.166-1.064 1.347-.881 1.142-1.264 1.7-.79 1.36.073.11.188-.02 2.856-.606 1.543-.28 1.841-.315.833.388.091.395-.328.807-1.969.486-2.309.462-3.439.813-.042.03.049.061 1.549.146.662.036h1.622l3.02.225.79.522.474.638-.079.485-1.215.62-1.64-.389-3.829-.91-1.312-.329h-.182v.11l1.093 1.068 2.006 1.81 2.509 2.33.127.578-.322.455-.34-.049-2.205-1.657-.851-.747-1.926-1.62h-.128v.17l.444.649 2.345 3.521.122 1.08-.17.353-.608.213-.668-.122-1.374-1.925-1.415-2.167-1.143-1.943-.14.08-.674 7.254-.316.37-.729.28-.607-.461-.322-.747.322-1.476.389-1.924.315-1.53.286-1.9.17-.632-.012-.042-.14.018-1.434 1.967-2.18 2.945-1.726 1.845-.414.164-.717-.37.067-.662.401-.589 2.388-3.036 1.44-1.882.93-1.086-.006-.158h-.055L4.132 18.56l-1.13.146-.487-.456.061-.746.231-.243 1.908-1.312-.006.006z" fill="#D97757" fill-rule="nonzero"></path></svg>`,
    codex: `<svg viewBox="0 0 24 24" width="18" height="18" fill="currentColor" aria-hidden="true"><path d="M22.2819 9.8211a5.9847 5.9847 0 0 0-.5157-4.9108 6.0462 6.0462 0 0 0-6.5098-2.9A6.0651 6.0651 0 0 0 4.9807 4.1818a5.9847 5.9847 0 0 0-3.9977 2.9 6.0462 6.0462 0 0 0 .7427 7.0966 5.98 5.98 0 0 0 .511 4.9107 6.051 6.051 0 0 0 6.5146 2.9001A5.9847 5.9847 0 0 0 13.2599 24a6.0557 6.0557 0 0 0 5.7718-4.2058 5.9894 5.9894 0 0 0 3.9977-2.9001 6.0557 6.0557 0 0 0-.7475-7.0729zm-9.022 12.6081a4.4755 4.4755 0 0 1-2.8764-1.0408l.1419-.0804 4.7783-2.7582a.7948.7948 0 0 0 .3927-.6813v-6.7369l2.02 1.1686a.071.071 0 0 1 .038.052v5.5826a4.504 4.504 0 0 1-4.4945 4.4944zm-9.6607-4.1254a4.4708 4.4708 0 0 1-.5346-3.0137l.142.0852 4.783 2.7582a.7712.7712 0 0 0 .7806 0l5.8428-3.3685v2.3324a.0804.0804 0 0 1-.0332.0615L9.74 19.9502a4.4992 4.4992 0 0 1-6.1408-1.6464zM2.3408 7.8956a4.485 4.485 0 0 1 2.3655-1.9728V11.6a.7664.7664 0 0 0 .3879.6765l5.8144 3.3543-2.0201 1.1685a.0757.0757 0 0 1-.071 0l-4.8303-2.7865A4.504 4.504 0 0 1 2.3408 7.872zm16.5963 3.8558L13.1038 8.364 15.1192 7.2a.0757.0757 0 0 1 .071 0l4.8303 2.7913a4.4944 4.4944 0 0 1-.6765 8.1042v-5.6772a.79.79 0 0 0-.407-.667zm2.0107-3.0231l-.142-.0852-4.7735-2.7818a.7759.7759 0 0 0-.7854 0L9.409 9.2297V6.8974a.0662.0662 0 0 1 .0284-.0615l4.8303-2.7866a4.4992 4.4992 0 0 1 6.6802 4.66zM8.3065 12.863l-2.02-1.1638a.0804.0804 0 0 1-.038-.0567V6.0742a4.4992 4.4992 0 0 1 7.3757-3.4537l-.142.0805L8.704 5.459a.7948.7948 0 0 0-.3927.6813zm1.0976-2.3654l2.602-1.4998 2.6069 1.4998v2.9994l-2.5974 1.4997-2.6067-1.4997Z"/></svg>`,
    cursor: `<svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><path d="M11.925 24l10.425-6-10.425-6L1.5 18l10.425 6z" fill="url(#gsl-cursor-fill-0)"></path><path d="M22.35 18V6L11.925 0v12l10.425 6z" fill="url(#gsl-cursor-fill-1)"></path><path d="M11.925 0L1.5 6v12l10.425-6V0z" fill="url(#gsl-cursor-fill-2)"></path><path d="M22.35 6L11.925 24V12L22.35 6z" fill="currentColor" fill-opacity=".62"></path><path d="M22.35 6l-10.425 6L1.5 6h20.85z" fill="currentColor"></path><defs><linearGradient gradientUnits="userSpaceOnUse" id="gsl-cursor-fill-0" x1="11.925" x2="11.925" y1="12" y2="24"><stop offset=".16" stop-color="currentColor" stop-opacity=".39"></stop><stop offset=".658" stop-color="currentColor" stop-opacity=".8"></stop></linearGradient><linearGradient gradientUnits="userSpaceOnUse" id="gsl-cursor-fill-1" x1="22.35" x2="11.925" y1="6.037" y2="12.15"><stop offset=".182" stop-color="currentColor" stop-opacity=".31"></stop><stop offset=".715" stop-color="currentColor" stop-opacity="0"></stop></linearGradient><linearGradient gradientUnits="userSpaceOnUse" id="gsl-cursor-fill-2" x1="11.925" x2="1.5" y1="0" y2="18"><stop stop-color="currentColor" stop-opacity=".6"></stop><stop offset=".667" stop-color="currentColor" stop-opacity=".22"></stop></linearGradient></defs></svg>`,
    copilot: `<svg viewBox="0 0 24 24" width="18" height="18" fill="currentColor" aria-hidden="true"><path d="M23.922 16.997C23.061 18.492 18.063 22.02 12 22.02 5.937 22.02.939 18.492.078 16.997A.641.641 0 0 1 0 16.741v-2.869a.883.883 0 0 1 .053-.22c.372-.935 1.347-2.292 2.605-2.656.167-.429.414-1.055.644-1.517a10.098 10.098 0 0 1-.052-1.086c0-1.331.282-2.499 1.132-3.368.397-.406.89-.717 1.474-.952C7.255 2.937 9.248 1.98 11.978 1.98c2.731 0 4.767.957 6.166 2.093.584.235 1.077.546 1.474.952.85.869 1.132 2.037 1.132 3.368 0 .368-.014.733-.052 1.086.23.462.477 1.088.644 1.517 1.258.364 2.233 1.721 2.605 2.656a.841.841 0 0 1 .053.22v2.869a.641.641 0 0 1-.078.256Zm-11.75-5.992h-.344a4.359 4.359 0 0 1-.355.508c-.77.947-1.918 1.492-3.508 1.492-1.725 0-2.989-.359-3.782-1.259a2.137 2.137 0 0 1-.085-.104L4 11.746v6.585c1.435.779 4.514 2.179 8 2.179 3.486 0 6.565-1.4 8-2.179v-6.585l-.098-.104s-.033.045-.085.104c-.793.9-2.057 1.259-3.782 1.259-1.59 0-2.738-.545-3.508-1.492a4.359 4.359 0 0 1-.355-.508Zm2.328 3.25c.549 0 1 .451 1 1v2c0 .549-.451 1-1 1-.549 0-1-.451-1-1v-2c0-.549.451-1 1-1Zm-5 0c.549 0 1 .451 1 1v2c0 .549-.451 1-1 1-.549 0-1-.451-1-1v-2c0-.549.451-1 1-1Zm3.313-6.185c.136 1.057.403 1.913.878 2.497.442.544 1.134.938 2.344.938 1.573 0 2.292-.337 2.657-.751.384-.435.558-1.15.558-2.361 0-1.14-.243-1.847-.705-2.319-.477-.488-1.319-.862-2.824-1.025-1.487-.161-2.192.138-2.533.529-.269.307-.437.808-.438 1.578v.021c0 .265.021.562.063.893Zm-1.626 0c.042-.331.063-.628.063-.894v-.02c-.001-.77-.169-1.271-.438-1.578-.341-.391-1.046-.69-2.533-.529-1.505.163-2.347.537-2.824 1.025-.462.472-.705 1.179-.705 2.319 0 1.211.175 1.926.558 2.361.365.414 1.084.751 2.657.751 1.21 0 1.902-.394 2.344-.938.475-.584.742-1.44.878-2.497Z"/></svg>`,
    cloudflare: `<svg viewBox="0 0 24 24" width="22" height="22" fill="#F38020" aria-hidden="true"><path d="M16.5088 16.8447c.1475-.5068.0908-.9707-.1553-1.3154-.2246-.3164-.6045-.499-1.0615-.5205l-8.6592-.1123a.1559.1559 0 0 1-.1333-.0713c-.0283-.042-.0351-.0986-.021-.1553.0278-.084.1123-.1484.2036-.1562l8.7359-.1123c1.0351-.0489 2.1601-.8868 2.5537-1.9136l.499-1.3013c.0215-.0561.0293-.1128.0147-.168-.5625-2.5463-2.835-4.4453-5.5499-4.4453-2.5039 0-4.6284 1.6177-5.3876 3.8614-.4927-.3658-1.1187-.5625-1.794-.499-1.2026.119-2.1665 1.083-2.2861 2.2856-.0283.31-.0069.6128.0635.894C1.5683 13.171 0 14.7754 0 16.752c0 .1748.0142.3515.0352.5273.0141.083.0844.1475.1689.1475h15.9814c.0909 0 .1758-.0645.2032-.1553l.12-.4268zm2.7568-5.5634c-.0771 0-.1611 0-.2383.0112-.0566 0-.1054.0415-.127.0976l-.3378 1.1744c-.1475.5068-.0918.9707.1543 1.3164.2256.3164.6055.498 1.0625.5195l1.8437.1133c.0557 0 .1055.0263.1329.0703.0283.043.0351.1074.0214.1562-.0283.084-.1132.1485-.204.1553l-1.921.1123c-1.041.0488-2.1582.8867-2.5527 1.914l-.1406.3585c-.0283.0713.0215.1416.0986.1416h6.5977c.0771 0 .1474-.0489.169-.126.1122-.4082.1757-.837.1757-1.2803 0-2.6025-2.125-4.727-4.7344-4.727"/></svg>`,
    ftp: `<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="4" width="18" height="7" rx="2"/><rect x="3" y="13" width="18" height="7" rx="2"/><path d="M7 7.5h.01M7 16.5h.01M11 7.5h6M11 16.5h6"/></svg>`,
    netlify: `<svg viewBox="0 0 24 24" width="22" height="22" fill="#00C7B7" aria-hidden="true"><path d="M6.49 19.04h-.23L5.13 17.9v-.23l1.73-1.71h1.2l.15.15v1.2L6.5 19.04ZM5.13 6.31V6.1l1.13-1.13h.23L8.2 6.68v1.2l-.15.15h-1.2L5.13 6.31Zm9.96 9.09h-1.65l-.14-.13v-3.83c0-.68-.27-1.2-1.1-1.23-.42 0-.9 0-1.43.02l-.07.08v4.96l-.14.14H8.9l-.13-.14V8.73l.13-.14h3.7a2.6 2.6 0 0 1 2.61 2.6v4.08l-.13.14Zm-8.37-2.44H.14L0 12.82v-1.64l.14-.14h6.58l.14.14v1.64l-.14.14Zm17.14 0h-6.58l-.14-.14v-1.64l.14-.14h6.58l.14.14v1.64l-.14.14ZM11.05 6.55V1.64l.14-.14h1.65l.14.14v4.9l-.14.14h-1.65l-.14-.13Zm0 15.81v-4.9l.14-.14h1.65l.14.13v4.91l-.14.14h-1.65l-.14-.14Z"/></svg>`,
    unsplash: `<svg viewBox="0 0 24 24" width="18" height="18" fill="currentColor" aria-hidden="true"><path d="M7.5 6.75V0h9v6.75h-9zm9 3.75H24V24H0V10.5h7.5v6.75h9V10.5z"/></svg>`,
    vercel: `<svg viewBox="0 0 24 24" width="18" height="18" fill="currentColor" aria-hidden="true"><path d="M24 22.525H0l12-21.05 12 21.05z"/></svg>`,
    github: `<svg viewBox="0 0 24 24" width="18" height="18" fill="currentColor" aria-hidden="true"><path d="M12 .297c-6.63 0-12 5.373-12 12 0 5.303 3.438 9.8 8.205 11.385.6.113.82-.258.82-.577 0-.285-.01-1.04-.015-2.04-3.338.724-4.042-1.61-4.042-1.61C4.422 18.07 3.633 17.7 3.633 17.7c-1.087-.744.084-.729.084-.729 1.205.084 1.838 1.236 1.838 1.236 1.07 1.835 2.809 1.305 3.495.998.108-.776.417-1.305.76-1.605-2.665-.3-5.466-1.332-5.466-5.93 0-1.31.465-2.38 1.235-3.22-.135-.303-.54-1.523.105-3.176 0 0 1.005-.322 3.3 1.23.96-.267 1.98-.399 3-.405 1.02.006 2.04.138 3 .405 2.28-1.552 3.285-1.23 3.285-1.23.645 1.653.24 2.873.12 3.176.765.84 1.23 1.91 1.23 3.22 0 4.61-2.805 5.625-5.475 5.92.42.36.81 1.096.81 2.22 0 1.606-.015 2.896-.015 3.286 0 .315.21.69.825.57C20.565 22.092 24 17.592 24 12.297c0-6.627-5.373-12-12-12"/></svg>`,
    key: `<svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="8" cy="15" r="4"/><path d="M10.8 12.2L20 3M16 7l3 3M14 9l2 2"/></svg>`,
    globe: `<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="12" cy="12" r="10" stroke="currentColor" stroke-width="1.5"/><path d="M8 12C8 18 12 22 12 22C12 22 16 18 16 12C16 6 12 2 12 2C12 2 8 6 8 12Z" stroke="currentColor" stroke-linejoin="round" stroke-width="1.5"/><path d="M21 15H3" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="1.5"/><path d="M21 9H3" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="1.5"/></svg>`,
    ext: `<svg viewBox="0 0 24 24" width="12" height="12" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M11.0991 3.00012C7.45013 3.00669 5.53932 3.09629 4.31817 4.31764C3.00034 5.63568 3.00034 7.75704 3.00034 11.9997C3.00034 16.2424 3.00034 18.3638 4.31817 19.6818C5.63599 20.9999 7.75701 20.9999 11.9991 20.9999C16.241 20.9999 18.3621 20.9999 19.6799 19.6818C20.901 18.4605 20.9906 16.5493 20.9972 12.8998" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="1.5"/><path d="M20.556 3.49612L11.0487 13.0586M20.556 3.49612C20.062 3.00151 16.7343 3.04761 16.0308 3.05762M20.556 3.49612C21.05 3.99074 21.0039 7.32273 20.9939 8.02714" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="1.5"/></svg>`,
  };
  const PLAN_NAMES = { early_bird_lifetime: "Early Bird Lifetime", lifetime: "Lifetime", lifetime_starter: "Lifetime Starter", lifetime_plus: "Lifetime Plus",
    lifetime_pro: "Lifetime Pro", lifetime_max: "Lifetime Max", standard: "Standard", standard_lifetime: "Standard Lifetime", solo: "Solo", pro: "Pro", trial: "Free trial", monthly: "All Access · Monthly", yearly: "All Access · Yearly" };
  const day = (t) => { if (!t) return ""; const d = new Date(typeof t === "number" ? (t > 1e12 ? t : t * 1000) : String(t).replace(" ", "T")); return isNaN(d) ? "" : d.toLocaleDateString([], { day: "numeric", month: "short", year: "numeric" }); };
  const store = (path) => `${P}/go/account?then=${encodeURIComponent(path)}`;      // a store page, signed in
  const SECTIONS = [["account", "Account"], ["look", "Appearance"], ["plan", "Plan & usage"], ["hostinfo", "Hosting"], ["billing", "Billing"], ["ai", "AI tools"], ["photos", "Photos"], ["design", "Design tools"], ["publishing", "Publishing"], ["mac", "Bilvo for Mac"], ["domains", "Custom domains"], ["mcp", "AI apps (MCP)"]];   // "domains" only shows while custom domains are on
  // the small icon in front of each page's name in the Settings menu
  const SI = (d) => `<svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
  const SEC_IC = {
    account: SI('<circle cx="12" cy="8" r="3.5"/><path d="M5 20c.8-3.5 3.6-5.5 7-5.5s6.2 2 7 5.5"/>'),
    look: SI('<circle cx="12" cy="12" r="8.5"/><path d="M12 3.5v17a8.5 8.5 0 0 0 0-17z" fill="currentColor" stroke="none"/>'),
    plan: SI('<path d="M4 19V11M10 19V5M16 19v-6M22 19H2"/>'),
    hostinfo: SI('<rect x="3" y="4" width="18" height="7" rx="2"/><rect x="3" y="13" width="18" height="7" rx="2"/><path d="M7 7.5h.01M7 16.5h.01"/>'),
    billing: SI('<rect x="2.5" y="5" width="19" height="14" rx="2.5"/><path d="M2.5 10h19M6.5 15h3"/>'),
    ai: SI('<path d="M12 3l1.8 4.7L18.5 9.5l-4.7 1.8L12 16l-1.8-4.7L5.5 9.5l4.7-1.8z"/><path d="M18.5 15.5l.8 2 2 .8-2 .8-.8 2-.8-2-2-.8 2-.8z"/>'),
    photos: SI('<rect x="3" y="4" width="18" height="16" rx="3"/><circle cx="9" cy="10" r="1.8"/><path d="M21 16l-5-5-9 9"/>'),
    design: SI('<path d="M12 19l7-7 3 3-7 7zM18 13l-1.5-7.5L2 2l3.5 14.5L13 18zM2 2l7.6 7.6"/><circle cx="11" cy="11" r="2"/>'),
    publishing: SI('<path d="M12 15V3M7 8l5-5 5 5"/><path d="M4 14v4a3 3 0 0 0 3 3h10a3 3 0 0 0 3-3v-4"/>'),
    mac: SI('<rect x="3" y="4" width="18" height="12" rx="2"/><path d="M8 20h8M12 16v4"/>'),
    mcp: SI('<path d="M9 7H7a5 5 0 0 0 0 10h2M15 7h2a5 5 0 0 1 0 10h-2M8 12h8"/>'),
    domains: SI('<circle cx="12" cy="12" r="9"/><path d="M3.5 9h17M3.5 15h17M12 3c2.5 2.6 3.5 5.6 3.5 9s-1 6.4-3.5 9c-2.5-2.6-3.5-5.6-3.5-9s1-6.4 3.5-9z"/>'),
  };
  // the page on screen: #/settings/<id> (plain #/settings = Account)
  const cur = () => { const m = /^#\/settings\/([a-z]+)$/.exec(location.hash); return m && (!window.BILVO_OSS || ["look", "ai"].includes(m[1])) ? m[1] : (window.BILVO_OSS ? "ai" : "account"); };

  const row = (icon, title, sub, right, extra = "") => `<div class="st-row">${icon ? `<span class="st-ic">${icon}</span>` : ""}<div class="st-t"><b>${title}</b>${sub ? `<span>${sub}</span>` : ""}${extra}</div>${right ? `<div class="st-r">${right}</div>` : ""}</div>`;
  const on = (t) => `<span class="st-on"><i></i>${esc(t || "Connected")}</span>`;
  const bar = (used, max) => { const p = max ? Math.max(0, Math.min(100, (used / max) * 100)) : 0; return `<div class="ub${p >= 90 ? " hot" : p >= 70 ? " warm" : ""}"><div class="ub-bar"><i style="width:${p}%"></i></div></div>`; };
  const sec = (id, title, body, note = "") => `<section class="st-sec" id="st-${id}"><div class="st-h"><p class="st-crumb">Settings</p><h1>${title}</h1>${note ? `<p>${note}</p>` : ""}</div><div class="st-card">${body}</div></section>`;

  // Bilvo AI credits (2026-11-13): credits only, never dollars. Plan credits left, top-up credits left, the
  // refill date, the packs, auto top-up and what things typically cost.
  const n0 = (v) => Number(v || 0).toLocaleString("en-US");
  const crDay = (k) => { if (!k) return ""; const d = new Date(k + "T00:00:00Z"); return d.toLocaleDateString([], { day: "numeric", month: "short", timeZone: "UTC" }); };
  // their own AI connected (a Claude / ChatGPT plan or an API key): nothing about Bilvo AI credits (2026-11-13)
  const ownAI = () => { const s = (typeof aiSt === "function" && aiSt()) || {}, a = (ST.d && ST.d.ai) || {};
    return !!a.claude_key || (!s.bilvo_ai && Object.values(s.ais || {}).some(Boolean)); };
  // ---------- Plan & usage (2026-11-17: "world-class… less text, more focused on where we want to make sales") ----------
  // 1) the upgrade pitch on top (the next plans and what each one adds), 2) one big credits meter, 3) credit packs with the best
  // value marked; long explainers live in small "?" tips. A pack opens a small confirm box first (what you buy, what you get).
  const TIERS = [   // what each paid plan adds (store prices; credits from meter.py CREDITS, sites from the hosting plans)
    { id: "starter", name: "Solo", price: 9, year: 7, credits: 500, sites: "1 live website", extra: "Your own domain" },
    { id: "pro", name: "Pro", price: 29, year: 24, credits: 2000, sites: "5 live websites", extra: "Client work allowed" },
    { id: "agency", name: "Agency", price: 99, year: 79, credits: 7500, sites: "Up to 20 live websites", extra: "Client work, top speed" },
  ];
  // the credit numbers this account really gets (the server's "plans": new rules 2026-11-27 = 1,000 / 3,500 / 12,500)
  const tiersFor = (c) => { const pl = (c && c.plans) || {}; return TIERS.map((x) => ({ ...x, credits: pl[x.id === "agency" ? "ultra" : x.id] || x.credits })); };
  const RANK = { free: 0, starter: 1, solo: 1, pro: 2, ultra: 3, agency: 3 };
  const COST = { home: 130, edit: 15 };            // about 130 credits a homepage, up to 15 a small edit (credits session)
  const QI = `<svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M9.6 9.3a2.5 2.5 0 0 1 4.8.9c0 1.7-2.4 2.2-2.4 3.6M12 17h.01"/></svg>`;
  const TICK = `<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg>`;
  const ARW = `<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12h14M13 6l6 6-6 6"/></svg>`;
  // a small "?" that shows a short note on hover or focus
  const tip = (t, label) => `<span class="pu-q" tabindex="0" role="button" aria-label="${esc(label || "More info")}">${QI}<span class="pu-tip" role="tooltip">${t}</span></span>`;
  // the plan this account is on, as one of free / starter / pro / agency (null: a plan we don't pitch to, like Lifetime)
  function tierOf(a, c) {
    const p = String((a && a.plan) || "").toLowerCase();
    if (/lifetime|standard|monthly|yearly/.test(p)) return null;
    if (c && c.tier && RANK[c.tier] != null) return c.tier === "solo" ? "starter" : c.tier === "ultra" ? "agency" : c.tier;
    if (!a || !a.paid || a.trial) return a && a.trial && RANK[p] ? p : "free";
    return RANK[p] != null ? (p === "solo" ? "starter" : p) : null;
  }
  function hero(a, c) {
    const t = tierOf(a, c); if (t == null || t === "agency") return "";
    const r = RANK[t], up = tiersFor(c).filter((x) => RANK[x.id] > r), free = r === 0;
    const pick = free ? "pro" : up[0].id;                       // the one we point at: Pro for Free, else the next plan up
    const cards = up.map((x) => `<div class="pu-tier${x.id === pick ? " pu-pick" : ""}">
        ${x.id === pick ? `<span class="pu-badge">${free ? "Most popular" : "Recommended"}</span>` : ""}
        <div class="pu-tn"><b>${x.name}</b><span class="pu-price">$${x.price}<i>/mo</i></span></div>
        <span class="pu-yr">or $${x.year}/mo yearly</span>
        <ul>${[`${n0(x.credits)} AI credits a month`, x.sites, x.extra].map((l) => `<li>${TICK}<span>${esc(l)}</span></li>`).join("")}</ul>
        <a class="btn sm ${x.id === pick ? "grad" : "light"} pu-go" href="${store("/pricing")}" target="_blank" rel="noopener" data-tier="${x.id}">Upgrade to ${x.name}</a></div>`).join("");
    const head = free ? `<div><h2>Put your website live</h2><p>Free sites stay private. Every paid plan takes them live.</p></div>`
      : `<div><h2>Do more with ${up[0].name}</h2><p>More AI credits and more live websites.</p></div>`;
    return `<div class="pu-card pu-hero${free ? " free" : ""}"><div class="pu-hh">${head}<a class="pu-all" href="${store("/pricing")}" target="_blank" rel="noopener">Compare plans ${ARW}</a></div>
      <div class="pu-tiers n${up.length}">${cards}</div></div>`;
  }
  // the account's own plan line + websites this month (short)
  // cancel from the builder (2026-11-17): a plain "Cancel plan" link beside Manage; once cancelled, "Ends <date>" and a
  // banner with Keep my plan (undo) until that date. x.cancel_on: the server has it on for this account.
  const ending = (a) => a && a.cancel_at && a.cancel_at > Date.now();
  const canCancel = (a) => a && a.can_cancel && !ending(a) && ST.d && ST.d.cancel_on && !/lifetime/i.test(String(a.plan || ""));
  function planLine(a) {
    if (!a) return `<div class="pu-plan"><div><b>We couldn't load your plan</b><span>Your sites are fine.</span></div><button class="btn sm light" data-act="reload">Try again</button></div>`;
    const name = esc(a.plan_label || PLAN_NAMES[a.plan] || "Free");
    const renew = ending(a) ? `Ends ${day(a.cancel_at)}` : a.trial ? `Trial ends ${day(a.trial.ends_at)}` : a.plan_active && a.plan_ends_at ? (a.manage_billing ? "Renews " : "Active until ") + day(a.plan_ends_at) : a.trial_ended ? "Your free trial has ended" : a.paid ? "Active" : "Free plan";
    let use = "", used = null, max = null;
    if (a.trial) { max = a.trial.builds_max; used = max - a.trial.builds_left; use = `${a.trial.builds_left} of ${max} trial websites left`; }
    else if (a.campaign && a.campaign.claimed && !a.plan_active) use = `Unlimited websites until ${day(a.campaign.ends_at)}`;
    else if (a.free_builds && a.free_builds.at_a_time) { use = `Up to ${a.free_builds.max} projects at a time`; }   // 2026-11-24: deleting one frees a slot
    else if (a.free_builds) { max = a.free_builds.max; used = a.free_builds.used; use = `${Math.max(0, max - used)} of ${max} free websites left`; }
    else if (a.website_builds) { max = a.website_builds.max; used = a.website_builds.used; use = `${used} of ${max} new websites this month`; }
    else use = `${a.websites_this_month || 0} website${a.websites_this_month === 1 ? "" : "s"} this month`;
    const why = a.trial ? (a.trial.card === false ? "No card on file, so nothing is charged." : "Then your plan starts, unless you cancel.")
      : a.free_builds && a.free_builds.at_a_time ? "Delete a project you no longer need to start a new one."
      : a.free_builds ? "For your own projects. Paid plans add client work." : a.website_builds ? `Resets ${day(a.website_builds.resets_at)}. Editing a site doesn't count.` : "";
    const manage = (a.manage_billing ? `<button class="btn sm light" data-act="portal">Manage</button>` : "") + (canCancel(a) ? `<button class="pu-cancel" data-act="cancelplan">${a.trial ? "Cancel trial" : "Cancel plan"}</button>` : "");
    const nLive = ((ST.d && ST.d.live) || []).length;
    const end = ending(a) && ST.d && ST.d.cancel_on ? `<div class="pu-ending" role="status"><span><b>Your ${esc(a.plan_label || "")} plan ends ${day(a.cancel_at)}.</b>${nLive ? ` ${nLive} live site${nLive > 1 ? "s go" : " goes"} offline then.` : ""}</span><button class="btn sm grad" data-act="resumeplan">Keep my plan</button></div>` : "";
    const camp = a.campaign && !a.campaign.claimed && !a.plan_active
      ? `<div class="pu-camp"><span><b>Unlimited websites, free for 72 hours</b></span><a class="btn sm light" href="${store("/unlimited")}" target="_blank" rel="noopener">Unlock</a></div>` : "";
    return `<div class="pu-plan"><div class="pu-pl"><span class="pu-chip">${name}</span><span class="pu-ren">${esc(renew)}</span></div>
      <div class="pu-sites"><span>${esc(use)}</span>${why ? tip(esc(why), "About websites") : ""}${max ? `<span class="pu-mini">${bar(used, max)}</span>` : ""}</div>${manage}</div>${end}${camp}`;
  }
  // the credits meter + packs + auto top-up (Settings.credits: the regression test draws this part alone)
  // paying before the 2026-11-18 credits change: the old monthly number until the renewal date, then the plan's new one
  function keepLine(c) {
    if (!c || !c.keep_until || c.once) return "";
    const t = tiersFor(c).find((x) => x.id === (c.tier === "ultra" ? "agency" : c.tier)), d = new Date(c.keep_until * 1000);
    if (!t || !(d > new Date())) return "";
    return `<p class="pu-keep" style="margin:10px 0 0;font-size:12.5px;opacity:.75">You keep ${n0(c.plan_credits)} credits a month until your renewal on ${esc(d.toLocaleDateString([], { day: "numeric", month: "short" }))}. After that, ${esc(t.name)} gives ${n0(t.credits)} a month.</p>`;
  }
  // Free under the new rules: today's credits, the free month and when each ends (2026-11-27)
  function creditsDaily(c) {
    const v = c.daily, now = Date.now() / 1000, ended = c.free_ended || now >= v.ends_at, monthOut = v.month_left < 1, dayOut = !ended && !monthOut && v.day_left < 1;
    const inX = (ts) => { const m = Math.max(1, Math.ceil((ts - now) / 60)), h = Math.floor(m / 60); return h ? `${h} h ${m % 60} min` : `${m} min`; };
    const dateOf = (ts) => new Date(ts * 1000).toLocaleDateString([], { day: "numeric", month: "short" });
    const last = v.day + 1 >= (c.free_days || 30), nextN = Math.min(c.per_day || 100, Math.floor(v.month_left));
    const tu = Math.max(0, c.topup_left || 0), st = (ended || monthOut || c.domain_blocked) && !tu ? " out" : dayOut && !tu ? " low" : "";
    const big = c.domain_blocked ? "0" : ended || monthOut ? "0" : n0(v.day_left);
    const sub = c.domain_blocked ? "Free AI isn't available for this email domain" : ended ? "Your free month of Bilvo AI has ended" : monthOut ? "Your 500 free credits are used up" : "free credits left today";
    const when = ended || monthOut || c.domain_blocked ? "" : last || nextN < 1 ? `Free month ends in ${inX(v.next_day_at)}` : `${nextN} more in ${inX(v.next_day_at)}`;
    const how = `Free: ${c.first_day || 300} credits on day one, then ${c.per_day || 100} a day for your first ${c.free_days || 30} days, up to ${n0(c.plan_credits)} in all. Unused credits don't add up.`;
    const pct = Math.max(0, Math.min(100, (ended || monthOut || c.domain_blocked ? 0 : v.day_left / Math.max(1, v.allow)) * 100));
    return `<div class="pu-card pu-meter${st}"><div class="pu-mh"><span class="pu-lbl">AI credits ${tip(esc(how), "About credits")}</span></div>
      <div class="pu-num"><b>${big}</b><span>${esc(sub)}</span></div>
      <div class="pu-track" role="img" aria-label="${esc(big + " " + sub)}"><i class="pl" style="width:${pct}%"></i></div>
      <div class="pu-legend"><span><i class="pl"></i>Today <b>${n0(Math.max(0, v.day_left))}</b> of ${n0(v.allow)}</span><span>Free month <b>${n0(Math.min(c.plan_credits || 500, c.free_used || v.month_used))}</b> of ${n0(c.plan_credits)} used${ended ? "" : ` · until ${esc(dateOf(v.ends_at))}`}</span>${tu ? `<span><i class="tu"></i>Top-up <b>${n0(tu)}</b></span>` : ""}</div>
      ${when ? `<p class="pu-keep" style="margin:10px 0 0;font-size:12.5px;opacity:.75">${esc(when)}.</p>` : ""}
      ${(ended || monthOut || dayOut || c.domain_blocked) && !tu ? `<div class="pu-alert${dayOut ? "" : " out"}" role="status"><span>${dayOut ? "Today's free credits are used." : "Free AI is finished for this account."} Paid plans come with monthly credits.</span><a class="btn sm grad" href="${store("/pricing")}" target="_blank" rel="noopener">See plans</a></div>` : ""}</div>`;
  }
  function credits(c) {
    if (!c || ownAI()) return "";
    if (c.daily) return creditsDaily(c);
    const out = [], au = c.auto || {};
    const plTot = Math.max(1, c.plan_credits || 0), tu = Math.max(0, c.topup_left || 0), all = plTot + tu;
    const plW = Math.max(0, Math.min(100, (Math.max(0, c.plan_left || 0) / all) * 100)), tuW = Math.max(0, Math.min(100 - plW, (tu / all) * 100));
    const st = c.out ? " out" : c.low ? " low" : "";
    const how = c.once ? "Free credits to try Bilvo AI. They don't refill." : `Your plan's credits refill every month. Top-up credits never expire and are used after your plan's.`;
    out.push(`<div class="pu-card pu-meter${st}"><div class="pu-mh"><span class="pu-lbl">AI credits ${tip(esc(how), "About credits")}</span>${c.test ? `<span class="pu-test" title="Payments use Stripe's test cards. No real money.">Test mode</span>` : ""}</div>
      <div class="pu-num"><b>${c.out ? "0" : n0(c.left)}</b><span>${c.out ? "You're out of credits" : "credits left"}</span></div>
      <div class="pu-track" role="img" aria-label="${n0(c.plan_left)} plan credits and ${n0(tu)} top-up credits left"><i class="pl" style="width:${plW}%"></i><i class="tu" style="width:${tuW}%"></i></div>
      <div class="pu-legend"><span><i class="pl"></i>${c.once ? "Free" : "Plan"} <b>${n0(c.plan_left)}</b> of ${n0(c.plan_credits)}${c.once ? "" : ` · refills ${esc(crDay(c.resets_on))}`}</span>${c.can_topup === false ? "" : `<span><i class="tu"></i>Top-up <b>${n0(tu)}</b> · never expire</span>`}</div>${keepLine(c)}
      ${(c.out || c.low) ? (c.can_topup === false
        ? `<div class="pu-alert${c.out ? " out" : ""}" role="status"><span>${c.out ? "Free credits used up." : "Free credits running low."} Paid plans refill every month.</span><a class="btn sm grad" href="${store("/pricing")}" target="_blank" rel="noopener">See plans</a></div>`
        : `<div class="pu-alert${c.out ? " out" : ""}" role="status"><span>${c.out ? "Out of credits. Add some to keep building." : "Running low on credits."}</span>${c.can_buy ? `<button class="btn sm grad" data-act="buycr" data-pack="1000">Add 1,000 · $10</button>` : ""}</div>`) : ""}</div>`);
    if (c.can_buy) {
      const packs = c.packs || [], base = packs.length ? packs[0].cents / packs[0].credits : 0;
      const best = packs.reduce((b, p) => (!b || p.cents / p.credits < b.cents / b.credits ? p : b), null);
      const tiles = packs.map((p) => { const save = base ? Math.round((1 - p.cents / p.credits / base) * 100) : 0, isBest = p === best && packs.length > 1;
        return `<button type="button" class="cr-pack${isBest ? " best" : ""}" data-act="crpick" data-pack="${p.credits}">${isBest ? `<span class="pu-badge">Best value</span>` : ""}<b>${n0(p.credits)}</b><span>credits</span><i>$${Math.round(p.cents / 100)}</i>${save > 0 ? `<em>Save ${save}%</em>` : ""}</button>`; }).join("");
      const costs = "About 130 credits for a full homepage · 75–110 a new page · 40–75 a new section or redesign · 3–15 a small edit. Instant word swaps are free.";
      const max = au.max || 2;
      const dd = `<div class="vdd pu-dd" id="crMaxDd"><button type="button" class="vdd-b" aria-haspopup="listbox" aria-expanded="false" aria-label="At most, each month"><span>${max}× a month</span><svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"><path d="M18 9s-4.4 6-6 6-6-6-6-6"/></svg></button>
        <div class="vdd-m" role="listbox" hidden>${[1, 2, 3, 5, 10].map((v) => `<button type="button" role="option" data-v="${v}" class="${v === max ? "on" : ""}" aria-selected="${v === max}"><span>${v}× a month</span>${v === max ? TICK : ""}</button>`).join("")}</div></div>`;
      const autoTip = au.card ? `When you run out, we add 1,000 credits ($10) with your saved card. At most ${max}× a month.${au.on ? ` Used ${au.used || 0} this month.` : ""}` : "Turn it on when you buy a pack. When you run out, we add 1,000 credits ($10) by itself.";
      out.push(`<div class="pu-card pu-buy"><div class="pu-mh"><span class="pu-lbl">Add credits ${tip(esc(costs), "What things cost")}</span><span class="pu-sub">One-time · never expire</span></div>
        <div class="cr-packs">${tiles}</div>
        ${c.auto_ok === false ? "" : `<div class="pu-auto"><span class="pu-lbl2">Auto top-up ${tip(esc(au.error || autoTip), "About auto top-up")}</span>
          ${au.card ? `${au.on ? dd : ""}<label class="pu-sw"><input type="checkbox" id="crAuto"${au.on ? " checked" : ""}><i></i><span>${au.on ? "On" : "Off"}</span></label>` : `<span class="pu-off">Off</span>`}</div>`}</div>`);
    }
    return out.join("");
  }
  function planPage(a, c) { return (ending(a) && ST.d && ST.d.cancel_on ? "" : hero(a, c)) + `<div class="pu-card pu-mine">${planLine(a)}</div>` + credits(c); }

  // the pack confirm box (2026-11-17: "first show me a popup about what am I going to purchase and what am I going to get")
  function packBox(n) {
    const c = (ST.d && ST.d.credits) || {}, p = (c.packs || []).find((x) => x.credits === n) || { credits: n, cents: n }, au = c.auto || {};
    const homes = Math.floor(n / COST.home), e0 = Math.floor(n / COST.edit), edits = e0 >= 100 ? Math.floor(e0 / 10) * 10 : e0;
    const d = sheet(`<div class="pk"><span class="pk-ic">${SPARKI}</span><h3>${n0(n)} credits</h3><p class="pk-price">$${Math.round(p.cents / 100)} <span>one-time</span></p>
      <p class="pk-get">About ${n0(homes)} homepage${homes === 1 ? "" : "s"} or ${n0(edits)} small edits</p>
      <ul class="pk-pts"><li>${TICK}<span>Never expire</span></li><li>${TICK}<span>Used after your plan's credits</span></li></ul>
      ${au.on || c.auto_ok === false ? "" : `<label class="pu-sw pk-auto"><input type="checkbox" id="pkAuto"><i></i><span>Auto top-up when I run out <em>1,000 for $10, at most 2× a month</em></span></label>`}
      <div class="pk-acts"><button type="button" class="btn sm light" data-pk="no">Cancel</button><button type="button" class="btn sm grad" data-pk="go">Continue to payment</button></div>
      ${c.test ? `<p class="pk-test">Test mode: no real money is charged.</p>` : ""}</div>`);
    d.w.querySelector(".dlg").classList.add("pk-dlg");
    d.q('[data-pk="no"]').onclick = d.close;
    const go = d.q('[data-pk="go"]'); setTimeout(() => go.focus(), 30);
    go.onclick = () => buyCredits(n, go, !!(d.q("#pkAuto") && d.q("#pkAuto").checked));
    return d;
  }
  const SPARKI = `<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 3l1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8z"/></svg>`;
  ST.packBox = packBox;

  // the cancel box (2026-11-17): live sites → what goes offline and when; none → what the plan gives them now and a
  // cheaper plan. One optional reason, Keep my plan first, Cancel plan clear beside it. Nothing changes until the billing date.
  const REASONS = [["expensive", "Too expensive"], ["unused", "Not using it"], ["feature", "Missing a feature"], ["other", "Other"]];
  function cancelBox() {
    const x = ST.d || {}, a = x.account || {}, c = x.credits || {}, live = x.live || [];
    const when = (a.trial ? day(a.trial.ends_at) : day(a.plan_ends_at)) || "the end of your billing period", short = when.replace(/, \d{4}$/, "");
    const doms = (x.domains || []).filter((d) => d.live || d.status === "paid");
    const host = (u) => String(u || "").replace(/^https?:\/\//, "").replace(/\/$/, "");
    const siteDom = (nm) => (doms.find((d) => d.site === nm) || {}).domain;
    const t = tierOf(a, c), lower = t ? tiersFor(c).filter((y) => RANK[y.id] < RANK[t] && RANK[y.id] > 0).pop() : null;
    const offer = lower ? `<div class="cx-offer"><div><b>Switch to ${lower.name} for $${lower.price}/mo</b><span>Keep ${esc(lower.sites.toLowerCase())} and ${n0(lower.credits)} credits a month.</span></div><button type="button" class="btn sm light" data-cx="switch">Switch</button></div>` : "";
    const why = `<div class="cx-why"><p>Why are you leaving? <span>(optional)</span></p>${REASONS.map(([k, l]) => `<button type="button" data-why="${k}" aria-pressed="false">${l}</button>`).join("")}</div>`;
    let body;
    if (live.length) {
      const shown = live.slice(0, 3), more = live.length - shown.length;
      body = `<h3>Cancel your ${esc(a.plan_label || "")} plan?</h3><p class="cx-lead">Your plan stays active until <b>${esc(when)}</b>. After that:</p>
        <div class="cx-sites">${shown.map((s) => `<div class="cx-site"><i></i><div><b>${esc(s.name)}</b><span>${esc(siteDom(s.name) || host(s.url))}</span></div><em>Offline ${esc(short)}</em></div>`).join("")}${more > 0 ? `<p class="cx-more">and ${more} more</p>` : ""}</div>
        <ul class="cx-loss"><li>${live.length} live website${live.length > 1 ? "s go" : " goes"} offline</li>${doms.length ? `<li>${esc(doms[0].domain)}${doms.length > 1 ? ` and ${doms.length - 1} more domain${doms.length > 2 ? "s" : ""}` : ""} stop${doms.length > 1 ? "" : "s"} working</li>` : ""}${c.credits && !c.once ? `<li>Monthly AI credits stop${c.topup_left ? ` (your ${n0(c.topup_left)} top-up credits stay)` : ""}</li>` : ""}</ul>
        <div class="cx-alt" hidden>${offer}</div>`;
    } else {
      const built = a.website_builds ? a.website_builds.used : a.websites_this_month;
      const inc = tiersFor(c).find((y) => y.id === t);
      body = `<h3>Before you go</h3><p class="cx-lead">Here's what your ${esc(a.plan_label || "")} plan gives you right now.</p>
        <div class="cx-stats"><div><b>${n0(built || 0)}</b><span>sites built</span></div><div><b>${n0(c.left || 0)}</b><span>credits left</span></div><div><b>${inc ? esc(inc.sites.replace(/ live websites?$/, "")) : "✓"}</b><span>live sites included</span></div></div>${offer}`;
    }
    const d = sheet(`<div class="cx">${body}${why}<div class="cx-acts"><button type="button" class="btn grad" data-cx="keep">Keep my plan</button><button type="button" class="btn cx-danger" data-cx="go">${a.trial ? "Cancel trial" : "Cancel plan"}</button></div>
      <p class="cx-fine">${a.trial ? "You won't be charged." : `Nothing changes until ${esc(when)}.`} You can undo it until then.</p><p class="err st-err" hidden></p></div>`);
    d.w.querySelector(".dlg").classList.add("cx-dlg");
    let reason = "";
    d.w.querySelectorAll("[data-why]").forEach((b) => b.onclick = () => {
      reason = reason === b.dataset.why ? "" : b.dataset.why;
      d.w.querySelectorAll("[data-why]").forEach((o) => { const on = o.dataset.why === reason; o.classList.toggle("on", on); o.setAttribute("aria-pressed", on); });
      const alt = d.q(".cx-alt"); if (alt) alt.hidden = reason !== "expensive";        // "Too expensive" → the cheaper plan, right there
    });
    d.q('[data-cx="keep"]').onclick = d.close;
    const sw = d.q('[data-cx="switch"]'); if (sw) sw.onclick = () => { d.close(); const b = document.createElement("button"); return openPortal(b); };
    const go = d.q('[data-cx="go"]'); setTimeout(() => d.q('[data-cx="keep"]').focus(), 30);
    go.onclick = async () => {
      d.err(""); go.disabled = true; go.innerHTML = `<span class="spin"></span>`;
      const r = await api("/api/settings/plan/cancel", jpost({ reason }));
      go.disabled = false; go.textContent = a.trial ? "Cancel trial" : "Cancel plan";
      if (!r.ok || !r.d.ok) return d.err((r.d && r.d.error) || "That didn't go through. Please try again in a minute.");
      d.close(); toast(`Cancelled. Your plan stays active until ${day(r.d.cancel_at) || when}.`); return refresh();
    };
    return d;
  }
  ST.cancelBox = cancelBox;

  function billing(a) {
    if (!a) return row("", "Billing isn't available right now", "Try again in a moment.", "");
    const out = [];
    if (a.manage_billing) out.push(row("", a.trial ? "Your free trial" : `Your ${esc(a.plan_label)} plan`,
      a.trial ? `Cancel before ${day(a.trial.ends_at)} and you won't be charged. You can also switch plan or update your card.` : "Switch plan, update your card, download invoices or cancel. Opens Stripe's secure page.",
      `<button class="btn sm" data-act="portal">${a.trial ? "Manage or cancel trial" : "Manage plan"}</button>${canCancel(a) ? `<button class="pu-cancel" data-act="cancelplan">${a.trial ? "Cancel trial" : "Cancel plan"}</button>` : ""}`));
    const orders = a.orders || [];
    if (orders.length) out.push(`<div class="st-list"><p class="st-lh">Receipts</p>${orders.map((o) => `<div class="st-li"><span>${esc(o.kind === "skill" ? "Style: " + o.skill_id : PLAN_NAMES[o.plan] || o.plan)}</span><span class="dim">${day(o.created)}</span><span>$${Math.round((o.amount_cents || 0) / 100)}${o.status === "refunded" ? " · refunded" : ""}</span></div>`).join("")}<p class="st-fine">Each receipt was also sent to you by email.</p></div>`);
    else if (!a.manage_billing) out.push(row("", "No purchases yet", "You're on a free account.", `<a class="btn sm" href="${store("/pricing")}" target="_blank" rel="noopener">See plans</a>`));
    return out.join("");
  }

  // web builder (2026-11-19: "hide all the options for session connect. Keep only Bilvo AI and API key"): no AI
  // plan sign-in anywhere unless this account builds on its own Mac. A plan signed in before stays, with Disconnect.
  const webOnly = (x) => (window.inMacApp && inMacApp()) ? false : !!(x && x.signin_off) || (typeof webAI === "function" ? webAI() : true);
  // signed in with the customer's own plan (the workspace's "own"; Bilvo AI never counts as a Claude sign-in)
  const ownPlan = (x, k) => { const s = (typeof aiSt === "function" && aiSt()) || {};
    if (s.own) return !!s.own[k];
    return !!x[k] && !(k === "claude" && (x.bilvo_ai || x.claude_key)); };
  function ai(x) {
    const web = webOnly(x);
    const one = (k, name, plan) => {
      const connected = ownPlan(x, k) || (k === "claude" && !web && x.claude_key);
      const acct = "plan";
      const sub = connected ? (k === "claude" && x.claude_key && !ownPlan(x, k) ? "Using your Anthropic API key" : `Using your ${plan} ${acct}`)
        : window.aiSoon && aiSoon(k) ? `Coming soon: build with your ${plan} ${acct}.` : `Sign in with your ${plan} ${acct}. You approve it on ${INFO(k).page}'s own page.`;
      const soon = !connected && window.aiSoon && aiSoon(k);         // not tested yet (2026-10-27)
      // the plan's usage sits behind a small Usage button: hover or focus shows the bars (2026-10-27)
      const bars = connected && x.usage && x.usage[k] && window.usageBars ? usageBars(x.usage[k], true) : "";
      const use = bars ? `<span class="st-usebtn" tabindex="0" role="button" aria-label="${esc(name)} usage">Usage<span class="st-usepop" role="tooltip">${bars}</span></span>` : "";
      const right = connected ? `${use}${on()}<button class="linkbtn" data-aioff="${k}">Disconnect</button>` : soon ? `<span class="soon">Soon</span>` : `<button class="btn sm light" data-ai="${k}">Connect</button>`;
      return row(IC[k], name, esc(sub), right);
    };
    const PLAN = { claude: "Claude Pro or Max", codex: "ChatGPT Plus or Pro", cursor: "Cursor", copilot: "GitHub Copilot" };
    const money = (v) => "$" + (Math.round((v || 0) * 100) / 100).toFixed(2);
    let h = "";
    // Bilvo AI (2026-11-10): shown only while none of their own AI is connected
    if (x.bilvo_ai && !x.claude_key && !Object.keys(PLAN).some((k) => ownPlan(x, k))) {
      const b = x.bilvo_ai, once = b.credits ? b.once : b.once_cap != null;
      const dv = b.daily, dEnd = dv && (b.free_ended || Date.now() / 1000 >= dv.ends_at || dv.month_left < 1 || b.domain_blocked);
      const sub = dv ? (dEnd ? (b.topup_left > 0 ? `Free AI is finished; your ${n0(b.topup_left)} top-up credits still work.` : "Your free Bilvo AI is finished. Paid plans come with monthly credits.") : `Free credits: ${n0(dv.day_left)} left today.`)
        : b.credits ? (b.out ? "You're out of credits. Add more in Plan & usage." : `Uses your credits: ${n0(b.left)} left.`) : once ? `Free AI to try Bilvo: ${money(b.once_used)} of ${money(b.once_cap)} used. Upgrade for AI that refills every month.`
        : `Included in your plan. ${b.week_pct || 0}% of this week's AI used · refills Monday.`;
      h += row(`<span class="ailogo bilvo" aria-hidden="true">B</span>`, "Bilvo AI", esc(sub), b.credits ? `<button class="btn sm light" data-act="gocr">${b.out ? "Add credits" : "See credits"}</button>` : once ? `<a class="btn sm light" href="${store("/pricing")}" target="_blank" rel="noopener">Upgrade</a>` : on());
    }
    // web builder: own plan sign-in lives in the Bilvo Mac app (2026-11-10); a sign-in made before keeps working
    // the Mac app offers Claude, ChatGPT and Cursor (2026-11-19); Copilot only when it was connected before
    const keys = web ? Object.keys(PLAN).filter((k) => ownPlan(x, k)) : Object.keys(PLAN).filter((k) => !(window.inMacApp && inMacApp()) || k !== "copilot" || ownPlan(x, k));
    h += keys.map((k) => one(k, INFO(k).name, PLAN[k])).join("");
    if (x.claude_key) {
      h += row(IC.key, "Anthropic API key", "Saved in your workspace. Usage is billed to your key by Anthropic.", `<button class="btn sm" data-act="keyoff">Remove key</button>`);
      const L = x.own_limit || {}, cap = L.month_cap;
      h += row("", "Monthly spending limit", cap != null && x.own_limit_on ? `Your key stops at ${money(cap)} a month. ${money(L.month_used)} used this month.`
        : "Optional. Set a hard limit and your key never spends more than that in a month through Bilvo.",
        `<button class="btn sm light" data-act="limit">${cap != null && x.own_limit_on ? "Change" : "Set limit"}</button>`);
    }
    // Free (2026-11-24 "Block on Free"): own AI is a paid feature; a key saved before stays in the workspace, unused
    else if (x.own_off || ((typeof aiSt === "function" && aiSt()) || {}).own_off) h += row(IC.key, "Use your own AI", "Paid plans can build with your own Anthropic API key or AI plan. On Free you build with your free Bilvo AI credits.", `<a class="btn sm light" href="${store("/pricing")}" target="_blank" rel="noopener">Upgrade</a>`);
    else h += row(IC.key, "Or use an API key", "Paste an Anthropic API key. Usage is billed to your key, and you can set a monthly limit.", `<button class="btn sm light" data-act="keyon">Add key</button>`);
    if (x.ws && !x.running) h += `<p class="st-fine">This shows what we saw last. It refreshes when you open a site.</p>`;
    else if (!x.ws) h += `<p class="st-fine">Bilvo never keeps your login. The first connection sets up your private workspace, which takes about a minute.</p>`;
    return h;
  }

  // Bilvo hosting for this account's plan (2026-10-27): what the plan includes and what's used, from the gateway's
  // own limits (plan, lifetime tier, Extra hosting units)
  const size = (b) => b >= 1e9 ? `${(b / 1e9).toFixed(b >= 1e10 ? 0 : 1).replace(/\.0$/, "")} GB` : b >= 1e6 ? `${Math.round(b / 1e6)} MB` : `${Math.max(0, Math.round((b || 0) / 1e3))} KB`;
  function hostingInfo(h, dlim, dused) {
    if (!h) return row("", "Hosting details aren't available right now", "Your sites are fine. Try again in a moment.", "");
    const free = h.tier === "free", reset = (() => { const d = new Date(); return new Date(d.getFullYear(), d.getMonth() + 1, 1).toLocaleDateString([], { day: "numeric", month: "short" }); })();
    const use = (label, used, max, note) => `<div class="st-row st-use"><div class="st-t"><b>${label}</b><span>${note}</span>${max ? bar(used, max) : ""}</div></div>`;
    const out = [row(IC.globe, `${esc(h.plan)} hosting${h.addons ? ` + ${h.addons} Extra hosting` : ""}`, free ? "On Free you build and preview as much as you like. Going live, more space and your own domain come with paid plans." : "Your sites on Bilvo hosting, with free https and a bilvo.live address.",
      free || (h.storage_max && h.storage / h.storage_max >= .8) || (h.traffic_max && h.traffic / h.traffic_max >= .8) ? `<a class="btn sm light" href="${store("/pricing")}" target="_blank" rel="noopener">${free ? "Upgrade" : "Get more"}</a>` : "")];
    // paid (stage 2, 2026-10-27): sites on your own domain, own hosting or downloaded count; bilvo.live ones don't
    out.push(free ? (h.sites ? use("Live websites", h.sites, h.sites_max, `${h.sites} of ${h.sites_max} live`) : use("Live websites", 0, 0, "On paid plans"))
      : use("Live websites", h.sites, h.sites_max, `${h.sites} of ${h.sites_max} in use · sites on bilvo.live don't count`));
    // paid plans have unlimited storage (2026-10-27; a 1 TB fair-use ceiling): no bar, just what is used
    const unl = h.storage_max >= 2 ** 40;
    out.push(use("Storage", h.storage, unl ? 0 : h.storage_max, unl ? `${size(h.storage)} used · unlimited` : `${size(h.storage)} of ${size(h.storage_max)}`));
    out.push(free ? use("Visitor traffic this month", h.traffic, h.traffic_max, `${size(h.traffic)} of ${size(h.traffic_max)} · resets ${reset}` + (h.paused ? " · your site is taking a short break until then" : ""))
      : use("Bandwidth this month", h.traffic, 0, `${size(h.traffic)} used · unlimited (fair use: 200 GB per website)`));   // 2026-10-27
    out.push(use("Custom domains", dused || 0, dlim || 0, dlim === 0 ? "Included on paid plans" : dlim == null ? `${dused || 0} connected` : `${dused || 0} of ${dlim} connected`));
    if (!h.files) out.push(`<p class="st-fine">Downloading your site's files and publishing to your own hosting come with paid plans.</p>`);
    return out.join("");
  }

  function photos(u, x) {
    const sub = u.connected ? (u.via === "claude" ? "Connected through your Claude account. Manage it on claude.ai." : "Bilvo picks real photos from your Unsplash account.") : "Connect your free Unsplash account so Bilvo can pick real photos for your sites.";
    const right = u.connected ? (u.via === "grayskills" ? `${on()}<button class="linkbtn" data-act="unsoff">Disconnect</button>` : on())
      : !window.UNS_CARD_ON ? `<span class="dim small">Coming soon</span>`        // switched off: never a Connect that leads nowhere
      : x.ws && !x.claude ? `<span class="dim small">Needs Claude connected</span>`        // Unsplash works through Claude only
      : x.ws ? `<button class="btn sm light" data-act="unson">Connect</button>` : `<span class="dim small">After your first site</span>`;
    return row(IC.unsplash, "Unsplash", sub, right);
  }

  function publishing(h, free) {
    const order = ["vercel", "github", "netlify"];
    return Object.entries(h).sort((a, b) => order.indexOf(a[0]) - order.indexOf(b[0])).map(([p, v]) => {
      const sub = !v.available ? "Coming soon" : v.connected ? `${v.name ? esc(v.name) + " · " : ""}Connected${v.at ? " " + day(v.at) : ""}. Publish from a site's Publish button.` : p === "github" ? "Free · publishes to a public GitHub project" : "Your own account · the free plan works";
      const right = !v.available ? "" : v.connected ? `${on()}<button class="linkbtn" data-off="${p}">Disconnect</button>`
        : free ? `<a class="btn sm light" href="${store("/pricing")}" target="_blank" rel="noopener">Upgrade</a>` : `<button class="btn sm" data-on="${p}">Connect</button>`;
      return `<div class="${v.available ? "" : "st-off"}">${row(IC[p], esc(v.label), sub, right)}</div>`;
    }).join("") + (free ? `<p class="st-fine">Publishing to your own accounts comes with paid plans. On Free you build and preview as much as you like.</p>`
      : `<p class="st-fine">Bilvo hosting is always on. These are for publishing to your own accounts.</p>`);
  }

  // every custom domain of the account, whatever its state, each with Remove (2026-10-27: "disconnect any domain from
  // any plan any time"); the line on top says how many the plan includes
  function doms(list, price, limit, used) {
    const cap = limit === 0 ? "Custom domains come with paid plans." : limit == null ? "" : `${used} of ${limit} custom domains in use on your plan.`;
    if (!list.length) return row(IC.globe, "No custom domains yet", "Use your own address, like yourbusiness.com, for sites hosted with Bilvo. " + (limit === 0 ? "Included on paid plans." : "Add one from a site's Publish button."), "");
    const when = (t) => t ? new Date(t * 1000).toLocaleDateString() : "";
    const state = (d) => d.status === "lapsed" ? ["Stopped", "bad", "Stopped. Your site is on its free address. Remove it, or connect it again from the site's Publish button."]
      : d.status === "grace" ? ["Needs attention", "wait", d.why === "over" ? `More domains than your plan includes. Remove one or choose a bigger plan before ${when(d.grace_ends)}, or this one stops.`
          : d.why === "payment" ? `Last payment didn't go through. Update your card before ${when(d.grace_ends)}.` : `Custom domains come with paid plans. Choose a plan before ${when(d.grace_ends)}, or this one stops.`]
      : d.live ? ["Live", "", "Live"] : ["Setting up", "wait", "Waiting for your domain settings"];
    return (cap ? `<p class="st-fine st-domcap">${esc(cap)}</p>` : "") + list.map((d) => {
      const [label, cls, sub] = state(d);
      const pill = cls === "" ? on(label) : `<span class="st-on ${cls}"><i></i>${esc(label)}</span>`;
      const name = d.live && d.status !== "lapsed" ? `<a href="https://${esc(d.domain)}" target="_blank" rel="noopener">${esc(d.domain)} ${IC.ext}</a>` : esc(d.domain);
      return row(IC.globe, name, `${esc(d.site)} · ${esc(sub)}${d.at && d.status !== "lapsed" ? " · since " + day(d.at) : ""}`,
        `${pill}<button class="linkbtn" data-domrm="${esc(d.domain)}">Remove</button>`);
    }).join("") + `<p class="st-fine">Removing a domain is instant and free; the site goes back to its free address. To change a domain, open the site and click Publish.</p>`;
  }

  // Bilvo for Mac (staging only for now): the AI builds in a small private box on the customer's own Mac. The Mac app
  // shows this same page; inside it, window.bilvoMac exists and "Build on this Mac" hands the app its link.
  const inApp = () => !!(window.bilvoMac && window.webkit && window.webkit.messageHandlers && window.webkit.messageHandlers.bilvo);
  function mac(m) {
    const ic = `<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="4" width="18" height="12" rx="2"/><path d="M8 20h8M12 16v4"/></svg>`;
    if (m.paired) {
      const sub = m.linked ? "Your sites are built on your Mac. It's connected now." : `Not connected${m.seen ? " · last seen " + day(m.seen) : ""}. Open the Bilvo app on your Mac to keep building.`;
      return row(ic, "Building on your Mac", sub, m.linked ? on("Connected") : `<span class="st-on wait"><i></i>Not connected</span>`);
    }
    if (inApp()) return row(ic, "Build on this Mac", "The AI builds on this Mac. Your sites stay in sync with Bilvo, so you can edit them in a browser too.",
      `<button class="btn sm" data-act="macpair">Build on this Mac</button>`);
    return row(ic, "Bilvo for Mac", "Build on your own Mac with the Bilvo app. Open the app, sign in, and choose Build on this Mac here.", "");
  }

  // the Bilvo app says when its workspace connects or switches off: the card follows straight away
  window.addEventListener("bilvomac", () => { if (!$("vSet").hidden) refresh(); else if (window.tick) tick(); });

  // Light / Dark / System for the builder (2026-10-28: "control of dark and light mode here too"), the same cards and
  // the same window.gsTheme as a site's Settings → Appearance
  function look() {
    const cur = (window.gsTheme && gsTheme.pref()) || "dark";
    const card = (v, label, sub) => `<label class="look-opt${cur === v ? " on" : ""}"><input type="radio" name="stLook" value="${v}"${cur === v ? " checked" : ""}>
      <span class="look-pv ${v}" aria-hidden="true"><i class="lp-bar"></i><i class="lp-side"></i><i class="lp-main"><u></u><u></u></i>${v === "system" ? '<i class="lp-half"><i class="lp-bar"></i><i class="lp-side"></i><i class="lp-main"><u></u><u></u></i></i>' : ""}</span>
      <b>${label}</b><i>${sub}</i></label>`;
    return `<div class="st-look"><div class="look-opts">${card("light", "Light", "Bright panels, dark text.")}${card("dark", "Dark", "The classic Bilvo look.")}${card("system", "System", "Follows your device's setting.")}</div></div>`;
  }
  $("vSet").addEventListener("change", (e) => {
    const r = e.target.closest('input[name="stLook"]'); if (!r || !window.gsTheme) return;
    gsTheme.set(r.value); draw();
    toast(r.value === "system" ? "Following your device's setting." : r.value === "light" ? "Light mode on." : "Dark mode on.");
  });
  // switched somewhere else (the rail button, a site's settings): the cards here follow
  addEventListener("gstheme", () => { if (ST.d && !$("vSet").hidden) draw(); });

  // which pages this account has (Bilvo for Mac, Design tools and Custom domains only when they're on)
  // Bilvo Self-Hosted: only what runs on this computer (the builder's look and your own AI)
  const OSS_PAGES = ["look", "ai"];
  const pages = (x) => SECTIONS.filter(([id]) => !window.BILVO_OSS || OSS_PAGES.includes(id)).filter(([id]) => (id !== "domains" || x.domains_on || (x.domains || []).length) && (id !== "mac" || x.mac)
    && (id !== "design" || (window.Figma && GS.me && GS.me.figma_on && (Figma.canConnect() || Figma.connected()))) && (id !== "mcp" || (window.McpUI && GS.me && GS.me.mcp))
    && (id !== "photos" || window.UNS_CARD_ON || !!(x.unsplash && x.unsplash.connected)));   // Unsplash connecting is switched off for now (app.js)
  // the Settings menu (the second column, next to the app sidebar) and the one page that's open
  // the menu in three small groups (2026-11-10 polish pass)
  const GROUP = { account: "General", look: "General", plan: "Plan", hostinfo: "Plan", billing: "Plan" };
  const nav = (list, on) => { let g = ""; return `<aside class="st-side"><p class="st-side-h">Settings</p><nav class="st-nav" aria-label="Settings">${list.map(([id, t]) => {
    const gr = GROUP[id] || "Connections", head = gr !== g ? `<p class="st-grp">${gr}</p>` : ""; g = gr;
    return `${head}<a href="#/settings/${id}" data-sec="${id}"${id === on ? ' class="on" aria-current="page"' : ""}>${SEC_IC[id] || ""}<span>${t}</span></a>`; }).join("")}</nav></aside>`; };
  const back = () => GS.setFrom && /^#\/(site|new|shared\/)/.test(GS.setFrom)          // came from a site: one click back to it
    ? `<button type="button" class="st-back" data-act="back"><svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5.5 12H19"/><path d="M11 18s-6-4.42-6-6 6-6 6-6"/></svg>${GS.setFrom === "#/new" ? "Back" : "Back to your site"}</button>` : "";
  function page(id, x) {
    const a = x.account, name = (a && a.name) || "";
    switch (id) {
      case "look": return sec("look", "Appearance", look(), "Only how the builder looks for you, on this device. Your websites don't change.");
      case "plan": return `<section class="st-sec pu" id="st-plan"><div class="st-h"><p class="st-crumb">Settings</p><h1>Plan &amp; usage</h1></div>${planPage(a, x.credits)}</section>`;
      case "hostinfo": return sec("hostinfo", "Hosting", hostingInfo(x.hosting_use, x.domain_limit, x.domains_used), "What your plan includes for sites hosted with Bilvo.");
      case "billing": return sec("billing", "Billing", billing(a), "Your payments, card and receipts.");
      case "ai": return sec("ai", "AI tools", ai(x.ai), webOnly(x.ai) ? "Only needed when you want the AI to build or change your site. Use Bilvo AI from your plan, or paste your own API key. You can edit your sites without it." : "Only needed when you want the AI to build or change your site. Connect the AI plan you already pay for, or paste an API key. You can edit your sites without it.");
      case "photos": return sec("photos", "Photos", photos(x.unsplash, x.ai), "Where Bilvo finds real photos for your sites.");
      case "design": return sec("design", "Design tools", Figma.settingsRow(row), "Bring a design in from Figma.");
      case "publishing": return sec("publishing", "Publishing", publishing(x.hosting, !!(x.hosting_use && x.hosting_use.tier === "free")), "Publish your sites to your own accounts too.");
      case "mac": return sec("mac", "Bilvo for Mac", mac(x.mac), "Let the AI build on your own Mac.");
      case "mcp": return sec("mcp", "AI apps (MCP)", McpUI.body(row), "Let your own AI app (Claude, ChatGPT, Cursor, Codex) build and change your Bilvo sites. You decide what it may do.");
      case "domains": return sec("domains", "Custom domains", doms(x.domains, x.domain_price, x.domain_limit, x.domains_used), "Your own web addresses, like yourbusiness.com.");
      default: return sec("account", "Account", row(`<span class="st-av${GS.me && GS.me.avatar ? " pic" : ""}">${GS.me && GS.me.avatar ? `<img src="${esc(GS.me.avatar)}" alt="" referrerpolicy="no-referrer">` : esc((x.email || "?")[0].toUpperCase())}</span>`, esc(name || x.email), name ? esc(x.email) : "Your Bilvo account", `<button class="btn sm" data-act="out">Sign out</button>`), "The account you sign in to Bilvo with.");
    }
  }

  function draw() {
    const x = ST.d; if (!x) return;
    const list = pages(x), want = cur(), id = list.some(([k]) => k === want) ? want : "account";
    const html = `${nav(list, id)}<div class="st-page"><div class="st-pin">${back()}${page(id, x)}</div></div>`;
    const box = $("setBody");
    if (box._h !== html) {
      const turned = box._page !== id;
      box.innerHTML = html; box._h = html; box._page = id;
      if (turned) { $("vSet").scrollTop = 0; const n = box.querySelector(".st-nav .on"); if (n && n.scrollIntoView && innerWidth <= 760) n.scrollIntoView({ block: "nearest", inline: "center" }); }
    }
  }
  // one Settings page to another: its own address (Back / Forward / reload land on it), no reload of the data
  ST.open = (id) => { const h = "#/settings/" + id; if (location.hash !== h) history.pushState(null, "", h); draw(); };

  async function load(force) {
    if (ST.busy || (!force && ST.d && Date.now() - ST.at < 15000)) return;
    ST.busy = true;
    const [r, c] = await Promise.all([api("/api/settings"), api("/api/credits")]);
    ST.busy = false;
    if (r.ok) { ST.d = r.d; ST.d.credits = c.ok && c.d ? c.d.credits : null; ST.at = Date.now(); }
  }
  ST.show = async (m) => {
    if (!ST.d) {
      $("setBody").innerHTML = `${nav(SECTIONS.filter(([id]) => !["mac", "domains", "design", "mcp"].includes(id) && (!window.BILVO_OSS || OSS_PAGES.includes(id))), cur())}
        <div class="st-page"><div class="st-pin"><section class="st-sec"><div class="st-h"><span class="dskel st-skelh"></span></div><div class="st-card dskel" style="height:180px"></div></section></div></div>`;
      $("setBody")._h = "";
    }
    await load(); draw();
    const q = /[?&]credits=([a-z0-9]+)/.exec(location.search);
    if (q) {
      history.replaceState(null, "", location.pathname + location.hash);
      if (q[1] === "wait") { toast("Payment received? Your credits appear here in a minute or two."); setTimeout(refresh, 30000); }
      else toast(`${n0(q[1])} credits added. Thank you!`);
    }
  };
  const refresh = async () => { await load(true); draw(); };
  const toast = (t) => { let el = $("dToast"); if (!el) { el = document.createElement("div"); el.id = "dToast"; el.className = "dtoast"; document.body.appendChild(el); } el.textContent = t; el.classList.add("on"); clearTimeout(el._t); el._t = setTimeout(() => el.classList.remove("on"), 3800); };

  // a hosting sign-in pop-up finished: show the new state
  window.addEventListener("message", (e) => { if (e.origin === location.origin && GS.popup && e.source === GS.popup && e.data && e.data.gsw === "hosting" && !$("vSet").hidden) {
    if (!e.data.ok && e.data.message) gsAlert(e.data.message, { title: "That didn't connect" }); refresh(); } });

  // ---------- connect pop-ups ----------
  function sheet(html) {
    const w = document.createElement("div"); w.className = "dlg-wrap gsd";
    w.innerHTML = `<div class="dlg st-dlg" role="dialog" aria-modal="true"><button class="ibtn st-x" aria-label="Close">✕</button>${html}</div>`;
    document.body.appendChild(w);
    const close = () => { w.remove(); document.removeEventListener("keydown", key, true); };
    const key = (e) => { if (e.key === "Escape") { e.preventDefault(); close(); } };
    document.addEventListener("keydown", key, true);
    w.querySelector(".st-x").onclick = close; w.onclick = (e) => { if (e.target === w) close(); };
    const q = (sel) => w.querySelector(sel);
    const err = (m) => { const el = q(".st-err"); if (el) { el.textContent = m; el.hidden = !m; } };
    return { w, q, close, err };
  }
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  // Stripe's own plan page (switch plan, card, invoices)
  async function openPortal(b) {
    b.disabled = true; b.innerHTML = `<span class="spin"></span> Opening…`;
    const r = await api("/api/settings/billing", { method: "POST" });
    if (r.ok && r.d.url && /^https:\/\/billing\.stripe\.com\//.test(r.d.url)) { location.href = r.d.url; return; }
    b.disabled = false; b.textContent = "Try again"; return gsAlert(r.d.error || "We couldn't open the plan page. Please try again in a minute.");
  }
  // a top-up pack: Stripe's own checkout page, then back to Plan & usage
  async function buyCredits(pack, b, auto) {
    const t = b && b.innerHTML; if (b) { b.disabled = true; b.innerHTML = `<span class="spin"></span> Opening…`; }
    const r = await api("/api/credits/buy", jpost({ pack, auto }));
    if (r.ok && r.d.url && /^https:\/\/checkout\.stripe\.com\//.test(r.d.url)) { location.href = r.d.url; return; }
    if (b) { b.disabled = false; b.innerHTML = t; }
    gsAlert((r.d && r.d.error) || "We couldn't open the payment page. Please try again in a minute.");
  }
  window.buyCredits = buyCredits; ST.credits = credits;          // ST.credits: the regression test draws the meter
  // auto top-up on / off, and how many times a month at most
  const autoMax = () => { const o = document.querySelector("#crMaxDd .vdd-m .on"); return o ? +o.dataset.v : (((ST.d && ST.d.credits) || {}).auto || {}).max || 2; };
  async function saveAuto(on, max) {
    const r = await api("/api/credits/auto", jpost({ on, max }));
    if (!r.ok) { gsAlert((r.d && r.d.message) || "That didn't save. Please try again."); return refresh(); }
    toast(on ? `Auto top-up on: at most ${max} time${max > 1 ? "s" : ""} a month.` : "Auto top-up off.");
    return refresh();
  }
  // the "at most … a month" dropdown (more than two choices = a custom dropdown)
  $("vSet").addEventListener("click", (e) => {
    const w = e.target.closest && e.target.closest("#crMaxDd"); if (!w) return;
    const m = w.querySelector(".vdd-m"), bt = w.querySelector(".vdd-b"), o = e.target.closest("[data-v]");
    const shut = () => { m.hidden = true; bt.setAttribute("aria-expanded", "false"); w.classList.remove("open"); };
    if (o) { shut(); return saveAuto(true, +o.dataset.v); }
    if (e.target.closest(".vdd-b")) { if (!m.hidden) return shut(); m.hidden = false; bt.setAttribute("aria-expanded", "true"); w.classList.add("open");
      const off = (ev) => { if (!w.contains(ev.target)) { shut(); document.removeEventListener("pointerdown", off, true); } }; document.addEventListener("pointerdown", off, true); }
  });
  $("vSet").addEventListener("change", async (e) => {
    if (!e.target.closest || !e.target.closest("#crAuto")) return;
    return saveAuto($("crAuto").checked, autoMax());
  });

  // Every AI tool's own sign-in, run in the customer's workspace (AI_INFO in app.js says how each one finishes)
  const INFO = (k) => (window.AI_INFO || {})[k] || { name: k, page: k, flow: "paste" };
  const OK_URL = /^https:\/\/(([a-z0-9-]+\.)*(claude\.ai|claude\.com|anthropic\.com|openai\.com|chatgpt\.com|cursor\.com|github\.com)|accounts\.google\.com)\//;
  async function connectAI(k, btn, after, mode) {
    const I = INFO(k), name = I.name;
    if (webOnly(ST.d && ST.d.ai)) return gsAlert("Here on the web, build with Bilvo AI from your plan, or add your own Anthropic API key in Settings → AI tools.", { title: "AI plans can't be connected here" });
    // a short-code sign-in shows the code FIRST and opens the maker's page from a button (2026-10-25: opening the tab
    // straight away left people on OpenAI's page with no idea where the code was); the other sign-ins open the tab at once
    const codeFlow = (k === "codex" && (mode || "code") === "code") || k === "copilot";
    const tab = codeFlow ? null : waitTab(name);                // a branded "getting ready" page until the sign-in link is ready
    const label = btn.textContent; btn.disabled = true; btn.innerHTML = `<span class="spin"></span> Getting ready…`;
    let r;
    for (let i = 0; i < 8; i++) {                               // a brand-new (or refreshed) workspace takes a minute
      r = await api("/api/settings/ai/connect", jpost({ ai: k, mode: mode || (k === "codex" ? "code" : undefined) }));
      // the Mac app: the workspace is awake and up to date now; it starts the sign-in itself when told it's the app
      // (2026-11-19, the owner's "It's just loading": Settings sits outside a site, so there is no open site's workspace here;
      // the account's own workspace is used, and a failure is an answer, never a spinner that never ends)
      const wid = (GS.ws && GS.ws.id) || (GS.me && GS.me.ws && GS.me.ws.id);
      if (r.d && r.d.error === "signin_off" && window.inMacApp && inMacApp() && wid) {
        try { r = await api(`/w/${wid}/api/connect`, jpost({ ai: k, mode: mode || (k === "codex" ? "code" : undefined), desktop: 1 })); } catch (e) { r = { ok: false, d: { error: "failed" } }; } }
      if (r.ok && (r.d.url || r.d.signed_in)) break;
      if (r.d && r.d.error === "busy") break;
      await wait(4000);
    }
    btn.disabled = false; btn.textContent = label;
    if (r.d && r.d.signed_in) { if (tab) tab.close(); toast(`${name} connected.`); if (window.tick) tick(); return after ? after() : refresh(); }
    if (!r.d || !r.d.url || !OK_URL.test(r.d.url)) {
      if (tab) tab.close();
      return gsAlert(`We couldn't start the ${name} sign-in. Please try again in a minute.`, { title: `${name} didn't connect` });
    }
    let link = r.d.url;
    if (codeFlow && r.d.code) return codeSheet(k, link, r.d.code, btn, after);
    if (tab) tab.location = link; else window.open(link, "_blank");
    const done = (d) => { d.close(); toast(`${name} connected.`); if (window.tick) tick(); if (after) after(); else refresh(); };
    if (I.flow === "link") {                                    // Cursor: approve on its page, nothing to paste back
      const d = sheet(`<h3>Connect ${name}</h3>
        <ol class="st-steps"><li>On ${I.page}'s page (it just opened in a new tab), sign in and approve. <button class="linkbtn st-again">Open it again</button></li>
        <li>Come back to this tab. It connects by itself.</li></ol>
        <p class="st-waitln"><span class="spin"></span><span>Waiting for ${I.page}…</span></p><p class="err st-err" hidden></p>`);
      d.q(".st-again").onclick = () => window.open(link, "_blank");
      let live = true; const close0 = d.close; d.close = () => { live = false; close0(); };
      d.q(".st-x").onclick = d.close; d.w.onclick = (e) => { if (e.target === d.w) d.close(); };
      for (let i = 0; live && i < 300; i++) {
        await wait(2000); if (!live) return;
        const s = await api("/api/settings/ai/status", jpost({}));
        if ((s.d.own || s.d.ais || {})[k]) return done(d);
        if (s.d.login_failed) { d.err("That sign-in didn't go through. Close this and click Connect again."); return; }
      }
      return live && d.err("The sign-in ran out. Close this and click Connect again.");
    }
    const paste = k !== "codex", claude = k === "claude";
    const d = sheet(`<h3>Connect ${name}</h3>
      <ol class="st-steps">
        <li>On ${I.page}'s page (it just opened in a new tab), sign in and click <b>${claude ? "Authorize" : "Continue"}</b>. <button class="linkbtn st-again">Open it again</button></li>
        ${claude ? `<li>Click <b>Copy Code</b>, then paste it here.</li>` : paste ? `<li>Copy the code it shows, then paste it here.</li>` : `<li>That tab then shows an error page. <b>This is normal.</b> Copy the full address from its address bar (it starts with 127.0.0.1) and paste it here.</li>`}
      </ol>
      <div class="paste-row"><input class="st-in" placeholder="${paste ? "Paste the code" : "Paste the address"}" autocomplete="off" spellcheck="false"><button class="btn sm light st-go">Connect</button></div>
      <p class="err st-err" hidden></p>
      ${claude ? `<div class="st-alt"><button class="linkbtn st-keyb">Have an Anthropic API key? Use it instead</button>
        <div class="st-key" hidden><p class="small dim">Usage is billed to your key by Anthropic. Bilvo never charges for it or shows the key again.</p>
        <div class="paste-row"><input class="st-kin" type="password" placeholder="sk-ant-…" autocomplete="off" spellcheck="false"><button class="btn sm light st-kgo">Use key</button></div></div></div>` : ""}`);
    d.q(".st-again").onclick = () => window.open(link, "_blank");
    const inp = d.q(".st-in"), go = d.q(".st-go");
    setTimeout(() => inp.focus(), 50);
    inp.onkeydown = (e) => { if (e.key === "Enter") go.click(); };
    inp.onpaste = () => setTimeout(() => go.click(), 50);
    go.onclick = async () => {
      const v = inp.value.trim(); d.err("");
      if (paste && !/^[A-Za-z0-9#_\-.~/]{20,400}$/.test(v)) return d.err(claude ? "That doesn't look like Claude's code. On Claude's page click Copy Code, then paste it here." : `That doesn't look like ${I.page}'s code. Copy the whole code, then paste it here.`);
      if (!paste && !/^https?:\/\/(127\.0\.0\.1|localhost):1455\/auth\/callback\?/.test(v)) return d.err("That's not the right address. Copy the address of the tab that says \"This site can't be reached\".");
      go.disabled = true; go.innerHTML = `<span class="spin"></span>`;
      if (!paste) {
        const x = await api("/api/settings/ai/callback", jpost({ url: v }));
        if (x.d && x.d.signed_in) return done(d);
        go.disabled = false; go.textContent = "Connect"; inp.value = "";
        return d.err(x.d && x.d.error === "denied" ? "Sign-in was cancelled. Close this and click Connect again." : "That sign-in didn't go through (each one works once). Close this and click Connect again.");
      }
      await api("/api/settings/ai/code", jpost({ code: v }));
      for (let i = 0; i < 24; i++) {
        await wait(1250);
        const s = await api("/api/settings/ai/status", jpost({}));
        if ((s.d.own || s.d.ais || {})[k]) return done(d);
        if (s.d.login_failed) break;
      }
      go.disabled = false; go.textContent = "Connect"; inp.value = "";
      d.err("That code didn't work (each one works once). We've made a fresh sign-in: click \"Open it again\", approve, and paste the new code.");
      const again = await api("/api/settings/ai/connect", jpost({ ai: k }));
      if (again.d && again.d.signed_in) return done(d);
      if (again.d && again.d.url) link = again.d.url;
    };
    const kb = d.q(".st-keyb");
    if (kb) kb.onclick = () => { kb.hidden = true; d.q(".st-key").hidden = false; d.q(".st-kin").focus(); };
    const kg = d.q(".st-kgo");
    if (kg) kg.onclick = async () => {
      const key = d.q(".st-kin").value.trim(); d.err("");
      if (!/^sk-ant-[A-Za-z0-9_\-]{20,300}$/.test(key)) return d.err("That doesn't look like an Anthropic API key. It starts with sk-ant-.");
      kg.disabled = true; kg.innerHTML = `<span class="spin"></span>`;
      const x = await api("/api/settings/ai/key", jpost({ key }));
      kg.disabled = false; kg.textContent = "Use key";
      if (!x.ok || x.d.error) return d.err(x.d.error === "rejected" ? "Anthropic didn't accept that key. Check it in your Claude Console." : "Couldn't check the key with Anthropic. Please try again.");
      done(d);
    };
  }

  // a short-code sign-in (ChatGPT, GitHub Copilot): the customer types the code on the maker's page and this connects by itself
  function codeSheet(k, link, code, btn, after) {
    const I = INFO(k), name = I.name, page = I.page;
    const d = sheet(`<h3>Connect ${name}</h3>
      <p class="st-lead">You'll sign in on ${page}'s page and type this code there.</p>
      <div class="st-code"><b class="st-codev">${esc(code)}</b><button class="btn sm st-copy">Copy</button></div>
      <ol class="st-steps">
        <li>Click the button below. It copies the code and opens ${page}'s page in a new tab.</li>
        <li>Sign in there and paste the code.</li>
        <li>Come back to this tab. It connects by itself.</li>
      </ol>
      <button class="btn grad st-open">Copy code &amp; open ${page}</button>
      <p class="st-waitln" hidden><span class="spin"></span><span>Waiting for you to enter the code on ${page}'s page. This connects by itself.</span></p>
      <p class="err st-err" hidden></p>
      ${k === "codex" ? `<div class="st-alt"><button class="linkbtn st-other">Code not working? Sign in another way</button></div>` : ""}`);
    let cur = code, live = true;
    const show = (c) => { cur = c; d.q(".st-codev").textContent = c; };
    const copy = async () => { try { await navigator.clipboard.writeText(cur); d.q(".st-copy").textContent = "Copied"; setTimeout(() => { const b = d.q(".st-copy"); if (b) b.textContent = "Copy"; }, 1600); } catch (e) {} };
    d.q(".st-copy").onclick = copy;
    d.q(".st-open").onclick = () => {                         // a click: the new tab is never blocked
      copy(); window.open(link, "_blank", "noopener");
      d.q(".st-open").textContent = `Open ${page}'s page again`; d.q(".st-open").classList.remove("grad"); d.q(".st-waitln").hidden = false;
    };
    const close0 = d.close; d.close = () => { live = false; close0(); };
    d.q(".st-x").onclick = d.close; d.w.onclick = (e) => { if (e.target === d.w) d.close(); };
    const other = d.q(".st-other"); if (other) other.onclick = () => { d.close(); connectAI("codex", btn, after, "browser"); };
    (async () => {
      for (let i = 0; live && i < 450; i++) {                  // the code lasts 15 minutes
        await wait(2000); if (!live) return;
        const s = await api("/api/settings/ai/status", jpost({}));
        if ((s.d.own || s.d.ais || {})[k]) { d.close(); toast(`${name} connected.`); if (window.tick) tick(); return after ? after() : refresh(); }
        if (s.d.login_code && s.d.login_code !== cur) { show(s.d.login_code); d.err("That code ran out, so here's a fresh one."); }
      }
      if (live) d.err("The code ran out. Close this and click Connect again.");
    })();
  }

  // Vercel / Netlify / GitHub: Bilvo's sign-in app when it's set up, otherwise a token from their own account
  const TOKEN_HOW = {
    vercel: ["Open your Vercel tokens page", "Click <b>Create</b>, name it <b>Bilvo</b>, pick <b>No expiration</b> and click <b>Create Token</b>.", "Copy the token and paste it here."],
    netlify: ["Open your Netlify access tokens page", "Click <b>New access token</b>, name it <b>Bilvo</b>, pick <b>No expiration</b> and click <b>Generate token</b>.", "Copy the token and paste it here."],
    cloudflare: ["Open your Cloudflare API tokens page", "Click <b>Create Token</b>, then <b>Create Custom Token</b>. Name it <b>Bilvo</b>, add the permission <b>Account → Cloudflare Pages → Edit</b>, click <b>Continue to summary</b> and <b>Create Token</b>.", "Copy the token and paste it here."],
    github: ["Open GitHub's new token page", "Tick <b>repo</b> (so backups can be private), set <b>Expiration</b> to <b>No expiration</b> and click <b>Generate token</b>.", "Copy the token (starts with ghp_) and paste it here."],
  };
  async function connectHosting(p, after) {
    if (p === "ftp") return window.connectFtp ? connectFtp(after) : null;     // a login form, not a token
    let v = ST.d && ST.d.hosting && ST.d.hosting[p];
    // not known yet: the sign-in window opens now, while the click still counts (Safari blocks pop-ups opened after a wait)
    const pre = v || p === "cloudflare" ? null : window.open("", "gsw_oauth", "width=620,height=760");   // Cloudflare: always a pasted token
    if (!v) { const r = await api("/api/settings").catch(() => null); if (r && r.ok) { ST.d = r.d; ST.at = Date.now(); } v = ST.d && ST.d.hosting && ST.d.hosting[p]; if (!r) gsAlert("Couldn't reach the server. Try again."); }
    if (!v || !v.oauth) { if (pre) pre.close(); if (!v) return; }
    if (v.oauth) { const u = `${P}/oauth/${encodeURIComponent(p)}/start`; if (pre) pre.location.href = u; GS.popup = pre || window.open(u, "gsw_oauth", "width=620,height=760"); return; }
    const how = TOKEN_HOW[p];
    const d = sheet(`<h3>Connect ${esc(v.label)}</h3>
      <p class="small dim">Takes about a minute. The token lets Bilvo publish sites to your own ${esc(v.label.replace(" Pages", ""))} account.</p>
      <p class="st-safe">🔒 <b>Encrypted and secure.</b> Your token is locked with AES-256 encryption as soon as you connect, kept only on Bilvo's server, never shown again, never shared with the AI, and used only to publish your site.</p>
      <ol class="st-steps"><li><a href="${/^https?:\/\//i.test(v.token_page || "") ? esc(v.token_page) : "#"}" target="_blank" rel="noopener">${how[0]} ${IC.ext}</a></li><li>${how[1]}</li><li>${how[2]}</li></ol>
      <div class="paste-row"><input class="st-in" type="password" placeholder="Paste the token" autocomplete="off" spellcheck="false"><button class="btn sm light st-go">Connect</button></div>
      <p class="err st-err" hidden></p>`);
    const inp = d.q(".st-in"), go = d.q(".st-go");
    setTimeout(() => inp.focus(), 50);
    inp.onkeydown = (e) => { if (e.key === "Enter") go.click(); };
    go.onclick = async () => {
      const token = inp.value.trim(); d.err("");
      if (token.length < 20) return d.err("Paste the whole token.");
      go.disabled = true; go.innerHTML = `<span class="spin"></span>`;
      const r = await api(`/api/hosting/${encodeURIComponent(p)}/token`, jpost({ token })).catch(() => null);
      go.disabled = false; go.textContent = "Connect";
      if (!r) return d.err("Couldn't reach the server. Try again.");
      if (!r.ok) return d.err(r.d.error || "That didn't work. Please try again.");
      d.close(); toast(`${v.label} connected${r.d.name ? " as " + r.d.name : ""}.`);
      if (after) after();
    };
  }
  window.connectHosting = connectHosting; window.connectAI = connectAI;

  $("vSet").addEventListener("click", async (e) => {
    const j = e.target.closest("[data-sec]");
    if (j) { if (e.metaKey || e.ctrlKey || e.shiftKey) return; e.preventDefault(); return ST.open(j.dataset.sec); }
    const c = e.target.closest("[data-on]");
    if (c) return connectHosting(c.dataset.on, refresh);
    const off = e.target.closest("[data-off]");
    if (off) {
      const p = off.dataset.off, label = (ST.d.hosting[p] || {}).label || p;
      if (!(await gsConfirm(`Sites you already published there stay online. To publish there again, connect it again.`, { title: `Disconnect ${label}?`, yes: "Disconnect", danger: true }))) return;
      await api(`/api/hosting/${p}/disconnect`, { method: "POST" }); toast(`${label} disconnected.`); return refresh();
    }
    const rm = e.target.closest("[data-domrm]");
    if (rm) {
      const dom = rm.dataset.domrm;
      if (!(await gsConfirm("The site goes back to its free address. You can connect the domain again any time.", { title: `Remove ${dom}?`, yes: "Remove domain", danger: true }))) return;
      rm.disabled = true; rm.textContent = "Removing…";
      const r = await api("/api/domain/remove", jpost({ domain: dom }));
      if (!r.ok) { rm.disabled = false; rm.textContent = "Remove"; toast((r.d && r.d.error) || "Couldn't remove it. Try again."); return; }
      toast(`${dom} removed.`); return refresh();
    }
    const aiB = e.target.closest("[data-ai]");
    if (aiB) return connectAI(aiB.dataset.ai, aiB);
    const aiOff = e.target.closest("[data-aioff]");
    if (aiOff) {
      const k = aiOff.dataset.aioff, name = INFO(k).name;
      if (!(await gsConfirm(`Bilvo signs out of ${name} in your workspace. Your sites stay as they are, and you can connect again any time.`, { title: `Disconnect ${name}?`, yes: "Disconnect", danger: true }))) return;
      aiOff.disabled = true; aiOff.textContent = "Disconnecting…";
      const r = await api("/api/settings/ai/disconnect", jpost({ ai: k }));
      if (!r.ok) gsAlert(r.d.error === "ai_busy" ? `${name} is working on your site right now. Disconnect it when it's done.` : "That didn't work. Please try again.");
      else toast(`${name} disconnected.`);
      return refresh();
    }
    const b = e.target.closest("[data-act]"); if (!b) return;
    const act = b.dataset.act;
    if (act === "reload") return refresh();
    if (act === "new") return go("#/new");
    if (act === "out") { await api("/api/signout", { method: "POST" }); return location.reload(); }
    if (act === "macpair") {
      if (!inApp()) return;
      b.disabled = true; b.innerHTML = `<span class="spin"></span> Setting up…`;
      const r = await api("/api/local/pair", { method: "POST" });
      if (!r.ok || !r.d.token) { b.disabled = false; b.textContent = "Build on this Mac"; return gsAlert("That didn't work. Please try again."); }
      window.webkit.messageHandlers.bilvo.postMessage({ type: "pair", workspace: r.d.workspace, token: r.d.token, link: r.d.link, env: r.d.env });
      toast("Starting Bilvo on this Mac…"); return refresh();
    }
    if (act === "macoff") {
      if (!(await gsConfirm("Bilvo builds on our server again. The sites you made on your Mac stay on your Mac.", { title: "Build on the server instead?", yes: "Switch to the server" }))) return;
      b.disabled = true;
      const r = await api("/api/local/unpair", { method: "POST" });
      if (!r.ok) { b.disabled = false; return gsAlert("That didn't work. Please try again."); }
      if (inApp()) window.webkit.messageHandlers.bilvo.postMessage({ type: "unpaired" });
      toast("Building on the server again."); return refresh();
    }
    if (act === "cancelplan") return cancelBox();
    if (act === "resumeplan") {
      b.disabled = true; b.innerHTML = `<span class="spin"></span>`;
      const r = await api("/api/settings/plan/resume", jpost({}));
      if (!r.ok || !r.d.ok) { b.disabled = false; b.textContent = "Keep my plan"; return gsAlert((r.d && r.d.error) || "That didn't go through. Please try again in a minute."); }
      toast("You're keeping your plan. Nothing changes."); return refresh();
    }
    if (act === "portal") return openPortal(b);
    if (act === "keyon") {                 // an API key, without going through a plan sign-in (2026-11-09)
      const d = sheet(`<h3>Use an Anthropic API key</h3>
        <p class="st-lead">Claude then builds with your key. Usage is billed to your key by Anthropic. Bilvo never charges for it or shows the key again.</p>
        <p class="small dim">Get a key in your <a href="https://console.anthropic.com/settings/keys" target="_blank" rel="noopener">Claude Console</a>. It starts with sk-ant-.</p>
        <div class="paste-row"><input class="st-kin" type="password" placeholder="sk-ant-…" autocomplete="off" spellcheck="false"><button class="btn sm light st-kgo">Save key</button></div>
        <p class="err st-err" hidden></p>`);
      const inp = d.q(".st-kin"), kg = d.q(".st-kgo");
      setTimeout(() => inp.focus(), 50);
      inp.onkeydown = (e) => { if (e.key === "Enter") kg.click(); };
      kg.onclick = async () => {
        const key = inp.value.trim(); d.err("");
        if (!/^sk-ant-[A-Za-z0-9_\-]{20,300}$/.test(key)) return d.err("That doesn't look like an Anthropic API key. It starts with sk-ant-.");
        kg.disabled = true; kg.innerHTML = `<span class="spin"></span>`;
        const x = await api("/api/settings/ai/key", jpost({ key }));
        kg.disabled = false; kg.textContent = "Save key";
        if (!x.ok || x.d.error) return d.err(x.d.error === "rejected" ? "Anthropic didn't accept that key. Check it in your Claude Console."
          : x.d.error === "busy" || x.d.error === "starting" ? "Your workspace is starting. Please try again in a minute." : "Couldn't check the key with Anthropic. Please try again.");
        d.close(); toast("API key saved. Claude builds with it now."); if (window.tick) tick(); return refresh();
      };
      return;
    }
    if (act === "gomac") return ST.open("mac");
    if (act === "gocr") return ST.open("plan");
    if (act === "buycr" || act === "crpick") return packBox(+b.dataset.pack || 1000);     // a small confirm box first, then Stripe
    if (act === "back") return go(GS.setFrom || "#/");
    if (act === "limit") {                 // a hard monthly limit on their own API key (2026-11-10)
      const L = (ST.d && ST.d.ai && ST.d.ai.own_limit) || {};
      const d = sheet(`<h3>Monthly spending limit</h3>
        <p class="st-lead">Your API key never spends more than this in a calendar month through Bilvo. When it's reached, the AI stops and tells you; editing by hand keeps working.</p>
        <div class="paste-row"><input class="st-kin" type="number" min="1" max="10000" step="1" placeholder="e.g. 20" value="${L.month_cap != null ? L.month_cap : ""}"><button class="btn sm light st-kgo">Save</button></div>
        <p class="small dim">In US dollars. Leave empty for no limit.</p><p class="err st-err" hidden></p>`);
      const inp = d.q(".st-kin"), kg = d.q(".st-kgo");
      setTimeout(() => inp.focus(), 50);
      inp.onkeydown = (e) => { if (e.key === "Enter") kg.click(); };
      kg.onclick = async () => {
        const v = inp.value.trim(); d.err("");
        if (v && !(Number(v) >= 1 && Number(v) <= 10000)) return d.err("Enter an amount from $1 to $10,000, or leave it empty.");
        kg.disabled = true; kg.innerHTML = `<span class="spin"></span>`;
        const x = await api("/api/settings/ai/limit", jpost({ usd: v ? Number(v) : null }));
        kg.disabled = false; kg.textContent = "Save";
        if (!x.ok || x.d.error) return d.err(x.d.error === "asleep" ? "Your workspace is asleep. Open a site, then try again." : "Couldn't save the limit. Please try again.");
        d.close(); toast(v ? "Limit saved: $" + Number(v) + " a month." : "Limit removed."); return refresh();
      };
      return;
    }
    if (act === "keyoff") {
      if (!(await gsConfirm("Claude then uses your plan sign-in, if you have one, or asks you to connect again.", { title: "Remove your API key?", yes: "Remove key", danger: true }))) return;
      await api("/api/settings/ai/key", jpost({ key: "" }));
      return refresh();
    }
    if (act === "unsoff") {
      if (!(await gsConfirm("Bilvo stops picking photos from your Unsplash account. Photos already on your sites stay.", { title: "Disconnect Unsplash?", yes: "Disconnect", danger: true }))) return;
      await api("/api/unsplash/disconnect", { method: "POST" }); toast("Unsplash disconnected."); return refresh();
    }
    if (act === "unson") {   // the Unsplash card lives in the site's chat
      go("#/site"); GS.unsDismissed = false; GS.unsForce = true; GS.unsStage = "start";
      setTimeout(() => { if (window.setPanel) setPanel("chat"); document.body.classList.remove("chat-folded"); if (GS.me) renderUnsplash(GS.me); }, 600);
    }
  });
})();
