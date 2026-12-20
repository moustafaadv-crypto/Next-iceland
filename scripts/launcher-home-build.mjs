import fs from "node:fs";
import path from "node:path";
const out = path.resolve("../m71-launcher-review/preview");
if (fs.existsSync(path.join(out, "index.html")) && process.env.M71_REBUILD !== "true")
	throw Error("Existing M7.1 preview; set M71_REBUILD=true for this task-owned output only.");
fs.mkdirSync(out, { recursive: true });
const build = await Bun.build({
	entrypoints: ["scripts/launcher-home-fixture.tsx"],
	outdir: out,
	format: "iife",
	target: "browser",
	minify: true
});
if (!build.success) throw Error(build.logs.join("\n"));
const js = build.outputs.find((p) => p.path.endsWith(".js")),
	css = build.outputs.find((p) => p.path.endsWith(".css"));
fs.writeFileSync(
	path.join(out, "index.html"),
	`<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta http-equiv="Content-Security-Policy" content="default-src 'self' file: data:; script-src 'self' file:; style-src 'self' file: 'unsafe-inline'; connect-src 'none'; object-src 'none'; form-action 'none'"><title>Bloom Next M7.1 · Isolated production Launcher</title><link rel="stylesheet" href="${path.basename(css.path)}"></head><body><div id="root"></div><script src="${path.basename(js.path)}"></script></body></html>`
);
console.log(out);
