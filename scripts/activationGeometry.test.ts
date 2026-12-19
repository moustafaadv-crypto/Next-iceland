import { test, expect } from "bun:test";
import {
	centeredActivationSpan,
	restingNotchWidth,
	changedActivation
} from "../src/activationGeometry";
import { dockOverlapSpan } from "../src/dockGeometry";
test("resting widths preserve clock, indicators, keyboard and live music factors", () => {
	expect(restingNotchWidth(0, 0, false, false, false, false)).toBe(140);
	expect(restingNotchWidth(16, 67, true, false, false, false)).toBe(286);
	expect(restingNotchWidth(0, 0, false, true, true, true)).toBe(200);
	expect(restingNotchWidth(0, 0, false, false, true, true)).toBe(140);
});
test("stable centered footprint clips only oversized content and rejects invalid geometry", () => {
	expect(centeredActivationSpan(1920, 140)).toEqual({ x: 890, width: 140 });
	for (const width of [0, -1, NaN, Infinity])
		expect(centeredActivationSpan(1920, width)).toBeNull();
	expect(centeredActivationSpan(0, 140)).toBeNull();
	expect(centeredActivationSpan(100, 140)).toEqual({ x: 0, width: 100 });
});
test("natural Dock content updates independently of preview and animation geometry", () => {
	const a = dockOverlapSpan(1920, 300, 32, 1.5),
		b = dockOverlapSpan(1920, 500, 32, 1.5);
	expect(a.width).toBe(498);
	expect(b.width).toBe(798);
	expect(a.x + a.width / 2).toBe(960);
});
test("unchanged stable metadata is omitted while layout, scale and content refresh it", () => {
	const ref = { current: "" };
	const report = {
		viewportWidth: 1920,
		viewportHeight: 1080,
		pixelRatio: 1,
		spans: [{ x: 890, width: 140 }],
		layout: "peek"
	};
	expect(changedActivation(ref, report)).toEqual(report);
	expect(changedActivation(ref, report)).toBeUndefined();
	for (const change of [
		{ layout: "fixed" },
		{ pixelRatio: 1.5 },
		{ spans: [{ x: 860, width: 200 }] },
		{ spans: [] }
	]) {
		const next = { ...report, ...change };
		expect(changedActivation(ref, next)).toEqual(next);
		expect(changedActivation(ref, next)).toBeUndefined();
	}
});
