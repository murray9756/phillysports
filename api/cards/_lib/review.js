/**
 * Review before publishing. The fields of a card are always the version that everybody may see; what waits stands apart.
 *
 * card.review = {
 *   state:  'pending' | 'approved' | 'rejected'   the card itself. No review at all = approved (founding and older cards)
 *   edit:   null | 'pending' | 'rejected'         a change of an approved card
 *   draft:  null | {title, ..., attributes, images}   only what is different from the approved version; null in it = emptied
 *   queue:  null | 'waiting' | 'rejected'         where moderators find it
 *   rev:    number, one higher with every change: a decision counts only for the version that was looked at
 *   since, reason, decidedAt, decidedBy
 * }
 * card.hidden = true, card.hiddenInfo = {at, by, reason}   taken down by a moderator. `hidden` alone was set by hand in the database.
 *
 * Status, price, offers and wants (card.listing) are not reviewed; they count at once.
 */

import { isApproved, isPlain, readAnyCard } from './record.js';
import { isPhilly } from './philly.js';
import { evidenceMark, withEstimate } from './estimate.js';
import { allPhotoUrls } from './card-photos.js';

const TEXTS = ['title', 'subtitle', 'tags', 'publicNotes'];
const CONTENT = [...TEXTS, 'attributes'];
export const MAX_TRIES = 5; // of a change, when others write to the same card at the same moment

/** On unless CARDS_REVIEW_REQUIRED is "false". */
export const reviewRequired = () => String(process.env.CARDS_REVIEW_REQUIRED ?? '').trim().toLowerCase() !== 'false';

export const newReview = (now) => ({ state: 'pending', edit: null, draft: null, queue: 'waiting', rev: 1, since: now, reason: '' });

/** The stored review in a dependable form. A state that is not known counts as waiting. */
export function reviewOf(doc) {
    const r = isPlain(doc?.review) ? doc.review : {};
    const state = isApproved(doc) ? 'approved' : r.state === 'rejected' ? 'rejected' : 'pending';
    const draft = state === 'approved' && isPlain(r.draft) ? r.draft : null;
    return {
        ...r, state, draft,
        edit: draft ? (r.edit === 'rejected' ? 'rejected' : 'pending') : null,
        queue: r.queue ?? null, rev: Number.isInteger(r.rev) ? r.rev : 0, since: r.since ?? null, reason: typeof r.reason === 'string' ? r.reason : ''
    };
}

/** What a change must find unchanged when it is written. */
const sameRev = (doc) => ({ 'review.rev': doc.review?.rev ?? null });

export const hiddenByModerator = (doc) => doc?.hidden === true && isPlain(doc.hiddenInfo);

/** The card as its owner last saved it: the approved version with the changes that wait. */
export function withDraft(doc) {
    const { draft } = reviewOf(doc);
    if (!draft) return doc;
    const next = { ...doc };
    for (const key of TEXTS) if (Object.hasOwn(draft, key)) next[key] = draft[key];
    if (isPlain(draft.attributes)) next.attributes = { ...(isPlain(doc.attributes) ? doc.attributes : {}), ...draft.attributes };
    if (isPlain(draft.images)) next.images = { displayMode: 'card', ...(isPlain(doc.images) ? doc.images : {}), ...draft.images };
    const mark = evidenceMark(readAnyCard(doc), readAnyCard(next))['valuation.forIdentity'];
    if (mark) next.valuation = { ...doc.valuation, forIdentity: mark };
    return next;
}

/** One word for the owner: approved, pending, rejected, hidden, edit-pending or edit-rejected. */
export function reviewState(doc) {
    const { state, edit } = reviewOf(doc);
    return hiddenByModerator(doc) ? 'hidden' : edit ? `edit-${edit}` : state;
}

export function ownerReview(doc) {
    const state = reviewState(doc);
    const reason = state === 'hidden' ? doc.hiddenInfo.reason : state.endsWith('rejected') ? reviewOf(doc).reason : '';
    return { state, reason: typeof reason === 'string' ? reason : '' };
}

/** The card for its owner, waiting changes and state included, or null (missing, malformed, or taken off by hand). */
export function ownerCard(doc) {
    if (!doc || (doc.hidden === true && !hiddenByModerator(doc))) return null;
    const card = readAnyCard(withDraft(doc), withEstimate);
    return card && { ...card, review: ownerReview(doc) };
}

/** Same data, whatever the order of the keys. */
function same(a, b) {
    if (a === b) return true;
    if (!isPlain(a) || !isPlain(b)) return Array.isArray(a) && Array.isArray(b) ? a.length === b.length && a.every((x, i) => same(x, b[i])) : JSON.stringify(a) === JSON.stringify(b);
    const keys = Object.keys(a);
    return keys.length === Object.keys(b).length && keys.every((k) => Object.hasOwn(b, k) && same(a[k], b[k]));
}

/** What `next` has different from `base`; null where it has nothing. */
function difference(base, next) {
    const a = isPlain(base) ? base : {};
    const b = isPlain(next) ? next : {};
    return Object.fromEntries([...new Set([...Object.keys(a), ...Object.keys(b)])].filter((k) => !same(a[k] ?? null, b[k] ?? null)).map((k) => [k, b[k] ?? null]));
}

/** What is written when new content becomes the version everybody sees. */
function contentSet(doc, fields, images) {
    const $set = { ...fields };
    if (images && isPlain(doc.images) && doc.images.front) {
        for (const [key, value] of Object.entries(images)) $set[`images.${key}`] = value; // another request may be changing the others at this moment
    } else if (images) $set.images = { displayMode: 'card', ...readAnyCard(doc)?.images, ...images };
    if (Object.keys(fields).length) {
        const before = readAnyCard(doc);
        const next = readAnyCard({ ...doc, ...fields });
        if (before && next) {
            // a mark set by hand stays; one that came from the old title or team does not
            const byHand = before.isPhillySports === true && !isPhilly({ ...before, isPhillySports: false });
            Object.assign($set, { isPhillySports: isPhilly({ ...next, isPhillySports: byHand }) }, evidenceMark(before, next));
        }
    }
    return $set;
}

/** Every stored picture of a card, those that wait for review included. */
export const allFiles = (doc) => [...allPhotoUrls(readAnyCard(doc)?.images), ...allPhotoUrls(reviewOf(doc).draft?.images)];
const unused = (before, after) => { const kept = new Set(allFiles(after)); return allFiles(before).filter((url) => !kept.has(url)); };

/**
 * A change by the owner.
 * @param {object} doc the stored card
 * @param {object} change `fields` from checkFields() against withDraft(doc), `images` by side (null removes one)
 * @returns {{filter: object, $set: object, files: string[]}} `filter` goes with the ids: when nothing matches, the card was changed
 *          in the meantime and all is worked out again. `files` are pictures that are no longer used after the change
 */
export function ownerChange(doc, { fields = {}, images = null }, now) {
    const review = reviewOf(doc);
    const content = Object.fromEntries(CONTENT.filter((k) => fields[k] !== undefined).map((k) => [k, fields[k]]));
    const listing = fields.listing === undefined ? {} : { listing: fields.listing };
    if (!images && !Object.keys(content).length) return { filter: {}, $set: { ...listing, updatedAt: now }, files: [] };

    const since = review.queue === 'waiting' && review.since ? review.since : now; // keeps its place in the queue
    const waiting = { rev: review.rev + 1, since, queue: 'waiting', reason: '' };
    const filter = sameRev(doc);

    if (review.state === 'approved' && (review.draft || reviewRequired())) {
        const version = withDraft(doc);
        const next = { ...version, ...content, images: images ? { ...(isPlain(version.images) ? version.images : {}), ...images } : version.images };
        const draft = Object.fromEntries(TEXTS.filter((k) => !same(doc[k] ?? null, next[k] ?? null)).map((k) => [k, next[k]]));
        for (const key of ['attributes', 'images']) {
            const parts = difference(doc[key], next[key]);
            if (key === 'images') delete parts.displayMode;
            if (Object.keys(parts).length) draft[key] = parts;
        }
        const left = Object.keys(draft).length > 0; // everything taken back: nothing waits
        const stored = { ...review, ...waiting, ...(left ? { draft, edit: 'pending' } : { draft: null, edit: null, queue: null }) };
        const $set = { ...listing, ...(fields.listing ? { updatedAt: now } : {}), review: stored }; // `updatedAt` is public: a waiting change does not show in it
        return { filter, $set, files: unused(doc, { ...doc, review: stored }) };
    }

    const $set = { ...listing, ...contentSet(doc, content, images), updatedAt: now };
    if (review.state !== 'approved') $set.review = { ...review, ...waiting, state: 'pending' };
    return { filter, $set, files: images ? unused(doc, { ...doc, images: { ...(isPlain(doc.images) ? doc.images : {}), ...images } }) : [] };
}

/**
 * A moderator's yes or no to what waits (or was refused before).
 * @returns {null|{filter, $set, files}} null when there is nothing to decide
 */
export function decision(doc, approve, { by, reason = '', now }) {
    const review = reviewOf(doc);
    if (review.state === 'approved' && !review.draft) return null;
    const decided = { ...review, rev: review.rev + 1, decidedAt: now, decidedBy: by };
    if (!approve) {
        const refused = review.draft ? { edit: 'rejected' } : { state: 'rejected' };
        return { filter: sameRev(doc), $set: { review: { ...decided, ...refused, queue: 'rejected', reason } }, files: [] };
    }
    const next = { ...decided, state: 'approved', edit: null, draft: null, queue: null, reason: '' };
    if (!review.draft) return { filter: sameRev(doc), $set: { review: next, updatedAt: now }, files: [] };
    const version = withDraft(doc);
    const fields = Object.fromEntries(CONTENT.filter((k) => Object.hasOwn(review.draft, k)).map((k) => [k, version[k]]));
    return {
        filter: sameRev(doc),
        $set: { ...contentSet(doc, fields, review.draft.images || null), review: next, updatedAt: now },
        files: unused(doc, { ...version, review: next })
    };
}

const PHOTOS = ['front', 'back', 'angle1', 'angle2'];
const blank = (v) => v === null || v === undefined || v === '' || (Array.isArray(v) && !v.length);
const thumb = (side) => side?.renditions?.md || side?.url || null;

function changedFields(a, b, at = '') {
    if (isPlain(a) || isPlain(b)) {
        const [x, y] = [a, b].map((v) => (isPlain(v) ? v : {}));
        return [...new Set([...Object.keys(x), ...Object.keys(y)])].flatMap((k) => changedFields(x[k], y[k], at ? `${at}.${k}` : k));
    }
    return same(a, b) || (blank(a) && blank(b)) ? [] : [{ field: at, before: a ?? null, after: b ?? null }];
}

/** What a moderator looks at: every field and photo that would become public, for an edit only the changed ones. */
export function forReview(doc) {
    const { draft } = reviewOf(doc);
    const next = readAnyCard(withDraft(doc));
    if (!next) return null;
    const before = draft ? readAnyCard(doc) : null;
    const texts = (card) => ({ title: card?.title, subtitle: card?.subtitle, tags: card?.tags, publicNotes: card?.publicNotes, details: card?.attributes });
    return {
        kind: draft ? 'edit' : 'new',
        title: next.title,
        type: next.type,
        fields: changedFields(before ? texts(before) : {}, texts(next)),
        photos: PHOTOS.map((side) => ({ side, before: thumb(before?.images?.[side]), after: thumb(next.images?.[side]) })).filter((p) => p.before !== p.after)
    };
}
