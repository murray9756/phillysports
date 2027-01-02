// Daily Card API - Get today's card and submit picks
// GET: Fetch today's card with calls (includes live stats during games)
// POST: Submit user's picks

import { ObjectId } from 'mongodb';
import { getCollection } from '../lib/mongodb.js';
import { verifyToken, getTokenFromRequest } from '../lib/auth.js';
import { toDateStringET } from '../lib/timezone.js';
import { fetchBoxScore } from '../lib/espn-stats.js';

const ESPN_SPORT_PATHS = {
    NFL: { sport: 'football', league: 'nfl' },
    NBA: { sport: 'basketball', league: 'nba' },
    MLB: { sport: 'baseball', league: 'mlb' },
    NHL: { sport: 'hockey', league: 'nhl' }
};

const STAT_MAPPINGS = {
    NBA: { points: 'Points', rebounds: 'Rebounds', assists: 'Assists', threes: 'ThreePointersMade' },
    NFL: { passingYards: 'PassingYards', rushingYards: 'RushingYards', receivingYards: 'ReceivingYards', receptions: 'Receptions' },
    MLB: { hits: 'Hits', rbi: 'RunsBattedIn', runs: 'Runs', strikeouts: 'PitcherStrikeouts' },
    NHL: { goals: 'Goals', assists: 'Assists', shots: 'ShotsOnGoal', saves: 'Saves' }
};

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
 * Fetch live game status from ESPN
 */
async function fetchGameStatus(sport, espnId) {
    const paths = ESPN_SPORT_PATHS[sport];
    if (!paths) return null;

    const url = `https://site.api.espn.com/apis/site/v2/sports/${paths.sport}/${paths.league}/summary?event=${espnId}`;

    try {
        const response = await fetch(url);
        if (!response.ok) return null;

        const data = await response.json();
        const comp = data.header?.competitions?.[0];
        if (!comp) return null;

        const status = comp.status;

        // Get team scores with multiple name variations
        const scores = {};
        const TEAM_ALIASES = {
            'philadelphia 76ers': ['sixers', '76ers', 'phi'],
            'milwaukee bucks': ['bucks', 'mil'],
            'los angeles lakers': ['lakers', 'lal'],
            'boston celtics': ['celtics', 'bos'],
            'golden state warriors': ['warriors', 'gsw', 'gs'],
            'miami heat': ['heat', 'mia'],
            'chicago bulls': ['bulls', 'chi'],
            'new york knicks': ['knicks', 'nyk', 'ny'],
            'brooklyn nets': ['nets', 'bkn'],
            'toronto raptors': ['raptors', 'tor'],
            'philadelphia eagles': ['eagles', 'phi'],
            'philadelphia phillies': ['phillies', 'phi'],
            'philadelphia flyers': ['flyers', 'phi']
        };
        for (const team of comp.competitors || []) {
            const teamName = (team.team?.displayName || team.team?.name || '').toLowerCase();
            const abbrev = (team.team?.abbreviation || '').toLowerCase();
            const score = parseInt(team.score) || 0;
            scores[teamName] = score;
            scores[abbrev] = score;
            // Add aliases
            const aliases = TEAM_ALIASES[teamName] || [];
            for (const alias of aliases) {
                scores[alias] = score;
            }
        }

        return {
            inProgress: status?.type?.state === 'in',
            isComplete: status?.type?.completed === true,
            period: status?.period || 0,
            clock: status?.displayClock || '',
            statusText: status?.type?.shortDetail || '',
            scores
        };
    } catch (error) {
        return null;
    }
}

/**
 * Get player's current stats from live box score
 * Returns 0 if player not found (hasn't played yet) - game is in progress so 0 is valid
 */
async function getLivePlayerStat(sport, espnId, playerName, statType) {
    try {
        const boxScore = await fetchBoxScore(sport, espnId);
        // If game in progress but no box score data yet, return 0
        if (!boxScore || boxScore.length === 0) return 0;

        const normalizedSearch = playerName.toLowerCase().replace(/\./g, '').trim();
        const player = boxScore.find(p => {
            const normalizedName = (p.name || '').toLowerCase().replace(/\./g, '').trim();
            return normalizedName.includes(normalizedSearch) || normalizedSearch.includes(normalizedName);
        });

        // Player not in box score = hasn't played yet = 0 stats
        if (!player?.stats) return 0;

        const key = STAT_MAPPINGS[sport]?.[statType];
        return key ? (player.stats[key] ?? 0) : 0;
    } catch (error) {
        return null;
    }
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

        // Check if we should fetch live stats (games in progress, user has picks)
        const shouldFetchLive = isLocked && userPicks.length > 0 && card.status !== 'completed';

        // Group calls by game for efficient fetching
        const gameStatusCache = {};
        const liveStatsCache = {};

        if (shouldFetchLive) {
            // Fetch game statuses
            const uniqueGames = [...new Set(card.calls.map(c => `${c.sport}-${c.gameEspnId}`))];
            await Promise.all(uniqueGames.map(async (key) => {
                const [sport, espnId] = key.split('-');
                gameStatusCache[key] = await fetchGameStatus(sport, espnId);
            }));
        }

        // Add user pick status and live stats to each call
        const callsWithPicks = await Promise.all(card.calls.map(async (call) => {
            const userPick = userPicks.find(p => p.callId === call.callId);
            const gameKey = `${call.sport}-${call.gameEspnId}`;
            const gameStatus = gameStatusCache[gameKey];

            let liveStats = null;

            // Fetch live stats during games
            if (shouldFetchLive && gameStatus?.inProgress) {
                let currentValue = null;

                if (call.type === 'player_prop' && call.player) {
                    // Player prop - get player's stat from box score
                    currentValue = await getLivePlayerStat(call.sport, call.gameEspnId, call.player, call.stat);
                } else if (call.type === 'team_total' && call.team && gameStatus.scores) {
                    // Team total - get team's score
                    const teamKey = call.team.toLowerCase();
                    currentValue = gameStatus.scores[teamKey] ?? null;
                }

                if (currentValue !== null) {
                    liveStats = {
                        current: currentValue,
                        line: call.line,
                        progress: Math.min(100, (currentValue / call.line) * 100)
                    };
                }
            }

            return {
                ...call,
                userPick: userPick ? {
                    pick: userPick.pick,
                    status: userPick.status,
                    submittedAt: userPick.submittedAt
                } : null,
                gameStatus: gameStatus || null,
                liveStats
            };
        }));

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
