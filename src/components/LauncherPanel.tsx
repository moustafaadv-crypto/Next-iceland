import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { getCurrentWebviewWindow } from "@tauri-apps/api/webviewWindow";
import { Search, X, RefreshCw, ArrowUpRight, AppWindow } from "lucide-react";
import { indexLauncherApps, searchLauncherApps } from "../launcherSearch";
import type { AppInfo } from "../dockApps";
import "./Launcher.css";

export function LauncherPanel({ onClose }: { onClose: () => void }) {
	const [apps, setApps] = useState<AppInfo[]>([]);
	const [query, setQuery] = useState("");
	const [selected, setSelected] = useState(0);
	const [loading, setLoading] = useState(true);
	const [busy, setBusy] = useState(false);
	const [error, setError] = useState("");
	const input = useRef<HTMLInputElement>(null);
	const alive = useRef(false);
	const request = useRef(0);
	const focused = useRef(false);
	const closing = useRef(false);
	const onCloseRef = useRef(onClose);
	onCloseRef.current = onClose;
	const index = useMemo(() => indexLauncherApps(apps), [apps]);
	const results = useMemo(() => searchLauncherApps(index, query), [index, query]);
	const selectedIndex = Math.min(selected, Math.max(0, results.length - 1));

	const refresh = useCallback(async (rescan = false) => {
		const id = ++request.current;
		setLoading(true);
		setError("");
		try {
			const list = await invoke<AppInfo[]>("launcher_catalog", { refresh: rescan });
			if (alive.current && id === request.current) { setApps(list); setSelected(0); }
		} catch {
			if (alive.current && id === request.current) setError("تعذر تحميل البرامج. جرّب التحديث.");
		} finally {
			if (alive.current && id === request.current) setLoading(false);
		}
	}, []);

	const close = useCallback(async (restoreFocus: boolean) => {
		if (closing.current) return;
		closing.current = true;
		try {
			await invoke("launcher_close", { restoreFocus });
			if (alive.current) onCloseRef.current();
		} catch {
			closing.current = false;
			if (alive.current) setError("تعذر إغلاق البحث. جرّب مرة أخرى.");
		}
	}, []);

	useEffect(() => {
		alive.current = true;
		closing.current = false;
		void refresh();
		const window = getCurrentWebviewWindow();
		const events = [
			listen("installed-apps-updated", () => void refresh()),
			window.onFocusChanged(({ payload }) => {
				if (!alive.current) return;
				if (payload) focused.current = true;
				else if (focused.current) void close(false);
			})
		];
		void invoke("launcher_focus").then(() => {
			if (alive.current && !closing.current) input.current?.focus({ preventScroll: true });
		}).catch(() => {
			if (alive.current) setError("اضغط خانة البحث للكتابة؛ تعذر نقل التركيز تلقائيًا.");
		});
		return () => {
			alive.current = false;
			request.current++;
			events.forEach(event => void event.then(stop => stop()));
		};
	}, [refresh, close]);

	useEffect(() => {
		document.getElementById(`launcher-result-${selectedIndex}`)?.scrollIntoView({ block: "nearest" });
	}, [selectedIndex]);

	const activate = async (app: AppInfo | undefined) => {
		if (!app || busy || closing.current) return;
		setBusy(true);
		setError("");
		try {
			await invoke("launcher_activate", { path: app.path });
			await close(false);
		} catch {
			if (alive.current) setError("تعذر فتح البرنامج. حدّث القائمة وحاول مرة أخرى.");
		} finally {
			if (alive.current) setBusy(false);
		}
	};

	return <section className="launcher-panel" aria-label="البحث في البرامج" dir="rtl"
		onClick={event => event.stopPropagation()} onWheel={event => event.stopPropagation()}
		onKeyDown={event => {
			if (event.key === "Escape") { event.preventDefault(); event.stopPropagation(); void close(true); }
		}}>
		<header className="launcher-heading"><span>Bloom Next <small>البرامج</small></span>
			<button type="button" aria-label="إغلاق البحث" onClick={() => void close(true)}><X size={16} /></button></header>
		<div className="launcher-search"><Search size={19} /><input ref={input} value={query} maxLength={160}
			placeholder="اكتب اسم برنامج…" aria-label="اسم البرنامج" role="combobox" aria-autocomplete="list"
			aria-expanded={results.length > 0} aria-controls="launcher-results"
			aria-activedescendant={results.length ? `launcher-result-${selectedIndex}` : undefined}
			onChange={event => { setQuery(event.target.value); setSelected(0); }}
			onKeyDown={event => {
				if (event.nativeEvent.isComposing) return;
				if (event.key === "ArrowDown" || event.key === "ArrowUp") {
					event.preventDefault();
					if (results.length) setSelected((selectedIndex + (event.key === "ArrowDown" ? 1 : -1) + results.length) % results.length);
				} else if (event.key === "Enter") { event.preventDefault(); void activate(results[selectedIndex]); }
			}} /></div>
		<div className="launcher-summary"><span>{loading ? "تحميل البرامج…" : `${index.length} برنامج متاح`}</span>
			<button type="button" disabled={loading || busy} onClick={() => void refresh(true)} aria-label="تحديث قائمة البرامج"><RefreshCw size={13} />تحديث</button></div>
		{error && <p className="launcher-error" role="alert">{error}</p>}
		<div id="launcher-results" className="launcher-results" role="listbox" aria-label="اقتراحات البرامج" aria-busy={loading || busy}>
			{results.map((app, i) => <div key={app.path} id={`launcher-result-${i}`} role="option"
				aria-selected={i === selectedIndex} className={`launcher-result ${i === selectedIndex ? "selected" : ""}`}
				onMouseMove={() => setSelected(i)} onMouseDown={event => event.preventDefault()}
				onClick={() => void activate(app)}>
				<span className="launcher-app-icon"><AppWindow size={20} /></span>
				<span className="launcher-app-name" dir="auto">{app.name}</span><ArrowUpRight size={15} />
			</div>)}
		</div>
		{!loading && !results.length && !error && <div className="launcher-empty">{query.trim() ? "مفيش برامج مطابقة. جرّب اسمًا أقصر أو بالإنجليزي." : "القائمة لسه فاضية. اضغط تحديث لإعادة فحص البرامج."}</div>}
		<footer className="launcher-footer"><span><kbd>↑ ↓</kbd> تنقّل <kbd>Enter</kbd> فتح <kbd>Esc</kbd> إغلاق</span><span>بحث محلي</span></footer>
	</section>;
}
