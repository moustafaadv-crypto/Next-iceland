import { ClipboardPasteSettings } from "./ClipboardPasteSettings";
import { ClipboardCaptureSettings } from "./ClipboardCaptureSettings";
import { trackSettingsSave } from "./pendingSaves";
import { ClipboardShortcutSettings } from "./ClipboardShortcutSettings";
import { useEffect, useRef, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import type { Status } from "../clipboard-shell/model";
import { BloomSwitch, BloomButton, BloomNotice } from "../design-system/controls";

export function ClipboardSettings() {
	const [status, setStatus] = useState<Status | null>(null);
	const [busy, setBusy] = useState(false);
	const [error, setError] = useState("");
	const alive = useRef(false);
	const apply = (value: Status) => {
		if (alive.current)
			setStatus((previous) =>
				!previous || value.revision >= previous.revision ? value : previous
			);
	};
	const retry = async () => {
		try {
			const value = await invoke<Status>("clipboard_status");
			apply(value);
			if (alive.current) setError("");
		} catch {
			if (alive.current) setError("Could not read clipboard status.");
		}
	};
	useEffect(() => {
		alive.current = true;
		const stop = listen<Status>("clipboard-status", (event) => apply(event.payload));
		void stop.catch(() => {
			if (alive.current) setError("Could not follow clipboard status. Close and reopen Settings.");
		});
		void invoke<Status>("clipboard_status")
			.then(apply)
			.catch(() => {
				if (alive.current) setError("Could not read clipboard status.");
			});
		return () => {
			alive.current = false;
			void stop.then((unlisten) => unlisten()).catch(() => {});
		};
	}, []);
	const configure = async (enabled: boolean, remember = status?.rememberMonitoring ?? false) => {
		setBusy(true);
		setError("");
		try {
			apply(await invoke<Status>("clipboard_configure", { enabled, remember }));
		} catch {
			if (alive.current) setError("Could not change clipboard monitoring. Try again.");
		} finally {
			if (alive.current) setBusy(false);
		}
	};
	return (
		<section
			className="setting-group clipboard-settings"
			aria-label="Clipboard privacy"
			dir="ltr"
			aria-busy={busy || !status}
		>
			<h2 className="clipboard-section-heading">Monitoring</h2>
			<p>
				Clipboard history is temporary and lasts only for this session. It is never saved to disk or
				sent over the network.
			</p>
			<div id="clipboard-warning">
				<BloomNotice tone="warning">
					Passwords and sensitive text may be recorded while monitoring is on. Sensitive content is
					not detected automatically. Turning monitoring off clears history and Undo; it does not
					clear the current Windows clipboard.
				</BloomNotice>
			</div>
			<div className="setting-item">
				<span className="setting-info">
					<span className="setting-label">Monitor copied text</span>
				</span>
				<BloomSwitch
					aria-label="Monitor copied text"
					aria-describedby="clipboard-warning"
					checked={status?.enabled ?? false}
					disabled={busy || !status}
					onChange={(event) => void configure(event.target.checked)}
				/>
			</div>
			<p role="status" aria-live="polite" aria-atomic="true">
				{busy
					? "Updating monitoring…"
					: status
						? status.enabled
							? "Monitoring on"
							: "Monitoring off"
						: "Reading status…"}
			</p>
			<h2 className="clipboard-section-heading">Remember monitoring state</h2>
			<div className="setting-item">
				<span className="setting-info">
					<span className="setting-label">Remember monitoring after restart</span>
				</span>
				<BloomSwitch
					aria-label="Remember monitoring after restart"
					aria-describedby="clipboard-warning clipboard-remember"
					checked={status?.rememberMonitoring ?? false}
					disabled={busy || !status}
					onChange={(event) => void configure(status?.enabled ?? false, event.target.checked)}
				/>
			</div>
			<p id="clipboard-remember">
				Optional, with your consent: only the preference is saved, never history or pinned items.
				When enabled, Bloom Next restores your current monitoring state after restart. Stopping
				monitoring clears session history and remembers monitoring as off.
			</p>
			<div className="setting-item">
				<span className="setting-info">
					<span className="setting-label">Capture copied images</span>
					<span className="setting-desc">
						Optional for this session. Lossless images stay in memory: up to 32 MiB decoded each,
						including 3840 × 2160 screenshots; 34 MiB stored per image and 96 MiB stored history.
						Monitoring must also be enabled.
					</span>
				</span>
				<BloomSwitch
					aria-label="Capture copied images"
					checked={status?.imageCapture ?? false}
					disabled={busy || !status}
					onChange={async (e) => {
						setBusy(true);
						try {
							apply(
								await trackSettingsSave(
									invoke<Status>("clipboard_images_configure", { enabled: e.target.checked })
								)
							);
						} catch {
							setError("Could not change image capture.");
						} finally {
							if (alive.current) setBusy(false);
						}
					}}
				/>
			</div>
			<h2 className="clipboard-section-heading">Clipboard history</h2>
			<p role="status" aria-live="polite" aria-atomic="true">
				{status
					? `${status.count} ${status.count === 1 ? "item" : "items"} in this session. Pinned items are temporary too.`
					: "Reading status…"}
			</p>
			<BloomButton
				type="button"
				disabled={busy}
				onClick={() =>
					void invoke("clipboard_open").catch(() =>
						setError("Could not open the Clipboard window.")
					)
				}
			>
				Open Clipboard
			</BloomButton>
			{(error || status?.error) && (
				<BloomNotice tone="danger" role="alert">
					{error || status?.error}{" "}
					<BloomButton disabled={busy} onClick={() => void retry()}>
						Refresh status
					</BloomButton>
				</BloomNotice>
			)}
			<ClipboardCaptureSettings />
			<ClipboardPasteSettings />
			<ClipboardShortcutSettings />
		</section>
	);
}
