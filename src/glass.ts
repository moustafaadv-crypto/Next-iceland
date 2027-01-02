import { invoke } from "@tauri-apps/api/core";

/** Windows blurs what is behind every surface of this window, in the exact
 * outline the page draws (see glass.rs). `:root.glass` is set only while it
 * really does; otherwise every surface keeps its plain look. */

export type Edge = "top" | "bottom" | "left" | "right";
export interface Box {
	x: number;
	y: number;
	width: number;
	height: number;
}
/** Corner radii in CSS order: top left, top right, bottom right, bottom left. */
export type Radii = [number, number, number, number];

const FLARE = 13;
const EASE = 10;
const number = (value: number) => Number(value.toFixed(2));

/** CSS shrinks all corners together when two of them do not fit one side. */
function fitted([tl, tr, br, bl]: Radii, width: number, height: number): Radii {
	const share = Math.min(
		1,
		width / Math.max(1e-6, tl + tr),
		width / Math.max(1e-6, bl + br),
		height / Math.max(1e-6, tl + bl),
		height / Math.max(1e-6, tr + br)
	);
	return [tl * share, tr * share, br * share, bl * share];
}

/** A rounded box. `scale` turns its radii into the window's pixels. */
export function boxOutline(box: Box, radii: Radii, scale = { x: 1, y: 1 }): string {
	const { x, y, width, height } = box;
	if (!(width > 1 && height > 1)) return "";
	const [tl, tr, br, bl] = fitted(radii, width / scale.x, height / scale.y);
	const point = (px: number, py: number) => `${number(px)} ${number(py)}`;
	const arc = (r: number, px: number, py: number) =>
		`A${point(r * scale.x, r * scale.y)} 0 0 1 ${point(px, py)}`;
	const right = x + width;
	const bottom = y + height;
	return (
		`M${point(x, y + tl * scale.y)}${arc(tl, x + tl * scale.x, y)}` +
		`L${point(right - tr * scale.x, y)}${arc(tr, right, y + tr * scale.y)}` +
		`L${point(right, bottom - br * scale.y)}${arc(br, right - br * scale.x, bottom)}` +
		`L${point(x + bl * scale.x, bottom)}${arc(bl, x, bottom - bl * scale.y)}Z`
	);
}

/** One concave flare at a screen edge, overlapping the pill by a pixel. `along`
 * and `into` point away from the pill and away from the edge. */
function flare(
	edge: Edge,
	corner: { x: number; y: number },
	along: 1 | -1,
	scale: { x: number; y: number }
): string {
	const into = edge === "top" || edge === "left" ? 1 : -1;
	const at = (a: number, d: number) =>
		edge === "top" || edge === "bottom"
			? `${number(corner.x + a * along * scale.x)} ${number(corner.y + d * into * scale.y)}`
			: `${number(corner.x + d * into * scale.x)} ${number(corner.y + a * along * scale.y)}`;
	return `M${at(FLARE, 0)}C${at(FLARE - EASE, 0)} ${at(0, FLARE - EASE)} ${at(0, FLARE)}L${at(-1, FLARE)}L${at(-1, 0)}Z`;
}

/** The outline EdgeSurface paints: the pill and its two flares. */
export function edgeOutline(
	edge: Edge,
	pill: Box,
	radii: Radii,
	flares: boolean,
	scale = { x: 1, y: 1 }
): string {
	const body = boxOutline(pill, radii, scale);
	if (!body || !flares) return body;
	const right = pill.x + pill.width;
	const bottom = pill.y + pill.height;
	const ends =
		edge === "top" || edge === "bottom"
			? [
					{ x: pill.x, y: edge === "top" ? pill.y : bottom },
					{ x: right, y: edge === "top" ? pill.y : bottom }
				]
			: [
					{ x: edge === "left" ? pill.x : right, y: pill.y },
					{ x: edge === "left" ? pill.x : right, y: bottom }
				];
	return body + flare(edge, ends[0], -1, scale) + flare(edge, ends[1], 1, scale);
}

/** Moves and scales an outline made of absolute M, L, C, round A and Z. */
export function placeOutline(path: string, x: number, y: number, scale: number): string {
	return path.replace(/([MLCA])([^MLCAZ]*)/g, (_, command: string, values: string) => {
		const given = values
			.trim()
			.split(/[\s,]+/)
			.map(Number);
		const placed = given.map((value, index) => {
			if (command === "A") {
				if (index < 2) return number(value * scale);
				if (index < 5) return value;
				return number(value * scale + (index === 5 ? x : y));
			}
			return number(value * scale + (index % 2 ? y : x));
		});
		return command + placed.join(" ");
	});
}

const EDGES: Edge[] = ["top", "bottom", "left", "right"];
/** Surfaces with a background of their own, beside the edge-bound ones. */
const BOXES = [
	".settings-container",
	".command-shell",
	".activity-bubble",
	".shelf-capsule",
	".status-tooltip",
	".keyboard-layout-menu",
	".add-app-popup",
	".dock-toast",
	'[data-dock-cards="detached"] > .preview-tooltip[data-preview-spatial="ready"]',
	'[data-dock-cards="detached"] > .context-menu',
	'[data-dock-cards="detached"] > .dock-label'
].join(",");
const SURFACES = `.edge-surface,.dock-joined,${BOXES}`;

const radiiOf = (style: CSSStyleDeclaration): Radii => [
	parseFloat(style.borderTopLeftRadius) || 0,
	parseFloat(style.borderTopRightRadius) || 0,
	parseFloat(style.borderBottomRightRadius) || 0,
	parseFloat(style.borderBottomLeftRadius) || 0
];

/** The blur is there or not: it has no opacity, so a fading surface takes it
 * as soon as it can be seen. Settings hides its whole root under a loader with
 * the same outline, which the blur belongs under as well. */
function shows(element: Element, root: Element): boolean {
	let opacity = 1;
	for (let at: Element | null = element; at && at !== root; at = at.parentElement) {
		const style = getComputedStyle(at);
		if (style.display === "none") return false;
		if (
			at === element &&
			style.visibility === "hidden" &&
			getComputedStyle(root).visibility !== "hidden"
		)
			return false;
		opacity *= parseFloat(style.opacity);
	}
	return opacity > 0.1;
}

function outlineOf(element: HTMLElement): string {
	const rect = element.getBoundingClientRect();
	if (
		rect.width < 2 ||
		rect.height < 2 ||
		rect.right <= 0 ||
		rect.bottom <= 0 ||
		rect.left >= innerWidth ||
		rect.top >= innerHeight
	)
		return "";
	if (element.classList.contains("dock-joined")) {
		// Drawn in the Dock's own unscaled pixels.
		const dock = element.parentElement!;
		const bar = dock.getBoundingClientRect();
		const path = element.querySelector('[data-part="clip"]')?.getAttribute("d");
		return path ? placeOutline(path, bar.left, bar.top, bar.width / dock.offsetWidth || 1) : "";
	}
	const style = getComputedStyle(element);
	const scale = {
		x: rect.width / (element.offsetWidth || rect.width),
		y: rect.height / (element.offsetHeight || rect.height)
	};
	const edge = EDGES.find((name) => element.classList.contains(`edge-surface--${name}`));
	if (!edge) return boxOutline(rect, radiiOf(style), scale);
	// The surface reaches over its flares; the pill is the box between them.
	const along = edge === "top" || edge === "bottom";
	const inset = { x: along ? FLARE * scale.x : 0, y: along ? 0 : FLARE * scale.y };
	const pill = {
		x: rect.x + inset.x,
		y: rect.y + inset.y,
		width: rect.width - inset.x * 2,
		height: rect.height - inset.y * 2
	};
	return edgeOutline(edge, pill, radiiOf(style), element.classList.contains("show-flares"), scale);
}

/** Frames without a change before the page is left alone again. */
const STILL = 15;

/**
 * Keeps the blur under this window's surfaces. It measures only while one of
 * them moves, appears or leaves: once per frame, and never while idle.
 */
export function startGlass(root = document.getElementById("root")!) {
	const html = document.documentElement;
	const plain = ["(prefers-reduced-transparency: reduce)", "(forced-colors: active)"].map((query) =>
		matchMedia(query)
	);
	let surfaces: HTMLElement[] = [];
	let sent = "";
	let sentDark: boolean | undefined;
	let repeats = 0;
	let still = 0;
	let frame = 0;
	let busy = false;
	let refused = false;

	const send = (path: string, dark: boolean) => {
		busy = true;
		repeats = path === sent ? repeats + 1 : 0;
		sent = path;
		sentDark = dark;
		invoke<boolean>("set_glass", { path, dark })
			.then((on) => {
				refused = on !== true;
				if (path || refused) html.classList.toggle("glass", !refused);
			})
			.catch(() => {
				refused = true;
				html.classList.remove("glass");
			})
			.finally(() => {
				busy = false;
			});
	};
	const tick = () => {
		frame = 0;
		if (refused) return;
		const wanted = !plain.some((query) => query.matches);
		if (!wanted) html.classList.remove("glass");
		const path = wanted
			? surfaces
					.filter((surface) => shows(surface, root))
					.map(outlineOf)
					.join("")
			: "";
		const dark = !html.classList.contains("light-mode");
		if (path !== sent) still = 0;
		else still++;
		// Windows shows what two outlines in a row share, so the last is sent twice.
		if (!busy && (path !== sent || dark !== sentDark || repeats < 1)) send(path, dark);
		if (still < STILL || busy) frame = requestAnimationFrame(tick);
	};
	const wake = () => {
		still = 0;
		if (!frame && !refused) frame = requestAnimationFrame(tick);
	};
	const resized = new ResizeObserver(wake);
	const find = () => {
		const found = [...root.querySelectorAll<HTMLElement>(SURFACES)];
		if (found.length === surfaces.length && found.every((surface, i) => surface === surfaces[i]))
			return false;
		resized.disconnect();
		surfaces = found;
		for (const surface of surfaces) resized.observe(surface);
		return true;
	};
	new MutationObserver((changes) => {
		const added = changes.some((change) => change.type === "childList") && find();
		// What moves inside a surface leaves its outline alone.
		if (
			added ||
			changes.some(
				({ type, target }) =>
					type === "attributes" && surfaces.some((surface) => target.contains(surface))
			)
		)
			wake();
	}).observe(root, {
		subtree: true,
		childList: true,
		attributes: true,
		attributeFilter: ["style", "class", "data-preview-spatial", "data-dock-cards"]
	});
	new MutationObserver(wake).observe(html, { attributes: true, attributeFilter: ["class"] });
	for (const query of plain)
		query.addEventListener("change", () => {
			refused = false;
			wake();
		});
	addEventListener("resize", wake);
	find();
	wake();
}
