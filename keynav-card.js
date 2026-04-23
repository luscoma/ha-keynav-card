const VERSION = "0.3.0";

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

function describeAction(tap) {
  if (!tap) return "no action";
  switch (tap.action) {
    case "navigate": return `navigate → ${tap.navigation_path || "/"}`;
    case "url": return `open ${tap.url_path || "URL"}`;
    case "perform-action":
    case "call-service": {
      const svc = tap.perform_action || tap.service;
      return svc ? `call ${svc}` : "call service";
    }
    case "more-info": return `more-info: ${tap.entity || "?"}`;
    case "toggle": return `toggle ${tap.entity || "?"}`;
    case "none":
    case undefined: return "no action";
    default: return tap.action;
  }
}

function isTypingContext(el) {
  if (!el) return false;
  const tag = el.localName;
  if (tag === "input" || tag === "textarea" || tag === "select") return true;
  if (el.isContentEditable) return true;
  return false;
}

// ---- action handler ----

function handleShortcutAction(hass, tapAction) {
  if (!tapAction) return;
  const action = tapAction.action || "none";
  switch (action) {
    case "navigate": {
      const path = tapAction.navigation_path || "/";
      history.pushState(null, "", path);
      window.dispatchEvent(new CustomEvent("location-changed", { detail: { replace: false } }));
      break;
    }
    case "url":
      window.open(tapAction.url_path, tapAction.url_path_new_tab ? "_blank" : "_self");
      break;
    case "perform-action":
    case "call-service": {
      const svc = tapAction.perform_action || tapAction.service || "";
      const dot = svc.indexOf(".");
      if (dot > 0) {
        hass.callService(
          svc.slice(0, dot),
          svc.slice(dot + 1),
          tapAction.data || tapAction.service_data || {},
          tapAction.target
        );
      }
      break;
    }
    case "more-info":
      document.querySelector("home-assistant")?.dispatchEvent(
        new CustomEvent("hass-more-info", {
          detail: { entityId: tapAction.entity },
          bubbles: true,
          composed: true,
        })
      );
      break;
    case "toggle":
      if (tapAction.entity) {
        hass.callService("homeassistant", "toggle", {}, { entity_id: tapAction.entity });
      }
      break;
  }
}

// ---- progress bar ----

class KeynavProgressBar {
  constructor() {
    this._track = null;
    this._fill = null;
    this._viewRoot = null;
    this._ro = null;
    this._onResize = null;
  }

  attach(viewRoot) {
    if (this._track) return;
    this._viewRoot = viewRoot || null;

    const track = document.createElement("div");
    track.style.cssText = [
      "position:fixed",
      "height:0.5em",
      "z-index:2147483647",
      "pointer-events:none",
      "overflow:hidden",
    ].join(";");

    const fill = document.createElement("div");
    fill.style.cssText = [
      "height:100%",
      "width:0%",
      "background:var(--primary-color,#03a9f4)",
      "transition:none",
    ].join(";");

    track.appendChild(fill);
    document.body.appendChild(track);
    this._track = track;
    this._fill = fill;

    this._updateRect();
    this._onResize = () => this._updateRect();
    window.addEventListener("resize", this._onResize);
    window.addEventListener("scroll", this._onResize, true);
    if (viewRoot && "ResizeObserver" in window) {
      this._ro = new ResizeObserver(() => this._updateRect());
      this._ro.observe(viewRoot);
    }
  }

  _updateRect() {
    if (!this._track) return;
    if (this._viewRoot && this._viewRoot.isConnected) {
      const r = this._viewRoot.getBoundingClientRect();
      this._track.style.left = `${r.left}px`;
      this._track.style.width = `${r.width}px`;
      this._track.style.bottom = `${Math.max(0, window.innerHeight - r.bottom)}px`;
    } else {
      this._track.style.left = "0";
      this._track.style.width = "100%";
      this._track.style.bottom = "0";
    }
  }

  detach() {
    this._track?.remove();
    this._track = null;
    this._fill = null;
    this._viewRoot = null;
    if (this._onResize) {
      window.removeEventListener("resize", this._onResize);
      window.removeEventListener("scroll", this._onResize, true);
      this._onResize = null;
    }
    this._ro?.disconnect();
    this._ro = null;
  }

  reset() {
    if (!this._fill) return;
    this._fill.style.transition = "none";
    this._fill.style.width = "0%";
    void this._fill.offsetWidth;
  }

  animate(durationMs) {
    if (!this._fill) return;
    this.reset();
    this._fill.style.transition = `width ${durationMs}ms linear`;
    this._fill.style.width = "100%";
  }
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
    const card = this._activeCard();
    if (!card) return;
    if (card._editMode) return;

    const cfg = card._config || {};
    const active = findDeepActiveElement();
    if (cfg.ignore_typing !== false && isTypingContext(active)) return;

    const viewRoot = findViewRoot(card);
    if (viewRoot && !viewRoot.matches(":focus-within") && active && active !== document.body) return;

    // ---- shortcuts ----
    const shortcuts = cfg.shortcuts || [];
    for (const shortcut of shortcuts) {
      if (shortcut.key && shortcut.key === e.key) {
        handleShortcutAction(card._hass, shortcut.tap_action);
        e.preventDefault();
        e.stopPropagation();
        return;
      }
    }

    // ---- arrow navigation (always wrap, always view-scoped) ----
    const navKeys = cfg.keys || {};
    const direction =
      e.key === (navKeys.next || "ArrowRight") ? 1 :
      e.key === (navKeys.prev || "ArrowLeft") ? -1 : 0;
    if (!direction) return;

    const scope = viewRoot || document;
    const els = querySelectorAllDeep('[tabindex="0"]', scope).filter(isVisible);
    if (els.length === 0) return;

    const idx = indexOfContaining(els, active);
    let nextIdx = idx + direction;
    if (idx === -1) nextIdx = direction > 0 ? 0 : els.length - 1;
    if (nextIdx >= els.length) nextIdx = 0;
    if (nextIdx < 0) nextIdx = els.length - 1;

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
      ignore_typing: true,
      keys: { next: "ArrowRight", prev: "ArrowLeft" },
      shortcuts: [],
      ...(config || {}),
    };
    this._config.auto_action = {
      enabled: false,
      timeout: 60,
      repeat: true,
      tap_action: { action: "none" },
      ...(this._config.auto_action || {}),
    };
    this._render();
    this._updateAutoAction();
  }

  set hass(hass) {
    this._hass = hass;
  }

  set editMode(value) {
    const prev = this._editMode;
    this._editMode = !!value;
    this.classList.toggle("edit-mode", this._editMode);
    if (prev !== this._editMode) this._updateAutoAction();
  }

  connectedCallback() {
    controller.register(this);
    this._updateAutoAction();
  }

  disconnectedCallback() {
    controller.unregister(this);
    this._stopAutoAction();
  }

  getCardSize() {
    return 0;
  }

  getLayoutOptions() {
    if (this._editMode) {
      return { grid_columns: 12, grid_rows: 1, grid_min_rows: 1, grid_min_columns: 6 };
    }
    return { grid_rows: 0, grid_columns: 0, grid_max_rows: 0, grid_max_columns: 0 };
  }

  getGridOptions() {
    return this.getLayoutOptions();
  }

  _render() {
    if (!this.shadowRoot) this.attachShadow({ mode: "open" });
    this.shadowRoot.innerHTML = `
      <style>
        :host { display: block; }
        .badge {
          display: none;
          align-items: center;
          gap: 10px;
          padding: 14px 18px;
          min-height: 48px;
          font: 500 14px/1.2 var(--primary-font-family, sans-serif);
          color: var(--primary-text-color, #333);
          border: 1px dashed var(--divider-color, #ccc);
          border-radius: 8px;
          background: var(--card-background-color, transparent);
        }
        .badge ha-icon { color: var(--primary-color); }
        :host(.edit-mode) .badge,
        :host-context(hui-card-preview) .badge { display: inline-flex; }
      </style>
      <div class="badge"><ha-icon icon="mdi:keyboard"></ha-icon> Keynav</div>
    `;
  }

  // ---- auto action ----

  _updateAutoAction() {
    if (!this.isConnected) return;
    const aa = this._config?.auto_action;
    const shouldRun = aa?.enabled && !this._editMode && (aa.timeout > 0);
    if (shouldRun) {
      this._startAutoAction();
    } else {
      this._stopAutoAction();
    }
  }

  _startAutoAction() {
    if (this._aaRunning) {
      this._armAutoAction();
      return;
    }
    this._aaRunning = true;
    this._aaBar ||= new KeynavProgressBar();
    this._aaBar.attach(findViewRoot(this));

    this._aaActivity = (e) => {
      if (e.type === "pointermove") {
        const now = performance.now();
        if (now - (this._aaLastMove || 0) < 100) return;
        this._aaLastMove = now;
      }
      this._onAutoActionActivity();
    };
    document.addEventListener("keydown", this._aaActivity, true);
    document.addEventListener("pointerdown", this._aaActivity, true);
    document.addEventListener("pointermove", this._aaActivity, true);
    document.addEventListener("wheel", this._aaActivity, true);
    document.addEventListener("touchstart", this._aaActivity, true);

    this._armAutoAction();
  }

  _stopAutoAction() {
    if (!this._aaRunning) return;
    this._aaRunning = false;
    clearTimeout(this._aaFireTimer);
    clearTimeout(this._aaArmTimer);
    this._aaFireTimer = null;
    this._aaArmTimer = null;
    if (this._aaActivity) {
      document.removeEventListener("keydown", this._aaActivity, true);
      document.removeEventListener("pointerdown", this._aaActivity, true);
      document.removeEventListener("pointermove", this._aaActivity, true);
      document.removeEventListener("wheel", this._aaActivity, true);
      document.removeEventListener("touchstart", this._aaActivity, true);
      this._aaActivity = null;
    }
    this._aaBar?.detach();
  }

  _onAutoActionActivity() {
    if (!this._aaRunning) return;
    clearTimeout(this._aaFireTimer);
    this._aaFireTimer = null;
    this._aaBar?.reset();
    clearTimeout(this._aaArmTimer);
    this._aaArmTimer = setTimeout(() => this._armAutoAction(), 5000);
  }

  _armAutoAction() {
    if (!this._aaRunning) return;
    clearTimeout(this._aaArmTimer);
    this._aaArmTimer = null;
    const aa = this._config.auto_action;
    const durationMs = Math.max(1, aa.timeout) * 1000;
    clearTimeout(this._aaFireTimer);
    this._aaBar.animate(durationMs);
    this._aaFireTimer = setTimeout(() => this._fireAutoAction(), durationMs);
  }

  _fireAutoAction() {
    const aa = this._config.auto_action;
    handleShortcutAction(this._hass, aa.tap_action);
    if (aa.repeat) {
      this._armAutoAction();
    } else {
      this._stopAutoAction();
    }
  }

  static getConfigElement() {
    return document.createElement("keynav-card-editor");
  }

  static getStubConfig() {
    return { shortcuts: [] };
  }
}

// ---- tap_action form with conditional entity picker ----

function tapActionSchema(tapAction) {
  const action = tapAction?.action;
  const schema = [{ name: "tap_action", selector: { ui_action: {} } }];
  if (action === "toggle" || action === "more-info") {
    schema.push({ name: "entity", selector: { entity: {} } });
  }
  return schema;
}

// ---- shortcut row editor ----

function shortcutSchema(tapAction) {
  const action = tapAction?.action;
  const schema = [
    { name: "key", selector: { text: {} } },
    { name: "tap_action", selector: { ui_action: {} } },
  ];
  if (action === "toggle" || action === "more-info") {
    schema.push({ name: "entity", selector: { entity: {} } });
  }
  return schema;
}

class KeynavShortcutRow extends HTMLElement {
  set hass(hass) {
    this._hass = hass;
    if (this._form) this._form.hass = hass;
  }

  setData(data, index) {
    const wasBuilt = this._built;
    this._data = data;
    this._index = index;
    if (!wasBuilt) this._build();
    this._updateData();
    this._updateHeader();
  }

  _build() {
    this._built = true;
    this.attachShadow({ mode: "open" });
    this.shadowRoot.innerHTML = `
      <style>
        :host { display: block; }
        ha-expansion-panel {
          --expansion-panel-summary-padding: 0 12px;
          --expansion-panel-content-padding: 0;
          border-radius: 6px;
        }
        .content { padding: 8px 12px 12px; }
        .header {
          display: flex;
          align-items: center;
          gap: 12px;
          width: 100%;
          padding: 2px 0;
          min-height: 40px;
        }
        .drag-handle {
          cursor: grab;
          color: var(--secondary-text-color);
          display: flex;
          align-items: center;
          margin-left: -4px;
        }
        .drag-handle:active { cursor: grabbing; }
        .key-chip {
          font-family: var(--code-font-family, ui-monospace, monospace);
          font-weight: 600;
          padding: 4px 12px;
          background: var(--primary-color);
          color: var(--text-primary-color, white);
          border-radius: 14px;
          font-size: 13px;
          min-width: 24px;
          text-align: center;
        }
        .key-chip.empty {
          background: var(--secondary-background-color);
          color: var(--secondary-text-color);
        }
        .summary {
          flex: 1;
          color: var(--primary-text-color);
          font-size: 14px;
          overflow: hidden;
          text-overflow: ellipsis;
          white-space: nowrap;
        }
        ha-icon-button {
          --mdc-icon-button-size: 36px;
          color: var(--error-color);
          margin-right: -8px;
        }
      </style>
      <ha-expansion-panel outlined>
        <div slot="header" class="header">
          <span class="drag-handle"><ha-icon icon="mdi:drag"></ha-icon></span>
          <span class="key-chip"></span>
          <span class="summary"></span>
          <ha-icon-button class="delete" label="Remove shortcut">
            <ha-icon icon="mdi:delete"></ha-icon>
          </ha-icon-button>
        </div>
        <div class="content"></div>
      </ha-expansion-panel>
    `;

    this._form = document.createElement("ha-form");
    this._form.computeLabel = (s) =>
      ({ key: "Key", tap_action: "Action", entity: "" }[s.name] ?? s.name);
    this._form.addEventListener("value-changed", (e) => {
      const v = e.detail.value || {};
      const tapAction = { ...(v.tap_action || {}) };
      const needsEntity = tapAction.action === "toggle" || tapAction.action === "more-info";
      if (needsEntity && v.entity !== undefined) {
        tapAction.entity = v.entity || undefined;
      } else {
        delete tapAction.entity;
      }
      this.dispatchEvent(
        new CustomEvent("shortcut-changed", {
          detail: { index: this._index, value: { key: v.key, tap_action: tapAction } },
          bubbles: true,
          composed: true,
        })
      );
    });
    if (this._hass) this._form.hass = this._hass;
    this.shadowRoot.querySelector(".content").appendChild(this._form);

    this.shadowRoot.querySelector(".delete").addEventListener("click", (e) => {
      e.stopPropagation();
      this.dispatchEvent(
        new CustomEvent("shortcut-removed", {
          detail: { index: this._index },
          bubbles: true,
          composed: true,
        })
      );
    });
  }

  _updateData() {
    const tap = this._data?.tap_action ?? { action: "navigate" };
    const next = {
      key: this._data?.key ?? "",
      tap_action: tap,
    };
    if (tap.action === "toggle" || tap.action === "more-info") {
      next.entity = tap.entity ?? "";
    }
    this._form.schema = shortcutSchema(tap);
    const current = this._form.data;
    if (!current || JSON.stringify(current) !== JSON.stringify(next)) {
      this._form.data = next;
    }
  }

  _updateHeader() {
    const key = this._data?.key;
    const chip = this.shadowRoot.querySelector(".key-chip");
    chip.textContent = key || "—";
    chip.classList.toggle("empty", !key);
    this.shadowRoot.querySelector(".summary").textContent = describeAction(this._data?.tap_action);
  }

  async expandAndFocus() {
    if (!this._built) return;
    const panel = this.shadowRoot.querySelector("ha-expansion-panel");
    if (panel) {
      panel.expanded = true;
      await panel.updateComplete?.catch(() => {});
    }
    await this._form?.updateComplete?.catch(() => {});
    const input = querySelectorAllDeep("input", this._form)[0];
    input?.focus();
  }
}

// ---- card editor ----

const FOCUS_NAV_SCHEMA = [
  { name: "ignore_typing", selector: { boolean: {} } },
  {
    name: "keys",
    type: "expandable",
    schema: [
      { name: "next", selector: { text: {} } },
      { name: "prev", selector: { text: {} } },
    ],
  },
];

const AUTO_ACTION_BASE_SCHEMA = [
  { name: "enabled", selector: { boolean: {} } },
  { name: "timeout", selector: { number: { min: 1, max: 86400, step: 1, mode: "box", unit_of_measurement: "seconds" } } },
  { name: "repeat", selector: { boolean: {} } },
];

function autoActionSchema(tapAction) {
  const action = tapAction?.action;
  const schema = [
    ...AUTO_ACTION_BASE_SCHEMA,
    { name: "tap_action", selector: { ui_action: {} } },
  ];
  if (action === "toggle" || action === "more-info") {
    schema.push({ name: "entity", selector: { entity: {} } });
  }
  return schema;
}

class KeynavCardEditor extends HTMLElement {
  setConfig(config) {
    this._config = config || {};
    this._update();
  }

  set hass(hass) {
    this._hass = hass;
    if (this._focusForm) this._focusForm.hass = hass;
    if (this._autoActionForm) this._autoActionForm.hass = hass;
    this._propagateHass();
  }

  _emit() {
    this.dispatchEvent(
      new CustomEvent("config-changed", {
        detail: { config: this._config },
        bubbles: true,
        composed: true,
      })
    );
  }

  _propagateHass() {
    if (!this.shadowRoot) return;
    this.shadowRoot.querySelectorAll("keynav-shortcut-row").forEach((row) => {
      row.hass = this._hass;
    });
  }

  _update() {
    if (!this._hass || !this._config) return;
    if (!this._built) this._build();
    this._updateFocusNav();
    this._updateAutoAction();
    this._reconcileShortcuts();
  }

  _build() {
    this._built = true;
    this.attachShadow({ mode: "open" });
    this.shadowRoot.innerHTML = `
      <style>
        :host { display: block; }
        ha-expansion-panel {
          display: block;
          margin-bottom: 12px;
          --expansion-panel-content-padding: 0;
        }
        .panel-content { padding: 12px; }
        .shortcuts-list {
          display: flex;
          flex-direction: column;
          gap: 8px;
          margin-bottom: 12px;
        }
        .add-button {
          --mdc-theme-primary: var(--primary-color);
          --mdc-button-height: 44px;
          width: 100%;
        }
        .add-button::part(base) { width: 100%; }
      </style>

      <ha-expansion-panel outlined expanded header="Focus Navigation">
        <div class="panel-content" id="focus-content"></div>
      </ha-expansion-panel>

      <ha-expansion-panel outlined expanded header="Shortcuts">
        <div class="panel-content">
          <ha-sortable handle-selector=".drag-handle" id="sortable">
            <div class="shortcuts-list" id="shortcuts-list"></div>
          </ha-sortable>
          <ha-button id="add-shortcut" unelevated class="add-button">
            <ha-icon icon="mdi:plus" slot="icon"></ha-icon>
            Add Shortcut
          </ha-button>
        </div>
      </ha-expansion-panel>

      <ha-expansion-panel outlined header="Auto Action">
        <div class="panel-content" id="auto-action-content"></div>
      </ha-expansion-panel>
    `;

    // Focus Navigation form
    this._focusForm = document.createElement("ha-form");
    this._focusForm.schema = FOCUS_NAV_SCHEMA;
    this._focusForm.computeLabel = (s) =>
      ({
        ignore_typing: "Ignore keys while typing",
        keys: "Focus Navigation Bindings",
        next: "Next key",
        prev: "Previous key",
      }[s.name] || s.name);
    this._focusForm.addEventListener("value-changed", (e) => {
      const v = e.detail.value || {};
      this._config = {
        ...this._config,
        ignore_typing: v.ignore_typing !== false,
        keys: v.keys || this._config.keys,
      };
      this._emit();
    });
    if (this._hass) this._focusForm.hass = this._hass;
    this.shadowRoot.getElementById("focus-content").appendChild(this._focusForm);

    // Auto Action form
    this._autoActionForm = document.createElement("ha-form");
    this._autoActionForm.computeLabel = (s) =>
      ({
        enabled: "Enabled",
        timeout: "Idle timeout",
        repeat: "Repeat after firing",
        tap_action: "Action",
        entity: "",
      }[s.name] ?? s.name);
    this._autoActionForm.addEventListener("value-changed", (e) => {
      const v = e.detail.value || {};
      const tapAction = { ...(v.tap_action || { action: "none" }) };
      const needsEntity = tapAction.action === "toggle" || tapAction.action === "more-info";
      if (needsEntity && v.entity !== undefined) {
        tapAction.entity = v.entity || undefined;
      } else {
        delete tapAction.entity;
      }
      this._config = {
        ...this._config,
        auto_action: {
          enabled: !!v.enabled,
          timeout: Number(v.timeout) || 60,
          repeat: v.repeat !== false,
          tap_action: tapAction,
        },
      };
      this._emit();
    });
    if (this._hass) this._autoActionForm.hass = this._hass;
    this.shadowRoot.getElementById("auto-action-content").appendChild(this._autoActionForm);

    // Shortcuts
    this.shadowRoot.getElementById("add-shortcut").addEventListener("click", () => {
      const shortcuts = [...(this._config.shortcuts || [])];
      shortcuts.push({ key: "", tap_action: { action: "navigate" } });
      this._config = { ...this._config, shortcuts };
      this._emit();
      this._reconcileShortcuts();
      const lastRow = this.shadowRoot.getElementById("shortcuts-list").lastElementChild;
      lastRow?.expandAndFocus?.();
    });

    this.shadowRoot.addEventListener("shortcut-changed", (e) => {
      const shortcuts = [...(this._config.shortcuts || [])];
      shortcuts[e.detail.index] = { ...shortcuts[e.detail.index], ...e.detail.value };
      this._config = { ...this._config, shortcuts };
      this._emit();
    });

    this.shadowRoot.addEventListener("shortcut-removed", (e) => {
      const shortcuts = [...(this._config.shortcuts || [])];
      shortcuts.splice(e.detail.index, 1);
      this._config = { ...this._config, shortcuts };
      this._emit();
      this._reconcileShortcuts();
    });

    this.shadowRoot.getElementById("sortable").addEventListener("item-moved", (e) => {
      e.stopPropagation();
      const { oldIndex, newIndex } = e.detail;
      if (oldIndex === newIndex) return;
      const shortcuts = [...(this._config.shortcuts || [])];
      const [moved] = shortcuts.splice(oldIndex, 1);
      shortcuts.splice(newIndex, 0, moved);
      this._config = { ...this._config, shortcuts };
      this._emit();
      this._reconcileShortcuts();
    });
  }

  _updateFocusNav() {
    const next = {
      ignore_typing: this._config.ignore_typing !== false,
      keys: {
        next: this._config.keys?.next || "ArrowRight",
        prev: this._config.keys?.prev || "ArrowLeft",
      },
    };
    const current = this._focusForm.data;
    if (!current || JSON.stringify(current) !== JSON.stringify(next)) {
      this._focusForm.data = next;
    }
  }

  _updateAutoAction() {
    const aa = this._config.auto_action || {};
    const tap = aa.tap_action ?? { action: "none" };
    const next = {
      enabled: !!aa.enabled,
      timeout: aa.timeout ?? 60,
      repeat: aa.repeat !== false,
      tap_action: tap,
    };
    if (tap.action === "toggle" || tap.action === "more-info") {
      next.entity = tap.entity ?? "";
    }
    this._autoActionForm.schema = autoActionSchema(tap);
    const current = this._autoActionForm.data;
    if (!current || JSON.stringify(current) !== JSON.stringify(next)) {
      this._autoActionForm.data = next;
    }
  }

  _reconcileShortcuts() {
    const container = this.shadowRoot?.getElementById("shortcuts-list");
    if (!container) return;
    const shortcuts = this._config.shortcuts || [];

    while (container.children.length < shortcuts.length) {
      const row = document.createElement("keynav-shortcut-row");
      if (this._hass) row.hass = this._hass;
      container.appendChild(row);
    }
    while (container.children.length > shortcuts.length) {
      container.removeChild(container.lastChild);
    }

    Array.from(container.children).forEach((row, i) => {
      row.setData(shortcuts[i], i);
    });
  }
}

// ---- registration ----

if (!customElements.get("keynav-shortcut-row")) {
  customElements.define("keynav-shortcut-row", KeynavShortcutRow);
}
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
    description: "Arrow-key navigation and key shortcuts for Lovelace dashboards.",
    preview: false,
  });
}

console.info(
  `%c KEYNAV-CARD %c v${VERSION} `,
  "color:white;background:#3498db;font-weight:700",
  "color:#3498db;background:white;font-weight:700"
);
