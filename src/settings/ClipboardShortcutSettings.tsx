import { useEffect, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { BloomButton, BloomNotice, BloomSwitch } from "../design-system/controls";
import { trackSettingsSave } from "./pendingSaves";
interface Status {
	enabled: boolean;
	shortcut: string;
	active: boolean;
	error: string | null;
}
export function ClipboardShortcutSettings() {
	const [status, setStatus] = useState<Status | null>(null),
		[enabled, setEnabled] = useState(false),
		[shortcut, setShortcut] = useState("Ctrl+Shift+V"),
		[busy, setBusy] = useState(false),
		[error, setError] = useState("");
	useEffect(() => {
		let alive = true;
		void invoke<Status>("clipboard_hotkey_status")
			.then((s) => {
				if (alive) {
					setStatus(s);
					setEnabled(s.enabled);
					setShortcut(s.shortcut);
				}
			})
			.catch(() => {
				if (alive) setError("Could not read Clipboard shortcut status.");
			});
		return () => {
			alive = false;
		};
	}, []);
	return (
		<section className="hotkey-editor" aria-label="Clipboard keyboard shortcut">
			<h3>Clipboard keyboard shortcut</h3>
			<p>
				Off by default. Enable explicitly and Apply to register a global shortcut. The combination
				is reserved while enabled, including in other applications. Windows registration conflicts
				are reported without changing the Launcher shortcut.
			</p>
			<BloomSwitch
				aria-label="Enable Clipboard shortcut"
				checked={enabled}
				disabled={busy || !status}
				onChange={(e) => setEnabled(e.target.checked)}
			/>
			<div className="hotkey-editor-controls">
				<input
					aria-label="Clipboard shortcut"
					value={shortcut}
					maxLength={64}
					disabled={busy || !status}
					onChange={(e) => setShortcut(e.target.value)}
				/>
				<BloomButton
					disabled={busy || !status}
					onClick={async () => {
						setBusy(true);
						setError("");
						try {
							const next = await trackSettingsSave(
								invoke<Status>("clipboard_hotkey_configure", { config: { enabled, shortcut } })
							);
							setStatus(next);
							setEnabled(next.enabled);
							setShortcut(next.shortcut);
						} catch (e) {
							setError(String(e));
							setStatus(null);
						} finally {
							setBusy(false);
						}
					}}
				>
					Apply shortcut
				</BloomButton>
			</div>
			<BloomButton
				disabled={busy}
				onClick={async () => {
					setBusy(true);
					try {
						const next = await invoke<Status>("clipboard_hotkey_status");
						setStatus(next);
						setEnabled(next.enabled);
						setShortcut(next.shortcut);
						setError("");
					} catch {
						setError("Could not refresh Clipboard shortcut status.");
						setStatus(null);
					} finally {
						setBusy(false);
					}
				}}
			>
				Refresh shortcut status
			</BloomButton>
			<p role="status">
				{!status
					? "Registration status unavailable. Refresh to confirm."
					: status.active
						? "Registered: " + status.shortcut
						: "Clipboard shortcut is not registered."}
			</p>
			{(error || status?.error) && (
				<BloomNotice tone="danger" role="alert">
					{error || status?.error}
				</BloomNotice>
			)}
		</section>
	);
}
