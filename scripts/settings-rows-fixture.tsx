// The real Settings rows with their real store and services, for fixtures that
// test them beside another surface.
import { useState } from "react";
import { settingById, type RowId } from "../src/settings/catalog";
import { rowView, type RowContext } from "../src/settings/rows";
import { useServices } from "../src/settings/services";
import { useStore } from "../src/settings/store";

export function SettingsRows({ ids, opened = null }: { ids: RowId[]; opened?: RowId | null }) {
	const store = useStore();
	const services = useServices(store);
	const [open, setOpen] = useState<RowId | null>(opened);
	const ctx: RowContext = {
		store,
		services,
		displays: 1,
		open,
		setOpen,
		reset: { asking: false, count: 0, ask: () => {}, run: () => {} },
		transfer: { busy: false, run: () => {} }
	};
	return ids.map((id) => {
		const { label, note } = settingById(id)!;
		const view = rowView(id, label, ctx);
		return (
			<div key={id} data-row={id}>
				<b>{label}</b>
				<small>{view.note ?? note}</small>
				{view.control}
				{open === id && view.inside}
				{view.problem}
			</div>
		);
	});
}
