import { Power, RefreshCw, LogOut } from "lucide-react";
import { SettingRow } from "./SettingRow";
import { RecoverySettings } from "./RecoverySettings";
import type { useSettings } from "./useSettings";
export function GeneralTab({ settings }: { settings: ReturnType<typeof useSettings> }) {
	const { autostart, toggleAutostart, autostartBusy, autostartError, restartBloom, quitBloom } =
		settings;
	return (
		<>
			<div className="setting-group-label">Windows startup</div>
			<div className="setting-group" aria-busy={autostartBusy}>
				<SettingRow
					icon={Power}
					label="Launch at Login"
					desc="Open Bloom Next automatically (off by default)"
				>
					<label className="toggle-switch">
						<input
							type="checkbox"
							disabled={autostartBusy}
							checked={autostart}
							onChange={toggleAutostart}
						/>
						<span className="slider"></span>
					</label>
				</SettingRow>
			</div>
			{autostartError && (
				<p role="alert" className="settings-inline-error">
					{autostartError}
				</p>
			)}
			<div className="setting-group-label">App session</div>
			<div className="setting-group">
				<SettingRow
					icon={RefreshCw}
					label="Restart Bloom"
					desc="Reinitialize all components"
					action
					onClick={restartBloom}
				/>
				<SettingRow
					icon={LogOut}
					label="Quit Bloom"
					desc="Exit application completely"
					action
					danger
					onClick={quitBloom}
					divider={false}
				/>
			</div>
			<RecoverySettings settings={settings} />
		</>
	);
}
