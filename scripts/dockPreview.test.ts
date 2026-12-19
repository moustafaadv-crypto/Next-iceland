import { expect, test } from "bun:test";
import { reconcilePreviewWindows } from "../src/dockPreview";

test("preview identity is independent of duplicate or translated titles and cache capacity", () => {
	const windows: [number, string][] = Array.from({ length: 50 }, (_, i) => [i + 1, "عنوان مكرر"]);
	const result = reconcilePreviewWindows([], windows);
	expect(result).toHaveLength(50);
	expect(new Set(result.map((p) => p.hwnd)).size).toBe(50);
});

test("focus-order updates do not reorder open previews or discard valid images", () => {
	const previous = [
		{ hwnd: 1, title: "Old", image: "cached" },
		{ hwnd: 2, title: "Same", image: "" }
	];
	const result = reconcilePreviewWindows(previous, [
		[2, "Same"],
		[3, "Same"],
		[1, "Renamed"]
	]);
	expect(result.map((p) => p.hwnd)).toEqual([1, 2, 3]);
	expect(result[0]).toEqual({ hwnd: 1, title: "Renamed", image: "cached" });
	expect(previous[0].title).toBe("Old");
});

test("closed windows disappear, new windows append, and duplicate identities cannot duplicate actions", () => {
	const result = reconcilePreviewWindows(
		[{ hwnd: 1, title: "Closed", image: "old" }],
		[
			[2, "New"],
			[2, "New"]
		]
	);
	expect(result).toEqual([{ hwnd: 2, title: "New", image: "" }]);
	expect(reconcilePreviewWindows(result, [])).toEqual([]);
});
