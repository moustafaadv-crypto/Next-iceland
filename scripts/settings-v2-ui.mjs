import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { pathToFileURL } from "node:url";
const b = path.resolve(process.env.BLOOM_SETTINGS_REVIEW_DIR || "logs/settings-v23"),
	out = path.join(b, "preview"),
	edge = path.join(process.env["ProgramFiles(x86)"], "Microsoft/Edge/Application/msedge.exe");
const cases = [];
const inside = (child, parent) => child === parent || child.startsWith(parent + path.sep);
if (
	inside(b, path.resolve("E:/Mine/Work/Projects/Custom Island/bloom-next")) ||
	(inside(b, process.cwd()) && !inside(b, path.resolve("logs")))
)
	throw Error("Review output must not be a source directory or read-only reference.");
for (const tab of [
	"general",
	"appearance",
	"clipboard",
	"launcher",
	"notch",
	"dock",
	"overlays",
	"about"
])
	for (const theme of ["dark", "light"])
		for (const [width, height] of [
			[740, 560],
			[620, 560],
			[960, 720]
		])
			cases.push({
				name: `${tab}-${theme}-${width}`,
				tab,
				theme,
				width,
				height,
				profile: ["appearance", "dock", "notch"].includes(tab) ? "full" : "defaults"
			});
for (const fault of ["load", "autostart", "export", "export-pending", "import-pending"])
	cases.push({ name: "fault-" + fault, tab: "general", fault, width: 740, height: 560 });
cases.push(
	{ name: "integration", tab: "general", scenario: "integration", width: 740, height: 560 },
	{ name: "launcher-pending", tab: "launcher", profile: "pending", width: 740, height: 560 },
	{ name: "notch-limited", tab: "notch", profile: "limited", width: 740, height: 560 }
);
cases.push(
	{ name: "clipboard-focus", tab: "clipboard", state: "focus", width: 740, height: 560 },
	{ name: "general-hover", tab: "general", state: "hover", width: 740, height: 560 },
	{ name: "clipboard-loading", tab: "clipboard", profile: "loading", width: 740, height: 560 }
);
const selected = process.argv.slice(2);
cases.push(
	{
		name: "clipboard-switch-focus",
		tab: "clipboard",
		state: "switch-focus",
		width: 740,
		height: 560
	},
	{
		name: "clipboard-pending",
		tab: "clipboard",
		profile: "clipboard-pending",
		width: 740,
		height: 560
	},
	{ name: "clipboard-error", tab: "clipboard", fault: "clipboard", width: 740, height: 560 },
	{
		name: "clipboard-contract",
		tab: "clipboard",
		scenario: "clipboard-contract",
		width: 740,
		height: 560
	}
);
if (selected.length)
	for (let i = cases.length - 1; i >= 0; i--)
		if (!selected.some((n) => cases[i].name.startsWith(n))) cases.splice(i, 1);
const results = [];
for (const c of cases) {
	const frame = path.join(out, "render-" + c.name + ".html");
	fs.writeFileSync(
		frame,
		`<html><body style="margin:0;background:#afbac6"><script>addEventListener('message',e=>{let p=document.createElement('pre');p.id='result';p.hidden=true;p.textContent=JSON.stringify(e.data);document.body.append(p)})</script><iframe style="border:0;width:${c.width}px;height:${c.height}px" src="source.html?${new URLSearchParams({ tab: c.tab, theme: c.theme || "dark", profile: c.profile || "defaults", ...(c.fault ? { fault: c.fault } : {}), ...(c.scenario ? { scenario: c.scenario } : {}), ...(c.state ? { state: c.state } : {}) })}"></iframe></body></html>`
	);
	const r = spawnSync(
		edge,
		[
			"--headless",
			"--disable-gpu",
			"--disable-extensions",
			"--disable-background-networking",
			"--no-first-run",
			"--allow-file-access-from-files",
			`--window-size=${c.width + 24},${c.height + 90}`,
			"--virtual-time-budget=16000",
			"--dump-dom",
			"--user-data-dir=" + path.join(b, "edge-render-" + c.name),
			"--screenshot=" + path.join(b, c.name + ".png"),
			pathToFileURL(frame).href
		],
		{ encoding: "utf8", windowsHide: true, timeout: 45000, maxBuffer: 5 * 1024 * 1024 }
	);
	const m = r.stdout?.match(/<pre id="result"[^>]*>([\s\S]*?)<\/pre>/)?.[1];
	if (!m) throw Error(c.name);
	const report = JSON.parse(
		m
			.replaceAll("&lt;", "<")
			.replaceAll("&gt;", ">")
			.replaceAll("&amp;", "&")
			.replaceAll("&quot;", '"')
	);
	fs.writeFileSync(path.join(b, c.name + ".json"), JSON.stringify(report, null, 2));
	results.push({
		name: c.name,
		geometry: report.geometry,
		errors: report.errors,
		checks: report.checks,
		metrics: report.metrics,
		blocked: report.blocked
	});
}
const previous =
	selected.length && fs.existsSync(path.join(b, "renders.json"))
		? JSON.parse(fs.readFileSync(path.join(b, "renders.json"), "utf8"))
		: [];
fs.writeFileSync(
	path.join(b, "renders.json"),
	JSON.stringify(
		[...previous.filter((p) => !results.some((r) => r.name === p.name)), ...results],
		null,
		2
	)
);
if (
	results.some(
		(r) =>
			!r.geometry ||
			r.errors?.length ||
			r.geometry.scrollWidth > r.geometry.clientWidth + 1 ||
			r.checks?.some((c) => !c.pass)
	)
)
	process.exitCode = 1;
console.log(
	JSON.stringify(
		results.map((r) => ({
			name: r.name,
			overflow: r.geometry.scrollWidth - r.geometry.clientWidth,
			errors: r.errors,
			failed: r.checks?.filter((c) => !c.pass)
		}))
	)
);
