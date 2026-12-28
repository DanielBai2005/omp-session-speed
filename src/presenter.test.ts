import { describe, expect, test } from "bun:test";
import {
	SessionSpeedPresenter,
	type BranchEntrySnapshot,
	type SessionSpeedHost,
} from "./presenter";

class FakeHost implements SessionSpeedHost {
	branch: BranchEntrySnapshot[] = [];
	readonly statuses: Array<string | undefined> = [];
	readonly warnings: string[] = [];
	composerBarHasStatus = true;
	mainRunner = true;
	composerBarChecks = 0;

	getBranch(): readonly BranchEntrySnapshot[] {
		return this.branch;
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

	get currentStatus(): string | undefined {
		return this.statuses.at(-1);
	}
}

function assistantResponse(overrides: {
	output?: number;
	reasoningTokens?: number;
	ttft?: number;
	duration?: number;
	stopReason?: string;
	usage?: Record<string, unknown> | undefined;
} = {}): BranchEntrySnapshot {
	const {
		output = 100,
		reasoningTokens,
		ttft = 200,
		duration = 1200,
		stopReason = "stop",
		usage,
	} = overrides;
	return {
		type: "message",
		message: {
			role: "assistant",
			usage:
				usage === undefined
					? {
							input: 50,
							output,
							cacheRead: 0,
							cacheWrite: 0,
							totalTokens: 50 + output,
							...(reasoningTokens === undefined ? {} : { reasoningTokens }),
						}
					: usage,
			stopReason,
			duration,
			ttft,
		},
	};
}

describe("SessionSpeedPresenter", () => {
	test("publishes TPS — on session start when the active branch is empty", () => {
		const host = new FakeHost();
		const presenter = new SessionSpeedPresenter(host);

		presenter.onSessionStart();

		expect(host.currentStatus).toBe("TPS —");
	});

	test("computes Session TPS from one assistant response, including reasoning tokens in output", () => {
		const host = new FakeHost();
		host.branch = [assistantResponse({ output: 100, reasoningTokens: 40, ttft: 200, duration: 1200 })];
		const presenter = new SessionSpeedPresenter(host);

		presenter.onSessionStart();

		// 100 output tokens (reasoning included) over 1200 - 200 = 1000ms of decode time.
		expect(host.currentStatus).toBe("TPS 100 tok/s");
	});

	test("aggregates Session TPS by token-weighted decode time, not by averaging per-response TPS", () => {
		const host = new FakeHost();
		host.branch = [
			// 100 tokens over 1000ms decode = 100 tok/s.
			assistantResponse({ output: 100, ttft: 200, duration: 1200 }),
			// 20 tokens over 400ms decode = 50 tok/s.
			assistantResponse({ output: 20, ttft: 100, duration: 500 }),
		];
		const presenter = new SessionSpeedPresenter(host);

		presenter.onSessionStart();

		// 120 tokens / 1.4s = 85.714… tok/s → 86. An arithmetic mean would be 75.
		expect(host.currentStatus).toBe("TPS 86 tok/s");
	});

	test("excludes responses with stopReason error", () => {
		const host = new FakeHost();
		host.branch = [
			assistantResponse({ output: 100, ttft: 200, duration: 1200, stopReason: "error" }),
			assistantResponse({ output: 20, ttft: 100, duration: 500, stopReason: "stop" }),
		];
		const presenter = new SessionSpeedPresenter(host);

		presenter.onSessionStart();

		// Only the non-error response counts: 20 tokens / 0.4s = 50 tok/s.
		expect(host.currentStatus).toBe("TPS 50 tok/s");
	});

	test("excludes responses without reported provider usage", () => {
		const host = new FakeHost();
		host.branch = [
			assistantResponse({ output: 100, ttft: 200, duration: 1200 }),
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

		// Only the response with reported usage counts: 100 tokens / 1.0s = 100 tok/s.
		expect(host.currentStatus).toBe("TPS 100 tok/s");
	});

	test("excludes responses with missing or invalid timing and output tokens", () => {
		const host = new FakeHost();
		host.branch = [
			assistantResponse({ output: 100, ttft: 200, duration: 1200 }),
			{
				type: "message",
				message: {
					role: "assistant",
					usage: { input: 50, output: 50, cacheRead: 0, cacheWrite: 0, totalTokens: 100 },
					stopReason: "stop",
					duration: 1200,
				},
			},
			{
				type: "message",
				message: {
					role: "assistant",
					usage: { input: 50, output: 50, cacheRead: 0, cacheWrite: 0, totalTokens: 100 },
					stopReason: "stop",
					ttft: 200,
				},
			},
			assistantResponse({ output: 50, ttft: -50, duration: 1200 }),
			assistantResponse({ output: 50, ttft: 0, duration: 0 }),
			assistantResponse({ output: -10, ttft: 200, duration: 1200 }),
			assistantResponse({ output: Number.NaN, ttft: 200, duration: 1200 }),
		];
		const presenter = new SessionSpeedPresenter(host);

		presenter.onSessionStart();

		expect(host.currentStatus).toBe("TPS 100 tok/s");
	});

	test("ignores non-assistant messages and side-call journal entries", () => {
		const host = new FakeHost();
		host.branch = [
			assistantResponse({ output: 100, ttft: 200, duration: 1200 }),
			{
				type: "message",
				message: {
					role: "user",
					usage: { input: 50, output: 50, cacheRead: 0, cacheWrite: 0, totalTokens: 100 },
					stopReason: "stop",
					duration: 1000,
					ttft: 0,
				},
			},
			{
				type: "message",
				message: {
					role: "toolResult",
					usage: { input: 50, output: 50, cacheRead: 0, cacheWrite: 0, totalTokens: 100 },
					stopReason: "stop",
					duration: 1000,
					ttft: 0,
				},
			},
			// Side calls are journaled as model_usage entries, not conversation messages.
			{
				type: "model_usage",
				purpose: "title",
				usage: { input: 50, output: 50, cacheRead: 0, cacheWrite: 0, totalTokens: 100 },
				stopReason: "stop",
				duration: 1000,
				ttft: 0,
			},
			{
				type: "model_usage",
				purpose: "branch-summary",
				usage: { input: 50, output: 50, cacheRead: 0, cacheWrite: 0, totalTokens: 100 },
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

		expect(host.currentStatus).toBe("TPS 100 tok/s");
	});

	test("includes aborted responses that reported valid usage and timing", () => {
		const host = new FakeHost();
		host.branch = [assistantResponse({ output: 100, ttft: 200, duration: 1200, stopReason: "aborted" })];
		const presenter = new SessionSpeedPresenter(host);

		presenter.onSessionStart();

		expect(host.currentStatus).toBe("TPS 100 tok/s");
	});

	test("publishes TPS — when no response has positive decode time", () => {
		const host = new FakeHost();
		host.branch = [
			assistantResponse({ output: 100, ttft: 500, duration: 500 }),
			assistantResponse({ output: 100, ttft: 600, duration: 500 }),
		];
		const presenter = new SessionSpeedPresenter(host);

		presenter.onSessionStart();

		expect(host.currentStatus).toBe("TPS —");
	});

	test("updates only when an assistant response settles, leaving the last settled value during streaming", () => {
		const host = new FakeHost();
		host.branch = [assistantResponse({ output: 100, ttft: 200, duration: 1200 })];
		const presenter = new SessionSpeedPresenter(host);

		presenter.onSessionStart();
		expect(host.currentStatus).toBe("TPS 100 tok/s");
		expect(host.statuses).toHaveLength(1);

		// The next response is still streaming (or has just appeared on the branch);
		// no settled event has arrived, so nothing is republished.
		host.branch = [
			assistantResponse({ output: 100, ttft: 200, duration: 1200 }),
			assistantResponse({ output: 100, ttft: 200, duration: 2200 }),
		];
		expect(host.currentStatus).toBe("TPS 100 tok/s");
		expect(host.statuses).toHaveLength(1);

		// Non-assistant message_end events do not trigger a recompute.
		presenter.onMessageEnd({ role: "user" });
		expect(host.currentStatus).toBe("TPS 100 tok/s");
		expect(host.statuses).toHaveLength(1);

		// Once the assistant response settles, the weighted value updates:
		// 200 tokens / 3.0s decode = 66.666… tok/s → 67.
		presenter.onMessageEnd({ role: "assistant" });
		expect(host.currentStatus).toBe("TPS 67 tok/s");
		expect(host.statuses).toHaveLength(2);
	});

	test("warns once when composer.bar lacks status and still publishes the status", () => {
		const host = new FakeHost();
		host.composerBarHasStatus = false;
		host.branch = [assistantResponse({ output: 100, ttft: 200, duration: 1200 })];
		const presenter = new SessionSpeedPresenter(host);

		presenter.onSessionStart();

		expect(host.warnings).toHaveLength(1);
		expect(host.warnings[0]).toContain("composer.bar");
		expect(host.warnings[0]).toContain("status");
		expect(host.currentStatus).toBe("TPS 100 tok/s");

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
		expect(host.currentStatus).toBe("TPS —");
	});

	test("does nothing when running in a subagent extension runner", () => {
		const host = new FakeHost();
		host.mainRunner = false;
		host.composerBarHasStatus = false;
		host.branch = [assistantResponse({ output: 100, ttft: 200, duration: 1200 })];
		const presenter = new SessionSpeedPresenter(host);

		presenter.onSessionStart();
		presenter.onMessageEnd({ role: "assistant" });
		presenter.onSessionShutdown();

		expect(host.statuses).toEqual([]);
		expect(host.warnings).toEqual([]);
		expect(host.composerBarChecks).toBe(0);
	});

	test("clears the published status on session shutdown", () => {
		const host = new FakeHost();
		host.branch = [assistantResponse({ output: 100, ttft: 200, duration: 1200 })];
		const presenter = new SessionSpeedPresenter(host);

		presenter.onSessionStart();
		expect(host.currentStatus).toBe("TPS 100 tok/s");

		presenter.onSessionShutdown();

		expect(host.currentStatus).toBeUndefined();
		expect(host.statuses).toEqual(["TPS 100 tok/s", undefined]);
	});

	test("recomputes from the current active branch snapshot, dropping off-branch responses", () => {
		const host = new FakeHost();
		const onBranch = assistantResponse({ output: 100, ttft: 200, duration: 1200 });
		const offBranch = assistantResponse({ output: 20, ttft: 100, duration: 500 });
		host.branch = [onBranch, offBranch];
		const presenter = new SessionSpeedPresenter(host);

		presenter.onSessionStart();
		expect(host.currentStatus).toBe("TPS 86 tok/s");

		// The second response is no longer on the active branch.
		host.branch = [onBranch];
		presenter.onMessageEnd({ role: "assistant" });

		expect(host.currentStatus).toBe("TPS 100 tok/s");
	});
});
