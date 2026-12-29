import ts from "typescript";
const norm = (n) => n?.replace(/\s+/g, " ").trim();
export function contract(files) {
	const rows = [],
		writes = [],
		defaults = [];
	for (const [file, source] of files) {
		const sf = ts.createSourceFile(file, source, 99, true, ts.ScriptKind.TSX);
		function visit(n) {
			if (ts.isJsxElement(n) || ts.isJsxSelfClosingElement(n)) {
				const el = ts.isJsxElement(n) ? n.openingElement : n;
				if (el.tagName.getText(sf) === "SettingRow") {
					const attr = Object.fromEntries(
						el.attributes.properties
							.filter(ts.isJsxAttribute)
							.map((a) => [a.name.text, norm(a.initializer?.getText(sf))])
					);
					const controls = [];
					function child(x) {
						if (ts.isJsxElement(x) || ts.isJsxSelfClosingElement(x)) {
							const e = ts.isJsxElement(x) ? x.openingElement : x;
							if (["input", "select", "BloomSelect", "DisplaySelector"].includes(e.tagName.getText(sf)))
								controls.push(
									Object.fromEntries(
										e.attributes.properties
											.filter(ts.isJsxAttribute)
											.filter((a) =>
												["min", "max", "step", "value", "checked", "onChange"].includes(a.name.text)
											)
											.map((a) => [a.name.text, norm(a.initializer?.getText(sf))])
									)
								);
						}
						ts.forEachChild(x, child);
					}
					ts.forEachChild(n, child);
					const conditions = [];
					for (let p = n.parent; p; p = p.parent) {
						if (
							ts.isJsxExpression(p) &&
							p.expression &&
							ts.isBinaryExpression(p.expression) &&
							p.expression.operatorToken.kind === ts.SyntaxKind.AmpersandAmpersandToken
						)
							conditions.unshift(norm(p.expression.left.getText(sf)));
					}
					const options = [];
					function option(n) {
						if (ts.isJsxElement(n) && n.openingElement.tagName.getText(sf) === "option")
							options.push(norm(n.getText(sf)));
						ts.forEachChild(n, option);
					}
					ts.forEachChild(n, option);
					rows.push({ label: attr.label, onClick: attr.onClick, controls, conditions, options });
				}
			}
			if (ts.isCallExpression(n) && n.expression.getText(sf) === "saveSetting")
				writes.push(n.arguments.map((x) => norm(x.getText(sf))));
			if (
				file.endsWith("useSettings.ts") &&
				ts.isVariableDeclaration(n) &&
				ts.isCallExpression(n.initializer) &&
				n.initializer.expression.getText(sf) === "useState"
			)
				defaults.push({
					state: n.name.getText(sf),
					args: n.initializer.arguments.map((x) => norm(x.getText(sf)))
				});
			ts.forEachChild(n, visit);
		}
		visit(sf);
	}
	return {
		rows: rows.sort((a, b) => JSON.stringify(a).localeCompare(JSON.stringify(b))),
		writes: writes.sort((a, b) => JSON.stringify(a).localeCompare(JSON.stringify(b))),
		defaults
	};
}
