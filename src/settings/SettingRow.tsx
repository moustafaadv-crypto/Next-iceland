import { Children, cloneElement, isValidElement, useId, type ReactNode } from "react";
import type { SettingRowProps } from "./types";
function nameControls(children: ReactNode, labelId: string): ReactNode {
	return Children.map(children, (child) => {
		if (
			!isValidElement<{ children?: ReactNode; "aria-label"?: string; "aria-labelledby"?: string }>(
				child
			) ||
			typeof child.type !== "string"
		)
			return child;
		const control = child.type === "input" || child.type === "select";
		return cloneElement(child, {
			...(control && !child.props["aria-label"] && !child.props["aria-labelledby"]
				? { "aria-labelledby": labelId }
				: {}),
			...(child.props.children ? { children: nameControls(child.props.children, labelId) } : {})
		});
	});
}
export function SettingRow({
	icon: Icon,
	label,
	desc,
	action,
	danger,
	disabled,
	divider = true,
	onClick,
	children
}: SettingRowProps) {
	const labelId = useId(),
		className = ["setting-item", action ? "action" : "", danger ? "danger" : ""]
			.filter(Boolean)
			.join(" ");
	const content = (
		<>
			<div className="setting-icon-bg">
				<Icon size={14} strokeWidth={1.5} />
			</div>
			<div className="setting-info">
				<span id={labelId} className="setting-label">
					{label}
				</span>
				{desc && <span className="setting-desc">{desc}</span>}
			</div>
			{nameControls(children, labelId)}
		</>
	);
	return (
		<>
			{action ? (
				<button type="button" className={className} onClick={onClick} disabled={disabled}>
					{content}
				</button>
			) : (
				<div className={className}>{content}</div>
			)}
			{divider && <div className="setting-divider" />}
		</>
	);
}
