/**
 * The estimate of a card, always worked out here from its stored sales and sources. Stored results are not trusted.
 *
 * Evidence counts only when the server wrote it. The mark is `gradingAdvice`: it comes with imported records and with
 * nothing else, no request could ever set it. A `valuation` without it was sent by a member and is never shown.
 */

import { cents, flagSales, headline, isNum, popularity, trend } from './valuation.js';
import { gradingAdvice } from './grading.js';
import { identityKey } from './identity.js';

const under = (path, keys) => keys.map((key) => `${path}.${key}`);

/** Fields the list has to read for withEstimate(). Titles and addresses of the sales are left out: they are large. */
export const EVIDENCE_PROJECTION = Object.fromEntries([
    'valuation.forIdentity',
    ...under('valuation.current', ['asOf', 'currency', 'basis', 'confidence']),
    ...under('valuation.current.sales', ['price', 'currency', 'date', 'kind', 'match', 'excluded', 'sourceKey']),
    ...under('valuation.current.sources', ['source', 'kind', 'value', 'low', 'high', 'currency']),
    ...under('valuation.current.popularity', ['salesLast30', 'salesLast90', 'activeListings', 'population', 'capped']),
    'gradingAdvice.status',
    ...under('gradingAdvice.recommendation', ['company', 'expectedGrade', 'valueByGrade'])
].map((key) => [key, 1]));

function evidenceOf(card) {
    const v = card.valuation;
    if (!card.gradingAdvice || !v?.current) return null;
    return v.forIdentity && v.forIdentity !== identityKey(card) ? null : v.current;
}

/**
 * @param {object} card in the form of readCard()
 * @returns {object} the card with `valuation` and `gradingAdvice` as they may be shown
 */
export function withEstimate(card) {
    const c = evidenceOf(card);
    if (!c) {
        const { gradingAdvice: _, ...rest } = card;
        return { ...rest, valuation: null };
    }
    const currency = c.currency || 'USD';
    const { asOf } = c;
    const sources = c.sources || [];
    const sales = flagSales(c.sales || [], { currency, asOf });
    const { used, ...value } = headline({ sales, sources, currency, asOf });
    // part of the recorded confidence is how surely the card was identified; that cannot be worked out from the sales
    if (isNum(c.confidence)) value.confidence = cents(c.confidence);
    const current = {
        ...value, currency, asOf, basis: c.basis, gradeBasis: c.gradeBasis,
        ...(used.length ? { source: 'adapter' } : {}), // the page says "Valued from recorded sales"
        comps: used, sales, sources,
        trend: trend(sales, { asOf, currency }),
        popularity: popularity(c.popularity, sales, { asOf })
    };
    return {
        ...card,
        valuation: { current, history: card.valuation.history || [] },
        gradingAdvice: {
            ...gradingAdvice(card.attributes || {}, current, card.gradingAdvice.recommendation),
            computedAt: card.gradingAdvice.computedAt ?? null
        }
    };
}

/**
 * What an edit must store beside the changed fields: when the card becomes another card, its valuation stays with the
 * card it was made for. It counts again when the change is taken back.
 */
export function evidenceMark(before, after) {
    if (!before?.valuation || before.valuation.forIdentity) return {};
    const key = identityKey(before);
    return key === identityKey(after) ? {} : { 'valuation.forIdentity': key };
}
