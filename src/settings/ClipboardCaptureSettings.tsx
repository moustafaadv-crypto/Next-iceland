import { useEffect, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { BloomSwitch, BloomNotice } from "../design-system/controls";
import { trackSettingsSave } from "./pendingSaves";

const KEY = "bloom-clipboard-hide-in-capture";

/** Windows itself leaves the window out of shared screens and screenshots. */
export function ClipboardCaptureSettings() {
	const [hidden, setHidden] = useState<boolean | null>(null);
	const [error, setError] = useState(false);
	useEffect(() => {
		let alive = true;
		void invoke<Record<string, unknown>>("load_settings")
			.then((settings) => alive && setHidden(settings?.[KEY] !== "false"))
			.catch(() => alive && setError(true));
		return () => {
			alive = false;
		};
	}, []);
	return (
		<section aria-label="Screen sharing">
			<div className="setting-item">
				<span className="setting-info">
					<span className="setting-label">Hide Clipboard in screen sharing</span>
					<span className="setting-desc" id="clipboard-capture-description">
						You still see it; people you share your screen with do not. Also hidden in screenshots.
					</span>
				</span>
				<BloomSwitch
					aria-label="Hide Clipboard in screen sharing"
					aria-describedby="clipboard-capture-description"
					checked={hidden === true}
					disabled={hidden === null}
					onChange={async (e) => {
						const next = e.target.checked;
						setHidden(next);
						setError(false);
						try {
							await trackSettingsSave(invoke("save_setting", { key: KEY, value: String(next) }));
						} catch {
							setHidden(!next);
							setError(true);
						}
					}}
				/>
			</div>
			{error && (
				<BloomNotice role="alert" tone="danger">
					Could not read or save this setting.
				</BloomNotice>
			)}
		</section>
	);
}
