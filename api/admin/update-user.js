// Admin Update User API
// POST: Update user fields (admin only)

import { ObjectId } from 'mongodb';
import { authenticate } from '../lib/auth.js';
import { getCollection } from '../lib/mongodb.js';

export default async function handler(req, res) {
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');

    if (req.method === 'OPTIONS') {
        return res.status(200).end();
    }

    if (req.method !== 'POST') {
        return res.status(405).json({ error: 'Method not allowed' });
    }

    try {
        const decoded = await authenticate(req);
        if (!decoded) {
            return res.status(401).json({ error: 'Authentication required' });
        }

        const users = await getCollection('users');
        const admin = await users.findOne({ _id: new ObjectId(decoded.userId) });
        if (!admin?.isAdmin) {
            return res.status(403).json({ error: 'Admin access required' });
        }

        const { username, updates } = req.body;

        if (!username || !updates) {
            return res.status(400).json({ error: 'Username and updates required' });
        }

        // Only allow safe fields to be updated
        const allowedFields = ['neighborhood', 'displayName', 'favoriteTeam', 'bio'];
        const safeUpdates = {};

        for (const [key, value] of Object.entries(updates)) {
            if (allowedFields.includes(key)) {
                safeUpdates[key] = value;
            }
        }

        if (Object.keys(safeUpdates).length === 0) {
            return res.status(400).json({ error: 'No valid fields to update' });
        }

        safeUpdates.updatedAt = new Date();

        const result = await users.updateOne(
            { username },
            { $set: safeUpdates }
        );

        if (result.matchedCount === 0) {
            return res.status(404).json({ error: 'User not found' });
        }

        res.status(200).json({
            success: true,
            message: `Updated user ${username}`,
            updated: Object.keys(safeUpdates).filter(k => k !== 'updatedAt')
        });
    } catch (error) {
        console.error('Admin update user error:', error);
        res.status(500).json({ error: 'Failed to update user' });
    }
}
