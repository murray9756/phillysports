/**
 * What moderators have to look at
 * GET /api/cards/admin/queue?kind=waiting|reports|hidden|rejected - admins only, oldest first
 */

import { ObjectId } from 'mongodb';
import { getCollection } from '../../lib/mongodb.js';
import { requireModerator } from '../_lib/moderator.js';
import { forReview, reviewOf, reviewState } from '../_lib/review.js';

const MAX_ROWS = 50;
const KINDS = {
    waiting: ['cards', { 'review.queue': 'waiting' }, { 'review.since': 1 }],
    reports: ['card_reports', { status: 'open' }, { createdAt: 1 }],
    hidden: ['cards', { hidden: true }, { _id: -1 }],
    rejected: ['cards', { 'review.queue': 'rejected' }, { 'review.since': 1 }]
};

const plain = (v) => (typeof v === 'string' ? v : null);

/** One card, with everything that would become public. A record that cannot be shown keeps its id. */
function cardRow(doc) {
    const { rev, since, reason } = reviewOf(doc);
    return {
        id: plain(doc.id), rev, state: reviewState(doc), since, reason,
        hidden: doc.hidden === true, hiddenReason: plain(doc.hiddenInfo?.reason),
        owner: plain(doc.ownerUsername),
        shown: forReview(doc)
    };
}

async function username(userId) {
    const users = await getCollection('users');
    const user = await users.findOne({ _id: new ObjectId(userId) }, { projection: { username: 1 } });
    return user?.username ?? null;
}

export default async function handler(req, res) {
    if (req.method !== 'GET') {
        return res.status(405).json({ error: 'Method not allowed' });
    }

    try {
        if (!await requireModerator(req, res)) return;

        const kind = req.query.kind ?? 'waiting';
        if (typeof kind !== 'string' || !Object.hasOwn(KINDS, kind)) {
            return res.status(400).json({ error: 'Unknown list' });
        }

        const counts = {};
        for (const [name, [collection, filter]] of Object.entries(KINDS)) {
            counts[name] = await (await getCollection(collection)).countDocuments(filter);
        }

        const [collection, filter, order] = KINDS[kind];
        const docs = await (await getCollection(collection)).find(filter).sort(order).limit(MAX_ROWS).toArray();
        const rows = [];
        if (kind === 'reports') {
            const cards = await getCollection('cards');
            for (const { _id, cardId, reporterId, reason, note, createdAt } of docs) {
                const card = await cards.findOne({ id: cardId });
                rows.push({ report: _id, reason, note, createdAt, reporter: await username(reporterId), cardId, card: card && cardRow(card) });
            }
        } else rows.push(...docs.map(cardRow));

        return res.status(200).json({ kind, counts, rows });

    } catch (error) {
        console.error('Card review queue error:', error);
        return res.status(500).json({ error: 'Something went wrong. Please try again.' });
    }
}
