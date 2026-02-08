// Fantasy Contest Leaderboard
import { getCollection } from '../../../lib/mongodb.js';
import { authenticate } from '../../../lib/auth.js';
import { ObjectId } from 'mongodb';

export default async function handler(req, res) {
    res.setHeader('Access-Control-Allow-Credentials', 'true');
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Methods', 'GET, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');

    if (req.method === 'OPTIONS') {
        return res.status(200).end();
    }

    if (req.method !== 'GET') {
        return res.status(405).json({ error: 'Method not allowed' });
    }

    try {
        const { id } = req.query;
        const { limit = 50, offset = 0 } = req.query;

        if (!id || !ObjectId.isValid(id)) {
            return res.status(400).json({ error: 'Invalid contest ID' });
        }

        const contestsCollection = await getCollection('fantasy_contests');
        const contest = await contestsCollection.findOne({ _id: new ObjectId(id) });

        if (!contest) {
            return res.status(404).json({ error: 'Contest not found' });
        }

        const entriesCollection = await getCollection('fantasy_entries');

        // Get total count
        const totalEntries = await entriesCollection.countDocuments({ contestId: new ObjectId(id) });

        // Get leaderboard entries
        const entries = await entriesCollection
            .find({ contestId: new ObjectId(id) })
            .sort({ totalPoints: -1, createdAt: 1 })
            .skip(parseInt(offset))
            .limit(parseInt(limit))
            .toArray();

        // Count entries per user to number duplicates
        const userEntryCounts = {};
        const userEntryIndex = {};
        for (const entry of entries) {
            const uname = entry.username;
            userEntryCounts[uname] = (userEntryCounts[uname] || 0) + 1;
        }
        // Track current index per username
        for (const uname of Object.keys(userEntryCounts)) {
            userEntryIndex[uname] = 0;
        }

        // Add rank to entries with player points
        const rankedEntries = entries.map((entry, index) => {
            const playerPointsMap = {};
            if (entry.playerPoints) {
                for (const pp of entry.playerPoints) {
                    playerPointsMap[pp.playerId] = pp.points;
                }
            }
            // Number duplicate usernames
            const uname = entry.username;
            userEntryIndex[uname]++;
            const displayName = userEntryCounts[uname] > 1
                ? `${uname} (${userEntryIndex[uname]})`
                : uname;

            return {
                rank: parseInt(offset) + index + 1,
                entryId: entry._id.toString(),
                userId: entry.userId?.toString(),
                username: displayName,
                totalPoints: entry.totalPoints || 0,
                lineup: entry.lineup.map(p => ({
                    position: p.position,
                    playerName: p.playerName,
                    playerPosition: p.playerPosition,
                    salary: p.salary,
                    points: playerPointsMap[p.playerId] || 0
                })),
                payout: entry.payout || 0,
                isPaid: contest.status === 'completed' && entry.payout > 0
            };
        });

        // Get user's entries if logged in
        let userEntryRanks = [];
        const user = await authenticate(req);
        if (user) {
            // Find all of this user's entries in the ranked list
            userEntryRanks = rankedEntries.filter(e => e.userId === user._id?.toString());
        }

        return res.status(200).json({
            success: true,
            contest: {
                _id: contest._id,
                title: contest.title,
                sport: contest.sport,
                status: contest.status,
                prizePool: contest.prizePool,
                prizeStructure: contest.prizeStructure,
                entryCount: contest.entryCount
            },
            leaderboard: rankedEntries,
            totalEntries,
            userEntry: userEntryRanks[0] || null,
            userEntries: userEntryRanks
        });
    } catch (error) {
        console.error('Leaderboard error:', error);
        return res.status(500).json({ error: 'Internal server error' });
    }
}
