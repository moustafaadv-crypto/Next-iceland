/** What the Notch shows of a player, as sent by the backend's `media-update`. */
export interface MediaInfo {
	title: string;
	artist: string;
	is_playing: boolean;
	has_media: boolean;
	artwork?: string[] | null;
	position_ms?: number;
	duration_ms?: number;
	seek_enabled?: boolean;
	position_updated_at?: number;
	/** The app this came from; every button sends it back, so that app answers. */
	source?: string;
	source_name?: string;
	/** How many players could be shown. */
	source_count?: number;
}
export const NO_MEDIA: MediaInfo = { title: "", artist: "", is_playing: false, has_media: false };

export const sameMedia = (a: MediaInfo, b: MediaInfo) =>
	a.artwork?.[0] === b.artwork?.[0] &&
	(
		[
			"title",
			"artist",
			"is_playing",
			"has_media",
			"position_ms",
			"position_updated_at",
			"duration_ms",
			"seek_enabled",
			"source",
			"source_name",
			"source_count"
		] as const
	).every((key) => a[key] === b[key]);

/** Players report a position now and then; the time since is added here. */
export function livePosition(media: MediaInfo, now: number): number {
	const position = media.position_ms ?? 0;
	const since = media.position_updated_at ? Math.max(0, now - media.position_updated_at) : 0;
	return Math.min(media.duration_ms ?? 0, position + (media.is_playing ? since : 0));
}
/** Where the player is left by a jump, until it reports for itself. */
export const jumpedTo = (media: MediaInfo, position: number, now: number): MediaInfo => ({
	...media,
	position_ms: Math.max(0, Math.min(media.duration_ms ?? 0, Math.round(position))),
	position_updated_at: now
});
