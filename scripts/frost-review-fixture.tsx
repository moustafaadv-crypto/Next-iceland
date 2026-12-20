// Actual production components; all clipboard, catalog and preference data is isolated.
import { mockIPC, mockWindows } from "@tauri-apps/api/mocks";
import { createRoot } from "react-dom/client";
import { emit } from "@tauri-apps/api/event";
import { applyTheme } from "../src/theme";
import { ClipboardSettings } from "../src/settings/ClipboardSettings";
import type { Clip, Status } from "../src/clipboard-shell/model";
import "../src/Settings.css";
import "../src/SettingsV2.css";
const q = new URLSearchParams(location.search),
	theme = q.get("theme") || "dark",
	surface = q.get("surface") || "clipboard";
mockWindows(surface === "settings" ? "settings" : "clipboard");
const canvas = document.createElement("canvas");
canvas.width = 320;
canvas.height = 180;
const ctx = canvas.getContext("2d")!;
ctx.fillStyle = "#2e7195";
ctx.fillRect(0, 0, 320, 180);
ctx.fillStyle = "#d6e8ea";
ctx.font = "20px Segoe UI";
ctx.fillText("Synthetic clipboard image", 20, 38);
for (let n = 0; n < 5; n++) {
	ctx.fillStyle = ["#a5d7c0", "#8ab9db", "#d4bd8c"][n % 3];
	ctx.fillRect(25 + n * 55, 150 - (n + 1) * 20, 34, (n + 1) * 20);
}
const png = canvas.toDataURL("image/png");
const before = q.get("version") === "before";
let revision = 1,
	enabled = true,
	imageCapture = false;
let items: Clip[] = [
	{
		id: 1,
		text: "Project checklist: review spacing, keyboard focus and consent.",
		pinned: true,
		timestamp: 1700000000000,
		recency: 1
	},
	{
		id: 2,
		text: "https://example.invalid/review",
		pinned: false,
		timestamp: 1700000001000,
		recency: 2
	},
	{
		id: 3,
		text: "ملخص تجريبي — الحفاظ على الخصوصية ودعم البحث بالعربية.",
		pinned: false,
		timestamp: 1700000002000,
		recency: 3
	},
	{
		id: 4,
		text: "Notes for the next review\nNo real clipboard content is used.",
		pinned: false,
		timestamp: 1700000003000,
		recency: 4
	}
];
if (!before)
	items.push(
		{
			id: 5,
			text: "Image 320 × 180",
			pinned: false,
			timestamp: 1700000004000,
			recency: 5,
			image: { width: 320, height: 180, bytes: 230400, thumbnail: png }
		},
		{
			id: 6,
			text: "Image 320 × 180",
			pinned: false,
			timestamp: 1700000005000,
			recency: 6,
			image: { width: 320, height: 180, bytes: 230400, thumbnail: png }
		}
	);
let undo: { item: Clip; id: number } | null = null;
let shortcut = {
	enabled: false,
	active: false,
	shortcut: "Ctrl+Shift+V",
	error: null as string | null
};
const calls: { cmd: string; args: any }[] = [];
const status = (): Status => ({
	enabled,
	imageCapture,
	rememberMonitoring: false,
	count: items.length,
	revision,
	canUndo: !!undo,
	undoId: undo?.id ?? null,
	undoRemainingMs: 6000,
	error: null
});
const snapshot = () =>
	structuredClone({
		status: status(),
		items: [...items].sort((a, b) => Number(b.pinned) - Number(a.pinned))
	});
const changed = () => {
	revision++;
	void emit("clipboard-changed", status());
	void emit("clipboard-status", status());
};
Object.assign(window, {
	__frostFixture: {
		calls,
		snapshot,
		seed: () => {
			items.push({ id: 99, text: "New synthetic copy", pinned: false, recency: 99 });
			changed();
		}
	}
});
mockIPC(
	async (cmd, args: any) => {
		calls.push({ cmd, args });
		if (cmd === "frost_material") return false;
		if (cmd === "clipboard_theme" || cmd === "load_settings") return { "bloom-theme-mode": theme };
		if (cmd === "clipboard_paste_status" || cmd === "clipboard_paste_configure") return false;
		if (cmd === "clipboard_status") return status();
		if (cmd === "clipboard_snapshot") return snapshot();
		if (cmd === "clipboard_hotkey_status") return shortcut;
		if (cmd === "clipboard_hotkey_configure") {
			if (args.config.shortcut === "Ctrl+Shift+K") throw "Shortcut is in use.";
			shortcut = { ...shortcut, ...args.config, active: args.config.enabled };
			return shortcut;
		}
		if (cmd === "clipboard_configure") {
			enabled = args.enabled;
			changed();
			return status();
		}
		if (cmd === "clipboard_images_configure") {
			imageCapture = args.enabled;
			changed();
			return status();
		}
		if (cmd === "clipboard_image") return png;
		if (cmd === "clipboard_action") {
			const a = args.action;
			if (a.kind === "pin") {
				const i = items.find((i) => i.id === a.id);
				if (i) i.pinned = !i.pinned;
			}
			if (a.kind === "delete") {
				const item = items.find((i) => i.id === a.id);
				if (item) undo = { item, id: revision + 1 };
				items = items.filter((i) => i.id !== a.id);
			}
			if (a.kind === "undo" && undo) {
				items.push(undo.item);
				undo = null;
			}
			if (a.kind === "dismissUndo") undo = null;
			if (a.kind === "clear" || a.kind === "clearAndStop") {
				items = [];
				undo = null;
				if (a.kind === "clearAndStop") enabled = false;
			}
			changed();
			return snapshot();
		}
		if (
			["clipboard_ready", "clipboard_close", "clipboard_open", "clipboard_open_launcher"].includes(
				cmd
			)
		)
			return;
		if (cmd === "plugin:window|scale_factor") return 1;
		throw Error("Unexpected isolated command: " + cmd);
	},
	{ shouldMockEvents: true }
);
void applyTheme(theme, "#007aff", 0.8, 0.5, 0.15);
if (surface === "settings")
	createRoot(document.getElementById("root")!).render(
		<main
			className="settings-container bloom-design-system"
			style={{
				boxSizing: "border-box",
				padding: 24,
				display: "block",
				height: "100%",
				overflowY: "auto"
			}}
		>
			<h1>Clipboard Settings</h1>
			<ClipboardSettings />
		</main>
	);
else void import("../src/clipboard-shell/main");
