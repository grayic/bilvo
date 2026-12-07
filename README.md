<div align="center">

# Bilvo Self-Hosted

**The beautifully crafted, self-hosted AI website builder: a free alternative to Webflow, Framer, Wix and Squarespace.**

Describe your business and watch your own AI (Claude Code, OpenAI Codex, Cursor or GitHub Copilot) build the whole
website. Then shape every detail in a calm, polished visual editor, and download it as clean HTML and CSS you can host
anywhere.

[Website](https://bilvo.io) · [Run it in 1 command](#quick-start) · [Features](#features) · [vs Webflow, Framer, Wix](#is-bilvo-an-alternative-to-webflow-framer-wix-or-squarespace) · [FAQ](#faq) · [Bilvo Cloud](#bilvo-self-hosted-vs-bilvo-cloud)

[![License: FSL-1.1-ALv2](https://img.shields.io/badge/license-FSL--1.1--ALv2-blue)](LICENSE)
[![Fair Source](https://img.shields.io/badge/Fair%20Source-yes-brightgreen)](https://fair.io)
[![Docker](https://img.shields.io/badge/runs%20with-Docker-2496ED?logo=docker&logoColor=white)](#quick-start)
[![Release](https://img.shields.io/github/v/release/grayic/bilvo)](https://github.com/grayic/bilvo/releases)

![Bilvo Self-Hosted visual website editor: canvas, layers and style panels](docs/screenshots/editor.png)

</div>

## What is Bilvo Self-Hosted?

Bilvo Self-Hosted is the free, self-hosted edition of [Bilvo](https://bilvo.io), an AI website builder and visual
website editor. It runs on your own computer or server with Docker. You bring your own AI: sign in with your Claude,
ChatGPT, Cursor or Copilot plan, or paste an API key. The AI builds a complete multi-page website from a short
description of your business. You then change anything by hand in a visual editor, like Webflow, Framer, Wix or Squarespace: text,
pictures, layout, styles, components, CMS collections, forms, animations, languages and SEO.

When you're done, you **download the website as plain static files** (HTML, CSS, JavaScript and images). There is no
lock-in and no runtime: put the files on Netlify, Vercel, GitHub Pages, Cloudflare Pages, any shared hosting or your
own server.

**Who it's for:** freelancers, designers, agencies, developers and small businesses who want a visual website builder
they control, with no monthly fee and no hosting lock-in.

## Designed with care

Bilvo is built for people who care how things look and feel. Every screen was designed with the same attention we put
into the websites it makes.

- **A calm, uncluttered workspace.** A dark, focused interface where your website is the star. Panels appear when you
  need them and stay out of the way when you don't.
- **Direct and visual.** Click anything on the page to change it. Drag to reorder, resize and space things out, and see
  the result instantly on desktop, tablet and phone.
- **Thoughtful details.** Smooth motion, clear labels in plain words, sensible defaults, helpful empty states and undo
  for everything.
- **Fast.** Plain JavaScript with no heavy framework, built to stay quick on large, multi-page sites.
- **Beautiful results.** AI-built sites start with considered typography, spacing and colour, so they look designed,
  not generated.

## Features

- **AI website builder with your own AI.** Claude Code, OpenAI Codex, Cursor and GitHub Copilot, signed in with your
  own plan or API key. The AI builds full pages and edits them on request.
- **Visual editor.** Canvas, layers, styles and text styles, desktop, tablet and phone sizes, components with
  variants, interactions and motion, and undo.
- **CMS.** Collections, item pages, reference fields, filtered and sorted lists, and CSV import. Good for blogs,
  portfolios, team pages, listings and case studies.
- **Ready blocks.** Forms (single and multi-step), sliders, tickers, FAQ, pop-ups, video, a booking calendar and
  custom embed code.
- **Multilingual websites** and **SEO settings** for every page: titles, descriptions, social images and clean URLs.
- **3 free starter templates**, or start from a blank page.
- **Export to static HTML.** Download a clean site that works offline and on any host.
- **Forms without a backend.** Forms send entries to any webhook you choose: Zapier, Make, n8n, Formspree,
  Web3Forms or your own app.
- **Private by default.** Your sites, form entries, chats and AI sign-ins stay on your machine.

| Your sites | Start from a template | Download and publish |
|---|---|---|
| ![Bilvo dashboard listing your websites](docs/screenshots/dashboard.png) | ![Choosing a free starter website template](docs/screenshots/templates.png) | ![Downloading the website as static HTML](docs/screenshots/publish.png) |

## Quick start

You need [Docker](https://docs.docker.com/get-docker/) (Docker Desktop on Mac or Windows, or Docker Engine on Linux).
Then, in a terminal:

```bash
git clone https://github.com/grayic/bilvo.git && cd bilvo && docker compose up -d --build
```

The first build takes about 5–10 minutes. Then open <http://localhost:3000>.

1. Open **Settings → AI** and connect your AI: sign in with your Claude or ChatGPT plan, or paste your own API key.
2. Click **New site**: describe your business and let your AI build it, start from a template, or start blank.
3. Edit anything visually. When you're done, open **Publish → Download your website** and upload the files to any host.

Your sites, form entries, chats and AI sign-ins are kept in the `bilvo-data` Docker volume.
To update later: `git pull && docker compose up -d --build`.

### Requirements

- Docker, about 4 GB of free disk space and 2 GB of memory
- An AI account: a Claude (Pro or Max), ChatGPT (Plus or Pro), Cursor or GitHub Copilot plan, or an API key
- Works on macOS, Windows and Linux, on your own computer or a VPS

### Forms

Every form on your site sends its entries to one address you choose: click a form, then **Send to → Webhook** and paste
the address from Zapier, Make, n8n, Formspree or your own app. While you preview your site, entries you send are also
kept on your computer (the form panel has a CSV download).

### Running it on a server

By default only your own computer can open Bilvo. If you put it on a VPS or server, set a password and put HTTPS in
front of it (for example Caddy or Nginx):

```bash
BILVO_PASSWORD='choose-a-long-password' docker compose up -d
```

The browser then asks for user `bilvo` and that password. Bilvo Self-Hosted has no user accounts: it is made for one
person. The websites you build don't need a server at all: they are plain files, so cheap shared hosting is enough.

## Bilvo Self-Hosted vs Bilvo Cloud

| | Bilvo Self-Hosted (this repository) | [Bilvo Cloud](https://bilvo.io) |
|---|---|---|
| Price | Free | Paid plans |
| Runs on | Your computer or server (Docker) | bilvo.io, nothing to install |
| AI | Your own Claude, ChatGPT, Cursor or Copilot plan, or API key | Bilvo AI included |
| Visual editor, CMS, forms, languages, SEO | ✓ | ✓ |
| Templates | 3 free starter templates | Full template and design library, ready-made sections, photo library |
| Publishing | Download static files, host anywhere | One-click hosting, custom domains, SSL |
| Form entries | Your webhook | Email alerts and webhook |
| Extra | | Team editing, website and Figma import, Bilvo connector for AI apps |

Want hosting, a domain and Bilvo AI without setting anything up? Try [Bilvo Cloud → bilvo.io](https://bilvo.io).

## FAQ

### Is Bilvo Self-Hosted free?
Yes. It is free to use, change and share, including for building and running websites for your own clients. You only
pay for your own AI plan or API usage, and for any web hosting you choose.

### Is Bilvo open source?
Bilvo Self-Hosted is **Fair Source**: the full source code is public under the Functional Source License
(FSL-1.1-ALv2). You can read, run, change and share it. The one limit is that you may not use it to offer a competing
website builder or hosting product. Two years after each release, that release becomes open source under the Apache
License 2.0.

### Is Bilvo an alternative to Webflow, Framer, Wix or Squarespace?
Yes. Bilvo Self-Hosted is a free, self-hosted alternative to Webflow, Framer, Wix and Squarespace. You get a visual
editor, CMS, components, forms, animations and desktop, tablet and phone design, plus AI that builds the first version
of the site for you. The difference: it runs on your own computer or server, has no monthly or per-site fee, and exports
plain HTML and CSS, so you can host the site anywhere and are never locked in.

| | Bilvo Self-Hosted | Webflow | Framer | Wix | Squarespace |
|---|---|---|---|---|---|
| Price | Free | Monthly plans | Monthly plans | Monthly plans | Monthly plans |
| Self-hosted, on your own machine | ✓ | ✗ | ✗ | ✗ | ✗ |
| AI builds the whole site with your own AI plan | ✓ | ✗ | ✗ | ✗ | ✗ |
| Visual editor and CMS | ✓ | ✓ | ✓ | ✓ | ✓ |
| Export the full site as static HTML | ✓ | Partly (paid, no CMS pages) | ✗ | ✗ | ✗ |
| Host anywhere, no lock-in | ✓ | ✗ | ✗ | ✗ | ✗ |
| Source code available | ✓ | ✗ | ✗ | ✗ | ✗ |

<sub>Comparison based on each product's public features as of December 2026. Webflow, Framer, Wix and Squarespace are
trademarks of their owners. Bilvo is not affiliated with or endorsed by them.</sub>

### Which AI models does it work with?
Claude Code (Anthropic), Codex (OpenAI), Cursor and GitHub Copilot. You sign in with your existing plan inside Bilvo,
or paste an API key. Bilvo does not resell AI and never sees your AI password.

### Do I need a VPS, or does shared hosting work?
To **run the builder**, use your own computer (Mac, Windows or Linux with Docker) or a small VPS. To **host the websites
you make**, any web host works, including shared hosting, because the download is plain static files.

### Can I export my website?
Yes. **Publish → Download your website** gives you a zip of HTML, CSS, JavaScript and images that works on any host and
even offline. Forms keep working through the webhook you set.

### Can I use it for client websites?
Yes. Agencies and freelancers can build, edit and hand over client websites with it. Just don't resell Bilvo itself
as a hosted website builder.

### Does it need the internet?
Only for your AI and for Google Fonts. The editor, CMS and export run locally.

## How it works

| Folder | What it is |
|--------|------------|
| `builder/` | The visual builder screens (plain JavaScript and CSS, no build step) |
| `engine/` | The site engine: edits pages, CMS, components, styles and languages, and runs your AI (`wsd.py` + `gs*.py`) |
| `server/` | The small Python (aiohttp) server that serves the builder and talks to the engine (`bilvo_server.py`) |
| `templates/` | The free starter templates |
| `docker/` | The container start script |

## Contributing, security and licences

- [CONTRIBUTING.md](CONTRIBUTING.md) and the [Contributor Licence Agreement](CLA.md)
- [SECURITY.md](SECURITY.md): how to report a security problem privately
- [THIRD-PARTY.md](THIRD-PARTY.md): icons, fonts, photos and tools from others, and their licences

**Code:** Functional Source License, Version 1.1, ALv2 Future License (FSL-1.1-ALv2, see [LICENSE](LICENSE)). In plain
words:

- **You may** use, change and share Bilvo Self-Hosted for free: for yourself, your business, your team, and to build and
  run websites for your own clients.
- **You may not** use it to offer a competing product or service, such as a website builder or hosting service for other
  people that does what Bilvo or Bilvo Cloud does.
- **Two years after each version comes out**, that version becomes open source under the Apache License 2.0, with no
  limits.

**Name and logo:** not covered by the code licence. See [TRADEMARK.md](TRADEMARK.md). A changed copy you share needs its
own name and logo.

Copyright © 2026 Grayic LLC · [bilvo.io](https://bilvo.io)
