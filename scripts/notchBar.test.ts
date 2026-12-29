import { expect, test } from "bun:test";
import { batteryIsCritical } from "../src/batteryTooltip";
import { barWidth, noticeWidth, restingBarWidth, type BarContents } from "../src/notchBar";

const empty: BarContents = {
	clock24h: true,
	left: "none",
	keyboard: false,
	battery: false,
	batteryText: false,
	bluetooth: false
};

test("the closed Notch never gets narrower than its old empty width", () => {
	expect(restingBarWidth(empty)).toBe(140);
});
test("it widens for what it holds, equally on both sides of the clock", () => {
	const keyboard = restingBarWidth({ ...empty, keyboard: true, battery: true });
	expect(keyboard).toBe(barWidth(54, 0, 68));
	expect(barWidth(54, 0, 68)).toBe(barWidth(54, 68, 0));
	// Something shorter on the other side takes no more room.
	expect(restingBarWidth({ ...empty, left: "weather", keyboard: true, battery: true })).toBe(
		keyboard
	);
	expect(restingBarWidth({ ...empty, left: "music" })).toBeGreaterThan(keyboard);
});
test("a notice fits its words within limits", () => {
	const notice = { id: "a", tone: "plain", icon: "wifi", text: "Back online" } as const;
	expect(noticeWidth(notice)).toBe(200);
	expect(noticeWidth({ ...notice, text: "x".repeat(90) })).toBe(360);
});
test("the battery is critical in its last five minutes, or percent when time is unknown", () => {
	expect(batteryIsCritical(5, null)).toBe(true);
	expect(batteryIsCritical(6, null)).toBe(false);
	expect(batteryIsCritical(3, 900)).toBe(false);
	expect(batteryIsCritical(12, 280)).toBe(true);
});
