# Bloom Next unified design system · V2.3

This is the canonical shared reference for new Bloom Next UI. Development belongs to `E:\Mine\Work\Projects\Next Project\bloom-next`; `E:\Mine\Work\Projects\Custom Island\bloom-next` is read-only. Before development, run `node scripts/project-continuity.mjs` and inspect branch, HEAD, outstanding local work and required design-system files. Never infer source continuity from HEAD alone.

V2.3 reconciles V2.1's shared component API and governance with V2.2's readability, diagnostics and layout improvements, preserving newer Phase01/02 work. The previous V2.2 claim that the V2.1 reference was unavailable was limited to an incomplete checkout search: the continuity audit found the full implementation and verified review packages in Custom Island. Historical source/reports remain preserved; this file replaces contradictory guidance rather than erasing those records. The Product Owner approved Solid as the Settings V2.3 visual direction; native Windows acceptance remains pending.

## Semantic colors and ownership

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
