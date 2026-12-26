// <sc-value low="109" mid="118" high="125" currency="USD" confidence="0.7" as-of="2026-12-01" variant="chip|bar|full">
// chip: the mid value as a compact pill. bar: low–high range bar with a mid marker.
// full: headline mid + range + bar + confidence meter + "as of".
// No mid (or 0) -> chip renders nothing (host gets [data-empty]); bar/full show "No estimate yet" (attr empty-text).
// Money follows the documented rule: cents under $10 ($0.54, $6.75), whole dollars from $10.
import { ScElement, define } from './base.js';
import { esc, numAttr } from '../lib/dom.js';
import { money, moneyRange, percent, date, confidenceLevel } from '../lib/format.js';

export class ScValue extends ScElement {
  static observedAttributes = ['low', 'mid', 'high', 'currency', 'confidence', 'as-of', 'variant', 'empty-text', 'label'];

  render() {
    const low = numAttr(this, 'low'); const mid = numAttr(this, 'mid'); const high = numAttr(this, 'high');
    const cur = this.getAttribute('currency') || 'USD';
    const conf = numAttr(this, 'confidence');
    const asOf = this.getAttribute('as-of');
    const variant = this.getAttribute('variant') || 'chip';
    this.dataset.variant = variant;
    const m0 = mid ?? (low != null && high != null ? (low + high) / 2 : null);
    const m = m0 != null && m0 > 0 ? m0 : null; // 0 / negative = no value (never "$0")
    this.toggleAttribute('data-empty', m == null);

    if (variant === 'chip') {
      if (m == null) { this.innerHTML = ''; this.removeAttribute('aria-label'); return; }
      this.setAttribute('aria-label', `Estimated value ${money(m, cur)}`);
      this.innerHTML = `<span class="sc-value__chip money">${esc(money(m, cur, { compact: true }))}</span>`;
      return;
    }
    if (m == null) {
      this.innerHTML = `<p class="sc-value__empty muted">${esc(this.getAttribute('empty-text') || 'No estimate yet')}</p>`;
      return;
    }
    const lo = low ?? m; const hi = high ?? m;
    const span = hi - lo;
    const pos = span > 0 ? Math.min(100, Math.max(0, ((m - lo) / span) * 100)) : 50;
    const bar = `
      <div class="sc-value__bar" role="img" aria-label="Range ${esc(moneyRange(lo, hi, cur))}, estimate ${esc(money(m, cur))}">
        <div class="sc-value__track"><span class="sc-value__fill"></span><span class="sc-value__marker" style="left:${pos.toFixed(1)}%"></span></div>
        <div class="sc-value__ends money"><span>${esc(money(lo, cur))}</span><span>${esc(money(hi, cur))}</span></div>
      </div>`;
    if (variant === 'bar') { this.innerHTML = bar; return; }

    const level = confidenceLevel(conf);
    const segs = { high: 3, medium: 2, low: 1, unknown: 0 }[level];
    this.innerHTML = `
      <div class="sc-value__head">
        <span class="eyebrow">${esc(this.getAttribute('label') || 'Estimated value')}</span>
        <span class="sc-value__mid money">${esc(money(m, cur))}</span>
        <span class="sc-value__range money muted">Range ${esc(moneyRange(lo, hi, cur))}</span>
      </div>
      ${bar}
      <div class="sc-value__foot">
        ${conf != null ? `<span class="sc-value__conf" data-level="${level}" title="Confidence ${esc(percent(conf))}">
          <span class="sc-value__segs" aria-hidden="true">${[1, 2, 3].map((i) => `<i class="${i <= segs ? 'on' : ''}"></i>`).join('')}</span>
          <span>${esc(level[0].toUpperCase() + level.slice(1))} confidence (${esc(percent(conf))})</span></span>` : ''}
        ${asOf ? `<span class="muted">as of ${esc(date(asOf))}</span>` : ''}
      </div>`;
  }
}

define('sc-value', ScValue);
