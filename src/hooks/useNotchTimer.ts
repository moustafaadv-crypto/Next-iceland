import { useCallback, useEffect, useRef, useState } from "react";
import { prepareChime } from "../timerChime";
import {
	BREAK_NAME,
	endedBefore,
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
	type SharedTimer
} from "../timer";
import { useNotchShared } from "./useLeadNotch";

const LAST_LENGTH = "bloom-timer-last-duration";
const storedLength = () => {
	const seconds = parseInt(localStorage.getItem(LAST_LENGTH) || "", 10);
	return Number.isFinite(seconds) && seconds > 0 ? seconds * 1000 : 25 * MINUTE;
};

/**
 * One timer or one stopwatch at a time, the same one in every Notch window.
 * Starting one while the other runs, or a new timer over a running one, waits
 * in `asking` for an answer, in the window where it was asked.
 */
export function useNotchTimer(onDone: () => void) {
	const [asking, setAsking] = useState<{ run: () => void } | null>(null);
	/** The end that has been announced here; each window does it once. */
	const [announced, setAnnounced] = useState<number | null>(null);
	const announcedRef = useRef<number | null>(null);
	const announce = (end: number | null) => {
		announcedRef.current = end;
		setAnnounced(end);
	};
	const shared = useNotchShared<SharedTimer>(
		"timer",
		true,
		() => ({ timer: null, stopwatch: null, length: storedLength() }),
		(next) => {
			// The question was about what ran before.
			setAsking(null);
			if (endedBefore(next.timer, Date.now())) announce(next.timer?.endsAt ?? null);
		}
	);
	const { get, set } = shared;
	const { timer, stopwatch, length: lastLength } = shared.value;
	const change = (next: Partial<SharedTimer>) => set({ ...get(), ...next });
	const onDoneRef = useRef(onDone);
	onDoneRef.current = onDone;

	const end = timer?.endsAt ?? null;
	const done = end !== null && announced === end;
	useEffect(() => {
		if (end === null || done) return;
		// Checked against the clock each second: one long timeout runs late
		// after the PC has slept.
		const check = () => {
			if (Date.now() < end || announcedRef.current === end) return;
			announce(end);
			onDoneRef.current();
		};
		const tick = window.setInterval(check, 1000);
		const exact = window.setTimeout(check, Math.max(0, end - Date.now()) + 5);
		return () => {
			window.clearInterval(tick);
			window.clearTimeout(exact);
		};
	}, [end, done]);

	const run = (length: number, name: string, remember: boolean) => {
		prepareChime();
		const next = startedTimer(length, Date.now(), name);
		setAsking(null);
		change({ timer: next, stopwatch: null, ...(remember ? { length: next.total } : {}) });
		if (remember) localStorage.setItem(LAST_LENGTH, String(Math.round(next.total / 1000)));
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
		setAsking(null);
		set({ ...get(), timer: null, stopwatch: null });
	}, [get, set]);

	return {
		timer,
		stopwatch,
		done,
		lastLength,
		asking: asking !== null,
		start: (length: number, name = "") => orAsk(() => run(length, name, true)),
		/** The length the next timer starts with. */
		setLength: (length: number) => change({ length }),
		startStopwatch: () =>
			orAsk(() => {
				setAsking(null);
				change({ timer: null, stopwatch: startedStopwatch(Date.now()) });
			}),
		answer: (replace: boolean) => {
			if (replace) asking?.run();
			else setAsking(null);
		},
		/** Pauses or resumes whichever is running. */
		toggle: () => {
			if (timer && !done) {
				prepareChime();
				change({ timer: toggledTimer(timer, Date.now()) });
			} else if (stopwatch) change({ stopwatch: toggledStopwatch(stopwatch, Date.now()) });
		},
		addMinutes: (minutes: number) => {
			const now = Date.now();
			if (timer && !timerDone(timer, now))
				change({ timer: withTimeLeft(timer, timerLeft(timer, now) + minutes * MINUTE, now) });
		},
		turn: (direction: 1 | -1) => {
			const now = Date.now();
			if (!timer) change({ length: turnedMinutes(get().length, direction) });
			else if (!done && !timerDone(timer, now))
				change({
					timer: withTimeLeft(timer, turnedMinutes(timerLeft(timer, now), direction), now)
				});
		},
		lap: () => {
			if (stopwatch) change({ stopwatch: withLap(stopwatch, Date.now()) });
		},
		takeBreak: () => run(5 * MINUTE, BREAK_NAME, false),
		fiveMore: () => run(5 * MINUTE, timer?.name ?? "", false),
		clear
	};
}
export type NotchTimer = ReturnType<typeof useNotchTimer>;
