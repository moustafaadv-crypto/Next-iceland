import { indexLauncherApps, searchLauncherApps } from "../launcherSearch";
import type { LauncherEntry } from "../launcherSearch";

export interface CatalogApp {
	id: string;
	name: string;
}
export interface CatalogSnapshot {
	revision: number;
	initialized: boolean;
	loading: boolean;
	stale: boolean;
	error: string | null;
	entries: CatalogApp[];
	retrieval_us: number;
	payload_bytes: number;
	refresh_us?: number | null;
}
export interface CatalogBoundary {
	snapshot(refresh: boolean): Promise<unknown>;
	icons(ids: string[]): Promise<Record<string, string>>;
	listen(
		event: "installed-apps-updated" | "launcher-catalog-status",
		callback: () => void
	): Promise<() => void>;
}
export interface CatalogState {
	query: string;
	entries: CatalogApp[];
	results: CatalogApp[];
	selectedId: string | null;
	icons: ReadonlyMap<string, string | null>;
	loading: boolean;
	stale: boolean;
	initialized: boolean;
	error: string | null;
	feedback: string;
	revision: number;
	metrics: {
		searchMs: number;
		indexMs: number;
		retrievalUs: number;
		payloadBytes: number;
		snapshotMs: number;
		refreshUs: number | null;
	};
}

export function parseSnapshot(value: unknown): CatalogSnapshot {
	if (!value || typeof value !== "object") throw new Error("Invalid catalog response.");
	const item = value as Partial<CatalogSnapshot>;
	if (
		!Number.isSafeInteger(item.revision) ||
		(item.revision ?? -1) < 0 ||
		[item.initialized, item.loading, item.stale].some((value) => typeof value !== "boolean") ||
		!(item.error === null || typeof item.error === "string") ||
		!Array.isArray(item.entries) ||
		!item.entries.every(
			(app) =>
				app &&
				typeof app.id === "string" &&
				/^app-[0-9a-f]{16}$/.test(app.id) &&
				typeof app.name === "string" &&
				!!app.name.trim()
		)
	) {
		throw new Error("Could not read the application catalog. Try refreshing.");
	}
	return {
		revision: item.revision!,
		initialized: item.initialized!,
		loading: item.loading!,
		stale: item.stale!,
		error: item.error!,
		entries: item.entries.map(({ id, name }) => ({ id, name })),
		retrieval_us: Number(item.retrieval_us) || 0,
		payload_bytes: Number(item.payload_bytes) || 0,
		refresh_us: item.refresh_us ?? null
	};
}

/** Actual event/request handling used by React and exercised without native APIs. */
export class CatalogController {
	state: CatalogState = {
		query: "",
		entries: [],
		results: [],
		selectedId: null,
		icons: new Map(),
		loading: true,
		stale: false,
		initialized: false,
		error: null,
		feedback: "",
		revision: -1,
		metrics: {
			searchMs: 0,
			indexMs: 0,
			retrievalUs: 0,
			payloadBytes: 0,
			snapshotMs: 0,
			refreshUs: null
		}
	};
	private alive = true;
	private started = false;
	private epoch = 0;
	private request = 0;
	private inFlight = false;
	private dirty = false;
	private refreshQueued = false;
	private stops: (() => void)[] = [];
	private index: LauncherEntry<CatalogApp>[] = [];
	private iconCache = new Map<string, string | null>();
	private iconsInFlight = false;
	private iconBytes = 0;
	private listenerError: string | null = null;
	private visibleIds: string[] | null = null;
	constructor(
		private boundary: CatalogBoundary,
		private changed: (state: CatalogState) => void
	) {}
	private publish() {
		if (this.alive) {
			this.state = { ...this.state, icons: new Map(this.iconCache) };
			this.changed(this.state);
		}
	}
	async start() {
		if (this.started || !this.alive) return;
		this.started = true;
		const epoch = this.epoch;
		try {
			for (const event of ["installed-apps-updated", "launcher-catalog-status"] as const) {
				const stop = await this.boundary.listen(event, () => {
					void this.load(false);
				});
				if (!this.alive || epoch !== this.epoch) {
					stop();
					return;
				}
				this.stops.push(stop);
			}
		} catch {
			this.stops.splice(0).forEach((stop) => stop());
			this.listenerError = "Live catalog updates are unavailable. Refresh the list.";
		}
		if (this.alive && epoch === this.epoch) await this.load(false);
	}
	async refresh() {
		if (this.alive) await this.load(true);
	}
	private async load(refresh: boolean) {
		if (!this.alive) return;
		if (this.inFlight) {
			this.dirty = true;
			this.refreshQueued ||= refresh;
			return;
		}
		this.inFlight = true;
		const request = ++this.request;
		const epoch = this.epoch;
		this.state = {
			...this.state,
			loading: true,
			stale: this.state.initialized || this.state.entries.length > 0,
			error: this.listenerError
		};
		this.publish();
		const snapshotStarted = performance.now();
		try {
			const snapshot = parseSnapshot(await this.boundary.snapshot(refresh));
			if (!this.alive || epoch !== this.epoch || request !== this.request) return;
			if (snapshot.revision >= this.state.revision) {
				const before = performance.now();
				this.index = indexLauncherApps(snapshot.entries);
				this.state = {
					...this.state,
					entries: snapshot.entries,
					revision: snapshot.revision,
					initialized: snapshot.initialized,
					loading: snapshot.loading,
					stale: snapshot.stale,
					error: snapshot.error ?? this.listenerError,
					metrics: {
						...this.state.metrics,
						indexMs: performance.now() - before,
						retrievalUs: snapshot.retrieval_us,
						payloadBytes: snapshot.payload_bytes,
						snapshotMs: performance.now() - snapshotStarted,
						refreshUs: snapshot.refresh_us ?? null
					}
				};
				this.recompute(true);
			} else {
				this.state = { ...this.state, loading: false, stale: true };
				this.publish();
			}
		} catch (error) {
			if (this.alive && epoch === this.epoch && request === this.request) {
				this.state = {
					...this.state,
					loading: false,
					stale: this.state.initialized || this.state.entries.length > 0,
					error:
						error instanceof Error ? error.message : "Could not load applications. Try refreshing."
				};
				this.publish();
			}
		} finally {
			this.inFlight = false;
			if (this.alive && epoch === this.epoch && this.dirty) {
				const refresh = this.refreshQueued;
				this.dirty = false;
				this.refreshQueued = false;
				void this.load(refresh);
			}
		}
	}
	private recompute(preserve: boolean) {
		const before = performance.now();
		const results = searchLauncherApps(this.index, this.state.query, 7);
		const selectedId =
			preserve && results.some((app) => app.id === this.state.selectedId)
				? this.state.selectedId
				: (results[0]?.id ?? null);
		this.state = {
			...this.state,
			results,
			selectedId,
			metrics: { ...this.state.metrics, searchMs: performance.now() - before }
		};
		this.publish();
		void this.loadIcons();
	}
	setQuery(query: string) {
		if (!this.alive) return;
		this.visibleIds = null;
		this.state = { ...this.state, query: query.slice(0, 160), feedback: "" };
		this.recompute(false);
	}
	move(delta: number) {
		if (!this.alive || !this.state.results.length) return;
		const current = this.state.results.findIndex((app) => app.id === this.state.selectedId);
		const index =
			(Math.max(0, current) + delta + this.state.results.length) % this.state.results.length;
		this.state = { ...this.state, selectedId: this.state.results[index].id, feedback: "" };
		this.publish();
	}
	select(id: string) {
		if (
			!this.alive ||
			this.state.selectedId === id ||
			!this.state.results.some((app) => app.id === id)
		)
			return;
		this.state = { ...this.state, selectedId: id, feedback: "" };
		this.publish();
	}
	acknowledge() {
		if (!this.alive) return;
		const app = this.state.results.find((app) => app.id === this.state.selectedId);
		if (!app) return;
		this.state = {
			...this.state,
			feedback: `Selected ${app.name}. The app was not opened.`
		};
		this.publish();
	}
	setVisibleIcons(ids: string[]) {
		this.visibleIds = [...new Set(ids)]
			.filter((id) => this.state.entries.some((app) => app.id === id))
			.slice(0, 21);
		void this.loadIcons();
	}
	private async loadIcons() {
		if (!this.alive || this.iconsInFlight) return;
		const ids = (this.visibleIds ?? this.state.results.map((app) => app.id))
			.filter((id) => !this.iconCache.has(id))
			.slice(0, 7);
		if (!ids.length) return;
		this.iconsInFlight = true;
		const epoch = this.epoch;
		try {
			const icons = await this.boundary.icons(ids);
			if (!this.alive || epoch !== this.epoch) return;
			for (const id of ids) {
				const value = icons[id];
				const icon =
					typeof value === "string" &&
					value.length <= 64 * 1024 &&
					value.startsWith("data:image/png;base64,")
						? value
						: null;
				this.iconCache.set(id, icon);
				this.iconBytes += icon?.length ?? 0;
			}
			this.trimIcons();
			this.publish();
		} catch {
			// An unavailable icon is a generic fallback, never a catalog failure.
			if (this.alive && epoch === this.epoch) {
				ids.forEach((id) => this.iconCache.set(id, null));
				this.trimIcons();
				this.publish();
			}
		} finally {
			this.iconsInFlight = false;
			if (this.alive && epoch === this.epoch) void this.loadIcons();
		}
	}
	private trimIcons() {
		while (this.iconCache.size > 128 || this.iconBytes > 2 * 1024 * 1024) {
			const visible = new Set(this.visibleIds ?? this.state.results.map((app) => app.id));
			const first =
				[...this.iconCache.keys()].find((id) => !visible.has(id)) ??
				this.iconCache.keys().next().value;
			if (!first) break;
			this.iconBytes -= this.iconCache.get(first)?.length ?? 0;
			this.iconCache.delete(first);
		}
	}
	dispose() {
		this.alive = false;
		this.epoch++;
		this.request++;
		this.stops.splice(0).forEach((stop) => stop());
		this.iconCache.clear();
		this.iconBytes = 0;
	}
}
