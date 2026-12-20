export interface HomePoint {
	x: number;
	y: number;
}
/** Spatial navigation across independently sized Home sections; no DOM or native dependencies. */
export function nextHomeItem(points: readonly HomePoint[], current: number, key: string): number {
	const origin = points[current];
	if (!origin) return current;
	if (key === "Home") return 0;
	if (key === "End") return points.length - 1;
	const horizontal = key === "ArrowLeft" || key === "ArrowRight",
		positive = key === "ArrowRight" || key === "ArrowDown";
	if (!["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown"].includes(key)) return current;
	const candidates = points
		.map((p, i) => ({
			p,
			i,
			major: horizontal ? Math.abs(p.x - origin.x) : Math.abs(p.y - origin.y),
			minor: horizontal ? Math.abs(p.y - origin.y) : Math.abs(p.x - origin.x)
		}))
		.filter(
			({ p, i }) =>
				i !== current &&
				(horizontal
					? Math.abs(p.y - origin.y) <= 4 && (positive ? p.x > origin.x + 4 : p.x < origin.x - 4)
					: positive
						? p.y > origin.y + 4
						: p.y < origin.y - 4)
		);
	candidates.sort((a, b) => a.major - b.major || a.minor - b.minor || a.i - b.i);
	return candidates[0]?.i ?? current;
}
