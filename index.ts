import type { ExtensionAPI, ExtensionContext } from "@oh-my-pi/pi-coding-agent";
import { getAgentDir } from "@oh-my-pi/pi-coding-agent";
import { lookup } from "@oh-my-pi/pi-coding-agent/config/registry";
import { AgentRegistry } from "@oh-my-pi/pi-coding-agent/registry/agent-registry";
import { DISPLAY_MODES, normalizeDisplayModeInput, type DisplayMode } from "./src/format";
import { readDisplayModeState, saveDisplayModeState } from "./src/state";
import {
	SessionSpeedPresenter,
	STATUS_KEY,
	type FocusedSubagentSession,
	type SessionSpeedHost,
} from "./src/presenter";

const DISPLAY_MODE_DESCRIPTIONS: Record<DisplayMode, string> = {
	all: "Show all three metrics",
	tps: "Show only Session TPS",
	ttft: "Show only Session TTFT",
	e2e: "Show only End-to-End TPS",
};

/**
 * omp extension entry point for `omp-session-speed`.
 *
 * Registers the events needed to publish settled session throughput and the
 * `/speed` slash command; the calculation and presentation live in the
 * injected presenter.
 */
export default function ompSessionSpeed(pi: ExtensionAPI): void {
	// `transientContext` is set only for the duration of a running action;
	// `storedMainContext` is the last main-runner context kept for async callbacks.
	let transientContext: ExtensionContext | undefined;
	let storedMainContext: ExtensionContext | undefined;
	let unsubscribeRegistry: (() => void) | undefined;
	const subagentSessions = new WeakMap<object, FocusedSubagentSession>();

	const activeContext = (): ExtensionContext | undefined => transientContext ?? storedMainContext;

	const host: SessionSpeedHost = {
		isMainRunner: () => activeContext()?.agent.kind === "main",
		getBranch: () => activeContext()?.sessionManager.getBranch() ?? [],
		getFocusedSubagentSession: agentId => {
			const liveSession = AgentRegistry.global().get(agentId)?.session;
			if (!liveSession) return undefined;
			let session = subagentSessions.get(liveSession);
			if (!session) {
				session = {
					getBranch: () => liveSession.sessionManager.getBranch(),
					subscribe: listener => liveSession.subscribe(listener),
				};
				subagentSessions.set(liveSession, session);
			}
			return session;
		},
		setStatus: text => activeContext()?.ui.setStatus(STATUS_KEY, text),
		warn: message => activeContext()?.ui.notify(message, "warning"),
		isStatusInComposerBar: () => {
			const composerBar = lookup("composer.bar");
			const items = composerBar?.get(pi.pi.settings);
			return Array.isArray(items) && items.includes("status");
		},
		readDisplayMode: () => readDisplayModeState(getAgentDir()),
		saveDisplayMode: displayMode => saveDisplayModeState(getAgentDir(), displayMode),
	};

	const presenter = new SessionSpeedPresenter(host);

	const runWithContext = (ctx: ExtensionContext, action: () => void): void => {
		transientContext = ctx;
		try {
			action();
		} finally {
			transientContext = undefined;
		}
	};

	const bindMainContext = (ctx: ExtensionContext, action: () => void): void => {
		if (ctx.agent.kind !== "main") return;
		storedMainContext = ctx;
		runWithContext(ctx, action);
	};

	const runWithStoredMainContext = (action: () => void): void => {
		if (!storedMainContext) return;
		runWithContext(storedMainContext, action);
	};

	const releaseRegistryWatcher = (): void => {
		const unsubscribe = unsubscribeRegistry;
		unsubscribeRegistry = undefined;
		unsubscribe?.();
	};

	const watchRegistry = (): void => {
		releaseRegistryWatcher();
		unsubscribeRegistry = AgentRegistry.global().onChange(() => {
			runWithStoredMainContext(() => presenter.onAgentRegistryChanged());
		});
	};

	pi.on("session_start", (_event, ctx) => bindMainContext(ctx, () => presenter.onSessionStart()));
	pi.on("session_switch", (_event, ctx) => bindMainContext(ctx, () => presenter.onSessionSwitch()));
	pi.on("session_branch", (_event, ctx) => bindMainContext(ctx, () => presenter.onSessionChanged()));
	pi.on("session_tree", (_event, ctx) => bindMainContext(ctx, () => presenter.onSessionChanged()));
	pi.on("session_clear", (_event, ctx) => bindMainContext(ctx, () => presenter.onSessionChanged()));
	pi.on("session_compact", (_event, ctx) => bindMainContext(ctx, () => presenter.onSessionChanged()));
	pi.on("message_end", (event, ctx) => bindMainContext(ctx, () => presenter.onMessageEnd(event.message)));
	pi.on("agent_view_changed", (event, ctx) =>
		bindMainContext(ctx, () => {
			if (event.agentId === undefined) releaseRegistryWatcher();
			else watchRegistry();
			presenter.onAgentViewChanged(event.agentId);
		}),
	);
	pi.on("session_shutdown", (_event, ctx) => {
		if (ctx.agent.kind !== "main") return;
		bindMainContext(ctx, () => presenter.onSessionShutdown());
		releaseRegistryWatcher();
		storedMainContext = undefined;
	});

	pi.registerCommand("speed", {
		description:
			"Switch the session speed readout Display Mode (all|tps|ttft|e2e), or cycle with no argument.",
		getArgumentCompletions(prefix) {
			const normalized = normalizeDisplayModeInput(prefix);
			if (/\s/.test(normalized)) return null;
			const matches = DISPLAY_MODES.filter(displayMode => displayMode.startsWith(normalized)).map(
				displayMode => ({
					label: displayMode,
					value: displayMode,
					description: DISPLAY_MODE_DESCRIPTIONS[displayMode],
				}),
			);
			return matches.length > 0 ? matches : null;
		},
		handler: (args, ctx) => bindMainContext(ctx, () => presenter.onSpeedCommand(args)),
	});
}
