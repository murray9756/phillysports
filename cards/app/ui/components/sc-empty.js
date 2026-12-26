// <sc-empty icon="search" heading="No cards match" message="Try removing a filter.">
//   <button class="btn">Clear filters</button>     <- children become the actions row
// </sc-empty>
import { ScElement, define } from './base.js';
import { esc, icon } from '../lib/dom.js';

export class ScEmpty extends ScElement {
  static observedAttributes = ['icon', 'heading', 'message'];

  setup() {
    this._actions = Array.from(this.childNodes).filter((n) => n.nodeType === 1 || n.textContent.trim());
    this.innerHTML = '<div class="sc-empty"><div class="sc-empty__icon"></div><h3 class="sc-empty__heading"></h3><p class="sc-empty__msg muted"></p><div class="sc-empty__actions cluster"></div></div>';
    this.querySelector('.sc-empty__actions').append(...this._actions);
    this.setAttribute('role', 'status');
  }

  render() {
    const i = this.getAttribute('icon') || 'cards';
    this.querySelector('.sc-empty__icon').innerHTML = i === 'none' ? '' : String(icon(i === 'cards' ? 'card' : i, { cls: 'icon--lg' }));
    const h = this.querySelector('.sc-empty__heading');
    h.textContent = this.getAttribute('heading') || 'Nothing here yet';
    const m = this.querySelector('.sc-empty__msg');
    m.textContent = this.getAttribute('message') || '';
    m.hidden = !m.textContent;
    this.querySelector('.sc-empty__actions').hidden = !this._actions.length;
  }
}

define('sc-empty', ScEmpty);
