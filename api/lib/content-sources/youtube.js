/**
 * YouTube Content Fetcher
 * Searches for recent Philadelphia sports videos using YouTube Data API v3
 * Requires YOUTUBE_API_KEY environment variable (free tier: 10,000 units/day)
 */

// Search queries and their associated teams
const SEARCHES = [
    // Major Philly teams
    { query: 'Philadelphia Eagles news', team: 'eagles' },
    { query: 'Eagles highlights', team: 'eagles' },
    { query: 'Philadelphia Phillies news', team: 'phillies' },
    { query: 'Phillies highlights', team: 'phillies' },
    { query: 'Philadelphia 76ers news', team: 'sixers' },
    { query: 'Sixers highlights', team: 'sixers' },
    { query: 'Philadelphia Flyers news', team: 'flyers' },
    { query: 'Flyers highlights', team: 'flyers' },
    { query: 'Philadelphia Union MLS', team: 'union' },
    // College
    { query: 'Temple Owls football basketball', team: 'college' },
    { query: 'Villanova basketball', team: 'college' },
    // eSports
    { query: 'Philadelphia Fusion Overwatch', team: 'esports' },
    { query: 'esports tournament highlights', team: 'esports' },
    { query: 'League of Legends esports news', team: 'esports' },
    { query: 'Valorant esports highlights', team: 'esports' }
];

// Known Philadelphia sports channels (optional - search works without these)
const TRUSTED_CHANNELS = new Set([
    // Official team channels
    'Philadelphia Eagles',
    'Philadelphia Phillies',
    'Philadelphia 76ers',
    'Philadelphia Flyers',
    // Local sports media
    'NBC Sports Philadelphia',
    'CBS Sports Philly',
    'Philly Sports Network'
]);

/**
 * Fetch recent Philadelphia sports videos from YouTube
 * @returns {Promise<Array>} Normalized content items
 */
export async function fetchYouTube() {
    const API_KEY = process.env.YOUTUBE_API_KEY;

    if (!API_KEY) {
        console.log('[YouTube] No API key configured, skipping');
        return [];
    }

    const items = [];
    const seenVideoIds = new Set();

    // Only get videos from the last 24 hours
    const publishedAfter = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();

    for (const { query, team } of SEARCHES) {
        try {
            // YouTube Data API v3 search endpoint
            // Cost: 100 units per search (free tier = 10,000 units/day = 100 searches)
            const params = new URLSearchParams({
                part: 'snippet',
                type: 'video',
                q: query,
                publishedAfter: publishedAfter,
                maxResults: '5',
                relevanceLanguage: 'en',
                regionCode: 'US',
                key: API_KEY
            });

            const url = `https://www.googleapis.com/youtube/v3/search?${params}`;
            const res = await fetch(url);

            if (!res.ok) {
                const error = await res.text();
                console.error(`YouTube API error for "${query}": ${res.status}`, error);
                continue;
            }

            const data = await res.json();

            if (!data.items?.length) continue;

            for (const video of data.items) {
                const videoId = video.id?.videoId;
                if (!videoId || seenVideoIds.has(videoId)) continue;
                seenVideoIds.add(videoId);

                const snippet = video.snippet;
                if (!snippet) continue;

                // Check if from a trusted channel (bonus for scoring)
                const isTrustedChannel = TRUSTED_CHANNELS.has(snippet.channelTitle);

                items.push({
                    source: 'youtube',
                    sourceName: snippet.channelTitle,
                    sourceLogoUrl: `https://www.youtube.com/favicon.ico`,
                    sourceUrl: `https://www.youtube.com/watch?v=${videoId}`,
                    title: snippet.title,
                    description: snippet.description?.slice(0, 300) || '',
                    thumbnail: snippet.thumbnails?.high?.url ||
                               snippet.thumbnails?.medium?.url ||
                               snippet.thumbnails?.default?.url,
                    author: snippet.channelTitle,
                    authorUrl: `https://www.youtube.com/channel/${snippet.channelId}`,
                    publishedAt: new Date(snippet.publishedAt),
                    teams: [team],
                    type: 'video',
                    platform: 'youtube',
                    // YouTube-specific metadata for scoring
                    videoId: videoId,
                    channelId: snippet.channelId,
                    isTrustedChannel: isTrustedChannel
                });
            }
        } catch (error) {
            console.error(`YouTube fetch error for "${query}":`, error.message);
        }
    }

    console.log(`[YouTube] Fetched ${items.length} videos from ${SEARCHES.length} searches`);
    return items;
}

/**
 * Get oEmbed data for a YouTube video (for embedding)
 * @param {string} videoUrl - YouTube video URL
 * @returns {Promise<Object|null>} oEmbed data
 */
export async function getYouTubeEmbed(videoUrl) {
    try {
        const oembedUrl = `https://www.youtube.com/oembed?url=${encodeURIComponent(videoUrl)}&format=json`;
        const res = await fetch(oembedUrl);
        if (!res.ok) return null;
        return await res.json();
    } catch (error) {
        console.error('YouTube oEmbed error:', error.message);
        return null;
    }
}
