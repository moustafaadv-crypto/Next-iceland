/** Outline of the Dock with a card growing out of its top edge. */
export interface Extension {
	left: number;
	right: number;
	height: number;
	baseLeft: number;
	baseRight: number;
}

const FLARE = 13;
const CARD_RADIUS = 22;
const clamp01 = (value: number) => Math.max(0, Math.min(1, value));

/**
 * In the Dock's own unscaled pixels: 0 is its top, `height` the screen edge,
 * and the card reaches up to `-extension.height`. The flares at the screen
 * edge are the same cubics as EdgeSurface's.
 */
export function dockOutline(height: number, radius: number, card: Extension): string {
	const { baseLeft: x0, baseRight: x1, height: rise } = card;
	const left = Math.max(card.left, x0);
	const right = Math.min(card.right, x1);
	const corner = Math.min(radius, height / 2);
	let path = `M${x0 - FLARE} ${height + 1}L${x0 - FLARE} ${height}`;
	path += `C${x0 - 3} ${height} ${x0} ${height - 3} ${x0} ${height - FLARE}`;
	if (rise < 1 || right - left < 2) {
		path += `L${x0} ${corner}A${corner} ${corner} 0 0 1 ${x0 + corner} 0`;
		path += `L${x1 - corner} 0A${corner} ${corner} 0 0 1 ${x1} ${corner}`;
	} else {
		// Both curves of a shoulder shrink together as the card nears that end.
		const shoulder = (room: number) => {
			const share = clamp01(room / (corner + FLARE));
			const flare = Math.min(FLARE, rise / 2) * share;
			return { flare, ease: (flare * 3) / FLARE, corner: corner * share };
		};
		const a = shoulder(left - x0);
		const b = shoulder(x1 - right);
		const top = Math.min(CARD_RADIUS, rise / 2, (right - left) / 2);
		path += `L${x0} ${a.corner}A${a.corner} ${a.corner} 0 0 1 ${x0 + a.corner} 0`;
		path += `L${left - a.flare} 0C${left - a.ease} 0 ${left} ${-a.ease} ${left} ${-a.flare}`;
		path += `L${left} ${top - rise}A${top} ${top} 0 0 1 ${left + top} ${-rise}`;
		path += `L${right - top} ${-rise}A${top} ${top} 0 0 1 ${right} ${top - rise}`;
		path += `L${right} ${-b.flare}C${right} ${-b.ease} ${right + b.ease} 0 ${right + b.flare} 0`;
		path += `L${x1 - b.corner} 0A${b.corner} ${b.corner} 0 0 1 ${x1} ${b.corner}`;
	}
	path += `L${x1} ${height - FLARE}C${x1} ${height - 3} ${x1 + 3} ${height} ${x1 + FLARE} ${height}`;
	return `${path}L${x1 + FLARE} ${height + 1}Z`;
}

/** The Notch's own springs, stepped by hand so one frame draws one outline. */
export class Spring {
	value = 0;
	target = 0;
	private speed = 0;
	constructor(
		private stiffness: number,
		private damping: number
	) {}
	set(value: number) {
		this.value = this.target = value;
		this.speed = 0;
	}
	/** False once it rests on its target. */
	step(seconds: number): boolean {
		this.speed +=
			(-this.stiffness * (this.value - this.target) - this.damping * this.speed) * seconds;
		this.value += this.speed * seconds;
		if (Math.abs(this.value - this.target) < 0.1 && Math.abs(this.speed) < 2) {
			this.set(this.target);
			return false;
		}
		return true;
	}
}
