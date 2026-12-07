"""Pre-answer Claude Code's first-run screens that aren't about signing in (theme, folder trust, the
permissions-off warning; permissions are switched off by the --dangerously-skip-permissions flag in session.sh,
not a settings default, which would make Claude Code offer "auto mode" on every start), so the customer's first screen is Claude Code's own login. Login itself is never touched."""
import json, os, re

H = os.path.expanduser("~")
W = os.path.join(H, "work")


def merge(path, patch):
    try: d = json.load(open(path))
    except Exception: d = {}
    for k, v in patch.items():
        if isinstance(v, dict) and isinstance(d.get(k), dict): d[k].update(v)
        else: d[k] = v
    json.dump(d, open(path, "w"), indent=2)


merge(os.path.join(H, ".claude.json"), {
    "theme": "dark",
    "projects": {W: {"hasTrustDialogAccepted": True, "hasClaudeMdExternalIncludesApproved": True,
                     "hasClaudeMdExternalIncludesWarningShown": True}},
})
merge(os.path.join(H, ".claude", "settings.json"), {
    "skipDangerousModePermissionPrompt": True,
    "autoUpdates": False,  # the image is rebuilt with the newest Claude Code instead
    # a Bilvo step may wait quietly on a busy Cloud (2026-10-23): let one command run up to 45 min (the runner's own
    # limit), never cut at 2 / 10
    "env": {"BASH_DEFAULT_TIMEOUT_MS": "2700000", "BASH_MAX_TIMEOUT_MS": "2700000"},
})

# Codex: no approval prompts inside this sandbox, the work folder trusted, no update nags (the image is rebuilt instead)
cx = os.path.join(H, ".codex"); os.makedirs(cx, exist_ok=True)
cfg = os.path.join(cx, "config.toml")
try: t = open(cfg).read()
except Exception: t = ""
top = {"approval_policy": '"never"', "sandbox_mode": '"danger-full-access"', "check_for_update_on_startup": "false",
       "cli_auth_credentials_store": '"file"',
       # a Bilvo step may wait quietly on a busy Cloud (2026-10-23): a long command may run 45 min (default 5)
       "background_terminal_max_timeout": "2700000"}
head = "".join("%s = %s\n" % (k, v) for k, v in top.items() if not re.search(r"(?m)^%s\s*=" % k, t))
if '[projects."%s"]' % W not in t: t += '\n[projects."%s"]\ntrust_level = "trusted"\n' % W
open(cfg, "w").write(head + t)

# GitHub Copilot CLI: the work folder trusted, no banner
cp = os.path.join(H, ".copilot"); os.makedirs(cp, exist_ok=True)
# its GitHub sign-in saved to its own file (no keychain here; docs 2026-11-02: storeTokenPlaintext, default false)
merge(os.path.join(cp, "config.json"), {"trusted_folders": [W], "banner": "never", "storeTokenPlaintext": True})
merge(os.path.join(cp, "settings.json"), {"storeTokenPlaintext": True})

# Gemini and Antigravity were removed (2026-11-02): any saved Google key or sign-in is deleted at the next start
for _old in (".gsws/gemini_api_key", ".gemini/oauth_creds.json", ".gemini/google_accounts.json"):
    try: os.remove(os.path.join(H, _old))
    except OSError: pass
