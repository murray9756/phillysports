// Wording of the section, taken from the page (data-* attributes on #cards-root in cards/index.html).
const root = typeof document === 'undefined' ? null : document.getElementById('cards-root');
const read = (key, fallback) => (root && root.dataset[key]) || fallback;

export const SECTION = {
  name: read('section', 'Trading Cards'),
  owner: read('owner', ''),
  status: read('status', ''),
};
