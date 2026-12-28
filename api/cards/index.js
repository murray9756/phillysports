/**
 * Collection API
 * GET /api/cards - Get collection index
 * POST /api/cards - Create a new item (authenticated)
 */

import { getCollection } from '../lib/mongodb.js';
import { authenticate } from '../lib/auth.js';
import { ITEM_TYPES, getTypeLabel, getTypeIcon } from '../lib/item-types.js';

// Fields to include in the index (lightweight for gallery)
const INDEX_PROJECTION = {
    _id: 0,
    id: 1,
    type: 1,
    title: 1,
    subtitle: 1,
    'attributes.sport': 1,
    'attributes.year': 1,
    'attributes.set': 1,
    'attributes.cardNumber': 1,
    'attributes.players': 1,
    'attributes.team': 1,
    'attributes.grading': 1,
    'attributes.condition': 1,
    'attributes.quantity': 1,
    'valuation.current': 1,
    images: 1,
    added: 1,
    ownerId: 1,
    ownerUsername: 1,
    tags: 1,
    isPhillySports: 1
};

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
        gr: g.graded ? { c: g.company, g: g.grade } : null,
        gs: g.graded || g.authenticated ? 'graded' : 'not-graded',
        f: buildFlags(a, card.type),
        v: v.mid || null,
        vl: v.low || null,
        vh: v.high || null,
        cur: v.currency || 'USD',
        img: card.images?.front?.renditions?.sm || card.images?.front?.url || null,
        w: card.images?.front?.renditions?.w || 400,
        h: card.images?.front?.renditions?.h || 560,
        added: card.added,
        ownerId: card.ownerId,
        ownerUsername: card.ownerUsername,
        philly: card.isPhillySports || false,
        qty: a.quantity || 1,
        q: buildSearchText(card)
    };
}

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
    ].filter(Boolean);
    return parts.join(' ').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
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
            // Get collection index
            const { owner, sport, limit = 5000 } = req.query;

            const filter = {};
            if (owner) filter.ownerUsername = owner;
            if (sport) filter['attributes.sport'] = sport;

            const cardDocs = await cards
                .find(filter, { projection: INDEX_PROJECTION })
                .sort({ added: -1 })
                .limit(parseInt(limit))
                .toArray();

            const items = cardDocs.map(cardToIndexItem);

            // Compute stats from ALL items in collection (not just the limited result)
            // Use totalValue if available (for multi-quantity items), otherwise mid
            const allStats = await cards.aggregate([
                { $match: filter },
                {
                    $group: {
                        _id: null,
                        entries: { $sum: 1 },
                        // Total cards = sum of quantities (default 1)
                        count: { $sum: { $ifNull: ['$attributes.quantity', 1] } },
                        valued: {
                            $sum: { $cond: [{ $gt: ['$valuation.current.mid', 0] }, 1, 0] }
                        },
                        // Use totalValue if set, otherwise mid * quantity
                        total: {
                            $sum: {
                                $ifNull: [
                                    '$valuation.current.totalValue',
                                    { $multiply: [
                                        { $ifNull: ['$valuation.current.mid', 0] },
                                        { $ifNull: ['$attributes.quantity', 1] }
                                    ]}
                                ]
                            }
                        },
                        low: {
                            $sum: {
                                $multiply: [
                                    { $ifNull: ['$valuation.current.low', 0] },
                                    { $ifNull: ['$attributes.quantity', 1] }
                                ]
                            }
                        },
                        high: {
                            $sum: {
                                $multiply: [
                                    { $ifNull: ['$valuation.current.high', 0] },
                                    { $ifNull: ['$attributes.quantity', 1] }
                                ]
                            }
                        }
                    }
                }
            ]).toArray();

            const agg = allStats[0] || { entries: 0, count: 0, valued: 0, total: 0, low: 0, high: 0 };

            // Build collection stats
            const stats = {
                entries: agg.entries,  // Number of unique cards/entries
                count: agg.count,      // Total cards including quantities
                valued: agg.valued,
                total: agg.total,
                low: agg.low,
                high: agg.high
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
                            venue: { key: 'venue', label: 'Venue', kind: 'value' }
                        };
                        return facetDef[f] || { key: f, label: f, kind: 'value' };
                    }),
                    sorts: ['value', 'year', 'player', 'addedAt'],
                    attributes: def.attributes
                };
            }

            return res.status(200).json({
                schemaVersion: 1,
                generatedAt: new Date().toISOString(),
                site: {
                    title: 'Sports Collection',
                    baseUrl: 'https://phillysports.com/cards/',
                    currency: 'USD',
                    showValues: 'all'
                },
                types: typesResponse,
                stats,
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
            const itemType = itemData.type || 'card';
            if (!ITEM_TYPES[itemType]) {
                return res.status(400).json({
                    error: 'Invalid item type',
                    validTypes: Object.keys(ITEM_TYPES)
                });
            }

            // Generate ID
            const datePrefix = new Date().toISOString().slice(0, 10).replace(/-/g, '');
            const randomSuffix = Math.random().toString(36).slice(2, 6);
            const id = `${datePrefix}-${randomSuffix}`;

            const item = {
                schemaVersion: 1,
                id,
                type: itemType,
                title: itemData.title,
                subtitle: itemData.subtitle || '',
                tags: itemData.tags || [],
                publicNotes: itemData.publicNotes || '',
                attributes: itemData.attributes || {},
                images: null,
                added: new Date().toISOString().slice(0, 10),
                updatedAt: new Date().toISOString(),
                valuation: itemData.valuation || null,
                ownerId: user._id?.toString() || user.userId,
                ownerUsername: user.username,
                ownerDisplayName: user.displayName || user.username
            };

            await cards.insertOne(item);

            return res.status(201).json({
                success: true,
                item
            });
        }

        return res.status(405).json({ error: 'Method not allowed' });

    } catch (error) {
        console.error('Cards API error:', error);
        return res.status(500).json({ error: 'Internal server error' });
    }
}
