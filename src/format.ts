export function formatSessionTpsStatus(sessionTps: number | null): string {
	if (sessionTps === null) return "TPS —";
	const clamped = Math.max(0, sessionTps);
	const value = clamped >= 10 ? String(Math.round(clamped)) : clamped.toFixed(1);
	return `TPS ${value} tok/s`;
}
