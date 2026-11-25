import { useEffect, useRef } from "react";
import { listen } from "@tauri-apps/api/event";
import { mirrorSetting } from "./settingsEvents";

export function convertSettingValue(value: any): any {
	if (value === "true") return true;
	if (value === "false") return false;
	if (typeof value === "string" && value.trim() !== "" && !isNaN(Number(value)))
		return Number(value);
	return value;
}

export interface SettingHandler {
	update: (value: any) => void;
	reset: () => void;
}

export type SettingsHandlers = Record<string, SettingHandler>;

export function settingHandler(update: (value: any) => void, reset: () => void): SettingHandler {
	return { update, reset };
}

export function settingState<T>(update: (value: T) => void, defaultValue: T): SettingHandler {
	return settingHandler(update, () => update(defaultValue));
}

export function applySettingEvent(handlers: SettingsHandlers, key: string, value: any) {
	mirrorSetting(key, value);

	const handler = handlers[key];
	if (!handler) return;

	if (value === null || value === undefined) {
		handler.reset();
		return;
	}

	handler.update(convertSettingValue(value));
}

export function listenForSettingChanges(getHandlers: () => SettingsHandlers) {
	const unlistenChanged = listen<{ key: string; value: any }>("settings-changed", (event) => {
		const { key, value } = event.payload;
		applySettingEvent(getHandlers(), key, value);
	});

	const unlistenExternal = listen<{ key: string; value: any }>(
		"settings-external-changed",
		(event) => {
			const { key, value } = event.payload;
			applySettingEvent(getHandlers(), key, value);
		}
	);

	return () => {
		unlistenChanged.then((unlisten) => unlisten());
		unlistenExternal.then((unlisten) => unlisten());
	};
}

/**
 * Centralized settings sync hook. Listens to:
 * - `settings-changed` — emitted by save_setting (bloom keys, native values)
 * - `settings-external-changed` — emitted by file watcher for external edits (bloom keys, string values)
 *
 * Both events use the same bloom-prefixed keys (e.g. "bloom-dock-enabled").
 * Values may pass through String() conversion in the frontend, producing
 * "true"/"false" strings — the hook auto-converts these to booleans.
 *
 * Uses a ref for handlers so listeners are registered once (not re-registered
 * on every render when a new object literal is passed).
 *
 * @param handlers - Map of bloom-prefixed key → update/reset subscription
 * @param deps - Optional additional dependency array
 */
export function useSettingsSync(handlers: SettingsHandlers, deps?: React.DependencyList) {
	const handlersRef = useRef(handlers);
	handlersRef.current = handlers;

	useEffect(() => {
		return listenForSettingChanges(() => handlersRef.current);
		// eslint-disable-next-line react-hooks/exhaustive-deps
	}, deps ?? []);
}
