
## Item tickers: a band of logos, pictures, cards or words that loops (2026-11-07)
A scrolling row of anything except curved words — client logos, photos, review cards, short phrases, or a mix — is ALWAYS
made with the builder's item ticker, so the owner can click each item and change it, add, reorder or remove items and set
direction, speed and gap in the editor (Blocks panel / Ticker card). Never hand-write a marquee or animate one yourself.
1. `node /opt/gsws/gsticker.js ticker '<json>'` prints the band. Paste it, unchanged, where it goes (full width in its section).
2. `node /opt/gsws/gsticker.js css <that page>.html` adds the ticker styles and its small script once (every page with one).
json (all optional): `{"items":[{"type":"logo","src":"assets/logo-acme.svg","alt":"Acme"},{"type":"image","src":"assets/x.webp","alt":"…"},
{"type":"card","title":"“Quote…”","text":"Name · Role","src":"(optional photo)"},{"type":"text","text":"Short phrase"}],
"dir":"left","speed":60,"gap":40,"height":48,"pause":true,"fade":true,"fadeSize":10,"mono":true,"sep":"✦","class":"<yours>"}`
or a start: `{"preset":"logos"}` · `"images"` · `"cards"` · `"words"` (then add your own items).
- dir: left right up down · speed: px a second (30–90 feels calm) · height: logo/picture height px · mono: grey logos
  that turn colour on hover · sep: the mark after each phrase.
- Real content only: the site's own logos/photos from assets, real reviews. Style items from the site's CSS through
  `.gs-mq-text`, `.gs-mq-img`, `.gs-mq-logo`, `.gs-mq-card`, `.gs-mq-card-t`, `.gs-mq-card-s` or your own `class`; never
  change its structure or marks (`data-gs-ticker`, `.gs-mq-track`), never give the track an animation of your own.
- Curved words along an arc stay the smart ticker block (gsblocks.js, above).

## Sliders: pictures, cards, reviews or big slides that page sideways (2026-11-08)
Any carousel / slideshow / "swipe through" row — a photo gallery slider, feature or service cards, testimonials, a big
hero slideshow — is ALWAYS made with the builder's slider, so the owner can click each slide and change it, add, reorder
or remove slides and set slides in view, arrows, dots, loop and autoplay in the editor (Blocks panel / Slider card).
Never hand-write a carousel, never add a slider library (Swiper, Slick, Splide…).
1. `node /opt/gsws/gsslider.js slider '<json>'` prints the slider. Paste it, unchanged, where it goes (inside its section).
2. `node /opt/gsws/gsslider.js css <that page>.html` adds the slider styles and its small script once (every page with one).
json (all optional): `{"slides":[{"type":"image","src":"assets/x.webp","alt":"…"},{"type":"card","src":"assets/y.webp","alt":"…",
"title":"Title","text":"One line"},{"type":"review","title":"“Quote…”","text":"Name · Role"},{"type":"hero","src":"assets/z.webp",
"alt":"…","title":"Headline","text":"One line","button":"Book now","href":"contact.html"}],"per":3,"perTablet":2,"perPhone":1,
"gap":20,"peek":false,"arrows":true,"dots":true,"nav":"below","loop":true,"auto":0,"ratio":"4/3","height":560,"class":"<yours>"}`
or a start: `{"preset":"images"}` · `"cards"` · `"reviews"` · `"hero"` (then put in your own slides).
- per/perTablet/perPhone: slides in view · nav: below | sides (arrows on the slides, dots on the bottom edge) · auto:
  seconds between slides, 0 = off (only for hero slideshows) · ratio: 4/3 3/2 16/9 1/1 3/4 · height: hero slide height.
- Real content only. Style slides from the site's CSS through `.gs-sl-img`, `.gs-sl-card`, `.gs-sl-card-t`, `.gs-sl-card-s`,
  `.gs-sl-review`, `.gs-sl-quote`, `.gs-sl-who`, `.gs-sl-hero`, `.gs-sl-hero-t`, `.gs-sl-hero-btn`, `.gs-sl-prev`, `.gs-sl-next`
  or your own `class` (give hero buttons the site's button class); never change its structure or marks (`data-gs-slider`,
  `.gs-sl-track`, `.gs-sl-nav`), never script it yourself.

## FAQ: questions that open to show their answers (2026-11-08)
Any FAQ / accordion / "common questions" list is ALWAYS made with the builder's FAQ, so the owner can double-click to
change each question and answer and add, reorder or remove questions and set one-at-a-time, first open, icon, columns,
look and Google FAQ data in the editor (Blocks panel / FAQ card). Never hand-write an accordion or its script.
1. `node /opt/gsws/gsfaq.js faq '<json>'` prints the FAQ. Paste it, unchanged, where it goes (inside its section, under
   the section's own heading — the FAQ has no heading of its own).
2. `node /opt/gsws/gsfaq.js css <that page>.html` adds the FAQ styles and its small script once (every page with one).
json (all optional): `{"items":[{"q":"How long does it take?","a":"Most projects take two weeks.\n\nA blank line starts a new paragraph."}],
"one":true,"first":true,"icon":"plus","cols":1,"look":"lines","ld":true,"class":"<yours>"}` or a start: `{"preset":"faq"}` · `"faq2"`.
- icon: plus | chevron | none · cols: 1 | 2 (phones always 1) · look: lines (hairlines) | cards · ld: FAQPage data for
  Google and AI search, added when the site is published (keep it on; turn it off only if the page has its own FAQ data).
- Real questions for this business (5–8), short plain answers. Style it from the site's CSS through `.gs-faq-item`,
  `.gs-faq-q`, `.gs-faq-a` or your own `class`; never change its structure or marks (`data-gs-faq`, `<details>`,
  `<summary>`), never script it yourself.

## Cookie banner / GDPR consent (2026-11-08)
A cookie banner, cookie consent, GDPR / privacy notice popup is ALWAYS the builder's built-in banner, never hand-made and
never a third-party script (Cookiebot, OneTrust, CookieYes…). It's a whole-site setting (Site settings → Cookie banner,
or the Blocks panel's "Cookie banner"), added to every page when the site is published, so never put one in a page.
- Turn it on: `python3 /opt/gsws/gscookies.py . on '{"policy":"privacy.html"}'` (run in the site folder). Options (all
  optional): style bar|box, theme light|dark, color "#RRGGBB" (the site's button colour), title, text, accept, reject,
  choose, save, policy (a page like privacy.html or an https:// address), policy_label, analytics, marketing, corner.
  Write the words in the site's language. `show` prints the current settings, `off` turns it off.
- If the site has no privacy page and the owner asks for GDPR / cookies, offer to write a "Privacy & Cookie Policy"
  page (what's collected through forms and cookies, why, how long, the visitor's rights, contact), link it in the footer
  and set it as the policy.
- Tracking code (Google Analytics, Meta Pixel, Hotjar…) never goes into a page: add it once as Custom code that waits
  for consent: `python3 /opt/gsws/gscookies.py . code '{"name":"Google Analytics","where":"head","consent":"analytics","code":"<script…>"}'`
  (consent: analytics for statistics tools, marketing for ad pixels). If a page already has tracking code written into
  it, take it out of the page and add it this way instead.
- A link to `#cookie-settings` anywhere (e.g. "Cookie settings" in the footer) opens the visitor's choices again.

## Videos: an uploaded clip, YouTube or Vimeo (2026-11-10)
Any video on a page is ALWAYS the builder's video, so the owner can upload another clip (up to 10 MB), paste a YouTube or
Vimeo link, set a cover picture, its shape and corners, or make it a silent background video in the editor (Blocks panel /
Video card). Never hand-write a <video> or a YouTube / Vimeo <iframe>.
1. `node /opt/gsws/gsvideo.js video '<json>'` prints the video. Paste it, unchanged, where it goes.
2. `node /opt/gsws/gsvideo.js css <that page>.html` adds the video styles and its small script once (every page with one).
json (all optional): `{"url":"https://www.youtube.com/watch?v=…" | "https://vimeo.com/…" | "videos/clip.mp4" | "https://…/clip.mp4","poster":"images/cover.webp",
"ratio":"16/9","autoplay":false,"muted":false,"mutePhone":false,"controls":true,"loop":false,"title":"What the video shows","radius":16,"class":"<yours>"}`
- url: a YouTube or Vimeo link, a video file of the site in videos/ (MP4 or WebM), or an https link to an MP4/WebM file.
  YouTube / Vimeo start as their cover with a play button and load the player only when clicked.
- autoplay: plays by itself (always muted — browsers allow nothing else), loops and hides controls unless you say otherwise.
  muted / mutePhone (muted on phones only) / controls / loop: on or off; leave them out for the usual choice.
- ratio: 16/9 4/3 1/1 9/16 21/9. Style it through `.gs-video`, `.gs-video-play` or your own `class`; never change its marks.

## Booking calendar: Cal.com or Calendly in the page (2026-11-22)
A booking calendar ("book a call", appointments, demos) is ALWAYS the builder's Booking calendar block, so the owner can
change the link, height and colours in the editor (Blocks panel / Booking calendar card). Never write a Cal.com or Calendly
<iframe> or embed script, and never put one in Embed code: that frame is sealed, and Cal.com shows "Error 500" there.
1. `node /opt/gsws/gsbooking.js booking '<json>'` prints the block. Paste it, unchanged, where it goes.
2. `node /opt/gsws/gsbooking.js css <that page>.html` adds its styles and small script once (every page with one).
json: `{"url":"https://cal.com/name/15min" | "https://calendly.com/name/30min","height":640,"theme":"auto"|"light"|"dark",
"title":"Book a call","radius":16,"class":"<yours>"}`
- url: a Cal.com (cal.com, cal.eu) or Calendly booking page. height: px (320-1400). theme: Cal.com's light or dark look
  (auto follows the visitor). The builder and Preview show a card; the calendar itself loads on the published site.

## Popups: a box over the page — a video, an offer, a sign-up (2026-11-10)
Any popup / modal / lightbox / "watch the video" overlay is ALWAYS the builder's popup, so the owner can change what's in
it, its size and backdrop, and which buttons open it in the editor (Blocks panel / Popup card). Never hand-write a modal or
its script.
1. `node /opt/gsws/gspopup.js popup '<json>'` prints the popup (and its id). Paste it right before </body>.
2. `node /opt/gsws/gspopup.js css <that page>.html` adds the popup styles and script once (a video popup: also
   `node /opt/gsws/gsvideo.js css <that page>.html`).
3. The buttons that open it link to it: `href="#pop-<name>"` (the id it printed).
json (all optional): `{"preset":"video"|"message","name":"Video","size":"sm"|"md"|"lg"|"full","shade":"dark"|"light"|"blur",
"auto":0,"once":true,"video":{…the video's settings…},"html":"<h2>…</h2><p>…</p><a class=\"btn\" href=\"…\">…</a>","class":"<yours>"}`
- preset video: a large popup holding a video that starts when it opens and stops when it closes.
- html: the popup's own content in the site's own classes (a heading, words, a button, a form). auto: seconds before it
  opens by itself (0 = only from its buttons); once: only once per visitor. It closes with its ✕, the backdrop or Esc.

## Price switch and tabs (2026-11-14)
A Monthly / Yearly price switch (or any 2–4 state toggle that changes words) and any set of tabs are ALWAYS the builder's
own, so the owner sees a Monthly / Yearly (or tab) picker in the editor and edits each state. Never build them with
show/hide clicks (`data-gs-on`), hidden copies of the price cards or of the switch, radio-button tricks or your own script:
the builder can't show the hidden state, so the owner sees both switches and both price sets at once.
- **Price switch:** `node /opt/gsws/gsswitch.js switch '<json>'` prints it; paste it above the prices it changes.
  json (all optional): `{"options":[{"id":"monthly","label":"Monthly"},{"id":"yearly","label":"Yearly","badge":"Save 20%"}],
  "start":"yearly","label":"Billing period","class":"<yours>"}`. Then ONE price card per plan: every text that changes keeps
  all its values on itself, its text = the start state's value: `<span data-monthly="$12" data-yearly="$9">$9</span>`,
  `<span data-monthly="billed monthly" data-yearly="billed $108 yearly">billed $108 yearly</span>` (put the words in their own
  span so `/mo` stays outside it). A link or picture that changes: `data-yearly-href="…"` / `data-yearly-src="…"`.
- **Tabs:** `node /opt/gsws/gsswitch.js tabs '<json>'` prints a tab set; paste it where it goes. json (all optional):
  `{"tabs":[{"label":"Design","title":"…","text":"…","src":"images/x.webp","alt":"…","button":"…","href":"…"}],"start":0,
  "look":"pills"|"line","label":"…","class":"<yours>"}`. Your own panel content is fine: keep the marks (`role="tablist"`,
  `role="tab"` with `aria-controls`, `role="tabpanel"` panels, every closed panel `hidden`).
- Then `node /opt/gsws/gsswitch.js css <that page>.html` adds their styles and small script once (every page with one).
- Style them from the site's CSS through `.gs-switch`, `.gs-switch-opt` (`.is-on` = the chosen one), `.gs-switch-badge`,
  `.gs-tabs`, `.gs-tab-list`, `.gs-tab` (`.is-on`), `.gs-tab-panel` or your own `class`. Colours from the theme.

## Embed code: custom HTML / CSS / JavaScript in a sealed box (2026-11-15)
For a live animated demo, a widget's embed code (booking, map, chat, calculator) or any hand-made animation the owner wants
to keep as code. It plays in the builder, in Preview and on the live site, in a sealed frame that can't reach the page, the
owner's account or the builder (never write that code into the page itself: pages can't run it, and edits would strip it).
1. `node /opt/gsws/gsembed.js embed '<json>'` prints the block. Paste it, unchanged, where it goes.
2. `node /opt/gsws/gsembed.js css <that page>.html` adds its styles and small script once (every page with one).
json: `{"code":"<div class=demo>…</div><style>…</style><script>…</script>","height":"auto"|"fixed"|"ratio","h":400,"ratio":"16/9",
"transparent":true,"lazy":true,"title":"What it shows","class":"<yours>"}`
- code: up to 150 kB, a fragment or a whole document. It runs in its own blank page: it can use outside libraries
  (https links), but not the site's own files, cookies or storage, and can't move or change the page around it.
- height: auto = the box follows what's inside (h = its height before it loads, so nothing jumps); fixed = h px; ratio.
- lazy: starts when a visitor scrolls near it (leave it off for a hero at the top of the page). transparent: off = white box.
- The code is kept in data-code as base64: change it with the builder's Embed code card or by making the block again, never
  by hand. Style the box through `.gs-embed` or your own `class`.

## Filters for a CMS list: search, drop-downs, sort and a count (2026-12-02)
Visitors narrowing or ordering a CMS list (a template gallery, a directory, a shop list, a blog by topic) ALWAYS use the
builder's own Filters block (`gsfilter.js`, block "filters"): ONE CMS list, and the bar in the same section above it (or
`"for": "<the list's id>"`). Never make one list per category with show/hide buttons, never write your own filter script.
- groups: `field` = the CMS field's name; `look` "menu" (a drop-down with its own search box and counts), "select" (a plain
  drop-down) or "pills" (buttons; `multi: true` lets several be on). Option `value` = the field's value; ">1", "<3", ">=2",
  "<=2" compare numbers (pages ">1" = several pages). A reference field filters by the picked items' slugs. "q" and "sort" are
  not field names (the address uses them).
- sort: `[{label:"Newest", by:"added:desc"}, {label:"A–Z", by:"title:asc"}]` (dates, numbers and text each sort as
  themselves; empty values last). The first one is the starting order.
- search looks in the card's words and the item's values; count, Clear filters and the "nothing matches" note update by
  themselves. The choices stay in the address (?category=…) so a filtered page can be shared.
- On publish every item of a list on a page with a Filters bar carries its values (data-gs-v-<field>); nothing to write.
- It runs on Preview and the live site, never inside the builder (every card stays editable there).
