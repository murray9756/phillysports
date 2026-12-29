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
import sharp from 'sharp';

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
 */
async function detectCardBoundaries(imagePath) {
    const imageData = await fs.readFile(imagePath);

    // Auto-rotate based on EXIF, then get dimensions
    const rotatedBuffer = await sharp(imageData).rotate().jpeg({ quality: 85 }).toBuffer();
    const metadata = await sharp(rotatedBuffer).metadata();
    const { width, height } = metadata;

    const base64 = rotatedBuffer.toString('base64');

    const response = await anthropic.messages.create({
        model: 'claude-sonnet-5-5',
        max_tokens: 300,
        messages: [{
            role: 'user',
            content: [
                {
                    type: 'image',
                    source: {
                        type: 'base64',
                        media_type: 'image/jpeg',
                        data: base64
                    }
                },
                {
                    type: 'text',
                    text: `Image is ${width}x${height} pixels. Find the card/slab holder edges. Return ONLY JSON, no explanation: {"left":X,"top":Y,"right":X,"bottom":Y}`
                }
            ]
        }]
    });

    const textBlock = response.content.find(c => c.type === 'text');
    if (!textBlock || !textBlock.text) {
        return null;
    }
    const jsonMatch = textBlock.text.match(/\{[^}]+\}/);
    if (!jsonMatch) {
        return null;
    }
    try {
        const bounds = JSON.parse(jsonMatch[0]);
        // Validate bounds
        if (bounds.left >= 0 && bounds.top >= 0 &&
            bounds.right > bounds.left && bounds.bottom > bounds.top &&
            bounds.right <= width && bounds.bottom <= height) {
            return { ...bounds, imageWidth: width, imageHeight: height };
        }
    } catch (e) {
        console.log(`    Warning: Could not parse crop bounds`);
    }
    return null;
}

/**
 * Process an image: crop to card, add background padding, create renditions
 */
async function processCardImage(imagePath, bounds) {
    let image = sharp(await fs.readFile(imagePath));

    // Auto-rotate based on EXIF orientation
    image = image.rotate();
    let buffer = await image.toBuffer();
    let meta = await sharp(buffer).metadata();

    // Crop to bounds if provided
    if (bounds && bounds.left !== undefined) {
        const cropWidth = bounds.right - bounds.left;
        const cropHeight = bounds.bottom - bounds.top;

        // Validate crop dimensions
        if (cropWidth > 50 && cropHeight > 50 &&
            bounds.left >= 0 && bounds.top >= 0 &&
            bounds.right <= meta.width && bounds.bottom <= meta.height) {

            buffer = await sharp(buffer).extract({
                left: Math.round(bounds.left),
                top: Math.round(bounds.top),
                width: Math.round(cropWidth),
                height: Math.round(cropHeight)
            }).toBuffer();
            meta = await sharp(buffer).metadata();
        }
    }

    const { width, height } = meta;

    // Add background padding (8% on each side)
    const paddingPercent = 0.08;
    const padX = Math.round(width * paddingPercent);
    const padY = Math.round(height * paddingPercent);

    image = sharp(buffer).extend({
        top: padY,
        bottom: padY,
        left: padX,
        right: padX,
        background: BACKGROUND_COLOR
    });

    // Create renditions
    const renditions = {};
    const finalBuffer = await image.toBuffer();
    const finalMeta = await sharp(finalBuffer).metadata();
    const longestSide = Math.max(finalMeta.width, finalMeta.height);

    for (const [size, maxDim] of Object.entries(RENDITION_SIZES)) {
        if (longestSide <= maxDim) {
            renditions[size] = await sharp(finalBuffer).webp({ quality: WEBP_QUALITY }).toBuffer();
        } else {
            renditions[size] = await sharp(finalBuffer)
                .resize({ width: maxDim, height: maxDim, fit: 'inside' })
                .webp({ quality: WEBP_QUALITY })
                .toBuffer();
        }
    }

    // Get final dimensions from md size
    const mdMeta = await sharp(renditions.md).metadata();

    return {
        renditions,
        width: mdMeta.width,
        height: mdMeta.height
    };
}

/**
 * Upload processed image renditions to Vercel Blob
 */
async function uploadRenditions(cardId, side, processedImage) {
    const urls = {};

    for (const [size, buffer] of Object.entries(processedImage.renditions)) {
        const filename = `cards/${cardId}/${side}-${size}.webp`;
        const blob = await put(filename, buffer, {
            access: 'public',
            contentType: 'image/webp',
            addRandomSuffix: false,
            allowOverwrite: true,
            token: BLOB_READ_WRITE_TOKEN
        });
        urls[size] = blob.url;
    }

    return {
        sm: urls.sm,
        md: urls.md,
        lg: urls.lg,
        w: processedImage.width,
        h: processedImage.height,
        holder: null
    };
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

        if (dryRun) {
            console.log(`  [DRY RUN] Would upload as ${side} image`);
            results.matched.push({ file: filename, card: best.card, side, score: best.score });
        } else {
            // Detect card boundaries for cropping
            console.log(`  Detecting card edges...`);
            const bounds = await detectCardBoundaries(imagePath);
            if (bounds) {
                console.log(`    Crop: ${bounds.left},${bounds.top} to ${bounds.right},${bounds.bottom}`);
            } else {
                console.log(`    No bounds detected, using full image`);
            }

            // Process image: crop, add background padding, create renditions
            console.log(`  Processing image...`);
            const processedImage = await processCardImage(imagePath, bounds);

            // Upload renditions
            console.log(`  Uploading ${side} renditions...`);
            const renditions = await uploadRenditions(best.card.id, side, processedImage);

            // Build the images object - handle case where images is null
            const currentImages = best.card.images || {};

            let newImages;
            if (side === 'angle1' || side === 'angle2') {
                newImages = {
                    ...currentImages,
                    [side]: { url: renditions.md },
                    displayMode: 'card'
                };
            } else {
                // front or back
                newImages = {
                    ...currentImages,
                    [side]: {
                        ...(currentImages[side] || {}),
                        renditions
                    },
                    displayMode: 'card'
                };
            }

            await cards.updateOne(
                { id: best.card.id },
                {
                    $set: {
                        images: newImages,
                        updatedAt: new Date().toISOString()
                    }
                }
            );

            console.log(`  ✓ Uploaded and linked to ${best.card.id}`);
            console.log(`    Renditions: sm=${renditions.w}px, md=${renditions.w}px, lg=${renditions.w}px`);
            results.uploaded.push({ file: filename, card: best.card, side, renditions });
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
