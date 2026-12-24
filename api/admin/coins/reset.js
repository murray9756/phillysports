import { ObjectId } from 'mongodb';
import { getCollection } from '../../lib/mongodb.js';
import { authenticate } from '../../lib/auth.js';

export default async function handler(req, res) {
    // CORS
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type');

    if (req.method === 'OPTIONS') {
        return res.status(200).end();
    }

    if (req.method !== 'POST') {
        return res.status(405).json({ error: 'Method not allowed' });
    }

    try {
        // Require admin auth
        const admin = await authenticate(req);
        if (!admin?.isAdmin) {
            return res.status(403).json({ error: 'Admin access required' });
        }

        const { username, userId, newBalance = 0 } = req.body;

        if (!username && !userId) {
            return res.status(400).json({ error: 'username or userId required' });
        }

        const users = await getCollection('users');
        const transactions = await getCollection('transactions');

        // Find the user
        let query = {};
        if (userId) {
            query._id = new ObjectId(userId);
        } else {
            query.username = { $regex: new RegExp(`^${username}$`, 'i') };
        }

        const user = await users.findOne(query);
        if (!user) {
            return res.status(404).json({ error: 'User not found' });
        }

        const oldBalance = user.coinBalance || 0;

        // Reset balance
        await users.updateOne(
            { _id: user._id },
            {
                $set: {
                    coinBalance: newBalance,
                    updatedAt: new Date()
                }
            }
        );

        // Log the reset as a transaction
        await transactions.insertOne({
            userId: user._id,
            type: 'admin_reset',
            category: 'admin',
            amount: newBalance - oldBalance,
            balance: newBalance,
            description: `Admin reset: Balance changed from ${oldBalance.toLocaleString()} to ${newBalance.toLocaleString()}`,
            metadata: {
                adminUserId: admin._id,
                adminUsername: admin.username,
                oldBalance,
                newBalance,
                reason: 'suspicious_activity_reset'
            },
            createdAt: new Date()
        });

        return res.status(200).json({
            success: true,
            user: {
                id: user._id.toString(),
                username: user.username,
                oldBalance,
                newBalance
            },
            message: `Reset ${user.username} from ${oldBalance.toLocaleString()} DD to ${newBalance.toLocaleString()} DD`
        });

    } catch (error) {
        console.error('Admin reset error:', error);
        return res.status(500).json({ error: 'Server error', details: error.message });
    }
}
