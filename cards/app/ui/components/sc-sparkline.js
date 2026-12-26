// <sc-sparkline width="160" height="40" label="Value history" format="money" currency="USD" show-value></sc-sparkline>
// spark.points = [numbers] or [{asOf|date|x, mid|value|y}]   (e.g. valuation.history + current)
// Renders an SVG line with an area fill and a dot on the latest point; data-trend="up|down|flat".
// With show-value, the latest value and change are printed next to it.
import { ScElement, define } from './base.js';
import { esc, numAttr, boolAttr } from '../lib/dom.js';
import { sparkline, normalizePoints } from '../lib/charts.js';
import { money, number, date } from '../lib/format.js';

export class ScSparkline extends ScElement {
  static observedAttributes = ['width', 'height', 'label', 'format', 'currency', 'show-value'];
  static props = ['points'];

  get points() { return this._points || []; }
  set points(v) { this._points = Array.isArray(v) ? v : []; this.requestUpdate(); }

  render() {
    const pts = normalizePoints(this.points);
    const w = numAttr(this, 'width', 120); const h = numAttr(this, 'height', 32);
    const cur = this.getAttribute('currency') || 'USD';
    const f = (v) => (this.getAttribute('format') === 'money' ? money(v, cur) : number(v, 2));
    if (!pts.length) { this.innerHTML = '<span class="sc-sparkline__empty muted text-sm">No history yet</span>'; return; }
    const first = pts[0]; const last = pts[pts.length - 1];
    const desc = `${this.getAttribute('label') || 'Trend'}: ${pts.length} points, from ${f(first.y)}${typeof first.raw === 'object' && (first.raw.asOf || first.raw.date) ? ` (${date(first.raw.asOf || first.raw.date)})` : ''} to ${f(last.y)}${typeof last.raw === 'object' && (last.raw.asOf || last.raw.date) ? ` (${date(last.raw.asOf || last.raw.date)})` : ''}`;
    const svg = sparkline(pts.map((p) => ({ x: p.x, y: p.y })), { width: w, height: h, label: desc });
    const delta = last.y - first.y;
    const pct = first.y ? (delta / first.y) * 100 : 0;
    this.innerHTML = `<span class="sc-sparkline">${svg}${boolAttr(this, 'show-value') ? `<span class="sc-sparkline__value"><span class="num">${esc(f(last.y))}</span>${pts.length > 1 ? `<span class="sc-sparkline__delta num" data-trend="${delta > 0 ? 'up' : delta < 0 ? 'down' : 'flat'}">${delta >= 0 ? '+' : '−'}${esc(Math.abs(pct).toFixed(0))}%</span>` : ''}</span>` : ''}</span>`;
  }
}

define('sc-sparkline', ScSparkline);
