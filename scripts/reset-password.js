#!/usr/bin/env node
// Quick password reset script
// Usage: MONGODB_URI="your-connection-string" node scripts/reset-password.js

import { MongoClient } from 'mongodb';
import bcrypt from 'bcryptjs';

const MONGODB_URI = process.env.MONGODB_URI;
const USERNAME = 'murray44'; // Change this if needed
const NEW_PASSWORD = 'TempPass123!'; // Change this to your desired password

if (!MONGODB_URI) {
    console.error('ERROR: Set MONGODB_URI environment variable');
    console.log('Usage: MONGODB_URI="mongodb+srv://..." node scripts/reset-password.js');
    process.exit(1);
}

async function resetPassword() {
    const client = new MongoClient(MONGODB_URI);

    try {
        await client.connect();
        console.log('Connected to MongoDB');

        const db = client.db();
        const users = db.collection('users');

        // Find user by username or email
        const user = await users.findOne({
            $or: [
                { username: USERNAME },
                { email: 'kevin@phillysports.com' }
            ]
        });

        if (!user) {
            console.error('User not found!');
            console.log('Searching for similar users...');
            const allUsers = await users.find({}).project({ username: 1, email: 1 }).limit(10).toArray();
            console.log('Found users:', allUsers);
            return;
        }

        console.log('Found user:', user.username, user.email);

        // Hash new password
        const hashedPassword = await bcrypt.hash(NEW_PASSWORD, 12);

        // Update password
        await users.updateOne(
            { _id: user._id },
            { $set: { password: hashedPassword, updatedAt: new Date() } }
        );

        console.log('✓ Password reset successfully!');
        console.log(`Username: ${user.username}`);
        console.log(`New password: ${NEW_PASSWORD}`);
        console.log('\nYou can now login at https://www.phillysports.com/login.html');

    } catch (error) {
        console.error('Error:', error.message);
    } finally {
        await client.close();
    }
}

resetPassword();
