// Cron Job: Generate Tonight's Card
// Runs at midnight ET to generate daily prediction calls for Philly team games
// Creates player props and team total predictions based on ESPN data

import { getCollection } from '../lib/mongodb.js';
import { toDateStringET } from '../lib/timezone.js';

// Philly teams with their ESPN abbreviations per sport
const PHILLY_TEAMS = {
    NFL: { abbr: 'PHI', name: 'Eagles', fullName: 'Philadelphia Eagles' },
    NBA: { abbr: 'PHI', name: 'Sixers', fullName: 'Philadelphia 76ers' },
    MLB: { abbr: 'PHI', name: 'Phillies', fullName: 'Philadelphia Phillies' },
    NHL: { abbr: 'PHI', name: 'Flyers', fullName: 'Philadelphia Flyers' }
};

const ESPN_SPORT_PATHS = {
    NFL: { sport: 'football', league: 'nfl' },
    NBA: { sport: 'basketball', league: 'nba' },
    MLB: { sport: 'baseball', league: 'mlb' },
    NHL: { sport: 'hockey', league: 'nhl' }
};

// Call types by sport
const CALL_TYPES = {
    NBA: {
        playerProps: [
            { stat: 'points', label: 'points', avgKey: 'PTS' },
            { stat: 'rebounds', label: 'rebounds', avgKey: 'REB' },
            { stat: 'assists', label: 'assists', avgKey: 'AST' },
            { stat: 'threes', label: 'three-pointers', avgKey: '3PM' }
        ],
        teamTotals: ['points']
    },
    NFL: {
        playerProps: [
            { stat: 'passingYards', label: 'passing yards', avgKey: 'YDS', position: 'QB' },
            { stat: 'rushingYards', label: 'rushing yards', avgKey: 'YDS', position: 'RB' },
            { stat: 'receivingYards', label: 'receiving yards', avgKey: 'YDS', position: 'WR' },
            { stat: 'receptions', label: 'receptions', avgKey: 'REC', position: 'WR' }
        ],
        teamTotals: ['points']
    },
    MLB: {
        playerProps: [
            { stat: 'hits', label: 'hits', avgKey: 'H' },
            { stat: 'rbi', label: 'RBI', avgKey: 'RBI' },
            { stat: 'runs', label: 'runs', avgKey: 'R' },
            { stat: 'strikeouts', label: 'strikeouts', avgKey: 'K', isPitcher: true }
        ],
        teamTotals: ['runs']
    },
    NHL: {
        playerProps: [
            { stat: 'goals', label: 'goals', avgKey: 'G' },
            { stat: 'assists', label: 'assists', avgKey: 'A' },
            { stat: 'shots', label: 'shots on goal', avgKey: 'SOG' },
            { stat: 'saves', label: 'saves', avgKey: 'SV', isGoalie: true }
        ],
        teamTotals: ['goals']
    }
};

/**
 * Fetch today's games from ESPN for a sport
 */
async function fetchTodaysGames(sport, dateStr) {
    const paths = ESPN_SPORT_PATHS[sport];
    if (!paths) return [];

    const espnDate = dateStr.replace(/-/g, '');
    const url = `https://site.api.espn.com/apis/site/v2/sports/${paths.sport}/${paths.league}/scoreboard?dates=${espnDate}`;

    try {
        const response = await fetch(url);
        if (!response.ok) return [];

        const data = await response.json();
        return data.events || [];
    } catch (error) {
        console.error(`Error fetching ${sport} games:`, error.message);
        return [];
    }
}

/**
 * Fetch team roster/leaders from ESPN
 */
async function fetchTeamLeaders(sport, teamAbbr) {
    const paths = ESPN_SPORT_PATHS[sport];
    if (!paths) return [];

    // ESPN team ID mapping for Philly teams
    const teamIds = {
        NFL: { PHI: '21' },  // Eagles
        NBA: { PHI: '20' },  // 76ers
        MLB: { PHI: '22' },  // Phillies
        NHL: { PHI: '4' }    // Flyers
    };

    const teamId = teamIds[sport]?.[teamAbbr];
    if (!teamId) return [];

    const url = `https://site.api.espn.com/apis/site/v2/sports/${paths.sport}/${paths.league}/teams/${teamId}/statistics`;

    try {
        const response = await fetch(url);
        if (!response.ok) return [];

        const data = await response.json();
        return data;
    } catch (error) {
        console.error(`Error fetching ${sport} team stats:`, error.message);
        return [];
    }
}

/**
 * Fetch player season stats from ESPN
 */
async function fetchPlayerSeasonStats(sport, playerId) {
    const paths = ESPN_SPORT_PATHS[sport];
    if (!paths) return null;

    const url = `https://site.api.espn.com/apis/common/v3/sports/${paths.sport}/${paths.league}/athletes/${playerId}/stats`;

    try {
        const response = await fetch(url);
        if (!response.ok) return null;

        const data = await response.json();
        return data;
    } catch (error) {
        return null;
    }
}

/**
 * Generate a prop line from an average (round to nice number, slight variance)
 */
function generateLine(average, stat) {
    if (!average || average === 0) return null;

    // Add slight randomness (-5% to +5%) for variety
    const variance = (Math.random() - 0.5) * 0.1;
    let line = average * (1 + variance);

    // Round appropriately based on stat type
    if (stat === 'points' || stat === 'passingYards' || stat === 'rushingYards' || stat === 'receivingYards') {
        // Round to nearest 0.5 for larger numbers
        line = Math.round(line * 2) / 2;
    } else if (stat === 'threes' || stat === 'goals' || stat === 'assists' || stat === 'hits') {
        // Round to nearest 0.5 for smaller counting stats
        line = Math.round(line * 2) / 2;
    } else {
        line = Math.round(line * 2) / 2;
    }

    return line;
}

/**
 * Find Philly games from today's schedule
 */
function findPhillyGames(allGames) {
    const phillyGames = [];

    for (const [sport, games] of Object.entries(allGames)) {
        const phillyTeam = PHILLY_TEAMS[sport];
        if (!phillyTeam) continue;

        for (const game of games) {
            const comp = game.competitions?.[0];
            if (!comp) continue;

            const home = comp.competitors?.find(c => c.homeAway === 'home');
            const away = comp.competitors?.find(c => c.homeAway === 'away');

            const homeAbbr = home?.team?.abbreviation;
            const awayAbbr = away?.team?.abbreviation;

            // Check if Philly team is playing
            if (homeAbbr === phillyTeam.abbr || awayAbbr === phillyTeam.abbr) {
                const isHome = homeAbbr === phillyTeam.abbr;
                const opponent = isHome ? away?.team?.displayName : home?.team?.displayName;

                phillyGames.push({
                    sport,
                    espnId: game.id,
                    team: phillyTeam.name,
                    teamFull: phillyTeam.fullName,
                    opponent,
                    isHome,
                    gameTime: game.date,
                    venue: comp.venue?.fullName
                });
            }
        }
    }

    return phillyGames;
}

/**
 * Generate calls for a Philly game
 */
async function generateCallsForGame(game, callsPerGame) {
    const calls = [];
    const sport = game.sport;
    const callTypes = CALL_TYPES[sport];

    if (!callTypes) return calls;

    // Target mix: 70% player props, 30% team totals
    const playerPropCount = Math.ceil(callsPerGame * 0.7);
    const teamTotalCount = callsPerGame - playerPropCount;

    // Generate player prop calls
    const playerProps = callTypes.playerProps;
    const usedPlayers = new Set();

    for (let i = 0; i < playerPropCount && i < playerProps.length * 2; i++) {
        const propType = playerProps[i % playerProps.length];

        // Fetch player with actual season stats
        const playerLine = await getPlayerLine(sport, propType.stat);
        if (!playerLine) continue;

        const player = playerLine.player;
        if (usedPlayers.has(player)) continue;
        usedPlayers.add(player);

        const line = playerLine.line;

        calls.push({
            type: 'player_prop',
            sport,
            team: game.team,
            player,
            stat: propType.stat,
            statLabel: propType.label,
            line,
            gameEspnId: game.espnId,
            gameTime: game.gameTime,
            opponent: game.opponent,
            isHome: game.isHome,
            question: `Will ${player} have more or less than ${line} ${propType.label}?`,
            options: ['More', 'Less']
        });

        if (calls.length >= playerPropCount) break;
    }

    // Generate team total calls
    for (let i = 0; i < teamTotalCount; i++) {
        const totalType = callTypes.teamTotals[0];
        const teamLine = getTeamTotalLine(sport, totalType);

        if (teamLine) {
            const statLabel = sport === 'NHL' ? 'goals' :
                             sport === 'MLB' ? 'runs' : 'points';

            calls.push({
                type: 'team_total',
                sport,
                team: game.team,
                stat: totalType,
                statLabel,
                line: teamLine,
                gameEspnId: game.espnId,
                gameTime: game.gameTime,
                opponent: game.opponent,
                isHome: game.isHome,
                question: `Will the ${game.team} score more or less than ${teamLine} ${statLabel}?`,
                options: ['More', 'Less']
            });
        }
    }

    return calls;
}

// ESPN team IDs for Philly teams
const ESPN_TEAM_IDS = {
    NBA: '20',  // 76ers
    NFL: '21',  // Eagles
    MLB: '22',  // Phillies
    NHL: '4'    // Flyers
};

// Cache for rosters and stats (refreshed each run)
let rosterCache = {};
let playerStatsCache = {};

/**
 * Fetch current roster from ESPN with player IDs
 */
async function fetchRoster(sport) {
    if (rosterCache[sport]) return rosterCache[sport];

    const paths = ESPN_SPORT_PATHS[sport];
    const teamId = ESPN_TEAM_IDS[sport];
    if (!paths || !teamId) return [];

    const url = `https://site.api.espn.com/apis/site/v2/sports/${paths.sport}/${paths.league}/teams/${teamId}/roster`;

    try {
        const response = await fetch(url);
        if (!response.ok) return [];

        const data = await response.json();
        const athletes = data.athletes || [];

        rosterCache[sport] = athletes.map(a => ({
            id: a.id,
            name: a.fullName,
            position: a.position?.abbreviation || ''
        }));

        return rosterCache[sport];
    } catch (error) {
        console.error(`Error fetching ${sport} roster:`, error.message);
        return [];
    }
}

/**
 * Fetch player's current season stats from ESPN
 */
async function fetchPlayerStats(sport, playerId) {
    const cacheKey = `${sport}-${playerId}`;
    if (playerStatsCache[cacheKey]) return playerStatsCache[cacheKey];

    const paths = ESPN_SPORT_PATHS[sport];
    if (!paths) return null;

    const url = `https://site.api.espn.com/apis/common/v3/sports/${paths.sport}/${paths.league}/athletes/${playerId}/stats`;

    try {
        const response = await fetch(url);
        if (!response.ok) return null;

        const data = await response.json();

        // Find current season stats (last entry is most recent)
        const category = data.categories?.[0];
        if (!category || !category.statistics || category.statistics.length === 0) return null;

        const currentSeason = category.statistics[category.statistics.length - 1];
        if (!currentSeason?.stats) return null;

        // Map stat names to values
        const names = category.names || [];
        const values = currentSeason.stats;

        const stats = {};
        names.forEach((name, i) => {
            stats[name] = values[i];
        });

        playerStatsCache[cacheKey] = stats;
        return stats;
    } catch (error) {
        console.error(`Error fetching stats for player ${playerId}:`, error.message);
        return null;
    }
}

/**
 * Get player lines from live roster with actual season stats
 */
async function getPlayerLine(sport, stat) {
    const roster = await fetchRoster(sport);
    if (roster.length === 0) return null;

    // Stat config: which positions play this stat, ESPN stat name, fallback line
    const statConfig = {
        // NBA - avgPoints, avgRebounds, avgAssists, avgThreePointFieldGoalsMade
        points: { positions: ['G', 'F', 'C'], espnKey: 'avgPoints', fallback: 15.5, minGames: 10 },
        rebounds: { positions: ['C', 'F'], espnKey: 'avgRebounds', fallback: 5.5, minGames: 10 },
        assists: { positions: ['G'], espnKey: 'avgAssists', fallback: 4.5, minGames: 10 },
        threes: { positions: ['G', 'F'], espnKey: 'avgThreePointFieldGoalsMade-avgThreePointFieldGoalsAttempted', fallback: 1.5, minGames: 10 },
        // NFL
        passingYards: { positions: ['QB'], espnKey: 'passingYardsPerGame', fallback: 225.5, minGames: 3 },
        rushingYards: { positions: ['RB', 'QB'], espnKey: 'rushingYardsPerGame', fallback: 65.5, minGames: 3 },
        receivingYards: { positions: ['WR', 'TE'], espnKey: 'receivingYardsPerGame', fallback: 55.5, minGames: 3 },
        receptions: { positions: ['WR', 'TE', 'RB'], espnKey: 'receptionsPerGame', fallback: 4.5, minGames: 3 },
        // MLB
        hits: { positions: [''], espnKey: 'avgHits', fallback: 1.5, minGames: 20 },
        rbi: { positions: [''], espnKey: 'avgRBI', fallback: 1.5, minGames: 20 },
        runs: { positions: [''], espnKey: 'avgRuns', fallback: 0.5, minGames: 20 },
        strikeouts: { positions: ['P', 'SP', 'RP'], espnKey: 'avgStrikeouts', fallback: 6.5, minGames: 5 },
        // NHL
        goals: { positions: ['C', 'LW', 'RW', 'F'], espnKey: 'avgGoals', fallback: 0.5, minGames: 15 },
        shots: { positions: ['C', 'LW', 'RW', 'F'], espnKey: 'avgShotsOnGoal', fallback: 2.5, minGames: 15 },
        saves: { positions: ['G'], espnKey: 'avgSaves', fallback: 25.5, minGames: 10 }
    };

    const config = statConfig[stat];
    if (!config) return null;

    // Filter roster by position
    let candidates = roster;
    if (config.positions.length > 0 && config.positions[0] !== '') {
        candidates = roster.filter(p => config.positions.includes(p.position));
    }
    if (candidates.length === 0) candidates = roster;

    // Try to find a player with actual stats
    // Shuffle candidates to get variety
    const shuffled = [...candidates].sort(() => Math.random() - 0.5);

    for (const player of shuffled.slice(0, 10)) {
        const stats = await fetchPlayerStats(sport, player.id);
        if (!stats) continue;

        // Check if player has enough games
        const gamesPlayed = parseInt(stats.gamesPlayed || '0');
        if (gamesPlayed < config.minGames) continue;

        // Get the stat value
        let avgValue;
        if (config.espnKey.includes('-')) {
            // For compound stats like "1.5-4.5", extract the first number (made)
            const compoundStat = stats[config.espnKey];
            if (compoundStat) {
                avgValue = parseFloat(compoundStat.split('-')[0]);
            }
        } else {
            avgValue = parseFloat(stats[config.espnKey]);
        }

        if (!avgValue || isNaN(avgValue) || avgValue <= 0) continue;

        // Round to nearest 0.5 for the line
        const line = Math.round(avgValue * 2) / 2;

        console.log(`[DailyCard] ${player.name}: ${stat} avg ${avgValue} → line ${line}`);
        return {
            player: player.name,
            line,
            actualAvg: avgValue
        };
    }

    // Fallback: use a star player with default line
    console.log(`[DailyCard] No stats found for ${stat}, using fallback`);
    const fallbackPlayer = shuffled[0];
    return {
        player: fallbackPlayer?.name || 'Unknown',
        line: config.fallback
    };
}

/**
 * Get team total line based on sport averages
 */
function getTeamTotalLine(sport, stat) {
    const teamTotals = {
        NFL: { points: 24.5 },
        NBA: { points: 112.5 },
        MLB: { runs: 4.5 },
        NHL: { goals: 2.5 }
    };

    const base = teamTotals[sport]?.[stat];
    if (!base) return null;

    // Add slight variance
    const variance = (Math.random() - 0.5) * base * 0.1;
    return Math.round((base + variance) * 2) / 2;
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
        // Get today's date in ET
        const now = new Date();
        const todayET = toDateStringET(now);

        console.log(`[DailyCard] Generating card for ${todayET}`);

        // Check if card already exists for today
        const dailyCards = await getCollection('daily_cards');
        const existingCard = await dailyCards.findOne({ date: todayET });

        if (existingCard && !req.query?.force) {
            return res.status(200).json({
                success: true,
                message: 'Card already exists for today',
                card: existingCard
            });
        }

        // Fetch today's games for all sports
        const allGames = {};
        for (const sport of ['NFL', 'NBA', 'MLB', 'NHL']) {
            allGames[sport] = await fetchTodaysGames(sport, todayET);
        }

        // Find Philly games
        let phillyGames = findPhillyGames(allGames);

        // Filter by team if specified (for testing)
        const teamFilter = req.query?.team?.toLowerCase();
        if (teamFilter) {
            phillyGames = phillyGames.filter(g => g.team.toLowerCase() === teamFilter);
        }

        if (phillyGames.length === 0) {
            console.log('[DailyCard] No Philly games today');

            // Store empty card so we don't retry
            const emptyCard = {
                date: todayET,
                status: 'no_games',
                games: [],
                calls: [],
                generatedAt: new Date()
            };

            if (existingCard) {
                await dailyCards.updateOne({ _id: existingCard._id }, { $set: emptyCard });
            } else {
                await dailyCards.insertOne(emptyCard);
            }

            return res.status(200).json({
                success: true,
                message: 'No Philly games today',
                card: emptyCard
            });
        }

        // Target 5-10 calls total, evenly distributed across games
        // Use ?calls=N to override for testing
        const requestedCalls = parseInt(req.query?.calls) || 0;
        const totalCalls = requestedCalls || Math.min(10, Math.max(5, phillyGames.length * 4));
        const callsPerGame = Math.ceil(totalCalls / phillyGames.length);

        // Generate calls for each game
        let allCalls = [];
        for (const game of phillyGames) {
            const gameCalls = await generateCallsForGame(game, callsPerGame);
            allCalls.push(...gameCalls);
        }

        // Limit to 10 calls max, randomize selection
        if (allCalls.length > 10) {
            allCalls = allCalls.sort(() => Math.random() - 0.5).slice(0, 10);
        }

        // Add call IDs
        allCalls = allCalls.map((call, index) => ({
            ...call,
            callId: `${todayET}-${index + 1}`,
            status: 'open',
            result: null
        }));

        // Create/update the daily card
        // If unlock=true, set locksAt to 1 hour from now (for testing)
        const unlockForTesting = req.query?.unlock === 'true';
        const locksAt = unlockForTesting
            ? new Date(Date.now() + 60 * 60 * 1000) // 1 hour from now
            : new Date(Math.min(...phillyGames.map(g => new Date(g.gameTime).getTime())));

        const card = {
            date: todayET,
            status: 'active',
            games: phillyGames,
            calls: allCalls,
            generatedAt: new Date(),
            locksAt,
            stats: {
                totalCalls: allCalls.length,
                playerProps: allCalls.filter(c => c.type === 'player_prop').length,
                teamTotals: allCalls.filter(c => c.type === 'team_total').length
            }
        };

        if (existingCard) {
            await dailyCards.updateOne({ _id: existingCard._id }, { $set: card });
            card._id = existingCard._id;
        } else {
            const result = await dailyCards.insertOne(card);
            card._id = result.insertedId;
        }

        console.log(`[DailyCard] Generated ${allCalls.length} calls for ${phillyGames.length} Philly games`);

        return res.status(200).json({
            success: true,
            message: `Generated ${allCalls.length} calls for tonight's card`,
            card
        });

    } catch (error) {
        console.error('[DailyCard] Generation error:', error);
        return res.status(500).json({ error: 'Failed to generate daily card' });
    }
}
