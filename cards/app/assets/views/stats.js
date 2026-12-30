// Stats view (#/stats): totals, sport row (links into the filtered gallery), breakdowns (bars link into the
// filtered gallery), grading candidates (link to the gallery filtered to gs=should-grade), popularity and
// price-trend summaries, "Most valuable" and "Recently added" shelves. Everything comes from collection.json.
import { html, icon } from '../../ui/lib/dom.js';
import { moneyRange, titleCase, number } from '../../ui/lib/format.js';
import { sportName } from '../../ui/lib/sports.js';
import { statsModel, siteOptions, itemHref, galleryHref, facetLabels, GS_KEY, POP_KEY, TREND_KEY } from '../lib/model.js';

/** {k: n} -> [{label, value}] in a fixed order (unknown keys last). */
function ordered(counts, order) {
  const keys = Object.keys(counts).sort((a, b) => (order.indexOf(a) + 1 || 99) - (order.indexOf(b) + 1 || 99));
  return keys.map((k) => ({ label: k, value: counts[k] }));
}

function fillShelf(shelf, list, q) {
  if (!shelf) return;
  shelf.hrefFor = (it) => itemHref(it.id, q);
  shelf.items = list;
}

export function renderStats(app, root) {
  const opts = siteOptions(app.index);
  const m = statsModel(app.index);
  app.title('Stats');
  if (!m.count) {
    root.innerHTML = String(html`<section class="container section"><header class="site-pagehead"><p class="eyebrow">${opts.title}</p><h1>Stats</h1></header>
      <sc-empty icon="chart" heading="No stats yet" message="Numbers will appear here as soon as the first cards are published."><a class="btn btn--primary" href="#/about">About the collection</a></sc-empty></section>`);
    return;
  }
  const [y0, y1] = m.years;
  const multiType = Object.keys(m.byType).length > 1;
  root.innerHTML = String(html`<section class="container section site-stats" aria-labelledby="stats-h">
    <header class="site-pagehead"><p class="eyebrow">${opts.title}</p><h1 id="stats-h">Collection at a glance</h1></header>
    <div class="grid grid--stats">
      ${m.total ? html`<sc-stat size="lg" label="Estimated value" value="${m.total.mid}" format="money" currency="${m.total.currency}" hint="${[m.total.low !== m.total.high ? `Range ${moneyRange(m.total.low, m.total.high, m.total.currency)}` : '', m.valued < m.count ? `${number(m.valued)} valued cards only` : ''].filter(Boolean).join(' · ')}"></sc-stat>` : ''}
      <sc-stat label="Cards" value="${m.count}" format="number" hint="${opts.showValues !== 'none' && m.valued ? `${number(m.valued)} with a value estimate` : ''}"></sc-stat>
      <sc-stat label="Graded" value="${m.graded}" format="number" hint="${`${number(m.raw)} raw`}"></sc-stat>
      <sc-stat label="Rookie cards" value="${m.rookies}" format="number"></sc-stat>
      ${m.autos ? html`<sc-stat label="Autographs" value="${m.autos}" format="number"></sc-stat>` : ''}
      ${y0 != null ? html`<sc-stat label="Years" value="${y0 === y1 ? String(y0) : `${y0}–${y1}`}" format="text"></sc-stat>` : ''}
    </div>
    ${Object.keys(m.grading).length ? html`<div class="panel site-candidates">
      <div class="cluster cluster--between">
        <div><h2 class="panel__title">Grading candidates</h2>
          <p class="text-sm muted">${m.candidates ? `${number(m.candidates)} raw ${m.candidates === 1 ? 'card looks' : 'cards look'} worth sending to a grader (estimates; verify fees before sending).` : 'No raw card currently looks worth sending to a grader.'}</p></div>
        <div class="cluster">
          <sc-stat label="Should be graded" value="${m.candidates}" format="number"></sc-stat>
          ${m.candidates ? html`<a class="btn btn--primary" href="${galleryHref(`${GS_KEY}=should-grade`, true)}">${icon('star')}See ${m.candidates === 1 ? 'it' : 'them'}</a>` : ''}
        </div>
      </div>
    </div>` : ''}
    <sc-sport-nav label="Browse by sport" href="#/?sport={v}&philly=all" all-href="#/?philly=all" total="${m.count}"></sc-sport-nav>
    <div class="grid grid--2">
      <div class="panel"><sc-bar-chart data-key="sport" label="By sport" interactive></sc-bar-chart></div>
      <div class="panel"><sc-bar-chart data-key="decade" label="By decade" no-sort interactive></sc-bar-chart></div>
      <div class="panel"><sc-bar-chart data-key="grader" label="By grader" interactive></sc-bar-chart></div>
      <div class="panel"><sc-bar-chart data-key="set" label="By set" interactive max-bars="10"></sc-bar-chart></div>
      ${multiType ? html`<div class="panel"><sc-bar-chart data-key="type" label="By type" interactive></sc-bar-chart></div>` : ''}
      ${Object.keys(m.grading).length ? html`<div class="panel"><sc-bar-chart data-key="${GS_KEY}" label="By grading status" interactive></sc-bar-chart></div>` : ''}
      ${Object.keys(m.popularity).length ? html`<div class="panel"><sc-bar-chart data-key="${POP_KEY}" label="By popularity" no-sort interactive></sc-bar-chart></div>` : ''}
      ${Object.keys(m.trend).length ? html`<div class="panel"><sc-bar-chart data-key="${TREND_KEY}" label="Price trend" no-sort interactive></sc-bar-chart></div>` : ''}
    </div>
    ${m.top.length ? html`<sc-shelf data-top heading="Most valuable" href="${galleryHref('', true)}" link-label="See all by value" show-value="${opts.valuesShown ? 'all' : 'none'}"></sc-shelf>` : ''}
    ${m.recent.length ? html`<sc-shelf data-recent heading="Recently added" href="${galleryHref('sort=addedAt', true)}" link-label="See all new" show-value="${opts.valuesShown ? 'all' : 'none'}"></sc-shelf>` : ''}
  </section>`);

  const types = app.index.types || {};
  const charts = {
    sport: [m.bySport, sportName],
    decade: [m.byDecade, null],
    grader: [Object.fromEntries(m.byGrader.map((g) => [g.key, g.value])), (k) => (k === 'raw' ? 'Raw (ungraded)' : k)],
    set: [m.bySet, null],
    type: [m.byType, (k) => (types[k] && types[k].label) || titleCase(k)],
    [GS_KEY]: [m.grading, facetLabels(GS_KEY, app.index)],
    [POP_KEY]: [ordered(m.popularity, ['very high', 'high', 'moderate', 'low', 'unknown']), facetLabels(POP_KEY, app.index)],
    [TREND_KEY]: [ordered(m.trend, ['up', 'flat', 'down', 'unknown']), facetLabels(TREND_KEY, app.index)],
  };
  for (const c of root.querySelectorAll('sc-bar-chart[data-key]')) {
    const [data, fmt] = charts[c.dataset.key];
    if (fmt) c.labelFormatter = fmt;
    c.data = data;
    c.addEventListener('sc-bar-select', (e) => {
      if (!e.detail.label || e.detail.label === 'Other') return;
      location.hash = galleryHref(`${encodeURIComponent(c.dataset.key)}=${encodeURIComponent(e.detail.label)}`, true);
    });
  }
  const nav = root.querySelector('sc-sport-nav');
  if (nav) nav.options = Object.entries(m.bySport).map(([v, n]) => ({ v, n }));
  fillShelf(root.querySelector('sc-shelf[data-top]'), m.top, '');
  fillShelf(root.querySelector('sc-shelf[data-recent]'), m.recent, 'sort=addedAt');
}
