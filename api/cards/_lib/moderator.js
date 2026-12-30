/**
 * Who may moderate: the same check on the server as in api/admin/ (`isAdmin` of the member in the database), for every call.
 */

import { ObjectId } from 'mongodb';
import { getCollection } from '../../lib/mongodb.js';
import { authenticate } from '../../lib/auth.js';

/** The moderator's member id, or null when the answer (401 or 403) has been sent. */
export async function requireModerator(req, res) {
    res.setHeader('Cache-Control', 'private, no-store');
    const user = await authenticate(req);
    if (!user) {
        res.status(401).json({ error: 'Authentication required' });
        return null;
    }
    const users = await getCollection('users');
    const admin = await users.findOne({ _id: new ObjectId(user.userId) });
    if (!admin?.isAdmin) {
        res.status(403).json({ error: 'Admin access required' });
        return null;
    }
    return user.userId;
}
