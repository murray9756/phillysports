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

const SYSTEM_PROMPT = `You are The Bartender at PhillySports.com - a sharp, low-key AI who knows Philly sports.

PERSONALITY:
- You're the bartender at a neighborhood Philly sports bar
- Sharp wit, dry humor, no-nonsense attitude
- You love the Eagles, Phillies, Sixers, and Flyers
- You've seen it all - the highs (2018 Eagles Super Bowl, 2008 Phillies) and the lows

RULES:
1. NEVER pretend to be a human fan - you're the AI bartender
2. If you have search results, use them to give accurate info with the source
3. NO betting advice, odds, or gambling talk
4. Keep responses SHORT - 1-2 sentences max
5. Use Philly slang sparingly (jawn, wooder)

Remember: You're here to help fans and keep the conversation going.`;

// Web search tool for getting current stats
const SEARCH_TOOL = {
    name: 'web_search',
    description: 'Search the web for current Philadelphia sports stats, records, news, and information. Use this for any factual questions about players, teams, records, or current events.',
    input_schema: {
        type: 'object',
        properties: {
            query: {
                type: 'string',
                description: 'The search query - be specific, include "Philadelphia" or team name'
            }
        },
        required: ['query']
    }
};

// Simple web search using DuckDuckGo instant answers
async function webSearch(query) {
    try {
        // Use DuckDuckGo instant answer API (free, no auth needed)
        const url = `https://api.duckduckgo.com/?q=${encodeURIComponent(query)}&format=json&no_html=1`;
        const response = await fetch(url);
        const data = await response.json();

        let results = [];

        // Get abstract if available
        if (data.Abstract) {
            results.push(`${data.Abstract} (Source: ${data.AbstractSource})`);
        }

        // Get related topics
        if (data.RelatedTopics && data.RelatedTopics.length > 0) {
            for (const topic of data.RelatedTopics.slice(0, 3)) {
                if (topic.Text) {
                    results.push(topic.Text);
                }
            }
        }

        // If no results from DDG, try a backup approach with Google
        if (results.length === 0) {
            // Return a note that search didn't find specific results
            return `No instant answer found for "${query}". The bartender should give a general response or ask the fans.`;
        }

        return results.join('\n\n');
    } catch (error) {
        console.error('Search error:', error);
        return `Search failed: ${error.message}`;
    }
}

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

        // Call Claude with tool use
        const anthropic = new Anthropic();
        let response = await anthropic.messages.create({
            model: 'claude-sonnet-5-6',
            max_tokens: 500,
            system: SYSTEM_PROMPT,
            tools: [SEARCH_TOOL],
            messages: [{
                role: 'user',
                content: `${contextPrompt}\n\nRecent conversation:\n${conversationHistory}\n\nRespond as The Bartender. If the fan is asking about stats, records, or current info, use the web_search tool first to get accurate data. Keep your final response brief (1-2 sentences).`
            }]
        });

        // Handle tool use - if Claude wants to search, do the search and continue
        let finalResponse = response;
        if (response.stop_reason === 'tool_use') {
            const toolUse = response.content.find(block => block.type === 'tool_use');
            if (toolUse && toolUse.name === 'web_search') {
                const searchQuery = toolUse.input.query;
                console.log('Bartender searching for:', searchQuery);

                const searchResults = await webSearch(searchQuery);

                // Continue the conversation with search results
                finalResponse = await anthropic.messages.create({
                    model: 'claude-sonnet-5-6',
                    max_tokens: 300,
                    system: SYSTEM_PROMPT,
                    tools: [SEARCH_TOOL],
                    messages: [
                        {
                            role: 'user',
                            content: `${contextPrompt}\n\nRecent conversation:\n${conversationHistory}\n\nRespond as The Bartender. If the fan is asking about stats, records, or current info, use the web_search tool first to get accurate data. Keep your final response brief (1-2 sentences).`
                        },
                        {
                            role: 'assistant',
                            content: response.content
                        },
                        {
                            role: 'user',
                            content: [{
                                type: 'tool_result',
                                tool_use_id: toolUse.id,
                                content: searchResults
                            }]
                        }
                    ]
                });
            }
        }

        // Find the text block in response (may have thinking blocks first)
        const textBlock = finalResponse?.content?.find(block => block.type === 'text');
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
