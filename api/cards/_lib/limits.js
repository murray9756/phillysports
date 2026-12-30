/**
 * How much one member may do. The numbers are generous placeholders.
 *
 * Uses checkRateLimit() of api/lib/rateLimit.js and not its rateLimit(): that one lets everything pass when the limiter
 * has an error, and counts each address (so each card) and each network separately. Here an error refuses the request.
 */

import { checkRateLimit } from '../../lib/rateLimit.js';
import { PHOTO_SIDES, photoUrls } from './card-photos.js';
import { isStoredPhoto } from './photo-store.js';
import { cardsOf } from './owner.js';

/** action -> kind of limit in RATE_LIMITS of api/lib/rateLimit.js */
const LIMITS = {
    create: 'sensitive', // 20 an hour
    edit: 'api', // 60 a minute, deleting included
    upload: 'search', // 30 requests a minute
    'price-context': 'sensitive', // 20 an hour
    report: 'sensitive', // 20 an hour
    review: 'api' // a moderator's decisions: 60 a minute
};
export const MAX_CARDS_PER_MEMBER = Number.MAX_SAFE_INTEGER; // Unlimited for testing
export const MAX_BYTES_PER_MEMBER = 1024 * 1024 * 1024; // 1 GB of photos
const UNKNOWN_SIDE_BYTES = 1024 * 1024; // photos stored before the size was noted

/** Counts one action of a member. When it returns false, the answer has been sent. */
export async function withinLimit(res, action, userId) {
    try {
        const result = await checkRateLimit(`cards:${userId}`, `cards/${action}`, LIMITS[action]);
        if (result?.allowed === true) return true;
        res.setHeader('Retry-After', result.retryAfter);
        res.status(429).json({ error: 'Too many requests. Please try again later.', retryAfter: result.retryAfter });
    } catch (error) {
        console.error('Cards limit check failed, request refused:', error.message);
        res.status(503).json({ error: 'This is not possible at the moment. Please try again.' });
    }
    return false;
}

export async function hasRoomForCard(cards, userId) {
    return await cards.countDocuments(cardsOf(userId)) < MAX_CARDS_PER_MEMBER;
}

/** Photos of a member in the file store. Added up here, so that a malformed record cannot make the sum fail. */
export async function hasRoomForPhotos(cards, userId) {
    let bytes = 0;
    for await (const { id, images, review } of cards.find(cardsOf(userId), { projection: { id: 1, images: 1, 'review.draft.images': 1 } })) {
        // a photo that waits for review takes its place beside the approved one
        for (const side of [images, review?.draft?.images].flatMap((set) => PHOTO_SIDES.map((name) => set?.[name]))) {
            if (!photoUrls(side).some((url) => isStoredPhoto(url, id))) continue;
            bytes += side.bytes > 0 ? side.bytes : UNKNOWN_SIDE_BYTES;
        }
    }
    return bytes < MAX_BYTES_PER_MEMBER;
}
