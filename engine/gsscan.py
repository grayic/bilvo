"""What a panel needs to know from EVERY page, read once per page change — not once per panel open.

Why (2026-12-04, a big customer site, 654 pages: "Right side panel, Text style panels etc are taking time to
load" … "it became slow again" … "Find root cause, we cannot allow to happen this again and again"): opening the Style
panel read every page and stylesheet of the site four times over (colour uses, used colours, text style uses, size uses)
and the SEO panel parsed every page again — 10.8 s and 8.7 s on that site, growing with every page added. Earlier speed
fixes made the builder's screens faster; this reading kept growing underneath them.

memo(site, kind, files, fn, ver) → {path relative to the site: fn(file)}. Each file's answer is kept with the file's size,
modified time, changed time and inode, in memory and in .grayskills/scan-<kind>.json (a restart starts warm), and is
worked out again only for files that changed, appeared or went. `ver` names the reading code: a change of how fn reads a
file must change ver, or old answers stay. Answers must be plain JSON (dict / list / str / int / float / bool / None).

Every panel read of all pages goes through here (ws/tests/test_panel_speed.py fails when an open of the Style or SEO
panel reads an unchanged page again).
"""
import hashlib, json, os, threading, time
from pathlib import Path

DIR = ".grayskills"
_MEM = {}                      # (site path, site folder inode, kind) → {"ver": …, "files": {rel: [sig, answer]}}
_LOCK = threading.Lock()
_FILE_LOCKS = {}
MEM_SITES = 4                  # sites kept in memory (the open one and the last few viewed); the rest stay on disk only
RACY = 2.0                     # a file changed this recently may change again within the same clock tick: never trusted


def code_ver(*files):
    """A version made from the reading code itself (and bs4's): any change to it means every answer is worked out again."""
    h = hashlib.sha1()
    for f in files:
        try: h.update(Path(f).read_bytes())
        except OSError: pass
    try:
        import bs4; h.update(bs4.__version__.encode())
    except Exception: pass
    return h.hexdigest()[:16]


def fn_ver(*fns, files=()):
    """A version made from the reading functions themselves: their source, every function they call in our own modules
    (followed all the way down), and the plain values they read (patterns, word lists), plus whole files only where named.
    Before (2026-12-06), whole module files made the version, and those files change in almost every release: after each
    release the first Style / SEO / Site settings / CMS / components open re-read every page (a big site: SEO 29 s, Site
    settings 20 s, Style 5 s) — the builder felt slow every few days. Now only a change to how a page is read does that."""
    import inspect, re as _re, types
    here = str(Path(__file__).resolve().parent)
    def ours(v):
        f_ = getattr(v, "__file__", None) or (getattr(getattr(v, "__code__", None), "co_filename", None))
        return bool(f_) and str(Path(f_).resolve().parent) == here
    def names(co):
        for n in co.co_names: yield n
        for c in co.co_consts:
            if isinstance(c, types.CodeType): yield from names(c)
    def plain(v):
        if isinstance(v, _re.Pattern): return "re:%s:%d" % (v.pattern, v.flags)
        if isinstance(v, (set, frozenset)): return "set:" + json.dumps(sorted(map(repr, v)))
        if isinstance(v, (str, bytes, int, float, bool, tuple, list, dict)) or v is None:
            try: return "v:" + json.dumps(v, sort_keys=True, default=repr)
            except Exception: return "v:" + repr(v)
        return None
    src, vals, seen, todo = {}, {}, set(), list(fns)
    while todo:
        fn = todo.pop(); fn = getattr(fn, "__wrapped__", fn)
        if not isinstance(fn, types.FunctionType) or fn in seen or not ours(fn): continue
        seen.add(fn); q = fn.__module__ + "." + fn.__qualname__
        try: src[q] = inspect.getsource(fn)
        except (OSError, TypeError): src[q] = fn.__code__.co_code.hex()
        g = fn.__globals__; ns = set(names(fn.__code__))
        for n in ns:
            v = g.get(n)
            if isinstance(v, types.FunctionType): todo.append(v)
            elif isinstance(v, types.ModuleType) and ours(v):        # gscookies.find(…): that module's functions named here
                for m in ns:
                    w = getattr(v, m, None)
                    if isinstance(w, types.FunctionType): todo.append(w)
                    elif w is not None and not isinstance(w, (types.ModuleType, type)) and plain(w) is not None: vals[v.__name__ + "." + m] = plain(w)
            elif isinstance(v, type) and ours(v):                      # a class of ours: its methods
                for w in vars(v).values():
                    if isinstance(w, types.FunctionType): todo.append(w)
            elif v is not None and plain(v) is not None: vals[fn.__module__ + "." + n] = plain(v)
    h = hashlib.sha1()
    for k in sorted(src): h.update(k.encode() + b"\0" + src[k].encode() + b"\0")
    for k in sorted(vals): h.update(k.encode() + b"\0" + vals[k].encode() + b"\0")
    for f in files:
        try: h.update(Path(f).read_bytes())
        except OSError: pass
    try:
        import bs4; h.update(bs4.__version__.encode())
    except Exception: pass
    return h.hexdigest()[:16]


def _sig(f):
    try: st = os.stat(f)
    except OSError: return None
    return [st.st_size, st.st_mtime_ns, st.st_ctime_ns, st.st_ino]


def _racy(s, now_ns):
    """A file written within RACY seconds of now: a second same-size write in the same clock tick (Linux times move in
    steps of a few ms) would carry the same stamp, so its answer is kept with a hash of its bytes, checked on the next use
    instead of the stamp alone (git's "racy clean" rule; review 2026-12-04). A hash is cheap next to working it out again:
    a "Fix all" in the SEO panel, which rewrites every page, is not parsed again on the next open."""
    return now_ns - max(s[1], s[2]) < RACY * 1e9


def _hash(f):
    return hashlib.sha1(Path(f).read_bytes()).hexdigest()


def _site_key(site):
    try: ino = os.stat(site).st_ino
    except OSError: ino = 0
    return str(Path(site).resolve()), ino          # another site moved into the same folder name is another key


def _store(site, kind):
    return Path(site) / DIR / ("scan-%s.json" % kind)


def _load(site, kind, ver):
    key = _site_key(site) + (kind,)
    d = _MEM.pop(key, None)                            # (put back last: the sites used most recently stay in memory)
    if d is not None: _MEM[key] = d
    if d is None or d.get("ver") != ver:
        try:
            d = json.loads(_store(site, kind).read_text())
            if not isinstance(d, dict) or d.get("ver") != ver or not isinstance(d.get("files"), dict): d = None
        except Exception: d = None
        d = d or {"ver": ver, "files": {}}
        _MEM[key] = d
        sites = []
        for k in list(_MEM):                            # each site where its most recently used entry is
            if k[:2] in sites: sites.remove(k[:2])
            sites.append(k[:2])
        for old in sites[:-MEM_SITES]:                  # (dicts keep insertion order: the least recently used first)
            for k in [k for k in list(_MEM) if k[:2] == old and k != key]: _MEM.pop(k, None)
    return key, d


def _save(site, kind, d):
    f = _store(site, kind)
    # only into a site that is still there: a site put away or deleted meanwhile never gets a folder made again (review
    # 2026-12-04: the background warm-up made ~/work/<old>/.grayskills inside the next site's folder)
    if not f.parent.is_dir(): return
    try:
        tmp = f.with_name(f.name + ".%d.%d.tmp" % (os.getpid(), threading.get_ident()))
        tmp.write_text(json.dumps(d, separators=(",", ":"))); tmp.replace(f)
    except Exception as e: print("[scan] save", kind, repr(e)[:160], flush=True)


def memo(site, kind, files, fn, ver, force=()):
    """{rel: fn(f)} for these files; only changed / new files are read (see the module text). force: paths (relative to
    the site) read again whatever their stamp says (their answer depends on more than the file itself)."""
    site = Path(site)
    with _LOCK:
        lk = _FILE_LOCKS.setdefault(_site_key(site) + (kind,), threading.Lock())
    with lk:                                         # one reader per site and kind: never two writing the store
        key, d = _load(site, kind, ver)
        old, new, out, dirty = d["files"], {}, {}, False
        now_ns = time.time_ns()
        for f in files:
            f = Path(f)
            try: rel = f.relative_to(site).as_posix()
            except ValueError: continue
            s = _sig(f)
            if s is None: continue
            had = old.get(rel); ok = False; h = None
            if had and had[0] == s and rel not in force:
                h = had[2] if len(had) > 2 else None
                if h is None: ok = True
                else:                                    # written just before it was read: its bytes say if it is the same
                    try: ok = _hash(f) == h
                    except OSError: ok = False
                if ok:
                    ans = had[1]
                    if h and not _racy(s, now_ns): h = None; dirty = True      # old enough now: the stamp alone is trusted
            if not ok:
                racy = _racy(s, now_ns)
                try:
                    h = _hash(f) if racy else None       # (taken before the read: a write in between never matches later)
                    ans = fn(f)
                except OSError: continue
                dirty = True
                if _sig(f) != s: s = [-1, 0, 0, 0]; h = None       # written while it was read: worked out again next time
            new[rel] = [s, ans] + ([h] if h else []); out[rel] = ans
        if dirty or len(new) != len(old):
            d = {"ver": ver, "files": new}; _MEM[key] = d; _save(site, kind, d)
        return out


def forget(site=None):
    """Drop what is kept in memory (tests; a site's files stay on disk and are checked against the files as usual)."""
    with _LOCK:
        if site is None: _MEM.clear(); return
        s = str(Path(site).resolve())
        for k in [k for k in list(_MEM) if k[0] == s]: _MEM.pop(k, None)
