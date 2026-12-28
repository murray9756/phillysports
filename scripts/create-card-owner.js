/**
 * Creates a user for card ownership and associates all existing cards to them.
 * Run with: node scripts/create-card-owner.js
 *
 * Requires: MONGODB_URI environment variable
 */

import { createRequire } from 'module';
import { MongoClient, ObjectId } from 'mongodb';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const require = createRequire(import.meta.url);
const bcrypt = require('bcryptjs');

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const SALT_ROUNDS = 12;

// Configuration
const NEW_USER = {
    username: 'jmiller',
    email: 'jmiller@phillysports.com',
    password: 'jmiller',
    displayName: 'Justin Miller',
    favoriteTeam: 'phillies'
};

const CARDS_DIR = path.join(__dirname, '..', 'cards', 'data', 'items');
const COLLECTION_FILE = path.join(__dirname, '..', 'cards', 'data', 'collection.json');

async function main() {
    const uri = process.env.MONGODB_URI;
    if (!uri) {
        console.error('ERROR: MONGODB_URI environment variable required');
        console.error('Run with: MONGODB_URI="your-uri" node scripts/create-card-owner.js');
        process.exit(1);
    }

    const client = new MongoClient(uri);

    try {
        await client.connect();
        console.log('Connected to MongoDB');

        const db = client.db();
        const users = db.collection('users');

        // Check if user already exists
        let user = await users.findOne({
            $or: [
                { username: NEW_USER.username.toLowerCase() },
                { email: NEW_USER.email.toLowerCase() }
            ]
        });

        if (user) {
            console.log(`User "${NEW_USER.username}" already exists with ID: ${user._id}`);
        } else {
            // Create new user
            const hashedPassword = await bcrypt.hash(NEW_USER.password, SALT_ROUNDS);

            const newUser = {
                username: NEW_USER.username.toLowerCase(),
                email: NEW_USER.email.toLowerCase(),
                password: hashedPassword,
                displayName: NEW_USER.displayName,
                favoriteTeam: NEW_USER.favoriteTeam,
                profilePhoto: null,
                bio: 'Card collector and founding member of the Trading Cards section.',
                following: [],
                followers: [],
                savedArticles: [],
                notifications: [],
                coinBalance: 5000,
                lifetimeCoins: 5000,
                lastDailyLogin: null,
                dailyLoginStreak: 0,
                badges: ['founding-collector'],
                predictionStats: { totalPredictions: 0, correctPredictions: 0 },
                createdAt: new Date(),
                updatedAt: new Date()
            };

            const result = await users.insertOne(newUser);
            user = { _id: result.insertedId, ...newUser };
            console.log(`Created user "${NEW_USER.username}" with ID: ${user._id}`);
        }

        const userId = user._id.toString();
        const ownerUsername = user.username;

        // Update all card JSON files
        console.log(`\nUpdating card files in ${CARDS_DIR}...`);

        const cardFiles = fs.readdirSync(CARDS_DIR).filter(f => f.endsWith('.json'));
        let updated = 0;

        for (const filename of cardFiles) {
            const filepath = path.join(CARDS_DIR, filename);
            const content = fs.readFileSync(filepath, 'utf8');
            const card = JSON.parse(content);

            // Add owner info if not present
            if (!card.ownerId) {
                card.ownerId = userId;
                card.ownerUsername = ownerUsername;
                card.ownerDisplayName = user.displayName;

                // Write back with same formatting
                fs.writeFileSync(filepath, JSON.stringify(card) + '\n');
                updated++;
            }
        }

        console.log(`Updated ${updated} of ${cardFiles.length} card files`);

        // Update collection.json
        console.log(`\nUpdating ${COLLECTION_FILE}...`);
        const collection = JSON.parse(fs.readFileSync(COLLECTION_FILE, 'utf8'));

        // Add owner info to each item in the index
        let indexUpdated = 0;
        for (const item of collection.items || []) {
            if (!item.ownerId) {
                item.ownerId = userId;
                item.ownerUsername = ownerUsername;
                indexUpdated++;
            }
        }

        // Add owners facet if not present
        if (!collection.facets.owner) {
            collection.facets.owner = [{ v: ownerUsername, n: collection.items.length }];
        }

        fs.writeFileSync(COLLECTION_FILE, JSON.stringify(collection) + '\n');
        console.log(`Updated ${indexUpdated} items in collection index`);

        console.log('\nDone! Card ownership has been assigned.');
        console.log(`\nUser credentials:`);
        console.log(`  Username: ${NEW_USER.username}`);
        console.log(`  Password: ${NEW_USER.password}`);
        console.log(`  User ID:  ${userId}`);

    } catch (error) {
        console.error('Error:', error);
        process.exit(1);
    } finally {
        await client.close();
    }
}

main();
