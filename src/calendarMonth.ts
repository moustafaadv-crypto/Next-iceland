/** Where a month sits in the week grid. */

/** `firstDay`: 0 is Sunday, 1 or true Monday, 6 Saturday. */
export function calendarOffset(month: Date, firstDay: number | boolean = 0): number {
	return (month.getDay() - Number(firstDay) + 7) % 7;
}

export function calendarRows(month: Date, firstDay: number | boolean = 0): number {
	return Math.ceil(
		(calendarOffset(month, firstDay) +
			new Date(month.getFullYear(), month.getMonth() + 1, 0).getDate()) /
			7
	);
}
