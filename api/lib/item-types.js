/**
 * Item Type Definitions for Sports Memorabilia
 *
 * Each type has:
 * - label: Display name
 * - icon: Emoji for quick identification
 * - attributes: Fields specific to this type (beyond common fields)
 * - facets: Which facets apply to this type
 */

export const ITEM_TYPES = {
    card: {
        label: 'Trading Card',
        icon: '🃏',
        attributes: {
            sport: { type: 'select', label: 'Sport', options: ['baseball', 'football', 'basketball', 'hockey', 'soccer', 'other'] },
            year: { type: 'number', label: 'Year', min: 1900, max: 2030 },
            set: { type: 'text', label: 'Set Name' },
            cardNumber: { type: 'text', label: 'Card Number' },
            players: { type: 'players', label: 'Player(s)' },
            team: { type: 'text', label: 'Team' },
            rookie: { type: 'boolean', label: 'Rookie Card' },
            insert: { type: 'boolean', label: 'Insert' },
            parallel: { type: 'text', label: 'Parallel Name' },
            serial: { type: 'serial', label: 'Serial Numbering' },
            autograph: { type: 'autograph', label: 'Autograph' },
            relic: { type: 'relic', label: 'Relic/Memorabilia' },
            grading: { type: 'grading', label: 'Grading' }
        },
        facets: ['sport', 'year', 'decade', 'set', 'team', 'player', 'grader', 'grade', 'flags', 'value', 'gs']
    },

    ticket: {
        label: 'Ticket Stub',
        icon: '🎟️',
        attributes: {
            sport: { type: 'select', label: 'Sport', options: ['baseball', 'football', 'basketball', 'hockey', 'soccer', 'other'] },
            eventDate: { type: 'date', label: 'Event Date' },
            eventName: { type: 'text', label: 'Event Name' },
            teams: { type: 'text', label: 'Teams/Matchup' },
            venue: { type: 'text', label: 'Venue' },
            section: { type: 'text', label: 'Section' },
            row: { type: 'text', label: 'Row' },
            seat: { type: 'text', label: 'Seat' },
            significance: { type: 'text', label: 'Significance', hint: 'e.g., Championship game, No-hitter, Record-breaking' },
            grading: { type: 'grading', label: 'Grading' }
        },
        facets: ['sport', 'year', 'team', 'venue', 'grader', 'value']
    },

    jersey: {
        label: 'Jersey/Uniform',
        icon: '👕',
        attributes: {
            sport: { type: 'select', label: 'Sport', options: ['baseball', 'football', 'basketball', 'hockey', 'soccer', 'other'] },
            player: { type: 'text', label: 'Player Name' },
            team: { type: 'text', label: 'Team' },
            number: { type: 'text', label: 'Jersey Number' },
            season: { type: 'text', label: 'Season/Year' },
            gameWorn: { type: 'boolean', label: 'Game Worn' },
            gameDate: { type: 'date', label: 'Game Date (if known)' },
            autograph: { type: 'autograph', label: 'Autograph' },
            authentication: { type: 'authentication', label: 'Authentication' }
        },
        facets: ['sport', 'team', 'player', 'value']
    },

    ball: {
        label: 'Signed Ball',
        icon: '⚾',
        attributes: {
            sport: { type: 'select', label: 'Sport', options: ['baseball', 'football', 'basketball', 'hockey', 'soccer', 'golf', 'other'] },
            ballType: { type: 'text', label: 'Ball Type', hint: 'e.g., Official MLB, NFL Game Ball' },
            players: { type: 'players', label: 'Signed By' },
            team: { type: 'text', label: 'Team' },
            inscription: { type: 'text', label: 'Inscription' },
            signedDate: { type: 'date', label: 'Date Signed' },
            occasion: { type: 'text', label: 'Occasion', hint: 'e.g., World Series, All-Star Game' },
            authentication: { type: 'authentication', label: 'Authentication' }
        },
        facets: ['sport', 'team', 'player', 'value']
    },

    photo: {
        label: 'Signed Photo',
        icon: '📸',
        attributes: {
            sport: { type: 'select', label: 'Sport', options: ['baseball', 'football', 'basketball', 'hockey', 'soccer', 'other'] },
            players: { type: 'players', label: 'Player(s) in Photo' },
            team: { type: 'text', label: 'Team' },
            size: { type: 'text', label: 'Size', hint: 'e.g., 8x10, 16x20' },
            signed: { type: 'boolean', label: 'Signed' },
            signedBy: { type: 'players', label: 'Signed By' },
            inscription: { type: 'text', label: 'Inscription' },
            framed: { type: 'boolean', label: 'Framed' },
            authentication: { type: 'authentication', label: 'Authentication' }
        },
        facets: ['sport', 'team', 'player', 'value']
    },

    publication: {
        label: 'Publication',
        icon: '📰',
        attributes: {
            publicationType: { type: 'select', label: 'Type', options: ['newspaper', 'magazine', 'program', 'yearbook', 'media-guide', 'other'] },
            sport: { type: 'select', label: 'Sport', options: ['baseball', 'football', 'basketball', 'hockey', 'soccer', 'other'] },
            publicationName: { type: 'text', label: 'Publication Name' },
            publishDate: { type: 'date', label: 'Publish Date' },
            headline: { type: 'text', label: 'Headline' },
            team: { type: 'text', label: 'Team Featured' },
            event: { type: 'text', label: 'Event Covered' },
            complete: { type: 'boolean', label: 'Complete Issue' },
            framed: { type: 'boolean', label: 'Framed' }
        },
        facets: ['sport', 'year', 'team', 'value']
    },

    equipment: {
        label: 'Equipment',
        icon: '🏈',
        attributes: {
            sport: { type: 'select', label: 'Sport', options: ['baseball', 'football', 'basketball', 'hockey', 'soccer', 'golf', 'other'] },
            equipmentType: { type: 'text', label: 'Equipment Type', hint: 'e.g., Bat, Glove, Helmet, Stick' },
            player: { type: 'text', label: 'Player' },
            team: { type: 'text', label: 'Team' },
            season: { type: 'text', label: 'Season/Year' },
            gameUsed: { type: 'boolean', label: 'Game Used' },
            gameDate: { type: 'date', label: 'Game Date (if known)' },
            autograph: { type: 'autograph', label: 'Autograph' },
            authentication: { type: 'authentication', label: 'Authentication' }
        },
        facets: ['sport', 'team', 'player', 'value']
    },

    figurine: {
        label: 'Figurine/Bobblehead',
        icon: '🏆',
        attributes: {
            sport: { type: 'select', label: 'Sport', options: ['baseball', 'football', 'basketball', 'hockey', 'soccer', 'other'] },
            player: { type: 'text', label: 'Player' },
            team: { type: 'text', label: 'Team' },
            manufacturer: { type: 'text', label: 'Manufacturer' },
            year: { type: 'number', label: 'Year', min: 1900, max: 2030 },
            series: { type: 'text', label: 'Series' },
            stadiumGiveaway: { type: 'boolean', label: 'Stadium Giveaway' },
            giveawayDate: { type: 'date', label: 'Giveaway Date' },
            signed: { type: 'boolean', label: 'Signed' },
            inBox: { type: 'boolean', label: 'In Original Box' }
        },
        facets: ['sport', 'team', 'player', 'year', 'value']
    },

    other: {
        label: 'Other Memorabilia',
        icon: '📦',
        attributes: {
            category: { type: 'text', label: 'Category' },
            sport: { type: 'select', label: 'Sport', options: ['baseball', 'football', 'basketball', 'hockey', 'soccer', 'other', 'n/a'] },
            player: { type: 'text', label: 'Player (if applicable)' },
            team: { type: 'text', label: 'Team (if applicable)' },
            year: { type: 'number', label: 'Year', min: 1800, max: 2030 },
            description: { type: 'textarea', label: 'Description' },
            authentication: { type: 'authentication', label: 'Authentication' }
        },
        facets: ['sport', 'team', 'year', 'value']
    }
};

// Complex attribute types shared across items
export const COMPLEX_TYPES = {
    players: {
        // Array of { name, team, position }
        fields: ['name', 'team', 'position']
    },
    serial: {
        // { numbered: boolean, number: number, totalPrint: number }
        fields: ['numbered', 'number', 'totalPrint']
    },
    autograph: {
        // { present: boolean, onCard: boolean, authenticated: boolean, company: string, certNumber: string }
        fields: ['present', 'onCard', 'authenticated', 'company', 'certNumber']
    },
    relic: {
        // { present: boolean, type: string, player: string }
        fields: ['present', 'type', 'player']
    },
    grading: {
        // { graded: boolean, company: string, grade: number, certNumber: string }
        fields: ['graded', 'company', 'grade', 'certNumber']
    },
    authentication: {
        // { authenticated: boolean, company: string, certNumber: string }
        fields: ['authenticated', 'company', 'certNumber']
    }
};

export function getTypeLabel(type) {
    return ITEM_TYPES[type]?.label || type;
}

export function getTypeIcon(type) {
    return ITEM_TYPES[type]?.icon || '📦';
}

export function getTypeOptions() {
    return Object.entries(ITEM_TYPES).map(([key, val]) => ({
        value: key,
        label: val.label,
        icon: val.icon
    }));
}
