// <sc-image-upload card-id="20261228-2gtp" owner-id="6b32eb..."></sc-image-upload>
// Shows upload controls only when the current user owns the card.
// Requires front and back images; allows up to 2 angle shots for grading assessment.
// Emits sc-upload-complete when images are successfully uploaded.
import { ScElement, define } from './base.js';
import { html, icon, emit } from '../lib/dom.js';

const AUTH_ENDPOINT = '/api/auth/me';
const UPLOAD_ENDPOINT = (cardId) => `/api/cards/${cardId}/images`;
const MAX_SIZE_MB = 10;

// Image slots: front, back (required), angle1, angle2 (optional for grading)
const SLOTS = [
    { key: 'front', label: 'Front', required: true },
    { key: 'back', label: 'Back', required: true },
    { key: 'angle1', label: 'Angle 1', required: false, hint: 'Corner/edge detail' },
    { key: 'angle2', label: 'Angle 2', required: false, hint: 'Surface detail' },
];

export class ScImageUpload extends ScElement {
    static observedAttributes = ['card-id', 'owner-id', 'has-images'];
    static props = ['cardId', 'ownerId', 'hasImages'];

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

    async _fileToDataUrl(file) {
        return new Promise((resolve, reject) => {
            const reader = new FileReader();
            reader.onload = () => resolve(reader.result);
            reader.onerror = () => reject(reader.error);
            reader.readAsDataURL(file);
        });
    }

    get _canUpload() {
        // Both front and back are required
        return this._files.front && this._files.back;
    }

    async _handleUpload() {
        if (!this._files.front || !this._files.back) {
            this._error = 'Both front and back images are required';
            this.requestUpdate();
            return;
        }

        this._uploading = true;
        this._uploadProgress = 'Converting images...';
        this._error = null;
        this.requestUpdate();

        try {
            const payload = {
                front: await this._fileToDataUrl(this._files.front),
                back: await this._fileToDataUrl(this._files.back),
            };

            if (this._files.angle1) {
                payload.angle1 = await this._fileToDataUrl(this._files.angle1);
            }
            if (this._files.angle2) {
                payload.angle2 = await this._fileToDataUrl(this._files.angle2);
            }

            this._uploadProgress = 'Uploading...';
            this.requestUpdate();

            const res = await fetch(UPLOAD_ENDPOINT(this.cardId), {
                method: 'POST',
                credentials: 'include',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(payload)
            });

            const data = await res.json();

            if (!res.ok) {
                throw new Error(data.error || data.message || 'Upload failed');
            }

            // Success - clear all previews and emit event
            for (const slot of SLOTS) {
                if (this._previews[slot.key]) {
                    URL.revokeObjectURL(this._previews[slot.key]);
                }
            }
            this._files = {};
            this._previews = {};
            this._uploadProgress = '';
            this._uploading = false;

            emit(this, 'sc-upload-complete', { cardId: this.cardId, images: data.images });
            this.requestUpdate();

        } catch (err) {
            this._error = err.message;
            this._uploading = false;
            this._uploadProgress = '';
            this.requestUpdate();
        }
    }

    render() {
        if (!this._isOwner) {
            this.innerHTML = '';
            this.hidden = true;
            return;
        }

        this.hidden = false;

        const hasAnyFiles = SLOTS.some(s => this._files[s.key]);

        this.innerHTML = String(html`
            <div class="sc-image-upload panel">
                <h3 class="panel__title">${icon('camera')} ${this.hasImages ? 'Replace Photos' : 'Add Photos'}</h3>

                ${this._error ? html`<p class="text-sm" style="color: var(--cc-accent)">${this._error}</p>` : ''}

                <div class="sc-image-upload__grid">
                    ${SLOTS.map(slot => html`
                        <div class="sc-image-upload__slot">
                            <label class="sc-image-upload__label">
                                <span class="text-xs ${slot.required ? '' : 'muted'}">${slot.label}${slot.required ? ' (required)' : ' (optional)'}</span>
                                ${slot.hint ? html`<span class="text-xs muted">${slot.hint}</span>` : ''}
                                ${this._previews[slot.key]
                                    ? html`<img src="${this._previews[slot.key]}" alt="${slot.label} preview" class="sc-image-upload__preview">`
                                    : html`<span class="sc-image-upload__placeholder">${icon('plus')}Select</span>`
                                }
                                <input type="file" accept="image/*" data-slot="${slot.key}" hidden>
                            </label>
                            ${this._previews[slot.key] ? html`<button type="button" class="btn btn--ghost btn--sm" data-clear="${slot.key}">${icon('close')}Clear</button>` : ''}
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
                    Front and back photos are required. Add angle shots to help with grade estimation.
                    Images are optimized to WebP format. Max ${MAX_SIZE_MB}MB each.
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

        const uploadBtn = this.querySelector('[data-upload]');
        if (uploadBtn) {
            uploadBtn.addEventListener('click', () => this._handleUpload());
        }
    }
}

define('sc-image-upload', ScImageUpload);
