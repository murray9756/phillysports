// <sc-source-list label="Value" currency="USD"></sc-source-list>
// el.valuation = valuation.current   ({mid, low, high, currency, asOf, method, confidence, sources[]})
//   or el.sources = [...] with attributes mid / low / high / currency / as-of / method.
// Renders the headline VALUE row, then one row per source in listed order: label (links to the source page;
// only http/https URLs, rel="noopener noreferrer", new tab), value, low–high, "n sales" / "guide" / "asking",
// kind badge (Sold / Guide / Asking), as-of. A source with value null shows "—  checked, no match".
// Footer (confidence only with a value): who produced it in plain words ("Valued from recorded sales"), how
// the headline was derived (method), as-of, confidence (when given) + "estimate" wording, and the single-source
// small print when only one sold-price source contributed.
// Source rows also show the source's window ("60 sales in 90 days", windowDays) and, for sources without a value,
// the status in words (blocked / not found / ...). Money follows the documented rule (format.money).
import { ScElement, define } from './base.js';
import { html, raw, icon, numAttr } from '../lib/dom.js';
import { date, money, moneyRange, percent, confidenceLevel } from '../lib/format.js';
import { sourceRows, methodText, valuationSourceText, singleSourceNote } from '../lib/valuation.js';

export class ScSourceList extends ScElement {
  static observedAttributes = ['label', 'currency', 'mid', 'low', 'high', 'as-of', 'method', 'empty-text'];
  static props = ['valuation', 'sources'];

  get valuation() { return this._val || null; }
  set valuation(v) { this._val = v && typeof v === 'object' ? v : null; this.requestUpdate(); }
  get sources() { return this._sources || (this._val && this._val.sources) || []; }
  set sources(v) { this._sources = Array.isArray(v) ? v : null; this.requestUpdate(); }

  render() {
    const v = this._val || {};
    const cur = v.currency || this.getAttribute('currency') || 'USD';
    const mid = typeof v.mid === 'number' ? v.mid : numAttr(this, 'mid');
    const low = typeof v.low === 'number' ? v.low : numAttr(this, 'low');
    const high = typeof v.high === 'number' ? v.high : numAttr(this, 'high');
    const asOf = v.asOf || this.getAttribute('as-of') || '';
    const conf = typeof v.confidence === 'number' ? v.confidence : null;
    const method = methodText(v.method || this.getAttribute('method') || '', this.sources);
    const rows = sourceRows(this.sources, cur);
    const label = this.getAttribute('label') || 'Value';
    const hasMid = mid != null && mid > 0; // 0 = no value (never "$0")
    this.toggleAttribute('data-empty', !hasMid);
    const who = valuationSourceText({ source: v.source, method: v.method || this.getAttribute('method') || '' });
    const single = hasMid ? singleSourceNote({ mid, sources: this.sources }) : '';
    const range = low != null && high != null && low !== high ? moneyRange(low, high, cur) : '';
    this.innerHTML = String(html`<div class="sc-sources">
      <div class="sc-sources__head">
        <span class="sc-sources__label">${label.toUpperCase()}</span>
        <span class="sc-sources__eq" aria-hidden="true">=</span>
        ${hasMid
          ? html`<span class="sc-sources__value money">${money(mid, cur)}</span>${range ? html`<span class="sc-sources__range money muted">range ${range}</span>` : ''}`
          : html`<span class="sc-sources__value sc-sources__value--empty muted">${this.getAttribute('empty-text') || 'No estimate yet'}</span>`}
      </div>
      ${rows.length ? html`<ul class="sc-sources__list" role="list" aria-label="Sources behind the value">${rows.map((r) => html`<li class="sc-source${r.empty ? ' is-empty' : ''}" data-kind="${r.kind || ''}">
          <span class="sc-source__name">${r.url
            ? html`<a href="${r.url}" target="_blank" rel="noopener noreferrer">${r.label}${icon('external', { cls: 'icon--sm' })}<span class="visually-hidden"> (opens ${r.label} in a new tab)</span></a>`
            : html`<span>${r.label}</span>`}</span>
          <span class="sc-source__value money">${r.valueText}</span>
          <span class="sc-source__meta">
            ${r.kindLabel ? html`<span class="sc-source__kind" data-kind="${r.kind || ''}">${r.kindLabel}</span>` : ''}
            ${r.note && r.note.toLowerCase() !== r.kindLabel.toLowerCase() ? html`<span class="sc-source__note${r.statusText ? ' sc-source__status' : ''}"${r.status ? raw(` data-status="${r.status.replace(/[^a-z-]/g, '')}"`) : ''}>${r.note}</span>` : ''}
            ${r.windowText && r.empty ? html`<span class="sc-source__window">${r.windowText}</span>` : ''}
            ${r.range ? html`<span class="sc-source__range money">${r.range}</span>` : ''}
            ${r.asOf ? html`<span class="sc-source__asof">${date(r.asOf)}</span>` : ''}
          </span>
        </li>`)}</ul>` : ''}
      ${who && hasMid ? html`<p class="sc-sources__who text-sm">${icon('chart', { cls: 'icon--sm' })}<span>${who}</span></p>` : ''}
      <p class="sc-sources__foot text-xs muted">${[method, asOf ? `as of ${date(asOf)}` : '', conf != null && hasMid ? `${confidenceLevel(conf).replace(/^./, (x) => x.toUpperCase())} confidence (${percent(conf)})` : '', 'Estimates, not appraisals.'].filter(Boolean).join(' · ')}</p>
      ${single ? html`<p class="sc-sources__single text-xs muted">${single}</p>` : ''}
    </div>`);
  }
}

define('sc-source-list', ScSourceList);
