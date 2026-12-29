import { MongoClient } from 'mongodb';

const client = new MongoClient(process.env.MONGODB_URI);
await client.connect();
const cards = client.db('phillysports').collection('cards');

// Check the LeBron card specifically
const lebron = await cards.findOne({ id: '20261229-4u8b' });
console.log('=== LeBron Card (20261229-4u8b) ===');
if (lebron) {
  console.log('Title:', lebron.title);
  console.log('Owner:', lebron.ownerUsername);
  console.log('Has front image:', !!lebron.images?.front);
  console.log('Has back image:', !!lebron.images?.back);
  if (lebron.images?.front?.renditions) {
    console.log('Front sm URL:', lebron.images.front.renditions.sm?.slice(0, 70) + '...');
  }
} else {
  console.log('NOT FOUND');
}

// Check total cards with images for murray44
const withImages = await cards.countDocuments({ 
  ownerUsername: 'murray44',
  'images.front': { $exists: true, $ne: null }
});
const total = await cards.countDocuments({ ownerUsername: 'murray44' });

console.log('\n=== murray44 Stats ===');
console.log('Total cards:', total);
console.log('With images:', withImages);
console.log('Need images:', total - withImages);

await client.close();
