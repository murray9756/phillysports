// Generated SVG placeholder art (data: URLs). No network, no files.
// Used by the demo, and as a fallback when a rendition is missing.

import { esc } from './dom.js';

/** Stable hue 0..359 from a string. */
export function hueFrom(seed = '') {
  let h = 2166136261;
  for (const c of String(seed)) { h ^= c.charCodeAt(0); h = Math.imul(h, 16777619); }
  return Math.abs(h) % 360;
}

const svgUrl = (svg) => `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg.replace(/\s{2,}/g, ' '))}`;

function cardBody({ title = 'Player Name', subtitle = '', year = '', number = '', hue = 210, side = 'front', haze = 0 }, x = 0, y = 0) {
  const h2 = (hue + 40) % 360;
  if (side === 'back') {
    const lines = Array.from({ length: 9 }, (_, i) => `<rect x="${x + 60}" y="${y + 300 + i * 34}" width="${380 - (i % 3) * 60}" height="12" rx="6" fill="hsl(${hue} 20% 35%)" opacity=".55"/>`).join('');
    return `
      <rect x="${x}" y="${y}" width="500" height="700" rx="22" fill="hsl(${hue} 25% 86%)"/>
      <rect x="${x + 24}" y="${y + 24}" width="452" height="652" rx="12" fill="hsl(${hue} 30% 94%)" stroke="hsl(${hue} 30% 55%)" stroke-width="4"/>
      <text x="${x + 250}" y="${y + 120}" text-anchor="middle" font-family="system-ui,sans-serif" font-size="40" font-weight="800" fill="hsl(${hue} 40% 25%)">${esc(title)}</text>
      <text x="${x + 250}" y="${y + 170}" text-anchor="middle" font-family="system-ui,sans-serif" font-size="26" fill="hsl(${hue} 25% 35%)">${esc(subtitle)}</text>
      <circle cx="${x + 420}" cy="${y + 70}" r="34" fill="hsl(${h2} 60% 45%)"/>
      <text x="${x + 420}" y="${y + 80}" text-anchor="middle" font-family="system-ui,sans-serif" font-size="26" font-weight="800" fill="#fff">${esc(number)}</text>
      <rect x="${x + 60}" y="${y + 220}" width="380" height="48" rx="8" fill="hsl(${hue} 40% 40%)"/>
      <text x="${x + 250}" y="${y + 253}" text-anchor="middle" font-family="system-ui,sans-serif" font-size="24" font-weight="700" fill="#fff">CAREER STATS ${esc(year)}</text>
      ${lines}
      <text x="${x + 250}" y="${y + 650}" text-anchor="middle" font-family="system-ui,sans-serif" font-size="16" fill="hsl(${hue} 20% 40%)">© ${esc(year)} Acme Trading Cards (sample)</text>`;
  }
  return `
    <defs>
      <linearGradient id="g${hue}" x1="0" y1="0" x2="1" y2="1">
        <stop offset="0" stop-color="hsl(${hue} 70% 42%)"/><stop offset="1" stop-color="hsl(${h2} 75% 22%)"/>
      </linearGradient>
      <radialGradient id="r${hue}" cx=".5" cy=".38" r=".5">
        <stop offset="0" stop-color="hsl(${h2} 90% 70%)" stop-opacity=".9"/><stop offset="1" stop-color="hsl(${h2} 90% 70%)" stop-opacity="0"/>
      </radialGradient>
    </defs>
    <rect x="${x}" y="${y}" width="500" height="700" rx="22" fill="#f4f1ea"/>
    <rect x="${x + 22}" y="${y + 22}" width="456" height="656" rx="10" fill="url(#g${hue})"/>
    <rect x="${x + 22}" y="${y + 22}" width="456" height="656" rx="10" fill="url(#r${hue})"/>
    <g fill="hsl(${hue} 30% 12%)" opacity=".85">
      <circle cx="${x + 250}" cy="${y + 230}" r="78"/>
      <path d="M${x + 120} ${y + 560} C ${x + 130} ${y + 380}, ${x + 370} ${y + 380}, ${x + 380} ${y + 560} Z"/>
      <rect x="${x + 300}" y="${y + 300}" width="16" height="210" rx="8" transform="rotate(28 ${x + 308} ${y + 405})"/>
    </g>
    <rect x="${x + 22}" y="${y + 560}" width="456" height="118" fill="hsl(${hue} 35% 10%)" opacity=".82"/>
    <text x="${x + 46}" y="${y + 612}" font-family="system-ui,sans-serif" font-size="38" font-weight="800" fill="#fff">${esc(title)}</text>
    <text x="${x + 46}" y="${y + 652}" font-family="system-ui,sans-serif" font-size="24" fill="hsl(${h2} 80% 80%)">${esc(subtitle)}</text>
    <text x="${x + 454}" y="${y + 70}" text-anchor="end" font-family="system-ui,sans-serif" font-size="30" font-weight="800" fill="#fff" opacity=".9">${esc(year)}</text>
    ${haze ? `<rect x="${x}" y="${y}" width="500" height="700" rx="22" fill="#fff" opacity="${haze}"/>` : ''}`;
}

/**
 * placeholderCard({title, subtitle, year, number, hue|seed, side:'front'|'back', holder:null|'slab'|'toploader', grade:'PSA 9', haze:0..1})
 * -> data: URL. Card is 500x700 (5:7); slab is 560x900; toploader 540x760.
 */
export function placeholderCard(o = {}) {
  const hue = o.hue ?? hueFrom(o.seed || o.title || '');
  const opts = { ...o, hue };
  if (o.holder === 'slab') {
    return svgUrl(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 560 900" width="560" height="900">
      <rect x="2" y="2" width="556" height="896" rx="26" fill="#dfe5ee" stroke="#9aa6b8" stroke-width="4"/>
      <rect x="22" y="22" width="516" height="140" rx="10" fill="#fff" stroke="#c0262d" stroke-width="5"/>
      <text x="44" y="68" font-family="system-ui,sans-serif" font-size="24" font-weight="800" fill="#1c1c1c">${esc(o.year || '')} ACME ${esc(o.number ? `#${o.number}` : '')}</text>
      <text x="44" y="102" font-family="system-ui,sans-serif" font-size="22" fill="#1c1c1c">${esc(o.title || '')}</text>
      <text x="44" y="136" font-family="ui-monospace,monospace" font-size="16" fill="#555">CERT 00000001 (SAMPLE)</text>
      <text x="516" y="80" text-anchor="end" font-family="system-ui,sans-serif" font-size="24" font-weight="800" fill="#c0262d">${esc((o.grade || 'PSA 9').split(' ')[0])}</text>
      <text x="516" y="136" text-anchor="end" font-family="system-ui,sans-serif" font-size="52" font-weight="900" fill="#1c1c1c">${esc((o.grade || 'PSA 9').split(' ').slice(1).join(' '))}</text>
      <rect x="22" y="182" width="516" height="696" rx="14" fill="#c9d2de"/>
      <g transform="translate(40 190) scale(.96)">${cardBody(opts)}</g>
      <rect x="2" y="2" width="556" height="896" rx="26" fill="url(#sheen)" opacity=".5"/>
      <defs><linearGradient id="sheen" x1="0" y1="0" x2="1" y2="1"><stop offset=".35" stop-color="#fff" stop-opacity="0"/><stop offset=".5" stop-color="#fff" stop-opacity=".35"/><stop offset=".62" stop-color="#fff" stop-opacity="0"/></linearGradient></defs>
    </svg>`);
  }
  if (o.holder === 'toploader') {
    return svgUrl(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 540 760" width="540" height="760">
      <rect x="2" y="2" width="536" height="756" rx="18" fill="#e8edf3" fill-opacity=".55" stroke="#aab4c3" stroke-width="4"/>
      <g transform="translate(20 40)">${cardBody(opts)}</g>
      <rect x="2" y="2" width="536" height="756" rx="18" fill="#fff" opacity=".08"/>
    </svg>`);
  }
  return svgUrl(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 500 700" width="500" height="700">${cardBody(opts)}</svg>`);
}

/**
 * placeholderPhoto({W, H, corners:[[x,y]x4], hue, title}) -> data: URL of a "phone photo":
 * a card drawn as a perspective quad on a wood-ish background. Corners are TL,TR,BR,BL in W x H pixels.
 */
export function placeholderPhoto({ W = 1200, H = 1600, corners, hue = 200, title = 'Sample Card', glare = true } = {}) {
  const c = corners || [[260, 420], [930, 470], [900, 1360], [230, 1300]];
  const pts = c.map((p) => p.join(',')).join(' ');
  const inner = c.map(([x, y]) => {
    const cx = (c[0][0] + c[1][0] + c[2][0] + c[3][0]) / 4; const cy = (c[0][1] + c[1][1] + c[2][1] + c[3][1]) / 4;
    return [cx + (x - cx) * 0.9, cy + (y - cy) * 0.93].map((v) => v.toFixed(1)).join(',');
  }).join(' ');
  const stripes = Array.from({ length: 14 }, (_, i) => `<rect x="0" y="${i * (H / 14)}" width="${W}" height="${H / 28}" fill="#000" opacity="${0.04 + (i % 3) * 0.02}"/>`).join('');
  const midX = (c[0][0] + c[2][0]) / 2; const midY = (c[0][1] + c[2][1]) / 2;
  return svgUrl(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}">
    <rect width="${W}" height="${H}" fill="#7a5233"/>${stripes}
    <polygon points="${pts}" fill="#000" opacity=".35" transform="translate(14 18)"/>
    <polygon points="${pts}" fill="#f4f1ea"/>
    <polygon points="${inner}" fill="hsl(${hue} 65% 38%)"/>
    <text x="${midX}" y="${midY}" text-anchor="middle" font-family="system-ui,sans-serif" font-size="${Math.round(W / 22)}" font-weight="800" fill="#fff">${esc(title)}</text>
    ${glare ? `<ellipse cx="${midX + W * 0.08}" cy="${midY - H * 0.08}" rx="${W * 0.09}" ry="${H * 0.05}" fill="#fff" opacity=".7"/>` : ''}
  </svg>`);
}
