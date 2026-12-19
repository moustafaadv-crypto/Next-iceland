import { useEffect, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import {
	Search,
	AppWindow,
	Pin,
	ClipboardList,
	Layers,
	MoreHorizontal,
	ArrowUp,
	ArrowDown,
	Plus,
	Play,
	Settings2,
	Folder,
	Globe,
	X
} from "lucide-react";
import { indexLauncherApps, searchLauncherApps } from "../../src/launcherSearch";
import {
	apps,
	clips,
	dedup,
	initialWorkspaces,
	makeWorkspace,
	ranked,
	sections,
	type Workspace
} from "./model";
import "../../src/design-system/tokens.css";
import "./style.css";
const q = new URLSearchParams(location.search),
	index = indexLauncherApps(apps);
function Lab() {
	const [option, setOption] = useState(q.get("option") || "B"),
		[light, setLight] = useState(q.get("theme") === "light"),
		[compact, setCompact] = useState(q.get("size") === "compact");
	const [workspaces, setWorkspaces] = useState(initialWorkspaces),
		[active, setActive] = useState("design"),
		[globalPins, setGlobalPins] = useState(["edge"]),
		[dockPins, setDockPins] = useState(["edge", "notepad"]);
	const [query, setQuery] = useState(""),
		[panel, setPanel] = useState("Applications"),
		[selected, setSelected] = useState(0),
		[menu, setMenu] = useState<string | null>(null),
		[manager, setManager] = useState(false),
		[launch, setLaunch] = useState(false);
	const [message, setMessage] = useState(""),
		[fault, setFault] = useState("ready"),
		[suggest, setSuggest] = useState(true),
		[history, setHistory] = useState(true),
		[excluded, setExcluded] = useState<string[]>([]),
		[sync, setSync] = useState(false);
	const [filter, setFilter] = useState("All"),
		[category, setCategory] = useState("All types"),
		[running, setRunning] = useState<string[]>([]),
		[chosen, setChosen] = useState<string[]>([]),
		[resource, setResource] = useState(""),
		[clipPins, setClipPins] = useState(["c1", "c3"]);
	const search = useRef<HTMLInputElement>(null),
		menuButton = useRef<HTMLButtonElement | null>(null),
		drag = useRef("");
	const ws = workspaces.find((w) => w.id === active),
		local = ws && !ws.inherit["Launcher pins"] ? ws.pins : [],
		allPins = dedup(globalPins, local);
	const resources =
		ws?.resources.filter(
			(r) =>
				!ws.inherit[
					r.startsWith("Folder") ? "Folders" : r.startsWith("File") ? "Files" : "Web links"
				]
		) || [];
	const recommendations = suggest
		? ranked(ws, excluded, history)
				.filter((a) => !allPins.includes(a.id))
				.slice(0, option === "A" ? 1 : 3)
		: [];
	const recent = history
		? apps
				.filter(
					(a) =>
						!excluded.includes(a.id) &&
						!allPins.includes(a.id) &&
						!recommendations.some((r) => r.id === a.id)
				)
				.sort((a, b) => a.age - b.age)
				.slice(0, option === "A" ? 1 : 2)
		: [];
	const results = query
		? searchLauncherApps(index, query, 8)
		: dedup(
				allPins,
				[...recommendations, ...recent].map((a) => a.id)
			)
				.map((id) => apps.find((a) => a.id === id)!)
				.filter(Boolean);
	useEffect(() => {
		document.documentElement.classList.toggle("light-mode", light);
	}, [light]);
	useEffect(() => {
		search.current?.focus();
	}, [panel]);
	useEffect(() => {
		if (manager || launch) document.querySelector<HTMLButtonElement>("dialog button")?.focus();
		else search.current?.focus();
	}, [manager, launch]);
	useEffect(() => {
		if (menu) document.querySelector<HTMLButtonElement>(".context-menu button")?.focus();
		else (menuButton.current || search.current)?.focus();
	}, [menu]);
	const update = (next: Partial<Workspace>) =>
		setWorkspaces((old) => old.map((w) => (w.id === active ? { ...w, ...next } : w)));
	const announce = (s: string) => setMessage(s);
	const switchWorkspace = (id: string) => {
		setActive(id);
		setMenu(null);
		setSelected(0);
		announce("Workspace changed. Running applications and clipboard history are preserved.");
	};
	const pin = (id: string, target: string) => {
		if (target === "global")
			setGlobalPins((p) => (p.includes(id) ? p.filter((i) => i !== id) : [...p, id]));
		if (target === "workspace" && ws)
			update({
				pins: ws.pins.includes(id) ? ws.pins.filter((i) => i !== id) : [...ws.pins, id],
				inherit: { ...ws.inherit, "Launcher pins": false }
			});
		if (target === "dock")
			setDockPins((p) => (p.includes(id) ? p.filter((i) => i !== id) : [...p, id]));
		if (sync && target !== "dock") setDockPins((p) => dedup(p, [id]));
		setMenu(null);
		announce("Pin updated in this review session.");
	};
	const move = (id: string, direction: number) => {
		const global = globalPins.includes(id),
			list = global ? [...globalPins] : [...local],
			i = list.indexOf(id),
			j = i + direction;
		if (i < 0 || j < 0 || j >= list.length) return;
		[list[i], list[j]] = [list[j], list[i]];
		global ? setGlobalPins(list) : update({ pins: list });
	};
	const execute = (id: string) => {
		announce(`${apps.find((a) => a.id === id)?.name}: simulated launch only.`);
		setRunning((p) => dedup(p, [id]));
	};
	const openMenu = (id: string, button?: HTMLButtonElement) => {
		menuButton.current = button || null;
		setMenu(id);
	};
	const keydown = (e: React.KeyboardEvent) => {
		if (e.nativeEvent.isComposing || e.keyCode === 229) return;
		const editing =
			e.target instanceof HTMLInputElement ||
			e.target instanceof HTMLTextAreaElement ||
			e.target instanceof HTMLSelectElement;
		if (e.key === "Escape") {
			e.preventDefault();
			if (menu) setMenu(null);
			else if (manager) setManager(false);
			else if (launch) setLaunch(false);
			else if (query) setQuery("");
			else if (panel !== "Applications") setPanel("Applications");
			else announce("Panel dismissed (simulation).");
			return;
		}
		if (manager || launch || menu) return;
		if (e.ctrlKey && !e.altKey && !e.shiftKey && ["1", "2", "3"].includes(e.key)) {
			e.preventDefault();
			setPanel(["Applications", "Clipboard", "Workspaces"][Number(e.key) - 1]);
			return;
		}
		if (editing && e.target !== search.current) return;
		if (
			panel === "Applications" &&
			["ArrowDown", "ArrowUp"].includes(e.key) &&
			!e.ctrlKey &&
			!e.altKey &&
			!e.shiftKey
		) {
			e.preventDefault();
			setSelected(
				(s) =>
					(s + (e.key === "ArrowDown" ? 1 : -1) + Math.max(results.length, 1)) %
					Math.max(results.length, 1)
			);
		}
		if (panel === "Applications" && e.key === "Enter" && results[selected]) {
			e.preventDefault();
			execute(results[selected].id);
		}
		if (
			panel === "Applications" &&
			e.ctrlKey &&
			e.key.toLowerCase() === "p" &&
			!editing &&
			results[selected]
		) {
			e.preventDefault();
			openMenu(results[selected].id);
		}
	};
	const tile = (id: string, reason?: string) => {
		const app = apps.find((a) => a.id === id);
		if (!app) return null;
		return (
			<div
				key={id}
				className={"app-row " + (results[selected]?.id === id ? "selected" : "")}
				draggable={!query}
				onDragStart={() => {
					drag.current = id;
				}}
				onDragOver={(e) => e.preventDefault()}
				onDrop={(e) => {
					e.preventDefault();
					const source = drag.current;
					if (globalPins.includes(source) && globalPins.includes(id)) {
						const list = globalPins.filter((i) => i !== source);
						list.splice(list.indexOf(id), 0, source);
						setGlobalPins(list);
					} else if (local.includes(source) && local.includes(id)) {
						const list = local.filter((i) => i !== source);
						list.splice(list.indexOf(id), 0, source);
						update({ pins: list });
					}
				}}
				onContextMenu={(e) => {
					e.preventDefault();
					openMenu(id);
				}}
			>
				<button
					className="app-main"
					onFocus={() =>
						setSelected(
							Math.max(
								0,
								results.findIndex((r) => r.id === id)
							)
						)
					}
					onClick={() => execute(id)}
				>
					<span className="app-icon" style={{ background: app.color }}>
						<AppWindow size={19} />
					</span>
					<span>
						<b>{app.name}</b>
						<small>
							{reason ||
								(globalPins.includes(id)
									? "Global pin"
									: local.includes(id)
										? "Workspace pin"
										: "Application")}
						</small>
					</span>
				</button>
				<button
					className="icon-button"
					aria-label={`Actions for ${app.name}`}
					onClick={(e) => openMenu(id, e.currentTarget)}
				>
					<MoreHorizontal size={16} />
				</button>
			</div>
		);
	};
	const group = (label: string, ids: string[], reasons?: string[]) =>
		ids.length > 0 && (
			<section className="app-group">
				<h2>
					{label}
					<span>{ids.length}</span>
				</h2>
				<div className="app-items">{ids.map((id, i) => tile(id, reasons?.[i]))}</div>
			</section>
		);
	const visibleClips = clips.filter(
		(c) =>
			(filter === "All" ||
				filter === "Recent" ||
				(filter === "Pinned" && clipPins.includes(c.id)) ||
				(filter === "Frequently Used" && c.uses >= 3) ||
				(filter === "Workspace collections" && c.workspace === active)) &&
			(category === "All types" || category === c.type) &&
			c.text.toLowerCase().includes(query.toLowerCase())
	);
	return (
		<main
			className={"concept-lab option-" + option + (compact ? " compact" : "")}
			onKeyDown={keydown}
			dir="ltr"
		>
			<header className="review-toolbar">
				<span>CONCEPT LAB · Synthetic data</span>
				<div>
					<select aria-label="Concept" value={option} onChange={(e) => setOption(e.target.value)}>
						<option value="A">A · Minimal</option>
						<option value="B">B · Productivity</option>
						<option value="C">C · Workspace hub</option>
					</select>
					<button onClick={() => setLight(!light)}>{light ? "Dark theme" : "Light theme"}</button>
					<button onClick={() => setCompact(!compact)}>{compact ? "Expand" : "Compact"}</button>
				</div>
			</header>
			<div className="palette">
				<header className="brand">
					<img src="bloom.png" width="24" height="24" alt="" />
					<strong>Bloom Next</strong>
					<span>
						{option === "A"
							? "A little space. A faster start."
							: option === "B"
								? "Your next action, within reach."
								: "One space for this moment."}
					</span>
				</header>
				<div className="search">
					<Search size={20} />
					<input
						ref={search}
						aria-label="Search"
						placeholder={
							panel === "Clipboard"
								? "Search sample clipboard…"
								: "Search applications · English or العربية"
						}
						value={query}
						onChange={(e) => {
							setQuery(e.target.value);
							setSelected(0);
						}}
						autoFocus
					/>
					<kbd>Esc</kbd>
				</div>
				<div className="navigation">
					<nav aria-label="Panel">
						{[
							["Applications", AppWindow],
							["Clipboard", ClipboardList],
							["Workspaces", Layers]
						].map(([name, Icon]: any) => (
							<button
								key={name}
								aria-pressed={panel === name}
								onClick={() => {
									setPanel(name);
									setQuery("");
									setSelected(0);
								}}
							>
								<Icon size={15} />
								{name}
							</button>
						))}
					</nav>
					<select
						aria-label="Active Workspace"
						value={active}
						onChange={(e) => switchWorkspace(e.target.value)}
					>
						<option value="">Global · no Workspace</option>
						{workspaces.map((w) => (
							<option key={w.id} value={w.id}>
								{w.name}
							</option>
						))}
					</select>
				</div>
				<div className="content">
					{fault === "loading" ? (
						<p role="status" className="empty">
							Loading sample catalog…
						</p>
					) : fault === "error" ? (
						<div role="alert" className="empty">
							<h2>Applications unavailable</h2>
							<p>Your pins are safe. Try again.</p>
							<button onClick={() => setFault("ready")}>Retry</button>
						</div>
					) : fault === "empty" ? (
						<div className="empty">
							<Layers />
							<h2>Make room for your next project</h2>
							<p>Use Global without a Workspace, or create your own.</p>
							<button onClick={() => setManager(true)}>Create Workspace</button>
						</div>
					) : panel === "Applications" ? (
						<>
							{query ? (
								<section className="app-group">
									<h2>
										Search results <span>{results.length}</span>
									</h2>
									{results.length ? (
										results.map((a) => tile(a.id))
									) : (
										<div className="empty">
											No matching applications. Try another name or Arabic alias.
										</div>
									)}
								</section>
							) : (
								<>
									{option === "C" && (
										<div className="workspace-banner" style={{ borderLeftColor: ws?.color }}>
											<Layers size={24} />
											<div>
												<h1>{ws?.name || "Global"}</h1>
												<p>
													{ws
														? "Your tools, with global favorites always available."
														: "Workspaces are optional. Your usual tools stay here."}
												</p>
											</div>
											<button onClick={() => setManager(true)} aria-label="Customize Workspace">
												<Settings2 size={17} />
											</button>
										</div>
									)}
									<div className="home-columns">
										<div>
											{group("Global favorites", globalPins)}
											{group(
												ws ? `${ws.name} pins` : "Launcher pins",
												local.filter((id) => !globalPins.includes(id))
											)}
											{!allPins.length && (
												<p className="empty">
													No pins yet. Search for an app and open its actions.
												</p>
											)}
										</div>
										<div>
											{group(
												"Suggested for you",
												recommendations.map((a) => a.id),
												recommendations.map((a) => a.reason)
											)}
											{group(
												"Recently launched in Bloom",
												recent.map((a) => a.id),
												recent.map((a) => `${a.age} hours ago · synthetic`)
											)}
										</div>
									</div>
									{option === "C" && (
										<section className="resources">
											<h2>Resources</h2>
											{resources.map((r, i) => (
												<button
													key={i}
													onClick={() => announce("Resource preview only. Nothing opened.")}
												>
													<Folder size={14} />
													{r}
												</button>
											))}
											<button onClick={() => setManager(true)}>
												<Plus size={14} />
												Customize sections
											</button>
										</section>
									)}
									<div className="home-actions">
										<button onClick={() => setManager(true)}>
											<Plus size={15} />
											Workspace
										</button>
										<button
											disabled={!ws}
											onClick={() => {
												setChosen(ws && !ws.inherit["Startup group"] ? ws.startup : []);
												setLaunch(true);
											}}
										>
											<Play size={15} />
											Launch Workspace
										</button>
									</div>
								</>
							)}
						</>
					) : panel === "Clipboard" ? (
						<>
							<div className="privacy-note">
								Session-only samples. Monitoring stays off. Collections below preview a future
								feature; nothing is saved.
							</div>
							<div className="filters">
								{["All", "Pinned", "Frequently Used", "Recent", "Workspace collections"].map(
									(f) => (
										<button key={f} aria-pressed={filter === f} onClick={() => setFilter(f)}>
											{f}
										</button>
									)
								)}
								<select
									aria-label="Clipboard type"
									value={category}
									onChange={(e) => setCategory(e.target.value)}
								>
									{[
										"All types",
										"Text",
										"Links",
										"Colors",
										"Code",
										"Emails",
										"Images",
										"Files"
									].map((t) => (
										<option key={t}>{t}</option>
									))}
								</select>
							</div>
							{visibleClips.length ? (
								visibleClips.map((c) => (
									<div className="clip-row" key={c.id}>
										<button
											onClick={() =>
												announce("Sample reuse simulated. System clipboard untouched.")
											}
										>
											<span>
												{c.type === "Colors" ? (
													<i className="swatch" style={{ background: c.text }} />
												) : c.type === "Links" ? (
													<Globe size={18} />
												) : (
													<ClipboardList size={18} />
												)}
											</span>
											<span>
												<b dir="auto">{c.text}</b>
												<small>
													{c.type === "Links" ? "example.com" : c.type} · {c.uses} sample uses
												</small>
											</span>
										</button>
										<button
											aria-label={`Pin sample ${c.id}`}
											aria-pressed={clipPins.includes(c.id)}
											onClick={() =>
												setClipPins((p) =>
													p.includes(c.id) ? p.filter((i) => i !== c.id) : [...p, c.id]
												)
											}
										>
											<Pin size={15} />
										</button>
									</div>
								))
							) : (
								<p className="empty">No samples in this collection.</p>
							)}
							<p className="muted">
								All and Recent retain session items across Workspace switches. Collection views show
								only items assigned to the selected Workspace.
							</p>
						</>
					) : (
						<section className="workspace-list">
							<h1>Your Workspaces</h1>
							<p>Optional spaces. Every section starts by inheriting Global.</p>
							{workspaces.map((w) => (
								<button
									key={w.id}
									onClick={() => {
										switchWorkspace(w.id);
										setManager(true);
									}}
								>
									<Layers size={20} />
									<span>
										{w.name}
										<small>{w.pins.length} local pins</small>
									</span>
									<Settings2 size={16} />
								</button>
							))}
							<button
								onClick={() => {
									const w = makeWorkspace("ws-" + Date.now(), "New Workspace");
									setWorkspaces((p) => [...p, w]);
									setActive(w.id);
									setManager(true);
								}}
							>
								<Plus size={18} />
								Create Workspace
							</button>
						</section>
					)}
				</div>
				<footer>
					<span>
						<kbd>↑ ↓</kbd> Select <kbd>Enter</kbd> Open <kbd>Ctrl+2</kbd> Clipboard
					</span>
					<span>{dockPins.length} independent Dock pins</span>
				</footer>
			</div>
			<aside className="lab-controls">
				<label>
					Review state{" "}
					<select
						aria-label="Review state"
						value={fault}
						onChange={(e) => setFault(e.target.value)}
					>
						{["ready", "empty", "loading", "error"].map((s) => (
							<option key={s}>{s}</option>
						))}
					</select>
				</label>
				<label>
					<input type="checkbox" checked={suggest} onChange={(e) => setSuggest(e.target.checked)} />
					Suggestions
				</label>
				<button
					onClick={() => {
						setHistory(false);
						announce("Synthetic usage history cleared; pins preserved.");
					}}
				>
					Clear usage history
				</button>
				<button
					onClick={() => {
						setHistory(true);
						setExcluded([]);
						announce("Synthetic history restored.");
					}}
				>
					Reset samples
				</button>
			</aside>
			<p className="feedback" role="status" aria-live="polite">
				{message || "No native actions. Changes last only until this page reloads."}
			</p>
			{menu && (
				<div className="menu-backdrop" onClick={() => setMenu(null)}>
					<div
						className="context-menu"
						role="menu"
						aria-label="Application actions"
						onClick={(e) => e.stopPropagation()}
						onKeyDown={(e) => {
							if (["ArrowDown", "ArrowUp"].includes(e.key)) {
								e.preventDefault();
								const buttons = [...e.currentTarget.querySelectorAll("button")],
									i = buttons.indexOf(document.activeElement as HTMLButtonElement);
								buttons[
									(i + (e.key === "ArrowDown" ? 1 : -1) + buttons.length) % buttons.length
								]?.focus();
							}
						}}
					>
						<strong>{apps.find((a) => a.id === menu)?.name}</strong>
						<button role="menuitem" onClick={() => pin(menu, "global")}>
							{globalPins.includes(menu) ? "Unpin globally" : "Pin to Launcher globally"}
						</button>
						<button role="menuitem" disabled={!ws} onClick={() => pin(menu, "workspace")}>
							{ws?.pins.includes(menu) ? "Unpin from Workspace" : "Pin to Workspace"}
						</button>
						<button role="menuitem" onClick={() => pin(menu, "dock")}>
							{dockPins.includes(menu) ? "Unpin from Dock" : "Pin to Dock"}
						</button>
						<button role="menuitem" onClick={() => move(menu, -1)}>
							<ArrowUp size={14} />
							Move earlier
						</button>
						<button role="menuitem" onClick={() => move(menu, 1)}>
							<ArrowDown size={14} />
							Move later
						</button>
						<button
							role="menuitem"
							onClick={() => {
								setExcluded((p) => dedup(p, [menu]));
								setMenu(null);
							}}
						>
							Exclude from suggestions and recent
						</button>
						<label>
							<input type="checkbox" checked={sync} onChange={(e) => setSync(e.target.checked)} />
							Also add future Launcher pins to Dock
						</label>
						<small>Explicit opt-in · existing Dock order preserved.</small>
						<button role="menuitem" onClick={() => setMenu(null)}>
							Close menu
						</button>
					</div>
				</div>
			)}
			{manager && (
				<div className="modal-backdrop">
					<dialog open aria-modal="true" aria-label="Workspace editor" onKeyDown={trapFocus}>
						<header>
							<h2>Customize Workspace</h2>
							<button
								aria-label="Close editor"
								onClick={() => {
									setManager(false);
									search.current?.focus();
								}}
							>
								<X size={18} />
							</button>
						</header>
						<div className="dialog-scroll">
							{ws ? (
								<>
									<label>
										Name
										<input
											aria-label="Workspace name"
											maxLength={48}
											value={ws.name}
											onChange={(e) => update({ name: e.target.value })}
											onBlur={() => {
												if (!ws.name.trim()) update({ name: "Untitled Workspace" });
											}}
										/>
									</label>
									<label>
										Accent
										<input
											type="color"
											aria-label="Workspace accent"
											value={ws.color}
											onChange={(e) => update({ color: e.target.value })}
										/>
									</label>
									<p>
										Global items remain available. Inherit preserves your local configuration for
										later.
									</p>
									{sections.map((s) => (
										<label className="inherit-row" key={s}>
											<span>{s}</span>
											<select
												aria-label={`${s} inheritance`}
												value={ws.inherit[s] ? "inherit" : "custom"}
												onChange={(e) =>
													update({ inherit: { ...ws.inherit, [s]: e.target.value === "inherit" } })
												}
											>
												<option value="inherit">Inherit Global</option>
												<option value="custom">Customize</option>
											</select>
										</label>
									))}
									<p className="muted">
										Concept scope: Launcher pins, resources and startup selection are interactive.
										Dock, focus, notifications and persistent collections show configuration intent
										only.
									</p>
									<label>
										Add sample folder, file or web link
										<input
											aria-label="Sample resource"
											value={resource}
											onChange={(e) => setResource(e.target.value)}
											placeholder="Folder · Sample project"
										/>
									</label>
									<button
										disabled={!resource.trim()}
										onClick={() => {
											if (/^(Folder|File|Link) · /i.test(resource) && !/[<>]/.test(resource)) {
												update({ resources: [...ws.resources, resource.slice(0, 160)] });
												setResource("");
											} else
												announce(
													"Use Folder · name, File · name, or Link · https://example.com. Samples are never executed."
												);
										}}
									>
										Add resource
									</button>
									{ws.resources.map((r, i) => (
										<p key={i}>
											{r}{" "}
											<button
												aria-label={`Remove resource ${i + 1}`}
												onClick={() =>
													update({ resources: ws.resources.filter((_, j) => i !== j) })
												}
											>
												Remove
											</button>
										</p>
									))}
									<div className="dialog-actions">
										<button
											onClick={() => {
												const copy = {
													...structuredClone(ws),
													id: "ws-" + Date.now(),
													name: ws.name + " copy"
												};
												setWorkspaces((p) => [...p, copy]);
												setActive(copy.id);
											}}
										>
											Duplicate
										</button>
										<button
											onClick={() => {
												setWorkspaces((p) => {
													const a = [...p],
														i = a.findIndex((w) => w.id === active);
													if (i > 0) [a[i - 1], a[i]] = [a[i], a[i - 1]];
													return a;
												});
											}}
										>
											Move earlier
										</button>
										<button
											onClick={() => {
												setWorkspaces((p) => {
													const a = [...p],
														i = a.findIndex((w) => w.id === active);
													if (i < a.length - 1) [a[i + 1], a[i]] = [a[i], a[i + 1]];
													return a;
												});
											}}
										>
											Move later
										</button>
										<button onClick={() => update({ inherit: makeWorkspace("x", "x").inherit })}>
											Restore Global inheritance
										</button>
										<button
											className="danger"
											onClick={() => {
												setWorkspaces((p) => p.filter((w) => w.id !== active));
												setActive("");
												setManager(false);
												announce(
													"Workspace deleted. Global pins and running applications preserved."
												);
											}}
										>
											Delete Workspace
										</button>
									</div>
								</>
							) : (
								<p>Choose a Workspace or create one. Global needs no configuration.</p>
							)}
							<button
								onClick={() => {
									const w = makeWorkspace("ws-" + Date.now(), "New Workspace");
									setWorkspaces((p) => [...p, w]);
									setActive(w.id);
								}}
							>
								Create Workspace
							</button>
						</div>
					</dialog>
				</div>
			)}
			{launch && (
				<div className="modal-backdrop">
					<dialog open aria-modal="true" aria-label="Launch Workspace" onKeyDown={trapFocus}>
						<header>
							<h2>Launch {ws?.name}</h2>
							<button aria-label="Close launch preview" onClick={() => setLaunch(false)}>
								<X size={18} />
							</button>
						</header>
						<p>Choose apps and sample resources. This review simulates actions only.</p>
						{apps.map((a) => (
							<label className="inherit-row" key={a.id}>
								<span>
									{a.name}
									{running.includes(a.id) ? " · already running (sample)" : ""}
								</span>
								<input
									type="checkbox"
									checked={chosen.includes(a.id)}
									onChange={() =>
										setChosen((p) =>
											p.includes(a.id) ? p.filter((id) => id !== a.id) : [...p, a.id]
										)
									}
								/>
							</label>
						))}
						{resources.map((r) => (
							<label className="inherit-row" key={r}>
								<span>{r}</span>
								<input
									type="checkbox"
									checked={chosen.includes(r)}
									onChange={() =>
										setChosen((p) => (p.includes(r) ? p.filter((id) => id !== r) : [...p, r]))
									}
								/>
							</label>
						))}
						<button
							onClick={() => {
								update({ startup: chosen });
								setRunning((p) =>
									dedup(
										p,
										chosen.filter((id) => apps.some((a) => a.id === id))
									)
								);
								announce(
									`Simulated ${chosen.filter((id) => !running.includes(id)).length} actions; skipped ${chosen.filter((id) => running.includes(id)).length} reliably detected running samples. Nothing opened.`
								);
								setLaunch(false);
							}}
						>
							Simulate selected actions
						</button>
					</dialog>
				</div>
			)}
		</main>
	);
}
function trapFocus(e: React.KeyboardEvent) {
	if (e.key !== "Tab") return;
	const nodes = [
			...e.currentTarget.querySelectorAll<HTMLElement>(
				'button:not(:disabled),input:not(:disabled),select:not(:disabled),[tabindex="0"]'
			)
		],
		first = nodes[0],
		last = nodes[nodes.length - 1];
	if (e.shiftKey && document.activeElement === first) {
		e.preventDefault();
		last?.focus();
	} else if (!e.shiftKey && document.activeElement === last) {
		e.preventDefault();
		first?.focus();
	}
}
createRoot(document.getElementById("root")!).render(<Lab />);
