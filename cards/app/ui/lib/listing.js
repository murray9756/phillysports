// Words for a card's listing (status and asking price). The rules are on the server: api/cards/_lib/listing.js.
import { money } from './format.js';

export const LISTING_LABELS = {
  showcase: 'Showcase only', 'for-sale': 'For sale', 'for-trade': 'For trade', 'sale-or-trade': 'For sale or trade', pending: 'Pending', sold: 'Sold / gone',
};
const LISTING_PILLS = { 'for-sale': 'success', 'for-trade': 'info', 'sale-or-trade': 'success', pending: 'warning', sold: 'plain' };

/** Statuses that show a price (and may take one). */
export const PRICED = ['for-sale', 'sale-or-trade', 'pending'];
/** Statuses that show offers and wants. */
export const OPEN = ['for-sale', 'for-trade', 'sale-or-trade', 'pending'];

/** Class and label of the status badge; null for cards that are only on show. */
export const listingPill = (status) => (LISTING_PILLS[status] ? { cls: `pill pill--${LISTING_PILLS[status]}`, label: LISTING_LABELS[status] } : null);

/** 1250 -> "$12.50" */
export const askingPrice = (cents) => (Number.isInteger(cents) && cents > 0 ? money(cents / 100, 'USD', { cents: true }) : '');

/** "$1,250.5" -> 125050; '' -> null; NaN when it is not an amount. Works on the digits: 0.29 * 100 is not 29. */
export function toCents(text) {
  const s = String(text ?? '').replace(/[$,\s]/g, '');
  if (!s) return null;
  const m = /^(\d{0,9})(?:\.(\d{0,2}))?$/.exec(s);
  if (!m || !(m[1] || m[2])) return NaN;
  return Number(m[1] || 0) * 100 + Number((m[2] || '').padEnd(2, '0'));
}
