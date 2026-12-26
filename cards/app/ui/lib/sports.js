// Sport groupings for the sport row (<sc-sport-nav>), tiles and stats. Pure; safe in node.
// Icons are original generic drawings in icons.svg (sport-*); no league or team marks.

import { titleCase } from './format.js';

/** Major groupings, in display order. `match` lists normalised sport values that fall into a grouping. */
export const SPORT_GROUPS = [
  { key: 'baseball', label: 'Baseball', icon: 'sport-baseball', match: ['baseball', 'softball'] },
  { key: 'basketball', label: 'Basketball', icon: 'sport-basketball', match: ['basketball'] },
  { key: 'football', label: 'Football', icon: 'sport-football', match: ['football', 'american football'] },
  { key: 'hockey', label: 'Hockey', icon: 'sport-hockey', match: ['hockey', 'ice hockey'] },
  { key: 'soccer', label: 'Soccer', icon: 'sport-soccer', match: ['soccer', 'association football', 'futbol', 'fútbol'] },
  { key: 'golf', label: 'Golf', icon: 'sport-golf', match: ['golf'] },
  { key: 'racing', label: 'Racing', icon: 'sport-racing', match: ['racing', 'motorsport', 'motorsports', 'auto racing', 'nascar', 'formula 1', 'f1', 'indycar'] },
  { key: 'combat', label: 'Fighting', icon: 'sport-combat', match: ['wrestling', 'boxing', 'mma', 'mixed martial arts', 'ufc', 'combat', 'fighting'] },
];
/** Always shown in the sport row (even with 0 cards); the other groupings appear when present. */
export const CORE_SPORTS = ['baseball', 'basketball', 'football', 'hockey', 'soccer'];
export const OTHER_ICON = 'sport-other';
export const ALL_ICON = 'sport-all';

const norm = (s) => String(s ?? '').trim().toLowerCase().replace(/[_-]+/g, ' ').replace(/\s+/g, ' ');
const BY_MATCH = new Map(SPORT_GROUPS.flatMap((g) => g.match.map((m) => [m, g])));

/** Grouping for a raw sport value (`index.items[].sport`), or null when it is not a known grouping. */
export function sportGroup(sport) {
  return BY_MATCH.get(norm(sport)) || null;
}

/** Sprite icon name for a sport value: sport-baseball … or sport-other. */
export function sportIcon(sport) {
  if (sport == null || sport === '' || sport === 'all') return sport === 'all' ? ALL_ICON : OTHER_ICON;
  const g = sportGroup(sport);
  return g ? g.icon : OTHER_ICON;
}

/** Display label for a sport value ("Baseball", "Fighting" for wrestling/boxing/MMA when unlabelled). */
export function sportName(sport) {
  const n = norm(sport);
  const g = sportGroup(sport);
  if (g && n === g.key) return g.label;
  if (n === 'mma') return 'MMA';
  return titleCase(n);
}

/**
 * Entries for the sport row from facet counts [{v, n}] (raw values from the index; disjunctive counts).
 * Core sports always appear (n = 0 when absent); every other value present in the counts is added
 * (known groupings in their order, then the rest alphabetically). Selected values are always kept.
 * Each entry: {v, n, label, icon, present, selected}. Raw values are kept as-is (they are the facet values).
 */
export function sportNavOptions(counts = [], selected = [], { core = CORE_SPORTS } = {}) {
  const sel = new Set((selected || []).map(String));
  const byValue = new Map();
  for (const c of counts || []) if (c && c.v != null && c.v !== '') byValue.set(String(c.v), (byValue.get(String(c.v)) || 0) + (Number(c.n) || 0));
  for (const v of sel) if (!byValue.has(v)) byValue.set(v, 0);
  const seen = new Set();
  const out = [];
  const push = (v) => {
    if (seen.has(v)) return;
    seen.add(v);
    const n = byValue.get(v) || 0;
    out.push({ v, n, label: sportName(v), icon: sportIcon(v), present: n > 0, selected: sel.has(v) });
  };
  const rank = (v) => { const g = sportGroup(v); return g ? SPORT_GROUPS.indexOf(g) : SPORT_GROUPS.length; };
  // core sports: use the raw value from the data if one maps to the grouping, else the grouping key
  for (const key of core) {
    const g = SPORT_GROUPS.find((x) => x.key === key);
    const raw = [...byValue.keys()].filter((v) => sportGroup(v) === g);
    if (raw.length) raw.forEach(push); else push(key);
  }
  [...byValue.keys()].filter((v) => !seen.has(v))
    .sort((a, b) => rank(a) - rank(b) || a.localeCompare(b))
    .forEach(push);
  return out;
}

/** Stable hue (0–359) for a team or other name: a decorative colour dot, never the team's real colours. */
export function nameHue(name) {
  const s = norm(name);
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
  return (h >>> 0) % 360;
}
