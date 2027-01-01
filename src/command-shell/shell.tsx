import {
	useCallback,
	useEffect,
	useLayoutEffect,
	useRef,
	useState,
	type KeyboardEvent
} from "react";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { Search, X } from "lucide-react";
import { LauncherShell } from "../launcher-shell/main";
import { ClipboardApp } from "../clipboard-shell/main";
import {
	BloomSearchField,
	BloomNavigationItem,
	BloomIconButton,
	BloomNotice
} from "../design-system/controls";
import { initTheme } from "../theme";
import { useNativeBlur } from "../design-system/nativeBlur";
import { canSwitchSurface } from "../clipboard-shell/keyboard";
import { currentGeneration } from "../launcher-shell/session";
import { ChromeContext, type Binding, type View } from "./chrome";
import "./shell.css";
const generation = currentGeneration(window.__BLOOM_LAUNCHER_GENERATION__);
export function CommandShell() {
	const [view, setView] = useState<View>("apps");
	const current = useRef<View>("apps");
	const focused = useRef<Partial<Record<View, HTMLElement>>>({});
	const [clipboardVisited, setClipboardVisited] = useState(false);
	const [, redraw] = useState(0);
	const [error, setError] = useState("");
	const input = useRef<HTMLInputElement>(null);
	const bindings = useRef<Record<View, Binding>>({ apps: {}, clipboard: {} }).current;
	const caret = useRef<Record<View, [number | null, number | null]>>({
		apps: [0, 0],
		clipboard: [0, 0]
	});
	// Before the effect below asks for the window to be shown.
	useNativeBlur();
	const activate = useCallback((next: View) => {
		if (next !== "apps" && next !== "clipboard") return;
		const field = input.current;
		if (current.current !== next && field)
			caret.current[current.current] = [field.selectionStart, field.selectionEnd];
		current.current = next;
		if (next === "clipboard") setClipboardVisited(true);
		setView(next);
	}, []);
	const switchView = useCallback(
		async (next: View) => {
			try {
				const accepted = await invoke<View>("command_view", { generation, view: next });
				activate(accepted);
				setError("");
			} catch {
				setError("Could not switch views. Try again after the current action finishes.");
			}
		},
		[activate]
	);
	const update = useCallback(() => redraw((n) => n + 1), []);
	useEffect(() => {
		let live = true;
		const stops: (() => void)[] = [];
		const stopTheme = initTheme();
		const focus = () => {
			if (!live || !document.hasFocus()) return;
			input.current?.focus({ preventScroll: true });
			void invoke("launcher_shell_input_ready", { generation }).catch(() => {});
		};
		window.addEventListener("focus", focus);
		void (async () => {
			try {
				const subscribe = async <T,>(event: string, callback: (payload: T) => void) => {
					const stop = await listen<T>(event, (e) => {
						if (live) callback(e.payload);
					});
					if (live) stops.push(stop);
					else stop();
				};
				await subscribe<{ generation: number; view: View }>("command-view-changed", (e) => {
					if (e.generation === generation) {
						activate(e.view);
					}
				});
				await subscribe<number>("launcher-shell-focus", (id) => {
					if (id === generation) focus();
				});
				const next = await invoke<View>("command_view", { generation });
				if (!live) return;
				activate(next);
				await invoke("launcher_shell_ready", { generation });
			} catch {
				if (live) setError("Could not prepare the command window. Close it and try again.");
			}
		})();
		return () => {
			live = false;
			stops.splice(0).forEach((stop) => stop());
			stopTheme();
			window.removeEventListener("focus", focus);
		};
	}, [activate]);
	useLayoutEffect(() => {
		// Both views refer to the same physical input. Neither owns its lifetime.
		for (const binding of Object.values(bindings)) {
			const ref = binding.search?.ref;
			if (ref && typeof ref === "object") ref.current = input.current;
		}
		const retained = focused.current[view];
		if (retained?.isConnected && !retained.closest("[hidden]"))
			retained.focus({ preventScroll: true });
		else input.current?.focus({ preventScroll: true });
		const [start, end] = caret.current[view];
		if (start !== null && end !== null) input.current?.setSelectionRange(start, end);
	}, [view, clipboardVisited, bindings]);
	const dismiss = () =>
		void invoke("launcher_shell_dismiss", { generation }).catch(() =>
			setError("Could not close the command window.")
		);
	const keyboard = (event: KeyboardEvent<HTMLElement>) => {
		if (event.nativeEvent.isComposing || event.nativeEvent.keyCode === 229) return;
		if (event.ctrlKey && !event.altKey && !event.shiftKey && !event.metaKey) {
			const next =
				event.key === "1"
					? "apps"
					: event.key === "2"
						? "clipboard"
						: ["ArrowLeft", "ArrowRight"].includes(event.key) &&
							  canSwitchSurface(event.target, input.current)
							? view === "apps"
								? "clipboard"
								: "apps"
							: null;
			if (next) {
				event.preventDefault();
				event.stopPropagation();
				if (
					!event.repeat &&
					!document.querySelector('[data-command-view]:not([hidden]) [role="alertdialog"]')
				)
					void switchView(next);
				return;
			}
		}
	};
	const search = bindings[view].search;
	return (
		<main
			className="command-shell bloom-design-system"
			dir="ltr"
			aria-label="Bloom Next Command"
			onKeyDownCapture={keyboard}
			onFocusCapture={(event) => {
				const target = event.target as HTMLElement;
				if (target === input.current || target.closest("[data-command-view]"))
					focused.current[current.current] = target;
			}}
			onKeyDown={(event) => {
				if (!(event.target as HTMLElement).closest("[data-command-view]"))
					bindings[view].surface?.onKeyDown?.(event);
			}}
			onKeyUp={(event) => {
				if (!(event.target as HTMLElement).closest("[data-command-view]"))
					bindings[view].surface?.onKeyUp?.(event);
			}}
			onBlur={(event) => {
				if (!(event.target as HTMLElement).closest("[data-command-view]"))
					bindings[view].surface?.onBlur?.(event);
			}}
		>
			<header className="command-header">
				<BloomSearchField
					{...search}
					ref={input}
					className="command-search"
					icon={<Search size={18} />}
					aria-label={view === "apps" ? "Search applications" : "Search clipboard history"}
					placeholder={view === "apps" ? "Search apps…" : "Search clipboard…"}
					value={search?.value ?? ""}
				>
					{search?.children}
				</BloomSearchField>
				<nav className="command-navigation" aria-label="Command views">
					{(["apps", "clipboard"] as const).map((tab) => (
						<BloomNavigationItem
							key={tab}
							aria-current={view === tab ? "page" : undefined}
							onClick={() => void switchView(tab)}
							aria-keyshortcuts={tab === "apps" ? "Control+1" : "Control+2"}
						>
							{tab === "apps" ? "Apps" : "Clipboard"}
						</BloomNavigationItem>
					))}
				</nav>
				<BloomIconButton aria-label="Close command window" onClick={dismiss}>
					<X size={15} />
				</BloomIconButton>
			</header>
			{error && (
				<BloomNotice tone="danger" role="alert">
					{error}
				</BloomNotice>
			)}
			<div className="command-content">
				{(["apps", "clipboard"] as const).map(
					(tab) =>
						(tab === "apps" || clipboardVisited) && (
							<div
								key={tab}
								data-command-view={tab}
								hidden={view !== tab}
								inert={view !== tab}
								className="command-view"
							>
								<ChromeContext.Provider
									value={{ view: tab, active: view === tab, bindings, input, update, switchView }}
								>
									{tab === "apps" ? <LauncherShell /> : <ClipboardApp />}
								</ChromeContext.Provider>
							</div>
						)
				)}
			</div>
			<footer className="command-footer">
				<span>
					<b>Arrows</b> Move <b>Enter</b> {view === "apps" ? "Open" : "Paste"} <b>Esc</b> Back
				</span>
				{view === "clipboard" && <span>Stays on this PC. May include passwords.</span>}
				<span>
					<b>{view === "apps" ? "Ctrl+2" : "Ctrl+1"}</b> {view === "apps" ? "Clipboard" : "Apps"}
				</span>
			</footer>
		</main>
	);
}
