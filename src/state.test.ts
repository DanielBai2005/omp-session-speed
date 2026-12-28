import { describe, expect, test } from "bun:test";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DISPLAY_MODES } from "./format";
import { readDisplayModeState, saveDisplayModeState, STATE_FILE_NAME } from "./state";

function withTempDir(run: (agentDir: string) => void): void {
	const agentDir = mkdtempSync(join(tmpdir(), "omp-session-speed-"));
	try {
		run(agentDir);
	} finally {
		rmSync(agentDir, { recursive: true, force: true });
	}
}

describe("Display Mode state file", () => {
	test("round trips every valid Display Mode and writes only displayMode", () => {
		withTempDir(agentDir => {
			for (const displayMode of DISPLAY_MODES) {
				saveDisplayModeState(agentDir, displayMode);
				expect(readDisplayModeState(agentDir)).toBe(displayMode);

				const path = join(agentDir, STATE_FILE_NAME);
				const contents = readFileSync(path, "utf8");
				expect(JSON.parse(contents)).toEqual({ displayMode });
			}
		});
	});

	test("returns undefined when the state file is missing", () => {
		withTempDir(agentDir => {
			expect(existsSync(join(agentDir, STATE_FILE_NAME))).toBe(false);
			expect(readDisplayModeState(agentDir)).toBeUndefined();
		});
	});

	test("returns undefined for corrupt JSON", () => {
		withTempDir(agentDir => {
			writeFileSync(join(agentDir, STATE_FILE_NAME), '{"displayMode": "tps"', "utf8");
			expect(readDisplayModeState(agentDir)).toBeUndefined();
		});
	});

	test("returns undefined when the state file is unreadable", () => {
		withTempDir(agentDir => {
			mkdirSync(join(agentDir, STATE_FILE_NAME));
			expect(readDisplayModeState(agentDir)).toBeUndefined();
		});
	});

	test("returns undefined for invalid displayMode field values", () => {
		const invalidContents = [
			JSON.stringify({ displayMode: "bogus" }),
			JSON.stringify({ displayMode: "TPS" }),
			JSON.stringify({ displayMode: 42 }),
			JSON.stringify({ displayMode: null }),
			JSON.stringify({}),
			JSON.stringify(["tps"]),
			JSON.stringify(null),
		];
		withTempDir(agentDir => {
			const path = join(agentDir, STATE_FILE_NAME);
			for (const contents of invalidContents) {
				writeFileSync(path, contents, "utf8");
				expect(readDisplayModeState(agentDir)).toBeUndefined();
			}
		});
	});

	test("propagates an error when the state file cannot be written", () => {
		withTempDir(agentDir => {
			const blockedPath = join(agentDir, "blocked");
			writeFileSync(blockedPath, "not a directory", "utf8");

			expect(() => saveDisplayModeState(blockedPath, "tps")).toThrow();
			expect(existsSync(join(blockedPath, STATE_FILE_NAME))).toBe(false);
		});
	});
});
