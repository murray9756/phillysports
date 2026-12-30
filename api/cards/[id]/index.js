/**
 * Individual Card API
 * GET /api/cards/[id] - Get card by ID (its owner also gets the review state and sees changes that wait)
 * PATCH /api/cards/[id] - Update card (owner only)
 * DELETE /api/cards/[id] - Delete card (owner only)
 */

import { getCollection } from '../../lib/mongodb.js';
import { authenticate, getTokenFromRequest } from '../../lib/auth.js';
import { checkFields, itemType, plainId, readCardSafely } from '../_lib/record.js';
import { withEstimate } from '../_lib/estimate.js';
import { withinLimit } from '../_lib/limits.js';
import { isOwnedBy } from '../_lib/owner.js';
import { removePhotos } from '../_lib/photo-store.js';
import { allFiles, hiddenByModerator, MAX_TRIES, ownerCard, ownerChange, withDraft } from '../_lib/review.js';

export default async function handler(req, res) {
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Methods', 'GET, PATCH, DELETE, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');
    res.setHeader('Access-Control-Allow-Credentials', 'true');

    if (req.method === 'OPTIONS') {
        return res.status(200).end();
    }

    const cardId = plainId(req.query.id);

    if (!cardId) {
        return res.status(400).json({ error: 'Invalid card ID' });
    }

    try {
        const cards = await getCollection('cards');

        if (req.method === 'GET') {
            const doc = await cards.findOne({ id: cardId });
            const reader = doc && getTokenFromRequest(req) ? await authenticate(req) : null;
            const isOwner = isOwnedBy(doc, reader?.userId);
            if (isOwner) res.setHeader('Cache-Control', 'private, no-store');
            const card = isOwner ? ownerCard(doc) : readCardSafely(doc, withEstimate);

            if (!card) {
                return res.status(404).json({ error: 'Card not found' });
            }

            return res.status(200).json(card);
        }

        // PATCH and DELETE require authentication and ownership
        const user = await authenticate(req);
        if (!user) {
            return res.status(401).json({ error: 'Authentication required' });
        }

        const card = await cards.findOne({ id: cardId });
        const userId = user._id?.toString() || user.userId;
        // others learn nothing about a card that is not public
        if (!card || (card.hidden === true && !hiddenByModerator(card)) || (!isOwnedBy(card, userId) && !readCardSafely(card))) {
            return res.status(404).json({ error: 'Card not found' });
        }

        if (!isOwnedBy(card, userId)) {
            return res.status(403).json({ error: 'You do not own this card' });
        }

        if (req.method === 'PATCH') {
            if (card.hidden === true) {
                return res.status(409).json({ error: 'A moderator has hidden this card. It cannot be changed.' });
            }

            const type = itemType(card.type) || 'other';
            let saved = false;
            for (let doc = card, tries = 0; doc && !saved && tries < MAX_TRIES; tries++) {
                const { fields, problems } = checkFields(req.body || {}, type, withDraft(doc));
                if (problems.length) {
                    return res.status(400).json({ error: problems[0], problems });
                }

                if (tries === 0 && !await withinLimit(res, 'edit', userId)) return;

                const { filter, $set } = ownerChange(doc, { fields }, new Date().toISOString());
                const { matchedCount } = await cards.updateOne({ id: cardId, ownerId: card.ownerId, ...filter }, { $set });
                saved = matchedCount === 1;
                if (!saved) doc = await cards.findOne({ id: cardId, ownerId: card.ownerId }); // changed in the meantime
            }
            if (!saved) {
                return res.status(409).json({ error: 'The card was changed at the same moment. Please try again.' });
            }

            const updated = ownerCard(await cards.findOne({ id: cardId }));

            return res.status(200).json({
                success: true,
                card: updated
            });
        }

        if (req.method === 'DELETE') {
            if (!await withinLimit(res, 'edit', userId)) return;

            const { deletedCount } = await cards.deleteOne({ id: cardId, ownerId: card.ownerId });
            // the photos after the record: a failure leaves files behind (logged), never a card without photos
            if (deletedCount) await removePhotos(allFiles(card), cardId);

            return res.status(200).json({
                success: true,
                message: 'Card deleted'
            });
        }

        return res.status(405).json({ error: 'Method not allowed' });

    } catch (error) {
        console.error('Card API error:', error);
        return res.status(500).json({ error: 'Internal server error' });
    }
}
