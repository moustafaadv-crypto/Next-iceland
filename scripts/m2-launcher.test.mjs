import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");

test("Launcher has a lazy hidden nonactivating template and a dedicated Vite entry", () => {
	const config = JSON.parse(read("src-tauri/tauri.conf.json"));
	const launcher = config.app.windows.filter((window) => window.label === "launcher");
	assert.equal(launcher.length, 1);
	for (const key of ["create", "visible", "focus", "focusable", "dragDropEnabled"])
		assert.equal(launcher[0][key], false);
	assert.equal(launcher[0].skipTaskbar, true);
	assert.equal(launcher[0].url, "launcher.html");
	assert.match(read("vite.config.ts"), /launcher:\s*"launcher.html"/);
	assert.match(read("launcher.html"), /src\/launcher-shell\/main.tsx/);
});

test("Launcher capabilities grant only its event subscriptions, not native window controls or clipboard", () => {
	const capability = JSON.parse(read("src-tauri/capabilities/launcher.json"));
	assert.deepEqual(capability.windows, ["launcher"]);
	assert.deepEqual(capability.permissions, [
		"core:event:allow-listen",
		"core:event:allow-unlisten"
	]);
	for (const path of [
		"src-tauri/src/launcher_lifecycle.rs",
		"src-tauri/src/launcher_window.rs",
		"src-tauri/src/launcher_native.rs"
	]) {
		assert.doesNotMatch(
			read(path),
			/\b(?:SHAppBarMessage|set_taskbar_visibility|RegisterHotKey|SetWindowsHookExW|ShellExecuteW|get_installed_apps|launcher_catalog|launcher_activate)\b/
		);
	}
	assert.doesNotMatch(
		read("src/launcher-shell/main.tsx"),
		/LauncherPanel|clipboard_snapshot|clipboard_action|open_app|launcher_activate/
	);
});

test("Native window adapter is excluded in test builds and focus is guarded at UI execution", () => {
	const native = read("src-tauri/src/launcher_native.rs");
	assert.match(native, /#\[cfg\(not\(test\)\)\]\s*mod native/);
	assert.match(native, /Native Launcher windows are disabled in unit tests/);
	assert.match(native, /run_on_main_thread[\s\S]*current\(generation, Phase::Creating\)/);
	assert.match(native, /may_restore\(previous, foreground\(\), launcher, valid\(previous\)\)/);
	assert.match(native, /window\.destroy\(\)/);
	assert.doesNotMatch(native, /watch_webview_process\(/);
});

test("the counted M1 press is published before M2 validates it; startup does not create the shell", () => {
	const service = read("src-tauri/src/hotkey_service.rs");
	const press = service.slice(
		service.indexOf("if message.message == WM_HOTKEY"),
		service.indexOf("let handles =")
	);
	assert.ok(press.indexOf("service.publish(") >= 0);
	assert.ok(press.indexOf("service.publish(") < press.indexOf("service.app.emit("));
	const main = read("src-tauri/src/main.rs");
	assert.ok(
		main.indexOf("launcher_window::initialize(") < main.indexOf("hotkey_service::initialize(")
	);
	assert.doesNotMatch(main, /launcher_native::create|Effect::Create/);
});
