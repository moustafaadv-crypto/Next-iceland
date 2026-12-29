import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");

test("M1 has no hook, keyboard polling, application discovery or Launcher window APIs", () => {
	for (const path of ["src-tauri/src/hotkey.rs", "src-tauri/src/hotkey_service.rs"]) {
		assert.doesNotMatch(
			read(path),
			/\b(?:SetWindowsHookExW|GetAsyncKeyState|ShellExecuteW|WebviewWindowBuilder|CreateWindowExW|open_app|get_installed_apps)\b/
		);
	}
	assert.doesNotMatch(read("src-tauri/src/main.rs"), /^mod launcher;/m);
	for (const path of ["src/settings/rows.tsx", "src/settings/services.ts"])
		assert.doesNotMatch(read(path), /launcher_open|launcher_activate|LauncherPanel/);
});

test("hotkey cleanup precedes M0 restart ownership release and runs on exit", () => {
	const state = read("src-tauri/src/state.rs")
		.split("pub fn close_single_instance_handles() {")[1]
		.split("\n}")[0];
	assert.ok(state.indexOf("hotkey_service::shutdown()") >= 0);
	assert.ok(
		state.indexOf("hotkey_service::shutdown()") < state.indexOf("runtime_identity::release()")
	);
	const main = read("src-tauri/src/main.rs");
	assert.ok(main.indexOf("hotkey_service::ShutdownGuard") > main.indexOf("let _ownership ="));
	assert.match(
		main.slice(main.indexOf("app.run(")),
		/ExitRequested[\s\S]*?hotkey_service::shutdown\(\)/
	);
});
