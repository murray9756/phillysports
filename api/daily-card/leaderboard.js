// Daily Card Leaderboard API
// GET: Fetch top performers overall, by neighborhood, and by sport

import { getCollection } from '../lib/mongodb.js';
import { toDateStringET } from '../lib/timezone.js';

export default async function handler(req, res) {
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
        const { type = 'overall', neighborhood, sport, limit = 25 } = req.query;

        const userCalls = await getCollection('user_calls');
        const users = await getCollection('users');

        // Base match criteria
        const matchCriteria = { status: { $in: ['won', 'lost'] } };

        if (sport) {
            matchCriteria.sport = sport.toUpperCase();
        }

        // Aggregate user stats
        const leaderboardPipeline = [
            { $match: matchCriteria },
            {
                $group: {
                    _id: '$userId',
                    totalPicks: { $sum: 1 },
                    correctPicks: {
                        $sum: { $cond: [{ $eq: ['$status', 'won'] }, 1, 0] }
                    }
                }
            },
            {
                $match: { totalPicks: { $gte: 5 } } // Minimum 5 picks to qualify
            },
            {
                $addFields: {
                    winRate: {
                        $multiply: [
                            { $divide: ['$correctPicks', '$totalPicks'] },
                            100
                        ]
                    }
                }
            },
            { $sort: { winRate: -1, correctPicks: -1 } },
            { $limit: parseInt(limit) }
        ];

        const leaderboard = await userCalls.aggregate(leaderboardPipeline).toArray();

        // Fetch user details
        const userIds = leaderboard.map(l => l._id);
        const userDocs = await users.find(
            { _id: { $in: userIds } },
            { projection: { username: 1, displayName: 1, neighborhood: 1 } }
        ).toArray();

        const userMap = {};
        for (const u of userDocs) {
            userMap[u._id.toString()] = u;
        }

        // Filter by neighborhood if specified
        let results = leaderboard.map((entry, index) => {
            const user = userMap[entry._id.toString()] || {};
            return {
                rank: index + 1,
                userId: entry._id.toString(),
                username: user.displayName || user.username || 'Anonymous',
                neighborhood: user.neighborhood || null,
                totalPicks: entry.totalPicks,
                correctPicks: entry.correctPicks,
                winRate: Math.round(entry.winRate * 10) / 10
            };
        });

        if (neighborhood) {
            results = results.filter(r =>
                r.neighborhood?.toLowerCase() === neighborhood.toLowerCase()
            );
            // Re-rank after filtering
            results = results.map((r, i) => ({ ...r, rank: i + 1 }));
        }

        // Get neighborhood rankings
        const neighborhoodStats = await userCalls.aggregate([
            { $match: { status: { $in: ['won', 'lost'] } } },
            {
                $lookup: {
                    from: 'users',
                    localField: 'userId',
                    foreignField: '_id',
                    as: 'user'
                }
            },
            { $unwind: '$user' },
            { $match: { 'user.neighborhood': { $ne: null } } },
            {
                $group: {
                    _id: '$user.neighborhood',
                    totalPicks: { $sum: 1 },
                    correctPicks: {
                        $sum: { $cond: [{ $eq: ['$status', 'won'] }, 1, 0] }
                    },
                    uniqueUsers: { $addToSet: '$userId' }
                }
            },
            {
                $addFields: {
                    winRate: {
                        $multiply: [
                            { $divide: ['$correctPicks', '$totalPicks'] },
                            100
                        ]
                    },
                    participants: { $size: '$uniqueUsers' }
                }
            },
            { $sort: { winRate: -1 } }
        ]).toArray();

        const neighborhoods = neighborhoodStats.map((n, i) => ({
            rank: i + 1,
            neighborhood: n._id,
            totalPicks: n.totalPicks,
            correctPicks: n.correctPicks,
            winRate: Math.round(n.winRate * 10) / 10,
            participants: n.participants
        }));

        // Get today's leaders
        const todayET = toDateStringET(new Date());
        const todayLeaders = await userCalls.aggregate([
            { $match: { date: todayET, status: { $in: ['won', 'lost'] } } },
            {
                $group: {
                    _id: '$userId',
                    totalPicks: { $sum: 1 },
                    correctPicks: {
                        $sum: { $cond: [{ $eq: ['$status', 'won'] }, 1, 0] }
                    }
                }
            },
            {
                $addFields: {
                    winRate: {
                        $multiply: [
                            { $divide: ['$correctPicks', '$totalPicks'] },
                            100
                        ]
                    }
                }
            },
            { $sort: { correctPicks: -1, winRate: -1 } },
            { $limit: 10 }
        ]).toArray();

        // Fetch user details for today's leaders
        const todayUserIds = todayLeaders.map(l => l._id);
        const todayUserDocs = await users.find(
            { _id: { $in: todayUserIds } },
            { projection: { username: 1, displayName: 1, neighborhood: 1 } }
        ).toArray();

        const todayUserMap = {};
        for (const u of todayUserDocs) {
            todayUserMap[u._id.toString()] = u;
        }

        const todayResults = todayLeaders.map((entry, index) => {
            const user = todayUserMap[entry._id.toString()] || {};
            return {
                rank: index + 1,
                userId: entry._id.toString(),
                username: user.displayName || user.username || 'Anonymous',
                neighborhood: user.neighborhood || null,
                totalPicks: entry.totalPicks,
                correctPicks: entry.correctPicks,
                winRate: Math.round(entry.winRate * 10) / 10
            };
        });

        return res.status(200).json({
            success: true,
            leaderboard: results,
            neighborhoods,
            today: todayResults
        });

    } catch (error) {
        console.error('Leaderboard error:', error);
        return res.status(500).json({ error: 'Failed to fetch leaderboard' });
    }
}
