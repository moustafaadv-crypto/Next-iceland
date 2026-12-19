import { describe, expect, test } from "bun:test";
import { isActionKey, isComposing, sliderKeyValue } from "../src/keyboardInput";

const key = (name: string, extra = {}) => ({
	key: name,
	repeat: false,
	ctrlKey: false,
	altKey: false,
	metaKey: false,
	...extra
});
describe("local input guards", () => {
	test("React/native composition and legacy key 229 cannot submit or dismiss", () => {
		for (const extra of [
			{ isComposing: true },
			{ keyCode: 229 },
			{ nativeEvent: { isComposing: true } },
			{ nativeEvent: { keyCode: 229 } }
		]) {
			expect(isComposing(key("Enter", extra))).toBe(true);
			expect(isActionKey(key("Enter", extra), "Enter")).toBe(false);
			expect(isActionKey(key("Escape", extra), "Escape")).toBe(false);
		}
	});
	test("single submit/dismiss ignores repeat without redefining text editing keys", () => {
		expect(isActionKey(key("Enter"), "Enter")).toBe(true);
		expect(isActionKey(key("Enter", { repeat: true }), "Enter")).toBe(false);
		expect(isActionKey(key("Escape", { repeat: true }), "Escape")).toBe(false);
		expect(isActionKey(key("ArrowDown", { repeat: true }), "Enter")).toBe(false);
	});
	test("sliders use caller's existing steps and bounds in both directions", () => {
		expect(sliderKeyValue(key("ArrowUp"), 50, 2, 0, 100)).toBe(52);
		expect(sliderKeyValue(key("ArrowDown"), 52, 2, 0, 100)).toBe(50);
		expect(sliderKeyValue(key("ArrowRight"), 99, 5, 0, 100)).toBe(100);
		expect(sliderKeyValue(key("ArrowLeft"), 1, 5, 0, 100)).toBe(0);
		expect(sliderKeyValue(key("ArrowUp", { repeat: true }), 50, 1, 0, 100)).toBe(51);
	});
	test("Home/End work locally and modifiers/composition/text shortcuts are left alone", () => {
		expect(sliderKeyValue(key("Home"), 50, 2, 0, 100)).toBe(0);
		expect(sliderKeyValue(key("End"), 50, 2, 0, 100)).toBe(100);
		for (const extra of [{ ctrlKey: true }, { altKey: true }, { metaKey: true }, { keyCode: 229 }])
			expect(sliderKeyValue(key("ArrowUp", extra), 50, 2, 0, 100)).toBeNull();
		expect(sliderKeyValue(key("c", { ctrlKey: true }), 50, 2, 0, 100)).toBeNull();
	});
});
