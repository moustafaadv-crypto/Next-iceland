import { describe, expect, test } from "bun:test";
import { observeBattery, type BatteryState, type BrowserBattery } from "../src/batteryState";
import type { BatteryDetails } from "../src/batteryTooltip";

const details = (patch: Partial<BatteryDetails> = {}): BatteryDetails => ({
	present: true,
	percent: 72,
	charging: false,
	plugged_in: false,
	seconds_left: null,
	seconds_to_full: null,
	health_percent: null,
	power_mode: null,
	...patch
});
const deferred = <T>() => {
	let resolve!: (value: T) => void;
	const promise = new Promise<T>((r) => {
		resolve = r;
	});
	return { promise, resolve };
};
const flush = async () => {
	for (let i = 0; i < 12; i++) await Promise.resolve();
};
class Battery implements BrowserBattery {
	level = 0.45;
	charging = false;
	adds = 0;
	removes = 0;
	listeners = new Map<string, Set<() => void>>();
	addEventListener(type: string, fn: () => void) {
		this.adds++;
		const set = this.listeners.get(type) ?? new Set();
		set.add(fn);
		this.listeners.set(type, set);
	}
	removeEventListener(type: string, fn: () => void) {
		this.removes++;
		this.listeners.get(type)?.delete(fn);
	}
	change(level = this.level, charging = this.charging) {
		this.level = level;
		this.charging = charging;
		for (const set of this.listeners.values()) for (const fn of set) fn();
	}
}
function setup() {
	let native = details();
	let fail = false;
	let browserCalls = 0;
	const browser = new Battery();
	const states: BatteryState[] = [];
	const owner = observeBattery(
		async () => {
			if (fail) throw Error("Synthetic unavailable");
			return native;
		},
		async () => {
			browserCalls++;
			return browser;
		},
		(state) => states.push(state)
	);
	return {
		owner,
		browser,
		states,
		last: () => states.at(-1)!,
		native: (value: BatteryDetails) => {
			native = value;
			fail = false;
		},
		fail: () => {
			fail = true;
		},
		browserCalls: () => browserCalls
	};
}

describe("battery state ownership (synthetic adapters only)", () => {
	test("native is authoritative and browser is not consulted while healthy", async () => {
		const s = setup();
		await flush();
		expect(s.last()).toMatchObject({ source: "native", present: true, level: 72, charging: false });
		expect(s.browserCalls()).toBe(0);
		s.owner.stop();
	});
	test("native absence cannot be overwritten by default full/charging browser data", async () => {
		const s = setup();
		await flush();
		s.native(details({ present: false, percent: null }));
		await s.owner.refresh();
		s.browser.change(1, true);
		expect(s.last()).toMatchObject({
			present: false,
			level: null,
			charging: null,
			source: "native"
		});
		expect(s.browserCalls()).toBe(0);
		s.owner.stop();
	});
	test("initial native failure stays unavailable and does not infer presence from Browser defaults", async () => {
		const states: BatteryState[] = [];
		let calls = 0;
		const owner = observeBattery(
			async () => {
				throw Error("Synthetic unavailable");
			},
			async () => {
				calls++;
				return new Battery();
			},
			(state) => states.push(state)
		);
		await flush();
		expect(states.at(-1)).toMatchObject({ present: null, level: null, source: "unavailable" });
		expect(calls).toBe(0);
		owner.stop();
	});
	test("present with an unknown native percentage is not a fabricated full battery", async () => {
		const s = setup();
		await flush();
		s.native(details({ percent: null }));
		await s.owner.refresh();
		expect(s.last()).toMatchObject({ present: true, level: null, source: "native" });
		expect(s.browserCalls()).toBe(0);
		s.owner.stop();
	});
	test("charging, discharging and plugged-in not-charging transitions preserve native details", async () => {
		const s = setup();
		await flush();
		for (const [charging, plugged_in] of [
			[true, true],
			[false, true],
			[false, false]
		]) {
			s.native(details({ charging, plugged_in }));
			await s.owner.refresh();
			expect(s.last().charging).toBe(charging);
			expect(s.last().details?.plugged_in).toBe(plugged_in);
		}
		s.owner.stop();
	});
	test("fallback requires previously confirmed native presence and has no stale native estimates", async () => {
		const s = setup();
		await flush();
		s.fail();
		await s.owner.refresh();
		await flush();
		expect(s.last()).toMatchObject({
			source: "browser",
			level: 45,
			charging: false,
			details: null
		});
		s.browser.change(0.3, true);
		expect(s.last()).toMatchObject({ level: 30, charging: true });
		await s.owner.refresh();
		await flush();
		expect(s.browser.adds).toBe(2);
		expect(s.browserCalls()).toBe(1);
		s.owner.stop();
		expect(s.browser.removes).toBe(2);
		const count = s.states.length;
		s.browser.change(0.9);
		await s.owner.refresh();
		expect(s.states.length).toBe(count);
	});
	test("native recovery detaches fallback and browser events cannot overwrite it", async () => {
		const s = setup();
		await flush();
		s.fail();
		await s.owner.refresh();
		await flush();
		s.native(details({ percent: 81, charging: true }));
		await s.owner.refresh();
		s.browser.change(0.1, false);
		expect(s.last()).toMatchObject({ source: "native", level: 81, charging: true });
		expect(s.browser.removes).toBe(2);
		s.owner.stop();
		expect(s.browser.removes).toBe(2);
	});
	test("confirmed absence clears fallback eligibility even after a later native failure", async () => {
		const s = setup();
		await flush();
		s.fail();
		await s.owner.refresh();
		await flush();
		s.native(details({ present: false, percent: null }));
		await s.owner.refresh();
		s.fail();
		await s.owner.refresh();
		s.browser.change(0.8, true);
		expect(s.last().source).toBe("unavailable");
		expect(s.last().level).toBeNull();
		s.owner.stop();
	});
	test("unmount before native resolution cannot publish or start browser listeners", async () => {
		const pending = deferred<BatteryDetails>();
		const states: BatteryState[] = [];
		let calls = 0;
		const owner = observeBattery(
			() => pending.promise,
			async () => {
				calls++;
				return new Battery();
			},
			(s) => states.push(s)
		);
		owner.stop();
		pending.resolve(details());
		await flush();
		expect(states).toEqual([]);
		expect(calls).toBe(0);
	});
	test("unmount before browser resolution never attaches late listeners", async () => {
		const pending = deferred<BrowserBattery>();
		const browser = new Battery();
		const states: BatteryState[] = [];
		let fail = false;
		const owner = observeBattery(
			async () => {
				if (fail) throw Error();
				return details();
			},
			() => pending.promise,
			(s) => states.push(s)
		);
		await flush();
		fail = true;
		await owner.refresh();
		owner.stop();
		const count = states.length;
		pending.resolve(browser);
		await flush();
		expect(browser.adds).toBe(0);
		expect(states.length).toBe(count);
	});
	test("late browser resolution after native recovery cannot replace a newer measurement", async () => {
		const pending = deferred<BrowserBattery>();
		const browser = new Battery();
		const states: BatteryState[] = [];
		let fail = false;
		const owner = observeBattery(
			async () => {
				if (fail) throw Error();
				return details({ percent: 63 });
			},
			() => pending.promise,
			(s) => states.push(s)
		);
		await flush();
		fail = true;
		await owner.refresh();
		fail = false;
		await owner.refresh();
		pending.resolve(browser);
		await flush();
		expect(states.at(-1)).toMatchObject({ source: "native", level: 63 });
		expect(browser.adds).toBe(0);
		owner.stop();
	});
	test("overlapping refreshes share one native read; stopped owners reject old session updates", async () => {
		const pending = deferred<BatteryDetails>();
		let calls = 0;
		const states: BatteryState[] = [];
		const owner = observeBattery(
			() => {
				calls++;
				return pending.promise;
			},
			async () => new Battery(),
			(s) => states.push(s)
		);
		void owner.refresh();
		void owner.refresh();
		await flush();
		expect(calls).toBe(1);
		owner.stop();
		pending.resolve(details());
		await flush();
		expect(states).toEqual([]);
	});
	test("invalid browser measurements stay unavailable", async () => {
		const s = setup();
		await flush();
		s.browser.level = NaN;
		s.fail();
		await s.owner.refresh();
		await flush();
		expect(s.last()).toMatchObject({ level: null, source: "unavailable" });
		s.owner.stop();
	});
});
