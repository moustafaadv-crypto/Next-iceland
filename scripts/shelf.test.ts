import { expect, test } from "bun:test";
import {
	applyDrop,
	entriesOf,
	fileSize,
	leaving,
	planDrop,
	readyFiles,
	restoredShelf,
	savedShelf,
	searchesShelf,
	SHELF_PLACES,
	shelfCount,
	shortName,
	withLocated,
	withoutItems,
	withUsed,
	type Incoming,
	type ShelfSlot
} from "../src/shelf";

const drop = (slots: ShelfSlot[], incoming: Incoming) =>
	applyDrop(slots, planDrop(slots, incoming)).slots;
const filled = (count: number) =>
	Array.from({ length: count }).reduce<ShelfSlot[]>(
		(slots, _, index) => drop(slots, { paths: [`C:\\${index}.png`] }),
		[]
	);

test("files dropped together take one place, newest first", () => {
	const slots = drop(drop([], { paths: ["C:\\a.png"] }), {
		paths: ["C:\\b.png", "C:\\c.png", "C:\\B.PNG"]
	});
	expect(slots.map((slot) => slot.type)).toEqual(["stack", "file"]);
	expect(entriesOf(slots[0]).map((entry) => entry.name)).toEqual(["b.png", "c.png"]);
	expect(shelfCount(drop(slots, { text: "Hello" }))).toBe("3 files, 1 text");
});

test("what is there already only moves to the front", () => {
	const slots = drop(drop(filled(2), { text: "Hi" }), { paths: ["c:\\0.PNG"] });
	expect(slots.map((slot) => (slot.type === "stack" ? "" : slot.name))).toEqual([
		"0.png",
		"Hi",
		"1.png"
	]);
	expect(drop(slots, { text: "Hi" }).length).toBe(3);
	// One new file among old ones is taken by itself.
	expect(planDrop(slots, { paths: ["C:\\1.png", "C:\\new.png"] }).paths).toEqual(["C:\\new.png"]);
	expect(drop(slots, {})).toBe(slots);
});

test("a full Shelf lets the used one go first, then the oldest file, never a text", () => {
	const full = filled(SHELF_PLACES);
	expect(leaving(full)).toMatchObject({ name: "0.png" });
	const used = withUsed(full, ["c:\\4.png"]);
	const plan = planDrop(used, { paths: ["C:\\new.png"] });
	expect(plan.leaves).toMatchObject({ name: "4.png" });
	const next = applyDrop(used, plan).slots;
	expect(next.length).toBe(SHELF_PLACES);
	expect(next.some((slot) => slot.type === "file" && slot.name === "4.png")).toBe(false);

	const texts = Array.from({ length: SHELF_PLACES }).reduce<ShelfSlot[]>(
		(slots, _, index) => drop(slots, { text: `t${index}` }),
		[]
	);
	expect(planDrop(texts, { paths: ["C:\\a"] }).refused).toBe(true);
	expect(drop(texts, { paths: ["C:\\a"] })).toBe(texts);
	expect(planDrop(texts, { text: "t3" }).already).toBeDefined();
});

test("taking a file out of a stack leaves the rest, and the last one is itself again", () => {
	const slots = drop([], { paths: ["C:\\a", "C:\\b", "C:\\c"] });
	const [a, b] = entriesOf(slots[0]);
	const two = withoutItems(slots, new Set([a.id]));
	expect(entriesOf(two[0]).length).toBe(2);
	expect(withoutItems(two, new Set([b.id]))).toMatchObject([{ type: "file", name: "c" }]);
	expect(withoutItems(slots, new Set([slots[0].id]))).toEqual([]);
	// The list before is untouched, which is what Undo gives back.
	expect(entriesOf(slots[0]).length).toBe(3);
	expect(withUsed(slots, ["C:\\b"])[0].used).toBe(true);
	expect(slots[0].used).toBeUndefined();
});

test("a renamed file takes its new name, a lost one stays, and silence changes nothing", () => {
	const slots = drop(drop([], { paths: ["C:\\a.psd"] }), { paths: ["C:\\b.psd", "D:\\c.psd"] });
	const asked = ["C:\\a.psd", "C:\\b.psd", "D:\\c.psd"];
	const next = withLocated(slots, asked, [
		{ state: "moved", path: "C:\\final\\a2.psd", key: "k", size: 5 },
		{ state: "missing", path: "C:\\b.psd", key: null, size: null },
		{ state: "unknown", path: "D:\\c.psd", key: null, size: null }
	]);
	expect(next[1]).toMatchObject({ name: "a2.psd", path: "C:\\final\\a2.psd", missing: false });
	expect(entriesOf(next[0]).map((entry) => !!entry.missing)).toEqual([true, false]);
	expect(readyFiles(next).map((entry) => entry.name)).toEqual(["c.psd", "a2.psd"]);
	const same = withLocated(
		next,
		["C:\\final\\a2.psd"],
		[{ state: "here", path: "C:\\final\\a2.psd", key: "k", size: 5 }]
	);
	expect(same).toBe(next);
});

test("files come back after a restart and texts do not", () => {
	const slots = drop(drop(filled(1), { text: "my password" }), { paths: ["C:\\a", "C:\\b"] });
	const saved = savedShelf(slots);
	expect(saved).not.toContain("password");
	expect(restoredShelf(saved).map((slot) => slot.type)).toEqual(["stack", "file"]);
	// The old format: flat, some without a type, texts among them.
	expect(
		restoredShelf(
			JSON.stringify([
				{ id: "1", name: "old.png", path: "C:\\old.png", timestamp: 1 },
				{ id: "2", type: "text", name: "t", text: "secret", timestamp: 1 },
				{ id: "3" },
				null
			])
		)
	).toMatchObject([{ type: "file", name: "old.png" }]);
	for (const bad of [null, "", "{", "{}", "7"]) expect(restoredShelf(bad)).toEqual([]);
});

test("names and sizes stay short and keep the type", () => {
	expect(shortName("poster-final-version-12.psd", 15)).toBe("poster-f…12.psd");
	expect(shortName("a.psd", 15)).toBe("a.psd");
	expect([900, 1024, 1_500_000, 25_000_000, 1_048_000].map(fileSize)).toEqual([
		"900 B",
		"1 KB",
		"1.4 MB",
		"24 MB",
		"1.0 MB"
	]);
});

test("Search finds the Shelf in both languages and on the wrong keyboard", () => {
	for (const word of ["shelf", "She", "رف", "الرف", "شيلف", "vt", "ساثمب"])
		expect(searchesShelf(word)).toBe(true);
	for (const word of ["", "s", "sh", "photoshop", "v", "shelfie"])
		expect(searchesShelf(word)).toBe(false);
});
