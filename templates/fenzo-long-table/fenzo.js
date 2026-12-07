/* Fenzo — behaviours. No dependencies. The shared motion engine (motion/motion.js) does the reveals.
   ?static in the URL (or reduced motion) = no motion: everything shown at once. */
(() => {
  const root = document.documentElement;
  const still = /[?&]static\b/.test(location.search);
  if (still) root.classList.add('static');
  root.classList.add('js');
  const reduce = still || matchMedia('(prefers-reduced-motion: reduce)').matches;

  const ready = (fn) => (document.readyState === 'loading' ? document.addEventListener('DOMContentLoaded', fn) : fn());
  ready(() => {
    // Legacy reveal hook
    document.querySelectorAll('.reveal').forEach((e) => e.classList.add('in'));

    // Phone menu
    const open = document.querySelector('[data-menu-open]');
    const mnav = document.querySelector('.mnav');
    if (open && mnav) open.addEventListener('click', () => {
      const on = open.getAttribute('aria-expanded') !== 'true';
      open.setAttribute('aria-expanded', String(on));
      mnav.hidden = !on;
    });

    // Pages dropdown (click / keyboard; hover handled in CSS)
    document.querySelectorAll('.nav__drop').forEach((d) => {
      const b = d.querySelector('.nav__btn');
      b.addEventListener('click', () => { const on = !d.classList.contains('is-open'); d.classList.toggle('is-open', on); b.setAttribute('aria-expanded', String(on)); });
      document.addEventListener('click', (e) => { if (!d.contains(e.target)) { d.classList.remove('is-open'); b.setAttribute('aria-expanded', 'false'); } });
      d.addEventListener('keydown', (e) => { if (e.key === 'Escape') { d.classList.remove('is-open'); b.setAttribute('aria-expanded', 'false'); b.focus(); } });
    });

    // Rails: the arrow pair scrolls one card at a time
    document.querySelectorAll('[data-rail]').forEach((rail) => {
      const sec = rail.closest('section') || document;
      const step = () => { const c = rail.firstElementChild; return c ? c.getBoundingClientRect().width + parseFloat(getComputedStyle(rail).columnGap || 24) : rail.clientWidth; };
      const go = (dir) => rail.scrollBy({ left: dir * step(), behavior: reduce ? 'auto' : 'smooth' });
      sec.querySelector('[data-rail-prev]')?.addEventListener('click', () => go(-1));
      sec.querySelector('[data-rail-next]')?.addEventListener('click', () => go(1));
    });

    // Gallery: drag the photo collage sideways (pointer + arrow keys)
    document.querySelectorAll('[data-drag]').forEach((track) => {
      const inner = track.querySelector('.gallery__inner');
      if (!inner) return;
      let x = 0, start = 0, base = 0, down = false;
      const max = () => Math.max(0, inner.scrollWidth - track.clientWidth + 40);
      const set = (v) => { x = Math.min(0, Math.max(-max(), v)); inner.style.transform = `translateX(${x}px)`; };
      const extent = () => { let r = 0; inner.querySelectorAll('img').forEach((i) => { r = Math.max(r, i.offsetLeft + i.offsetWidth); }); return r; };
      Object.defineProperty(inner, 'scrollWidth', { get: extent });
      track.tabIndex = 0;
      track.setAttribute('role', 'region');
      track.setAttribute('aria-label', 'Photo gallery: drag or use the arrow keys to see more');
      track.addEventListener('pointerdown', (e) => { down = true; start = e.clientX; base = x; inner.style.transition = 'none'; track.classList.add('is-drag'); track.setPointerCapture(e.pointerId); });
      track.addEventListener('pointermove', (e) => { if (down) set(base + (e.clientX - start)); });
      const up = () => { if (!down) return; down = false; inner.style.transition = ''; track.classList.remove('is-drag'); };
      track.addEventListener('pointerup', up);
      track.addEventListener('pointercancel', up);
      track.addEventListener('keydown', (e) => { if (e.key === 'ArrowRight') set(x - track.clientWidth * 0.4); if (e.key === 'ArrowLeft') set(x + track.clientWidth * 0.4); });
      addEventListener('resize', () => set(x));
    });
  });
})();
