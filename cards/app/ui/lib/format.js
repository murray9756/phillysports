// Formatting helpers: money, grades, dates, labels. Pure; safe to import in node.
// Locale is fixed to en-US by default so output is stable .

let LOCALE = 'en-US';
export function setLocale(locale) { LOCALE = locale || 'en-US'; }
export function getLocale() { return LOCALE; }

const nfCache = new Map();
function nf(opts) {
  const key = LOCALE + JSON.stringify(opts);
  if (!nfCache.has(key)) nfCache.set(key, new Intl.NumberFormat(LOCALE, opts));
  return nfCache.get(key);
}

const isNum = (n) => typeof n === 'number' && Number.isFinite(n);
export const DASH = '—';

/** Text shown where a money value is missing / zero ("no value"). */
export const NO_VALUE = DASH;

/**
 * Display amount rule:
 * under 10 -> rounded to cents (a positive value below a cent becomes 0.01, never 0); 10 and more -> whole
 * units; zero / negative / missing -> null ("no value"). Pure.
 */
export function displayAmount(n) {
  if (!isNum(n) || n <= 0) return null;
  if (n < 10) return Math.max(0.01, Math.round(n * 100) / 100);
  return Math.round(n);
}

/**
 * money(118, 'USD') -> "$118"; money(6.75) -> "$6.75"; money(2) -> "$2.00"; money(0.004) -> "$0.01";
 * money(12.6) -> "$13"; money(52000,'USD',{compact:true}) -> "$52K"; money(1234.5,'USD',{cents:true}) -> "$1,234.50".
 * Rule: amounts under 10 show cents, 10 and more whole units.
 * null / undefined / NaN / 0 -> the "no value" text (opts.empty, default "—"): a value is never shown as "$0".
 * opts.zero: format 0 as "$0" (axis ticks, deltas, fees). Negative amounts (deltas) keep their sign.
 */
export function money(n, currency = 'USD', opts = {}) {
  if (!isNum(n) || (n === 0 && !opts.zero)) return opts.empty ?? NO_VALUE;
  const cur = (currency || 'USD').toUpperCase();
  if (opts.compact && Math.abs(n) >= 10000) {
    return nf({ style: 'currency', currency: cur, notation: 'compact', minimumFractionDigits: 0, maximumFractionDigits: 1 }).format(n);
  }
  if (n === 0) return nf({ style: 'currency', currency: cur, minimumFractionDigits: 0, maximumFractionDigits: 0 }).format(0);
  if (opts.cents) return nf({ style: 'currency', currency: cur, minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(n);
  const a = displayAmount(Math.abs(n));
  const frac = a < 10 ? 2 : 0;
  return nf({ style: 'currency', currency: cur, minimumFractionDigits: frac, maximumFractionDigits: frac }).format(n < 0 ? -a : a);
}

/** Axis tick label: "$0", "$0.25", "$2.50", "$15", "$12.50" (step below 1 or a fraction keeps cents), compact from 10,000. */
export function moneyTick(n, currency = 'USD') {
  if (!isNum(n)) return '';
  if (n === 0) return money(0, currency, { zero: true });
  if (Math.abs(n) >= 10000) return money(n, currency, { compact: true });
  return money(n, currency, { cents: !Number.isInteger(n) });
}

/** moneyRange(95,150,'USD') -> "$95–$150"; one side missing (or 0) -> that side; both -> "—". */
export function moneyRange(low, high, currency = 'USD', opts = {}) {
  const has = (x) => isNum(x) && (x !== 0 || opts.zero);
  if (!has(low) && !has(high)) return opts.empty ?? DASH;
  if (!has(low)) return money(high, currency, opts);
  if (!has(high) || money(low, currency, opts) === money(high, currency, opts)) return money(low, currency, opts);
  return `${money(low, currency, opts)}–${money(high, currency, opts)}`;
}

/** number(1234) -> "1,234" */
export function number(n, digits = 0) {
  if (!isNum(n)) return DASH;
  return nf({ maximumFractionDigits: digits, minimumFractionDigits: 0 }).format(n);
}

/** compactNumber(15300) -> "15.3K" */
export function compactNumber(n) {
  if (!isNum(n)) return DASH;
  return nf({ notation: 'compact', maximumFractionDigits: 1 }).format(n);
}

/** percent(0.7) -> "70%" */
export function percent(x, digits = 0) {
  if (!isNum(x)) return DASH;
  return nf({ style: 'percent', maximumFractionDigits: digits }).format(x);
}

/** bytes(1536) -> "1.5 KB" */
export function bytes(n) {
  if (!isNum(n)) return DASH;
  const u = ['B', 'KB', 'MB', 'GB', 'TB'];
  let i = 0; let v = Math.abs(n);
  while (v >= 1024 && i < u.length - 1) { v /= 1024; i++; }
  const s = i === 0 ? String(Math.round(v)) : v.toFixed(v < 10 ? 1 : 0);
  return `${n < 0 ? '-' : ''}${s} ${u[i]}`;
}

/** Grade number as printed: 9 -> "9", 9.5 -> "9.5", 10 -> "10". */
export function gradeNumber(g) {
  if (!isNum(g)) return '';
  return Number.isInteger(g) ? String(g) : String(Math.round(g * 10) / 10);
}

/** grade('PSA', 9) -> "PSA 9"; grade(null) -> "Raw"; grade('BGS', 9.5, 'OC') -> "BGS 9.5 OC". */
export function grade(company, g, qualifier) {
  if (!company && !isNum(g)) return 'Raw';
  return [company || '', gradeNumber(g), qualifier || ''].filter(Boolean).join(' ');
}

/** Colour tier for a grade: '10' (gem), '9', '8', 'low' (< 8) or 'raw'. */
export function gradeTier(company, g) {
  if (!company && !isNum(g)) return 'raw';
  if (!isNum(g)) return 'raw';
  if (g >= 10) return '10';
  if (g >= 9) return '9';
  if (g >= 8) return '8';
  return 'low';
}

/** decade(1989) -> "1980s" */
export function decade(year) {
  if (!isNum(year)) return null;
  return `${Math.floor(year / 10) * 10}s`;
}

function toDate(v) {
  if (v instanceof Date) return v;
  if (typeof v !== 'string' || !v) return null;
  // Plain dates are calendar dates: pin them to UTC noon so no zone shifts the day.
  const d = /^\d{4}-\d{2}-\d{2}$/.test(v) ? new Date(`${v}T12:00:00Z`) : new Date(v);
  return Number.isNaN(d.getTime()) ? null : d;
}

/** date('2026-12-01') -> "Dec 1, 2026"; style 'short' -> "12/1/26"; 'month' -> "Dec 2026"; 'iso' -> "2026-12-01". */
export function date(v, style = 'medium') {
  const d = toDate(v);
  if (!d) return DASH;
  if (style === 'iso') return d.toISOString().slice(0, 10);
  const opts = style === 'short' ? { year: '2-digit', month: 'numeric', day: 'numeric' }
    : style === 'month' ? { year: 'numeric', month: 'short' }
      : style === 'long' ? { year: 'numeric', month: 'long', day: 'numeric' }
        : { year: 'numeric', month: 'short', day: 'numeric' };
  return new Intl.DateTimeFormat(LOCALE, { ...opts, timeZone: 'UTC' }).format(d);
}

/** dateTime('2026-12-01T18:20:00Z') -> "Dec 1, 2026, 6:20 PM" (local zone unless tz given). */
export function dateTime(v, tz) {
  const d = toDate(v);
  if (!d) return DASH;
  return new Intl.DateTimeFormat(LOCALE, { year: 'numeric', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit', ...(tz ? { timeZone: tz } : {}) }).format(d);
}

/** relativeTime('2026-12-10', now) -> "2 days ago" */
export function relativeTime(v, now = new Date()) {
  const d = toDate(v);
  if (!d) return DASH;
  const diff = (d.getTime() - toDate(now instanceof Date ? now : String(now)).getTime()) / 1000;
  const abs = Math.abs(diff);
  const rtf = new Intl.RelativeTimeFormat(LOCALE, { numeric: 'auto' });
  const steps = [[60, 'second', 1], [3600, 'minute', 60], [86400, 'hour', 3600], [604800, 'day', 86400],
    [2629800, 'week', 604800], [31557600, 'month', 2629800], [Infinity, 'year', 31557600]];
  for (const [lim, unit, div] of steps) {
    if (abs < lim) return rtf.format(Math.round(diff / div), unit);
  }
  return DASH;
}

/** duration(65000) -> "1m 5s" */
export function duration(ms) {
  if (!isNum(ms)) return DASH;
  const s = Math.round(ms / 1000);
  if (s < 60) return `${s}s`;
  const m = Math.floor(s / 60);
  if (m < 60) return `${m}m ${s % 60}s`;
  return `${Math.floor(m / 60)}h ${m % 60}m`;
}

/** confidenceLevel(0.82) -> 'high' (>= .75), 'medium' (>= .5), 'low' */
export function confidenceLevel(c) {
  if (!isNum(c)) return 'unknown';
  if (c >= 0.75) return 'high';
  if (c >= 0.5) return 'medium';
  return 'low';
}

export function titleCase(s) {
  if (s == null) return '';
  return String(s).replace(/[_-]+/g, ' ').replace(/\b([a-z])/g, (m) => m.toUpperCase());
}

export const FLAG_LABELS = { rookie: 'RC', auto: 'Auto', relic: 'Relic', numbered: 'Numbered', insert: 'Insert', sp: 'SP', graded: 'Graded' };
export const HOLDER_LABELS = { raw: 'Raw', penny_sleeve: 'Penny sleeve', toploader: 'Toploader', semi_rigid: 'Semi-rigid holder', one_touch: 'One-touch', slab: 'Slab', other: 'Other' };
export const STATUS_LABELS = {
  ingested: 'Ingested', imaged: 'Imaged', identified: 'Identified', valued: 'Valued', approved: 'Approved',
  error: 'Error', sold: 'Sold', archived: 'Archived',
};
export const RETAKE_REASON_LABELS = {
  blur: 'Out of focus / blur', glare: 'Glare', cutoff: 'Card cut off', angle: 'Extreme angle', dark: 'Too dark',
  lowres: 'Too low resolution', obstructed: 'Obstructed', other: 'Other', 'missing-side': 'Side missing',
  'not perspective-corrected': 'Not squared up', 'tight-margin': 'Tight margin',
};
/** Advisory reshoot reasons (retake.suggestions[].reasons): "cutoff" there means the HOLDER is cut off. */
export const RETAKE_SUGGESTION_LABELS = { 'tight-margin': 'Tight margin (too close to the photo edge)', cutoff: 'Holder cut off' };
/** Severity wording: requested = must reshoot; suggested = advisable only. */
export const RETAKE_SEVERITY_LABELS = { requested: 'Retake requested', suggested: 'Reshoot advisable' };

export const flagLabel = (k) => FLAG_LABELS[k] || titleCase(k);
export const holderLabel = (k) => HOLDER_LABELS[k] || titleCase(k);
export const statusLabel = (k) => STATUS_LABELS[k] || titleCase(k);
export const retakeReasonLabel = (k) => RETAKE_REASON_LABELS[k] || String(k ?? '');
export const retakeSuggestionLabel = (k) => RETAKE_SUGGESTION_LABELS[k] || retakeReasonLabel(k);
export const retakeSeverityLabel = (k) => RETAKE_SEVERITY_LABELS[k] || '';

/** 'portrait' | 'landscape' from a size {w, h} (renditions, index entry, thumbSize): landscape when w > h; null when unknown. */
export function orientationOf(size) {
  const w = size && Number(size.w); const h = size && Number(size.h);
  if (!(w > 0) || !(h > 0)) return null;
  return w > h ? 'landscape' : 'portrait';
}
export const sportLabel = (k) => titleCase(k);

/** serial({numbered:true, number:12, of:99}) -> "12/99"; unknown number -> "/99" */
export function serial(s) {
  if (!s || !s.numbered) return '';
  if (isNum(s.number) && isNum(s.of)) return `${s.number}/${s.of}`;
  if (isNum(s.of)) return `/${s.of}`;
  return 'Numbered';
}

/** players([{name:'A'},{name:'B'}]) -> "A, B" */
export function players(list) {
  if (!Array.isArray(list)) return '';
  return list.map((p) => (typeof p === 'string' ? p : p && p.name)).filter(Boolean).join(', ');
}
