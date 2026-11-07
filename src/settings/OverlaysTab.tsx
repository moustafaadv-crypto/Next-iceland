import { Volume2, Sun, ArrowLeftToLine, ArrowRightToLine } from "lucide-react";
import { SettingRow } from "./SettingRow";
import { RadiusSettingRow } from "./RadiusSettingRow";
import type { Radii, RadiusPart } from "../radiusSettings";

interface OverlaysTabProps {
	overlayDisplays: string;
	setOverlayDisplaysValue: (value: string) => void;
	volumeOverlayEnabled: boolean;
	toggleVolumeOverlay: () => void;
	volumeEdgeEnabled: boolean;
	toggleVolumeEdge: () => void;
	brightnessOverlayEnabled: boolean;
	toggleBrightnessOverlay: () => void;
	brightnessEdgeEnabled: boolean;
	toggleBrightnessEdge: () => void;
	radii: Radii;
	handleRadiusChange: (part: RadiusPart, value: number) => void;
}

export function OverlaysTab({
	overlayDisplays,
	setOverlayDisplaysValue,
	volumeOverlayEnabled,
	toggleVolumeOverlay,
	volumeEdgeEnabled,
	toggleVolumeEdge,
	brightnessOverlayEnabled,
	toggleBrightnessOverlay,
	brightnessEdgeEnabled,
	toggleBrightnessEdge,
	radii,
	handleRadiusChange
}: OverlaysTabProps) {
	return (
		<>
			<div className="setting-group-label">Overlays</div>
			<div className="setting-group">
				<SettingRow icon={Volume2} label="Displays" desc="Same volume and brightness controls on the selected displays">
					<select className="settings-select" value={overlayDisplays} onChange={(event) => setOverlayDisplaysValue(event.target.value)}>
						<option value="primary">Main display</option>
						<option value="both">Both displays</option>
					</select>
				</SettingRow>
				<SettingRow icon={Volume2} label="Volume HUD" desc="Bloom volume overlay">
					<label className="toggle-switch">
						<input type="checkbox" checked={volumeOverlayEnabled} onChange={toggleVolumeOverlay} />
						<span className="slider"></span>
					</label>
				</SettingRow>
				{volumeOverlayEnabled && <RadiusSettingRow part="volume" label="Volume HUD radius" radii={radii} onChange={handleRadiusChange} />}

				{volumeOverlayEnabled && (
					<SettingRow
						icon={ArrowLeftToLine}
						label="Show on Edge Hover"
						desc="Slide in from left edge"
					>
						<label className="toggle-switch">
							<input type="checkbox" checked={volumeEdgeEnabled} onChange={toggleVolumeEdge} />
							<span className="slider"></span>
						</label>
					</SettingRow>
				)}

				<SettingRow icon={Sun} label="Brightness HUD" desc="Bloom brightness overlay">
					<label className="toggle-switch">
						<input
							type="checkbox"
							checked={brightnessOverlayEnabled}
							onChange={toggleBrightnessOverlay}
						/>
						<span className="slider"></span>
					</label>
				</SettingRow>
				{brightnessOverlayEnabled && <RadiusSettingRow part="brightness" label="Brightness HUD radius" radii={radii} onChange={handleRadiusChange} />}

				{brightnessOverlayEnabled && (
					<SettingRow
						icon={ArrowRightToLine}
						label="Show on Edge Hover"
						desc="Slide in from right edge"
						divider={false}
					>
						<label className="toggle-switch">
							<input
								type="checkbox"
								checked={brightnessEdgeEnabled}
								onChange={toggleBrightnessEdge}
							/>
							<span className="slider"></span>
						</label>
					</SettingRow>
				)}
			</div>
		</>
	);
}
