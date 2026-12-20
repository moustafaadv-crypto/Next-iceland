import { expect, test } from "bun:test";
import { CatalogController, parseSnapshot } from "../src/launcher-shell/catalog";
import type { CatalogBoundary, CatalogSnapshot, CatalogState } from "../src/launcher-shell/catalog";

const app = (n: number, name = `Editor ${n}`) => ({
	id: `app-${n.toString(16).padStart(16, "0")}`,
	name
});
const snapshot = (
	revision = 1,
	entries = [app(1, "Adobe Photoshop"), app(2, "Figma")],
	extra: Partial<CatalogSnapshot> = {}
): CatalogSnapshot => ({
	revision,
	entries,
	initialized: true,
	loading: false,
	stale: false,
	error: null,
	retrieval_us: 12,
	payload_bytes: 240,
	...extra
});
function deferred<T>() {
	let resolve!: (value: T) => void;
	let reject!: (error: Error) => void;
	const promise = new Promise<T>((yes, no) => {
		resolve = yes;
		reject = no;
	});
	return { promise, resolve, reject };
}
const settle = async () => {
	for (let i = 0; i < 12; i++) await Promise.resolve();
};
class Fake implements CatalogBoundary {
	requests: boolean[] = [];
	iconRequests: string[][] = [];
	stops = 0;
	listeners = new Map<string, () => void>();
	read: (refresh: boolean) => Promise<unknown> = async () => snapshot();
	iconRead: (ids: string[]) => Promise<Record<string, string>> = async () => ({});
	async snapshot(refresh: boolean) {
		this.requests.push(refresh);
		return this.read(refresh);
	}
	async icons(ids: string[]) {
		this.iconRequests.push(ids);
		return this.iconRead(ids);
	}
	async listen(event: "installed-apps-updated" | "launcher-catalog-status", callback: () => void) {
		this.listeners.set(event, callback);
		return () => {
			this.stops++;
			this.listeners.delete(event);
		};
	}
	emit(event = "installed-apps-updated") {
		this.listeners.get(event)?.();
	}
}
function setup(fake = new Fake()) {
	const states: CatalogState[] = [];
	const controller = new CatalogController(fake, (state) => states.push(state));
	return { fake, controller, states };
}

test("validates native snapshots and discards unnecessary metadata", () => {
	const value = { ...snapshot(), entries: [{ ...app(1), path: "private", executable: "hidden" }] };
	expect(parseSnapshot(value).entries).toEqual([app(1)]);
	for (const bad of [
		null,
		{},
		snapshot(-1),
		snapshot(1, [{ id: "path.exe", name: "Editor" }]),
		snapshot(1, [app(1, "")])
	])
		expect(() => parseSnapshot(bad)).toThrow();
});
test("home-visible icons reuse the bounded catalog pipeline in batches of seven", async () => {
	const fake = new Fake();
	fake.read = async () =>
		snapshot(
			1,
			Array.from({ length: 24 }, (_, n) => app(n + 1))
		);
	const { controller } = setup(fake);
	await controller.start();
	await settle();
	controller.setVisibleIcons(Array.from({ length: 21 }, (_, n) => app(n + 1).id));
	await settle();
	expect(fake.iconRequests.every((ids) => ids.length <= 7)).toBe(true);
	for (let n = 1; n <= 21; n++) expect(controller.state.icons.has(app(n).id)).toBe(true);
	controller.dispose();
});
test("initial asynchronous load remains searchable and only reads once", async () => {
	const { fake, controller } = setup();
	const pending = deferred<unknown>();
	fake.read = () => pending.promise;
	const started = controller.start();
	await settle();
	expect(controller.state.loading).toBe(true);
	controller.setQuery("فوتوشوب");
	pending.resolve(snapshot());
	await started;
	expect(controller.state.results.map((a) => a.name)).toEqual(["Adobe Photoshop"]);
	expect(controller.state.loading).toBe(false);
	expect(fake.requests).toEqual([false]);
	controller.dispose();
});
test("fast typing performs local search without snapshot or scan requests", async () => {
	const { fake, controller } = setup();
	await controller.start();
	for (const text of ["p", "ph", "photo", "فُوتُوشُوب", "missing", ""]) controller.setQuery(text);
	expect(fake.requests).toEqual([false]);
	expect(controller.state.results.length).toBe(2);
	controller.dispose();
});
test("keyboard/mouse selection uses identity and Enter only acknowledges", async () => {
	const { fake, controller } = setup();
	fake.read = async () => snapshot(1, [app(1, "Design"), app(2, "Design"), app(3, "Design")]);
	await controller.start();
	controller.move(-1);
	expect(controller.state.selectedId).toBe(app(3).id);
	controller.move(1);
	expect(controller.state.selectedId).toBe(app(1).id);
	controller.select(app(2).id);
	controller.acknowledge();
	expect(controller.state.selectedId).toBe(app(2).id);
	expect(controller.state.feedback).toContain("was not opened");
	expect(fake.requests).toEqual([false]);
	expect([...fake.listeners.keys()]).toHaveLength(2);
	// Boundary intentionally has only snapshot, icons and subscriptions: no execute method.
	controller.select("unknown");
	expect(controller.state.selectedId).toBe(app(2).id);
	controller.dispose();
});
test("catalog update preserves query and selected identity across reorder and rename", async () => {
	const { fake, controller } = setup();
	fake.read = async () => snapshot(1, [app(1, "Design"), app(2, "Design")]);
	await controller.start();
	controller.setQuery("design");
	controller.select(app(2).id);
	fake.read = async () =>
		snapshot(2, [app(2, "Design Revised"), app(3, "Design"), app(1, "Design")]);
	fake.emit();
	await settle();
	expect(controller.state.query).toBe("design");
	expect(controller.state.selectedId).toBe(app(2).id);
	fake.read = async () => snapshot(3, [app(1, "Design")]);
	fake.emit();
	await settle();
	expect(controller.state.selectedId).toBe(app(1).id);
	controller.dispose();
});
test("explicit refresh coalesces concurrent requests and never adds listeners", async () => {
	const { fake, controller } = setup();
	await controller.start();
	const pending = deferred<unknown>();
	fake.read = () => pending.promise;
	const first = controller.refresh();
	await controller.refresh();
	fake.emit();
	fake.emit("launcher-catalog-status");
	expect(fake.requests).toEqual([false, true]);
	expect(controller.state.stale).toBe(true);
	fake.read = async () => snapshot(3);
	pending.resolve(snapshot(2));
	await first;
	await settle();
	expect(fake.requests).toEqual([false, true, true]);
	expect(fake.listeners.size).toBe(2);
	controller.dispose();
	expect(fake.stops).toBe(2);
});
test("search stays responsive on stale data during background refresh", async () => {
	const { fake, controller } = setup();
	await controller.start();
	const pending = deferred<unknown>();
	fake.read = () => pending.promise;
	fake.emit();
	await settle();
	controller.setQuery("fig");
	expect(controller.state.results[0].name).toBe("Figma");
	expect(controller.state.loading && controller.state.stale).toBe(true);
	pending.resolve(snapshot(2));
	await settle();
	expect(controller.state.query).toBe("fig");
	controller.dispose();
});
test("failure keeps cached results and explicit retry recovers", async () => {
	const { fake, controller } = setup();
	await controller.start();
	fake.read = async () => {
		throw new Error("Catalog unavailable");
	};
	await controller.refresh();
	expect(controller.state.stale).toBe(true);
	expect(controller.state.error).toBe("Catalog unavailable");
	expect(controller.state.entries).toHaveLength(2);
	fake.read = async () => snapshot(2);
	await controller.refresh();
	expect(controller.state.error).toBeNull();
	expect(controller.state.stale).toBe(false);
	controller.dispose();
});
test("successful empty, initial failure and no matches are distinct", async () => {
	const { fake, controller } = setup();
	fake.read = async () => snapshot(1, []);
	await controller.start();
	expect(controller.state.initialized).toBe(true);
	expect(controller.state.error).toBeNull();
	fake.read = async () => {
		throw new Error("failed refresh of a valid empty catalog");
	};
	await controller.refresh();
	expect(controller.state.initialized && controller.state.stale).toBe(true);
	fake.read = async () => snapshot(2);
	await controller.refresh();
	controller.setQuery("nothing");
	expect(controller.state.results).toEqual([]);
	expect(controller.state.entries).toHaveLength(2);
	expect(controller.state.selectedId).toBeNull();
	controller.acknowledge();
	expect(controller.state.feedback).toBe("");
	controller.dispose();
	const failed = setup();
	failed.fake.read = async () => {
		throw new Error("offline");
	};
	await failed.controller.start();
	expect(failed.controller.state.initialized).toBe(false);
	expect(failed.controller.state.loading).toBe(false);
	expect(failed.controller.state.error).toBe("offline");
	failed.controller.dispose();
});
test("older catalog revision cannot overwrite current results", async () => {
	const { fake, controller } = setup();
	fake.read = async () => snapshot(10);
	await controller.start();
	fake.read = async () => snapshot(9, [app(9)]);
	fake.emit();
	await settle();
	expect(controller.state.revision).toBe(10);
	expect(controller.state.entries[0].id).toBe(app(1).id);
	expect(controller.state.stale).toBe(true);
	controller.dispose();
});
test("closing during retrieval ignores late responses and unsubscribes exactly once", async () => {
	const { fake, controller, states } = setup();
	const pending = deferred<unknown>();
	fake.read = () => pending.promise;
	const started = controller.start();
	await settle();
	controller.dispose();
	const count = states.length;
	pending.resolve(snapshot());
	await started;
	fake.emit();
	controller.setQuery("late");
	await controller.refresh();
	controller.dispose();
	expect(states.length).toBe(count);
	expect(fake.stops).toBe(2);
	expect(fake.listeners.size).toBe(0);
	expect(fake.requests).toHaveLength(1);
	const next = setup();
	await next.controller.start();
	expect(next.controller.state.query).toBe("");
	next.controller.dispose();
});
test("late listener registration is cleaned up when a session closes", async () => {
	const fake = new Fake();
	const pending = deferred<() => void>();
	fake.listen = async () => pending.promise;
	const { controller } = setup(fake);
	const started = controller.start();
	controller.dispose();
	pending.resolve(() => fake.stops++);
	await started;
	expect(fake.stops).toBe(1);
	expect(fake.requests).toEqual([]);
});
test("subscription failure is recoverable through manual refresh", async () => {
	const fake = new Fake();
	const normal = fake.listen.bind(fake);
	let calls = 0;
	fake.listen = async (event, callback) => {
		if (++calls === 2) throw new Error("listener failed");
		return normal(event, callback);
	};
	const { controller } = setup(fake);
	await controller.start();
	expect(fake.stops).toBe(1);
	expect(controller.state.error).toContain("Live catalog updates");
	expect(controller.state.entries).toHaveLength(2);
	await controller.refresh();
	expect(fake.requests).toEqual([false, true]);
	controller.dispose();
});
test("icons are visible-only, bounded, cached, and safely fall back", async () => {
	const { fake, controller } = setup();
	fake.read = async () =>
		snapshot(
			1,
			Array.from({ length: 20 }, (_, i) => app(i + 1))
		);
	fake.iconRead = async (ids) =>
		Object.fromEntries(
			ids.map((id, i) => [
				id,
				i === 0
					? "data:image/png;base64,AAAA"
					: i === 1
						? "file:///secret"
						: "data:image/png;base64," + "A".repeat(65536)
			])
		);
	await controller.start();
	await settle();
	expect(fake.iconRequests[0]).toHaveLength(7);
	expect(controller.state.icons.get(app(1).id)).toBe("data:image/png;base64,AAAA");
	expect([...controller.state.icons.values()].filter(Boolean)).toHaveLength(1);
	controller.setQuery("");
	await settle();
	expect(fake.iconRequests).toHaveLength(1);
	controller.dispose();
});
test("late icon results after close never publish state", async () => {
	const { fake, controller, states } = setup();
	const pending = deferred<Record<string, string>>();
	fake.iconRead = () => pending.promise;
	await controller.start();
	controller.dispose();
	const count = states.length;
	pending.resolve({ [app(1).id]: "data:image/png;base64,AAAA" });
	await settle();
	expect(states).toHaveLength(count);
});
test("icon extraction failure uses fallback and stays within cache bounds", async () => {
	const { fake, controller } = setup();
	fake.read = async () =>
		snapshot(
			1,
			Array.from({ length: 150 }, (_, i) => app(i + 1, `Unique${i + 1}end`))
		);
	fake.iconRead = async () => {
		throw new Error("no icon");
	};
	await controller.start();
	await settle();
	for (let i = 1; i <= 150; i++) {
		controller.setQuery(`Unique${i}end`);
		await settle();
	}
	expect(controller.state.icons.size).toBeLessThanOrEqual(128);
	expect(controller.state.error).toBeNull();
	controller.dispose();
});
