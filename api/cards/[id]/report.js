/**
 * Report a card to the moderators
 * POST /api/cards/[id]/report { reason, note? } - for signed-in members, not about their own cards
 *
 * The answer is the same for a first and a repeated report. A report hides nothing by itself (_lib/reports.js).
 */

import { getCollection } from '../../lib/mongodb.js';
import { authenticate } from '../../lib/auth.js';
import { plainId, readCardSafely } from '../_lib/record.js';
import { withinLimit } from '../_lib/limits.js';
import { addReport, hideWhenReported, REASONS } from '../_lib/reports.js';
import { textProblem } from '../_lib/text.js';

const MAX_NOTE = 500;

export default async function handler(req, res) {
    if (req.method !== 'POST') {
        return res.status(405).json({ error: 'Method not allowed' });
    }

    try {
        const user = await authenticate(req);
        if (!user?.userId) {
            return res.status(401).json({ error: 'Authentication required' });
        }

        const cardId = plainId(req.query.id);
        if (!cardId) {
            return res.status(400).json({ error: 'Invalid card ID' });
        }

        const { reason, note: sent = '' } = req.body || {};
        if (!REASONS.includes(reason)) {
            return res.status(400).json({ error: 'Please choose a reason' });
        }
        const note = typeof sent === 'string' ? sent.replace(/\s+/g, ' ').trim() : null;
        const why = note === null ? 'must be text' : textProblem(note, MAX_NOTE);
        if (why) {
            return res.status(400).json({ error: `Your note ${why}` });
        }

        if (!await withinLimit(res, 'report', user.userId)) return;

        const cards = await getCollection('cards');
        const card = readCardSafely(await cards.findOne({ id: cardId }));
        if (!card) {
            return res.status(404).json({ error: 'Card not found' });
        }
        if (card.ownerId === user.userId) {
            return res.status(400).json({ error: 'This is your own card' });
        }

        await addReport({ cardId, reporterId: user.userId, reason, note });
        await hideWhenReported(cardId);

        return res.status(201).json({ success: true });

    } catch (error) {
        console.error('Card report error:', error);
        return res.status(500).json({ error: 'Something went wrong. Please try again.' });
    }
}
