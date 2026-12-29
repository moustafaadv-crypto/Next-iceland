export const radiusSettings = {
	screen: { key: "bloom-screen-corner-radius", default: 38, max: 60 },
	notch: { key: "bloom-notch-radius", default: 18, max: 40 },
	card: { key: "bloom-notch-card-radius", default: 28, max: 48 },
	dock: { key: "bloom-dock-radius", default: 18, max: 40 },
	volume: { key: "bloom-volume-radius", default: 18, max: 40 },
	brightness: { key: "bloom-brightness-radius", default: 18, max: 40 }
} as const;

export const GLOBAL_RADIUS_KEY = "bloom-corner-radius";

export type RadiusPart = keyof typeof radiusSettings;
export type Radii = Record<RadiusPart, number>;
export const radiusParts = Object.keys(radiusSettings) as RadiusPart[];

export function readRadius(part: RadiusPart, raw: unknown): number {
	void part;
	const value = Number(raw);
	return raw == null || !Number.isFinite(value) ? 18 : Math.max(0, Math.min(60, Math.round(value)));
}

export function allRadii(raw: unknown): Radii {
	const radius = readRadius("notch", raw);
	const radii = Object.fromEntries(radiusParts.map((part) => [part, radius])) as Radii;
	// The open Notch is rounder than the closed one: 28 for 18, and always so.
	radii.card = Math.min(radiusSettings.card.max, Math.round((radius * 28) / 18));
	return radii;
}

export function loadLocalRadii(): Radii {
	return allRadii(
		localStorage.getItem(GLOBAL_RADIUS_KEY) ?? localStorage.getItem("bloom-notch-radius")
	);
}
