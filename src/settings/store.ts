import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { emit, listen } from "@tauri-apps/api/event";
import { mirrorSetting } from "../hooks/settingsEvents";
import { reloadIfMirrorWasStale } from "../hooks/settingsMirror";
import { REVEAL_EVENT, surfacesFor } from "../surfaceEvents";
import { waitForPendingSaves } from "./pendingSaves";
import { LOOK_KEYS, type Patch, read } from "./values";

export interface Toast {
	text: string;
	undo: boolean;
}
interface Step {
	label: string;
	undo: () => unknown;
}
const UNDO_MS = 5000;
const TOAST_MS = 2800;
const ERROR_KEY = "bloom-settings-save-error-detail";

/**
 * The saved settings as text, one way to change them, and the way back.
 * The file write is authoritative: the surfaces move when it is confirmed.
 */
export function useStore() {
	const [values, setValues] = useState<Record<string, string>>({});
	const latest = useRef(values);
	const opened = useRef<Record<string, string>>({});
	const [loaded, setLoaded] = useState(false);
	const [loadError, setLoadError] = useState(false);
	const [saveError, setSaveError] = useState(() => sessionStorage.getItem(ERROR_KEY));
	const [toast, setToast] = useState<Toast | null>(null);
	const toastTimer = useRef<number | undefined>(undefined);
	const steps = useRef<Step[]>([]);
	const waiting = useRef(new Map<string, string | null>());
	const queue = useRef<Promise<void>>(Promise.resolve());
	const failed = useRef(false);
	const comparing = useRef(false);

	const put = useCallback((patch: Patch) => {
		const next = { ...latest.current };
		for (const [key, value] of Object.entries(patch)) {
			if (value === null) delete next[key];
			else next[key] = value;
		}
		latest.current = next;
		setValues(next);
	}, []);
	const get = useCallback((key: string) => latest.current[key] ?? null, []);

	const say = useCallback((text: string, undo = false) => {
		window.clearTimeout(toastTimer.current);
		setToast({ text, undo });
		toastTimer.current = window.setTimeout(() => setToast(null), undo ? UNDO_MS : TOAST_MS);
	}, []);

	// A value still waiting is replaced, so a dragged slider never leaves a
	// long line of old writes behind it.
	const save = useCallback((patch: Patch) => {
		const idle = waiting.current.size === 0;
		for (const [key, value] of Object.entries(patch)) waiting.current.set(key, value);
		if (!idle) return;
		queue.current = queue.current.then(async () => {
			while (waiting.current.size > 0 && !failed.current) {
				const [key, value] = waiting.current.entries().next().value!;
				try {
					await invoke("save_setting", { key, value });
				} catch (error) {
					// Show what is really saved instead of what was hoped for.
					failed.current = true;
					sessionStorage.setItem(ERROR_KEY, String(error));
					setSaveError(String(error));
					window.setTimeout(() => window.location.reload(), 0);
					return;
				}
				mirrorSetting(key, value);
				if (waiting.current.get(key) === value) waiting.current.delete(key);
			}
		});
	}, []);
	const flush = useCallback(async () => {
		await waitForPendingSaves(() => queue.current);
		return !failed.current;
	}, []);

	const lastReveal = useRef(0);
	const reveal = useCallback((keys: readonly string[]) => {
		const surfaces = surfacesFor(keys);
		const now = Date.now();
		if (surfaces.length === 0 || now - lastReveal.current < 400) return;
		lastReveal.current = now;
		void emit(REVEAL_EVENT, surfaces).catch(() => {});
	}, []);

	/** Shows and saves now, without a step to undo: a slider while it moves. */
	const live = useCallback(
		(patch: Patch) => {
			put(patch);
			save(patch);
			reveal(Object.keys(patch));
		},
		[put, save, reveal]
	);
	const record = useCallback(
		(label: string, undo: Step["undo"]) => {
			steps.current.push({ label, undo });
			say(`${label} changed`, true);
		},
		[say]
	);
	const now = useCallback(
		(keys: string[]): Patch => Object.fromEntries(keys.map((key) => [key, get(key)])),
		[get]
	);
	const change = useCallback(
		(label: string, patch: Patch) => {
			const keys = Object.keys(patch).filter((key) => patch[key] !== get(key));
			if (keys.length === 0) return;
			const before = now(keys);
			live(patch);
			record(label, () => live(before));
		},
		[get, now, live, record]
	);
	const undo = useCallback(async () => {
		const step = steps.current.pop();
		if (!step) return say("Nothing to undo");
		await step.undo();
		say(`${step.label} is back`);
	}, [say]);

	/** The look Settings opened with, on every surface, while the button is held. */
	const compare = useCallback((on: boolean) => {
		if (comparing.current === on) return;
		comparing.current = true;
		const from = on ? opened.current : latest.current;
		void Promise.all(
			LOOK_KEYS.map((key) =>
				emit("settings-changed", { key, value: from[key] ?? null }).catch(() => {})
			)
		).then(() => {
			// The last of our own events may still be on its way back.
			if (!on) window.setTimeout(() => (comparing.current = false), 100);
		});
		if (on) void emit(REVEAL_EVENT, ["notch", "dock", "volume"]).catch(() => {});
	}, []);

	const load = useCallback(async () => {
		try {
			const saved = await invoke<Record<string, unknown>>("load_settings");
			if (await reloadIfMirrorWasStale(saved)) return;
			const next: Record<string, string> = {};
			for (const [key, value] of Object.entries(saved ?? {}))
				if (key.startsWith("bloom-") && value != null) next[key] = String(value);
			latest.current = next;
			setValues(next);
			setLoadError(false);
			return next;
		} catch (error) {
			console.error("Settings did not load:", error);
			setLoadError(true);
			return null;
		}
	}, []);
	useEffect(() => {
		let alive = true;
		void load().then((saved) => {
			if (!alive || saved === undefined) return;
			opened.current = saved ?? {};
			setLoaded(true);
		});
		const outside = ({ payload }: { payload: { key: string; value: unknown } }) => {
			const { key, value } = payload;
			if (!alive || comparing.current || waiting.current.has(key)) return;
			if (!key.startsWith("bloom-")) return;
			const next = value == null ? null : String(value);
			if (next !== get(key)) put({ [key]: next });
			mirrorSetting(key, value);
		};
		const stops = ["settings-changed", "settings-external-changed"].map((name) =>
			listen<{ key: string; value: unknown }>(name, outside)
		);
		return () => {
			alive = false;
			window.clearTimeout(toastTimer.current);
			stops.forEach((stop) => void stop.then((off) => off()));
		};
	}, [load, put, get]);

	return useMemo(
		() => ({
			values,
			get: (key: string) => values[key] ?? null,
			value: (key: string) => read((k) => values[k] ?? null, key),
			loaded,
			loadError,
			reload: async () => {
				steps.current = [];
				await load();
			},
			saveError,
			dismissSaveError: () => {
				sessionStorage.removeItem(ERROR_KEY);
				setSaveError(null);
			},
			toast,
			say,
			change,
			live,
			now,
			record,
			undo,
			flush,
			compare
		}),
		[
			values,
			loaded,
			loadError,
			saveError,
			toast,
			load,
			say,
			change,
			live,
			now,
			record,
			undo,
			flush,
			compare
		]
	);
}
export type Store = ReturnType<typeof useStore>;
