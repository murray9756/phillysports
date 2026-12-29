/**
 * Google News Content Fetcher
 * Fetches Philadelphia sports news via Google News RSS feeds (no API key required)
 */

// Google News RSS search URLs for each team
const NEWS_FEEDS = [
    // Major Philly teams
    { url: 'https://news.google.com/rss/search?q=Philadelphia+Eagles+when:1d&hl=en-US&gl=US&ceid=US:en', team: 'eagles', name: 'Eagles' },
    { url: 'https://news.google.com/rss/search?q=Philadelphia+Phillies+when:1d&hl=en-US&gl=US&ceid=US:en', team: 'phillies', name: 'Phillies' },
    { url: 'https://news.google.com/rss/search?q=Philadelphia+76ers+OR+Sixers+when:1d&hl=en-US&gl=US&ceid=US:en', team: 'sixers', name: 'Sixers' },
    { url: 'https://news.google.com/rss/search?q=Philadelphia+Flyers+when:1d&hl=en-US&gl=US&ceid=US:en', team: 'flyers', name: 'Flyers' },
    { url: 'https://news.google.com/rss/search?q=Philadelphia+Union+MLS+when:1d&hl=en-US&gl=US&ceid=US:en', team: 'union', name: 'Union' },
    // College
    { url: 'https://news.google.com/rss/search?q=Temple+Owls+football+OR+basketball+when:1d&hl=en-US&gl=US&ceid=US:en', team: 'college', name: 'Temple' },
    { url: 'https://news.google.com/rss/search?q=Villanova+Wildcats+basketball+when:1d&hl=en-US&gl=US&ceid=US:en', team: 'college', name: 'Villanova' },
    { url: 'https://news.google.com/rss/search?q=Penn+Quakers+sports+when:1d&hl=en-US&gl=US&ceid=US:en', team: 'college', name: 'Penn' },
    // eSports
    { url: 'https://news.google.com/rss/search?q=Philadelphia+Fusion+Overwatch+when:1d&hl=en-US&gl=US&ceid=US:en', team: 'esports', name: 'Fusion' },
    { url: 'https://news.google.com/rss/search?q=esports+tournament+news+when:1d&hl=en-US&gl=US&ceid=US:en', team: 'esports', name: 'eSports' }
];

// Known reputable sports sources (for scoring bonus)
const REPUTABLE_SOURCES = new Set([
    'ESPN', 'ESPN.com',
    'NBC Sports', 'NBC Sports Philadelphia',
    'CBS Sports',
    'The Athletic',
    'Philadelphia Inquirer',
    'Philly.com',
    'Bleacher Report',
    'Sports Illustrated',
    'Yahoo Sports',
    'NFL.com', 'MLB.com', 'NBA.com', 'NHL.com',
    'Pro Football Talk',
    'Crossing Broad',
    'PhillyVoice'
]);

/**
 * Parse RSS XML and extract items (simple regex-based parser)
 */
function parseRSS(xml) {
    const items = [];
    const itemMatches = xml.match(/<item[^>]*>[\s\S]*?<\/item>/gi) || [];

    for (const itemXml of itemMatches.slice(0, 15)) {
        const title = extractTag(itemXml, 'title');
        const link = extractTag(itemXml, 'link') || extractTag(itemXml, 'guid');
        const description = extractTag(itemXml, 'description');
        const pubDate = extractTag(itemXml, 'pubDate');
        const source = extractTag(itemXml, 'source');

        if (title && link) {
            items.push({
                title: cleanText(title),
                sourceUrl: link,
                description: cleanText(description)?.slice(0, 300),
                publishedAt: pubDate ? new Date(pubDate) : null,
                originalSource: cleanText(source)
            });
        }
    }

    return items;
}

function extractTag(xml, tagName) {
    const regex = new RegExp(`<${tagName}[^>]*><!\\[CDATA\\[([\\s\\S]*?)\\]\\]><\\/${tagName}>|<${tagName}[^>]*>([\\s\\S]*?)<\\/${tagName}>`, 'i');
    const match = xml.match(regex);
    return match ? (match[1] || match[2])?.trim() : null;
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
 * Fetch Philadelphia sports news from Google News RSS
 * @returns {Promise<Array>} Normalized content items
 */
export async function fetchGoogleNews() {
    const items = [];
    const seenUrls = new Set();

    for (const { url, team, name } of NEWS_FEEDS) {
        try {
            const res = await fetch(url, {
                headers: {
                    'User-Agent': 'PhillySports/1.0 (+https://phillysports.com)'
                }
            });

            if (!res.ok) {
                console.error(`Google News fetch error for ${name}: HTTP ${res.status}`);
                continue;
            }

            const xml = await res.text();
            const feedItems = parseRSS(xml);

            for (const item of feedItems) {
                // Skip duplicates
                if (seenUrls.has(item.sourceUrl)) continue;
                seenUrls.add(item.sourceUrl);

                // Skip if no valid date
                if (!item.publishedAt || isNaN(item.publishedAt.getTime())) continue;

                // Check if from a reputable source
                const isReputable = item.originalSource ?
                    REPUTABLE_SOURCES.has(item.originalSource) : false;

                items.push({
                    source: 'google-news',
                    sourceName: item.originalSource || 'Google News',
                    sourceLogoUrl: `https://news.google.com/favicon.ico`,
                    sourceUrl: item.sourceUrl,
                    title: item.title,
                    description: item.description,
                    thumbnail: null, // Google News RSS doesn't include thumbnails
                    author: null,
                    publishedAt: item.publishedAt,
                    teams: [team],
                    type: 'article',
                    // Google News-specific metadata for scoring
                    originalSource: item.originalSource,
                    isReputableSource: isReputable
                });
            }
        } catch (error) {
            console.error(`Google News fetch error for ${name}:`, error.message);
        }
    }

    console.log(`[Google News] Fetched ${items.length} items from ${NEWS_FEEDS.length} feeds`);
    return items;
}
