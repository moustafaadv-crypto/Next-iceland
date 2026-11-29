# Bloom Next — Concept D V03

Original Notch preserved + independent Launcher/Clipboard. Browser exploration only, 29 November 2026.

- [D V03 interactive](http://127.0.0.1:8773/concept-d-v03.html)
- [Comparison](http://127.0.0.1:8773/index.html)
- [Product interaction contract](PRODUCT_BEHAVIOR_V03.md)
- [Original source provenance and fidelity limits](NOTCH_FIDELITY_V03.md)
- [B / D V02 / V03 evaluation](UX_COMPARISON_V03.md)
- [Validation and screenshots](VALIDATION_V03.md)

If the local server is stopped:

```powershell
python -m http.server 8773 --bind 127.0.0.1 --directory "E:\Mine\Work\Projects\Custom Island\bloom-next\ux-concept-lab"
```

Use HTTP, not file://. Generated browser reference assets are included. No installation, native build or startup is needed.

## Try it

1. Let the original startup animation settle. Click the original Notch: Calendar/timer appear. Use its existing arrows for original controls/devices. The sample configuration enables the existing Devices panel. No Launcher control exists inside the Notch.
2. Type/select text in the desktop draft. Press **Ctrl+Shift+Space**: independent palette, immediate search focus. `photo` → ↓ → Enter selects Photoshop and simulates opening. Try `فوتوشوب` too. Escape returns to the eligible prior context.
3. **Alt+2** chooses Clipboard, **Alt+1** Apps. Search `ملخص`; pin/unpin, filter, delete, undo and simulate copying. Undo restores the last deletion only, without a timeout. Clear the query and delete all eight mock items for the distinct empty-history state. Reload resets mock data.
4. Search `تسليم`; use **Shift+Enter** or “معاينة” to read the long note, arrows to choose the approved version, and Enter to simulate copying. The text region accepts keyboard scrolling. Escape closes preview first, then the palette; header X closes all.
5. In the original Calendar, use **5m** to start the existing timer. Use the external “ميديا تجريبية” test button to feed a mock media session. Open/search/use Clipboard/close: the timer keeps running and media activity remains. Timer reset/pause and media controls still use original handlers, with mocked system calls.
6. The separate “اختصارات واختبارات إضافية” test disclosure configures page-only shortcuts, simulates a registration conflict, or simulates app opening failure/retry. It is outside the Notch. The previous binding stays active when an update is rejected.

Shortcut invocation from the original reference frame is forwarded to the palette; dismissal restores a still-valid original control. If an original edit/collapse flow removes that element, the frame is the fallback context. Exact native focus behavior remains unverified.

Optional Clipboard shortcut Ctrl+Alt+V is not enabled by default. Browser automation blocks that key combination; use Alt+2 or the visible tab to test Clipboard. These are page simulations, not registered Windows hotkeys.

## What is original and what is simulated

The Notch is the real stable React component tree and CSS bundled read-only, not the simplified Island from prior concepts. The original source and native applications remain untouched. Browser fixtures replace settings/device/media/network/native API boundaries, not original click/hover handlers. Local font fallback and browser compositor/hit-region differences mean pixel-perfect/native behavior parity is not claimed.

The palette is new lab-only UI/state and does not recreate or reset the Notch frame. A/B/C/D V02 and their shared source/assets/docs/evidence remain frozen. Only the comparison HTML/CSS/JS are updated. V03-specific files live in this lab: `concept-d-v03.html`, `notch-reference-v03.html`, `v03-model.mjs`, `assets/v03/`, `v03-reference/`, V03 docs and `evidence-v03/`.

Comparison “restart” and browser reload reset the **whole experimental page** deliberately, including the fixture timer. This is a test reset, not Launcher close behavior. Switching comparison cards retains visited frames. No production window/process architecture or native RAM budget is implied by the iframe approach.

## Local verification

```powershell
node --test model.test.mjs contextual-model.test.mjs v03-model.test.mjs
node --check assets/v03/independent.js
node --check assets/comparison.js
```

Rebuilding the read-only browser reference, if needed: `node v03-reference/build.mjs`. It uses already-installed dependencies, writes only lab assets/provenance, and never launches Tauri or creates an installer. See the validation report for actual completed checks and protected-file hashes.
