/**
 * Card Image Upload API
 * POST /api/cards/[id]/images
 * DELETE /api/cards/[id]/images?side=back|angle1|angle2 - Remove one photo (the front can only be replaced)
 *
 * Accepts JSON body with base64-encoded images:
 * {
 *   "front": "data:image/jpeg;base64,...",
 *   "back": "data:image/jpeg;base64,...",
 *   "angle1": "data:image/jpeg;base64,...",  // corner/edge detail
 *   "angle2": "data:image/jpeg;base64,..."   // surface detail
 * }
 *
 * At least one; the others stay as they are. A card needs its front photo first. The page sends one photo per
 * request, because the host limits a request to about 4.5 MB.
 *
 * Every photo is checked, cleaned of hidden data and drawn in three sizes (_lib/card-photos.js) before it is
 * stored in Vercel Blob (_lib/photo-store.js). Card data is updated in MongoDB. On an approved card the change waits for
 * review (_lib/review.js).
 * Requires authentication and card ownership.
 */

import { getCollection } from '../../lib/mongodb.js';
import { authenticate } from '../../lib/auth.js';
import { plainId, readAnyCard, readCardSafely } from '../_lib/record.js';
import { MAX_BYTES, PhotoError } from '../_lib/photo.js';
import { PHOTO_SIDES, photoUrls, storeSide } from '../_lib/card-photos.js';
import { removePhotos } from '../_lib/photo-store.js';
import { isOwnedBy } from '../_lib/owner.js';
import { hasRoomForPhotos, withinLimit } from '../_lib/limits.js';
import { hiddenByModerator, MAX_TRIES, ownerChange, withDraft } from '../_lib/review.js';

const REMOVABLE = ['back', 'angle1', 'angle2'];
const NAMES = { front: 'Front', back: 'Back', angle1: 'Angle 1', angle2: 'Angle 2' };

/** Bytes of a data URL, or null. The type it claims is not used: photo.js reads the real one from the bytes. */
function parseDataUrl(dataUrl) {
    const comma = typeof dataUrl === 'string' ? dataUrl.indexOf(',') : -1;
    if (comma < 0 || !/^data:image\/[a-z0-9.+-]+;base64$/i.test(dataUrl.slice(0, comma))) return null;
    if ((dataUrl.length - comma) * 3 / 4 > MAX_BYTES + 4) throw new PhotoError(`is too large (at most ${MAX_BYTES / 1048576} MB)`, 413);
    return Buffer.from(dataUrl.slice(comma + 1), 'base64');
}

/**
 * Write the changed sides (null removes one) and delete the files that are no longer used.
 * @returns {Promise<object|null>} the photos of the card as its owner sees them, or null when it could not be written
 */
async function savePhotos(cards, card, images) {
    for (let doc = card, tries = 0; doc && tries < MAX_TRIES; tries++) {
        const { filter, $set, files } = ownerChange(doc, { images }, new Date().toISOString());
        const { matchedCount } = await cards.updateOne({ id: card.id, ownerId: card.ownerId, ...filter }, { $set });
        if (matchedCount) {
            await removePhotos(files, card.id);
            return { displayMode: 'card', ...readAnyCard(withDraft(doc))?.images, ...images };
        }
        doc = await cards.findOne({ id: card.id, ownerId: card.ownerId }); // changed in the meantime
    }
    return null;
}

export default async function handler(req, res) {
    // CORS headers
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Methods', 'POST, DELETE, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');
    res.setHeader('Access-Control-Allow-Credentials', 'true');

    if (req.method === 'OPTIONS') {
        return res.status(200).end();
    }

    if (req.method !== 'POST' && req.method !== 'DELETE') {
        return res.status(405).json({ error: 'Method not allowed' });
    }

    try {
        // Authenticate user
        const user = await authenticate(req);
        if (!user) {
            return res.status(401).json({ error: 'Authentication required' });
        }

        const cardId = plainId(req.query.id);

        // Validate card ID format
        if (!cardId) {
            return res.status(400).json({ error: 'Invalid card ID format' });
        }

        // Load card from MongoDB
        const cards = await getCollection('cards');
        const card = await cards.findOne({ id: cardId });

        // Others learn nothing about a card that is not public
        const userId = user.userId || user._id?.toString();
        if (!card || (card.hidden === true && !hiddenByModerator(card)) || (!isOwnedBy(card, userId) && !readCardSafely(card))) {
            return res.status(404).json({ error: 'Card not found' });
        }

        // Verify ownership
        if (!isOwnedBy(card, userId)) {
            return res.status(403).json({ error: 'You do not own this card' });
        }

        if (card.hidden === true) {
            return res.status(409).json({ error: 'A moderator has hidden this card. It cannot be changed.' });
        }

        const current = readAnyCard(withDraft(card))?.images || {};

        if (req.method === 'DELETE') {
            const { side } = req.query;
            if (!REMOVABLE.includes(side)) {
                return res.status(400).json({ error: side === 'front' ? 'The front photo can only be replaced' : 'Unknown photo' });
            }
            if (!current[side]) {
                return res.status(404).json({ error: 'The card has no such photo' });
            }
            if (!await withinLimit(res, 'edit', userId)) return;
            const images = await savePhotos(cards, card, { [side]: null });
            return images ? res.status(200).json({ success: true, images }) : res.status(500).json({ error: 'The card could not be saved. Please try again.' });
        }

        // Parse request body
        const body = req.body || {};
        const sides = PHOTO_SIDES.filter(name => body[name]);

        if (!sides.length) {
            return res.status(400).json({ error: 'No image was sent' });
        }
        if (!sides.includes('front') && !current.front) {
            return res.status(400).json({ error: 'A front photo is required' });
        }

        if (!await withinLimit(res, 'upload', userId)) return;
        if (!await hasRoomForPhotos(cards, userId)) {
            return res.status(403).json({ error: 'Your photo storage is full. To make room, remove photos or delete cards you no longer need.' });
        }

        // Check, clean and store
        const images = {};
        if (sides.includes('front')) images.og = null; // the preview picture shows the old front
        const stored = [];
        const discard = () => removePhotos(stored, cardId);
        for (const name of sides) {
            try {
                const bytes = parseDataUrl(body[name]);
                if (!bytes) throw new PhotoError('has an invalid format');
                images[name] = await storeSide(cardId, name, bytes);
                stored.push(...photoUrls(images[name]));
            } catch (error) {
                await discard();
                if (error instanceof PhotoError) {
                    return res.status(error.status).json({ error: `${NAMES[name]}: ${error.message}` });
                }
                throw error;
            }
        }

        // Update card in MongoDB. Only the sides that were sent: another request may be changing the others at this moment.
        const saved = await savePhotos(cards, card, images).catch(async error => {
            await discard();
            throw error;
        });

        if (!saved) {
            await discard();
            return res.status(500).json({ error: 'The card could not be saved. Please try again.' });
        }

        return res.status(200).json({
            success: true,
            message: 'Images uploaded successfully',
            images: saved
        });

    } catch (error) {
        console.error('Image upload error:', error);
        return res.status(500).json({
            error: 'The photos could not be processed. Please try again.'
        });
    }
}
