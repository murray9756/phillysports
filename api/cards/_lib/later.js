/**
 * Not built yet: the two steps that need a contract with a provider first. This file fixes how they will be called, so
 * that little else has to change. There is no provider code and no key here; both functions always answer null, and
 * nothing calls them yet.
 */

/** Off unless CARDS_AI_IDENTIFY_ENABLED is "true". Switching it on has no effect until identifyCard() is written. */
export const identifyEnabled = () => process.env.CARDS_AI_IDENTIFY_ENABLED === 'true';

/**
 * Suggest what card a photo shows. The member confirms or corrects every field before anything is saved, and the
 * answer goes through checkFields() like typed text. Needs a limit per member and a spending limit per day.
 *
 * @param {{front: Buffer, back: Buffer|null}} photos cleaned by photo.js
 * @returns {Promise<{attributes: object, confidence: Object<string, number>}|null>} fields as in api/lib/item-types.js,
 *          with 0 to 1 for each; null = no suggestion
 */
export async function identifyCard(photos) {
    return null;
}

/**
 * Recorded sales of a card from a licensed provider. The server stores them as `valuation.current` (sales, sources, asOf,
 * currency, basis) together with `gradingAdvice: { recommendation: { company, valueByGrade } }`, see estimate.js;
 * everything shown is then worked out from them. Repeated sales must be removed before storing: uniqueSales() in valuation.js.
 *
 * @param {object} identity as in identity.js; one request per identity, shared by all members
 * @returns {Promise<{asOf: string, sales: object[], sources: object[], valueByGrade: object[]}|null>} forms as in valuation.js
 */
export async function soldPrices(identity) {
    return null;
}
