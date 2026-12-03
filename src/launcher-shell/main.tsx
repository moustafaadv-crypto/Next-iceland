import { useEffect, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { Search, X, Command, RefreshCw, AppWindow, Check, ClipboardList } from "lucide-react";
import { initTheme } from "../theme";
import { canFocusSession, currentGeneration, shouldDismiss } from "./session";
import { CatalogController } from "./catalog";
import type { CatalogState } from "./catalog";
import { LaunchController } from "./launch";
import type { LaunchState } from "./launch";
import "./shell.css";

declare global {
	interface Window {
		readonly __BLOOM_LAUNCHER_GENERATION__?: number;
	}
}
const generation = currentGeneration(window.__BLOOM_LAUNCHER_GENERATION__);

function LauncherShell() {
	const input = useRef<HTMLInputElement>(null);
	const alive = useRef(false);
	const closing = useRef(false);
	const destinationPending = useRef(false);
	const [openingClipboard, setOpeningClipboard] = useState(false);
	const updateStarted = useRef(0);
	const [error, setError] = useState("");
	const [catalog, setCatalog] = useState<CatalogState | null>(null);
	const catalogController = useRef<CatalogController | null>(null);
	const launchController = useRef<LaunchController | null>(null);
	const [launch, setLaunch] = useState<LaunchState | null>(null);
	const launchBlocked = launch
		? ["pending", "accepted", "uncertain", "closing"].includes(launch.phase)
		: false;
	const openClipboard = async () => {
		if (!generation || closing.current || destinationPending.current || launchBlocked) return;
		destinationPending.current = true;
		setOpeningClipboard(true);
		try {
			await invoke("launcher_open_clipboard", { generation });
		} catch {
			if (alive.current) setError("تعذّر فتح الحافظة. أعد المحاولة من Launcher أو Settings.");
		} finally {
			destinationPending.current = false;
			if (alive.current) setOpeningClipboard(false);
		}
	};
	const dismiss = async () => {
		if (!generation || closing.current) return;
		closing.current = true;
		launchController.current?.close();
		try {
			await invoke("launcher_shell_dismiss", { generation });
		} catch {
			if (alive.current) {
				closing.current = false;
				setError("تعذّر الإغلاق. استخدم الاختصار مرة أخرى أو انتقل إلى نافذة أخرى.");
			}
		}
	};
	useEffect(() => {
		alive.current = true;
		const stopTheme = initTheme();
		let stop: (() => void) | undefined;
		let frame = 0;
		const focus = () => {
			if (
				!generation ||
				!canFocusSession(
					generation,
					generation,
					alive.current && !closing.current,
					document.hasFocus()
				)
			)
				return;
			input.current?.focus({ preventScroll: true });
			if (document.activeElement === input.current)
				void invoke("launcher_shell_input_ready", { generation }).catch(() => {});
		};
		window.addEventListener("focus", focus);
		void (async () => {
			try {
				if (!generation) throw new Error("No native session");
				stop = await listen<number>("launcher-shell-focus", (event) => {
					if (
						canFocusSession(
							generation,
							event.payload,
							alive.current && !closing.current,
							document.hasFocus()
						)
					) {
						cancelAnimationFrame(frame);
						frame = requestAnimationFrame(focus);
					}
				});
				if (!alive.current) {
					stop();
					return;
				}
				input.current?.focus({ preventScroll: true });
				await invoke("launcher_shell_ready", { generation });
			} catch {
				if (alive.current) setError("تعذّر تجهيز نافذة البحث. أعد المحاولة بالاختصار.");
			}
		})();
		return () => {
			alive.current = false;
			closing.current = true;
			cancelAnimationFrame(frame);
			stop?.();
			stopTheme();
			window.removeEventListener("focus", focus);
		};
	}, []);

	useEffect(() => {
		if (!generation) return;
		const controller = new CatalogController(
			{
				snapshot: (refresh) => invoke("launcher_catalog_snapshot", { generation, refresh }),
				icons: (ids) => invoke("launcher_catalog_icons", { generation, ids }),
				listen: (event, callback) => listen(event, callback)
			},
			(state) => {
				updateStarted.current = performance.now();
				setCatalog(state);
			}
		);
		catalogController.current = controller;
		void controller.start();
		return () => {
			controller.dispose();
			catalogController.current = null;
		};
	}, []);
	useEffect(() => {
		if (!generation) return;
		const controller = new LaunchController(
			generation,
			() => {
				const state = catalogController.current?.state;
				return state?.results.find((app) => app.id === state.selectedId) ?? null;
			},
			(request) => invoke("launcher_launch_selected", { request }),
			setLaunch
		);
		launchController.current = controller;
		return () => {
			controller.dispose();
			launchController.current = null;
		};
	}, []);
	const rows = catalog?.results.length ?? 0;
	useEffect(() => {
		if (!generation) return;
		void invoke("launcher_shell_rows", { generation, rows }).catch(() => {});
	}, [rows]);
	useEffect(() => {
		if (catalog?.selectedId)
			document
				.getElementById(`catalog-row-${catalog.selectedId}`)
				?.scrollIntoView({ block: "nearest" });
	}, [catalog?.selectedId]);
	useEffect(() => {
		const frame = requestAnimationFrame(() => {
			if (catalog && updateStarted.current)
				performance.measure("bloom-launcher-update-to-frame", { start: updateStarted.current });
			// Measurements remain local to this WebView, contain no query/name,
			// and are bounded rather than growing with every keystroke.
			if (performance.getEntriesByName("bloom-launcher-update-to-frame").length > 100)
				performance.clearMeasures("bloom-launcher-update-to-frame");
		});
		return () => cancelAnimationFrame(frame);
	}, [catalog?.results]);
	return (
		<main
			className="launcher-shell"
			aria-label="Bloom Next Launcher"
			onKeyDown={(event) => {
				if (
					event.ctrlKey &&
					!event.altKey &&
					!event.metaKey &&
					!event.shiftKey &&
					(event.key === "2" || event.code === "Digit2") &&
					!event.nativeEvent.isComposing &&
					event.nativeEvent.keyCode !== 229
				) {
					event.preventDefault();
					if (!event.repeat) void openClipboard();
					return;
				}
				if (shouldDismiss(event.key, event.nativeEvent.isComposing, event.repeat)) {
					event.preventDefault();
					void dismiss();
				}
			}}
		>
			<header>
				<div className="shell-brand">
					<span className="brand-mark">
						<Command size={16} />
					</span>
					<strong dir="ltr">
						Bloom <span>Next</span>
					</strong>
				</div>
				<span className="shell-stage">التطبيقات · M4</span>
				<button
					type="button"
					className="clipboard-destination"
					aria-label="فتح الحافظة"
					aria-keyshortcuts="Control+2"
					disabled={launchBlocked || openingClipboard}
					onMouseDown={(event) => event.preventDefault()}
					onClick={() => void openClipboard()}
				>
					<ClipboardList size={14} /> الحافظة <kbd>Ctrl+2</kbd>
				</button>
				<button type="button" aria-label="إغلاق" onClick={() => void dismiss()}>
					<X size={17} />
				</button>
			</header>
			<div className="shell-search">
				<Search size={19} aria-hidden="true" />
				<input
					ref={input}
					value={catalog?.query ?? ""}
					maxLength={160}
					readOnly={launchBlocked || openingClipboard}
					dir="auto"
					aria-label="البحث في التطبيقات المثبتة"
					placeholder="اكتب اسم برنامج…"
					autoComplete="off"
					spellCheck={false}
					role="combobox"
					aria-autocomplete="list"
					aria-controls="launcher-catalog-results"
					aria-expanded={rows > 0}
					aria-activedescendant={
						catalog?.selectedId ? `catalog-row-${catalog.selectedId}` : undefined
					}
					onCompositionStart={() => launchController.current?.composition(true)}
					onCompositionEnd={() => launchController.current?.composition(false)}
					onChange={(event) => {
						launchController.current?.clearError();
						catalogController.current?.setQuery(event.target.value);
					}}
					onKeyDown={(event) => {
						if (openingClipboard) return;
						if (event.key === "Enter") {
							event.preventDefault();
							launchController.current?.key({
								key: event.key,
								isComposing: event.nativeEvent.isComposing,
								repeat: event.repeat,
								keyCode: event.nativeEvent.keyCode
							});
							return;
						}
						if (event.nativeEvent.isComposing || event.repeat || launchBlocked) return;
						if (event.key === "ArrowDown" || event.key === "ArrowUp") {
							event.preventDefault();
							catalogController.current?.move(event.key === "ArrowDown" ? 1 : -1);
						}
					}}
				/>
			</div>

			<div className="catalog-summary" role="status">
				<span>
					{catalog?.loading
						? catalog.entries.length
							? "جاري تحديث الكتالوج…"
							: "جاري تحميل التطبيقات…"
						: `${catalog?.entries.length ?? 0} تطبيق في الكتالوج`}
					{catalog?.stale && " · نتائج محفوظة"}
				</span>
				<button
					type="button"
					className="catalog-refresh"
					aria-label="تحديث قائمة التطبيقات"
					disabled={!catalog || catalog.loading || launchBlocked}
					onMouseDown={(event) => event.preventDefault()}
					onClick={() => void catalogController.current?.refresh()}
				>
					<RefreshCw size={12} />
					تحديث
				</button>
			</div>
			{catalog?.error && (
				<p className="shell-error" role="alert">
					{catalog.error}
				</p>
			)}
			<div
				className="catalog-results"
				id="launcher-catalog-results"
				role="listbox"
				aria-label="التطبيقات المثبتة"
				aria-busy={catalog?.loading ?? true}
			>
				{catalog?.results.map((app) => (
					<div
						role="option"
						aria-selected={catalog.selectedId === app.id}
						aria-disabled={launchBlocked}
						id={`catalog-row-${app.id}`}
						key={app.id}
						className={`catalog-row ${catalog.selectedId === app.id ? "selected" : ""}`}
						onMouseMove={() => {
							if (!launchBlocked && !openingClipboard) catalogController.current?.select(app.id);
						}}
						onMouseDown={(event) => event.preventDefault()}
						onClick={(event) => {
							if (launchBlocked || openingClipboard || event.detail > 1) return;
							catalogController.current?.select(app.id);
							launchController.current?.click(event.detail);
						}}
					>
						<span className="catalog-icon">
							<AppWindow size={20} />
							{catalog.icons.get(app.id) && (
								<img
									alt=""
									src={catalog.icons.get(app.id)!}
									onError={(event) => {
										event.currentTarget.style.display = "none";
									}}
								/>
							)}
						</span>
						<span className="catalog-name" dir="auto">
							{app.name}
						</span>
						<Check size={14} className="catalog-confirm" aria-hidden="true" />
					</div>
				))}
			</div>
			{!rows && (
				<section className="shell-empty" aria-live="polite">
					<span>
						{catalog?.loading
							? "نجهّز قائمة التطبيقات…"
							: catalog?.error
								? "تعذر تحديث الكتالوج"
								: catalog?.query.trim()
									? "لا توجد نتائج مطابقة"
									: "الكتالوج فارغ"}
					</span>
					<p>
						{catalog?.error
							? "يمكنك المحاولة مرة أخرى من تحديث القائمة."
							: catalog?.query.trim()
								? "جرّب اسمًا أقصر، أو اسم البرنامج بالعربي أو الإنجليزي."
								: "تطبيقات جهازك فقط، من نفس كتالوج الـDock."}
					</p>
				</section>
			)}
			{catalog?.feedback && (
				<p className="catalog-feedback" role="status">
					{catalog.feedback}
				</p>
			)}
			{launch?.message && (
				<div
					className={`launch-message ${launch.phase === "error" || launch.phase === "uncertain" ? "launch-error" : ""}`}
					role={launch.phase === "error" || launch.phase === "uncertain" ? "alert" : "status"}
				>
					<span>{launch.message}</span>
					{launch.retry && (
						<button
							type="button"
							className="launch-retry"
							disabled={!launchController.current?.canRetry}
							onMouseDown={(event) => event.preventDefault()}
							onClick={(event) => launchController.current?.retry(event.detail)}
						>
							إعادة المحاولة
						</button>
					)}
				</div>
			)}

			{error && (
				<p className="shell-error" role="alert">
					{error}
				</p>
			)}
			<footer>
				<span>
					<kbd>Esc</kbd> إغلاق والعودة للسياق السابق
				</span>
				<span>↑ ↓ تنقّل · Enter فتح</span>
			</footer>
		</main>
	);
}
createRoot(document.getElementById("root")!).render(<LauncherShell />);
