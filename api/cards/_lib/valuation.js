/**
 * Valuation maths: from recorded sales to one estimate with a range. Pure functions: no database, no network.
 *
 * Contributed by the founding collector. In short:
 * - Estimate: median of the exact-match sales of the last 90 days, of 365 days when there are fewer than 3.
 *   Range: lowest and highest sale, from 5 sales on the middle half (quartiles).
 * - Without such sales: the sold figures the sources state themselves, then price guides.
 *   Asking prices alone never make an estimate.
 * - Penny sales and prices above 4 times the median (lots, wrong titles) stay visible but do not count.
 *
 * A sale: { price, currency, date: 'YYYY-MM-DD', kind: 'sold', match: 'exact' | 'close', title, url, sourceKey }
 * A source: { source, kind: 'sold' | 'guide' | 'listing', value, low, high, currency }
 */

const DAY = 86400000;

export const RULES = {
    windowDays: 90,
    maxWindowDays: 365,
    minSales: 3,
    maxSales: 60,
    minPrice: 0.25,
    outlierFactor: 4,
    trend: { recentDays: 90, baselineDays: 365, minPerWindow: 3, flatPct: 10, minForSlope: 6, minSpanDays: 60 },
    popularity: { saturation: 60, moderate: 20, high: 45, veryHigh: 75, momentumMax: 10, populationMax: 10 },
    // number of sales -> confidence before the reductions
    confidence: { byCount: [[10, 0.75], [5, 0.65], [3, 0.55], [2, 0.4], [1, 0.3]], max: 0.9, few: 0.7, sourceOnly: 0.5, guideOnly: 0.3, none: 0.2 }
};

export const isNum = (v) => typeof v === 'number' && Number.isFinite(v);
export const cents = (n) => Math.round(n * 100) / 100;
const time = (date) => (typeof date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(date) ? Date.parse(`${date}T00:00:00Z`) : NaN);
/** Days from the sale to `asOf`; NaN when one of the dates is unknown. */
const age = (sale, asOf) => (time(asOf) - time(sale.date)) / DAY;

/** Value at share p (0 to 1) of the sorted numbers, between two of them where needed. */
export function percentile(numbers, p) {
    const a = numbers.filter(isNum).sort((x, y) => x - y);
    if (!a.length) return null;
    const at = (a.length - 1) * p;
    const lo = Math.floor(at);
    return a[lo] + (a[Math.ceil(at)] - a[lo]) * (at - lo);
}
export const median = (numbers) => percentile(numbers, 0.5);

/** Whole dollars from 20, half dollars from 10, cents below: common cards are worth cents. */
export function roundMoney(v) {
    if (!isNum(v)) return null;
    if (v >= 20) return Math.round(v);
    if (v >= 10) return Math.round(v * 2) / 2;
    return cents(v);
}

/** One entry per sale (same address, or same title, date and price), newest first, without a date last. */
export function uniqueSales(sales) {
    const seen = new Set();
    const out = [];
    for (const sale of sales || []) {
        if (!sale || !isNum(sale.price)) continue;
        const url = String(sale.url || '').trim().replace(/#.*$/, '').replace(/\/+$/, '').toLowerCase();
        const text = `${String(sale.title || '').trim().toLowerCase()}|${sale.date || ''}|${sale.price}`;
        if ((url && seen.has(url)) || seen.has(text)) continue;
        if (url) seen.add(url);
        seen.add(text);
        out.push({ ...sale });
    }
    return out.sort((a, b) => (time(b.date) || -Infinity) - (time(a.date) || -Infinity) || 0).slice(0, RULES.maxSales);
}

/** Sales that count for a comparison; `match` 'exact' = the same card in the same condition group. */
function counted(sales, match, currency) {
    return sales.filter((s) => s.kind === 'sold' && s.match === match && !s.excluded && isNum(s.price) && s.price > 0
        && !Number.isNaN(time(s.date)) && (!currency || !s.currency || s.currency === currency));
}

/** Marks sales that must not count: `excluded` = 'below-min' or 'outlier'. Other marks are kept. */
export function flagSales(sales, { currency, asOf } = {}) {
    const out = sales.map((sale) => {
        const s = { ...sale };
        if (s.excluded === 'below-min' || s.excluded === 'outlier') delete s.excluded;
        if (!s.excluded && s.kind === 'sold' && s.price < RULES.minPrice) s.excluded = 'below-min';
        return s;
    });
    const inWindow = (s) => !(age(s, asOf) > RULES.maxWindowDays);
    const exact = counted(out, 'exact', currency).filter(inWindow);
    const all = [...exact, ...counted(out, 'close', currency).filter(inWindow)];
    const reference = exact.length >= RULES.minSales ? exact : all.length >= RULES.minSales ? all : [];
    const middle = median(reference.map((s) => s.price));
    if (middle > 0) for (const s of all) if (s.price > RULES.outlierFactor * middle) s.excluded = 'outlier';
    return out;
}

/** 0 to 0.9: more and newer sales that lie close together count for more. */
export function dataConfidence({ prices, widened = false, agreeing = false, identityConfidence }) {
    const n = prices.length;
    if (!n) return 0;
    let c = RULES.confidence.byCount.find(([count]) => n >= count)[1];
    if (widened) c *= 0.85;
    const middle = median(prices);
    if (middle > 0 && n >= 2) {
        const width = n >= 5 ? percentile(prices, 0.75) - percentile(prices, 0.25) : Math.max(...prices) - Math.min(...prices);
        if (width / middle > 1.5) c *= 0.85;
        else if (width / middle > 0.75) c *= 0.93;
    }
    if (isNum(identityConfidence)) c *= Math.max(0.3, Math.min(1, identityConfidence));
    if (agreeing) c += 0.1;
    return cents(Math.min(RULES.confidence.max, c));
}

/**
 * The estimate. `sales` must have gone through uniqueSales and flagSales.
 * @returns {{low, mid, high, method: string, confidence: number, used: object[]}} low, mid and high are null without evidence
 */
export function headline({ sales, sources = [], currency, asOf, identityConfidence }) {
    const exact = counted(sales, 'exact', currency).filter((s) => s.price >= RULES.minPrice);
    let days = RULES.windowDays;
    let used = exact.filter((s) => !(age(s, asOf) > days));
    if (used.length < RULES.minSales) {
        days = RULES.maxWindowDays;
        used = exact.filter((s) => !(age(s, asOf) > days));
    }
    if (used.length) {
        const prices = used.map((s) => s.price);
        const n = prices.length;
        const mid = median(prices);
        // another source, not the one the sales come from, states nearly the same value
        const agreeing = sources.some((s) => (s.kind === 'sold' || s.kind === 'guide') && isNum(s.value) && s.value > 0
            && !used.some((u) => u.sourceKey && u.sourceKey === s.source) && Math.abs(s.value - mid) / mid <= 0.25);
        const confidence = dataConfidence({ prices, widened: days > RULES.windowDays, agreeing, identityConfidence });
        return {
            low: roundMoney(n >= 5 ? percentile(prices, 0.25) : Math.min(...prices)),
            mid: roundMoney(mid),
            high: roundMoney(n >= 5 ? percentile(prices, 0.75) : Math.max(...prices)),
            method: n === 1 ? `single-sale (${days}d)` : `median-of-exact-sold (n=${n}, ${days}d)`,
            confidence: n < RULES.minSales ? Math.min(confidence, RULES.confidence.few) : confidence,
            used
        };
    }

    const stated = (kind) => sources
        .filter((s) => s.kind === kind && (!currency || !s.currency || s.currency === currency))
        .map((s) => ({ ...s, value: isNum(s.value) ? s.value : kind === 'guide' && isNum(s.low) && isNum(s.high) ? (s.low + s.high) / 2 : null }))
        .filter((s) => s.value > 0);
    for (const [kind, method, confidence] of [['sold', 'median-of-source-sold-estimates', RULES.confidence.sourceOnly], ['guide', 'guide-price-only', RULES.confidence.guideOnly]]) {
        const list = stated(kind);
        if (!list.length) continue;
        return {
            low: roundMoney(Math.min(...list.map((s) => (isNum(s.low) ? s.low : s.value)))),
            mid: roundMoney(median(list.map((s) => s.value))),
            high: roundMoney(Math.max(...list.map((s) => (isNum(s.high) ? s.high : s.value)))),
            method: `${method} (${list.length} source${list.length === 1 ? '' : 's'})`,
            confidence,
            used: []
        };
    }
    return { low: null, mid: null, high: null, method: 'no-comps', confidence: RULES.confidence.none, used: [] };
}

/** Median of the slopes between all pairs of points (Theil-Sen): one odd sale does not turn the line. */
function slope(points) {
    const slopes = [];
    points.forEach((a, i) => points.slice(i + 1).forEach((b) => {
        if (a.t !== b.t) slopes.push((b.price - a.price) / (b.t - a.t));
    }));
    return median(slopes);
}

/** Direction of the price: the last 90 days against the rest of the year, or a slope when one side has too few sales. */
export function trend(sales, { asOf, currency } = {}) {
    const r = RULES.trend;
    const sold = counted(sales, 'exact', currency).map((s) => ({ price: s.price, age: age(s, asOf) })).filter((s) => s.age >= 0 && s.age <= r.baselineDays);
    const recent = sold.filter((s) => s.age <= r.recentDays);
    const older = sold.filter((s) => s.age > r.recentDays);
    const prices = (list) => list.map((s) => s.price);
    const result = (changePct, basis) => ({
        direction: changePct === null ? 'unknown' : changePct > r.flatPct ? 'up' : changePct < -r.flatPct ? 'down' : 'flat',
        changePct, windowDays: r.baselineDays, basis, computedBy: 'pipeline'
    });
    if (recent.length >= r.minPerWindow && older.length >= r.minPerWindow) {
        const before = median(prices(older));
        return result(cents((median(prices(recent)) - before) / before * 100),
            `median of ${recent.length} sales in last ${r.recentDays}d vs ${older.length} sales ${r.recentDays}-${r.baselineDays}d ago`);
    }
    const ages = sold.map((s) => s.age);
    if (sold.length >= r.minForSlope && Math.max(...ages) - Math.min(...ages) >= r.minSpanDays) {
        return result(cents(slope(sold.map((s) => ({ t: -s.age, price: s.price }))) * r.recentDays / median(prices(sold)) * 100),
            `Theil-Sen slope over ${sold.length} sales in last ${r.baselineDays}d (projected ${r.recentDays}d change)`);
    }
    return result(null, `${sold.length} exact sold sale${sold.length === 1 ? '' : 's'} in last ${r.baselineDays}d (need ${r.minPerWindow} recent + ${r.minPerWindow} older, or ${r.minForSlope} spread over ${r.minSpanDays}d)`);
}

/**
 * How often the card changes hands, 0 to 100, from counts that were seen: sales in 30 and 90 days, open listings
 * (these alone reach at most 50) and the number of graded copies. `capped`: the source shows only its newest sales,
 * so the counts are lower bounds.
 */
export function popularity(observed, sales, { asOf } = {}) {
    const r = RULES.popularity;
    const o = observed || {};
    const seen = (v) => (isNum(v) && v >= 0 ? v : null);
    const last30 = seen(o.salesLast30);
    const last90 = seen(o.salesLast90);
    const listings = seen(o.activeListings);
    const capped = o.capped === true;
    const out = {
        score: null, level: 'unknown', salesLast30: last30, salesLast90: last90, activeListings: listings, population: o.population ?? null,
        notes: typeof o.notes === 'string' ? o.notes : '', basis: 'no sales or listing counts observed', computedBy: 'pipeline', ...(capped ? { capped } : {})
    };

    let volume = last90;
    let basis = capped ? `salesLast90 >= ${last90} (capped list; at least)` : 'salesLast90';
    if (volume === null && last30 !== null) {
        volume = last30 * 3;
        basis = 'salesLast30 x 3';
    } else if (volume === null && sales.length && !Number.isNaN(time(asOf))) {
        volume = counted(sales, 'exact').filter((s) => age(s, asOf) >= 0 && age(s, asOf) <= 90).length;
        basis = 'listed exact sold sales in last 90d';
    }

    const share = (n) => Math.min(1, Math.log(1 + n) / Math.log(1 + r.saturation));
    let score;
    if (volume !== null) {
        score = 100 * share(volume);
        if (!capped && last30 !== null && last90 > 0) score += Math.max(-r.momentumMax, Math.min(r.momentumMax, (last30 * 3 / last90 - 1) * 10));
    } else if (listings !== null) {
        score = 50 * share(listings);
        basis = 'active listings only';
    } else {
        return out;
    }
    const graded = seen(o.population?.total ?? o.population);
    if (graded !== null) score += Math.min(r.populationMax, 2 * Math.log10(1 + graded));
    out.score = Math.max(0, Math.min(100, Math.round(score)));
    out.level = out.score < r.moderate ? 'low' : out.score < r.high ? 'moderate' : out.score < r.veryHigh ? 'high' : 'very high';
    out.basis = basis;
    return out;
}
