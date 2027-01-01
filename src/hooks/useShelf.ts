import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { writeText } from "@tauri-apps/plugin-clipboard-manager";
import { startDrag } from "@crabnebula/tauri-plugin-drag";
import {
	allEntries,
	applyDrop,
	counted,
	entriesOf,
	fileName,
	fileSize,
	findSlot,
	planDrop,
	readyFiles,
	restoredShelf,
	savedShelf,
	shelfId,
	shortName,
	slotName,
	withLocated,
	withoutItems,
	withUsed,
	leaving,
	SHELF_PLACES,
	type Incoming,
	type Located,
	type ShelfEntry,
	type ShelfPlan,
	type ShelfSlot
} from "../shelf";
import { useNotchShared } from "./useLeadNotch";

const STORE = "bloom-shelf-items";
const UNDO_MS = 5000;
const TOLD_MS = 2500;
/** A drive that sleeps must not hold up the pictures after it. */
const PREVIEW_MS = 4000;

export interface ShelfPreview {
	thumb: string | null;
	text: string | null;
	folder: boolean;
}
const NO_PREVIEW: ShelfPreview = { thumb: null, text: null, folder: false };

interface Step {
	slots: ShelfSlot[];
	/** A picture made by the step, taken back with it. */
	made?: string;
}

export interface ShelfOptions {
	/** This window has a Shelf: every Notch does, and they all show the same one. */
	owner: boolean;
	/** The one Notch that writes the Shelf down for after a restart. */
	lead: boolean;
	/** Files come back after a restart. */
	keep: boolean;
	open: boolean;
	/** Home shows a few of its files. */
	glance: boolean;
	/** News while the Shelf is closed. */
	onNews: (text: string, undo?: () => void) => void;
	onClose: () => void;
	onTake: () => void;
	/** The drag ended; `back` when it was let go over the Notch itself. */
	onTaken: (back: boolean) => void;
}

export type ShelfMenuTarget = { kind: "item"; id: string } | { kind: "shelf" };

export function useShelf(options: ShelfOptions) {
	const { owner, lead, keep, open, glance } = options;
	const optionsRef = useRef(options);
	optionsRef.current = options;

	const shared = useNotchShared<ShelfSlot[]>(
		"shelf",
		owner,
		// Every window starts from what was written down, so whichever is
		// touched first cannot put an empty Shelf over it.
		() => (keep ? restoredShelf(localStorage.getItem(STORE)) : []),
		(next) => heardRef.current(next)
	);
	const slots = shared.value;
	const setSlots = shared.set;
	/** The live Shelf, also between two renders. */
	const current = shared.get;
	const [groupId, setGroupId] = useState<string | null>(null);
	const [selected, setSelected] = useState<ReadonlySet<string>>(new Set());
	const [fresh, setFresh] = useState<string | null>(null);
	const [menu, setMenu] = useState<ShelfMenuTarget | null>(null);
	const [toast, setToast] = useState<{ text: string; undo: boolean } | null>(null);
	const [plan, setPlan] = useState<ShelfPlan | null>(null);
	const steps = useRef<Step[]>([]);
	const toastTimer = useRef<number | undefined>(undefined);

	useEffect(() => {
		if (!owner || !lead) return;
		try {
			if (keep) localStorage.setItem(STORE, savedShelf(slots));
			else localStorage.removeItem(STORE);
		} catch {
			/* No room: the Shelf still works until Bloom closes. */
		}
	}, [owner, lead, keep, slots]);

	// Changed in another Notch: Undo here would take that back too.
	const heardRef = useRef((_next: ShelfSlot[]) => {});
	heardRef.current = (next) => {
		steps.current = [];
		setToast((now) => (now?.undo ? null : now));
		setSelected((now) =>
			now.size > 0 ? new Set([...now].filter((id) => findSlot(next, id))) : now
		);
		setMenu((now) => (now?.kind === "item" && !findSlot(next, now.id) ? null : now));
	};

	const tell = useCallback((text: string, undo = false) => {
		if (!optionsRef.current.open) {
			optionsRef.current.onNews(text, undo ? undoRef.current : undefined);
			return;
		}
		setToast({ text, undo });
		window.clearTimeout(toastTimer.current);
		toastTimer.current = window.setTimeout(() => setToast(null), undo ? UNDO_MS : TOLD_MS);
	}, []);
	useEffect(() => () => window.clearTimeout(toastTimer.current), []);

	const remember = (made?: string) => {
		steps.current = [...steps.current.slice(-19), { slots: current(), made }];
	};

	// Asked only when the Shelf opens or something arrives, never on a timer.
	const locate = useCallback(async () => {
		const here = new Set<string>();
		const files = allEntries(current()).filter((entry) => entry.path);
		if (files.length === 0) return here;
		const asked = files.map((entry) => entry.path as string);
		const found = await invoke<Located[]>("shelf_locate", {
			files: files.map((entry) => ({ path: entry.path, key: entry.key ?? null }))
		}).catch(() => null);
		if (found?.length === asked.length) {
			const next = withLocated(current(), asked, found);
			if (next !== current()) setSlots(next);
			for (const file of found)
				if (file.state === "here" || file.state === "moved") here.add(file.path);
		}
		return here;
	}, [setSlots]);

	const undo = useCallback(() => {
		const step = steps.current.pop();
		if (!step) return;
		if (step.made) void invoke("shelf_undo_smaller", { path: step.made }).catch(() => {});
		setSlots(step.slots);
		setSelected(new Set());
		setFresh(null);
		setToast(null);
		void locate();
	}, [locate, setSlots]);
	const undoRef = useRef(undo);
	undoRef.current = undo;

	useEffect(() => {
		if (open) {
			steps.current = [];
			void locate();
			return;
		}
		setGroupId(null);
		setSelected(new Set());
		setFresh(null);
		setMenu(null);
		setToast(null);
	}, [open, locate]);

	// Pictures: one at a time, and only those on show.
	const [previews, setPreviews] = useState<Record<string, ShelfPreview>>({});
	const loading = useRef(false);
	const group = groupId ? slots.find((slot) => slot.id === groupId) : undefined;
	const opened = group?.type === "stack" ? group : null;
	const wanted = useMemo(() => {
		const shown = opened
			? opened.items
			: open || glance
				? slots.flatMap((slot) => entriesOf(slot).slice(0, 3))
				: slots.slice(0, 1).flatMap((slot) => entriesOf(slot).slice(0, 1));
		return shown.flatMap((entry) => (entry.path && !entry.missing ? [entry.path] : []));
	}, [slots, opened, open, glance]);
	useEffect(() => {
		const path = wanted.find((item) => previews[item] === undefined);
		if (!path || loading.current) return;
		loading.current = true;
		let late: number | undefined;
		void Promise.race([
			invoke<ShelfPreview>("shelf_thumbnail", { path }).catch(() => NO_PREVIEW),
			new Promise<ShelfPreview>((done) => {
				late = window.setTimeout(() => done(NO_PREVIEW), PREVIEW_MS);
			})
		]).then((preview) => {
			window.clearTimeout(late);
			loading.current = false;
			const held = new Set(allEntries(current()).map((entry) => entry.path));
			// Pictures are data in memory: those of files that left go too.
			setPreviews((all) => ({
				...Object.fromEntries(Object.entries(all).filter(([key]) => held.has(key))),
				[path]: preview
			}));
		});
	}, [wanted, previews]);

	const hover = useCallback((incoming: Incoming) => {
		setPlan(planDrop(current(), incoming));
		setGroupId(null);
		setMenu(null);
		setToast(null);
		setFresh(null);
	}, []);
	const hoverEnd = useCallback(() => setPlan(null), []);

	/** Returns whether anything is on the Shelf because of it. */
	const add = useCallback(
		(incoming: Incoming) => {
			setPlan(null);
			const next = planDrop(current(), incoming);
			if (next.refused) {
				tell("Shelf is full of texts, remove one first");
				return false;
			}
			if (next.paths.length === 0 && next.text === null && !next.already) return false;
			if (!next.already) remember();
			const result = applyDrop(current(), next);
			setSlots(result.slots);
			setFresh(result.added);
			setGroupId(null);
			setSelected(new Set());
			if (next.already) tell("Already on the Shelf, moved to the front");
			else if (next.leaves) tell(`${shortName(slotName(next.leaves), 22)} left the Shelf`, true);
			void locate();
			return true;
		},
		[locate, setSlots, tell]
	);

	const remove = (ids: string[]) => {
		if (ids.length === 0) return;
		const first = findSlot(current(), ids[0]);
		remember();
		setSlots(withoutItems(current(), new Set(ids)));
		setSelected(new Set());
		setMenu(null);
		tell(
			ids.length === 1 && first
				? `${shortName(slotName(first), 24)} removed`
				: `${counted(ids.length, "item")} removed`,
			true
		);
	};
	const clear = (onlyUsed: boolean) => {
		const kept = onlyUsed ? current().filter((slot) => !slot.used) : [];
		const gone = current().length - kept.length;
		if (gone === 0) return;
		remember();
		setSlots(kept);
		setGroupId(null);
		setSelected(new Set());
		setMenu(null);
		tell(onlyUsed ? `${counted(gone, "item")} cleared` : "Shelf cleared", true);
	};

	const copy = async (list: ShelfSlot[]) => {
		setMenu(null);
		const files = readyFiles(list);
		const text = list.find((slot): slot is ShelfEntry => slot.type === "text");
		try {
			if (files.length > 0) {
				await invoke("shelf_copy_files", { paths: files.map((entry) => entry.path) });
				tell(
					files.length > 1
						? `${files.length} files copied`
						: `${shortName(files[0].name, 22)} copied`
				);
			} else if (text?.text) {
				await writeText(text.text);
				tell("Text copied");
			}
		} catch {
			tell("Could not copy");
		}
	};
	const copyPath = async (slot: ShelfSlot) => {
		setMenu(null);
		const paths = entriesOf(slot).flatMap((entry) => (entry.path ? [entry.path] : []));
		try {
			await writeText(paths.join("\n"));
			tell(paths.length > 1 ? `${paths.length} paths copied` : "Path copied");
		} catch {
			tell("Could not copy");
		}
	};
	const paste = async () => {
		const incoming = await invoke<Incoming>("shelf_paste").catch(() => null);
		if (!incoming) tell("The clipboard is busy");
		else if (!incoming.paths?.length && !incoming.text) tell("No files or text to paste");
		else add(incoming);
	};

	const makingSmaller = useRef(false);
	const makeSmaller = async (entry: ShelfEntry) => {
		if (!entry.path || makingSmaller.current) return;
		makingSmaller.current = true;
		setMenu(null);
		tell("Making a smaller copy");
		try {
			const made = await invoke<{ path: string; before: number; after: number }>(
				"shelf_make_smaller",
				{ path: entry.path }
			);
			remember(made.path);
			const now = current();
			const out = now.length >= SHELF_PLACES ? leaving(now) : undefined;
			const smaller: ShelfEntry = {
				id: shelfId(),
				type: "file",
				name: fileName(made.path),
				path: made.path,
				size: made.after,
				timestamp: Date.now()
			};
			setSlots([smaller, ...now.filter((slot) => slot !== out)]);
			setGroupId(null);
			setFresh(smaller.id);
			tell(`Smaller copy, ${fileSize(made.before)} to ${fileSize(made.after)}`, true);
			void locate();
		} catch (error) {
			tell(typeof error === "string" ? error : "Could not make it smaller");
		} finally {
			makingSmaller.current = false;
		}
	};
	const find = async (entry: ShelfEntry) => {
		setMenu(null);
		const found = await invoke<Located | null>("shelf_find", { name: entry.name }).catch(
			() => null
		);
		if (!found || found.state !== "here" || !entry.path) return;
		const next = withLocated(current(), [entry.path], [{ ...found, state: "moved" }]);
		setSlots(next);
		tell("Found, linked again");
	};

	/** A click: opens a file or a stack, copies a text, asks about a lost file. */
	const activate = (slot: ShelfSlot) => {
		if (slot.type === "stack") {
			setGroupId(slot.id);
			setSelected(new Set());
			setFresh(null);
			setToast(null);
		} else if (slot.type === "text") void copy([slot]);
		else if (slot.missing) setMenu({ kind: "item", id: slot.id });
		else if (slot.path) {
			optionsRef.current.onClose();
			invoke("shelf_open", { path: slot.path }).catch(() => {
				optionsRef.current.onNews(`Could not open ${shortName(slot.name, 24)}`);
				void locate();
			});
		}
	};
	const toggleSelected = (id: string) =>
		setSelected((now) => {
			const next = new Set(now);
			if (!next.delete(id)) next.add(id);
			return next;
		});

	// Dragging out: Windows takes over the pointer until the files land.
	const [dragIcon, setDragIcon] = useState<string | null>(null);
	const needsIcon = slots.length > 0 && dragIcon === null;
	useEffect(() => {
		if (!needsIcon) return;
		invoke<string | null>("shelf_drag_icon")
			.then(setDragIcon)
			.catch(() => {});
	}, [needsIcon]);
	const taking = useRef(false);
	const cameBack = useRef(false);
	const take = async (list: ShelfSlot[], held: () => boolean) => {
		if (taking.current || readyFiles(list).length === 0) return;
		// Windows reads every file's place while the whole of Bloom waits, so
		// only files that answered just now go along: a sleeping drive cannot
		// stop the Notch.
		const ids = new Set(list.flatMap(entriesOf).map((entry) => entry.id));
		const here = await locate();
		const files = allEntries(current()).filter(
			(entry) => ids.has(entry.id) && entry.path && here.has(entry.path)
		);
		const icon = files[0]?.path && (previews[files[0].path]?.thumb ?? dragIcon);
		if (!icon || !held() || taking.current) return;
		const paths = files.map((entry) => entry.path as string);
		taking.current = true;
		cameBack.current = false;
		optionsRef.current.onTake();
		startDrag({ item: paths, icon, mode: "copy" }, ({ result }) => {
			if (result === "Dropped" && !cameBack.current) setSlots(withUsed(current(), paths));
		})
			.catch(() => {
				optionsRef.current.onNews("Could not take the files");
				void locate();
			})
			.finally(() => {
				taking.current = false;
				optionsRef.current.onTaken(cameBack.current);
			});
	};

	return {
		slots: owner ? slots : [],
		shown: opened ? opened.items : slots,
		group: opened,
		closeGroup: () => {
			setGroupId(null);
			setSelected(new Set());
		},
		selected,
		selectAll: () => setSelected(new Set((opened ? opened.items : slots).map((slot) => slot.id))),
		toggleSelected,
		fresh,
		menu,
		setMenu,
		toast,
		plan,
		previews,
		hover,
		hoverEnd,
		add,
		remove,
		clear,
		undo,
		copy,
		copyPath,
		paste,
		makeSmaller,
		find,
		activate,
		take,
		/** True while its own files are being dragged out. */
		taking,
		/** Set when they were let go over the Notch again. */
		cameBack
	};
}
export type Shelf = ReturnType<typeof useShelf>;
