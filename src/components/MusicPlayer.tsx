import { useState } from "react";
import {
	ChevronRight,
	Music,
	Pause,
	Play,
	SkipBack,
	SkipForward,
	Volume2,
	VolumeX
} from "lucide-react";
import { NotchButton, NotchSlider } from "../design-system/controls";
import { useNow } from "../hooks/useNow";
import { livePosition, type MediaInfo } from "../media";
import { formatClock } from "../timer";

const JUMP = 10_000;
const WHEEL_JUMP = 5_000;

interface MusicPlayerProps {
	media: MediaInfo;
	art: string | null;
	/** 0 to 100. */
	volume: number;
	onPlayPause: () => void;
	onNext: () => void;
	onPrevious: () => void;
	onSeek: (positionMs: number) => void;
	onVolume: (volume: number) => void;
	onVolumeWheel: (event: React.WheelEvent) => void;
	onMute: () => void;
	/** The next player when there are several. */
	onSwitchSource: () => void;
	onOpenSource: () => void;
}

/** Everything about what is playing, in one view. */
export function MusicPlayer({
	media,
	art,
	volume,
	onPlayPause,
	onNext,
	onPrevious,
	onSeek,
	onVolume,
	onVolumeWheel,
	onMute,
	onSwitchSource,
	onOpenSource
}: MusicPlayerProps) {
	const now = useNow(media.is_playing);
	const [dragged, setDragged] = useState<number | null>(null);
	const length = media.duration_ms ?? 0;
	const seekable = !!media.seek_enabled && length > 0;
	const position = dragged ?? livePosition(media, now);
	const several = (media.source_count ?? 1) > 1;
	const source = media.source_name || "Player";
	const drop = () => {
		if (dragged !== null) onSeek(dragged);
		setDragged(null);
	};

	return (
		<div
			className="music-player"
			onClick={(e) => e.stopPropagation()}
			onWheel={(e) => {
				e.stopPropagation();
				onVolumeWheel(e);
			}}
			onKeyDown={(e) => {
				if (e.key !== " " || (e.target as HTMLElement).closest("button")) return;
				e.preventDefault();
				onPlayPause();
			}}
		>
			<div className="music-head">
				<NotchButton
					className="music-cover"
					aria-label={`Open ${source}`}
					title={`Open ${source}`}
					onClick={onOpenSource}
				>
					{art ? (
						<img src={art} alt="" draggable={false} />
					) : (
						<Music size={24} aria-hidden="true" />
					)}
				</NotchButton>
				<div className="music-names">
					<strong dir="auto" title={media.title}>
						{media.title}
					</strong>
					<span dir="auto" title={media.artist}>
						{media.artist}
					</span>
				</div>
				{several ? (
					<NotchButton
						className="music-source"
						aria-label={`${source}, switch player`}
						title="Switch player"
						onClick={onSwitchSource}
					>
						<span>{source}</span>
						<ChevronRight size={11} strokeWidth={2.6} aria-hidden="true" />
					</NotchButton>
				) : (
					<span className="music-source">
						<span>{source}</span>
					</span>
				)}
			</div>
			{length > 0 && (
				<div
					className="music-line"
					onWheel={(e) => {
						if (!seekable) return;
						e.stopPropagation();
						if (Math.abs(e.deltaY) >= 5)
							onSeek(livePosition(media, Date.now()) + (e.deltaY > 0 ? -WHEEL_JUMP : WHEEL_JUMP));
					}}
				>
					<span className="digits">{formatClock(position)}</span>
					<NotchSlider
						aria-label="Position"
						aria-valuetext={formatClock(position)}
						max={length}
						step={1000}
						value={position}
						disabled={!seekable}
						onChange={(e) => setDragged(Number(e.target.value))}
						onPointerUp={drop}
						onKeyUp={drop}
						onBlur={() => setDragged(null)}
					/>
					<span className="digits">{formatClock(length)}</span>
				</div>
			)}
			<div className="music-buttons">
				{seekable && (
					<NotchButton
						aria-label="Back 10 seconds"
						onClick={() => onSeek(livePosition(media, Date.now()) - JUMP)}
					>
						-10
					</NotchButton>
				)}
				<NotchButton aria-label="Previous" onClick={onPrevious}>
					<SkipBack size={16} fill="currentColor" />
				</NotchButton>
				<NotchButton
					className="main"
					aria-label={media.is_playing ? "Pause" : "Play"}
					onClick={onPlayPause}
				>
					{media.is_playing ? (
						<Pause size={20} fill="currentColor" />
					) : (
						<Play size={20} fill="currentColor" />
					)}
				</NotchButton>
				<NotchButton aria-label="Next" onClick={onNext}>
					<SkipForward size={16} fill="currentColor" />
				</NotchButton>
				{seekable && (
					<NotchButton
						aria-label="Forward 10 seconds"
						onClick={() => onSeek(livePosition(media, Date.now()) + JUMP)}
					>
						+10
					</NotchButton>
				)}
			</div>
			<div className="music-line">
				<NotchButton
					className="music-mute"
					aria-label={volume > 0 ? "Mute" : "Unmute"}
					onClick={onMute}
				>
					{volume > 0 ? <Volume2 size={16} /> : <VolumeX size={16} />}
				</NotchButton>
				<NotchSlider
					aria-label="Volume"
					max={100}
					step={1}
					value={volume}
					onChange={(e) => onVolume(Number(e.target.value))}
				/>
				<span className="digits">{volume}%</span>
			</div>
		</div>
	);
}
