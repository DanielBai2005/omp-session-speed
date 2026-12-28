import { formatSessionSpeedStatus } from "./format";
import { computeSessionMetrics, type BranchEntrySnapshot } from "./metrics";

export type { BranchEntrySnapshot };

export const STATUS_KEY = "omp-session-speed";
export const MISSING_COMPOSER_BAR_WARNING =
	'omp-session-speed: "status" is missing from composer.bar. Add "status" to composer.bar so the session speed readout stays visible in the composer bar.';

export interface SessionSpeedHost {
	getBranch(): readonly BranchEntrySnapshot[];
	setStatus(text: string | undefined): void;
	warn(message: string): void;
	isStatusInComposerBar(): boolean;
	isMainRunner(): boolean;
}

export class SessionSpeedPresenter {
	readonly #host: SessionSpeedHost;
	#composerBarChecked = false;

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
		this.#publish();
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
		if (typeof message !== "object" || message === null || !("role" in message)) return;
		if (message.role !== "assistant") return;
		this.#refresh();
	}

	onSessionShutdown(): void {
		if (!this.#host.isMainRunner()) return;
		this.#host.setStatus(undefined);
	}

	#refresh(): void {
		if (!this.#host.isMainRunner()) return;
		this.#publish();
	}

	#publish(): void {
		const metrics = computeSessionMetrics(this.#host.getBranch());
		this.#host.setStatus(formatSessionSpeedStatus(metrics));
	}
}
