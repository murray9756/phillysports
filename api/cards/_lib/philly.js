/**
 * Is an item about a Philadelphia team? Whole team names only, so that Oakland Athletics, Atlanta Hawks or
 * a set called "Philadelphia" (a card maker) do not count.
 */

const TEAMS = new Set([
    'eagles', 'phillies', '76ers', 'sixers', 'flyers', 'union', 'temple', 'temple owls', 'villanova', 'villanova wildcats', 'penn', 'penn quakers',
    'pennsylvania quakers', 'drexel', 'drexel dragons', 'la salle', 'la salle explorers', 'saint josephs', 'saint josephs hawks', 'st josephs', 'st josephs hawks'
]);
// Names that mean only Philadelphia, also inside a title
const CLEAR_RE = /\b(phillies|76ers|sixers|philly|philadelphia (eagles|flyers|union|athletics|warriors|stars|soul|wings|kixx)|villanova)\b/;

const plain = (s) => (typeof s === 'string' ? s : '').normalize('NFKD').toLowerCase().replace(/['’.]/g, '').replace(/[^a-z0-9]+/g, ' ').trim();

/** @param {object} card in the form of readCard() */
export function isPhilly(card) {
    const a = card.attributes || {};
    const teams = [a.team, ...(a.players || []).map((p) => p.team), ...(typeof a.teams === 'string' ? a.teams : '').split(/\s+(?:vs?\.?|at|and)\s+|[@/,&]|\s-\s/i)].map(plain).filter(Boolean);
    if (teams.some((t) => TEAMS.has(t) || /\b(philadelphia|philly)\b/.test(t))) return true;
    if (CLEAR_RE.test(plain(card.title)) || CLEAR_RE.test(plain(a.eventName))) return true;
    // no team recorded: keep what was set by hand or by the tagging script
    return teams.length === 0 && card.isPhillySports === true;
}
