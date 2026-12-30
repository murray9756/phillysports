/**
 * One-off: move the pictures of the founding cards from the static files in cards/img/ into the file store and write
 * the new addresses onto the cards in MongoDB. Every file goes through the same check and cleaning as an upload.
 *
 * Cards that were moved already are skipped, so it can be run again. No local file is changed or deleted.
 * Run scripts/migrate-cards-to-mongodb.js first and never after it: that script writes the old addresses back.
 *
 * Run with: MONGODB_URI="..." node scripts/migrate-founding-card-images.js                                      (only lists)
 *           MONGODB_URI="..." BLOB_READ_WRITE_TOKEN="..." node scripts/migrate-founding-card-images.js --apply  (changes)
 */

import fs from 'fs/promises';
import { MongoClient } from 'mongodb';
import { moveStaticPhotos } from '../api/cards/_lib/card-photos.js';

const CARDS_DIR = new URL('../cards/', import.meta.url);

async function main() {
    const uri = process.env.MONGODB_URI;
    const apply = process.argv.includes('--apply');
    if (!uri || (apply && !process.env.BLOB_READ_WRITE_TOKEN)) {
        console.error('ERROR: MONGODB_URI required, and BLOB_READ_WRITE_TOKEN with --apply');
        process.exit(1);
    }

    const client = new MongoClient(uri);
    await client.connect();
    console.log(`Mode: ${apply ? 'LIVE' : 'LIST ONLY (use --apply to change)'}\n`);

    try {
        const cards = client.db('phillysports').collection('cards');
        const result = await moveStaticPhotos({ cards, apply, read: (file) => fs.readFile(new URL(file, CARDS_DIR)) });
        console.log(`\nCards: ${result.cards}, with static pictures: ${result.found}, moved: ${result.moved}, failed: ${result.failed}`);
        console.log(`Files: ${result.files}, ${(result.bytes / 1048576).toFixed(1)} MB`);
        if (result.failed) process.exitCode = 1;
        else if (apply) console.log('No card uses cards/img/ any more.');
    } finally {
        await client.close();
    }
}

main().catch(err => {
    console.error('Fatal error:', err);
    process.exit(1);
});
