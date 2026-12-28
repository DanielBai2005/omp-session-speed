# omp-session-speed

`omp-session-speed` is an omp plugin that shows session-level throughput and time to first token for the current **Active Branch**. It derives **Session TPS**, **Session TTFT**, and **End-to-End TPS** from settled **Assistant Responses** and publishes one compact status string in the Tern composer bar, in the ordinary terminal status/hook area, and in Tern's focused **Subagent View**.

The readout is always visible while you work and stays in place between **Assistant Responses**:

```text
TPS 42 tok/s · TTFT 1.6s · E2E 31 tok/s
```

## Install

```sh
omp plugin install github:DanielBai2005/omp-session-speed
```

The plugin has no runtime dependencies and adds only the `/speed` slash command, with no tools, configuration items, or independent Tern plugin. Installation is the only setup step.

## Display Mode

Use `/speed` to choose which metrics the readout shows:

```text
/speed all|tps|ttft|e2e
```

- `/speed all` shows all three metrics (the default).
- `/speed tps` shows only **Session TPS**.
- `/speed ttft` shows only **Session TTFT**.
- `/speed e2e` shows only **End-to-End TPS**.
- Bare `/speed` cycles `All → TPS → TTFT → E2E → All`.

Arguments are trimmed and matched case-insensitively. Unknown or extra arguments emit a warning naming the invalid input and the valid values (`all`, `tps`, `ttft`, `e2e`) without changing the current Display Mode or writing the state file. A successful switch updates the status immediately without a notification.

Single-metric Display Modes keep the existing labels, units, and value formatting:

```text
TPS 42 tok/s
TTFT 1.6s
E2E 31 tok/s
```

A missing metric renders as a labeled placeholder:

```text
TPS —
TTFT —
E2E —
```

The Display Mode is shared by the main session and a focused **Subagent View** and persists across omp restarts and reloads in the plugin-owned state file `getAgentDir()/omp-session-speed.json` (normally `~/.omp/agent/omp-session-speed.json`; profiles and relocated agent directories use their own file). The file contains only `{"displayMode":"all"|"tps"|"ttft"|"e2e"}` and no metrics, session data, or omp settings.

The saved Display Mode is loaded when the plugin activates and when a new session opens, so `/speed` choices survive restarts and each profile keeps its own choice. Branching, tree navigation, `/clear`, and compaction keep the current in-memory Display Mode. If the state file is missing, unreadable, corrupt, or contains an invalid value, the Display Mode falls back to `All`. Write failures are non-fatal: the in-memory Display Mode still changes and the current readout still refreshes. The plugin never watches the state file; another already-running omp process picks up a saved change on its next activation or new session. The plugin never edits omp settings or other configuration files.

## Composer bar configuration

In Tern, the readout is rendered by omp's existing `status` composer-bar item. Add `status` to `composer.bar`; the recommended order is `mode, path, git, pr, status, collab, stream, cost`:

```yaml
composer:
  bar:
    - mode
    - path
    - git
    - pr
    - status
    - collab
    - stream
    - cost
```

If `status` is missing from the effective `composer.bar` setting, the plugin emits one warning notification on activation explaining that `status` should be added. It still publishes the status string so omp's fallback hook-status rendering can show it, but that fallback has lower priority and may be dropped first in narrow windows. The plugin never rewrites or modifies your configuration.

## Display and formatting

The status string uses fixed labels and order:

```text
TPS <value> tok/s · TTFT <value> · E2E <value> tok/s
```

A missing metric renders as `—` (em dash). An empty session, or one with no eligible **Assistant Responses**, therefore shows:

```text
TPS — · TTFT — · E2E —
```

Formatting is shared by every surface:

- **Session TPS** and **End-to-End TPS**: negative values clamp to zero; values of 10 or more render as rounded whole numbers; values below 10 render with one decimal place.
- **Session TTFT**: milliseconds are converted to seconds; below 60 seconds renders with one decimal place followed by `s` (for example `1.6s`); at 60 seconds or more, total seconds are rounded and rendered as `XmYs` (for example `1m5s`).

## Metrics

The metrics are computed from the session manager's current **Active Branch**: the conversation path from its root to its current leaf, including history before compaction and `/clear`. Off-branch entries from abandoned branches are excluded. Only message entries whose message role is `assistant` participate; side calls such as title generation, compaction, composer prediction, and model-usage journal calls are excluded. The main session excludes subagent messages. A **Subagent View** uses that **Subagent Session**'s own **Active Branch** and excludes its parent, siblings, and descendants.

Only settled **Assistant Responses** are counted. Streaming partial output never changes the readout; the last settled value remains until the **Assistant Response** settles.

### Eligible responses and fields

- Responses with `stopReason === "error"` are excluded entirely.
- A response with `stopReason === "aborted"` contributes to **Session TTFT** when it has a valid `ttft`; it contributes to **Session TPS** and **End-to-End TPS** only when the provider reported valid usage and the response has valid timing.
- `outputTokens` is the finite, non-negative `usage.output` value. Reasoning tokens are already included in `usage.output` and are included in the counts; they are not added separately.
- Usage is considered reported when any finite token field in `usage` (`input`, `output`, `cacheRead`, `cacheWrite`, or `totalTokens`) is greater than zero. This distinguishes real provider usage from omp's default all-zero usage object.
- `ttft` is valid when it is finite and non-negative.
- `duration` is valid when it is finite and greater than zero.

### Definitions

- **Session TTFT**: the arithmetic mean of `ttft` across every non-error **Assistant Response** on the **Active Branch** with a valid `ttft`, regardless of whether usage or duration is available. It is `—` when no response has a valid `ttft`.
- **Session TPS** and **End-to-End TPS** use the same sample set: non-error **Assistant Responses** on the **Active Branch** with a valid `ttft`, valid `duration`, reported usage, and valid `outputTokens`.
  - Decode time for a response is `max(0, duration - ttft)`.
  - **Session TPS** is `sum(outputTokens) / (sum(decodeMs) / 1000)`, or `—` when total decode time is not greater than zero. TTFT is excluded.
  - **End-to-End TPS** is `sum(outputTokens) / (sum(durationMs) / 1000)`, or `—` when total duration is not greater than zero. It includes TTFT.
- Both throughput metrics are token-weighted and duration-weighted across the whole **Active Branch**; they are never the arithmetic mean of per-response rates.

## When the status updates

The status is recomputed and published on session start and session switch (which also load the persisted Display Mode), session branch, session tree navigation, `/clear`, compaction, after an assistant `message_end` settles, and immediately when `/speed` changes the Display Mode. During streaming, no update is published. On session shutdown, the plugin clears its status key and releases any **Subagent Session** subscription; it does not delete the state file.

### Tern composer bar

When `composer.bar` includes `status`, the status string appears in that slot in the configured order alongside omp's other composer facts. The plugin does not add a composer item of its own.

### Plain terminal

In an ordinary terminal omp session without Tern, the same status key and status string are rendered through omp's standard extension status/hook area. The metric order and formatting are identical to the Tern composer bar.

### Subagent View

When Tern enters a focused **Subagent View**, the plugin resolves that **Subagent Session**'s live session through omp's agent registry, subscribes to its events, and publishes that **Subagent Session**'s own **Session TPS**, **Session TTFT**, and **End-to-End TPS**. The status updates as that **Subagent Session** settles new **Assistant Responses**, while main-session events are ignored so they do not overwrite the subagent readout.

Returning to the main session immediately recomputes and restores the main session's metrics. Switching focus releases the previous **Subagent Session** subscription. A parked or revived **Subagent Session** restores its history from its **Active Branch** once its live session is available. If the focused **Subagent Session** has no live session, the plugin shows the placeholder string and does not read session files; a later registry or focus update retries. The plugin does nothing inside subagent extension runners, so it never publishes duplicate or invisible status updates there.

## Known limitations

- Formula alignment with DeepSeek Harness is at the aggregation-rule level. omp persists `ttft` from provider request start, whereas DeepSeek Harness records time to first token from `step/start`. The plugin uses omp's persisted fields and does not add new provider timing instrumentation.
- omp's `duration` is the full provider request duration, so `duration - ttft` is the decode window used by **Session TPS**, while **End-to-End TPS** uses the full `duration` and therefore includes TTFT.
- The plugin relies on omp's persisted session fields. Old or hand-crafted entries that omit timing or usage fields are handled defensively and contribute only the metrics they can support.
- The plugin adds no slash commands other than `/speed`, no tools, configuration schema, settings UI, command-line flags, independent Tern plugin, or Workplane cards. Metrics are shown in the composer bar, the ordinary terminal status area, and the focused **Subagent View** only; Workplane subagent cards and lists are not changed.
- Display Mode changes are not watched live: another already-running omp process keeps its current Display Mode until its next activation or new session, when it reloads the state file.
- In omp 19.8.15, extension slash commands are rejected while a focused **Subagent View** is active (`That command runs in the main session — press ← to return first`), so `/speed` cannot be invoked directly from a focused **Subagent View**. Return to the main session with ←, run `/speed`, and reopen the **Subagent View**; the shared **Display Mode** applies there.
- No per-response metrics, instantaneous streaming rates, cross-session or cross-subagent aggregation, cache-hit percentage, token totals, cost, context usage, or localization are provided. Labels and units are fixed English `TPS`, `TTFT`, and `E2E`.
- The plugin never edits `composer.bar` or any other setting, and does not read session files to populate a focused **Subagent Session** without a live session.

## Development

Requires Bun. Run the test suite from the repository root:

```sh
bun test
```

The omp extension entry point is `index.ts`; the pure metrics, formatting, and presenter modules live under `src/`. The package has no runtime dependencies and declares `@oh-my-pi/pi-coding-agent` as an optional peer dependency supplied by the omp host.

## License

MIT
