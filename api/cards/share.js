/**
 * Share page of a card
 * GET /cards/c/<id>/ (vercel.json sends it to /api/cards/share?id=<id>)
 *
 * For link previews: title, a line of text and the picture in the page head. Visitors are sent on to the card in the app.
 * Made from the database, for every card. A card that does not exist and one that is hidden get the same answer.
 */

import { getCollection } from '../lib/mongodb.js';
import { plainId, readCardSafely } from './_lib/record.js';
import { withEstimate } from './_lib/estimate.js';

const SITE = 'https://phillysports.com';
const OFFERS = { 'for-sale': 'For sale', 'for-trade': 'For trade', 'sale-or-trade': 'For sale or trade' };

const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const usd = (n) => `$${n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

/** Full address of a photo, or null */
function absolute(address) {
    if (!address) return null;
    if (/^https:\/\//i.test(address)) return address;
    if (address.startsWith('img/')) return `${SITE}/cards/${address}`;
    return /^\/[^/]/.test(address) ? SITE + address : null;
}

function describe(card) {
    const { status, askingPriceCents } = card.listing;
    const v = card.valuation?.current;
    const parts = [];
    if (OFFERS[status]) parts.push(OFFERS[status] + (askingPriceCents ? `, asking price ${usd(askingPriceCents / 100)}` : ''));
    if (v?.mid) parts.push(`Est. value ${v.low === v.high ? usd(v.mid) : `${usd(v.low)}–${usd(v.high)}`}`);
    return [...parts, 'Trading Cards'].join(' · ');
}

const page = ({ title, head = '', body }) => `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex, nofollow">
<title>${esc(title)} | Trading Cards</title>
${head}<link rel="icon" type="image/png" href="/logo.png">
<link rel="stylesheet" href="/css/theme-vintage.css">
<link rel="stylesheet" href="/css/body-theme.css">
<style>
main { max-width: 480px; margin: 0 auto; padding: 1.5rem; text-align: center; }
h1 { margin-bottom: 1rem; font-size: 1.5rem; line-height: 1.3; overflow-wrap: anywhere; }
img { max-width: 100%; height: auto; }
.open { display: inline-block; margin-top: 1rem; padding: .75rem 1.5rem; border-radius: 4px; background: #8b0000; color: #fff; font-weight: 600; }
</style>
</head>
<body class="ps-theme">
<main>
<p><a href="/cards/">Trading Cards</a></p>
${body}
</main>
</body>
</html>
`;

function cardPage(card) {
    const images = card.images || {};
    const front = images.front?.renditions;
    const photo = absolute(front?.md);
    const preview = absolute(images.og) || absolute(front?.lg) || `${SITE}/logo.png`;
    const own = `${SITE}/cards/c/${card.id}/`;
    const app = `/cards/#/c/${card.id}`;
    const text = describe(card);
    const meta = [
        ['name', 'description', text],
        ['property', 'og:type', 'website'], ['property', 'og:site_name', 'PhillySports.com'], ['property', 'og:url', own],
        ['property', 'og:title', card.title], ['property', 'og:description', text], ['property', 'og:image', preview], ['property', 'og:image:alt', card.title],
        ['name', 'twitter:card', 'summary_large_image'], ['name', 'twitter:title', card.title], ['name', 'twitter:description', text], ['name', 'twitter:image', preview]
    ];
    return page({
        title: card.title,
        head: `${meta.map(([kind, name, value]) => `<meta ${kind}="${name}" content="${esc(value)}">\n`).join('')}<link rel="canonical" href="${esc(own)}">
<meta http-equiv="refresh" content="0; url=${esc(app)}">
`,
        body: `<h1>${esc(card.title)}</h1>
<p>${esc(text)}</p>
${photo ? `<p><img src="${esc(photo)}" alt="${esc(card.title)}"></p>\n` : ''}<p><a class="open" href="${esc(app)}">View this card</a></p>`
    });
}

const NOT_FOUND = page({ title: 'Card not found', body: '<h1>Card not found</h1>\n<p>This card is not in the collection (it may have been removed).</p>' });
const FAILED = page({ title: 'Not available', body: '<h1>This page is not available at the moment</h1>\n<p>Please try again later.</p>' });

export default async function handler(req, res) {
    if (req.method !== 'GET' && req.method !== 'HEAD') {
        return res.status(405).json({ error: 'Method not allowed' });
    }

    const send = (status, html) => {
        res.setHeader('Content-Type', 'text/html; charset=utf-8');
        res.setHeader('X-Content-Type-Options', 'nosniff');
        res.setHeader('X-Robots-Tag', 'noindex, nofollow');
        res.setHeader('Content-Security-Policy', "default-src 'none'; img-src https: 'self'; style-src 'self' 'unsafe-inline'; base-uri 'none'; form-action 'none'");
        res.setHeader('Cache-Control', 'no-cache');
        return res.status(status).end(html);
    };

    try {
        const cardId = plainId(req.query.id);
        if (!cardId) return send(404, NOT_FOUND);
        const cards = await getCollection('cards');
        const doc = await cards.findOne({ id: cardId });
        const card = doc && readCardSafely(doc, withEstimate);
        return card ? send(200, cardPage(card)) : send(404, NOT_FOUND);
    } catch (error) {
        console.error('Card share page error:', error);
        return send(500, FAILED);
    }
}
