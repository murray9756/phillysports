/**
 * Text rules for what members send: no HTML, no contact details, no invisible characters.
 */

const PHONE_RE = /(?<!\d)(?:\+?\d{1,2}[ .\u2010-\u2015-]?)?(?:\(\d{3}\) ?|\d{3}[ .\u2010-\u2015-])\d{3}[ .\u2010-\u2015-]?\d{4}(?!\d)|(?<!\d)\d{10,11}(?!\d)|\+\d[\d ().\u2010-\u2015-]{7,}\d/;
const WEB_RE = /\b[a-z][a-z0-9+.-]*:\/\/|(?:^|\s)\/\/\w|\bwww\.|\b(?:https?|javascript|vbscript|data|mailto|tel):|\b[a-z0-9-]{2,}\.(?:com|net|org|info|biz|shop|store|online|site|app|io|gg|ly|me|tv|co|us|uk|ca|edu|gov)\b/i;
// Control, invisible, text-direction, private-use characters and stacked accents
const HIDDEN_RE = /[\p{C}\p{Zl}\p{Zp}\u034f\u115f\u1160\u17b4\u17b5\u180b-\u180f\u2800\u3164\ufe00-\ufe0e\uffa0\ufffd\u{e0100}-\u{e01ef}]|\p{M}{4,}/u;
const MAX_GROWTH = 200; // some single signs unfold to many letters, which makes the patterns slow

/**
 * Why a text may not be saved, or null.
 * basic: only the HTML and invisible-character rules (certificate numbers, sale titles, ...); a lone < or > as in
 * "sales >= 28" is fine there. digits: long numbers are allowed (certificate and card numbers look like phone numbers).
 */
export function textProblem(s, max, { basic = false, digits = false } = {}) {
    if (s.length > max) return `is longer than ${max} characters`;
    if (HIDDEN_RE.test(s)) return 'contains control or invisible characters';
    const n = s.normalize('NFKC'); // look-alike letters, digits and signs count as the plain ones
    if (n.length > s.length + MAX_GROWTH) return 'contains too many special characters';
    if ((basic ? /<\s*[a-z!/?]/i : /[<>]/).test(n) || /&(?:#x?[0-9a-f]+|(?:lt|gt|amp|quot|apos|nbsp)\b)/i.test(n)) return 'contains HTML ("<", ">" or an entity)';
    if (basic) return null;
    if (/[^\s@]+\s?@\s?[^\s@]+\.[^\s@]+/.test(n)) return 'contains an e-mail address';
    if (/@[a-z_]\w/i.test(n)) return 'contains an account name (@...)';
    if (!digits && PHONE_RE.test(n)) return 'contains a phone number';
    if (WEB_RE.test(n)) return 'contains a web address';
    return null;
}
