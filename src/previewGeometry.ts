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

/** From this many windows on, one large picture beside a list of titles. */
export const LIST_FROM = 5;
const CARD_PADDING = 16;
const CARD_GAP = 4;
const ROW_WIDTHS = [236, 224, 204, 176];
const PICTURE = { width: 336, list: 268, gap: 8, height: 240, caption: 51 };

export interface PreviewLayout {
	kind: "row" | "list";
	/** Outer width, and the width of one card or of the large picture. */
	width: number;
	cardWidth: number;
	/** Width of the titles and height of the list; 0 in a row. */
	listWidth: number;
	listHeight: number;
	imageHeight: number;
}

/** Unscaled sizes of the window card, or null when nothing readable fits. */
export function previewLayout(
	area: RegionRect,
	dockTop: number,
	scale: number,
	count: number,
	gap: number
): PreviewLayout | null {
	if (!Number.isFinite(scale) || scale <= 0 || count <= 0) return null;
	const room = (area.width - 24) / scale;
	const above = (dockTop - gap - area.y - 12) / scale;
	if (count < LIST_FROM) {
		const free = room - CARD_PADDING - CARD_GAP * (count - 1);
		// 52: the title row and the paddings around a picture.
		const cardWidth = Math.floor(
			Math.min(ROW_WIDTHS[count - 1], free / count, ((above - 52) * 16) / 9 + 12)
		);
		if (cardWidth < 104) return null;
		return {
			kind: "row",
			width: count * cardWidth + CARD_GAP * (count - 1) + CARD_PADDING,
			cardWidth,
			listWidth: 0,
			listHeight: 0,
			imageHeight: Math.round(((cardWidth - 12) * 9) / 16)
		};
	}
	const wanted = PICTURE.width + PICTURE.gap + PICTURE.list + CARD_PADDING;
	const listHeight = Math.floor(Math.min(PICTURE.height, above - CARD_PADDING));
	const fit = Math.min(1, room / wanted, (listHeight - PICTURE.caption) / 189);
	const cardWidth = Math.floor(PICTURE.width * fit);
	const listWidth = Math.floor(
		Math.min(PICTURE.list, room - CARD_PADDING - PICTURE.gap - cardWidth)
	);
	if (cardWidth < 128 || listWidth < 120) return null;
	return {
		kind: "list",
		width: cardWidth + PICTURE.gap + listWidth + CARD_PADDING,
		cardWidth,
		listWidth,
		listHeight,
		imageHeight: Math.round((cardWidth * 9) / 16)
	};
}

export interface CardSpan {
	left: number;
	right: number;
	/** The Dock's own edges, wider than usual under a card that is wider than it. */
	baseLeft: number;
	baseRight: number;
}

/** Where a card stands on the Dock. Near an end it lines up with that end, so
 * the outline has no notch too small for its curves. */
export function cardSpan(
	dock: { left: number; right: number },
	center: number,
	width: number,
	scale: number,
	area: { left: number; right: number }
): CardSpan {
	const { left: start, right: end } = dock;
	if (width > end - start) {
		const left = Math.max(
			area.left,
			Math.min((start + end - width) / 2, Math.max(area.left, area.right - width))
		);
		const right = left + width;
		return { left, right, baseLeft: Math.min(start, left), baseRight: Math.max(end, right) };
	}
	const curve = 31 * scale;
	let left = center - width / 2;
	if (left < start + curve) left = start;
	if (left + width > end - curve) {
		left = end - width;
		if (left < start + curve) left = start;
	}
	return { left, right: left + width, baseLeft: start, baseRight: end };
}

/** A card floating over the Dock, centred on its icon and kept on screen. */
export function floatingLeft(
	center: number,
	width: number,
	area: { left: number; right: number }
): number {
	return Math.max(area.left, Math.min(center - width / 2, area.right - width));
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
