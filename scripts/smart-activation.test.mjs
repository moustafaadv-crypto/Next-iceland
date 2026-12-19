import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { tmpdir } from "node:os";
import { pathToFileURL } from "node:url";
import { spawnSync } from "node:child_process";

const edge = [process.env["ProgramFiles(x86)"], process.env.ProgramFiles]
	.filter(Boolean)
	.map((p) => path.join(p, "Microsoft/Edge/Application/msedge.exe"))
	.find(fs.existsSync);

test(
	"F04 actual component geometry, pending intent and retention",
	{ skip: !edge, timeout: 180000 },
	() => {
		const base = process.env.BLOOM_ACTIVATION_EVIDENCE || tmpdir();
		fs.mkdirSync(base, { recursive: true });
		const out = fs.mkdtempSync(path.join(base, "activation-ui-"));
		const bun = fs.existsSync(path.resolve(".tools/bun.exe"))
			? path.resolve(".tools/bun.exe")
			: "bun";
		const build = spawnSync(bun, ["scripts/smart-activation-build.mjs", out], {
			encoding: "utf8",
			windowsHide: true,
			timeout: 60000
		});
		assert.equal(build.status, 0, build.stderr);
		fs.writeFileSync(
			path.join(out, "frame.html"),
			`<!doctype html><html><body style="margin:0"><script>addEventListener('message',e=>{if(e.source!==document.querySelector('iframe').contentWindow)return;let p=document.createElement('pre');p.id='qa-result';p.hidden=true;p.textContent=JSON.stringify(e.data);document.body.append(p)})</script><iframe style="width:900px;height:850px;border:0" src="fixture.html"></iframe></body></html>`
		);
		const browser = spawnSync(
			edge,
			[
				"--headless",
				"--disable-gpu",
				"--disable-extensions",
				"--disable-background-networking",
				"--no-first-run",
				"--allow-file-access-from-files",
				"--window-size=940,950",
				"--virtual-time-budget=45000",
				"--dump-dom",
				"--user-data-dir=" + path.join(out, "profile"),
				"--screenshot=" + path.join(out, "result.png"),
				pathToFileURL(path.join(out, "frame.html")).href
			],
			{ encoding: "utf8", windowsHide: true, timeout: 90000, maxBuffer: 4 * 1024 * 1024 }
		);
		fs.writeFileSync(path.join(out, "dom.html"), browser.stdout || "");
		fs.writeFileSync(path.join(out, "browser.log"), browser.stderr || "");
		const encoded = browser.stdout?.match(/<pre id="qa-result"[^>]*>([\s\S]*?)<\/pre>/)?.[1];
		assert.ok(
			encoded,
			`No synthetic report: ${out}; ${browser.error || browser.stderr?.slice(-400)}`
		);
		const report = JSON.parse(
			encoded
				.replaceAll("&quot;", '"')
				.replaceAll("&lt;", "<")
				.replaceAll("&gt;", ">")
				.replaceAll("&amp;", "&")
		);
		fs.writeFileSync(path.join(out, "report.json"), JSON.stringify(report, null, 2));
		assert.equal(report.result, "PASS", `${report.error}; evidence ${out}`);
		assert.deepEqual(report.errors, []);
		console.log(`${report.checks.length} actual-component synthetic checks PASS; evidence ${out}`);
	}
);
