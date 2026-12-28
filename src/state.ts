import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { isDisplayMode, type DisplayMode } from "./format";

export const STATE_FILE_NAME = "omp-session-speed.json";

export function readDisplayModeState(agentDir: string): DisplayMode | undefined {
	try {
		const parsed: unknown = JSON.parse(readFileSync(join(agentDir, STATE_FILE_NAME), "utf8"));
		if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) return undefined;
		const displayMode = (parsed as Record<string, unknown>).displayMode;
		return isDisplayMode(displayMode) ? displayMode : undefined;
	} catch {
		return undefined;
	}
}

export function saveDisplayModeState(agentDir: string, displayMode: DisplayMode): void {
	if (!isDisplayMode(displayMode)) return;
	try {
		mkdirSync(agentDir, { recursive: true });
		writeFileSync(join(agentDir, STATE_FILE_NAME), `${JSON.stringify({ displayMode })}\n`, "utf8");
	} catch {
		// Persistence is best-effort; the presenter keeps the in-memory mode.
	}
}
