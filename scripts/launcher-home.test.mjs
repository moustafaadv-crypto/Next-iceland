import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
const read = (p) => fs.readFileSync(p, "utf8");
test("M7.1 pins use their own Rust store, narrow commands and checked durable identities", () => {
	const pins = read("src-tauri/src/launcher_pins.rs"),
		main = read("src-tauri/src/main.rs"),
		ipc = read("src-tauri/src/launcher_ipc.rs");
	for (const command of ["launcher_pins_snapshot", "launcher_pins_mutate"]) {
		assert.ok(main.includes("launcher_pins::" + command));
		assert.ok(ipc.includes('"' + command + '"'));
	}
	assert.match(pins, /launcher-pins\.json/);
	assert.match(pins, /atomic_write_file/);
	assert.match(pins, /expected != doc.revision/);
	assert.match(pins, /authorize\(\)\?/);
	assert.match(pins, /resolve_identity\(&pin.identity, apps, probe\)/);
	assert.match(pins, /candidate.identity == \*identity/);
	assert.match(pins, /deny_unknown_fields/);
	assert.doesNotMatch(
		pins,
		/save_setting|write_settings_file|RegisterHotKey|SetWindowsHookEx|trigger_app_scan|resolve_shortcut\(/
	);
});
test("pinned launch never takes the legacy moved-file fallback and still passes M4 gates", () => {
	const source = read("src-tauri/src/launcher_launch.rs");
	for (const phrase of [
		"reserve_launch",
		"resolve_launch(&app",
		"checked_exact",
		"resolve_current()?",
		"task.commit_launch(&work)",
		"LaunchFinished"
	])
		assert.ok(source.includes(phrase), phrase);
	const engine = read("src-tauri/src/app_launch.rs");
	const exact = engine.slice(
		engine.indexOf("pub fn exact_using"),
		engine.indexOf("pub fn checked_exact")
	);
	assert.doesNotMatch(exact, /moved_exe|packaged|known_folder/);
	assert.match(exact, /shell.open\(path, commit\)/);
});
test("production home has no concept data or unfinished destinations and keeps scoped UI contracts", () => {
	const main = read("src/launcher-shell/main.tsx"),
		home = read("src/launcher-shell/home.tsx");
	for (const s of [
		"Search apps…",
		"Configured global shortcut",
		"launcher_open_clipboard",
		"Control+2",
		"canFocusSession",
		"shouldDismiss"
	])
		assert.ok(main.includes(s), s);
	assert.doesNotMatch(main, /invoke\("launcher_shell_rows"/);
	assert.match(home, /reordered|onReorder/);
	assert.match(home, /Show all/);
	assert.match(home, /Unavailable/);
	assert.match(home, /BloomContextMenu as AppMenu/);
	assert.match(read("src/design-system/ContextMenu.tsx"), /role="menu"/);
	assert.doesNotMatch(
		main + home,
		/ux-concept-lab|sampleApps|Workspaces|setInterval|navigator\.clipboard|save_setting|bloom-pinned-apps/
	);
	assert.doesNotMatch(main + home, /[\u0600-\u06ff]/);
});
