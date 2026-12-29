import { useEffect, useRef } from "react";
import {
	Check,
	ChevronLeft,
	ChevronRight,
	Copy,
	GripVertical,
	Inbox,
	Plus,
	Search,
	Type,
	X
} from "lucide-react";
import { NotchButton } from "../design-system/controls";
import type { Shelf, ShelfPreview } from "../hooks/useShelf";
import { isActionKey } from "../keyboardInput";
import {
	counted,
	entriesOf,
	fileSize,
	findSlot,
	isPicture,
	readyFiles,
	shelfCount,
	shortName,
	slotName,
	type ShelfEntry,
	type ShelfSlot
} from "../shelf";
import { ShelfTypeIcon } from "./ShelfTypeIcon";
import "../Shelf.css";

type Previews = Record<string, ShelfPreview>;
const previewOf = (entry: ShelfEntry, previews: Previews) =>
	entry.path ? previews[entry.path] : undefined;

function Picture({ entry, previews }: { entry: ShelfEntry; previews: Previews }) {
	const preview = previewOf(entry, previews);
	if (entry.type === "text") return <Type size={16} strokeWidth={2.2} aria-hidden="true" />;
	if (preview?.thumb) return <img src={preview.thumb} alt="" draggable={false} />;
	return <ShelfTypeIcon name={entry.name} folder={!!preview?.folder} size={22} />;
}

/**
 * Press and move takes the files; press and let go is a click. The pointer is
 * captured, so a quick move that leaves the tile still counts.
 */
function usePick(onTake: (held: () => boolean) => void) {
	const held = useRef(false);
	const start = useRef<{ x: number; y: number } | null>(null);
	const moved = useRef(false);
	return {
		moved,
		handlers: {
			onPointerDown: (e: React.PointerEvent<HTMLElement>) => {
				moved.current = false;
				if (e.button !== 0 || (e.target as HTMLElement).closest("[data-no-drag]")) return;
				start.current = { x: e.clientX, y: e.clientY };
				held.current = true;
				e.currentTarget.setPointerCapture(e.pointerId);
			},
			onPointerMove: (e: React.PointerEvent) => {
				if (!start.current) return;
				if (Math.hypot(e.clientX - start.current.x, e.clientY - start.current.y) < 6) return;
				start.current = null;
				moved.current = true;
				onTake(() => held.current);
			},
			onPointerUp: () => {
				start.current = null;
				held.current = false;
			},
			onPointerCancel: () => {
				start.current = null;
				held.current = false;
			}
		}
	};
}

function Tile({
	slot,
	shelf,
	onHover,
	onSelect
}: {
	slot: ShelfSlot;
	shelf: Shelf;
	onHover: (id: string | null) => void;
	onSelect: () => void;
}) {
	const picked = shelf.selected.has(slot.id);
	const { handlers, moved } = usePick(
		(held) =>
			void shelf.take(
				picked ? shelf.shown.filter((item) => shelf.selected.has(item.id)) : [slot],
				held
			)
	);
	const missing = slot.type === "file" && !!slot.missing;
	const preview = slot.type === "file" ? previewOf(slot, shelf.previews) : undefined;
	const words = slot.type === "text" ? slot.text : !preview?.thumb ? preview?.text : null;
	const name = slotName(slot);
	return (
		<div
			className={`shelf-tile ${picked ? "selected" : ""} ${missing ? "missing" : ""}`}
			role="button"
			tabIndex={0}
			data-shelf-tile={slot.id}
			aria-label={missing ? `${name}, missing` : name}
			aria-pressed={shelf.selected.size > 0 ? picked : undefined}
			{...handlers}
			onClick={(e) => {
				if (moved.current) return;
				if (e.ctrlKey) {
					shelf.toggleSelected(slot.id);
					onSelect();
				} else shelf.activate(slot);
			}}
			onContextMenu={(e) => {
				e.preventDefault();
				shelf.setMenu({ kind: "item", id: slot.id });
			}}
			onPointerEnter={() => onHover(slot.id)}
			onPointerLeave={() => onHover(null)}
			onFocus={() => onHover(slot.id)}
		>
			<div className="shelf-thumb">
				{slot.type === "stack" ? (
					<span className="shelf-stack">
						{slot.items.slice(0, 3).map((entry) => (
							<span key={entry.id}>
								<Picture entry={entry} previews={shelf.previews} />
							</span>
						))}
					</span>
				) : words ? (
					<span className="shelf-words" dir="auto">
						{words.slice(0, 240)}
					</span>
				) : (
					<Picture entry={slot} previews={shelf.previews} />
				)}
				{missing && <span className="shelf-missing">Missing</span>}
			</div>
			<span className="shelf-name">
				{slot.used && !missing && <Check size={9} strokeWidth={3.4} aria-hidden="true" />}
				<span dir="auto">{shortName(name, slot.used ? 12 : 14)}</span>
			</span>
			<NotchButton
				className="shelf-remove"
				tabIndex={-1}
				data-no-drag
				aria-label={`Remove ${name} from Shelf`}
				onClick={(e) => {
					e.stopPropagation();
					shelf.remove([slot.id]);
				}}
			>
				<X size={10} strokeWidth={3} aria-hidden="true" />
			</NotchButton>
		</div>
	);
}

const about = (slot: ShelfSlot) => {
	if (slot.type === "stack") return "Click to see them, drag to take them all";
	if (slot.type === "text") return "Text, click to copy";
	if (slot.missing) return `${shortName(slot.name, 26)}: moved or deleted`;
	return [shortName(slot.name, 30), slot.size ? fileSize(slot.size) : null, slot.used && "used"]
		.filter(Boolean)
		.join(", ");
};

function Foot({ shelf, hovered }: { shelf: Shelf; hovered: string | null }) {
	if (shelf.plan) return null;
	if (shelf.toast)
		return (
			<>
				<span role="status">{shelf.toast.text}</span>
				{shelf.toast.undo && <NotchButton onClick={shelf.undo}>Undo</NotchButton>}
			</>
		);
	const under = hovered && hovered !== shelf.fresh ? findSlot(shelf.slots, hovered) : undefined;
	if (under) return <span>{about(under)}</span>;
	const fresh = shelf.fresh ? findSlot(shelf.slots, shelf.fresh) : undefined;
	if (fresh && fresh.type !== "text" && !(fresh.type === "file" && fresh.missing))
		return (
			<>
				<NotchButton onClick={() => void shelf.copyPath(fresh)}>
					{fresh.type === "stack" ? "Copy paths" : "Copy path"}
				</NotchButton>
				{fresh.type === "file" && isPicture(fresh) && (
					<NotchButton onClick={() => void shelf.makeSmaller(fresh)}>Make smaller</NotchButton>
				)}
			</>
		);
	if (shelf.shown.length === 0) return null;
	return (
		<>
			<span>
				{shelf.selected.size > 0
					? `${counted(shelf.selected.size, "item")} selected`
					: "Click to open, drag to take a copy"}
			</span>
			{!shelf.group && <NotchButton onClick={() => shelf.clear(false)}>Clear</NotchButton>}
		</>
	);
}

interface Row {
	label: string;
	run: () => void;
	primary?: boolean;
}
function menuOf(shelf: Shelf): { title: string; detail: string; rows: Row[] } | null {
	const target = shelf.menu;
	if (!target) return null;
	if (target.kind === "shelf") {
		const files = readyFiles(shelf.slots).length;
		const used = shelf.slots.filter((slot) => slot.used).length;
		const open = { label: "Open Shelf", run: () => shelf.setMenu(null) };
		return {
			title: "Shelf",
			detail: shelfCount(shelf.slots),
			rows: [
				...(files > 0
					? [
							{ label: "Copy all files", run: () => void shelf.copy(shelf.slots), primary: true },
							open
						]
					: [{ ...open, primary: true }]),
				...(used > 0 && used < shelf.slots.length
					? [{ label: `Clear used (${used})`, run: () => shelf.clear(true) }]
					: []),
				{ label: "Clear Shelf", run: () => shelf.clear(false) }
			]
		};
	}
	const slot = findSlot(shelf.slots, target.id);
	if (!slot) return null;
	const title = shortName(slotName(slot), 24);
	const remove = { label: "Remove from Shelf", run: () => shelf.remove([slot.id]) };
	const path = (label: string) => ({ label, run: () => void shelf.copyPath(slot) });
	if (slot.type === "text")
		return {
			title: "Text",
			detail: counted((slot.text ?? "").trim().split(/\s+/).length, "word"),
			rows: [{ label: "Copy text", run: () => void shelf.copy([slot]), primary: true }, remove]
		};
	if (slot.type === "stack")
		return {
			title,
			detail: "Dropped together",
			rows: [
				{
					label: `Copy ${counted(readyFiles([slot]).length, "file")}`,
					run: () => void shelf.copy([slot]),
					primary: true
				},
				path("Copy paths"),
				remove
			]
		};
	if (slot.missing)
		return {
			title,
			detail: "Moved or deleted",
			rows: [
				{ label: "Find it…", run: () => void shelf.find(slot), primary: true },
				path("Copy old path"),
				remove
			]
		};
	return {
		title,
		detail: slot.size ? fileSize(slot.size) : "",
		rows: [
			{ label: "Copy file", run: () => void shelf.copy([slot]), primary: true },
			path("Copy path"),
			...(isPicture(slot)
				? [{ label: "Make smaller", run: () => void shelf.makeSmaller(slot) }]
				: []),
			remove
		]
	};
}

/** What the open Shelf needs below the bar; its rows have fixed sizes. */
export function shelfHeight(shelf: Shelf): number {
	const menu = menuOf(shelf);
	return menu ? 84 + (menu.rows.length - 1) * 34 + 40 : 182;
}

function Menu({ shelf, onSettings }: { shelf: Shelf; onSettings: () => void }) {
	const menu = menuOf(shelf);
	const first = useRef<HTMLDivElement>(null);
	useEffect(() => {
		first.current?.querySelector<HTMLElement>("[role=menuitem]")?.focus();
	}, []);
	if (!menu) return null;
	const Icon = menu.rows[0].label.startsWith("Copy")
		? Copy
		: menu.rows[0].label.startsWith("Find")
			? Search
			: Inbox;
	return (
		<div ref={first} className="shelf-menu" role="menu" aria-label={menu.title}>
			<div className="shelf-menu-head">
				<NotchButton
					className="shelf-back"
					aria-label="Back to Shelf"
					onClick={() => shelf.setMenu(null)}
				>
					<ChevronLeft size={14} aria-hidden="true" />
				</NotchButton>
				<strong dir="auto">{menu.title}</strong>
				<span>{menu.detail}</span>
			</div>
			{menu.rows.map((row) => (
				<NotchButton
					key={row.label}
					role="menuitem"
					className={`shelf-menu-row ${row.primary ? "primary" : ""}`}
					onClick={row.run}
				>
					{row.primary && <Icon size={14} strokeWidth={2.2} aria-hidden="true" />}
					{row.label}
				</NotchButton>
			))}
			<NotchButton role="menuitem" className="shelf-menu-row quiet" onClick={onSettings}>
				Settings
				<ChevronRight size={13} aria-hidden="true" />
			</NotchButton>
		</div>
	);
}

interface ShelfPanelProps {
	shelf: Shelf;
	hovered: string | null;
	onHover: (id: string | null) => void;
	/** The Notch takes the keyboard, and stays open until something else does. */
	onKeyboard: () => void;
	onClose: () => void;
	onSettings: () => void;
}

export function ShelfPanel({
	shelf,
	hovered,
	onHover,
	onKeyboard,
	onClose,
	onSettings
}: ShelfPanelProps) {
	const panel = useRef<HTMLDivElement>(null);
	const row = useRef<HTMLDivElement>(null);
	const glide = useRef<{ to: number; frame: number } | null>(null);
	const { shown, plan, group } = shelf;
	const picked = shown.filter((slot) => shelf.selected.has(slot.id));
	const list = picked.length > 0 ? picked : shown;
	const takeable = readyFiles(list).length;
	const { handlers, moved } = usePick((held) => void shelf.take(list, held));

	useEffect(
		() => () => {
			if (glide.current) cancelAnimationFrame(glide.current.frame);
		},
		[]
	);
	// The newest is in front; a stack opens at its first file.
	useEffect(() => {
		if (row.current) row.current.scrollLeft = 0;
	}, [shelf.fresh, group?.id]);

	// The wheel eases towards where it was turned to, over the whole panel.
	const onWheel = (e: React.WheelEvent) => {
		const el = row.current;
		if (!el) return;
		const most = el.scrollWidth - el.clientWidth;
		if (most <= 0) return;
		e.stopPropagation();
		const unit = e.deltaMode === 1 ? 40 : e.deltaMode === 2 ? el.clientWidth : 1;
		const from = glide.current?.to ?? el.scrollLeft;
		const to = Math.max(0, Math.min(most, from + (e.deltaY + e.deltaX) * unit));
		if (glide.current) {
			glide.current.to = to;
			return;
		}
		const step = () => {
			const now = glide.current;
			if (!now) return;
			const before = el.scrollLeft;
			if (Math.abs(now.to - before) >= 0.5) el.scrollLeft += (now.to - before) * 0.22;
			// At fractional scales a small step can round back to where it was.
			if (el.scrollLeft === before) {
				el.scrollLeft = now.to;
				glide.current = null;
				return;
			}
			now.frame = requestAnimationFrame(step);
		};
		glide.current = { to, frame: requestAnimationFrame(step) };
	};

	const onKeyDown = (e: React.KeyboardEvent) => {
		const ctrl = e.ctrlKey && !e.altKey && !e.shiftKey;
		const tiles = [...(panel.current?.querySelectorAll<HTMLElement>("[data-shelf-tile]") ?? [])];
		const focused = document.activeElement as HTMLElement | null;
		const at = focused ? tiles.indexOf(focused) : -1;
		const ids =
			shelf.selected.size > 0
				? [...shelf.selected]
				: at >= 0
					? [tiles[at].dataset.shelfTile as string]
					: [];
		const items = ids.flatMap((id) => findSlot(shelf.slots, id) ?? []);
		if (isActionKey(e, "Escape")) {
			if (shelf.menu) shelf.setMenu(null);
			else if (group) shelf.closeGroup();
			else onClose();
		} else if (shelf.menu) {
			if (e.key !== "ArrowDown" && e.key !== "ArrowUp") return;
			const rows = [...(panel.current?.querySelectorAll<HTMLElement>("[role=menuitem]") ?? [])];
			const step = e.key === "ArrowDown" ? 1 : -1;
			const next = rows.indexOf(document.activeElement as HTMLElement) + step;
			rows[(next + rows.length) % rows.length]?.focus();
		} else if (e.key === "ArrowRight" || e.key === "ArrowLeft") {
			const next = at + (e.key === "ArrowRight" ? 1 : -1);
			tiles[Math.max(0, Math.min(tiles.length - 1, next))]?.focus();
		} else if (isActionKey(e, "Enter") && at >= 0) {
			if (items[0]) shelf.activate(items[0]);
		} else if (isActionKey(e, "Delete") && ids.length > 0) {
			shelf.remove(ids);
			requestAnimationFrame(() => {
				const left = panel.current?.querySelectorAll<HTMLElement>("[data-shelf-tile]");
				left?.[Math.max(0, Math.min(left.length - 1, at))]?.focus();
			});
		} else if (ctrl && !e.repeat && e.code === "KeyA") shelf.selectAll();
		else if (ctrl && !e.repeat && e.code === "KeyC" && items.length > 0) void shelf.copy(items);
		else if (ctrl && !e.repeat && e.code === "KeyV") void shelf.paste();
		else if (ctrl && !e.repeat && e.code === "KeyZ") shelf.undo();
		else return;
		e.preventDefault();
		e.stopPropagation();
	};

	const title = plan
		? plan.already
			? "Already on the Shelf"
			: plan.refused
				? "Shelf is full of texts"
				: "Drop to keep"
		: group
			? counted(group.items.length, "file")
			: "Shelf";
	const detail = plan
		? plan.refused
			? "Remove one first"
			: plan.leaves
				? `Full, ${shortName(slotName(plan.leaves), 18)} will leave`
				: ""
		: group
			? ""
			: shelfCount(shelf.slots);

	return (
		<div
			ref={panel}
			className="shelf-panel"
			onClick={(e) => e.stopPropagation()}
			onWheel={onWheel}
			onKeyDown={onKeyDown}
		>
			{shelf.menu ? (
				<Menu key={JSON.stringify(shelf.menu)} shelf={shelf} onSettings={onSettings} />
			) : (
				<>
					<div className="shelf-head">
						{group && !plan && (
							<NotchButton
								className="shelf-back"
								aria-label="Back to Shelf"
								onClick={shelf.closeGroup}
							>
								<ChevronLeft size={14} aria-hidden="true" />
							</NotchButton>
						)}
						<strong>{title}</strong>
						<span>{detail}</span>
						{!plan && takeable > 1 && (
							<NotchButton
								className="shelf-take"
								title="Drag them out together, or click to copy"
								{...handlers}
								onClick={() => {
									if (!moved.current) void shelf.copy(list);
								}}
							>
								<GripVertical size={12} strokeWidth={2.6} aria-hidden="true" />
								{picked.length > 0 ? `Take ${takeable}` : `Take all ${takeable}`}
							</NotchButton>
						)}
					</div>
					<div ref={row} className="shelf-row">
						{plan && !plan.already && !plan.refused && (
							<div className="shelf-tile shelf-slot">
								<div className="shelf-thumb">
									<Plus size={20} aria-hidden="true" />
								</div>
								<span className="shelf-name">
									{plan.paths.length > 1 ? counted(plan.paths.length, "file") : ""}
								</span>
							</div>
						)}
						{shown.map((slot) => (
							<Tile
								key={slot.id}
								slot={slot}
								shelf={shelf}
								onHover={onHover}
								onSelect={onKeyboard}
							/>
						))}
						{shown.length === 0 && !plan && (
							<div className="shelf-empty">
								<span>Drag files or text here</span>
								<NotchButton onClick={() => void shelf.paste()}>Paste</NotchButton>
							</div>
						)}
					</div>
					<div className="shelf-foot">
						<Foot shelf={shelf} hovered={hovered} />
					</div>
				</>
			)}
		</div>
	);
}

/** Left of the closed Notch while the Shelf holds something. */
export function ShelfCapsule({
	shelf,
	onOpen,
	onMenu
}: {
	shelf: Shelf;
	onOpen: () => void;
	onMenu: () => void;
}) {
	const { handlers, moved } = usePick((held) => void shelf.take(shelf.slots, held));
	const newest = shelf.slots[0];
	const count = shelf.slots.reduce((sum, slot) => sum + entriesOf(slot).length, 0);
	if (!newest) return null;
	return (
		<NotchButton
			className="shelf-capsule"
			aria-label={`Open Shelf, ${counted(count, "item")}`}
			{...handlers}
			onClick={(e) => {
				e.stopPropagation();
				if (!moved.current) onOpen();
			}}
			onContextMenu={(e) => {
				e.preventDefault();
				e.stopPropagation();
				onMenu();
			}}
		>
			<span className="shelf-capsule-art">
				<Picture entry={entriesOf(newest)[0]} previews={shelf.previews} />
			</span>
			<span className="digits">{count}</span>
		</NotchButton>
	);
}
