#!/usr/bin/env node

/**
 * Repair Missing Back Images
 *
 * This script fixes cards that have front images but no back images.
 * It assumes photos were taken in sequence: front, then back.
 * So if IMG_3657.JPG is the front, IMG_3658.JPG is the back.
 *
 * Usage: node scripts/repair-missing-backs.js <folder> [--live]
 */

import { MongoClient, ObjectId } from 'mongodb';
import Anthropic from '@anthropic-ai/sdk';
import { put } from '@vercel/blob';
import sharp from 'sharp';
import fs from 'fs';
import path from 'path';

const MONGODB_URI = process.env.MONGODB_URI;
const BLOB_TOKEN = process.env.BLOB_READ_WRITE_TOKEN;
const OWNER = 'murray44';

if (!MONGODB_URI) {
  console.error('ERROR: MONGODB_URI environment variable required');
  process.exit(1);
}

const client = new Anthropic();

// Generate short ID for card folders
function generateShortId() {
  const chars = 'abcdefghijklmnopqrstuvwxyz0123456789';
  let id = '';
  for (let i = 0; i < 4; i++) {
    id += chars[Math.floor(Math.random() * chars.length)];
  }
  const date = new Date().toISOString().slice(0, 10).replace(/-/g, '');
  return `${date}-${id}`;
}

// Extract image number from filename like IMG_3657.JPG -> 3657
function getImageNumber(filename) {
  const match = filename.match(/IMG_(\d+)\./i);
  return match ? parseInt(match[1]) : null;
}

// Process and upload back image renditions
async function processAndUploadBack(imagePath, cardId) {
  const imageBuffer = fs.readFileSync(imagePath);
  const shortId = cardId;

  const sizes = {
    sm: 400,
    md: 800,
    lg: 1600
  };

  const renditions = {};
  let originalWidth, originalHeight;

  for (const [size, maxDim] of Object.entries(sizes)) {
    const processed = await sharp(imageBuffer)
      .rotate() // Auto-rotate based on EXIF
      .resize(maxDim, maxDim, { fit: 'inside', withoutEnlargement: true })
      .webp({ quality: 85 })
      .toBuffer();

    const metadata = await sharp(processed).metadata();
    if (size === 'lg') {
      originalWidth = metadata.width;
      originalHeight = metadata.height;
    }

    const blobPath = `cards/${shortId}/back-${size}-${Date.now().toString(16)}.webp`;
    const blob = await put(blobPath, processed, {
      access: 'public',
      token: BLOB_TOKEN
    });

    renditions[size] = blob.url;
  }

  renditions.w = originalWidth;
  renditions.h = originalHeight;

  return {
    renditions,
    bytes: imageBuffer.length
  };
}

async function main() {
  const folder = process.argv[2];
  const isLive = process.argv.includes('--live');

  if (!folder) {
    console.error('Usage: node scripts/repair-missing-backs.js <folder> [--live]');
    process.exit(1);
  }

  console.log('============================================================');
  console.log('Repair Missing Back Images');
  console.log('============================================================');
  console.log(`Image folder: ${folder}`);
  console.log(`Mode: ${isLive ? 'LIVE (will upload)' : 'DRY RUN'}`);
  console.log('');

  const mongoClient = new MongoClient(MONGODB_URI);
  await mongoClient.connect();
  console.log('Connected to MongoDB');

  const db = mongoClient.db('phillysports');
  const cards = db.collection('cards');

  // Find cards with front but no back
  const frontOnlyCards = await cards.find({
    ownerUsername: OWNER,
    'images.front.renditions.md': { $exists: true },
    'images.back.renditions.md': { $exists: false }
  }).toArray();

  console.log(`Found ${frontOnlyCards.length} cards with front only (missing back)`);
  console.log('');

  let repaired = 0;
  let notFound = 0;
  let errors = 0;

  // Get all image files in folder
  const imageFiles = fs.readdirSync(folder)
    .filter(f => /\.(jpg|jpeg|png)$/i.test(f))
    .sort((a, b) => {
      const numA = getImageNumber(a);
      const numB = getImageNumber(b);
      return numA - numB;
    });

  console.log(`Found ${imageFiles.length} images in folder`);
  console.log('');

  // Process images in pairs (front, back)
  // front = even index (0, 2, 4...), back = odd index (1, 3, 5...)
  for (let i = 0; i < imageFiles.length - 1; i += 2) {
    const frontFile = imageFiles[i];
    const backFile = imageFiles[i + 1];

    const frontPath = path.join(folder, frontFile);
    const backPath = path.join(folder, backFile);

    if (!fs.existsSync(frontPath) || !fs.existsSync(backPath)) continue;

    console.log(`\nAnalyzing pair: ${frontFile} (front) + ${backFile} (back)`);

    // Read the FRONT image and try to identify the card
    const frontBuffer = fs.readFileSync(frontPath);
    const frontBase64 = frontBuffer.toString('base64');

    try {
      const response = await client.messages.create({
        model: 'claude-haiku-5-5',
        max_tokens: 500,
        messages: [{
          role: 'user',
          content: [
            {
              type: 'image',
              source: {
                type: 'base64',
                media_type: 'image/jpeg',
                data: frontBase64
              }
            },
            {
              type: 'text',
              text: `This is the FRONT of a trading card. Identify:
- Player name
- Year (estimate from design/uniform if not visible)
- Card set/brand
- Card number (if visible)

Return ONLY valid JSON (no markdown):
{"player":"...","year":YYYY,"set":"...","cardNumber":"..."}`
            }
          ]
        }]
      });

      // Find the text block in the response
      const textBlock = response.content.find(c => c.type === 'text');
      if (!textBlock || !textBlock.text) {
        console.log(`  ⚠ No text response for ${frontFile}`);
        continue;
      }
      const text = textBlock.text.trim();
      let cardInfo;
      try {
        // Try to extract JSON
        const jsonMatch = text.match(/\{[\s\S]*\}/);
        if (jsonMatch) {
          cardInfo = JSON.parse(jsonMatch[0]);
        } else {
          console.log(`  ⚠ Could not parse response for ${frontFile}`);
          continue;
        }
      } catch (e) {
        console.log(`  ⚠ JSON parse error for ${frontFile}`);
        continue;
      }

      console.log(`  Detected: ${cardInfo.player} ${cardInfo.year} ${cardInfo.set} #${cardInfo.cardNumber || '?'}`);

      // Find matching card in database
      let matchedCard = null;
      let bestScore = 0;

      for (const card of frontOnlyCards) {
        let score = 0;
        const title = card.title.toLowerCase();

        if (cardInfo.player && title.includes(cardInfo.player.toLowerCase())) score += 40;
        if (cardInfo.year && title.includes(cardInfo.year.toString())) score += 20;
        if (cardInfo.set && title.toLowerCase().includes(cardInfo.set.toLowerCase())) score += 20;
        if (cardInfo.cardNumber && title.includes(`#${cardInfo.cardNumber}`)) score += 30;

        if (score > bestScore) {
          bestScore = score;
          matchedCard = card;
        }
      }

      if (matchedCard && bestScore >= 50) {
        console.log(`  ✓ Matched: ${matchedCard.title} (score: ${bestScore})`);

        // Check if this card already has a back
        if (matchedCard.images?.back?.renditions?.md) {
          console.log(`  ⚠ Card already has back image, skipping`);
          continue;
        }

        if (isLive) {
          // Upload the back image
          const shortId = matchedCard.shortId || generateShortId();
          const backResult = await processAndUploadBack(backPath, shortId);

          await cards.updateOne(
            { _id: matchedCard._id },
            {
              $set: {
                'images.back': {
                  renditions: backResult.renditions,
                  bytes: backResult.bytes,
                  uploadedAt: new Date()
                },
                shortId: shortId
              }
            }
          );

          console.log(`  ✓ Uploaded back image for ${matchedCard.title}`);
          repaired++;

          // Remove from frontOnlyCards so we don't match it again
          const idx = frontOnlyCards.findIndex(c => c._id.equals(matchedCard._id));
          if (idx >= 0) frontOnlyCards.splice(idx, 1);
        } else {
          console.log(`  [DRY RUN] Would upload back for ${matchedCard.title}`);
          repaired++;
        }
      } else {
        console.log(`  ⚠ No confident match found (best score: ${bestScore})`);
        notFound++;
      }
    } catch (e) {
      console.log(`  ❌ Error: ${e.message}`);
      errors++;
    }
  }

  console.log('\n============================================================');
  console.log('SUMMARY');
  console.log('============================================================');
  console.log(`Repaired: ${repaired}`);
  console.log(`Not matched: ${notFound}`);
  console.log(`Errors: ${errors}`);

  await mongoClient.close();
}

main().catch(console.error);
