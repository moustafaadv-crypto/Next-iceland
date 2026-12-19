import type { ButtonHTMLAttributes, InputHTMLAttributes, ReactNode } from "react";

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

export function BloomButton({
	className = "",
	variant = "secondary",
	...props
}: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: "secondary" | "primary" | "danger" }) {
	return (
		<button
			type="button"
			{...props}
			className={`bloom-button bloom-button-${variant} ${className}`}
		/>
	);
}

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
