import { useState } from "react";
import { ChevronLeft, ChevronRight, type LucideIcon } from "lucide-react";
import { NotchButton } from "../design-system/controls";

export interface MenuAction {
	label: string;
	icon: LucideIcon;
	danger?: boolean;
	run?: () => void;
	/** Opens in place of the menu, with a way back. */
	items?: MenuGroup[];
}
/** Groups are set apart by space; empty ones are skipped. */
export type MenuGroup = (MenuAction | null | false | undefined)[];

/** The one menu structure: icon, words, groups, and one level inside. */
export function DockMenu({ groups, onResize }: { groups: MenuGroup[]; onResize: () => void }) {
	const [inside, setInside] = useState<string | null>(null);
	const real = (list: MenuGroup[]) =>
		list
			.map((group) => group.filter((action): action is MenuAction => !!action))
			.filter((group) => group.length > 0);
	const parent = real(groups)
		.flat()
		.find((action) => action.items && action.label === inside);
	const open = (label: string | null) => {
		setInside(label);
		requestAnimationFrame(onResize);
	};
	return (
		<div role="menu">
			{parent && (
				<NotchButton role="menuitem" className="dock-menu-item back" onClick={() => open(null)}>
					<ChevronLeft size={14} strokeWidth={2.2} aria-hidden="true" />
					{parent.label}
				</NotchButton>
			)}
			{real(parent?.items ?? groups).map((group, index) => (
				<div key={index} role="group" className="dock-menu-group">
					{group.map((action) => (
						<NotchButton
							key={action.label}
							role="menuitem"
							className={`dock-menu-item ${action.danger ? "danger" : ""}`}
							aria-haspopup={action.items ? "menu" : undefined}
							onClick={() => (action.items ? open(action.label) : action.run?.())}
						>
							<action.icon size={14} strokeWidth={2.2} aria-hidden="true" />
							{action.label}
							{action.items && (
								<ChevronRight className="more" size={13} strokeWidth={2.2} aria-hidden="true" />
							)}
						</NotchButton>
					))}
				</div>
			))}
		</div>
	);
}
