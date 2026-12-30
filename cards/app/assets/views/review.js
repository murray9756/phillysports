// Moderators' page (#/review?kind=waiting|reports|hidden|rejected): what waits, with every field and photo that would become
// public, and the decisions. Admins only: the server refuses the list and every decision to anybody else.
import { html } from '../../ui/lib/dom.js';
import { date, titleCase } from '../../ui/lib/format.js';
import { toast } from '../../ui/components/sc-toast.js';
import { REPORT_REASONS, reviewInfo } from '../../ui/lib/review.js';

const KINDS = {
  waiting: ['Waiting', 'approve reject hide'],
  reports: ['Reports', 'hide dismiss'],
  hidden: ['Hidden', 'restore delete-photos'],
  rejected: ['Not approved', 'approve hide'],
};
const DONE = { approve: 'Approved', reject: 'Not approved', hide: 'Card hidden', restore: 'Card restored', dismiss: 'Reports closed', 'delete-photos': 'Photos deleted' };

/** A stored value in words: lists with commas, objects as "name: value". */
function words(v) {
  if (v === null || v === undefined || v === '') return '—';
  if (Array.isArray(v)) return v.map(words).join(', ') || '—';
  if (typeof v === 'object') return Object.entries(v).filter(([, x]) => x !== null && x !== '').map(([k, x]) => `${k}: ${words(x)}`).join(', ') || '—';
  return typeof v === 'boolean' ? (v ? 'Yes' : 'No') : String(v);
}
const fieldName = (path) => titleCase(path.replace(/^details\./, '').replace(/\./g, ' ').replace(/([a-z])([A-Z])/g, '$1 $2'));
const photo = (address, label) => (address ? html`<a href="${address}" target="_blank" rel="noopener noreferrer"><img src="${address}" alt="${label}" loading="lazy"></a>` : html`<span class="muted text-sm">none</span>`);

function cardBlock(row) {
  const { shown } = row;
  if (!shown) return html`<p class="muted">This record cannot be shown.</p>`;
  const edit = shown.kind === 'edit';
  return html`
    ${shown.fields.length ? html`<div class="table-wrap"><table class="table table--compact"><caption class="visually-hidden">${edit ? 'Changed details' : 'Details'}</caption>
      <thead><tr><th scope="col">Field</th>${edit ? html`<th scope="col">Now public</th><th scope="col">New</th>` : html`<th scope="col">Entry</th>`}</tr></thead>
      <tbody>${shown.fields.map((f) => html`<tr data-field="${f.field}"><th scope="row">${fieldName(f.field)}</th>${edit ? html`<td>${words(f.before)}</td>` : ''}<td>${words(f.after)}</td></tr>`)}</tbody></table></div>` : ''}
    ${shown.photos.length ? html`<div class="site-review__photos">${shown.photos.map((p) => html`<figure data-side="${p.side}"><figcaption class="text-xs muted">${titleCase(p.side)}${edit ? ' (now public, new)' : ''}</figcaption>
      <div class="cluster">${edit ? photo(p.before, `${p.side}, now public`) : ''}${photo(p.after, `${p.side}, new`)}</div></figure>`)}</div>` : !edit ? html`<p class="text-sm muted">No photo yet.</p>` : ''}`;
}

function rowHtml(row, kind, actions) {
  const card = kind === 'reports' ? row.card : row;
  const id = kind === 'reports' ? row.cardId : row.id;
  const state = card && reviewInfo(card.state);
  return html`<li class="panel stack stack--sm" data-row="${id}">
    <h2 class="panel__title">${card?.shown?.title || (card ? id : 'Card deleted by its owner')}</h2>
    <p class="text-sm muted cluster">${state ? html`<span class="${state.cls}">${state.label}</span>` : ''}${card?.owner ? html`<span>Owner: ${card.owner}</span>` : ''}${card?.since && kind !== 'reports' && kind !== 'hidden' ? html`<span>Sent ${date(card.since)}</span>` : ''}<span>${id}</span></p>
    ${kind === 'reports' ? html`<p><strong>${REPORT_REASONS[row.reason] || row.reason}</strong> · reported by ${row.reporter || 'a former member'}, ${date(row.createdAt)}</p>${row.note ? html`<p>${row.note}</p>` : ''}` : ''}
    ${card?.hidden && card.hiddenReason ? html`<p>Hidden: ${card.hiddenReason}</p>` : ''}
    ${kind === 'rejected' && card.reason ? html`<p>Reason: ${card.reason}</p>` : ''}
    ${card ? cardBlock(card) : ''}
    <sc-moderate-card card-id="${id}" rev="${card ? card.rev : ''}" actions="${card ? actions : 'dismiss'}"></sc-moderate-card>
  </li>`;
}

export async function renderReview(app, root, loc, isCurrent) {
  const asked = loc.query.get('kind');
  const kind = Object.hasOwn(KINDS, asked || '') ? asked : 'waiting';
  app.title('Review');
  const res = await fetch(`/api/cards/admin/queue?kind=${kind}`, { credentials: 'include', cache: 'no-store' });
  const data = await res.json().catch(() => ({}));
  if (!isCurrent()) return;
  if (!res.ok) {
    const refused = res.status === 401 || res.status === 403;
    root.innerHTML = String(html`<section class="container section"><sc-empty icon="error" heading="${refused ? 'For moderators only' : 'The list could not be loaded'}" message="${refused ? 'Sign in with a moderator account to review cards.' : 'Please try again in a moment.'}">
      <a class="btn btn--primary" href="#/">Back to the gallery</a></sc-empty></section>`);
    return;
  }
  const [, actions] = KINDS[kind];
  root.innerHTML = String(html`<section class="container section site-review" aria-labelledby="review-h">
    <header class="site-pagehead"><h1 id="review-h">Review</h1></header>
    <nav class="cluster" aria-label="Lists">${Object.entries(KINDS).map(([key, [label]]) => html`<a class="btn btn--sm ${key === kind ? 'btn--primary' : 'btn--outline'}" href="#/review?kind=${key}" ${key === kind ? 'aria-current=page' : ''} data-kind="${key}">${label} (${data.counts[key]})</a>`)}</nav>
    ${kind === 'hidden' ? html`<p class="text-sm muted">A hidden card is gone from every page. A photo whose address somebody already has can still be opened until it is deleted here.</p>` : ''}
    ${data.rows.length ? html`<ul class="stack site-review__list">${data.rows.map((row) => rowHtml(row, kind, actions))}</ul>` : html`<p class="muted" data-none>Nothing here.</p>`}
    ${data.counts[kind] > data.rows.length ? html`<p class="text-sm muted">The oldest ${data.rows.length} are shown.</p>` : ''}
  </section>`);
  root.querySelector('.site-review').addEventListener('sc-decided', async (e) => {
    app.itemCache.delete(e.detail.cardId);
    app.stale = true;
    toast(DONE[e.detail.decision], { kind: 'success', timeout: 3000 });
    if (isCurrent()) await renderReview(app, root, loc, isCurrent);
  });
}
