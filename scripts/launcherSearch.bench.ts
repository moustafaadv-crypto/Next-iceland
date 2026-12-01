// Synthetic CPU-only benchmark. Does not enumerate installed apps or create windows.
import { indexLauncherApps, searchLauncherApps } from "../src/launcherSearch";
const names = [
	"Adobe Photoshop",
	"Visual Studio Code",
	"مُفَكِّرة",
	"Figma",
	"Terminal",
	"Design PWA",
	"Calculator",
	"Chrome",
	"Blender",
	"Editor"
];
const apps = Array.from({ length: 5000 }, (_, i) => ({
	id: `app-${i.toString(16).padStart(16, "0")}`,
	name: `${names[i % names.length]} ${i}`
}));
const queries = [
	"photo",
	"فُوتُـوشُوب",
	"code visual",
	"مفكرة",
	"fig",
	"editor 23",
	"nothing-found",
	"",
	"ترمينال",
	"vsc"
];
const started = performance.now();
const index = indexLauncherApps(apps);
const indexMs = performance.now() - started;
for (let i = 0; i < 200; i++) searchLauncherApps(index, queries[i % queries.length]);
const samples: number[] = [];
let checksum = 0;
for (let i = 0; i < 2000; i++) {
	const start = performance.now();
	checksum += searchLauncherApps(index, queries[i % queries.length]).length;
	samples.push(performance.now() - start);
}
samples.sort((a, b) => a - b);
console.log(
	JSON.stringify(
		{
			runtime: `Bun ${Bun.version}`,
			platform: process.platform,
			arch: process.arch,
			items: apps.length,
			queries: queries.length,
			warmups: 200,
			samples: samples.length,
			visibleLimit: 7,
			indexMs,
			p50Ms: samples[Math.floor(samples.length * 0.5)],
			p95Ms: samples[Math.ceil(samples.length * 0.95) - 1],
			maxMs: samples.at(-1),
			checksum,
			scope:
				"synthetic search only; excludes IPC, native discovery, WebView rendering, CPU/RAM baseline"
		},
		null,
		2
	)
);
