import { afterAll, beforeEach, expect, mock, test } from "bun:test";

type EventHandler = (event: { payload: any }) => void;

const listeners = new Map<string, Set<EventHandler>>();
const invokeCalls: Array<{ command: string; args: unknown }> = [];
const fetchRequests: string[] = [];
const stateValues: unknown[] = [];
const effectCleanups: Array<() => void> = [];
let stateCursor = 0;
let reloadCalls = 0;
let nextWeatherData: any = {
	current: { temperature_2m: 20, weather_code: 0, is_day: 1 }
};

mock.module("react", () => ({
	useState: (initial: unknown) => {
		const index = stateCursor++;
		if (!(index in stateValues)) {
			stateValues[index] = typeof initial === "function" ? (initial as () => unknown)() : initial;
		}
		return [
			stateValues[index],
			(next: unknown) => {
				stateValues[index] =
					typeof next === "function"
						? (next as (current: unknown) => unknown)(stateValues[index])
						: next;
			}
		];
	},
	useEffect: (effect: () => void | (() => void)) => {
		const cleanup = effect();
		if (cleanup) effectCleanups.push(cleanup);
	},
	useRef: (initial: unknown) => ({ current: initial }),
	useCallback: (callback: unknown) => callback
}));

mock.module("lucide-react", () => {
	const Icon = () => null;
	return {
		Sun: Icon,
		Moon: Icon,
		Cloud: Icon,
		CloudRain: Icon,
		CloudSnow: Icon,
		CloudLightning: Icon,
		CloudFog: Icon,
		CloudDrizzle: Icon,
		Thermometer: Icon
	};
});

mock.module("@tauri-apps/api/event", () => ({
	listen: async (name: string, handler: EventHandler) => {
		const handlers = listeners.get(name) ?? new Set<EventHandler>();
		handlers.add(handler);
		listeners.set(name, handlers);
		return () => {
			handlers.delete(handler);
			if (handlers.size === 0) listeners.delete(name);
		};
	}
}));

mock.module("@tauri-apps/api/core", () => ({
	invoke: async (command: string, args?: unknown) => {
		invokeCalls.push({ command, args });
		if (command === "load_settings") {
			return { "bloom-weather-lat": "30", "bloom-weather-lon": "31" };
		}
		return undefined;
	}
}));

const storage = new Map<string, string>();
const originals = {
	localStorage: globalThis.localStorage,
	window: globalThis.window,
	fetch: globalThis.fetch,
	setInterval: globalThis.setInterval,
	clearInterval: globalThis.clearInterval
};

Object.defineProperty(globalThis, "localStorage", {
	configurable: true,
	value: {
		getItem: (key: string) => storage.get(key) ?? null,
		setItem: (key: string, value: string) => storage.set(key, value),
		removeItem: (key: string) => storage.delete(key),
		key: (index: number) => [...storage.keys()][index] ?? null,
		get length() {
			return storage.size;
		}
	}
});
Object.defineProperty(globalThis, "window", {
	configurable: true,
	value: { location: { reload: () => reloadCalls++ } }
});
Object.defineProperty(globalThis, "fetch", {
	configurable: true,
	value: async (input: string | URL | Request) => {
		fetchRequests.push(String(input));
		return {
			ok: true,
			status: 200,
			json: async () => nextWeatherData
		};
	}
});
Object.defineProperty(globalThis, "setInterval", {
	configurable: true,
	value: () => 1
});
Object.defineProperty(globalThis, "clearInterval", {
	configurable: true,
	value: () => {}
});

const { settingHandler, settingState, useSettingsSync } =
	await import("../src/hooks/useSettingsSync");
const { fetchWeatherForCoords, parseWeatherTemperature, readWeatherSettingUpdate, useWeather } =
	await import("../src/hooks/useWeather");

const settle = async () => {
	for (let i = 0; i < 8; i++) await Promise.resolve();
};

const emit = (name: string, payload: unknown) => {
	for (const handler of listeners.get(name) ?? []) handler({ payload });
};

const resetHooks = () => {
	for (const cleanup of effectCleanups.splice(0).reverse()) cleanup();
	stateValues.length = 0;
	stateCursor = 0;
};

beforeEach(async () => {
	resetHooks();
	await settle();
	listeners.clear();
	storage.clear();
	invokeCalls.length = 0;
	fetchRequests.length = 0;
	reloadCalls = 0;
	nextWeatherData = {
		current: { temperature_2m: 20, weather_code: 0, is_day: 1 }
	};
});

afterAll(async () => {
	resetHooks();
	await settle();
	Object.defineProperty(globalThis, "localStorage", {
		configurable: true,
		value: originals.localStorage
	});
	Object.defineProperty(globalThis, "window", {
		configurable: true,
		value: originals.window
	});
	Object.defineProperty(globalThis, "fetch", {
		configurable: true,
		value: originals.fetch
	});
	Object.defineProperty(globalThis, "setInterval", {
		configurable: true,
		value: originals.setInterval
	});
	Object.defineProperty(globalThis, "clearInterval", {
		configurable: true,
		value: originals.clearInterval
	});
	mock.restore();
});

test("external deletions reset mounted subscribers without reload or save loops", () => {
	storage.set("bloom-dock-mode", "peek");
	storage.set("bloom-dock-preview-enabled", "false");
	let dockMode = "peek";
	let previewEnabled = false;

	useSettingsSync({
		"bloom-dock-mode": settingState((value: string) => (dockMode = value), "smart"),
		"bloom-dock-preview-enabled": settingState((value: boolean) => (previewEnabled = value), true)
	});

	expect(listeners.has("settings-changed")).toBe(true);
	expect(listeners.has("settings-external-changed")).toBe(true);
	emit("settings-external-changed", { key: "bloom-dock-mode", value: null });
	emit("settings-external-changed", {
		key: "bloom-dock-preview-enabled",
		value: null
	});

	expect(dockMode).toBe("smart");
	expect(previewEnabled).toBe(true);
	expect(localStorage.getItem("bloom-dock-mode")).toBeNull();
	expect(localStorage.getItem("bloom-dock-preview-enabled")).toBeNull();
	expect(reloadCalls).toBe(0);
	expect(invokeCalls).toEqual([]);
});

test("normal updates still convert values and listener cleanup detaches both channels", async () => {
	let enabled = true;
	let resetCount = 0;
	useSettingsSync({
		"bloom-test-enabled": settingHandler(
			(value) => (enabled = value),
			() => {
				enabled = true;
				resetCount++;
			}
		)
	});

	emit("settings-changed", { key: "bloom-test-enabled", value: "false" });
	expect(enabled).toBe(false);
	expect(localStorage.getItem("bloom-test-enabled")).toBe("false");

	resetHooks();
	await settle();
	expect(listeners.has("settings-changed")).toBe(false);
	expect(listeners.has("settings-external-changed")).toBe(false);
	emit("settings-external-changed", { key: "bloom-test-enabled", value: null });
	expect(enabled).toBe(false);
	expect(resetCount).toBe(0);
});

test("weather hook handles both settings channels and refetches once for each unit change", async () => {
	storage.set("bloom-temp-unit", "fahrenheit");
	storage.set("bloom-weather-city", "Alexandria");
	useWeather(true, false);
	await settle();
	expect(fetchRequests).toHaveLength(1);
	// The unit comes from useUnits; a saved one alone changes nothing here.
	expect(stateValues[4]).toBe("celsius");
	expect(fetchRequests[0]).not.toContain("temperature_unit=fahrenheit");
	emit("settings-changed", { key: "bloom-temp-unit", value: "fahrenheit" });
	await settle();
	expect(fetchRequests).toHaveLength(1);

	emit("settings-external-changed", { key: "bloom-weather-city", value: "Cairo" });
	expect(stateValues[3]).toBe("Cairo");
	emit("settings-external-changed", { key: "bloom-weather-city", value: null });
	expect(stateValues[3]).toBe("");

	// Rendered again with the other unit: one more fetch for the unit, on top of
	// the mount fetch this test's React runs at every render.
	fetchRequests.length = 0;
	stateCursor = 0;
	useWeather(true, true);
	await settle();
	expect(stateValues[4]).toBe("fahrenheit");
	expect(fetchRequests).toHaveLength(2);
	expect(fetchRequests.every((url) => url.includes("temperature_unit=fahrenheit"))).toBe(true);
	expect(reloadCalls).toBe(0);

	resetHooks();
	await settle();
	expect(listeners.has("settings-changed")).toBe(false);
	expect(listeners.has("settings-external-changed")).toBe(false);
	expect(listeners.has("weather-refresh")).toBe(false);
});

test("weather event contract ignores legacy unprefixed keys", () => {
	expect(readWeatherSettingUpdate("bloom-temp-unit", "fahrenheit")).toEqual({
		kind: "temp-unit",
		value: "fahrenheit"
	});
	expect(readWeatherSettingUpdate("bloom-weather-city", null)).toEqual({
		kind: "city-name",
		value: ""
	});
	expect(readWeatherSettingUpdate("temp-unit", true)).toBeNull();
	expect(readWeatherSettingUpdate("weather-city", "Cairo")).toBeNull();
});

test("weather fetch accepts zero, positive, and negative numeric temperatures", async () => {
	for (const [input, expected] of [
		[0, 0],
		[21.6, 22],
		[-4.6, -5]
	] as const) {
		nextWeatherData = {
			current: { temperature_2m: input, weather_code: 0, is_day: 1 }
		};
		const weather = await fetchWeatherForCoords(30, 31, "celsius");
		expect(weather.temperature).toBe(expected);
	}
});

test("weather fetch rejects unavailable and invalid temperatures", async () => {
	for (const value of [null, undefined, "0", Number.NaN, Infinity, -Infinity]) {
		nextWeatherData = {
			current: { temperature_2m: value, weather_code: 0, is_day: 1 }
		};
		await expect(fetchWeatherForCoords(30, 31, "celsius")).rejects.toThrow(
			"Invalid weather API response shape"
		);
		expect(parseWeatherTemperature(value)).toBeNull();
	}
});
