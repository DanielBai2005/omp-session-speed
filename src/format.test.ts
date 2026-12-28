import { describe, expect, test } from "bun:test";
import { formatSessionSpeedStatus } from "./format";

describe("formatSessionSpeedStatus", () => {
	test("clamps negative TPS and E2E values to zero", () => {
		expect(formatSessionSpeedStatus({ sessionTps: -12, sessionTtft: null, endToEndTps: -0.5 })).toBe(
			"TPS 0.0 tok/s · TTFT — · E2E 0.0 tok/s",
		);
	});
});
