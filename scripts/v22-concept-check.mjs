import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { pathToFileURL } from "node:url";
const base = path.resolve("review-v22"),
	dir = path.join(base, "concepts"),
	edge = path.join(process.env["ProgramFiles(x86)"], "Microsoft/Edge/Application/msedge.exe");
fs.copyFileSync("scripts/v22-concept-smoke.js", path.join(dir, "smoke.js"));
fs.writeFileSync(
	path.join(dir, "test.html"),
	fs
		.readFileSync(path.join(dir, "lab.html"), "utf8")
		.replace("</html>", '<script src="smoke.js"></script></html>')
);
const reports = [];
for (const option of ["A", "B", "C"])
	for (const theme of ["light", "dark"])
		for (const size of ["compact", "expanded"]) {
			const smoke = theme === "dark" && size === "expanded",
				name = `${option}-${theme}-${size}`;
			const r = spawnSync(
				edge,
				[
					"--headless",
					"--disable-gpu",
					"--disable-extensions",
					"--disable-background-networking",
					"--no-first-run",
					"--allow-file-access-from-files",
					`--window-size=${size === "compact" ? 520 : 1100},950`,
					"--virtual-time-budget=9500",
					"--dump-dom",
					"--user-data-dir=" + path.resolve("logs/v22-synthetic-edge-profile"),
					"--screenshot=" + path.join(dir, name + ".png"),
					pathToFileURL(path.join(dir, smoke ? "test.html" : "lab.html")).href +
						"?" +
						new URLSearchParams({ option, theme, size })
				],
				{ encoding: "utf8", windowsHide: true, timeout: 40000, maxBuffer: 8 * 1024 * 1024 }
			);
			const match = r.stdout?.match(/<pre[^>]*id="smoke-report"[^>]*>([\s\S]*?)<\/pre>/),
				checks = match
					? JSON.parse(
							match[1]
								.replaceAll("&quot;", '"')
								.replaceAll("&gt;", ">")
								.replaceAll("&lt;", "<")
								.replaceAll("&amp;", "&")
						)
					: null;
			reports.push({ name, checks, rendered: !!r.stdout?.includes("Bloom Next") });
			console.log(name, checks ? checks.filter((c) => !c.pass) : "visual");
			if (smoke && !checks) process.exitCode = 1;
			// Keep the named theme/size screenshot at the initial home state; smoke changes state.
			if (smoke) spawnSync(edge, ["--headless", "--disable-gpu", "--disable-background-networking",
				"--no-first-run", "--allow-file-access-from-files", "--window-size=1100,950",
				"--virtual-time-budget=1500", "--dump-dom",
				"--user-data-dir=" + path.resolve("logs/v22-synthetic-edge-profile"),
				"--screenshot=" + path.join(dir, name + ".png"),
				pathToFileURL(path.join(dir, "lab.html")).href + "?" + new URLSearchParams({option,theme,size})
			], {encoding:"utf8",windowsHide:true,timeout:40000,maxBuffer:8*1024*1024});
		}
fs.writeFileSync(path.join(dir, "verification.json"), JSON.stringify(reports, null, 2));
if (reports.some((r) => !r.rendered || r.checks?.some((c) => !c.pass))) process.exitCode = 1;
