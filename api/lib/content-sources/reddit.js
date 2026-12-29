/**
 * Reddit Content Fetcher
 * Fetches posts from Philadelphia sports subreddits using Reddit's JSON API (no auth required)
 */

// Map subreddits to team identifiers used in curated_content
const SUBREDDITS = [
    // Major Philly teams
    { name: 'eagles', team: 'eagles' },
    { name: 'phillies', team: 'phillies' },
    { name: 'sixers', team: 'sixers' },
    { name: 'flyers', team: 'flyers' },
    { name: 'PhillyUnion', team: 'union' },
    // College teams
    { name: 'Temple_Owls', team: 'college' },
    { name: 'villanova', team: 'college' },
    { name: 'UPenn', team: 'college' },
    // eSports
    { name: 'esports', team: 'esports' },
    { name: 'leagueoflegends', team: 'esports' },
    { name: 'ValorantCompetitive', team: 'esports' },
    { name: 'Overwatch', team: 'esports' },
    { name: 'RocketLeagueEsports', team: 'esports' }
];

// Minimum upvotes to consider (filters out low-quality posts)
const MIN_UPVOTES = 10;

// Skip posts older than 24 hours
const MAX_AGE_MS = 24 * 60 * 60 * 1000;

/**
 * Fetch hot posts from Philadelphia sports subreddits
 * @returns {Promise<Array>} Normalized content items
 */
export async function fetchReddit() {
    const items = [];
    const now = Date.now();

    for (const { name: sub, team } of SUBREDDITS) {
        try {
            // Reddit's public JSON API - no authentication required!
            const url = `https://www.reddit.com/r/${sub}/hot.json?limit=15`;
            const res = await fetch(url, {
                headers: {
                    'User-Agent': 'PhillySports/1.0 (+https://phillysports.com)'
                }
            });

            if (!res.ok) {
                console.error(`Reddit fetch error for r/${sub}: HTTP ${res.status}`);
                continue;
            }

            const data = await res.json();

            if (!data.data?.children) {
                console.error(`Reddit: Invalid response from r/${sub}`);
                continue;
            }

            for (const post of data.data.children) {
                const p = post.data;

                // Skip stickied posts (usually mod announcements)
                if (p.stickied) continue;

                // Skip low-engagement posts
                if (p.ups < MIN_UPVOTES) continue;

                // Skip old posts
                const postAge = now - (p.created_utc * 1000);
                if (postAge > MAX_AGE_MS) continue;

                // Skip NSFW
                if (p.over_18) continue;

                // Get thumbnail - Reddit provides various formats
                let thumbnail = null;
                if (p.thumbnail && p.thumbnail.startsWith('http')) {
                    thumbnail = p.thumbnail;
                } else if (p.preview?.images?.[0]?.source?.url) {
                    // Reddit escapes URLs in preview
                    thumbnail = p.preview.images[0].source.url.replace(/&amp;/g, '&');
                }

                // Build description from selftext or use external link info
                let description = '';
                if (p.selftext) {
                    description = p.selftext.slice(0, 300);
                    if (p.selftext.length > 300) description += '...';
                } else if (p.url && !p.url.includes('reddit.com')) {
                    description = `External link: ${p.domain || new URL(p.url).hostname}`;
                }

                // Determine content type
                let type = 'article';
                if (p.is_video || (p.url && (p.url.includes('youtube.com') || p.url.includes('youtu.be')))) {
                    type = 'video';
                } else if (p.post_hint === 'image') {
                    type = 'article'; // Image posts treated as articles
                }

                items.push({
                    source: 'reddit',
                    sourceName: `r/${sub}`,
                    sourceLogoUrl: `https://www.redditstatic.com/icon.png`,
                    sourceUrl: `https://reddit.com${p.permalink}`,
                    externalUrl: p.url && !p.url.includes('reddit.com') ? p.url : null,
                    title: p.title,
                    description: description,
                    thumbnail: thumbnail,
                    author: p.author,
                    publishedAt: new Date(p.created_utc * 1000),
                    teams: [team],
                    type: type,
                    // Reddit-specific metadata for scoring
                    upvotes: p.ups,
                    commentCount: p.num_comments,
                    subreddit: sub
                });
            }
        } catch (error) {
            console.error(`Reddit fetch error for r/${sub}:`, error.message);
        }
    }

    console.log(`[Reddit] Fetched ${items.length} items from ${SUBREDDITS.length} subreddits`);
    return items;
}
