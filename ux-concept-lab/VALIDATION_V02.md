# V02 verification

29 November 2026. Only the isolated UX lab is in scope. No production/native application tests are implied.

## Automated checks

- `node --test model.test.mjs contextual-model.test.mjs`: **27 passed, 0 failed** (17 original unchanged tests, 10 new D state tests).
- Syntax checks for `assets/contextual.js` and updated `assets/comparison.js`: passed.
- Local HTML asset/link target check: passed at completion.
- SHA-256 preservation check: **335 frozen existing files, 0 changed, 0 missing; no new files outside the lab**. This includes A/B/C and their shared dependencies. Existing Git status entries are unchanged (the lab was already an untracked directory).
- Preservation report: [evidence-v02/preservation-after.json](evidence-v02/preservation-after.json). The pre-edit snapshot includes existing V01 prototypes, shared assets/model/tests/docs/evidence and application source. The only existing lab files allowed to change were the comparison HTML/CSS/JS.

## Browser observations

Standalone prototypes were exercised at **1280 × 720**. The comparison page was also exercised in the user's in-app browser, including its narrower two-column picker layout. No browser viewport override was needed in V02.

- **D Island entry:** Island body and search icon open the anchored panel; input is focused. `photo`, ArrowDown, Enter selects Photoshop and reports simulated launch. Outside/dismissal behavior remains nonmodal; no application inspector is mounted.
- **D keyboard entry:** Ctrl+Shift+Space opens a separate native modal dialog. The input receives focus. With Island search already open, it transfers the current query, selected result and query text selection, rather than starting a second search. Transfer buttons work both ways.
- **Context:** Island → command retained `photo`, Photoshop and query selection `[0,5]`. A prior draft selection `[0,20,backward]` returned after the simulated action. The common A/B/D walkthrough restored `[0,23,backward]` and draft focus in all three.
- **Arabic/English:** `photo` → Photos/Photoshop and `فوتوشوب` → Photoshop were exercised. English input aligns as LTR; names use `bdi`, shortcuts are LTR groups, long text uses paragraph direction. No claim of exhaustive bidirectional/IME or screen-reader testing.
- **Clipboard in both presentations:** search, selection, pin/unpin, delete, undo and copy simulation were exercised. Pinning a command item persisted through deletion/undo. An Island deletion was undone after transferring to command, with content/selection/pin state intact. Island and command both produced simulated-copy feedback.
- **Empty states:** nonmatching query disables execute/preview/pin/delete; Enter does not execute or dismiss it. Deleting all **8** mock items shows the distinct full-history empty state. Undo restores the last item only; this one-level contract is intentional.
- **Optional preview:** launching apps shows no preview control or inspector. Shift+Enter or the preview button opens full text for clipboard items. Arrows change its content; the selected context row remains visible when transferring. Escape closes preview while preserving command search; a further Escape returns to the draft. Header X closes the entire panel.
- **Meaningful reading task:** the approved long note was selected, its Thursday 14:00 deadline read in the full-text view, and its copy simulated. These two new long notes are D-only data, so they do not establish an A/B performance comparison.
- **Keyboard reading:** the focusable full-text region accepted PageDown; its scrollTop moved to **62px** (the remaining content height). Escape from that region returned to the search input.
- **Final preview fit:** command preview measured approximately **652 × 596**, top **100**, bottom **696** in a 720px-high viewport. Outer content overflow was **0px**; the full-text region alone scrolls. Primary action stays visible.
- **Comparison:** all four A/B/C/D controls selected the correct independent prototype; returning to D retained its Arabic query. Restart cleared D while retaining the four frame instances. No edits were made to A/B/C to support the comparison.
- D browser error logs were empty at the final inspection.

Raw observed values: [browser-checks.json](evidence-v02/browser-checks.json). Early layout observations are retained there; entries labelled “Final” describe the delivered preview layout. An event-delegation issue found during development was corrected so action buttons cannot be interpreted as source switches; pin/delete/undo/transfer were subsequently verified through the UI.

## A/B/D evaluation boundaries

The shared walkthrough produced the same action count: Photoshop **4**, Arabic alias **3**, common clipboard retrieval **4**, dismissal from unexpanded search **1**. Query entry is counted as one action, not one per character. These counts describe paths, not speed or cognitive effort.

The common short `Design handoff` text fit without truncation in A/B/D at the tested viewport. A/B provide no dedicated preview, but could complete that short inspection inline. D optionally adds one action; this is not automatically better.

Measured dialog rectangles for `photo`: A **420 × 349**, B **602 × 446**, D Island **432 × 343**, D command **548 × 343**. D command's two-result rectangle is about 30% smaller in area than B's. That does not measure perceived interruption or system resource use. See [UX_COMPARISON_V02.md](UX_COMPARISON_V02.md) for assumptions, trade-offs and the recommendation to evaluate D against B.

## Deliverables and limitations

- [Screenshot gallery](evidence-v02/index.html): compact, command, clipboard in both entries, optional preview in both entries, search-empty, delete/undo, history-empty and comparison overview.
- All actions are mock/in-memory; no native calls, launching, clipboard read/write/monitoring, persistence, real global hotkeys, Notion connection, monitor discovery or actual fullscreen detection.
- Ctrl+Alt+V is bound in source but not sent by automation because this environment blocks native clipboard key combinations. The visible source switch and Alt+2 were tested. Manually exercise the binding while the prototype has focus.
- Monitor/fullscreen controls in D are conceptual policy simulations; V02 did not re-run real OS checks or the full environment-control flow. No production GUI was launched.
- Reduced-motion CSS is implemented but the preference was not changed in-browser. No formal accessibility audit, screen-reader validation, cross-browser matrix, user study, timing, memory/CPU/GPU profiling or native performance claims.
- Browser module files require HTTP. Reload resets data and draft state. Comparison iframes are retained for state continuity, not proposed as a production memory architecture.
- No dependency installation, commits, pushes, merges, releases or production integration. Existing parent project handoff files and all V01 documentation remain unchanged.
