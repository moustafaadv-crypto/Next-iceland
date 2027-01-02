import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import inventory from "./settings-v2-inventory.json";
import { findSettings, PAGES, settingById, SETTINGS, type RowId } from "../src/settings/catalog";
import {
	accentPatch,
	colorPatch,
	DEFAULTS,
	dockPlaceOn,
	edgeDelay,
	edgeDelayPatch,
	isChanged,
	isHex,
	nearestStop,
	read,
	resetPatch,
	ROW_KEYS,
	STOPS,
	toggleDockPlace,
	typedStop
} from "../src/settings/values";

const saved =
	(values: Record<string, string | null> = {}) =>
	(key: string) =>
		values[key] ?? null;
const source = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");

test("six pages, 26 settings in view and the rest behind More", () => {
	expect(PAGES.map((page) => page.label)).toEqual([
		"General",
		"Look",
		"Notch",
		"Dock",
		"Volume & brightness",
		"Search & Clipboard"
	]);
	expect(new Set(SETTINGS.map((row) => row.id)).size).toBe(SETTINGS.length);
	expect(SETTINGS.filter((row) => !row.more)).toHaveLength(26);
	expect(SETTINGS.filter((row) => row.more)).toHaveLength(17);
});

test("each of the 84 settings from before has a place now, or a reason it left", () => {
	expect(inventory).toHaveLength(84);
	expect(new Set(inventory.map((old) => old.id)).size).toBe(84);
	const gone: string[] = [];
	for (const old of inventory as { id: string; keys: string[]; row?: string; removed?: string }[]) {
		if (!old.row) {
			expect(old.removed, old.id).toBeTruthy();
			gone.push(old.id);
			continue;
		}
		expect(settingById(old.row), old.id).toBeDefined();
		const kept = ["keys", "clipboard"].includes(old.row);
		// The search shortcut and the Clipboard are saved by their services.
		for (const key of old.keys)
			if (!kept || key.startsWith("bloom-dock"))
				expect(
					// The theme and its colour were one row's work.
					[...(ROW_KEYS[old.row as RowId] ?? []), ...(old.row === "theme" ? ROW_KEYS.color! : [])],
					`${old.id} ${key}`
				).toContain(key);
	}
	expect(gone).toHaveLength(7);
});

test("defaults are the ones each surface starts with", () => {
	for (const keys of Object.values(ROW_KEYS)) expect(new Set(keys).size).toBe(keys!.length);
	const rows = new Set(Object.values(ROW_KEYS).flat());
	for (const key of Object.keys(DEFAULTS)) expect(rows, key).toContain(key);
	const surfaces = ["App.tsx", "Dock.tsx", "Overlay.tsx", "theme.ts", "radiusSettings.ts"]
		.map((name) => source("src/" + name))
		.join("\n");
	// `settingState(set, fallback)` is what a surface goes back to on Reset.
	const pattern =
		/"(bloom-[a-z0-9-]+)":\s*settingState\(\s*\w+,\s*("[^"]*"|true|false|[\d.]+)\s*\)/g;
	let compared = 0;
	for (const [, key, fallback] of surfaces.matchAll(pattern)) {
		if (!(key in DEFAULTS)) continue;
		const value = fallback.replaceAll('"', "");
		expect(Number(value) === Number(DEFAULTS[key]) || value === DEFAULTS[key], key).toBe(true);
		compared++;
	}
	expect(compared).toBeGreaterThan(20);
});

test("every saved setting is read by a surface or the backend", () => {
	const everything = [
		"src/App.tsx",
		"src/Dock.tsx",
		"src/Overlay.tsx",
		"src/theme.ts",
		"src/radiusSettings.ts",
		"src/notchItems.ts",
		"src/units.ts",
		"src/musicSettings.ts",
		"src/notchSizing.ts",
		"src/notchPanel.ts",
		"src/hooks/useWeather.ts",
		"src/hooks/useShelf.ts",
		"src/timerChime.ts",
		"src-tauri/src/services.rs",
		"src-tauri/src/multi_monitor.rs",
		"src-tauri/src/commands.rs",
		"src-tauri/src/main.rs",
		"src-tauri/src/launcher_window.rs",
		"src-tauri/src/clipboard_native.rs",
		"src-tauri/src/shelf.rs"
	]
		.map((path) => {
			try {
				return source(path);
			} catch {
				return "";
			}
		})
		.join("\n");
	const composed = /^bloom-notch-(width|card)-/;
	const unread = [...new Set(Object.values(ROW_KEYS).flat())].filter(
		(key) => !composed.test(key!) && !everything.includes(key!)
	);
	expect(unread).toEqual([]);
});

test("search finds settings in Arabic, English and the wrong keyboard", () => {
	const first = (query: string) => findSettings(query)[0]?.id;
	expect(first("بطارية")).toBe("battery");
	expect(first("battery")).toBe("battery");
	expect(first("لاشففثقغ")).toBe("battery"); // "battery" typed in Arabic
	expect(first("الصوت")).toBe("volume");
	expect(first("hgw,j")).toBe("volume"); // "الصوت" typed in English
	expect(first("إضاءه")).toBe("brightness");
	expect(first("fullscreen")).toBe("where");
	expect(first("Theme")).toBe("theme");
	expect(findSettings("  ")).toEqual([]);
	expect(findSettings("zzzz")).toEqual([]);
	expect(findSettings("a", 3)).toHaveLength(3);
});

test("a row knows when it is away from its default", () => {
	for (const { id } of SETTINGS) expect(isChanged(id, saved()), id).toBe(false);
	// On every display by default; "1,2" is the same while two are connected.
	expect(isChanged("where", saved({ "bloom-dock-displays": "1,2" }), 2)).toBe(false);
	expect(isChanged("where", saved({ "bloom-dock-displays": "1,2" }), 3)).toBe(true);
	expect(isChanged("where", saved({ "bloom-overlay-displays": "primary" }), 2)).toBe(true);
	expect(isChanged("where", saved({ "bloom-notch-displays": "" }), 1)).toBe(true);
	expect(isChanged("size", saved({ "bloom-scale": "1.0" }))).toBe(false);
	expect(isChanged("size", saved({ "bloom-scale": "1.1" }))).toBe(true);
	// A colour kept from before is no change while the theme is Dark.
	expect(isChanged("color", saved({ "bloom-theme-color": "#111111" }))).toBe(false);
	expect(
		isChanged("color", saved({ "bloom-theme-color": "#111111", "bloom-theme-mode": "custom" }))
	).toBe(true);
	// The weather named the city itself.
	expect(isChanged("city", saved({ "bloom-weather-city": "Cairo" }))).toBe(false);
	expect(isChanged("folders", saved({ "bloom-dock-extras-recycle-bin": "false" }))).toBe(false);
	expect(resetPatch("music")).toEqual({
		"bloom-music-mode-enabled": null,
		"bloom-music-compact-notch": null
	});
});

test("old names and words are still understood", () => {
	expect(read(saved({ "bloom-notch-radius": "12" }), "bloom-corner-radius")).toBe("12");
	expect(read(saved({ "bloom-dock-mode": "auto-hide" }), "bloom-dock-mode")).toBe("smart");
});

test("sliders stop finely near the usual value, and take any typed number", () => {
	for (const stops of Object.values(STOPS))
		expect([...stops].sort((a, b) => a - b)).toEqual([...stops]);
	expect(STOPS.opacity[nearestStop(STOPS.opacity, 37)]).toBe(35);
	expect(typedStop(STOPS.opacity, "37")).toBe(37);
	expect(typedStop(STOPS.opacity, "٣٧%")).toBe(37);
	expect(typedStop(STOPS.opacity, "400")).toBe(100);
	expect(typedStop(STOPS.opacity, "x")).toBeNull();
});

test("a picked colour is kept as itself; the Windows accent stays dark enough", () => {
	expect(isHex("0e5a6b") && isHex("#0E5A6B") && !isHex("#0E5A6")).toBe(true);
	const patch = colorPatch("0e5a6b");
	expect(patch["bloom-theme-color"]).toBe("#0E5A6B");
	expect(Number(patch["bloom-theme-brightness"])).toBeCloseTo(0.24, 1);
	expect(Number(accentPatch("#99ccff")["bloom-theme-brightness"])).toBe(0.35);
});

test("one wait for every edge, and nothing chosen when they differ", () => {
	expect(edgeDelay(saved())).toBe("Short");
	expect(edgeDelay(saved(edgeDelayPatch("Long")))).toBe("Long");
	expect(edgeDelay(saved({ "bloom-overlay-edge-delay": "50" }))).toBe("");
});

test("one Dock place turns on alone and the last one closes it", () => {
	const drives = ["C", "D"];
	const on = toggleDockPlace(saved(), { kind: "drive", id: "D" }, drives);
	expect(dockPlaceOn(saved(on), { kind: "drive", id: "D" })).toBe(true);
	expect(dockPlaceOn(saved(on), { kind: "drive", id: "C" })).toBe(false);
	expect(dockPlaceOn(saved(on), { kind: "bin" })).toBe(false);
	const off = toggleDockPlace(saved(on), { kind: "drive", id: "D" }, drives);
	expect(off["bloom-dock-extras-position"]).toBe("off");
});
