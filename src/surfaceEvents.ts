/** Settings asks the real surfaces to show themselves, in place of a preview. */
export type Surface = "notch" | "dock" | "volume" | "brightness";
export const REVEAL_EVENT = "bloom-reveal";
export const REVEAL_MS = 3000;
/** The Try buttons: things that otherwise wait for something to happen. */
export const TRY_EVENT = "bloom-try";
export type Trial = "battery" | "timer";
/** The Dock kept opening by mistake; the Notch asks once. */
export const EDGE_EVENT = "bloom-edge-mistakes";
export const EDGE_ASKED_KEY = "bloom-edge-asked";

export const EDGE_DELAY_KEYS = [
	"bloom-notch-edge-delay",
	"bloom-dock-edge-delay",
	"bloom-overlay-edge-delay"
] as const;
/** One wait for every edge; the backend uses the same default. */
export const EDGE_DELAYS = { Instant: 0, Short: 150, Long: 400 } as const;

const DOCK_REVEALS = /^bloom-(dock|start-icon)/;
const LOOK = /^bloom-(theme|scale|corner-radius|edge-shine)/;

export function surfacesFor(keys: readonly string[]): Surface[] {
	const out = new Set<Surface>();
	for (const key of keys) {
		if (LOOK.test(key)) ["notch", "dock", "volume"].forEach((s) => out.add(s as Surface));
		else if (EDGE_DELAY_KEYS.includes(key as never)) continue;
		else if (key === "bloom-volume-side" || /^bloom-volume-/.test(key)) out.add("volume");
		else if (/^bloom-brightness-/.test(key)) out.add("brightness");
		else if (/^bloom-overlay-/.test(key)) out.add("volume");
		else if (DOCK_REVEALS.test(key)) out.add("dock");
		else if (
			/^bloom-(notch|calendar|music|weather|keyboard|units|time-format|temp-unit|status-widgets)/.test(
				key
			)
		)
			out.add("notch");
	}
	return [...out];
}
