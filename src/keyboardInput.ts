/** React and native keyboard events expose composition through different fields. */
export function isComposing(event: {
	isComposing?: boolean;
	keyCode?: number;
	nativeEvent?: unknown;
}): boolean {
	const native = (event.nativeEvent ?? event) as { isComposing?: boolean; keyCode?: number };
	return native.isComposing === true || native.keyCode === 229;
}

/** Submit/dismiss once; navigation and text editing deliberately keep repeat. */
export function isActionKey(
	event: {
		key: string;
		repeat: boolean;
		nativeEvent?: unknown;
		isComposing?: boolean;
		keyCode?: number;
	},
	key: string
): boolean {
	return event.key === key && !event.repeat && !isComposing(event);
}

/** Keyboard equivalent of an existing slider's step; no new precision profile. */
export function sliderKeyValue(
	event: {
		key: string;
		ctrlKey: boolean;
		altKey: boolean;
		metaKey: boolean;
		nativeEvent?: unknown;
		isComposing?: boolean;
		keyCode?: number;
	},
	value: number,
	step: number,
	min: number,
	max: number
): number | null {
	if (isComposing(event) || event.ctrlKey || event.altKey || event.metaKey) return null;
	switch (event.key) {
		case "ArrowUp":
		case "ArrowRight":
			return Math.min(max, value + step);
		case "ArrowDown":
		case "ArrowLeft":
			return Math.max(min, value - step);
		case "Home":
			return min;
		case "End":
			return max;
		default:
			return null;
	}
}
