import { useCallback, useEffect, useRef, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { disable, enable, isEnabled } from "@tauri-apps/plugin-autostart";
import type { Status as ClipboardStatus } from "../clipboard-shell/model";
import { trackSettingsSave } from "./pendingSaves";
import { acceptHotkeyStatus, type HotkeyConfig, type HotkeyStatus } from "./hotkeyStatus";
import type { Store } from "./store";

/** Settings kept by Windows or by a service rather than in the settings file. */

/**
 * The choice itself. An upgrade can remove Windows' own entry; Bloom then puts
 * it back at startup from this (`follow_autostart_choice`).
 */
const AUTOSTART_KEY = "bloom-autostart";

export function useAutostart(store: Store) {
	const [on, setOn] = useState<boolean | null>(null);
	const [problem, setProblem] = useState("");
	const [busy, setBusy] = useState(false);
	const refresh = useCallback(
		() =>
			isEnabled()
				.then(setOn)
				.catch(() => setProblem("Windows did not say whether Bloom starts with it.")),
		[]
	);
	useEffect(() => void refresh(), [refresh]);
	const set = async (next: boolean, quiet = false) => {
		setBusy(true);
		setProblem("");
		try {
			// Without an entry there is nothing to remove, and Windows calls that an error.
			if (next) await enable();
			else if (await isEnabled()) await disable();
			setOn(await isEnabled());
			store.live({ [AUTOSTART_KEY]: String(next) });
			if (!quiet) store.record("Start with Windows", () => set(!next, true));
		} catch {
			setProblem("Windows did not accept the change. Try again.");
		} finally {
			setBusy(false);
		}
	};
	return { on, busy, problem, set, refresh };
}

export interface Shortcut {
	shortcut: string;
	/** Asked for, whether or not Windows gave it. */
	enabled: boolean;
	ready: boolean;
	problem: string;
	/** What the red line should offer another one for. */
	taken: string;
	set: (config: HotkeyConfig, quiet?: boolean) => Promise<void>;
}
const TAKEN = /already in use|unavailable|already registered/i;
const said = (error: unknown) => String(error).replace(/^Error: /, "");

export function useSearchShortcut(store: Store): Shortcut {
	const [status, setStatus] = useState<HotkeyStatus | null>(null);
	const latest = useRef<HotkeyStatus | null>(null);
	const [failed, setFailed] = useState<{ text: string; shortcut: string } | null>(null);
	const [busy, setBusy] = useState(false);
	const receive = useCallback((next: HotkeyStatus) => {
		if (!acceptHotkeyStatus(latest.current, next)) return;
		latest.current = next;
		setStatus(next);
	}, []);
	useEffect(() => {
		let alive = true;
		const stop = listen<HotkeyStatus>("launcher-hotkey-status", (e) => alive && receive(e.payload));
		void invoke<HotkeyStatus>("hotkey_status")
			.then((next) => alive && receive(next))
			.catch((error) => alive && setFailed({ text: said(error), shortcut: "" }));
		return () => {
			alive = false;
			void stop.then((off) => off()).catch(() => {});
		};
	}, [receive]);
	const set = async (config: HotkeyConfig, quiet = false) => {
		const before = latest.current?.config ?? { enabled: false, shortcut: config.shortcut };
		setBusy(true);
		setFailed(null);
		try {
			const next = await trackSettingsSave(invoke<HotkeyStatus>("hotkey_configure", { config }));
			receive(next);
			if (next.error) setFailed({ text: next.error, shortcut: config.shortcut });
			else if (!quiet) store.record("Shortcuts", () => set(before, true));
		} catch (error) {
			setFailed({ text: said(error), shortcut: config.shortcut });
			// A timeout can mean it is still working; ask instead of assuming.
			await invoke<HotkeyStatus>("hotkey_status").then(receive, () => {});
		} finally {
			setBusy(false);
		}
	};
	const enabled = !!status?.config?.enabled;
	const text =
		failed?.text ??
		(status?.cleanup_pending
			? "A shortcut could not be released. Restart Bloom."
			: enabled && status && !status.registered && !status.pending
				? (status.error ?? "This shortcut is unavailable.")
				: "");
	const wanted = failed?.shortcut || status?.config?.shortcut || "";
	return {
		shortcut: status?.config?.shortcut ?? "Ctrl+Shift+Space",
		enabled,
		ready: !!status?.running && !status.pending && !status.cleanup_pending && !busy,
		problem: text,
		taken: TAKEN.test(text) ? wanted : "",
		set
	};
}

interface ClipboardShortcutStatus {
	enabled: boolean;
	shortcut: string;
	active: boolean;
	error: string | null;
}
export function useClipboardShortcut(store: Store): Shortcut {
	const [status, setStatus] = useState<ClipboardShortcutStatus | null>(null);
	const [failed, setFailed] = useState<{ text: string; shortcut: string } | null>(null);
	const [busy, setBusy] = useState(false);
	const refresh = useCallback(
		() => invoke<ClipboardShortcutStatus>("clipboard_hotkey_status").then(setStatus),
		[]
	);
	useEffect(() => {
		refresh().catch((error) => setFailed({ text: said(error), shortcut: "" }));
	}, [refresh]);
	const set = async (config: HotkeyConfig, quiet = false) => {
		const before = {
			enabled: status?.enabled ?? false,
			shortcut: status?.shortcut ?? config.shortcut
		};
		setBusy(true);
		setFailed(null);
		try {
			setStatus(
				await trackSettingsSave(
					invoke<ClipboardShortcutStatus>("clipboard_hotkey_configure", { config })
				)
			);
			if (!quiet) store.record("Shortcuts", () => set(before, true));
		} catch (error) {
			setFailed({ text: said(error), shortcut: config.shortcut });
			await refresh().catch(() => {});
		} finally {
			setBusy(false);
		}
	};
	const text =
		failed?.text ??
		(status?.enabled && !status.active ? (status.error ?? "This shortcut is unavailable.") : "");
	return {
		shortcut: status?.shortcut ?? "Ctrl+Shift+V",
		enabled: !!status?.enabled,
		ready: !!status && !busy,
		problem: text,
		taken: TAKEN.test(text) ? failed?.shortcut || status?.shortcut || "" : "",
		set
	};
}

export function useClipboardService(store: Store) {
	const [status, setStatus] = useState<ClipboardStatus | null>(null);
	const [paste, setPaste] = useState<boolean | null>(null);
	const [problem, setProblem] = useState("");
	const [busy, setBusy] = useState(false);
	const apply = useCallback(
		(next: ClipboardStatus) =>
			setStatus((before) => (!before || next.revision >= before.revision ? next : before)),
		[]
	);
	useEffect(() => {
		let alive = true;
		const stop = listen<ClipboardStatus>("clipboard-status", (e) => alive && apply(e.payload));
		void invoke<ClipboardStatus>("clipboard_status")
			.then((next) => alive && apply(next))
			.catch(() => alive && setProblem("Bloom could not read the Clipboard status."));
		void invoke<boolean>("clipboard_paste_status")
			.then((next) => alive && setPaste(next))
			.catch(() => {});
		return () => {
			alive = false;
			void stop.then((off) => off()).catch(() => {});
		};
	}, [apply]);
	const work = async (label: string, run: () => Promise<unknown>, back: (() => unknown) | null) => {
		setBusy(true);
		setProblem("");
		try {
			await trackSettingsSave(run());
			if (back) store.record(label, back);
		} catch {
			setProblem("That did not change. Try again.");
		} finally {
			setBusy(false);
		}
	};
	const history = !status?.enabled ? "off" : status.rememberMonitoring ? "always" : "session";
	const setHistory = (next: "off" | "session" | "always", quiet = false): Promise<void> =>
		work(
			"Clipboard history",
			async () =>
				apply(
					await invoke<ClipboardStatus>("clipboard_configure", {
						enabled: next !== "off",
						remember: next === "always"
					})
				),
			quiet ? null : () => setHistory(history, true)
		);
	const setImages = (next: boolean, quiet = false): Promise<void> =>
		work(
			"Save images too",
			async () =>
				apply(await invoke<ClipboardStatus>("clipboard_images_configure", { enabled: next })),
			quiet ? null : () => setImages(!next, true)
		);
	const setPasting = (next: boolean, quiet = false): Promise<void> =>
		work(
			"Paste directly in more apps",
			async () => setPaste(await invoke<boolean>("clipboard_paste_configure", { enabled: next })),
			quiet ? null : () => setPasting(!next, true)
		);
	return {
		ready: !!status && !busy,
		history: history as "off" | "session" | "always",
		images: status?.imageCapture ?? true,
		paste,
		problem: problem || status?.error || "",
		setHistory,
		setImages,
		setPasting
	};
}

export interface Usage {
	revision: number;
	recording: boolean;
	suggestions: boolean;
	history_count: number;
	excluded: { key: string; name: string }[];
	catalog: { id: string; name: string }[];
	catalog_loading: boolean;
}
export type UsageAction =
	| { op: "recording"; enabled: boolean }
	| { op: "suggestions"; enabled: boolean }
	| { op: "clear" }
	| { op: "exclude"; id: string }
	| { op: "include"; key: string };

export function parseUsage(value: unknown): Usage {
	const v = value as Usage | null;
	if (
		!v ||
		typeof v !== "object" ||
		!Number.isSafeInteger(v.revision) ||
		v.revision < 0 ||
		typeof v.recording !== "boolean" ||
		typeof v.suggestions !== "boolean" ||
		!Number.isInteger(v.history_count) ||
		v.history_count < 0 ||
		v.history_count > 128 ||
		!Array.isArray(v.excluded) ||
		v.excluded.length > 64 ||
		!v.excluded.every((e) => /^exc-[0-9a-f]{32}$/.test(e.key) && typeof e.name === "string") ||
		!Array.isArray(v.catalog) ||
		!v.catalog.every((e) => /^app-[0-9a-f]{16}$/.test(e.id) && typeof e.name === "string") ||
		typeof v.catalog_loading !== "boolean"
	)
		throw Error("Invalid usage preferences response.");
	return v;
}

export function useUsage(store: Store) {
	const [data, setData] = useState<Usage | null>(null);
	const latest = useRef<Usage | null>(null);
	const withCatalog = useRef(false);
	const [problem, setProblem] = useState("");
	const [busy, setBusy] = useState(false);
	const working = useRef(false);
	const accept = useCallback((value: unknown, keepCatalog = false) => {
		const next = parseUsage(value);
		const before = latest.current;
		if (before && next.revision < before.revision) return;
		latest.current =
			keepCatalog && before
				? { ...next, catalog: before.catalog, catalog_loading: before.catalog_loading }
				: next;
		setData(latest.current);
	}, []);
	const refresh = useCallback(async () => {
		if (working.current) return;
		try {
			accept(
				await invoke("launcher_usage_settings_snapshot", {
					withCatalog: withCatalog.current,
					refreshCatalog: false
				})
			);
			setProblem("");
		} catch (error) {
			setProblem(said(error));
		}
	}, [accept]);
	useEffect(() => {
		void refresh();
		const stops = ["launcher-usage-changed", "installed-apps-updated"].map((name) =>
			listen(name, () => {
				if (name === "launcher-usage-changed" || withCatalog.current) void refresh();
			})
		);
		return () => stops.forEach((stop) => void stop.then((off) => off()).catch(() => {}));
	}, [refresh]);
	const run = async (actions: UsageAction[]): Promise<boolean> => {
		if (working.current || !latest.current) return false;
		working.current = true;
		setBusy(true);
		setProblem("");
		try {
			for (const action of actions)
				accept(
					await trackSettingsSave(
						invoke("launcher_usage_configure", {
							request: { expectedRevision: latest.current.revision, action }
						})
					),
					true
				);
			return true;
		} catch (error) {
			setProblem(said(error));
			return false;
		} finally {
			working.current = false;
			setBusy(false);
		}
	};
	const suggesting = !!data?.recording && data.suggestions;
	const setSuggesting = async (next: boolean, quiet = false) => {
		const before = latest.current;
		const done = await run(
			next
				? [
						{ op: "recording", enabled: true },
						{ op: "suggestions", enabled: true }
					]
				: [{ op: "recording", enabled: false }]
		);
		if (done && !quiet && before)
			store.record("Suggest from my usage", () => setSuggesting(!next, true));
	};
	return {
		data,
		ready: !!data && !busy,
		problem,
		suggesting,
		setSuggesting,
		showCatalog: () => {
			withCatalog.current = true;
			void refresh();
		},
		exclude: async (id: string) => {
			const known = new Set(latest.current?.excluded.map((app) => app.key));
			if (!(await run([{ op: "exclude", id }]))) return;
			const added = latest.current?.excluded.find((app) => !known.has(app.key));
			if (added) store.record("Excluded apps", () => run([{ op: "include", key: added.key }]));
		},
		include: async (key: string) => {
			if (await run([{ op: "include", key }])) store.say("It can be suggested again");
		},
		clear: async () => {
			if (await run([{ op: "clear" }])) store.say("Usage history cleared");
		}
	};
}

export const useServices = (store: Store) => ({
	autostart: useAutostart(store),
	search: useSearchShortcut(store),
	clipboardKey: useClipboardShortcut(store),
	clipboard: useClipboardService(store),
	usage: useUsage(store)
});
export type Services = ReturnType<typeof useServices>;
