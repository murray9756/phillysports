// <sc-grading-status status="graded|not-graded|should-grade" decided-by="owner" size="sm|md" subtle></sc-grading-status>
// Compact grading-advice badge for tiles, lists and the card header: icon + text (Graded / Not graded /
// Should be graded). "Should be graded" is the accent call to action; `subtle` tones it down (gallery tiles).
// decided-by="owner" adds "(owner's call)" to the accessible name and tooltip.
// No / unknown status -> renders nothing, host gets [data-empty].
import { ScElement, define } from './base.js';
import { html, icon } from '../lib/dom.js';
import { gradingStatusInfo } from '../lib/valuation.js';

export class ScGradingStatus extends ScElement {
  static observedAttributes = ['status', 'decided-by', 'size', 'subtle'];

  render() {
    const info = gradingStatusInfo(this.getAttribute('status'));
    this.toggleAttribute('data-empty', !info);
    if (!info) { this.innerHTML = ''; this.removeAttribute('role'); this.removeAttribute('aria-label'); this.removeAttribute('data-status'); return; }
    this.dataset.status = info.status;
    const owner = this.getAttribute('decided-by') === 'owner';
    const label = `Grading: ${info.label}${owner ? " (owner's call)" : ''}`;
    this.setAttribute('role', 'img');
    this.setAttribute('aria-label', label);
    this.title = info.status === 'should-grade' ? `${label}. Estimated to be worth sending to a grader.` : label;
    this.innerHTML = String(html`<span class="sc-gstatus">${icon(info.icon, { cls: 'icon--sm' })}<span>${info.label}</span></span>`);
  }
}

define('sc-grading-status', ScGradingStatus);
