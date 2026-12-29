import { useId, useImperativeHandle, useLayoutEffect, useRef, type Ref } from "react";
import { EdgeSurface } from "./EdgeSurface";
import { dockOutline, Spring, type Extension } from "../dockSurface";
import type { CardSpan } from "../previewGeometry";

export interface DockSurfaceHandle {
	/**
	 * Grows the surface to a card whose bottom edge stands on the Dock, or back
	 * to the plain Dock. `span` and `height` are in the window's pixels. The card
	 * is revealed with the surface but keeps its final place throughout.
	 */
	extend: (card: { element: HTMLElement; span: CardSpan; height: number } | null) => void;
}

/**
 * The Dock's background. While no card stands on it this is exactly
 * EdgeSurface; with one, a single outline covers both, so no seam shows.
 */
export function DockSurface({
	flares,
	reflective,
	ref
}: {
	flares: boolean;
	reflective: boolean;
	ref: Ref<DockSurfaceHandle>;
}) {
	const joinedRef = useRef<HTMLDivElement>(null);
	const id = useId();
	const extend = useRef<DockSurfaceHandle["extend"]>(() => {});
	useImperativeHandle(ref, () => ({ extend: (card) => extend.current(card) }), []);

	useLayoutEffect(() => {
		const joined = joinedRef.current!;
		const dock = joined.parentElement!;
		// EdgeSurface reads its shape from its parent, so it cannot be wrapped.
		const plain = joined.previousElementSibling as HTMLElement;
		const [clip, group, ...lines] = Array.from(joined.querySelectorAll<SVGElement>("[data-part]"));
		const left = new Spring(400, 31);
		const right = new Spring(400, 31);
		const height = new Spring(450, 29);
		const baseLeft = new Spring(400, 31);
		const baseRight = new Spring(400, 31);
		const springs = [left, right, height, baseLeft, baseRight];
		let card: HTMLElement | null = null;
		let frame = 0;
		let last = 0;

		const draw = () => {
			const rise = Math.max(0, height.value);
			const shown = rise > 0.5 || springs.some((spring) => spring.value !== spring.target);
			joined.style.display = shown ? "" : "none";
			plain.style.visibility = shown ? "hidden" : "";
			if (!shown) return;
			const extension: Extension = {
				left: left.value,
				right: right.value,
				height: rise,
				baseLeft: baseLeft.value,
				baseRight: baseRight.value
			};
			const dockHeight = dock.offsetHeight;
			const path = dockOutline(
				dockHeight,
				parseFloat(getComputedStyle(dock).borderTopLeftRadius) || 0,
				extension
			);
			// The mask that gives the surface its opacity covers this box only.
			const x = Math.floor(Math.min(extension.baseLeft, extension.left)) - 14;
			const y = -Math.ceil(rise) - 1;
			const width = Math.ceil(Math.max(extension.baseRight, extension.right)) + 14 - x;
			joined.style.left = `${x}px`;
			joined.style.top = `${y}px`;
			joined.style.width = `${width}px`;
			joined.style.height = `${dockHeight - y}px`;
			group.setAttribute("transform", `translate(${-x} ${-y})`);
			for (const line of [clip, ...lines]) line.setAttribute("d", path);
			if (card) {
				const box = card.getBoundingClientRect();
				const bar = dock.getBoundingClientRect();
				const scale = bar.width / dock.offsetWidth || 1;
				const inset = (value: number) => `${Math.max(0, value).toFixed(1)}px`;
				const own = card.offsetWidth ? box.width / card.offsetWidth : 1;
				card.style.clipPath =
					height.value === height.target && left.value === left.target
						? ""
						: `inset(${inset((bar.top - rise * scale - box.top) / own)} ${inset(
								(box.right - bar.left - extension.right * scale) / own
							)} 0 ${inset((bar.left + extension.left * scale - box.left) / own)} round 22px 22px 0 0)`;
			}
		};
		const tick = (now: number) => {
			const elapsed = Math.min(0.032, (now - last) / 1000);
			last = now;
			let moving = false;
			for (let i = 0; i < 4; i++)
				for (const spring of springs) moving = spring.step(elapsed / 4) || moving;
			frame = moving ? requestAnimationFrame(tick) : 0;
			draw();
		};
		extend.current = (next) => {
			const bar = dock.getBoundingClientRect();
			const scale = bar.width / dock.offsetWidth || 1;
			if (card && card !== next?.element) card.style.clipPath = "";
			card = next?.element ?? null;
			if (next) {
				const local = (value: number) => (value - bar.left) / scale;
				left.target = local(next.span.left);
				right.target = local(next.span.right);
				baseLeft.target = local(next.span.baseLeft);
				baseRight.target = local(next.span.baseRight);
				height.target = next.height / scale;
				if (height.value < 2) {
					const middle = (left.target + right.target) / 2;
					const half = Math.min(40, (right.target - left.target) / 2);
					left.value = middle - half;
					right.value = middle + half;
					baseLeft.set(0);
					baseRight.set(dock.offsetWidth);
					baseLeft.target = local(next.span.baseLeft);
					baseRight.target = local(next.span.baseRight);
				}
			} else {
				height.target = 0;
				baseLeft.target = 0;
				baseRight.target = dock.offsetWidth;
				left.target = left.value;
				right.target = right.value;
			}
			if (matchMedia("(prefers-reduced-motion: reduce)").matches)
				for (const spring of springs) spring.set(spring.target);
			else if (!frame && springs.some((spring) => spring.value !== spring.target)) {
				last = performance.now();
				frame = requestAnimationFrame(tick);
			}
			draw();
		};
		const resized = new ResizeObserver(() => {
			if (height.target > 0 || height.value > 0) draw();
		});
		resized.observe(dock);
		return () => {
			cancelAnimationFrame(frame);
			resized.disconnect();
			if (card) card.style.clipPath = "";
			extend.current = () => {};
		};
	}, []);

	return (
		<>
			<EdgeSurface edge="bottom" flares={flares} reflective={reflective} />
			<div ref={joinedRef} className="dock-joined" style={{ display: "none" }} aria-hidden="true">
				<svg width="100%" height="100%">
					<defs>
						<clipPath id={`${id}clip`}>
							<path data-part="clip" />
						</clipPath>
					</defs>
					<g data-part="group">
						<path data-part="fill" className="dock-joined-fill" />
						{reflective && (
							<path data-part="rim" className="dock-joined-rim" clipPath={`url(#${id}clip)`} />
						)}
					</g>
				</svg>
			</div>
		</>
	);
}
