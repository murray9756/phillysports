// <sc-listing card-id="20261228-2gtp" owner-id="6b32eb..."></sc-listing>
// listing.listing = {status, askingPriceCents, openToOffers, wants}   (as in GET /api/cards/<id>)
// Shows whether a card is for sale or trade; the owner can change it. There is no checkout and no payment here.
// Emits sc-listing-change {cardId, listing} after saving.
import { ScElement, define } from './base.js';
import { html, icon, emit } from '../lib/dom.js';
import { currentMember } from '../lib/member.js';
import { LISTING_LABELS, OPEN, PRICED, askingPrice, listingPill, toCents } from '../lib/listing.js';

// PLACEHOLDER wording: to be confirmed by the site owner before the section goes live
const STATEMENT = 'Payment and delivery are arranged directly between the two members. PhillySports.com does not take payment, hold money, ship cards or guarantee a deal.';
const EMPTY = { status: 'showcase', askingPriceCents: null, openToOffers: false, wants: '' };

export class ScListing extends ScElement {
    static observedAttributes = ['card-id', 'owner-id'];
    static props = ['listing'];

    get listing() { return this._listing || EMPTY; }
    set listing(v) { this._listing = v; this.requestUpdate(); }

    setup() {
        this._isOwner = false;
        this._draft = null; // what is in the form while it is open
        this._saving = false;
        this._error = null;
        this.addEventListener('click', (e) => {
            const button = e.target.closest('button');
            if (!button) return;
            if ('edit' in button.dataset) this._open();
            if ('cancel' in button.dataset) this._close();
            if ('sold' in button.dataset) this._save({ status: 'sold' });
        });
        this.addEventListener('input', () => this._readForm());
        this.addEventListener('change', (e) => { if (e.target.name === 'status') this._showFields(); });
        this.addEventListener('submit', (e) => { e.preventDefault(); this._submit(); });
    }

    async connected() {
        const member = await currentMember();
        this._isOwner = Boolean(member && member._id === this.getAttribute('owner-id'));
        this.requestUpdate();
    }

    _open() {
        const { status, askingPriceCents, openToOffers, wants } = this.listing;
        this._draft = { status, price: askingPriceCents ? (askingPriceCents / 100).toFixed(2) : '', openToOffers, wants };
        this._error = null;
        this.render();
        this.querySelector('select').focus();
    }

    _close() {
        this._draft = null;
        this._error = null;
        this.render();
        this.querySelector('[data-edit]')?.focus();
    }

    _readForm() {
        const f = this.querySelector('form');
        if (f) this._draft = { status: f.status.value, price: f.price.value, openToOffers: f.openToOffers.checked, wants: f.wants.value };
    }

    /** Only the fields that go with the chosen status. */
    _showFields() {
        this._readForm();
        const { status } = this._draft;
        this.querySelector('[data-price]').hidden = !PRICED.includes(status);
        for (const el of this.querySelectorAll('[data-open]')) el.hidden = !OPEN.includes(status);
    }

    _submit() {
        const { status, price, openToOffers, wants } = this._draft;
        const change = { status };
        if (PRICED.includes(status)) change.askingPriceCents = toCents(price);
        if (OPEN.includes(status)) Object.assign(change, { openToOffers, wants });
        if (Number.isNaN(change.askingPriceCents)) {
            this._error = 'Enter the asking price as an amount in dollars, for example 12.50.';
            this.render();
            return;
        }
        this._save(change);
    }

    async _save(change) {
        if (this._saving) return;
        this._saving = true;
        this._error = null;
        this.render();
        try {
            const res = await fetch(`/api/cards/${encodeURIComponent(this.getAttribute('card-id'))}`, {
                method: 'PATCH',
                credentials: 'include',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ listing: change })
            });
            const data = await res.json().catch(() => ({}));
            if (!res.ok) throw new Error(data.error || 'This could not be saved. Please try again.');
            this._listing = data.card.listing;
            this._draft = null;
            emit(this, 'sc-listing-change', { cardId: this.getAttribute('card-id'), listing: this._listing });
        } catch (err) {
            this._error = err.message;
        }
        this._saving = false;
        this.render();
    }

    _form() {
        const d = this._draft;
        const id = this.getAttribute('card-id');
        const busy = this._saving ? 'disabled' : '';
        // "Pending" can only follow an offer
        const choices = Object.keys(LISTING_LABELS).filter((s) => s !== 'pending' || OPEN.includes(this.listing.status));
        return html`<form class="stack stack--sm" novalidate>
            <div class="field"><label class="field__label" for="ls-status-${id}">Status</label>
                <select id="ls-status-${id}" name="status">${choices.map((s) => (s === d.status ? html`<option value="${s}" selected>${LISTING_LABELS[s]}</option>` : html`<option value="${s}">${LISTING_LABELS[s]}</option>`))}</select></div>
            <div class="field" data-price ${PRICED.includes(d.status) ? '' : 'hidden'}><label class="field__label" for="ls-price-${id}">Asking price (US dollars)</label>
                <input type="text" inputmode="decimal" id="ls-price-${id}" name="price" value="${d.price}" placeholder="12.50" autocomplete="off"></div>
            <label class="cluster" data-open ${OPEN.includes(d.status) ? '' : 'hidden'}><input type="checkbox" name="openToOffers" ${d.openToOffers ? 'checked' : ''}> Open to offers</label>
            <div class="field" data-open ${OPEN.includes(d.status) ? '' : 'hidden'}><label class="field__label" for="ls-wants-${id}">What you would like in return (optional)</label>
                <textarea id="ls-wants-${id}" name="wants" maxlength="300">${d.wants}</textarea></div>
            <div class="cluster">
                <button type="submit" class="btn btn--primary" ${busy}>${this._saving ? 'Saving...' : 'Save'}</button>
                <button type="button" class="btn btn--outline" data-cancel ${busy}>Cancel</button>
            </div>
        </form>`;
    }

    _view() {
        const { status, askingPriceCents, openToOffers, wants } = this.listing;
        const pill = listingPill(status);
        const price = askingPrice(askingPriceCents);
        return html`
            <div class="cluster">${pill ? html`<span class="${pill.cls}">${pill.label}</span>` : html`<span class="muted">Showcase only: not for sale or trade.</span>`}
                ${openToOffers ? html`<span class="text-sm">Open to offers</span>` : ''}</div>
            ${price ? html`<p class="sc-listing__price"><span class="text-sm muted">Asking price</span> <strong class="num">${price}</strong></p>` : ''}
            ${wants ? html`<p class="sc-listing__wants"><span class="text-sm muted">Looking for:</span> ${wants}</p>` : ''}
            ${OPEN.includes(status) ? html`<p class="text-xs muted sc-listing__statement">${STATEMENT}</p>` : ''}
            ${this._isOwner ? html`<div class="cluster">
                <button type="button" class="btn btn--outline btn--sm" data-edit ${this._saving ? 'disabled' : ''}>${pill ? 'Edit listing' : 'Offer for sale or trade'}</button>
                ${OPEN.includes(status) ? html`<button type="button" class="btn btn--outline btn--sm" data-sold ${this._saving ? 'disabled' : ''}>Mark as sold</button>` : ''}
            </div>` : ''}`;
    }

    render() {
        this.hidden = this.listing.status === 'showcase' && !this._isOwner;
        this.innerHTML = this.hidden ? '' : String(html`<section class="panel sc-listing stack stack--sm" aria-label="Sale or trade">
            <h2 class="panel__title">Sale or trade</h2>
            ${this._error ? html`<p class="text-sm sc-listing__error" role="alert">${icon('error')} ${this._error}</p>` : ''}
            ${this._draft ? this._form() : this._view()}
        </section>`);
    }
}

define('sc-listing', ScListing);
