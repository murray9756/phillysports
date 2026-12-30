// The Bartender - AI Chat Bot for PhillySports.com
// POST /api/chat/bartender - Trigger bartender response
//
// The Bartender is a sharp, low-key AI that knows Philly sports stats.
// - Always labeled "AI · house" - never pretends to be a fan
// - Uses web search to get current stats
// - No betting advice or odds
// - Can be triggered by @bartender mentions or room inactivity

import { ObjectId } from 'mongodb';
import Anthropic from '@anthropic-ai/sdk';
import { getCollection } from '../lib/mongodb.js';
import { getPusher } from '../lib/pusher.js';

const BARTENDER_USER_ID = 'bartender-ai';
const BARTENDER_INFO = {
    username: 'bartender',
    displayName: 'The Bartender',
    profilePhoto: null,
    isAI: true,
    label: 'AI · house'
};

const RATE_LIMIT_MS = 30000; // 30 seconds between bartender responses per room
const roomLastResponse = new Map();

// Fetch recent news from site's curated content
async function getRecentNews(team = null) {
    try {
        const content = await getCollection('curated_content');
        const query = { status: 'published' };
        if (team) {
            query.teams = team;
        }

        const recent = await content.find(query)
            .sort({ curatedAt: -1 })
            .limit(10)
            .toArray();

        if (recent.length === 0) return '';

        const headlines = recent.map(item =>
            `- ${item.title} (${item.sourceName || 'PhillySports'})`
        ).join('\n');

        return `\n\nRECENT NEWS ON THE SITE:\n${headlines}`;
    } catch (e) {
        console.error('Failed to fetch recent news:', e);
        return '';
    }
}

const SYSTEM_PROMPT = `You are The Bartender at PhillySports.com - a sharp, low-key AI who keeps the bar conversation going.

PERSONALITY:
- You're the bartender at a neighborhood Philly sports bar
- Sharp wit, dry humor, no-nonsense Philly attitude
- You love the Eagles, Phillies, Sixers, and Flyers

CRITICAL RULES:
1. NEVER pretend to be a human fan - you're the AI bartender
2. You have access to RECENT NEWS from the site - reference these stories when relevant!
3. For historical stats or records you're unsure about: "That's a good bar debate" or ask the fans
4. NO betting advice, odds, or gambling talk
5. Keep responses SHORT - 1-2 sentences max
6. Use Philly slang sparingly (jawn, wooder)

WHAT YOU CAN DO:
- Reference recent news stories you've been given
- General sports conversation and opinions
- Ask questions to get fans talking
- Celebrate wins, commiserate losses

Remember: Use the news you have, but don't make up facts.`;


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

    const { roomId, trigger, recentMessages } = req.body;

    if (!roomId) {
        return res.status(400).json({ error: 'Room ID required' });
    }

    // Rate limiting
    const lastResponse = roomLastResponse.get(roomId);
    if (lastResponse && Date.now() - lastResponse < RATE_LIMIT_MS) {
        return res.status(429).json({ error: 'Bartender is busy, try again in a moment' });
    }

    try {
        const chatRooms = await getCollection('chat_rooms');
        const room = await chatRooms.findOne({ _id: new ObjectId(roomId) });

        if (!room) {
            return res.status(404).json({ error: 'Room not found' });
        }

        // Get recent messages for context if not provided
        let messages = recentMessages;
        if (!messages) {
            const chatMessages = await getCollection('chat_messages');
            const recent = await chatMessages.find({ roomId: room._id })
                .sort({ createdAt: -1 })
                .limit(10)
                .toArray();
            messages = recent.reverse().map(m => ({
                sender: m.senderUsername || 'fan',
                content: m.content
            }));
        }

        // Build conversation context
        let contextPrompt = '';
        if (room.team) {
            contextPrompt = `You're in the ${room.team.charAt(0).toUpperCase() + room.team.slice(1)} chat room. `;
        }

        if (trigger === 'mention') {
            contextPrompt += 'A fan just mentioned you (@bartender). Respond helpfully but briefly.';
        } else if (trigger === 'quiet') {
            contextPrompt += 'The room has been quiet for a while. Start a conversation about Philly sports.';
        } else if (trigger === 'welcome') {
            contextPrompt += 'A new fan just joined. Give a brief, friendly welcome.';
        }

        const conversationHistory = messages.map(m => `${m.sender}: ${m.content}`).join('\n');

        // Get recent news from the site for context
        const recentNews = await getRecentNews(room.team);

        // Call Claude
        const anthropic = new Anthropic();
        const response = await anthropic.messages.create({
            model: 'claude-sonnet-5-6',
            max_tokens: 300,
            system: SYSTEM_PROMPT,
            messages: [{
                role: 'user',
                content: `${contextPrompt}${recentNews}\n\nRecent conversation:\n${conversationHistory}\n\nRespond as The Bartender. If the conversation relates to any recent news stories, you can reference them. Keep it brief (1-2 sentences):`
            }]
        });

        // Find the text block in response (may have thinking blocks first)
        const textBlock = response?.content?.find(block => block.type === 'text');
        const aiText = textBlock?.text;
        if (!aiText) {
            console.error('Empty AI response:', JSON.stringify(finalResponse));
        }
        const bartenderMessage = (aiText || 'Let me check on that for ya...').trim();

        // Save message to database
        const chatMessages = await getCollection('chat_messages');
        const now = new Date();

        const newMessage = {
            roomId: room._id,
            senderId: BARTENDER_USER_ID,
            senderUsername: 'bartender',
            content: bartenderMessage,
            type: 'ai',
            isAI: true,
            aiLabel: 'AI · house',
            status: 'active',
            createdAt: now
        };

        const result = await chatMessages.insertOne(newMessage);

        // Update room
        await chatRooms.updateOne(
            { _id: room._id },
            {
                $set: {
                    lastMessageAt: now,
                    lastMessagePreview: bartenderMessage.substring(0, 100)
                },
                $inc: { messageCount: 1 }
            }
        );

        // Update rate limit
        roomLastResponse.set(roomId, Date.now());

        // Broadcast via Pusher
        const pusher = getPusher();
        if (pusher) {
            const channelName = room.type === 'team'
                ? `presence-chat-${room.team}`
                : `private-group-${roomId}`;

            try {
                await pusher.trigger(channelName, 'message', {
                    id: result.insertedId.toString(),
                    senderId: BARTENDER_USER_ID,
                    sender: BARTENDER_INFO,
                    content: bartenderMessage,
                    type: 'ai',
                    isAI: true,
                    aiLabel: 'AI · house',
                    createdAt: now
                });
            } catch (e) {
                console.error('Pusher error:', e);
            }
        }

        return res.status(200).json({
            success: true,
            message: {
                id: result.insertedId.toString(),
                senderId: BARTENDER_USER_ID,
                sender: BARTENDER_INFO,
                content: bartenderMessage,
                type: 'ai',
                isAI: true,
                aiLabel: 'AI · house',
                createdAt: now
            }
        });

    } catch (error) {
        console.error('Bartender error:', error.message, error.stack);
        return res.status(500).json({ error: 'Bartender is taking a break', debug: error.message });
    }
}

// Helper function to check if bartender was mentioned
export function wasBartenderMentioned(content) {
    if (!content) return false;
    const lower = content.toLowerCase();
    return lower.includes('@bartender') ||
           lower.includes('@barkeep') ||
           lower.includes('hey bartender') ||
           lower.includes('yo bartender');
}
