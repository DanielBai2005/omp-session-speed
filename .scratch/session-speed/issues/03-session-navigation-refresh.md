# 03: 会话导航时刷新主会话指标

**What to build:** 让主会话状态在会话恢复、切换、分支、会话树导航、`/clear` 和 compaction 后重新从当前 **Active Branch** 计算，确保常驻读数始终对应当前显示的会话。

**Blocked by:** 02 (主会话完整指标与格式化)

Status: resolved

- [x] `session_switch`、`session_branch`、`session_tree`、`session_clear`、`session_compact` 以及会话恢复后，状态立即按当前 **Active Branch** 重算。
- [x] compaction 和 `/clear` 之前的 **Assistant Response** 仍保留在 **Active Branch** 统计中。
- [x] 被回退或切换走的 off-branch **Assistant Response** 不再计入。
- [x] 流式生成期间不改变上一次已结算状态；只有 assistant `message_end` 等结算点触发更新。
- [x] Presenter 测试缝覆盖恢复、切换、分支、树导航、清空和 compaction 后的状态变化。

## Comments

Resolved: merged on `integration/session-speed` (feature `7aaebe7`, merge `b3afcd8`). Final verification: `bun test` -> 39 pass / 0 fail, 111 expect calls; code-review findings fixed in `82d33d9` / merge `50ac05c`.
