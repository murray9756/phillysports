/**
 * A moderator's decision
 * POST /api/cards/admin/decide { id, decision, rev?, reason? } - admins only
 *
 * approve, reject   what waits for review. Needs `rev`, the version that was looked at: when the owner has changed the card
 *                   since, nothing is decided (409). A rejection needs a reason; the owner sees it.
 * hide, restore     take a card down and put it back. Both close the open reports about it.
 * dismiss           close the open reports about a card and leave it as it is.
 * delete-photos     of a hidden card: remove its files from the image store for good.
 */

import { getCollection } from '../../lib/mongodb.js';
import { plainId } from '../_lib/record.js';
import { withinLimit } from '../_lib/limits.js';
import { requireModerator } from '../_lib/moderator.js';
import { deletePhotos, isStoredPhoto, removePhotos } from '../_lib/photo-store.js';
import { closeReports } from '../_lib/reports.js';
import { allFiles, decision, reviewOf } from '../_lib/review.js';
import { textProblem } from '../_lib/text.js';

const DECISIONS = ['approve', 'reject', 'hide', 'restore', 'dismiss', 'delete-photos'];
const MAX_REASON = 500;
const STALE = 'The card was changed since you opened it. Please look at the new version.';

export default async function handler(req, res) {
    if (req.method !== 'POST') {
        return res.status(405).json({ error: 'Method not allowed' });
    }

    try {
        const by = await requireModerator(req, res);
        if (!by) return;

        const { id: sentId, decision: what, rev, reason: sentReason = '' } = req.body || {};
        const id = plainId(sentId);
        if (!id || !DECISIONS.includes(what)) {
            return res.status(400).json({ error: 'Unknown card ID or decision' });
        }
        const reason = typeof sentReason === 'string' ? sentReason.replace(/\s+/g, ' ').trim() : null;
        const why = reason === null ? 'must be text' : textProblem(reason, MAX_REASON);
        if (why) {
            return res.status(400).json({ error: `The reason ${why}` });
        }
        if ((what === 'reject' || what === 'hide') && !reason) {
            return res.status(400).json({ error: 'Enter a reason. The owner of the card sees it.' });
        }
        const judges = what === 'approve' || what === 'reject';
        if (judges && !Number.isInteger(rev)) {
            return res.status(400).json({ error: 'The version you looked at is missing' });
        }

        if (!await withinLimit(res, 'review', by)) return;

        const cards = await getCollection('cards');
        const now = new Date().toISOString();
        const doc = await cards.findOne({ id });
        if (what === 'dismiss') { // also for a card that its owner has deleted
            await closeReports(id, { by, outcome: 'dismissed', now });
            return res.status(200).json({ success: true });
        }
        if (!doc) {
            return res.status(404).json({ error: 'Card not found' });
        }

        if (judges) {
            const change = decision(doc, what === 'approve', { by, reason, now });
            if (!change) {
                return res.status(409).json({ error: 'Nothing waits for review here any more.' });
            }
            if (rev !== reviewOf(doc).rev) {
                return res.status(409).json({ error: STALE });
            }
            const { matchedCount } = await cards.updateOne({ id, ...change.filter }, { $set: change.$set });
            if (!matchedCount) {
                return res.status(409).json({ error: STALE });
            }
            await removePhotos(change.files, id);
        } else if (what === 'delete-photos') {
            if (doc.hidden !== true) {
                return res.status(409).json({ error: 'Hide the card first' });
            }
            const files = allFiles(doc);
            const left = files.filter((url) => !isStoredPhoto(url, id)).length;
            if (left === files.length) {
                return res.status(409).json({ error: left ? 'These pictures are files of the site itself (cards/img/). They have to be deleted there.' : 'The card has no photos' });
            }
            await deletePhotos(files, id); // first the files: after an error the addresses are still known
            const review = reviewOf(doc);
            const { images: _, ...draft } = review.draft || {}; // photos that wait are gone as well
            const waits = Object.keys(draft).length > 0;
            await cards.updateOne({ id }, {
                $set: {
                    images: null,
                    ...(doc.review ? { review: { ...doc.review, rev: review.rev + 1, ...(waits ? { draft } : review.draft ? { draft: null, edit: null, queue: null } : {}) } } : {})
                }
            });
            return res.status(200).json({ success: true, left });
        } else {
            const hide = what === 'hide';
            await cards.updateOne({ id }, { $set: { hidden: hide, hiddenInfo: hide ? { at: now, by, reason } : null } });
            await closeReports(id, { by, outcome: hide ? 'hidden' : 'restored', now });
        }

        return res.status(200).json({ success: true });

    } catch (error) {
        console.error('Card decision error:', error);
        return res.status(500).json({ error: 'Something went wrong. Please try again.' });
    }
}
