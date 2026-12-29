import {
	PanelTop,
	Calendar,
	BellRing,
	Music,
	Minimize2,
	LayoutList,
	Sparkles,
	Circle,
	CloudSun,
	Timer,
	Archive,
	Headphones,
	SlidersHorizontal,
	BatteryFull,
	Bluetooth,
	X
} from "lucide-react";
import { SettingRow } from "./SettingRow";
import { isActionKey, isComposing } from "../keyboardInput";
import { DisplaySelector } from "./DisplaySelector";
import { StatusWidgetConfig } from "../components/StatusWidgetConfig";
import type { WidgetConfig } from "./types";
import type { NotchCard, NotchPanelChoice, NotchWidthMode } from "./useSettings";

/** The notch's panels, in the order the notch cycles through them. */
const PANEL_CHOICES: readonly (readonly [NotchPanelChoice, string])[] = [
	["calendar", "Calendar"],
	["command-center", "Command Center"],
	["devices", "Connected devices"]
];

interface NotchTabProps {
	statusControls: React.ReactNode;
	notchBatteryIndicator: boolean;
	toggleNotchBatteryIndicator: () => void;
	notchBatteryPercentage: boolean;
	toggleNotchBatteryPercentage: () => void;
	notchBluetoothIndicator: boolean;
	toggleNotchBluetoothIndicator: () => void;
	keyboardIndicator: boolean;
	toggleKeyboardIndicator: () => void;
	notchMode: string;
	setNotchModeValue: (mode: string) => void;
	notchDisplays: string;
	setNotchDisplaysValue: (value: string) => void;
	notchFullscreenAutoHide: boolean;
	toggleNotchFullscreenAutoHide: () => void;
	notchEdgeDelay: number;
	handleNotchEdgeDelayChange: (val: number) => void;
	notchCardScales: Record<NotchCard, number>;
	handleNotchCardScaleChange: (card: NotchCard, value: number) => void;
	notchWidths: Record<NotchWidthMode, number>;
	handleNotchWidthChange: (mode: NotchWidthMode, value: number) => void;
	calendarMondayFirst: boolean;
	toggleCalendarMondayFirst: () => void;
	calendarEnabled: boolean;
	toggleCalendar: () => void;
	controlsPanelEnabled: boolean;
	toggleControlsPanel: () => void;
	devicesPanelEnabled: boolean;
	toggleDevicesPanel: () => void;
	enabledPanelCount: number;
	notchRememberPanel: boolean;
	toggleNotchRememberPanel: () => void;
	notchDefaultPanel: NotchPanelChoice;
	changeNotchDefaultPanel: (panel: NotchPanelChoice) => void;
	timerSoundEnabled: boolean;
	toggleTimerSound: () => void;
	musicModeEnabled: boolean;
	toggleMusicMode: () => void;
	musicCompactNotch: boolean;
	toggleMusicCompactNotch: () => void;
	shelfPersist: boolean;
	toggleShelfPersist: () => void;
	mediaLayout: "classic" | "compact";
	toggleMediaLayout: (layout: "classic" | "compact") => void;
	mediaAmbienceEnabled: boolean;
	toggleAmbience: () => void;
	mediaCompactGlowEnabled: boolean;
	toggleCompactGlow: () => void;
	weatherEnabled: boolean;
	toggleWeather: () => void;
	tempUnitFahrenheit: boolean;
	toggleTempUnit: () => void;
	cityName: string;
	setCityName: (name: string) => void;
	citySearchResults: Array<{ name: string; country: string; latitude: number; longitude: number }>;
	showCityDropdown: boolean;
	setShowCityDropdown: (show: boolean) => void;
	selectCity: (city: {
		name: string;
		country: string;
		latitude: number;
		longitude: number;
	}) => void;
	handleCityClear: () => void;
	statusWidgets: WidgetConfig;
	handleWidgetsChange: (config: WidgetConfig) => void;
}

export function NotchTab({
	statusControls,
	notchBatteryIndicator,
	toggleNotchBatteryIndicator,
	notchBatteryPercentage,
	toggleNotchBatteryPercentage,
	notchBluetoothIndicator,
	toggleNotchBluetoothIndicator,
	keyboardIndicator,
	toggleKeyboardIndicator,
	notchMode,
	setNotchModeValue,
	notchDisplays,
	setNotchDisplaysValue,
	notchFullscreenAutoHide,
	toggleNotchFullscreenAutoHide,
	notchEdgeDelay,
	handleNotchEdgeDelayChange,
	notchCardScales,
	handleNotchCardScaleChange,
	notchWidths,
	handleNotchWidthChange,
	calendarMondayFirst,
	toggleCalendarMondayFirst,
	calendarEnabled,
	toggleCalendar,
	controlsPanelEnabled,
	toggleControlsPanel,
	devicesPanelEnabled,
	toggleDevicesPanel,
	enabledPanelCount,
	notchRememberPanel,
	toggleNotchRememberPanel,
	notchDefaultPanel,
	changeNotchDefaultPanel,
	timerSoundEnabled,
	toggleTimerSound,
	musicModeEnabled,
	toggleMusicMode,
	musicCompactNotch,
	toggleMusicCompactNotch,
	shelfPersist,
	toggleShelfPersist,
	mediaLayout,
	toggleMediaLayout,
	mediaAmbienceEnabled,
	toggleAmbience,
	mediaCompactGlowEnabled,
	toggleCompactGlow,
	weatherEnabled,
	toggleWeather,
	tempUnitFahrenheit,
	toggleTempUnit,
	cityName,
	setCityName,
	citySearchResults,
	showCityDropdown,
	setShowCityDropdown,
	selectCity,
	handleCityClear,
	statusWidgets,
	handleWidgetsChange
}: NotchTabProps) {
	const panelOn: Record<NotchPanelChoice, boolean> = {
		calendar: calendarEnabled,
		"command-center": controlsPanelEnabled,
		devices: devicesPanelEnabled
	};
	const firstPanelOn = PANEL_CHOICES.find(([panel]) => panelOn[panel])?.[0] ?? "command-center";
	// The notch needs at least one panel, so the last one on stays on.
	const isLastPanel = (on: boolean) => on && enabledPanelCount <= 1;
	const lastPanelTitle = (on: boolean) =>
		isLastPanel(on) ? "The notch needs at least one panel" : undefined;

	return (
		<>
			<div className="setting-group-label">Behavior & displays</div>
			<div className="setting-group">
				<SettingRow
					icon={PanelTop}
					label="Keyboard language"
					desc="Show the active keyboard layout before the clock"
				>
					<label className="toggle-switch">
						<input type="checkbox" checked={keyboardIndicator} onChange={toggleKeyboardIndicator} />
						<span className="slider" />
					</label>
				</SettingRow>
				<SettingRow icon={PanelTop} label="Displays" desc="Choose where to show the notch">
					<DisplaySelector
						value={notchDisplays}
						onChange={setNotchDisplaysValue}
						label="Notch displays"
					/>
				</SettingRow>
				<SettingRow
					icon={PanelTop}
					label="Hide in fullscreen"
					desc="Reveal at the top edge on the affected display"
				>
					<label className="toggle-switch">
						<input
							type="checkbox"
							checked={notchFullscreenAutoHide}
							onChange={toggleNotchFullscreenAutoHide}
						/>
						<span className="slider"></span>
					</label>
				</SettingRow>
				<SettingRow icon={PanelTop} label="Notch Behavior" desc="Choose how the notch appears">
					<select
						className="settings-select"
						value={notchMode}
						onChange={(e) => setNotchModeValue(e.target.value)}
					>
						<option value="fixed">Fixed</option>
						<option value="smart">Smart</option>
						<option value="peek">Peek</option>
					</select>
				</SettingRow>

				{notchMode !== "fixed" && (
					<SettingRow
						icon={Timer}
						label="Peek Delay"
						desc={
							notchEdgeDelay === 0
								? "Reveal instantly on top-edge contact"
								: `Rest on the top edge for ${notchEdgeDelay}ms to reveal`
						}
					>
						<input
							type="range"
							min="0"
							max="800"
							step="50"
							value={notchEdgeDelay}
							onChange={(e) => handleNotchEdgeDelayChange(parseInt(e.target.value))}
							className="settings-slider"
						/>
					</SettingRow>
				)}
			</div>

			<div className="setting-group-label">Panels & opening</div>
			<div className="setting-group">
				<SettingRow icon={Calendar} label="Calendar & Timer" desc="Enable productivity split-view">
					<label className="toggle-switch" title={lastPanelTitle(calendarEnabled)}>
						<input
							type="checkbox"
							checked={calendarEnabled}
							disabled={isLastPanel(calendarEnabled)}
							onChange={toggleCalendar}
						/>
						<span className="slider"></span>
					</label>
				</SettingRow>

				{calendarEnabled && (
					<SettingRow
						icon={Calendar}
						label="Monday-first Calendar"
						desc="Start each week on Monday instead of Sunday"
					>
						<label className="toggle-switch">
							<input
								type="checkbox"
								checked={calendarMondayFirst}
								onChange={toggleCalendarMondayFirst}
							/>
							<span className="slider" />
						</label>
					</SettingRow>
				)}

				{calendarEnabled && (
					<SettingRow
						icon={BellRing}
						label="Timer Sound"
						desc="Play a chime when the timer finishes"
					>
						<label className="toggle-switch">
							<input type="checkbox" checked={timerSoundEnabled} onChange={toggleTimerSound} />
							<span className="slider"></span>
						</label>
					</SettingRow>
				)}

				<SettingRow
					icon={SlidersHorizontal}
					label="Command Center"
					desc="Quick toggles, Wi-Fi and Bluetooth"
				>
					<label className="toggle-switch" title={lastPanelTitle(controlsPanelEnabled)}>
						<input
							type="checkbox"
							checked={controlsPanelEnabled}
							disabled={isLastPanel(controlsPanelEnabled)}
							onChange={toggleControlsPanel}
						/>
						<span className="slider"></span>
					</label>
				</SettingRow>

				<SettingRow
					icon={Headphones}
					label="Connected Devices"
					desc="Batteries and audio of your connected devices"
				>
					<label className="toggle-switch" title={lastPanelTitle(devicesPanelEnabled)}>
						<input
							type="checkbox"
							checked={devicesPanelEnabled}
							disabled={isLastPanel(devicesPanelEnabled)}
							onChange={toggleDevicesPanel}
						/>
						<span className="slider"></span>
					</label>
				</SettingRow>

				<SettingRow
					icon={PanelTop}
					label="Remember Last Panel"
					desc="Reopen the panel you last used; turn off to choose a fixed default"
				>
					<label className="toggle-switch">
						<input
							type="checkbox"
							checked={notchRememberPanel}
							onChange={toggleNotchRememberPanel}
						/>
						<span className="slider"></span>
					</label>
				</SettingRow>

				{!notchRememberPanel && (
					<SettingRow
						icon={PanelTop}
						label="Default Panel"
						desc="Open this panel when you click the notch beside the clock"
					>
						<select
							className="settings-select"
							value={panelOn[notchDefaultPanel] ? notchDefaultPanel : firstPanelOn}
							onChange={(e) => changeNotchDefaultPanel(e.target.value as NotchPanelChoice)}
						>
							{PANEL_CHOICES.map(([panel, label]) => (
								<option key={panel} value={panel} disabled={!panelOn[panel]}>
									{label}
								</option>
							))}
						</select>
					</SettingRow>
				)}
			</div>

			<div className="setting-group-label">Music</div>
			<div className="setting-group">
				<SettingRow icon={Music} label="Music Mode" desc="Interactive live music widget">
					<label className="toggle-switch">
						<input type="checkbox" checked={musicModeEnabled} onChange={toggleMusicMode} />
						<span className="slider"></span>
					</label>
				</SettingRow>

				{musicModeEnabled && (
					<details className="settings-disclosure">
						<summary>
							Music options <span>Layout and visual effects</span>
						</summary>
						<SettingRow
							icon={Minimize2}
							label="Compact Mode"
							desc="Show visualizer & artwork when collapsed"
						>
							<label className="toggle-switch">
								<input
									type="checkbox"
									checked={musicCompactNotch}
									onChange={toggleMusicCompactNotch}
								/>
								<span className="slider"></span>
							</label>
						</SettingRow>

						<SettingRow icon={LayoutList} label="Media Layout" desc="Choose expanded player style">
							<div className="unit-toggle-minimal wide">
								<button
									type="button"
									className={mediaLayout === "classic" ? "active" : ""}
									onClick={() => toggleMediaLayout("classic")}
								>
									Classic
								</button>
								<button
									type="button"
									className={mediaLayout === "compact" ? "active" : ""}
									onClick={() => toggleMediaLayout("compact")}
								>
									Compact
								</button>
							</div>
						</SettingRow>

						<SettingRow
							icon={Sparkles}
							label="Ambient Glow"
							desc="Colored glow behind expanded album art"
						>
							<label className="toggle-switch">
								<input type="checkbox" checked={mediaAmbienceEnabled} onChange={toggleAmbience} />
								<span className="slider"></span>
							</label>
						</SettingRow>

						<SettingRow
							icon={Circle}
							label="Compact Glow"
							desc="Glow around collapsed thumbnail"
							divider={false}
						>
							<label className="toggle-switch">
								<input
									type="checkbox"
									checked={mediaCompactGlowEnabled}
									onChange={toggleCompactGlow}
								/>
								<span className="slider"></span>
							</label>
						</SettingRow>
					</details>
				)}
			</div>

			<div className="setting-group-label">Status & clock</div>
			<div className="setting-group">
				{statusControls}
				<SettingRow
					icon={BatteryFull}
					label="Notch battery"
					desc="Show the computer battery in the closed and open notch"
				>
					<label className="toggle-switch">
						<input
							type="checkbox"
							checked={notchBatteryIndicator}
							onChange={toggleNotchBatteryIndicator}
						/>
						<span className="slider" />
					</label>
				</SettingRow>
				{notchBatteryIndicator && (
					<SettingRow
						icon={BatteryFull}
						label="Battery percentage"
						desc="Show the charge level beside the battery icon in both notch views"
					>
						<label className="toggle-switch">
							<input
								type="checkbox"
								checked={notchBatteryPercentage}
								onChange={toggleNotchBatteryPercentage}
							/>
							<span className="slider" />
						</label>
					</SettingRow>
				)}
				<SettingRow
					icon={Bluetooth}
					label="Connected Bluetooth icon"
					desc="Show the icon only while a Bluetooth device is connected"
				>
					<label className="toggle-switch">
						<input
							type="checkbox"
							checked={notchBluetoothIndicator}
							onChange={toggleNotchBluetoothIndicator}
						/>
						<span className="slider" />
					</label>
				</SettingRow>
				<details className="settings-disclosure settings-disclosure-standalone">
					<summary>
						Choose status widgets <span>Arrange what appears beside the clock</span>
					</summary>
					<StatusWidgetConfig value={statusWidgets} onChange={handleWidgetsChange} />
				</details>
			</div>
			<div className="setting-group-label">Weather & location</div>
			<div className="setting-group">
				<SettingRow
					icon={CloudSun}
					label="Weather Status"
					desc={cityName || "Auto-detect location"}
				>
					<div className="weather-controls">
						<button type="button" className="unit-toggle-minimal" onClick={toggleTempUnit}>
							<span className={!tempUnitFahrenheit ? "active" : ""}>C</span>
							<span className={tempUnitFahrenheit ? "active" : ""}>F</span>
						</button>
						<label className="toggle-switch">
							<input type="checkbox" checked={weatherEnabled} onChange={toggleWeather} />
							<span className="slider"></span>
						</label>
					</div>
				</SettingRow>

				{weatherEnabled && (
					<div className="manual-city-input">
						<div className="city-input-row">
							<input
								type="text"
								placeholder="Search city..."
								aria-label="Search city"
								value={cityName}
								onChange={(e) => setCityName(e.target.value)}
								onFocus={() => citySearchResults.length > 0 && setShowCityDropdown(true)}
								onKeyDown={(e) => {
									if (isComposing(e)) return;
									if (isActionKey(e, "Enter") && citySearchResults.length > 0) {
										e.preventDefault();
										selectCity(citySearchResults[0]);
									}
									if (isActionKey(e, "Escape")) {
										setShowCityDropdown(false);
									}
								}}
								onBlur={() => setTimeout(() => setShowCityDropdown(false), 150)}
							/>
							{cityName && (
								<button
									className="city-clear-btn"
									onClick={(e) => {
										e.preventDefault();
										handleCityClear();
									}}
									title="Clear city"
								>
									<X size={10} strokeWidth={2.5} />
								</button>
							)}
						</div>
						{showCityDropdown && citySearchResults.length > 0 && (
							<div className="city-dropdown">
								{citySearchResults.map((city) => (
									<button
										key={`${city.name}-${city.latitude}`}
										className="city-dropdown-item"
										onMouseDown={(e) => {
											e.preventDefault();
											selectCity(city);
										}}
									>
										<span className="city-dropdown-name">{city.name}</span>
										<span className="city-dropdown-country">{city.country}</span>
									</button>
								))}
							</div>
						)}
					</div>
				)}
			</div>

			<div className="setting-group-label">Shelf</div>
			<div className="setting-group">
				<SettingRow
					icon={Archive}
					label="Keep Items"
					desc="Keep shelf items after Bloom closes"
					divider={false}
				>
					<label className="toggle-switch">
						<input type="checkbox" checked={shelfPersist} onChange={toggleShelfPersist} />
						<span className="slider"></span>
					</label>
				</SettingRow>
			</div>

			<div className="setting-group-label">Size & layout</div>
			<details className="settings-size-disclosure">
				<summary>
					<span className="settings-size-title">Advanced Size &amp; Layout</span>
					<span className="settings-size-note">7 existing groups · widths and card sizes</span>
				</summary>
				<div className="setting-group">
					{(["resting", "device", "music"] as NotchWidthMode[]).map((mode) => (
						<SettingRow
							key={mode}
							icon={PanelTop}
							label={`${mode[0].toUpperCase() + mode.slice(1)} notch width`}
							desc={`${Math.round(notchWidths[mode] * 100)}% of normal width`}
						>
							<input
								className="settings-slider"
								type="range"
								min="0.7"
								max="1.5"
								step="0.05"
								value={notchWidths[mode]}
								onChange={(event) => handleNotchWidthChange(mode, Number(event.target.value))}
								aria-label={`${mode} notch width`}
							/>
						</SettingRow>
					))}
					{(["calendar", "command-center", "devices", "music"] as NotchCard[]).map((card) => (
						<SettingRow
							key={card}
							icon={PanelTop}
							label={`${card === "command-center" ? "Command Center" : card[0].toUpperCase() + card.slice(1)} size`}
							desc={`${Math.round(notchCardScales[card] * 100)}% of normal size`}
						>
							<input
								className="settings-slider"
								type="range"
								min="0.8"
								max="1.3"
								step="0.05"
								value={notchCardScales[card]}
								onChange={(event) => handleNotchCardScaleChange(card, Number(event.target.value))}
								aria-label={`${card} panel size`}
							/>
							<button
								className="scale-adjust-btn"
								type="button"
								onClick={() => handleNotchCardScaleChange(card, 1)}
								title={`Reset ${card} size`}
							>
								Reset
							</button>
						</SettingRow>
					))}
				</div>
			</details>
		</>
	);
}
