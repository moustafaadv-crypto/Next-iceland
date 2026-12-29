import { expect, test } from "bun:test";
import { CAIRO, homeCity, zoneCity } from "../src/homeCity";

const never = () => Promise.reject(Error("offline"));

test("Egypt and Saudi Arabia need no lookup", async () => {
	expect((await homeCity("Africa/Cairo", never)).city).toBe("Cairo");
	expect((await homeCity("Asia/Riyadh", never)).city).toBe("Riyadh");
});

test("other zones look their own city up, in the right zone", async () => {
	const asked: string[] = [];
	const city = await homeCity("America/Argentina/Buenos_Aires", async (name) => {
		asked.push(name);
		return {
			results: [
				{ latitude: 9, longitude: -83, timezone: "America/Costa_Rica" },
				{ latitude: -34.6, longitude: -58.4, timezone: "America/Argentina/Buenos_Aires" }
			]
		};
	});
	expect(asked).toEqual(["Buenos Aires"]);
	expect(city).toEqual({ lat: -34.6, lon: -58.4, city: "Buenos Aires" });
});

test("unknown zones and failed lookups fall back to Cairo", async () => {
	expect(zoneCity("UTC")).toBeNull();
	expect(await homeCity("UTC", never)).toEqual(CAIRO);
	expect(await homeCity("Etc/GMT+3", never)).toEqual(CAIRO);
	expect(await homeCity("Europe/Paris", never)).toEqual(CAIRO);
	expect(await homeCity("Europe/Paris", async () => ({ results: "no" }))).toEqual(CAIRO);
});
