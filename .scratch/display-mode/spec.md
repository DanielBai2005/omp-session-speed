# Display Mode Switching

Status: ready-for-agent

## Problem Statement

On Tern and in narrow terminals, the full session speed readout `TPS 42 tok/s · TTFT 1.6s · E2E 31 tok/s` is too long for the composer bar and ordinary status area, so it is frequently truncated. A user who only needs one metric has no way to shorten the readout without editing configuration or leaving omp, and the default **All** readout is exactly the one most likely to be truncated. Users need an interactive way to switch between showing all three metrics and showing only one of **Session TPS**, **Session TTFT**, or **End-to-End TPS**, and they want that choice to survive restarts so they do not have to switch manually every time.

## Solution

Add a `/speed` slash command that switches the readout's **Display Mode**. `/speed all|tps|ttft|e2e` selects a mode directly, and bare `/speed` cycles `All → TPS → TTFT → E2E → All`. Every surface — the Tern composer bar, the ordinary terminal status area, and a focused **Subagent View** — immediately uses the selected mode. Single-metric modes keep the existing label, unit, and value formatting (`TPS 42 tok/s`, `TTFT 1.6s`, `E2E 31 tok/s`; missing values render as `TPS —`, `TTFT —`, `E2E —`). **Display Mode** persists across omp restarts and reloads in a plugin-owned state file under the agent directory, defaulting to `All` on first run. The plugin still never edits omp settings or configuration.

## User Stories

1. As a Tern user, I want to switch the session speed readout to a shorter form, so that it stops being truncated in a narrow composer bar.
2. As an omp user, I want `/speed all` to show all three metrics, so that I can return to the full readout.
3. As an omp user, I want `/speed tps` to show only **Session TPS**, so that I can focus on decode throughput.
4. As an omp user, I want `/speed ttft` to show only **Session TTFT**, so that I can focus on first-token latency.
5. As an omp user, I want `/speed e2e` to show only **End-to-End TPS**, so that I can focus on effective throughput including TTFT.
6. As an omp user, I want `/speed` with no argument to cycle `All → TPS → TTFT → E2E → All`, so that I can rotate modes without remembering argument order.
7. As an omp user, I want `/speed` argument completions for `all`, `tps`, `ttft`, and `e2e`, so that I can see and choose the valid **Display Mode** values.
8. As an omp user, I want an invalid `/speed` argument to warn me and leave the current **Display Mode** unchanged, so that a typo cannot break the readout.
9. As an omp user, I want `/speed` input to be trimmed and matched case-insensitively, so that `/speed TPS` and `/speed tps` behave the same.
10. As an omp user, I want `/speed` to reject extra arguments, so that ambiguous input does not change the mode.
11. As an omp user, I want a successful mode switch to update the readout immediately without an extra notification, so that the interface stays quiet.
12. As an omp user, I want **All** mode to render exactly the existing string, so that current behavior and existing tests remain unchanged.
13. As an omp user, I want **TPS** mode to render `TPS <value> tok/s`, preserving the label and unit, so that the metric remains unambiguous.
14. As an omp user, I want **TTFT** mode to render `TTFT <value>`, preserving the existing TTFT format, so that latency stays easy to read.
15. As an omp user, I want **E2E** mode to render `E2E <value> tok/s`, preserving the label and unit, so that the metric remains unambiguous.
16. As an omp user, I want a missing metric in a single-metric mode to render as `TPS —`, `TTFT —`, or `E2E —`, so that placeholders stay labeled.
17. As an omp user, I want value formatting rules (negative clamping, whole/decimal thresholds, and TTFT minutes/seconds formatting) unchanged in every **Display Mode**, so that switching modes never changes the numbers themselves.
18. As an omp user, I want **Display Mode** to affect only presentation, never the metrics sample set or calculations, so that every mode reports the same underlying session statistics.
19. As a Tern user, I want the selected **Display Mode** to apply in the Tern composer bar, so that the visible readout matches my choice.
20. As a plain-terminal omp user, I want the same **Display Mode** in the ordinary terminal status area, so that all surfaces stay consistent.
21. As a Tern user in a focused **Subagent View**, I want the selected **Display Mode** to apply to the **Subagent Session**'s own metrics, so that the subagent readout is also compact.
22. As a Tern user, I want the main session and **Subagent View** to share one **Display Mode**, so that switching views does not require selecting the mode again.
23. As a Tern user, I want switching **Display Mode** while focused on a **Subagent View** to immediately refresh that subagent's status, so that the change is visible without leaving the view.
24. As a Tern user, I want returning to the main session to show the main readout in the same **Display Mode**, so that my choice is stable across views.
25. As a Tern user, I want a focused **Subagent Session** without a live session to show the placeholder in the selected **Display Mode** (for example `TPS —`), so that placeholders are consistent too.
26. As a Tern user, I want switching **Display Mode** while focused not to release or replace the subagent subscription, so that live subagent updates continue.
27. As an omp user, I want switching sessions, branching, navigating the tree, clearing, or compacting to keep the current **Display Mode**, so that session navigation never resets my readout.
28. As an omp user, I want the existing one-time `composer.bar` warning behavior to remain unchanged, so that adding `/speed` does not alter activation warnings.
29. As a maintainer, I want `/speed` to do nothing inside subagent extension runners, so that no duplicate or invisible status, warning, or state write occurs there.
30. As an omp user, I want my **Display Mode** saved in a plugin-owned state file under the agent directory, so that it survives omp restarts and reloads.
31. As an omp user, I want the state file location to follow `getAgentDir()`, so that each profile keeps its own **Display Mode**.
32. As a first-time user, I want the **Display Mode** to default to `All` when no state file exists, so that the plugin starts with the full readout.
33. As an omp user, I want a missing, unreadable, corrupt, or invalid state file to fall back to `All` without breaking status publishing, so that a bad file never prevents the plugin from working.
34. As an omp user, I want the stored **Display Mode** loaded when the plugin activates and when a new session opens, so that a restart or new session restores my choice.
35. As an omp user, I want changing **Display Mode** to write the state file and update the current process immediately, so that my choice is both live and persistent.
36. As an omp user with multiple omp processes, I want other already-running processes to pick up the saved **Display Mode** on their next activation or new session rather than watching the file live, so that behavior stays simple and predictable.
37. As an omp user, I want state-file read/write failures to be non-fatal, so that I can still switch the readout in memory even if persistence fails.
38. As a privacy-conscious user, I want the state file to contain only the **Display Mode** value and no session metrics or conversation data, so that no session information is written to it.
39. As an omp user, I want no keyboard shortcut added, so that no existing key bindings or terminal chords are affected.
40. As an omp user, I want the composer-bar status text to remain non-clickable, so that the plugin does not depend on unsupported omp UI hooks or a separate Tern plugin.
41. As an omp user, I want the plugin not to modify `composer.bar` or any other omp setting or configuration, so that my configuration remains under my control.
42. As a maintainer, I want presenter tests with the fake host to cover every **Display Mode** status string, cycle order, invalid-argument warning, persistence load/save calls, subagent and placeholder behavior, and main/subagent scope, so that the feature is verified through the highest existing seam.
43. As a maintainer, I want state-file tests with temporary directories to cover missing, corrupt, invalid, valid, and unwritable cases, so that persistence is verified without a running omp.
44. As a maintainer, I want a real omp/Tern smoke check to verify `/speed` registration, argument completions, live status updates, and persisted restoration across restart, so that the thin host adapter is verified end to end.

## Implementation Decisions

### Display Mode vocabulary and command

- The selected subset of metrics is a **Display Mode** with values `all`, `tps`, `ttft`, and `e2e`; the default is `all`. Use **Display Mode** rather than bare "mode" because omp already has session modes.
- Register exactly one new slash command, `/speed`; no other commands, tools, flags, settings, or Tern plugins are added. This supersedes the earlier session-speed constraint that the plugin adds no slash commands for `/speed` only.
- `/speed all|tps|ttft|e2e` selects the mode directly. Bare `/speed` cycles `all → tps → ttft → e2e → all`.
- Argument parsing trims whitespace, matches case-insensitively, accepts exactly one valid token, and rejects unknown or extra tokens with a warning that names the invalid input and lists the valid values. Rejected input changes neither the mode nor the state file and publishes no status.
- Successful switches do not emit a notification; the status string update is the feedback.
- Argument completions return the four values `all`, `tps`, `ttft`, and `e2e`.
- The command handler does nothing in subagent extension runners: no status publication, warning, state-file write, or mode change.

### Formatting module

- Extend the status formatter to accept the current **Display Mode** alongside the computed metrics.
- `all` keeps the existing string unchanged: `TPS <value> tok/s · TTFT <value> · E2E <value> tok/s`.
- Single-metric modes render the existing label and formatted value:
  - `tps`: `TPS <value> tok/s` (missing value: `TPS —`)
  - `ttft`: `TTFT <value>` (missing value: `TTFT —`)
  - `e2e`: `E2E <value> tok/s` (missing value: `E2E —`)
- Existing token-rate formatting (negative clamp to zero, whole numbers at 10 or above, one decimal below 10) and TTFT formatting (one decimal seconds below 60 seconds, `XmYs` at or above 60 seconds) remain shared and unchanged across modes.
- Formatting is the only place **Display Mode** affects output; the metrics calculation and sample selection are unchanged.

### Presenter module

- The presenter owns one current **Display Mode** for the extension activation, shared by the main session and any focused **Subagent Session**.
- On activation (`session_start`) and when a new session opens (`session_switch`), the presenter loads the persisted **Display Mode** through the host; if the host has no valid saved value, it uses `all`.
- Every status publication — session start, session change, settled **Assistant Response**, focused subagent update, and placeholder for a missing live **Subagent Session** — formats with the current **Display Mode**.
- The presenter exposes a command-handling entry point for `/speed` that parses the argument, applies the direct selection or cycle, warns through the host on invalid input, and returns without side effects on rejection.
- On an accepted mode change, the presenter updates its in-memory mode, asks the host to persist it, and immediately republishes the current target: the main **Active Branch**, the focused **Subagent Session**'s **Active Branch**, or the placeholder. The order between saving and republishing must not prevent the status refresh if saving fails.
- Changing **Display Mode** while focused on a **Subagent View** must not release or replace the subagent subscription or change focus.
- Session shutdown keeps the existing behavior of clearing the published status and releasing the subagent subscription; it does not delete the state file.
- The host interface gains two persistence operations: read the stored **Display Mode** (returning `undefined` when unavailable or invalid) and save a **Display Mode**. The existing status, warning, branch, subagent, and composer-bar host operations remain unchanged.

### State file and omp host adapter

- Persist **Display Mode** in a plugin-owned JSON state file at `getAgentDir()/omp-session-speed.json`, so the location follows the active profile and configuration relocation.
- The file contains a single `displayMode` field whose value is one of `all`, `tps`, `ttft`, or `e2e`; it contains no session metrics, conversation data, or other settings.
- Reading is defensive: a missing file, unreadable file, invalid JSON, or invalid field value yields no stored value, and the presenter falls back to `all`. A bad state file must never prevent status publishing or warning behavior.
- Writing is best-effort: a write failure does not throw out of the command, does not prevent the in-memory mode change, and does not prevent the immediate status refresh.
- The state file is read on extension activation and when a new session opens; there is no file watcher. Another already-running omp process observes a changed file only on its next activation or new session.
- The omp host adapter registers `/speed` with its description, argument completions, and handler that delegates to the presenter. The existing event subscriptions and the one-time missing-`status` composer-bar warning remain unchanged.
- The plugin never writes omp settings, `composer.bar`, or any other configuration file.

### Why these choices

- A slash command was chosen over a keyboard shortcut because extension shortcuts are fixed chords that can conflict with built-in, user, or terminal bindings, while `/speed` is conflict-free and discoverable through slash-command completion.
- A slash command was chosen over clicking the status text because omp only attaches click actions to built-in composer-bar facts; extension hook statuses are plain text, and making them clickable would require a separate Tern plugin.
- A plugin-owned state file was chosen because extensions cannot register a new omp setting; it keeps omp configuration untouched while still persisting the user's choice across restarts.

## Testing Decisions

- Good tests assert user-observable behavior: exact status strings per **Display Mode**, cycle order, warnings for invalid input, state load/save interactions, and subagent/placeholder updates. Tests must not assert private helper names, internal state fields, or call ordering beyond what the host interface exposes.
- The primary test seam is the existing **Session Speed Presenter** with an injected fake host. Extend the fake host with the stored **Display Mode** read and save operations, and drive the presenter through its public session, message, focus, and command entry points. This seam covers:
  - exact strings for `all`, `tps`, `ttft`, and `e2e`, including missing metrics and existing formatting thresholds;
  - bare `/speed` cycle order and direct `/speed all|tps|ttft|e2e`;
  - trimmed and case-insensitive valid input, unknown and extra-argument warnings, and no mode/save/status change on rejection;
  - loading the saved mode on activation and session switch, defaulting to `all` when none is stored, and saving on accepted changes;
  - shared mode across main session and **Subagent View**, immediate refresh while focused, placeholder formatting, and preservation of the subagent subscription;
  - inert behavior in subagent extension runners.
- The only new test seam is a small state-file module, tested against temporary directories because real file parsing and failure behavior cannot be observed through the presenter's fake host. Its tests cover a valid read/write round trip, missing file, corrupt JSON, invalid field value, and write failure (for example, a path whose parent cannot be written). Keep this module narrow: it only reads, validates, and writes the persisted **Display Mode**.
- Formatting behavior is asserted through the presenter's exact status strings; the existing formatting test module can be extended for the mode argument but does not require a new seam.
- Prior art is the existing presenter test suite with its fake host and fake subagent session, and the existing formatting test file.
- The thin omp host adapter is verified with a real omp/Tern smoke check: plugin loading, `/speed` registration and argument completions, live status changes in the composer bar and terminal status area, persisted restoration after restart, and the invalid-argument warning. If a live Tern view is unavailable in the environment, verify plugin loading, command execution, and published status through omp/headless tooling and report the visual limitation rather than claiming a visual check.

## Out of Scope

- Keyboard shortcuts or chords for switching **Display Mode**.
- Clickable composer-bar status text or a separate Tern plugin.
- New omp settings, configuration schema, settings UI, CLI flags, or modifying `composer.bar` or other user configuration.
- Per-surface, per-session, or per-view **Display Mode**; one global mode is shared everywhere.
- Automatic width-based switching, truncation detection, or auto-hiding metrics.
- Persisting metrics, session data, or anything other than **Display Mode** in the state file; watching the state file for live cross-process updates.
- Changing metric formulas, sample eligibility, labels, units, localization, or value formatting rules.
- Adding an `off`/hidden mode or arbitrary custom display formats.
- Changing the existing composer-bar warning behavior or existing event subscriptions beyond loading the stored mode and handling `/speed`.

## Further Notes

- The domain glossary defines **Display Mode** as the subset of metrics shown in the session speed readout: all three metrics, or only **Session TPS**, **Session TTFT**, or **End-to-End TPS**.
- This spec builds on the existing session-speed feature spec and only changes its "no slash commands" constraint for `/speed`.
- The state-file persistence decision is driven by a host limitation: extensions can read existing omp settings but cannot register a new one. The state file is therefore plugin-owned and kept minimal.
