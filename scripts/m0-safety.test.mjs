import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

const read = path => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");

test("the inherited installer job is disabled before any build or upload", () => {
	const workflow = read(".github/workflows/build-custom-installer.yml");
	const job = workflow.match(/^  windows-installer:\r?\n([\s\S]*?)(?=^  \S|$(?![\s\S]))/m)?.[1];
	assert.ok(job, "keep the inherited job explicit and reviewable");
	assert.match(job, /^    if: \$\{\{\s*false\s*\}\}\s*$/m);
	assert.ok(job.indexOf("if:") < job.indexOf("steps:"));
});

test("local installer and release guards precede inherited side effects", () => {
	const installer = read("build-windows.ps1");
	assert.match(installer.slice(0, installer.indexOf("Set-Location")), /^throw 'Bloom Next[^\r\n]+'/m);
	const release = read("scripts/release.mjs");
	const guard = release.slice(0, release.indexOf("const version ="));
	assert.match(guard, /Bloom Next has no release channel/);
	assert.match(guard, /process\.exit\(1\)/);
	// Deliberately inspect rather than execute inherited release/installer code.
});

test("Next distribution configuration remains disabled with the same identity", () => {
	const config = JSON.parse(read("src-tauri/tauri.conf.json"));
	assert.equal(config.identifier, "com.bloomcustom.next");
	assert.equal(config.productName, "Bloom Next");
	assert.equal(config.bundle.active, false);
	assert.equal(config.bundle.createUpdaterArtifacts, false);
	assert.equal(config.plugins.updater.active, false);
	assert.deepEqual(config.plugins.updater.endpoints, []);
});

test("ownership rejection returns before console handlers, workers and Tauri", () => {
	const main = read("src-tauri/src/main.rs").split("fn main() {")[1];
	const gate = main.indexOf("let _ownership = match ownership");
	const consoleHandler = main.indexOf("SetConsoleCtrlHandler(");
	assert.ok(gate >= 0 && consoleHandler > gate);
	const rejection = main.slice(gate, consoleHandler);
	// Only the reviewed non-blocking trace may precede the unconditional return.
	assert.match(
		rejection,
		/Ok\(None\) => \{\s*startup_trace::emit\(startup_trace::Outcome::ReturnDuplicate, 0\);\s*return;\s*\}/
	);
	assert.match(rejection, /Err\(message\) => \{[\s\S]*?return;/);
	for (const service of ["diagnostics::initialize()", "setup_brightness_worker()", "tauri::Builder::default()"])
		assert.ok(main.indexOf(service) > consoleHandler, `${service} must follow ownership`);
});

test("a failed Tauri build marks shutdown and returns before the run loop", () => {
	const main = read("src-tauri/src/main.rs");
	const build = main.indexOf(".build(tauri::generate_context!())");
	const failure = main.slice(build, main.indexOf("app.run(", build));
	assert.match(failure, /Err\(error\) => \{/);
	assert.match(failure, /SHUTTING_DOWN\.store\(true/);
	assert.match(failure, /if NATIVE_TASKBAR_HIDDEN\.load[\s\S]*?restore_taskbar_after_crash\(\)/);
	assert.match(failure, /startup failed:[\s\S]*?return;/);
});
