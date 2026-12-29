export interface PreviewWindow {
	hwnd: number;
	title: string;
	image: string;
	unavailable?: boolean;
	minimized?: boolean;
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

/** The window's own title: without the app's name, which its icon already
 * says, and with a browser's "and 5 more pages" as a number. */
export function windowTitle(title: string, app: string): { title: string; more: number } {
	const plain = title.replace(/[\u200b-\u200f\u202a-\u202e\u2066-\u2069]/g, "").trim();
	const parts = plain.split(/\s[-–—]\s/);
	const last = parts[parts.length - 1].toLowerCase();
	let name = plain;
	if (parts.length > 1 && last === app.trim().toLowerCase())
		name = plain.slice(0, plain.length - parts[parts.length - 1].length).replace(/\s[-–—]\s*$/, "");
	const pages = name.match(/^(.+) and (\d+) more (?:pages?|tabs?)(?:\s[-–—]\s.+)?$/i);
	if (pages) return { title: pages[1], more: Number(pages[2]) };
	return { title: name || app, more: 0 };
}

/** One flat colour: the app had nothing drawn, so its icon says more. */
export function isBlankPicture(pixels: Uint8ClampedArray): boolean {
	const low = [255, 255, 255];
	const high = [0, 0, 0];
	for (let i = 0; i < pixels.length; i += 4)
		for (let c = 0; c < 3; c++) {
			low[c] = Math.min(low[c], pixels[i + c]);
			high[c] = Math.max(high[c], pixels[i + c]);
		}
	return pixels.length > 0 && high.every((value, c) => value - low[c] <= 6);
}
