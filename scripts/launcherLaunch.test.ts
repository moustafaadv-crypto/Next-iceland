import { expect, test } from "bun:test";
import { LaunchController } from "../src/launcher-shell/launch";
import type { LaunchRequest, LaunchState } from "../src/launcher-shell/launch";
import type { CatalogApp } from "../src/launcher-shell/catalog";
import { CatalogController } from "../src/launcher-shell/catalog";
const app = { id: "app-0000000000000001", name: "Adobe Photoshop" };
function deferred() {
	let resolve!: (value: unknown) => void;
	let reject!: (error: unknown) => void;
	const promise = new Promise<unknown>((yes, no) => {
		resolve = yes;
		reject = no;
	});
	return { promise, resolve, reject };
}
const settle = async () => {
	for (let i = 0; i < 8; i++) await Promise.resolve();
};
function setup() {
	let time = 1000;
	let selected: CatalogApp | null = app;
	const requests: LaunchRequest[] = [];
	const states: LaunchState[] = [];
	let read: (request: LaunchRequest) => Promise<unknown> = async (request) => ({
		status: "accepted",
		request_id: request.requestId,
		os_request_us: 123
	});
	const controller = new LaunchController(
		7,
		() => selected,
		(request) => {
			requests.push(request);
			return read(request);
		},
		(state) => states.push(state),
		() => time
	);
	return {
		controller,
		requests,
		states,
		advance: (ms = 500) => {
			time += ms;
		},
		select: (value: CatalogApp | null) => {
			selected = value;
		},
		read: (fn: typeof read) => {
			read = fn;
		}
	};
}
test("launch submits only catalog id/session/token and accepts a checked OS acknowledgement", async () => {
	const t = setup();
	await t.controller.submit();
	expect(t.requests).toEqual([{ generation: 7, requestId: 1, id: app.id }]);
	expect(t.controller.state.phase).toBe("accepted");
	expect(t.controller.state.message).toContain("Windows accepted the launch request");
	expect(t.controller.state.metrics.osRequestUs).toBe(123);
	expect(t.states[0].phase).toBe("pending");
	t.controller.dispose();
});
test("rapid Enter repeat and double clicks generate one IPC request", async () => {
	const t = setup();
	const pending = deferred();
	t.read(() => pending.promise);
	t.controller.key({ key: "Enter", isComposing: false, repeat: false });
	for (let i = 0; i < 20; i++) {
		t.controller.key({ key: "Enter", isComposing: false, repeat: i % 2 === 0 });
		t.controller.click((i % 2) + 1);
	}
	expect(t.requests).toHaveLength(1);
	pending.resolve({ status: "accepted", request_id: 1 });
	await settle();
	t.advance();
	await t.controller.submit();
	expect(t.requests).toHaveLength(1);
	t.controller.dispose();
});
test("composition, IME 229 and composition-ending Enter cannot execute", async () => {
	const t = setup();
	expect(t.controller.key({ key: "Enter", isComposing: true, repeat: false })).toBe(false);
	expect(t.controller.key({ key: "Enter", isComposing: false, repeat: false, keyCode: 229 })).toBe(
		false
	);
	t.controller.composition(true);
	t.controller.key({ key: "Enter", isComposing: false, repeat: false });
	t.controller.click();
	t.controller.composition(false);
	t.controller.key({ key: "Enter", isComposing: false, repeat: false });
	expect(t.requests).toEqual([]);
	t.advance(101);
	t.controller.key({ key: "Enter", isComposing: false, repeat: false });
	await settle();
	expect(t.requests).toHaveLength(1);
	t.controller.dispose();
});
test("empty selection and malformed identity never invoke native code", async () => {
	const t = setup();
	t.select(null);
	t.controller.key({ key: "Enter", isComposing: false, repeat: false });
	await t.controller.submit();
	t.select({ id: "powershell -command run", name: "Fake" });
	await t.controller.submit();
	expect(t.requests).toEqual([]);
	t.controller.dispose();
});
test("checked failure preserves caller selection/context and allows a deliberate retry", async () => {
	const t = setup();
	t.read(async () => {
		throw { code: "access_denied", message: "do not show a path", os_code: 5 };
	});
	await t.controller.submit();
	expect(t.controller.state.phase).toBe("error");
	expect(t.controller.state.retry).toBe(true);
	expect(t.controller.state.message).toContain("Windows denied access");
	expect(t.controller.state.message).not.toContain("path");
	t.read(async (request) => ({ status: "accepted", request_id: request.requestId }));
	t.controller.retry();
	await settle();
	expect(t.requests[1]).toEqual({ generation: 7, requestId: 2, id: app.id });
	expect(t.controller.state.phase).toBe("accepted");
	t.controller.dispose();
});
test("rapid Enter after an immediate failure is suppressed without background timers", async () => {
	const t = setup();
	t.read(async () => {
		throw { code: "os_request_failed" };
	});
	await t.controller.submit();
	for (let i = 0; i < 10; i++) {
		t.controller.key({ key: "Enter", isComposing: false, repeat: false });
		await settle();
	}
	expect(t.requests).toHaveLength(1);
	t.controller.retry();
	await settle();
	expect(t.requests).toHaveLength(2);
	t.controller.retry();
	t.controller.retry(2);
	await settle();
	expect(t.requests).toHaveLength(2);
	t.advance(400);
	await t.controller.submit();
	expect(t.requests).toHaveLength(3);
	t.controller.dispose();
});
test("unconfirmed transport outcomes never enable automatic same-session retry", async () => {
	for (const error of [
		new Error("connection lost"),
		"IPC disconnected",
		{ code: "duplicate_request" },
		{ code: "busy" },
		{ code: "session_closed" },
		{ code: "unauthorized" },
		{ code: "outcome_unknown" }
	]) {
		const t = setup();
		t.read(async () => {
			throw error;
		});
		await t.controller.submit();
		expect(t.controller.state.phase).toBe("uncertain");
		expect(t.controller.state.retry).toBe(false);
		t.advance();
		await t.controller.submit();
		expect(t.requests).toHaveLength(1);
		t.controller.dispose();
	}
});
test("malformed or mismatched acknowledgements stay unconfirmed", async () => {
	for (const value of [
		null,
		{ status: "opened", request_id: 1 },
		{ status: "accepted", request_id: 99 }
	]) {
		const t = setup();
		t.read(async () => value);
		await t.controller.submit();
		expect(t.controller.state.phase).toBe("uncertain");
		t.controller.dispose();
	}
});
test("close during pending request ignores late success and late failure", async () => {
	for (const success of [false, true]) {
		const t = setup();
		const pending = deferred();
		t.read(() => pending.promise);
		const running = t.controller.submit();
		t.controller.close();
		const count = t.states.length;
		if (success) pending.resolve({ status: "accepted", request_id: 1 });
		else pending.reject({ code: "access_denied" });
		await running;
		expect(t.states).toHaveLength(count);
		expect(t.controller.state.phase).toBe("closing");
		t.advance();
		await t.controller.submit();
		expect(t.requests).toHaveLength(1);
	}
});
test("an old request completion cannot mutate a new Launcher session", async () => {
	const old = setup();
	const pending = deferred();
	old.read(() => pending.promise);
	const run = old.controller.submit();
	old.controller.dispose();
	const next = setup();
	pending.resolve({ status: "accepted", request_id: 1 });
	await run;
	expect(next.controller.state.phase).toBe("idle");
	expect(next.requests).toEqual([]);
	next.controller.dispose();
});
test("duplicate names remain distinct and retry errors clear only on an editable session", async () => {
	const t = setup();
	t.select({ id: "app-0000000000000002", name: app.name });
	t.read(async () => {
		throw { code: "unavailable" };
	});
	await t.controller.submit();
	expect(t.requests[0].id).toBe("app-0000000000000002");
	t.controller.clearError();
	expect(t.controller.state.phase).toBe("idle");
	expect(t.controller.state.message).toBe("");
	t.controller.dispose();
});
test("retry cannot silently switch to a different catalog result after removal", async () => {
	const t = setup();
	t.read(async () => {
		throw { code: "unavailable" };
	});
	await t.controller.submit();
	expect(t.controller.canRetry).toBe(true);
	t.select({ id: "app-0000000000000002", name: app.name });
	t.advance();
	t.controller.retry();
	await settle();
	expect(t.requests).toHaveLength(1);
	expect(t.controller.canRetry).toBe(false);
	t.controller.dispose();
});
test("a failed launch leaves the actual M3 query and selected catalog identity intact", async () => {
	const catalog = new CatalogController(
		{
			snapshot: async () => ({
				revision: 1,
				initialized: true,
				loading: false,
				stale: false,
				error: null,
				entries: [app, { id: "app-0000000000000002", name: "Figma" }],
				retrieval_us: 0,
				payload_bytes: 0
			}),
			icons: async () => ({}),
			listen: async () => () => {}
		},
		() => {}
	);
	await catalog.start();
	catalog.setQuery("فوتوشوب");
	const selected = catalog.state.selectedId;
	const launcher = new LaunchController(
		8,
		() => catalog.state.results.find((row) => row.id === catalog.state.selectedId) ?? null,
		async () => {
			throw { code: "os_request_failed" };
		},
		() => {}
	);
	await launcher.submit();
	expect(launcher.state.phase).toBe("error");
	expect(catalog.state.query).toBe("فوتوشوب");
	expect(catalog.state.selectedId).toBe(selected);
	launcher.dispose();
	catalog.dispose();
});
