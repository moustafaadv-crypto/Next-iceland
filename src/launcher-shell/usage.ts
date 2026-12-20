import type { PinEntry } from "./pins";
export interface UsageEntry {
	id: string;
	name: string;
	catalog_id: string;
	frequency: number;
	last_launch_ms: number;
	reason: string;
}
export interface UsageSnapshot {
	revision: number;
	recording: boolean;
	suggestions_enabled: boolean;
	suggestions: UsageEntry[];
	recent: UsageEntry[];
}
export const isUsageKey = (key: string) => /^use-[0-9a-f]{32}$/.test(key);
export function parseUsage(value: unknown): UsageSnapshot {
	if (!value || typeof value !== "object") throw Error("Invalid local usage response.");
	const d = value as UsageSnapshot;
	if (
		!Number.isSafeInteger(d.revision) ||
		d.revision < 0 ||
		typeof d.recording !== "boolean" ||
		typeof d.suggestions_enabled !== "boolean" ||
		![d.suggestions, d.recent].every(
			(list) =>
				Array.isArray(list) &&
				list.length <= 5 &&
				list.every(
					(e) =>
						e &&
						typeof e.id === "string" &&
						isUsageKey(e.id) &&
						typeof e.name === "string" &&
						!!e.name.trim() &&
						/^app-[0-9a-f]{16}$/.test(e.catalog_id) &&
						Number.isSafeInteger(e.frequency) &&
						e.frequency > 0 &&
						e.frequency <= 1_000_000 &&
						Number.isSafeInteger(e.last_launch_ms) &&
						e.last_launch_ms > 0 &&
						typeof e.reason === "string"
				)
		)
	)
		throw Error("Invalid local usage response.");
	const all = [...d.suggestions, ...d.recent];
	if (
		new Set(all.map((e) => e.id)).size !== all.length ||
		new Set(all.map((e) => e.catalog_id)).size !== all.length
	)
		throw Error("Duplicate local usage applications.");
	const copy = (e: UsageEntry) => ({
		id: e.id,
		name: e.name,
		catalog_id: e.catalog_id,
		frequency: e.frequency,
		last_launch_ms: e.last_launch_ms,
		reason: e.reason
	});
	return {
		revision: d.revision,
		recording: d.recording,
		suggestions_enabled: d.suggestions_enabled,
		suggestions: d.suggestions.map(copy),
		recent: d.recent.map(copy)
	};
}
// Rust ranks; this render-boundary filter prevents transient duplicates while a pin save refreshes Home.
export function usageSections(pins: readonly PinEntry[], data: UsageSnapshot | null) {
	const seen = new Set(pins.map((p) => p.catalog_id).filter(Boolean));
	const take = (entries: UsageEntry[]) =>
		entries.filter((e) => {
			if (seen.has(e.catalog_id)) return false;
			seen.add(e.catalog_id);
			return true;
		});
	return {
		suggestions: data?.recording && data.suggestions_enabled ? take(data.suggestions) : [],
		recent: data?.recording ? take(data.recent) : []
	};
}
export interface UsageState {
	data: UsageSnapshot | null;
	error: string | null;
	loading: boolean;
}
export class UsageController {
	state: UsageState = { data: null, error: null, loading: true };
	private alive = true;
	private pending = false;
	private queued = false;
	constructor(
		private snapshot: () => Promise<unknown>,
		private changed: (s: UsageState) => void
	) {}
	async refresh() {
		if (!this.alive) return;
		if (this.pending) {
			this.queued = true;
			return;
		}
		this.pending = true;
		try {
			const data = parseUsage(await this.snapshot());
			if (this.alive && (!this.state.data || data.revision >= this.state.data.revision))
				this.state = { data, error: null, loading: false };
		} catch (e) {
			if (this.alive)
				this.state = {
					...this.state,
					error:
						typeof e === "string"
							? e
							: e instanceof Error
								? e.message
								: "Local usage is unavailable.",
					loading: false
				};
		} finally {
			this.pending = false;
			if (this.alive) {
				this.changed({ ...this.state });
				if (this.queued) {
					this.queued = false;
					void this.refresh();
				}
			}
		}
	}
	dispose() {
		this.alive = false;
		this.queued = false;
	}
}
