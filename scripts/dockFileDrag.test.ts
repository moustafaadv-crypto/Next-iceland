import { afterEach, beforeEach, expect, jest, test } from "bun:test";
import {
	createFileDrag,
	fileDragLabel,
	NO_FILE_DRAG,
	type DropSupport,
	type DropTarget,
	type FileDragView
} from "../src/dockFileDrag";

beforeEach(() => jest.useFakeTimers());
afterEach(() => jest.useRealTimers());
const flush = async () => {
	for (let i = 0; i < 8; i++) await Promise.resolve();
};
const app = (key: string, ...windows: number[]): DropTarget => ({ kind: "app", key, windows });
const card = (key: string, hwnd: number): DropTarget => ({ kind: "window", key, hwnd });

function setup(support: Record<string, DropSupport> = {}, lists = true) {
	const log: string[] = [];
	const state = { view: NO_FILE_DRAG as FileDragView, accept: false };
	const drag = createFileDrag({
		view: (view) => (state.view = view),
		support: async (_, key) => support[key] ?? "open",
		accept: (accept) => (state.accept = accept),
		raise: async (hwnd) => (log.push(`raise ${hwnd}`), true),
		open: async (id, key) => void log.push(`open ${id} ${key}`),
		cancel: () => log.push("cancel"),
		fail: (error) => log.push(`fail ${error}`),
		listsWindows: () => lists
	});
	return { drag, log, state };
}

test("holding half a second brings the only window forward, once", async () => {
	const { drag, log, state } = setup();
	drag.enter(1, app("ps", 10));
	await flush();
	jest.advanceTimersByTime(499);
	expect(log).toEqual([]);
	expect(state.view.holding).toBe(true);
	jest.advanceTimersByTime(1);
	await flush();
	expect(log).toEqual(["raise 10"]);
	expect(state.view.raised).toBe(true);
	jest.advanceTimersByTime(3000);
	drag.leave();
	expect(log).toEqual(["raise 10"]);
	expect(state.view).toBe(NO_FILE_DRAG);
});

test("passing over an icon brings nothing forward", async () => {
	const { drag, log } = setup();
	drag.enter(1, app("a", 1));
	jest.advanceTimersByTime(300);
	drag.move(app("b", 2));
	jest.advanceTimersByTime(300);
	drag.leave();
	jest.advanceTimersByTime(2000);
	await flush();
	expect(log).toEqual([]);
});

test("a quick drop opens the files, even before the check returns", async () => {
	const { drag, log, state } = setup();
	drag.enter(4, app("ai"));
	expect(state.accept).toBe(true);
	drag.drop(app("ai"));
	await flush();
	expect(log).toEqual(["open 4 ai"]);
	expect(state.accept).toBe(false);
});

test("an app that can't open them only comes forward", async () => {
	const { drag, log } = setup({ wa: "hold", off: "hold" });
	drag.enter(1, app("wa", 5));
	drag.drop(app("wa", 5));
	await flush();
	expect(log).toEqual(["raise 5"]);
	drag.enter(2, app("off"));
	drag.drop(app("off"));
	await flush();
	expect(log[1]).toStartWith("fail");
});

test("an administrator app is refused and never brought forward", async () => {
	const { drag, log, state } = setup({ admin: "elevated" });
	drag.enter(1, app("admin", 9));
	await flush();
	expect(state.accept).toBe(false);
	jest.advanceTimersByTime(2000);
	drag.drop(app("admin", 9));
	await flush();
	expect(log).toEqual([]);
});

test("several windows open a list, and holding a card picks that window", async () => {
	const { drag, log, state } = setup();
	drag.enter(1, app("edge", 1, 2, 3));
	jest.advanceTimersByTime(500);
	expect(state.view.list).toBe("edge");
	expect(log).toEqual([]);
	drag.move(card("edge", 2));
	expect(state.view.hwnd).toBe(2);
	jest.advanceTimersByTime(500);
	await flush();
	expect(log).toEqual(["raise 2"]);
});

test("without previews the most recent window comes forward", async () => {
	const { drag, log } = setup({}, false);
	drag.enter(1, app("edge", 7, 8));
	jest.advanceTimersByTime(500);
	await flush();
	expect(log).toEqual(["raise 7"]);
});

test("crossing a neighbour on the way to a card keeps the list open", async () => {
	const { drag, log, state } = setup();
	drag.enter(1, app("edge", 1, 2));
	jest.advanceTimersByTime(500);
	drag.move(app("figma", 6));
	jest.advanceTimersByTime(219);
	expect(state.view.list).toBe("edge");
	drag.move(null);
	jest.advanceTimersByTime(299);
	expect(state.view.list).toBe("edge");
	drag.move(card("edge", 1));
	jest.advanceTimersByTime(400);
	expect(state.view.list).toBe("edge");
	expect(log).toEqual([]);
});

test("returning to the same card after a gap starts its hold again", async () => {
	const { drag, log } = setup();
	drag.enter(1, app("edge", 1, 2));
	jest.advanceTimersByTime(500);
	drag.move(card("edge", 1));
	jest.advanceTimersByTime(200);
	drag.move(null);
	jest.advanceTimersByTime(100);
	drag.move(card("edge", 1));
	jest.advanceTimersByTime(499);
	expect(log).toEqual([]);
	jest.advanceTimersByTime(1);
	await flush();
	expect(log).toEqual(["raise 1"]);
});

test("staying on the neighbour closes the list and holds there", async () => {
	const { drag, log, state } = setup();
	drag.enter(1, app("edge", 1, 2));
	jest.advanceTimersByTime(500);
	drag.move(app("figma", 6));
	jest.advanceTimersByTime(220);
	expect(state.view).toMatchObject({ key: "figma", list: null });
	jest.advanceTimersByTime(500);
	await flush();
	expect(log).toEqual(["raise 6"]);
});

test("letting go on nothing puts raised windows back", async () => {
	const { drag, log } = setup();
	drag.enter(1, app("ps", 10));
	jest.advanceTimersByTime(500);
	await flush();
	drag.move(null);
	drag.drop(null);
	expect(log).toEqual(["raise 10", "cancel"]);
	drag.enter(2, null);
	drag.drop(null);
	expect(log).toHaveLength(2);
});

test("a late check from an earlier drag is ignored", async () => {
	const { drag, state } = setup({ admin: "elevated" });
	drag.enter(1, app("admin", 1));
	drag.leave();
	drag.enter(2, app("ps", 2));
	await flush();
	expect(state.accept).toBe(true);
	expect(state.view.key).toBe("ps");
});

test("the label says what will happen", () => {
	const view = (change: Partial<FileDragView>) =>
		fileDragLabel({ ...NO_FILE_DRAG, key: "a", ...change }, "Photoshop");
	expect(view({ support: "open" })).toBe("Drop to open");
	expect(view({ support: "open", windows: 1 })).toBe("Drop to open, or hold to bring it forward");
	expect(view({ support: "hold", windows: 1 })).toBe("Hold to bring it forward");
	expect(view({ support: "hold", windows: 2 })).toBe("Hold to choose a window");
	expect(view({ support: "elevated", windows: 1 })).toContain("administrator");
	expect(view({ raised: true, windows: 1 })).toBe("Drop inside Photoshop");
	expect(view({ list: "a", windows: 2 })).toBe("");
	expect(fileDragLabel(NO_FILE_DRAG, "x")).toBe("");
});
