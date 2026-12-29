/**
 * Local Philadelphia Sports Blogs RSS Fetcher
 * Direct RSS feeds from key local blogs for comprehensive coverage
 */

// Local Philly sports blog RSS feeds
const BLOG_FEEDS = [
    // Independent local blogs
    {
        url: 'https://www.crossingbroad.com/feed',
        name: 'Crossing Broad',
        teams: ['eagles', 'phillies', 'sixers', 'flyers'],
        logo: 'https://www.crossingbroad.com/favicon.ico'
    },
    {
        url: 'https://www.phillyvoice.com/feed/',
        name: 'PhillyVoice',
        teams: ['eagles', 'phillies', 'sixers', 'flyers'],
        logo: 'https://www.phillyvoice.com/favicon.ico'
    },

    // SB Nation team blogs
    {
        url: 'https://www.bleedinggreennation.com/rss/index.xml',
        name: 'Bleeding Green Nation',
        teams: ['eagles'],
        logo: 'https://cdn.vox-cdn.com/community_logos/42399/BGNv3.png'
    },
    {
        url: 'https://www.thegoodphight.com/rss/index.xml',
        name: 'The Good Phight',
        teams: ['phillies'],
        logo: 'https://cdn.vox-cdn.com/community_logos/42475/the_good_phight_full.png'
    },
    {
        url: 'https://www.libertyballers.com/rss/index.xml',
        name: 'Liberty Ballers',
        teams: ['sixers'],
        logo: 'https://cdn.vox-cdn.com/community_logos/42453/lb-full.0.png'
    },
    {
        url: 'https://www.broadstreethockey.com/rss/index.xml',
        name: 'Broad Street Hockey',
        teams: ['flyers'],
        logo: 'https://cdn.vox-cdn.com/community_logos/42393/bsh_logo_full.png'
    },

    // NBC Sports Philly
    {
        url: 'https://www.nbcsportsphiladelphia.com/feed/',
        name: 'NBC Sports Philadelphia',
        teams: ['eagles', 'phillies', 'sixers', 'flyers'],
        logo: 'https://www.nbcsportsphiladelphia.com/favicon.ico'
    },

    // Union coverage
    {
        url: 'https://www.brotherlygame.com/rss/index.xml',
        name: 'Brotherly Game',
        teams: ['union'],
        logo: 'https://cdn.vox-cdn.com/community_logos/42415/BG_Full.png'
    },

    // College
    {
        url: 'https://www.vuhoops.com/rss/index.xml',
        name: 'VU Hoops',
        teams: ['college'],
        logo: 'https://cdn.vox-cdn.com/community_logos/42513/VUHoops_Full.png'
    }
];

// Skip posts older than 48 hours (blogs may post less frequently)
const MAX_AGE_MS = 48 * 60 * 60 * 1000;

/**
 * Parse RSS/Atom XML and extract items
 */
function parseRSS(xml, feedInfo) {
    const items = [];
    const now = Date.now();

    // Try RSS 2.0 format first
    let itemMatches = xml.match(/<item[^>]*>[\s\S]*?<\/item>/gi) || [];

    // Fall back to Atom format
    if (!itemMatches.length) {
        itemMatches = xml.match(/<entry[^>]*>[\s\S]*?<\/entry>/gi) || [];
    }

    for (const itemXml of itemMatches.slice(0, 10)) {
        try {
            // Extract fields (handle both RSS and Atom)
            const title = extractTag(itemXml, 'title');
            const link = extractTag(itemXml, 'link') || extractAttr(itemXml, 'link', 'href');
            const description = extractTag(itemXml, 'description') || extractTag(itemXml, 'summary') || extractTag(itemXml, 'content');
            const pubDate = extractTag(itemXml, 'pubDate') || extractTag(itemXml, 'published') || extractTag(itemXml, 'updated');
            const author = extractTag(itemXml, 'author') || extractTag(itemXml, 'dc:creator');

            if (!title || !link) continue;

            // Parse date
            const publishedAt = pubDate ? new Date(pubDate) : null;
            if (!publishedAt || isNaN(publishedAt.getTime())) continue;

            // Skip old posts
            const postAge = now - publishedAt.getTime();
            if (postAge > MAX_AGE_MS) continue;

            // Try to extract thumbnail from content/description
            let thumbnail = null;
            const imgMatch = (description || '').match(/<img[^>]+src=["']([^"']+)["']/i);
            if (imgMatch && imgMatch[1]) {
                thumbnail = imgMatch[1].replace(/&amp;/g, '&');
            }

            // Also check for media:thumbnail or media:content
            const mediaMatch = itemXml.match(/<media:(?:thumbnail|content)[^>]+url=["']([^"']+)["']/i);
            if (!thumbnail && mediaMatch) {
                thumbnail = mediaMatch[1].replace(/&amp;/g, '&');
            }

            // Check for enclosure (common in podcasts/media)
            const enclosureMatch = itemXml.match(/<enclosure[^>]+url=["']([^"']+)["']/i);
            if (!thumbnail && enclosureMatch && enclosureMatch[1].match(/\.(jpg|jpeg|png|gif|webp)/i)) {
                thumbnail = enclosureMatch[1];
            }

            items.push({
                source: 'local-blog',
                sourceName: feedInfo.name,
                sourceLogoUrl: feedInfo.logo,
                sourceUrl: cleanText(link),
                title: cleanText(title),
                description: cleanText(description)?.slice(0, 300) || null,
                thumbnail: thumbnail,
                author: cleanText(author),
                publishedAt: publishedAt,
                teams: feedInfo.teams,
                type: 'article',
                isLocalBlog: true
            });
        } catch (e) {
            // Skip malformed entries
            continue;
        }
    }

    return items;
}

function extractTag(xml, tagName) {
    // Handle CDATA
    const cdataRegex = new RegExp(`<${tagName}[^>]*><!\\[CDATA\\[([\\s\\S]*?)\\]\\]><\\/${tagName}>`, 'i');
    const cdataMatch = xml.match(cdataRegex);
    if (cdataMatch) return cdataMatch[1].trim();

    // Handle regular content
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
 * Fetch articles from local Philadelphia sports blogs
 * @returns {Promise<Array>} Normalized content items
 */
export async function fetchLocalBlogs() {
    const items = [];
    const seenUrls = new Set();
    let successCount = 0;
    let failCount = 0;

    for (const feed of BLOG_FEEDS) {
        try {
            const res = await fetch(feed.url, {
                headers: {
                    'User-Agent': 'PhillySports/1.0 (+https://phillysports.com)',
                    'Accept': 'application/rss+xml, application/xml, text/xml, application/atom+xml'
                },
                signal: AbortSignal.timeout(10000) // 10 second timeout
            });

            if (!res.ok) {
                console.error(`[Local Blogs] ${feed.name}: HTTP ${res.status}`);
                failCount++;
                continue;
            }

            const xml = await res.text();
            const feedItems = parseRSS(xml, feed);

            for (const item of feedItems) {
                // Skip duplicates
                if (seenUrls.has(item.sourceUrl)) continue;
                seenUrls.add(item.sourceUrl);
                items.push(item);
            }

            successCount++;
        } catch (error) {
            console.error(`[Local Blogs] ${feed.name}:`, error.message);
            failCount++;
        }

        // Small delay between requests
        await new Promise(r => setTimeout(r, 100));
    }

    console.log(`[Local Blogs] Fetched ${items.length} items from ${successCount}/${BLOG_FEEDS.length} feeds (${failCount} failed)`);
    return items;
}

/**
 * Get list of configured blog feeds
 */
export function getBlogFeeds() {
    return BLOG_FEEDS.map(f => ({ name: f.name, url: f.url, teams: f.teams }));
}
