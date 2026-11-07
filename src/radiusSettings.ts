export const radiusSettings = {
	screen: { key: "bloom-screen-corner-radius", default: 38, max: 60 },
	notch: { key: "bloom-notch-radius", default: 18, max: 40 },
	card: { key: "bloom-notch-card-radius", default: 28, max: 48 },
	dock: { key: "bloom-dock-radius", default: 18, max: 40 },
	volume: { key: "bloom-volume-radius", default: 18, max: 40 },
	brightness: { key: "bloom-brightness-radius", default: 18, max: 40 }
} as const;

export type RadiusPart = keyof typeof radiusSettings;
export type Radii = Record<RadiusPart, number>;
export const radiusParts = Object.keys(radiusSettings) as RadiusPart[];

export function readRadius(part: RadiusPart, raw: unknown): number {
	const { max } = radiusSettings[part];
	const value = Number(raw);
	return raw == null || !Number.isFinite(value)
		? radiusSettings[part].default
		: Math.max(0, Math.min(max, Math.round(value)));
}

export function loadLocalRadii(): Radii {
	return Object.fromEntries(radiusParts.map((part) => [part, readRadius(part, localStorage.getItem(radiusSettings[part].key))])) as Radii;
}
