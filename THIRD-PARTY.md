# Third-party notices

Bilvo Self-Hosted is licensed under the Functional Source License, FSL-1.1-ALv2 (see [LICENSE](LICENSE)). It includes, or downloads while you build
the Docker image, the third-party parts below. Each keeps its own licence. All of them allow being shipped this way, alongside code under another licence.

## Included in this repository

| What | Where | Licence |
|------|-------|---------|
| [Lucide](https://lucide.dev) icons (2,171) | `builder/icons.json` | ISC (parts derived from Feather: MIT). Full text in `builder/icons-LICENSE.txt` |
| [Heroicons](https://heroicons.com) outline + solid (648) | `builder/icons.json` | MIT. Full text in `builder/icons-LICENSE.txt` |
| Albert Sans font files | `templates/vesper-notewell/assets/fonts/` | SIL Open Font License 1.1. Full text next to the files (`OFL.txt`) |
| Photos in the starter templates | `templates/fenzo-long-table/`, `templates/raylo-cleaning/` | [Unsplash License](https://unsplash.com/license). Photographer and source of each photo: the `credits.json` next to them |
| Google Fonts names list | `builder/fonts.json`, `engine/fonts.json` | Names only. The fonts themselves load from Google Fonts (SIL OFL 1.1 / Apache 2.0) when a site uses them |

Everything else in this repository (the builder screens, the site engine, the server, the starter template designs, the
form sender) is © 2026 Grayic LLC and licensed under the FSL-1.1-ALv2. The Bilvo name and logo are not: see
[TRADEMARK.md](TRADEMARK.md).

## Downloaded when you build the Docker image (not stored in this repository)

| What | From | Licence |
|------|------|---------|
| Debian packages (Python 3, Pillow, Beautiful Soup, aiohttp, tmux, Chromium, poppler-utils, fonts…) | Debian | Each package's own free licence (see `/usr/share/doc/*/copyright` in the image) |
| [ttyd](https://github.com/tsl0922/ttyd) | GitHub releases | MIT |
| [Node.js](https://nodejs.org) | nodejs.org | MIT and others (its `LICENSE`) |
| Claude Code, OpenAI Codex CLI, Cursor CLI, GitHub Copilot CLI | Each maker's official installer | Each maker's own terms. They are installed on your machine only; you sign in with your own account or API key |

## Not included

Bilvo Cloud's paid content and services are not part of this repository: the Bilvo design styles and templates library
(apart from the three free starter templates), ready-made sections, the photo library, Motion+, Bilvo AI, hosting,
domains, team editing, imports and the Bilvo connector for AI apps.
