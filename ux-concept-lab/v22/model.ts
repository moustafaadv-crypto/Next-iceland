export const sections = [
	"Launcher pins",
	"Dock pins",
	"Suggestions",
	"Folders",
	"Files",
	"Web links",
	"Clipboard collections",
	"Focus",
	"Notifications",
	"Startup group"
] as const;
export type Section = (typeof sections)[number];
export interface Workspace {
	id: string;
	name: string;
	color: string;
	pins: string[];
	inherit: Record<Section, boolean>;
	resources: string[];
	startup: string[];
}
export const apps = [
	{ id: "figma", name: "Figma", color: "#9362da", count: 12, age: 2, tag: "Design" },
	{
		id: "code",
		name: "Visual Studio Code",
		color: "#387fbd",
		count: 9,
		age: 1,
		tag: "Development"
	},
	{ id: "blender", name: "Blender", color: "#b76524", count: 6, age: 3, tag: "Design" },
	{ id: "edge", name: "Microsoft Edge", color: "#237d78", count: 8, age: 4, tag: "Business" },
	{ id: "premiere", name: "Premiere Pro", color: "#7355b4", count: 4, age: 8, tag: "Video" },
	{ id: "terminal", name: "Terminal", color: "#596570", count: 7, age: 5, tag: "Development" },
	{ id: "notepad", name: "Notepad", color: "#477a88", count: 2, age: 9, tag: "Personal" },
	{ id: "chatgpt", name: "ChatGPT", color: "#377d68", count: 3, age: 6, tag: "AI" }
];
export const makeWorkspace = (id: string, name: string): Workspace => ({
	id,
	name,
	color: "#007aff",
	pins: [],
	inherit: Object.fromEntries(sections.map((s) => [s, true])) as Record<Section, boolean>,
	resources: [],
	startup: []
});
export const initialWorkspaces = () => [
	{
		...makeWorkspace("design", "Design"),
		pins: ["figma", "blender"],
		inherit: {
			...makeWorkspace("x", "x").inherit,
			"Launcher pins": false,
			Folders: false,
			Files: false,
			"Web links": false,
			"Startup group": false
		},
		resources: [
			"Folder · Project studio",
			"File · Moodboard.fig",
			"Link · https://example.com/design"
		],
		startup: ["figma", "blender"]
	},
	{
		...makeWorkspace("dev", "Development"),
		pins: ["code", "terminal"],
		inherit: {
			...makeWorkspace("x", "x").inherit,
			"Launcher pins": false,
			Folders: false,
			"Startup group": false
		},
		resources: ["Folder · Sample repository"],
		startup: ["code", "terminal"]
	}
];
export const dedup = (global: string[], local: string[]) => [...new Set([...global, ...local])];
export function ranked(workspace: Workspace | undefined, excluded: string[], history = true) {
	return history
		? apps
				.filter((a) => !excluded.includes(a.id))
				.map((a) => ({
					...a,
					score:
						Math.min(a.count, 20) * 2 +
						Math.max(0, 10 - a.age) +
						(workspace?.name === a.tag ? 8 : 0),
					reason:
						workspace?.name === a.tag
							? "Matches this Workspace"
							: "Frequently launched through Bloom"
				}))
				.sort((a, b) => b.score - a.score || a.id.localeCompare(b.id))
		: [];
}
export const clips = [
	{ id: "c1", text: "#007aff", type: "Colors", uses: 8, pinned: true, workspace: "design" },
	{
		id: "c2",
		text: "https://example.com/design",
		type: "Links",
		uses: 3,
		pinned: false,
		workspace: "design"
	},
	{
		id: "c3",
		text: 'const theme = "Bloom";',
		type: "Code",
		uses: 6,
		pinned: true,
		workspace: "dev"
	},
	{
		id: "c4",
		text: "Hello, this is synthetic text.",
		type: "Text",
		uses: 1,
		pinned: false,
		workspace: null
	},
	{ id: "c5", text: "hello@example.com", type: "Emails", uses: 2, pinned: false, workspace: null },
	{
		id: "c6",
		text: "Sample image · 320 × 240",
		type: "Images",
		uses: 0,
		pinned: false,
		workspace: null
	},
	{ id: "c7", text: "Sample brief.pdf", type: "Files", uses: 0, pinned: false, workspace: null }
];
