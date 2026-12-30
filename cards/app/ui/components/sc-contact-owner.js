// <sc-contact-owner owner-id="6b32eb..." card-title="1989 ..." card-url="https://.../cards/c/<id>/"></sc-contact-owner>
// "Message the owner": starts (or continues) a conversation through the site's own messages, with the card's title and
// address filled in. Visitors get the site's sign-in link. Nothing is shown on the member's own cards.
import { ScElement, define } from './base.js';
import { html, icon } from '../lib/dom.js';
import { currentMember, signInHref } from '../lib/member.js';

const MESSAGES_ENDPOINT = '/api/messages/conversations';
const MESSAGES_PAGE = '/community/messages.html';
const MAX_LENGTH = 2000; // limit of the endpoint

export class ScContactOwner extends ScElement {
    static observedAttributes = ['owner-id', 'card-title', 'card-url'];

    setup() {
        this._member = undefined; // not known yet
        this._state = 'closed'; // closed | open | sending | sent
        this._text = '';
        this._error = null;
        this.addEventListener('click', (e) => {
            const button = e.target.closest('button');
            if (!button) return;
            if ('write' in button.dataset) this._open();
            if ('cancel' in button.dataset) { this._state = 'closed'; this.render(); this.querySelector('[data-write]').focus(); }
        });
        this.addEventListener('input', (e) => { this._text = e.target.value; });
        this.addEventListener('submit', (e) => { e.preventDefault(); this._send(); });
    }

    async connected() {
        this._member = await currentMember();
        this.requestUpdate();
    }

    _open() {
        this._state = 'open';
        this._error = null;
        this._text ||= `Hi, I am interested in your card "${this.getAttribute('card-title')}"\n${this.getAttribute('card-url')}\n\n`;
        this.render();
        const box = this.querySelector('textarea');
        box.focus();
        box.setSelectionRange(this._text.length, this._text.length);
    }

    async _send() {
        if (this._state === 'sending' || !this._text.trim()) return;
        this._state = 'sending';
        this._error = null;
        this.render();
        try {
            const res = await fetch(MESSAGES_ENDPOINT, {
                method: 'POST',
                credentials: 'include',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ userId: this.getAttribute('owner-id'), message: this._text })
            });
            const data = await res.json().catch(() => ({}));
            if (!res.ok) throw new Error(data.error || 'The message could not be sent. Please try again.');
            this._state = 'sent';
            this._text = '';
        } catch (err) {
            this._state = 'open';
            this._error = err.message;
        }
        this.render();
    }

    render() {
        const owner = this.getAttribute('owner-id') || '';
        this.hidden = this._member === undefined || !/^[0-9a-f]{24}$/i.test(owner) || (this._member !== null && this._member._id === owner);
        if (this.hidden) { this.innerHTML = ''; return; }
        if (!this._member) {
            this.innerHTML = String(html`<a class="btn btn--outline" href="${signInHref()}">Sign in to message the owner</a>`);
            return;
        }
        if (this._state === 'closed') {
            this.innerHTML = '<button type="button" class="btn btn--primary" data-write>Message the owner</button>';
            return;
        }
        if (this._state === 'sent') {
            this.innerHTML = String(html`<p class="panel" role="status">Message sent. <a href="${MESSAGES_PAGE}">Go to your messages</a></p>`);
            return;
        }
        const busy = this._state === 'sending' ? 'disabled' : '';
        this.innerHTML = String(html`<form class="panel stack stack--sm">
            <div class="field"><label class="field__label" for="contact-text">Message to the owner</label>
                <textarea id="contact-text" maxlength="${MAX_LENGTH}" rows="6" required ${busy}>${html`\n${this._text}`}</textarea></div>
            ${this._error ? html`<p class="text-sm sc-listing__error" role="alert">${icon('error')} ${this._error}</p>` : ''}
            <div class="cluster">
                <button type="submit" class="btn btn--primary" ${busy}>${busy ? 'Sending...' : 'Send message'}</button>
                <button type="button" class="btn btn--outline" data-cancel ${busy}>Cancel</button>
            </div>
        </form>`);
    }
}

define('sc-contact-owner', ScContactOwner);
