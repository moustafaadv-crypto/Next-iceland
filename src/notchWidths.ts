export type NotchWidthMode = "resting" | "device" | "music";

export const notchWidthKey = (mode: NotchWidthMode) => `bloom-notch-width-${mode}`;

export function readNotchWidth(value: unknown): number {
	if (value == null || value === "") return 1;
	const width = Number(value);
	return Number.isFinite(width) ? Math.max(0.7, Math.min(1.5, width)) : 1;
}
