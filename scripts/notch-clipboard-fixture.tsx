// Real App/action/Clipboard components, synthetic IPC and in-memory settings only.
import React from "react";
import { createRoot } from "react-dom/client";
import { mockIPC, mockWindows } from "@tauri-apps/api/mocks";
import App from "../src/App";
import { applyTheme } from "../src/theme";
import type { Snapshot } from "../src/clipboard-shell/model";

const w = window as any;
const query = new URLSearchParams(location.search);
w.__qaBaseline = query.has("baseline");
w.__qaBubbled = 0;
const memory = new Map<string, string>([
	["bloom-keyboard-indicator", "true"],
	["bloom-notch-mode", "fixed"]
]);
Object.defineProperty(window, "localStorage", {
	value: {
		getItem: (k: string) => memory.get(k) ?? null,
		setItem: (k: string, v: string) => memory.set(k, String(v)),
		removeItem: (k: string) => memory.delete(k)
	}
});
window.fetch = (() => Promise.reject(Error("Network disabled in UI test"))) as any;
const session: Snapshot = {
	status: {
		enabled: true,
		rememberMonitoring: true,
		revision: 7,
		count: 2,
		canUndo: false,
		undoId: null,
		undoRemainingMs: 0,
		error: null
	},
	items: [
		{ id: 1, text: "Synthetic pinned sample", pinned: true },
		{ id: 2, text: "عينة اختبار", pinned: false }
	]
};
const calls: string[] = [],
	errors: string[] = [];
let creates = 0,
	focuses = 0,
	exists = false,
	fail = false,
	release: (() => void) | null = null;
mockIPC(
	async (cmd) => {
		calls.push(cmd);
		if (cmd === "clipboard_open") {
			if (fail) {
				fail = false;
				throw Error("SENSITIVE_FAILURE_MUST_NOT_REACH_UI");
			}
			if (w.__qaHold)
				await new Promise<void>((r) => {
					release = r;
				});
			if (exists) focuses++;
			else {
				exists = true;
				creates++;
			}
			return;
		}
		if (cmd === "clipboard_snapshot") return structuredClone(session);
		if (cmd === "clipboard_theme") return { "bloom-theme-mode": query.get("theme") || "dark" };
		if (cmd === "clipboard_ready") return;
		if (
			[
				"open_app",
				"open_battery_saver_settings",
				"open_system_tray",
				"open_notification_center",
				"open_settings_window",
				"restart_bloom"
			].includes(cmd)
		)
			return;
		throw Error("Unexpected mock IPC: " + cmd);
	},
	{ shouldMockEvents: true }
);
mockWindows("design-test");
window.addEventListener("error", (e) => errors.push(e.message));
window.addEventListener("unhandledrejection", (e) => {
	errors.push(String(e.reason));
	e.preventDefault();
});
const root = createRoot(document.getElementById("root")!);
root.render(<App />);
const tick = () => new Promise((r) => setTimeout(r, 40));
function rect(el: Element) {
	const r = el.getBoundingClientRect();
	return { x: r.x, y: r.y, width: r.width, height: r.height };
}
w.__qa = {
	ready: false,
	calls,
	errors,
	session,
	get counters() {
		return { creates, focuses, exists };
	},
	failNext() {
		fail = true;
	},
	release() {
		w.__qaHold = false;
		release?.();
		release = null;
	},
	async configure(mode = "command-center", scale = 1, label = "main", width = 1) {
		w.__qaState(mode, scale, label, width);
		await new Promise((r) => setTimeout(r, 400));
	},
	measure() {
		const notch = document.querySelector(".bloom")!;
		const row = document.querySelector(".cc-circular-actions-row");
		const action = row?.querySelector<HTMLButtonElement>("button[aria-busy]");
		const actions = Array.from(row?.querySelectorAll("button") || []).map((b) => ({
			label: b.title,
			...rect(b)
		}));
		return {
			notch: rect(notch),
			styles: {
				width: getComputedStyle(notch).width,
				zoom: getComputedStyle(notch).zoom,
				transform: getComputedStyle(notch).transform,
				parent: rect(notch.parentElement!),
				innerWidth,
				scrollX,
				target: document.documentElement.style.getPropertyValue("--qa-width")
			},
			actions,
			action: action
				? {
						...rect(action),
						disabled: action.disabled,
						icon: rect(action.querySelector("svg")!),
						color: getComputedStyle(action).color,
						background: getComputedStyle(action).backgroundColor,
						outline: getComputedStyle(action).outlineStyle
					}
				: null,
			bubbled: w.__qaBubbled,
			errors: [...errors],
			dpr: devicePixelRatio
		};
	}
};
(async () => {
	for (let i = 0; i < 100 && !w.__qaState; i++) await tick();
	await applyTheme(query.get("theme") === "light" ? "light" : "dark");
	await w.__qa.configure(query.get("mode") || "command-center", Number(query.get("scale") || 1));
	w.__qa.ready = true;
	const checks: string[] = [];
	const check = (ok: unknown, label: string) => {
		if (!ok) throw Error(label);
		checks.push(label);
	};
	const close = (a: number, b: number) => Math.abs(a - b) < 0.06;
	const action = () =>
		document.querySelector<HTMLButtonElement>(".cc-circular-actions-row button[aria-busy]")!;
	const settle = async () => {
		await tick();
		await tick();
	};
	try {
		if (query.has("visual")) {
			if (query.get("visual") === "hover") action().dataset.qaHover = "true";
			if (query.get("visual") === "pressed") action().dataset.qaPressed = "true";
			await new Promise((r) => setTimeout(r, 350));
		} else {
			let m = w.__qa.measure();
			check(
				JSON.stringify(m.actions.map((a: any) => a.label)) ===
					JSON.stringify([
						"Do Not Disturb — Open Windows notification settings",
						"Energy Saver: Off — Click to open Settings",
						"System Tray",
						"Notification Center",
						"Open Clipboard",
						"Bloom Settings",
						"Restart Bloom"
					]),
				"seven actions in approved order"
			);
			check(
				!document.body.textContent?.includes("=>") &&
					!document.body.textContent?.includes("setDeviceAlertOnScreen"),
				"fixture contains no leaked JSX transform text"
			);
			check(
				close(m.notch.width, 375) && close(m.notch.height, 230 + 42),
				"375x230 plus the 42px page icons"
			);
			check(
				close(m.action.x - m.notch.x, 220) && close(m.action.y, 134 + 42),
				"Option A exact position"
			);
			check(
				close(m.action.width, 32) && close(m.action.height, 32) && close(m.action.icon.width, 14),
				"32x32 target and 14px icon"
			);
			for (let i = 1; i < 7; i++)
				check(
					close(m.actions[i].x - m.actions[i - 1].x - m.actions[i - 1].width, 16.5),
					"16.5px gap"
				);
			for (const dx of [1, 16, 31])
				check(
					document.elementFromPoint(m.action.x + dx, m.action.y + 16)?.closest("button") ===
						action(),
					"actual browser hit-test inside Clipboard target"
				);
			action().focus();
			check(
				document.activeElement === action() &&
					action().tabIndex === 0 &&
					action().type === "button",
				"focusable native button with accessible label; Enter/Space use browser defaults"
			);
			const before = JSON.stringify(session);
			w.__qaHold = true;
			action().click();
			action().click();
			await settle();
			action().click();
			check(
				calls.filter((c) => c === "clipboard_open").length === 1 && action().disabled,
				"pending requests coalesced"
			);
			check(w.__qaBubbled === 0, "click does not bubble into Notch open handler");
			w.__qa.release();
			await settle();
			action().click();
			await settle();
			check(creates === 1 && focuses === 1, "existing mock panel refocused, no duplicate");
			check(JSON.stringify(session) === before, "history pins monitoring preferences untouched");
			w.__qa.failNext();
			action().click();
			await settle();
			check(
				action().title.includes("retry") && !document.body.innerHTML.includes("SENSITIVE_FAILURE"),
				"safe generic failure without raw error contents"
			);
			action().click();
			await settle();
			check(action().title === "Open Clipboard", "retry restores accessible label");
			const at = calls.length;
			for (const b of document.querySelectorAll<HTMLButtonElement>(
				".cc-circular-actions-row button"
			))
				if (b !== action()) b.click();
			await settle();
			check(
				JSON.stringify(calls.slice(at)) ===
					JSON.stringify([
						"open_app",
						"open_battery_saver_settings",
						"open_system_tray",
						"open_notification_center",
						"open_settings_window",
						"restart_bloom"
					]),
				"six neighboring actions retain original mocked dispatch"
			);
			for (const [mode, width, height] of [
				["resting", 280, 36],
				["calendar", 480, 262 + 42],
				["music", 360, 242],
				["devices", 350, 150 + 42],
				["peek", 300, 36],
				["music-resting", 378, 36]
			] as const) {
				await w.__qa.configure(mode);
				m = w.__qa.measure();
				check(
					close(m.notch.width, width) && close(m.notch.height, height) && !m.action,
					"expected geometry and no Clipboard over " + mode + ": " + m.notch.width + "x" + m.notch.height
				);
			}
			await w.__qa.configure("resting", 1, "main", 0.7);
			m = w.__qa.measure();
			check(
				close(m.notch.width, 196) && m.notch.height === 36 && !m.action,
				"custom resting width preserved"
			);
			await w.__qa.configure("command-center", 1, "main-secondary");
			check(w.__qa.measure().actions.length === 7, "the same seven actions on a second display");
			for (const scale of [0.8, 1, 1.3]) {
				await w.__qa.configure("command-center", scale);
				m = w.__qa.measure();
				check(
					close(m.notch.width, 375 * scale) && close(m.notch.height, (230 + 42) * scale),
					"card scaling preserves geometry"
				);
				for (let i = 1; i < 7; i++)
					check(
						m.actions[i].x >= m.actions[i - 1].x + m.actions[i - 1].width,
						"scaled actions do not overlap"
					);
			}
			await w.__qa.configure();
			action().dataset.qaHover = "true";
			await new Promise((r) => setTimeout(r, 300));
			check(close(w.__qa.measure().action.y, 133 + 42), "shared CSS hover 1px lift");
			delete action().dataset.qaHover;
			action().dataset.qaPressed = "true";
			await new Promise((r) => setTimeout(r, 300));
			check(close(w.__qa.measure().action.width, 30.4), "shared CSS pressed .95 scale");
			check(errors.length === 0, "no unexpected JavaScript or mock IPC errors");
		}
		parent.postMessage(
			{
				result: "PASS",
				checks,
				measurement: document.querySelector(".bloom") ? w.__qa.measure() : null,
				sessionUnchanged: true,
				nativeWindowsAcceptance: false
			},
			"*"
		);
	} catch (error) {
		parent.postMessage(
			{
				result: "FAIL",
				error: String(error),
				checks,
				calls,
				errors,
				measurement: document.querySelector(".bloom") ? w.__qa.measure() : null,
				nativeWindowsAcceptance: false
			},
			"*"
		);
	}
})();
