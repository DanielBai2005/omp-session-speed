# 01: `/speed` command and in-memory Display Mode readout

**What to build:** The user can switch the session speed readout's **Display Mode** with `/speed all|tps|ttft|e2e` or cycle it with bare `/speed` (`All → TPS → TTFT → E2E → All`). The selected mode immediately applies to the Tern composer bar, ordinary terminal status area, and focused **Subagent View** (including placeholders), with labeled single-metric formatting and unchanged `All` output. Mode state is in memory only in this ticket; restarting omp returns to `All`.

**Blocked by:** None (can start immediately)

Status: resolved

- [x] `/speed` is registered with a description, argument completions for `all`, `tps`, `ttft`, `e2e`, and a handler that delegates to the presenter; the handler does nothing in subagent extension runners.
- [x] `/speed all|tps|ttft|e2e` selects the **Display Mode** directly; bare `/speed` cycles `All → TPS → TTFT → E2E → All`.
- [x] Arguments are trimmed and matched case-insensitively; unknown or extra arguments emit a warning naming the invalid input and the valid values, without changing the mode, saving state, or republishing status.
- [x] A successful mode change emits no notification and immediately republishes the current target: main **Active Branch**, focused **Subagent Session**'s **Active Branch**, or placeholder, as applicable.
- [x] The **Display Mode** is global across the main session and **Subagent View**; switching while focused refreshes the subagent readout immediately without changing focus or releasing/replacing the subagent subscription.
- [x] Returning to the main session keeps the same **Display Mode**; session switch, branch, tree, clear, and compact keep the in-memory mode; missing live subagent sessions render the placeholder in the selected mode.
- [x] Formatting is unchanged for `all`; single modes render `TPS <value> tok/s`, `TTFT <value>`, and `E2E <value> tok/s`, with missing values as `TPS —`, `TTFT —`, and `E2E —`; existing value-formatting thresholds and metric calculations are unchanged.
- [x] Existing composer-bar warning behavior is unchanged; no keyboard shortcut, clickable status, omp setting/config change, or separate Tern plugin is added.
- [x] Presenter fake-host tests cover all modes, cycle order, direct selection, input normalization, rejection warning, subagent/placeholder scope, subscription preservation, and subagent-runner inertness.
- [x] README documents `/speed` and the single-metric formats; a real omp/Tern smoke check verifies plugin loading, `/speed` registration and completions, and live status changes (or reports any visual verification limitation).

## Comments

Resolved: merged on `integration/display-mode` (feature `d91af57`, merge `47bae28`; review fixes `5d496ab`, merge `9d00318`). Final verification: `bun test` -> 62 pass / 0 fail, 239 expect calls across 3 files. Real omp 19.8.15 smoke check in an isolated temp profile (headless RPC and interactive PTY): plugin loading, `/speed` registration and argument completions (`all`, `tps`, `ttft`, `e2e`), live status changes (`TPS — · TTFT — · E2E —` -> `TPS —` -> `TTFT —`), and invalid-argument warning verified. Visual Tern composer-bar and focused Subagent View frames could not be captured headlessly; those paths are covered by presenter tests, and omp's focused-view slash-command restriction is documented in README Known limitations.
