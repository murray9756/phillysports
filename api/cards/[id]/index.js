/**
 * Individual Card API
 * GET /api/cards/[id] - Get card by ID
 * PATCH /api/cards/[id] - Update card (owner only)
 * DELETE /api/cards/[id] - Delete card (owner only)
 */

import { getCollection } from '../../lib/mongodb.js';
import { authenticate } from '../../lib/auth.js';

export default async function handler(req, res) {
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Methods', 'GET, PATCH, DELETE, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');
    res.setHeader('Access-Control-Allow-Credentials', 'true');

    if (req.method === 'OPTIONS') {
        return res.status(200).end();
    }

    const cardId = req.query.id;

    if (!cardId || !/^[a-zA-Z0-9-]+$/.test(cardId)) {
        return res.status(400).json({ error: 'Invalid card ID' });
    }

    try {
        const cards = await getCollection('cards');

        if (req.method === 'GET') {
            const card = await cards.findOne(
                { id: cardId },
                { projection: { _id: 0 } }
            );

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
        if (!card) {
            return res.status(404).json({ error: 'Card not found' });
        }

        const userId = user._id?.toString() || user.userId;
        if (card.ownerId !== userId) {
            return res.status(403).json({ error: 'You do not own this card' });
        }

        if (req.method === 'PATCH') {
            const updates = req.body || {};

            // Fields that can be updated
            const allowedFields = [
                'title', 'subtitle', 'tags', 'publicNotes',
                'attributes', 'valuation'
            ];

            const $set = { updatedAt: new Date().toISOString() };
            for (const field of allowedFields) {
                if (updates[field] !== undefined) {
                    $set[field] = updates[field];
                }
            }

            await cards.updateOne({ id: cardId }, { $set });

            const updated = await cards.findOne(
                { id: cardId },
                { projection: { _id: 0 } }
            );

            return res.status(200).json({
                success: true,
                card: updated
            });
        }

        if (req.method === 'DELETE') {
            await cards.deleteOne({ id: cardId });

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
