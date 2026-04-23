# Keynav

A Home Assistant Lovelace plugin that lets you navigate focusable dashboard
elements with the left / right arrow keys.

Enable it by placing a `Keynav` card on any view. Remove the card to disable
it. The card renders nothing on the live dashboard.

## Install (HACS)

1. HACS → Frontend → ⋮ → Custom repositories → add this repo as type
   *Lovelace*.
2. Install **Keynav**.
3. Add a card: *Keynav* (or YAML `type: custom:keynav-card`).

## Manual install

Copy `keynav-card.js` to `/config/www/` and add a dashboard resource:

```yaml
url: /local/keynav-card.js
type: module
```

## Configuration

```yaml
type: custom:keynav-card
enabled: true          # default true
wrap: true             # wrap around at ends
scope: view            # "view" (default) or "document"
keys:
  next: ArrowRight
  prev: ArrowLeft
```

## How it works

- Walks the shadow DOM to collect visible `[tabindex="0"]` elements under the
  current `hui-view`.
- Finds the deep active element (through nested shadow roots) and moves focus
  to the next / previous item in document order.
- Ignores arrow keys while typing in inputs / textareas / contenteditable.
- Skipped when Ctrl / Meta / Alt is held, so native shortcuts still work.

## Roadmap

- Map arbitrary keys to `tap_action` / service calls on the focused element.
- Up / down bindings, 2-D grid nav.
- Per-card opt-out via a CSS class or attribute.
