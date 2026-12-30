/**
 * Is a card for sale or trade, and at what price. Set by the owner only. The site takes no part in the deal: there is
 * no payment, no commission and no other currency than the plain asking price.
 *
 * card.listing = { status, askingPriceCents: whole number or null (US dollars), openToOffers: boolean, wants: text }
 */

import { textProblem } from './text.js';

export const STATUSES = ['showcase', 'for-sale', 'for-trade', 'sale-or-trade', 'pending', 'sold'];
export const OFFERED = ['for-sale', 'for-trade', 'sale-or-trade'];
const OPEN = [...OFFERED, 'pending'];
const PRICED = ['for-sale', 'sale-or-trade', 'pending']; // the others have no asking price
export const MAX_PRICE_CENTS = 100000000; // $1,000,000
const MAX_WANTS = 300;

const isPrice = (v) => Number.isInteger(v) && v >= 1 && v <= MAX_PRICE_CENTS;

/** A stored listing as the page expects it, whatever was stored. */
export function readListing(stored) {
    const status = STATUSES.includes(stored?.status) ? stored.status : 'showcase';
    const open = OPEN.includes(status);
    return {
        status,
        askingPriceCents: PRICED.includes(status) && isPrice(stored.askingPriceCents) ? stored.askingPriceCents : null,
        openToOffers: open && stored.openToOffers === true,
        wants: open && typeof stored.wants === 'string' ? stored.wants.slice(0, MAX_WANTS) : ''
    };
}

/**
 * The listing after a change. Fields that are not sent stay as they are.
 * @param {object|undefined} stored
 * @param {object} input what the owner sent
 * @returns {{listing: object, problems: string[]}} nothing may be saved when there are problems
 */
export function checkListing(stored, input) {
    const before = readListing(stored);
    const problems = [];
    const result = (listing) => ({ listing, problems });
    if (input === null || typeof input !== 'object' || Array.isArray(input)) {
        problems.push('Listing has the wrong form');
        return result(before);
    }

    const next = { ...before };
    for (const key of Object.keys(before)) if (Object.hasOwn(input, key) && input[key] !== undefined) next[key] = input[key];
    if (next.wants === null) next.wants = '';

    if (!STATUSES.includes(next.status)) {
        problems.push(`Status must be one of: ${STATUSES.join(', ')}`);
        return result(before);
    }
    if (next.status === 'pending' && !OPEN.includes(before.status)) problems.push('Only a card that is for sale or trade can be set to pending');

    if (next.askingPriceCents !== null && !isPrice(next.askingPriceCents)) {
        problems.push(`Asking price must be from $0.01 to $${(MAX_PRICE_CENTS / 100).toLocaleString('en-US')}, in whole cents`);
    } else if (typeof input.askingPriceCents === 'number' && !PRICED.includes(next.status)) {
        problems.push('An asking price needs the status "For sale" or "For sale or trade"');
    }
    if (typeof next.openToOffers !== 'boolean') problems.push('Open to offers must be true or false');
    if (typeof next.wants !== 'string') problems.push('What you would like in return must be text');
    else {
        next.wants = next.wants.replace(/\s+/g, ' ').trim();
        const why = textProblem(next.wants, MAX_WANTS);
        if (why) problems.push(`What you would like in return ${why}`);
    }
    if (problems.length) return result(before);

    const listing = readListing(next); // drops what does not go with the new status: a sold card keeps no asking price
    if (['for-sale', 'sale-or-trade'].includes(listing.status) && listing.askingPriceCents === null && !listing.openToOffers) {
        problems.push('Enter an asking price or tick "open to offers"');
    }
    return result(listing);
}
