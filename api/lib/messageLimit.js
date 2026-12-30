// Rate limit for messages between members
// Uses checkRateLimit() and not rateLimit(): that one counts each network address and each conversation separately

import { ObjectId } from 'mongodb';
import { checkRateLimit } from './rateLimit.js';

// Kinds of limit from RATE_LIMITS: [all recipients together, one recipient]
const LIMITS = {
    start: ['sensitive', 'auth'], // 20 an hour, 10 in 15 minutes to the same member
    send: ['api', 'search'] // 60 a minute, 30 a minute to the same member
};

/**
 * Count one message. When it returns false, the answer (429) has been sent.
 * If the limiter itself has an error the message goes through, as with rateLimit(): otherwise a fault in
 * rate_limits would stop all messages between members.
 */
export async function withinMessageLimit(res, action, fromUserId, toUserId) {
    const [all, one] = LIMITS[action];
    try {
        const identifier = `messages:${fromUserId}`;
        // The recipient first: a refused message must not use up what is left for others
        let result = await checkRateLimit(identifier, `messages/${action}/${new ObjectId(toUserId)}`, one);
        if (result.allowed) result = await checkRateLimit(identifier, `messages/${action}`, all);
        if (result.allowed) return true;

        res.setHeader('Retry-After', result.retryAfter);
        res.status(429).json({ error: 'Too many messages. Please try again later.', retryAfter: result.retryAfter });
        return false;
    } catch (error) {
        console.error('Message rate limit check failed:', error);
        return true;
    }
}
