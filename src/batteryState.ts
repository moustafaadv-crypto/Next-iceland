import type { BatteryDetails } from "./batteryTooltip";

export interface BatteryState {
	present: boolean | null;
	level: number | null;
	charging: boolean | null;
	details: BatteryDetails | null;
	source: "native" | "browser" | "unavailable";
}

export interface BrowserBattery {
	level: number;
	charging: boolean;
	addEventListener(type: string, listener: () => void): void;
	removeEventListener(type: string, listener: () => void): void;
}

const unavailable = (): BatteryState => ({
	present: null,
	level: null,
	charging: null,
	details: null,
	source: "unavailable"
});

/** One owner for the existing native refresh and the optional Battery API listener.
 * Windows is authoritative, including confirmed absence and missing percentages.
 * Browser defaults cannot prove a battery exists: fallback is allowed only after
 * Windows confirmed presence and a later native read failed. It supplies only
 * level/charging, never stale native estimates. No polling is created here.
 */
export function observeBattery(
	readNative: () => Promise<BatteryDetails>,
	readBrowser: () => Promise<BrowserBattery>,
	publish: (state: BatteryState) => void
) {
	let stopped = false;
	let nativeHealthy = false;
	let confirmedPresent = false;
	let refreshing: Promise<void> | null = null;
	let browser: BrowserBattery | null = null;
	let browserPending: Promise<void> | null = null;
	let listening = false;
	const eligible = () => !stopped && !nativeHealthy && confirmedPresent;
	const updateBrowser = () => {
		if (!eligible() || !browser) return;
		if (
			!Number.isFinite(browser.level) ||
			browser.level < 0 ||
			browser.level > 1 ||
			typeof browser.charging !== "boolean"
		) {
			publish(unavailable());
			return;
		}
		publish({
			present: true,
			level: Math.round(browser.level * 100),
			charging: browser.charging,
			details: null,
			source: "browser"
		});
	};
	const detach = () => {
		if (!listening || !browser) return;
		browser.removeEventListener("levelchange", updateBrowser);
		browser.removeEventListener("chargingchange", updateBrowser);
		listening = false;
	};
	const attach = () => {
		if (!eligible() || !browser) return;
		if (!listening) {
			listening = true;
			try {
				browser.addEventListener("levelchange", updateBrowser);
				browser.addEventListener("chargingchange", updateBrowser);
			} catch {
				detach();
				return;
			}
		}
		updateBrowser();
	};
	const fallback = () => {
		if (!eligible()) return;
		if (browser) {
			attach();
			return;
		}
		if (browserPending) return;
		browserPending = Promise.resolve()
			.then(() => {
				if (stopped) throw Error("Battery observer stopped");
				return readBrowser();
			})
			.then((value) => {
				if (stopped) return;
				browser = value;
				attach(); // A late resolution cannot override recovered native state.
			})
			.catch(() => {
				if (eligible()) publish(unavailable());
			})
			.finally(() => {
				browserPending = null;
			});
	};
	const refresh = (): Promise<void> => {
		if (stopped) return Promise.resolve();
		if (refreshing) return refreshing;
		refreshing = Promise.resolve()
			.then(() => {
				if (stopped) throw Error("Battery observer stopped");
				return readNative();
			})
			.then((details) => {
				if (stopped) return;
				if (
					typeof details.present !== "boolean" ||
					typeof details.charging !== "boolean" ||
					(details.percent !== null &&
						(!Number.isFinite(details.percent) || details.percent < 0 || details.percent > 100))
				)
					throw Error("Unavailable battery data");
				nativeHealthy = true;
				confirmedPresent = details.present;
				detach();
				publish({
					present: details.present,
					level: details.present ? details.percent : null,
					charging: details.present ? details.charging : null,
					details,
					source: "native"
				});
			})
			.catch(() => {
				if (stopped) return;
				nativeHealthy = false;
				publish(unavailable());
				fallback();
			})
			.finally(() => {
				refreshing = null;
			});
		return refreshing;
	};
	void refresh();
	return {
		refresh,
		stop: () => {
			stopped = true;
			detach();
		}
	};
}
