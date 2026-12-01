import { expect, test } from "bun:test";
import {
	indexLauncherApps,
	searchLauncherApps,
	normalizeLauncherText
} from "../src/launcherSearch";
import type { AppInfo } from "../src/dockApps";

const app = (name: string, path: string): AppInfo => ({
	name,
	path,
	icon: null,
	is_running: false
});
const apps = [
	app("Adobe Photoshop 2027", "C:\\Photoshop.exe"),
	app("Visual Studio Code", "C:\\Code.exe"),
	app("Figma", "figma.desktop"),
	app("مُفَكِّرة", "notepad.desktop"),
	app("Adobe Photoshop 2027", "c:\\photoshop.exe")
];
test("searches installed names, Arabic aliases and acronyms without inventing uninstalled apps", () => {
	const index = indexLauncherApps(apps);
	expect(searchLauncherApps(index, "فوتوشوب").map((a) => a.path)).toEqual(["C:\\Photoshop.exe"]);
	expect(searchLauncherApps(index, "vsc")[0].name).toBe("Visual Studio Code");
	expect(searchLauncherApps(index, "photo")[0].name).toBe("Adobe Photoshop 2027");
	expect(searchLauncherApps(index, "مفكرة")[0].path).toBe("notepad.desktop");
	expect(searchLauncherApps(index, "واتساب")).toEqual([]);
});
test("normalizes Arabic marks, tatweel, alef/ya variants and English case", () => {
	expect(normalizeLauncherText("إِلَــى المُفَكِّرَة")).toBe("الي المفكره");
	const index = indexLauncherApps(apps);
	expect(searchLauncherApps(index, "PHOTOSHOP")[0].path).toBe("C:\\Photoshop.exe");
	expect(searchLauncherApps(index, "فُوتُـوشُوب")[0].path).toBe("C:\\Photoshop.exe");
	expect(searchLauncherApps(index, "مُفكّرة")[0].path).toBe("notepad.desktop");
});
test("opaque native identities keep duplicate names and AUMID/PWA rows stable", () => {
	const input = [
		{ id: "app-0000000000000003", name: "Design" },
		{ id: "app-0000000000000001", name: "Design" },
		{ id: "app-0000000000000002", name: "Design" }
	];
	const first = searchLauncherApps(indexLauncherApps(input), "design");
	expect(first.map((a) => a.id)).toEqual([...input.map((a) => a.id)].sort());
	expect(searchLauncherApps(indexLauncherApps([...input].reverse()), "design")).toEqual(first);
	expect(searchLauncherApps(indexLauncherApps(input), "", 999)).toHaveLength(3);
});
test("exact then prefix then partial ranking and identity ties survive input reorder", () => {
	const input = [
		app("The Code Editor", "c"),
		app("Code Editor", "b"),
		app("Code", "a"),
		app("Code Editor", "d")
	];
	const ordered = searchLauncherApps(indexLauncherApps(input), "code").map((a) => a.path);
	expect(ordered).toEqual(["a", "b", "d", "c"]);
	expect(searchLauncherApps(indexLauncherApps(input.reverse()), "code").map((a) => a.path)).toEqual(
		ordered
	);
});
test("keeps distinct PWA identities and bounds results", () => {
	const index = indexLauncherApps([
		...apps,
		app("Figma", "figma.second"),
		app("", "empty"),
		app("Unknown", "")
	]);
	expect(index.length).toBe(5);
	expect(
		searchLauncherApps(index, "figma")
			.map((a) => a.path)
			.sort()
	).toEqual(["figma.desktop", "figma.second"]);
	expect(searchLauncherApps(index, "", 2)).toHaveLength(2);
	expect(searchLauncherApps(index, "", -1)).toEqual([]);
});
test("prefers exact names and matches multiword queries regardless of order", () => {
	const index = indexLauncherApps([
		app("Code Editor", "a"),
		app("Code", "b"),
		app("Visual Studio Code", "c")
	]);
	expect(searchLauncherApps(index, "code")[0].path).toBe("b");
	expect(searchLauncherApps(index, "code visual")[0].path).toBe("c");
	expect(searchLauncherApps(index, " ; $(run) ")).toEqual([]);
});
