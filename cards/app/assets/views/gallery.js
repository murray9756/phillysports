// Gallery view (#/): storefront-style listing page.
//   sport row (icons, one tap filters to a sport)  ·  home only: hero strip + "Most valuable" / "Recently added"
//   shelves  ·  breadcrumb + heading + count  ·  left filter sidebar (bottom sheet on phones) + results bar
//   (search, sort, Filters button) + active-filter chips + tile grid with chunked rendering.
// All state lives in the hash query; this view only reads it back. The view element is kept between routes so
// going back from a card restores the list and scroll position.
import { SECTION } from '../lib/section.js';
import { html, icon, on, lockScroll, unlockScroll } from '../../ui/lib/dom.js';
import { number, money } from '../../ui/lib/format.js';
import {
  PAGE_SIZE, sidebarFacets, sortOptions, facetLabels, galleryModel, activeChips, removeChip, applyFacetChange,
  activeFilterCount, bucketLabel, siteGet, serializeState, itemHref, siteOptions, narrowOptions,
  isCardType, presentTypes, selectSport, listingHeading, isOwnView, phillyOnly, everything, showHome, heroModel, galleryHref, selectionValue, valueSelection, NOT_VALUED, NOT_VALUED_LABEL,
} from '../lib/model.js';
import { copies, valueBucket } from '../../ui/lib/filter.js';

const FACET_FORMAT = { year: 'year', grade: 'grade', ask: 'money' };
const SHEET_LOCK = 'site-filter-sheet'; // scroll-lock owner while the mobile filter sheet is open
const WIDE = typeof matchMedia === 'function' ? matchMedia('(min-width: 960px)') : null; // side panel, not a sheet

/** The headline "Total collection value" block (sum of the card valuations; site.showValues all/total). */
function valueHtml(v) {
  return html`<div class="site-hero__value" role="group" aria-labelledby="hero-value-l">
    <p class="site-hero__value-label" id="hero-value-l">${v.label}</p>
    <p class="site-hero__value-amount num">${v.amount}</p>
    ${v.range ? html`<p class="site-hero__value-range num">${v.range}</p>` : ''}
    <p class="site-hero__value-meta">${v.coverage}${v.asOfText ? html`<span aria-hidden="true"> · </span>${v.asOfText}` : ''}</p>
    ${v.scope ? html`<p class="site-hero__value-scope">${v.scope}</p>` : ''}
  </div>`;
}

function heroHtml(hero) {
  const stat = (s) => {
    const text = s.format === 'money' ? money(s.value, s.currency, { compact: s.value >= 100000 }) : number(s.value);
    return html`<div class="site-hero__stat"><dt>${s.label}</dt><dd class="num">${text}</dd></div>`;
  };
  return html`<section class="site-hero" aria-labelledby="hero-h">
    <div class="container site-hero__inner">
      <div class="site-hero__copy">
        ${SECTION.owner ? html`<p class="eyebrow site-hero__eyebrow">${SECTION.owner}</p>` : ''}
        <h1 id="hero-h" class="site-hero__title">${hero.title}</h1>
        <p class="site-hero__lede">${hero.lede}</p>
      </div>
      ${hero.count ? html`<div class="site-hero__figures">
        ${hero.value ? valueHtml(hero.value) : ''}
        <dl class="site-hero__stats">${hero.stats.map(stat)}</dl>
      </div>` : ''}
    </div>
  </section>`;
}

export function createGallery(app) {
  const index = app.index;
  const opts = siteOptions(index);
  const items = index.items || [];
  const noun = presentTypes(index).every(isCardType) ? ['card', 'cards'] : ['item', 'items'];
  const plural = (n) => `${number(n)} ${n === 1 ? noun[0] : noun[1]}`;
  const sidebar = sidebarFacets(index);
  const hero = heroModel(index);

  let el = null;
  let refs = null;
  let facetEls = {};
  let model = null;
  let lastQs = null;
  let rendered = 0;
  let savedScroll = 0;
  let io = null;
  let currentUser = null;

  async function checkAuth() {
    try {
      const res = await fetch('/api/auth/me', { credentials: 'include' });
      if (res.ok) {
        const data = await res.json();
        currentUser = data.user;
        if (refs && currentUser) {
          if (refs.myCollection) {
            refs.myCollection.hidden = false;
            updateMyCollectionButton();
          }
          if (refs.addItem) {
            refs.addItem.hidden = false;
          }
        }
      }
    } catch (e) {
      // Auth check failed, leave buttons hidden
    }
  }

  function updateMyCollectionButton() {
    if (!refs || !refs.myCollection || !currentUser) return;
    const isActive = (model?.state?.sel?.owner || []).includes(currentUser.username);
    refs.myCollection.setAttribute('aria-pressed', String(isActive));
    refs.myCollection.classList.toggle('btn--primary', isActive);
    refs.myCollection.classList.toggle('btn--outline', !isActive);
  }

  // ---------------------------------------------------------------- empty collection (the first live state)
  function emptyCollection(root) {
    app.title(null);
    root.innerHTML = String(html`<div class="site-gallery">
      <div class="site-sportbar"><div class="container"><sc-sport-nav label="Browse by sport" total="0"></sc-sport-nav></div></div>
      ${heroHtml(hero)}
      <section class="container section">
        <sc-empty icon="cards" heading="The first cards are on their way" message="The collection is being photographed and catalogued right now. Each sport above fills in as cards are added.">
          <a class="btn btn--primary" href="#/about">About the collection</a>
        </sc-empty>
      </section>
    </div>`);
  }

  // ---------------------------------------------------------------- build once
  function build() {
    el = document.createElement('div');
    el.className = 'site-gallery';
    el.innerHTML = String(html`<div class="site-sportbar"><div class="container"><sc-sport-nav label="Browse by sport" total="${items.length}"></sc-sport-nav></div></div>
    <div data-home>
      ${heroHtml(hero)}
      <div class="container site-shelves">
        ${opts.valuesShown && hero.top.length ? html`<sc-shelf data-shelf="top" heading="Most valuable" href="${galleryHref('', true)}" link-label="See all by value" show-value="all"></sc-shelf>` : ''}
        ${hero.recent.length ? html`<sc-shelf data-shelf="recent" heading="Recently added" href="${galleryHref('sort=addedAt', true)}" link-label="See all new" show-value="${opts.valuesShown ? 'all' : 'none'}"></sc-shelf>` : ''}
      </div>
    </div>
    <section class="container section site-listing" data-listing>
      <nav class="site-crumbs" aria-label="Breadcrumb" data-crumbs></nav>
      <div class="site-listing__head">
        <div data-heading></div>
        <p class="muted num site-listing__count" data-count aria-live="polite"></p>
        <p class="num site-listing__value" data-selvalue hidden></p>
      </div>
      <div class="with-drawer">
        <aside class="filter-drawer" id="site-filters" aria-label="Filters">
          <div class="filter-drawer__head">
            <strong>Filter</strong>
            <span class="cluster">
              <button type="button" class="btn btn--ghost btn--sm" data-clear>Clear all</button>
              <button type="button" class="btn btn--ghost btn--icon btn--sm filter-drawer__close" data-close aria-label="Close filters">${icon('close')}</button>
            </span>
          </div>
          <div data-facets></div>
          <div class="filter-drawer__close site-drawer-done"><button type="button" class="btn btn--primary btn--block" data-done></button></div>
        </aside>
        <div class="site-results">
          <div class="site-philly-toggle" data-phillytoggle>
            <button type="button" class="btn site-philly-btn site-philly-btn--active" data-phillyonly aria-pressed="true">
              <span class="site-philly-icon">🦅</span> Philly Sports
            </button>
            <button type="button" class="btn btn--outline site-philly-btn" data-phillyall aria-pressed="false">
              All Items
            </button>
          </div>
          <div class="toolbar site-resultsbar">
            <sc-search label="Search the collection" placeholder="Search players, teams, sets…"></sc-search>
            <sc-add-item data-additem hidden></sc-add-item>
            <button type="button" class="btn btn--outline site-mycollection" data-mycollection hidden aria-pressed="false">My Cards</button>
            <button type="button" class="btn btn--outline filter-drawer__open" aria-controls="site-filters" aria-expanded="false" data-open>
              ${icon('filter')}Filter <span class="badge-count" data-badge hidden></span>
            </button>
            <sc-sort label="Sort by"></sc-sort>
          </div>
          <div class="active-filters" data-chipsrow hidden>
            <span class="chips active-filters__list" role="group" data-chips aria-label="Active filters"></span>
            <button type="button" class="btn btn--ghost btn--sm site-clear" data-clear>Clear all</button>
          </div>
          <div class="tile-grid site-grid" data-grid></div>
          <div class="site-sentinel" data-sentinel aria-hidden="true"></div>
          <div class="cluster site-more" data-morewrap hidden><button type="button" class="btn btn--outline" data-more>Show more</button></div>
          <sc-empty icon="search" heading="No ${noun[1]} match" message="Try a different sport, search or filter." data-nomatch hidden>
            <button type="button" class="btn btn--primary" data-everything hidden>Look in all ${noun[1]}</button>
            <button type="button" class="btn btn--primary" data-clear>Clear filters</button>
          </sc-empty>
        </div>
      </div>
    </section>
    <div class="site-scrim" data-scrim hidden></div>`);

    refs = {
      sports: el.querySelector('sc-sport-nav'),
      home: el.querySelector('[data-home]'),
      listing: el.querySelector('[data-listing]'),
      crumbs: el.querySelector('[data-crumbs]'),
      heading: el.querySelector('[data-heading]'),
      count: el.querySelector('[data-count]'),
      selValue: el.querySelector('[data-selvalue]'),
      search: el.querySelector('sc-search'),
      sort: el.querySelector('sc-sort'),
      phillyToggle: el.querySelector('[data-phillytoggle]'),
      phillyOnly: el.querySelector('[data-phillyonly]'),
      phillyAll: el.querySelector('[data-phillyall]'),
      addItem: el.querySelector('[data-additem]'),
      myCollection: el.querySelector('[data-mycollection]'),
      open: el.querySelector('[data-open]'),
      badge: el.querySelector('[data-badge]'),
      chipsRow: el.querySelector('[data-chipsrow]'),
      chips: el.querySelector('[data-chips]'),
      drawer: el.querySelector('.filter-drawer'),
      facets: el.querySelector('[data-facets]'),
      done: el.querySelector('[data-done]'),
      grid: el.querySelector('[data-grid]'),
      sentinel: el.querySelector('[data-sentinel]'),
      more: el.querySelector('[data-more]'),
      moreWrap: el.querySelector('[data-morewrap]'),
      nomatch: el.querySelector('[data-nomatch]'),
      everything: el.querySelector('[data-everything]'),
      scrim: el.querySelector('[data-scrim]'),
    };
    refs.sort.options = sortOptions(index);
    refs.addItem.types = index.types;

    // shelves: tiles open the card with a query that makes prev/next follow the shelf's order
    const top = el.querySelector('sc-shelf[data-shelf="top"]');
    if (top) { top.hrefFor = (it) => itemHref(it.id, everything()); top.items = hero.top; }
    const recent = el.querySelector('sc-shelf[data-shelf="recent"]');
    if (recent) { recent.hrefFor = (it) => itemHref(it.id, everything('sort=addedAt')); recent.items = hero.recent; }
    // "See all" on a shelf: apply its sort and jump to the listing (the default sort would not change the hash)
    on(el, 'click', '.sc-shelf__all', (e, a) => {
      e.preventDefault();
      const q = (a.getAttribute('href') || '').split('?')[1] || '';
      const sort = new URLSearchParams(q).get('sort');
      push({ ...model.state, sel: { ...model.state.sel, philly: ['all'] }, sort: sort || 'value', dir: undefined }); // the shelves show the whole collection
      scrollToListing();
    });

    facetEls = {};
    for (const f of sidebar) {
      const fl = document.createElement('sc-facet-list');
      fl.setAttribute('key', f.key);
      fl.setAttribute('label', f.label);
      // value buckets are a plain option list; selecting them sets the value range
      fl.setAttribute('kind', f.key === 'value' ? 'value' : f.kind);
      if (FACET_FORMAT[f.key]) fl.setAttribute('format', FACET_FORMAT[f.key]);
      if (f.key === 'value') { fl.setAttribute('currency', opts.currency); fl.setAttribute('limit', '12'); }
      if (f.collapsed) fl.setAttribute('collapsed', '');
      const labels = f.key === 'value' ? null : facetLabels(f.key, index);
      if (labels) fl.labels = labels;
      refs.facets.append(fl);
      facetEls[f.key] = fl;
    }

    // events -> new URL state
    refs.sports.addEventListener('sc-sport-select', (e) => push(selectSport(model.state, e.detail.value)));
    refs.facets.addEventListener('sc-facet-change', (e) => push(applyFacetChange(model.state, e.detail)));
    refs.search.addEventListener('sc-search', (e) => { if (e.detail.value !== model.state.q) push({ ...model.state, q: e.detail.value }); });
    refs.sort.addEventListener('sc-sort-change', (e) => push({ ...model.state, sort: e.detail.key, dir: e.detail.dir }));
    on(refs.chips, 'click', 'button[data-chip]', (e, b) => {
      const chip = activeChips(model.state, index)[Number(b.dataset.chip)];
      if (chip) push(removeChip(model.state, chip));
    });
    on(el, 'click', '[data-clear]', () => push({ sel: model.state.sel.philly ? { philly: model.state.sel.philly } : {}, sort: model.state.sort, dir: model.state.dir }));
    refs.open.addEventListener('click', () => setDrawer(true));
    el.querySelector('[data-close]').addEventListener('click', () => setDrawer(false));
    refs.done.addEventListener('click', () => setDrawer(false));
    refs.scrim.addEventListener('click', () => setDrawer(false));
    refs.drawer.addEventListener('keydown', (e) => { if (e.key === 'Escape' && refs.drawer.classList.contains('is-open')) { e.stopPropagation(); setDrawer(false); } });
    refs.more.addEventListener('click', () => renderMore());
    // My Collection toggle: filter to current user's cards
    refs.myCollection.addEventListener('click', () => {
      if (!currentUser) return;
      const isActive = (model.state.sel.owner || []).includes(currentUser.username);
      if (isActive) {
        // Remove owner filter
        const sel = { ...model.state.sel };
        delete sel.owner;
        push({ ...model.state, sel });
      } else {
        // Add owner filter
        push({ ...model.state, sel: { ...model.state.sel, owner: [currentUser.username] } });
      }
    });
    // Philly Sports toggle: filter to Philly items only (default view)
    refs.phillyOnly.addEventListener('click', () => {
      const sel = { ...model.state.sel };
      sel.philly = ['yes'];
      push({ ...model.state, sel });
    });
    const showEverything = () => {
      // Show all items - set philly=all to signal "show everything"; it stays while other filters are changed
      const sel = { ...model.state.sel };
      sel.philly = ['all'];
      push({ ...model.state, sel });
    };
    refs.phillyAll.addEventListener('click', showEverything);
    refs.everything.addEventListener('click', showEverything);
    // rotating / resizing into the side-panel layout closes the sheet (its close buttons are hidden there)
    if (WIDE) {
      const onWide = () => { if (WIDE.matches) setDrawer(false); };
      if (WIDE.addEventListener) WIDE.addEventListener('change', onWide); else if (WIDE.addListener) WIDE.addListener(onWide);
    }
    // Check auth and show My Collection button
    checkAuth();
  }

  function scrollToListing() {
    if (!refs || !refs.listing.isConnected) return;
    requestAnimationFrame(() => {
      const reduce = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
      refs.listing.scrollIntoView({ block: 'start', behavior: reduce ? 'auto' : 'smooth' });
    });
  }

  function setDrawer(open) {
    if (!refs) return;
    const was = refs.drawer.classList.contains('is-open');
    refs.drawer.classList.toggle('is-open', open);
    refs.open.setAttribute('aria-expanded', String(open));
    refs.scrim.hidden = !open;
    document.documentElement.classList.toggle('site-sheet-open', open);
    // overflow:hidden (cards.css) does not stop touch scrolling of the page on iOS; pin the body too
    if (open && !(WIDE && WIDE.matches)) lockScroll(SHEET_LOCK); else unlockScroll(SHEET_LOCK);
    if (open) (refs.drawer.querySelector('sc-facet-list button, button') || refs.drawer).focus();
    else if (was) refs.open.focus();
  }

  function push(state) {
    app.router.setQuery(serializeState(state, index));
  }

  // ---------------------------------------------------------------- render
  function renderControls() {
    const { state, applied } = model;
    const home = showHome(model);
    refs.home.hidden = !home;
    refs.sports.selected = state.sel.sport || [];
    refs.sports.options = model.counts.sport || [];
    refs.sports.setAttribute('total', String(model.reach));

    const head = listingHeading(state, index);
    refs.heading.innerHTML = String(home
      ? html`<h2 id="gallery-h" class="site-listing__title">${head.title}</h2>`
      : html`<h1 id="gallery-h" class="site-listing__title">${head.title}</h1>`);
    refs.listing.setAttribute('aria-labelledby', 'gallery-h');
    refs.crumbs.innerHTML = String(html`<ol>${head.crumbs.map((c) => html`<li>${c.href ? html`<a href="${c.href}">${c.label}</a>` : html`<span aria-current="page">${c.label}</span>`}</li>`)}</ol>`);

    if (refs.search.value.trim() !== state.q) refs.search.value = state.q; // never fight typing
    refs.sort.setAttribute('value', applied.sort);
    refs.sort.setAttribute('dir', applied.dir);

    for (const f of sidebar) {
      const fl = facetEls[f.key];
      if (!fl) continue;
      if (f.key === 'value') {
        const present = new Set(items.map((e) => valueBucket(siteGet(e, 'value'))));
        const sel = valueSelection(state);
        const options = (model.buckets || []).filter((b) => present.has(b.v) || sel.includes(String(b.v)))
          .map((b) => ({ v: String(b.v), n: b.n, label: bucketLabel(b.v, opts.currency) }));
        // unvalued cards never match a price range: they get their own option, listed last
        if (model.unvalued || sel.includes(NOT_VALUED)) options.push({ v: NOT_VALUED, n: model.unvalued, label: NOT_VALUED_LABEL });
        fl.options = options;
        fl.selected = sel;
      } else if (f.kind === 'range') {
        fl.bounds = model.bounds[f.key] || { min: null, max: null };
        fl.selected = state.range[f.key] || [null, null];
      } else {
        const sel = state.sel[f.key] || [];
        let list = model.counts[f.key] || [];
        if (f.key === 'flags') list = list.filter((o) => o.v !== 'graded'); // "Graded / Raw" covers it
        fl.options = f.narrow ? narrowOptions(list, sel) : list;
        fl.selected = sel;
      }
    }

    const chips = activeChips(state, index);
    refs.chips.innerHTML = chips.map((c, i) => String(html`<button type="button" class="chip chip--active" data-chip="${i}">${c.label} ${icon('close', { cls: 'icon--sm' })}<span class="visually-hidden">remove filter</span></button>`)).join('');
    refs.chipsRow.hidden = !chips.length;
    const n = activeFilterCount(state);
    refs.badge.textContent = String(n);
    refs.badge.hidden = !n;
    const inHand = model.items.reduce((sum, e) => sum + copies(e), 0);
    refs.count.textContent = (model.count === model.total ? plural(model.total) : `${number(model.count)} of ${plural(model.total)}`)
      + (inHand > model.count ? ` (${number(inHand)} counting copies)` : '');
    // value of the listed cards while a filter/search narrows the list (the home hero shows the whole total)
    const sv = model.filtered && model.count ? selectionValue(model.items, index) : null;
    refs.selValue.hidden = !sv;
    refs.selValue.textContent = sv ? sv.text : '';
    refs.done.textContent = `Show ${plural(model.count)}`;
    refs.nomatch.hidden = model.count > 0;
    refs.everything.hidden = !phillyOnly(state, index); // nothing among Philly Sports: offer the rest
    app.title(model.filtered ? `${head.title} (${plural(model.count)})` : null);
    updateMyCollectionButton();
    updatePhillyToggle();
  }

  function updatePhillyToggle() {
    if (!refs || !refs.phillyOnly || !refs.phillyAll) return;
    const isPhillyActive = Boolean(model) && phillyOnly(model.state, index);
    const isAllActive = !isPhillyActive; // If not philly, we're showing all
    refs.phillyOnly.setAttribute('aria-pressed', String(isPhillyActive));
    refs.phillyOnly.classList.toggle('site-philly-btn--active', isPhillyActive);
    refs.phillyOnly.classList.toggle('btn--outline', !isPhillyActive);
    refs.phillyAll.setAttribute('aria-pressed', String(isAllActive));
    refs.phillyAll.classList.toggle('site-philly-btn--active', isAllActive);
    refs.phillyAll.classList.toggle('btn--outline', !isAllActive);
  }

  function tile(it) {
    const t = document.createElement('sc-card-tile');
    t.setAttribute('href', itemHref(it.id, lastQs));
    t.setAttribute('show-value', opts.valuesShown ? 'all' : 'none');
    t.toggleAttribute('show-review', isOwnView(index, model.state));
    t.item = it;
    return t;
  }

  function renderMore() {
    if (!model || rendered >= model.items.length) return;
    const next = model.items.slice(rendered, rendered + PAGE_SIZE);
    const frag = document.createDocumentFragment();
    for (const it of next) frag.append(tile(it));
    refs.grid.append(frag);
    rendered += next.length;
    syncMore();
  }

  function syncMore() {
    const left = model.items.length - rendered;
    refs.moreWrap.hidden = left <= 0 || Boolean(io);
    refs.more.textContent = `Show more (${number(left)} left)`;
  }

  function renderGrid(minCount = PAGE_SIZE) {
    refs.grid.replaceChildren();
    rendered = 0;
    while (rendered < Math.min(minCount, model.items.length)) renderMore();
    syncMore();
  }

  function observe() {
    if (io || typeof IntersectionObserver !== 'function') return;
    io = new IntersectionObserver((entries) => {
      if (!entries.some((e) => e.isIntersecting)) return;
      renderMore();
      kick();
    }, { rootMargin: '1200px 0px' });
    io.observe(refs.sentinel);
    syncMore();
  }

  /** Re-observe so a sentinel that is still in range after a render (tall screens) fires again. */
  function kick() {
    if (!io || rendered >= model.items.length) return;
    requestAnimationFrame(() => { if (io) { io.unobserve(refs.sentinel); io.observe(refs.sentinel); } });
  }

  // ---------------------------------------------------------------- lifecycle
  function show(root, loc, { restoreScroll = false } = {}) {
    if (!items.length) { emptyCollection(root); return; }
    if (!el) build();
    const attached = el.parentNode === root;
    if (!attached) root.replaceChildren(el);
    const qs = loc.search || '';
    if (qs !== lastQs || !model) {
      const wasHome = model ? showHome(model) : null;
      lastQs = qs;
      model = galleryModel(index, qs);
      renderControls();
      renderGrid();
      if (!attached && restoreScroll) app.toTop();
      // leaving the home view (first filter / sport tap) collapses hero + shelves; keep the results in view
      else if (attached && wasHome && !showHome(model) && refs.listing.getBoundingClientRect().top < 0) scrollToListing();
    } else {
      renderControls();
      if (!attached && restoreScroll) requestAnimationFrame(() => window.scrollTo(0, savedScroll));
    }
    observe();
    kick();
  }

  function detach() {
    if (!el) return;
    setDrawer(false);
    if (el.isConnected) savedScroll = window.scrollY;
    if (io) { io.disconnect(); io = null; }
  }

  return { show, detach, get model() { return model; } };
}
