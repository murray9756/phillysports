/**
 * Asking prices of similar listings
 * GET /api/cards/[id]/price-context - for signed-in members, when CARDS_PRICE_CONTEXT_ENABLED is on
 */

import { getCollection } from '../../lib/mongodb.js';
import { authenticate } from '../../lib/auth.js';
import { plainId, readCardSafely } from '../_lib/record.js';
import { withinLimit } from '../_lib/limits.js';
import { priceContext, priceContextEnabled } from '../_lib/price-context.js';

export default async function handler(req, res) {
    res.setHeader('Cache-Control', 'private, no-store');

    if (req.method !== 'GET') {
        return res.status(405).json({ error: 'Method not allowed' });
    }
    if (!priceContextEnabled()) {
        return res.status(404).json({ error: 'Not available' });
    }

    try {
        const user = await authenticate(req);
        if (!user) {
            return res.status(401).json({ error: 'Authentication required' });
        }

        const cardId = plainId(req.query.id);
        if (!cardId) {
            return res.status(400).json({ error: 'Invalid card ID' });
        }

        if (!await withinLimit(res, 'price-context', user.userId)) return;

        const cards = await getCollection('cards');
        const card = readCardSafely(await cards.findOne({ id: cardId }));
        if (!card) {
            return res.status(404).json({ error: 'Card not found' });
        }

        return res.status(200).json(await priceContext(card));

    } catch (error) {
        console.error('Card price context error:', error);
        return res.status(500).json({ error: 'Something went wrong. Please try again.' });
    }
}
