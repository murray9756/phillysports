/**
 * Reports about cards: collection card_reports, one record per member and card. Its _id is "<card id>:<member id>", so a member
 * can never have two open reports about one card, without any extra index.
 *
 * { _id, cardId, reporterId, reason, note, counts, status: 'open' | 'closed', createdAt, closedAt, closedBy, outcome }
 * `counts`: the account was at least a day old. Who reported is shown to moderators only.
 */

import { ObjectId } from 'mongodb';
import { getCollection } from '../../lib/mongodb.js';

export const REASONS = ['not-a-card', 'not-owners-photo', 'offensive', 'spam', 'scam', 'personal-details', 'other'];
const DAY = 24 * 60 * 60 * 1000;
const DEFAULT_THRESHOLD = 3;

/** Off unless CARDS_REPORTS_AUTOHIDE is "true". */
export const autohideEnabled = () => process.env.CARDS_REPORTS_AUTOHIDE === 'true';
/** Open reports that hide a card: CARDS_REPORTS_AUTOHIDE_COUNT, a whole number from 2; anything else means 3. */
export function autohideThreshold() {
    const n = Number(process.env.CARDS_REPORTS_AUTOHIDE_COUNT);
    return Number.isInteger(n) && n >= 2 ? n : DEFAULT_THRESHOLD;
}

/** Store a report. While an earlier one of this member is open nothing changes. */
export async function addReport({ cardId, reporterId, reason, note, now = new Date() }) {
    const users = await getCollection('users');
    const created = new Date((await users.findOne({ _id: new ObjectId(reporterId) }))?.createdAt ?? NaN).getTime();
    const report = {
        cardId, reporterId, reason, note, status: 'open', createdAt: now.toISOString(),
        counts: now.getTime() - created >= DAY, // false for an unknown date
        closedAt: null, closedBy: null, outcome: null
    };
    const reports = await getCollection('card_reports');
    const _id = `${cardId}:${reporterId}`;
    try {
        await reports.insertOne({ _id, ...report });
    } catch (error) {
        if (error?.code !== 11000) throw error;
        await reports.updateOne({ _id, status: 'closed' }, { $set: report }); // reported before, and decided since
    }
}

/** Takes the card down when enough reports are open and the switch is on. */
export async function hideWhenReported(cardId, now = new Date()) {
    if (!autohideEnabled()) return;
    const reports = await getCollection('card_reports');
    if (await reports.countDocuments({ cardId, status: 'open', counts: true }) < autohideThreshold()) return;
    const cards = await getCollection('cards');
    await cards.updateOne({ id: cardId }, { $set: { hidden: true, hiddenInfo: { at: now.toISOString(), by: 'reports', reason: 'Reported by several members' } } });
}

/** A decision about the card answers all open reports about it. */
export async function closeReports(cardId, { by, outcome, now }) {
    const reports = await getCollection('card_reports');
    await reports.updateMany({ cardId, status: 'open' }, { $set: { status: 'closed', closedAt: now, closedBy: by, outcome } });
}
