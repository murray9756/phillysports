// <sc-shelf heading="Most valuable" href="#/?sort=value" link-label="See all" show-value="all"></sc-shelf>
// shelf.items   = index items (same shape as <sc-card-tile>.item)
// shelf.hrefFor = optional (item) => tile href (default: the tile's own #/c/<id>)
// A titled, horizontally scrolling row of <sc-card-tile> (home-page "shelves"). Renders nothing and sets
// [data-empty] on the host when there are no items. Attributes: heading, heading-level (2), href + link-label
// (the "See all" link), show-value ("all"|"none", passed to the tiles), base (passed to the tiles), label (aria for
// the track, default = heading). Prev/next buttons scroll by one view (they disable at the ends); touch swipes,
// trackpads and Tab through the tiles scroll natively.
import { ScElement, define } from './base.js';
import { esc, icon, scrollEdges } from '../lib/dom.js';
import './sc-card-tile.js';

let n = 0;

export class ScShelf extends ScElement {
  static observedAttributes = ['heading', 'heading-level', 'href', 'link-label', 'show-value', 'base', 'label'];
  static props = ['items', 'hrefFor'];

  get items() { return this._items || []; }
  set items(v) { this._items = Array.isArray(v) ? v : []; this.requestUpdate(); }
  get hrefFor() { return this._hrefFor || null; }
  set hrefFor(fn) { this._hrefFor = typeof fn === 'function' ? fn : null; this.requestUpdate(); }

  setup() {
    this._id = `sc-shelf-${++n}`;
    this.addEventListener('click', (e) => {
      const b = e.target.closest('[data-shelf-dir]');
      if (!b || !this.contains(b)) return;
      const t = this.querySelector('.sc-shelf__track');
      if (!t) return;
      const reduce = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
      t.scrollBy({ left: Number(b.dataset.shelfDir) * Math.max(160, t.clientWidth * 0.85), behavior: reduce ? 'auto' : 'smooth' });
    });
  }

  _syncButtons() {
    const t = this.querySelector('.sc-shelf__track');
    if (!t) return;
    const prev = this.querySelector('[data-shelf-dir="-1"]'); const next = this.querySelector('[data-shelf-dir="1"]');
    const max = t.scrollWidth - t.clientWidth - 2;
    if (prev) prev.disabled = t.scrollLeft <= 2;
    if (next) next.disabled = t.scrollLeft >= max;
    const nav = this.querySelector('.sc-shelf__nav');
    if (nav) nav.hidden = max <= 0;
  }

  render() {
    const items = this.items;
    this.toggleAttribute('data-empty', !items.length);
    if (!items.length) { this.innerHTML = ''; return; }
    const lvl = Math.min(6, Math.max(2, Number(this.getAttribute('heading-level')) || 2));
    const heading = this.getAttribute('heading') || '';
    const href = this.getAttribute('href');
    const hid = `${this._id}-h`;
    this.innerHTML = `
      <section class="sc-shelf" aria-labelledby="${hid}">
        <div class="sc-shelf__head">
          <h${lvl} class="sc-shelf__title" id="${hid}">${esc(heading)}</h${lvl}>
          ${href ? `<a class="sc-shelf__all" href="${esc(href)}">${esc(this.getAttribute('link-label') || 'See all')}${icon('chevron-right', { cls: 'icon--sm' })}</a>` : ''}
          <span class="sc-shelf__nav" hidden>
            <button type="button" class="btn btn--outline btn--icon btn--sm" data-shelf-dir="-1" aria-label="Scroll ${esc(heading)} back">${icon('chevron-left')}</button>
            <button type="button" class="btn btn--outline btn--icon btn--sm" data-shelf-dir="1" aria-label="Scroll ${esc(heading)} forward">${icon('chevron-right')}</button>
          </span>
        </div>
        <ul class="sc-shelf__track" role="list" aria-label="${esc(this.getAttribute('label') || heading)}"></ul>
      </section>`;
    const track = this.querySelector('.sc-shelf__track');
    const showValue = this.getAttribute('show-value') || 'all';
    const base = this.getAttribute('base');
    for (const it of items) {
      const li = document.createElement('li');
      li.className = 'sc-shelf__item';
      const t = document.createElement('sc-card-tile');
      t.setAttribute('show-value', showValue);
      if (base != null) t.setAttribute('base', base);
      if (this.hrefFor) t.setAttribute('href', this.hrefFor(it));
      t.item = it;
      li.append(t);
      track.append(li);
    }
    track.addEventListener('scroll', () => this._syncButtons(), { passive: true });
    scrollEdges(track); // fade the edge that has more tiles
    requestAnimationFrame(() => this._syncButtons());
    if (!this._ro && typeof ResizeObserver === 'function') {
      this._ro = new ResizeObserver(() => this._syncButtons());
    }
    if (this._ro) { this._ro.disconnect(); this._ro.observe(track); }
  }

  disconnected() { if (this._ro) this._ro.disconnect(); }
}

define('sc-shelf', ScShelf);
