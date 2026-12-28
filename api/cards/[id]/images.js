/**
 * Card Image Upload API
 * POST /api/cards/[id]/images
 *
 * Accepts JSON body with base64-encoded images:
 * {
 *   "front": "data:image/jpeg;base64,...",   // required
 *   "back": "data:image/jpeg;base64,...",    // required
 *   "angle1": "data:image/jpeg;base64,...",  // optional - corner/edge detail
 *   "angle2": "data:image/jpeg;base64,..."   // optional - surface detail
 * }
 *
 * Images are stored in Vercel Blob, card data updated in MongoDB.
 * Requires authentication and card ownership.
 */

import { put } from '@vercel/blob';
import { getCollection } from '../../lib/mongodb.js';
import { authenticate } from '../../lib/auth.js';

const MAX_FILE_SIZE = 10 * 1024 * 1024; // 10MB max per image

function parseDataUrl(dataUrl) {
    const match = dataUrl.match(/^data:image\/(jpeg|jpg|png|webp|gif|heic|heif);base64,(.+)$/i);
    if (!match) return null;
    const mimeType = match[1].toLowerCase();
    const contentType = mimeType === 'jpg' ? 'image/jpeg' : `image/${mimeType}`;
    return {
        mimeType,
        contentType,
        buffer: Buffer.from(match[2], 'base64')
    };
}

async function uploadToBlob(buffer, contentType, cardId, imageName) {
    const filename = `cards/${cardId}/${imageName}.webp`;

    // Upload to Vercel Blob
    const blob = await put(filename, buffer, {
        access: 'public',
        contentType: 'image/webp',
        addRandomSuffix: false, // Use exact filename
    });

    return blob.url;
}

export default async function handler(req, res) {
    // CORS headers
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');
    res.setHeader('Access-Control-Allow-Credentials', 'true');

    if (req.method === 'OPTIONS') {
        return res.status(200).end();
    }

    if (req.method !== 'POST') {
        return res.status(405).json({ error: 'Method not allowed' });
    }

    try {
        // Authenticate user
        const user = await authenticate(req);
        if (!user) {
            return res.status(401).json({ error: 'Authentication required' });
        }

        const cardId = req.query.id;

        // Validate card ID format
        if (!/^[a-zA-Z0-9-]+$/.test(cardId)) {
            return res.status(400).json({ error: 'Invalid card ID format' });
        }

        // Load card from MongoDB
        const cards = await getCollection('cards');
        const card = await cards.findOne({ id: cardId });

        if (!card) {
            return res.status(404).json({ error: 'Card not found' });
        }

        // Verify ownership
        const userId = user.userId || user._id?.toString();
        if (card.ownerId !== userId) {
            return res.status(403).json({ error: 'You do not own this card' });
        }

        // Parse request body
        const { front, back, angle1, angle2 } = req.body || {};

        // Both front and back are required
        if (!front) {
            return res.status(400).json({ error: 'Front image is required' });
        }
        if (!back) {
            return res.status(400).json({ error: 'Back image is required' });
        }

        // Parse and validate images
        const frontData = parseDataUrl(front);
        if (!frontData) {
            return res.status(400).json({ error: 'Invalid front image format' });
        }
        if (frontData.buffer.length > MAX_FILE_SIZE) {
            return res.status(400).json({ error: 'Front image too large. Max 10MB.' });
        }

        const backData = parseDataUrl(back);
        if (!backData) {
            return res.status(400).json({ error: 'Invalid back image format' });
        }
        if (backData.buffer.length > MAX_FILE_SIZE) {
            return res.status(400).json({ error: 'Back image too large. Max 10MB.' });
        }

        let angle1Data = null;
        if (angle1) {
            angle1Data = parseDataUrl(angle1);
            if (!angle1Data) {
                return res.status(400).json({ error: 'Invalid angle1 image format' });
            }
            if (angle1Data.buffer.length > MAX_FILE_SIZE) {
                return res.status(400).json({ error: 'Angle1 image too large. Max 10MB.' });
            }
        }

        let angle2Data = null;
        if (angle2) {
            angle2Data = parseDataUrl(angle2);
            if (!angle2Data) {
                return res.status(400).json({ error: 'Invalid angle2 image format' });
            }
            if (angle2Data.buffer.length > MAX_FILE_SIZE) {
                return res.status(400).json({ error: 'Angle2 image too large. Max 10MB.' });
            }
        }

        // Upload images to Vercel Blob
        const images = { displayMode: 'card' };

        // Front image - format compatible with sc-card-viewer
        const frontUrl = await uploadToBlob(frontData.buffer, frontData.contentType, cardId, 'front');
        images.front = {
            renditions: {
                sm: frontUrl,
                md: frontUrl,
                lg: frontUrl,
                w: 400,
                h: 560,
                holder: null
            }
        };

        // Back image
        const backUrl = await uploadToBlob(backData.buffer, backData.contentType, cardId, 'back');
        images.back = {
            renditions: {
                sm: backUrl,
                md: backUrl,
                lg: backUrl,
                w: 400,
                h: 560,
                holder: null
            }
        };

        // Angle images (optional) - stored separately for grading
        if (angle1Data) {
            const angle1Url = await uploadToBlob(angle1Data.buffer, angle1Data.contentType, cardId, 'angle1');
            images.angle1 = { url: angle1Url };
        }

        if (angle2Data) {
            const angle2Url = await uploadToBlob(angle2Data.buffer, angle2Data.contentType, cardId, 'angle2');
            images.angle2 = { url: angle2Url };
        }

        // Update card in MongoDB
        const updateResult = await cards.updateOne(
            { id: cardId },
            {
                $set: {
                    images,
                    updatedAt: new Date().toISOString()
                }
            }
        );

        if (updateResult.matchedCount === 0) {
            return res.status(500).json({ error: 'Failed to update card' });
        }

        return res.status(200).json({
            success: true,
            message: 'Images uploaded successfully',
            images
        });

    } catch (error) {
        console.error('Image upload error:', error);
        return res.status(500).json({
            error: 'Failed to process images',
            message: error.message
        });
    }
}
