# Contributing

Thank you for helping. Bug reports, fixes and small improvements are welcome as issues and pull requests.

## Before you open a pull request

- Keep the change focused: one fix or feature per pull request.
- Check that the code still compiles:
  `python3 -m py_compile engine/*.py server/*.py` and `for f in builder/*.js engine/*.js; do node --check "$f"; done`
- Run it (`docker compose up -d --build`) and try what you changed in the browser.
- Explain what changed and how you tested it.
- Don't add keys, passwords, personal data or files you don't have the right to share.

## Contributor licence agreement

Every contribution comes under the [Contributor Licence Agreement](CLA.md): you keep your copyright, and Grayic LLC may
use your contribution in Bilvo Self-Hosted (FSL-1.1-ALv2) and in Bilvo Cloud. Put this sentence in your pull request's
description: **"I have read the CLA and I agree to it."** Pull requests without it can't be merged.

## Name and logo

Forks are welcome, but a changed copy you share needs its own name and logo. See [TRADEMARK.md](TRADEMARK.md).
