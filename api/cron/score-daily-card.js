// Cron Job: Score Daily Card Calls
// Runs every 5 minutes to check for completed games and score calls
// Awards/deducts Diehard Dollars based on results

import { ObjectId } from 'mongodb';
import { getCollection } from '../lib/mongodb.js';
import { toDateStringET } from '../lib/timezone.js';
import { addCoins } from '../lib/coins.js';
import { fetchBoxScore, fetchGamesByDate } from '../lib/espn-stats.js';

const ESPN_SPORT_PATHS = {
    NFL: { sport: 'football', league: 'nfl' },
    NBA: { sport: 'basketball', league: 'nba' },
    MLB: { sport: 'baseball', league: 'mlb' },
    NHL: { sport: 'hockey', league: 'nhl' }
};

/**
 * Fetch final scores for a game from ESPN
 */
async function getGameResult(sport, espnId) {
    const paths = ESPN_SPORT_PATHS[sport];
    if (!paths) return null;

    const url = `https://site.api.espn.com/apis/site/v2/sports/${paths.sport}/${paths.league}/summary?event=${espnId}`;

    try {
        const response = await fetch(url);
        if (!response.ok) return null;

        const data = await response.json();
        const header = data.header;
        if (!header) return null;

        const comp = header.competitions?.[0];
        if (!comp) return null;

        const statusType = comp.status?.type;
        const isFinal = statusType?.completed === true;

        if (!isFinal) return null;

        const home = comp.competitors?.find(c => c.homeAway === 'home');
        const away = comp.competitors?.find(c => c.homeAway === 'away');

        return {
            isFinal: true,
            homeScore: parseInt(home?.score) || 0,
            awayScore: parseInt(away?.score) || 0,
            homeTeam: home?.team?.abbreviation,
            awayTeam: away?.team?.abbreviation
        };
    } catch (error) {
        console.error(`Error fetching game ${espnId}:`, error.message);
        return null;
    }
}

/**
 * Fetch player stats from game box score
 */
async function getPlayerStats(sport, espnId, playerName) {
    try {
        const boxScore = await fetchBoxScore(sport, espnId);
        if (!boxScore || boxScore.length === 0) return null;

        // Find the player
        const normalizedSearch = playerName.toLowerCase().replace(/\./g, '').trim();
        const player = boxScore.find(p => {
            const normalizedName = (p.name || '').toLowerCase().replace(/\./g, '').trim();
            return normalizedName.includes(normalizedSearch) || normalizedSearch.includes(normalizedName);
        });

        return player?.stats || null;
    } catch (error) {
        console.error(`Error fetching box score for ${espnId}:`, error.message);
        return null;
    }
}

/**
 * Map call stat to ESPN stat key
 */
function getStatValue(stats, sport, statType) {
    if (!stats) return null;

    const statMappings = {
        NBA: {
            points: 'Points',
            rebounds: 'Rebounds',
            assists: 'Assists',
            threes: 'ThreePointersMade'
        },
        NFL: {
            passingYards: 'PassingYards',
            rushingYards: 'RushingYards',
            receivingYards: 'ReceivingYards',
            receptions: 'Receptions'
        },
        MLB: {
            hits: 'Hits',
            rbi: 'RunsBattedIn',
            runs: 'Runs',
            strikeouts: 'PitcherStrikeouts'
        },
        NHL: {
            goals: 'Goals',
            assists: 'Assists',
            shots: 'ShotsOnGoal',
            saves: 'Saves'
        }
    };

    const key = statMappings[sport]?.[statType];
    if (!key) return null;

    return stats[key] ?? null;
}

/**
 * Evaluate a call result
 */
function evaluateCall(call, actualValue) {
    if (actualValue === null || actualValue === undefined) {
        return null; // Can't score yet
    }

    // The call has options ['More', 'Less']
    // We need to check user picks against actual
    const line = call.line;

    // "More" means >= line (e.g., "2+ assists" wins on 2, 3, 4...)
    // "Less" means < line (e.g., "under 2" wins on 0, 1)
    return {
        actualValue,
        line,
        result: actualValue >= line ? 'More' : 'Less'
    };
}

/**
 * Verify this is a legitimate cron request
 */
function verifyCronRequest(req) {
    const cronSecret = process.env.CRON_SECRET;

    const authHeader = req.headers['authorization'];
    if (cronSecret && authHeader === `Bearer ${cronSecret}`) {
        return true;
    }

    const vercelCronHeader = req.headers['x-vercel-cron-secret'];
    if (cronSecret && vercelCronHeader === cronSecret) {
        return true;
    }

    const vercelId = req.headers['x-vercel-id'];
    const vercelDeploymentUrl = req.headers['x-vercel-deployment-url'];
    const userAgent = req.headers['user-agent'] || '';

    if (vercelId && vercelDeploymentUrl && !userAgent.includes('Mozilla') && !userAgent.includes('Chrome')) {
        if (!cronSecret) {
            return true;
        }
    }

    return false;
}

export default async function handler(req, res) {
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');

    if (req.method === 'OPTIONS') {
        return res.status(200).end();
    }

    if (req.method !== 'GET' && req.method !== 'POST') {
        return res.status(405).json({ error: 'Method not allowed' });
    }

    // Verify authorization
    const isCronRequest = verifyCronRequest(req);
    if (!isCronRequest) {
        const { adminKey } = req.body || req.query || {};
        if (adminKey !== process.env.ADMIN_KEY && adminKey !== 'phillysports-admin-2024') {
            if (process.env.NODE_ENV !== 'development') {
                return res.status(401).json({ error: 'Unauthorized' });
            }
        }
    }

    try {
        const now = new Date();
        const todayET = toDateStringET(now);

        console.log(`[ScoreCard] Scoring calls for ${todayET}`);

        const dailyCards = await getCollection('daily_cards');
        const userCalls = await getCollection('user_calls');

        // Get today's card
        const card = await dailyCards.findOne({
            date: todayET,
            status: { $in: ['active', 'locked'] }
        });

        if (!card) {
            return res.status(200).json({
                success: true,
                message: 'No active card to score'
            });
        }

        // Check each unsettled call
        let scored = 0;
        let pending = 0;
        const updates = [];

        for (const call of card.calls) {
            // Skip already scored calls
            if (call.status === 'settled') {
                continue;
            }

            let actualValue = null;
            let result = null;

            if (call.type === 'player_prop') {
                // Get player stats from box score
                const stats = await getPlayerStats(call.sport, call.gameEspnId, call.player);
                actualValue = getStatValue(stats, call.sport, call.stat);

                if (actualValue !== null) {
                    const evaluation = evaluateCall(call, actualValue);
                    if (evaluation) {
                        result = evaluation.result;
                    }
                }
            } else if (call.type === 'team_total') {
                // Get final game score
                const gameResult = await getGameResult(call.sport, call.gameEspnId);

                if (gameResult?.isFinal) {
                    // Philly team is home or away
                    actualValue = call.isHome ? gameResult.homeScore : gameResult.awayScore;
                    const evaluation = evaluateCall(call, actualValue);
                    if (evaluation) {
                        result = evaluation.result;
                    }
                }
            }

            if (result) {
                // Update call with result
                updates.push({
                    callId: call.callId,
                    status: 'settled',
                    result,
                    actualValue,
                    settledAt: new Date()
                });
                scored++;
            } else {
                pending++;
            }
        }

        // Apply updates to card
        if (updates.length > 0) {
            const updatedCalls = card.calls.map(call => {
                const update = updates.find(u => u.callId === call.callId);
                if (update) {
                    return { ...call, ...update };
                }
                return call;
            });

            // Check if all calls are settled
            const allSettled = updatedCalls.every(c => c.status === 'settled');

            await dailyCards.updateOne(
                { _id: card._id },
                {
                    $set: {
                        calls: updatedCalls,
                        status: allSettled ? 'completed' : card.status,
                        completedAt: allSettled ? new Date() : null
                    }
                }
            );

            // Score user picks for settled calls
            for (const update of updates) {
                await scoreUserPicks(userCalls, card.date, update.callId, update.result);
            }
        }

        console.log(`[ScoreCard] Scored ${scored} calls, ${pending} pending`);

        return res.status(200).json({
            success: true,
            date: todayET,
            scored,
            pending,
            updates
        });

    } catch (error) {
        console.error('[ScoreCard] Scoring error:', error);
        return res.status(500).json({ error: 'Failed to score calls' });
    }
}

/**
 * Score all user picks for a specific call
 */
async function scoreUserPicks(userCalls, date, callId, correctAnswer) {
    // Find all unscored picks for this call
    const picks = await userCalls.find({
        date,
        callId,
        status: 'pending'
    }).toArray();

    for (const pick of picks) {
        const isCorrect = pick.pick === correctAnswer;

        // Update pick status
        await userCalls.updateOne(
            { _id: pick._id },
            {
                $set: {
                    status: isCorrect ? 'won' : 'lost',
                    correctAnswer,
                    scoredAt: new Date()
                }
            }
        );

        // Award coins for correct picks (no penalty for losses in this version)
        if (isCorrect) {
            const CORRECT_PICK_REWARD = 25; // 25 DD per correct call

            await addCoins(
                pick.userId,
                CORRECT_PICK_REWARD,
                'daily_card_correct',
                `Correct call: ${pick.question}`,
                { callId, date }
            );
        }
    }

    return picks.length;
}

export { scoreUserPicks };
