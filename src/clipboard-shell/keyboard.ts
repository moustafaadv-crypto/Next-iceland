// Shared by Apps and Clipboard; preserve nonempty editing, selected text and IME.
export function canSwitchSurface(
	target: EventTarget | null,
	search: HTMLInputElement | null,
	composing = false
) {
	if (composing) return false;
	const element = target as HTMLElement | null;
	if (element === search && search?.value.length === 0) return true;
	if (element?.isContentEditable || element?.tagName === "INPUT" || element?.tagName === "TEXTAREA")
		return false;
	return !window.getSelection()?.toString();
}
export function recencyItems<T extends { id: number; recency?: number; timestamp?: number }>(
	items: readonly T[]
): T[] {
	return [...items].sort(
		(a, b) => (b.recency ?? b.timestamp ?? 0) - (a.recency ?? a.timestamp ?? 0) || b.id - a.id
	);
}
