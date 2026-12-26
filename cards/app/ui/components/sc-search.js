// <sc-search value="" placeholder="Search players, sets, teams…" label="Search the collection" debounce="150" hotkey="/"></sc-search>
// Event: sc-search {value} (debounced while typing; immediate on Enter and on clear).
// Pressing the hotkey ("/" by default; hotkey="" disables) in the section, outside a text field, focuses it.
import { ScElement, define } from './base.js';
import { esc, icon, emit, debounce, keyInSection, numAttr } from '../lib/dom.js';

export class ScSearch extends ScElement {
  static observedAttributes = ['value', 'placeholder', 'label'];

  get value() { return this._input ? this._input.value : (this.getAttribute('value') || ''); }
  set value(v) { if (this._input) { this._input.value = v ?? ''; this._syncClear(); } else this.setAttribute('value', v ?? ''); }

  setup() {
    const id = `sc-search-${Math.random().toString(36).slice(2, 8)}`;
    this.innerHTML = `
      <div class="sc-search" role="search">
        <label class="visually-hidden" for="${id}"></label>
        ${icon('search', { cls: 'sc-search__icon' })}
        <input id="${id}" class="sc-search__input" type="search" autocomplete="off" spellcheck="false" enterkeyhint="search">
        <kbd class="sc-search__kbd" aria-hidden="true"></kbd>
        <button type="button" class="btn btn--ghost btn--icon btn--sm sc-search__clear" aria-label="Clear search" hidden>${icon('close')}</button>
      </div>`;
    this._input = this.querySelector('input');
    this._label = this.querySelector('label');
    this._clear = this.querySelector('.sc-search__clear');
    this._input.value = this.getAttribute('value') || '';
    const fire = () => { this._last = this._input.value; emit(this, 'sc-search', { value: this._input.value.trim() }); };
    this._fire = debounce(fire, numAttr(this, 'debounce', 150));
    this._input.addEventListener('input', () => { this._syncClear(); this._fire(); });
    this._input.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') { e.preventDefault(); this._fire.flush(); }
      if (e.key === 'Escape' && this._input.value) { e.stopPropagation(); this.clear(); }
    });
    this._clear.addEventListener('click', () => { this.clear(); this._input.focus(); });
    this._onKey = (e) => {
      const hk = this.getAttribute('hotkey') ?? '/';
      if (!hk || e.key !== hk || e.ctrlKey || e.metaKey || e.altKey) return;
      if (!keyInSection(e)) return;
      if (!this.offsetParent && getComputedStyle(this).position !== 'fixed') return; // hidden
      e.preventDefault();
      this._input.focus();
      this._input.select();
    };
    this._syncClear();
  }

  connected() { document.addEventListener('keydown', this._onKey); }
  disconnected() { document.removeEventListener('keydown', this._onKey); }

  attributeChanged(name, o, n) {
    if (name === 'value' && this._input && n !== this._input.value) { this._input.value = n || ''; this._syncClear(); }
  }

  clear() { this._input.value = ''; this._syncClear(); this._fire.flush(); }
  focus() { this._input.focus(); }

  _syncClear() { this._clear.hidden = !this._input.value; }

  render() {
    const label = this.getAttribute('label') || 'Search';
    this._label.textContent = label;
    this._input.placeholder = this.getAttribute('placeholder') || 'Search…';
    const hk = this.getAttribute('hotkey') ?? '/';
    const kbd = this.querySelector('.sc-search__kbd');
    kbd.textContent = hk;
    kbd.hidden = !hk;
    if (hk) this._input.setAttribute('aria-keyshortcuts', hk); else this._input.removeAttribute('aria-keyshortcuts');
  }
}

define('sc-search', ScSearch);
