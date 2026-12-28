/**
 * Bulk Image Matching Script
 *
 * Scans a folder of card photos, uses Claude Vision to identify each card,
 * matches to existing entries in MongoDB, and uploads images.
 *
 * Usage:
 *   MONGODB_URI="..." ANTHROPIC_API_KEY="..." BLOB_READ_WRITE_TOKEN="..." \
 *   node scripts/bulk-image-match.js <image-folder> [--dry-run] [--owner username]
 *
 * Options:
 *   --dry-run    Show matches without uploading
 *   --owner      Only match cards owned by this username
 *
 * Image naming convention (optional, helps with matching):
 *   - front_*.jpg / back_*.jpg - indicates front or back
 *   - angle1_*.jpg / angle2_*.jpg - indicates angle shots
 *   - Or just name files anything and AI will figure out the side
 *
 * Example:
 *   node scripts/bulk-image-match.js ~/Desktop/card-photos --owner murray44
 */

import fs from 'fs/promises';
import path from 'path';
import Anthropic from '@anthropic-ai/sdk';
import { MongoClient } from 'mongodb';
import { put } from '@vercel/blob';

// Config
const SUPPORTED_EXTENSIONS = ['.jpg', '.jpeg', '.png', '.webp', '.heic'];
const MAX_CONCURRENT = 3; // API rate limiting

// Parse args
const args = process.argv.slice(2);
const imageFolder = args.find(a => !a.startsWith('--'));
const dryRun = args.includes('--dry-run');
const ownerIdx = args.indexOf('--owner');
const ownerFilter = ownerIdx >= 0 ? args[ownerIdx + 1] : null;

if (!imageFolder) {
    console.error('Usage: node scripts/bulk-image-match.js <image-folder> [--dry-run] [--owner username]');
    process.exit(1);
}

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
 * Use Claude Vision to analyze a card image
 */
async function analyzeCardImage(imagePath) {
    const imageData = await fs.readFile(imagePath);
    const base64 = imageData.toString('base64');
    const ext = path.extname(imagePath).toLowerCase();
    const mediaType = ext === '.png' ? 'image/png' :
                      ext === '.webp' ? 'image/webp' : 'image/jpeg';

    const response = await anthropic.messages.create({
        model: 'claude-sonnet-4-20250514',
        max_tokens: 1024,
        messages: [{
            role: 'user',
            content: [
                {
                    type: 'image',
                    source: {
                        type: 'base64',
                        media_type: mediaType,
                        data: base64
                    }
                },
                {
                    type: 'text',
                    text: `Analyze this trading card image and extract the following information. Return ONLY a JSON object with these fields:

{
  "side": "front" or "back" (which side of the card is shown),
  "player": "player name" (if visible),
  "year": 1990 (the card year if visible, as a number),
  "set": "set name" (e.g., "Topps", "Upper Deck", "Donruss"),
  "cardNumber": "123" (the card number if visible),
  "team": "team name" (if visible),
  "sport": "baseball" or "football" or "basketball" or "hockey",
  "graded": true/false (is this a graded/slabbed card),
  "grader": "PSA" or "BGS" or "SGC" or null,
  "grade": 9.5 (numeric grade if graded),
  "certNumber": "12345678" (certification number if visible),
  "confidence": 0.0-1.0 (how confident you are in the identification),
  "notes": "any relevant notes about condition or what you see"
}

If you can't determine a field, use null. Be as accurate as possible with player names and set names.`
                }
            ]
        }]
    });

    // Parse the JSON response
    const text = response.content[0].text;
    const jsonMatch = text.match(/\{[\s\S]*\}/);
    if (!jsonMatch) {
        throw new Error('Could not parse AI response as JSON');
    }
    return JSON.parse(jsonMatch[0]);
}

/**
 * Find matching cards in the database
 */
async function findMatchingCards(cards, analysis) {
    const query = {};
    const scores = [];

    // Build search criteria
    if (ownerFilter) {
        query.ownerUsername = ownerFilter;
    }

    // Get all potential matches
    let candidates = await cards.find(query).toArray();

    // Score each candidate
    for (const card of candidates) {
        let score = 0;
        const reasons = [];
        const a = card.attributes || {};

        // Player match (most important)
        if (analysis.player && a.players?.length) {
            const playerNames = a.players.map(p => p.name.toLowerCase());
            const searchPlayer = analysis.player.toLowerCase();
            if (playerNames.some(p => p.includes(searchPlayer) || searchPlayer.includes(p))) {
                score += 40;
                reasons.push('player');
            }
        }

        // Year match
        if (analysis.year && a.year === analysis.year) {
            score += 20;
            reasons.push('year');
        }

        // Set match
        if (analysis.set && a.set) {
            const cardSet = a.set.toLowerCase();
            const searchSet = analysis.set.toLowerCase();
            if (cardSet.includes(searchSet) || searchSet.includes(cardSet)) {
                score += 15;
                reasons.push('set');
            }
        }

        // Card number match
        if (analysis.cardNumber && a.cardNumber === analysis.cardNumber) {
            score += 25;
            reasons.push('cardNumber');
        }

        // Sport match
        if (analysis.sport && a.sport === analysis.sport) {
            score += 5;
            reasons.push('sport');
        }

        // Team match
        if (analysis.team && a.team) {
            const cardTeam = a.team.toLowerCase();
            const searchTeam = analysis.team.toLowerCase();
            if (cardTeam.includes(searchTeam) || searchTeam.includes(cardTeam)) {
                score += 10;
                reasons.push('team');
            }
        }

        // Grading info match (for slabbed cards)
        if (analysis.graded && a.grading?.graded) {
            if (analysis.grader === a.grading.company) {
                score += 10;
                reasons.push('grader');
            }
            if (analysis.grade === a.grading.grade) {
                score += 10;
                reasons.push('grade');
            }
            if (analysis.certNumber && a.grading.certNumber === analysis.certNumber) {
                score += 50; // Cert number is definitive!
                reasons.push('certNumber');
            }
        }

        if (score > 0) {
            scores.push({ card, score, reasons });
        }
    }

    // Sort by score descending
    scores.sort((a, b) => b.score - a.score);

    return scores.slice(0, 5); // Top 5 matches
}

/**
 * Upload image to Vercel Blob
 */
async function uploadImage(imagePath, cardId, side) {
    const imageData = await fs.readFile(imagePath);
    const filename = `cards/${cardId}/${side}.webp`;

    const blob = await put(filename, imageData, {
        access: 'public',
        contentType: 'image/webp',
        addRandomSuffix: false,
        token: BLOB_READ_WRITE_TOKEN
    });

    return blob.url;
}

/**
 * Process a single image
 */
async function processImage(imagePath, cards, results) {
    const filename = path.basename(imagePath);
    console.log(`\nAnalyzing: ${filename}`);

    try {
        // Analyze with AI
        const analysis = await analyzeCardImage(imagePath);
        console.log(`  Detected: ${analysis.player || 'Unknown'} ${analysis.year || ''} ${analysis.set || ''} #${analysis.cardNumber || '?'}`);
        console.log(`  Side: ${analysis.side}, Confidence: ${(analysis.confidence * 100).toFixed(0)}%`);

        // Find matches
        const matches = await findMatchingCards(cards, analysis);

        if (matches.length === 0) {
            console.log(`  ❌ No matches found`);
            results.unmatched.push({ file: filename, analysis });
            return;
        }

        const best = matches[0];
        console.log(`  ✓ Best match (score ${best.score}): ${best.card.title}`);
        console.log(`    Matched on: ${best.reasons.join(', ')}`);

        if (matches.length > 1) {
            console.log(`    Other candidates: ${matches.slice(1).map(m => `${m.card.title} (${m.score})`).join(', ')}`);
        }

        // Determine which side this is
        let side = analysis.side || 'front';
        // Check filename hints
        const lowerName = filename.toLowerCase();
        if (lowerName.includes('back')) side = 'back';
        else if (lowerName.includes('front')) side = 'front';
        else if (lowerName.includes('angle1')) side = 'angle1';
        else if (lowerName.includes('angle2')) side = 'angle2';

        if (dryRun) {
            console.log(`  [DRY RUN] Would upload as ${side} image`);
            results.matched.push({ file: filename, card: best.card, side, score: best.score });
        } else {
            // Upload and update
            console.log(`  Uploading as ${side}...`);
            const url = await uploadImage(imagePath, best.card.id, side);

            // Update card in MongoDB
            const updateField = side === 'angle1' || side === 'angle2'
                ? `images.${side}`
                : `images.${side}.renditions`;

            const updateValue = side === 'angle1' || side === 'angle2'
                ? { url }
                : { sm: url, md: url, lg: url, w: 400, h: 560, holder: null };

            await cards.updateOne(
                { id: best.card.id },
                {
                    $set: {
                        [updateField]: updateValue,
                        'images.displayMode': 'card',
                        updatedAt: new Date().toISOString()
                    }
                }
            );

            console.log(`  ✓ Uploaded and linked to ${best.card.id}`);
            results.uploaded.push({ file: filename, card: best.card, side, url });
        }

    } catch (err) {
        console.log(`  ❌ Error: ${err.message}`);
        results.errors.push({ file: filename, error: err.message });
    }
}

/**
 * Process images in batches
 */
async function processBatch(images, cards, results) {
    for (let i = 0; i < images.length; i += MAX_CONCURRENT) {
        const batch = images.slice(i, i + MAX_CONCURRENT);
        await Promise.all(batch.map(img => processImage(img, cards, results)));
    }
}

async function main() {
    console.log('='.repeat(60));
    console.log('Bulk Card Image Matching');
    console.log('='.repeat(60));
    console.log(`Image folder: ${imageFolder}`);
    console.log(`Mode: ${dryRun ? 'DRY RUN (no uploads)' : 'LIVE (will upload)'}`);
    if (ownerFilter) console.log(`Owner filter: ${ownerFilter}`);
    console.log('');

    // Connect to MongoDB
    const client = new MongoClient(MONGODB_URI);
    await client.connect();
    console.log('Connected to MongoDB');

    const cards = client.db('phillysports').collection('cards');
    const cardCount = await cards.countDocuments(ownerFilter ? { ownerUsername: ownerFilter } : {});
    console.log(`Found ${cardCount} cards to match against`);

    // Find images
    const files = await fs.readdir(imageFolder);
    const images = files
        .filter(f => SUPPORTED_EXTENSIONS.includes(path.extname(f).toLowerCase()))
        .map(f => path.join(imageFolder, f));

    console.log(`Found ${images.length} images to process`);
    console.log('');

    if (images.length === 0) {
        console.log('No images found. Exiting.');
        await client.close();
        return;
    }

    // Process images
    const results = {
        matched: [],
        uploaded: [],
        unmatched: [],
        errors: []
    };

    await processBatch(images, cards, results);

    // Summary
    console.log('\n' + '='.repeat(60));
    console.log('SUMMARY');
    console.log('='.repeat(60));

    if (dryRun) {
        console.log(`Matched: ${results.matched.length}`);
    } else {
        console.log(`Uploaded: ${results.uploaded.length}`);
    }
    console.log(`Unmatched: ${results.unmatched.length}`);
    console.log(`Errors: ${results.errors.length}`);

    if (results.unmatched.length > 0) {
        console.log('\nUnmatched images:');
        for (const u of results.unmatched) {
            console.log(`  - ${u.file}: ${u.analysis.player || 'Unknown'} ${u.analysis.year || ''}`);
        }
    }

    if (results.errors.length > 0) {
        console.log('\nErrors:');
        for (const e of results.errors) {
            console.log(`  - ${e.file}: ${e.error}`);
        }
    }

    await client.close();
}

main().catch(err => {
    console.error('Fatal error:', err);
    process.exit(1);
});
