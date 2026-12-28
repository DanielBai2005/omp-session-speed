import type { SessionSpeedMetrics } from "./metrics";

export type DisplayMode = "all" | "tps" | "ttft" | "e2e";

export const DISPLAY_MODES: readonly DisplayMode[] = ["all", "tps", "ttft", "e2e"];

export function normalizeDisplayModeInput(input: string): string {
	return input.trim().toLowerCase();
}

export function isDisplayMode(value: unknown): value is DisplayMode {
	return typeof value === "string" && DISPLAY_MODES.some(displayMode => displayMode === value);
}

const MISSING = "—";

/**
 * Formats a TPS/E2E value: negative values clamp to zero, values at or above
 * 10 render as whole numbers, values below 10 render with one decimal.
 */
export function formatTokensPerSecond(value: number | null): string {
	if (value === null) return MISSING;
	const clamped = Math.max(0, value);
	const formatted = clamped >= 10 ? String(Math.round(clamped)) : clamped.toFixed(1);
	return `${formatted} tok/s`;
}

/**
 * Formats a TTFT duration: below 60 seconds renders with one decimal and an
 * `s` suffix; at or above 60 seconds rounds to whole seconds and renders
 * `XmYs`.
 */
export function formatTtft(ttftMs: number | null): string {
	if (ttftMs === null) return MISSING;
	const seconds = ttftMs / 1000;
	if (seconds < 60) return `${seconds.toFixed(1)}s`;
	const totalSeconds = Math.round(seconds);
	const minutes = Math.floor(totalSeconds / 60);
	const remainingSeconds = totalSeconds % 60;
	return `${minutes}m${remainingSeconds}s`;
}

export function formatSessionSpeedStatus(
	metrics: SessionSpeedMetrics,
	displayMode: DisplayMode,
): string {
	const tps = `TPS ${formatTokensPerSecond(metrics.sessionTps)}`;
	const ttft = `TTFT ${formatTtft(metrics.sessionTtft)}`;
	const e2e = `E2E ${formatTokensPerSecond(metrics.endToEndTps)}`;
	switch (displayMode) {
		case "all":
			return [tps, ttft, e2e].join(" · ");
		case "tps":
			return tps;
		case "ttft":
			return ttft;
		case "e2e":
			return e2e;
	}
}
