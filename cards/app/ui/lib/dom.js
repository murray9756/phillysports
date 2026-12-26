// Small DOM helpers. Importable in node (nothing touches `document` at import time).

/** Escape text for HTML content and attribute values. */
export function esc(v) {
  return String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

/** Marker for pre-escaped HTML inside `html` templates. */
export class Raw { constructor(s) { this.s = String(s); } toString() { return this.s; } }
export const raw = (s) => new Raw(s);

/**
 * Tagged template that escapes interpolations. Arrays are joined; Raw values,
 * nested html`` results and null/false (-> '') pass through.
 *   el.innerHTML = html`<p title="${t}">${name}</p>`;
 */
export function html(strings, ...vals) {
  let out = strings[0];
  for (let i = 0; i < vals.length; i++) out += fmtVal(vals[i]) + strings[i + 1];
  return new Raw(out);
}
function fmtVal(v) {
  if (v == null || v === false) return '';
  if (v instanceof Raw) return v.s;
  if (Array.isArray(v)) return v.map(fmtVal).join('');
  return esc(v);
}

/** h('button', {class:'btn', onclick: fn, 'aria-label': 'x'}, 'text', childEl) -> Element */
export function h(tag, attrs = {}, ...children) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v == null || v === false) continue;
    if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2), v);
    else if (k === 'dataset') Object.assign(el.dataset, v);
    else if (k === 'style' && typeof v === 'object') Object.assign(el.style, v);
    else if (k in el && typeof v !== 'string' && k !== 'list') el[k] = v;
    else el.setAttribute(k, v === true ? '' : String(v));
  }
  for (const c of children.flat(Infinity)) {
    if (c == null || c === false) continue;
    el.append(c instanceof Node ? c : document.createTextNode(String(c)));
  }
  return el;
}

export const qs = (sel, root = document) => root.querySelector(sel);
export const qsa = (sel, root = document) => Array.from(root.querySelectorAll(sel));

/** Delegated listener: on(list, 'click', 'button[data-id]', (e, btn) => ...). Returns an off() function. */
export function on(root, type, selector, handler, opts) {
  const fn = (e) => {
    const t = e.target instanceof Element ? e.target.closest(selector) : null;
    if (t && root.contains(t)) handler(e, t);
  };
  root.addEventListener(type, fn, opts);
  return () => root.removeEventListener(type, fn, opts);
}

/** Dispatch a bubbling, composed CustomEvent. Returns false if a listener called preventDefault(). */
export function emit(el, name, detail = {}, { cancelable = false } = {}) {
  return el.dispatchEvent(new CustomEvent(name, { detail, bubbles: true, composed: true, cancelable }));
}

export function debounce(fn, ms = 150) {
  let t;
  const d = (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); };
  d.flush = (...a) => { clearTimeout(t); fn(...a); };
  d.cancel = () => clearTimeout(t);
  return d;
}

export function throttle(fn, ms = 100) {
  let last = 0; let t;
  return (...a) => {
    const now = Date.now();
    clearTimeout(t);
    if (now - last >= ms) { last = now; fn(...a); } else t = setTimeout(() => { last = Date.now(); fn(...a); }, ms - (now - last));
  };
}

let uidN = 0;
export const uid = (prefix = 'sc') => `${prefix}-${(++uidN).toString(36)}`;

export const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));

/** Boolean attribute semantics: present and not "false". */
export function boolAttr(el, name) {
  const v = el.getAttribute(name);
  return v !== null && v !== 'false';
}
export function numAttr(el, name, dflt = null) {
  const v = el.getAttribute(name);
  if (v === null || v === '') return dflt;
  const n = Number(v);
  return Number.isFinite(n) ? n : dflt;
}

export function prefersReducedMotion() {
  return typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
}

// ---------------------------------------------------------------- icons
/** Absolute URL of the sprite, derived from this module's own URL (works from any subfolder). */
export const SPRITE_URL = new URL('../icons.svg', import.meta.url).href;

/** icon('search') -> '<svg class="icon" aria-hidden="true"><use href=".../icons.svg#search"/></svg>' (a Raw). */
export function icon(name, { label = '', cls = '' } = {}) {
  const a11y = label ? `role="img" aria-label="${esc(label)}"` : 'aria-hidden="true" focusable="false"';
  return raw(`<svg class="icon${cls ? ` ${esc(cls)}` : ''}" ${a11y}><use href="${esc(SPRITE_URL)}#${esc(name)}"></use></svg>`);
}

// ---------------------------------------------------------------- layers
/** Where floating elements (toasts) go: inside the section, so its scoped styles reach them. */
export const layerRoot = () => document.getElementById('cards-root') || document.body;

// ---------------------------------------------------------------- scroll lock
/**
 * True when a page-wide shortcut may act on this key event: focus is inside the section or nowhere. Never while
 * typing, in the site's own header, menu, footer or pop-up, or while that pop-up is open.
 */
export function keyInSection(e) {
  const t = e.target;
  if (!t || t === document || t === document.body || t === document.documentElement) return !document.querySelector('.feedback-modal-overlay.active');
  if (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName)) return false;
  return Boolean(t.closest && t.closest('#cards-root'));
}

const scrollLocks = new Set();
let lockedY = 0;

/**
 * Stop the page behind a modal surface (dialog, bottom sheet, drawer) from scrolling, iOS included:
 * iOS Safari ignores overflow:hidden on <body> for touch scrolling, so the body is pinned with
 * position:fixed at the current offset and the offset is restored on unlock. Reference-counted
 * by `owner` (any value; one lock per owner), so nested surfaces work. Adds html.sc-scroll-locked.
 */
export function lockScroll(owner = 'default') {
  if (typeof document === 'undefined' || scrollLocks.has(owner)) return;
  scrollLocks.add(owner);
  if (scrollLocks.size > 1) return;
  const root = document.documentElement; const b = document.body;
  lockedY = window.scrollY || window.pageYOffset || 0;
  const gap = window.innerWidth - root.clientWidth; // desktop scrollbar width, 0 on phones
  root.classList.add('sc-scroll-locked');
  Object.assign(b.style, { position: 'fixed', top: `${-lockedY}px`, left: '0', right: '0', width: '100%', paddingRight: gap > 0 ? `${gap}px` : '' });
}
/** Release the lock taken by `owner`; the page scroll position is restored when the last lock goes. */
export function unlockScroll(owner = 'default') {
  if (typeof document === 'undefined' || !scrollLocks.delete(owner) || scrollLocks.size) return;
  const b = document.body;
  for (const k of ['position', 'top', 'left', 'right', 'width', 'paddingRight']) b.style[k] = '';
  document.documentElement.classList.remove('sc-scroll-locked');
  window.scrollTo(0, lockedY);
}
/** True while any scroll lock is held. */
export function isScrollLocked() { return scrollLocks.size > 0; }

/**
 * Mark which ends of a horizontal scroller have more content: sets `data-more-start` / `data-more-end` on `el`
 * (cards.css fades those edges so a sideways row visibly continues). Updates on scroll and resize; call
 * again after re-rendering the content. Returns the update function. No-op outside a browser.
 */
export function scrollEdges(el) {
  if (!el || typeof window === 'undefined') return () => {};
  const update = () => {
    const max = el.scrollWidth - el.clientWidth;
    const x = Math.abs(el.scrollLeft);
    el.toggleAttribute('data-more-start', max > 2 && x > 2);
    el.toggleAttribute('data-more-end', max > 2 && x < max - 2);
  };
  if (!el._scEdges) {
    el._scEdges = update;
    el.addEventListener('scroll', update, { passive: true });
    if (typeof ResizeObserver === 'function') new ResizeObserver(update).observe(el);
  }
  update();
  requestAnimationFrame(update);
  return update;
}

/** Resolve a relative media path against a base ('' | 'sub/folder/' | '/'); data:, blob: and absolute URLs pass through. */
export function resolveUrl(path, base = '') {
  if (!path) return '';
  if (/^(data:|blob:|[a-z]+:\/\/|\/)/i.test(path) || !base) return path;
  return base.endsWith('/') ? base + path : `${base}/${path}`;
}
