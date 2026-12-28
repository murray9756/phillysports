/**
 * Update all items to type: "card"
 * Run with: MONGODB_URI="..." node scripts/update-types.js
 */

import { MongoClient } from 'mongodb';

async function main() {
    const uri = process.env.MONGODB_URI;
    if (!uri) {
        console.error('ERROR: MONGODB_URI required');
        process.exit(1);
    }

    const client = new MongoClient(uri);
    await client.connect();
    console.log('Connected to MongoDB');

    const cards = client.db('phillysports').collection('cards');

    // Update all sports-card to card
    const result = await cards.updateMany(
        { type: 'sports-card' },
        { $set: { type: 'card' } }
    );

    console.log(`Updated ${result.modifiedCount} items to type: "card"`);

    // Show type counts
    const types = await cards.aggregate([
        { $group: { _id: '$type', count: { $sum: 1 } } }
    ]).toArray();

    console.log('\nItems by type:');
    types.forEach(t => console.log(`  ${t._id}: ${t.count}`));

    await client.close();
}

main();
