// Facets, search and sorting for collection.json items. Pure functions, no DOM; safe in node.
//
// Item shape: {id, type, t, st, sport, year, set, num, pl[], team, f[], gr{c,g}, v, vl, vh, cur, added, q}.
// Other shapes work by passing opts.get(item, key) -> value | value[] .
//
// State shape (all keys optional):
//   { q: 'griffey rc',                    // token-AND search over item.q
//     sort: 'value', dir: 'desc',         // sort key + direction (dir defaults per key)
//     sel:   { sport: ['baseball'], flags: ['rookie','auto'], grader: ['raw'] },  // value/decade/flags facets
//     range: { year: [1980, 1989], value: [100, null], grade: [9, 10] } }        // inclusive; null = open
//
// Semantics: OR within a value/decade facet, AND within the flags facet, AND across facets.
// Facet counts are disjunctive: each facet is counted over items matching every OTHER facet
// (plus search and ranges), so choosing "baseball" still shows how many basketball cards exist.

import { decade as decadeOf } from './format.js';

/** Default facets (mirror config/item-types/sports-card.json "facets"). */
export const DEFAULT_FACETS = [
  { key: 'sport', label: 'Sport', kind: 'value' },
  { key: 'year', label: 'Year', kind: 'range' },
  { key: 'decade', label: 'Decade', kind: 'decade' },
  { key: 'set', label: 'Set', kind: 'value' },
  { key: 'player', label: 'Player', kind: 'value' },
  { key: 'team', label: 'Team', kind: 'value' },
  { key: 'grader', label: 'Grader', kind: 'value' },
  { key: 'grade', label: 'Grade', kind: 'range' },
  { key: 'flags', label: 'Features', kind: 'flags' },
  { key: 'value', label: 'Value', kind: 'range' },
];

export const SORTS = {
  value: { label: 'Value', dir: 'desc' },
  year: { label: 'Year', dir: 'asc' },
  player: { label: 'Player', dir: 'asc' },
  set: { label: 'Set', dir: 'asc' },
  addedAt: { label: 'Recently added', dir: 'desc' },
  grade: { label: 'Grade', dir: 'desc' },
  title: { label: 'Title', dir: 'asc' },
  popularity: { label: 'Popularity', dir: 'desc' },
  ask: { label: 'Asking price', dir: 'asc' },
};
export const DEFAULT_SORT = 'value';

/** Normalise text for search: lowercase, strip accents, keep letters/digits. */
export function normalizeText(s) {
  return String(s ?? '').normalize('NFKD').replace(/[̀-ͯ]/g, '').toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ').trim();
}
export function tokenize(q) {
  const n = normalizeText(q);
  return n ? Array.from(new Set(n.split(' '))) : [];
}

/** Built-in accessor for index items. Returns a scalar, an array, or null. */
export function getIndexValue(item, key) {
  switch (key) {
    case 'sport': return item.sport ?? null;
    case 'year': return item.year ?? null;
    case 'decade': return decadeOf(item.year);
    case 'set': return item.set ?? null;
    case 'player': return item.pl || [];
    case 'team': return item.team ?? null;
    case 'grader': return item.gr && item.gr.c ? item.gr.c : 'raw';
    case 'grade': return item.gr ? (item.gr.g ?? null) : null;
    case 'flags': return item.f || [];
    case 'value': return item.v ?? null;
    case 'type': return item.type ?? null;
    case 'added': return item.added ?? null;
    case 'owner': return item.ownerUsername ?? null;
    case 'philly': return item.philly ? 'yes' : 'no';
    case 'q': return item.q ?? [item.t, item.st, ...(item.pl || []), item.set, item.team].filter(Boolean).join(' ');
    case 'title': return item.t ?? '';
    case 'popularity': return POP_RANK[item.pop] ?? null;
    default: return item[key] ?? null;
  }
}

/** Index `pop` level -> sortable rank (unknown / missing -> null, sorts last). */
export const POP_RANK = { low: 1, moderate: 2, high: 3, 'very high': 4 };

const asArray = (v) => (Array.isArray(v) ? v : v == null || v === '' ? [] : [v]);

function facetKind(key, facets) {
  const f = facets.find((x) => x.key === key);
  return f ? f.kind : null;
}

/** Empty, normalised state. */
export function emptyState() {
  return { q: '', sort: DEFAULT_SORT, dir: SORTS[DEFAULT_SORT].dir, sel: {}, range: {} };
}

/** Normalise any partial state (drops empty selections and open ranges). */
export function normalizeState(s = {}) {
  const out = emptyState();
  out.q = typeof s.q === 'string' ? s.q.trim() : '';
  if (s.sort && SORTS[s.sort]) out.sort = s.sort;
  out.dir = s.dir === 'asc' || s.dir === 'desc' ? s.dir : SORTS[out.sort].dir;
  for (const [k, v] of Object.entries(s.sel || {})) {
    const arr = asArray(v).map(String).filter((x) => x !== '');
    if (arr.length) out.sel[k] = Array.from(new Set(arr));
  }
  for (const [k, v] of Object.entries(s.range || {})) {
    if (!Array.isArray(v)) continue;
    const lo = v[0] == null || v[0] === '' || Number.isNaN(Number(v[0])) ? null : Number(v[0]);
    const hi = v[1] == null || v[1] === '' || Number.isNaN(Number(v[1])) ? null : Number(v[1]);
    if (lo != null || hi != null) out.range[k] = [lo, hi];
  }
  return out;
}

// Normalised search text per item object, keyed by the raw text it was built from, so a changed
// item (or a different accessor) re-normalises and results stay identical to the uncached path.
const hayCache = new WeakMap(); // item -> {raw, hay}

/** ` normalised search text ` of an item (cached per item object). */
export function searchText(item, get = getIndexValue) {
  const raw = get(item, 'q');
  const cacheable = item !== null && typeof item === 'object';
  if (cacheable) {
    const c = hayCache.get(item);
    if (c && c.raw === raw) return c.hay;
  }
  const hay = ` ${normalizeText(raw)} `;
  if (cacheable && (raw == null || typeof raw === 'string')) hayCache.set(item, { raw, hay });
  return hay;
}

/** Search: every query token must occur (as a substring) in the item's search text. */
export function matchesSearch(item, tokens, get = getIndexValue) {
  if (!tokens.length) return true;
  const hay = searchText(item, get);
  return tokens.every((t) => hay.includes(t));
}

function matchesSel(item, key, values, kind, get) {
  if (!values || !values.length) return true;
  const have = asArray(get(item, key)).map(String);
  if (kind === 'flags') return values.every((v) => have.includes(v));
  return values.some((v) => have.includes(v));
}

function matchesRange(item, key, r, get) {
  if (!r) return true;
  const [lo, hi] = r;
  if (lo == null && hi == null) return true;
  const v = get(item, key);
  if (typeof v !== 'number' || !Number.isFinite(v)) return false; // unknown values fail an active range
  if (lo != null && v < lo) return false;
  if (hi != null && v > hi) return false;
  return true;
}

/**
 * Predicate for one item. `skip` names a facet to ignore (used for disjunctive counts).
 */
export function matches(item, state, opts = {}, skip = null) {
  const get = opts.get || getIndexValue;
  const facets = opts.facets || DEFAULT_FACETS;
  const tokens = opts._tokens || tokenize(state.q);
  if (!matchesSearch(item, tokens, get)) return false;
  for (const [k, vals] of Object.entries(state.sel || {})) {
    if (k === skip) continue;
    if (!matchesSel(item, k, vals, facetKind(k, facets) || 'value', get)) return false;
  }
  for (const [k, r] of Object.entries(state.range || {})) {
    if (k === skip) continue;
    if (!matchesRange(item, k, r, get)) return false;
  }
  return true;
}

/** Filter without sorting. */
export function applyFilters(items, state, opts = {}) {
  const s = normalizeState(state);
  const o = { ...opts, _tokens: tokenize(s.q) };
  return items.filter((it) => matches(it, s, o));
}

const collator = typeof Intl !== 'undefined' ? new Intl.Collator('en', { numeric: true, sensitivity: 'base' }) : null;
const cmpStr = (a, b) => (collator ? collator.compare(a, b) : String(a).localeCompare(String(b)));

function sortValue(item, key, get) {
  switch (key) {
    case 'value': return get(item, 'value');
    case 'year': return get(item, 'year');
    case 'grade': return get(item, 'grade');
    case 'player': { const p = asArray(get(item, 'player')); return p.length ? String(p[0]) : null; }
    case 'set': { const s = get(item, 'set'); return s == null ? null : `${s}\u0000${item.num ?? ''}`; }
    case 'addedAt': return get(item, 'added');
    case 'title': return get(item, 'title');
    default: return get(item, key);
  }
}

/**
 * Sort a copy. Missing values always sort last (either direction).
 * Ties break on title then id, so the order is stable and deterministic.
 */
export function sortItems(items, sort = DEFAULT_SORT, dir, opts = {}) {
  const get = opts.get || getIndexValue;
  const key = SORTS[sort] ? sort : (sort || DEFAULT_SORT);
  const d = dir === 'asc' || dir === 'desc' ? dir : (SORTS[key] ? SORTS[key].dir : 'asc');
  const sign = d === 'asc' ? 1 : -1;
  const decorated = items.map((it) => ({ it, k: sortValue(it, key, get) }));
  decorated.sort((a, b) => {
    const an = a.k == null || a.k === ''; const bn = b.k == null || b.k === '';
    if (an !== bn) return an ? 1 : -1;
    if (!an) {
      const c = typeof a.k === 'number' && typeof b.k === 'number' ? a.k - b.k : cmpStr(String(a.k), String(b.k));
      if (c !== 0) return c * sign;
    }
    const t = cmpStr(String(get(a.it, 'title') ?? ''), String(get(b.it, 'title') ?? ''));
    if (t !== 0) return t;
    return String(a.it.id ?? '').localeCompare(String(b.it.id ?? ''));
  });
  return decorated.map((x) => x.it);
}

/**
 * Facet counts and range bounds.
 * Returns { counts: {key: [{v, n}]}, bounds: {key: {min, max}} }.
 * Value lists are sorted by count desc then value; decade lists by value asc.
 * Selected values are always present (n may be 0) so they can be cleared.
 */
export function facetCounts(items, state, opts = {}) {
  const s = normalizeState(state);
  const get = opts.get || getIndexValue;
  const facets = opts.facets || DEFAULT_FACETS;
  const o = { ...opts, get, facets, _tokens: tokenize(s.q) };
  const counts = {}; const bounds = {};
  for (const f of facets) {
    const pool = items.filter((it) => matches(it, s, o, f.key));
    if (f.kind === 'range') {
      let min = null; let max = null;
      for (const it of pool) {
        const v = get(it, f.key);
        if (typeof v !== 'number' || !Number.isFinite(v)) continue;
        if (min == null || v < min) min = v;
        if (max == null || v > max) max = v;
      }
      bounds[f.key] = { min, max };
      continue;
    }
    const m = new Map();
    for (const it of pool) {
      for (const v of new Set(asArray(get(it, f.key)).map(String))) m.set(v, (m.get(v) || 0) + 1);
    }
    for (const v of s.sel[f.key] || []) if (!m.has(v)) m.set(v, 0);
    const list = Array.from(m, ([v, n]) => ({ v, n }));
    if (f.kind === 'decade') list.sort((a, b) => cmpStr(a.v, b.v));
    else list.sort((a, b) => b.n - a.n || cmpStr(a.v, b.v));
    counts[f.key] = list;
  }
  return { counts, bounds };
}

/** Everything a gallery needs in one call. */
export function query(items, state, opts = {}) {
  const s = normalizeState(state);
  const filtered = applyFilters(items, s, opts);
  return {
    state: s,
    items: sortItems(filtered, s.sort, s.dir, opts),
    total: items.length,
    count: filtered.length,
    ...facetCounts(items, s, opts),
  };
}

/** Copies of an entry (1 when nothing is recorded). */
export const copies = (item) => (item && item.qty > 1 ? item.qty : 1);

/** Sum of value (v / vl / vh) over items. */
export function totals(items, get = getIndexValue) {
  let low = 0; let mid = 0; let high = 0; let valued = 0;
  for (const it of items) {
    const v = get(it, 'value');
    if (typeof v !== 'number') continue;
    valued++; mid += v; low += it.vl ?? v; high += it.vh ?? v;
  }
  return { count: items.length, valued, low, mid, high };
}

// ---------------------------------------------------------------- URL state
// Encoding (hash query string, see router.js):
//   q=<text>  sort=<key>  dir=asc|desc (only when not the key's default)
//   <valueFacet>=<v> repeated, e.g. sport=baseball&sport=hockey
//   <rangeFacet>=<lo>..<hi>, either side may be empty: value=100..  year=..1989
// Sort is omitted when it is the default ("value" desc).

/** Serialise state -> "q=...&sport=...". Keys are emitted in a stable order. */
export function stateToQuery(state, opts = {}) {
  const s = normalizeState(state);
  const p = new URLSearchParams();
  if (s.q) p.append('q', s.q);
  if (s.sort !== DEFAULT_SORT || s.dir !== SORTS[DEFAULT_SORT].dir) {
    p.append('sort', s.sort);
    if (s.dir !== SORTS[s.sort].dir) p.append('dir', s.dir);
  }
  for (const k of Object.keys(s.sel).sort()) for (const v of s.sel[k]) p.append(k, v);
  for (const k of Object.keys(s.range).sort()) {
    const [lo, hi] = s.range[k];
    p.append(k, `${lo ?? ''}..${hi ?? ''}`);
  }
  return p.toString();
}

/** Parse "q=...&sport=..." (or URLSearchParams / plain object) back into a normalised state. */
export function stateFromQuery(input, opts = {}) {
  const facets = opts.facets || DEFAULT_FACETS;
  const p = input instanceof URLSearchParams ? input
    : typeof input === 'string' ? new URLSearchParams(input.replace(/^[?#]/, ''))
      : new URLSearchParams(Object.entries(input || {}).flatMap(([k, v]) => asArray(v).map((x) => [k, x])));
  const st = { q: p.get('q') || '', sort: p.get('sort') || undefined, dir: p.get('dir') || undefined, sel: {}, range: {} };
  const known = new Map(facets.map((f) => [f.key, f.kind]));
  for (const key of new Set(p.keys())) {
    if (key === 'q' || key === 'sort' || key === 'dir') continue;
    const vals = p.getAll(key);
    const kind = known.get(key);
    if (kind === 'range' || (!kind && vals.length === 1 && /^-?[\d.]*\.\.-?[\d.]*$/.test(vals[0]))) {
      const m = String(vals[0]).match(/^(-?\d*\.?\d*)\.\.(-?\d*\.?\d*)$/);
      if (m) st.range[key] = [m[1] === '' ? null : Number(m[1]), m[2] === '' ? null : Number(m[2])];
    } else if (kind) {
      st.sel[key] = vals;
    }
  }
  return normalizeState(st);
}

/** True when nothing is filtered (search, selections, ranges all empty). */
export function isFiltered(state) {
  const s = normalizeState(state);
  return Boolean(s.q) || Object.keys(s.sel).length > 0 || Object.keys(s.range).length > 0;
}

/** Immutable helpers for UI code. */
export function toggleValue(state, key, value) {
  const s = normalizeState(state);
  const cur = new Set(s.sel[key] || []);
  if (cur.has(String(value))) cur.delete(String(value)); else cur.add(String(value));
  return normalizeState({ ...s, sel: { ...s.sel, [key]: [...cur] } });
}
export function setRange(state, key, lo, hi) {
  const s = normalizeState(state);
  return normalizeState({ ...s, range: { ...s.range, [key]: [lo, hi] } });
}
export function clearFacet(state, key) {
  const s = normalizeState(state);
  const sel = { ...s.sel }; const range = { ...s.range };
  delete sel[key]; delete range[key];
  return normalizeState({ ...s, sel, range });
}

/** Neighbours of id within a (sorted) list, for detail prev/next. */
export function neighbours(list, id) {
  const i = list.findIndex((x) => x.id === id);
  if (i < 0) return { index: -1, prev: null, next: null };
  return { index: i, prev: list[i - 1] || null, next: list[i + 1] || null };
}

// ---------------------------------------------------------------- value buckets
// collection.json facets.value is a list of buckets [{v: lowerBound, n}] with these lower bounds
// (present only when site.showValues is "all"). Bucket i covers [b[i], b[i+1]).
export const VALUE_BUCKETS = [0, 10, 25, 50, 100, 250, 500, 1000, 2500, 5000, 10000];

/** Lower bound of the bucket holding v, or null. */
export function valueBucket(v, bounds = VALUE_BUCKETS) {
  if (typeof v !== 'number' || !Number.isFinite(v) || v < bounds[0]) return null;
  let b = bounds[0];
  for (const x of bounds) if (v >= x) b = x;
  return b;
}

/** Range [lo, hi] for a bucket lower bound (hi null for the top bucket); hi is inclusive-safe (next bound - 0.01). */
export function bucketRange(lo, bounds = VALUE_BUCKETS) {
  const i = bounds.indexOf(Number(lo));
  if (i < 0) return [Number(lo), null];
  return [bounds[i], i + 1 < bounds.length ? bounds[i + 1] - 0.01 : null];
}

/** Disjunctive bucket counts for the value facet: [{v: lowerBound, n}] over items matching every other filter. */
export function bucketCounts(items, state, opts = {}) {
  const s = normalizeState(state);
  const get = opts.get || getIndexValue;
  const o = { ...opts, get, facets: opts.facets || DEFAULT_FACETS, _tokens: tokenize(s.q) };
  const bounds = opts.bounds || VALUE_BUCKETS;
  const counts = new Map(bounds.map((b) => [b, 0]));
  for (const it of items) {
    if (!matches(it, s, o, 'value')) continue;
    const b = valueBucket(get(it, 'value'), bounds);
    if (b != null) counts.set(b, counts.get(b) + 1);
  }
  return bounds.map((b) => ({ v: b, n: counts.get(b) }));
}
