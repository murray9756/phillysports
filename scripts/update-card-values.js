/**
 * Updates existing cards with values from CardLadder CSV.
 * Matches by cert number (graded) or by title.
 *
 * Run with: node scripts/update-card-values.js
 */

import { MongoClient } from 'mongodb';
import fs from 'fs';
import { parse } from 'csv-parse/sync';

const MONGODB_URI = 'mongodb+srv://murray9756:Bradyavajaycie1@phillysports.tb7hr07.mongodb.net/phillysports?appName=phillysports';
const CSV_PATH = '/Users/kevincravens/Downloads/Collection - Card Ladder-3.csv';

async function main() {
    const csvContent = fs.readFileSync(CSV_PATH, 'utf8');
    const records = parse(csvContent, { columns: true, skip_empty_lines: true, trim: true });
    console.log(`Read ${records.length} rows from CSV`);

    const client = new MongoClient(MONGODB_URI);
    await client.connect();
    const cards = client.db().collection('cards');

    // Load all murray44 cards once
    const allCards = await cards.find({ ownerUsername: 'murray44' }).toArray();
    console.log(`Loaded ${allCards.length} cards from DB`);

    // Build lookup maps
    const byCert = new Map();
    const byTitle = new Map();
    for (const card of allCards) {
        const cert = card.attributes?.grading?.certNumber;
        if (cert) byCert.set(cert, card);
        const title = (card.title || '').toLowerCase().replace(/\s+/g, ' ').trim();
        if (title) byTitle.set(title, card);
    }

    let updated = 0, notFound = 0, alreadyValued = 0, noValue = 0;
    const updates = [];

    for (const row of records) {
        const currentValue = parseFloat(row['Current Value']) || 0;
        const investment = parseFloat(row['Investment']) || 0;
        const certNumber = row['Graded Cert #']?.trim() || null;
        const csvTitle = (row['Card'] || '').toLowerCase().replace(/\s+/g, ' ').trim();

        if (currentValue <= 0) {
            noValue++;
            continue;
        }

        // Find matching card
        let card = null;
        if (certNumber) {
            card = byCert.get(certNumber);
        }
        if (!card && csvTitle) {
            card = byTitle.get(csvTitle);
            // Try partial match
            if (!card) {
                for (const [title, c] of byTitle) {
                    if (title.includes(csvTitle) || csvTitle.includes(title)) {
                        card = c;
                        break;
                    }
                }
            }
        }

        if (!card) {
            notFound++;
            continue;
        }

        // Skip if already has valuation
        if (card.valuation?.current?.mid > 0) {
            alreadyValued++;
            continue;
        }

        const now = new Date().toISOString();
        const asOf = now.slice(0, 10);
        const grading = card.attributes?.grading;

        updates.push({
            updateOne: {
                filter: { _id: card._id },
                update: {
                    $set: {
                        valuation: {
                            current: {
                                low: Math.round(currentValue * 0.9 * 100) / 100,
                                mid: currentValue,
                                high: Math.round(currentValue * 1.1 * 100) / 100,
                                currency: 'USD',
                                asOf,
                                confidence: 0.5,
                                basis: grading?.graded ? grading.gradeLabel : 'raw',
                                method: 'Card Ladder import',
                                sources: [{
                                    source: 'cardladder-import',
                                    label: 'Card Ladder CSV Import',
                                    value: currentValue,
                                    kind: 'guide',
                                    currency: 'USD',
                                    asOf
                                }],
                                sales: [],
                                comps: []
                            },
                            history: [{
                                low: Math.round(currentValue * 0.9 * 100) / 100,
                                mid: currentValue,
                                high: Math.round(currentValue * 1.1 * 100) / 100,
                                currency: 'USD',
                                asOf
                            }]
                        },
                        'acquisition.cost': investment,
                        'acquisition.currency': 'USD',
                        'acquisition.source': 'Card Ladder Import',
                        gradingAdvice: { status: 'imported' },
                        updatedAt: now
                    }
                }
            }
        });
        updated++;
    }

    // Bulk write
    if (updates.length > 0) {
        const result = await cards.bulkWrite(updates);
        console.log(`Bulk write: ${result.modifiedCount} modified`);
    }

    console.log('\n✓ Done!');
    console.log(`  Updated: ${updated}`);
    console.log(`  Already valued: ${alreadyValued}`);
    console.log(`  Not found: ${notFound}`);
    console.log(`  No value in CSV: ${noValue}`);

    await client.close();
}

main().catch(err => {
    console.error('Error:', err);
    process.exit(1);
});
