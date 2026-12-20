import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { inspectCSS, newViolations, interactionGaps } from "./design-system-rules.mjs";
test("legacy ceilings permit existing code but reject new signatures and increases", () => {
	assert.deepEqual(newViolations({ old: 1 }, { old: 2 }), []);
	assert.deepEqual(newViolations({ old: 3, new: 1 }, { old: 2 }), [
		["old", 3],
		["new", 1]
	]);
});
test("new semantic literals and duplicate primitive skins fail; positioning remains allowed", () => {
	const found = inspectCSS(
		".bloom-button {color:#f00;box-shadow:var(--ui-shadow);left:20px}",
		"src/NewSurface.css"
	);
	assert.equal(found.violations.length, 3);
	assert.deepEqual([...found.references], ["--ui-shadow"]);
	assert.equal(
		inspectCSS(".tile {color:var(--ui-danger);left:20px}", "src/NewSurface.css").violations.length,
		0
	);
	assert.equal(
		inspectCSS(":root {--frost-danger:#a02030}", "src/design-system/frost.css").violations.length,
		0
	);
});
test("interactive state gaps are detected independently of declaration values", () => {
	assert.deepEqual(interactionGaps(".control:hover{opacity:1}", ["control"]), [
		"control:active",
		"control:disabled",
		"control:focus-visible"
	]);
});
test("current production meets reviewed incremental rules and token/state contracts", () => {
	assert.match(
		execFileSync(process.execPath, ["scripts/design-system-guard.mjs"], { encoding: "utf8" }),
		/guard PASS/
	);
});
