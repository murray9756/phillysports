// Tiny SVG chart builders. They return markup strings; pure, safe in node.
// Colours come from CSS (classes .chart-*), so charts follow the theme.

import { esc } from './dom.js';
import { money, number } from './format.js';

/** Round a maximum up to a "nice" axis value (1, 2, 2.5, 5 x 10^n). */
export function niceMax(v) {
  if (!(v > 0)) return 1;
  const p = 10 ** Math.floor(Math.log10(v));
  for (const m of [1, 2, 2.5, 5, 10]) if (v <= m * p) return m * p;
  return 10 * p;
}

export function scaleLinear([d0, d1], [r0, r1]) {
  const k = d1 === d0 ? 0 : (r1 - r0) / (d1 - d0);
  return (v) => r0 + (v - d0) * k;
}

export function formatValue(v, fmt = 'number', currency = 'USD') {
  if (typeof fmt === 'function') return fmt(v);
  if (fmt === 'money') return money(v, currency, { compact: true, zero: true });
  return number(v);
}

/**
 * Normalise bar data: [{label, value}] or {label: value}. Sorted desc unless sort:false.
 * Extra rows beyond maxBars are folded into one "Other" row.
 */
export function prepareBars(data, { maxBars = 12, sort = true, otherLabel = 'Other' } = {}) {
  let rows = Array.isArray(data) ? data.map((d) => ({ ...d, value: Number(d.value) || 0 }))
    : Object.entries(data || {}).map(([label, value]) => ({ label, value: Number(value) || 0 }));
  if (sort) rows.sort((a, b) => b.value - a.value || String(a.label).localeCompare(String(b.label)));
  if (rows.length > maxBars) {
    const rest = rows.slice(maxBars - 1);
    rows = rows.slice(0, maxBars - 1);
    rows.push({ label: otherLabel, value: rest.reduce((s, r) => s + r.value, 0), other: true });
  }
  return rows;
}

/**
 * Horizontal bar chart as HTML (label | bar | value). Accessible: a <ul> list; bars are decorative.
 * barChart([{label:'baseball', value: 400}], {format:'number'|'money'|fn, currency, maxBars, interactive})
 */
export function barChart(data, opts = {}) {
  const rows = prepareBars(data, opts);
  if (!rows.length) return '<p class="chart-empty">No data</p>';
  const max = Math.max(...rows.map((r) => r.value), 0) || 1;
  const items = rows.map((r, i) => {
    const pct = Math.max(0, (r.value / max) * 100);
    const val = esc(formatValue(r.value, opts.format, opts.currency));
    const lbl = esc(r.displayLabel ?? r.label);
    const tag = opts.interactive && !r.other ? 'button' : 'div';
    const attrs = tag === 'button' ? ` type="button" data-index="${i}" data-label="${esc(r.label)}" aria-label="${lbl}: ${val}"` : '';
    return `<li class="chart-bar${r.other ? ' chart-bar--other' : ''}"><${tag} class="chart-bar__row"${attrs}>`
      + `<span class="chart-bar__label">${lbl}</span>`
      + `<span class="chart-bar__track" aria-hidden="true"><span class="chart-bar__fill" style="--cc-pct:${pct.toFixed(2)}%"></span></span>`
      + `<span class="chart-bar__value">${val}</span></${tag}></li>`;
  }).join('');
  return `<ul class="chart-bars" role="list">${items}</ul>`;
}

/** Parse sparkline input: numbers, or [{x|asOf|date, y|mid|value}]. Returns [{x, y}] with numeric x. */
export function normalizePoints(points = []) {
  return points.map((p, i) => {
    if (typeof p === 'number') return { x: i, y: p };
    const xr = p.x ?? p.asOf ?? p.date ?? i;
    const x = typeof xr === 'number' ? xr : Date.parse(/^\d{4}-\d{2}-\d{2}$/.test(xr) ? `${xr}T12:00:00Z` : xr);
    const y = p.y ?? p.mid ?? p.value ?? null;
    return { x: Number.isFinite(x) ? x : i, y: typeof y === 'number' ? y : null, raw: p };
  }).filter((p) => p.y != null).sort((a, b) => a.x - b.x);
}

/** SVG path "M x y L x y ..." for points scaled to w x h with padding. */
export function linePath(pts, w, h, pad = 3) {
  if (!pts.length) return '';
  const xs = pts.map((p) => p.x); const ys = pts.map((p) => p.y);
  let [y0, y1] = [Math.min(...ys), Math.max(...ys)];
  if (y0 === y1) { y0 -= 1; y1 += 1; }
  const sx = scaleLinear([Math.min(...xs), Math.max(...xs)], [pad, w - pad]);
  const sy = scaleLinear([y0, y1], [h - pad, pad]);
  const one = pts.length === 1;
  return pts.map((p, i) => `${i ? 'L' : 'M'}${(one ? w / 2 : sx(p.x)).toFixed(1)} ${sy(p.y).toFixed(1)}`).join(' ');
}

/**
 * Sparkline SVG string. sparkline(points, {width:120, height:32, label, area:true, band:[[low,high]...]})
 * The last point gets a dot. Returns '' for no points.
 */
export function sparkline(points, { width = 120, height = 32, label = '', area = true } = {}) {
  const pts = normalizePoints(points);
  if (!pts.length) return '';
  const d = linePath(pts, width, height);
  const last = d.split(/[ML]/).filter(Boolean).pop().trim().split(' ');
  const trend = pts.length > 1 ? Math.sign(pts[pts.length - 1].y - pts[0].y) : 0;
  const areaPath = area && pts.length > 1 ? `<path class="chart-spark__area" d="${d} L${last[0]} ${height} L${d.split(' ')[0].slice(1)} ${height} Z"/>` : '';
  return `<svg class="chart-spark" data-trend="${trend > 0 ? 'up' : trend < 0 ? 'down' : 'flat'}" viewBox="0 0 ${width} ${height}" width="${width}" height="${height}" role="img" aria-label="${esc(label)}" preserveAspectRatio="none">`
    + `${areaPath}<path class="chart-spark__line" d="${d}" vector-effect="non-scaling-stroke"/>`
    + `<circle class="chart-spark__dot" cx="${last[0]}" cy="${last[1]}" r="2.5"/></svg>`;
}

// ------------------------------------------------------------------ sales scatter helpers (sc-sales-chart)
// All pure. Dates are plain YYYY-MM-DD strings; they map to UTC noon so a day never shifts by time zone.

export const DAY_MS = 86400000;
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** 'YYYY-MM-DD' (or a longer ISO string) -> ms at UTC noon of that day; null when not a date. */
export function dayMs(s) {
  if (typeof s !== 'string') return null;
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(s);
  if (!m) return null;
  const t = Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]), 12);
  return Number.isFinite(t) ? t : null;
}

/** Median of the finite numbers in a list (null for none). */
export function median(values) {
  const v = (values || []).filter((x) => typeof x === 'number' && Number.isFinite(x)).sort((a, b) => a - b);
  if (!v.length) return null;
  const mid = Math.floor(v.length / 2);
  return v.length % 2 ? v[mid] : (v[mid - 1] + v[mid]) / 2;
}

/** Linear-interpolated quantile q (0..1) of the finite numbers in a list (null for none). */
export function quantile(values, q) {
  const v = (values || []).filter((x) => typeof x === 'number' && Number.isFinite(x)).sort((a, b) => a - b);
  if (!v.length) return null;
  const pos = Math.min(1, Math.max(0, q)) * (v.length - 1);
  const lo = Math.floor(pos); const hi = Math.ceil(pos);
  return v[lo] + (v[hi] - v[lo]) * (pos - lo);
}

/**
 * "Nice" linear ticks covering [min, max] with about `count` intervals.
 * Returns {min, max, step, ticks}. A zero span is widened around the value.
 */
export function niceTicks(min, max, count = 5) {
  let lo = Number(min); let hi = Number(max);
  if (!Number.isFinite(lo) || !Number.isFinite(hi)) return { min: 0, max: 1, step: 1, ticks: [0, 1] };
  if (lo > hi) [lo, hi] = [hi, lo];
  if (lo === hi) { const pad = Math.abs(lo) * 0.1 || 1; lo -= pad; hi += pad; }
  const raw = (hi - lo) / Math.max(1, count);
  const p = 10 ** Math.floor(Math.log10(raw));
  let step = 10 * p;
  for (const m of [1, 2, 2.5, 5, 10]) if (raw <= m * p) { step = m * p; break; }
  const n0 = Math.floor(lo / step + 1e-9); const n1 = Math.ceil(hi / step - 1e-9);
  const ticks = [];
  for (let n = n0; n <= n1; n++) ticks.push(Number((n * step).toFixed(10)));
  return { min: ticks[0], max: ticks[ticks.length - 1], step, ticks };
}

const TIME_STEPS = [
  { unit: 'day', n: 1 }, { unit: 'day', n: 2 }, { unit: 'day', n: 7 }, { unit: 'day', n: 14 },
  { unit: 'month', n: 1 }, { unit: 'month', n: 2 }, { unit: 'month', n: 3 }, { unit: 'month', n: 6 },
  { unit: 'year', n: 1 }, { unit: 'year', n: 2 }, { unit: 'year', n: 5 }, { unit: 'year', n: 10 },
];
const approxMs = (s) => s.n * (s.unit === 'day' ? DAY_MS : s.unit === 'month' ? 30.44 * DAY_MS : 365.25 * DAY_MS);

/**
 * Date ticks between t0 and t1 (ms) with at most maxTicks labels: [{t, label}].
 * Steps: days (1, 2, 7, 14), months (1, 2, 3, 6), years (1, 2, 5, 10). Labels: "Mar 5" (days),
 * "Mar" with the year on January and on the first tick ("Jan 2026"), "2026" (years). UTC.
 */
export function timeTicks(t0, t1, maxTicks = 6) {
  if (!Number.isFinite(t0) || !Number.isFinite(t1)) return [];
  if (t0 > t1) [t0, t1] = [t1, t0];
  const max = Math.max(1, maxTicks);
  let best = [];
  // smallest step whose real tick count fits (approximate spans would skip a fitting step)
  for (const step of TIME_STEPS) {
    if ((t1 - t0) / approxMs(step) > max * 2 + 2) continue; // far too dense, skip generating
    const ticks = stepTicks(t0, t1, step);
    if (ticks.length <= max) return ticks.length ? ticks : best.slice(0, max);
    best = ticks;
  }
  return best.slice(0, max);
}

function stepTicks(t0, t1, step) {
  const out = [];
  const d0 = new Date(t0);
  let y = d0.getUTCFullYear(); let mo = d0.getUTCMonth(); const day = d0.getUTCDate();
  let t;
  if (step.unit === 'day') {
    t = Date.UTC(y, mo, day, 12);
    if (step.n === 7 || step.n === 14) { const wd = new Date(t).getUTCDay(); t += ((8 - wd) % 7) * DAY_MS; } // Mondays
    if (t < t0) t += step.n * DAY_MS;
    for (; t <= t1 && out.length < 400; t += step.n * DAY_MS) {
      const d = new Date(t);
      out.push({ t, label: `${MONTHS[d.getUTCMonth()]} ${d.getUTCDate()}` });
    }
  } else if (step.unit === 'month') {
    mo = Math.ceil(mo / step.n) * step.n;
    for (let i = 0; i < 400; i++, mo += step.n) {
      t = Date.UTC(y, mo, 1, 12);
      if (t > t1) break;
      if (t < t0) continue;
      const d = new Date(t);
      const m = d.getUTCMonth();
      out.push({ t, label: m === 0 || !out.length ? `${MONTHS[m]} ${d.getUTCFullYear()}` : MONTHS[m] });
    }
  } else {
    y = Math.ceil(y / step.n) * step.n;
    for (let i = 0; i < 400; i++, y += step.n) {
      t = Date.UTC(y, 0, 1, 12);
      if (t > t1) break;
      if (t >= t0) out.push({ t, label: String(y) });
    }
  }
  return out;
}

/**
 * Theil–Sen line through [{x, y}] (median of pairwise slopes; intercept = median(y − slope·x)).
 * Returns {slope, intercept} or null with fewer than 2 points or no x spread.
 */
export function theilSen(points) {
  const pts = (points || []).filter((p) => Number.isFinite(p.x) && Number.isFinite(p.y));
  if (pts.length < 2) return null;
  const slopes = [];
  for (let i = 0; i < pts.length; i++) {
    for (let j = i + 1; j < pts.length; j++) {
      const dx = pts[j].x - pts[i].x;
      if (dx !== 0) slopes.push((pts[j].y - pts[i].y) / dx);
    }
  }
  if (!slopes.length) return null;
  const slope = median(slopes);
  const intercept = median(pts.map((p) => p.y - slope * p.x));
  return { slope, intercept };
}

/**
 * Normalise valuation sales for the scatter.
 * prepareSales(sales, {currency, sources, maxSeries:3}) ->
 *   {points:[{i, t, date, price, title, venue, url, grade, kind, sold, match, exact, sourceKey, series}],
 *    series:[{key, label, slot (1..maxSeries | 'other'), count}], skipped:{noDate, otherCurrency, noPrice}}
 * Series follow the order of `sources` (then first appearance); the first maxSeries get their own colour
 * slot, the rest share "other" (a scatter cannot keep more hues apart). Only http(s) URLs are kept.
 */
export function prepareSales(sales, { currency = null, sources = [], maxSeries = 3 } = {}) {
  const skipped = { noDate: 0, otherCurrency: 0, noPrice: 0 };
  const labels = new Map();
  for (const s of sources || []) if (s && s.source) labels.set(s.source, s.label || s.source);
  const order = [...labels.keys()];
  const pts = [];
  (sales || []).forEach((s, i) => {
    if (!s || typeof s.price !== 'number' || !(s.price > 0)) { skipped.noPrice++; return; }
    if (currency && s.currency && String(s.currency).toUpperCase() !== String(currency).toUpperCase()) { skipped.otherCurrency++; return; }
    const t = dayMs(s.date);
    if (t == null) { skipped.noDate++; return; }
    const key = s.sourceKey || (s.venue ? `venue:${s.venue}` : 'other');
    if (!order.includes(key)) order.push(key);
    const kind = s.kind || 'sold';
    pts.push({
      i, t, date: String(s.date).slice(0, 10), price: s.price, title: s.title || '', venue: s.venue || '',
      url: typeof s.url === 'string' && /^https?:\/\//i.test(s.url) ? s.url : null, grade: s.grade || null,
      kind, sold: kind === 'sold', match: s.match || 'exact', exact: (s.match || 'exact') === 'exact', sourceKey: key,
      // flag: "below-min" | "outlier" -> shown muted, never counted
      excluded: typeof s.excluded === 'string' && s.excluded ? s.excluded : null,
    });
  });
  const used = order.filter((k) => pts.some((p) => p.sourceKey === k));
  const series = used.map((key, n) => ({
    key,
    label: labels.get(key) || (key.startsWith('venue:') ? key.slice(6) : key === 'other' ? 'Other' : key),
    slot: n < maxSeries ? n + 1 : 'other',
    count: pts.filter((p) => p.sourceKey === key && !p.excluded).length,
  }));
  const slotOf = new Map(series.map((s) => [s.key, s.slot]));
  for (const p of pts) p.series = slotOf.get(p.sourceKey);
  pts.sort((a, b) => a.t - b.t || a.price - b.price);
  return { points: pts, series, skipped };
}

export const SALES_RANGES = { '90d': 90, '1y': 365, all: null };

/** Points inside a range ('90d' | '1y' | 'all') ending at anchor (ms; default: latest point). */
export function rangeFilter(points, range = 'all', anchor = null) {
  const days = SALES_RANGES[range];
  if (!days || !points || !points.length) return points ? points.slice() : [];
  const end = Number.isFinite(anchor) ? anchor : Math.max(...points.map((p) => p.t));
  const start = end - days * DAY_MS;
  return points.filter((p) => p.t >= start && p.t <= end + DAY_MS);
}

/**
 * Trend summary of the sold, exact-match points: {line:{slope, intercept}|null, band:[p25, p75]|null, median, n}.
 * Line needs >= 3 points spanning >= 14 days; band needs >= 4 points.
 */
export function salesTrend(points) {
  const base = (points || []).filter((p) => p.sold && p.exact && !p.excluded);
  const prices = base.map((p) => p.price);
  const span = base.length ? Math.max(...base.map((p) => p.t)) - Math.min(...base.map((p) => p.t)) : 0;
  return {
    n: base.length,
    median: median(prices),
    line: base.length >= 3 && span >= 14 * DAY_MS ? theilSen(base.map((p) => ({ x: p.t, y: p.price }))) : null,
    band: base.length >= 4 ? [quantile(prices, 0.25), quantile(prices, 0.75)] : null,
  };
}

const SHAPES = { 1: 'circle', 2: 'square', 3: 'triangle', other: 'diamond' };
/** Marker shape per series slot (secondary encoding next to colour). */
export function seriesShape(slot) { return SHAPES[slot] || 'diamond'; }

/** SVG markup for one marker centred at (x, y) with radius r. */
export function markerSvg(shape, x, y, r, attrs = '') {
  const f = (n) => n.toFixed(1);
  switch (shape) {
    case 'square': return `<rect x="${f(x - r * 0.9)}" y="${f(y - r * 0.9)}" width="${f(r * 1.8)}" height="${f(r * 1.8)}" rx="1"${attrs}/>`;
    case 'triangle': return `<path d="M${f(x)} ${f(y - r * 1.15)}L${f(x + r * 1.1)} ${f(y + r * 0.8)}L${f(x - r * 1.1)} ${f(y + r * 0.8)}Z"${attrs}/>`;
    case 'diamond': return `<path d="M${f(x)} ${f(y - r * 1.2)}L${f(x + r * 1.2)} ${f(y)}L${f(x)} ${f(y + r * 1.2)}L${f(x - r * 1.2)} ${f(y)}Z"${attrs}/>`;
    // excluded sales (not counted): a muted "x"
    case 'cross': { const d = r * 0.85; return `<path d="M${f(x - d)} ${f(y - d)}L${f(x + d)} ${f(y + d)}M${f(x + d)} ${f(y - d)}L${f(x - d)} ${f(y + d)}"${attrs}/>`; }
    default: return `<circle cx="${f(x)}" cy="${f(y)}" r="${f(r)}"${attrs}/>`;
  }
}

/**
 * Layout of the sales scatter: scales, ticks and the pixel position of every point.
 * salesLayout(points, {width, height, ref (headline mid), domain:[t0, t1]|null, pad})
 *   -> {width, height, plot:{x0, x1, y0, y1}, sx, sy, xTicks, yTicks, pos:[{x, y, p}]}
 */
export function salesLayout(points, { width = 640, height = 260, ref = null, domain = null, pad = null, maxXTicks = null } = {}) {
  const P = pad || { top: 14, right: 14, bottom: 30, left: 52 };
  const plot = { x0: P.left, x1: width - P.right, y0: P.top, y1: height - P.bottom };
  const ts = points.map((p) => p.t);
  let t0 = domain ? domain[0] : Math.min(...ts); let t1 = domain ? domain[1] : Math.max(...ts);
  if (!Number.isFinite(t0) || !Number.isFinite(t1)) { t1 = Date.now(); t0 = t1 - 90 * DAY_MS; }
  if (t1 - t0 < 14 * DAY_MS) { const c = (t0 + t1) / 2; t0 = c - 7 * DAY_MS; t1 = c + 7 * DAY_MS; }
  const padT = (t1 - t0) * 0.03; t0 -= padT; t1 += padT;
  const ys = points.map((p) => p.price);
  if (typeof ref === 'number' && Number.isFinite(ref)) ys.push(ref);
  const yLo = ys.length ? Math.min(...ys) : 0; const yHi = ys.length ? Math.max(...ys) : 1;
  const yt = niceTicks(Math.max(0, yLo - (yHi - yLo) * 0.08), yHi + (yHi - yLo) * 0.08, height < 200 ? 3 : 4);
  const sx = scaleLinear([t0, t1], [plot.x0, plot.x1]);
  const sy = scaleLinear([yt.min, yt.max], [plot.y1, plot.y0]);
  const xTickCount = maxXTicks || Math.max(2, Math.min(7, Math.floor((plot.x1 - plot.x0) / 80)));
  return {
    width, height, plot, sx, sy, t0, t1,
    xTicks: timeTicks(t0, t1, xTickCount).map((k) => ({ ...k, x: sx(k.t) })),
    yTicks: yt.ticks.map((v) => ({ v, y: sy(v) })),
    pos: points.map((p) => ({ x: sx(p.t), y: sy(p.price), p })),
  };
}

/** Index of the position nearest to (x, y) within maxDist px (null when none). */
export function nearestPoint(pos, x, y, maxDist = 24) {
  let best = null; let bd = maxDist * maxDist;
  (pos || []).forEach((q, i) => {
    const d = (q.x - x) ** 2 + (q.y - y) ** 2;
    if (d <= bd) { bd = d; best = i; }
  });
  return best;
}
