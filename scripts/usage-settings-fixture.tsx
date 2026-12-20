import { mockIPC } from "@tauri-apps/api/mocks";
import { createRoot } from "react-dom/client";
import { UsageSettings } from "../src/settings/UsageSettings";
import { UsageFixture } from "./usage-fixture-data";
import { applyTheme } from "../src/theme";
import "../src/Settings.css";
import "../src/SettingsV2.css";
const q = new URLSearchParams(location.search);
void applyTheme(q.get("theme") || "dark", "#007aff", 0.8, 0.5, 0.15);
const names = [
	"Figma",
	"Visual Studio Code",
	"Blender",
	"Microsoft Edge",
	"Notepad",
	"Terminal",
	"Calculator",
	"Photoshop",
	"File Explorer",
	"Premiere Pro",
	"ChatGPT",
	"Google Chrome",
	"Affinity Designer"
];
const usage = new UsageFixture(
	names.map((name, n) => ({ id: "app-" + (n + 1).toString(16).padStart(16, "0"), name })),
	q.get("mode") !== "first-use"
);
const calls: { cmd: string; args: unknown }[] = [];
Object.defineProperty(window, "__usageSettingsFixture", { value: { usage, calls } });
mockIPC(
	async (cmd, args: unknown) => {
		calls.push({ cmd, args: structuredClone(args) });
		return usage.command(cmd, args as Record<string, any>);
	},
	{ shouldMockEvents: true }
);
createRoot(document.getElementById("root")!).render(
	<main
		className="settings-container bloom-design-system"
		dir="ltr"
		style={{
			width: "100%",
			height: "100%",
			boxSizing: "border-box",
			overflowY: "auto",
			padding: 24,
			display: "block",
			background: "var(--ui-surface)"
		}}
	>
		<h1 style={{ fontSize: 24, margin: "0 0 16px" }}>Launcher Settings</h1>
		<UsageSettings />
	</main>
);
