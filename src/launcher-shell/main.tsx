import {
	CommandSearch,
	CommandSurface,
	CommandFooter,
	useCommandChrome
} from "../command-shell/chrome";
import { canSwitchSurface } from "../clipboard-shell/keyboard";
import { BloomNavigationItem, BloomShortcutBadge } from "../design-system/controls";
import { useEffect, useMemo, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import {
	Search,
	X,
	RefreshCw,
	ClipboardList,
	Grid2X2,
	ArrowLeft,
	Inbox,
	MoreHorizontal,
	Pin,
	Settings
} from "lucide-react";
import { initTheme } from "../theme";
import { canFocusSession, currentGeneration, shouldDismiss } from "./session";
import { CatalogController } from "./catalog";
import type { CatalogState } from "./catalog";
import { LaunchController } from "./launch";
import type { LaunchState } from "./launch";
import { BloomButton, BloomNotice, NotchButton } from "../design-system/controls";
import { LauncherHome, AppIcon, AppMenu, type AppMenuAction } from "./home";
import { PinsController, reorderedPins, type PinsState, type PinEntry } from "./pins";
import type { CatalogApp } from "./catalog";
import { UsageController, usageSections, type UsageState } from "./usage";
import { searchesShelf } from "../shelf";
import { findSettings, pageLabel } from "../settings/catalog";
import "../design-system/foundation.css";
import "./shell.css";

declare global {
	interface Window {
		readonly __BLOOM_LAUNCHER_GENERATION__?: number;
		__BLOOM_COMMAND_SHELL__?: boolean;
	}
}
const generation = currentGeneration(window.__BLOOM_LAUNCHER_GENERATION__);

export function LauncherShell() {
	const chrome = useCommandChrome();
	const input = useRef<HTMLInputElement>(null);
	const alive = useRef(false);
	const closing = useRef(false);
	const destinationPending = useRef(false);
	const [openingClipboard, setOpeningClipboard] = useState(false);
	const updateStarted = useRef(0);
	const [error, setError] = useState("");
	const [catalog, setCatalog] = useState<CatalogState | null>(null);
	const catalogController = useRef<CatalogController | null>(null);
	const launchController = useRef<LaunchController | null>(null);
	const [launch, setLaunch] = useState<LaunchState | null>(null);
	const shell = useRef<HTMLElement>(null),
		body = useRef<HTMLDivElement>(null),
		content = useRef<HTMLDivElement>(null);
	const selectedApp = useRef<CatalogApp | null>(null),
		pinsController = useRef<PinsController | null>(null);
	const usageController = useRef<UsageController | null>(null);
	const [usage, setUsage] = useState<UsageState>({ data: null, loading: true, error: null });
	const [pins, setPins] = useState<PinsState>({
		data: null,
		loading: true,
		busy: false,
		error: null
	});
	const [adding, setAdding] = useState(false),
		[expanded, setExpanded] = useState(false),
		[columns, setColumns] = useState(5),
		[limit, setLimit] = useState(20);
	const [menu, setMenu] = useState<{
		app: CatalogApp;
		pin?: PinEntry;
		anchor: HTMLElement;
		catalogId?: string;
	} | null>(null);
	const launchBlocked = launch
		? ["pending", "accepted", "uncertain", "closing"].includes(launch.phase)
		: false;
	const openClipboard = async () => {
		if (!generation || closing.current || destinationPending.current || launchBlocked) return;
		destinationPending.current = true;
		setOpeningClipboard(true);
		try {
			if (chrome) await chrome.switchView("clipboard");
			else await invoke("launcher_open_clipboard", { generation });
		} catch {
			if (alive.current) setError("Could not open Clipboard. Retry from Launcher or Settings.");
		} finally {
			destinationPending.current = false;
			if (alive.current) setOpeningClipboard(false);
		}
	};
	// Its name typed in Search opens the Shelf in the Notch, keyboard and all.
	const [shelfChosen, setShelfChosen] = useState(true);
	const openShelf = async () => {
		if (!generation || closing.current || launchBlocked) return;
		closing.current = true;
		launchController.current?.close();
		try {
			await invoke("launcher_open_shelf", { generation });
		} catch {
			if (alive.current) {
				closing.current = false;
				setError("Could not open the Shelf. Try again.");
			}
		}
	};
	// Settings come after the apps, so an app is always the first choice.
	const [settingAt, setSettingAt] = useState(-1);
	const openSetting = async (id: string) => {
		if (!generation || closing.current || launchBlocked) return;
		closing.current = true;
		launchController.current?.close();
		try {
			await invoke("launcher_open_setting", { generation, id });
		} catch {
			if (alive.current) {
				closing.current = false;
				setError("Could not open Settings. Try again.");
			}
		}
	};
	const dismiss = async () => {
		if (!generation || closing.current) return;
		closing.current = true;
		launchController.current?.close();
		try {
			await invoke("launcher_shell_dismiss", { generation });
		} catch {
			if (alive.current) {
				closing.current = false;
				setError("Could not close Launcher. Use your shortcut or switch to another window.");
			}
		}
	};
	useEffect(() => {
		alive.current = true;
		if (chrome)
			return () => {
				alive.current = false;
				closing.current = true;
			};
		const stopTheme = initTheme();
		let stop: (() => void) | undefined;
		let frame = 0;
		const focus = () => {
			if (
				!generation ||
				!canFocusSession(
					generation,
					generation,
					alive.current && !closing.current,
					document.hasFocus()
				)
			)
				return;
			input.current?.focus({ preventScroll: true });
			if (document.activeElement === input.current)
				void invoke("launcher_shell_input_ready", { generation }).catch(() => {});
		};
		window.addEventListener("focus", focus);
		void (async () => {
			try {
				if (!generation) throw new Error("No native session");
				stop = await listen<number>("launcher-shell-focus", (event) => {
					if (
						canFocusSession(
							generation,
							event.payload,
							alive.current && !closing.current,
							document.hasFocus()
						)
					) {
						cancelAnimationFrame(frame);
						frame = requestAnimationFrame(focus);
					}
				});
				if (!alive.current) {
					stop();
					return;
				}
				input.current?.focus({ preventScroll: true });
				await invoke("launcher_shell_ready", { generation });
			} catch {
				if (alive.current)
					setError("Could not prepare Launcher. Try opening it again with your shortcut.");
			}
		})();
		return () => {
			alive.current = false;
			closing.current = true;
			cancelAnimationFrame(frame);
			stop?.();
			stopTheme();
			window.removeEventListener("focus", focus);
		};
	}, []);

	useEffect(() => {
		if (!generation) return;
		const controller = new CatalogController(
			{
				snapshot: (refresh) => invoke("launcher_catalog_snapshot", { generation, refresh }),
				icons: (ids) => invoke("launcher_catalog_icons", { generation, ids }),
				listen: (event, callback) => listen(event, callback)
			},
			(state) => {
				updateStarted.current = performance.now();
				setCatalog(state);
			}
		);
		catalogController.current = controller;
		void controller.start();
		return () => {
			controller.dispose();
			catalogController.current = null;
		};
	}, []);
	useEffect(() => {
		if (!generation) return;
		const controller = new LaunchController(
			generation,
			() => {
				const state = catalogController.current?.state;
				return (
					selectedApp.current ?? state?.results.find((app) => app.id === state.selectedId) ?? null
				);
			},
			(request) => invoke("launcher_launch_selected", { request }),
			setLaunch
		);
		launchController.current = controller;
		return () => {
			controller.dispose();
			launchController.current = null;
		};
	}, []);
	useEffect(() => {
		if (!generation) return;
		const controller = new PinsController(
			{
				snapshot: () => invoke("launcher_pins_snapshot", { generation }),
				mutate: (expectedRevision, action) =>
					invoke("launcher_pins_mutate", { request: { generation, expectedRevision, action } })
			},
			setPins
		);
		pinsController.current = controller;
		void controller.refresh();
		let stop: (() => void) | undefined;
		let live = true;
		void listen<{ key: string }>("settings-changed", (e) => {
			if (e.payload.key === "bloom-launcher-shortcut") void controller.refresh();
		})
			.then((unlisten) => {
				if (live) stop = unlisten;
				else unlisten();
			})
			.catch(() => {});
		return () => {
			live = false;
			stop?.();
			controller.dispose();
			pinsController.current = null;
		};
	}, []);
	useEffect(() => {
		if (!generation) return;
		const controller = new UsageController(
			() => invoke("launcher_usage_snapshot", { generation }),
			setUsage
		);
		usageController.current = controller;
		void controller.refresh();
		let stop: (() => void) | undefined;
		let live = true;
		void listen("launcher-usage-changed", () => void controller.refresh())
			.then((unlisten) => {
				if (live) stop = unlisten;
				else unlisten();
			})
			.catch(() => {});
		return () => {
			live = false;
			stop?.();
			controller.dispose();
			usageController.current = null;
		};
	}, []);
	useEffect(() => {
		if (catalog?.initialized) void usageController.current?.refresh();
	}, [catalog?.initialized, catalog?.revision, pins.data?.revision]);
	const activity = useMemo(
		() => usageSections(pins.data?.entries || [], usage.error ? null : usage.data),
		[pins.data, usage.data, usage.error]
	);
	useEffect(() => {
		if (catalog?.initialized) void pinsController.current?.refresh();
	}, [catalog?.revision, catalog?.initialized]);
	useEffect(() => {
		if (!shell.current) return;
		const observer = new ResizeObserver(() => {
			const width = shell.current!.clientWidth;
			setColumns(Math.max(2, Math.min(6, Math.floor((width - 32 + 8) / 100))));
			setMenu(null);
		});
		observer.observe(shell.current);
		return () => observer.disconnect();
	}, []);
	const searching = !!catalog?.query.trim();
	const showShelf = searching && !adding && searchesShelf(catalog?.query ?? "");
	const query = catalog?.query.trim() ?? "";
	const settingRows = useMemo(
		() => (searching && !adding && query.length > 1 ? findSettings(query, 3) : []),
		[searching, adding, query]
	);
	const resultApps = searching
		? catalog?.results || []
		: adding
			? catalog?.entries.slice(0, limit) || []
			: [];
	// With no app to choose, the first setting is chosen.
	const settingChosen =
		settingAt >= 0
			? Math.min(settingAt, settingRows.length - 1)
			: resultApps.length === 0 && !(showShelf && shelfChosen)
				? Math.min(0, settingRows.length - 1)
				: -1;
	const onShelfRow = showShelf && shelfChosen && settingChosen < 0;
	const resultCount = resultApps.length + settingRows.length + Number(showShelf);
	const blocked = launchBlocked || openingClipboard || pins.busy;
	const closeMenu = (restore = true) => {
		const anchor = menu?.anchor;
		setMenu(null);
		if (restore)
			requestAnimationFrame(() => (anchor?.isConnected ? anchor.focus() : input.current?.focus()));
	};
	const openApp = (app: CatalogApp, detail = 1) => {
		if (blocked || closing.current) return;
		selectedApp.current = app;
		launchController.current?.click(detail);
	};
	const mutate = (action: Parameters<PinsController["mutate"]>[0]) => {
		if (!blocked) void pinsController.current?.mutate(action);
	};
	const changeOrder = (id: string, to: number) => {
		if (pins.data) mutate({ op: "reorder", order: reorderedPins(pins.data.entries, id, to) });
	};
	const openMenu = (app: CatalogApp, anchor: HTMLElement, pin?: PinEntry, catalogId?: string) => {
		if (blocked) return;
		selectedApp.current = app;
		setMenu({ app, anchor, pin, catalogId });
	};
	const actions: AppMenuAction[] = menu
		? [
				{
					label: "Open",
					disabled: blocked || pins.loading || (!!menu.pin && !menu.pin.catalog_id),
					run: () => openApp(menu.app)
				},
				...(menu.pin
					? [
							{
								label: "Unpin from Launcher",
								disabled: blocked || pins.loading || !pins.data || !!pins.error,
								run: () => mutate({ op: "unpin", key: menu.pin!.id })
							},
							{
								label: "Move earlier",
								disabled:
									blocked ||
									pins.loading ||
									!!pins.error ||
									!pins.data ||
									pins.data.entries.findIndex((p) => p.id === menu.pin!.id) <= 0,
								run: () =>
									changeOrder(
										menu.pin!.id,
										pins.data!.entries.findIndex((p) => p.id === menu.pin!.id) - 1
									)
							},
							{
								label: "Move later",
								disabled:
									blocked ||
									pins.loading ||
									!!pins.error ||
									!pins.data ||
									pins.data.entries.findIndex((p) => p.id === menu.pin!.id) >=
										pins.data.entries.length - 1,
								run: () =>
									changeOrder(
										menu.pin!.id,
										pins.data!.entries.findIndex((p) => p.id === menu.pin!.id) + 1
									)
							}
						]
					: [
							{
								label: "Pin to Launcher",
								disabled: blocked || pins.loading || !pins.data || !!pins.error,
								run: () => mutate({ op: "pin", id: menu.catalogId ?? menu.app.id })
							}
						])
			]
		: [];
	useEffect(() => {
		if (!searching && !adding) return;
		const visible = new Set<string>();
		const observer = new IntersectionObserver(
			(entries) => {
				for (const entry of entries) {
					const id = (entry.target as HTMLElement).dataset.liveIconId!;
					entry.isIntersecting ? visible.add(id) : visible.delete(id);
				}
				catalogController.current?.setVisibleIcons([...visible]);
			},
			{ root: body.current, rootMargin: "20px" }
		);
		content.current
			?.querySelectorAll<HTMLElement>("[data-live-icon-id]")
			.forEach((e) => observer.observe(e));
		return () => observer.disconnect();
	}, [catalog?.results, adding, limit, searching]);
	useEffect(() => {
		if (catalog?.selectedId)
			document
				.getElementById(`catalog-row-${catalog.selectedId}`)
				?.scrollIntoView({ block: "nearest" });
	}, [catalog?.selectedId]);
	useEffect(() => {
		const frame = requestAnimationFrame(() => {
			if (catalog && updateStarted.current)
				performance.measure("bloom-launcher-update-to-frame", { start: updateStarted.current });
			// Measurements remain local to this WebView, contain no query/name,
			// and are bounded rather than growing with every keystroke.
			if (performance.getEntriesByName("bloom-launcher-update-to-frame").length > 100)
				performance.clearMeasures("bloom-launcher-update-to-frame");
		});
		return () => cancelAnimationFrame(frame);
	}, [catalog?.results]);
	return (
		<CommandSurface
			ref={shell}
			className="launcher-shell bloom-design-system"
			dir="ltr"
			aria-label="Bloom Next Launcher"
			onKeyDown={(event) => {
				if (event.nativeEvent.isComposing || event.nativeEvent.keyCode === 229) return;
				if (
					event.ctrlKey &&
					!event.altKey &&
					!event.shiftKey &&
					!event.metaKey &&
					event.key === "1"
				) {
					event.preventDefault();
					if (!event.repeat) input.current?.focus();
					return;
				}

				if (
					event.ctrlKey &&
					!event.altKey &&
					!event.metaKey &&
					!event.shiftKey &&
					(event.key === "2" ||
						event.code === "Digit2" ||
						((event.key === "ArrowLeft" || event.key === "ArrowRight") &&
							canSwitchSurface(event.target, input.current)))
				) {
					event.preventDefault();
					if (!event.repeat) {
						setMenu(null);
						void openClipboard();
					}
					return;
				}
				if (shouldDismiss(event.key, event.nativeEvent.isComposing, event.repeat)) {
					event.preventDefault();
					if (menu) closeMenu();
					else if (adding) {
						setAdding(false);
						catalogController.current?.setQuery("");
						selectedApp.current = null;
						input.current?.focus();
					} else void dismiss();
				}
			}}
		>
			<header>
				<CommandSearch
					className="shell-search"
					icon={<Search size={21} aria-hidden="true" />}
					ref={input}
					value={catalog?.query ?? ""}
					maxLength={160}
					readOnly={blocked}
					dir="auto"
					aria-label="Search applications"
					placeholder="Search apps…"
					autoComplete="off"
					spellCheck={false}
					role={searching || adding ? "combobox" : "searchbox"}
					aria-autocomplete={searching || adding ? "list" : undefined}
					aria-controls={searching || adding ? "launcher-catalog-results" : undefined}
					aria-expanded={searching || adding ? resultApps.length > 0 : undefined}
					aria-activedescendant={
						settingChosen >= 0
							? "setting-row-" + settingRows[settingChosen].id
							: onShelfRow
								? "catalog-row-shelf"
								: searching && catalog?.selectedId
									? "catalog-row-" + catalog.selectedId
									: undefined
					}
					onCompositionStart={() => launchController.current?.composition(true)}
					onCompositionEnd={() => launchController.current?.composition(false)}
					onChange={(e) => {
						selectedApp.current = null;
						setMenu(null);
						setLimit(20);
						setShelfChosen(true);
						setSettingAt(-1);
						launchController.current?.clearError();
						catalogController.current?.setQuery(e.target.value);
					}}
					onKeyDown={(e) => {
						if (
							e.nativeEvent.isComposing ||
							e.nativeEvent.keyCode === 229 ||
							blocked ||
							e.ctrlKey ||
							e.altKey ||
							e.metaKey ||
							e.shiftKey
						)
							return;
						if (e.key === "Enter") {
							if (adding) {
								e.preventDefault();
								if (!e.repeat) {
									const app =
										catalogController.current?.state.results.find(
											(a) => a.id === catalogController.current?.state.selectedId
										) || resultApps[0];
									if (app) mutate({ op: "pin", id: app.id });
								}
								return;
							}
							if (settingChosen >= 0) {
								e.preventDefault();
								if (!e.repeat) void openSetting(settingRows[settingChosen].id);
								return;
							}
							if (onShelfRow) {
								e.preventDefault();
								if (!e.repeat) void openShelf();
								return;
							}
							if (searching) {
								e.preventDefault();
								selectedApp.current = null;
								launchController.current?.key({
									key: e.key,
									isComposing: e.nativeEvent.isComposing,
									repeat: e.repeat,
									keyCode: e.nativeEvent.keyCode
								});
							} else {
								e.preventDefault();
								if (!e.repeat)
									body.current?.querySelector<HTMLButtonElement>("[data-home-open]")?.click();
							}
							return;
						}
						if (e.repeat) return;
						if (e.key === "ArrowDown" || e.key === "ArrowUp") {
							e.preventDefault();
							const down = e.key === "ArrowDown";
							const lastApp =
								resultApps.length === 0 ||
								(!onShelfRow && catalog?.selectedId === resultApps[resultApps.length - 1]?.id);
							if (settingChosen >= 0) {
								if (down) setSettingAt(Math.min(settingRows.length - 1, settingChosen + 1));
								else setSettingAt(settingChosen - 1);
							} else if (down && settingRows.length > 0 && lastApp) {
								setSettingAt(0);
							} else if (showShelf && shelfChosen) {
								// The Shelf is the first row; the first app is under it.
								if (e.key === "ArrowDown" && resultApps.length > 0) setShelfChosen(false);
							} else if (
								showShelf &&
								e.key === "ArrowUp" &&
								catalog?.selectedId === resultApps[0]?.id
							) {
								setShelfChosen(true);
							} else if (searching) {
								selectedApp.current = null;
								catalogController.current?.move(e.key === "ArrowDown" ? 1 : -1);
							} else
								body.current
									?.querySelector<HTMLButtonElement>(
										adding ? "[data-result-open]" : "[data-home-open]"
									)
									?.focus();
						}
					}}
				>
					{pins.data?.shortcut && (
						<BloomShortcutBadge
							className="configured-shortcut"
							aria-label="Configured global shortcut"
						>
							{pins.data.shortcut}
						</BloomShortcutBadge>
					)}
				</CommandSearch>
				{!chrome && (
					<div className="shell-navigation">
						<nav aria-label="Launcher navigation">
							<BloomNavigationItem
								type="button"
								aria-current="page"
								onClick={() => {
									setAdding(false);
									catalogController.current?.setQuery("");
									selectedApp.current = null;
									input.current?.focus();
								}}
							>
								<Grid2X2 size={14} />
								Apps
							</BloomNavigationItem>
							<BloomNavigationItem
								type="button"
								className="clipboard-destination"
								aria-label="Open Clipboard"
								aria-keyshortcuts="Control+2"
								disabled={blocked}
								onClick={() => void openClipboard()}
							>
								<ClipboardList size={14} />
								Clipboard <BloomShortcutBadge>Ctrl+2</BloomShortcutBadge>
							</BloomNavigationItem>
						</nav>
						<button
							type="button"
							className="shell-close"
							aria-label="Close Launcher"
							onClick={() => void dismiss()}
						>
							<X size={17} />
						</button>
					</div>
				)}
			</header>
			<div ref={body} className="launcher-body">
				<div ref={content} className="launcher-content">
					{(catalog?.loading || catalog?.error) && (
						<div className="catalog-summary" role="status">
							<span>
								{catalog.loading
									? catalog.entries.length
										? "Updating applications…"
										: "Loading applications…"
									: "Catalog unavailable"}
							</span>
							<button
								type="button"
								className="catalog-refresh"
								disabled={catalog.loading || launchBlocked}
								onClick={() => void catalogController.current?.refresh()}
							>
								<RefreshCw size={12} />
								Refresh
							</button>
						</div>
					)}
					{catalog?.error && <BloomNotice tone="warning">{catalog.error}</BloomNotice>}
					{pins.error && (
						<div className="pins-error">
							<BloomNotice tone="danger" role="alert">
								{pins.error}
							</BloomNotice>
							<BloomButton
								disabled={pins.loading || pins.busy}
								onClick={() => void pinsController.current?.refresh()}
							>
								Reload pins
							</BloomButton>
						</div>
					)}
					{!searching && !adding && (
						<LauncherHome
							suggestions={activity.suggestions}
							recent={activity.recent}
							recording={!usage.error && !!usage.data?.recording}
							onUsageOpen={(entry) => openApp({ id: entry.id, name: entry.name })}
							onUsageMenu={(entry, anchor) =>
								openMenu({ id: entry.id, name: entry.name }, anchor, undefined, entry.catalog_id)
							}
							pins={pins.data?.entries || []}
							icons={catalog?.icons || new Map()}
							columns={columns}
							expanded={expanded}
							busy={blocked || pins.loading}
							ready={!!catalog?.initialized && !!pins.data && !pins.error && !pins.loading}
							loading={pins.loading}
							onAdd={() => {
								setAdding(true);
								setLimit(20);
								selectedApp.current = null;
								input.current?.focus();
							}}
							onExpand={() => setExpanded(!expanded)}
							onOpen={(pin) => openApp({ id: pin.id, name: pin.name })}
							onMenu={(pin, anchor) => openMenu({ id: pin.id, name: pin.name }, anchor, pin)}
							onReorder={changeOrder}
							onVisible={(ids) => catalogController.current?.setVisibleIcons(ids)}
						/>
					)}
					{(searching || adding) && (
						<>
							<div className="results-heading">
								{adding ? (
									<button
										type="button"
										className="home-back"
										onClick={() => {
											setAdding(false);
											catalogController.current?.setQuery("");
											input.current?.focus();
										}}
									>
										<ArrowLeft size={13} />
										Back
									</button>
								) : (
									<h2>Search results</h2>
								)}
								<span>
									{adding
										? "Choose apps to pin to this screen"
										: resultCount + (resultCount === 1 ? " result" : " results")}
								</span>
							</div>
							<div
								id="launcher-catalog-results"
								className="catalog-results"
								role="listbox"
								aria-label={adding ? "Applications to pin" : "Search results"}
								aria-busy={catalog?.loading ?? true}
							>
								{showShelf && (
									<div
										className={"catalog-row " + (onShelfRow ? "selected" : "")}
										role="option"
										aria-selected={onShelfRow}
										id="catalog-row-shelf"
									>
										<NotchButton
											data-result-open
											disabled={blocked}
											onFocus={() => setShelfChosen(true)}
											onMouseMove={() => setShelfChosen(true)}
											onClick={() => void openShelf()}
										>
											<span className="home-app-icon" aria-hidden="true">
												<Inbox size={18} />
											</span>
											<span className="catalog-name">Open Shelf</span>
										</NotchButton>
									</div>
								)}
								{resultApps.map((app) => {
									const pinned = pins.data?.entries.find((p) => p.catalog_id === app.id),
										selected = !onShelfRow && settingChosen < 0 && catalog?.selectedId === app.id;
									return (
										<div
											key={app.id}
											className={"catalog-row " + (selected ? "selected" : "")}
											role="option"
											aria-selected={selected}
											id={"catalog-row-" + app.id}
										>
											<button
												type="button"
												data-result-open
												data-live-icon-id={app.id}
												aria-label={(adding ? "Pin " : "Open ") + app.name}
												disabled={
													blocked ||
													(adding && (!pins.data || !!pinned || !!pins.error || pins.loading))
												}
												onFocus={() => {
													selectedApp.current = null;
													setShelfChosen(false);
													setSettingAt(-1);
													catalogController.current?.select(app.id);
												}}
												onMouseMove={() => {
													if (blocked) return;
													setShelfChosen(false);
													setSettingAt(-1);
													catalogController.current?.select(app.id);
												}}
												onKeyDown={(e) => {
													if (e.key === "Enter" && (e.repeat || e.nativeEvent.isComposing))
														e.preventDefault();
													if (e.key === "F10" && e.shiftKey) {
														e.preventDefault();
														openMenu(
															pinned ? { id: pinned.id, name: pinned.name } : app,
															e.currentTarget,
															pinned
														);
													}
												}}
												onContextMenu={(e) => {
													e.preventDefault();
													openMenu(
														pinned ? { id: pinned.id, name: pinned.name } : app,
														e.currentTarget,
														pinned
													);
												}}
												onClick={(e) => {
													if (adding) mutate({ op: "pin", id: app.id });
													else openApp(app, e.detail);
												}}
											>
												<AppIcon name={app.name} icon={catalog?.icons.get(app.id)} />
												<span className="catalog-name" dir="auto">
													{app.name}
												</span>
												{adding && (
													<span className="result-pin-label">
														{pinned ? "Pinned" : <Pin size={14} />}
													</span>
												)}
											</button>
											{!adding && (
												<button
													type="button"
													className="result-actions"
													aria-label={"Actions for " + app.name}
													aria-haspopup="menu"
													disabled={blocked}
													onClick={(e) =>
														openMenu(
															pinned ? { id: pinned.id, name: pinned.name } : app,
															e.currentTarget,
															pinned
														)
													}
												>
													<MoreHorizontal size={16} />
												</button>
											)}
										</div>
									);
								})}
								{settingRows.map((setting, index) => (
									<div
										key={setting.id}
										className={"catalog-row " + (index === settingChosen ? "selected" : "")}
										role="option"
										aria-selected={index === settingChosen}
										id={"setting-row-" + setting.id}
									>
										<NotchButton
											data-result-open
											disabled={blocked}
											onFocus={() => setSettingAt(index)}
											onMouseMove={() => setSettingAt(index)}
											onClick={() => void openSetting(setting.id)}
										>
											<span className="home-app-icon" aria-hidden="true">
												<Settings size={18} />
											</span>
											<span className="catalog-name">{setting.label}</span>
											<small className="catalog-note">Settings, {pageLabel(setting.page)}</small>
										</NotchButton>
									</div>
								))}
							</div>
							{!resultCount && !catalog?.loading && (
								<section className="shell-empty">
									<h2>{searching ? "No apps found" : "No applications in the current catalog"}</h2>
									<p>
										{searching
											? "Try a shorter name in English or Arabic."
											: "Refresh the catalog to look for installed applications."}
									</p>
									<BloomButton
										disabled={launchBlocked}
										onClick={() => void catalogController.current?.refresh()}
									>
										Refresh catalog
									</BloomButton>
								</section>
							)}
							{adding && !searching && (catalog?.entries.length || 0) > limit && (
								<BloomButton onClick={() => setLimit(limit + 20)}>Show more apps</BloomButton>
							)}
						</>
					)}
					{launch?.message && (
						<div
							className="launch-message"
							role={launch.phase === "error" || launch.phase === "uncertain" ? "alert" : "status"}
						>
							<span>{launch.message}</span>
							{launch.retry && (
								<BloomButton
									disabled={!launchController.current?.canRetry}
									onClick={(e) => launchController.current?.retry(e.detail)}
								>
									Retry launch
								</BloomButton>
							)}
						</div>
					)}
					{error && (
						<BloomNotice tone="danger" role="alert">
							{error}
						</BloomNotice>
					)}
				</div>
			</div>
			<CommandFooter>
				<span>
					<BloomShortcutBadge>↑</BloomShortcutBadge>
					<BloomShortcutBadge>↓</BloomShortcutBadge>
					{!searching && !adding && (
						<>
							<BloomShortcutBadge>←</BloomShortcutBadge>
							<BloomShortcutBadge>→</BloomShortcutBadge>
						</>
					)}{" "}
					Navigate <BloomShortcutBadge>Enter</BloomShortcutBadge> Open
				</span>
				<span>
					<BloomShortcutBadge>Esc</BloomShortcutBadge> Back
				</span>
			</CommandFooter>
			{menu && (
				<AppMenu anchor={menu.anchor} title={menu.app.name} actions={actions} close={closeMenu} />
			)}
		</CommandSurface>
	);
}
if (!window.__BLOOM_COMMAND_SHELL__)
	createRoot(document.getElementById("root")!).render(<LauncherShell />);
