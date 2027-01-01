/**
 * Retry AI Condition Assessment for cards that failed
 * Run with: MONGODB_URI="..." ANTHROPIC_API_KEY="..." node scripts/assess-card-condition-retry.js
 */

import Anthropic from '@anthropic-ai/sdk';
import { MongoClient } from 'mongodb';

const MONGODB_URI = process.env.MONGODB_URI;

if (!MONGODB_URI || !process.env.ANTHROPIC_API_KEY) {
    console.error('ERROR: MONGODB_URI and ANTHROPIC_API_KEY required');
    process.exit(1);
}

const anthropic = new Anthropic();

const CONDITION_PROMPT = `Analyze this trading card photo for PSA grading potential.

Rate each attribute 1-10:
- centering: Are borders even on all sides?
- corners: Are corners sharp or worn?
- edges: Are edges clean or chipped?
- surface: Any scratches, creases, or print defects?

Based on these scores, estimate:
- lowGrade: Minimum PSA grade (1-10)
- highGrade: Maximum PSA grade (1-10)
- likelyGrade: Most probable PSA grade (1-10)

IMPORTANT: Return ONLY valid JSON with integer values, no text:
{"centering":8,"corners":9,"edges":8,"surface":9,"lowGrade":7,"highGrade":9,"likelyGrade":8}`;

async function assessCondition(imageUrl) {
    let fullUrl = imageUrl;
    if (!imageUrl.startsWith('http')) {
        fullUrl = `https://phillysports.com/cards/${imageUrl}`;
    }

    const response = await fetch(fullUrl);
    if (!response.ok) throw new Error(`Failed to fetch image: ${response.status}`);
    const buffer = await response.arrayBuffer();
    const base64 = Buffer.from(buffer).toString('base64');
    const mediaType = fullUrl.includes('.webp') ? 'image/webp' : 'image/jpeg';

    const result = await anthropic.messages.create({
        model: 'claude-sonnet-5-6',
        max_tokens: 500,
        messages: [{
            role: 'user',
            content: [
                { type: 'image', source: { type: 'base64', media_type: mediaType, data: base64 } },
                { type: 'text', text: CONDITION_PROMPT }
            ]
        }]
    });

    const textBlock = result.content.find(c => c.type === 'text');
    if (!textBlock?.text) {
        throw new Error(`No text response (got: ${result.content.map(c => c.type).join(', ')})`);
    }

    let text = textBlock.text.trim();
    text = text.replace(/```json\s*/g, '').replace(/```\s*/g, '');

    // More robust JSON extraction - find complete JSON object
    const jsonMatch = text.match(/\{[\s\S]*?"likelyGrade"\s*:\s*\d+[\s\S]*?\}/);
    if (!jsonMatch) throw new Error('No complete JSON found: ' + text.slice(0, 100));

    const parsed = JSON.parse(jsonMatch[0]);

    // Validate all required fields are numbers
    const required = ['centering', 'corners', 'edges', 'surface', 'lowGrade', 'highGrade', 'likelyGrade'];
    for (const field of required) {
        if (typeof parsed[field] !== 'number' || parsed[field] === null) {
            throw new Error(`Invalid ${field}: ${parsed[field]}`);
        }
    }

    return parsed;
}

async function main() {
    console.log('='.repeat(60));
    console.log('AI Card Condition Assessment - RETRY FAILED');
    console.log('='.repeat(60));

    const client = new MongoClient(MONGODB_URI);
    await client.connect();
    const cards = client.db('phillysports').collection('cards');

    // Find raw cards that failed assessment (have error but no estimate)
    const failedCards = await cards.find({
        'attributes.grading.graded': { $ne: true },
        'images.front.renditions.md': { $exists: true },
        'attributes.condition.error': { $exists: true },
        'attributes.condition.estimate': { $exists: false }
    }).toArray();

    console.log(`Found ${failedCards.length} cards to retry\n`);

    let assessed = 0, errors = 0;

    for (const card of failedCards) {
        const imageUrl = card.images.front.renditions.md;
        console.log(`\nRetrying: ${card.title.slice(0, 50)}...`);

        try {
            const c = await assessCondition(imageUrl);
            console.log(`  Grade estimate: ${c.lowGrade}-${c.highGrade} (likely PSA ${c.likelyGrade})`);
            console.log(`  Centering: ${c.centering}/10, Corners: ${c.corners}/10, Edges: ${c.edges}/10, Surface: ${c.surface}/10`);

            await cards.updateOne(
                { _id: card._id },
                {
                    $set: {
                        'attributes.condition': {
                            estimate: `PSA ${c.likelyGrade}`,
                            range: [c.lowGrade, c.highGrade],
                            confidence: 0.7,
                            centering: c.centering,
                            corners: c.corners,
                            edges: c.edges,
                            surface: c.surface,
                            assessedAt: new Date().toISOString(),
                            assessedBy: 'ai-vision'
                        },
                        'gradingAdvice.status': 'assessed',
                        updatedAt: new Date().toISOString()
                    }
                }
            );
            console.log(`  ✓ Saved`);
            assessed++;

        } catch (err) {
            console.log(`  ❌ Error: ${err.message}`);
            errors++;
        }
    }

    console.log('\n' + '='.repeat(60));
    console.log('RETRY SUMMARY');
    console.log('='.repeat(60));
    console.log(`Assessed: ${assessed}`);
    console.log(`Errors: ${errors}`);

    await client.close();
}

main().catch(err => {
    console.error('Fatal error:', err);
    process.exit(1);
});
