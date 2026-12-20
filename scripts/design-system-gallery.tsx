// Internal fixture only: actual production primitives, no native commands or saved preferences.
import { useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import { mockIPC } from "@tauri-apps/api/mocks";
import { Search, Settings, MoreHorizontal, AppWindow, Pin, X } from "lucide-react";
import { applyTheme } from "../src/theme";
import {
	BloomSwitch,
	BloomButton,
	BloomNotice,
	BloomSearchField,
	BloomIconButton,
	BloomNavigationItem,
	BloomAppTile,
	BloomClipboardCard,
	BloomPreviewPanel,
	BloomShortcutBadge,
	BloomToast
} from "../src/design-system/controls";
import { BloomContextMenu } from "../src/design-system/ContextMenu";
import { SettingRow } from "../src/settings/SettingRow";
import "../src/Settings.css";
import "../src/SettingsV2.css";
mockIPC((cmd) => {
	if (cmd === "frost_material") return false;
	throw Error("Native command disabled in gallery: " + cmd);
});
function Gallery() {
	const [light, setLight] = useState(new URLSearchParams(location.search).get("theme") === "light"),
		[enabled, setEnabled] = useState(false),
		[value, setValue] = useState(""),
		[tab, setTab] = useState("Apps"),
		[menu, setMenu] = useState<HTMLElement | null>(null),
		[toast, setToast] = useState(false),
		[selected, setSelected] = useState(true);
	function appearance(next: boolean) {
		setLight(next);
	}
	useEffect(() => {
		void applyTheme(light ? "light" : "dark", "#007aff", 0.83, 0.5, 0.15);
	}, [light]);
	return (
		<main className="bloom-design-system review-gallery">
			<header>
				<h1>Bloom · Shared production components</h1>
				<BloomButton onClick={() => appearance(!light)}>
					Switch to {light ? "Dark" : "Light"}
				</BloomButton>
			</header>
			<p>
				Internal synthetic fixture · Solid fallback · No native acceptance or saved preferences.
			</p>
			<section>
				<h2>Semantic colors and materials</h2>
				<div className="samples">
					{["surface", "group", "text", "helper", "accent", "success", "warning", "danger"].map(
						(name) => (
							<div key={name}>
								<i style={{ background: `var(--ui-${name})` }} />
								{name}
							</div>
						)
					)}
				</div>
				<p>
					Frost is the style; Light/Dark is appearance; native capability and accessibility select
					the material. This browser fixture shows solid fallback.
				</p>
			</section>
			<section>
				<h2>Typography and density</h2>
				<h1>Display · Segoe UI</h1>
				<p>Readable body text and Arabic content: مرحباً — مساحة شخصية</p>
				<small>
					Caption · Shortcuts <BloomShortcutBadge>Ctrl+2</BloomShortcutBadge>
				</small>
			</section>
			<section>
				<h2>Actions and interaction states</h2>
				<div className="review-row">
					<BloomButton variant="primary" onClick={() => setToast(true)}>
						Primary action
					</BloomButton>
					<BloomButton>Secondary</BloomButton>
					<BloomButton variant="danger" onClick={() => setToast(true)}>
						Destructive
					</BloomButton>
					<BloomButton disabled>Disabled</BloomButton>
					<BloomIconButton
						aria-label="Show actions"
						aria-haspopup="menu"
						aria-expanded={!!menu}
						onClick={(e) => setMenu(e.currentTarget)}
					>
						<MoreHorizontal />
					</BloomIconButton>
				</div>
				<p>Tab for keyboard focus; hover and press controls. Disabled controls remain disabled.</p>
			</section>
			<section>
				<h2>Search and segmented navigation</h2>
				<BloomSearchField
					icon={<Search />}
					aria-label="Gallery search"
					value={value}
					onChange={(e) => setValue(e.target.value)}
					placeholder="Search apps…"
					dir="auto"
				/>
				<nav className="review-row">
					{["Apps", "Clipboard"].map((name) => (
						<BloomNavigationItem
							key={name}
							aria-current={tab === name ? "page" : undefined}
							onClick={() => setTab(name)}
						>
							{name}
						</BloomNavigationItem>
					))}
				</nav>
				<output>{value ? `Search: ${value}` : tab}</output>
			</section>
			<section>
				<h2>Cards, app tiles and preview</h2>
				<div className="review-grid">
					<BloomAppTile aria-label="Synthetic app tile" onClick={() => setToast(true)}>
						<AppWindow />
						<span>Sample app</span>
					</BloomAppTile>
					<BloomClipboardCard className={selected ? "selected" : ""}>
						<button
							className="review-content"
							aria-pressed={selected}
							onClick={() => setSelected(!selected)}
						>
							Synthetic Clipboard text · select card
						</button>
						<Pin aria-label="Pinned" />
					</BloomClipboardCard>
					<BloomPreviewPanel aria-label="Gallery preview">
						<strong>Selected item</strong>
						<p>Dedicated readable content pane.</p>
						<BloomButton onClick={() => setToast(true)}>Copy fixture item</BloomButton>
					</BloomPreviewPanel>
				</div>
			</section>
			<section>
				<h2>Settings rows and native inputs</h2>
				<div className="setting-group">
					<SettingRow icon={Settings} label="Example toggle" desc="Fixture state only">
						<BloomSwitch
							aria-label="Example toggle"
							checked={enabled}
							onChange={(e) => setEnabled(e.target.checked)}
						/>
					</SettingRow>
					<SettingRow icon={Settings} label="Density sample">
						<select className="settings-select" defaultValue="Compact">
							<option>Compact</option>
							<option>Comfortable</option>
						</select>
					</SettingRow>
					<SettingRow icon={Settings} label="Level sample">
						<input aria-label="Level sample" type="range" min="0" max="100" defaultValue="50" />
					</SettingRow>
					<SettingRow icon={Settings} label="Native checkbox">
						<input type="checkbox" />
					</SettingRow>
				</div>
			</section>
			<section>
				<h2>Feedback and overlays</h2>
				<BloomNotice role="status" tone="info">
					Status and loading feedback use readable semantic roles.
				</BloomNotice>
				<BloomNotice role="alert" tone="danger">
					Example error. No action was performed.
				</BloomNotice>
				<BloomNotice tone="warning">Sensitive history may contain passwords.</BloomNotice>
			</section>
			{menu && (
				<BloomContextMenu
					anchor={menu}
					title="Fixture actions"
					actions={[
						{ label: "Show notification", run: () => setToast(true) },
						{ label: "Unavailable action", disabled: true, run: () => {} },
						{ label: "Destructive action", destructive: true, run: () => setToast(true) }
					]}
					close={(restore = true) => {
						if (restore) menu.focus();
						setMenu(null);
					}}
				/>
			)}
			{toast && (
				<BloomToast className="review-toast">
					Fixture action completed
					<BloomIconButton aria-label="Dismiss notification" onClick={() => setToast(false)}>
						<X />
					</BloomIconButton>
				</BloomToast>
			)}
		</main>
	);
}
createRoot(document.getElementById("root")!).render(<Gallery />);
