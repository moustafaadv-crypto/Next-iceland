# Bloom Settings Reference

This Bloom Next checkout stores `settings.json` in `%APPDATA%/com.bloomcustom.next/`. Bloom Custom keeps its separate `%APPDATA%/com.bloomcustom.desktop/` profile. The file is a flat JSON object with `bloom-` prefixed keys. Bloom watches this file for external changes.

## Quick Start

Edit `settings.json` with any text editor while Bloom is running. Changes are applied immediately — no restart required.

```json
{
	"bloom-dock-enabled": "true",
	"bloom-dock-mode": "smart",
	"bloom-theme-mode": "dark",
	"bloom-scale": "1.0"
}
```

## Settings Keys

`bloom-autostart` (`"true"` / `"false"`, on when nothing is saved) is Start with Windows. Only a saved off or a disable in Task Manager keeps it off.

The blur behind Bloom's windows has no key: it has Windows' own strength, and follows Transparency effects in Windows settings. `bloom-theme-opacity` sets how much of it shows.

`bloom-corner-radius` (`"0"`–`"60"`, default `"18"`) sets one shared corner radius for the screen corners, notch, expanded card, dock, and overlays. Older individual radius keys are read only as a migration fallback.

### Launcher hotkey — M1 development service

Current M4 behavior: a valid opted-in press toggles the independent Launcher. Arrow keys/mouse select a real catalog result; Enter/click submit its opaque id for a checked OS launch request. Success dismisses without restoring the previous app; a confirmed failure permits retry with the same context. Unconfirmed IPC outcomes require reopening rather than automatic retry. Refresh uses the existing Dock catalog scanner; typing only filters locally. There are no new M4 settings, startup registrations or Clipboard integration. The default remains disabled; registration/rollback semantics below are unchanged. A successful disable closes the shell without forcing focus back. Saved and live registration can still differ after a failed transition; Launcher follows the actual retained live registration.

| Key | Type | Default | Description |
| --- | --- | --- | --- |
| `bloom-launcher-enabled` | `"true"` / `"false"` | `"false"` | Explicit opt-in. Valid M1 hotkey presses toggle the independent Launcher. M4 Enter/click request launch of a verified catalog id. The original Notch is unaffected. |
| `bloom-launcher-shortcut` | string | `"Ctrl+Shift+Space"` | Ctrl/Alt/Shift plus Space, A–Z, 0–9 or F1–F11. Shift-only typing, Windows-key combinations, Alt+Space, Alt+F4, F12 and unsupported system keys are rejected. |
| `bloom-clipboard-remember-monitoring` | `"true"` / `"false"` | `"false"` | Explicit Settings consent to remember monitoring state. Stores preference only; never Clipboard history, pins or undo. |
| `bloom-clipboard-monitoring-enabled` | `"true"` / `"false"` | `"false"` | Resume text monitoring only when this AND remember-monitoring equal the literal string `"true"`. Manual Stop / Clear & Stop save OFF; Clear History leaves both preferences unchanged. Removing consent saves OFF here while preserving the current session's monitoring. |

Use General → Launcher shortcut. The dedicated command commits both values as strings in one existing settings-file transaction, after registering a replacement and before releasing the previous registration. Failed registration/persistence keeps the previous working registration. Unregistration or rollback failures remain explicit errors; the displayed saved configuration and live registration may differ. Extra registrations awaiting cleanup block further changes and require a Next restart.

Valid external settings updates and key removal use the existing settings events. Removing both keys returns to disabled/default. Invalid pairs retain the previous binding and report an error; no automatic file rewrite. A malformed whole JSON file is ignored by the inherited watcher until corrected, and a subsequent save reports its parse error without overwriting it. Ctrl+Alt combinations and IME/application shortcuts require isolated keyboard-layout QA.

The old experimental `"Disabled"` shortcut sentinel is not this service's schema; use the separate string enable setting. M1 startup with absent settings makes no registration and writes no defaults to disk.

### Dock

| Key                                | Type                             | Default       | Description                                                                                                                                                                      |
| ---------------------------------- | -------------------------------- | ------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `bloom-dock-enabled`               | `"true"` / `"false"`             | `"true"`      | Show or hide the Bloom Dock (taskbar replacement).                                                                                                                               |
| `bloom-dock-mode`                  | `"fixed"` / `"smart"` / `"peek"` | `"smart"`     | Dock visibility behavior. **fixed** = always visible as AppBar. **smart** = auto-hide when overlapped by fullscreen apps. **peek** = hidden until cursor approaches bottom edge. |
| `bloom-dock-displays`              | comma-separated screen numbers  | `"both"`   | Show the dock on every connected screen, or only the selected ones, e.g. `"1,3"`. `"both"` means every screen; the older `"primary"` still works. |
| `bloom-dock-edge-delay`            | milliseconds `"0"`–`"2000"`      | `"100"`       | In smart/peek mode, how long the cursor must rest against the bottom screen edge before the dock appears. `"0"` reveals instantly.                                               |
| `bloom-dock-preview-enabled`       | `"true"` / `"false"`             | `"true"`      | Show window thumbnail previews when hovering dock icons.                                                                                                                         |
| `bloom-dock-icon-only`             | `"true"` / `"false"`             | `"false"`     | Minimal icon-only style (no background/padding around icons).                                                                                                                    |
| `bloom-dock-separator-enabled`     | `"true"` / `"false"`             | `"true"`      | Show a divider between pinned and unpinned dock apps when unpinned apps are present. Unpinned apps remain on the right when disabled.                                            |
| `bloom-start-icon`                 | icon key / `custom:<data URI>`   | `"default"`   | Start button icon: `default`, `bloom-colorful`, `bloom-golden`, `bloom-biscuit`, `windows`, or `custom:` followed by an uploaded image's data URI.                               |
| `bloom-dock-task-view`             | `"true"` / `"false"`             | `"false"`     | Show a Task View button beside Start that opens Task View, like the taskbar's. Right-click it to hide it again.                                                                  |
| `bloom-dock-adaptive`              | `"true"` / `"false"`             | `"false"`     | Fixed dock only. Stretch the dock to full width like a traditional taskbar while a window is maximized, and contract back when it's restored.                                    |
| `bloom-dock-win-number-enabled`    | `"true"` / `"false"`             | `"true"`      | When the taskbar is replaced, Win+1 through Win+9 activate the matching pinned dock app (focus/minimize if running, launch otherwise) instead of the native taskbar slots.       |
| `bloom-dock-extras-position`       | `"off"` / `"left"` / `"right"`   | `"off"`       | Show a dock extras section with drives, folders and the Recycle Bin beside the app icons, on the left or right side of the dock.                                                 |
| `bloom-dock-extras-drives`         | `"true"` / `"false"`             | `"true"`      | Show fixed, removable (with media) and connected mapped network drives in the dock extras. Empty card readers and unloaded discs are hidden.                                     |
| `bloom-dock-extras-hidden-drives`  | comma-separated letters          | `""`          | Drives left out of the dock extras, e.g. `"D,E"`. Drives not listed appear, including newly connected ones. Right-clicking a drive and choosing Remove from Dock adds it here. |
| `bloom-dock-extras-recycle-bin`    | `"true"` / `"false"`             | `"true"`      | Show the Recycle Bin in the dock extras. The icon reflects whether the bin holds anything.                                                                                       |
| `bloom-dock-extras-folders`        | comma-separated ids              | `"downloads"` | Known folders in the dock extras: any of `desktop`, `downloads`, `documents`, `pictures`, `music`, `videos`, or `"none"` for no folders.                                         |
| `bloom-dock-extras-custom-folders` | JSON array                       | `"[]"`        | User-added folders, e.g. `[{"name":"Projects","path":"D:\\Projects"}]`. Folders that no longer exist are skipped until they return.                                              |

### Notch

| Key                      | Type                             | Default   | Description                                                                                                                    |
| ------------------------ | -------------------------------- | --------- | ------------------------------------------------------------------------------------------------------------------------------ |
| `bloom-notch-mode`       | `"fixed"` / `"smart"` / `"peek"` | `"fixed"` | Notch (top bar) visibility behavior. Same modes as dock. **peek** shows the notch briefly on media events and notifications.   |
| `bloom-notch-displays`   | comma-separated screen numbers | `"both"` | Show the notch on every connected screen, or only the selected ones. `"both"` means every screen; the older `"primary"` still works. |
| `bloom-notch-width-resting` | `"0.7"`–`"1.5"` | `"1"` | Width multiplier for the resting notch. |
| `bloom-notch-width-device` | `"0.7"`–`"1.5"` | `"1"` | Width multiplier for device alerts. |
| `bloom-notch-width-music` | `"0.7"`–`"1.5"` | `"1"` | Width multiplier for the music notch. |
| `bloom-notch-battery-indicator` | `"true"` / `"false"` | `"true"` | Show the computer battery icon beside the compact notch clock when a battery is present. The icon shows charging state. |
| `bloom-notch-battery-percentage` | `"true"` / `"false"` | `"false"` | Show charge percentage beside the battery icon in the closed and open notch. |
| `bloom-notch-bluetooth-indicator` | `"true"` / `"false"` | `"true"` | Show a Bluetooth icon beside the clock while at least one Bluetooth device is connected. |
| `bloom-keyboard-indicator` | `"true"` / `"false"` | `"true"` | Show the active keyboard layout before the notch clock; click to select an installed layout. |
| `bloom-notch-edge-delay` | milliseconds `"0"`–`"2000"`      | `"200"`   | In smart/peek mode, how long the cursor must rest against the top screen edge before the notch peeks. `"0"` reveals instantly. |

### Weather

| Key                              | Type                         | Default     | Description                                                                        |
| -------------------------------- | ---------------------------- | ----------- | ---------------------------------------------------------------------------------- |
| `bloom-weather-enabled`          | `"true"` / `"false"`         | `"true"`    | Show weather widget in the notch status bar.                                       |
| `bloom-weather-city`             | string                       | `""`        | Manually set city name for weather. Empty string = auto-detect via IP geolocation. |
| `bloom-weather-lat`              | number string                | (auto)      | Latitude coordinate for weather. Set automatically when a city is selected.        |
| `bloom-weather-lon`              | number string                | (auto)      | Longitude coordinate for weather. Set automatically when a city is selected.       |
| `bloom-weather-cached-temp`      | number string                | (none)      | Cached temperature value shown before next API fetch.                              |
| `bloom-weather-cached-condition` | string                       | (none)      | Cached weather condition text (e.g. "Partly Cloudy").                              |
| `bloom-temp-unit`                | `"celsius"` / `"fahrenheit"` | `"celsius"` | Temperature display unit.                                                          |

### Modules

| Key                         | Type                              | Default  | Description                                                                                              |
| --------------------------- | --------------------------------- | -------- | -------------------------------------------------------------------------------------------------------- |
| `bloom-calendar-enabled`    | `"true"` / `"false"`              | `"true"` | Enable calendar/timer mode in the notch.                                                                 |
| `bloom-calendar-monday-first` | `"true"` / `"false"` | `"false"` | Start calendar weeks on Monday; Sunday remains the default. Grid padding and notch height follow this setting. |
| `bloom-notch-command-center-enabled` | `"true"` / `"false"` | `"true"` | Show the Command Center panel in the notch. |
| `bloom-notch-devices-enabled` | `"true"` / `"false"` | `"false"` | Show the Connected devices panel in the notch. Settings keeps at least one of the panels (calendar, Command Center, Connected devices) on; if all are off, the notch shows Command Center. |
| `bloom-music-mode-enabled`  | `"true"` / `"false"`              | `"true"` | Enable interactive music media widget.                                                                   |
| `bloom-music-compact-notch` | `"true"` / `"false"`              | `"true"` | Show compact music display (visualizer + artwork) in collapsed notch.                                    |
| `bloom-notch-remember-panel` | `"true"` / `"false"` | `"true"` | Click opens the last-used panel when on; when off, click opens `bloom-notch-default-panel`. |
| `bloom-notch-default-panel` | `"calendar"` / `"command-center"` / `"devices"` | `"calendar"` | Fixed panel opened on click when panel memory is off. If that panel is turned off, the first panel that's on opens instead. |
| `bloom-notch-last-panel`    | `"calendar"` / `"command-center"` / `"devices"` | (unset)  | Last panel the notch was left on, saved by Bloom while panel memory is on. |
| `bloom-notch-click-to-open` | `"true"` / `"false"` | (legacy) | Old setting read only when `bloom-notch-remember-panel` is absent; `"false"` now selects fixed-panel behavior. |
| `bloom-device-looks` | JSON object, device name → `"headphones"` / `"round-buds"` / `"stem-buds"` / `"neckband"` / `"speaker"` for Bluetooth audio; `"headphones-wired"` / `"earbuds-usbc"` / `"earbuds-jack"` / `"speaker"` / `"microphone"` for wired and USB audio | (unset) | The drawing an audio device's connection popup uses, picked under "Looks like" in the notch's Connected devices panel (or, for Bluetooth, its Bluetooth view). Devices without a pick are guessed from their name and class. |

### Shelf

| Key                   | Type                 | Default   | Description                                                                                                    |
| --------------------- | -------------------- | --------- | -------------------------------------------------------------------------------------------------------------- |
| `bloom-shelf-persist` | `"true"` / `"false"` | `"false"` | Keep notch shelf items across restarts. Off = items are cleared when Bloom closes. Max 10 items, newest first. |

### Music Appearance

| Key                                | Type                      | Default     | Description                                                                                     |
| ---------------------------------- | ------------------------- | ----------- | ----------------------------------------------------------------------------------------------- |
| `bloom-media-layout`               | `"classic"` / `"compact"` | `"classic"` | Expanded player style. **classic** = large album art. **compact** = small thumbnail + controls. |
| `bloom-media-ambience-enabled`     | `"true"` / `"false"`      | `"true"`    | Colored ambient glow behind expanded album art.                                                 |
| `bloom-media-compact-glow-enabled` | `"true"` / `"false"`      | `"true"`    | Glow effect around the collapsed compact thumbnail.                                             |
| `bloom-media-visualizer-enabled`   | `"true"` / `"false"`      | `"true"`    | Audio visualizer bars in music mode. Also accepts `bloom-visualizer-enabled` (legacy alias).    |
| `bloom-media-album-art-enabled`    | `"true"` / `"false"`      | `"true"`    | Show album artwork in the notch music display.                                                  |

### Overlays

| Key                                | Type                 | Default  | Description                                                              |
| ---------------------------------- | -------------------- | -------- | ------------------------------------------------------------------------ |
| `bloom-volume-overlay-enabled`     | `"true"` / `"false"` | `"true"` | Show Bloom volume HUD when volume changes (replaces native Windows OSD). |
| `bloom-overlay-displays`           | comma-separated screen numbers | `"both"` | Show the HUDs on every connected screen, or only the selected ones. `"both"` means every screen; the older `"primary"` still works. |
| `bloom-volume-side`                | `"left"` / `"right"` | `"left"` | Choose the volume HUD edge; brightness uses the other edge. |
| `bloom-overlay-edge-delay` | milliseconds `"0"`–`"800"` | `"0"` | Shared edge hover delay for volume and brightness. |
| `bloom-volume-wheel-step` | percentage points `"1"`–`"10"` | `"2"` | Volume change per wheel notch on the HUD. |
| `bloom-volume-edge-enabled`        | `"true"` / `"false"` | `"true"` | Trigger volume HUD by hovering the left screen edge.                     |
| `bloom-brightness-overlay-enabled` | `"true"` / `"false"` | `"true"` | Show Bloom brightness HUD when brightness changes.                       |
| `bloom-brightness-edge-enabled`    | `"true"` / `"false"` | `"true"` | Trigger brightness HUD by hovering the right screen edge.                |

### Appearance

`bloom-edge-shine-enabled` (`"true"` / `"false"`, default `"true"`) controls the reflective hairline around both the dock and notch. Change it with **Appearance → Display → Edge shine**; it applies immediately to both windows.

| Key                      | Type                                             | Default     | Description                                                                                                                                                 |
| ------------------------ | ------------------------------------------------ | ----------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `bloom-theme-mode`       | `"dark"` / `"light"` / `"custom"` / `"adaptive"` | `"dark"`    | Theme mode. **dark** = dark translucent. **light** = light translucent. **custom** = user-picked color. **adaptive** = follows Windows system accent color. |
| `bloom-theme-color`      | hex string                                       | `"#007aff"` | Custom theme color (used in `custom` and `adaptive` modes).                                                                                                 |
| `bloom-theme-opacity`    | float string                                     | `"0.80"`    | Background opacity (0.1 to 1.0).                                                                                                                            |
| `bloom-theme-saturation` | float string                                     | `"0.50"`    | Color saturation for custom/adaptive themes (0.0 to 1.0).                                                                                                   |
| `bloom-theme-brightness` | float string                                     | `"0.15"`    | Background brightness for custom/adaptive themes (0.0 to 1.0).                                                                                              |
| `bloom-corners-enabled`  | `"true"` / `"false"`                             | `"false"`   | Render rounded screen corner overlays on top edges.                                                                                                         |

### Status Widgets

| Key                    | Type        | Default                                    | Description                                                                                                 |
| ---------------------- | ----------- | ------------------------------------------ | ----------------------------------------------------------------------------------------------------------- |
| `bloom-status-widgets` | JSON string | `{"left":["weather"],"right":["battery"]}` | Widget layout in collapsed notch. Available: `"weather"`, `"battery"`, `"cpu"`, `"ram"`, `"disk"`, `"net"`. |

Example:

```json
{
	"bloom-status-widgets": "{\"left\":[\"cpu\",\"ram\"],\"right\":[\"battery\",\"net\"]}"
}
```

### System

| Key                            | Type                 | Default   | Description                                                                                          |
| ------------------------------ | -------------------- | --------- | ---------------------------------------------------------------------------------------------------- |
| `bloom-scale`                  | float string         | `"1.0"`   | UI scale factor (0.8 to 1.3). Changing this re-registers AppBars to resize the reserved screen area. |
| `bloom-low-battery-threshold`  | integer string       | `"20"`    | Battery percentage that triggers the low-battery alert pulse (5 to 50, step 5).                      |
| `bloom-auto-update`            | `"true"` / `"false"` | `"false"` | Check for and download updates automatically on startup.                                             |
| `bloom-show-update-indicator`  | `"true"` / `"false"` | `"true"`  | Show a green dot on the notch when an update is available.                                           |
| `bloom-announcement-dismissed` | announcement id      | `""`      | ID of the last dismissed in-app announcement (published via `website/public/announcements.json`).    |
| `bloom-time-format-24h`        | `"true"` / `"false"` | `"false"` | Use 24-hour clock format in the notch. When `"false"`, displays 12-hour format with AM/PM.           |

### Internal (Do Not Edit Manually)

| Key                 | Type     | Description                                                                           |
| ------------------- | -------- | ------------------------------------------------------------------------------------- |
| `bloom-first-run`   | sentinel | Set to `"done"` after first launch. Triggers splash screen if absent.                 |
| `bloom-app-version` | string   | Last known app version. If it differs from current, splash screen is shown on update. |

## Event System

Bloom uses two Tauri events for settings synchronization:

### `settings-changed`

- **Emitted by:** `save_setting` command (frontend or backend)
- **Payload:** `{ "key": "bloom-...", "value": ... }`
- **Purpose:** Broadcasts changes made through the Bloom UI to all windows
- **Key format:** Bloom-prefixed keys as-is (e.g. `"bloom-dock-mode"`)

### `settings-external-changed`

- **Emitted by:** File watcher (detects external edits to `settings.json`)
- **Payload:** `{ "key": "bloom-...", "value": ... }` or `{ "key": "bloom-...", "value": null }` for removed keys
- **Purpose:** Broadcasts changes made by external editors (VS Code, notepad, scripts)
- **Key format:** Bloom-prefixed keys as-is
- **Behavior:** Also syncs values to `localStorage` for instant frontend reads

### Flow

```
External editor saves settings.json
    ↓
File watcher detects change (ReadDirectoryChangesW)
    ↓
Diffs against SETTINGS_CACHE
    ↓
Emits settings-external-changed for each changed/removed key
    ↓
useSettingsSync hook updates React state + localStorage
    ↓
useSettingsSync hook updates React state
    ↓
UI re-renders with new values
```

## Example: Changing Dock Mode via Script

```powershell
# PowerShell: switch dock to smart mode
$json = Get-Content "$env:APPDATA\com.bloomcustom.desktop\settings.json" | ConvertFrom-Json
$json.'bloom-dock-mode' = 'smart'
$json | ConvertTo-Json | Set-Content "$env:APPDATA\com.bloomcustom.desktop\settings.json"
```

```python
# Python: disable dock
import json, os
path = os.path.join(os.environ['APPDATA'], 'com.bloomcustom.desktop', 'settings.json')
with open(path) as f: settings = json.load(f)
settings['bloom-dock-enabled'] = 'false'
with open(path, 'w') as f: json.dump(settings, f)
```

## Notes

- All boolean values are strings (`"true"` / `"false"`) for consistency with `localStorage`.
- The `useSettingsSync` hook auto-converts `"true"` / `"false"` strings to booleans.
- `auto-hide` mode values in `bloom-dock-mode` and `bloom-notch-mode` are legacy aliases for `smart` — they are mapped automatically.
- Changing `bloom-scale` triggers AppBar re-registration to adjust reserved screen space.
- Settings → General → Reset to Defaults removes every `bloom-` key from `settings.json` and `localStorage` (except the `bloom-first-run` / `bloom-app-version` lifecycle sentinels), then restarts Bloom. Pinned apps (`pinned_apps.json`) and uploaded icons (`custom_icons/`) are preserved.
- Theme changes (`bloom-theme-*`) are applied by reading all theme values from `localStorage` and calling `applyTheme()` — the theme system depends on all five theme keys being in sync.


## M7.4 Clipboard shortcut and images

- `bloom-clipboard-hotkey-enabled`: string boolean, default `false`; explicit Settings Apply registers through the existing hotkey worker, with conflict/error reporting.
- `bloom-clipboard-hotkey`: string, default `Ctrl+Shift+V`. Independent of both Launcher shortcut keys; disabled until explicitly enabled.
- `bloom-clipboard-images` (`"true"` / `"false"`, default `"true"`) keeps images with the Clipboard history. It matters only while history is on, which stays the user's own choice. An unreadable choice keeps images off. No image or history data is written automatically. Save As is an explicit native-dialog PNG export.
- Clipboard history is one in-memory session store across virtual desktops; there are no production Workspace preferences in this milestone.

## M7.6 paste compatibility

`bloom-clipboard-extended-paste`: boolean string, default `false`. Only explicit Settings consent enables synthesized Ctrl+V; Safe Paste stays default. Saved through the existing atomic Settings path, preserving unrelated keys. UI explains the residual foreground race and that delivery is not proof of insertion. No Clipboard content is persisted. The image choice is saved separately in `bloom-clipboard-images`; image storage bounds are documented in AGENTS/HANDOFF.
