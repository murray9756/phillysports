/**
 * AI Curation Log Admin Endpoint
 *
 * GET /api/admin/content/ai-log - View AI scoring decisions
 *   ?limit=50 - Number of items (default 50)
 *   ?rejected=true - Only show rejected items
 *   ?published=true - Only show published items
 *   ?source=reddit - Filter by source
 *
 * DELETE /api/admin/content/ai-log - Clear old log entries
 *   ?olderThan=7 - Clear entries older than N days (default 7)
 */

import { ObjectId } from 'mongodb';
import { authenticate } from '../../lib/auth.js';
import { getCollection } from '../../lib/mongodb.js';

export default async function handler(req, res) {
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Methods', 'GET, DELETE, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');
    res.setHeader('Access-Control-Allow-Credentials', 'true');

    if (req.method === 'OPTIONS') {
        return res.status(200).end();
    }

    // Verify admin auth
    const decoded = await authenticate(req);
    if (!decoded) {
        return res.status(401).json({ error: 'Authentication required' });
    }

    const users = await getCollection('users');
    const admin = await users.findOne({ _id: new ObjectId(decoded.userId) });
    if (!admin?.isAdmin) {
        return res.status(403).json({ error: 'Admin access required' });
    }

    const log = await getCollection('ai_curation_log');

    if (req.method === 'GET') {
        try {
            const { limit = 50, rejected, published, source } = req.query;

            // Build filter
            const filter = {};
            if (rejected === 'true') filter.rejected = true;
            if (published === 'true') filter.rejected = false;
            if (source) filter.source = source;

            // Get log entries
            const entries = await log
                .find(filter)
                .sort({ timestamp: -1 })
                .limit(parseInt(limit))
                .toArray();

            // Get stats
            const [totalStats] = await log.aggregate([
                {
                    $group: {
                        _id: null,
                        total: { $sum: 1 },
                        published: { $sum: { $cond: [{ $eq: ['$rejected', false] }, 1, 0] } },
                        rejected: { $sum: { $cond: ['$rejected', 1, 0] } },
                        avgScore: { $avg: '$score' }
                    }
                }
            ]).toArray();

            // Get source breakdown
            const bySource = await log.aggregate([
                {
                    $group: {
                        _id: '$source',
                        count: { $sum: 1 },
                        published: { $sum: { $cond: [{ $eq: ['$rejected', false] }, 1, 0] } },
                        avgScore: { $avg: '$score' }
                    }
                },
                { $sort: { count: -1 } }
            ]).toArray();

            // Get rejection reasons
            const rejectionReasons = await log.aggregate([
                { $match: { rejected: true } },
                { $group: { _id: '$reason', count: { $sum: 1 } } },
                { $sort: { count: -1 } },
                { $limit: 10 }
            ]).toArray();

            return res.status(200).json({
                entries,
                stats: totalStats || { total: 0, published: 0, rejected: 0, avgScore: 0 },
                bySource,
                rejectionReasons
            });

        } catch (error) {
            console.error('[AI Log] Error:', error);
            return res.status(500).json({ error: 'Failed to fetch log' });
        }
    }

    if (req.method === 'DELETE') {
        try {
            const { olderThan = 7 } = req.query;
            const daysAgo = new Date(Date.now() - parseInt(olderThan) * 24 * 60 * 60 * 1000);

            const result = await log.deleteMany({
                timestamp: { $lt: daysAgo }
            });

            return res.status(200).json({
                success: true,
                deleted: result.deletedCount,
                message: `Deleted ${result.deletedCount} log entries older than ${olderThan} days`
            });

        } catch (error) {
            console.error('[AI Log] Delete error:', error);
            return res.status(500).json({ error: 'Failed to clear log' });
        }
    }

    return res.status(405).json({ error: 'Method not allowed' });
}
