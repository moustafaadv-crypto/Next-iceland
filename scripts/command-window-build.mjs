import fs from "node:fs";
import path from "node:path";
const out = path.resolve(process.env.BLOOM_COMMAND_REVIEW_OUT || "../m78-review/preview");
fs.mkdirSync(out, { recursive: true });
const result = await Bun.build({
	entrypoints: ["scripts/command-window-fixture.tsx"],
	outdir: out,
	format: "iife",
	target: "browser",
	minify: true
});
if (!result.success) throw Error(result.logs.join("\n"));
const asset = (ext) => path.basename(result.outputs.find((p) => p.path.endsWith(ext)).path);
fs.writeFileSync(
	path.join(out, "index.html"),
	`<!doctype html><html lang="en" dir="ltr"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta http-equiv="Content-Security-Policy" content="default-src 'self' file: data:;connect-src 'none';script-src 'self' file:;style-src 'self' file: 'unsafe-inline';object-src 'none';form-action 'none'"><title>Bloom Next M7.8 — isolated production command shell</title><link rel="stylesheet" href="${asset(".css")}"><style>html,body,#root{margin:0;width:100%;height:100%}</style><div id="root"></div><script src="${asset(".js")}"></script></html>`
);
console.log(out);
