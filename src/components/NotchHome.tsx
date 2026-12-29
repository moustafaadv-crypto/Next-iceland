import type { ReactNode } from "react";
import { Music, Pause, Play, Type } from "lucide-react";
import { NotchButton } from "../design-system/controls";
import { homeCards } from "../notchPages";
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
	timer: {
		state: "idle" | "running" | "paused" | "finished";
		text: string;
		ends: string | null;
		soon: boolean;
	};
	files: HomeFile[];
	onMusic: () => void;
	onPlayPause: () => void;
	/** Opens the full timer; absent when its page is turned off. */
	onTimer?: () => void;
	onTimerAction: () => void;
	onStartTimer: (minutes: number) => void;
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

/** What is running now. A card exists only while there is something to show. */
export function NotchHome({
	music,
	timer,
	files,
	onMusic,
	onPlayPause,
	onTimer,
	onTimerAction,
	onStartTimer,
	onShelf
}: NotchHomeProps) {
	return (
		<div className="home-content" onClick={(e) => e.stopPropagation()}>
			{homeCards(music !== null, timer.state !== "idle", files.length).map((card) => {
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
				if (card === "timer") {
					const running = timer.state === "running";
					return (
						<Card
							key={card}
							open={onTimer}
							label="Open timer"
							head="Timer"
							title={timer.text}
							time
							soon={timer.soon}
							detail={
								timer.state === "finished"
									? "Time’s up"
									: timer.state === "paused"
										? "Paused"
										: running
											? `Ends ${timer.ends}`
											: "Ready"
							}
							action={{
								label: running
									? "Pause timer"
									: timer.state === "paused"
										? "Resume timer"
										: timer.state === "finished"
											? "Restart timer"
											: "Start 25 minute timer",
								pause: running,
								run: onTimerAction
							}}
						/>
					);
				}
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
						{onTimer && (
							<NotchButton className="home-card-open" aria-label="Open timer" onClick={onTimer} />
						)}
						<div className="home-card-head">Start a timer</div>
						<div className="home-presets">
							{[5, 15, 25, 50].map((minutes) => (
								<NotchButton
									key={minutes}
									className="home-preset"
									onClick={() => onStartTimer(minutes)}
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
