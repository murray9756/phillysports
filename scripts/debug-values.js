import { MongoClient } from 'mongodb';
import { headline, flagSales } from '../api/cards/_lib/valuation.js';

const MONGODB_URI = process.env.MONGODB_URI;

async function check() {
    const client = new MongoClient(MONGODB_URI);
    await client.connect();
    const cards = client.db('phillysports').collection('cards');

    // Find cards where headline() differs from stored mid
    const all = await cards.find({ 'valuation.current': { $exists: true } }).toArray();

    console.log('Looking for discrepancies...\n');

    let discrepancies = 0;
    let totalHeadline = 0;
    let totalStored = 0;

    for (const doc of all) {
        const c = doc.valuation?.current;
        if (c === null || c === undefined) continue;

        const sales = flagSales(c.sales || [], { currency: 'USD', asOf: c.asOf });
        const result = headline({ sales, sources: c.sources || [], currency: 'USD', asOf: c.asOf });

        const qty = doc.attributes?.quantity || 1;
        const storedMid = c.mid || 0;
        const headlineMid = result.mid || 0;

        totalHeadline += headlineMid * qty;
        totalStored += storedMid * qty;

        // Show first few discrepancies
        if (Math.abs(headlineMid - storedMid) > 1 && discrepancies < 10) {
            console.log(doc.title?.slice(0, 50));
            console.log('  stored mid:', storedMid);
            console.log('  headline mid:', headlineMid);
            console.log('  method:', result.method);
            console.log('  sources:', c.sources?.map(s => s.value).join(', '));
            console.log('');
            discrepancies++;
        }
    }

    console.log('Total discrepancies found:', discrepancies);
    console.log('Total headline:', '$' + totalHeadline.toFixed(2));
    console.log('Total stored:', '$' + totalStored.toFixed(2));

    await client.close();
}

check().catch(console.error);
