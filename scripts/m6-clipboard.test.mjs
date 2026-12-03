import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
const read = (p) => readFileSync(new URL("../" + p, import.meta.url), "utf8");
test("Clipboard is lazy, private/incognito and has only metadata event permissions", () => {
	const config = JSON.parse(read("src-tauri/tauri.conf.json"));
	const panel = config.app.windows.filter((w) => w.label === "clipboard");
	assert.equal(panel.length, 1);
	for (const key of ["create", "visible", "focus", "dragDropEnabled"])
		assert.equal(panel[0][key], false);
	assert.equal(panel[0].incognito, true);
	assert.equal(panel[0].url, "clipboard.html");
	const cap = JSON.parse(read("src-tauri/capabilities/clipboard.json"));
	assert.deepEqual(cap.windows, ["clipboard"]);
	assert.deepEqual(cap.permissions, ["core:event:allow-listen", "core:event:allow-unlisten"]);
	const defaults = JSON.parse(read("src-tauri/capabilities/default.json"));
	assert.ok(!defaults.windows.includes("clipboard"));
	assert.match(
		read("clipboard.html"),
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
		"src-tauri/src/clipboard_service.rs",
		"src/clipboard-shell/model.ts",
		"src/clipboard-shell/main.tsx"
	]) {
		assert.doesNotMatch(
			read(path),
			/localStorage|sessionStorage|indexedDB|std::fs|fetch\(|reqwest|console\.|println!|eprintln!|diagnostics::/
		);
	}
	const service = read("src-tauri/src/clipboard_service.rs");
	assert.match(service, /emit_to\(\s*"clipboard",\s*"clipboard-changed",\s*status.clone\(\)\s*\)/);
	assert.match(service, /crate::launcher_ipc::handle\(invoke,\s*handler\)/);
	assert.match(read("src-tauri/src/main.rs"), /clipboard_service::ShutdownGuard/);
	assert.match(read("src-tauri/src/main.rs"), /clipboard_service::shutdown\(\)/);
	const state = read("src-tauri/src/state.rs")
		.split("pub fn close_single_instance_handles() {")[1]
		.split("\n}")[0];
	assert.ok(
		state.indexOf("clipboard_service::shutdown()") < state.indexOf("runtime_identity::release()")
	);
	assert.doesNotMatch(service, /clipboard_native::read_text\(\)/);
});
test("Clipboard does not register a shortcut, start a renderer or share Launcher state at startup", () => {
	const main = read("src-tauri/src/main.rs");
	assert.doesNotMatch(
		main,
		/clipboard_(?:service|native)::(?:initialize|create|start|clipboard_open)\s*\(/
	);
	const service = read("src-tauri/src/clipboard_service.rs");
	assert.doesNotMatch(
		service,
		/RegisterHotKey|launcher_window::|set_taskbar_visibility|SHAppBarMessage|BloomSingleInstance/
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
		'kind: "clear"',
		'kind: "undo"'
	])
		assert.ok(ui.includes(token));
	const settings = read("src/settings/ClipboardSettings.tsx");
	assert.match(settings, /checked=\{status\?\.enabled \?\? false\}/);
	assert.match(settings, /لا يوجد كشف تلقائي/);
	assert.match(settings, /لهذه الجلسة/);
});
