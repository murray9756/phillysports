import { MongoClient } from 'mongodb';
import { readFileSync } from 'fs';

const MONGODB_URI = 'mongodb+srv://murray9756:Bradyavajaycie1@phillysports.tb7hr07.mongodb.net/phillysports?appName=phillysports';

const client = new MongoClient(MONGODB_URI);
await client.connect();
const db = client.db();
const cards = db.collection('cards');

const murray = await db.collection('users').findOne({ username: 'murray44' });
const jmiller = await db.collection('users').findOne({ username: 'jmiller' });

// Read murray44's CSV - extract full card titles
const csv = readFileSync('/Users/kevincravens/Downloads/Collection - Card Ladder-3.csv', 'utf8');
const lines = csv.split('\n').slice(1).filter(l => l.trim());

// Extract card titles and normalize them for matching
const murrayCardTitles = new Set();
for (const line of lines) {
    const matches = line.match(/("(?:[^"]|"")*"|[^,]+)/g);
    if (matches && matches.length >= 3) {
        // Column 3 is the "Card" field with the full title
        let cardTitle = (matches[2] || '').replace(/"/g, '').trim().toLowerCase();
        // Normalize: remove extra spaces, common variations
        cardTitle = cardTitle.replace(/\s+/g, ' ').replace(/[#]/g, '').trim();
        if (cardTitle) {
            murrayCardTitles.add(cardTitle);
        }
    }
}
console.log('Unique card titles from CSV:', murrayCardTitles.size);

// Get all cards from DB
const allCards = await cards.find({}).toArray();
console.log('Total cards in DB:', allCards.length);

let murrayCount = 0;
let jmillerCount = 0;
const unmatched = [];

for (const card of allCards) {
    // Normalize DB card title for matching
    let dbTitle = (card.title || '').toLowerCase().replace(/\s+/g, ' ').replace(/[#]/g, '').trim();

    // Also try variations
    const players = card.attributes?.players || [];
    const playerName = (players[0]?.name || '').toLowerCase();
    const year = (card.attributes?.year || '').toString();
    const set = (card.attributes?.set || '').toLowerCase();
    const cardNum = (card.attributes?.cardNumber || '').toString();

    // Build alternative match strings
    const altTitle1 = `${year} ${set} ${playerName} ${cardNum}`.toLowerCase().replace(/\s+/g, ' ').trim();
    const altTitle2 = `${year} ${set} ${playerName}`.toLowerCase().replace(/\s+/g, ' ').trim();

    let isMurray = false;

    // Try exact title match
    if (murrayCardTitles.has(dbTitle)) {
        isMurray = true;
    }

    // Try partial matches - check if CSV title contains key parts
    if (!isMurray) {
        for (const csvTitle of murrayCardTitles) {
            // Check if the CSV title and DB title share key identifiers
            if (playerName.length > 3 && csvTitle.includes(playerName) && csvTitle.includes(year)) {
                // Also check set or card number for more precision
                if (csvTitle.includes(set) || csvTitle.includes(cardNum)) {
                    isMurray = true;
                    break;
                }
            }
        }
    }

    if (isMurray) {
        await cards.updateOne(
            { _id: card._id },
            { $set: { ownerId: murray._id, owner: 'murray44', ownerName: 'Kevin' } }
        );
        murrayCount++;
    } else {
        await cards.updateOne(
            { _id: card._id },
            { $set: { ownerId: jmiller._id, owner: 'jmiller', ownerName: 'Justin Miller' } }
        );
        jmillerCount++;
        if (unmatched.length < 10) {
            unmatched.push(card.title);
        }
    }
}

console.log('\nAssigned to murray44:', murrayCount);
console.log('Assigned to jmiller:', jmillerCount);
console.log('\nSample jmiller cards (not in your CSV):');
unmatched.forEach(t => console.log('  -', t));

await client.close();
