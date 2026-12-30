/**
 * Collection totals, added up card by card from the rows of the list, so memory does not grow with the collection.
 * A value is always the value of one copy; every number counts copies (quantity), except `entries`.
 * Sold cards have left the collection: they count in `entries` and `sold` and nowhere else.
 */

const TOP = 10;
const RECENT = 20;
const compareText = (a, b) => (a < b ? 1 : a > b ? -1 : 0);

export function createStats(currency = 'USD') {
    const n = { entries: 0, count: 0, valued: 0, sold: 0 };
    const total = { low: 0, mid: 0, high: 0 };
    const by = { byType: new Map(), bySport: new Map(), byDecade: new Map(), byGrader: new Map(), bySet: new Map() };
    let top = [];
    let recent = [];
    let newest = '';

    const add = (map, key, qty) => { if (key) map.set(key, (map.get(key) || 0) + qty); };
    const best = (rows, order, max) => rows.sort(order).slice(0, max);
    const byValue = (x, y) => y.v - x.v || compareText(y.id, x.id);
    const byAdded = (x, y) => compareText(x.added, y.added) || compareText(x.id, y.id);

    return {
        add(row, updatedAt) {
            n.entries++;
            if (updatedAt && updatedAt > newest) newest = updatedAt;
            if (row.ls === 'sold') {
                n.sold += row.qty;
                return;
            }
            n.count += row.qty;
            if (row.v && row.cur === currency) {
                n.valued += row.qty;
                total.mid += row.v * row.qty;
                total.low += (row.vl ?? row.v) * row.qty;
                total.high += (row.vh ?? row.v) * row.qty;
                top.push({ id: row.id, v: row.v });
                if (top.length > 200) top = best(top, byValue, TOP);
            }
            add(by.byType, row.type, row.qty);
            add(by.bySport, row.sport, row.qty);
            add(by.byDecade, row.year ? `${Math.floor(row.year / 10) * 10}s` : null, row.qty);
            add(by.byGrader, row.gr ? row.gr.c : 'raw', row.qty);
            add(by.bySet, row.set, row.qty);
            recent.push({ id: row.id, added: row.added || '' });
            if (recent.length > 200) recent = best(recent, byAdded, RECENT);
        },
        /** Date of the last change, never in the future */
        newest(now = new Date().toISOString()) {
            return newest && newest <= now ? newest : now;
        },
        result() {
            const cents = (x) => Math.round(x * 100) / 100;
            return {
                ...n,
                total: { low: cents(total.low), mid: cents(total.mid), high: cents(total.high), currency },
                ...Object.fromEntries(Object.entries(by).map(([key, map]) => [key, Object.fromEntries(map)])),
                top: best(top, byValue, TOP).map((x) => x.id),
                recent: best(recent, byAdded, RECENT).map((x) => x.id)
            };
        }
    };
}
