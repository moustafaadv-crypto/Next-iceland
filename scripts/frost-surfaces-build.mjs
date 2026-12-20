// Reuse the existing production Notch capture tooling with isolated baseline reads.
import fs from "node:fs";
import path from "node:path";
import { pathToFileURL, fileURLToPath } from "node:url";
import { transform } from "@svgr/core";
import ts from "typescript";
const AsyncFunction = Object.getPrototypeOf(async function () {}).constructor;
const root = process.cwd(),
	out = path.resolve(process.env.BLOOM_REVIEW_OUT || "../m74-frost-review/gallery"),
	baseline = path.resolve(process.env.BLOOM_REVIEW_BASELINE || "../m74-frost-review/before");
for (const version of process.env.BLOOM_REVIEW_CURRENT_ONLY ? ["after"] : ["before", "after"]) {
	let code = fs.readFileSync("scripts/notch-clipboard-build.mjs", "utf8");
	code = code.replace(
		'let text = fs.readFileSync(args.path, "utf8");',
		`const prior=path.join(${JSON.stringify(baseline)},path.relative(root,args.path));let text=fs.readFileSync(${JSON.stringify(version)}==='before'&&fs.existsSync(prior)?prior:args.path,'utf8');`
	);
	code = code.replace(/from "([^"\n]+)"/g, (all, spec) =>
		spec.startsWith("node:") ? all : "from " + JSON.stringify(import.meta.resolve(spec))
	);
	process.argv[2] = path.join(out, version, "notch");
	fs.mkdirSync(process.argv[2], { recursive: true });
	await new AsyncFunction(
		"fs",
		"path",
		"transform",
		"ts",
		"process",
		"pathToFileURL",
		"fileURLToPath",
		code.replace(/^import .*;$/gm, "")
	)(fs, path, transform, ts, process, pathToFileURL, fileURLToPath);
}

// Reuse the source-backed Dock/Overlay fixture instrumentation, not its concept CSS.
for (const version of process.env.BLOOM_REVIEW_CURRENT_ONLY ? ["after"] : ["before", "after"]) {
	const lab = path.resolve("../phase-02b-visual-lab"),
		target = path.join(out, version, "shells");
	let code = fs.readFileSync(path.join(lab, "build.mjs"), "utf8");
	code = code.replace(
		'const lab=path.dirname(fileURLToPath(import.meta.url)),repo=path.resolve(lab,"../bloom-next"),out=path.join(lab,"preview");',
		`const lab=${JSON.stringify(lab)},repo=${JSON.stringify(root)},out=${JSON.stringify(target)};`
	);
	code = code.replaceAll(
		'["notch","dock","settings","overlay","launcher","clipboard"]',
		process.env.BLOOM_REVIEW_INCLUDE_SETTINGS
			? '["dock","settings","overlay"]'
			: '["dock","overlay"]'
	);
	code = code.replace(
		'let text=fs.readFileSync(a.path,"utf8");',
		`const prior=path.join(${JSON.stringify(baseline)},path.relative(repo,a.path));let text=fs.readFileSync(${JSON.stringify(version)}==='before'&&fs.existsSync(prior)?prior:a.path,'utf8');if(a.path.endsWith('support.ts'))text=text.replace('calls.push({cmd,args});','calls.push({cmd,args});if(cmd==="frost_material")return false;');`
	);
	code = code.replace(
		'path.join(lab,"evidence/instrumentation.json")',
		'path.join(out,"instrumentation.json")'
	);
	code = code.replace(
		'<link rel="stylesheet" href="../refinements.css">',
		"<style>html,body,#root{width:100%;height:100%;margin:0}body{background:#9faebb}</style>"
	);
	code = code.replace(
		'<script src="../preflight.js"></script>',
		"<script>window.__bootErrors=[];</script>"
	);
	await new AsyncFunction(
		"fs",
		"path",
		"process",
		"pathToFileURL",
		"fileURLToPath",
		code.replace(/^import .*;$/gm, "")
	)(fs, path, process, pathToFileURL, fileURLToPath);
}
