// Builds the isolated Dock page. Never starts Tauri.
import fs from "node:fs";
import path from "node:path";
import { transform } from "@svgr/core";
const outdir = process.argv[2];
if (!outdir) throw Error("Explicit test output directory required");
fs.mkdirSync(outdir, { recursive: true });
const result = await Bun.build({
	entrypoints: ["scripts/dock-preview-fixture.tsx"],
	outdir,
	target: "browser",
	format: "iife",
	define: { "import.meta.env.DEV": "false", "import.meta.env.PROD": "true" },
	plugins: [
		{
			name: "svgr",
			setup(build) {
				build.onResolve({ filter: /\.svg\?react$/ }, (a) => ({
					path: path.resolve(a.resolveDir, a.path.slice(0, -6)),
					namespace: "svg"
				}));
				build.onLoad({ filter: /.*/, namespace: "svg" }, async (a) => ({
					contents: await transform(fs.readFileSync(a.path, "utf8"), {
						plugins: ["@svgr/plugin-jsx"],
						jsxRuntime: "automatic"
					}),
					loader: "jsx",
					resolveDir: process.cwd()
				}));
			}
		}
	]
});
if (!result.success) throw Error(result.logs.join("\n"));
const asset = (ext) => path.basename(result.outputs.find((p) => p.path.endsWith(ext))?.path || "");
fs.writeFileSync(
	path.join(outdir, "index.html"),
	`<!doctype html><meta charset="utf-8"><link rel="stylesheet" href="${asset(".css")}"><style>body{background:#777}</style><div id="root"></div><script src="${asset(".js")}"></script>`
);
