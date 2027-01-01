import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdtempSync, writeFileSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { spawnSync } from "node:child_process";

const edge = [process.env["ProgramFiles(x86)"], process.env.ProgramFiles]
	.filter(Boolean)
	.map((root) => join(root, "Microsoft", "Edge", "Application", "msedge.exe"))
	.find(existsSync);
test(
	"real Notch action, shared styles, IPC isolation, session preservation and visual geometry",
	{ skip: !edge, timeout: 240000 },
	() => {
		const out = mkdtempSync(join(process.env.BLOOM_M62_EVIDENCE || tmpdir(), "bloom-m62-ui-"));
		const bun = existsSync(resolve(".tools/bun.exe")) ? resolve(".tools/bun.exe") : "bun";
		const build = spawnSync(bun, ["scripts/notch-clipboard-build.mjs", out], {
			encoding: "utf8",
			windowsHide: true,
			timeout: 60000
		});
		assert.equal(build.status, 0, build.stderr);
		const pictures = [],
			reports = [];
		for (const [name, query, dpr] of [
			["behavior", "", 1],
			["original", "baseline=1&visual=normal", 1],
			["dark-expanded", "visual=normal", 1],
			["dark-hover", "visual=hover", 1],
			["dark-pressed", "visual=pressed", 1],
			["dark-collapsed", "visual=normal&mode=resting", 1],
			["light-expanded", "theme=light&visual=normal", 1],
			["light-hover", "theme=light&visual=hover", 1],
			["light-pressed", "theme=light&visual=pressed", 1],
			["light-collapsed", "theme=light&visual=normal&mode=resting", 1],
			["narrow", "visual=normal&scale=.8", 1],
			["large", "visual=normal&scale=1.3", 1],
			["dpi125", "visual=normal", 1.25],
			["dpi150", "visual=normal", 1.5],
			["dpi200", "visual=normal", 2]
		]) {
			const child = pathToFileURL(join(out, "fixture.html"));
			child.search = query + "&generation=7";
			const page = join(out, name + ".html");
			writeFileSync(
				page,
				`<!doctype html><html><body style="margin:0"><script>addEventListener('message',e=>{if(e.source!==document.querySelector('iframe').contentWindow)return;const p=document.createElement('pre');p.id='qa-result';p.textContent=JSON.stringify(e.data);p.hidden=true;document.body.append(p);});</script><iframe style="width:540px;height:350px;border:0" src="${child.href}"></iframe></body></html>`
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
					`--force-device-scale-factor=${dpr}`,
					`--user-data-dir=${join(out, "profile-" + name)}`,
					"--window-size=560,420",
					"--dump-dom",
					`--screenshot=${join(out, name + ".png")}`,
					"--virtual-time-budget=18000",
					pathToFileURL(page).href
				],
				{ encoding: "utf8", windowsHide: true, timeout: 45000, maxBuffer: 2 * 1024 * 1024 }
			);
			writeFileSync(join(out, name + ".dom.html"), browser.stdout || "");
			const encoded = browser.stdout?.match(/<pre id="qa-result"[^>]*>([\s\S]*?)<\/pre>/)?.[1];
			assert.ok(
				encoded,
				`No report for ${name}; evidence ${out}; ${browser.error || browser.stderr?.slice(-300)}`
			);
			const report = JSON.parse(
				encoded
					.replaceAll("&quot;", '"')
					.replaceAll("&lt;", "<")
					.replaceAll("&gt;", ">")
					.replaceAll("&amp;", "&")
			);
			assert.equal(report.result, "PASS", `${name}: ${JSON.stringify(report)}; evidence ${out}`);
			if (report.measurement) {
				const m = report.measurement;
				assert.deepEqual(m.errors, []);
				// "original" is a second display, which has Clipboard too.
				assert.equal(m.actions.length, name.endsWith("collapsed") ? 0 : 7);
				for (let i = 1; i < m.actions.length; i++)
					assert.ok(
						m.actions[i].x >= m.actions[i - 1].x + m.actions[i - 1].width,
						"no overlapping controls"
					);
				if (["dark-expanded", "light-expanded", "dpi125", "dpi150", "dpi200"].includes(name)) {
					assert.ok(
						Math.abs(m.notch.width - 375) < 0.06 && Math.abs(m.notch.height - (230 + 42)) < 0.06,
						"reference dimensions across themes/DPR"
					);
					assert.ok(
						Math.abs(m.action.width - 32) < 0.06 && Math.abs(m.action.icon.width - 14) < 0.06,
						"logical target across DPR"
					);
				}
			}
			reports.push({ name, dpr, ...report });
			if (name !== "behavior") pictures.push(name);
		}
		writeFileSync(
			join(out, "report.json"),
			JSON.stringify(
				{
					result: "PASS",
					scope:
						"Isolated real React components, synthetic IPC, CSS states and Chromium DPR emulation; not Windows native acceptance",
					reports
				},
				null,
				2
			)
		);
		writeFileSync(
			join(out, "index.html"),
			`<!doctype html><html lang="ar" dir="rtl"><meta charset="utf-8"><title>M6.2 Option A</title><style>body{font:15px Segoe UI;background:#eef1f5;padding:24px}section{display:inline-block;vertical-align:top;background:white;margin:8px;padding:10px;border-radius:12px}img{display:block;max-width:560px}h2{font-size:14px}</style><h1>M6.2 — Option A implementation</h1><p>المكوّن الإنتاجي الحقيقي ببيانات وIPC وهميين. الصور 1:1 عند DPR1. عينات125/150/200 محاكاة Chromium وليست قبول Windows DPI. حركات الجسم مثبتة؛ Hover/Pressed تفعيل معزول لقواعد CSS الأصلية وليسا ملاحظة لتفاعل Windows.</p>${pictures.map((p) => `<section><h2>${p}</h2><a href="${p}.png"><img src="${p}.png"></a></section>`).join("")}</html>`
		);
		console.log(
			`${reports[0].checks.length} behavioral assertions + ${reports.length - 1} visual scenarios PASS; evidence ${out}`
		);
	}
);

test("Notch is only an open destination; existing dimensions remain protected", () => {
	const action = readFileSync("src/components/NotchClipboardAction.tsx", "utf8");
	assert.deepEqual(
		[...action.matchAll(/invoke\("([^"]+)"/g)].map((m) => m[1]),
		["clipboard_open"]
	);
	assert.doesNotMatch(
		action,
		/clipboard_(?:configure|action|snapshot|status)|localStorage|fetch\(|console\./
	);
	const app = readFileSync("src/App.tsx", "utf8");
	// On every display that shows a Notch, not only the first.
	assert.match(app, /<NotchClipboardAction \/>/);
	assert.doesNotMatch(app, /windowLabel === "main" && <NotchClipboardAction/);
	assert.match(app, /const COMMAND_CENTER_WIDTH = 375/);
	assert.match(app, /bloomMode === "command-center"\) return isOpen \? 230 \+ navHeight : 36/);
	assert.match(readFileSync("src/notchPages.ts", "utf8"), /NOTCH_NAV_HEIGHT = 42;/);
});
