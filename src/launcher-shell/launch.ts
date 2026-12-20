import type { CatalogApp } from "./catalog";

export interface LaunchRequest {
	generation: number;
	requestId: number;
	id: string;
}
export interface LaunchState {
	phase: "idle" | "pending" | "error" | "accepted" | "uncertain" | "closing";
	message: string;
	retry: boolean;
	metrics: {
		selectionToIpcMs: number;
		ipcToReplyMs: number;
		failureHandlingMs: number;
		osRequestUs: number | null;
	};
}
type Key = { key: string; isComposing: boolean; repeat: boolean; keyCode?: number };
const retryable = new Set([
	"invalid_selection",
	"unavailable",
	"access_denied",
	"os_request_failed"
]);
const messages: Record<string, string> = {
	invalid_selection: "Invalid selection. Choose an application.",
	unavailable: "Application unavailable. Refresh the catalog and try again.",
	access_denied: "Windows denied access. Check application permissions and retry.",
	os_request_failed: "Windows did not accept the launch request. You can retry.",
	unauthorized: "This window is not authorized to launch applications.",
	session_closed: "This Launcher session has closed. Reopen it with your shortcut.",
	busy: "A launch is already in progress. Reopen Launcher if needed.",
	duplicate_request: "This request was already submitted. Reopen Launcher to try again."
};
/** No timers or native imports: actual UI execution flow with mocked IPC tests. */
export class LaunchController {
	state: LaunchState = {
		phase: "idle",
		message: "",
		retry: false,
		metrics: { selectionToIpcMs: 0, ipcToReplyMs: 0, failureHandlingMs: 0, osRequestUs: null }
	};
	private alive = true;
	private token = 0;
	private sequence = 0;
	private lastSubmit = -Infinity;
	private lastRetry = -Infinity;
	private lastId: string | null = null;
	private composing = false;
	private compositionEnded = -Infinity;
	constructor(
		private generation: number,
		private selected: () => CatalogApp | null,
		private invoke: (request: LaunchRequest) => Promise<unknown>,
		private changed: (state: LaunchState) => void,
		private now: () => number = () => performance.now()
	) {}
	get blocked() {
		return ["pending", "accepted", "uncertain", "closing"].includes(this.state.phase);
	}
	get canRetry() {
		return (
			this.alive &&
			this.state.phase === "error" &&
			this.state.retry &&
			this.selected()?.id === this.lastId
		);
	}
	retry(detail = 1) {
		if (!this.canRetry || detail > 1 || this.now() - this.lastRetry < 400) return;
		this.lastRetry = this.now();
		void this.submit(true);
	}
	private publish() {
		if (this.alive) this.changed(this.state);
	}
	composition(active: boolean) {
		this.composing = active;
		if (!active) this.compositionEnded = this.now();
	}
	key(event: Key): boolean {
		if (
			event.key !== "Enter" ||
			event.isComposing ||
			event.repeat ||
			event.keyCode === 229 ||
			this.composing ||
			this.now() - this.compositionEnded < 100
		)
			return false;
		void this.submit();
		return true;
	}
	click(detail = 1) {
		if (detail > 1 || this.composing) return;
		void this.submit();
	}
	clearError() {
		if (!this.alive || this.state.phase !== "error") return;
		this.state = { ...this.state, phase: "idle", message: "", retry: false };
		this.publish();
	}
	async submit(explicitRetry = false) {
		if (
			!this.alive ||
			this.blocked ||
			this.composing ||
			(!explicitRetry && this.now() - this.lastSubmit < 400)
		)
			return;
		const app = this.selected();
		if (!app || !/^(?:app-[0-9a-f]{16}|pin-[0-9a-f]{32}|use-[0-9a-f]{32})$/.test(app.id)) return;
		const started = this.now();
		this.lastId = app.id;
		this.lastSubmit = started;
		const token = ++this.token;
		const requestId = ++this.sequence;
		this.state = {
			...this.state,
			phase: "pending",
			message: `Opening ${app.name}…`,
			retry: false
		};
		this.publish();
		const ipcStarted = this.now();
		this.state = {
			...this.state,
			metrics: { ...this.state.metrics, selectionToIpcMs: ipcStarted - started }
		};
		try {
			const value = await this.invoke({ generation: this.generation, requestId, id: app.id });
			if (!this.alive || token !== this.token) return;
			if (
				!value ||
				typeof value !== "object" ||
				(value as { status?: unknown }).status !== "accepted" ||
				(value as { request_id?: unknown }).request_id !== requestId
			)
				throw new Error("Unconfirmed request");
			const us = (value as { os_request_us?: unknown }).os_request_us;
			this.state = {
				...this.state,
				phase: "accepted",
				message: "Windows accepted the launch request. Closing Launcher…",
				retry: false,
				metrics: {
					...this.state.metrics,
					ipcToReplyMs: this.now() - ipcStarted,
					osRequestUs: typeof us === "number" && Number.isFinite(us) && us >= 0 ? us : null
				}
			};
			// Rust owns dismissal without previous-focus restoration, never the reply.
			this.publish();
		} catch (error) {
			if (!this.alive || token !== this.token) return;
			const handling = this.now();
			const code =
				error && typeof error === "object" && "code" in error && typeof error.code === "string"
					? error.code
					: null;
			const retry = !!code && retryable.has(code);
			this.state = {
				...this.state,
				phase: retry ? "error" : "uncertain",
				retry,
				message:
					(code && messages[code]) ||
					"The launch result could not be confirmed. Reopen Launcher before trying again.",
				metrics: {
					...this.state.metrics,
					ipcToReplyMs: handling - ipcStarted,
					failureHandlingMs: this.now() - handling
				}
			};
			this.publish();
		}
	}
	close() {
		if (!this.alive) return;
		this.token++;
		this.state = { ...this.state, phase: "closing", retry: false };
		this.publish();
		this.alive = false;
	}
	dispose() {
		this.alive = false;
		this.token++;
	}
}
