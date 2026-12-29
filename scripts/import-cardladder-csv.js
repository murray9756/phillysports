/**
 * Imports Card Ladder CSV export into the card collection.
 * Run with: node scripts/import-cardladder-csv.js <csv-file-path>
 *
 * Requires: MONGODB_URI environment variable
 */

import { MongoClient } from 'mongodb';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { parse } from 'csv-parse/sync';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

// Configuration
const USERNAME = 'murray44';
const CARDS_DIR = path.join(__dirname, '..', 'cards', 'data', 'items');
const COLLECTION_FILE = path.join(__dirname, '..', 'cards', 'data', 'collection.json');

// Generate a short random ID
function generateId() {
    const date = new Date().toISOString().slice(0, 10).replace(/-/g, '');
    const chars = 'abcdefghijklmnopqrstuvwxyz0123456789';
    let suffix = '';
    for (let i = 0; i < 4; i++) {
        suffix += chars[Math.floor(Math.random() * chars.length)];
    }
    return `${date}-${suffix}`;
}

// Parse grading info from Condition field
function parseGrading(condition) {
    if (!condition || condition === '' || condition.toLowerCase().includes('raw')) {
        return { graded: false, company: null, grade: null, gradeLabel: null };
    }

    // Parse PSA grades like "PSA 10", "PSA 9", etc.
    const psaMatch = condition.match(/PSA\s*(\d+\.?\d*)/i);
    if (psaMatch) {
        const grade = parseFloat(psaMatch[1]);
        return { graded: true, company: 'PSA', grade, gradeLabel: `PSA ${grade}` };
    }

    // Parse BGS grades
    const bgsMatch = condition.match(/BGS\s*(\d+\.?\d*)/i);
    if (bgsMatch) {
        const grade = parseFloat(bgsMatch[1]);
        return { graded: true, company: 'BGS', grade, gradeLabel: `BGS ${grade}` };
    }

    // Parse SGC grades
    const sgcMatch = condition.match(/SGC\s*(\d+\.?\d*)/i);
    if (sgcMatch) {
        const grade = parseFloat(sgcMatch[1]);
        return { graded: true, company: 'SGC', grade, gradeLabel: `SGC ${grade}` };
    }

    // Parse CGC grades
    const cgcMatch = condition.match(/CGC\s*(\d+\.?\d*)/i);
    if (cgcMatch) {
        const grade = parseFloat(cgcMatch[1]);
        return { graded: true, company: 'CGC', grade, gradeLabel: `CGC ${grade}` };
    }

    return { graded: false, company: null, grade: null, gradeLabel: null };
}

// Map Category to sport
function mapSport(category) {
    if (!category) return 'other';
    const cat = category.toLowerCase();
    if (cat === 'baseball') return 'baseball';
    if (cat === 'basketball') return 'basketball';
    if (cat === 'football') return 'football';
    if (cat === 'hockey') return 'hockey';
    if (cat === 'soccer') return 'soccer';
    if (cat === 'golf') return 'golf';
    if (cat === 'racing') return 'racing';
    if (cat === 'pokemon') return 'tcg';
    if (cat === 'popculture') return 'other';
    if (cat === 'starwars') return 'other';
    return 'other';
}

// Map sport to league
function mapLeague(sport) {
    switch (sport) {
        case 'baseball': return 'MLB';
        case 'basketball': return 'NBA';
        case 'football': return 'NFL';
        case 'hockey': return 'NHL';
        case 'soccer': return 'MLS';
        case 'golf': return 'PGA';
        default: return null;
    }
}

// Clean up set name from messy Card Ladder data
function cleanSetName(rawSet, year) {
    if (!rawSet) return 'Unknown';
    // Remove common noise patterns
    let set = rawSet
        .replace(/\s*\*.*?\*\s*/g, '') // Remove *stuff*
        .replace(/\s*#\s*\d+\s*/g, ' ') // Remove # numbers
        .replace(/\s+/g, ' ')           // Normalize whitespace
        .trim();

    // If set is very long, try to extract just the main set name
    if (set.length > 50) {
        // Often the first few words are the actual set name
        const words = set.split(' ').slice(0, 4).join(' ');
        if (words.length > 10) set = words;
    }

    return set || 'Unknown';
}

// Create a card object from CSV row
function createCard(row, userId, username, displayName, index) {
    const id = generateId();
    const grading = parseGrading(row['Condition']);
    const sport = mapSport(row['Category']);
    const league = mapLeague(sport);
    const year = parseInt(row['Year']) || null;
    const currentValue = parseFloat(row['Current Value']) || 0;
    const investment = parseFloat(row['Investment']) || 0;
    const certNumber = row['Graded Cert #'] || null;
    const population = row['Population'] ? parseInt(row['Population']) : null;

    // Build title
    let title = row['Card'] || `${year || ''} ${row['Set'] || ''} ${row['Subject'] || ''}`.trim();
    if (!title) title = 'Unknown Card';

    const card = {
        schemaVersion: 1,
        id,
        type: 'sports-card',
        title,
        subtitle: '',
        tags: [],
        publicNotes: row['Notes'] || '',
        attributes: {
            sport,
            league,
            year,
            copyrightYear: year,
            season: year ? String(year - 1) : null,
            manufacturer: null,
            set: cleanSetName(row['Set'], year),
            subset: row['Variation'] || null,
            cardNumber: row['Number'] || null,
            players: row['Subject'] ? [{
                name: row['Subject'],
                team: null,
                role: 'player'
            }] : [],
            parallel: null,
            variant: row['Variation'] || null,
            rookie: false,
            autograph: { present: false, type: null },
            relic: { present: false, type: null },
            serial: { numbered: false, number: null, of: null },
            insert: false,
            shortPrint: null,
            holder: grading.graded ? 'slab' : 'toploader',
            grading: {
                graded: grading.graded,
                company: grading.company,
                grade: grading.grade,
                gradeLabel: grading.gradeLabel,
                qualifier: null,
                subgrades: null,
                certNumber: certNumber,
                autoGrade: null,
                verifyUrl: certNumber && grading.company === 'PSA'
                    ? `https://www.psacard.com/cert/${certNumber}`
                    : null
            },
            condition: grading.graded ? null : {
                estimate: 'Unknown',
                range: null,
                note: 'Imported from Card Ladder - no condition details'
            }
        },
        images: null,
        added: new Date().toISOString().slice(0, 10),
        updatedAt: new Date().toISOString(),
        valuation: currentValue > 0 ? {
            current: {
                low: Math.round(currentValue * 0.9 * 100) / 100,
                mid: currentValue,
                high: Math.round(currentValue * 1.1 * 100) / 100,
                currency: 'USD',
                asOf: new Date().toISOString().slice(0, 10),
                confidence: 0.5,
                comps: [],
                basis: grading.graded ? grading.gradeLabel : 'raw',
                method: 'Card Ladder import',
                sources: [{
                    source: 'cardladder-import',
                    label: 'Card Ladder CSV Import',
                    value: currentValue,
                    low: Math.round(currentValue * 0.9 * 100) / 100,
                    high: Math.round(currentValue * 1.1 * 100) / 100,
                    count: null,
                    kind: 'guide',
                    currency: 'USD',
                    asOf: new Date().toISOString().slice(0, 10),
                    status: 'ok'
                }]
            },
            history: [{
                low: Math.round(currentValue * 0.9 * 100) / 100,
                mid: currentValue,
                high: Math.round(currentValue * 1.1 * 100) / 100,
                currency: 'USD',
                asOf: new Date().toISOString().slice(0, 10)
            }]
        } : null,
        acquisition: {
            date: row['Date Purchased'] || null,
            cost: investment,
            currency: 'USD',
            source: 'Card Ladder Import'
        },
        ownerId: userId,
        ownerUsername: username,
        ownerDisplayName: displayName
    };

    return card;
}

// Create collection item for index
function createCollectionItem(card) {
    const grading = card.attributes.grading;
    return {
        id: card.id,
        type: card.type,
        t: card.title,
        st: card.subtitle,
        sport: card.attributes.sport,
        year: card.attributes.year,
        set: card.attributes.set,
        num: card.attributes.cardNumber,
        pl: card.attributes.players.map(p => p.name),
        team: card.attributes.players[0]?.team || null,
        gr: grading.graded ? grading.grade : null,
        gs: grading.graded ? 'graded' : 'not-graded',
        pop: 'unknown',
        tr: 'unknown',
        f: [],
        v: card.valuation?.current?.mid || null,
        vl: card.valuation?.current?.low || null,
        vh: card.valuation?.current?.high || null,
        cur: 'USD',
        img: null,
        w: null,
        h: null,
        added: card.added,
        q: `${card.attributes.year || ''} ${card.attributes.set || ''} ${card.attributes.cardNumber || ''} ${card.attributes.players.map(p => p.name).join(' ')}`.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim(),
        ownerId: card.ownerId,
        ownerUsername: card.ownerUsername
    };
}

async function main() {
    const csvPath = process.argv[2];
    if (!csvPath) {
        console.error('Usage: node scripts/import-cardladder-csv.js <csv-file-path>');
        process.exit(1);
    }

    const uri = process.env.MONGODB_URI;
    if (!uri) {
        console.error('ERROR: MONGODB_URI environment variable required');
        process.exit(1);
    }

    // Read CSV
    console.log(`Reading CSV from ${csvPath}...`);
    const csvContent = fs.readFileSync(csvPath, 'utf8');
    const records = parse(csvContent, {
        columns: true,
        skip_empty_lines: true,
        trim: true
    });
    console.log(`Found ${records.length} rows in CSV`);

    // Connect to MongoDB to get user info
    const client = new MongoClient(uri);
    try {
        await client.connect();
        console.log('Connected to MongoDB');

        const db = client.db();
        const users = db.collection('users');

        // Find user
        const user = await users.findOne({ username: USERNAME.toLowerCase() });
        if (!user) {
            console.error(`User "${USERNAME}" not found in database`);
            process.exit(1);
        }

        const userId = user._id.toString();
        const displayName = user.displayName || USERNAME;
        console.log(`Found user "${USERNAME}" with ID: ${userId}`);

        // Ensure cards directory exists
        if (!fs.existsSync(CARDS_DIR)) {
            fs.mkdirSync(CARDS_DIR, { recursive: true });
        }

        // Get cards collection
        const cardsCollection = db.collection('cards');

        // Process CSV rows - write directly to MongoDB
        let imported = 0;
        let skipped = 0;
        let updated = 0;

        for (let i = 0; i < records.length; i++) {
            const row = records[i];
            const quantity = parseInt(row['Quantity']) || 1;

            // Create cards for each quantity
            for (let q = 0; q < quantity; q++) {
                const card = createCard(row, userId, USERNAME, displayName, imported + skipped);

                // Check for duplicate - by cert number (if graded) or by title+year+cardNumber
                const certNumber = card.attributes.grading?.certNumber;
                let existing = null;
                if (certNumber) {
                    existing = await cardsCollection.findOne({
                        ownerUsername: USERNAME,
                        'attributes.grading.certNumber': certNumber
                    });
                } else {
                    // For raw cards, check by title or key attributes
                    existing = await cardsCollection.findOne({
                        ownerUsername: USERNAME,
                        title: card.title
                    });
                    // Also check by year+set+cardNumber+player if title doesn't match
                    if (!existing && card.attributes.year && card.attributes.cardNumber) {
                        existing = await cardsCollection.findOne({
                            ownerUsername: USERNAME,
                            'attributes.year': card.attributes.year,
                            'attributes.set': card.attributes.set,
                            'attributes.cardNumber': card.attributes.cardNumber,
                            'attributes.player': card.attributes.player
                        });
                    }
                }

                if (existing) {
                    // Update value if changed
                    if (card.valuation?.current?.mid !== existing.valuation?.current?.mid) {
                        await cardsCollection.updateOne(
                            { _id: existing._id },
                            { $set: {
                                valuation: card.valuation,
                                updatedAt: new Date().toISOString()
                            }}
                        );
                        updated++;
                        console.log(`  Updated value: ${card.title}`);
                    } else {
                        skipped++;
                    }
                } else {
                    // Insert new card to MongoDB
                    await cardsCollection.insertOne(card);
                    imported++;

                    if (imported % 50 === 0) {
                        console.log(`  Imported ${imported} cards...`);
                    }
                }
            }
        }

        console.log('\n✓ Import complete!');
        console.log(`  New cards imported: ${imported}`);
        console.log(`  Existing cards updated: ${updated}`);
        console.log(`  Duplicates skipped: ${skipped}`);
        console.log(`  Owner: ${USERNAME} (${userId})`);

    } catch (error) {
        console.error('Error:', error);
        process.exit(1);
    } finally {
        await client.close();
    }
}

main();
