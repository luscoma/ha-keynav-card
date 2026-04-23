const VERSION = "0.1.0";

// ---- shadow-DOM-aware helpers ----

function querySelectorAllDeep(selector, root = document) {
  const results = [];
  const walk = (node) => {
    if (!node) return;
    if (node.querySelectorAll) {
      results.push(...node.querySelectorAll(selector));
      for (const el of node.querySelectorAll("*")) {
        if (el.shadowRoot) walk(el.shadowRoot);
      }
    }
    if (node.shadowRoot) walk(node.shadowRoot);
  };
  walk(root);
  return results;
}

function findDeepActiveElement() {
  let el = document.activeElement;
  while (el?.shadowRoot?.activeElement) {
    el = el.shadowRoot.activeElement;
  }
  return el;
}

function climb(node) {
  return node?.parentNode || node?.host || null;
}

function findViewRoot(startEl) {
  let node = startEl;
  while (node) {
    if (node.localName === "hui-view" || node.localName === "hui-panel-view") {
      return node;
    }
    node = climb(node);
  }
  return null;
}


function indexOfContaining(els, active) {
  let node = active;
  while (node) {
    const i = els.indexOf(node);
    if (i !== -1) return i;
    node = climb(node);
  }
  return -1;
}

function isVisible(el) {
  if (typeof el.checkVisibility === "function") return el.checkVisibility();
  return !!(el.offsetWidth || el.offsetHeight || el.getClientRects().length);
}

function isTypingContext(el) {
  if (!el) return false;
  const tag = el.localName;
  if (tag === "input" || tag === "textarea" || tag === "select") return true;
  if (el.isContentEditable) return true;
  return false;
}

// ---- controller (singleton, ref-counted) ----

class KeynavController {
  constructor() {
    this.cards = new Set();
    this._listener = null;
  }

  register(card) {
    this.cards.add(card);
    if (!this._listener) {
      this._listener = (e) => this._onKey(e);
      document.addEventListener("keydown", this._listener, true);
    }
  }

  unregister(card) {
    this.cards.delete(card);
    if (this.cards.size === 0 && this._listener) {
      document.removeEventListener("keydown", this._listener, true);
      this._listener = null;
    }
  }

  _activeCard() {
    return this.cards.values().next().value ?? null;
  }

  _onKey(e) {
    if (e.defaultPrevented) return;
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    if (window.location.search.includes("edit=1")) return;

    const card = this._activeCard();
    if (!card) return;

    const cfg = card._config || {};
    const keys = cfg.keys || { next: "ArrowRight", prev: "ArrowLeft" };
    const direction =
      e.key === (keys.next || "ArrowRight") ? 1 :
      e.key === (keys.prev || "ArrowLeft") ? -1 : 0;
    if (!direction) return;

    const active = findDeepActiveElement();
    if (cfg.ignore_typing !== false && isTypingContext(active)) return;

    const viewRoot = findViewRoot(card);
    const scope = cfg.scope === "document" ? document : (viewRoot || document);

    if (cfg.scope !== "document" && viewRoot) {
      if (!viewRoot.matches(":focus-within") && active && active !== document.body) return;
    }

    const els = querySelectorAllDeep('[tabindex="0"]', scope).filter(isVisible);
    if (els.length === 0) return;

    const idx = indexOfContaining(els, active);
    const wrap = cfg.wrap !== false;
    let nextIdx = idx + direction;
    if (idx === -1) nextIdx = direction > 0 ? 0 : els.length - 1;
    if (nextIdx >= els.length) nextIdx = wrap ? 0 : els.length - 1;
    if (nextIdx < 0) nextIdx = wrap ? els.length - 1 : 0;

    els[nextIdx].focus();
    e.preventDefault();
    e.stopPropagation();
  }
}

const controller = (window.__keynavController ||= new KeynavController());

// ---- card element ----

class KeynavCard extends HTMLElement {
  setConfig(config) {
    this._config = {
      wrap: true,
      scope: "view",
      ignore_typing: true,
      keys: { next: "ArrowRight", prev: "ArrowLeft" },
      ...(config || {}),
    };
    this._render();
  }

  set hass(hass) {
    this._hass = hass;
  }

  connectedCallback() {
    controller.register(this);
  }

  disconnectedCallback() {
    controller.unregister(this);
  }

  getCardSize() {
    return 0;
  }

  getLayoutOptions() {
    return { grid_rows: 0, grid_columns: 0 };
  }

  _render() {
    if (!this.shadowRoot) this.attachShadow({ mode: "open" });
    this.shadowRoot.innerHTML = `
      <style>
        :host { display: block; }
        .badge {
          display: none;
          padding: 6px 10px;
          font: 12px/1.4 var(--primary-font-family, sans-serif);
          color: var(--secondary-text-color, #888);
          border: 1px dashed var(--divider-color, #ccc);
          border-radius: 6px;
          background: var(--card-background-color, transparent);
        }
        :host-context(hui-card-preview) .badge,
        :host-context(.edit-mode) .badge { display: inline-block; }
      </style>
      <div class="badge">⌨ Keynav</div>
    `;
  }

  static getConfigElement() {
    return document.createElement("keynav-card-editor");
  }

  static getStubConfig() {
    return { wrap: true, scope: "view" };
  }
}

// ---- editor ----

class KeynavCardEditor extends HTMLElement {
  setConfig(config) {
    this._config = config || {};
    this._render();
  }

  set hass(hass) {
    this._hass = hass;
    this._render();
  }

  _render() {
    if (!this.shadowRoot) this.attachShadow({ mode: "open" });
    if (!this._hass || !this._config) return;

    const schema = [
      { name: "wrap", selector: { boolean: {} } },
      { name: "ignore_typing", selector: { boolean: {} } },
      {
        name: "scope",
        selector: {
          select: {
            mode: "dropdown",
            options: [
              { value: "view", label: "Current view" },
              { value: "document", label: "Entire document" },
            ],
          },
        },
      },
      {
        name: "keys",
        type: "expandable",
        schema: [
          { name: "next", selector: { text: {} } },
          { name: "prev", selector: { text: {} } },
        ],
      },
    ];

    const data = {
      wrap: this._config.wrap !== false,
      ignore_typing: this._config.ignore_typing !== false,
      scope: this._config.scope || "view",
      keys: {
        next: this._config.keys?.next || "ArrowRight",
        prev: this._config.keys?.prev || "ArrowLeft",
      },
    };

    if (!this._form) {
      this._form = document.createElement("ha-form");
      this._form.computeLabel = (s) =>
        ({
          wrap: "Wrap around",
          ignore_typing: "Ignore keys while typing",
          scope: "Scope",
          keys: "Key bindings",
          next: "Next key",
          prev: "Previous key",
        }[s.name] || s.name);
      this._form.addEventListener("value-changed", (e) => {
        this._config = { ...this._config, ...e.detail.value };
        this.dispatchEvent(
          new CustomEvent("config-changed", {
            detail: { config: this._config },
            bubbles: true,
            composed: true,
          })
        );
      });
      this.shadowRoot.appendChild(this._form);
    }

    this._form.hass = this._hass;
    this._form.schema = schema;
    this._form.data = data;
  }
}

// ---- registration ----

if (!customElements.get("keynav-card")) {
  customElements.define("keynav-card", KeynavCard);
}
if (!customElements.get("keynav-card-editor")) {
  customElements.define("keynav-card-editor", KeynavCardEditor);
}

window.customCards = window.customCards || [];
if (!window.customCards.find((c) => c.type === "keynav-card")) {
  window.customCards.push({
    type: "keynav-card",
    name: "Keynav",
    description: "Arrow-key navigation across focusable dashboard elements.",
    preview: false,
  });
}

console.info(
  `%c KEYNAV-CARD %c v${VERSION} `,
  "color:white;background:#3498db;font-weight:700",
  "color:#3498db;background:white;font-weight:700"
);
