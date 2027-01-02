/** Which displays a surface is on: "both" (every one, the default), "primary", or numbers such as "1,2". */
export function selectedDisplay(value: string, index: number): boolean {
	if (value === "both") return true;
	if (value === "primary") return index === 1;
	return value.split(",").some((part) => Number(part.trim()) === index);
}

/** Turns one display on or off, keeping displays that are not connected now. */
export function toggleDisplay(value: string, index: number, count: number): string {
	const listed = value
		.split(",")
		.map(Number)
		.filter((n) => Number.isInteger(n) && n > count);
	const here = Array.from({ length: count }, (_, at) => at + 1).filter((n) =>
		selectedDisplay(value, n)
	);
	const next = here.includes(index) ? here.filter((n) => n !== index) : [...here, index];
	return [...next, ...listed].sort((a, b) => a - b).join(",");
}
