import { useEffect, useState } from "react";

/** The time, refreshed only while something on screen needs it. */
export function useNow(active: boolean, every = 1000): number {
	const [now, setNow] = useState(Date.now);
	useEffect(() => {
		setNow(Date.now());
		if (!active) return;
		const tick = window.setInterval(() => setNow(Date.now()), every);
		return () => window.clearInterval(tick);
	}, [active, every]);
	return now;
}
