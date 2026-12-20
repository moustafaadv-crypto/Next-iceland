// Synthetic usage IPC for production component previews. Never accesses real app data.
import { emit } from "@tauri-apps/api/event";
type App = { id: string; name: string };
export class UsageFixture {
	revision = 1;
	recording: boolean;
	suggestions = true;
	excluded: { key: string; name: string; id: string }[] = [];
	records: {
		id: string;
		name: string;
		catalog_id: string;
		frequency: number;
		last_launch_ms: number;
		reason: string;
	}[];
	constructor(
		public apps: App[],
		populated: boolean,
		private pins: () => { catalog_id: string | null }[] = () => []
	) {
		this.recording = populated;
		this.records = populated
			? apps.slice(3, 13).map((a, n) => ({
					id: "use-" + (n + 1).toString(16).padStart(32, "0"),
					name: a.name,
					catalog_id: a.id,
					frequency: 20 - n,
					last_launch_ms: 1714000000000 - n * 60000,
					reason:
						"Based on " +
						(20 - n) +
						" successful Bloom launches and recent activity on this device."
				}))
			: [];
	}
	get home() {
		const used = new Set(this.pins().map((p) => p.catalog_id));
		const all = this.records.filter((r) => !used.has(r.catalog_id));
		return {
			revision: this.revision,
			recording: this.recording,
			suggestions_enabled: this.suggestions,
			suggestions: this.recording && this.suggestions ? all.slice(0, 5) : [],
			recent: this.recording ? all.slice(this.suggestions ? 5 : 0, this.suggestions ? 10 : 5) : []
		};
	}
	prefs(withCatalog = false) {
		return {
			revision: this.revision,
			recording: this.recording,
			suggestions: this.suggestions,
			history_count: this.records.length,
			excluded: this.excluded.map(({ key, name }) => ({ key, name })),
			catalog: withCatalog ? this.apps : [],
			catalog_loading: false
		};
	}
	async command(cmd: string, args: Record<string, any>) {
		if (cmd === "launcher_usage_snapshot") return structuredClone(this.home);
		if (cmd === "launcher_usage_settings_snapshot")
			return structuredClone(this.prefs(args.withCatalog));
		if (cmd !== "launcher_usage_configure") throw Error("Unexpected synthetic usage command");
		if (args.request.expectedRevision !== this.revision)
			throw "Usage data changed. Reload and try again.";
		const a = args.request.action;
		if (a.op === "recording") this.recording = a.enabled;
		if (a.op === "suggestions") this.suggestions = a.enabled;
		if (a.op === "clear") this.records = [];
		if (a.op === "exclude") {
			const app = this.apps.find((x) => x.id === a.id)!;
			this.records = this.records.filter((r) => r.catalog_id !== a.id);
			if (!this.excluded.some((e) => e.id === a.id))
				this.excluded.push({
					key: "exc-" + (this.revision + 1).toString(16).padStart(32, "0"),
					name: app.name,
					id: app.id
				});
		}
		if (a.op === "include") this.excluded = this.excluded.filter((e) => e.key !== a.key);
		this.revision++;
		void emit("launcher-usage-changed", { revision: this.revision });
		return structuredClone(this.prefs());
	}
}
