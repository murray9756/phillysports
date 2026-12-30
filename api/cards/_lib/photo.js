/**
 * Checks an uploaded picture byte by byte and writes it again without anything that is not needed to draw it.
 * Works on the structure of the file only; decoding and resizing is done in renditions.js.
 * Unknown parts are refused; known parts that are not needed (EXIF, GPS, XMP, colour profiles, comments, dates)
 * and anything attached behind a JPEG are left out.
 */

import { createInflate } from 'node:zlib';

export const MAX_BYTES = 4 * 1024 * 1024; // the host accepts about 4.5 MB in one request, and base64 adds a third
export const MAX_PIXELS = 50_000_000;
const MAX_SIDE = 12000;
const MIN_SIDE = 300;
const MAX_SCANS = 64;
const MAX_SEGMENTS = 400;

/** A picture that is not accepted; the message is meant for the member. */
export class PhotoError extends Error {
    constructor(why, status = 400) { super(`The photo ${why}`); this.status = status; }
}

/** Unpack without keeping the result: size of the content and number of bytes used. */
function inflated(bytes, max) {
    return new Promise((resolve, reject) => {
        const z = createInflate();
        let size = 0;
        z.on('data', (part) => { size += part.length; if (size > max) z.destroy(new Error('unpacks to more than expected')); });
        z.on('end', () => resolve({ size, used: z.bytesWritten }));
        z.on('error', reject);
        z.end(bytes);
    });
}

const refuse = (why) => new PhotoError(why);
const damaged = () => refuse('is damaged or incomplete');
const unusual = () => refuse('is stored in an unusual way; open it and save it again as a normal JPEG, PNG or WebP');
const trailing = () => refuse('has other data attached to it; open it and save it again');
const animated = () => refuse('is animated');

/** Size from the header, checked before anything is unpacked. */
function sized(w, h, minSide) {
    if (!w || !h) throw damaged();
    if (w > MAX_SIDE || h > MAX_SIDE || w * h > MAX_PIXELS) throw refuse(`has too many pixels (at most ${MAX_PIXELS / 1e6} million, and ${MAX_SIDE} on a side)`);
    if (Math.min(w, h) < minSide) throw refuse(`is too small: the shorter side needs at least ${minSide} pixels`);
    return { w, h };
}

// ---- JPEG

/** Both table segments must be filled exactly by their tables, so that nothing else fits in. */
function tablesOk(marker, body) {
    let at = 0;
    while (at < body.length) {
        const kind = body[at] >> 4;
        const slot = body[at] & 15;
        if (kind > 1 || slot > 3) return false;
        if (marker === 0xdb) at += 1 + 64 * (kind + 1);
        else {
            const values = body.subarray(at + 1, at + 17).reduce((a, b) => a + b, 0);
            if (values > 256) return false; // the format has no more; the rest would be foreign data
            at += 17 + values;
        }
    }
    return at === body.length && at > 0;
}

/** End of the packed picture data that starts at `from`: the first real marker. Fill bytes before it are not part of the data. */
function scanEnd(b, from) {
    for (let at = from; ;) {
        at = b.indexOf(0xff, at);
        if (at < 0 || at + 1 >= b.length) throw damaged();
        const next = b[at + 1];
        if (next !== 0 && !(next >= 0xd0 && next <= 0xd7)) return at;
        at += 2;
    }
}

function jpeg(b, minSide) {
    const out = [b.subarray(0, 2)];
    let at = 2;
    let frame = null;
    let scans = 0;
    let plainColours = true;
    for (let n = 0; ; n++) {
        if (n > MAX_SEGMENTS) throw unusual();
        if (b[at] !== 0xff) throw damaged();
        while (b[at + 1] === 0xff) at++;
        const marker = b[at + 1];
        if (marker === 0xd9) { at += 2; break; }
        const end = at + 2 + b.readUInt16BE(at + 2);
        if (end < at + 4 || end > b.length) throw damaged();
        const body = b.subarray(at + 4, end);
        const segment = b.subarray(at, end);
        at = end;
        if ((marker >= 0xe0 && marker <= 0xef) || marker === 0xfe) {
            // left out; but one of these can say that the colours are not the usual ones
            if (marker === 0xee && body.subarray(0, 5).toString('latin1') === 'Adobe' && body[11] !== 1) plainColours = false;
            continue;
        }
        if (marker === 0xdb || marker === 0xc4) {
            if (!tablesOk(marker, body)) throw damaged();
        } else if (marker === 0xdd) {
            if (body.length !== 2) throw damaged();
        } else if (marker >= 0xc0 && marker <= 0xc2) {
            if (frame) throw unusual();
            const parts = body[5];
            if (body[0] !== 8 || (parts !== 1 && parts !== 3)) throw unusual();
            if (body.length !== 6 + 3 * parts) throw damaged();
            frame = { ...sized(body.readUInt16BE(3), body.readUInt16BE(1), minSide), parts };
        } else if (marker === 0xda) {
            if (!frame || ++scans > MAX_SCANS) throw unusual();
            if (body[0] < 1 || body[0] > frame.parts || body.length !== 4 + 2 * body[0]) throw damaged();
            at = scanEnd(b, end);
            if (at === end) throw damaged();
            out.push(segment, b.subarray(end, at));
            continue;
        } else throw unusual();
        out.push(segment);
    }
    if (!frame || !scans) throw damaged();
    // phones attach more pictures or a video behind the end; `out` does not contain them
    if (frame.parts === 3 && !plainColours) throw unusual();
    out.push(b.subarray(at - 2, at));
    return { type: 'image/jpeg', w: frame.w, h: frame.h, bytes: Buffer.concat(out) };
}

// ---- PNG

const CRC = Uint32Array.from({ length: 256 }, (_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
function crc32(b) {
    let c = 0xffffffff;
    for (const x of b) c = CRC[(c ^ x) & 255] ^ (c >>> 8);
    return (c ^ 0xffffffff) >>> 0;
}
function pngChunk(name, body) {
    const out = Buffer.alloc(12 + body.length);
    out.writeUInt32BE(body.length, 0);
    out.write(name, 4, 'latin1');
    body.copy(out, 8);
    out.writeUInt32BE(crc32(out.subarray(4, 8 + body.length)), 8 + body.length);
    return out;
}
const SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const DEPTHS = { 0: [1, 2, 4, 8, 16], 2: [8, 16], 3: [1, 2, 4, 8], 4: [8, 16], 6: [8, 16] }; // by colour type
const SAMPLES = { 0: 1, 2: 3, 3: 1, 4: 2, 6: 4 };

async function png(b, minSide) {
    let head = null;
    let palette = null;
    let clear = null;
    const data = [];
    let dataDone = false;
    let at = 8;
    for (let first = true; ; first = false) {
        const size = b.readUInt32BE(at);
        const end = at + 12 + size;
        if (end > b.length) throw damaged();
        const name = b.toString('latin1', at + 4, at + 8);
        const body = b.subarray(at + 8, at + 8 + size);
        if (!/^[A-Za-z]{4}$/.test(name) || b.readUInt32BE(end - 4) !== crc32(b.subarray(at + 4, end - 4))) throw damaged();
        if (first !== (name === 'IHDR')) throw damaged();
        at = end;
        if (name !== 'IDAT' && data.length) dataDone = true;
        if (name === 'IHDR') {
            if (size !== 13) throw damaged();
            head = { ...sized(body.readUInt32BE(0), body.readUInt32BE(4), minSide), depth: body[8], colour: body[9] };
            if (!DEPTHS[head.colour]?.includes(head.depth)) throw damaged();
            if (body[10] || body[11] || body[12]) throw unusual(); // the last one is interlacing
            head.body = body;
        } else if (name === 'acTL' || name === 'fcTL' || name === 'fdAT') throw animated();
        else if (name === 'PLTE') {
            if (palette || data.length || !size || size % 3 || size > 768) throw damaged();
            palette = body;
        } else if (name === 'tRNS') {
            if (clear || data.length) throw damaged();
            clear = body;
        } else if (name === 'IDAT') {
            if (dataDone) throw damaged();
            data.push(body);
        } else if (name === 'IEND') {
            if (size) throw damaged();
            break;
        } else if (/^[A-Z]/.test(name)) throw unusual(); // needed for drawing, but not known here
    }
    if (at !== b.length) throw trailing();
    if (!data.length || (head.colour === 3) !== Boolean(head.colour === 3 && palette)) throw damaged();
    if (clear && !(head.colour === 0 ? clear.length === 2 : head.colour === 2 ? clear.length === 6 : head.colour === 3 && clear.length > 0 && clear.length <= palette.length / 3)) throw damaged();

    // The packed data must give exactly the picture the header promises, and nothing may follow inside it.
    const packed = Buffer.concat(data);
    const expected = head.h * (1 + Math.ceil((head.w * head.depth * SAMPLES[head.colour]) / 8));
    let real;
    try { real = await inflated(packed, expected); } catch { throw damaged(); }
    if (real.size !== expected) throw damaged();
    if (real.used !== packed.length) throw trailing();
    return {
        type: 'image/png', w: head.w, h: head.h,
        bytes: Buffer.concat([SIGNATURE, pngChunk('IHDR', head.body), ...(head.colour === 3 ? [pngChunk('PLTE', palette)] : []), ...(clear ? [pngChunk('tRNS', clear)] : []), pngChunk('IDAT', packed), pngChunk('IEND', Buffer.alloc(0))])
    };
}

// ---- WebP

function webpChunk(name, body) {
    const out = Buffer.alloc(8 + body.length + (body.length % 2)); // the fill byte is always 0
    out.write(name, 0, 'latin1');
    out.writeUInt32LE(body.length, 4);
    body.copy(out, 8);
    return out;
}
function vp8Size(d) {
    const tag = d.readUIntLE(0, 3);
    if (tag & 1 || !(tag & 16) || d.readUIntBE(3, 3) !== 0x9d012a || (tag >> 5) > d.length - 10) throw damaged();
    return [d.readUInt16LE(6) & 0x3fff, d.readUInt16LE(8) & 0x3fff];
}
function vp8lSize(d) {
    const bits = d.readUInt32LE(1);
    if (d[0] !== 0x2f || bits >>> 29 || d.length < 6) throw damaged();
    return [(bits & 0x3fff) + 1, ((bits >>> 14) & 0x3fff) + 1];
}

function webp(b, minSide) {
    const size = b.readUInt32LE(4) + 8;
    if (size > b.length) throw damaged();
    if (size < b.length) throw trailing();
    const parts = {};
    let n = 0;
    for (let at = 12; at < b.length; n++) {
        const name = b.toString('latin1', at, at + 4);
        const length = b.readUInt32LE(at + 4);
        const end = at + 8 + length;
        if (end + (length % 2) > b.length) throw damaged();
        const body = b.subarray(at + 8, end);
        at = end + (length % 2);
        if (name === 'ANIM' || name === 'ANMF') throw animated();
        if (['VP8X', 'VP8 ', 'VP8L', 'ALPH'].includes(name)) {
            if (parts[name] || (name === 'VP8X' && n)) throw damaged();
            parts[name] = body;
        } else if (!['ICCP', 'EXIF', 'XMP '].includes(name)) throw unusual();
    }
    const { VP8X: extended, 'VP8 ': lossy, VP8L: lossless, ALPH: alpha } = parts;
    if (extended && extended.length !== 10) throw damaged();
    if (extended && extended[0] & 2) throw animated();
    if (Boolean(lossy) === Boolean(lossless) || (alpha && (!lossy || !extended || alpha.length < 2))) throw damaged();
    const [w, h] = lossy ? vp8Size(lossy) : vp8lSize(lossless);
    sized(w, h, minSide);
    if (extended && (extended.readUIntLE(4, 3) + 1 !== w || extended.readUIntLE(7, 3) + 1 !== h)) throw damaged();

    const out = [];
    if (alpha) {
        const head = Buffer.alloc(10);
        head[0] = 0x10; // "has transparency" and nothing else
        head.writeUIntLE(w - 1, 4, 3);
        head.writeUIntLE(h - 1, 7, 3);
        out.push(webpChunk('VP8X', head), webpChunk('ALPH', alpha));
    }
    out.push(lossy ? webpChunk('VP8 ', lossy) : webpChunk('VP8L', lossless));
    const body = Buffer.concat(out);
    const riff = Buffer.from('RIFF\0\0\0\0WEBP', 'latin1');
    riff.writeUInt32LE(4 + body.length, 4);
    return { type: 'image/webp', w, h, bytes: Buffer.concat([riff, body]) };
}

/**
 * The type comes from the first bytes, never from a name or header.
 * @param {Buffer} bytes
 * @returns {Promise<{type: string, w: number, h: number, bytes: Buffer}>} the same picture, with drawing data only
 */
export async function cleanPhoto(bytes, { minSide = MIN_SIDE, maxBytes = MAX_BYTES } = {}) {
    if (bytes.length > maxBytes) throw new PhotoError(`is too large (at most ${Math.floor(maxBytes / 1048576)} MB)`, 413);
    const read = bytes.length < 16 ? null
        : bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff ? jpeg
            : bytes.subarray(0, 8).equals(SIGNATURE) ? png
                : bytes.toString('latin1', 0, 4) === 'RIFF' && bytes.toString('latin1', 8, 12) === 'WEBP' ? webp : null;
    if (!read) throw refuse('must be a JPEG, PNG or WebP file');
    try {
        return await read(bytes, minSide);
    } catch (error) {
        if (error instanceof RangeError) throw damaged(); // a length that points behind the end
        throw error;
    }
}
