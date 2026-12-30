// <sc-image-upload card-id="20261228-2gtp" owner-id="6b32eb..."></sc-image-upload>
// Shows upload controls only when the current user owns the card.
// Requires front and back images for a card without photos; allows up to 2 angle shots for grading assessment.
// Photos are drawn again in the browser (upright, at most 2000 pixels, JPEG) and sent one per request, so that a
// phone photo fits the request limit of the host. The server checks and cleans them once more.
// el.images = the photos the card has now (GET /api/cards/<id>); each but the front can be removed.
// Emits sc-upload-complete when images are successfully uploaded, or one was removed ({removed: side}).
import { ScElement, define } from './base.js';
import { html, icon, emit } from '../lib/dom.js';

const AUTH_ENDPOINT = '/api/auth/me';
const UPLOAD_ENDPOINT = (cardId) => `/api/cards/${cardId}/images`;
const MAX_SIZE_MB = 20; // of the chosen file
const MAX_SEND_BYTES = 3 * 1024 * 1024;
const MAX_EDGE = 2000;
const MIN_EDGE = 300;

// Image slots: front, back (required), angle1, angle2 (optional for grading)
const SLOTS = [
    { key: 'front', label: 'Front', required: true },
    { key: 'back', label: 'Back', required: true },
    { key: 'angle1', label: 'Angle 1', required: false, hint: 'Corner/edge detail' },
    { key: 'angle2', label: 'Angle 2', required: false, hint: 'Surface detail' },
];

export class ScImageUpload extends ScElement {
    static observedAttributes = ['card-id', 'owner-id', 'has-images'];
    static props = ['cardId', 'ownerId', 'hasImages', 'images'];

    get images() { return this._images || {}; }
    set images(v) { this._images = v; this.requestUpdate(); }

    get cardId() { return this.getAttribute('card-id') || ''; }
    set cardId(v) { this.setAttribute('card-id', v || ''); }

    get ownerId() { return this.getAttribute('owner-id') || ''; }
    set ownerId(v) { this.setAttribute('owner-id', v || ''); }

    get hasImages() { return this.getAttribute('has-images') === 'true'; }
    set hasImages(v) { this.setAttribute('has-images', v ? 'true' : 'false'); }

    setup() {
        this._user = null;
        this._loading = false;
        this._error = null;
        this._files = {}; // { front: File, back: File, angle1: File, angle2: File }
        this._previews = {}; // { front: url, back: url, angle1: url, angle2: url }
        this._uploading = false;
        this._uploadProgress = '';
    }

    async connected() {
        await this._checkAuth();
    }

    async _checkAuth() {
        try {
            const res = await fetch(AUTH_ENDPOINT, { credentials: 'include' });
            if (res.ok) {
                const data = await res.json();
                this._user = data.user;
            }
        } catch (e) {
            console.error('Auth check failed:', e);
        }
        this.requestUpdate();
    }

    get _isOwner() {
        if (!this._user || !this.ownerId) return false;
        return this._user._id === this.ownerId;
    }

    _handleFileSelect(e, slot) {
        const file = e.target.files?.[0];
        if (!file) return;

        if (!file.type.startsWith('image/')) {
            this._error = 'Please select an image file';
            this.requestUpdate();
            return;
        }

        if (file.size > MAX_SIZE_MB * 1024 * 1024) {
            this._error = `Image too large. Max ${MAX_SIZE_MB}MB.`;
            this.requestUpdate();
            return;
        }

        this._error = null;

        // Revoke old preview URL
        if (this._previews[slot]) {
            URL.revokeObjectURL(this._previews[slot]);
        }

        this._files[slot] = file;
        this._previews[slot] = URL.createObjectURL(file);
        this.requestUpdate();
    }

    _clearPreview(slot) {
        if (this._previews[slot]) {
            URL.revokeObjectURL(this._previews[slot]);
        }
        delete this._files[slot];
        delete this._previews[slot];
        this.requestUpdate();
    }

    /** The photo as a data URL, upright and small enough to send. */
    async _fileToDataUrl(file, label) {
        const img = new Image();
        const url = URL.createObjectURL(file);
        try {
            img.src = url;
            await img.decode();
        } catch {
            throw new Error(`${label}: this photo cannot be read here. Please use a JPEG, PNG or WebP file.`);
        } finally {
            URL.revokeObjectURL(url);
        }
        const { naturalWidth: w, naturalHeight: h } = img;
        if (Math.min(w, h) < MIN_EDGE) throw new Error(`${label}: the photo is too small. The shorter side needs at least ${MIN_EDGE} pixels.`);
        const canvas = document.createElement('canvas');
        for (const [edge, quality] of [[MAX_EDGE, 0.9], [MAX_EDGE, 0.75], [1200, 0.75]]) {
            const scale = Math.min(1, edge / Math.max(w, h));
            canvas.width = Math.round(w * scale);
            canvas.height = Math.round(h * scale);
            const ctx = canvas.getContext('2d');
            ctx.fillStyle = '#fff'; // JPEG has no transparency
            ctx.fillRect(0, 0, canvas.width, canvas.height);
            ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
            const data = canvas.toDataURL('image/jpeg', quality);
            if (data.startsWith('data:image/jpeg') && data.length <= MAX_SEND_BYTES * 4 / 3) return data;
        }
        throw new Error(`${label}: this photo could not be made small enough to send.`);
    }

    /** Send one photo; returns the photos the card has now. */
    async _send(slot, dataUrl) {
        const res = await fetch(UPLOAD_ENDPOINT(this.cardId), {
            method: 'POST',
            credentials: 'include',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ [slot.key]: dataUrl })
        });
        const data = await res.json().catch(() => ({})); // the host's own errors are not JSON
        if (!res.ok) {
            throw new Error(data.error || (res.status === 413 ? `${slot.label}: the photo is too large.` : `${slot.label}: upload failed. Please try again.`));
        }
        return data.images;
    }

    async _remove(slot) {
        if (this._uploading || !confirm(`Remove the photo "${slot.label}"?`)) return;
        this._uploading = true;
        this._error = null;
        this.requestUpdate();
        try {
            const res = await fetch(`${UPLOAD_ENDPOINT(this.cardId)}?side=${slot.key}`, { method: 'DELETE', credentials: 'include' });
            const data = await res.json().catch(() => ({}));
            if (!res.ok) throw new Error(data.error || `${slot.label}: this photo could not be removed. Please try again.`);
            this.images = data.images;
            emit(this, 'sc-upload-complete', { cardId: this.cardId, images: data.images, removed: slot.key });
        } catch (err) {
            this._error = err.message;
        }
        this._uploading = false;
        this.requestUpdate();
    }

    get _canUpload() {
        // Both front and back are required, unless photos are only replaced
        return this.hasImages ? SLOTS.some(s => this._files[s.key]) : Boolean(this._files.front && this._files.back);
    }

    async _handleUpload() {
        if (this._uploading) return;
        if (!this._canUpload) {
            this._error = 'Both front and back photos are required';
            this.requestUpdate();
            return;
        }

        this._uploading = true;
        this._uploadProgress = 'Preparing photos...';
        this._error = null;
        this.requestUpdate();

        let images = null;
        try {
            // Prepare all first, so that a photo that cannot be used stops the upload before anything is sent
            const ready = [];
            for (const slot of SLOTS) {
                if (this._files[slot.key]) ready.push([slot, await this._fileToDataUrl(this._files[slot.key], slot.label)]);
            }
            for (const [i, [slot, dataUrl]] of ready.entries()) {
                this._uploadProgress = `Uploading ${i + 1} of ${ready.length}...`;
                this.requestUpdate();
                images = await this._send(slot, dataUrl);
                this._clearPreview(slot.key); // saved; after an error only the rest is sent again
            }
        } catch (err) {
            this._error = err.message;
        }
        this._uploading = false;
        this._uploadProgress = '';
        if (images) {
            this.hasImages = true;
            this.images = images;
            emit(this, 'sc-upload-complete', { cardId: this.cardId, images, complete: !this._error });
        }
        this.requestUpdate();
    }

    render() {
        if (!this._isOwner) {
            this.innerHTML = '';
            this.hidden = true;
            return;
        }

        this.hidden = false;

        const required = (slot) => slot.required && !this.hasImages;
        const hasAnyFiles = SLOTS.some(s => this._files[s.key]);

        this.innerHTML = String(html`
            <div class="sc-image-upload panel">
                <h3 class="panel__title">${icon('camera')} ${this.hasImages ? 'Replace Photos' : 'Add Photos'}</h3>

                ${this._error ? html`<p class="text-sm" role="alert" style="color: var(--cc-accent)">${this._error}</p>` : ''}

                <div class="sc-image-upload__grid">
                    ${SLOTS.map(slot => html`
                        <div class="sc-image-upload__slot">
                            <label class="sc-image-upload__label">
                                <span class="text-xs ${required(slot) ? '' : 'muted'}">${slot.label}${required(slot) ? ' (required)' : ' (optional)'}</span>
                                ${slot.hint ? html`<span class="text-xs muted">${slot.hint}</span>` : ''}
                                ${this._previews[slot.key]
                                    ? html`<img src="${this._previews[slot.key]}" alt="${slot.label} preview" class="sc-image-upload__preview">`
                                    : html`<span class="sc-image-upload__placeholder">${icon('plus')}Select</span>`
                                }
                                <input type="file" accept="image/*" data-slot="${slot.key}" ${this._uploading ? 'disabled' : ''} hidden>
                            </label>
                            ${this._previews[slot.key] ? html`<button type="button" class="btn btn--ghost btn--sm" data-clear="${slot.key}" ${this._uploading ? 'disabled' : ''}>${icon('close')}Clear</button>` : ''}
                            ${slot.key !== 'front' && this.images[slot.key] && !this._previews[slot.key] ? html`<button type="button" class="btn btn--ghost btn--sm" data-remove="${slot.key}" ${this._uploading ? 'disabled' : ''}>${icon('close')}Remove photo</button>` : ''}
                        </div>
                    `)}
                </div>

                ${hasAnyFiles ? html`
                    <div class="cluster" style="margin-top: var(--cc-space-4);">
                        <button type="button" class="btn btn--primary" data-upload ${this._uploading || !this._canUpload ? 'disabled' : ''}>
                            ${this._uploading ? this._uploadProgress : html`${icon('camera')}Upload Photos`}
                        </button>
                        ${!this._canUpload ? html`<span class="text-xs muted">Front and back required</span>` : ''}
                    </div>
                ` : ''}

                <p class="text-xs muted" style="margin-top: var(--cc-space-3);">
                    ${this.hasImages ? 'Choose only the photos you want to replace.' : 'Front and back photos are required.'} Add angle shots to help with grade estimation.
                    JPEG, PNG or WebP, max ${MAX_SIZE_MB}MB each. Location and other hidden data are removed.
                </p>
            </div>
        `);

        // Attach event listeners
        for (const input of this.querySelectorAll('input[type="file"]')) {
            input.addEventListener('change', (e) => this._handleFileSelect(e, input.dataset.slot));
        }

        for (const btn of this.querySelectorAll('[data-clear]')) {
            btn.addEventListener('click', () => this._clearPreview(btn.dataset.clear));
        }

        for (const btn of this.querySelectorAll('[data-remove]')) {
            btn.addEventListener('click', () => this._remove(SLOTS.find((slot) => slot.key === btn.dataset.remove)));
        }

        const uploadBtn = this.querySelector('[data-upload]');
        if (uploadBtn) {
            uploadBtn.addEventListener('click', () => this._handleUpload());
        }
    }
}

define('sc-image-upload', ScImageUpload);
