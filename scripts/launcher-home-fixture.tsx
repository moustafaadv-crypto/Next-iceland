// Production Launcher entry, isolated in memory. Never reads a host catalog, files or Clipboard.
import { mockIPC } from "@tauri-apps/api/mocks";
import { UsageFixture } from "./usage-fixture-data";
import type { PinEntry } from "../src/launcher-shell/pins";
const q = new URLSearchParams(location.search),
	theme = q.get("theme") || "dark",
	mode = q.get("mode") || (window.__BLOOM_COMMAND_SHELL__ ? "usage" : "home");
const names = [
	"Figma",
	"Visual Studio Code",
	"Blender",
	"Microsoft Edge",
	"Notepad",
	"Terminal",
	"Calculator",
	"Photoshop",
	"File Explorer",
	"Premiere Pro",
	"ChatGPT",
	"Google Chrome",
	"Affinity Designer",
	"Obsidian",
	"VLC"
];
const apps = names.map((name, n) => ({
	id: "app-" + (n + 1).toString(16).padStart(16, "0"),
	name
}));
const pin = (n: number): PinEntry => ({
	id: "pin-" + (n + 1).toString(16).padStart(32, "0"),
	name: apps[n].name,
	catalog_id: apps[n].id
});
let entries: PinEntry[] =
	mode === "first-use"
		? []
		: apps.slice(0, mode === "many" ? 15 : mode === "usage" ? 3 : 6).map((_, n) => pin(n));
if (mode === "missing")
	entries.push({ id: "pin-" + "f".repeat(32), name: "Previously installed app", catalog_id: null });
const usage = new UsageFixture(apps, mode === "usage", () => entries);
const values = new Map<string, string>([
	["bloom-theme-mode", theme],
	["bloom-theme-color", "#007aff"],
	["bloom-first-run", "done"],
	["bloom-launcher-shortcut", "Ctrl+Shift+K"]
]);
const storage = {
	getItem: (k: string) => values.get(k) ?? null,
	setItem: (k: string, v: string) => values.set(k, String(v)),
	removeItem: (k: string) => values.delete(k),
	clear: () => values.clear(),
	key: (i: number) => [...values.keys()][i] ?? null,
	get length() {
		return values.size;
	}
};
Object.defineProperty(window, "localStorage", { value: storage });
Object.defineProperty(window, "sessionStorage", { value: storage });
Object.defineProperty(window, "__BLOOM_LAUNCHER_GENERATION__", { value: 7 });
const calls: { cmd: string; args: unknown }[] = [];
let revision = 1,
	rows = 0,
	closed = false,
	failWrite = false;
const icons = new Map<string, string>();
for (const [n, a] of apps.entries()) {
	const canvas = document.createElement("canvas");
	canvas.width = 40;
	canvas.height = 40;
	const c = canvas.getContext("2d")!;
	c.fillStyle = ["#6a5fc3", "#1878b9", "#be6f2b", "#277c9e", "#56848c", "#303745"][n % 6];
	c.beginPath();
	c.roundRect(2, 2, 36, 36, 8);
	c.fill();
	c.fillStyle = "#fff";
	c.font = "600 19px Segoe UI";
	c.textAlign = "center";
	c.textBaseline = "middle";
	c.fillText(a.name === "Visual Studio Code" ? "<>" : a.name[0], 20, 21);
	icons.set(a.id, canvas.toDataURL());
}
const snapshot = () =>
	structuredClone({ revision, entries, shortcut: values.get("bloom-launcher-shortcut") });
Object.defineProperty(window, "__launcherFixture", {
	value: {
		calls,
		usage,
		get rows() {
			return rows;
		},
		get entries() {
			return structuredClone(entries);
		},
		get closed() {
			return closed;
		},
		set failWrite(v: boolean) {
			failWrite = v;
		},
		get savedShortcut() {
			return values.get("bloom-launcher-shortcut");
		}
	}
});
mockIPC(
	async (cmd, args: unknown) => {
		const a = args as Record<string, any>;
		calls.push({ cmd, args: structuredClone(args) });
		if (cmd.startsWith("launcher_usage_")) return usage.command(cmd, a);
		if (cmd === "frost_material") {
			if (Object.keys(a ?? {}).length) throw Error("Unexpected Frost arguments");
			return false;
		}
		if (cmd === "native_blur") return new URLSearchParams(location.search).get("blur") === "1";
		if (cmd === "load_settings") return Object.fromEntries(values);
		if (cmd === "get_system_accent_color") return "#007aff";
		if (cmd === "launcher_shell_rows") {
			if (!Number.isInteger(a.rows) || a.rows < 0 || a.rows > 7)
				throw Error("Unsafe layout request");
			rows = a.rows;
			return;
		}
		if (cmd === "launcher_shell_ready" || cmd === "launcher_shell_input_ready") return;
		if (cmd === "launcher_shell_dismiss") {
			closed = true;
			return;
		}
		if (cmd === "launcher_catalog_snapshot")
			return {
				revision: 1,
				entries: apps,
				initialized: true,
				loading: false,
				stale: false,
				error: null,
				retrieval_us: 0,
				payload_bytes: 1000
			};
		if (cmd === "launcher_catalog_icons") {
			if (a.ids.length > 7) throw Error("Oversized icon request");
			return Object.fromEntries(a.ids.map((id: string) => [id, icons.get(id)]));
		}
		if (cmd === "launcher_pins_snapshot") return snapshot();
		if (cmd === "launcher_pins_mutate") {
			if (failWrite) throw "Synthetic disk failure. Existing pins were preserved.";
			if (a.request.expectedRevision !== revision) throw "Pins changed concurrently.";
			const action = a.request.action;
			if (action.op === "unpin") entries = entries.filter((p) => p.id !== action.key);
			if (action.op === "pin") {
				const app = apps.find((p) => p.id === action.id);
				if (!app) throw "Unavailable";
				if (!entries.some((p) => p.catalog_id === app.id))
					entries.push({
						id: "pin-" + (100 + revision).toString(16).padStart(32, "0"),
						name: app.name,
						catalog_id: app.id
					});
			}
			if (action.op === "reorder") {
				if (new Set(action.order).size !== entries.length) throw "Invalid reorder";
				entries = action.order.map((id: string) => entries.find((p) => p.id === id)!);
			}
			revision++;
			return snapshot();
		}
		if (cmd === "launcher_launch_selected")
			return { status: "accepted", request_id: a.request.requestId, os_request_us: 0 };
		if (cmd === "launcher_open_clipboard") return;
		if ((window as any).__commandFixtureIPC) return (window as any).__commandFixtureIPC(cmd, a);
		throw Error("Unexpected isolated command: " + cmd);
	},
	{ shouldMockEvents: true }
);
void import("../src/launcher-shell/main");
