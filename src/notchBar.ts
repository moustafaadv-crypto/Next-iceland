/** Widths of the closed Notch's items, in CSS px, from the look in NotchParts.css. */
export interface BarContents {
	clock24h: boolean;
	left: "none" | "weather" | "timer" | "stopwatch" | "music";
	keyboard: boolean;
	battery: boolean;
	/** The percentage, or the minutes left, beside the battery. */
	batteryText: boolean;
	bluetooth: boolean;
}

export const BAR_PADDING = 8;
export const BAR_GAP = 4;
const LEFT = { none: 0, weather: 60, timer: 74, stopwatch: 74, music: 138 };

/** Room beside the clock is the same on both sides, so the clock is centred. */
export const barWidth = (clock: number, left: number, right: number) =>
	Math.ceil(clock + 2 * (Math.max(left, right) + BAR_GAP + BAR_PADDING));

export function restingBarWidth(bar: BarContents): number {
	const right =
		(bar.keyboard ? 32 : 0) +
		(bar.battery ? 36 + (bar.batteryText ? 30 : 0) : 0) +
		(bar.bluetooth ? 21 : 0);
	return Math.max(140, barWidth(bar.clock24h ? 54 : 78, LEFT[bar.left], right));
}

/** One line of news in the closed Notch. */
export interface Notice {
	id: string;
	tone: "good" | "danger" | "plain";
	icon: "check" | "dock" | "bolt" | "battery" | "wifi" | "wifi-off" | "update";
	text: string;
	action?: { label: string; run: () => void };
}
export const NOTICE_MS = 5000;
export const SHORT_NOTICE_MS = 2500;
export const noticeWidth = (notice: Notice) =>
	Math.min(
		360,
		Math.max(
			200,
			60 + notice.text.length * 7.5 + (notice.action ? 28 + notice.action.label.length * 7 : 0)
		)
	);

/** The bar items with a right-click menu. */
export type BarMenu =
	| "battery"
	| "timer"
	| "stopwatch"
	| "music"
	| "weather"
	| "keyboard"
	| "clock"
	| "bluetooth";
export const MENU_WIDTH = 340;
/** From the fixed sizes of .bar-menu in NotchParts.css, clock row included. */
export const menuHeight = (rows: number, primary: boolean) =>
	36 + 8 + 30 + (primary ? 40 : 0) + rows * 34 + 40 + 16;
