// Reuses Bun; no production entrypoint and no documentation runtime dependency.
import fs from "node:fs";
import path from "node:path";
const out = path.resolve(process.env.BLOOM_REVIEW_OUT || "../m75-design-system-review/gallery"),
	target = path.join(out, "components");
fs.mkdirSync(target, { recursive: true });
const result = await Bun.build({
	entrypoints: ["scripts/design-system-gallery.tsx"],
	outdir: target,
	format: "iife",
	target: "browser",
	minify: true,
	plugins: [
		{
			name: "offline-fonts",
			setup(build) {
				build.onLoad({ filter: /\.css$/ }, (a) => ({
					contents: fs
						.readFileSync(a.path, "utf8")
						.replace(/^@import url\(.*\);/gm, "/* System fonts for offline review. */"),
					loader: "css",
					resolveDir: path.dirname(a.path)
				}));
			}
		}
	]
});
if (!result.success) throw Error(result.logs.join("\n"));
const name = (ext) => path.basename(result.outputs.find((f) => f.path.endsWith(ext)).path);
fs.writeFileSync(
	path.join(target, "index.html"),
	`<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta http-equiv="Content-Security-Policy" content="default-src 'self' file: data:;connect-src 'none';script-src 'self' file:;style-src 'self' file: 'unsafe-inline';object-src 'none'"><title>Bloom Design System</title><link rel="stylesheet" href="${name(".css")}"><style>body{margin:0;background:var(--ui-surface);color:var(--ui-text);font:var(--ui-body)/var(--ui-leading) var(--ui-font)}.review-gallery{max-width:960px;margin:auto;padding:var(--ui-space-6)}header,.review-row{display:flex;align-items:center;flex-wrap:wrap;gap:var(--ui-space-2)}header{justify-content:space-between}section{margin-block:var(--ui-space-6);padding-block:var(--ui-space-3);border-top:1px solid var(--ui-border)}h1{font-size:var(--ui-display)}h2{font-size:var(--ui-title)}p,small{color:var(--ui-helper)}.samples,.review-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(130px,1fr));gap:var(--ui-space-3)}.samples i{display:block;height:32px;border:1px solid var(--ui-border);border-radius:var(--ui-radius-control)}.review-grid>*{min-height:120px;min-width:0;padding:var(--ui-space-3)}.review-content{border:0;background:transparent;color:var(--ui-text);font:inherit;text-align:start;cursor:pointer}.review-toast{position:fixed;bottom:16px;left:50%;transform:translateX(-50%);display:flex;align-items:center;gap:var(--ui-space-3);padding:var(--ui-space-3)}</style><div id="root"></div><script src="${name(".js")}"></script></html>`
);
console.log("Reusable production component gallery built outside source.");
