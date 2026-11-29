# A / B / D — UX evaluation V02

## What was observed

Browser walkthroughs used the same original app catalog, matching function and six common clipboard items. Each scenario starts with search closed, app source selected, and the prototype focused; previous-history reset is not counted. A chord, one complete query entry, an arrow, Enter, or a click counts as one **action**. This is a reproducible interaction count, not user timing, effort scoring, a benchmark or a claim of statistically faster completion.

| Scenario | A — Island Native | B — Command First | D — Contextual Hybrid |
|---|---|---|---|
| Photoshop | 4: shortcut → `photo` → ↓ → Enter | Same 4 | Same 4 from keyboard; Island search click substitutes for shortcut |
| Arabic alias | 3: open → `فوتوشوب` → Enter | Same 3 | Same 3; original matching reused |
| Retrieve common clipboard item | 4: open → Alt+2 → `ملخص` → Enter | Same 4 | Same 4; pin/delete/preview not required |
| Dismiss and resume draft | Escape once | Escape once | Escape once, unless optional preview is open; then preview closes first |
| Inspect `Design handoff`, then copy | Existing inline text, no dedicated preview control | Existing inline text, no dedicated preview control | Same inline text; optional full-text view adds one Shift+Enter |

The short common `Design handoff` text was **not clipped** at the tested desktop width in any of the three. A/B can complete that inspection without a separate preview. D's preview therefore adds no demonstrated benefit for that particular short item. It stays off by default.

Context restoration was observed in all three: draft selection `[0,23,backward]` and draft focus returned after Escape/action. D also preserved query `photo`, query selection `[0,5]`, and Photoshop selection while moving Island → command. D actions and deletion/pin state were shared between entries, including undoing an Island deletion from command.

### Useful preview task, tested separately

In D, search `تسليم`: inspect a draft and an approved long note; read the approved **Thursday, 14:00** deadline before simulating its copy. Shift+Enter reveals the full note, arrows change the chosen version, and Enter copies the selected mock item. The compact row alone does not expose the complete deadline and instructions.

This is a meaningful optional-reading task, but the two long notes are **new D data**. They were not injected into A/B because preserving those concepts exactly was a constraint. A/B have no full-text preview UI; no fair relative time or success claim for this extended task is possible without a later controlled study using a common long-text dataset. An added feature is not evidence of a usability win.

## Layout evidence

At the same **1280 × 720** standalone browser viewport, `photo` with Photoshop selected:

| Layout | Width × height (CSS px, rounded) | Modality |
|---|---|---|
| A | 420 × 349 | Nonmodal, attached to Island |
| B | 602 × 446 | Independent modal palette |
| D Island | 432 × 343 | Nonmodal, attached to Island |
| D command | 548 × 343 | Independent modal palette |

D's command bounding rectangle is approximately **30% smaller in area than B's in this two-result state**. This is a visible rectangle measurement, not reduced perceptual interruption, CPU, GPU or RAM. D Island has approximately the same area as A, not an established footprint advantage. One-result and longer-result states change D height within bounded scroll regions. Optional preview expands only the requested clipboard task; its content remains scrollable.

## Design assessment — hypotheses to test

| Dimension | A | B | D |
|---|---|---|---|
| Visual interruption | Small top-edge surface, though pointer travel may be longer | More central occlusion; consistent target | Small Island for pointer entry and smaller command rectangle for keyboard tasks; perceived calm untested |
| Clarity | Strong Island identity; disclose longer results | Simplest place/mode model | Entry explains placement, query remains shared; two placements may surprise people |
| Complexity | One surface plus result disclosure | Lowest state complexity | Higher than B: two modalities, source memory, optional reading, mutations and undo |
| Context handling | Return to editor | Return to editor | Same return behavior; transfer preserves state; preview adds a dismissal level only when requested |
| Growth | Constrained details | Strong list foundation; preview absent | Can support long text without a permanent inspector; avoid adding routine app metadata panels |

Pin, delete and undo are D scope additions. They are not used to penalize the unchanged A/B prototypes or infer comparative task efficiency. The browser implementation has one session/renderer for D and no duplicated entry-specific clipboard stores.

## Recommended product direction

**Take D into the next usability evaluation, with B as the simplicity baseline.** It provides a coherent candidate for Bloom's Island identity plus fast keyboard entry, while preserving the same core action count and making reading optional. Keep A as the pointer/identity reference. This is a recommendation for a product direction to evaluate, not an instruction to integrate D or select it for production.

Trade-offs remain explicit: two entry placements and modalities need learning; source memory may reopen clipboard when someone expects apps; content-aware height can move visual targets; preview adds an Escape level; a single selected-row viewport while reading may reduce awareness of neighboring results. One-level undo must be discoverable after repeated deletion. B remains the better fallback if these costs outweigh D's flexibility.

### Remaining uncertainties

- Do users predict the entry-dependent position and understand that both entries share one query?
- Is reopening the last source helpful, or should the launcher shortcut always choose apps? D currently favors task continuity; the Island search icon explicitly chooses apps.
- Do people discover preview only when needed and correctly distinguish close-all X from Escape-in-preview?
- Does changing height disrupt pointer targeting or improve perceived compactness?
- Is full text better below the selected row, or should a later design offer a reading layout for much longer notes?
- What background/foreground behavior works in real multi-monitor/fullscreen applications? Current controls only illustrate a policy.
- Actual native window lifecycle, memory and CPU costs are unknown. Browser rectangle area and vanilla JS do not establish resource efficiency.

Proposed next research, not performed: counterbalanced A/B/D walkthroughs with users; common short and long datasets supplied through a separate test harness without rewriting frozen concepts; record errors, unexpected dismissals, time, source confusion, preview use and successful return to editing. Do not select production architecture from these mock browser results alone.
