import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import { spawnSync } from "node:child_process";
const read = (p) => fs.readFileSync(p, "utf8");
test("native hosting policies keep transparent edge hosts and one bounded command template", () => {
	const config = JSON.parse(read("src-tauri/tauri.conf.json"));
	assert.equal(config.app.windows.filter((w) => w.label === "launcher").length, 1);
	assert.equal(
		config.app.windows.some((w) => w.label === "clipboard"),
		false
	);
	const command = config.app.windows.find((w) => w.label === "launcher");
	assert.deepEqual([command.width, command.height], [680, 520]);
	for (const key of ["create", "visible", "focus", "alwaysOnTop"])
		assert.equal(command[key], false);
	assert.equal(command.skipTaskbar, true);
	assert.equal(command.incognito, true);
	for (const host of config.app.windows.filter((w) => w.transparent))
		assert.equal(host.backgroundColor, "#00000000");
	// Panels paint their own rounded surface, so Windows must not frame them.
	for (const label of ["launcher", "settings"])
		assert.equal(config.app.windows.find((w) => w.label === label).shadow, false);
	for (const command of [
		"command_view",
		"clipboard_snapshot",
		"clipboard_action",
		"clipboard_image"
	])
		assert.ok(read("src-tauri/src/launcher_ipc.rs").includes('"' + command + '"'));
	const window = read("src-tauri/src/launcher_window.rs");
	const change = window.slice(
		window.indexOf("pub fn command_view("),
		window.indexOf("pub fn clipboard_active()")
	);
	assert.doesNotMatch(
		change,
		/remember\(|destroy\(|set_size\(|set_position\(|set_focus\(|Effect::Create/
	);
	assert.match(change, /authorize_read\(&window, generation\)/);
	assert.match(change, /destination_available/);
});
const browser =
	process.env.BLOOM_BROWSER_PATH ||
	path.join(process.env["ProgramFiles(x86)"] || "", "Microsoft/Edge/Application/msedge.exe");
test(
	"production command shell retains state and listeners through 60 switches",
	{ skip: !fs.existsSync(browser), timeout: 180000 },
	() => {
		const root = fs.mkdtempSync(
			path.join(process.env.BLOOM_TEST_OUT_ROOT || os.tmpdir(), "bloom-command-")
		);
		const out = path.join(root, "preview");
		const env = {
			...process.env,
			BLOOM_COMMAND_REVIEW_OUT: out,
			BLOOM_BROWSER_PATH: browser,
			BLOOM_COMMAND_CAPTURE: "false"
		};
		const bun = fs.existsSync(path.resolve(".tools/bun.exe"))
			? path.resolve(".tools/bun.exe")
			: "bun";
		const build = spawnSync(bun, ["scripts/command-window-build.mjs"], {
			env,
			encoding: "utf8",
			windowsHide: true,
			timeout: 60000
		});
		assert.equal(build.status, 0, build.stderr);
		const run = spawnSync(process.execPath, ["scripts/command-window-review.mjs"], {
			env,
			encoding: "utf8",
			windowsHide: true,
			timeout: 100000
		});
		assert.equal(run.status, 0, run.stderr + "; evidence: " + out);
		const report = JSON.parse(read(path.join(out, "checks.json")));
		assert.ok(report.checks.length >= 95);
		assert.ok(report.checks.every((c) => c.pass));
		assert.equal(report.checks.filter((c) => c.name.startsWith("switch ")).length, 60);
		assert.deepEqual(report.errors, []);
		assert.deepEqual(report.requests, []);
	}
);
