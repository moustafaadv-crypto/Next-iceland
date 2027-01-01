import { useEffect, useRef, type ReactNode } from "react";
import { Check, ChevronRight, type LucideIcon } from "lucide-react";
import { NotchButton } from "../design-system/controls";
import { useNow } from "../hooks/useNow";
import type { NotchTimer } from "../hooks/useNotchTimer";
import { isActionKey } from "../keyboardInput";
import type { BarMenu } from "../notchBar";
import { elapsed, formatClock, timerLeft } from "../timer";

interface MenuRow {
	label: string;
	run: () => void;
	/** Shows a tick; the row is then a setting that is on or off. */
	checked?: boolean;
	/** The menu stays open after it, to see what changed. */
	stays?: boolean;
}

/** What one bar item offers: its state, one main action, options. */
export interface NotchMenuContent {
	title: string;
	detail: ReactNode;
	primary?: MenuRow & { icon: LucideIcon };
	rows: MenuRow[];
	/** The row in Settings that is about this item. */
	setting: string;
}

/** Time left or spent, counting while the menu is open. */
export function MenuTime({ timer }: { timer: NotchTimer }) {
	const { timer: run, stopwatch, done } = timer;
	const moving = !done && (run ? run.endsAt !== null : stopwatch?.startedAt != null);
	const now = useNow(moving);
	if (done) return <>Time’s up</>;
	if (run) return <>{formatClock(Math.max(0, timerLeft(run, now)), "up")} left</>;
	return <>{stopwatch ? formatClock(elapsed(stopwatch, now)) : ""}</>;
}

/** The right-click menu of a bar item, inside the Notch. */
export function NotchMenu({
	kind,
	content,
	onClose,
	onSettings
}: {
	kind: BarMenu;
	content: NotchMenuContent;
	onClose: () => void;
	onSettings: (id: string) => void;
}) {
	const menu = useRef<HTMLDivElement>(null);
	const closeRef = useRef(onClose);
	closeRef.current = onClose;
	const rowsIn = () => [...(menu.current?.querySelectorAll<HTMLElement>(".bar-menu-row") ?? [])];
	useEffect(() => {
		rowsIn()[0]?.focus();
	}, [kind]);
	useEffect(() => {
		const close = () => closeRef.current();
		const key = (e: KeyboardEvent) => {
			if (isActionKey(e, "Escape")) close();
			else if (e.key === "ArrowDown" || e.key === "ArrowUp") {
				const rows = rowsIn();
				const at = rows.indexOf(document.activeElement as HTMLElement);
				const next = at + (e.key === "ArrowDown" ? 1 : -1);
				rows[(next + rows.length) % rows.length]?.focus();
			} else return;
			e.preventDefault();
		};
		window.addEventListener("keydown", key);
		window.addEventListener("blur", close);
		return () => {
			window.removeEventListener("keydown", key);
			window.removeEventListener("blur", close);
		};
	}, []);
	// Closed first, so a row that opens another view has the last word.
	const press = (row: MenuRow) => {
		if (!row.stays) onClose();
		row.run();
	};
	const { primary } = content;
	return (
		<div
			ref={menu}
			className="bar-menu"
			role="menu"
			aria-label={content.title}
			onClick={(e) => e.stopPropagation()}
		>
			<div className="bar-menu-head">
				<strong dir="auto">{content.title}</strong>
				<span dir="auto">{content.detail}</span>
			</div>
			{primary && (
				<NotchButton
					role="menuitem"
					className="bar-menu-row primary"
					onClick={() => press(primary)}
				>
					<primary.icon size={14} strokeWidth={2.2} aria-hidden="true" />
					{primary.label}
				</NotchButton>
			)}
			{content.rows.map((row) => (
				<NotchButton
					key={row.label}
					role={row.checked === undefined ? "menuitem" : "menuitemcheckbox"}
					aria-checked={row.checked}
					className="bar-menu-row"
					onClick={() => press(row)}
				>
					<span dir="auto">{row.label}</span>
					{row.checked && <Check size={14} strokeWidth={2.4} aria-hidden="true" />}
				</NotchButton>
			))}
			<NotchButton
				role="menuitem"
				className="bar-menu-row quiet"
				onClick={() => {
					onClose();
					onSettings(content.setting);
				}}
			>
				<span>Settings</span>
				<ChevronRight size={13} strokeWidth={2.2} aria-hidden="true" />
			</NotchButton>
		</div>
	);
}
