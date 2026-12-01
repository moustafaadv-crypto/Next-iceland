export interface HotkeyConfig {
	enabled: boolean;
	shortcut: string;
}
export interface HotkeyStatus {
	config: HotkeyConfig | null;
	active_shortcut: string | null;
	registered: boolean;
	cleanup_pending: number;
	activations: number;
	error: string | null;
	running: boolean;
	pending: boolean;
	revision: number;
}

export const DEFAULT_HOTKEY = "Ctrl+Shift+Space";

export function hotkeyToggleEnabled(status: HotkeyStatus | null): boolean {
	return !!(status?.registered || status?.config?.enabled);
}

export function acceptHotkeyStatus(current: HotkeyStatus | null, incoming: HotkeyStatus): boolean {
	return current === null || incoming.revision >= current.revision;
}

export function hotkeyStatusText(status: HotkeyStatus): string {
	if (status.cleanup_pending) return "Some shortcuts could not be released. Restart Bloom Next.";
	if (!status.running) return "Hotkey service is not running.";
	if (status.registered && status.active_shortcut) return `Registered: ${status.active_shortcut}`;
	if (status.config === null) return "Saved shortcut configuration is invalid.";
	return status.config.enabled
		? "Not registered — check the error below."
		: "Disabled — no shortcut is registered.";
}
