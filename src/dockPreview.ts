export interface PreviewWindow {
	hwnd: number;
	title: string;
	image: string;
	unavailable?: boolean;
}

/** Preserve open-preview order and images; only remove closed identities and append new ones. */
export function reconcilePreviewWindows(
	previous: PreviewWindow[],
	windows: [number, string][]
): PreviewWindow[] {
	const titles = new Map(windows);
	const kept = previous
		.filter((window) => titles.has(window.hwnd))
		.map((window) => ({ ...window, title: titles.get(window.hwnd)! }));
	const existing = new Set(kept.map((window) => window.hwnd));
	return [
		...kept,
		...windows
			.filter(([hwnd]) => !existing.has(hwnd) && !!existing.add(hwnd))
			.map(([hwnd, title]) => ({ hwnd, title, image: "" }))
	];
}
