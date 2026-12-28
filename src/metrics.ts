export interface BranchEntrySnapshot {
	type?: string;
	message?: unknown;
}

export interface SessionSpeedMetrics {
	sessionTps: number | null;
	sessionTtft: number | null;
	endToEndTps: number | null;
}

interface AssistantMessageSnapshot {
	stopReason: unknown;
	usage: unknown;
	ttft: unknown;
	duration: unknown;
}

interface UsageSnapshot {
	input: unknown;
	output: unknown;
	cacheRead: unknown;
	cacheWrite: unknown;
	totalTokens: unknown;
}

function finiteNumber(value: unknown): number | null {
	return typeof value === "number" && Number.isFinite(value) ? value : null;
}

function readAssistantMessage(value: unknown): AssistantMessageSnapshot | undefined {
	if (typeof value !== "object" || value === null) return undefined;
	if (!("role" in value) || value.role !== "assistant") return undefined;
	return {
		stopReason: "stopReason" in value ? value.stopReason : undefined,
		usage: "usage" in value ? value.usage : undefined,
		ttft: "ttft" in value ? value.ttft : undefined,
		duration: "duration" in value ? value.duration : undefined,
	};
}

function readUsage(value: unknown): UsageSnapshot | undefined {
	if (typeof value !== "object" || value === null) return undefined;
	return {
		input: "input" in value ? value.input : undefined,
		output: "output" in value ? value.output : undefined,
		cacheRead: "cacheRead" in value ? value.cacheRead : undefined,
		cacheWrite: "cacheWrite" in value ? value.cacheWrite : undefined,
		totalTokens: "totalTokens" in value ? value.totalTokens : undefined,
	};
}

export function computeSessionMetrics(entries: readonly BranchEntrySnapshot[]): SessionSpeedMetrics {
	let ttftSumMs = 0;
	let ttftCount = 0;
	let outputTokens = 0;
	let decodeMs = 0;
	let durationMs = 0;

	for (const entry of entries) {
		if (entry.type !== "message") continue;
		const message = readAssistantMessage(entry.message);
		if (!message || message.stopReason === "error") continue;

		const ttft = finiteNumber(message.ttft);
		const hasTtft = ttft !== null && ttft >= 0;
		if (hasTtft) {
			ttftSumMs += ttft;
			ttftCount += 1;
		}

		const usage = readUsage(message.usage);
		if (!usage) continue;
		const usageReported = [usage.input, usage.output, usage.cacheRead, usage.cacheWrite, usage.totalTokens].some(
			value => {
				const tokens = finiteNumber(value);
				return tokens !== null && tokens > 0;
			},
		);
		if (!usageReported) continue;

		// Usage.output already includes reasoning tokens; do not add them separately.
		const output = finiteNumber(usage.output);
		if (output === null || output < 0) continue;

		if (!hasTtft) continue;
		const duration = finiteNumber(message.duration);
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
