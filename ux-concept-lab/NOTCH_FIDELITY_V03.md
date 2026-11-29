# Original Notch reference — provenance and fidelity

## Source of truth inspected, read-only

- `bloom-publish/AGENTS.md`, `HANDOFF.md`, `src/App.tsx`, `src/App.css`, `src/main.tsx`, `src/theme.ts`, `src/notchWidths.ts`, `src/radiusSettings.ts`, `src/windowRegion.ts`.
- Original media/player, visualizer, Calendar/timer, Wi-Fi/Bluetooth/Connected Devices, status widgets, device/icon assets and relevant hooks reached by the original component imports.
- Bloom Next instructions/planning and existing B/D V02 prototypes, models, CSS and evaluation.

`evidence-v03/notch-source-manifest.json` lists **55 original source/asset inputs** and their SHA-256 fingerprints. Generated output is only in this UX lab. Original App/Notch TSX, CSS, assets, handlers and settings logic were not edited, copied over or patched in place.

## What the browser renders

`v03-reference/entry.tsx` imports the **actual stable `App.tsx`**. A lab-only build uses existing installed React/ReactDOM, Framer Motion, Lucide, esbuild and SVG tooling. Original JSX, panels, icon paths, radius/width rules and animation definitions are bundled from that source. This is not a hand-drawn substitute Island, screenshot facade or new Notch navigation implementation.

`notch-reference-v03.html` hosts that bundle in a persistent iframe. Existing Notch click, hover, wheel, panel arrow, media, timer and device handlers remain the original handlers. Search controls exist only in the independent host palette. Opening the palette does not remount the frame or dispatch a Notch state reset.

## API-boundary adaptations (new lab files only)

1. Every Tauri/API/plugin import is resolved at build time to `v03-reference/runtime.mjs`; no real native module/bridge is used. Settings, device/system values and media events are mock data. System-opening/restart/drag/clipboard actions report simulations or no-op.
2. The reference has virtual in-memory `localStorage`/`sessionStorage`; original `bloom-*` keys do not read or overwrite browser/user settings. It uses a documented sample configuration: fixed mode, Calendar default, devices panel enabled, 24h clock, battery percentage enabled, timer sound disabled. This is **not the user's current native settings snapshot**.
3. Original weather/announcement fetches are intercepted into in-memory responses. A CSP denies external connections/media. Battery API is mocked. Media artwork and visualization are simulated; no sound recording/playback or media-session access occurs.
4. The remote Google Fonts import is omitted from **generated CSS only**, avoiding an external request. Local Inter, or Segoe UI fallback, is used. Font metrics can differ from a native installation.
5. The frame has a transparent dark canvas accommodation. Its outer clipping uses the original `set_window_region` rectangles through a mock bridge, approximating the native hit region. It cannot reproduce Win32 click-through, activation, z-order, blur/compositor or monitor behavior exactly.
6. A frame-level listener forwards only the configured new shortcut, and a bridge can restore a valid prior focused element. It does not replace existing Notch click/hover/key handlers. The external media button is a test-data fixture, not a new Notch widget.

## Demonstrated fidelity vs limits

The browser showed the original clock/battery/status pill, original Calendar + timer layout, original controls panel, connected-device UI, media activity/bubble and visualizer. Original controls started a five-minute timer, which continued while searching, copying, deleting/undoing and reading preview. The original visualizer's scale transforms changed while the palette was open. Keyboard shortcut invocation from the reference and return to its existing language button were exercised. After leaving the Devices panel with the pointer, using/dismissing Launcher, and clicking the Notch again, the existing Devices view returned.

These observations demonstrate component reuse and state continuity for the exercised flows. They do **not** certify every original interaction, panel-memory transition, hover timing, gesture, device notification, shelf drag, settings-window flow or animation as identical to a real Windows desktop. The persisted-panel diagnostic is a sample settings value, not a complete measurement of every live panel transition. Do not interpret the earlier simplified lab Notches as the approved original experience.

The actual native Bloom Custom and Bloom Next applications were not started or modified. Their original interface and native behavior remain untouched by this task. Pixel-perfect rendering and complete native behavior parity are **not claimed** for this browser fixture. A future native smoke test must use a controlled single-shell-owner run and the project's existing safeguards; it is outside this task.

## Rebuild and inspect

```powershell
node v03-reference/build.mjs
```

This is a browser-reference build only, not `tauri dev`, a native app build or an installer. It reads original source plus already-installed dependencies and writes generated JS/CSS/legal notices and provenance within the lab. No dependencies were installed. The generated reference is larger than the palette code because it includes the original application UI; it is not a RAM or production-bundle proposal.
