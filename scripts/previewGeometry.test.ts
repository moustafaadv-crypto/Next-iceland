import { describe, expect, test } from "bun:test";
import {
	previewWorkArea,
	previewLayout,
	cardSpan,
	floatingLeft,
	previewRetention
} from "../src/previewGeometry";
describe("preview spatial ownership", () => {
	test("signed physical origins and independent DPI convert exactly once", () => {
		expect(
			previewWorkArea({ x: -1920, y: 40, width: 1920, height: 1000 }, { x: -1920, y: 600 }, 2, {
				width: 960,
				height: 300
			})
		).toEqual({ x: 0, y: 0, width: 960, height: 220 });
		expect(
			previewWorkArea({ x: 20, y: 0, width: 1600, height: 900 }, { x: 0, y: 300 }, 1.25, {
				width: 1280,
				height: 480
			})
		).toEqual({ x: 16, y: 0, width: 1264, height: 480 });
	});
	test("disjoint, invalid and unknown bounds fail closed", () => {
		expect(
			previewWorkArea({ x: 500, y: 0, width: 100, height: 100 }, { x: 0, y: 0 }, 1, {
				width: 200,
				height: 200
			})
		).toBeNull();
		expect(
			previewWorkArea({ x: 0, y: 0, width: 100, height: 100 }, { x: 0, y: 0 }, 0, {
				width: 100,
				height: 100
			})
		).toBeNull();
	});
	const area = { x: 0, y: 0, width: 1920, height: 1080 };
	test("up to four windows stand in one row, from five on a list of one size", () => {
		const widths = [1, 2, 3, 4].map((count) => previewLayout(area, 1028, 1, count, 0)!);
		expect(widths.map((card) => card.cardWidth)).toEqual([236, 224, 204, 176]);
		expect(widths.every((card) => card.kind === "row")).toBe(true);
		const lists = [5, 6, 16, 50].map((count) => previewLayout(area, 1028, 1, count, 0));
		for (const list of lists)
			expect(list).toEqual({
				kind: "list",
				width: 628,
				cardWidth: 336,
				listWidth: 268,
				listHeight: 240,
				imageHeight: 189
			});
	});
	test("cards shrink to a small area but never past reading", () => {
		for (const count of [1, 4, 5, 50]) {
			const card = previewLayout({ x: 0, y: 0, width: 600, height: 400 }, 350, 1, count, 0)!;
			expect(card.width).toBeLessThanOrEqual(576);
			expect(card.cardWidth).toBeGreaterThanOrEqual(104);
		}
		expect(previewLayout({ x: 0, y: 0, width: 200, height: 150 }, 90, 2, 50, 0)).toBeNull();
		expect(previewLayout({ x: 0, y: 0, width: 200, height: 150 }, 90, 2, 1, 0)).toBeNull();
	});
	test("a card stands over its icon and lines up with an end it is close to", () => {
		const dock = { left: 500, right: 1300 };
		const screen = { left: 8, right: 1912 };
		expect(cardSpan(dock, 900, 200, 1, screen)).toEqual({
			left: 800,
			right: 1000,
			baseLeft: 500,
			baseRight: 1300
		});
		expect(cardSpan(dock, 520, 200, 1, screen).left).toBe(500);
		expect(cardSpan(dock, 1290, 200, 1, screen).right).toBe(1300);
	});
	test("the Dock's base widens under a card that is wider than it", () => {
		const span = cardSpan({ left: 800, right: 1100 }, 820, 628, 1, { left: 8, right: 1912 });
		expect(span).toEqual({ left: 636, right: 1264, baseLeft: 636, baseRight: 1264 });
		const near = cardSpan({ left: 0, right: 300 }, 20, 628, 1, { left: 8, right: 1912 });
		expect(near.left).toBe(8);
		expect(near.baseLeft).toBe(0);
	});
	test("floating cards stay on screen", () => {
		const screen = { left: 8, right: 792 };
		expect(floatingLeft(20, 200, screen)).toBe(8);
		expect(floatingLeft(790, 200, screen)).toBe(592);
	});
	test("retention joins only the current preview and natural bar; clearing returns bar", () => {
		const bar = { x: 300, y: 550, width: 200, height: 50 },
			preview = { x: 12, y: 150, width: 698, height: 380 };
		expect(previewRetention(bar, preview)).toEqual({ x: 12, y: 150, width: 698, height: 450 });
		expect(previewRetention(bar, null)).toEqual(bar);
	});
});
