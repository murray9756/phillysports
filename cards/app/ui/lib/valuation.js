// Pure view-model helpers for the valuation / trend / popularity / grading-advice components
// (sc-source-list, sc-sales-chart, sc-popularity, sc-trend-badge, sc-grading-status, sc-grading-panel).
// Input shapes: the public item JSON. Safe in node.

import { money, moneyRange, number, percent, date } from './format.js';

const isNum = (v) => typeof v === 'number' && Number.isFinite(v);
/** http(s) URL or null (anything else never becomes a link). */
export function safeUrl(u) { return typeof u === 'string' && /^https?:\/\/[^\s]+$/i.test(u.trim()) ? u.trim() : null; }

/**
 * Exact recorded amount (a sale price, a fee): under $10 always with cents ("$0.54", "$2.00"); from $10 cents only
 * when the amount has them ("$44.10", "$25"). 0 prints "$0" (a fee can be zero). Estimates use format.money.
 */
export function cash(n, currency = 'USD') {
  if (!isNum(n)) return '—';
  if (n === 0) return money(0, currency, { zero: true });
  if (Math.abs(n) < 10) return money(n, currency);
  return money(n, currency, { cents: Math.round(n * 100) % 100 !== 0 });
}
/** Signed money: "+$46.65" / "−$3.20". */
export function signedCash(n, currency = 'USD') {
  if (!isNum(n)) return '—';
  return `${n > 0 ? '+' : n < 0 ? '−' : ''}${cash(Math.abs(n), currency)}`;
}

// ------------------------------------------------------------------ headline + sources

const KIND_LABEL = { sold: 'Sold', listing: 'Asking', guide: 'Guide', 'auction-active': 'Live auction' };
export function kindLabel(kind) { return KIND_LABEL[kind] || (kind ? String(kind) : ''); }

/** True when a source list carries asking prices (kind listing / live auction): no-comps then means "asking only". */
export function hasListingSources(sources) {
  return (Array.isArray(sources) ? sources : []).some((s) => s && (s.kind === 'listing' || s.kind === 'auction-active'));
}

/**
 * Human text for valuation.current.method:
 * "median-of-exact-sold (n=4, 90d)" -> "Median of 4 exact-match sales in the last 90 days".
 * `sources` (optional, valuation.current.sources) refines "no-comps": with asking-price sources it reads
 * "No recorded sales (asking prices only)", otherwise "No recorded sales yet".
 */
export function methodText(method, sources) {
  if (!method || typeof method !== 'string') return '';
  const n = /n=(\d+)/.exec(method); const d = /(\d+)d\b/.exec(method); const src = /\((\d+) sources?\)/.exec(method);
  const win = d ? ` in the last ${d[1]} days` : '';
  if (method.startsWith('median-of-exact-sold')) return `Median of ${n ? n[1] : 'the'} exact-match sale${n && n[1] === '1' ? '' : 's'}${win}`;
  if (method.startsWith('single-sale')) return `Single exact-match sale${win}`;
  if (method.startsWith('median-of-source-sold-estimates')) return `Median of ${src ? src[1] : 'the'} sold-price source estimate${src && src[1] === '1' ? '' : 's'}`;
  if (method.startsWith('guide-price-only')) return 'Price-guide figures only (no matching sales found)';
  if (method.startsWith('listings-only')) return 'Asking prices only, discounted (no matching sales found)';
  if (method === 'no-comps' || method.startsWith('no-comps')) return hasListingSources(sources) ? 'No recorded sales (asking prices only)' : 'No recorded sales yet';
  const t = method.replace(/[-_]+/g, ' ').trim();
  return t.charAt(0).toUpperCase() + t.slice(1);
}

/** "(3 sales)" / "(guide)" / "(asking)" note for a source row; "60 sales in 90 days" when windowDays is given. */
export function sourceNote(s) {
  if (!s) return '';
  if (s.kind === 'guide') return 'guide';
  if (s.kind === 'listing') return isNum(s.count) ? `${number(s.count)} asking` : 'asking';
  if (isNum(s.count)) return `${number(s.count)} ${s.count === 1 ? 'sale' : 'sales'}${windowText(s.windowDays, ' in ')}`;
  return '';
}

/** " in 90 days" / " in 12 months" for a source window (days before asOf); '' when unknown. */
export function windowText(days, prefix = '') {
  if (!isNum(days) || days <= 0) return '';
  const t = days % 365 === 0 ? (days === 365 ? '12 months' : `${days / 365} years`) : `${number(days)} days`;
  return `${prefix}${t}`;
}

/** Plain words for a source status; '' for ok / unknown. */
export const SOURCE_STATUS_TEXT = {
  'not-found': 'no matching card page found',
  'empty-page': 'Price page was empty – try again later',
  blocked: 'site blocks automated checks',
  disallowed: 'not allowed by the site (robots.txt)',
  budget: 'not checked this time (request limit)',
  unparsed: 'page could not be read',
  error: 'check failed',
  'checked-no-match': 'checked, no match',
};
export function sourceStatusText(status) { return (status && SOURCE_STATUS_TEXT[status]) || ''; }

/**
 * Rows for sc-source-list: [{key, label, value, low, high, range, note, kind, kindLabel, asOf, url, empty,
 * status, statusText, windowDays, windowText}]. Listed order is kept; value null = "checked, no match"
 * (or the status in words when the source says why).
 */
export function sourceRows(sources, currency = 'USD') {
  return (Array.isArray(sources) ? sources : []).filter((s) => s && (s.label || s.source)).map((s) => {
    const cur = s.currency || currency;
    const hasRange = isNum(s.low) && isNum(s.high) && s.low !== s.high;
    const st = typeof s.status === 'string' ? s.status : null;
    const stText = st && st !== 'ok' ? sourceStatusText(st) || st : '';
    return {
      key: s.source || s.label,
      label: s.label || s.source,
      value: isNum(s.value) ? s.value : null,
      valueText: isNum(s.value) ? money(s.value, cur) : '—',
      range: hasRange ? moneyRange(s.low, s.high, cur) : '',
      note: isNum(s.value) ? sourceNote(s) : (stText || 'checked, no match'),
      kind: s.kind || null,
      kindLabel: kindLabel(s.kind),
      asOf: s.asOf || null,
      url: safeUrl(s.url),
      empty: !isNum(s.value),
      currency: cur,
      status: st,
      statusText: stText,
      windowDays: isNum(s.windowDays) ? s.windowDays : null,
      windowText: windowText(s.windowDays),
    };
  });
}

/**
 * Who produced the valuation, in plain words: "Valued from recorded sales", "Value entered by the owner",
 * or '' when the card data does not say.
 */
export function valuationSourceText(current) {
  const c = current || {};
  if (c.source === 'adapter' || (typeof c.method === 'string' && /\[adapter data/i.test(c.method))) return 'Valued from recorded sales';
  if (c.source === 'manual' || c.method === 'manual') return 'Value entered by the owner';
  return '';
}

/**
 * Small print when the value rests on a single sold-price source (typically the CollX
 * aggregator): '' when two or more sources with a sold value contributed.
 */
export function singleSourceNote(current) {
  const c = current || {};
  if (!isNum(c.mid) || c.mid <= 0) return '';
  const sold = (Array.isArray(c.sources) ? c.sources : []).filter((s) => s && s.kind === 'sold' && isNum(s.value));
  if (sold.length > 1) return '';
  const collx = sold.length === 1 && /collx/i.test(`${sold[0].source || ''} ${sold[0].label || ''}`);
  const who = sold.length === 1 ? (collx ? 'one aggregator (CollX)' : `one source (${sold[0].label || sold[0].source})`) : 'a single source';
  return `Based mainly on ${who}.${collx ? ' It shows only about 20 recent sales per condition, so sale counts are lower bounds ("at least").' : ''} Big price sites refuse automated checks, so other sources could not be compared.`;
}

/** Plain words for a sale's `excluded` flag: not counted in the value. */
export const EXCLUDED_TEXT = {
  'below-min': 'Not counted: penny sale below the minimum price',
  outlier: 'Not counted: likely a lot or mislabelled listing',
};
export function excludedText(code) { return code ? EXCLUDED_TEXT[code] || 'Not counted in the value' : ''; }

/** One-line plain text "VALUE = $120; eBay sold listings = $118 (3 sales); ..." (aria / share). */
export function valueSummary(current) {
  if (!current || !isNum(current.mid)) return '';
  const cur = current.currency || 'USD';
  const parts = [`VALUE = ${money(current.mid, cur)}`];
  for (const r of sourceRows(current.sources, cur)) parts.push(`${r.label} = ${r.valueText}${r.note ? ` (${r.note})` : ''}`);
  return parts.join('; ');
}

// ------------------------------------------------------------------ trend

const TREND = {
  up: { icon: 'arrow-up', word: 'Rising', arrow: '↑' },
  down: { icon: 'arrow-down', word: 'Falling', arrow: '↓' },
  flat: { icon: 'arrow-right', word: 'Steady', arrow: '→' },
  unknown: { icon: 'minus', word: 'Trend unknown', arrow: '–' },
};
/** {direction, icon, word, pctText, text, windowText, basis} for a trend object (or direction string). */
export function trendInfo(trend) {
  const t = typeof trend === 'string' ? { direction: trend } : (trend || {});
  const dir = TREND[t.direction] ? t.direction : 'unknown';
  const pct = isNum(t.changePct) ? t.changePct : null;
  const pctText = pct == null ? '' : `${pct > 0 ? '+' : pct < 0 ? '−' : '±'}${Math.abs(pct) >= 10 ? Math.round(Math.abs(pct)) : Math.abs(pct).toFixed(1).replace(/\.0$/, '')}%`;
  const win = isNum(t.windowDays) ? (t.windowDays % 365 === 0 ? `${t.windowDays / 365 === 1 ? '12 months' : `${t.windowDays / 365} years`}` : `${t.windowDays} days`) : '';
  const word = TREND[dir].word;
  return {
    direction: dir, icon: TREND[dir].icon, arrow: TREND[dir].arrow, word, pct, pctText,
    windowText: win,
    text: dir === 'unknown' ? word : `${word}${pctText ? ` ${pctText}` : ''}`,
    basis: typeof t.basis === 'string' ? t.basis : '',
  };
}

// ------------------------------------------------------------------ popularity

const LEVELS = ['low', 'moderate', 'high', 'very high'];
/** Popularity rank 1..4 (low..very high), null for unknown / missing. */
export function popularityRank(level) { const i = LEVELS.indexOf(level); return i < 0 ? null : i + 1; }
export function popularityLabel(level) {
  if (!level || !LEVELS.includes(level)) return 'Unknown';
  return level[0].toUpperCase() + level.slice(1);
}

/**
 * {known, score, level, label, rows:[{key, label, value, url?, capped?}], capped, cappedNote} — rows list only
 * observed (non-null) counts; with `capped: true` the sales counts read "at least N".
 */
export function popularityInfo(p) {
  const pop = p || {};
  const score = isNum(pop.score) ? Math.max(0, Math.min(100, Math.round(pop.score))) : null;
  const level = LEVELS.includes(pop.level) ? pop.level : 'unknown';
  const rows = [];
  // capped: the source lists only ~20 sales per bucket, so the sales counts are lower bounds ("at least N")
  const capped = pop.capped === true;
  const cnt = (n) => (capped ? `at least ${number(n)}` : number(n));
  if (isNum(pop.salesLast30)) rows.push({ key: 'salesLast30', label: 'Sales, last 30 days', value: cnt(pop.salesLast30), capped });
  if (isNum(pop.salesLast90)) rows.push({ key: 'salesLast90', label: 'Sales, last 90 days', value: cnt(pop.salesLast90), capped });
  if (isNum(pop.activeListings)) rows.push({ key: 'activeListings', label: 'Listed for sale now', value: number(pop.activeListings) });
  const pp = pop.population;
  if (pp && isNum(pp.total)) {
    const extra = [isNum(pp.atGrade) ? `${number(pp.atGrade)} at this grade` : '', isNum(pp.higher) ? `${number(pp.higher)} higher` : ''].filter(Boolean).join(', ');
    rows.push({ key: 'population', label: `${pp.company || 'Graded'} population`, value: `${number(pp.total)}${extra ? ` (${extra})` : ''}`, url: safeUrl(pp.url) });
  }
  return {
    known: score != null && level !== 'unknown', score, level, label: popularityLabel(level), rows, capped,
    cappedNote: capped ? 'The source lists only about 20 recent sales per condition, so these counts are lower bounds.' : '',
  };
}

// ------------------------------------------------------------------ grading advice

const STATUS = {
  graded: { label: 'Graded', icon: 'check', tone: 'neutral' },
  'not-graded': { label: 'Not graded', icon: 'minus', tone: 'neutral' },
  'should-grade': { label: 'Should be graded', icon: 'star', tone: 'accent' },
};
/** {status, label, icon, tone} for a grading status ('' / unknown -> null). */
export function gradingStatusInfo(status) {
  return STATUS[status] ? { status, ...STATUS[status] } : null;
}

const gradeLabel = (company, g) => `${company ? `${company} ` : ''}${Number.isInteger(g) ? g : isNum(g) ? g.toFixed(1).replace(/\.0$/, '') : g}`;
const BASIS_TEXT = { sold: 'recent sales', interpolated: 'estimated between grades', 'assumed-raw': 'assumed raw value', capped: 'capped at top sold grade', none: 'no data' };

/**
 * Everything sc-grading-panel renders, from public gradingAdvice:
 * {status, statusInfo, decidedBy, ownerDecision, rationale, confidence, confidenceText, insufficient,
 *  rec: null | {company, currency, expected:{mostLikely, low, high, label, rangeText, bars:[{grade, label, p, pct, mostLikely}]}|null,
 *        grades:[{grade, label, value, valueText, count, url, p, basis, basisText, estimated, breakEven, mostLikely, net}],
 *        rawValue, cost:{tier, fee, shipping, insurance, total, asOf, verify, url}|null,
 *        ev, net, netText, required, probBreakEven, breakEvenGrade, breakEvenLabel, belowBreakEven,
 *        downside:{grade, label, value, netLoss, loses}|null, hasNumbers}}
 */
export function gradingModel(advice, { currency = 'USD' } = {}) {
  if (!advice || typeof advice !== 'object') return null;
  const status = STATUS[advice.status] ? advice.status : null;
  const rationale = typeof advice.rationale === 'string' ? advice.rationale : '';
  const conf = isNum(advice.confidence) ? advice.confidence : null;
  const out = {
    status,
    statusInfo: gradingStatusInfo(status),
    decidedBy: advice.decidedBy === 'owner' ? 'owner' : 'pipeline',
    rationale,
    confidence: conf,
    confidenceText: conf == null || (conf === 0 && /^insufficient/i.test(rationale)) ? '' : `${conf >= 0.7 ? 'High' : conf >= 0.4 ? 'Medium' : 'Low'} confidence (${percent(conf)})`,
    insufficient: /^insufficient/i.test(rationale),
    computedAt: advice.computedAt || null,
    rec: null,
  };
  const r = advice.recommendation;
  if (!r || typeof r !== 'object' || status === 'graded') return out;
  const company = r.company || (r.gradingCost && r.gradingCost.company) || 'PSA';
  const cur = (r.gradingCost && r.gradingCost.currency) || currency;
  const eg = r.expectedGrade && typeof r.expectedGrade === 'object' ? r.expectedGrade : null;
  let expected = null;
  if (eg && isNum(eg.mostLikely)) {
    const probs = (Array.isArray(eg.probabilities) ? eg.probabilities : []).filter((x) => x && isNum(x.grade) && isNum(x.p));
    const sum = probs.reduce((s, x) => s + x.p, 0) || 1;
    expected = {
      mostLikely: eg.mostLikely,
      low: isNum(eg.low) ? eg.low : eg.mostLikely,
      high: isNum(eg.high) ? eg.high : eg.mostLikely,
      label: gradeLabel(company, eg.mostLikely),
      rangeText: isNum(eg.low) && isNum(eg.high) && eg.low !== eg.high ? `${gradeLabel('', eg.low)}–${gradeLabel('', eg.high)}` : '',
      rationale: typeof eg.rationale === 'string' ? eg.rationale : '',
      source: eg.source || null,
      confidence: isNum(eg.confidence) ? eg.confidence : null,
      bars: probs.slice().sort((a, b) => a.grade - b.grade).map((x) => ({
        grade: x.grade, label: gradeLabel(company, x.grade), p: x.p / sum, pct: percent(x.p / sum), mostLikely: x.grade === eg.mostLikely,
      })),
    };
  }
  const be = isNum(r.breakEvenGrade) ? r.breakEvenGrade : null;
  const total = r.gradingCost && isNum(r.gradingCost.total) ? r.gradingCost.total : null;
  const raw = isNum(r.rawValue) ? r.rawValue : null;
  // merge sold values per grade with the probability-weighted EV rows (interpolated markers)
  const byGrade = new Map();
  for (const v of Array.isArray(r.valueByGrade) ? r.valueByGrade : []) {
    if (!v || !isNum(v.grade)) continue;
    byGrade.set(v.grade, { grade: v.grade, label: v.label || gradeLabel(company, v.grade), value: isNum(v.value) ? v.value : null, count: isNum(v.count) ? v.count : null, url: safeUrl(v.url), p: null, basis: isNum(v.value) ? 'sold' : 'none' });
  }
  for (const e of Array.isArray(r.evByGrade) ? r.evByGrade : []) {
    if (!e || !isNum(e.grade)) continue;
    const row = byGrade.get(e.grade) || { grade: e.grade, label: gradeLabel(company, e.grade), value: null, count: null, url: null, p: null, basis: 'none' };
    row.p = isNum(e.p) ? e.p : row.p;
    if (row.value == null && isNum(e.value)) row.value = e.value;
    if (e.basis) row.basis = row.basis === 'sold' && e.basis !== 'sold' && row.count ? 'sold' : e.basis;
    byGrade.set(e.grade, row);
  }
  if (expected) for (const b of expected.bars) { const row = byGrade.get(b.grade); if (row && row.p == null) row.p = b.p; }
  const grades = [...byGrade.values()].sort((a, b) => a.grade - b.grade).map((g) => ({
    ...g,
    valueText: g.value == null ? '—' : cash(g.value, cur),
    pText: g.p == null ? '' : percent(g.p),
    basisText: BASIS_TEXT[g.basis] || '',
    estimated: g.basis !== 'sold' && g.value != null,
    breakEven: be != null && g.grade === be,
    mostLikely: expected ? g.grade === expected.mostLikely : false,
    net: g.value != null && raw != null && total != null ? Math.round((g.value - total - raw) * 100) / 100 : null,
  }));
  const gc = r.gradingCost && typeof r.gradingCost === 'object' ? r.gradingCost : null;
  const ds = r.downside && typeof r.downside === 'object' && isNum(r.downside.netLoss) ? r.downside : null;
  const pbe = isNum(r.probBreakEven) ? r.probBreakEven : null;
  out.rec = {
    company,
    currency: cur,
    expected,
    grades,
    rawValue: raw,
    cost: gc ? {
      company: gc.company || company, tier: gc.tier || '', fee: isNum(gc.fee) ? gc.fee : null, shipping: isNum(gc.shipping) ? gc.shipping : null,
      insurance: isNum(gc.insurance) ? gc.insurance : null, total: isNum(gc.total) ? gc.total : null, asOf: gc.asOf || null,
      verify: gc.verifyBeforeUse === true, url: safeUrl(gc.url),
    } : null,
    ev: isNum(r.expectedValueGraded) ? r.expectedValueGraded : null,
    net: isNum(r.expectedNetGain) ? r.expectedNetGain : null,
    netText: isNum(r.expectedNetGain) ? signedCash(r.expectedNetGain, cur) : '—',
    required: isNum(r.requiredGain) ? r.requiredGain : null,
    probBreakEven: pbe,
    belowBreakEven: pbe == null ? null : Math.max(0, 1 - pbe),
    breakEvenGrade: be,
    breakEvenLabel: be == null ? '' : gradeLabel(company, be),
    downside: ds ? { grade: ds.grade, label: isNum(ds.grade) ? gradeLabel(company, ds.grade) : 'a lower grade', value: isNum(ds.value) ? ds.value : null, netLoss: ds.netLoss, loses: ds.netLoss > 0 } : null,
  };
  out.rec.hasNumbers = Boolean(expected || grades.length || out.rec.cost || out.rec.ev != null);
  return out;
}

/** Risk sentence: "If it comes back PSA 6 it is worth about $30: you would lose $39.10 after grading costs." */
export function downsideText(rec) {
  if (!rec || !rec.downside) return '';
  const d = rec.downside; const cur = rec.currency;
  const worth = d.value != null ? ` it is worth about ${cash(d.value, cur)}` : '';
  if (d.loses) return `If it comes back ${d.label}${worth}: you would lose ${cash(d.netLoss, cur)} after grading costs.`;
  return `Even if it comes back ${d.label}${worth}, you would still come out ${cash(-d.netLoss, cur)} ahead after grading costs.`;
}

/** As-of text helper shared by the components ("as of Dec 12, 2026"). */
export function asOfText(d) { return d ? `as of ${date(d)}` : ''; }
