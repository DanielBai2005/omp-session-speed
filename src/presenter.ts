import { formatSessionSpeedStatus } from "./format";
import {
	computeSessionMetrics,
	parseAssistantResponse,
	readSettledAssistantMessage,
	withSettledAssistantResponse,
	type BranchEntrySnapshot,
} from "./metrics";

export type { BranchEntrySnapshot };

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
}

export class SessionSpeedPresenter {
	readonly #host: SessionSpeedHost;
	#composerBarChecked = false;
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
		this.#refresh();
	}

	onSessionChanged(): void {
		this.#refresh();
	}

	onMessageEnd(message: unknown): void {
		if (!parseAssistantResponse(message)) return;
		this.#refresh(message);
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
		this.#host.setStatus(formatSessionSpeedStatus(metrics));
	}

	#publishPlaceholder(): void {
		this.#host.setStatus(formatSessionSpeedStatus(computeSessionMetrics([])));
	}
}
