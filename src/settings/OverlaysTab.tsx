import { Volume2, Sun, ArrowLeftToLine, ArrowRightToLine, Timer } from "lucide-react";
import { SettingRow } from "./SettingRow";
import { DisplaySelector } from "./DisplaySelector";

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
	overlayEdgeDelay: number;
	handleOverlayEdgeDelayChange: (value: number) => void;
	volumeWheelStep: number;
	handleVolumeWheelStepChange: (value: number) => void;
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
	overlayEdgeDelay,
	handleOverlayEdgeDelayChange,
	volumeWheelStep,
	handleVolumeWheelStepChange
}: OverlaysTabProps) {
	return (
		<>
			<div className="setting-group-label">Placement &amp; timing</div>
			<div className="setting-group">
				<SettingRow
					icon={Volume2}
					label="Displays"
					desc="Same volume and brightness controls on the selected displays"
				>
					<DisplaySelector
						value={overlayDisplays}
						onChange={setOverlayDisplaysValue}
						label="Overlay displays"
					/>
				</SettingRow>
				<SettingRow
					icon={Volume2}
					label="HUD sides"
					desc="Choose which side shows volume and brightness"
				>
					<select
						className="settings-select"
						value={volumeSide}
						onChange={(event) => setVolumeSideValue(event.target.value)}
					>
						<option value="left">Volume left, brightness right</option>
						<option value="right">Volume right, brightness left</option>
					</select>
				</SettingRow>
				<SettingRow
					icon={Timer}
					label="Edge hover delay"
					desc={
						overlayEdgeDelay === 0
							? "Show volume and brightness instantly"
							: `Show volume and brightness after ${overlayEdgeDelay} ms`
					}
				>
					<input
						className="settings-slider"
						type="range"
						min="0"
						max="800"
						step="50"
						value={overlayEdgeDelay}
						onChange={(event) => handleOverlayEdgeDelayChange(Number(event.target.value))}
					/>
				</SettingRow>
				<div className="setting-group-label">Volume</div>
				<SettingRow icon={Volume2} label="Volume HUD" desc="Bloom volume overlay">
					<label className="toggle-switch">
						<input type="checkbox" checked={volumeOverlayEnabled} onChange={toggleVolumeOverlay} />
						<span className="slider"></span>
					</label>
				</SettingRow>
				<SettingRow
					icon={Volume2}
					label="Volume wheel step"
					desc={`${volumeWheelStep}% per wheel notch`}
				>
					<input
						className="settings-slider"
						type="range"
						min="1"
						max="10"
						step="1"
						value={volumeWheelStep}
						onChange={(event) => handleVolumeWheelStepChange(Number(event.target.value))}
					/>
				</SettingRow>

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

				<div className="setting-group-label">Brightness</div>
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
