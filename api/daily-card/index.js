// Daily Card API - Get today's card and submit picks
// GET: Fetch today's card with calls
// POST: Submit user's picks

import { ObjectId } from 'mongodb';
import { getCollection } from '../lib/mongodb.js';
import { verifyToken, getTokenFromRequest } from '../lib/auth.js';
import { toDateStringET } from '../lib/timezone.js';

export default async function handler(req, res) {
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');

    if (req.method === 'OPTIONS') {
        return res.status(200).end();
    }

    if (req.method === 'GET') {
        return handleGetCard(req, res);
    } else if (req.method === 'POST') {
        return handleSubmitPicks(req, res);
    }

    return res.status(405).json({ error: 'Method not allowed' });
}

/**
 * Get today's card with user's picks if authenticated
 */
async function handleGetCard(req, res) {
    try {
        const { date } = req.query;
        const targetDate = date || toDateStringET(new Date());

        const dailyCards = await getCollection('daily_cards');
        const card = await dailyCards.findOne({ date: targetDate });

        if (!card) {
            return res.status(200).json({
                success: true,
                card: null,
                message: 'No card available for this date'
            });
        }

        // Check if user is authenticated to include their picks
        let userPicks = [];
        let userId = null;

        const token = getTokenFromRequest(req);
        if (token) {
            const decoded = verifyToken(token);
            if (decoded) {
                userId = new ObjectId(decoded.userId);
                const userCalls = await getCollection('user_calls');
                userPicks = await userCalls.find({
                    userId,
                    date: targetDate
                }).toArray();
            }
        }

        // Check if card is locked (past first game time)
        const now = new Date();
        const isLocked = card.locksAt && now >= new Date(card.locksAt);

        // Add user pick status to each call
        const callsWithPicks = card.calls.map(call => {
            const userPick = userPicks.find(p => p.callId === call.callId);

            // Calculate community percentages for settled calls or after lock
            let communityStats = null;
            if (call.status === 'settled' || isLocked) {
                // Would fetch from aggregated stats - for now return placeholder
                communityStats = {
                    morePercent: 50,
                    lessPercent: 50
                };
            }

            return {
                ...call,
                userPick: userPick ? {
                    pick: userPick.pick,
                    status: userPick.status,
                    submittedAt: userPick.submittedAt
                } : null,
                communityStats
            };
        });

        // Update card status if should be locked
        if (isLocked && card.status === 'active') {
            await dailyCards.updateOne(
                { _id: card._id },
                { $set: { status: 'locked' } }
            );
            card.status = 'locked';
        }

        return res.status(200).json({
            success: true,
            card: {
                ...card,
                _id: card._id.toString(),
                calls: callsWithPicks,
                isLocked,
                userPickCount: userPicks.length
            }
        });

    } catch (error) {
        console.error('Get card error:', error);
        return res.status(500).json({ error: 'Failed to fetch card' });
    }
}

/**
 * Submit user's picks for today's card
 */
async function handleSubmitPicks(req, res) {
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
        const { picks } = req.body;

        if (!picks || !Array.isArray(picks) || picks.length === 0) {
            return res.status(400).json({ error: 'Picks are required' });
        }

        // Get today's card
        const todayET = toDateStringET(new Date());
        const dailyCards = await getCollection('daily_cards');
        const card = await dailyCards.findOne({ date: todayET, status: 'active' });

        if (!card) {
            return res.status(400).json({ error: 'No active card available' });
        }

        // Check if card is locked
        const now = new Date();
        if (card.locksAt && now >= new Date(card.locksAt)) {
            return res.status(400).json({ error: 'Card is locked - games have started' });
        }

        // Validate picks
        const validCallIds = new Set(card.calls.map(c => c.callId));
        const validOptions = new Set(['More', 'Less']);

        for (const pick of picks) {
            if (!pick.callId || !validCallIds.has(pick.callId)) {
                return res.status(400).json({ error: `Invalid call ID: ${pick.callId}` });
            }
            if (!pick.pick || !validOptions.has(pick.pick)) {
                return res.status(400).json({ error: `Invalid pick: ${pick.pick}. Must be "More" or "Less"` });
            }
        }

        // Check for existing picks and update/insert
        const userCalls = await getCollection('user_calls');
        const existingPicks = await userCalls.find({
            userId,
            date: todayET
        }).toArray();

        const existingCallIds = new Set(existingPicks.map(p => p.callId));
        const inserted = [];
        const updated = [];

        for (const pick of picks) {
            const call = card.calls.find(c => c.callId === pick.callId);

            if (existingCallIds.has(pick.callId)) {
                // Update existing pick
                await userCalls.updateOne(
                    { userId, date: todayET, callId: pick.callId },
                    {
                        $set: {
                            pick: pick.pick,
                            updatedAt: new Date()
                        }
                    }
                );
                updated.push(pick.callId);
            } else {
                // Insert new pick
                await userCalls.insertOne({
                    userId,
                    date: todayET,
                    callId: pick.callId,
                    pick: pick.pick,
                    question: call.question,
                    line: call.line,
                    player: call.player || null,
                    team: call.team,
                    sport: call.sport,
                    type: call.type,
                    status: 'pending',
                    submittedAt: new Date()
                });
                inserted.push(pick.callId);
            }
        }

        // Get updated user stats
        const totalPicks = await userCalls.countDocuments({ userId, date: todayET });

        return res.status(200).json({
            success: true,
            message: `Submitted ${picks.length} picks`,
            inserted: inserted.length,
            updated: updated.length,
            totalPicks,
            locksAt: card.locksAt
        });

    } catch (error) {
        console.error('Submit picks error:', error);
        return res.status(500).json({ error: 'Failed to submit picks' });
    }
}
