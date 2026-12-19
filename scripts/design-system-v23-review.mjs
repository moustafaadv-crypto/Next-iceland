import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { pathToFileURL } from "node:url";
import { createHash } from "node:crypto";
const out = path.resolve(process.env.BLOOM_V23_REVIEW_DIR || "../source-reconciliation-v23/review"),
	evidence = path.resolve(out, "../evidence"),
	edge = path.join(process.env["ProgramFiles(x86)"], "Microsoft/Edge/Application/msedge.exe");
const inside = (child, parent) => child === parent || child.startsWith(parent + path.sep);
if (
	inside(out, path.resolve("E:/Mine/Work/Projects/Custom Island/bloom-next")) ||
	(inside(out, process.cwd()) && !inside(out, path.resolve("logs")))
)
	throw Error("Review output must not be a source directory or read-only reference.");
fs.mkdirSync(evidence, { recursive: true });
fs.mkdirSync(path.join(out, "screenshots"), { recursive: true });
fs.mkdirSync(path.join(out, "frames"), { recursive: true });
fs.copyFileSync("scripts/design-system-v23-probe.js", path.join(out, "probe.js"));
const historic = [
	["v21", "E:/Mine/Work/Projects/Custom Island/design-system-v21-review/interactive/after"],
	["v22", path.resolve("review-v22/after")]
];
const provenance = {};
for (const [label, src] of historic) {
	const dir = path.join(out, label, "preview");
	fs.mkdirSync(dir, { recursive: true });
	provenance[label] = {};
	for (const name of fs
		.readdirSync(src)
		.filter(
			(n) =>
				/^source\.(html|css|js)$/.test(n) ||
				n === "measure.js" ||
				/^(bloom.*|windows-11)\.png$/.test(n)
		)) {
		const data = fs.readFileSync(path.join(src, name));
		fs.writeFileSync(path.join(dir, name), data);
		provenance[label][name] = createHash("sha256").update(data).digest("hex");
	}
}
fs.writeFileSync(path.join(out, "historical-provenance.json"), JSON.stringify(provenance, null, 2));
const cases = [];
for (const tab of [
	"general",
	"appearance",
	"notch",
	"dock",
	"overlays",
	"launcher",
	"clipboard",
	"about"
])
	for (const theme of ["light", "dark"])
		for (const material of ["solid", "translucent"])
			for (const [width, height] of [
				[620, 560],
				[960, 720]
			])
				cases.push({ tab, theme, material, width, height });
for (const theme of ["custom", "adaptive"])
	for (const material of ["solid", "translucent"])
		for (const brightness of ["0.55", "0.56", "0.95"])
			cases.push({
				tab: "clipboard",
				theme,
				material,
				brightness,
				width: 740,
				height: 560,
				color: "#ffff00"
			});
for (const tab of ["clipboard", "launcher"])
	for (const material of ["solid", "translucent"])
		cases.push({ tab, theme: "light", material, width: 740, height: 560, cycle: "true" });
for (const c of [
	{ profile: "loading" },
	{ profile: "clipboard-pending" },
	{ fault: "clipboard" },
	{ state: "switch-focus" },
	{ scenario: "clipboard-contract" }
])
	cases.push({
		tab: "clipboard",
		theme: "light",
		material: "solid",
		width: 740,
		height: 560,
		...c
	});
cases.push({
	tab: "clipboard",
	theme: "light",
	material: "solid",
	width: 740,
	height: 560,
	fault: "clipboard",
	scenario: "clipboard-recovery"
});
for (const profile of ["pending", "hotkey-loading", "hotkey-registered", "hotkey-conflict"])
	cases.push({
		tab: "launcher",
		theme: "light",
		material: "solid",
		width: 740,
		height: 560,
		profile
	});
cases.push(
	{ tab: "general", theme: "light", width: 740, height: 560, scenario: "integration" },
	{ tab: "general", theme: "light", width: 740, height: 560, fault: "load" }
);
for (const media of ["forced", "reduced"])
	cases.push({
		tab: "clipboard",
		theme: "light",
		width: 740,
		height: 560,
		state: "switch-focus",
		media
	});
for (const stage of ["v21", "v22"])
	for (const tab of ["clipboard", "launcher"])
		cases.push({ stage, tab, theme: "light", width: 740, height: 560 });
for (const theme of ["light", "dark"])
	cases.push({ stage: "primitives", theme, width: 740, height: 560 });
const filters = process.argv.slice(2);
for (const tab of ["clipboard", "launcher"])
	for (const theme of ["light", "dark"])
		for (const backdrop of ["#000000", "#ffffff"])
			cases.push({ tab, theme, material: "translucent", width: 740, height: 560, backdrop });
for (const tab of ["appearance", "notch", "dock"])
	for (const theme of ["light", "dark"])
		for (const material of ["solid", "translucent"])
			cases.push({ tab, theme, material, width: 960, height: 720, profile: "full", expand: "1" });
const results = [];
for (const c of cases) {
	const name = [
		c.stage || "current",
		c.tab || "controls",
		c.theme,
		c.material || "solid",
		c.width,
		c.brightness,
		c.cycle && "cycle",
		c.profile,
		c.fault,
		c.state,
		c.scenario,
		c.media,
		c.backdrop
	]
		.filter(Boolean)
		.join("-");
	if (filters.length && !filters.some((f) => name.includes(f))) continue;
	const url = `../${c.stage || "current"}/preview/source.html?${new URLSearchParams(c)}`;
	const html = path.join(out, "frames", name + ".html");
	fs.writeFileSync(
		html,
		`<!doctype html><html><meta charset="utf-8"><body style="margin:0;background:${c.backdrop || "#afbac6"}"><iframe title="Synthetic Settings" style="border:0;width:${c.width}px;height:${c.height}px" src="${url}"></iframe><script src="../probe.js"></script></body></html>`
	);
	const args = [
		"--headless",
		"--disable-gpu",
		"--disable-extensions",
		"--disable-background-networking",
		"--no-first-run",
		"--allow-file-access-from-files",
		`--window-size=${c.width + 24},${c.height + 90}`,
		"--virtual-time-budget=6500",
		"--dump-dom",
		"--user-data-dir=" + path.join(evidence, "browser-profile"),
		"--screenshot=" + path.join(out, "screenshots", name + ".png")
	];
	if (c.media === "forced") args.push("--force-high-contrast");
	if (c.media === "reduced") args.push("--force-prefers-reduced-motion");
	if (c.stage === "v21") {
		const clean = path.join(out, "frames", name + "-unobserved.html");
		fs.writeFileSync(
			clean,
			`<!doctype html><html><body style="margin:0;background:#afbac6"><iframe style="border:0;width:${c.width}px;height:${c.height}px" src="${url}"></iframe></body></html>`
		);
		const cleanArgs = args.map((a) =>
			a.startsWith("--virtual-time-budget=")
				? "--virtual-time-budget=16000"
				: a.startsWith("--screenshot=")
					? "--screenshot=" + path.join(out, "screenshots", name + "-unobserved.png")
					: a
		);
		spawnSync(edge, [...cleanArgs, pathToFileURL(clean).href], {
			encoding: "utf8",
			windowsHide: true,
			timeout: 40000,
			maxBuffer: 10 * 1024 * 1024
		});
	}
	const r = spawnSync(edge, [...args, pathToFileURL(html).href + "?" + new URLSearchParams(c)], {
		encoding: "utf8",
		windowsHide: true,
		timeout: 40000,
		maxBuffer: 10 * 1024 * 1024
	});
	const m = r.stdout?.match(/<pre id="v23-report"[^>]*>([\s\S]*?)<\/pre>/);
	const report = m
		? JSON.parse(
				m[1]
					.replaceAll("&lt;", "<")
					.replaceAll("&gt;", ">")
					.replaceAll("&quot;", '"')
					.replaceAll("&amp;", "&")
			)
		: { error: "Missing report", stderr: r.stderr?.slice(-300) };
	const item = { name, case: c, ...report };
	results.push(item);
	fs.writeFileSync(path.join(evidence, name + ".json"), JSON.stringify(item, null, 2));
	console.log(
		name,
		report.error ||
			`${report.samples?.length} samples / ${report.samples?.filter((s) => s.ratio < s.target).length} text/icon failures / ${report.boundaries?.filter((s) => s.ratio < s.target).length} boundary failures`
	);
}
const previous =
	filters.length && fs.existsSync(path.join(out, "renders.json"))
		? JSON.parse(fs.readFileSync(path.join(out, "renders.json"), "utf8"))
		: [];
fs.writeFileSync(
	path.join(out, "renders.json"),
	JSON.stringify(
		[...previous.filter((p) => !results.some((r) => r.name === p.name)), ...results],
		null,
		2
	)
);
if (
	results.some((r) => r.error || r.source?.errors?.length || r.source?.checks?.some((c) => !c.pass))
)
	process.exitCode = 1;
