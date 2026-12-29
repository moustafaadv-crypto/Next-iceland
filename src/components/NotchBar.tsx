import type { ReactNode, Ref } from "react";
import {
	ArrowDownToLine,
	BatteryLow,
	Check,
	Flag,
	Music,
	PanelBottom,
	Pause,
	Play,
	Plus,
	SkipBack,
	SkipForward,
	Timer,
	Wifi,
	WifiOff,
	Zap
} from "lucide-react";
import { NotchButton } from "../design-system/controls";
import type { Notice } from "../notchBar";
import { useNow } from "../hooks/useNow";
import type { NotchTimer } from "../hooks/useNotchTimer";
import { LAST_MINUTE, elapsed, formatClock, timerLeft } from "../timer";

const RING = 2 * Math.PI * 5.5;

function Mini({
	label,
	onClick,
	children
}: {
	label: string;
	onClick: () => void;
	children: ReactNode;
}) {
	return (
		<NotchButton
			className="bar-mini"
			aria-label={label}
			title={label}
			onClick={(e) => {
				e.stopPropagation();
				onClick();
			}}
		>
			{children}
		</NotchButton>
	);
}

/** The clock; pressing it opens Home. */
export function ClockItem({
	time,
	onOpen
}: {
	time: string;
	onOpen: (e: React.MouseEvent) => void;
}) {
	return (
		<NotchButton className="bar-item bar-time" aria-label="Home" onClick={onOpen}>
			<span className="digits">{time}</span>
		</NotchButton>
	);
}

/** The typing language, beside the battery. */
export function LanguageItem({ label, onOpen }: { label: string; onOpen: () => void }) {
	return (
		<NotchButton
			className="bar-item"
			aria-label="Keyboard language"
			onClick={(e) => {
				e.stopPropagation();
				onOpen();
			}}
		>
			{label}
		</NotchButton>
	);
}

const NOTICE_ICONS = {
	check: Check,
	dock: PanelBottom,
	bolt: Zap,
	battery: BatteryLow,
	wifi: Wifi,
	"wifi-off": WifiOff,
	update: ArrowDownToLine
} as const;

/** One line of news in place of the bar. */
export function NoticeLine({ notice }: { notice: Notice }) {
	const Icon = NOTICE_ICONS[notice.icon];
	return (
		<div className="notch-notice" role="status">
			<Icon size={15} strokeWidth={2.4} aria-hidden="true" />
			<span>{notice.text}</span>
			{notice.action && (
				<NotchButton
					className="notch-notice-action"
					onClick={(e) => {
						e.stopPropagation();
						notice.action?.run();
					}}
				>
					{notice.action.label}
				</NotchButton>
			)}
		</div>
	);
}

/** The timer or stopwatch, left of the clock. */
export function TimeItem({
	timer,
	controls,
	onOpen
}: {
	timer: NotchTimer;
	/** Its buttons show while the pointer is on the Notch. */
	controls: boolean;
	onOpen: () => void;
}) {
	const { timer: run, stopwatch, done } = timer;
	const moving = run ? run.endsAt !== null : stopwatch?.startedAt != null;
	const now = useNow(moving && !done);
	const open = (e: React.MouseEvent) => {
		e.stopPropagation();
		onOpen();
	};
	if (run) {
		const left = Math.max(0, timerLeft(run, now));
		return (
			<>
				<NotchButton
					className={`bar-item ${done ? "good" : left <= LAST_MINUTE ? "soon" : ""}`}
					aria-label={run.name ? `Timer, ${run.name}` : "Timer"}
					title={run.name || undefined}
					onClick={open}
					onWheel={(e) => {
						if (done) return;
						e.stopPropagation();
						if (Math.abs(e.deltaY) >= 5) timer.turn(e.deltaY > 0 ? -1 : 1);
					}}
				>
					{done ? (
						<>
							<Check size={14} strokeWidth={2.8} aria-hidden="true" />
							<span>Time’s up</span>
						</>
					) : (
						<>
							<svg
								className="bar-ring"
								width="14"
								height="14"
								viewBox="0 0 14 14"
								aria-hidden="true"
							>
								<circle cx="7" cy="7" r="5.5" />
								<circle
									cx="7"
									cy="7"
									r="5.5"
									strokeDasharray={`${(RING * left) / run.total} ${RING}`}
									transform="rotate(-90 7 7)"
								/>
							</svg>
							<span className="digits">{formatClock(left, "up")}</span>
						</>
					)}
				</NotchButton>
				{controls && !done && (
					<>
						<Mini label={moving ? "Pause timer" : "Resume timer"} onClick={timer.toggle}>
							{moving ? <Pause size={12} /> : <Play size={12} />}
						</Mini>
						<Mini label="Add one minute" onClick={() => timer.addMinutes(1)}>
							<Plus size={13} strokeWidth={2.6} />
						</Mini>
					</>
				)}
			</>
		);
	}
	if (!stopwatch) return null;
	return (
		<>
			<NotchButton className="bar-item" aria-label="Stopwatch" onClick={open}>
				<Timer size={14} strokeWidth={2.2} aria-hidden="true" />
				<span className="digits">{formatClock(elapsed(stopwatch, now))}</span>
			</NotchButton>
			{controls && (
				<>
					<Mini label={moving ? "Pause stopwatch" : "Resume stopwatch"} onClick={timer.toggle}>
						{moving ? <Pause size={12} /> : <Play size={12} />}
					</Mini>
					<Mini label="Lap" onClick={timer.lap}>
						<Flag size={12} strokeWidth={2.6} />
					</Mini>
				</>
			)}
		</>
	);
}

/** What is playing, left of the clock. */
export function MusicItem({
	title,
	art,
	playing,
	controls,
	volume,
	bars,
	onOpen,
	onPlayPause,
	onNext,
	onPrevious,
	onWheel
}: {
	title: string;
	art: string | null;
	playing: boolean;
	controls: boolean;
	/** Shown in place of the title just after the wheel changed it. */
	volume: number | null;
	bars: ReactNode;
	onOpen: () => void;
	onPlayPause: () => void;
	onNext: () => void;
	onPrevious: () => void;
	onWheel: (event: React.WheelEvent) => void;
}) {
	return (
		<div
			className={`bar-music ${playing ? "" : "paused"}`}
			onWheel={(e) => {
				e.stopPropagation();
				onWheel(e);
			}}
		>
			<NotchButton
				className="bar-item"
				aria-label={title ? `Open music: ${title}` : "Open music"}
				title={title || undefined}
				onClick={(e) => {
					e.stopPropagation();
					onOpen();
				}}
			>
				{art ? (
					<img src={art} alt="" draggable={false} />
				) : (
					<Music size={14} strokeWidth={2.2} aria-hidden="true" />
				)}
				{volume !== null ? (
					<span className="digits">{volume}%</span>
				) : (
					!controls && (
						<>
							{bars}
							<span className="bar-title" dir="auto">
								{title}
							</span>
						</>
					)
				)}
			</NotchButton>
			{controls && volume === null && (
				<>
					<Mini label="Previous" onClick={onPrevious}>
						<SkipBack size={12} fill="currentColor" />
					</Mini>
					<Mini label={playing ? "Pause music" : "Play music"} onClick={onPlayPause}>
						{playing ? (
							<Pause size={12} fill="currentColor" />
						) : (
							<Play size={12} fill="currentColor" />
						)}
					</Mini>
					<Mini label="Next" onClick={onNext}>
						<SkipForward size={12} fill="currentColor" />
					</Mini>
				</>
			)}
		</div>
	);
}

/** Three slots on one axis; both sides take the same room, so the clock is centred. */
export function NotchBar({
	left,
	clock,
	right,
	leftRef,
	clockRef,
	rightRef
}: {
	left: ReactNode;
	clock: ReactNode;
	right: ReactNode;
	leftRef: Ref<HTMLDivElement>;
	clockRef: Ref<HTMLDivElement>;
	rightRef: Ref<HTMLDivElement>;
}) {
	return (
		<div className="notch-bar">
			<div className="bar-side left">
				<div ref={leftRef}>{left}</div>
			</div>
			<div className="bar-clock" ref={clockRef}>
				{clock}
			</div>
			<div className="bar-side right">
				<div ref={rightRef}>{right}</div>
			</div>
		</div>
	);
}
