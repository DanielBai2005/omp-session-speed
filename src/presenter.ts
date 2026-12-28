import { formatSessionSpeedStatus } from "./format";
import { computeSessionMetrics, type BranchEntrySnapshot } from "./metrics";

export type { BranchEntrySnapshot };

export const STATUS_KEY = "omp-session-speed";
export const MISSING_COMPOSER_BAR_WARNING =
	'omp-session-speed: "status" is missing from composer.bar. Add "status" to composer.bar so the session speed readout stays visible in the composer bar.';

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

function isSettledAssistantMessageEnd(event: unknown): boolean {
	if (typeof event !== "object" || event === null) return false;
	if (!("type" in event) || event.type !== "message_end") return false;
	if (!("message" in event) || typeof event.message !== "object" || event.message === null) return false;
	return "role" in event.message && event.message.role === "assistant";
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

	onSessionSwitch(): void {
		this.#refresh();
	}

	onSessionBranch(): void {
		this.#refresh();
	}

	onSessionTree(): void {
		this.#refresh();
	}

	onSessionClear(): void {
		this.#refresh();
	}

	onSessionCompact(): void {
		this.#refresh();
	}

	onMessageEnd(message: unknown): void {
		if (typeof message !== "object" || message === null || !("role" in message) || message.role !== "assistant") return;
		this.#refresh();
	}

	onAgentViewChanged(agentId: string | undefined): void {
		if (!this.#host.isMainRunner()) return;
		if (agentId === undefined) {
			this.#releaseSubagent();
			this.#focusedAgentId = undefined;
			this.#publish();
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

	#refresh(): void {
		if (!this.#host.isMainRunner()) return;
		if (this.#focusedAgentId !== undefined) return;
		this.#publish();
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
		this.#publishSubagent(session);
	}

	#onSubagentEvent(agentId: string, session: FocusedSubagentSession, event: unknown): void {
		if (!this.#host.isMainRunner()) return;
		if (this.#focusedAgentId !== agentId || this.#subagentSession !== session) return;
		if (!isSettledAssistantMessageEnd(event)) return;
		this.#publishSubagent(session);
	}

	#releaseSubagent(): void {
		const unsubscribe = this.#unsubscribeSubagent;
		this.#unsubscribeSubagent = undefined;
		this.#subagentSession = undefined;
		unsubscribe?.();
	}

	#publish(): void {
		const metrics = computeSessionMetrics(this.#host.getBranch());
		this.#host.setStatus(formatSessionSpeedStatus(metrics));
	}

	#publishSubagent(session: FocusedSubagentSession): void {
		const metrics = computeSessionMetrics(session.getBranch());
		this.#host.setStatus(formatSessionSpeedStatus(metrics));
	}

	#publishPlaceholder(): void {
		this.#host.setStatus(formatSessionSpeedStatus(computeSessionMetrics([])));
	}
}
