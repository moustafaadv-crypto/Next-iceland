import { mockIPC, mockWindows } from "@tauri-apps/api/mocks";
import { applyTheme } from "../src/theme";
const q = new URLSearchParams(location.search),
	tab = q.get("tab") || "general",
	profile = q.get("profile") || "defaults",
	full = profile === "full";
const values: Record<string, string> = {
	"bloom-theme-mode": q.get("theme") || "dark",
	"bloom-theme-color": q.get("color") || "#007aff",
	"bloom-theme-brightness": q.get("brightness") || "0.15",
	"bloom-app-version": "3.10.1-next.2",
	"bloom-first-run": "done",
	"bloom-unknown-future-key": "preserve-me"
};
if (full)
	Object.assign(values, {
		"bloom-theme-mode": "custom",
		"bloom-theme-color": "#171a22",
		"bloom-notch-mode": "peek",
		"bloom-notch-remember-panel": "false",
		"bloom-notch-devices-enabled": "true",
		"bloom-dock-mode": "fixed",
		"bloom-dock-extras-position": "right",
		"bloom-dock-extras-custom-folders":
			'[{"name":"Synthetic projects","path":"C:\\Synthetic\\Projects"}]',
		"bloom-weather-city": "Sample City"
	});
if (full)
	values["bloom-dock-extras-custom-folders"] = JSON.stringify([
		{ name: "Synthetic projects", path: "C:\\Synthetic\\Projects" }
	]);
const memory = new Map(Object.entries(values)),
	session = new Map<string, string>();
if (profile === "limited") {
	memory.set("bloom-calendar-enabled", "false");
	memory.set("bloom-notch-command-center-enabled", "true");
	memory.set("bloom-notch-devices-enabled", "false");
}
const storage = (m: Map<string, string>) => ({
	getItem: (k: string) => m.get(k) ?? null,
	setItem: (k: string, v: string) => m.set(k, String(v)),
	removeItem: (k: string) => m.delete(k),
	clear: () => m.clear(),
	key: (i: number) => [...m.keys()][i] || null,
	get length() {
		return m.size;
	}
});
Object.defineProperty(window, "localStorage", { value: storage(memory) });
Object.defineProperty(window, "sessionStorage", { value: storage(session) });
const commands: string[] = [],
	blocked: string[] = [],
	errors: string[] = [];
const clipboard = {
	enabled: false,
	rememberMonitoring: false,
	revision: 1,
	count: 0,
	canUndo: false,
	undoId: null,
	undoRemainingMs: 0,
	error: null
};
const hotkey = {
	config: { enabled: false, shortcut: "Ctrl+Shift+Space" },
	active_shortcut: null,
	registered: false,
	cleanup_pending: 0,
	activations: 0,
	error: null,
	running: true,
	pending: false,
	revision: 1
};
if (profile === "pending") hotkey.pending = true;
if (profile === "hotkey-registered") {
	hotkey.registered = true;
	hotkey.config.enabled = true;
	(hotkey as { active_shortcut: string | null }).active_shortcut = hotkey.config.shortcut;
}
if (profile === "hotkey-conflict") {
	hotkey.config.enabled = true;
	(hotkey as { error: string | null }).error =
		"This shortcut is unavailable. Choose another combination.";
}
let clipboardFaultActive = true;
mockIPC(
	async (cmd, args: any) => {
		commands.push(cmd);
		if (cmd === "load_settings") {
			if (q.get("fault") === "load") throw Error("Synthetic settings load failure");
			return Object.fromEntries(memory);
		}
		if (cmd === "save_setting") {
			if (args.value === null) memory.delete(args.key);
			else memory.set(args.key, String(args.value));
			return;
		}
		if (cmd === "clipboard_status") {
			if (q.get("fault") === "clipboard" && clipboardFaultActive)
				throw Error("Synthetic Clipboard failure");
			if (profile === "loading") return new Promise(() => {});
			return structuredClone(clipboard);
		}
		if (cmd === "clipboard_configure") {
			if (profile === "clipboard-pending") return new Promise(() => {});
			Object.assign(clipboard, {
				enabled: args.enabled,
				count: args.enabled ? clipboard.count : 0,
				rememberMonitoring: args.remember,
				revision: clipboard.revision + 1
			});
			return structuredClone(clipboard);
		}
		if (cmd === "hotkey_status") {
			if (profile === "hotkey-loading") return new Promise(() => {});
			return structuredClone(hotkey);
		}
		if (cmd === "hotkey_configure") {
			Object.assign(hotkey, {
				config: args.config,
				registered: args.config.enabled,
				active_shortcut: args.config.enabled ? args.config.shortcut : null,
				revision: hotkey.revision + 1
			});
			return structuredClone(hotkey);
		}
		if (cmd === "get_display_count") return 2;
		if (cmd === "get_dock_drives")
			return [
				{
					id: "drive:C",
					kind: "drive",
					name: "System (C:)",
					path: "C:\\",
					icon: null,
					removable: false
				},
				{
					id: "drive:D",
					kind: "drive",
					name: "Sample drive (D:)",
					path: "D:\\",
					icon: null,
					removable: false
				}
			];
		if (cmd === "load_pinned_apps")
			return [
				{
					name: "Sample editor",
					path: "C:\\Synthetic\\Editor.exe",
					icon: "./bloom-colorful.png",
					is_pinned: true,
					is_running: false
				}
			];
		if (cmd === "get_active_windows") return [];
		if (cmd === "get_custom_icons") return {};
		if (cmd === "get_system_accent_color") return "#007aff";
		if (cmd === "plugin:app|version") return "3.10.1-next.2";
		if (cmd === "plugin:autostart|is_enabled") return false;
		if (cmd.startsWith("plugin:window|") || cmd === "resize_settings_window") return;
		blocked.push(cmd); // No real shell, window, file picker, registry, clipboard, network or startup action.
		if (cmd === "plugin:dialog|ask" || cmd === "plugin:dialog|confirm") return false;
		if (cmd === "clipboard_open") return;
		if (cmd === "export_settings_to_file") {
			if (q.get("fault") === "export-pending") return new Promise(() => {});
			if (q.get("fault") === "export") await new Promise((r) => setTimeout(r, 250));
			return null;
		}
		if (cmd === "import_settings_from_file") {
			if (q.get("fault") === "import-pending") return new Promise(() => {});
			return null;
		}
		throw Error("Native operation blocked in design preview");
	},
	{ shouldMockEvents: true }
);
mockWindows("settings");
window.fetch = (async () =>
	new Response(JSON.stringify({ results: [] }), {
		status: 200,
		headers: { "Content-Type": "application/json" }
	})) as typeof fetch;
window.open = () => null;
window.addEventListener("error", (e) => errors.push(e.message));
window.addEventListener("unhandledrejection", (e) => {
	errors.push(String(e.reason));
	e.preventDefault();
});
const tick = () => new Promise((r) => setTimeout(r, 40));
(async () => {
	await import("../src/Settings");
	for (let i = 0; i < 150 && document.documentElement.dataset.settingsReady !== "true"; i++)
		await tick();
	const nav = [...document.querySelectorAll<HTMLButtonElement>(".sidebar-tab")];
	nav.find((b) => b.textContent?.trim().toLowerCase() === tab)?.click();
	await new Promise((r) => setTimeout(r, 500));
	const checks: Array<{ name: string; pass: boolean }> = [];
	const check = (name: string, pass: unknown) => checks.push({ name, pass: !!pass });
	if (q.get("scenario") === "integration") {
		const go = async (name: string) => {
			[...document.querySelectorAll<HTMLButtonElement>(".sidebar-tab")]
				.find((b) => b.textContent?.trim().toLowerCase() === name)
				?.click();
			await tick();
		};
		check(
			"eight ordered navigation destinations",
			nav.map((b) => b.textContent?.trim()).join("|") ===
				"General|Appearance|Notch|Dock|Overlays|Launcher|Clipboard|About"
		);
		const saves = commands.filter((c) => c === "save_setting").length;
		for (const name of [
			"general",
			"appearance",
			"notch",
			"dock",
			"overlays",
			"launcher",
			"clipboard",
			"about"
		]) {
			await go(name);
			check(
				"page " + name,
				document.querySelector(".settings-page-heading h1")?.textContent?.toLowerCase() === name
			);
		}
		check(
			"navigation never saves preferences",
			commands.filter((c) => c === "save_setting").length === saves
		);
		await go("general");
		check(
			"recovery actions native buttons",
			[...document.querySelectorAll(".setting-item.action")].length === 5 &&
				[...document.querySelectorAll(".setting-item.action")].every((e) => e.tagName === "BUTTON")
		);
		await go("notch");
		const widgetDetails = [...document.querySelectorAll<HTMLDetailsElement>("details")].find((d) =>
			d.textContent?.includes("Choose status widgets")
		);
		if (widgetDetails) widgetDetails.open = true;
		const addCpu = document.querySelector<HTMLButtonElement>(
			'button[aria-label="Add CPU to left"]'
		);
		addCpu?.focus();
		check(
			"widget addition has native keyboard target",
			addCpu?.tagName === "BUTTON" && document.activeElement === addCpu
		);
		addCpu?.click();
		await tick();
		check(
			"widget addition uses existing settings key",
			JSON.parse(memory.get("bloom-status-widgets") || "{}").left?.includes("cpu")
		);
		check(
			"widget addition respects zone capacity",
			document.querySelector<HTMLButtonElement>('button[aria-label="Add RAM to left"]')?.disabled
		);
		const cpu = [...document.querySelectorAll(".widget-pill--placed")].find((e) =>
			e.textContent?.includes("CPU")
		);
		cpu?.querySelector<HTMLButtonElement>('button[title="Remove"]')?.click();
		await tick();
		check(
			"widget removal preserves existing items",
			JSON.parse(memory.get("bloom-status-widgets") || "{}").left?.join(",") === "weather"
		);
		const clock = [...document.querySelectorAll(".setting-item")]
			.find((e) => e.querySelector(".setting-label")?.textContent === "24-Hour Time")
			?.querySelector<HTMLInputElement>("input");
		check("clock label linked", clock?.hasAttribute("aria-labelledby"));
		clock?.click();
		await tick();
		check("clock key and string value retained", memory.get("bloom-time-format-24h") === "true");
		const jump = document.querySelector<HTMLSelectElement>(".settings-section-jump select");
		if (jump) {
			jump.value = String(jump.options.length - 2);
			jump.dispatchEvent(new Event("change", { bubbles: true }));
		}
		check(
			"section jump focuses heading",
			document.activeElement?.classList.contains("setting-group-label")
		);
		check(
			"section jump scrolls content",
			(document.querySelector(".settings-content")?.scrollTop ?? 0) > 0
		);
		await go("clipboard");
		check(
			"clipboard consent remains disabled",
			!document.querySelector<HTMLInputElement>('[aria-label="Clipboard privacy"] input')?.checked
		);
		check("unknown key retained", memory.get("bloom-unknown-future-key") === "preserve-me");
		check(
			"no clipboard native operations",
			!commands.some((c) => ["clipboard_configure", "clipboard_open"].includes(c))
		);
	}
	if (q.get("fault") === "autostart") {
		document.querySelector<HTMLInputElement>(".setting-item input[type=checkbox]")?.click();
		await tick();
	}
	if (q.get("scenario") === "clipboard-contract") {
		const switches = [...document.querySelectorAll<HTMLInputElement>('[role="switch"]')];
		check(
			"two native semantic switches",
			switches.length === 2 && switches.every((e) => e.type === "checkbox")
		);
		check(
			"monitoring and remember default off",
			switches.every((e) => !e.checked)
		);
		switches[0]?.click();
		await tick();
		check("enable keeps explicit remember off", clipboard.enabled && !clipboard.rememberMonitoring);
		clipboard.count = 3;
		switches[1]?.click();
		await tick();
		check("remember preserves monitoring", clipboard.enabled && clipboard.rememberMonitoring);
		check(
			"history metadata count is announced",
			[...document.querySelectorAll('[role="status"]')].some((n) =>
				n.textContent?.includes("3 items in this session")
			)
		);
		switches[0]?.click();
		await tick();
		check("disable preserves remember consent", !clipboard.enabled && clipboard.rememberMonitoring);
		const before = commands.filter((c) => c === "clipboard_configure").length;
		[...document.querySelectorAll<HTMLButtonElement>("button")]
			.find((b) => b.textContent === "Open Clipboard")
			?.click();
		await tick();
		check(
			"open uses existing command without configure",
			commands.includes("clipboard_open") &&
				commands.filter((c) => c === "clipboard_configure").length === before
		);
		check("no content IPC", !commands.some((c) => /clipboard_(history|copy|clear|pin)/.test(c)));
		check(
			"history count announcement",
			[...document.querySelectorAll('[aria-label="Clipboard privacy"] [role="status"]')].some((n) =>
				n.textContent?.includes("items in this session")
			)
		);
	}
	if (q.get("scenario") === "clipboard-recovery") {
		check("read error exposes recovery", !!document.querySelector('[role="alert"]'));
		clipboardFaultActive = false;
		[...document.querySelectorAll<HTMLButtonElement>("button")]
			.find((b) => b.textContent === "Refresh status")
			?.click();
		await tick();
		check(
			"retry recovers metadata status",
			!document.querySelector('[role="alert"]') &&
				document.querySelector('[aria-label="Clipboard privacy"]')?.getAttribute("aria-busy") ===
					"false"
		);
	}
	if (profile === "clipboard-pending") {
		document.querySelector<HTMLInputElement>('[role="switch"]')?.click();
		await tick();
		check(
			"pending disables both switches",
			[...document.querySelectorAll<HTMLInputElement>('[role="switch"]')].every((e) => e.disabled)
		);
		check(
			"pending is announced",
			document.querySelector('[aria-label="Clipboard privacy"]')?.getAttribute("aria-busy") ===
				"true" && document.body.textContent?.includes("Updating monitoring…")
		);
	}
	if (q.get("state") === "switch-focus") {
		document.querySelector<HTMLInputElement>('[role="switch"]')?.focus();
		check(
			"switch receives keyboard focus",
			document.activeElement?.getAttribute("role") === "switch"
		);
	}
	if (tab === "clipboard") {
		const section = document.querySelector('[aria-label="Clipboard privacy"]')!;
		check("English Clipboard built-in text", !/[\u0600-\u06ff]/.test(section.textContent || ""));
		check("LTR Clipboard layout", getComputedStyle(section).direction === "ltr");
		check("shared Bloom switches", section.querySelectorAll(".bloom-switch input").length === 2);
	}
	if (["export", "export-pending", "import-pending"].includes(q.get("fault") || "")) {
		const row = [...document.querySelectorAll<HTMLElement>(".setting-item.action")].find((r) =>
			r.textContent?.includes(
				q.get("fault") === "import-pending" ? "Import Settings" : "Export Settings"
			)
		);
		row?.click();
		await tick();
		row?.click();
		await new Promise((r) => setTimeout(r, 400));
	}
	if (q.has("expand"))
		document.querySelectorAll("details").forEach((d) => {
			d.open = true;
		});
	await applyTheme(
		q.get("theme") || "dark",
		q.get("color") || "#007aff",
		0.8,
		0.5,
		Number(q.get("brightness") || "0.15")
	);
	const reviewContainer = document.querySelector<HTMLElement>(".settings-container");
	if (q.get("material") === "translucent" && reviewContainer)
		reviewContainer.dataset.reviewMaterial = "translucent";
	// Fixture-only access to the real resolver for repeated theme-switch/initial-paint probes.
	Object.assign(window, { __reviewApplyTheme: applyTheme });
	await tick();
	// Make a source-backed static snapshot with actual input values, not browser defaults.
	document.querySelectorAll<HTMLInputElement>("input").forEach((i) => {
		if (i.checked) i.setAttribute("checked", "");
		else i.removeAttribute("checked");
		i.setAttribute("value", i.value);
	});
	document
		.querySelectorAll<HTMLSelectElement>("select")
		.forEach((s) =>
			[...s.options].forEach((o) =>
				o.selected ? o.setAttribute("selected", "") : o.removeAttribute("selected")
			)
		);
	if (q.get("state") === "focus")
		document.querySelector<HTMLButtonElement>(".sidebar-tab.active")?.focus();
	if (q.get("state") === "hover")
		document.querySelectorAll(".sidebar-tab")[1]?.classList.add("fixture-hover");
	const content = document.querySelector<HTMLElement>(".settings-content")!;
	const controls = [
		...content.querySelectorAll<HTMLInputElement | HTMLSelectElement | HTMLButtonElement>(
			"input,select,button"
		)
	].map((c) => ({
		tag: c.tagName,
		type: c instanceof HTMLInputElement ? c.type : "",
		aria: c.getAttribute("aria-label"),
		labels:
			"labels" in c ? [...(c.labels || [])].map((l) => l.textContent?.trim()).filter(Boolean) : [],
		title: c.title,
		id: c.id,
		disabled: c.disabled
	}));
	const actions = [...content.querySelectorAll<HTMLElement>(".setting-item.action")].map((a) => ({
		label: a.querySelector(".setting-label")?.textContent,
		tag: a.tagName,
		tabIndex: a.tabIndex
	}));
	const info = {
		metrics: {
			sidebar: document.querySelector(".settings-sidebar")?.getBoundingClientRect().width,
			title: document.querySelector(".settings-page-heading h1")
				? getComputedStyle(document.querySelector(".settings-page-heading h1")!).fontSize
				: null,
			description: document.querySelector(".setting-desc")
				? getComputedStyle(document.querySelector(".setting-desc")!).fontSize
				: null
		},
		tab,
		full,
		fault: q.get("fault"),
		theme: q.get("theme") || "dark",
		nav: nav.map((n) => n.textContent?.trim()),
		memory: Object.fromEntries(memory),
		html: content.outerHTML,
		window: document.querySelector(".settings-container")?.outerHTML,
		commands,
		blocked,
		errors,
		controls,
		actions,
		saveAlert: !!content.querySelector("[role=alert]"),
		settingsReady: document.documentElement.dataset.settingsReady,
		invalidTrackTransition: !CSS.supports("transition", ".3scubic-bezier(0.4,0.0,0.2,1)"),
		geometry: {
			width: innerWidth,
			height: innerHeight,
			scrollWidth: content.scrollWidth,
			clientWidth: content.clientWidth,
			scrollHeight: content.scrollHeight,
			clientHeight: content.clientHeight
		},
		rows: [...content.querySelectorAll(".setting-item")].map((r) => ({
			label: r.querySelector(".setting-label")?.textContent,
			description: r.querySelector(".setting-desc")?.textContent,
			controlCount: r.querySelectorAll("input,select,button,[role=button]").length
		}))
	};
	Object.assign(info, {
		checks,
		profile,
		areas: [...content.querySelectorAll('.feature-preview,[aria-label="Clipboard privacy"]')].map(
			(n) => ({
				type: n.className,
				top: n.getBoundingClientRect().top,
				height: n.getBoundingClientRect().height
			})
		)
	});
	const report = document.createElement("pre");
	report.id = "source-report";
	report.hidden = true;
	report.textContent = JSON.stringify(info);
	document.body.append(report);
	parent.postMessage(info, "*");
})().catch((e) => {
	const info = { error: String(e), errors, commands };
	const p = document.createElement("pre");
	p.id = "source-report";
	p.textContent = JSON.stringify(info);
	document.body.append(p);
	parent.postMessage(info, "*");
});
