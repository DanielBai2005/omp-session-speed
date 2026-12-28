export interface BranchEntrySnapshot {
	type?: string;
	message?: unknown;
}

export interface SessionSpeedMetrics {
	sessionTps: number | null;
	sessionTtft: number | null;
	endToEndTps: number | null;
}

export interface AssistantUsageSnapshot {
	input: number | null;
	output: number | null;
	cacheRead: number | null;
	cacheWrite: number | null;
	totalTokens: number | null;
}

export interface AssistantResponseSnapshot {
	stopReason: string | undefined;
	usage: AssistantUsageSnapshot | undefined;
	ttft: number | null;
	duration: number | null;
	timestamp: number | null;
}

function finiteNumber(value: unknown): number | null {
	return typeof value === "number" && Number.isFinite(value) ? value : null;
}

function readUsage(value: unknown): AssistantUsageSnapshot | undefined {
	if (typeof value !== "object" || value === null) return undefined;
	return {
		input: finiteNumber("input" in value ? value.input : undefined),
		output: finiteNumber("output" in value ? value.output : undefined),
		cacheRead: finiteNumber("cacheRead" in value ? value.cacheRead : undefined),
		cacheWrite: finiteNumber("cacheWrite" in value ? value.cacheWrite : undefined),
		totalTokens: finiteNumber("totalTokens" in value ? value.totalTokens : undefined),
	};
}

export function parseAssistantResponse(value: unknown): AssistantResponseSnapshot | undefined {
	if (typeof value !== "object" || value === null) return undefined;
	if (!("role" in value) || value.role !== "assistant") return undefined;
	return {
		stopReason: "stopReason" in value && typeof value.stopReason === "string" ? value.stopReason : undefined,
		usage: "usage" in value ? readUsage(value.usage) : undefined,
		ttft: "ttft" in value ? finiteNumber(value.ttft) : null,
		duration: "duration" in value ? finiteNumber(value.duration) : null,
		timestamp: "timestamp" in value ? finiteNumber(value.timestamp) : null,
	};
}

function sameAssistantResponse(a: AssistantResponseSnapshot, b: AssistantResponseSnapshot): boolean {
	return (
		a.timestamp === b.timestamp &&
		a.stopReason === b.stopReason &&
		a.duration === b.duration &&
		a.ttft === b.ttft &&
		a.usage?.output === b.usage?.output
	);
}

export function readSettledAssistantMessage(event: unknown): unknown | undefined {
	if (typeof event !== "object" || event === null) return undefined;
	if (!("type" in event) || event.type !== "message_end") return undefined;
	if (!("message" in event)) return undefined;
	return parseAssistantResponse(event.message) ? event.message : undefined;
}

/**
 * omp emits `message_end` before persisting the message to the session manager,
 * so the host's branch snapshot can lag behind the settled Assistant Response.
 * Include the settled response until the branch itself catches up, without
 * double-counting when the host has already persisted it.
 */
export function withSettledAssistantResponse(
	branch: readonly BranchEntrySnapshot[],
	settledMessage: unknown,
): readonly BranchEntrySnapshot[] {
	const settled = parseAssistantResponse(settledMessage);
	if (!settled) return branch;
	const alreadyOnBranch = branch.some(entry => {
		if (entry.type !== "message") return false;
		if (entry.message === settledMessage) return true;
		const persisted = parseAssistantResponse(entry.message);
		return persisted !== undefined && sameAssistantResponse(persisted, settled);
	});
	return alreadyOnBranch ? branch : [...branch, { type: "message", message: settledMessage }];
}

export function computeSessionMetrics(entries: readonly BranchEntrySnapshot[]): SessionSpeedMetrics {
	let ttftSumMs = 0;
	let ttftCount = 0;
	let outputTokens = 0;
	let decodeMs = 0;
	let durationMs = 0;

	for (const entry of entries) {
		if (entry.type !== "message") continue;
		const message = parseAssistantResponse(entry.message);
		if (!message || message.stopReason === "error") continue;

		const ttft = message.ttft;
		const hasTtft = ttft !== null && ttft >= 0;
		if (hasTtft) {
			ttftSumMs += ttft;
			ttftCount += 1;
		}

		const usage = message.usage;
		if (!usage) continue;
		const usageReported = [usage.input, usage.output, usage.cacheRead, usage.cacheWrite, usage.totalTokens].some(
			tokens => tokens !== null && tokens > 0,
		);
		if (!usageReported) continue;

		// Usage.output already includes reasoning tokens; do not add them separately.
		const output = usage.output;
		if (output === null || output < 0) continue;

		if (ttft === null || ttft < 0) continue;
		const duration = message.duration;
		if (duration === null || duration <= 0) continue;

		outputTokens += output;
		decodeMs += Math.max(0, duration - ttft);
		durationMs += duration;
	}

	return {
		sessionTps: decodeMs > 0 ? outputTokens / (decodeMs / 1000) : null,
		sessionTtft: ttftCount > 0 ? ttftSumMs / ttftCount : null,
		endToEndTps: durationMs > 0 ? outputTokens / (durationMs / 1000) : null,
	};
}
