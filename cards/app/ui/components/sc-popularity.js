// <sc-popularity variant="full|badge" label="Popularity"></sc-popularity>
// el.popularity = valuation.current.popularity  ({score, level, salesLast30, salesLast90, activeListings, population, basis})
// full: level + 0–100 meter (role="meter") + the observed counts (null counts are not listed; never estimated)
//       + population line "PSA population 5,400 (1,800 at this grade, 300 higher)" linking to the pop report.
// badge: compact "Popularity: High" pill (icon + text) for the card header.
// No data -> "unknown" wording; the host gets data-level="low|moderate|high|very high|unknown".
// capped: true (the source lists only ~20 sales per bucket) -> sales counts read "at least N" plus a short note;
// the host gets [data-capped].
import { ScElement, define } from './base.js';
import { html, icon } from '../lib/dom.js';
import { popularityInfo } from '../lib/valuation.js';

export class ScPopularity extends ScElement {
  static observedAttributes = ['variant', 'label'];
  static props = ['popularity'];

  get popularity() { return this._pop || null; }
  set popularity(v) { this._pop = v && typeof v === 'object' ? v : null; this.requestUpdate(); }

  render() {
    const info = popularityInfo(this._pop);
    this.dataset.level = info.level;
    this.toggleAttribute('data-capped', info.capped);
    const heading = this.getAttribute('label') || 'Popularity';
    if (this.getAttribute('variant') === 'badge') {
      this.title = info.known ? `${heading}: ${info.label} (${info.score} of 100)` : `${heading} unknown`;
      this.innerHTML = String(html`<span class="sc-pop-badge">${icon('star', { cls: 'icon--sm' })}<span>${info.known ? `${heading}: ${info.label}` : `${heading}: unknown`}</span></span>`);
      return;
    }
    const meter = info.known
      ? html`<div class="sc-pop__meter" role="meter" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${info.score}" aria-valuetext="${info.score} of 100, ${info.label}" aria-label="${heading} score">
          <span class="sc-pop__track"><span class="sc-pop__fill" style="width:${info.score}%"></span>${[20, 45, 75].map((x) => html`<span class="sc-pop__tick" style="left:${x}%"></span>`)}</span>
          <span class="sc-pop__scale" aria-hidden="true"><span>Low</span><span>Moderate</span><span>High</span><span>Very high</span></span>
        </div>`
      : '';
    this.innerHTML = String(html`<div class="sc-pop">
      <div class="sc-pop__head"><span class="sc-pop__level">${info.known ? info.label : 'Unknown'}</span>${info.known ? html`<span class="sc-pop__score num">${info.score}<span class="muted"> / 100</span></span>` : ''}</div>
      ${meter}
      ${info.rows.length ? html`<dl class="sc-pop__counts">${info.rows.map((r) => html`<div><dt>${r.label}</dt><dd class="num">${r.url ? html`<a href="${r.url}" target="_blank" rel="noopener noreferrer">${r.value}${icon('external', { cls: 'icon--sm' })}<span class="visually-hidden"> (opens the population report)</span></a>` : r.value}</dd></div>`)}</dl>` : ''}
      ${info.cappedNote && info.rows.some((r) => r.capped) ? html`<p class="sc-pop__note text-xs muted">${info.cappedNote}</p>` : ''}
      ${!info.known ? html`<p class="sc-pop__empty muted text-sm">${info.rows.length ? 'Not enough market activity was observed to score popularity.' : 'Popularity is unknown: no sales or listing counts were observed for this card.'}</p>` : ''}
    </div>`);
  }
}

define('sc-popularity', ScPopularity);
