import type { AppInfo } from "./dockApps";

// Only aliases for an app actually present in the catalog are searched.
const ALIASES: readonly [RegExp, string][] = [
	[/photoshop/i, "فوتوشوب فوتو ps"],
	[/illustrator/i, "اليستريتور إليستريتور ai"],
	[/after effects/i, "افتر افكتس أفتر ae"],
	[/premiere/i, "بريمير بريمير برو pr"],
	[/blender/i, "بلندر"],
	[/chrome/i, "كروم جوجل"],
	[/firefox/i, "فايرفوكس"],
	[/edge/i, "ايدج إيدج"],
	[/visual studio code/i, "vsc vscode كود في اس كود"],
	[/cursor/i, "كورسر كيرسور"],
	[/figma/i, "فيجما فيغما"],
	[/whatsapp/i, "واتساب واتس"],
	[/chatgpt/i, "شات جي بي تي"],
	[/notepad/i, "المفكرة نوتباد"],
	[/calculator/i, "الحاسبة الة حاسبة"],
	[/file explorer/i, "الملفات مستكشف الملفات"],
	[/terminal/i, "طرفية ترمينال تيرمنال"]
];

export function normalizeLauncherText(value: string): string {
	return value.normalize("NFKD").toLowerCase()
		.replace(/[\u0300-\u036f\u064b-\u065f\u0670]/g, "")
		.replace(/[أإآ]/g, "ا").replace(/ى/g, "ي").replace(/ة/g, "ه")
		.replace(/[^\p{L}\p{N}]+/gu, " ").trim();
}

export interface LauncherEntry { app: AppInfo; normalizedName: string; terms: string; initials: string }

export function indexLauncherApps(apps: readonly AppInfo[]): LauncherEntry[] {
	const seen = new Set<string>();
	return apps.filter(app => {
		if (!app.path.trim() || !app.name.trim()) return false;
		// A shell id is case insensitive; distinct PWAs keep distinct paths.
		const key = app.path.toLowerCase();
		if (seen.has(key)) return false;
		seen.add(key);
		return true;
	}).map(app => {
		const normalizedName = normalizeLauncherText(app.name);
		const aliases = ALIASES.filter(([pattern]) => pattern.test(app.name)).map(([, words]) => words).join(" ");
		return {
			app, normalizedName,
			terms: normalizeLauncherText(`${app.name} ${aliases}`),
			initials: normalizedName.split(" ").map(word => word[0]).join("")
		};
	});
}

export function searchLauncherApps(index: readonly LauncherEntry[], query: string, limit = 7): AppInfo[] {
	const normalized = normalizeLauncherText(query.slice(0, 160));
	const words = normalized.split(" ").filter(Boolean);
	return index.map((entry, order) => {
		let score = 0;
		if (!normalized) score = 1;
		else if (entry.normalizedName === normalized) score = 120;
		else if (entry.normalizedName.startsWith(normalized)) score = 100;
		else if (entry.normalizedName.includes(normalized)) score = 90;
		else if (entry.terms.includes(normalized)) score = 80;
		else if (words.every(word => entry.terms.includes(word))) score = 70;
		else if (normalized.length >= 2 && entry.initials.startsWith(normalized)) score = 60;
		return { ...entry, score, order };
	}).filter(entry => entry.score > 0)
		.sort((a, b) => b.score - a.score || a.app.name.localeCompare(b.app.name) || a.order - b.order)
		.slice(0, Math.max(0, Math.min(limit, 20))).map(entry => entry.app);
}
