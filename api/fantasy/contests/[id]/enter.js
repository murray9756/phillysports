// Fantasy Contest Entry - Submit Lineup
import { getCollection } from '../../../lib/mongodb.js';
import { authenticate } from '../../../lib/auth.js';
import { getUserBenefits } from '../../../lib/subscriptions.js';
import { getStartOfDayET } from '../../../lib/timezone.js';
import { ObjectId } from 'mongodb';

// Helper to get start of current week (Sunday) in Eastern Time
function getWeekStart() {
    const now = new Date();
    const etDateStr = now.toLocaleDateString('en-CA', { timeZone: 'America/New_York' });
    const etDay = new Date(etDateStr + 'T12:00:00Z').getDay();
    const sundayDate = new Date(now);
    sundayDate.setDate(sundayDate.getDate() - etDay);
    const sundayStr = sundayDate.toLocaleDateString('en-CA', { timeZone: 'America/New_York' });
    const tzAbbr = now.toLocaleString('en-US', { timeZone: 'America/New_York', timeZoneName: 'short' });
    const offset = tzAbbr.includes('EDT') ? '-04:00' : '-05:00';
    return new Date(`${sundayStr}T00:00:00${offset}`);
}

// Helper to get free entries used this week
async function getFreeEntriesThisWeek(userId) {
    const entries = await getCollection('fantasy_entries');
    const weekStart = getWeekStart();

    const count = await entries.countDocuments({
        userId: typeof userId === 'string' ? new ObjectId(userId) : userId,
        usedFreeEntry: true,
        createdAt: { $gte: weekStart }
    });

    return count;
}

export default async function handler(req, res) {
    res.setHeader('Access-Control-Allow-Credentials', 'true');
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');

    if (req.method === 'OPTIONS') {
        return res.status(200).end();
    }

    if (req.method !== 'POST') {
        return res.status(405).json({ error: 'Method not allowed' });
    }

    try {
        // Authenticate user
        const user = await authenticate(req);
        if (!user) {
            return res.status(401).json({ error: 'Authentication required' });
        }

        const { id } = req.query;
        const { lineup, entryId } = req.body;

        if (!id || !ObjectId.isValid(id)) {
            return res.status(400).json({ error: 'Invalid contest ID' });
        }

        if (!lineup || !Array.isArray(lineup)) {
            return res.status(400).json({ error: 'Lineup is required' });
        }

        const contestsCollection = await getCollection('fantasy_contests');
        const contest = await contestsCollection.findOne({ _id: new ObjectId(id) });

        if (!contest) {
            return res.status(404).json({ error: 'Contest not found' });
        }

        // Check if contest is locked (admins can bypass)
        const now = new Date();
        const isLocked = now >= new Date(contest.locksAt);
        if (isLocked && !user.isAdmin) {
            return res.status(400).json({ error: 'Contest is locked. Lineups can no longer be submitted.' });
        }

        if (contest.status !== 'upcoming' && !user.isAdmin) {
            return res.status(400).json({ error: 'Contest is not open for entries' });
        }

        // Validate lineup positions (shared by update and new entry)
        const requiredPositions = {};
        for (const pos of contest.rosterPositions) {
            for (let i = 0; i < pos.count; i++) {
                const slotName = pos.count > 1 ? `${pos.position}${i + 1}` : pos.position;
                requiredPositions[slotName] = pos;
            }
        }

        const filledPositions = new Set();
        let totalSalary = 0;
        const processedLineup = [];

        for (const player of lineup) {
            if (!player.position || !player.playerId || !player.playerName || player.salary === undefined) {
                return res.status(400).json({ error: 'Invalid lineup entry format' });
            }

            const slot = player.position;
            if (!requiredPositions[slot] && !Object.keys(requiredPositions).some(k => k.startsWith(slot))) {
                return res.status(400).json({ error: `Invalid position: ${slot}` });
            }

            if (filledPositions.has(slot)) {
                return res.status(400).json({ error: `Duplicate position: ${slot}` });
            }

            filledPositions.add(slot);
            totalSalary += player.salary;
            processedLineup.push({
                position: slot,
                playerId: player.playerId,
                playerName: player.playerName,
                salary: player.salary,
                playerPosition: player.playerPosition || player.position,
                team: player.team || player.teamAbbreviation || ''
            });
        }

        const expectedSlots = Object.keys(requiredPositions).length;
        if (processedLineup.length !== expectedSlots) {
            return res.status(400).json({
                error: `Lineup incomplete. Expected ${expectedSlots} players, got ${processedLineup.length}`
            });
        }

        if (totalSalary > contest.salaryCap) {
            return res.status(400).json({
                error: `Salary cap exceeded. Total: $${totalSalary}, Cap: $${contest.salaryCap}`
            });
        }

        // UPDATE existing entry (no fee, no entry count change)
        const entriesCollection = await getCollection('fantasy_entries');

        if (entryId && ObjectId.isValid(entryId)) {
            const existingEntry = await entriesCollection.findOne({
                _id: new ObjectId(entryId),
                contestId: new ObjectId(id),
                userId: user._id
            });

            if (!existingEntry) {
                return res.status(404).json({ error: 'Entry not found' });
            }

            await entriesCollection.updateOne(
                { _id: new ObjectId(entryId) },
                {
                    $set: {
                        lineup: processedLineup,
                        totalSalary,
                        updatedAt: new Date()
                    }
                }
            );

            return res.status(200).json({
                success: true,
                entry: { ...existingEntry, lineup: processedLineup, totalSalary },
                message: 'Lineup updated successfully!'
            });
        }

        // NEW entry - check limits and charge fee
        const userEntryCount = await entriesCollection.countDocuments({
            contestId: new ObjectId(id),
            userId: user._id
        });

        if (userEntryCount >= contest.maxEntries) {
            return res.status(400).json({ error: `Maximum ${contest.maxEntries} entries allowed per user` });
        }

        if (contest.entryCount >= contest.maxTotalEntries) {
            return res.status(400).json({ error: 'Contest is full' });
        }

        // Check entry fee and free entry eligibility
        const usersCollection = await getCollection('users');
        let usedFreeEntry = false;
        let entryFeeDeducted = 0;

        if (contest.entryFee > 0) {
            // Check if user has free entries available (premium perk)
            const benefits = await getUserBenefits(user._id || user.userId);
            const freeEntriesAllowed = benefits.freeContestEntriesPerWeek || 0;

            if (freeEntriesAllowed > 0) {
                const freeEntriesUsed = await getFreeEntriesThisWeek(user._id || user.userId);

                if (freeEntriesUsed < freeEntriesAllowed) {
                    // Use free entry
                    usedFreeEntry = true;
                }
            }

            if (!usedFreeEntry) {
                // Regular entry - deduct coins
                if ((user.coinBalance || 0) < contest.entryFee) {
                    return res.status(400).json({
                        error: `Insufficient Diehard Dollars. Required: ${contest.entryFee}, Balance: ${user.coinBalance || 0}`
                    });
                }

                // Deduct entry fee
                await usersCollection.updateOne(
                    { _id: user._id },
                    { $inc: { coinBalance: -contest.entryFee } }
                );
                entryFeeDeducted = contest.entryFee;
            }
        }

        // Create entry
        const entry = {
            contestId: new ObjectId(id),
            userId: user._id,
            username: user.displayName || user.username,
            lineup: processedLineup,
            totalSalary,
            totalPoints: 0,
            playerPoints: [],
            finalRank: null,
            payout: 0,
            usedFreeEntry,
            entryFeeDeducted,
            createdAt: new Date(),
            updatedAt: new Date()
        };

        const result = await entriesCollection.insertOne(entry);

        // Increment contest entry count
        await contestsCollection.updateOne(
            { _id: new ObjectId(id) },
            { $inc: { entryCount: 1 } }
        );

        return res.status(201).json({
            success: true,
            entry: {
                _id: result.insertedId,
                ...entry
            },
            usedFreeEntry,
            message: usedFreeEntry
                ? 'Lineup submitted using your free Premium entry!'
                : 'Lineup submitted successfully!'
        });
    } catch (error) {
        console.error('Enter contest error:', error);
        return res.status(500).json({ error: 'Internal server error' });
    }
}
