import { useEffect, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { asUnits, readUnits, UNITS_KEY, UNIT_KEYS, type Units } from "../units";
import { mirrorSetting } from "./settingsEvents";

// What Windows said last time, so the first frame is already right.
const CACHE = "windows-units";
const cached = () => {
	try {
		return asUnits(JSON.parse(localStorage.getItem(CACHE) ?? "null"));
	} catch {
		return null;
	}
};
const local = (key: string) => localStorage.getItem(key);

export function useUnits(): Units {
	const [units, setUnits] = useState(() => readUnits(local, cached()));
	useEffect(() => {
		let alive = true;
		let windows = cached();
		const show = (get: (key: string) => string | null) => {
			const next = readUnits(get, windows);
			if (alive) setUnits((now) => (JSON.stringify(now) === JSON.stringify(next) ? now : next));
		};
		void Promise.all([
			invoke<unknown>("windows_units").catch(() => null),
			invoke<Record<string, unknown> | null>("load_settings").catch(() => null)
		]).then(([answer, settings]) => {
			windows = asUnits(answer) ?? windows;
			if (windows) localStorage.setItem(CACHE, JSON.stringify(windows));
			show((key) => (settings?.[key] == null ? local(key) : String(settings[key])));
		});
		const changed = ({ payload }: { payload: { key: string; value: unknown } }) => {
			if (payload.key !== UNITS_KEY && !(UNIT_KEYS as readonly string[]).includes(payload.key))
				return;
			mirrorSetting(payload.key, payload.value);
			show(local);
		};
		const stops = ["settings-changed", "settings-external-changed"].map((name) =>
			listen<{ key: string; value: unknown }>(name, changed)
		);
		return () => {
			alive = false;
			stops.forEach((stop) => void stop.then((off) => off()));
		};
	}, []);
	return units;
}
