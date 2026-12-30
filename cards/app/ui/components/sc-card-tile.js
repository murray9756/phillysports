// <sc-card-tile href="#/c/ID" base="" show-value="all|none" selectable selected></sc-card-tile>
// tile.item = index item {id, t, st, img, w, h, v, cur, gr:{c,g}, f:[], year, set, pl:[], team, sport, added, gs}
//   gs === 'should-grade' adds a subtle <sc-grading-status> badge in the meta row (other statuses: nothing).
//   Shows ONE value only: the valuation mid (v) as the tile's price line; never a range. No positive v + show-value="all" -> "Not yet valued".
//   Line under the title: "year · team" (team with a neutral hashed colour dot) when team is known, else st / year · set.
//   optional extras: status, needsReview (bool), retake ({sides, reasons, severity?} or true), imgUrl (used instead of img)
//   retake.severity "suggested" (or retake.suggested with requested false) shows the softer "Reshoot advisable"
//   badge; a requested retake shows the warning badge.
//   rs (review state, own cards only) shows as a badge with the attribute show-review ("My Cards").
// Orientation: landscape when w > h (index w/h = the front rendition; app: thumbSize), else from the loaded
//   image's natural size. The 5:7 media cell stays uniform: a landscape card is centred (letterboxed) on the
//   neutral backing, never stretched or cropped (media gets data-orientation="portrait|landscape").
// Multi-player titles ("A / B") may wrap to 3 lines and break after the slash.
// Events: sc-open {id, item} (cancelable: preventDefault() stops navigation)
//         sc-select {id, selected} (selectable tiles, checkbox)
import { ScElement, define } from './base.js';
import { esc, emit, boolAttr, resolveUrl, icon } from '../lib/dom.js';
import { flagLabel, statusLabel, orientationOf } from '../lib/format.js';
import { placeholderCard } from '../lib/placeholder.js';
import { nameHue } from '../lib/sports.js';
import { askingPrice, listingPill } from '../lib/listing.js';
import { reviewInfo } from '../lib/review.js';
import './sc-grade-badge.js';
import './sc-value.js';
import './sc-retake-badge.js';
import './sc-grading-status.js';

export class ScCardTile extends ScElement {
  static observedAttributes = ['href', 'base', 'show-value', 'selectable', 'selected'];
  static props = ['item'];

  get item() { return this._item || null; }
  set item(v) { this._item = v; this.requestUpdate(); }

  get selected() { return boolAttr(this, 'selected'); }
  set selected(v) { this.toggleAttribute('selected', Boolean(v)); }

  setup() {
    this.addEventListener('click', (e) => {
      const cb = e.target.closest('.sc-tile__check');
      if (cb) {
        e.stopPropagation();
        const on = cb.checked;
        this.toggleAttribute('selected', on);
        emit(this, 'sc-select', { id: this.item && this.item.id, selected: on });
        return;
      }
      const link = e.target.closest('.sc-tile__link');
      if (link && this.item) {
        const ok = emit(this, 'sc-open', { id: this.item.id, item: this.item }, { cancelable: true });
        if (!ok) e.preventDefault();
      }
    });
  }

  attributeChanged(name) {
    if (name === 'selected' && this._check) {
      this._check.checked = this.selected;
      this.firstElementChild?.classList.toggle('is-selected', this.selected);
      return false;
    }
    return true;
  }

  render() {
    const it = this.item;
    if (!it) { this.innerHTML = '<div class="sc-tile sc-tile--loading"><div class="sc-tile__media skeleton"></div><div class="sc-tile__body"><div class="skeleton" style="height:1em;width:80%"></div></div></div>'; return; }
    const title = it.t || it.title || `Untitled (${it.id})`;
    const team = typeof it.team === 'string' && it.team.trim() ? it.team.trim() : '';
    const sub = team ? '' : (it.st || [it.year, it.set].filter(Boolean).join(' · ') || '');
    const href = this.getAttribute('href') ?? `#/c/${encodeURIComponent(it.id)}`;
    const base = this.getAttribute('base') || '';
    const src = it.imgUrl || (it.img ? resolveUrl(it.img, base) : placeholderCard({ title: title.slice(0, 18), seed: it.id }));
    const showValue = this.getAttribute('show-value') !== 'none';
    // a value is a positive finite mid; 0 / null / NaN = not valued (never "$0"). With an explicit show-value="all"
    // (the public site) an unvalued card says "Not yet valued"; the app (no attribute) shows nothing.
    const hasValue = typeof it.v === 'number' && Number.isFinite(it.v) && it.v > 0;
    const flags = (it.f || []).filter((f) => f !== 'graded').slice(0, 3);
    const gr = it.gr || null;
    const pill = listingPill(it.ls);
    const ask = askingPrice(it.ask);
    const review = boolAttr(this, 'show-review') ? reviewInfo(it.rs) : null;
    const selectable = boolAttr(this, 'selectable');
    const rt = it.retake;
    const advisable = Boolean(rt && rt !== true && (rt.severity === 'suggested' || (rt.requested === false && (rt.suggested || (rt.suggestions || []).length))));
    const retake = rt && (rt === true || rt.requested !== false || advisable) ? rt : null;
    const rtSides = retake && retake !== true ? (retake.sides && retake.sides.length ? retake.sides : (retake.suggestions || []).map((x) => x.side)) : [];
    const rtReasons = retake && retake !== true ? (retake.reasons && retake.reasons.length ? retake.reasons : [...new Set((retake.suggestions || []).flatMap((x) => x.reasons || []))]) : [];
    const orient = it.orientation === 'landscape' || it.orientation === 'portrait' ? it.orientation : orientationOf(it);
    const multi = / \/ /.test(title);
    const sel = this.selected;

    this.innerHTML = `
      <article class="sc-tile${sel ? ' is-selected' : ''}" data-status="${esc(it.status || '')}">
        <a class="sc-tile__link plain" href="${esc(href)}">
          <div class="sc-tile__media"${orient ? ` data-orientation="${orient}"` : ''}>
            <img src="${esc(src)}" alt="" loading="lazy" decoding="async" width="${esc(it.w || 400)}" height="${esc(it.h || 560)}"${it.w > 0 && it.h > 0 ? ` style="aspect-ratio:${Number(it.w)} / ${Number(it.h)}"` : ''}>
            <span class="sc-tile__overlay">
              ${it.status ? `<span class="pill" data-status="${esc(it.status)}">${esc(statusLabel(it.status))}</span>` : ''}
              ${pill ? `<span class="${pill.cls}">${esc(pill.label)}</span>` : ''}
              ${review ? `<span class="${review.cls}" data-review="${esc(it.rs)}">${esc(review.label)}</span>` : ''}
              ${it.needsReview ? `<span class="pill pill--warning" title="Needs review">${icon('review', { cls: 'icon--sm' })}Review</span>` : ''}
              ${retake ? `<sc-retake-badge compact${advisable ? ' severity="suggested"' : ''} sides="${esc(rtSides.join(','))}" reasons="${esc(rtReasons.join(','))}"></sc-retake-badge>` : ''}
            </span>
          </div>
          <div class="sc-tile__body">
            <h3 class="sc-tile__title ${multi ? 'clamp-3 sc-tile__title--multi' : 'clamp-2'}">${multi ? title.split(' / ').map(esc).join(' /<wbr> ') : esc(title)}</h3>
            ${team ? `<p class="sc-tile__sub sc-tile__team truncate">${it.year ? `<span class="num">${esc(it.year)}</span> · ` : ''}<span class="sc-tile__dot" style="--cc-dot-h:${nameHue(team)}" aria-hidden="true"></span>${esc(team)}</p>` : ''}
            ${sub ? `<p class="sc-tile__sub truncate">${esc(sub)}</p>` : ''}
            <div class="sc-tile__foot">
            ${ask ? `<p class="sc-tile__ask num"><span>Asking</span> ${esc(ask)}</p>` : pill && it.oto ? '<p class="sc-tile__ask"><span>Open to offers</span></p>' : ''}
            ${showValue && hasValue ? `<p class="sc-tile__price"><span class="visually-hidden">Estimated value </span><sc-value variant="chip" mid="${esc(it.v)}" currency="${esc(it.cur || 'USD')}"></sc-value></p>` : ''}
            ${showValue && !hasValue && !pill && this.getAttribute('show-value') === 'all' ? '<p class="sc-tile__price sc-tile__price--none">Not yet valued</p>' : ''}
            ${it.qty > 1 ? `<span class="sc-tile__qty" title="${esc(it.qty)} copies">×${esc(it.qty)}</span>` : ''}
            <div class="sc-tile__meta">
              ${it.type && it.type !== 'card' && it.typeIcon ? `<span class="sc-tile__type" title="${esc(it.typeLabel || it.type)}">${esc(it.typeIcon)}</span>` : ''}
              <sc-grade-badge size="sm" company="${esc(gr ? gr.c || '' : '')}" grade="${esc(gr && gr.g != null ? gr.g : '')}"></sc-grade-badge>
              ${flags.map((f) => `<span class="flag flag--${esc(f)}">${esc(flagLabel(f))}</span>`).join('')}
              ${it.gs === 'should-grade' ? '<sc-grading-status size="sm" subtle status="should-grade"></sc-grading-status>' : ''}
            </div>
            ${it.ownerUsername ? `<p class="sc-tile__owner text-xs muted truncate">@${esc(it.ownerUsername)}</p>` : ''}
            </div>
          </div>
        </a>
        ${selectable ? `<label class="sc-tile__select"><input type="checkbox" class="sc-tile__check" ${sel ? 'checked' : ''} aria-label="Select ${esc(title)}"></label>` : ''}
      </article>`;
    this._check = this.querySelector('.sc-tile__check');
    const img = this.querySelector('img');
    if (!orient) {
      // unknown size (e.g. inbox photos): take the orientation from the loaded image
      img.addEventListener('load', () => {
        const o = orientationOf({ w: img.naturalWidth, h: img.naturalHeight });
        if (o && !img.dataset.fallback) { img.closest('.sc-tile__media')?.setAttribute('data-orientation', o); img.style.aspectRatio = `${img.naturalWidth} / ${img.naturalHeight}`; }
      }, { once: true });
    }
    img.addEventListener('error', () => {
      if (img.dataset.fallback) return;
      img.dataset.fallback = '1';
      img.style.aspectRatio = '';
      img.closest('.sc-tile__media')?.setAttribute('data-orientation', 'portrait'); // the placeholder art is portrait
      img.src = placeholderCard({ title: title.slice(0, 18), seed: it.id });
    }, { once: true });
  }
}

define('sc-card-tile', ScCardTile);
