import { expect, test } from "bun:test";
import { createStepper } from "../src/dynamicStep";

const turn = (from: number, direction: 1 | -1, gap: number, count: number, options = {}) => {
	const { step } = createStepper(options);
	const seen = [from];
	for (let i = 0; i < count; i++) seen.push(step(seen[i], direction, 1000 + i * gap));
	return seen;
};

test("slow turns are fine near the bottom and small above", () => {
	expect(turn(2, 1, 300, 3)).toEqual([2, 3, 4, 5]);
	expect(turn(50, 1, 300, 3)).toEqual([50, 52, 54, 56]);
});

test("a fast turn grows and lands on round numbers", () => {
	expect(turn(100, -1, 20, 5)).toEqual([100, 98, 90, 80, 70, 60]);
	expect(turn(51, 1, 100, 3)).toEqual([51, 52, 55, 60]);
});

test("volume never rises by more than five", () => {
	const seen = turn(30, 1, 20, 8, { gentleRise: true });
	expect(Math.max(...seen.slice(1).map((value, i) => value - seen[i]))).toBeLessThanOrEqual(5);
	expect(turn(100, -1, 20, 3, { gentleRise: true })).toEqual([100, 98, 90, 80]);
});

test("turning back goes one by one for four notches", () => {
	const { step } = createStepper();
	let value = 50;
	for (let i = 0; i < 4; i++) value = step(value, 1, 1000 + i * 100);
	const passed = value;
	const back = [0, 1, 2, 3].map((i) => (value = step(value, -1, 1400 + i * 100)));
	expect(back).toEqual([passed - 1, passed - 2, passed - 3, passed - 4]);
});

test("Shift is always one, also when Windows sends it sideways", () => {
	const wheel = { deltaX: 120, deltaY: 0, deltaMode: 0, shiftKey: true, timeStamp: 5000 };
	expect(createStepper().wheel(70, wheel)).toBe(69);
});

test("brightness stops at five by wheel but may already be lower", () => {
	expect(turn(7, -1, 20, 5, { floor: 5 }).at(-1)).toBe(5);
	expect(turn(3, -1, 300, 2, { floor: 5 })).toEqual([3, 3, 3]);
	expect(turn(3, 1, 300, 1, { floor: 5 })).toEqual([3, 4]);
});

test("one mouse notch is one step; touchpad parts add up", () => {
	const at = (deltaY: number, timeStamp: number) => ({
		deltaX: 0,
		deltaY,
		deltaMode: 0,
		shiftKey: false,
		timeStamp
	});
	expect(createStepper().wheel(50, at(-100, 1000))).toBe(52);
	const pad = createStepper();
	expect(pad.wheel(50, at(-40, 1000))).toBeNull();
	expect(pad.wheel(50, at(-40, 1010))).toBeNull();
	expect(pad.wheel(50, at(-40, 1020))).toBe(52);
});
