import fs from 'fs/promises';
import { MongoClient } from 'mongodb';
import { storeSide } from '../api/cards/_lib/card-photos.js';

async function main() {
  const uri = process.env.MONGODB_URI;
  const client = new MongoClient(uri);
  await client.connect();
  const cards = client.db('phillysports').collection('cards');

  // Find Steve Carlton 1975 SSPC #459
  const card = await cards.findOne({
    id: '20261229-afe3'
  });

  if (!card) {
    const all = await cards.find({ ownerUsername: 'murray44', title: { $regex: /carlton/i } }).limit(5).toArray();
    console.log('Carlton cards:', all.map(c => c.title + ' | ' + c.id));
    await client.close();
    return;
  }

  console.log('Found:', card.title, '|', card.id);

  // Upload the image
  const imageData = await fs.readFile('/Users/kevincravens/Downloads/cards123026/IMG_2438.JPG');
  const stored = await storeSide(card.id, 'back', imageData, { maxBytes: 40 * 1024 * 1024, minSide: 1 },
    { sizes: { sm: 800, md: 2100, lg: 3000 }, quality: 95, sharpen: { sigma: 0.5 } });

  await cards.updateOne({ id: card.id, images: null }, { $set: { images: {} } });
  await cards.updateOne(
    { id: card.id },
    { $set: { 'images.back': stored, 'images.displayMode': 'card', updatedAt: new Date().toISOString() } }
  );

  console.log('Uploaded back image for', card.id);
  await client.close();
}
main().catch(e => console.error('Error:', e.message));
