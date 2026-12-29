import { CalendarDays, Headphones, House, Inbox, SlidersHorizontal } from "lucide-react";
import { NotchButton } from "../design-system/controls";
import type { NotchPage } from "../notchPages";

const LOOK = {
	home: ["Home", House],
	calendar: ["Calendar", CalendarDays],
	"command-center": ["Controls", SlidersHorizontal],
	devices: ["Devices", Headphones],
	shelf: ["Shelf", Inbox]
} as const;

/** The icons under every page of the open Notch. */
export function NotchNav({
	pages,
	current,
	onOpen
}: {
	pages: readonly NotchPage[];
	current: NotchPage;
	onOpen: (page: NotchPage) => void;
}) {
	return (
		<nav className="notch-nav" aria-label="Notch pages" onClick={(e) => e.stopPropagation()}>
			{pages.map((page) => {
				const [label, Icon] = LOOK[page];
				return (
					<NotchButton
						key={page}
						className="notch-nav-item"
						aria-label={label}
						aria-current={page === current ? "page" : undefined}
						title={label}
						onClick={() => onOpen(page)}
					>
						<Icon size={15} strokeWidth={2.2} aria-hidden="true" />
						{page === current && <span>{label}</span>}
					</NotchButton>
				);
			})}
		</nav>
	);
}
