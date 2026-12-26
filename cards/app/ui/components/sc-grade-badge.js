// <sc-grade-badge company="PSA" grade="9" label="MINT" qualifier="OC" size="sm|md|lg" estimate="NM-MT 8">
// No company/grade -> "Raw" (with the optional condition estimate as tooltip / text at size lg).
// Host gets data-tier="10|9|8|low|raw" for colour.
import { ScElement, define } from './base.js';
import { esc } from '../lib/dom.js';
import { gradeTier, gradeNumber } from '../lib/format.js';

export class ScGradeBadge extends ScElement {
  static observedAttributes = ['company', 'grade', 'label', 'qualifier', 'size', 'estimate'];

  render() {
    const company = this.getAttribute('company') || '';
    const gRaw = this.getAttribute('grade');
    const g = gRaw === null || gRaw === '' ? null : Number(gRaw);
    const label = this.getAttribute('label') || '';
    const qual = this.getAttribute('qualifier') || '';
    const est = this.getAttribute('estimate') || '';
    const tier = gradeTier(company, Number.isFinite(g) ? g : null);
    this.dataset.tier = tier;
    this.setAttribute('role', 'img');
    if (tier === 'raw' && !company) {
      this.setAttribute('aria-label', `Raw (ungraded)${est ? `, estimated ${est}` : ''}`);
      this.title = est ? `Ungraded. Visual estimate: ${est}` : 'Ungraded';
      this.innerHTML = `<span class="sc-grade__co">Raw</span>${est && this.getAttribute('size') === 'lg' ? `<span class="sc-grade__label">est. ${esc(est)}</span>` : ''}`;
      return;
    }
    const num = Number.isFinite(g) ? gradeNumber(g) : '';
    const full = [company, num, label, qual].filter(Boolean).join(' ');
    this.setAttribute('aria-label', full);
    this.title = full;
    this.innerHTML = `<span class="sc-grade__co">${esc(company || 'Graded')}</span>`
      + (num ? `<span class="sc-grade__num">${esc(num)}</span>` : '')
      + (qual ? `<span class="sc-grade__qual">${esc(qual)}</span>` : '')
      + (label && this.getAttribute('size') === 'lg' ? `<span class="sc-grade__label">${esc(label)}</span>` : '');
  }
}

define('sc-grade-badge', ScGradeBadge);
