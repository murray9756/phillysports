// Fantasy Contest Details API
import { getCollection } from '../../lib/mongodb.js';
import { authenticate } from '../../lib/auth.js';
import { ObjectId } from 'mongodb';

export default async function handler(req, res) {
    res.setHeader('Access-Control-Allow-Credentials', 'true');
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Methods', 'GET, DELETE, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');

    if (req.method === 'OPTIONS') {
        return res.status(200).end();
    }

    const { id } = req.query;

    if (!id || !ObjectId.isValid(id)) {
        return res.status(400).json({ error: 'Invalid contest ID' });
    }

    // DELETE - Delete contest (admin only)
    if (req.method === 'DELETE') {
        try {
            const user = await authenticate(req);
            if (!user || !user.isAdmin) {
                return res.status(403).json({ error: 'Admin access required' });
            }

            const contestsCollection = await getCollection('fantasy_contests');
            const contest = await contestsCollection.findOne({ _id: new ObjectId(id) });

            if (!contest) {
                return res.status(404).json({ error: 'Contest not found' });
            }

            // Only allow deleting upcoming contests with no entries
            if (contest.status !== 'upcoming') {
                return res.status(400).json({ error: 'Can only delete upcoming contests' });
            }

            if (contest.entryCount > 0) {
                return res.status(400).json({ error: 'Cannot delete contest with entries' });
            }

            await contestsCollection.deleteOne({ _id: new ObjectId(id) });

            return res.status(200).json({ success: true, message: 'Contest deleted' });
        } catch (error) {
            console.error('Delete contest error:', error);
            return res.status(500).json({ error: 'Internal server error' });
        }
    }

    if (req.method !== 'GET') {
        return res.status(405).json({ error: 'Method not allowed' });
    }

    try {
        const contestsCollection = await getCollection('fantasy_contests');
        const contest = await contestsCollection.findOne({ _id: new ObjectId(id) });

        if (!contest) {
            return res.status(404).json({ error: 'Contest not found' });
        }

        // Get ALL user entries if logged in
        let userEntries = [];
        let userEntryCount = 0;
        const user = await authenticate(req);
        if (user) {
            const entriesCollection = await getCollection('fantasy_entries');
            userEntries = await entriesCollection.find({
                contestId: new ObjectId(id),
                userId: user._id
            }).sort({ totalPoints: -1 }).toArray();
            userEntryCount = userEntries.length;
        }

        // Get top entries for leaderboard preview (if contest has started)
        let topEntries = [];
        if (contest.status === 'live' || contest.status === 'completed') {
            const entriesCollection = await getCollection('fantasy_entries');
            topEntries = await entriesCollection
                .find({ contestId: new ObjectId(id) })
                .sort({ totalPoints: -1 })
                .limit(10)
                .toArray();
        }

        // Check if contest is locked
        const now = new Date();
        const isLocked = now >= new Date(contest.locksAt);

        // Format ALL user entries with player points and stats
        const formattedUserEntries = userEntries.map(entry => ({
            ...entry,
            _id: entry._id.toString(),
            totalPoints: entry.totalPoints || 0,
            lineup: entry.lineup.map(p => {
                const playerPts = entry.playerPoints?.find(pp => pp.playerId === p.playerId);
                return {
                    ...p,
                    points: playerPts?.points || 0,
                    stats: playerPts?.stats || null
                };
            })
        }));

        return res.status(200).json({
            success: true,
            contest: {
                ...contest,
                isLocked,
                canEnter: !isLocked && contest.status === 'upcoming' && contest.entryCount < contest.maxTotalEntries
            },
            userEntry: formattedUserEntries[0] || null,
            userEntries: formattedUserEntries,
            userEntryCount,
            canEnterMore: userEntryCount < contest.maxEntries && !isLocked,
            topEntries: topEntries.map(e => ({
                username: e.username,
                totalPoints: e.totalPoints || 0,
                rank: e.finalRank
            }))
        });
    } catch (error) {
        console.error('Contest details error:', error);
        return res.status(500).json({ error: 'Internal server error' });
    }
}
