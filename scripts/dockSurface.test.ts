import { expect, test } from "bun:test";
import { dockOutline, Spring } from "../src/dockSurface";
import { isBlankPicture, windowTitle } from "../src/dockPreview";

const flat = { left: 0, right: 0, height: 0, baseLeft: 0, baseRight: 400 };

test("without a card the outline is the plain Dock", () => {
	const path = dockOutline(52, 18, flat);
	expect(path).toContain("L0 18A18 18 0 0 1 18 0L382 0A18 18 0 0 1 400 18");
	expect(path).not.toMatch(/NaN|-\d+\.?\d*A22/);
});

test("a card grows from the Dock's top with curved shoulders", () => {
	const path = dockOutline(52, 18, { ...flat, left: 100, right: 300, height: 160 });
	expect(path).toContain("L87 0C97 0 100 -3 100 -13");
	expect(path).toContain("L100 -138A22 22 0 0 1 122 -160L278 -160");
	expect(path).toContain("L300 -13C300 -3 303 0 313 0");
});

test("a card at the Dock's end runs straight into its side", () => {
	const path = dockOutline(52, 18, { ...flat, left: 0, right: 200, height: 160 });
	expect(path).toContain("L0 0A0 0 0 0 1 0 0");
	expect(path).not.toContain("NaN");
});

test("springs settle exactly on their target", () => {
	const spring = new Spring(450, 29);
	spring.target = 200;
	let steps = 0;
	while (spring.step(0.004) && steps < 1000) steps++;
	expect(spring.value).toBe(200);
	expect(steps).toBeLessThan(250);
});

test("window titles drop the app and count a browser's other tabs", () => {
	const edge = "Brand references and 5 more pages - Personal - Microsoft\u200b Edge";
	expect(windowTitle(edge, "Microsoft Edge")).toEqual({ title: "Brand references", more: 5 });
	expect(windowTitle("poster-v3.psd @ 50% (RGB/8) *", "Adobe Photoshop")).toEqual({
		title: "poster-v3.psd @ 50% (RGB/8) *",
		more: 0
	});
	expect(windowTitle("هوية بصرية - Notepad", "Notepad").title).toBe("هوية بصرية");
	expect(windowTitle("Notepad", "Notepad").title).toBe("Notepad");
	expect(windowTitle("", "Notepad").title).toBe("Notepad");
});

test("only a picture of one flat colour counts as blank", () => {
	const pixels = new Uint8ClampedArray(16 * 9 * 4).fill(255);
	expect(isBlankPicture(pixels)).toBe(true);
	pixels[40] = 200;
	expect(isBlankPicture(pixels)).toBe(false);
	expect(isBlankPicture(new Uint8ClampedArray())).toBe(false);
});
