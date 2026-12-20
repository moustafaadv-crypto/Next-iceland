import { expect, test } from "bun:test";
import {
	PinsController,
	parsePins,
	reorderedPins,
	homePins,
	type PinEntry,
	type PinsSnapshot
} from "../src/launcher-shell/pins";
import { LaunchController } from "../src/launcher-shell/launch";
const entry = (n: number, available = true): PinEntry => ({
	id: "pin-" + n.toString(16).padStart(32, "0"),
	name: "App " + n,
	catalog_id: available ? "app-" + n.toString(16).padStart(16, "0") : null
});
const snap = (revision = 1): PinsSnapshot => ({
	revision,
	entries: [entry(1), entry(2, false)],
	shortcut: "Alt+Space"
});
const settle = async () => {
	for (let n = 0; n < 16; n++) await Promise.resolve();
};
test("durable pin handles are distinct from runtime ids and private metadata is discarded", () => {
	const s = snap();
	expect(parsePins({ ...s, entries: [{ ...entry(1), path: "private" }] }).entries).toEqual([
		entry(1)
	]);
	for (const value of [
		null,
		{ ...s, revision: -1 },
		{ ...s, entries: [{ ...entry(1), id: "app-0000000000000001" }] },
		{ ...s, entries: [entry(1), entry(1)] }
	])
		expect(() => parsePins(value)).toThrow();
});
test("missing apps remain removable ordered entries rather than a fallback selection", () => {
	const s = parsePins(snap());
	expect(s.entries[1].catalog_id).toBeNull();
	expect(s.entries[1].name).toBe("App 2");
	expect(reorderedPins(s.entries, s.entries[1].id, 0)).toEqual([s.entries[1].id, s.entries[0].id]);
});
test("responsive home collapses rows and does not invent future sections", () => {
	const all = Array.from({ length: 15 }, (_, i) => entry(i + 1));
	expect(homePins(all, 5, false).visible.length).toBe(10);
	expect(homePins(all, 3, false).visible.length).toBe(6);
	expect(homePins(all, 5, true).visible.length).toBe(15);
	expect(homePins([], 5, false).visible).toEqual([]);
});
test("mutations use confirmed revisions and do not mutate Dock or shortcut preferences", async () => {
	const calls: unknown[] = [];
	const c = new PinsController(
		{
			snapshot: async () => snap(),
			mutate: async (r, a) => {
				calls.push({ r, a });
				return { ...snap(2), entries: [entry(1)] };
			}
		},
		() => {}
	);
	await c.refresh();
	await c.mutate({ op: "unpin", key: entry(2).id });
	expect(calls).toEqual([{ r: 1, a: { op: "unpin", key: entry(2).id } }]);
	expect(c.state.data?.shortcut).toBe("Alt+Space");
	expect(c.state.data?.revision).toBe(2);
});
test("failed writes retain old state and require read recovery before another mutation", async () => {
	let count = 0;
	const c = new PinsController(
		{
			snapshot: async () => snap(),
			mutate: async () => {
				count++;
				throw "Could not save pins";
			}
		},
		() => {}
	);
	await c.refresh();
	await c.mutate({ op: "unpin", key: entry(1).id });
	expect(c.state.data?.entries.length).toBe(2);
	expect(c.state.error).toBe("Could not save pins");
	await c.mutate({ op: "unpin", key: entry(1).id });
	expect(count).toBe(1);
	await c.refresh();
	expect(c.state.error).toBeNull();
});
test("a stale read never rolls back a confirmed snapshot", async () => {
	let revision = 3;
	const c = new PinsController(
		{ snapshot: async () => snap(revision), mutate: async () => snap(4) },
		() => {}
	);
	await c.refresh();
	revision = 2;
	await c.refresh();
	expect(c.state.data?.revision).toBe(3);
});
test("late results after native shell disposal do not publish", async () => {
	let resolve!: (s: PinsSnapshot) => void;
	let changes = 0;
	const c = new PinsController(
		{ snapshot: () => new Promise((r) => (resolve = r)), mutate: async () => snap() },
		() => changes++
	);
	const task = c.refresh();
	const before = changes;
	c.dispose();
	resolve(snap());
	await task;
	expect(changes).toBe(before);
});
test("mutations and refreshes remain single-flight", async () => {
	let resolve!: (s: PinsSnapshot) => void;
	let writes = 0,
		reads = 0;
	const c = new PinsController(
		{
			snapshot: async () => {
				reads++;
				return snap();
			},
			mutate: () => {
				writes++;
				return new Promise((r) => (resolve = r));
			}
		},
		() => {}
	);
	await c.refresh();
	const task = c.mutate({ op: "unpin", key: entry(1).id });
	await c.mutate({ op: "unpin", key: entry(2).id });
	await c.refresh();
	expect(writes).toBe(1);
	resolve(snap(2));
	await task;
	await settle();
	expect(reads).toBe(2);
});
test("pinned launching uses the existing request gate and never sends paths", async () => {
	const calls: unknown[] = [];
	const controller = new LaunchController(
		7,
		() => ({ id: entry(1).id, name: "Editor" }),
		async (r) => {
			calls.push(r);
			return { status: "accepted", request_id: r.requestId };
		},
		() => {}
	);
	await controller.submit();
	await controller.submit();
	expect(calls).toEqual([{ generation: 7, requestId: 1, id: entry(1).id }]);
	expect(controller.state.phase).toBe("accepted");
});
