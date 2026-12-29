/**
 * AI Content Curation Cron Job
 *
 * Runs every 30 minutes to:
 * 1. Fetch content from Reddit, YouTube, Google News
 * 2. Score with Claude AI to filter junk/spam/gambling
 * 3. Auto-publish quality content to curated_content
 * 4. Log all decisions for review
 *
 * Protected by Vercel cron secret or admin auth
 */

import { ObjectId } from 'mongodb';
import { authenticate } from '../lib/auth.js';
import { getCollection } from '../lib/mongodb.js';
import { fetchAllSources } from '../lib/content-sources/index.js';
import { scoreContent, shouldPublish } from '../lib/ai-scorer.js';

// Minimum score to publish (0-100)
const PUBLISH_THRESHOLD = 60;

// Batch size for AI scoring (balances API cost vs latency)
const BATCH_SIZE = 15;

/**
 * Verify this is a legitimate cron request
 */
function verifyCronRequest(req) {
    const cronSecret = process.env.CRON_SECRET;

    // Check Authorization header
    const authHeader = req.headers['authorization'];
    if (cronSecret && authHeader === `Bearer ${cronSecret}`) {
        return true;
    }

    // Check x-vercel-cron-secret header
    const vercelCronHeader = req.headers['x-vercel-cron-secret'];
    if (cronSecret && vercelCronHeader === cronSecret) {
        return true;
    }

    // Vercel internal cron request detection
    const vercelId = req.headers['x-vercel-id'];
    const vercelDeploymentUrl = req.headers['x-vercel-deployment-url'];
    const userAgent = req.headers['user-agent'] || '';

    if (vercelId && vercelDeploymentUrl && !userAgent.includes('Mozilla') && !userAgent.includes('Chrome')) {
        if (!cronSecret) {
            console.log('[AI Curate] Allowing Vercel infrastructure request');
            return true;
        }
    }

    return false;
}

export default async function handler(req, res) {
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');

    if (req.method === 'OPTIONS') {
        return res.status(200).end();
    }

    if (req.method !== 'GET' && req.method !== 'POST') {
        return res.status(405).json({ error: 'Method not allowed' });
    }

    try {
        // Verify authorization
        const isCronRequest = verifyCronRequest(req);
        let isAdminRequest = false;

        if (!isCronRequest) {
            const decoded = await authenticate(req);
            if (decoded) {
                const users = await getCollection('users');
                const admin = await users.findOne({ _id: new ObjectId(decoded.userId) });
                if (admin?.isAdmin) {
                    isAdminRequest = true;
                }
            }
        }

        if (!isCronRequest && !isAdminRequest) {
            if (process.env.NODE_ENV !== 'development') {
                return res.status(401).json({ error: 'Unauthorized' });
            }
        }

        const startTime = Date.now();
        console.log('[AI Curate] Starting content curation run...');

        // 1. Fetch content from all sources
        const allContent = await fetchAllSources();

        if (!allContent.length) {
            return res.status(200).json({
                success: true,
                message: 'No content found from sources',
                stats: { fetched: 0, new: 0, published: 0, rejected: 0 }
            });
        }

        // 2. Deduplicate against existing content
        const curated = await getCollection('curated_content');
        const queue = await getCollection('content_queue');

        // Get existing URLs from both collections
        const [existingCurated, existingQueue] = await Promise.all([
            curated.find({}, { projection: { sourceUrl: 1 } }).toArray(),
            queue.find({}, { projection: { sourceUrl: 1 } }).toArray()
        ]);

        const existingUrls = new Set([
            ...existingCurated.map(c => c.sourceUrl),
            ...existingQueue.map(c => c.sourceUrl)
        ]);

        const newContent = allContent.filter(c => c.sourceUrl && !existingUrls.has(c.sourceUrl));

        if (!newContent.length) {
            return res.status(200).json({
                success: true,
                message: 'No new content (all duplicates)',
                stats: { fetched: allContent.length, new: 0, published: 0, rejected: 0 }
            });
        }

        console.log(`[AI Curate] Found ${newContent.length} new items to score`);

        // 3. Score content with AI in batches
        const log = await getCollection('ai_curation_log');
        let published = 0;
        let rejected = 0;

        for (let i = 0; i < newContent.length; i += BATCH_SIZE) {
            const batch = newContent.slice(i, i + BATCH_SIZE);
            const scores = await scoreContent(batch);

            for (const score of scores) {
                const item = batch[score.index];
                if (!item) continue;

                // Log decision
                await log.insertOne({
                    sourceUrl: item.sourceUrl,
                    title: item.title,
                    source: item.source,
                    sourceName: item.sourceName,
                    teams: item.teams,
                    score: score.score,
                    reason: score.reason,
                    rejected: score.rejected || score.score < PUBLISH_THRESHOLD,
                    timestamp: new Date()
                });

                // Publish if passes threshold
                if (shouldPublish(score, PUBLISH_THRESHOLD)) {
                    await curated.insertOne({
                        type: item.type || 'article',
                        sourceUrl: item.sourceUrl,
                        sourceName: item.sourceName,
                        sourceLogoUrl: item.sourceLogoUrl || null,
                        title: item.title,
                        description: item.description || null,
                        thumbnail: item.thumbnail || null,
                        author: item.author || null,
                        authorUrl: item.authorUrl || null,
                        publishedAt: item.publishedAt || new Date(),
                        curatedAt: new Date(),
                        curatedBy: null,
                        curatorUsername: null,
                        curatorNote: null,
                        curatorReview: null,
                        teams: item.teams || ['eagles', 'phillies', 'sixers', 'flyers'],
                        featured: false,
                        featuredOnPages: [],
                        status: 'published',
                        autoPublished: true,
                        aiScore: score.score,
                        aiReason: score.reason,
                        platform: item.platform || null
                    });
                    published++;
                } else {
                    rejected++;
                }
            }

            // Small delay between batches to avoid rate limits
            if (i + BATCH_SIZE < newContent.length) {
                await new Promise(resolve => setTimeout(resolve, 500));
            }
        }

        const elapsed = Date.now() - startTime;
        console.log(`[AI Curate] Completed: ${published} published, ${rejected} rejected in ${elapsed}ms`);

        return res.status(200).json({
            success: true,
            timestamp: new Date().toISOString(),
            stats: {
                fetched: allContent.length,
                new: newContent.length,
                published,
                rejected,
                elapsed: `${elapsed}ms`
            }
        });

    } catch (error) {
        console.error('[AI Curate] Error:', error);
        return res.status(500).json({ error: 'Internal server error', message: error.message });
    }
}
