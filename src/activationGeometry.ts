/** Stable reveal metadata, independent of rendered/input/animation bounds. */
export interface ActivationReport {
	viewportWidth: number;
	viewportHeight: number;
	pixelRatio: number;
	spans: { x: number; width: number }[];
	layout: string;
}
export function centeredActivationSpan(viewport: number, width: number) {
	if (!Number.isFinite(viewport) || viewport <= 0 || !Number.isFinite(width) || width <= 0)
		return null;
	const bounded = Math.min(viewport, width);
	return { x: (viewport - bounded) / 2, width: bounded };
}
export function restingNotchWidth(
	clockTrim: number,
	indicatorWidth: number,
	keyboard: boolean,
	music: boolean,
	visualizerPlaying: boolean,
	albumArt: boolean
) {
	return (
		140 -
		clockTrim +
		indicatorWidth * 2 +
		(keyboard ? 28 : 0) +
		(music ? (visualizerPlaying ? 30 : 0) + (albumArt ? 30 : 0) : 0)
	);
}
export function activationReport(
	width: number,
	enabled: boolean,
	layout: string
): ActivationReport {
	const span = centeredActivationSpan(window.innerWidth, width);
	return {
		viewportWidth: window.innerWidth,
		viewportHeight: window.innerHeight,
		pixelRatio: window.devicePixelRatio,
		spans: enabled && span ? [span] : [],
		layout
	};
}
/** Metadata rides the existing rect IPC only when its stable inputs change. */
export function changedActivation(previous: { current: string }, report: ActivationReport) {
	const signature = JSON.stringify(report);
	if (signature === previous.current) return undefined;
	previous.current = signature;
	return report;
}
