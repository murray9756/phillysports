/**
 * Collection API
 * GET /api/cards - Get collection index
 * GET /api/cards?mine=1 - The signed-in member's own cards in every review state (?page=2 for more than 500)
 * POST /api/cards - Create a new item (authenticated)
 */

import { ObjectId } from 'mongodb';
import { getCollection } from '../lib/mongodb.js';
import { authenticate } from '../lib/auth.js';
import { ITEM_TYPES, getTypeLabel, getTypeIcon } from '../lib/item-types.js';
import { checkFields, isApproved, itemType, readAnyCard, readCardSafely } from './_lib/record.js';
import { readListing } from './_lib/listing.js';
import { createStats } from './_lib/stats.js';
import { isPhilly } from './_lib/philly.js';
import { EVIDENCE_PROJECTION, withEstimate } from './_lib/estimate.js';
import { hasRoomForCard, MAX_CARDS_PER_MEMBER, withinLimit } from './_lib/limits.js';
import { cardsOf } from './_lib/owner.js';
import { priceContextEnabled } from './_lib/price-context.js';
import { identifyEnabled } from './_lib/later.js';
import { hiddenByModerator, newReview, ownerReview, reviewRequired } from './_lib/review.js';

const MAX_PAGE_SIZE = 500; // cards in one answer
const MAX_CARDS = 10000; // cards a list goes through in total
const ADVICE_STATUSES = ['graded', 'not-graded', 'should-grade'];
const POPULARITY_LEVELS = ['low', 'moderate', 'high', 'very high'];
const TREND_DIRECTIONS = ['up', 'flat', 'down'];

// Fields to include in the index (lightweight for gallery)
const INDEX_PROJECTION = {
    id: 1,
    type: 1,
    title: 1,
    subtitle: 1,
    attributes: 1,
    ...EVIDENCE_PROJECTION,
    listing: 1,
    hidden: 1,
    'review.state': 1,
    images: 1,
    added: 1,
    updatedAt: 1,
    ownerId: 1,
    ownerUsername: 1,
    tags: 1,
    isPhillySports: 1
};

/** Row of the list, from a card in the form of readCard() */
function cardToIndexItem(card) {
    const a = card.attributes || {};
    const g = a.grading || a.authentication || {};
    const v = card.valuation?.current || {};

    // Get players from various possible fields
    const players = (a.players || []).map(p => p.name);
    if (a.player && !players.length) players.push(a.player);
    if (a.signedBy?.length) players.push(...a.signedBy.map(p => p.name));

    // Get year from various possible fields
    const year = a.year || (a.eventDate ? new Date(a.eventDate).getFullYear() : null)
                 || (a.publishDate ? new Date(a.publishDate).getFullYear() : null);

    return {
        id: card.id,
        type: card.type,
        typeLabel: getTypeLabel(card.type),
        typeIcon: getTypeIcon(card.type),
        t: card.title,
        st: card.subtitle || '',
        sport: a.sport,
        year: year,
        set: a.set,
        num: a.cardNumber,
        pl: players,
        team: a.team || (a.players?.[0]?.team) || null,
        gr: g.graded ? { c: g.company || 'Graded', g: g.grade ?? null } : null,
        gs: g.graded || g.authenticated ? 'graded' : oneOf(ADVICE_STATUSES, card.gradingAdvice?.status, 'not-graded'),
        pop: oneOf(POPULARITY_LEVELS, v.popularity?.level, 'unknown'),
        tr: oneOf(TREND_DIRECTIONS, v.trend?.direction, 'unknown'),
        venue: a.venue || null,
        f: buildFlags(a, card.type),
        v: v.mid || null,
        vl: v.low || null,
        vh: v.high || null,
        cur: v.currency || 'USD',
        ls: card.listing.status,
        ask: card.listing.askingPriceCents, // cents
        oto: card.listing.openToOffers,
        img: card.images?.front?.renditions?.sm || card.images?.front?.url || null,
        w: card.images?.front?.renditions?.w || 400,
        h: card.images?.front?.renditions?.h || 560,
        added: card.added,
        ownerId: card.ownerId,
        ownerUsername: card.ownerUsername,
        philly: isPhilly(card),
        qty: a.quantity || 1,
        q: buildSearchText(card)
    };
}

const oneOf = (allowed, value, fallback) => (allowed.includes(value) ? value : fallback);

function buildFlags(a, type) {
    const flags = [];

    // Card-specific flags
    if (a.rookie) flags.push('rookie');
    if (a.autograph?.present) flags.push('auto');
    if (a.relic?.present) flags.push('relic');
    if (a.serial?.numbered) flags.push('numbered');
    if (a.insert) flags.push('insert');
    if (a.parallel) flags.push('parallel');
    if (a.grading?.graded) flags.push('graded');

    // Other item type flags
    if (a.signed) flags.push('signed');
    if (a.gameWorn) flags.push('game-worn');
    if (a.gameUsed) flags.push('game-used');
    if (a.authentication?.authenticated) flags.push('authenticated');
    if (a.framed) flags.push('framed');
    if (a.stadiumGiveaway) flags.push('giveaway');
    if (a.inBox) flags.push('in-box');

    return flags;
}

function buildSearchText(card) {
    const a = card.attributes || {};
    const parts = [
        card.title,
        card.subtitle,
        card.type,
        ...(a.players || []).map(p => p.name),
        ...(a.signedBy || []).map(p => p.name),
        a.player,
        a.set,
        a.team,
        a.teams,
        a.sport,
        a.cardNumber,
        a.eventName,
        a.venue,
        a.publicationName,
        a.headline,
        a.manufacturer,
        a.equipmentType,
        a.category
    ].filter(v => v && ['string', 'number'].includes(typeof v));
    return parts.join(' ').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim().slice(0, 1000);
}

/** Whole number from the address, kept between 1 and max */
function pageNumber(value, fallback, max) {
    const n = typeof value === 'string' ? parseInt(value, 10) : NaN;
    return Number.isNaN(n) ? fallback : Math.min(Math.max(n, 1), max);
}

/** Own cards as rows of the list, with `rs` (review state) and `why` (reason of a refusal). The page adds them to "My Cards". */
async function listOwnCards(req, res, cards) {
    res.setHeader('Cache-Control', 'private, no-store');
    const user = await authenticate(req);
    if (!user) {
        return res.status(401).json({ error: 'Authentication required' });
    }
    const projection = { ...INDEX_PROJECTION, hiddenInfo: 1, 'review.edit': 1, 'review.draft': 1, 'review.reason': 1 };
    // in parts like the list: imported collections are larger than what a member may add by hand
    const page = pageNumber(req.query.page, 1, Math.ceil(MAX_CARDS / MAX_PAGE_SIZE));
    const items = [];
    let seen = 0;
    for await (const doc of cards.find(cardsOf(user.userId), { projection }).sort({ _id: -1 }).skip((page - 1) * MAX_PAGE_SIZE).limit(MAX_PAGE_SIZE + 1)) {
        if (++seen > MAX_PAGE_SIZE) break;
        if (doc.hidden === true && !hiddenByModerator(doc)) continue;
        const row = readAnyCard(doc, card => cardToIndexItem(withEstimate(card)));
        const { state, reason } = ownerReview(doc);
        if (row) items.push({ ...row, rs: state, why: reason });
    }
    return res.status(200).json({ items, page: { next: seen > MAX_PAGE_SIZE && page * MAX_PAGE_SIZE < MAX_CARDS ? page + 1 : null } });
}

export default async function handler(req, res) {
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');
    res.setHeader('Access-Control-Allow-Credentials', 'true');

    if (req.method === 'OPTIONS') {
        return res.status(200).end();
    }

    try {
        const cards = await getCollection('cards');

        if (req.method === 'GET') {
            if (req.query.mine === '1') return await listOwnCards(req, res, cards);

            // Admin mode - show ALL cards including pending/hidden
            let adminMode = false;
            if (req.query.admin === '1') {
                const user = await authenticate(req);
                if (user) {
                    const users = await getCollection('users');
                    const admin = await users.findOne({ _id: new ObjectId(user.userId) });
                    adminMode = admin?.isAdmin === true;
                }
            }

            // Get collection index
            const { owner, sport } = req.query;
            if ([owner, sport].some(v => v !== undefined && (typeof v !== 'string' || v.length > 80))) {
                return res.status(400).json({ error: 'Invalid filter' });
            }
            const limit = pageNumber(req.query.limit, MAX_PAGE_SIZE, MAX_PAGE_SIZE);
            const page = pageNumber(req.query.page, 1, Math.ceil(MAX_CARDS / limit));

            const filter = {};
            if (owner) filter.ownerUsername = owner;
            if (sport) filter['attributes.sport'] = sport;

            // Cards are read one by one. The first page goes on past its own cards to add up the totals of ALL cards;
            // the others only read their part. Sorted by _id: always indexed, so a sort never runs out of memory
            // (the page sorts for display).
            const stats = page === 1 ? createStats() : null;
            const most = stats ? MAX_CARDS : limit;
            const cursor = cards
                .find(filter, { projection: INDEX_PROJECTION })
                .sort({ _id: -1 })
                .skip((page - 1) * limit)
                .limit(most + 1);

            const items = [];
            let seen = 0;
            let skipped = 0;
            for await (const doc of cursor) {
                if (++seen > most) break;
                if (!adminMode && (doc?.hidden === true || !isApproved(doc))) continue;
                const item = readCardSafely(doc, card => {
                    const row = cardToIndexItem(withEstimate(card));
                    stats?.add(row, card.updatedAt);
                    return row;
                });
                if (!item) skipped++;
                else if (seen <= limit) items.push(item);
            }

            const more = seen > limit;
            const reachable = page * limit < MAX_CARDS;
            const pages = {
                page,
                limit,
                next: more && reachable ? page + 1 : null,
                capped: stats ? seen > MAX_CARDS : more && !reachable, // more cards exist than a list shows
                skipped
            };

            // Build types response from ITEM_TYPES
            const typesResponse = {};
            for (const [key, def] of Object.entries(ITEM_TYPES)) {
                typesResponse[key] = {
                    label: def.label,
                    icon: def.icon,
                    facets: def.facets.map(f => {
                        const facetDef = {
                            sport: { key: 'sport', label: 'Sport', kind: 'value' },
                            year: { key: 'year', label: 'Year', kind: 'range' },
                            decade: { key: 'decade', label: 'Decade', kind: 'decade' },
                            set: { key: 'set', label: 'Set', kind: 'value' },
                            player: { key: 'player', label: 'Player', kind: 'value' },
                            team: { key: 'team', label: 'Team', kind: 'value' },
                            grader: { key: 'grader', label: 'Grader', kind: 'value' },
                            grade: { key: 'grade', label: 'Grade', kind: 'range' },
                            flags: { key: 'flags', label: 'Features', kind: 'flags' },
                            value: { key: 'value', label: 'Value', kind: 'range' },
                            venue: { key: 'venue', label: 'Venue', kind: 'value' },
                            gs: { key: 'gs', label: 'Grading', kind: 'value' }
                        };
                        return facetDef[f] || { key: f, label: f, kind: 'value' };
                    }),
                    sorts: ['value', 'year', 'player', 'set', 'addedAt', 'grade'],
                    attributes: def.attributes
                };
            }

            return res.status(200).json({
                schemaVersion: 1,
                generatedAt: stats ? stats.newest() : new Date().toISOString(), // when the newest card was changed
                site: {
                    title: 'Sports Collection',
                    baseUrl: 'https://phillysports.com/cards/',
                    currency: 'USD',
                    showValues: 'all',
                    features: { priceContext: priceContextEnabled(), aiIdentify: identifyEnabled() }
                },
                types: typesResponse,
                ...(stats ? { stats: stats.result() } : {}),
                page: pages,
                items
            });
        }

        if (req.method === 'POST') {
            // Create new item (authenticated)
            const user = await authenticate(req);
            if (!user) {
                return res.status(401).json({ error: 'Authentication required' });
            }

            const itemData = req.body;
            if (!itemData || !itemData.title) {
                return res.status(400).json({ error: 'Title is required' });
            }

            // Validate item type
            const type = itemType(itemData.type || 'card');
            if (!type) {
                return res.status(400).json({
                    error: 'Invalid item type',
                    validTypes: Object.keys(ITEM_TYPES)
                });
            }

            const { fields, problems } = checkFields(itemData, type);
            if (problems.length) {
                return res.status(400).json({ error: problems[0], problems });
            }

            const userId = user._id?.toString() || user.userId;
            if (!await withinLimit(res, 'create', userId)) return;
            if (!await hasRoomForCard(cards, userId)) {
                return res.status(403).json({ error: `You have reached the limit of ${MAX_CARDS_PER_MEMBER} cards` });
            }

            // Generate ID
            const datePrefix = new Date().toISOString().slice(0, 10).replace(/-/g, '');
            const randomSuffix = Math.random().toString(36).slice(2, 10);
            const id = `${datePrefix}-${randomSuffix}`;

            const item = {
                schemaVersion: 1,
                id,
                type,
                title: fields.title,
                subtitle: fields.subtitle || '',
                tags: fields.tags || [],
                publicNotes: fields.publicNotes || '',
                attributes: fields.attributes || {},
                images: null,
                added: new Date().toISOString().slice(0, 10),
                updatedAt: new Date().toISOString(),
                valuation: null,
                listing: fields.listing || readListing(),
                ownerId: userId,
                ownerUsername: user.username,
                ownerDisplayName: user.displayName || user.username
            };

            item.isPhillySports = isPhilly(item);
            if (reviewRequired()) item.review = newReview(item.updatedAt);

            await cards.insertOne(item);

            return res.status(201).json({
                success: true,
                item: { ...item, review: ownerReview(item) }
            });
        }

        return res.status(405).json({ error: 'Method not allowed' });

    } catch (error) {
        console.error('Cards API error:', error);
        return res.status(500).json({ error: 'Internal server error' });
    }
}
