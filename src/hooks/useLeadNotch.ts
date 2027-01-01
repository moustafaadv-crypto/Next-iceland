import { useCallback, useEffect, useRef, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { emit, listen } from "@tauri-apps/api/event";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { selectedDisplay } from "../displays";

const DISPLAYS_KEY = "bloom-notch-displays";
const COUNT_MS = 3000;
const SETTLED_MS = 2000;

/** The display a Notch window belongs to, or null for any other window. */
export function notchDisplay(label: string): number | null {
	if (label === "main") return 1;
	if (label === "main-secondary") return 2;
	const index = Number(/^main-display-(\d+)$/.exec(label)?.[1]);
	return index >= 3 ? index : null;
}

/**
 * The display whose Notch speaks for all of them: the lowest selected one that
 * is connected. With none of them connected it is display 1, so there is
 * always exactly one.
 */
export function leadDisplay(setting: string, count: number): number {
	for (let index = 1; index <= count; index++) if (selectedDisplay(setting, index)) return index;
	return 1;
}

const storedDisplays = () => {
	try {
		return localStorage.getItem(DISPLAYS_KEY) || "primary";
	} catch {
		return "primary";
	}
};

/** True in exactly one Notch window, the one on the lowest selected display. */
export function useLeadNotch(): boolean {
	const [own] = useState(() => notchDisplay(getCurrentWindow().label));
	const [setting, setSetting] = useState(storedDisplays);
	// Until Windows answers every selected display counts as connected: for a
	// moment there may be no lead, never a hidden one that believes it is.
	const [count, setCount] = useState(16);

	useEffect(() => {
		if (own === null) return;
		let gone = false;
		const stored = (event: StorageEvent) => {
			if (event.key === DISPLAYS_KEY) setSetting(storedDisplays());
		};
		window.addEventListener("storage", stored);
		const changed = (event: { payload: { key: string; value: unknown } }) => {
			const { key, value } = event.payload;
			if (key === DISPLAYS_KEY) setSetting(value == null ? "primary" : String(value));
		};
		const listening = ["settings-changed", "settings-external-changed"].map((name) =>
			listen<{ key: string; value: unknown }>(name, changed)
		);
		// The mirror may be older than settings.json when Bloom has just started.
		invoke<Record<string, unknown> | null>("load_settings")
			.then((all) => {
				if (!gone && all?.[DISPLAYS_KEY] != null) setSetting(String(all[DISPLAYS_KEY]));
			})
			.catch(() => {});
		return () => {
			gone = true;
			window.removeEventListener("storage", stored);
			for (const one of listening) void one.then((stop) => stop()).catch(() => {});
		};
	}, [own]);

	// Display 1 is always there, so how many there are matters only without it.
	const counts = own !== null && !selectedDisplay(setting, 1);
	useEffect(() => {
		if (!counts) return;
		let gone = false;
		const ask = () =>
			invoke<number>("get_display_count").then(
				(found) => {
					if (!gone) setCount(Math.max(1, found));
				},
				() => {}
			);
		void ask();
		const timer = window.setInterval(ask, COUNT_MS);
		return () => {
			gone = true;
			window.clearInterval(timer);
		};
	}, [counts]);

	return own !== null && own === leadDisplay(setting, count);
}

export interface Stamped<T> {
	rev: number;
	by: string;
	value: T;
}
export type SharedMessage<T> = { from: string; state: Stamped<T> } | { from: string; ask: true };

/** The later change wins; of two made at once every window picks the same one. */
export const isNewer = (one: Stamped<unknown>, other: Stamped<unknown>) =>
	one.rev > other.rev || (one.rev === other.rev && one.by > other.by);

/**
 * One value that several windows hold together. Every change goes out whole
 * with a number above all those seen, so it does not matter in which order
 * messages land. What was heard is never sent on, which leaves no loops.
 */
export function sharedCell<T>(
	id: string,
	start: T,
	send: (message: SharedMessage<T>) => void,
	show: (value: T, heard: boolean) => void,
	/** False while this window is so new that it may know less than the others. */
	settled: () => boolean
) {
	let now: Stamped<T> = { rev: 0, by: "", value: start };
	return {
		get: () => now.value,
		set: (value: T) => {
			now = { rev: now.rev + 1, by: id, value };
			show(value, false);
			send({ from: id, state: now });
		},
		ask: () => send({ from: id, ask: true }),
		hear: (message: SharedMessage<T>) => {
			if (message.from === id) return;
			if ("ask" in message) {
				if (now.rev === 0) {
					if (!settled()) return;
					now = { ...now, rev: 1 };
				}
				send({ from: id, state: now });
			} else if (isNewer(message.state, now)) {
				now = message.state;
				show(now.value, true);
			}
		}
	};
}

/** `sharedCell` between the Notch windows. `heard` runs on another's change. */
export function useNotchShared<T>(
	name: string,
	active: boolean,
	start: () => T,
	heard: (value: T) => void
) {
	const [value, setValue] = useState(start);
	const heardRef = useRef(heard);
	heardRef.current = heard;
	const [cell] = useState(() => {
		const born = Date.now();
		return sharedCell<T>(
			`${getCurrentWindow().label}-${Math.random().toString(36).slice(2, 10)}`,
			value,
			(message) => {
				emit(`notch-shared-${name}`, message).catch((error) =>
					console.error(`[notch] sharing ${name} failed:`, error)
				);
			},
			(next, fromOther) => {
				setValue(() => next);
				if (fromOther) heardRef.current(next);
			},
			() => Date.now() - born > SETTLED_MS
		);
	});
	useEffect(() => {
		if (!active) return;
		let gone = false;
		const listening = listen<SharedMessage<T>>(`notch-shared-${name}`, (event) => {
			if (!gone) cell.hear(event.payload);
		});
		// Asked only once it can hear the answer.
		listening
			.then(() => {
				if (!gone) cell.ask();
			})
			.catch((error) => console.error(`[notch] sharing ${name} failed:`, error));
		return () => {
			gone = true;
			void listening.then((stop) => stop()).catch(() => {});
		};
	}, [active, cell, name]);
	const set = useCallback((next: T) => cell.set(next), [cell]);
	return { value, get: cell.get, set };
}
