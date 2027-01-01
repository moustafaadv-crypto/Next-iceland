// Source-backed React fixture. All IPC, events and settings are in-memory.
import { mockIPC, mockWindows } from "@tauri-apps/api/mocks";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { emit } from "@tauri-apps/api/event";
import { createRoot, type Root } from "react-dom/client";
const calls: { cmd: string; args: any }[] = [],
	checks: string[] = [],
	errors: string[] = [];
const memory = new Map<string, string>([
	["bloom-theme-mode", "dark"],
	["bloom-first-run", "done"],
	["bloom-app-version", "qa"],
	["bloom-weather-enabled", "false"],
	["bloom-overlay-edge-delay", "200"]
]);
const storage = {
	getItem: (k: string) => memory.get(k) ?? null,
	setItem: (k: string, v: string) => memory.set(k, String(v)),
	removeItem: (k: string) => memory.delete(k),
	clear: () => memory.clear(),
	key: (i: number) => [...memory.keys()][i] ?? null,
	get length() {
		return memory.size;
	}
};
Object.defineProperty(window, "localStorage", { value: storage });
Object.defineProperty(window, "sessionStorage", { value: storage });
Object.defineProperty(navigator, "clipboard", {
	get() {
		throw Error("Host clipboard forbidden");
	}
});
Object.defineProperty(window, "AudioContext", { value: undefined });
window.fetch = (async () => new Response('{"results":[]}')) as typeof fetch;
window.open = () => null;
mockIPC(
	async (cmd, args: any) => {
		calls.push({ cmd, args });
        if (cmd === "startup_show") {
            const label = getCurrentWindow().label;
            if ((args && Object.keys(args).length !== 0) || !/^overlay(?:-secondary|-display-\d+)?$/.test(label)) {
                errors.push("Unexpected gated reveal contract");
                throw Error("Unexpected gated reveal contract");
            }
            return; // Synthetic ready guardian; never show a native host window.
        }
		if (cmd === "frost_material") {
			if (args && Object.keys(args).length !== 0) {
				errors.push("Unexpected Frost material arguments: " + JSON.stringify(args));
				throw Error("Unexpected Frost material arguments");
			}
			return false; // Explicit solid fallback; never invoke native acrylic.
		}
		if (cmd === "load_settings") return Object.fromEntries(memory);
		if (cmd === "plugin:app|version") return "qa";
		if (cmd === "get_volume_state") return { volume: 0.5, is_muted: false };
		if (cmd === "get_brightness") return 50;
		if (cmd === "get_audio_sessions")
			return [{ pid: 123, name: "QA player", process_path: null, volume: 0.5, is_muted: false }];
		if (cmd === "get_dock_drives") return [];
		if (cmd === "get_display_count") return 3;
		if (cmd === "get_system_accent_color") return "#007aff";
		if (cmd === "get_app_icon") return null;
		if (cmd.startsWith("plugin:window|")) return cmd.endsWith("is_visible") ? true : undefined;
		if (
			[
				"set_window_region",
				"update_notch_rect",
				"update_dock_rect",
				"update_volume_mixer_rect",
				"set_volume_mixer_rect",
				"clear_volume_mixer_rect",
				"set_app_volume",
				"hide_native_osd",
				"sync_overlay_position",
				"set_volume",
				"set_brightness",
				"set_mute"
			].includes(cmd)
		)
			return;
		errors.push("Blocked native operation: " + cmd);
		throw Error("Blocked native operation: " + cmd);
	},
	{ shouldMockEvents: true }
);
mockWindows("main");
window.addEventListener("error", (e) => errors.push(e.message));
window.addEventListener("unhandledrejection", (e) => {
	errors.push(String(e.reason));
	e.preventDefault();
});
const qa = window as any;
let root: Root | null = null;
const sleep = (ms = 60) => new Promise((r) => setTimeout(r, ms));
const check = (v: unknown, name: string) => {
	if (!v) throw Error(name);
	checks.push(name);
};
async function show(component: React.ReactNode, label: string) {
	root?.unmount();
	mockWindows(label);
	root = createRoot(document.getElementById("root")!);
	root.render(component);
	await sleep();
	await sleep();
}
const report = (cmd: string) =>
	calls.filter((c) => c.cmd === cmd && c.args.activation).at(-1)?.args.activation;
const metadataCount = (cmd: string) =>
	calls.filter((c) => c.cmd === cmd && c.args.activation).length;
const contact = async (kind: "volume" | "brightness", touching: boolean, retained = false) => {
	await emit("overlay-edge-contact", { kind, contact: touching, retained });
	await sleep(25);
};
const legacy = async (kind: string, hovered: boolean) => {
	await emit(kind + "-edge-hover", hovered);
	await sleep(25);
};
const mode = () => qa.__overlayState().mode;
const apps = Array.from({ length: 6 }, (_, i) => ({
	name: "QA " + i,
	path: "C:/Synthetic/" + i + ".exe",
	is_pinned: true,
	is_running: false
}));
(async () => {
	const [{ default: App }, { default: Dock }, { OverlayApp }] = await Promise.all([
		import("../src/App"),
		import("../src/Dock"),
		import("../src/Overlay")
	]);
	await show(<App />, "main");
	qa.__notchState({ ready: false });
	await sleep();
	check(
		report("update_notch_rect")?.spans.length === 0,
		"startup before readiness has no automatic reveal"
	);
	qa.__notchState({ hidden: true });
	await sleep();
	let n = report("update_notch_rect");
	check(n.spans[0].width === 140, "hidden Notch reports natural 140px, not the closing pill");
	check(qa.__notchHidden, "peek fixture is actually hidden");
	check(n.spans[0].x === (innerWidth - 140) / 2, "Notch centered in the existing window");
	const count = metadataCount("update_notch_rect");
	for (let i = 0; i < 20; i++) qa.__notchReport();
	await sleep();
	check(
		metadataCount("update_notch_rect") === count,
		"animation/input reports omit unchanged stable metadata"
	);
	qa.__notchState({ mode: "command-center", open: true });
	await sleep();
	check(
		report("update_notch_rect").spans[0].width === 140,
		"Command Center expansion does not enlarge hidden activation"
	);
	qa.__notchState({ mode: "calendar", open: true });
	await sleep();
	check(
		report("update_notch_rect").spans[0].width === 140,
		"calendar does not inflate the collapsed span"
	);
	qa.__notchState({ clock24: true, keyboard: true, scale: 1.5, width: 1.2 });
	await sleep();
	check(
		Math.abs(report("update_notch_rect").spans[0].width - 255.6) < 0.001,
		"content, width preference and UI scale refresh natural geometry"
	);
	qa.__notchState({ music: true, mode: "music" });
	await sleep();
	check(
		report("update_notch_rect").spans[0].width === 378,
		"live collapsed music has its own natural width"
	);
	const invalidated = metadataCount("update_notch_rect");
	await emit("activation-geometry-invalidated");
	await sleep();
	check(
		metadataCount("update_notch_rect") === invalidated + 1,
		"native placement invalidation requests fresh metadata"
	);
	qa.__notchState({ label: "main-secondary", hidden: true });
	await sleep();
	check(
		report("update_notch_rect").spans.length === 1,
		"secondary Notch reports stable geometry via the existing IPC"
	);
	await show(<Dock />, "dock");
	qa.__dockState({ apps: apps.slice(0, 2), hidden: true });
	await sleep(150);
	let d = report("update_dock_rect");
	check(
		d?.spans.length === 1 && d.spans[0].width > 34,
		"hidden Dock uses natural content instead of its startup pill"
	);
	const small = d.spans[0].width;
	qa.__dockState({ apps, hidden: true });
	await sleep(150);
	d = report("update_dock_rect");
	check(d.spans[0].width > small, "Dock content additions refresh its footprint");
	const stable = d.spans[0].width;
	qa.__dockState({ apps, preview: true });
	await sleep(150);
	check(
		report("update_dock_rect").spans[0].width === stable,
		"preview overflow cannot enlarge reveal geometry"
	);
	qa.__dockState({ apps, hidden: true, drag: true });
	await sleep();
	check(qa.__dockRetention, "Dock reordering retains visibility");
	qa.__dockState({ apps, hidden: true, nativeMenu: true });
	await sleep();
	check(qa.__dockRetention, "Dock native menu retains visibility");
	qa.__dockState({ apps, hidden: true });
	await sleep();
	check(!qa.__dockRetention, "Dock drag and menu retention releases");
	await show(<OverlayApp />, "overlay");
	await sleep(100);
	check(mode() === "idle", "Overlay starts idle with synthetic settings");
	await contact("volume", true);
	await legacy("volume", true);
	await sleep(70);
	check(mode() === "idle", "configured reveal delay is respected");
	await contact("volume", false);
	await sleep(230);
	check(mode() === "idle", "leaving before confirmation cancels pending reveal immediately");
	await legacy("volume", true);
	await sleep(230);
	check(mode() === "idle", "legacy retained hover cannot resurrect canceled intent");
	await contact("volume", true);
	await contact("brightness", false);
	await sleep(230);
	check(mode() === "volume", "unrelated edge false does not cancel another pending surface");
	await contact("volume", false);
	await legacy("volume", false);
	await sleep(200);
	await contact("volume", true);
	await sleep(2100);
	check(mode() === "volume", "reentry cancels pending hide");
	await contact("volume", false, true);
	await sleep(2100);
	check(mode() === "volume", "visible card/mixer retention keeps the HUD alive");
	await contact("volume", false, false);
	await sleep(2200);
	check(mode() === "idle", "retention releases after leaving the card");
	await contact("brightness", false, true);
	await sleep(230);
	check(mode() === "idle", "retention alone cannot activate a hidden HUD");
	qa.__overlayConfigure({ delay: 0 });
	await sleep();
	await contact("brightness", true);
	check(mode() === "brightness", "approved zero delay remains immediate");
	const slider = document.querySelector<HTMLElement>('[role="slider"][aria-label="Brightness"]');
	check(!!slider, "real Brightness slider mounted");
	slider!.dispatchEvent(new MouseEvent("mousedown", { button: 0, bubbles: true, clientY: 400 }));
	await sleep();
	check(qa.__overlayState().drag, "slider drag acquires retention");
	await contact("brightness", false);
	await legacy("brightness", false);
	await sleep(2300);
	check(mode() === "brightness", "drag outside the HUD does not hide it");
	document.dispatchEvent(new Event("pointercancel", { bubbles: true }));
	await sleep();
	check(!qa.__overlayState().drag, "pointer cancellation releases slider retention");
	await sleep(2200);
	check(mode() === "idle", "canceled drag leaves no permanent retention");
	await contact("volume", true);
	await sleep();
	const volumeSlider = document.querySelector<HTMLElement>('[role="slider"][aria-label="Volume"]');
	check(!!volumeSlider, "real Volume slider mounted");
	volumeSlider!.dispatchEvent(
		new MouseEvent("mousedown", { button: 0, bubbles: true, clientY: 400 })
	);
	await sleep();
	window.dispatchEvent(new Event("blur"));
	await sleep();
	check(!qa.__overlayState().drag, "blur releases Volume drag retention");
	await sleep(2200);
	await contact("volume", true);
	await sleep();
	document.querySelector<HTMLButtonElement>('[title="App volume mixer"]')!.click();
	await sleep(150);
	const mixerSlider = document.querySelector<HTMLElement>(
		'[role="slider"][aria-label="QA player volume"]'
	);
	check(!!mixerSlider, "real per-app mixer slider mounted");
	mixerSlider!.dispatchEvent(
		new MouseEvent("mousedown", { button: 0, bubbles: true, clientY: 400 })
	);
	await sleep();
	check(qa.__overlayState().drag, "per-app mixer drag acquires retention");
	await contact("volume", false, false);
	await legacy("volume", false);
	await sleep(1600);
	check(mode() === "volume", "expanded mixer remains visible while dragging outside");
	document.dispatchEvent(new MouseEvent("mouseup", { bubbles: true }));
	await sleep();
	check(!qa.__overlayState().drag, "mixer mouseup releases retention");
	await sleep(1300);
	check(mode() === "idle", "mixer drag released outside re-arms existing hide policy");
	qa.__overlayCompleteExit();
	await sleep(); // Emulate the existing AnimatePresence exit callback in this static fixture.
	qa.__overlayConfigure({ delay: 200 });
	await sleep();
	await contact("volume", true);
	qa.__overlayConfigure({ enabled: false });
	await sleep(300);
	check(mode() === "idle", "disabled edge cancels pending reveal");
	await emit("volume-change", { volume: 0.7, is_muted: false });
	await sleep();
	check(mode() === "volume", "explicit system volume reveal survives disabled edge activation");
	await contact("volume", false);
	await legacy("volume", false);
	await sleep(2100);
	check(mode() === "idle", "explicit reveal retains its existing 2s expiry");
	qa.__overlayConfigure({ enabled: true });
	await sleep();
	await contact("volume", true);
	root!.unmount();
	root = null;
	await sleep(300);
	check(
		!document.querySelector(".volume-notch-wrapper"),
		"unmount during pending intent does not resurrect the HUD"
	);
	await show(<OverlayApp />, "overlay-secondary");
	await contact("brightness", true);
	await sleep(230);
	check(mode() === "brightness", "secondary HUD uses the same pending intent policy");
	root!.unmount();
	root = null;
	await show(<OverlayApp />, "overlay-display-3");
	await emit("display-overlay-edge-hover", { screen: 4, kind: "volume", hovered: true });
	await sleep(230);
	check(mode() === "idle", "unrelated display event cannot reveal this HUD");
	await contact("volume", true);
	await sleep(230);
	check(mode() === "volume", "third display accepts its targeted contact");
	await contact("volume", false);
	await sleep(1600);
	check(mode() === "idle", "third display preserves its existing no-native-grace hide path");
	root!.unmount();
	root = null;
	check(
		!calls.some((c) => /clipboard|launch_app|set_splash_fullscreen/.test(c.cmd)),
		"no host clipboard, app launch or desktop ownership operation"
	);
	check(
		!calls.some((c) => c.cmd === "frost_material"),
		"no window asks for a native backdrop"
	);
	check(calls.some((c) => c.cmd === "startup_show"), "Overlay uses the target-free backend readiness gate");
	check(
		errors.length === 0,
		"no browser runtime or rejected IPC errors: " + JSON.stringify(errors)
	);
	const result = {
		result: "PASS",
		checks,
		errors,
		limitations:
			"Synthetic events/geometry only; no native desktop, pointer, DPI or click-through acceptance."
	};
	const pre = document.createElement("pre");
	pre.textContent = JSON.stringify(result, null, 2);
	document.body.append(pre);
	parent.postMessage(result, "*");
})().catch((error) =>
	parent.postMessage(
		{ result: "FAIL", error: String(error), checks, errors, calls: calls.slice(-12) },
		"*"
	)
);
