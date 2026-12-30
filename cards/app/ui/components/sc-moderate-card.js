// <sc-moderate-card card-id="20261228-2gtp" rev="3" actions="approve reject hide"></sc-moderate-card>
// A moderator's decisions about one card. Shown to admins only, and the server checks that again for every decision.
// rev = the version on screen; a card that was changed since is not approved. Emits sc-decided {cardId, decision}.
import { ScElement, define } from './base.js';
import { html, icon, emit } from '../lib/dom.js';
import { currentMember } from '../lib/member.js';

const ACTIONS = {
    approve: { label: 'Approve', cls: 'btn--primary' },
    reject: { label: 'Don\'t approve', cls: 'btn--outline', ask: 'Why is it not approved? The owner sees this.' },
    hide: { label: 'Hide card', cls: 'btn--danger', ask: 'Why is the card hidden? The owner sees this.' },
    restore: { label: 'Restore', cls: 'btn--primary' },
    dismiss: { label: 'Nothing wrong, close reports', cls: 'btn--outline' },
    'delete-photos': { label: 'Delete photos for good', cls: 'btn--danger', confirm: 'The photo files are deleted from the image store. This cannot be undone.' },
};

export class ScModerateCard extends ScElement {
    static observedAttributes = ['card-id', 'rev', 'actions'];

    setup() {
        this._isAdmin = false;
        this._asking = null; // the action whose question is open
        this._reason = '';
        this._busy = false;
        this._error = null;
        this.addEventListener('click', (e) => {
            const button = e.target.closest('button');
            if (!button) return;
            if ('cancel' in button.dataset) { this._asking = null; this._error = null; this.render(); return; }
            const action = button.dataset.action;
            if (!action) return;
            if (ACTIONS[action].ask || ACTIONS[action].confirm) {
                this._asking = action;
                this._error = null;
                this.render();
                this.querySelector('textarea, [data-cancel]').focus();
            } else this._decide(action);
        });
        this.addEventListener('input', (e) => { this._reason = e.target.value; });
        this.addEventListener('submit', (e) => { e.preventDefault(); this._decide(this._asking); });
    }

    async connected() {
        const member = await currentMember();
        this._isAdmin = Boolean(member && member.isAdmin);
        this.requestUpdate();
    }

    async _decide(decision) {
        if (this._busy) return;
        this._busy = true;
        this._error = null;
        this.render();
        const cardId = this.getAttribute('card-id');
        const body = { id: cardId, decision };
        if (decision === 'approve' || decision === 'reject') body.rev = Number(this.getAttribute('rev'));
        if (ACTIONS[decision].ask) body.reason = this._reason;
        try {
            const res = await fetch('/api/cards/admin/decide', {
                method: 'POST',
                credentials: 'include',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(body)
            });
            const data = await res.json().catch(() => ({}));
            if (!res.ok) throw new Error(data.error || 'This did not work. Please try again.');
            this._asking = null;
            this._reason = '';
        } catch (err) {
            this._error = err.message;
        }
        this._busy = false;
        this.render();
        if (!this._error) emit(this, 'sc-decided', { cardId, decision });
    }

    render() {
        this.hidden = !this._isAdmin;
        if (this.hidden) { this.innerHTML = ''; return; }
        const busy = this._busy ? 'disabled' : '';
        const error = this._error ? html`<p class="text-sm sc-listing__error" role="alert">${icon('error')} ${this._error}</p>` : '';
        const asking = ACTIONS[this._asking];
        if (!asking) {
            const actions = (this.getAttribute('actions') || '').split(' ').filter((key) => ACTIONS[key]);
            this.innerHTML = String(html`${error}<div class="cluster">${actions.map((key) => html`<button type="button" class="btn btn--sm ${ACTIONS[key].cls}" data-action="${key}" ${busy}>${ACTIONS[key].label}</button>`)}</div>`);
            return;
        }
        const id = `moderate-${this.getAttribute('card-id')}`;
        this.innerHTML = String(html`<form class="stack stack--sm" novalidate>
            ${asking.ask ? html`<div class="field"><label class="field__label" for="${id}">${asking.ask}</label>
                <textarea id="${id}" name="reason" maxlength="500" ${busy}>${html`\n${this._reason}`}</textarea></div>` : html`<p>${asking.confirm}</p>`}
            ${error}
            <div class="cluster">
                <button type="submit" class="btn btn--sm ${asking.cls}" ${busy}>${asking.label}</button>
                <button type="button" class="btn btn--outline btn--sm" data-cancel ${busy}>Cancel</button>
            </div>
        </form>`);
    }
}

define('sc-moderate-card', ScModerateCard);
