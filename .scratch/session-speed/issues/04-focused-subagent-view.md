# 04: Focused Subagent View 指标

**What to build:** 当 Tern 进入聚焦的 **Subagent View** 时，状态字符串改为显示该 **Subagent Session** 自己的 **Session TPS**、**Session TTFT** 和 **End-to-End TPS**。主扩展通过 `agent_view_changed` 识别焦点变化，解析该 subagent 的活动会话并订阅其事件；返回主会话时恢复主会话读数。

**Blocked by:** 03 (会话导航时刷新主会话指标)

Status: resolved

- [x] 进入 **Subagent View** 后，状态显示该 **Subagent Session** 的完整三项指标，而不是主会话指标。
- [x] 子会话指标只来自该 **Subagent Session** 自己的 **Active Branch**，不包含父会话、兄弟 subagent 或它的后代。
- [x] 子会话每次结算 **Assistant Response** 后更新状态；主会话事件不会覆盖当前 **Subagent View** 的状态。
- [x] 返回主会话时立即重新计算并发布主会话状态。
- [x] 切换焦点或离开 **Subagent View** 时释放旧的子会话订阅，不留下监听泄漏。
- [x] parked 或 revived 的 subagent 聚焦后，能从其 **Active Branch** 恢复历史统计。
- [x] 聚焦的 subagent 没有可用 live session 时显示占位符，不读取 session 文件。
- [x] 在 subagent 自己的 extension runner 中，插件不发布状态、不提示配置警告。
- [x] Presenter 测试缝覆盖子会话隔离、订阅生命周期、焦点切换、返回主会话和缺失 live session；并完成一次真实 Tern **Subagent View** 冒烟验证。

## Comments

Resolved: merged on `integration/session-speed` (feature `2172a3f`, merge `8cd68cb`). Final verification: `bun test` -> 39 pass / 0 fail, 111 expect calls; code-review findings fixed in `82d33d9` / merge `50ac05c`.

Tern verification: plugin loading, status publishing, and TSP composer fact verified. The visual remote Tern composer/Subagent View frame could not be locally rendered because the Tern window is remote and headless Tern has no GPU adapter; no visual claim is made beyond those checks.
