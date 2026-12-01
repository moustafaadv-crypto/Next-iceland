import { expect, test } from "bun:test";
import {
	acceptHotkeyStatus,
	DEFAULT_HOTKEY,
	hotkeyStatusText,
	hotkeyToggleEnabled
} from "../src/settings/hotkeyStatus";
import type { HotkeyStatus } from "../src/settings/hotkeyStatus";
const status = (values: Partial<HotkeyStatus> = {}): HotkeyStatus => ({
	config: { enabled: false, shortcut: DEFAULT_HOTKEY },
	active_shortcut: null,
	registered: false,
	cleanup_pending: 0,
	activations: 0,
	error: null,
	running: true,
	pending: false,
	revision: 1,
	...values
});
test("configured opt-in and a conflict never imply an active registration", () => {
	expect(
		hotkeyStatusText(
			status({ config: { enabled: true, shortcut: DEFAULT_HOTKEY }, error: "conflict" })
		)
	).toContain("Not registered");
	expect(hotkeyStatusText(status({ registered: true, active_shortcut: null }))).not.toContain(
		"Registered:"
	);
});
test("external conflicts show the actual old registration, not the requested chord", () => {
	const value = status({
		config: { enabled: true, shortcut: "Alt+P" },
		registered: true,
		active_shortcut: DEFAULT_HOTKEY,
		error: "conflict"
	});
	expect(hotkeyStatusText(value)).toBe(`Registered: ${DEFAULT_HOTKEY}`);
});
test("cleanup uncertainty and stopped workers cannot appear as normally active", () => {
	expect(
		hotkeyStatusText(
			status({ registered: true, active_shortcut: DEFAULT_HOTKEY, cleanup_pending: 1 })
		)
	).toContain("could not be released");
	expect(
		hotkeyStatusText(status({ registered: true, active_shortcut: DEFAULT_HOTKEY, running: false }))
	).toContain("not running");
});
test("late status responses cannot overwrite a newer registration event", () => {
	expect(acceptHotkeyStatus(status({ revision: 3 }), status({ revision: 2 }))).toBe(false);
	expect(acceptHotkeyStatus(null, status())).toBe(true);
	expect(acceptHotkeyStatus(status(), status({ revision: 2 }))).toBe(true);
});

test("a retained live binding remains switchable off after invalid external settings", () => {
	expect(
		hotkeyToggleEnabled(status({ config: null, registered: true, active_shortcut: DEFAULT_HOTKEY }))
	).toBe(true);
	expect(hotkeyToggleEnabled(status())).toBe(false);
});
