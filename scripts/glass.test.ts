import { expect, test } from "bun:test";
import { boxOutline, edgeOutline, placeOutline } from "../src/glass";
import { dockOutline } from "../src/dockSurface";

const box = { x: 10, y: 20, width: 100, height: 40 };

test("a box follows its four corners", () => {
	expect(boxOutline(box, [5, 6, 7, 8])).toBe(
		"M10 25A5 5 0 0 1 15 20L104 20A6 6 0 0 1 110 26L110 53A7 7 0 0 1 103 60L18 60A8 8 0 0 1 10 52Z"
	);
	expect(boxOutline({ ...box, width: 0 }, [5, 5, 5, 5])).toBe("");
});

test("corners that do not fit shrink together, as in CSS", () => {
	expect(boxOutline(box, [40, 40, 40, 40])).toContain("M10 40A20 20 0 0 1 30 20");
});

test("corners stretch with a surface that is scaled while it opens", () => {
	expect(boxOutline(box, [10, 10, 10, 10], { x: 0.5, y: 1 })).toContain("M10 30A5 10 0 0 1 15 20");
});

test("every edge gets two flares that end on it", () => {
	const flares = (edge: "top" | "bottom" | "left" | "right") =>
		edgeOutline(edge, box, [0, 0, 0, 0], true)
			.split("Z")
			.slice(1, 3)
			.map((part) => part.slice(0, part.indexOf("C")));
	expect(flares("top")).toEqual(["M-3 20", "M123 20"]);
	expect(flares("bottom")).toEqual(["M-3 60", "M123 60"]);
	expect(flares("left")).toEqual(["M10 7", "M10 73"]);
	expect(flares("right")).toEqual(["M110 7", "M110 73"]);
	expect(edgeOutline("top", box, [0, 0, 0, 0], false).match(/Z/g)).toHaveLength(1);
});

test("the Dock's joined outline moves to the window and keeps its arcs", () => {
	const path = dockOutline(50, 18, {
		left: 40,
		right: 260,
		height: 150,
		baseLeft: 0,
		baseRight: 300
	});
	const placed = placeOutline(path, 100, 500, 2);
	expect(placed.startsWith("M74 602L74 600C94 600")).toBe(true);
	expect(placed).toContain("A36 36 0 0 1");
	expect(placed.match(/[MLCAZ]/g)).toEqual(path.match(/[MLCAZ]/g));
	expect(placed).not.toContain("NaN");
});
