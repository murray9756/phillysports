// <sc-grading-panel currency="USD" heading="Grading" heading-level="2"></sc-grading-panel>
// el.advice = item.gradingAdvice   (as in data/items/<id>.json)
// Graded / Not graded / Should be graded, with the numbers for raw cards when published:
//   expected grade (most likely, range, probability bars) · value at each grade (sold values with links,
//   interpolated values marked "est.", break-even and most-likely rows marked) · grading cost breakdown
//   (tier, fee + shipping + insurance = total; "Fees are estimates — verify with the grader before sending"
//   whenever gradingCost.verifyBeforeUse) · expected value graded · expected net gain · break-even grade and
//   probability · downside risk callout · rationale · confidence + "photo-based estimate, not a grade".
// decidedBy "owner" -> "Owner's decision". No advice -> renders nothing (host [data-empty]).
import { ScElement, define } from './base.js';
import { html, raw, icon, numAttr, scrollEdges } from '../lib/dom.js';
import { date, percent } from '../lib/format.js';
import { gradingModel, downsideText, cash, signedCash } from '../lib/valuation.js';
import './sc-grading-status.js';

const HEADLINE = {
  'should-grade': 'Worth sending out for grading',
  'not-graded': 'Not worth grading right now',
  graded: 'Already graded',
};

export class ScGradingPanel extends ScElement {
  static observedAttributes = ['currency', 'heading', 'heading-level'];
  static props = ['advice'];

  get advice() { return this._advice || null; }
  set advice(v) { this._advice = v && typeof v === 'object' ? v : null; this.requestUpdate(); }

  render() {
    const m = gradingModel(this._advice, { currency: this.getAttribute('currency') || 'USD' });
    this.toggleAttribute('data-empty', !m || !m.status);
    if (!m || !m.status) { this.innerHTML = ''; return; }
    this.dataset.status = m.status;
    const lvl = Math.min(6, Math.max(2, numAttr(this, 'heading-level', 2)));
    const sub = `h${Math.min(6, lvl + 1)}`;
    const heading = this.getAttribute('heading') || 'Grading';
    const r = m.rec;
    const headline = m.insufficient && m.status === 'not-graded' ? 'Not enough data to judge grading' : HEADLINE[m.status];

    let body = '';
    if (r && r.hasNumbers) {
      const cur = r.currency;
      const figures = [
        r.net != null ? { k: 'Expected net gain', v: signedCash(r.net, cur), cls: r.net > 0 ? 'is-gain' : r.net < 0 ? 'is-loss' : '', hint: 'after grading costs, vs. keeping it raw' } : null,
        r.cost && r.cost.total != null ? { k: 'Cost to grade', v: cash(r.cost.total, cur), hint: [r.cost.company, r.cost.tier].filter(Boolean).join(' ') } : null,
        r.ev != null ? { k: 'Expected value graded', v: cash(r.ev, cur), hint: 'probability-weighted' } : null,
        r.rawValue != null ? { k: 'Value raw (as is)', v: cash(r.rawValue, cur), hint: '' } : null,
        r.probBreakEven != null ? { k: 'Chance to break even', v: percent(r.probBreakEven), hint: r.breakEvenLabel ? `needs ${r.breakEvenLabel} or better` : '' } : null,
      ].filter(Boolean);
      const e = r.expected;
      body = html`
        ${figures.length ? html`<dl class="sc-gpanel__figures">${figures.map((f) => html`<div class="${f.cls || ''}"><dt>${f.k}</dt><dd class="money">${f.v}</dd>${f.hint ? html`<dd class="sc-gpanel__hint">${f.hint}</dd>` : ''}</div>`)}</dl>` : ''}
        ${r.downside ? html`<div class="callout ${r.downside.loses ? 'callout--warning' : 'callout--info'} sc-gpanel__risk" role="note">${icon('alert')}<div>
            <strong>${r.downside.loses ? 'Risk if it grades lower' : 'Downside'}</strong>
            <p>${downsideText(r)}</p>
            ${r.belowBreakEven != null && r.breakEvenLabel ? html`<p>About ${percent(r.belowBreakEven)} chance it grades below ${r.breakEvenLabel} and does not cover the cost.</p>` : ''}
          </div></div>` : ''}
        ${e ? html`<section class="sc-gpanel__section"><${raw(sub)} class="sc-gpanel__sub">Expected grade</${raw(sub)}>
            <p><strong>Most likely ${e.label}</strong>${e.rangeText ? html` <span class="muted">(range ${e.rangeText})</span>` : ''}</p>
            ${e.bars.length ? html`<ul class="sc-gpanel__bars" role="list" aria-label="Chance of each grade">${e.bars.map((b) => html`<li class="${b.mostLikely ? 'is-likely' : ''}">
                <span class="sc-gpanel__barlabel">${b.label}${b.mostLikely ? html`<span class="visually-hidden"> (most likely)</span>` : ''}</span>
                <span class="sc-gpanel__track" aria-hidden="true"><span class="sc-gpanel__fill" style="width:${(b.p * 100).toFixed(1)}%"></span></span>
                <span class="sc-gpanel__pct num">${b.pct}</span></li>`)}</ul>` : ''}
            ${e.rationale ? html`<p class="text-sm muted">${e.rationale}</p>` : ''}
          </section>` : ''}
        ${r.grades.length ? html`<section class="sc-gpanel__section"><${raw(sub)} class="sc-gpanel__sub">Value at each grade</${raw(sub)}>
            <div class="table-wrap"><table class="table table--compact sc-gpanel__table"><caption class="visually-hidden">Estimated value at each ${r.company} grade</caption>
              <thead><tr><th scope="col">Grade</th><th scope="col" class="num">Value</th><th scope="col" class="num">Chance</th><th scope="col" class="num">Net vs raw</th></tr></thead>
              <tbody>
                ${r.rawValue != null ? html`<tr class="sc-gpanel__raw"><th scope="row">Raw (as is)</th><td class="num money">${cash(r.rawValue, cur)}</td><td class="num">—</td><td class="num">—</td></tr>` : ''}
                ${r.grades.map((g) => html`<tr class="${[g.breakEven ? 'is-breakeven' : '', g.mostLikely ? 'is-likely' : ''].filter(Boolean).join(' ')}">
                  <th scope="row">${g.label}${g.mostLikely ? html` <span class="sc-gpanel__tag">most likely</span>` : ''}${g.breakEven ? html` <span class="sc-gpanel__tag">break-even</span>` : ''}</th>
                  <td class="num money">${g.url && !g.estimated ? html`<a href="${g.url}" target="_blank" rel="noopener noreferrer">${g.valueText}<span class="visually-hidden"> (sales for ${g.label}, opens in a new tab)</span></a>` : g.valueText}${g.estimated ? html` <abbr class="sc-gpanel__est" title="${g.basisText}">est.</abbr>` : ''}${g.count != null && !g.estimated ? html`<span class="sc-gpanel__count"> · ${g.count} ${g.count === 1 ? 'sale' : 'sales'}</span>` : ''}</td>
                  <td class="num">${g.pText || '—'}</td>
                  <td class="num money ${g.net == null ? '' : g.net >= 0 ? 'is-gain' : 'is-loss'}">${g.net == null ? '—' : signedCash(g.net, cur)}</td></tr>`)}
              </tbody></table></div>
            ${r.grades.some((g) => g.estimated) ? html`<p class="text-xs muted">"est." = no sales at that grade; estimated from the neighbouring grades.</p>` : ''}
          </section>` : ''}
        ${r.cost ? html`<section class="sc-gpanel__section"><${raw(sub)} class="sc-gpanel__sub">Grading cost</${raw(sub)}>
            <dl class="sc-gpanel__cost">
              ${r.cost.fee != null ? html`<div><dt>${r.cost.company} ${r.cost.tier ? `${r.cost.tier} tier` : 'fee'}</dt><dd class="money">${cash(r.cost.fee, cur)}</dd></div>` : ''}
              ${r.cost.shipping != null ? html`<div><dt>Shipping</dt><dd class="money">${cash(r.cost.shipping, cur)}</dd></div>` : ''}
              ${r.cost.insurance != null ? html`<div><dt>Insurance</dt><dd class="money">${cash(r.cost.insurance, cur)}</dd></div>` : ''}
              ${r.cost.total != null ? html`<div class="sc-gpanel__total"><dt>Total per card</dt><dd class="money">${cash(r.cost.total, cur)}</dd></div>` : ''}
            </dl>
            ${r.cost.verify ? html`<p class="callout callout--info sc-gpanel__verify" role="note">${icon('info')}<span><strong>Fees are estimates — verify with the grader before sending.</strong>${r.cost.asOf ? ` Fee table as of ${date(r.cost.asOf)}.` : ''}${r.cost.url ? html` <a href="${r.cost.url}" target="_blank" rel="noopener noreferrer">Current ${r.cost.company} prices${icon('external', { cls: 'icon--sm' })}</a>` : ''}</span></p>`
              : r.cost.url ? html`<p class="text-xs"><a href="${r.cost.url}" target="_blank" rel="noopener noreferrer">Current ${r.cost.company} prices${icon('external', { cls: 'icon--sm' })}</a></p>` : ''}
          </section>` : ''}`;
    } else if (r && r.rawValue != null && m.status !== 'graded') {
      body = html`<dl class="sc-gpanel__figures"><div><dt>Value raw (as is)</dt><dd class="money">${cash(r.rawValue, r.currency)}</dd></div></dl>`;
    }

    const showDisclaimer = m.status !== 'graded';
    this.innerHTML = String(html`<section class="sc-gpanel" aria-label="${heading}">
      <div class="sc-gpanel__head">
        <${raw(`h${lvl}`)} class="sc-gpanel__title">${heading}</${raw(`h${lvl}`)}>
        <sc-grading-status status="${m.status}" decided-by="${m.decidedBy}"></sc-grading-status>
      </div>
      <p class="sc-gpanel__headline"><strong>${headline}</strong>${m.decidedBy === 'owner' ? html` <span class="pill pill--plain sc-gpanel__owner">Owner's decision</span>` : ''}</p>
      ${m.rationale ? html`<p class="sc-gpanel__rationale">${m.rationale[0].toUpperCase() + m.rationale.slice(1)}${/[.!?]$/.test(m.rationale) ? '' : '.'}</p>` : ''}
      ${body}
      ${showDisclaimer ? html`<p class="sc-gpanel__foot text-xs muted">${icon('camera', { cls: 'icon--sm' })} Photo-based estimate, not a grade.${m.confidenceText ? ` ${m.confidenceText}.` : ''}${r && r.hasNumbers ? ' Values are estimates from recent sales.' : ''}</p>` : ''}
    </section>`);
    for (const w of this.querySelectorAll('.table-wrap')) scrollEdges(w); // fade the edge of a table that scrolls sideways
  }
}

define('sc-grading-panel', ScGradingPanel);
