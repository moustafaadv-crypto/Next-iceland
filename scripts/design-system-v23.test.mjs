import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import postcss from "postcss";
import ts from "typescript";
const read = (p) => fs.readFileSync(p, "utf8");
test("one opt-in foundation owns values, V2.2 names are aliases only", () => {
	const css = postcss.parse(read("src/design-system/foundation.css"));
	css.walkRules((r) => {
		for (const s of r.selectors)
			assert.ok(
				s === ":root" || s.includes(".bloom-design-system") || s.includes(".concept-lab"),
				s
			);
	});
	const aliases = postcss.parse(read("src/design-system/tokens.css"));
	aliases.walkDecls((d) => {
		if (d.prop.startsWith("--")) assert.match(d.value, /^var\(--(?:ui|bn)-[a-z-]+\)$/);
	});
	for (const media of ["prefers-reduced-motion", "forced-colors"])
		assert.match(css.toString(), new RegExp(media));
	assert.match(css.toString(), /\.bloom-notice[\s\S]*color: var\(--ui-text\)/);
});
test("protected production entrypoints remain isolated and Settings opts in", () => {
	for (const f of ["src/App.tsx", "src/Dock.tsx", "src/Overlay.tsx"])
		assert.doesNotMatch(read(f), /design-system|SettingsV2\.css/);
	const settings = read("src/settings/SettingsWindow.tsx");
	assert.match(settings, /settings-container bloom-design-system/);
	assert.match(settings, /dir="ltr"/);
	assert.match(read("src/Settings.css"), /@import "\.\/design-system\/tokens.css"/);
	// M7.1 explicitly authorizes the Launcher opt-in; other native surfaces remain isolated.
	assert.match(read("src/launcher-shell/main.tsx"), /launcher-shell bloom-design-system/);
	assert.match(read("src/launcher-shell/main.tsx"), /design-system\/foundation\.css/);
	assert.doesNotMatch(settings, /data-review-material/);
});
test("shared components preserve native semantics and are reused", () => {
	const source = read("src/design-system/controls.tsx");
	assert.match(source, /type="checkbox" role="switch"/);
	assert.match(source, /aria-hidden="true"/);
	assert.match(source, /<button[\s\S]*type="button"/);
	const rows = read("src/settings/rows.tsx");
	assert.match(rows, /<BloomSwitch/);
	assert.match(rows, /<NotchButton/);
	assert.match(read("src/clipboard-shell/main.tsx"), /design-system\/foundation\.css/);
	assert.match(read("src/theme.ts"), /design-system\/foundation\.css/);
	assert.doesNotMatch(rows, /<label/); // No nested labels when the shared switch supplies its own label.
});
test("Clipboard metadata IPC, revision and consent stay separate and explicit", () => {
	const all = read("src/settings/services.ts"),
		source = all.slice(
			all.indexOf("export function useClipboardService"),
			all.indexOf("export interface Usage")
		),
		sf = ts.createSourceFile("services.ts", source, 99, true, ts.ScriptKind.TS),
		calls = [];
	function visit(n) {
		if (ts.isCallExpression(n) && n.expression.getText(sf) === "invoke")
			calls.push(n.arguments.map((a) => a.getText(sf).replace(/\s+/g, " ")));
		ts.forEachChild(n, visit);
	}
	visit(sf);
	assert.deepEqual(calls, [
		['"clipboard_status"'],
		['"clipboard_paste_status"'],
		['"clipboard_configure"', '{ enabled: next !== "off", remember: next === "always" }'],
		['"clipboard_images_configure"', "{ enabled: next }"],
		['"clipboard_paste_configure"', "{ enabled: next }"]
	]);
	assert.match(source, /next\.revision >= before\.revision/);
	assert.doesNotMatch(source, /localStorage|save_setting|clipboard_(history|copy|clear|pin)/);
});
test("Clipboard feedback and complete privacy text remain accessible", () => {
	const rows = read("src/settings/rows.tsx"),
		window = read("src/settings/SettingsWindow.tsx"),
		catalog = read("src/settings/catalog.ts");
	assert.match(rows, /disabled=\{!services\.clipboard\.ready\}/);
	assert.match(rows, /<Problem>\{services\.clipboard\.problem\}<\/Problem>/);
	assert.match(read("src/settings/parts.tsx"), /role="alert"/);
	assert.match(window, /className="set-toast" role="status"/);
	for (const phrase of [
		"May include passwords",
		"Items are never saved to disk",
		"turning it off clears them",
		"Kept in memory for this session"
	])
		assert.ok(catalog.includes(phrase), phrase);
	const files = [
		"src/Settings.tsx",
		...fs
			.readdirSync("src/settings")
			.filter((n) => n.endsWith(".tsx"))
			.map((n) => "src/settings/" + n)
	];
	for (const f of files) assert.doesNotMatch(read(f), /[\u0600-\u06ff]/, f);
});
test("review tooling retains provenance, safe overrides and all six pages", () => {
	const build = read("scripts/settings-v2-build.mjs");
	for (const s of [
		"BLOOM_SETTINGS_REVIEW_DIR",
		"BLOOM_SETTINGS_REVIEW_SOURCE",
		"BLOOM_SETTINGS_REVIEW_ENTRY",
		"source-manifest.json",
		"createHash",
		"Existing evidence",
		"inside(base, reference)"
	])
		assert.ok(build.includes(s), s);
	const fixture = read("scripts/settings-v2-fixture.tsx");
	for (const s of ["Synthetic Clipboard failure", "Synthetic save failure", "__settings"])
		assert.ok(fixture.includes(s), s);
	const ui = read("scripts/settings-v2-ui.mjs");
	for (const page of ["general", "look", "notch", "dock", "levels", "search"])
		assert.ok(ui.includes('"' + page + '"'), page);
});
