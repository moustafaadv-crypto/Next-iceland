import { expect, test } from "bun:test";
import {
	BAR_HEIGHT,
	NOTCH_NAV_HEIGHT,
	NOTCH_PAGES,
	asNotchPage,
	fittingScale,
	homeCards,
	nextPage
} from "../src/notchPages";

test("pages follow their icons and wrap at both ends", () => {
	expect(nextPage(NOTCH_PAGES, "home", 1)).toBe("calendar");
	expect(nextPage(NOTCH_PAGES, "home", -1)).toBe("shelf");
	expect(nextPage(NOTCH_PAGES, "shelf", 1)).toBe("home");
});

test("pages turned off in Settings are skipped", () => {
	expect(nextPage(["home", "devices", "shelf"], "home", 1)).toBe("devices");
	expect(nextPage(["home", "devices", "shelf"], "calendar", 1)).toBe("home");
});

test("activity views are not pages", () => {
	for (const view of ["music", "status", "wifi", "device", null])
		expect(asNotchPage(view)).toBeNull();
	expect(asNotchPage("home")).toBe("home");
});

test("Home shows only what is in use", () => {
	expect(homeCards(false, false, 0)).toEqual(["presets"]);
	expect(homeCards(true, false, 0)).toEqual(["music", "timer"]);
	expect(homeCards(false, true, 0)).toEqual(["timer"]);
	expect(homeCards(false, false, 2)).toEqual(["timer", "shelf"]);
	expect(homeCards(true, true, 3)).toEqual(["music", "timer", "shelf"]);
});

test("the tallest calendar still fits the Notch window at the largest size", () => {
	const height = 112 + 6 * 30 + NOTCH_NAV_HEIGHT;
	expect(height * fittingScale(1.3, height)).toBeLessThanOrEqual(420);
	// The clock row and the page icons keep their size; only the page grows.
	const fixed = BAR_HEIGHT + NOTCH_NAV_HEIGHT;
	const scale = fittingScale(1.3, height, fixed);
	expect(fixed + (height - fixed) * scale).toBeLessThanOrEqual(410);
	expect(scale).toBeGreaterThan(fittingScale(1.3, height));
	expect(fittingScale(1.3, 208)).toBe(1.3);
	expect(fittingScale(0.8, height)).toBe(0.8);
});
