import { MongoClient } from 'mongodb';

const MONGODB_URI = 'mongodb+srv://murray9756:Bradyavajaycie1@phillysports.tb7hr07.mongodb.net/phillysports?appName=phillysports';

const client = new MongoClient(MONGODB_URI);
await client.connect();
const users = client.db().collection('users');

const allUsers = await users.find({}).project({ _id: 1, username: 1, email: 1 }).toArray();

// Keep these specific accounts and patterns
const keepUsernames = ['murray44', 'russ1217', 'triviabot', 'jmiller', 'dannyc33', 'loosie11', 'koko54', 'tyresemaxey0', 'tyresemaxeymvp', 'bobby3we3e3', 'jbm', 'joefern', 'owalshe', 'kucasr', 'hebgenmike', 'alibaba', 'kimberland55555', 'odell69', 'drehunt', 'flyerfanatic'];

function isSpam(username) {
    if (!username) return false;
    const lower = username.toLowerCase();

    // Keep known good accounts
    if (keepUsernames.includes(lower)) return false;

    // Keep bot accounts (poker bots)
    if (lower.includes('bot') || lower.includes('poker') || lower.includes('bluff') ||
        lower.includes('card') || lower.includes('lucky') || lower.includes('allin') ||
        lower.includes('check') || lower.includes('raise') || lower.includes('nitty') ||
        lower.includes('chip') || lower.includes('river') || lower.includes('aggro') ||
        lower.includes('pot') || lower.includes('betty') || lower.includes('call') ||
        lower.includes('ace')) return false;

    // Random alphanumeric patterns (like CXg338gg4E, oCRbdAaE1w)
    if (/^[a-zA-Z0-9]{8,}$/.test(username) && /\d/.test(username) && /[A-Z]/.test(username) && /[a-z]/.test(username)) return true;

    return false;
}

const spamAccounts = allUsers.filter(u => isSpam(u.username));
const keepAccounts = allUsers.filter(u => !isSpam(u.username));

console.log('KEEPING', keepAccounts.length, 'accounts:');
keepAccounts.forEach(u => console.log('  +', u.username, '|', u.email));

console.log('');
console.log('DELETING', spamAccounts.length, 'spam accounts:');
spamAccounts.forEach(u => console.log('  x', u.username, '|', u.email));

// Actually delete
const spamIds = spamAccounts.map(u => u._id);
if (spamIds.length > 0) {
    const result = await users.deleteMany({ _id: { $in: spamIds } });
    console.log('\n✓ Deleted', result.deletedCount, 'spam accounts');
}

// Final count
const remaining = await users.countDocuments();
console.log('Remaining users:', remaining);

await client.close();
