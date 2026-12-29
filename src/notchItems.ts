/** What the closed Notch shows, and when: one choice for each item. */
export type Show = "off" | "hover" | "always";
export type BarItem = "weather" | "keyboard" | "battery" | "percent" | "bluetooth";
export type BarItems = Record<BarItem, Show>;
export type ReadSetting = (key: string) => string | null | undefined;

export const BAR_KEY = "bloom-notch-bar";
/** Settings from before the one choice; still read until the user changes it. */
export const OLD_BAR_KEYS = [
	"bloom-weather-enabled",
	"bloom-keyboard-indicator",
	"bloom-notch-battery-indicator",
	"bloom-notch-battery-percentage",
	"bloom-notch-bluetooth-indicator",
	"bloom-status-widgets"
] as const;

const isShow = (value: unknown): value is Show =>
	value === "off" || value === "hover" || value === "always";

function json(raw: string | null | undefined): Record<string, unknown> {
	try {
		const value: unknown = JSON.parse(raw ?? "");
		return value && typeof value === "object" ? (value as Record<string, unknown>) : {};
	} catch {
		return {};
	}
}

export function readBarItems(get: ReadSetting): BarItems {
	const widgets = json(get("bloom-status-widgets"));
	const had = (id: string) =>
		(!Array.isArray(widgets.left) && !Array.isArray(widgets.right)) ||
		[widgets.left, widgets.right].some((side) => Array.isArray(side) && side.includes(id));
	const on = (key: string) => get(key) !== "false";
	const items: BarItems = {
		weather: on("bloom-weather-enabled") && had("weather") ? "always" : "off",
		keyboard: on("bloom-keyboard-indicator") ? "always" : "off",
		battery: on("bloom-notch-battery-indicator") ? "always" : had("battery") ? "hover" : "off",
		percent: get("bloom-notch-battery-percentage") === "true" ? "always" : "off",
		bluetooth: on("bloom-notch-bluetooth-indicator") ? "always" : "off"
	};
	const saved = json(get(BAR_KEY));
	for (const id of Object.keys(items) as BarItem[]) {
		const value = saved[id];
		if (isShow(value)) items[id] = value;
	}
	return items;
}

export const isShown = (show: Show, hovered: boolean) =>
	show === "always" || (show === "hover" && hovered);
