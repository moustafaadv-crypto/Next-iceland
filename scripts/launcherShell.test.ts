import { expect, test } from "bun:test";
import { canFocusSession, currentGeneration, shouldDismiss } from "../src/launcher-shell/session";
test("only positive safe generation tokens are accepted", () => {
	for (const value of [
		undefined,
		null,
		"1",
		0,
		-1,
		NaN,
		Infinity,
		1.5,
		Number.MAX_SAFE_INTEGER + 1
	])
		expect(currentGeneration(value)).toBeNull();
	expect(currentGeneration(3)).toBe(3);
});
test("stale, unmounted or unfocused callbacks cannot refocus input", () => {
	expect(canFocusSession(3, 3, true, true)).toBe(true);
	expect(canFocusSession(3, 2, true, true)).toBe(false);
	expect(canFocusSession(3, 3, false, true)).toBe(false);
	expect(canFocusSession(3, 3, true, false)).toBe(false);
});
test("Escape does not dismiss during composition or repeated keydown", () => {
	expect(shouldDismiss("Escape", false, false)).toBe(true);
	expect(shouldDismiss("Escape", true, false)).toBe(false);
	expect(shouldDismiss("Escape", false, true)).toBe(false);
	expect(shouldDismiss("Enter", false, false)).toBe(false);
});
