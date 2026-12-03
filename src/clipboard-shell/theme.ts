import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { applyTheme } from "../theme";

// Same renderer/tokens as Launcher, with a theme-only IPC projection.
// No settings mirror, localStorage or clipboard contents in this window.
export function initClipboardTheme() {
	const values: Record<string, string> = {
		"bloom-theme-mode": "dark",
		"bloom-theme-color": "#007aff",
		"bloom-theme-opacity": "0.8",
		"bloom-theme-saturation": "0.5",
		"bloom-theme-brightness": "0.15"
	};
	const changed = new Set<string>();
	let alive = true;
	const apply = () => {
		if (!alive) return;
		void applyTheme(
			values["bloom-theme-mode"],
			values["bloom-theme-color"],
			Number(values["bloom-theme-opacity"]),
			Number(values["bloom-theme-saturation"]),
			Number(values["bloom-theme-brightness"])
		).catch(() => {});
	};
	const stops = ["settings-changed", "settings-external-changed"].map((name) =>
		listen<{ key: string; value: unknown }>(name, ({ payload }) => {
			if (!alive || !(payload.key in values)) return;
			changed.add(payload.key);
			// Deleted settings return to the same defaults as Launcher.
			const defaults: Record<string, string> = {
				"bloom-theme-mode": "dark",
				"bloom-theme-color": "#007aff",
				"bloom-theme-opacity": "0.8",
				"bloom-theme-saturation": "0.5",
				"bloom-theme-brightness": "0.15"
			};
			values[payload.key] = payload.value == null ? defaults[payload.key] : String(payload.value);
			apply();
		})
	);
	stops.push(listen("system-accent-changed", apply));
	for (const stop of stops) void stop.catch(() => {});
	apply();
	void invoke<Record<string, string>>("clipboard_theme")
		.then((theme) => {
			if (!alive) return;
			for (const key of Object.keys(values))
				if (!changed.has(key) && typeof theme[key] === "string") values[key] = theme[key];
			apply();
		})
		.catch(() => {});
	return () => {
		alive = false;
		for (const stop of stops) void stop.then((f) => f()).catch(() => {});
	};
}
