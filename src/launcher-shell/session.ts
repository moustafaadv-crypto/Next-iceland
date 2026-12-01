export function currentGeneration(value: unknown): number | null {
	return typeof value === "number" && Number.isSafeInteger(value) && value > 0 ? value : null;
}

export function canFocusSession(
	session: number,
	notification: unknown,
	alive: boolean,
	focused: boolean
): boolean {
	return alive && focused && currentGeneration(notification) === session;
}

export function shouldDismiss(key: string, composing: boolean, repeated: boolean): boolean {
	return key === "Escape" && !composing && !repeated;
}
