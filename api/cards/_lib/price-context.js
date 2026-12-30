/**
 * Asking prices of similar listings, through the site's marketplace client (api/lib/ebay.js, official Browse API).
 * These are asking prices, not sales, and never become an estimate.
 *
 * Off unless CARDS_PRICE_CONTEXT_ENABLED is "true" and the client's own keys are set. One search a day per card identity,
 * shared by all members, and at most MAX_SEARCHES_PER_DAY for the whole site. Any error means "no prices", never a guess.
 *
 * Before switching it on: check that the marketplace's terms for this account allow these figures to be shown and kept
 * for a day. Only figures are kept: no titles, sellers, pictures or addresses.
 */

import { searchItems } from '../../lib/ebay.js';
import { getCollection } from '../../lib/mongodb.js';
import { identity, identityKey, plain } from './identity.js';
import { cents, median } from './valuation.js';

export const LABEL = 'Asking prices of similar listings, not sales';
export const MAX_SEARCHES_PER_DAY = 1000;
const KEEP_MS = 24 * 60 * 60 * 1000;
const TIMEOUT_MS = 8000;
const MIN_LISTINGS = 3;

export const priceContextEnabled = () => process.env.CARDS_PRICE_CONTEXT_ENABLED === 'true'
    && Boolean(process.env.EBAY_APP_ID && process.env.EBAY_CERT_ID);

// Words that mean another article, unless they belong to the name of the card itself
const NOT_ONE_CARD = /\b(lots?|you pick|u pick|pick (a|your)|choose|complete|sets?|singles|break|box|packs?|case|bundle|reprints?|rp|custom|facsimile|digital|proxy|novelty|x\d+|\d+x|\d+ cards)\b/;
const GRADED = /\b(psa|bgs|bvg|sgc|cgc|csg|hga|graded|slab(bed)?)\b/;
const AUTOGRAPH = /\b(autos?|autograph(ed)?|signed|signature)\b/;
const RELIC = /\b(relic|patch|jersey card|game (used|worn|jersey)|memorabilia|swatch)\b/;
const PARALLEL = /\b(refractor|prizm|holo|foil|parallel|chrome|gold|silver|black|rainbow|tiffany|numbered|mojo|cracked ice)\b/;

/** The search text, or null when too little is known about the card to find the same one. */
export function searchText(card) {
    const a = card.attributes || {};
    const id = identity(card);
    if (id.type !== 'card' || !id.year || !id.set || !id.number || !id.players.length) return null;
    return [id.year, id.set, plain(a.cardNumber), id.players[0], id.parallel, id.autograph ? 'auto' : '', id.grade === 'raw' ? '' : id.grade]
        .filter(Boolean).join(' ').slice(0, 100);
}

/** Does the title of a listing name this card? Strict: a missed listing does no harm, a wrong one does. */
export function isSimilar(title, card) {
    const id = identity(card);
    const t = ` ${String(title).normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase().replace(/[^a-z0-9.]+/g, ' ').replace(/\bno\.?(?=\d)/g, ' ').replace(/\.(?!\d)/g, ' ').replace(/ +/g, ' ').trim()} `;
    const has = (text) => String(text).split(' ').filter(Boolean).every((word) => t.includes(` ${word} `));
    const own = `${id.set} ${id.parallel}`;
    const other = (pattern) => pattern.test(t) && !pattern.test(own);

    return has(id.year) && has(id.set) && has(id.parallel) && id.players.every(has)
        && [id.number, plain(card.attributes.cardNumber)].some((n) => t.includes(` ${n} `))
        && !other(NOT_ONE_CARD)
        && (id.parallel ? true : !other(PARALLEL))
        && AUTOGRAPH.test(t) === id.autograph
        && RELIC.test(t) === id.relic
        && (id.grade === 'raw' ? !GRADED.test(t) : t.includes(` ${id.grade} `));
}

/** @param {Array<{title, price, currency, buyingOptions}>} items as searchItems() returns them */
export function summarize(items, card) {
    const prices = items
        .filter((i) => i.currency === 'USD' && i.price > 0 && i.buyingOptions?.includes('FIXED_PRICE') && isSimilar(i.title, card)) // a running bid is no asking price
        .map((i) => i.price);
    const middle = median(prices);
    const kept = prices.filter((p) => p <= middle * 4);
    if (kept.length < MIN_LISTINGS) return { available: false, reason: 'too-few' };
    return { available: true, label: LABEL, count: kept.length, low: cents(Math.min(...kept)), median: cents(median(kept)), high: cents(Math.max(...kept)), currency: 'USD' };
}

/** Counts one search against the total of the day; false when it is used up. */
async function mayStillSearch(store, now) {
    const result = await store.findOneAndUpdate(
        { _id: `searches:${now.toISOString().slice(0, 10)}` },
        { $inc: { searches: 1 }, $set: { expiresAt: new Date(now.getTime() + 2 * KEEP_MS) } },
        { upsert: true, returnDocument: 'after' }
    );
    const searches = (result?.value ?? result)?.searches; // the driver returns { value } up to version 5
    return Number.isInteger(searches) && searches <= MAX_SEARCHES_PER_DAY;
}

function inTime(promise) {
    let timer;
    const late = new Promise((_, reject) => { timer = setTimeout(() => reject(new Error('no answer in time')), TIMEOUT_MS); });
    return Promise.race([promise, late]).finally(() => clearTimeout(timer));
}

/** Never throws. @returns {Promise<{available: boolean, reason?: string}>} with the figures of summarize() */
export async function priceContext(card, { now = new Date() } = {}) {
    if (!priceContextEnabled()) return { available: false, reason: 'off' };
    const query = searchText(card);
    if (!query) return { available: false, reason: 'not-enough-details' };
    try {
        const store = await getCollection('card_price_context');
        const _id = `card:${identityKey(card)}`;
        const kept = await store.findOne({ _id });
        if (kept?.result && kept.expiresAt > now) return kept.result;
        if (!await mayStillSearch(store, now)) return { available: false, reason: 'unavailable' };
        const { items } = await inTime(searchItems({ query, limit: 100 }));
        const result = { ...summarize(items, card), asOf: now.toISOString().slice(0, 10) };
        await store.updateOne({ _id }, { $set: { result, expiresAt: new Date(now.getTime() + KEEP_MS) } }, { upsert: true });
        return result;
    } catch (error) {
        console.error('Card price context:', String(error?.message).slice(0, 200));
        return { available: false, reason: 'unavailable' };
    }
}
