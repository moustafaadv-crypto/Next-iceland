import { useEffect, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { BloomSwitch, BloomButton, BloomNotice } from "../design-system/controls";
import { trackSettingsSave } from "./pendingSaves";
export function ClipboardPasteSettings() {
	const [enabled, setEnabled] = useState<boolean | null>(null),
		[busy, setBusy] = useState(false),
		[error, setError] = useState("");
	const refresh = () =>
		invoke<boolean>("clipboard_paste_status")
			.then((v) => {
				setEnabled(v);
				setError("");
			})
			.catch(() => {
				setEnabled(null);
				setError("Could not read paste mode. Safe Paste remains the default.");
			});
	useEffect(() => {
		let alive = true;
		void invoke<boolean>("clipboard_paste_status")
			.then((v) => {
				if (alive) setEnabled(v);
			})
			.catch(() => {
				if (alive) setError("Could not read paste mode.");
			});
		return () => {
			alive = false;
		};
	}, []);
	return (
		<section aria-label="Paste compatibility">
			<h3>Paste compatibility</h3>
			<div className="setting-item">
				<span className="setting-info">
					<span className="setting-label">Extended Paste</span>
					<span className="setting-desc" id="extended-paste-description">
						Off by default: Safe Paste uses validated native text controls. Enable to request
						standard Ctrl+V in other applications after explicit action and focus checks.
						Synthesized keyboard input has a residual focus race: the foreground can change after
						the final check. Insertion is not confirmed. Uncertain destinations use Copy Only;
						delivery is never retried automatically.
					</span>
				</span>
				<BloomSwitch
					aria-label="Extended Paste"
					aria-describedby="extended-paste-description"
					checked={enabled === true}
					disabled={busy || enabled === null}
					onChange={async (e) => {
						setBusy(true);
						setError("");
						try {
							setEnabled(
								await trackSettingsSave(
									invoke<boolean>("clipboard_paste_configure", { enabled: e.target.checked })
								)
							);
						} catch {
							setError("Could not save paste mode. Refresh to verify.");
							setEnabled(null);
						} finally {
							setBusy(false);
						}
					}}
				/>
			</div>
			{error && (
				<BloomNotice role="alert" tone="danger">
					{error}
					<BloomButton disabled={busy} onClick={() => void refresh()}>
						Refresh paste mode
					</BloomButton>
				</BloomNotice>
			)}
		</section>
	);
}
