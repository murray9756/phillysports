/**
 * Where card photos are kept. The only file that knows the store (today Vercel Blob); it receives files that are
 * already checked and cleaned, and returns the address the page uses.
 */

import { randomBytes } from 'node:crypto';
import { put, del } from '@vercel/blob';

const EXTENSIONS = { 'image/webp': 'webp', 'image/jpeg': 'jpg', 'image/png': 'png' };

/** A new name for each upload: nothing is overwritten and browsers never show an old picture. */
export async function savePhoto(cardId, name, { bytes, type }) {
    const blob = await put(`cards/${cardId}/${name}-${randomBytes(8).toString('hex')}.${EXTENSIONS[type]}`, bytes, {
        access: 'public',
        contentType: type,
        addRandomSuffix: false
    });
    return blob.url;
}

/** True for an address of this store that belongs to this card. */
export function isStoredPhoto(url, cardId) {
    try {
        const { protocol, hostname, pathname } = new URL(url);
        return protocol === 'https:' && hostname.endsWith('.public.blob.vercel-storage.com') && pathname.startsWith(`/cards/${cardId}/`);
    } catch {
        return false;
    }
}

/** Delete the photos of this card that are in the store; returns how many. A failure is an error. */
export async function deletePhotos(urls, cardId) {
    const own = [...new Set(urls)].filter((url) => isStoredPhoto(url, cardId));
    if (own.length) await del(own);
    return own.length;
}

/** Remove photos that are no longer used. A failure leaves a file behind and is only logged. */
export async function removePhotos(urls, cardId) {
    try {
        await deletePhotos(urls, cardId);
    } catch (error) {
        console.error('Card photos: old files could not be removed:', cardId, error.message);
    }
}
