import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { pathToFileURL } from "node:url";
const base = path.resolve("review-v22"),
	dir = path.join(base, "concepts"),
	edge = path.join(process.env["ProgramFiles(x86)"], "Microsoft/Edge/Application/msedge.exe");
fs.copyFileSync("scripts/v22-scene.js", path.join(dir, "scene.js"));
fs.writeFileSync(
	path.join(dir, "scene.html"),
	fs
		.readFileSync(path.join(dir, "lab.html"), "utf8")
		.replace("</html>", '<script src="scene.js"></script></html>')
);
for (const option of ["A", "B", "C"])
	for (const scene of [
		"search",
		"clipboard",
		"editor",
		"workspace",
		"launch",
		"context",
		"error",
		"empty"
	]) {
		const name = `${option}-${scene}`;
		const r = spawnSync(
			edge,
			[
				"--headless",
				"--disable-gpu",
				"--disable-background-networking",
				"--no-first-run",
				"--allow-file-access-from-files",
				"--window-size=1100,950",
				"--virtual-time-budget=2500",
				"--dump-dom",
				"--user-data-dir=" + path.resolve("logs/v22-synthetic-edge-profile"),
				"--screenshot=" + path.join(dir, name + ".png"),
				pathToFileURL(path.join(dir, "scene.html")).href +
					"?" +
					new URLSearchParams({ option, scene, theme: "light" })
			],
			{ encoding: "utf8", windowsHide: true, timeout: 40000, maxBuffer: 8 * 1024 * 1024 }
		);
		if (!r.stdout?.includes("Bloom Next")) throw Error(name);
		console.log(name);
	}
