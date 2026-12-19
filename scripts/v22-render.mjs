import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { pathToFileURL } from "node:url";
const stage = process.argv[2] || "before",
	base = path.resolve("review-v22"),
	dir = path.join(base, stage);
fs.copyFileSync("scripts/v22-measure.js", path.join(dir, "measure.js"));
const html = fs.readFileSync(path.join(dir, "source.html"), "utf8");
if (!html.includes("measure.js"))
	fs.writeFileSync(
		path.join(dir, "source.html"),
		html.replace("</body>", '<script src="measure.js"></script></body>')
	);
const edge = path.join(process.env["ProgramFiles(x86)"], "Microsoft/Edge/Application/msedge.exe");
const cases =
	stage === "before"
		? ["clipboard", "launcher"].flatMap((tab) =>
				["light", "dark"].map((theme) => ({ tab, theme, width: 740 }))
			)
		: ["general", "appearance", "notch", "dock", "overlays", "launcher", "clipboard", "about"]
				.flatMap((tab) => ["light", "dark"].map((theme) => ({ tab, theme, width: 740 })))
				.concat(
					["custom", "adaptive"].flatMap((theme) =>
						["launcher", "clipboard"].map((tab) => ({ tab, theme, width: 620 }))
					),
					[
						{ tab: "launcher", theme: "light", width: 620, profile: "pending" },
						{ tab: "clipboard", theme: "dark", width: 620, profile: "loading" },
						{ tab: "general", theme: "light", width: 740, fault: "load" },
						{ tab: "general", theme: "dark", width: 740, scenario: "integration" }
					]
				);
if (stage === "after")
	for (const theme of ["custom", "adaptive"])
		for (const brightness of ["0.55", "0.56", "0.95"])
			cases.push({ tab: "clipboard", theme, width: 620, brightness, color: "#ffff00" });
const reports = [];
for (const c of cases) {
	const name = `${c.tab}-${c.theme}-${c.width}${c.profile ? "-" + c.profile : ""}${c.fault ? "-" + c.fault : ""}${c.scenario ? "-" + c.scenario : ""}${c.brightness ? "-brightness-" + c.brightness : ""}`;
	const r = spawnSync(
		edge,
		[
			"--headless",
			"--disable-gpu",
			"--disable-extensions",
			"--disable-background-networking",
			"--no-first-run",
			"--allow-file-access-from-files",
			`--window-size=${c.width},800`,
			"--virtual-time-budget=6500",
			"--dump-dom",
			"--user-data-dir=" + path.resolve("logs/v22-synthetic-edge-profile"),
			"--screenshot=" + path.join(dir, name + ".png"),
			pathToFileURL(path.join(dir, "source.html")).href + "?" + new URLSearchParams(c)
		],
		{ encoding: "utf8", windowsHide: true, timeout: 40000, maxBuffer: 8 * 1024 * 1024 }
	);
	const decode = (s) =>
		s
			.replaceAll("&lt;", "<")
			.replaceAll("&gt;", ">")
			.replaceAll("&quot;", '"')
			.replaceAll("&amp;", "&");
	const extract = (id) => {
		const m = r.stdout?.match(new RegExp(`<pre id="${id}"[^>]*>([\\s\\S]*?)</pre>`));
		return m ? JSON.parse(decode(m[1])) : null;
	};
	const contrast = extract("contrast-report"),
		source = extract("source-report");
	reports.push({
		name,
		contrast,
		geometry: source?.geometry,
		errors: source?.errors,
		checks: source?.checks
	});
	console.log(name, contrast?.samples.length, source?.errors);
}
fs.writeFileSync(path.join(dir, "verification.json"), JSON.stringify(reports, null, 2));
if (reports.some((r) => !r.contrast || r.errors?.length || r.checks?.some((c) => !c.pass)))
	process.exitCode = 1;
