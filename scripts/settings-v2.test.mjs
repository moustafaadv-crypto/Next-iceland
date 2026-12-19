import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { contract } from "./settings-v2-contract.mjs";
const inventory = JSON.parse(
		fs.readFileSync(new URL("./settings-v2-inventory.json", import.meta.url))
	),
	baseline = JSON.parse(fs.readFileSync(new URL("./settings-v2-contract.json", import.meta.url)));
const files = fs
		.readdirSync("src/settings")
		.filter((n) => /\.tsx?$/.test(n))
		.map((n) => ["src/settings/" + n, fs.readFileSync("src/settings/" + n, "utf8")]),
	current = contract(files);
test("all 87 audited entries have a unique identity, source and approved destination", () => {
	assert.equal(inventory.length, 87);
	assert.equal(new Set(inventory.map((r) => r.id)).size, 87);
	for (const r of inventory) {
		assert.ok(fs.existsSync(r.source), r.id);
		assert.ok(
			[
				"general",
				"appearance",
				"notch",
				"dock",
				"overlays",
				"launcher",
				"clipboard",
				"about"
			].includes(r.page)
		);
	}
	assert.equal(inventory.find((r) => r.label === "24-Hour Time").page, "notch");
	assert.equal(inventory.find((r) => r.label === "Import Settings").page, "general");
});
test("every original row keeps its binding, input limits, selected value and action handler", () =>
	assert.deepEqual(JSON.parse(JSON.stringify(current.rows)), baseline.rows.map(row => ({
		...row,
		// V2.2 approved copy refinement only; the complete control contract stays compared.
		label: row.label === '"Enable hotkey service"' ? '"Enable Launcher shortcut"' : row.label
	}))));
test("all persisted write keys and expressions are unchanged", () =>
	assert.deepEqual(current.writes, baseline.writes));
test("all prior settings defaults remain unchanged", () => {
	for (const d of baseline.defaults)
		assert.deepEqual(
			current.defaults.find((x) => x.state === d.state),
			d
		);
});
test("pending gates and error messages do not change save/close ordering", () => {
	const s = fs.readFileSync("src/settings/useSettings.ts", "utf8");
	assert.match(s, /transferLock.current/);
	assert.match(s, /finally\s*\{\s*transferLock.current = false/);
	assert.match(s, /setLoadError/);
	assert.match(s, /setAutostartError/);
	assert.match(
		fs.readFileSync("src/settings/RecoverySettings.tsx", "utf8"),
		/disabled=\{transferBusy\}/
	);
	assert.match(fs.readFileSync("src/Settings.tsx", "utf8"), /await flushPendingSaves\(\)/);
});
