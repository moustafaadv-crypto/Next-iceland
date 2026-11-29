# Bloom Next — V03 product interaction contract

Status: browser UX experiment, 29 November 2026. No production selection or native implementation.

## Protected product contract

**The original Bloom Custom Notch is not a Launcher entry point. Its existing interaction contract is unchanged.** No search field, new button, tab, Clipboard control, rearranged widget or replacement interaction is introduced there.

The source of truth is `bloom-publish/src/App.tsx` and its existing CSS, components, icons, theme and hooks. The simplified Islands in earlier UX concepts are not approved redesigns. In the original source, hover peeks; click opens the remembered/default available tool panel; time acts as an existing shortcut to Calendar while open; panel arrows/wheel navigate existing tools; music, timers and shelf are existing live activities. Those rules remain owned by the original implementation. No new feature handler replaces them.

## State ownership

| Owner | State it owns | What it must not own |
|---|---|---|
| Original Notch | Hover/open/collapse, panel navigation and memory, media/visualizer, clock, battery/status, timer/editing, devices, shelf, existing settings | Launcher visibility, app query, Clipboard history |
| Command Palette | Visibility, source, per-source query/selection/caret, mock app catalog, Clipboard mutations/filter/undo/preview, simulated launch error | Notch timers, media playback or panel state |
| Feature coordinator | Configured shortcuts and activation focus context; placement | Resetting/remounting the Notch on Launcher open or close |

In this prototype, the actual Notch React tree runs in one persistent reference iframe; the palette is a separate DOM dialog and session. `renderPanel()` updates only the palette. Opening/closing it never changes the iframe `src` or recreates its root. The bridge carries mock reference data, hotkey forwarding, geometry and focus restoration. Only the explicit **test** media button sends mock media data; Launcher activation itself sends no media/timer/panel command.

The iframe is a browser demonstration and CSS isolation mechanism, not a proposed native process/window architecture or security boundary. A future native design must retain the existing Notch/window lifecycle and evaluate where the palette should live without automatically adding another full application/webview.

## Launcher activation and focus

1. Suggested configurable default: **Ctrl+Shift+Space**. Here it only works while the prototype or its reference frame has keyboard focus. A visible “تجربة الاختصار” button is an external testing affordance, never a Notch control.
2. Closed → open the independent palette on **Apps**, focus search immediately and restore that source's remembered query/caret/selection. The source choice is deterministic; D V02's reopen-last-source policy is not retained.
3. Open on Apps → the same shortcut toggles it closed. Open on Clipboard → it chooses Apps and restores the Apps query. Repeated keydown and composition are ignored.
4. Results use the original lab mock catalog and matching rules, including Arabic aliases, diacritics normalization and English case-insensitive matching. Arrows choose; Enter simulates opening and closes; no real process is launched.
5. When no result exists, selection is null, execute is disabled, and Enter does nothing. Input can be cleared. No unrelated fallback app is executed.
6. A test-only “simulate failure” setting keeps the palette open with the same selection and an error message. A clearly labelled retry simulates success. No silent native fallback or real execution occurs.

The palette is **nonmodal** in V03 so the original Notch is not made inert. Focus begins in search; visible focus states and semantic combobox/listbox selection remain. Tab follows normal browser focus order; it is not an assertion of a native focus trap. Clicking the original Notch dismisses the palette without refocusing the desktop over that click, then the original Notch receives its own normal interaction. This intentionally changes the experimental palette's modality, not the original Notch's handlers.

## Dismissal and previous context

- Escape without preview: close the palette and restore a still-valid invocation context.
- Escape with preview: close **only preview**, retain query/selection, focus search. A further Escape closes the palette.
- Palette header X: close the entire palette in one action, including preview.
- Outside pointer action / switching to the Notch: dismiss without taking focus away from the target the user chose. Browser window blur also dismisses without a restoration attempt.
- Desktop draft: restore the same textarea selection/caret and direction; do not rewrite the draft content.
- Invocation from the original reference frame: restore the original focused element if still connected; otherwise return to that frame rather than forcing an old panel open. Native Notch input blur/edit-commit/collapse behavior remains its own behavior. Do not recreate an input or reopen a panel merely to satisfy a stale focus token.

Future Windows behavior requires capturing the foreground/focused target before activation, verifying it remains valid, and avoiding focus theft after the user deliberately moved elsewhere. Browser DOM focus is not proof of cross-application focus restoration or the existing nonactivating Notch window's behavior.

## Clipboard contract

- **Alt+2** or the palette's Clipboard tab opens the Clipboard source; **Alt+1** returns to Apps. Independent queries/selections are retained within one palette session; source switch closes preview.
- Optional separate shortcut can be configured in the test settings. It is disabled by default. Ctrl+Alt+V is present as a simulation option, not a Windows registration.
- Search matches mock title and text. Arrows select. Enter / “نسخ تجريبي” reports a simulation, closes the palette and restores eligible context. It does not call a clipboard API.
- Pin/unpin changes only the selected mock item; a pinned filter changes the result set and reconciles selection. No hidden selection can be copied.
- Delete removes only the selected mock item. **One-level undo** restores the last item at its original position, with original text/pin state. No timeout. A later delete replaces the undo target; reload resets everything. Undo remains accessible after source changes and reopening.
- Preview is **optional and Clipboard-only**. Shift+Enter or “معاينة” reveals full text for the selected item; arrows update its content. A selected context row and bounded keyboard-scrollable reading area avoid a permanent inspector. Apps have no detail panel.
- Distinguish “no search matches” from “history is empty”. Empty actions are disabled. The original six common clips plus two long mock notes are inherited from D V02.

## Shortcut configuration and conflicts

The external test panel permits default Ctrl+Shift+Space or alternate Ctrl+Alt+Space; optional Clipboard has a separate selector. Applying duplicates or a simulated conflict is rejected with a message; the **previous active binding remains usable**. Bindings are per-page in memory, not saved to existing Bloom settings. The mock conflict checkbox does not inspect the OS.

For native work later: register with Windows; handle actual registration failure and reserved/occupied combinations; keep the previous working configuration until replacement succeeds; unregister appropriately; avoid duplicate registrations across windows/instances; account for keyboard layouts, composition and permissions. Do not claim that a combination is available because its browser simulation works. None of this is implemented here.

## Placement, monitors and fullscreen

The prototype has one fake desktop. The palette is independent and centered horizontally. On invocation it reads the reference's current rendered height to avoid covering an expanded Notch where practical; it bounds its remaining height and scrolls results/text. Placement is captured at invocation rather than chasing every Notch spring frame. This is not monitor discovery or Win32 positioning.

For native evaluation: capture the intended active monitor at invocation; clamp to its work area with per-monitor DPI; retain the existing Notch's monitor/visibility policy; handle taskbars, display removal, scale changes and fullscreen explicitly. Launcher invocation must not change the original Notch's smart/peek/fullscreen rules. Exclusive fullscreen, games, secure desktops and focus restoration remain unverified. The UX experiment does not choose a new production window or shell-ownership model.

## Native boundary

Installed-app enumeration/ranking/cache, OS launch errors, registered hotkeys, actual Clipboard monitoring/storage, exclusion/privacy policy, cross-window focus, system/device/media controls, persistence and resource budgets all require separate native design/validation. The browser fixture routes original Tauri/plugin calls to mocks and has no native bridge. No installer, release or integration is part of this contract.
