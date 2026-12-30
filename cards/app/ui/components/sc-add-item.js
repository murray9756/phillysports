/**
 * Add Item Component
 *
 * Modal dialog for adding new items to the collection.
 * Renders a form based on the selected type. The gallery hands over the item types (el.types = index.types);
 * without them they are fetched from the API.
 *
 * Usage:
 *   <sc-add-item></sc-add-item>
 *
 * When button clicked, opens modal. On successful creation:
 *   - Dispatches 'sc-item-created' event with { item }
 *   - Navigates to the new item page
 */

import { ScElement, define } from './base.js';
import { html, emit, lockScroll, unlockScroll } from '../lib/dom.js';

const LOCK = 'add-item'; // scroll-lock owner while the dialog is open

const BASIC_SPORTS = [
    { value: 'baseball', label: 'Baseball' },
    { value: 'football', label: 'Football' },
    { value: 'basketball', label: 'Basketball' },
    { value: 'hockey', label: 'Hockey' },
    { value: 'soccer', label: 'Soccer' },
    { value: 'other', label: 'Other' },
];

export class ScAddItem extends ScElement {
    static props = ['types'];

    get types() { return this._types || null; }
    set types(v) { this._types = v; this.requestUpdate(); }

    setup() {
        this._selectedType = null;
        this._isOpen = false;
        this._loading = false;
        this._error = null;
        this._values = {}; // what was typed, kept when the form is drawn again
    }

    connected() {
        if (!this._types) this.fetchTypes();
    }

    disconnected() {
        unlockScroll(LOCK);
    }

    async fetchTypes() {
        try {
            const res = await fetch('/api/cards?limit=1');
            if (res.ok) {
                const data = await res.json();
                this._types = data.types || {};
                if (this._isOpen) this.render();
            }
        } catch (e) {
            console.error('Failed to fetch types:', e);
        }
    }

    open() {
        this._isOpen = true;
        this._selectedType = null;
        this._error = null;
        this._values = {};
        this.render();
        lockScroll(LOCK);
        requestAnimationFrame(() => {
            const dialog = this.querySelector('.add-item-modal');
            if (dialog) dialog.focus();
        });
    }

    close() {
        this._isOpen = false;
        this._selectedType = null;
        this._error = null;
        unlockScroll(LOCK);
        this.render();
    }

    selectType(type) {
        this._selectedType = type;
        this._error = null;
        this.render();
    }

    async submit(e) {
        e.preventDefault();
        if (this._loading) return;

        const form = e.target;
        const formData = new FormData(form);
        this._values = Object.fromEntries(formData);

        const title = formData.get('title')?.trim();
        if (!title) {
            this._error = 'Title is required';
            this.render();
            return;
        }

        // Build attributes object
        const attributes = {};
        const sport = formData.get('sport');
        if (sport) attributes.sport = sport;
        const year = formData.get('year');
        if (year) attributes.year = parseInt(year, 10);
        const set = formData.get('set');
        if (set) attributes.set = set;
        const player = formData.get('player');
        if (player) {
            attributes.players = [{ name: player }];
            attributes.player = player;
        }
        const team = formData.get('team');
        if (team) attributes.team = team;
        const cardNumber = formData.get('cardNumber');
        if (cardNumber) attributes.cardNumber = cardNumber;

        // Type-specific fields
        const eventDate = formData.get('eventDate');
        if (eventDate) attributes.eventDate = eventDate;
        const eventName = formData.get('eventName');
        if (eventName) attributes.eventName = eventName;
        const venue = formData.get('venue');
        if (venue) attributes.venue = venue;

        const itemData = {
            type: this._selectedType,
            title,
            subtitle: formData.get('subtitle')?.trim() || '',
            attributes,
        };

        this._loading = true;
        this._error = null;
        this.render();

        try {
            const res = await fetch('/api/cards', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                credentials: 'include',
                body: JSON.stringify(itemData),
            });

            if (!res.ok) {
                const data = await res.json().catch(() => ({}));
                throw new Error(data.error || 'The item could not be added. Please try again.');
            }

            const data = await res.json();
            this._loading = false;
            this.close();

            // Dispatch event and navigate
            emit(this, 'sc-item-created', { item: data.item });

            // Navigate to new item (the page loads the list again when it does not know the card yet)
            window.location.hash = `#/c/${encodeURIComponent(data.item.id)}`;

        } catch (err) {
            this._loading = false;
            this._error = err.message;
            this.render();
        }
    }

    render() {
        const types = this._types || {};
        const typeList = Object.entries(types).map(([key, def]) => ({
            key,
            label: def.label,
            icon: def.icon,
        }));

        // If not open, just show the add button
        if (!this._isOpen) {
            this.innerHTML = String(html`
                <button type="button" class="btn btn--primary add-item-btn" aria-label="Add item to collection">
                    + Add Item
                </button>
            `);
            this.querySelector('.add-item-btn')?.addEventListener('click', () => this.open());
            return;
        }

        // Modal content
        let content;

        if (!this._selectedType) {
            // Type selection step
            content = html`
                <div class="add-item-types">
                    <h3>What are you adding?</h3>
                    <div class="type-grid">
                        ${typeList.map(t => html`
                            <button type="button" class="type-btn" data-type="${t.key}">
                                <span class="type-icon">${t.icon}</span>
                                <span class="type-label">${t.label}</span>
                            </button>
                        `)}
                    </div>
                </div>
            `;
        } else {
            // Form for selected type
            const typeDef = types[this._selectedType] || {};
            const attrs = typeDef.attributes || {};

            content = html`
                <form class="add-item-form" data-form>
                    <div class="form-header">
                        <button type="button" class="btn btn--ghost btn--sm" data-back>&larr; Back</button>
                        <span class="type-badge">${typeDef.icon || ''} ${typeDef.label || this._selectedType}</span>
                    </div>

                    ${this._error ? html`<div class="form-error" role="alert">${this._error}</div>` : ''}

                    <div class="form-group">
                        <label for="add-title">Title *</label>
                        <input type="text" id="add-title" name="title" required
                            placeholder="${this._selectedType === 'card' ? 'e.g., 2023 Topps Bryce Harper' : 'Enter a title'}" />
                    </div>

                    <div class="form-group">
                        <label for="add-subtitle">Subtitle</label>
                        <input type="text" id="add-subtitle" name="subtitle"
                            placeholder="Optional additional info" />
                    </div>

                    ${attrs.sport ? html`
                        <div class="form-group">
                            <label for="add-sport">Sport</label>
                            <select id="add-sport" name="sport">
                                <option value="">Select sport</option>
                                ${BASIC_SPORTS.map(s => html`<option value="${s.value}">${s.label}</option>`)}
                            </select>
                        </div>
                    ` : ''}

                    ${attrs.year ? html`
                        <div class="form-group">
                            <label for="add-year">Year</label>
                            <input type="number" id="add-year" name="year" min="1800" max="2030"
                                placeholder="e.g., 2023" />
                        </div>
                    ` : ''}

                    ${attrs.set ? html`
                        <div class="form-group">
                            <label for="add-set">Set</label>
                            <input type="text" id="add-set" name="set"
                                placeholder="e.g., Topps Chrome" />
                        </div>
                    ` : ''}

                    ${attrs.players || attrs.player ? html`
                        <div class="form-group">
                            <label for="add-player">Player</label>
                            <input type="text" id="add-player" name="player"
                                placeholder="e.g., Mike Trout" />
                        </div>
                    ` : ''}

                    ${attrs.team ? html`
                        <div class="form-group">
                            <label for="add-team">Team</label>
                            <input type="text" id="add-team" name="team"
                                placeholder="e.g., Philadelphia Eagles" />
                        </div>
                    ` : ''}

                    ${attrs.cardNumber ? html`
                        <div class="form-group">
                            <label for="add-cardnumber">Card Number</label>
                            <input type="text" id="add-cardnumber" name="cardNumber"
                                placeholder="e.g., 123" />
                        </div>
                    ` : ''}

                    ${attrs.eventDate ? html`
                        <div class="form-group">
                            <label for="add-eventdate">Event Date</label>
                            <input type="date" id="add-eventdate" name="eventDate" />
                        </div>
                    ` : ''}

                    ${attrs.eventName ? html`
                        <div class="form-group">
                            <label for="add-eventname">Event Name</label>
                            <input type="text" id="add-eventname" name="eventName"
                                placeholder="e.g., Super Bowl LVII" />
                        </div>
                    ` : ''}

                    ${attrs.venue ? html`
                        <div class="form-group">
                            <label for="add-venue">Venue</label>
                            <input type="text" id="add-venue" name="venue"
                                placeholder="e.g., Lincoln Financial Field" />
                        </div>
                    ` : ''}

                    <div class="form-actions">
                        <button type="button" class="btn btn--outline" data-cancel>Cancel</button>
                        <button type="submit" class="btn btn--primary" ${this._loading ? 'disabled' : ''}>
                            ${this._loading ? 'Creating...' : 'Create Item'}
                        </button>
                    </div>
                </form>
            `;
        }

        this.innerHTML = String(html`
            <button type="button" class="btn btn--primary add-item-btn" aria-label="Add item to collection">
                + Add Item
            </button>
            <div class="add-item-modal-overlay" data-overlay>
                <div class="add-item-modal" role="dialog" aria-modal="true" aria-labelledby="add-item-title" tabindex="-1">
                    <div class="add-item-modal__header">
                        <h2 id="add-item-title">Add to Collection</h2>
                        <button type="button" class="btn btn--ghost btn--icon" data-close aria-label="Close">
                            <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                                <path d="M18 6L6 18M6 6l12 12"/>
                            </svg>
                        </button>
                    </div>
                    <div class="add-item-modal__body">
                        ${content}
                    </div>
                </div>
            </div>
        `);

        // Event listeners
        this.querySelector('.add-item-btn')?.addEventListener('click', () => this.open());
        this.querySelector('[data-overlay]')?.addEventListener('click', (e) => {
            if (e.target.matches('[data-overlay]')) this.close();
        });
        this.querySelector('[data-close]')?.addEventListener('click', () => this.close());
        this.querySelector('[data-back]')?.addEventListener('click', () => this.selectType(null));
        this.querySelector('[data-cancel]')?.addEventListener('click', () => this.close());

        // Type selection buttons
        this.querySelectorAll('[data-type]').forEach(btn => {
            btn.addEventListener('click', () => this.selectType(btn.dataset.type));
        });

        // Form submission
        const form = this.querySelector('[data-form]');
        if (form) {
            for (const [name, value] of Object.entries(this._values)) {
                if (form.elements[name]) form.elements[name].value = value;
            }
            form.addEventListener('submit', (e) => this.submit(e));
        }

        // Close on escape
        const modal = this.querySelector('.add-item-modal');
        if (modal) {
            modal.addEventListener('keydown', (e) => {
                if (e.key === 'Escape') this.close();
            });
        }
    }
}

define('sc-add-item', ScAddItem);
