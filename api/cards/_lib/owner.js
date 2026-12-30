/**
 * Whose card is it. The site stores the owner's id as text; scripts/assign-card-owners.js stores it as an ObjectId. Both count.
 */

import { ObjectId } from 'mongodb';

/** The owner's id as text, or '' */
export const ownerIdOf = (doc) => (typeof doc?.ownerId === 'string' ? doc.ownerId : doc?.ownerId?._bsontype ? doc.ownerId.toString() : '');

export const isOwnedBy = (doc, userId) => typeof userId === 'string' && userId !== '' && ownerIdOf(doc) === userId;

/** Filter for all cards of a member. */
export const cardsOf = (userId) => ({ ownerId: { $in: [userId, ...(ObjectId.isValid(userId) ? [new ObjectId(userId)] : [])] } });
