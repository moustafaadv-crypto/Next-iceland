// The real Notch with its effects running, on synthetic data: window.__notch
// stands in for Windows. Nothing here reaches the system or the network.
import React from "react";
import { createRoot } from "react-dom/client";
import { mockIPC, mockWindows } from "@tauri-apps/api/mocks";
import { emit } from "@tauri-apps/api/event";
import App from "../src/App";
import { startGlass } from "../src/glass";

const w = window as any;
const query = new URLSearchParams(location.search);
const settings: Record<string, string> = {
	"bloom-first-run": "done",
	"bloom-app-version": "0.0.0",
	...Object.fromEntries(query)
};
localStorage.clear();
for (const [key, value] of Object.entries(settings)) localStorage.setItem(key, value);
window.fetch = (async (url: string) =>
	String(url).includes("open-meteo") || String(url).includes("weather")
		? new Response(JSON.stringify({ current: { temperature_2m: 17, weather_code: 51, is_day: 1 } }))
		: Promise.reject(Error("Network disabled"))) as any;

const calls: [string, any][] = [];
const battery = {
	present: true,
	percent: 86,
	plugged_in: false,
	charging: false,
	seconds_left: 15000 as number | null,
	seconds_to_full: null as number | null,
	health_percent: null,
	power_mode: null
};
let layout = "EN";
const answers: Record<string, (args: any) => unknown> = {
	load_settings: () => settings,
	get_battery_details: () => ({ ...battery }),
	get_battery_saver_state: () => false,
	get_volume_state: () => ({ volume: 0.42, is_muted: false }),
	get_brightness: () => 60,
	get_wifi_status: () => ({ enabled: true, connected: true, ssid: "Studio" }),
	get_bluetooth_state: () => true,
	bluetooth_list_devices: () => [],
	get_update_state: () => ({ available: false }),
	keyboard_layouts: () =>
		["EN", "AR"].map((label) => ({ id: label, label, active: label === layout })),
	select_keyboard_layout: ({ id }) => void (layout = id),
	shelf_locate: ({ files }) =>
		files.map(({ path, key }: any) => ({
			state: /lost/.test(path) ? "missing" : "here",
			path,
			key,
			size: 2_400_000
		})),
	shelf_thumbnail: ({ path }) => ({
		thumb: /\.(png|jpg)$/.test(path)
			? "data:image/svg+xml," +
				encodeURIComponent(
					`<svg xmlns="http://www.w3.org/2000/svg" width="80" height="68"><rect width="80" height="68" fill="hsl(${(path.length * 47) % 360} 60% 45%)"/><circle cx="40" cy="34" r="16" fill="white"/></svg>`
				)
			: null,
		text: /\.txt$/.test(path) ? "Client call, Monday. Send three options by Thursday." : null,
		folder: false
	}),
	shelf_drag_icon: () => "data:image/png;base64,iVBORw0KGgo=",
	"plugin:app|version": () => "0.0.0",
	"plugin:window|is_visible": () => true,
	"plugin:webview|is_visible": () => true
};
// Windows neither draws nor takes clicks outside the region Bloom sends, so a
// part missing from it must be missing here too.
function clipLikeWindows(rects: { x: number; y: number; width: number; height: number }[]) {
	const path = rects.map((r) => `M${r.x} ${r.y}h${r.width}v${r.height}h${-r.width}z`).join("");
	document.getElementById("root")!.style.clipPath = path ? `path("${path}")` : "inset(50%)";
}
mockWindows("main");
mockIPC(
	async (cmd, args) => {
		if (cmd === "set_window_region") clipLikeWindows((args as any).rects);
		if (!/keyboard_layouts|update_notch_rect|set_window_region/.test(cmd)) calls.push([cmd, args]);
		return (w.__notch.answers[cmd] ?? answers[cmd])?.(args) ?? null;
	},
	{ shouldMockEvents: true }
);
w.__notch = {
	calls,
	battery,
	answers: {},
	emit,
	song: (extra = {}) =>
		emit("media-update", {
			title: "Weightless",
			artist: "Marconi Union",
			is_playing: true,
			has_media: true,
			artwork: [
				"data:image/svg+xml," +
					encodeURIComponent(
						'<svg xmlns="http://www.w3.org/2000/svg" width="64" height="64"><rect width="64" height="64" fill="teal"/><circle cx="32" cy="32" r="16" fill="white"/></svg>'
					)
			],
			position_ms: 73000,
			duration_ms: 480000,
			seek_enabled: true,
			position_updated_at: Date.now(),
			source: "Spotify.exe",
			source_name: "Spotify",
			source_count: 2,
			...extra
		})
};
createRoot(document.getElementById("root")!).render(<App />);
startGlass();
