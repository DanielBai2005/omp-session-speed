import { describe, expect, test } from "bun:test";
import { formatSessionSpeedStatus } from "./format";

describe("formatSessionSpeedStatus", () => {
	test("renders the unchanged all-metrics string in the All Display Mode and clamps negative TPS and E2E values to zero", () => {
		expect(
			formatSessionSpeedStatus(
				{ sessionTps: -12, sessionTtft: null, endToEndTps: -0.5 },
				"all",
			),
		).toBe("TPS 0.0 tok/s · TTFT — · E2E 0.0 tok/s");
	});

	test("renders only Session TPS in the tps Display Mode", () => {
		expect(
			formatSessionSpeedStatus(
				{ sessionTps: 42.4, sessionTtft: 1600, endToEndTps: 31 },
				"tps",
			),
		).toBe("TPS 42 tok/s");
	});

	test("renders only Session TTFT in the ttft Display Mode", () => {
		expect(
			formatSessionSpeedStatus(
				{ sessionTps: 42.4, sessionTtft: 1600, endToEndTps: 31 },
				"ttft",
			),
		).toBe("TTFT 1.6s");
	});

	test("renders only End-to-End TPS in the e2e Display Mode", () => {
		expect(
			formatSessionSpeedStatus(
				{ sessionTps: 42.4, sessionTtft: 1600, endToEndTps: 31 },
				"e2e",
			),
		).toBe("E2E 31 tok/s");
	});

	test("renders labeled missing placeholders in single-metric Display Modes", () => {
		const missing = { sessionTps: null, sessionTtft: null, endToEndTps: null };
		expect(formatSessionSpeedStatus(missing, "tps")).toBe("TPS —");
		expect(formatSessionSpeedStatus(missing, "ttft")).toBe("TTFT —");
		expect(formatSessionSpeedStatus(missing, "e2e")).toBe("E2E —");
	});

	test("keeps value thresholds unchanged in single-metric Display Modes", () => {
		expect(
			formatSessionSpeedStatus(
				{ sessionTps: 4.24, sessionTtft: 60500, endToEndTps: 10 },
				"tps",
			),
		).toBe("TPS 4.2 tok/s");
		expect(
			formatSessionSpeedStatus(
				{ sessionTps: 4.24, sessionTtft: 60500, endToEndTps: 10 },
				"ttft",
			),
		).toBe("TTFT 1m1s");
		expect(
			formatSessionSpeedStatus(
				{ sessionTps: 4.24, sessionTtft: 60500, endToEndTps: 10 },
				"e2e",
			),
		).toBe("E2E 10 tok/s");
	});
});
