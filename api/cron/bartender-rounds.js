// Cron Job: Bartender Rounds
// Checks chat rooms for inactivity and has the bartender start conversations
// Runs every 15 minutes
//
// This keeps the chat rooms lively when no humans are around

import { getCollection } from '../lib/mongodb.js';

const QUIET_THRESHOLD_MS = 30 * 60 * 1000; // 30 minutes of inactivity
const MAX_POSTS_PER_RUN = 2; // Don't spam all rooms at once

export default async function handler(req, res) {
    // Verify cron request
    const cronSecret = process.env.CRON_SECRET;
    const authHeader = req.headers['authorization'];

    if (cronSecret && authHeader !== `Bearer ${cronSecret}`) {
        // Allow in development
        if (process.env.NODE_ENV !== 'development') {
            const vercelCronHeader = req.headers['x-vercel-cron-secret'];
            if (vercelCronHeader !== cronSecret) {
                return res.status(401).json({ error: 'Unauthorized' });
            }
        }
    }

    try {
        const chatRooms = await getCollection('chat_rooms');
        const now = new Date();
        const quietThreshold = new Date(now.getTime() - QUIET_THRESHOLD_MS);

        // Find team rooms that have been quiet
        const quietRooms = await chatRooms.find({
            type: 'team',
            $or: [
                { lastMessageAt: { $lt: quietThreshold } },
                { lastMessageAt: { $exists: false } }
            ],
            // Don't post if bartender posted recently
            lastBartenderPost: {
                $not: { $gt: quietThreshold }
            }
        }).limit(MAX_POSTS_PER_RUN).toArray();

        if (quietRooms.length === 0) {
            return res.status(200).json({
                success: true,
                message: 'All rooms are active',
                postsTriggered: 0
            });
        }

        const baseUrl = process.env.VERCEL_URL
            ? `https://${process.env.VERCEL_URL}`
            : 'http://localhost:3000';

        let postsTriggered = 0;

        for (const room of quietRooms) {
            try {
                const response = await fetch(`${baseUrl}/api/chat/bartender`, {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({
                        roomId: room._id.toString(),
                        trigger: 'quiet',
                        recentMessages: []
                    })
                });

                if (response.ok) {
                    postsTriggered++;

                    // Mark that bartender posted
                    await chatRooms.updateOne(
                        { _id: room._id },
                        { $set: { lastBartenderPost: now } }
                    );
                }
            } catch (err) {
                console.error(`Bartender failed for room ${room._id}:`, err.message);
            }
        }

        console.log(`[Bartender Rounds] Posted in ${postsTriggered} quiet rooms`);

        return res.status(200).json({
            success: true,
            message: `Bartender made rounds`,
            postsTriggered,
            roomsChecked: quietRooms.length
        });

    } catch (error) {
        console.error('Bartender rounds error:', error);
        return res.status(500).json({ error: 'Bartender rounds failed' });
    }
}
