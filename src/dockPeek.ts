/** Rest on a card before its window shows in full. */
export const PEEK_DELAY = 400;

interface PeekHost {
	show: (hwnd: number) => void;
	hide: () => void;
}

/** Decides when a window is shown in full for the card under the pointer: the
 * first after a rest, the next ones at once, none after leaving. */
export function createWindowPeek(host: PeekHost) {
	let timer: ReturnType<typeof setTimeout> | undefined;
	let waiting: number | null = null;
	let shown: number | null = null;
	const forget = () => {
		clearTimeout(timer);
		waiting = null;
	};
	return {
		/** The pointer is on this window's card. */
		over(hwnd: number) {
			if (shown !== null) {
				if (shown === hwnd) return;
				shown = hwnd;
				host.show(hwnd);
			} else if (waiting !== hwnd) {
				forget();
				waiting = hwnd;
				timer = setTimeout(() => {
					waiting = null;
					shown = hwnd;
					host.show(hwnd);
				}, PEEK_DELAY);
			}
		},
		stop() {
			forget();
			if (shown === null) return;
			shown = null;
			host.hide();
		}
	};
}
