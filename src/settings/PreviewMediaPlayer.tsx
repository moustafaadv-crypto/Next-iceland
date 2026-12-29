import { useState } from "react";
import "../NotchParts.css";
import { MusicPlayer } from "../components/MusicPlayer";
import { livePosition, NO_MEDIA, type MediaInfo } from "../media";

const PLAYERS = ["Spotify", "Chrome"];

/** The Notch's own player with a sample song. Nothing here reaches a real app. */
export function PreviewMediaPlayer() {
	const [player, setPlayer] = useState(0);
	const [volume, setVolume] = useState(42);
	const [media, setMedia] = useState<MediaInfo>(() => ({
		...NO_MEDIA,
		title: "Sample song",
		artist: "Sample artist",
		has_media: true,
		is_playing: true,
		position_ms: 76_000,
		duration_ms: 240_000,
		position_updated_at: Date.now(),
		seek_enabled: true
	}));
	const move = (position: number, playing = media.is_playing) =>
		setMedia({
			...media,
			is_playing: playing,
			position_ms: position,
			position_updated_at: Date.now()
		});
	return (
		<MusicPlayer
			media={{ ...media, source_name: PLAYERS[player], source_count: PLAYERS.length }}
			art={null}
			volume={volume}
			onPlayPause={() => move(livePosition(media, Date.now()), !media.is_playing)}
			onNext={() => move(0)}
			onPrevious={() => move(0)}
			onSeek={(position) => move(position)}
			onVolume={setVolume}
			onVolumeWheel={(event) =>
				setVolume(Math.min(100, Math.max(0, volume + (event.deltaY < 0 ? 2 : -2))))
			}
			onMute={() => setVolume(volume > 0 ? 0 : 42)}
			onSwitchSource={() => setPlayer((player + 1) % PLAYERS.length)}
			onOpenSource={() => {}}
		/>
	);
}
