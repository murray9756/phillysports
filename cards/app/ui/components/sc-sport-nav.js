// <sc-sport-nav label="Shop by sport" total="120" all-label="All"></sc-sport-nav>
// nav.options  = facet counts [{v, n}] for the sport facet (raw index values; facetCounts().counts.sport)
// nav.selected = ['baseball'] (or attribute selected="baseball,hockey")
// Row of sport groupings with original icons (icons.svg sport-*): "All" + the core sports (always, 0 = dimmed)
// + any other sport present. Single choice: choosing a sport selects only it; choosing it again or "All" clears.
// Attributes: label (aria), total (count shown on "All"), all-label, no-all, core (comma list of always-shown keys),
//             href (template with {v}: render links instead of buttons, e.g. "#/?sport={v}"), all-href (link of
//             "All" in link mode; default "#/"). Link mode emits no event; zero-count sports render as inert text.
// Event: sc-sport-select {value: string|null} (buttons only; cancelable has no effect).
// Keyboard: Tab into the row, ←/→/Home/End move between sports, Enter/Space choose.
import { ScElement, define } from './base.js';
import { esc, emit, icon, boolAttr, scrollEdges } from '../lib/dom.js';
import { number } from '../lib/format.js';
import { sportNavOptions, CORE_SPORTS, ALL_ICON } from '../lib/sports.js';

export class ScSportNav extends ScElement {
  static observedAttributes = ['label', 'total', 'all-label', 'no-all', 'core', 'selected', 'href', 'all-href'];
  static props = ['options', 'selected'];

  get options() { return this._options || []; }
  set options(v) { this._options = Array.isArray(v) ? v : []; this.requestUpdate(); }

  get selected() {
    if (this._selected) return this._selected;
    const a = this.getAttribute('selected');
    return a ? a.split(',').map((s) => s.trim()).filter(Boolean) : [];
  }
  set selected(v) { this._selected = Array.isArray(v) ? v.map(String) : v == null ? [] : [String(v)]; this.requestUpdate(); }

  /** Entries as rendered (pure; see lib/sports.js sportNavOptions). */
  get entries() {
    const coreAttr = this.getAttribute('core');
    const core = coreAttr != null ? coreAttr.split(',').map((s) => s.trim()).filter(Boolean) : CORE_SPORTS;
    return sportNavOptions(this.options, this.selected, { core });
  }

  setup() {
    this.addEventListener('click', (e) => {
      const b = e.target.closest('button.sc-sport');
      if (!b || b.disabled || !this.contains(b)) return;
      const v = b.dataset.v || null;
      const sel = this.selected;
      const value = v && !(sel.length === 1 && sel[0] === v) ? v : null;
      this._selected = value ? [value] : [];
      this.requestUpdate();
      emit(this, 'sc-sport-select', { value });
    });
    this.addEventListener('keydown', (e) => {
      if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(e.key)) return;
      const items = [...this.querySelectorAll('.sc-sport:not([disabled])')];
      const i = items.indexOf(document.activeElement);
      if (i < 0) return;
      e.preventDefault();
      const j = e.key === 'Home' ? 0 : e.key === 'End' ? items.length - 1 : Math.max(0, Math.min(items.length - 1, i + (e.key === 'ArrowRight' ? 1 : -1)));
      items[j].focus();
      this._reveal(items[j]);
    });
  }

  _reveal(el) {
    const list = this.querySelector('.sc-sport-nav__list');
    if (!list || !el || list.scrollWidth <= list.clientWidth) return;
    const l = el.offsetLeft - list.offsetLeft; const r = l + el.offsetWidth;
    if (l < list.scrollLeft) list.scrollLeft = Math.max(0, l - 16);
    else if (r > list.scrollLeft + list.clientWidth) list.scrollLeft = r - list.clientWidth + 16;
  }

  render() {
    const entries = this.entries;
    const sel = new Set(this.selected);
    const tpl = this.getAttribute('href');
    const allHref = this.getAttribute('all-href');
    const totalAttr = this.getAttribute('total');
    const total = totalAttr != null && totalAttr !== '' ? Number(totalAttr) : entries.reduce((n, e) => n + e.n, 0);
    const focusV = this.contains(document.activeElement) && document.activeElement.classList.contains('sc-sport') ? document.activeElement.dataset.v ?? '' : null;
    const list = this.querySelector('.sc-sport-nav__list');
    const scroll = list ? list.scrollLeft : 0;

    const item = (v, label, ic, n, { present = true, pressed = false } = {}) => {
      const inner = `<span class="sc-sport__icon">${icon(ic)}</span><span class="sc-sport__label">${esc(label)}</span><span class="sc-sport__n num" aria-hidden="true">${esc(number(n))}</span><span class="visually-hidden">, ${esc(number(n))} ${n === 1 ? 'card' : 'cards'}</span>`;
      const cls = `sc-sport${present ? '' : ' is-empty'}${pressed ? ' is-selected' : ''}`;
      if (tpl) {
        const href = v ? tpl.replace('{v}', encodeURIComponent(v)) : (allHref || '#/');
        if (!present && !pressed) return `<li><span class="${cls}" data-v="${esc(v)}" aria-disabled="true">${inner}</span></li>`;
        return `<li><a class="${cls} plain" href="${esc(href)}" data-v="${esc(v)}"${pressed ? ' aria-current="true"' : ''}>${inner}</a></li>`;
      }
      return `<li><button type="button" class="${cls}" data-v="${esc(v)}" aria-pressed="${pressed}"${!present && !pressed ? ' disabled' : ''}>${inner}</button></li>`;
    };

    const rows = [];
    if (!boolAttr(this, 'no-all')) rows.push(item('', this.getAttribute('all-label') || 'All', ALL_ICON, total, { present: true, pressed: sel.size === 0 }));
    for (const e of entries) rows.push(item(e.v, e.label, e.icon, e.n, { present: e.present, pressed: sel.has(e.v) }));
    this.innerHTML = `<nav class="sc-sport-nav" aria-label="${esc(this.getAttribute('label') || 'Browse by sport')}"><ul class="sc-sport-nav__list" role="list">${rows.join('')}</ul></nav>`;
    const nl = this.querySelector('.sc-sport-nav__list');
    nl.scrollLeft = scroll;
    scrollEdges(nl); // fade the edge that has more sports (phones)
    if (focusV != null) {
      const f = [...this.querySelectorAll('.sc-sport')].find((b) => (b.dataset.v ?? '') === focusV);
      if (f && !f.disabled) f.focus({ preventScroll: true });
    }
    const current = this.querySelector('.sc-sport.is-selected');
    if (current && sel.size) requestAnimationFrame(() => this._reveal(current));
  }
}

define('sc-sport-nav', ScSportNav);
