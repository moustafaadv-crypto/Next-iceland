# Bloom Next — UX Concept Lab V01

29 November 2026. Design exploration only. No production design is selected or integrated.

## Open

From this directory, serve with an existing Python installation:

```powershell
python -m http.server 8773 --bind 127.0.0.1 --directory "E:\Mine\Work\Projects\Custom Island\bloom-next\ux-concept-lab"
```

- Comparison: `http://127.0.0.1:8773/index.html`
- A — Island Native: `http://127.0.0.1:8773/concept-a.html`
- B — Command First: `http://127.0.0.1:8773/concept-b.html`
- C — Adaptive Hybrid: `http://127.0.0.1:8773/concept-c.html`

Browser ES modules require HTTP; do not open the HTML files using file://. No install, package manager, native app or external dependency is needed. Only the lab directory is served.

## Shared task

1. Type in the background draft; place the caret or select a range.
2. Press **Ctrl+Shift+Space** while this prototype has focus, or use the app-search button.
3. Search `photo`: the first result is Microsoft Photos. **ArrowDown** selects Adobe Photoshop; **Enter** simulates opening it and returns focus to the draft. `فوتوشوب`, `photoshop`, `ps`, `إليستريتور`, `فيجما` and other mock aliases also work.
4. **Ctrl+Alt+V** opens the mock clipboard; **Alt+1 / Alt+2** change views while open. Each view remembers its query and selected item.
5. Search `ملخص` and press **Enter**, or choose the result and press **نسخ تجريبي**. This simulates copying; the operating-system clipboard does not change.
6. **Escape** closes A/B and restores the background editor's caret/range. C workspace returns to the quick island on the first Escape; the second returns to the editor. A separate click on the close button follows the same level rules.
7. Search `not-a-real-program-999` to test the empty state, disabled primary action and safe navigation.

The page keyboard shortcuts are simulation bindings, not global Windows hotkeys. Click inside the iframe first when using the comparison page. No shortcut registration or actual app catalog access occurs.

## Distinct interaction models

**A — Island Native:** top-edge nonmodal panel grows from the notch. Three suggestions first; “عرض كل النتائج” reveals the longer list in place. The editor remains available; clicking outside dismisses without stealing focus from the target.

**B — Command First:** independent modal palette centered in the upper visual field. A persistent source rail separates apps and clipboard. Full results are immediately available. One Escape returns to the editor. Native dialog provides modal focus containment.

**C — Adaptive Hybrid:** compact nonmodal island for three quick results. “مساحة أوسع” or **Ctrl+Enter** moves to a modal workspace with a selected-item inspector. The query, selected item, text selection and clipboard filter survive the transition. A deep workspace selection stays visible in the quick island when collapsing. Two Escape levels are intentionally exposed.

All share Bloom's near-black surfaces, sage accent, rounded island/dock vocabulary, Segoe UI/Tahoma typography and visible keyboard state. The earlier HTML/CSS/JS concept and existing application were inspected and left unchanged. All apps and clipboard data in this lab are newly authored mocks, unrelated to the user's real installed-app list or clipboard.

## Layout and environments

Desktop first. The comparison canvas is 716px tall; individual prototypes use the browser viewport with a minimum desktop scene height. Smaller layouts adapt without claiming to be a mobile product. Multi-monitor selection and fullscreen are visual policy simulations: preserve context per prototype, show on the chosen active display, suppress passive island visibility during fullscreen, permit explicit invocation. They do not discover monitors or move actual windows.

Each comparison iframe keeps independent in-memory state across A/B/C switches. Only the chosen iframe is initially loaded; others load on first visit. Restart resets that direction only. Reload clears all state. Modal opening inside an iframe affects that iframe document; click the comparison controls to change directions.

## Recommendation

Use **B as the baseline for the next usability evaluation**, given repeated app/clipboard tasks: the shortest state model and a consistent keyboard target. Its trade-off is a larger temporary interruption and weaker island-specific identity. Test A against B if the recognizable notch is a primary product value. Test C only if its inspector materially improves longer clipboard tasks enough to justify transitions and two Escape levels.

This is a hypothesis, not measured performance. No claim is made that B uses less RAM; native implementation, rendering lifecycle and profiling determine that. No direction is auto-adopted, merged or integrated.

See [UX_RATIONALE.md](UX_RATIONALE.md) for the matrix and proposed evaluation, and [VALIDATION.md](VALIDATION.md) for actual verification results and remaining limits.

## Local checks

```powershell
node --test model.test.mjs
node --check assets/prototype.js
node --check assets/comparison.js
```

Behavior is checked in the browser with the visible controls and keyboard. Production build/Rust checks are irrelevant because the app is not modified. `evidence/preservation-before.json` records SHA-256 values for existing project files and the original prototype before this lab was created; the completion check compares them without resetting any work.
