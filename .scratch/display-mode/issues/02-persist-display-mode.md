# 02: Persist Display Mode across restarts

**What to build:** **Display Mode** choices made through `/speed` survive omp restarts and reloads. The plugin stores the mode in its own profile-aware state file under the agent directory, loads it on activation and when a new session opens, falls back to `All` when the file is missing or invalid, and never lets state-file problems prevent the readout from updating.

**Blocked by:** 01 (`/speed` command and in-memory Display Mode readout)

Status: resolved

- [x] Accepted `/speed` mode changes persist `displayMode` to `getAgentDir()/omp-session-speed.json`; the file contains only the `displayMode` value and no metrics, session data, or omp settings.
- [x] The presenter loads the stored **Display Mode** on activation (`session_start`) and when a new session opens (`session_switch`); branch, tree, clear, and compact keep the current in-memory mode.
- [x] First run, missing file, unreadable file, corrupt JSON, and invalid field values all fall back to `All` without breaking status publishing or the existing composer-bar warning.
- [x] State-file write failures are non-fatal: the in-memory mode still changes and the current target status still refreshes; no exception escapes the command.
- [x] Other already-running omp processes do not watch the file; they pick up a changed state file on their next activation or new session.
- [x] The state-file module is tested with temporary directories for round trip, missing file, corrupt JSON, invalid field, and write failure; presenter tests with the fake host cover load on activation/session switch, default fallback, save on accepted changes, and no save on rejected input.
- [x] The plugin still never edits omp settings, `composer.bar`, or other configuration; profile relocation through `getAgentDir()` is respected.
- [x] README documents the state file location and default/persistence behavior; a real omp/Tern smoke check verifies the saved mode is restored after restart (or reports any verification limitation).

## Comments

Resolved: merged on `integration/display-mode` (feature `e57774a`, merge `68b21f5`; review fixes `5d496ab`, merge `9d00318`). Final verification: `bun test` -> 62 pass / 0 fail, 239 expect calls across 3 files. Real omp 19.8.15 smoke check in an isolated temp HOME/profile (headless RPC): `/speed tps` wrote `{"displayMode":"tps"}` to `<profile>/agent/omp-session-speed.json`; restart in the same profile restored `TPS —`; invalid and corrupt state files fell back to `All`; invalid `/speed` input left state unchanged and config files untouched. Visual Tern restoration could not be captured headlessly; README documents the state file location, default/persistence behavior, and the focused Subagent View slash-command limitation.
