/* Vesper — motion and small behaviours. No dependencies.
   Respects prefers-reduced-motion: everything is shown at once and nothing loops. */
(() => {
  const root = document.documentElement;
  root.classList.add('js');
  // ?static in the URL = no motion (for screenshots and print)
  const still = /[?&]static\b/.test(location.search);
  if (still) root.classList.add('static');
  const reduce = still || matchMedia('(prefers-reduced-motion: reduce)').matches;
  const fine = matchMedia('(hover: hover) and (pointer: fine)').matches;
  const $$ = (s, el = document) => [...el.querySelectorAll(s)];
  const clamp = (v, a = 0, b = 1) => Math.min(b, Math.max(a, v));
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));

  // Mobile menu
  const mb = document.querySelector('.menu-btn'), mn = document.querySelector('.mobile-nav');
  if (mb && mn) {
    mb.addEventListener('click', () => { const o = mn.classList.toggle('open'); mb.setAttribute('aria-expanded', o); });
    $$('a', mn).forEach((a) => a.addEventListener('click', () => { mn.classList.remove('open'); mb.setAttribute('aria-expanded', false); }));
  }

  // Menus (Product mega menu, Resources dropdown): hover intent on desktop, click/tap, keyboard, Esc, click outside
  const siteHead = document.querySelector('.site-head');
  const menus = $$('.nav-item[data-menu]');
  if (menus.length) {
    const scrim = document.createElement('div'); scrim.className = 'nav-scrim'; document.body.append(scrim);
    let openT, closeT;
    const isOpen = (m) => m.classList.contains('open');
    const setOpen = (m, on) => {
      m.classList.toggle('open', on);
      m.querySelector('.nav-trigger').setAttribute('aria-expanded', on);
    };
    const sync = () => {
      const cur = menus.find(isOpen);
      siteHead.classList.toggle('menu-open', !!cur);
      scrim.classList.toggle('on', !!cur && cur.classList.contains('has-mega'));
    };
    const open = (m) => { clearTimeout(closeT); menus.forEach((o) => o !== m && setOpen(o, false)); setOpen(m, true); sync(); };
    const closeAll = () => { clearTimeout(openT); menus.forEach((o) => setOpen(o, false)); sync(); };
    menus.forEach((m) => {
      const t = m.querySelector('.nav-trigger');
      const links = () => $$('.mega a, .drop a', m);
      if (fine) {
        m.addEventListener('mouseenter', () => { clearTimeout(closeT); clearTimeout(openT); openT = setTimeout(() => { open(m); m.hoverAt = performance.now(); }, menus.some(isOpen) ? 0 : 90); });
        m.addEventListener('mouseleave', () => { clearTimeout(openT); closeT = setTimeout(closeAll, 200); });
      }
      // a click right after hover-opening keeps it open instead of toggling it shut
      t.addEventListener('click', () => (isOpen(m) && !(performance.now() - (m.hoverAt || 0) < 700) ? closeAll() : open(m)));
      t.addEventListener('keydown', (e) => { if (e.key === 'ArrowDown') { e.preventDefault(); open(m); setTimeout(() => links()[0]?.focus(), 30); } });
      m.addEventListener('keydown', (e) => {
        if (e.key === 'Escape') { closeAll(); t.focus(); }
        if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
          const l = links(), i = l.indexOf(document.activeElement);
          if (i < 0) return; e.preventDefault();
          l[(i + (e.key === 'ArrowDown' ? 1 : l.length - 1)) % l.length].focus();
        }
      });
      m.addEventListener('focusout', (e) => { if (!m.contains(e.relatedTarget)) { setOpen(m, false); sync(); } });
      $$('a', m).forEach((a) => a.addEventListener('click', closeAll));
    });
    scrim.addEventListener('click', closeAll);
    document.addEventListener('click', (e) => { if (!e.target.closest('.nav-item[data-menu]')) closeAll(); });
    addEventListener('resize', () => { if (innerWidth <= 900) closeAll(); });
  }

  // Split headings into words (keeps <br>, <b> and other inline tags)
  const split = (el) => {
    let i = 0;
    const walk = (node) => [...node.childNodes].forEach((c) => {
      if (c.nodeType === 3) {
        const f = document.createDocumentFragment();
        c.textContent.split(/(\s+)/).forEach((part) => {
          if (!part) return;
          if (/^\s+$/.test(part)) { f.append(part); return; }
          const w = document.createElement('span'); w.className = 'w'; w.style.setProperty('--wi', i++); w.textContent = part; f.append(w);
        });
        c.replaceWith(f);
      } else if (c.nodeType === 1 && c.tagName !== 'BR') walk(c);
    });
    walk(el);
  };
  if (!still) $$('[data-split], [data-scrub]').forEach(split);   // ?static: headings stay plain text (nothing to animate)

  // Tag mockup items so they build in one after another (index restarts per parent list)
  const SEQ = '.act, .comment, .row, .kcard, .ln, .agent-body > *, .card-ui .bd > *, .prop, .col h5, .trig span, .node';
  $$('.reveal').forEach((box) => {
    const count = new Map();
    $$(SEQ, box).forEach((el) => {
      if (el.closest('.reveal') !== box) return;
      const n = count.get(el.parentElement) || 0; count.set(el.parentElement, n + 1);
      el.classList.add('si'); el.style.setProperty('--si', n);
    });
  });

  // "Thinking" lines cycle through their steps before landing on the final text
  const cycle = (el) => {
    const steps = el.dataset.cycle.split('|');
    if (reduce) { el.textContent = steps[steps.length - 1]; return; }
    el.textContent = steps[0];
    steps.slice(1).forEach((t, i) => setTimeout(() => { el.textContent = t; }, 1700 + i * 750));
  };

  // Count-up numbers
  const countUp = (el) => {
    const to = +el.dataset.count, suf = el.dataset.suffix || '', t0 = performance.now(), dur = 1600;
    const fmt = (v) => Math.round(v).toLocaleString('en-US') + suf;
    if (reduce) { el.textContent = fmt(to); return; }
    const step = (t) => { const p = clamp((t - t0) / dur); el.textContent = fmt(to * (1 - Math.pow(2, -10 * p))); if (p < 1) requestAnimationFrame(step); else el.textContent = fmt(to); };
    requestAnimationFrame(step);
  };

  // Reveal on scroll — elements entering together are staggered top-to-bottom, left-to-right
  const onShow = (el) => {
    el.classList.add('in');
    $$('[data-cycle]', el).forEach(cycle);
    $$('[data-count]', el).forEach(countUp);
    if (el.classList.contains('fig')) setTimeout(() => el.classList.add('settled'), reduce ? 0 : 2600);
  };
  const reveals = $$('.reveal, [data-io], .logos-note');
  if (reduce || !('IntersectionObserver' in window)) reveals.forEach(onShow);
  else {
    const io = new IntersectionObserver((entries) => {
      entries.filter((e) => e.isIntersecting).map((e) => e.target)
        .sort((a, b) => { const ra = a.getBoundingClientRect(), rb = b.getBoundingClientRect(); return (ra.top - rb.top) || (ra.left - rb.left); })
        .forEach((el, i) => { if (!el.style.getPropertyValue('--d')) el.style.setProperty('--d', Math.min(i, 7) * 90 + 'ms'); onShow(el); io.unobserve(el); });
    }, { rootMargin: '0px 0px -8% 0px' });
    reveals.forEach((el) => io.observe(el));
    // Never hidden (motion/MOTION.md §1.5): 2.5s after load everything on screen shows; reaching the page bottom shows the rest
    const flush = (all) => reveals.forEach((el) => {
      if (el.classList.contains('in')) return;
      const r = el.getBoundingClientRect();
      if (all || (r.top < innerHeight && r.bottom > 0)) { onShow(el); io.unobserve(el); }
    });
    addEventListener('load', () => setTimeout(() => flush(false), 2500));
    addEventListener('scroll', () => { if (innerHeight + scrollY >= document.documentElement.scrollHeight - 4) flush(true); }, { passive: true });
  }

  // Idle loops only run while on screen
  const live = new IntersectionObserver((es) => es.forEach((e) => {
    e.target.classList.toggle('live', e.isIntersecting && !reduce);
    if (e.isIntersecting && e.target.flowLoop) e.target.flowLoop();
  }));
  $$('.fig, .flow').forEach((el) => live.observe(el));

  // Scroll-linked: header state, statement lighting, hero tilt
  const head = document.querySelector('.site-head');
  const scrubs = $$('[data-scrub]').map((el) => ({ el, words: $$('.w', el) }));
  const shots = $$('.shot');
  const onScroll = () => {
    if (head) head.classList.toggle('scrolled', scrollY > 8);
    const vh = innerHeight;
    scrubs.forEach(({ el, words }) => {
      const r = el.getBoundingClientRect();
      const p = reduce ? 1 : clamp((vh * .85 - r.top) / (vh * .45 + r.height * .4));
      const n = Math.round(p * words.length);
      words.forEach((w, i) => w.classList.toggle('lit', i < n));
    });
    if (reduce) return;
    const small = innerWidth < 900, maxTilt = small ? 8 : 22, lift = small ? -16 : -60;
    shots.forEach((s) => {
      const r = s.getBoundingClientRect(), p = clamp(1 - (r.top - vh * .12) / (vh * .7));
      const f = s.querySelector('.shot-frame'), a = s.querySelector('.agent');
      if (f) { f.style.setProperty('--tilt', ((1 - p) * maxTilt).toFixed(2) + 'deg'); f.style.setProperty('--sc', ((small ? .98 : .93) + (small ? .02 : .07) * p).toFixed(4)); }
      if (a) a.style.setProperty('--py', ((1 - p) * lift).toFixed(1) + 'px');
    });
  };
  let ticking = false;
  addEventListener('scroll', () => { if (!ticking) { ticking = true; requestAnimationFrame(() => { ticking = false; onScroll(); }); } }, { passive: true });
  addEventListener('resize', onScroll);
  onScroll();

  // Border light follows the cursor
  if (fine && !reduce) $$('.panel, .flow, .tile, .shot-frame').forEach((el) => el.addEventListener('pointermove', (e) => {
    const r = el.getBoundingClientRect();
    el.style.setProperty('--mx', (e.clientX - r.left) + 'px'); el.style.setProperty('--my', (e.clientY - r.top) + 'px');
  }));

  // Flow diagram: draw wires between the real boxes, then send pulses trigger → Group → Classify → Route
  $$('.flow').forEach((flow) => {
    const svg = flow.querySelector('svg.wires'), chips = $$('.trig span', flow), nodes = $$('.node', flow);
    if (!svg || !chips.length || !nodes.length) return;
    let paths = [], running = false, k = 0;
    const layout = () => {
      paths = [];
      if (getComputedStyle(svg).display === 'none') { svg.innerHTML = ''; return; }
      const fr = flow.getBoundingClientRect();
      svg.setAttribute('viewBox', `0 0 ${fr.width} ${fr.height}`);
      const rel = (el) => { const r = el.getBoundingClientRect(); return { l: r.left - fr.left, r: r.right - fr.left, t: r.top - fr.top, cx: (r.left + r.right) / 2 - fr.left, cy: (r.top + r.bottom) / 2 - fr.top }; };
      const g = rel(nodes[0]), R = 14;
      chips.forEach((c) => { const a = rel(c); paths.push(`M${a.r} ${a.cy} H${g.cx - R} Q${g.cx} ${a.cy} ${g.cx} ${a.cy + R} V${g.t}`); });
      for (let i = 0; i < nodes.length - 1; i++) { const a = rel(nodes[i]), b = rel(nodes[i + 1]); paths.push(`M${a.r} ${a.cy} H${b.l}`); }
      svg.innerHTML = paths.map((d) => `<path d="${d}"/>`).join('');
    };
    const flash = (el) => { el.classList.add('hit'); setTimeout(() => el.classList.remove('hit'), 260); };
    const pulse = (d, ms) => new Promise((done) => {
      const p = document.createElement('i'); p.className = 'pulse'; p.style.offsetPath = `path('${d}')`; flow.append(p);
      const anim = p.animate([{ offsetDistance: '0%', opacity: 0 }, { opacity: 1, offset: .1 }, { opacity: 1, offset: .9 }, { offsetDistance: '100%', opacity: 0 }], { duration: ms, easing: 'cubic-bezier(.65,0,.35,1)' });
      anim.onfinish = () => { p.remove(); done(); };
    });
    flow.flowLoop = async () => {
      if (running || reduce || !CSS.supports('offset-path', "path('M0 0 H1')")) return;
      running = true;
      await wait(1600);
      layout();
      while (flow.classList.contains('live') && paths.length) {
        const c = k++ % chips.length;
        flash(chips[c]); await pulse(paths[c], 1500); flash(nodes[0]);
        for (let i = 0; i < nodes.length - 1; i++) { await pulse(paths[chips.length + i], 650); flash(nodes[i + 1]); }
        await wait(1600);
      }
      running = false;
    };
    layout();
    addEventListener('resize', layout);
    if (document.fonts) document.fonts.ready.then(layout);
  });

  // Pricing: billed yearly / monthly, prices roll to their new value
  document.querySelectorAll('[data-billing]').forEach((sw) => sw.addEventListener('click', () => {
    const yearly = sw.getAttribute('aria-checked') !== 'true';
    document.querySelectorAll('[data-billing]').forEach((s) => s.setAttribute('aria-checked', yearly));
    document.querySelectorAll('[data-yearly]').forEach((p, i) => {
      const next = yearly ? p.dataset.yearly : p.dataset.monthly;
      if (reduce || !p.animate) { p.textContent = next; return; }
      const out = p.animate([{ transform: 'none', opacity: 1 }, { transform: 'translateY(-60%)', opacity: 0, filter: 'blur(3px)' }], { duration: 180, delay: i * 40, easing: 'ease-in', fill: 'forwards' });
      setTimeout(() => { p.textContent = next; out.cancel(); p.animate([{ transform: 'translateY(60%)', opacity: 0, filter: 'blur(3px)' }, { transform: 'none', opacity: 1, filter: 'blur(0)' }], { duration: 420, easing: 'cubic-bezier(.16,1,.3,1)' }); }, 180 + i * 40);
    });
    document.querySelectorAll('[data-bill-label]').forEach((l) => { l.textContent = yearly ? 'Billed yearly' : 'Billed monthly'; });
  }));

  // Live incident timer in mockups
  document.querySelectorAll('[data-tick]').forEach((el) => {
    let [h, m, s] = el.textContent.split(':').map(Number); let t = h * 3600 + m * 60 + s;
    const p = (n) => String(n).padStart(2, '0');
    setInterval(() => { t++; el.textContent = `${p(Math.floor(t / 3600))}:${p(Math.floor(t / 60) % 60)}:${p(t % 60)}`; }, 1000);
  });
})();
