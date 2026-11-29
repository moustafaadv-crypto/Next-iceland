# UX rationale and comparison

## Scope and evidence

The design brief, Bloom Next AGENTS.md/HANDOFF.md, the existing LauncherPanel/Launcher.css, App.css/theme tokens and original HTML/CSS/JS concept were inspected. Existing uncommitted work includes launcher files and is preserved. This lab has no Rust, Tauri APIs, real app launching, clipboard APIs, monitoring, cloud services or external dependencies.

Priorities: a short repeatable task, discoverable clipboard access, visible keyboard focus, limited interruption, reversible navigation, explicit handling of context. The mock desktop editor makes focus restoration inspectable rather than merely claimed.

## A — Island Native

**Hierarchy:** activity island → compact search/view switch → three relevant results → optional longer list. No persistent inspector. Search and clipboard stay top-anchored on one surface.

**Behavior:** explicit notch/button/shortcut invocation. Nonmodal: underlying work remains available. Escape collapses completely and restores prior caret; click outside dismisses without refocusing the editor over the clicked target. Each view remembers its search.

**Benefit:** recognizable Bloom identity and a compact first decision. **Cost:** constrained long text and results, an extra disclosure step, and top-edge pointer travel. Prototype opening uses short transform/opacity transitions; the notch and panel composition implies expansion without animating a large blur or running a continuous loop.

## B — Command First

**Hierarchy:** one centered palette, one search field, persistent apps/clipboard source rail, full result list and one primary action. No size-changing model or inspector.

**Behavior:** keyboard-first modal dialog. Arrows select; Enter simulates and returns to the editor. Switching sources keeps independent search/selection. One Escape dismisses. Native dialog contains focus; unrelated background actions are unavailable until dismissal.

**Benefit:** predictable target and low mode complexity. **Cost:** stronger interruption, less notch identity and no dedicated large-text inspection. The source rail occupies width but makes the clipboard a distinct destination instead of a mixed result type.

## C — Adaptive Hybrid

**Hierarchy:** quick island with three results → explicit workspace with complete list and selected-object inspector. Clipboard text is readable before committing the simulated copy; pinning is available in the inspector.

**Behavior:** nonmodal quick view, modal workspace. Ctrl+Enter expands/collapses. Input, selected result, caret/selection and view/filter state are retained. The first Escape goes back one UI level; a second returns to the document. This is deliberate and must be tested for surprise.

**Benefit:** preserves a small default while supporting complex clipboard reading. **Cost:** most states, focus transfers and keyboard learning. More workspace features would be a design cost, not free capacity.

## Comparison matrix

All ratings below are qualitative design hypotheses, not usability-study findings or benchmarks.

| Dimension | A: Island Native | B: Command First | C: Adaptive Hybrid |
|---|---|---|---|
| Speed | Fast for three results; disclosure adds an action | Direct full list and consistent search target | Fast quick choices; expansion adds an action |
| Clarity | Familiar to existing Bloom users; notch discovery needed | Clearest single palette/source model | Requires learning quick/workspace and two Escape levels |
| Scalability | Limited for long lists and text | Strong for lists; long text needs an added destination | Strongest object detail capacity; more state to maintain |
| Visual identity | Strongest continuity with the notch | Consistent visual language, weaker notch relationship | Retains notch entry and extends the language |
| Interaction complexity | Low–medium: disclosure within one surface | Lowest: one modal destination with two views | Highest: two surfaces, retained selection/caret, nested dismissal |
| Interruption | Small top-edge footprint, nonmodal | Larger temporary modal interruption | Small initially, modal when expanded |
| Resource implications | Small visible tree; not proven cheaper | Fewer transitions; not proven cheaper | Two layouts and inspector; avoid mounting both indefinitely |

## Recommendation and what could change it

**Evaluate B first as the task-efficiency baseline.** Compare with A for perceived calm and Bloom identity. Favor A only if top anchoring and extra disclosure do not materially slow repeat tasks. Favor C only if participants use the inspector and its value outweighs the additional transition/dismissal complexity. No prototype is selected for production by this recommendation.

Proposed study (not run here): 5–8 participants, counterbalanced A/B/C order, same mock catalog/history, shared tasks from the brief. Record completion, wrong opens, source confusion, time to selection, backtracking and Escape surprise. Ask participants to resume editing the original draft; inspect whether they understand the restored caret. Do not infer statistical performance claims from this small formative study.

## Accessibility and policy details

- Visible sage focus outlines, selected borders and icon/text cues so color is not the only indicator.
- Combobox with active descendant and listbox options; keyboard selection remains on the input. IME composition is respected. Native buttons and select/checkbox controls are used for actions/environment settings.
- Modal dialogs use native browser focus containment. Nonmodal islands permit intentional pointer dismissal. Reduced-motion setting suppresses appearance/dismissal animations.
- Multi-monitor: chosen active-display mock label changes; query/view/editor remain in page memory. In a real product the display must be captured at invocation and clamped to its work area; not implemented here.
- Fullscreen: passive island hidden, explicit invocation allowed, no automatic opening or notification. A real game/exclusive-fullscreen policy requires OS validation; no such claim is made here.
- All actions and catalogs are labelled mock/simulated. Clipboard action updates feedback only; it never calls navigator clipboard or reads a system history. Editor text remains in memory until reload.

## Deliberately out of scope

Production component selection, native hotkeys/focus restoration across applications, installed app enumeration, monitor detection, real clipboard transfer, persistent history, background services, accessibility certification, screen-reader validation on Windows, GPU/RAM/CPU measurements, production integration and releases.
