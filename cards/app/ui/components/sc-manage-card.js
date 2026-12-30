// <sc-manage-card card-id="20261228-2gtp" owner-id="6b32eb..."></sc-manage-card>
// el.item = the card (GET /api/cards/<id>); el.typeDef = its entry in index.types (which fields this kind of item has)
// "Edit details" and "Delete card", for the owner only. The server checks the owner and every field again.
// The attribute `locked` (hidden by a moderator) leaves only "Delete card".
// Emits sc-card-saved {cardId} and sc-card-deleted {cardId}.
import { ScElement, define } from './base.js';
import { html, icon, emit } from '../lib/dom.js';
import { currentMember } from '../lib/member.js';

const INPUTS = { text: 'text', number: 'number', date: 'date' };
const isNames = (key) => key === 'players' || key === 'player';

export class ScManageCard extends ScElement {
    static observedAttributes = ['card-id', 'owner-id', 'locked'];
    static props = ['item', 'typeDef'];

    get item() { return this._item || {}; }
    set item(v) { this._item = v; this.requestUpdate(); }

    get typeDef() { return this._typeDef || {}; }
    set typeDef(v) { this._typeDef = v; this.requestUpdate(); }

    setup() {
        this._isOwner = false;
        this._state = 'closed'; // closed | edit | delete
        this._draft = {}; // what is in the form, kept when it is drawn again
        this._busy = false;
        this._error = null;
        this.addEventListener('click', (e) => {
            const button = e.target.closest('button');
            if (!button) return;
            if ('details' in button.dataset) { this._draft = this._values(); this._show('edit', 'input'); }
            if ('delete' in button.dataset) this._show('delete', '[data-keep]');
            if ('cancel' in button.dataset) this._show('closed', '[data-details]');
            if ('keep' in button.dataset) this._show('closed', '[data-delete]');
            if ('confirm' in button.dataset) this._delete();
        });
        this.addEventListener('input', (e) => {
            const { name, type, checked, value } = e.target;
            if (name) this._draft[name] = type === 'checkbox' ? checked : value;
        });
        this.addEventListener('submit', (e) => { e.preventDefault(); this._save(); });
    }

    async connected() {
        const member = await currentMember();
        this._isOwner = Boolean(member && member._id === this.getAttribute('owner-id'));
        this.requestUpdate();
    }

    _show(state, focus) {
        this._state = state;
        this._error = null;
        this.render();
        this.querySelector(focus)?.focus();
    }

    /** [name, label, kind, options] of every field in the form */
    _fields() {
        const fields = [['title', 'Title', 'text'], ['subtitle', 'Subtitle', 'text']];
        let names = false;
        for (const [key, def] of Object.entries(this.typeDef.attributes || {})) {
            if (isNames(key)) {
                if (!names) fields.push(['names', 'Player(s), separated by commas', 'text']);
                names = true;
            } else if (INPUTS[def.type] || ['textarea', 'select', 'boolean'].includes(def.type)) fields.push([key, def.label, def.type, def.options]);
            else if (def.type === 'autograph' || def.type === 'relic') fields.push([key, def.label, 'boolean']);
            else if (def.type === 'grading') fields.push(['graded', 'Graded', 'boolean'], ['company', 'Grading company', 'text'], ['grade', 'Grade', 'number'], ['certNumber', 'Certificate number', 'text']);
        }
        fields.push(['quantity', 'Copies', 'number'], ['tags', 'Tags, separated by commas', 'text'], ['publicNotes', 'Notes', 'textarea']);
        return fields;
    }

    /** The card as the form shows it */
    _values() {
        const { item } = this;
        const a = item.attributes || {};
        const g = a.grading || {};
        const special = {
            title: item.title, subtitle: item.subtitle, publicNotes: item.publicNotes, tags: (item.tags || []).join(', '),
            names: a.players?.length ? a.players.map((p) => p.name).join(', ') : a.player,
            team: a.team || a.players?.[0]?.team, quantity: a.quantity || 1,
            autograph: a.autograph?.present === true, relic: a.relic?.present === true,
            graded: g.graded === true, company: g.company, grade: g.grade, certNumber: g.certNumber
        };
        return Object.fromEntries(this._fields().map(([name, , kind]) => {
            const value = name in special ? special[name] : a[name];
            return [name, kind === 'boolean' ? value === true : String(value ?? '')];
        }));
    }

    /** Only what was changed, in the form of PATCH /api/cards/<id>. The server keeps everything that is not sent. */
    _changes() {
        const old = this._values();
        const now = this._draft;
        const a = this.item.attributes || {};
        const kinds = Object.fromEntries(this._fields().map(([name, , kind]) => [name, kind]));
        const changed = new Set(Object.keys(kinds).filter((name) => now[name] !== old[name]));
        const value = (name) => {
            const v = now[name];
            if (kinds[name] === 'boolean') return v;
            const s = v.trim();
            return s === '' ? null : kinds[name] === 'number' ? Number(s) : s;
        };
        const words = (name) => now[name].split(',').map((s) => s.trim()).filter(Boolean);

        const body = {};
        const attributes = {};
        for (const name of changed) {
            if (['title', 'subtitle', 'publicNotes'].includes(name)) body[name] = now[name].trim();
            else if (name === 'tags') body.tags = words(name);
            else if (name === 'autograph' || name === 'relic') attributes[name] = { ...a[name], present: now[name] };
            else if (!['names', 'graded', 'company', 'grade', 'certNumber'].includes(name)) attributes[name] = value(name);
        }
        if (changed.has('names') || (changed.has('team') && a.players?.[0]?.team)) {
            const known = new Map((a.players || []).map((p) => [p.name, p]));
            const players = changed.has('names') ? words('names').map((name) => known.get(name) || { name }) : a.players;
            attributes.players = players.map((p, i) => (i === 0 && changed.has('team') && p.team ? { ...p, team: value('team') } : p));
            if (changed.has('names')) attributes.player = players[0]?.name ?? null;
        }
        if (['graded', 'company', 'grade', 'certNumber'].some((name) => changed.has(name))) {
            const g = a.grading || {};
            attributes.grading = now.graded
                ? { ...g, graded: true, company: value('company'), grade: value('grade'), certNumber: value('certNumber') }
                : { graded: false };
            // label, subgrades and link belong to the slab that was entered before
            if (g.graded) Object.assign(attributes.grading, { gradeLabel: null, qualifier: null, subgrades: null, autoGrade: null, verifyUrl: null });
        }
        if (Object.keys(attributes).length) body.attributes = attributes;
        return body;
    }

    async _save() {
        const body = this._changes();
        if (!Object.keys(body).length) { this._show('closed', '[data-details]'); return; }
        if (await this._send('PATCH', body)) emit(this, 'sc-card-saved', { cardId: this.getAttribute('card-id') });
    }

    async _delete() {
        if (await this._send('DELETE')) emit(this, 'sc-card-deleted', { cardId: this.getAttribute('card-id') });
    }

    async _send(method, body) {
        if (this._busy) return false;
        this._busy = true;
        this._error = null;
        this.render();
        try {
            const res = await fetch(`/api/cards/${encodeURIComponent(this.getAttribute('card-id'))}`, {
                method,
                credentials: 'include',
                ...(body ? { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) } : {})
            });
            const data = await res.json().catch(() => ({}));
            if (!res.ok) throw new Error(data.error || 'This did not work. Please try again.');
            this._state = 'closed';
        } catch (err) {
            this._error = err.message;
        }
        this._busy = false;
        this.render();
        return !this._error;
    }

    _field([name, label, kind, options]) {
        const id = `manage-${name}`;
        const v = this._draft[name];
        if (kind === 'boolean') return html`<label class="cluster"><input type="checkbox" name="${name}" ${v ? 'checked' : ''}> ${label}</label>`;
        let control;
        if (kind === 'select') {
            const all = ['', ...(options || [])];
            if (!all.includes(v)) all.push(v); // stored before the list existed
            control = html`<select id="${id}" name="${name}">${all.map((o) => html`<option value="${o}" ${o === v ? 'selected' : ''}>${o ? o.charAt(0).toUpperCase() + o.slice(1) : 'Not stated'}</option>`)}</select>`;
        } else if (kind === 'textarea') control = html`<textarea id="${id}" name="${name}" maxlength="2000">${html`\n${v}`}</textarea>`;
        else control = html`<input type="${INPUTS[kind]}" id="${id}" name="${name}" value="${v}" ${kind === 'number' ? 'step=any' : ''} autocomplete="off">`;
        return html`<div class="field"><label class="field__label" for="${id}">${label}</label>${control}</div>`;
    }

    render() {
        this.hidden = !this._isOwner || !this._item;
        if (this.hidden) { this.innerHTML = ''; return; }
        const busy = this._busy ? 'disabled' : '';
        const error = this._error ? html`<p class="text-sm sc-listing__error" role="alert">${icon('error')} ${this._error}</p>` : '';
        if (this._state === 'closed') {
            this.innerHTML = String(html`<div class="cluster">
                ${this.hasAttribute('locked') ? '' : html`<button type="button" class="btn btn--outline btn--sm" data-details>Edit details</button>`}
                <button type="button" class="btn btn--danger btn--sm" data-delete>Delete card</button>
            </div>`);
        } else if (this._state === 'delete') {
            this.innerHTML = String(html`<section class="panel stack stack--sm" role="group" aria-label="Delete card">
                <p>Delete this card and its photos for good? This cannot be undone.</p>
                ${error}
                <div class="cluster">
                    <button type="button" class="btn btn--danger" data-confirm ${busy}>${this._busy ? 'Deleting...' : 'Yes, delete it'}</button>
                    <button type="button" class="btn btn--outline" data-keep ${busy}>Keep it</button>
                </div>
            </section>`);
        } else {
            this.innerHTML = String(html`<section class="panel" aria-label="Edit details"><form class="stack stack--sm" novalidate>
                <h2 class="panel__title">Edit details</h2>
                ${this._fields().map((f) => this._field(f))}
                ${this.item.valuation ? html`<p class="text-xs muted">The estimate applies to this exact card. If you change the year, set, number, player, parallel or grade, the estimate is no longer shown.</p>` : ''}
                ${error}
                <div class="cluster">
                    <button type="submit" class="btn btn--primary" ${busy}>${this._busy ? 'Saving...' : 'Save'}</button>
                    <button type="button" class="btn btn--outline" data-cancel ${busy}>Cancel</button>
                </div>
            </form></section>`);
        }
    }
}

define('sc-manage-card', ScManageCard);
