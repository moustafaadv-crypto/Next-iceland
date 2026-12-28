import { useEffect, useRef, useState, type KeyboardEvent } from "react";
import { AppWindow, MoreHorizontal, Pin, Plus, ChevronDown, ChevronUp } from "lucide-react";
import { BloomButton, BloomAppTile, BloomIconButton } from "../design-system/controls";
import { homePins, type PinEntry } from "./pins";
import type { UsageEntry } from "./usage";
import { nextHomeItem } from "./home-navigation";

export function AppIcon({ name, icon }: { name: string; icon?: string | null }) {
	const [failed, setFailed] = useState<string | null>(null);
	return (
		<span className="home-app-icon">
			{icon && failed !== icon ? (
				<img src={icon} alt="" aria-hidden="true" onError={() => setFailed(icon)} />
			) : (
				<AppWindow size={25} aria-hidden="true" />
			)}
			<span className="sr-only">{name}</span>
		</span>
	);
}

export {
	BloomContextMenu as AppMenu,
	type BloomMenuAction as AppMenuAction
} from "../design-system/ContextMenu";
export function LauncherHome({
	pins,
	icons,
	columns,
	expanded,
	busy,
	ready,
	loading,
	onAdd,
	onExpand,
	onOpen,
	onMenu,
	onReorder,
	onVisible,
	suggestions,
	recent,
	recording,
	onUsageOpen,
	onUsageMenu
}: {
	suggestions: readonly UsageEntry[];
	recent: readonly UsageEntry[];
	recording: boolean;
	onUsageOpen(entry: UsageEntry): void;
	onUsageMenu(entry: UsageEntry, anchor: HTMLElement): void;
	pins: readonly PinEntry[];
	icons: ReadonlyMap<string, string | null>;
	columns: number;
	expanded: boolean;
	busy: boolean;
	ready: boolean;
	loading: boolean;
	onAdd(): void;
	onExpand(): void;
	onOpen(pin: PinEntry): void;
	onMenu(pin: PinEntry, anchor: HTMLElement): void;
	onReorder(key: string, to: number): void;
	onVisible(ids: string[]): void;
}) {
	const root = useRef<HTMLDivElement>(null),
		drag = useRef<string | null>(null),
		group = homePins(pins, columns, expanded);
	useEffect(() => {
		const elements = [...(root.current?.querySelectorAll<HTMLElement>("[data-catalog-id]") || [])],
			visible = new Set<string>();
		if (typeof IntersectionObserver === "undefined") {
			onVisible(elements.map((e) => e.dataset.catalogId!));
			return;
		}
		const observer = new IntersectionObserver(
			(entries) => {
				for (const e of entries) {
					const id = (e.target as HTMLElement).dataset.catalogId!;
					e.isIntersecting ? visible.add(id) : visible.delete(id);
				}
				onVisible([...visible]);
			},
			{ root: root.current?.closest(".launcher-body"), rootMargin: "20px" }
		);
		elements.forEach((e) => observer.observe(e));
		return () => observer.disconnect();
	}, [pins, expanded, columns, suggestions, recent]);
	const navigate = (e: KeyboardEvent<HTMLButtonElement>, showMenu: () => void) => {
		if (e.nativeEvent.isComposing || e.nativeEvent.keyCode === 229) return;
		if (e.shiftKey && e.key === "F10") {
			e.preventDefault();
			showMenu();
			return;
		}
		if (e.key === "Enter" && e.repeat) {
			e.preventDefault();
			return;
		}
		if (e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return;
		if (["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown", "Home", "End"].includes(e.key)) {
			const buttons = [
					...(root.current?.querySelectorAll<HTMLButtonElement>("[data-home-open]") || [])
				],
				at = buttons.indexOf(e.currentTarget);
			const points = buttons.map((b) => {
				const r = b.getBoundingClientRect();
				return { x: r.left + r.width / 2, y: r.top };
			});
			e.preventDefault();
			buttons[nextHomeItem(points, at, e.key)]?.focus();
		}
	};
	const activity = (title: string, entries: readonly UsageEntry[]) =>
		entries.length > 0 && (
			<section className="home-usage-section" aria-label={title}>
				<h2>{title}</h2>
				<div
					className="home-usage-grid"
					style={{ gridTemplateColumns: "repeat(" + columns + ",minmax(0,1fr))" }}
				>
					{entries.map((entry) => (
						<div className="home-usage-app" key={entry.id} data-usage-key={entry.id}>
							<BloomAppTile
								className="home-usage-launch"
								type="button"
								data-home-open
								data-catalog-id={entry.catalog_id}
								aria-label={"Open " + entry.name}
								title={entry.name + (title === "Suggestions" ? " — " + entry.reason : "")}
								aria-describedby={"reason-" + entry.id}
								disabled={busy}
								onKeyDown={(e) => navigate(e, () => onUsageMenu(entry, e.currentTarget))}
								onContextMenu={(e) => {
									e.preventDefault();
									onUsageMenu(entry, e.currentTarget);
								}}
								onClick={() => onUsageOpen(entry)}
							>
								<AppIcon name={entry.name} icon={icons.get(entry.catalog_id)} />
								<span
									className={`home-app-name${/\s/u.test(entry.name.trim()) ? "" : " single-word"}`}
									dir="auto"
								>
									{entry.name}
								</span>
								<span className="sr-only" id={"reason-" + entry.id}>
									{title === "Suggestions" ? entry.reason : "Recently launched through Bloom."}
								</span>
							</BloomAppTile>
							<BloomIconButton
								className="home-pin-actions"
								type="button"
								aria-label={"Actions for " + entry.name}
								aria-haspopup="menu"
								disabled={busy}
								onClick={(e) => onUsageMenu(entry, e.currentTarget)}
							>
								<MoreHorizontal size={15} />
							</BloomIconButton>
						</div>
					))}
				</div>
			</section>
		);

	return (
		<div ref={root} className="launcher-home" aria-label="Launcher home">
			{pins.length > 0 ? (
				<>
					<div className="home-heading">
						<h2>Pinned apps</h2>
						<BloomButton disabled={busy || !ready} onClick={onAdd}>
							<Plus size={13} />
							Pin apps
						</BloomButton>
					</div>
					<div
						className="home-pin-grid"
						style={{ gridTemplateColumns: `repeat(${columns},minmax(0,1fr))` }}
					>
						{group.visible.map((pin, index) => (
							<div
								className={`home-pin ${pin.catalog_id ? "" : "unavailable"}`}
								key={pin.id}
								data-pin-key={pin.id}
								draggable={!busy}
								onDragStart={(e) => {
									drag.current = pin.id;
									e.dataTransfer.setData("text/plain", pin.id);
									e.dataTransfer.effectAllowed = "move";
								}}
								onDragEnd={() => (drag.current = null)}
								onDragOver={(e) => {
									if (drag.current && !busy) e.preventDefault();
								}}
								onDrop={(e) => {
									e.preventDefault();
									if (drag.current && !busy) {
										onReorder(drag.current, index);
										drag.current = null;
									}
								}}
							>
								<BloomAppTile
									type="button"
									data-pin-open
									data-home-open
									data-catalog-id={pin.catalog_id || undefined}
									aria-disabled={!pin.catalog_id || busy}
									aria-label={`${pin.catalog_id ? "Open" : "Unavailable:"} ${pin.name}`}
									onKeyDown={(e) => navigate(e, () => onMenu(pin, e.currentTarget))}
									onContextMenu={(e) => {
										e.preventDefault();
										onMenu(pin, e.currentTarget);
									}}
									onClick={() => {
										if (pin.catalog_id && !busy) onOpen(pin);
									}}
								>
									<AppIcon
										name={pin.name}
										icon={pin.catalog_id ? icons.get(pin.catalog_id) : null}
									/>
									<span
										className={`home-app-name${/\s/u.test(pin.name.trim()) ? "" : " single-word"}`}
										title={pin.name}
										dir="auto"
									>
										{pin.name}
									</span>
									{!pin.catalog_id && <small>Unavailable</small>}
								</BloomAppTile>
								<BloomIconButton
									type="button"
									className="home-pin-actions"
									aria-label={`Actions for ${pin.name}`}
									aria-haspopup="menu"
									disabled={busy}
									onClick={(e) => onMenu(pin, e.currentTarget)}
								>
									<MoreHorizontal size={15} />
								</BloomIconButton>
							</div>
						))}
					</div>
					{group.hidden > 0 && (
						<button type="button" className="home-show-all" onClick={onExpand}>
							{expanded ? <ChevronUp size={13} /> : <ChevronDown size={13} />}{" "}
							{expanded ? "Show less" : `Show all (${pins.length})`}
						</button>
					)}
				</>
			) : suggestions.length || recent.length ? (
				<div className="home-add-toolbar">
					<BloomButton disabled={busy || !ready} onClick={onAdd}>
						<Plus size={13} />
						Pin apps
					</BloomButton>
				</div>
			) : (
				<section className="home-first-use">
					<span className="home-empty-icon">
						<Pin size={23} />
					</span>
					<h1>{loading ? "Loading your pins…" : "Your apps, one search away."}</h1>
					<p>
						Type to search in English or Arabic, or pin the apps you use every day.
						{recording && (
							<>
								<br />
								Apps you open with Bloom show up here as Recent.
							</>
						)}
					</p>
					{!loading && (
						<BloomButton variant="primary" disabled={busy || !ready} onClick={onAdd}>
							<Plus size={14} />
							Pin apps
						</BloomButton>
					)}
				</section>
			)}
			<div className="home-activity-columns">
				{activity("Suggestions", suggestions)}
				{activity("Recent", recent)}
			</div>
		</div>
	);
}
