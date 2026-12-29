// The unmodified production Dock with synthetic apps. No native calls, no host data.
import { mockIPC, mockWindows } from "@tauri-apps/api/mocks";
import { emit } from "@tauri-apps/api/event";
import { createRoot } from "react-dom/client";
const app = (name: string, n: number, windows = 1) => ({
	name,
	path: `C:/Synthetic/${name}.exe`,
	is_pinned: true,
	is_running: windows > 0,
	is_background: false,
	hwnd: windows ? n * 10 : null,
	all_hwnds: Array.from({ length: windows }, (_, w) => [n * 10 + w, `${name} window ${w + 1}`])
});
const apps = [
	app("Files", 1),
	app("Browser", 2, 3),
	app("Design", 3),
	app("Idle", 4, 0),
	app("Chat", 5),
	app("Admin", 6)
];
// Stands in for the OLE drop target: `dockQa.drag("move", x, y)`, then `dockQa.calls`.
const calls: string[] = [];
let dragId = 0;
Object.assign(window, {
	dockQa: {
		calls,
		drag: (phase: string, x = 0, y = 0) =>
			emit("dock-file-drag", {
				phase,
				drag: phase === "enter" ? ++dragId : dragId,
				x: x * devicePixelRatio,
				y: y * devicePixelRatio
			})
	}
});
const canvas = document.createElement("canvas");
canvas.width = 320;
canvas.height = 180;
const paint = canvas.getContext("2d")!;
paint.fillStyle = "#2b2b2b";
paint.fillRect(0, 0, 320, 180);
paint.fillStyle = "#8dbbca";
paint.fillRect(0, 0, 320, 18);
const thumbnail = canvas.toDataURL("image/png");
const settings = {
	"bloom-dock-mode": "fixed",
	"bloom-theme-mode": new URLSearchParams(location.search).get("theme") || "dark"
};
mockIPC(
	async (cmd, args) => {
		if (cmd.includes("dock_drop")) {
			const { target, hwnd, accept } = (args ?? {}) as Record<string, any>;
			if (cmd !== "dock_drop_support")
				calls.push([cmd, target?.name ?? hwnd ?? accept ?? ""].join(" ").trim());
			if (cmd === "dock_drop_raise") return true;
			if (cmd === "dock_drop_support")
				return (
					({ Chat: "hold", Admin: "elevated" } as Record<string, string>)[target.name] ?? "open"
				);
			return;
		}
		if (cmd === "dock_window_drag") {
			const { start } = args as any;
			calls.push(`dock_window_drag ${JSON.stringify(start)}`);
			if (start.hwnd === 60) throw "This app runs as administrator, so Bloom can’t move it.";
			return new Promise((resolve) =>
				addEventListener("pointerup", () => resolve(true), { once: true })
			);
		}
		if (cmd === "focus_window") calls.push(`focus_window ${(args as any).hwnd}`);
		if (cmd === "load_settings") return settings;
		if (cmd === "load_pinned_apps" || cmd === "get_active_windows") return structuredClone(apps);
		if (["get_installed_apps", "get_dock_extras", "get_tray_apps"].includes(cmd)) return [];
		if (cmd === "get_custom_icons") return {};
		if (cmd === "get_app_icon") return null;
		if (cmd === "capture_window_thumbnail" || cmd === "get_cached_window_thumbnail")
			return [thumbnail, Date.now()];
		if (cmd === "get_system_accent_color") return "#007aff";
		if (cmd === "frost_material") return false;
		if (cmd === "plugin:window|is_visible") return true;
		if (cmd === "plugin:window|scale_factor") return 1;
		if (cmd === "plugin:window|inner_position") return { x: 0, y: 0 };
		if (cmd === "plugin:window|inner_size") return { width: innerWidth, height: innerHeight };
		if (cmd === "plugin:window|current_monitor") {
			const size = { width: innerWidth, height: innerHeight };
			const position = { x: 0, y: 0 };
			return { name: "qa", scaleFactor: 1, position, size, workArea: { position, size } };
		}
	},
	{ shouldMockEvents: true }
);
mockWindows("dock");
void import("../src/Dock").then(({ default: Dock }) =>
	createRoot(document.getElementById("root")!).render(<Dock />)
);
