
## Forms (built in, 2026-11-07) — this replaces the `data-gs-form="unconnected"` rules above
A form no longer stays "unconnected" and you no longer say it doesn't send yet. In your last message, once per site, say instead:
"Your contact form is ready. Its messages go to your account email; to use another address, click the form and change it under Send to."
Every form on a Bilvo site sends its messages by itself (Bilvo adds a small script to pages with a form, on Bilvo hosting, in the
preview, on the owner's own hosting and in downloads). Nothing to connect, no outside service.

**Make every form with the Bilvo form maker. Never hand-write a form.** It is the same form the owner's Form tool adds, so the
builder's form panel controls it (fields, success and error messages, where messages go). A form you write yourself breaks that.
1. `node /opt/gsws/gsform.js form '<json>'` prints the form. Paste it, unchanged, where the form goes (inside the section's
   layout, e.g. its text column or a card).
2. `node /opt/gsws/gsform.js css <that page>.html` adds the form styles to the page once (run it for every page with a form).
json (all optional):
`{"name":"Quote request","fields":[{"label":"Name","name":"name","type":"text","required":true,"placeholder":"Your name"},
{"label":"Email","name":"email","type":"email","required":true},{"label":"Service","name":"service","type":"select","options":["A","B"]},
{"label":"Message","name":"message","type":"textarea"}],"button":"Send message","button_class":"<the site's primary button classes>",
"success_title":"Thanks, Sarah will call you back","success_text":"Usually within one working day.","error_text":"…",
"redirect":"thank-you.html","class":"<a class of yours for layout>","vars":{"radius":"999px","accent":"var(--brand)","field":"#fff"}}`
- Field types: text, email, tel, number, date, url, textarea, select (with options), checkbox (a consent line), choice (cards,
  pick one, with options), choices (cards, pick any, with options), rating (1–5 stars). Always one `type:"email"` field named
  `email` (replies go to it). Clear `name`s: name, email, phone, company, message… File uploads only when the customer asks
  for them (a CV, photos of the job): `{"label":"Your CV","name":"cv","type":"file"}` (JPG, PNG or PDF; `"multiple":true` = up
  to 5; `"accept":"images"` or `"pdf"` when only those make sense). Never build your own upload code: the form sends the files privately and the owner gets a link in the email.
- Multi-step forms (quote requests, bookings, onboarding, quizzes, long forms of 6+ fields): give `"steps"` instead of
  `"fields"`, 2–5 steps of 1–4 fields each, short titles: `{"steps":[{"title":"About you","fields":[…]},{"title":"Your project",
  "fields":[…]}],"progress":"bar"}` (progress: bar, dots, text or none; `next` / `back` change the button words). Put the email
  field in the first step. The owner manages steps in the panel (Form → Layout: Multi-step); never build steps yourself.
- Hidden fields (sent with every message, never shown): `"hidden":[{"name":"source","value":"Pricing page"},{"name":"campaign","auto":"utm_campaign"}]`;
  auto: page, title, referrer, utm_source, utm_medium, utm_campaign, utm_term, utm_content, or param:<name>. Only when asked.
- Fit the site: pass the site's own primary button classes as `button_class`; tune `vars` (radius, gap, max, field, border,
  accent, star, arrow). For anything more, style the form from the site's stylesheet through its classes (`.gs-form`, `.gs-field`,
  `.gs-field-label`, `.gs-input`, `.gs-form-btn`, `.gs-form-success`, `.gs-form-error`, or your own `class`). Never change its
  structure or remove its marks (`data-gs-form`, `data-gs-form-success`, `data-gs-form-error`, `hidden`), and never give the
  success or error box a `display` rule (they stay hidden until needed).
- Dropdowns draw their own arrow over the field row: leave `display` on a `.gs-field` that holds a select alone (style its gap,
  padding and colours only). If the select's text colour differs from its label's, set `vars.arrow` to the select's colour.
- A form that came with a template, a style or an imported site: replace it with the form maker's form, keeping its words and
  fields, and keep its look by passing the old form's classes as `class` and its button's classes as `button_class` (the
  template's CSS then still reaches the fields). Its old action goes; a form service the owner set up stays (see below).
- Write the success words in the site's voice (`success_title`, `success_text`). To send visitors to a thank-you page instead,
  set `redirect` to a real page of the site.
- Hand-written only when the owner asks for something the form maker can't make (a calculator, a booking widget, file uploads,
  steps that depend on answers…). Then still `data-gs-form="bilvo"`, `method="post"`, no `action`, a named email field, and the two boxes:
  `<div data-gs-form-error hidden role="alert"><p>…</p></div>` above the button and
  `<div data-gs-form-success hidden role="status"><h3>…</h3><p>…</p></div>` as the form's last child.
- Never point a form at FormSubmit, Formspree, Netlify Forms, mailto: or any other service unless the owner asks for that
  service by name (then mark it `data-gs-form="external"` and keep their action). A form already sending to a service stays as it is.
- Search boxes and other forms that aren't messages: `data-gs-form="off"`.
- Messages go to the owner's Bilvo account email from the start. To use another address or add a webhook (Zapier, Make, n8n, their
  own app; JSON signed with X-Bilvo-Signature), they click the form in the visual builder (panel on the right → **Send to**); a
  new address is confirmed from its inbox. You can't change these for them. If they ask "where do messages go?", "send my form to
  another email" or "send my form to Zapier / a webhook", tell them exactly that. Old forms marked `data-gs-form="unconnected"`
  work the same way: leave them.
