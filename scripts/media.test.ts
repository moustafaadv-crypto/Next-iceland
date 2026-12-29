import { expect, test } from "bun:test";
import { jumpedTo, livePosition, NO_MEDIA, sameMedia, type MediaInfo } from "../src/media";

const song: MediaInfo = {
	...NO_MEDIA,
	title: "Song",
	has_media: true,
	is_playing: true,
	position_ms: 10_000,
	duration_ms: 60_000,
	position_updated_at: 1_000,
	source: "a"
};

test("the position moves with the clock only while playing and stops at the end", () => {
	expect(livePosition(song, 6_000)).toBe(15_000);
	expect(livePosition({ ...song, is_playing: false }, 6_000)).toBe(10_000);
	expect(livePosition(song, 900_000)).toBe(60_000);
	expect(livePosition(song, 0)).toBe(10_000);
});
test("a jump stays inside the song", () => {
	expect(livePosition(jumpedTo(song, 30_000, 5_000), 6_000)).toBe(31_000);
	expect(jumpedTo(song, -1, 0).position_ms).toBe(0);
	expect(jumpedTo(song, 99_000, 0).position_ms).toBe(60_000);
});
test("the same song in another app is a different thing to show", () => {
	expect(sameMedia(song, { ...song })).toBe(true);
	expect(sameMedia(song, { ...song, source: "b" })).toBe(false);
	expect(sameMedia(song, { ...song, artwork: ["x"] })).toBe(false);
});
