import { useCallback, useEffect, useRef, useState } from "react";
import { prepareChime } from "../timerChime";
import {
	BREAK_NAME,
	MINUTE,
	startedStopwatch,
	startedTimer,
	timerDone,
	timerLeft,
	toggledStopwatch,
	toggledTimer,
	turnedMinutes,
	withLap,
	withTimeLeft,
	type StopwatchRun,
	type TimerRun
} from "../timer";

const LAST_LENGTH = "bloom-timer-last-duration";
const storedLength = () => {
	const seconds = parseInt(localStorage.getItem(LAST_LENGTH) || "", 10);
	return Number.isFinite(seconds) && seconds > 0 ? seconds * 1000 : 25 * MINUTE;
};

/**
 * One timer or one stopwatch at a time. Starting one while the other runs, or
 * a new timer over a running one, waits in `asking` for an answer.
 */
export function useNotchTimer(onDone: () => void) {
	const [timer, setTimer] = useState<TimerRun | null>(null);
	const [stopwatch, setStopwatch] = useState<StopwatchRun | null>(null);
	const [done, setDone] = useState(false);
	const [lastLength, setLastLength] = useState(storedLength);
	const [asking, setAsking] = useState<{ run: () => void } | null>(null);
	const onDoneRef = useRef(onDone);
	onDoneRef.current = onDone;

	const endsAt = done ? null : (timer?.endsAt ?? null);
	useEffect(() => {
		if (endsAt === null) return;
		// Checked against the clock each second: one long timeout runs late
		// after the PC has slept.
		const check = () => {
			if (Date.now() < endsAt) return;
			setDone(true);
			onDoneRef.current();
		};
		const tick = window.setInterval(check, 1000);
		const exact = window.setTimeout(check, Math.max(0, endsAt - Date.now()) + 5);
		return () => {
			window.clearInterval(tick);
			window.clearTimeout(exact);
		};
	}, [endsAt]);

	const run = (length: number, name: string, remember: boolean) => {
		prepareChime();
		const next = startedTimer(length, Date.now(), name);
		setTimer(next);
		setStopwatch(null);
		setDone(false);
		setAsking(null);
		if (!remember) return;
		setLastLength(next.total);
		localStorage.setItem(LAST_LENGTH, String(Math.round(next.total / 1000)));
	};
	const busy = (timer !== null && !done) || stopwatch !== null;
	/** True when it started at once, false when an answer is needed first. */
	const orAsk = (action: () => void) => {
		if (!busy) {
			action();
			return true;
		}
		setAsking({ run: action });
		return false;
	};

	const clear = useCallback(() => {
		setTimer(null);
		setStopwatch(null);
		setDone(false);
		setAsking(null);
	}, []);

	return {
		timer,
		stopwatch,
		done,
		lastLength,
		asking: asking !== null,
		start: (length: number, name = "") => orAsk(() => run(length, name, true)),
		/** The length the next timer starts with. */
		setLength: setLastLength,
		startStopwatch: () =>
			orAsk(() => {
				clear();
				setStopwatch(startedStopwatch(Date.now()));
			}),
		answer: (replace: boolean) => {
			if (replace) asking?.run();
			else setAsking(null);
		},
		/** Pauses or resumes whichever is running. */
		toggle: () => {
			if (timer && !done) {
				prepareChime();
				setTimer(toggledTimer(timer, Date.now()));
			} else if (stopwatch) setStopwatch(toggledStopwatch(stopwatch, Date.now()));
		},
		addMinutes: (minutes: number) => {
			const now = Date.now();
			if (timer && !timerDone(timer, now))
				setTimer(withTimeLeft(timer, timerLeft(timer, now) + minutes * MINUTE, now));
		},
		turn: (direction: 1 | -1) => {
			const now = Date.now();
			if (!timer) {
				setLastLength((length) => turnedMinutes(length, direction));
			} else if (!done && !timerDone(timer, now))
				setTimer(withTimeLeft(timer, turnedMinutes(timerLeft(timer, now), direction), now));
		},
		lap: () => {
			if (stopwatch) setStopwatch(withLap(stopwatch, Date.now()));
		},
		takeBreak: () => run(5 * MINUTE, BREAK_NAME, false),
		fiveMore: () => run(5 * MINUTE, timer?.name ?? "", false),
		clear
	};
}
export type NotchTimer = ReturnType<typeof useNotchTimer>;
