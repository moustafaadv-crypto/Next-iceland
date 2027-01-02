import { expect, test } from "bun:test";
import { selectedDisplay, toggleDisplay } from "../src/displays";
import { createEdgeWatch } from "../src/edgeWatch";
import { isShown, readBarItems } from "../src/notchItems";
import { allRadii } from "../src/radiusSettings";
import { surfacesFor } from "../src/surfaceEvents";
import { asUnits, followsWindows, readUnits } from "../src/units";
import { calendarOffset } from "../src/calendarMonth";

const saved =
	(values: Record<string, string> = {}) =>
	(key: string) =>
		values[key] ?? null;

test("the bar keeps what was chosen before, until it is chosen again", () => {
	expect(readBarItems(saved())).toEqual({
		weather: "always",
		keyboard: "always",
		battery: "always",
		percent: "off",
		bluetooth: "always"
	});
	const old = {
		"bloom-weather-enabled": "false",
		"bloom-notch-battery-percentage": "true",
		"bloom-status-widgets": JSON.stringify({ left: ["cpu"], right: ["ram"] })
	};
	expect(readBarItems(saved(old))).toMatchObject({ weather: "off", percent: "always" });
	const chosen = { ...old, "bloom-notch-bar": JSON.stringify({ weather: "hover", battery: "x" }) };
	expect(readBarItems(saved(chosen))).toMatchObject({ weather: "hover", battery: "always" });
	expect(readBarItems(saved({ "bloom-notch-bar": "{" })).weather).toBe("always");
	expect(isShown("hover", false)).toBe(false);
	expect(isShown("hover", true) && isShown("always", false) && !isShown("off", true)).toBe(true);
});

test("units follow Windows unless one was chosen", () => {
	const windows = { clock24h: true, firstDay: 6, fahrenheit: false };
	expect(readUnits(saved(), windows)).toEqual(windows);
	const old = saved({ "bloom-temp-unit": "fahrenheit" });
	expect(followsWindows(old)).toBe(false);
	expect(readUnits(old, windows)).toEqual({ clock24h: false, firstDay: 0, fahrenheit: true });
	expect(
		readUnits(saved({ "bloom-temp-unit": "fahrenheit", "bloom-units": "windows" }), windows)
	).toEqual(windows);
	expect(asUnits({ clock24h: true, firstDay: 9, fahrenheit: false })).toBeNull();
	expect(asUnits(null)).toBeNull();
});

test("the month starts on any day Windows starts the week", () => {
	const december = new Date(2026, 11, 1); // a Tuesday
	expect(calendarOffset(december)).toBe(2);
	expect(calendarOffset(december, true)).toBe(1);
	expect(calendarOffset(december, 6)).toBe(3);
});

test("only quick, repeated, unused openings count as mistakes", () => {
	const watch = createEdgeWatch();
	const glance = (at: number, stay = 1000) => {
		watch.opened(at);
		return watch.closed(at + stay);
	};
	expect([0, 1, 2].map((n) => glance(n * 5000))).toEqual([false, false, false]);
	expect(glance(20_000, 4000)).toBe(false); // stayed: wanted
	expect(glance(30_000)).toBe(true);
	expect(glance(40_000)).toBe(false); // starts over
	watch.opened(50_000);
	watch.used();
	expect(watch.closed(50_500)).toBe(false);
	const slow = createEdgeWatch();
	for (let n = 0; n < 6; n++) {
		slow.opened(n * 400_000);
		expect(slow.closed(n * 400_000 + 500)).toBe(false);
	}
});

test("displays turn on and off one by one and remember those not connected", () => {
	expect(selectedDisplay("primary", 1) && !selectedDisplay("primary", 2)).toBe(true);
	expect(toggleDisplay("primary", 2, 2)).toBe("1,2");
	expect(toggleDisplay("both", 2, 2)).toBe("1");
	expect(toggleDisplay("both", 1, 2)).toBe("2");
	expect(toggleDisplay("1,3", 2, 2)).toBe("1,2,3");
});

test("a change shows itself on the surface it changes", () => {
	expect(surfacesFor(["bloom-scale"])).toEqual(["notch", "dock", "volume"]);
	expect(surfacesFor(["bloom-dock-cards"])).toEqual(["dock"]);
	expect(surfacesFor(["bloom-notch-edge-delay"])).toEqual([]);
	expect(surfacesFor(["bloom-units"])).toEqual(["notch"]);
	expect(surfacesFor(["bloom-battery-alert"])).toEqual([]);
});

test("the open Notch keeps 28 for 18", () => {
	expect(allRadii("18")).toMatchObject({ notch: 18, card: 28 });
	expect(allRadii("12").card).toBe(19);
});
