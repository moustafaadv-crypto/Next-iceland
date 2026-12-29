/** Movement that turns a press on a preview card into a drag. */
export const DRAG_DISTANCE = 5;

interface Point {
	x: number;
	y: number;
}
interface Box extends Point {
	width: number;
	height: number;
}

export interface WindowDragHost {
	/** Follows the pointer natively; resolves once the button is released. */
	start: (hwnd: number, down: Point) => Promise<unknown>;
	view: (hwnd: number | null) => void;
	fail: (error: unknown) => void;
}

/** Decides when a pressed preview card is dragged and when it is just clicked. */
export function createWindowDrag(host: WindowDragHost) {
	let pressed: { hwnd: number; down: Point } | null = null;
	let dragged = false;
	return {
		press(hwnd: number, down: Point) {
			pressed = { hwnd, down };
			dragged = false;
		},
		move(at: Point, held: boolean) {
			if (!pressed) return;
			if (!held) {
				pressed = null;
				return;
			}
			const { hwnd, down } = pressed;
			if (Math.hypot(at.x - down.x, at.y - down.y) < DRAG_DISTANCE) return;
			pressed = null;
			dragged = true;
			host.view(hwnd);
			host
				.start(hwnd, down)
				.catch(host.fail)
				.finally(() => host.view(null));
		},
		release() {
			pressed = null;
		},
		/** The browser still reports a click when a drag ends on its own card. */
		clicks: () => !dragged
	};
}

/** CSS pixels to the whole physical pixels Windows uses. */
export function physicalBox(box: Box, ratio: number): Box {
	return {
		x: Math.round(box.x * ratio),
		y: Math.round(box.y * ratio),
		width: Math.round(box.width * ratio),
		height: Math.round(box.height * ratio)
	};
}
