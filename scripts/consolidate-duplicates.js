/**
 * Consolidate Duplicate Cards
 *
 * Finds duplicate cards (same title + owner), consolidates them into single entries with:
 * - attributes.quantity: number of copies
 * - valuation.current.mid: per-card value (original total / quantity)
 * - valuation.current.totalValue: total value for all copies
 *
 * Run with: MONGODB_URI="..." node scripts/consolidate-duplicates.js [--dry-run]
 */

import { MongoClient } from 'mongodb';

const dryRun = process.argv.includes('--dry-run');

async function main() {
    const uri = process.env.MONGODB_URI;
    if (!uri) {
        console.error('ERROR: MONGODB_URI required');
        process.exit(1);
    }

    const client = new MongoClient(uri);
    await client.connect();
    console.log('Connected to MongoDB');
    console.log(`Mode: ${dryRun ? 'DRY RUN' : 'LIVE'}\n`);

    const cards = client.db('phillysports').collection('cards');

    // Find all duplicate groups (same title + owner with count > 1)
    const duplicates = await cards.aggregate([
        {
            $group: {
                _id: { title: '$title', owner: '$ownerUsername' },
                count: { $sum: 1 },
                ids: { $push: '$id' },
                // Take the first card's data as the base
                firstId: { $first: '$id' },
                totalMid: { $first: '$valuation.current.mid' }, // This is already the total
                totalLow: { $first: '$valuation.current.low' },
                totalHigh: { $first: '$valuation.current.high' },
                currency: { $first: '$valuation.current.currency' }
            }
        },
        { $match: { count: { $gt: 1 } } },
        { $sort: { count: -1 } }
    ]).toArray();

    console.log(`Found ${duplicates.length} duplicate groups\n`);

    let totalRemoved = 0;
    let totalConsolidated = 0;
    let valueBefore = 0;
    let valueAfter = 0;

    for (const group of duplicates) {
        const { title, owner } = group._id;
        const quantity = group.count;
        const keepId = group.firstId;
        const removeIds = group.ids.filter(id => id !== keepId);

        // The imported value is the TOTAL value for all copies
        // Per-card value = total / quantity
        const totalMid = group.totalMid || 0;
        const totalLow = group.totalLow || totalMid;
        const totalHigh = group.totalHigh || totalMid;
        const perCardMid = totalMid / quantity;
        const perCardLow = totalLow / quantity;
        const perCardHigh = totalHigh / quantity;

        valueBefore += totalMid * quantity; // What it was counting as (each dupe had total value)
        valueAfter += totalMid; // What it should be (just the total once)

        console.log(`${quantity}x "${title}" (${owner})`);
        console.log(`   Total value: $${totalMid.toFixed(2)} → Per card: $${perCardMid.toFixed(2)}`);
        console.log(`   Keeping: ${keepId}, Removing: ${removeIds.length} duplicates`);

        if (!dryRun) {
            // Update the keeper with quantity and corrected valuation
            await cards.updateOne(
                { id: keepId },
                {
                    $set: {
                        'attributes.quantity': quantity,
                        'valuation.current.mid': perCardMid,
                        'valuation.current.low': perCardLow,
                        'valuation.current.high': perCardHigh,
                        'valuation.current.totalValue': totalMid,
                        'valuation.current.currency': group.currency || 'USD',
                        updatedAt: new Date().toISOString()
                    }
                }
            );

            // Remove the duplicates
            const deleteResult = await cards.deleteMany({ id: { $in: removeIds } });
            totalRemoved += deleteResult.deletedCount;
        }

        totalConsolidated++;
    }

    // Also update single cards to have quantity: 1
    if (!dryRun) {
        const singleUpdate = await cards.updateMany(
            { 'attributes.quantity': { $exists: false } },
            { $set: { 'attributes.quantity': 1 } }
        );
        console.log(`\nSet quantity=1 on ${singleUpdate.modifiedCount} single cards`);
    }

    console.log('\n' + '='.repeat(60));
    console.log('SUMMARY');
    console.log('='.repeat(60));
    console.log(`Duplicate groups consolidated: ${totalConsolidated}`);
    console.log(`Duplicate cards removed: ${totalRemoved}`);
    console.log(`Value before (inflated): $${valueBefore.toFixed(2)}`);
    console.log(`Value after (corrected): $${valueAfter.toFixed(2)}`);
    console.log(`Value correction: -$${(valueBefore - valueAfter).toFixed(2)}`);

    if (dryRun) {
        console.log('\n[DRY RUN] No changes made. Run without --dry-run to apply.');
    }

    // Show final stats
    if (!dryRun) {
        const finalStats = await cards.aggregate([
            {
                $group: {
                    _id: '$ownerUsername',
                    count: { $sum: 1 },
                    totalCards: { $sum: { $ifNull: ['$attributes.quantity', 1] } },
                    totalValue: { $sum: { $ifNull: ['$valuation.current.totalValue', '$valuation.current.mid'] } }
                }
            }
        ]).toArray();

        console.log('\nFinal collection stats:');
        for (const stat of finalStats) {
            console.log(`  ${stat._id}: ${stat.count} entries (${stat.totalCards} total cards), $${stat.totalValue?.toFixed(2) || 0}`);
        }
    }

    await client.close();
}

main().catch(err => {
    console.error('Fatal error:', err);
    process.exit(1);
});
