// Real React components against synthetic IPC only. Never accesses native clipboard/windows.
import { mockIPC } from "@tauri-apps/api/mocks";
import { invoke } from "@tauri-apps/api/core";
import { emit } from "@tauri-apps/api/event";
import { createRoot } from "react-dom/client";
import { ClipboardSettings } from "../src/settings/ClipboardSettings";
import type { Clip, Status } from "../src/clipboard-shell/model";

const checks: string[] = [];
const mode = new URLSearchParams(location.search).get("mode");
let enabled = false,
	remember = false,
	revision = 1,
	undoCounter = 0,
	closed = 0,
	copied = 0,
	destinations = 0;
let items: Clip[] = [],
	undo: { at: number; item: Clip; id: number; deadline: number } | null = null;
const status = (): Status => ({
	enabled,
	rememberMonitoring: remember,
	revision,
	count: items.length,
	canUndo: !!undo && undo.deadline > Date.now(),
	undoId: undo?.id ?? null,
	undoRemainingMs: undo ? Math.max(0, undo.deadline - Date.now()) : 0,
	error: null
});
const pinOrder = new Map<number, number>();
let pinCounter = 0;
const snapshot = () =>
	structuredClone({
		status: status(),
		items: [...items].sort(
			(a, b) =>
				Number(b.pinned) - Number(a.pinned) ||
				(a.pinned ? (pinOrder.get(b.id) ?? 0) - (pinOrder.get(a.id) ?? 0) : 0)
		)
	});
const changed = () => {
	revision++;
	void emit("clipboard-changed", status());
	void emit("clipboard-status", status());
};
const calls: { cmd: string; args: unknown }[] = [];
Object.defineProperty(window, "__BLOOM_LAUNCHER_GENERATION__", { value: 7 });
mockIPC(
	async (cmd, args: any) => {
		calls.push({ cmd, args });
		if (cmd === "clipboard_theme" || cmd === "load_settings")
			return { "bloom-theme-mode": "light" };
		if (cmd === "frost_material") return false;
		if (cmd === "clipboard_hotkey_status")
			return { enabled: false, active: false, shortcut: "Ctrl+Shift+V", error: null };
		if (cmd === "clipboard_paste_status" || cmd === "clipboard_paste_configure") return false;
		if (cmd === "clipboard_status") return status();
		if (cmd === "clipboard_configure") {
			enabled = args.enabled;
			remember = args.remember;
			if (!enabled) {
				items = [];
				undo = null;
			}
			changed();
			return status();
		}
		if (cmd === "clipboard_snapshot") return snapshot();
		if (cmd === "clipboard_close") {
			closed++;
			return;
		}
		if (cmd === "clipboard_ready" || cmd === "clipboard_open") return;
		if (cmd === "clipboard_action") {
			const a = args.action,
				at = items.findIndex((i) => i.id === a.id);
			if (a.kind === "pin") {
				items[at].pinned = !items[at].pinned;
				if (items[at].pinned) pinOrder.set(a.id, ++pinCounter);
			}
			if (a.kind === "copy" || a.kind === "paste") copied++;
			if (a.kind === "delete")
				undo = { at, item: items.splice(at, 1)[0], id: ++undoCounter, deadline: Date.now() + 6000 };
			if (a.kind === "undo") {
				if (!undo || undo.id !== a.id || undo.deadline <= Date.now()) throw Error("expired");
				items.splice(undo.at, 0, undo.item);
				undo = null;
			}
			if (a.kind === "dismissUndo" && undo?.id === a.id) undo = null;
			if (a.kind === "clear" || a.kind === "clearAndStop") {
				if (!a.confirmed || a.revision !== revision) throw Error("stale");
				items = [];
				undo = null;
				if (a.kind === "clearAndStop") enabled = false;
			}
			changed();
			return snapshot();
		}
		if (cmd === "launcher_pins_snapshot")
			return { revision: 1, entries: [], shortcut: "Ctrl+Shift+Space" };
		if (cmd === "launcher_usage_snapshot")
			return {
				revision: 1,
				recording: false,
				suggestions_enabled: true,
				suggestions: [],
				recent: []
			};
		if (cmd === "launcher_catalog_snapshot")
			return {
				revision: 1,
				initialized: true,
				loading: false,
				stale: false,
				error: null,
				entries: [{ id: "app-0000000000000001", name: "Synthetic Editor" }],
				retrieval_us: 1,
				payload_bytes: 100
			};
		if (cmd === "launcher_catalog_icons") return {};
		if (cmd === "launcher_open_clipboard") {
			destinations++;
			await new Promise((r) => setTimeout(r, 100));
			return;
		}
		if (cmd.startsWith("launcher_shell_")) return;
		throw Error("Unexpected synthetic IPC");
	},
	{ shouldMockEvents: true }
);
const tick = () => new Promise((r) => setTimeout(r, 25));
const check = (ok: unknown, label: string) => {
	if (!ok) throw Error(label);
	checks.push(label);
};
const wait = async (test: () => boolean, label: string) => {
	for (let i = 0; i < 160; i++) {
		if (test()) {
			checks.push(label);
			return;
		}
		await tick();
	}
	throw Error(label);
};
const byLabel = (label: string) =>
	document.querySelector<HTMLButtonElement>(`button[aria-label="${label}"]`)!;
const button = (text: string) =>
	Array.from(document.querySelectorAll<HTMLButtonElement>("button")).find(
		(b) => b.textContent?.trim() === text
	)!;
const order = () =>
	Array.from(document.querySelectorAll<HTMLElement>('[role="option"]')).map((e) => e.id);
const search = () =>
	document.querySelector<HTMLInputElement>('[aria-label="Search clipboard history"]')!;
const fill = (element: HTMLInputElement, text: string) => {
	Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(element, text);
	element.dispatchEvent(new Event("input", { bubbles: true }));
};
const key = (element: HTMLElement, key: string, extra: KeyboardEventInit = {}) => {
	const e = new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true, ...extra });
	element.dispatchEvent(e);
	if (key === "Enter" && !extra.isComposing && !extra.repeat)
		element.dispatchEvent(
			new KeyboardEvent("keyup", { key, bubbles: true, cancelable: true, ...extra })
		);
	return e;
};
const rowAction = (id: number, label: string) =>
	document
		.getElementById(`clip-${id}`)!
		.parentElement!.querySelector<HTMLButtonElement>(`button[aria-label="${label}"]`)!;
const seed = (n = 3) => {
	if (enabled) {
		items = Array.from({ length: n }, (_, i) => ({
			id: i + 1,
			text: `Sample ${i + 1} — مَرْحَبًا`,
			pinned: false
		}));
		changed();
	}
};
async function run() {
	try {
		if (mode === "launcher") {
			await import("../src/launcher-shell/main");
			await wait(
				() => !!byLabel("Open Clipboard") && !!document.querySelector(".launcher-home"),
				"Launcher Apps home remains the default destination"
			);
			byLabel("Open Clipboard").click();
			byLabel("Open Clipboard").click();
			await wait(() => destinations === 1, "mouse Clipboard destination is single-flight");
			await new Promise((r) => setTimeout(r, 150));
			const input = document.querySelector<HTMLInputElement>("input")!;
			key(input, "2", { code: "Digit2", ctrlKey: true, isComposing: true });
			await tick();
			check(destinations === 1, "Ctrl+2 ignored during composition");
			key(input, "2", { code: "Digit2", ctrlKey: true });
			key(input, "2", { code: "Digit2", ctrlKey: true, repeat: true });
			await wait(
				() => destinations === 2,
				"Ctrl+2 opens destination once without a global registration"
			);
			const request = calls.find((c) => c.cmd === "launcher_open_clipboard");
			check(
				JSON.stringify(request?.args) === '{"generation":7}',
				"destination IPC sends only generation"
			);
			check(
				!calls.some((c) => c.cmd === "clipboard_snapshot" || c.cmd === "clipboard_configure"),
				"Launcher cannot read or enable history"
			);
			await new Promise((r) => setTimeout(r, 150));
			input.focus();
			fill(input, "");
			await tick();
			key(input, "ArrowRight", { ctrlKey: true });
			await wait(
				() => destinations === 3,
				"Ctrl+Right opens Clipboard from focused empty Apps search"
			);
			await new Promise((r) => setTimeout(r, 150));
			fill(input, "مراجعة");
			await tick();
			key(input, "ArrowLeft", { ctrlKey: true });
			await tick();
			check(destinations === 3, "nonempty Arabic Apps search keeps Ctrl+Left editing");
			fill(input, "");
			await tick();
			key(input, "ArrowLeft", { ctrlKey: true, isComposing: true });
			await tick();
			check(destinations === 3, "empty search composition prevents surface switch");
		} else {
			await import("../src/clipboard-shell/main");
			await wait(() => !!search(), "real Clipboard component mounted");
			await wait(
				() =>
					getComputedStyle(document.documentElement)
						.getPropertyValue("--bloom-bg-expanded")
						.includes("248, 251, 255"),
				"theme-only projection applies shared light tokens"
			);
			const lightToken = getComputedStyle(document.documentElement).getPropertyValue(
				"--bloom-bg-expanded"
			);
			void emit("settings-changed", { key: "bloom-theme-mode", value: "dark" });
			await wait(
				() =>
					getComputedStyle(document.documentElement).getPropertyValue("--bloom-bg-expanded") !==
					lightToken,
				"live theme metadata applies shared dark tokens"
			);
			check(
				!calls.some((c) => c.cmd === "load_settings"),
				"Clipboard never loads the complete Settings store"
			);
			const settings = document.createElement("div");
			settings.id = "settings-test";
			settings.style.display = "none";
			document.body.append(settings);
			createRoot(settings).render(<ClipboardSettings />);
			await wait(
				() => settings.querySelectorAll("input[role=switch]:not(:disabled)").length >= 3,
				"real Settings controls loaded"
			);
			const toggles = () =>
				settings.querySelectorAll<HTMLInputElement>(
					'input[aria-label="Monitor copied text"],input[aria-label="Remember monitoring after restart"]'
				);
			check(
				!toggles()[0].checked && !toggles()[1].checked,
				"no monitoring or remember consent by default"
			);
			seed();
			await tick();
			check(order().length === 0, "disabled synthetic capture ignored");
			toggles()[0].click();
			await wait(() => enabled, "explicit enable");
			seed();
			await wait(() => order().length === 3, "synthetic notification renders history");
			search().focus();
			fill(search(), "");
			await tick();
			const opens = () => calls.filter((c) => c.cmd === "clipboard_open_launcher").length;
			const previous = opens();
			key(search(), "ArrowLeft", { ctrlKey: true });
			await wait(
				() => opens() === previous + 1,
				"Ctrl+Left switches from focused empty Clipboard search"
			);
			fill(search(), "مرحبا");
			await tick();
			key(search(), "ArrowRight", { ctrlKey: true });
			await tick();
			check(opens() === previous + 1, "nonempty Clipboard search retains editing");
			fill(search(), "");
			await tick();

			key(search(), "ArrowDown");
			await tick();
			const selected = search().getAttribute("aria-activedescendant");
			rowAction(3, "Pin item").click();
			await wait(() => order()[0] === "clip-3", "actual Pin button moves item to top");
			// Open/focus requests must not remount the existing Clipboard renderer.
			const preservedSnapshot = JSON.stringify(snapshot());
			const setSearch = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!;
			setSearch.call(search(), "test");
			search().dispatchEvent(new Event("input", { bubbles: true }));
			await tick();
			await invoke("clipboard_open");
			await invoke("clipboard_open");
			await tick();
			check(
				search().value === "test" && JSON.stringify(snapshot()) === preservedSnapshot,
				"existing Clipboard search, pins and monitoring survive mock open/focus"
			);
			setSearch.call(search(), "");
			search().dispatchEvent(new Event("input", { bubbles: true }));
			await tick();
			check(
				search().getAttribute("aria-activedescendant") === selected,
				"pin preserves keyboard selection identity"
			);
			rowAction(1, "Pin item").click();
			await wait(
				() => order().join() === "clip-1,clip-3,clip-2",
				"newest explicit pin leads existing pins"
			);
			rowAction(1, "Unpin item").click();
			await wait(
				() => order().join() === "clip-3,clip-1,clip-2",
				"unpin retains other pins and restores copy recency"
			);
			fill(search(), "sample");
			await tick();
			check(order()[0] === "clip-3", "pins lead filtered results");
			button("Pinned").click();
			await wait(() => order().join() === "clip-3", "Pinned collection synchronized");
			rowAction(3, "Unpin item").click();
			await wait(() => order().length === 0, "actual Unpin button removes pinned result");
			button("Pinned").click();
			await wait(
				() => order().join() === "clip-1,clip-2,clip-3",
				"unpin restores normal recency without duplicates"
			);
			fill(search(), "");
			await tick();
			rowAction(2, "Delete item").click();
			await wait(
				() => !!document.querySelector(".undo-toast"),
				"floating Undo appears after delete"
			);
			const undoButton = button("Undo");
			undoButton.focus();
			undoButton.click();
			await wait(
				() => order().length === 3 && !document.querySelector(".undo-toast"),
				"toast Undo restores original position"
			);
			check(order().join() === "clip-1,clip-2,clip-3", "Undo restores correct row order");
			const rightClick = async (id: number) => {
				document.getElementById(`clip-${id}`)!.dispatchEvent(
					new MouseEvent("contextmenu", {
						bubbles: true,
						cancelable: true,
						clientX: 60,
						clientY: 90
					})
				);
				await wait(() => !!document.querySelector('[role="menu"]'), "right click opens a menu");
			};
			await rightClick(2);
			check(
				[...document.querySelectorAll('[role="menuitem"]')].map((e) => e.textContent).join() ===
					"Paste,Copy,Put on Shelf,Pin,Preview,Delete",
				"text menu offers the Shelf"
			);
			const box = document.querySelector('[role="menu"]')!.getBoundingClientRect();
			check(box.left >= 0 && box.right <= innerWidth && box.bottom <= innerHeight, "menu fits");
			(document.querySelectorAll('[role="menuitem"]')[2] as HTMLElement).click();
			await wait(
				() =>
					!document.querySelector('[role="menu"]') &&
					calls.some(({ args }: any) => args?.action?.kind === "shelf" && args.action.id === 2),
				"Put on Shelf acts on the clicked row"
			);
			await rightClick(3);
			key(document.activeElement as HTMLElement, "Escape");
			await wait(
				() => !document.querySelector('[role="menu"]') && closed === 0,
				"Escape closes only the menu"
			);
			rowAction(1, "Delete item").click();
			await tick();
			rowAction(3, "Delete item").click();
			await tick();
			button("Undo").click();
			await wait(
				() => order().join() === "clip-2,clip-3",
				"repeated deletion restores only latest item"
			);
			rowAction(3, "Delete item").click();
			await wait(() => !!document.querySelector(".undo-toast"), "new toast before timeout");
			await new Promise((r) => setTimeout(r, 6150));
			await wait(
				() => !document.querySelector(".undo-toast"),
				"toast automatically dismissed after six seconds"
			);
			check(!button("Undo"), "no fixed toolbar Undo remains");
			seed(100);
			await wait(() => order().length === 100, "long list loaded");
			const list = document.getElementById("clipboard-results")!;
			list.focus();
			for (let i = 0; i < 75; i++) {
				check(
					key(document.activeElement as HTMLElement, "ArrowDown", { repeat: i > 0 })
						.defaultPrevented,
					`arrow selection ${i}`
				);
				await tick();
			}
			check(
				Number(search().getAttribute("aria-activedescendant")?.replace("clip-", "")) > 60,
				"repeated ArrowDown changes selection"
			);
			check(list.scrollTop > 0 && window.scrollY === 0, "only list scrolls for selected row");
			const active = document.querySelector<HTMLElement>('[role="option"][aria-selected="true"]')!;
			const rect = active.getBoundingClientRect(),
				bounds = list.getBoundingClientRect();
			check(
				rect.top >= bounds.top - 1 && rect.bottom <= bounds.bottom + 1,
				"selected row stays visible"
			);
			search().focus();
			check(!key(search(), "Home").defaultPrevented, "search Home retains caret editing");
			check(
				!key(search(), "ArrowLeft").defaultPrevented,
				"search horizontal caret editing untouched"
			);
			check(
				!key(search(), "ArrowDown", { isComposing: true }).defaultPrevented,
				"IME ArrowDown untouched"
			);
			check(!key(search(), "Tab", { altKey: true }).defaultPrevented, "Alt+Tab never intercepted");
			fill(search(), "مرحبا");
			await wait(() => order().length === 100, "Arabic search remains supported");
			key(search(), "Enter", { shiftKey: true });
			await wait(() => !!document.querySelector(".preview.expanded"), "optional preview");
			key(search(), "Escape");
			await wait(
				() => !document.querySelector(".preview.expanded") && closed === 0,
				"Escape closes preview before window"
			);
			document.querySelector<HTMLButtonElement>('[aria-label="Clipboard management"]')!.click();
			await tick();
			button("Clear history").click();
			await wait(
				() => !!document.querySelector('[role="alertdialog"]'),
				"Clear History confirmation"
			);
			button("Cancel").click();
			await wait(
				() => order().length === 100 && !document.querySelector('[role="alertdialog"]'),
				"cancel preserves history"
			);
			document.querySelector<HTMLButtonElement>('[aria-label="Clipboard management"]')!.click();
			await tick();
			button("Clear history").click();
			await tick();
			button("Confirm clear history").click();
			await wait(() => order().length === 0 && enabled, "Clear History preserves monitoring");
			seed();
			await wait(() => order().length === 3, "capture continues after clear");
			toggles()[1].click();
			await wait(
				() => remember && toggles()[1].checked && !toggles()[1].disabled,
				"explicit remember consent"
			);
			await tick();
			check(
				calls.some((c) => c.cmd === "clipboard_configure" && (c.args as any).remember === true),
				"only preference sent to Settings service"
			);
			document.querySelector<HTMLButtonElement>('[aria-label="Clipboard management"]')!.click();
			await tick();
			button("Clear & stop monitoring").click();
			await tick();
			button("Clear & stop").click();
			await wait(
				() => !enabled && order().length === 0,
				"Clear & Stop stops monitoring and clears"
			);
			check(
				toggles()[1].checked && !toggles()[0].checked,
				"remember consent does not override manual stop"
			);
			const shell = document.querySelector<HTMLElement>(".clipboard-shell")!;
			check(
				shell.scrollHeight <= shell.clientHeight + 1,
				"panel fits viewport without page overflow"
			);
			toggles()[0].click();
			await wait(() => enabled, "resume explicitly");
			seed();
			await wait(() => order().length === 3, "new session after stop");
			key(search(), "Enter");
			await wait(
				() => copied === 1 && closed === 1,
				"Enter copies and explicitly closes through IPC"
			);
		}
		const report = {
			result: "PASS",
			mode,
			checks,
			width: innerWidth,
			height: innerHeight,
			nativeClipboard: false,
			nativeWindowsAcceptance: false
		};
		parent.postMessage(report, "*");
	} catch (e) {
		parent.postMessage(
			{
				result: "FAIL",
				mode,
				checks,
				error: String(e),
				enabled,
				revision,
				commands: calls.slice(-12),
				nativeClipboard: false
			},
			"*"
		);
	}
}
void run();
