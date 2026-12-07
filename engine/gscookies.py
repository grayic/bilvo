"""Cookie banner (2026-11-08: "the site has no cookies or gdpr info … we need a ready block for this too").

A site-wide setting (Site settings → Cookie banner), not a section: when it's on, every published page gets
  - a tiny script at the very top of <head> that tells Google tags "no consent yet" (Google Consent Mode v2),
  - the banner (built by a small script from the settings, so nothing shows once a visitor has chosen),
  - custom code marked "after the visitor accepts analytics / marketing" kept switched off (type="text/plain")
    until the visitor says yes.
Accept and Reject look the same (GDPR: saying no must be as easy as saying yes). The choice is kept in the visitor's
browser for 12 months; a small cookie button in the corner (or any link to #cookie-settings) opens it again.
Only the published copy is changed (gssettings.publish), never the site's own files or the editor.
"""
import json
import gshtml                                     # the real end of <head> / <body> (2026-11-15)
import re

HEX_RE = re.compile(r"^#[0-9a-fA-F]{6}$")
URL_RE = re.compile(r"^(?:/(?!/)[\w\-./%~#?=&]*|https?://[^\s\"'<>]+|[\w\-./]+\.html)$")
KINDS = ("analytics", "marketing")

DEFAULTS = {
    "on": False, "style": "bar", "theme": "light", "color": "#111111",
    "title": "We value your privacy",
    "text": "We use cookies to make this site work. With your OK, we also use them to see how the site is used and to improve our ads.",
    "accept": "Accept all", "reject": "Reject all", "choose": "Choose", "save": "Save choices",
    "policy": "", "policy_label": "Cookie policy",
    "analytics": True, "marketing": True, "corner": True,
}
LIMITS = {"title": 80, "text": 400, "accept": 30, "reject": 30, "choose": 30, "save": 30, "policy_label": 40, "policy": 300}
BAD = "Something in the cookie banner settings wasn't right. Reload and try again."


def load(raw):
    """settings.json's "cookies" → a full, safe config."""
    c = dict(DEFAULTS)
    if isinstance(raw, dict):
        for k, v in raw.items():
            if k in DEFAULTS and type(v) is type(DEFAULTS[k]): c[k] = v
    if c["style"] not in ("bar", "box"): c["style"] = "bar"
    if c["theme"] not in ("light", "dark"): c["theme"] = "light"
    if not HEX_RE.match(c["color"]): c["color"] = DEFAULTS["color"]
    for k, n in LIMITS.items(): c[k] = re.sub(r"\s+", " ", str(c[k])).strip()[:n]
    for k in ("title", "text", "accept", "reject", "choose", "save", "policy_label"):
        if not c[k] and k != "title": c[k] = DEFAULTS[k]
    if c["policy"] and not URL_RE.match(c["policy"]): c["policy"] = ""
    return c


def clean(d):
    """The settings window's change → the stored config (raises ValueError with words for the customer)."""
    if not isinstance(d, dict): raise ValueError(BAD)
    if isinstance(d.get("color"), str) and re.match(r"^#?[0-9a-fA-F]{3}$", d["color"].strip()):      # #0a7 → #00aa77
        h = d["color"].strip().lstrip("#"); d = {**d, "color": "#" + "".join(x * 2 for x in h)}
    if isinstance(d.get("color"), str) and re.match(r"^[0-9a-fA-F]{6}$", d["color"].strip()): d = {**d, "color": "#" + d["color"].strip()}
    for k, v in d.items():
        if k not in DEFAULTS or type(v) is not type(DEFAULTS[k]): raise ValueError(BAD)
    if "color" in d and not HEX_RE.match(d["color"]): raise ValueError("The button colour should look like #1A2B3C.")
    p = str(d.get("policy") or "").strip()
    if p and not URL_RE.match(p): raise ValueError("The policy link should be a page on your site, like /privacy, or a full https:// address.")
    for k, n in LIMITS.items():
        if len(str(d.get(k) or "")) > n: raise ValueError("The cookie banner's “%s” can be up to %d characters." % (k.replace("_", " "), n))
    return load(d)


def _fg(hexc):
    """Black or white text on a button of this colour (whichever reads better)."""
    r, g, b = (int(hexc[i:i + 2], 16) / 255 for i in (1, 3, 5))
    lin = lambda x: x / 12.92 if x <= 0.03928 else ((x + 0.055) / 1.055) ** 2.4
    L = 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b)
    return "#111111" if (L + 0.05) / 0.05 > 1.05 / (L + 0.05) else "#ffffff"


HEAD_JS = ("window.dataLayer=window.dataLayer||[];function gtag(){dataLayer.push(arguments)}(function(){var c=null;"
           "try{c=JSON.parse(localStorage.getItem('gs-consent')||'null')}catch(e){}var ok=c&&c.v===1&&Date.now()-c.t<31536e6,"
           "a=ok&&c.a?'granted':'denied',m=ok&&c.m?'granted':'denied';gtag('consent','default',{analytics_storage:a,ad_storage:m,"
           "ad_user_data:m,ad_personalization:m,functionality_storage:'granted',security_storage:'granted',wait_for_update:500})})();")

CSS = """
.gs-ck{position:fixed;z-index:2147483000;bottom:16px;left:16px;right:16px;margin:0 auto;max-width:1080px;box-sizing:border-box;
 background:var(--gs-ck-bg);color:var(--gs-ck-fg);border:1px solid var(--gs-ck-line);border-radius:16px;
 box-shadow:0 12px 40px rgba(0,0,0,.14),0 2px 6px rgba(0,0,0,.06);padding:18px 20px;font:inherit;font-size:14px;line-height:1.5;
 display:flex;gap:16px 24px;align-items:center;animation:gs-ck-in .35s cubic-bezier(.2,.8,.2,1)}
.gs-ck *{box-sizing:border-box;font:inherit;color:inherit;letter-spacing:normal;text-transform:none}
.gs-ck[data-style=box]{right:auto;max-width:400px;flex-direction:column;align-items:stretch}
.gs-ck-t{flex:1;min-width:0}
.gs-ck-h{display:block;font-weight:600;font-size:15px;margin:0 0 4px}
.gs-ck-p{margin:0;opacity:.82}
.gs-ck-p a{text-decoration:underline;text-underline-offset:2px;opacity:1}
.gs-ck-b{display:flex;gap:8px;flex-wrap:wrap;flex-shrink:0}
.gs-ck[data-style=box] .gs-ck-b{display:grid;grid-template-columns:1fr 1fr}
.gs-ck[data-style=box] .gs-ck-b .gs-ck-o{grid-column:1/-1}
.gs-ck button{appearance:none;cursor:pointer;border-radius:10px;padding:10px 16px;font-weight:600;font-size:14px;line-height:1.2;
 border:1px solid var(--gs-ck-btn);background:var(--gs-ck-btn);color:var(--gs-ck-btnfg);white-space:nowrap;transition:opacity .15s}
.gs-ck button:hover{opacity:.88}
.gs-ck button:focus-visible{outline:2px solid var(--gs-ck-btn);outline-offset:2px}
.gs-ck button.gs-ck-o{background:transparent;color:var(--gs-ck-fg);border-color:var(--gs-ck-line2)}
.gs-ck-c{display:none;flex-direction:column;gap:2px;width:100%;margin:2px 0 4px}
.gs-ck.gs-ck-more{flex-direction:column;align-items:stretch}
.gs-ck.gs-ck-more .gs-ck-c{display:flex}
.gs-ck-r{display:flex;align-items:center;justify-content:space-between;gap:16px;padding:10px 0;border-top:1px solid var(--gs-ck-line)}
.gs-ck-r b{display:block;font-weight:600}.gs-ck-r i{display:block;font-style:normal;opacity:.7;font-size:13px}
.gs-ck-sw{position:relative;flex-shrink:0;width:40px;height:24px}
.gs-ck-sw input{position:absolute;inset:0;opacity:0;margin:0;cursor:pointer}
.gs-ck-sw span{position:absolute;inset:0;border-radius:99px;background:var(--gs-ck-line2);transition:background .15s;pointer-events:none}
.gs-ck-sw span:after{content:"";position:absolute;top:3px;left:3px;width:18px;height:18px;border-radius:50%;background:#fff;transition:transform .15s;box-shadow:0 1px 2px rgba(0,0,0,.2)}
.gs-ck-sw input:checked+span{background:var(--gs-ck-btn)}
.gs-ck-sw input:checked+span:after{transform:translateX(16px)}
.gs-ck-sw input:disabled{cursor:default}.gs-ck-sw input:disabled+span{opacity:.5}
.gs-ck-sw input:focus-visible+span{outline:2px solid var(--gs-ck-btn);outline-offset:2px}
.gs-ck-fab{position:fixed;z-index:2147482999;left:16px;bottom:16px;width:44px;height:44px;border-radius:50%;cursor:pointer;
 display:grid;place-items:center;background:var(--gs-ck-bg);color:var(--gs-ck-fg);border:1px solid var(--gs-ck-line);
 box-shadow:0 4px 16px rgba(0,0,0,.12);padding:0}
.gs-ck-fab svg{width:22px;height:22px}
.gs-ck{max-height:calc(100vh - 32px);max-height:calc(100dvh - 32px);overflow-y:auto;overscroll-behavior:contain;bottom:max(16px,env(safe-area-inset-bottom))}
.gs-ck-fab{bottom:max(16px,env(safe-area-inset-bottom))}
.gs-ck-p,.gs-ck-r b,.gs-ck-r i{overflow-wrap:anywhere}
.gs-ck button{min-height:44px}
@media (max-width:900px){.gs-ck[data-style=bar]{flex-direction:column;align-items:stretch}
 .gs-ck[data-style=bar] .gs-ck-b{display:flex}.gs-ck[data-style=bar] .gs-ck-b button{flex:1 1 0}}
@keyframes gs-ck-in{from{opacity:0;transform:translateY(12px)}to{opacity:1;transform:none}}
@media (max-width:640px){.gs-ck,.gs-ck[data-style=box]{left:10px;right:10px;bottom:max(10px,env(safe-area-inset-bottom));max-height:calc(100dvh - 20px);max-width:none;flex-direction:column;align-items:stretch;padding:16px}
 .gs-ck-b,.gs-ck[data-style=bar] .gs-ck-b{display:grid;grid-template-columns:1fr 1fr}.gs-ck-b .gs-ck-o{grid-column:1/-1}.gs-ck-fab{left:10px;bottom:max(10px,env(safe-area-inset-bottom))}
 .gs-ck button{white-space:normal}}
@media (max-width:340px){.gs-ck-b,.gs-ck[data-style=bar] .gs-ck-b{grid-template-columns:1fr}}
@media (max-height:520px) and (orientation:landscape){.gs-ck{padding:12px 16px;gap:10px}.gs-ck-h{margin:0}.gs-ck-r{padding:6px 0}}
@media (prefers-reduced-motion:reduce){.gs-ck{animation:none}}
@media print{.gs-ck,.gs-ck-fab{display:none}}
"""

RUNTIME = r"""(function(){var C=window.GSCK,d=document,K='gs-consent',Y=31536e6,box=null,fab=null;if(!C)return;
function get(){try{var v=JSON.parse(localStorage.getItem(K)||'null');if(v&&v.v===1&&Date.now()-v.t<Y)return v}catch(e){}return null}
function gt(c){var g={analytics_storage:c.a?'granted':'denied',ad_storage:c.m?'granted':'denied',ad_user_data:c.m?'granted':'denied',ad_personalization:c.m?'granted':'denied'};if(typeof window.gtag==='function')window.gtag('consent','update',g)}
function ok(k,c){return k==='analytics'?!!c.a:k==='marketing'?!!c.m:false}
function run(c){var q=[].slice.call(d.querySelectorAll('script[type="text/plain"][data-gs-consent]')).filter(function(s){return ok(s.getAttribute('data-gs-consent'),c)});
(function next(){var s=q.shift();if(!s)return;var n=d.createElement('script'),wait=false;
for(var i=0;i<s.attributes.length;i++){var a=s.attributes[i];if(a.name!=='type'&&a.name!=='data-gs-consent'&&a.name!=='data-gs-type')n.setAttribute(a.name,a.value)}
var t=s.getAttribute('data-gs-type');if(t)n.type=t;if(n.src){n.async=s.hasAttribute('async');if(!n.async&&!s.hasAttribute('defer')){wait=true;n.onload=n.onerror=next}}else n.text=s.text;
s.parentNode.replaceChild(n,s);if(!wait)next()})();
d.querySelectorAll('[data-gs-consent][data-gs-src]').forEach(function(f){if(ok(f.getAttribute('data-gs-consent'),c)){f.setAttribute('src',f.getAttribute('data-gs-src'));f.removeAttribute('data-gs-src')}})}
function wipe(c){var pre=[];if(!c.a)pre=pre.concat(['_ga','_gid','_gat','_hj','_clck','_clsk','_pk_','mp_','ajs_','__hs','hubspotutk']);if(!c.m)pre=pre.concat(['_fbp','_fbc','_gcl','_ttp','_tt_','_pin','_uet','li_','bcookie','_scid']);
var h=location.hostname.split('.'),doms=[''];for(var i=0;i<h.length-1;i++)doms.push(';domain=.'+h.slice(i).join('.'));
d.cookie.split(';').forEach(function(x){var k=x.split('=')[0].trim();if(pre.some(function(p){return k.indexOf(p)===0}))doms.forEach(function(dm){d.cookie=k+'=;expires=Thu, 01 Jan 1970 00:00:00 GMT;path=/'+dm})})}
function el(t,cl,tx){var e=d.createElement(t);if(cl)e.className=cl;if(tx!=null)e.textContent=tx;return e}
function vars(e){e.style.setProperty('--gs-ck-bg',C.bg);e.style.setProperty('--gs-ck-fg',C.fg);e.style.setProperty('--gs-ck-line',C.line);e.style.setProperty('--gs-ck-line2',C.line2);e.style.setProperty('--gs-ck-btn',C.btn);e.style.setProperty('--gs-ck-btnfg',C.btnfg)}
function save(c,prev){c.v=1;c.t=Date.now();try{localStorage.setItem(K,JSON.stringify(c))}catch(e){}close();gt(c);
if(prev&&((prev.a&&!c.a)||(prev.m&&!c.m))){wipe(c);location.reload();return}run(c);corner();if(fab&&back)fab.focus()}
var back=false;function close(){if(box){back=box.contains(d.activeElement);box.remove();box=null}}
function corner(){if(!C.corner||fab||!get())return;fab=el('button','gs-ck-fab');fab.type='button';fab.setAttribute('aria-label',C.l_set);fab.title=C.l_set;
fab.innerHTML='<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 12a9 9 0 1 1-9-9 3 3 0 0 0 3 3 3 3 0 0 0 3 3 3 3 0 0 0 3 3z"/><circle cx="9" cy="10" r=".9" fill="currentColor"/><circle cx="14.5" cy="15" r=".9" fill="currentColor"/><circle cx="8.5" cy="15.5" r=".6" fill="currentColor"/></svg>';
vars(fab);fab.onclick=function(){open(true)};d.body.appendChild(fab)}
function sw(id,on,dis){var w=el('span','gs-ck-sw'),i=el('input');i.type='checkbox';i.id=id;i.checked=on;i.disabled=!!dis;w.appendChild(i);w.appendChild(el('span'));return w}
function open(more){close();var prev=get(),cats=[];if(C.analytics)cats.push(['a','analytics']);if(C.marketing)cats.push(['m','marketing']);
box=el('div','gs-ck');box.setAttribute('role','dialog');box.setAttribute('aria-label',C.title||'Cookies');box.setAttribute('data-style',C.style);vars(box);
var t=el('div','gs-ck-t');if(C.title)t.appendChild(el('strong','gs-ck-h',C.title));var p=el('p','gs-ck-p',C.text+' ');
if(C.policy){var a=el('a',null,C.policy_label);a.href=C.policy;p.appendChild(a)}t.appendChild(p);box.appendChild(t);
var cw=el('div','gs-ck-c'),L={n:C.l_n,a:C.l_a,m:C.l_m};var r0=el('div','gs-ck-r'),x0=el('span');x0.appendChild(el('b',null,L.n[0]));x0.appendChild(el('i',null,L.n[1]));r0.appendChild(x0);r0.appendChild(sw('gs-ck-n',true,true));cw.appendChild(r0);
cats.forEach(function(k){var r=el('div','gs-ck-r'),x=el('label');x.htmlFor='gs-ck-'+k[0];x.appendChild(el('b',null,L[k[0]][0]));x.appendChild(el('i',null,L[k[0]][1]));r.appendChild(x);r.appendChild(sw('gs-ck-'+k[0],prev?!!prev[k[0]]:false));cw.appendChild(r)});
box.appendChild(cw);var b=el('div','gs-ck-b'),bA=el('button',null,C.accept),bR=el('button',null,C.reject),bC=el('button','gs-ck-o',C.choose);[bA,bR,bC].forEach(function(x){x.type='button'});
bA.onclick=function(){save({a:true,m:true},prev)};bR.onclick=function(){save({a:false,m:false},prev)};
bC.onclick=function(){if(!box.classList.contains('gs-ck-more')){box.classList.add('gs-ck-more');bC.textContent=C.save;var f=box.querySelector('.gs-ck-c input:not(:disabled)');if(f)f.focus();return}
var ga=d.getElementById('gs-ck-a'),gm=d.getElementById('gs-ck-m');save({a:!!(ga&&ga.checked),m:!!(gm&&gm.checked)},prev)};
b.appendChild(bR);b.appendChild(bA);if(cats.length)b.appendChild(bC);box.appendChild(b);d.body.appendChild(box);
if(more&&cats.length){box.classList.add('gs-ck-more');bC.textContent=C.save}if(more){box.tabIndex=-1;box.style.outline='none';box.focus()}}
d.addEventListener('click',function(e){var a=e.target.closest&&e.target.closest('a[href$="#cookie-settings"],[data-gs-cookies]');if(a){e.preventDefault();open(true)}});
window.gsCookies={open:function(){open(true)},get:get};
function go(){var c=get();if(c){run(c);corner()}else open(false)}
if(d.readyState==='loading')d.addEventListener('DOMContentLoaded',go);else go()})();"""

LABELS = {   # the choice rows' words (English; a site in another language can still change the main texts)
    "l_n": ["Necessary", "Needed for the site to work. Always on."],
    "l_a": ["Analytics", "Helps us see how visitors use the site."],
    "l_m": ["Marketing", "Used to show and measure ads."],
    "l_set": "Cookie settings",
}


def _cfg(c, rel=""):
    dark = c["theme"] == "dark"
    out = {k: c[k] for k in ("style", "title", "text", "accept", "reject", "choose", "save", "policy_label", "analytics", "marketing", "corner")}
    pol = c["policy"]
    if pol and pol.endswith(".html") and not pol.startswith(("/", "http")):      # a page of the site: a link from this page's folder
        import posixpath                                                          # (to the .html file: works on every host, FTP too)
        pol = posixpath.relpath(pol, posixpath.dirname(rel) or ".")
    out["policy"] = pol
    out.update(bg="#18181b" if dark else "#ffffff", fg="#fafafa" if dark else "#18181b",
               line="rgba(255,255,255,.12)" if dark else "rgba(0,0,0,.09)", line2="rgba(255,255,255,.28)" if dark else "rgba(0,0,0,.22)",
               btn=c["color"], btnfg=_fg(c["color"]))
    out.update(LABELS)
    return out


def _js_json(o): return json.dumps(o, ensure_ascii=False).replace("<", "\\u003c").replace(">", "\\u003e").replace("\u2028", "\\u2028").replace("\u2029", "\\u2029")


SCRIPT_TAG = re.compile(r"<script\b([^>]*)>", re.I)
IFRAME_TAG = re.compile(r"<iframe\b([^>]*?)\ssrc=([\"'])(.*?)\2", re.I | re.S)


def gate(code, kind):
    """Custom code that waits for consent: its scripts become inert (type="text/plain") and its iframes lose their src
    until the visitor accepts that kind of cookies (the runtime switches them on)."""
    if kind not in KINDS: return code
    def one(m):
        a = m.group(1)
        t = re.search(r"\stype\s*=\s*([\"'])(.*?)\1", a, re.I)
        if t and t.group(2).strip().lower() not in ("", "text/javascript", "application/javascript", "module"): return m.group(0)
        keep = (' data-gs-type="module"' if t and t.group(2).strip().lower() == "module" else "")
        a = re.sub(r"\stype\s*=\s*([\"']).*?\1", "", a, flags=re.I)
        return '<script type="text/plain" data-gs-consent="%s"%s%s>' % (kind, keep, a)
    code = SCRIPT_TAG.sub(one, code)
    code = IFRAME_TAG.sub(lambda m: '<iframe%s data-gs-consent="%s" data-gs-src=%s%s%s' % (m.group(1), kind, m.group(2), m.group(3), m.group(2)), code)
    return code


def inject(t, c, rel=""):
    """One published page → the same page with the banner (only when the banner is on)."""
    if not c.get("on") or 'id="gs-ck-js"' in t: return t
    head = '<script id="gs-ck-head">%s</script>' % HEAD_JS
    m = re.search(r"<head\b[^>]*>", t, re.I)
    if m:
        cs = re.search(r"<meta[^>]+charset[^>]*>", t[m.end():m.end() + 2000], re.I)        # after the charset line if there is one
        at = m.end() + (cs.end() if cs else 0)
        t = t[:at] + "\n" + head + t[at:]
    else: t = head + t
    tail = '<style id="gs-ck-style">%s</style>\n<script id="gs-ck-js">window.GSCK=%s;%s</script>' % (CSS.strip(), _js_json(_cfg(c, rel)), RUNTIME)
    t = gshtml.before_body_end(t, tail + "\n") if gshtml.has_body_end(t) else t + tail
    return t


TRACKERS = re.compile(r"googletagmanager|google-analytics|gtag\(|fbq\(|connect\.facebook\.net|static\.hotjar|clarity\.ms|analytics\.tiktok|ttq\.|snap\.licdn|_linkedin_partner|pintrk|s\.pinimg\.com/ct|plausible\.io|cdn\.segment|mixpanel|js\.hs-scripts|js\.hs-analytics|sc-static\.net|bat\.bing", re.I)


def looks_tracking(code): return bool(TRACKERS.search(code or ""))


if __name__ == "__main__":       # the AI's way in:  python3 gscookies.py <site> on|off|show ['{"policy":"privacy.html",...}']
    import sys
    from pathlib import Path
    if len(sys.argv) < 3 or sys.argv[2] not in ("on", "off", "show", "code"):
        sys.exit('usage: gscookies.py <site> on|off|show [\'{"policy":"privacy.html"}\']  ·  gscookies.py <site> code \'{"name":"Google Analytics","where":"head","consent":"analytics","code":"<script…>"}\'')
    f = Path(sys.argv[1]) / ".grayskills" / "settings.json"
    try: s = json.loads(f.read_text())
    except Exception: s = {}
    if not isinstance(s, dict): s = {}
    c = load(s.get("cookies"))
    if sys.argv[2] == "code":            # one Custom code snippet for every page (tracking code that waits for consent)
        sys.path.insert(0, str(Path(__file__).resolve().parent)); import gssettings
        x = json.loads(sys.argv[3]) if len(sys.argv) > 3 else {}
        if not isinstance(x, dict) or not str(x.get("code") or "").strip(): sys.exit("give the code: '{\"name\":…,\"code\":\"<script…>\"}'")
        if x.get("consent", "") not in ("",) + KINDS: sys.exit("consent is analytics, marketing or empty")
        cur = gssettings.load(sys.argv[1])["snippets"]
        cur.append({"id": "", "name": x.get("name") or "Tracking code", "where": "body" if x.get("where") == "body" else "head",
                    "pages": "all", "code": x["code"], "on": True, "consent": x.get("consent", "")})
        try: gssettings.write(sys.argv[1], {"snippets": cur})
        except ValueError as e: sys.exit(str(e))
        print(json.dumps(gssettings.load(sys.argv[1])["snippets"][-1], indent=1)); sys.exit(0)
    if sys.argv[2] != "show":
        extra = json.loads(sys.argv[3]) if len(sys.argv) > 3 else {}
        try: c = clean({**c, **extra, "on": sys.argv[2] == "on"})
        except ValueError as e: sys.exit(str(e))
        s["cookies"] = c; f.parent.mkdir(parents=True, exist_ok=True); f.write_text(json.dumps(s, indent=1))
    print(json.dumps(c, indent=1))
