import fs from "node:fs";
import path from "node:path";
const root = path.resolve("../m72-m73-review/preview");
for (const [name, entry] of [
	["launcher", "scripts/launcher-home-fixture.tsx"],
	["settings", "scripts/usage-settings-fixture.tsx"]
]) {
	const out = path.join(root, name);
	fs.mkdirSync(out, { recursive: true });
	const result = await Bun.build({
		entrypoints: [entry],
		outdir: out,
		format: "iife",
		target: "browser",
		minify: true
	});
	if (!result.success) throw Error(result.logs.join("\n"));
	const file = (ext) => path.basename(result.outputs.find((o) => o.path.endsWith(ext)).path);
	fs.writeFileSync(
		path.join(out, "index.html"),
		`<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta http-equiv="Content-Security-Policy" content="default-src 'self' file: data:; script-src 'self' file:; style-src 'self' file: 'unsafe-inline'; connect-src 'none'; object-src 'none'; form-action 'none'"><title>Bloom M7.2/M7.3 · Isolated production ${name}</title><link rel="stylesheet" href="${file(".css")}"></head><body><div id="root"></div><script src="${file(".js")}"></script></body></html>`
	);
}
console.log(root);
