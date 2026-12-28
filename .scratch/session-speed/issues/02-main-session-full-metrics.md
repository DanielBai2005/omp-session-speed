# 02: 主会话完整指标与格式化

**What to build:** 将主会话状态扩展为完整读数 `TPS <value> tok/s · TTFT <value> · E2E <value> tok/s`。补齐 **Session TTFT**、**End-to-End TPS**、空值占位符和与 DeepSeek Harness 对齐的数值格式，使三项指标在同一批有效样本上保持一致。

**Blocked by:** 01 (主会话 Session TPS 与 composer-bar 提示)

Status: resolved

- [x] 状态字符串固定按 `TPS ... · TTFT ... · E2E ...` 顺序显示；任一缺失指标单独显示 `—`。
- [x] **Session TTFT** 是所有非 error 且具有有效 `ttft` 的 **Assistant Response** 的算术平均，不要求这些响应同时具有有效 usage 或 duration。
- [x] **Session TPS** 和 **End-to-End TPS** 使用同一批样本：非 error、有效 `ttft`、`duration > 0`、provider 实际报告 usage、有效输出 token 数。
- [x] **Session TPS** 使用 `Σ outputTokens / Σ max(0, duration - ttft)`；**End-to-End TPS** 使用 `Σ outputTokens / Σ duration`；总 decode 时间不大于零时 Session TPS 为缺失。
- [x] `aborted` 响应在存在有效首 token 时计入 TTFT；只有 provider 实际报告有效 usage 时才计入 Session TPS 和 End-to-End TPS。
- [x] TPS 和 E2E 在 10 及以上取整、10 以下保留一位小数；TTFT 小于 60 秒保留一位小数，60 秒及以上显示 `XmYs`。
- [x] Presenter 测试缝覆盖空状态、缺失 timing、零或未报告 usage、error/aborted、reasoning tokens、加权公式以及所有格式阈值。

## Comments

Resolved: merged on `integration/session-speed` (feature `8c92fda`, merge `a28f0a9`). Final verification: `bun test` -> 39 pass / 0 fail, 111 expect calls; code-review findings fixed in `82d33d9` / merge `50ac05c`.
