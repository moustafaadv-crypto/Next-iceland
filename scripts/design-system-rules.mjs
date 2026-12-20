import postcss from "postcss";
export const colorLiteral =
	/#[\da-f]{3,8}\b|\b(?:rgba?|hsla?)\s*\(|\b(?:white|black|red|blue|gray|grey)\b/i;
export function inspectCSS(text, file) {
	const shared = file.startsWith("src/design-system/"),
		violations = [],
		definitions = new Set(),
		references = new Set();
	const css = postcss.parse(text, { from: file });
	css.walkDecls((d) => {
		if (shared && d.prop.startsWith("--")) definitions.add(d.prop);
		for (const m of d.value.matchAll(/var\((--(?:ui|frost)-[a-z0-9-]+)/g)) references.add(m[1]);
		if (!file.endsWith("/frost.css") && colorLiteral.test(d.value))
			violations.push("literal: " + d.prop + ":" + d.value.replace(/\s+/g, " "));
		if (
			!shared &&
			/\.bloom-(?:button|search-field|navigation-item|icon-button|context-menu)/.test(
				d.parent.selector || ""
			) &&
			/^(?:color|background|font|border-radius|box-shadow)/.test(d.prop)
		)
			violations.push("primitive override: " + d.parent.selector + " | " + d.prop + ":" + d.value);
	});
	return { violations, definitions, references };
}
export function newViolations(current, baseline) {
	return Object.entries(current).filter(([key, count]) => count > (baseline[key] || 0));
}
export function interactionGaps(text, classes) {
	const selectors = [];
	postcss.parse(text).walkRules((r) => selectors.push(r.selector));
	return classes.flatMap((name) =>
		[":hover", ":active", ":disabled", ":focus-visible"]
			.filter((state) => !selectors.some((s) => s.includes("." + name) && s.includes(state)))
			.map((state) => name + state)
	);
}
