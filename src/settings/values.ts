import { followsWindows, UNITS_KEY, UNIT_KEYS } from "../units";
import { BAR_KEY, OLD_BAR_KEYS, readBarItems, type ReadSetting } from "../notchItems";
import {
	DEFAULT_ENABLED_FOLDERS,
	parseCustomFolders,
	parseEnabledFolders,
	parseHiddenDrives,
	toggleEnabledFolder,
	toggleHiddenDrive
} from "../dockExtras";
import { EDGE_DELAY_KEYS, EDGE_DELAYS } from "../surfaceEvents";
import { hexToHsl } from "../color";
import { selectedDisplay } from "../displays";
import type { RowId } from "./catalog";

export type Patch = Record<string, string | null>;

/** What each saved setting is until the user changes it. Surfaces use the same. */
export const DEFAULTS: Record<string, string> = {
	"bloom-notch-displays": "both",
	"bloom-dock-displays": "both",
	"bloom-overlay-displays": "both",
	"bloom-notch-fullscreen-autohide": "true",
	"bloom-dock-fullscreen-autohide": "true",
	"bloom-dock-win-number-enabled": "true",
	"bloom-notch-edge-delay": String(EDGE_DELAYS.Short),
	"bloom-dock-edge-delay": String(EDGE_DELAYS.Short),
	"bloom-overlay-edge-delay": String(EDGE_DELAYS.Short),
	"bloom-theme-mode": "dark",
	"bloom-theme-color": "#007aff",
	"bloom-theme-saturation": "0.5",
	"bloom-theme-brightness": "0.15",
	"bloom-theme-opacity": "0.8",
	"bloom-corner-radius": "18",
	"bloom-scale": "1",
	"bloom-edge-shine-enabled": "true",
	"bloom-corners-enabled": "false",
	"bloom-notch-mode": "fixed",
	"bloom-calendar-enabled": "true",
	"bloom-notch-command-center-enabled": "true",
	"bloom-notch-devices-enabled": "false",
	"bloom-notch-remember-panel": "true",
	"bloom-notch-default-panel": "calendar",
	"bloom-music-mode-enabled": "true",
	"bloom-music-compact-notch": "true",
	"bloom-battery-alert": "time",
	"bloom-low-battery-threshold": "20",
	"bloom-timer-sound-enabled": "true",
	"bloom-shelf-persist": "true",
	"bloom-notch-width-resting": "1",
	"bloom-notch-width-music": "1",
	"bloom-notch-width-device": "1",
	"bloom-notch-card-calendar-scale": "1",
	"bloom-notch-card-command-center-scale": "1",
	"bloom-notch-card-devices-scale": "1",
	"bloom-notch-card-music-scale": "1",
	"bloom-dock-enabled": "true",
	"bloom-dock-mode": "smart",
	"bloom-dock-preview-enabled": "true",
	"bloom-dock-cards": "attached",
	"bloom-dock-extras-position": "off",
	"bloom-dock-extras-folders": DEFAULT_ENABLED_FOLDERS,
	"bloom-dock-extras-drives": "true",
	"bloom-dock-extras-hidden-drives": "",
	"bloom-dock-extras-recycle-bin": "true",
	"bloom-dock-extras-custom-folders": "[]",
	"bloom-dock-adaptive": "false",
	"bloom-start-icon": "default",
	"bloom-dock-task-view": "false",
	"bloom-volume-overlay-enabled": "true",
	"bloom-volume-edge-enabled": "true",
	"bloom-brightness-overlay-enabled": "true",
	"bloom-brightness-edge-enabled": "true",
	"bloom-volume-side": "right",
	"bloom-clipboard-hide-in-capture": "true"
};

export const LOOK_KEYS = [
	"bloom-theme-mode",
	"bloom-theme-color",
	"bloom-theme-saturation",
	"bloom-theme-brightness",
	"bloom-theme-opacity",
	"bloom-corner-radius",
	"bloom-scale",
	"bloom-edge-shine-enabled"
];

/** The saved values behind each row. Rows left out are kept by Windows or a service. */
export const ROW_KEYS: Partial<Record<RowId, readonly string[]>> = {
	where: [
		"bloom-notch-displays",
		"bloom-dock-displays",
		"bloom-overlay-displays",
		"bloom-notch-fullscreen-autohide",
		"bloom-dock-fullscreen-autohide"
	],
	keys: ["bloom-dock-win-number-enabled"],
	units: [UNITS_KEY, ...UNIT_KEYS],
	edge: EDGE_DELAY_KEYS,
	theme: ["bloom-theme-mode"],
	color: ["bloom-theme-color", "bloom-theme-saturation", "bloom-theme-brightness"],
	opacity: ["bloom-theme-opacity"],
	round: ["bloom-corner-radius"],
	size: ["bloom-scale"],
	shine: ["bloom-edge-shine-enabled"],
	corners: ["bloom-corners-enabled"],
	"notch-show": ["bloom-notch-mode"],
	bar: [BAR_KEY, ...OLD_BAR_KEYS],
	panels: [
		"bloom-calendar-enabled",
		"bloom-notch-command-center-enabled",
		"bloom-notch-devices-enabled"
	],
	click: ["bloom-notch-remember-panel", "bloom-notch-click-to-open", "bloom-notch-default-panel"],
	music: ["bloom-music-mode-enabled", "bloom-music-compact-notch"],
	city: ["bloom-weather-lat", "bloom-weather-lon", "bloom-weather-city"],
	battery: ["bloom-battery-alert", "bloom-low-battery-threshold"],
	"timer-sound": ["bloom-timer-sound-enabled"],
	shelf: ["bloom-shelf-persist"],
	sizes: [
		"bloom-notch-width-resting",
		"bloom-notch-width-music",
		"bloom-notch-width-device",
		"bloom-notch-card-calendar-scale",
		"bloom-notch-card-command-center-scale",
		"bloom-notch-card-devices-scale",
		"bloom-notch-card-music-scale"
	],
	dock: ["bloom-dock-enabled"],
	"dock-show": ["bloom-dock-mode"],
	previews: ["bloom-dock-preview-enabled"],
	cards: ["bloom-dock-cards"],
	folders: [
		"bloom-dock-extras-position",
		"bloom-dock-extras-folders",
		"bloom-dock-extras-drives",
		"bloom-dock-extras-hidden-drives",
		"bloom-dock-extras-recycle-bin",
		"bloom-dock-extras-custom-folders"
	],
	"full-width": ["bloom-dock-adaptive"],
	"start-icon": ["bloom-start-icon"],
	"task-view": ["bloom-dock-task-view"],
	volume: ["bloom-volume-overlay-enabled", "bloom-volume-edge-enabled"],
	brightness: ["bloom-brightness-overlay-enabled", "bloom-brightness-edge-enabled"],
	sides: ["bloom-volume-side"],
	"hide-capture": ["bloom-clipboard-hide-in-capture"]
};

/** The roundness was saved under another name before. */
const OLD_NAMES: Record<string, string> = {
	"bloom-corner-radius": "bloom-notch-radius",
	"bloom-notch-remember-panel": "bloom-notch-click-to-open"
};

export function read(get: ReadSetting, key: string): string {
	const value = get(key) ?? (OLD_NAMES[key] ? get(OLD_NAMES[key]) : null) ?? DEFAULTS[key] ?? "";
	// "auto-hide" is what Smart was called before.
	return value === "auto-hide" ? "smart" : value;
}

const same = (a: string, b: string) => a === b || (a !== "" && b !== "" && Number(a) === Number(b));

/** Whether the row is away from its default: what the dot beside its name shows. */
export function isChanged(row: RowId, get: ReadSetting, displays = 1): boolean {
	const nothing: ReadSetting = () => null;
	if (row === "units") return !followsWindows(get);
	if (row === "bar")
		return JSON.stringify(readBarItems(get)) !== JSON.stringify(readBarItems(nothing));
	// The weather names its city by itself; only a picked one has a place saved.
	if (row === "city") return get("bloom-weather-lat") != null;
	if (row === "color" && read(get, "bloom-theme-mode") !== "custom") return false;
	if (row === "folders") {
		const off = read(get, "bloom-dock-extras-position") === "off";
		if (off) return false;
	}
	// "1,2" is every display too, while two are connected.
	const everywhere = (value: string) =>
		Array.from({ length: displays }, (_, at) => at + 1).every((n) => selectedDisplay(value, n));
	return (ROW_KEYS[row] ?? []).some(
		(key) =>
			key in DEFAULTS &&
			(key.endsWith("-displays")
				? !everywhere(read(get, key))
				: !same(read(get, key), DEFAULTS[key]))
	);
}

export const resetPatch = (row: RowId): Patch =>
	Object.fromEntries((ROW_KEYS[row] ?? []).map((key) => [key, null]));

const upTo = (from: number, to: number, by: number) => {
	const stops: number[] = [];
	for (let at = from; at <= to; at += by) stops.push(at);
	return stops;
};
/** Fine steps where a small change is seen, larger ones elsewhere. */
export const STOPS = {
	opacity: [...upTo(10, 90, 5), ...upTo(91, 100, 1)],
	round: [...upTo(0, 24, 1), ...upTo(28, 40, 4)],
	size: upTo(80, 130, 5),
	width: [...upTo(70, 95, 5), ...upTo(96, 105, 1), ...upTo(110, 150, 5)],
	panel: [...upTo(80, 95, 5), ...upTo(96, 105, 1), ...upTo(110, 130, 5)]
};
export const nearestStop = (stops: readonly number[], value: number) =>
	stops.reduce(
		(best, stop, at) => (Math.abs(stop - value) < Math.abs(stops[best] - value) ? at : best),
		0
	);
/** A typed number: any whole one between the ends, or null when it is not a number. */
export function typedStop(stops: readonly number[], text: string): number | null {
	const value = Number.parseInt(
		text.replace(/[٠-٩]/g, (d) => String("٠١٢٣٤٥٦٧٨٩".indexOf(d))),
		10
	);
	return Number.isNaN(value) ? null : Math.max(stops[0], Math.min(stops[stops.length - 1], value));
}

export const isHex = (text: string) => /^#?[0-9a-f]{6}$/i.test(text.trim());
/** The picked colour is the surface colour, tone and all. */
export function colorPatch(text: string): Patch {
	const color = "#" + text.trim().replace("#", "").toUpperCase();
	const { s, l } = hexToHsl(color);
	return {
		"bloom-theme-color": color,
		"bloom-theme-saturation": String(s / 100),
		"bloom-theme-brightness": String(l / 100)
	};
}
/** The Windows accent, kept dark enough for the whole surface. */
export function accentPatch(accent: string): Patch {
	const { s, l } = hexToHsl(accent);
	return {
		"bloom-theme-mode": "adaptive",
		"bloom-theme-saturation": String(s / 100),
		"bloom-theme-brightness": String(Math.min(l / 100, 0.35))
	};
}

/** "" when the edges do not share one wait. */
export function edgeDelay(get: ReadSetting): string {
	const waits = new Set(EDGE_DELAY_KEYS.map((key) => Number(read(get, key))));
	const [wait] = waits;
	return waits.size === 1
		? (Object.entries(EDGE_DELAYS).find(([, ms]) => ms === wait)?.[0] ?? "")
		: "";
}
export const edgeDelayPatch = (name: keyof typeof EDGE_DELAYS): Patch =>
	Object.fromEntries(EDGE_DELAY_KEYS.map((key) => [key, String(EDGE_DELAYS[name])]));

export type DockPlace =
	| { kind: "folder"; id: string }
	| { kind: "drive"; id: string }
	| { kind: "bin" };

/** Nothing is there while its place is off, whatever the parts say. */
export function dockPlaceOn(get: ReadSetting, place: DockPlace): boolean {
	if (read(get, "bloom-dock-extras-position") === "off") return false;
	if (place.kind === "folder")
		return parseEnabledFolders(read(get, "bloom-dock-extras-folders")).includes(place.id);
	if (place.kind === "bin") return read(get, "bloom-dock-extras-recycle-bin") !== "false";
	return (
		read(get, "bloom-dock-extras-drives") !== "false" &&
		!parseHiddenDrives(read(get, "bloom-dock-extras-hidden-drives")).includes(place.id)
	);
}

/** Opens the place with only what was already chosen in this list. */
function openPlaces(get: ReadSetting): Patch {
	return read(get, "bloom-dock-extras-position") === "off"
		? {
				"bloom-dock-extras-position": "right",
				"bloom-dock-extras-folders": "none",
				"bloom-dock-extras-drives": "false",
				"bloom-dock-extras-recycle-bin": "false"
			}
		: {};
}
export const openDockPlaces = openPlaces;

export function toggleDockPlace(
	get: ReadSetting,
	place: DockPlace,
	drives: readonly string[]
): Patch {
	const opened = openPlaces(get);
	const now: ReadSetting = (key) => (key in opened ? opened[key] : get(key));
	const patch: Patch = { ...opened };
	if (place.kind === "folder")
		patch["bloom-dock-extras-folders"] = toggleEnabledFolder(
			read(now, "bloom-dock-extras-folders"),
			place.id
		);
	else if (place.kind === "bin")
		patch["bloom-dock-extras-recycle-bin"] = String(
			read(now, "bloom-dock-extras-recycle-bin") === "false"
		);
	else if (read(now, "bloom-dock-extras-drives") === "false") {
		// Drives were off together: turn on this one alone.
		patch["bloom-dock-extras-drives"] = "true";
		patch["bloom-dock-extras-hidden-drives"] = drives.filter((id) => id !== place.id).join(",");
	} else
		patch["bloom-dock-extras-hidden-drives"] = toggleHiddenDrive(
			read(now, "bloom-dock-extras-hidden-drives"),
			place.id
		);
	const after: ReadSetting = (key) => (key in patch ? patch[key] : get(key));
	const left =
		parseEnabledFolders(read(after, "bloom-dock-extras-folders")).length > 0 ||
		read(after, "bloom-dock-extras-recycle-bin") !== "false" ||
		parseCustomFolders(read(after, "bloom-dock-extras-custom-folders")).length > 0 ||
		drives.some((id) => dockPlaceOn(after, { kind: "drive", id }));
	if (!left) patch["bloom-dock-extras-position"] = "off";
	return patch;
}
