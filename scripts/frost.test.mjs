import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
const read = (p) => fs.readFileSync(p, "utf8");
test("image capture stays consent gated, bounded and event-driven", () => {
	const native = read("src-tauri/src/clipboard_native.rs"),
		service = read("src-tauri/src/clipboard_service.rs"),
		model = read("src-tauri/src/clipboard.rs");
	assert.match(service, /h.enabled && h.image_capture/);
	assert.match(service, /CAPTURE_QUEUE/);
	assert.match(service, /spawn_blocking/);
	assert.match(service, /accepts_capture\(epoch\)/);
	assert.match(native, /GlobalSize/);
	assert.match(read("src-tauri/src/clipboard_bitmap.rs"), /reader\s*\.decode\(\)/);
	assert.match(read("src-tauri/src/clipboard_bitmap.rs"), /clipboard bitmap format/);
	assert.match(model, /96 \* 1024 \* 1024/);
	assert.match(read("src-tauri/src/clipboard_image.rs"), /32 \* 1024 \* 1024/);
	assert.doesNotMatch(model, /std::fs|reqwest|println!|eprintln!/);
});
test("paste defaults safe and opt-in keyboard transport preserves native target gates", () => {
	const source = read("src-tauri/src/clipboard_paste.rs");
	for (const s of [
		"WM_PASTE",
		"SendMessageTimeoutW",
		"DWMWA_CLOAKED",
		"target.pid",
		"GetGUIThreadInfo",
		"richedit",
		"IsWindowEnabled"
	])
		assert.ok(source.includes(s), s);
	assert.doesNotMatch(source, /AttachThreadInput|SwitchDesktop|SetThreadDesktop|keybd_event/);
	assert.match(source, /static EXTENDED: AtomicBool = AtomicBool::new\(false\)/);
	assert.match(source, /GetAsyncKeyState/);
	assert.match(source, /TokenIntegrityLevel/);
	assert.match(source, /OpenInputDesktop/);
	assert.match(source, /PasteOutcome::Uncertain/);
	assert.match(source, /#\[cfg\(test\)\]/);
});
test("hotkey reuses the existing owner and cannot enable or overwrite Launcher preferences", () => {
	const hotkey = read("src-tauri/src/clipboard_hotkey.rs"),
		worker = read("src-tauri/src/hotkey_service.rs");
	assert.match(hotkey, /enabled: false/);
	assert.match(hotkey, /bloom-clipboard-hotkey-enabled/);
	assert.doesNotMatch(
		hotkey,
		/bloom-launcher-enabled|bloom-launcher-shortcut|thread::spawn|SetWindowsHookEx/
	);
	assert.match(worker, /Action::Clipboard/);
	assert.match(worker, /clipboard_hotkey::shutdown/);
});
test("every surface follows the chosen opacity, with a solid accessibility fallback", () => {
	const css = read("src/design-system/frost.css");
	for (const s of [
		"prefers-reduced-transparency",
		"forced-colors",
		"prefers-reduced-motion"
	])
		assert.ok(css.includes(s), s);
	// Every window has the same blur, in its surfaces' own outline (approved
	// 2027-01-02). Acrylic capped a window's corners at 8px and is gone.
	for (const entry of [
		"src/main.tsx",
		"src/dock-main.tsx",
		"src/Overlay.tsx",
		"src/Settings.tsx",
		"src/command-shell/entry.tsx"
	])
		assert.match(read(entry), /^startGlass\(\);$/m, entry);
	for (const panel of [".settings-container", ".command-shell"])
		assert.ok(read("src/glass.ts").includes(`"${panel}"`), panel);
	assert.match(read("src-tauri/src/launcher_ipc.rs"), /"set_glass"/);
	assert.doesNotMatch(read("src-tauri/src/glass.rs"), /SYSTEMBACKDROP|WINDOW_CORNER/);
	assert.doesNotMatch(css + read("src/theme.ts") + read("src/Dock.css"), /native-frost|frost_material/);
	assert.doesNotMatch(read("src-tauri/Cargo.toml"), /window-vibrancy/);
	assert.match(css, /--frost-surface: var\(--bloom-bg-expanded/);
	const html = read("clipboard.html");
	assert.match(html, /lang="en" dir="ltr"/);
	assert.match(html, /img-src data:/);
	assert.doesNotMatch(html, /img-src https?:/);
});
