/**
 * Which card is it? One key for the same card in the same condition group (raw, or company and grade), whoever owns it.
 * Used for the shared price cache, and to notice that a stored valuation belongs to another card.
 */

export const plain = (v) => String(v ?? '').normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();

/** The parts of the key, from a card in the form of readCard(). */
export function identity(card) {
    const a = card.attributes || {};
    const g = a.grading || {};
    const players = (a.players || []).map((p) => plain(p.name)).filter(Boolean);
    if (!players.length && a.player) players.push(plain(a.player));
    return {
        type: card.type,
        year: a.year ?? null,
        set: plain(a.set),
        number: plain(a.cardNumber).replace(/ /g, ''),
        players: players.sort(),
        parallel: plain(a.parallel),
        autograph: a.autograph?.present === true,
        relic: a.relic?.present === true,
        grade: g.graded === true ? `${plain(g.company)} ${g.grade ?? ''}`.trim() || 'graded' : 'raw'
    };
}

export const identityKey = (card) => Object.values(identity(card)).map(String).join('|');
