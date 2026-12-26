// <sc-sales-chart currency="USD" mid="120" as-of="2026-12-12" range="90d|1y|all" label="Recent sales"></sc-sales-chart>
// el.valuation = valuation.current   (uses .sales, .sources, .mid, .currency, .asOf)
//   or el.sales = [...] (+ el.sources = [...] for legend labels) with the attributes above.
// Time (x) vs price (y) scatter of individual sales (SVG, no libraries):
//   - one colour + marker shape per source (first 3 sources; the rest share "Other"); legend buttons toggle them
//   - filled marker = exact match, hollow = near match ("close"/"loose"); listings/asking prices are grey and
//     hidden until their legend toggle is switched on
//   - dashed reference line at the headline VALUE (mid); Theil–Sen trend line and an interquartile band of the
//     exact sold sales in view (only with enough sales)
//   - range buttons 90d / 1y / All (anchored at as-of); date and currency axis ticks
//   - tap / click / hover a point, or focus the plot and use ←/→ (Home/End, Esc), to show the sale's title,
//     price, date, grade, venue and a link (http/https only) in the detail line under the plot
//   - "View as table" shows the same sales as an accessible table
//   - sales flagged `excluded` ("below-min" penny sales, "outlier" lots / mislabelled listings) are never counted:
//     hidden by default, "Show excluded sales" draws them as muted x markers and the table names the reason
//   - honest empty (no dated sales) and sparse (< 3 sales: no trend line) states
// Events: sc-range-change {range}, sc-point-select {sale, index} (index into the input sales; null = cleared).
import { ScElement, define } from './base.js';
import { html, raw, icon, emit, numAttr, uid, scrollEdges } from '../lib/dom.js';
import { money, moneyTick, date, number } from '../lib/format.js';
import {
  prepareSales, rangeFilter, salesTrend, salesLayout, nearestPoint, seriesShape, markerSvg, dayMs, DAY_MS, SALES_RANGES,
} from '../lib/charts.js';
import { cash, kindLabel, excludedText } from '../lib/valuation.js';

const RANGE_LABEL = { '90d': '90 days', '1y': '1 year', all: 'All' };
const RANGE_SHORT = { '90d': '90d', '1y': '1y', all: 'All' };
const MATCH_TEXT = { exact: 'Exact match', close: 'Near match', loose: 'Loose match' };

export class ScSalesChart extends ScElement {
  static observedAttributes = ['currency', 'mid', 'as-of', 'range', 'label'];
  static props = ['valuation', 'sales', 'sources'];

  get valuation() { return this._val || null; }
  set valuation(v) { this._val = v && typeof v === 'object' ? v : null; this._reset(); }
  get sales() { return this._sales || (this._val && this._val.sales) || []; }
  set sales(v) { this._sales = Array.isArray(v) ? v : null; this._reset(); }
  get sources() { return this._sources || (this._val && this._val.sources) || []; }
  set sources(v) { this._sources = Array.isArray(v) ? v : null; this._reset(); }
  /** Current range key. */
  get range() { return this._range || this._defaultRange(); }

  _reset() { this._range = null; this._hidden = new Set(); this._sel = null; this._hover = null; this._showListings = false; this._showExcluded = false; this.requestUpdate(); }
  /** "Show excluded sales" toggle state (off by default). */
  get showExcluded() { return Boolean(this._showExcluded); }
  set showExcluded(v) { this._showExcluded = Boolean(v); this._sel = null; this.requestUpdate(); }

  setup() {
    this._id = uid('sales');
    this._w = 640;
    this._hidden = new Set();
    this._showListings = false;
    this._showExcluded = false;
    this._tableOpen = false;
    this.addEventListener('click', (e) => this._onClick(e));
    this.addEventListener('keydown', (e) => this._onKey(e));
    this.addEventListener('pointermove', (e) => this._onMove(e));
    this.addEventListener('pointerleave', () => { if (this._hover != null) { this._hover = null; this._paintSelection(); } });
  }

  connected() {
    if (typeof ResizeObserver === 'function' && !this._ro) {
      this._ro = new ResizeObserver((entries) => {
        const w = Math.round(entries[0].contentRect.width);
        if (w > 0 && Math.abs(w - this._w) > 8) { this._w = w; this.requestUpdate(); }
      });
      this._ro.observe(this);
    }
    const w = this.clientWidth;
    if (w > 0) this._w = Math.round(w);
  }

  disconnected() { if (this._ro) { this._ro.disconnect(); this._ro = null; } }

  attributeChanged(name) { if (name === 'range') this._range = null; return true; }

  // ---------------------------------------------------------------- data
  _opts() {
    const v = this._val || {};
    const mid = typeof v.mid === 'number' ? v.mid : numAttr(this, 'mid');
    return {
      currency: v.currency || this.getAttribute('currency') || 'USD',
      mid,
      asOf: v.asOf || this.getAttribute('as-of') || null,
    };
  }

  _data() {
    const o = this._opts();
    const prep = prepareSales(this.sales, { currency: o.currency, sources: this.sources });
    const anchor = dayMs(o.asOf);
    const latest = prep.points.length ? Math.max(...prep.points.map((p) => p.t)) : null;
    return { ...o, ...prep, anchor: anchor != null && (latest == null || anchor >= latest - DAY_MS) ? anchor : latest };
  }

  _defaultRange() {
    const attr = this.getAttribute('range');
    if (attr && attr in SALES_RANGES) return attr;
    const d = this._data();
    const sold = d.points.filter((p) => p.sold && !p.excluded);
    const inYear = rangeFilter(sold, '1y', d.anchor);
    return inYear.length >= 3 && inYear.length < sold.length ? '1y' : 'all';
  }

  _visible(d, range) {
    return rangeFilter(d.points, range, d.anchor).filter((p) => !this._hidden.has(p.sourceKey) && (p.sold || this._showListings) && (!p.excluded || this._showExcluded));
  }

  // ---------------------------------------------------------------- render
  render() {
    const d = this._data();
    const label = this.getAttribute('label') || 'Recent sales';
    const focusKey = this.contains(document.activeElement) ? document.activeElement.getAttribute('data-k') : null;
    this._d = d;
    if (!d.points.length) {
      this._pos = [];
      this.dataset.state = 'empty';
      const why = d.skipped.noDate ? ` ${number(d.skipped.noDate)} ${d.skipped.noDate === 1 ? 'sale has' : 'sales have'} no date, so ${d.skipped.noDate === 1 ? 'it' : 'they'} cannot be placed on a timeline.` : '';
      this.innerHTML = String(html`<figure class="sc-sales sc-sales--empty"><figcaption class="sc-sales__title">${label}</figcaption>
        <p class="sc-sales__empty muted">${icon('chart')} No individual sales with dates were recorded for this card yet.${why}</p></figure>`);
      return;
    }
    const range = this.range;
    const vis = this._visible(d, range);
    const soldAll = d.points.filter((p) => p.sold && !p.excluded);
    const listings = d.points.filter((p) => !p.sold);
    const excluded = d.points.filter((p) => p.excluded);
    const counted = vis.filter((p) => p.sold && !p.excluded);
    const trend = salesTrend(vis);
    const sparse = counted.length < 3;
    this.dataset.state = sparse ? 'sparse' : 'ok';
    const w = Math.max(280, this._w || 640);
    const h = w < 480 ? 220 : 270;
    const domain = range === 'all'
      ? [Math.min(...d.points.map((p) => p.t)), Math.max(d.anchor || 0, ...d.points.map((p) => p.t))]
      : [d.anchor - SALES_RANGES[range] * DAY_MS, d.anchor];
    const L = salesLayout(vis, { width: w, height: h, ref: d.mid, domain, pad: { top: 16, right: 12, bottom: 28, left: w < 480 ? 46 : 56 } });
    this._pos = L.pos;
    this._L = L;
    this._vis = vis;
    if (this._sel != null && this._sel >= vis.length) this._sel = null;
    const fmtY = (v) => moneyTick(v, d.currency);

    const tickY = L.yTicks.map((t) => `<line class="sc-sales__grid" x1="${L.plot.x0}" x2="${L.plot.x1}" y1="${t.y.toFixed(1)}" y2="${t.y.toFixed(1)}"/><text class="sc-sales__tick" x="${L.plot.x0 - 6}" y="${(t.y + 4).toFixed(1)}" text-anchor="end">${escText(fmtY(t.v))}</text>`).join('');
    const tickX = L.xTicks.map((t) => `<line class="sc-sales__xtick" x1="${t.x.toFixed(1)}" x2="${t.x.toFixed(1)}" y1="${L.plot.y1}" y2="${L.plot.y1 + 4}"/><text class="sc-sales__tick" x="${t.x.toFixed(1)}" y="${L.plot.y1 + 18}" text-anchor="middle">${escText(t.label)}</text>`).join('');
    let band = '';
    if (trend.band && !sparse) {
      const y0 = L.sy(trend.band[1]); const y1 = L.sy(trend.band[0]);
      band = `<rect class="sc-sales__band" x="${L.plot.x0}" y="${y0.toFixed(1)}" width="${(L.plot.x1 - L.plot.x0).toFixed(1)}" height="${Math.max(1, y1 - y0).toFixed(1)}"><title>Middle half of exact-match sales: ${escText(cash(trend.band[0], d.currency))}–${escText(cash(trend.band[1], d.currency))}</title></rect>`;
    }
    let line = '';
    if (trend.line && !sparse) {
      const ts = vis.filter((p) => p.sold && p.exact).map((p) => p.t);
      const a = Math.min(...ts); const b = Math.max(...ts);
      const f = (t) => trend.line.intercept + trend.line.slope * t;
      line = `<path class="sc-sales__trend" clip-path="url(#${this._id}-clip)" d="M${L.sx(a).toFixed(1)} ${L.sy(f(a)).toFixed(1)}L${L.sx(b).toFixed(1)} ${L.sy(f(b)).toFixed(1)}"/>`;
    }
    let ref = '';
    if (typeof d.mid === 'number') {
      const y = L.sy(d.mid);
      ref = `<line class="sc-sales__ref" x1="${L.plot.x0}" x2="${L.plot.x1}" y1="${y.toFixed(1)}" y2="${y.toFixed(1)}"/><text class="sc-sales__reflabel" x="${L.plot.x1 - 4}" y="${(y - 5).toFixed(1)}" text-anchor="end">VALUE ${escText(money(d.mid, d.currency))}</text>`;
    }
    const r = w < 480 ? 5 : 5.5;
    const pts = L.pos.map((q, i) => {
      const p = q.p;
      const cls = `sc-sales__pt${p.exact ? '' : ' is-hollow'}${p.sold ? '' : ' is-listing'}${p.excluded ? ' is-excluded' : ''}`;
      return `<g class="${cls}" data-slot="${p.series}" data-pi="${i}"${p.excluded ? ` data-excluded="${escAttr(p.excluded)}"` : ''}>${markerSvg(p.excluded ? 'cross' : seriesShape(p.series), q.x, q.y, r)}</g>`;
    }).join('');
    const first = vis.length ? vis[0] : null; const last = vis.length ? vis[vis.length - 1] : null;
    const prices = vis.map((p) => p.price);
    const summary = vis.length
      ? `${label}: ${vis.length} ${vis.length === 1 ? 'sale' : 'sales'} from ${date(first.date)} to ${date(last.date)}, ${cash(Math.min(...prices), d.currency)} to ${cash(Math.max(...prices), d.currency)}.${typeof d.mid === 'number' ? ` Value ${money(d.mid, d.currency)}.` : ''}${vis.some((p) => p.excluded) ? ` ${vis.filter((p) => p.excluded).length} not counted in the value.` : ''} Use the arrow keys to step through the sales, or View as table.`
      : `${label}: no sales in this range.`;
    const svg = `<svg class="sc-sales__svg" data-k="plot" viewBox="0 0 ${w} ${h}" width="${w}" height="${h}" role="img" tabindex="0" aria-label="${escAttr(summary)}" aria-describedby="${this._id}-detail" aria-keyshortcuts="ArrowLeft ArrowRight Home End Escape">
      <defs><clipPath id="${this._id}-clip"><rect x="${L.plot.x0}" y="${L.plot.y0}" width="${L.plot.x1 - L.plot.x0}" height="${L.plot.y1 - L.plot.y0}"/></clipPath></defs>
      ${tickY}${band}<line class="sc-sales__axis" x1="${L.plot.x0}" x2="${L.plot.x1}" y1="${L.plot.y1}" y2="${L.plot.y1}"/>${tickX}${ref}${line}
      <g class="sc-sales__sel" aria-hidden="true"></g>${pts}
      ${vis.length ? '' : `<text class="sc-sales__none" x="${(L.plot.x0 + L.plot.x1) / 2}" y="${(L.plot.y0 + L.plot.y1) / 2}" text-anchor="middle">No sales in this range</text>`}
    </svg>`;

    const legend = d.series.map((s) => {
      const on = !this._hidden.has(s.key);
      return html`<button type="button" class="sc-sales__key" data-k="series:${s.key}" data-series="${s.key}" aria-pressed="${on ? 'true' : 'false'}" data-slot="${s.slot}">
        ${raw(swatch(s.slot))}<span>${s.label}</span><span class="sc-sales__keyn num">${s.count}</span><span class="visually-hidden">${on ? ', shown' : ', hidden'}</span></button>`;
    });
    const notes = [];
    if (sparse && vis.length) notes.push(`Only ${counted.length || 'no'} sold ${counted.length === 1 ? 'sale' : 'sales'} in view: too few to show a trend. Treat the value as a rough guide.`);
    if (excluded.length) notes.push(this._showExcluded ? 'x markers: sales not counted in the value (penny sales below the minimum price, likely lots or mislabelled listings).' : `${number(excluded.length)} ${excluded.length === 1 ? 'sale is' : 'sales are'} not counted in the value and hidden (Show excluded sales).`);
    if (d.skipped.noDate) notes.push(`${number(d.skipped.noDate)} ${d.skipped.noDate === 1 ? 'sale without a date is' : 'sales without dates are'} not plotted.`);
    if (d.skipped.otherCurrency) notes.push(`${number(d.skipped.otherCurrency)} ${d.skipped.otherCurrency === 1 ? 'sale' : 'sales'} in another currency not plotted.`);
    if (trend.line && !sparse) notes.push('Dotted line: trend of exact-match sales; shaded band: their middle half.');

    this.innerHTML = String(html`<figure class="sc-sales" aria-labelledby="${this._id}-t">
      <div class="sc-sales__top">
        <figcaption class="sc-sales__title" id="${this._id}-t">${label}</figcaption>
        <div class="btn-group sc-sales__ranges" role="group" aria-label="Time range">${Object.keys(SALES_RANGES).map((k) => html`<button type="button" class="btn btn--sm btn--outline" data-k="range:${k}" data-range="${k}" aria-pressed="${k === range ? 'true' : 'false'}" title="${RANGE_LABEL[k]}">${RANGE_SHORT[k]}<span class="visually-hidden"> (${plural(rangeFilter(soldAll, k, d.anchor).length, 'sale')})</span></button>`)}</div>
      </div>
      <div class="sc-sales__legend" role="group" aria-label="Sources (tap to show or hide)">
        ${legend}
        ${listings.length ? html`<button type="button" class="sc-sales__key sc-sales__key--listing" data-k="listings" data-listings aria-pressed="${this._showListings ? 'true' : 'false'}">${raw(swatch('listing'))}<span>Asking prices</span><span class="sc-sales__keyn num">${listings.length}</span></button>` : ''}
        ${excluded.length ? html`<button type="button" class="sc-sales__key sc-sales__key--excluded" data-k="excluded" data-excluded-toggle aria-pressed="${this._showExcluded ? 'true' : 'false'}" title="Sales below the minimum price and likely lots / mislabelled listings are never counted in the value">${raw(swatch('excluded'))}<span>Show excluded sales</span><span class="sc-sales__keyn num">${excluded.length}</span></button>` : ''}
      </div>
      <p class="sc-sales__legend2 text-xs muted" aria-hidden="true"><span>${raw(swatch(1, false))} exact match</span><span>${raw(swatch(1, true))} near match</span>${typeof d.mid === 'number' ? html`<span><svg class="sc-sales__refkey" viewBox="0 0 18 8" width="18" height="8"><line x1="0" x2="18" y1="4" y2="4"/></svg> VALUE</span>` : ''}</p>
      <div class="sc-sales__plot">${raw(svg)}</div>
      <div class="sc-sales__detail" id="${this._id}-detail" aria-live="polite"></div>
      ${notes.length ? html`<p class="sc-sales__note text-xs muted">${notes.join(' ')}</p>` : ''}
      <button type="button" class="btn btn--ghost btn--sm sc-sales__tabletoggle" data-k="table" data-table aria-expanded="${this._tableOpen ? 'true' : 'false'}" aria-controls="${this._id}-table">${icon('list')}${this._tableOpen ? 'Hide table' : 'View as table'}</button>
      <div class="sc-sales__table" id="${this._id}-table" ${this._tableOpen ? '' : raw('hidden')}>${this._tableOpen ? this._table(vis, d, range) : ''}</div>
    </figure>`);
    for (const w of this.querySelectorAll('.table-wrap')) scrollEdges(w); // fade the edge of a table that scrolls sideways
    this._paintSelection();
    if (focusKey) {
      const el = this.querySelector(`[data-k="${cssEsc(focusKey)}"]`);
      if (el) el.focus({ preventScroll: true });
    }
  }

  _table(vis, d, range) {
    const rows = vis.slice().sort((a, b) => b.t - a.t);
    const label = (key) => (d.series.find((s) => s.key === key) || {}).label || '';
    return html`<div class="table-wrap"><table class="table table--compact"><caption class="visually-hidden">Sales shown in the chart (${RANGE_LABEL[range]})</caption>
      <thead><tr><th scope="col">Date</th><th scope="col" class="num">Price</th><th scope="col">Grade</th><th scope="col">Match</th><th scope="col">Source</th>${rows.some((p) => p.excluded) ? html`<th scope="col">Counted?</th>` : ''}</tr></thead>
      <tbody>${rows.map((p) => html`<tr${p.excluded ? raw(' class="is-excluded"') : ''}><td class="num">${date(p.date)}</td><td class="num money">${cash(p.price, d.currency)}${p.sold ? '' : html` <span class="pill pill--plain">${kindLabel(p.kind)}</span>`}</td><td>${p.grade || '—'}</td><td>${MATCH_TEXT[p.match] || p.match}</td>
        <td>${p.url ? html`<a href="${p.url}" target="_blank" rel="noopener noreferrer">${p.venue || label(p.sourceKey) || 'View'}${icon('external', { cls: 'icon--sm' })}<span class="visually-hidden"> (${p.title}, opens in a new tab)</span></a>` : (p.venue || label(p.sourceKey) || '—')}</td>${rows.some((x) => x.excluded) ? html`<td>${p.excluded ? html`<span class="sc-sales__excl">${excludedText(p.excluded)}</span>` : 'Yes'}</td>` : ''}</tr>`)}</tbody>
    </table></div>`;
  }

  // ---------------------------------------------------------------- selection
  _paintSelection() {
    const svg = this.querySelector('.sc-sales__svg');
    const detail = this.querySelector('.sc-sales__detail');
    if (!svg || !detail) return;
    const i = this._hover != null ? this._hover : this._sel;
    for (const g of svg.querySelectorAll('.sc-sales__pt.is-active')) g.classList.remove('is-active');
    const sel = svg.querySelector('.sc-sales__sel');
    const q = i != null ? this._pos[i] : null;
    if (!q) {
      sel.innerHTML = '';
      detail.innerHTML = String(html`<span class="muted text-sm">${this._pos.length ? 'Tap or hover a point to see the sale.' : ''}</span>`);
      return;
    }
    const g = svg.querySelector(`[data-pi="${i}"]`);
    if (g) { g.classList.add('is-active'); g.parentNode.appendChild(g); }
    const L = this._L;
    sel.innerHTML = `<line x1="${q.x.toFixed(1)}" x2="${q.x.toFixed(1)}" y1="${L.plot.y0}" y2="${L.plot.y1}"/><circle cx="${q.x.toFixed(1)}" cy="${q.y.toFixed(1)}" r="11"/>`;
    const p = q.p; const d = this._d;
    const src = (d.series.find((s) => s.key === p.sourceKey) || {}).label || '';
    detail.innerHTML = String(html`<div class="sc-sales__card">
      <p class="sc-sales__card-title">${p.title || 'Sale'}</p>
      <p class="sc-sales__card-meta"><strong class="money">${cash(p.price, d.currency)}</strong>
        <span>${date(p.date)}</span>${p.grade ? html`<span>${p.grade}</span>` : ''}<span>${MATCH_TEXT[p.match] || p.match}</span>${p.sold ? '' : html`<span>${kindLabel(p.kind)}</span>`}${p.excluded ? html`<span class="sc-sales__excl">${excludedText(p.excluded)}</span>` : ''}
        ${p.venue || src ? html`<span>${[p.venue, src && src !== p.venue ? src : ''].filter(Boolean).join(' · ')}</span>` : ''}
        ${p.url ? html`<a href="${p.url}" target="_blank" rel="noopener noreferrer" data-k="salelink">View listing${icon('external', { cls: 'icon--sm' })}<span class="visually-hidden"> (opens in a new tab)</span></a>` : ''}</p>
    </div>`);
  }

  _select(i, { announce = true } = {}) {
    this._sel = i;
    this._hover = null;
    this._paintSelection();
    if (announce) {
      const p = i != null && this._pos[i] ? this._pos[i].p : null;
      emit(this, 'sc-point-select', { sale: p ? this.sales[p.i] : null, index: p ? p.i : null });
    }
  }

  _local(e) {
    const svg = this.querySelector('.sc-sales__svg');
    if (!svg || !this._L) return null;
    const rect = svg.getBoundingClientRect();
    if (!rect.width) return null;
    const k = this._L.width / rect.width;
    return { x: (e.clientX - rect.left) * k, y: (e.clientY - rect.top) * ((this._L.height / rect.height) || k), k };
  }

  _onMove(e) {
    if (e.pointerType !== 'mouse' || !e.target.closest || !e.target.closest('.sc-sales__svg')) return;
    const pt = this._local(e);
    if (!pt) return;
    const i = nearestPoint(this._pos, pt.x, pt.y, 18 * pt.k);
    if (i !== this._hover) { this._hover = i; this._paintSelection(); }
  }

  _onClick(e) {
    const t = e.target;
    const rb = t.closest('button[data-range]');
    if (rb) { this._range = rb.dataset.range; this._sel = null; emit(this, 'sc-range-change', { range: this._range }); this.update(); return; }
    const kb = t.closest('button[data-series]');
    if (kb) {
      const k = kb.dataset.series;
      if (this._hidden.has(k)) this._hidden.delete(k); else this._hidden.add(k);
      this._sel = null; this.update(); return;
    }
    if (t.closest('button[data-listings]')) { this._showListings = !this._showListings; this._sel = null; this.update(); return; }
    if (t.closest('button[data-excluded-toggle]')) { this._showExcluded = !this._showExcluded; this._sel = null; this.update(); return; }
    if (t.closest('button[data-table]')) { this._tableOpen = !this._tableOpen; this.update(); return; }
    if (t.closest('.sc-sales__svg')) {
      const pt = this._local(e);
      if (!pt) return;
      const i = nearestPoint(this._pos, pt.x, pt.y, 26 * pt.k); // generous: finger-sized
      this._select(i === this._sel ? null : i);
    }
  }

  _onKey(e) {
    if (!e.target.classList || !e.target.classList.contains('sc-sales__svg')) return;
    const n = this._pos.length;
    if (!n) return;
    let i = this._sel;
    if (e.key === 'ArrowRight' || e.key === 'ArrowUp') i = i == null ? 0 : Math.min(n - 1, i + 1);
    else if (e.key === 'ArrowLeft' || e.key === 'ArrowDown') i = i == null ? n - 1 : Math.max(0, i - 1);
    else if (e.key === 'Home') i = 0;
    else if (e.key === 'End') i = n - 1;
    else if (e.key === 'Escape') { if (this._sel == null) return; i = null; } else if (e.key === 'Enter') {
      const a = this.querySelector('[data-k="salelink"]');
      if (a) { e.preventDefault(); a.focus(); }
      return;
    } else return;
    e.preventDefault();
    e.stopPropagation(); // the card page uses ←/→ for prev/next card
    this._select(i);
  }
}

function swatch(slot, hollow = false) {
  const shape = slot === 'listing' ? 'circle' : slot === 'excluded' ? 'cross' : seriesShape(slot);
  return `<svg class="sc-sales__swatch${hollow ? ' is-hollow' : ''}${slot === 'listing' ? ' is-listing' : ''}${slot === 'excluded' ? ' is-excluded' : ''}" data-slot="${slot}" viewBox="0 0 14 14" width="14" height="14" aria-hidden="true" focusable="false">${markerSvg(shape, 7, 7, 4.5)}</svg>`;
}
const plural = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`;
const escText = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const escAttr = (s) => escText(s).replace(/"/g, '&quot;');
const cssEsc = (s) => String(s).replace(/["\\]/g, '\\$&');

define('sc-sales-chart', ScSalesChart);
