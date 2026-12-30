/**
 * The files that are stored for one uploaded photo.
 *
 * 1. photo.js checks the bytes: real type, file size, picture size. Nothing is decoded before that.
 * 2. sharp turns the picture upright and writes it anew in up to three sizes (WebP).
 * 3. photo.js cleans every result again. This last step always runs, so no metadata is stored even when sharp
 *    is missing (then the cleaned original serves for every size) or is changed later.
 */

import { cleanPhoto, MAX_PIXELS, PhotoError } from './photo.js';

/** How uploads are drawn: longer side of each size, WebP quality, sharpening. */
const LOOK = { sizes: { sm: 400, md: 800, lg: 1600 }, quality: 82, sharpen: null };

/** Tests replace `load`. */
export const imageLibrary = {
    load: async () => (await import('sharp')).default
};

async function library() {
    try {
        return await imageLibrary.load();
    } catch (error) {
        console.error('Card photos: sharp is not available, storing the cleaned original only:', error.message);
        return null;
    }
}

/**
 * @param {Buffer} bytes as received
 * @param {object} [look] other sizes and quality than LOOK (scripts/bulk-image-match.js)
 * @returns {Promise<Array<{sizes: string[], type: string, w: number, h: number, bytes: Buffer}>>} smallest first
 * @throws {PhotoError} when the picture is not accepted
 */
export async function makeRenditions(bytes, limits, look) {
    const { sizes, quality, sharpen } = { ...LOOK, ...look };
    const original = await cleanPhoto(bytes, limits);
    const sharp = await library();
    if (!sharp) return [{ sizes: Object.keys(sizes), ...original }];

    const files = [];
    for (const [size, edge] of Object.entries(sizes)) {
        let drawn;
        try {
            // from the bytes as received: the note that says how the picture is turned is needed here
            const picture = sharp(bytes, { limitInputPixels: MAX_PIXELS })
                .rotate()
                .resize({ width: edge, height: edge, fit: 'inside', withoutEnlargement: true });
            drawn = await (sharpen ? picture.sharpen(sharpen) : picture).webp({ quality }).toBuffer();
        } catch (error) {
            console.error('Card photos: could not be drawn:', error.message);
            throw new PhotoError('is damaged or incomplete');
        }
        files.push({ sizes: [size], ...await cleanPhoto(drawn, { minSide: 1, maxBytes: Infinity }) });
    }
    return files;
}
