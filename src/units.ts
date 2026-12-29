import type { ReadSetting } from "./notchItems";

/** Clock, week and temperature: what Windows uses, unless the user chose. */
export interface Units {
	clock24h: boolean;
	/** 0 is Sunday, as in Date.getDay(). */
	firstDay: number;
	fahrenheit: boolean;
}

export const UNITS_KEY = "bloom-units";
export const UNIT_KEYS = [
	"bloom-time-format-24h",
	"bloom-calendar-monday-first",
	"bloom-temp-unit"
] as const;
export const NO_WINDOWS_UNITS: Units = { clock24h: false, firstDay: 0, fahrenheit: false };

/** Someone who chose any of the three before keeps their choice. */
export function followsWindows(get: ReadSetting): boolean {
	const saved = get(UNITS_KEY);
	if (saved != null) return saved !== "custom";
	return UNIT_KEYS.every((key) => get(key) == null);
}

export function readUnits(get: ReadSetting, windows: Units | null): Units {
	if (followsWindows(get)) return windows ?? NO_WINDOWS_UNITS;
	return {
		clock24h: get("bloom-time-format-24h") === "true",
		firstDay: get("bloom-calendar-monday-first") === "true" ? 1 : 0,
		fahrenheit: get("bloom-temp-unit") === "fahrenheit"
	};
}

export function asUnits(value: unknown): Units | null {
	const units = value as Units | null;
	return units &&
		typeof units.clock24h === "boolean" &&
		typeof units.fahrenheit === "boolean" &&
		Number.isInteger(units.firstDay) &&
		units.firstDay >= 0 &&
		units.firstDay <= 6
		? { clock24h: units.clock24h, firstDay: units.firstDay, fahrenheit: units.fahrenheit }
		: null;
}
