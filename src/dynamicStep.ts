import { sliderKeyValue } from "./keyboardInput";

/**
 * Volume and brightness steps: small while turning slowly or near the bottom,
 * where a step is felt most, and larger the faster the wheel turns.
 */
export interface StepOptions {
	/** Rising steps stop at 5, so a fast turn cannot make the sound jump. */
	gentleRise?: boolean;
	/** Turning down stops here; dragging or typing still goes below. */
	floor?: number;
}

type Pace = "exact" | "slow" | "normal" | "fast";

const STEPS: [number, Record<Pace, number>][] = [
	[10, { exact: 1, slow: 1, normal: 1, fast: 2 }],
	[30, { exact: 1, slow: 2, normal: 2, fast: 5 }],
	[Infinity, { exact: 1, slow: 2, normal: 5, fast: 10 }]
];

/** Large steps land on round numbers. */
const snap = (value: number, direction: number, step: number) =>
	direction > 0
		? Math.floor(value / step + 1e-6) * step + step
		: Math.ceil(value / step - 1e-6) * step - step;

export function createStepper({ gentleRise = false, floor = 0 }: StepOptions = {}) {
	let last = -Infinity;
	let turning = 0;
	let run = 0;
	let exact = 0;
	let rest = 0;

	const pace = (direction: number, time: number): Pace => {
		const gap = time - last;
		if (gap > 900) exact = run = 0;
		else if (turning && direction !== turning) {
			// Turning back means the number was passed: go one by one for a moment.
			exact = 4;
			run = 0;
		}
		run++;
		last = time;
		turning = direction;
		if (exact > 0) {
			exact--;
			return "exact";
		}
		if (run === 1 || gap > 180) return "slow";
		return gap < 45 ? "fast" : "normal";
	};

	const step = (value: number, direction: 1 | -1, time: number, one = false) => {
		const speed = pace(direction, time);
		const zone = direction > 0 ? value : value - 0.01;
		let size = one ? 1 : STEPS.find(([below]) => zone < below)![1][speed];
		if (gentleRise && direction > 0) size = Math.min(size, 5);
		const lowest = direction < 0 ? Math.min(value, floor) : 0;
		return Math.max(lowest, Math.min(100, snap(value, direction, size)));
	};

	return {
		step,
		/** Arrows follow the same steps; Home and End go to the ends. */
		key(
			value: number,
			event: Parameters<typeof sliderKeyValue>[0] & { shiftKey: boolean; timeStamp: number }
		): number | null {
			const next = sliderKeyValue(event, value, 1, 0, 100);
			if (next === null || event.key === "Home" || event.key === "End") return next;
			const up = event.key === "ArrowUp" || event.key === "ArrowRight";
			return step(value, up ? 1 : -1, event.timeStamp, event.shiftKey);
		},
		/** Null until a whole notch has turned. Touchpads send many small parts. */
		wheel(
			value: number,
			event: {
				deltaX: number;
				deltaY: number;
				deltaMode: number;
				shiftKey: boolean;
				timeStamp: number;
			}
		): number | null {
			// Windows turns Shift with the wheel into a sideways scroll.
			const raw = event.deltaY || event.deltaX;
			const delta = raw * (event.deltaMode === 1 ? 40 : event.deltaMode === 2 ? 120 : 1);
			let notches: number;
			if (Math.abs(delta) >= 80) {
				notches = Math.sign(delta) * Math.max(1, Math.round(Math.abs(delta) / 120));
				rest = 0;
			} else {
				if (rest * delta < 0) rest = 0;
				rest += delta;
				notches = Math.trunc(rest / 100);
				rest -= notches * 100;
			}
			if (notches === 0) return null;
			let next = value;
			for (let i = 0; i < Math.abs(notches); i++)
				next = step(next, notches > 0 ? -1 : 1, event.timeStamp + i, event.shiftKey);
			return next;
		}
	};
}
