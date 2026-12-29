/**
 * Reddit Content Fetcher
 * Fetches posts from Philadelphia sports subreddits
 * Uses RSS feeds (more reliable) with JSON API as fallback
 *
 * NOTE: Reddit has significantly restricted API access as of 2024.
 * This fetcher may return 0 items due to rate limiting (429) or blocking (403).
 * The system will continue to work via Google News and YouTube sources.
 * Reddit content is "nice to have" but not critical.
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

// Minimum score to consider (filters out low-quality posts)
const MIN_SCORE = 10;

// Skip posts older than 24 hours
const MAX_AGE_MS = 24 * 60 * 60 * 1000;

// User-Agent following Reddit's requirements
// Format: <platform>:<app ID>:<version string> (by /u/<reddit username>)
const USER_AGENT = 'web:phillysports-curator:1.0.0 (by /u/phillysports_bot)';

/**
 * Parse Reddit RSS feed XML
 */
function parseRedditRSS(xml, sub, team) {
    const items = [];
    const now = Date.now();

    // Extract entries from Atom feed
    const entryMatches = xml.match(/<entry>[\s\S]*?<\/entry>/gi) || [];

    for (const entryXml of entryMatches.slice(0, 15)) {
        try {
            const title = extractTag(entryXml, 'title');
            const link = extractAttr(entryXml, 'link', 'href');
            const updated = extractTag(entryXml, 'updated');
            const content = extractTag(entryXml, 'content');
            const author = extractTag(entryXml, 'name'); // Inside <author> tag

            if (!title || !link) continue;

            // Parse date
            const publishedAt = updated ? new Date(updated) : null;
            if (!publishedAt || isNaN(publishedAt.getTime())) continue;

            // Skip old posts
            const postAge = now - publishedAt.getTime();
            if (postAge > MAX_AGE_MS) continue;

            // Extract description from content (strip HTML)
            let description = '';
            if (content) {
                description = content
                    .replace(/<[^>]+>/g, ' ')
                    .replace(/&nbsp;/g, ' ')
                    .replace(/&amp;/g, '&')
                    .replace(/&lt;/g, '<')
                    .replace(/&gt;/g, '>')
                    .replace(/&quot;/g, '"')
                    .replace(/&#39;/g, "'")
                    .replace(/\s+/g, ' ')
                    .trim()
                    .slice(0, 300);
            }

            // Try to extract thumbnail from content HTML
            let thumbnail = null;
            const imgMatch = content?.match(/<img[^>]+src=["']([^"']+)["']/i);
            if (imgMatch && imgMatch[1] && !imgMatch[1].includes('emoji')) {
                thumbnail = imgMatch[1].replace(/&amp;/g, '&');
            }

            items.push({
                source: 'reddit',
                sourceName: `r/${sub}`,
                sourceLogoUrl: 'https://www.redditstatic.com/icon.png',
                sourceUrl: link,
                title: cleanText(title),
                description: description,
                thumbnail: thumbnail,
                author: author ? author.replace('/u/', '') : null,
                publishedAt: publishedAt,
                teams: [team],
                type: 'article',
                subreddit: sub
            });
        } catch (e) {
            // Skip malformed entries
            continue;
        }
    }

    return items;
}

function extractTag(xml, tagName) {
    const regex = new RegExp(`<${tagName}[^>]*>([\\s\\S]*?)<\\/${tagName}>`, 'i');
    const match = xml.match(regex);
    return match ? match[1].trim() : null;
}

function extractAttr(xml, tagName, attrName) {
    const regex = new RegExp(`<${tagName}[^>]*${attrName}=["']([^"']+)["']`, 'i');
    const match = xml.match(regex);
    return match ? match[1] : null;
}

function cleanText(text) {
    if (!text) return null;
    return text
        .replace(/<[^>]+>/g, '')
        .replace(/&nbsp;/g, ' ')
        .replace(/&amp;/g, '&')
        .replace(/&lt;/g, '<')
        .replace(/&gt;/g, '>')
        .replace(/&quot;/g, '"')
        .replace(/&#39;/g, "'")
        .replace(/\s+/g, ' ')
        .trim();
}

/**
 * Fetch via RSS (more reliable, no auth issues)
 */
async function fetchSubredditRSS(sub, team) {
    const url = `https://www.reddit.com/r/${sub}/hot.rss`;

    const res = await fetch(url, {
        headers: {
            'User-Agent': USER_AGENT,
            'Accept': 'application/rss+xml, application/xml, text/xml'
        }
    });

    if (!res.ok) {
        throw new Error(`HTTP ${res.status}`);
    }

    const xml = await res.text();
    return parseRedditRSS(xml, sub, team);
}

/**
 * Fetch via JSON API (fallback, may have rate limits)
 */
async function fetchSubredditJSON(sub, team) {
    const items = [];
    const now = Date.now();

    // Use old.reddit.com which is sometimes more lenient
    const url = `https://old.reddit.com/r/${sub}/hot.json?limit=15&raw_json=1`;

    const res = await fetch(url, {
        headers: {
            'User-Agent': USER_AGENT,
            'Accept': 'application/json'
        }
    });

    if (!res.ok) {
        throw new Error(`HTTP ${res.status}`);
    }

    const data = await res.json();

    if (!data.data?.children) {
        throw new Error('Invalid response structure');
    }

    for (const post of data.data.children) {
        const p = post.data;

        // Skip stickied posts (usually mod announcements)
        if (p.stickied) continue;

        // Skip low-engagement posts
        if (p.ups < MIN_SCORE) continue;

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
        }

        items.push({
            source: 'reddit',
            sourceName: `r/${sub}`,
            sourceLogoUrl: 'https://www.redditstatic.com/icon.png',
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

    return items;
}

/**
 * Fetch hot posts from Philadelphia sports subreddits
 * @returns {Promise<Array>} Normalized content items
 */
export async function fetchReddit() {
    const items = [];
    let rssSuccess = 0;
    let jsonFallback = 0;
    let failures = 0;

    for (const { name: sub, team } of SUBREDDITS) {
        try {
            // Try RSS first (more reliable)
            const rssItems = await fetchSubredditRSS(sub, team);
            items.push(...rssItems);
            rssSuccess++;
        } catch (rssError) {
            // Fall back to JSON API
            try {
                const jsonItems = await fetchSubredditJSON(sub, team);
                items.push(...jsonItems);
                jsonFallback++;
            } catch (jsonError) {
                console.error(`[Reddit] Failed for r/${sub}: RSS (${rssError.message}), JSON (${jsonError.message})`);
                failures++;
            }
        }

        // Small delay between requests to avoid rate limiting
        await new Promise(r => setTimeout(r, 200));
    }

    console.log(`[Reddit] Fetched ${items.length} items (RSS: ${rssSuccess}, JSON fallback: ${jsonFallback}, failed: ${failures})`);
    return items;
}
