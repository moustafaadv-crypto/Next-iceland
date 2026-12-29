import { useEffect, useRef, useState, type ReactNode } from "react";
import { NotchButton, NotchField, NotchSlider } from "../design-system/controls";
import { isComposing } from "../keyboardInput";
import type { Store } from "./store";
import { nearestStop, read, typedStop, type Patch } from "./values";

export function Pill({
	on,
	primary,
	className = "",
	...props
}: React.ComponentProps<typeof NotchButton> & { on?: boolean; primary?: boolean }) {
	return (
		<NotchButton
			{...props}
			className={`set-pill ${on ? "on" : ""} ${primary ? "primary" : ""} ${className}`}
		/>
	);
}

/** One of a few: arrows move inside it, as in any radio group. */
export function Choice<T extends string>({
	label,
	value,
	options,
	onChoose,
	disabled,
	cards = false
}: {
	label: string;
	value: T | "";
	options: readonly { id: T; label: string; art?: ReactNode }[];
	onChoose: (id: T) => void;
	disabled?: boolean;
	cards?: boolean;
}) {
	const at = options.findIndex((option) => option.id === value);
	return (
		<div
			className={cards ? "set-cards" : "set-choice"}
			role="radiogroup"
			aria-label={label}
			onKeyDown={(event) => {
				const step = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[event.key];
				if (!step || disabled) return;
				event.preventDefault();
				const next = (Math.max(at, 0) + step + options.length) % options.length;
				onChoose(options[next].id);
				(event.currentTarget.children[next] as HTMLElement).focus();
			}}
		>
			{options.map((option, index) => (
				<NotchButton
					key={option.id}
					role="radio"
					aria-checked={option.id === value}
					tabIndex={index === Math.max(at, 0) ? 0 : -1}
					disabled={disabled}
					onClick={() => option.id !== value && onChoose(option.id)}
				>
					{option.art}
					{option.label}
				</NotchButton>
			))}
		</div>
	);
}

/** A row of things that are each on or off. */
export function Chip({
	on,
	children,
	...props
}: React.ComponentProps<typeof NotchButton> & { on: boolean }) {
	return (
		<NotchButton {...props} aria-pressed={on} className="set-chip">
			{children}
		</NotchButton>
	);
}

/**
 * A slider that moves by its own stops. The number can be typed, the wheel works
 * only after pressing it, and a double click goes back to the default.
 */
export function StopSlider({
	store,
	label,
	name,
	saved,
	stops,
	unit,
	factor
}: {
	store: Store;
	label: string;
	/** What the Undo line calls it. */
	name: string;
	saved: string;
	stops: readonly number[];
	unit: "%" | "px";
	/** Saved value times this is the number shown. */
	factor: number;
}) {
	const shown = Math.round(Number(store.value(saved)) * factor);
	const before = useRef<Patch | null>(null);
	const held = useRef(false);
	const timer = useRef<number | undefined>(undefined);
	const wheel = useRef<HTMLDivElement>(null);
	const [typed, setTyped] = useState<string | null>(null);
	const patch = (value: number): Patch => ({ [saved]: String(value / factor) });

	const done = () => {
		window.clearTimeout(timer.current);
		const from = before.current;
		before.current = null;
		if (from && from[saved] !== store.now([saved])[saved])
			store.record(name, () => store.live(from));
	};
	const finish = useRef(done);
	finish.current = done;
	useEffect(() => () => finish.current(), []);
	const move = (at: number) => {
		before.current ??= store.now([saved]);
		store.live(patch(stops[Math.max(0, Math.min(stops.length - 1, at))]));
		window.clearTimeout(timer.current);
		if (!held.current) timer.current = window.setTimeout(() => finish.current(), 500);
	};
	const turn = useRef((_: number) => {});
	turn.current = (by) => move(nearestStop(stops, shown) + by);
	useEffect(() => {
		// React listens to the wheel passively, so the page would scroll too.
		const box = wheel.current!;
		const onWheel = (event: WheelEvent) => {
			const input = event.target as HTMLElement;
			if (input !== document.activeElement || input.getAttribute("type") !== "range") return;
			event.preventDefault();
			const by = -Math.sign(event.deltaY || event.deltaX);
			if (by) turn.current(by);
		};
		box.addEventListener("wheel", onWheel, { passive: false });
		return () => box.removeEventListener("wheel", onWheel);
	}, []);
	const commitTyped = () => {
		if (typed === null) return;
		const value = typedStop(stops, typed);
		setTyped(null);
		if (value !== null && value !== shown) store.change(name, patch(value));
	};
	const text = unit === "%" ? `${shown}%` : `${shown} px`;
	return (
		<div className="set-slider" ref={wheel}>
			<NotchSlider
				value={nearestStop(stops, shown)}
				max={stops.length - 1}
				aria-label={label}
				aria-valuetext={text}
				onChange={(event) => move(Number(event.target.value))}
				onPointerDown={() => (held.current = true)}
				onPointerUp={() => {
					held.current = false;
					done();
				}}
				onPointerCancel={() => {
					held.current = false;
					done();
				}}
				onDoubleClick={() => {
					before.current = null;
					const usual = Number(read(() => null, saved)) * factor;
					if (Math.round(usual) !== shown) store.change(name, { [saved]: null });
				}}
			/>
			<NotchField
				className="set-number"
				aria-label={`${label}, number`}
				value={typed ?? text}
				onFocus={(event) => event.target.select()}
				onChange={(event) => setTyped(event.target.value)}
				onBlur={commitTyped}
				onKeyDown={(event) => {
					if (isComposing(event)) return;
					if (event.key === "Enter") commitTyped();
					else if (event.key === "Escape" && typed !== null) {
						event.stopPropagation();
						setTyped(null);
					}
				}}
			/>
		</div>
	);
}

/** A problem, said where its setting is, with the way out beside it. */
export function Problem({ children, action }: { children: ReactNode; action?: ReactNode }) {
	return (
		<div className="set-problem" role="alert">
			<span>{children}</span>
			{action}
		</div>
	);
}

export function SubRow({
	label,
	note,
	children
}: {
	label: string;
	note?: string;
	children: ReactNode;
}) {
	return (
		<div className="set-line">
			<div className="set-label">
				{label}
				{note && <small>{note}</small>}
			</div>
			{children}
		</div>
	);
}
