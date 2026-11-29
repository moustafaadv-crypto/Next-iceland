# Bloom Next — UX Concept Lab V02

Concept D — Contextual Hybrid. Design exploration only, 29 November 2026.

## Open

- [Interactive comparison](http://127.0.0.1:8773/index.html)
- [D standalone](http://127.0.0.1:8773/concept-d.html)
- [Screenshots](http://127.0.0.1:8773/evidence-v02/index.html)
- [A/B/D evaluation](UX_COMPARISON_V02.md)
- [Verification and limits](VALIDATION_V02.md)

If the local server is stopped, use the existing Python installation:

```powershell
python -m http.server 8773 --bind 127.0.0.1 --directory "E:\Mine\Work\Projects\Custom Island\bloom-next\ux-concept-lab"
```

Use HTTP; opening ES module HTML directly with file:// is unsupported. No installation or package manager is required.

## Try D

1. Type in the background draft and select text to test context restoration.
2. Click the Island, its search icon, or “بحث من الجزيرة”. The panel is attached to the Island and grows with result count up to a scrolling limit. No large application inspector appears.
3. Search `photo`, ArrowDown, Enter. Photoshop is selected and a simulated-launch message appears; the draft selection returns. `فوتوشوب` uses the same matching rules.
4. With the prototype focused, **Ctrl+Shift+Space** opens the independent command palette. If the Island panel is already open, the shortcut transfers its current view, query, selected result, caret, pin/filter/deletion state and optional preview. The header transfer button works in both directions. When the command palette is already open, the shortcut dismisses it.
5. **Alt+1 / Alt+2** selects apps / clipboard. Each source retains its own query and selection; switching source closes optional preview. The launcher shortcut reopens the last source, so returning to a clipboard task does not reset it. The Island search icon explicitly chooses apps.
6. In clipboard, search `ملخص`; try pin/unpin, delete, undo, and Enter or “نسخ تجريبي”. Pinning changes the in-memory item. Delete is reversible through “تراجع عن الحذف”; undo holds the **last** deletion, has no timeout, and survives entry/source switches and closing/reopening until the next deletion or reload.
7. “المثبت فقط” filters history. `zzzz-no-item` shows search-empty state. Delete all eight mock items with an empty query/all-items filter to see the separate history-empty state; undo restores the last one. Reload resets the mock history.
8. Press **Shift+Enter** or “معاينة” on a clipboard item. The full text appears only on request; the chosen row remains visible and the arrows can change the previewed item. **Escape** closes preview first, then closes search. The header X always closes the entire panel. Apps have no preview toggle.
9. Use “جرّب مهمة تحتاج معاينة”, or search `تسليم` in the clipboard. Read the draft and approved versions, confirm the approved Thursday 14:00 deadline, then simulate copying the approved version. This additional long-text dataset exists only in D and is not a timed A/B comparison.

**Ctrl+Alt+V** is also bound to simulated clipboard entry. Browser automation blocks this key combination; Alt+2 and the visible controls were exercised instead. All shortcuts are local to the focused page/iframe, not global Windows hotkeys. Click inside the comparison iframe first.

## Interaction contract

One session owns both presentations. The same result list, selected item, query memory and mock clipboard mutations feed one dialog. Transferring changes presentation and modality; it does not create a second launcher. Apps and the six original clipboard items/matching function are imported from the unchanged V01 model. D adds two long mock notes to demonstrate a useful preview decision.

- Island: compact anchored nonmodal dialog; outside pointer click dismisses without taking focus from the clicked target.
- Command: independent modal dialog; native browser focus containment. Immediate input focus, full keyboard navigation and content-aware height.
- Preview: explicit clipboard-only disclosure, with a selected context row and bounded full-text reading area. It survives presentation transfer, follows clipboard selection and disappears on source change or empty results.
- Escape: one action back to the prior draft unless preview is open. No forced “return to Island” layer. Header transfer is explicit; closing is independent of the entry point.
- Typography: Segoe UI/Tahoma, larger result labels and secondary text, isolated English app names, auto-direction query/text paragraphs, left-to-right shortcut groups. Arrow navigation is displayed as two keys, not as a chord.
- Motion: brief 140ms appearance / 110ms dismissal; no idle animation or polling. Reduced-motion CSS removes both.

## Scope and preservation

A/B/C HTML, their shared model, CSS, JS, tests, V01 evidence and documentation are unchanged. Only the authorized comparison HTML/CSS/JS are updated; all D source/tests, V02 docs and evidence are new files in this lab. No Bloom Custom or production application files were edited. No native APIs, real launch, actual clipboard access, monitoring, persistence, dependencies, commits, merges or releases.

Visited comparison iframes stay in page memory to preserve their state. This convenience is not a production process/window architecture and does not establish a RAM budget. A real implementation would still require lifecycle profiling.

## Checks

```powershell
node --test model.test.mjs contextual-model.test.mjs
node --check assets/contextual.js
node --check assets/comparison.js
```

Supporting files: `contextual-model.mjs`, `assets/contextual.js`, `assets/contextual.css`, `contextual-model.test.mjs`. No production build is necessary because no application code changed. Durable work-state information for this isolated exploration is in this file and the V02 validation report; parent handoff files remain unchanged.
