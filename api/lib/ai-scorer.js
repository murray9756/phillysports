/**
 * AI Content Scorer
 * Uses Claude API to score content quality and filter out junk
 */

import Anthropic from '@anthropic-ai/sdk';

const SCORING_PROMPT = `You are a content curator for PhillySports.com, a Philadelphia sports fan community website.

Your job is to score each piece of content on a scale of 0-100 for publishing on the site. The site covers:
- Philadelphia Eagles (NFL)
- Philadelphia Phillies (MLB)
- Philadelphia 76ers/Sixers (NBA)
- Philadelphia Flyers (NHL)
- Philadelphia Union (MLS)
- Philadelphia Fusion (Overwatch League eSports)
- Local college teams (Temple Owls, Villanova Wildcats, Penn Quakers)
- General eSports news (League of Legends, Valorant, Rocket League, etc.)

## Scoring Criteria (0-100 total)

**Relevance (0-25 points):**
- Is it about Philadelphia sports teams or players?
- Current or former Philly athletes count
- eSports news (even general) is relevant for the eSports section
- General NFL/MLB/NBA/NHL news without Philly connection = low relevance

**Quality (0-25 points):**
- Original reporting, analysis, or highlights
- Breaking news or insider information
- Well-written and informative

**Engagement (0-25 points):**
- Will Philly sports fans find this interesting?
- Trade rumors, game recaps, player updates = high engagement
- Generic stats or minor news = lower engagement

**Trust (0-25 points):**
- Reputable source (ESPN, NBC Sports, local papers, official team accounts)
- Local Philly sports blogs are HIGHLY trusted: Crossing Broad, Bleeding Green Nation, The Good Phight, Liberty Ballers, Broad Street Hockey, PhillyVoice, Brotherly Game
- No spam, promotional content, or low-quality aggregation

## AUTOMATIC REJECTION (score = 0)

You MUST give a score of 0 and reject these:
- Gambling, betting, or sportsbook advertisements/promotions
- DraftKings, FanDuel, BetMGM promotional content
- "Best odds", "betting lines", "prop bets" promotional articles
- Clickbait headlines ("You won't believe...", "SHOCKING...")
- Spam or promotional content
- Content not about Philadelphia sports
- Low-effort aggregation with no original content

## Response Format

Respond with a valid JSON array ONLY, no other text:
[
  {"index": 0, "score": 75, "reason": "Quality Eagles trade analysis from ESPN"},
  {"index": 1, "score": 0, "rejected": true, "reason": "Gambling promotion (DraftKings)"},
  {"index": 2, "score": 82, "reason": "Breaking news about Phillies roster move"}
]

## Content to Score

`;

/**
 * Score a batch of content items using Claude
 * @param {Array} items - Content items to score
 * @returns {Promise<Array>} Scores for each item
 */
export async function scoreContent(items) {
    const apiKey = process.env.ANTHROPIC_API_KEY;
    if (!apiKey) {
        console.error('[AI Scorer] No ANTHROPIC_API_KEY configured');
        // Return neutral scores so content still flows (manual review can catch issues)
        return items.map((_, i) => ({ index: i, score: 50, reason: 'AI scoring unavailable' }));
    }

    const client = new Anthropic({ apiKey });

    // Format items for the prompt
    const itemsText = items.map((item, i) => {
        const source = item.sourceName || item.source || 'Unknown';
        const title = item.title || 'No title';
        const desc = (item.description || '').slice(0, 150);
        const team = Array.isArray(item.teams) ? item.teams.join(', ') : '';
        return `[${i}] Source: ${source} | Team: ${team}\nTitle: "${title}"\nDescription: ${desc || 'None'}`;
    }).join('\n\n');

    try {
        const response = await client.messages.create({
            model: 'claude-sonnet-4-20250514',
            max_tokens: 2048,
            messages: [{
                role: 'user',
                content: SCORING_PROMPT + itemsText
            }]
        });

        // Extract JSON from response
        const text = response.content[0]?.text || '[]';

        // Parse JSON - handle potential markdown code blocks
        let jsonStr = text;
        const jsonMatch = text.match(/```(?:json)?\s*([\s\S]*?)```/);
        if (jsonMatch) {
            jsonStr = jsonMatch[1].trim();
        }

        const scores = JSON.parse(jsonStr);

        // Validate response structure
        if (!Array.isArray(scores)) {
            console.error('[AI Scorer] Invalid response format - expected array');
            return items.map((_, i) => ({ index: i, score: 50, reason: 'Scoring error' }));
        }

        return scores;
    } catch (error) {
        console.error('[AI Scorer] API error:', error.message);
        // Return neutral scores on error
        return items.map((_, i) => ({ index: i, score: 50, reason: 'Scoring error: ' + error.message }));
    }
}

/**
 * Score a single item (wrapper for batch scoring)
 */
export async function scoreSingleItem(item) {
    const scores = await scoreContent([item]);
    return scores[0] || { index: 0, score: 50, reason: 'Unknown' };
}

/**
 * Check if a score passes the publishing threshold
 */
export function shouldPublish(score, threshold = 60) {
    return score.score >= threshold && !score.rejected;
}
