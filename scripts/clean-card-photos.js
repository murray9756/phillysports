/**
 * One-off: remove hidden data (place, device, comments) from card photos that were uploaded before the upload did so.
 *
 * Reads every card whose photos are in the file store, stores a cleaned copy under a new address, updates the card
 * and deletes the old file. Photos already cleaned are skipped, so it can be run again.
 * Photos of the founding collection (img/...) are not touched.
 *
 * Run with: MONGODB_URI="..." BLOB_READ_WRITE_TOKEN="..." node scripts/clean-card-photos.js          (only lists)
 *           MONGODB_URI="..." BLOB_READ_WRITE_TOKEN="..." node scripts/clean-card-photos.js --apply  (changes)
 */

import { MongoClient } from 'mongodb';
import { cleanStoredPhotos } from '../api/cards/_lib/card-photos.js';
import { isStoredPhoto } from '../api/cards/_lib/photo-store.js';
import { imageLibrary } from '../api/cards/_lib/renditions.js';

async function download(url) {
    const res = await fetch(url);
    if (!res.ok) throw new Error(`download failed: HTTP ${res.status}`);
    return Buffer.from(await res.arrayBuffer());
}

async function main() {
    const uri = process.env.MONGODB_URI;
    const apply = process.argv.includes('--apply');
    if (!uri || (apply && !process.env.BLOB_READ_WRITE_TOKEN)) {
        console.error('ERROR: MONGODB_URI required, and BLOB_READ_WRITE_TOKEN with --apply');
        process.exit(1);
    }

    if (apply) await imageLibrary.load(); // stops here without sharp: older photos would lose the note that turns them upright

    const client = new MongoClient(uri);
    await client.connect();
    console.log(`Mode: ${apply ? 'LIVE' : 'LIST ONLY (use --apply to change)'}\n`);

    try {
        const cards = client.db('phillysports').collection('cards');
        const result = await cleanStoredPhotos({ cards, download, apply, isOurs: isStoredPhoto });
        console.log(`\nCards: ${result.cards}, photos to clean: ${result.found}, cleaned: ${result.cleaned}, failed: ${result.failed}`);
        if (result.failed) process.exitCode = 1;
    } finally {
        await client.close();
    }
}

main().catch(err => {
    console.error('Fatal error:', err);
    process.exit(1);
});
