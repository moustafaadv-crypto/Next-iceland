import { useRef, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { Clipboard } from "lucide-react";

/** An open/focus destination only; the Notch never receives clipboard history. */
export function NotchClipboardAction() {
	const pending = useRef(false);
	const [opening, setOpening] = useState(false);
	const [failed, setFailed] = useState(false);
	const label = failed ? "Could not open Clipboard. Click to retry." : "Open Clipboard";
	return (
		<button
			type="button"
			className="cc-circular-btn"
			title={label}
			aria-label={label}
			aria-busy={opening}
			disabled={opening}
			onClick={async (event) => {
				event.stopPropagation();
				if (pending.current) return;
				pending.current = true;
				setOpening(true);
				setFailed(false);
				try {
					await invoke("clipboard_open");
				} catch {
					// Do not log native errors or clipboard contents into the Notch.
					setFailed(true);
				} finally {
					pending.current = false;
					setOpening(false);
				}
			}}
		>
			<Clipboard size={14} strokeWidth={2.5} />
		</button>
	);
}
