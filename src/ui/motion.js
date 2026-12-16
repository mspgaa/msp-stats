// Menu motion (JJ, 2026-12-16): menus glide instead of jumping.
// Only used off the live screen; live taps stay instant.

const reduced = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

// iPad Safari only shows the :active (pressed) look if something listens for touchstart.
export function enablePressedLook() {
  document.addEventListener('touchstart', () => {}, { passive: true });
}

// Restart a one-off CSS animation class on an element.
export function replay(el, cls) {
  if (!el) return;
  el.classList.remove(cls);
  void el.offsetWidth;
  el.classList.add(cls);
}

// A row of square buttons that stands in for a <select>. The select stays in the
// page (hidden) and keeps the value, so the rest of the app reads it as before.
export function segFor(select, labels = {}) {
  const seg = document.createElement('div');
  seg.className = 'seg sel';
  seg.dataset.glideKey = select.id;
  seg.setAttribute('role', 'radiogroup');
  seg.innerHTML = [...select.options].map((o) =>
    `<button type="button" role="radio" data-seg-val="${o.value.replace(/"/g, '&quot;')}">${labels[o.value] ?? o.textContent}</button>`).join('');
  select.hidden = true;
  select.after(seg);
  seg.addEventListener('click', (e) => {
    const b = e.target.closest('[data-seg-val]');
    if (!b) return;
    e.preventDefault(); // the row sits inside a <label>
    if (select.value !== b.dataset.segVal) {
      select.value = b.dataset.segVal;
      select.dispatchEvent(new Event('change', { bubbles: true }));
    }
    syncSeg(select);
  });
  select.segRow = seg;
  syncSeg(select);
  return seg;
}

// Show the select's current value on its button row (call after setting .value in code).
export function syncSeg(select) {
  const seg = select.segRow;
  if (!seg) return;
  for (const b of seg.querySelectorAll('[data-seg-val]')) {
    const hit = b.dataset.segVal === select.value;
    b.classList.toggle('on', hit);
    b.setAttribute('aria-checked', hit);
  }
  glide(seg.parentElement);
}
export function syncAllSegs() {
  for (const s of document.querySelectorAll('select')) if (s.segRow) syncSeg(s);
}

// Glide (JJ, 2026-12-16, app-wide): in every row of choices (button rows, live
// tabs and filters, the file list on Export) the black block slides quickly from
// the old choice to the new one instead of jumping. The tap itself takes effect
// at once; only the block moves. Rows are often rebuilt from scratch, so the last
// position of each row is remembered by a key.
const GROUPS = '.seg, .tabs, .export-list';
const lastPos = new Map();
function glideKey(g) {
  if (g.dataset.glideKey) return g.dataset.glideKey;
  if (g.id) return g.id;
  const b = g.querySelector(':scope > button');
  return `${g.className}|${b ? Object.keys(b.dataset).join(',') + (b.dataset.filter ?? '') : ''}`;
}
export function glide(root = document) {
  const groups = root.matches?.(GROUPS) ? [root] : [];
  groups.push(...root.querySelectorAll(GROUPS));
  for (const g of groups) {
    g.classList.add('glides');
    let t = g.querySelector(':scope > .glide');
    if (!t) { t = document.createElement('i'); t.className = 'glide'; t.setAttribute('aria-hidden', 'true'); g.prepend(t); }
    const on = g.querySelector(':scope > button.on');
    const key = glideKey(g);
    if (!on || !on.offsetWidth) { t.style.opacity = '0'; lastPos.delete(key); continue; }
    const r = { x: on.offsetLeft, y: on.offsetTop, w: on.offsetWidth, h: on.offsetHeight };
    const set = (p) => { t.style.width = `${p.w}px`; t.style.height = `${p.h}px`; t.style.transform = `translate(${p.x}px, ${p.y}px)`; };
    const prev = lastPos.get(key);
    const moved = prev && (prev.x !== r.x || prev.y !== r.y || prev.w !== r.w || prev.h !== r.h);
    const fresh = !t.style.width;
    if (fresh || !moved) {
      t.style.transition = 'none';
      set(fresh && prev ? prev : r);
      void t.offsetWidth;
      t.style.transition = '';
    }
    set(r);
    t.style.opacity = '';
    lastPos.set(key, r);
  }
}

// Hold to confirm: a red fill runs across while the button is held; letting go
// early drains it and nothing happens. Works with finger or mouse.
export function holdToConfirm(root, selector, ms, onDone) {
  let timer = null;
  let held = null;
  const stop = () => {
    clearTimeout(timer);
    if (held) held.classList.remove('holding');
    held = null;
  };
  root.addEventListener('pointerdown', (e) => {
    const b = e.target.closest(selector);
    if (!b || b.disabled) return;
    held = b;
    b.style.setProperty('--hold', `${ms}ms`);
    b.classList.add('holding');
    // Done when the red fill reaches the end (backup timer in case no event comes).
    timer = setTimeout(() => finish(b), ms + 200);
  });
  const finish = (b) => {
    if (held !== b || !b.classList.contains('holding')) return;
    stop();
    b.classList.add('confirmed');
    onDone(b);
  };
  root.addEventListener('transitionend', (e) => { const b = e.target.closest?.(selector); if (b && e.pseudoElement === '::before') finish(b); });
  for (const ev of ['pointerup', 'pointercancel', 'pointerleave']) root.addEventListener(ev, (e) => { if (held && (ev !== 'pointerleave' || e.target === held)) stop(); }, true);
}

// Wait for an element's short transition or animation to finish (with a backup
// timer), or not at all when motion is turned down.
export function afterMotion(el, ms) {
  if (reduced()) return Promise.resolve();
  return new Promise((resolve) => {
    let done = false;
    const end = () => { if (done) return; done = true; el.removeEventListener('transitionend', end); el.removeEventListener('animationend', end); resolve(); };
    el.addEventListener('transitionend', end);
    el.addEventListener('animationend', end);
    setTimeout(end, ms + 150);
  });
}
