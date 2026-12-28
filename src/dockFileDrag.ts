// Files held over the Dock: which icon or window takes them, and when a hold
// is long enough to bring a window forward. No DOM and no native calls here.

/** How long files rest on an item before its window comes forward. */
export const HOLD_MS = 500;
/** With a window list open, passing over a neighbouring icon must not swap it. */
export const SWITCH_MS = 220;
/** Bridges the gap between an icon and the window list above it. */
export const LEAVE_MS = 300;

export type DropSupport = "open" | "hold" | "elevated";

export type DropTarget =
	| { kind: "app"; key: string; windows: number[] }
	| { kind: "window"; key: string; hwnd: number };

export type FileDragView = {
	/** The app the files are over. */
	key: string | null;
	/** The window card they are over, if any. */
	hwnd: number | null;
	/** Unknown until the app has been checked. */
	support: DropSupport | null;
	holding: boolean;
	/** The app whose window list is open. */
	list: string | null;
	/** Its window is already in front. */
	raised: boolean;
	windows: number;
};

export const NO_FILE_DRAG: FileDragView = {
	key: null,
	hwnd: null,
	support: null,
	holding: false,
	list: null,
	raised: false,
	windows: 0
};

export type FileDragHost = {
	view: (view: FileDragView) => void;
	support: (drag: number, key: string) => Promise<DropSupport>;
	accept: (accept: boolean) => void;
	raise: (hwnd: number) => Promise<boolean>;
	open: (drag: number, key: string) => Promise<void>;
	cancel: () => void;
	fail: (error: unknown) => void;
	/** Without window previews there is no list to choose from. */
	listsWindows: () => boolean;
};

const sameTarget = (a: DropTarget | null, b: DropTarget | null) =>
	a === b ||
	(!!a &&
		!!b &&
		a.kind === b.kind &&
		a.key === b.key &&
		(a.kind !== "window" || (b.kind === "window" && a.hwnd === b.hwnd)));

export function createFileDrag(host: FileDragHost) {
	let drag = 0;
	let target: DropTarget | null = null;
	let next: DropTarget | null = null;
	let view = NO_FILE_DRAG;
	let known = new Map<string, DropSupport>();
	let raisedWindow: number | null = null;
	let holdTimer: ReturnType<typeof setTimeout> | undefined;
	let changeTimer: ReturnType<typeof setTimeout> | undefined;

	const show = (change: Partial<FileDragView>) => {
		view = { ...view, ...change };
		host.view(view);
	};
	const stopTimers = () => {
		clearTimeout(holdTimer);
		clearTimeout(changeTimer);
		changeTimer = undefined;
	};

	const reset = () => {
		stopTimers();
		target = next = null;
		drag = 0;
		raisedWindow = null;
		known = new Map();
		host.accept(false);
		if (view !== NO_FILE_DRAG) {
			view = NO_FILE_DRAG;
			host.view(view);
		}
	};

	const bringForward = async (hwnd: number) => {
		const id = drag;
		const at = target;
		const done = await host.raise(hwnd).catch(() => false);
		if (id !== drag) return;
		if (done) raisedWindow = hwnd;
		if (sameTarget(at, target)) show({ holding: false, raised: done });
	};

	const startHold = () => {
		clearTimeout(holdTimer);
		const at = target;
		if (!at || view.support === "elevated") return;
		const windows = at.kind === "window" ? [at.hwnd] : at.windows;
		// Nothing to bring forward, or its list is already open to choose from.
		if (!windows.length || (at.kind === "app" && view.list === at.key)) return;
		if (windows.length === 1 && windows[0] === raisedWindow) {
			show({ raised: true });
			return;
		}
		show({ holding: true });
		holdTimer = setTimeout(() => {
			if (windows.length > 1 && host.listsWindows()) show({ holding: false, list: at.key });
			else void bringForward(windows[0]);
		}, HOLD_MS);
	};

	const settle = (to: DropTarget | null) => {
		stopTimers();
		next = target = to;
		const support = to ? (known.get(to.key) ?? null) : null;
		show({
			key: to?.key ?? null,
			hwnd: to?.kind === "window" ? to.hwnd : null,
			support,
			holding: false,
			raised: false,
			list: to && view.list === to.key ? view.list : null,
			windows: to?.kind === "app" ? to.windows.length : to ? 1 : 0
		});
		// Accept while the check runs, so a quick drop isn't lost.
		host.accept(!!to && support !== "elevated");
		if (!to) return;
		startHold();
		if (support) return;
		const id = drag;
		void host
			.support(id, to.key)
			.catch((): DropSupport => "hold")
			.then((found) => {
				if (id !== drag) return;
				known.set(to.key, found);
				if (target?.key !== to.key) return;
				if (found === "elevated") {
					clearTimeout(holdTimer);
					host.accept(false);
					show({ support: found, holding: false });
				} else show({ support: found });
			});
	};

	const move = (to: DropTarget | null) => {
		if (!drag || sameTarget(to, next)) return;
		clearTimeout(changeTimer);
		changeTimer = undefined;
		next = to;
		if (sameTarget(to, target)) {
			// Back before the change took effect: the hold starts over.
			host.accept(!!to && view.support !== "elevated");
			startHold();
			return;
		}
		// While a list is open, only its own cards and icon answer at once.
		if (view.list && to?.key !== view.list) {
			clearTimeout(holdTimer);
			host.accept(false);
			show({ holding: false });
			changeTimer = setTimeout(() => settle(to), to ? SWITCH_MS : LEAVE_MS);
			return;
		}
		settle(to);
	};

	return {
		enter(id: number, to: DropTarget | null) {
			reset();
			drag = id;
			move(to);
			if (!to) host.accept(false);
		},
		move,
		leave: reset,
		drop(to: DropTarget | null) {
			const id = drag;
			if (!id) return;
			const wasRaised = raisedWindow !== null;
			const support = to ? known.get(to.key) : undefined;
			const windows = !to ? [] : to.kind === "window" ? [to.hwnd] : to.windows;
			reset();
			if (!to) {
				if (wasRaised) host.cancel();
				return;
			}
			if (support === "elevated") return;
			const finish = (found: DropSupport) => {
				if (found === "open") return host.open(id, to.key).catch(host.fail);
				// It can't open them from here; its window coming forward says so.
				if (found === "hold" && windows.length) return host.raise(windows[0]).then(() => {});
				if (found === "hold") host.fail("This app can't open these files.");
			};
			void (support ? Promise.resolve(support) : host.support(id, to.key))
				.catch((): DropSupport => "hold")
				.then(finish);
		}
	};
}

/** The short line above the icon. Empty when the window list says enough. */
export function fileDragLabel(view: FileDragView, name: string): string {
	if (!view.key || view.list === view.key || view.hwnd !== null) return "";
	if (view.support === "elevated") return "Runs as administrator, can’t take files";
	if (view.raised) return `Drop inside ${name}`;
	const hold = view.windows > 1 ? "hold to choose a window" : "hold to bring it forward";
	if (view.support === "open") return view.windows ? `Drop to open, or ${hold}` : "Drop to open";
	if (view.windows) return hold[0].toUpperCase() + hold.slice(1);
	return view.support === "hold" ? "Can’t open these files" : "";
}
