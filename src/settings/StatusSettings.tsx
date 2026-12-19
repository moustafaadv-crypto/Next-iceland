import { Clock, BatteryWarning } from "lucide-react";
import { SettingRow } from "./SettingRow";
import type { useSettings } from "./useSettings";
export function StatusSettings({ settings }: { settings: ReturnType<typeof useSettings> }) {
	const { timeFormat24h, toggleTimeFormat24h, lowBatteryThreshold, handleThresholdChange } =
		settings;
	return (
		<>
			<SettingRow icon={Clock} label="24-Hour Time" desc="Use 24-hour clock format">
				<label className="toggle-switch">
					<input type="checkbox" checked={timeFormat24h} onChange={toggleTimeFormat24h} />
					<span className="slider"></span>
				</label>
			</SettingRow>
			<SettingRow
				icon={BatteryWarning}
				label="Low Battery Alert"
				desc={`Trigger at ${lowBatteryThreshold}%`}
				divider={false}
			>
				<input
					type="range"
					min="5"
					max="50"
					step="5"
					value={lowBatteryThreshold}
					onChange={(e) => handleThresholdChange(parseInt(e.target.value))}
					className="settings-slider"
				/>
			</SettingRow>
		</>
	);
}
