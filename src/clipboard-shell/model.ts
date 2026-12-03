export interface Clip {
	id: number;
	text: string;
	pinned: boolean;
}
export interface Status {
	enabled: boolean;
	count: number;
	revision: number;
	canUndo: boolean;
	undoId: number | null;
	undoRemainingMs: number;
	rememberMonitoring: boolean;
	error: string | null;
}
export interface Snapshot {
	status: Status;
	items: Clip[];
}
export type Action =
	| { kind: "copy" | "pin" | "delete"; id: number }
	| { kind: "undo" | "dismissUndo"; id: number }
	| { kind: "clear" | "clearAndStop"; confirmed: boolean; revision: number };
export const normalize = (text: string) =>
	text
		.normalize("NFKC")
		.toLocaleLowerCase()
		.replace(/[\u064B-\u065F\u0670]/g, "");
export function results(items: Clip[], query: string, pinned: boolean): Clip[] {
	const needle = normalize(query.trim());
	return items
		.filter((item) => (!pinned || item.pinned) && normalize(item.text).includes(needle))
		.sort((a, b) => Number(b.pinned) - Number(a.pinned));
}
export function selection(items: Clip[], id: number | null): number | null {
	return items.some((item) => item.id === id) ? id : (items[0]?.id ?? null);
}
export function move(items: Clip[], id: number | null, delta: number): number | null {
	if (!items.length) return null;
	const index = Math.max(
		0,
		items.findIndex((item) => item.id === id)
	);
	return items[Math.max(0, Math.min(items.length - 1, index + delta))].id;
}
// Scroll only the list viewport. Never scroll the document/search/preview.
export function reveal(list: HTMLElement, row: HTMLElement) {
	const viewport = list.getBoundingClientRect(),
		bounds = row.getBoundingClientRect();
	if (bounds.top < viewport.top) list.scrollTop -= viewport.top - bounds.top;
	else if (bounds.bottom > viewport.bottom) list.scrollTop += bounds.bottom - viewport.bottom;
}
export interface Transport {
	snapshot(): Promise<Snapshot>;
	action(action: Action): Promise<Snapshot>;
	listen(changed: (status?: Status) => void): Promise<() => void>;
}
// Revisions prevent late responses from restoring content after clear/disable.
export class ClipboardController {
	private alive = true;
	private stop?: () => void;
	private revision = -1;
	private running = false;
	private refreshing = false;
	private refreshAgain = false;
	private subscribing = false;
	constructor(
		private transport: Transport,
		private update: (value: Snapshot | null, error: string) => void
	) {}
	private apply(value: Snapshot) {
		if (!this.alive || value.status.revision < this.revision) return;
		this.revision = value.status.revision;
		this.update(value, "");
	}
	async start() {
		if (!this.alive || this.subscribing) return;
		if (this.stop) {
			await this.refresh();
			return;
		}
		this.subscribing = true;
		try {
			const stop = await this.transport.listen((status) => {
				if (status && !status.enabled && status.revision >= this.revision)
					this.apply({ status, items: [] });
				void this.refresh();
			});
			if (!this.alive) {
				stop();
				return;
			}
			this.stop = stop;
			await this.refresh();
		} catch {
			if (this.alive) this.update(null, "تعذّر الاتصال بالحافظة. أعد المحاولة.");
		} finally {
			this.subscribing = false;
		}
	}
	async refresh() {
		if (!this.alive) return;
		if (this.refreshing) {
			this.refreshAgain = true;
			return;
		}
		this.refreshing = true;
		try {
			do {
				this.refreshAgain = false;
				this.apply(await this.transport.snapshot());
			} while (this.alive && this.refreshAgain);
		} catch {
			if (this.alive) this.update(null, "تعذّر قراءة الحافظة. أعد المحاولة.");
		} finally {
			this.refreshing = false;
		}
	}
	async retry() {
		if (!this.stop) await this.start();
		else await this.refresh();
	}
	async action(action: Action): Promise<boolean> {
		if (!this.alive || this.running) return false;
		this.running = true;
		try {
			this.apply(await this.transport.action(action));
			return this.alive;
		} catch {
			if (this.alive)
				this.update(null, "تعذّر إتمام الإجراء؛ ربما تغيّر السجل. أعد تحميله وحاول مجددًا.");
			return false;
		} finally {
			this.running = false;
		}
	}
	dispose() {
		this.alive = false;
		this.stop?.();
		this.stop = undefined;
	}
}
