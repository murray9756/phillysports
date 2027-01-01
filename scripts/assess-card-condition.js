/**
 * AI Condition Assessment for Raw Cards
 * Uses Claude Vision to analyze card photos and estimate PSA grade potential.
 *
 * Run with: MONGODB_URI="..." ANTHROPIC_API_KEY="..." node scripts/assess-card-condition.js [--dry-run]
 */

import Anthropic from '@anthropic-ai/sdk';
import { MongoClient } from 'mongodb';

const MONGODB_URI = process.env.MONGODB_URI;
const dryRun = process.argv.includes('--dry-run');

if (!MONGODB_URI || !process.env.ANTHROPIC_API_KEY) {
    console.error('ERROR: MONGODB_URI and ANTHROPIC_API_KEY required');
    process.exit(1);
}

const anthropic = new Anthropic();

const CONDITION_PROMPT = `Rate this card's condition for PSA grading. Score each 1-10:
- Centering (borders even?)
- Corners (sharp?)
- Edges (clean?)
- Surface (no scratches?)

Return ONLY JSON: {"centering":8,"corners":9,"edges":8,"surface":9,"lowGrade":7,"highGrade":9,"likelyGrade":8}`;

async function assessCondition(imageUrl) {
    // Handle local /img/ paths
    let fullUrl = imageUrl;
    if (imageUrl.startsWith('img/')) {
        fullUrl = `https://phillysports.com/cards/${imageUrl}`;
    } else if (!imageUrl.startsWith('http')) {
        fullUrl = `https://phillysports.com/cards/${imageUrl}`;
    }

    // Fetch image
    const response = await fetch(fullUrl);
    if (!response.ok) throw new Error(`Failed to fetch image: ${response.status}`);
    const buffer = await response.arrayBuffer();
    const base64 = Buffer.from(buffer).toString('base64');
    const mediaType = fullUrl.includes('.webp') ? 'image/webp' : 'image/jpeg';

    const result = await anthropic.messages.create({
        model: 'claude-sonnet-5-6',
        max_tokens: 300,
        messages: [{
            role: 'user',
            content: [
                { type: 'image', source: { type: 'base64', media_type: mediaType, data: base64 } },
                { type: 'text', text: CONDITION_PROMPT }
            ]
        }]
    });

    // Find text block (skip thinking blocks)
    const textBlock = result.content.find(c => c.type === 'text');
    if (!textBlock?.text) {
        // Log what we got for debugging
        const types = result.content.map(c => c.type).join(', ');
        throw new Error(`No text response (got: ${types})`);
    }

    // Extract JSON more robustly
    let text = textBlock.text.trim();
    // Remove markdown code blocks if present
    text = text.replace(/```json\s*/g, '').replace(/```\s*/g, '');
    const jsonMatch = text.match(/\{[^{}]*\}/);
    if (!jsonMatch) throw new Error('No JSON found: ' + text.slice(0, 50));

    return JSON.parse(jsonMatch[0]);
}

async function main() {
    console.log('='.repeat(60));
    console.log('AI Card Condition Assessment');
    console.log('='.repeat(60));
    console.log(`Mode: ${dryRun ? 'DRY RUN' : 'LIVE'}\n`);

    const client = new MongoClient(MONGODB_URI);
    await client.connect();
    const cards = client.db('phillysports').collection('cards');

    // Find raw cards with front images that haven't been assessed yet
    const rawCards = await cards.find({
        'attributes.grading.graded': { $ne: true },
        'images.front.renditions.md': { $exists: true },
        // Skip cards already assessed
        'attributes.condition.assessedAt': { $exists: false }
    }).toArray();

    console.log(`Found ${rawCards.length} raw cards with images\n`);

    let assessed = 0, errors = 0;

    for (const card of rawCards) {
        const imageUrl = card.images.front.renditions.md;
        console.log(`\nAssessing: ${card.title.slice(0, 50)}...`);

        try {
            const c = await assessCondition(imageUrl);
            console.log(`  Grade estimate: ${c.lowGrade}-${c.highGrade} (likely PSA ${c.likelyGrade})`);
            console.log(`  Centering: ${c.centering}/10, Corners: ${c.corners}/10, Edges: ${c.edges}/10, Surface: ${c.surface}/10`);

            if (!dryRun) {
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
            }
            assessed++;

        } catch (err) {
            console.log(`  ❌ Error: ${err.message}`);
            errors++;

            // Mark failed attempt so we don't retry endlessly
            if (!dryRun) {
                await cards.updateOne(
                    { _id: card._id },
                    {
                        $set: {
                            'attributes.condition.assessedAt': new Date().toISOString(),
                            'attributes.condition.assessedBy': 'ai-vision',
                            'attributes.condition.error': err.message.slice(0, 100)
                        }
                    }
                );
            }
        }
    }

    console.log('\n' + '='.repeat(60));
    console.log('SUMMARY');
    console.log('='.repeat(60));
    console.log(`Assessed: ${assessed}`);
    console.log(`Errors: ${errors}`);

    await client.close();
}

main().catch(err => {
    console.error('Fatal error:', err);
    process.exit(1);
});
