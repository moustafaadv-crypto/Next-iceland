import { Volume2, Sun, ArrowLeftToLine, ArrowRightToLine } from "lucide-react";
import { SettingRow } from "./SettingRow";
import { DisplaySelector } from "./DisplaySelector";
import { RadiusSettingRow } from "./RadiusSettingRow";
import type { Radii, RadiusPart } from "../radiusSettings";

interface OverlaysTabProps {
	overlayDisplays: string;
	setOverlayDisplaysValue: (value: string) => void;
	volumeSide: string;
	setVolumeSideValue: (value: string) => void;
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
	volumeSide,
	setVolumeSideValue,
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
					<DisplaySelector value={overlayDisplays} onChange={setOverlayDisplaysValue} label="Overlay displays" />
				</SettingRow>
				<SettingRow icon={Volume2} label="HUD sides" desc="Choose which side shows volume and brightness">
					<select className="settings-select" value={volumeSide} onChange={(event) => setVolumeSideValue(event.target.value)}>
						<option value="left">Volume left, brightness right</option>
						<option value="right">Volume right, brightness left</option>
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
						icon={volumeSide === "left" ? ArrowLeftToLine : ArrowRightToLine}
						label="Show on Edge Hover"
						desc={`Slide in from ${volumeSide} edge`}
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
						icon={volumeSide === "left" ? ArrowRightToLine : ArrowLeftToLine}
						label="Show on Edge Hover"
						desc={`Slide in from ${volumeSide === "left" ? "right" : "left"} edge`}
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
