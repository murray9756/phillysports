// Base class for the light-DOM custom elements. No shadow DOM: the scoped
// stylesheet (app/cards.css) styles them.

export class ScElement extends HTMLElement {
  /** Property names that may have been set before the element upgraded. */
  static props = [];

  connectedCallback() {
    for (const p of this.constructor.props) {
      if (Object.prototype.hasOwnProperty.call(this, p)) {
        const v = this[p];
        delete this[p];
        this[p] = v;
      }
    }
    if (!this._scInit) {
      this._scInit = true;
      if (this.setup) this.setup();
    }
    if (this.connected) this.connected();
    this.update();
  }

  disconnectedCallback() {
    if (this.disconnected) this.disconnected();
  }

  attributeChangedCallback(name, oldV, newV) {
    if (oldV === newV || !this._scInit) return;
    if (this.attributeChanged && this.attributeChanged(name, oldV, newV) === false) return;
    this.requestUpdate();
  }

  /** Batch updates into one microtask. */
  requestUpdate() {
    if (this._scPending) return;
    this._scPending = true;
    queueMicrotask(() => {
      this._scPending = false;
      if (this.isConnected && this._scInit) this.update();
    });
  }

  update() { if (this.render) this.render(); }
}

export function define(name, cls) {
  if (typeof customElements !== 'undefined' && !customElements.get(name)) customElements.define(name, cls);
  return cls;
}
