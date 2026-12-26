// <sc-toast></sc-toast>  - a live region stack, bottom-centre on mobile, bottom-right on desktop.
// Use the helper (creates <sc-toast> in the section on first use):
//   import { toast } from '<ui>/components/sc-toast.js';
//   const id = toast('Saved', { kind: 'success' });            kind: info|success|warning|danger
//   toast('Could not copy', { kind: 'danger', timeout: 0, action: { label: 'Retry', onClick: fn } });  timeout 0 = sticky
//   el.dismiss(id)
// Toasts pause while hovered or focused. danger uses role="alert"; the rest role="status".
import { ScElement, define } from './base.js';
import { esc, icon, layerRoot } from '../lib/dom.js';

const ICONS = { info: 'info', success: 'success', warning: 'alert', danger: 'error' };
let seq = 0;

export class ScToast extends ScElement {
  setup() {
    this.classList.add('sc-toast');
    this.innerHTML = '<ol class="sc-toast__stack" role="list"></ol>';
    this._stack = this.firstElementChild;
    this._timers = new Map();
  }

  show(message, { kind = 'info', timeout, action = null, title = '' } = {}) {
    if (!this._scInit) { this._scInit = true; this.setup(); }
    const id = `t${++seq}`;
    const li = document.createElement('li');
    li.className = 'sc-toast__item';
    li.dataset.kind = kind;
    li.dataset.id = id;
    li.setAttribute('role', kind === 'danger' ? 'alert' : 'status');
    li.innerHTML = `${icon(ICONS[kind] || 'info', { cls: 'sc-toast__icon' })}
      <div class="sc-toast__msg">${title ? `<strong>${esc(title)}</strong> ` : ''}${esc(message)}</div>
      ${action ? `<button type="button" class="btn btn--sm btn--outline sc-toast__action">${esc(action.label)}</button>` : ''}
      <button type="button" class="btn btn--ghost btn--icon btn--sm sc-toast__close" aria-label="Dismiss">${icon('close')}</button>`;
    li.querySelector('.sc-toast__close').addEventListener('click', () => this.dismiss(id));
    if (action) li.querySelector('.sc-toast__action').addEventListener('click', () => { try { action.onClick && action.onClick(); } finally { this.dismiss(id); } });
    const ms = timeout ?? (kind === 'danger' ? 8000 : 4500);
    const arm = () => { if (ms > 0) this._timers.set(id, setTimeout(() => this.dismiss(id), ms)); };
    const disarm = () => clearTimeout(this._timers.get(id));
    li.addEventListener('mouseenter', disarm); li.addEventListener('mouseleave', arm);
    li.addEventListener('focusin', disarm); li.addEventListener('focusout', arm);
    this._stack.append(li);
    // keep at most 4 visible
    while (this._stack.children.length > 4) this.dismiss(this._stack.firstElementChild.dataset.id, true);
    requestAnimationFrame(() => li.classList.add('is-in'));
    arm();
    return id;
  }

  dismiss(id, instant = false) {
    const li = this._stack && this._stack.querySelector(`[data-id="${id}"]`);
    clearTimeout(this._timers.get(id)); this._timers.delete(id);
    if (!li) return;
    if (instant || matchMedia('(prefers-reduced-motion: reduce)').matches) { li.remove(); return; }
    li.classList.remove('is-in'); li.classList.add('is-out');
    setTimeout(() => li.remove(), 220);
  }

  clear() { for (const li of Array.from(this._stack.children)) this.dismiss(li.dataset.id, true); }
}

define('sc-toast', ScToast);

/** Show a toast using the page's <sc-toast> (created on demand). Returns its id. */
export function toast(message, opts) {
  let el = document.querySelector('sc-toast');
  if (!el) { el = document.createElement('sc-toast'); layerRoot().append(el); }
  return el.show(message, opts);
}
