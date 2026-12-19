import type { RegionRect } from "./windowRegion";

/** Physical desktop work area -> window client CSS. UI scale is NOT DPI. */
export function previewWorkArea(
	work: RegionRect,
	origin: { x: number; y: number },
	dpi: number,
	client: { width: number; height: number }
): RegionRect | null {
	if (
		![
			work.x,
			work.y,
			work.width,
			work.height,
			origin.x,
			origin.y,
			dpi,
			client.width,
			client.height
		].every(Number.isFinite) ||
		dpi <= 0 ||
		work.width <= 0 ||
		work.height <= 0
	)
		return null;
	const x = Math.max(0, (work.x - origin.x) / dpi);
	const y = Math.max(0, (work.y - origin.y) / dpi);
	const right = Math.min(client.width, (work.x + work.width - origin.x) / dpi);
	const bottom = Math.min(client.height, (work.y + work.height - origin.y) / dpi);
	return right > x && bottom > y ? { x, y, width: right - x, height: bottom - y } : null;
}

/** Bounded existing flex cards; minimum144px card/48px image, never endless shrinking. */
export function previewLayout(
	area: RegionRect,
	anchor: RegionRect,
	scale: number,
	count: number,
	gutter: number,
	viewportHeight: number
) {
	if (!Number.isFinite(scale) || scale <= 0 || count <= 0) return null;
	const bounds = {
		x: area.x + 12,
		y: area.y + 12,
		width: area.width - 24,
		height: area.height - 24
	};
	const maximum = Math.min(698 + gutter, bounds.width / scale);
	const cardWidth = Math.min(216, maximum - 26 - gutter);
	if (cardWidth < 144) return null;
	const columns = Math.min(
		count,
		Math.max(1, Math.floor((maximum - 26 - gutter + 12) / (cardWidth + 12)))
	);
	const width = columns * cardWidth + (columns - 1) * 12 + 26 + gutter;
	const above = anchor.y - bounds.y;
	const gap = Math.min(20 * scale, Math.max(4, above - 114 * scale));
	const maxItemsHeight = Math.min(520, viewportHeight * 0.55, (above - gap) / scale - 18);
	const imageHeight = Math.min(112, maxItemsHeight - 48);
	if (imageHeight < 48 || bounds.height <= 0) return null;
	return { bounds, columns, cardWidth, width, maxItemsHeight, imageHeight, gap };
}

export function placePreview(
	bounds: RegionRect,
	anchor: RegionRect,
	width: number,
	height: number,
	gap: number
): RegionRect {
	return {
		x: Math.max(
			bounds.x,
			Math.min(anchor.x + anchor.width / 2 - width / 2, bounds.x + bounds.width - width)
		),
		y: Math.max(bounds.y, Math.min(anchor.y - gap - height, bounds.y + bounds.height - height)),
		width,
		height
	};
}

/** Retention only: native input still receives separate painted rectangles. */
export function previewRetention(bar: RegionRect, preview: RegionRect | null): RegionRect {
	if (!preview) return bar;
	const x = Math.min(bar.x, preview.x),
		y = Math.min(bar.y, preview.y);
	return {
		x,
		y,
		width: Math.max(bar.x + bar.width, preview.x + preview.width) - x,
		height: Math.max(bar.y + bar.height, preview.y + preview.height) - y
	};
}
