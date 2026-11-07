import { Square } from "lucide-react";
import { SettingRow } from "./SettingRow";
import { radiusSettings, type Radii, type RadiusPart } from "../radiusSettings";

export function RadiusSettingRow({ part, label, radii, onChange }: {
	part: RadiusPart;
	label: string;
	radii: Radii;
	onChange: (part: RadiusPart, value: number) => void;
}) {
	return <SettingRow icon={Square} label={label} desc={`${radii[part]} px`}>
		<input className="settings-slider" type="range" min="0" max={radiusSettings[part].max}
			step="1" value={radii[part]} aria-label={label}
			onChange={(event) => onChange(part, Number(event.target.value))} />
	</SettingRow>;
}
