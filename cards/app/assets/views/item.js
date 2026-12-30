// Item detail view (#/c/<id>?<gallery query>): viewer (flip / zoom / card-holder), title and badges
// (grade, grading status, price trend, popularity), VALUE headline + the sources behind it, sales graph
// (+ value history sparkline), popularity, grading advice panel, grader/cert block, attribute table,
// sales used for the value, notes, and prev/next within the gallery's filtered list (also the ← / → keys).
// Records valued before the expanded valuation (only `comps`) and site.showValues "total"/"none"
// (no valuation; grading status still shown) degrade section by section (model.cardSections).
import { html, icon, keyInSection, scrollEdges } from '../../ui/lib/dom.js';
import { date, titleCase, number } from '../../ui/lib/format.js';
import { cash } from '../../ui/lib/valuation.js';
import { toast } from '../../ui/components/sc-toast.js';
import { isShown, reviewInfo } from '../../ui/lib/review.js';
import {
  attributeRows, itemFlags, gradingInfo, cardSections, itemNeighbours, itemHref, galleryHref, itemCrumbs,
} from '../lib/model.js';

let keyNav = null; // {prev, next, el} of the item view on screen

function onKey(e) {
  if (!keyNav || !keyNav.el.isConnected) { keyNav = null; return; }
  if (e.defaultPrevented || e.ctrlKey || e.metaKey || e.altKey || e.shiftKey) return;
  if (!keyInSection(e)) return;
  if (document.querySelector('dialog[open]')) return;
  const viewer = keyNav.el.querySelector('sc-card-viewer');
  if (viewer && viewer.zoomed) return;
  const target = e.key === 'ArrowLeft' ? keyNav.prev : e.key === 'ArrowRight' ? keyNav.next : null;
  if (!target) return;
  e.preventDefault();
  location.hash = target;
}
let keysInstalled = false;

/** navigator.share on touch devices (needs a secure context). */
function canNativeShare() {
  return typeof navigator !== 'undefined' && typeof navigator.share === 'function'
    && typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches;
}

/** execCommand('copy') fallback for http pages (no async clipboard); iOS needs a ranged selection. */
function legacyCopy(text) {
  const ta = document.createElement('textarea');
  ta.value = text;
  ta.setAttribute('readonly', '');
  ta.style.cssText = 'position:fixed;top:0;left:0;width:1px;height:1px;opacity:0;font-size:16px;';
  document.body.append(ta);
  let ok = false;
  try {
    ta.focus({ preventScroll: true });
    ta.select();
    ta.setSelectionRange(0, text.length);
    ok = document.execCommand('copy');
  } catch { ok = false; }
  ta.remove();
  return ok;
}

function navLink(href, dir, label) {
  const ic = icon(dir === 'prev' ? 'chevron-left' : 'chevron-right');
  const text = dir === 'prev' ? 'Previous' : 'Next';
  if (!href) return html`<button type="button" class="btn btn--outline btn--sm" disabled>${dir === 'prev' ? ic : ''}${text}${dir === 'next' ? ic : ''}</button>`;
  return html`<a class="btn btn--outline btn--sm" href="${href}" rel="${dir}" title="${label}" aria-keyshortcuts="${dir === 'prev' ? 'ArrowLeft' : 'ArrowRight'}">${dir === 'prev' ? ic : ''}${text}${dir === 'next' ? ic : ''}</a>`;
}

/** VALUE headline + sources (sc-source-list), then the sales graph and value history. */
function valueBlock(v, sec) {
  if (!v) return '';
  const c = v.current;
  const hasMid = c && typeof c.mid === 'number';
  const valuePanel = html`<section class="panel site-value" aria-labelledby="value-h">
    <h2 id="value-h" class="visually-hidden">Estimated value</h2>
    <sc-source-list label="Value" currency="${v.currency}" empty-text="Not yet valued"></sc-source-list>
    ${hasMid && !sec.sources && typeof c.low === 'number' && typeof c.high === 'number' && c.low !== c.high ? html`<div class="site-gap-sm"><sc-value variant="bar" low="${c.low ?? ''}" mid="${c.mid}" high="${c.high ?? ''}" currency="${v.currency}"></sc-value></div>` : ''}
    ${v.gradeBasis && hasMid ? html`<p class="text-xs muted site-value__basis">Valued as ${v.gradeBasis}.</p>` : ''}
  </section>`;
  const history = v.points.length > 1
    ? html`<div class="cluster cluster--between site-gap"><h3 class="panel__title">Value history</h3><sc-sparkline width="180" height="44" format="money" currency="${v.currency}" show-value label="Estimated value history"></sc-sparkline></div>`
    : '';
  const sales = sec.sales
    ? html`<section class="panel site-sales" aria-labelledby="sales-h">
      <div class="cluster cluster--between"><h2 id="sales-h" class="panel__title">Sales over time</h2>${sec.trend ? html`<sc-trend-badge data-trend show-basis></sc-trend-badge>` : ''}</div>
      <sc-sales-chart label="${v.salesFromComps ? 'Comparable sales' : 'Individual sales'}" currency="${v.currency}"></sc-sales-chart>
      ${history}
    </section>`
    : (history ? html`<section class="panel">${history}</section>` : '');
  return html`${valuePanel}${sales}`;
}

/** Table of the sales the headline was computed from (older records: the comparable sales). */
function compsBlock(v) {
  if (!v || !v.comps.length) return '';
  return html`<section class="panel"><h2 class="panel__title">${v.expanded ? 'Sales used for the value' : 'Comparable sales'}</h2>
      <div class="table-wrap"><table class="table table--compact"><caption class="visually-hidden">Comparable sales used for the estimate</caption>
        <thead><tr><th scope="col">Sale</th><th scope="col" class="num">Price</th><th scope="col">Date</th><th scope="col">Venue</th></tr></thead>
        <tbody>${v.comps.map((x) => html`<tr>
          <td>${x.url ? html`<a href="${x.url}" rel="noopener noreferrer nofollow" target="_blank">${x.title}${icon('external', { cls: 'icon--sm' })}</a>` : x.title}${x.kind && x.kind !== 'sold' ? html` <span class="pill pill--plain">${titleCase(x.kind)}</span>` : ''}</td>
          <td class="num money">${cash(x.price, x.currency)}</td>
          <td class="num">${x.date ? date(x.date) : '—'}</td>
          <td>${x.venue || '—'}</td></tr>`)}</tbody>
      </table></div></section>`;
}

function gradingBlock(g) {
  if (!g) return '';
  return html`<div class="panel">
    <h2 class="panel__title">Grading</h2>
    <dl class="attrs">
      <dt>Grader</dt><dd>${g.company || '—'}</dd>
      ${g.gradeText ? html`<dt>Grade</dt><dd class="num">${g.gradeText}${g.label ? ` (${g.label})` : ''}${g.qualifier ? ` ${g.qualifier}` : ''}</dd>` : ''}
      ${g.subgrades.map((s) => html`<dt>${s.label}</dt><dd class="num">${s.value}</dd>`)}
      ${g.autoGrade ? html`<dt>Autograph grade</dt><dd class="num">${g.autoGrade}</dd>` : ''}
      ${g.cert ? html`<dt>Cert #</dt><dd class="num">${g.verifyUrl ? html`<a href="${g.verifyUrl}" rel="noopener noreferrer nofollow" target="_blank">${g.cert} ${icon('external', { cls: 'icon--sm' })}<span class="visually-hidden">(verify with ${g.company || 'the grader'})</span></a>` : g.cert}</dd>` : ''}
    </dl>
    ${g.verifyUrl ? html`<p class="text-xs muted site-note">The cert link opens the grader's own verification page.</p>` : ''}
  </div>`;
}

/** The one not-found view: unknown card ids, malformed addresses and unknown pages. */
export function renderNotFound(app, root, q = '') {
  app.title('Card not found');
  root.innerHTML = String(html`<section class="container section"><sc-empty icon="search" heading="Card not found" message="This card is not in the collection (it may have been removed).">
      <a class="btn btn--primary" href="${galleryHref(q)}">Back to the gallery</a></sc-empty></section>`);
}

/** For the owner: is the card public, and why not. */
function reviewNote(review) {
  const info = review && reviewInfo(review.state);
  if (!info) return '';
  return html`<p class="cluster"><span class="${info.cls}">${info.label}</span></p>
    <p class="text-sm">${info.text}</p>
    ${review.reason ? html`<p class="text-sm"><strong>Reason:</strong> ${review.reason}</p>` : ''}`;
}

export async function renderItem(app, root, loc, isCurrent) {
  const id = loc.params.id;
  const q = loc.search || '';
  const find = () => [...(app.index.items || []), ...(app.index.own || [])].find((e) => e.id === id);
  let entry = find();

  // Show loading skeleton while we try to load the item
  app.title(entry ? entry.t : 'Loading...');
  if (!root.querySelector('.site-item')) {
    root.innerHTML = '<section class="container section site-item" aria-busy="true"><div class="split"><div class="skeleton site-skel-card"></div><div class="stack"><div class="skeleton site-skel-line"></div><div class="skeleton site-skel-block"></div></div></div></section>';
  }
  let item;
  try {
    item = await app.loadItem(id);
  } catch (err) {
    if (!isCurrent()) return;
    // Card doesn't exist in API (or the address is malformed) - show not found
    if (err.status === 404 || err.status === 400) { renderNotFound(app, root, q); return; }
    root.innerHTML = String(html`<section class="container section"><sc-empty icon="error" heading="This card could not be loaded" message="${err.message}">
      <a class="btn btn--primary" href="${galleryHref(q)}">Back to the gallery</a></sc-empty></section>`);
    return;
  }
  if (!isCurrent()) return;

  if (!entry) {
    // a card that was just added: the list on this page is older
    await app.refresh().catch(() => {}); // the card can be shown without it
    if (!isCurrent()) return;
    // still not listed (more cards than a list holds): an entry from the full item data
    entry = find() || { id: item.id, t: item.title, sport: item.attributes?.sport };
  }
  app.title(entry.t);

  const locked = item.review?.state === 'hidden'; // by a moderator: its owner can only delete it
  const nb = itemNeighbours(app.index, id, q);
  const navQ = nb.inFilter ? q : '';
  const prev = nb.prev ? itemHref(nb.prev.id, navQ) : null;
  const next = nb.next ? itemHref(nb.next.id, navQ) : null;
  const a = item.attributes || {};
  const g = gradingInfo(item);
  const { value: v, advice, sections: sec } = cardSections(item, app.index);
  const flags = itemFlags(item);
  const rows = attributeRows(item);
  const tags = (item.tags || []).filter(Boolean);
  const im = item.images || {};
  const hasHolder = Boolean((im.front && im.front.renditions && im.front.renditions.holder) || (im.back && im.back.renditions && im.back.renditions.holder));
  const shareUrl = new URL(`c/${encodeURIComponent(id)}/`, document.baseURI).href;

  const crumbs = itemCrumbs(entry).map((c, i) => (i === 0 ? { ...c, href: galleryHref(q) } : c));
  root.innerHTML = String(html`<article class="container section site-item" aria-labelledby="item-h">
    <nav class="site-crumbs" aria-label="Breadcrumb"><ol>${crumbs.map((c) => html`<li>${c.href ? html`<a href="${c.href}">${c.label}</a>` : html`<span aria-current="page">${c.label}</span>`}</li>`)}</ol></nav>
    <nav class="cluster cluster--between site-item__nav" aria-label="Card navigation">
      <a class="btn btn--ghost btn--sm" href="${galleryHref(q)}">${icon('grid')}Back to gallery</a>
      <div class="cluster">
        ${nb.count > 1 && nb.position ? html`<span class="text-xs muted num">${number(nb.position)} of ${number(nb.count)}</span>` : ''}
        ${navLink(prev, 'prev', nb.prev ? nb.prev.t : '')}
        ${navLink(next, 'next', nb.next ? nb.next.t : '')}
      </div>
    </nav>
    <div class="split split--sticky">
      <div><sc-card-viewer global-keys label="${item.title}"></sc-card-viewer>
        <p class="text-xs faint site-item__hint"><span class="site-hint-mouse">Press F to flip · click or press Z to zoom${hasHolder ? ' · H switches card / holder' : ''}</span><span class="site-hint-touch">Tap the card to flip · pinch or use Zoom to look closer, drag to pan</span></p>
        ${locked ? '' : html`<sc-image-upload card-id="${id}" owner-id="${item.ownerId || ''}" has-images="${Boolean(im.front) ? 'true' : 'false'}"></sc-image-upload>`}</div>
      <div class="stack">
        <header class="stack stack--sm">
          <h1 id="item-h" class="site-item__title">${item.title}</h1>
          ${item.subtitle ? html`<p class="muted">${item.subtitle}</p>` : ''}
          <div class="cluster">
            <sc-grade-badge size="lg" company="${g ? g.company : ''}" grade="${g && g.grade != null ? g.grade : ''}" label="${g ? g.label : ''}" qualifier="${g ? g.qualifier : ''}" estimate="${!g && a.condition && a.condition.estimate ? a.condition.estimate : ''}"></sc-grade-badge>
            ${advice ? html`<sc-grading-status status="${advice.status}" decided-by="${advice.decidedBy || ''}"></sc-grading-status>` : ''}
            ${sec.trend ? html`<sc-trend-badge data-trend></sc-trend-badge>` : ''}
            ${sec.popularity ? html`<sc-popularity variant="badge"></sc-popularity>` : ''}
            ${flags.map((f) => html`<span class="flag flag--${f.key}">${f.label}</span>`)}
          </div>
          ${tags.length ? html`<div class="chips" aria-label="Tags">${tags.map((t) => html`<a class="chip" href="${galleryHref(`q=${encodeURIComponent(t)}`, true)}">${t}</a>`)}</div>` : ''}
        </header>
        ${item.review ? html`<section class="panel" data-review="${item.review.state}" aria-label="Review">${reviewNote(item.review)}</section>` : ''}
        <sc-listing card-id="${id}" owner-id="${locked ? '' : item.ownerId || ''}"></sc-listing>
        ${item.listing && item.listing.status === 'sold' ? '' : html`<sc-contact-owner owner-id="${item.ownerId || ''}" card-title="${item.title}" card-url="${shareUrl}"></sc-contact-owner>`}
        <sc-manage-card card-id="${id}" owner-id="${item.ownerId || ''}" ${locked ? 'locked' : ''}></sc-manage-card>
        ${valueBlock(v, sec)}
        ${app.opts.priceContext && item.type === 'card' && isShown(item.review) ? html`<sc-price-context card-id="${id}"></sc-price-context>` : ''}
        ${sec.popularity ? html`<section class="panel" aria-labelledby="pop-h"><h2 id="pop-h" class="panel__title">Popularity</h2><sc-popularity label="Popularity"></sc-popularity></section>` : ''}
        ${advice && advice.status !== 'graded' ? html`<div class="panel site-grading" data-status="${advice.status}"><sc-grading-panel heading="Grading" heading-level="2" currency="${v ? v.currency : (app.index.site && app.index.site.currency) || 'USD'}"></sc-grading-panel></div>` : ''}
        ${gradingBlock(g)}
        ${rows.length ? html`<div class="panel"><h2 class="panel__title">Details</h2><dl class="attrs">${rows.map((r) => html`<dt>${r.label}</dt><dd>${r.value}</dd>`)}</dl></div>` : ''}
        ${compsBlock(v)}
        ${item.publicNotes ? html`<div class="panel"><h2 class="panel__title">Notes</h2><p>${item.publicNotes}</p></div>` : ''}
        <div class="cluster">
          ${isShown(item.review) ? html`<button type="button" class="btn btn--outline btn--sm" data-share>${icon('external')}${canNativeShare() ? 'Share' : 'Copy share link'}</button>` : ''}
          <span class="text-xs faint">Added ${date(item.added)}</span>
        </div>
        <sc-report-card card-id="${id}" owner-id="${item.ownerId || ''}"></sc-report-card>
        ${isShown(item.review) ? html`<sc-moderate-card card-id="${id}" actions="hide"></sc-moderate-card>` : ''}
      </div>
    </div>
  </article>`);

  for (const w of root.querySelectorAll('.table-wrap')) scrollEdges(w); // fade the edge of a table that scrolls sideways
  const viewer = root.querySelector('sc-card-viewer');
  viewer.item = item;

  // Handle image upload completion - refresh the viewer
  const uploader = root.querySelector('sc-image-upload');
  if (uploader) {
    uploader.images = im;
    uploader.addEventListener('sc-upload-complete', async (e) => {
      // Clear cache and reload item to get updated image paths
      try {
        app.itemCache.delete(id);
        const updated = await app.loadItem(id);
        viewer.item = updated;
        uploader.hasImages = Boolean(updated.images && updated.images.front);
        // the tile of this card, too
        const r = updated.images && updated.images.front && updated.images.front.renditions;
        const row = find();
        const note = root.querySelector('[data-review]');
        if (note && updated.review) { note.dataset.review = updated.review.state; note.innerHTML = String(reviewNote(updated.review)); }
        if (row && updated.review) row.rs = updated.review.state;
        const waits = String(updated.review && updated.review.state).startsWith('edit-'); // the tile keeps the approved photo
        if (r && row && !waits) Object.assign(row, { img: r.sm, w: r.w || row.w, h: r.h || row.h });
        app.gallery = null; // built again with the new photo
        if (e.detail.removed) toast('Photo removed', { kind: 'success', timeout: 3000 });
        if (e.detail.complete) toast('Photos uploaded', { kind: 'success', timeout: 3000 });
      } catch (err) {
        console.error('Failed to refresh after upload:', err);
      }
    });
  }
  const listing = root.querySelector('sc-listing');
  listing.listing = item.listing;
  listing.addEventListener('sc-listing-change', (e) => {
    const { status, askingPriceCents, openToOffers } = e.detail.listing;
    app.itemCache.delete(id);
    const row = find();
    if (row) Object.assign(row, { ls: status, ask: askingPriceCents, oto: openToOffers });
    app.index = { ...app.index }; // a new object: the filters are worked out once per list
    app.gallery = null;
    app.stale = true; // the totals leave sold cards out
    toast('Listing saved', { kind: 'success', timeout: 3000 });
  });
  const manage = root.querySelector('sc-manage-card');
  manage.item = item;
  manage.typeDef = (app.index.types || {})[item.type];
  manage.addEventListener('sc-card-saved', async () => {
    app.itemCache.delete(id);
    app.stale = true;
    await app.refresh().catch(() => {});
    toast('Details saved', { kind: 'success', timeout: 3000 });
    if (isCurrent()) await renderItem(app, root, loc, isCurrent);
  });
  manage.addEventListener('sc-card-deleted', () => {
    app.itemCache.delete(id);
    app.stale = true;
    toast('Card deleted', { kind: 'success', timeout: 3000 });
    if (isCurrent()) location.hash = galleryHref(q);
  });
  root.querySelector('sc-moderate-card')?.addEventListener('sc-decided', () => {
    app.itemCache.delete(id);
    app.stale = true;
    toast('Card hidden', { kind: 'success', timeout: 3000 });
    if (isCurrent()) location.hash = '#/review?kind=hidden';
  });
  const spark = root.querySelector('sc-sparkline');
  if (spark && v) spark.points = v.points;
  if (v) {
    const c = v.current || {};
    const cur = { ...c, currency: v.currency, sources: v.sources, sales: v.sales };
    const list = root.querySelector('sc-source-list');
    if (list) list.valuation = cur;
    const chart = root.querySelector('sc-sales-chart');
    if (chart) chart.valuation = cur;
    for (const t of root.querySelectorAll('sc-trend-badge[data-trend]')) t.trend = v.trend;
    for (const p of root.querySelectorAll('sc-popularity')) p.popularity = v.popularity;
  }
  const gp = root.querySelector('sc-grading-panel');
  if (gp) gp.advice = advice;
  root.querySelector('[data-share]')?.addEventListener('click', async () => {
    try {
      // phones: the system share sheet (Messages, Mail, Copy ...); also the fallback when the async
      // clipboard is missing (it needs https, like navigator.share)
      if (canNativeShare() || (typeof navigator.share === 'function' && !(navigator.clipboard && navigator.clipboard.writeText))) {
        await navigator.share({ title: item.title, url: shareUrl });
        return;
      }
      if (navigator.clipboard && navigator.clipboard.writeText) await navigator.clipboard.writeText(shareUrl);
      else if (!legacyCopy(shareUrl)) throw new Error('copy unavailable');
      toast('Link copied', { kind: 'success', timeout: 2500 });
    } catch (err) {
      if (err && err.name === 'AbortError') return; // share sheet dismissed
      if (legacyCopy(shareUrl)) { toast('Link copied', { kind: 'success', timeout: 2500 }); return; }
      toast(shareUrl, { title: 'Share link', timeout: 0 });
    }
  });

  keyNav = { prev, next, el: root.querySelector('.site-item') };
  if (!keysInstalled) { document.addEventListener('keydown', onKey); keysInstalled = true; }
}
