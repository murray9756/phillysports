// <sc-card-viewer side="front|back" mode="card|holder" base="" label="1989 Acme Flagship #1" global-keys zoom-scale="2.5"></sc-card-viewer>
// viewer.item   = card data (data/items/<id>.json) - uses item.images and item.title
// viewer.images = {front:{renditions:{sm,md,lg,w,h,holder:{sm,md,lg,w,h}|null}}|null, back:..., displayMode}
//                 (a side may also be the renditions object itself). Paths resolve against `base`.
// Default mode = images.displayMode; the Card/Holder toggle only shows when holder renditions exist.
// Interaction: Flip button / F key / tap (touch) flips. Zoom button / Z / Enter / click zooms into `lg`;
//   when zoomed: drag or mouse-move pans, arrows pan, +/- or pinch or wheel changes scale, Esc or Z exits.
//   H toggles card/holder. Keys work while focus is inside the viewer, or anywhere in the section with `global-keys`.
// Orientation: each side keeps its own aspect (renditions w/h; landscape when w > h). Front and back may differ
//   (portrait front, landscape back is common): the stage reserves the union of both sides' boxes at the same
//   card scale (portrait + landscape -> square), so flipping never resizes the page around it; each face is
//   sized to its own aspect inside it (object-fit: contain, nothing distorted or cropped) and the 3D turn swaps
//   them. Card/holder switches animate the face boxes. Root data: orientation (current side), front-orientation,
//   back-orientation, mixed.
// Events: sc-side-change {side}, sc-mode-change {mode}, sc-zoom-change {zoomed, scale}
// Methods: flip(), setSide(s), setMode(m), zoomIn(x?, y?), zoomOut()
import { ScElement, define } from './base.js';
import { esc, emit, icon, boolAttr, numAttr, clamp, resolveUrl, prefersReducedMotion, keyInSection } from '../lib/dom.js';
import { placeholderCard } from '../lib/placeholder.js';
import { orientationOf, viewerLayout, sideBox } from '../lib/orientation.js';

export { viewerLayout, sideBox };

function sideSet(side, mode) {
  if (!side) return null;
  const r = side.renditions || side;
  if (!r) return null;
  if (mode === 'holder' && r.holder) return r.holder;
  return r.sm || r.md || r.lg ? r : null;
}

function srcset(set, base) {
  if (!set) return '';
  const long = Math.max(set.w || 0, set.h || 0) || 1;
  const wOf = (edge) => Math.max(1, Math.round((edge * (set.w || 5)) / long));
  return [['sm', 400], ['md', 800], ['lg', 1600]].filter(([k]) => set[k]).map(([k, edge]) => `${resolveUrl(set[k], base)} ${wOf(edge)}w`).join(', ');
}

export class ScCardViewer extends ScElement {
  static observedAttributes = ['side', 'mode', 'base', 'label', 'zoom-scale'];
  static props = ['item', 'images'];

  get item() { return this._item || null; }
  set item(v) { this._item = v; this._images = v ? v.images : null; this._modeSet = false; this.requestUpdate(); }
  get images() { return this._images || null; }
  set images(v) { this._images = v; this._modeSet = false; this.requestUpdate(); }

  get side() { return this.getAttribute('side') === 'back' && this.hasBack ? 'back' : 'front'; }
  get hasBack() { return Boolean(this.images && sideSet(this.images.back, 'card')); }
  get hasHolder() { const im = this.images; return Boolean(im && ((im.front && (im.front.renditions || im.front).holder) || (im.back && (im.back.renditions || im.back).holder))); }
  get mode() {
    const m = this.getAttribute('mode') || (this.images && this.images.displayMode) || 'card';
    return m === 'holder' && this.hasHolder ? 'holder' : 'card';
  }
  get zoomed() { return Boolean(this._z && this._z.on); }

  setup() {
    this.innerHTML = `
      <div class="sc-viewer">
        <div class="sc-viewer__stage" tabindex="0" role="group" aria-roledescription="card viewer">
          <div class="sc-viewer__flipper">
            <div class="sc-viewer__face sc-viewer__face--front"><img alt="" draggable="false" decoding="async"></div>
            <div class="sc-viewer__face sc-viewer__face--back"><img alt="" draggable="false" decoding="async"></div>
          </div>
          <div class="sc-viewer__zoom" hidden><img alt="" draggable="false"></div>
          <span class="sc-viewer__hint" aria-hidden="true"></span>
        </div>
        <div class="sc-viewer__controls">
          <button type="button" class="btn btn--outline sc-viewer__flip" aria-keyshortcuts="F">${icon('flip')}<span></span></button>
          <button type="button" class="btn btn--outline sc-viewer__zoombtn" aria-pressed="false" aria-keyshortcuts="Z">${icon('zoom-in')}<span>Zoom</span></button>
          <div class="btn-group sc-viewer__modes" role="group" aria-label="Display">
            <button type="button" class="btn btn--outline btn--sm" data-mode="card" aria-keyshortcuts="H">${icon('card')}Card</button>
            <button type="button" class="btn btn--outline btn--sm" data-mode="holder" aria-keyshortcuts="H">${icon('holder')}Holder</button>
          </div>
        </div>
        <p class="visually-hidden" aria-live="polite" data-live></p>
      </div>`;
    this.$ = {
      root: this.firstElementChild,
      stage: this.querySelector('.sc-viewer__stage'),
      flipper: this.querySelector('.sc-viewer__flipper'),
      front: this.querySelector('.sc-viewer__face--front img'),
      back: this.querySelector('.sc-viewer__face--back img'),
      zoom: this.querySelector('.sc-viewer__zoom'),
      zimg: this.querySelector('.sc-viewer__zoom img'),
      hint: this.querySelector('.sc-viewer__hint'),
      flip: this.querySelector('.sc-viewer__flip'),
      zbtn: this.querySelector('.sc-viewer__zoombtn'),
      modes: this.querySelector('.sc-viewer__modes'),
      live: this.querySelector('[data-live]'),
    };
    this._z = { on: false, s: 1, tx: 0, ty: 0 };
    for (const img of [this.$.front, this.$.back]) {
      img.addEventListener('error', () => {
        if (img.dataset.fallback) return;
        img.dataset.fallback = '1';
        img.removeAttribute('srcset');
        img.src = placeholderCard({ title: 'Image unavailable', seed: this.getAttribute('label') || 'x', side: img === this.$.back ? 'back' : 'front' });
      });
    }

    this.$.flip.addEventListener('click', () => this.flip());
    this.$.zbtn.addEventListener('click', () => (this.zoomed ? this.zoomOut() : this.zoomIn()));
    this.$.modes.addEventListener('click', (e) => { const b = e.target.closest('[data-mode]'); if (b) this.setMode(b.dataset.mode); });

    // Pointer: click = zoom (mouse/pen), tap = flip (touch), drag pans when zoomed, two fingers pinch.
    const ptrs = new Map();
    let down = null; let pinch = null;
    const st = this.$.stage;
    st.addEventListener('pointerdown', (e) => {
      if (e.button !== 0 && e.pointerType === 'mouse') return;
      ptrs.set(e.pointerId, { x: e.clientX, y: e.clientY });
      st.setPointerCapture(e.pointerId);
      if (ptrs.size === 2) {
        const [a, b] = [...ptrs.values()];
        if (!this.zoomed) this.zoomIn((a.x + b.x) / 2, (a.y + b.y) / 2, 1);
        pinch = { d: Math.hypot(a.x - b.x, a.y - b.y), s: this._z.s };
        down = null;
      } else {
        down = { x: e.clientX, y: e.clientY, tx: this._z.tx, ty: this._z.ty, moved: false, type: e.pointerType };
      }
    });
    st.addEventListener('pointermove', (e) => {
      if (!ptrs.has(e.pointerId)) {
        // mouse hover pans while zoomed (no button)
        if (this.zoomed && e.pointerType === 'mouse' && !down) this._panTo(e.clientX, e.clientY);
        return;
      }
      ptrs.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (pinch && ptrs.size === 2) {
        const [a, b] = [...ptrs.values()];
        const d = Math.hypot(a.x - b.x, a.y - b.y);
        this._scaleAt(clamp(pinch.s * (d / pinch.d), 1, 5), (a.x + b.x) / 2, (a.y + b.y) / 2);
        return;
      }
      if (!down) return;
      const dx = e.clientX - down.x; const dy = e.clientY - down.y;
      if (Math.abs(dx) + Math.abs(dy) > 6) down.moved = true;
      if (this.zoomed && down.moved) { this._z.tx = down.tx + dx; this._z.ty = down.ty + dy; this._applyZoom(); }
    });
    const up = (e) => {
      if (!ptrs.has(e.pointerId)) return;
      ptrs.delete(e.pointerId);
      if (pinch) { if (ptrs.size < 2) { pinch = null; if (this._z.s <= 1.02) this.zoomOut(); } return; }
      const d = down; down = null;
      if (!d || d.moved || e.type === 'pointercancel') return;
      if (d.type === 'touch') { if (this.zoomed) this.zoomOut(); else this.flip(); } else if (this.zoomed) this.zoomOut(); else this.zoomIn(e.clientX, e.clientY);
    };
    st.addEventListener('pointerup', up);
    st.addEventListener('pointercancel', up);
    st.addEventListener('wheel', (e) => {
      if (!this.zoomed) return;
      e.preventDefault();
      this._scaleAt(clamp(this._z.s * (e.deltaY < 0 ? 1.15 : 1 / 1.15), 1, 5), e.clientX, e.clientY);
    }, { passive: false });

    this._onKey = (e) => {
      if (e.defaultPrevented || e.ctrlKey || e.metaKey || e.altKey) return;
      const t = e.target;
      if (!keyInSection(e)) return;
      const inside = this.contains(t);
      if (!inside && !boolAttr(this, 'global-keys')) return;
      if (!inside && document.querySelector('dialog[open]')) return;
      const k = e.key;
      if (k === 'f' || k === 'F') this.flip();
      else if (k === 'z' || k === 'Z' || (k === 'Enter' && t === this.$.stage)) { if (this.zoomed) this.zoomOut(); else this.zoomIn(); } else if (k === 'h' || k === 'H') { if (this.hasHolder) this.setMode(this.mode === 'holder' ? 'card' : 'holder'); else return; } else if (k === 'Escape' && this.zoomed) this.zoomOut();
      else if ((k === '+' || k === '=') && this.zoomed) this._scaleAt(clamp(this._z.s * 1.25, 1, 5));
      else if ((k === '-' || k === '_') && this.zoomed) { const s = this._z.s / 1.25; if (s <= 1.01) this.zoomOut(); else this._scaleAt(s); } else if (this.zoomed && k.startsWith('Arrow')) {
        const step = e.shiftKey ? 120 : 40;
        const d = { ArrowLeft: [step, 0], ArrowRight: [-step, 0], ArrowUp: [0, step], ArrowDown: [0, -step] }[k];
        this._z.tx += d[0]; this._z.ty += d[1]; this._applyZoom();
      } else return;
      e.preventDefault();
    };
  }

  connected() { (boolAttr(this, 'global-keys') ? document : this).addEventListener('keydown', this._onKey); this._keyTarget = boolAttr(this, 'global-keys') ? document : this; }
  disconnected() { if (this._keyTarget) this._keyTarget.removeEventListener('keydown', this._onKey); }

  attributeChanged(name) {
    if (name === 'side') { this._applySide(); return false; }
    return true;
  }

  flip() { if (this.hasBack) this.setSide(this.side === 'front' ? 'back' : 'front'); }
  setSide(s) {
    if (s === this.side) return;
    if (this.zoomed) this.zoomOut();
    this.setAttribute('side', s);
    emit(this, 'sc-side-change', { side: this.side });
  }
  setMode(m) {
    if (m === this.mode || (m === 'holder' && !this.hasHolder)) return;
    if (this.zoomed) this.zoomOut();
    this.setAttribute('mode', m);
    emit(this, 'sc-mode-change', { mode: this.mode });
  }

  zoomIn(cx, cy, scale) {
    const set = sideSet(this.images && this.images[this.side], this.mode);
    if (!set) return;
    const z = this._z;
    const base = this.getAttribute('base') || '';
    const lg = resolveUrl(set.lg || set.md || set.sm, base);
    if (this.$.zimg.getAttribute('src') !== lg) {
      // show the already-loaded face image instantly, then swap in lg
      this.$.zimg.src = (this.side === 'back' ? this.$.back : this.$.front).currentSrc || lg;
      const pre = new Image();
      pre.onload = () => { if (this.zoomed) this.$.zimg.src = lg; };
      pre.src = lg;
    }
    z.on = true;
    this.$.zoom.hidden = false;
    this.$.root.classList.add('is-zoomed');
    const r = this.$.stage.getBoundingClientRect();
    z.s = 1; z.tx = 0; z.ty = 0;
    this._scaleAt(scale ?? numAttr(this, 'zoom-scale', 2.5), cx ?? r.left + r.width / 2, cy ?? r.top + r.height / 2);
    this.$.zbtn.setAttribute('aria-pressed', 'true');
    this.$.zbtn.innerHTML = `${icon('zoom-out')}<span>Zoom out</span>`;
    this.$.live.textContent = 'Zoomed in. Arrow keys pan, Escape exits.';
    emit(this, 'sc-zoom-change', { zoomed: true, scale: z.s });
  }

  zoomOut() {
    if (!this.zoomed) return;
    this._z.on = false;
    this.$.zoom.hidden = true;
    this.$.root.classList.remove('is-zoomed');
    this.$.zbtn.setAttribute('aria-pressed', 'false');
    this.$.zbtn.innerHTML = `${icon('zoom-in')}<span>Zoom</span>`;
    this.$.live.textContent = 'Zoomed out.';
    emit(this, 'sc-zoom-change', { zoomed: false, scale: 1 });
  }

  /** Scale to s keeping the stage point under (cx, cy) fixed. */
  _scaleAt(s, cx, cy) {
    const z = this._z; const r = this.$.zoom.getBoundingClientRect();
    const px = (cx ?? r.left + r.width / 2) - r.left; const py = (cy ?? r.top + r.height / 2) - r.top;
    const ix = (px - z.tx) / z.s; const iy = (py - z.ty) / z.s;
    z.s = s; z.tx = px - ix * s; z.ty = py - iy * s;
    this._applyZoom();
  }

  /** Mouse-hover pan: map pointer position over the stage to the image extent. */
  _panTo(cx, cy) {
    const z = this._z; const r = this.$.zoom.getBoundingClientRect();
    const fx = clamp((cx - r.left) / r.width, 0, 1); const fy = clamp((cy - r.top) / r.height, 0, 1);
    z.tx = -(r.width * z.s - r.width) * fx; z.ty = -(r.height * z.s - r.height) * fy;
    this._applyZoom();
  }

  _applyZoom() {
    const z = this._z; const r = this.$.zoom.getBoundingClientRect();
    z.tx = clamp(z.tx, r.width - r.width * z.s, 0);
    z.ty = clamp(z.ty, r.height - r.height * z.s, 0);
    this.$.zimg.style.transform = `translate(${z.tx}px, ${z.ty}px) scale(${z.s})`;
  }

  _applySide() {
    if (!this.$) return;
    const s = this.side;
    this.$.root.dataset.side = s;
    this.$.root.dataset.orientation = (s === 'back' ? this._orient?.back : this._orient?.front) || 'portrait';
    const zi = this._layout ? this._layout[s] : null;
    if (zi) { this.$.zoom.style.inset = `${zi.y.toFixed(3)}% ${zi.x.toFixed(3)}%`; }
    this.$.root.classList.toggle('no-motion', prefersReducedMotion());
    this.$.flip.querySelector('span').textContent = s === 'front' ? 'Show back' : 'Show front';
    this.$.flip.setAttribute('aria-label', `${s === 'front' ? 'Show back' : 'Show front'} (F)`);
    this.$.flip.disabled = !this.hasBack;
    this.$.front.closest('.sc-viewer__face').setAttribute('aria-hidden', String(s !== 'front'));
    this.$.back.closest('.sc-viewer__face').setAttribute('aria-hidden', String(s !== 'back'));
    const label = this.getAttribute('label') || (this.item && this.item.title) || 'Card';
    this.$.stage.setAttribute('aria-label', `${label}, ${s} shown${this.mode === 'holder' ? ' in holder' : ''}. F flips${this.hasHolder ? ', H switches card or holder' : ''}, Z zooms.`);
    if (this._sideRendered && this._sideRendered !== s) this.$.live.textContent = `Showing ${s}`;
    this._sideRendered = s;
  }

  render() {
    const im = this.images;
    const base = this.getAttribute('base') || '';
    const mode = this.mode;
    const label = this.getAttribute('label') || (this.item && this.item.title) || 'Card';
    const fset = sideSet(im && im.front, mode) || sideSet(im && im.front, 'card');
    const bset = sideSet(im && im.back, mode) || sideSet(im && im.back, 'card');
    const sizes = '(min-width: 960px) 40vw, 92vw';
    const put = (img, set, side) => {
      if (!set) {
        const ph = placeholderCard({ title: side === 'front' ? 'No image yet' : 'No back photo', seed: label, side });
        img.removeAttribute('srcset'); if (img.getAttribute('src') !== ph) img.src = ph;
        img.alt = side === 'front' ? `${label}: no image yet` : `${label}: no back photo`;
        return;
      }
      delete img.dataset.fallback;
      const ss = srcset(set, base);
      if (img.getAttribute('srcset') !== ss) { img.srcset = ss; img.sizes = sizes; img.src = resolveUrl(set.md || set.sm || set.lg, base); }
      img.alt = `${label}, ${side}${mode === 'holder' ? ' (in holder)' : ''}`;
      img.width = set.w || 500; img.height = set.h || 700;
    };
    put(this.$.front, fset, 'front');
    put(this.$.back, bset, 'back');
    // union box of both faces at the same card scale; each face gets its own inset (see viewerLayout)
    const fallback = mode === 'holder' ? { w: 0.62, h: 1 } : { w: 5 / 7, h: 1 };
    const L = viewerLayout(fset, bset, fallback);
    this._layout = L;
    this._orient = { front: orientationOf(fset) || 'portrait', back: bset ? orientationOf(bset) || 'portrait' : null };
    const ar = L.stage.w / L.stage.h;
    this.$.stage.style.aspectRatio = `${Math.round(L.stage.w * 1000)} / ${Math.round(L.stage.h * 1000)}`;
    this.$.stage.style.setProperty('--cc-viewer-ar', ar.toFixed(4));
    for (const [face, box] of [[this.$.front, L.front], [this.$.back, L.back]]) {
      face.closest('.sc-viewer__face').style.inset = `${box.y.toFixed(3)}% ${box.x.toFixed(3)}%`;
    }
    this.$.root.dataset.frontOrientation = this._orient.front;
    if (this._orient.back) this.$.root.dataset.backOrientation = this._orient.back; else delete this.$.root.dataset.backOrientation;
    this.$.root.toggleAttribute('data-mixed', Boolean(this._orient.back && this._orient.back !== this._orient.front));
    this.$.root.dataset.mode = mode;
    this.$.modes.hidden = !this.hasHolder;
    for (const b of this.$.modes.querySelectorAll('[data-mode]')) b.setAttribute('aria-pressed', String(b.dataset.mode === mode));
    this.$.zbtn.disabled = !fset;
    this.$.hint.textContent = matchMedia('(pointer: coarse)').matches ? 'Tap to flip · pinch to zoom' : 'Click to zoom · F to flip';
    this._applySide();
  }
}

define('sc-card-viewer', ScCardViewer);
