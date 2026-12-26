// <sc-stat label="Total value" value="52000" format="money|number|compact|text" currency="USD"
//          hint="Range $41K–$66K" trend="up|down|flat" trend-label="+4% since June" size="md|lg"></sc-stat>
import { ScElement, define } from './base.js';
import { esc, icon } from '../lib/dom.js';
import { money, number, compactNumber } from '../lib/format.js';

export class ScStat extends ScElement {
  static observedAttributes = ['label', 'value', 'format', 'currency', 'hint', 'trend', 'trend-label', 'size'];

  render() {
    const fmt = this.getAttribute('format') || 'number';
    const raw = this.getAttribute('value');
    const n = raw === null || raw === '' ? null : Number(raw);
    const cur = this.getAttribute('currency') || 'USD';
    let text;
    if (fmt === 'text' || (raw !== null && !Number.isFinite(n))) text = raw ?? '—';
    else if (fmt === 'money') text = money(n, cur, { compact: n >= 100000 });
    else if (fmt === 'compact') text = compactNumber(n);
    else text = number(n);
    const trend = this.getAttribute('trend');
    const tl = this.getAttribute('trend-label');
    const hint = this.getAttribute('hint');
    this.innerHTML = `
      <div class="sc-stat">
        <div class="sc-stat__label">${esc(this.getAttribute('label') || '')}</div>
        <div class="sc-stat__value num">${esc(text)}</div>
        ${trend || tl ? `<div class="sc-stat__trend" data-trend="${esc(trend || 'flat')}">${trend && trend !== 'flat' ? icon(trend === 'up' ? 'arrow-up' : 'arrow-down', { cls: 'icon--sm' }) : ''}<span>${esc(tl || '')}</span></div>` : ''}
        ${hint ? `<div class="sc-stat__hint">${esc(hint)}</div>` : ''}
      </div>`;
  }
}

define('sc-stat', ScStat);
