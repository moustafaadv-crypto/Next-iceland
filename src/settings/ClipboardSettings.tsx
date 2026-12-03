import { useEffect, useRef, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import type { Status } from "../clipboard-shell/model";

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
			if (alive.current) setError("تعذّر قراءة حالة الحافظة.");
		}
	};
	useEffect(() => {
		alive.current = true;
		const stop = listen<Status>("clipboard-status", (event) => apply(event.payload));
		void stop.catch(() => {
			if (alive.current) setError("تعذّر متابعة حالة الحافظة. أغلق الإعدادات وأعد فتحها.");
		});
		void invoke<Status>("clipboard_status")
			.then(apply)
			.catch(() => {
				if (alive.current) setError("تعذّر قراءة حالة الحافظة.");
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
			if (alive.current) setError("تعذّر تغيير حالة الحافظة. أعد المحاولة.");
		} finally {
			if (alive.current) setBusy(false);
		}
	};
	return (
		<section
			className="setting-group"
			aria-label="Clipboard privacy"
			style={{ padding: 16, marginBlock: 16 }}
			dir="rtl"
		>
			<h3 style={{ marginTop: 0 }}>الحافظة — Clipboard</h3>
			<p>سجل نصي مؤقت لهذه الجلسة فقط. لا يُحفظ على القرص ولا يُرسل عبر الشبكة.</p>
			<p id="clipboard-warning">
				قد تُسجّل كلمات المرور والنصوص الحساسة أثناء التفعيل. لا يوجد كشف تلقائي للمحتوى الحساس.
				التعطيل يمحو السجل والتراجع؛ حافظة Windows الحالية لا تُمسح.
			</p>
			<label>
				<input
					type="checkbox"
					aria-describedby="clipboard-warning"
					checked={status?.enabled ?? false}
					disabled={busy || !status}
					onChange={(event) => void configure(event.target.checked)}
				/>{" "}
				مراقبة النص المنسوخ
			</label>
			<label style={{ display: "block", marginTop: 12 }}>
				<input
					type="checkbox"
					aria-describedby="clipboard-warning clipboard-remember"
					checked={status?.rememberMonitoring ?? false}
					disabled={busy || !status}
					onChange={(event) => void configure(status?.enabled ?? false, event.target.checked)}
				/>{" "}
				أتذكر حالة المراقبة بعد إعادة تشغيل Bloom Next
			</label>
			<p id="clipboard-remember">
				اختياري وبموافقتك فقط: يُحفظ التفضيل وحده، ولا يُحفظ التاريخ أو المثبّتات. عند اختيار التذكّر،
				يستأنف التطبيق حالتك الحالية بعد إعادة التشغيل. إيقاف المراقبة يمحو تاريخ الجلسة ويُحفظ
				كتوقف.
			</p>
			<p role="status">
				{status
					? `${status.enabled ? "المراقبة مفعّلة" : "المراقبة متوقفة"} · ${status.count} عنصر`
					: "جارٍ قراءة الحالة…"}
			</p>
			<button
				type="button"
				disabled={busy}
				onClick={() =>
					void invoke("clipboard_open").catch(() => setError("تعذّر فتح نافذة الحافظة."))
				}
			>
				فتح الحافظة
			</button>
			{(error || status?.error) && (
				<p role="alert">
					{error || status?.error} <button onClick={() => void retry()}>تحديث الحالة</button>
				</p>
			)}
		</section>
	);
}
