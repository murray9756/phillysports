// <sc-bar-chart label="By sport" format="number|money" currency="USD" max-bars="12" interactive no-sort></sc-bar-chart>
// chart.data = [{label, value, displayLabel?}] or {label: value}  (e.g. collection.json stats.bySport)
// chart.labelFormatter = (label) => string   (optional, e.g. titleCase)
// Event (interactive): sc-bar-select {label, index, value}
import { ScElement, define } from './base.js';
import { esc, emit, boolAttr, numAttr } from '../lib/dom.js';
import { barChart, prepareBars } from '../lib/charts.js';

export class ScBarChart extends ScElement {
  static observedAttributes = ['label', 'format', 'currency', 'max-bars', 'interactive', 'no-sort'];
  static props = ['data', 'labelFormatter'];

  get data() { return this._data || []; }
  set data(v) { this._data = v; this.requestUpdate(); }
  get labelFormatter() { return this._lf || null; }
  set labelFormatter(fn) { this._lf = fn; this.requestUpdate(); }

  setup() {
    this.addEventListener('click', (e) => {
      const b = e.target.closest('button[data-index]');
      if (!b) return;
      const rows = this._rows || [];
      const r = rows[Number(b.dataset.index)];
      emit(this, 'sc-bar-select', { label: b.dataset.label, index: Number(b.dataset.index), value: r ? r.value : null });
    });
  }

  render() {
    const opts = {
      format: this.getAttribute('format') || 'number',
      currency: this.getAttribute('currency') || 'USD',
      maxBars: numAttr(this, 'max-bars', 12),
      sort: !boolAttr(this, 'no-sort'),
      interactive: boolAttr(this, 'interactive'),
    };
    let rows = prepareBars(this.data, opts);
    if (this._lf) rows = rows.map((r) => ({ ...r, displayLabel: r.other ? r.label : this._lf(r.label) }));
    this._rows = rows;
    const label = this.getAttribute('label');
    const first = !this._drawn;
    this._drawn = true;
    this.innerHTML = `<figure class="sc-bar-chart">${label ? `<figcaption class="sc-bar-chart__title">${esc(label)}</figcaption>` : ''}${barChart(rows, { ...opts, sort: false, maxBars: Infinity })}</figure>`;
    if (first) {
      // grow-in animation (CSS transition from 0, disabled under reduced motion)
      this.classList.add('is-entering');
      requestAnimationFrame(() => requestAnimationFrame(() => this.classList.remove('is-entering')));
    }
  }
}

define('sc-bar-chart', ScBarChart);
