import { useEffect, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { ClipboardList, Copy, Pin, Trash2, Undo2, X, Search, Eye } from "lucide-react";
import { ClipboardController, move, results, selection } from "./model";
import type { Action, Snapshot, Status } from "./model";
import "./shell.css";

function ClipboardApp() {
	const generation = useRef(Number(new URLSearchParams(location.search).get("generation"))).current;
	const [snapshot, setSnapshot] = useState<Snapshot | null>(null);
	const [error, setError] = useState("");
	const [query, setQuery] = useState("");
	const [pinned, setPinned] = useState(false);
	const [selectedId, setSelectedId] = useState<number | null>(null);
	const [preview, setPreview] = useState(false);
	const [confirmRevision, setConfirmRevision] = useState<number | null>(null);
	const [busy, setBusy] = useState(false);
	const controller = useRef<ClipboardController | null>(null);
	const alive = useRef(false);
	const input = useRef<HTMLInputElement>(null);
	const cancelClear = useRef<HTMLButtonElement>(null);
	const rows = results(snapshot?.items ?? [], query, pinned);
	const selected = selection(rows, selectedId);
	const item = rows.find((row) => row.id === selected);
	const close = () =>
		invoke("clipboard_close", { generation }).catch(() =>
			setError("تعذّر إغلاق النافذة. استخدم زر إغلاق Windows.")
		);
	useEffect(() => {
		alive.current = true;
		const value = new ClipboardController(
			{
				snapshot: () => invoke("clipboard_snapshot", { generation }),
				action: (action) => invoke("clipboard_action", { generation, action }),
				listen: (changed) => listen<Status>("clipboard-changed", (event) => changed(event.payload))
			},
			(next, message) => {
				if (alive.current) {
					setSnapshot(next);
					setError(message);
					if (next && !next.status.enabled) {
						setQuery("");
						setPreview(false);
						setSelectedId(null);
					}
				}
			}
		);
		controller.current = value;
		void value.start().then(async () => {
			if (!alive.current) return;
			try {
				await invoke("clipboard_ready", { generation });
				if (alive.current) input.current?.focus();
			} catch {
				if (alive.current) setError("تعذّر تجهيز نافذة الحافظة.");
			}
		});
		return () => {
			alive.current = false;
			value.dispose();
			controller.current = null;
		};
	}, [generation]);
	useEffect(() => {
		if (confirmRevision !== null) cancelClear.current?.focus();
	}, [confirmRevision]);
	useEffect(() => {
		if (selected === null) setPreview(false);
		document.getElementById(`clip-${selected}`)?.scrollIntoView({ block: "nearest" });
	}, [selected]);
	const act = async (action: Action) => {
		if (busy) return;
		setBusy(true);
		const ok = await controller.current?.action(action);
		if (!alive.current) return;
		setBusy(false);
		if (ok && action.kind === "copy") await close();
		if (ok && action.kind === "clear") {
			setConfirmRevision(null);
			setQuery("");
			setPreview(false);
			input.current?.focus();
		}
	};
	const cancel = () => {
		setConfirmRevision(null);
		input.current?.focus();
	};
	return (
		<main
			className="clipboard-shell"
			aria-label="Bloom Next Clipboard"
			onKeyDown={(event) => {
				if (event.nativeEvent.isComposing || event.repeat) return;
				if (event.key === "Escape") {
					event.preventDefault();
					if (confirmRevision !== null) cancel();
					else if (preview) {
						setPreview(false);
						input.current?.focus();
					} else void close();
					return;
				}
				if (confirmRevision !== null || busy) return;
				const target = event.target as HTMLElement;
				if (target.closest("button") && target.getAttribute("role") !== "option") return;
				if (["ArrowDown", "ArrowUp", "Home", "End"].includes(event.key)) {
					// Home/End retain normal caret editing while the search input has focus.
					if (target.tagName === "INPUT" && ["Home", "End"].includes(event.key)) return;
					event.preventDefault();
					setSelectedId(
						event.key === "Home"
							? (rows[0]?.id ?? null)
							: event.key === "End"
								? (rows[rows.length - 1]?.id ?? null)
								: move(rows, selected, event.key === "ArrowDown" ? 1 : -1)
					);
				} else if (event.key === "Enter" && item) {
					event.preventDefault();
					if (event.shiftKey) setPreview(true);
					else void act({ kind: "copy", id: item.id });
				}
			}}
		>
			<div className="clipboard-main" inert={confirmRevision !== null}>
				<header>
					<ClipboardList size={22} />
					<div>
						<h1>
							الحافظة <span>Clipboard</span>
						</h1>
						<small>نصوص مؤقتة · هذه الجلسة فقط</small>
					</div>
					<button aria-label="إغلاق الحافظة" onClick={() => void close()}>
						<X size={18} />
					</button>
				</header>
				<p className="privacy">
					قد يحتوي السجل كلمات مرور ونصوصًا حساسة. لا يوجد كشف تلقائي لها. لا حفظ على القرص أو إرسال
					للشبكة.
				</p>
				<div className="search">
					<Search size={18} />
					<input
						ref={input}
						aria-label="البحث في الحافظة"
						role="combobox"
						aria-expanded={rows.length > 0}
						aria-controls="clipboard-results"
						aria-activedescendant={selected ? `clip-${selected}` : undefined}
						value={query}
						autoComplete="off"
						spellCheck={false}
						onChange={(event) => setQuery(event.target.value)}
						placeholder="ابحث في النصوص…"
					/>
					{query && (
						<button
							aria-label="مسح البحث"
							onClick={() => {
								setQuery("");
								input.current?.focus();
							}}
						>
							<X size={16} />
						</button>
					)}
				</div>
				<nav aria-label="أدوات السجل">
					<button aria-pressed={pinned} onClick={() => setPinned((value) => !value)}>
						<Pin size={14} /> المثبّتة
					</button>
					<button
						disabled={busy || !snapshot?.status.canUndo}
						onClick={() => void act({ kind: "undo" })}
					>
						<Undo2 size={14} /> تراجع عن آخر حذف
					</button>
					<button
						disabled={busy || (!snapshot?.status.enabled && !snapshot?.items.length)}
						onClick={() => setConfirmRevision(snapshot?.status.revision ?? null)}
					>
						<Trash2 size={14} /> مسح الجلسة
					</button>
				</nav>
				<div role="status" className="session-status">
					{snapshot
						? `${snapshot.status.enabled ? "المراقبة مفعّلة" : "المراقبة متوقفة — فعّلها من Settings → General"} · ${rows.length} نتيجة / ${snapshot.status.count}`
						: error
							? "السجل غير متاح"
							: "جارٍ تحميل السجل…"}
				</div>
				{(error || snapshot?.status.error) && (
					<div className="error" role="alert">
						{error || snapshot?.status.error}
						<button onClick={() => void controller.current?.retry()}>إعادة المحاولة</button>
					</div>
				)}
				<div
					id="clipboard-results"
					className="results"
					role="listbox"
					aria-label="النصوص المنسوخة"
					aria-busy={busy}
				>
					{rows.map((row) => (
						<div
							role="presentation"
							className={`clip-row ${selected === row.id ? "selected" : ""}`}
							key={row.id}
						>
							<button
								type="button"
								className="clip-text"
								role="option"
								id={`clip-${row.id}`}
								aria-selected={selected === row.id}
								onFocus={() => setSelectedId(row.id)}
								onClick={() => setSelectedId(row.id)}
								onDoubleClick={() => void act({ kind: "copy", id: row.id })}
							>
								{row.pinned && <Pin size={12} aria-label="مثبّت" />}
								<bdi>{row.text.slice(0, 240)}</bdi>
							</button>
							<div className="row-actions">
								<button
									aria-label="نسخ النص"
									title="نسخ وإغلاق"
									disabled={busy}
									onClick={() => void act({ kind: "copy", id: row.id })}
								>
									<Copy size={15} />
								</button>
								<button
									aria-label={row.pinned ? "إلغاء تثبيت النص" : "تثبيت النص"}
									aria-pressed={row.pinned}
									disabled={busy}
									onClick={() => void act({ kind: "pin", id: row.id })}
								>
									<Pin size={15} />
								</button>
								<button
									aria-label="معاينة النص"
									onClick={() => {
										setSelectedId(row.id);
										setPreview(true);
									}}
								>
									<Eye size={15} />
								</button>
								<button
									aria-label="حذف النص"
									disabled={busy}
									onClick={() => void act({ kind: "delete", id: row.id })}
								>
									<Trash2 size={15} />
								</button>
							</div>
						</div>
					))}
				</div>
				{snapshot && !rows.length && (
					<p className="empty">
						{snapshot.items.length
							? "لا توجد نصوص مطابقة للبحث أو المرشح."
							: snapshot.status.enabled
								? "السجل فارغ. انسخ نصًا جديدًا لعرضه هنا."
								: "المراقبة متوقفة. افتح الإعدادات لتفعيلها لهذه الجلسة."}
					</p>
				)}
				{preview && item && (
					<section className="preview" aria-label="معاينة النص">
						<header>
							<strong>معاينة</strong>
							<button
								aria-label="إغلاق المعاينة"
								onClick={() => {
									setPreview(false);
									input.current?.focus();
								}}
							>
								<X size={14} />
							</button>
						</header>
						<pre tabIndex={0} dir="auto">
							{item.text}
						</pre>
					</section>
				)}
				<footer>↑ ↓ اختيار · Enter نسخ وإغلاق · Shift+Enter معاينة · Escape رجوع</footer>
			</div>
			{confirmRevision !== null && (
				<section
					className="confirm"
					role="alertdialog"
					aria-modal="true"
					aria-labelledby="clear-title"
					aria-describedby="clear-description"
					onKeyDown={(event) => {
						if (event.key === "Tab") {
							event.preventDefault();
							const buttons = Array.from(event.currentTarget.querySelectorAll("button"));
							const current = buttons.indexOf(document.activeElement as HTMLButtonElement);
							buttons[
								(current + (event.shiftKey ? buttons.length - 1 : 1)) % buttons.length
							]?.focus();
						}
					}}
				>
					<h2 id="clear-title">مسح الجلسة وإيقاف المراقبة؟</h2>
					<p id="clear-description">
						يشمل ذلك النصوص المثبّتة والتراجع. لا يمكن التراجع عن مسح الجلسة. لن تتغير حافظة Windows
						الحالية.
					</p>
					<div>
						<button ref={cancelClear} disabled={busy} onClick={cancel}>
							إلغاء
						</button>
						<button
							disabled={busy}
							onClick={() => {
								void act({ kind: "clear", confirmed: true, revision: confirmRevision }).then(() =>
									setConfirmRevision(null)
								);
							}}
						>
							مسح وإيقاف
						</button>
					</div>
				</section>
			)}
		</main>
	);
}
createRoot(document.getElementById("root")!).render(<ClipboardApp />);
