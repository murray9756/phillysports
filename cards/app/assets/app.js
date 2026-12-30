// Trading Cards section: entry. Plain ES modules, hash routing, addresses relative to /cards/.
//   #/            gallery (state in the query: q, sort, dir, facets)
//   #/c/<id>      item detail (carries the gallery query for prev/next)
//   #/stats       stats
//   #/about       about (about.md)
//   #/review      moderators: cards that wait, reports (admins only)
// Data: /api/cards (collection) and /api/cards/<id> (individual cards).
import '../ui/components/index.js';
import { createRouter } from '../ui/lib/router.js';
import { esc, html } from '../ui/lib/dom.js';
import { SECTION } from './lib/section.js';
import { siteOptions, checkIndex, docTitle, updatedText, isOfferedView, OFFERED_HREF } from './lib/model.js';
import { createGallery } from './views/gallery.js';
import { renderItem, renderNotFound } from './views/item.js';
import { renderStats } from './views/stats.js';
import { renderAbout } from './views/about.js';
import { renderReview } from './views/review.js';
import { currentMember } from '../ui/lib/member.js';

const root = document.getElementById('view');
const footer = document.getElementById('cards-note');
const nav = document.querySelector('.cc-nav__links');

const ROUTES = [
  { path: '/', name: 'gallery' },
  { path: '/c/:id', name: 'item' },
  { path: '/stats', name: 'stats' },
  { path: '/about', name: 'about' },
  { path: '/review', name: 'review' },
  { path: '*', name: 'notfound' },
];

let refreshing = null; // one at a time, shared by everybody who waits for it
const app = {
  index: null,
  opts: null,
  itemCache: new Map(),
  gallery: null,
  router: null,
  stale: false, // a card was changed: the list and its totals are loaded again before they are shown next
  toTop,
  title(part) { document.title = docTitle(SECTION.name, part); },
  /** Load the list again (a card was added or changed elsewhere). */
  refresh() {
    refreshing ||= fetchIndex().then((index) => {
      useIndex(index);
      this.stale = false;
      if (this.gallery) { this.gallery.detach(); this.gallery = null; } // it is built from the list
    }).finally(() => { refreshing = null; });
    return refreshing;
  },
  async loadItem(id) {
    if (this.itemCache.has(id)) return this.itemCache.get(id);
    const p = fetchJson(`/api/cards/${encodeURIComponent(id)}`).catch((e) => { this.itemCache.delete(id); throw e; });
    this.itemCache.set(id, p);
    return p;
  },
};

async function fetchJson(url) {
  const res = await fetch(url, { cache: 'no-cache' });
  if (!res.ok) { const e = new Error(`${url}: HTTP ${res.status}`); e.status = res.status; throw e; }
  return res.json();
}

/** The signed-in member's own cards with their review state; none for a visitor. */
async function fetchOwn() {
  const own = [];
  if (!await currentMember()) return own;
  try {
    for (let next = 1; next;) {
      const part = await fetchJson(`/api/cards?mine=1${next > 1 ? `&page=${next}` : ''}`);
      own.push(...(part.items || []));
      next = part.page && part.page.next > next ? part.page.next : null;
    }
  } catch { /* the list works without them */ }
  return own;
}

/**
 * The whole list. It comes in parts; totals are in the first one. index.own = the member's own cards that are not public:
 * they show under "My Cards" only and count in no total.
 */
async function fetchIndex() {
  const [first, own] = await Promise.all([fetchJson('/api/cards'), fetchOwn()]);
  const index = checkIndex(first);
  const seen = new Set(index.items.map((e) => e.id));
  for (let next = index.page && index.page.next; next;) {
    const part = checkIndex(await fetchJson(`/api/cards?page=${next}`));
    // a card added meanwhile moves the parts by one: never show a card twice
    for (const e of part.items) if (!seen.has(e.id)) { seen.add(e.id); index.items.push(e); }
    next = part.page && part.page.next > next ? part.page.next : null;
  }
  const rows = new Map(index.items.map((e) => [e.id, e]));
  index.own = own.filter((e) => !rows.has(e.id));
  for (const e of own) if (rows.has(e.id)) Object.assign(rows.get(e.id), { rs: e.rs });
  return index;
}

function useIndex(index) {
  app.index = index;
  app.opts = siteOptions(index);
  applySiteChrome();
}

function showLoading() {
  root.innerHTML = `<section class="container section" aria-busy="true" aria-label="Loading">
    <div class="skeleton site-skel-title"></div>
    <div class="tile-grid">${'<sc-card-tile></sc-card-tile>'.repeat(12)}</div>
  </section>`;
}

function showLoadError(err) {
  app.title('Unavailable');
  root.innerHTML = String(html`<section class="container section">
    <sc-empty icon="error" heading="The collection could not be loaded" message="${navigator.onLine === false ? 'You appear to be offline.' : 'Please try again in a moment.'}">
      <button type="button" class="btn btn--primary" data-retry>Try again</button>
    </sc-empty>
    <p class="text-xs faint site-error-detail">${err && err.message ? err.message : ''}</p>
  </section>`);
  root.querySelector('[data-retry]').addEventListener('click', boot, { once: true });
}

function applySiteChrome() {
  const o = app.opts;
  const bits = [esc(o.title), esc(updatedText(app.index))];
  if (o.showValues !== 'none') bits.push('Values are estimates from recent sales, not appraisals');
  if (app.index.page && app.index.page.capped) bits.push(`Showing the ${app.index.items.length.toLocaleString('en-US')} newest entries`);
  footer.innerHTML = bits.filter(Boolean).join(' · ');
}

/** Mark the current entry of the section menu (a card page belongs to the gallery). */
function markNav(name, q) {
  const here = name === 'gallery' && isOfferedView(q) ? OFFERED_HREF : { gallery: '#/', item: '#/', stats: '#/stats', about: '#/about', review: '#/review' }[name];
  for (const a of nav.querySelectorAll('a')) {
    if (a.getAttribute('href') === here) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current');
  }
}

/** New view: go to its top. The site header above is not scrolled back into view if the visitor had passed it. */
function toTop() {
  const top = root.parentElement.getBoundingClientRect().top + window.scrollY;
  window.scrollTo(0, Math.min(window.scrollY, top));
}

let viewToken = 0;
async function route(loc, prev) {
  const token = ++viewToken;
  const isCurrent = () => token === viewToken;
  if (loc.name !== 'gallery' && app.gallery) app.gallery.detach();
  const samePage = prev && prev.path === loc.path;
  markNav(loc.name, loc.search);
  if (app.stale && loc.name !== 'about') {
    await app.refresh().catch(() => {}); // the older list is still usable, and the next page tries again
    if (!isCurrent()) return;
  }
  try {
    switch (loc.name) {
      case 'gallery':
        if (!app.gallery) app.gallery = createGallery(app);
        app.gallery.show(root, loc, { restoreScroll: !samePage });
        break;
      case 'item':
        await renderItem(app, root, loc, isCurrent);
        if (!samePage && isCurrent()) toTop();
        break;
      case 'stats':
        renderStats(app, root);
        toTop();
        break;
      case 'about':
        await renderAbout(app, root, isCurrent);
        toTop();
        break;
      case 'review':
        await renderReview(app, root, loc, isCurrent);
        if (!samePage) toTop();
        break;
      default:
        renderNotFound(app, root);
        toTop();
    }
  } catch (err) {
    if (!isCurrent()) return;
    app.title('Error');
    root.innerHTML = String(html`<section class="container section"><sc-empty icon="error" heading="Something went wrong" message="${err && err.message ? err.message : 'Unknown error'}"><a class="btn btn--primary" href="#/">Back to the gallery</a></sc-empty></section>`);
  }
}

async function boot() {
  showLoading();
  try {
    useIndex(await fetchIndex());
  } catch (err) {
    showLoadError(err);
    return;
  }
  if (app.router) { app.router.start(); return; }
  app.router = createRouter({ routes: ROUTES, onChange: (loc, prev) => { route(loc, prev); } });
  app.router.start();
}

// menu entry for moderators; the page itself is refused to others by the server
currentMember().then((member) => {
  if (!member || !member.isAdmin) return;
  nav.insertAdjacentHTML('beforeend', '<li><a href="#/review">Review</a></li>');
  if (app.router && app.router.current) markNav(app.router.current.name, app.router.current.search);
});

boot();
