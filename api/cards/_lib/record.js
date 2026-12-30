/**
 * Form of a stored item.
 *
 * readCard(doc)          a stored record in the form the page expects, whatever was stored. Wrong types are
 *                        converted or emptied, everything that is right stays as it is. null = cannot be shown.
 * checkFields(body, ..)  what a member sends: checked, trimmed, unknown fields dropped.
 *
 * Both use the same field lists below. A field type is a function (value, at, problems): with `problems` (saving)
 * it reports what is wrong, without (reading) it makes the best of the value.
 */

import { ITEM_TYPES } from '../../lib/item-types.js';
import { textProblem } from './text.js';
import { checkListing, readListing } from './listing.js';
import { ownerIdOf } from './owner.js';

const CARD_ID_RE = /^[a-zA-Z0-9-]{1,64}$/;
const MAX_MONEY = 100000000;

/** The id when it is one plain, well-formed text, otherwise null. */
export function plainId(value) {
    return typeof value === 'string' && CARD_ID_RE.test(value) ? value : null;
}

/** Known item type; the founding cards were first stored as "sports-card". */
export function itemType(value) {
    if (value === 'sports-card') return 'card';
    return typeof value === 'string' && Object.hasOwn(ITEM_TYPES, value) ? value : null;
}

export function isPlain(v) {
    if (v === null || typeof v !== 'object' || Array.isArray(v)) return false;
    const proto = Object.getPrototypeOf(v);
    return proto === Object.prototype || proto === null;
}

function wrong(at, problems, why) {
    if (problems) problems.push(`${at} ${why}`);
    return null;
}

// ---- field types

const text = (max, options) => (v, at, problems) => {
    if (v instanceof Date && !problems) return Number.isNaN(v.getTime()) ? null : v.toISOString().slice(0, 10);
    if (typeof v === 'number' && Number.isFinite(v)) v = String(v);
    if (typeof v !== 'string') return wrong(at, problems, 'must be text');
    if (!problems) return v.length > max ? v.slice(0, max) : v;
    v = v.replace(/\s+/g, ' ').trim();
    const why = textProblem(v, max, options);
    return why ? wrong(at, problems, why) : v;
};
const basic = (max) => text(max, { basic: true });
const code = (max) => text(max, { digits: true });

const number = (lo, hi, { whole = false } = {}) => (v, at, problems) => {
    if (typeof v === 'string' && v.trim()) v = Number(v.replace(/[$,\s]/g, ''));
    if (typeof v !== 'number' || !Number.isFinite(v) || v < lo || v > hi || (whole && !Number.isInteger(v))) {
        return wrong(at, problems, `must be a ${whole ? 'whole ' : ''}number from ${lo} to ${hi}`);
    }
    return v;
};
const money = number(0, MAX_MONEY);

const boolean = (v, at, problems) => {
    if (typeof v === 'boolean') return v;
    if (problems) return wrong(at, problems, 'must be true or false');
    return v === 'true' || v === 1;
};

const oneOf = (options) => (v, at, problems) => {
    const s = typeof v === 'string' ? v.trim().toLowerCase() : null;
    if (problems) return s === '' ? null : options.includes(s) ? s : wrong(at, problems, `must be one of: ${options.join(', ')}`);
    return s ? s.slice(0, 40) : null;
};

const day = (v, at, problems) => {
    if (!problems) return text(40)(v);
    const ok = typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(Date.parse(v));
    return ok ? v : wrong(at, problems, 'must be a date (YYYY-MM-DD)');
};

const currency = (v, at, problems) => {
    if (typeof v === 'string' && /^[a-z]{3}$/i.test(v)) return v.toUpperCase();
    return problems ? wrong(at, problems, 'must be a three-letter currency code') : 'USD'; // the page cannot format an unknown code
};

const link = (v, at, problems) => (typeof v === 'string' && v.length <= 1000 && /^https?:\/\/[^\s<>"]+$/i.test(v)
    ? v : wrong(at, problems, 'must be a web address'));

/** Certificate check of a grading company. The page presents it as the grader's own, so no other site is accepted, in stored records neither. */
const GRADER_RE = /^https:\/\/(?:[a-z0-9-]+\.)*(?:psacard|beckett|gosgc|cgccards|gohga|taggrading)\.com(?:[/?#]|$)/i;
const graderLink = (v, at, problems) => {
    const url = link(v, at, problems);
    return url === null || GRADER_RE.test(url) ? url : wrong(at, problems, 'must be an address of the grading company');
};

/** Where a photo is served; only the server writes these. */
const address = (v) => (typeof v === 'string' && v.length <= 2000 && /^(https?:\/\/|\/|img\/)/i.test(v) ? v : null);

const list = (type, max) => (v, at, problems) => {
    if (!Array.isArray(v)) { wrong(at, problems, 'must be a list'); return []; }
    if (v.length > max) wrong(at, problems, `has more than ${max} entries`);
    return v.slice(0, max).filter((x) => x !== null && x !== undefined).map((x) => type(x, at, problems)).filter((x) => x !== null);
};

/** Fixed fields. Reading keeps fields that are not listed, saving drops them. */
const object = (fields) => (v, at, problems) => {
    if (!isPlain(v)) return wrong(at, problems, 'has the wrong form');
    const out = problems ? {} : { ...v };
    for (const [key, type] of Object.entries(fields)) {
        if (!Object.hasOwn(v, key) || v[key] === undefined) continue;
        out[key] = v[key] === null ? null : type(v[key], `${at}: ${key}`, problems);
    }
    return out;
};

const person = object({ name: text(80), team: text(80), position: text(40), role: text(40) });
const people = (v, at, problems) => {
    const entries = Array.isArray(v) ? v : problems ? null : [v];
    if (!entries) { wrong(at, problems, 'must be a list'); return []; }
    if (entries.length > 20) wrong(at, problems, 'has more than 20 entries');
    return entries.slice(0, 20)
        .map((p) => (isPlain(p) ? p : { name: p }))
        .filter((p) => p.name !== null && p.name !== undefined && p.name !== '')
        .map((p) => person(p, at, problems))
        .filter((p) => p && p.name);
};

/** { present, ... }; a plain true or false is read as "present". */
const presence = (fields) => (v, at, problems) => (typeof v === 'boolean' && !problems ? { present: v } : object({ present: boolean, ...fields })(v, at, problems));

/** Numbers by name, such as subgrades. */
const numbersByName = (v, at, problems) => {
    if (!isPlain(v)) return wrong(at, problems, 'has the wrong form');
    const grade = number(0, 10);
    return Object.fromEntries(Object.entries(v).slice(0, 10).filter(([k, x]) => /^[A-Za-z ]{1,20}$/.test(k) && x !== null).map(([k, x]) => [k, grade(x, at, problems)]));
};

// ---- fields

const GRADING = object({
    graded: boolean, company: text(20), grade: number(0, 10), gradeLabel: text(40), qualifier: text(20), subgrades: numbersByName,
    certNumber: code(30), autoGrade: number(0, 10), verifyUrl: graderLink
});
const COUNT = number(0, 1000000, { whole: true });

/** By the `type` names used in api/lib/item-types.js */
const KINDS = {
    text: () => text(200),
    textarea: () => text(2000),
    number: () => number(0, 1000000),
    boolean: () => boolean,
    date: () => day,
    select: (def) => oneOf(def.options),
    players: () => people,
    serial: () => object({ numbered: boolean, number: COUNT, totalPrint: COUNT, of: COUNT }),
    autograph: () => presence({ type: text(40), onCard: boolean, authenticated: boolean, company: text(40), certNumber: code(30) }),
    relic: () => presence({ type: text(60), player: text(80) }),
    grading: () => GRADING,
    authentication: () => object({ authenticated: boolean, company: text(40), certNumber: code(30) })
};

/** Allowed on every type, beside the fields of the type itself; includes every list and object the card list reads. */
const COMMON = {
    signedBy: people,
    serial: KINDS.serial(), autograph: KINDS.autograph(), relic: KINDS.relic(), authentication: KINDS.authentication(),
    year: number(1800, 2100, { whole: true }),
    copyrightYear: number(1800, 2100, { whole: true }),
    quantity: number(1, 9999, { whole: true }),
    player: text(80),
    players: people,
    team: text(80),
    cardNumber: code(30),
    league: text(40), season: text(40), manufacturer: text(80), subset: text(120), variant: text(120), holder: text(40),
    shortPrint: boolean,
    grading: GRADING,
    condition: object({
        estimate: text(40), range: list(number(0, 10), 2), centering: object({ lr: text(20), tb: text(20) }),
        corners: text(300), edges: text(300), surface: text(300), defects: list(text(120), 20), note: text(300)
    })
};

const ATTRIBUTES = Object.fromEntries(Object.entries(ITEM_TYPES).map(([type, def]) => [type, object({
    ...Object.fromEntries(Object.entries(def.attributes).map(([key, field]) => [key, KINDS[field.type](field)])),
    ...COMMON
})]));

const SALE = object({
    title: basic(300), price: money, currency, date: day, venue: basic(80), kind: basic(40), grade: basic(40), url: link,
    match: basic(40), sourceKey: basic(40), excluded: basic(80)
});
const VALUATION = object({
    current: object({
        low: money, mid: money, high: money, currency, asOf: day, confidence: number(0, 1), basis: basic(40), gradeBasis: basic(120), method: basic(200),
        comps: list(SALE, 500), sales: list(SALE, 500),
        sources: list(object({
            source: basic(40), label: basic(200), value: money, low: money, high: money, count: COUNT, kind: basic(40), currency, asOf: day, url: link,
            windowDays: COUNT, status: basic(40)
        }), 50),
        trend: object({ direction: basic(20), changePct: number(-100, 1000000), windowDays: COUNT, basis: basic(200), computedBy: basic(40) }),
        popularity: object({
            score: number(0, 100), level: basic(20), salesLast30: COUNT, salesLast90: COUNT, activeListings: COUNT, population: COUNT,
            notes: basic(500), basis: basic(200), computedBy: basic(40), capped: boolean
        })
    }),
    history: list(object({ low: money, mid: money, high: money, currency, asOf: day }), 500)
});

const ANY_NUMBER = number(-MAX_MONEY, MAX_MONEY);
const ADVICE = object({
    status: text(20), decidedBy: text(40), rationale: text(500), confidence: number(0, 1), computedAt: text(40),
    recommendation: object({
        company: text(20),
        expectedGrade: object({
            mostLikely: ANY_NUMBER, low: ANY_NUMBER, high: ANY_NUMBER, confidence: ANY_NUMBER, source: text(100), rationale: text(500),
            probabilities: list(object({ grade: ANY_NUMBER, p: ANY_NUMBER }), 20)
        }),
        valueByGrade: list(object({ grade: ANY_NUMBER, label: text(40), value: ANY_NUMBER, count: ANY_NUMBER, url: link }), 50),
        rawValue: ANY_NUMBER,
        gradingCost: object({
            company: text(20), tier: text(40), fee: ANY_NUMBER, shipping: ANY_NUMBER, insurance: ANY_NUMBER, total: ANY_NUMBER, currency, asOf: text(40),
            verifyBeforeUse: boolean, url: link
        }),
        expectedValueGraded: ANY_NUMBER, expectedNetGain: ANY_NUMBER, requiredGain: ANY_NUMBER, probBreakEven: ANY_NUMBER, breakEvenGrade: ANY_NUMBER,
        downside: object({ grade: ANY_NUMBER, value: ANY_NUMBER, netLoss: ANY_NUMBER }),
        evByGrade: list(object({ grade: ANY_NUMBER, p: ANY_NUMBER, value: ANY_NUMBER, basis: text(40) }), 20)
    })
});

const SIZES = { sm: address, md: address, lg: address, w: number(1, 20000), h: number(1, 20000) };
const SIDE = object({ url: address, renditions: object({ ...SIZES, holder: object(SIZES) }) });
const IMAGES = object({ front: photoSide, back: photoSide, angle1: SIDE, angle2: SIDE, displayMode: text(20), og: address });

/** Front or back; a side that has only one address uses it for every size. */
function photoSide(v) {
    const side = typeof v === 'string' ? { url: v } : v;
    const out = SIDE(side);
    if (!out) return null;
    const r = out.renditions;
    const known = r && (r.md || r.sm || r.lg);
    if (known) return { ...out, renditions: { ...r, sm: r.sm || known, md: r.md || known, lg: r.lg || known } };
    return out.url ? { ...out, renditions: { sm: out.url, md: out.url, lg: out.url, holder: null } } : null;
}

// ---- reading

/** @returns {object|null} the item without _id, or null when it has no usable id */
export function readCard(doc) {
    if (!isPlain(doc) || !plainId(doc.id)) return null;
    // the review is for the owner and moderators: review.js; what was paid for a card and when (imported lists) is nobody else's business
    const { _id, review, hidden, hiddenInfo, acquisition, ...card } = doc;
    card.type = itemType(doc.type) || 'other';
    card.title = (text(300)(doc.title) || '').trim() || 'Untitled item';
    card.subtitle = text(300)(doc.subtitle) || '';
    card.tags = list(text(80), 50)(doc.tags);
    card.publicNotes = text(5000)(doc.publicNotes) || '';
    card.attributes = ATTRIBUTES[card.type](doc.attributes) || {};
    card.images = IMAGES(doc.images);
    card.listing = readListing(doc.listing);
    card.valuation = VALUATION(doc.valuation);
    if ('gradingAdvice' in doc) card.gradingAdvice = ADVICE(doc.gradingAdvice);
    for (const key of ['added', 'updatedAt']) {
        const date = doc[key] instanceof Date && !Number.isNaN(doc[key].getTime()) ? doc[key].toISOString() : text(40)(doc[key]);
        card[key] = /^\d{4}-\d{2}-\d{2}/.test(date || '') ? date : null;
    }
    if (card.added) card.added = card.added.slice(0, 10);
    if ('ownerId' in doc) card.ownerId = text(64)(ownerIdOf(doc) || doc.ownerId);
    for (const key of ['ownerUsername', 'ownerDisplayName']) if (key in doc) card[key] = text(80)(doc[key]);
    return card;
}

/** Cards without a review (the founding ones, and all from before it existed) count as approved. */
export const isApproved = (doc) => [undefined, null, 'approved'].includes(doc?.review?.state);

/**
 * The card for everybody. One that waits for review, was not approved or is hidden gives null: every address answers as if
 * it did not exist. `hidden: true` is set by a moderator, or by hand in the database.
 */
export function readCardSafely(doc, convert) {
    if (doc?.hidden === true) return null;
    if (!isApproved(doc)) return null;
    return readAnyCard(doc, convert);
}

/** readCard that never throws: a record that cannot be shown is logged by its database id and left out. Also for cards that are not public. */
export function readAnyCard(doc, convert = (card) => card) {
    try {
        const card = readCard(doc);
        if (card) return convert(card);
        console.error('Cards API: skipped a record without a usable id:', String(doc?._id));
    } catch (error) {
        console.error('Cards API: skipped a record that cannot be shown:', String(doc?._id), error?.message);
    }
    return null;
}

// ---- saving

// A `valuation` that is sent is dropped like any unknown field: estimates are worked out by the server (estimate.js)
const WRITABLE = { title: text(200), subtitle: text(200), tags: list(text(40), 20), publicNotes: text(2000) };
const LABELS = { title: 'Title', subtitle: 'Subtitle', tags: 'Tags', publicNotes: 'Notes' };

/**
 * The fields of `body` that a member may set, checked and in stored form. Details that are not sent stay as they are
 * (null empties one), so that a form with a few fields cannot wipe the others.
 * @param {object} [stored] the card before the change
 * @returns {{fields: object, problems: string[]}} nothing may be saved when there are problems
 */
export function checkFields(body, type, stored) {
    const problems = [];
    const fields = {};
    if (!isPlain(body)) return { fields, problems: ['The request has the wrong form'] };
    for (const [key, check] of Object.entries(WRITABLE)) {
        if (!Object.hasOwn(body, key) || body[key] === undefined) continue;
        fields[key] = body[key] === null ? (key === 'tags' ? [] : '') : check(body[key], LABELS[key], problems);
    }
    if (fields.title === '') problems.push('Title is required');
    if (Object.hasOwn(body, 'attributes') && body.attributes !== undefined) {
        const sent = body.attributes === null ? {} : ATTRIBUTES[type](body.attributes, 'Details', problems);
        fields.attributes = sent && body.attributes !== null && isPlain(stored?.attributes) ? { ...stored.attributes, ...sent } : sent;
    }
    if (Object.hasOwn(body, 'listing') && body.listing !== undefined) {
        const { listing, problems: wrongs } = checkListing(stored?.listing, body.listing);
        fields.listing = listing;
        problems.push(...wrongs);
    }
    return { fields, problems };
}
