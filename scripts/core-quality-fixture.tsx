// Actual components + synthetic IPC/events/storage. No host app, clipboard or hardware.
import { mockIPC, mockWindows } from "@tauri-apps/api/mocks";
import { emit } from "@tauri-apps/api/event";
import { createRoot, type Root } from "react-dom/client";
import { useRef, useState } from "react";
import type { BatteryDetails } from "../src/batteryTooltip";

const checks: string[] = [],
	errors: string[] = [],
	calls: { cmd: string; args: any }[] = [];
const memory = new Map<string, string>([
	["bloom-theme-mode", "dark"],
	["bloom-weather-enabled", "false"],
	["bloom-first-run", "done"],
	["bloom-notch-battery-percentage", "true"]
]);
const storage = () => ({
	getItem: (k: string) => memory.get(k) ?? null,
	setItem: (k: string, v: string) => memory.set(k, String(v)),
	removeItem: (k: string) => memory.delete(k),
	clear: () => memory.clear(),
	key: (i: number) => [...memory.keys()][i] ?? null,
	get length() {
		return memory.size;
	}
});
Object.defineProperty(window, "localStorage", { value: storage() });
Object.defineProperty(window, "sessionStorage", { value: storage() });
Object.defineProperty(navigator, "clipboard", {
	get() {
		throw Error("Host clipboard forbidden");
	}
});
Object.defineProperty(window, "AudioContext", { value: undefined });
window.fetch = (async () => new Response('{"results":[]}')) as typeof fetch;
window.open = () => null;
let browserBatteryCalls = 0;
Object.defineProperty(navigator, "getBattery", {
	value: async () => {
		browserBatteryCalls++;
		throw Error("No real battery access in fixture");
	}
});
let nativeBattery: BatteryDetails = {
	present: true,
	percent: 82,
	charging: false,
	plugged_in: false,
	seconds_left: null,
	seconds_to_full: null,
	health_percent: null,
	power_mode: null
};
let resolveBattery!: () => void;
let batteryPending = new Promise<void>((r) => {
	resolveBattery = r;
});
const clipboard = {
	enabled: false,
	rememberMonitoring: false,
	imageCapture: false,
	revision: 1,
	count: 0,
	canUndo: false,
	undoId: null,
	undoRemainingMs: 0,
	error: null
};
const apps = [
	{
		name: "Synthetic Editor",
		path: "C:\\Synthetic\\Editor.exe",
		icon: null,
		is_pinned: false,
		is_running: true
	},
	{
		name: "Synthetic Browser",
		path: "C:\\Synthetic\\Browser.exe",
		icon: null,
		is_pinned: false,
		is_running: true
	}
];
let failClipboardRead = false;
let extendedPaste = false;
mockIPC(
	async (cmd, args: any) => {
		calls.push({ cmd, args });
		if (cmd === "frost_material") {
			if (args && Object.keys(args).length) throw Error("Unexpected Frost material arguments");
			return false;
		}
		if (cmd === "clipboard_hotkey_status") {
			if (args && Object.keys(args).length) throw Error("Unexpected shortcut status arguments");
			return { enabled: false, active: false, shortcut: "Ctrl+Shift+V", error: null };
		}
		if (cmd === "clipboard_paste_status") {
			if (args && Object.keys(args).length) throw Error("Unexpected paste status arguments");
			return extendedPaste;
		}
		if (cmd === "clipboard_paste_configure" || cmd === "clipboard_images_configure") {
			if (typeof args?.enabled !== "boolean" || Object.keys(args).some((k) => k !== "enabled"))
				throw Error("Invalid consent configuration");
			if (cmd === "clipboard_paste_configure") {
				extendedPaste = args.enabled;
				return extendedPaste;
			}
			clipboard.imageCapture = args.enabled;
			clipboard.revision++;
			return structuredClone(clipboard);
		}
		if (cmd === "load_settings") return Object.fromEntries(memory);
		if (cmd === "save_setting") {
			if (args.value === null) memory.delete(args.key);
			else memory.set(args.key, args.value);
			return;
		}
		if (cmd === "get_battery_details") {
			await batteryPending;
			return structuredClone(nativeBattery);
		}
		if (cmd === "clipboard_status") {
			if (failClipboardRead) throw Error("Synthetic failure");
			return structuredClone(clipboard);
		}
		if (cmd === "clipboard_configure") {
			Object.assign(clipboard, {
				enabled: args.enabled,
				rememberMonitoring: args.remember,
				revision: clipboard.revision + 1
			});
			return structuredClone(clipboard);
		}
		if (cmd === "get_installed_apps") return structuredClone(apps);
		if (cmd === "get_app_icon") return null;
		if (cmd === "wifi_list_networks")
			return {
				networks: [
					{ ssid: "Synthetic Wi-Fi", signal: 90, security: "wpa2", connected: false, saved: false }
				],
				location_denied: false
			};
		if (
			cmd === "bluetooth_list_devices" ||
			cmd === "get_audio_sessions" ||
			cmd === "get_dock_drives"
		)
			return [];
		if (cmd === "wifi_connect" || cmd === "bluetooth_pair") return new Promise(() => {}); // Controlled in-flight submission.
		if (cmd === "bluetooth_pairing_respond" || cmd === "bluetooth_discovery") return;
		if (cmd === "plugin:autostart|is_enabled") return false;
		if (cmd === "plugin:app|version") return "3.10.1-next.2";
		if (cmd === "get_system_accent_color") return "#007aff";
		if (cmd === "get_display_count") return 1;
		if (cmd.startsWith("plugin:window|")) return;
		if (
			[
				"set_window_region",
				"update_notch_rect",
				"set_notch_hovered",
				"set_notch_visible",
				"resize_settings_window",
				"settings_file_readable"
			].includes(cmd)
		)
			return true;
		throw Error("Native operation blocked: " + cmd);
	},
	{ shouldMockEvents: true }
);
mockWindows("main");
window.addEventListener("error", (e) => errors.push(e.message));
window.addEventListener("unhandledrejection", (e) => {
	errors.push(String(e.reason));
	e.preventDefault();
});

let root: Root | null = null;
const tick = () => new Promise((r) => setTimeout(r, 35));
const check = (value: unknown, name: string) => {
	if (!value) throw Error(name);
	checks.push(name);
};
const show = async (element: React.ReactNode) => {
	root?.unmount();
	root = createRoot(document.getElementById("root")!);
	root.render(element);
	await tick();
	await tick();
};
const wait = async (fn: () => unknown, name: string) => {
	for (let i = 0; i < 100; i++) {
		if (fn()) {
			checks.push(name);
			return;
		}
		await tick();
	}
	throw Error(name);
};
const key = (target: EventTarget, key: string, more: KeyboardEventInit = {}) => {
	const e = new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true, ...more });
	target.dispatchEvent(e);
	return e;
};
const fill = (input: HTMLInputElement, value: string) => {
	Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, value);
	input.dispatchEvent(new Event("input", { bubbles: true }));
};
const button = (text: string) =>
	[...document.querySelectorAll<HTMLButtonElement>("button")].find(
		(b) => b.textContent?.trim() === text
	)!;
const count = (cmd: string) => calls.filter((c) => c.cmd === cmd).length;
const compositionKeys = (target: EventTarget, name: string) => {
	key(target, name, { isComposing: true });
	key(target, name, { keyCode: 229 });
	key(target, name, { repeat: true });
};

(async () => {
	const [
		{ default: App },
		{ AddAppPopup },
		{ VolumeNotch, BrightnessNotch, MixerTile },
		{ Calendar },
		{ WifiPanel },
		{ BluetoothPanel },
		{ ClipboardSettings },
		{ NotchTab },
		{ useSettings }
	] = await Promise.all([
		import("../src/App"),
		import("../src/Dock"),
		import("../src/Overlay"),
		import("../src/components/Calendar"),
		import("../src/components/WifiPanel"),
		import("../src/components/BluetoothPanel"),
		import("../src/settings/ClipboardSettings"),
		import("../src/settings/NotchTab"),
		import("../src/settings/useSettings")
	]);

	// F02: the actual App effect runs. No other App startup effects run in this copy.
	await show(<App />);
	check(
		(window as any).__coreBattery.batteryLevel === null,
		"App starts without a fabricated battery percentage"
	);
	(window as any).__coreApp("status");
	await tick();
	check(
		!document.querySelector(".notch-clock-battery") && !document.body.textContent?.includes("100%"),
		"unknown battery has no measured indicator"
	);
	resolveBattery();
	await wait(
		() => (window as any).__coreBattery.batteryLevel === 82,
		"actual App battery effect publishes native data"
	);
	check(browserBatteryCalls === 0, "healthy native data never reads Browser Battery API");
	nativeBattery = { ...nativeBattery, present: false, percent: null };
	await (window as any).__coreRefresh();
	await tick();
	check(
		(window as any).__coreBattery.batteryPresent === false &&
			(window as any).__coreBattery.batteryLevel === null,
		"actual App clears percentage on native absence"
	);
	check(
		!document.querySelector(".notch-clock-battery"),
		"absent battery is not rendered as a measurement"
	);

	(window as any).__coreApp("calendar");
	await tick();
	document.querySelector<HTMLElement>(".timer-clock")!.click();
	await tick();
	let timer = document.querySelector<HTMLInputElement>(".timer-edit-input")!;
	fill(timer, "130");
	await tick();
	compositionKeys(timer, "Enter");
	await tick();
	check(
		(window as any).__coreTimer.isEditingTimer && !(window as any).__coreTimer.isTimerRunning,
		"Timer composition/229/repeat do not start or dismiss editing"
	);
	compositionKeys(timer, "Escape");
	await tick();
	check(!!document.querySelector(".timer-edit-input"), "Timer IME Escape stays in the editor");
	key(timer, "Escape");
	await tick();
	check(
		!document.querySelector(".timer-edit-input") && !(window as any).__coreTimer.isTimerRunning,
		"Timer deliberate Escape cancels without starting"
	);
	document.querySelector<HTMLElement>(".timer-clock")!.click();
	await tick();
	timer = document.querySelector<HTMLInputElement>(".timer-edit-input")!;
	fill(timer, "130");
	await tick();
	key(timer, "Enter");
	await tick();
	check(
		(window as any).__coreTimer.isTimerRunning && (window as any).__coreTimer.timerSeconds === 90,
		"Timer commits one valid unchanged duration"
	);
	check(
		key(document.querySelector(".timer-btn-play")!, "Enter", { repeat: true }).defaultPrevented,
		"Timer action prevents the native repeated-Enter click default without blocking normal buttons"
	);

	// F03: rendering, status/errors and switches all use production ClipboardSettings.
	await show(
		<div className="settings-container">
			<ClipboardSettings />
		</div>
	);
	check(count("clipboard_configure") === 0, "Settings rendering never configures monitoring");
	check(
		!/[\u0600-\u06ff]/.test(document.getElementById("root")!.textContent!),
		"Clipboard Settings rendered copy is English"
	);
	const control = (name: string) => {
		const matches = [...document.querySelectorAll<HTMLInputElement>('input[role="switch"]')].filter(
			(input) => input.getAttribute("aria-label") === name
		);
		check(matches.length === 1, "one named switch: " + name);
		return matches[0];
	};
	for (const name of [
		"Monitor copied text",
		"Remember monitoring after restart",
		"Capture copied images",
		"Extended Paste"
	]) {
		const input = control(name);
		check(
			input.type === "checkbox" && !input.checked && !input.disabled,
			"explicit independent off-by-default consent: " + name
		);
	}
	check(
		count("clipboard_images_configure") === 0 && count("clipboard_paste_configure") === 0,
		"rendering never opts into image capture or Extended Paste"
	);

	check(
		document.body.textContent?.includes("Sensitive content is not detected automatically") &&
			document.body.textContent?.includes("does not clear the current Windows clipboard") &&
			document.body.textContent?.includes("never history or pinned items"),
		"privacy and consent warnings keep their exact meaning"
	);
	(document.querySelector('[aria-label="Monitor copied text"]') as HTMLInputElement).click();
	await tick();
	check(
		calls.filter((c) => c.cmd === "clipboard_configure").at(-1)?.args.enabled === true &&
			clipboard.rememberMonitoring === false,
		"explicit monitoring switch does not silently remember consent"
	);
	(
		document.querySelector('[aria-label="Remember monitoring after restart"]') as HTMLInputElement
	).click();
	await tick();
	check(
		clipboard.enabled && clipboard.rememberMonitoring,
		"remember switch preserves current monitoring state"
	);
	const monitoringWrites = count("clipboard_configure");
	control("Capture copied images").click();
	await tick();
	check(
		clipboard.imageCapture &&
			clipboard.enabled &&
			clipboard.rememberMonitoring &&
			!extendedPaste &&
			count("clipboard_configure") === monitoringWrites,
		"image consent changes independently of monitoring/remember/paste"
	);
	control("Extended Paste").click();
	await tick();
	check(
		extendedPaste &&
			clipboard.imageCapture &&
			clipboard.enabled &&
			clipboard.rememberMonitoring &&
			count("clipboard_configure") === monitoringWrites,
		"Extended Paste changes independently of other consents"
	);
	control("Capture copied images").click();
	await tick();
	check(
		!clipboard.imageCapture && extendedPaste && clipboard.enabled && clipboard.rememberMonitoring,
		"image consent can turn off without changing paste or monitoring"
	);
	control("Extended Paste").click();
	await tick();
	check(
		!extendedPaste && !clipboard.imageCapture && clipboard.enabled && clipboard.rememberMonitoring,
		"Extended Paste returns to Safe Paste independently"
	);
	check(
		document
			.getElementById("extended-paste-description")
			?.textContent?.includes("residual focus race") &&
			document
				.getElementById("extended-paste-description")
				?.textContent?.includes("Insertion is not confirmed"),
		"Extended Paste retains focus-race and insertion limitations"
	);
	check(
		!calls.some((c) => ["clipboard_snapshot", "clipboard_action"].includes(c.cmd)),
		"Settings has no history/copy access"
	);
	root!.unmount();
	root = null;
	failClipboardRead = true;
	await show(<ClipboardSettings />);
	await wait(
		() => document.body.textContent?.includes("Could not read clipboard status"),
		"Settings read error is English"
	);
	failClipboardRead = false;

	let adds = 0,
		closes = 0;
	function DockProbe() {
		const ref = useRef<HTMLDivElement>(null);
		return (
			<div ref={ref}>
				<AddAppPopup
					onClose={() => closes++}
					onAdd={() => adds++}
					containerRef={ref}
					scale={1}
					runningApps={apps}
					pinned={[]}
					bottom={0}
				/>
			</div>
		);
	}
	await show(<DockProbe />);
	await wait(() => document.querySelector(".popup-search-input"), "Dock Add App loaded");
	const search = document.querySelector<HTMLInputElement>(".popup-search-input")!;
	compositionKeys(search, "Enter");
	compositionKeys(search, "Escape");
	await tick();
	check(adds === 0 && closes === 0, "Dock composition/229/repeat cannot pin or close");
	const selected = document.querySelector("[data-idx]");
	key(search, "ArrowDown", { repeat: true });
	await tick();
	check(
		!!selected && document.querySelector('[data-idx="1"]')?.className.includes("selected"),
		"Dock intentional repeated arrow navigation remains available"
	);
	key(search, "Enter");
	key(search, "Enter");
	await tick();
	check(adds === 1, "Dock duplicate submit pins only once before unmount");
	key(search, "Escape");
	key(search, "Escape", { repeat: true });
	check(closes === 1, "Dock deliberate Escape closes once");

	const noPin = () => {};
	await show(<WifiPanel enabled onToggle={() => {}} onBack={() => {}} onPinChange={noPin} />);
	await wait(
		() => document.body.textContent?.includes("Synthetic Wi-Fi"),
		"synthetic Wi-Fi network loaded"
	);
	[...document.querySelectorAll<HTMLButtonElement>(".qp-row-main")]
		.find((r) => r.textContent?.includes("Synthetic Wi-Fi"))!
		.click();
	await tick();
	let password = document.querySelector<HTMLInputElement>('[aria-label="Wi-Fi password"]')!;
	check(!!password, "Wi-Fi password form opened through the real network button");
	fill(password, "synthetic-password");
	await tick();
	compositionKeys(password, "Enter");
	compositionKeys(password, "Escape");
	check(
		count("wifi_connect") === 0 && !!document.querySelector('[aria-label="Wi-Fi password"]'),
		"Wi-Fi IME/repeat neither submits nor collapses password editing"
	);
	key(password, "Escape");
	await tick();
	check(
		!document.querySelector('[aria-label="Wi-Fi password"]') && count("wifi_connect") === 0,
		"Wi-Fi deliberate Escape cancels local password editing only"
	);
	(document.querySelector(".qp-row-main") as HTMLButtonElement).click();
	await tick();
	password = document.querySelector<HTMLInputElement>('[aria-label="Wi-Fi password"]')!;
	fill(password, "synthetic-password");
	await tick();
	key(password, "Enter");
	key(password, "Enter");
	await tick();
	check(count("wifi_connect") === 1, "Wi-Fi in-flight guard prevents duplicate native submit");

	await show(<BluetoothPanel enabled onToggle={() => {}} onBack={() => {}} onPinChange={noPin} />);
	await wait(() => button("Add device"), "Bluetooth discovery entry loaded");
	button("Add device").click();
	await tick();
	await emit("bluetooth-nearby", [
		{ id: "synthetic-device", name: "Synthetic keyboard", kind: "keyboard" }
	]);
	await wait(() => document.querySelector(".qp-row-main"), "synthetic nearby device loaded");
	(document.querySelector(".qp-row-main") as HTMLButtonElement).click();
	await tick();
	await emit("bluetooth-pairing-request", { id: "synthetic-device", kind: "provide", pin: null });
	await wait(
		() => document.querySelector('[aria-label="Bluetooth pairing PIN"]'),
		"synthetic Bluetooth PIN prompt loaded"
	);
	const pin = document.querySelector<HTMLInputElement>('[aria-label="Bluetooth pairing PIN"]')!;
	fill(pin, "123456");
	await tick();
	compositionKeys(pin, "Enter");
	compositionKeys(pin, "Escape");
	check(
		count("bluetooth_pairing_respond") === 0,
		"Bluetooth IME/repeat does not answer or cancel pairing"
	);
	key(pin, "Enter");
	key(pin, "Enter");
	await tick();
	check(count("bluetooth_pairing_respond") === 1, "Bluetooth prompt accepts only one response");
	await emit("bluetooth-pairing-request", { id: "synthetic-device", kind: "provide", pin: null });
	await tick();
	key(document.querySelector<HTMLInputElement>('[aria-label="Bluetooth pairing PIN"]')!, "Escape");
	await tick();
	check(
		calls.filter((c) => c.cmd === "bluetooth_pairing_respond").at(-1)?.args.accept === false &&
			count("bluetooth_pairing_respond") === 2,
		"Bluetooth deliberate Escape declines a new prompt once"
	);

	let changes = 0;
	function CalendarProbe() {
		const [month, setMonth] = useState(new Date(2026, 11, 1));
		return (
			<Calendar
				month={month}
				onMonthChange={(value) => {
					changes++;
					setMonth(value);
				}}
			/>
		);
	}
	await show(<CalendarProbe />);
	document.querySelector<HTMLButtonElement>(".calendar-heading")!.click();
	await tick();
	let year = document.querySelector<HTMLInputElement>('[aria-label="Year"]')!;
	compositionKeys(year, "Enter");
	compositionKeys(year, "Escape");
	check(
		!!document.querySelector('[aria-label="Year"]'),
		"Calendar composition/repeat does not commit or close year editing"
	);
	year.value = "2027";
	key(year, "Escape");
	await tick();
	check(
		changes === 0 && !document.querySelector('[aria-label="Year"]'),
		"Calendar Escape cancels the uncommitted year"
	);
	document.querySelector<HTMLButtonElement>(".calendar-heading")!.click();
	await tick();
	year = document.querySelector<HTMLInputElement>('[aria-label="Year"]')!;
	year.focus();
	year.value = "2027";
	key(year, "PageDown");
	check(changes === 0, "Calendar text-input keys do not navigate the outer calendar");
	key(year, "Enter");
	await tick();
	check(changes === 1, "Calendar deliberate Enter commits the edited year once");
	const calendar = document.querySelector<HTMLElement>(".calendar-container")!;
	key(calendar, "PageDown", { repeat: true });
	await tick();
	check(changes === 2, "Calendar repeated month navigation remains intentional");

	let citySelections = 0,
		cityCloses = 0;
	function CityProbe() {
		const state = useSettings();
		return (
			<NotchTab
				{...(state as any)}
				statusControls={null}
				weatherEnabled
				citySearchResults={[{ name: "Synthetic City", country: "QA", latitude: 10, longitude: 20 }]}
				selectCity={() => citySelections++}
				showCityDropdown
				setShowCityDropdown={(value: boolean) => {
					if (!value) cityCloses++;
				}}
			/>
		);
	}
	await show(<CityProbe />);
	const city = document.querySelector<HTMLInputElement>('[aria-label="Search city"]')!;
	compositionKeys(city, "Enter");
	check(citySelections === 0, "City search does not select a result during composition/repeat");
	key(city, "Enter");
	check(citySelections === 1, "City search selects once on deliberate Enter");
	compositionKeys(city, "Escape");
	check(cityCloses === 0, "City IME/repeat Escape preserves input");
	key(city, "Escape");
	check(cityCloses === 1, "City deliberate Escape closes only its results");

	const volumeChanges: number[] = [],
		brightnessChanges: number[] = [],
		appChanges: number[] = [];
	function HudProbe() {
		const [volume, setVolume] = useState(0.5),
			[brightness, setBrightness] = useState(50),
			[appVolume, setAppVolume] = useState(0.5),
			[expanded, setExpanded] = useState(false);
		const dragging = useRef<number | null>(null);
		return (
			<>
				<VolumeNotch
					volume={volume}
					isMuted={false}
					onVolumeChange={(v) => {
						volumeChanges.push(v);
						setVolume(v);
					}}
					mixerExpanded={expanded}
					onMixerExpandedChange={setExpanded}
					onRight={false}
					wheelStep={2}
				/>
				<BrightnessNotch
					brightness={brightness}
					onBrightnessChange={(v) => {
						brightnessChanges.push(v);
						setBrightness(v);
					}}
					onLeft={false}
				/>
				<MixerTile
					session={{
						pid: 7,
						name: "Synthetic player",
						process_path: null,
						volume: appVolume,
						is_muted: false
					}}
					onVolumeChange={(_pid, v) => {
						appChanges.push(v);
						setAppVolume(v);
					}}
					onMuteToggle={() => {}}
					draggingRef={dragging}
					wheelStep={2}
				/>
			</>
		);
	}
	await show(<HudProbe />);
	const volume = document.querySelector<HTMLElement>('[role="slider"][aria-label="Volume"]')!;
	const brightness = document.querySelector<HTMLElement>(
		'[role="slider"][aria-label="Brightness"]'
	)!;
	const app = document.querySelector<HTMLElement>(
		'[role="slider"][aria-label="Synthetic player volume"]'
	)!;
	check(
		[volume, brightness, app].every(
			(e) => e.tabIndex === 0 && e.getAttribute("aria-orientation") === "vertical"
		),
		"all actual custom sliders have focusable vertical slider semantics"
	);
	key(volume, "ArrowUp");
	await tick();
	check(volumeChanges.at(-1) === 0.52, "Volume keyboard uses existing configured 2 percent step");
	key(volume, "ArrowDown", { repeat: true });
	await tick();
	check(volumeChanges.at(-1) === 0.5, "Volume repeated arrows stay reversible");
	key(volume, "ArrowUp", { ctrlKey: true });
	key(volume, "ArrowUp", { isComposing: true });
	check(volumeChanges.length === 2, "HUD preserves modifier/text composition input");
	key(brightness, "ArrowUp");
	await tick();
	key(brightness, "ArrowDown", { shiftKey: true });
	await tick();
	check(
		brightnessChanges.join(",") === "55,54",
		"Brightness keyboard reuses existing 5 and Shift 1 percent steps"
	);
	key(brightness, "End");
	await tick();
	key(brightness, "ArrowUp");
	await tick();
	check(brightnessChanges.at(-1) === 100, "Brightness stays within original bounds");
	key(app, "ArrowDown");
	await tick();
	check(appChanges.at(-1) === 0.48, "App volume keyboard uses the same configured volume step");
	const mixerButton = document.querySelector<HTMLButtonElement>('[title="App volume mixer"]')!;
	mixerButton.click();
	await tick();
	compositionKeys(volume, "Escape");
	await tick();
	check(
		mixerButton.classList.contains("active"),
		"Mixer composition/repeat Escape does not collapse it"
	);
	key(volume, "Escape");
	await tick();
	check(
		!mixerButton.classList.contains("active") && document.activeElement === volume,
		"Mixer deliberate Escape restores local focus to its volume slider"
	);
	const beforePointer = brightnessChanges.length;
	brightness.dispatchEvent(new MouseEvent("mousedown", { button: 2, clientY: 20, bubbles: true }));
	check(
		brightnessChanges.length === beforePointer,
		"secondary pointer button cannot change a slider"
	);
	const rect = brightness.getBoundingClientRect();
	check(rect.height > 0, "actual brightness pointer target has nonzero geometry");
	const pointer = new MouseEvent("mousedown", {
		button: 0,
		clientY: rect.bottom - rect.height * 0.5,
		bubbles: true
	});
	const expectedPointer = Math.max(
		0,
		Math.min(100, ((rect.bottom - pointer.clientY) / rect.height) * 100)
	);
	brightness.dispatchEvent(pointer);
	document.dispatchEvent(new MouseEvent("mouseup", { bubbles: true }));
	await tick();
	check(
		Math.abs(brightnessChanges.at(-1)! - expectedPointer) < 0.01,
		"primary pointer uses its actual CSS coordinates within the unchanged brightness domain"
	);
	check(errors.length === 0, "no browser errors or unhandled rejections");
	root?.unmount();
	root = null;
	document.getElementById("root")!.textContent = "Core quality synthetic checks passed";
	const report = {
		result: "PASS",
		checks,
		errors,
		native: "NOT TESTED",
		commands: calls.map((c) => c.cmd),
		browserBatteryCalls
	};
	window.parent.postMessage(report, "*");
})().catch((error) =>
	window.parent.postMessage(
		{
			result: "FAIL",
			checks,
			errors,
			error: String(error),
			stack: error?.stack,
			html: document.getElementById("root")?.innerHTML
		},
		"*"
	)
);
