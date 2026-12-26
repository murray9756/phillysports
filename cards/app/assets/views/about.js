// About view (#/about): about.md rendered with the markdown subset.
import { html } from '../../ui/lib/dom.js';
import { markdown } from '../lib/markdown.js';
import { siteOptions } from '../lib/model.js';

let cache = null;

export async function renderAbout(app, root, isCurrent) {
  const opts = siteOptions(app.index);
  app.title('About');
  if (cache === null) {
    root.innerHTML = '<section class="container section" aria-busy="true"><div class="skeleton site-skel-title"></div></section>';
    try {
      const res = await fetch('about.md', { cache: 'no-cache' });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      cache = await res.text();
    } catch (err) {
      if (!isCurrent()) return;
      root.innerHTML = String(html`<section class="container section"><sc-empty icon="info" heading="About ${opts.title}" message="This page could not be loaded right now."><a class="btn btn--primary" href="#/">Browse the gallery</a></sc-empty></section>`);
      return;
    }
  }
  if (!isCurrent()) return;
  root.innerHTML = `<section class="container section"><article class="prose site-about">${markdown(cache)}</article>
    <p class="cluster site-actions"><a class="btn btn--primary" href="#/">Browse the gallery</a><a class="btn btn--ghost" href="#/stats">See the stats</a></p></section>`;
}
