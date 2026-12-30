// <sc-report-card card-id="20261228-2gtp" owner-id="6b32eb..."></sc-report-card>
// "Report this card" to the moderators: a reason from a list and an optional note. Visitors get the site's sign-in link.
// Nothing is shown on the member's own cards.
import { ScElement, define } from './base.js';
import { html, icon } from '../lib/dom.js';
import { currentMember, signInHref } from '../lib/member.js';
import { REPORT_REASONS } from '../lib/review.js';

export class ScReportCard extends ScElement {
    static observedAttributes = ['card-id', 'owner-id'];

    setup() {
        this._member = undefined; // not known yet
        this._state = 'closed'; // closed | open | sending | sent
        this._draft = { reason: '', note: '' };
        this._error = null;
        this.addEventListener('click', (e) => {
            const button = e.target.closest('button');
            if (!button) return;
            if ('report' in button.dataset) { this._state = 'open'; this.render(); this.querySelector('select').focus(); }
            if ('cancel' in button.dataset) { this._state = 'closed'; this._error = null; this.render(); this.querySelector('[data-report]').focus(); }
        });
        this.addEventListener('input', (e) => { if (e.target.name) this._draft[e.target.name] = e.target.value; });
        this.addEventListener('submit', (e) => { e.preventDefault(); this._send(); });
    }

    async connected() {
        this._member = await currentMember();
        this.requestUpdate();
    }

    async _send() {
        if (this._state === 'sending') return;
        this._state = 'sending';
        this._error = null;
        this.render();
        try {
            const res = await fetch(`/api/cards/${encodeURIComponent(this.getAttribute('card-id'))}/report`, {
                method: 'POST',
                credentials: 'include',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(this._draft)
            });
            const data = await res.json().catch(() => ({}));
            if (!res.ok) throw new Error(data.error || 'The report could not be sent. Please try again.');
            this._state = 'sent';
        } catch (err) {
            this._state = 'open';
            this._error = err.message;
        }
        this.render();
    }

    render() {
        this.hidden = this._member === undefined || (this._member !== null && this._member._id === this.getAttribute('owner-id'));
        if (this.hidden) { this.innerHTML = ''; return; }
        if (!this._member) {
            this.innerHTML = String(html`<a class="btn btn--ghost btn--sm" href="${signInHref()}">Sign in to report this card</a>`);
            return;
        }
        if (this._state === 'closed') {
            this.innerHTML = '<button type="button" class="btn btn--ghost btn--sm" data-report>Report this card</button>';
            return;
        }
        if (this._state === 'sent') {
            this.innerHTML = '<p class="panel" role="status">Thank you. A moderator will look at this card.</p>';
            return;
        }
        const { reason, note } = this._draft;
        const busy = this._state === 'sending' ? 'disabled' : '';
        this.innerHTML = String(html`<form class="panel stack stack--sm" novalidate>
            <h2 class="panel__title">Report this card</h2>
            <div class="field"><label class="field__label" for="report-reason">What is wrong?</label>
                <select id="report-reason" name="reason" ${busy}><option value="">Please choose</option>${Object.entries(REPORT_REASONS).map(([key, label]) => html`<option value="${key}" ${key === reason ? 'selected' : ''}>${label}</option>`)}</select></div>
            <div class="field"><label class="field__label" for="report-note">Note for the moderator (optional)</label>
                <textarea id="report-note" name="note" maxlength="500" ${busy}>${html`\n${note}`}</textarea></div>
            <p class="text-xs muted">Only moderators see who sent a report.</p>
            ${this._error ? html`<p class="text-sm sc-listing__error" role="alert">${icon('error')} ${this._error}</p>` : ''}
            <div class="cluster">
                <button type="submit" class="btn btn--primary" ${busy}>${busy ? 'Sending...' : 'Send report'}</button>
                <button type="button" class="btn btn--outline" data-cancel ${busy}>Cancel</button>
            </div>
        </form>`);
    }
}

define('sc-report-card', ScReportCard);
