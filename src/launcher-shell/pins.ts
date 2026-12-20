/** Rust owns persisted identities. Frontend sees opaque pin handles and live catalog ids only. */
export interface PinEntry {
	id: string;
	name: string;
	catalog_id: string | null;
}
export interface PinsSnapshot {
	revision: number;
	entries: PinEntry[];
	shortcut: string | null;
}
export type PinAction =
	| { op: "pin"; id: string }
	| { op: "unpin"; key: string }
	| { op: "reorder"; order: string[] };
export interface PinsBoundary {
	snapshot(): Promise<unknown>;
	mutate(expectedRevision: number, action: PinAction): Promise<unknown>;
}
export interface PinsState {
	data: PinsSnapshot | null;
	loading: boolean;
	busy: boolean;
	error: string | null;
}
export const isPinKey = (id: string) => /^pin-[0-9a-f]{32}$/.test(id);
export function parsePins(value: unknown): PinsSnapshot {
	if (!value || typeof value !== "object") throw Error("Invalid Launcher pins response.");
	const v = value as PinsSnapshot;
	if (
		!Number.isSafeInteger(v.revision) ||
		v.revision < 0 ||
		!(v.shortcut === null || typeof v.shortcut === "string") ||
		!Array.isArray(v.entries) ||
		v.entries.length > 64 ||
		!v.entries.every(
			(e) =>
				e &&
				typeof e.id === "string" &&
				isPinKey(e.id) &&
				typeof e.name === "string" &&
				!!e.name.trim() &&
				(e.catalog_id === null ||
					(typeof e.catalog_id === "string" && /^app-[0-9a-f]{16}$/.test(e.catalog_id)))
		) ||
		new Set(v.entries.map((e) => e.id)).size !== v.entries.length
	)
		throw Error("Invalid Launcher pins response.");
	const live = v.entries.map((e) => e.catalog_id).filter((id) => id !== null);
	if (new Set(live).size !== live.length)
		throw Error("Duplicate applications in Launcher pins response.");
	return {
		revision: v.revision,
		shortcut: v.shortcut,
		entries: v.entries.map(({ id, name, catalog_id }) => ({ id, name, catalog_id }))
	};
}
export function reorderedPins(entries: readonly PinEntry[], key: string, to: number): string[] {
	const list = entries.map((e) => e.id),
		from = list.indexOf(key);
	if (from < 0 || to < 0 || to >= list.length) return list;
	list.splice(from, 1);
	list.splice(to, 0, key);
	return list;
}
/** One home-section boundary; later milestones may add independent data sources. */
export function homePins(entries: readonly PinEntry[], columns: number, expanded: boolean) {
	const count = Math.max(2, Math.min(6, columns)) * 2;
	return {
		visible: expanded ? entries : entries.slice(0, count),
		hidden: Math.max(0, entries.length - count)
	};
}
export class PinsController {
	state: PinsState = { data: null, loading: true, busy: false, error: null };
	private alive = true;
	private running = false;
	private queued = false;
	constructor(
		private boundary: PinsBoundary,
		private changed: (s: PinsState) => void
	) {}
	private publish() {
		if (this.alive) this.changed({ ...this.state });
	}
	async refresh() {
		if (!this.alive) return;
		if (this.running || this.state.busy) {
			this.queued = true;
			return;
		}
		this.running = true;
		this.state = { ...this.state, loading: true };
		this.publish();
		try {
			const data = parsePins(await this.boundary.snapshot());
			if (this.alive && (!this.state.data || data.revision >= this.state.data.revision))
				this.state = { ...this.state, data, error: null };
		} catch (error) {
			if (this.alive)
				this.state = {
					...this.state,
					error:
						typeof error === "string"
							? error
							: error instanceof Error
								? error.message
								: "Could not load Launcher pins."
				};
		} finally {
			this.running = false;
			if (this.alive) {
				this.state = { ...this.state, loading: false };
				this.publish();
				if (this.queued) {
					this.queued = false;
					void this.refresh();
				}
			}
		}
	}
	async mutate(action: PinAction) {
		if (!this.alive || this.running || this.state.busy || !this.state.data || this.state.error)
			return;
		this.state = { ...this.state, busy: true, error: null };
		this.publish();
		try {
			const data = parsePins(await this.boundary.mutate(this.state.data!.revision, action));
			if (this.alive) this.state = { ...this.state, data };
		} catch (error) {
			if (this.alive)
				this.state = {
					...this.state,
					error:
						typeof error === "string"
							? error
							: error instanceof Error
								? error.message
								: "Could not confirm the pin change. Reload pins before trying again."
				};
		} finally {
			if (this.alive) {
				this.state = { ...this.state, busy: false };
				this.publish();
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
