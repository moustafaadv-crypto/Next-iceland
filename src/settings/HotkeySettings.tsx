import { useCallback, useEffect, useRef, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { Keyboard } from "lucide-react";
import { BloomButton } from "../design-system/controls";
import { SettingRow } from "./SettingRow";
import { trackSettingsSave } from "./pendingSaves";
import {
	acceptHotkeyStatus,
	DEFAULT_HOTKEY,
	hotkeyStatusText,
	hotkeyToggleEnabled
} from "./hotkeyStatus";
import type { HotkeyConfig, HotkeyStatus } from "./hotkeyStatus";
import "./HotkeySettings.css";
import { UsageSettings } from "./UsageSettings";

export function HotkeySettings() {
	const [status, setStatus] = useState<HotkeyStatus | null>(null);
	const [shortcut, setShortcut] = useState(DEFAULT_HOTKEY);
	const [busy, setBusy] = useState(false);
	const [error, setError] = useState("");
	const mounted = useRef(false);
	const latest = useRef<HotkeyStatus | null>(null);
	const dirty = useRef(false);
	const saving = useRef(false);
	const waitingForFinal = useRef(false);
	const receive = useCallback((incoming: HotkeyStatus) => {
		if (!mounted.current || !acceptHotkeyStatus(latest.current, incoming)) return;
		latest.current = incoming;
		setStatus(incoming);
		if (waitingForFinal.current && !incoming.pending) {
			waitingForFinal.current = false;
			setError("");
		}
		if (!dirty.current && incoming.config) setShortcut(incoming.config.shortcut);
	}, []);
	const refresh = useCallback(async () => {
		try {
			receive(await invoke<HotkeyStatus>("hotkey_status"));
		} catch (reason) {
			if (mounted.current) setError(String(reason));
		}
	}, [receive]);
	useEffect(() => {
		mounted.current = true;
		let disposed = false;
		let stop: (() => void) | undefined;
		void (async () => {
			try {
				stop = await listen<HotkeyStatus>("launcher-hotkey-status", (event) => {
					if (!disposed) receive(event.payload);
				});
				if (disposed) {
					stop();
					return;
				}
				await refresh();
			} catch (reason) {
				if (!disposed) setError(String(reason));
			}
		})();
		return () => {
			disposed = true;
			mounted.current = false;
			stop?.();
		};
	}, [receive, refresh]);

	const save = async (config: HotkeyConfig) => {
		if (saving.current) return;
		saving.current = true;
		setBusy(true);
		setError("");
		try {
			const result = await trackSettingsSave(invoke<HotkeyStatus>("hotkey_configure", { config }));
			if (!mounted.current) return;
			receive(result);
			if (
				!result.error &&
				result.running &&
				result.config &&
				acceptHotkeyStatus(latest.current, result)
			) {
				dirty.current = false;
				setShortcut(result.config.shortcut);
			}
		} catch (reason) {
			waitingForFinal.current = String(reason).includes("still processing");
			if (mounted.current) setError(String(reason));
			await refresh(); // A timeout can mean still executing, never assume rollback.
		} finally {
			saving.current = false;
			if (mounted.current) setBusy(false);
		}
	};
	const disabled = busy || !status?.running || !!status?.pending || !!status?.cleanup_pending;
	return (
		<>
			<div className="setting-group-label">Keyboard shortcut</div>
			<div className="setting-group hotkey-settings">
				<SettingRow
					icon={Keyboard}
					label="Enable Launcher shortcut"
					desc="Open app search from anywhere. Off by default."
				>
					<label className="toggle-switch">
						<input
							type="checkbox"
							aria-label="Enable Launcher shortcut"
							checked={hotkeyToggleEnabled(status)}
							disabled={disabled}
							onChange={(event) =>
								void save({
									enabled: event.target.checked,
									shortcut: event.target.checked
										? shortcut
										: (status?.config?.shortcut ?? status?.active_shortcut ?? DEFAULT_HOTKEY)
								})
							}
						/>
						<span className="slider" />
					</label>
				</SettingRow>
				<div className="hotkey-editor">
					<label htmlFor="launcher-hotkey-shortcut">Shortcut</label>
					<div className="hotkey-editor-controls">
						<input
							id="launcher-hotkey-shortcut"
							value={shortcut}
							maxLength={64}
							dir="ltr"
							spellCheck={false}
							aria-describedby="launcher-hotkey-help"
							disabled={disabled}
							onChange={(event) => {
								dirty.current = true;
								setShortcut(event.target.value);
							}}
						/>
						<BloomButton
							variant="primary"
							type="button"
							disabled={disabled || !shortcut.trim()}
							onClick={() => void save({ enabled: hotkeyToggleEnabled(status), shortcut })}
						>
							Apply shortcut
						</BloomButton>
					</div>
					<p id="launcher-hotkey-help">
						Use Ctrl, Alt or Shift with Space, a letter, a number or F1–F11. Windows-key shortcuts
						stay with Windows and Dock. If a shortcut is taken, your working shortcut stays active.
					</p>
					<div role="status" aria-live="polite">
						{status ? (
							<>
								<bdi>{hotkeyStatusText(status)}</bdi>
								{status.pending && <p>Applying a change… wait for the final status.</p>}
								{status.config && (
									<p>
										Saved shortcut: <bdi>{status.config.shortcut}</bdi>
									</p>
								)}
							</>
						) : (
							"Reading shortcut status…"
						)}
					</div>
					{(error || status?.error) && (
						<p className="hotkey-error" role="alert">
							{error || status?.error}
						</p>
					)}
					<details className="hotkey-diagnostics">
						<summary>Diagnostics</summary>
						<p>Activations this session: {status?.activations ?? 0}</p>
						<BloomButton
							type="button"
							className="hotkey-refresh"
							disabled={busy}
							onClick={() => {
								setError("");
								void refresh();
							}}
						>
							Refresh status
						</BloomButton>
					</details>
				</div>
			</div>
			<UsageSettings />
		</>
	);
}
