import { expect, test } from "bun:test";
import { batteryIsLow } from "../src/batteryTooltip";

test("the battery warning follows time left, then level", () => {
	expect(batteryIsLow(35, 15 * 60, 20)).toBe(true);
	expect(batteryIsLow(15, 90 * 60, 20)).toBe(false);
	expect(batteryIsLow(90, 5 * 60, 20)).toBe(false);
	expect(batteryIsLow(20, null, 20)).toBe(true);
	expect(batteryIsLow(21, null, 20)).toBe(false);
	expect(batteryIsLow(5, 3 * 3600, 20)).toBe(true);
});
