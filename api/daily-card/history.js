// Daily Card History API - Get user's pick history and stats
// GET: Fetch user's historical picks and performance

import { ObjectId } from 'mongodb';
import { getCollection } from '../lib/mongodb.js';
import { verifyToken, getTokenFromRequest } from '../lib/auth.js';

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
        // Require authentication
        const token = getTokenFromRequest(req);
        if (!token) {
            return res.status(401).json({ error: 'Authentication required' });
        }

        const decoded = verifyToken(token);
        if (!decoded) {
            return res.status(401).json({ error: 'Invalid token' });
        }

        const userId = new ObjectId(decoded.userId);
        const { limit = 30, offset = 0 } = req.query;

        const userCalls = await getCollection('user_calls');

        // Get recent picks with pagination
        const picks = await userCalls.find({ userId })
            .sort({ submittedAt: -1 })
            .skip(parseInt(offset))
            .limit(Math.min(parseInt(limit), 100))
            .toArray();

        // Get overall stats
        const stats = await userCalls.aggregate([
            { $match: { userId } },
            {
                $group: {
                    _id: null,
                    totalPicks: { $sum: 1 },
                    wonPicks: {
                        $sum: { $cond: [{ $eq: ['$status', 'won'] }, 1, 0] }
                    },
                    lostPicks: {
                        $sum: { $cond: [{ $eq: ['$status', 'lost'] }, 1, 0] }
                    },
                    pushPicks: {
                        $sum: { $cond: [{ $eq: ['$status', 'push'] }, 1, 0] }
                    },
                    pendingPicks: {
                        $sum: { $cond: [{ $eq: ['$status', 'pending'] }, 1, 0] }
                    }
                }
            }
        ]).toArray();

        const userStats = stats[0] || {
            totalPicks: 0,
            wonPicks: 0,
            lostPicks: 0,
            pushPicks: 0,
            pendingPicks: 0
        };

        // Calculate win rate (excluding pending and push)
        const resolvedPicks = userStats.wonPicks + userStats.lostPicks;
        const winRate = resolvedPicks > 0
            ? Math.round((userStats.wonPicks / resolvedPicks) * 1000) / 10
            : 0;

        // Get daily streaks (consecutive days with picks)
        const dailyActivity = await userCalls.aggregate([
            { $match: { userId } },
            { $group: { _id: '$date' } },
            { $sort: { _id: -1 } },
            { $limit: 30 }
        ]).toArray();

        // Calculate current streak
        let currentStreak = 0;
        const today = new Date();
        const dates = dailyActivity.map(d => d._id).sort().reverse();

        for (let i = 0; i < dates.length; i++) {
            const expectedDate = new Date(today);
            expectedDate.setDate(expectedDate.getDate() - i);
            const expectedStr = expectedDate.toISOString().split('T')[0];

            if (dates[i] === expectedStr || (i === 0 && dates[i] === dates[0])) {
                currentStreak++;
            } else {
                break;
            }
        }

        // Get by-sport breakdown
        const sportStats = await userCalls.aggregate([
            { $match: { userId, status: { $in: ['won', 'lost'] } } },
            {
                $group: {
                    _id: '$sport',
                    total: { $sum: 1 },
                    won: { $sum: { $cond: [{ $eq: ['$status', 'won'] }, 1, 0] } }
                }
            }
        ]).toArray();

        const bySport = {};
        for (const s of sportStats) {
            bySport[s._id] = {
                total: s.total,
                won: s.won,
                winRate: Math.round((s.won / s.total) * 1000) / 10
            };
        }

        return res.status(200).json({
            success: true,
            picks: picks.map(p => ({
                ...p,
                _id: p._id.toString(),
                userId: p.userId.toString()
            })),
            stats: {
                ...userStats,
                winRate,
                currentStreak,
                bySport
            },
            pagination: {
                limit: parseInt(limit),
                offset: parseInt(offset),
                total: userStats.totalPicks
            }
        });

    } catch (error) {
        console.error('History error:', error);
        return res.status(500).json({ error: 'Failed to fetch history' });
    }
}
