/**
 * Steps between "bytes of a photo" and "entry in card.images", shared by the upload and the clean-up of older photos.
 */

import { cleanPhoto } from './photo.js';
import { makeRenditions } from './renditions.js';
import { removePhotos, savePhoto } from './photo-store.js';

export const PHOTO_SIDES = ['front', 'back', 'angle1', 'angle2'];

/** Every address in one entry of card.images. */
export function photoUrls(side) {
    const r = side?.renditions;
    return [side?.url, ...[r, r?.holder].flatMap((set) => [set?.sm, set?.md, set?.lg])].filter((url) => typeof url === 'string');
}

/** Every address in card.images, the picture for link previews included. */
export const allPhotoUrls = (images) => [...PHOTO_SIDES.flatMap((name) => photoUrls(images?.[name])), images?.og].filter((url) => typeof url === 'string');

/**
 * Check, clean and store one photo.
 * @returns {Promise<object>} front/back: {renditions: {sm, md, lg, w, h, holder}}, angle shots: {url}; `clean` marks the version of these steps,
 *          `bytes` is what the files take in the store
 */
export async function storeSide(cardId, name, bytes, limits, look) {
    let files = await makeRenditions(bytes, limits, look);
    const largest = files[files.length - 1];
    const detail = name.startsWith('angle');
    if (detail) files = [largest]; // detail shots are only used in full size
    const urls = {};
    try {
        for (const file of files) {
            const url = await savePhoto(cardId, file.sizes.length === 1 ? `${name}-${file.sizes[0]}` : name, file);
            for (const size of file.sizes) urls[size] = url;
        }
    } catch (error) {
        await removePhotos(Object.values(urls), cardId);
        throw error;
    }
    const stored = { clean: 1, bytes: files.reduce((n, file) => n + file.bytes.length, 0) };
    return detail ? { url: urls.lg, ...stored } : { renditions: { ...urls, w: largest.w, h: largest.h, holder: null }, ...stored };
}

/**
 * A photo that is in the store in three sizes already (scripts/bulk-image-match.js): each file is only cleaned, not drawn again,
 * so that it keeps its size and quality.
 */
async function cleanSizes(cardId, name, side, download, limits) {
    const { sm, md, lg } = side.renditions;
    const urls = {};
    let bytes = 0;
    try {
        for (const [size, url] of Object.entries({ sm, md, lg })) {
            const file = await cleanPhoto(await download(url), limits);
            urls[size] = await savePhoto(cardId, `${name}-${size}`, file);
            bytes += file.bytes.length;
        }
    } catch (error) {
        await removePhotos(Object.values(urls), cardId);
        throw error;
    }
    return { ...side, renditions: { ...side.renditions, ...urls }, clean: 1, bytes };
}

/** Clean and store photos that were uploaded before this check existed. See scripts/clean-card-photos.js. */
export async function cleanStoredPhotos({ cards, download, apply = false, isOurs, log = console.log }) {
    const limits = { maxBytes: 12 * 1024 * 1024, minSide: 1 };
    const result = { cards: 0, found: 0, cleaned: 0, failed: 0 };
    for await (const card of cards.find({}, { projection: { id: 1, images: 1 } }).sort({ _id: -1 })) {
        result.cards++;
        for (const name of PHOTO_SIDES) {
            const side = card.images?.[name];
            const old = photoUrls(side).filter((url) => isOurs(url, card.id));
            if (!old.length || side.clean) continue;
            result.found++;
            if (!apply) { log(`${card.id} ${name}: to be cleaned`); continue; }
            try {
                const source = side.renditions?.lg || side.url || old[0];
                const r = side.renditions;
                const drawn = r && !r.holder && new Set([r.sm, r.md, r.lg].filter((url) => isOurs(url, card.id))).size === 3;
                const next = drawn ? await cleanSizes(card.id, name, side, download, limits) : await storeSide(card.id, name, await download(source), limits);
                // only when the photo is still the one that was read
                const field = side.renditions ? `images.${name}.renditions.lg` : `images.${name}.url`;
                const { matchedCount } = await cards.updateOne({ id: card.id, [field]: source }, { $set: { [`images.${name}`]: next } });
                await removePhotos(matchedCount ? old : photoUrls(next), card.id);
                if (!matchedCount) throw new Error('the photo was changed in the meantime');
                result.cleaned++;
                log(`${card.id} ${name}: cleaned`);
            } catch (error) {
                result.failed++;
                log(`${card.id} ${name}: NOT cleaned, please replace this photo (${error.message})`);
            }
        }
    }
    return result;
}

const isStatic = (url) => typeof url === 'string' && url.startsWith('img/');

/**
 * Move the pictures of the founding cards from the static files (cards/img/) into the store.
 * See scripts/migrate-founding-card-images.js. The files already have the right sizes, so they are only checked and
 * cleaned, not drawn again. A card is changed in one step after all its pictures are stored; when anything fails it
 * stays as it is and the next run takes it up again. Cards without static addresses are skipped.
 *
 * @param {(file: string) => Promise<Buffer>} read file under cards/, such as "img/<id>/front-sm.webp"
 */
export async function moveStaticPhotos({ cards, read, apply = false, log = console.log }) {
    const limits = { minSide: 1 };
    const result = { cards: 0, found: 0, files: 0, bytes: 0, moved: 0, failed: 0 };
    for await (const { id, images } of cards.find({}, { projection: { id: 1, images: 1 } }).sort({ _id: -1 })) {
        result.cards++;
        const addresses = [...new Set(allPhotoUrls(images).filter(isStatic))]; // two sizes may share one file
        if (!addresses.length) continue;
        result.found++;
        const stored = new Map(); // old address -> { url, bytes }
        try {
            const files = [];
            for (const address of addresses) {
                const [, folder, name] = /^img\/([A-Za-z0-9-]+)\/([a-z0-9-]+)\.(?:webp|jpg|png)(?:\?.*)?$/.exec(address) || [];
                if (folder !== id) throw new Error(`unexpected address ${address}`);
                files.push({ address, name, ...await cleanPhoto(await read(address.split('?')[0]), limits) });
            }
            const bytes = files.reduce((n, file) => n + file.bytes.length, 0);
            if (apply) {
                for (const file of files) stored.set(file.address, { url: await savePhoto(id, file.name, file), bytes: file.bytes.length });

                const move = (value) => {
                    if (value === null || typeof value !== 'object') return stored.get(value)?.url ?? value;
                    return Array.isArray(value) ? value.map(move) : Object.fromEntries(Object.entries(value).map(([key, v]) => [key, move(v)]));
                };
                const next = move(images);
                for (const name of PHOTO_SIDES) {
                    const own = [...new Set(photoUrls(images[name]))].filter((url) => stored.has(url));
                    if (own.length) Object.assign(next[name], { clean: 1, bytes: own.reduce((n, url) => n + stored.get(url).bytes, 0) });
                }
                // only when the pictures are still the ones that were read
                let matchedCount;
                try {
                    ({ matchedCount } = await cards.updateOne({ id, images }, { $set: { images: next } }));
                } catch (error) {
                    stored.clear(); // the card may have been changed all the same: its new files must stay
                    throw error;
                }
                if (!matchedCount) throw new Error('the pictures were changed in the meantime');
                result.moved++;
            }
            result.files += files.length;
            result.bytes += bytes;
            log(`${id}: ${files.length} files ${apply ? 'moved' : 'to be moved'}`);
        } catch (error) {
            await removePhotos([...stored.values()].map(({ url }) => url), id);
            result.failed++;
            log(`${id}: NOT moved (${error.message})`);
        }
    }
    return result;
}
