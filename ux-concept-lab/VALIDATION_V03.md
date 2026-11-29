# V03 validation

29 November 2026. Browser UX prototype only. No native app launch, Windows integration or production build is implied.

## Source protection

Before editing, fingerprints were captured for existing tracked/untracked nonignored files in **both** `bloom-next` and `bloom-publish`, including all prior concepts and their assets/docs/evidence. Only the comparison `index.html`, `assets/comparison.css` and `assets/comparison.js` were allowed to change among existing files. All other work is new V03 files within the isolated lab.

Final check: **658 protected existing files, 0 changed, 0 missing; no new files outside the lab**. Both repositories' saved Git working states match. This includes all A/B/C/D V02 files and the original native source.

- [Before fingerprints](evidence-v03/preservation-before.json)
- [After verification](evidence-v03/preservation-after.json)
- [Initial Git working state](evidence-v03/git-status-before.json)
- [Original Notch source provenance](evidence-v03/notch-source-manifest.json)

The final verification checks file content, not merely Git status: the entire lab is already an untracked directory, so unchanged status alone would not prove preservation. Bloom Custom's working tree was clean during inspection and was not edited.

## Completed automated checks

- `node --test model.test.mjs contextual-model.test.mjs v03-model.test.mjs`: **33 passed, 0 failed**. The 27 prior tests remain unchanged; six V03 tests cover exact shortcut matching, rejected duplicates/conflicts retaining the active binding, valid alternatives, deterministic Apps activation and source/error/preview state.
- Syntax checks: V03 palette, reference runtime and comparison JS.
- `node v03-reference/build.mjs`: browser reference built successfully from **55 unchanged original source/asset inputs**. No dependencies installed. Existing React/SVG tooling was used; no native build or original-source patch.
- Local HTML asset/link targets were checked at completion.

## Browser checks and observations

Individual prototypes used a **1280 × 720** viewport. The comparison was also reviewed in the narrower in-app browser, with its responsive picker/canvas. No viewport override was required.

### Original Notch

- Original React/CSS rendering showed the normal pill with clock, battery and existing status indicators, then the original Calendar/timer expansion through the existing click.
- Existing arrows accessed the original controls panel and Connected Devices view, including mock PC/headphones data. No new controls were inserted into those panels.
- After leaving Devices with the pointer, using/dismissing Launcher and clicking the Notch again, **Connected Devices returned**. The visible `expanded` class disappeared on pointer leave and returned on reopening. This tests one panel-memory path, not every original settings/hover scenario.
- A five-minute timer was started using the **original 5m control**. It continued through search, simulated launch, Clipboard mutations, preview, shortcut/error tests: observed **5:00 → 4:59 → 3:47 → 1:51** across the walkthrough. It was later reset deliberately using the original Reset control to test the media-only pill. The Launcher did not reset it.
- The external fixture button supplied simulated media. Music activity remained while the timer ran; after the deliberate timer reset, the original media pill/visualizer appeared. Its five scale transform values changed while Launcher stayed open. The frame's source stayed `notch-reference-v03.html` throughout feature use.

### Launcher and focus

- Ctrl+Shift+Space opened independent search with immediate input focus. `photo` → ArrowDown → Enter selected Photoshop and reported simulation. Arabic `فوتوشوب` matched Photoshop. No application process was launched.
- Draft selection **[0,19,backward]** and draft focus were restored after simulated execution.
- The configured shortcut was also pressed while the original frame's **Keyboard language** button had focus. Search received focus, and Escape restored the original frame and that same original button.
- The palette is nonmodal; the original Notch is not made inert. Interacting with it dismisses the palette without stealing focus from that click.
- Simulated shortcut conflict and duplicate binding were rejected with the previous binding retained. Alternate **Ctrl+Alt+Space** opened search successfully. Default was restored after the test. No OS registration availability was inferred.
- Simulated app opening failure kept the palette/query/selection open with an error and explicit retry. Retry produced simulated success. Empty app search disabled execution and Enter did not execute.

### Clipboard

- Search/selection, pin/unpin, delete and undo were exercised. Removing the only matching item showed no matches and disabled copy; undo restored it with its pin state.
- Enter on the common item produced explicit simulated-copy feedback and restored context; no real clipboard API was used.
- Full-history deletion removed eight **mock** items and showed the separate empty-history state. Undo restored one last item only, matching the documented one-level contract.
- Long-note preview opened only on request, followed selection to the approved version, supported PageDown on its focusable text region, and left search open after the first Escape. The second Escape restored the prior desktop context.
- Timer/media observations were taken before and after these flows; the reference was not recreated by palette rendering.

### B / D V02 / D V03

The shared `photo` → ArrowDown → Enter route was rechecked in all three. With activation, it remains **4 structural actions**. Two-result rectangles measured B **602 × 446**, D V02 command **548 × 343**, V03 **548 × 345** (rounded CSS px). These are rectangle/path observations, not human timing, RAM, CPU or perceived interruption. The V03 palette was confirmed nonmodal.

Previous V01/V02 walkthroughs cover their unchanged Clipboard/alias behavior. V03's richer Clipboard is not treated as a fair causal usability comparison against B's smaller feature set. The recommendation and uncertainties are in [UX_COMPARISON_V03.md](UX_COMPARISON_V03.md).

Raw browser observations: [browser-checks.json](evidence-v03/browser-checks.json). Early snapshots of persisted-panel labels can lag the visible UI by the fixture's one-second diagnostic interval; the final pointer-leave/revisit check records the actual visible Devices content. An unattributed `MutationObserver.observe` exception was seen once in the initial browser session, without a source stack; interaction checks continued successfully. Its origin was not established.

## Screenshots

[Open the V03 screenshot gallery](evidence-v03/index.html): normal original pill; original Calendar/timer, controls and devices; Launcher with timer/media; media visualizer with Launcher; Clipboard; optional full-text preview; delete/undo; no results; simulated error; and the comparison overview.

## Fidelity and unverified behavior

Original source files and native application behavior are untouched. The browser renders the actual components through mocked APIs, but **pixel-perfect or complete Windows parity is not claimed**. Local font fallback, browser transparency/blur, native input regions, pointer capture, animation scheduling and sample configuration differ or remain unverified. See [NOTCH_FIDELITY_V03.md](NOTCH_FIDELITY_V03.md) for precise adaptations.

Not verified: every hover/gesture/device/shelf/settings flow, original native GUI, Win32 hotkey registration/conflicts, cross-application foreground restoration, shell/taskbar ownership, multi-monitor/DPI/fullscreen/exclusive games, crash/sleep/restart behavior, real Clipboard, actual app enumeration/launching, accessibility certification/screen-reader matrix, reduced-motion preference switching, RAM/CPU/GPU or a usability study. Ctrl+Alt+V is an optional binding present in code but not automated because this environment blocks clipboard key combinations; Alt+2 was used.

No original Notch optimization or behavior fix was made to make the fixture pass. No production integration, new dependency installation, commits, merges, pushes, releases or installers. The iframe/bundle is an evaluation artifact, not a production memory or window architecture.
