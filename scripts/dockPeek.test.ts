import { afterEach, beforeEach, expect, jest, test } from "bun:test";
import { createWindowPeek, PEEK_DELAY } from "../src/dockPeek";

beforeEach(() => jest.useFakeTimers());
afterEach(() => jest.useRealTimers());

function setup() {
	const calls: string[] = [];
	return {
		calls,
		peek: createWindowPeek({
			show: (hwnd) => calls.push(`show ${hwnd}`),
			hide: () => calls.push("hide")
		})
	};
}

test("a window shows only after the pointer has rested on its card", () => {
	const { calls, peek } = setup();
	peek.over(1);
	jest.advanceTimersByTime(PEEK_DELAY - 1);
	peek.over(1);
	expect(calls).toEqual([]);
	jest.advanceTimersByTime(1);
	expect(calls).toEqual(["show 1"]);
});

test("passing over cards shows nothing", () => {
	const { calls, peek } = setup();
	for (const hwnd of [1, 2, 3]) {
		peek.over(hwnd);
		jest.advanceTimersByTime(PEEK_DELAY / 2);
	}
	peek.stop();
	jest.advanceTimersByTime(PEEK_DELAY * 2);
	expect(calls).toEqual([]);
});

test("once one is shown the next follows at once, and only once", () => {
	const { calls, peek } = setup();
	peek.over(1);
	jest.advanceTimersByTime(PEEK_DELAY);
	peek.over(2);
	peek.over(2);
	expect(calls).toEqual(["show 1", "show 2"]);
});

test("leaving hides it, and the next one needs a new rest", () => {
	const { calls, peek } = setup();
	peek.over(1);
	jest.advanceTimersByTime(PEEK_DELAY);
	peek.stop();
	peek.stop();
	peek.over(1);
	expect(calls).toEqual(["show 1", "hide"]);
	jest.advanceTimersByTime(PEEK_DELAY);
	expect(calls).toEqual(["show 1", "hide", "show 1"]);
});
