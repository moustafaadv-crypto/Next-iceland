/**
 * What the Shelf holds. It keeps where a file is, never a copy of it, so
 * nothing here can move, change or delete the file itself. Lists are never
 * changed in place, which is what lets Undo keep the ones before.
 */
export interface ShelfEntry {
	id: string;
	type: "file" | "text";
	name: string;
	path?: string;
	/** The file's ID on its drive, to follow it when it is renamed. */
	key?: string | null;
	size?: number | null;
	text?: string;
	/** Dragged out once already. */
	used?: boolean;
	missing?: boolean;
	timestamp: number;
}
/** Files dropped together share one place. */
export interface ShelfStack {
	id: string;
	type: "stack";
	items: ShelfEntry[];
	used?: boolean;
	timestamp: number;
}
export type ShelfSlot = ShelfEntry | ShelfStack;

export const SHELF_PLACES = 10;
const IMAGES = /\.(png|jpe?g|webp|bmp|tiff?)$/i;

export const shelfId = () => `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
export const fileName = (path: string) =>
	path
		.replace(/[\\/]+$/, "")
		.split(/[\\/]/)
		.pop() || path;
const samePath = (path: string) => path.toLowerCase();

export const entriesOf = (slot: ShelfSlot): ShelfEntry[] =>
	slot.type === "stack" ? slot.items : [slot];
export const allEntries = (slots: ShelfSlot[]) => slots.flatMap(entriesOf);
/** Files that can be taken: a missing one is left where it is. */
export const readyFiles = (slots: ShelfSlot[]) =>
	allEntries(slots).filter((entry) => entry.type === "file" && !entry.missing);
export const findSlot = (slots: ShelfSlot[], id: string | null): ShelfSlot | undefined =>
	slots.find((slot) => slot.id === id) ?? allEntries(slots).find((entry) => entry.id === id);
export const isPicture = (slot: ShelfSlot) =>
	slot.type === "file" && !slot.missing && IMAGES.test(slot.name);

export const counted = (count: number, word: string) => `${count} ${word}${count === 1 ? "" : "s"}`;
export function shelfCount(slots: ShelfSlot[]): string {
	const all = allEntries(slots);
	const texts = all.filter((entry) => entry.type === "text").length;
	const files = all.length - texts;
	return [files && counted(files, "file"), texts && counted(texts, "text")]
		.filter(Boolean)
		.join(", ");
}
export const slotName = (slot: ShelfSlot) =>
	slot.type === "stack" ? counted(slot.items.length, "file") : slot.name;
/** Keeps the end of a long name, where its number and type are. */
export const shortName = (name: string, length: number) =>
	name.length > length ? `${name.slice(0, Math.max(1, length - 7))}…${name.slice(-6)}` : name;
export function fileSize(bytes: number): string {
	if (bytes < 1024) return `${bytes} B`;
	const units = ["KB", "MB", "GB", "TB"];
	let value = bytes / 1024;
	let unit = 0;
	while (value >= 999.5 && unit < units.length - 1) {
		value /= 1024;
		unit++;
	}
	return `${value < 10 && unit > 0 ? value.toFixed(1) : Math.round(value)} ${units[unit]}`;
}

/** Who leaves a full Shelf: something used first, else the oldest file. Never a text. */
export function leaving(slots: ShelfSlot[]): ShelfSlot | undefined {
	const files = slots.filter((slot) => slot.type !== "text").reverse();
	return files.find((slot) => slot.used) ?? files[0];
}

export interface Incoming {
	paths?: string[];
	text?: string | null;
}
/** What a drop will do, told before the person lets go. */
export interface ShelfPlan {
	paths: string[];
	text: string | null;
	/** Everything in it is there already; this place moves to the front. */
	already?: string;
	leaves?: ShelfSlot;
	refused?: boolean;
}
export function planDrop(slots: ShelfSlot[], incoming: Incoming): ShelfPlan {
	const held = allEntries(slots);
	const seen = new Set(held.flatMap((entry) => (entry.path ? [samePath(entry.path)] : [])));
	const paths = (incoming.paths ?? []).filter((path) => {
		if (seen.has(samePath(path))) return false;
		seen.add(samePath(path));
		return true;
	});
	const isFiles = (incoming.paths?.length ?? 0) > 0;
	const text = isFiles ? null : (incoming.text ?? null);
	const place = slots.find((slot) =>
		entriesOf(slot).some((entry) =>
			isFiles
				? entry.path && samePath(entry.path) === samePath(incoming.paths![0])
				: entry.type === "text" && entry.text === text
		)
	);
	if (paths.length === 0 && place) return { paths, text: null, already: place.id };
	if (slots.length < SHELF_PLACES) return { paths, text };
	const leaves = leaving(slots);
	return leaves ? { paths, text, leaves } : { paths, text, refused: true };
}
export function applyDrop(
	slots: ShelfSlot[],
	plan: ShelfPlan,
	now = Date.now()
): { slots: ShelfSlot[]; added: string | null } {
	const front = (slot: ShelfSlot, rest: ShelfSlot[]) => ({
		slots: [slot, ...rest],
		added: slot.id
	});
	if (plan.already) {
		const slot = slots.find((item) => item.id === plan.already);
		return slot
			? front(
					slot,
					slots.filter((item) => item !== slot)
				)
			: { slots, added: null };
	}
	if (plan.refused || (plan.paths.length === 0 && plan.text === null))
		return { slots, added: null };
	const rest = slots.filter((slot) => slot !== plan.leaves);
	if (plan.text !== null)
		return front(
			{
				id: shelfId(),
				type: "text",
				name: plan.text.trim().replace(/\s+/g, " ").slice(0, 48),
				text: plan.text,
				timestamp: now
			},
			rest
		);
	const files = plan.paths.map((path): ShelfEntry => ({
		id: shelfId(),
		type: "file",
		name: fileName(path),
		path,
		timestamp: now
	}));
	return front(
		files.length === 1 ? files[0] : { id: shelfId(), type: "stack", items: files, timestamp: now },
		rest
	);
}

/** A stack left with one file is that file. */
export function withoutItems(slots: ShelfSlot[], ids: ReadonlySet<string>): ShelfSlot[] {
	return slots.flatMap((slot): ShelfSlot[] => {
		if (ids.has(slot.id)) return [];
		if (slot.type !== "stack" || !slot.items.some((item) => ids.has(item.id))) return [slot];
		const items = slot.items.filter((item) => !ids.has(item.id));
		if (items.length === 0) return [];
		return items.length === 1 ? [items[0]] : [{ ...slot, items }];
	});
}
/** Ticks the files that were taken, and a stack any of them came from. */
export function withUsed(slots: ShelfSlot[], paths: string[]): ShelfSlot[] {
	const taken = new Set(paths.map(samePath));
	const used = <T extends ShelfEntry>(entry: T): T =>
		entry.path && taken.has(samePath(entry.path)) ? { ...entry, used: true } : entry;
	return slots.map((slot) => {
		if (slot.type !== "stack") return used(slot);
		const items = slot.items.map(used);
		return items.some((item, index) => item !== slot.items[index])
			? { ...slot, items, used: true }
			: slot;
	});
}

export interface Located {
	state: "here" | "moved" | "missing" | "unknown";
	path: string;
	key: string | null;
	size: number | null;
}
/** Brings names and places up to date. `asked` are the paths looked for, in order. */
export function withLocated(slots: ShelfSlot[], asked: string[], found: Located[]): ShelfSlot[] {
	const answers = new Map(asked.map((path, index) => [samePath(path), found[index]]));
	let changed = false;
	const update = (entry: ShelfEntry): ShelfEntry => {
		const answer = entry.path && answers.get(samePath(entry.path));
		if (!answer || answer.state === "unknown") return entry;
		const missing = answer.state === "missing";
		const next: ShelfEntry = {
			...entry,
			path: answer.path,
			name: answer.state === "moved" ? fileName(answer.path) : entry.name,
			key: answer.key ?? entry.key,
			size: missing ? entry.size : answer.size,
			missing
		};
		if (
			next.path === entry.path &&
			next.key === entry.key &&
			next.size === entry.size &&
			missing === !!entry.missing
		)
			return entry;
		changed = true;
		return next;
	};
	const next = slots.map((slot): ShelfSlot => {
		if (slot.type !== "stack") return update(slot);
		const items = slot.items.map(update);
		return items.some((item, index) => item !== slot.items[index]) ? { ...slot, items } : slot;
	});
	return changed ? next : slots;
}

/** Only files are written down: a copied text may be a password. */
export const savedShelf = (slots: ShelfSlot[]): string =>
	JSON.stringify(slots.filter((slot) => slot.type !== "text"));
export function restoredShelf(saved: string | null): ShelfSlot[] {
	const file = (value: unknown): ShelfEntry | null => {
		const entry = value as Partial<ShelfEntry> | null;
		if (typeof entry?.id !== "string" || typeof entry.path !== "string" || !entry.path) return null;
		// Items saved before texts existed have no type.
		if (entry.type !== undefined && entry.type !== "file") return null;
		return {
			id: entry.id,
			type: "file",
			name: typeof entry.name === "string" ? entry.name : fileName(entry.path),
			path: entry.path,
			key: typeof entry.key === "string" ? entry.key : null,
			size: typeof entry.size === "number" ? entry.size : null,
			used: entry.used === true,
			timestamp: typeof entry.timestamp === "number" ? entry.timestamp : 0
		};
	};
	try {
		const parsed: unknown = JSON.parse(saved ?? "[]");
		if (!Array.isArray(parsed)) return [];
		return parsed
			.flatMap((value): ShelfSlot[] => {
				const stack = value as Partial<ShelfStack> | null;
				if (stack?.type !== "stack") {
					const entry = file(value);
					return entry ? [entry] : [];
				}
				if (typeof stack.id !== "string" || !Array.isArray(stack.items)) return [];
				const items = stack.items.map(file).filter((item) => item !== null);
				if (items.length < 2) return items;
				return [
					{
						id: stack.id,
						type: "stack",
						items,
						used: stack.used === true,
						timestamp: typeof stack.timestamp === "number" ? stack.timestamp : 0
					}
				];
			})
			.slice(0, SHELF_PLACES);
	} catch {
		return [];
	}
}

/** The Search words that open it, also typed with the other keyboard language on. */
const SEARCH_WORDS = ["shelf", "رف", "الرف", "شيلف", "vt", "hgvt", "ساثمب", "adgt"];
export function searchesShelf(query: string): boolean {
	const typed = query.trim().toLowerCase();
	return SEARCH_WORDS.some(
		(word) => typed === word || (typed.length >= 3 && word.startsWith(typed))
	);
}
