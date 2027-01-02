// The real Settings window over synthetic data: no host settings, files, windows,
// clipboard, startup entries or network.
import { mockIPC, mockWindows } from "@tauri-apps/api/mocks";
import { emit } from "@tauri-apps/api/event";
const q = new URLSearchParams(location.search);
const values: Record<string, string> = {
	"bloom-theme-mode": q.get("theme") || "dark",
	"bloom-theme-color": q.get("color") || "#0E5A6B",
	...(q.get("theme") === "custom"
		? { "bloom-theme-saturation": "0.77", "bloom-theme-brightness": "0.24" }
		: {}),
	"bloom-app-version": "3.10.1-next.2",
	"bloom-first-run": "done",
	"bloom-unknown-future-key": "preserve-me",
	...(JSON.parse(q.get("values") || "{}") as Record<string, string>)
};
const memory = new Map(Object.entries(values)),
	session = new Map<string, string>();
const storage = (m: Map<string, string>) => ({
	getItem: (k: string) => m.get(k) ?? null,
	setItem: (k: string, v: string) => m.set(k, String(v)),
	removeItem: (k: string) => m.delete(k),
	clear: () => m.clear(),
	key: (i: number) => [...m.keys()][i] || null,
	get length() {
		return m.size;
	}
});
Object.defineProperty(window, "localStorage", { value: storage(memory) });
Object.defineProperty(window, "sessionStorage", { value: storage(session) });
const profile = q.get("profile") || "defaults";
const saves: [string, string | null][] = [];
const commands: string[] = [],
	blocked: string[] = [],
	errors: string[] = [];
const clipboard = {
	enabled: false,
	rememberMonitoring: false,
	imageCapture: true,
	revision: 1,
	count: 0,
	canUndo: false,
	undoId: null,
	undoRemainingMs: 0,
	error: null
};
const hotkey = {
	config: { enabled: false, shortcut: "Ctrl+Shift+Space" },
	active_shortcut: null,
	registered: false,
	cleanup_pending: 0,
	activations: 0,
	error: null,
	running: true,
	pending: false,
	revision: 1
};
if (profile === "pending") hotkey.pending = true;
if (profile === "hotkey-registered") {
	hotkey.registered = true;
	hotkey.config.enabled = true;
	(hotkey as { active_shortcut: string | null }).active_shortcut = hotkey.config.shortcut;
}
if (profile === "hotkey-conflict") {
	hotkey.config.enabled = true;
	(hotkey as { error: string | null }).error =
		"This shortcut is unavailable. Choose another combination.";
}
let clipboardFaultActive = true;
const target = q.has("target") ? [q.get("target")!] : [];
const paste = { on: false },
	autostart = { on: q.get("autostart") !== "0" },
	clipboardKey = { enabled: false, shortcut: "Ctrl+Shift+V", active: false, error: null };
const usage = {
	revision: 1,
	recording: false,
	suggestions: false,
	history_count: 3,
	excluded: [] as { key: string; name: string }[],
	catalog: [{ id: "app-" + "b".repeat(16), name: "Sample bank" }],
	catalog_loading: false
};
mockIPC(
	async (cmd, args: any) => {
		commands.push(cmd);
		if (cmd === "load_settings") {
			if (q.get("fault") === "load") throw Error("Synthetic settings load failure");
			return Object.fromEntries(memory);
		}
		if (cmd === "save_setting") {
			if (q.get("fault") === "save") throw Error("Synthetic save failure");
			if (args.value === null) memory.delete(args.key);
			else memory.set(args.key, String(args.value));
			saves.push([args.key, args.value]);
			void emit("settings-changed", { key: args.key, value: args.value });
			return;
		}
		if (cmd === "clipboard_status") {
			if (q.get("fault") === "clipboard" && clipboardFaultActive)
				throw Error("Synthetic Clipboard failure");
			if (profile === "loading") return new Promise(() => {});
			return structuredClone(clipboard);
		}
		if (cmd === "clipboard_configure") {
			if (profile === "clipboard-pending") return new Promise(() => {});
			Object.assign(clipboard, {
				enabled: args.enabled,
				count: args.enabled ? clipboard.count : 0,
				rememberMonitoring: args.remember,
				revision: clipboard.revision + 1
			});
			return structuredClone(clipboard);
		}
		if (cmd === "hotkey_status") {
			if (profile === "hotkey-loading") return new Promise(() => {});
			return structuredClone(hotkey);
		}
		if (cmd === "hotkey_configure") {
			Object.assign(hotkey, {
				config: args.config,
				registered: args.config.enabled,
				active_shortcut: args.config.enabled ? args.config.shortcut : null,
				revision: hotkey.revision + 1
			});
			return structuredClone(hotkey);
		}
		if (cmd === "clipboard_images_configure") {
			clipboard.imageCapture = args.enabled;
			clipboard.revision += 1;
			return structuredClone(clipboard);
		}
		if (cmd === "clipboard_paste_status") return paste.on;
		if (cmd === "clipboard_paste_configure") return (paste.on = args.enabled);
		if (cmd === "clipboard_hotkey_status") return structuredClone(clipboardKey);
		if (cmd === "clipboard_hotkey_configure") {
			if (args.config.shortcut === "Ctrl+Alt+X")
				throw "Clipboard shortcut is already in use. Choose another combination.";
			Object.assign(clipboardKey, args.config, { active: args.config.enabled });
			return structuredClone(clipboardKey);
		}
		if (cmd === "launcher_usage_settings_snapshot") return structuredClone(usage);
		if (cmd === "launcher_usage_configure") {
			const { action, expectedRevision } = args.request;
			if (expectedRevision !== usage.revision) throw "Usage changed. Try again.";
			usage.revision += 1;
			if (action.op === "recording") usage.recording = action.enabled;
			if (action.op === "suggestions") usage.suggestions = action.enabled;
			if (action.op === "clear") usage.history_count = 0;
			if (action.op === "exclude")
				usage.excluded.push({ key: "exc-" + "a".repeat(32), name: "Sample bank" });
			if (action.op === "include") usage.excluded = [];
			return structuredClone(usage);
		}
		if (cmd === "native_blur") return q.get("blur") === "1";
		if (cmd === "take_settings_target") return target.splice(0)[0] ?? null;
		if (cmd === "plugin:autostart|enable") return void (autostart.on = true);
		if (cmd === "plugin:autostart|disable") return void (autostart.on = false);
		if (cmd === "plugin:autostart|is_enabled") return autostart.on;
		if (cmd === "get_display_count") return Number(q.get("displays") || 2);
		if (cmd === "get_dock_drives")
			return [
				{
					id: "drive:C",
					kind: "drive",
					name: "System (C:)",
					path: "C:\\",
					icon: null,
					removable: false
				},
				{
					id: "drive:D",
					kind: "drive",
					name: "Sample drive (D:)",
					path: "D:\\",
					icon: null,
					removable: false
				}
			];
		if (cmd === "load_pinned_apps")
			return [
				{
					name: "Sample editor",
					path: "C:\\Synthetic\\Editor.exe",
					icon: "./bloom-colorful.png",
					is_pinned: true,
					is_running: false
				}
			];
		if (cmd === "get_active_windows") return [];
		if (cmd === "get_custom_icons") return {};
		if (cmd === "get_system_accent_color") return "#007aff";
		if (cmd === "plugin:app|version") return "3.10.1-next.2";
		if (cmd.startsWith("plugin:window|") || cmd === "resize_settings_window") return;
		blocked.push(cmd); // No real shell, window, file picker, registry, clipboard, network or startup action.
		if (cmd === "plugin:dialog|ask" || cmd === "plugin:dialog|confirm") return false;
		if (cmd === "clipboard_open") return;
		if (cmd === "export_settings_to_file") {
			if (q.get("fault") === "export-pending") return new Promise(() => {});
			if (q.get("fault") === "export") await new Promise((r) => setTimeout(r, 250));
			return null;
		}
		if (cmd === "import_settings_from_file") {
			if (q.get("fault") === "import-pending") return new Promise(() => {});
			return null;
		}
		throw Error("Native operation blocked in design preview");
	},
	{ shouldMockEvents: true }
);
mockWindows("settings");
window.fetch = (async () =>
	new Response(JSON.stringify({ results: [] }), {
		status: 200,
		headers: { "Content-Type": "application/json" }
	})) as typeof fetch;
window.open = () => null;
window.addEventListener("error", (e) => errors.push(e.message));
window.addEventListener("unhandledrejection", (e) => {
	errors.push(String(e.reason));
	e.preventDefault();
});
void import("../src/Settings");
Object.assign(window, {
	__settings: {
		memory,
		saves,
		commands,
		blocked,
		errors,
		clipboard,
		hotkey,
		clipboardKey,
		usage,
		autostart,
		openAt(id: string) {
			target.push(id);
			void emit("settings-target");
		}
	}
});
