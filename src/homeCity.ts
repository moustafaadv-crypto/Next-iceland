/** Where the weather starts until the user picks a city. */
export interface City {
	lat: number;
	lon: number;
	city: string;
}

export const CAIRO: City = { lat: 30.0444, lon: 31.2357, city: "Cairo" };

/** Time zones whose name is not the city people expect, or that must work
 * before the first lookup. */
const KNOWN: Record<string, City> = {
	"Africa/Cairo": CAIRO,
	"Asia/Riyadh": { lat: 24.7136, lon: 46.6753, city: "Riyadh" },
	"Asia/Dubai": { lat: 25.2048, lon: 55.2708, city: "Dubai" },
	"Asia/Kuwait": { lat: 29.3759, lon: 47.9774, city: "Kuwait City" },
	"Asia/Qatar": { lat: 25.2854, lon: 51.531, city: "Doha" },
	"Asia/Bahrain": { lat: 26.2285, lon: 50.586, city: "Manama" },
	"Asia/Muscat": { lat: 23.588, lon: 58.3829, city: "Muscat" },
	"Asia/Amman": { lat: 31.9454, lon: 35.9284, city: "Amman" },
	"Asia/Beirut": { lat: 33.8938, lon: 35.5018, city: "Beirut" },
	"Asia/Baghdad": { lat: 33.3152, lon: 44.3661, city: "Baghdad" },
	"Asia/Calcutta": { lat: 28.6139, lon: 77.209, city: "Delhi" },
	"Asia/Kolkata": { lat: 28.6139, lon: 77.209, city: "Delhi" }
};

/** "America/Argentina/Buenos_Aires" -> "Buenos Aires"; null when it names no city. */
export function zoneCity(zone: string): string | null {
	const parts = zone.split("/");
	if (parts.length < 2 || parts[0] === "Etc") return null;
	return parts[parts.length - 1].replace(/_/g, " ");
}

/**
 * The city of the Windows time zone. It replaces asking two services where
 * this PC's internet address is; only a city name is looked up, with the same
 * weather provider.
 */
export async function homeCity(
	zone: string,
	search: (name: string) => Promise<unknown>
): Promise<City> {
	if (KNOWN[zone]) return KNOWN[zone];
	const name = zoneCity(zone);
	if (!name) return CAIRO;
	const reply = (await search(name).catch(() => null)) as {
		results?: { latitude?: unknown; longitude?: unknown; timezone?: unknown }[];
	} | null;
	const places = Array.isArray(reply?.results) ? reply.results : [];
	const place = places.find((item) => item.timezone === zone) ?? places[0];
	const lat = Number(place?.latitude ?? NaN);
	const lon = Number(place?.longitude ?? NaN);
	return Math.abs(lat) <= 90 && Math.abs(lon) <= 180 ? { lat, lon, city: name } : CAIRO;
}
