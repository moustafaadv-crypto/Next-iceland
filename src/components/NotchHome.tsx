import type { ReactNode } from "react";
import { Music, Pause, Play, Type } from "lucide-react";
import { NotchButton } from "../design-system/controls";
import { homeCards } from "../notchPages";
import { useNow } from "../hooks/useNow";
import type { NotchTimer } from "../hooks/useNotchTimer";
import { LAST_MINUTE, MINUTE, TIMER_PRESETS, elapsed, formatClock, timerLeft } from "../timer";
import { ShelfTypeIcon } from "./ShelfTypeIcon";

export interface HomeFile {
	id: string;
	name: string;
	text: boolean;
	thumb?: string | null;
	folder: boolean;
}

interface NotchHomeProps {
	music: { title: string; artist: string; art: string | null; playing: boolean } | null;
	timer: NotchTimer;
	use24h: boolean;
	files: HomeFile[];
	onMusic: () => void;
	onPlayPause: () => void;
	/** Opens the full timer and stopwatch. */
	onTimer: () => void;
	onStartTimer: (length: number) => void;
	onShelf: () => void;
}

const shelfCount = (files: HomeFile[]) => {
	const kind = files.some((file) => file.text) ? "item" : "file";
	return `${files.length} ${kind}${files.length === 1 ? "" : "s"}`;
};

function Card({
	open,
	label,
	head,
	title,
	detail,
	time,
	soon,
	action
}: {
	open?: () => void;
	label: string;
	head: ReactNode;
	title: string;
	detail: string;
	time?: boolean;
	soon?: boolean;
	action?: { label: string; pause: boolean; run: () => void };
}) {
	return (
		<div className="home-card">
			{open && <NotchButton className="home-card-open" aria-label={label} onClick={open} />}
			<div className="home-card-head">{head}</div>
			<div className="home-card-foot">
				<div className="home-card-text">
					<strong className={`${time ? "digits" : ""} ${soon ? "soon" : ""}`}>{title}</strong>
					<span>{detail}</span>
				</div>
				{action && (
					<NotchButton className="home-card-action" aria-label={action.label} onClick={action.run}>
						{action.pause ? (
							<Pause size={14} fill="currentColor" aria-hidden="true" />
						) : (
							<Play size={14} fill="currentColor" aria-hidden="true" />
						)}
					</NotchButton>
				)}
			</div>
		</div>
	);
}

/** The timer or the stopwatch, whichever is in use; else a timer ready to start. */
function TimeCard({
	timer,
	use24h,
	onOpen,
	onStart
}: {
	timer: NotchTimer;
	use24h: boolean;
	onOpen: () => void;
	onStart: (length: number) => void;
}) {
	const { timer: run, stopwatch, done } = timer;
	const moving = !done && (run ? run.endsAt !== null : stopwatch?.startedAt != null);
	const now = useNow(moving);
	if (stopwatch)
		return (
			<Card
				open={onOpen}
				label="Open stopwatch"
				head="Stopwatch"
				title={formatClock(elapsed(stopwatch, now))}
				time
				detail={moving ? `Lap ${stopwatch.laps.length + 1}` : "Paused"}
				action={{
					label: moving ? "Pause stopwatch" : "Resume stopwatch",
					pause: moving,
					run: timer.toggle
				}}
			/>
		);
	const left = run ? timerLeft(run, now) : timer.lastLength;
	return (
		<Card
			open={onOpen}
			label="Open timer"
			head={<span dir="auto">{run?.name || "Timer"}</span>}
			title={done ? "0:00" : formatClock(left, "up")}
			time
			soon={!!run && !done && left <= LAST_MINUTE}
			detail={
				done
					? "Time’s up"
					: !run
						? "Ready"
						: run.endsAt === null
							? "Paused"
							: `Ends ${new Date(run.endsAt).toLocaleTimeString([], {
									hour: use24h ? "2-digit" : "numeric",
									minute: "2-digit",
									hour12: !use24h
								})}`
			}
			action={{
				label: moving
					? "Pause timer"
					: run && !done
						? "Resume timer"
						: `Start ${formatClock(timer.lastLength)} timer`,
				pause: moving,
				run: run && !done ? timer.toggle : () => onStart(timer.lastLength)
			}}
		/>
	);
}

/** What is running now. A card exists only while there is something to show. */
export function NotchHome({
	music,
	timer,
	use24h,
	files,
	onMusic,
	onPlayPause,
	onTimer,
	onStartTimer,
	onShelf
}: NotchHomeProps) {
	return (
		<div className="home-content" onClick={(e) => e.stopPropagation()}>
			{homeCards(
				music !== null,
				timer.timer !== null || timer.stopwatch !== null,
				files.length
			).map((card) => {
				if (card === "music" && music)
					return (
						<Card
							key={card}
							open={onMusic}
							label="Open player"
							head={
								music.art ? (
									<img className="home-art" src={music.art} alt="" draggable={false} />
								) : (
									<span className="home-art">
										<Music size={18} aria-hidden="true" />
									</span>
								)
							}
							title={music.title || "Music"}
							detail={music.artist || (music.playing ? "Playing" : "Paused")}
							action={{
								label: music.playing ? "Pause music" : "Play music",
								pause: music.playing,
								run: onPlayPause
							}}
						/>
					);
				if (card === "timer")
					return (
						<TimeCard
							key={card}
							timer={timer}
							use24h={use24h}
							onOpen={onTimer}
							onStart={onStartTimer}
						/>
					);
				if (card === "shelf")
					return (
						<Card
							key={card}
							open={onShelf}
							label="Open Shelf"
							head={
								<span className="home-stack">
									{files.slice(0, 3).map((file) => (
										<span key={file.id}>
											{file.thumb ? (
												<img src={file.thumb} alt="" draggable={false} />
											) : file.text ? (
												<Type size={16} aria-hidden="true" />
											) : (
												<ShelfTypeIcon name={file.name} folder={file.folder} size={18} />
											)}
										</span>
									))}
								</span>
							}
							title={shelfCount(files)}
							detail="On Shelf"
						/>
					);
				return (
					<div key={card} className="home-card wide">
						<NotchButton className="home-card-open" aria-label="Open timer" onClick={onTimer} />
						<div className="home-card-head">Start a timer</div>
						<div className="home-presets">
							{TIMER_PRESETS.map((minutes) => (
								<NotchButton
									key={minutes}
									className="home-preset"
									onClick={() => onStartTimer(minutes * MINUTE)}
								>
									{minutes} min
								</NotchButton>
							))}
						</div>
					</div>
				);
			})}
		</div>
	);
}
