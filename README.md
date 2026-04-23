# Keynav

A Home Assistant Lovelace plugin that lets you navigate focusable dashboard
elements with the left / right arrow keys, bind custom shortcut keys to
Home Assistant actions, and fire an action when the dashboard goes idle.

Enable it by placing a `Keynav` card on any view. Remove the card (or hide
it via visibility conditions) to disable it. The card renders nothing on
the live dashboard.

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
ignore_typing: true            # skip arrows while an input is focused
keys:
  next: ArrowRight
  prev: ArrowLeft
shortcuts:
  - key: "h"
    tap_action:
      action: navigate
      navigation_path: /lovelace/home
  - key: " "
    tap_action:
      action: toggle
      entity: light.living_room
auto_action:
  enabled: true
  timeout: 60                  # seconds of idle time
  repeat: true                 # re-arm after firing
  tap_action:
    action: navigate
    navigation_path: /lovelace/home
```

### Focus Navigation

Arrow keys walk the focusable (`[tabindex="0"]`) elements inside the
current view in document order. Navigation always wraps at the ends and is
always scoped to the current view.

### Shortcuts

Bind any key to a Home Assistant action (navigate, URL, call service,
toggle, more-info). Configure via the card editor or YAML.

### Auto Action

Fires a configurable action after the dashboard has been idle for
`timeout` seconds. Any keyboard, pointer, wheel, or touch activity resets
the timer. A thin progress bar across the bottom of the current view
shows how close the timer is to firing. When `repeat: false`, the timer
runs once and stops; otherwise it re-arms after each fire.

## How it works

- Walks the shadow DOM to collect visible `[tabindex="0"]` elements under
  the current `hui-view`.
- Finds the deep active element (through nested shadow roots) and moves
  focus to the next / previous item in document order.
- Ignores arrow keys while typing in inputs / textareas / contenteditable.
- Skipped when Ctrl / Meta / Alt is held, so native shortcuts still work.
- Disabled while the dashboard is in edit mode.

## Roadmap

- Up / down bindings, 2-D grid nav.
- Per-card opt-out via a CSS class or attribute.
