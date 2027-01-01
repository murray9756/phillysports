/**
 * Re-process existing card images with AI cropping
 *
 * Fetches existing card images, detects card boundaries,
 * crops to the card, and re-uploads improved renditions.
 *
 * Usage:
 *   MONGODB_URI="..." ANTHROPIC_API_KEY="..." BLOB_READ_WRITE_TOKEN="..." \
 *   node scripts/reprocess-images.js [--dry-run] [--owner username] [--limit N]
 *
 * Options:
 *   --dry-run    Show what would be processed without uploading
 *   --owner      Only process cards owned by this username
 *   --limit      Process at most N cards (default: all)
 */

import Anthropic from '@anthropic-ai/sdk';
import { MongoClient } from 'mongodb';
import sharp from 'sharp';
import { PHOTO_SIDES, photoUrls, storeSide } from '../api/cards/_lib/card-photos.js';
import { removePhotos } from '../api/cards/_lib/photo-store.js';

// Image processing settings (match bulk-image-match.js)
const RENDITION_SIZES = {
    sm: 800,
    md: 2100,
    lg: 3000
};
const WEBP_QUALITY = 95;

// Parse args
const args = process.argv.slice(2);
const dryRun = args.includes('--dry-run');
const ownerIdx = args.indexOf('--owner');
const ownerFilter = ownerIdx >= 0 ? args[ownerIdx + 1] : null;
const limitIdx = args.indexOf('--limit');
const limit = limitIdx >= 0 ? parseInt(args[limitIdx + 1], 10) : null;

// Validate env
const MONGODB_URI = process.env.MONGODB_URI;
const ANTHROPIC_API_KEY = process.env.ANTHROPIC_API_KEY;
const BLOB_READ_WRITE_TOKEN = process.env.BLOB_READ_WRITE_TOKEN;

if (!MONGODB_URI) {
    console.error('ERROR: MONGODB_URI environment variable required');
    process.exit(1);
}
if (!ANTHROPIC_API_KEY) {
    console.error('ERROR: ANTHROPIC_API_KEY environment variable required');
    process.exit(1);
}
if (!BLOB_READ_WRITE_TOKEN && !dryRun) {
    console.error('ERROR: BLOB_READ_WRITE_TOKEN required for uploads (use --dry-run to skip)');
    process.exit(1);
}

const anthropic = new Anthropic({ apiKey: ANTHROPIC_API_KEY });

/**
 * Use Claude Vision to detect how much to crop from each side
 * Returns trim percentages or null if no cropping needed
 */
async function detectCropNeeded(imageBuffer) {
    // Create a smaller version for AI analysis
    const analysisBuffer = await sharp(imageBuffer)
        .resize(800, 800, { fit: 'inside' })
        .jpeg({ quality: 75 })
        .toBuffer();

    const base64 = analysisBuffer.toString('base64');

    const response = await anthropic.messages.create({
        model: 'claude-sonnet-5-6',
        max_tokens: 150,
        messages: [{
            role: 'user',
            content: [
                {
                    type: 'image',
                    source: { type: 'base64', media_type: 'image/jpeg', data: base64 }
                },
                {
                    type: 'text',
                    text: `Look at this photo of a trading card. Estimate what PERCENTAGE of the image should be trimmed from each side to crop tightly to the card/slab edges (not the photo edges).

Return ONLY a JSON object with percentages 0-50:
{"trimLeft":5,"trimTop":10,"trimRight":5,"trimBottom":8}

If the card already fills most of the frame (less than 5% trim needed on all sides), return:
{"trimLeft":0,"trimTop":0,"trimRight":0,"trimBottom":0}`
                }
            ]
        }]
    });

    const textBlock = response.content.find(c => c.type === 'text');
    if (!textBlock?.text) return null;

    const jsonMatch = textBlock.text.match(/\{[^}]+\}/);
    if (!jsonMatch) return null;

    try {
        const t = JSON.parse(jsonMatch[0]);

        // Validate percentages are reasonable
        const vals = [t.trimLeft, t.trimTop, t.trimRight, t.trimBottom];
        if (vals.some(v => typeof v !== 'number' || v < 0 || v > 50)) return null;

        // Skip if minimal trim needed
        if (vals.every(v => v < 5)) return null;

        return t;
    } catch (e) {
        return null;
    }
}

/**
 * Crop and create new renditions from an image buffer
 */
async function cropAndResize(imageBuffer, trim) {
    const metadata = await sharp(imageBuffer).metadata();
    const { width, height } = metadata;

    // Calculate crop region with small padding
    const padding = 5;
    const left = Math.max(0, Math.round(width * trim.trimLeft / 100) - padding);
    const top = Math.max(0, Math.round(height * trim.trimTop / 100) - padding);
    const right = Math.min(width, width - Math.round(width * trim.trimRight / 100) + padding);
    const bottom = Math.min(height, height - Math.round(height * trim.trimBottom / 100) + padding);

    const cropWidth = right - left;
    const cropHeight = bottom - top;

    if (cropWidth < 200 || cropHeight < 200) {
        throw new Error('Crop region too small');
    }

    return sharp(imageBuffer)
        .extract({ left, top, width: cropWidth, height: cropHeight })
        .toBuffer();
}

/**
 * Fetch image from URL
 */
async function fetchImage(url) {
    const response = await fetch(url);
    if (!response.ok) throw new Error(`Failed to fetch: ${response.status}`);
    return Buffer.from(await response.arrayBuffer());
}

/**
 * Process a single card
 */
async function processCard(card, cardsCollection, results) {
    console.log(`\nProcessing: ${card.title?.slice(0, 50) || card.id}...`);

    // Process each side that has images
    for (const side of PHOTO_SIDES) {
        const sideData = card.images?.[side];
        if (!sideData?.renditions?.lg && !sideData?.renditions?.md) continue;

        // Get the largest available rendition
        const sourceUrl = sideData.renditions.lg || sideData.renditions.md;
        if (!sourceUrl) continue;

        console.log(`  ${side}: analyzing...`);

        try {
            // Fetch current image
            const imageBuffer = await fetchImage(sourceUrl);

            // Detect if cropping is needed
            const trim = await detectCropNeeded(imageBuffer);

            if (!trim) {
                console.log(`    No crop needed (card fills frame)`);
                results.skipped++;
                continue;
            }

            const totalTrim = trim.trimLeft + trim.trimTop + trim.trimRight + trim.trimBottom;
            console.log(`    Crop: L${trim.trimLeft}% T${trim.trimTop}% R${trim.trimRight}% B${trim.trimBottom}% (${totalTrim}% total)`);

            if (dryRun) {
                console.log(`    [DRY RUN] Would re-process and upload`);
                results.wouldProcess++;
                continue;
            }

            // Crop the image
            const croppedBuffer = await cropAndResize(imageBuffer, trim);

            // Create new renditions and upload
            const sizes = side.startsWith('angle') ? { lg: RENDITION_SIZES.md } : RENDITION_SIZES;
            const stored = await storeSide(card.id, side, croppedBuffer,
                { maxBytes: 40 * 1024 * 1024, minSide: 1 },
                { sizes, quality: WEBP_QUALITY, sharpen: { sigma: 0.5 } }
            );

            // Update database
            await cardsCollection.updateOne({ id: card.id, images: null }, { $set: { images: {} } });
            await cardsCollection.updateOne(
                { id: card.id },
                {
                    $set: {
                        [`images.${side}`]: stored,
                        'images.reprocessedAt': new Date().toISOString(),
                        updatedAt: new Date().toISOString()
                    }
                }
            );

            // Remove old images
            await removePhotos(photoUrls(sideData), card.id);

            console.log(`    ✓ Re-uploaded with crop`);
            results.processed++;

        } catch (err) {
            console.log(`    ❌ Error: ${err.message}`);
            results.errors++;
        }
    }
}

async function main() {
    console.log('='.repeat(60));
    console.log('Re-process Card Images with AI Cropping');
    console.log('='.repeat(60));
    console.log(`Mode: ${dryRun ? 'DRY RUN' : 'LIVE'}`);
    if (ownerFilter) console.log(`Owner filter: ${ownerFilter}`);
    if (limit) console.log(`Limit: ${limit} cards`);
    console.log('');

    // Connect to MongoDB
    const client = new MongoClient(MONGODB_URI);
    await client.connect();
    console.log('Connected to MongoDB');

    const cards = client.db('phillysports').collection('cards');

    // Build query for cards with images
    const query = {
        $or: [
            { 'images.front.renditions': { $exists: true } },
            { 'images.back.renditions': { $exists: true } }
        ]
    };
    if (ownerFilter) {
        query.ownerUsername = ownerFilter;
    }

    // Find cards to process
    let cursor = cards.find(query);
    if (limit) {
        cursor = cursor.limit(limit);
    }
    const cardsToProcess = await cursor.toArray();

    console.log(`Found ${cardsToProcess.length} cards with images to check\n`);

    if (cardsToProcess.length === 0) {
        console.log('No cards to process. Exiting.');
        await client.close();
        return;
    }

    const results = {
        processed: 0,
        wouldProcess: 0,
        skipped: 0,
        errors: 0
    };

    // Process cards one at a time (to avoid rate limits)
    for (const card of cardsToProcess) {
        await processCard(card, cards, results);
    }

    // Summary
    console.log('\n' + '='.repeat(60));
    console.log('SUMMARY');
    console.log('='.repeat(60));

    if (dryRun) {
        console.log(`Would process: ${results.wouldProcess} sides`);
    } else {
        console.log(`Processed: ${results.processed} sides`);
    }
    console.log(`Skipped (no crop needed): ${results.skipped}`);
    console.log(`Errors: ${results.errors}`);

    await client.close();
}

main().catch(err => {
    console.error('Fatal error:', err);
    process.exit(1);
});
