/**
 * The Notch's timer and stopwatch, as moments rather than counters: the time
 * shown is worked out from the clock, so a sleeping PC or a slow page cannot
 * make it drift.
 */
export interface TimerRun {
	/** When it ends while running; what is left while paused. */
	endsAt: number | null;
	left: number;
	total: number;
	name: string;
}
export interface StopwatchRun {
	/** Null while paused. */
	startedAt: number | null;
	before: number;
	/** Length of each lap, oldest first. */
	laps: number[];
}

/** What all Notch windows share. Whether it is done each reads off the clock. */
export interface SharedTimer {
	timer: TimerRun | null;
	stopwatch: StopwatchRun | null;
	/** The length the next timer starts with. */
	length: number;
}

export const MINUTE = 60_000;
export const MAX_TIMER = 180 * MINUTE;
export const LAST_MINUTE = MINUTE;
export const BREAK_NAME = "Break";
export const TIMER_PRESETS = [5, 15, 25, 50] as const;

export function startedTimer(length: number, now: number, name = ""): TimerRun {
	const total = Math.max(1000, Math.min(MAX_TIMER, length));
	return { endsAt: now + total, left: total, total, name: name.trim() };
}
export const timerLeft = (timer: TimerRun, now: number) =>
	timer.endsAt === null ? timer.left : timer.endsAt - now;
export const timerDone = (timer: TimerRun, now: number) => timerLeft(timer, now) <= 0;

/**
 * A timer that ended a while before this window heard of it was announced by
 * the others already; the small allowance is for one that ends on the way.
 */
export const endedBefore = (timer: TimerRun | null, now: number) =>
	timer !== null && timerLeft(timer, now) < -2000;

export function toggledTimer(timer: TimerRun, now: number): TimerRun {
	return timer.endsAt === null
		? { ...timer, endsAt: now + timer.left }
		: { ...timer, endsAt: null, left: Math.max(0, timer.endsAt - now) };
}
/** Sets what is left; turning the wheel lands on whole minutes. */
export function withTimeLeft(timer: TimerRun, left: number, now: number): TimerRun {
	const kept = Math.max(MINUTE, Math.min(MAX_TIMER, left));
	return {
		...timer,
		left: kept,
		endsAt: timer.endsAt === null ? null : now + kept,
		total: Math.max(timer.total, kept)
	};
}
export const turnedMinutes = (left: number, direction: 1 | -1) =>
	Math.max(1, Math.min(180, Math.round(left / MINUTE) + direction)) * MINUTE;

export const startedStopwatch = (now: number): StopwatchRun => ({
	startedAt: now,
	before: 0,
	laps: []
});
export const elapsed = (watch: StopwatchRun, now: number) =>
	watch.before + (watch.startedAt === null ? 0 : Math.max(0, now - watch.startedAt));
export function toggledStopwatch(watch: StopwatchRun, now: number): StopwatchRun {
	return watch.startedAt === null
		? { ...watch, startedAt: now }
		: { ...watch, startedAt: null, before: elapsed(watch, now) };
}
export function withLap(watch: StopwatchRun, now: number): StopwatchRun {
	const lap = elapsed(watch, now) - watch.laps.reduce((sum, length) => sum + length, 0);
	return lap <= 0 ? watch : { ...watch, laps: [...watch.laps, lap] };
}
export interface LapRow {
	number: number;
	length: number;
	total: number;
	fastest: boolean;
}
/** Newest first; one lap alone is not the fastest of anything. */
export function lapRows(laps: number[]): LapRow[] {
	const best = laps.length > 1 ? laps.indexOf(Math.min(...laps)) : -1;
	let total = 0;
	return laps
		.map((length, index) => {
			total += length;
			return { number: index + 1, length, total, fastest: index === best };
		})
		.reverse();
}

/** "25:00", "1:02:03"; whole seconds, rounded the way the caller asks. */
export function formatClock(ms: number, round: "up" | "down" = "down"): string {
	const seconds = Math.max(0, round === "up" ? Math.ceil(ms / 1000) : Math.floor(ms / 1000));
	const two = (value: number) => String(value).padStart(2, "0");
	const hours = Math.floor(seconds / 3600);
	const minutes = Math.floor(seconds / 60) % 60;
	return hours
		? `${hours}:${two(minutes)}:${two(seconds % 60)}`
		: `${minutes}:${two(seconds % 60)}`;
}
export const lapsAsText = (laps: number[]) =>
	[
		...laps.map((length, index) => `Lap ${index + 1}: ${formatClock(length)}`),
		`Total: ${formatClock(laps.reduce((sum, length) => sum + length, 0))}`
	].join("\n");

/** A typed length: "25" is minutes, "1:30" minutes and seconds. */
export function typedLength(text: string): number | null {
	// Arabic keyboards type ٠-٩ and Persian ones ۰-۹.
	const plain = text
		.trim()
		.replace(/[٠-٩]/g, (digit) => String(digit.charCodeAt(0) - 0x660))
		.replace(/[۰-۹]/g, (digit) => String(digit.charCodeAt(0) - 0x6f0));
	const parts = /^(\d{1,3})(?::([0-5]?\d))?$/.exec(plain);
	if (!parts) return null;
	const length = (Number(parts[1]) * 60 + Number(parts[2] ?? 0)) * 1000;
	return length > 0 && length <= MAX_TIMER ? length : null;
}
