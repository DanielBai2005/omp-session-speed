import { describe, expect, test } from "bun:test";
import {
	SessionSpeedPresenter,
	type BranchEntrySnapshot,
	type DisplayMode,
	type SessionSpeedHost,
} from "./presenter";

class FakeSubagentSession {
	branch: BranchEntrySnapshot[];
	readonly listeners = new Set<(event: unknown) => void>();
	subscribeCount = 0;
	unsubscribeCount = 0;

	constructor(branch: BranchEntrySnapshot[] = []) {
		this.branch = branch;
	}

	getBranch(): readonly BranchEntrySnapshot[] {
		return this.branch;
	}

	subscribe(listener: (event: unknown) => void): () => void {
		this.subscribeCount++;
		this.listeners.add(listener);
		return () => {
			if (this.listeners.delete(listener)) this.unsubscribeCount++;
		};
	}

	emit(event: unknown): void {
		for (const listener of [...this.listeners]) listener(event);
	}
}

class FakeHost implements SessionSpeedHost {
	branch: BranchEntrySnapshot[] = [];
	readonly statuses: Array<string | undefined> = [];
	readonly warnings: string[] = [];
	readonly subagents = new Map<string, FakeSubagentSession>();
	readonly subagentLookups: string[] = [];
	composerBarHasStatus = true;
	mainRunner = true;
	composerBarChecks = 0;
	storedDisplayMode: DisplayMode | undefined;
	readonly saveRequests: DisplayMode[] = [];
	readDisplayModeCount = 0;
	saveShouldThrow = false;

	getBranch(): readonly BranchEntrySnapshot[] {
		return this.branch;
	}

	getFocusedSubagentSession(agentId: string): FakeSubagentSession | undefined {
		this.subagentLookups.push(agentId);
		return this.subagents.get(agentId);
	}

	setStatus(text: string | undefined): void {
		this.statuses.push(text);
	}

	warn(message: string): void {
		this.warnings.push(message);
	}

	isStatusInComposerBar(): boolean {
		this.composerBarChecks++;
		return this.composerBarHasStatus;
	}

	isMainRunner(): boolean {
		return this.mainRunner;
	}

	readDisplayMode(): DisplayMode | undefined {
		this.readDisplayModeCount++;
		return this.storedDisplayMode;
	}

	saveDisplayMode(displayMode: DisplayMode): void {
		this.saveRequests.push(displayMode);
		if (this.saveShouldThrow) throw new Error("state file write failed");
		this.storedDisplayMode = displayMode;
	}

	get currentStatus(): string | undefined {
		return this.statuses.at(-1);
	}
}

interface AssistantResponseOverrides {
	output: number;
	reasoningTokens?: number;
	ttft: number;
	duration: number;
	stopReason?: string;
	usage?: Record<string, unknown> | undefined;
}

function reportedUsage(output: number, input = 50): Record<string, number> {
	return { input, output, cacheRead: 0, cacheWrite: 0, totalTokens: input + output };
}

const CANONICAL_RESPONSE: AssistantResponseOverrides = { output: 100, ttft: 200, duration: 1200 };
const CANONICAL_STATUS = "TPS 100 tok/s · TTFT 0.2s · E2E 83 tok/s";

function assistantResponse(overrides: AssistantResponseOverrides): BranchEntrySnapshot {
	const { output, reasoningTokens, ttft, duration, stopReason = "stop", usage } = overrides;
	return {
		type: "message",
		message: {
			role: "assistant",
			usage:
				usage === undefined
					? {
							...reportedUsage(output),
							...(reasoningTokens === undefined ? {} : { reasoningTokens }),
						}
					: usage,
			stopReason,
			duration,
			ttft,
		},
	};
}

function canonicalResponse(overrides: Partial<AssistantResponseOverrides> = {}): BranchEntrySnapshot {
	return assistantResponse({ ...CANONICAL_RESPONSE, ...overrides });
}

describe("SessionSpeedPresenter", () => {
	test("publishes placeholders on session start when the active branch is empty", () => {
		const host = new FakeHost();
		const presenter = new SessionSpeedPresenter(host);

		presenter.onSessionStart();

		expect(host.currentStatus).toBe("TPS — · TTFT — · E2E —");
	});

	test("computes full metrics from one assistant response, including reasoning tokens in output", () => {
		const host = new FakeHost();
		host.branch = [canonicalResponse({ reasoningTokens: 40 })];
		const presenter = new SessionSpeedPresenter(host);

		presenter.onSessionStart();

		// 100 output tokens (reasoning included) over 1200 - 200 = 1000ms decode;
		// E2E uses the full 1200ms duration; TTFT is 200ms.
		expect(host.currentStatus).toBe(CANONICAL_STATUS);
	});

	test("aggregates Session TPS and End-to-End TPS by token-weighted duration, not by averaging per-response rates", () => {
		const host = new FakeHost();
		host.branch = [
			// 100 tokens over 1000ms decode / 1300ms full duration.
			assistantResponse({ output: 100, ttft: 300, duration: 1300 }),
			// 20 tokens over 400ms decode / 500ms full duration.
			assistantResponse({ output: 20, ttft: 100, duration: 500 }),
		];
		const presenter = new SessionSpeedPresenter(host);

		presenter.onSessionStart();

		// TPS: 120 tokens / 1.4s decode = 85.714… → 86 (arithmetic mean would be 75).
		// E2E: 120 tokens / 1.8s full duration = 66.666… → 67.
		// TTFT: (300 + 100) / 2 = 200ms → 0.2s.
		expect(host.currentStatus).toBe("TPS 86 tok/s · TTFT 0.2s · E2E 67 tok/s");
	});

	test("excludes responses with stopReason error from every metric", () => {
		const host = new FakeHost();
		host.branch = [
			canonicalResponse({ stopReason: "error" }),
			assistantResponse({ output: 20, ttft: 100, duration: 500, stopReason: "stop" }),
		];
		const presenter = new SessionSpeedPresenter(host);

		presenter.onSessionStart();

		// Only the non-error response counts: 20 / 0.4s = 50 TPS, 20 / 0.5s = 40 E2E.
		expect(host.currentStatus).toBe("TPS 50 tok/s · TTFT 0.1s · E2E 40 tok/s");
	});

	test("excludes responses without reported provider usage from TPS and E2E but keeps their TTFT", () => {
		const host = new FakeHost();
		host.branch = [
			canonicalResponse(),
			// omp's default all-zero usage object is not a provider-reported usage.
			assistantResponse({
				output: 0,
				ttft: 0,
				duration: 1000,
				usage: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, totalTokens: 0 },
			}),
			// Older or hand-written entries may omit usage entirely.
			{
				type: "message",
				message: {
					role: "assistant",
					stopReason: "stop",
					duration: 1000,
					ttft: 0,
				},
			},
		];
		const presenter = new SessionSpeedPresenter(host);

		presenter.onSessionStart();

		// TPS/E2E use only the response with reported usage: 100 / 1.0s = 100 TPS, 100 / 1.2s = 83 E2E.
		// TTFT is the mean of all valid first-token latencies: 200 / 3 ≈ 67ms → 0.1s.
		expect(host.currentStatus).toBe("TPS 100 tok/s · TTFT 0.1s · E2E 83 tok/s");
	});

	test("excludes responses with missing or invalid timing and output tokens", () => {
		const host = new FakeHost();
		host.branch = [
			canonicalResponse(),
			{
				type: "message",
				message: {
					role: "assistant",
					usage: reportedUsage(50),
					stopReason: "stop",
					duration: 1200,
				},
			},
			{
				type: "message",
				message: {
					role: "assistant",
					usage: reportedUsage(50),
					stopReason: "stop",
					ttft: 200,
				},
			},
			assistantResponse({ output: 50, ttft: -50, duration: 1200 }),
			assistantResponse({ output: 50, ttft: 0, duration: 0 }),
			assistantResponse({ output: -10, ttft: 200, duration: 1200 }),
			assistantResponse({ output: Number.NaN, ttft: 200, duration: 1200 }),
			assistantResponse({ output: 50, ttft: Number.NaN, duration: 1200 }),
			assistantResponse({ output: 50, ttft: 200, duration: Number.NaN }),
		];
		const presenter = new SessionSpeedPresenter(host);

		presenter.onSessionStart();

		// TPS/E2E use only the fully valid response: 100 / 1.0s = 100 TPS, 100 / 1.2s = 83 E2E.
		// Valid TTFTs: 200, 200, 0, 200, 200, 200 → mean 166.67ms → 0.2s.
		expect(host.currentStatus).toBe(CANONICAL_STATUS);
	});

	test("ignores non-assistant messages and side-call journal entries", () => {
		const host = new FakeHost();
		host.branch = [
			canonicalResponse(),
			{
				type: "message",
				message: {
					role: "user",
					usage: reportedUsage(50),
					stopReason: "stop",
					duration: 1000,
					ttft: 0,
				},
			},
			{
				type: "message",
				message: {
					role: "toolResult",
					usage: reportedUsage(50),
					stopReason: "stop",
					duration: 1000,
					ttft: 0,
				},
			},
			// Side calls are journaled as model_usage entries, not conversation messages.
			{
				type: "model_usage",
				purpose: "title",
				usage: reportedUsage(50),
				stopReason: "stop",
				duration: 1000,
				ttft: 0,
			},
			{
				type: "model_usage",
				purpose: "branch-summary",
				usage: reportedUsage(50),
				stopReason: "stop",
				duration: 1000,
				ttft: 0,
			},
			{ type: "compaction", summary: "compacted" },
			{ type: "branch_summary", summary: "branch summary" },
			{ type: "custom_message", customType: "side-call", content: "ignored" },
			{ type: "title_change", title: "Ignored title" },
			{ type: "reset_boundary" },
		];
		const presenter = new SessionSpeedPresenter(host);

		presenter.onSessionStart();

		expect(host.currentStatus).toBe(CANONICAL_STATUS);
	});

	test("includes aborted responses that reported valid usage and timing", () => {
		const host = new FakeHost();
		host.branch = [canonicalResponse({ stopReason: "aborted" })];
		const presenter = new SessionSpeedPresenter(host);

		presenter.onSessionStart();

		expect(host.currentStatus).toBe(CANONICAL_STATUS);
	});

	test("includes an aborted response without reported usage in TTFT only", () => {
		const host = new FakeHost();
		host.branch = [
			canonicalResponse(),
			assistantResponse({
				output: 0,
				ttft: 400,
				duration: 1000,
				stopReason: "aborted",
				usage: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, totalTokens: 0 },
			}),
		];
		const presenter = new SessionSpeedPresenter(host);

		presenter.onSessionStart();

		// TTFT mean: (200 + 400) / 2 = 300ms → 0.3s. TPS/E2E only from the first response.
		expect(host.currentStatus).toBe("TPS 100 tok/s · TTFT 0.3s · E2E 83 tok/s");
	});

	test("publishes TPS — when total decode time is not positive, while TTFT and E2E remain available", () => {
		const host = new FakeHost();
		host.branch = [
			assistantResponse({ output: 100, ttft: 500, duration: 500 }),
			assistantResponse({ output: 100, ttft: 700, duration: 500 }),
		];
		const presenter = new SessionSpeedPresenter(host);

		presenter.onSessionStart();

		// Both samples have zero decode time, but TTFT mean is 600ms and E2E is 200 / 1.0s.
		expect(host.currentStatus).toBe("TPS — · TTFT 0.6s · E2E 200 tok/s");
	});

	test("updates only when an assistant response settles, leaving the last settled value during streaming", () => {
		const host = new FakeHost();
		host.branch = [canonicalResponse()];
		const presenter = new SessionSpeedPresenter(host);

		presenter.onSessionStart();
		expect(host.currentStatus).toBe(CANONICAL_STATUS);
		expect(host.statuses).toHaveLength(1);

		// The next response is still streaming (or has just appeared on the branch);
		// no settled event has arrived, so nothing is republished.
		host.branch = [
			canonicalResponse(),
			assistantResponse({ output: 100, ttft: 200, duration: 2200 }),
		];
		expect(host.currentStatus).toBe(CANONICAL_STATUS);
		expect(host.statuses).toHaveLength(1);

		// Non-assistant message_end events do not trigger a recompute.
		presenter.onMessageEnd({ role: "user" });
		expect(host.currentStatus).toBe(CANONICAL_STATUS);
		expect(host.statuses).toHaveLength(1);

		// Once the assistant response settles, the weighted value updates:
		// 200 tokens / 3.0s decode = 66.666… TPS → 67;
		// 200 tokens / 3.4s full duration = 58.823… E2E → 59.
		presenter.onMessageEnd({ role: "assistant" });
		expect(host.currentStatus).toBe("TPS 67 tok/s · TTFT 0.2s · E2E 59 tok/s");
		expect(host.statuses).toHaveLength(2);
	});

	test("includes a settled Assistant Response that is not yet in the host branch snapshot, without double-counting", () => {
		const host = new FakeHost();
		const first = canonicalResponse();
		const settled = assistantResponse({ output: 100, ttft: 200, duration: 2200 });
		host.branch = [first];
		const presenter = new SessionSpeedPresenter(host);

		presenter.onSessionStart();
		expect(host.currentStatus).toBe(CANONICAL_STATUS);

		// omp emits message_end before the session manager appends the message to the branch.
		presenter.onMessageEnd(settled.message);
		expect(host.currentStatus).toBe("TPS 67 tok/s · TTFT 0.2s · E2E 59 tok/s");

		// Once the branch includes the same response, the next settle does not count it twice.
		host.branch = [first, settled];
		presenter.onMessageEnd(settled.message);
		expect(host.currentStatus).toBe("TPS 67 tok/s · TTFT 0.2s · E2E 59 tok/s");
	});

	test("warns once when composer.bar lacks status and still publishes the status", () => {
		const host = new FakeHost();
		host.composerBarHasStatus = false;
		host.branch = [canonicalResponse()];
		const presenter = new SessionSpeedPresenter(host);

		presenter.onSessionStart();

		expect(host.warnings).toHaveLength(1);
		expect(host.warnings[0]).toContain("composer.bar");
		expect(host.warnings[0]).toContain("status");
		expect(host.warnings[0]).toContain("low-priority fallback");
		expect(host.warnings[0]).toContain("dropped first");
		expect(host.warnings[0]).toContain("narrow");
		expect(host.currentStatus).toBe(CANONICAL_STATUS);

		presenter.onMessageEnd({ role: "assistant" });
		presenter.onSessionStart();

		expect(host.warnings).toHaveLength(1);
		expect(host.composerBarChecks).toBe(1);
	});

	test("does not warn when composer.bar already includes status", () => {
		const host = new FakeHost();
		host.composerBarHasStatus = true;
		const presenter = new SessionSpeedPresenter(host);

		presenter.onSessionStart();

		expect(host.warnings).toEqual([]);
		expect(host.currentStatus).toBe("TPS — · TTFT — · E2E —");
	});

	test("does nothing when running in a subagent extension runner", () => {
		const host = new FakeHost();
		host.mainRunner = false;
		host.composerBarHasStatus = false;
		host.branch = [canonicalResponse()];
		const presenter = new SessionSpeedPresenter(host);

		presenter.onSessionStart();
		presenter.onMessageEnd({ role: "assistant" });
		presenter.onSessionChanged();
		presenter.onSessionShutdown();
		presenter.onAgentViewChanged("sub-1");
		presenter.onAgentRegistryChanged();
		presenter.onSpeedCommand("");
		presenter.onSpeedCommand("tps");
		presenter.onSpeedCommand("invalid");

		expect(host.statuses).toEqual([]);
		expect(host.warnings).toEqual([]);
		expect(host.composerBarChecks).toBe(0);
		expect(host.subagentLookups).toEqual([]);
		expect(host.readDisplayModeCount).toBe(0);
		expect(host.saveRequests).toEqual([]);
	});

	test("shows the focused Subagent View's own complete metrics from its active branch only", () => {
		const host = new FakeHost();
		host.branch = [assistantResponse({ output: 300, ttft: 100, duration: 700 })];
		host.subagents.set(
			"sub-1",
			new FakeSubagentSession([
				canonicalResponse(),
				assistantResponse({ output: 20, ttft: 400, duration: 900 }),
			]),
		);
		host.subagents.set(
			"sub-1-child",
			new FakeSubagentSession([assistantResponse({ output: 999, ttft: 900, duration: 1900 })]),
		);
		host.subagents.set("sub-2", new FakeSubagentSession([assistantResponse({ output: 50, ttft: 300, duration: 1300 })]));
		const presenter = new SessionSpeedPresenter(host);

		presenter.onSessionStart();
		presenter.onAgentViewChanged("sub-1");

		// Only sub-1's own active branch counts:
		// 120 tokens / 1.5s decode = 80 TPS; TTFT (200 + 400) / 2 = 300ms → 0.3s;
		// E2E 120 / 2.1s = 57.142… → 57.
		expect(host.currentStatus).toBe("TPS 80 tok/s · TTFT 0.3s · E2E 57 tok/s");
	});

	test("updates on settled Assistant Responses in the focused subagent and ignores streaming events", () => {
		const host = new FakeHost();
		const session = new FakeSubagentSession([canonicalResponse()]);
		host.subagents.set("sub-1", session);
		const presenter = new SessionSpeedPresenter(host);

		presenter.onSessionStart();
		presenter.onAgentViewChanged("sub-1");
		expect(host.currentStatus).toBe(CANONICAL_STATUS);
		expect(session.subscribeCount).toBe(1);
		expect(session.listeners.size).toBe(1);
		const publishedBeforeStreaming = host.statuses.length;

		// A streaming update arrives while the next response is still incomplete.
		session.branch = [
			canonicalResponse(),
			assistantResponse({ output: 20, ttft: 400, duration: 900 }),
		];
		session.emit({ type: "message_update", message: { role: "assistant" } });
		expect(host.currentStatus).toBe(CANONICAL_STATUS);
		expect(host.statuses).toHaveLength(publishedBeforeStreaming);

		// Non-assistant settled messages do not trigger a recompute either.
		session.emit({ type: "message_end", message: { role: "user" } });
		expect(host.currentStatus).toBe(CANONICAL_STATUS);
		expect(host.statuses).toHaveLength(publishedBeforeStreaming);

		// Once the assistant response settles, the subagent status updates.
		session.emit({ type: "message_end", message: { role: "assistant" } });
		expect(host.currentStatus).toBe("TPS 80 tok/s · TTFT 0.3s · E2E 57 tok/s");
		expect(host.statuses).toHaveLength(publishedBeforeStreaming + 1);
	});

	test("includes a settled Assistant Response not yet in the subagent branch snapshot, without double-counting", () => {
		const host = new FakeHost();
		const first = canonicalResponse();
		const settled = assistantResponse({ output: 20, ttft: 400, duration: 900 });
		const session = new FakeSubagentSession([first]);
		host.subagents.set("sub-1", session);
		const presenter = new SessionSpeedPresenter(host);

		presenter.onSessionStart();
		presenter.onAgentViewChanged("sub-1");
		expect(host.currentStatus).toBe(CANONICAL_STATUS);

		// Subagent session events also arrive before the subagent branch includes the message.
		session.emit({ type: "message_end", message: settled.message });
		expect(host.currentStatus).toBe("TPS 80 tok/s · TTFT 0.3s · E2E 57 tok/s");

		session.branch = [first, settled];
		session.emit({ type: "message_end", message: settled.message });
		expect(host.currentStatus).toBe("TPS 80 tok/s · TTFT 0.3s · E2E 57 tok/s");
	});

	test("suppresses main-session events while focused and republishes main immediately on return", () => {
		const host = new FakeHost();
		host.branch = [assistantResponse({ output: 300, ttft: 100, duration: 700 })];
		const session = new FakeSubagentSession([canonicalResponse()]);
		host.subagents.set("sub-1", session);
		const presenter = new SessionSpeedPresenter(host);

		presenter.onSessionStart();
		presenter.onAgentViewChanged("sub-1");
		expect(host.currentStatus).toBe(CANONICAL_STATUS);
		const publishedWhileFocused = host.statuses.length;

		// Main-session events keep arriving while the subagent view is shown.
		host.branch = [assistantResponse({ output: 50, ttft: 300, duration: 1300 })];
		presenter.onMessageEnd({ role: "assistant" });
		presenter.onSessionChanged();
		expect(host.currentStatus).toBe(CANONICAL_STATUS);
		expect(host.statuses).toHaveLength(publishedWhileFocused);

		// Returning to the main session releases the subscription and recomputes immediately.
		presenter.onAgentViewChanged(undefined);
		expect(session.unsubscribeCount).toBe(1);
		expect(session.listeners.size).toBe(0);
		expect(host.currentStatus).toBe("TPS 50 tok/s · TTFT 0.3s · E2E 38 tok/s");

		// Late events on the old subscription cannot overwrite the main status.
		session.emit({ type: "message_end", message: { role: "assistant" } });
		expect(host.currentStatus).toBe("TPS 50 tok/s · TTFT 0.3s · E2E 38 tok/s");
	});

	test("switching focus releases the previous subagent subscription and publishes the new subagent", () => {
		const host = new FakeHost();
		const first = new FakeSubagentSession([canonicalResponse()]);
		const second = new FakeSubagentSession([assistantResponse({ output: 50, ttft: 300, duration: 1300 })]);
		host.subagents.set("sub-1", first);
		host.subagents.set("sub-2", second);
		const presenter = new SessionSpeedPresenter(host);

		presenter.onSessionStart();
		presenter.onAgentViewChanged("sub-1");
		expect(host.currentStatus).toBe(CANONICAL_STATUS);
		expect(first.subscribeCount).toBe(1);
		expect(first.listeners.size).toBe(1);

		presenter.onAgentViewChanged("sub-2");
		expect(first.unsubscribeCount).toBe(1);
		expect(first.listeners.size).toBe(0);
		expect(second.subscribeCount).toBe(1);
		expect(second.listeners.size).toBe(1);
		expect(host.currentStatus).toBe("TPS 50 tok/s · TTFT 0.3s · E2E 38 tok/s");

		// A late event from the old subagent is ignored.
		first.branch = [assistantResponse({ output: 999, ttft: 100, duration: 500 })];
		first.emit({ type: "message_end", message: { role: "assistant" } });
		expect(host.currentStatus).toBe("TPS 50 tok/s · TTFT 0.3s · E2E 38 tok/s");

		// The new subagent updates normally.
		second.branch = [
			assistantResponse({ output: 50, ttft: 300, duration: 1300 }),
			assistantResponse({ output: 100, ttft: 300, duration: 1300 }),
		];
		second.emit({ type: "message_end", message: { role: "assistant" } });
		// 150 tokens / 2.0s decode = 75 TPS; TTFT 0.3s; E2E 150 / 2.6s = 57.692… → 58.
		expect(host.currentStatus).toBe("TPS 75 tok/s · TTFT 0.3s · E2E 58 tok/s");
	});

	test("session shutdown while focused releases the subagent subscription and clears the status", () => {
		const host = new FakeHost();
		const session = new FakeSubagentSession([canonicalResponse()]);
		host.subagents.set("sub-1", session);
		const presenter = new SessionSpeedPresenter(host);

		presenter.onSessionStart();
		presenter.onAgentViewChanged("sub-1");
		expect(host.currentStatus).toBe(CANONICAL_STATUS);

		presenter.onSessionShutdown();

		expect(session.unsubscribeCount).toBe(1);
		expect(session.listeners.size).toBe(0);
		expect(host.currentStatus).toBeUndefined();
	});

	test("shows placeholders for a focused subagent without a live session and retries on a registry update", () => {
		const host = new FakeHost();
		host.branch = [assistantResponse({ output: 300, ttft: 100, duration: 700 })];
		const presenter = new SessionSpeedPresenter(host);

		presenter.onSessionStart();
		presenter.onAgentViewChanged("parked-sub");

		expect(host.subagentLookups).toEqual(["parked-sub"]);
		expect(host.currentStatus).toBe("TPS — · TTFT — · E2E —");
		expect(host.statuses).toHaveLength(2);

		// The subagent is revived and its live session restores history from its active branch.
		const revived = new FakeSubagentSession([
			canonicalResponse(),
			{ type: "compaction", summary: "compacted" },
			assistantResponse({ output: 20, ttft: 400, duration: 900 }),
		]);
		host.subagents.set("parked-sub", revived);
		presenter.onAgentRegistryChanged();

		expect(revived.subscribeCount).toBe(1);
		expect(revived.listeners.size).toBe(1);
		expect(host.currentStatus).toBe("TPS 80 tok/s · TTFT 0.3s · E2E 57 tok/s");

		// Further registry updates while already subscribed do not churn the subscription.
		presenter.onAgentRegistryChanged();
		expect(revived.subscribeCount).toBe(1);
		expect(revived.unsubscribeCount).toBe(0);
	});

	test("retries resolving a focused subagent on a later focus update", () => {
		const host = new FakeHost();
		host.branch = [assistantResponse({ output: 300, ttft: 100, duration: 700 })];
		const presenter = new SessionSpeedPresenter(host);

		presenter.onSessionStart();
		presenter.onAgentViewChanged("reviving-sub");
		expect(host.currentStatus).toBe("TPS — · TTFT — · E2E —");

		const session = new FakeSubagentSession([canonicalResponse()]);
		host.subagents.set("reviving-sub", session);
		presenter.onAgentViewChanged("reviving-sub");

		expect(session.subscribeCount).toBe(1);
		expect(host.currentStatus).toBe(CANONICAL_STATUS);
	});

	test("clears the published status on session shutdown", () => {
		const host = new FakeHost();
		host.branch = [canonicalResponse()];
		const presenter = new SessionSpeedPresenter(host);

		presenter.onSessionStart();
		expect(host.currentStatus).toBe(CANONICAL_STATUS);

		presenter.onSessionShutdown();

		expect(host.currentStatus).toBeUndefined();
		expect(host.statuses).toEqual([CANONICAL_STATUS, undefined]);
	});

	test("recomputes from the current active branch snapshot, dropping off-branch responses", () => {
		const host = new FakeHost();
		const onBranch = canonicalResponse();
		const offBranch = assistantResponse({ output: 20, ttft: 400, duration: 900 });
		host.branch = [onBranch, offBranch];
		const presenter = new SessionSpeedPresenter(host);

		presenter.onSessionStart();
		// 120 tokens / 1.5s decode = 80 TPS; TTFT (200 + 400) / 2 = 300ms → 0.3s;
		// E2E 120 / 2.1s = 57.142… → 57.
		expect(host.currentStatus).toBe("TPS 80 tok/s · TTFT 0.3s · E2E 57 tok/s");

		// The second response is no longer on the active branch.
		host.branch = [onBranch];
		presenter.onMessageEnd({ role: "assistant" });

		expect(host.currentStatus).toBe(CANONICAL_STATUS);
	});

	test("recomputes status immediately after resuming or switching to another session", () => {
		const host = new FakeHost();
		host.branch = [canonicalResponse()];
		const presenter = new SessionSpeedPresenter(host);

		presenter.onSessionStart();
		expect(host.currentStatus).toBe(CANONICAL_STATUS);

		// Resume another session: 200 tokens over 1.0s decode, 1.4s full duration, 400ms TTFT.
		host.branch = [assistantResponse({ output: 200, ttft: 400, duration: 1400 })];
		presenter.onSessionSwitch();
		expect(host.currentStatus).toBe("TPS 200 tok/s · TTFT 0.4s · E2E 143 tok/s");

		// Switch to a session with a different active branch.
		host.branch = [assistantResponse({ output: 50, ttft: 300, duration: 1300 })];
		presenter.onSessionSwitch();
		expect(host.currentStatus).toBe("TPS 50 tok/s · TTFT 0.3s · E2E 38 tok/s");

		// Switching to a new empty session shows placeholders instead of stale numbers.
		host.branch = [];
		presenter.onSessionSwitch();
		expect(host.currentStatus).toBe("TPS — · TTFT — · E2E —");
	});

	test("recomputes after branching and drops the off-branch response that was switched away from", () => {
		const host = new FakeHost();
		const first = canonicalResponse();
		const offBranch = assistantResponse({ output: 20, ttft: 400, duration: 900 });
		host.branch = [first, offBranch];
		const presenter = new SessionSpeedPresenter(host);

		presenter.onSessionStart();
		// 120 tokens / 1.5s decode = 80 TPS; TTFT (200 + 400) / 2 = 300ms → 0.3s;
		// E2E 120 / 2.1s = 57.142… → 57.
		expect(host.currentStatus).toBe("TPS 80 tok/s · TTFT 0.3s · E2E 57 tok/s");

		// Branch to a different path: only `first` and the new response remain active.
		host.branch = [first, assistantResponse({ output: 200, ttft: 400, duration: 1400 })];
		presenter.onSessionChanged();
		// 300 tokens / 2.0s decode = 150 TPS; TTFT 300ms → 0.3s; E2E 300 / 2.6s = 115.384… → 115.
		expect(host.currentStatus).toBe("TPS 150 tok/s · TTFT 0.3s · E2E 115 tok/s");
	});

	test("recomputes after session tree navigation and drops rewound off-branch responses", () => {
		const host = new FakeHost();
		const first = canonicalResponse();
		const second = assistantResponse({ output: 200, ttft: 400, duration: 1400 });
		const third = assistantResponse({ output: 50, ttft: 300, duration: 1300 });
		host.branch = [first, second, third];
		const presenter = new SessionSpeedPresenter(host);

		presenter.onSessionStart();
		// 350 tokens / 3.0s decode = 116.666… → 117; TTFT 300ms → 0.3s;
		// E2E 350 / 3.9s = 89.743… → 90.
		expect(host.currentStatus).toBe("TPS 117 tok/s · TTFT 0.3s · E2E 90 tok/s");

		// Navigate the tree to an earlier leaf: the third response is no longer on the active branch.
		host.branch = [first, second];
		presenter.onSessionChanged();
		expect(host.currentStatus).toBe("TPS 150 tok/s · TTFT 0.3s · E2E 115 tok/s");
	});

	test("keeps assistant responses before /clear in the active branch statistics", () => {
		const host = new FakeHost();
		const beforeClear = canonicalResponse();
		host.branch = [beforeClear];
		const presenter = new SessionSpeedPresenter(host);

		presenter.onSessionStart();
		expect(host.currentStatus).toBe(CANONICAL_STATUS);

		// /clear appends a reset boundary; history before it remains an ancestor on the branch.
		host.branch = [beforeClear, { type: "reset_boundary" }];
		presenter.onSessionChanged();
		expect(host.currentStatus).toBe(CANONICAL_STATUS);

		// A new response after /clear accumulates with the retained history.
		host.branch = [
			beforeClear,
			{ type: "reset_boundary" },
			assistantResponse({ output: 60, ttft: 400, duration: 1400 }),
		];
		presenter.onMessageEnd({ role: "assistant" });
		// 160 tokens / 2.0s decode = 80 TPS; TTFT 300ms → 0.3s; E2E 160 / 2.6s = 61.538… → 62.
		expect(host.currentStatus).toBe("TPS 80 tok/s · TTFT 0.3s · E2E 62 tok/s");
	});

	test("keeps assistant responses before compaction in the active branch statistics", () => {
		const host = new FakeHost();
		const beforeCompaction = canonicalResponse();
		host.branch = [beforeCompaction];
		const presenter = new SessionSpeedPresenter(host);

		presenter.onSessionStart();
		expect(host.currentStatus).toBe(CANONICAL_STATUS);

		// Compaction appends a compaction entry; prior assistant responses remain on the branch.
		host.branch = [
			beforeCompaction,
			{ type: "compaction", summary: "compacted" },
			assistantResponse({ output: 80, ttft: 400, duration: 1400 }),
		];
		presenter.onSessionChanged();
		// 180 tokens / 2.0s decode = 90 TPS; TTFT 300ms → 0.3s; E2E 180 / 2.6s = 69.230… → 69.
		expect(host.currentStatus).toBe("TPS 90 tok/s · TTFT 0.3s · E2E 69 tok/s");
	});

	test("computes Session TTFT across all non-error responses with valid ttft, even without usage or duration", () => {
		const host = new FakeHost();
		host.branch = [
			canonicalResponse(),
			// Valid ttft, no usage and no duration.
			{
				type: "message",
				message: { role: "assistant", stopReason: "stop", ttft: 400 },
			},
			// Valid ttft and reported usage, but no duration.
			{
				type: "message",
				message: {
					role: "assistant",
					stopReason: "stop",
					ttft: 600,
					usage: reportedUsage(50, 10),
				},
			},
		];
		const presenter = new SessionSpeedPresenter(host);

		presenter.onSessionStart();

		// TTFT mean: (200 + 400 + 600) / 3 = 400ms → 0.4s.
		// TPS/E2E use only the fully valid first response: 100 / 1.0s, 100 / 1.2s.
		expect(host.currentStatus).toBe("TPS 100 tok/s · TTFT 0.4s · E2E 83 tok/s");
	});

	test("includes responses with reported usage but zero output tokens in the TPS and E2E sample set", () => {
		const host = new FakeHost();
		host.branch = [
			canonicalResponse(),
			assistantResponse({
				output: 0,
				ttft: 200,
				duration: 2200,
				usage: reportedUsage(0),
			}),
		];
		const presenter = new SessionSpeedPresenter(host);

		presenter.onSessionStart();

		// 100 tokens / 3.0s decode = 33.333… → 33; 100 / 3.4s full duration = 29.411… → 29.
		expect(host.currentStatus).toBe("TPS 33 tok/s · TTFT 0.2s · E2E 29 tok/s");
	});

	test("renders each missing metric individually as a placeholder", () => {
		const host = new FakeHost();
		host.branch = [
			// Valid TTFT only: no usage and no duration, so TPS and E2E are unavailable.
			{ type: "message", message: { role: "assistant", stopReason: "stop", ttft: 400 } },
		];
		const presenter = new SessionSpeedPresenter(host);

		presenter.onSessionStart();

		expect(host.currentStatus).toBe("TPS — · TTFT 0.4s · E2E —");
	});

	test("formats TPS and E2E below 10 with one decimal", () => {
		const host = new FakeHost();
		host.branch = [assistantResponse({ output: 5, ttft: 200, duration: 1200 })];
		const presenter = new SessionSpeedPresenter(host);

		presenter.onSessionStart();

		// TPS: 5 / 1.0s = 5.0; E2E: 5 / 1.2s = 4.166… → 4.2.
		expect(host.currentStatus).toBe("TPS 5.0 tok/s · TTFT 0.2s · E2E 4.2 tok/s");
	});

	test("formats TPS and E2E at 10 or above as rounded whole numbers", () => {
		const host = new FakeHost();
		host.branch = [assistantResponse({ output: 100, ttft: 200, duration: 1300 })];
		const presenter = new SessionSpeedPresenter(host);

		presenter.onSessionStart();

		// TPS: 100 / 1.1s = 90.909… → 91; E2E: 100 / 1.3s = 76.923… → 77.
		expect(host.currentStatus).toBe("TPS 91 tok/s · TTFT 0.2s · E2E 77 tok/s");
	});

	test("formats exactly 10 as a whole number, not with a decimal", () => {
		const host = new FakeHost();
		host.branch = [assistantResponse({ output: 10, ttft: 0, duration: 1000 })];
		const presenter = new SessionSpeedPresenter(host);

		presenter.onSessionStart();

		expect(host.currentStatus).toBe("TPS 10 tok/s · TTFT 0.0s · E2E 10 tok/s");
	});

	test("formats TTFT below 60 seconds with one decimal and an s suffix", () => {
		const host = new FakeHost();
		host.branch = [assistantResponse({ output: 10, ttft: 59900, duration: 60000 })];
		const presenter = new SessionSpeedPresenter(host);

		presenter.onSessionStart();

		// TPS: 10 / 0.1s decode = 100; E2E: 10 / 60s = 0.166… → 0.2.
		expect(host.currentStatus).toBe("TPS 100 tok/s · TTFT 59.9s · E2E 0.2 tok/s");
	});

	test("formats TTFT at or above 60 seconds as XmYs", () => {
		const cases = [
			// 60000ms → 1m0s; TPS 100 / 6s = 16.666… → 17; E2E 100 / 66s = 1.515… → 1.5.
			{ ttft: 60000, duration: 66000, expected: "TPS 17 tok/s · TTFT 1m0s · E2E 1.5 tok/s" },
			// 65000ms → 1m5s; TPS 100 / 1s = 100; E2E 100 / 66s = 1.515… → 1.5.
			{ ttft: 65000, duration: 66000, expected: "TPS 100 tok/s · TTFT 1m5s · E2E 1.5 tok/s" },
			// 125000ms → 2m5s; TPS 100 / 1s = 100; E2E 100 / 126s = 0.793… → 0.8.
			{ ttft: 125000, duration: 126000, expected: "TPS 100 tok/s · TTFT 2m5s · E2E 0.8 tok/s" },
			// 60500ms rounds to 61 whole seconds → 1m1s; E2E 100 / 61.5s = 1.626… → 1.6.
			{ ttft: 60500, duration: 61500, expected: "TPS 100 tok/s · TTFT 1m1s · E2E 1.6 tok/s" },
		];

		for (const { ttft, duration, expected } of cases) {
			const host = new FakeHost();
			host.branch = [assistantResponse({ output: 100, ttft, duration })];
			const presenter = new SessionSpeedPresenter(host);

			presenter.onSessionStart();

			expect(host.currentStatus).toBe(expected);
		}
	});

	test("cycles Display Mode with bare /speed through all, tps, ttft, e2e, and back to all", () => {
		const host = new FakeHost();
		host.branch = [canonicalResponse()];
		const presenter = new SessionSpeedPresenter(host);

		presenter.onSessionStart();
		expect(host.currentStatus).toBe(CANONICAL_STATUS);

		presenter.onSpeedCommand("");
		expect(host.currentStatus).toBe("TPS 100 tok/s");

		presenter.onSpeedCommand("");
		expect(host.currentStatus).toBe("TTFT 0.2s");

		presenter.onSpeedCommand("");
		expect(host.currentStatus).toBe("E2E 83 tok/s");

		presenter.onSpeedCommand("");
		expect(host.currentStatus).toBe(CANONICAL_STATUS);

		expect(host.statuses).toHaveLength(5);
		expect(host.warnings).toEqual([]);
		expect(host.saveRequests).toEqual(["tps", "ttft", "e2e", "all"]);
	});

	test("selects each Display Mode directly with /speed all|tps|ttft|e2e", () => {
		const host = new FakeHost();
		host.branch = [canonicalResponse()];
		const presenter = new SessionSpeedPresenter(host);

		presenter.onSessionStart();

		presenter.onSpeedCommand("ttft");
		expect(host.currentStatus).toBe("TTFT 0.2s");

		presenter.onSpeedCommand("e2e");
		expect(host.currentStatus).toBe("E2E 83 tok/s");

		presenter.onSpeedCommand("tps");
		expect(host.currentStatus).toBe("TPS 100 tok/s");

		presenter.onSpeedCommand("all");
		expect(host.currentStatus).toBe(CANONICAL_STATUS);
		expect(host.warnings).toEqual([]);
		expect(host.saveRequests).toEqual(["ttft", "e2e", "tps", "all"]);
	});

	test("trims /speed arguments and matches Display Mode values case-insensitively", () => {
		const host = new FakeHost();
		host.branch = [canonicalResponse()];
		const presenter = new SessionSpeedPresenter(host);

		presenter.onSessionStart();

		presenter.onSpeedCommand("  TPS \n");
		expect(host.currentStatus).toBe("TPS 100 tok/s");

		presenter.onSpeedCommand("\tTTFT");
		expect(host.currentStatus).toBe("TTFT 0.2s");

		presenter.onSpeedCommand("  e2E  ");
		expect(host.currentStatus).toBe("E2E 83 tok/s");

		presenter.onSpeedCommand(" ALL ");
		expect(host.currentStatus).toBe(CANONICAL_STATUS);

		// Whitespace-only input is a bare /speed command, so it cycles.
		presenter.onSpeedCommand("   ");
		expect(host.currentStatus).toBe("TPS 100 tok/s");
		expect(host.warnings).toEqual([]);
	});

	test("warns on unknown or extra /speed arguments without changing Display Mode or republishing status", () => {
		const host = new FakeHost();
		host.branch = [canonicalResponse()];
		const presenter = new SessionSpeedPresenter(host);

		presenter.onSessionStart();
		expect(host.statuses).toHaveLength(1);
		expect(host.readDisplayModeCount).toBe(1);

		presenter.onSpeedCommand("bogus");
		expect(host.warnings).toHaveLength(1);
		expect(host.warnings[0]).toContain('"bogus"');
		for (const valid of ["all", "tps", "ttft", "e2e"]) {
			expect(host.warnings[0]).toContain(valid);
		}
		expect(host.statuses).toHaveLength(1);
		expect(host.currentStatus).toBe(CANONICAL_STATUS);

		presenter.onSpeedCommand("tps all");
		expect(host.warnings).toHaveLength(2);
		expect(host.warnings[1]).toContain('"tps all"');
		for (const valid of ["all", "tps", "ttft", "e2e"]) {
			expect(host.warnings[1]).toContain(valid);
		}
		expect(host.statuses).toHaveLength(1);
		expect(host.currentStatus).toBe(CANONICAL_STATUS);
		expect(host.saveRequests).toEqual([]);
		expect(host.readDisplayModeCount).toBe(1);

		// The rejected inputs left All selected.
		presenter.onSpeedCommand("");
		expect(host.currentStatus).toBe("TPS 100 tok/s");
		expect(host.saveRequests).toEqual(["tps"]);
	});

	test("renders labeled placeholders in each selectable Display Mode", () => {
		const host = new FakeHost();
		const presenter = new SessionSpeedPresenter(host);

		presenter.onSessionStart();
		expect(host.currentStatus).toBe("TPS — · TTFT — · E2E —");

		presenter.onSpeedCommand("tps");
		expect(host.currentStatus).toBe("TPS —");

		presenter.onSpeedCommand("ttft");
		expect(host.currentStatus).toBe("TTFT —");

		presenter.onSpeedCommand("e2e");
		expect(host.currentStatus).toBe("E2E —");

		// A missing metric remains a labeled placeholder while other metrics are available.
		host.branch = [
			{ type: "message", message: { role: "assistant", stopReason: "stop", ttft: 400 } },
		];
		presenter.onSpeedCommand("tps");
		expect(host.currentStatus).toBe("TPS —");
		presenter.onSpeedCommand("e2e");
		expect(host.currentStatus).toBe("E2E —");
		presenter.onSpeedCommand("ttft");
		expect(host.currentStatus).toBe("TTFT 0.4s");
	});

	test("shares one Display Mode across main and Subagent View and refreshes the focused subagent immediately", () => {
		const host = new FakeHost();
		host.branch = [canonicalResponse()];
		const session = new FakeSubagentSession([
			canonicalResponse(),
			assistantResponse({ output: 20, ttft: 400, duration: 900 }),
		]);
		host.subagents.set("sub-1", session);
		const presenter = new SessionSpeedPresenter(host);

		presenter.onSessionStart();
		expect(host.currentStatus).toBe(CANONICAL_STATUS);
		const mainStatuses = host.statuses.length;

		presenter.onAgentViewChanged("sub-1");
		expect(host.currentStatus).toBe("TPS 80 tok/s · TTFT 0.3s · E2E 57 tok/s");
		expect(session.subscribeCount).toBe(1);
		expect(session.listeners.size).toBe(1);
		const lookupsAfterFocus = host.subagentLookups.length;

		// Switching Display Mode while focused republishes the subagent using the shared Display Mode,
		// without releasing or replacing the subscription or changing focus.
		presenter.onSpeedCommand("tps");
		expect(host.currentStatus).toBe("TPS 80 tok/s");
		expect(session.subscribeCount).toBe(1);
		expect(session.unsubscribeCount).toBe(0);
		expect(session.listeners.size).toBe(1);
		expect(host.subagentLookups).toHaveLength(lookupsAfterFocus);

		presenter.onSpeedCommand("");
		expect(host.currentStatus).toBe("TTFT 0.3s");

		// Live subagent updates continue in the selected Display Mode.
		session.branch = [
			canonicalResponse(),
			assistantResponse({ output: 20, ttft: 400, duration: 900 }),
			assistantResponse({ output: 100, ttft: 400, duration: 1400 }),
		];
		session.emit({ type: "message_end", message: { role: "assistant" } });
		// 220 tokens / 2.5s decode = 88; TTFT (200 + 400 + 400) / 3 ≈ 333ms → 0.3s.
		expect(host.currentStatus).toBe("TTFT 0.3s");
		presenter.onSpeedCommand("tps");
		expect(host.currentStatus).toBe("TPS 88 tok/s");

		// Returning to the main session keeps the selected Display Mode.
		presenter.onAgentViewChanged(undefined);
		expect(session.unsubscribeCount).toBe(1);
		expect(session.listeners.size).toBe(0);
		expect(host.currentStatus).toBe("TPS 100 tok/s");
		expect(host.statuses.length).toBeGreaterThan(mainStatuses);
	});

	test("renders a focused subagent placeholder in the selected Display Mode and keeps it on return", () => {
		const host = new FakeHost();
		const presenter = new SessionSpeedPresenter(host);

		presenter.onSessionStart();
		presenter.onAgentViewChanged("parked-sub");
		expect(host.currentStatus).toBe("TPS — · TTFT — · E2E —");

		presenter.onSpeedCommand("e2e");
		expect(host.currentStatus).toBe("E2E —");

		presenter.onSpeedCommand("ttft");
		expect(host.currentStatus).toBe("TTFT —");

		presenter.onAgentViewChanged(undefined);
		expect(host.currentStatus).toBe("TTFT —");

		host.branch = [canonicalResponse()];
		presenter.onSessionChanged();
		expect(host.currentStatus).toBe("TTFT 0.2s");
	});

	test("loads the persisted Display Mode on activation and defaults to all when none is stored", () => {
		const host = new FakeHost();
		host.branch = [canonicalResponse()];
		host.storedDisplayMode = "ttft";
		const presenter = new SessionSpeedPresenter(host);

		presenter.onSessionStart();
		expect(host.currentStatus).toBe("TTFT 0.2s");
		expect(host.readDisplayModeCount).toBe(1);

		presenter.onSpeedCommand("tps");
		expect(host.currentStatus).toBe("TPS 100 tok/s");

		// A missing or invalid persisted value falls back to All on the next activation.
		host.storedDisplayMode = undefined;
		presenter.onSessionStart();
		expect(host.currentStatus).toBe(CANONICAL_STATUS);
		expect(host.readDisplayModeCount).toBe(2);
	});

	test("loads the persisted Display Mode when a new session opens", () => {
		const host = new FakeHost();
		host.branch = [canonicalResponse()];
		const presenter = new SessionSpeedPresenter(host);

		presenter.onSessionStart();
		presenter.onSpeedCommand("tps");
		expect(host.currentStatus).toBe("TPS 100 tok/s");

		// Another process or a restored profile has a different saved Display Mode.
		host.storedDisplayMode = "e2e";
		presenter.onSessionSwitch();
		expect(host.currentStatus).toBe("E2E 83 tok/s");
		expect(host.readDisplayModeCount).toBe(2);

		// No valid saved value falls back to All on a new session.
		host.storedDisplayMode = undefined;
		presenter.onSessionSwitch();
		expect(host.currentStatus).toBe(CANONICAL_STATUS);
		expect(host.readDisplayModeCount).toBe(3);
	});

	test("keeps the current Display Mode across branch, tree, clear, and compact without reloading", () => {
		const host = new FakeHost();
		host.branch = [canonicalResponse()];
		const presenter = new SessionSpeedPresenter(host);

		presenter.onSessionStart();
		presenter.onSpeedCommand("tps");
		expect(host.currentStatus).toBe("TPS 100 tok/s");

		// If these events reloaded the state file, the externally changed value would win.
		host.storedDisplayMode = "e2e";
		host.branch = [assistantResponse({ output: 50, ttft: 300, duration: 1300 })];
		presenter.onSessionChanged();
		expect(host.currentStatus).toBe("TPS 50 tok/s");

		host.branch = [];
		presenter.onSessionChanged();
		expect(host.currentStatus).toBe("TPS —");

		host.branch = [canonicalResponse()];
		presenter.onSessionChanged();
		expect(host.currentStatus).toBe("TPS 100 tok/s");
		expect(host.readDisplayModeCount).toBe(1);
		expect(host.saveRequests).toEqual(["tps"]);
	});

	test("does not throw or skip the status refresh when saving the Display Mode fails", () => {
		const host = new FakeHost();
		host.branch = [canonicalResponse()];
		host.saveShouldThrow = true;
		const presenter = new SessionSpeedPresenter(host);

		presenter.onSessionStart();
		expect(() => presenter.onSpeedCommand("tps")).not.toThrow();
		expect(host.currentStatus).toBe("TPS 100 tok/s");
		expect(host.saveRequests).toEqual(["tps"]);

		// The in-memory Display Mode remains the selected one after the failed write.
		presenter.onSessionChanged();
		expect(host.currentStatus).toBe("TPS 100 tok/s");
	});

	test("does not throw when saving fails while focused on a Subagent View and preserves the subscription", () => {
		const host = new FakeHost();
		const session = new FakeSubagentSession([canonicalResponse()]);
		host.subagents.set("sub-1", session);
		const presenter = new SessionSpeedPresenter(host);

		presenter.onSessionStart();
		presenter.onAgentViewChanged("sub-1");
		expect(host.currentStatus).toBe(CANONICAL_STATUS);

		host.saveShouldThrow = true;
		expect(() => presenter.onSpeedCommand("e2e")).not.toThrow();
		expect(host.currentStatus).toBe("E2E 83 tok/s");
		expect(session.subscribeCount).toBe(1);
		expect(session.unsubscribeCount).toBe(0);
		expect(session.listeners.size).toBe(1);
	});
});
