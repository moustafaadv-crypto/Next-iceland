import {
	CommandSearch,
	CommandSurface,
	CommandFooter,
	useCommandChrome
} from "../command-shell/chrome";
import { canSwitchSurface, recencyItems } from "../clipboard-shell/keyboard";
import { BloomContextMenu } from "../design-system/ContextMenu";
import {
	BloomButton,
	BloomNavigationItem,
	BloomShortcutBadge,
	BloomClipboardCard,
	BloomPreviewPanel,
	BloomIconButton,
	BloomToast
} from "../design-system/controls";
import { nextHomeItem } from "../launcher-shell/home-navigation";
import { useEffect, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import {
	MoreHorizontal,
	ClipboardPaste,
	Copy,
	Pin,
	Trash2,
	Undo2,
	X,
	Search,
	Eye,
	Download,
	Inbox
} from "lucide-react";
import { ClipboardController, move, filteredResults, selection, reveal } from "./model";
import type { Action, Snapshot, Status, ClipFilter } from "./model";
import { initClipboardTheme } from "./theme";
import "../design-system/foundation.css";
import "./shell.css";

export function ClipboardApp() {
	const chrome = useCommandChrome();
	const active = chrome?.active ?? true;
	const activeRef = useRef(active);
	activeRef.current = active;
	const visibleSize = useRef("");
	const generation = useRef(
		window.__BLOOM_LAUNCHER_GENERATION__ ??
			Number(new URLSearchParams(location.search).get("generation"))
	).current;
	const [snapshot, setSnapshot] = useState<Snapshot | null>(null);
	const [error, setError] = useState("");
	const [query, setQuery] = useState("");
	const [pinned, setPinned] = useState(false);
	const [filter, setFilter] = useState<ClipFilter>("All");
	const [fullImage, setFullImage] = useState("");
	const [selectedId, setSelectedId] = useState<number | null>(null);
	const [preview, setPreview] = useState(false);
	const [management, setManagement] = useState<HTMLElement | null>(null);
	const [itemMenu, setItemMenu] = useState<{
		anchor: HTMLElement;
		at: { x: number; y: number };
		id: number;
	} | null>(null);
	const [confirmation, setConfirmation] = useState<{ revision: number; stop: boolean } | null>(
		null
	);
	const [toast, setToast] = useState<number | null>(null);
	const undoButton = useRef<HTMLButtonElement>(null);
	const list = useRef<HTMLDivElement>(null);
	const [busy, setBusy] = useState(false);
	const controller = useRef<ClipboardController | null>(null);
	const alive = useRef(false);
	const pasteOnRelease = useRef<number | null>(null);
	const initializedSelection = useRef(false);
	const input = useRef<HTMLInputElement>(null);
	const cancelClear = useRef<HTMLButtonElement>(null);
	const rows = filteredResults(snapshot?.items ?? [], query, pinned, filter);
	const selected = selection(rows, selectedId);
	const item = rows.find((row) => row.id === selected);
	const menuRow = itemMenu && rows.find((row) => row.id === itemMenu.id);
	useEffect(() => {
		let disposed = false;
		setFullImage("");
		if (active && preview && item?.image)
			void invoke<string>("clipboard_image", { generation, id: item.id })
				.then((src) => {
					if (!disposed) setFullImage(src);
				})
				.catch(() => {
					if (!disposed) setError("Image preview unavailable.");
				});
		return () => {
			disposed = true;
		};
	}, [item?.id, generation, active, preview]);
	const close = () =>
		invoke("clipboard_close", { generation }).catch(() =>
			setError("Could not close Clipboard. Use the Windows close button.")
		);
	useEffect(() => {
		alive.current = true;
		const stopTheme = chrome ? () => {} : initClipboardTheme();
		const value = new ClipboardController(
			{
				snapshot: () => invoke("clipboard_snapshot", { generation }),
				action: (action) => invoke("clipboard_action", { generation, action }),
				listen: (changed) => listen<Status>("clipboard-changed", (event) => changed(event.payload))
			},
			(next, message) => {
				if (alive.current) {
					setSnapshot(next);
					if (next && !initializedSelection.current && next.items.length) {
						initializedSelection.current = true;
						setSelectedId(recencyItems(next.items)[0].id);
					}
					setError(message);
					if (next && !next.status.enabled) {
						setQuery("");
						setPreview(false);
						setSelectedId(null);
					}
				}
			}
		);
		controller.current = value;
		const stopOpened = listen<number>("clipboard-opened", (event) => {
			if (event.payload !== generation) return;
			initializedSelection.current = false;
			setQuery("");
			setPinned(false);
			setFilter("All");
			setPreview(false);
			void value.refresh();
			input.current?.focus();
		});
		void stopOpened.catch(() => {});

		void value.start().then(async () => {
			if (!alive.current) return;
			try {
				await invoke("clipboard_ready", { generation });
				if (alive.current && !chrome) input.current?.focus();
			} catch {
				if (alive.current) setError("Could not prepare Clipboard.");
			}
		});
		return () => {
			alive.current = false;
			value.dispose();
			void stopOpened.then((stop) => stop()).catch(() => {});
			stopTheme();
			controller.current = null;
		};
	}, [generation]);
	useEffect(() => {
		if (!active) {
			pasteOnRelease.current = null;
			setManagement(null);
		}
	}, [active]);
	useEffect(() => {
		if (confirmation !== null) cancelClear.current?.focus();
	}, [confirmation]);
	useEffect(() => {
		if (!active) return;
		if (selected === null) setPreview(false);
		const selectedButton = document.getElementById(`clip-${selected}`);
		const row = selectedButton?.closest<HTMLElement>(".clip-row") ?? selectedButton;
		if (list.current && row) reveal(list.current, row);
	}, [selected, rows.map((row) => row.id).join(",")]);
	useEffect(() => {
		const container = list.current;
		if (!container) return;
		if (activeRef.current)
			visibleSize.current = `${container.clientWidth}:${container.clientHeight}`;
		let frame = 0;
		const show = () => {
			if (!activeRef.current) return;
			const size = `${container.clientWidth}:${container.clientHeight}`;
			if (size === visibleSize.current) return;
			visibleSize.current = size;
			cancelAnimationFrame(frame);
			frame = requestAnimationFrame(() => {
				const row = document.getElementById(`clip-${selected}`)?.closest<HTMLElement>(".clip-row");
				if (row) reveal(container, row);
			});
		};
		const observer = new ResizeObserver(show);
		observer.observe(container);
		const row = document.getElementById(`clip-${selected}`)?.closest<HTMLElement>(".clip-row");
		if (row) observer.observe(row);
		show();
		return () => {
			observer.disconnect();
			cancelAnimationFrame(frame);
		};
	}, [selected]);
	useEffect(() => {
		const id = snapshot?.status.undoId ?? null;
		setToast(id);
		if (id === null) return;
		const timer = window.setTimeout(
			() => {
				if (document.activeElement === undoButton.current) input.current?.focus();
				setToast(null);
				void controller.current?.action({ kind: "dismissUndo", id });
			},
			Math.min(6000, snapshot?.status.undoRemainingMs ?? 0)
		);
		return () => window.clearTimeout(timer);
	}, [snapshot?.status.undoId]);
	const act = async (action: Action) => {
		if (busy) return;
		setSelectedId(selected);
		setBusy(true);
		const ok = await controller.current?.action(action);
		if (!alive.current) return;
		setBusy(false);
		if (ok && action.kind === "delete") input.current?.focus({ preventScroll: true });
		if (!ok && (action.kind === "clear" || action.kind === "clearAndStop")) {
			setConfirmation(null);
			input.current?.focus();
		}
		if (ok && action.kind === "copy") input.current?.focus();
		if (ok && action.kind === "paste" && controller.current?.lastError === null) await close();
		if (ok && (action.kind === "clear" || action.kind === "clearAndStop")) {
			setConfirmation(null);
			setQuery("");
			setPreview(false);
			input.current?.focus();
		}
	};
	const openApps = () =>
		(chrome ? chrome.switchView("apps") : invoke("clipboard_open_launcher", { generation })).catch(
			() => setError("Could not open Apps. Try the Launcher shortcut.")
		);
	const cancel = () => {
		setConfirmation(null);
		input.current?.focus();
	};
	return (
		<CommandSurface
			className="clipboard-shell bloom-design-system"
			aria-label="Bloom Next Clipboard"
			onBlur={(event) => {
				if (!event.currentTarget.contains(event.relatedTarget as Node | null))
					pasteOnRelease.current = null;
			}}
			onKeyUp={(event) => {
				if (event.nativeEvent.isComposing) {
					pasteOnRelease.current = null;
					return;
				}
				if (
					pasteOnRelease.current !== null &&
					!event.altKey &&
					!event.ctrlKey &&
					!event.metaKey &&
					!event.shiftKey &&
					(event.key === "Enter" || event.key === "Alt")
				) {
					const id = pasteOnRelease.current;
					pasteOnRelease.current = null;
					void act({ kind: "paste", id });
				}
			}}
			onKeyDown={(event) => {
				if (event.nativeEvent.isComposing || event.nativeEvent.keyCode === 229) {
					pasteOnRelease.current = null;
					return;
				}
				if (
					pasteOnRelease.current !== null &&
					!["Alt", "Enter"].includes(event.key) &&
					!/^[1-9]$/.test(event.key)
				)
					pasteOnRelease.current = null;
				if (
					event.ctrlKey &&
					!event.altKey &&
					!event.metaKey &&
					!event.shiftKey &&
					!event.repeat &&
					(event.key === "1" ||
						((event.key === "ArrowLeft" || event.key === "ArrowRight") &&
							canSwitchSurface(event.target, input.current)))
				) {
					event.preventDefault();
					void openApps();
					return;
				}
				if (event.key === "Escape") {
					pasteOnRelease.current = null;
					if (event.repeat) return;
					event.preventDefault();
					if (confirmation !== null) cancel();
					else if (preview) {
						setPreview(false);
						input.current?.focus();
					} else void close();
					return;
				}
				if (
					confirmation === null &&
					!busy &&
					item &&
					!event.repeat &&
					event.ctrlKey &&
					!event.altKey &&
					!event.metaKey &&
					!(
						event.target instanceof HTMLInputElement ||
						event.target instanceof HTMLTextAreaElement ||
						(event.target as HTMLElement).isContentEditable
					)
				) {
					if (event.key.toLowerCase() === "c" && !window.getSelection()?.toString()) {
						event.preventDefault();
						void act({ kind: "copy", id: item.id });
						return;
					}
					if (event.key.toLowerCase() === "p") {
						event.preventDefault();
						void act({ kind: "pin", id: item.id });
						return;
					}
					if (event.key.toLowerCase() === "s" && item.image) {
						event.preventDefault();
						void act({ kind: "save", id: item.id });
						return;
					}
				}
				if (
					confirmation === null &&
					!busy &&
					event.altKey &&
					!event.ctrlKey &&
					!event.metaKey &&
					!event.shiftKey &&
					/^[1-9]$/.test(event.key) &&
					canSwitchSurface(event.target, input.current) &&
					!event.repeat
				) {
					event.preventDefault();
					const quick = recencyItems(snapshot?.items ?? [])[Number(event.key) - 1];
					if (quick) pasteOnRelease.current = quick.id;
					return;
				}
				if (confirmation !== null || busy || event.altKey || event.ctrlKey || event.metaKey) return;
				const target = event.target as HTMLElement;
				const inList = !!target.closest("#clipboard-results");
				if (event.key === " " && inList && item?.image && !event.repeat) {
					event.preventDefault();
					setPreview(true);
					return;
				}
				if (target !== input.current && !inList) return;
				if (
					[
						"ArrowDown",
						"ArrowUp",
						"Home",
						"End",
						...(inList ? ["ArrowLeft", "ArrowRight"] : [])
					].includes(event.key)
				) {
					// Home/End retain normal caret editing while the search input has focus.
					if (target.tagName === "INPUT" && ["Home", "End"].includes(event.key)) return;
					if (!rows.length) return;
					event.preventDefault();
					const buttons = [
						...(list.current?.querySelectorAll<HTMLButtonElement>('[role="option"]') ?? [])
					];
					const points = buttons.map((b) => {
						const r = b.getBoundingClientRect();
						return { x: r.left + r.width / 2, y: r.top };
					});
					const at = rows.findIndex((r) => r.id === selected);
					const next = inList
						? (rows[nextHomeItem(points, at, event.key)]?.id ?? selected)
						: event.key === "Home"
							? (rows[0]?.id ?? null)
							: event.key === "End"
								? (rows[rows.length - 1]?.id ?? null)
								: move(rows, selected, event.key === "ArrowDown" ? 1 : -1);
					setSelectedId(next);
					if (inList) document.getElementById(`clip-${next}`)?.focus({ preventScroll: true });
				} else if (
					event.key === "Enter" &&
					item &&
					!event.repeat &&
					(!target.closest("button") || target.getAttribute("role") === "option")
				) {
					event.preventDefault();
					if (event.shiftKey) setPreview(true);
					else pasteOnRelease.current = item.id;
				}
			}}
		>
			<div
				className={`clipboard-main ${toast !== null ? "has-toast" : ""}`}
				inert={confirmation !== null}
			>
				<h1 className="sr-only">Clipboard</h1>
				<CommandSearch
					className="search"
					icon={<Search size={19} />}
					ref={input}
					dir="auto"
					aria-label="Search clipboard history"
					role="combobox"
					aria-expanded={rows.length > 0}
					aria-controls="clipboard-results"
					aria-activedescendant={selected ? `clip-${selected}` : undefined}
					value={query}
					autoComplete="off"
					spellCheck={false}
					onChange={(event) => setQuery(event.target.value)}
					placeholder="Search clipboard…"
				>
					{query && (
						<button
							aria-label="Clear search"
							onClick={() => {
								setQuery("");
								input.current?.focus();
							}}
						>
							<X size={16} />
						</button>
					)}
					{!chrome && (
						<BloomIconButton aria-label="Close Clipboard" onClick={() => void close()}>
							<X size={17} />
						</BloomIconButton>
					)}
				</CommandSearch>
				<nav aria-label="History tools">
					{!chrome && (
						<>
							<BloomNavigationItem onClick={() => void openApps()}>
								Apps <BloomShortcutBadge>Ctrl+1</BloomShortcutBadge>
							</BloomNavigationItem>
							<BloomNavigationItem aria-current="page" onClick={() => input.current?.focus()}>
								Clipboard <BloomShortcutBadge>Ctrl+2</BloomShortcutBadge>
							</BloomNavigationItem>
							<span className="nav-divider" aria-hidden="true" />
						</>
					)}
					{["All", "Text", "Images", "Links"].map((f) => (
						<BloomNavigationItem
							key={f}
							aria-pressed={filter === f}
							onClick={() => setFilter(f as ClipFilter)}
						>
							{f}
						</BloomNavigationItem>
					))}
					<BloomNavigationItem aria-pressed={pinned} onClick={() => setPinned((value) => !value)}>
						<Pin size={14} /> Pinned
					</BloomNavigationItem>
					<BloomIconButton
						aria-label="Clipboard management"
						aria-haspopup="menu"
						aria-expanded={!!management}
						onClick={(e) => setManagement(management ? null : e.currentTarget)}
					>
						<MoreHorizontal size={18} />
					</BloomIconButton>
				</nav>
				<div
					role="status"
					className={snapshot && !snapshot.status.enabled ? "session-status" : "sr-only"}
				>
					{snapshot
						? `${snapshot.status.enabled ? "Monitoring on" : "Monitoring off — enable it in Settings → Clipboard"} · ${rows.length} results / ${snapshot.status.count}`
						: error
							? "History unavailable"
							: "Loading history…"}
				</div>
				{(error || snapshot?.status.error) && (
					<div className="error" role="alert">
						{error || snapshot?.status.error}
						<BloomButton onClick={() => void controller.current?.retry()}>Retry</BloomButton>
					</div>
				)}
				<div className="clipboard-content">
					<div
						id="clipboard-results"
						ref={list}
						tabIndex={0}
						className="results"
						role="listbox"
						aria-label="Clipboard items"
						aria-busy={busy}
					>
						{rows.map((row) => (
							<BloomClipboardCard
								role="presentation"
								className={`clip-row ${selected === row.id ? "selected" : ""}`}
								key={row.id}
								onContextMenu={(event) => {
									event.preventDefault();
									setSelectedId(row.id);
									setManagement(null);
									setItemMenu({
										anchor: event.currentTarget.querySelector<HTMLElement>(".clip-text")!,
										at: { x: event.clientX, y: event.clientY },
										id: row.id
									});
								}}
							>
								<button
									type="button"
									className="clip-text"
									role="option"
									id={`clip-${row.id}`}
									aria-selected={selected === row.id}
									onFocus={() => setSelectedId(row.id)}
									onClick={() => setSelectedId(row.id)}
									onDoubleClick={() => void act({ kind: "paste", id: row.id })}
								>
									{row.pinned && <Pin size={12} aria-label="Pinned" />}
									{row.image ? (
										<img
											className="clip-thumbnail"
											loading="lazy"
											decoding="async"
											src={row.image.thumbnail}
											alt="Copied image"
										/>
									) : (
										<bdi>{row.text.slice(0, 240)}</bdi>
									)}
									<small>
										{row.image
											? "Image"
											: /^https?:\/\/\S+$/.test(row.text.trim())
												? "Link"
												: "Text"}
									</small>
									{row.timestamp && (
										<time dateTime={new Date(row.timestamp).toISOString()}>
											{new Date(row.timestamp).toLocaleTimeString("en", {
												hour: "2-digit",
												minute: "2-digit"
											})}
										</time>
									)}
								</button>
								<div className="row-actions">
									{row.image && (
										<BloomIconButton
											title="Save As · Ctrl+S"
											aria-label="Save image as PNG"
											disabled={busy}
											onClick={() => void act({ kind: "save", id: row.id })}
										>
											<Download size={15} />
										</BloomIconButton>
									)}
									<BloomIconButton
										aria-label="Copy item"
										title="Copy without paste · Ctrl+C"
										disabled={busy}
										onClick={() => void act({ kind: "copy", id: row.id })}
									>
										<Copy size={15} />
									</BloomIconButton>
									<BloomIconButton
										aria-label={row.pinned ? "Unpin item" : "Pin item"}
										aria-pressed={row.pinned}
										disabled={busy}
										onClick={(event) => {
											event.stopPropagation();
											void act({ kind: "pin", id: row.id });
										}}
									>
										<Pin size={15} />
									</BloomIconButton>
									<BloomIconButton
										aria-label="Preview item"
										onClick={() => {
											setSelectedId(row.id);
											setPreview(true);
										}}
									>
										<Eye size={15} />
									</BloomIconButton>
									<BloomIconButton
										aria-label="Delete item"
										disabled={busy}
										onClick={() => void act({ kind: "delete", id: row.id })}
									>
										<Trash2 size={15} />
									</BloomIconButton>
								</div>
							</BloomClipboardCard>
						))}
					</div>
					{snapshot && !rows.length && (
						<p className="empty">
							{snapshot.items.length
								? "No items match this search or filter."
								: snapshot.status.enabled
									? "History is empty. Copy text or an image to get started."
									: "Monitoring is off. Enable it in Settings for this session."}
						</p>
					)}
					{item && (
						<BloomPreviewPanel
							className={`preview ${preview ? "expanded" : ""}`}
							aria-label="Selected item preview"
						>
							<header>
								<strong>
									{preview ? "Preview" : item.image ? "Image details" : "Selected item"}
								</strong>
								<button
									hidden={!preview}
									aria-label="Close preview"
									onClick={() => {
										setPreview(false);
										input.current?.focus();
									}}
								>
									<X size={14} />
								</button>
							</header>
							{item.image ? (
								<img
									className="clip-large-image"
									decoding="async"
									src={fullImage || item.image.thumbnail}
									alt="Selected clipboard image"
								/>
							) : (
								<pre tabIndex={0} dir="auto">
									{item.text}
								</pre>
							)}
							<p className="image-metadata">
								{item.image
									? `Image, ${item.image.width} × ${item.image.height}`
									: `Text, ${item.text.length} characters`}
							</p>
							<BloomButton
								variant="primary"
								className="preview-paste"
								disabled={busy}
								onClick={() => void act({ kind: "paste", id: item.id })}
							>
								<ClipboardPaste size={15} /> Paste
							</BloomButton>
							<div className="preview-actions">
								<BloomButton
									disabled={busy}
									onClick={() => void act({ kind: "copy", id: item.id })}
								>
									<Copy size={13} /> Copy
								</BloomButton>
								<BloomButton disabled={busy} onClick={() => void act({ kind: "pin", id: item.id })}>
									<Pin size={13} /> {item.pinned ? "Unpin" : "Pin"}
								</BloomButton>
								{item.image ? (
									<BloomButton
										disabled={busy}
										onClick={() => void act({ kind: "save", id: item.id })}
									>
										<Download size={13} /> Save As…
									</BloomButton>
								) : (
									<BloomButton
										disabled={busy}
										onClick={() => void act({ kind: "shelf", id: item.id })}
									>
										<Inbox size={13} /> Put on Shelf
									</BloomButton>
								)}
								<BloomButton
									disabled={busy}
									onClick={() => void act({ kind: "delete", id: item.id })}
								>
									<Trash2 size={13} /> Delete
								</BloomButton>
							</div>
						</BloomPreviewPanel>
					)}
				</div>
				<CommandFooter>
					Stays on this PC. May include passwords. Arrows Navigate · Enter Paste · Ctrl+C Copy ·
					Space Image preview · Escape Back
				</CommandFooter>
			</div>
			{menuRow && itemMenu && confirmation === null && (
				<BloomContextMenu
					anchor={itemMenu.anchor}
					at={itemMenu.at}
					title={menuRow.image ? "Image" : menuRow.text.trim().slice(0, 40)}
					close={(restore = true) => {
						if (restore) itemMenu.anchor.focus();
						setItemMenu(null);
					}}
					actions={[
						{
							label: "Paste",
							disabled: busy,
							run: () => void act({ kind: "paste", id: menuRow.id })
						},
						{
							label: "Copy",
							disabled: busy,
							run: () => void act({ kind: "copy", id: menuRow.id })
						},
						menuRow.image
							? {
									label: "Save As…",
									disabled: busy,
									run: () => void act({ kind: "save", id: menuRow.id })
								}
							: {
									label: "Put on Shelf",
									disabled: busy,
									run: () => void act({ kind: "shelf", id: menuRow.id })
								},
						{
							label: menuRow.pinned ? "Unpin" : "Pin",
							disabled: busy,
							run: () => void act({ kind: "pin", id: menuRow.id })
						},
						{ label: "Preview", run: () => setPreview(true) },
						{
							label: "Delete",
							destructive: true,
							disabled: busy,
							run: () => void act({ kind: "delete", id: menuRow.id })
						}
					]}
				/>
			)}
			{management && confirmation === null && (
				<BloomContextMenu
					anchor={management}
					title="Clipboard management"
					close={(restore = true) => {
						if (restore) management.focus();
						setManagement(null);
					}}
					actions={[
						{
							label: "Clear history",
							destructive: true,
							disabled: busy || (!snapshot?.status.enabled && !snapshot?.items.length),
							run: () =>
								snapshot && setConfirmation({ revision: snapshot.status.revision, stop: false })
						},
						{
							label: "Clear & stop monitoring",
							destructive: true,
							disabled: busy || !snapshot?.status.enabled,
							run: () =>
								snapshot && setConfirmation({ revision: snapshot.status.revision, stop: true })
						}
					]}
				/>
			)}
			{toast !== null && snapshot?.status.canUndo && (
				<BloomToast className="undo-toast">
					<span>Item deleted</span>
					<BloomButton
						ref={undoButton}
						disabled={busy}
						onClick={() => void act({ kind: "undo", id: toast })}
					>
						<Undo2 size={14} /> Undo
					</BloomButton>
				</BloomToast>
			)}
			{confirmation !== null && (
				<section
					className="confirm"
					role="alertdialog"
					aria-modal="true"
					aria-labelledby="clear-title"
					aria-describedby="clear-description"
					onKeyDown={(event) => {
						if (event.key === "Tab") {
							event.preventDefault();
							const buttons = Array.from(event.currentTarget.querySelectorAll("button"));
							const current = buttons.indexOf(document.activeElement as HTMLButtonElement);
							buttons[
								(current + (event.shiftKey ? buttons.length - 1 : 1)) % buttons.length
							]?.focus();
						}
					}}
				>
					<h2 id="clear-title">
						{confirmation.stop ? "Clear history and stop monitoring?" : "Clear history?"}
					</h2>
					<p id="clear-description">
						This includes pinned items and Undo, and cannot be undone. The current Windows clipboard
						stays unchanged.{" "}
						{confirmation.stop
							? "Monitoring will stop. If remembering is enabled, the stopped state will be saved."
							: "Monitoring stays unchanged."}
					</p>
					<div>
						<BloomButton ref={cancelClear} disabled={busy} onClick={cancel}>
							Cancel
						</BloomButton>
						<BloomButton
							disabled={busy}
							onClick={() => {
								void act({
									kind: confirmation.stop ? "clearAndStop" : "clear",
									confirmed: true,
									revision: confirmation.revision
								});
							}}
						>
							{confirmation.stop ? "Clear & stop" : "Confirm clear history"}
						</BloomButton>
					</div>
				</section>
			)}
		</CommandSurface>
	);
}
if (!window.__BLOOM_COMMAND_SHELL__)
	createRoot(document.getElementById("root")!).render(<ClipboardApp />);
