// View-model helpers. Everything here is derived from GET /api/cards (the index) and
// GET /api/cards/<id> (one card). The facet/search/sort engine is ui/lib/filter.js.

import {
  query, applyFilters, stateFromQuery, stateToQuery, normalizeState, toggleValue, clearFacet, neighbours,
  bucketCounts, bucketRange, copies, VALUE_BUCKETS, SORTS, DEFAULT_FACETS, getIndexValue,
} from '../../ui/lib/filter.js';
import { SECTION } from './section.js';
import { sportName } from '../../ui/lib/sports.js';
import { LISTING_LABELS } from '../../ui/lib/listing.js';
import {
  money, number, titleCase, flagLabel, holderLabel, gradeNumber, serial, decade, date,
} from '../../ui/lib/format.js';

export const PAGE_SIZE = 60;
const VALUE_KEY = 'value';
/** Site-side virtual facet "Graded / Raw" (derived from item.gr; not in the index facets). URL: cond=graded|raw. */
export const COND_KEY = 'cond';
const COND_FACET = { key: COND_KEY, label: 'Graded / Raw', kind: 'value' };
/** Grading-advice facet (index `gs`, facet `gs`): Graded / Not graded / Should be graded. URL: gs=should-grade. */
export const GS_KEY = 'gs';
/** Site-side virtual facets from index `pop` / `tr` (only with showValues "all" and when any item has them). */
export const POP_KEY = 'pop';
export const TREND_KEY = 'tr';
const GS_LABELS = { graded: 'Graded', 'not-graded': 'Not graded', 'should-grade': 'Should be graded' };
const POP_LABELS = { low: 'Low', moderate: 'Moderate', high: 'High', 'very high': 'Very high', unknown: 'Unknown' };
const TREND_LABELS = { up: 'Rising', flat: 'Steady', down: 'Falling', unknown: 'Unknown' };
/**
 * Site-side virtual facet for "Not yet valued" (URL: valued=no). Rendered as the last option of the Value facet
 * (option value NOT_VALUED); never combined with a price range (a range only ever matches valued cards).
 */
export const VALUED_KEY = 'valued';
/** "Philly Sports" / "All Items" switch (URL: philly=yes, philly=all). Without it the list starts with Philly Sports; see phillyOnly(). */
export const PHILLY_KEY = 'philly';
/** Query of a link that is about the whole collection, not only Philly Sports. */
export const everything = (q = '') => (q ? `${q}&${PHILLY_KEY}=all` : `${PHILLY_KEY}=all`);
/** Listing status (index `ls`) and asking price in dollars (index `ask`, cents). URL: ls=for-sale&ls=for-trade, ask=10..50 */
export const LISTING_KEY = 'ls';
export const ASK_KEY = 'ask';
/** The "For sale / trade" entry of the section menu. */
export const OFFERED_HREF = `#/?${everything('ls=for-sale&ls=for-trade')}`;
export const NOT_VALUED = 'none';
export const NOT_VALUED_LABEL = 'Not yet valued';
const VALUED_FACET = { key: VALUED_KEY, label: 'Value', kind: 'value', hidden: true };
/** True when an index item carries a usable value (a positive finite mid; 0 / missing / NaN = not valued). */
export const isValued = (item) => Boolean(item) && typeof item.v === 'number' && Number.isFinite(item.v) && item.v > 0;
/** Sold or given away: stays in the list, marked, but no longer counts in values, totals and value filters. */
export const isGone = (item) => Boolean(item) && item.ls === 'sold';
const hasIndexKey = (index, key) => ((index && index.items) || []).some((e) => e && e[key] != null && e[key] !== 'unknown');

/** Accessor for the filter engine: index items plus the virtual "cond" facet. */
export function siteGet(item, key) {
  if (key === COND_KEY) return item && item.gr && item.gr.c ? 'graded' : 'raw';
  if (key === VALUED_KEY) return isGone(item) ? null : isValued(item) ? 'yes' : 'no';
  // 0 / NaN never count as a value: unvalued cards sort last in value sorts and fail every price range
  if (key === VALUE_KEY) return isValued(item) && !isGone(item) ? item.v : null;
  if (key === LISTING_KEY) return item.ls === 'sale-or-trade' ? ['for-sale', 'for-trade'] : item.ls || 'showcase'; // found under both
  if (key === ASK_KEY) return item.ask > 0 ? item.ask / 100 : null;
  return getIndexValue(item, key);
}

// ------------------------------------------------------------------ site options

/** Normalised site options from the index. */
export function siteOptions(index) {
  const s = (index && index.site) || {};
  const showValues = ['all', 'total', 'none'].includes(s.showValues) ? s.showValues : 'all';
  return {
    title: SECTION.name,
    currency: s.currency || 'USD',
    showValues,
    valuesShown: showValues === 'all',
    totalShown: showValues !== 'none',
    generatedAt: index && index.generatedAt ? index.generatedAt : null,
    priceContext: Boolean(s.features && s.features.priceContext),
  };
}

/** Basic shape check of a fetched card list; throws a readable error. */
export function checkIndex(index) {
  if (!index || typeof index !== 'object' || !Array.isArray(index.items)) throw new Error('the card list has an unexpected form');
  if (index.schemaVersion !== 1) throw new Error(`unsupported card list version ${index.schemaVersion}`);
  return index;
}

/** Trading cards; the founding cards were first stored as "sports-card". */
export const isCardType = (type) => type === 'card' || type === 'sports-card';
/** The item types that occur in the list (the index describes every type that can be added). */
export function presentTypes(index) {
  return Array.from(new Set(((index && index.items) || []).map((e) => e && e.type).filter(Boolean)));
}

// ------------------------------------------------------------------ facets and sorts

/**
 * Facet definitions for the gallery, from the index: every type's facets (first label wins),
 * minus facets with no data, minus "value" unless values are shown. A "type" facet is added
 * when the collection holds more than one item type.
 */
const facetMemo = new WeakMap(); // index -> defs (they only depend on the index)
export function facetDefs(index) {
  if (!index || typeof index !== 'object') return buildFacetDefs(index);
  if (!facetMemo.has(index)) facetMemo.set(index, buildFacetDefs(index));
  return facetMemo.get(index);
}
function buildFacetDefs(index) {
  const opts = siteOptions(index);
  const types = (index && index.types) || {};
  const items = (index && index.items) || [];
  const hasData = (key) => items.some((e) => { const v = siteGet(e, key); return Array.isArray(v) ? v.length > 0 : v != null && v !== ''; });
  const out = [];
  const seen = new Set();
  const typeNames = presentTypes(index).filter((t) => types[t]);
  if (typeNames.length > 1) { out.push({ key: 'type', label: 'Type', kind: 'value' }); seen.add('type'); }
  // Owner: listed in the sidebar if there are multiple owners; "My Cards" uses it with one owner, too
  const owners = new Set(items.map((it) => it.ownerUsername).filter(Boolean));
  out.push({ key: 'owner', label: 'Owner', kind: 'value', hidden: owners.size < 2 }); seen.add('owner');
  out.push({ key: PHILLY_KEY, label: 'Philly Sports', kind: 'value', hidden: true }); seen.add(PHILLY_KEY); // the switch above the list
  // always known, so that the menu entry works; listed in the sidebar once a card is offered
  out.push({ key: LISTING_KEY, label: 'For sale / trade', kind: 'value', hidden: !items.some((it) => it.ls && it.ls !== 'showcase') }); seen.add(LISTING_KEY);
  out.push({ key: ASK_KEY, label: 'Asking price', kind: 'range', hidden: !hasData(ASK_KEY) }); seen.add(ASK_KEY);
  const all = typeNames.length ? typeNames.flatMap((t) => types[t].facets || []) : DEFAULT_FACETS;
  for (const f of all) {
    if (!f || seen.has(f.key)) continue;
    seen.add(f.key);
    if (f.key === VALUE_KEY && (!opts.valuesShown || !hasData(VALUE_KEY))) continue;
    if (f.key !== VALUE_KEY && !hasData(f.key)) continue;
    out.push({ key: f.key, label: f.label || titleCase(f.key), kind: f.kind || 'value' });
    if (f.key === VALUE_KEY && !seen.has(VALUED_KEY)) { seen.add(VALUED_KEY); out.push({ ...VALUED_FACET }); }
    if (f.key === 'grader' && !seen.has(COND_KEY)) { seen.add(COND_KEY); out.push({ ...COND_FACET }); }
  }
  if (opts.valuesShown) {
    if (!seen.has(POP_KEY) && hasIndexKey(index, POP_KEY)) out.push({ key: POP_KEY, label: 'Popularity', kind: 'value' });
    if (!seen.has(TREND_KEY) && hasIndexKey(index, TREND_KEY)) out.push({ key: TREND_KEY, label: 'Price trend', kind: 'value' });
  }
  return out;
}

/**
 * Facets for the listing sidebar, in retail order (Team, Value, Player, Year, …): every facetDef except
 * "sport" (the sport row owns it). Each gets UI hints: collapsed (start folded), narrow (hide zero-count
 * options so e.g. Team only lists teams of the chosen sport).
 */
const SIDEBAR_ORDER = [LISTING_KEY, ASK_KEY, 'type', 'owner', 'team', VALUE_KEY, 'player', 'year', 'decade', 'set', COND_KEY, GS_KEY, 'grader', 'grade', POP_KEY, TREND_KEY, 'flags'];
const SIDEBAR_COLLAPSED = new Set(['player', 'decade', 'set', 'grader', 'grade', POP_KEY, TREND_KEY]);
const SIDEBAR_NARROW = new Set(['team', 'player', 'set', 'owner']);
const SIDEBAR_LABELS = { [VALUE_KEY]: 'Value', flags: 'Features', [COND_KEY]: 'Graded / Raw', [GS_KEY]: 'Grading', owner: 'Owner' };
export function sidebarFacets(index) {
  const defs = facetDefs(index).filter((f) => f.key !== 'sport' && !f.hidden);
  const rank = (k) => { const i = SIDEBAR_ORDER.indexOf(k); return i < 0 ? SIDEBAR_ORDER.length : i; };
  return defs
    .map((f, i) => ({ f, i }))
    .sort((a, b) => rank(a.f.key) - rank(b.f.key) || a.i - b.i)
    .map(({ f }) => ({ ...f, label: SIDEBAR_LABELS[f.key] || f.label, collapsed: SIDEBAR_COLLAPSED.has(f.key), narrow: SIDEBAR_NARROW.has(f.key) }));
}

/** Facet options worth listing: count > 0, or currently selected (so it can be cleared). */
export function narrowOptions(list, selected = []) {
  const sel = new Set((selected || []).map(String));
  return (list || []).filter((o) => o.n > 0 || sel.has(String(o.v)));
}

/** Sort options [{key, label, dir}] from the index types; "value" only when values are shown. */
export function sortOptions(index) {
  const opts = siteOptions(index);
  const types = (index && index.types) || {};
  const keys = [];
  for (const t of presentTypes(index).map((k) => types[k]).filter(Boolean)) for (const k of t.sorts || []) if (!keys.includes(k)) keys.push(k);
  if (!keys.length) keys.push('value', 'year', 'player', 'set', 'addedAt', 'grade');
  if (opts.valuesShown && hasIndexKey(index, POP_KEY) && !keys.includes('popularity')) keys.push('popularity');
  if (hasIndexKey(index, ASK_KEY)) keys.push(ASK_KEY);
  return keys
    .filter((k) => SORTS[k] && (k !== VALUE_KEY || opts.valuesShown))
    .map((k) => ({ key: k, label: SORT_LABELS[k] || SORTS[k].label, dir: SORTS[k].dir }));
}
const SORT_LABELS = { value: 'Value', addedAt: 'Newest added', year: 'Year', player: 'Player', set: 'Set', grade: 'Grade', popularity: 'Most popular', ask: 'Asking price' };

/** Labels for facet values that need more than the facet-list defaults. */
export function facetLabels(key, index) {
  if (key === 'type') {
    const types = (index && index.types) || {};
    return (v) => (types[v] && types[v].label) || titleCase(v);
  }
  if (key === VALUE_KEY) return (v) => bucketLabel(Number(v), siteOptions(index).currency);
  if (key === VALUED_KEY) return (v) => (v === 'no' ? NOT_VALUED_LABEL : 'Valued');
  if (key === COND_KEY) return (v) => (v === 'graded' ? 'Graded' : v === 'raw' ? 'Raw (ungraded)' : titleCase(v));
  if (key === GS_KEY) return (v) => GS_LABELS[v] || titleCase(v);
  if (key === POP_KEY) return (v) => POP_LABELS[v] || titleCase(v);
  if (key === TREND_KEY) return (v) => TREND_LABELS[v] || titleCase(v);
  if (key === 'sport') return (v) => sportName(v);
  if (key === LISTING_KEY) return (v) => LISTING_LABELS[v] || titleCase(v);
  return null;
}

/** "$100–$249" style label for a value bucket lower bound. */
export function bucketLabel(lo, currency = 'USD') {
  const i = VALUE_BUCKETS.indexOf(lo);
  if (i < 0) return money(lo, currency);
  if (i === VALUE_BUCKETS.length - 1) return `${money(lo, currency)}+`;
  const next = VALUE_BUCKETS[i + 1];
  if (lo === 0) return `Under ${money(next, currency)}`;
  return `${money(lo, currency)}–${money(next - 1, currency)}`;
}

/** Bucket lower bounds fully covered by a value range [lo, hi]. */
export function bucketsInRange(range) {
  if (!Array.isArray(range)) return [];
  const [lo, hi] = range;
  return VALUE_BUCKETS.filter((b) => {
    const [blo, bhi] = bucketRange(b);
    return (lo == null || blo >= lo) && (hi == null || (bhi != null && bhi <= hi));
  });
}

/** Value range covering the chosen buckets (one contiguous span), or null for none. */
export function rangeFromBuckets(selected) {
  const los = (selected || []).map(Number).filter((n) => VALUE_BUCKETS.includes(n)).sort((a, b) => a - b);
  if (!los.length) return null;
  return [los[0] === 0 ? null : los[0], bucketRange(los[los.length - 1])[1]];
}

// ------------------------------------------------------------------ gallery state

/**
 * Is the list limited to Philly Sports? That is how it starts. Not when "All Items" is chosen, not in "My Cards" (unless asked
 * for: members see everything they own there), and not when no card is marked as Philly.
 */
export function phillyOnly(state, index) {
  const chosen = (state.sel && state.sel[PHILLY_KEY]) || [];
  if (!chosen.includes('yes') && (chosen.length || isOwnView(index, state))) return false;
  return ((index && index.items) || []).some((e) => e.philly);
}

/** What is actually applied: the Philly Sports start, and "value" sorting falls back to recently added when values are hidden. */
export function effectiveState(state, index) {
  const s = normalizeState(state);
  if (phillyOnly(s, index)) s.sel = { ...s.sel, [PHILLY_KEY]: ['yes'] };
  else if (s.sel[PHILLY_KEY]) { s.sel = { ...s.sel }; delete s.sel[PHILLY_KEY]; }
  if (!siteOptions(index).valuesShown && s.sort === VALUE_KEY) return { ...s, sort: 'addedAt', dir: SORTS.addedAt.dir };
  return s;
}

/** Parse the gallery state from a hash query (string or URLSearchParams). */
export function parseState(q, index) {
  const s = stateFromQuery(q || '', { facets: facetDefs(index) });
  if (!siteOptions(index).valuesShown) { delete s.range[VALUE_KEY]; delete s.sel[VALUED_KEY]; }
  if (s.sel[VALUED_KEY]) {
    // only "no" is a choice ("Not yet valued"); it never combines with a price range
    if (s.sel[VALUED_KEY].includes('no')) { s.sel[VALUED_KEY] = ['no']; delete s.range[VALUE_KEY]; } else delete s.sel[VALUED_KEY];
  }
  return s;
}

/** Serialise state for the hash query. */
export function serializeState(state, index) {
  return stateToQuery(state, { facets: facetDefs(index) });
}

/** Is this the member's own list ("My Cards")? index.own is there for its owner only. */
export function isOwnView(index, state) {
  const names = [...((index && index.own) || []), ...((index && index.items) || []).filter((e) => e.rs)].map((e) => e.ownerUsername);
  return ((state.sel && state.sel.owner) || []).some((name) => names.includes(name));
}

/** The public cards, and in "My Cards" also the own ones that are not public. */
const visibleItems = (index, state) => {
  const items = (index && index.items) || [];
  return index && index.own && index.own.length && isOwnView(index, state) ? [...items, ...index.own] : items;
};

/**
 * Everything the gallery renders, for a hash query.
 * @returns {{state, applied, items, count, total, counts, bounds, buckets, filtered:boolean}}
 */
export function galleryModel(index, q) {
  const facets = facetDefs(index);
  const state = parseState(q, index);
  const applied = effectiveState(state, index);
  const all = visibleItems(index, applied);
  // Search is ANDed with everything and never skipped by the disjunctive facet counts, so the
  // filter can run on the search hits only (one normalisation pass instead of one per facet).
  const items = searchHits(index, all, applied.q);
  const rest = { ...applied, q: '' };
  const r = query(items, rest, { facets, get: siteGet });
  // Value facet options: price buckets + "Not yet valued", each counted over every OTHER filter (the price range
  // and the not-valued choice exclude each other, so neither narrows the other's counts)
  const hasValue = facets.some((f) => f.key === VALUE_KEY);
  const others = hasValue ? withoutValueFilters(rest) : rest;
  const buckets = hasValue ? bucketCounts(items, others, { facets, get: siteGet }) : null;
  const unvalued = hasValue ? applyFilters(items, others, { facets, get: siteGet }).filter((e) => !isValued(e) && !isGone(e)).length : 0;
  return {
    state,
    applied: { ...r.state, q: applied.q },
    items: r.items,
    count: r.count,
    total: all.length,
    reach: applied.sel[PHILLY_KEY] ? all.filter((e) => e.philly).length : all.length, // what "All" in the sport row stands for
    counts: r.counts,
    bounds: r.bounds,
    buckets,
    unvalued,
    // Don't count philly filter alone as "filtered" (it's the default view)
    filtered: Boolean(state.q) || Object.keys(state.sel).some((k) => k !== PHILLY_KEY) || Object.keys(state.range).length > 0,
  };
}

/** State without the value range and the "Not yet valued" choice. */
function withoutValueFilters(state) {
  const sel = { ...state.sel }; const range = { ...state.range };
  delete sel[VALUED_KEY]; delete range[VALUE_KEY];
  return { ...state, sel, range };
}

/** Value facet selection as option values: covered bucket lower bounds (strings) or [NOT_VALUED]. */
export function valueSelection(state) {
  const s = normalizeState(state);
  if ((s.sel[VALUED_KEY] || []).includes('no')) return [NOT_VALUED];
  return bucketsInRange(s.range[VALUE_KEY]).map(String);
}

const searchMemo = new WeakMap(); // index -> {q, n, hits}
function searchHits(index, items, q) {
  if (!q) return items;
  const memo = index && typeof index === 'object' ? searchMemo.get(index) : null;
  if (memo && memo.q === q && memo.n === items.length) return memo.hits;
  const hits = applyFilters(items, { q });
  if (index && typeof index === 'object') searchMemo.set(index, { q, n: items.length, hits });
  return hits;
}

/** Number of active facet filters (search excluded), for the Filters button badge. */
export function activeFilterCount(state) {
  const s = normalizeState(state);
  // Exclude philly from count - it's controlled by the prominent toggle
  return Object.entries(s.sel).reduce((n, [k, v]) => n + (k === PHILLY_KEY ? 0 : v.length), 0) + Object.keys(s.range).length;
}

/** Removable chips for the active filters: [{key, value?, label}]. */
export function activeChips(state, index) {
  const s = normalizeState(state);
  const facets = facetDefs(index);
  const cur = siteOptions(index).currency;
  const labelOf = (k) => (facets.find((f) => f.key === k) || {}).label || titleCase(k);
  const chips = [];
  if (s.q) chips.push({ key: 'q', label: `"${s.q}"` });
  for (const [k, vals] of Object.entries(s.sel)) {
    // Skip philly filter - it's controlled by the prominent toggle, not shown as a chip
    if (k === PHILLY_KEY) continue;
    const lf = facetLabels(k, index);
    for (const v of vals) {
      let text = v;
      if (lf) text = lf(v);
      else if (k === 'flags') text = flagLabel(v);
      else if (k === 'sport') text = sportName(v);
      else if (k === 'grader' && v === 'raw') text = 'Raw (ungraded)';
      chips.push({ key: k, value: v, label: text });
    }
  }
  for (const [k, [lo, hi]] of Object.entries(s.range)) {
    // bucket upper bounds are stored as next − 0.01 (e.g. 249.99): show them as whole amounts ("$100–$249")
    // (under $10 cents stay: "$0–$9.99"; "$0.50+" for a decimal minimum)
    const f = (x) => (k === VALUE_KEY ? money(x >= 10 && Math.round(x * 100) % 100 === 99 ? Math.floor(x) : x, cur, { zero: true }) : k === ASK_KEY ? money(x, 'USD', { cents: true, zero: true }) : k === 'grade' ? gradeNumber(x) : String(x));
    const text = lo != null && hi != null ? (lo === hi ? f(lo) : `${f(lo)}–${f(hi)}`) : lo != null ? `${f(lo)}+` : `up to ${f(hi)}`;
    chips.push({ key: k, label: `${labelOf(k)}: ${text}` });
  }
  return chips;
}

/** State with one chip removed. */
export function removeChip(state, chip) {
  const s = normalizeState(state);
  if (chip.key === 'q') return { ...s, q: '' };
  return chip.value != null ? toggleValue(s, chip.key, chip.value) : clearFacet(s, chip.key);
}

/** State after a facet-list change event detail {key, kind, selected}. */
export function applyFacetChange(state, detail) {
  const s = normalizeState(state);
  const sel = { ...s.sel }; const range = { ...s.range };
  if (detail.key === VALUE_KEY && detail.kind !== 'range') {
    // "Not yet valued" and price buckets exclude each other: the newest choice wins
    const chosen = (detail.selected || []).map(String);
    const wasNone = (s.sel[VALUED_KEY] || []).includes('no');
    const buckets = chosen.filter((v) => v !== NOT_VALUED);
    const none = chosen.includes(NOT_VALUED) && !(wasNone && buckets.length);
    delete sel[VALUED_KEY];
    if (none) { sel[VALUED_KEY] = ['no']; delete range.value; } else {
      const r = rangeFromBuckets(buckets);
      if (r) range.value = r; else delete range.value;
    }
  } else if (detail.key === VALUE_KEY && detail.kind === 'range') {
    const [lo, hi] = detail.selected || [];
    delete sel[VALUED_KEY];
    if (lo == null && hi == null) delete range.value; else range.value = [lo ?? null, hi ?? null];
  } else if (detail.kind === 'range') {
    const [lo, hi] = detail.selected || [];
    if (lo == null && hi == null) delete range[detail.key]; else range[detail.key] = [lo ?? null, hi ?? null];
  } else {
    sel[detail.key] = (detail.selected || []).map(String);
  }
  return normalizeState({ ...s, sel, range });
}

/** Hash for an item detail, carrying the gallery query so prev/next follow the filtered list. */
export function itemHref(id, q) {
  const qs = typeof q === 'string' ? q.replace(/^[?#]/, '') : q ? q.toString() : '';
  return `#/c/${encodeURIComponent(id)}${qs ? `?${qs}` : ''}`;
}
/** @param {boolean} [all] the whole collection, not only Philly Sports */
export function galleryHref(q, all = false) {
  const text = typeof q === 'string' ? q.replace(/^[?#]/, '') : q ? q.toString() : '';
  const qs = all ? everything(text) : text;
  return `#/${qs ? `?${qs}` : ''}`;
}

/** Prev/next index items for an id within the filtered, sorted list of a gallery query. */
export function itemNeighbours(index, id, q) {
  const m = galleryModel(index, q);
  let list = m.items;
  let n = neighbours(list, id);
  if (n.index < 0) { list = (index && index.items) || []; n = neighbours(list, id); } // item not in the filter
  return { prev: n.prev, next: n.next, position: n.index + 1, count: list.length, inFilter: list === m.items };
}

// ------------------------------------------------------------------ item detail

const get = (o, p) => p.split('.').reduce((a, k) => (a == null ? undefined : a[k]), o);
const blank = (v) => v == null || v === '' || (Array.isArray(v) && v.length === 0);
const yes = (v) => v === true;

/** Field table for sports cards: [path, label, formatter?]. Other types use the generic walk. */
const SPORTS_CARD_FIELDS = [
  ['sport', 'Sport', titleCase],
  ['league', 'League'],
  ['year', 'Year', (v, a) => (blank(a.season) || String(a.season) === String(v) ? String(v) : `${v} (season ${a.season})`)],
  ['manufacturer', 'Manufacturer'],
  ['set', 'Set'],
  ['subset', 'Subset / insert set'],
  ['cardNumber', 'Card #', (v) => `#${v}`],
  ['players', 'Players', (v) => v.map((p) => (typeof p === 'string' ? p : [p.name, p.team ? `(${p.team})` : '', p.role && p.role !== 'player' ? `· ${titleCase(p.role)}` : ''].filter(Boolean).join(' '))).join('; ')],
  ['parallel', 'Parallel'],
  ['variant', 'Variant'],
  ['rookie', 'Rookie card', (v) => (v ? 'Yes' : 'No'), yes],
  ['autograph', 'Autograph', (v) => (v.type && v.type !== 'unknown' ? `Yes (${v.type})` : 'Yes'), (v) => v && v.present === true],
  ['relic', 'Relic / memorabilia', (v) => (v.type ? `Yes (${v.type})` : 'Yes'), (v) => v && v.present === true],
  ['serial', 'Serial numbered', (v) => serial(v), (v) => v && v.numbered === true],
  ['insert', 'Insert', () => 'Yes', yes],
  ['shortPrint', 'Short print', () => 'Yes', yes],
  ['holder', 'Holder', holderLabel],
  ['condition.estimate', 'Condition estimate'],
  ['condition.range', 'Estimated grade range', (v) => (Array.isArray(v) ? v.map(gradeNumber).join('–') : String(v))],
  ['condition.centering', 'Centering', (v) => [v.lr ? `${v.lr} L/R` : '', v.tb ? `${v.tb} T/B` : ''].filter(Boolean).join(' · '), (v) => v && (v.lr || v.tb)],
  ['condition.corners', 'Corners'],
  ['condition.edges', 'Edges'],
  ['condition.surface', 'Surface'],
  ['condition.defects', 'Defects', (v) => v.join(', ')],
  ['condition.note', 'Condition note'],
];
const SKIP_GENERIC = new Set(['grading']);

const humanize = (k) => String(k).replace(/([a-z])([A-Z])/g, '$1 $2').replace(/[_-]+/g, ' ').toLowerCase().replace(/^./, (c) => c.toUpperCase());

function genericText(v) {
  if (blank(v)) return '';
  if (typeof v === 'boolean') return v ? 'Yes' : 'No';
  if (Array.isArray(v)) return v.map(genericText).filter(Boolean).join(', ');
  if (typeof v === 'object') {
    if ('name' in v) return genericText(v.name);
    return Object.entries(v).filter(([, x]) => !blank(x)).map(([k, x]) => `${humanize(k)}: ${genericText(x)}`).join(' · ');
  }
  return String(v);
}

/** Attribute rows [{label, value}] for an item's details table (empty values skipped). */
export function attributeRows(item) {
  const a = (item && item.attributes) || {};
  const rows = [];
  if (item && isCardType(item.type)) {
    for (const [path, label, fmt, show] of SPORTS_CARD_FIELDS) {
      const v = get(a, path);
      if (show ? !show(v) : blank(v)) continue;
      const text = fmt ? fmt(v, a) : String(v);
      if (!blank(text)) rows.push({ label, value: text });
    }
    if (typeof a.year === 'number') rows.splice(rows.findIndex((r) => r.label === 'Year') + 1, 0, { label: 'Decade', value: decade(a.year) });
    // © year only when it differs from the set/season year (1993 Upper Deck printed "© 1992")
    if (typeof a.copyrightYear === 'number' && a.copyrightYear !== a.year) {
      const at = rows.findIndex((r) => r.label === 'Year');
      rows.splice(at < 0 ? rows.length : at + 1, 0, { label: 'Copyright', value: `© ${a.copyrightYear}` });
    }
    return rows;
  }
  for (const [k, v] of Object.entries(a)) {
    if (SKIP_GENERIC.has(k)) continue;
    const text = genericText(v);
    if (text) rows.push({ label: humanize(k), value: text });
  }
  return rows;
}

/** Feature flags shown as chips on the detail page. */
export function itemFlags(item) {
  const a = (item && item.attributes) || {};
  const f = [];
  if (a.rookie === true) f.push('rookie');
  if (a.autograph && a.autograph.present === true) f.push('auto');
  if (a.relic && a.relic.present === true) f.push('relic');
  if (a.serial && a.serial.numbered === true) f.push('numbered');
  if (a.insert === true) f.push('insert');
  if (a.shortPrint === true) f.push('sp');
  return f.map((k) => ({ key: k, label: k === 'numbered' && serial(a.serial) !== 'Numbered' ? serial(a.serial) : flagLabel(k) }));
}

const httpUrl = (u) => (typeof u === 'string' && /^https?:\/\//i.test(u) ? u : null);

/** Grading block, or null for raw cards. */
export function gradingInfo(item) {
  const g = item && item.attributes && item.attributes.grading;
  if (!g || g.graded !== true) return null;
  const sub = g.subgrades && typeof g.subgrades === 'object'
    ? Object.entries(g.subgrades).filter(([, v]) => typeof v === 'number').map(([k, v]) => ({ label: titleCase(k), value: gradeNumber(v) }))
    : [];
  return {
    company: g.company || '',
    grade: typeof g.grade === 'number' ? g.grade : null,
    gradeText: typeof g.grade === 'number' ? gradeNumber(g.grade) : '',
    label: g.gradeLabel || '',
    qualifier: g.qualifier || '',
    cert: g.certNumber ? String(g.certNumber) : '',
    verifyUrl: httpUrl(g.verifyUrl),
    autoGrade: typeof g.autoGrade === 'number' ? gradeNumber(g.autoGrade) : '',
    subgrades: sub,
  };
}

/** Valuation view model, or null when hidden / missing. */
export function valueInfo(item, index) {
  if (!siteOptions(index).valuesShown) return null;
  const val = item && item.valuation;
  const c = val && val.current;
  const history = (val && Array.isArray(val.history) ? val.history : []).filter((h) => typeof h.mid === 'number');
  if (!c && !history.length) return null;
  const points = history.map((h) => ({ asOf: h.asOf, mid: h.mid }));
  if (c && typeof c.mid === 'number') points.push({ asOf: c.asOf, mid: c.mid });
  points.sort((x, y) => (x.asOf < y.asOf ? -1 : x.asOf > y.asOf ? 1 : 0));
  const comps = (c && Array.isArray(c.comps) ? c.comps : []).map((x) => ({
    title: x.title, price: x.price, currency: x.currency || c.currency, date: x.date, venue: x.venue,
    kind: x.kind, grade: x.grade, url: httpUrl(x.url), match: x.match, sourceKey: x.sourceKey,
  })).sort((x, y) => String(y.date || '').localeCompare(String(x.date || '')));
  const arr = (v) => (Array.isArray(v) ? v : []);
  const sources = arr(c && c.sources).filter((x) => x && typeof x === 'object').map((x) => ({ ...x, url: httpUrl(x.url) }));
  const salesRaw = arr(c && c.sales).filter((x) => x && typeof x === 'object').map((x) => ({ ...x, url: httpUrl(x.url) }));
  const obj = (v) => (v && typeof v === 'object' && !Array.isArray(v) ? v : null);
  return {
    current: c || null,
    currency: (c && c.currency) || siteOptions(index).currency,
    points,
    comps,
    // expanded valuation; absent on records valued before it
    sources,
    sales: salesRaw.length ? salesRaw : comps, // older records: graph the comps
    salesFromComps: !salesRaw.length && comps.length > 0,
    trend: obj(c && c.trend),
    popularity: obj(c && c.popularity),
    method: (c && typeof c.method === 'string' && c.method) || '',
    basis: (c && c.basis) || null,
    gradeBasis: (c && c.gradeBasis) || '',
    expanded: Boolean(sources.length || salesRaw.length || obj(c && c.trend) || obj(c && c.popularity)),
  };
}

/** Public grading advice (published even when values are hidden; recommendation only with values), or null. */
export function gradingAdviceInfo(item) {
  const g = item && item.gradingAdvice;
  if (!g || typeof g !== 'object' || !GS_LABELS[g.status]) return null;
  return { ...g, label: GS_LABELS[g.status] };
}

/**
 * What the card page shows, section by section (booleans keep the view simple and testable):
 * {value, advice, sections:{value, sources, sales, trend, popularity, grading, comps}}
 */
export function cardSections(item, index) {
  const value = valueInfo(item, index);
  const advice = gradingAdviceInfo(item);
  const c = value && value.current;
  return {
    value,
    advice,
    sections: {
      value: Boolean(value),
      sources: Boolean(value && value.sources.length),
      sales: Boolean(value && (value.sales.length || (c && typeof c.mid === 'number'))),
      trend: Boolean(value && value.trend),
      popularity: Boolean(value && value.popularity),
      grading: Boolean(advice),
      comps: Boolean(value && value.comps.length),
    },
  };
}

// ------------------------------------------------------------------ stats

/** Copies by the value of `key`. */
function countBy(items, key) {
  const out = {};
  for (const e of items) if (e && e[key] != null && e[key] !== '') out[e[key]] = (out[e[key]] || 0) + copies(e);
  return out;
}

/** Stats view model from the index. */
export function statsModel(index) {
  const opts = siteOptions(index);
  const st = (index && index.stats) || {};
  const items = (index && index.items) || [];
  const byId = new Map(items.map((e) => [e.id, e]));
  const held = items.filter((e) => !isGone(e)); // as the server counts
  const count = st.count ?? held.length;
  const raw = (st.byGrader && st.byGrader.raw) || 0;
  const graded = Object.entries(st.byGrader || {}).reduce((n, [k, v]) => n + (k === 'raw' ? 0 : v), 0);
  const flagCount = (f) => held.filter((e) => (e.f || []).includes(f)).reduce((n, e) => n + copies(e), 0);
  const decades = Object.entries(st.byDecade || {}).sort(([a], [b]) => a.localeCompare(b)).map(([label, value]) => ({ label, value }));
  const graders = Object.entries(st.byGrader || {}).map(([k, v]) => ({ label: k === 'raw' ? 'Raw (ungraded)' : k, value: v, key: k }));
  return {
    count,
    valued: st.valued ?? 0,
    total: opts.totalShown && st.total ? st.total : null,
    graded,
    raw,
    rookies: flagCount('rookie'),
    autos: flagCount('auto'),
    bySport: st.bySport || {},
    byDecade: decades,
    byGrader: graders,
    bySet: st.bySet || {},
    byType: st.byType || {},
    top: opts.valuesShown ? (st.top || []).map((id) => byId.get(id)).filter(Boolean) : [],
    recent: (st.recent || []).map((id) => byId.get(id)).filter(Boolean).slice(0, 12),
    grading: countBy(held, 'gs'),
    candidates: countBy(held, 'gs')['should-grade'] || 0,
    popularity: opts.valuesShown && hasIndexKey(index, POP_KEY) ? countBy(held, POP_KEY) : {},
    trend: opts.valuesShown && hasIndexKey(index, TREND_KEY) ? countBy(held, TREND_KEY) : {},
    years: held.reduce((r, e) => (typeof e.year === 'number' ? [Math.min(r[0] ?? e.year, e.year), Math.max(r[1] ?? e.year, e.year)] : r), [null, null]),
  };
}

// ------------------------------------------------------------------ storefront-style listing / home

/** State with the sport row choice applied: one sport, or none (null = "All"). Other filters are kept. */
export function selectSport(state, value) {
  const s = normalizeState(state);
  const sel = { ...s.sel };
  if (value) sel.sport = [String(value)]; else delete sel.sport;
  return normalizeState({ ...s, sel });
}

const single = (s, k) => (s.sel[k] && s.sel[k].length === 1 ? s.sel[k][0] : null);

/** True for the "For sale / trade" view: exactly these two statuses are chosen. */
export function isOfferedView(q) {
  const chosen = new URLSearchParams(q || '').getAll(LISTING_KEY).sort().join();
  return chosen === 'for-sale,for-trade';
}

/**
 * Heading and breadcrumb for the listing: {title, crumbs:[{label, href|null}]} (last crumb = current page).
 * "All cards" › sport › team (only when exactly one is chosen); search adds “q”.
 */
export function listingHeading(state, index) {
  const s = normalizeState(state);
  const noun = presentTypes(index).every(isCardType) ? 'cards' : 'items';
  const sport = single(s, 'sport');
  const team = single(s, 'team');
  const player = single(s, 'player');
  const isPhillyOnly = phillyOnly(s, index);
  const all = (s.sel[PHILLY_KEY] || []).includes('all'); // the links keep the choice of the switch
  const crumbs = [{ label: 'Collection', href: galleryHref('', all) }];
  if (sport) crumbs.push({ label: sportName(sport), href: galleryHref(`sport=${encodeURIComponent(sport)}`, all) });
  if (team) crumbs.push({ label: team, href: galleryHref(`${sport ? `sport=${encodeURIComponent(sport)}&` : ''}team=${encodeURIComponent(team)}`, all) });
  let title;
  if (s.q) title = `Results for "${s.q}"`;
  else if (player && Object.keys(s.sel).filter(k => k !== 'philly').length <= 1) title = player;
  else if (team) title = team;
  else if (sport) title = `${sportName(sport)} ${noun}`;
  else if ((s.sel[LISTING_KEY] || []).slice().sort().join() === 'for-sale,for-trade') title = 'For sale / trade';
  else if (isPhillyOnly) title = 'Philly Sports Collection';
  else title = `All ${noun}`;
  if (s.q) crumbs.push({ label: `"${s.q}"`, href: null });
  crumbs[crumbs.length - 1] = { ...crumbs[crumbs.length - 1], href: null };
  return { title, crumbs };
}

/** True when the home sections (hero, shelves) show: something to show and no search / filter active. */
export function showHome(model) {
  return Boolean(model) && !model.filtered;
}

/**
 * Hero strip numbers for the home view: [{key, label, value, format}] plus a one-line lede.
 * Value total only when site.showValues allows a total.
 */
export function heroModel(index) {
  const opts = siteOptions(index);
  const m = statsModel(index);
  const noun = (n) => (n === 1 ? 'card' : 'cards');
  const sports = Object.entries(m.bySport || {}).filter(([, n]) => n > 0).length;
  const stats = [{ key: 'count', label: 'Cards', value: m.count, format: 'number' }];
  if (m.count) {
    if (sports) stats.push({ key: 'sports', label: sports === 1 ? 'Sport' : 'Sports', value: sports, format: 'number' });
    stats.push({ key: 'graded', label: 'Graded', value: m.graded, format: 'number' });
    if (m.rookies) stats.push({ key: 'rookies', label: 'Rookie cards', value: m.rookies, format: 'number' });
  }
  const [y0, y1] = m.years;
  let lede;
  if (!m.count) lede = 'The first cards are being photographed and catalogued. Check back soon.';
  else {
    lede = `${m.count.toLocaleString('en-US')} ${noun(m.count)}${sports > 1 ? ` across ${sports} sports` : ''}`;
    if (y0 != null) lede += y0 === y1 ? `, from ${y0}` : `, spanning ${y0}–${y1}`;
    lede += '.'; // the listing status stands in the section menu on every page
  }
  // the collection total is the headline figure (collectionValue), not one of these secondary stats
  return { title: opts.title, lede, stats, value: collectionValue(index), top: m.top.slice(0, 12), recent: m.recent, count: m.count };
}

/** Headline money: cents below 10,000 ("$17.57"), whole dollars with separators from 10,000 ("$12,345"). */
export function totalMoney(n, currency = 'USD') {
  if (typeof n !== 'number' || !Number.isFinite(n) || n <= 0) return '';
  return Math.abs(n) < 10000 ? money(n, currency, { cents: true }) : money(Math.round(n), currency);
}

/**
 * Total collection value for the home page (stats.total, the sum of the card valuations). Shown with
 * site.showValues "all" and "total"; null with "none", without a total, or when the total is 0.
 * {label, amount, mid, low, high, currency, range: "Range $14.14 – $22.90", valued, count,
 *  coverage: "10 of 10 cards valued", scope: "" | "Total of the 9 valued cards only; 1 not yet valued", asOf: "2026-12-12", asOfText: "As of Dec 12, 2026"}
 */
export function collectionValue(index) {
  const opts = siteOptions(index);
  const st = (index && index.stats) || {};
  const t = st.total;
  if (!opts.totalShown || !t || typeof t.mid !== 'number' || !(t.mid > 0)) return null;
  const currency = t.currency || opts.currency;
  const count = st.count ?? ((index && index.items) || []).length;
  const valued = st.valued ?? count;
  const lo = totalMoney(t.low, currency); const hi = totalMoney(t.high, currency);
  const asOf = opts.generatedAt ? String(opts.generatedAt).slice(0, 10) : null;
  return {
    label: 'Estimated collection value',
    amount: totalMoney(t.mid, currency),
    mid: t.mid, low: t.low ?? null, high: t.high ?? null, currency,
    range: lo && hi && lo !== hi ? `Range ${lo} – ${hi}` : '',
    valued, count,
    coverage: `${number(valued)} of ${number(count)} ${count === 1 ? 'card' : 'cards'} valued`,
    // the total sums valued cards only: say so whenever some are not valued yet
    scope: valued < count ? `Total of the ${number(valued)} valued ${valued === 1 ? 'card' : 'cards'} only; ${number(count - valued)} not yet valued` : '',
    asOf, asOfText: asOf ? `As of ${date(asOf)}` : '',
  };
}

/**
 * Value of the cards currently listed (filtered selection): sum of the index `v` (valuation mid of one copy) times the copies, without sold cards. Only with
 * site.showValues "all" (per-card values are not published otherwise). null when nothing listed is valued.
 * {count, valued, total, amount, text: "Value of these 4 cards: $12.34" (+ " (3 of 4 valued)" when some are not valued)}
 */
export function selectionValue(items, index) {
  const opts = siteOptions(index);
  if (!opts.valuesShown || !Array.isArray(items)) return null;
  const held = items.filter((e) => !isGone(e));
  let total = 0; let valued = 0; let currency = null;
  for (const e of held) if (typeof e.v === 'number' && e.v > 0) { total += e.v * copies(e); valued += copies(e); currency = currency || e.cur; }
  if (!valued) return null;
  total = Math.round(total * 100) / 100;
  const amount = totalMoney(total, currency || opts.currency);
  const n = held.reduce((sum, e) => sum + copies(e), 0);
  // a partly valued selection says how many cards the sum covers (unvalued cards add nothing, never "$0")
  const part = valued < n ? ` (${number(valued)} of ${number(n)} valued)` : '';
  return { count: n, valued, total, amount, text: `Estimated value of ${n === 1 ? 'this card' : `these ${number(n)} cards`}: ${amount}${part}` };
}

/** Breadcrumb for an item page: Collection › sport › title (sport links into the filtered gallery). */
export function itemCrumbs(entry) {
  const crumbs = [{ label: 'Collection', href: galleryHref('') }];
  if (entry && entry.sport) crumbs.push({ label: sportName(entry.sport), href: galleryHref(`sport=${encodeURIComponent(entry.sport)}`, !entry.philly) });
  crumbs.push({ label: (entry && entry.t) || 'Card', href: null });
  return crumbs;
}

// ------------------------------------------------------------------ misc

/** Document title for a view. */
export function docTitle(siteTitle, part) {
  return part ? `${part} - ${siteTitle} - PhillySports.com` : `${siteTitle} - PhillySports.com`;
}

/** "Updated Dec 12, 2026" from generatedAt. */
export function updatedText(index) {
  const g = index && index.generatedAt;
  return g ? `Updated ${date(String(g).slice(0, 10))}` : '';
}

export { VALUE_BUCKETS };
