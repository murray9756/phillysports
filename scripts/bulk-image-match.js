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
import sharp from 'sharp';
import { PHOTO_SIDES, photoUrls, storeSide } from '../api/cards/_lib/card-photos.js';
import { removePhotos } from '../api/cards/_lib/photo-store.js';

// Image processing settings
const BACKGROUND_COLOR = { r: 25, g: 25, b: 35, alpha: 1 }; // Dark navy/charcoal - high contrast
const RENDITION_SIZES = {
    sm: 800,  // Small: 800px on longest side (thumbnails)
    md: 2100, // Medium: 2100px on longest side (matches jmiller quality)
    lg: 3000  // Large: 3000px on longest side (full zoom)
};
const WEBP_QUALITY = 95; // High quality to match jmiller's crisp images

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
        model: 'claude-haiku-5-5',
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

    // Parse the JSON response - handle new model format with thinking blocks
    const textBlock = response.content.find(c => c.type === 'text');
    if (!textBlock || !textBlock.text) {
        throw new Error('No text response from AI');
    }
    const text = textBlock.text;
    const jsonMatch = text.match(/\{[\s\S]*\}/);
    if (!jsonMatch) {
        throw new Error('Could not parse AI response as JSON: ' + text.slice(0, 100));
    }
    return JSON.parse(jsonMatch[0]);
}

/**
 * Use Claude Vision to detect card boundaries for cropping
 * Uses percentage-based detection (more reliable than pixel coordinates)
 * Returns bounding box coordinates in pixels
 */
async function detectCardBoundaries(imageBuffer) {
    // Get dimensions after rotation
    const rotated = sharp(imageBuffer).rotate();
    const metadata = await rotated.metadata();
    const { width, height } = metadata;

    // Create a smaller version for AI analysis (faster, cheaper)
    const analysisBuffer = await rotated.resize(800, 800, { fit: 'inside' }).jpeg({ quality: 75 }).toBuffer();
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

        // Validate percentages are reasonable (0-50%)
        const vals = [t.trimLeft, t.trimTop, t.trimRight, t.trimBottom];
        if (vals.some(v => typeof v !== 'number' || v < 0 || v > 50)) return null;

        // Skip if minimal trim needed
        if (vals.every(v => v < 3)) return null;

        // Convert percentages to pixel coordinates
        const padding = 5; // Small padding to avoid cutting card
        const bounds = {
            left: Math.max(0, Math.round(width * t.trimLeft / 100) - padding),
            top: Math.max(0, Math.round(height * t.trimTop / 100) - padding),
            right: Math.min(width, width - Math.round(width * t.trimRight / 100) + padding),
            bottom: Math.min(height, height - Math.round(height * t.trimBottom / 100) + padding)
        };

        // Validate the resulting crop area makes sense
        const cropW = bounds.right - bounds.left;
        const cropH = bounds.bottom - bounds.top;
        if (cropW >= 200 && cropH >= 200 && cropW < width * 0.98 && cropH < height * 0.98) {
            return { ...bounds, imageWidth: width, imageHeight: height };
        }
    } catch (e) {
        // Parse error, return null
    }
    return null;
}

/**
 * Crop and process image with detected boundaries
 */
async function cropAndProcessImage(imageBuffer, bounds) {
    const cropped = await sharp(imageBuffer)
        .rotate() // Auto-rotate first
        .extract({
            left: bounds.left,
            top: bounds.top,
            width: bounds.right - bounds.left,
            height: bounds.bottom - bounds.top
        })
        .toBuffer();
    return cropped;
}

/**
 * Check the photo, detect card boundaries, crop, rotate upright, create high-quality renditions and
 * upload them to Vercel Blob
 */
async function storeCardImage(imagePath, cardId, side, skipCrop = false) {
    const sizes = side.startsWith('angle') ? { lg: RENDITION_SIZES.md } : RENDITION_SIZES;
    let imageBuffer = await fs.readFile(imagePath);

    // Detect and crop to card boundaries (unless skipped)
    if (!skipCrop) {
        try {
            const bounds = await detectCardBoundaries(imageBuffer);
            if (bounds) {
                console.log(`    Cropping to card: ${bounds.right - bounds.left}x${bounds.bottom - bounds.top}px`);
                imageBuffer = await cropAndProcessImage(imageBuffer, bounds);
            } else {
                console.log(`    No crop needed (card fills frame)`);
            }
        } catch (err) {
            console.log(`    Crop detection failed, using full image: ${err.message}`);
        }
    }

    return storeSide(cardId, side, imageBuffer, { maxBytes: 40 * 1024 * 1024, minSide: 1 },
        { sizes, quality: WEBP_QUALITY, sharpen: { sigma: 0.5 } });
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
        if (!PHOTO_SIDES.includes(side)) side = 'front';

        if (dryRun) {
            console.log(`  [DRY RUN] Would upload as ${side} image`);
            results.matched.push({ file: filename, card: best.card, side, score: best.score });
        } else {
            // Process image: clean, rotate and create high-quality renditions (no AI cropping), then upload
            console.log(`  Processing and uploading ${side} renditions...`);
            const stored = await storeCardImage(imagePath, best.card.id, side);

            // Only this side is written: the other photos of the card may be processed at the same moment.
            // A card without photos has images: null, which cannot take a field
            await cards.updateOne({ id: best.card.id, images: null }, { $set: { images: {} } });
            await cards.updateOne(
                { id: best.card.id },
                {
                    $set: {
                        [`images.${side}`]: stored,
                        'images.displayMode': 'card',
                        updatedAt: new Date().toISOString()
                    }
                }
            );

            await removePhotos(photoUrls(best.card.images?.[side]), best.card.id); // the replaced files

            console.log(`  ✓ Uploaded and linked to ${best.card.id}`);
            results.uploaded.push({ file: filename, card: best.card, side, url: photoUrls(stored).pop() });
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
