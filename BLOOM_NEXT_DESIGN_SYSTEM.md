# Bloom Next unified design system · Frost M7.5

This is the canonical shared reference for new Bloom Next UI. Development belongs to `E:\Mine\Work\Projects\Next Project\bloom-next`; `E:\Mine\Work\Projects\Custom Island\bloom-next` is read-only. Before development, run `node scripts/project-continuity.mjs` and inspect branch, HEAD, outstanding local work and required design-system files. Never infer source continuity from HEAD alone.

V2.3 reconciles V2.1's shared component API and governance with V2.2's readability, diagnostics and layout improvements, preserving newer Phase01/02 work. The previous V2.2 claim that the V2.1 reference was unavailable was limited to an incomplete checkout search: the continuity audit found the full implementation and verified review packages in Custom Island. Historical source/reports remain preserved; this file replaces contradictory guidance rather than erasing those records. The Product Owner approved Solid as the Settings V2.3 visual direction; native Windows acceptance remains pending.

## M7.8 shared command shell and transparent hosts

Apps/Clipboard use one stationary Frost shell, search field, navigation and footer at preferred 680 × 520 logical pixels, clamped to work area. Content scrolls internally; view changes retain session state and use only a 140ms opacity transition (none for reduced motion). `command-shell/chrome.tsx` adapts existing views to the same shared controls; it introduces no palette or alternate theme authority.

Whole-HWND Acrylic is restricted to bounded Settings/command panels. Oversized Notch/Dock/Overlay and display hosts keep native alpha transparency and component-level Frost/solid fallbacks, preserving existing geometry and hit tests. Native composition/desktop/focus acceptance remains separate from synthetic component evidence.

## M7.6 targeted Clipboard / Launcher polish

M7.5 remains the accepted foundation; native visual acceptance is pending. Reuse its existing primitives. Launcher pins/activity allow readable two-line names, accessible full names and native title hints. Text cards use content-sensitive tracks, images reserve room for metadata/actions, selected cards strengthen the shared accent boundary, and ResizeObserver-triggered reveal keeps selection visible without a continuous loop. Search/navigation semantics remain caller-owned; empty focused search can switch surfaces while nonempty/IME editing stays local. No new visual style or architecture is introduced.

M7.6 explicitly adds an OFF-by-default Extended Paste preference, using the existing shared switch/notice/button components. Its setting must retain the residual synthesized-input focus-race warning, non-confirmation of insertion and Copy Only/uncertain fallback. Existing native Windows material/DPI/focus acceptance is still separate from browser fixtures.

## M7.5 centralized production contract

One chain is loaded by the existing theme authority: `theme.ts → foundation.css → frost.css + primitives.css`. Frost supplies appearance values, foundation supplies semantic aliases/scales, and primitives supply common states/patterns. `tokens.css` only bridges old names. The palette previously duplicated in foundation is removed.

Style (`data-visual-style=frost`), appearance (existing Light/Dark classes), and material (`native-frost`, CSS capability and accessibility fallbacks) are independent axes. Future style definitions can replace palette roles without rewriting consumers; no Ink/Sage visual style or selection setting is implemented. Sage describes Clipboard organization only. Existing Custom/Adaptive colors, opacity and native geometry remain caller-owned. Native Windows dialogs retain OS appearance.

Use `--ui-surface/elevated/group`, `--ui-text/helper`, `--ui-accent/on-accent`, `--ui-success/warning/danger`, `--ui-hover/pressed/selected`, the spacing/type/weight/leading scales, control/density dimensions, icon/stroke, radius, border/focus, shadow, timing/easing and layer roles in foundation. Frost owns raw palette literals; components consume semantic roles. Compact windows and larger Settings share these roles without identical geometry.

Production consumers now share SearchField, IconButton, NavigationItem, AppTile, ClipboardCard, PreviewPanel, ShortcutBadge, Toast and the anchored ContextMenu, alongside existing Button/Switch/Notice and SettingRow. Native labelled checkbox/range/select and the existing Clipboard confirmation dialog remain reusable patterns rather than redundant wrappers. New abstractions require real consumers. Text/combobox/IME handlers, refs, identity, IPC and native lifecycle remain with callers. Menus preserve enabled-item arrows/Home/End, Escape/Tab dismissal and caller-controlled focus return.

`scripts/design-system-guard.mjs` checks new literal colors, duplicate primitive skins, raw-control count increases, undefined design tokens and known interactive states. The reviewed legacy ceiling is `scripts/design-system-legacy.json`; raw-control counts are a coarse adoption check, not a substitute for review. Existing geometry/artwork/user colors/native constraints and legacy controls are documented exceptions. Do not blanket-regenerate the baseline. New exceptions require a named file/signature and justification. `design-system-guard.test.mjs` exercises both valid and invalid inputs and runs the production guard.

The offline internal gallery is built with `bun scripts/design-system-gallery-build.mjs`; representative real surface fixtures reuse the existing Frost builders with `BLOOM_REVIEW_OUT`, `BLOOM_REVIEW_BASELINE`, `BLOOM_REVIEW_CURRENT_ONLY` and optional `BLOOM_REVIEW_INCLUDE_SETTINGS`. No gallery entry is shipped by Vite. Previews use synthetic data, system fonts and solid fallback; native acrylic, DPI, desktop, accessibility and focus acceptance remain separate.

## Current approved appearance — M7.4 Frost

The user's M7.4 request approves `../Bloom-Frost-V3.html` for production and supersedes the earlier Settings-only Solid appearance restriction. Reuse the V2.3 control/semantic API; `frost.css`, loaded through the existing theme authority, now owns Frost color/material mappings across production surfaces. Older V2.3 material-selection paragraphs below are historical context, not a parallel current palette.

Frost uses a slate/ice palette, Segoe UI, quiet translucent group layers, 12px controls, 15–16px cards/menus and 23px independent panels. Existing Notch/Dock geometry and their user-controlled radii remain authoritative. Native acrylic is attempted once per renderer through authorized Rust IPC; readable solid, reduced-transparency, reduced-motion and forced-color fallbacks remain. Saved opacity/custom/adaptive preferences are retained, not reset. Do not animate backdrop blur. Light solid fallback uses a dark translucent edge to keep controls visible.

Clipboard uses Sage-style cards plus a selected-item pane within the existing window, with spatial navigation and English built-in copy/Arabic content support. A preview is not permission to monitor or persist. Default image capture and the global Clipboard shortcut are OFF; Apps and Clipboard reuse existing lazy windows. Direct paste is an explicit, guarded native Edit/RichEdit action, otherwise Copy Only. No simulation controls, demo desktop, wallpaper, production Workspaces or new design alternatives belong in the product.


## Historical V2.3 semantic colors and ownership

`theme.ts` remains the single theme authority and owns saved `--bloom-*` values/resolution. `src/design-system/foundation.css` owns the `--ui-*` semantic roles, typography, spacing, motion and native shared-control CSS. Its explicit consumers are `.bloom-design-system` and the already isolated `.concept-lab`; it never styles root/body or other product surfaces globally. `src/design-system/tokens.css` imports that foundation and provides **aliases only** for V2.2 `--bn-*` and Settings `--text-*` names. It has no independent palette, light/dark resolver, store or state.

The approved production Settings direction is Solid: the V2.2 opaque neutral surface plus four-percent accent tint. Light/Dark and resolved Custom/Adaptive classes choose explicit readable foregrounds. The review-only `data-review-material="translucent"` attribute uses 94% window material with stable 96% card surfaces, identical geometry/components/interactions. It is applied by synthetic fixtures only, is never persisted and is not a new user setting. Token hue remains derived from the existing theme authority; native material behavior of other windows stays unchanged.

Explicit foregrounds on content boundaries, notices and shortcut instructions prevent reliance on potentially stale inherited paint seen in historical V2.1 Light fixtures. Controls reuse those roles; do not restore the historical translucent palette blindly. Measure after stabilization and repeated theme switches; if an ancestor or child uses opacity, include that composition rather than quoting a foreground hex alone.

| Role | Dark | Light | Use |
|---|---|---|---|
| Text | #f5f5f7 | #202127 | Labels, warnings, values |
| Muted | #b5b8c2 | #525560 | Help, metadata, inactive icons |
| Surface | #18191c + 4% accent | #fafafa + 4% accent | Content material |
| Group | White 3.5% | Black 2.4% | One grouping layer |
| Focus/action | #83baff | #0059bc | Focus ring and primary action |
| Danger | #ffb3b3 | #a02030 | Destructive action text |

Contrast targets: 4.5:1 normal text, 3:1 large text and required control/icon boundaries. Do not communicate status solely by color. `scripts/design-system-v23-probe.js` measures computed foregrounds and ancestor-composited backgrounds after stable samples, including modern color serialization through browser Canvas. A filled control can establish its boundary through fill contrast; an outlined control uses its border. Disabled controls are exempt; decorative dividers are not text. Reports are browser evidence, not physical native Mica pixels or an accessibility certification. Native high-contrast/screen-reader acceptance remains separate.

## Shared component rules

Reuse `src/design-system/controls.tsx`: `BloomSwitch` supplies native checkbox semantics, switch role, accessible props and 42×24 geometry; `BloomButton` is a native button with secondary/primary/danger variants; `BloomNotice` supplies explicit semantic text and optional status/alert role. Components operate under the scoped foundation without Settings layout CSS; the isolated component preview verifies that contract. Existing labelled toggle markup remains a compatibility variant; do not nest BloomSwitch inside another label. Keep native DisplaySelector checkboxes for multi-selection, selects for exclusive choices and current range limits/handlers.

Use `SettingRow`, grouped settings and the single Advanced sizing disclosure. Default row minimum 58px, padding 12×14, icon 14px/stroke1.5, label 13.5px/1.45/550, help 12px/1.5. Page heading 24px/1.25/650. Controls minimum 32px, radius 7–8; groups radius 12. Spacing scale 4/8/12/16/20/24; Segoe UI via the retained system fallback. Avoid cards inside cards. Sidebar width 184px, 148px below 650px; preserve all eight categories and 87 inventory entries. More space at 900px and above, not larger control heights.

Use a single primary action per editing region; secondary buttons use neutral group fill. Destructive actions use semantic danger plus explicit action wording and retain existing confirmations. Disabled controls keep their labels and native disabled semantics. A focus-visible two-pixel ring with three-pixel offset is required. Toggle focus belongs on the visible slider; checked state has both thumb position and color. Hover changes material, pressed changes brightness slightly, with no layout shift. Do not apply opacity to help text to achieve hierarchy.

Loading announces progress and disables unavailable mutations. Clipboard Settings uses aria-busy, explicit Updating monitoring feedback, independent polite monitoring and history-count status announcements, full consent/privacy disclosure and nearby error recovery. Errors never imply successful persistence. Busy Import/Export and hotkey configuration retain current single-flight gates. Keep Launcher Diagnostics collapsed, with the saved shortcut/live registration visible. Never log sensitive content. Reduced motion and forced-color control/focus styles belong to the foundation; test both without changing Windows preferences.

All built-in interface copy is English and LTR. User content may use `dir=auto`/`bdi`; Arabic search normalization and aliases must remain supported. Do not translate user content or break text editing to implement navigation.

## Surface standards

| Surface | Required pattern | Geometry/behavior constraint |
|---|---|---|
| Settings | Shared rows, descriptive labels, clear save/busy/error state | Current window and eight categories; existing persistence |
| Launcher | Search first, immediate result transition, stable identity selection | Compact density; catalog and generation boundary retained |
| Clipboard | Session/consent notice, separate status/history/preferences | Existing privacy contract and bounded session store |
| Workspaces | Global/inherit/custom visibly distinguished, optional creation | Never close apps or erase history on switch |
| Notch | Match semantic intent when separately approved | Existing approved geometry/actions stay protected |
| Dock | Independent pins and coherent status indications | Preserve runtime pin ordering, hover and native contracts |
| Overlays | Brief readable feedback, no editing clutter | Preserve current placement/timing and native interaction |
| Context menus | Explicit destinations, Unpin scope, keyboard reachability | Focus first action; arrows, Escape and focus return |
| Dialogs | Named dialog, clear action/cancel, contained focus | Restore invoking focus; no hidden destructive defaults |
| Notifications | Plain action/result, no sensitive payload | Announce status without stealing focus |
| Empty states | Explain absence and offer one useful next step | Differentiate no results, no collection, load failure |
| Search results | App identity, bounded metadata and icons | Stable selection, no scans on typing, bounded results |

The reference governs future features but does not authorize retrofitting approved Notch, Dock, Clipboard-window or Overlay geometry/materials in this task. New components must opt in explicitly; importing these tokens alone must not alter other surfaces.

## Keyboard and motion

Tab/Shift+Tab follow native focus order. Enter activates the selected result; arrows navigate results only in the active list context. Respect composition/isComposing/keyCode229, modifiers, input selection and native button/select behavior. Escape dismisses the nearest context first. Existing configurable global shortcut and accepted local Ctrl+2 remain unchanged. Proposed Ctrl+1/3 are local to a focused panel. Ctrl+P conflicts with editing/print conventions: prototype restricts it to result context outside editable fields and always offers a visible action menu. These proposals are not global registrations or production changes.

Use 100–200ms opacity/material transitions without changing geometry. Respect reduced motion. No permanent hooks, continuous animation or background work for these interactions.

## Review gate

Future work must cite this file, reuse semantic roles/components, test Light/Dark and resolved Custom/Adaptive, inspect compact/expanded geometry, focus, IME, busy/error/empty states and preserve privacy. Synthetic tests establish frontend behavior only. Product visual acceptance and native Windows acceptance remain separate. Do not infer measured RAM/CPU/latency gains from a prototype.
