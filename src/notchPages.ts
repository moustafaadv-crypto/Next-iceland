/** Pages the open Notch moves between, in the order of their icons. */
export const NOTCH_PAGES = ["home", "calendar", "command-center", "devices", "shelf"] as const;
export type NotchPage = (typeof NOTCH_PAGES)[number];

/** The clock row, the same height on every page. */
export const BAR_HEIGHT = 36;
/** Height the page icons add between the clock row and every page. */
export const NOTCH_NAV_HEIGHT = 42;
export const HOME_WIDTH = 456;
/** Clock row, padding and one row of cards. */
export const HOME_HEIGHT = 176;
/** The Notch window is 420px tall; the rest is room for the shadow. */
const TALLEST_NOTCH = 410;

export const asNotchPage = (value: unknown): NotchPage | null =>
	NOTCH_PAGES.includes(value as NotchPage) ? (value as NotchPage) : null;

/** The page one step away among those turned on, wrapping at both ends. */
export function nextPage(
	pages: readonly NotchPage[],
	current: NotchPage,
	direction: 1 | -1
): NotchPage {
	const index = pages.indexOf(current);
	if (index === -1) return pages[0] ?? "home";
	return pages[(index + direction + pages.length) % pages.length];
}

/**
 * The chosen card size, held back only where the page would leave the window.
 * The top `fixed` px (clock row and page icons) do not grow with it.
 */
export function fittingScale(scale: number, height: number, fixed = 0): number {
	return Math.min(scale, (TALLEST_NOTCH - fixed) / (height - fixed));
}

export type HomeCard = "music" | "timer" | "presets" | "shelf";

/** Only what is in use gets a card; with nothing in use, timers to start. */
export function homeCards(music: boolean, timer: boolean, files: number): HomeCard[] {
	const cards: HomeCard[] = [];
	if (music) cards.push("music");
	cards.push(timer || music || files > 0 ? "timer" : "presets");
	if (files > 0) cards.push("shelf");
	return cards;
}
