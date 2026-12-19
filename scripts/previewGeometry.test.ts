import { describe, expect, test } from "bun:test";
import {
	previewWorkArea,
	previewLayout,
	placePreview,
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
	test("outer frame clamps at both edges without a count-based mode", () => {
		for (const x of [0, 400, 790]) {
			const b = { x: 12, y: 12, width: 776, height: 576 },
				a = { x, y: 550, width: 40, height: 40 };
			const p = placePreview(b, a, 698, 338, 20);
			expect(p.x).toBeGreaterThanOrEqual(12);
			expect(p.x + p.width).toBeLessThanOrEqual(788);
			expect(p.y).toBeGreaterThanOrEqual(12);
			expect(p.y + p.height).toBeLessThanOrEqual(588);
		}
	});
	test("50 windows remain represented; columns depend on width, not thresholds", () => {
		for (const count of [1, 2, 3, 4, 5, 6, 8, 10, 15, 20, 30, 50]) {
			const a = previewLayout(
				{ x: 0, y: 0, width: 800, height: 600 },
				{ x: 300, y: 550, width: 40, height: 40 },
				1,
				count,
				17,
				600
			)!;
			expect(a).not.toBeNull();
			expect(a.cardWidth).toBe(216);
			expect(a.columns).toBe(Math.min(count, 3));
		}
	});
	test("bounded small effective area adapts but has a readable minimum", () => {
		const small = previewLayout(
			{ x: 0, y: 0, width: 400, height: 360 },
			{ x: 300, y: 270, width: 80, height: 80 },
			2,
			50,
			17,
			360
		);
		expect(small).not.toBeNull();
		expect(small!.cardWidth).toBeGreaterThanOrEqual(144);
		expect(small!.imageHeight).toBeGreaterThanOrEqual(48);
		expect(
			previewLayout(
				{ x: 0, y: 0, width: 200, height: 150 },
				{ x: 100, y: 90, width: 40, height: 40 },
				2,
				50,
				17,
				150
			)
		).toBeNull();
	});
	test("retention joins only the current preview and natural bar; clearing returns bar", () => {
		const bar = { x: 300, y: 550, width: 200, height: 50 },
			preview = { x: 12, y: 150, width: 698, height: 380 };
		expect(previewRetention(bar, preview)).toEqual({ x: 12, y: 150, width: 698, height: 450 });
		expect(previewRetention(bar, null)).toEqual(bar);
	});
});
