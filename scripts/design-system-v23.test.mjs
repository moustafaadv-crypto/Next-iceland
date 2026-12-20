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
	assert.match(read("src/Settings.tsx"), /settings-container bloom-design-system/);
	assert.match(read("src/Settings.tsx"), /dir="ltr"/);
	assert.match(read("src/SettingsV2.css"), /@import "\.\/design-system\/tokens.css"/);
	// M7.1 explicitly authorizes the Launcher opt-in; other native surfaces remain isolated.
	assert.match(read("src/launcher-shell/main.tsx"), /launcher-shell bloom-design-system/);
	assert.match(read("src/launcher-shell/main.tsx"), /design-system\/foundation\.css/);
	assert.doesNotMatch(read("src/Settings.tsx"), /data-review-material/);
});
test("shared components preserve native semantics and are reused", () => {
	const source = read("src/design-system/controls.tsx");
	assert.match(source, /type="checkbox" role="switch"/);
	assert.match(source, /aria-hidden="true"/);
	assert.match(source, /<button[\s\S]*type="button"/);
	const clipboard = read("src/settings/ClipboardSettings.tsx");
	assert.equal((clipboard.match(/<BloomSwitch/g) || []).length, 3);
	assert.match(clipboard, /Capture copied images/);
	assert.match(read("src/clipboard-shell/main.tsx"), /design-system\/foundation\.css/);
	assert.match(read("src/theme.ts"), /design-system\/foundation\.css/);
	assert.match(clipboard, /<BloomNotice tone="warning"/);
	assert.match(read("src/settings/HotkeySettings.tsx"), /<BloomButton/);
	assert.doesNotMatch(clipboard, /<label/); // No nested labels when the shared switch supplies its own label.
});
test("Clipboard metadata IPC, revision, consent and both existing toggle handlers are unchanged", () => {
	const source = read("src/settings/ClipboardSettings.tsx"),
		sf = ts.createSourceFile("ClipboardSettings.tsx", source, 99, true, ts.ScriptKind.TSX),
		calls = [];
	function visit(n) {
		if (ts.isCallExpression(n) && n.expression.getText(sf) === "invoke")
			calls.push(n.arguments.map((a) => a.getText(sf).replace(/\s+/g, " ")));
		ts.forEachChild(n, visit);
	}
	visit(sf);
	assert.deepEqual(calls, [
		['"clipboard_status"'],
		['"clipboard_status"'],
		['"clipboard_configure"', "{ enabled, remember }"],
		['"clipboard_images_configure"', "{ enabled: e.target.checked }"],
		['"clipboard_open"']
	]);
	assert.match(source, /value\.revision >= previous\.revision/);
	assert.match(source, /configure\(event\.target\.checked\)/);
	assert.match(source, /configure\(status\?\.enabled \?\? false, event\.target\.checked\)/);
	assert.doesNotMatch(source, /localStorage|save_setting|clipboard_(history|copy|clear|pin)/);
});
test("Clipboard feedback and complete privacy text remain accessible", () => {
	const source = read("src/settings/ClipboardSettings.tsx"),
		text = source.replace(/\s+/g, " ");
	assert.match(source, /aria-busy=\{busy \|\| !status\}/);
	assert.match(source, /Updating monitoring…/);
	assert.equal((source.match(/aria-live="polite"/g) || []).length, 2);
	assert.match(source, /tone="danger" role="alert"/);
	for (const phrase of [
		"Passwords",
		"Sensitive content is not detected automatically",
		"does not clear the current Windows clipboard",
		"never history or pinned items",
		"with your consent",
		"lasts only for this session"
	])
		assert.ok(text.includes(phrase), phrase);
	const files = [
		"src/Settings.tsx",
		...fs
			.readdirSync("src/settings")
			.filter((n) => n.endsWith(".tsx") && n !== "LauncherSettings.tsx")
			.map((n) => "src/settings/" + n)
	];
	for (const f of files) assert.doesNotMatch(read(f), /[\u0600-\u06ff]/, f);
});
test("review tooling retains provenance, safe overrides and all eight categories/states", () => {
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
	for (const s of [
		"clipboard-contract",
		"clipboard-pending",
		"switch-focus",
		"Synthetic Clipboard failure",
		"__reviewApplyTheme"
	])
		assert.ok(fixture.includes(s), s);
	const ui = read("scripts/settings-v2-ui.mjs");
	for (const page of [
		"general",
		"appearance",
		"notch",
		"dock",
		"overlays",
		"launcher",
		"clipboard",
		"about"
	])
		assert.ok(ui.includes('"' + page + '"'));
});
