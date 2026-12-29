import { useState, useEffect, useLayoutEffect, useMemo, useRef, memo } from "react";
import { createPortal } from "react-dom";
import { motion, AnimatePresence, Reorder } from "framer-motion";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { getCurrentWebviewWindow } from "@tauri-apps/api/webviewWindow";
import "./Dock.css";
import { EdgeSurface } from "./components/EdgeSurface";
import { initTheme } from "./theme";
import { settingHandler, settingState, useSettingsSync } from "./hooks/useSettingsSync";
import { reloadIfMirrorWasStale } from "./hooks/settingsMirror";
import { GLOBAL_RADIUS_KEY, readRadius } from "./radiusSettings";
import { reconcilePreviewWindows } from "./dockPreview";
import { createWindowDrag, physicalBox } from "./dockWindowDrag";
import { currentMonitor } from "@tauri-apps/api/window";
import { previewWorkArea, previewLayout, placePreview, previewRetention } from "./previewGeometry";
import { dockOverlapSpan } from "./dockGeometry";
import {
	createFileDrag,
	fileDragLabel,
	NO_FILE_DRAG,
	type DropTarget,
	type FileDragView
} from "./dockFileDrag";
import { activationReport, changedActivation } from "./activationGeometry";

import {
	dockIconKey,
	matchesPackagedExecutable,
	mergeTrayApps,
	selectDockTrayApps,
	type AppInfo,
	type TrayApp
} from "./dockApps";
import { driveLetter, hideDrive, removeCustomFolder, type DockExtra } from "./dockExtras";
import {
	createRegionSender,
	measureElements,
	padRect,
	clipToWindow,
	onPixelRatioChange,
	type RegionRect
} from "./windowRegion";
import { isActionKey, isComposing } from "./keyboardInput";

// Host processes (Edge/Chrome/Brave/ApplicationFrameHost) run every PWA/UWP
// window, so their window title must be part of their identity — otherwise two
// PWAs running under the same browser collapse into a single dock item.
const HOST_PROCESSES = ["msedge.exe", "chrome.exe", "brave.exe", "applicationframehost.exe"];
export function isBrowserHost(path: string) {
	const p = path.toLowerCase();
	return HOST_PROCESSES.some((host) => p.includes(host));
}

// Stable identity for a dock item.
export function appIdentity(p: string, executable?: string, name?: string) {
	if (!p) return "";
	const normalized = p.toLowerCase().replace(/\\/g, "/");
	// Shell application ids (AUMIDs) and bare names are unique on their own.
	if (!normalized.includes("/")) return normalized;
	if (name && isBrowserHost(normalized)) {
		return `${normalized}:${name.toLowerCase()}`;
	}
	if (executable) return `${normalized}:${executable.toLowerCase()}`;
	return normalized;
}

const itemKey = (app: AppInfo) => appIdentity(app.path, app.executable, app.name);

// WinEvent notifications can arrive for windows that do not change the dock.
// Keep the existing array when its visible content is identical so Framer
// Motion does not restart dock layout work on every notification.
function sameRunningApps(left: AppInfo[], right: AppInfo[]): boolean {
	return (
		left.length === right.length &&
		left.every((app, index) => {
			const next = right[index];
			return (
				app.name === next.name &&
				app.path === next.path &&
				app.icon === next.icon &&
				app.is_running === next.is_running &&
				app.is_background === next.is_background &&
				app.hwnd === next.hwnd &&
				app.executable === next.executable &&
				(app.tray_ids?.join("\0") ?? "") === (next.tray_ids?.join("\0") ?? "") &&
				JSON.stringify(app.all_hwnds ?? []) === JSON.stringify(next.all_hwnds ?? [])
			);
		})
	);
}

// Fuzzy identity: a running window and its installed/pinned entry often carry
// different paths (exe vs .lnk vs AUMID), so exact keys miss and the same app
// looks pinnable twice. Mirrors the dock list's own pinned↔running matching.
export function isSameApp(a: AppInfo, b: AppInfo): boolean {
	if (!a.path || !b.path) return false;
	if (itemKey(a) === itemKey(b)) return true;
	if (matchesPackagedExecutable(a, b)) return true;
	// Browser hosts run many apps under one exe — only the full identity
	// (which folds in the window/AUMID name) can match those.
	if (isBrowserHost(a.path) || isBrowserHost(b.path)) return false;
	const aId = isIdentifier(a.path);
	const bId = isIdentifier(b.path);
	// Two opaque shell ids match only exactly (checked above).
	if (aId && bId) return false;
	if (aId !== bId) {
		// One side is a shell id (AUMID), the other a file path. AUMIDs embed
		// the product name (ZedIndustries.Zed, com.squirrel.Figma.Figma), so
		// match on overlapping display names plus id/stem cross-containment.
		// This is the common shape: installed entries come from the AppsFolder
		// scan (AUMID) while pinned entries are exe/.lnk paths.
		const fileSide = aId ? b : a;
		const idLower = (aId ? a : b).path.toLowerCase();
		const na = a.name.toLowerCase();
		const nb = b.name.toLowerCase();
		if (na !== nb && !na.includes(nb) && !nb.includes(na)) return false;
		const stem = (fileSide.executable?.toLowerCase() || fileOf(fileSide.path)).replace(
			/\.(exe|lnk)$/,
			""
		);
		return stem.length >= 3 && idLower.includes(stem);
	}
	if (appIdentity(a.path) === appIdentity(b.path)) return true;
	const normExe = (s: string) => (s.endsWith(".exe") ? s : `${s}.exe`);
	const aExe = a.executable?.toLowerCase() || fileOf(a.path);
	const bExe = b.executable?.toLowerCase() || fileOf(b.path);
	if (!aExe || !bExe) return false;
	return normExe(aExe) === normExe(bExe);
}

const fileOf = (p: string) =>
	(p.split("/").pop()?.split("\\").pop()?.toLowerCase() || "").replace(/\.lnk$/, "");

// Shell application ids (AUMIDs) identify one specific app; two different PWAs
// running in the same browser must never be matched by their shared exe name.
const isIdentifier = (p: string) => !p.includes("/") && !p.includes("\\");

// Resolve the configured start-button icon to a public asset, or to the data
// URI of a user-uploaded icon (stored with a "custom:" prefix).
// Task View's glyph: a window in front of another, as on the taskbar.
function TaskViewIcon() {
	return (
		<svg viewBox="0 0 24 24" fill="none" strokeWidth="1.8" strokeLinecap="round">
			<rect x="3.5" y="7.5" width="13" height="13" rx="3" />
			<path d="M8 3.5h9.5a3 3 0 0 1 3 3V16" />
		</svg>
	);
}

function resolveStartIcon(startIcon: string): string {
	if (startIcon === "bloom-colorful") return "/bloom-colorful.png";
	if (startIcon === "bloom-golden") return "/bloom-golden.png";
	if (startIcon === "bloom-biscuit") return "/bloom-biscuit.png";
	if (startIcon === "windows") return "/windows-11.png";
	if (startIcon.startsWith("custom:")) return startIcon.slice("custom:".length);
	return "/bloom.png";
}

// Stable module-level constants so object references never change between renders,
// preventing Framer Motion from re-triggering animations on every re-render.
const ITEM_ENTRY_TRANSITION = {
	opacity: { duration: 0.15, delay: 0.15 },
	scale: { type: "spring" as const, stiffness: 400, damping: 25, delay: 0.15 }
};
const ITEM_INITIAL = { opacity: 0, scale: 0 };
const ITEM_ANIMATE = { opacity: 1, scale: 1 };
const ITEM_EXIT = { opacity: 0, scale: 0 };

// One dot per open window, capped at three.
function WindowDots({ count, background }: { count: number; background?: boolean }) {
	return (
		<div
			className="window-dots"
			role="img"
			aria-label={background ? "Running in background" : `${count} open windows`}
		>
			{Array.from({ length: background ? 1 : Math.min(Math.max(count, 1), 3) }, (_, i) => (
				<div key={i} className={`active-indicator${background ? " background-indicator" : ""}`} />
			))}
		</div>
	);
}

const Dock = memo(function Dock() {
	const isSecondaryDock =
		getCurrentWebviewWindow().label === "dock-secondary" ||
		getCurrentWebviewWindow().label.startsWith("dock-display-");
	const dockDisplayIndex = Number(
		getCurrentWebviewWindow().label.match(/^dock-display-(\d+)$/)?.[1] || 0
	);
	useEffect(() => {
		return initTheme();
	}, []);

	const [pinnedApps, setPinnedApps] = useState<AppInfo[]>([]);
	const [activeApps, setActiveApps] = useState<AppInfo[]>([]);
	const iconsRef = useRef<Record<string, string>>({});
	const pendingIconsRef = useRef(new Set<string>());
	const iconGenerationRef = useRef(0);
	const [, setIconsTick] = useState(0);
	const [dockMode, setDockMode] = useState(() => {
		const raw = localStorage.getItem("bloom-dock-mode") || "smart";
		if (raw === "auto-hide") return "smart";
		return raw;
	});
	const [dockPreviewEnabled, setDockPreviewEnabled] = useState(
		() => localStorage.getItem("bloom-dock-preview-enabled") !== "false"
	);
	const [edgeShineEnabled, setEdgeShineEnabled] = useState(
		() => localStorage.getItem("bloom-edge-shine-enabled") !== "false"
	);
	const [dockIconOnly, setDockIconOnly] = useState(
		() => localStorage.getItem("bloom-dock-icon-only") === "true"
	);
	const [dockSeparatorEnabled, setDockSeparatorEnabled] = useState(
		() => localStorage.getItem("bloom-dock-separator-enabled") !== "false"
	);
	const [dockAdaptive, setDockAdaptive] = useState(
		() => localStorage.getItem("bloom-dock-adaptive") === "true"
	);
	const [dockTaskView, setDockTaskView] = useState(
		() => localStorage.getItem("bloom-dock-task-view") === "true"
	);
	const [startIcon, setStartIcon] = useState(
		() => localStorage.getItem("bloom-start-icon") || "default"
	);
	const [dockExtrasPosition, setDockExtrasPosition] = useState(
		() => localStorage.getItem("bloom-dock-extras-position") || "off"
	);
	const [dockExtras, setDockExtras] = useState<DockExtra[]>([]);
	const [dockExtrasRevision, setDockExtrasRevision] = useState(0);
	const [isMaximized, setIsMaximized] = useState(false);
	const [previewData, setPreviewData] = useState<{
		id: string;
		previews: { hwnd: number; title: string; image: string; unavailable?: boolean }[];
	} | null>(null);
	const [isDockHovered, setIsDockHovered] = useState(false);
	const [isEdgeHovered, setIsEdgeHovered] = useState(false);
	const [isOverlapped, setIsOverlapped] = useState(false);
	const [fullscreenActive, setFullscreenActive] = useState(false);
	const [fullscreenAutoHide, setFullscreenAutoHide] = useState(
		() => localStorage.getItem("bloom-dock-fullscreen-autohide") !== "false"
	);
	const [shellInteraction, setShellInteraction] = useState(false);
	const isVisible = true;
	const [showAddPopup, setShowAddPopup] = useState(false);
	const [nativeMenuOpen, setNativeMenuOpen] = useState(false);
	const [contextMenu, setContextMenu] = useState<{
		x: number;
		y: number;
		app: AppInfo | null;
		extra?: DockExtra | null;
		taskView?: boolean;
	} | null>(null);
	const [activeSubmenu, setActiveSubmenu] = useState<string | null>(null);
	const [activeOrder, setActiveOrder] = useState<string[]>([]);
	const observedTrayPathsRef = useRef(new Set<string>());
	const [isDragging, setIsDragging] = useState(false);
	const [hoveredApp, setHoveredApp] = useState<string | null>(null);
	// Files dragged in from another app. OLE owns the pointer meanwhile, so none
	// of the mouse handlers below run until the drag ends.
	const [fileDragActive, setFileDragActive] = useState(false);
	const [fileDrag, setFileDrag] = useState<FileDragView>(NO_FILE_DRAG);
	const [pressedApp, setPressedApp] = useState<string | null>(null);
	const [draggedWindow, setDraggedWindow] = useState<number | null>(null);
	const [isReady, setIsReady] = useState(false);
	const [isImpacted, setIsImpacted] = useState(false);
	const [isExpanded, setIsExpanded] = useState(false);
	const [startupAnimating, setStartupAnimating] = useState(false);
	const [customIcons, setCustomIcons] = useState<Record<string, string>>({});
	const [toast, setToast] = useState<string | null>(null);
	const iconPickerTargetRef = useRef<string | null>(null);
	const toastTimerRef = useRef<any>(null);
	const dockRef = useRef<HTMLDivElement>(null);
	const dockContainerRef = useRef<HTMLDivElement>(null);
	const previewRef = useRef<HTMLDivElement>(null);
	const [popupBottom, setPopupBottom] = useState(56);
	const pinnedItemsRef = useRef<AppInfo[]>([]);
	const handleAppClickRef = useRef<(app: AppInfo) => void>(() => {});
	const [scale, setScale] = useState(() =>
		parseFloat(localStorage.getItem("bloom-scale") || "1.0")
	);
	const [dockRadius, setDockRadius] = useState(() =>
		readRadius(
			"dock",
			localStorage.getItem(GLOBAL_RADIUS_KEY) ?? localStorage.getItem("bloom-notch-radius")
		)
	);
	const [viewportWidth, setViewportWidth] = useState(() => window.innerWidth);

	useEffect(() => {
		const onResize = () => setViewportWidth(window.innerWidth);
		window.addEventListener("resize", onResize);
		return () => window.removeEventListener("resize", onResize);
	}, []);

	// Measure the dock pill when the popup opens; the card tucks ~14px
	// behind the pill (which paints above it), so the seam stays fused even
	// if the measurement is off by a few px at some scale.
	useEffect(() => {
		if (showAddPopup) {
			const h = dockRef.current?.getBoundingClientRect().height ?? 0;
			if (h > 0) setPopupBottom(h / (scale || 1) - 14);
		}
	}, [showAddPopup, scale]);

	const isCurrentlyHovered = isDockHovered || isEdgeHovered;
	const [interactionState, setInteractionState] = useState<"active" | "grace" | "none">("none");
	const isAnyInteraction =
		isCurrentlyHovered || !!contextMenu || showAddPopup || nativeMenuOpen || isDragging;

	const previewArea = useRef<RegionRect | null>(null);
	const refreshPreviewLayout = useRef<() => void>(() => {});
	const reportDockRect = useRef<() => void>(() => {});
	const reportDockRegion = useRef<() => void>(() => {});
	const previewLeaveTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
	const cancelPreviewLeave = () => {
		if (previewLeaveTimer.current) clearTimeout(previewLeaveTimer.current);
		previewLeaveTimer.current = null;
	};
	const enterPreviewApp = (id: string) => {
		cancelPreviewLeave();
		setHoveredApp(id);
	};
	const leavePreviewApp = () => {
		cancelPreviewLeave();
		if (previewData && dockPreviewEnabled && !isDragging) {
			const id = previewData.id;
			previewLeaveTimer.current = setTimeout(() => {
				if (hoveredAppRef.current === id) setHoveredApp(null);
			}, 250);
		} else setHoveredApp(null);
		setPressedApp(null);
	};
	const previewTimerRef = useRef<any>(null);
	const previewCaptureSlots = useRef(0);
	const pumpPreviewCaptures = useRef<() => void>(() => {});
	const loadVisiblePreviews = useRef<() => void>(() => {});
	const isPreviewHoveredRef = useRef(false);
	const hoveredAppRef = useRef<string | null>(null);

	useEffect(() => {
		if (isAnyInteraction) {
			setInteractionState("active");
		} else if (interactionState !== "none") {
			setInteractionState("grace");
			const timer = setTimeout(() => setInteractionState("none"), 800);
			return () => clearTimeout(timer);
		}
	}, [isAnyInteraction]);

	const isIdle = interactionState === "none" && !isAnyInteraction;
	const isHidden = fullscreenActive
		? fullscreenAutoHide && isIdle
		: !startupAnimating &&
			((dockMode === "smart" && isOverlapped && isIdle) || (dockMode === "peek" && isIdle));

	// Adaptive mode (fixed dock only): stretch into a full-width taskbar while a
	// standard maximized window is in the foreground, so the reserved strip no
	// longer looks like a cut-out around the centered pill.
	const isAdaptive =
		dockAdaptive && dockMode === "fixed" && isMaximized && isExpanded && !isHidden && isVisible;
	// Nearly full width — 24px margin per side at the visual (scaled) size.
	// Pre-transform: visual = width * scale, so width = (viewport - 48*scale) / scale.
	const adaptiveWidth = (viewportWidth - 48 * scale) / scale;

	useEffect(() => {
		let cleared = false;

		const checkVisibility = async (): Promise<boolean> => {
			try {
				const { getCurrentWebviewWindow } = await import("@tauri-apps/api/webviewWindow");
				const visible = await getCurrentWebviewWindow().isVisible();
				if (visible) {
					setStartupAnimating(true);
					setIsReady(true);
					setTimeout(() => setIsImpacted(true), 280);
					setTimeout(() => setIsExpanded(true), 350);
					setTimeout(() => setStartupAnimating(false), 1500);
					return true;
				}
			} catch (_) {}
			return false;
		};

		// Keep polling until visible — no time cap, since the dock can be
		// enabled at runtime from settings after any delay.
		const interval = setInterval(async () => {
			if (cleared) return;
			if (await checkVisibility()) {
				clearInterval(interval);
				cleared = true;
			}
		}, 200);

		// Also attempt immediately
		checkVisibility().then((ok) => {
			if (ok) {
				clearInterval(interval);
				cleared = true;
			}
		});

		return () => {
			clearInterval(interval);
			cleared = true;
		};
	}, []);

	const activationSignature = useRef("");
	useEffect(() => {
		const updateRect = () => {
			if (dockRef.current) {
				const rect = dockRef.current.getBoundingClientRect();
				const preview =
					previewRef.current?.dataset.previewSpatial === "ready" ? previewRef.current : null;
				const previewBox =
					preview &&
					preview.dataset.previewId === hoveredApp &&
					previewData?.id === hoveredApp &&
					dockPreviewEnabled &&
					!isDragging &&
					!isHidden
						? preview.getBoundingClientRect()
						: null;
				const retention = previewBox
					? clipToWindow(previewRetention(rect, previewBox), window.innerWidth, window.innerHeight)
					: null;
				const content = dockRef.current.querySelector<HTMLElement>(".dock-reorder-container");
				const style = getComputedStyle(dockRef.current);
				const overlap = content
					? dockOverlapSpan(
							window.innerWidth,
							content.scrollWidth,
							parseFloat(style.paddingLeft) + parseFloat(style.paddingRight),
							scale
						)
					: null;
				invoke("update_dock_rect", {
					activation: changedActivation(
						activationSignature,
						activationReport(overlap?.width ?? 0, isReady && isVisible, dockMode)
					),
					rect: retention ?? {
						x: Math.round(rect.x),
						y: Math.round(rect.y),
						width: Math.round(rect.width),
						height: Math.round(rect.height)
					},
					overlapRect: overlap
						? { ...overlap, y: Math.round(rect.y), height: Math.round(rect.height) }
						: null
				}).catch(() => {});
			}
		};

		reportDockRect.current = updateRect;
		const invalidated = listen("activation-geometry-invalidated", () => {
			activationSignature.current = "";
			updateRect();
		});
		updateRect();
		window.addEventListener("resize", updateRect);
		const observer = new ResizeObserver(updateRect);
		if (dockRef.current) observer.observe(dockRef.current);
		const content = dockRef.current?.querySelector(".dock-reorder-container");
		if (content) observer.observe(content);

		return () => {
			reportDockRect.current = () => {};
			invalidated.then((unlisten) => unlisten());
			window.removeEventListener("resize", updateRect);
			observer.disconnect();
		};
	}, [
		pinnedApps,
		activeApps,
		isHidden,
		isExpanded,
		previewData,
		hoveredApp,
		dockPreviewEnabled,
		isDragging,
		scale,
		isReady,
		isVisible,
		dockMode
	]);

	useEffect(() => {
		const init = async () => {
			const settings: any = await invoke("load_settings").catch(() => ({}));
			if (await reloadIfMirrorWasStale(settings)) return;
			const getVal = (key: string, fallback: string | null = null) => {
				const val = settings[key];
				if (val !== undefined && val !== null) return String(val);
				const local = localStorage.getItem(key);
				if (local !== null) return local;
				return fallback;
			};

			const dMode = getVal("bloom-dock-mode", "smart");
			if (dMode) {
				const mapped = dMode === "auto-hide" ? "smart" : dMode;
				setDockMode(mapped);
			}

			const preview = getVal("bloom-dock-preview-enabled", "true");
			setDockPreviewEnabled(preview === "true");
			setEdgeShineEnabled(getVal("bloom-edge-shine-enabled", "true") !== "false");
			setDockRadius(readRadius("dock", getVal(GLOBAL_RADIUS_KEY) ?? getVal("bloom-notch-radius")));
			setFullscreenAutoHide(getVal("bloom-dock-fullscreen-autohide", "true") !== "false");

			const iconOnly = getVal("bloom-dock-icon-only", "false");
			setDockIconOnly(iconOnly === "true");

			const separator = getVal("bloom-dock-separator-enabled", "true");
			setDockSeparatorEnabled(separator === "true");

			const adaptive = getVal("bloom-dock-adaptive", "false");
			setDockAdaptive(adaptive === "true");
			setDockTaskView(getVal("bloom-dock-task-view", "false") === "true");

			const startIconVal = getVal("bloom-start-icon", "default") || "default";
			setStartIcon(startIconVal);

			const extrasPosition = getVal("bloom-dock-extras-position", "off");
			if (extrasPosition) setDockExtrasPosition(extrasPosition);

			const scaleVal = getVal("bloom-scale");
			if (scaleVal !== null) setScale(parseFloat(scaleVal));

			const pinned = await invoke<AppInfo[]>("load_pinned_apps");
			setPinnedApps(pinned.map((a) => ({ ...a, is_pinned: true })));
			pinned.forEach((app) => fetchIcon(app.path, app.name));

			// Warm the installed-apps cache in the background so the add-app
			// popup opens with data ready instead of waiting on the scan.
			invoke<AppInfo[]>("get_installed_apps").catch(() => {});

			// Load custom icons
			try {
				const icons = await invoke<Record<string, string>>("get_custom_icons");
				setCustomIcons(icons);
			} catch (_) {}
		};
		init();

		// The installed-apps scan finishes after the first load; pins saved under
		// their executable's name then get their Start menu name.
		const unlistenInstalledApps = listen("installed-apps-updated", async () => {
			try {
				const refreshed = await invoke<AppInfo[]>("load_pinned_apps");
				const names = new Map(refreshed.map((a) => [a.path, a.name]));
				setPinnedApps((prev) => {
					const next = prev.map((a) => ({ ...a, name: names.get(a.path) ?? a.name }));
					if (!next.some((a, i) => a.name !== prev[i].name)) return prev;
					// Pins are otherwise saved only when they change; keep the names.
					queueMicrotask(() => {
						invoke("save_pinned_apps", { apps: next }).catch(console.error);
					});
					return next;
				});
			} catch (_) {}
		});
		const unlistenPinnedApps = listen("pinned-apps-changed", async () => {
			try {
				const refreshed = await invoke<AppInfo[]>("load_pinned_apps");
				setPinnedApps(refreshed.map((app) => ({ ...app, is_pinned: true })));
				refreshed.forEach((app) => fetchIcon(app.path, app.name));
			} catch (error) {
				console.error("Failed to sync pinned apps:", error);
			}
		});
		const unlistenCustomIcons = listen("custom-icons-changed", async () => {
			try {
				setCustomIcons(await invoke<Record<string, string>>("get_custom_icons"));
			} catch (error) {
				console.error("Failed to sync custom icons:", error);
			}
		});

		const unlistenOverlap = listen<boolean>("dock-overlap", (event) => {
			if (!isSecondaryDock) setIsOverlapped(event.payload);
		});
		const unlistenSecondaryOverlap = listen<boolean>("secondary-dock-overlap", (event) => {
			if (getCurrentWebviewWindow().label === "dock-secondary") setIsOverlapped(event.payload);
		});

		const unlistenEdgeHover = listen<boolean>("dock-edge-hover", (event) => {
			if (!isSecondaryDock) setIsEdgeHovered(event.payload);
		});

		const unlistenVisibility = listen<boolean>("visibility-change", (event) => {
			if (!isSecondaryDock) setFullscreenActive(!event.payload);
		});
		const unlistenSecondaryFullscreen = listen<boolean>("secondary-fullscreen-change", (event) => {
			if (getCurrentWebviewWindow().label === "dock-secondary") setFullscreenActive(event.payload);
		});
		const unlistenDisplayFullscreen = listen<{ screen: number; active: boolean }>(
			"display-fullscreen-change",
			(event) => {
				if (dockDisplayIndex === event.payload.screen) setFullscreenActive(event.payload.active);
			}
		);
		const unlistenSecondaryEdge = listen<boolean>("secondary-dock-edge-hover", (event) => {
			if (getCurrentWebviewWindow().label === "dock-secondary") setIsEdgeHovered(event.payload);
		});
		const unlistenDisplayEdge = listen<{ screen: number; hovered: boolean }>(
			"display-dock-edge-hover",
			(event) => {
				if (dockDisplayIndex === event.payload.screen) setIsEdgeHovered(event.payload.hovered);
			}
		);

		const unlistenMaximized = listen<boolean>("dock-maximized", (event) => {
			if (!isSecondaryDock) setIsMaximized(event.payload);
		});

		return () => {
			unlistenOverlap.then((f) => f());
			unlistenSecondaryOverlap.then((f) => f());
			unlistenInstalledApps.then((f) => f());
			unlistenPinnedApps.then((f) => f());
			unlistenCustomIcons.then((f) => f());
			unlistenEdgeHover.then((f) => f());
			unlistenVisibility.then((f) => f());
			unlistenSecondaryFullscreen.then((f) => f());
			unlistenDisplayFullscreen.then((f) => f());
			unlistenSecondaryEdge.then((f) => f());
			unlistenDisplayEdge.then((f) => f());
			unlistenMaximized.then((f) => f());
		};
	}, []);

	useSettingsSync({
		"bloom-dock-mode": settingState(setDockMode, "smart"),
		"bloom-dock-preview-enabled": settingState(setDockPreviewEnabled, true),
		"bloom-edge-shine-enabled": settingState(setEdgeShineEnabled, true),
		"bloom-dock-icon-only": settingState(setDockIconOnly, false),
		"bloom-dock-separator-enabled": settingState(setDockSeparatorEnabled, true),
		"bloom-dock-adaptive": settingState(setDockAdaptive, false),
		"bloom-dock-task-view": settingState(setDockTaskView, false),
		"bloom-start-icon": settingState(setStartIcon, "default"),
		"bloom-scale": settingState(setScale, 1),
		[GLOBAL_RADIUS_KEY]: settingHandler(
			(value: unknown) => setDockRadius(readRadius("dock", value)),
			() => setDockRadius(readRadius("dock", localStorage.getItem("bloom-notch-radius")))
		),
		"bloom-dock-fullscreen-autohide": settingState(setFullscreenAutoHide, true),
		"bloom-dock-extras-position": settingState(setDockExtrasPosition, "off"),
		"bloom-dock-extras-drives": settingHandler(
			() => setDockExtrasRevision((r) => r + 1),
			() => setDockExtrasRevision((r) => r + 1)
		),
		"bloom-dock-extras-recycle-bin": settingHandler(
			() => setDockExtrasRevision((r) => r + 1),
			() => setDockExtrasRevision((r) => r + 1)
		),
		"bloom-dock-extras-hidden-drives": settingHandler(
			() => setDockExtrasRevision((r) => r + 1),
			() => setDockExtrasRevision((r) => r + 1)
		),
		"bloom-dock-extras-folders": settingHandler(
			() => setDockExtrasRevision((r) => r + 1),
			() => setDockExtrasRevision((r) => r + 1)
		),
		"bloom-dock-extras-custom-folders": settingHandler(
			() => setDockExtrasRevision((r) => r + 1),
			() => setDockExtrasRevision((r) => r + 1)
		)
	});

	useEffect(() => {
		if (dockExtrasPosition === "off") {
			setDockExtras([]);
			return;
		}
		let stopped = false;
		let loadSeq = 0;
		const load = async () => {
			const seq = ++loadSeq;
			try {
				const extras = await invoke<DockExtra[]>("get_dock_extras");
				// A slow load must never overwrite a newer one that already landed.
				if (!stopped && seq === loadSeq) setDockExtras(extras);
			} catch (e) {
				console.error("Failed to load dock extras:", e);
			}
		};
		load();

		// Drives can be plugged in or removed at any time; converge like the
		// window list does instead of trusting a one-shot fetch.
		const interval = setInterval(load, 10000);
		return () => {
			stopped = true;
			clearInterval(interval);
		};
	}, [dockExtrasPosition, dockExtrasRevision]);

	useEffect(() => {
		let pollSeq = 0;
		let stopped = false;

		const poll = async () => {
			if (isDragging) return;
			const seq = ++pollSeq;
			let windows: AppInfo[];
			let tray: TrayApp[];
			try {
				[windows, tray] = await Promise.all([
					invoke<AppInfo[]>("get_active_windows"),
					invoke<TrayApp[]>("get_tray_apps").catch(() => [])
				]);
			} catch (error) {
				console.error("Failed to refresh dock apps:", error);
				return;
			}
			// Ignore responses that arrive out of order: an older poll must never
			// overwrite a newer state, which would resurrect closed apps.
			if (stopped || seq !== pollSeq) return;
			const selected = selectDockTrayApps(windows, tray, observedTrayPathsRef.current, (app) =>
				pinnedApps.some((pinned) =>
					isSameApp(pinned, {
						name: app.name,
						path: app.path,
						icon: null,
						is_running: true,
						executable: fileOf(app.path)
					})
				)
			);
			observedTrayPathsRef.current = selected.observed;
			const running = mergeTrayApps(windows, selected.visible);
			setActiveApps((prev) => (sameRunningApps(prev, running) ? prev : running));

			setActiveOrder((prev) => {
				const newPaths = running.map((r) => appIdentity(r.path, r.executable, r.name));
				const existingPaths = prev.filter((p) => newPaths.includes(p));
				const addedPaths = newPaths.filter((p) => !prev.includes(p));
				const next = [...existingPaths, ...addedPaths];
				return next.length === prev.length && next.every((path, i) => path === prev[i])
					? prev
					: next;
			});

			pinnedApps.forEach((app) => fetchIcon(app.path, app.name));
			running.forEach((app) => fetchIcon(app.path, app.name, app.hwnd));
		};

		poll();

		const unlistenWindowChange = listen("windows-changed", () => {
			poll();
		});

		// Safety net: even if a window event is missed, converge on the real state
		const interval = setInterval(poll, 10000);

		return () => {
			stopped = true;
			clearInterval(interval);
			unlistenWindowChange.then((f) => f());
		};
	}, [isDragging, pinnedApps]);

	const fetchIcon = async (path: string, name?: string, hwnd?: number) => {
		const isHost = isBrowserHost(path);
		const cacheKey =
			isHost && name ? `${path}:${name.toLowerCase()}` : hwnd ? `${path}-${hwnd}` : path;

		if (iconsRef.current[cacheKey] || pendingIconsRef.current.has(cacheKey)) return;
		pendingIconsRef.current.add(cacheKey);
		const generation = iconGenerationRef.current;
		try {
			const icon = await invoke<string | null>("get_app_icon", {
				path,
				name: name || null,
				hwnd: hwnd || null
			});
			if (icon && generation === iconGenerationRef.current) {
				iconsRef.current[cacheKey] = icon;
				if (!isHost) iconsRef.current[path] = icon;
				setIconsTick((t) => t + 1);
			}
		} catch (e) {
			console.error(`Failed to fetch icon for ${path}:`, e);
		} finally {
			// Window changes and the existing poll retry missing icons. Only an
			// actual in-flight request is excluded; no timer can retain a stale HWND.
			if (generation === iconGenerationRef.current) pendingIconsRef.current.delete(cacheKey);
		}
	};

	const handleClearIconCache = async () => {
		try {
			await invoke("clear_icon_cache");
			iconGenerationRef.current += 1;
			pendingIconsRef.current.clear();
			iconsRef.current = {};
			setIconsTick((t) => t + 1);
			pinnedApps.forEach((app) => fetchIcon(app.path, app.name));
		} catch (e) {
			console.error("Failed to clear icon cache:", e);
		}
	};

	const handleIconFileSelect = async (e: React.ChangeEvent<HTMLInputElement>) => {
		const file = e.target.files?.[0];
		const target = iconPickerTargetRef.current;
		if (!file || !target) return;
		if (file.size > 8 * 1024 * 1024) {
			if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
			setToast("Icon file must be 8 MB or smaller");
			toastTimerRef.current = setTimeout(() => setToast(null), 4000);
			e.target.value = "";
			return;
		}

		const reader = new FileReader();
		reader.onload = async () => {
			const dataUri = reader.result as string;
			try {
				const newIcon = await invoke<string>("set_custom_icon", {
					cacheKey: target,
					iconData: dataUri
				});
				setCustomIcons((prev) => ({ ...prev, [target]: newIcon }));
			} catch (err) {
				const msg = typeof err === "string" ? err : "Failed to set icon";
				if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
				setToast(msg);
				toastTimerRef.current = setTimeout(() => setToast(null), 4000);
			}
		};
		reader.readAsDataURL(file);
		e.target.value = "";
	};

	const handleRemoveCustomIcon = async (app: AppInfo) => {
		try {
			await invoke("remove_custom_icon", { path: app.path, name: app.name || null });
			const isHost = isBrowserHost(app.path);
			const ck =
				isHost && app.name
					? `${app.path}:${app.name.toLowerCase()}`
					: app.hwnd
						? `${app.path}-${app.hwnd}`
						: app.path;
			setCustomIcons((prev) => {
				const next = { ...prev };
				delete next[ck];
				delete next[app.path];
				return next;
			});
			// Invalidate only this app's cached icon and re-fetch only this app
			delete iconsRef.current[ck];
			delete iconsRef.current[app.path];
			if (app.hwnd) delete iconsRef.current[`${app.path}-${app.hwnd}`];
			setIconsTick((t) => t + 1);
			fetchIcon(app.path, app.name, app.hwnd);
		} catch (err) {
			console.error("Failed to remove custom icon:", err);
		}
	};

	const handleClosePreview = async (e: React.MouseEvent, hwnd: number) => {
		e.stopPropagation();
		try {
			await invoke("close_window", { hwnd });
			setPreviewData((prev) => {
				if (!prev) return null;
				const remaining = prev.previews.filter((p) => p.hwnd !== hwnd);
				if (remaining.length === 0) {
					setHoveredApp(null);
					return null;
				}
				return { ...prev, previews: remaining };
			});
		} catch (err) {
			console.error("Failed to close window:", err);
		}
	};

	const handleAppClick = async (app: AppInfo) => {
		try {
			if (app.path === "start") {
				await invoke("open_app", { appName: "start" });
			} else if (app.is_background && app.tray_ids?.length === 1) {
				await invoke("activate_tray_icon", { trayId: app.tray_ids[0] });
			} else if (app.all_hwnds && app.all_hwnds.length > 1) {
				// Several windows: bring the most recent forward, then cycle.
				await invoke("focus_app_windows", { hwnds: app.all_hwnds.map(([hwnd]) => hwnd) });
			} else if (app.hwnd) {
				await invoke("focus_window", { hwnd: app.hwnd });
			} else {
				await invoke("open_app", { appName: app.path });
			}
		} catch (e) {
			console.error(`Failed to interact with ${app.name}:`, e);
			showActionError(e);
		}
	};

	const handleNewInstance = async (app: AppInfo) => {
		if (!app || app.path === "start") return;
		try {
			await invoke("launch_new_instance", { appPath: app.path, appName: app.name });
		} catch (e) {
			console.error(`Failed to launch a new instance of ${app.name}:`, e);
		}
	};

	// Middle-click opens a new instance, matching the native taskbar. The
	// mousedown preventDefault suppresses Chromium's autoscroll cursor.
	const handleMiddleClick = (e: React.MouseEvent, app: AppInfo) => {
		if (e.button !== 1) return;
		e.preventDefault();
		e.stopPropagation();
		handleNewInstance(app);
	};

	const togglePin = async (app: AppInfo) => {
		let newPinned;
		if (app.is_pinned) {
			newPinned = pinnedApps.filter((a) => itemKey(a) !== itemKey(app));
		} else {
			// Fuzzy guard: the same app pinned via another entry shape (running
			// window vs installed shortcut) must never create a duplicate.
			if (pinnedApps.some((a) => isSameApp(a, app))) return;
			newPinned = [...pinnedApps, { ...app, is_pinned: true, is_running: false, hwnd: undefined }];
			fetchIcon(app.path, app.name);
		}
		setPinnedApps(newPinned);
		await invoke("save_pinned_apps", { apps: newPinned });
		closeMenu();
	};

	const menuRef = useRef<HTMLDivElement>(null);
	const popupRef = useRef<HTMLDivElement>(null);

	const showActionError = (error: unknown) => {
		if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
		setToast(typeof error === "string" ? error : "Could not complete this action.");
		toastTimerRef.current = setTimeout(() => setToast(null), 5000);
	};

	const openTrayMenu = async (trayId: string) => {
		setNativeMenuOpen(true);
		closeMenu();
		setPreviewData(null);
		try {
			// DOCK_RECT can still include the preview's padded hit area until
			// the next render. Publish the actual bar before placing its menu.
			const bar = dockRef.current?.getBoundingClientRect();
			if (bar) {
				await invoke("update_dock_rect", {
					rect: {
						x: Math.round(bar.x),
						y: Math.round(bar.y),
						width: Math.round(bar.width),
						height: Math.round(bar.height)
					}
				});
			}
			await invoke("show_tray_context_menu", { trayId });
		} catch (error) {
			showActionError(error);
		} finally {
			setNativeMenuOpen(false);
		}
	};

	const handleContextMenu = (e: React.MouseEvent, app: AppInfo | null) => {
		e.stopPropagation();
		e.preventDefault();
		setContextMenu({ x: e.clientX, y: e.clientY, app });
	};

	const handleExtraClick = (extra: DockExtra) => {
		invoke("open_dock_extra", { kind: extra.kind, path: extra.path }).catch(showActionError);
	};

	const handleExtraContextMenu = (e: React.MouseEvent, extra: DockExtra) => {
		e.stopPropagation();
		e.preventDefault();
		setContextMenu({ x: e.clientX, y: e.clientY, app: null, extra });
	};

	const ejectExtra = (extra: DockExtra) => {
		closeMenu();
		invoke("eject_dock_extra", { path: extra.path }).catch(showActionError);
	};

	const removeExtraFromDock = (extra: DockExtra) => {
		const next = removeCustomFolder(
			localStorage.getItem("bloom-dock-extras-custom-folders"),
			extra.path
		);
		localStorage.setItem("bloom-dock-extras-custom-folders", next);
		invoke("save_setting", {
			key: "bloom-dock-extras-custom-folders",
			value: next
		}).catch(console.error);
		closeMenu();
	};

	// Settings > Dock > Drives shows it again.
	const hideDriveFromDock = (extra: DockExtra) => {
		const letter = driveLetter(extra);
		if (!letter) return;
		const next = hideDrive(localStorage.getItem("bloom-dock-extras-hidden-drives"), letter);
		localStorage.setItem("bloom-dock-extras-hidden-drives", next);
		invoke("save_setting", { key: "bloom-dock-extras-hidden-drives", value: next }).catch(
			showActionError
		);
		closeMenu();
	};

	const openTaskView = () => {
		invoke("open_system_action", { action: "task-view" }).catch(showActionError);
	};

	// Like the taskbar's "Hide Task View button"; Settings turns it back on.
	const hideTaskView = () => {
		setDockTaskView(false);
		localStorage.setItem("bloom-dock-task-view", "false");
		invoke("save_setting", { key: "bloom-dock-task-view", value: "false" }).catch(showActionError);
		closeMenu();
	};

	// Measured before paint: the menu's height depends on which items it shows,
	// so it opens just above the cursor and stays inside the dock window.
	// Positions are in visual pixels; the menu's CSS zoom scales left/top.
	const [menuPos, setMenuPos] = useState<{ left: number; top: number } | null>(null);
	useLayoutEffect(() => {
		if (!contextMenu || !menuRef.current) {
			setMenuPos(null);
			return;
		}
		const margin = 8;
		const r = menuRef.current.getBoundingClientRect();
		setMenuPos({
			left: Math.max(margin, Math.min(contextMenu.x, window.innerWidth - r.width - margin)),
			top: Math.max(margin, contextMenu.y - r.height - margin)
		});
	}, [contextMenu, scale]);

	const closeMenu = () => {
		setContextMenu(null);
		setActiveSubmenu(null);
		invoke("set_menu_open", { open: false, rect: null }).catch(() => {});
	};

	const closePopup = () => {
		setShowAddPopup(false);
		invoke("set_menu_open", { open: false, rect: null }).catch(() => {});
	};

	// A press outside the dock while a menu or the Add App popup is open. The
	// click itself goes to whatever is under it (the window region keeps the
	// dock out of the way), so the backend's mouse hook reports it instead.
	useEffect(() => {
		const unlisten = listen("dock-dismiss-menu", () => {
			setContextMenu(null);
			setActiveSubmenu(null);
			setShowAddPopup(false);
		});
		return () => {
			unlisten.then((f) => f());
		};
	}, []);

	const sendDockRegion = useMemo(
		() =>
			createRegionSender(
				(rects) => {
					invoke("set_window_region", { rects }).catch(() => {});
				},
				isSecondaryDock ? 0 : 700
			),
		[]
	);

	// Clip the dock window to what it draws (see window_region.rs).
	// Keep the region around painted controls. A full-width bottom band blocks
	// clicks on the secondary display, whose window has no primary click-through hook.
	useEffect(() => {
		const updatePreviewRegion = () => {
			const bar = dockRef.current?.getBoundingClientRect();
			const wanted: RegionRect[] = [];
			if (bar && !isHidden && isVisible)
				wanted.push(
					padRect(
						{ x: bar.left, y: bar.top, width: bar.width, height: bar.height },
						(isSecondaryDock && !fileDragActive ? 16 : 42) * scale
					)
				);
			if (isDragging) {
				wanted.push({ x: 0, y: 0, width: window.innerWidth, height: window.innerHeight });
			}
			wanted.push(
				...measureElements([
					[".context-menu", 34],
					[".submenu", 34],
					[".dock-toast", 20]
				])
			);
			const activePreview = previewRef.current;
			if (
				activePreview?.dataset.previewSpatial === "ready" &&
				activePreview.dataset.previewId === hoveredApp &&
				previewData?.id === hoveredApp &&
				dockPreviewEnabled &&
				!isDragging &&
				!isHidden
			) {
				const r = activePreview.getBoundingClientRect();
				wanted.push({ x: r.x, y: r.y, width: r.width, height: r.height });
			}
			// The Add App popup grows from scaleY 0, and that animation doesn't
			// re-render the dock, so its own box would be measured collapsed. Its
			// anchor isn't transformed and is exactly as tall as the open popup, so
			// the height comes from there and the width from the popup itself.
			const popup = popupRef.current;
			const anchor = popup?.parentElement;
			if (popup && anchor) {
				const p = popup.getBoundingClientRect();
				const a = anchor.getBoundingClientRect();
				wanted.push(padRect({ x: p.left, y: a.top, width: p.width, height: a.height }, 40));
			}
			sendDockRegion(wanted);
		};
		reportDockRegion.current = updatePreviewRegion;
		updatePreviewRegion();
		return () => {
			reportDockRegion.current = () => {};
		};
	});

	useEffect(() => {
		let open = false;
		let rect = null;

		if (contextMenu && menuRef.current) {
			const r = menuRef.current.getBoundingClientRect();
			rect = {
				x: Math.round(r.x),
				y: Math.round(r.y),
				width: Math.round(r.width + (activeSubmenu ? 160 : 0)),
				height: Math.round(r.height)
			};
			open = true;
		} else if (showAddPopup && popupRef.current) {
			const r = popupRef.current.getBoundingClientRect();
			rect = {
				x: Math.round(r.x),
				y: Math.round(r.y),
				width: Math.round(r.width),
				height: Math.round(r.height)
			};
			open = true;
		}

		invoke("set_menu_open", { open, rect }).catch(() => {});
	}, [contextMenu, menuPos, showAddPopup, pinnedApps, activeApps, activeSubmenu, scale]);

	const dockItems = useMemo(() => {
		const runningMap = new Map();
		activeApps.forEach((a) => {
			const id = appIdentity(a.path, a.executable, a.name);
			if (!runningMap.has(id)) runningMap.set(id, a);
		});

		const matchedRunningKeys = new Set<string>();

		const findRunningApp = (p: AppInfo) => {
			// 1. Try exact match by identity
			const id = appIdentity(p.path, p.executable, p.name);
			let running = runningMap.get(id);
			if (running) {
				matchedRunningKeys.add(appIdentity(running.path, running.executable, running.name));
				return running;
			}

			// 2. Try match by path (without executable)
			const pathId = appIdentity(p.path);
			running = runningMap.get(pathId);
			if (running) {
				matchedRunningKeys.add(appIdentity(running.path, running.executable, running.name));
				return running;
			}

			// 3. Try fallback match by executable name if defined
			if (p.executable) {
				const targetExe = p.executable.toLowerCase();
				const found = activeApps.find(
					(a) => !isIdentifier(a.path) && a.executable?.toLowerCase() === targetExe
				);
				if (found) {
					matchedRunningKeys.add(appIdentity(found.path, found.executable, found.name));
					return found;
				}
			}

			// 4. Try fallback match by path's file name (e.g., if path is "msedge" and running app's executable is "msedge.exe")
			const pinFilename = p.path.split("/").pop()?.split("\\").pop()?.toLowerCase() || "";
			if (pinFilename) {
				const found = activeApps.find((a) => {
					if (isIdentifier(a.path)) return false;
					const runExe =
						a.executable?.toLowerCase() ||
						a.path.split("/").pop()?.split("\\").pop()?.toLowerCase() ||
						"";
					return (
						runExe === pinFilename ||
						runExe === `${pinFilename}.exe` ||
						`${runExe}.exe` === pinFilename
					);
				});
				if (found) {
					matchedRunningKeys.add(appIdentity(found.path, found.executable, found.name));
					return found;
				}
			}

			// A pinned shell id and a visible window can have different paths
			// (for example com.sehaz.bloom and bloom.exe). Match both visible
			// and background apps so the window cannot become a second dock item.
			const equivalent = activeApps.find(
				(app) => !matchedRunningKeys.has(itemKey(app)) && isSameApp(p, app)
			);
			if (equivalent) {
				matchedRunningKeys.add(itemKey(equivalent));
				return equivalent;
			}
			return undefined;
		};

		const pinned: AppInfo[] = [
			{
				name: "Start",
				path: "start",
				icon: null,
				is_running: false,
				is_pinned: true,
				hwnd: undefined,
				all_hwnds: undefined,
				executable: undefined
			},
			...pinnedApps.map((p) => {
				const running = findRunningApp(p);
				return {
					...p,
					is_running: !!running,
					icon_path: running?.path,
					icon_name: running?.name,
					hwnd: running?.hwnd,
					all_hwnds: running?.all_hwnds,
					tray_ids: running?.tray_ids,
					is_background: running?.is_background
				};
			})
		];

		const unpinned = activeOrder
			.map((id) => activeApps.find((a) => appIdentity(a.path, a.executable, a.name) === id))
			.filter(
				(a): a is AppInfo =>
					!!a &&
					!a.is_background &&
					!matchedRunningKeys.has(appIdentity(a.path, a.executable, a.name))
			);

		return [...pinned, ...unpinned];
	}, [pinnedApps, activeApps, activeOrder]);

	const startItem = useMemo(
		() => dockItems.find((i) => i.path === "start") as AppInfo,
		[dockItems]
	);
	// Only a deliberate icon hover dismisses Start. Once dismissed, the session
	// belongs to the whole dock, including the gaps between icons and its popups.
	const dockPopupRequested = !!contextMenu || showAddPopup || nativeMenuOpen;
	// Dismissing Start sends Escape, which would also cancel a file drag.
	const dockHoverTarget =
		!fileDragActive && hoveredApp !== null && (!startItem || hoveredApp !== itemKey(startItem))
			? hoveredApp
			: null;
	const keepShellInteraction =
		shellInteraction && (isDockHovered || !!previewData || dockPopupRequested);
	useEffect(() => {
		const report = (active: boolean) => {
			void invoke("set_dock_popup_active", { active }).catch(console.error);
		};
		if (dockPopupRequested || keepShellInteraction) {
			report(true);
			return;
		}
		// Cancel short pass-overs; restarting for a different icon requires a
		// fresh dwell. A brief leave grace bridges the dock-to-popup handoff.
		const timer = setTimeout(() => report(dockHoverTarget !== null), dockHoverTarget ? 350 : 250);
		return () => clearTimeout(timer);
	}, [dockPopupRequested, dockHoverTarget, keepShellInteraction]);
	useEffect(() => {
		let disposed = false;
		const unlisten = listen<boolean>("dock-shell-interaction", ({ payload }) => {
			if (!disposed) setShellInteraction(payload);
		});
		return () => {
			disposed = true;
			void unlisten.then((stop) => stop());
			void invoke("set_dock_popup_active", { active: false });
		};
	}, []);
	const pinnedItems = useMemo(
		() => dockItems.filter((i) => i.path !== "start" && i.is_pinned),
		[dockItems]
	);
	const unpinnedItems = useMemo(() => dockItems.filter((i) => !i.is_pinned), [dockItems]);

	// Latest state for the Win+Number listener, which subscribes only once.
	useEffect(() => {
		pinnedItemsRef.current = pinnedItems;
		handleAppClickRef.current = handleAppClick;
	});

	useEffect(() => {
		// The backend claims Win+1-9 while the native taskbar is hidden and reports
		// which pinned slot was pressed; behaviour matches a click on that icon.
		const unlisten = listen<number>("dock-win-number", (event) => {
			const app = pinnedItemsRef.current[event.payload];
			if (app) handleAppClickRef.current(app);
		});
		return () => {
			unlisten.then((f) => f());
		};
	}, []);

	// Items are keyed by identity, not path: web apps running in the same
	// browser share one executable path.
	const handleReorder = (newKeys: string[]) => {
		const oldKeys = pinnedApps.map(itemKey);
		if (JSON.stringify(newKeys) !== JSON.stringify(oldKeys)) {
			const reordered = newKeys
				.map((key) => pinnedApps.find((p) => itemKey(p) === key))
				.filter((p): p is AppInfo => !!p);
			setPinnedApps(reordered);
		}
	};

	const handleDragEnd = () => {
		setIsDragging(false);
		setPressedApp(null);
		invoke("save_pinned_apps", { apps: pinnedApps }).catch(console.error);
	};

	useEffect(() => {
		// Only report true dock-window hover, not the edge-hover from Rust,
		// to avoid a feedback loop that keeps the dock open.
		invoke("set_dock_hovered", { hovered: isDockHovered }).catch(() => {});
	}, [isDockHovered]);

	useEffect(() => {
		const handleBlur = () => {
			closeMenu();
			closePopup();
		};
		window.addEventListener("blur", handleBlur);
		return () => window.removeEventListener("blur", handleBlur);
	}, []);

	// Preview-only spatial updates. Existing F04 activation inputs remain independent.
	useLayoutEffect(() => {
		let disposed = false,
			frame = 0,
			revision = 0;
		previewArea.current = null;
		const preview = previewRef.current;
		const items = preview?.querySelector<HTMLElement>(".preview-items");
		const anchor = Array.from(
			dockRef.current?.querySelectorAll<HTMLElement>("[data-preview-anchor]") ?? []
		).find((node) => node.dataset.previewAnchor === previewData?.id);
		if (
			!preview ||
			!items ||
			!anchor ||
			!dockPreviewEnabled ||
			isDragging ||
			previewData?.id !== hoveredApp ||
			isHidden
		)
			return;
		const place = () => {
			frame = 0;
			if (disposed || !preview.isConnected) return;
			const area = previewArea.current;
			const box = anchor.getBoundingClientRect();
			const factor = anchor.offsetWidth ? box.width / anchor.offsetWidth : scale;
			const layout =
				area &&
				previewLayout(
					area,
					box,
					factor,
					previewData?.previews.length ?? 0,
					items.offsetWidth - items.clientWidth,
					window.innerHeight
				);
			preview.dataset.previewSpatial = "unavailable";
			if (layout) {
				const css = (key: string, value: number) => {
					const next = `${value}px`;
					if (preview.style.getPropertyValue(key) !== next) preview.style.setProperty(key, next);
				};
				preview.style.setProperty("--preview-scale", String(factor));
				css("--preview-width", layout.width);
				css("--preview-card-width", layout.cardWidth);
				css("--preview-image-height", layout.imageHeight);
				css("--preview-max-height", layout.maxItemsHeight);
				const measured = preview.getBoundingClientRect();
				const target = placePreview(
					layout.bounds,
					box,
					measured.width,
					measured.height,
					layout.gap
				);
				const host = dockContainerRef.current!.getBoundingClientRect();
				css("--preview-left", target.x - host.x);
				css("--preview-top", target.y - host.y);
				if (
					measured.width <= layout.bounds.width + 0.5 &&
					measured.height <= layout.bounds.height + 0.5
				)
					preview.dataset.previewSpatial = "ready";
			}
			reportDockRect.current();
			reportDockRegion.current();
			loadVisiblePreviews.current();
		};
		const schedule = () => {
			if (!disposed && !frame) frame = requestAnimationFrame(place);
		};
		refreshPreviewLayout.current = schedule;
		const refresh = async () => {
			const generation = ++revision;
			previewArea.current = null;
			preview.dataset.previewSpatial = "pending";
			reportDockRect.current();
			reportDockRegion.current();
			try {
				const win = getCurrentWebviewWindow();
				const [monitor, origin, size, dpi] = await Promise.all([
					currentMonitor(),
					win.innerPosition(),
					win.innerSize(),
					win.scaleFactor()
				]);
				if (disposed || generation !== revision) return;
				if (
					monitor &&
					Math.abs(size.width / dpi - window.innerWidth) <= 2 &&
					Math.abs(size.height / dpi - window.innerHeight) <= 2
				) {
					previewArea.current = previewWorkArea(
						{ ...monitor.workArea.position, ...monitor.workArea.size },
						origin,
						dpi,
						{ width: window.innerWidth, height: window.innerHeight }
					);
				}
			} catch {
				/* Unknown work area stays unavailable; never invent full-screen bounds. */
			}
			schedule();
		};
		const win = getCurrentWebviewWindow();
		const subscriptions = [
			win.onMoved(refresh),
			win.onScaleChanged(refresh),
			listen("activation-geometry-invalidated", refresh),
			// Existing Native broadcast also covers WM_SETTINGCHANGE (work-area changes).
			listen("system-accent-changed", refresh)
		].map((subscription) => subscription.catch(() => () => {}));
		window.addEventListener("resize", refresh);
		const unwatchDpi = onPixelRatioChange(refresh);
		const observer = new ResizeObserver(schedule);
		observer.observe(anchor);
		observer.observe(preview);
		observer.observe(items);
		if (dockRef.current) observer.observe(dockRef.current);
		void refresh();
		return () => {
			disposed = true;
			revision++;
			cancelAnimationFrame(frame);
			observer.disconnect();
			unwatchDpi();
			window.removeEventListener("resize", refresh);
			subscriptions.forEach((subscription) => {
				void subscription.then((unlisten) => unlisten()).catch(() => {});
			});
			refreshPreviewLayout.current = () => {};
			previewArea.current = null;
		};
	}, [
		previewData?.id,
		previewData?.previews.length,
		hoveredApp,
		scale,
		dockPreviewEnabled,
		isDragging
	]);

	useEffect(() => () => cancelPreviewLeave(), []);
	useEffect(() => {
		cancelPreviewLeave();
		if (!dockPreviewEnabled || isDragging || isHidden || dockPopupRequested)
			isPreviewHoveredRef.current = false;
		if (isHidden) setHoveredApp(null);
	}, [hoveredApp, dockPreviewEnabled, isDragging, isHidden, dockPopupRequested]);

	useEffect(() => {
		let cancelled = false;
		let unavailableTimer: ReturnType<typeof setTimeout> | undefined;
		if (previewTimerRef.current) clearTimeout(previewTimerRef.current);
		if (hoveredAppRef.current !== hoveredApp || isDragging) isPreviewHoveredRef.current = false;
		hoveredAppRef.current = hoveredApp;
		loadVisiblePreviews.current = () => {};
		pumpPreviewCaptures.current = () => {};
		let previewFrame = 0;
		// A menu or the Add App popup owns the space above the Dock while open.
		if (!dockPreviewEnabled || isDragging || isHidden || dockPopupRequested) {
			setPreviewData(null);
			return;
		}

		if (!hoveredApp) {
			const timer = setTimeout(() => setPreviewData(null), 100);
			return () => clearTimeout(timer);
		}

		if (hoveredApp && !isDragging) {
			const app = dockItems.find((a) => itemKey(a) === hoveredApp);
			if (app && app.is_running && !app.is_background) {
				const hwndsToCapture = app.all_hwnds || (app.hwnd ? [[app.hwnd, app.name]] : []);
				if (!hwndsToCapture.length) {
					setPreviewData(null);
					return;
				}

				previewTimerRef.current = setTimeout(() => {
					const id = itemKey(app);
					if (hoveredAppRef.current !== id) return;
					setPreviewData((previous) => ({
						id,
						previews: reconcilePreviewWindows(
							previous?.id === id ? previous.previews : [],
							hwndsToCapture as [number, string][]
						)
					}));
					unavailableTimer = setTimeout(() => {
						if (cancelled || hoveredAppRef.current !== id) return;
						setPreviewData((current) =>
							current?.id === id
								? {
										...current,
										previews: current.previews.map((preview) =>
											preview.image ? preview : { ...preview, unavailable: true }
										)
									}
								: current
						);
					}, 2500);
					const update = (hwnd: number, image: string | null) => {
						if (cancelled || hoveredAppRef.current !== id) return;
						setPreviewData((current) =>
							current?.id === id
								? {
										...current,
										previews: current.previews.map((preview) =>
											preview.hwnd === hwnd
												? {
														...preview,
														image: image ?? preview.image,
														unavailable: !image && !preview.image
													}
												: preview
										)
									}
								: current
						);
					};
					const captureQueue: number[] = [];

					const pumpCaptures = () => {
						if (previewRef.current?.dataset.previewSpatial !== "ready") return;
						while (
							previewCaptureSlots.current < 3 &&
							captureQueue.length &&
							!cancelled &&
							hoveredAppRef.current === id
						) {
							const hwnd = captureQueue.shift()!;
							const card = previewRef.current?.querySelector<HTMLElement>(
								`[data-preview-hwnd="${hwnd}"]`
							);
							const viewport = card?.closest(".preview-items");
							const box = card?.getBoundingClientRect(),
								visible = viewport?.getBoundingClientRect();
							if (
								!box ||
								!visible ||
								box.bottom <= visible.top ||
								box.top >= visible.bottom ||
								box.right <= visible.left ||
								box.left >= visible.right
							) {
								requested.delete(hwnd);
								continue;
							}
							previewCaptureSlots.current++;
							void invoke<[string, number] | null>("capture_window_thumbnail", {
								hwnd,
								maxWidth: 320,
								maxHeight: 200
							})
								.then((result) => update(hwnd, result?.[0] ?? null))
								.catch(() => update(hwnd, null))
								.finally(() => {
									previewCaptureSlots.current--;
									pumpPreviewCaptures.current();
								});
						}
					};
					pumpPreviewCaptures.current = pumpCaptures;
					const requested = new Set<number>();
					const requestVisible = () => {
						if (cancelled || hoveredAppRef.current !== id) return;
						const viewport = previewRef.current?.querySelector<HTMLElement>(".preview-items");
						if (
							!viewport ||
							viewport.closest<HTMLElement>(".preview-tooltip")?.dataset.previewSpatial !== "ready"
						)
							return;
						const visible = viewport.getBoundingClientRect();
						for (const card of viewport.querySelectorAll<HTMLElement>("[data-preview-hwnd]")) {
							const box = card.getBoundingClientRect();
							if (
								box.bottom <= visible.top ||
								box.top >= visible.bottom ||
								box.right <= visible.left ||
								box.left >= visible.right
							)
								continue;
							const hwnd = Number(card.dataset.previewHwnd);
							if (requested.has(hwnd)) continue;
							requested.add(hwnd);
							void invoke<[string, number] | null>("get_cached_window_thumbnail", { hwnd })
								.then((cached) => {
									if (cancelled || hoveredAppRef.current !== id) return;
									if (cached) update(hwnd, cached[0]);
									if (!cached || Date.now() - cached[1] >= 1500) {
										captureQueue.push(hwnd);
										pumpCaptures();
									}
								})
								.catch(() => {
									if (cancelled || hoveredAppRef.current !== id) return;
									captureQueue.push(hwnd);
									pumpCaptures();
								});
						}
						pumpCaptures();
					};
					loadVisiblePreviews.current = requestVisible;
					previewFrame = requestAnimationFrame(requestVisible);
				}, 40);
			} else {
				setPreviewData(null);
			}
		}

		return () => {
			cancelled = true;
			if (previewTimerRef.current) clearTimeout(previewTimerRef.current);
			if (unavailableTimer) clearTimeout(unavailableTimer);
			cancelAnimationFrame(previewFrame);
			loadVisiblePreviews.current = () => {};
			pumpPreviewCaptures.current = () => {};
		};
	}, [hoveredApp, isDragging, dockItems, dockPreviewEnabled, isHidden, dockPopupRequested]);

	const fileDragHost = useRef({
		target: (_x: number, _y: number): DropTarget | null => null,
		app: (_key: string): object | null => null,
		listsWindows: false
	});
	useEffect(() => {
		const find = (key: string) => dockItems.find((item) => itemKey(item) === key);
		const windowsOf = (app: AppInfo) =>
			app.is_running && !app.is_background
				? (app.all_hwnds?.map(([hwnd]) => hwnd) ?? (app.hwnd ? [app.hwnd] : []))
				: [];
		fileDragHost.current = {
			listsWindows: dockPreviewEnabled,
			target: (x, y) => {
				const at = document.elementFromPoint(
					x / window.devicePixelRatio,
					y / window.devicePixelRatio
				);
				const card = at?.closest<HTMLElement>("[data-preview-hwnd]");
				const list = card?.closest<HTMLElement>("[data-preview-id]")?.dataset.previewId;
				if (card && list)
					return { kind: "window", key: list, hwnd: Number(card.dataset.previewHwnd) };
				const key = at?.closest<HTMLElement>("[data-preview-anchor]")?.dataset.previewAnchor;
				const app = key ? find(key) : undefined;
				if (!key || !app || app.path.toLowerCase().includes("bloom-next.exe")) return null;
				return { kind: "app", key, windows: windowsOf(app) };
			},
			app: (key) => {
				const app = find(key);
				return app
					? {
							name: app.name,
							path: app.path,
							icon_path: app.icon_path ?? null,
							executable: app.executable ?? null,
							hwnd: windowsOf(app)[0] ?? null
						}
					: null;
			}
		};
	});
	useEffect(() => {
		const controller = createFileDrag({
			view: setFileDrag,
			support: async (drag, key) => {
				const target = fileDragHost.current.app(key);
				return target ? invoke("dock_drop_support", { drag, target }) : "hold";
			},
			accept: (accept) => {
				invoke("dock_drop_accept", { accept }).catch(() => {});
			},
			raise: (hwnd) => invoke<boolean>("dock_drop_raise", { hwnd }),
			open: async (drag, key) => {
				const target = fileDragHost.current.app(key);
				if (target) await invoke("dock_drop_open", { drag, target });
			},
			cancel: () => {
				invoke("dock_drop_cancel").catch(() => {});
			},
			fail: showActionError,
			listsWindows: () => fileDragHost.current.listsWindows
		});
		// The Dock slides, grows and opens lists under a resting pointer, which
		// sends no new position, so what lies there is looked up again.
		let point = { x: 0, y: 0 };
		let recheck: ReturnType<typeof setInterval> | undefined;
		const end = () => {
			clearInterval(recheck);
			setFileDragActive(false);
			setIsDockHovered(false);
			setHoveredApp(null);
		};
		const unlisten = getCurrentWebviewWindow().listen<{
			phase: "enter" | "move" | "leave" | "drop";
			drag: number;
			x: number;
			y: number;
		}>("dock-file-drag", ({ payload: { phase, drag, x, y } }) => {
			if (phase === "leave") {
				controller.leave();
				end();
				return;
			}
			point = { x, y };
			const target = fileDragHost.current.target(x, y);
			if (phase === "enter") {
				setFileDragActive(true);
				setIsDockHovered(true);
				setHoveredApp(null);
				setPressedApp(null);
				controller.enter(drag, target);
				clearInterval(recheck);
				recheck = setInterval(
					() => controller.move(fileDragHost.current.target(point.x, point.y)),
					100
				);
			} else if (phase === "move") controller.move(target);
			else {
				controller.drop(target);
				end();
			}
		});
		invoke("setup_dock_drop").catch(() => {});
		return () => {
			clearInterval(recheck);
			controller.leave();
			void unlisten.then((stop) => stop());
		};
	}, []);
	// A window dragged out of its preview. Native code follows the pointer from
	// the first movement on; the list closes by itself once the pointer leaves.
	const windowDrag = useMemo(
		() =>
			createWindowDrag({
				start: async (hwnd, down) => {
					const bar = dockRef.current?.getBoundingClientRect();
					const preview = previewRef.current?.getBoundingClientRect();
					const picture = previewRef.current
						?.querySelector(`[data-preview-hwnd="${hwnd}"]`)
						?.firstElementChild?.getBoundingClientRect();
					if (!bar || !preview || !picture) return;
					const ratio = window.devicePixelRatio;
					const { x, y } = physicalBox({ ...down, width: 0, height: 0 }, ratio);
					await invoke("dock_window_drag", {
						start: {
							hwnd,
							x,
							y,
							thumbnail: physicalBox(picture, ratio),
							bar: physicalBox(bar, ratio),
							preview: physicalBox(preview, ratio)
						}
					});
				},
				view: setDraggedWindow,
				fail: showActionError
			}),
		[]
	);
	useEffect(() => {
		const move = (e: PointerEvent) =>
			windowDrag.move({ x: e.clientX, y: e.clientY }, (e.buttons & 1) === 1);
		window.addEventListener("pointermove", move);
		window.addEventListener("pointerup", windowDrag.release);
		window.addEventListener("pointercancel", windowDrag.release);
		return () => {
			window.removeEventListener("pointermove", move);
			window.removeEventListener("pointerup", windowDrag.release);
			window.removeEventListener("pointercancel", windowDrag.release);
		};
	}, [windowDrag]);
	const previewCard = (hwnd: number) => ({
		"data-window-drag": draggedWindow === hwnd ? "out" : undefined,
		onPointerDown: (e: React.PointerEvent) => {
			if (e.button === 0 && e.pointerType !== "touch" && !(e.target as Element).closest("button"))
				windowDrag.press(hwnd, { x: e.clientX, y: e.clientY });
		},
		onClick: () => {
			if (windowDrag.clicks()) void invoke("focus_window", { hwnd });
		}
	});
	// The window list is the ordinary preview, opened by the hold.
	useEffect(() => {
		if (fileDragActive) setHoveredApp(fileDrag.list);
	}, [fileDragActive, fileDrag.list]);

	const fileDropState = (app: AppInfo) =>
		fileDrag.key !== itemKey(app)
			? undefined
			: fileDrag.support === "elevated"
				? "blocked"
				: "over";
	const renderFileDrop = (app: AppInfo) => {
		if (fileDrag.key !== itemKey(app)) return null;
		const label = fileDragLabel(fileDrag, app.name);
		return (
			<>
				{label && <div className="tooltip file-drop-label">{label}</div>}
				{fileDrag.holding && fileDrag.hwnd === null && <span className="file-hold" />}
			</>
		);
	};

	const iconVariants = {
		idle: { y: 0, scale: 1 },
		hover: { y: -5, scale: 1.1 },
		drag: { y: -10, scale: 1.1, opacity: 0.8 },
		tap: { scale: 0.95 }
	};

	const renderExtra = (extra: DockExtra) => (
		<motion.div
			key={extra.id}
			layout
			initial={{ opacity: 0, scale: 0 }}
			animate={{ opacity: 1, scale: 1 }}
			exit={{ opacity: 0, scale: 0, transition: { duration: 0.12 } }}
			className="dock-icon-wrapper"
			onContextMenu={(e) => handleExtraContextMenu(e, extra)}
			onMouseEnter={() => setHoveredApp(extra.id)}
			onMouseLeave={() => {
				setHoveredApp(null);
				setPressedApp(null);
			}}
			onMouseDown={(e) => {
				if (e.button === 1) e.preventDefault();
			}}
			onClick={(e) => {
				e.stopPropagation();
				handleExtraClick(extra);
			}}
		>
			{hoveredApp === extra.id && !dockPopupRequested && (
				<div className="tooltip">{extra.name}</div>
			)}
			<motion.div
				className="dock-icon"
				variants={iconVariants}
				animate={pressedApp === extra.id ? "tap" : hoveredApp === extra.id ? "hover" : "idle"}
				onPointerDown={() => setPressedApp(extra.id)}
				onPointerUp={() => setPressedApp(null)}
				onPointerCancel={() => setPressedApp(null)}
			>
				{extra.icon ? (
					<img src={extra.icon} alt={extra.name} draggable={false} />
				) : (
					<div className="fallback-icon">{extra.name[0]}</div>
				)}
			</motion.div>
		</motion.div>
	);

	return (
		<div
			ref={dockContainerRef}
			className={`dock-container ${isDragging ? "dragging" : ""}`}
			onClick={closeMenu}
		>
			<div
				style={{
					width: "100%",
					height: "100%",
					display: "flex",
					justifyContent: "center",
					alignItems: "flex-end"
				}}
			>
				<motion.div
					ref={dockRef}
					onAnimationComplete={() => refreshPreviewLayout.current()}
					onLayoutAnimationComplete={() => refreshPreviewLayout.current()}
					layout
					className={`dock ${isExpanded && isVisible ? "dock-expanded" : ""} ${isImpacted && !isExpanded && !isHidden ? "dock-impacted" : ""} ${dockIconOnly ? "dock-icon-only" : ""} ${isAdaptive ? "dock-adaptive" : ""}`}
					onMouseEnter={() => setIsDockHovered(true)}
					onMouseLeave={() => {
						setIsDockHovered(false);
						leavePreviewApp();
						setPressedApp(null);
					}}
					initial={{
						y: -800,
						opacity: 1,
						width: 34,
						height: 34,
						borderTopLeftRadius: dockRadius,
						borderTopRightRadius: dockRadius,
						borderBottomLeftRadius: dockRadius,
						borderBottomRightRadius: dockRadius
					}}
					animate={{
						y: !isReady ? -800 : isVisible ? (isHidden ? 100 : 0) : 150,
						width: isExpanded && isVisible ? (isAdaptive ? adaptiveWidth : "auto") : 34,
						height: isExpanded && isVisible ? "auto" : 34,
						borderTopLeftRadius: dockRadius,
						borderTopRightRadius: dockRadius,
						borderBottomLeftRadius: (isImpacted || isExpanded) && isVisible ? 0 : dockRadius,
						borderBottomRightRadius: (isImpacted || isExpanded) && isVisible ? 0 : dockRadius,
						opacity: isVisible ? 1 : 0,
						scale: scale
					}}
					transition={{
						y: {
							type: "tween",
							duration: isReady ? (isHidden ? 0.16 : 0.12) : 0.25,
							ease: "easeOut"
						},
						width: { type: "spring", stiffness: 250, damping: 22, mass: 0.8 },
						height: { type: "spring", stiffness: 250, damping: 22, mass: 0.8 },
						layout: isDragging ? { duration: 0 } : { type: "spring", stiffness: 300, damping: 25 },
						borderTopLeftRadius: { type: "spring", stiffness: 500, damping: 30 },
						borderTopRightRadius: { type: "spring", stiffness: 500, damping: 30 },
						borderBottomLeftRadius: { type: "spring", stiffness: 500, damping: 30 },
						borderBottomRightRadius: { type: "spring", stiffness: 500, damping: 30 },
						opacity: { type: "tween", duration: 0.2 },
						scale: { duration: 0 }
					}}
					style={
						{
							originX: 0.5,
							originY: 1,
							minWidth: 34,
							"--dock-radius": `${dockRadius}px`
						} as React.CSSProperties
					}
					onContextMenu={(e) => handleContextMenu(e, null)}
				>
					<EdgeSurface
						edge="bottom"
						flares={isExpanded && !isHidden}
						reflective={edgeShineEnabled}
					/>
					<AnimatePresence>
						{isExpanded && (
							<motion.div
								key="dock-content"
								initial={{ opacity: 0 }}
								animate={{ opacity: 1 }}
								exit={{ opacity: 0 }}
								transition={{ duration: 0.15 }}
								className="dock-reorder-container"
							>
								{startItem && (
									<motion.div
										initial={{ opacity: 0, scale: 0 }}
										animate={{ opacity: 1, scale: 1 }}
										transition={{
											opacity: { duration: 0.15, delay: 0.15 },
											scale: { type: "spring", stiffness: 400, damping: 25, delay: 0.15 }
										}}
										className="dock-icon-wrapper"
										onContextMenu={(e) => handleContextMenu(e, startItem)}
										onMouseEnter={() => setHoveredApp(itemKey(startItem))}
										onMouseLeave={() => {
											setHoveredApp(null);
											setPressedApp(null);
										}}
									>
										{!dockPopupRequested &&
											(!dockPreviewEnabled ||
												(dockPreviewEnabled && hoveredApp === itemKey(startItem))) && (
												<div className="tooltip">{startItem.name}</div>
											)}
										<motion.div
											className="dock-icon"
											variants={iconVariants}
											animate={
												pressedApp === itemKey(startItem)
													? "tap"
													: hoveredApp === itemKey(startItem)
														? "hover"
														: "idle"
											}
											onPointerDown={() => setPressedApp(itemKey(startItem))}
											onPointerUp={() => setPressedApp(null)}
											onPointerCancel={() => setPressedApp(null)}
											onClick={(e) => {
												e.stopPropagation();
												handleAppClick(startItem);
											}}
										>
											<img
												src={resolveStartIcon(startIcon)}
												alt="Start"
												className="bloom-icon-img"
												style={
													startIcon.startsWith("custom:") ? { borderRadius: "8px" } : undefined
												}
												draggable={false}
											/>
										</motion.div>
									</motion.div>
								)}

								{dockTaskView && (
									<motion.div
										key="task-view"
										initial={{ opacity: 0, scale: 0 }}
										animate={{ opacity: 1, scale: 1 }}
										exit={{ opacity: 0, scale: 0, transition: { duration: 0.12 } }}
										className="dock-icon-wrapper"
										onContextMenu={(e) => {
											e.stopPropagation();
											e.preventDefault();
											setContextMenu({ x: e.clientX, y: e.clientY, app: null, taskView: true });
										}}
										onMouseEnter={() => setHoveredApp("task-view")}
										onMouseLeave={() => {
											setHoveredApp(null);
											setPressedApp(null);
										}}
									>
										{!dockPopupRequested && (!dockPreviewEnabled || hoveredApp === "task-view") && (
											<div className="tooltip">Task View</div>
										)}
										<motion.div
											className="dock-icon"
											variants={iconVariants}
											animate={
												pressedApp === "task-view"
													? "tap"
													: hoveredApp === "task-view"
														? "hover"
														: "idle"
											}
											onPointerDown={() => setPressedApp("task-view")}
											onPointerUp={() => setPressedApp(null)}
											onPointerCancel={() => setPressedApp(null)}
											onClick={(e) => {
												e.stopPropagation();
												openTaskView();
											}}
										>
											<TaskViewIcon />
										</motion.div>
									</motion.div>
								)}

								{dockExtrasPosition === "left" && dockExtras.length > 0 && (
									<>
										{dockExtras.map((extra) => renderExtra(extra))}
										<div
											className="dock-app-divider"
											role="separator"
											aria-orientation="vertical"
										/>
									</>
								)}

								<Reorder.Group
									as="div"
									axis="x"
									values={pinnedItems.map(itemKey)}
									onReorder={handleReorder}
									className="dock-reorder-group"
								>
									{pinnedItems.map((app) => (
										<Reorder.Item
											as="div"
											key={itemKey(app)}
											value={itemKey(app)}
											style={{ position: "relative" }}
											onDragStart={() => {
												setIsDragging(true);
												setHoveredApp(null);
												setPressedApp(null);
											}}
											onDragEnd={handleDragEnd}
											onContextMenu={(e) => handleContextMenu(e, app)}
											onMouseDown={(e) => {
												if (e.button === 1) e.preventDefault();
											}}
											onAuxClick={(e) => handleMiddleClick(e, app)}
											onClick={(e) => {
												e.stopPropagation();
												if (!isDragging) handleAppClick(app);
											}}
										>
											<motion.div
												className="dock-icon-wrapper"
												initial={ITEM_INITIAL}
												animate={ITEM_ANIMATE}
												exit={ITEM_EXIT}
												transition={ITEM_ENTRY_TRANSITION}
												data-preview-anchor={itemKey(app)}
												data-file-drop={fileDropState(app)}
												onAnimationComplete={() => refreshPreviewLayout.current()}
												onLayoutAnimationComplete={() => refreshPreviewLayout.current()}
												onMouseEnter={() => enterPreviewApp(itemKey(app))}
												onMouseLeave={() => {
													if (!isPreviewHoveredRef.current) {
														leavePreviewApp();
														setPressedApp(null);
													}
												}}
											>
												{dockContainerRef.current &&
													createPortal(
														<AnimatePresence>
															{dockPreviewEnabled &&
																!isHidden &&
																!dockPopupRequested &&
																isVisible &&
																previewData &&
																previewData.id === itemKey(app) &&
																hoveredApp === itemKey(app) && (
																	<motion.div
																		ref={(node) => {
																			if (!node) return;
																			previewRef.current = node;
																			return () => {
																				if (previewRef.current === node) previewRef.current = null;
																			};
																		}}
																		data-preview-id={itemKey(app)}
																		className={`preview-tooltip ${previewData.previews.length > 1 ? "multi" : ""}`}
																		data-preview-spatial="pending"
																		onAnimationComplete={() => refreshPreviewLayout.current()}
																		initial={{ opacity: 0, y: 10, scale: 0.95 }}
																		animate={{ opacity: 1, y: 0, scale: 1 }}
																		exit={{ opacity: 0, scale: 0.95 }}
																		transition={{ duration: 0.15 }}
																		onMouseEnter={() => {
																			if (hoveredAppRef.current !== itemKey(app)) return;
																			isPreviewHoveredRef.current = true;
																			enterPreviewApp(itemKey(app));
																		}}
																		onMouseLeave={() => {
																			if (hoveredAppRef.current !== itemKey(app)) return;
																			isPreviewHoveredRef.current = false;
																			leavePreviewApp();
																			setPressedApp(null);
																		}}
																	>
																		<div
																			className="preview-items"
																			onScroll={() => loadVisiblePreviews.current()}
																		>
																			{previewData.previews.map((prev, idx) => (
																				<div
																					key={prev.hwnd}
																					className="preview-item"
																					data-preview-hwnd={prev.hwnd}
																					data-file-drop={
																						fileDrag.hwnd === prev.hwnd ? "over" : undefined
																					}
																					{...previewCard(prev.hwnd)}
																				>
																					{prev.image ? (
																						<img
																							src={prev.image}
																							alt={`Preview ${idx}`}
																							draggable={false}
																						/>
																					) : (
																						<div className="preview-placeholder">
																							{prev.unavailable
																								? "Preview unavailable"
																								: "Loading preview…"}
																						</div>
																					)}
																					<div className="preview-label">
																						{prev.title || app.name}
																					</div>
																					{fileDrag.holding && fileDrag.hwnd === prev.hwnd && (
																						<span className="file-hold" />
																					)}
																					<button
																						className="preview-close-btn"
																						onClick={(e) => handleClosePreview(e, prev.hwnd)}
																						title="Close Window"
																					>
																						<svg
																							width="10"
																							height="10"
																							viewBox="0 0 24 24"
																							fill="none"
																							stroke="currentColor"
																							strokeWidth="3"
																							strokeLinecap="round"
																						>
																							<line x1="18" y1="6" x2="6" y2="18"></line>
																							<line x1="6" y1="6" x2="18" y2="18"></line>
																						</svg>
																					</button>
																				</div>
																			))}
																		</div>
																	</motion.div>
																)}
														</AnimatePresence>,
														dockContainerRef.current
													)}

												{/* Fallback to text tooltip if previews are disabled, app isn't running, or preview failed to load */}
												{!dockPopupRequested &&
													(!dockPreviewEnabled ||
														(dockPreviewEnabled &&
															hoveredApp === itemKey(app) &&
															!previewData)) && <div className="tooltip">{app.name}</div>}
												{renderFileDrop(app)}
												<motion.div
													className="dock-icon"
													variants={iconVariants}
													animate={
														pressedApp === itemKey(app)
															? "tap"
															: isDragging && !app.is_pinned
																? "idle"
																: fileDropState(app) === "over" ||
																	  (hoveredApp === itemKey(app) && !isDragging)
																	? "hover"
																	: "idle"
													}
													whileDrag="drag"
													onPointerDown={() => setPressedApp(itemKey(app))}
													onPointerUp={() => setPressedApp(null)}
													onPointerCancel={() => setPressedApp(null)}
												>
													{(() => {
														const isHost = isBrowserHost(app.path);
														const cacheKey = isHost
															? `${app.path}:${app.name.toLowerCase()}`
															: app.hwnd
																? `${app.path}-${app.hwnd}`
																: app.path;
														// Running host items must not use the shared path fallback: the
														// browser and its PWAs share one path, so it would leak one item's
														// icon onto the others.
														const allowPathFallback = !isHost || !app.is_running;
														const icon =
															customIcons[cacheKey] ||
															(allowPathFallback && customIcons[app.path]) ||
															iconsRef.current[dockIconKey(app, isHost)] ||
															iconsRef.current[cacheKey] ||
															(allowPathFallback && iconsRef.current[app.path]) ||
															app.icon;

														const isBloomOrSettings =
															app.name.toLowerCase() === "settings" ||
															app.name.toLowerCase() === "bloom" ||
															app.path.toLowerCase().includes("bloom-next.exe");

														return icon ? (
															<img
																src={icon}
																alt={app.name}
																className={isBloomOrSettings ? "bloom-icon-img" : ""}
																draggable={false}
															/>
														) : (
															<div className="fallback-icon">{app.name[0]}</div>
														);
													})()}
												</motion.div>
												{app.is_running && !app.is_background && (
													<WindowDots
														count={app.all_hwnds?.length ?? 1}
														background={app.is_background}
													/>
												)}
											</motion.div>
										</Reorder.Item>
									))}
								</Reorder.Group>

								{dockSeparatorEnabled &&
									unpinnedItems.length > 0 &&
									(pinnedItems.length > 0 || startItem) && (
										<div
											className="dock-app-divider"
											role="separator"
											aria-orientation="vertical"
										/>
									)}

								{unpinnedItems.map((app) => (
									<motion.div
										key={itemKey(app)}
										layout
										initial={{ opacity: 0, scale: 0 }}
										animate={{
											opacity: 1,
											scale: 1,
											transition: {
												opacity: { duration: 0.15, delay: 0.15 },
												scale: { type: "spring", stiffness: 400, damping: 25, delay: 0.15 }
											}
										}}
										exit={{ opacity: 0, scale: 0, transition: { duration: 0.12 } }}
										className="dock-icon-wrapper"
										onContextMenu={(e) => handleContextMenu(e, app)}
										data-preview-anchor={itemKey(app)}
										data-file-drop={fileDropState(app)}
										onAnimationComplete={() => refreshPreviewLayout.current()}
										onLayoutAnimationComplete={() => refreshPreviewLayout.current()}
										onMouseEnter={() => enterPreviewApp(itemKey(app))}
										onMouseLeave={() => {
											if (!isPreviewHoveredRef.current) {
												leavePreviewApp();
												setPressedApp(null);
											}
										}}
										onMouseDown={(e) => {
											if (e.button === 1) e.preventDefault();
										}}
										onAuxClick={(e) => handleMiddleClick(e, app)}
										onClick={(e) => {
											e.stopPropagation();
											handleAppClick(app);
										}}
									>
										{dockContainerRef.current &&
											createPortal(
												<AnimatePresence>
													{dockPreviewEnabled &&
														!isHidden &&
														!dockPopupRequested &&
														isVisible &&
														previewData &&
														previewData.id === itemKey(app) &&
														hoveredApp === itemKey(app) && (
															<motion.div
																ref={(node) => {
																	if (!node) return;
																	previewRef.current = node;
																	return () => {
																		if (previewRef.current === node) previewRef.current = null;
																	};
																}}
																data-preview-id={itemKey(app)}
																className={`preview-tooltip ${previewData.previews.length > 1 ? "multi" : ""}`}
																data-preview-spatial="pending"
																onAnimationComplete={() => refreshPreviewLayout.current()}
																initial={{ opacity: 0, y: 10, scale: 0.95 }}
																animate={{ opacity: 1, y: 0, scale: 1 }}
																exit={{ opacity: 0, scale: 0.95 }}
																transition={{ duration: 0.15 }}
																onMouseEnter={() => {
																	if (hoveredAppRef.current !== itemKey(app)) return;
																	isPreviewHoveredRef.current = true;
																	enterPreviewApp(itemKey(app));
																}}
																onMouseLeave={() => {
																	if (hoveredAppRef.current !== itemKey(app)) return;
																	isPreviewHoveredRef.current = false;
																	leavePreviewApp();
																	setPressedApp(null);
																}}
															>
																<div
																	className="preview-items"
																	onScroll={() => loadVisiblePreviews.current()}
																>
																	{previewData.previews.map((prev, idx) => (
																		<div
																			key={prev.hwnd}
																			className="preview-item"
																			data-preview-hwnd={prev.hwnd}
																			data-file-drop={
																				fileDrag.hwnd === prev.hwnd ? "over" : undefined
																			}
																			{...previewCard(prev.hwnd)}
																		>
																			{prev.image ? (
																				<img
																					src={prev.image}
																					alt={`Preview ${idx}`}
																					draggable={false}
																				/>
																			) : (
																				<div className="preview-placeholder">
																					{prev.unavailable
																						? "Preview unavailable"
																						: "Loading preview…"}
																				</div>
																			)}
																			<div className="preview-label">{prev.title || app.name}</div>
																			{fileDrag.holding && fileDrag.hwnd === prev.hwnd && (
																				<span className="file-hold" />
																			)}
																			<button
																				className="preview-close-btn"
																				onClick={(e) => handleClosePreview(e, prev.hwnd)}
																				title="Close Window"
																			>
																				<svg
																					width="10"
																					height="10"
																					viewBox="0 0 24 24"
																					fill="none"
																					stroke="currentColor"
																					strokeWidth="3"
																					strokeLinecap="round"
																				>
																					<line x1="18" y1="6" x2="6" y2="18"></line>
																					<line x1="6" y1="6" x2="18" y2="18"></line>
																				</svg>
																			</button>
																		</div>
																	))}
																</div>
															</motion.div>
														)}
												</AnimatePresence>,
												dockContainerRef.current
											)}
										{!dockPopupRequested &&
											(!dockPreviewEnabled ||
												(dockPreviewEnabled && hoveredApp === itemKey(app) && !previewData)) && (
												<div className="tooltip">{app.name}</div>
											)}
										{renderFileDrop(app)}
										<motion.div
											className="dock-icon"
											variants={iconVariants}
											animate={
												pressedApp === itemKey(app)
													? "tap"
													: fileDropState(app) === "over" ||
														  (hoveredApp === itemKey(app) && !isDragging)
														? "hover"
														: "idle"
											}
											onPointerDown={() => setPressedApp(itemKey(app))}
											onPointerUp={() => setPressedApp(null)}
											onPointerCancel={() => setPressedApp(null)}
										>
											{(() => {
												const isHost = isBrowserHost(app.path);
												const cacheKey = isHost
													? `${app.path}:${app.name.toLowerCase()}`
													: app.hwnd
														? `${app.path}-${app.hwnd}`
														: app.path;
												// Running host items must not use the shared path fallback: the
												// browser and its PWAs share one path, so it would leak one item's
												// icon onto the others.
												const allowPathFallback = !isHost || !app.is_running;
												const icon =
													customIcons[cacheKey] ||
													(allowPathFallback && customIcons[app.path]) ||
													iconsRef.current[dockIconKey(app, isHost)] ||
													iconsRef.current[cacheKey] ||
													(allowPathFallback && iconsRef.current[app.path]) ||
													app.icon;
												const isBloomOrSettings =
													app.name.toLowerCase() === "settings" ||
													app.name.toLowerCase() === "bloom" ||
													app.path.toLowerCase().includes("bloom-next.exe");
												return icon ? (
													<img
														src={icon}
														alt={app.name}
														className={isBloomOrSettings ? "bloom-icon-img" : ""}
														draggable={false}
													/>
												) : (
													<div className="fallback-icon">{app.name[0]}</div>
												);
											})()}
										</motion.div>
										{app.is_running && !app.is_background && (
											<WindowDots
												count={app.all_hwnds?.length ?? 1}
												background={app.is_background}
											/>
										)}
									</motion.div>
								))}

								{dockExtrasPosition === "right" && dockExtras.length > 0 && (
									<>
										<div
											className="dock-app-divider"
											role="separator"
											aria-orientation="vertical"
										/>
										{dockExtras.map((extra) => renderExtra(extra))}
									</>
								)}
							</motion.div>
						)}
					</AnimatePresence>
				</motion.div>
			</div>

			{contextMenu && (
				<div
					ref={menuRef}
					className="context-menu"
					style={{
						left: (menuPos?.left ?? contextMenu.x) / scale,
						top: (menuPos?.top ?? contextMenu.y) / scale,
						visibility: menuPos ? "visible" : "hidden",
						zoom: scale
					}}
					onClick={(e) => e.stopPropagation()}
				>
					{!contextMenu.extra &&
						!contextMenu.taskView &&
						(!contextMenu.app || contextMenu.app.path === "start") && (
							<div
								style={{
									maxHeight: Math.max(64, window.innerHeight / scale - 200),
									overflowY: "auto"
								}}
							>
								{(contextMenu.app
									? [
											["installed-apps", "Installed Apps"],
											["power-options", "Power Options"],
											["device-manager", "Device Manager"],
											["network-connections", "Network Connections"],
											["disk-management", "Disk Management"],
											["computer-management", "Computer Management"],
											["task-manager", "Task Manager"],
											["settings", "Settings"]
										]
									: [
											["task-manager", "Task Manager"],
											["taskbar-settings", "Taskbar Settings"]
										]
								).map(([action, label]) => (
									<div
										key={action}
										className="menu-item"
										onClick={() => {
											closeMenu();
											invoke("open_system_action", { action }).catch(showActionError);
										}}
									>
										{label}
									</div>
								))}
								<div className="menu-divider" />
							</div>
						)}
					{contextMenu.extra ? (
						<>
							<div
								className="menu-item"
								onClick={() => {
									const extra = contextMenu.extra!;
									closeMenu();
									handleExtraClick(extra);
								}}
							>
								Open
							</div>
							{contextMenu.extra.kind === "drive" && contextMenu.extra.removable && (
								<div className="menu-item" onClick={() => ejectExtra(contextMenu.extra!)}>
									Eject
								</div>
							)}
							{contextMenu.extra.kind === "drive" && (
								<>
									<div className="menu-divider" />
									<div
										className="menu-item quit"
										onClick={() => hideDriveFromDock(contextMenu.extra!)}
									>
										Remove from Dock
									</div>
								</>
							)}
							{contextMenu.extra.kind === "custom" && (
								<>
									<div className="menu-divider" />
									<div
										className="menu-item quit"
										onClick={() => removeExtraFromDock(contextMenu.extra!)}
									>
										Remove from Dock
									</div>
								</>
							)}
						</>
					) : contextMenu.taskView ? (
						<>
							<div
								className="menu-item"
								onClick={() => {
									closeMenu();
									openTaskView();
								}}
							>
								Open Task View
							</div>
							<div className="menu-divider" />
							<div className="menu-item" onClick={hideTaskView}>
								Hide Task View
							</div>
						</>
					) : contextMenu.app ? (
						<>
							<div className="menu-item" onClick={() => togglePin(contextMenu.app!)}>
								{contextMenu.app.is_pinned ? "Unpin from Dock" : "Pin to Dock"}
							</div>
							{contextMenu.app.is_pinned && contextMenu.app.path !== "start" && (
								<>
									<div className="menu-divider" />
									<div
										className="menu-item"
										onClick={() => {
											const isHost = isBrowserHost(contextMenu.app!.path);
											const ck = isHost
												? `${contextMenu.app!.path}:${contextMenu.app!.name.toLowerCase()}`
												: contextMenu.app!.path;
											iconPickerTargetRef.current = ck;
											closeMenu();
											setTimeout(() => {
												document.getElementById("icon-file-input")?.click();
											}, 50);
										}}
									>
										Change Icon...
									</div>
									{(() => {
										const isHost = isBrowserHost(contextMenu.app!.path);
										const ck = isHost
											? `${contextMenu.app!.path}:${contextMenu.app!.name.toLowerCase()}`
											: contextMenu.app!.path;
										return customIcons[ck] ? (
											<div
												className="menu-item"
												onClick={() => {
													handleRemoveCustomIcon(contextMenu.app!);
													closeMenu();
												}}
											>
												Reset Icon
											</div>
										) : null;
									})()}
								</>
							)}
							<div className="menu-divider" />
							<div
								className="menu-item"
								onClick={() => {
									setShowAddPopup(true);
									closeMenu();
								}}
							>
								Add App to Dock...
							</div>
							<div
								className="menu-item has-submenu"
								onMouseEnter={() => setActiveSubmenu("bloom")}
								onMouseLeave={() => setActiveSubmenu(null)}
							>
								Bloom Options
								<span className="submenu-arrow">▶</span>
								<div className="submenu">
									<div
										className="menu-item"
										onClick={() => {
											invoke("open_settings_window");
											closeMenu();
										}}
									>
										Open Settings
									</div>
									<div className="menu-item" onClick={() => invoke("restart_bloom")}>
										Restart Bloom
									</div>
									<div
										className="menu-item"
										onClick={() => {
											handleClearIconCache();
											closeMenu();
										}}
									>
										Clear Icon Cache
									</div>
									<div className="menu-divider" />
									<div className="menu-item quit" onClick={() => invoke("quit_bloom")}>
										Quit Bloom
									</div>
								</div>
							</div>
							{(() => {
								// App actions sit together just above Close, like the taskbar's
								// jump list: the app's tray menus, then a new instance.
								const app = contextMenu.app!;
								const canOpenNew = app.is_running && app.path !== "start";
								if (!app.tray_ids?.length && !canOpenNew) return null;
								return (
									<>
										<div className="menu-divider" />
										{app.tray_ids?.map((id, index, ids) => (
											<div key={id} className="menu-item" onClick={() => void openTrayMenu(id)}>
												{ids.length > 1 ? `Tray menu ${index + 1}` : "App tray menu"}
											</div>
										))}
										{canOpenNew && (
											<div
												className="menu-item"
												onClick={() => {
													handleNewInstance(app);
													closeMenu();
												}}
											>
												Open New Instance
											</div>
										)}
									</>
								);
							})()}
							{contextMenu.app.is_running && !contextMenu.app.is_background && (
								<>
									{contextMenu.app.path === "start" && !contextMenu.app.tray_ids?.length && (
										<div className="menu-divider" />
									)}
									<div
										className="menu-item quit"
										onClick={async () => {
											// Close every window of the item, like the taskbar's
											// "Close all windows", not just the first one.
											const app = contextMenu.app;
											const hwnds =
												app?.all_hwnds?.map(([hwnd]) => hwnd) ?? (app?.hwnd ? [app.hwnd] : []);
											await Promise.all(hwnds.map((hwnd) => invoke("close_window", { hwnd })));
											closeMenu();
										}}
									>
										Close{" "}
										{contextMenu.app.all_hwnds && contextMenu.app.all_hwnds.length > 1
											? "all windows"
											: "window"}
									</div>
								</>
							)}
						</>
					) : (
						<>
							<div
								className="menu-item"
								onClick={() => {
									setShowAddPopup(true);
									closeMenu();
								}}
							>
								Add App to Dock...
							</div>
							<div
								className="menu-item has-submenu"
								onMouseEnter={() => setActiveSubmenu("bloom")}
								onMouseLeave={() => setActiveSubmenu(null)}
							>
								Bloom Options
								<span className="submenu-arrow">▶</span>
								<div className="submenu">
									<div
										className="menu-item"
										onClick={() => {
											invoke("open_settings_window");
											closeMenu();
										}}
									>
										Open Settings
									</div>
									<div className="menu-item" onClick={() => invoke("restart_bloom")}>
										Restart Bloom
									</div>
									<div
										className="menu-item"
										onClick={() => {
											handleClearIconCache();
											closeMenu();
										}}
									>
										Clear Icon Cache
									</div>
									<div className="menu-divider" />
									<div className="menu-item quit" onClick={() => invoke("quit_bloom")}>
										Quit Bloom
									</div>
								</div>
							</div>
						</>
					)}
				</div>
			)}

			<input
				id="icon-file-input"
				type="file"
				accept=".png,.ico,.jpg,.jpeg,.svg,.bmp"
				style={{ display: "none" }}
				onChange={handleIconFileSelect}
			/>

			<AnimatePresence>
				{showAddPopup && (
					<AddAppPopup
						containerRef={popupRef}
						onClose={closePopup}
						onAdd={(app: AppInfo) => {
							togglePin(app);
							closePopup();
						}}
						scale={scale}
						runningApps={activeApps}
						pinned={pinnedApps}
						bottom={popupBottom}
					/>
				)}
			</AnimatePresence>

			<AnimatePresence>
				{toast && (
					<motion.div
						className="dock-toast"
						initial={{ opacity: 0, y: 10 }}
						animate={{ opacity: 1, y: 0 }}
						exit={{ opacity: 0, y: 10 }}
						transition={{ duration: 0.2 }}
						style={{ zoom: scale }}
					>
						{toast}
					</motion.div>
				)}
			</AnimatePresence>
		</div>
	);
});

function AddAppPopup({
	onClose,
	onAdd,
	containerRef,
	scale,
	runningApps,
	pinned,
	bottom
}: {
	onClose: () => void;
	onAdd: (app: AppInfo) => void;
	containerRef: React.RefObject<HTMLDivElement | null>;
	scale: number;
	runningApps: AppInfo[];
	pinned: AppInfo[];
	bottom: number;
}) {
	const [apps, setApps] = useState<AppInfo[]>([]);
	const [search, setSearch] = useState("");
	const [debouncedSearch, setDebouncedSearch] = useState("");
	const [loading, setLoading] = useState(true);
	const [listIcons, setListIcons] = useState<Record<string, string>>({});
	const [selectedIndex, setSelectedIndex] = useState(0);
	const inputRef = useRef<HTMLInputElement>(null);
	const listRef = useRef<HTMLDivElement>(null);
	const mountedRef = useRef(false);
	const actionTakenRef = useRef(false);
	const chooseApp = (app: AppInfo) => {
		if (actionTakenRef.current) return;
		actionTakenRef.current = true;
		if (pinned.some((p) => isSameApp(p, app))) onClose();
		else onAdd(app);
	};

	useEffect(() => {
		const timer = setTimeout(() => setDebouncedSearch(search), 150);
		return () => clearTimeout(timer);
	}, [search]);

	useEffect(() => {
		inputRef.current?.focus();
	}, []);

	// Reset selection when search changes
	useEffect(() => {
		setSelectedIndex(0);
	}, [debouncedSearch]);

	// Running, unpinned apps — already in memory, so the default view is
	// instant and relevant instead of the first 20 alphabetical installs.
	// Pinned matching is fuzzy: a pinned .lnk and its running .exe are the
	// same app and must not show up as pinnable again.
	const runningSuggestions = useMemo(
		() => runningApps.filter((a) => a.path !== "start" && !pinned.some((p) => isSameApp(p, a))),
		[runningApps, pinned]
	);

	const sections = useMemo(() => {
		const s = debouncedSearch.trim().toLowerCase();
		// No query: running apps first, then the full installed list.
		// Already-pinned entries are excluded; backend filters helper junk
		// (uninstallers, help/readme entries) out of the scan itself.
		if (!s) {
			const runningIds = new Set(runningSuggestions.map((a) => itemKey(a)));
			const rest = apps
				.filter(
					(a) =>
						a.path !== "start" &&
						!pinned.some((p) => isSameApp(p, a)) &&
						!runningIds.has(itemKey(a))
				)
				.slice(0, 60);
			const out: { title: string | null; items: AppInfo[] }[] = [];
			if (runningSuggestions.length > 0) out.push({ title: "Running", items: runningSuggestions });
			if (rest.length > 0) out.push({ title: "All apps", items: rest });
			return out;
		}
		const starts: AppInfo[] = [];
		const contains: AppInfo[] = [];
		for (const a of apps) {
			// Search covers everything, including pinned — unlike the browse
			// view, which skips what's already on the dock.
			if (a.path === "start") continue;
			const n = a.name.toLowerCase();
			if (n.startsWith(s)) starts.push(a);
			else if (n.includes(s)) contains.push(a);
		}
		const byName = (x: AppInfo, y: AppInfo) => x.name.localeCompare(y.name);
		starts.sort(byName);
		contains.sort(byName);
		return [{ title: null, items: [...starts, ...contains].slice(0, 50) }];
	}, [apps, debouncedSearch, pinned, runningSuggestions]);

	// Flat selectable list; section headers are not selectable.
	const flat = useMemo(() => sections.flatMap((s) => s.items), [sections]);
	const flatIndex = useMemo(() => new Map(flat.map((a, i) => [a, i])), [flat]);

	// Keep selection in range as results narrow.
	useEffect(() => {
		setSelectedIndex((i) => Math.min(i, Math.max(0, flat.length - 1)));
	}, [flat.length]);

	// Scroll selected item into view on keyboard nav only — never on mount,
	// where it yanks the freshly-opened list and reads as jitter.
	useEffect(() => {
		if (!mountedRef.current) {
			mountedRef.current = true;
			return;
		}
		if (!listRef.current) return;
		const row = listRef.current.querySelector(
			`[data-idx="${selectedIndex}"]`
		) as HTMLElement | null;
		if (row) row.scrollIntoView({ block: "nearest" });
	}, [selectedIndex]);

	useEffect(() => {
		const load = async () => {
			try {
				const res = await invoke<AppInfo[]>("get_installed_apps");
				setApps(res.sort((a, b) => a.name.localeCompare(b.name)));
			} finally {
				setLoading(false);
			}
		};
		load();
	}, []);

	useEffect(() => {
		const handleKeyDown = (e: KeyboardEvent) => {
			if (isComposing(e)) return;
			if (isActionKey(e, "Escape")) {
				e.preventDefault();
				onClose();
				return;
			}
			if (e.key === "ArrowDown") {
				e.preventDefault();
				setSelectedIndex((i) => Math.min(i + 1, flat.length - 1));
			} else if (e.key === "ArrowUp") {
				e.preventDefault();
				setSelectedIndex((i) => Math.max(i - 1, 0));
			} else if (isActionKey(e, "Enter")) {
				e.preventDefault();
				const target = flat[selectedIndex];
				if (!target) return;
				chooseApp(target);
			}
		};
		const handleMouseDown = (e: MouseEvent) => {
			const popup = containerRef.current;
			if (popup && !popup.contains(e.target as Node)) {
				onClose();
			}
		};
		const handleBlur = () => onClose();
		window.addEventListener("keydown", handleKeyDown);
		window.addEventListener("blur", handleBlur);
		document.addEventListener("mousedown", handleMouseDown, true);
		return () => {
			window.removeEventListener("keydown", handleKeyDown);
			window.removeEventListener("blur", handleBlur);
			document.removeEventListener("mousedown", handleMouseDown, true);
		};
	}, [onClose, containerRef, flat, selectedIndex, onAdd, pinned]);

	// Fetch visible icons in parallel and commit as one batch. The old
	// sequential 20ms-per-icon loop popped icons in one by one, which read as
	// the list shifting after open. Row and icon boxes are fixed-size and
	// images fade in via onLoad, so late icons never move layout.
	useEffect(() => {
		let active = true;
		const targets = flat.slice(0, 25).filter((a) => !listIcons[a.path]);
		if (targets.length === 0) return;
		Promise.all(
			targets.map(async (app) => {
				try {
					const icon = await invoke<string | null>("get_app_icon", { path: app.path });
					return [app.path, icon] as const;
				} catch (err) {
					console.error(err);
					return [app.path, null] as const;
				}
			})
		).then((pairs) => {
			if (!active) return;
			const batch: Record<string, string> = {};
			for (const [path, icon] of pairs) if (icon) batch[path] = icon;
			if (Object.keys(batch).length > 0) setListIcons((prev) => ({ ...prev, ...batch }));
		});
		return () => {
			active = false;
		};
	}, [flat, listIcons]);

	return (
		<div className="add-popup-anchor" style={{ zoom: scale, bottom }}>
			<motion.div
				ref={containerRef}
				className="add-app-popup"
				style={{ transformOrigin: "bottom center" }}
				initial={{ opacity: 0, scaleY: 0 }}
				animate={{ opacity: 1, scaleY: 1 }}
				exit={{ opacity: 0, scaleY: 0, transition: { duration: 0.16, ease: "easeIn" } }}
				transition={{
					opacity: { duration: 0.15 },
					scaleY: { type: "spring", stiffness: 300, damping: 28, mass: 0.9 }
				}}
				onClick={(e) => e.stopPropagation()}
			>
				<div className="popup-search-row">
					<svg
						className="popup-search-icon"
						width="14"
						height="14"
						viewBox="0 0 24 24"
						fill="none"
						stroke="currentColor"
						strokeWidth="2"
						strokeLinecap="round"
						strokeLinejoin="round"
					>
						<circle cx="11" cy="11" r="8" />
						<line x1="21" y1="21" x2="16.65" y2="16.65" />
					</svg>
					<input
						ref={inputRef}
						type="text"
						className="popup-search-input"
						placeholder="Search apps..."
						aria-label="Search apps to pin"
						value={search}
						onChange={(e) => setSearch(e.target.value)}
					/>
				</div>
				<div className="popup-apps-scroll" ref={listRef}>
					{loading ? (
						<div aria-hidden>
							{Array.from({ length: 8 }, (_, i) => (
								<div className="popup-app-row popup-skeleton-row" key={i}>
									<div className="popup-app-icon popup-skeleton-box" />
									<div className="popup-skeleton-line" />
								</div>
							))}
						</div>
					) : flat.length > 0 ? (
						sections.map((sec) => (
							<div key={sec.title ?? "all"}>
								{sec.title && <div className="popup-section-label">{sec.title}</div>}
								{sec.items.map((app) => {
									const gi = flatIndex.get(app) ?? 0;
									const icon = listIcons[app.path];
									const alreadyPinned = pinned.some((p) => isSameApp(p, app));
									return (
										<div
											key={`${app.path}::${app.name}`}
											data-idx={gi}
											className={`popup-app-row${gi === selectedIndex ? " selected" : ""}${alreadyPinned ? " is-pinned" : ""}`}
											onClick={() => chooseApp(app)}
											onMouseEnter={() => setSelectedIndex(gi)}
										>
											<div className="popup-app-icon">
												{icon ? (
													<img
														key={icon}
														src={icon}
														alt=""
														draggable={false}
														style={{ opacity: 0 }}
														onLoad={(e) => {
															e.currentTarget.style.opacity = "1";
														}}
													/>
												) : (
													<span className="popup-app-initial">{app.name[0]}</span>
												)}
											</div>
											<span className="popup-app-name">{app.name}</span>
											<span className="popup-app-pin">{alreadyPinned ? "✓" : "+"}</span>
										</div>
									);
								})}
							</div>
						))
					) : (
						<div className="popup-empty">
							{debouncedSearch.trim()
								? "No results"
								: "Running apps show up here — search to pin anything else"}
						</div>
					)}
				</div>
			</motion.div>
		</div>
	);
}

export default Dock;
