import fs from "node:fs";
import path from "node:path";
const root = process.cwd(),
	out = path.resolve(process.env.BLOOM_REVIEW_OUT || "../m74-frost-review/gallery"),
	baseline = path.resolve(process.env.BLOOM_REVIEW_BASELINE || "../m74-frost-review/before");
fs.mkdirSync(out, { recursive: true });
for (const version of process.env.BLOOM_REVIEW_CURRENT_ONLY ? ["after"] : ["before", "after"])
	for (const [surface, entry] of [
		["clipboard", "scripts/frost-review-fixture.tsx"],
		["settings", "scripts/frost-review-fixture.tsx"],
		["launcher", "scripts/launcher-home-fixture.tsx"]
	]) {
		const dir = path.join(out, version, surface);
		fs.mkdirSync(dir, { recursive: true });
		const result = await Bun.build({
			entrypoints: [entry],
			outdir: dir,
			format: "iife",
			target: "browser",
			minify: true,
			plugins: [
				{
					name: "production-baseline",
					setup(build) {
						build.onLoad({ filter: /[\\/]src[\\/].*\.(tsx?|css)$/ }, (args) => {
							const rel = path.relative(root, args.path);
							const prior = path.join(baseline, rel);
							let text = fs.readFileSync(
								version === "before" && fs.existsSync(prior) ? prior : args.path,
								"utf8"
							);
							if (args.path.endsWith(".css"))
								text = text.replace(
									/^@import url\(.*\);/gm,
									"/* External fonts omitted in isolated evidence. */"
								);
							return {
								contents: text,
								loader: args.path.endsWith(".css")
									? "css"
									: args.path.endsWith(".tsx")
										? "tsx"
										: "ts",
								resolveDir: path.dirname(args.path)
							};
						});
					}
				}
			]
		});
		if (!result.success) throw Error(result.logs.join("\n"));
		const name = (ext) => path.basename(result.outputs.find((f) => f.path.endsWith(ext)).path);
		fs.writeFileSync(
			path.join(dir, "index.html"),
			`<!doctype html><html lang="${version === "before" && surface === "clipboard" ? "ar" : "en"}" dir="${version === "before" && surface === "clipboard" ? "rtl" : "ltr"}"><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src 'self' file: data:;connect-src 'none';script-src 'self' file:;style-src 'self' file: 'unsafe-inline';object-src 'none';form-action 'none'"><link rel="stylesheet" href="${name(".css")}"><style>html,body,#root{width:100%;height:100%;margin:0}</style><div id="root"></div><script src="${name(".js")}"></script></html>`
		);
	}
console.log(out);
