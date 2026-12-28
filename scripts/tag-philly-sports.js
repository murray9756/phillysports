/**
 * Tag items with isPhillySports attribute
 *
 * Sets isPhillySports: true if the item is related to a Philadelphia sports team.
 * Checks team names, player team associations, and other indicators.
 *
 * Run with: MONGODB_URI="..." node scripts/tag-philly-sports.js [--dry-run]
 */

import { MongoClient } from 'mongodb';

// Philadelphia sports teams (and common variations)
const PHILLY_TEAMS = [
    // NFL
    'eagles', 'philadelphia eagles', 'philly eagles',
    // MLB
    'phillies', 'philadelphia phillies', 'philly phillies',
    // NBA
    '76ers', 'sixers', 'philadelphia 76ers', 'philadelphia sixers', 'philly sixers',
    // NHL
    'flyers', 'philadelphia flyers', 'philly flyers',
    // MLS
    'union', 'philadelphia union',
    // College
    'temple', 'temple owls', 'temple university',
    'villanova', 'villanova wildcats', 'nova',
    'penn', 'penn quakers', 'pennsylvania', 'upenn',
    'drexel', 'drexel dragons',
    'la salle', 'lasalle', 'la salle explorers',
    'saint josephs', "st. joseph's", 'st josephs', 'saint joe\'s', 'st. joe\'s', 'hawks',
    // Minor league / historical
    'philadelphia athletics', 'athletics', 'a\'s',
    'philadelphia warriors', 'warriors',
    'philadelphia stars',
    'soul', 'philadelphia soul',
    'wings', 'philadelphia wings',
    'kixx', 'philadelphia kixx',
    // Generic
    'philadelphia', 'philly'
];

// Known Philly players (add more as needed - this helps catch cards where team isn't listed)
const KNOWN_PHILLY_PLAYERS = [
    // Eagles legends
    'reggie white', 'brian dawkins', 'chuck bednarik', 'steve van buren', 'randall cunningham',
    'donovan mcnabb', 'terrell owens', 'brian westbrook', 'desean jackson', 'lesean mccoy',
    'jason peters', 'fletcher cox', 'jason kelce', 'lane johnson', 'zach ertz',
    'carson wentz', 'nick foles', 'jalen hurts', 'aj brown', 'devonta smith',
    'harold carmichael', 'tommy mcdonald', 'pete pihos', 'norm van brocklin',
    'ron jaworski', 'wilbert montgomery', 'mike quick', 'seth joyner', 'clyde simmons',
    'jerome brown', 'eric allen', 'troy vincent', 'hugh douglas', 'tra thomas',
    'jeremiah trotter', 'jevon kearse', 'lito sheppard', 'michael vick', 'demarco murray',

    // Phillies legends
    'mike schmidt', 'steve carlton', 'richie ashburn', 'robin roberts', 'jim bunning',
    'pete rose', 'joe morgan', 'tug mcgraw', 'greg luzinski', 'larry bowa',
    'garry maddox', 'bob boone', 'manny trillo', 'del ennis', 'grover alexander',
    'chuck klein', 'jimmy rollins', 'chase utley', 'ryan howard', 'cole hamels',
    'cliff lee', 'roy halladay', 'shane victorino', 'jayson werth', 'carlos ruiz',
    'brad lidge', 'jamie moyer', 'pat burrell', 'jim thome', 'bobby abreu',
    'scott rolen', 'curt schilling', 'john kruk', 'darren daulton', 'lenny dykstra',
    'bryce harper', 'rhys hoskins', 'jt realmuto', 'aaron nola', 'zack wheeler',
    'trea turner', 'kyle schwarber', 'nick castellanos',

    // 76ers legends
    'julius erving', 'dr. j', 'wilt chamberlain', 'charles barkley', 'allen iverson',
    'moses malone', 'maurice cheeks', 'bobby jones', 'andrew toney', 'hal greer',
    'billy cunningham', 'chet walker', 'dolph schayes', 'george mcginnis',
    'dikembe mutombo', 'andre iguodala', 'joel embiid', 'ben simmons', 'jimmy butler',
    'tobias harris', 'tyrese maxey', 'james harden',

    // Flyers legends
    'bobby clarke', 'bernie parent', 'bill barber', 'reggie leach', 'rick macleish',
    'dave schultz', 'gary dornhoefer', 'bob kelly', 'don saleski', 'orest kindrachuk',
    'brian propp', 'tim kerr', 'dave poulin', 'mark howe', 'ron hextall',
    'eric lindros', 'john leclair', 'rod brindamour', 'eric desjardins', 'keith primeau',
    'simon gagne', 'jeremy roenick', 'peter forsberg', 'claude giroux', 'jakub voracek',
    'wayne simmonds', 'shayne gostisbehere', 'carter hart', 'travis konecny',

    // College notable
    'dawn staley', 'kerry kittles', 'tim thomas', 'aaron mckie'
];

function normalizeText(text) {
    if (!text) return '';
    return text.toLowerCase()
        .replace(/['']/g, "'")
        .replace(/[^a-z0-9' ]/g, ' ')
        .replace(/\s+/g, ' ')
        .trim();
}

function isPhillyTeam(teamName) {
    if (!teamName) return false;
    const normalized = normalizeText(teamName);
    return PHILLY_TEAMS.some(pt => normalized.includes(pt) || pt.includes(normalized));
}

function isPhillyPlayer(playerName) {
    if (!playerName) return false;
    const normalized = normalizeText(playerName);
    return KNOWN_PHILLY_PLAYERS.some(pp => {
        const normalizedPp = normalizeText(pp);
        return normalized.includes(normalizedPp) || normalizedPp.includes(normalized);
    });
}

function checkIsPhillySports(item) {
    const a = item.attributes || {};

    // Check team field
    if (isPhillyTeam(a.team)) return { isPhilly: true, reason: 'team' };

    // Check teams field (for tickets)
    if (isPhillyTeam(a.teams)) return { isPhilly: true, reason: 'teams' };

    // Check players array
    if (a.players && Array.isArray(a.players)) {
        for (const p of a.players) {
            if (isPhillyTeam(p.team)) return { isPhilly: true, reason: 'player.team' };
            if (isPhillyPlayer(p.name)) return { isPhilly: true, reason: 'player.name' };
        }
    }

    // Check single player field
    if (isPhillyPlayer(a.player)) return { isPhilly: true, reason: 'player' };

    // Check title for team names
    if (isPhillyTeam(item.title)) return { isPhilly: true, reason: 'title' };

    // Check subtitle
    if (isPhillyTeam(item.subtitle)) return { isPhilly: true, reason: 'subtitle' };

    // Check venue for Philly venues (for tickets)
    const phillyVenues = [
        'lincoln financial', 'the linc', 'citizens bank park', 'cbp',
        'wells fargo center', 'spectrum', 'veterans stadium', 'vet',
        'franklin field', 'palestra', 'liacouras', 'subaru park',
        'connie mack', 'shibe park', 'baker bowl', 'jfk stadium'
    ];
    if (a.venue) {
        const normalizedVenue = normalizeText(a.venue);
        if (phillyVenues.some(v => normalizedVenue.includes(v))) {
            return { isPhilly: true, reason: 'venue' };
        }
    }

    // Check event name
    if (a.eventName && isPhillyTeam(a.eventName)) return { isPhilly: true, reason: 'eventName' };

    // Check tags
    if (item.tags && Array.isArray(item.tags)) {
        for (const tag of item.tags) {
            if (isPhillyTeam(tag)) return { isPhilly: true, reason: 'tag' };
        }
    }

    return { isPhilly: false, reason: null };
}

async function main() {
    const dryRun = process.argv.includes('--dry-run');

    const uri = process.env.MONGODB_URI;
    if (!uri) {
        console.error('ERROR: MONGODB_URI required');
        process.exit(1);
    }

    const client = new MongoClient(uri);
    await client.connect();
    console.log('Connected to MongoDB');
    console.log(`Mode: ${dryRun ? 'DRY RUN' : 'LIVE'}\n`);

    const cards = client.db('phillysports').collection('cards');
    const allItems = await cards.find({}).toArray();

    console.log(`Analyzing ${allItems.length} items...\n`);

    let phillyCount = 0;
    let nonPhillyCount = 0;
    const reasonCounts = {};
    const updates = [];

    for (const item of allItems) {
        const { isPhilly, reason } = checkIsPhillySports(item);

        if (isPhilly) {
            phillyCount++;
            reasonCounts[reason] = (reasonCounts[reason] || 0) + 1;
        } else {
            nonPhillyCount++;
        }

        updates.push({
            updateOne: {
                filter: { id: item.id },
                update: { $set: { isPhillySports: isPhilly } }
            }
        });
    }

    console.log('='.repeat(60));
    console.log('ANALYSIS RESULTS');
    console.log('='.repeat(60));
    console.log(`Philly Sports items: ${phillyCount}`);
    console.log(`Non-Philly items: ${nonPhillyCount}`);
    console.log(`\nMatched by:`);
    for (const [reason, count] of Object.entries(reasonCounts).sort((a, b) => b[1] - a[1])) {
        console.log(`  ${reason}: ${count}`);
    }

    // Show some examples of non-Philly items
    console.log('\nSample non-Philly items (first 10):');
    const nonPhilly = allItems.filter(item => !checkIsPhillySports(item).isPhilly).slice(0, 10);
    for (const item of nonPhilly) {
        const a = item.attributes || {};
        const players = (a.players || []).map(p => p.name).join(', ');
        console.log(`  - ${item.title} | Team: ${a.team || 'N/A'} | Players: ${players || 'N/A'}`);
    }

    if (!dryRun) {
        console.log('\nUpdating database...');
        const result = await cards.bulkWrite(updates);
        console.log(`Modified: ${result.modifiedCount} items`);
    } else {
        console.log('\n[DRY RUN] No changes made. Run without --dry-run to apply updates.');
    }

    await client.close();
}

main().catch(err => {
    console.error('Fatal error:', err);
    process.exit(1);
});
