import {
	forwardRef,
	type ButtonHTMLAttributes,
	type CSSProperties,
	type HTMLAttributes,
	type InputHTMLAttributes,
	type ReactNode,
	type SelectHTMLAttributes
} from "react";

/** Native checkbox semantics; the established 42 × 24 Bloom geometry. */
export function BloomSwitch(
	props: Omit<InputHTMLAttributes<HTMLInputElement>, "type" | "className">
) {
	return (
		<label className="toggle-switch bloom-switch">
			<input {...props} type="checkbox" role="switch" />
			<span className="slider" aria-hidden="true" />
		</label>
	);
}

/** A native select with the established Settings look. */
export function BloomSelect(props: Omit<SelectHTMLAttributes<HTMLSelectElement>, "className">) {
	return <select {...props} className="settings-select" />;
}

/** Native inputs retain their caller's IME, combobox, selection and keyboard contracts. */
export const BloomSearchField = forwardRef<
	HTMLInputElement,
	InputHTMLAttributes<HTMLInputElement> &
		({ "aria-label": string } | { "aria-labelledby": string }) & {
			icon: ReactNode;
			children?: ReactNode;
			className?: string;
		}
>(function BloomSearchField({ icon, children, className = "", ...props }, ref) {
	return (
		<div className={`bloom-search-field ${className}`}>
			<span aria-hidden="true">{icon}</span>
			<input {...props} ref={ref} />
			{children}
		</div>
	);
});

export const BloomIconButton = forwardRef<
	HTMLButtonElement,
	ButtonHTMLAttributes<HTMLButtonElement> & { "aria-label": string }
>(function BloomIconButton({ className = "", title, ...props }, ref) {
	return (
		<button
			type="button"
			{...props}
			ref={ref}
			title={title ?? props["aria-label"]}
			className={`bloom-icon-button ${className}`}
		/>
	);
});

export function BloomNavigationItem({
	className = "",
	...props
}: ButtonHTMLAttributes<HTMLButtonElement>) {
	return <button type="button" {...props} className={`bloom-navigation-item ${className}`} />;
}

/** Layout-only primitives: behavior, identity, refs and native lifecycle stay with callers. */
export function BloomClipboardCard({ className = "", ...props }: HTMLAttributes<HTMLDivElement>) {
	return <div {...props} className={`bloom-card bloom-clipboard-card ${className}`} />;
}
export function BloomAppTile({
	className = "",
	...props
}: ButtonHTMLAttributes<HTMLButtonElement>) {
	return <button type="button" {...props} className={`bloom-app-tile ${className}`} />;
}
export function BloomPreviewPanel({ className = "", ...props }: HTMLAttributes<HTMLElement>) {
	return <section {...props} className={`bloom-preview-panel ${className}`} />;
}
export function BloomShortcutBadge(props: HTMLAttributes<HTMLElement>) {
	return <kbd {...props} className={`bloom-shortcut-badge ${props.className ?? ""}`} />;
}
export function BloomToast(props: HTMLAttributes<HTMLDivElement>) {
	return <div role="status" {...props} className={`bloom-toast ${props.className ?? ""}`} />;
}

export const BloomButton = forwardRef<
	HTMLButtonElement,
	ButtonHTMLAttributes<HTMLButtonElement> & { variant?: "secondary" | "primary" | "danger" }
>(function BloomButton({ className = "", variant = "secondary", ...props }, ref) {
	return (
		<button
			type="button"
			{...props}
			ref={ref}
			className={`bloom-button bloom-button-${variant} ${className}`}
		/>
	);
});

export function BloomNotice({
	children,
	tone = "info",
	role
}: {
	children: ReactNode;
	tone?: "info" | "warning" | "danger" | "success";
	role?: "status" | "alert";
}) {
	return (
		<div className={`bloom-notice bloom-notice-${tone}`} role={role}>
			{children}
		</div>
	);
}

/** Behavior only: the Notch paints its own surface, so its buttons take their
 * look from the Notch styles instead of the panel controls. */
export function NotchButton({
	className = "",
	onKeyDown,
	...props
}: ButtonHTMLAttributes<HTMLButtonElement>) {
	return (
		<button
			type="button"
			{...props}
			className={`notch-button ${className}`}
			onKeyDown={(event) => {
				// A held Enter would press it again and again.
				if (event.key === "Enter" && event.repeat) event.preventDefault();
				onKeyDown?.(event);
			}}
		/>
	);
}

/** A native slider with the Notch's line: a filled part and a round handle. */
export function NotchSlider({
	value,
	max,
	className = "",
	...props
}: Omit<InputHTMLAttributes<HTMLInputElement>, "type" | "value" | "max"> & {
	value: number;
	max: number;
}) {
	const part = max > 0 ? Math.min(1, value / max) : 0;
	return (
		<input
			{...props}
			type="range"
			min={0}
			max={max}
			value={value}
			className={`notch-slider ${className}`}
			style={{ "--part": part } as CSSProperties}
		/>
	);
}

/** Typed text on the Notch, behavior only like NotchButton. */
export const NotchField = forwardRef<
	HTMLInputElement,
	InputHTMLAttributes<HTMLInputElement> & { "aria-label": string }
>(function NotchField({ className = "", ...props }, ref) {
	return <input {...props} ref={ref} type="text" className={`notch-field ${className}`} />;
});
