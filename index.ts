import type { ExtensionAPI, ExtensionContext } from "@oh-my-pi/pi-coding-agent";
import { lookup } from "@oh-my-pi/pi-coding-agent/config/registry";
import { SessionSpeedPresenter, STATUS_KEY, type SessionSpeedHost } from "./src/presenter";

/**
 * omp extension entry point for `omp-session-speed`.
 *
 * Registers only the events needed to publish settled session throughput; the
 * calculation and presentation live in the injected presenter.
 */
export default function ompSessionSpeed(pi: ExtensionAPI): void {
	let currentCtx: ExtensionContext | undefined;

	const host: SessionSpeedHost = {
		isMainRunner: () => currentCtx?.agent.kind === "main",
		getBranch: () => currentCtx?.sessionManager.getBranch() ?? [],
		setStatus: text => currentCtx?.ui.setStatus(STATUS_KEY, text),
		warn: message => currentCtx?.ui.notify(message, "warning"),
		isStatusInComposerBar: () => {
			const composerBar = lookup("composer.bar");
			const items = composerBar?.get(pi.pi.settings);
			return Array.isArray(items) && items.includes("status");
		},
	};

	const presenter = new SessionSpeedPresenter(host);

	// Handlers run synchronously, so the host can read the handler's context
	// without storing it beyond the call.
	const withMainContext = (ctx: ExtensionContext, action: () => void): void => {
		if (ctx.agent.kind !== "main") return;
		currentCtx = ctx;
		try {
			action();
		} finally {
			currentCtx = undefined;
		}
	};

	pi.on("session_start", (_event, ctx) => withMainContext(ctx, () => presenter.onSessionStart()));
	pi.on("session_switch", (_event, ctx) => withMainContext(ctx, () => presenter.onSessionSwitch()));
	pi.on("session_branch", (_event, ctx) => withMainContext(ctx, () => presenter.onSessionBranch()));
	pi.on("session_tree", (_event, ctx) => withMainContext(ctx, () => presenter.onSessionTree()));
	pi.on("session_clear", (_event, ctx) => withMainContext(ctx, () => presenter.onSessionClear()));
	pi.on("session_compact", (_event, ctx) => withMainContext(ctx, () => presenter.onSessionCompact()));
	pi.on("message_end", (event, ctx) => withMainContext(ctx, () => presenter.onMessageEnd(event.message)));
	pi.on("session_shutdown", (_event, ctx) => withMainContext(ctx, () => presenter.onSessionShutdown()));
}
