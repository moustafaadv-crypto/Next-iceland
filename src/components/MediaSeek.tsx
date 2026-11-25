import { useEffect, useRef, useState } from "react";
import { invoke } from "@tauri-apps/api/core";

interface MediaSeekProps {
	positionMs: number;
	durationMs: number;
	updatedAt: number;
	playing: boolean;
	seekEnabled: boolean;
}

const clock = (ms: number) => {
	const seconds = Math.floor(Math.max(0, ms) / 1000);
	return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
};

export function MediaSeek({ positionMs, durationMs, updatedAt, playing, seekEnabled }: MediaSeekProps) {
	const dragging = useRef(false);
	const [position, setPosition] = useState(positionMs);
	useEffect(() => {
		if (!dragging.current) setPosition(positionMs);
	}, [positionMs]);
	useEffect(() => {
		if (!playing) return;
		const tick = window.setInterval(() => {
			if (!dragging.current) setPosition(Math.min(durationMs, positionMs + Date.now() - (updatedAt || Date.now())));
		}, 250);
		return () => window.clearInterval(tick);
	}, [playing, positionMs, durationMs, updatedAt]);
	if (durationMs <= 0) return null;
	return <div className="media-seek-row" onClick={(event) => event.stopPropagation()}>
		<span>{clock(position)}</span>
		<input type="range" aria-label="Media position" min={0} max={durationMs} step={100}
			value={Math.min(durationMs, position)} disabled={!seekEnabled}
			onPointerDown={() => { dragging.current = true; }}
			onPointerCancel={() => { dragging.current = false; }}
			onBlur={() => { dragging.current = false; }}
			onChange={(event) => setPosition(Number(event.target.value))}
			onPointerUp={(event) => {
			const target = Number((event.currentTarget as HTMLInputElement).value);
			dragging.current = false;
			setPosition(target);
			void invoke("media_seek", { positionMs: target }).catch(() => {});
		}} />
		<span>{clock(durationMs)}</span>
	</div>;
}
