import { FileDown, Upload, RotateCcw } from "lucide-react";
import { SettingRow } from "./SettingRow";
import type { useSettings } from "./useSettings";
export function RecoverySettings({ settings }: { settings: ReturnType<typeof useSettings> }) {
	const {
		exportStatus,
		importStatus,
		handleExportSettings,
		handleImportSettings,
		resetToDefaults,
		transferBusy
	} = settings;
	const getExportLabel = () => {
		if (exportStatus === "exporting") return "Exporting...";
		if (exportStatus === "success") return "Exported!";
		if (exportStatus === "error") return "Export failed. Try again.";
		return "Export Settings";
	};

	const getImportLabel = () => {
		if (importStatus === "importing") return "Importing...";
		if (importStatus === "success") return "Imported!";
		if (importStatus === "error") return "Import failed. Check the file and try again.";
		return "Import Settings";
	};
	return (
		<>
			{" "}
			<div className="setting-group-label setting-group-label--spaced">Backup & recovery</div>
			<div className="setting-group">
				<SettingRow
					icon={FileDown}
					label={getExportLabel()}
					desc="Save settings to a file"
					action
					disabled={transferBusy}
					onClick={handleExportSettings}
				/>
				<SettingRow
					icon={Upload}
					label={getImportLabel()}
					desc="Load a backup; current settings are saved first"
					action
					disabled={transferBusy}
					divider={false}
					onClick={handleImportSettings}
				/>
			</div>
			<div className="setting-group-label">Reset</div>
			<div className="setting-group">
				<SettingRow
					icon={RotateCcw}
					label="Reset to Defaults"
					desc="Restore all settings and restart Bloom"
					action
					danger
					onClick={resetToDefaults}
				/>
			</div>
		</>
	);
}
