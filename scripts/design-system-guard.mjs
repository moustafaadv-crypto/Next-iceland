// Incremental source guard: no dependency/build-output scan; no runtime dependency.
import fs from "node:fs";
import path from "node:path";
import {
	colorLiteral as literal,
	inspectCSS,
	newViolations,
	interactionGaps
} from "./design-system-rules.mjs";
import ts from "typescript";
const baselineFile = "scripts/design-system-legacy.json";
const files = [];
function walk(dir) {
	for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
		const p = path.join(dir, entry.name).replaceAll("\\", "/");
		if (entry.isDirectory()) walk(p);
		else if (/\.(css|tsx)$/.test(p)) files.push(p);
	}
}
walk("src");
const violations = {};
const add = (file, signature) => {
	const key = file + " | " + signature;
	violations[key] = (violations[key] || 0) + 1;
};
const definitions = new Set(),
	references = new Set();
for (const file of files) {
	const text = fs.readFileSync(file, "utf8"),
		shared = file.startsWith("src/design-system/");
	if (file.endsWith(".css")) {
		const found = inspectCSS(text, file);
		for (const d of found.definitions) definitions.add(d);
		for (const r of found.references) references.add(r);
		for (const v of found.violations) add(file, v);
	} else {
		const ast = ts.createSourceFile(file, text, 99, true, ts.ScriptKind.TSX);
		function visit(n) {
			if ((ts.isJsxOpeningElement(n) || ts.isJsxSelfClosingElement(n)) && !shared) {
				if (["button", "input", "select", "textarea"].includes(n.tagName.getText(ast)))
					add(file, "native control: " + n.tagName.getText(ast));
				for (const a of n.attributes.properties)
					if (
						ts.isJsxAttribute(a) &&
						a.name.getText(ast) === "style" &&
						a.initializer &&
						ts.isJsxExpression(a.initializer)
					) {
						const e = a.initializer.expression;
						if (e && ts.isObjectLiteralExpression(e))
							for (const prop of e.properties)
								if (
									ts.isPropertyAssignment(prop) &&
									ts.isStringLiteral(prop.initializer) &&
									literal.test(prop.initializer.text)
								)
									add(
										file,
										"inline literal: " + prop.name.getText(ast) + ":" + prop.initializer.text
									);
					}
			}
			ts.forEachChild(n, visit);
		}
		visit(ast);
	}
}
for (const ref of references)
	if (!definitions.has(ref) && ref !== "--frost-alpha")
		throw Error("Undefined design token: " + ref);
const stateGaps = interactionGaps(fs.readFileSync("src/design-system/primitives.css", "utf8"), [
	"bloom-icon-button",
	"bloom-navigation-item",
	"bloom-app-tile",
	"bloom-button"
]);
if (stateGaps.length) throw Error("Missing interactive states: " + stateGaps.join(", "));
const sorted = Object.fromEntries(
	Object.entries(violations).sort(([a], [b]) => a.localeCompare(b))
);
if (process.argv.includes("--write-baseline")) {
	if (fs.existsSync(baselineFile))
		throw Error("Baseline already exists; review explicit exceptions instead of resetting it.");
	fs.writeFileSync(
		baselineFile,
		JSON.stringify(
			{
				note: "M7.5 reviewed legacy ceiling. Removing violations never permits new signatures. Native controls retain existing semantics; geometry/artwork/user colors remain justified exceptions. No blanket reset.",
				entries: sorted
			},
			null,
			2
		) + "\n"
	);
} else {
	const baseline = JSON.parse(fs.readFileSync(baselineFile, "utf8")).entries;
	const added = newViolations(sorted, baseline);
	if (added.length)
		throw Error(
			"New design-system violations:\n" + added.map(([k, n]) => k + " (" + n + ")").join("\n")
		);
	if (process.argv.includes("--prune-resolved")) {
		const record = JSON.parse(fs.readFileSync(baselineFile, "utf8"));
		record.entries = sorted;
		fs.writeFileSync(baselineFile, JSON.stringify(record, null, 2) + "\n");
	}
	console.log(
		"Design-system guard PASS: no new literal colors, primitive overrides or raw controls; shared tokens resolve."
	);
}
