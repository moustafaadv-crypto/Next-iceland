import { useEffect, useRef, useState, type ReactNode } from "react";
import { invoke } from "@tauri-apps/api/core";
import { emit } from "@tauri-apps/api/event";
import { Check, ChevronRight, Pipette, Plus, Sun, Volume2, X } from "lucide-react";
import { BloomSelect, BloomSwitch, NotchButton, NotchField } from "../design-system/controls";
import {
	addCustomFolder,
	driveLetter,
	KNOWN_FOLDER_OPTIONS,
	parseCustomFolders,
	removeCustomFolder,
	type DockExtra
} from "../dockExtras";
import { selectedDisplay, toggleDisplay } from "../displays";
import { BAR_KEY, readBarItems, type BarItem, type Show } from "../notchItems";
import { EDGE_DELAYS, TRY_EVENT, type Trial } from "../surfaceEvents";
import { followsWindows, UNITS_KEY } from "../units";
import { isComposing } from "../keyboardInput";
import type { RowId } from "./catalog";
import { Chip, Choice, Pill, Problem, StopSlider, SubRow } from "./parts";
import type { Services, Shortcut } from "./services";
import type { Store } from "./store";
import {
	accentPatch,
	colorPatch,
	DEFAULTS,
	dockPlaceOn,
	edgeDelay,
	edgeDelayPatch,
	isChanged,
	isHex,
	openDockPlaces,
	STOPS,
	toggleDockPlace,
	type DockPlace
} from "./values";

export interface RowContext {
	store: Store;
	services: Services;
	displays: number;
	open: RowId | null;
	setOpen: (row: RowId | null) => void;
	reset: { asking: boolean; count: number; ask: (on: boolean) => void; run: () => void };
	transfer: { busy: boolean; run: (kind: "export" | "import") => void };
}
interface RowView {
	control: ReactNode;
	/** Under the row, while it is open. */
	inside?: ReactNode;
	note?: string;
	problem?: ReactNode;
}

const tryIt = (what: Trial) => void emit(TRY_EVENT, what).catch(() => {});

function Fold({ id, summary, ctx }: { id: RowId; summary: string; ctx: RowContext }) {
	const open = ctx.open === id;
	return (
		<Pill
			on={open}
			aria-expanded={open}
			onClick={() => ctx.setOpen(open ? null : id)}
			className="set-fold"
		>
			{summary}
			<ChevronRight size={12} strokeWidth={2.6} aria-hidden="true" />
		</Pill>
	);
}

const SHOWN = [
	{ id: "off", label: "Off" },
	{ id: "hover", label: "On hover" },
	{ id: "always", label: "Always" }
] as const;
const MODES = [
	{ id: "fixed", label: "Always" },
	{ id: "smart", label: "When there’s room" },
	{ id: "peek", label: "On hover" }
] as const;
const BAR_ITEMS: readonly (readonly [BarItem, string])[] = [
	["weather", "Weather"],
	["keyboard", "Keyboard language"],
	["battery", "Battery"],
	["percent", "Battery percentage"],
	["bluetooth", "Bluetooth"]
];
const PANELS = [
	["bloom-calendar-enabled", "Calendar"],
	["bloom-notch-command-center-enabled", "Controls"],
	["bloom-notch-devices-enabled", "Devices"]
] as const;
const SWATCHES = ["#0E5A6B", "#5B2A86", "#8A3324", "#F2C230"];
/** The key, the name beside its slider, and the full name for Undo and screen readers. */
const SIZE_GROUPS = [
	{
		title: "Closed Notch width",
		stops: STOPS.width,
		sizes: [
			["bloom-notch-width-resting", "Normal", "Notch width"],
			["bloom-notch-width-music", "With music", "Notch width with music"],
			["bloom-notch-width-device", "Device message", "Device message width"]
		]
	},
	{
		title: "Open panel size",
		stops: STOPS.panel,
		sizes: [
			["bloom-notch-card-calendar-scale", "Calendar", "Calendar panel"],
			["bloom-notch-card-command-center-scale", "Controls", "Controls panel"],
			["bloom-notch-card-devices-scale", "Devices", "Devices panel"],
			["bloom-notch-card-music-scale", "Music", "Music panel"]
		]
	}
] as const;
const START_ICONS = [
	["default", "/bloom.png", "Bloom"],
	["bloom-colorful", "/bloom-colorful.png", "Colorful"],
	["bloom-golden", "/bloom-golden.png", "Golden"],
	["bloom-biscuit", "/bloom-biscuit.png", "Orange"],
	["windows", "/windows-11.png", "Windows"]
] as const;
const MAX_ICON_BYTES = 512 * 1024;

const CARD_ATTACHED =
	"M10 52V39a7 7 0 0 1 7-7h17a4 4 0 0 0 4-4V7a7 7 0 0 1 7-7h30a7 7 0 0 1 7 7v21a4 4 0 0 0 4 4h17a7 7 0 0 1 7 7v13z";
function CardArt({ detached }: { detached: boolean }) {
	return (
		<svg width="74" height="32" viewBox="0 0 120 52" fill="currentColor" aria-hidden="true">
			{detached ? (
				<>
					<rect x="38" width="44" height="26" rx="7" />
					<rect x="10" y="32" width="100" height="20" rx="7" />
				</>
			) : (
				<path d={CARD_ATTACHED} />
			)}
		</svg>
	);
}
function SidesArt({ volumeLeft }: { volumeLeft: boolean }) {
	const [Left, Right] = volumeLeft ? [Volume2, Sun] : [Sun, Volume2];
	return (
		<>
			<svg width="74" height="32" viewBox="0 0 74 32" fill="currentColor" aria-hidden="true">
				<rect width="74" height="32" rx="6" opacity=".16" />
				<rect y="6" width="9" height="20" rx="3" />
				<rect x="65" y="6" width="9" height="20" rx="3" />
			</svg>
			<span className="set-sides" aria-hidden="true">
				<Left size={14} />
				<Right size={14} />
			</span>
		</>
	);
}

function Where({ store, displays }: RowContext) {
	const lines = [
		["Notch", "bloom-notch-displays", "bloom-notch-fullscreen-autohide"],
		["Dock", "bloom-dock-displays", "bloom-dock-fullscreen-autohide"],
		["Volume & brightness", "bloom-overlay-displays", null]
	] as const;
	const box = (label: string, on: boolean, toggle: () => void) => (
		<NotchButton
			key={label}
			role="checkbox"
			aria-checked={on}
			aria-label={label}
			className="set-box"
			onClick={toggle}
		>
			<Check size={15} strokeWidth={3} aria-hidden="true" />
		</NotchButton>
	);
	const screens = Array.from({ length: displays }, (_, at) => at + 1);
	return (
		<div
			className="set-table"
			style={{ gridTemplateColumns: `1fr repeat(${displays}, minmax(64px, 84px)) 128px` }}
		>
			<span />
			{screens.map((n) => (
				<small key={n}>Display {n}</small>
			))}
			<small>Hide in fullscreen</small>
			{lines.map(([name, key, fullscreen]) => (
				<div key={name} className="set-table-line">
					<b>{name}</b>
					{screens.map((n) =>
						box(`${name}, display ${n}`, selectedDisplay(store.value(key), n), () =>
							store.change("Where Bloom appears", {
								[key]: toggleDisplay(store.value(key), n, displays)
							})
						)
					)}
					{fullscreen ? (
						box(`${name}, hide in fullscreen`, store.value(fullscreen) !== "false", () =>
							store.change("Where Bloom appears", {
								[fullscreen]: String(store.value(fullscreen) === "false")
							})
						)
					) : (
						<span />
					)}
				</div>
			))}
		</div>
	);
}

const KEY_NAMES: Record<string, string> = { Space: "Space" };
/** Ctrl, Alt or Shift with Space, a letter, a number or F1 to F11. */
export function keysFrom(event: {
	code: string;
	ctrlKey: boolean;
	altKey: boolean;
	shiftKey: boolean;
}): string | null {
	const key =
		KEY_NAMES[event.code] ??
		/^(?:Key|Digit)([A-Z0-9])$/.exec(event.code)?.[1] ??
		/^(F(?:[1-9]|1[01]))$/.exec(event.code)?.[1];
	if (!key || !(event.ctrlKey || event.altKey)) return null;
	return [event.ctrlKey && "Ctrl", event.altKey && "Alt", event.shiftKey && "Shift", key]
		.filter(Boolean)
		.join("+");
}

function KeyRow({
	label,
	keys,
	other,
	say
}: {
	label: string;
	keys: Shortcut;
	other: Shortcut;
	say: Store["say"];
}) {
	const [recording, setRecording] = useState(false);
	const save = useRef(keys.set);
	save.current = keys.set;
	useEffect(() => {
		if (!recording) return;
		const onKey = (event: KeyboardEvent) => {
			event.preventDefault();
			event.stopPropagation();
			if (event.key === "Escape") return setRecording(false);
			if (["Control", "Shift", "Alt", "Meta"].includes(event.key) || event.repeat) return;
			const pressed = keysFrom(event);
			if (!pressed) return say("Start with Ctrl or Alt, then a letter, a number or Space");
			setRecording(false);
			if (other.enabled && pressed === other.shortcut)
				return say("Bloom already uses that one for something else");
			if (pressed !== keys.shortcut || !keys.enabled)
				void save.current({ enabled: true, shortcut: pressed });
		};
		const stop = () => setRecording(false);
		window.addEventListener("keydown", onKey, true);
		window.addEventListener("blur", stop);
		return () => {
			window.removeEventListener("keydown", onKey, true);
			window.removeEventListener("blur", stop);
		};
	}, [recording, keys.shortcut, keys.enabled, other.enabled, other.shortcut, say]);
	return (
		<SubRow label={label}>
			{keys.enabled && (
				<Pill
					disabled={!keys.ready}
					aria-label={`Turn off the ${label} shortcut`}
					onClick={() => void keys.set({ enabled: false, shortcut: keys.shortcut })}
				>
					Turn off
				</Pill>
			)}
			<NotchButton
				className={`set-key ${recording ? "recording" : ""}`}
				disabled={!keys.ready}
				aria-label={`${label} shortcut, ${keys.enabled ? keys.shortcut : "off"}. Press to change.`}
				onClick={() => setRecording(!recording)}
			>
				{recording ? "Press keys…" : keys.enabled ? keys.shortcut : "Set keys"}
			</NotchButton>
		</SubRow>
	);
}

const SPARE_KEYS = {
	search: ["Ctrl+Alt+Space", "Ctrl+Shift+K", "Ctrl+Alt+K"],
	clipboard: ["Ctrl+Alt+V", "Ctrl+Shift+Y", "Ctrl+Alt+Y"]
};
function KeyProblem({ kind, services }: { kind: keyof typeof SPARE_KEYS; services: Services }) {
	const keys = kind === "search" ? services.search : services.clipboardKey;
	const other = kind === "search" ? services.clipboardKey : services.search;
	if (!keys.problem) return null;
	if (!keys.taken) return <Problem>{keys.problem}</Problem>;
	const spare = SPARE_KEYS[kind].find((k) => k !== keys.taken && k !== other.shortcut)!;
	return (
		<Problem
			action={
				<NotchButton
					disabled={!keys.ready}
					onClick={() => void keys.set({ enabled: true, shortcut: spare })}
				>
					Use {spare}
				</NotchButton>
			}
		>
			Another app already uses {keys.taken}.
		</Problem>
	);
}

function ColorPicker({ store }: { store: Store }) {
	const color = store.value("bloom-theme-color");
	const [typed, setTyped] = useState<string | null>(null);
	const pick = (value: string) => store.change("Color", colorPatch(value));
	const commit = () => {
		if (typed === null) return;
		setTyped(null);
		if (isHex(typed)) pick(typed);
		else store.say("Use a HEX color like #0E5A6B");
	};
	const Dropper = (
		window as { EyeDropper?: new () => { open: () => Promise<{ sRGBHex: string }> } }
	).EyeDropper;
	return (
		<div className="set-group" role="group" aria-label="Color">
			{SWATCHES.map((swatch) => (
				<NotchButton
					key={swatch}
					className="set-swatch"
					aria-label={`Color ${swatch}`}
					aria-pressed={swatch === color.toUpperCase()}
					style={{ background: swatch }}
					onClick={() => pick(swatch)}
				/>
			))}
			<NotchField
				className="set-number wide"
				aria-label="HEX color"
				spellCheck={false}
				value={typed ?? color.toUpperCase()}
				onFocus={(event) => event.target.select()}
				onChange={(event) => setTyped(event.target.value)}
				onBlur={commit}
				onKeyDown={(event) => event.key === "Enter" && !isComposing(event) && commit()}
			/>
			{Dropper && (
				<Pill
					onClick={() =>
						// Escape rejects: nothing was picked.
						new Dropper().open().then(
							(picked) => pick(picked.sRGBHex),
							() => {}
						)
					}
				>
					<Pipette size={14} aria-hidden="true" />
					Pick
				</Pill>
			)}
		</div>
	);
}

interface Place {
	name: string;
	country: string;
	latitude: number;
	longitude: number;
}
function CityPicker({ store }: { store: Store }) {
	const saved = store.value("bloom-weather-city");
	const [typed, setTyped] = useState<string | null>(null);
	const [places, setPlaces] = useState<Place[] | null>(null);
	useEffect(() => {
		const name = typed?.trim() ?? "";
		setPlaces(null);
		if (name.length < 2) return;
		const stop = new AbortController();
		const timer = window.setTimeout(async () => {
			try {
				const reply = await fetch(
					`https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(name)}&count=5&language=en&format=json`,
					{ signal: stop.signal }
				);
				const { results } = (await reply.json()) as { results?: Place[] };
				setPlaces(results ?? []);
			} catch {
				if (!stop.signal.aborted) setPlaces([]);
			}
		}, 300);
		return () => {
			window.clearTimeout(timer);
			stop.abort();
		};
	}, [typed]);
	const refresh = () => {
		const { "bloom-weather-lat": lat, "bloom-weather-lon": lon } = store.now([
			"bloom-weather-lat",
			"bloom-weather-lon"
		]);
		return store
			.flush()
			.then((ok) =>
				ok ? emit("weather-refresh", lat && lon ? { lat: +lat, lon: +lon } : true) : undefined
			);
	};
	const choose = (place: Place | null) => {
		const patch = {
			"bloom-weather-lat": place ? String(place.latitude) : null,
			"bloom-weather-lon": place ? String(place.longitude) : null,
			"bloom-weather-city": place?.name ?? null
		};
		const before = store.now(Object.keys(patch));
		setTyped(null);
		store.live(patch);
		void refresh();
		store.record("Weather city", () => {
			store.live(before);
			return refresh();
		});
	};
	return (
		<>
			<SubRow label="City">
				<NotchField
					className="set-number city"
					aria-label="Weather city"
					placeholder="Type a city"
					value={typed ?? saved}
					onFocus={(event) => event.target.select()}
					onChange={(event) => setTyped(event.target.value)}
					onKeyDown={(event) => {
						if (isComposing(event) || event.repeat) return;
						if (event.key === "Enter" && places?.length) choose(places[0]);
						if (event.key === "Escape" && typed !== null) {
							event.preventDefault();
							setTyped(null);
						}
					}}
				/>
				{store.get("bloom-weather-lat") !== null && (
					<Pill onClick={() => choose(null)}>From time zone</Pill>
				)}
			</SubRow>
			{places && (
				<div className="set-group end">
					{places.map((place) => (
						<Pill key={`${place.latitude},${place.longitude}`} onClick={() => choose(place)}>
							{place.name}
							{place.country && <small>{place.country}</small>}
						</Pill>
					))}
					{places.length === 0 && <small>No city found. Check the name or the connection.</small>}
				</div>
			)}
		</>
	);
}

function Folders({ store }: { store: Store }) {
	const [drives, setDrives] = useState<{ letter: string; name: string }[]>([]);
	useEffect(() => {
		invoke<DockExtra[]>("get_dock_drives")
			.then((list) =>
				setDrives(
					list.flatMap((drive) => {
						const letter = driveLetter(drive);
						return letter ? [{ letter, name: drive.name }] : [];
					})
				)
			)
			.catch(() => {});
	}, []);
	const letters = drives.map((drive) => drive.letter);
	const chip = (place: DockPlace, name: string) => (
		<Chip
			key={name}
			on={dockPlaceOn(store.get, place)}
			onClick={() => store.change("Folders & drives", toggleDockPlace(store.get, place, letters))}
		>
			{name}
		</Chip>
	);
	const side = store.value("bloom-dock-extras-position");
	const custom = parseCustomFolders(store.value("bloom-dock-extras-custom-folders"));
	const add = async () => {
		const { open } = await import("@tauri-apps/plugin-dialog");
		const path = await open({
			title: "Add a folder to the Dock",
			directory: true,
			multiple: false
		}).catch(() => null);
		if (typeof path === "string")
			store.change("Folders & drives", {
				...openDockPlaces(store.get),
				"bloom-dock-extras-custom-folders": addCustomFolder(
					store.value("bloom-dock-extras-custom-folders"),
					path
				)
			});
	};
	return (
		<>
			<div className="set-group">
				{KNOWN_FOLDER_OPTIONS.map((folder) =>
					chip({ kind: "folder", id: folder.id }, folder.label)
				)}
				{drives.map((drive) => chip({ kind: "drive", id: drive.letter }, drive.name))}
				{chip({ kind: "bin" }, "Recycle Bin")}
				{side !== "off" &&
					custom.map((folder) => (
						<Chip
							key={folder.path}
							on
							title={folder.path}
							aria-label={`Remove ${folder.name}`}
							onClick={() =>
								store.change("Folders & drives", {
									"bloom-dock-extras-custom-folders": removeCustomFolder(
										store.value("bloom-dock-extras-custom-folders"),
										folder.path
									)
								})
							}
						>
							{folder.name}
							<X size={12} aria-hidden="true" />
						</Chip>
					))}
				<Pill onClick={() => void add()}>
					<Plus size={13} aria-hidden="true" />
					Add folder
				</Pill>
			</div>
			{side !== "off" && (
				<SubRow label="Side of the Dock">
					<Choice
						label="Side of the Dock"
						value={side === "left" ? "left" : "right"}
						options={[
							{ id: "left", label: "Left" },
							{ id: "right", label: "Right" }
						]}
						onChoose={(id) =>
							store.change("Folders & drives", { "bloom-dock-extras-position": id })
						}
					/>
				</SubRow>
			)}
		</>
	);
}

function StartIcons({ store }: { store: Store }) {
	const saved = store.value("bloom-start-icon");
	const own = saved.startsWith("custom:") ? saved.slice("custom:".length) : null;
	const choose = (value: string) => store.change("Start icon", { "bloom-start-icon": value });
	const pickFile = () => {
		const input = document.createElement("input");
		input.type = "file";
		input.accept = "image/png,image/jpeg,image/svg+xml,image/webp,image/x-icon";
		input.onchange = () => {
			const file = input.files?.[0];
			if (!file) return;
			if (file.size > MAX_ICON_BYTES) return store.say("Choose an image under 512 KB");
			const reader = new FileReader();
			reader.onload = () => choose(`custom:${String(reader.result)}`);
			reader.onerror = () => store.say("Bloom could not read that image");
			reader.readAsDataURL(file);
		};
		input.click();
	};
	return (
		<div className="set-group" role="radiogroup" aria-label="Start icon">
			{[...START_ICONS, ...(own ? ([[saved, own, "Your image"]] as const) : [])].map(
				([id, image, name]) => (
					<NotchButton
						key={name}
						role="radio"
						aria-checked={saved === id}
						aria-label={name}
						title={name}
						className={`set-icon ${id === "default" ? "own" : ""}`}
						onClick={() => choose(id)}
					>
						<img src={image} alt="" draggable={false} />
					</NotchButton>
				)
			)}
			<Pill onClick={pickFile}>Your image…</Pill>
		</div>
	);
}

function Excluded({ services }: { services: Services }) {
	const { usage } = services;
	const load = useRef(usage.showCatalog);
	useEffect(() => load.current(), []);
	return (
		<div className="set-group">
			{usage.data?.excluded.map((app) => (
				<Chip
					key={app.key}
					on
					disabled={!usage.ready}
					aria-label={`Stop excluding ${app.name}`}
					onClick={() => void usage.include(app.key)}
				>
					<bdi>{app.name}</bdi>
					<X size={12} aria-hidden="true" />
				</Chip>
			))}
			<BloomSelect
				aria-label="Add an app to exclude"
				value=""
				disabled={!usage.ready || usage.data?.catalog_loading}
				onChange={(event) => event.target.value && void usage.exclude(event.target.value)}
			>
				<option value="">{usage.data?.catalog_loading ? "Loading apps…" : "Add app…"}</option>
				{usage.data?.catalog.map((app) => (
					<option key={app.id} value={app.id}>
						{app.name}
					</option>
				))}
			</BloomSelect>
		</div>
	);
}

/** The control of one setting, and what opens under it. */
export function rowView(id: RowId, label: string, ctx: RowContext): RowView {
	const { store, services } = ctx;
	const flag = (key: string, disabled = false): RowView => ({
		control: (
			<BloomSwitch
				aria-label={label}
				checked={store.value(key) !== "false"}
				disabled={disabled}
				onChange={(event) => store.change(label, { [key]: String(event.target.checked) })}
			/>
		)
	});
	const slider = (saved: string, stops: readonly number[], unit: "%" | "px", factor: number) => ({
		control: <StopSlider {...{ store, label, saved, stops, unit, factor }} name={label} />
	});
	const mode = (key: string): RowView => ({
		control: (
			<Choice
				label={label}
				value={store.value(key) as (typeof MODES)[number]["id"]}
				options={MODES}
				onChoose={(next) => store.change(label, { [key]: next })}
			/>
		)
	});
	const bar = (kind: "volume" | "brightness"): RowView => {
		const shown = `bloom-${kind}-overlay-enabled`;
		const edge = `bloom-${kind}-edge-enabled`;
		const now =
			store.value(shown) === "false" ? "off" : store.value(edge) === "false" ? "change" : "edge";
		return {
			control: (
				<Choice
					label={label}
					value={now}
					options={[
						{ id: "off", label: "Off" },
						{ id: "change", label: "On change" },
						{ id: "edge", label: "Change or edge" }
					]}
					onChoose={(next) =>
						store.change(
							label,
							next === "off"
								? { [shown]: "false" }
								: { [shown]: "true", [edge]: String(next === "edge") }
						)
					}
				/>
			)
		};
	};
	switch (id) {
		case "autostart":
			return {
				control: (
					<BloomSwitch
						aria-label={label}
						checked={!!services.autostart.on}
						disabled={services.autostart.on === null || services.autostart.busy}
						onChange={(event) => void services.autostart.set(event.target.checked)}
					/>
				),
				problem: services.autostart.problem && <Problem>{services.autostart.problem}</Problem>
			};
		case "where": {
			const all = ["bloom-notch-displays", "bloom-dock-displays"].every((key) =>
				Array.from({ length: ctx.displays }, (_, at) => at + 1).every((n) =>
					selectedDisplay(store.value(key), n)
				)
			);
			return {
				control: (
					<Fold
						id={id}
						ctx={ctx}
						summary={
							ctx.displays === 1 && all
								? "This display"
								: all
									? ctx.displays === 2
										? "Both displays"
										: "All displays"
									: "Custom"
						}
					/>
				),
				inside: <Where {...ctx} />
			};
		}
		case "keys":
			return {
				control: (
					<Fold
						id={id}
						ctx={ctx}
						summary={services.search.enabled ? services.search.shortcut : "Search is off"}
					/>
				),
				inside: (
					<>
						<KeyRow
							label="Search"
							keys={services.search}
							other={services.clipboardKey}
							say={store.say}
						/>
						<KeyRow
							label="Clipboard"
							keys={services.clipboardKey}
							other={services.search}
							say={store.say}
						/>
						<SubRow label="Win+1 to 9 opens Dock apps">
							<BloomSwitch
								aria-label="Win+1 to 9 opens Dock apps"
								checked={store.value("bloom-dock-win-number-enabled") !== "false"}
								onChange={(event) =>
									store.change(label, {
										"bloom-dock-win-number-enabled": String(event.target.checked)
									})
								}
							/>
						</SubRow>
						<SubRow
							label="Emergency exit"
							note="Always on. Closes Bloom and brings the taskbar back."
						>
							<span className="set-key">Ctrl+Alt+Shift+F11</span>
						</SubRow>
					</>
				),
				problem: (services.search.problem || services.clipboardKey.problem) && (
					<>
						<KeyProblem kind="search" services={services} />
						<KeyProblem kind="clipboard" services={services} />
					</>
				)
			};
		case "units": {
			const windows = followsWindows(store.get);
			const line = (name: string, key: string, on: string, off: string) => (
				<SubRow label={name}>
					<BloomSwitch
						aria-label={name}
						checked={store.get(key) === on}
						onChange={(event) => store.change(label, { [key]: event.target.checked ? on : off })}
					/>
				</SubRow>
			);
			return {
				control: <Fold id={id} ctx={ctx} summary={windows ? "Same as Windows" : "Custom"} />,
				inside: (
					<>
						<SubRow label="Follow Windows">
							<BloomSwitch
								aria-label="Follow Windows"
								checked={windows}
								onChange={(event) =>
									store.change(label, { [UNITS_KEY]: event.target.checked ? "windows" : "custom" })
								}
							/>
						</SubRow>
						{!windows && (
							<>
								{line("24-hour time", "bloom-time-format-24h", "true", "false")}
								{line("Week starts Monday", "bloom-calendar-monday-first", "true", "false")}
								{line("Fahrenheit", "bloom-temp-unit", "fahrenheit", "celsius")}
							</>
						)}
					</>
				)
			};
		}
		case "backup":
			return {
				control: (
					<div className="set-group">
						<Pill disabled={ctx.transfer.busy} onClick={() => ctx.transfer.run("export")}>
							Export
						</Pill>
						<Pill disabled={ctx.transfer.busy} onClick={() => ctx.transfer.run("import")}>
							Import
						</Pill>
					</div>
				)
			};
		case "edge":
			return {
				control: (
					<Choice
						label={label}
						value={edgeDelay(store.get) as keyof typeof EDGE_DELAYS | ""}
						options={(Object.keys(EDGE_DELAYS) as (keyof typeof EDGE_DELAYS)[]).map((name) => ({
							id: name,
							label:
								String(EDGE_DELAYS[name]) === DEFAULTS["bloom-dock-edge-delay"]
									? `${name} (default)`
									: name
						}))}
						onChoose={(name) => store.change(label, edgeDelayPatch(name))}
					/>
				),
				note: edgeDelay(store.get)
					? undefined
					: "The edges still have different older values. Choose one for all."
			};
		case "power": {
			const leave = (command: string) => async () => {
				if (await store.flush())
					await invoke(command).catch(() => store.say("Bloom could not do that. Try again."));
			};
			return {
				control: (
					<div className="set-group">
						<Pill onClick={leave("restart_bloom")}>Restart</Pill>
						<Pill onClick={leave("quit_bloom")}>Quit</Pill>
					</div>
				)
			};
		}
		case "reset": {
			const { asking, count, ask, run } = ctx.reset;
			return asking
				? {
						note: count
							? `${count} changed ${count === 1 ? "setting goes" : "settings go"} back. You can undo it.`
							: "Everything is already at its default.",
						control: (
							<div className="set-group">
								{count > 0 && (
									<Pill primary onClick={run}>
										Reset
									</Pill>
								)}
								<Pill onClick={() => ask(false)}>Cancel</Pill>
							</div>
						)
					}
				: { control: <Pill onClick={() => ask(true)}>Reset…</Pill> };
		}
		case "theme":
			return {
				control: (
					<Choice
						label={label}
						value={store.value("bloom-theme-mode") as "dark"}
						options={
							[
								{ id: "dark", label: "Dark" },
								{ id: "light", label: "Light" },
								{ id: "custom", label: "Color" },
								{ id: "adaptive", label: "Windows" }
							] as { id: "dark"; label: string }[]
						}
						onChoose={async (next: string) => {
							if (next === "adaptive") {
								const accent = await invoke<string>("get_system_accent_color").catch(() => null);
								if (!accent) return store.say("Windows did not give its color");
								store.change(label, accentPatch(accent));
							} else if (next === "custom")
								store.change(label, {
									"bloom-theme-mode": next,
									...colorPatch(store.get("bloom-theme-color") ?? SWATCHES[0])
								});
							else store.change(label, { "bloom-theme-mode": next });
						}}
					/>
				)
			};
		case "color":
			return { control: <ColorPicker store={store} /> };
		case "opacity":
			return slider("bloom-theme-opacity", STOPS.opacity, "%", 100);
		case "round":
			return slider("bloom-corner-radius", STOPS.round, "px", 1);
		case "size":
			return slider("bloom-scale", STOPS.size, "%", 100);
		case "shine":
			return flag("bloom-edge-shine-enabled");
		case "corners":
			return flag("bloom-corners-enabled");
		case "notch-show":
			return mode("bloom-notch-mode");
		case "bar": {
			const items = readBarItems(store.get);
			const count = Object.values(items).filter((show) => show !== "off").length;
			return {
				control: <Fold id={id} ctx={ctx} summary={`${count} ${count === 1 ? "item" : "items"}`} />,
				inside: BAR_ITEMS.map(([item, name]) => (
					<SubRow key={item} label={name}>
						<Choice<Show>
							label={name}
							value={items[item]}
							options={SHOWN}
							onChoose={(show) =>
								store.change(label, { [BAR_KEY]: JSON.stringify({ ...items, [item]: show }) })
							}
						/>
					</SubRow>
				))
			};
		}
		case "panels": {
			const on = PANELS.filter(([key]) => store.value(key) !== "false").length;
			return {
				control: (
					<div className="set-group">
						{PANELS.map(([key, name]) => {
							const shown = store.value(key) !== "false";
							return (
								<Chip
									key={key}
									on={shown}
									onClick={() =>
										shown && on === 1
											? store.say("The Notch needs at least one panel")
											: store.change(label, { [key]: String(!shown) })
									}
								>
									{name}
								</Chip>
							);
						})}
					</div>
				)
			};
		}
		case "click": {
			const usual = store.value("bloom-notch-default-panel");
			const now = store.value("bloom-notch-remember-panel") !== "false" ? "last" : usual;
			const options = [
				{ id: "last", label: "Last used" },
				{ id: "calendar", label: "Calendar" },
				{ id: "command-center", label: "Controls" },
				...(store.value("bloom-notch-devices-enabled") === "true" || now === "devices"
					? [{ id: "devices", label: "Devices" }]
					: [])
			];
			return {
				control: (
					<Choice
						label={label}
						value={now}
						options={options}
						onChoose={(next) =>
							store.change(
								label,
								next === "last"
									? { "bloom-notch-remember-panel": "true" }
									: { "bloom-notch-remember-panel": "false", "bloom-notch-default-panel": next }
							)
						}
					/>
				)
			};
		}
		case "music": {
			const now =
				store.value("bloom-music-mode-enabled") === "false"
					? "off"
					: store.value("bloom-music-compact-notch") === "false"
						? "open"
						: "always";
			return {
				control: (
					<Choice
						label={label}
						value={now}
						options={[
							{ id: "off", label: "Off" },
							{ id: "open", label: "When open" },
							{ id: "always", label: "Always" }
						]}
						onChoose={(next) =>
							store.change(
								label,
								next === "off"
									? { "bloom-music-mode-enabled": "false" }
									: {
											"bloom-music-mode-enabled": "true",
											"bloom-music-compact-notch": String(next === "always")
										}
							)
						}
					/>
				)
			};
		}
		case "city":
			return {
				control: (
					<Fold id={id} ctx={ctx} summary={store.value("bloom-weather-city") || "From time zone"} />
				),
				inside: <CityPicker store={store} />
			};
		case "battery":
			return {
				control: (
					<div className="set-group">
						<Pill onClick={() => tryIt("battery")}>Try</Pill>
						<Choice
							label={label}
							value={store.value("bloom-battery-alert") as "time" | "level" | "off"}
							options={[
								{ id: "time", label: "20 min left" },
								{ id: "level", label: `At ${store.value("bloom-low-battery-threshold")}%` },
								{ id: "off", label: "Off" }
							]}
							onChoose={(next) => store.change(label, { "bloom-battery-alert": next })}
						/>
					</div>
				)
			};
		case "timer-sound":
			return {
				control: (
					<div className="set-group">
						<Pill onClick={() => tryIt("timer")}>Try</Pill>
						{flag("bloom-timer-sound-enabled").control}
					</div>
				)
			};
		case "shelf":
			return flag("bloom-shelf-persist");
		case "sizes":
			return {
				control: (
					<Fold
						id={id}
						ctx={ctx}
						summary={isChanged(id, store.get) ? "Custom" : "Default"}
					/>
				),
				inside: SIZE_GROUPS.map(({ title, stops, sizes }) => (
					<section key={title} className="set-sizes" aria-label={title}>
						<h2>{title}</h2>
						{sizes.map(([key, short, name]) => (
							<SubRow key={key} label={short}>
								<StopSlider
									{...{ store, stops }}
									label={name}
									name={name}
									saved={key}
									unit="%"
									factor={100}
								/>
							</SubRow>
						))}
					</section>
				))
			};
		case "dock":
			return flag("bloom-dock-enabled");
		case "dock-show":
			return mode("bloom-dock-mode");
		case "previews":
			return flag("bloom-dock-preview-enabled");
		case "cards":
			return {
				control: (
					<Choice
						cards
						label={label}
						value={store.value("bloom-dock-cards") as "attached" | "detached"}
						options={[
							{ id: "attached", label: "Attached", art: <CardArt detached={false} /> },
							{ id: "detached", label: "Detached", art: <CardArt detached /> }
						]}
						onChoose={(next) => store.change(label, { "bloom-dock-cards": next })}
					/>
				)
			};
		case "folders":
			return {
				control: (
					<Fold
						id={id}
						ctx={ctx}
						summary={store.value("bloom-dock-extras-position") === "off" ? "None" : "Shown"}
					/>
				),
				inside: <Folders store={store} />
			};
		case "full-width":
			return {
				...flag("bloom-dock-adaptive", store.value("bloom-dock-mode") !== "fixed"),
				note:
					store.value("bloom-dock-mode") === "fixed"
						? undefined
						: "Works while the Dock shows Always"
			};
		case "start-icon":
			return {
				control: (
					<Fold
						id={id}
						ctx={ctx}
						summary={
							START_ICONS.find(([icon]) => icon === store.value("bloom-start-icon"))?.[2] ??
							"Your image"
						}
					/>
				),
				inside: <StartIcons store={store} />
			};
		case "task-view":
			return flag("bloom-dock-task-view");
		case "volume":
			return bar("volume");
		case "brightness":
			return bar("brightness");
		case "sides":
			return {
				control: (
					<Choice
						cards
						label={label}
						value={store.value("bloom-volume-side") as "left" | "right"}
						options={[
							{ id: "right", label: "Brightness left", art: <SidesArt volumeLeft={false} /> },
							{ id: "left", label: "Volume left", art: <SidesArt volumeLeft /> }
						]}
						onChoose={(next) => store.change(label, { "bloom-volume-side": next })}
					/>
				)
			};
		case "suggest":
			return {
				control: (
					<BloomSwitch
						aria-label={label}
						checked={services.usage.suggesting}
						disabled={!services.usage.ready}
						onChange={(event) => void services.usage.setSuggesting(event.target.checked)}
					/>
				),
				problem: services.usage.problem && <Problem>{services.usage.problem}</Problem>
			};
		case "clipboard":
			return {
				control: (
					<Choice
						label={label}
						value={services.clipboard.history}
						disabled={!services.clipboard.ready}
						options={[
							{ id: "off", label: "Off" },
							{ id: "session", label: "This session" },
							{ id: "always", label: "Always" }
						]}
						onChoose={(next) => void services.clipboard.setHistory(next)}
					/>
				),
				problem: services.clipboard.problem && <Problem>{services.clipboard.problem}</Problem>
			};
		case "images":
			return {
				control: (
					<BloomSwitch
						aria-label={label}
						checked={services.clipboard.images}
						disabled={!services.clipboard.ready}
						onChange={(event) => void services.clipboard.setImages(event.target.checked)}
					/>
				)
			};
		case "hide-capture":
			return flag("bloom-clipboard-hide-in-capture");
		case "paste":
			return {
				control: (
					<BloomSwitch
						aria-label={label}
						checked={services.clipboard.paste === true}
						disabled={!services.clipboard.ready || services.clipboard.paste === null}
						onChange={(event) => void services.clipboard.setPasting(event.target.checked)}
					/>
				)
			};
		case "excluded": {
			const count = services.usage.data?.excluded.length ?? 0;
			return {
				control: (
					<Fold
						id={id}
						ctx={ctx}
						summary={count === 0 ? "None" : `${count} ${count === 1 ? "app" : "apps"}`}
					/>
				),
				inside: <Excluded services={services} />
			};
		}
		case "clear-usage":
			return { control: <ClearUsage services={services} /> };
	}
}

/** It cannot be undone, so it asks once in place. */
function ClearUsage({ services }: { services: Services }) {
	const [asking, setAsking] = useState(false);
	const count = services.usage.data?.history_count ?? 0;
	if (!asking || count === 0)
		return (
			<Pill disabled={!services.usage.ready || count === 0} onClick={() => setAsking(true)}>
				Clear…
			</Pill>
		);
	return (
		<div className="set-group">
			<small>This can’t be undone</small>
			<Pill
				primary
				onClick={() => {
					setAsking(false);
					void services.usage.clear();
				}}
			>
				Clear {count} {count === 1 ? "app" : "apps"}
			</Pill>
			<Pill onClick={() => setAsking(false)}>Cancel</Pill>
		</div>
	);
}
