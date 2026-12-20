import { useCallback, useEffect, useRef, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { Activity, Sparkles, History } from "lucide-react";
import { BloomButton, BloomNotice, BloomSwitch } from "../design-system/controls";
import { trackSettingsSave } from "./pendingSaves";
import "./UsageSettings.css";
interface Preferences {
	revision: number;
	recording: boolean;
	suggestions: boolean;
	history_count: number;
	excluded: { key: string; name: string }[];
	catalog: { id: string; name: string }[];
	catalog_loading: boolean;
}
type Action =
	| { op: "recording"; enabled: boolean }
	| { op: "suggestions"; enabled: boolean }
	| { op: "clear" }
	| { op: "exclude"; id: string }
	| { op: "include"; key: string };
function parse(value: unknown): Preferences {
	if (!value || typeof value !== "object") throw Error("Invalid usage preferences response.");
	const v = value as Preferences;
	if (
		!Number.isSafeInteger(v.revision) ||
		v.revision < 0 ||
		typeof v.recording !== "boolean" ||
		typeof v.suggestions !== "boolean" ||
		!Number.isInteger(v.history_count) ||
		v.history_count < 0 ||
		v.history_count > 128 ||
		!Array.isArray(v.excluded) ||
		v.excluded.length > 64 ||
		!v.excluded.every((e) => /^exc-[0-9a-f]{32}$/.test(e.key) && typeof e.name === "string") ||
		!Array.isArray(v.catalog) ||
		!v.catalog.every((e) => /^app-[0-9a-f]{16}$/.test(e.id) && typeof e.name === "string") ||
		typeof v.catalog_loading !== "boolean"
	)
		throw Error("Invalid usage preferences response.");
	return v;
}
export function UsageSettings() {
	const [data, setData] = useState<Preferences | null>(null),
		[busy, setBusy] = useState(false),
		[error, setError] = useState("");
	const [manage, setManage] = useState(false),
		[selected, setSelected] = useState(""),
		[confirmClear, setConfirmClear] = useState(false);
	const alive = useRef(false),
		latest = useRef<Preferences | null>(null),
		saving = useRef(false),
		reading = useRef(false),
		queued = useRef(false),
		showCatalog = useRef(false);
	const accept = useCallback((value: unknown, keepCatalog = false) => {
		const next = parse(value);
		if (!alive.current || (latest.current && next.revision < latest.current.revision)) return;
		const merged =
			keepCatalog && latest.current
				? {
						...next,
						catalog: latest.current.catalog,
						catalog_loading: latest.current.catalog_loading
					}
				: next;
		latest.current = merged;
		setData(merged);
	}, []);
	const refresh = useCallback(
		async (refreshCatalog = false) => {
			if (reading.current || saving.current) {
				queued.current = true;
				return;
			}
			reading.current = true;
			try {
				accept(
					await invoke("launcher_usage_settings_snapshot", {
						withCatalog: showCatalog.current,
						refreshCatalog
					})
				);
				if (alive.current) setError("");
			} catch (e) {
				if (alive.current) setError(String(e));
			} finally {
				reading.current = false;
				if (queued.current && alive.current) {
					queued.current = false;
					void refresh();
				}
			}
		},
		[accept]
	);
	useEffect(() => {
		alive.current = true;
		let disposed = false;
		const stops: (() => void)[] = [];
		void (async () => {
			try {
				for (const event of ["launcher-usage-changed", "installed-apps-updated"]) {
					const stop = await listen(event, () => {
						if (event === "launcher-usage-changed" || showCatalog.current) void refresh();
					});
					if (disposed) stop();
					else stops.push(stop);
				}
				if (!disposed) await refresh();
			} catch (e) {
				if (!disposed) setError(String(e));
			}
		})();
		return () => {
			disposed = true;
			alive.current = false;
			stops.forEach((stop) => stop());
		};
	}, [refresh]);
	const mutate = async (action: Action) => {
		if (saving.current || !latest.current) return;
		saving.current = true;
		setBusy(true);
		setError("");
		try {
			accept(
				await trackSettingsSave(
					invoke("launcher_usage_configure", {
						request: { expectedRevision: latest.current.revision, action }
					})
				),
				true
			);
			if (alive.current) setConfirmClear(false);
		} catch (e) {
			if (alive.current) setError(String(e));
		} finally {
			saving.current = false;
			if (alive.current) {
				setBusy(false);
				if (queued.current) {
					queued.current = false;
					void refresh();
				}
			}
		}
	};
	const disabled = busy || !data;
	return (
		<section className="usage-settings" aria-label="Usage & Suggestions">
			<div className="setting-group-label">Usage &amp; Suggestions</div>
			<div className="setting-group">
				<div className="setting-item">
					<div className="setting-icon-bg">
						<Activity size={14} />
					</div>
					<div className="setting-info">
						<span className="setting-label">Record local usage</span>
						<span className="setting-desc">
							Off by default. Saves successful launch requests from Launcher and compatible Dock
							actions on this device.
						</span>
					</div>
					<BloomSwitch
						aria-label="Record local usage"
						checked={data?.recording ?? false}
						disabled={disabled}
						onChange={(e) => void mutate({ op: "recording", enabled: e.target.checked })}
					/>
				</div>
				<div className="usage-privacy-copy">
					No system-wide activity monitoring or network requests. Turning recording off hides usage
					sections and stops new records; saved history remains until you clear it.
				</div>
				<div className="setting-item">
					<div className="setting-icon-bg">
						<Sparkles size={14} />
					</div>
					<div className="setting-info">
						<span className="setting-label">Show suggestions</span>
						<span className="setting-desc">
							Rank apps using local frequency and recency. Requires local usage recording.
						</span>
					</div>
					<BloomSwitch
						aria-label="Show suggestions"
						checked={data?.suggestions ?? false}
						disabled={disabled || !data?.recording}
						onChange={(e) => void mutate({ op: "suggestions", enabled: e.target.checked })}
					/>
				</div>
				<div className="setting-item">
					<div className="setting-icon-bg">
						<History size={14} />
					</div>
					<div className="setting-info">
						<span className="setting-label">Clear usage history</span>
						<span className="setting-desc">
							{data
								? data.history_count + " applications in local history"
								: "Reading usage settings…"}
							. Global pins are preserved.
						</span>
					</div>
					<BloomButton
						variant="danger"
						disabled={disabled || !data?.history_count}
						onClick={() => setConfirmClear(true)}
					>
						Clear history
					</BloomButton>
				</div>
				{confirmClear && (
					<div className="usage-clear-confirm" role="group" aria-label="Clear usage confirmation">
						<BloomNotice tone="warning">
							Remove saved frequency and recent-launch data? Global pins, shortcut preferences and
							exclusions stay unchanged.
						</BloomNotice>
						<div>
							<BloomButton disabled={busy} onClick={() => setConfirmClear(false)}>
								Cancel
							</BloomButton>
							<BloomButton
								variant="danger"
								disabled={busy}
								onClick={() => void mutate({ op: "clear" })}
							>
								Clear local history
							</BloomButton>
						</div>
					</div>
				)}
				<details
					className="usage-exclusions"
					onToggle={(e) => {
						const open = e.currentTarget.open;
						showCatalog.current = open;
						setManage(open);
						if (open) void refresh();
					}}
				>
					<summary>Excluded applications{data ? " (" + data.excluded.length + ")" : ""}</summary>
					<p>
						Excluded apps are not recorded or suggested. Excluding an app also removes its saved
						usage. Removing an exclusion does not restore old history.
					</p>
					{manage && (
						<>
							<div className="usage-exclude-add">
								<select
									aria-label="Application to exclude"
									value={selected}
									disabled={disabled || data?.catalog_loading}
									onChange={(e) => setSelected(e.target.value)}
								>
									<option value="">
										{data?.catalog_loading ? "Loading applications…" : "Choose an application…"}
									</option>
									{data?.catalog.map((a) => (
										<option key={a.id} value={a.id}>
											{a.name}
										</option>
									))}
								</select>
								<BloomButton
									disabled={disabled || !selected}
									onClick={() => void mutate({ op: "exclude", id: selected })}
								>
									Exclude
								</BloomButton>
								<BloomButton
									disabled={busy || data?.catalog_loading}
									onClick={() => void refresh(true)}
								>
									Refresh apps
								</BloomButton>
							</div>
							<ul>
								{data?.excluded.map((e) => (
									<li key={e.key}>
										<span dir="auto">{e.name}</span>
										<BloomButton
											disabled={disabled}
											aria-label={"Remove exclusion for " + e.name}
											onClick={() => void mutate({ op: "include", key: e.key })}
										>
											Remove
										</BloomButton>
									</li>
								))}
							</ul>
							{data?.excluded.length === 0 && <p>No applications excluded.</p>}
						</>
					)}
				</details>
			</div>
			{error && (
				<div className="usage-settings-error">
					<BloomNotice tone="danger" role="alert">
						{error}
					</BloomNotice>
					<BloomButton disabled={busy} onClick={() => void refresh()}>
						Reload usage settings
					</BloomButton>
				</div>
			)}
		</section>
	);
}
