# B / D V02 / D V03 — product evaluation

29 November 2026. Qualitative product evaluation plus browser observations; no usability study, time benchmark, memory or CPU measurement.

## Observed and specified paths

| Dimension | B — Command First | D V02 — Contextual Hybrid | D V03 — Original Notch + independent Launcher |
|---|---|---|---|
| Keyboard efficiency | Shortcut → `photo` → ↓ → Enter: 4 actions | Same 4 in command mode | Same 4; no new required transition |
| Interaction complexity | One modal place, two sources | Island/command placements, modality change, source memory, optional preview | One nonmodal palette, two sources, optional reading level; original Notch is separate |
| Visual interruption | Fixed 602 × 446 two-result rectangle in V02 walkthrough | Content-aware command: 548 × 343; compact Island also available | Content-aware independent palette; avoids making the original Notch inert; live coexisting states shown |
| Original Notch preservation | Simplified lab backdrop, no actual-source reference | Simplified Island contains search controls; not an approved original Notch | Actual original components/CSS with mocked services; protected source files unchanged; native visual/behavior parity not certified |
| Search clarity | Direct keyboard-first search | Entry affects location; shortcut reopens last source | Launcher shortcut explicitly selects Apps; Clipboard has separate query memory |
| Clipboard usability | Search and simulated copy | Pin/filter/delete/undo/optional preview | Same useful actions inside palette only; no new original Notch controls |
| Product scalability | Simple base, Clipboard actions could be added | More places/rules to maintain | Extend the palette while preserving the original Notch's contract |
| Implementation complexity* | Lowest initial interaction model | Higher: two presentations and transfers | Lower UX complexity than D V02, but Clipboard, focus, hotkeys and coexistence still require native work |

An action is one chord, full query entry, arrow, Enter or click, not one character. These paths are not measured human speed. The prior B/D V02 shared-task walkthrough and V03's same path use the same mock matching/catalog. No evidence shows V03 is faster on the basic app launch.

*Implementation estimates are inferences from state/interaction responsibilities, not estimates validated by native coding or performance profiling. The reference iframe is a testing tool and must not be counted as a required production architecture.

## What V03 actually adds

- A product boundary that keeps existing users' Notch interaction intact. Search is additional; no new Island search affordance or change to click behavior.
- D's useful Clipboard tools without D V02's two entry-dependent placements. Long-text reading remains optional and absent from app launching.
- Demonstrated original-component coexistence: timer continuity, media/visualizer continuity, access to existing panels, and eligible focus restoration.
- Explicit simulated shortcut configuration/conflict handling and simulated launch error/retry, with native requirements kept separate.

Those are meaningful extensions to **B's feature set and integration contract**, not proof that a “hybrid” interaction is better. B plus the same Clipboard features and preservation contract would effectively be this simpler direction.

## Recommendation

**Evaluate the V03 contract as a simple independent Command Palette with Clipboard capabilities, preserving the original Notch. Do not carry forward D V02's Island search entry.** Retain B as the simplicity baseline. Avoid adding extra presentation modes merely to differentiate the product.

V03's meaningful value is the protected coexistence contract and contextual Clipboard tools. It has no demonstrated keyboard-step advantage over a simpler palette. If pin/delete/preview do not help real tasks, ship fewer features in a future implementation; the Notch protection still holds. No production implementation or selection is performed here.

## Remaining uncertainties

- Whether nonmodal access reduces interruption or makes focus/Tab behavior less predictable than B's modal palette.
- Whether retained queries are useful for repeat tasks; whether deterministic Apps activation is preferable to D V02's last-source reopening.
- Discovery of preview and one-level undo, and whether users understand Escape-with-preview versus close-all X.
- Source fidelity on Windows: fonts, blur, click-through, activation rules, global hotkey conflicts, DPI and multiple monitors, fullscreen/exclusive games and existing shell ownership.
- Whether the palette should reuse an existing window or another lifecycle in the future; no choice is made here. Measure lifecycle/idle CPU/RAM before claiming resource savings.
- Full panel-memory/hover/gesture/device/settings parity requires broader original-app tests. Browser component reuse does not replace them.

A useful next study would compare B and V03 with identical Clipboard capabilities/data, counterbalanced tasks and the same original Notch backdrop; include wrong opens, focus loss, Escape surprise, time and perceived interruption. This isolates the integration and modality decisions. Do not treat the extra features in V03 as a fair causal comparison against B's smaller existing feature set.
