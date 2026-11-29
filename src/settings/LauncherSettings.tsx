import { useEffect, useRef, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import "../components/Launcher.css";

interface ShortcutStatus { shortcut: string; registered: boolean; error: string | null; open: boolean }
export function LauncherSettings() {
	const [status, setStatus] = useState<ShortcutStatus | null>(null);
	const [modifiers, setModifiers] = useState(["Ctrl", "Shift"]);
	const [key, setKey] = useState("Space");
	const [busy, setBusy] = useState(false);
	const [error, setError] = useState("");
	const alive = useRef(false);
	useEffect(() => {
		alive.current = true;
		void invoke<ShortcutStatus>("launcher_status").then(value => {
			if (!alive.current) return;
			setStatus(value);
			if (value.shortcut !== "Disabled") {
				const parts = value.shortcut.split("+");
				setKey(parts.pop() || "Space"); setModifiers(parts);
			}
		}).catch(() => { if (alive.current) setError("تعذر قراءة حالة الاختصار."); });
		const unlisten = listen<ShortcutStatus>("launcher-shortcut-status", event => {
			if (alive.current) setStatus(event.payload);
		});
		return () => { alive.current = false; void unlisten.then(stop => stop()); };
	}, []);
	const save = async (shortcut: string) => {
		setBusy(true); setError("");
		try {
			const value = await invoke<ShortcutStatus>("launcher_set_shortcut", { shortcut });
			if (alive.current) setStatus(value);
		} catch (reason) {
			if (alive.current) setError(String(reason));
		} finally { if (alive.current) setBusy(false); }
	};
	return <section className="launcher-shortcut-settings" aria-label="اختصار البحث">
		<h2>البحث السريع في البرامج</h2><p>يفتح البحث من أي برنامج. اختر الاختصار واضغط حفظ؛ يظل القديم يعمل لو الجديد متعارض.</p>
		<div className="launcher-shortcut-options">
			{["Ctrl", "Alt", "Shift"].map(modifier => <label key={modifier}><input type="checkbox" checked={modifiers.includes(modifier)} disabled={busy}
				onChange={() => setModifiers(current => current.includes(modifier) ? current.filter(value => value !== modifier) : [...current, modifier])} />{modifier}</label>)}
			<select aria-label="مفتاح الاختصار" value={key} disabled={busy} onChange={event => setKey(event.target.value)}>
				{["Space", ..."ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789", ...Array.from({ length: 11 }, (_, i) => `F${i + 1}`)].map(value => <option key={value}>{value}</option>)}
			</select>
		</div>
		<div className="launcher-shortcut-actions"><button disabled={busy || !modifiers.length || !status} onClick={() => void save([...modifiers, key].join("+"))}>{busy ? "جارٍ الحفظ…" : "حفظ الاختصار"}</button>
			<button disabled={busy || !status} onClick={() => void save("Disabled")}>تعطيل الاختصار</button>
			<button disabled={busy} onClick={() => void invoke("launcher_open").catch(() => setError("تعذر فتح البحث."))}>فتح البحث الآن</button></div>
		<div className="launcher-shortcut-status" role="status">{status && (status.registered ? <>شغّال: <bdi>{status.shortcut}</bdi></> : status.shortcut === "Disabled" ? "الاختصار معطّل." : "الاختصار غير مسجل.")}</div>
		{(error || status?.error) && <p className="launcher-shortcut-error" role="alert">{error || status?.error}</p>}
	</section>;
}
