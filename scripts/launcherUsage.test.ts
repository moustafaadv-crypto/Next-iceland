import { test, expect } from "bun:test";
import {
	parseUsage,
	usageSections,
	UsageController,
	type UsageSnapshot
} from "../src/launcher-shell/usage";
import { nextHomeItem } from "../src/launcher-shell/home-navigation";
import { LaunchController } from "../src/launcher-shell/launch";
const entry = (n: number) => ({
	id: "use-" + n.toString(16).padStart(32, "0"),
	name: "App " + n,
	catalog_id: "app-" + n.toString(16).padStart(16, "0"),
	frequency: 4,
	last_launch_ms: 1714000000000,
	reason: "Four successful Bloom launches and recent activity."
});
const data = (): UsageSnapshot => ({
	revision: 1,
	recording: true,
	suggestions_enabled: true,
	suggestions: [entry(1), entry(2)],
	recent: [entry(3)]
});
test("usage snapshots validate bounded durable handles and discard private metadata", () => {
	const d = data();
	expect(
		parseUsage({ ...d, suggestions: [{ ...entry(1), path: "private", arguments: "hidden" }] })
			.suggestions
	).toEqual([entry(1)]);
	for (const bad of [
		{ ...d, suggestions: [{ ...entry(1), id: "app-0000000000000001" }] },
		{ ...d, revision: -1 },
		{ ...d, recent: [entry(1)] },
		{ ...d, suggestions: Array.from({ length: 6 }, (_, i) => entry(i + 1)) }
	])
		expect(() => parseUsage(bad)).toThrow();
});
test("pin commits immediately deduplicate all usage sections before backend refresh", () => {
	const d = data();
	const result = usageSections(
		[{ id: "pin-" + "1".repeat(32), name: "Pinned", catalog_id: entry(1).catalog_id }],
		d
	);
	expect(result.suggestions.map((e) => e.name)).toEqual(["App 2"]);
	expect(result.recent.map((e) => e.name)).toEqual(["App 3"]);
});
test("opt out hides both sections and disabling suggestions preserves recent", () => {
	const d = data();
	d.recording = false;
	expect(usageSections([], d)).toEqual({ suggestions: [], recent: [] });
	d.recording = true;
	d.suggestions_enabled = false;
	expect(usageSections([], d).suggestions).toEqual([]);
	expect(usageSections([], d).recent.length).toBe(1);
});
test("four-direction navigation crosses sections with unequal grid lengths", () => {
	const p = [
		{ x: 10, y: 10 },
		{ x: 30, y: 10 },
		{ x: 10, y: 60 },
		{ x: 30, y: 60 },
		{ x: 50, y: 60 },
		{ x: 10, y: 110 },
		{ x: 30, y: 110 }
	];
	expect(nextHomeItem(p, 0, "ArrowRight")).toBe(1);
	expect(nextHomeItem(p, 1, "ArrowLeft")).toBe(0);
	expect(nextHomeItem(p, 1, "ArrowDown")).toBe(3);
	expect(nextHomeItem(p, 3, "ArrowUp")).toBe(1);
	expect(nextHomeItem(p, 4, "ArrowDown")).toBe(6);
	expect(nextHomeItem(p, 0, "ArrowLeft")).toBe(0);
});
test("usage launches reuse the existing generation-qualified launch gate", async () => {
	const calls: unknown[] = [];
	const c = new LaunchController(
		8,
		() => entry(1),
		async (r) => {
			calls.push(r);
			return { status: "accepted", request_id: r.requestId };
		},
		() => {}
	);
	await c.submit();
	await c.submit();
	expect(calls).toEqual([{ generation: 8, requestId: 1, id: entry(1).id }]);
});
test("late usage replies cannot update a destroyed WebView", async () => {
	let resolve!: (value: UsageSnapshot) => void;
	let updates = 0;
	const c = new UsageController(
		() => new Promise((r) => (resolve = r)),
		() => updates++
	);
	const task = c.refresh();
	c.dispose();
	resolve(data());
	await task;
	expect(updates).toBe(0);
});
test("older replies never replace a confirmed privacy state", async () => {
	let revision = 3;
	const c = new UsageController(
		async () => ({ ...data(), revision }),
		() => {}
	);
	await c.refresh();
	revision = 2;
	await c.refresh();
	expect(c.state.data?.revision).toBe(3);
});
test("invalid snapshots fail closed without synthesizing activity", async () => {
	const c = new UsageController(
		async () => ({}),
		() => {}
	);
	await c.refresh();
	expect(c.state.data).toBeNull();
	expect(c.state.error).toContain("Invalid");
});
