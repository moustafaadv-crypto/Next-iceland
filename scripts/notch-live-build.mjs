// Isolated page of the real Notch, effects and motion included:
// bun scripts/notch-live-build.mjs <output folder>, then serve that folder.
import fs from "node:fs";
import path from "node:path";
import { transform } from "@svgr/core";

const root = process.cwd();
const outdir = process.argv[2];
if (!outdir) throw Error("Output folder required");
const result = await Bun.build({
	entrypoints: [path.join(root, "scripts/notch-live-fixture.tsx")],
	outdir,
	target: "browser",
	define: { "import.meta.env.DEV": "true", "import.meta.env.PROD": "false" },
	plugins: [
		{
			name: "svg-components",
			setup(build) {
				build.onResolve({ filter: /\.svg\?react$/ }, (args) => ({
					path: path.resolve(args.resolveDir, args.path.slice(0, -6)),
					namespace: "source-svg"
				}));
				build.onLoad({ filter: /.*/, namespace: "source-svg" }, async (args) => ({
					contents: await transform(fs.readFileSync(args.path, "utf8"), {
						plugins: ["@svgr/plugin-jsx"],
						jsxRuntime: "automatic"
					}),
					loader: "jsx",
					resolveDir: root
				}));
				build.onLoad({ filter: /[\\/]src[\\/].*\.css$/ }, (args) => ({
					contents: fs.readFileSync(args.path, "utf8").replace(/^@import url\(.*\);/gm, ""),
					loader: "css"
				}));
			}
		}
	]
});
if (!result.success) throw Error(result.logs.join("\n"));
fs.writeFileSync(
	path.join(outdir, "index.html"),
	`<!doctype html><meta charset="utf-8"><link rel="stylesheet" href="notch-live-fixture.css"><style>html,body,#root{height:100%;margin:0}body{background:#7d8f9c}</style><div id="root"></div><script src="notch-live-fixture.js"></script>`
);
