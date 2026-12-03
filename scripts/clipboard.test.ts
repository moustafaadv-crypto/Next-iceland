import { expect, test } from "bun:test";
import {
	ClipboardController,
	move,
	results,
	selection,
	reveal
} from "../src/clipboard-shell/model";
import type { Clip, Snapshot, Status, Transport } from "../src/clipboard-shell/model";
const items: Clip[] = [
	{ id: 1, text: "مَرْحَبًا بالعالم", pinned: true },
	{ id: 2, text: "English\r\nText", pinned: false }
];
const snapshot = (revision = 1, entries = items): Snapshot => ({
	status: {
		revision,
		enabled: true,
		count: entries.length,
		canUndo: false,
		undoId: null,
		undoRemainingMs: 0,
		rememberMonitoring: false,
		error: null
	},
	items: entries
});
function deferred<T>() {
	let resolve!: (value: T) => void;
	let reject!: (reason: Error) => void;
	const promise = new Promise<T>((yes, no) => {
		resolve = yes;
		reject = no;
	});
	return { promise, resolve, reject };
}
function fake(): Transport & { stops: number; notify: (status?: Status) => void } {
	const value = {
		stops: 0,
		notify: (_status?: Status) => {},
		snapshot: async () => snapshot(),
		action: async () => snapshot(2),
		listen: async (fn: (status?: Status) => void) => {
			value.notify = fn;
			return () => {
				value.stops++;
			};
		}
	};
	return value;
}
test("Arabic/English search does not mutate copied content; pins filter independently", () => {
	expect(results(items, "مرحبا", false).map((i) => i.id)).toEqual([1]);
	expect(results(items, "ENGLISH", false).map((i) => i.id)).toEqual([2]);
	expect(results(items, "english", true)).toEqual([]);
	expect(results(items, "", true).map((i) => i.id)).toEqual([1]);
	expect(items[0].text).toBe("مَرْحَبًا بالعالم");
});
test("empty results never retain a hidden copy target; navigation clamps and reconciles", () => {
	expect(selection([], 1)).toBeNull();
	expect(move([], null, 1)).toBeNull();
	expect(selection([items[1]], 1)).toBe(2);
	expect(selection(items, 2)).toBe(2);
	expect(move(items, 1, -1)).toBe(1);
	expect(move(items, 1, 1)).toBe(2);
	expect(move(items, 2, 1)).toBe(2);
});
test("subscribes before initial read, cleans up normally and rejects late subscriptions", async () => {
	const boundary = fake(),
		values: (Snapshot | null)[] = [];
	const controller = new ClipboardController(boundary, (value) => values.push(value));
	await controller.start();
	expect(values[0]?.items.length).toBe(2);
	controller.dispose();
	expect(boundary.stops).toBe(1);
	const pending = deferred<() => void>();
	let stops = 0;
	const late = new ClipboardController({ ...fake(), listen: () => pending.promise }, () => {
		throw new Error("unmounted update");
	});
	const start = late.start();
	late.dispose();
	pending.resolve(() => {
		stops++;
	});
	await start;
	expect(stops).toBe(1);
});
test("late snapshot cannot resurrect content after clear/disable or after disposal", async () => {
	const boundary = fake(),
		pending = deferred<Snapshot>();
	let value: Snapshot | null = null;
	const controller = new ClipboardController(boundary, (next) => {
		value = next;
	});
	await controller.start();
	boundary.snapshot = () => pending.promise;
	const refreshing = controller.refresh();
	boundary.action = async () => ({
		...snapshot(3, []),
		status: { ...snapshot(3, []).status, enabled: false }
	});
	await controller.action({ kind: "clear", confirmed: true, revision: 1 });
	pending.resolve(snapshot(2));
	await refreshing;
	expect((value as Snapshot | null)?.items).toEqual([]);
	expect((value as Snapshot | null)?.status.enabled).toBe(false);
	controller.dispose();
	await controller.refresh();
	expect((value as Snapshot | null)?.items).toEqual([]);
});
test("actions are single flight, use IDs only and preserve generic errors without content", async () => {
	const boundary = fake(),
		pending = deferred<Snapshot>();
	let calls = 0;
	let message = "";
	boundary.action = async (action) => {
		calls++;
		expect(action).toEqual({ kind: "copy", id: 1 });
		return pending.promise;
	};
	const controller = new ClipboardController(boundary, (_, error) => {
		message = error;
	});
	const one = controller.action({ kind: "copy", id: 1 });
	expect(await controller.action({ kind: "copy", id: 2 })).toBe(false);
	pending.reject(new Error("private test content"));
	expect(await one).toBe(false);
	expect(calls).toBe(1);
	expect(message).not.toContain("private test content");
});
test("read/listener failures produce retry state with no retained items", async () => {
	const boundary = fake();
	let value: Snapshot | null = snapshot();
	let error = "";
	boundary.snapshot = async () => {
		throw new Error("private");
	};
	const controller = new ClipboardController(boundary, (next, message) => {
		value = next;
		error = message;
	});
	await controller.start();
	expect(value).toBeNull();
	expect(error.length).toBeGreaterThan(0);
	controller.dispose();
});
test("clipboard notifications coalesce into one active snapshot and one follow-up", async () => {
	const boundary = fake(),
		pending = deferred<Snapshot>();
	let calls = 0;
	boundary.snapshot = async () => {
		calls++;
		return calls === 1 ? pending.promise : snapshot(2);
	};
	const controller = new ClipboardController(boundary, () => {});
	const start = controller.start();
	await Promise.resolve();
	await Promise.resolve();
	for (let i = 0; i < 100; i++) boundary.notify();
	expect(calls).toBe(1);
	pending.resolve(snapshot());
	await start;
	expect(calls).toBe(2);
	controller.dispose();
});
test("disabled metadata erases displayed content immediately before a delayed snapshot resolves", async () => {
	const boundary = fake(),
		pending = deferred<Snapshot>();
	let value: Snapshot | null = null;
	const controller = new ClipboardController(boundary, (next) => {
		value = next;
	});
	await controller.start();
	boundary.snapshot = () => pending.promise;
	boundary.notify({ ...snapshot(4, []).status, enabled: false });
	expect((value as Snapshot | null)?.items).toEqual([]);
	pending.resolve(snapshot(2));
	await Promise.resolve();
	await Promise.resolve();
	expect((value as Snapshot | null)?.status.revision).toBe(4);
	controller.dispose();
});
test("retry repairs a failed event subscription and later disposal unregisters it", async () => {
	const boundary = fake(),
		listen = boundary.listen;
	let fail = true;
	boundary.listen = async (callback) => {
		if (fail) {
			fail = false;
			throw new Error("fixture");
		}
		return listen(callback);
	};
	let value: Snapshot | null = null;
	const controller = new ClipboardController(boundary, (next) => {
		value = next;
	});
	await controller.start();
	expect(value).toBeNull();
	await controller.retry();
	expect((value as Snapshot | null)?.items.length).toBe(2);
	controller.dispose();
	expect(boundary.stops).toBe(1);
});
test("pins lead main/search views stably without mutation or duplicate views", () => {
	const input = [
		{ id: 3, text: "match newest", pinned: false },
		{ id: 2, text: "match middle", pinned: true },
		{ id: 1, text: "match oldest", pinned: true }
	];
	expect(results(input, "", false).map((i) => i.id)).toEqual([2, 1, 3]);
	expect(results(input, "MATCH", false).map((i) => i.id)).toEqual([2, 1, 3]);
	expect(results(input, "", true).map((i) => i.id)).toEqual([2, 1]);
	input[1].pinned = false;
	expect(results(input, "match", false).map((i) => i.id)).toEqual([1, 3, 2]);
	expect(input.map((i) => i.id)).toEqual([3, 2, 1]);
	expect(selection(results(input, "", false), 2)).toBe(2);
});
test("targeted reveal scrolls only the list by the minimum necessary distance", () => {
	const list = { scrollTop: 100, getBoundingClientRect: () => ({ top: 20, bottom: 120 }) };
	const row = (top: number, bottom: number) => ({ getBoundingClientRect: () => ({ top, bottom }) });
	reveal(list as HTMLElement, row(30, 60) as HTMLElement);
	expect(list.scrollTop).toBe(100);
	reveal(list as HTMLElement, row(110, 150) as HTMLElement);
	expect(list.scrollTop).toBe(130);
	reveal(list as HTMLElement, row(0, 30) as HTMLElement);
	expect(list.scrollTop).toBe(110);
});
