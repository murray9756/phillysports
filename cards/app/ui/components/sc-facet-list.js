// <sc-facet-list key="sport" label="Sport" kind="value|decade|flags|range" limit="8" collapsed format="number|money|grade"></sc-facet-list>
// Properties:
//   options  = [{v, n, label?}]          (value/decade/flags; from filter.facetCounts().counts[key])
//   bounds   = {min, max}                (range; from filter.facetCounts().bounds[key])
//   selected = ['baseball'] | [lo, hi]   (range: [number|null, number|null])
//   labels   = {v: 'Label'} or a function (v) => label   (optional; flags/sport/grader have defaults)
// Event: sc-facet-change {key, kind, selected}   (range: selected = [lo, hi])
// Options with n = 0 that are not selected are disabled. A filter box appears above 12 options.
import { ScElement, define } from './base.js';
import { esc, icon, emit, boolAttr, numAttr, debounce } from '../lib/dom.js';
import { flagLabel, titleCase, number, money, gradeNumber } from '../lib/format.js';

let n = 0;

export class ScFacetList extends ScElement {
  static observedAttributes = ['key', 'label', 'kind', 'limit', 'collapsed', 'format', 'currency'];
  static props = ['options', 'bounds', 'selected', 'labels'];

  get options() { return this._options || []; }
  set options(v) { this._options = Array.isArray(v) ? v : []; this._partial(); }
  get bounds() { return this._bounds || { min: null, max: null }; }
  set bounds(v) { this._bounds = v || null; this._partial(); }
  get selected() { return this._selected || []; }
  set selected(v) { this._selected = Array.isArray(v) ? v.slice() : []; this._partial(); }
  get labels() { return this._labels || null; }
  set labels(v) { this._labels = v; this.requestUpdate(); }

  get key() { return this.getAttribute('key') || ''; }
  get kind() { return this.getAttribute('kind') || 'value'; }

  setup() {
    this._uid = `sc-facet-${++n}`;
    this._expanded = !boolAttr(this, 'collapsed');
    this._showAll = false;
    this._filter = '';
    this.addEventListener('click', (e) => {
      if (e.target.closest('.sc-facet__toggle')) {
        this._expanded = !this._expanded;
        this.render();
        this.querySelector('.sc-facet__toggle').focus();
      } else if (e.target.closest('.sc-facet__more')) {
        this._showAll = !this._showAll;
        this.render();
        this.querySelector('.sc-facet__more')?.focus();
      } else if (e.target.closest('.sc-facet__clear')) {
        this._selected = [];
        this.render();
        this.querySelector('.sc-facet__toggle').focus();
        emit(this, 'sc-facet-change', { key: this.key, kind: this.kind, selected: this.kind === 'range' ? [null, null] : [] });
      }
    });
    this.addEventListener('change', (e) => {
      const cb = e.target.closest('input[type="checkbox"]');
      if (!cb) return;
      const set = new Set(this.selected.map(String));
      if (cb.checked) set.add(cb.value); else set.delete(cb.value);
      this._selected = [...set];
      this._renderHead();
      emit(this, 'sc-facet-change', { key: this.key, kind: this.kind, selected: this._selected });
    });
    const fireRange = debounce(() => {
      const lo = this.querySelector('.sc-facet__min'); const hi = this.querySelector('.sc-facet__max');
      const p = (el) => (el.value === '' || !Number.isFinite(Number(el.value)) ? null : Number(el.value));
      this._selected = [p(lo), p(hi)];
      this._renderHead();
      emit(this, 'sc-facet-change', { key: this.key, kind: 'range', selected: this._selected });
    }, 350);
    this.addEventListener('input', (e) => {
      if (e.target.matches('.sc-facet__min, .sc-facet__max')) fireRange();
      if (e.target.matches('.sc-facet__filter')) { this._filter = e.target.value; this._renderOptions(); }
    });
    this.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' && e.target.matches('.sc-facet__min, .sc-facet__max')) { e.preventDefault(); fireRange.flush(); }
    });
  }

  labelFor(v) {
    const l = this.labels;
    const opt = this.options.find((o) => String(o.v) === String(v));
    if (opt && opt.label) return opt.label;
    if (typeof l === 'function') return l(v);
    if (l && l[v] != null) return l[v];
    if (this.kind === 'flags') return flagLabel(v);
    if (this.key === 'grader' && v === 'raw') return 'Raw (ungraded)';
    if (this.key === 'sport') return titleCase(v);
    return String(v);
  }

  fmt(v) {
    const f = this.getAttribute('format');
    if (v == null) return '';
    if (f === 'money') return money(v, this.getAttribute('currency') || 'USD', { zero: true });
    if (f === 'grade') return gradeNumber(v);
    if (f === 'year') return String(v);
    return number(v, 2);
  }

  activeCount() {
    if (this.kind === 'range') return this.selected.some((x) => x != null) ? 1 : 0;
    return this.selected.length;
  }

  /** Data-only change: update in place (keeps focus and the filter box) once rendered. */
  _partial() {
    if (!this._rendered || !this.isConnected) { this.requestUpdate(); return; }
    if (this.kind === 'range') {
      const b = this.bounds; const [lo, hi] = this.selected;
      const mi = this.querySelector('.sc-facet__min'); const ma = this.querySelector('.sc-facet__max');
      mi.placeholder = this.fmt(b.min); ma.placeholder = this.fmt(b.max);
      if (document.activeElement !== mi) mi.value = lo ?? '';
      if (document.activeElement !== ma) ma.value = hi ?? '';
    } else {
      const needFilter = this.options.length > 12;
      if (needFilter !== Boolean(this.querySelector('.sc-facet__filter'))) { this.render(); return; }
      this._renderOptions();
    }
    this._renderHead();
  }

  _renderHead() {
    const c = this.activeCount();
    const badge = this.querySelector('.sc-facet__badge');
    if (badge) { badge.textContent = c ? String(c) : ''; badge.hidden = !c; }
    const clear = this.querySelector('.sc-facet__clear');
    if (clear) clear.hidden = !c;
  }

  _renderOptions() {
    const ul = this.querySelector('.sc-facet__options');
    if (!ul) return;
    const sel = new Set(this.selected.map(String));
    const limit = numAttr(this, 'limit', 8);
    const f = this._filter.trim().toLowerCase();
    let opts = this.options.filter((o) => !f || this.labelFor(o.v).toLowerCase().includes(f) || sel.has(String(o.v)));
    const total = opts.length;
    if (!this._showAll && !f && opts.length > limit) {
      // keep selected options visible even when beyond the limit
      const head = opts.slice(0, limit);
      const extraSel = opts.slice(limit).filter((o) => sel.has(String(o.v)));
      opts = head.concat(extraSel);
    }
    const act = document.activeElement;
    const refocus = act && ul.contains(act) && act.matches('input[type="checkbox"]') ? act.value : null;
    ul.innerHTML = opts.map((o) => {
      const v = String(o.v); const on = sel.has(v); const dis = !on && o.n === 0;
      return `<li><label class="sc-facet__option${dis ? ' is-disabled' : ''}">
        <input type="checkbox" value="${esc(v)}"${on ? ' checked' : ''}${dis ? ' disabled' : ''}>
        <span class="sc-facet__text">${esc(this.labelFor(v))}</span>
        <span class="sc-facet__n num" aria-label="${esc(o.n)} items">${esc(number(o.n))}</span>
      </label></li>`;
    }).join('') || '<li class="sc-facet__none muted">No matches</li>';
    if (refocus != null) {
      const again = Array.from(ul.querySelectorAll('input[type="checkbox"]')).find((x) => x.value === refocus);
      if (again) again.focus();
    }
    const more = this.querySelector('.sc-facet__more');
    if (more) {
      more.hidden = f !== '' || total <= limit;
      more.textContent = this._showAll ? 'Show fewer' : `Show all ${total}`;
      more.setAttribute('aria-expanded', String(this._showAll));
    }
  }

  render() {
    const key = this.key; const kind = this.kind;
    const label = this.getAttribute('label') || titleCase(key);
    const bodyId = `${this._uid}-body`;
    let body;
    if (kind === 'range') {
      const [lo, hi] = this.selected;
      const b = this.bounds;
      const step = this.getAttribute('format') === 'grade' ? '0.5' : 'any';
      body = `<div class="sc-facet__range">
          <label class="field"><span class="field__label text-xs muted">Min</span>
            <input class="sc-facet__min" type="number" inputmode="decimal" step="${step}" value="${lo ?? ''}" placeholder="${esc(this.fmt(b.min))}" aria-label="${esc(label)} minimum"></label>
          <span class="sc-facet__dash" aria-hidden="true">–</span>
          <label class="field"><span class="field__label text-xs muted">Max</span>
            <input class="sc-facet__max" type="number" inputmode="decimal" step="${step}" value="${hi ?? ''}" placeholder="${esc(this.fmt(b.max))}" aria-label="${esc(label)} maximum"></label>
        </div>`;
    } else {
      const showFilter = this.options.length > 12;
      body = `${showFilter ? `<input class="sc-facet__filter" type="search" placeholder="Filter ${esc(label.toLowerCase())}…" aria-label="Filter ${esc(label)} options" value="${esc(this._filter)}">` : ''}
        <ul class="sc-facet__options" role="list"></ul>
        <button type="button" class="btn btn--ghost btn--sm sc-facet__more" hidden></button>`;
    }
    this.innerHTML = `
      <section class="sc-facet" data-kind="${esc(kind)}">
        <div class="sc-facet__head">
          <button type="button" class="sc-facet__toggle" aria-expanded="${this._expanded}" aria-controls="${bodyId}">
            <span class="sc-facet__label">${esc(label)}</span>
            <span class="badge-count sc-facet__badge" hidden></span>
            ${icon('chevron-down', { cls: 'sc-facet__chev' })}
          </button>
          <button type="button" class="btn btn--ghost btn--sm sc-facet__clear" hidden aria-label="Clear ${esc(label)}">Clear</button>
        </div>
        <div class="sc-facet__body" id="${bodyId}" role="group" aria-label="${esc(label)}"${this._expanded ? '' : ' hidden'}>${body}</div>
      </section>`;
    this._rendered = true;
    this._renderOptions();
    this._renderHead();
  }
}

define('sc-facet-list', ScFacetList);
