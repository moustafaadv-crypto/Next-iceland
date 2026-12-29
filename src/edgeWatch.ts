/** Longer than this and the surface was wanted, not opened by mistake. */
const GLANCE_MS = 2500;
const WITHIN_MS = 10 * 60_000;
const TIMES = 4;

/**
 * Notices a surface that keeps opening by mistake: it came out at its edge and
 * went back unused, several times in a short while.
 */
export function createEdgeWatch() {
	let openedAt: number | null = null;
	let mistakes: number[] = [];
	return {
		opened(time: number) {
			openedAt = time;
		},
		/** Anything pressed or dragged there: it was wanted. */
		used() {
			openedAt = null;
			mistakes = [];
		},
		/** True once it is time to ask. */
		closed(time: number): boolean {
			if (openedAt === null) return false;
			const quick = time - openedAt <= GLANCE_MS;
			openedAt = null;
			if (!quick) return false;
			mistakes = [...mistakes.filter((at) => time - at < WITHIN_MS), time];
			if (mistakes.length < TIMES) return false;
			mistakes = [];
			return true;
		}
	};
}
