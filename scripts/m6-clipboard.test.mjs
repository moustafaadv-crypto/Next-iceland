import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
const read = (p) => readFileSync(new URL("../" + p, import.meta.url), "utf8");
test("Clipboard shares the lazy incognito command window with metadata-only event permissions", () => {
	const config = JSON.parse(read("src-tauri/tauri.conf.json"));
	const panel = config.app.windows.filter((w) => w.label === "launcher");
	assert.equal(panel.length, 1);
	for (const key of ["create", "visible", "focus", "dragDropEnabled"])
		assert.equal(panel[0][key], false);
	assert.equal(panel[0].incognito, true);
	assert.equal(panel[0].url, "launcher.html");
	const cap = JSON.parse(read("src-tauri/capabilities/launcher.json"));
	assert.deepEqual(cap.windows, ["launcher"]);
	assert.deepEqual(cap.permissions, ["core:event:allow-listen", "core:event:allow-unlisten"]);
	const defaults = JSON.parse(read("src-tauri/capabilities/default.json"));
	assert.ok(!defaults.windows.includes("launcher"));
	assert.match(
		read("launcher.html"),
		/connect-src ipc: http:\/\/ipc.localhost https:\/\/ipc.localhost/
	);
});
test("listener is event-driven, bounded busy retries, and real adapter excluded from tests", () => {
	const native = read("src-tauri/src/clipboard_native.rs");
	assert.match(native, /#\[cfg\(not\(test\)\)\]\s*mod native/);
	for (const token of [
		"AddClipboardFormatListener",
		"WM_CLIPBOARDUPDATE",
		"GetMessageW",
		"RemoveClipboardFormatListener",
		"GlobalSize",
		"CF_UNICODETEXT"
	]) {
		if (token === "CF_UNICODETEXT") assert.match(native, /IsClipboardFormatAvailable\(13\)/);
		else assert.ok(native.includes(token));
	}
	assert.match(native, /retries\s*<\s*3/);
	assert.match(native, /Never ingest the pre-enable clipboard/);
	assert.doesNotMatch(
		native,
		/RegisterHotKey|ShellExecute|std::fs|println!|eprintln!|diagnostics::/
	);
});
test("history has no disk/network/log or broad content broadcast; lifecycle and caller gate retained", () => {
	for (const path of [
		"src-tauri/src/clipboard.rs",
		"src/clipboard-shell/model.ts",
		"src/clipboard-shell/main.tsx"
	]) {
		assert.doesNotMatch(
			read(path),
			/localStorage|sessionStorage|indexedDB|std::fs|fetch\(|reqwest|console\.|println!|eprintln!|diagnostics::/
		);
	}
	const service = read("src-tauri/src/clipboard_service.rs");
	assert.match(service, /emit_to\(\s*"launcher",\s*"clipboard-changed",\s*status.clone\(\)\s*\)/);
	assert.match(service, /crate::launcher_ipc::handle\(invoke,\s*handler\)/);
	assert.match(read("src-tauri/src/main.rs"), /clipboard_service::ShutdownGuard/);
	assert.match(read("src-tauri/src/main.rs"), /clipboard_service::shutdown\(\)/);
	const state = read("src-tauri/src/state.rs")
		.split("pub fn close_single_instance_handles() {")[1]
		.split("\n}")[0];
	assert.ok(
		state.indexOf("clipboard_service::shutdown()") < state.indexOf("runtime_identity::release()")
	);
	const worker = service.slice(
		service.indexOf("fn capture_once("),
		service.indexOf("pub fn listener_ended")
	);
	assert.ok(
		worker.indexOf("!h.accepts_capture(epoch)") < worker.indexOf("clipboard_native::read_text()")
	);
	assert.match(worker, /drop\(h\);[\s\S]*clipboard_native::read_text\(\)/);
	assert.match(worker, /h.update\(sequence, \|\| text.unwrap\(\)\)/);
	assert.match(service, /SETTINGS_FILE_LOCK/);
	assert.match(service, /clipboard_preferences::patch/);
	assert.doesNotMatch(
		service,
		/JSON.stringify|serde_json::to_(?:string|vec)\([^)]*(?:history|snapshot|items)/
	);
});
test("Clipboard starts only an opt-in listener, no startup renderer or global shortcut", () => {
	const main = read("src-tauri/src/main.rs");
	assert.doesNotMatch(main, /clipboard_(?:service|native)::(?:create|start|clipboard_open)\s*\(/);
	const service = read("src-tauri/src/clipboard_service.rs");
	assert.doesNotMatch(
		service,
		/RegisterHotKey|set_taskbar_visibility|SHAppBarMessage|BloomSingleInstance/
	);
	const launcher = JSON.parse(read("src-tauri/tauri.conf.json")).app.windows.find(
		(w) => w.label === "launcher"
	);
	assert.equal(launcher.create, false);
	assert.equal(launcher.focus, false);
	assert.equal(launcher.url, "launcher.html");
});
test("UI has explicit privacy toggle, confirmation, undo, preview and IME-safe keyboard handling", () => {
	const ui = read("src/clipboard-shell/main.tsx");
	for (const token of [
		'role="alertdialog"',
		"event.nativeEvent.isComposing",
		"event.repeat",
		"ArrowDown",
		"ArrowUp",
		"Escape",
		"Enter",
		"aria-activedescendant",
		'"clearAndStop"',
		'kind: "undo"'
	])
		assert.ok(ui.includes(token));
	const settings = read("src/settings/ClipboardSettings.tsx");
	assert.match(settings, /checked=\{status\?\.enabled \?\? false\}/);
	const settingsText = settings.replace(/\s+/g, " ");
	assert.match(settingsText, /Sensitive content is not detected automatically/);
	assert.match(settingsText, /lasts only for this session/);
	assert.match(settingsText, /does not clear the current Windows clipboard/);
	assert.match(settingsText, /never history or pinned items/);
});

test("M6.1 persisted preference is boolean-only and never enables a new user", () => {
	const prefs = read("src-tauri/src/clipboard_preferences.rs");
	assert.match(prefs, /remember && settings.get\(ENABLED_KEY\)/);
	assert.match(prefs, /Some\("true"\)/);
	assert.doesNotMatch(
		prefs,
		/clipboard_native|text:|items:|History|Snapshot|reqwest|diagnostics::/
	);
	const service = read("src-tauri/src/clipboard_service.rs");
	assert.match(service, /CONFIGURED.swap\(true/);
	assert.match(service, /Action::ClearAndStop/);
	assert.match(service, /h.clear\(confirmed, revision, false\)/);
	assert.match(service, /crate::launcher_window::authorize_read\(window, generation\)/);
	assert.doesNotMatch(service, /always_on_top/);
	const native = read("src-tauri/src/launcher_native.rs");
	const blur = native.slice(
		native.indexOf("WindowEvent::Focused(false)"),
		native.indexOf("WindowEvent::CloseRequested")
	);
	assert.match(blur, /clipboard_paste::invalidate\(\)/);
	assert.match(blur, /if !crate::launcher_window::clipboard_active\(\)/);
	assert.match(blur, /Event::Blur\(generation\)/);
	assert.doesNotMatch(blur, /(?:destroy|hide|disable|clear)\s*\(/);
});
