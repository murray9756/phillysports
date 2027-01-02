/**
 * Identifies rookie cards using pattern matching and updates item files.
 * Run with: node scripts/identify-rookies.js
 *
 * Uses text patterns to identify rookie cards:
 * - "RC" suffix or standalone
 * - "Rookie" in title or set
 * - Known rookie card sets
 */

import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ITEMS_DIR = path.join(__dirname, '..', 'cards', 'data', 'items');

// Patterns that indicate a rookie card
const ROOKIE_PATTERNS = [
    /\bRC\b/i,                          // "RC" as standalone word
    /\bRookie\b/i,                      // "Rookie" anywhere
    /\bRookies\b/i,                     // "Rookies" anywhere
    /\b1st\s*Bowman\b/i,               // "1st Bowman" (first Bowman card)
    /\bBowman\s*Chrome\s*Prospect/i,   // Bowman Chrome Prospects
    /\bTopps\s*Traded\b/i,             // Topps Traded (often rookies)
    /\bTopps\s*Update\b/i,             // Topps Update (often rookies)
    /\bDraft\s*Pick/i,                 // Draft Picks are rookies
    /\bProspect\b/i,                   // Prospect cards (minor league rookies)
    /\bFuture\s*Stars?\b/i,            // Future Stars
    /\bRated\s*Rookie/i,               // Donruss Rated Rookies
    /\bScore\s*Rookie/i,               // Score Rookies
];

// Sets that are primarily rookie sets
const ROOKIE_SETS = [
    'bowman draft',
    'bowman chrome draft',
    'bowman prospects',
    'topps traded',
    'topps update',
    'topps chrome update',
    'donruss rated rookie',
    'fleer ultra rookie',
    'score rookie',
    'panini prizm draft',
    'panini contenders draft',
];

function isRookieCard(item) {
    const title = (item.title || '').toLowerCase();
    const set = (item.attributes?.set || '').toLowerCase();
    const subset = (item.attributes?.subset || '').toLowerCase();
    const fullText = `${title} ${set} ${subset}`;

    // Check patterns
    for (const pattern of ROOKIE_PATTERNS) {
        if (pattern.test(fullText)) {
            return { isRookie: true, reason: `Matches pattern: ${pattern}` };
        }
    }

    // Check known rookie sets
    for (const rookieSet of ROOKIE_SETS) {
        if (set.includes(rookieSet) || subset.includes(rookieSet)) {
            return { isRookie: true, reason: `Known rookie set: ${rookieSet}` };
        }
    }

    return { isRookie: false };
}

function main() {
    console.log('Reading item files...');
    const files = fs.readdirSync(ITEMS_DIR).filter(f => f.endsWith('.json'));
    console.log(`Found ${files.length} item files\n`);

    let rookieCount = 0;
    let alreadyRookieCount = 0;
    let processed = 0;

    for (const file of files) {
        try {
            const filePath = path.join(ITEMS_DIR, file);
            const content = fs.readFileSync(filePath, 'utf8');
            const item = JSON.parse(content);

            // Skip if already marked as rookie
            if (item.attributes?.rookie === true) {
                alreadyRookieCount++;
                continue;
            }

            const result = isRookieCard(item);

            if (result.isRookie) {
                // Update the item
                item.attributes = item.attributes || {};
                item.attributes.rookie = true;

                // Write back
                fs.writeFileSync(filePath, JSON.stringify(item));

                rookieCount++;
                const playerName = item.attributes?.players?.[0]?.name || 'Unknown';
                console.log(`✓ ROOKIE: ${playerName} (${item.attributes?.year}) - ${result.reason}`);
            }

            processed++;
        } catch (e) {
            console.error(`Error processing ${file}:`, e.message);
        }
    }

    console.log(`\n=== COMPLETE ===`);
    console.log(`Total processed: ${processed}`);
    console.log(`Already marked as rookie: ${alreadyRookieCount}`);
    console.log(`New rookies identified: ${rookieCount}`);
    console.log(`Total rookies: ${alreadyRookieCount + rookieCount}`);
    console.log(`\nRun 'node scripts/rebuild-collection.js' to update collection.json`);
}

main();
