# 01: 主会话 Session TPS 与 composer-bar 提示

**What to build:** 交付一个可从本地链接安装的 `omp-session-speed` omp 插件。插件在主会话中从 **Active Branch** 计算 **Session TPS**，在会话启动和 **Assistant Response** 结算后发布 `TPS <value> tok/s` 或 `TPS —` 状态；当有效 `composer.bar` 配置缺少 `status` 时提示一次，但不改写用户配置。插件不新增命令、工具、配置项或 Tern 独立插件。

**Blocked by:** None (can start immediately)

Status: resolved

- [x] 插件可作为 omp extension 加载，包名与插件 id 为 `omp-session-speed`，没有额外命令、工具或配置项。
- [x] 空会话或没有有效样本时显示 `TPS —`。
- [x] 单条和多条 **Assistant Response** 按 token 加权计算 **Session TPS**，输出 token 包含 reasoning tokens，不使用每条响应 TPS 的算术平均。
- [x] 只统计当前 **Active Branch** 上的主 agent **Assistant Response**；排除 off-branch 响应、`stopReason === "error"` 响应、未报告有效 usage 的响应以及标题生成、compaction、composer prediction、model-usage 等侧调用。
- [x] 状态只在 assistant `message_end` 和会话启动等结算点更新；流式生成期间保持上一次已结算值。
- [x] 有效 `composer.bar` 缺少 `status` 时只提示一次，并且不写入或修改任何设置。
- [x] Presenter 测试缝使用 fake host 覆盖空状态、加权计算、过滤规则、状态更新和一次性提示。

## Comments

Resolved: merged on `integration/session-speed` (feature `bffb7c4`, merge `59dcd87`). Final verification: `bun test` -> 39 pass / 0 fail, 111 expect calls; code-review findings fixed in `82d33d9` / merge `50ac05c`.
