import { test, expect } from "bun:test";
import {
	filteredResults,
	isClipboardLink,
	ClipboardController,
	type Clip,
	type Snapshot
} from "../src/clipboard-shell/model";
const clips: Clip[] = [
	{ id: 1, text: "مَرْحَبًا", pinned: true },
	{ id: 2, text: "https://example.invalid/image", pinned: false },
	{
		id: 3,
		text: "Copied image",
		pinned: false,
		image: { width: 1, height: 1, bytes: 4, thumbnail: "data:image/png;base64,AA==" }
	}
];
test("Frost filters distinguish text, links and images without losing Arabic search or pins", () => {
	expect(filteredResults(clips, "", false, "All")).toHaveLength(3);
	expect(filteredResults(clips, "", false, "Text").map((i) => i.id)).toEqual([1]);
	expect(filteredResults(clips, "", false, "Links").map((i) => i.id)).toEqual([2]);
	expect(filteredResults(clips, "", false, "Images").map((i) => i.id)).toEqual([3]);
	expect(filteredResults(clips, "مرحبا", true, "All").map((i) => i.id)).toEqual([1]);
	expect(clips.map((i) => i.id)).toEqual([1, 2, 3]);
});
test("link classification never treats script or multiline text as a link", () => {
	expect(isClipboardLink("javascript:alert(1)")).toBe(false);
	expect(isClipboardLink("https://example.invalid\nnotes")).toBe(false);
	expect(isClipboardLink(" HTTP://example.invalid ")).toBe(true);
});
test("Copy Only outcomes are exposed without treating a native paste as confirmed", async () => {
	const value: Snapshot = {
		items: clips,
		status: {
			enabled: true,
			revision: 1,
			count: 3,
			canUndo: false,
			undoId: null,
			undoRemainingMs: 0,
			rememberMonitoring: false,
			error: "Copied only: destination uncertain."
		}
	};
	const c = new ClipboardController(
		{ snapshot: async () => value, listen: async () => () => {}, action: async () => value },
		() => {}
	);
	expect(await c.action({ kind: "paste", id: 1 })).toBe(true);
	expect(c.lastError).toContain("Copied only");
	c.dispose();
});
