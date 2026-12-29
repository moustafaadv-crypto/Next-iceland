import { useEffect, useRef } from "react";

export interface BloomMenuAction {
	label: string;
	disabled?: boolean;
	destructive?: boolean;
	run(): void;
}
export function BloomContextMenu({
	anchor,
	at,
	title,
	actions,
	close
}: {
	anchor: HTMLElement;
	/** Where the pointer asked for it; beside the anchor when left out. */
	at?: { x: number; y: number };
	title: string;
	actions: BloomMenuAction[];
	close(restore?: boolean): void;
}) {
	const ref = useRef<HTMLDivElement>(null),
		r = anchor.getBoundingClientRect();
	const width = Math.min(236, innerWidth - 16),
		height = 48 + actions.length * 36;
	const x = at
			? Math.max(8, Math.min(at.x, innerWidth - width - 8))
			: r.right + width + 16 < innerWidth
				? r.right + 6
				: Math.max(8, r.left - width - 6),
		y = Math.max(8, Math.min(at?.y ?? r.top, innerHeight - height - 8));
	useEffect(() => {
		ref.current?.querySelector<HTMLButtonElement>("button:not(:disabled)")?.focus();
		const outside = (e: PointerEvent) => {
			if (!ref.current?.contains(e.target as Node) && !anchor.contains(e.target as Node))
				close(false);
		};
		document.addEventListener("pointerdown", outside);
		return () => document.removeEventListener("pointerdown", outside);
	}, [anchor, at]);
	return (
		<div
			ref={ref}
			role="menu"
			aria-label={`Actions for ${title}`}
			className="bloom-context-menu launcher-app-menu"
			style={{ left: x, top: y, width, maxHeight: innerHeight - 16 }}
			onKeyDown={(e) => {
				if (e.nativeEvent.isComposing || e.nativeEvent.keyCode === 229) return;
				if (e.key === "Escape" || e.key === "Tab") {
					e.preventDefault();
					e.stopPropagation();
					close();
					return;
				}
				if (["ArrowUp", "ArrowDown", "Home", "End"].includes(e.key)) {
					e.preventDefault();
					e.stopPropagation();
					const buttons = [
							...ref.current!.querySelectorAll<HTMLButtonElement>("button:not(:disabled)")
						],
						i = buttons.indexOf(e.target as HTMLButtonElement);
					buttons[
						e.key === "Home"
							? 0
							: e.key === "End"
								? buttons.length - 1
								: (i + (e.key === "ArrowDown" ? 1 : -1) + buttons.length) % buttons.length
					]?.focus();
				}
			}}
		>
			<strong dir="auto">{title}</strong>
			{actions.map((a) => (
				<button
					type="button"
					role="menuitem"
					key={a.label}
					disabled={a.disabled}
					className={a.destructive ? "destructive" : undefined}
					onClick={() => {
						a.run();
						close();
					}}
				>
					{a.label}
				</button>
			))}
		</div>
	);
}
