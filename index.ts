import type { ExtensionAPI, ExtensionContext } from "@oh-my-pi/pi-coding-agent";
import { lookup } from "@oh-my-pi/pi-coding-agent/config/registry";
import { AgentRegistry } from "@oh-my-pi/pi-coding-agent/registry/agent-registry";
import {
	SessionSpeedPresenter,
	STATUS_KEY,
	type FocusedSubagentSession,
	type SessionSpeedHost,
} from "./src/presenter";

/**
 * omp extension entry point for `omp-session-speed`.
 *
 * Registers only the events needed to publish settled session throughput; the
 * calculation and presentation live in the injected presenter.
 */
export default function ompSessionSpeed(pi: ExtensionAPI): void {
	let currentCtx: ExtensionContext | undefined;
	// Async subagent and registry callbacks need the main runner's context to
	// publish status and pass the main-runner guard between handlers.
	let mainCtx: ExtensionContext | undefined;
	let unsubscribeRegistry: (() => void) | undefined;
	const subagentSessions = new WeakMap<object, FocusedSubagentSession>();

	const host: SessionSpeedHost = {
		isMainRunner: () => (currentCtx ?? mainCtx)?.agent.kind === "main",
		getBranch: () => (currentCtx ?? mainCtx)?.sessionManager.getBranch() ?? [],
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
		setStatus: text => (currentCtx ?? mainCtx)?.ui.setStatus(STATUS_KEY, text),
		warn: message => (currentCtx ?? mainCtx)?.ui.notify(message, "warning"),
		isStatusInComposerBar: () => {
			const composerBar = lookup("composer.bar");
			const items = composerBar?.get(pi.pi.settings);
			return Array.isArray(items) && items.includes("status");
		},
	};

	const presenter = new SessionSpeedPresenter(host);

	const withMainContext = (ctx: ExtensionContext, action: () => void): void => {
		if (ctx.agent.kind !== "main") return;
		mainCtx = ctx;
		currentCtx = ctx;
		try {
			action();
		} finally {
			currentCtx = undefined;
		}
	};

	const runWithMainContext = (action: () => void): void => {
		if (!mainCtx || mainCtx.agent.kind !== "main") return;
		currentCtx = mainCtx;
		try {
			action();
		} finally {
			currentCtx = undefined;
		}
	};

	const releaseRegistryWatcher = (): void => {
		const unsubscribe = unsubscribeRegistry;
		unsubscribeRegistry = undefined;
		unsubscribe?.();
	};

	const watchRegistry = (): void => {
		releaseRegistryWatcher();
		unsubscribeRegistry = AgentRegistry.global().onChange(() => {
			runWithMainContext(() => presenter.onAgentRegistryChanged());
		});
	};

	pi.on("session_start", (_event, ctx) => withMainContext(ctx, () => presenter.onSessionStart()));
	pi.on("session_switch", (_event, ctx) => withMainContext(ctx, () => presenter.onSessionSwitch()));
	pi.on("session_branch", (_event, ctx) => withMainContext(ctx, () => presenter.onSessionBranch()));
	pi.on("session_tree", (_event, ctx) => withMainContext(ctx, () => presenter.onSessionTree()));
	pi.on("session_clear", (_event, ctx) => withMainContext(ctx, () => presenter.onSessionClear()));
	pi.on("session_compact", (_event, ctx) => withMainContext(ctx, () => presenter.onSessionCompact()));
	pi.on("message_end", (event, ctx) => withMainContext(ctx, () => presenter.onMessageEnd(event.message)));
	pi.on("agent_view_changed", (event, ctx) =>
		withMainContext(ctx, () => {
			if (event.agentId === undefined) releaseRegistryWatcher();
			else watchRegistry();
			presenter.onAgentViewChanged(event.agentId);
		}),
	);
	pi.on("session_shutdown", (_event, ctx) => {
		if (ctx.agent.kind !== "main") return;
		withMainContext(ctx, () => presenter.onSessionShutdown());
		releaseRegistryWatcher();
		mainCtx = undefined;
	});
}
