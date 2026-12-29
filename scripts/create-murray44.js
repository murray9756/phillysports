/**
 * Creates user murray44 for Card Ladder import.
 * Run with: MONGODB_URI="..." node scripts/create-murray44.js
 */

import { createRequire } from 'module';
import { MongoClient } from 'mongodb';

const require = createRequire(import.meta.url);
const bcrypt = require('bcryptjs');

const SALT_ROUNDS = 12;

const NEW_USER = {
    username: 'murray44',
    email: 'murray44@phillysports.com',
    password: 'murray44',
    displayName: 'Kevin Cravens',
    favoriteTeam: 'phillies'
};

async function main() {
    const uri = process.env.MONGODB_URI;
    if (!uri) {
        console.error('ERROR: MONGODB_URI environment variable required');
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

        console.log(`\nUser credentials:`);
        console.log(`  Username: ${NEW_USER.username}`);
        console.log(`  Password: ${NEW_USER.password}`);
        console.log(`  User ID:  ${user._id}`);

    } catch (error) {
        console.error('Error:', error);
        process.exit(1);
    } finally {
        await client.close();
    }
}

main();
