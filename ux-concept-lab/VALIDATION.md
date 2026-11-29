# Validation — UX Concept Lab V01

Checked 29 November 2026. Design-only browser work; no production/native validation is implied.

## Completed checks

- `node --test model.test.mjs`: **17 passed, 0 failed**. Covers Arabic/English normalization, independent app/clipboard query and caret state, safe empty navigation, pinned filtering, A disclosure, B dismissal, C transitions and deep-result visibility.
- `node --check assets/prototype.js` and `node --check assets/comparison.js`: passed.
- Local HTML asset/link targets: passed.
- Desktop browser review: individual prototypes at **1280 × 720**; comparison at a desktop viewport. No external packages were installed. A browser viewport override used for desktop checking was reset.
- **A/B/C**: `photo` → ArrowDown → Photoshop → Enter produces explicit simulated-launch feedback. `فوتوشوب` finds Photoshop. Nonmatching input shows an empty state and disables the action. Clipboard search `ملخص` → Enter produces simulated-copy feedback. All return focus to the background editor after dismissal/action.
- **A**: initial three results → explicit disclosure → ten app results. Outside click dismisses without stealing editor focus. The editor's selection **[0,17,backward]** was restored exactly after invocation/action. Arabic search and Escape were also exercised.
- **B**: independent modal palette and source rail; Alt+2 opens clipboard view. Tab from input remains within the dialog. One Escape restores the editor. A caret at offset **9** survived the simulated action.
- **C**: quick → Ctrl+Enter workspace → Escape quick retained `photo`, the Photoshop selection and query selection **[0,5]**. Editor selection **[0,18]** was restored after the action. A deep selection (Terminal) remains visible when collapsing. Two Escape levels return to the editor. Clipboard detail and copy were exercised.
- **Environment policy in C**: select mock display 02; enable simulated fullscreen; passive island disappears; explicit invocation opens Bloom. Full dismissal returns focus to the simulated fullscreen context, with display 02 retained. This is shared browser UI behavior, not a Windows monitor/fullscreen test.
- **Comparison**: A → B → C → A retains A's Arabic query. Each direction has its own iframe and independently authored interaction model; the shared engine supplies consistent mock data and focus handling.
- Corrected an RTL native-dialog positioning conflict discovered during visual testing (`right:auto; bottom:auto`). Final screenshots show the corrected centering.
- Standalone A/B/C browser error logs were empty. An early comparison session logged an unattributed `MutationObserver.observe` exception; the lab source contains no MutationObserver code. Origin was not established; see the live comparison if it recurs.

Machine-readable observed values: [browser-checks.json](evidence/browser-checks.json). These are browser observations, not a timed usability study. The initial A role count also included two monitor options; the later results-scoped count confirms exactly ten app rows.

## Preservation

SHA-256 recheck: **315 existing files checked, 0 changed, 0 missing**, including the original four HTML/CSS/JS/catalog prototype files. Existing Git status entries are identical to the saved snapshot. All authored files are under `ux-concept-lab/`; the initial Git snapshot already included the newly created lab/evidence directory. No source files, manifests, lockfiles, parent AGENTS/HANDOFF files, stable Bloom Custom files, outputs or history were edited.

Evidence: [before hashes](evidence/preservation-before.json), [after report](evidence/preservation-after.json), [initial Git status](evidence/git-status-before.txt).

## Screenshots

[Open the screenshot gallery](evidence/index.html). Nine JPEG screenshots cover A keyboard selection, clipboard and empty state; B keyboard selection and clipboard; C quick/workspace/detail; and the comparison overview. The three standalone search/workspace screenshots are also included in the delivery message.

## Limits / manual checks

- **Ctrl+Alt+V** cannot be sent by this browser automation environment because it blocks native clipboard key combinations. The equivalent clipboard button and Alt+2 route were tested. The binding is present in the prototype; manually exercise it while the page has focus.
- Shortcuts work only inside the focused prototype/iframe. No global Windows shortcut, launching, clipboard read/write, monitoring, persistence, actual monitor positioning, exclusive fullscreen behavior or Notion connection exists.
- No RAM/CPU/GPU benchmark was run. The prototypes use local mock data, static CSS, short entry/exit motion, no background polling and no external UI/font library. This does not predict native-app memory consumption. Visited comparison iframes remain in memory to preserve their state.
- No user study, screen-reader verification, formal accessibility certification or cross-browser compatibility matrix was run. Visual focus, semantic controls and reduced-motion CSS are implemented; reduced-motion preference switching was not exercised in the browser.
- Use a local HTTP server as described in README; opening the module HTML directly via file:// is unsupported. Reloading resets all simulated data and draft content.
- No commit, push, merge, release, installer, production selection or integration occurred.
