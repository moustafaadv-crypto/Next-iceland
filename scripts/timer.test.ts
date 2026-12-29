import { expect, test } from "bun:test";
import {
	elapsed,
	formatClock,
	lapRows,
	lapsAsText,
	MAX_TIMER,
	MINUTE,
	startedStopwatch,
	startedTimer,
	timerDone,
	timerLeft,
	toggledStopwatch,
	toggledTimer,
	turnedMinutes,
	typedLength,
	withLap,
	withTimeLeft
} from "../src/timer";

test("a timer follows the clock, even across a sleeping PC, and stands still while paused", () => {
	const timer = startedTimer(25 * MINUTE, 1000, "  Logo ");
	expect(timer.name).toBe("Logo");
	expect(timerLeft(timer, 1000 + 10 * MINUTE)).toBe(15 * MINUTE);
	expect(timerDone(timer, 1000 + 25 * MINUTE - 1)).toBe(false);
	expect(timerDone(timer, 1000 + 90 * MINUTE)).toBe(true);
	const paused = toggledTimer(timer, 1000 + 10 * MINUTE);
	expect(timerLeft(paused, 1000 + 60 * MINUTE)).toBe(15 * MINUTE);
	expect(timerLeft(toggledTimer(paused, 5000), 5000 + MINUTE)).toBe(14 * MINUTE);
});

test("changing the time left works running and paused, and stays in range", () => {
	const timer = startedTimer(5 * MINUTE, 0);
	expect(timerLeft(withTimeLeft(timer, 10 * MINUTE, 0), 0)).toBe(10 * MINUTE);
	expect(withTimeLeft(timer, 10 * MINUTE, 0).total).toBe(10 * MINUTE);
	expect(timerLeft(withTimeLeft(timer, 0, 0), 0)).toBe(MINUTE);
	expect(startedTimer(999 * MINUTE, 0).total).toBe(MAX_TIMER);
	expect(withTimeLeft(toggledTimer(timer, 0), 3 * MINUTE, 0).endsAt).toBeNull();
	expect(turnedMinutes(24.6 * MINUTE, 1)).toBe(26 * MINUTE);
	expect(turnedMinutes(MINUTE, -1)).toBe(MINUTE);
});

test("laps add up to the stopwatch and the fastest one is named", () => {
	let watch = startedStopwatch(0);
	watch = withLap(watch, 38_000);
	expect(lapRows(watch.laps)[0].fastest).toBe(false);
	watch = withLap(watch, 69_000);
	watch = toggledStopwatch(watch, 80_000);
	expect(elapsed(watch, 500_000)).toBe(80_000);
	watch = withLap(toggledStopwatch(watch, 500_000), 533_000);
	expect(watch.laps).toEqual([38_000, 31_000, 44_000]);
	expect(lapRows(watch.laps).map((row) => [row.number, row.total, row.fastest])).toEqual([
		[3, 113_000, false],
		[2, 69_000, true],
		[1, 38_000, false]
	]);
	expect(lapsAsText(watch.laps)).toBe("Lap 1: 0:38\nLap 2: 0:31\nLap 3: 0:44\nTotal: 1:53");
	expect(withLap(startedStopwatch(5), 5).laps).toEqual([]);
});

test("times read the same way everywhere", () => {
	expect(formatClock(25 * MINUTE)).toBe("25:00");
	expect(formatClock(59_001, "up")).toBe("1:00");
	expect(formatClock(59_999)).toBe("0:59");
	expect(formatClock(3_723_000)).toBe("1:02:03");
	expect(formatClock(-5)).toBe("0:00");
});

test("a typed length may use Arabic digits and refuses what is not a time", () => {
	expect(typedLength("25")).toBe(25 * MINUTE);
	expect(typedLength("1:30")).toBe(90_000);
	expect(typedLength("٢٥")).toBe(25 * MINUTE);
	expect(typedLength("۱:۳۰")).toBe(90_000);
	for (const text of ["", "0", "abc", "200", "1:75", "-5"]) expect(typedLength(text)).toBeNull();
});
