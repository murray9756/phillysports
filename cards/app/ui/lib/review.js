// Words for the review state of a card, as its owner sees it. The rules are on the server: api/cards/_lib/review.js.

const STATES = {
  approved: { label: 'Approved', kind: 'success', text: 'Approved. Everybody can see this card.' },
  pending: { label: 'Waiting for review', kind: 'warning', text: 'Only you can see this card until a moderator has approved it.' },
  rejected: { label: 'Not approved', kind: 'danger', text: 'Only you can see this card. If you change it, it will be reviewed again.' },
  hidden: { label: 'Hidden by a moderator', kind: 'danger', text: 'Only you can see this card. It cannot be changed, only deleted.' },
  'edit-pending': { label: 'Changes waiting for review', kind: 'warning', text: 'You see the card with your changes. Others see the approved version until a moderator has approved them.' },
  'edit-rejected': { label: 'Changes not approved', kind: 'danger', text: 'You see the card with your changes. Others see the approved version. If you edit the card, it will be reviewed again.' },
};

/** {cls, label, text} of a state, or null when there is none (a card of somebody else). */
export function reviewInfo(state) {
  const s = STATES[state];
  return s ? { cls: `pill pill--${s.kind}`, label: s.label, text: s.text } : null;
}

/** True for a card that everybody can see. */
export const isShown = (review) => !review || ['approved', 'edit-pending', 'edit-rejected'].includes(review.state);

export const REPORT_REASONS = {
  'not-a-card': 'Not a card or collectible', 'not-owners-photo': 'Photo is not the owner\'s own', offensive: 'Offensive', spam: 'Spam',
  scam: 'Looks like a scam', 'personal-details': 'Shows personal details', other: 'Something else',
};
