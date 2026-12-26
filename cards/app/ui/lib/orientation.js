// Card orientation helpers (pure; safe in node). A side is landscape when its rendition is wider than tall
// (renditions w/h are 1500x2100 portrait or 2100x1500 landscape; the index w/h is the front's).
import { orientationOf } from './format.js';

export { orientationOf };

/** Box of a size {w, h} normalised to its long edge ({w, h}, max 1), or null without a size. */
export function sideBox(set) {
  const w = set && Number(set.w); const h = set && Number(set.h);
  if (!(w > 0) || !(h > 0)) return null;
  const long = Math.max(w, h);
  return { w: w / long, h: h / long };
}

/**
 * Layout for a two-faced card viewer at one card scale: {stage:{w, h}, front:{x, y}, back:{x, y}}. The stage is
 * the union of both faces' boxes (portrait + landscape -> square); x/y are each face's insets in % of the stage
 * (left/right, top/bottom), so a face shows at its own aspect, centred. A missing size counts as `fallback`
 * (a 5:7 portrait card); no back -> the front's box.
 */
export function viewerLayout(frontSet, backSet, fallback = { w: 5 / 7, h: 1 }) {
  const fb = sideBox(frontSet) || fallback;
  const bb = backSet ? sideBox(backSet) || fallback : fb;
  const U = { w: Math.max(fb.w, bb.w), h: Math.max(fb.h, bb.h) };
  const inset = (b) => ({ x: ((1 - b.w / U.w) / 2) * 100, y: ((1 - b.h / U.h) / 2) * 100 });
  return { stage: U, front: inset(fb), back: inset(bb) };
}

/** 'landscape' when a reading-order quad (TL,TR,BR,BL) is wider (TL->TR, BL->BR) than tall (TL->BL, TR->BR). */
export function quadOrientation(c) {
  if (!Array.isArray(c) || c.length !== 4) return null;
  const d = (a, b) => Math.hypot(b[0] - a[0], b[1] - a[1]);
  const w = (d(c[0], c[1]) + d(c[3], c[2])) / 2; const h = (d(c[0], c[3]) + d(c[1], c[2])) / 2;
  if (!(w > 0) || !(h > 0)) return null;
  return w > h ? 'landscape' : 'portrait';
}

/** Turn the reading order by `dir` corners clockwise: dir 1 makes the old TR the new TL (TL,TR,BR,BL -> TR,BR,BL,TL). */
export function turnCorners(c, dir = 1) {
  if (!Array.isArray(c) || c.length !== 4) return c;
  const k = ((dir % 4) + 4) % 4;
  return c.map((_, i) => c[(i + k) % 4].slice());
}
