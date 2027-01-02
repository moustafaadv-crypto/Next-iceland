import { emit } from "@tauri-apps/api/event";
// Offline production component preview. No host Clipboard/catalog/settings/native windows.
import { createRoot } from "react-dom/client";
import type { Clip, Status } from "../src/clipboard-shell/model";
window.__BLOOM_COMMAND_SHELL__ = true;
const calls: { cmd: string; args: unknown }[] = [];
const errors: string[] = [];
window.addEventListener("error", (e) => errors.push(e.message));
window.addEventListener("unhandledrejection", (e) => errors.push(String(e.reason)));
const items: Clip[] = Array.from({ length: 24 }, (_, n) => ({
	id: n + 1,
	text:
		n === 0
			? "ملخص تجريبي لدعم البحث بالعربية"
			: n % 5 === 0
				? "https://example.invalid/synthetic/" + n
				: "Synthetic session note " + (n + 1) + " — no real Clipboard data.",
	pinned: n === 3,
	recency: 24 - n
}));
function syntheticCapture(width: number, height: number) {
	const canvas = document.createElement("canvas");
	canvas.width = width;
	canvas.height = height;
	const ctx = canvas.getContext("2d")!;
	ctx.fillStyle = "#142235";
	ctx.fillRect(0, 0, width, height);
	ctx.fillStyle = "#25445e";
	ctx.fillRect(0, 0, width, Math.round(height * 0.09));
	ctx.fillStyle = "#8dbbca";
	ctx.font = `${Math.round(width * 0.025)}px Segoe UI`;
	ctx.fillText(`Synthetic capture · ${width} × ${height}`, width * 0.04, height * 0.06);
	for (let n = 0; n < 4; n++) {
		ctx.fillStyle = ["#477f99", "#779ba7", "#a5c6c4", "#c5d9cd"][n];
		ctx.fillRect(
			width * 0.06 + width * 0.21 * n,
			height * 0.22 + height * 0.08 * n,
			width * 0.16,
			height * 0.52 - height * 0.08 * n
		);
	}
	const thumb = document.createElement("canvas");
	thumb.width = Math.round(96 * Math.min(1, width / height));
	thumb.height = Math.round(96 * Math.min(1, height / width));
	thumb.getContext("2d")!.drawImage(canvas, 0, 0, thumb.width, thumb.height);
	return {
		full: canvas.toDataURL("image/png"),
		thumbnail: thumb.toDataURL("image/png"),
		width,
		height
	};
}
const image = syntheticCapture(1280, 720),
	portrait = syntheticCapture(720, 1080);
items[1].image = {
	width: portrait.width,
	height: portrait.height,
	bytes: portrait.width * portrait.height * 4,
	thumbnail: portrait.thumbnail
};
items[22].image = {
	width: image.width,
	height: image.height,
	bytes: image.width * image.height * 4,
	thumbnail: image.thumbnail
};
let revision = 1;
const status = (): Status => ({
	enabled: true,
	imageCapture: true,
	rememberMonitoring: false,
	count: items.length,
	revision,
	canUndo: false,
	undoId: null,
	undoRemainingMs: 0,
	error: null
});
let view = "apps";
let root: ReturnType<typeof createRoot>;
let listeners = 0,
	subscriptions = 0;
const fixture = {
	calls,
	errors,
	theme: (mode: string) => import("../src/theme").then((m) => m.applyTheme(mode, "#007aff")),
	nativeView: (next: string, generation = 7) => {
		if (generation === 7 && ["apps", "clipboard"].includes(next)) view = next;
		return emit("command-view-changed", { generation, view: next });
	},
	get listeners() {
		return listeners;
	},
	get subscriptions() {
		return subscriptions;
	},
	get view() {
		return view;
	},
	unmount: () => root.unmount()
};
Object.assign(window, {
	__commandFixture: fixture,
	__commandFixtureIPC: (cmd: string, args: Record<string, any>) => {
		calls.push({ cmd, args: structuredClone(args) });
		if (args.generation !== 7) throw Error("Invalid command session generation");
		if (cmd === "command_view") {
			if (Object.keys(args).some((k) => !["generation", "view"].includes(k)))
				throw Error("Unexpected command-view argument");
			if (args.view !== undefined) {
				if (!["apps", "clipboard"].includes(args.view)) throw Error("Invalid view");
				view = args.view;
				void emit("command-view-changed", { generation: 7, view });
			}
			return view;
		}
		if (cmd === "clipboard_snapshot") return { status: status(), items: structuredClone(items) };
		if (cmd === "clipboard_ready") return;
		if (cmd === "clipboard_image") {
			if (![2, 23].includes(args.id)) throw Error("Invalid synthetic image");
			return args.id === 23 ? image.full : portrait.full;
		}
		if (cmd === "clipboard_action") {
			const at = items.findIndex((i) => i.id === args.action.id);
			if (at < 0) throw Error("Missing synthetic item");
			if (args.action.kind === "pin") items[at].pinned = !items[at].pinned;
			else if (args.action.kind !== "copy") throw Error("Unsupported synthetic action");
			revision++;
			return { status: status(), items: structuredClone(items) };
		}
		throw Error("Unexpected command: " + cmd);
	}
});
void (async () => {
	await import("./launcher-home-fixture");
	const internals = (window as any).__TAURI_INTERNALS__;
	const invoke = internals.invoke;
	internals.invoke = (cmd: string, args: any, options: any) => {
		if (cmd === "plugin:event|listen") {
			listeners++;
			subscriptions++;
		}
		if (cmd === "plugin:event|unlisten") listeners--;
		return invoke(cmd, args, options);
	};
	const { CommandShell } = await import("../src/command-shell/shell");
	(await import("../src/glass")).startGlass();
	root = createRoot(document.getElementById("root")!);
	root.render(<CommandShell />);
})();
