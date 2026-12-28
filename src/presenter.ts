import {
	DISPLAY_MODES,
	formatSessionSpeedStatus,
	isDisplayMode,
	normalizeDisplayModeInput,
	type DisplayMode,
} from "./format";
import {
	computeSessionMetrics,
	parseAssistantResponse,
	readSettledAssistantMessage,
	withSettledAssistantResponse,
	type BranchEntrySnapshot,
} from "./metrics";

export type { BranchEntrySnapshot, DisplayMode };

export const STATUS_KEY = "omp-session-speed";
export const MISSING_COMPOSER_BAR_WARNING =
	'omp-session-speed: "status" is missing from composer.bar. Add "status" to composer.bar so the session speed readout stays visible in the composer bar; without it, the readout uses omp\'s low-priority fallback hook-status rendering and may be dropped first when the composer bar narrows.';

export interface FocusedSubagentSession {
	getBranch(): readonly BranchEntrySnapshot[];
	subscribe(listener: (event: unknown) => void): () => void;
}

export interface SessionSpeedHost {
	getBranch(): readonly BranchEntrySnapshot[];
	getFocusedSubagentSession(agentId: string): FocusedSubagentSession | undefined;
	setStatus(text: string | undefined): void;
	warn(message: string): void;
	isStatusInComposerBar(): boolean;
	isMainRunner(): boolean;
	readDisplayMode(): DisplayMode | undefined;
	saveDisplayMode(displayMode: DisplayMode): void;
}

export class SessionSpeedPresenter {
	readonly #host: SessionSpeedHost;
	#composerBarChecked = false;
	#displayMode: DisplayMode = "all";
	#focusedAgentId: string | undefined;
	#subagentSession: FocusedSubagentSession | undefined;
	#unsubscribeSubagent: (() => void) | undefined;

	constructor(host: SessionSpeedHost) {
		this.#host = host;
	}

	onSessionStart(): void {
		if (!this.#host.isMainRunner()) return;
		if (!this.#composerBarChecked) {
			this.#composerBarChecked = true;
			if (!this.#host.isStatusInComposerBar()) {
				this.#host.warn(MISSING_COMPOSER_BAR_WARNING);
			}
		}
		this.#loadDisplayModeAndRefresh();
	}

	onSessionSwitch(): void {
		if (!this.#host.isMainRunner()) return;
		this.#loadDisplayModeAndRefresh();
	}

	onSessionChanged(): void {
		this.#refresh();
	}

	onMessageEnd(message: unknown): void {
		if (!parseAssistantResponse(message)) return;
		this.#refresh(message);
	}

	onSpeedCommand(args: string): void {
		if (!this.#host.isMainRunner()) return;
		const normalized = normalizeDisplayModeInput(args);
		let nextDisplayMode: DisplayMode;
		if (normalized === "") {
			const currentIndex = DISPLAY_MODES.indexOf(this.#displayMode);
			nextDisplayMode = DISPLAY_MODES[(currentIndex + 1) % DISPLAY_MODES.length]!;
		} else if (isDisplayMode(normalized)) {
			nextDisplayMode = normalized;
		} else {
			this.#host.warn(
				`omp-session-speed: Invalid /speed argument "${args.trim()}". Valid values: ${DISPLAY_MODES.join(", ")}.`,
			);
			return;
		}
		this.#displayMode = nextDisplayMode;
		try {
			this.#host.saveDisplayMode(nextDisplayMode);
		} catch {
			// Persistence is best-effort; republish with the in-memory Display Mode regardless.
		}
		if (this.#focusedAgentId !== undefined) {
			if (this.#subagentSession) {
				this.#publishBranch(this.#subagentSession.getBranch());
			} else {
				this.#publishPlaceholder();
			}
			return;
		}
		this.#publishBranch(this.#host.getBranch());
	}

	onAgentViewChanged(agentId: string | undefined): void {
		if (!this.#host.isMainRunner()) return;
		if (agentId === undefined) {
			this.#releaseSubagent();
			this.#focusedAgentId = undefined;
			this.#publishBranch(this.#host.getBranch());
			return;
		}
		if (this.#focusedAgentId !== agentId) {
			this.#releaseSubagent();
			this.#focusedAgentId = agentId;
		}
		this.#attachSubagent(agentId);
	}

	onAgentRegistryChanged(): void {
		if (!this.#host.isMainRunner()) return;
		const agentId = this.#focusedAgentId;
		if (agentId === undefined) return;
		const session = this.#host.getFocusedSubagentSession(agentId);
		if (!session) {
			if (this.#subagentSession) {
				this.#releaseSubagent();
				this.#publishPlaceholder();
			}
			return;
		}
		if (session === this.#subagentSession) return;
		this.#attachSubagent(agentId, session);
	}

	onSessionShutdown(): void {
		if (!this.#host.isMainRunner()) return;
		this.#releaseSubagent();
		this.#focusedAgentId = undefined;
		this.#host.setStatus(undefined);
	}

	#loadDisplayModeAndRefresh(): void {
		this.#displayMode = this.#host.readDisplayMode() ?? "all";
		this.#refresh();
	}

	#refresh(settledMessage?: unknown): void {
		if (!this.#host.isMainRunner()) return;
		if (this.#focusedAgentId !== undefined) return;
		this.#publishBranch(this.#host.getBranch(), settledMessage);
	}

	#attachSubagent(agentId: string, session = this.#host.getFocusedSubagentSession(agentId)): void {
		if (!session) {
			this.#releaseSubagent();
			this.#publishPlaceholder();
			return;
		}
		if (session !== this.#subagentSession) {
			this.#releaseSubagent();
			this.#subagentSession = session;
			this.#unsubscribeSubagent = session.subscribe(event => this.#onSubagentEvent(agentId, session, event));
		}
		this.#publishBranch(session.getBranch());
	}

	#onSubagentEvent(agentId: string, session: FocusedSubagentSession, event: unknown): void {
		if (!this.#host.isMainRunner()) return;
		if (this.#focusedAgentId !== agentId || this.#subagentSession !== session) return;
		const settledMessage = readSettledAssistantMessage(event);
		if (settledMessage === undefined) return;
		this.#publishBranch(session.getBranch(), settledMessage);
	}

	#releaseSubagent(): void {
		const unsubscribe = this.#unsubscribeSubagent;
		this.#unsubscribeSubagent = undefined;
		this.#subagentSession = undefined;
		unsubscribe?.();
	}

	#publishBranch(branch: readonly BranchEntrySnapshot[], settledMessage?: unknown): void {
		const metrics = computeSessionMetrics(withSettledAssistantResponse(branch, settledMessage));
		this.#host.setStatus(formatSessionSpeedStatus(metrics, this.#displayMode));
	}

	#publishPlaceholder(): void {
		this.#host.setStatus(formatSessionSpeedStatus(computeSessionMetrics([]), this.#displayMode));
	}
}
