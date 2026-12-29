/** Every setting: where it is, what it is called, and the words that find it. */
export const PAGES = [
	{ id: "general", label: "General" },
	{ id: "look", label: "Look" },
	{ id: "notch", label: "Notch" },
	{ id: "dock", label: "Dock" },
	{ id: "levels", label: "Volume & brightness" },
	{ id: "search", label: "Search & Clipboard" }
] as const;
export type Page = (typeof PAGES)[number]["id"];

const ROWS = [
	["autostart", "general", 0, "Start with Windows", "", "تشغيل مع ويندوز بداية startup login"],
	[
		"where",
		"general",
		0,
		"Where Bloom appears",
		"",
		"شاشة شاشات ملء الشاشة displays fullscreen monitor"
	],
	["keys", "general", 0, "Shortcuts", "", "اختصار اختصارات كيبورد launcher clipboard hotkey"],
	[
		"units",
		"general",
		0,
		"Time & units",
		"",
		"ساعة وقت 24 حرارة أسبوع celsius fahrenheit monday clock"
	],
	[
		"backup",
		"general",
		0,
		"Backup",
		"Save your settings or bring them back",
		"نسخة احتياطية export import"
	],
	[
		"edge",
		"general",
		1,
		"Edge delay",
		"How long to rest on an edge before Bloom shows",
		"حافة تأخير انتظار hover peek"
	],
	["power", "general", 1, "Restart or quit", "", "قفل إعادة تشغيل close exit"],
	["reset", "general", 1, "Reset", "Put every setting back to its default", "رجوع الأصل defaults"],
	["theme", "look", 0, "Theme", "", "شكل غامق فاتح لون ثيم dark light"],
	["color", "look", 0, "Color", "", "لون hex قطارة eyedropper brand"],
	["opacity", "look", 0, "Opacity", "", "شفافية transparency"],
	["round", "look", 0, "Roundness", "", "استدارة زوايا radius corners"],
	["size", "look", 0, "Size", "", "حجم مقاس scale font"],
	["shine", "look", 1, "Edge shine", "A thin line of light on the edge", "لمعة حافة"],
	["corners", "look", 1, "Round screen corners", "", "زوايا الشاشة"],
	["notch-show", "notch", 0, "When it shows", "", "ظهور notch إخفاء peek smart fixed"],
	[
		"bar",
		"notch",
		0,
		"What’s in the bar",
		"",
		"أيقونات بطارية طقس لغة كيبورد بلوتوث نسبة battery weather bluetooth percentage keyboard language"
	],
	["panels", "notch", 0, "Panels", "", "لوحات تقويم calendar controls devices"],
	["click", "notch", 0, "Click opens", "", "ضغطة فتح لوحة"],
	["music", "notch", 0, "Music", "", "موسيقى أغنية spotify player"],
	[
		"city",
		"notch",
		1,
		"Weather city",
		"Starts from your Windows time zone",
		"مدينة طقس القاهرة weather"
	],
	["battery", "notch", 1, "Low battery alert", "", "بطارية تنبيه شحن battery"],
	["timer-sound", "notch", 1, "Timer sound", "", "تايمر منبه صوت"],
	[
		"shelf",
		"notch",
		1,
		"Keep Shelf items",
		"Files stay on the Shelf after Bloom closes",
		"رف ملفات shelf"
	],
	["sizes", "notch", 1, "Custom sizes", "", "حجم عرض مقاسات width"],
	[
		"dock",
		"dock",
		0,
		"Use Bloom Dock",
		"Replaces the Windows taskbar. Turn it off to bring the taskbar back.",
		"دوك شريط المهام taskbar"
	],
	["dock-show", "dock", 0, "When it shows", "", "ظهور dock إخفاء دوك peek smart fixed"],
	["previews", "dock", 0, "Window previews", "", "صور النوافذ preview thumbnails"],
	[
		"cards",
		"dock",
		0,
		"Dock cards",
		"How previews and the right-click menu open",
		"كروت attached detached متصلة منفصلة"
	],
	[
		"folders",
		"dock",
		0,
		"Folders & drives",
		"",
		"فولدر فولدرات أقراص سلة recycle downloads extras"
	],
	["full-width", "dock", 1, "Full width when maximized", "", "عرض كامل adaptive"],
	["start-icon", "dock", 1, "Start icon", "", "ستارت start"],
	["task-view", "dock", 1, "Task View", "", "task view نوافذ"],
	["volume", "levels", 0, "Volume bar", "", "صوت شريط volume sound"],
	["brightness", "levels", 0, "Brightness bar", "", "إضاءة سطوع brightness"],
	["sides", "levels", 0, "Sides", "", "يمين شمال صوت إضاءة جهة volume right left"],
	[
		"suggest",
		"search",
		0,
		"Suggest from my usage",
		"Apps you open most. Stays on this PC.",
		"اقتراحات استخدام suggestions"
	],
	[
		"clipboard",
		"search",
		0,
		"Clipboard history",
		"May include passwords. Items are never saved to disk, and turning it off clears them.",
		"سجل نسخ حافظة"
	],
	["images", "search", 0, "Save images too", "Kept in memory for this session", "صور نسخ images"],
	[
		"hide-capture",
		"search",
		1,
		"Hide Clipboard in screen sharing",
		"Clients won’t see it. Also hidden in screenshots.",
		"مشاركة شاشة عميل zoom teams شير"
	],
	[
		"paste",
		"search",
		1,
		"Paste directly in more apps",
		"Presses Ctrl+V for you. Where that isn’t safe, the item is only copied.",
		"لصق مباشر"
	],
	[
		"excluded",
		"search",
		1,
		"Excluded apps",
		"Never recorded or suggested",
		"استثناء برامج خصوصية privacy"
	],
	["clear-usage", "search", 1, "Clear usage history", "", "مسح سجل استخدام"]
] as const;

export type RowId = (typeof ROWS)[number][0];
export interface SettingEntry {
	id: RowId;
	page: Page;
	/** Behind More. */
	more: boolean;
	label: string;
	note: string;
	words: string;
}
export const SETTINGS: readonly SettingEntry[] = ROWS.map(
	([id, page, more, label, note, words]) => ({ id, page, more: more === 1, label, note, words })
);
export const settingById = (id: string) => SETTINGS.find((row) => row.id === id);
export const pageLabel = (id: Page) => PAGES.find((page) => page.id === id)!.label;

const ARABIC = "ضصثقفغعهخحجدشسيبلاتنمكطئءؤرىةوزظ";
const ENGLISH = "qwertyuiop[]asdfghjkl;'zxcvnm,./";
/** The same keys on the other keyboard layout. */
const otherLayout = (text: string) =>
	[...text.toLowerCase().replace(/لا/g, "\n")]
		.map((char) => {
			if (char === "\n") return "b";
			const arabic = ARABIC.indexOf(char);
			const english = ENGLISH.indexOf(char);
			if (arabic >= 0) return ENGLISH[arabic];
			if (english >= 0) return ARABIC[english];
			return char === "`" ? "ذ" : char === "b" ? "لا" : char;
		})
		.join("");
const plain = (text: string) =>
	text
		.toLowerCase()
		.replace(/[أإآ]/g, "ا")
		.replace(/ة/g, "ه")
		.replace(/ى/g, "ي")
		.replace(/’/g, "'");

function search(query: string, limit: number): SettingEntry[] {
	const words = plain(query)
		.split(/\s+/)
		.filter(Boolean)
		.map((word) => word.replace(/^ال(?=..)/, ""));
	if (words.length === 0) return [];
	return SETTINGS.map((row) => {
		const label = plain(row.label);
		const own = plain(row.words);
		const all = `${label} ${plain(row.note)} ${plain(pageLabel(row.page))} ${own}`;
		const score = words.every((word) => all.includes(word))
			? words.reduce(
					(sum, word) =>
						sum +
						(label.startsWith(word)
							? 4
							: label.includes(word)
								? 3
								: own.startsWith(word)
									? 2.5
									: own.includes(word)
										? 2
										: 1),
					0
				)
			: 0;
		return { row, score };
	})
		.filter((found) => found.score > 0)
		.sort((a, b) => b.score - a.score)
		.slice(0, limit)
		.map((found) => found.row);
}

/** Arabic, English, or either typed with the keyboard on the wrong language. */
export function findSettings(query: string, limit = 8): SettingEntry[] {
	const found = search(query, limit);
	return found.length ? found : search(otherLayout(query), limit);
}
