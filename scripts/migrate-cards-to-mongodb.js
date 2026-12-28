/**
 * Migrate card data from JSON files to MongoDB.
 * Run with: MONGODB_URI="..." node scripts/migrate-cards-to-mongodb.js
 */

import fs from 'fs/promises';
import path from 'path';
import { MongoClient } from 'mongodb';

const CARDS_DIR = decodeURIComponent(new URL('../cards/data/items', import.meta.url).pathname);

async function main() {
    const uri = process.env.MONGODB_URI;
    if (!uri) {
        console.error('ERROR: MONGODB_URI environment variable required');
        process.exit(1);
    }

    const client = new MongoClient(uri);

    try {
        await client.connect();
        console.log('Connected to MongoDB');

        const db = client.db('phillysports');
        const cards = db.collection('cards');

        // Create indexes
        console.log('Creating indexes...');
        await cards.createIndex({ id: 1 }, { unique: true });
        await cards.createIndex({ ownerId: 1 });
        await cards.createIndex({ ownerUsername: 1 });
        await cards.createIndex({ 'attributes.sport': 1 });
        await cards.createIndex({ 'attributes.year': 1 });
        await cards.createIndex({ added: -1 });

        // Read all card JSON files
        const files = await fs.readdir(CARDS_DIR);
        const jsonFiles = files.filter(f => f.endsWith('.json'));

        console.log(`Found ${jsonFiles.length} card files`);

        let imported = 0;
        let updated = 0;
        let errors = 0;

        for (const file of jsonFiles) {
            try {
                const filePath = path.join(CARDS_DIR, file);
                const data = await fs.readFile(filePath, 'utf-8');
                const card = JSON.parse(data);

                // Upsert card (insert or update if exists)
                const result = await cards.updateOne(
                    { id: card.id },
                    { $set: card },
                    { upsert: true }
                );

                if (result.upsertedCount > 0) {
                    imported++;
                } else if (result.modifiedCount > 0) {
                    updated++;
                }

                if ((imported + updated) % 100 === 0) {
                    console.log(`Progress: ${imported} imported, ${updated} updated`);
                }
            } catch (err) {
                console.error(`Error processing ${file}:`, err.message);
                errors++;
            }
        }

        console.log('');
        console.log('Migration complete:');
        console.log(`  Imported: ${imported}`);
        console.log(`  Updated: ${updated}`);
        console.log(`  Errors: ${errors}`);

        // Verify count
        const count = await cards.countDocuments();
        console.log(`  Total cards in MongoDB: ${count}`);

    } catch (error) {
        console.error('Migration error:', error);
        process.exit(1);
    } finally {
        await client.close();
    }
}

main();
