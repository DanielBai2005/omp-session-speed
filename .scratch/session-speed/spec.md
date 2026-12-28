# Session Speed

Status: ready-for-agent

## Problem Statement

omp already shows a live generation rate, but it does not show the current session's average throughput or first-token latency. Users comparing models and providers need stable, whole-session readouts for **Session TPS**, **Session TTFT**, and **End-to-End TPS** that match the corresponding DeepSeek Harness behavior. The readout must be always visible while working in omp, including in Tern, and must also work when viewing a **Subagent Session** in Tern's focused subagent view. Today that information is unavailable or only available as an instantaneous rate that resets and does not include TTFT.

## Solution

Ship an omp plugin, `omp-session-speed`, that derives the three metrics from the settled **Assistant Responses** on the current **Active Branch** and publishes one compact status string:

`TPS 42 tok/s · TTFT 1.6s · E2E 31 tok/s`

The status is published through omp's extension status API so it appears in the native Tern composer bar when `status` is included in `composer.bar`, and in the ordinary terminal status/hook area. When the user enters a focused **Subagent View**, the same status string shows that **Subagent Session**'s own metrics; returning to the main session restores the main session's metrics. The plugin is installable from GitHub with `omp plugin install github:DanielBai2005/omp-session-speed`, requires no commands or configuration, and warns once when the Tern composer bar is not configured to reserve the `status` slot.

## User Stories

1. As an omp user, I want to see my current session's average token throughput in the Tern composer bar, so that I can compare model performance without opening a separate panel.
2. As an omp user, I want to see my current session's average time to first token, so that I can tell whether a model feels slow before it starts answering.
3. As an omp user, I want to see an end-to-end tokens-per-second figure that includes TTFT, so that I can understand the effective throughput a user experiences over complete responses.
4. As an omp user, I want the three metrics to remain visible when I am idle, so that I do not lose the session's performance summary between turns.
5. As an omp user, I want Session TPS to be token-weighted across the whole session rather than an average of per-response rates, so that long responses contribute proportionally to the number shown.
6. As an omp user, I want Session TTFT to be the arithmetic mean of first-token latencies across eligible responses, so that it matches the DeepSeek Harness session-statistics definition.
7. As an omp user, I want End-to-End TPS to use total output tokens divided by total response duration, so that it is directly comparable with Session TPS.
8. As an omp user, I want reasoning tokens included in output-token counts, so that the displayed throughput reflects all generated output.
9. As an omp user, I want the metrics to cover the complete **Active Branch**, including history before compaction and `/clear`, so that they describe the session rather than only the currently visible context.
10. As an omp user, I want responses on abandoned branches to be excluded, so that branching does not inflate the current session's metrics.
11. As an omp user, I want failed responses with `stopReason === "error"` excluded, so that provider failures do not distort the statistics.
12. As an omp user, I want an aborted response that produced a first token to contribute its TTFT, and to contribute to TPS/E2E only when the provider reported valid usage, so that cancelled work is handled consistently with the agreed DeepSeek Harness-aligned rules.
13. As an omp user, I want side calls such as title generation, compaction, composer prediction, and model-usage journal calls excluded, so that only actual conversation responses affect the readout.
14. As an omp user, I want a new or empty session to show placeholders rather than stale or misleading numbers, so that I always know whether a metric is available.
15. As an omp user, I want TPS and E2E values of 10 or more rounded to whole numbers and values below 10 shown with one decimal, so that the readout matches DeepSeek Harness formatting.
16. As an omp user, I want TTFT below one minute shown with one decimal and TTFT of one minute or more shown as minutes and seconds, so that the readout remains compact.
17. As an omp user, I want the status to update only after an **Assistant Response** has settled, so that streaming partial output does not make the readout flicker or change mid-response.
18. As an omp user, I want the status to recompute when I resume, switch sessions, branch, navigate the session tree, clear, or compact, so that the readout always reflects the current **Active Branch**.
19. As a Tern user, I want the status to appear in the native composer bar when `composer.bar` includes `status`, so that it sits alongside the existing composer facts in a stable position.
20. As a plain-terminal omp user, I want the same status string to appear in the ordinary status/hook area, so that the feature works without Tern.
21. As a Tern user viewing a **Subagent View**, I want to see that **Subagent Session**'s own Session TPS, Session TTFT, and End-to-End TPS, so that I can evaluate a subagent's performance without returning to the main session.
22. As a Tern user viewing a **Subagent View**, I want the subagent's metrics to be computed only from that subagent's **Active Branch**, so that the main session and sibling subagents do not contaminate the result.
23. As a Tern user viewing a **Subagent View**, I want the status to update as that subagent settles new **Assistant Responses**, so that I can watch its performance while it works.
24. As a Tern user viewing a **Subagent View**, I want returning to the main session to restore the main session's metrics immediately, so that the status always describes the session currently shown.
25. As a Tern user viewing a parked or revived subagent, I want its metrics to be restored from its **Active Branch**, so that parking does not erase its historical statistics.
26. As an omp user, I want the plugin to warn me once when `composer.bar` does not include `status`, so that I know why the readout may be placed as a low-priority fallback or dropped in narrow windows.
27. As an omp user, I want the plugin not to rewrite my configuration automatically, so that my settings remain under my control.
28. As an omp user, I want the plugin to do nothing inside subagent extension runners, so that subagent sessions do not publish duplicate or invisible status updates.
29. As an omp user installing on another machine, I want to install the plugin directly from GitHub with one omp command, so that I do not need a local checkout.
30. As an omp user, I want the plugin to have no extra slash commands or configuration options, so that installation is the only setup step.
31. As an omp user, I want the same metric order and formatting on every surface, so that Tern, the ordinary terminal, and **Subagent View** remain consistent.
32. As a maintainer, I want the metric calculation to be deterministic and covered by tests, so that future omp field changes do not silently alter the statistics.
33. As a maintainer, I want the omp integration isolated behind a narrow host adapter, so that the calculation and presentation logic can be tested without a running Tern or omp UI.

## Implementation Decisions

### Package and distribution

- The package name and plugin id are `omp-session-speed`.
- The package is an omp plugin with a package manifest declaring its extension entry point through the `omp.extensions` field.
- The package uses `"type": "module"`, version `0.1.0`, MIT license, and no runtime dependencies. The omp coding-agent package is an optional peer dependency supplied by the host.
- The repository is public at `https://github.com/DanielBai2005/omp-session-speed`; the README documents installation with `omp plugin install github:DanielBai2005/omp-session-speed`, the `composer.bar` requirement, and the display semantics.
- The plugin adds no slash commands, no configuration schema, and no independent Tern plugin.

### Session Speed Metrics module

- The metric engine is a pure module that accepts an ordered snapshot of **Active Branch** entries and returns the current **Session TPS**, **Session TTFT**, and **End-to-End TPS** values, with `null` for an unavailable metric.
- Only message entries whose message role is `assistant` participate. Non-message entries and non-assistant messages are ignored.
- Responses with `stopReason === "error"` are excluded entirely.
- For each remaining **Assistant Response**:
  - `outputTokens` is the finite, non-negative `usage.output` value.
  - `usageReported` is true when any finite usage token field (`input`, `output`, `cacheRead`, `cacheWrite`, or `totalTokens`) is greater than zero. This distinguishes real provider usage from omp's default all-zero usage object.
  - `ttftMs` is valid when `ttft` is finite and non-negative.
  - `durationMs` is valid when `duration` is finite and greater than zero.
- **Session TTFT** accumulates every non-error response with valid `ttftMs`, regardless of whether usage or duration is available. It is `sum(ttftMs) / count(ttftMs)`, or `null` when no response has a valid TTFT.
- **Session TPS** and **End-to-End TPS** use the same sample set: non-error responses with valid `ttftMs`, valid `durationMs`, `usageReported === true`, and valid `outputTokens`.
  - Decode time for a sample is `max(0, durationMs - ttftMs)`.
  - **Session TPS** is `sum(outputTokens) / (sum(decodeMs) / 1000)`, or `null` when total decode time is not greater than zero.
  - **End-to-End TPS** is `sum(outputTokens) / (sum(durationMs) / 1000)`, or `null` when total duration is not greater than zero.
- The calculation is token-weighted and duration-weighted; it is never the arithmetic mean of per-response TPS values.
- The **Active Branch** is obtained from the session manager's active branch, which includes ancestor entries across compaction and `/clear` boundaries. Off-branch entries are never included.
- The main session calculation excludes subagent messages. A **Subagent View** calculation uses that **Subagent Session**'s own **Active Branch** and excludes its parent and descendants.
- The metric engine does not read session files, call the omp runtime, or publish UI status. It is deterministic for a given branch snapshot.

### Formatting module

- The single display string has the fixed order and labels:
  - `TPS <value> tok/s · TTFT <value> · E2E <value> tok/s`
- A missing metric is rendered as `—`; a completely empty session therefore renders `TPS — · TTFT — · E2E —`.
- TPS and E2E formatting clamps negative values to zero, uses a whole number at 10 or above, and uses one decimal below 10, matching DeepSeek Harness `formatTokensPerSecond`.
- TTFT formatting divides milliseconds by 1000. Below 60 seconds it uses one decimal followed by `s`; at 60 seconds or above it rounds to whole seconds and renders `XmYs`, matching DeepSeek Harness `formatDuration`.
- Formatting is shared by every surface; Tern, the ordinary terminal, and **Subagent View** do not have separate formats.

### Session Speed Presenter module

- The presenter owns the currently viewed target: the main session or a focused **Subagent Session** id. It owns the status key and the active subscription to a focused subagent session.
- The presenter publishes through a narrow host interface that provides branch snapshots, target session lookup and subscription, status publishing, warning notification, and a check for whether `status` is configured in `composer.bar`.
- Main-session updates occur on session start, session switch, branch, tree navigation, clear, compact, and assistant `message_end`. During streaming, no update is published; the last settled value remains.
- Focused-subagent updates occur when `agent_view_changed` selects a subagent. The presenter resolves the subagent's live session through the agent registry, subscribes to its session events, recomputes from that subagent's **Active Branch**, and publishes the result. It unsubscribes from the previous subagent when focus changes or returns to the main session.
- While focused on a subagent, main-session events do not overwrite the subagent's status. When focus returns to the main session, the presenter recomputes and publishes the main session's status immediately.
- If a focused subagent has no live session available, the presenter shows the placeholder string and does not read session files. A later registry or focus update may retry.
- The presenter is active only for the main extension runner. Handlers invoked from a subagent extension runner return without publishing status or warnings.
- On session shutdown, the presenter clears its status key and releases any subagent subscription.
- The presenter checks the effective `composer.bar` setting once per activation. If `status` is absent, it emits one warning notification explaining that the status readout should be placed in the composer bar. It never writes or modifies settings.
- The presenter publishes the status even when `composer.bar` lacks `status`, relying on omp's fallback hook-status rendering; the warning explains why that fallback may be dropped first in narrow windows.

### omp host adapter

- The omp extension entry point is a thin adapter that registers the omp extension events, constructs the presenter with the host interface, and maps presenter output to `ctx.ui.setStatus`.
- The adapter subscribes to: `session_start`, `session_switch`, `session_branch`, `session_tree`, `session_clear`, `session_compact`, `message_end`, `agent_view_changed`, and `session_shutdown`.
- The adapter uses the host-provided SDK exports for the agent registry and settings access, avoiding direct imports of omp internals.
- The adapter uses `ctx.ui.notify` for the one-time composer-bar warning.
- The adapter guards every handler with the extension context's agent identity so subagent extension runners are inert.
- The adapter does not register commands, tools, renderers, widgets, or configuration settings.

### Tern composer bar integration

- omp's `status` composer-bar item renders extension hook statuses in a stable, priority-bearing position. The plugin does not add a new composer item.
- Installation documentation instructs the user to include `status` in `composer.bar`; the recommended order is `mode, path, git, pr, status, collab, stream, cost`.
- The plugin detects the missing `status` item and warns once, but installation-time configuration editing remains outside the plugin.

## Testing Decisions

### What makes a good test

- Tests should assert user-observable behavior: the exact status string published for a given branch, the warning emitted for a missing composer-bar slot, and the target switching between the main session and a **Subagent View**.
- Tests should not assert private function names, internal data structures, event-handler implementation details, or the order of internal calls.
- Tests should use deterministic **Assistant Response** fixtures with explicit `usage`, `duration`, `ttft`, and `stopReason` values rather than relying on real provider timing.
- Tests should cover edge cases named by the specification: empty sessions, missing timing fields, zero or unreported usage, error and aborted responses, reasoning-token output, branch changes, compaction/clear history, formatting thresholds, focused-subagent isolation, subscription cleanup, and the one-time warning.

### Test seam

- The primary test seam is the **Session Speed Presenter** with an injected fake host. This is the highest seam available in a greenfield repository: tests drive the presenter through target changes and settled-message notifications, while the fake host supplies branch snapshots and captures status and warning calls.
- The fake host also represents the focused-subagent lookup and subscription contract, so tests can verify that switching to a **Subagent View** uses the subagent's branch, that the previous subscription is released, and that returning to the main session restores the main status.
- The omp host adapter remains intentionally thin and is verified with a real omp/Tern smoke check rather than by mocking the full omp extension runtime. The smoke check covers plugin loading, `ctx.ui.setStatus` rendering in Tern's composer bar, ordinary terminal status rendering, focused-subagent switching, and the missing-`status` warning.

### Modules and prior art

- The **Session Speed Metrics** and formatting behavior are covered through the presenter seam; they do not need a second test seam unless a later change makes their contract independently reusable.
- The repository currently has no test suite. Use Bun's test runner with colocated TypeScript test files, matching the testing convention used by omp packages.
- No existing tests or test helpers need to be modified.

## Out of Scope

- A separate Tern window plugin, status-bar widget, or custom Workplane card/list-row rendering.
- Showing metrics on Workplane subagent cards or the subagent list; only the focused **Subagent View** is in scope.
- New omp slash commands, configuration options, settings UI, or command-line flags.
- Automatically editing `composer.bar` or any other user setting from the plugin.
- Per-turn metrics, instantaneous streaming rates, provider-specific timing instrumentation, or fixing DeepSeek Harness's known burst-step TPS behavior.
- Cache-hit percentage, token totals, cost, context usage, or other session statistics.
- Cross-session or cross-subagent aggregation.
- Localization of labels or units; the labels remain fixed English `TPS`, `TTFT`, and `E2E`.
- Changing omp core, Tern core, or DeepSeek Harness.

## Further Notes

- The formula alignment is at the aggregation-rule level. omp persists `ttft` from provider request start, whereas DeepSeek Harness records first-token latency from `step/start`; the plugin uses omp's persisted fields and does not add new provider timing instrumentation.
- omp's `duration` is the full provider request duration, so `duration - ttft` is the decode window used by **Session TPS**. `End-to-End TPS` uses the full `duration` and therefore includes TTFT.
- The repository's domain vocabulary is defined in `GLOSSARY.md`: **Active Branch**, **Assistant Response**, **Session TPS**, **Session TTFT**, **End-to-End TPS**, **Subagent Session**, and **Subagent View**.
- The GitHub repository is `https://github.com/DanielBai2005/omp-session-speed`; the README should include the install command and the `composer.bar` example.
- The plugin should remain useful without Tern: the same status key is published through omp's ordinary extension status path.
