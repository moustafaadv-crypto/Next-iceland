import fs from "node:fs";
import { createHash } from "node:crypto";
import path from "node:path";
import { transform } from "@svgr/core";
import ts from "typescript";
const root = process.cwd(),
	base = path.resolve(process.env.BLOOM_SETTINGS_REVIEW_DIR || "logs/settings-v23"),
	out = path.join(base, "preview");
const inside = (child, parent) => child === parent || child.startsWith(parent + path.sep);
const reference = path.resolve("E:/Mine/Work/Projects/Custom Island/bloom-next");
if (inside(base, reference) || (inside(base, root) && !inside(base, path.join(root, "logs"))))
	throw Error("Review output must be outside source trees or inside canonical logs/.");
if (
	fs.existsSync(path.join(out, "source-manifest.json")) &&
	process.env.BLOOM_SETTINGS_REVIEW_OVERWRITE !== "true"
)
	throw Error(
		"Existing evidence: use a fresh review directory or explicitly authorize overwriting this review output."
	);
const entry = path.resolve(
	process.env.BLOOM_SETTINGS_REVIEW_ENTRY || "scripts/settings-v2-fixture.tsx"
);
if (!inside(entry, root) || !fs.existsSync(entry))
	throw Error("Review entry must be an existing canonical source file.");
const sourceBase =
	process.env.BLOOM_SETTINGS_REVIEW_SOURCE &&
	path.resolve(process.env.BLOOM_SETTINGS_REVIEW_SOURCE);
if (sourceBase && !fs.statSync(sourceBase).isDirectory())
	throw Error("Snapshot source must be a directory.");
const sourceHashes = {};
fs.mkdirSync(out, { recursive: true });
const result = await Bun.build({
	entrypoints: [entry],
	outdir: out,
	target: "browser",
	format: "iife",
	define: { "import.meta.env.DEV": "false", "import.meta.env.PROD": "true" },
	plugins: [
		{
			name: "isolated-settings-audit",
			setup(b) {
				b.onResolve({ filter: /\.svg\?react$/ }, (a) => ({
					path: path.resolve(a.resolveDir, a.path.slice(0, -6)),
					namespace: "svg"
				}));
				b.onLoad({ filter: /.*/, namespace: "svg" }, async (a) => ({
					contents: await transform(fs.readFileSync(a.path, "utf8"), {
						plugins: ["@svgr/plugin-jsx"],
						jsxRuntime: "automatic"
					}),
					loader: "jsx",
					resolveDir: root
				}));
				b.onLoad({ filter: /[\\/]src[\\/].*\.(tsx?|css)$/ }, (a) => {
					const rel = path.relative(root, a.path);
					const snapshot = sourceBase && path.join(sourceBase, rel);
					let s = fs.readFileSync(snapshot && fs.existsSync(snapshot) ? snapshot : a.path, "utf8");
					sourceHashes[rel.replaceAll("\\", "/")] = createHash("sha256").update(s).digest("hex");
					if (a.path.endsWith(".css"))
						return { contents: s.replace(/^@import url\(.*\);/gm, ""), loader: "css" };
					// Freeze entrance animation only in source-backed screenshots, not production.
					if (/(FeaturePreview|PreviewDock|PreviewMediaPlayer)\.tsx$/.test(a.path)) {
						const file = ts.createSourceFile(
								a.path,
								s,
								ts.ScriptTarget.Latest,
								true,
								ts.ScriptKind.TSX
							),
							edits = [];
						const visit = (n) => {
							if (ts.isJsxAttribute(n) && n.name.text === "initial" && n.initializer)
								edits.push([n.initializer.getStart(file), n.initializer.end]);
							ts.forEachChild(n, visit);
						};
						visit(file);
						for (const [start, end] of edits.sort((a, b) => b[0] - a[0]))
							s = s.slice(0, start) + "{false}" + s.slice(end);
					}
					// Actual source components and hooks; only public asset URL bases change in the copy.
					s = s.replace(
						/(["'])\/(bloom(?:-colorful|-golden|-biscuit)?\.png|windows-11\.png)\1/g,
						"$1./$2$1"
					);
					return { contents: s, loader: a.path.endsWith(".tsx") ? "tsx" : "ts" };
				});
			}
		}
	]
});
if (!result.success) throw Error(result.logs.join("\n"));
for (const name of [
	"bloom.png",
	"bloom-colorful.png",
	"bloom-golden.png",
	"bloom-biscuit.png",
	"windows-11.png"
])
	if (fs.existsSync("public/" + name)) fs.copyFileSync("public/" + name, path.join(out, name));
fs.writeFileSync(
	path.join(out, "source.html"),
	`<!doctype html><html><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src 'self' file: data:; connect-src 'none'; script-src 'self' file:; style-src 'self' file: 'unsafe-inline'; object-src 'none'"><title>Actual Settings · synthetic source reference</title><link rel="stylesheet" href="source.css"></head><body><div id="root"></div><script src="source.js"></script></body></html>`
);
// The review HTML uses stable names even though the fixture entry has a descriptive filename.
for (const ext of ["js", "css"])
	fs.copyFileSync(
		path.join(out, path.parse(entry).name + "." + ext),
		path.join(out, "source." + ext)
	);
fs.appendFileSync(
	path.join(out, "source.css"),
	"\n.settings-container .sidebar-tab.fixture-hover{background:var(--bloom-border);color:var(--text-color)}"
);
console.log("Actual Settings fixture built in " + out);
fs.writeFileSync(
	path.join(out, "source-manifest.json"),
	JSON.stringify(
		{
			entry: path.relative(root, entry).replaceAll("\\", "/"),
			entrySHA256: createHash("sha256").update(fs.readFileSync(entry)).digest("hex"),
			snapshotOverrides: !!sourceBase,
			sourceHashes,
			fixtureOnlyChanges: [
				"Preview entrance initial=false",
				"Remote font imports omitted",
				"Asset URLs relative",
				"IPC/storage/fetch mocked"
			]
		},
		null,
		2
	)
);
