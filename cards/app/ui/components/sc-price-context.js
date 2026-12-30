// <sc-price-context card-id="20261228-2gtp"></sc-price-context>
// Asking prices of similar listings on the marketplace the site works with. Asking prices, not sales, and not the
// estimate. For signed-in members; loaded only on request, because every look-up counts against a limit.
// The page adds this element only when the server has the feature switched on (site.features.priceContext).
import { ScElement, define } from './base.js';
import { html } from '../lib/dom.js';
import { money, date } from '../lib/format.js';
import { currentMember } from '../lib/member.js';

export class ScPriceContext extends ScElement {
    static observedAttributes = ['card-id'];

    setup() {
        this._member = null;
        this._state = 'closed'; // closed | loading | done
        this._result = null;
        this.addEventListener('click', (e) => { if (e.target.closest('[data-load]')) this._load(); });
    }

    async connected() {
        this._member = await currentMember();
        this.requestUpdate();
    }

    async _load() {
        this._state = 'loading';
        this.render();
        try {
            const res = await fetch(`/api/cards/${encodeURIComponent(this.getAttribute('card-id'))}/price-context`, { credentials: 'include' });
            this._result = await res.json();
        } catch {
            this._result = null;
        }
        this._state = 'done';
        this.render();
    }

    render() {
        this.hidden = !this._member;
        if (this.hidden) { this.innerHTML = ''; return; }
        const r = this._result;
        const usd = (n) => money(n, 'USD', { cents: true });
        this.innerHTML = String(html`<section class="panel stack stack--sm" aria-label="Asking prices">
            <h2 class="panel__title">Asking prices of similar listings</h2>
            ${this._state !== 'done' ? html`<button type="button" class="btn btn--outline btn--sm" data-load ${this._state === 'loading' ? 'disabled' : ''}>${this._state === 'loading' ? 'Looking...' : 'Look up asking prices'}</button>` : ''}
            ${this._state === 'done' && r && r.available ? html`<p class="num">${usd(r.low)} to ${usd(r.high)}, middle ${usd(r.median)}</p>
                <p class="text-xs muted">${r.label}. ${r.count} listings, ${date(r.asOf)}.</p>` : ''}
            ${this._state === 'done' && !(r && r.available) ? html`<p class="text-sm muted" role="status">No asking prices to show for this card at the moment.</p>` : ''}
        </section>`);
    }
}

define('sc-price-context', ScPriceContext);
