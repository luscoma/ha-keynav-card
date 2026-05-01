# Keynav Card

[![HACS Custom](https://img.shields.io/badge/HACS-Custom-orange.svg?style=flat-square)](https://hacs.xyz/docs/faq/custom_repositories)
[![GitHub Release](https://img.shields.io/github/v/release/luscoma/ha-keynav-card?style=flat-square)](https://github.com/luscoma/ha-keynav-card/releases)
[![License](https://img.shields.io/github/license/luscoma/ha-keynav-card?style=flat-square)](LICENSE)
[![GitHub Stars](https://img.shields.io/github/stars/luscoma/ha-keynav-card?style=flat-square)](https://github.com/luscoma/ha-keynav-card/stargazers)

[![Open your Home Assistant instance and open a repository inside the Home Assistant Community Store.](https://my.home-assistant.io/badges/hacs_repository.svg)](https://my.home-assistant.io/redirect/hacs_repository/?owner=luscoma&repository=ha-keynav-card&category=plugin)

A Home Assistant Lovelace plugin that lets you navigate focusable dashboard
elements with the left / right arrow keys, bind custom shortcut keys to
Home Assistant actions, and fire an action when the dashboard goes idle.

Enable it by placing a `Keynav` card on any view. Remove the card (or hide
it via visibility conditions) to disable it. The card renders nothing on
the live dashboard though will show a small badge in edit mode.

I use this card to display a multi-view dashboard in a kiosk like fashion on
my TV.  The built-in web-browser opens the dashboard and this allows the remote
to trigger actions and for the dashboard to auto-cycle to the next view if 
the dashboard is just being displayed.

## Install (HACS)

1. HACS → Frontend → ⋮ → Custom repositories → add this repo as type
   *Lovelace*.
2. Install **Keynav**.
3. Add a card: *Keynav* (or YAML `type: custom:keynav-card`).

## Manual install

Copy `ha-keynav-card.js` to `/config/www/` and add a dashboard resource:

```yaml
url: /local/ha-keynav-card.js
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

