/**
 * Content Sources - Unified Interface
 * Fetches content from all configured sources in parallel
 * All content goes through AI scoring before publishing
 */

import { fetchReddit } from './reddit.js';
import { fetchYouTube } from './youtube.js';
import { fetchGoogleNews } from './google-news.js';
import { fetchLocalBlogs } from './local-blogs.js';

/**
 * Fetch content from all sources in parallel
 * @returns {Promise<Array>} Combined array of normalized content items
 */
export async function fetchAllSources() {
    const startTime = Date.now();

    // Fetch from all sources in parallel
    const [reddit, youtube, googleNews, localBlogs] = await Promise.allSettled([
        fetchReddit(),
        fetchYouTube(),
        fetchGoogleNews(),
        fetchLocalBlogs()
    ]);

    // Combine results, handling any failed fetchers
    const items = [];

    if (reddit.status === 'fulfilled') {
        items.push(...reddit.value);
    } else {
        console.error('[Sources] Reddit fetch failed:', reddit.reason);
    }

    if (youtube.status === 'fulfilled') {
        items.push(...youtube.value);
    } else {
        console.error('[Sources] YouTube fetch failed:', youtube.reason);
    }

    if (googleNews.status === 'fulfilled') {
        items.push(...googleNews.value);
    } else {
        console.error('[Sources] Google News fetch failed:', googleNews.reason);
    }

    if (localBlogs.status === 'fulfilled') {
        items.push(...localBlogs.value);
    } else {
        console.error('[Sources] Local Blogs fetch failed:', localBlogs.reason);
    }

    const elapsed = Date.now() - startTime;
    console.log(`[Sources] Fetched ${items.length} total items in ${elapsed}ms`);

    return items;
}

/**
 * Get statistics about configured sources
 */
export function getSourceStats() {
    return {
        sources: ['reddit', 'youtube', 'google-news', 'local-blogs'],
        reddit: {
            subreddits: ['eagles', 'phillies', 'sixers', 'flyers', 'PhillyUnion', 'Temple_Owls', 'villanova', 'esports'],
            requiresAuth: false,
            reliability: 'low', // Reddit has restricted API access significantly
            note: 'May return 0 items due to rate limiting'
        },
        youtube: {
            searches: ['Eagles', 'Phillies', 'Sixers', 'Flyers', 'eSports'],
            requiresAuth: true,
            envVar: 'YOUTUBE_API_KEY',
            reliability: 'high'
        },
        googleNews: {
            teams: ['Eagles', 'Phillies', 'Sixers', 'Flyers', 'Union', 'Temple', 'Villanova', 'Fusion', 'eSports'],
            requiresAuth: false,
            reliability: 'high'
        },
        localBlogs: {
            blogs: [
                'Crossing Broad', 'PhillyVoice Sports', 'NBC Sports Philadelphia',
                'Bleeding Green Nation', 'The Good Phight', 'Liberty Ballers',
                'Broad Street Hockey', 'Brotherly Game', 'VU Hoops'
            ],
            requiresAuth: false,
            reliability: 'high'
        }
    };
}

export { fetchReddit, fetchYouTube, fetchGoogleNews, fetchLocalBlogs };
