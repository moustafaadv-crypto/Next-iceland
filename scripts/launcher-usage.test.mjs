import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
const read = (p) => fs.readFileSync(p, "utf8");
test("recording remains Rust-owned, opt-in, bounded and independent of pins", () => {
	const s = read("src-tauri/src/launcher_usage.rs");
	for (const v of [
		"recording: false",
		"MAX_RECORDS",
		"MAX_BYTES",
		"atomic_write_file",
		"d.epoch != ticket.epoch",
		"launcher-usage.json"
	])
		assert.ok(s.includes(v), v);
	assert.doesNotMatch(
		s,
		/RegisterHotKey|SetWindowsHookEx|setInterval|save_setting|write_settings_file|launcher_usage_record/
	);
	assert.match(s, /if !settings_allowed\(window.label\(\)\)/);
});
test("recording is attached only to confirmed native launch results", () => {
	const s = read("src-tauri/src/launcher_launch.rs"),
		dock = read("src-tauri/src/commands.rs");
	assert.ok(s.indexOf("let result = match result") > s.indexOf(".await"));
	assert.match(s, /record_result/);
	assert.match(dock, /dock_source\(window.label\(\)\)/);
	assert.match(dock, /checked_observed/);
	assert.match(read("src-tauri/src/launcher_usage.rs"), /let Ok\(actual\) = result else/);
});
test("frontend has no recording command, activity watcher or networking", () => {
	const s = read("src/launcher-shell/usage.ts") + read("src/settings/UsageSettings.tsx");
	assert.doesNotMatch(
		s,
		/launcher_usage_record|setInterval|fetch\(|navigator\.clipboard|save_setting|hotkey_configure/
	);
	for (const copy of [
		"Record local usage",
		"Show suggestions",
		"Clear usage history",
		"Excluded applications"
	])
		assert.ok(s.includes(copy));
	assert.ok(read("src/launcher-shell/home.tsx").includes('activity("Suggestions"'));
	assert.ok(read("src/launcher-shell/home.tsx").includes('activity("Recent"'));
});
