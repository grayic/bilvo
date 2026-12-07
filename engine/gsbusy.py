"""What is running in this workspace right now, so nothing stops or restarts it mid-job (2026-12-04: a workspace was stopped
as "idle" — no AI, no publish, no saves — while a Framer page import run from a shell was at 3 of 17 pages; the check only
asked the builder's own AI and never saw the import).

Three sources, each enough on its own:
  - the builder's own jobs (AI turn, import, publish, background page writes): wsd keeps them in /tmp/gsws-work.json, fresh
    every few seconds while it runs (wsd.jobs_running);
  - any import / tidy / page-speed pass running as its own process, whoever started it (a shell, an MCP tool, the builder);
  - an import whose progress.json says it is still copying and was written in the last 15 minutes.

Before stopping or restarting a workspace: `docker exec <container> python3 /opt/gsws/gsbusy.py` → prints what runs and
exits 3 when something does (0 = safe)."""
import json, os, re, sys, time
from pathlib import Path

H = Path.home(); WORK = Path("/tmp/gsws-work.json")    # outside the folders the Mac copy syncs (wsync), gone on a restart
TOKENS = ("gsimport", "gsauto", "gsspeed", "gscmsauto")     # our own long jobs, as a process (python … gsimport …)
_JOB = re.compile(r"(?:^|[\s/;,'\"])(?:import\s+)?(%s)(?:\.py)?(?=$|[\s;,.'\"()])" % "|".join(TOKENS))
FRESH = 15 * 60                                            # a copying import that wrote nothing for 15 min is dead
BEAT = 20                                                  # wsd writes work.json every few seconds; older = wsd gone


def processes(proc="/proc", me=None):
    """Our long jobs running as their own process: ["process gsimport (pid 12)", …]."""
    me = os.getpid() if me is None else me; out = []
    try: pids = [x for x in os.listdir(proc) if x.isdigit()]
    except OSError: return out
    for pid in pids:
        if int(pid) == me: continue
        try: cmd = Path(proc, pid, "cmdline").read_bytes().replace(b"\0", b" ").decode("utf-8", "replace")
        except OSError: continue
        if "gsbusy" in cmd: continue
        m = _JOB.search(cmd)                          # the module / script itself, not a longer name (gsautotext)
        if m: out.append("process %s (pid %s)" % (m.group(1), pid))
    return out


def imports(home=H, now=None):
    """Imports still copying pages (progress.json state "copying", written in the last 15 min), in any site folder."""
    now = time.time() if now is None else now; out = []
    pats = ("work/*/.grayskills/import/progress.json", "sites/*/work/*/.grayskills/import/progress.json")
    for pat in pats:
        for f in Path(home).glob(pat):
            try: d = json.loads(f.read_text()); st, at = d.get("state"), float(d.get("at") or 0)
            except (OSError, ValueError, TypeError, AttributeError): continue      # unreadable: never counts
            if st == "copying" and now - at < FRESH:
                out.append("import %s %s/%s" % (f.parents[2].name, d.get("done", 0), d.get("total", "?")))
    return out


def builder(work=WORK, now=None):
    """The builder's own jobs from wsd's heartbeat file."""
    now = time.time() if now is None else now
    try: d = json.loads(Path(work).read_text()); at, jobs = float(d.get("at") or 0), list(d.get("jobs") or [])
    except (OSError, ValueError, TypeError, AttributeError): return []
    if now - at > BEAT: return []
    return ["builder " + str(x) for x in jobs]


def outside(home=H):
    """What wsd cannot see in its own memory: processes and imports."""
    return processes() + imports(home)


def reasons(home=H):
    return builder() + outside(home)


def heartbeat(work=WORK, now=None):
    """True when wsd writes its heartbeat (a workspace new enough for its own jobs to be seen from outside)."""
    now = time.time() if now is None else now
    try: return now - float(json.loads(Path(work).read_text()).get("at") or 0) <= BEAT
    except (OSError, ValueError, TypeError, AttributeError): return False


if __name__ == "__main__":
    r = reasons()
    print(json.dumps({"busy": bool(r), "running": r, "heartbeat": heartbeat()}))
    sys.exit(3 if r else 0)                          # 3 = busy (1 is any crash: never read as idle)
