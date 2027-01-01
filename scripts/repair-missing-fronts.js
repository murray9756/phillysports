#!/usr/bin/env node

/**
 * Repair Missing Front Images
 *
 * This script fixes cards that have back images but no front images.
 * It assumes photos were taken in sequence: front, then back.
 * So if IMG_3658.JPG is the back, IMG_3657.JPG is the front.
 *
 * Usage: node scripts/repair-missing-fronts.js <folder> [--live]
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

// Find the previous image file (front) given a back image number
function findPreviousImage(folder, backNumber) {
  const frontNumber = backNumber - 1;
  const files = fs.readdirSync(folder);

  for (const file of files) {
    const num = getImageNumber(file);
    if (num === frontNumber) {
      return path.join(folder, file);
    }
  }
  return null;
}

// Process and upload image renditions
async function processAndUploadFront(imagePath, cardId) {
  const imageBuffer = fs.readFileSync(imagePath);
  const shortId = cardId; // Use existing card ID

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

    const blobPath = `cards/${shortId}/front-${size}-${Date.now().toString(16)}.webp`;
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
    console.error('Usage: node scripts/repair-missing-fronts.js <folder> [--live]');
    process.exit(1);
  }

  console.log('============================================================');
  console.log('Repair Missing Front Images');
  console.log('============================================================');
  console.log(`Image folder: ${folder}`);
  console.log(`Mode: ${isLive ? 'LIVE (will upload)' : 'DRY RUN'}`);
  console.log('');

  const mongoClient = new MongoClient(MONGODB_URI);
  await mongoClient.connect();
  console.log('Connected to MongoDB');

  const db = mongoClient.db('phillysports');
  const cards = db.collection('cards');

  // Find cards with back but no front
  const backOnlyCards = await cards.find({
    ownerUsername: OWNER,
    'images.back.renditions.md': { $exists: true },
    'images.front.renditions.md': { $exists: false }
  }).toArray();

  console.log(`Found ${backOnlyCards.length} cards with back only (missing front)`);
  console.log('');

  let repaired = 0;
  let notFound = 0;
  let errors = 0;

  // Build a map of card titles to cards for matching
  const allCards = await cards.find({ ownerUsername: OWNER }).toArray();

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

  // For each card missing a front, we need to find which image was its back
  // We'll try to match by analyzing consecutive pairs

  // Process images in pairs (front, back)
  for (let i = 0; i < imageFiles.length - 1; i += 2) {
    const frontFile = imageFiles[i];
    const backFile = imageFiles[i + 1];

    const frontPath = path.join(folder, frontFile);
    const backPath = path.join(folder, backFile);

    if (!fs.existsSync(frontPath) || !fs.existsSync(backPath)) continue;

    console.log(`\nAnalyzing pair: ${frontFile} (front) + ${backFile} (back)`);

    // Read the back image and try to identify the card
    const backBuffer = fs.readFileSync(backPath);
    const backBase64 = backBuffer.toString('base64');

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
                data: backBase64
              }
            },
            {
              type: 'text',
              text: `This is the BACK of a trading card. Identify:
- Player name
- Year
- Card set/brand
- Card number (look for # followed by numbers)

Return ONLY valid JSON (no markdown):
{"player":"...","year":YYYY,"set":"...","cardNumber":"..."}`
            }
          ]
        }]
      });

      // Find the text block in the response
      const textBlock = response.content.find(c => c.type === 'text');
      if (!textBlock || !textBlock.text) {
        console.log(`  ⚠ No text response for ${backFile}`);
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
          console.log(`  ⚠ Could not parse response for ${backFile}`);
          continue;
        }
      } catch (e) {
        console.log(`  ⚠ JSON parse error for ${backFile}`);
        continue;
      }

      console.log(`  Detected: ${cardInfo.player} ${cardInfo.year} ${cardInfo.set} #${cardInfo.cardNumber}`);

      // Find matching card in database
      let matchedCard = null;
      let bestScore = 0;

      for (const card of backOnlyCards) {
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

        // Check if this card already has a front
        if (matchedCard.images?.front?.renditions?.md) {
          console.log(`  ⚠ Card already has front image, skipping`);
          continue;
        }

        if (isLive) {
          // Upload the front image
          const shortId = matchedCard.shortId || generateShortId();
          const frontResult = await processAndUploadFront(frontPath, shortId);

          await cards.updateOne(
            { _id: matchedCard._id },
            {
              $set: {
                'images.front': {
                  renditions: frontResult.renditions,
                  bytes: frontResult.bytes,
                  uploadedAt: new Date()
                },
                shortId: shortId
              }
            }
          );

          console.log(`  ✓ Uploaded front image for ${matchedCard.title}`);
          repaired++;

          // Remove from backOnlyCards so we don't match it again
          const idx = backOnlyCards.findIndex(c => c._id.equals(matchedCard._id));
          if (idx >= 0) backOnlyCards.splice(idx, 1);
        } else {
          console.log(`  [DRY RUN] Would upload front for ${matchedCard.title}`);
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
