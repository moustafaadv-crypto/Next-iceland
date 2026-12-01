// Only aliases for an app actually present in the catalog are searched.
const ALIASES: readonly [RegExp, string][] = [
	[/photoshop/i, "فوتوشوب فوتو ps"],
	[/illustrator/i, "اليستريتور إليستريتور ai"],
	[/after effects/i, "افتر افكتس أفتر ae"],
	[/premiere/i, "بريمير بريمير برو pr"],
	[/blender/i, "بلندر"],
	[/chrome/i, "كروم جوجل"],
	[/firefox/i, "فايرفوكس"],
	[/\bedge\b/i, "ايدج إيدج"],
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
	return value
		.normalize("NFKD")
		.toLowerCase()
		.replace(/[\u0300-\u036f\u064b-\u065f\u0670\u0640]/g, "")
		.replace(/[أإآ]/g, "ا")
		.replace(/ى/g, "ي")
		.replace(/ة/g, "ه")
		.replace(/[^\p{L}\p{N}]+/gu, " ")
		.trim();
}

export interface SearchApp {
	name: string;
	id?: string;
	path?: string;
}
export interface LauncherEntry<T extends SearchApp = SearchApp> {
	app: T;
	identity: string;
	normalizedName: string;
	terms: string;
	initials: string;
	rank: number;
}
const collator = new Intl.Collator("en", { sensitivity: "base", numeric: true });
export const launcherIdentity = (app: SearchApp): string =>
	(app.id ?? app.path ?? "").toLowerCase();

export function indexLauncherApps<T extends SearchApp>(apps: readonly T[]): LauncherEntry<T>[] {
	const seen = new Set<string>();
	const index: LauncherEntry<T>[] = [];
	for (const app of apps) {
		const identity = launcherIdentity(app);
		if (!identity.trim() || !app.name.trim() || seen.has(identity)) continue;
		seen.add(identity);
		const normalizedName = normalizeLauncherText(app.name);
		const aliases = ALIASES.filter(([pattern]) => pattern.test(app.name))
			.map(([, words]) => words)
			.join(" ");
		index.push({
			app,
			identity,
			normalizedName,
			terms: normalizeLauncherText(`${app.name} ${aliases}`),
			initials: normalizedName
				.split(" ")
				.map((word) => word[0])
				.join(""),
			rank: 0
		});
	}
	// Tie-break using actual identity, never a mutable enumeration index/name alone.
	index.sort(
		(a, b) =>
			collator.compare(a.app.name, b.app.name) ||
			(a.identity < b.identity ? -1 : a.identity > b.identity ? 1 : 0)
	);
	index.forEach((entry, rank) => {
		entry.rank = rank;
	});
	return index;
}

export function searchLauncherApps<T extends SearchApp>(
	index: readonly LauncherEntry<T>[],
	query: string,
	limit = 7
): T[] {
	const count = Number.isFinite(limit) ? Math.max(0, Math.min(Math.floor(limit), 20)) : 0;
	if (!count) return [];
	const normalized = normalizeLauncherText(query.slice(0, 160));
	const words = normalized.split(" ").filter(Boolean);
	const best: { entry: LauncherEntry<T>; score: number }[] = [];
	for (const entry of index) {
		let score = 0;
		if (!normalized) score = 1;
		else if (entry.normalizedName === normalized) score = 120;
		else if (entry.normalizedName.startsWith(normalized)) score = 100;
		else if (entry.normalizedName.includes(normalized)) score = 90;
		else if (entry.terms.includes(normalized)) score = 80;
		else if (words.every((word) => entry.terms.includes(word))) score = 70;
		else if (normalized.length >= 2 && entry.initials.startsWith(normalized)) score = 60;
		if (!score) continue;
		const place = best.findIndex(
			(item) => score > item.score || (score === item.score && entry.rank < item.entry.rank)
		);
		if (place < 0) {
			if (best.length < count) best.push({ entry, score });
		} else {
			best.splice(place, 0, { entry, score });
			if (best.length > count) best.pop();
		}
	}
	return best.map((item) => item.entry.app);
}
