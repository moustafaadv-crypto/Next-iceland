import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { spawnSync } from "node:child_process";

const edge = [process.env["ProgramFiles(x86)"], process.env.ProgramFiles]
	.filter(Boolean)
	.map((root) => join(root, "Microsoft", "Edge", "Application", "msedge.exe"))
	.find(existsSync);
test(
	"real Clipboard/Settings/Launcher components: pins, undo, clear, navigation and destinations",
	{ skip: !edge, timeout: 180000 },
	() => {
		const out = mkdtempSync(join(tmpdir(), "bloom-m61-ui-"));
		const bun = existsSync(resolve(".tools/bun.exe")) ? resolve(".tools/bun.exe") : "bun";
		const build = spawnSync(
			bun,
			[
				"build",
				"scripts/clipboard-ui-fixture.tsx",
				"--target=browser",
				"--format=iife",
				`--outdir=${out}`
			],
			{ encoding: "utf8", windowsHide: true, timeout: 60000 }
		);
		assert.equal(build.status, 0, build.stderr);
		writeFileSync(
			join(out, "fixture.html"),
			'<html lang="ar" dir="rtl"><meta charset="utf-8"><link rel="stylesheet" href="clipboard-ui-fixture.css"><div id="root"></div><script src="clipboard-ui-fixture.js"></script></html>'
		);
		for (const [mode, width, height] of [
			["compact", 400, 350],
			["expanded", 600, 580],
			["launcher", 520, 580]
		]) {
			const child = pathToFileURL(join(out, "fixture.html"));
			child.search = `mode=${mode}&generation=7`;
			const parent = join(out, `${mode}.html`);
			writeFileSync(
				parent,
				`<html><body><script>addEventListener('message',e=>{if(e.source!==document.querySelector('iframe').contentWindow)return;const p=document.createElement('pre');p.id='qa-result';p.textContent=JSON.stringify(e.data);document.body.append(p);});</script><iframe style="width:${width}px;height:${height}px;border:0" src="${child.href}"></iframe></body></html>`
			);
			const browser = spawnSync(
				edge,
				[
					"--headless",
					"--disable-gpu",
					"--disable-extensions",
					"--no-first-run",
					"--allow-file-access-from-files",
					`--user-data-dir=${join(out, `profile-${mode}`)}`,
					"--dump-dom",
					`--screenshot=${join(out, `${mode}.png`)}`,
					"--virtual-time-budget=18000",
					pathToFileURL(parent).href
				],
				{ encoding: "utf8", windowsHide: true, timeout: 60000, maxBuffer: 2 * 1024 * 1024 }
			);
			writeFileSync(join(out, `${mode}-dom.html`), browser.stdout ?? "");
			const encoded = browser.stdout?.match(/<pre id="qa-result">([\s\S]*?)<\/pre>/)?.[1];
			assert.ok(
				encoded,
				`No browser report for ${mode}; evidence ${out}; ${browser.error ?? browser.stderr?.slice(-500)}`
			);
			const report = JSON.parse(
				encoded
					.replaceAll("&quot;", '"')
					.replaceAll("&lt;", "<")
					.replaceAll("&gt;", ">")
					.replaceAll("&amp;", "&")
			);
			writeFileSync(join(out, `${mode}-report.json`), JSON.stringify(report, null, 2));
			assert.equal(report.result, "PASS", `${mode}: ${report.error}; evidence ${out}`);
			if (mode !== "launcher") {
				assert.equal(report.width, width);
				assert.equal(report.height, height);
			}
			console.log(`${mode}: ${report.checks.length} component assertions passed; evidence ${out}`);
		}
	}
);
