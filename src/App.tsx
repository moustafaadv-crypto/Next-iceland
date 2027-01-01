import { motion, AnimatePresence } from "framer-motion";
import { useEffect, useLayoutEffect, useState, useCallback, useMemo, useRef, memo } from "react";
import { listen } from "@tauri-apps/api/event";
import { invoke } from "@tauri-apps/api/core";
import { getCurrentWebviewWindow } from "@tauri-apps/api/webviewWindow";
import { getVersion } from "@tauri-apps/api/app";
import type { UpdateCheckResult } from "./updater";
import {
	batteryIsCritical,
	batteryIsLow,
	batteryTooltip,
	formatDuration,
	type BatteryDetails
} from "./batteryTooltip";
import { observeBattery, type BrowserBattery } from "./batteryState";
import { createRegionSender, measureElements, notchPillBox, type RegionRect } from "./windowRegion";
import { activationReport, changedActivation, type ActivationReport } from "./activationGeometry";
import "./App.css";
import "./NotchParts.css";
import { initTheme } from "./theme";
import { useWeather } from "./hooks/useWeather";
import { settingHandler, settingState, useSettingsSync } from "./hooks/useSettingsSync";
import { useTrailingThrottle } from "./hooks/useTrailingThrottle";
import { useAnnouncement } from "./hooks/useAnnouncement";
import { reloadIfMirrorWasStale } from "./hooks/settingsMirror";
import { allRadii, GLOBAL_RADIUS_KEY, loadLocalRadii } from "./radiusSettings";
import { readNotchWidth } from "./notchWidths";
import { openUrl } from "@tauri-apps/plugin-opener";
import { writeText } from "@tauri-apps/plugin-clipboard-manager";
import { BAR_KEY, OLD_BAR_KEYS, isShown, readBarItems, type BarItem } from "./notchItems";
import { UNITS_KEY } from "./units";
import { useUnits } from "./hooks/useUnits";
import {
	EDGE_ASKED_KEY,
	EDGE_DELAY_KEYS,
	EDGE_DELAYS,
	EDGE_EVENT,
	REVEAL_EVENT,
	REVEAL_MS,
	TRY_EVENT,
	type Surface,
	type Trial
} from "./surfaceEvents";
import { EdgeSurface } from "./components/EdgeSurface";
import { NotchClipboardAction } from "./components/NotchClipboardAction";
import { ShelfCapsule, ShelfPanel, shelfHeight } from "./components/ShelfPanel";
import { useShelf } from "./hooks/useShelf";
import { allEntries, type Incoming } from "./shelf";
import { WifiPanel } from "./components/WifiPanel";
import { BluetoothPanel } from "./components/BluetoothPanel";
import { DeviceArt, DeviceArtDefs } from "./devices/DeviceArt";
import { deviceArtFor } from "./devices/deviceArtFor";
import { deviceLookFor } from "./devices/deviceLooks";
import type { BudLevel, BudsBattery } from "./devices/connectedDevices";
import { ConnectedDevicesPanel } from "./components/ConnectedDevicesPanel";
import {
	ClockItem,
	LanguageItem,
	MusicItem,
	NoticeLine,
	NotchBar,
	TimeItem
} from "./components/NotchBar";
import { MenuTime, NotchMenu, type NotchMenuContent } from "./components/NotchMenu";
import { MusicPlayer } from "./components/MusicPlayer";
import { TimerDone, TimerPanel } from "./components/TimerPanel";
import { useLeadNotch } from "./hooks/useLeadNotch";
import { useNotchTimer } from "./hooks/useNotchTimer";
import { playChime } from "./timerChime";
import { MINUTE, lapsAsText } from "./timer";
import { NO_MEDIA, jumpedTo, livePosition, sameMedia, type MediaInfo } from "./media";
import { createStepper } from "./dynamicStep";
import {
	NOTICE_MS,
	SHORT_NOTICE_MS,
	MENU_WIDTH,
	barWidth,
	menuHeight,
	noticeWidth,
	restingBarWidth,
	type BarMenu,
	type Notice
} from "./notchBar";
import { NotchHome } from "./components/NotchHome";
import { NotchNav } from "./components/NotchNav";
import {
	HOME_HEIGHT,
	HOME_WIDTH,
	BAR_HEIGHT,
	NOTCH_NAV_HEIGHT,
	NOTCH_PAGES,
	asNotchPage,
	fittingScale,
	nextPage,
	type NotchPage
} from "./notchPages";
import { Calendar } from "./components/Calendar";
import { calendarRows } from "./calendarMonth";
import { useConnectedDevices } from "./hooks/useConnectedDevices";
import { isWiredAudio, usbArtFor, usbDisplayName, type UsbIdentity } from "./devices/usbArtFor";
import type { DeviceArtKey } from "./devices/art";
import {
	Bluetooth,
	Flag,
	Languages,
	Leaf,
	Megaphone,
	Pause,
	Play,
	Plus,
	Search,
	Timer,
	X,
	ChevronRight,
	Music,
	Zap,
	VolumeX,
	Volume,
	Volume1,
	Volume2,
	SunDim,
	SunMedium,
	Sun
} from "lucide-react";

/**
 * The notch has two kinds of content:
 * - Pages: Home, the tool panels and the shelf, with their icons below. The
 *   clock opens Home. A click beside it opens the last-used panel by default,
 *   or a selected fixed panel when panel memory is turned off.
 * - Live activities (music, a timer or stopwatch, a filled shelf) show a compact
 *   form left of the clock or in a bubble beside the pill, and opening one shows
 *   its own view, which is never remembered as the last panel. Dragging files onto the notch also
 *   opens the shelf. Wheel/swipe switches between pages, including when a live
 *   activity occupies the pill.
 */
type NotchPanel = "calendar" | "command-center" | "devices";
type NotchCard = NotchPanel | "music";
const NOTCH_CARDS: NotchCard[] = ["calendar", "command-center", "devices", "music"];
const cardScaleKey = (card: NotchCard) => `bloom-notch-card-${card}-scale`;
const readCardScale = (value: unknown) => Math.max(0.8, Math.min(1.3, Number(value) || 1));
const NOTCH_PANELS: readonly NotchPanel[] = ["calendar", "command-center", "devices"];
const asNotchPanel = (value: unknown): NotchPanel | null =>
	NOTCH_PANELS.includes(value as NotchPanel) ? (value as NotchPanel) : null;

// The Connected devices panel grows with its list between these heights;
// the maximum is the size the panel had before it grew to fit.
const COMMAND_CENTER_WIDTH = 375;
const DEVICES_MIN_HEIGHT = 150;
const DEVICES_MAX_HEIGHT = 300;
// What "Dim screen to save power" in the battery menu sets, in percent.
const DIMMED = 40;

// Simple SVG icons
function WifiIcon({ enabled, connected }: { enabled: boolean; connected: boolean }) {
	return (
		<svg
			width="18"
			height="18"
			viewBox="0 0 24 24"
			fill="none"
			stroke="currentColor"
			strokeWidth="2.5"
			strokeLinecap="round"
			strokeLinejoin="round"
			opacity={!enabled ? 0.4 : connected ? 1 : 0.7}
		>
			<path d="M5 12.55a11 11 0 0 1 14.08 0" />
			<path d="M1.42 9a16 16 0 0 1 21.16 0" />
			<path d="M8.53 16.11a6 6 0 0 1 6.95 0" />
			<line x1="12" y1="20" x2="12.01" y2="20" />
		</svg>
	);
}

function TrayIcon() {
	return (
		<svg
			width="14"
			height="14"
			viewBox="0 0 24 24"
			fill="none"
			stroke="currentColor"
			strokeWidth="2.5"
			strokeLinecap="round"
			strokeLinejoin="round"
		>
			<rect x="3" y="3" width="6" height="6" rx="1" />
			<rect x="15" y="3" width="6" height="6" rx="1" />
			<rect x="15" y="15" width="6" height="6" rx="1" />
			<rect x="3" y="15" width="6" height="6" rx="1" />
		</svg>
	);
}

function BatteryIcon({
	charging,
	level,
	threshold = 20
}: {
	charging: boolean;
	level: number | null;
	threshold?: number;
}) {
	if (level === null) return null;
	const percentage = Math.min(Math.max(level, 0), 100);

	return (
		<div
			style={{
				display: "flex",
				alignItems: "center",
				position: "relative",
				height: "14px",
				justifyContent: "center"
			}}
		>
			<svg width="20" height="10" viewBox="0 0 20 10" fill="none">
				{/* Battery Shell - Centered at 9px within 20px width, ignoring the tip's offset */}
				<rect
					x="2"
					y="0.75"
					width="14"
					height="8.5"
					rx="2.4"
					stroke="currentColor"
					strokeOpacity={0.35}
					strokeWidth="1.1"
				/>
				{/* Battery Tip */}
				<path
					d="M17.5 3.5V6.5"
					stroke="currentColor"
					strokeOpacity={0.35}
					strokeWidth="1.2"
					strokeLinecap="round"
				/>
				{/* Fill */}
				<rect
					x="3.8"
					y="2.5"
					width={Math.max(0.5, (percentage / 100) * 10.4)}
					height="5"
					rx="1"
					fill={charging ? "#32D74B" : percentage <= threshold ? "#FF453A" : "white"}
				/>
			</svg>
			{/* Charging Bolt - Centered on the battery body */}
			{charging && (
				<div
					style={{
						position: "absolute",
						top: "50%",
						left: "9px",
						transform: "translate(-50%, -50%)",
						color: "white",
						filter: "drop-shadow(0px 0px 1.5px rgba(0,0,0,0.8))"
					}}
				>
					<svg width="7" height="10" viewBox="0 0 8 12" fill="currentColor">
						<path d="M4.5 0L0 7H3.5L2.5 12L8 5H4.5L5.5 0H4.5Z" />
					</svg>
				</div>
			)}
		</div>
	);
}

const Visualizer = memo(function Visualizer({
	isPlaying,
	bars = 5,
	height = 20
}: {
	isPlaying: boolean;
	bars?: number;
	height?: number;
}) {
	const [audioData, setAudioData] = useState<number[]>(new Array(bars).fill(0.18));

	useEffect(() => {
		if (!isPlaying) {
			setAudioData(new Array(bars).fill(0.18));
			return;
		}

		const unlisten = listen<{ frequencies: number[] }>("audio-visualization", (event) => {
			// If we receive fewer frequencies than bars, repeat or interpolate
			// If more, slice
			let data = event.payload.frequencies;
			if (data.length > bars) data = data.slice(0, bars);
			while (data.length < bars) data.push(0.18);
			setAudioData(data);
		});

		return () => {
			unlisten.then((fn) => fn());
		};
	}, [isPlaying, bars]);

	return (
		<div
			className="visualizer-horizontal"
			style={{ height: `${height}px`, width: `${bars * 6}px` }}
		>
			{audioData.map((value, i) => (
				<motion.div
					key={i}
					className="bar-horizontal"
					animate={{
						scaleY: isPlaying ? Math.max(0.2, value) : 0.1,
						opacity: isPlaying ? 0.95 : 0.5
					}}
					transition={{
						type: "spring",
						stiffness: 600,
						damping: 30,
						mass: 0.5
					}}
				/>
			))}
		</div>
	);
});

interface WifiStatus {
	enabled: boolean;
	connected: boolean;
	ssid: string | null;
}

type BloomMode =
	| "home"
	| "music"
	| "timer"
	| "calendar"
	| "command-center"
	| "announcement"
	| "status"
	| "shelf"
	| "wifi"
	| "bluetooth"
	| "devices"
	| "device"
	| "menu";

// A device that just connected or disconnected, shown briefly in the pill.
interface DeviceAlert {
	// The device's id, so a later battery report can find its alert.
	id: string;
	art: DeviceArtKey;
	name: string;
	connected: boolean;
	battery: number | null;
	// Each bud's and the case's battery, for earbuds that report them.
	buds?: BudsBattery | null;
	// A USB device, which has no list to open when the alert is clicked.
	usb?: boolean;
	// Changes on every alert, so the drawing replays its animation.
	runId: number;
}

// As sent by the backend's `bluetooth-connection` event.
interface BluetoothConnection {
	id: string;
	name: string;
	kind: string;
	form: string | null;
	connected: boolean;
	battery: number | null;
}

/** A USB device plugged in or removed, from the backend's `usb-connection`. */
interface UsbConnection extends UsbIdentity {
	/** The device's container id. */
	id: string;
	connected: boolean;
}

// What a device alert says: wired and USB devices are plugged in, cards
// inserted, everything else connected.
const PLUGGED_ART = new Set<DeviceArtKey>([
	"headphones-wired",
	"earbuds-usbc",
	"earbuds-jack",
	"flash-drive",
	"ssd",
	"hub",
	"webcam",
	"microphone"
]);
function deviceAlertStatus(art: DeviceArtKey, connected: boolean, wired = false): string {
	if (art === "sd-card") return connected ? "Inserted" : "Removed";
	// A wired device is plugged in whatever it was picked to look like.
	if (wired || PLUGGED_ART.has(art)) return connected ? "Plugged in" : "Unplugged";
	return connected ? "Connected" : "Disconnected";
}

// How long a device alert stays in the pill.
const DEVICE_ALERT_MS = { connected: 3000, disconnected: 2600 };
// How many alerts for other devices can wait behind the one showing.
const DEVICE_ALERT_QUEUE = 3;

/** A small ring showing a device's battery, with the level in the middle. */
function DeviceBatteryRing({ level, charging = false }: { level: number; charging?: boolean }) {
	const r = 10.5;
	const circumference = 2 * Math.PI * r;
	const low = level <= 20 && !charging;
	return (
		<div
			className={`device-alert-battery${low ? " low" : ""}${charging ? " charging" : ""}`}
			title={`${level}%${charging ? ", charging" : ""}`}
		>
			<svg viewBox="0 0 28 28" width="28" height="28">
				<circle cx="14" cy="14" r={r} className="track" />
				<circle
					cx="14"
					cy="14"
					r={r}
					className="level"
					strokeDasharray={`${(circumference * level) / 100} ${circumference}`}
					transform="rotate(-90 14 14)"
				/>
			</svg>
			<span>{level}</span>
		</div>
	);
}

// Each bud's and the case's battery, for earbuds that report them: a ring
// per part with its label underneath. Parts with no reading are left out.
function DeviceBudsBattery({ buds }: { buds: BudsBattery }) {
	const parts: [string, BudLevel][] = [];
	if (buds.left) parts.push(["L", buds.left]);
	if (buds.right) parts.push(["R", buds.right]);
	if (buds.case) parts.push(["Case", buds.case]);
	return (
		<div className="device-alert-buds">
			{parts.map(([label, part]) => (
				<div key={label} className="device-alert-bud">
					<DeviceBatteryRing level={part.level} charging={part.charging} />
					<span className="device-alert-bud-label">
						{label}
						{part.charging && <Zap className="device-alert-bud-charging" />}
					</span>
				</div>
			))}
		</div>
	);
}

function App() {
	useEffect(() => {
		return initTheme();
	}, []);

	const [time, setTime] = useState("");
	const [isHovered, setIsHovered] = useState(false);
	// Expanded into a panel by a click. Hover alone only peeks.
	const [isOpen, setIsOpen] = useState(false);
	const isOpenRef = useRef(false);
	isOpenRef.current = isOpen;
	const [isReady, setIsReady] = useState(false);
	const [scale, setScale] = useState(() =>
		parseFloat(localStorage.getItem("bloom-scale") || "1.0")
	);
	const [notchCardScales, setNotchCardScales] = useState<Record<NotchCard, number>>(() => ({
		calendar: readCardScale(localStorage.getItem(cardScaleKey("calendar"))),
		"command-center": readCardScale(localStorage.getItem(cardScaleKey("command-center"))),
		devices: readCardScale(localStorage.getItem(cardScaleKey("devices"))),
		music: readCardScale(localStorage.getItem(cardScaleKey("music")))
	}));
	const [radii, setRadii] = useState(loadLocalRadii);
	const units = useUnits();
	// Sounds play in one Notch only, however many displays show one.
	const lead = useLeadNotch();
	const leadRef = useRef(lead);
	leadRef.current = lead;

	const [batteryLevel, setBatteryLevel] = useState<number | null>(null);
	const [isCharging, setIsCharging] = useState(false);
	const [batteryPresent, setBatteryPresent] = useState<boolean | null>(null);
	const batteryMeasured = batteryPresent === true && batteryLevel !== null;
	const batteryRefreshRef = useRef<(() => Promise<void>) | null>(null);
	const [barItems, setBarItems] = useState(() => readBarItems((key) => localStorage.getItem(key)));
	const barShows = (item: keyof typeof barItems) => isShown(barItems[item], isHovered);
	const showKeyboard = barShows("keyboard");
	const [keyboardLayouts, setKeyboardLayouts] = useState<
		Array<{ id: string; label: string; active: boolean }>
	>([]);
	const [keyboardMenuOpen, setKeyboardMenuOpen] = useState(false);
	useEffect(() => {
		if (!isOpen) setKeyboardMenuOpen(false);
	}, [isOpen]);
	useEffect(() => {
		if (!showKeyboard) return;
		const refresh = () =>
			void invoke<Array<{ id: string; label: string; active: boolean }>>("keyboard_layouts")
				.then(setKeyboardLayouts)
				.catch(() => {});
		refresh();
		const timer = window.setInterval(refresh, 750);
		return () => window.clearInterval(timer);
	}, [showKeyboard]);
	// Fetched when the pointer reaches the battery widget, for its tooltip.
	const [batteryDetails, setBatteryDetails] = useState<BatteryDetails | null>(null);
	// The status widget whose tooltip is open, the side of the pill it hangs
	// from, and the distance from the widget to just past that edge.
	const [statusTooltip, setStatusTooltip] = useState<{
		id: string;
		side: "below" | "left" | "right";
		offset: number;
	} | null>(null);
	const statusTooltipTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
	// Width the closed bar needs so neither side runs into the clock, for the
	// contents named by `key`.
	const [barFit, setBarFit] = useState({ key: "", width: 0 });
	// One line of news in the closed notch; a newer one takes its place.
	const [notice, setNotice] = useState<Notice | null>(null);
	const noticeTimerRef = useRef<number | null>(null);
	const dismissNotice = useCallback((id?: string) => {
		setNotice((current) => (id && current?.id !== id ? current : null));
	}, []);
	const showNotice = useCallback((next: Notice, duration = NOTICE_MS) => {
		setNotice(next);
		if (noticeTimerRef.current !== null) window.clearTimeout(noticeTimerRef.current);
		noticeTimerRef.current = window.setTimeout(() => setNotice(null), duration);
	}, []);
	useEffect(
		() => () => {
			if (noticeTimerRef.current !== null) window.clearTimeout(noticeTimerRef.current);
		},
		[]
	);
	const [lowBatteryThreshold, setLowBatteryThreshold] = useState(() =>
		parseInt(localStorage.getItem("bloom-low-battery-threshold") || "20")
	);
	const [batteryAlert, setBatteryAlert] = useState(
		() => localStorage.getItem("bloom-battery-alert") || "time"
	);
	const prevChargingRef = useRef<boolean | null>(null);
	const fullShownRef = useRef(false);
	const lowBatteryPulseShownRef = useRef<boolean>(false);

	const [eventPeek, setEventPeek] = useState(false);
	const eventPeekTimeoutRef = useRef<any>(null);
	const triggerEventPeek = useCallback((duration = 3000) => {
		setEventPeek(true);
		if (eventPeekTimeoutRef.current) clearTimeout(eventPeekTimeoutRef.current);
		eventPeekTimeoutRef.current = setTimeout(() => setEventPeek(false), duration);
	}, []);

	const [notchMode, setNotchMode] = useState(() => {
		const raw = localStorage.getItem("bloom-notch-mode") || "fixed";
		if (raw === "auto-hide") return "smart";
		return raw;
	});
	// News worth showing a Notch that may be hidden. Over full screen it stays
	// hidden: isHidden does not look at the peek there.
	const peekForNews = useCallback(
		(duration: number) => {
			if (notchMode !== "fixed") triggerEventPeek(duration);
		},
		[notchMode, triggerEventPeek]
	);

	useEffect(() => {
		if (!batteryMeasured) {
			prevChargingRef.current = null;
			return;
		}
		if (isReady && prevChargingRef.current !== null && prevChargingRef.current !== isCharging) {
			peekForNews(4000);
			const full = isCharging && batteryDetails?.seconds_to_full;
			showNotice(
				{
					id: "power",
					tone: isCharging ? "good" : "plain",
					icon: isCharging ? "bolt" : "battery",
					text: isCharging
						? `Charging, ${full ? `full in ${formatDuration(full)}` : `${batteryLevel}%`}`
						: `On battery, ${batteryLevel}%`
				},
				3000
			);
		}
		prevChargingRef.current = isCharging;
		// The level and the estimate only word the message; they do not repeat it.
		// eslint-disable-next-line react-hooks/exhaustive-deps
	}, [batteryMeasured, isCharging, isReady, peekForNews]);

	// Fully charged, once per charge.
	useEffect(() => {
		if (!isReady || !batteryMeasured || batteryLevel === null) return;
		const full = batteryLevel >= 100 && (isCharging || !!batteryDetails?.plugged_in);
		if (!full) {
			if (batteryLevel < 95) fullShownRef.current = false;
			return;
		}
		if (fullShownRef.current) return;
		fullShownRef.current = true;
		peekForNews(NOTICE_MS);
		showNotice({ id: "full", tone: "good", icon: "check", text: "Fully charged" });
	}, [
		isReady,
		batteryMeasured,
		batteryLevel,
		isCharging,
		batteryDetails?.plugged_in,
		peekForNews,
		showNotice
	]);

	// "At 20%" warns by the level alone, whatever Windows estimates.
	const batterySecondsLeft =
		batteryAlert === "level" ? null : (batteryDetails?.seconds_left ?? null);
	useEffect(() => {
		// Warn once while discharging: by time left, or by level without it
		if (
			isReady &&
			batteryMeasured &&
			batteryLevel !== null &&
			batteryIsLow(batteryLevel, batterySecondsLeft, lowBatteryThreshold) &&
			!isCharging &&
			batteryAlert !== "off" &&
			!lowBatteryPulseShownRef.current
		) {
			showNotice({
				id: "low",
				tone: "danger",
				icon: "battery",
				text: batterySecondsLeft
					? `${formatDuration(batterySecondsLeft)} left`
					: `${batteryLevel}% left`,
				action: {
					label: "Battery saver",
					run: () => {
						dismissNotice("low");
						invoke("open_battery_saver_settings").catch(() => {});
					}
				}
			});
			peekForNews(NOTICE_MS);
			lowBatteryPulseShownRef.current = true;
		}

		// Reset the "shown" state if battery is charged or threshold is lowered
		if (
			batteryMeasured &&
			batteryLevel !== null &&
			(isCharging ||
				(!batteryIsLow(batteryLevel, batterySecondsLeft, lowBatteryThreshold) &&
					// The estimate moves around; do not warn again for a small change.
					(batterySecondsLeft === null || batterySecondsLeft > 40 * 60)))
		) {
			lowBatteryPulseShownRef.current = false;
		}
	}, [
		batteryMeasured,
		batteryLevel,
		batterySecondsLeft,
		isCharging,
		batteryAlert,
		lowBatteryThreshold,
		isReady,
		peekForNews,
		showNotice,
		dismissNotice
	]);
	const batteryLow =
		batteryMeasured &&
		batteryLevel !== null &&
		!isCharging &&
		batteryIsLow(batteryLevel, batterySecondsLeft, lowBatteryThreshold);
	const batteryCritical =
		batteryMeasured &&
		batteryLevel !== null &&
		!isCharging &&
		batteryIsCritical(batteryLevel, batterySecondsLeft);

	// Settings shows a change on the Notch itself, and tries what waits for an event.
	useEffect(() => {
		const reveal = listen<Surface[]>(REVEAL_EVENT, ({ payload }) => {
			if (payload.includes("notch")) triggerEventPeek(REVEAL_MS);
		});
		const trial = listen<Trial>(TRY_EVENT, ({ payload }) => {
			triggerEventPeek(4500);
			if (payload === "timer") {
				if (leadRef.current) playChime();
				showNotice({ id: "try", tone: "good", icon: "check", text: "Time’s up" }, 4000);
			} else showNotice({ id: "try", tone: "danger", icon: "battery", text: "20 min left" }, 4000);
		});
		// Asked once: the Dock kept opening while the pointer only passed by.
		const mistakes = listen(EDGE_EVENT, () => {
			if (localStorage.getItem(EDGE_ASKED_KEY) !== null) return;
			localStorage.setItem(EDGE_ASKED_KEY, "true");
			const save = (key: string, value: string) =>
				invoke("save_setting", { key, value }).catch(console.error);
			void save(EDGE_ASKED_KEY, "true");
			triggerEventPeek(9000);
			showNotice(
				{
					id: "edge",
					tone: "plain",
					icon: "dock",
					text: "Dock opens by mistake?",
					action: {
						label: "Make it wait",
						run: () => {
							dismissNotice("edge");
							for (const key of EDGE_DELAY_KEYS) void save(key, String(EDGE_DELAYS.Long));
						}
					}
				},
				9000
			);
		});
		return () => {
			for (const stop of [reveal, trial, mistakes]) void stop.then((off) => off());
		};
	}, [triggerEventPeek, showNotice, dismissNotice]);

	// The connection dropping, and coming back after it dropped.
	useEffect(() => {
		const lost = () => {
			showNotice({ id: "network", tone: "danger", icon: "wifi-off", text: "No internet" });
			peekForNews(NOTICE_MS);
		};
		const back = () => {
			showNotice(
				{ id: "network", tone: "good", icon: "wifi", text: "Back online" },
				SHORT_NOTICE_MS
			);
			peekForNews(SHORT_NOTICE_MS);
		};
		window.addEventListener("offline", lost);
		window.addEventListener("online", back);
		return () => {
			window.removeEventListener("offline", lost);
			window.removeEventListener("online", back);
		};
	}, [showNotice, peekForNews]);

	// Weather state (managed by useWeather hook)

	// Media state
	const [mediaInfo, setMediaInfo] = useState<MediaInfo>(NO_MEDIA);
	const isPlaying = mediaInfo.is_playing;
	const albumArtUrl = mediaInfo.artwork?.[0] ?? null;
	const [volume, setVolume] = useState(0.5);
	const [isMuted, setIsMuted] = useState(false);
	// Sliders show 0 while muted, matching the overlay HUD.
	const displayVolume = isMuted ? 0 : volume;
	// Null until the first successful fetch so the pill can't flash a wrong
	// default on startup.
	const [wifiStatus, setWifiStatus] = useState<WifiStatus | null>(null);
	const wifiEnabled = wifiStatus?.enabled ?? false;
	const wifiConnected = wifiStatus?.connected ?? false;
	const [bluetoothEnabled, setBluetoothEnabled] = useState(true);
	// Names of connected Bluetooth devices, for the controls tile.
	const [btConnectedNames, setBtConnectedNames] = useState<string[]>([]);
	const [batterySaverEnabled, setBatterySaverEnabled] = useState(false);
	const [currentBrightness, setCurrentBrightness] = useState(50);
	const previousVolume = useRef(0.5);
	const previousBrightness = useRef(50);
	const [calendarMonth, setCalendarMonth] = useState(() => {
		const now = new Date();
		return new Date(now.getFullYear(), now.getMonth(), 1);
	});

	const [windowLabel, setWindowLabel] = useState<string>("");
	const isSecondaryNotch =
		windowLabel === "main-secondary" || windowLabel.startsWith("main-display-");
	const notchDisplayIndex = Number(windowLabel.match(/^main-display-(\d+)$/)?.[1] || 0);
	const isNotchWindow = windowLabel === "main" || isSecondaryNotch;
	useEffect(() => {
		setWindowLabel(getCurrentWebviewWindow().label);
	}, []);

	// Update state
	const [updateAvailable, setUpdateAvailable] = useState(false);
	const [showUpdateIndicator, setShowUpdateIndicator] = useState(
		() => localStorage.getItem("bloom-show-update-indicator") !== "false"
	);

	useEffect(() => {
		if (!isNotchWindow) return;

		let unlisten: (() => void) | undefined;
		let disposed = false;

		listen<UpdateCheckResult>("update-available", (event) => {
			setUpdateAvailable(event.payload.available);
			if (!event.payload.available) {
				dismissNotice("update");
				return;
			}
			showNotice({ id: "update", tone: "good", icon: "update", text: "Update available" }, 6000);
			peekForNews(6000);
		}).then((fn) => {
			if (disposed) fn();
			else unlisten = fn;
		});

		invoke<UpdateCheckResult>("get_update_state")
			.then((state) => {
				// Only restore a badge; clearing is left to check results so a
				// late mount read cannot race an "update-available" event.
				if (state.available) setUpdateAvailable(true);
			})
			.catch((e) => console.error("Failed to read update state:", e));

		return () => {
			disposed = true;
			unlisten?.();
		};
	}, [isNotchWindow, peekForNews, showNotice, dismissNotice]);

	// Remote announcement shown as a persistent notch card until dismissed.
	const {
		announcement,
		dismissed: announcementDismissed,
		dismiss: dismissAnnouncement
	} = useAnnouncement();
	const [deviceAlert, setDeviceAlert] = useState<DeviceAlert | null>(null);
	// Each connected earbud's own levels, as last reported, for Connected devices.
	const [budsById, setBudsById] = useState<Record<string, BudsBattery>>({});
	// The height the Connected devices panel's content needs; the open notch
	// follows it up to DEVICES_MAX_HEIGHT, past which the list scrolls.
	const [devicesContentHeight, setDevicesContentHeight] = useState(DEVICES_MAX_HEIGHT);
	const devicesPanelHeight = Math.min(
		DEVICES_MAX_HEIGHT,
		Math.max(DEVICES_MIN_HEIGHT, devicesContentHeight)
	);
	// True from an alert appearing until its exit animation has finished, so
	// the clock row only comes back once the alert has faded out.
	const [deviceAlertOnScreen, setDeviceAlertOnScreen] = useState(false);
	const deviceAlertRef = useRef<DeviceAlert | null>(null);
	deviceAlertRef.current = deviceAlert;
	const deviceAlertTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
	useEffect(
		() => () => {
			if (deviceAlertTimerRef.current) clearTimeout(deviceAlertTimerRef.current);
		},
		[]
	);
	const announcementShownRef = useRef<string | null>(null);
	const announcementOpen = !!announcement && !announcementDismissed;
	const announcementOpenRef = useRef(false);
	announcementOpenRef.current = announcementOpen;

	const isVisible = true;
	const [fullscreenActive, setFullscreenActive] = useState(false);
	const [fullscreenAutoHide, setFullscreenAutoHide] = useState(
		() => localStorage.getItem("bloom-notch-fullscreen-autohide") !== "false"
	);
	const [notchWidths, setNotchWidths] = useState(() => ({
		resting: readNotchWidth(localStorage.getItem("bloom-notch-width-resting")),
		device: readNotchWidth(localStorage.getItem("bloom-notch-width-device")),
		music: readNotchWidth(localStorage.getItem("bloom-notch-width-music"))
	}));
	const [isImpacted, setIsImpacted] = useState(false);
	const [isExpanded, setIsExpanded] = useState(false);
	const [startupAnimating, setStartupAnimating] = useState(false);

	const [dockMode, setDockMode] = useState(() => {
		const raw = localStorage.getItem("bloom-dock-mode") || "smart";
		if (raw === "auto-hide") return "smart";
		return raw;
	});
	const [dockEnabled, setDockEnabled] = useState(
		() => localStorage.getItem("bloom-dock-enabled") !== "false"
	);
	const [isNotchHovered, setIsNotchHovered] = useState(false);

	const [isEdgeHovered, setIsEdgeHovered] = useState(false);
	const [isOverlapped, setIsOverlapped] = useState(false);
	const [interactionState, setInteractionState] = useState<"active" | "grace" | "none">("none");
	const bloomRef = useRef<HTMLDivElement>(null);
	// Measured to fit the hovered status strip; see barFit.
	const leftWidgetsRef = useRef<HTMLDivElement>(null);
	const rightWidgetsRef = useRef<HTMLDivElement>(null);
	const timeCenterRef = useRef<HTMLDivElement>(null);
	const musicBubbleRef = useRef<HTMLButtonElement>(null);
	const shelfBubbleRef = useRef<HTMLDivElement>(null);
	const reportNotchRect = useRef<() => void>(() => {});
	const naturalActivation = useRef<() => ActivationReport>(() =>
		activationReport(0, false, "startup")
	);
	const activationSignature = useRef("");
	// The pill's target box in window CSS px, and the sender that applies the
	// notch window's region (holding earlier regions while it shrinks).
	const pillTargetRef = useRef<RegionRect | null>(null);
	const sendNotchRegion = useMemo(
		() =>
			createRegionSender(
				(rects) => {
					invoke("set_window_region", { rects }).catch(() => {});
				},
				isSecondaryNotch ? 0 : 700
			),
		[]
	);

	// Recomputes the notch window's region from the pill's target box and the
	// floating parts drawn around it, and sends it if it changed. Reads only
	// refs and the DOM, so it is safe to call from any callback.
	const updateNotchRegion = () => {
		const wanted: RegionRect[] = [];
		if (pillTargetRef.current) wanted.push(pillTargetRef.current);
		// Each floating part, padded to cover what it paints outside its box: a
		// tooltip card's shadow reaches 20px out plus a 6px drop, a bubble's
		// glow less, and the screen corners nothing.
		wanted.push(
			...measureElements([
				[".activity-bubble", 16],
				[".shelf-capsule", 4],
				[".status-tooltip", 28],
				[".screen-corner", 0],
				[".keyboard-layout-menu", 8]
			])
		);
		sendNotchRegion(wanted);
	};
	const [systemSettingsReady, setSystemSettingsReady] = useState(false);
	const [waitForStartupSplash, setWaitForStartupSplash] = useState(false);
	const initialSystemSyncDone = useRef(false);
	const splashDone = useRef(false);
	const systemSyncQueue = useRef<Promise<void>>(Promise.resolve());
	const appliedDock = useRef<{ enabled: boolean; mode: string } | null>(null);
	const appliedNotchMode = useRef<string | null>(null);

	// The timer and stopwatch. A finished timer stays, green, until answered;
	// over a full-screen app only its sound is noticed.
	const timer = useNotchTimer(() => {
		if (leadRef.current && settingsTimerSoundEnabled) playChime();
	});

	const isAnyInteraction = isHovered || isNotchHovered || isEdgeHovered;
	const isHidden = fullscreenActive
		? fullscreenAutoHide && interactionState === "none"
		: !startupAnimating &&
			!deviceAlertOnScreen &&
			!timer.done &&
			((notchMode === "smart" && isOverlapped && interactionState === "none" && !eventPeek) ||
				(notchMode === "peek" && interactionState === "none" && !eventPeek));

	useEffect(() => {
		if (isAnyInteraction) {
			setInteractionState("active");
		} else if (interactionState !== "none") {
			setInteractionState("grace");
			const timer = setTimeout(() => setInteractionState("none"), 800);
			return () => clearTimeout(timer);
		}
	}, [isAnyInteraction]);

	useEffect(() => {
		if (windowLabel === "main") {
			invoke("set_notch_hovered", { hovered: isNotchHovered }).catch(() => {});
		}
	}, [isNotchHovered, windowLabel]);

	// Tell the backend whether the notch is actually on screen so a hidden
	// notch (smart/peek mode) stays click-through instead of swallowing clicks
	// in its footprint.
	useEffect(() => {
		if (windowLabel === "main") {
			invoke("set_notch_visible", { visible: isVisible && !isHidden }).catch(() => {});
		}
	}, [isVisible, isHidden, windowLabel]);

	useEffect(() => {
		const updateRect = () => {
			if (bloomRef.current && isNotchWindow) {
				// Activity bubbles sit beside the pill and must stay clickable too.
				const rects = [bloomRef.current, musicBubbleRef.current, shelfBubbleRef.current]
					.filter((el): el is NonNullable<typeof el> => el !== null)
					.map((el) => el.getBoundingClientRect());
				const left = Math.min(...rects.map((r) => r.left));
				const top = Math.min(...rects.map((r) => r.top));
				const right = Math.max(...rects.map((r) => r.right));
				const bottom = Math.max(...rects.map((r) => r.bottom));
				invoke("update_notch_rect", {
					activation: changedActivation(activationSignature, naturalActivation.current()),
					rect: {
						x: Math.round(left),
						y: Math.round(top),
						width: Math.round(right - left),
						height: Math.round(bottom - top)
					}
				}).catch(() => {});
				// Bubbles finishing their entrance land here too.
				updateNotchRegion();
			}
		};
		reportNotchRect.current = updateRect;

		updateRect();
		window.addEventListener("resize", updateRect);
		const observer = new ResizeObserver(updateRect);
		if (bloomRef.current) observer.observe(bloomRef.current);

		return () => {
			window.removeEventListener("resize", updateRect);
			observer.disconnect();
		};
	}, [isExpanded, isHidden, windowLabel, scale]);

	useEffect(() => {
		if (!windowLabel) return;

		// Only animate notch windows; secondary copies use the same compact layout.
		if (!isNotchWindow) {
			setIsReady(true);
			setIsImpacted(true);
			setIsExpanded(true);
			return;
		}

		const proceedWithStartup = () => {
			const checkVisibility = async () => {
				try {
					const win = getCurrentWebviewWindow();
					const visible = await win.isVisible();
					if (visible) {
						setStartupAnimating(true);
						setIsReady(true);
						// The window is shown here; WebView2 may only create its
						// render child now, so refresh the drop targets.
						invoke("setup_shelf_drop").catch(() => {});
						setTimeout(() => {
							setIsImpacted(true);
							setIsExpanded(true);
						}, 240);
						setTimeout(() => setStartupAnimating(false), 1500);
						return true;
					}
				} catch (e) {}
				return false;
			};

			const interval = setInterval(async () => {
				if (await checkVisibility()) clearInterval(interval);
			}, 100);

			checkVisibility();
			return interval;
		};

		// Mirror Overlay.tsx's splash decision so we only wait when a splash will actually fire.
		// Overlay always emits splash-done, but on a normal relaunch it emits it near-instantly
		// (after one async getVersion() call) — before this listener would be registered.
		// By making the same decision here we avoid a race and avoid any unnecessary delay.
		const firstRun = localStorage.getItem("bloom-first-run") === null;
		const storedVersion = localStorage.getItem("bloom-app-version");

		const waitForSplash = () => {
			// Splash is definitely coming — register listener now (2800ms animation gives us plenty of time)
			let started = false;
			let interval: any;
			const unlistenSplash = listen("splash-done", () => {
				if (started) return;
				started = true;
				interval = proceedWithStartup();
				unlistenSplash.then((fn) => fn());
			});
			const safetyTimer = setTimeout(() => {
				if (started) return;
				started = true;
				interval = proceedWithStartup();
				unlistenSplash.then((fn) => fn());
			}, 6000);
			return () => {
				clearTimeout(safetyTimer);
				if (interval) clearInterval(interval);
				unlistenSplash.then((fn) => fn());
			};
		};

		if (firstRun || storedVersion === null) {
			// Splash is definitely showing — wait for it
			return waitForSplash();
		}

		// Has a version key — need async check to know if version changed
		let interval: any;
		getVersion()
			.then((currentVersion) => {
				if (storedVersion !== currentVersion) {
					// Version changed — splash is coming, wait for it
					// (splash takes 2800ms so there's plenty of time to register the listener)
					waitForSplash();
				} else {
					// Same version — no splash, start immediately
					interval = proceedWithStartup();
				}
			})
			.catch(() => {
				interval = proceedWithStartup();
			});
		return () => {
			if (interval) clearInterval(interval);
		};
	}, [windowLabel]);

	// Settings state
	const [settingsCalendarEnabled, setSettingsCalendarEnabled] = useState(
		() => localStorage.getItem("bloom-calendar-enabled") !== "false"
	);
	// Which panels the notch shows. Calendar and Controls are on by default;
	// Connected devices (and panels added later) are opt-in.
	const [settingsControlsPanelEnabled, setSettingsControlsPanelEnabled] = useState(
		() => localStorage.getItem("bloom-notch-command-center-enabled") !== "false"
	);
	const [settingsDevicesPanelEnabled, setSettingsDevicesPanelEnabled] = useState(
		() => localStorage.getItem("bloom-notch-devices-enabled") === "true"
	);
	const connectedDevices = useConnectedDevices(isNotchWindow && settingsDevicesPanelEnabled);
	const [settingsTimerSoundEnabled, setSettingsTimerSoundEnabled] = useState(
		() => localStorage.getItem("bloom-timer-sound-enabled") !== "false"
	);
	const [settingsMusicModeEnabled, setSettingsMusicModeEnabled] = useState(
		() => localStorage.getItem("bloom-music-mode-enabled") !== "false"
	);
	const [rememberPanelEnabled, setRememberPanelEnabled] = useState(
		() =>
			(localStorage.getItem("bloom-notch-remember-panel") ??
				localStorage.getItem("bloom-notch-click-to-open")) !== "false"
	);
	const rememberPanelEnabledRef = useRef(rememberPanelEnabled);
	rememberPanelEnabledRef.current = rememberPanelEnabled;
	const [defaultPanel, setDefaultPanel] = useState<NotchPanel>(
		() => asNotchPanel(localStorage.getItem("bloom-notch-default-panel")) ?? "calendar"
	);
	// The panel the open notch was last left on. Opening the notch returns to it,
	// across restarts too (bloom-notch-last-panel).
	const [lastPanel, setLastPanel] = useState<NotchPanel | null>(() =>
		asNotchPanel(localStorage.getItem("bloom-notch-last-panel"))
	);
	const [settingsMusicCompactNotch, setSettingsMusicCompactNotch] = useState(
		() => localStorage.getItem("bloom-music-compact-notch") !== "false"
	);
	const [shelfPersist, setShelfPersist] = useState(
		() => localStorage.getItem("bloom-shelf-persist") !== "false"
	);
	const [settingsVisualizerEnabled, setSettingsVisualizerEnabled] = useState(
		() => localStorage.getItem("bloom-visualizer-enabled") !== "false"
	);
	const [settingsAlbumArtEnabled, setSettingsAlbumArtEnabled] = useState(
		() => localStorage.getItem("bloom-media-album-art-enabled") !== "false"
	);
	const [settingsCornersEnabled, setSettingsCornersEnabled] = useState(
		() => localStorage.getItem("bloom-corners-enabled") === "true"
	);
	const [edgeShineEnabled, setEdgeShineEnabled] = useState(
		() => localStorage.getItem("bloom-edge-shine-enabled") !== "false"
	);
	// Weather hook
	const {
		temperature,
		weatherCondition,
		weatherIcon: WeatherIcon,
		cityName,
		tempUnit
	} = useWeather(barItems.weather !== "off", units.fahrenheit);

	useEffect(() => {
		if (!windowLabel) return;
		let cancelled = false;

		invoke("load_settings")
			.then(async (settings: any) => {
				if (await reloadIfMirrorWasStale(settings)) return;
				if (cancelled) return;
				const getVal = (key: string, fallback: string | null = null) => {
					const val = settings[key];
					if (val !== undefined && val !== null) return String(val);
					const local = localStorage.getItem(key);
					if (local !== null) return local;
					return fallback;
				};

				setSettingsCalendarEnabled(getVal("bloom-calendar-enabled", "true") !== "false");
				setSettingsControlsPanelEnabled(
					getVal("bloom-notch-command-center-enabled", "true") !== "false"
				);
				setSettingsDevicesPanelEnabled(getVal("bloom-notch-devices-enabled", "false") === "true");
				setSettingsTimerSoundEnabled(getVal("bloom-timer-sound-enabled", "true") !== "false");
				setSettingsMusicModeEnabled(getVal("bloom-music-mode-enabled", "true") !== "false");
				setRememberPanelEnabled(
					(getVal("bloom-notch-remember-panel") ?? getVal("bloom-notch-click-to-open", "true")) !==
						"false"
				);
				setDefaultPanel(asNotchPanel(getVal("bloom-notch-default-panel")) ?? "calendar");
				setShelfPersist(getVal("bloom-shelf-persist", "true") !== "false");
				setSettingsMusicCompactNotch(getVal("bloom-music-compact-notch", "true") !== "false");
				setLastPanel(asNotchPanel(getVal("bloom-notch-last-panel")));
				const viz =
					getVal("bloom-media-visualizer-enabled") ?? getVal("bloom-visualizer-enabled", "true");
				setSettingsVisualizerEnabled(viz !== "false");
				setSettingsAlbumArtEnabled(getVal("bloom-media-album-art-enabled", "true") !== "false");
				setSettingsCornersEnabled(getVal("bloom-corners-enabled", "false") === "true");
				setFullscreenAutoHide(getVal("bloom-notch-fullscreen-autohide", "true") !== "false");
				setNotchWidths({
					resting: readNotchWidth(getVal("bloom-notch-width-resting")),
					device: readNotchWidth(getVal("bloom-notch-width-device")),
					music: readNotchWidth(getVal("bloom-notch-width-music"))
				});
				setRadii(allRadii(getVal(GLOBAL_RADIUS_KEY) ?? getVal("bloom-notch-radius")));
				setEdgeShineEnabled(getVal("bloom-edge-shine-enabled", "true") !== "false");
				setBarItems(
					readBarItems((key) => {
						const value = getVal(key);
						return value == null ? null : String(value);
					})
				);
				setBatteryAlert(String(getVal("bloom-battery-alert") ?? "time"));

				const thresholdStr = getVal("bloom-low-battery-threshold", "20");
				if (thresholdStr) setLowBatteryThreshold(parseInt(thresholdStr as string));

				const nMode = getVal("bloom-notch-mode", "fixed");
				if (nMode) {
					const mapped = nMode === "auto-hide" ? "smart" : nMode;
					setNotchMode(mapped);
				}

				if (windowLabel === "main") {
					const firstRun = localStorage.getItem("bloom-first-run") === null;
					if (firstRun) {
						// Next is opt-in at login. Never enable autostart on first launch.
						localStorage.setItem("bloom-first-run", "done");
					}
					const rawDockMode = getVal("bloom-dock-mode", "smart") as string;
					const dockMode = rawDockMode === "auto-hide" ? "smart" : rawDockMode;
					setDockMode(dockMode);
					setDockEnabled(getVal("bloom-dock-enabled", "true") === "true");
					const storedVersion = localStorage.getItem("bloom-app-version");
					let waitForSplash = firstRun || storedVersion === null;
					if (!waitForSplash) {
						try {
							waitForSplash = storedVersion !== (await getVersion());
						} catch {
							// Version lookup is optional; continue startup without a splash.
						}
					}
					if (cancelled) return;
					setWaitForStartupSplash(waitForSplash);
					setSystemSettingsReady(true);
				}

				const scaleVal = getVal("bloom-scale");
				if (scaleVal !== null) setScale(parseFloat(scaleVal));
				setNotchCardScales(
					Object.fromEntries(
						NOTCH_CARDS.map((card) => [card, readCardScale(getVal(cardScaleKey(card)))])
					) as Record<NotchCard, number>
				);
			})
			.catch((error) => {
				console.error(error);
				if (!cancelled && windowLabel === "main") setSystemSettingsReady(true);
			});
		return () => {
			cancelled = true;
		};
	}, [windowLabel]); // eslint-disable-line react-hooks/exhaustive-deps

	useEffect(() => {
		// Disable context menu globally
		const preventContext = (e: MouseEvent) => e.preventDefault();
		document.addEventListener("contextmenu", preventContext);

		const unlistenVisibility = listen<boolean>("visibility-change", (event) => {
			if (windowLabel === "main") setFullscreenActive(!event.payload);
		});
		const unlistenSecondaryFullscreen = listen<boolean>("secondary-fullscreen-change", (event) => {
			if (windowLabel === "main-secondary") setFullscreenActive(event.payload);
		});
		const unlistenDisplayFullscreen = listen<{ screen: number; active: boolean }>(
			"display-fullscreen-change",
			(event) => {
				if (notchDisplayIndex === event.payload.screen) setFullscreenActive(event.payload.active);
			}
		);
		const unlistenSecondaryEdge = listen<boolean>("secondary-notch-edge-hover", (event) => {
			if (windowLabel === "main-secondary") setIsEdgeHovered(event.payload);
		});
		const unlistenDisplayEdge = listen<{ screen: number; hovered: boolean }>(
			"display-notch-edge-hover",
			(event) => {
				if (notchDisplayIndex === event.payload.screen) setIsEdgeHovered(event.payload.hovered);
			}
		);

		const unlistenNotchOverlap = listen<Record<string, boolean>>("smart-overlap", (event) => {
			setIsOverlapped(event.payload[windowLabel] ?? false);
		});

		const unlistenNotchEdgeHover = listen<boolean>("notch-edge-hover", (event) => {
			if (windowLabel === "main") setIsEdgeHovered(event.payload);
		});

		// The backend emits this when the window flips to click-through while
		// the webview still thinks the pointer is inside the notch (it cannot
		// receive the mouseleave once the window is click-through).
		const unlistenNotchPointerLeft = listen("notch-pointer-left", () => {
			if (windowLabel === "main") releaseNotchHover();
		});

		return () => {
			unlistenVisibility.then((f) => f());
			unlistenSecondaryFullscreen.then((f) => f());
			unlistenDisplayFullscreen.then((f) => f());
			unlistenSecondaryEdge.then((f) => f());
			unlistenDisplayEdge.then((f) => f());
			unlistenNotchOverlap.then((f) => f());
			unlistenNotchEdgeHover.then((f) => f());
			unlistenNotchPointerLeft.then((f) => f());
			document.removeEventListener("contextmenu", preventContext);
		};
	}, [windowLabel]);

	// Settings sync — consolidated dispatch for all settings events
	useSettingsSync(
		{
			"bloom-calendar-enabled": settingState(setSettingsCalendarEnabled, true),
			"bloom-notch-command-center-enabled": settingState(setSettingsControlsPanelEnabled, true),
			"bloom-notch-devices-enabled": settingState(setSettingsDevicesPanelEnabled, false),
			"bloom-timer-sound-enabled": settingState(setSettingsTimerSoundEnabled, true),
			"bloom-music-mode-enabled": settingState(setSettingsMusicModeEnabled, true),
			"bloom-notch-remember-panel": settingHandler(setRememberPanelEnabled, () =>
				setRememberPanelEnabled(localStorage.getItem("bloom-notch-click-to-open") !== "false")
			),
			"bloom-notch-default-panel": settingHandler(
				(v: unknown) => setDefaultPanel(asNotchPanel(v) ?? "calendar"),
				() => setDefaultPanel("calendar")
			),
			"bloom-shelf-persist": settingState(setShelfPersist, true),
			"bloom-music-compact-notch": settingState(setSettingsMusicCompactNotch, true),
			"bloom-notch-last-panel": settingHandler(
				(v: unknown) => setLastPanel(asNotchPanel(v)),
				() => setLastPanel(null)
			),
			"bloom-media-visualizer-enabled": settingHandler(setSettingsVisualizerEnabled, () =>
				setSettingsVisualizerEnabled(localStorage.getItem("bloom-visualizer-enabled") !== "false")
			),
			"bloom-visualizer-enabled": settingHandler(setSettingsVisualizerEnabled, () =>
				setSettingsVisualizerEnabled(
					localStorage.getItem("bloom-media-visualizer-enabled") !== "false"
				)
			),
			"bloom-media-album-art-enabled": settingState(setSettingsAlbumArtEnabled, true),
			"bloom-corners-enabled": settingState(setSettingsCornersEnabled, false),
			"bloom-notch-fullscreen-autohide": settingState(setFullscreenAutoHide, true),
			...Object.fromEntries(
				(["resting", "device", "music"] as const).map((mode) => [
					`bloom-notch-width-${mode}`,
					settingHandler(
						(value: unknown) =>
							setNotchWidths((current) => ({ ...current, [mode]: readNotchWidth(value) })),
						() => setNotchWidths((current) => ({ ...current, [mode]: readNotchWidth(null) }))
					)
				])
			),
			[GLOBAL_RADIUS_KEY]: settingHandler(
				(value: unknown) => setRadii(allRadii(value)),
				() => setRadii(allRadii(localStorage.getItem("bloom-notch-radius")))
			),
			"bloom-edge-shine-enabled": settingState(setEdgeShineEnabled, true),
			"bloom-scale": settingHandler(
				(value) => {
					setScale(value);
					if (windowLabel === "main") invoke("sync_appbar").catch(console.error);
				},
				() => {
					setScale(1);
					if (windowLabel === "main") invoke("sync_appbar").catch(console.error);
				}
			),
			...Object.fromEntries(
				NOTCH_CARDS.map((card) => [
					cardScaleKey(card),
					settingHandler(
						(value: unknown) =>
							setNotchCardScales((current) => ({ ...current, [card]: readCardScale(value) })),
						() => setNotchCardScales((current) => ({ ...current, [card]: readCardScale(null) }))
					)
				])
			),
			"bloom-low-battery-threshold": settingState(setLowBatteryThreshold, 20),
			"bloom-dock-enabled": settingState(setDockEnabled, true),
			"bloom-dock-mode": settingState(setDockMode, "smart"),
			"bloom-notch-mode": settingState(setNotchMode, "fixed"),
			// The event is mirrored before this runs, so all of them read right.
			...Object.fromEntries(
				[BAR_KEY, ...OLD_BAR_KEYS].map((key) => {
					const reread = () => setBarItems(readBarItems((k) => localStorage.getItem(k)));
					return [key, settingHandler(reread, reread)];
				})
			),
			"bloom-battery-alert": settingHandler(setBatteryAlert, () => setBatteryAlert("time")),
			"bloom-show-update-indicator": settingHandler(
				(value) => setShowUpdateIndicator(String(value) === "true"),
				() => setShowUpdateIndicator(true)
			)
		},
		[windowLabel]
	);

	// One owner applies the latest window settings. Superseded splash timers and
	// retries are cancelled; an in-flight command finishes before the new state
	// is applied, so an old startup retry cannot overwrite a user change.
	useEffect(() => {
		if (windowLabel !== "main" || !systemSettingsReady) return;

		let cancelled = false;
		let started = false;
		let attempts = 0;
		let startTimer: number | undefined;
		let splashTimer: number | undefined;
		let retryTimer: number | undefined;
		let settleTimer: number | undefined;
		let unlistenSplash: (() => void) | undefined;

		const reconcile = () => {
			systemSyncQueue.current = systemSyncQueue.current
				.catch(() => {})
				.then(async () => {
					if (cancelled) return;
					try {
						if (dockEnabled) {
							if (!appliedDock.current?.enabled) {
								await invoke("init_dock", { mode: dockMode });
								appliedDock.current = { enabled: true, mode: dockMode };
							} else if (appliedDock.current.mode !== dockMode) {
								await invoke("change_dock_mode", { mode: dockMode });
								appliedDock.current = { enabled: true, mode: dockMode };
							}
						} else if (appliedDock.current?.enabled !== false) {
							await invoke("toggle_dock", { enable: false });
							appliedDock.current = { enabled: false, mode: dockMode };
						}
						if (cancelled) return;
						if (appliedNotchMode.current !== notchMode) {
							await invoke("change_notch_mode", { mode: notchMode });
							appliedNotchMode.current = notchMode;
						}
						if (cancelled) return;
						await invoke("sync_appbar");
						if (cancelled) return;
						const wasInitialSync = !initialSystemSyncDone.current;
						initialSystemSyncDone.current = true;
						if (wasInitialSync) {
							settleTimer = window.setTimeout(() => {
								if (!cancelled) {
									systemSyncQueue.current = systemSyncQueue.current
										.catch(() => {})
										.then(() => invoke<void>("sync_appbar"))
										.catch((error) => console.error("AppBar settle failed", error));
								}
							}, 1000);
						}
					} catch (error) {
						console.error("Window reconciliation failed", error);
						if (!cancelled && attempts++ < 1) {
							retryTimer = window.setTimeout(reconcile, 1000);
						}
					}
				});
		};

		const start = () => {
			if (cancelled || started) return;
			started = true;
			splashDone.current = true;
			if (splashTimer !== undefined) window.clearTimeout(splashTimer);
			unlistenSplash?.();
			startTimer = window.setTimeout(reconcile, initialSystemSyncDone.current ? 0 : 400);
		};

		if (waitForStartupSplash && !splashDone.current && !initialSystemSyncDone.current) {
			void listen("splash-done", start)
				.then((unlisten) => {
					if (cancelled || started) unlisten();
					else unlistenSplash = unlisten;
				})
				.catch(() => start());
			splashTimer = window.setTimeout(start, 6000);
		} else {
			start();
		}

		return () => {
			cancelled = true;
			for (const timer of [startTimer, splashTimer, retryTimer, settleTimer]) {
				if (timer !== undefined) window.clearTimeout(timer);
			}
			unlistenSplash?.();
		};
	}, [windowLabel, systemSettingsReady, waitForStartupSplash, dockEnabled, dockMode, notchMode]);

	// Bloom mode state: 'music', 'calendar', 'command-center', 'announcement', 'shelf', or 'status'
	const [bloomMode, setBloomMode] = useState<BloomMode>("status");

	// Files and selected text kept in the Notch. What they do lives in useShelf;
	// opening and closing the Notch around them lives here.
	const shelfEventsRef = useRef({
		news: (_text: string, _undo?: () => void) => {},
		close: () => {},
		take: () => {},
		taken: (_back: boolean) => {}
	});
	const shelf = useShelf({
		owner: isNotchWindow,
		lead,
		keep: shelfPersist,
		open: bloomMode === "shelf",
		glance: bloomMode === "home",
		onNews: (text, undo) => shelfEventsRef.current.news(text, undo),
		onClose: () => shelfEventsRef.current.close(),
		onTake: () => shelfEventsRef.current.take(),
		onTaken: (back) => shelfEventsRef.current.taken(back)
	});
	const [shelfHovered, setShelfHovered] = useState<string | null>(null);

	// After a drop the Shelf stays a moment once the pointer leaves, long enough
	// to come back for one of its commands. It also closes by itself when the
	// pointer never moved again.
	const shelfCollapseTimer = useRef<number | null>(null);
	const shelfLingersRef = useRef(false);
	// What the collapsed notch shows (see collapsedMode). Refs let the drop
	// listener and the backend pointer-left event, both mounted once, act on
	// the current state.
	const restingModeRef = useRef<BloomMode>("status");
	const bloomModeRef = useRef<BloomMode>("status");
	const rememberPanelRef = useRef<(panel: NotchPanel) => void>(() => {});
	const notchPinnedRef = useRef(false);
	const releaseDeferredRef = useRef(false);

	// Shared hover-release, called on DOM hover end and when the backend
	// reports the pointer left the (now click-through) notch window. Closes an
	// open notch, remembering its panel, and returns to the resting mode.
	const releaseNotchHover = () => {
		// A view being typed into (a Wi-Fi password) keeps the notch open; the
		// release happens once it lets go, if the pointer is still away.
		if (notchPinnedRef.current) {
			releaseDeferredRef.current = true;
			return;
		}
		if (shelfLingersRef.current && bloomModeRef.current === "shelf") {
			collapseShelfSoon(1200);
			return;
		}
		setIsHovered(false);
		setIsNotchHovered(false);
		if (isOpenRef.current) {
			const panel = asNotchPanel(bloomModeRef.current);
			if (panel && rememberPanelEnabledRef.current) rememberPanelRef.current(panel);
			setIsOpen(false);
		}
		setBloomMode((prev) =>
			prev === "home" ||
			prev === "menu" ||
			prev === "music" ||
			prev === "timer" ||
			prev === "command-center" ||
			prev === "calendar" ||
			prev === "status" ||
			prev === "shelf" ||
			prev === "wifi" ||
			prev === "bluetooth" ||
			prev === "devices"
				? restingModeRef.current
				: prev
		);
	};

	const clearShelfCollapse = () => {
		if (shelfCollapseTimer.current !== null) {
			window.clearTimeout(shelfCollapseTimer.current);
			shelfCollapseTimer.current = null;
		}
	};

	const collapseShelfSoon = (delay: number) => {
		clearShelfCollapse();
		shelfCollapseTimer.current = window.setTimeout(() => {
			shelfCollapseTimer.current = null;
			shelfLingersRef.current = false;
			if (bloomModeRef.current === "shelf") releaseNotchHover();
		}, delay);
	};

	// Drags over the Notch. The backend registers its own OLE drop target
	// (src-tauri/src/shelf.rs) because wry's target can go stale when WebView2
	// recreates its render child; it emits the shelf-drag-* events below. The
	// Shelf opens when a drag arrives and goes back to what was there if it
	// leaves again. Dragging files elsewhere on the screen is never watched.
	const [isDragHovering, setIsDragHovering] = useState(false);
	const shelfPrevModeRef = useRef<BloomMode>("status");
	const shelfPrevOpenRef = useRef(false);
	const shelfDragActiveRef = useRef(false);
	const shelfRef = useRef(shelf);
	shelfRef.current = shelf;
	const timerDoneRef = useRef(false);
	useEffect(() => {
		let unlisteners: (() => void)[] = [];
		let cancelled = false;
		// "Time's up" and announcements keep their place; the file still lands.
		const covered = () =>
			bloomModeRef.current === "announcement" || (timerDoneRef.current && !isOpenRef.current);

		const enter = (event: { payload: Incoming }) => {
			// Our own drag-out starts over the Notch.
			if (shelfRef.current.taking.current || covered()) return;
			setIsDragHovering(true);
			clearShelfCollapse();
			shelfRef.current.hover(event.payload);
			const prev = bloomModeRef.current;
			if (prev === "shelf") return;
			shelfPrevModeRef.current = prev;
			shelfPrevOpenRef.current = isOpenRef.current;
			shelfDragActiveRef.current = true;
			setIsOpen(true);
			setBloomMode("shelf");
		};
		const leave = () => {
			// Files on their way out: the Notch gets out of the way.
			if (shelfRef.current.taking.current) {
				shelfEventsRef.current.close();
				return;
			}
			setIsDragHovering(false);
			shelfRef.current.hoverEnd();
			if (shelfDragActiveRef.current) {
				shelfDragActiveRef.current = false;
				if (bloomModeRef.current === "shelf") {
					setIsOpen(shelfPrevOpenRef.current);
					setBloomMode(shelfPrevModeRef.current);
				}
			}
		};
		const drop = (event: { payload: Incoming }) => {
			setIsDragHovering(false);
			shelfDragActiveRef.current = false;
			if (shelfRef.current.taking.current) {
				shelfRef.current.cameBack.current = true;
				return;
			}
			shelfRef.current.add(event.payload);
			if (covered()) return;
			setIsOpen(true);
			setBloomMode("shelf");
			shelfLingersRef.current = true;
			collapseShelfSoon(4000);
		};
		const openFromSearch = () => {
			if (bloomModeRef.current === "announcement") return;
			setIsHovered(true);
			setIsOpen(true);
			setBloomMode("shelf");
			focusShelf();
			window.setTimeout(
				() =>
					document.querySelector<HTMLElement>("[data-shelf-tile], .shelf-empty button")?.focus(),
				60
			);
		};

		// Each is sent to one Notch. A plain listen() would hear the others' too,
		// and one drop would open every Notch.
		const own = getCurrentWebviewWindow();
		Promise.all([
			own.listen<Incoming>("shelf-drag-enter", enter),
			own.listen("shelf-drag-leave", leave),
			own.listen<Incoming>("shelf-drag-drop", drop),
			own.listen("shelf-open", openFromSearch),
			// From the Dock or the Clipboard: kept without opening anything.
			own.listen<Incoming>("shelf-put", (event) => {
				if (shelfRef.current.add(event.payload))
					shelfEventsRef.current.news("On the Shelf", shelfRef.current.undo);
			})
		])
			.then((fns) => {
				if (cancelled) {
					fns.forEach((fn) => fn());
				} else {
					unlisteners = fns;
				}
			})
			.catch((e) => console.error("[shelf] drag-drop listener failed:", e));

		invoke("setup_shelf_drop").catch((e) => console.error("[shelf] drop target setup failed:", e));

		return () => {
			cancelled = true;
			unlisteners.forEach((fn) => fn());
		};
	}, []);

	// Open the notch on an unseen announcement; stays open until dismissed.
	useEffect(() => {
		if (!announcement || announcementDismissed) return;
		if (announcementShownRef.current === announcement.id) return;
		announcementShownRef.current = announcement.id;
		setBloomMode("announcement");
		peekForNews(6000);
	}, [announcement, announcementDismissed, peekForNews]);

	// Leave the announcement view once it is dismissed (or gone).
	useEffect(() => {
		if (bloomMode === "announcement" && (!announcement || announcementDismissed)) {
			setBloomMode(mediaInfo.has_media && isPlaying ? "music" : "status");
		}
	}, [bloomMode, announcement, announcementDismissed, mediaInfo.has_media, isPlaying]);

	// Window height is now kept constant to prevent rendering layout lag and sharp corners

	const lastScrollTime = useRef(0);
	const handleWheel = (e: React.WheelEvent) => {
		const target = e.target as HTMLElement;
		if (target.closest(".calendar-container") || target.closest(".qp-list")) {
			return;
		}

		const now = Date.now();
		if (now - lastScrollTime.current < 250) return;

		// Use absolute values to detect horizontal swipe gestures on trackpad
		const delta = Math.abs(e.deltaX) > Math.abs(e.deltaY) ? e.deltaX : e.deltaY;
		if (Math.abs(delta) < 5) return; // Ignore tiny movements

		if (cycleBloomMode(delta > 0 ? 1 : -1)) lastScrollTime.current = now;
	};

	function panelEnabled(panel: NotchPanel) {
		if (panel === "calendar") return settingsCalendarEnabled;
		if (panel === "command-center") return settingsControlsPanelEnabled;
		return settingsDevicesPanelEnabled;
	}

	// Settings keeps at least one panel on; if a hand-edited settings file turns
	// them all off, Controls stays so the open notch is never empty.
	function panelAvailable(panel: NotchPanel) {
		if (!NOTCH_PANELS.some(panelEnabled)) return panel === "command-center";
		return panelEnabled(panel);
	}

	const notchPages = NOTCH_PAGES.filter(
		(page) => page === "home" || page === "shelf" || panelAvailable(page)
	);

	const showPage = (page: NotchPage) => {
		clearShelfCollapse();
		setIsOpen(true);
		setBloomMode(page);
	};

	// Wheel and swipe move between pages, even from a collapsed live activity.
	const cycleBloomMode = (direction: 1 | -1) => {
		if (bloomMode === "announcement" || bloomMode === "menu") return false;
		const page = isOpen ? asNotchPage(bloomMode) : null;
		showPage(page ? nextPage(notchPages, page, direction) : openingPanel());
		return true;
	};

	const startTimer = (length: number) => {
		if (!timer.start(length)) openNotch("timer");
	};
	const copyLaps = () => {
		const laps = timer.stopwatch?.laps ?? [];
		writeText(lapsAsText(laps))
			.then(() => {
				showNotice(
					{
						id: "laps",
						tone: "good",
						icon: "check",
						text: `${laps.length} lap${laps.length === 1 ? "" : "s"} copied`
					},
					SHORT_NOTICE_MS
				);
				setIsOpen(false);
				setBloomMode(restingModeRef.current);
			})
			.catch((e) => console.error("Copying laps failed:", e));
	};

	const lastTrackRef = useRef<string | null>(null);
	const lastPlayingRef = useRef<boolean>(false);

	// Like the Dynamic Island, the collapsed notch shows one live activity at a
	// time, left of the clock. Music stays, playing or paused, until its app
	// closes. A timer or stopwatch goes first, and music then moves to its own
	// bubble beside the notch.
	timerDoneRef.current = timer.done;
	const timerActive = timer.timer !== null || timer.stopwatch !== null;
	const musicActivity =
		settingsMusicModeEnabled && settingsMusicCompactNotch && mediaInfo.has_media;
	const collapsedMode = musicActivity && !timerActive ? "music" : "status";
	const showMusicBubble = musicActivity && timerActive && !isOpen && isVisible && !isHidden;
	const showShelfBubble =
		shelf.slots.length > 0 && !isOpen && isVisible && !isHidden && bloomMode !== "announcement";
	restingModeRef.current = collapsedMode;
	bloomModeRef.current = bloomMode;

	// A click opens the last-used panel when memory is enabled, otherwise the
	// selected default. If that panel is turned off, the first one that's on.
	const openingPanel = (): NotchPanel => {
		const preferred = rememberPanelEnabled ? (lastPanel ?? defaultPanel) : defaultPanel;
		if (panelAvailable(preferred)) return preferred;
		return NOTCH_PANELS.find(panelAvailable) ?? "command-center";
	};

	// Expands the notch into a panel, or into an activity's own view.
	const openNotch = (view: NotchPage | "music" | "timer") => {
		if (bloomMode === "announcement") return;
		setIsOpen(true);
		setBloomMode(view);
	};

	const rememberPanel = (panel: NotchPanel) => {
		if (panel === lastPanel) return;
		setLastPanel(panel);
		localStorage.setItem("bloom-notch-last-panel", panel);
		invoke("save_setting", { key: "bloom-notch-last-panel", value: panel }).catch(console.error);
	};
	rememberPanelRef.current = rememberPanel;

	// Called by views that take typed input; see releaseNotchHover.
	const setNotchPinned = useCallback((pinned: boolean) => {
		notchPinnedRef.current = pinned;
		if (!pinned && releaseDeferredRef.current) {
			releaseDeferredRef.current = false;
			releaseNotchHover();
		}
		// releaseNotchHover only touches refs and state setters.
		// eslint-disable-next-line react-hooks/exhaustive-deps
	}, []);

	// The Shelf used from the keyboard stays open until another window is used.
	const focusShelf = () => {
		setNotchPinned(true);
		void getCurrentWebviewWindow()
			.setFocus()
			.catch(() => {});
	};
	useEffect(() => {
		if (bloomMode !== "shelf") return;
		const blur = () => {
			if (!notchPinnedRef.current || shelfRef.current.taking.current) return;
			releaseDeferredRef.current = true;
			setNotchPinned(false);
		};
		window.addEventListener("blur", blur);
		return () => {
			window.removeEventListener("blur", blur);
			clearShelfCollapse();
			shelfLingersRef.current = false;
			notchPinnedRef.current = false;
			releaseDeferredRef.current = false;
			setShelfHovered(null);
		};
		// eslint-disable-next-line react-hooks/exhaustive-deps
	}, [bloomMode === "shelf"]);
	const closeShelf = () => {
		notchPinnedRef.current = false;
		releaseDeferredRef.current = false;
		shelfLingersRef.current = false;
		clearShelfCollapse();
		releaseNotchHover();
	};
	shelfEventsRef.current = {
		news: (text, undo) =>
			showNotice(
				{
					id: "shelf",
					tone: "plain",
					icon: "check",
					text,
					action: undo && {
						label: "Undo",
						run: () => {
							dismissNotice("shelf");
							undo();
						}
					}
				},
				undo ? NOTICE_MS : SHORT_NOTICE_MS
			),
		close: closeShelf,
		take: () => {
			clearShelfCollapse();
			shelfLingersRef.current = false;
		},
		// Windows owned the pointer until now, so the page never saw it leave.
		// The command makes the backend look at its own hover state again.
		taken: (back) => {
			if (back) return;
			closeShelf();
			invoke("set_notch_hovered", { hovered: false }).catch(() => {});
		}
	};

	// In peek mode, briefly show the notch when a new track starts or playback
	// resumes. The notch itself never switches views for media; the collapsed
	// pill follows the live-activity rule below.
	useEffect(() => {
		const isNewTrackWhilePlaying = mediaInfo.title !== lastTrackRef.current && isPlaying;
		const justStartedPlaying = isPlaying && !lastPlayingRef.current;

		// Peek notch on media events (play start or track change)
		if (notchMode === "peek" && (isNewTrackWhilePlaying || justStartedPlaying)) {
			triggerEventPeek(3000);
		}

		lastTrackRef.current = mediaInfo.title;
		lastPlayingRef.current = isPlaying;
	}, [isPlaying, mediaInfo.title, notchMode, triggerEventPeek]);

	// Leave a panel that has just been turned off in Settings.
	useEffect(() => {
		const panel = asNotchPanel(bloomMode);
		if (panel && !panelAvailable(panel)) {
			setBloomMode(isOpen ? openingPanel() : collapsedMode);
		}
	}, [
		settingsCalendarEnabled,
		settingsControlsPanelEnabled,
		settingsDevicesPanelEnabled,
		bloomMode,
		isOpen
	]);

	// Leave the music view when music is turned off or the player ends its media
	// session: an open notch falls back to the remembered panel.
	useEffect(() => {
		if (bloomMode === "music" && !(settingsMusicModeEnabled && mediaInfo.has_media)) {
			setBloomMode(isOpen ? openingPanel() : collapsedMode);
		}
	}, [settingsMusicModeEnabled, mediaInfo.has_media, bloomMode, isOpen]);

	// A device connecting or disconnecting takes the pill for a few seconds,
	// like the Dynamic Island: its drawing, name and battery. It never takes
	// over a notch the user has open, an announcement or the shelf. In peek
	// and smart modes it shows the notch for as long as it lasts.
	//
	// Alerts for other devices wait their turn (two drives plugged in
	// together show one after the other); a newer alert for the device on
	// screen replaces it. The queue is short: a burst of devices shouldn't
	// hold the notch for long.
	const deviceAlertQueueRef = useRef<Omit<DeviceAlert, "runId">[]>([]);
	const presentDeviceAlertRef = useRef<(alert: Omit<DeviceAlert, "runId">) => void>(() => {});
	presentDeviceAlertRef.current = (alert) => {
		const duration = alert.connected ? DEVICE_ALERT_MS.connected : DEVICE_ALERT_MS.disconnected;
		setDeviceAlert({ ...alert, runId: Date.now() });
		setDeviceAlertOnScreen(true);
		setBloomMode("device");
		if (notchMode === "peek") triggerEventPeek(duration);
		if (deviceAlertTimerRef.current) clearTimeout(deviceAlertTimerRef.current);
		deviceAlertTimerRef.current = setTimeout(() => {
			const next = deviceAlertQueueRef.current.shift();
			if (next && !isOpenRef.current) presentDeviceAlertRef.current(next);
			else {
				deviceAlertQueueRef.current = [];
				setDeviceAlert(null);
			}
		}, duration);
	};
	const showDeviceAlert = useCallback((alert: Omit<DeviceAlert, "runId">) => {
		const mode = bloomModeRef.current;
		if (isOpenRef.current || mode === "announcement" || mode === "shelf") return;
		const current = deviceAlertRef.current;
		if (current && current.id !== alert.id) {
			const queue = deviceAlertQueueRef.current.filter((queued) => queued.id !== alert.id);
			deviceAlertQueueRef.current = [...queue, alert].slice(-DEVICE_ALERT_QUEUE);
			return;
		}
		presentDeviceAlertRef.current(alert);
	}, []);

	useEffect(() => {
		if (!isNotchWindow) return;
		const unlistenConnection = listen<BluetoothConnection>(
			"bluetooth-connection",
			({ payload }) => {
				showDeviceAlert({
					id: payload.id,
					art: deviceLookFor(payload.name) ?? deviceArtFor(payload),
					name: payload.name,
					connected: payload.connected,
					battery: payload.battery
				});
				// A disconnected device's bud levels are out of date by its next connect.
				if (!payload.connected) {
					setBudsById((all) => {
						if (!(payload.id in all)) return all;
						const { [payload.id]: _gone, ...rest } = all;
						return rest;
					});
				}
			}
		);
		// Windows often reports a battery level a moment after the device
		// connects; fill it into the alert if that device is still showing.
		const unlistenBattery = listen<{ id: string; battery: number }>(
			"bluetooth-battery",
			({ payload }) => {
				setDeviceAlert((alert) =>
					alert && alert.id === payload.id && alert.connected
						? { ...alert, battery: payload.battery }
						: alert
				);
			}
		);
		// Earbuds that report each bud's and the case's level send them a
		// moment after connecting.
		const unlistenBuds = listen<BudsBattery & { id: string }>("bluetooth-buds", ({ payload }) => {
			const { id, ...buds } = payload;
			setDeviceAlert((alert) =>
				alert && alert.id === id && alert.connected ? { ...alert, buds } : alert
			);
			setBudsById((all) => ({ ...all, [id]: buds }));
		});
		// USB devices, and what's plugged into the 3.5 mm jack. A wired audio
		// device's drawing can be picked in Connected devices.
		const showWired = ({ payload }: { payload: UsbConnection }) => {
			const name = usbDisplayName(payload);
			showDeviceAlert({
				id: payload.id,
				art: (isWiredAudio(payload.class) ? deviceLookFor(name) : null) ?? usbArtFor(payload),
				name,
				connected: payload.connected,
				battery: null,
				usb: true
			});
		};
		const unlistenUsb = listen<UsbConnection>("usb-connection", showWired);
		const unlistenJack = listen<UsbConnection>("wired-audio-connection", showWired);
		return () => {
			unlistenConnection.then((f) => f());
			unlistenBattery.then((f) => f());
			unlistenUsb.then((f) => f());
			unlistenJack.then((f) => f());
			unlistenBuds.then((f) => f());
		};
	}, [isNotchWindow, showDeviceAlert]);

	// In a dev build, any drawing can be shown from the console, e.g.
	// __bloomDeviceAlert("stem-buds", "AirPods Pro", true, 82), and a late
	// battery report sent with __bloomDeviceBattery("dev", 64).
	useEffect(() => {
		if (!import.meta.env.DEV) return;
		const w = window as unknown as Record<string, unknown>;
		w.__bloomDeviceAlert = (
			art: DeviceArtKey,
			name: string,
			connected = true,
			battery: number | null = null
		) => showDeviceAlert({ id: "dev", art, name, connected, battery });
		// __bloomUsb("disk", "SanDisk Cruzer Blade USB Device", true, "a")
		// stands in for the backend's usb-connection event.
		w.__bloomUsb = (kind: string, name: string, connected = true, id = "usb-dev") =>
			showDeviceAlert({
				id,
				art: usbArtFor({ class: kind, name }),
				name: usbDisplayName({ class: kind, name }),
				connected,
				battery: null,
				usb: true
			});
		// __bloomDeviceBuds("dev", [90, false], [80, true], [40, false]) stands
		// in for bluetooth-buds; pass null for a part with no reading.
		const part = (p: [number, boolean] | null) => (p ? { level: p[0], charging: p[1] } : null);
		w.__bloomDeviceBuds = (
			id: string,
			left: [number, boolean] | null,
			right: [number, boolean] | null,
			caseLevel: [number, boolean] | null
		) =>
			setDeviceAlert((alert) =>
				alert && alert.id === id && alert.connected
					? { ...alert, buds: { left: part(left), right: part(right), case: part(caseLevel) } }
					: alert
			);
		w.__bloomDeviceBattery = (id: string, battery: number) =>
			setDeviceAlert((alert) =>
				alert && alert.id === id && alert.connected ? { ...alert, battery } : alert
			);
	}, [showDeviceAlert]);

	// The clock row normally returns when the alert's exit animation ends.
	// If the alert never rendered (the notch was still starting up), there's
	// no exit to wait for, so bring it back shortly after the alert ends.
	useEffect(() => {
		if (deviceAlert) return;
		const timer = setTimeout(() => setDeviceAlertOnScreen(false), 400);
		return () => clearTimeout(timer);
	}, [deviceAlert]);

	// Back to the resting view once the alert is over.
	useEffect(() => {
		if (bloomMode === "device" && !deviceAlert) {
			setBloomMode(isOpenRef.current ? openingPanel() : collapsedMode);
		}
		// openingPanel only reads settings state already in this render.
		// eslint-disable-next-line react-hooks/exhaustive-deps
	}, [bloomMode, deviceAlert, collapsedMode]);

	// The collapsed notch always shows its current live activity: music while a
	// session exists, the timer (with music in its bubble) once one is set, and
	// the clock otherwise. An open notch is left alone.
	useEffect(() => {
		if (isOpen || announcementOpenRef.current) return;
		if ((bloomMode === "status" || bloomMode === "music") && bloomMode !== collapsedMode) {
			setBloomMode(collapsedMode);
		}
	}, [collapsedMode, bloomMode, isOpen]);

	// Update time
	useEffect(() => {
		const updateTime = () => {
			const now = new Date();
			setTime(
				now.toLocaleTimeString([], {
					hour: "2-digit",
					minute: "2-digit",
					hour12: !units.clock24h
				})
			);
		};

		updateTime();
		const interval = setInterval(updateTime, 1000);

		return () => {
			clearInterval(interval);
		};
	}, [units.clock24h]);

	useEffect(() => {
		const battery = observeBattery(
			() => invoke<BatteryDetails>("get_battery_details"),
			() => (navigator as Navigator & { getBattery: () => Promise<BrowserBattery> }).getBattery(),
			(state) => {
				setBatteryPresent(state.present);
				setBatteryLevel(state.level);
				setIsCharging(state.charging ?? false);
				setBatteryDetails(state.details);
			}
		);
		batteryRefreshRef.current = battery.refresh;
		const timer = setInterval(() => void battery.refresh(), 30000);
		return () => {
			batteryRefreshRef.current = null;
			clearInterval(timer);
			battery.stop();
		};
	}, []);

	// Listen for Volume Changes
	useEffect(() => {
		const unlisten = listen<{ volume: number; is_muted: boolean }>("volume-change", (event) => {
			setVolume(event.payload.volume);
			setIsMuted(event.payload.is_muted);
		});
		return () => {
			unlisten.then((fn) => fn());
		};
	}, []);

	// Wi-Fi is a three-state control: Off, on-but-not-connected, Connected.
	// The radio state alone can't tell those apart, so get_wifi_status returns
	// both flags, plus the connected network's name. Returns false so the startup loader knows to retry.
	const refreshWifiStatus = useCallback(async (): Promise<boolean> => {
		try {
			setWifiStatus(await invoke<WifiStatus>("get_wifi_status"));
			return true;
		} catch {
			return false;
		}
	}, []);

	// Seed the Wi-Fi pill at startup. The first call can fail while the WLAN
	// service is still coming up, so retry instead of leaving the pill stuck on
	// its default.
	useEffect(() => {
		let cancelled = false;
		let retryTimer: ReturnType<typeof setTimeout> | undefined;
		const initializeWifiStatus = async (attempt: number) => {
			const loaded = await refreshWifiStatus();
			if (!loaded && !cancelled && attempt < 3) {
				retryTimer = setTimeout(() => void initializeWifiStatus(attempt + 1), (attempt + 1) * 1000);
			}
		};
		void initializeWifiStatus(0);
		return () => {
			cancelled = true;
			if (retryTimer) clearTimeout(retryTimer);
		};
	}, [refreshWifiStatus]);

	// Connected Bluetooth devices for the tile, refreshed whenever the backend
	// reports a device connecting, disconnecting, pairing or being removed.
	useEffect(() => {
		if (!bluetoothEnabled) {
			setBtConnectedNames([]);
			return;
		}
		const refresh = () =>
			invoke<{ name: string; connected: boolean }[]>("bluetooth_list_devices")
				.then((devices) =>
					setBtConnectedNames(devices.filter((d) => d.connected).map((d) => d.name))
				)
				.catch(() => {});
		let debounce: ReturnType<typeof setTimeout> | undefined;
		void refresh();
		const unlisten = listen("bluetooth-changed", () => {
			clearTimeout(debounce);
			debounce = setTimeout(() => void refresh(), 400);
		});
		return () => {
			clearTimeout(debounce);
			unlisten.then((f) => f());
		};
	}, [bluetoothEnabled]);

	// The backend reports connection changes and finished scans as they
	// happen, so the pill follows without waiting for the next poll.
	useEffect(() => {
		let debounce: ReturnType<typeof setTimeout> | undefined;
		const unlisten = listen("wifi-changed", () => {
			clearTimeout(debounce);
			debounce = setTimeout(() => void refreshWifiStatus(), 300);
		});
		return () => {
			clearTimeout(debounce);
			unlisten.then((f) => f());
		};
	}, [refreshWifiStatus]);

	// Load bluetooth/volume/brightness state on mount
	useEffect(() => {
		invoke<boolean>("get_bluetooth_state")
			.then(setBluetoothEnabled)
			.catch(() => {});
		invoke<boolean>("get_battery_saver_state")
			.then(setBatterySaverEnabled)
			.catch(() => {});
		invoke<{ volume: number; is_muted: boolean }>("get_volume_state")
			.then((state) => {
				setVolume(state.volume);
				setIsMuted(state.is_muted);
			})
			.catch(() => {});
		invoke<number>("get_brightness")
			.then(setCurrentBrightness)
			.catch(() => {});

		// Poll battery saver state every 5s (since we can't listen for changes)
		const interval = setInterval(() => {
			invoke<boolean>("get_battery_saver_state")
				.then(setBatterySaverEnabled)
				.catch(() => {});
		}, 5000);
		return () => clearInterval(interval);
	}, []);

	// Refresh Wi-Fi status while the command center is open so changes made
	// outside Bloom (keyboard toggle, Windows quick settings) show up.
	useEffect(() => {
		if (bloomMode !== "command-center") return;
		void refreshWifiStatus();
		const interval = setInterval(() => void refreshWifiStatus(), 5000);
		return () => clearInterval(interval);
	}, [bloomMode, refreshWifiStatus]);

	// Listen for brightness changes
	useEffect(() => {
		const unlisten = listen<{ brightness: number }>("brightness-change", (event) => {
			setCurrentBrightness(event.payload.brightness);
		});
		return () => {
			unlisten.then((fn) => fn());
		};
	}, []);

	// Native Windows Media Controls - Listen for updates from background worker
	useEffect(() => {
		const unlisten = listen<MediaInfo>("media-update", (event) => {
			const info = event.payload;
			if (!info) return;

			setMediaInfo((prev) => (sameMedia(prev, info) ? prev : info));
		});

		return () => {
			unlisten.then((fn) => fn());
		};
	}, []);

	// Every media button names the app on screen, so that app answers and not
	// whichever one Windows happens to call current.
	const mediaCommand = (command: string, extra: Record<string, unknown> = {}) =>
		void invoke(command, { source: mediaInfo.source ?? "", ...extra }).catch((e) =>
			console.error(`${command} failed:`, e)
		);
	const togglePlayPause = () => {
		mediaCommand("media_play_pause");
		setMediaInfo((prev) => ({
			...jumpedTo(prev, livePosition(prev, Date.now()), Date.now()),
			is_playing: !prev.is_playing
		}));
	};
	const skipNext = () => mediaCommand("media_next");
	const skipPrevious = () => mediaCommand("media_previous");
	const seekMedia = (position: number) => {
		const next = jumpedTo(mediaInfo, position, Date.now());
		setMediaInfo(next);
		mediaCommand("media_seek", { positionMs: next.position_ms });
	};

	const sendVolume = useTrailingThrottle((newVol: number) => {
		invoke("set_volume", { volume: newVol }).catch(() => {});
	}, 50);

	const handleVolumeChange = useCallback(
		(newVol: number) => {
			if (volume > 0 && !isMuted) previousVolume.current = volume;
			setVolume(newVol);
			// set_volume unmutes for any non-zero level.
			setIsMuted(newVol === 0);
			sendVolume(newVol);
		},
		[sendVolume, volume, isMuted]
	);
	const [volumeStepper] = useState(() => createStepper({ gentleRise: true }));
	const [volumeShown, setVolumeShown] = useState(false);
	const volumeShownTimer = useRef<number | null>(null);
	const turnVolume = (e: React.WheelEvent) => {
		const next = volumeStepper.wheel(Math.round(displayVolume * 100), e);
		if (next === null) return;
		handleVolumeChange(next / 100);
		setVolumeShown(true);
		if (volumeShownTimer.current !== null) window.clearTimeout(volumeShownTimer.current);
		volumeShownTimer.current = window.setTimeout(() => setVolumeShown(false), 1200);
	};
	const CommandVolumeIcon =
		displayVolume === 0
			? VolumeX
			: displayVolume < 0.33
				? Volume
				: displayVolume < 0.67
					? Volume1
					: Volume2;
	const CommandBrightnessIcon =
		currentBrightness < 34 ? SunDim : currentBrightness < 67 ? SunMedium : Sun;
	const toggleVolumeLevel = () => {
		handleVolumeChange(
			displayVolume > 0 ? 0 : isMuted && volume > 0 ? volume : previousVolume.current
		);
	};

	// WiFi toggle
	const toggleWifi = useCallback(async () => {
		const previous = wifiStatus;
		const newState = !(previous?.enabled ?? false);
		setWifiStatus({
			enabled: newState,
			connected: newState ? (previous?.connected ?? false) : false,
			ssid: newState ? (previous?.ssid ?? null) : null
		});
		try {
			await invoke("set_wifi_state", { enabled: newState });
			// The radio and association take a moment to settle.
			setTimeout(() => void refreshWifiStatus(), 800);
		} catch (e) {
			setWifiStatus(previous);
			console.error("Failed to toggle WiFi:", e);
		}
	}, [wifiStatus, refreshWifiStatus]);

	// Bluetooth toggle
	const toggleBluetooth = useCallback(async () => {
		const newState = !bluetoothEnabled;
		setBluetoothEnabled(newState);
		try {
			await invoke("set_bluetooth_state", { enabled: newState });
		} catch (e) {
			setBluetoothEnabled(!newState);
			console.error("Failed to toggle Bluetooth:", e);
		}
	}, [bluetoothEnabled]);

	// The notch never takes focus, and native `title` tooltips only show for an
	// active window, so the status widgets draw their own. A tooltip opens
	// after a tooltip-like delay, by which time the battery details fetched on
	// enter are in. Under the status strip it hangs below the pill; once the
	// notch is open the pill is the tall panel, so it sits beside the pill on
	// the widget's side instead, level with the widget.
	const showStatusTooltip = useCallback(
		(id: string, widget: HTMLElement) => {
			if (statusTooltipTimerRef.current) clearTimeout(statusTooltipTimerRef.current);
			statusTooltipTimerRef.current = setTimeout(() => {
				const pill = bloomRef.current?.getBoundingClientRect();
				const own = widget.getBoundingClientRect();
				// Client rects are zoomed by the notch scale; offsets are not.
				if (!pill) {
					setStatusTooltip({ id, side: "below", offset: 8 });
				} else if (!isOpen) {
					const gap = (pill.bottom - own.bottom) / scale;
					setStatusTooltip({ id, side: "below", offset: Math.max(0, gap) + 8 });
				} else if (own.left + own.width / 2 >= pill.left + pill.width / 2) {
					const gap = (pill.right - own.right) / scale;
					setStatusTooltip({ id, side: "right", offset: Math.max(0, gap) + 10 });
				} else {
					const gap = (own.left - pill.left) / scale;
					setStatusTooltip({ id, side: "left", offset: Math.max(0, gap) + 10 });
				}
			}, 400);
		},
		[scale, isOpen]
	);

	const hideStatusTooltip = useCallback(() => {
		if (statusTooltipTimerRef.current) clearTimeout(statusTooltipTimerRef.current);
		statusTooltipTimerRef.current = null;
		setStatusTooltip(null);
	}, []);

	// Widgets unmount when the notch collapses, without a mouse leave, and an
	// open card is placed for the notch's shape when it opened.
	useEffect(() => {
		hideStatusTooltip();
	}, [isHovered, isOpen, hideStatusTooltip]);

	const barLeft =
		timer.timer !== null
			? "timer"
			: timer.stopwatch !== null
				? "stopwatch"
				: musicActivity
					? "music"
					: "weather";
	// Both sides of the bar get equal width around the centered
	// clock, so the notch must fit the clock plus twice the wider side. Widget
	// widths vary (network speed especially), so they are measured rather than
	// counted. The width only grows while the contents are the same, so a live
	// label getting shorter doesn't make the notch jitter. Layout widths are unaffected by
	// the notch scale.
	const barKey = `${isHovered}:${bloomMode}:${barLeft}`;
	useLayoutEffect(() => {
		const clock = timeCenterRef.current?.offsetWidth ?? 0;
		if (isOpen || (bloomMode !== "status" && bloomMode !== "music") || !clock) {
			if (barFit.width !== 0) setBarFit({ key: "", width: 0 });
			return;
		}
		// offsetWidth, not scrollWidth: an open tooltip card overflows its
		// widget and must not widen the notch.
		const needed = barWidth(
			clock,
			leftWidgetsRef.current?.offsetWidth ?? 0,
			rightWidgetsRef.current?.offsetWidth ?? 0
		);
		if (barFit.key !== barKey || needed > barFit.width) setBarFit({ key: barKey, width: needed });
	});

	const refreshBatteryDetails = useCallback(() => {
		void batteryRefreshRef.current?.();
	}, []);

	// Battery Saver - opens settings (no public API to toggle without admin)
	const openBatterySaverSettings = useCallback(async () => {
		try {
			await invoke("open_battery_saver_settings");
		} catch (e) {
			console.error("Failed to open Battery Saver settings:", e);
		}
	}, []);

	// Brightness change with throttling
	const sendBrightness = useTrailingThrottle((newVal: number) => {
		invoke("set_brightness", { brightness: newVal }).catch(() => {});
	}, 50);

	const handleBrightnessChange = useCallback(
		(newVal: number) => {
			if (currentBrightness > 0) previousBrightness.current = currentBrightness;
			setCurrentBrightness(newVal);
			sendBrightness(newVal);
		},
		[sendBrightness, currentBrightness]
	);
	const toggleBrightnessLevel = () => {
		handleBrightnessChange(currentBrightness > 0 ? 0 : previousBrightness.current);
	};

	// Open system tray (unhide taskbar and invoke Win+B)
	const openSystemTray = useCallback(async (e: React.MouseEvent) => {
		e.stopPropagation();
		try {
			await invoke("open_system_tray");
		} catch (e) {
			console.error("Failed to open system tray:", e);
		}
	}, []);

	const openSettingsWindow = useCallback(async () => {
		try {
			await invoke("open_settings_window");
		} catch (e) {
			console.error("Failed to open settings window:", e);
		}
	}, []);

	// Right-click opens the tile's own view, the same as its › button.
	const handleWifiRightClick = useCallback((e: React.MouseEvent) => {
		e.preventDefault();
		e.stopPropagation();
		setBloomMode("wifi");
	}, []);

	const toggleDockModeSetting = useCallback(
		async (e: React.MouseEvent) => {
			e.stopPropagation();
			const nextMode = dockMode === "fixed" ? "smart" : dockMode === "smart" ? "peek" : "fixed";
			setDockMode(nextMode);
			localStorage.setItem("bloom-dock-mode", nextMode);
			invoke("save_setting", { key: "bloom-dock-mode", value: nextMode }).catch(console.error);
			try {
				await invoke("change_dock_mode", { mode: nextMode });
			} catch (err) {
				console.error("Failed to change dock mode:", err);
			}
		},
		[dockMode]
	);

	const toggleNotchModeSetting = useCallback(
		async (e: React.MouseEvent) => {
			e.stopPropagation();
			const nextMode = notchMode === "fixed" ? "smart" : notchMode === "smart" ? "peek" : "fixed";
			setNotchMode(nextMode);
			localStorage.setItem("bloom-notch-mode", nextMode);
			invoke("save_setting", { key: "bloom-notch-mode", value: nextMode }).catch(console.error);
			try {
				await invoke("change_notch_mode", { mode: nextMode });
			} catch (err) {
				console.error("Failed to change notch mode:", err);
			}
		},
		[notchMode]
	);

	const handleBluetoothRightClick = useCallback((e: React.MouseEvent) => {
		e.preventDefault();
		e.stopPropagation();
		setBloomMode("bluetooth");
	}, []);

	const toggleHome = (e: React.MouseEvent) => {
		e.stopPropagation();
		// The clock opens Home from anywhere, and closes it again.
		if (isOpen && bloomMode === "home") {
			setIsOpen(false);
			setBloomMode(collapsedMode);
		} else {
			openNotch("home");
		}
	};

	// Where a status tooltip card sits and how it slides in, by placement.
	const statusTooltipMotion = (side: "below" | "left" | "right", offset: number) => {
		if (side === "below") {
			return {
				style: { top: `calc(100% + ${offset}px)`, left: "50%" },
				hidden: { opacity: 0, x: "-50%", y: -4 },
				shown: { opacity: 1, x: "-50%", y: 0 }
			};
		}
		// Top-aligned with the widget rather than centered on it: the widgets
		// sit near the top of the screen, which would cut a centered card off.
		const nudge = side === "right" ? -4 : 4;
		return {
			style: { top: -8, [side === "right" ? "left" : "right"]: `calc(100% + ${offset}px)` },
			hidden: { opacity: 0, x: nudge, y: 0 },
			shown: { opacity: 1, x: 0, y: 0 }
		};
	};

	// A status widget with its tooltip card, which hangs outside the pill.
	const statusWidget = (
		id: string,
		tooltip: string,
		content: React.ReactNode,
		onEnter?: () => void
	) => (
		<div
			className="passive-feature"
			key={id}
			onMouseEnter={(e) => {
				onEnter?.();
				showStatusTooltip(id, e.currentTarget);
			}}
			onMouseLeave={hideStatusTooltip}
		>
			{content}
			<AnimatePresence>
				{statusTooltip?.id === id &&
					(() => {
						const placed = statusTooltipMotion(statusTooltip.side, statusTooltip.offset);
						return (
							<motion.div
								className="status-tooltip"
								style={placed.style}
								initial={placed.hidden}
								animate={placed.shown}
								exit={placed.hidden}
								transition={{ duration: 0.15 }}
							>
								{tooltip}
							</motion.div>
						);
					})()}
			</AnimatePresence>
		</div>
	);

	// Minutes when little is left, the percentage when chosen, else the icon alone.
	const batteryText =
		batteryLow && batterySecondsLeft
			? `${Math.max(1, Math.round(batterySecondsLeft / 60))}m`
			: barShows("percent")
				? `${batteryLevel}%`
				: "";
	// Render a status widget by ID
	const renderStatusWidget = (id: string) => {
		switch (id) {
			case "weather":
				if (!barShows("weather") || temperature === null) return null;
				return statusWidget(
					"weather",
					cityName ? `${weatherCondition} — ${cityName}` : weatherCondition,
					<>
						<WeatherIcon size={12} strokeWidth={2.2} />
						<span className="label">
							{temperature}°{tempUnit === "fahrenheit" ? "F" : "C"}
						</span>
					</>
				);
			case "battery":
				if (!batteryMeasured) return null;
				return statusWidget(
					"battery",
					batteryTooltip(
						batteryDetails,
						{ level: batteryLevel, charging: isCharging },
						batterySaverEnabled
					),
					<>
						{(batteryText || batteryCritical) && <span className="label">{batteryText}</span>}
						<BatteryIcon
							charging={isCharging}
							level={batteryLevel}
							threshold={lowBatteryThreshold}
						/>
					</>,
					refreshBatteryDetails
				);
			default:
				return null;
		}
	};

	// Right-click menus of the bar items, one at a time, inside the Notch.
	const [barMenu, setBarMenu] = useState<BarMenu>("clock");
	const closeBarMenu = () => {
		setIsOpen(false);
		setBloomMode(collapsedMode);
	};
	const openBarMenu = (kind: BarMenu) => {
		if (bloomMode === "announcement") return;
		if (isOpen && bloomMode === "menu" && barMenu === kind) return closeBarMenu();
		setBarMenu(kind);
		setIsOpen(true);
		setBloomMode("menu");
		// Escape and a click in another window reach the menu only with focus.
		void getCurrentWebviewWindow()
			.setFocus()
			.catch(() => {});
	};
	const openSetting = (id: string) => void invoke("open_setting", { id }).catch(console.error);
	// Saved one after the other; every window follows the change by itself.
	const saveSettings = async (changes: [string, string][]) => {
		try {
			for (const [key, value] of changes) await invoke("save_setting", { key, value });
		} catch (error) {
			console.error("Saving from the Notch menu failed:", error);
		}
	};
	const hideFromBar = (name: string, key: string, hidden: string, shown: string) => {
		void saveSettings([[key, hidden]]);
		showNotice({
			id: "hidden",
			tone: "plain",
			icon: "check",
			text: `${name} hidden`,
			action: {
				label: "Undo",
				run: () => {
					dismissNotice("hidden");
					void saveSettings([[key, shown]]);
				}
			}
		});
	};
	const barWith = (item: BarItem, show: "off" | "always") =>
		JSON.stringify({ ...barItems, [item]: show });
	const hideItem = (name: string, item: BarItem) => ({
		label: "Hide from Notch",
		run: () => hideFromBar(name, BAR_KEY, barWith(item, "off"), JSON.stringify(barItems))
	});
	// Written in full: someone who followed Windows keeps the other two units.
	const saveUnits = (change: Partial<typeof units>) => {
		const next = { ...units, ...change };
		void saveSettings([
			[UNITS_KEY, "windows"],
			["bloom-time-format-24h", String(next.clock24h)],
			["bloom-calendar-monday-first", String(next.firstDay === 1)],
			["bloom-temp-unit", next.fahrenheit ? "fahrenheit" : "celsius"],
			[UNITS_KEY, "custom"]
		]);
	};
	const dimScreen = () => {
		const before = currentBrightness;
		handleBrightnessChange(DIMMED);
		showNotice({
			id: "dim",
			tone: "plain",
			icon: "check",
			text: `Screen dimmed to ${DIMMED}%`,
			action: {
				label: "Undo",
				run: () => {
					dismissNotice("dim");
					handleBrightnessChange(before);
				}
			}
		});
	};
	const layoutName = (label: string) =>
		label === "AR" ? "Arabic" : label === "EN" ? "English" : label;

	/** Null when the item has just gone, such as a song that ended. */
	const barMenuContent = (kind: BarMenu): NotchMenuContent | null => {
		switch (kind) {
			case "battery": {
				if (!batteryMeasured) return null;
				const secondsLeft = batteryDetails?.seconds_left;
				const state = isCharging
					? "charging"
					: batteryDetails?.plugged_in
						? "plugged in"
						: secondsLeft
							? `${formatDuration(secondsLeft)} left`
							: "on battery";
				// Windows lets no app turn Battery saver on, so its settings open.
				const saver = batteryLow || batterySaverEnabled || currentBrightness <= DIMMED;
				return {
					title: "Battery",
					detail: `${batteryLevel}%, ${state}`,
					primary: saver
						? {
								icon: Leaf,
								label: "Battery saver in Windows settings",
								run: () => void openBatterySaverSettings()
							}
						: { icon: Sun, label: "Dim screen to save power", run: dimScreen },
					rows: [
						{
							label: "Show percentage",
							checked: barItems.percent !== "off",
							stays: true,
							run: () =>
								void saveSettings([
									[BAR_KEY, barWith("percent", barItems.percent === "off" ? "always" : "off")]
								])
						},
						{
							label:
								batteryAlert === "level"
									? `Alert at ${lowBatteryThreshold}%`
									: "Alert 20 min before empty",
							checked: batteryAlert !== "off",
							stays: true,
							run: () =>
								void saveSettings([
									["bloom-battery-alert", batteryAlert === "off" ? "time" : "off"]
								])
						}
					],
					setting: "battery"
				};
			}
			case "timer": {
				if (!timer.timer) return null;
				const sound = {
					label: "Sound when done",
					checked: settingsTimerSoundEnabled,
					stays: true,
					run: () =>
						void saveSettings([["bloom-timer-sound-enabled", String(!settingsTimerSoundEnabled)]])
				};
				return {
					title: timer.timer.name || "Timer",
					detail: <MenuTime timer={timer} />,
					primary: timer.done
						? { icon: Plus, label: "5 more minutes", run: timer.fiveMore }
						: { icon: Plus, label: "Add 5 min", stays: true, run: () => timer.addMinutes(5) },
					rows: timer.done
						? [sound, { label: "Done", run: timer.clear }]
						: [
								{
									label: timer.timer.endsAt === null ? "Resume" : "Pause",
									stays: true,
									run: timer.toggle
								},
								sound,
								{ label: "Stop timer", run: timer.clear }
							],
					setting: "timer-sound"
				};
			}
			case "stopwatch": {
				if (!timer.stopwatch) return null;
				const running = timer.stopwatch.startedAt !== null;
				return {
					title: "Stopwatch",
					detail: <MenuTime timer={timer} />,
					primary: running
						? { icon: Flag, label: "New lap", run: timer.lap }
						: { icon: Play, label: "Resume", stays: true, run: timer.toggle },
					rows: [
						...(running ? [{ label: "Pause", stays: true, run: timer.toggle }] : []),
						...(timer.stopwatch.laps.length > 0 ? [{ label: "Copy laps", run: copyLaps }] : []),
						{ label: "Stop and clear", run: timer.clear }
					],
					setting: "bar"
				};
			}
			case "music": {
				if (!settingsMusicModeEnabled || !mediaInfo.has_media) return null;
				const source = mediaInfo.source_name || "player";
				return {
					title: mediaInfo.title || "Music",
					detail: mediaInfo.source_name || mediaInfo.artist,
					primary: {
						icon: isPlaying ? Pause : Play,
						label: isPlaying ? "Pause" : "Play",
						stays: true,
						run: togglePlayPause
					},
					rows: [
						{ label: "Open player", run: () => openNotch("music") },
						{ label: `Open ${source}`, run: () => mediaCommand("open_media_source_app") },
						...(settingsMusicCompactNotch
							? [
									{
										label: "Hide from Notch",
										run: () => hideFromBar("Music", "bloom-music-compact-notch", "false", "true")
									}
								]
							: [])
					],
					setting: "music"
				};
			}
			case "weather":
				if (temperature === null) return null;
				return {
					title: cityName || "Weather",
					detail: `${temperature}°${tempUnit === "fahrenheit" ? "F" : "C"}, ${weatherCondition}`,
					primary: { icon: Search, label: "Change city", run: () => openSetting("city") },
					rows: [
						{
							label: "Use °F",
							checked: units.fahrenheit,
							stays: true,
							run: () => saveUnits({ fahrenheit: !units.fahrenheit })
						},
						hideItem("Weather", "weather")
					],
					setting: "bar"
				};
			case "keyboard": {
				const at = keyboardLayouts.findIndex((layout) => layout.active);
				const others = [
					...keyboardLayouts.slice(at + 1),
					...keyboardLayouts.slice(0, Math.max(0, at))
				].slice(0, 5);
				const choose = (layout: { id: string; label: string }) => ({
					label: `Switch to ${layoutName(layout.label)}`,
					run: () => void invoke("select_keyboard_layout", { id: layout.id }).catch(console.error)
				});
				return {
					title: "Keyboard",
					detail: layoutName(keyboardLayouts[at]?.label ?? "EN"),
					primary: others[0] && { icon: Languages, ...choose(others[0]) },
					rows: [...others.slice(1).map(choose), hideItem("Keyboard language", "keyboard")],
					setting: "bar"
				};
			}
			case "clock":
				return {
					title: new Date().toLocaleDateString("en-US", {
						weekday: "long",
						month: "short",
						day: "numeric"
					}),
					detail: time,
					primary: {
						icon: Timer,
						label: "Start 25 min timer",
						run: () => startTimer(25 * MINUTE)
					},
					rows: [
						{
							label: "Start stopwatch",
							run: () => {
								timer.startStopwatch();
								openNotch("timer");
							}
						},
						{
							label: "24-hour time",
							checked: units.clock24h,
							stays: true,
							run: () => saveUnits({ clock24h: !units.clock24h })
						}
					],
					setting: "units"
				};
			case "bluetooth":
				return {
					title: "Bluetooth",
					detail: !bluetoothEnabled
						? "Off"
						: btConnectedNames.length === 1
							? btConnectedNames[0]
							: `${btConnectedNames.length} connected`,
					primary: {
						icon: Bluetooth,
						label: "Show devices",
						run: () => {
							setIsOpen(true);
							setBloomMode("bluetooth");
						}
					},
					rows: [
						{
							label: bluetoothEnabled ? "Turn Bluetooth off" : "Turn Bluetooth on",
							run: () => void toggleBluetooth()
						},
						hideItem("Bluetooth", "bluetooth")
					],
					setting: "bar"
				};
		}
	};
	const menuContent = bloomMode === "menu" ? barMenuContent(barMenu) : null;
	const menuGone = bloomMode === "menu" && menuContent === null;
	useEffect(() => {
		if (menuGone) closeBarMenu();
		// eslint-disable-next-line react-hooks/exhaustive-deps
	}, [menuGone]);

	const isCalendarMode = bloomMode === "calendar";
	const isMusicMode = mediaInfo.has_media && bloomMode === "music" && settingsMusicModeEnabled;
	const closedBar = !isOpen && (bloomMode === "status" || bloomMode === "music");
	const showTimerDone = closedBar && timer.done;
	// News steps aside for the pointer, unless it has a button to press.
	const shownNotice =
		notice && closedBar && !showTimerDone && (!isHovered || notice.action) ? notice : null;
	const tone = showTimerDone
		? "good"
		: shownNotice
			? shownNotice.tone
			: bloomMode === "device" && deviceAlert?.connected
				? "good"
				: closedBar && batteryCritical
					? "danger"
					: "plain";
	// With the compact music display off, a session is still reachable on hover.
	const musicOnHover =
		closedBar &&
		isHovered &&
		!timerActive &&
		!musicActivity &&
		settingsMusicModeEnabled &&
		mediaInfo.has_media;

	const showBarBattery = barShows("battery") && batteryMeasured;
	const showBarBluetooth = barShows("bluetooth") && bluetoothEnabled && btConnectedNames.length > 0;
	// Without what joins on hover, so the hidden strip keeps one width.
	const restingWidth = restingBarWidth({
		clock24h: units.clock24h,
		left:
			barLeft !== "weather"
				? barLeft
				: barItems.weather === "always" && temperature !== null
					? "weather"
					: "none",
		keyboard: barItems.keyboard === "always",
		battery: barItems.battery === "always" && batteryMeasured,
		batteryText: (batteryLow && !!batterySecondsLeft) || barItems.percent === "always",
		bluetooth: barItems.bluetooth === "always" && bluetoothEnabled && btConnectedNames.length > 0
	});

	// Calculate width dynamically based on enabled features
	const getDynamicWidth = () => {
		if (bloomMode === "announcement" && announcement && !announcementDismissed) return 380;
		if (bloomMode === "device" && deviceAlert) return 330;
		if (bloomMode === "home") return HOME_WIDTH;
		if (bloomMode === "menu") return Math.max(MENU_WIDTH, restingWidth);
		if (isCalendarMode) return 480;
		if (bloomMode === "shelf") return 380;
		if (bloomMode === "command-center" && isOpen) return COMMAND_CENTER_WIDTH;
		if (bloomMode === "wifi" || bloomMode === "bluetooth") return COMMAND_CENTER_WIDTH;
		if (bloomMode === "devices") return 350;
		if (isOpen && (bloomMode === "timer" || isMusicMode)) return 360;
		if (showTimerDone) return 340;
		if (shownNotice) return noticeWidth(shownNotice);
		// A little room on hover shows the notch has noticed the pointer.
		return Math.max(restingWidth, barFit.width) + (isHovered ? 20 : 0);
	};

	// The hidden reveal strip uses the collapsed mode, never an open panel or a spring frame.
	const naturalMusic = collapsedMode === "music";
	const naturalWidth =
		bloomMode === "announcement" && announcement && !announcementDismissed
			? 380
			: bloomMode === "device" && deviceAlert
				? 330 * notchWidths.device
				: timer.done
					? 340
					: restingWidth * (naturalMusic ? notchWidths.music : notchWidths.resting);
	naturalActivation.current = () =>
		activationReport(
			naturalWidth * scale,
			isReady && isVisible,
			`${notchMode}:${naturalMusic ? "music" : "status"}`
		);
	useLayoutEffect(() => {
		reportNotchRect.current();
	}, [naturalWidth, scale, notchMode, isReady, isVisible]);
	// The capsule comes, goes and changes size on its own beside a still pill.
	useLayoutEffect(() => {
		reportNotchRect.current();
	}, [showShelfBubble, shelf.slots]);
	useEffect(() => {
		const pending = listen("activation-geometry-invalidated", () => {
			activationSignature.current = "";
			reportNotchRect.current();
		});
		return () => {
			pending.then((unlisten) => unlisten());
		};
	}, []);

	const notchPage = isOpen && !shelf.menu ? asNotchPage(bloomMode) : null;
	const navHeight = notchPage ? NOTCH_NAV_HEIGHT : 0;
	const getDynamicHeight = () => {
		if (!isExpanded || !isVisible || isHidden) {
			return isImpacted ? 28.9 : 44.2;
		}
		// Announcement card: body is line-clamped, so a fixed size fits both cases.
		if (bloomMode === "announcement" && announcement && !announcementDismissed) {
			return announcement.url ? 168 : 148;
		}
		// Device alert: the drawing, with room for its motion.
		if (bloomMode === "device" && deviceAlert) return 76;
		if (bloomMode === "home") return HOME_HEIGHT + navHeight;
		if (menuContent) return menuHeight(menuContent.rows.length, !!menuContent.primary);
		// Sized to the calendar's week-row count plus the timer's fixed content.
		if (bloomMode === "calendar")
			return 112 + calendarRows(calendarMonth, units.firstDay) * 30 + navHeight;
		// The Shelf opens on its mode alone: a drag has no cursor hover.
		if (bloomMode === "shelf") {
			return 36 + shelfHeight(shelf) + navHeight;
		}
		if (bloomMode === "command-center") return isOpen ? 230 + navHeight : 36;
		if (bloomMode === "devices") {
			return devicesPanelHeight + navHeight;
		}
		if (bloomMode === "wifi" || bloomMode === "bluetooth") return 300;
		if (showTimerDone) return 92;
		if (bloomMode === "status") return 36;
		if (isMusicMode && isOpen) return (mediaInfo.duration_ms ?? 0) > 0 ? 242 : 218;
		if (bloomMode === "timer" && isOpen) {
			const laps = timer.stopwatch?.laps.length ?? 0;
			return 216 + (laps > 0 ? 10 + Math.min(4, laps) * 28 : 0);
		}
		return 36;
	};

	const cardScale =
		isOpen && (NOTCH_CARDS as string[]).includes(bloomMode)
			? fittingScale(
					notchCardScales[bloomMode as NotchCard],
					getDynamicHeight(),
					BAR_HEIGHT + navHeight
				)
			: 1;
	// The clock row and the page icons keep one size and place whatever the
	// page's own size is, so only what is under them moves and grows. Pages are
	// laid out from the clock row; this is how much further down they start.
	const pageTop = (BAR_HEIGHT + navHeight) / cardScale;
	const fixedZoom = { zoom: 1 / cardScale };
	const pageShift = { "--page-shift": `${pageTop - BAR_HEIGHT}px` } as React.CSSProperties;

	// The pill's target geometry: the animation springs toward it, and the
	// window region below is cut from it, so the region is already at the
	// final size while the pill animates.
	const pillTargetY = !isReady ? 250 : isVisible ? (isHidden ? -100 : 0) : -150;
	const notchWidthFactor =
		showTimerDone || shownNotice || (isOpen && isMusicMode)
			? 1
			: bloomMode === "device"
				? notchWidths.device
				: isMusicMode
					? notchWidths.music
					: bloomMode === "status"
						? notchWidths.resting
						: 1;
	const pillTargetWidth = !isReady
		? 34
		: isExpanded && isVisible && !isHidden
			? getDynamicWidth() * notchWidthFactor
			: isImpacted
				? 39.1
				: 30.6;
	const pillTargetHeight = !isReady
		? 34
		: getDynamicHeight() + pageTop - (BAR_HEIGHT + navHeight);
	// Shadow and the edge flares beside the pill.
	pillTargetRef.current = notchPillBox(
		window.innerWidth,
		scale * cardScale,
		pillTargetY,
		pillTargetWidth,
		pillTargetHeight,
		isSecondaryNotch ? 13 : 24
	);

	// Clip the notch window to what it draws (see window_region.rs): outside
	// these rectangles the window takes no clicks, whatever its click-through
	// state. Sent after every render, but only when the region changes.
	useEffect(() => {
		if (isNotchWindow) updateNotchRegion();
	});

	const activity =
		barLeft === "timer" || barLeft === "stopwatch" ? (
			<TimeItem timer={timer} controls={isHovered && !isOpen} onOpen={() => openNotch("timer")} />
		) : barLeft === "music" || musicOnHover ? (
			<MusicItem
				title={mediaInfo.title}
				art={settingsAlbumArtEnabled ? albumArtUrl : null}
				playing={isPlaying}
				controls={isHovered && !isOpen}
				volume={volumeShown ? Math.round(displayVolume * 100) : null}
				bars={
					settingsVisualizerEnabled && isPlaying ? (
						<Visualizer isPlaying bars={3} height={12} />
					) : null
				}
				onOpen={() => openNotch("music")}
				onPlayPause={togglePlayPause}
				onNext={skipNext}
				onPrevious={skipPrevious}
				onWheel={turnVolume}
			/>
		) : null;
	// Says which item a right click is on, its small buttons included.
	const barItem = (kind: BarMenu, item: React.ReactNode) => (
		<div className="bar-kind" data-bar={kind}>
			{item}
		</div>
	);
	const bar = (
		<NotchBar
			leftRef={leftWidgetsRef}
			clockRef={timeCenterRef}
			rightRef={rightWidgetsRef}
			left={
				activity
					? barItem(barLeft === "weather" ? "music" : barLeft, activity)
					: barItem("weather", renderStatusWidget("weather"))
			}
			clock={barItem(
				"clock",
				<>
					<ClockItem time={time} onOpen={toggleHome} />
					{updateAvailable && showUpdateIndicator && <div className="update-dot" />}
				</>
			)}
			right={
				<>
					{showBarBluetooth &&
						barItem(
							"bluetooth",
							<span
								className="bar-item bar-bluetooth"
								aria-label={`Bluetooth connected: ${btConnectedNames.join(", ")}`}
							>
								<BluetoothIcon />
							</span>
						)}
					{showKeyboard &&
						barItem(
							"keyboard",
							<LanguageItem
								label={keyboardLayouts.find((layout) => layout.active)?.label ?? "EN"}
								onOpen={() => {
									if (!isOpen || bloomMode === "menu") openNotch(openingPanel());
									setKeyboardMenuOpen((open) => !open);
								}}
							/>
						)}
					{showBarBattery &&
						barItem(
							"battery",
							<div
								className={`bar-battery ${batteryLow ? "low" : ""}`}
								aria-label={`Computer battery ${batteryLevel}%, ${isCharging ? "charging" : "not charging"}`}
							>
								{renderStatusWidget("battery")}
							</div>
						)}
				</>
			}
		/>
	);

	const screenRadius = radii.screen;
	const leftCornerClip = `path("M 0 0 L ${screenRadius} 0 C ${screenRadius / 2} 0, 0 ${screenRadius / 2}, 0 ${screenRadius} Z")`;
	const rightCornerClip = `path("M ${screenRadius} 0 L 0 0 C ${screenRadius / 2} 0, ${screenRadius} ${screenRadius / 2}, ${screenRadius} ${screenRadius} Z")`;
	return (
		<div
			className="screen"
			style={
				{
					overflow: "hidden",
					"--notch-radius": `${radii.notch}px`,
					"--notch-card-radius": `${radii.card}px`
				} as React.CSSProperties
			}
		>
			{/* Screen Corners (Top) */}
			<AnimatePresence>
				{isVisible && !fullscreenActive && settingsCornersEnabled && (
					<>
						<motion.div
							className="screen-corner top-left"
							style={{ width: screenRadius, height: screenRadius, clipPath: leftCornerClip }}
							initial={{ opacity: 0 }}
							animate={{ opacity: 1, filter: "blur(0px)" }}
							exit={{ opacity: 0, filter: "blur(10px)" }}
						/>
						<motion.div
							className="screen-corner top-right"
							style={{ width: screenRadius, height: screenRadius, clipPath: rightCornerClip }}
							initial={{ opacity: 0 }}
							animate={{ opacity: 1, filter: "blur(0px)" }}
							exit={{ opacity: 0, filter: "blur(10px)" }}
						/>
					</>
				)}
			</AnimatePresence>

			<div
				style={{
					zoom: scale,
					width: "100%",
					display: "flex",
					justifyContent: "center",
					position: "relative"
				}}
			>
				<DeviceArtDefs />
				<motion.div
					ref={bloomRef}
					className={`bloom tone-${tone} ${windowLabel === "main" ? "primary-notch" : ""} ${isHovered ? "expanded" : ""} ${isImpacted ? "is-impacted" : ""} ${isDragHovering ? "drag-hover" : ""}`}
					onMouseEnter={() => setIsNotchHovered(true)}
					onMouseLeave={() => setIsNotchHovered(false)}
					onWheel={handleWheel}
					initial={{
						y: 250,
						width: 30.6,
						height: 44.2,
						borderTopLeftRadius: radii.notch,
						borderTopRightRadius: radii.notch,
						borderBottomLeftRadius: radii.notch,
						borderBottomRightRadius: radii.notch,
						scaleX: 1,
						scaleY: 1,
						opacity: 0
					}}
					animate={{
						y: pillTargetY,
						width: pillTargetWidth,
						height: pillTargetHeight,
						opacity: isVisible ? 1 : 0,
						scaleX: 1,
						scaleY: 1,
						borderTopLeftRadius: isImpacted ? 0 : radii.notch,
						borderTopRightRadius: isImpacted ? 0 : radii.notch,
						borderBottomLeftRadius: isOpen ? radii.card : radii.notch,
						borderBottomRightRadius: isOpen ? radii.card : radii.notch,
						filter: isVisible ? "blur(0px)" : "blur(8px)",
						pointerEvents: isVisible ? "auto" : "none"
					}}
					onClick={(e) => {
						e.stopPropagation();
						if (!isOpen) openNotch(openingPanel());
						else if (bloomMode === "menu") closeBarMenu();
					}}
					onHoverStart={() => {
						releaseDeferredRef.current = false;
						setIsHovered(true);
						// Hovering the shelf cancels its post-drop auto-close.
						if (bloomMode === "shelf") clearShelfCollapse();
					}}
					onHoverEnd={releaseNotchHover}
					onContextMenu={(e) => {
						// A bar item opens its own menu, on an open page too; the empty bar
						// goes to where the Notch's own behaviour is set.
						const item = (e.target as Element).closest<HTMLElement>("[data-bar]");
						if (item) openBarMenu(item.dataset.bar as BarMenu);
						else if (closedBar) openSetting("notch-show");
					}}
					style={{ originY: 0, zoom: cardScale }}
					transition={{
						width: { type: "spring", stiffness: 400, damping: 31 },
						height: { type: "spring", stiffness: 450, damping: 29 },
						y: { type: "spring", stiffness: 550, damping: 45, mass: 0.8, restDelta: 0.001 },
						opacity: { duration: 0.2 },
						borderTopLeftRadius: { type: "spring", stiffness: 1000, damping: 40 },
						borderTopRightRadius: { type: "spring", stiffness: 1000, damping: 40 },
						borderBottomLeftRadius: { type: "spring", stiffness: 1000, damping: 40 },
						borderBottomRightRadius: { type: "spring", stiffness: 1000, damping: 40 },
						default: { type: "spring", stiffness: 500, damping: 30, mass: 1 }
					}}
				>
					<EdgeSurface edge="top" flares={isImpacted} reflective={edgeShineEnabled} />
					{keyboardMenuOpen && (
						<div className="keyboard-layout-menu" onClick={(event) => event.stopPropagation()}>
							{keyboardLayouts.map((layout) => (
								<button
									key={layout.id}
									type="button"
									className={layout.active ? "active" : ""}
									onClick={() => {
										void invoke("select_keyboard_layout", { id: layout.id })
											.then(() => setKeyboardMenuOpen(false))
											.catch(() => {});
									}}
								>
									{layout.label}
									{layout.active ? " ✓" : ""}
								</button>
							))}
						</div>
					)}
					<AnimatePresence mode="wait">
						{isExpanded && (
							<motion.div
								key="bloom-content"
								initial={{ opacity: 0 }}
								animate={{ opacity: 1 }}
								exit={{ opacity: 0 }}
								transition={{ duration: 0.1 }}
								style={{
									width: "100%",
									height: "100%",
									display: "flex",
									flexDirection: "column",
									alignItems: "center",
									position: "relative",
									borderRadius: "inherit"
								}}
							>
								<div
									className="main-row"
									// A device alert covers the whole pill.
									style={{
										...fixedZoom,
										visibility:
											bloomMode === "device" || deviceAlertOnScreen ? "hidden" : undefined
									}}
								>
									{showTimerDone ? (
										<TimerDone timer={timer} />
									) : shownNotice ? (
										<NoticeLine notice={shownNotice} />
									) : (
										bar
									)}
								</div>

								{isOpen && isMusicMode && (
									<div className="notch-page" style={pageShift}>
										<MusicPlayer
											media={mediaInfo}
											art={settingsAlbumArtEnabled ? albumArtUrl : null}
											volume={Math.round(displayVolume * 100)}
											onPlayPause={togglePlayPause}
											onNext={skipNext}
											onPrevious={skipPrevious}
											onSeek={seekMedia}
											onVolume={(next) => handleVolumeChange(next / 100)}
											onVolumeWheel={turnVolume}
											onMute={toggleVolumeLevel}
											onSwitchSource={() => mediaCommand("media_switch_source")}
											onOpenSource={() => mediaCommand("open_media_source_app")}
										/>
									</div>
								)}
								{isOpen && bloomMode === "timer" && (
									<div className="timer-view">
										<TimerPanel
											key={timer.stopwatch ? "stopwatch" : "timer"}
											timer={timer}
											use24h={units.clock24h}
											onPinChange={setNotchPinned}
											onCopyLaps={copyLaps}
										/>
									</div>
								)}

								{menuContent && (
									<NotchMenu
										kind={barMenu}
										content={menuContent}
										onClose={closeBarMenu}
										onSettings={openSetting}
									/>
								)}

								{notchPage && (
									<NotchNav
										pages={notchPages}
										current={notchPage}
										style={fixedZoom}
										onOpen={showPage}
									/>
								)}

								{/* Home: what is running now, opened by the clock */}
								<AnimatePresence>
									{bloomMode === "home" && (
										<motion.div
											key="home-view"
											className="notch-page"
											style={pageShift}
											initial={{ opacity: 0 }}
											animate={{ opacity: 1 }}
											exit={{ opacity: 0, transition: { duration: 0.1 } }}
											transition={{ duration: 0.15 }}
										>
											<NotchHome
												music={
													settingsMusicModeEnabled && mediaInfo.has_media
														? {
																title: mediaInfo.title,
																artist: mediaInfo.artist,
																art: settingsAlbumArtEnabled ? albumArtUrl : null,
																playing: isPlaying
															}
														: null
												}
												timer={timer}
												use24h={units.clock24h}
												files={allEntries(shelf.slots).map((entry) => ({
													id: entry.id,
													name: entry.name,
													text: entry.type === "text",
													thumb: entry.path ? shelf.previews[entry.path]?.thumb : undefined,
													folder: !!(entry.path && shelf.previews[entry.path]?.folder)
												}))}
												onMusic={() => openNotch("music")}
												onPlayPause={togglePlayPause}
												onTimer={() => openNotch("timer")}
												onStartTimer={startTimer}
												onShelf={() => openNotch("shelf")}
											/>
										</motion.div>
									)}
								</AnimatePresence>

								{/* Wi-Fi networks, opened from the controls panel's Wi-Fi tile */}
								<AnimatePresence>
									{bloomMode === "wifi" && (
										<motion.div
											key="wifi-view"
											initial={{ opacity: 0 }}
											animate={{ opacity: 1 }}
											exit={{ opacity: 0, filter: "blur(4px)", transition: { duration: 0.1 } }}
											transition={{ type: "spring", stiffness: 400, damping: 30 }}
										>
											<WifiPanel
												enabled={wifiEnabled}
												onToggle={toggleWifi}
												onBack={() => setBloomMode("command-center")}
												onPinChange={setNotchPinned}
											/>
										</motion.div>
									)}
								</AnimatePresence>

								{/* Bluetooth devices, opened from the controls panel's Bluetooth tile */}
								<AnimatePresence>
									{bloomMode === "bluetooth" && (
										<motion.div
											key="bluetooth-view"
											initial={{ opacity: 0 }}
											animate={{ opacity: 1 }}
											exit={{ opacity: 0, filter: "blur(4px)", transition: { duration: 0.1 } }}
											transition={{ type: "spring", stiffness: 400, damping: 30 }}
										>
											<BluetoothPanel
												enabled={bluetoothEnabled}
												onToggle={toggleBluetooth}
												onBack={() => setBloomMode("command-center")}
												onPinChange={setNotchPinned}
											/>
										</motion.div>
									)}
								</AnimatePresence>

								{/* Connected devices: everything connected, with its battery, by priority */}
								<AnimatePresence>
									{bloomMode === "devices" && (
										<motion.div
											key="devices-view"
											className="notch-page"
											style={pageShift}
											initial={{ opacity: 0 }}
											animate={{ opacity: 1 }}
											exit={{ opacity: 0, filter: "blur(4px)", transition: { duration: 0.1 } }}
											transition={{ type: "spring", stiffness: 400, damping: 30 }}
										>
											<ConnectedDevicesPanel
												data={connectedDevices}
												height={devicesPanelHeight}
												buds={budsById}
												lowThreshold={lowBatteryThreshold}
												onContentHeight={setDevicesContentHeight}
											/>
										</motion.div>
									)}
								</AnimatePresence>

								{/* Command Center Panel */}
								<AnimatePresence>
									{bloomMode === "command-center" && (
										<motion.div
											className="command-center-content-minimal"
											style={pageShift}
											onClick={(e) => e.stopPropagation()}
											initial={{ opacity: 0 }}
											animate={{ opacity: 1 }}
											exit={{ opacity: 0, filter: "blur(4px)", transition: { duration: 0.1 } }}
											transition={{ type: "spring", stiffness: 400, damping: 30 }}
										>
											{/* Pills Grid */}
											<div className="cc-pills-grid">
												{/* Wi-Fi Pill */}
												<div
													className={`cc-pill-tile ${wifiEnabled ? "active" : ""}`}
													onClick={(e) => {
														e.stopPropagation();
														toggleWifi();
													}}
													onContextMenu={handleWifiRightClick}
													title="Left-click to toggle, Right-click for networks"
												>
													<div className="cc-pill-icon-wrapper">
														<WifiIcon enabled={wifiEnabled} connected={wifiConnected} />
													</div>
													<div className="cc-pill-info">
														<span className="cc-pill-title">Wi-Fi</span>
														<span
															className="cc-pill-status"
															dir="auto"
															title={wifiStatus?.ssid || undefined}
														>
															{wifiStatus === null
																? "…"
																: !wifiEnabled
																	? "Off"
																	: wifiConnected
																		? (wifiStatus?.ssid ?? "Connected")
																		: "Not connected"}
														</span>
													</div>
													<button
														className="cc-pill-more"
														aria-label="Wi-Fi networks"
														title="Wi-Fi networks"
														onClick={(e) => {
															e.stopPropagation();
															setBloomMode("wifi");
														}}
													>
														<ChevronRight />
													</button>
												</div>

												{/* Dock Mode Pill */}
												<div
													className={`cc-pill-tile ${dockMode === "fixed" ? "active" : ""}`}
													onClick={toggleDockModeSetting}
													title="Cycle dock mode: Fixed / Smart / Peek"
												>
													<div className="cc-pill-icon-wrapper">
														<DockIcon />
													</div>
													<div className="cc-pill-info">
														<span className="cc-pill-title">Dock Mode</span>
														<span className="cc-pill-status">
															{dockMode === "fixed"
																? "Fixed"
																: dockMode === "smart"
																	? "Smart"
																	: "Peek"}
														</span>
													</div>
												</div>

												{/* Bluetooth Pill */}
												<div
													className={`cc-pill-tile ${bluetoothEnabled ? "active" : ""}`}
													onClick={(e) => {
														e.stopPropagation();
														toggleBluetooth();
													}}
													onContextMenu={handleBluetoothRightClick}
													title="Left-click to toggle, Right-click for devices"
												>
													<div className="cc-pill-icon-wrapper">
														<BluetoothIcon />
													</div>
													<div className="cc-pill-info">
														<span className="cc-pill-title">Bluetooth</span>
														<span
															className="cc-pill-status"
															dir="auto"
															title={btConnectedNames.join(", ") || undefined}
														>
															{!bluetoothEnabled
																? "Off"
																: btConnectedNames.length === 1
																	? btConnectedNames[0]
																	: btConnectedNames.length > 1
																		? `${btConnectedNames.length} connected`
																		: "On"}
														</span>
													</div>
													<button
														className="cc-pill-more"
														aria-label="Bluetooth devices"
														title="Bluetooth devices"
														onClick={(e) => {
															e.stopPropagation();
															setBloomMode("bluetooth");
														}}
													>
														<ChevronRight />
													</button>
												</div>

												{/* Notch Mode Pill */}
												<div
													className={`cc-pill-tile ${notchMode === "fixed" ? "active" : ""}`}
													onClick={toggleNotchModeSetting}
													title="Cycle notch mode: Fixed / Smart / Peek"
												>
													<div className="cc-pill-icon-wrapper">
														<NotchIcon />
													</div>
													<div className="cc-pill-info">
														<span className="cc-pill-title">Notch Mode</span>
														<span className="cc-pill-status">
															{notchMode === "fixed"
																? "Fixed"
																: notchMode === "smart"
																	? "Smart"
																	: "Peek"}
														</span>
													</div>
												</div>
											</div>

											{/* Circular Actions Row */}
											<div className="cc-circular-actions-row">
												<button
													className="cc-circular-btn"
													onClick={(e) => {
														e.stopPropagation();
														invoke("open_app", { appName: "ms-settings:notifications" }).catch(
															console.error
														);
													}}
													title="Do Not Disturb — Open Windows notification settings"
												>
													<MoonIcon />
												</button>
												<button
													className={`cc-circular-btn ${batterySaverEnabled ? "active" : ""}`}
													onClick={(e) => {
														e.stopPropagation();
														openBatterySaverSettings();
													}}
													title={`Energy Saver: ${batterySaverEnabled ? "On" : "Off"} — Click to open Settings`}
												>
													<BatterySaverIcon />
												</button>
												<button
													className="cc-circular-btn"
													onClick={(e) => {
														e.stopPropagation();
														openSystemTray(e);
													}}
													title="System Tray"
												>
													<TrayIcon />
												</button>
												<button
													className="cc-circular-btn"
													onClick={(e) => {
														e.stopPropagation();
														invoke("open_notification_center");
													}}
													title="Notification Center"
												>
													<BellIcon />
												</button>
												<NotchClipboardAction />
												<button
													className="cc-circular-btn"
													onClick={(e) => {
														e.stopPropagation();
														openSettingsWindow();
													}}
													title="Bloom Settings"
												>
													<SettingsIcon />
												</button>
												<button
													className="cc-circular-btn"
													onClick={(e) => {
														e.stopPropagation();
														invoke("restart_bloom");
													}}
													title="Restart Bloom"
												>
													<ReloadIcon />
												</button>
											</div>

											{/* Classic Sliders Area */}
											<div className="cc-classic-sliders-area">
												{/* Volume Slider */}
												<div className="cc-classic-slider-row">
													<div className="cc-classic-slider-label">
														<button
															type="button"
															className="cc-level-toggle"
															onClick={toggleVolumeLevel}
															aria-label={displayVolume > 0 ? "Mute volume" : "Restore volume"}
															aria-pressed={displayVolume === 0}
															title={displayVolume > 0 ? "Mute volume" : "Restore volume"}
														>
															<CommandVolumeIcon />
														</button>
														<span>Volume</span>
													</div>
													<div className="cc-classic-slider-track">
														<input
															type="range"
															min="0"
															max="1"
															step="0.01"
															aria-label="Volume"
															value={displayVolume}
															onChange={(e) => handleVolumeChange(parseFloat(e.target.value))}
															onPointerDown={(e) => e.stopPropagation()}
															onClick={(e) => e.stopPropagation()}
															className="cc-classic-input"
														/>
														<div
															className="cc-classic-fill"
															style={{ width: `${displayVolume * 100}%` }}
														/>
													</div>
													<span className="cc-classic-percentage">
														{Math.round(displayVolume * 100)}%
													</span>
												</div>

												{/* Brightness Slider */}
												<div className="cc-classic-slider-row">
													<div className="cc-classic-slider-label">
														<button
															type="button"
															className="cc-level-toggle"
															onClick={toggleBrightnessLevel}
															aria-label={
																currentBrightness > 0 ? "Minimize brightness" : "Restore brightness"
															}
															aria-pressed={currentBrightness === 0}
															title={
																currentBrightness > 0 ? "Minimize brightness" : "Restore brightness"
															}
														>
															<CommandBrightnessIcon />
														</button>
														<span>Brightness</span>
													</div>
													<div className="cc-classic-slider-track">
														<input
															type="range"
															min="0"
															max="100"
															step="1"
															aria-label="Brightness"
															value={currentBrightness}
															onChange={(e) => handleBrightnessChange(parseInt(e.target.value))}
															onPointerDown={(e) => e.stopPropagation()}
															onClick={(e) => e.stopPropagation()}
															className="cc-classic-input"
														/>
														<div
															className="cc-classic-fill"
															style={{ width: `${currentBrightness}%` }}
														/>
													</div>
													<span className="cc-classic-percentage">{currentBrightness}%</span>
												</div>
											</div>
										</motion.div>
									)}
								</AnimatePresence>

								{/* Device alert: a device connected or disconnected. A
								    click opens the Bluetooth view. */}
								<AnimatePresence
									// An alert arriving while the last one fades out keeps the
									// clock row hidden.
									onExitComplete={() => setDeviceAlertOnScreen(deviceAlertRef.current !== null)}
								>
									{bloomMode === "device" && deviceAlert && (
										<motion.div
											className="device-alert"
											onClick={(e) => {
												e.stopPropagation();
												const usb = deviceAlert.usb;
												deviceAlertQueueRef.current = [];
												setDeviceAlert(null);
												// Bluetooth devices open their list; USB ones
												// have none, so the click just dismisses.
												if (usb) return;
												setIsOpen(true);
												setBloomMode("bluetooth");
											}}
											initial={{ opacity: 0 }}
											animate={{ opacity: 1 }}
											exit={{ opacity: 0, filter: "blur(4px)", transition: { duration: 0.12 } }}
											transition={{ duration: 0.2 }}
										>
											<DeviceArt
												art={deviceAlert.art}
												phase={deviceAlert.connected ? "play" : "leave"}
												runId={deviceAlert.runId}
												size={60}
											/>
											<div className="device-alert-text">
												<span className="device-alert-name">{deviceAlert.name}</span>
												<span className="device-alert-status">
													{deviceAlertStatus(
														deviceAlert.art,
														deviceAlert.connected,
														deviceAlert.usb
													)}
												</span>
											</div>
											{deviceAlert.connected && deviceAlert.buds ? (
												<DeviceBudsBattery buds={deviceAlert.buds} />
											) : (
												deviceAlert.connected &&
												deviceAlert.battery !== null && (
													<DeviceBatteryRing level={deviceAlert.battery} />
												)
											)}
										</motion.div>
									)}
								</AnimatePresence>

								{/* Announcement Card */}
								<AnimatePresence>
									{bloomMode === "announcement" && announcement && !announcementDismissed && (
										<motion.div
											className={`announcement-content severity-${announcement.severity}`}
											onClick={(e) => e.stopPropagation()}
											initial={{ opacity: 0 }}
											animate={{ opacity: 1 }}
											exit={{
												opacity: 0,
												filter: "blur(4px)",
												transition: { duration: 0.1 }
											}}
											transition={{ type: "spring", stiffness: 400, damping: 30 }}
										>
											<div className="announcement-header">
												<div className="announcement-heading">
													<Megaphone size={14} className="announcement-icon" />
													<span className="announcement-title">{announcement.title}</span>
												</div>
												<button
													className="announcement-close"
													onClick={dismissAnnouncement}
													title="Dismiss"
												>
													<X size={13} strokeWidth={2.2} />
												</button>
											</div>
											{announcement.body && (
												<p className="announcement-body">{announcement.body}</p>
											)}
											{announcement.url && (
												<button
													className="announcement-link"
													onClick={() => openUrl(announcement.url!)}
												>
													Learn more
												</button>
											)}
										</motion.div>
									)}
								</AnimatePresence>

								{/* Calendar & Timer Split View */}
								<AnimatePresence>
									{settingsCalendarEnabled && isCalendarMode && (
										<motion.div
											className="calendar-timer-content split-view"
											style={pageShift}
											onClick={(e) =>
												e.stopPropagation()
											} /* Block mode switches when clicking inside */
											initial={{ opacity: 0 }}
											animate={{ opacity: 1 }}
											exit={{ opacity: 0, filter: "blur(4px)", transition: { duration: 0.1 } }}
											transition={{ type: "spring", stiffness: 400, damping: 30 }}
										>
											<div className="calendar-column">
												<Calendar
													firstDay={units.firstDay}
													month={calendarMonth}
													onMonthChange={setCalendarMonth}
												/>
											</div>

											<div className="timer-column">
												<TimerPanel
													key={timer.stopwatch ? "stopwatch" : "timer"}
													timer={timer}
													use24h={units.clock24h}
													onPinChange={setNotchPinned}
													onCopyLaps={copyLaps}
												/>
											</div>
										</motion.div>
									)}
								</AnimatePresence>

								{/* Shelf Panel */}
								<AnimatePresence>
									{bloomMode === "shelf" && (
										<motion.div
											className="shelf-content"
											style={pageShift}
											initial={{ opacity: 0 }}
											animate={{ opacity: 1 }}
											exit={{ opacity: 0, transition: { duration: 0.1 } }}
											transition={{ duration: 0.15 }}
										>
											<ShelfPanel
												shelf={shelf}
												hovered={shelfHovered}
												onHover={setShelfHovered}
												onKeyboard={focusShelf}
												onClose={closeShelf}
												onSettings={() => {
													closeShelf();
													invoke("open_settings_window").catch(console.error);
												}}
											/>
										</motion.div>
									)}
								</AnimatePresence>
							</motion.div>
						)}
					</AnimatePresence>
				</motion.div>
				{/* The Shelf, left of the closed Notch while it holds something */}
				{showShelfBubble && (
					<div
						ref={shelfBubbleRef}
						className="shelf-capsule-place"
						style={{ right: `calc(50% + ${(getDynamicWidth() * notchWidthFactor) / 2 + 20}px)` }}
					>
						<ShelfCapsule
							shelf={shelf}
							onOpen={() => {
								setIsHovered(true);
								openNotch("shelf");
							}}
							onMenu={() => {
								shelf.setMenu({ kind: "shelf" });
								setIsHovered(true);
								openNotch("shelf");
							}}
						/>
					</div>
				)}
				{/* Music in its own bubble while a timer holds the collapsed pill */}
				<AnimatePresence onExitComplete={() => reportNotchRect.current()}>
					{showMusicBubble && (
						<motion.button
							key="music-bubble"
							ref={musicBubbleRef}
							type="button"
							className={`activity-bubble ${isHovered ? "expanded" : ""}`}
							aria-label={mediaInfo.title ? `Open music: ${mediaInfo.title}` : "Open music"}
							// Anchored at the pill's centre, offset past its right edge.
							style={{ left: "50%" }}
							initial={{
								opacity: 0,
								scale: 0.4,
								x: -28,
								marginLeft: (getDynamicWidth() * notchWidthFactor) / 2 + 8
							}}
							animate={{
								opacity: 1,
								scale: 1,
								x: 0,
								marginLeft: (getDynamicWidth() * notchWidthFactor) / 2 + 8
							}}
							exit={{ opacity: 0, scale: 0.4, x: -28 }}
							transition={{
								type: "spring",
								stiffness: 400,
								damping: 31,
								opacity: { duration: 0.15 }
							}}
							onAnimationComplete={() => reportNotchRect.current()}
							onClick={(e) => {
								e.stopPropagation();
								setIsHovered(true);
								openNotch("music");
							}}
							onContextMenu={() => {
								setIsHovered(true);
								openBarMenu("music");
							}}
						>
							{settingsAlbumArtEnabled && albumArtUrl ? (
								<img src={albumArtUrl} alt="" draggable={false} />
							) : (
								<Music size={14} strokeWidth={2.2} />
							)}
						</motion.button>
					)}
				</AnimatePresence>
			</div>
		</div>
	);
}

function BluetoothIcon() {
	return (
		<svg
			width="18"
			height="18"
			viewBox="0 0 24 24"
			fill="none"
			stroke="currentColor"
			strokeWidth="2.5"
			strokeLinecap="round"
			strokeLinejoin="round"
		>
			<path d="M6.5 6.5l11 11L12 23V1l5.5 5.5-11 11" />
		</svg>
	);
}

function SettingsIcon() {
	return (
		<svg
			width="14"
			height="14"
			viewBox="0 0 24 24"
			fill="none"
			stroke="currentColor"
			strokeWidth="2.5"
			strokeLinecap="round"
			strokeLinejoin="round"
			style={{ opacity: 0.9 }}
		>
			<circle cx="12" cy="12" r="3" />
			<path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z" />
		</svg>
	);
}

function MoonIcon() {
	return (
		<svg
			width="18"
			height="18"
			viewBox="0 0 24 24"
			fill="none"
			stroke="currentColor"
			strokeWidth="2.5"
			strokeLinecap="round"
			strokeLinejoin="round"
		>
			<path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z" />
		</svg>
	);
}

function DockIcon() {
	return (
		<svg
			width="18"
			height="18"
			viewBox="0 0 24 24"
			fill="none"
			stroke="currentColor"
			strokeWidth="2.5"
			strokeLinecap="round"
			strokeLinejoin="round"
		>
			<rect x="2" y="14" width="20" height="8" rx="2" />
			<line x1="6" y1="18" x2="6.01" y2="18" strokeWidth="3.5" strokeLinecap="round" />
			<line x1="10" y1="18" x2="10.01" y2="18" strokeWidth="3.5" strokeLinecap="round" />
			<line x1="14" y1="18" x2="14.01" y2="18" strokeWidth="3.5" strokeLinecap="round" />
			<line x1="18" y1="18" x2="18.01" y2="18" strokeWidth="3.5" strokeLinecap="round" />
		</svg>
	);
}

function NotchIcon() {
	return (
		<svg
			width="18"
			height="18"
			viewBox="0 0 24 24"
			fill="none"
			stroke="currentColor"
			strokeWidth="2.5"
			strokeLinecap="round"
			strokeLinejoin="round"
		>
			<path d="M4 3h16a2 2 0 0 1 2 2v2a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2z" />
			<path d="M9 9v4a2 2 0 0 0 2 2h2a2 2 0 0 0 2-2V9" />
		</svg>
	);
}

function BellIcon() {
	return (
		<svg
			width="14"
			height="14"
			viewBox="0 0 24 24"
			fill="none"
			stroke="currentColor"
			strokeWidth="2.5"
			strokeLinecap="round"
			strokeLinejoin="round"
		>
			<path d="M18 8A6 6 0 0 0 6 8c0 7-3 9-3 9h18s-3-2-3-9z" />
			<path d="M13.73 21a2 2 0 0 1-3.46 0" />
		</svg>
	);
}

function ReloadIcon() {
	return (
		<svg
			width="14"
			height="14"
			viewBox="0 0 24 24"
			fill="none"
			stroke="currentColor"
			strokeWidth="2.5"
			strokeLinecap="round"
			strokeLinejoin="round"
		>
			<path d="M21.5 2v6h-6M21.34 15.57a10 10 0 1 1-.57-8.38l5.67-5.67" />
		</svg>
	);
}

function BatterySaverIcon() {
	return (
		<svg
			width="18"
			height="18"
			viewBox="0 0 24 24"
			fill="none"
			stroke="currentColor"
			strokeWidth="2.5"
			strokeLinecap="round"
			strokeLinejoin="round"
		>
			<rect x="2" y="7" width="16" height="10" rx="2" />
			<path d="M22 11v2" />
			<path d="M6 12h4l2-3v6l-2-3H6" />
		</svg>
	);
}

export default App;
