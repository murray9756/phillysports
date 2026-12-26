// <sc-retake-badge sides="front,back" reasons="blur,cutoff" severity="requested|suggested" compact></sc-retake-badge>
//   requested (default): warning pill "Retake front + back" (compact: "Retake") — the photo must be reshot.
//   suggested: softer info pill "Reshoot advisable" (compact: "Advisable") — tight margin / holder cut off; only
//   a suggestion. Reasons go to the tooltip / aria-label (suggested "cutoff" = holder cut off).
import { ScElement, define } from './base.js';
import { esc, icon, boolAttr } from '../lib/dom.js';
import { retakeReasonLabel, retakeSuggestionLabel } from '../lib/format.js';

const split = (s) => String(s || '').split(',').map((x) => x.trim()).filter(Boolean);
const sevOf = (v) => (v === 'suggested' || v === 'advisable' ? 'suggested' : 'requested');

export class ScRetakeBadge extends ScElement {
  static observedAttributes = ['sides', 'reasons', 'compact', 'severity'];

  render() {
    const sides = split(this.getAttribute('sides'));
    const reasons = split(this.getAttribute('reasons'));
    const sev = sevOf(this.getAttribute('severity'));
    this.dataset.severity = sev;
    const why = reasons.map(sev === 'suggested' ? retakeSuggestionLabel : retakeReasonLabel).join(', ');
    const compact = boolAttr(this, 'compact');
    let text; let label; let title;
    if (sev === 'suggested') {
      text = compact ? 'Advisable' : `Reshoot advisable${sides.length ? ` (${sides.join(' + ')})` : ''}`;
      label = `Reshoot advisable, not required${sides.length ? ` (${sides.join(' and ')})` : ''}${why ? `: ${why}` : ''}`;
      title = `Reshoot advisable${sides.length ? ` ${sides.join(' + ')}` : ''}${why ? `: ${why}` : ''} (does not block approving)`;
    } else {
      text = compact || !sides.length ? 'Retake' : `Retake ${sides.join(' + ')}`;
      label = `Retake needed${sides.length ? ` (${sides.join(' and ')})` : ''}${why ? `: ${why}` : ''}`;
      title = `Retake${sides.length ? ` ${sides.join(' + ')}` : ''}${why ? `: ${why}` : ''}`;
    }
    this.setAttribute('role', 'img');
    this.setAttribute('aria-label', label);
    this.title = title;
    this.innerHTML = sev === 'suggested'
      ? `<span class="pill pill--info pill--plain sc-retake sc-retake--suggested">${icon('info', { cls: 'icon--sm' })}${esc(text)}</span>`
      : `<span class="pill pill--warning pill--plain sc-retake">${icon('camera', { cls: 'icon--sm' })}${esc(text)}</span>`;
  }
}

define('sc-retake-badge', ScRetakeBadge);
