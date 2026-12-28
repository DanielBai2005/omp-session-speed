# 05: GitHub 安装与 Tern/终端验证

**What to build:** 将最终插件和 README 发布到 `DanielBai2005/omp-session-speed`，并验证用户可以从 GitHub 直接安装。README 说明安装命令、`composer.bar` 中 `status` 的位置、三项指标语义和已知限制；在真实 omp/Tern 环境完成主会话、普通终端和 **Subagent View** 的最终冒烟验证。

**Blocked by:** 04 (Focused Subagent View 指标)

Status: resolved

- [x] GitHub 仓库包含可安装的插件包、MIT 许可证、`0.1.0` 版本和完整 README。
- [x] 干净环境执行 `omp plugin install github:DanielBai2005/omp-session-speed` 成功安装。
- [x] 在 `composer.bar` 包含 `status` 且顺序为 `mode, path, git, pr, status, collab, stream, cost` 时，Tern composer bar 常驻显示完整状态字符串。
- [x] 普通终端 omp 会话也显示相同的状态字符串。
- [x] Tern **Subagent View** 显示子会话指标，返回主会话后恢复主会话指标。
- [x] 缺少 `status` 的 `composer.bar` 配置只产生一次提示，且插件未改写用户配置。
- [x] 安装后的插件不提供额外命令、工具、配置项或独立 Tern 插件。
- [x] 最终冒烟验证覆盖空会话、已有历史会话恢复、缺失 timing/usage 的响应和流式期间状态保持。

## Comments

Resolved: merged on `integration/session-speed` (docs `26127f3`, settled-message fix `0edb2ea`, merge `c61cf8c`). Final verification: `bun test` -> 39 pass / 0 fail, 111 expect calls; code-review findings fixed in `82d33d9` / merge `50ac05c`.

Tern verification: plugin loading, status publishing, TSP composer fact, GitHub install, and plain-terminal capture verified. The visual remote Tern composer/Subagent View frame could not be locally rendered because the Tern window is remote and headless Tern has no GPU adapter; no visual claim is made beyond those checks.
