import {
	useCallback,
	useEffect,
	useLayoutEffect,
	useRef,
	useState,
	type CSSProperties
} from "react";
import { invoke } from "@tauri-apps/api/core";
import { getVersion } from "@tauri-apps/api/app";
import { listen } from "@tauri-apps/api/event";
import { getCurrentWebviewWindow } from "@tauri-apps/api/webviewWindow";
import {
	ChevronRight,
	Droplet,
	PanelBottom,
	PanelTop,
	Search,
	Settings,
	Volume2,
	X
} from "lucide-react";
import { BloomIconButton, BloomSearchField, NotchButton } from "../design-system/controls";
import { isComposing } from "../keyboardInput";
import { initTheme } from "../theme";
import {
	findSettings,
	pageLabel,
	PAGES,
	settingById,
	SETTINGS,
	type Page,
	type RowId,
	type SettingEntry
} from "./catalog";
import { Pill, Problem } from "./parts";
import { rowView, type RowContext } from "./rows";
import { useServices } from "./services";
import { useStore } from "./store";
import { isChanged, resetPatch, type Patch } from "./values";

const ICONS = {
	general: Settings,
	look: Droplet,
	notch: PanelTop,
	dock: PanelBottom,
	levels: Volume2,
	search: Search
};
export const WINDOW = { width: 860, height: 590 };

export function SettingsWindow() {
	const store = useStore();
	const services = useServices(store);
	const [page, setPage] = useState<Page>("general");
	const [more, setMore] = useState<Partial<Record<Page, boolean>>>({});
	const [open, setOpen] = useState<RowId | null>(null);
	const [query, setQuery] = useState("");
	const [marked, setMarked] = useState<RowId | null>(null);
	const [asking, setAsking] = useState(false);
	const [busy, setBusy] = useState(false);
	const [closing, setClosing] = useState(false);
	const [comparing, setComparing] = useState(false);
	const [displays, setDisplays] = useState(1);
	const [version, setVersion] = useState("");
	const search = useRef<HTMLInputElement>(null);
	const content = useRef<HTMLDivElement>(null);
	const { flush, undo, compare, loaded } = store;
	const scale = Number(store.value("bloom-scale")) || 1;

	useEffect(() => initTheme(), []);
	// Windows blurs what is behind the window, and tints it dark or light.
	useEffect(() => {
		const root = document.documentElement;
		let last: boolean | undefined;
		const sync = () => {
			const dark = !root.classList.contains("light-mode");
			if (dark === last) return;
			last = dark;
			invoke<boolean>("settings_blur", { dark })
				.then((on) => root.classList.toggle("native-blur", on === true))
				.catch(() => {});
		};
		sync();
		const themes = new MutationObserver(sync);
		themes.observe(root, { attributes: true, attributeFilter: ["class"] });
		return () => themes.disconnect();
	}, []);
	useEffect(() => {
		if (!loaded) return;
		document.documentElement.dataset.settingsReady = "true";
		document.getElementById("settings-loading")?.setAttribute("aria-hidden", "true");
		document.getElementById("root")?.setAttribute("aria-busy", "false");
		search.current?.focus({ preventScroll: true });
	}, [loaded]);
	useEffect(() => {
		invoke("resize_settings_window", {
			width: WINDOW.width * scale,
			height: WINDOW.height * scale
		}).catch(console.error);
	}, [scale]);
	useEffect(() => {
		getVersion().then(setVersion, () => {});
		const count = () =>
			invoke<number>("get_display_count").then(
				(n) => setDisplays(Math.max(1, n)),
				() => {}
			);
		void count();
		const timer = window.setInterval(count, 3000);
		const quiet = (event: Event) => event.preventDefault();
		document.addEventListener("contextmenu", quiet);
		return () => {
			window.clearInterval(timer);
			document.removeEventListener("contextmenu", quiet);
		};
	}, []);

	const leaving = useRef(false);
	const close = useCallback(async () => {
		if (leaving.current) return;
		leaving.current = true;
		setClosing(true);
		try {
			if (await flush()) await invoke("close_settings_window");
		} catch (error) {
			console.error("Settings did not close:", error);
		} finally {
			leaving.current = false;
			setClosing(false);
		}
	}, [flush]);
	useEffect(() => {
		const stop = getCurrentWebviewWindow().onCloseRequested((event) => {
			event.preventDefault();
			return close();
		});
		return () => void stop.then((off) => off());
	}, [close]);

	const goPage = (next: Page) => {
		setPage(next);
		setQuery("");
		setOpen(null);
		setAsking(false);
		if (content.current) content.current.scrollTop = 0;
	};
	/** Opened for one setting: from Search, or a right click on the thing itself. */
	const goTo = useCallback((id: string) => {
		const row = settingById(id);
		if (!row) return;
		setQuery("");
		setPage(row.page);
		if (row.more) setMore((now) => ({ ...now, [row.page]: true }));
		setOpen(row.id);
		setMarked(row.id);
	}, []);
	useEffect(() => {
		const take = () =>
			invoke<string | null>("take_settings_target").then(
				(id) => id && goTo(id),
				() => {}
			);
		void take();
		const stop = listen("settings-target", () => void take());
		return () => void stop.then((off) => off());
	}, [goTo]);
	useLayoutEffect(() => {
		if (!marked || !loaded) return;
		content.current?.querySelector(`[data-row="${marked}"]`)?.scrollIntoView({ block: "center" });
		const timer = window.setTimeout(() => setMarked(null), 1600);
		return () => window.clearTimeout(timer);
	}, [marked, loaded]);

	const onKey = useRef((_: KeyboardEvent) => {});
	onKey.current = (event) => {
		if (isComposing(event)) return;
		// An empty search field has nothing of its own to undo.
		const typing =
			event.target instanceof HTMLInputElement &&
			event.target.type !== "range" &&
			event.target.type !== "checkbox" &&
			event.target.value !== "";
		if (event.ctrlKey && !event.altKey && !event.shiftKey && event.code === "KeyZ" && !typing) {
			event.preventDefault();
			void undo();
		} else if (event.ctrlKey && !event.altKey && event.code === "KeyF") {
			event.preventDefault();
			search.current?.focus();
		} else if (event.key === "Escape" && !event.defaultPrevented) {
			if (query) setQuery("");
			else if (asking) setAsking(false);
			else if (open) setOpen(null);
			else void close();
		}
	};
	useEffect(() => {
		const listener = (event: KeyboardEvent) => onKey.current(event);
		window.addEventListener("keydown", listener);
		return () => window.removeEventListener("keydown", listener);
	}, []);
	useEffect(() => {
		if (!comparing) return;
		compare(true);
		const stop = () => setComparing(false);
		window.addEventListener("pointerup", stop);
		window.addEventListener("keyup", stop);
		window.addEventListener("blur", stop);
		return () => {
			window.removeEventListener("pointerup", stop);
			window.removeEventListener("keyup", stop);
			window.removeEventListener("blur", stop);
			compare(false);
		};
	}, [comparing, compare]);

	/** Rows a service keeps: how each goes back to its default, and returns. */
	const { autostart, usage, clipboard, search: searchKey, clipboardKey } = services;
	const keysOn = searchKey.enabled || clipboardKey.enabled;
	const setKeys = async (searchOn: boolean, clipboardOn: boolean) => {
		if (searchKey.enabled)
			await searchKey.set({ enabled: searchOn, shortcut: searchKey.shortcut }, true);
		if (clipboardKey.enabled)
			await clipboardKey.set({ enabled: clipboardOn, shortcut: clipboardKey.shortcut }, true);
	};
	const kept: Partial<Record<RowId, { on: boolean; set: (on: boolean) => Promise<unknown> }>> = {
		autostart: { on: autostart.on === true, set: (on) => autostart.set(on, true) },
		keys: { on: keysOn, set: (on) => setKeys(on, on) },
		suggest: { on: usage.suggesting, set: (on) => usage.setSuggesting(on, true) },
		clipboard: {
			on: clipboard.history !== "off",
			set: (on) => clipboard.setHistory(on ? clipboard.history : "off", true)
		},
		images: { on: clipboard.images, set: (on) => clipboard.setImages(on, true) },
		paste: { on: clipboard.paste === true, set: (on) => clipboard.setPasting(on, true) }
	};
	const changed = (id: RowId) => !!kept[id]?.on || isChanged(id, store.get);
	const resettable = SETTINGS.filter((row) => changed(row.id));
	const reset = async (label: string, ids: readonly RowId[]) => {
		setAsking(false);
		const patch: Patch = Object.assign({}, ...ids.map(resetPatch));
		const before = store.now(Object.keys(patch));
		const services = ids.flatMap((id) => (kept[id]?.on ? [kept[id]!] : []));
		store.live(patch);
		for (const service of services) await service.set(false);
		store.record(label, async () => {
			store.live(before);
			for (const service of services) await service.set(true);
		});
	};
	const transfer = async (kind: "export" | "import") => {
		if (busy) return;
		setBusy(true);
		try {
			await flush();
			const path = await invoke<string | null>(
				kind === "export" ? "export_settings_to_file" : "import_settings_from_file"
			);
			if (!path) return;
			if (kind === "import") {
				await store.reload();
				await autostart.refresh();
			}
			store.say(kind === "export" ? "Settings saved to the file" : "Settings brought back");
		} catch {
			store.say(
				kind === "export"
					? "The file was not saved. Try another place."
					: "That file did not work. Nothing changed."
			);
		} finally {
			setBusy(false);
		}
	};

	const ctx: RowContext = {
		store,
		services,
		displays,
		open,
		setOpen,
		reset: {
			asking,
			count: resettable.length,
			ask: setAsking,
			run: () =>
				void reset(
					"All settings",
					resettable.map((row) => row.id)
				)
		},
		transfer: { busy, run: (kind) => void transfer(kind) }
	};
	const row = (entry: SettingEntry) => {
		const { id, label } = entry;
		const view = rowView(id, label, ctx);
		const note = view.note ?? entry.note;
		return (
			<div key={id} data-row={id} className={`set-row ${marked === id ? "marked" : ""}`}>
				<div className="set-line">
					<div className="set-label">
						{label}
						{changed(id) && (
							<NotchButton
								className="set-dot"
								aria-label={`Reset ${label} to default`}
								title="Back to default"
								onClick={() => void reset(label, [id])}
							/>
						)}
						{note && <small>{note}</small>}
					</div>
					{view.control}
				</div>
				{open === id && view.inside && <div className="set-inside">{view.inside}</div>}
				{view.problem}
			</div>
		);
	};
	const rows = SETTINGS.filter(
		(entry) =>
			entry.page === page && (entry.id !== "color" || store.value("bloom-theme-mode") === "custom")
	);
	const hidden = rows.filter((entry) => entry.more);
	const found = query.trim() ? findSettings(query) : null;

	return (
		<div
			className="settings-container bloom-design-system"
			dir="ltr"
			style={{ zoom: scale, "--panel-zoom": scale } as CSSProperties}
			inert={closing}
		>
			<div className="set-drag" data-tauri-drag-region />
			<nav className="set-nav" aria-label="Settings pages">
				<BloomSearchField
					ref={search}
					icon={<Search size={15} />}
					className="set-search"
					aria-label="Search settings"
					placeholder="Search settings"
					autoComplete="off"
					spellCheck={false}
					dir="auto"
					value={query}
					onChange={(event) => {
						setQuery(event.target.value);
						setOpen(null);
						if (content.current) content.current.scrollTop = 0;
					}}
				/>
				{PAGES.map(({ id, label }) => {
					const Icon = ICONS[id];
					const current = !found && id === page;
					return (
						<NotchButton
							key={id}
							className="set-page"
							aria-current={current ? "page" : undefined}
							onClick={() => goPage(id)}
						>
							<Icon size={16} aria-hidden="true" />
							{label}
						</NotchButton>
					);
				})}
				<small className="set-version">Bloom Next {version}</small>
			</nav>
			<main ref={content} className="set-content">
				<header>
					<h1>{found ? (found.length ? "Results" : "Nothing found") : pageLabel(page)}</h1>
					{!found && page === "look" && (
						<Pill
							on={comparing}
							onPointerDown={() => setComparing(true)}
							onKeyDown={(event) => {
								if (event.key === " " && !event.repeat) setComparing(true);
							}}
						>
							{comparing ? "Before" : "Hold to compare"}
						</Pill>
					)}
				</header>
				{store.loadError && (
					<Problem
						action={<NotchButton onClick={() => void store.reload()}>Try again</NotchButton>}
					>
						Your saved settings did not load. What you see may be the defaults.
					</Problem>
				)}
				{store.saveError && (
					<Problem action={<NotchButton onClick={store.dismissSaveError}>OK</NotchButton>}>
						The last change was not saved. {store.saveError}
					</Problem>
				)}
				{found ? (
					found.length ? (
						found.map((entry) => (
							<div key={entry.id}>
								<div className="set-found">{pageLabel(entry.page)}</div>
								{row(entry)}
							</div>
						))
					) : (
						<p className="set-empty">Try another word, in Arabic or English.</p>
					)
				) : (
					<>
						{rows.filter((entry) => !entry.more).map(row)}
						{hidden.length > 0 && (
							<>
								<NotchButton
									className="set-more"
									aria-expanded={!!more[page]}
									onClick={() => setMore((now) => ({ ...now, [page]: !now[page] }))}
								>
									<ChevronRight size={14} strokeWidth={2.6} aria-hidden="true" />
									More
								</NotchButton>
								{more[page] && hidden.map(row)}
							</>
						)}
					</>
				)}
			</main>
			<BloomIconButton
				className="set-close"
				aria-label="Close Settings"
				onClick={() => void close()}
			>
				<X size={15} />
			</BloomIconButton>
			<div className="set-toast" role="status">
				{store.toast && (
					<div>
						{store.toast.text}
						{store.toast.undo && <NotchButton onClick={() => void undo()}>Undo</NotchButton>}
					</div>
				)}
			</div>
		</div>
	);
}
