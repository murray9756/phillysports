// <sc-trend-badge direction="up|flat|down|unknown" change-pct="19.05" window-days="365" basis="median of …" show-basis size="sm"></sc-trend-badge>
// el.trend = valuation.current.trend   (property alternative to the attributes)
// Price trend as icon + text ("Rising +19%", "Steady +1.3%", "Falling −12%", "Trend unknown"); never colour alone.
// basis: title tooltip and screen-reader text; with show-basis it is also printed (no hover-only information).
// Host gets data-direction for colour.
import { ScElement, define } from './base.js';
import { html, icon, boolAttr, numAttr } from '../lib/dom.js';
import { trendInfo } from '../lib/valuation.js';

export class ScTrendBadge extends ScElement {
  static observedAttributes = ['direction', 'change-pct', 'window-days', 'basis', 'show-basis', 'size'];
  static props = ['trend'];

  get trend() { return this._trend || null; }
  set trend(v) { this._trend = v && typeof v === 'object' ? v : null; this.requestUpdate(); }

  render() {
    const t = this._trend || {
      direction: this.getAttribute('direction') || 'unknown',
      changePct: numAttr(this, 'change-pct'),
      windowDays: numAttr(this, 'window-days'),
      basis: this.getAttribute('basis') || '',
    };
    const info = trendInfo(t);
    this.dataset.direction = info.direction;
    const sr = `Price trend: ${info.text}${info.windowText ? ` over ${info.windowText}` : ''}${info.basis ? ` (${info.basis})` : ''}`;
    this.title = info.basis ? `${info.text}. Based on ${info.basis}` : info.text;
    this.innerHTML = String(html`<span class="sc-trend" aria-hidden="true">${icon(info.icon, { cls: 'icon--sm' })}<span class="sc-trend__text">${info.text}</span></span><span class="visually-hidden">${sr}</span>${boolAttr(this, 'show-basis') && info.basis ? html`<span class="sc-trend__basis">${info.basis}</span>` : ''}`);
  }
}

define('sc-trend-badge', ScTrendBadge);
