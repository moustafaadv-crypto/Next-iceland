import { test, expect } from "bun:test";
import { canSwitchSurface, recencyItems } from "../src/clipboard-shell/keyboard";
import { reveal } from "../src/clipboard-shell/model";
(globalThis as any).window = { getSelection: () => ({ toString: () => "" }) };
test("empty focused search switches but nonempty/IME/other editing stays local", () => {
	const input = { value: "", tagName: "INPUT" } as HTMLInputElement;
	expect(canSwitchSurface(input, input)).toBe(true);
	input.value = "مرحبا";
	expect(canSwitchSurface(input, input)).toBe(false);
	input.value = "";
	expect(canSwitchSurface(input, input, true)).toBe(false);
	expect(canSwitchSurface({ tagName: "TEXTAREA" } as any, input)).toBe(false);
	expect(canSwitchSurface({ isContentEditable: true } as any, input)).toBe(false);
});
test("quick paste follows global recency independently of pins, filters and timestamp ties", () => {
	const items = [
		{ id: 1, recency: 1, pinned: true },
		{ id: 3, recency: 3 },
		{ id: 2, recency: 2 }
	];
	expect(recencyItems(items).map((i) => i.id)).toEqual([3, 2, 1]);
	expect(items[0].id).toBe(1);
});
test("selected cards scroll fully into view in either direction without moving visible rows", () => {
	const list = { scrollTop: 50, getBoundingClientRect: () => ({ top: 100, bottom: 300 }) } as any;
	reveal(list, { getBoundingClientRect: () => ({ top: 70, bottom: 190 }) } as any);
	expect(list.scrollTop).toBe(20);
	reveal(list, { getBoundingClientRect: () => ({ top: 240, bottom: 350 }) } as any);
	expect(list.scrollTop).toBe(70);
	reveal(list, { getBoundingClientRect: () => ({ top: 120, bottom: 240 }) } as any);
	expect(list.scrollTop).toBe(70);
});
