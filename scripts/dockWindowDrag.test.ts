import { expect, test } from "bun:test";
import { createWindowDrag, physicalBox } from "../src/dockWindowDrag";

function setup() {
	const calls: string[] = [];
	let finish: (error?: string) => void = () => {};
	const drag = createWindowDrag({
		start: (hwnd, down) => {
			calls.push(`start ${hwnd} ${down.x},${down.y}`);
			return new Promise<void>((resolve, reject) => {
				finish = (error) => (error ? reject(error) : resolve());
			});
		},
		view: (hwnd) => calls.push(`view ${hwnd}`),
		fail: (error) => calls.push(`fail ${error}`)
	});
	return { drag, calls, finish: (error?: string) => finish(error) };
}
const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

test("a press that hardly moves stays a click", () => {
	const { drag, calls } = setup();
	drag.press(7, { x: 10, y: 10 });
	drag.move({ x: 13, y: 12 }, true);
	drag.release();
	drag.move({ x: 90, y: 90 }, true);
	expect(calls).toEqual([]);
	expect(drag.clicks()).toBe(true);
});

test("moving away starts one drag from where the press began", async () => {
	const { drag, calls, finish } = setup();
	drag.press(7, { x: 10, y: 10 });
	drag.move({ x: 20, y: 10 }, true);
	drag.move({ x: 60, y: 10 }, true);
	expect(calls).toEqual(["view 7", "start 7 10,10"]);
	expect(drag.clicks()).toBe(false);
	finish();
	await settle();
	expect(calls).toEqual(["view 7", "start 7 10,10", "view null"]);
});

test("the next press is a click again", () => {
	const { drag } = setup();
	drag.press(7, { x: 0, y: 0 });
	drag.move({ x: 20, y: 0 }, true);
	drag.press(7, { x: 0, y: 0 });
	expect(drag.clicks()).toBe(true);
});

test("a button released elsewhere does not start a drag later", () => {
	const { drag, calls } = setup();
	drag.press(7, { x: 0, y: 0 });
	drag.move({ x: 40, y: 0 }, false);
	drag.move({ x: 80, y: 0 }, true);
	expect(calls).toEqual([]);
});

test("a refused move is reported and the card returns", async () => {
	const { drag, calls, finish } = setup();
	drag.press(7, { x: 0, y: 0 });
	drag.move({ x: 9, y: 0 }, true);
	finish("administrator");
	await settle();
	expect(calls.slice(2)).toEqual(["fail administrator", "view null"]);
});

test("boxes are sent in whole physical pixels", () => {
	expect(physicalBox({ x: 10.2, y: -3, width: 200, height: 112.5 }, 1.5)).toEqual({
		x: 15,
		y: -4,
		width: 300,
		height: 169
	});
});
