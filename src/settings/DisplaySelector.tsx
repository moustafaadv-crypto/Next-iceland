import { useEffect, useState } from "react";
import { invoke } from "@tauri-apps/api/core";

export function selectedDisplay(value: string, index: number): boolean {
	if (value === "both") return true;
	if (value === "primary") return index === 1;
	return value.split(",").some((part) => Number(part.trim()) === index);
}

export function DisplaySelector({ value, onChange, label }: {
	value: string;
	onChange: (value: string) => void;
	label: string;
}) {
	const [count, setCount] = useState(1);
	useEffect(() => {
		const refresh = () => invoke<number>("get_display_count").then((number) => setCount(Math.max(1, number))).catch(() => {});
		refresh();
		const timer = setInterval(refresh, 3000);
		return () => clearInterval(timer);
	}, []);
	const toggle = (index: number) => {
		const selected = Array.from({ length: count }, (_, offset) => offset + 1).filter((screen) => selectedDisplay(value, screen));
		const next = selected.includes(index) ? selected.filter((screen) => screen !== index) : [...selected, index].sort((a, b) => a - b);
		onChange(next.join(","));
	};
	return <div className="display-selector" role="group" aria-label={label}>
		{Array.from({ length: count }, (_, offset) => offset + 1).map((index) => (
			<label key={index} className="display-choice">
				<input type="checkbox" checked={selectedDisplay(value, index)} onChange={() => toggle(index)} />
				<span>Screen {index}</span>
			</label>
		))}
	</div>;
}
