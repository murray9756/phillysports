// <sc-sort value="value" dir="desc" keys="value,year,player,set,addedAt,grade" label="Sort by"></sc-sort>
// sort.options = [{key, label, dir?}] replaces the keys (dir = default direction for that key).
// Event: sc-sort-change {key, dir}. Changing the key resets dir to the key's default.
import { ScElement, define } from './base.js';
import { esc, icon, emit } from '../lib/dom.js';
import { SORTS } from '../lib/filter.js';

export class ScSort extends ScElement {
  static observedAttributes = ['value', 'dir', 'keys', 'label'];
  static props = ['options'];

  get options() {
    if (this._options) return this._options;
    const keys = (this.getAttribute('keys') || 'value,year,player,set,addedAt,grade').split(',').map((k) => k.trim()).filter(Boolean);
    return keys.map((k) => ({ key: k, label: (SORTS[k] && SORTS[k].label) || k, dir: (SORTS[k] && SORTS[k].dir) || 'asc' }));
  }
  set options(v) { this._options = Array.isArray(v) ? v.map((o) => ({ dir: (SORTS[o.key] && SORTS[o.key].dir) || 'asc', ...o })) : null; this.requestUpdate(); }

  get value() { return this.getAttribute('value') || (this.options[0] && this.options[0].key) || ''; }
  get dir() {
    const d = this.getAttribute('dir');
    if (d === 'asc' || d === 'desc') return d;
    const o = this.options.find((x) => x.key === this.value);
    return o ? o.dir : 'asc';
  }

  setup() {
    this.addEventListener('change', (e) => {
      if (!e.target.matches('select')) return;
      const key = e.target.value;
      const o = this.options.find((x) => x.key === key);
      this.setAttribute('value', key);
      this.setAttribute('dir', o ? o.dir : 'asc');
      emit(this, 'sc-sort-change', { key, dir: this.dir });
    });
    this.addEventListener('click', (e) => {
      if (!e.target.closest('.sc-sort__dir')) return;
      this.setAttribute('dir', this.dir === 'asc' ? 'desc' : 'asc');
      emit(this, 'sc-sort-change', { key: this.value, dir: this.dir });
    });
  }

  render() {
    const id = this._id || (this._id = `sc-sort-${Math.random().toString(36).slice(2, 8)}`);
    const v = this.value; const d = this.dir;
    const sig = JSON.stringify([this.options, this.getAttribute('label')]);
    if (sig !== this._sig) {
      this._sig = sig;
      this.innerHTML = `
      <div class="sc-sort">
        <label class="sc-sort__label" for="${id}">${esc(this.getAttribute('label') || 'Sort')}</label>
        <div class="input-group">
          <select id="${id}" class="sc-sort__select">${this.options.map((o) => `<option value="${esc(o.key)}">${esc(o.label)}</option>`).join('')}</select>
          <button type="button" class="btn btn--outline btn--icon sc-sort__dir"></button>
        </div>
      </div>`;
    }
    // update in place so focus stays on the select / button
    this.querySelector('select').value = v;
    const b = this.querySelector('.sc-sort__dir');
    const label = d === 'asc' ? 'Ascending' : 'Descending';
    b.setAttribute('aria-label', `${label}; switch to ${d === 'asc' ? 'descending' : 'ascending'}`);
    b.title = label;
    b.innerHTML = String(icon(d === 'asc' ? 'arrow-up' : 'arrow-down'));
  }
}

define('sc-sort', ScSort);
